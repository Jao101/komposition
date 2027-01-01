// Reisen ohne Oberfläche: Suche Von → Nach, Preise dazu, Speichern. Gebraucht von js/views/plan.js und von der nativen App.
import { S, mine, load, tripById } from "./store.js";
import { count } from "./lib/util.js";
import { num, hm, dateShort, localInput, localDate, zurichDate, duration, lineLabel } from "./lib/format.js";
import { searchStations, planOrt, connections, nearbyStations, halteLoad, stationboard } from "./api.js";
import { nearHalte } from "./lib/halte.js";
import { connInfo, planFrom, ms, connLate, mergeConns, matchLeg, prevTrip, stayText, changeText } from "./lib/plans.js";
import { stayConns, cleanStay } from "./lib/stay.js";
import { chf } from "./lib/fares.js";
import { myAbos, priceFor } from "./fares.js";
import { savePlan, deletePlan, loadPlans, myPlans, legUndo } from "./plans.js";
import { confirmSheet } from "./ui.js";
import { standOf } from "./netz.js";
import { newKm } from "./lib/netz.js";
import { modeOf } from "./lib/modes.js";

export const dayText = (t, now = Date.now()) => (zurichDate(t) === zurichDate(now) ? "heute" : zurichDate(t) === zurichDate(now + 864e5) ? "morgen" : dateShort(new Date(t).toISOString()));
export const PRICE_NOTE = "Preise für eine erwachsene Person, ohne Gewähr. Ohne Sparbillette. Quelle: opentransportdata.swiss über transport.opendata.ch.";

/** Eingaben und Treffer; price[k]: undefined = wird geholt, null = unbekannt */
export const q = { from: "", to: "", date: "", time: "", arr: false, res: null, busy: false, err: "", open: -1, price: [], more: "", end: {}, ids: null, live: new Map(), gps: false, swap: null, shared: null, last: 0, fill: 0, via: "", stay: 0, vid: "" }; // fill zählt hoch, wenn Von, Nach und Zeit von hier gesetzt werden
export const recent = () => count(mine().flatMap((t) => [t.from_station, t.to_station])).slice(0, 5).map(([n]) => n);

