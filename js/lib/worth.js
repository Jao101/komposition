// Was hätten die eigenen Fahrten ohne Abo gekostet, und wie viel hat das Abo gespart? Reine Rechnung, ohne Netz und ohne DOM.
// Fahrten mit direktem Umstieg zählen als ein Billett (sonst wäre die Summe zu hoch). Geholt werden die Preise in js/worth.js.
import { modeOf } from "./modes.js";
import { atNight } from "./fares.js";

const nn = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const inBox = (c) => c && c[0] > 45.8 && c[0] < 47.83 && c[1] > 5.9 && c[1] < 10.55;
const ends = (t) => { const L = (t.stops || []).filter((s) => s.c); return [L[0]?.c, L.at(-1)?.c]; };
/** Nur Fahrten innerhalb der Schweiz (grob) haben einen Preis. Ohne Koordinaten: versuchen. */
export const inSwiss = (t) => { const [a, b] = ends(t); return !!t.from_station && !!t.to_station && t.from_station !== t.to_station && (!a || inBox(a)) && (!b || inBox(b)); };

const legKey = (t) => `${nn(t.from_station)}>${nn(t.to_station)}:${modeOf(t.category)}`;
/** Gleiche Strecke mit dem gleichen Verkehrsmittel kostet gleich viel. */
export const unitKey = (L) => L.map(legKey).join("|");

/** Fahrten zu Billetten zusammenfassen: gleicher Bahnhof, höchstens 60 Minuten Umstieg, kein Weg zurück. → [[Fahrt, …]] */
export function unitsOf(trips) {
  const T = trips.filter(inSwiss).sort((a, b) => Date.parse(a.dep || a.traveled_on) - Date.parse(b.dep || b.traveled_on) || a.id - b.id), out = [];
  for (const t of T) {
    const u = out.at(-1), p = u?.at(-1), gap = p ? (Date.parse(t.dep) - Date.parse(p.arr)) / 6e4 : NaN;
    if (u && u.length < 6 && gap >= -10 && gap <= 60 && nn(p.to_station) === nn(t.from_station) && !u.some((x) => nn(x.from_station) === nn(t.to_station))) u.push(t);
    else out.push([t]);
  }
  return out;
}

/** Eintrag aus der Antwort von «/fare»: f = [2. Kl. voll, 2. Kl. Halbtax, 1. Kl. voll, 1. Kl. Halbtax], ids = Haltestellen, m = mit Bergbahn. null: kein Preis. */
export function entryOf(answer, sections) {
  const p = (k, h) => answer?.fares?.[k]?.[h] || 0, f = [p("2nd", "full"), p("2nd", "halfFare"), p("1st", "full"), p("1st", "halfFare")];
  if (!(f[0] > 0)) return null;
  const ids = [...new Set(sections.flatMap((s) => [s.departure, ...(s.journey.passList || []), s.arrival]).map((x) => +(x?.station?.id || 0)).filter(Boolean))];
  return { f, ids, m: sections.some((s) => /^(CC|GB|PB|SL|FUN|ASC)$/.test(s.journey.category || "")) ? 1 : 0 };
}

/** Kosten eines Billetts: { full: ohne Abo, pay: mit den Abos }. Teilweise gedeckte Strecken zählen als nicht gedeckt (lieber zu wenig gespart als zu viel). */
export function costOf(e, unit, abos) {
  const one = abos.kl === "1" && e.f[2] > 0 && e.f[2] <= 2.5 * e.f[0] ? 2 : 0, full = e.f[one], half = e.f[one + 1] || full;
  const ids = new Set(abos.routes.flatMap((r) => r.ids.map(Number)));
  const free = !e.m && (abos.ga || (abos.night && abos.kl === "2" && unit.every((t) => t.dep && atNight(t.dep)))) || (ids.size > 0 && e.ids.length > 1 && e.ids.every((i) => ids.has(i)));
  return { full, pay: free ? 0 : abos.ga || abos.ht ? half : full, half };
}

/** get(key): Eintrag, null (kein Preis) oder undefined (noch nicht geholt).
 *  → { full, pay, half, trips, none: Fahrten ohne Preis, todo: [Billette, die noch fehlen], total } */
export function worthOf(trips, abos, get) {
  const r = { full: 0, pay: 0, half: 0, trips: 0, none: trips.filter((t) => !inSwiss(t)).length, todo: [], total: trips.length }, seen = new Set();
  const add = (u) => {
    const k = unitKey(u), e = get(k);
    if (e) { const c = costOf(e, u, abos); r.full += c.full; r.pay += c.pay; r.half += c.half; r.trips += u.length; }
    else if (e === null) { if (u.length > 1) u.forEach((t) => add([t])); else r.none++; } // Kette ohne Preis: einzeln rechnen
    else if (!seen.has(k)) { seen.add(k); r.todo.push(u); }
  };
  unitsOf(trips).forEach(add);
  for (const k of ["full", "pay", "half"]) r[k] = Math.round(r[k] * 100) / 100;
  return r;
}
/** «2'340» */
export const francs = (x) => String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, "'");
