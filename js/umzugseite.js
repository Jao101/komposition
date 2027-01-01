// Ablauf und Texte von «Fahrten übernehmen» (Träwelling, Viaduct, CSV-Datei) und «Zu Träwelling senden»,
// ohne Oberfläche: gebraucht von js/views/move.js, csvimport.js, push.js und von der nativen App.
import { sb, searchStations } from "./api.js";
import { S, mine, load, allTrips } from "./store.js";
import { sleep } from "./lib/util.js";
import { num, dateDe, hm, depTz, arrTz } from "./lib/format.js";
import { clashes } from "./lib/tripedit.js";
import { parseCSV, parseDate, parseTime, guessColumns, unCell } from "./lib/csv.js";
import { usernameOf, fetchStatuses, toTrip, fillCategories, pairUp, fill, sameStation, lineNameOf, planPush } from "./lib/trwl.js";
import { isViaduct, records, stationsOf, toTrip as viaTrip, inCountry, lineBook, shortOp, service, zonedIso, tooFast } from "./lib/viaduct.js";
import { CODE, modeOf } from "./lib/modes.js";
import { normNr } from "./lib/types.js";
import { pathKm } from "./lib/geo.js";
import { trwlAccount, authedFetch, ownStatuses, pushTrip } from "./traewelling.js";
import { saveLinks } from "./trwllink.js";
import { note } from "./trwlsend.js";
import { fillRoutes } from "./maps.js";

// ---------- Fahrten übernehmen ----------
export const SOURCES = { trwl: "Träwelling", via: "Viaduct", csv: "CSV-Datei" };
/** Stand der Seite. src: Quelle, phase: start | load | preview | save | done */
export let mv = { src: "trwl", phase: "start", user: "", fresh: [], add: [], skipped: 0, n: 0, err: "", keepVis: true, pub: false, done: 0, of: 0 };
let tell = () => {};
/** f(nur): nach jeder Änderung; nur = true, wenn bloss der Zähler mv.n weiterlief */
export const onMove = (f) => { tell = f; };
export const setMove = (x) => { mv = { ...mv, ...x }; tell(); };
const step = (n) => { mv.n = n; tell(true); };

// neue Fahrten und schon vorhandene, denen die zweite Quelle leere Felder füllt
const split = (rows) => { const { fresh, pairs } = pairUp(rows, mine()); return { fresh, add: pairs.map(([r, h]) => [h.id, fill(h, r)]).filter(([, f]) => f) }; };

/** Fahrten von Träwelling holen, mit der eigenen Verbindung auch private → Vorschau */
export async function readTrwl(name) {
  const u = usernameOf(name); if (!u) return setMove({ err: "Das ist kein gültiger Benutzername." });
  setMove({ phase: "load", user: u, n: 0, err: "" });
  try {
    await allTrips();
    const own = trwlAccount()?.user && trwlAccount().user.toLowerCase() === u.toLowerCase();
    const L = await fetchStatuses(u, { fetch: own ? authedFetch : fetch, onStep: step });
    const rows = fillCategories(L.map(([s, line]) => [s, toTrip(s, line)])).map(([, t]) => t && { ...t, operator: shortOp(t.operator) }).filter(Boolean);
    setMove({ phase: "preview", n: rows.length, skipped: L.length - rows.length, ...split(rows) });
  } catch (x) {
    setMove({ phase: "start", err: x.message === "notfound" ? `@${u} gibt es bei Träwelling nicht.` : "Träwelling ist gerade nicht erreichbar. Versuch es später nochmals." });
  }
}

