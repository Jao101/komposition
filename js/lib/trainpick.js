// Den passenden Zug unter heutigen Direktverbindungen (Transitous, v5/plan) wählen: für den Gleisverlauf und für fehlende Zwischenhalte.
// Alte Fahrten sind dort nicht abrufbar, darum wird mit einem ähnlichen Tag (Werktag, Samstag, Sonntag) zur gleichen Zeit verglichen.
import { dist } from "./geo.js";
import { modeOf } from "./modes.js";
import { minutes } from "./format.js";
import { zonedIso } from "./tripedit.js";
import { cutLine, simplify, decodePolyline, parseLine, cleanName, isGenericName } from "./transitous.js";

const digits = (x) => { const m = /(\d+)\D*$/.exec(String(x || "")); return m ? String(+m[1]) : ""; };
const key = (x) => String(x || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
// Nur diese Gattungen sind vergleichbar («SR» oder «GR» aus Viaduct sind Bahnfirmen, keine Gattungen)
const CATS = new Set(["S", "SN", "R", "RB", "RE", "IRE", "IR", "PE", "VAE", "IC", "ICE", "EC", "TGV", "RJ", "RJX", "NJ", "TER"]);

/** Verbindungen → [{ line, km, min, cat, no, trip, stops }]. Umsteigen, weit entfernte Halte und Verläufe ohne Gleise fallen weg. stops: null = Namen unklar. */
export function trainsFromPlan(data, a, b, near = 0.6) {
  const out = [], seen = new Set();
  for (const it of data?.itineraries || []) {
    const T = (it.legs || []).filter((l) => l.mode !== "WALK"), l = T[0];
    if (T.length !== 1 || l.cancelled || !l.legGeometry?.points) continue;
    // Der Halt muss der richtige sein (nicht Stadelhofen statt Zürich HB nach einem Fussweg)
    const off = (p, c) => p?.lat != null && dist([p.lat, p.lon], c) > near;
    if (off(l.from, a) || off(l.to, b)) continue;
    const r = cutLine(decodePolyline(l.legGeometry.points, l.legGeometry.precision ?? 6), [{ c: a }, { c: b }], 3.2);
    const p = parseLine(l.displayName || l.routeShortName, l.tripShortName, l.mode), mid = (l.intermediateStops || []).filter((s) => !s.cancelled && s.lat != null);
    const stops = mid.some((s) => !s.name || isGenericName(cleanName(s.name))) ? null : mid.map((s) => ({ n: stopName(s.name), c: [+s.lat.toFixed(6), +s.lon.toFixed(6)] }));
    const min = Math.round((l.duration ?? (Date.parse(l.endTime) - Date.parse(l.startTime)) / 1000) / 60) || 0;
    const c = { line: r ? simplify(r.line) : null, km: r?.km || 0, min, cat: p.category, no: key(p.number || l.routeShortName), trip: digits(l.tripShortName), stops };
    const k = JSON.stringify([c.km, min, c.cat, c.no, c.trip, stops?.map((s) => s.n)]);
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  }
  return out;
}

// «Mannheim, Hauptbahnhof» → «Mannheim Hauptbahnhof»
const stopName = (n) => cleanName(n).replace(/,\s*(Hbf|Hauptbahnhof)$/i, " $1");
const isRail = (t) => modeOf(t.category) === "rail";
/** Passt die Zugnummer (nur Züge), die Linie, die Gattung? true / false / null = nicht vergleichbar. */
function same(t, c) {
  const cat = key(t.category), no = isRail(t) ? key(t.details?.line) : key(t.details?.line || t.train), tn = isRail(t) ? digits(t.train) : "";
  const long = no.length >= 3 && isRail(t); // «109» bei ICE 109 ist die Zugnummer, keine Linie
  return {
    trip: tn.length >= 3 && c.trip ? tn === c.trip : null,
    line: no && c.no && !long ? key(no) === c.no || cat + no === c.no : null,
    cat: isRail(t) && CATS.has(cat) && CATS.has(c.cat) ? cat === c.cat : null,
  };
}

/** Beste zuerst: gleicher Zug, gleiche Linie, gleiche Gattung, dann Fahrzeit und (falls aus Viaduct bekannt) Länge. */
export function rankTrains(t, list, { whole = true } = {}) {
  const min = minutes(t), want = t.details?.viaduct ? +t.km || 0 : 0;
  const cost = (c) => {
    const s = same(t, c), p = (v, w) => (v == null ? 0 : v ? -w : w);
    return p(s.trip === false ? null : s.trip, 4) + p(s.line, 2) + p(s.cat, 1) + (whole && min && c.min ? Math.abs(c.min / min - 1) * 3 : 0) + (whole && want && c.km ? Math.abs(c.km / want - 1) * 5 : 0);
  };
  return list.map((c) => [cost(c), c]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
}

/**
 * Zwischenhalte, wenn der Zug klar ist, sonst null ([] = fährt ohne Halt).
 * Klar: gleiche Zugnummer, oder alle Züge derselben Linie mit ähnlicher Fahrzeit halten gleich. Ohne bekannte Linie müssen es mindestens zwei sein.
 */
export function clearStops(t, list) {
  const min = minutes(t), want = t.details?.viaduct ? +t.km || 0 : 0;
  if (!min) return null;
  const fits = (c, tol) => Math.abs(c.min - min) <= tol, L = list.map((c) => ({ c, s: same(t, c) })).filter((x) => x.s.cat !== false && !(want > 5 && x.c.km && Math.abs(x.c.km / want - 1) > 0.15));
  const pick = (A) => { const P = new Set(A.map((x) => JSON.stringify(x.c.stops?.map((s) => s.n) ?? null))); return A.length && P.size === 1 ? A[0].c.stops : null; };
  const nr = L.filter((x) => x.s.trip && x.s.line !== false && fits(x.c, Math.max(4, min * 0.15)));
  if (nr.length) return pick(nr);
  const near = L.filter((x) => fits(x.c, Math.max(2, min * 0.06)));
  const line = near.filter((x) => x.s.line);
  if (line.length) return pick(line);
  if (near.some((x) => x.s.line === false)) return null;
  const tight = near.filter((x) => fits(x.c, Math.max(1.5, min * 0.03)));
  return tight.length >= 2 ? pick(tight) : null;
}

/** Haltefolge mit den ergänzten Halten (x: 1 = ergänzt, ohne Uhrzeit). Ein- und Ausstieg bleiben unverändert. */
export const withStops = (S0, mid) => [S0[0], ...mid.map((s) => ({ ...s, x: 1 })), S0.at(-1)];

const HOLIDAY = new Set(["12-24", "12-25", "12-26", "12-31", "01-01"]);
const kind = (d) => { const w = new Date(d + "T12:00:00Z").getUTCDay(); return w === 0 || w === 6 ? w : 1; };
/** Zeitpunkte für die Suche: gleiche volle Stunde (Ortszeit) am nächsten ähnlichen Tag, danach Mittag. */
export function searchTimes(t, now = Date.now()) {
  const days = Array.from({ length: 16 }, (_, i) => new Date(now + (i + 1) * 864e5).toISOString().slice(0, 10)).filter((d) => !HOLIDAY.has(d.slice(5)));
  const local = t?.dep ? new Date(t.dep).toLocaleString("sv", { timeZone: "Europe/Zurich" }) : "", day = days.find((d) => !local || kind(d) === kind(local.slice(0, 10))) || days[0];
  return [...(local ? [zonedIso(day, local.slice(11, 13) + ":00")] : []), `${day}T10:00:00.000Z`];
}
