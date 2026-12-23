// Umzug von Träwelling: Check-ins («Status») aus der öffentlichen Träwelling-API in Komposition-Fahrten umwandeln.
// API: https://traewelling.de/api/documentation (Daten gehören der Person selbst; wir lesen nur ihre eigenen Fahrten).
import { localDate } from "./format.js";

export const TRWL = "https://traewelling.de/api/v1";

/** «@name», «https://traewelling.de/@name» oder «name» → «name». */
export function usernameOf(input) {
  const s = String(input || "").trim();
  const m = s.match(/traewelling\.de\/@([\w.-]+)/i) || s.match(/^@?([\w.-]{1,40})$/);
  return m ? m[1] : "";
}

const VIS_PUBLIC = new Set([0, 1]);
// Verkehrsart → Kategorie-Code der App und die Buchstaben, die als eigene Kategorie stehen bleiben dürfen («EV2», «U14»).
const LOCAL = {
  bus: ["B", ["B", "BUS", "NB", "NFB", "EV"]], tram: ["T", ["T", "TRAM", "FUN", "GB", "SL", "PB", "LB"]],
  subway: ["M", ["M", "MET", "METRO", "U"]], ferry: ["BAT", ["BAT", "FAE", "FÄH"]], taxi: ["TAXI", ["TAXI"]],
};
const MODE = { FUNICULAR: "FUN", AERIAL_LIFT: "GB" }; // Träwelling führt beide als «tram»

/** Linie aufteilen: «RE 5» → ["RE", "5"], «ICE123» → ["ICE", "123"], «209» → ["", "209"]. Lange Wörter («Einrücken») sind keine Kategorie. */
export function splitLine(name) {
  const s = String(name || "").trim(), m = s.match(/^([A-Za-zÄÖÜäöü]{1,5})\s*(\d.*)?$/);
  return m && (m[2] || m[1].length <= 4) ? [m[1].toUpperCase(), (m[2] || "").trim()] : ["", s];
}

/** Linie verdünnen (höchstens `max` Punkte, Anfang und Ende bleiben). */
export function thin(pts, max = 400) {
  if (!Array.isArray(pts) || pts.length <= max) return pts;
  const k = Math.ceil(pts.length / max), out = pts.filter((_, i) => i % k === 0);
  if (out.at(-1) !== pts.at(-1)) out.push(pts.at(-1));
  return out;
}

const tagMap = (tags) => Object.fromEntries((tags || []).map((t) => [t.key, String(t.value ?? "").trim()]));

/** «94 85 3 502 023-4» → «502 023», «501 ??? + 501 020» → «501 020»; ohne Ziffern oder mit Fragezeichen: weg. */
export const cleanUnits = (s) => [...new Set(String(s || "").split(/[,;\/+]/).map((x) => x.trim()).filter((x) => /\d/.test(x) && !x.includes("?"))
  .map((x) => { const m = x.replace(/[\s-]/g, "").match(/^9\d85\d(\d{3})(\d{3})\d$/); return m ? `${m[1]} ${m[2]}` : x; }))].slice(0, 8);

/**
 * Ein Träwelling-Status → Zeile für die Tabelle trips (ohne user_id, rider, points: setzt der Server).
 * @param line optional: Streckenlinie als GeoJSON-Koordinaten [[lon, lat], …]
 * @returns null für Flüge und Status ohne Abfahrt/Ankunft
 */
