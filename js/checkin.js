// Einchecken: Ablauf und Daten ohne Oberfläche (Bahnhof, Abfahrtstafel, Ausstieg, Fahrzeug, Fahrt erkennen, Speichern).
// Die Website (views/checkin.js) und die native App (android/app) nutzen beide diese Datei und hängen sich mit attach() ein.
import { fixTrack } from "./lib/sbblinie.js";
import { fillRoutes } from "./maps.js";
import { sb, searchStations, halteExact, nearDevice, nearbyStations, stationboard, stopsOf, formation, tripTr, extendAbroad, realTargets, ridesNear, trTrip, harvestRoute } from "./api.js";
import { isTr, cutLine } from "./lib/transitous.js";
import { rideCandidates, sure, moving, boardings } from "./lib/detect.js";
import { ROUTE_VERSION } from "./lib/linecalc.js";
import { doubt } from "./lib/tripedit.js";
import { S, mine, insertTrip, load, emit, newId, pending, realId, tripById } from "./store.js";
import { buildDetails } from "./lib/tags.js";
import { sleep, count, uniq } from "./lib/util.js";
import { hm, duration, zurichDate, localDate, localInput, shiftInput, arrTz } from "./lib/format.js";
import { pathKm } from "./lib/geo.js";
import { typeFor, unitsOnRide, evuOf, evuTry, realNo, normNr } from "./lib/types.js";
import { shortOp } from "./lib/viaduct.js";
import { sxAtStop, sxForJourney } from "./lib/sx.js";
import { sxNow, sxLoad } from "./sx.js";
import { previewPoints } from "./lib/points.js";
import { MODES, PICK, CODE, modeOf } from "./lib/modes.js";
import { toast, confirmSheet } from "./ui.js";
import { boardRow, bigMin, nearGroup, mergeBoards } from "./lib/board.js";
import { coachLayout, sectorOrder, vonVorne, trainParts, sectorSpan } from "./lib/coaches.js";
import { stripSummary } from "./views/formation.js";
import { accInfo } from "./lib/access.js";
import { accData, accLoad } from "./access.js";
import { occAt } from "./lib/occ.js";
import { occData, occLoad } from "./occ.js";
import { isActive } from "./live.js";
import { matchLeg, legCid } from "./lib/plans.js";
import { walkTo } from "./lib/connections.js";
import { splitOf, partOfCars } from "./lib/wings.js";
import { wingsFor } from "./weiter.js";
import { umData } from "./umsteig.js";
import { legDone } from "./plans.js";
import { tracksNow, boardTracks } from "./gleis.js";
import { deleteStatus, trwlLinked, mirrorOn } from "./traewelling.js";
import { suggested } from "./tripsave.js";
import { sendTrip } from "./trwlsend.js";

/**
 * Oberfläche: on() Check-in-Seite offen? · draw() neu zeichnen · go(neu, alt) Schritt gewechselt · show() beim Öffnen ohne neue Suche
 * veh()/strip() nur Fahrzeuge bzw. Wagenreihung neu · fill(i, w) Strecke bis zum Halt füllen · form() Eingaben beim Bestätigen
 * sending(an, noch dieser Check-in) · done() Haken · leave(Adresse, Nummer der Fahrt) nach dem Speichern · home() nach «Rückgängig» · after({ live, row })
 */
const none = () => {};
const ui = { on: () => false, draw: none, go: none, show: none, veh: none, strip: none, fill: none, form: () => ({}), sending: none, done: none, leave: none, home: none, after: none };
export const attach = (h) => Object.assign(ui, h);

// Datum und Zeit aus zwei Feldern: nur Zeit = heute; nur Datum = jetzige Uhrzeit; beides leer = jetzt
export const joinWhen = (d, t, tz) => (!d && !t ? "" : `${d || localDate(Date.now(), tz)}T${t || localInput(Date.now(), tz).slice(11, 16)}`); // tz: Ortszeit des Bahnhofs

// Zustand des laufenden Check-ins (bleibt beim Hin- und Herwechseln der Tabs erhalten)
// near: Bahnhöfe in der Nähe (GPS) · err: Fehlerkarte · locating: Standort wird gesucht · auto: Tafel kam von selbst (GPS beim Öffnen)
// slow: Tafel lässt auf sich warten · more: Abfahrten weiterer Halte in der Nähe laden noch
// whenOpen: Zeitwahl aufgeklappt · late: «Fahrt nachtragen» ausgefüllt · at: Stand der Tafel · nrOpen: «Nummer fehlt oder falsch?» offen
const fresh = () => ({ mode: "all", group: [], boardSt: null, step: "start", st: null, board: [], filter: "alle", when: "", to: "", j: null, P: [], exit: null, units: [], coaches: 0, picked: new Set(), lookup: "idle", manual: false, prev: null,
  near: [], err: null, locating: false, auto: false, whenOpen: false, late: false, at: 0, nrOpen: null, ser: null, ride: null, slow: false, more: false });
export let ck = fresh();
let lookupSeq = 0; // lookupSeq: zählt über alle Check-ins, damit eine späte Fahrzeug-Antwort nie beim nächsten Zug landet
export const reset = () => { fresh20.clear(); return (ck = fresh()); };
let gpsSeq = 0, boardSeq = 0, rideSeq = 0, rideWatch = null, rideTimer = null; // spätere Antworten von GPS bzw. Tafel verwerfen, wenn inzwischen etwas anderes gewählt wurde
const GONE_MS = 15 * 6e4; // so weit zurück zeigt die Tafel «ab jetzt» eben abgefahrene Züge (eingeklappt)
const offline = () => navigator.onLine === false || S.offline;

// Nummer für die Anzeige: Liniennummer aus dem Namen (IC 61, S5); Fernzüge ohne Liniennummer (EC, RJX, NJ) bekommen die Zugnummer
export const trainNo = (j) => { const m = (j.name || "").match(/\d+/) || String(j.trainNumber || "").match(/\d+/); return m ? String(+m[0]) : ""; };
// Für die Zugformation zählt die echte Zugnummer (IC 61 fährt z. B. als Zug 861)
// Liniennummer einer Abfahrt («7» bei der S7). Die Zugnummer (z. B. «018566») ist keine Linie; Fernzüge ohne Linie zeigen die Zugnummer.
export const lineNo = (j) => (j.number && !(/^\d{3,}$/.test(j.number) && modeOf(j.category) === "rail") ? j.number : !j.number && kind(j.category) === "fern" ? trainNo(j) : "");
export const jLine = (j) => ({ category: j.category, line: lineNo(j) });
export const kind = (c) => { c = String(c).toUpperCase(); return ["IC", "ICE", "EC", "TGV", "RJ", "RJX", "NJ"].includes(c) ? "fern" : ["IR", "IRE", "RE", "PE"].includes(c) ? "regio" : c.startsWith("S") ? "s" : "andere"; };

// Zurück zur Tafel: war die Abfahrt an einem anderen Halt der Nähe-Tafel, gilt wieder der Halt der Tafel
export function go(step) { const was = ck.step; if (step === "board" && ck.boardSt) { ck.st = ck.boardSt; ck.boardSt = null; } ck.step = step; ui.go(step, was); }

// ---------- Schritt 1: Start ----------
// Frisch angekommene eigene Fahrt (bis 3 Std.): Weiterfahrt ab dort anbieten
export function transfer() {
  const last = mine().filter((t) => t.arr).sort((a, b) => +new Date(b.arr) - +new Date(a.arr))[0];
  return last && Date.now() - new Date(last.arr) < 3 * 36e5 && Date.now() - new Date(last.arr) > -36e5 ? last : null;
}
// Vorherige Fahrt für die Verknüpfung. Wurde sie gelöscht und neu eingecheckt (die gespeicherte Reise kennt noch die alte), gilt die letzte Fahrt.
const prevId = () => (!ck.prev || tripById(ck.prev) ? ck.prev && realId(ck.prev) : transfer()?.id ?? null);
/** Haltestelle neben einem Bahnhof: dort gleich die Züge anbieten */
export const walkOf = (t) => walkTo(umData(), t.to_station);
/** Häufige Bahnhöfe und Strecken */
export function startData() {
  const my = mine();
  return { recent: count(my.flatMap((t) => [t.from_station, t.to_station])).slice(0, 4).map(([n]) => n), routes: count(my.map((t) => `${t.from_station}→${t.to_station}`)).slice(0, 3).map(([r]) => r.split("→")) };
}

