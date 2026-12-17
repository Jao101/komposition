import { extractUnits } from "./lib/types.js";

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

export const searchStations = async (q) => (await getJSON(API + "locations?type=station&query=" + encodeURIComponent(q))).stations.filter((x) => x.id);
export const nearbyStations = async (lat, lon) => (await getJSON(API + `locations?type=station&x=${lat.toFixed(4)}&y=${lon.toFixed(4)}`)).stations.filter((x) => x.id);
export async function stationboard(id, datetime, transport = "train") {
  let u = API + "stationboard?limit=30&transportations[]=" + encodeURIComponent(transport) + "&id=" + encodeURIComponent(id);
  if (datetime) u += "&datetime=" + encodeURIComponent(datetime.replace("T", " "));
  return (await getJSON(u)).stationboard;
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
export const railRoute = (points, mode = "rail") => fn("route", { points, mode }); // mode: rail | road | ship

/** Wandelt eine Stationboard-Zeile in unser Fahrtenmodell. */
export function stopsOf(j, st) {
  const P = (j.passList || []).map((p, i) => ({
    n: p.station?.name || (i ? "" : st.name),
    c: p.station?.coordinate?.x ? [p.station.coordinate.x, p.station.coordinate.y] : null,
    t: p.arrival || p.departure,
    d: p.delay,
  }));
  if (P[0] && !P[0].n) P[0].n = st.name;
  return P;
}