export function toTrip(st, line = null) {
  const c = st?.checkin, o = c?.origin, d = c?.destination;
  if (!c || !o || !d || c.category === "plane") return null;
  // dep/arr = Fahrplan. manual… sind von Hand eingetragene ECHTE Zeiten: nur Ersatz, wenn der Fahrplan fehlt, und für die Verspätung.
  const dep = o.departurePlanned || c.manualDeparture || o.departureReal, arr = d.arrivalPlanned || c.manualArrival || d.arrivalReal;
  if (!dep || !o.station?.name || !d.station?.name) return null;
  const name = /[\p{L}\d]/u.test(c.lineName || "") ? String(c.lineName).trim() : ""; // «?» ist keine Linie
  const [pre, rest] = splitLine(name), loc = LOCAL[c.category], T = tagMap(st.tags);
  const own = !loc || loc[1].includes(pre); // Buchstaben sind die Kategorie, sonst Teil der Linie (Tram «A», Seilbahn «H3»)
  const category = own && pre ? pre : loc ? MODE[c.mode] || loc[0] : "";
  const nr = own && rest ? rest : name, run = c.manualJourneyNumber || T["trwl:journey_number"] || c.journeyNumber;
  const real = d.arrivalReal || c.manualArrival, late = real && d.arrivalPlanned ? Math.round((Date.parse(real) - Date.parse(d.arrivalPlanned)) / 6e4) : 0;
  const lt = (x) => [x.latitude ?? x.station?.latitude, x.longitude ?? x.station?.longitude];
  const details = { trwl: st.id, ...(nr ? { line: nr } : {}) };
  if (T["trwl:wagon"]) details.wagon = T["trwl:wagon"].slice(0, 20);
  if (T["trwl:seat"]) details.seat = T["trwl:seat"].slice(0, 20);
  if (T["trwl:travel_class"]) details.class = /1/.test(T["trwl:travel_class"]) ? "1. Klasse" : "2. Klasse";
  if (T["trwl:ticket"]) details.ticket = T["trwl:ticket"].slice(0, 120);
  const route = Array.isArray(line) && line.length > 1 ? thin(line.map(([lon, lat]) => [+lat.toFixed(5), +lon.toFixed(5)])) : null;
  if (route) details.rs = "tr"; // echte Linie aus Träwelling (Fahrplanquelle): behalten, nicht neu rechnen
  return {
    traveled_on: localDate(dep), dep, arr: arr || null,
    from_station: o.station.name, to_station: d.station.name,
    stops: [{ n: o.station.name, c: lt(o), t: dep }, { n: d.station.name, c: lt(d), ...(arr ? { t: arr } : {}) }],
    km: Math.round((+c.distance || 0) / 100) / 10,
    category, train: run && !loc ? String(run) : nr,
    operator: c.operator?.name || "",
    vehicle_type: T["trwl:locomotive_class"] || "",
    vehicle_numbers: cleanUnits(T["trwl:vehicle_number"]),
    delay_min: late > 0 ? late : 0,
    note: String(st.body || "").slice(0, 300),
    route, details,
    is_private: !VIS_PUBLIC.has(st.visibility),
  };
}

// ---- Fehlende Gattung («9» statt «S9») ----
// Aus dem öffentlichen Fahrplan (transport.opendata.ch, 24.12.2026, 21 Bahnhöfe): «Linie|Zugnummer ohne die letzten zwei Ziffern».
const BANDS = {
  IC: "1|7 2|8 2|14 3|5 3|7 3|10 3|305 5|5 5|15 6|3 6|6 6|9 8|8 21|6 51|16 61|6 61|9 81|8",
  IR: "13|22 13|32 15|25 16|21 17|28 26|23 27|24 32|20 32|168 35|23 35|313 36|19 36|20 37|22 38|11 42|27 46|24 55|17 56|18 57|16 65|33 66|32 70|26 75|28 90|18 95|17",
  RE: "1|41 1|42 1|52 2|10 2|40 2|42 3|38 4|36 5|10 5|11 5|17 6|14 7|17 7|43 7|44 7|53 8|11 8|40 9|42 11|45 12|45 12|47 13|10 24|10 24|47 33|184 37|48 44|44 48|49 56|45",
  R: "1|241 2|242 3|243 4|244 8|248 9|249 11|68 12|67 13|60 16|14 16|74 30|24 31|25 32|24 32|124 41|2 41|71 41|72 42|2 42|3 42|5 42|73 43|5 43|7 61|2 62|1 70|90 91|61 91|62",
  PE: "82|29",
};
const EXACT = [["75", 2106, 2139, "IR"], ["75", 2140, 2149, "RE"], ["30", 2210, 2229, "PE"]]; // Hunderter mit zwei Gattungen
const BAND = new Map(Object.entries(BANDS).flatMap(([c, s]) => s.split(" ").map((k) => [k, c])));
const CH = /^(SBB|Schweiz|THURBO|BLS|Rhätische|Montreux|Matterhorn|Zentralbahn|Regionalps|Transports publics fribourgeois|Berner Oberland)/i;
const S_OPS = /^(SBB|Schweiz|THURBO|BLS|Österreichische Bundesbahnen|DB Regio|S-Bahn)/i;
const RAIL = /^(suburban|regional|regionalExp|national|nationalExpress)$/;

