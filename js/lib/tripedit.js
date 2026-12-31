// «Fahrt bearbeiten»: Bahnhöfe, Datum, Zeiten ändern. Reine Funktionen (getestet in tests/unit/tripedit.test.mjs).
import { localInput, localDate, hm, depTz, arrTz } from "./format.js";
import { lineNameOf } from "./trwl.js";
import { modeOf } from "./modes.js";
import { seriesOnly } from "./types.js";

const key = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const DAY = 864e5;

/** Ortszeit (Datum «2026-12-20», Zeit «14:05») in einer Zeitzone → ISO-Zeit (UTC). */
export function zonedIso(date, time, tz = "Europe/Zurich") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !/^\d{1,2}:\d{2}$/.test(time || "")) return null;
  const want = Date.parse(`${date}T${time.padStart(5, "0")}:00Z`);
  let t = want;
  for (let i = 0; i < 3; i++) t += want - Date.parse(localInput(t, tz) + ":00Z"); // Abstand der Zeitzone, zweimal wegen Sommerzeit
  return new Date(t).toISOString();
}

/** Abstand der Ortszeit zu UTC (ms) zu einem Zeitpunkt. */
const offset = (at, tz) => { const m = Math.floor(+new Date(at) / 6e4) * 6e4; return Date.parse(localInput(m, tz) + ":00Z") - m; };

/**
 * Neue Bahnhöfe innerhalb des bisherigen Laufwegs (z. B. früher ausgestiegen): Teilstück davon, sonst null.
 * Halte ohne Namen (Wegpunkte) zwischen den beiden bleiben.
 */
export function sliceStops(stops, from, to) {
  const L = Array.isArray(stops) ? stops : [];
  const i = L.findIndex((s) => s?.n && key(s.n) === key(from));
  if (i < 0) return null;
  const j = L.findIndex((s, k) => k > i && s?.n && key(s.n) === key(to));
  if (j < 0) return null;
  return L.slice(i, j + 1).map((s, k, A) => { if (k && k < A.length - 1) return s; const { ab, ...r } = s; return ab && !k ? { ...r, t: ab } : r; }) // Einstieg: Abfahrt zählt, Ausstieg: Ankunft
    .map((s, k, A) => { if (!s.x || (k && k < A.length - 1)) return s; const { x, ...r } = s; return r; }); // selbst gewählt: nicht mehr «ergänzt»
}

/**
 * Datum und Zeiten neu setzen. Zeiten in Ortszeit des Abfahrts- bzw. Ankunftsorts; leer = keine Zeit.
 * Ankunft vor Abfahrt = am nächsten Tag. Zeiten der Halte werden mit der Abfahrt verschoben.
 * → { traveled_on, dep, arr, stops }
 */
export function applyTimes(t, { date, dep, arr }) {
  const stops = Array.isArray(t.stops) ? t.stops : [], dz = stops[0]?.z || "Europe/Zurich", az = stops.at(-1)?.z || dz;
  const d = zonedIso(date, dep, dz);
  let a = arr ? zonedIso(date, arr, az) : null;
  for (let k = 1; a && d && Date.parse(a) <= Date.parse(d); k++) a = zonedIso(new Date(Date.parse(date + "T12:00Z") + k * DAY).toISOString().slice(0, 10), arr, az); // gleiche Uhrzeit am nächsten Tag
  // Nach der Uhr verschieben, nicht nach Stunden: In der Nacht der Zeitumstellung ist der Abstand zwischen zwei Halten sonst falsch
  const shift = d && t.dep ? Date.parse(d) - Date.parse(t.dep) + offset(d, dz) - offset(t.dep, dz) : 0, moved = d && t.dep && Date.parse(d) !== Date.parse(t.dep);
  let last = d ? Date.parse(d) : 0;
  const move = (iso, z) => { const wall = Date.parse(iso) + offset(iso, z) + shift; let u = wall - offset(wall, z); u = wall - offset(u, z); return new Date((last = Math.max(last, u))).toISOString(); };
  const out = stops.map((s) => { if (!s?.t || !moved) return s; const z = s.z || "Europe/Zurich", n = { ...s, t: move(s.t, z) }; if (s.ab) n.ab = move(s.ab, z); return n; });
  return { traveled_on: date || t.traveled_on, dep: d, arr: d ? a : null, stops: out };
}

