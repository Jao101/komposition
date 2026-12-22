import { minutes, lineNo } from "./format.js";
import { typeOf, namedUnit } from "./types.js";
import { count, uniq } from "./util.js";

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export const years = (trips) => uniq(trips.map((t) => t.traveled_on.slice(0, 4))).sort().reverse();

/** Fahrzeug-Nummern einer Fahrt (nur echte Triebzug-/Loknummern «502 015»). */
/** Zeitpunkt der Fahrt (Abfahrt, sonst Mittag des Reisetags), für die Reihenfolge. */
export const tripTime = (t) => Date.parse(t.dep) || Date.parse((t.traveled_on || "") + "T12:00:00") || 0;
/** Fahrten nach Fahrzeit, neueste zuerst (nicht nach Erfassung: Nachgetragenes steht so am richtigen Tag); gleiche Zeit: zuletzt erfasste zuerst. */
export const byTime = (T) => [...T].sort((a, b) => tripTime(b) - tripTime(a) || b.id - a.id);
export const unitsOf = (t) => (t.vehicle_numbers || []).filter((n) => /^\d{3} \d{3}$/.test(n) || namedUnit(n));

export function summarize(trips, year = "") {
  const T = year ? trips.filter((t) => t.traveled_on.startsWith(year)) : trips;
  const km = T.reduce((n, t) => n + (+t.km || 0), 0);
  const min = T.reduce((n, t) => n + minutes(t), 0);
  const delay = T.reduce((n, t) => n + (t.delay_min || 0), 0);
  const points = T.reduce((n, t) => n + (t.points || 0), 0);
  const price = T.reduce((n, t) => n + (t.price || 0), 0);
  const vehicles = count(T.flatMap((t) => unitsOf(t)));
  const stations = count(T.flatMap((t) => (t.stops || []).filter((s) => !s.x).map((s) => s.n))); // x: aus dem Fahrplan ergänzt, nicht sicher
  const perMonth = Array(12).fill(0), perDay = Array(7).fill(0);
  for (const t of T) {
    const d = new Date(t.traveled_on + "T12:00:00");
    perMonth[d.getMonth()] += +t.km || 0;
    perDay[(d.getDay() + 6) % 7] += 1;
  }
  return {
    trips: T, n: T.length, km, min, delay, points, price, vehicles, stations,
    operators: count(T.map((t) => t.operator)),
    types: count(T.flatMap((t) => { const a = uniq(unitsOf(t).map((n) => typeOf(n, t.operator)).filter(Boolean)); return a.length ? a : [t.vehicle_type]; })),
    categories: count(T.map((t) => t.category)),
    routes: count(T.map((t) => `${t.from_station} → ${t.to_station}`)),
    longest: T.reduce((b, t) => (!b || (+t.km || 0) > (+b.km || 0) ? t : b), null),
    worstDelay: T.reduce((b, t) => (!b || t.delay_min > b.delay_min ? t : b), null),
    perMonth: perMonth.map((v, i) => ({ label: MONTHS[i], value: Math.round(v) })),
    perDay: perDay.map((v, i) => ({ label: DAYS[i], value: v })),
    streak: longestStreak(T.map((t) => t.traveled_on)),
  };
}

/** Längste Serie aufeinanderfolgender Tage mit Fahrt. */
export function longestStreak(dates) {
  const d = uniq(dates).sort();
  let best = d.length ? 1 : 0, cur = 1;
  for (let i = 1; i < d.length; i++) {
    const diff = Math.round((new Date(d[i] + "T12:00:00") - new Date(d[i - 1] + "T12:00:00")) / 864e5);
    cur = diff === 1 ? cur + 1 : 1;
    best = Math.max(best, cur);
  }
  return best;
}

/** album: { owned, full } aus lib/album.js. netz: Stand von «Schweiz freifahren» { part, full }, falls schon gerechnet. */
export function badges(trips, netz = null, album = null) {
  const s = summarize(trips);
  const hour = (t) => (t.dep ? +new Date(t.dep).toLocaleString("de-CH", { hour: "2-digit", hour12: false, timeZone: "Europe/Zurich" }) % 24 : -1);
  // [Symbol, Name, erreicht, bisher, Ziel]: bisher/Ziel nur bei Abzeichen, die man Schritt für Schritt sammelt (für «Nächstes Ziel»)
  const top = s.vehicles[0]?.[1] || 0;
  const part = netz?.part || 0, p100 = Math.floor(part * 100 + 1e-9), full = netz?.full || 0;
  return [
    ["ticket", "Erste Fahrt", s.n >= 1, s.n, 1], ["ticket", "10 Fahrten", s.n >= 10, s.n, 10], ["ticket", "100 Fahrten", s.n >= 100, s.n, 100],
    ["route", "1000 km", s.km >= 1000, Math.round(s.km), 1000], ["route", "10 000 km", s.km >= 10000, Math.round(s.km), 10000],
    ["train", "25 Fahrzeuge", s.vehicles.length >= 25, s.vehicles.length, 25], ["train", "Stammfahrzeug (5×)", top >= 5, top, 5],
    ["pin", "50 Bahnhöfe", s.stations.length >= 50, s.stations.length, 50],
    ["clock", "60 Min. Verspätung", trips.some((t) => t.delay_min >= 60)],
    ["moon", "Nachteule (nach 23 Uhr)", trips.some((t) => hour(t) >= 23)],
    ["sun", "Frühzug (vor 6 Uhr)", trips.some((t) => { const h = hour(t); return h >= 0 && h < 6; })],
    ["cal", "5 Tage in Folge", s.streak >= 5, s.streak, 5],
    ["map", "10 % der Schweiz", part >= 0.1, p100, 10], ["map", "25 % der Schweiz", part >= 0.25, p100, 25], ["map", "50 % der Schweiz", part >= 0.5, p100, 50],
    ["map", "Kanton komplett", full >= 1, full, 1],
    ["book", "10 Baureihen", (album?.owned || 0) >= 10, album?.owned || 0, 10], ["book", "Baureihe komplett", (album?.full || 0) >= 1, album?.full || 0, 1],
  ].map(([icon, name, ok, have, need]) => ({ icon, name, ok, ...(need ? { have: Math.min(have, need), need } : {}) }));
}