/**
 * Leere Gattung bei Zügen ergänzen, nur wenn sie sicher ist. Reihenfolge: Fahrplan-Tabelle (Linie + Zugnummer),
 * gleiche Linie mit gleichem Hunderter der Zugnummer in den anderen Check-ins derselben Person, S-Bahn ab Zugnummer 8000. Sonst bleibt sie leer.
 * @param pairs [[status, trip], …] (trip darf null sein); ändert die Fahrten direkt.
 */
export function fillCategories(pairs) {
  const info = ([s, t]) => ({ t, l: t.details.line || "", n: /^\d+$/.test(t.train) ? +t.train : 0, art: s.checkin.category });
  const L = pairs.filter(([s, t]) => t && RAIL.test(s.checkin.category)).map(info).filter((x) => /^\d{1,2}$/.test(x.l) && x.n > 0);
  const key = (x) => `${x.art}|${x.l}|${Math.floor(x.n / 100)}`, seen = new Map();
  for (const x of L) if (x.t.category) seen.set(key(x), (seen.get(key(x)) || new Set()).add(x.t.category));
  for (const x of L) if (!x.t.category) x.t.category = guess(x, seen.get(key(x)));
  return pairs;
}
function guess({ t, l, n, art }, own) {
  if (CH.test(t.operator)) {
    const c = EXACT.find(([a, von, bis]) => a === l && n >= von && n <= bis)?.[3] || BAND.get(`${l}|${Math.floor(n / 100)}`);
    if (c) return c;
  }
  if (own?.size === 1) return [...own][0];
  const h = +new Date(t.dep).toLocaleString("sv", { timeZone: "Europe/Zurich" }).slice(11, 13);
  return art === "suburban" && n >= 8000 && (h < 1 || h > 3) && S_OPS.test(t.operator) ? "S" : ""; // 1–4 Uhr: Nachtnetz «SN»
}

const MIN = 6e4, tms = (x) => Date.parse(x) || 0;
const runNr = (t) => { const m = String(t.train || "").match(/(\d{3,})$/); return m ? m[1].replace(/^0+/, "") : ""; }; // Zugnummer ab drei Ziffern
/** Abstand zweier Halte: 0 = gleich … ; Infinity = verschieden. Koordinaten zählen vor Namen. */
function apart(a, an, b, bn) {
  if (a?.c?.[0] != null && b?.c?.[0] != null) { const d = kmBetween(a.c, b.c); return d <= 1.2 ? d : Infinity; }
  return !an || !bn ? 1 : sameStation(an, bn) ? 0.5 : Infinity; // Name fehlt: unbekannt, kein Widerspruch
}
/** Wie gut passt r zu h? Kleiner ist besser, null = andere Fahrt. */
function matchTrip(r, h) {
  const rd = tms(r.dep), hd = tms(h.dep);
  if (rd && hd ? Math.abs(rd - hd) > 5 * MIN : r.traveled_on !== h.traveled_on) return null; // schnell raus, bevor Namen verglichen werden
  const f = apart(r.stops?.[0], r.from_station, h.stops?.[0], h.from_station), z = apart(r.stops?.at(-1), r.to_station, h.stops?.at(-1), h.to_station);
  if (!rd || !hd) return r.traveled_on === h.traveled_on && f + z < Infinity && (!runNr(r) || !runNr(h) || runNr(r) === runNr(h)) ? 50 : null; // CSV-Liste ohne Uhrzeit
  const d = Math.abs(rd - hd) / MIN, a = tms(r.arr) && tms(h.arr) ? Math.abs(tms(r.arr) - tms(h.arr)) / MIN : 0;
  const no = runNr(r) && runNr(r) === runNr(h);
  if (f + z < Infinity ? d <= 5 && a <= 15 : d <= 2 && (no || (Math.min(f, z) < Infinity && a <= 3))) return d + a / 5 + (Number.isFinite(f) ? f : 3) + (Number.isFinite(z) ? z : 3) - (no ? 5 : 0);
  return null;
}
/**
 * Neue Zeilen von den schon vorhandenen trennen.
 * Gleiche Quelle: nur die ID zählt (zwei Check-ins sind zwei Fahrten, auch bei 1 Minute Umstieg).
 * Andere Quelle oder eigener Check-in: Zeit UND Ort, und jede vorhandene Fahrt deckt höchstens eine neue ab.
 * @returns { fresh, pairs: [[neu, vorhanden], …] }
 */