/** Bahnhöfe der Viaduct-Datei suchen (Koordinaten), nur Treffer im richtigen Land. */
async function locate(list) {
  const m = new Map();
  for (const [i, [n, cc]] of list.entries()) {
    try {
      const R = await searchStations(n);
      // richtiges Land, passender Name, und im Ausland keine Schweizer Haltestelle (die Länder-Rechtecke überlappen sich)
      const ok = (o) => o.c[0] != null && inCountry(o.c, cc) && sameStation(n, o.r.name) && !(cc && cc !== "CH" && /^85\d{5}$/.test(String(o.r.id)));
      const x = R.map((r) => ({ r, c: [r.coordinate?.x, r.coordinate?.y] })).find(ok);
      if (x) m.set(n, x.c);
    } catch { /* ohne Koordinaten */ }
    step(i + 1);
    await sleep(250);
  }
  return m;
}
/** Viaduct-Datei lesen → Vorschau */
export async function readViaduct(text) {
  const rows = parseCSV(text);
  if (!rows.length || !isViaduct(rows[0])) return setMove({ err: "Das ist keine Viaduct-Datei. Andere CSV-Dateien kannst du oben unter «CSV-Datei» laden." });
  await allTrips();
  const R = records(rows), have = new Set(mine().map((t) => t.details?.viaduct).filter(Boolean));
  const todo = R.filter((r) => !have.has(r.trip_id)), list = stationsOf(todo);
  setMove({ phase: "load", n: 0, of: list.length, err: "" });
  const coords = await locate(list), book = lineBook(S.trips), T = R.map((r) => viaTrip(r, coords, book)).filter(Boolean);
  setMove({ phase: "preview", n: T.length, skipped: R.length - T.length, ...split(T) });
}

