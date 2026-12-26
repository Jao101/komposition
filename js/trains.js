// Daten für die Karte «Züge» holen: Fahrplan (Datei der GitHub Action, Branch trains-data) und Verspätungen (Edge Function «trains»).
import { trainDelays } from "./api.js";
import { buildTrains, applyRt } from "./lib/trains.js";

export const TRAINS_URL = "https://raw.githubusercontent.com/Jao101/komposition/trains-data/trains.json";
const AGE = 3 * 36e5;
let net = null, netAt = 0, netP = null, rtAt = 0, rtOk = false;

/** Fahrplan der Züge, aufbereitet. Nach drei Stunden neu, bei Fehler bleibt der alte. */
export function loadTrains() {
  if (net && Date.now() - netAt < AGE) return Promise.resolve(net);
  return (netP ||= fetch(TRAINS_URL, { signal: AbortSignal.timeout(6e4) }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((d) => { net = buildTrains(d); netAt = Date.now(); rtAt = 0; return net; })
    .catch((e) => { if (net) return net; throw e; }).finally(() => { netP = null; }));
}

/** Verspätungen eintragen (höchstens einmal pro Minute). → true, wenn Echtzeit da ist */
export async function loadDelays() {
  if (!net || Date.now() - rtAt < 55e3) return rtOk;
  rtAt = Date.now(); const n = net;
  try { applyRt(n, await trainDelays()); rtOk = true; }
  catch { applyRt(n, { v: "", t: [] }); rtOk = false; } // alte Verspätungen nicht als aktuelle zeigen
  return rtOk;
}
