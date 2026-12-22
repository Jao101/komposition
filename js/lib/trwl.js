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

// Träwelling-Kategorie → Kategorie-Code der App, wenn die Linie keinen eigenen Buchstaben hat («209» → Bus)
const CAT = { bus: "B", tram: "T", subway: "M", ferry: "BAT", taxi: "TAXI" };
const VIS_PUBLIC = new Set([0, 1]); // 0 öffentlich, 1 nicht gelistet; 2–4 nur Follower/privat/angemeldet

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

/**
 * Ein Träwelling-Status → Zeile für die Tabelle trips (ohne user_id, rider, points: setzt der Server).
 * @param line optional: Streckenlinie als GeoJSON-Koordinaten [[lon, lat], …]
 * @returns null für Flüge und Status ohne Abfahrt/Ankunft
 */
export function toTrip(st, line = null) {
  const c = st?.checkin, o = c?.origin, d = c?.destination;
  if (!c || !o || !d || c.category === "plane") return null;
  const dep = c.manualDeparture || o.departurePlanned || o.departureReal, arr = c.manualArrival || d.arrivalPlanned || d.arrivalReal;
  if (!dep || !o.station?.name || !d.station?.name) return null;
  const [pre, rest] = splitLine(c.lineName);
  const category = pre || CAT[c.category] || "";
  const late = d.arrivalReal && d.arrivalPlanned ? Math.round((Date.parse(d.arrivalReal) - Date.parse(d.arrivalPlanned)) / 6e4) : 0;
  const T = tagMap(st.tags), lt = (x) => [x.latitude ?? x.station?.latitude, x.longitude ?? x.station?.longitude];
  const details = { trwl: st.id, ...(rest || c.lineName ? { line: rest || String(c.lineName) } : {}) };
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
    category, train: c.journeyNumber && !CAT[c.category] ? String(c.journeyNumber) : String(c.lineName || ""),
    operator: c.operator?.name || "",
    vehicle_type: T["trwl:locomotive_class"] || "",
    vehicle_numbers: (T["trwl:vehicle_number"] || "").split(/[,;\/]/).map((x) => x.trim()).filter(Boolean).slice(0, 8),
    delay_min: late > 0 ? late : 0,
    note: String(st.body || "").slice(0, 300),
    route, details,
    is_private: !VIS_PUBLIC.has(st.visibility),
  };
}

/**
 * Fahrten, die schon da sind: gleiche Träwelling- oder Viaduct-ID, oder eine eigene Fahrt mit Abfahrt ±2 Min.
 * Nur nach Zeit, nicht nach Bahnhof: dieselbe Haltestelle heisst je nach Quelle anders («Bubikon» / «Bubikon, Bahnhof»),
 * und niemand sitzt zur gleichen Minute in zwei Fahrzeugen.
 */