// Schon vorhandene Fahrten, die etwas Sichtbares dazubekommen (nicht nur die Verknüpfung zur Quelle)
const gains = () => mv.add.filter(([, f]) => f.vehicle_numbers || f.vehicle_type || f.operator);
const numbers = () => mv.add.filter(([, f]) => f.vehicle_numbers).length, rides = (n) => `${num(n)} ${n === 1 ? "Fahrt" : "Fahrten"}`;
/** Nichts Neues, aber Angaben für schon vorhandene Fahrten */
function fillInfo() {
  const G = gains(), n = numbers(), at = new Map(mine().map((t) => [t.id, t])), L = G.map(([id, f]) => [at.get(id), f]).filter(([t]) => t).sort(([, a], [, b]) => !!b.vehicle_numbers - !!a.vehicle_numbers);
  return {
    title: n ? `Fahrzeugnummern für ${rides(n)}` : `Angaben für ${rides(G.length)}`, kpis: [[num(G.length), G.length === 1 ? "Fahrt" : "Fahrten"], [num(n), "mit Nummer"], [num(mv.n), "in der Datei"]].slice(0, mv.src === "trwl" ? 2 : 3),
    sub: "Diese Fahrten hast du schon. Dazu kommen nur Angaben, die bei dir fehlen.",
    list: L.slice(0, 5).map(([t, f]) => [f.vehicle_numbers?.join(", ") || f.vehicle_type || f.operator, ` · ${t.from_station} → ${t.to_station} · ${dateDe(t.traveled_on)}`]), more: L.length > 5 ? `und ${L.length - 5} weitere` : "",
    check: "", on: false, note: "Was du schon eingetragen hast, bleibt.", go: `Bei ${rides(G.length)} ergänzen`,
  };
}
/** Alles, was die Vorschau zeigt. none: nichts Neues dabei */
export function previewInfo() {
  const R = mv.fresh, trwl = mv.src === "trwl", who = trwl ? `@${mv.user}` : "der Datei";
  if (!R.length && gains().length) return fillInfo();
  if (!R.length) return { none: mv.n ? `Alle ${mv.n} Fahrten von ${who} sind schon in Komposition.` : trwl ? `@${mv.user} hat keine öffentlichen Fahrten.` : "In der Datei stehen keine Fahrten." };
  const D = R.map((t) => t.traveled_on).sort(), km = R.reduce((n, t) => n + (+t.km || 0), 0), pub = R.filter((t) => !t.is_private).length, there = mv.n - R.length;
  const kind = (t) => (t.category === "T" ? "Tram" : t.category === "M" ? "Metro" : t.category === "B" ? "Bus" : t.category === "BAT" ? "Schiff" : "Zug");
  const modes = mv.src === "via" ? Object.entries(R.reduce((m, t) => { const k = kind(t); m[k] = (m[k] || 0) + 1; return m; }, {})).map(([k, v]) => `${v} ${k}`).join(" · ") : "";
  return {
    title: `${num(R.length)} Fahrten gefunden`, kpis: [[num(R.length), "Fahrten"], [num(km), "km"], trwl ? [num(R.filter((t) => t.route).length), "mit Strecke"] : [num(R.filter((t) => t.stops[0].c && t.stops.at(-1).c).length), "auf der Karte"]],
    sub: `${dateDe(D[0])} bis ${dateDe(D.at(-1))}${modes ? ` · ${modes}` : ""}${there ? ` · ${there} schon vorhanden${numbers() ? ` (bei ${num(numbers())} kommt die Fahrzeugnummer dazu)` : ""}` : ""}${mv.skipped ? ` · ${mv.skipped} ${trwl ? "Flüge oder unvollständige" : "abgesagte, verpasste oder unvollständige"} übersprungen` : ""}`,
    list: R.slice(0, 5).map((t) => [`${t.from_station} → ${t.to_station}`, ` · ${dateDe(t.traveled_on)}${t.category || t.details.line ? ` · ${[t.category, t.details.line].filter(Boolean).join(" ")}` : ""}`]), more: R.length > 5 ? `und ${R.length - 5} weitere` : "",
    check: trwl ? `Sichtbar wie bei Träwelling (${pub} öffentlich)` : "Für alle sichtbar", on: trwl ? mv.keepVis : mv.pub,
    note: trwl ? `Ohne Haken sind alle Fahrten zuerst nur für dich sichtbar.${there ? " Schon vorhandene Fahrten behalten ihre Sichtbarkeit." : ""} Für nachgetragene Fahrten gibt es weniger Punkte.` : "Ohne Haken sind die Fahrten zuerst nur für dich sichtbar. Für nachgetragene Fahrten gibt es weniger Punkte.",
    go: `${num(R.length)} Fahrten übernehmen`,
  };
}
/** Fahrten der Vorschau speichern. Gibt den Fehler zurück, sonst "" */
export async function saveMove() {
  const vis = (t) => (mv.src === "trwl" ? (mv.keepVis ? t.is_private : true) : !mv.pub);
  const R = mv.fresh.map((t) => ({ ...t, rider: S.name, is_private: vis(t) }));
  setMove({ phase: "save", done: 0 });
  for (let i = 0; i < R.length; i += 50) {
    const { error } = await sb.from("trips").insert(R.slice(i, i + 50));
    if (error) { mv = { ...mv, phase: "preview", fresh: mv.fresh.slice(mv.done) }; await load(); tell(); return error.message; }
    setMove({ done: mv.done + Math.min(50, R.length - i) });
  }
  // Fehlt etwas davon, ist das nicht schlimm: Beim nächsten Import wird es nachgeholt
  const G = new Set(gains().map(([id]) => id)); let filled = 0, bad = "";
  for (let i = 0; i < mv.add.length; i += 10) for (const [k, x] of (await Promise.allSettled(mv.add.slice(i, i + 10).map(([id, f]) => sb.from("trips").update(f).eq("id", id)))).entries()) {
    if (x.value && !x.value.error) filled += G.has(mv.add[i + k][0]); else bad ||= x.value?.error?.message || "Kein Netz?";
  }
  if (!R.length && !filled && bad) { setMove({ phase: "preview" }); return bad; }
  await load(); await allTrips(); setMove({ phase: "done", filled }); fillRoutes().catch(() => {});
  return "";
}
/** Text am Schluss. fresh: es kamen neue Fahrten dazu */
export const doneInfo = () => ({ fresh: mv.done > 0, text: mv.done ? `${num(mv.done)} Fahrten von ${SOURCES[mv.src]} übernommen.${mv.filled ? ` Bei ${rides(mv.filled)} Angaben ergänzt.` : ""}` : `Bei ${rides(mv.filled || 0)} Angaben von ${SOURCES[mv.src]} ergänzt.` });
/** Text während des Speicherns */
export const saveText = () => (mv.fresh.length ? `Speichere … ${mv.done} / ${mv.fresh.length}` : "Speichere …");
// Nach dem Import: Paare, die sich zeitlich überschneiden. Berichtigte Fahrten verschwinden beim Zurückkommen aus der Liste.
const srcId = (t) => t.details?.trwl ?? t.details?.viaduct;
const found = () => { const ids = new Set(mv.fresh.map(srcId).filter(Boolean).map(String)); return ids.size ? clashes(mine(), (t) => ids.has(String(srcId(t)))) : []; };
/** { title, list: [{ day, rides: [{ id, line, route, time }] }] } oder null */
export function clashInfo() {
  const L = found(), ride = (t) => ({ id: t.id, line: lineNameOf(t), route: `${t.from_station} → ${t.to_station}`, time: `${hm(t.dep, depTz(t))}–${hm(t.arr, arrTz(t))}` });
  return L.length ? { title: L.length === 1 ? "2 Fahrten überschneiden sich" : `An ${num(L.length)} Stellen überschneiden sich`, list: L.map(([a, b]) => ({ day: dateDe(a.traveled_on), rides: [ride(a), ride(b)] })) } : null;
}
/** Seite geöffnet: von vorn, ausser es läuft noch etwas oder es sind noch Überschneidungen offen */
export function openMove(src = "") {
  if (src) mv.src = src;
  if (mv.phase !== "load" && mv.phase !== "save" && !(mv.phase === "done" && found().length)) mv = { ...mv, phase: "start", err: "" };
}

