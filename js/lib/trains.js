// Karte «Züge»: Wo ist jeder Zug der Schweiz gerade? Gerechnet aus Fahrplan und Verspätung, kein GPS. Reine Rechnung, ohne Netz und ohne DOM.
// Daten: trains.json (scripts/trains.py), Verspätungen: Edge Function «trains» (rt.js).
import { decodePolyline } from "./transitous.js";

const KY = 111.2, KX = 111.32 * Math.cos(46.8 * Math.PI / 180); // km pro Grad
const FAR = new Set(["IC", "EC", "ICE", "RJX", "RJ", "TGV", "IR", "PE", "NJ", "EN", "EXT", "EIC"]);

/** Beginn des Betriebstages in ms (GTFS: Mittag Schweizer Zeit minus 12 Stunden, stimmt auch bei der Zeitumstellung). */
export function dayStart(day) {
  const noon = Date.parse(day + "T12:00:00Z"), h = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" }).format(noon);
  return noon - (h - 12) * 36e5 - 12 * 36e5;
}

/** Rohdaten aufbereiten: jeder Zug je Tag einmal, mit Zeiten in ms. */
export function buildTrains(d) {
  const t0 = d.days.map(dayStart), runs = [];
  for (const [id, nr, line, cat, op, dest, mask, dep, L, tid = "", seq] of d.trips) {
    const st = [L[0]], arr = [dep], de = [dep]; let m = dep;
    for (let i = 1; i < L.length; i += 3) { m += L[i + 1]; st.push(L[i]); arr.push(m); m += L[i + 2]; de.push(m); }
    const c = d.cats[cat], T = { id, tid, nr, line: c + line, cat: c, far: FAR.has(c), op: d.ops[op], dest, st, arr, dep: de, seq };
    for (let k = 0; k < d.days.length; k++) if (mask >> k & 1) runs.push({ T, day: d.days[k].replace(/-/g, ""), t0: t0[k], from: t0[k] + dep * 6e4, to: t0[k] + arr.at(-1) * 6e4, late: null, off: false });
  }
  return { v: d.v, days: d.days, stops: d.stops, geo: d.geo, runs, lines: new Map() };
}

/** Verspätungen eintragen: late = Sekunden je Halt (gilt weiter bis zum nächsten gemeldeten Halt), null = keine Echtzeit. */
export function applyRt(net, rt) {
  const by = new Map(), same = rt.v && rt.v === net.v;
  for (const x of rt.t) { by.set(x[0] + x[1], x); if (same && x[2]) by.set(x[0] + x[2], x); }
  let n = 0;
  for (const r of net.runs) {
    const x = by.get(r.day + r.T.id) || (same && r.T.tid && by.get(r.day + r.T.tid));
    r.late = null; r.off = false; if (!x) continue;
    n++; if (x[3]) { r.off = true; continue; }
    const N = r.T.st.length, D = new Array(N); let k = 0, cur = null;
    for (let i = 0; i < N; i++) { const q = r.T.seq ? r.T.seq[i] : i + 1; while (k < x[4].length && x[4][k] <= q) { cur = x[4][k + 1]; k += 2; } D[i] = cur; }
    const first = D.find((v) => v !== null); r.late = D.map((v) => v ?? first ?? 0);
  }
  return n;
}

// Linie zwischen zwei Halten mit Weglängen (einmal rechnen, dann merken)
function lineOf(net, a, b) {
  const k = a + "," + b; let l = net.lines.get(k); if (l) return l;
  const A = net.stops[a], B = net.stops[b], g = net.geo[Math.min(a, b) + "," + Math.max(a, b)];
  let P = g ? decodePolyline(g, 5) : [[A[1], A[2]], [B[1], B[2]]]; if (g && a > b) P = P.slice().reverse();
  const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot((P[i][0] - P[i - 1][0]) * KY, (P[i][1] - P[i - 1][1]) * KX));
  net.lines.set(k, l = { P, S }); return l;
}

/** Ort eines Zuges zur Zeit now: { r, p: [Breite, Länge], next: Index des nächsten Halts, late: Sekunden, at: steht am Halt } oder null. */
export function placeOf(net, r, now) {
  const { T } = r, N = T.st.length; if (r.off) return null;
  const d = (i) => (r.late ? r.late[i] * 1e3 : 0), dep = (i) => r.t0 + T.dep[i] * 6e4 + d(i);
  if (now < dep(0) || now > r.t0 + T.arr[N - 1] * 6e4 + d(N - 1)) return null;
  let i = 0; while (i < N - 2 && now >= dep(i + 1)) i++;
  const a = dep(i), b = Math.max(a + 1e3, r.t0 + T.arr[i + 1] * 6e4 + d(i + 1)), f = Math.min(1, (now - a) / (b - a)), at = f >= 1, s = net.stops[T.st[at ? i + 1 : i]];
  const late = r.late ? r.late[i + 1] : null;
  if (T.st[i] === T.st[i + 1] || at) return { r, p: [s[1], s[2]], next: i + 1, late, at };
  const { P, S } = lineOf(net, T.st[i], T.st[i + 1]), x = f * S.at(-1); let lo = 1, hi = S.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (S[m] < x) lo = m + 1; else hi = m; }
  const w = S[lo] - S[lo - 1], k = w ? (x - S[lo - 1]) / w : 0, u = P[lo - 1], v = P[lo];
  return { r, p: [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k], next: i + 1, late, at: false };
}

/** Alle Züge, die gerade unterwegs sind. */
export function onTheWay(net, now) {
  const out = [];
  for (const r of net.runs) if (r.from - 3e5 <= now && r.to + 108e5 >= now) { const p = placeOf(net, r, now); if (p) out.push(p); }
  return out;
}

/** Stufe der Verspätung: "" keine Echtzeit, "ok" unter 3 Min., "mid" 3 bis 5, "bad" ab 6 Min. */
export const lateLevel = (s) => (s === null ? "" : s < 180 ? "ok" : s < 360 ? "mid" : "bad");
export const lateText = (s) => { if (s === null) return "keine Echtzeit"; const m = Math.floor(s / 60); return s < 60 ? "pünktlich" : `+${m} Min.`; };
/** «812 Züge unterwegs · 94 % pünktlich» (pünktlich: weniger als 3 Minuten zu spät, nur Züge mit Echtzeit). */
export function summary(L) {
  const R = L.filter((x) => x.late !== null), ok = R.filter((x) => x.late < 180).length;
  return `${L.length} ${L.length === 1 ? "Zug" : "Züge"} unterwegs${R.length >= 20 ? ` · ${Math.round(ok / R.length * 100)} % pünktlich` : ""}`;
}