export function pairUp(rows, have) {
  const src = (r) => (r.details?.trwl ? "trwl" : r.details?.viaduct ? "viaduct" : ""), pairs = [], open = [], used = new Set(), seen = new Set();
  const ids = new Map(); for (const h of have) for (const k of ["trwl", "viaduct"]) if (h.details?.[k]) ids.set(k + h.details[k], h);
  for (const r of rows) {
    const k = src(r), id = k + r.details?.[k], h = ids.get(id);
    if (k && h) { pairs.push([r, h]); used.add(h); continue; }
    const twin = `${id && k ? "" : "?"}${r.dep}|${r.from_station}|${r.to_station}|${r.train}`; // dieselbe Zeile zweimal in der Datei
    if ((k && seen.has(id)) || seen.has(twin)) continue;
    if (k) seen.add(id); seen.add(twin); open.push(r);
  }
  const C = [];
  for (const r of open) for (const h of have) { if (used.has(h) || h.details?.[src(r)]) continue; const s = matchTrip(r, h); if (s != null) C.push([s, r, h]); }
  const done = new Set();
  for (const [, r, h] of C.sort((x, y) => x[0] - y[0])) if (!done.has(r) && !used.has(h)) { done.add(r); used.add(h); pairs.push([r, h]); }
  return { fresh: open.filter((r) => !done.has(r)), pairs };
}
/** Gleiche Schnittstelle wie bisher. */
export const onlyNew = (rows, have) => pairUp(rows, have).fresh;

/**
 * Nur LEERE Felder der vorhandenen Fahrt aus der zweiten Quelle füllen. null = nichts zu tun.
 * Bewusst nicht: Sichtbarkeit, Zeiten, Orte, Gattung, Notiz, Sitzplatz, Tags («pendeln» war in der Datei privat, die Fahrt ist vielleicht öffentlich).
 */
export function fill(h, r) {
  const f = {}, d = {};
  for (const k of ["operator", "vehicle_type"]) if (!h[k] && r[k]) f[k] = r[k];
  if (!h.vehicle_numbers?.length && r.vehicle_numbers?.length) f.vehicle_numbers = r.vehicle_numbers;
  for (const k of ["trwl", "viaduct", "class"]) if (r.details?.[k] && !h.details?.[k]) d[k] = r.details[k];
  if (Object.keys(d).length) f.details = { ...h.details, ...d };
  return Object.keys(f).length ? f : null;
}

/**
 * Alle öffentlich sichtbaren Status einer Person holen, Seite für Seite (15 pro Seite), dazu die Streckenlinien.
 * @param onStep (geladen, Seite) für die Fortschrittsanzeige
 */
export async function fetchStatuses(username, { fetch: f = fetch, onStep = () => {}, pause = 250, maxPages = 400, polylines = true, until = null } = {}) {
  const out = [];
  let url = `${TRWL}/user/${encodeURIComponent(username)}/statuses?page=1`;
  for (let page = 1; url && page <= maxPages; page++) {
    const r = await f(url, { headers: { Accept: "application/json" } });
    if (r.status === 404) throw new Error("notfound");
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 5000)); page--; continue; }
    if (!r.ok) throw new Error("http " + r.status);
    const j = await r.json(), S = j.data || [];
    if (S.length) {
      const lines = {};
      if (polylines) try {
        const p = await f(`${TRWL}/polyline/${S.map((s) => s.id).join(",")}`, { headers: { Accept: "application/json" } });
        if (p.ok) for (const ft of (await p.json()).data?.features || []) if (ft.properties?.statusId) lines[ft.properties.statusId] = ft.geometry?.coordinates;
      } catch { /* ohne Linie weiter */ }
      for (const s of S) out.push([s, lines[s.id] || null]);
    }
    onStep(out.length, page);
    url = S.length && until?.(S) ? null : j.links?.next || null;
    if (url && pause) await new Promise((res) => setTimeout(res, pause));
  }
  return out;
}