// ---------- Beliebige CSV-Datei ----------
/** Datei lesen → { kind: "via" | "empty" | "ok", rows, head, guess } */
export function readCsv(text) {
  const rows = parseCSV(text);
  if (rows.length && isViaduct(rows[0])) return { kind: "via", rows: [] };
  return rows.length < 2 ? { kind: "empty", rows: [] } : { kind: "ok", rows, head: rows[0], guess: guessColumns(rows[0], rows.slice(1)) };
}
/** Abfahrt und Ankunft einer Zeile (Schweizer Zeit) oder null: Es braucht beide. Ankunft vor der Abfahrt heisst: am nächsten Tag. */
export function csvTimes(d, dep, arr) {
  const a = parseTime(dep), b = parseTime(arr); if (!a || !b) return null;
  const x = a.iso || zonedIso(d, a.t); let y = b.iso || zonedIso(b.d || d, b.t); if (!x || !y) return null;
  if (y < x && !b.iso && !b.d) { const n = new Date(d + "T12:00:00Z"); n.setUTCDate(n.getUTCDate() + 1); y = zonedIso(n.toISOString().slice(0, 10), b.t); }
  return y > x && Date.parse(y) - Date.parse(x) < 48 * 36e5 ? { dep: x, arr: y } : null;
}
const withTimes = (stops, w) => stops.map((s, i) => (i === 0 ? { ...s, t: w.dep } : i === stops.length - 1 ? { ...s, t: w.arr } : s));
/** Zeilen übernehmen. Schon vorhandene Fahrten ohne Uhrzeit bekommen sie aus der Datei. M: Feld → Spalte (−1 = nicht). onStep(i, von). → { need } Zuordnung fehlt, { err } Fehler oder { n, text } */
export async function importCsv(rows, M, onStep = () => {}) {
  if (M.date < 0 || M.from < 0 || M.to < 0) return { need: "Datum, Von und Nach müssen zugeordnet sein." };
  await allTrips();
  const g = (r, k) => (M[k] < 0 ? "" : unCell(r[M[k]])), C = {}, T = [], U = []; let skip = 0, dup = 0, away = 0;
  const key = (t) => [t.traveled_on, t.from_station, t.to_station, service(t.train, "").train].join("|").toLowerCase(), have = new Map(), keep = (t) => have.set(key(t), [...(have.get(key(t)) || []), t]); mine().forEach(keep);
  // Gleicher Tag, gleiche Strecke, gleicher Zug: dieselbe Fahrt, ausser beide Abfahrten sind bekannt und verschieden
  const same = (t) => (have.get(key(t)) || []).find((h) => !h.dep || !t.dep || Math.abs(Date.parse(h.dep) - Date.parse(t.dep)) <= 6e5);
  const data = rows.slice(1);
  for (const [i, r] of data.entries()) {
    onStep(i + 1, data.length);
    const d = parseDate(g(r, "date")), a = g(r, "from"), bb = g(r, "to");
    if (!d || !a || !bb) { skip++; continue; }
    const s = [];
    for (const n of [a, bb]) {
      if (!(n in C)) { try { const L = await searchStations(n), x = L.find((y) => sameStation(n, y.name)) || L[0]; C[n] = x ? { n: x.name, c: [x.coordinate.x, x.coordinate.y] } : { n, c: null }; } catch { C[n] = { n, c: null }; } await sleep(350); }
      s.push(C[n]);
    }
    const w = csvTimes(d, g(r, "dep"), g(r, "arr"));
    const v = service(g(r, "train"), ""), m = modeOf(v.category); // «IC 5», «Bus 880»: Gattung und Nummer trennen
    // In der Zeit nicht zu schaffen: gleichnamiger Ort in einer anderen Stadt. Dann Namen aus der Datei, ohne Karte und ohne km
    const far = !!w && tooFast(s[0].c, s[1].c, w.dep, w.arr, m); if (far) { s[0] = { n: a, c: null }; s[1] = { n: bb, c: null }; }
    const t = { traveled_on: d, from_station: s[0].n, to_station: s[1].n, stops: w ? withTimes(s, w) : s, ...(w || {}), km: pathKm(s), rider: S.name, train: v.train, category: m === "rail" ? v.category : CODE[m], details: v.line ? { line: v.line } : {}, vehicle_type: g(r, "typ"), vehicle_numbers: g(r, "nrs").split(/[,\/]/).map((x) => normNr(x)).filter(Boolean), note: g(r, "note").slice(0, 300), is_private: true };
    const h = same(t) || (far && pairUp([t], mine()).pairs[0]?.[1]); // ohne Ort im Namen: Zeit und ein passender Halt genügen
    if (h) { if (h.id && !h.dep && t.dep) { U.push([h.id, { ...w, stops: withTimes(h.stops, w) }]); Object.assign(h, w); } else dup++; continue; }
    keep(t); T.push(t); if (far) away++;
  }
  // gleiche Felder in jeder Zeile: sonst füllt der Server fehlende mit leer statt mit der Vorgabe
  if (T.length) { const { error } = await sb.from("trips").insert(T.map((t) => ({ dep: null, arr: null, ...t }))); if (error) return { err: error.message }; }
  let add = 0; for (let i = 0; i < U.length; i += 10) add += (await Promise.all(U.slice(i, i + 10).map(([id, f]) => sb.from("trips").update(f).eq("id", id)))).filter((x) => !x.error).length;
  await load();
  return { n: T.length, text: `${T.length} Fahrten importiert${add ? `, bei ${add} die Uhrzeiten ergänzt` : ""}${dup ? `, ${dup} waren schon da` : ""}${skip ? `, ${skip} Zeilen übersprungen (Datum oder Bahnhof fehlt)` : ""}.${away ? ` Bei ${away} ${away === 1 ? "Fahrt" : "Fahrten"} war der Ort nicht eindeutig: ohne Karte und Kilometer.` : ""}` };
}

