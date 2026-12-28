// «Zusammen unterwegs»: andere Fahrten im selben Fahrzeug (gleiche Gattung und Nummer, gleicher Tag, Fahrzeiten überschneiden sich).
// Nur die Nummer zu vergleichen reicht nicht: Bus 880 oder IC 1 fahren mehrmals am Tag, Tram 1 und IC 1 haben dieselbe Nummer.
import { modeOf } from "./modes.js";
import { lineNo } from "./format.js";
import { journeyNo, sameStation } from "./trwl.js";

const cat = (t) => String(t.category || "").trim().toUpperCase();
const ms = (x) => (x ? Date.parse(x) : NaN);
const norm = (n) => String(n || "").toLowerCase().replace(/\s+/g, " ").trim();

/** Fahren a und b in Gegenrichtung? Bei Tram und Bus ist die Nummer nur die Linie, sie gilt in beide Richtungen. */
function opposite(a, b) {
  const names = (t) => (t.stops?.length > 1 ? t.stops.map((s) => norm(s.n)) : [norm(t.from_station), norm(t.to_station)]), A = names(a), B = names(b);
  const both = A.filter((n) => n && B.includes(n) && A.indexOf(n) === A.lastIndexOf(n) && B.indexOf(n) === B.lastIndexOf(n)); // zweimal bediente Halte (Schleife) sagen nichts aus
  return both.length > 1 && B.indexOf(both[0]) > B.indexOf(both.at(-1));
}

const run = (t) => (modeOf(t.category) === "rail" ? journeyNo(t) : "");
/**
 * Zusatz zu sameRide(a, b): Eigene Check-ins speichern in train die Linie («12»), importierte die Zugnummer («19252»).
 * Zugnummer bei beiden bekannt (auch aus details.ojp.j): Sie entscheidet. Sonst zählen gleiche Gattung und Linie.
 * Mit Zugnummer genügt ein gemeinsamer Ein- oder Ausstieg zur gleichen Planzeit (±1 Min.). Nur mit Linie müssen beide Enden passen
 * oder ein zweiter gemeinsamer Halt: Eine S 5 fährt oft zur gleichen Minute in beide Richtungen. Nur Züge.
 */
function sameTrain(a, b) {
  if (a.traveled_on !== b.traveled_on || modeOf(a.category) !== "rail" || modeOf(b.category) !== "rail") return false;
  const ra = run(a), rb = run(b), la = lineNo(a);
  if (ra && rb ? ra !== rb : !(cat(a) && cat(a) === cat(b) && la && la === lineNo(b))) return false;
  const eq = (x, y, m, n) => Number.isFinite(ms(x)) && Math.abs(ms(x) - ms(y)) <= 6e4 && (norm(m) === norm(n) || sameStation(m, n));
  if (!(ms(a.dep) < ms(b.arr) && ms(b.dep) < ms(a.arr))) return false;
  const e = eq(a.dep, b.dep, a.from_station, b.from_station), z = eq(a.arr, b.arr, a.to_station, b.to_station);
  if ((e && z) || (ra && rb)) return e || z;
  const B = (b.stops || []).map((s) => norm(s.n));
  return (e || z) && (a.stops || []).filter((s) => B.includes(norm(s.n))).length > 1 && !opposite(a, b);
}

/** Sind a und b im selben Fahrzeug unterwegs? */
export function sameRide(a, b) {
  if (sameTrain(a, b)) return true;
  if (!a.train || String(a.train) !== String(b.train) || a.traveled_on !== b.traveled_on || cat(a) !== cat(b) || opposite(a, b)) return false;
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

/**
 * Fahrten in Gruppen «im selben Fahrzeug» (Reihenfolge wie in trips, die Gruppe steht dort, wo ihre erste Fahrt steht).
 * Private Fahrten anderer kommen in keine Gruppe. me: eigene user_id (eigene private Fahrten dürfen in die Gruppe). max: nach so vielen Gruppen aufhören.
 */
export function groupRides(trips, me = null, max = Infinity) {
  const out = [], used = new Set(), T = trips || [];
  const ok = (t) => !t.is_private || t.user_id === me;
  // Nur Fahrten vom gleichen Tag vergleichen (sonst jede mit jeder: bei Tausenden spürbar langsam)
  const by = new Map(), key = (t) => t.traveled_on;
  for (const t of T) if (t.train && ok(t)) { const k = key(t); by.has(k) ? by.get(k).push(t) : by.set(k, [t]); }
  for (const t of T) {
    if (out.length >= max) break;
    if (used.has(t)) continue;
    used.add(t);
    const g = [t];
    if (ok(t) && t.train) for (const o of by.get(key(t))) if (!used.has(o) && !g.some((x) => x.user_id === o.user_id) && g.some((x) => sameRide(x, o))) { g.push(o); used.add(o); }
    out.push(g);
  }
  return out;
}

/** Hauptfahrt einer Gruppe: die eigene, sonst die erste. */
export const groupMain = (g, me) => g.find((t) => t.user_id === me) || g[0];