// ---- Gleichzeitig bei Träwelling einchecken ----
const normLine = (s) => String(s || "").toUpperCase().replace(/\s+/g, "");
const bareNr = (s) => String(s ?? "").trim().replace(/^0+(?=\d)/, "");
/** Echte Zugnummer einer Fahrt: aus der Fahrplan-ID («ch:1:sjyid:100001:19569-001» → «19569»), sonst train ab drei Ziffern (kürzer ist es die Linie). */
export function journeyNo(row) {
  const m = String(row.details?.ojp?.j || "").match(/^ch:1:sjyid:\d+:(\d+)(?:-\d+)?$/);
  if (m) return bareNr(m[1]);
  return /^\d{3,}$/.test(String(row.train || "").trim()) ? bareNr(row.train) : "";
}
/**
 * Mögliche Züge der Fahrt in der Träwelling-Abfahrtstafel, der beste zuerst: gleiche geplante Abfahrt (±1 Min.),
 * dann gleiche Zugnummer, sonst gleiche Linie, sonst der einzige zu dieser Zeit.
 * Die Linie zählt bei Zügen nur mit Gattung («S5»): sonst wäre die S 5 auch das Tram 5.
 */
export function departuresFor(D, row) {
  const dep = Date.parse(row.dep);
  const C = (D || []).filter((d) => !d.cancelled && Math.abs(Date.parse(d.plannedWhen || d.when) - dep) <= 60e3);
  const no = journeyNo(row), byNo = no ? C.filter((d) => bareNr(d.line?.fahrtNr) === no) : [];
  if (byNo.length) return byNo;
  const cat = normLine(row.category), L = [row.details?.line, row.train].map(normLine).filter(Boolean);
  const local = !cat || ["bus", "tram", "subway", "ferry"].includes(trwlCategory(row));
  const want = L.flatMap((l) => [cat + l, ...(local || /^[A-Z]/.test(l) ? [l] : [])]);
  const byLine = C.filter((d) => want.includes(normLine(d.line?.name)));
  return byLine.length ? byLine : C.length === 1 ? C : [];
}
/** Der eine sichere Zug oder null. */
export const matchDeparture = (D, row) => { const L = departuresFor(D, row); return L.length === 1 ? L[0] : null; };

const off = (t, want) => (t && want ? Math.abs(Date.parse(t) - want) : Infinity);
/** Ist der Träwelling-Halt x der Halt s der App? Nach Koordinaten, sonst nach Namen. */
const here = (x, s, name) => {
  const la = x.latitude ?? x.station?.latitude, lo = x.longitude ?? x.station?.longitude;
  return Array.isArray(s?.c) && s.c[0] != null && la != null && lo != null ? kmBetween(s.c, [la, lo]) <= 1.2 : sameStation(s?.n || name, x.station?.name);
};
const km = (x, s) => (Array.isArray(s?.c) && x.latitude != null ? kmBetween(s.c, [x.latitude, x.longitude]) : 0);
const kmTo = (x, s) => km({ latitude: x.latitude ?? x.station?.latitude, longitude: x.longitude ?? x.station?.longitude }, s);
/**
 * Neues Ziel einer schon eingecheckten Fahrt auf ihrem Träwelling-Zug: der passende Halt nach dem dortigen Einstieg.
 * @param checkin status.checkin (origin, destination)
 * @returns { same: true } (schon so), { id, arrival } oder null (Zug hält dort nicht)
 */
