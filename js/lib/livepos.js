// Ungefähre Position einer laufenden Fahrt auf ihrer Linie. Zeiten der Halte (s.t) plus Verspätung (Minuten).
// Zwischen zwei Halten wird nach der Zeit verteilt (Halt am Bahnhof wird nicht abgezogen, es ist eine Schätzung).
import { dist } from "./geo.js";

function nearestIdx(line, c, from) {
  let bi = from, bd = Infinity;
  for (let i = from; i < line.length; i++) { const d = dist(line[i], c); if (d < bd) { bd = d; bi = i; } }
  return bi;
}
// Punkt auf dem Linienstück von i bis j bei Anteil f (0..1) der Länge
function along(line, i, j, f) {
  if (j <= i) return line[i];
  let total = 0;
  for (let k = i + 1; k <= j; k++) total += dist(line[k - 1], line[k]);
  let goal = total * f;
  for (let k = i + 1; k <= j; k++) {
    const d = dist(line[k - 1], line[k]);
    if (goal <= d) { const g = d ? goal / d : 0; return [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * g, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * g]; }
    goal -= d;
  }
  return line[j];
}

/**
 * Position [lat, lon] oder null. t: Fahrt mit route (oder Halten), stops [{c, t}], dep, arr. delay in Minuten.
 */
export function positionOf(t, now = Date.now(), delay = 0) {
  const stops = (t.stops || []).filter((s) => s.c);
  const line = t.route?.length > 1 ? t.route : stops.map((s) => s.c);
  if (line.length < 2) return line[0] || null;
  const shift = (x) => +new Date(x) + delay * 6e4;
  // Halte mit Zeit; erster Halt nimmt die Abfahrt, letzter die Ankunft
  const timed = stops.map((s, k) => ({ c: s.c, at: k === 0 && t.dep ? shift(t.dep) : k === stops.length - 1 && t.arr ? shift(t.arr) : s.t ? shift(s.t) : NaN }));
  const ok = timed.filter((s) => Number.isFinite(s.at));
  if (ok.length < 2) {
    if (!t.dep || !t.arr) return null;
    const d = shift(t.dep) - delay * 6e4, a = shift(t.arr);
    return along(line, 0, line.length - 1, Math.max(0, Math.min(1, (now - d) / Math.max(1, a - d))));
  }
  if (now <= ok[0].at) return line[0];
  if (now >= ok[ok.length - 1].at) return line[line.length - 1];
  // Halte auf die Linie legen (der Reihe nach)
  let from = 0;
  const idx = ok.map((s, k) => (from = k === 0 ? 0 : k === ok.length - 1 ? line.length - 1 : nearestIdx(line, s.c, from)));
  for (let k = 1; k < ok.length; k++) {
    if (now < ok[k].at) {
      const f = (now - ok[k - 1].at) / Math.max(1, ok[k].at - ok[k - 1].at);
      return along(line, idx[k - 1], idx[k], Math.max(0, Math.min(1, f)));
    }
  }
  return line[line.length - 1];
}

/**
 * Fasst Punkte zusammen, die auf dem Bildschirm näher als r Pixel liegen (gleicher Zug, gleicher Bahnhof).
 * items: [{ xy: [x, y], ... }] → [{ xy: Mitte, items: [...] }], Reihenfolge wie Eingabe.
 */
export function clusterNear(items, r = 26) {
  const groups = [];
  for (const it of items) {
    const g = groups.find((g) => Math.hypot(g.xy[0] - it.xy[0], g.xy[1] - it.xy[1]) < r);
    if (!g) { groups.push({ xy: [...it.xy], items: [it] }); continue; }
    g.items.push(it);
    const n = g.items.length;
    g.xy = [g.xy[0] + (it.xy[0] - g.xy[0]) / n, g.xy[1] + (it.xy[1] - g.xy[1]) / n];
  }
  return groups;
}