/** Zeit (hh:mm) und Datum einer Fahrt für das Formular, in Ortszeit. */
export const timeOf = (iso, tz) => (iso ? localInput(iso, tz).slice(11, 16) : "");
export const dateOf = (t) => t.traveled_on || (t.dep ? localDate(t.dep, t.stops?.[0]?.z) : "");

/**
 * Andere Fahrt, die sich mit t um mehr als 5 Minuten überschneidet, sonst null. Verspätung zählt mit: Wer in einen
 * verspäteten Zug umsteigt, war nach Fahrplan kurz in beiden. Kleine Überschneidungen sind bei knappen Umstiegen normal.
 */
export function overlapping(t, list) {
  if (!t.dep || !t.arr) return null;
  return list.find((o) => {
    if (!o.dep || !o.arr || (t.id && o.id === t.id) || (t.client_id && o.client_id === t.client_id)) return false;
    const [a, b] = [o, t].sort(byDep);
    return clash(a, b);
  }) || null;
}
const ms = Date.parse;
const byDep = (x, y) => ms(x.dep) - ms(y.dep) || ms(x.arr) - ms(y.arr);
const clash = (a, b) => ms(a.arr) - ms(b.dep) - (b.delay_min || 0) * 6e4 > 5 * 6e4; // a fährt zuerst ab

/** Alle Paare, die sich überschneiden und bei denen isNew(Fahrt) für mindestens eine gilt (nach einem Import); neuste zuerst. */
export function clashes(list, isNew = () => true) {
  const L = list.filter((t) => t.dep && t.arr).sort(byDep), out = [];
  L.forEach((a, i) => { for (let k = i + 1; k < L.length && ms(L[k].dep) < ms(a.arr); k++) if (clash(a, L[k]) && (isNew(a) || isNew(L[k]))) out.push([a, L[k]]); });
  return out.reverse();
}

/** Was an einer Fahrt vor dem Speichern nicht stimmen kann: [Titel, Text] für die Rückfrage, sonst null. */
export function doubt(t, list, { times = true, nrs = true } = {}) {
  const o = times && overlapping(t, list), n = nrs && modeOf(t.category) === "rail" && seriesOnly(t.vehicle_numbers || [], t.operator);
  const L = [];
  if (o) L.push(`Du hast schon ${lineNameOf(o)} ${o.from_station} – ${o.to_station}, ${hm(o.dep, depTz(o))} bis ${hm(o.arr, arrTz(o))}. Diese Fahrt geht von ${hm(t.dep, depTz(t))} bis ${hm(t.arr, arrTz(t))}.`);
  if (n) L.push(`«${n}» ist nur die Baureihe. Bei der Fahrzeugnummer fehlen die letzten drei Ziffern.`);
  return L.length ? [o ? "Zeiten überschneiden sich" : "Nummer unvollständig", L.join(" ")] : null;
}

/** Wo man gesessen ist: Wagennummer, sonst «6. von vorne» (wv, beim Einstieg gezählt), sonst nur die Position in der Reihung */
export const wagenText = (d) => d?.wagon || (d?.wv ? `${d.wv}. von vorne` : d?.wpos ? `${d.wpos}. Fahrzeug` : "");
/** Wagen auf der Live-Seite noch wählbar? Nur eigene Fahrten von heute, danach gibt es die Wagenreihung nicht mehr. */
export const wagenWahl = (t, today) => !t.wait && !!t.details?.fz?.no && t.details.fz.date === today;
