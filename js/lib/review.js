// Jahresrückblick: alle Zahlen für «Dein Jahr» aus den Fahrten einer Person (reine Rechnung, ohne Anzeige)
import { summarize, punctuality, unitsOf } from "./stats.js";
import { typeOf } from "./types.js";
import { count } from "./util.js";

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const DAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const EARTH_KM = 40075;
export const ZRH_GVA_KM = 277; // Bahnstrecke Zürich HB – Genève

/** Welches Jahr der Rückblick zeigt: im Dezember das laufende, im Januar das vergangene, sonst keins (nur für den Hinweis im Feed). */
export function reviewYear(date = new Date(), tz = "Europe/Zurich") {
  const [y, m] = new Date(date).toLocaleDateString("sv", { timeZone: tz }).split("-").map(Number);
  return m === 12 ? String(y) : m === 1 ? String(y - 1) : "";
}

/** Minuten nach Mitternacht (Zürcher Zeit) der Abfahrt, oder null. */
export function depMinute(t, tz = "Europe/Zurich") {
  if (!t.dep || !Number.isFinite(Date.parse(t.dep))) return null;
  const [h, m] = new Date(t.dep).toLocaleTimeString("de-CH", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).split(":").map(Number);
  return (h % 24) * 60 + m;
}

/**
 * @param trips Fahrten der Person (alle Jahre, für «neu entdeckt»)
 * @param year «2026»
 * @param others Fahrten der anderen, die man sehen darf (für den Vergleich), optional
 */
export function yearReview(trips, year, { uid = "", others = [] } = {}) {
  const s = summarize(trips, year), T = s.trips;
  if (!T.length) return null;
  const before = trips.filter((t) => t.traveled_on < `${year}-01-01`);
  const seen = new Set(before.flatMap((t) => [t.from_station, t.to_station]));
  const places = count(T.flatMap((t) => [t.from_station, t.to_station]).filter(Boolean));
  const newPlaces = [...new Set(T.flatMap((t) => [t.from_station, t.to_station]).filter((n) => n && !seen.has(n)))];
  const units = count(T.flatMap(unitsOf));
  const topUnit = units[0] ? { nr: units[0][0], n: units[0][1], type: typeOf(units[0][0], T.find((t) => unitsOf(t).includes(units[0][0]))?.operator) || "" } : null;
  const months = s.perMonth.map((m, i) => ({ ...m, name: MONTHS[i] }));
  const topMonth = months.reduce((b, m) => (m.value > b.value ? m : b), months[0]);
  const days = s.perDay.map((d, i) => ({ ...d, name: DAYS[i] }));
  const topDay = days.reduce((b, d) => (d.value > b.value ? d : b), days[0]);
  const timed = T.map((t) => ({ t, m: depMinute(t) })).filter((x) => x.m !== null);
  // Früheste Abfahrt: 3 Uhr gilt als Tagesbeginn, damit eine Fahrt um 0:30 als spät zählt, nicht als früh
  const early = timed.reduce((b, x) => (!b || (x.m - 180 + 1440) % 1440 < (b.m - 180 + 1440) % 1440 ? x : b), null);
  const late = timed.reduce((b, x) => (!b || (x.m - 180 + 1440) % 1440 > (b.m - 180 + 1440) % 1440 ? x : b), null);
  const p = punctuality(T, 5);
  // Vergleich: Kilometer aller Personen in diesem Jahr (eigene inkl. privater, andere nur öffentlich)
  const per = new Map([[uid, s.km]]);
  for (const t of others) if (t.user_id !== uid && !t.is_private && t.traveled_on.startsWith(year)) per.set(t.user_id, (per.get(t.user_id) || 0) + (+t.km || 0));
  const ranked = [...per.entries()].sort((a, b) => b[1] - a[1]);
  return {
    year, n: s.n, km: s.km, hours: s.min / 60, days: new Set(T.map((t) => t.traveled_on)).size,
    earth: s.km / EARTH_KM, zrhGva: s.km / ZRH_GVA_KM,
    topRoute: s.routes[0] ? { name: s.routes[0][0], n: s.routes[0][1] } : null,
    topPlace: places[0] ? { name: places[0][0], n: places[0][1] } : null,
    places: places.length, newPlaces,
    vehicles: units.length, topUnit,
    topType: s.types.find(([k]) => k) ? { name: s.types.find(([k]) => k)[0], n: s.types.find(([k]) => k)[1] } : null,
    operators: s.operators.filter(([k]) => k).length,
    longest: s.longest, worstDelay: s.worstDelay?.delay_min > 0 ? s.worstDelay : null,
    punctual: p.score, delay: s.delay,
    topMonth: topMonth.value > 0 ? topMonth : null, topDay, streak: s.streak,
    early: early && { t: early.t, m: early.m }, late: late && late !== early ? { t: late.t, m: late.m } : null,
    rank: ranked.length > 1 ? { pos: ranked.findIndex(([k]) => k === uid) + 1, of: ranked.length } : null,
    points: s.points,
  };
}

/** «06:12» aus Minuten nach Mitternacht. */
export const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
