// Teilstücke: Das Routing (BRouter) findet nicht jede Strecke (zum Beispiel Tunnel) und zeichnet dann einen Umweg.
// Ist ein Teilstück deutlich länger als die Luftlinie, nehmen wir dort die Luftlinie.
import { hav } from "./ferry.js";
export const DETOUR = 1.3, SLACK_KM = 0.4;
/** a, b: [lat, lon]. routed: { km, line } von BRouter oder null. Gibt { line, km, straight } zurück. */
export function pickSegment(a, b, routed) {
  const direct = hav(a, b);
  if (!routed || !routed.line || routed.line.length < 2) return { line: [a, b], km: direct, straight: true, failed: true }; // Routing hat nichts geliefert
  if (routed.km > direct * DETOUR + SLACK_KM) return { line: [a, b], km: direct, straight: true };
  return { line: routed.line, km: routed.km, straight: false };
}
/** Teilstücke zu einer Linie verbinden (gemeinsame Punkte nicht doppelt). */
export function join(parts) {
  const line = [];
  for (const p of parts) for (const c of p.line) { const l = line[line.length - 1]; if (!l || l[0] !== c[0] || l[1] !== c[1]) line.push(c); }
  return { line, km: parts.reduce((n, p) => n + p.km, 0), straight: parts.filter((p) => p.straight).length, failed: parts.filter((p) => p.failed).length };
}