// ---- Links aus Mitteilungen (supabase/functions/live-push/planwatch.js) ----
/** «Einchecken» bei Abschnitt i einer Reise: Zug und Ausstieg für den Check-in oder null */
export function planPre(id, i) { const p = myPlans().find((x) => x.id === id), leg = p?.legs[i]; return leg ? { st: leg.from.n, when: localInput(ms(leg.dep) - 5 * 6e4), leg, plan: id, i, prev: prevTrip(p, i) } : null; }
const legText = (l) => `${lineLabel({ category: l.category, train: l.line }) || "Zug"} um ${hm(ms(l.dep))}`;
// «Rückgängig» aus der Mitteilung nach dem automatischen Einchecken
async function undoLeg(p, i) {
  const l = p.legs[i]; if (!(l.trip > 0)) return { msg: "Dieser Zug ist nicht eingecheckt." };
  await load().catch(() => {}); // auch damit die Nummer bei Träwelling da ist, die der Server ergänzt hat
  if (!(await confirmSheet("Check-in zurücknehmen?", `${legText(l)} ab ${l.from.n} wird gelöscht. Die weiteren Züge dieser Reise checkst du dann selber ein.`, "Zurücknehmen"))) return { msg: "" };
  const { deleteTrip, alsoTrwl } = await import("./tripsave.js"), t = tripById(l.trip);
  if (t && !(await deleteTrip(t, alsoTrwl(t) ? "both" : "here"))) return { msg: "" };
  try { await legUndo(p.id, i); return { msg: "Check-in zurückgenommen" }; } catch { return { msg: "Fahrt gelöscht. Schalte das automatische Einchecken bei der Reise noch aus." }; }
}
// «Zug verpasst» aus der gleichen Mitteilung: ohne Rückfrage löschen, danach sucht planLink den nächsten Zug. Nur, was von selbst eingecheckt wurde und noch fährt. → Meldung, wenn es nicht geht
async function missLeg(p, i, now) {
  const l = p.legs[i]; if (ms(l.arr) < now) return "Dieser Zug ist schon angekommen.";
  if (!l.trip) return "";
  await load().catch(() => {});
  const t = tripById(l.trip); if (t && !t.details?.auto) return "Diesen Zug hast du selber eingecheckt. Löschen kannst du ihn bei der Fahrt.";
  const { deleteTrip, alsoTrwl } = await import("./tripsave.js");
  if (t && !(await deleteTrip(t, alsoTrwl(t) ? "both" : "here"))) return null; // Meldung kam schon
  await legUndo(p.id, i).catch(() => {}); return "";
}
/** kind: "zurueck", "verpasst", "einchecken" oder "ersatz" (ab at, Minuten seit 1970). Gibt { pre } für den Check-in, { swap: true } (Suche ist ausgefüllt) oder { msg } zurück. */
export async function planLink(kind, id, i, at = 0, nrs = "", via = "", now = Date.now()) {
  if (kind === "geteilt") return sharedLink(id, i, at, nrs, via, now);
  id = +id; i = +i; await Promise.race([loadPlans(true).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]); // vielleicht auf einem anderen Gerät eingecheckt oder gespeichert
  const p = myPlans().find((x) => x.id === id), l = p?.legs[i];
  if (!l) return { msg: "Diese Reise gibt es nicht mehr." };
  if (kind === "zurueck") return undoLeg(p, i);
  const miss = kind === "verpasst", auto = miss && (!!p.auto || l.trip > 0); // die neue Verbindung checkt dann auch wieder von selbst ein
  if (miss) { const msg = await missLeg(p, i, now); if (msg !== "") return { msg: msg || "" }; }
  else if (l.trip) return { msg: "Dieser Zug ist schon eingecheckt." };
  if (kind === "einchecken") return ms(l.arr) < now ? { msg: "Dieser Zug ist schon angekommen." } : { pre: planPre(id, i) };
  const t = localInput(Math.max(now, at * 6e4 || ms(l.dep)));
  Object.assign(q, { from: l.from.n, to: p.to_station, date: t.slice(0, 10), time: t.slice(11, 16), arr: false, res: null, err: "", ...stayAt(p, i), shared: null, fill: q.fill + 1, swap: { id, i, at: swapAt(p, i), stay: stayNote(p, i), from: l.from.n, to: p.to_station, dep: ms(l.dep), name: l.name, auto, text: `${miss ? "Verpasst:" : "Ersatz für"} ${legText(l)} ab ${l.from.n}` } });
  return { swap: true, ...(miss && l.trip ? { msg: "Fahrt gelöscht" } : {}) };
}
// ---- Reise teilen: Der Link nennt nur Bahnhöfe, Abfahrt und Zugnummern (#/reise/geteilt/<von>/<nach>/<Minuten seit 1970>/<Nummern>/<Umstieg>), der Rest kommt frisch vom Fahrplan ----
const trainNr = (l) => String(l.name || "").replace(/^0+/, "").replace(/[^A-Za-z0-9]/g, "") || "0";
const nrsOf = (p) => p.legs.map(trainNr).join("-");
const place = (x) => encodeURIComponent(x.id || x.n);
const viaPart = (p) => { const j = stayLeg(p, 0); return j > 0 ? `${place(p.legs[j - 1].to)}~${p.legs[j].stay}` : place(p.legs[(p.legs.length - 1) >> 1].to); }; // «…~30»: dort 30 Min. Aufenthalt
export const planUrl = (p, base = location.origin + location.pathname) => `${base}#/reise/geteilt/${place(p.legs[0].from)}/${place(p.legs.at(-1).to)}/${Math.round(ms(p.dep) / 6e4)}/${nrsOf(p)}${p.legs.length > 1 ? "/" + viaPart(p) : ""}`;
/** Text zum Teilen: Züge zum Lesen auch ohne App, darunter der Link */
export function planShareText(p, base) {
  const row = (l) => `${hm(ms(l.dep))} ${l.from.n}${l.pl ? ` (Gleis ${l.pl})` : ""} – ${hm(ms(l.arr))} ${l.to.n}, ${lineLabel({ category: l.category, train: l.line }) || "Zug"}`;
  return `${p.from_station} → ${p.to_station}, ${dateShort(new Date(ms(p.dep)).toISOString())}\n${p.legs.flatMap((l, i) => [stayText(p.legs, i), row(l)]).filter(Boolean).join("\n")}\n${planUrl(p, base)}`;
}
async function sharedLink(from, to, at, nrs, via, now) {
  let a, b, u; try { a = decodeURIComponent(from || ""); b = decodeURIComponent(to || ""); u = decodeURIComponent(via || ""); } catch { /* kaputt */ } const t = +at * 6e4;
  if (!a || !b || !Number.isFinite(t) || t <= 0) return { msg: "Dieser Link ist nicht vollständig." };
  if (t < now - 12 * 36e5) return { msg: "Diese Reise ist schon vorbei." };
  // get(Umstieg): für Reisen, die nicht auf dem schnellsten Weg fahren
  const [, u1, u2] = /^(.*)~(\d+)$/.exec(u) || [], stay = cleanStay(u2);
  const get = async (v) => (await (v && stay ? stayConns(find, a, u1, b, { when: localInput(t), min: stay }) : connections(a, b, localInput(t), false, v))).filter((c) => planFrom(c)), is = (c) => { const p = planFrom(c); return Math.abs(ms(p.dep) - t) < 6e4 && nrsOf(p) === nrs; };
  let R; try { R = await get(""); if (u && !R.some(is)) { const V = await get(u).catch(() => []); if (V.some(is)) R = V; } } catch { return { msg: "Der Fahrplan-Dienst antwortet gerade nicht. Öffne den Link nochmals." }; }
  if (!R.length) return { msg: "Diese Verbindung gibt es nicht mehr." };
  const hit = R.find(is), p = planFrom(hit || R[0]), w = localInput(t);
  Object.assign(q, { from: p.from_station, to: p.to_station, date: w.slice(0, 10), time: w.slice(11, 16), arr: false, err: "", more: "", end: {}, ids: [a, b], via: "", stay: 0, vid: "", swap: null, res: hit ? [hit] : R, open: 0, price: [], fill: q.fill + 1,
    shared: { t: `Geteilte Reise nach ${p.to_station}`, sub: hit ? `Abfahrt ${dayText(t)} um ${hm(t)} in ${p.from_station}.` : `Die geteilte Verbindung um ${hm(t)} fährt so nicht mehr. Das passt am besten.` } });
  q.live.clear(); return { shared: true };
}
/** Gespeicherte Reise für den Kalender: Titel, Ort, Beginn und Ende (ms), Züge als Text */
export function planEvent(p, base) { const [, ...rows] = planShareText(p, base).split("\n"); return { title: `${p.from_station} → ${p.to_station}`, place: p.from_station, dep: ms(p.dep), arr: ms(p.arr), text: rows.join("\n") }; }
/** dasselbe als Kalender-Datei (iCalendar, RFC 5545): Zeilen höchstens 75 Bytes, Sonderzeichen geschützt */
export function planIcs(p, base, now = Date.now()) {
  const e = planEvent(p, base), z = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, ""), esc = (s) => String(s).replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n"), B = new TextEncoder();
  const fold = (s) => { const out = []; let l = "", n = 0; for (const c of s) { const w = B.encode(c).length; if (n + w > 74) { out.push(l); l = " "; n = 1; } l += c; n += w; } return [...out, l].join("\r\n"); };
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Komposition//Reise//DE", "BEGIN:VEVENT", `UID:reise-${p.id}@komposition`, `DTSTAMP:${z(now)}`, `DTSTART:${z(e.dep)}`, `DTEND:${z(e.arr)}`, `SUMMARY:${esc(e.title)}`, `LOCATION:${esc(e.place)}`, `DESCRIPTION:${esc(e.text)}`, "END:VEVENT", "END:VCALENDAR", ""].map(fold).join("\r\n");
}
/** Rückreise zu einer gespeicherten Reise: Von und Nach getauscht, Zeit ab der Ankunft; gesucht wird erst auf Knopfdruck. */
export function planBack(id, now = Date.now()) {
  const p = myPlans().find((x) => x.id === id); if (!p) return false;
  const t = localInput(Math.max(now, ms(p.arr)));
  Object.assign(q, { from: p.to_station, to: p.from_station, date: t.slice(0, 10), time: t.slice(11, 16), arr: false, res: null, err: "", open: -1, via: "", stay: 0, swap: null, shared: null, fill: q.fill + 1 });
  return true;
}
// Aufenthalt, der nach Zug i noch kommt: bleibt beim Ändern und beim Ersatz erhalten
const stayLeg = (p, i) => p.legs.findIndex((l, k) => k > i && l.stay);
const stayAt = (p, i) => { const j = stayLeg(p, i); return j < 0 ? { via: "", stay: 0 } : { via: p.legs[j - 1].to.n, stay: p.legs[j].stay }; };
const stayNote = (p, i) => { const s = stayAt(p, i); return s.stay ? ` Mit ${duration(s.stay)} Aufenthalt in ${s.via}.` : ""; };
const swapAt = (p, i) => Object.fromEntries([p.legs[i].from, p.legs.at(-1).to, p.legs[stayLeg(p, i) - 1]?.to].filter(Boolean).filter((x) => x.id).map((x) => [x.n, { id: x.id, name: x.n }]));
/** Reise ändern: Suche ab dem ersten offenen Zug ausfüllen, der gewählte Treffer ersetzt den Rest. Gibt eine Meldung zurück, wenn es nichts zu ändern gibt, sonst "". Danach searchPlan(). */
export function planEdit(id, now = Date.now()) {
  const p = myPlans().find((x) => x.id === +id), i = p ? p.legs.findIndex((l) => !l.trip && ms(l.arr) > now) : -1; if (!p) return "Diese Reise gibt es nicht mehr."; if (i < 0) return "Alle Züge dieser Reise sind schon eingecheckt oder vorbei.";
  const l = p.legs[i], t = localInput(Math.max(now, ms(l.dep)));
  Object.assign(q, { from: l.from.n, to: p.to_station, date: t.slice(0, 10), time: t.slice(11, 16), arr: false, res: null, err: "", open: -1, ...stayAt(p, i), shared: null, fill: q.fill + 1,
    swap: { edit: true, at: swapAt(p, i), stay: stayNote(p, i), id: p.id, i, day: i === 0, from: l.from.n, to: p.to_station, dep: ms(l.dep), nrs: p.legs.slice(i).map(trainNr).join("-"), text: i ? `Weiterreise ab ${l.from.n} ändern` : `Reise nach ${p.to_station} ändern` } });
  return "";
}
/** Treffer, die gehen: beim Ersatz ohne den Zug, der ausfällt oder nicht mehr erreicht wird */
const usable = (c) => { const p = planFrom(c), s = q.swap; return !!p && !(s && !s.edit && p.legs.some((l) => l.name === s.name && Math.abs(ms(l.dep) - s.dep) < 6e4)); };