export function dupKey(t) { return `${String(t.dep || "").slice(0, 16)}|${String(t.from_station || "").toLowerCase()}`; }
export function onlyNew(rows, have) {
  const src = (t) => (t.details?.trwl ? "t" + t.details.trwl : t.details?.viaduct ? "v" + t.details.viaduct : "");
  const ids = new Set(have.map(src).filter(Boolean)), D = have.map((t) => Date.parse(t.dep)).filter(Boolean);
  const near = (ms) => D.some((x) => Math.abs(x - ms) <= 12e4);
  const out = [];
  for (const r of rows) {
    const ms = Date.parse(r.dep);
    if ((src(r) && ids.has(src(r))) || (ms && near(ms))) continue;
    if (src(r)) ids.add(src(r)); if (ms) D.push(ms); out.push(r);
  }
  return out;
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
/**
 * Neues Ziel einer schon eingecheckten Fahrt auf ihrem Träwelling-Zug: der passende Halt nach dem dortigen Einstieg.
 * @param checkin status.checkin (origin, destination)
 * @returns { same: true } (schon so), { id, arrival } oder null (Zug hält dort nicht)
 */
export function newDestination(stopovers, checkin, row) {
  const S = stopovers || [], o = checkin?.origin, cur = checkin?.destination, B = row.stops?.at(-1);
  if (cur && here(cur, B, row.to_station)) return { same: true };
  const i = S.findIndex((x) => x.id != null && o?.id != null ? x.id === o.id : x.station?.id === o?.station?.id && off(x.departurePlanned, Date.parse(o?.departurePlanned)) < 60e3);
  if (i < 0) return null;
  const E = S.slice(i + 1).filter((x) => x.station?.id && x.arrivalPlanned && !x.cancelled && here(x, B, row.to_station)).sort((x, y) => km(x, B) - km(y, B));
  return E.length ? { id: E[0].station.id, arrival: E[0].arrivalPlanned } : null;
}

/**
 * Ein- und Ausstieg auf dem Träwelling-Zug finden. Träwelling nimmt nur genau seine eigenen Halte und Planzeiten an,
 * darum kommen sie von dort. null: Der Zug fährt nicht passend (z. B. Gegenrichtung).
 * @returns { from: { id }, to: { id }, departure, arrival } oder null
 */
export function legOnTrip(stopovers, row) {
  const S = stopovers || [], A = row.stops?.[0], B = row.stops?.at(-1), dep = Date.parse(row.dep), arr = Date.parse(row.arr);
  const i = S.findIndex((x) => x.station?.id && off(x.departurePlanned, dep) <= 60e3 && here(x, A, row.from_station));
  if (i < 0) return null;
  const E = S.slice(i + 1).filter((x) => x.station?.id && off(x.arrivalPlanned, arr) <= 3 * 60e3 && here(x, B, row.to_station))
    .sort((x, y) => off(x.arrivalPlanned, arr) - off(y.arrivalPlanned, arr));
  return E.length ? { from: S[i].station, to: E[0].station, departure: S[i].departurePlanned, arrival: E[0].arrivalPlanned } : null;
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
export const statusDep = (s) => Date.parse(s?.checkin?.manualDeparture || s?.checkin?.origin?.departurePlanned || s?.checkin?.origin?.departureReal || "") || null;

/** Ende eines Träwelling-Status (geplante Ankunft) in ms. */
export const statusArr = (s) => Date.parse(s?.checkin?.manualArrival || s?.checkin?.destination?.arrivalPlanned || s?.checkin?.destination?.arrivalReal || "") || null;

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
/**
 * Fahrten, die bei Träwelling an einem anderen Bahnhof beginnen oder enden als in der App (mehr als `maxKm` daneben).
 * @returns [{ t, s, from, to }] mit den Namen bei Träwelling
 */
export function wrongStations(trips, statuses, maxKm = 5) {
  const byId = new Map(statuses.map((s) => [Number(s.id), s]));
  const off = (c, st) => Array.isArray(c) && c[0] != null && st?.latitude != null && kmBetween(c, [st.latitude, st.longitude]) > maxKm;
  const out = [];
  for (const t of trips) {
    const s = byId.get(Number(t.details?.trwl)); if (!s?.checkin) continue;
    const o = s.checkin.origin?.station || s.checkin.origin, d = s.checkin.destination?.station || s.checkin.destination;
    if (off(t.stops?.[0]?.c, o) || off(t.stops?.at(-1)?.c, d)) out.push({ t, s, from: o?.name || "", to: d?.name || "" });
  }
  return out;
}

/** Adresse des verknüpften Check-ins bei Träwelling, "" ohne gültige Nummer. */
export const statusUrl = (t) => (/^\d+$/.test(String(t?.details?.trwl ?? "")) ? `https://traewelling.de/status/${t.details.trwl}` : "");

/** Check-ins, die bei Träwelling nicht alle sehen: limited = nur Follower, Angemeldete oder Vertraute; priv = nur man selber. */
export function hiddenStatuses(L) {
  const H = (L || []).filter((s) => s?.id && s.visibility != null && !VIS_PUBLIC.has(s.visibility));
  return { limited: H.filter((s) => s.visibility !== 3), priv: H.filter((s) => s.visibility === 3) };
}

/**
 * Verknüpfte Fahrten, die bei Träwelling eine eigene Fahrt mit nur Start und Ziel sind (gerade Linie).
 * @param statuses eigene Status, @param manual eigene Fahrten von dort (GET /trips)
 * @returns { L: [{ t, uuid, from, to, row }] mit Zwischenhalten zum Nachtragen, none: Anzahl ohne Zwischenhalte }
 */
export function straightTrips(trips, statuses, manual) {
  const S = new Map(statuses.map((s) => [+s.id, s.checkin])), M = new Map(manual.map((m) => [m.tripId, m])), L = [], seen = new Set(); let none = 0;
  for (const t of trips) {
    const m = M.get(S.get(+t.details?.trwl)?.hafasId); if (!m?.uuid || m.stopovers?.length !== 2 || seen.has(m.uuid)) continue;
    const [a, b] = [...m.stopovers].sort((x, y) => Date.parse(x.departurePlanned) - Date.parse(y.departurePlanned)), dep = a.departurePlanned, arr = b.arrivalPlanned;
    if (off(dep, Date.parse(t.dep)) > 10 * 60e3) continue; // Zeit hier später geändert: nicht mehr die gleiche Fahrt
    seen.add(m.uuid);
    const row = { stops: t.stops, dep, arr };
    if (midStops(row).length) L.push({ t, uuid: m.uuid, from: a.station, to: b.station, row }); else none++;
  }
  return { L, none };
}
