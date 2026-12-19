import { searchStations, stationboard, trDelay } from "./api.js";
import { infoOf } from "./lib/modes.js";
import { inSwitzerland } from "./lib/transitous.js";
import { S } from "./store.js";

const inSwiss = (s) => !s?.c || inSwitzerland(s.c[0], s.c[1]);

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

/** Holt die aktuelle Verspätung am Ziel vom Fahrplan (höchstens 1× pro Minute). Wird auch wieder 0, wenn der Zug aufgeholt hat. */
export async function refreshDelay(t, done) {
  const now = Date.now();
  if (now - (liveAt[t.id] || 0) < 6e4) return;
  liveAt[t.id] = now;
  const set = (v) => { const n = Math.max(0, +v || 0), changed = liveDelay[t.id] !== n; liveDelay[t.id] = n; if (changed) done?.(); };
  // Ausland: Echtzeit aus Transitous (Fahrt-ID beim Check-in gespeichert)
  const trip = t.details?.tr?.trip, last = (t.stops || []).at(-1);
  if (trip && (!t.details?.ojp?.j || !inSwiss(last))) {
    try { const v = await trDelay(trip, { n: t.to_station, c: last?.c }); if (v != null) return set(v); } catch { /* offline */ }
    if (!t.details?.ojp?.j) return;
  }
  try {
    const x = (await searchStations(t.from_station))[0];
    if (!x) return;
    const when = new Date(new Date(t.dep) - 6e4).toLocaleString("sv", { timeZone: "Europe/Zurich" }).slice(0, 16).replace(" ", "T");
    const board = await stationboard(x.id, when, infoOf(t).api, "Europe/Zurich"); // «when» ist hier Schweizer Zeit
    const oj = t.details?.ojp?.j;
    const j = (oj && board.find((j) => j.ojp?.j === oj)) || board.find((j) => String(+((j.name || "").match(/\d+/) || [NaN])[0]) === String(t.train));
    if (!j) return;
    const p = j.passList.find((p) => p.station?.name === t.to_station), v = p?.delay ?? j.stop.delay;
    if (v != null) set(v);
  } catch { /* offline */ }
}