const find = (a, b, when, arr, page) => connections(a, b, when, arr, "", page);
const hits = (a, b, when, arr, page = 0) => (q.vid && q.stay ? stayConns(find, a, q.vid, b, { when, arr, page, min: q.stay }) : connections(a, b, when, arr, q.vid, page));
/** Verbindungen suchen. draw(): Seite neu zeichnen. Gibt zurück, was noch fehlt, sonst "" */
export async function searchPlan(draw, onPrice) {
  if (!q.from || !q.to) return "Von und Nach ausfüllen.";
  q.via ||= ""; q.stay = cleanStay(q.stay); if (q.stay && !q.via) return "Zwischenhalt für den Aufenthalt ausfüllen.";
  if (q.swap && (q.from !== q.swap.from || q.to !== q.swap.to)) q.swap = null; // etwas anderes gesucht
  q.shared = null;
  Object.assign(q, { busy: true, err: "", res: null, open: -1, more: "", end: {}, ids: null }); q.live.clear(); draw();
  try {
    const known = q.swap?.at || {}; // Bahnhöfe der gespeicherten Reise sind schon bekannt, nicht nochmals nach dem Namen suchen
    const [a, b, v] = await Promise.all([q.from, q.to, q.via].map(async (n) => (n ? known[n] || (await searchStations(n))[0] : null)));
    if (!a || !b || (q.via && !v)) throw new Error(`«${!a ? q.from : !b ? q.to : q.via}» nicht gefunden.`);
    const [A, B, V] = await Promise.all([a, b, v].map(planOrt)); // Ausland: Nummer im Schweizer Fahrplan
    if (!A || !B || (v && !V)) throw new Error(`«${(!A ? a : !B ? b : v).name}» im Schweizer Fahrplan nicht gefunden.`);
    q.via = v?.name || ""; q.vid = V?.id || "";
    q.from = a.name; q.to = b.name; if (q.swap) Object.assign(q.swap, { from: a.name, to: b.name }); q.ids = [A.id, B.id];
    const when = q.date || q.time ? `${q.date || localDate(Date.now())}T${q.time || localInput(Date.now()).slice(11, 16)}` : "";
    q.res = (await hits(...q.ids, when, q.arr)).filter(usable);
    if (!q.res.length) q.err = q.vid ? `Keine Verbindung über ${q.via}${q.stay ? ` mit ${duration(q.stay)} Aufenthalt` : ""} gefunden. Versuch es ohne Zwischenhalt.` : "Keine Verbindung gefunden. Versuch eine andere Zeit.";
    if (q.swap?.edit) { const s = q.swap; q.open = q.res.findIndex((c) => { const p = planFrom(c); return ms(p.dep) !== s.dep && nrsOf(p) === s.nrs; }); if (q.open >= 0) checkHit(q.open, draw); } // anderer Tag: die gleichen Züge gleich aufklappen
    else if (q.res.length === 1 || (q.swap && q.res.length)) { q.open = 0; checkHit(0, draw); }
  } catch (e) { q.err = /nicht gefunden/.test(e.message) ? e.message : "Der Fahrplan-Dienst antwortet gerade nicht. Versuch es nochmals."; q.res = null; }
  q.busy = false; prices(onPrice); draw(); return "";
}
/** Frühere (dir -1) oder spätere (1) Verbindungen dazuholen. Gibt einen Hinweis zurück, wenn es keine gibt, sonst "" */
export async function moreHits(dir, draw, onPrice) {
  const R = q.res; if (!R?.length || q.more || !q.ids) return "";
  q.more = dir < 0 ? "vor" : "nach"; draw(); let msg = "";
  const t = ms(planFrom(dir < 0 ? R[0] : R.at(-1)).dep), none = dir < 0 ? "Keine früheren Verbindungen gefunden." : "Keine späteren Verbindungen gefunden.";
  try {
    const more = (await hits(...q.ids, localInput(dir < 0 ? t : t + 6e4), false, dir < 0 ? -1 : 0)).filter(usable);
    if (q.res !== R) return ""; // inzwischen neu gesucht
    const all = mergeConns(R, more), open = R[q.open], old = new Map(R.map((c, i) => [c, q.price[i]]));
    if (all.length === R.length) { msg = none; q.end[dir] = true; } else { q.res = all; q.open = open ? all.indexOf(open) : -1; prices(onPrice, old); }
  } catch { msg = "Der Fahrplan-Dienst antwortet gerade nicht. Versuch es nochmals."; }
  q.more = ""; draw(); return msg;
}
/** Beim Aufklappen: Ausfall und Gleiswechsel von den Abfahrtstafeln holen (nur Züge der nächsten 2 Stunden; die Verbindungssuche liefert beides nicht). */
export async function checkHit(k, draw) {
  const c = q.res?.[k], p = planFrom(c); if (!p || q.live.has(c)) return;
  const now = Date.now(), L = p.legs.map((l) => (ms(l.dep) > now - 6e5 && ms(l.dep) < now + 72e5 && l.from.id ? l : null)); if (!L.some(Boolean)) return;
  q.live.set(c, []);
  const X = await Promise.all(L.map(async (l) => { if (!l) return null; try { const j = matchLeg(await stationboard(l.from.id, localInput(ms(l.dep)), "all"), l); return j && { x: !!j.cancelled, pl: j.stop?.platform || "", was: j.stop?.platformPlan || "" }; } catch { return null; } }));
  if (X.some((x) => x?.x || (x?.pl && x.was && x.pl !== x.was))) { q.live.set(c, X); draw(); }
}
/** Bahnhof in der Nähe als Start. auto: nur, wenn der Standort schon erlaubt ist (fragt nie von selbst). Gibt { name } oder { msg } zurück. */
export async function nearFrom(auto = false) {
  if (!navigator.geolocation) return { msg: auto ? "" : "Dieses Gerät kennt keinen Standort." };
  if (auto && (await Promise.resolve(navigator.permissions?.query({ name: "geolocation" })).catch(() => null))?.state !== "granted") return { msg: "" };
  try {
    const { coords: { latitude: a, longitude: b } } = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 10000, maximumAge: 6e4 }));
    const rail = nearHalte(await halteLoad(), a, b, .7)[0], name = rail?.name || (await nearbyStations(a, b))[0]?.name; // Bahnhof bis 700 m vor der nächsten Bushaltestelle
    return name ? { name } : { msg: "Kein Bahnhof in der Nähe gefunden." };
  } catch (e) { return { msg: auto ? "" : e?.code === 1 ? "Der Standort ist nicht erlaubt." : "Der Standort ist gerade nicht verfügbar." }; }
}
// Preise der Trefferliste holen: höchstens zwei Anfragen gleichzeitig, gleiche Züge nur einmal
let run = 0;
/** Von «Schweiz freifahren»: Suche mit Start und Ziel ausfüllen. Gesucht wird, sobald die Seite offen ist (auto). */
export const planRoute = (from, to) => { Object.assign(q, { from, to, date: "", time: "", arr: false, res: null, err: "", open: -1, more: "", end: {}, ids: null, via: "", stay: 0, vid: "", swap: null, shared: null, auto: true, fill: q.fill + 1 }); };
const neu = new WeakMap(); // Verbindung -> neue km
/** «5 km neu»: so viel bringt Treffer k für «Schweiz freifahren». Leer, wenn nichts neu ist oder die genaue Strecke nicht klar ist. */
export const newText = (k) => { const v = neu.get(q.res?.[k]); return v >= 0.1 ? `${num(v, v < 10 ? 1 : 0)} km neu` : ""; };
async function newKms(onPrice) {
  const R = q.res; if (!R?.length) return;
  try {
    const st = await standOf(S.me.id); if (q.res !== R || !st.km) return; // wer noch nichts gefahren ist, für den ist alles neu
    R.forEach((c, k) => { if (neu.has(c)) return; neu.set(c, newKm(st.net, st.done, c.sections.filter((s) => s.journey && modeOf(s.journey.category) === "rail").map((s) => (s.journey.passList || []).filter((p) => p.station?.coordinate?.x).map((p) => ({ n: p.station.name, c: [p.station.coordinate.x, p.station.coordinate.y] })))) ?? 0); onPrice(k); });
  } catch { /* ohne Bahnnetz steht einfach nichts */ }
}
export function prices(onPrice, old = null) { // old: schon bekannte Preise (beim Nachladen)
  const R = q.res, me = ++run, abos = myAbos(); q.price = []; if (!R) return; newKms(onPrice);
  let i = 0;
  const next = async () => { while (i < R.length) { const k = i++; if (old?.get(R[k]) !== undefined) { q.price[k] = old.get(R[k]); onPrice(k); continue; } const p = await priceFor(R[k], abos).catch(() => null); if (me !== run || q.res !== R) return; q.price[k] = p; onPrice(k); } };
  next(); next();
}
export function priceText(k) { const p = q.price[k]; return p === undefined ? "" : p === null ? "Preis unbekannt" : p.all ? "im Abo" : `${p.max ? "höchstens " : p.part ? "Rest " : ""}${chf(p.chf)}`; }
/** Zeile eines Treffers (late: Verspätung, warn: was nicht klappt, live: Ausfall und Gleis pro Zug): Zeiten, Dauer mit Umstiegen und Tag, Züge mit Zwischenhalten (nur hier, gespeichert werden sie nicht) */
export function connRow(c) {
  const x = connInfo(c); if (!x) return null;
  const mid = c.sections.filter((s) => s.journey).map((s) => (s.journey.passList || []).slice(1, -1).filter((p) => p.station?.name && (p.arrival || p.departure)));
  const late = connLate(c), live = q.live.get(c) || [], gone = live.findIndex((l) => l?.x);
  const warn = gone >= 0 ? `${lineLabel({ category: x.legs[gone].category, train: x.legs[gone].line }) || "Zug"} fällt aus` : late.miss ? (late.miss.s === "weg" ? `Anschluss in ${late.miss.at} klappt wohl nicht` : `Anschluss in ${late.miss.at} wird knapp`) : "";
  return { dep: hm(x.depMs), arr: hm(x.arrMs), late, warn, bad: gone >= 0 || late.miss?.s === "weg", live, t: `${hm(x.depMs)} → ${hm(x.arrMs)}`, sub: `${duration(x.min)} · ${changeText(x.legs)}${dayText(x.depMs) !== "heute" ? ` · ${dayText(x.depMs)}` : ""}`, legs: x.legs, mid };
}
/** Treffer k als Reise speichern; beim Ersatz bleiben die Züge davor, die alte Reise geht weg (neue Nummer, damit die Mitteilungen von vorn beginnen). Gibt die Meldung zurück. */
export async function saveHit(k) {
  const p = planFrom(q.res?.[k]), s = q.swap, old = s && myPlans().find((x) => x.id === s.id); if (!p) return "";
  if (!s && myPlans().some((x) => ms(x.dep) === ms(p.dep) && nrsOf(x) === nrsOf(p))) return "Diese Reise hast du schon gespeichert.";
  const kept = old ? old.legs.slice(0, s.i) : []; if (kept.length && old.legs[s.i].stay) p.legs[0].stay = old.legs[s.i].stay;
  const neu = await savePlan(kept.length ? { from_station: old.from_station, to_station: p.to_station, dep: old.dep, arr: p.arr, legs: [...kept, ...p.legs], ...(old.auto || s.auto ? { auto: true } : {}) } : old && (old.auto || s.auto) ? { ...p, auto: true } : p);
  Object.assign(q, { res: null, open: -1, swap: null, shared: null, last: neu.id }); if (!old) return "Reise gespeichert";
  try { await deletePlan(old.id); return s.edit ? "Reise geändert" : "Reise ersetzt"; } catch { return "Neue Reise gespeichert. Die alte liess sich nicht löschen."; }
}
