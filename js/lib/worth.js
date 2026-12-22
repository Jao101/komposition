// Was hätten die eigenen Fahrten ohne Abo gekostet, und wie viel hat das Abo gespart? Reine Rechnung, ohne Netz und ohne DOM.
// Fahrten mit direktem Umstieg zählen als ein Billett (sonst wäre die Summe zu hoch). Geholt werden die Preise in js/worth.js.
import { modeOf } from "./modes.js";
import { atNight } from "./fares.js";
import { passOf, upgradeOn } from "./passes.js";
import { ticketOf, ticketKind, klOf, aboKl, isGratis } from "./tickets.js";

const nn = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const inBox = (c) => c && c[0] > 45.8 && c[0] < 47.83 && c[1] > 5.9 && c[1] < 10.55;
const ends = (t) => { const L = (t.stops || []).filter((s) => s.c); return [L[0]?.c, L.at(-1)?.c]; };
/** Nur Fahrten innerhalb der Schweiz (grob) haben einen Preis. Ohne Koordinaten: versuchen. */
export const inSwiss = (t) => { const [a, b] = ends(t); return !!t.from_station && !!t.to_station && t.from_station !== t.to_station && (!a || inBox(a)) && (!b || inBox(b)); };

const UP_MIN = 2; // Klassenwechsel gibt es laut SBB ab CHF 2
const legKey = (t) => `${nn(t.from_station)}>${nn(t.to_station)}:${modeOf(t.category)}`;
/** Gleiche Strecke mit dem gleichen Verkehrsmittel kostet gleich viel. */
export const unitKey = (L) => L.map(legKey).join("|");

/** Fahrten zu Billetten zusammenfassen: gleicher Bahnhof, höchstens 60 Minuten Umstieg, gleiches Billett, kein Weg zurück. → [[Fahrt, …]] */
export function unitsOf(trips) {
  const T = trips.filter(inSwiss).sort((a, b) => Date.parse(a.dep || a.traveled_on) - Date.parse(b.dep || b.traveled_on) || a.id - b.id), out = [];
  for (const t of T) {
    const u = out.at(-1), p = u?.at(-1), gap = p ? (Date.parse(t.dep) - Date.parse(p.arr)) / 6e4 : NaN;
    if (u && u.length < 6 && gap >= -10 && gap <= 60 && nn(p.to_station) === nn(t.from_station) && !u.some((x) => nn(x.from_station) === nn(t.to_station)) && ticketOf(p) === ticketOf(t) && (p.details?.class || "") === (t.details?.class || "")) u.push(t);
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

/** Kosten eines Billetts: { full: ohne Abo, half: mit Halbtax, pay: wirklich bezahlt; null = Preis muss man selbst eintragen }.
 *  Das Billett der Fahrt zählt vor den Abos aus dem Profil, ein selbst eingetragener Preis vor allem anderen.
 *  Abo der 2. Klasse, aber 1. Klasse gefahren: Es kostet den Klassenwechsel (up), also die Differenz der beiden Klassen, mit GA oder Halbtax zum halben Preis.
 *  Teilweise gedeckte Strecken zählen als nicht gedeckt (lieber zu wenig gespart als zu viel). */
export function costOf(e, unit, abos, dayUp = false) {
  const one = klOf(unit[0], abos) === "1" && e.f[2] > 0 && e.f[2] <= 2.5 * e.f[0] ? 2 : 0, full = e.f[one], half = e.f[one + 1] || full;
  const kind = ticketKind(ticketOf(unit[0])), P = unit.map((t) => t.price).filter((p) => p != null), r = (pay, up = false) => ({ full, half, pay, up });
  const covered = (red, kl) => (one && kl !== "1" ? r(Math.max(UP_MIN, Math.round((red ? half - (e.f[1] || e.f[0]) : full - e.f[0]) * 100) / 100), true) : r(0));
  if (dayUp && one && !P.length) return r(costOf(e, unit.map((t) => ({ ...t, details: { ...t.details, class: "2. Klasse" } })), abos).pay); // Tages-Upgrade: bezahlt wird wie in der 2. Klasse, das Upgrade kommt einmal pro Tag dazu
  if (P.length) return r(P.reduce((a, b) => a + b, 0));
  if (kind === "ga" && !e.m) return covered(true, aboKl(ticketOf(unit[0]), abos));
  if (kind === "free") return isGratis(ticketOf(unit[0])) ? r(0) : covered(abos.ga || abos.ht, abos.kl);
  if (kind) return r(kind === "ga" || kind === "half" ? half : kind === "full" ? full : null);
  const ids = new Set(abos.routes.flatMap((x) => x.ids.map(Number)));
  const free = !e.m && (abos.ga || (abos.night && !one && unit.every((t) => t.dep && atNight(t.dep)))) || (ids.size > 0 && e.ids.length > 1 && e.ids.every((i) => ids.has(i)));
  return free ? covered(abos.ga || abos.ht, abos.kl) : r(abos.ga || abos.ht ? half : full);
}

/** get(key): Eintrag, null (kein Preis) oder undefined (noch nicht geholt).
 *  → { full, pay, half, trips, none: Fahrten ohne Preis, open: Fahrten, bei denen der eigene Preis fehlt, pass: Fahrten mit Pass, by: [[Billett, Fahrten, gespart]], todo: [Billette, die noch fehlen, häufigste zuerst], total } */
export function worthOf(trips, abos, get, passes = []) {
  const r = { full: 0, pay: 0, half: 0, trips: 0, none: 0, open: 0, pass: 0, by: [], todo: [], total: trips.length }, need = new Map(), by = new Map(), ups = new Map();
  const onPass = trips.filter((t) => passOf(t, passes)), T = trips.filter((t) => !onPass.includes(t)); // Fahrten mit Pass (Interrail) werden beim Pass gerechnet
  r.pass = onPass.length; r.none = T.filter((t) => !inSwiss(t)).length;
  const dayKey = (t) => `${t.traveled_on}|${ticketOf(t)}`, dayPaid = new Set(trips.filter((t) => t.price != null && /tageskarte|ticket/i.test(ticketOf(t))).map(dayKey)); // Tageskarte: ein Preis pro Tag reicht
  const add = (u) => {
    const k = unitKey(u), e = get(k);
    if (e) {
      const up = upgradeOn(u[0].traveled_on, passes), first = klOf(u[0], abos) === "1" && !u.some((t) => t.price != null), c = costOf(e, u, abos, !!up); if (c.pay === null && dayPaid.has(dayKey(u[0]))) c.pay = 0;
      if (c.pay === null) { r.open += u.length; return; }
      r.full += c.full; r.pay += c.pay; r.half += c.half; r.trips += u.length;
      const b = ticketOf(u[0]), x = by.get(b) || [b, 0, 0]; x[1] += u.length; x[2] += c.full - c.pay; by.set(b, x);
      if (up && first && !ups.has(up)) { ups.set(up, 1); r.pay += +up.price || 0; x[2] -= +up.price || 0; }
    }
    else if (e === null) { if (u.length > 1) u.forEach((t) => add([t])); else r.none++; } // Kette ohne Preis: einzeln rechnen
    else need.set(k, [u, (need.get(k)?.[1] || 0) + u.length]);
  };
  unitsOf(T).forEach(add);
  for (const k of ["full", "pay", "half"]) r[k] = Math.round(r[k] * 100) / 100;
  r.by = [...by.values()].sort((a, b) => b[1] - a[1]); r.todo = [...need.values()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  return r;
}
/** «2'340» */
export const francs = (x) => String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, "'");
