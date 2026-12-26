import { searchStations, stationboard, trTrip, ojpLive, sb } from "./api.js";
import { joinLive } from "./lib/joinlive.js";
import { infoOf } from "./lib/modes.js";
import { inSwitzerland, stopsLive, normName } from "./lib/transitous.js";
import { liveProgress } from "./lib/liveprog.js";
import { liveTracks } from "./gleis.js";
import { S } from "./store.js";

const inSwiss = (s) => !s?.c || inSwitzerland(s.c[0], s.c[1]);

export const liveDelay = {};
/** Live-Angaben pro Halt: liveStops[tripId] = [{ d: Minuten oder null, pl: Gleis oder null }] (gleiche Reihenfolge wie t.stops). */
export const liveStops = {};
/** Weitere Live-Angaben pro Fahrt: liveInfo[tripId] = { cancelled, situations: [{ summary, detail }], src: "ojp" | "board" | "tr", at } */
export const liveInfo = {};
let liveAt = {};
const liveOk = {};
/** Zeitpunkt der letzten erfolgreichen Live-Abfrage einer Fahrt (0 = noch nie). */
export const liveChecked = (id) => liveOk[id] || 0;

/** Ankunft mit Verspätung (ms). */
const arrAt = (t) => +new Date(t.arr) + (+(liveDelay[t.id] ?? t.delay_min) || 0) * 6e4;
/**
 * Fahrt, die jetzt läuft: ab 10 Min. vor der Abfahrt bis zur Ankunft (mit Verspätung).
 * Hat dieselbe Person vorher eine Fahrt, die noch nicht angekommen ist (z. B. schon für den Anschluss eingecheckt),
 * wird die spätere erst live, wenn die frühere angekommen ist.
 */
export const isActive = (t, now = Date.now()) => {
  if (!t.dep || !t.arr) return false;
  const dep = +new Date(t.dep);
  if (now < dep - 6e5 || now > arrAt(t)) return false;
  return now >= dep || !(S.trips || []).some((o) => o !== t && o.id !== t.id && o.user_id === t.user_id && o.dep && o.arr && +new Date(o.dep) < dep && now <= arrAt(o));
};

export const delayOf = (t) => liveDelay[t.id] ?? t.delay_min ?? 0;

export function progress(t, now = Date.now()) {
  const d = +new Date(t.dep), a = +new Date(t.arr) + delayOf(t) * 6e4;
  return Math.max(0, Math.min(1, (now - d) / Math.max(1, a - d)));
}
export function nextStop(t, now = Date.now()) {
  return (t.stops || []).slice(1).find((s) => s.t && +new Date(s.t) + delayOf(t) * 6e4 > now);
}

/** Holt die aktuelle Verspätung am Ziel vom Fahrplan (höchstens alle `gap` ms, normal 1× pro Minute). Wird auch wieder 0, wenn der Zug aufgeholt hat. */
export async function refreshDelay(t, done, gap = 6e4) {
  const now = Date.now();
  if (now - (liveAt[t.id] || 0) < gap) return;
  liveAt[t.id] = now;
  const S0 = t.stops || [];
  const snap = () => JSON.stringify([liveDelay[t.id], liveStops[t.id], liveInfo[t.id]?.cancelled, liveInfo[t.id]?.situations]);
  const before = snap();
  const apply = (rows, dest) => {
    liveOk[t.id] = Date.now();
    if (rows) liveStops[t.id] = rows;
    const v = dest ?? rows?.at(-1)?.d;
    if (v != null) liveDelay[t.id] = Math.max(0, +v || 0);
    if (snap() !== before) done?.();
  };
  // Ausland: Echtzeit aus Transitous (Fahrt-ID beim Check-in gespeichert)
  const trip = t.details?.tr?.trip, last = S0.at(-1);
  if (trip && (!t.details?.ojp?.j || !inSwiss(last))) {
    try { const rows = stopsLive(await trTrip(trip), S0); if (rows && rows.some((r) => r.d != null)) {
      const x = await liveTracks(t, rows, rows.at(-1)?.d || 0).catch(() => null); // Deutschland: Gleis, Gleiswechsel und Grund der Deutschen Bahn
      liveInfo[t.id] = { cancelled: false, situations: x?.why ? [{ summary: `Grund: ${x.why}`, detail: "" }] : [], src: "tr", at: Date.now() };
      return apply(x?.rows || rows);
    } } catch { /* offline */ }
    if (!t.details?.ojp?.j) return;
  }
  // Schweiz: Live-Daten direkt zur Fahrt (OJP), mit Gleisänderungen, Ausfällen und Störungsmeldungen
  const oj = t.details?.ojp;
  if (oj?.j && oj?.d) {
    try {
      const o2 = t.details.ojp2, [L1, L2] = await Promise.all([ojpLive(oj.j, oj.d), o2?.j && o2.d ? ojpLive(o2.j, o2.d).catch(() => null) : null]);
      const L = joinLive(L1, L2); // Flügelzug: ab dem Trennbahnhof ein eigener Zug
      if (L?.calls?.length) {
        const late = (plan, est) => (plan && est ? Math.max(0, Math.round((Date.parse(est) - Date.parse(plan)) / 6e4)) : null);
        let from = 0;
        const rows = S0.map((st, i) => {
          const k = L.calls.findIndex((c, q) => q >= from && normName(c.name) === normName(st.n));
          if (k < 0) return { d: null, pl: null };
          from = k; const c = L.calls[k];
          // Ein-/Ausstieg: Abfahrt bzw. Ankunft zählt; dazwischen die Ankunft (wie die Fahrplanzeiten der Halte)
          const d = i === 0 ? late(c.dep, c.depEst) ?? late(c.arr, c.arrEst) : late(c.arr, c.arrEst) ?? late(c.dep, c.depEst);
          return { d, pl: c.quay || null, plPlan: c.quayPlan || null, gone: !!c.notServiced, live: !!(c.arrEst || c.depEst), ab: c.dep || null, dd: late(c.dep, c.depEst) };
        });
        liveInfo[t.id] = { cancelled: !!L.cancelled, situations: L.situations || [], src: "ojp", at: Date.now() };
        return apply(rows, rows.at(-1)?.d);
      }
    } catch { /* Schnittstelle nicht erreichbar: weiter mit der Abfahrtstafel */ }
  }
  try {
    const x = (await searchStations(t.from_station))[0];
    if (!x) return;
    const when = new Date(new Date(t.dep) - 6e4).toLocaleString("sv", { timeZone: "Europe/Zurich" }).slice(0, 16).replace(" ", "T");
    const board = await stationboard(x.id, when, infoOf(t).api, "Europe/Zurich"); // «when» ist hier Schweizer Zeit
    const oj = t.details?.ojp?.j;
    const j = (oj && board.find((j) => j.ojp?.j === oj)) || board.find((j) => String(+((j.name || "").match(/\d+/) || [NaN])[0]) === String(t.train));
    if (!j) return;
    // Halte der Fahrt in der Liste des Zuges suchen (der Reihe nach)
    let from = 0;
    const rows = S0.map((st, i) => {
      if (i === 0) return { d: num(j.stop.delay), pl: j.stop.platform || null };
      const k = j.passList.findIndex((p, q) => q >= from && normName(p.station?.name) === normName(st.n));
      if (k < 0) return { d: null, pl: null };
      from = k; const p = j.passList[k];
      return { d: num(p.delay), pl: p.platform || null, ab: p.departure || null };
    });
    const p = j.passList.find((p) => p.station?.name === t.to_station);
    apply(rows, num(p?.delay) ?? rows.at(-1)?.d ?? num(j.stop.delay));
  } catch { /* offline */ }
}
const num = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : Math.max(0, +v));

