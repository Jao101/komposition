import { lineOf } from "./lib/seil.js";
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
/** Eigene Fahrt, die in den letzten 30 Min. angekommen ist (nur, wenn gerade keine eigene läuft), sonst null */
export const ebenDa = (trips, now = Date.now()) => {
  const M = trips.filter((t) => t.user_id === S.me?.id && t.dep && t.arr && !t.wait); if (M.some((t) => isActive(t, now))) return null;
  return M.filter((t) => now > arrAt(t) && now - arrAt(t) < 18e5).sort((a, b) => arrAt(b) - arrAt(a))[0] || null;
};

export const delayOf = (t) => liveDelay[t.id] ?? t.delay_min ?? 0;

export function progress(t, now = Date.now()) {
  const d = +new Date(t.dep), a = +new Date(t.arr) + delayOf(t) * 6e4;
  return Math.max(0, Math.min(1, (now - d) / Math.max(1, a - d)));
}
export function nextStop(t, now = Date.now()) {
  return (t.stops || []).slice(1).find((s) => s.t && +new Date(s.t) + delayOf(t) * 6e4 > now);
}

// Letzter Stand auf dem Gerät: Nach einem Neustart ohne oder mit langsamem Netz stehen gleich die letzten Live-Daten da (mit ihrem Alter), nicht der nackte Fahrplan
const KEEP = "komp-live", KEEP_MS = 3 * 36e5;
const kept = () => { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { return {}; } };
for (const [id, x] of Object.entries(kept())) if (Date.now() - x.at < KEEP_MS) { liveStops[id] = x.s; liveInfo[id] = x.i; liveDelay[id] = x.d; liveOk[id] = x.at; for (const o of [liveStops, liveInfo, liveDelay]) if (o[id] == null) delete o[id]; }
const keep = (id) => { try { localStorage.setItem(KEEP, JSON.stringify(Object.fromEntries([...Object.entries(kept()).filter(([k, x]) => +k !== +id && Date.now() - x.at < KEEP_MS).slice(-7), [id, { at: liveOk[id], s: liveStops[id], i: liveInfo[id], d: liveDelay[id] }]]))); } catch { /* voll oder privat */ } };

const fresh = new Set(); // Fahrten mit einer Antwort seit dem Start (nicht nur vom Gerät)
const asked = {}, noLive = {}; // seit wann eine Abfrage läuft; Ergebnis der letzten ohne Live-Daten: "net" = keine Verbindung, "none" = es gibt keine
/** Stand der Live-Daten: "ok", "load" (erste Antwort steht aus), "slow" (schon über 1,5 s), "net" (keine Verbindung) oder "none" (gibt es nicht). */
export const liveState = (id, now = Date.now()) => (liveOk[id] ? "ok" : noLive[id] || (asked[id] && now - asked[id] > 1500 ? "slow" : "load"));

// Schweiz: Live-Daten direkt zur Fahrt (OJP), mit Gleisänderungen, Ausfällen und Störungsmeldungen
async function fromOjp(t, S0) {
  const oj = t.details.ojp, o2 = t.details.ojp2, [L1, L2] = await Promise.all([ojpLive(oj.j, oj.d), o2?.j && o2.d ? ojpLive(o2.j, o2.d).catch(() => null) : null]);
  const L = joinLive(L1, L2); // Flügelzug: ab dem Trennbahnhof ein eigener Zug
  if (!L?.calls?.length) return null;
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
  return { rows, dest: rows.at(-1)?.d, info: { cancelled: !!L.cancelled, situations: L.situations || [], src: "ojp", at: Date.now() } };
}
// Abfahrtstafel am Einstieg
async function fromBoard(t, S0) {
  const x = (await searchStations(t.from_station))[0]; if (!x) return null;
  const when = new Date(new Date(t.dep) - 6e4).toLocaleString("sv", { timeZone: "Europe/Zurich" }).slice(0, 16).replace(" ", "T");
  const board = await stationboard(x.id, when, infoOf(t).api, "Europe/Zurich"); // «when» ist hier Schweizer Zeit
  const oj = t.details?.ojp?.j;
  const j = (oj && board.find((j) => j.ojp?.j === oj)) || board.find((j) => String(+((j.name || "").match(/\d+/) || [NaN])[0]) === String(t.train));
  if (!j) return null;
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
  return { rows, dest: num(p?.delay) ?? rows.at(-1)?.d ?? num(j.stop.delay) };
}