/** Fehler mit Grund und Ausweg: [Titel, Text, Knöpfe (gps, find, retry, hand)] */
export function errInfo(e) {
  const what = ck.mode === "all" ? " " : ck.mode === "rail" ? "" : " " + MODES[ck.mode].label;
  return {
    gps: ["Standort nicht verfügbar", e.nogeo ? "Dein Browser kann keinen Standort liefern. Such den Bahnhof von Hand."
      : e.code === 1 ? "Komposition darf deinen Standort nicht sehen. Erlaube den Standort in den Einstellungen des Browsers (Schloss neben der Adresse) oder des Handys. Oder such den Bahnhof."
        : "Dein Handy hat gerade keinen Standort gefunden. Versuch es nochmals oder such den Bahnhof.", e.nogeo ? ["find"] : e.code === 1 ? ["find", "gps"] : ["gps", "find"]],
    near: ["Kein Bahnhof in der Nähe", "Rund um deinen Standort wurde keine Haltestelle gefunden. Such den Bahnhof von Hand.", ["gps", "find"]],
    offline: ["Kein Netz", "Für Abfahrten braucht es Internet. Fahrten von Hand werden vorgemerkt und später gesendet.", ck.st ? ["retry", "hand"] : ["retry", "find"]],
    notfound: ["Bahnhof nicht gefunden", `«${e.name || ""}» gibt es im Fahrplan nicht. Prüf die Schreibweise.`, ["find"]],
    load: ["Abfahrten nicht geladen", "Der Fahrplan-Dienst antwortet gerade nicht.", ["retry", "find"]],
    none: ["Keine Abfahrten", `Ab ${ck.st?.name || "hier"} fährt ${whenText(ck.when)} ${ck.mode === "all" ? "nichts" : ck.mode === "cable" ? "keine Seilbahn" : `kein${what || " Zug"}`}. Versuch ein anderes Verkehrsmittel, eine andere Zeit oder einen anderen Bahnhof.`, ["retry", "find"]],
  }[e.k] || ["Etwas ging schief", "", ["retry", "find"]];
}

// Haltestellen, an denen man schon eingecheckt hat (Bus, Tram, Schiff): Name → Nummer und Ort, damit «Zuletzt» keine Suche braucht
const HALTE = "komp-halte", halteOf = () => { try { return JSON.parse(localStorage.getItem(HALTE)) || {}; } catch { return {}; } };
function keepHalt(st) {
  if (!/^85\d{5}$/.test(String(st?.id)) || !st.coordinate?.x) return;
  const { [st.name]: _, ...o } = halteOf();
  try { localStorage.setItem(HALTE, JSON.stringify(Object.fromEntries([...Object.entries(o).slice(-59), [st.name, [st.id, st.coordinate.x, st.coordinate.y]]]))); } catch { /* voll */ }
}
const known = async (name) => { const h = halteOf()[name]; return h ? { id: String(h[0]), name, coordinate: { type: "WGS84", x: h[1], y: h[2] }, distance: null } : halteExact(name); };
/** Hinweis unter der Tafel, solange noch etwas lädt */
export const boardNote = () => (ck.slow && ck.board === null ? "Das Netz ist langsam, es lädt noch …" : ck.more ? "Weitere Halte in der Nähe laden noch …" : "");
const slowSoon = (wait) => setTimeout(() => { if (wait() && ck.board === null && ck.step === "board") { ck.slow = true; ui.draw(); } }, 4000);

// Bahnhof wählen (Name oder Objekt). Bricht eine laufende Standortsuche ab.
export async function pick(stOrName, hint) {
  cancelGps();
  let st = stOrName;
  if (typeof st === "string") {
    const seq = gpsSeq;
    st = await known(stOrName).catch(() => null);
    if (seq !== gpsSeq) return;
    if (st) return setStation(st, { hint });
    // Sofort auf die Tafel wechseln: Bei langsamem Netz sähe man sonst sekundenlang nicht, dass gesucht wird
    st = stOrName; Object.assign(ck, { st: { id: "", name: stOrName }, board: null, near: [], group: [], boardSt: null, err: null, auto: false, slow: false, more: false }); go("board"); slowSoon(() => seq === gpsSeq);
    let down = false; try { st = (await searchStations(st))[0]; } catch { st = null; down = true; } // Dienst gestört heisst nicht «falsch geschrieben»
    if (seq !== gpsSeq) return; // inzwischen zurück oder anderer Bahnhof
    if (!st) { ck.err = { k: offline() ? "offline" : down ? "load" : "notfound", name: stOrName, hint }; ck.st = null; go("start"); return; }
  }
  return setStation(st, { hint });
}
export function setStation(st, { hint = null, auto = false } = {}) {
  cancelGps();
  ck.hint = hint || ck.to || null; ck.filter = ck.hint ? "hint" : "alle";
  if (!ck.near.some((x) => x.id === st.id)) ck.near = [];
  ck.group = []; ck.boardSt = null; ck.narrow = false; // ein einzelner Halt
  ck.st = st; ck.err = null; ck.auto = auto; go("board");
  return loadBoard();
}
const tracksOf = (B, st) => { tracksNow(B, st); return B; };
// Eben geholte Tafel (bis 20 s) im gleichen Check-in nochmals verwenden: Der Bahnhof wird schon geladen, während die Halte rundum noch gesucht werden
const fresh20 = new Map();
function boardOf(g, api, again) {
  const key = [g.id, ck.when, api].join("|"), was = fresh20.get(key);
  if (!again && was && Date.now() - was.at < 2e4) return was.p;
  const p = stationboard(g.id, ck.when || localInput(Date.now() - GONE_MS, g.tz), api, g.tz);
  if (fresh20.size > 20) fresh20.clear();
  fresh20.set(key, { p, at: Date.now() }); const drop = () => { if (fresh20.get(key)?.p === p) fresh20.delete(key); };
  p.then((b) => { if (!b?.length) drop(); }, drop); return p;
}
// Tafel laden; keep: die gezeigte Tafel bleibt stehen, bis die neue da ist; silent: alle 30 s im Hintergrund, ohne Ladeanzeige und ohne Fehler (alte Tafel bleibt)
export async function loadBoard(silent = false, keep = false) {
  const st = ck.st; if (!st?.id) return; // Bahnhof wird noch gesucht
  const seq = ++boardSeq, now = () => seq === boardSeq && (ck.boardSt || ck.st) === st; // sonst: inzwischen anderer Bahnhof, Zeit oder Verkehrsmittel
  if (!silent) { if (ck.board) ck.slow = false; ck.more = false; if (!keep) ck.board = null; ck.err = null; ui.draw(); slowSoon(now); }
  // «ab jetzt»: auch die letzten 15 Min. holen, damit man im schon fahrenden Zug noch einchecken kann (eingeklappt angezeigt)
  // immer alle Verkehrsmittel (die Knöpfe filtern nur); in der Nähe: alle Halte bis 300 m zusammen
  const G = ck.group.length > 1 && ck.group[0].id === st.id ? ck.group : [st];
  const api = ck.mode !== "all" && ck.narrow ? MODES[ck.mode].api : "all"; // narrow: «Alle» zeigte zu wenige dieser Art, darum nur diese laden
  const got = G.map(() => undefined), all = Promise.all(G.map((g, i) => boardOf(g, api, silent).then((b) => { got[i] = b; }, () => { got[i] = null; })));
  const build = () => (got.some(Boolean) ? (G.length > 1 ? mergeBoards(G.map((g, i) => ({ st: g, board: got[i] || [] }))) : got[0]) : null);
  if (!silent && G.length > 1) { // ein Halt lässt auf sich warten: die anderen 1,2 s nach dem ersten schon zeigen
    let t0 = 0, done = false; all.then(() => { done = true; });
    while (!done && !(t0 && Date.now() - t0 >= 1200)) { if (!t0 && got.some((b) => b?.length)) t0 = Date.now(); await Promise.race([all, sleep(100)]); }
    if (!done && now()) { ck.board = tracksOf(build(), st); ck.at = Date.now(); ck.slow = false; ck.more = true; if (ck.step === "board") ui.draw(); }
  }
  await all;
  if (!now()) return;
  const B = build(); ck.more = false; ck.slow = false;
  if (!B) { if ((silent || keep) && ck.board) { if (keep && ck.step === "board") ui.draw(); return; } ck.board = []; ck.err = { k: offline() ? "offline" : "load" }; }
  else {
    const old = ck.board || [];
    if (silent) B.forEach((j) => { const o = old.find((o) => o.toCH && o.name === j.name && o.stop?.departure === j.stop?.departure); if (o) { j.toCH = o.toCH; j.to = o.to; } }); // echtes Ziel nicht jedes Mal neu suchen
    ck.board = tracksOf(B, st); ck.err = null; ck.at = Date.now();
  }
  if (ck.filter === "hint" && !ck.board.some(hintMatch)) ck.filter = "alle"; // kein Zug hält im Ziel: alles zeigen
  if (ck.step === "board") ui.draw();
  if (B && !silent && B.length) fixTargets(B);
  if (B?.length) boardTracks(B, st).then((neu) => { if (neu && ck.board === B && ck.step === "board") ui.draw(); }).catch(() => {}); // Deutschland: Gleise der Deutschen Bahn
}
// Schweizer Tafel: Züge ins Ausland zeigen oft nur den Grenzbahnhof als Ziel. Echtes Ziel aus Transitous nachtragen.
async function fixTargets(B) {
  const Z = B.filter((j) => modeOf(j.category) === "rail" && !isTr((j.at || ck.st)?.id || "")); // nur Züge an Schweizer Halten
  if (!Z.length) return;
  let T = [];
  try { T = await realTargets(Z, Z[0].at || ck.st); } catch { return; }
  if (ck.board !== B) return; // inzwischen andere Tafel
  let n = 0;
  T.forEach((t, i) => { if (t && Z[i]) { Z[i].toCH = Z[i].toCH || Z[i].to; Z[i].to = t; n++; } });
  if (n && ck.step === "board") ui.draw();
}

