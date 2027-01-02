// Karte «Züge» im Ausland: aus den Abschnitten zwischen zwei Halten (Transitous map/trips) den Ort jedes Zuges rechnen. Reine Rechnung, ohne Netz und ohne DOM.
// Eine andere Quelle muss nur segments() ersetzen: Alles danach kennt bloss Züge mit Abschnitten { P: Linie, S: Weglängen, a, b: Abfahrt und Ankunft in ms … }.
import { decodePolyline } from "./transitous.js";
import { inCH } from "./chborder.js";

const FAR = new Set(["HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL"]), RAIL = new Set([...FAR, "REGIONAL_FAST_RAIL", "REGIONAL_RAIL", "SUBURBAN", "METRO"]); // METRO heisst dort die S-Bahn, die U-Bahn ist SUBWAY
const KY = 111.2, kx = (lat) => 111.32 * Math.cos(lat * Math.PI / 180), km = (p, q) => Math.hypot((p[0] - q[0]) * KY, (p[1] - q[1]) * kx(p[0]));

/** «RE19 (20000)» → { line: "RE19", nr: "20000" }, «FlixTrain FLX20» → FLX20, «TGV INOUI 5500» → TGV 5500 */
export function nameOf(s) {
  const t = String(s || "").trim().replace(/^FlixTrain\s+/i, "").replace(/^TGV INOUI/i, "TGV"), m = /^(.*?)\s*\((\d+)\)$/.exec(t);
  if (/^[A-Z]{2}\d{6}$/.test(t)) return { line: "Zug", nr: t }; // interne Nummern aus Grossbritannien
  return m && m[1] ? { line: m[1], nr: m[2] } : { line: t || "Zug", nr: "" };
}
const nums = (T) => (`${T.line} ${T.nr}`.match(/\d{2,}/g) || []), plain = (s) => s.replace(/\s+/g, "").toUpperCase();

/** Antwort von map/trips → Map id → Zug { T: { line, nr, far }, legs }. old: letzter Stand, damit derselbe Zug dasselbe Objekt bleibt (offene Infokarte). Nur Züge, ohne U-Bahn, Tram und Bus. */
export function segments(list, old = new Map()) {
  const out = new Map(), seen = new Map();
  for (const s of Array.isArray(list) ? list : []) {
    const t = s?.trips?.[0], a = Date.parse(s?.departure), b = Date.parse(s?.arrival); if (!t?.tripId || !RAIL.has(s.mode) || s.cancelled || !s.polyline || !(b >= a)) continue;
    const P = decodePolyline(s.polyline, 5); if (P.length < 2) continue;
    const n = nameOf(t.routeShortName), twin = `${plain(n.line)}|${s.scheduledDeparture || s.departure}|${P[0].map((x) => x.toFixed(2))}|${P.at(-1).map((x) => x.toFixed(2))}`; // derselbe Zug aus zwei Datensätzen
    if (seen.has(twin) && seen.get(twin) !== t.tripId) continue; seen.set(twin, t.tripId);
    const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + km(P[i - 1], P[i]));
    const sa = Date.parse(s.scheduledArrival || s.arrival); let r = out.get(t.tripId);
    if (!r) { r = old.get(t.tripId) || { ab: true }; r.T = { ...n, cat: "", far: FAR.has(s.mode) }; r.legs = []; out.set(t.tripId, r); }
    r.legs.push({ P, S, a, b, sa, late: s.realTime ? Math.round((b - sa) / 1e3) : null, to: s.to?.name || "", tz: s.to?.tz });
  }
  for (const r of out.values()) r.legs.sort((x, y) => x.a - y.a);
  return out;
}

/** Ort eines Zuges zur Zeit now: { r, p, late, leg } oder null. Zwischen zwei Abschnitten steht er am Bahnhof. */
export function placeAbroad(r, now) {
  const leg = r.legs.find((l) => now < l.b); if (!leg || now < leg.a - 3e5) return null;
  const { P, S, a, b } = leg, x = Math.max(0, (now - a) / (b - a || 1)) * S.at(-1); let i = 1; while (i < S.length - 1 && S[i] < x) i++;
  const f = Math.min(1, (x - S[i - 1]) / (S[i] - S[i - 1] || 1)), p = [0, 1].map((k) => P[i - 1][k] + (P[i][k] - P[i - 1][k]) * f);
  return { r, p, late: leg.late, leg };
}

/** Züge im Ausland zur Zeit now. swiss: Züge aus dem Schweizer Fahrplan, die schon auf der Karte sind (auch ennet der Grenze); sie gehen vor. */
export function abroadNow(runs, now, swiss = []) {
  const out = [], byNr = new Map(); let near = null;
  for (const r of runs.values()) {
    const x = placeAbroad(r, now); if (!x || inCH(x.p)) continue;
    const N = nums(r.T), L = plain(r.T.line); near ||= swiss.filter((y) => !inCH(y.p));
    if (near.some((y) => { const d = km(x.p, y.p); return (d < 40 && y.r.T.nr && N.includes(String(y.r.T.nr))) || (d < 2 && plain(y.r.T.line || y.r.T.cat) === L); })) continue;
    const big = N.filter((n) => n.length > 2); if (big.some((n) => (byNr.get(n) || []).some((p) => km(p, x.p) < 3))) continue; // gleiche Zugnummer am gleichen Ort: Nachtzug zweier Anbieter
    for (const n of big) (byNr.get(n) || byNr.set(n, []).get(n)).push(x.p);
    out.push(x);
  }
  return out;
}

export const ZOOM = 9, AREA = 2e4; // ab dieser Zoomstufe und bis zu dieser Fläche (km²) wird geladen
/** Was der Ausschnitt [Süd, West, Nord, Ost] vom Ausland zeigt: { any: etwas davon, mid: Kartenmitte im Ausland, near: nahe genug zum Laden } */
export function look({ z, box: [s, w, n, e] }) {
  const at = (i, j) => [s + (n - s) * i / 4, w + (e - w) * j / 4]; let any = false;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) any ||= !inCH(at(i, j));
  return { any, mid: !inCH(at(2, 2)), near: z >= ZOOM && (n - s) * KY * (e - w) * kx((s + n) / 2) <= AREA };
}
/** Ausschnitt um den Anteil f grösser (oder kleiner) */
export const grow = ([s, w, n, e], f) => { const a = (n - s) * f / 2, b = (e - w) * f / 2; return [s - a, w - b, n + a, e + b]; };
export const within = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
export const inBox = (p, [s, w, n, e]) => p[0] >= s && p[0] <= n && p[1] >= w && p[1] <= e;
