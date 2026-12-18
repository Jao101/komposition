import { extractUnits } from "./lib/types.js";
import { stationsFrom, boardFrom, whenParams } from "./lib/searchch.js";

export const SB_URL = "https://yxqvgmqafgfdzpvdlvhe.supabase.co";
// Öffentlicher «publishable» Key, darf im Client stehen. Zugriff regelt RLS.
export const SB_KEY = "sb_publishable_k92rls3cl_FDU40dCSXaQg_CcmQXaFN";
export const sb = window.supabase.createClient(SB_URL, SB_KEY);
export const API = "https://transport.opendata.ch/v1/";

async function getJSON(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

// Fahrplan: transport.opendata.ch, bei Ausfall automatisch search.ch (gleiche Bahnhofsnummern).
const SC = "https://search.ch/timetable/api/";
export const source = { fallback: false }; // true = gerade läuft der Ersatzdienst (für den Hinweis in der Oberfläche)
let downUntil = 0; // nach einem Ausfall 60 s lang gleich den Ersatz nehmen, statt jedes Mal zu warten
async function timetable(primary, fallback) {
  if (Date.now() >= downUntil) {
    try { const r = await primary(); source.fallback = false; return r; }
    catch (e) { if (!navigator.onLine) throw e; downUntil = Date.now() + 6e4; }
  }
  const r = await fallback(); source.fallback = true; return r;
}
const T8 = () => ({ signal: AbortSignal.timeout(8000) });
export const searchStations = (q) => timetable(
  async () => (await getJSON(API + "locations?type=station&query=" + encodeURIComponent(q), T8())).stations.filter((x) => x.id),
  async () => stationsFrom(await getJSON(SC + "completion.json?show_ids=1&show_coordinates=1&nofavorites=1&term=" + encodeURIComponent(q), T8())));
export const nearbyStations = (lat, lon) => timetable(
  async () => (await getJSON(API + `locations?type=station&x=${lat.toFixed(4)}&y=${lon.toFixed(4)}`, T8())).stations.filter((x) => x.id),
  async () => stationsFrom(await getJSON(SC + `completion.json?show_ids=1&show_coordinates=1&latlon=${lat.toFixed(4)},${lon.toFixed(4)}`, T8())));
const stationboardOld = (id, datetime, transport = "train") => timetable(
  async () => {
    let u = API + "stationboard?limit=30&transportations[]=" + encodeURIComponent(transport) + "&id=" + encodeURIComponent(id);
    if (datetime) u += "&datetime=" + encodeURIComponent(datetime.replace("T", " "));
    return (await getJSON(u, T8())).stationboard;
  },
  async () => boardFrom(await getJSON(SC + `stationboard.json?limit=30&show_subsequent_stops=1&show_delays=1&show_tracks=1&transportation_types=${encodeURIComponent(transport)}&stop=${encodeURIComponent(id)}` + whenParams(datetime), T8())));

// Abfahrtstafel: zuerst die offizielle Schnittstelle (OJP, über unsere Edge Function «timetable», braucht Anmeldung),
// bei jedem Fehler (kein Schlüssel, Ausfall, leere Antwort) die bisherigen Dienste.
export async function stationboard(id, datetime, transport = "train") {
  if (navigator.onLine !== false) {
    try {
      const when = datetime ? new Date(datetime).toISOString() : "";
      const r = await fn("timetable", { stop: id, transport, ...(when && when !== "Invalid Date" ? { when } : {}) });
      if (r?.stationboard?.length) { source.fallback = false; return r.stationboard; }
    } catch { /* weiter mit den anderen Diensten */ }
  }
  return stationboardOld(id, datetime, transport);
}

async function fn(name, params) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("nicht angemeldet");
  return getJSON(`${SB_URL}/functions/v1/${name}?` + new URLSearchParams(params), { headers: { Authorization: "Bearer " + session.access_token } });
}
export async function formation({ evu, date, train }) {
  const raw = await fn("formation", { evu, date, train });
  return { ...extractUnits(raw), raw }; // raw: für «Rohdaten kopieren» (Fehlersuche)
}
export const ojpTrack = (journey, day, from, to) => fn("timetable", { track: 1, journey, day, from: from.join(","), to: to.join(",") }); // Streckenverlauf der offiziellen Schnittstelle
export const railRoute = (points, mode = "rail") => fn("route", { points, mode, seg: 1 }); // mode: rail | road | ship

export { stopsOf } from "./lib/stops.js";