// «ab jetzt», heute «ab 14:30», sonst «ab 01.12.2026 08:15»
export const whenText = (w) => !w ? "ab jetzt" : w.slice(0, 10) === localDate(Date.now(), ck.st?.tz) ? `ab ${w.slice(11, 16)}` : `ab ${w.slice(8, 10)}.${w.slice(5, 7)}.${w.slice(0, 4)} ${w.slice(11, 16)}`;

// ---------- Schritt 2: Abfahrtstafel ----------
export function boardData() {
  const B = ck.board || [], now = Date.now(), T = !ck.prev && transfer();
  const modeK = (j) => (modeOf(j.category) === "metro" ? "tram" : modeOf(j.category)), BM = B.filter((j) => ck.mode === "all" || modeK(j) === ck.mode);
  const L0 = BM.filter((j) => ck.filter === "alle" || (ck.filter === "hint" ? hintMatch(j) : kind(j.category) === ck.filter));
  const isGone = (j) => !ck.when && boardRow(j).dep < now - 6e4, gone = L0.filter(isGone), L = L0.filter((j) => !isGone(j));
  const openGone = ck.showGone || !L.length; // fährt nichts mehr (z.B. nachts): abgefahrene gleich zeigen
  const kinds = uniq(BM.map((j) => kind(j.category))), modes = PICK.filter((k) => k === ck.mode || B.some((j) => modeK(j) === k));
  const multi = ck.group.length > 1 && ck.group[0].id === ck.st?.id;
  const nearOn = ck.near.length > 1 && ck.near.some((x) => x.id === ck.st?.id);
  const filters = (kinds.length > 1 && ck.mode === "rail") || (ck.hint && BM.some(hintMatch)) ? [["alle", "Alle"], ["hint", "Hält in " + hintName()], ["fern", "Fernverkehr"], ["regio", "Regio"], ["s", "S-Bahn"], ["andere", "Andere"]].filter(([k]) => k === "alle" || (k === "hint" ? ck.hint && B.some(hintMatch) : kinds.includes(k))) : [];
  return { B, now, T, gone, L, openGone, modes, multi, nearOn, filters, nearAll: nearGroup(ck.near).length > 1 };
}
const M_KURZ = 4; // so viele Abfahrten pro Haltestelle, wenn mehrere zusammen gezeigt werden
/** Tafel nach Haltestelle: groups = [{ n, d (Meter), rows, all (Knopf zur ganzen Tafel), i (Nummer in ck.near) }], other = weitere Haltestellen in der Nähe, back = «Alle in der Nähe» anbieten */
export function boardGroups({ L, multi, nearOn, nearAll }) {
  const at = (st) => ck.near.findIndex((x) => x.id === st.id), dist = (st) => { const d = st.distance ?? ck.near[at(st)]?.distance; return d ? Math.round(d) : 0; };
  if (!multi) return { groups: ck.st && L.length ? [{ n: ck.st.name, d: dist(ck.st), rows: L, all: "", i: -1 }] : [], other: nearOn && !nearAll ? ck.near.map((x, i) => ({ n: x.name, d: dist(x), i })).filter((x) => ck.near[x.i].id !== ck.st.id) : [], back: nearOn && nearAll };
  const groups = ck.group.map((g) => { const R = L.filter((j) => (j.at || ck.group[0]).id === g.id), M = uniq(R.map((j) => modeOf(j.category))); return { id: g.id, n: g.name, d: dist(g), i: at(g), rows: R.slice(0, R.length === M_KURZ + 1 ? R.length : M_KURZ), all: M.length > 1 ? "Alle Abfahrten" : M[0] === "rail" ? "Alle Züge" : M[0] === "bus" ? "Alle Busse" : M[0] === "tram" ? "Alle Trams" : "Alle Abfahrten" }; }).filter((g) => g.rows.length);
  return { groups, other: ck.near.map((x, i) => ({ n: x.name, d: dist(x), i })).filter((x) => !groups.some((g) => g.i === x.i)), back: false };
}
/** Links gross: Minuten bis zur Abfahrt; bei gewählter Zeit, Ausfall und ab 1 Std. die Uhrzeit. → { a, b, clock: Uhrzeit steht schon gross da } */
export function rowTime(j, r, now = Date.now()) {
  const m = ck.when || r.cancelled ? null : bigMin(r.dep, now);
  return m ? { a: m[0], b: m[1], clock: false } : { a: hm(j.stop.departure, ck.st.tz), b: "", clock: true };
}
// Stammstrecken (ab hier mindestens 2-mal gefahren) und die Rückfahrt von heute (frühestens 1 Std. nach der Ankunft): nächster Zug, mit einem Tipp eingecheckt
export function quickTrips() {
  if (ck.when || ck.prev || ck.plan || !ck.board?.length) return [];
  const now = Date.now(), out = [], my = mine(), day = localDate(now), home = my.filter((t) => t.traveled_on === day && t.arr && Date.parse(t.arr) < now - 36e5);
  const usual = (n) => (usualOf[n] ||= count(my.filter((t) => t.from_station === n).map((t) => t.to_station)).filter(([, k]) => k >= 2).slice(0, 3).map(([to]) => to).concat(home.filter((t) => t.to_station === n).map((t) => t.from_station))), usualOf = {};
  for (const j of ck.board) {
    const r = boardRow(j); if (r.cancelled || r.dep < now - 6e4 || r.dep > now + 60 * 6e4) continue;
    for (const to of usual((j.at || ck.st).name)) if (!out.some((q) => q.to === to) && (j.passList || []).slice(1).some((p) => p.station?.name === to)) { out.push({ j, to, r }); break; }
    if (out.length === 2) break;
  }
  return out;
}
export async function quick(j, to) {
  chooseJourney(j);
  const i = ck.P.findIndex((p, k) => k > 0 && p.n === to);
  if (i > 0) await fastExit(i); // «Einchecken» steht hier schon auf dem Knopf, mit Zug, Zeit und Gleis daneben
}
// Gleich einchecken: Der Halt zeigt, dass gesendet wird (goAt), «Bestätigen» kommt gar nicht erst. Die Fahrzeugnummer sucht danach die Live-Seite (nummer.js);
// nur beim Flügelzug kennt sie bloss der Check-in, dort kurz warten.
async function fastExit(i, w = -1) {
  const my = ck; if (my.going || my.sending) return;
  my.going = true; my.goAt = { i, w }; setExit(i, w); ui.fill(i, w);
  try {
    for (let k = 0; k < 25 && my.wing && my.lookup === "busy"; k++) await sleep(100);
    if (ck === my && ck.step === "exit" && ui.on()) await send(true);
  } finally { my.going = false; my.goAt = null; if (ck === my && ck.step === "exit") ui.draw(); }
}
// Angaben beim schnellen Einchecken: schon Ausgefülltes, sonst das Gleiche wie vorausgefüllt auf «Bestätigen»
function quickForm() {
  const v = (k) => ck.f?.["d-" + k], s = S.passesOk && !v("ticket") ? suggested(rideNow())[0] : null, p = s?.auto ? s.p : null;
  return { note: v("note"), wagon: v("wagon"), class: v("class") || p?.class || "", ticket: v("ticket") || p?.name || "", price: v("price"), checked: !!v("checked"), priv: !!v("priv"), trwl: trwlLinked() && (v("trwl") ?? mirrorOn()), nr: [...ck.picked].join(", ") };
}
// «Schnell einchecken» (Einstellungen, ohne Wahl an): Nach dem Ausstieg kommt nur eine kurze Rückfrage statt der Seite «Bestätigen».
// Nicht beim Nachtragen und nicht für eine gespeicherte Reise
const QUICK = "komp-quick";
export const quickOn = () => { try { return localStorage.getItem(QUICK) !== "0"; } catch { return true; } };
export const setQuick = (on) => { try { localStorage.setItem(QUICK, on ? "1" : "0"); } catch { /* privat */ } };
export const quickCan = () => quickOn() && !ck.when && !ck.plan && !ck.manual;
// Kurze Rückfrage nach dem Ausstieg: ui.sure() antwortet "go" (einchecken), "fill" (zuerst Angaben ausfüllen) oder "" (anderer Halt)
async function askExit(i, w) {
  const my = ck, j = my.j; if (my.going || my.sending || my.asking) return;
  const was = { wing: my.wing, P: my.P, exit: my.exit, exitI: my.exitI }; my.asking = true; setExit(i, w);
  let a = ""; try { a = await ui.sure(sureData()); } finally { my.asking = false; }
  if (ck !== my || my.j !== j || my.step !== "exit" || !ui.on()) return; // inzwischen zurück oder weg
  if (a === "go") return fastExit(i, w);
  if (a === "fill") return chooseExit(i, false, w);
  Object.assign(my, was); rideUnits();
}
function sureData() {
  const { j, x, dep, arr, min } = confirmData(), r = boardRow(j);
  return { j, title: isOut() ? "Zug fällt aus. Trotzdem einchecken?" : "Hier einchecken?", towards: ck.wing?.to || j.to || "", min: arr ? duration(min) : "", from: ck.st.name, dep: hm(dep, ck.st.tz), to: x.n, arr: arr ? hm(arr, x.z) : "", track: r.plat ? `Gleis ${r.plat}` : "", late: r.delay > 0 ? `+${r.delay} Min.` : "" };
}
export const toggleFz = () => { ck.fzOpen = !ck.fzOpen; ui.draw(); };
/** Halt auf der Seite «Ausstieg» angetippt */
export const tapExit = (i, w = -1) => (quickCan() ? askExit(i, w) : chooseExit(i, false, w));
/** Störungen an diesem Bahnhof (ungeplant, opentransportdata.swiss); Lifte nur als Zahl. null = keine */
export function sxHere() {
  if (!ck.st || ck.when) return null;
  const all = sxAtStop(sxNow(), { n: ck.st.name, ref: ck.st.id }, { lift: true }), L = all.filter((x) => !x.lift);
  return all.length ? { L: L.slice(0, 2), lifts: all.length - L.length } : null;
}
/** Zeile der Tafel: r aus boardRow, sx = Störung, other = Name des Halts, wenn es nicht der nächste ist */
export function rowData(j) {
  const r = boardRow(j);
  return { r, sx: !r.cancelled && sxForJourney(sxNow(Date.parse(j.stop?.departure) || Date.now()), j.ojp?.j)[0], other: j.at && ck.group.length > 1 && j.at.id !== ck.group[0].id ? j.at.name : "" };
}
export const old7 = () => ck.when && Date.now() - new Date(ck.when) > 7 * 864e5;
const sameName = (a, b) => !!a && !!b && String(a).toLowerCase().includes(String(b).toLowerCase());
export const hintName = () => { for (const j of ck.board || []) { const p = (j.passList || []).slice(1).find((p) => sameName(p.station?.name, ck.hint)); if (p) return p.station.name; } return ck.hint; };
export const hintMatch = (j) => !!ck.hint && (j.passList || []).slice(1).some((p) => sameName(p.station?.name, ck.hint));