// ---- Pünktlichkeit ----
export const DELAY_LIMITS = [1, 3, 5, 10, 15];
const BUCKETS = [["Pünktlich", 0, 0], ["1–4 Min.", 1, 4], ["5–9 Min.", 5, 9], ["10–14 Min.", 10, 14], ["15–29 Min.", 15, 29], ["30–59 Min.", 30, 59], ["60+ Min.", 60, Infinity]];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** Linie für die Statistik: «S 7», «IR 36»; lange Zugnummern (EC 123, Zug 18566) zählen nur mit der Gattung. */
export const lineKey = (t) => { const c = String(t.category || "").trim(), n = lineNo(t); return c ? (n ? `${c} ${n}` : c) : ""; };
/** Pünktlichkeits-Wert: Anteil der Fahrten, die weniger als `limit` Minuten Verspätung hatten. */
export function punctuality(trips, limit = 5) {
  const D = trips.map((t) => Math.max(0, +t.delay_min || 0));
  const late = D.filter((d) => d >= limit).length;
  const ops = new Map(), lines = new Map();
  const add = (m, k, d) => { const o = m.get(k) || { name: k, n: 0, late: 0, sum: 0 }; o.n++; o.sum += d; if (d >= limit) o.late++; m.set(k, o); };
  trips.forEach((t, i) => {
    add(ops, String(t.operator || "").replace(/-.*/, "") || "Unbekannt", D[i]);
    const ln = lineKey(t); if (ln) add(lines, ln, D[i]);
  });
  const fin = (m) => [...m.values()].map((o) => ({ ...o, score: pct(o.n - o.late, o.n), avg: Math.round((o.sum / o.n) * 10) / 10 }));
  return {
    n: trips.length, late, score: pct(trips.length - late, trips.length),
    buckets: BUCKETS.map(([label, lo, hi]) => ({ label, value: D.filter((d) => d >= lo && d <= hi).length })),
    operators: fin(ops).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
    // Linien mit mindestens 2 Fahrten, die unpünktlichsten zuerst
    lines: fin(lines).filter((o) => o.n >= 2).sort((a, b) => a.score - b.score || b.avg - a.avg || b.n - a.n),
    measured: trips.filter((t) => t.details?.rt).length, // echte Ankunft automatisch gespeichert (Live-Daten)
  };
}

// ---- Kalender-Raster (Aktivität pro Tag) ----
export const CAL_METRICS = [["n", "Fahrten"], ["km", "Kilometer"], ["min", "Zeit"]];
const DAY = 864e5, utc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Raster Mo–So in Wochenspalten. Mit Jahr: ganzes Jahr, sonst die letzten 53 Wochen bis `today` (YYYY-MM-DD). */
export function calendar(trips, { year = "", metric = "n", today } = {}) {
  const end = year ? utc(`${year}-12-31`) : utc(today), start = year ? utc(`${year}-01-01`) : end - (53 * 7 - 1) * DAY;
  const by = new Map();
  for (const t of trips) {
    const o = by.get(t.traveled_on) || { n: 0, km: 0, min: 0 };
    o.n++; o.km += +t.km || 0; o.min += minutes(t); by.set(t.traveled_on, o);
  }
  const gridStart = start - ((new Date(start).getUTCDay() + 6) % 7) * DAY, weeks = [], months = [];
  let max = 0, total = 0, active = 0;
  const limit = year ? end : Math.min(end, utc(today));
  for (let w = 0, ms = gridStart; ms <= end; w++, ms += 7 * DAY) {
    const col = [];
    for (let d = 0; d < 7; d++) {
      const day = ms + d * DAY;
      if (day < start || day > limit) { col.push(null); continue; }
      const date = iso(day), o = by.get(date), v = o ? Math.round(o[metric]) : 0;
      if (o) active++; total += v; max = Math.max(max, v);
      col.push({ date, v });
      if (date.slice(8) === "01" || (day === start && !months.length)) months.push({ col: w, label: MONTHS[+date.slice(5, 7) - 1] });
    }
    weeks.push(col);
  }
  if (months.length > 1 && months[1].col - months[0].col < 4) months.shift(); // erste Beschriftung würde die nächste überdecken
  for (const c of weeks.flat()) if (c) c.level = c.v ? Math.min(4, Math.max(1, Math.ceil((4 * c.v) / max))) : 0;
  return { weeks, months, max, total, active };
}