export function newDestination(stopovers, checkin, row) {
  const S = stopovers || [], o = checkin?.origin, cur = checkin?.destination, B = row.stops?.at(-1);
  const named = (x) => norm(x?.station?.name) === norm(B?.n || row.to_station);
  if (cur && named(cur)) return { same: true }; // anderer Name: könnte ein Nachbarhalt sein, darum mit allen Halten vergleichen
  const i = S.findIndex((x) => x.id != null && o?.id != null ? x.id === o.id : x.station?.id === o?.station?.id && off(x.departurePlanned, Date.parse(o?.departurePlanned)) < 60e3);
  if (i < 0) return null;
  const E = S.slice(i + 1).filter((x) => x.station?.id && x.arrivalPlanned && !x.cancelled && here(x, B, row.to_station)).sort((x, y) => named(y) - named(x) || kmTo(x, B) - kmTo(y, B) || off(x.arrivalPlanned, Date.parse(row.arr)) - off(y.arrivalPlanned, Date.parse(row.arr)));
  if (E.length && cur?.station?.id === E[0].station.id) return { same: true };
  return E.length ? { id: E[0].station.id, arrival: E[0].arrivalPlanned } : null;
}

/**
 * Ein- und Ausstieg auf dem Träwelling-Zug finden. Träwelling nimmt nur genau seine eigenen Halte und Planzeiten an,
 * darum kommen sie von dort. null: Der Zug fährt nicht passend (z. B. Gegenrichtung).
 * Bushalte liegen oft nur eine Minute auseinander: zuerst der Halt mit gleichem Namen, dann der nächste, dann die Zeit.
 * @returns { from: { id }, to: { id }, departure, arrival } oder null
 */
export function legOnTrip(stopovers, row) {
  const S = (stopovers || []).map((x, i) => ({ x, i })), A = row.stops?.[0], B = row.stops?.at(-1), dep = Date.parse(row.dep), arr = Date.parse(row.arr);
  const same = (x, s, name) => norm(x.station?.name) === norm(s?.n || name);
  const best = (L, s, name, t, want) => L.map((o) => ({ ...o, n: same(o.x, s, name) ? 0 : 1, k: Math.round(kmTo(o.x, s) * 20), t: off(o.x[t], want) })).sort((a, b) => a.n - b.n || a.k - b.k || a.t - b.t);
  const F = best(S.filter(({ x }) => x.station?.id && off(x.departurePlanned, dep) <= 60e3 && here(x, A, row.from_station)), A, row.from_station, "departurePlanned", dep);
  for (const f of F) {
    const e = best(S.filter(({ x, i }) => i > f.i && x.station?.id && off(x.arrivalPlanned, arr) <= 3 * 60e3 && here(x, B, row.to_station)), B, row.to_station, "arrivalPlanned", arr)[0];
    if (e) return { from: f.x.station, to: e.x.station, departure: f.x.departurePlanned, arrival: e.x.arrivalPlanned };
  }
  return null;
}

/** Anfrage für POST /trains/checkin. Private Fahrten bleiben bei Träwelling privat (3), sonst öffentlich (0). */
export function trwlCheckinBody(row, d, from, to) {
  return {
    tripId: d.tripId, lineName: d.line?.name || "", start: from.id, destination: to.id,
    departure: d.plannedWhen || d.when, arrival: row.arr || undefined,
    body: String(row.note || "").slice(0, 280), visibility: row.is_private ? 3 : 0, business: 0,
    ibnr: false, toot: false, chainPost: false,
  };
}

// ---- Alle Fahrten zu Träwelling senden ----
/** Startzeit eines Träwelling-Status (geplante Abfahrt) in ms. */
export const statusDep = (s) => Date.parse(s?.checkin?.origin?.departurePlanned || s?.checkin?.manualDeparture || s?.checkin?.origin?.departureReal || "") || null;

/** Ende eines Träwelling-Status (geplante Ankunft) in ms. */
export const statusArr = (s) => Date.parse(s?.checkin?.destination?.arrivalPlanned || s?.checkin?.manualArrival || s?.checkin?.destination?.arrivalReal || "") || null;

/**
 * Welche Fahrten fehlen bei Träwelling? Übersprungen: schon von dort (details.trwl), dort eine Fahrt mit Abfahrt ±2 Min.,
 * oder dort eine Fahrt zur gleichen Zeit ab/bis zum gleichen Ort (direkt bei Träwelling eingecheckt, Zeit etwas anders) – diese werden in `links` verknüpft.
 * Nicht gesendet: ohne Zeit, in der Zukunft, Ankunft vor Abfahrt (`badTime`).
 */