// ---------- Schritt 3: Ausstieg ----------
export function chooseJourney(j) {
  if (j.at && ck.st && j.at.id !== ck.st.id) { ck.boardSt = ck.st; ck.st = j.at; } // Abfahrt an einem anderen Halt der Nähe-Tafel
  ck.j = j; ck.P = baseP(j); ck.wing = null; ck.wingP = null; ck.trLoading = false; ck.exit = null; ck.units = []; ck.coaches = 0; ck.found = null; ck.raw = null; ck.picked = new Set(); ck.lookup = "idle"; ck.exitQ = ""; ck.wpos = 0; ck.ser = null; ck.nrOpen = null;
  startLookup(j); if (ck.f) for (const k of ["d-wagon", "d-class", "d-ticket"]) delete ck.f[k]; // gilt nur für den alten Zug
  if (j.tr && !j.tr.done) loadTrip(j); // Ausland: Halte und Laufweg erst jetzt laden
  else if (!j.tr && !j.wings && !j.ext && modeOf(j.category) === "rail" && splitOf(j)) ck.wingP = loadWings(j, splitOf(j)); // Halteliste hört vor dem Ziel auf oder Flügelzug: Rest dazuholen
  else if (!j.tr && !j.wings && !j.ext && modeOf(j.category) === "rail" && !/^S/i.test(j.category || "")) extendTrip(j); // Zug ab der Schweiz: Halte im Ausland ergänzen
  go("exit");
}
// Mit Zugteilen: nur die gemeinsamen Halte bis zum Trennbahnhof
const baseP = (j) => { const P = stopsOf(j, ck.st); return j.wings ? P.slice(0, j.split.i + 1) : P; };
async function loadWings(j, split) {
  ck.trLoading = true;
  let W = await wingsFor(j, split);
  if (split.open && W.length < 2 && !/^S/i.test(j.category || "")) { // vielleicht fährt er ins Ausland: die längere Liste zählt
    const x = await extendAbroad(j, ck.st).catch(() => null);
    if (x && x.passList.length > (W[0]?.passList.length || 0)) { W = []; j.ext = j.extended = true; j.passList = x.passList; j.trLine = x.line; j.trTrip = x.trip; j.to = x.passList.at(-1).station.name; }
  }
  if (split.open && !W.length && !j.extended) { j.ext = true; j.short = split.n; } // Rest unbekannt: sagen statt verschweigen
  if (W.length) { j.split = split; j.wings = W; }
  if (W.length > 1) loadParts(j);
  if (ck.j !== j) return;
  ck.trLoading = false;
  if (!W.length && !j.ext && !/^S/i.test(j.category || "")) return extendTrip(j);
  if (ck.step === "exit" && !ck.going) { ck.P = baseP(j); ui.draw(); }
}
// Reihung der Züge ab dem Trennbahnhof: daran sieht man, welches Fahrzeug wohin fährt
async function loadParts(j) {
  await Promise.all(j.wings.map(async (w) => {
    const no = realNo(w.j), evu = evuOf(w.j.operator) || evuOf(j.operator); if (!no || !evu) return;
    try { w.cars = coachLayout((await formation({ evu, date: zurichDate(w.j.stop.departure), train: no })).raw, { n: j.split.n, id: j.split.id }); } catch { /* Ziel oder Sektoren reichen vielleicht */ }
  }));
  if (ck.j !== j || !ui.on()) return;
  if (ck.step === "exit" && !ck.going) ui.draw(); else if (ck.step === "confirm") { rideUnits(); ui.veh(); }
}
export const layoutHere = () => (ck.raw ? sectorOrder(coachLayout(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id })) : []);
// Zugteil je Wagen (Position → Nummer des Zugteils), leer wenn es keine Teile gibt oder nichts gemeldet ist
export const partMap = (L = layoutHere()) => { const j = ck.j; return j?.wings?.length > 1 && L.length ? partOfCars(L, coachLayout(ck.raw, { n: j.split.n, id: j.split.id }), j.wings, j.split) : new Map(); };
// Wo steht der Zugteil w am Einstieg? «Sektor A–B · 515 003»
export function partInfo(w, L, M) {
  const C = L.filter((c) => M.get(c.pos) === w), span = sectorSpan(C);
  return [span && `Sektor ${span}`, uniq(C.map((c) => c.unit).filter(Boolean)).join(", ")].filter(Boolean).join(" · ");
}
async function extendTrip(j) {
  j.ext = true;
  ck.trLoading = true;
  try { const x = await extendAbroad(j, ck.st); if (x) { j.passList = x.passList; j.trLine = x.line; j.trTrip = x.trip; j.to = x.passList.at(-1).station.name; j.extended = true; } } catch { /* Schweizer Halte reichen */ }
  ck.trLoading = false;
  if (ck.j === j) { ck.P = stopsOf(j, ck.st); if (ck.step === "exit") ui.draw(); }
}
async function loadTrip(j) {
  ck.trLoading = true;
  try { const t = await tripTr(j); if (t?.passList?.length > 1) { j.passList = t.passList; j.tr.line = t.line; j.tr.done = true; } }
  catch { toast("Halte konnten nicht geladen werden."); }
  ck.trLoading = false;
  if (ck.j === j) { ck.P = stopsOf(j, ck.st); if (ck.step === "exit") ui.draw(); }
}
export const isOut = () => !!ck.j && !ck.manual && boardRow(ck.j).cancelled;
export function exitData() {
  const j = ck.j, W = j.wings || []; if (W.length) ck.P = baseP(j);
  const usual = count(mine().filter((t) => t.from_station === ck.st.name).map((t) => t.to_station)).map(([n]) => n);
  const q = (ck.exitQ || "").toLowerCase();
  const pick = (P, w) => P.map((p, i) => ({ ...p, i, w })).filter((p) => p.i && p.n && (!q || p.n.toLowerCase().includes(q)));
  const stops = pick(ck.P), LH = W.length > 1 ? layoutHere() : [], PM = partMap(LH), parts = W.map((x, w) => ({ to: x.to, at: partInfo(w, LH, PM), stops: pick(stopsOf(x, ck.st), w).filter((p) => p.i > j.split.i) }));
  const fav = [...stops, ...parts.flatMap((x) => x.stops)].filter((p) => usual.includes(p.n) || sameName(p.n, ck.hint)).sort((a, b) => (sameName(a.n, ck.hint) ? -1 : sameName(b.n, ck.hint) ? 1 : 0) || usual.indexOf(a.n) - usual.indexOf(b.n)).filter((p, k, A) => A.findIndex((o) => o.n === p.n) === k).slice(0, 2);
  return { j, W, q, stops, parts, fav, many: stops.length + parts.reduce((n, x) => n + x.stops.length, 0) > 12 || !!q };
}
export async function chooseExit(i, fast = false, w = -1) { // fast: ohne Animation der Strecke; w: Zugteil (Flügelzug)
  const j = ck.j; if (ck.going) return; ck.going = true;
  try { if (!fast) await ui.fill(i, w); } finally { ck.going = false; }
  if (ck.j !== j || ck.step !== "exit" || !ui.on()) return; // inzwischen zurück oder weg
  setExit(i, w); go("confirm");
}
function setExit(i, w) { const j = ck.j; ck.wing = j.wings?.[w] || null; ck.P = ck.wing ? stopsOf(ck.wing, ck.st) : baseP(j); ck.exit = ck.P[i]; ck.exitI = i; rideUnits(); }
// Nur Fahrzeuge, die zwischen Ein- und Ausstieg im Zug sind
function rideUnits() {
  if (!ck.found) return;
  const r = unitsOnRide(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id }, ck.exit && { n: ck.exit.n }, ck.evu) || ck.found;
  if (ck.wing) { // Flügelzug: nur die Fahrzeuge des eigenen Zugteils
    const L = layoutHere(), M = partMap(L), me = ck.j.wings.indexOf(ck.wing), U = r.units.filter((n) => L.some((c) => c.unit === n && M.get(c.pos) === me));
    if (U.length) r.units = U;
  }
  const keep = [...ck.picked].filter((n) => r.units.includes(n));
  ck.units = r.units; ck.coaches = r.coaches;
  ck.picked = new Set(r.units.length === 1 ? r.units : keep);
}

