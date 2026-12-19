// Linienstücke: Eine gute Linie wird an jedem Halt zerschnitten. Jedes Stück «Halt A → Halt B» wird gespeichert
// und von anderen Fahrten wiederverwendet (Idee aus Träwelling, eigener Code). Benutzt von der Funktion «route»
// (Kopie in supabase/functions/route/lib/).
import { dist, lineKm } from "./geo.js";

// Halt und Linie dürfen so weit auseinander liegen (Bahnhofskoordinate liegt nicht immer auf dem Gleis)
export const SNAP_KM = 0.6;
// Gespeichertes Stück passt zu zwei Punkten, wenn beide Enden so nahe sind
export const NEAR_KM = 0.4;
// Rang der Quelle: besser ersetzt schlechter
export const RANK = { ojp: 4, tr: 3, mix: 3, brouter: 2 };

function nearest(line, c, from) {
  let bi = -1, bd = Infinity;
  for (let i = from; i < line.length; i++) { const d = dist(line[i], c); if (d < bd) { bd = d; bi = i; } }
  return [bi, bd];
}

/** Stück plausibel? Keine Luftlinie (zu wenige Punkte) und kein grosser Umweg. */
export function goodPiece(p) {
  const direct = dist(p.a, p.b);
  if (direct < 0.05) return false;
  if (p.line.length < (direct > 1 ? 3 : 2)) return false;
  return p.km >= direct * 0.8 && p.km <= direct * 2.5 + 5;
}

/**
 * Linie an den Halten zerschneiden. line: [[lat, lon], …], stops: [[lat, lon], …] in Fahrtrichtung.
 * Halte, die nicht nahe der Linie liegen, werden übersprungen (das Stück geht dann bis zum nächsten passenden Halt).
 * → [{ a, b, line, km }] (a, b = Koordinaten der Halte)
 */
export function splitAtStops(line, stops) {
  if (!Array.isArray(line) || line.length < 2 || !Array.isArray(stops)) return [];
  const out = [];
  let prev = null;
  for (const c of stops) {
    if (!Array.isArray(c) || c.length !== 2) continue;
    const [i, d] = nearest(line, c, prev ? prev.i : 0);
    if (i < 0 || d > SNAP_KM) continue;
    if (prev && i > prev.i) {
      const part = line.slice(prev.i, i + 1);
      out.push({ a: prev.c, b: c, line: part, km: Math.round(lineKm(part) * 100) / 100 });
    }
    if (!prev || i > prev.i) prev = { i, c };
  }
  return out.filter(goodPiece);
}

/** Bestes gespeichertes Stück für a → b (auch in Gegenrichtung, dann umgedreht). cands: [{ a_lat, a_lon, b_lat, b_lon, line, km, rank }] */
export function findPiece(cands, a, b) {
  let best = null;
  for (const s of cands || []) {
    const sa = [s.a_lat, s.a_lon], sb = [s.b_lat, s.b_lon];
    const fwd = dist(sa, a) < NEAR_KM && dist(sb, b) < NEAR_KM, back = !fwd && dist(sa, b) < NEAR_KM && dist(sb, a) < NEAR_KM;
    if (!(fwd || back) || !Array.isArray(s.line) || s.line.length < 2) continue;
    if (!best || s.rank > best.rank) best = { line: back ? [...s.line].reverse() : s.line, km: s.km, rank: s.rank };
  }
  return best;
}

/** Bestehenden Eintrag zu einem Stück suchen (gleiche Richtung). */
export const sameEnds = (s, p) => dist([s.a_lat, s.a_lon], p.a) < NEAR_KM && dist([s.b_lat, s.b_lon], p.b) < NEAR_KM;

/** Rahmen um Punkte (mit Rand), für die Abfrage der Datenbank. */
export function bbox(points, pad = 0.01) {
  const la = points.map((p) => p[0]), lo = points.map((p) => p[1]);
  return [Math.min(...la) - pad, Math.min(...lo) - pad, Math.max(...la) + pad, Math.max(...lo) + pad];
}

/** Rang einer gespeicherten Fahrtlinie nach Quelle (details.rs, details.ojp). */
export const rankOfTrip = (t) => (t.details?.rs === "tr" ? RANK.tr : t.details?.rs === "mix" ? RANK.mix : t.details?.ojp && t.details?.rv ? RANK.ojp - 1 : RANK.brouter);
