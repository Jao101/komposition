import { API } from "./api.js";
import { S } from "./store.js";

export const liveDelay = {};
let liveAt = {};

/** Fahrt, die jetzt läuft (Abfahrt bis Ankunft + Verspätung + 5 min). */
export const isActive = (t, now = Date.now()) =>
  t.dep && t.arr && now >= new Date(t.dep) - 6e5 && now <= +new Date(t.arr) + ((liveDelay[t.id] ?? t.delay_min) + 5) * 6e4;

export const delayOf = (t) => liveDelay[t.id] ?? t.delay_min ?? 0;

export function progress(t, now = Date.now()) {
  const d = +new Date(t.dep), a = +new Date(t.arr) + delayOf(t) * 6e4;
  return Math.max(0, Math.min(1, (now - d) / Math.max(1, a - d)));
}
export function nextStop(t, now = Date.now()) {
  return (t.stops || []).slice(1).find((s) => s.t && +new Date(s.t) + delayOf(t) * 6e4 > now);
}

/** Holt die aktuelle Verspätung am Ziel vom Fahrplan (höchstens 1× pro Minute). */
export async function refreshDelay(t, done) {
  const now = Date.now();
  if (now - (liveAt[t.id] || 0) < 6e4) return;
  liveAt[t.id] = now;
  try {
    const q = await (await fetch(API + "locations?type=station&query=" + encodeURIComponent(t.from_station))).json(), x = q.stations.find((x) => x.id);
    if (!x) return;
    const when = new Date(new Date(t.dep) - 6e4).toLocaleString("sv", { timeZone: "Europe/Zurich" }).slice(0, 16);
    const d = await (await fetch(API + "stationboard?limit=15&id=" + encodeURIComponent(x.id) + "&datetime=" + encodeURIComponent(when))).json();
    const j = d.stationboard.find((j) => String(+((j.name || "").match(/\d+/) || [NaN])[0]) === String(t.train));
    if (!j) return;
    const p = j.passList.find((p) => p.station?.name === t.to_station), v = p?.delay ?? j.stop.delay;
    if (v != null) { liveDelay[t.id] = Math.max(0, +v || 0); done?.(); }
  } catch { /* offline */ }
}