/** Wagenreihung am Einstieg (sobald die Fahrzeugsuche Daten hat): Kurzinfo pro Sektor, Leiste, Zugteile. null = keine */
export function fzData() {
  if (!ck.raw) return null;
  const L = sectorOrder(coachLayout(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id }));
  if (L.length < 2 || !L.some((c) => c.sector)) return "";
  const M = partMap(L), W = ck.j.wings || [], sum = [...stripSummary(L), ...(ck.stand ? [`Stand ${hm(ck.stand)}`] : [])], parts = M.size ? W.map((w, i) => ({ to: w.to, span: sectorSpan(L.filter((c) => M.get(c.pos) === i)) })).filter((g) => g.span) : trainParts(L), track = L.find((c) => c.track)?.track;
  const acc = accInfo(accData(), { n: ck.st?.name, c: ck.P[0]?.c }, track || ck.j.stop?.prognosis?.platform || ck.j.stop?.platform), k = occOf(ck.j);
  return { L, M, W, sum, parts, track, acc, occ: k && occAt(occData(...k), ck.st?.name, "", L.some((c) => c.cls === "1" || c.cls === "1/2")) };
}

const occOf = (j) => (realNo(j) ? [j.ojp?.d || zurichDate(j.stop.departure), realNo(j)] : null);

// ---------- Fahrzeugsuche (läuft schon ab Zugwahl) ----------
async function startLookup(j) {
  const no = realNo(j), date = zurichDate(j.stop.departure), seq = ++lookupSeq, my = ck;
  const known = evuOf(j.operator); ck.evu = known || "SBBP";
  if (j.tr) { ck.lookup = "abroad"; return; } // Formationsdaten gibt es offen nur für die Schweiz
  if (!no || modeOf(j.category) !== "rail") { ck.lookup = "none"; return; } // Fahrzeugdaten gibt es nur für Züge
  // Bekannter Betreiber ohne Formationsdaten (z. B. BOB, RBS): gar nicht fragen
  if (!evuTry(j.operator).length) { ck.lookup = "none"; return; }
  ck.lookup = "busy";
  for (const p of [accLoad(), occLoad(...occOf(j))]) p.then((ch) => ch && seq === lookupSeq && ck.step === "exit" && ck.raw && ui.strip()); // Zugänge und Auslastung am Einstieg
  try {
    // Betreiber unbekannt (OJP liefert ihn oft nicht): nacheinander die grossen Normalspur-EVU probieren
    let r = null, err = null;
    for (const evu of evuTry(j.operator)) {
      try { r = await formation({ evu, date, train: no }); err = null; } catch (e) { err = e; r = null; }
      if (seq !== lookupSeq || ck !== my) return; // auch: schon eingecheckt
      if (r && (r.units.length || r.coaches)) { ck.evu = evu; break; }
    }
    if (!r && err) throw err;
    ck.raw = r.raw; ck.stand = r.at || 0; ck.found = { units: r.units, coaches: r.coaches }; ck.units = r.units; ck.coaches = r.coaches;
    rideUnits(); ck.lookup = ck.units.length || ck.coaches ? "ok" : "none";
  } catch (e) { if (ck !== my) return; if (seq === lookupSeq) ck.lookup = /HTTP 502/.test(e?.message) ? "none" : "fail"; } // 502: Dienst hat für diesen Zug keine Formation
  if (ck.step === "confirm") ui.veh();
  if (ck.step === "exit") ui.strip();
}