export function planPush(trips, statuses, now = Date.now(), linked = []) {
  const D = statuses.map((s) => ({ s, a: statusDep(s) })).filter((x) => x.a);
  const used = new Set([...linked, ...trips.map((t) => t.details?.trwl)].filter(Boolean).map(Number)); // gehört schon zu einer Fahrt
  const ends = (t, s) => sameStation(t.from_station, s.checkin?.origin?.station?.name) + sameStation(t.to_station, s.checkin?.destination?.station?.name);
  const near = (ms) => D.filter((x) => Math.abs(x.a - ms) <= 12e4); // gleiche Abfahrt ±2 Min.
  const link = (t, s) => { if (s?.id && !used.has(+s.id)) { used.add(+s.id); links.push({ t, id: s.id }); } };
  const I = statuses.map((s) => ({ s, a: statusDep(s), b: statusArr(s) })).filter((x) => x.a && x.b);
  const overlap = (t, a, b) => I.find((x) => x.a < b && x.b > a && (sameStation(t.from_station, x.s.checkin?.origin?.station?.name) || sameStation(t.to_station, x.s.checkin?.destination?.station?.name)));
  const send = [], links = [], badTime = [], out = { there: 0, noTime: 0, future: 0 };
  for (const t of trips) {
    const ms = Date.parse(t.dep), end = Date.parse(t.arr);
    if (!ms || !end) { out.noTime++; continue; }
    if (ms > now) { out.future++; continue; }
    if (t.details?.trwl) { out.there++; continue; }
    const N = near(ms);
    if (N.length) { // schon dort: auch verknüpfen, bei mehreren die mit den gleichen Orten, dann die zeitlich nächste
      out.there++; link(t, N.filter((x) => !used.has(+x.s.id)).sort((x, y) => ends(t, y.s) - ends(t, x.s) || Math.abs(x.a - ms) - Math.abs(y.a - ms))[0]?.s); continue;
    }
    const o = overlap(t, ms, Math.max(end, ms + 6e4));
    if (o) { out.there++; link(t, o.s); continue; }
    if (end < ms) { badTime.push(t); continue; }
    send.push(t);
  }
  return { send: send.sort((a, b) => Date.parse(a.dep) - Date.parse(b.dep)), links, badTime, ...out };
}

// Kategorie der App → Verkehrsart bei Träwelling (für eigene Fahrten)
const FERN = ["ICE", "IC", "IR", "EC", "ECE", "TGV", "RJ", "RJX", "NJ", "EN", "EST", "ICN", "THA", "FR", "FA", "AZUMA", "LNER", "GR"];
const REGEXP = ["IRE", "RE", "PE", "TER"];
export function trwlCategory(t) {
  const c = String(t.category || "").toUpperCase();
  if (["T", "TRAM", "NFT"].includes(c)) return "tram";
  if (["M", "MET", "METRO"].includes(c)) return "subway";
  if (["B", "BUS", "NB", "NFB", "RUF"].includes(c)) return "bus";
  if (["BAT", "SHIP", "FAE", "FÄH"].includes(c)) return "ferry";
  if (FERN.includes(c)) return /^(IC|IR)$/.test(c) ? "national" : "nationalExpress";
  if (REGEXP.includes(c)) return "regionalExp";
  if (["S", "SN"].includes(c)) return "suburban";
  return "regional";
}
/** Linienname für eine eigene Fahrt: «S 7», «IC 5», sonst Zugnummer oder Kategorie. */
export function lineNameOf(t) {
  const c = String(t.category || "").trim(), l = String(t.details?.line || "").trim(), n = String(t.train || "").trim();
  if (l) return l.toUpperCase().startsWith(c.toUpperCase()) || !c ? l : `${c} ${l}`;
  if (n) return /^\d+$/.test(n) && c ? `${c} ${n}` : n;
  return c || "Fahrt";
}
/**
 * Zwischenhalte einer Fahrt für eine eigene Fahrt bei Träwelling: Dort entsteht die Linie nur aus den Halten.
 * Jeder Halt braucht eine Zeit; fehlt sie, wird sie nach der Strecke zwischen den bekannten Zeiten verteilt.
 * @returns [{ n, c, t }] mit streng steigenden Zeiten (ms) zwischen Abfahrt und Ankunft
 */
