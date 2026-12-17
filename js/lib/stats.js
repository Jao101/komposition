import { minutes } from "./format.js";
import { typeOf } from "./types.js";
import { count, uniq } from "./util.js";

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export const years = (trips) => uniq(trips.map((t) => t.traveled_on.slice(0, 4))).sort().reverse();

/** Fahrzeug-Nummern einer Fahrt (nur echte Triebzug-/Loknummern «502 015»). */
export const unitsOf = (t) => (t.vehicle_numbers || []).filter((n) => /^\d{3} \d{3}$/.test(n));

export function summarize(trips, year = "") {
  const T = year ? trips.filter((t) => t.traveled_on.startsWith(year)) : trips;
  const km = T.reduce((n, t) => n + (+t.km || 0), 0);
  const min = T.reduce((n, t) => n + minutes(t), 0);
  const delay = T.reduce((n, t) => n + (t.delay_min || 0), 0);
  const points = T.reduce((n, t) => n + (t.points || 0), 0);
  const price = T.reduce((n, t) => n + (t.price || 0), 0);
  const vehicles = count(T.flatMap((t) => unitsOf(t)));
  const stations = count(T.flatMap((t) => (t.stops || []).map((s) => s.n)));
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

export function badges(trips) {
  const s = summarize(trips);
  const hour = (t) => (t.dep ? +new Date(t.dep).toLocaleString("de-CH", { hour: "2-digit", hour12: false, timeZone: "Europe/Zurich" }) % 24 : -1);
  return [
    ["🎫", "Erste Fahrt", s.n >= 1], ["🔟", "10 Fahrten", s.n >= 10], ["💯", "100 Fahrten", s.n >= 100],
    ["🛤️", "1000 km", s.km >= 1000], ["🌍", "10 000 km", s.km >= 10000],
    ["🚆", "25 Fahrzeuge", s.vehicles.length >= 25], ["🔁", "Stammfahrzeug (5×)", (s.vehicles[0]?.[1] || 0) >= 5],
    ["🏙️", "50 Bahnhöfe", s.stations.length >= 50],
    ["🐌", "60 min Verspätung", trips.some((t) => t.delay_min >= 60)],
    ["🌙", "Nachteule (nach 23 Uhr)", trips.some((t) => hour(t) >= 23)],
    ["🌅", "Frühzug (vor 6 Uhr)", trips.some((t) => { const h = hour(t); return h >= 0 && h < 6; })],
    ["🔥", "5 Tage in Folge", s.streak >= 5],
  ].map(([icon, name, ok]) => ({ icon, name, ok }));
}

// ---- Pünktlichkeit ----
export const DELAY_LIMITS = [1, 3, 5, 10, 15];
const BUCKETS = [["Pünktlich", 0, 0], ["1–4 min", 1, 4], ["5–9 min", 5, 9], ["10–14 min", 10, 14], ["15–29 min", 15, 29], ["30–59 min", 30, 59], ["60+ min", 60, Infinity]];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** Pünktlichkeits-Wert: Anteil der Fahrten, die weniger als `limit` Minuten Verspätung hatten. */
export function punctuality(trips, limit = 5) {
  const D = trips.map((t) => Math.max(0, +t.delay_min || 0));
  const late = D.filter((d) => d >= limit).length;
  const ops = new Map();
  trips.forEach((t, i) => {
    const k = String(t.operator || "").replace(/-.*/, "") || "Unbekannt", o = ops.get(k) || { name: k, n: 0, late: 0, sum: 0 };
    o.n++; o.sum += D[i]; if (D[i] >= limit) o.late++; ops.set(k, o);
  });
  return {
    n: trips.length, late, score: pct(trips.length - late, trips.length),
    buckets: BUCKETS.map(([label, lo, hi]) => ({ label, value: D.filter((d) => d >= lo && d <= hi).length })),
    operators: [...ops.values()].map((o) => ({ ...o, score: pct(o.n - o.late, o.n), avg: Math.round((o.sum / o.n) * 10) / 10 })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
  };
}
