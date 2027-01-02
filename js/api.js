import { findHalte, codeFirst, nearHalte, exactHalt } from "./lib/halte.js";
import { extractUnits, findFormations } from "./lib/types.js";
import { shortCars } from "./lib/coaches.js";
import { stationsFrom, boardFrom, whenParams, zurichISO } from "./lib/searchch.js";
import { TR_API, TR_MODES, isTr, stationsFromTr, boardFromTr, tripFromTr, inSwitzerland, extendPassList, sameTrain, realDestinations, isGenericName, placeName, delayAt } from "./lib/transitous.js";
import { trainsFromPlan, rankTrains, searchTimes } from "./lib/trainpick.js";
import { MODES } from "./lib/modes.js";
import { dist } from "./lib/geo.js";

export const SB_URL = "https://yxqvgmqafgfdzpvdlvhe.supabase.co";
// Öffentlicher «publishable» Key, darf im Client stehen. Zugriff regelt RLS.
export const SB_KEY = "sb_publishable_k92rls3cl_FDU40dCSXaQg_CcmQXaFN";
// Jede Anfrage endet spätestens nach 90 s (hängendes Netz), sonst bliebe das Laden für immer stehen. Kleine Änderungen (Like, Kommentar, Speichern) schon nach 25 s: Dort wartet jemand auf die Antwort.
const limit = (u, o) => (o.method && o.method !== "GET" && /\/rest\/v1\//.test(String(u)) && String(o.body ?? "").length < 1e5 ? 25e3 : 9e4);
export const sb = window.supabase.createClient(SB_URL, SB_KEY, { global: { fetch: (u, o = {}) => fetch(u, { ...o, signal: o.signal || AbortSignal.timeout(limit(u, o)) }) } });
const AUTH_KEY = `sb-${new URL(SB_URL).hostname.split(".")[0]}-auth-token`; // hier legt supabase-js die Anmeldung ab
/** Auf diesem Gerät gespeicherter Nutzer (auch wenn die Anmeldung gerade nicht erneuert werden kann) oder null. */
export const storedUser = () => { try { return JSON.parse(localStorage.getItem(AUTH_KEY))?.user || null; } catch { return null; } };
export const dropSession = () => { try { localStorage.removeItem(AUTH_KEY); } catch { /* privat */ } };
/** Gültige Anmeldung vorhanden? Ohne sie sähe die Datenbank einen Fremden und lieferte leere Listen. */
export const hasSession = (ms = 8000) => Promise.race([sb.auth.getSession().then((r) => !!r.data?.session, () => false), new Promise((r) => setTimeout(r, ms, false))]);
export const API = "https://transport.opendata.ch/v1/";

async function getJSON(url, opts) {
  const r = await fetch(url, { signal: AbortSignal.timeout(25e3), ...opts });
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
const searchCH = (q) => timetable(
  async () => (await getJSON(API + "locations?type=station&query=" + encodeURIComponent(q), T8())).stations.filter((x) => x.id),
  async () => stationsFrom(await getJSON(SC + "completion.json?show_ids=1&show_coordinates=1&nofavorites=1&term=" + encodeURIComponent(q), T8())));
const nearbyCH = (lat, lon) => timetable(
  async () => (await getJSON(API + `locations?type=station&x=${lat.toFixed(4)}&y=${lon.toFixed(4)}`, T8())).stations.filter((x) => x.id),
  async () => stationsFrom(await getJSON(SC + `completion.json?show_ids=1&show_coordinates=1&latlon=${lat.toFixed(4)},${lon.toFixed(4)}`, T8())));

// Ausland: Transitous (direkt aus dem Browser, erlaubt laut Nutzungsregeln; Kontakt steht in der App unter Einstellungen).
const trGet = (path, params) => getJSON(TR_API + path + "?" + params, { signal: AbortSignal.timeout(10000) });
const swiss = (x) => /^85\d{5}$/.test(String(x.id)); // UIC-Nummern der Schweiz beginnen mit 85
/** Bahnhöfe: Schweiz wie bisher, Ausland aus Transitous. Ausländische Treffer der Schweizer Dienste nur, wenn Transitous nichts liefert. */
export async function searchStations(q) {
  const D = await halteLoad(), L = findHalte(D, q, 8);
  try { return codeFirst(L, await searchRemote(q), q); } catch (e) { if (L.length) return L; throw e; } // Dienst weg oder ohne Netz: Schweizer Bahnhöfe vom Gerät
}
/** Bahnhof für connections(): Treffer aus Transitous («tr:…», Ausland) haben Nummern, die der Schweizer Fahrplan nicht kennt. Darum dort nach Name und Lage suchen. null: gibt es dort nicht. */
export async function planOrt(s) {
  if (!s || !isTr(s.id)) return s;
  const { x, y } = s.coordinate || {}, geo = Number.isFinite(x) && Number.isFinite(y), P = new URLSearchParams({ type: "station" });
  const find = async (q) => (await getJSON(API + "locations?" + P + "&" + new URLSearchParams(q), T8())).stations.filter((o) => o.id && (!geo || (o.coordinate?.x && dist([x, y], [o.coordinate.x, o.coordinate.y]) < 1.5)));
  const best = (L) => L.map((o, i) => [(o.name.toLowerCase() === s.name.toLowerCase() ? 0 : 2) + (o.icon === "train" ? 0 : 1), i, o]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]?.[2];
  const o = best(await find({ query: s.name })) || (geo && best(await find({ x: x.toFixed(4), y: y.toFixed(4) })));
  return o ? { ...s, id: o.id } : null;
}
let halte = null, halteBusy = null;
/** Liste der Schweizer Bahnhöfe (gehört zur App-Hülle, also auch ohne Netz da). */
export const halteLoad = () => (halte ? Promise.resolve(halte) : halteBusy ||= fetch("data/halte.json").then((r) => (r.ok ? r.json() : null)).then((d) => (halte = Array.isArray(d) ? d : null)).catch(() => null).finally(() => { halteBusy = null; }));
/** Sofortige Treffer vom Gerät (leer, solange die Liste nicht geladen ist). */
export const halteNow = (q) => findHalte(halte, q);
async function searchRemote(q) {
  const [ch, tr] = await Promise.allSettled([searchCH(q), trGet("v1/geocode", new URLSearchParams({ text: q, type: "STOP" }))]);
  const C = ch.status === "fulfilled" ? ch.value : [], T = tr.status === "fulfilled" ? stationsFromTr(tr.value) : [];
  if (ch.status === "rejected" && tr.status === "rejected") throw ch.reason;
  if (!T.length) return C;
  const local = C.filter(swiss), names = new Set(local.map((x) => x.name.toLowerCase()));
  const ql = q.trim().toLowerCase(), score = (x) => { const n = x.name.toLowerCase(); return n === ql ? 0 : n.startsWith(ql) ? 1 : n.includes(ql) ? 2 : 3; };
  return [...local, ...T.filter((x) => !names.has(x.name.toLowerCase()))].map((x, i) => [score(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((r) => r[2]).slice(0, 12);
}
/** Schweizer Bahnhof mit genau diesem Namen, vom Gerät (ohne Netz), oder null */
export const halteExact = async (name) => exactHalt(await halteLoad(), name);
/** Schweizer Bahnhöfe rund um einen Standort, vom Gerät */
export const nearDevice = async (lat, lon) => (inSwitzerland(lat, lon) ? nearHalte(await halteLoad(), lat, lon) : []);
/** Halte in der Nähe. Ohne Netz oder wenn der Dienst nach 6 s noch nichts geliefert hat: Schweizer Bahnhöfe vom Gerät. */
export async function nearbyStations(lat, lon) {
  const near = await nearDevice(lat, lon);
  if (!near.length) return nearbyRemote(lat, lon);
  if (navigator.onLine === false) return near;
  let timer; const late = new Promise((res) => { timer = setTimeout(() => res(near), 6000); });
  return Promise.race([nearbyRemote(lat, lon).then((L) => (L.length ? L : near)).catch(() => near), late]).finally(() => clearTimeout(timer));
}
async function nearbyRemote(lat, lon) {
  if (inSwitzerland(lat, lon)) { try { const L = await nearbyCH(lat, lon); if (L.length) return L; } catch { /* weiter mit Transitous */ } }
  return stationsFromTr(await trGet("v1/reverse-geocode", new URLSearchParams({ place: `${lat.toFixed(5)},${lon.toFixed(5)}`, type: "STOP" })), { keepCH: true });
}
async function stationboardTr(id, datetime, transport, tz) {
  const p = new URLSearchParams({ stopId: id.slice(3), n: "30", radius: "200" }); // Umkreis: Abfahrten aller Datensätze am selben Bahnhof
  p.set("mode", (transport === "all" ? Object.values(TR_MODES).flat() : TR_MODES[transport] || TR_MODES.train).join(","));
  if (datetime) { const iso = zurichISO(datetime, tz || undefined); if (iso) p.set("time", new Date(iso).toISOString()); } // eingegebene Zeit = Ortszeit des Bahnhofs
  return boardFromTr(await trGet("v5/stoptimes", p));
}
/** Halte und Laufweg einer Fahrt aus Transitous (beim Wählen einer Abfahrt). */
// Gibt es den Zug in mehreren Datensätzen, zählt die Variante mit den meisten Halten (manche enden an der Grenze).
export async function tripTr(j) {
  const ids = [j.tr.trip, ...(j.tr.alts || [])].slice(0, 3);
  const R = await Promise.allSettled(ids.map(async (id, i) => tripFromTr(await trGet("v5/trip", new URLSearchParams({ tripId: id })), j, { strict: i > 0 })));
  const ok = R.filter((r) => r.status === "fulfilled" && r.value?.passList?.length).map((r) => r.value);
  if (!ok.length) { if (R[0].status === "rejected") throw R[0].reason; return null; }
  const best = ok.reduce((a, b) => (b.passList.length > a.passList.length ? b : a));
  await fullNames(best.passList);
  if (isGenericName(j.to)) j.to = best.passList.at(-1).station.name;
  return best;
}
/** Halte ohne Ort («Hauptbahnhof») bekommen den vollen Namen aus der Umgebungssuche (höchstens 4 Anfragen, Fehler egal). */
async function fullNames(passList) {
  const todo = passList.filter((p) => isGenericName(p.station?.name) && p.station.coordinate?.x).slice(0, 4);
  await Promise.all(todo.map(async (p) => {
    const c = [p.station.coordinate.x, p.station.coordinate.y];
    try { const n = placeName(p.station.name, await trGet("v1/reverse-geocode", new URLSearchParams({ place: c.join(","), type: "STOP" })), c); if (n) p.station.name = n; } catch { /* Name bleibt */ }
  }));
}

/** Transitous-Abfahrten am Schweizer Bahnhof st ab der Zeit from, einzeln (ohne Zusammenfassen), für Ziel und Halte im Ausland. */
const trStopCache = new Map();
async function trRowsAt(st, from, n = 15) {
  const key = `${st.coordinate.x},${st.coordinate.y}`;
  if (!trStopCache.has(key)) trStopCache.set(key, stationsFromTr(await trGet("v1/reverse-geocode", new URLSearchParams({ place: key, type: "STOP" })), { keepCH: true })[0]?.id || "");
  const id = trStopCache.get(key);
  if (!id) return [];
  const p = new URLSearchParams({ stopId: id.slice(3), n: String(n), radius: "300", mode: TR_MODES.train.join(","), time: new Date(Date.parse(from) - 3e5).toISOString() });
  return ((await trGet("v5/stoptimes", p)).stopTimes || []).flatMap((x) => boardFromTr({ stopTimes: [x] }));
}
/** Echte Ziele für Züge auf einer Schweizer Tafel (Liste wie board, null = Schweizer Ziel stimmt). */
export async function realTargets(board, st) {
  const trains = (board || []).filter((j) => j.stop?.departure);
  if (!trains.length || !st?.coordinate?.x) return [];
  const rows = await trRowsAt(st, trains[0].stop.departure, Math.min(100, trains.length * 3 + 20));
  return realDestinations(board, rows);
}

/**
 * Zug ab der Schweiz ins Ausland: die Schweizer Dienste hören kurz nach der Grenze auf (z. B. IC 284 «nach Singen», fährt bis Stuttgart).
 * Ob ein Zug ins Ausland fährt, lässt sich aus den Schweizer Daten nicht sicher ablesen; darum wird bei jedem Fern- und Regionalzug nachgeschaut.
 * Derselbe Zug wird in Transitous gesucht (gleiche Nummer und Abfahrt) und seine weiteren Halte angehängt.
 * Ergebnis: { passList: verlängerte Halteliste, line: Laufweg aus Transitous } oder null.
 */
/** Live-Verspätung am Ausstieg für Fahrten mit Transitous-Fahrt-ID (Ausland). */
export async function trDelay(tripId, target) {
  return delayAt(await trGet("v5/trip", new URLSearchParams({ tripId })), target);
}
/** Fahrten um einen Punkt (Transitous map/trips) für «Fahrt erkennen»: Abschnitte zwischen zwei Halten aus der letzten halben Stunde. */
export function ridesNear(lat, lon, now = Date.now()) {
  const f = (a, b) => `${a.toFixed(4)},${b.toFixed(4)}`; // etwa 450 m × 450 m um den Punkt
  return trGet("v1/map/trips", new URLSearchParams({ min: f(lat - 0.004, lon - 0.006), max: f(lat + 0.004, lon + 0.006), startTime: new Date(now - 30 * 6e4).toISOString(), endTime: new Date(now + 6e4).toISOString(), zoom: "16" }));
}
/** Fahrten im Kartenausschnitt [Süd, West, Nord, Ost] von a bis b in ms (Transitous map/trips), für die Züge im Ausland. */
export const tripsIn = ([s, w, n, e], z, a, b) => trGet("v1/map/trips", new URLSearchParams({ min: `${s.toFixed(3)},${w.toFixed(3)}`, max: `${n.toFixed(3)},${e.toFixed(3)}`, startTime: new Date(a).toISOString(), endTime: new Date(b).toISOString(), zoom: String(Math.floor(z)) }));
/** Ganze Transitous-Fahrt (für Live-Angaben pro Halt). */
export const trTrip = (tripId) => trGet("v5/trip", new URLSearchParams({ tripId }));

export async function extendAbroad(j, st) {
  if (!st?.coordinate?.x || !j.stop?.departure) return null;
  const C = sameTrain(j, await trRowsAt(st, j.stop.departure));
  let best = null;
  for (const c of C.slice(0, 2)) { const t = await tripTr(c).catch(() => null); if (t && (!best || t.passList.length > best.passList.length)) best = { ...t, trip: c.tr?.trip }; }
  const out = best && extendPassList(j.passList, best.passList);
  return out && out.length > j.passList.length ? { passList: out, line: best.line || null, trip: best.trip || null } : null;
}
const stationboardOld = (id, datetime, transport = "train") => timetable(
  async () => {
    let u = API + "stationboard?limit=30" + (transport === "all" ? "" : "&transportations[]=" + encodeURIComponent(transport)) + "&id=" + encodeURIComponent(id); // ohne Angabe: alle Verkehrsmittel
    if (datetime) u += "&datetime=" + encodeURIComponent(datetime.replace("T", " "));
    return (await getJSON(u, T8())).stationboard;
  },
  async () => boardFrom(await getJSON(SC + `stationboard.json?limit=30&show_subsequent_stops=1&show_delays=1&show_tracks=1${transport === "all" ? "" : "&transportation_types=" + encodeURIComponent(transport)}&stop=${encodeURIComponent(id)}` + whenParams(datetime), T8())));

// transport: train | tram | bus | ship | cableway | all (alle Verkehrsmittel)
// Abfahrtstafel: zuerst die offizielle Schnittstelle (OJP, über unsere Edge Function «timetable», braucht Anmeldung),
// bei jedem Fehler (kein Schlüssel, Ausfall, leere Antwort) die bisherigen Dienste.
export async function stationboard(id, datetime, transport = "train", tz = "") {
  if (isTr(id)) { source.fallback = false; return stationboardTr(id, datetime, transport, tz); }
  if (navigator.onLine === false) return stationboardOld(id, datetime, transport);
  const main = (async () => {
    try {
      const iso = datetime ? zurichISO(datetime, tz || undefined) : null, when = iso ? new Date(iso).toISOString() : ""; // Ortszeit des Bahnhofs, nicht des Geräts
      const r = await fn("timetable", { stop: id, transport, ...(when ? { when } : {}) });
      if (r?.stationboard?.length) { source.fallback = false; return r.stationboard; }
    } catch { /* weiter mit den anderen Diensten */ }
    return null;
  })();
  // Nach 8 s ohne Antwort die anderen Dienste dazunehmen: Was zuerst da ist, gilt
  let timer; const slow = new Promise((r) => { timer = setTimeout(r, 8000, false); }), B = await Promise.race([main, slow]); clearTimeout(timer);
  if (B) return B;
  const old = stationboardOld(id, datetime, transport); if (B === null) return old;
  return new Promise((ok, no) => { main.then((b) => (b ? ok(b) : old.then(ok, no))); old.then(ok, () => {}); });
}

async function fn(name, params) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("nicht angemeldet");
  return getJSON(`${SB_URL}/functions/v1/${name}?` + new URLSearchParams(params), { headers: { Authorization: "Bearer " + session.access_token } });
}
/** Verspätungen aller Züge der Schweiz (Karte «Züge») */
export const trainDelays = () => fn("trains", {});
/** Gleis, Gleiswechsel und Verspätungsgrund an einem Bahnhof in Deutschland (js/gleis.js) */
export const gleise = (p, at, h) => fn("gleise", { p, at, h });
const withCars = (raw) => { const r = extractUnits(raw); return r.units.length || r.coaches ? r : { ...r, coaches: shortCars(raw) }; }; // nur die Reihung pro Halt: Wagen zählen
/** Wagenreihung eines Zugs. at gesetzt: vom Gerät, weil der Dienst gerade nichts liefert */
export async function formation({ evu, date, train }) {
  const k = `${evu}|${date}|${train}`;
  try {
    const raw = await fn("formation", { evu, date, train }), r = { ...withCars(raw), raw }; // raw: für «Rohdaten kopieren» (Fehlersuche)
    if (r.units.length || r.coaches || findFormations(raw)?.length) keepFz(k, raw); else { const o = oldFz(k); if (o) return o; }
    return r;
  } catch (e) { const o = oldFz(k); if (o) return o; throw e; }
}
// Der Dienst liefert die Wagenreihung manchmal nur bis zur Abfahrt. Darum bleiben die letzten vier auf dem Gerät und springen ein; at = Stand
const FZ = "komp.fz", fzAll = () => { try { return JSON.parse(localStorage.getItem(FZ)) || []; } catch { return []; } };
const keepFz = (k, raw) => { try { localStorage.setItem(FZ, JSON.stringify([{ k, at: Date.now(), raw }, ...fzAll().filter((x) => x.k !== k)].slice(0, 4))); } catch { /* Speicher voll oder privat */ } };
const oldFz = (k) => { const x = fzAll().find((o) => o.k === k); return x ? { ...withCars(x.raw), raw: x.raw, at: x.at } : null; };
/** Live-Daten einer Fahrt aus OJP: { cancelled, calls: [{ name, ref, arr, arrEst, dep, depEst, quay, quayPlan, notServiced }], situations }. */
export const ojpLive = (journey, day) => fn("timetable", { live: 1, journey, day });
export const ojpTrack = (journey, day, pts) => fn("timetable", { track: 1, journey, day, pts: pts.map((c) => c.join(",")).join("|") }); // Streckenverlauf der offiziellen Schnittstelle
export const railRoute = (points, mode = "rail") => fn("route", { points, mode, seg: 1 }); // mode: rail | road | ship
const trainCache = new Map();
/**
 * Heutige Direktverbindungen a → b (Transitous), die am besten zur Fahrt t passende zuerst: [{ line, km, min, cat, no, trip, stops }].
 * whole = a → b ist die ganze Fahrt (dann zählen auch Fahrzeit und Länge). Gleiche Abfragen nur einmal.
 */
export async function trainLines(a, b, mode = "rail", t = {}, whole = false) {
  for (const time of searchTimes(t)) {
    const key = [a, b, mode, time].join();
    if (!trainCache.has(key)) trainCache.set(key, trGet("v5/plan", new URLSearchParams({ fromPlace: a.join(), toPlace: b.join(), time, transitModes: TR_MODES[MODES[mode].api].join(","), maxTransfers: "0", numItineraries: "6", maxPreTransitTime: "1200", maxPostTransitTime: "1200" }))
      .then((d) => trainsFromPlan(d, a, b, mode === "rail" ? 0.6 : 0.3)).catch((e) => { trainCache.delete(key); throw e; }));
    const L = await trainCache.get(key);
    if (L.length) return rankTrains(t, L, { whole });
  }
  return [];
}
// Linie(n) als Linienstücke ablegen (eine Fahrt oder alle). Fehler sind egal: dann gibt es einfach keine Stücke.
export const harvestRoute = (id) => fn("route", { harvest: 1, ...(id ? { id } : {}) }).catch(() => null);

/**
 * Verbindungen von A nach B (transport.opendata.ch). datetime: «2026-12-21T08:15» (Schweizer Zeit) oder leer = jetzt; arrival: Zeit ist Ankunft.
 * Gibt die Liste «connections» zurück (mit sections, journey, departure, arrival).
 */
export async function connections(from, to, datetime = "", arrival = false, via = "", page = 0) {
  const p = new URLSearchParams({ from, to, limit: "6" }); if (via) p.set("via", via);
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/.exec(datetime || "");
  if (m) { p.set("date", m[1]); p.set("time", m[2]); }
  if (arrival) p.set("isArrivalTime", "1"); if (page) p.set("page", String(page)); // -1: die sechs davor
  return (await getJSON(API + "connections?" + p, { signal: AbortSignal.timeout(12000) })).connections || [];
}
/** Billettpreis einer Verbindung (genau so, wie «connections» sie liefert): { fares: { "2nd": { full, halfFare }, "1st": … } }. Fehler mit retry: später nochmals versuchen. */
export async function fare(connection) {
  let r; try { r = await fetch(API + "fare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(connection), signal: AbortSignal.timeout(12000) }); } catch { throw Object.assign(new Error("Netz"), { retry: true }); }
  if (!r.ok) throw Object.assign(new Error("Preis " + r.status), { retry: r.status === 429 || r.status >= 500 });
  return r.json();
}

export { stopsOf } from "./lib/stops.js";
