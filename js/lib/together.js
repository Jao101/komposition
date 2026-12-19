// «Zusammen unterwegs»: andere Fahrten im selben Fahrzeug (gleiche Gattung und Nummer, gleicher Tag, Fahrzeiten überschneiden sich).
// Nur die Nummer zu vergleichen reicht nicht: Bus 880 oder IC 1 fahren mehrmals am Tag, Tram 1 und IC 1 haben dieselbe Nummer.
import { modeOf } from "./modes.js";

const cat = (t) => String(t.category || "").trim().toUpperCase();
const ms = (x) => (x ? Date.parse(x) : NaN);
const norm = (n) => String(n || "").toLowerCase().replace(/\s+/g, " ").trim();

/** Sind a und b im selben Fahrzeug unterwegs? */
export function sameRide(a, b) {
  if (!a.train || String(a.train) !== String(b.train) || a.traveled_on !== b.traveled_on || cat(a) !== cat(b)) return false;
  const a0 = ms(a.dep), a1 = ms(a.arr), b0 = ms(b.dep), b1 = ms(b.arr);
  if ([a0, a1, b0, b1].every(Number.isFinite)) return a0 < b1 && b0 < a1; // Zeiten überschneiden sich
  if (Number.isFinite(a0) && Number.isFinite(b0)) return Math.abs(a0 - b0) < 3 * 3600e3 && (norm(a.from_station) === norm(b.from_station) || norm(a.to_station) === norm(b.to_station));
  return norm(a.from_station) === norm(b.from_station) && norm(a.to_station) === norm(b.to_station); // ohne Zeiten nur bei gleicher Strecke
}

/** Andere Personen im selben Fahrzeug wie t (ohne private Fahrten, ohne eigene). */
export const ridesWith = (t, trips) => (trips || []).filter((o) => o.id !== t.id && o.user_id !== t.user_id && !o.is_private && sameRide(t, o));

/** Gemeinsames Teilstück zweier Fahrten { from, to } (Namen) oder null. */
export function sharedPart(a, b) {
  const A = (a.stops || []).map((s) => norm(s.n)), B = (b.stops || []).map((s) => norm(s.n));
  const both = (a.stops || []).filter((s, i) => B.includes(A[i]));
  if (both.length >= 2) return { from: both[0].n, to: both[both.length - 1].n };
  return null;
}

/** «Zug», «Bus», «Tram», «Schiff» … für den Satz «im selben …». */
export function vehicleWord(t) {
  return { rail: "Zug", tram: "Tram", metro: "Metro", bus: "Bus", ship: "Schiff", cable: "Wagen" }[modeOf(t.category)] || "Zug";
}