// ---------- Alle Fahrten zu Träwelling senden ----------
/** phase: start | check | err | preview | run | done */
export let ps = { phase: "start" };
let tellPush = () => {};
export const onPush = (f) => { tellPush = f; };
const setPs = (x) => { ps = x; tellPush(); };
export const openPush = () => { if (ps.phase !== "run" && ps.phase !== "check") ps = { phase: "start" }; };
export const resetPush = () => setPs({ phase: "start" });
export const stopPush = () => { ps.stop = true; };
/** Abgleichen: was fehlt bei Träwelling? */
export async function checkPush() {
  setPs({ phase: "check", n: 0 });
  try {
    await allTrips();
    const L = await ownStatuses((n) => { ps.n = n; tellPush(true); }), plan = planPush(mine().filter((t) => !t.wait), L.map(([s]) => s));
    // direkt bei Träwelling eingecheckt (Zeit etwas anders): verknüpfen, damit sie nicht jedes Mal wieder auftauchen
    await saveLinks(plan.links);
    setPs({ phase: "preview", plan });
    if (plan.links.length) load().catch(() => {});
  } catch { setPs({ phase: "err" }); }
}
/** Eine nach der anderen nachtragen, bis stopPush */
export async function sendPush() {
  setPs({ ...ps, phase: "run", stop: false, res: { zug: 0, eigen: 0, there: 0, fail: 0, errs: [] } });
  const cache = new Map();
  for (const t of ps.plan.send) {
    if (ps.stop) break;
    const r = await pushTrip(t, cache);
    if (r.ok) {
      ps.res[r.how]++;
      if (r.id) await note(t, t.id, { trwl: r.id, ...(r.note ? { trwlwhy: r.note } : {}) }); // neu gelesen: Inzwischen kann im Hintergrund etwas dazugekommen sein
    } else if (r.why === "there") ps.res.there++;
    else { ps.res.fail++; ps.res.errs.push({ t, ...r }); }
    tellPush(); await sleep(300);
  }
  ps.phase = "done"; tellPush(); load().catch(() => {});
}
const route = (t) => `${dateDe(t.traveled_on)} ${t.from_station} → ${t.to_station}`;
/** Texte der Vorschau. bad: Fahrten, die Träwelling nicht annimmt; title/notes nur, wenn etwas zu senden ist */
export function pushPreview() {
  const p = ps.plan, L = p.send, pub = L.filter((t) => !t.is_private).length, B = p.badTime || [], n = num(L.length);
  return { n: L.length, bad: B.length ? { title: `${num(B.length)} ${B.length === 1 ? "Fahrt kommt" : "Fahrten kommen"} vor der Abfahrt an`, list: B.map((t) => ({ id: t.id, t: route(t) })) } : null,
    ...(L.length ? { title: `${n} Fahrten fehlen bei @${trwlAccount()?.user || ""}`, sub: `${dateDe(L[0].traveled_on)} bis ${dateDe(L.at(-1).traveled_on)} · ${num(p.there)} schon dort${p.future ? ` · ${p.future} in der Zukunft (später)` : ""}${p.noTime ? ` · ${p.noTime} ohne Uhrzeit` : ""}`,
      notes: [`${pub} öffentlich, ${L.length - pub} privat, wie in Komposition.`, "Die App sucht zuerst den echten Zug. Findet sie ihn nicht, legt sie bei Träwelling eine eigene Fahrt an.", `Lass die App offen, bis es fertig ist. Das dauert etwa ${Math.max(1, Math.round(L.length * 2.5 / 60))} Minuten.`, "Löschen geht danach nur bei Träwelling von Hand."], go: `${n} Fahrten senden` }
      : { title: "Alles schon dort ✓", sub: `${num(p.there)} Fahrten sind schon bei Träwelling${p.links.length ? `, ${p.links.length} davon eben verknüpft` : ""}.` }) };
}
/** Stand beim Senden und danach */
export function pushResult() {
  const r = ps.res, all = ps.plan.send.length, done = r.zug + r.eigen + r.there + r.fail, end = ps.phase === "done";
  return { end, title: end ? (ps.stop ? "Angehalten" : "Fertig ✓") : "Sende zu Träwelling", done, all, prog: `${num(done)} / ${num(all)}`, kpis: [[num(r.zug), "Zug gefunden"], [num(r.eigen), "eigene Fahrt"], [num(r.there + r.fail), "nicht gesendet"]],
    there: r.there ? `${r.there} überschneiden sich dort mit einer anderen Fahrt und wurden übersprungen.` : "", fail: r.fail, errs: r.errs.slice(0, 30).map((x) => `${route(x.t)}: ${x.why === "nostation" ? "Halt bei Träwelling nicht gefunden" : x.msg || "Fehler"}`), again: end && !!(ps.stop || r.fail) };
}