/**
 * Fortschritt einer laufenden Fahrt (siehe lib/liveprog.js). gps: { lat, lon, acc, at } oder null.
 * Verspätung pro Halt aus liveStops, sonst die am Ziel (bzw. beim Check-in erfasste).
 */
export function progressOf(t, now = Date.now(), gps = null) {
  const rows = liveStops[t.id], n = t.stops?.length || 0;
  // Ältere Fahrten haben die Abfahrten der Zwischenhalte nicht gespeichert: aus den Live-Daten nehmen
  const stops = (t.stops || []).map((s, i) => (i && i < n - 1 && s.t && !s.ab && rows?.[i]?.ab && Date.parse(rows[i].ab) >= Date.parse(s.t) ? { ...s, ab: rows[i].ab } : s));
  const delays = stops.map((_, i) => rows?.[i]?.d ?? null);
  if (!delays.some((d) => d != null)) delays[stops.length - 1] = delayOf(t);
  const line = t.route?.length > 1 ? t.route : stops.filter((s) => s.c).map((s) => s.c);
  const r = liveProgress({ line, stops, delays, depDelays: stops.map((_, i) => rows?.[i]?.dd ?? null), dep: t.dep, arr: t.arr, now, gps });
  return { ...r, stops, platforms: stops.map((_, i) => rows?.[i]?.pl || null), platformPlan: stops.map((_, i) => rows?.[i]?.plPlan || null),
    gone: stops.map((_, i) => !!rows?.[i]?.gone), info: liveInfo[t.id] || null };
}

/**
 * Echte Ankunft speichern: Kurz nach der Ankunft wird die gemessene Verspätung am Ziel in die eigene Fahrt geschrieben
 * (delay_min, details.rt). Nur einmal, nur mit Live-Daten. Die Funktion live-push macht das auch auf dem Server.
 */
const saving = new Set();
export async function saveRealDelay(t, now = Date.now()) {
  if (saving.has(t.id)) return false;
  if (!S.me || t.wait || t.user_id !== S.me.id || t.details?.rt || !t.arr || liveStops[t.id] == null || liveDelay[t.id] == null) return false;
  const d = Math.max(0, Math.round(liveDelay[t.id])), real = +new Date(t.arr) + d * 6e4;
  if (now < real || now > real + 30 * 6e4) return false;
  const details = { ...(t.details || {}), rt: { d, arr: new Date(real).toISOString(), src: liveInfo[t.id]?.src || "app" } };
  saving.add(t.id);
  let error;
  try { ({ error } = await sb.from("trips").update({ delay_min: d, details }).eq("id", t.id)); } finally { saving.delete(t.id); }
  if (error) return false;
  t.delay_min = d; t.details = details;
  return true;
}