export function midStops(t) {
  const a = Date.parse(t.dep), z = Math.max(Date.parse(t.arr), a + 6e4), S = (t.stops || []).filter((s, i, A) => Array.isArray(s?.c) && s.c[0] != null && (s.n || !i || i === A.length - 1));
  if (!a || !z || S.length < 3 || z - a < S.length * 1000) return [];
  const T = S.map((s, i) => { const x = i === 0 ? a : i === S.length - 1 ? z : Date.parse(s.t); return x >= a && x <= z ? x : null; }), D = [0];
  for (let i = 1; i < S.length; i++) D[i] = D[i - 1] + kmBetween(S[i - 1].c, S[i].c);
  for (let i = 1, p = 0; i < S.length; i++) {
    if (T[i] == null) continue;
    for (let k = p + 1; k < i; k++) T[k] = T[p] + (T[i] - T[p]) * (D[i] > D[p] ? (D[k] - D[p]) / (D[i] - D[p]) : (k - p) / (i - p));
    p = i;
  }
  for (let i = 1; i < S.length - 1; i++) T[i] = Math.max(Math.round(T[i] / 1000) * 1000, T[i - 1] + 1000);
  for (let i = S.length - 2; i > 0; i--) T[i] = Math.min(T[i], T[i + 1] - 1000);
  return S.slice(1, -1).map((s, i) => ({ n: s.n, c: s.c, t: T[i + 1] }));
}

/** Anfrage für POST /trips (eigene Fahrt bei Träwelling). mids: [{ id, t }] Zwischenhalte mit Träwelling-Nummer. */
export function manualTripBody(t, from, to, mids = []) {
  const n = String(t.train || "").trim();
  return {
    category: trwlCategory(t), lineName: lineNameOf(t), ...(/^\d{1,9}$/.test(n) ? { journeyNumber: +n } : {}),
    originId: from.id, originDeparturePlanned: new Date(t.dep).toISOString(),
    destinationId: to.id, destinationArrivalPlanned: new Date(Math.max(Date.parse(t.arr), Date.parse(t.dep) + 6e4)).toISOString(),
    ...(mids.length ? { stopovers: mids.map((m) => ({ stationId: m.id, arrival: new Date(m.t).toISOString(), departure: new Date(m.t).toISOString() })) } : {}),
  };
}

// ---- Falsche Bahnhöfe erkennen ----
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
const GENERIC = new Set(["bahnhof", "bhf", "hbf", "bf", "station", "gare", "stazione", "sbb", "hauptbahnhof", "st", "de", "la", "le", "les", "am", "an", "der", "im", "bei"]);
const key = (s) => norm(s).split(" ").find((w) => w.length >= 3 && !GENERIC.has(w)) || norm(s);
/** Passt ein gefundener Bahnhof zum gesuchten Namen? Das erste richtige Wort (meist der Ort) muss vorkommen. «Frankfurt … Flughafen» ≠ «Zürich Flughafen». */
export function sameStation(a, b) {
  const has = (txt, k) => { const p = k.slice(0, Math.max(5, k.length - 1)); return !!p && norm(txt).split(" ").some((w) => w.startsWith(p)); };
  return has(b, key(a)) || has(a, key(b));
}
/** Luftlinie in km zwischen [lat, lon]. */
export function kmBetween(a, b) {
  const R = (x) => x * Math.PI / 180, d = Math.sin(R(b[0] - a[0]) / 2) ** 2 + Math.cos(R(a[0])) * Math.cos(R(b[0])) * Math.sin(R(b[1] - a[1]) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(d));
}

/** Adresse des verknüpften Check-ins bei Träwelling, "" ohne gültige Nummer. */
export const statusUrl = (t) => (/^\d+$/.test(String(t?.details?.trwl ?? "")) ? `https://traewelling.de/status/${t.details.trwl}` : "");

