// Auto-Checkout: Stimmt der eingetragene Ausstieg? Aus den GPS-Punkten während und kurz nach der Fahrt.
// Reine Funktionen (getestet in tests/unit/checkout.test.mjs).
//   früher ausgestiegen: man war an einem Zwischenhalt und ist danach weit weg vom Laufweg oder bleibt dort, während der Zug weiterfährt
//   weitergefahren:      nach der Ankunft am Ziel fährt man weiter schnell, weit weg vom Ziel
import { meters, project } from "./detect.js";

const NEAR = 250, OFF = 500; // m: «am Halt», «weg vom Laufweg»
const lineOf = (t) => {
  const r = Array.isArray(t.route) && t.route.length > 1 ? t.route : (t.stops || []).map((s) => s?.c).filter(Boolean);
  return r.filter((c) => Array.isArray(c) && Number.isFinite(+c[0]) && Number.isFinite(+c[1]));
};
const P = (f) => [f.lat, f.lon];

/**
 * t: Fahrt { dep, arr, stops: [{ n, c: [lat, lon], t }], route? }, fixes: GPS-Punkte [{ lat, lon, at, acc?, v? }] (alt -> neu),
 * delay: Verspätung in Min. -> { kind: "early", i, n } | { kind: "later" } | null.
 */
export function exitCheck(t, fixes, now = Date.now(), delay = 0) {
  const S = Array.isArray(t?.stops) ? t.stops : [], F = (fixes || []).filter((f) => Number.isFinite(f?.lat) && Number.isFinite(f?.lon) && (f.acc ?? 0) <= 150);
  if (S.length < 2 || !F.length) return null;
  const late = (+delay || 0) * 6e4, line = lineOf(t), last = S.length - 1;
  const offRoute = (f) => (line.length > 1 ? project(line, P(f)).d : Math.min(...S.filter((s) => s?.c).map((s) => meters(s.c, P(f))))) > OFF;

  // früher ausgestiegen: letzter Zwischenhalt, an dem man war
  for (let i = last - 1; i >= 1; i--) {
    const s = S[i]; if (!s?.n || !s.c) continue;
    const k = F.map((f, j) => (meters(s.c, P(f)) <= NEAR + Math.min(100, f.acc || 0) ? j : -1)).filter((j) => j >= 0).pop();
    if (k == null) continue;
    const after = F.slice(k + 1), z = S[last]?.c;
    if (z && after.some((f) => meters(z, P(f)) <= NEAR + 100)) break; // danach doch am Ziel gewesen
    // a) danach mindestens 2 Punkte über eine Minute weit weg vom Laufweg (zu Fuss, im Bus …)
    const off = after.filter((f) => f.at < Date.parse(t.arr) + late && offRoute(f)); // vor der Ankunft (danach geht man ohnehin weg)
    if (off.length >= 2 && off.at(-1).at - off[0].at >= 6e4) return { kind: "early", i, n: s.n };
    // b) man bleibt am Halt, obwohl der Zug längst weiter ist (4 Min. nach der Abfahrt dort, mit Verspätung)
    const tLeave = Date.parse(s.t) + late;
    const stay = F.filter((f) => f.at >= tLeave + 4 * 6e4 && meters(s.c, P(f)) <= NEAR + 50);
    if (Number.isFinite(tLeave) && stay.length >= 2 && F.at(-1) === stay.at(-1)) return { kind: "early", i, n: s.n };
    break; // nur der letzte besuchte Zwischenhalt zählt
  }

  // weitergefahren: 3 Min. nach der Ankunft schnell unterwegs und weit weg vom Ziel
  const arr = Date.parse(t.arr) + late, z = S[last]?.c;
  if (z && Number.isFinite(arr) && now >= arr + 3 * 6e4) {
    const moving = F.filter((f) => f.at >= arr + 2 * 6e4 && meters(z, P(f)) > 1500 && (f.v ?? 0) >= 8);
    if (moving.length >= 2) return { kind: "later" };
  }
  return null;
}

/** Fahrt für einen früheren Ausstieg: Halte bis i, neue Ankunft und Kilometer (km: Funktion für die Strecke). */
export function cutAt(t, i, km) {
  const stops = t.stops.slice(0, i + 1), s = stops.at(-1);
  return { to_station: s.n, stops, ...(s.t ? { arr: s.t } : {}), km: km(stops) };
}