// ---------- Schritt 4: Bestätigen ----------
export function confirmData() {
  const j = ck.j, x = ck.exit, dep = j.stop.departure, arr = x.t, km = ((j.tr?.line || j.trLine) && cutLine(j.tr?.line || j.trLine, ck.P.slice(0, ck.exitI + 1))?.km) || pathKm(ck.P.slice(0, ck.exitI + 1));
  const pts = previewPoints({ category: j.category, km, dep, arr });
  const min = arr && dep ? Math.round((new Date(arr) - new Date(dep)) / 6e4) : 0;
  return { j, x, dep, arr, km, pts, min };
}
/** Wagen in der Reihung angetippt: Wagen (Nummer), Klasse und Fahrzeug für die Sammlung. null = gibt es nicht */
export function pickCar(pos) {
  const c = coachLayout(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id }).find((x) => x.pos === pos); if (!c) return null;
  ck.wpos = pos; if (c.unit && ck.units.includes(c.unit)) ck.picked = new Set([c.unit]);
  return { wagon: c.nr || "", class: c.cls === "1" || c.cls === "2" ? `${c.cls}. Klasse` : null };
}
export const rideNow = () => ({ id: 0, dep: ck.j.stop.departure, traveled_on: localDate(ck.j.stop.departure, ck.st.tz), stops: ck.P.slice(0, ck.exitI + 1), details: {} });

// sent: laufender Check-in bei Träwelling (Nummer oder null). Der wird mit zurückgenommen.
async function undo(id, sent) {
  const { error } = await sb.from("trips").delete().eq("id", id); if (error) return toast(error.message);
  await load().catch(() => {}); ui.home();
  let tid = null;
  try { tid = await sent; if (tid) await deleteStatus(tid); } catch { return toast("Check-in gelöscht. Bei Träwelling hat es nicht geklappt, bitte dort selber löschen."); }
  toast(tid ? "Check-in gelöscht, auch bei Träwelling" : "Check-in gelöscht");
}
export async function send(fast = false) { // fast: mit einem Tipp ab der Tafel, darum mit «Rückgängig»
  const form = fast ? quickForm : ui.form, toTrwl = !ck.manual && !!form().trwl;
  const my = ck; // my: dieser Check-in, auch wenn man inzwischen woanders ist
  if (my.sending) return;
  const again = !my.manual && !my.cid && [...mine(), ...pending().map((q) => q.row || {})].some((t) => t.dep && Date.parse(t.dep) === Date.parse(my.j.stop.departure) && t.train === trainNo(my.j) && t.from_station === my.st.name);
  if (again && !(await confirmSheet("Schon eingecheckt", "Diese Fahrt hast du schon erfasst.", "Nochmals einchecken"))) return;
  if (isOut() && !fast && !(await confirmSheet("Zug fällt aus", "Laut Fahrplan fährt dieser Zug heute nicht. Trotzdem einchecken?", "Trotzdem einchecken"))) return;
  my.sending = true; my.cid ||= !again && my.plan?.j && my.plan.j === my.j ? legCid(my.plan.id, my.plan.i) : newId(); // Zug der Reise: gleiche Kennung wie beim automatischen Check-in
  ui.sending(true, true);
  const f0 = form(), g = (k) => String(f0[k] ?? "").trim(), here = () => ck === my && ui.on(); // noch auf der Check-in-Seite?
  try {
    let row;
    const common = { client_id: my.cid, rider: S.name, note: g("note"), delay_min: ck.manual ? 0 : Math.max(0, +ck.exit?.d || +ck.j?.stop.delay || 0), is_private: !!f0.priv,
      details: buildDetails({ wagon: g("wagon"), class: g("class"), ticket: g("ticket"), checked: !!f0.checked }) };
    const nrs = g("nr").split(",").map((x) => normNr(x, g("op") || ck.j?.operator)).filter(Boolean);
    if (ck.manual) {
      const f = g("from"), t = g("to"), d = g("date"); if (!f || !t || !d) return toast("Von, Nach und Datum ausfüllen.");
      let s = [{ n: f, c: null }, { n: t, c: null }];
      try { s = await Promise.all([f, t].map(async (n) => { const x = (await searchStations(n))[0]; return x ? { n: x.name, c: [x.coordinate.x, x.coordinate.y] } : { n, c: null }; })); } catch { /* ohne Koordinaten */ }
      row = { ...common, from_station: s[0].n, to_station: s[1].n, stops: s, km: pathKm(s), traveled_on: d, train: g("zug"), vehicle_numbers: nrs, vehicle_type: typeFor(nrs, g("op")), operator: g("op"), category: CODE[g("mode")] ?? "" };
    } else {
      const j = ck.j, stops = ck.P.slice(0, ck.exitI + 1).filter((p) => p.n || p.c).map((p, i, A) => ({ n: p.n, c: p.c, t: p.t || null, ...(p.ab && i < A.length - 1 ? { ab: p.ab } : {}), ...(p.z ? { z: p.z } : {}) }));
      row = { ...common, from_station: ck.st.name, to_station: ck.exit.n, stops, km: pathKm(stops), dep: j.stop.departure, arr: ck.exit.t || null, operator: shortOp(j.operator), category: j.category || "",
        previous_id: prevId(), traveled_on: localDate(j.stop.departure, ck.st.tz), train: trainNo(j), vehicle_numbers: nrs, vehicle_type: typeFor(nrs, j.operator) };
      if (lineNo(j) && lineNo(j) !== row.train) row.details = { ...row.details, line: lineNo(j) }; // Linie («S7»), wenn die Zugnummer sie nicht enthält
      if (j.ojp?.j && j.ojp?.d) row.details = { ...row.details, ojp: { j: j.ojp.j, d: j.ojp.d } }; // für den genauen Streckenverlauf
      const o2 = ck.wing?.j.ojp; if (o2?.j && o2.d && o2.j !== j.ojp?.j) row.details = { ...row.details, ojp2: { j: o2.j, d: o2.d, n: j.split.n } }; // Zug ab dem Trennbahnhof n (Live-Daten)
      if (ck.lookup === "ok" && realNo(j)) row.details = { ...row.details, fz: { evu: ck.evu, no: realNo(j), date: zurichDate(j.stop.departure) } }; // Wagenreihung später (Live-Seite)
      if (ck.wpos) row.details = { ...row.details, wpos: ck.wpos, ...(vonVorne(layoutHere(), ck.wpos) ? { wv: vonVorne(layoutHere(), ck.wpos) } : {}) }; // gewählter Wagen (Position), auch ohne Wagennummer
      if (j.tr) { // Ausland (Transitous): Laufweg der Quelle übernehmen, wenn er echt ist; sonst rechnet die App die Linie wie gewohnt
        row.details = { ...row.details, tr: { trip: j.tr.trip } };
        const c = cutLine(j.tr.line, stops);
        if (c) { row.route = fixTrack(c.line, row); row.km = c.km; row.details.rv = ROUTE_VERSION; row.details.rs = "tr"; }
      } else if (j.extended && j.trLine) { // Zug ins Ausland: vorläufig der Laufweg aus Transitous; die App ersetzt den Schweizer Teil danach durch den SBB-Verlauf
        const c = cutLine(j.trLine, stops);
        if (c) { row.route = fixTrack(c.line, row); row.km = c.km; row.details = { ...row.details, rs: "trx" }; }
      }
      if (j.extended && j.trTrip) { // für die Live-Verspätung im Ausland
        row.details = { ...row.details, tr: { ...row.details?.tr, trip: j.trTrip } };
      }
    }
    const q = doubt(row, again ? [] : [...mine(), ...pending().map((x) => x.row || {})]);
    if (q && !(await confirmSheet(...q, "Trotzdem speichern", "Zurück"))) return;
    if (!my.manual) keepHalt(my.st);
    const r = await insertTrip(row, g("price"), toTrwl), plan = ck.plan;
    let sent = null; const back = fast ? { label: "Rückgängig", fn: () => undo(r.id, sent) } : undefined;
    if (plan) legDone(plan.id, plan.i, r.id, row.client_id); // gespeicherte Reise: Abschnitt ist eingecheckt, auch wenn der Check-in erst vorgemerkt ist
    if (row.route && row.details?.rs === "tr" && r.id) harvestRoute(r.id);
    // Fahrt läuft gerade oder beginnt in der nächsten Stunde: gleich auf die Live-Seite; Nachgetragenes auf die Fahrt-Seite
    const dep = Date.parse(row.dep), live = !ck.manual && !!row.arr && (isActive({ ...row, id: r.id }) || (dep > Date.now() && dep - Date.now() <= 60 * 6e4));
    const running = (id) => live && mine().find((t) => t.id !== id && isActive(t)); // noch in der vorherigen Fahrt: deren Live-Seite (die neue wird erst nach der Ankunft live)
    if (r.queued) { // ohne Netz: Die Fahrt ist schon da, gesendet wird sie später
      const h = here(), run = running(r.tmp); if (ck === my) reset(); emit(); toast(`${r.slow ? "Das Netz ist zu langsam" : "Kein Netz"}: Check-in ist vorgemerkt und wird später gesendet.`);
      if (h) ui.leave(live ? "#/live/" + (run ? run.id : r.tmp) : "#/"); return;
    }
    if (!r.priceError) try { navigator.vibrate?.([30, 40, 30]); } catch { /* nicht erlaubt */ }
    let h = here(); if (h) { await ui.done(); h = here(); } // erst der Haken, dann neu zeichnen
    if (r.priceError) toast("Fahrt gespeichert, Preis nicht: " + r.priceError);
    else { toast(r.points ? `Eingecheckt · ${r.points} ${r.points === 1 ? "Punkt" : "Punkte"}` : "Gespeichert", back); }
    if (toTrwl && r.id) sent = toTraewelling(row, r.id, back); // erst nach der Meldung oben, sonst überschreibt sie jene von Träwelling; läuft im Hintergrund, meldet sich mit einer kurzen Nachricht
    if (ck === my) reset();
    // Die Fahrt ist gespeichert und schon in der Liste; das Neuladen darf scheitern. Danach die Strecke rechnen, damit alle sie gleich sehen
    load().catch(() => {}).then(() => setTimeout(() => fillRoutes().catch(() => {}), 3000));
    if (!h) { emit(); return; }
    const run = running(r.id);
    ui.leave(run ? "#/live/" + run.id : (live ? "#/live/" : "#/fahrt/") + r.id, r.id);
    await ui.after({ live, row });
  } catch (e) { toast(/violates|constraint|relation|column/i.test(e.message) ? "Speichern hat nicht geklappt. Versuch es nochmals." : e.message || "Fehler beim Speichern"); }
  finally { my.sending = false; ui.sending(false, ck === my); }
}