const SLOW = 6e3; // so lange allein auf OJP warten, dann die Abfahrtstafel dazunehmen
/** Holt die aktuelle Verspätung am Ziel vom Fahrplan (höchstens alle `gap` ms, normal 1× pro Minute). Wird auch wieder 0, wenn der Zug aufgeholt hat. */
export async function refreshDelay(t, done, gap = 6e4) {
  const now = Date.now(), id = t.id;
  if (now - (liveAt[id] || 0) < gap || (asked[id] && now - asked[id] < 3e4)) return; // langsames Netz: nicht mehrere Abfragen zugleich
  liveAt[id] = asked[id] = now;
  const S0 = t.stops || [], mine = () => asked[id] === now;
  const snap = () => JSON.stringify([liveDelay[id], liveStops[id], liveInfo[id]?.cancelled, liveInfo[id]?.situations]);
  let net = false, got = false;
  const apply = ({ rows, dest, info }) => {
    if (!mine()) return; // inzwischen läuft eine neuere Abfrage
    const before = snap(), first = !liveOk[id];
    got = true; liveOk[id] = Date.now(); fresh.add(+id); delete noLive[id];
    if (info) liveInfo[id] = info;
    if (rows) liveStops[id] = rows;
    const v = dest ?? rows?.at(-1)?.d;
    if (v != null) liveDelay[id] = Math.max(0, +v || 0);
    keep(id);
    if (first || snap() !== before) done?.();
  };
  const quiet = (p) => p.catch((e) => { if (isNet(e)) net = true; return null; });
  const main = async () => {
    // Ausland: Echtzeit aus Transitous (Fahrt-ID beim Check-in gespeichert)
    const trip = t.details?.tr?.trip, last = S0.at(-1), oj = t.details?.ojp;
    if (trip && (!oj?.j || !inSwiss(last))) {
      const rows = stopsLive(await quiet(trTrip(trip)), S0);
      if (rows && rows.some((r) => r.d != null)) {
        const x = await liveTracks(t, rows, rows.at(-1)?.d || 0).catch(() => null); // Deutschland: Gleis, Gleiswechsel und Grund der Deutschen Bahn
        return apply({ rows: x?.rows || rows, info: { cancelled: false, situations: x?.why ? [{ summary: `Grund: ${x.why}`, detail: "" }] : [], src: "tr", at: Date.now() } });
      }
      if (!oj?.j) return;
    }
    if (!oj?.j || !oj?.d) { const b = await quiet(fromBoard(t, S0)); return b && apply(b); }
    // OJP weiss am meisten. Dauert es zu lange, kommt die Tafel dazu; antwortet OJP danach doch noch, gilt OJP.
    let timer, ojp = false; const wait = new Promise((r) => { timer = setTimeout(r, SLOW, "slow"); });
    const O = quiet(fromOjp(t, S0)).then((r) => { if (r) { ojp = true; apply(r); } return r; }), r = await Promise.race([O, wait]); clearTimeout(timer);
    if (r && r !== "slow") return;
    const B = quiet(fromBoard(t, S0)).then((b) => { if (b && !ojp) apply(b); });
    await Promise.all([O, B]);
  };
  try { await main(); } catch { /* unerwartete Antwort: wie keine Live-Daten */ }
  if (!mine()) return;
  delete asked[id];
  if (got) return;
  const was = noLive[id]; noLive[id] = net || !navigator.onLine ? "net" : "none";
  if (net) liveAt[id] = Date.now() - gap + Math.min(gap, 15e3); // kein Netz: in 15 s nochmals
  if (was !== noLive[id] && !liveOk[id]) done?.();
}
const isNet = (e) => !/^HTTP 4/.test(e?.message || "") && !/nicht angemeldet/.test(e?.message || "");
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
  const line = lineOf(t);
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
  if (!S.me || t.wait || t.user_id !== S.me.id || t.details?.rt || !t.arr || !fresh.has(+t.id) || liveStops[t.id] == null || liveDelay[t.id] == null) return false;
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
