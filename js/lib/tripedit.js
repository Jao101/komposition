// «Fahrt bearbeiten»: Bahnhöfe, Datum, Zeiten ändern. Reine Funktionen (getestet in tests/unit/tripedit.test.mjs).
import { localInput, localDate } from "./format.js";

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
  while (a && d && Date.parse(a) <= Date.parse(d)) a = new Date(Date.parse(a) + DAY).toISOString();
  const shift = d && t.dep ? Date.parse(d) - Date.parse(t.dep) : 0;
  const out = stops.map((s) => (s && s.t && shift ? { ...s, t: new Date(Date.parse(s.t) + shift).toISOString(), ...(s.ab ? { ab: new Date(Date.parse(s.ab) + shift).toISOString() } : {}) } : s));
  return { traveled_on: date || t.traveled_on, dep: d, arr: d ? a : null, stops: out };
}

/** Zeit (hh:mm) und Datum einer Fahrt für das Formular, in Ortszeit. */
export const timeOf = (iso, tz) => (iso ? localInput(iso, tz).slice(11, 16) : "");
export const dateOf = (t) => t.traveled_on || (t.dep ? localDate(t.dep, t.stops?.[0]?.z) : "");