// Fahrt auch bei Träwelling einchecken; die Träwelling-ID wird gespeichert (der Umzug überspringt sie dann)
async function toTraewelling(row, id, back) {
  const m = await sendTrip(row, id);
  if (!m.ok) { toast({ there: "Träwelling: Du bist dort zur gleichen Zeit schon eingecheckt.", nostation: "Träwelling: Haltestelle dort nicht gefunden. Bitte dort von Hand einchecken.", logout: "Träwelling: Verbindung abgelaufen. Bitte in den Einstellungen neu verbinden." }[m.why]
    || "Träwelling: Einchecken hat nicht geklappt. Die App versucht es beim nächsten Öffnen nochmals.", back); return null; }
  toast(m.how === "eigen" ? "Bei Träwelling als eigene Fahrt eingecheckt (Zug dort nicht gefunden)" : "Auch bei Träwelling eingecheckt", back);
  return m.id || null;
}

// ---------- Standort ----------
// Standort suchen und gleich die Tafel des nächsten Bahnhofs zeigen; weitere Bahnhöfe in der Nähe als Chips.
// auto: beim Öffnen von selbst (dann ist die Tafel der Anfang des Check-ins).
export function locate(auto = false) {
  const seq = ++gpsSeq;
  ck.err = null;
  if (!navigator.geolocation) { ck.err = { k: "gps", nogeo: true }; go("start"); return; }
  Object.assign(ck, { locating: true, ride: null, st: null, board: null, near: [], group: [], boardSt: null, narrow: false, slow: false, more: false, auto, hint: ck.to || null, filter: ck.to ? "hint" : "alle" });
  go("board"); nearDevice(47, 8).catch(() => {}); // Bahnhofsliste schon lesen, während der Standort gesucht wird
  navigator.geolocation.getCurrentPosition(async (p) => {
    if (seq !== gpsSeq) return;
    const { latitude: a, longitude: b } = p.coords;
    const show = (L, keep) => { ck.near = L; ck.group = nearGroup(L); ck.st = L[0]; if (!keep) ui.draw(); loadBoard(false, keep); }; // alle Halte bis 300 m auf einer Tafel
    // Am Bahnhof kennt das Gerät den Ort: seine Tafel gleich holen. Die Haltestellen rundum kommen vom Dienst dazu, spätestens nach 1,5 s geht es ohne sie los.
    const here = offline() ? [] : (await nearDevice(a, b).catch(() => [])).filter((x) => x.distance <= 500);
    if (seq !== gpsSeq) return;
    if (here.length) boardOf(here[0], "all").catch(() => {});
    const rest = nearbyStations(a, b).then((L) => L.slice(0, 6));
    let L = null;
    try { L = await (here.length ? Promise.race([rest, sleep(1500).then(() => here)]) : rest); } catch { /* unten */ }
    if (seq !== gpsSeq) return;
    if (L === here) rest.then((R) => { // Haltestellen rundum sind jetzt auch da
      if (seq !== gpsSeq || ck.near !== here || !R.length) return;
      const st = ck.boardSt || ck.st;
      if (ck.step === "board" && st === here[0] && ck.group.length && !ck.when) show(R, true); else { ck.near = R; if (ck.step === "board") ui.draw(); }
    }).catch(() => {});
    ck.locating = false;
    if (!L?.length) { ck.err = { k: !L && offline() ? "offline" : "near" }; go("start"); return; }
    show(L);
    if (!ck.when) rideStart(p, ck.rideManual); ck.rideManual = false;
  }, (e) => { if (seq !== gpsSeq) return; ck.locating = false; ck.err = { k: "gps", code: e?.code }; go("start"); }, { timeout: 10000, maximumAge: 60000 });
}
export const cancelGps = () => { gpsSeq++; ck.locating = false; };

// ---------- Fahrt erkennen (schon im Zug, Tram oder Bus) ----------
// Beim Standort für die Tafel läuft das GPS noch bis 25 s weiter. Bewegt man sich (ab 18 km/h), werden die Fahrten rund um die Position
// gesucht (Transitous) und oben als «Du fährst wohl mit …» angeboten. Von Hand («Schon unterwegs?»): nach höchstens 12 s auch ohne Bewegung.
const smp = (p) => ({ lat: p.coords.latitude, lon: p.coords.longitude, t: p.timestamp || Date.now(), speed: p.coords.speed ?? NaN, acc: p.coords.accuracy || 0 });
export function stopRide() { if (rideWatch != null) navigator.geolocation?.clearWatch(rideWatch); rideWatch = null; clearTimeout(rideTimer); rideTimer = null; }
function rideStart(p0, manual = false) {
  stopRide();
  if (!navigator.geolocation) return;
  if (!manual) ck.rideLow = false;
  const seq = ++rideSeq, t0 = Date.now(), S = p0 ? [smp(p0)] : [];
  if (manual) { ck.ride = { busy: true }; ui.draw(); }
  let done = false;
  const finish = async () => {
    if (done) return; done = true; stopRide();
    if (!S.length) { if (manual && seq === rideSeq) { ck.ride = { cands: [], manual }; ui.draw(); } return; }
    const last = S[S.length - 1];
    let C = [];
    try { C = rideCandidates(await ridesNear(last.lat, last.lon), S).slice(0, 3); } catch { if (manual && seq === rideSeq) { ck.ride = { cands: [], err: true, manual }; ui.draw(); } return; }
    if (seq !== rideSeq || !ui.on() || ck.step !== "board") return;
    if (!C.length && !manual) return; // still: nichts gefunden, die Tafel genügt
    ck.ride = { cands: C, sure: sure(C), manual }; ui.draw();
  };
  const check = () => { if (moving(S) || (manual && S.length >= 3 && Date.now() - t0 > 4e3)) finish(); };
  rideWatch = navigator.geolocation.watchPosition((p) => { if (seq !== rideSeq) return; S.push(smp(p)); check(); }, (e) => { if (e?.code !== 1) return; if (manual) finish(); else stopRide(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  rideTimer = setTimeout(() => (manual ? finish() : (stopRide(), done = true)), manual ? 12e3 : 25e3);
  check();
}
// Fahrt gewählt: Halte bis hier laden, dann den Einstieg wählen (Vorschlag: Ankunft der letzten eigenen Fahrt oder Start der gespeicherten Reise)
export async function ridePick(i) {
  const r = ck.ride, c = r?.cands?.[i]; if (!c) return;
  r.pick = i; r.loading = true; ui.draw();
  let stops = [];
  try { stops = boardings(await trTrip(c.trip), c.from); } catch { /* unten */ }
  if (ck.ride !== r) return;
  r.loading = false;
  if (!stops.length) { ck.ride = { cands: [], err: true }; ui.draw(); return; }
  const last = transfer(), key = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const tip = last ? stops.findIndex((x) => key(x.n) === key(last.to_station)) : -1;
  if (stops.length === 1) return rideAt(c, stops[0]);
  r.stops = stops; r.tip = tip >= 0 ? tip : null; ui.draw();
}
// Einstieg gewählt: Tafel dieses Halts zur Abfahrtszeit, den Zug darauf wählen; weiter wie gewohnt mit dem Ausstieg
async function rideAt(c, x) {
  stopRide(); ck.ride = null;
  ck.when = localInput(Date.parse(x.dep) - 6e4, x.tz || undefined);
  await setStation({ id: x.id, name: x.n, coordinate: x.c ? { type: "WGS84", x: x.c[0], y: x.c[1] } : null, tz: x.tz });
  if (!ui.on() || ck.step !== "board") return;
  const j = matchLeg(ck.board, { dep: x.dep, name: c.line });
  if (!j) { toast("Fahrt nicht auf der Tafel gefunden. Bitte wählen."); return; }
  chooseJourney(j);
}
/** Vorgeschlagenen Einstieg wählen */
export function rideFrom(i) { const r = ck.ride; if (r?.stops) rideAt(r.cands[r.pick], r.stops[i]); }
export function rideClose() { stopRide(); rideSeq++; ck.ride = null; ui.draw(); }
export function rideFind() {
  ck.rideLow = ck.step === "board" && !ck.locating && ck.near.length > 0; // unter «Schon im Zug?» angetippt: dort zeigen, nicht oben
  if (ck.step === "board" && ck.near.length && !ck.locating) { navigator.geolocation?.getCurrentPosition((p) => rideStart(p, true), () => rideStart(null, true), { timeout: 10000, maximumAge: 5000 }); ck.ride = { busy: true }; ui.draw(); } else { ck.rideManual = true; locate(false); }
}

// ---------- Knöpfe ----------
/** Zur Suche (Start): Verkehrsmittel, Zeit und Ziel bleiben */
export function toSearch() { cancelGps(); stopRide(); Object.assign(ck, { ride: null, st: null, board: [], near: [], group: [], boardSt: null, prev: null, auto: false, err: ck.step === "start" ? ck.err : null }); go("start"); }
export function back() { if (ck.step === "confirm" && !ck.manual) go("exit"); else if (ck.step === "exit") go("board"); else { cancelGps(); stopRide(); const m = ck.mode; reset(); ck.mode = m; go("start"); } }
export function retry() { if (ck.st) { ck.err = null; loadBoard(); } else if (ck.err?.name) pick(ck.err.name, ck.err.hint); else locate(ck.auto); }
export function near(i) { ck.st = ck.near[i]; ck.group = []; ck.boardSt = null; ck.err = null; loadBoard(); }
export function nearAll() { ck.group = nearGroup(ck.near); ck.st = ck.group[0]; ck.boardSt = null; ck.err = null; loadBoard(); }
/** Weiterfahrt nach der Fahrt id, walk: ab dem Bahnhof nebenan */
export function goOn(id, walk) { const t = S.trips.find((t) => t.id == id); ck.prev = t.id; ck.when = t.arr ? localInput(t.arr, arrTz(t)) : ""; ck.to = ""; ck.hint = null; ck.whenOpen = false; ck.err = null; if (walk) ck.mode = "rail"; pick(walk || t.to_station); }
export function manual() { cancelGps(); ck.manual = true; go("confirm"); }
/** Verkehrsmittel: nur filtern, die Tafel hat alles; sind es zu wenige dieser Art (grosser Bahnhof), nur diese Art neu laden */
export function setMode(k) {
  ck.mode = k; ck.filter = ck.filter === "hint" ? "hint" : "alle";
  const few = k !== "all" && (ck.board || []).filter((j) => (modeOf(j.category) === "metro" ? "tram" : modeOf(j.category)) === k).length < 8;
  if (ck.st && (few || (k === "all" && ck.narrow))) { ck.narrow = k !== "all"; loadBoard(); } else ui.draw();
}
export function setWhen(w) { ck.when = w; loadBoard(); }
export const shift = (min) => setWhen(shiftInput(ck.when || localInput(Date.now(), ck.st?.tz), min));

// ---------- Öffnen ----------
/** st: Bahnhof aus der Adresse · pre: { st, when, prev, mode, leg, plan, i, dep, name, to } von der Live-Seite oder einer Reise · late: «Nachtragen» · board: als Abfahrtstafel · gps: Standort von selbst suchen */
export function open(preStation, { pre = null, late = false, board = false, gps = false } = {}) {
  if (late && !preStation) reset(); // «Nachtragen» beginnt immer beim Suchschritt, auch wenn noch eine Tafel offen war
  if (pre && preStation && pre.st === preStation) {
    reset(); ck.prev = pre.prev ?? null; ck.when = pre.when || ""; if (pre.mode && MODES[pre.mode]) ck.mode = pre.mode;
    if (pre.leg) { // gespeicherte Reise: Zug auf der Tafel suchen, Ausstieg wählen, dann bleibt nur «Einchecken»
      ck.plan = { id: pre.plan, i: pre.i }; ck.to = pre.leg.to.n;
      const f = pre.leg.from, plan = ck.plan;
      (f.id ? setStation({ id: f.id, name: f.n, coordinate: f.c ? { type: "WGS84", x: f.c[0], y: f.c[1] } : null }, { hint: pre.leg.to.n }) : pick(preStation, pre.leg.to.n)).then(() => {
        if (!ui.on() || ck.step !== "board" || !ck.board) return;
        ck.plan = plan;
        const j = matchLeg(ck.board, pre.leg);
        if (!j) { toast("Zug nicht auf der Tafel gefunden. Bitte wählen."); return; }
        chooseJourney(j); plan.j = j;
        const key = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, ""), exact = ck.P.findIndex((p, k) => k > 0 && key(p.n) === key(pre.leg.to.n));
        const x = exact > 0 ? exact : ck.P.findIndex((p, k) => k > 0 && sameName(p.n, pre.leg.to.n));
        if (x > 0) return chooseExit(x);
        ck.wingP?.then(() => { // Flügelzug: Ausstieg nach dem Trennbahnhof
          if (ck.j !== j || ck.step !== "exit" || !ui.on()) return;
          for (const [w, W] of (j.wings || []).entries()) { const k = stopsOf(W, ck.st).findIndex((p, k) => k > 0 && key(p.n) === key(pre.leg.to.n)); if (k > 0) return chooseExit(k, false, w); }
        });
      });
    } else
    pick(preStation).then(() => { const j = (ck.board || []).find((j) => j.stop?.departure === pre.dep && j.name === pre.name) || (ck.board || []).find((j) => j.stop?.departure === pre.dep && j.to === pre.to); if (j && ui.on() && ck.step === "board") chooseJourney(j); });
  } else if (preStation) { reset(); pick(preStation); }
  // Handy (und #/abfahrten): gleich die Tafel des nächsten Bahnhofs. PC mit Maus und Tastatur: Suche (N, /), Standort per Knopf.
  // Die Tafel, die von selbst kam, wird beim nächsten Öffnen neu gesucht (man ist inzwischen vielleicht woanders).
  else if (!late && (ck.step === "start" || (ck.step === "board" && (board || ck.auto))) && (board || gps)) locate(true);
  else { ui.show(); if (ck.step === "board" && ck.st && !ck.when && Date.now() - ck.at > 6e4) loadBoard(true); }
}
/** Solange die Seite offen ist: Tafel «ab jetzt» alle 30 s still aktualisieren, Störungen jede Minute. → Funktion zum Beenden */
export function watch() {
  const iv = setInterval(() => { if (!document.hidden && ui.on() && ck.step === "board" && ck.st && !ck.when && ck.board) loadBoard(true); }, 30e3);
  let seen = null;
  const tick = () => sxLoad().then((L) => { if (L !== seen && ui.on() && ck.step === "board") { seen = L; ui.draw(); } else seen = L; });
  tick(); const ivSx = setInterval(() => !document.hidden && tick(), 60e3);
  return () => { stopRide(); clearInterval(iv); clearInterval(ivSx); };
}
