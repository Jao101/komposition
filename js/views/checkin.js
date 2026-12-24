import { mergeHalte, findHalte } from "../lib/halte.js";
import { sb, searchStations, halteLoad, halteNow, nearbyStations, stationboard, stopsOf, formation, source, tripTr, extendAbroad, realTargets, ridesNear, trTrip } from "../api.js";
import { ticketField } from "../ticketpick.js";
import { suggested } from "../tripsave.js";
import { editPass } from "../passes.js";
import { abroad } from "../lib/passes.js";
import { isTr, cutLine, TR_SOURCES, parseLine } from "../lib/transitous.js";
import { rideCandidates, sure, moving, boardings } from "../lib/detect.js";
import { ROUTE_VERSION } from "../lib/linecalc.js";
import { doubt } from "../lib/tripedit.js";
import { S, mine, insertTrip, load, emit, newId, pending } from "../store.js";
import { buildDetails } from "../lib/tags.js";
import { html, sleep, count, debounce, uniq } from "../lib/util.js";
import { hm, zurichDate, zurichLocalInput, duration, num, localDate, localInput, shiftInput, arrTz } from "../lib/format.js";
import { pathKm } from "../lib/geo.js";
import { typeFor, unitsOnRide, evuOf, realNo, normNr, operatorChoices, FLEET, busNr } from "../lib/types.js";
import { fleetPick, fleetDefault, nrsOf, toggleNr } from "./fleetpick.js";
import { sxAtStop, sxForJourney } from "../lib/sx.js";
import { sxNow, sxLoad } from "../sx.js";
import { previewPoints } from "../lib/points.js";
import { MODES, PICK, CODE, modeOf } from "../lib/modes.js";
import { lineBadge, lineClass, delayText, toast, confirmSheet, emptyBox, icon, pushLayer, dropLayer, ic, anAb } from "../ui.js";
import { stepIn, fillTrack, doneButton, growFrom } from "../motion.js";
import { boardRow, inMin, LOAD, nearGroup, mergeBoards } from "../lib/board.js";
import { coachLayout, sectorOrder, sectorBand, trainParts, sectorSpan } from "../lib/coaches.js";
import { trainStrip, stripLegend, stripSummary, clsText } from "./formation.js";
import { isActive } from "../live.js";
import { planCard } from "./plan.js";
import { shareAsked, setShare } from "../locshare.js";
import { matchLeg } from "../lib/plans.js";
import { walkTo } from "../lib/connections.js";
import { splitOf, partOfCars } from "../lib/wings.js";
import { wingsFor } from "../weiter.js";
import { umData, umLoad } from "../umsteig.js";
import { legDone } from "../plans.js";
import { trwlLinked, mirrorOn, deleteStatus } from "../traewelling.js";
import { sendTrip } from "../trwlsend.js";

// Datum und Zeit aus zwei Feldern: nur Zeit = heute; nur Datum = jetzige Uhrzeit; beides leer = jetzt
const joinWhen = (d, t, tz) => (!d && !t ? "" : `${d || localDate(Date.now(), tz)}T${t || localInput(Date.now(), tz).slice(11, 16)}`); // tz: Ortszeit des Bahnhofs

// Zustand des laufenden Check-ins (bleibt beim Hin- und Herwechseln der Tabs erhalten)
// near: Bahnhöfe in der Nähe (GPS) · err: Fehlerkarte · locating: Standort wird gesucht · auto: Tafel kam von selbst (GPS beim Öffnen)
// whenOpen: Zeitwahl aufgeklappt · late: «Fahrt nachtragen» ausgefüllt · at: Stand der Tafel · nrOpen: «Nummer fehlt oder falsch?» offen
const fresh = () => ({ mode: "all", group: [], boardSt: null, step: "start", st: null, board: [], filter: "alle", when: "", to: "", j: null, P: [], exit: null, units: [], coaches: 0, picked: new Set(), lookup: "idle", manual: false, prev: null,
  near: [], err: null, locating: false, auto: false, whenOpen: false, late: false, at: 0, nrOpen: null, ser: null, ride: null });
let ck = fresh(), lookupSeq = 0; // lookupSeq: zählt über alle Check-ins, damit eine späte Fahrzeug-Antwort nie beim nächsten Zug landet
const reset = () => (ck = fresh());
// main: Inhalt der zuletzt geöffneten Check-in-Seite. Modulweit, damit späte Antworten (GPS, Tafel) einer früheren Seite dort zeichnen.
let main = null;
let gpsSeq = 0, boardSeq = 0, rideSeq = 0, rideWatch = null, rideTimer = null; // spätere Antworten von GPS bzw. Tafel verwerfen, wenn inzwischen etwas anderes gewählt wurde
const GONE_MS = 15 * 6e4; // so weit zurück zeigt die Tafel «ab jetzt» eben abgefahrene Züge (eingeklappt)
const offline = () => navigator.onLine === false || S.offline;

const EVU = [["SBBP", "SBB"], ["BLSP", "BLS"], ["SOB", "SOB"], ["THURBO", "Thurbo"], ["RhB", "RhB"], ["ZB", "zb"], ["TPF", "TPF"], ["TRN", "TRN"], ["MBC", "MBC"], ["OeBB", "ÖBB"], ["VDBB", "DB"]];
// Nummer für die Anzeige: Liniennummer aus dem Namen (IC 61, S5); Fernzüge ohne Liniennummer (EC, RJX, NJ) bekommen die Zugnummer
const trainNo = (j) => { const m = (j.name || "").match(/\d+/) || String(j.trainNumber || "").match(/\d+/); return m ? String(+m[0]) : ""; };
// Für die Zugformation zählt die echte Zugnummer (IC 61 fährt z. B. als Zug 861)
// Liniennummer einer Abfahrt («7» bei der S7). Die Zugnummer (z. B. «018566») ist keine Linie; Fernzüge ohne Linie zeigen die Zugnummer.
const lineNo = (j) => (j.number && !(/^\d{3,}$/.test(j.number) && modeOf(j.category) === "rail") ? j.number : !j.number && kind(j.category) === "fern" ? trainNo(j) : "");
const jLine = (j) => ({ category: j.category, line: lineNo(j) });
const kind = (c) => { c = String(c).toUpperCase(); return ["IC", "ICE", "EC", "TGV", "RJ", "RJX", "NJ"].includes(c) ? "fern" : ["IR", "IRE", "RE", "PE"].includes(c) ? "regio" : c.startsWith("S") ? "s" : "andere"; };

// opts.board: als Abfahrtstafel geöffnet (#/abfahrten): sucht immer gleich den Bahnhof in der Nähe, auch am PC
export function checkinView(preStation, opts = {}) {
  // Android-Zurück: geht einen Check-in-Schritt zurück statt die Seite zu verlassen (ein Verlaufseintrag, solange nicht am Start).
  // Die Tafel, die beim Öffnen von selbst kam (GPS), ist der Anfang: Zurück verlässt dort den Check-in.
  let layer = null, left = false;
  const onCheckin = () => main?.isConnected && /^#\/(checkin|abfahrten)/.test(location.hash || "");
  const needLayer = () => ck.step !== "start" && !(ck.step === "board" && ck.auto);
  const syncLayer = () => {
    if (needLayer() && !layer && onCheckin()) layer = pushLayer(() => { layer = null; if (onCheckin()) back(); });
    else if (!needLayer() && layer) { const l = layer; layer = null; dropLayer(l); }
  };
  // Zurück zur Tafel: war die Abfahrt an einem anderen Halt der Nähe-Tafel, gilt wieder der Halt der Tafel
  const go = (step) => { const ord = ["start", "board", "exit", "confirm"], dir = Math.sign(ord.indexOf(step) - ord.indexOf(ck.step)), seen = !!main?.querySelector(".steps,.ck-find"); if (step === "board" && ck.boardSt) { ck.st = ck.boardSt; ck.boardSt = null; } ck.step = step; draw(); window.scrollTo({ top: 0, behavior: "instant" }); syncLayer(); if (dir && seen && main) stepIn(main, dir); };
  const el = (s) => main.querySelector(s);

  // ---------- Schritt 1: Start (nur wenn kein Standort oder «Anderer Bahnhof») ----------
  // Frisch angekommene eigene Fahrt (bis 3 Std.): Weiterfahrt ab dort anbieten
  function transfer() {
    const last = mine().filter((t) => t.arr).sort((a, b) => +new Date(b.arr) - +new Date(a.arr))[0];
    return last && Date.now() - new Date(last.arr) < 3 * 36e5 && Date.now() - new Date(last.arr) > -36e5 ? last : null;
  }
  // Vorherige Fahrt für die Verknüpfung. Wurde sie gelöscht und neu eingecheckt (die gespeicherte Reise kennt noch die alte), gilt die letzte Fahrt.
  const prevId = () => (!ck.prev || mine().some((t) => t.id === ck.prev) ? ck.prev : transfer()?.id ?? null);
  // Haltestelle neben einem Bahnhof: dort gleich die Züge anbieten
  const walkCard = (t) => { const w = walkTo(umData(), t.to_station); return w ? html`<button class="card ck-transfer" data-transfer="${t.id}" data-walk="${w.name}"><div class="grow"><div class="mu">${w.min} Min. zu Fuss</div><b>Weiter mit dem Zug ab ${w.name}</b></div><span class="chev">›</span></button>` : ""; };
  const transferCard = (t) => html`<button class="card ck-transfer" data-transfer="${t.id}"><div class="grow"><div class="mu">Umsteigen</div><b>Weiter ab ${t.to_station}</b></div><span class="chev">›</span></button>${walkCard(t)}`;
  function start() {
    const my = mine(), T = transfer();
    const recent = count(my.flatMap((t) => [t.from_station, t.to_station])).slice(0, 4).map(([n]) => n);
    const routes = count(my.map((t) => `${t.from_station}→${t.to_station}`)).slice(0, 3);
    return html`${ck.err ? errCard(ck.err) : ""}${planCard()}${T ? transferCard(T) : ""}
      <div class="card"><div class="row ck-find"><div class="search grow">${icon.search}<input id="q" placeholder="Bahnhof suchen" autocomplete="off" enterkeyhint="search" aria-label="Bahnhof suchen"></div><button class="btn s sm" data-gps title="Abfahrten in meiner Nähe" aria-label="Abfahrten in meiner Nähe">In der Nähe</button></div>
        <div id="hits" class="list" style="margin-top:8px"></div>
        <button class="btn g sm ck-ridefind" data-ridefind style="padding:6px 0">Schon unterwegs? Fahrt erkennen</button>
        ${recent.length ? html`<div class="chips ck-recent" style="margin-top:10px">${recent.map((n) => html`<button class="chip" data-st="${n}" title="${n}">${n}</button>`)}</div>` : ""}
        <div class="mu kbd-hint">Tipp: <kbd>/</kbd> sucht, <kbd>↑</kbd> <kbd>↓</kbd> und <kbd>Enter</kbd> wählen, <kbd>Esc</kbd> geht zurück.</div></div>
      ${routes.length ? html`<div><div class="sec">Meine Strecken</div><div class="card list">${routes.map(([r]) => { const [a, b] = r.split("→"); return html`<button class="li tap" data-st="${a}" data-hint="${b}"><div class="grow ell"><b>${a}</b> → ${b}</div><span class="chev">›</span></button>`; })}</div></div>` : ""}
      <a class="card ck-plan tap" href="#/reise"><span class="grow"><b>Reise planen</b><div class="mu">Verbindung suchen und speichern, später mit einem Tipp einchecken</div></span><span class="chev">›</span></a>
      <div class="card"><details id="late" ${ck.late ? "open" : ""}><summary style="font-weight:600;cursor:pointer">Andere Fahrt erfassen</summary>
          <p class="mu" style="margin:8px 0 0"><b>Nachtragen:</b> Datum, Zeit und Ziel wählen, dann oben den Bahnhof. Züge, die im Ziel halten, stehen zuoberst. Nachträglich gibt es nur 1 Punkt.</p>
          <div class="row"><div class="grow"><label class="f" for="qdate">Datum (leer = heute)</label><input id="qdate" type="date" value="${ck.when.slice(0, 10)}"></div><div class="grow"><label class="f" for="qtime">Zeit</label><input id="qtime" type="time" value="${ck.when.slice(11, 16)}"></div></div>
          <label class="f" for="qto">Nach (optional)</label><input id="qto" enterkeyhint="search" placeholder="z. B. Zürich HB" value="${ck.to}" autocomplete="off" maxlength="60">
          <p class="mu" style="margin:12px 0 8px">Der Fahrplan reicht etwa 7 Tage zurück. Ältere Fahrten oder Fahrten ohne Fahrplan:</p>
          <button class="btn s" data-manual>Fahrt von Hand erfassen</button></details></div>`;
  }

  // Fehler als Karte mit Grund und Ausweg (statt nur Toast)
  function errCard(e) {
    const what = ck.mode === "all" ? " " : ck.mode === "rail" ? "" : " " + MODES[ck.mode].label;
    const E = {
      gps: ["Standort nicht verfügbar", e.nogeo ? "Dein Browser kann keinen Standort liefern. Such den Bahnhof von Hand."
        : e.code === 1 ? "Komposition darf deinen Standort nicht sehen. Erlaube den Standort in den Einstellungen des Browsers (Schloss neben der Adresse) oder des Handys. Oder such den Bahnhof."
          : "Dein Handy hat gerade keinen Standort gefunden. Versuch es nochmals oder such den Bahnhof.", e.nogeo ? ["find"] : e.code === 1 ? ["find", "gps"] : ["gps", "find"]],
      near: ["Kein Bahnhof in der Nähe", "Rund um deinen Standort wurde keine Haltestelle gefunden. Such den Bahnhof von Hand.", ["gps", "find"]],
      offline: ["Kein Netz", "Für Abfahrten braucht es Internet. Fahrten von Hand werden vorgemerkt und später gesendet.", ck.st ? ["retry", "hand"] : ["retry", "find"]],
      notfound: ["Bahnhof nicht gefunden", html`«${e.name || ""}» gibt es im Fahrplan nicht. Prüf die Schreibweise.`, ["find"]],
      load: ["Abfahrten nicht geladen", "Der Fahrplan-Dienst antwortet gerade nicht.", ["retry", "find"]],
      none: ["Keine Abfahrten", html`Ab ${ck.st?.name || "hier"} fährt ${whenText(ck.when)} ${ck.mode === "all" ? "nichts" : ck.mode === "cable" ? "keine Seilbahn" : `kein${what || " Zug"}`}. Versuch ein anderes Verkehrsmittel, eine andere Zeit oder einen anderen Bahnhof.`, ["retry", "find"]],
    }[e.k] || ["Etwas ging schief", "", ["retry", "find"]];
    const B = { hand: html`<button class="btn s sm" data-manual>Von Hand erfassen</button>`, gps: html`<button class="btn ${e.code === 1 ? "s" : ""} sm" data-gps>Nochmals</button>`, retry: html`<button class="btn sm" data-retry>Nochmals</button>`, find: html`<button class="btn ${E[2][0] === "find" ? "" : "s"} sm" data-find>Bahnhof suchen</button>` };
    return html`<div class="card ck-err" role="alert" data-err="${e.k}"><div class="row" style="align-items:flex-start"><div class="grow"><b>${E[0]}</b><div class="mu">${E[1]}</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:8px">${E[2].map((k) => B[k])}</div></div></div></div>`;
  }

  // Bahnhof wählen (Name oder Objekt). Bricht eine laufende Standortsuche ab.
  async function pick(stOrName, hint) {
    cancelGps();
    let st = stOrName;
    if (typeof st === "string") {
      let down = false; try { st = (await searchStations(st))[0]; } catch { st = null; down = true; } // Dienst gestört heisst nicht «falsch geschrieben»
      if (!st) { ck.err = { k: offline() ? "offline" : down ? "load" : "notfound", name: stOrName, hint }; ck.st = null; go("start"); return; }
    }
    return setStation(st, { hint });
  }
  function setStation(st, { hint = null, auto = false } = {}) {
    cancelGps();
    ck.hint = hint || ck.to || null; ck.filter = ck.hint ? "hint" : "alle";
    if (!ck.near.some((x) => x.id === st.id)) ck.near = [];
    ck.group = []; ck.boardSt = null; ck.narrow = false; // ein einzelner Halt
    ck.st = st; ck.err = null; ck.auto = auto; go("board");
    return loadBoard();
  }
  // Tafel laden; silent: alle 30 s im Hintergrund, ohne Ladeanzeige und ohne Fehler (alte Tafel bleibt)
  async function loadBoard(silent = false) {
    const st = ck.st, seq = ++boardSeq; if (!st) return;
    if (!silent) { ck.board = null; ck.err = null; draw(); }
    let B;
    // «ab jetzt»: auch die letzten 15 Min. holen, damit man im schon fahrenden Zug noch einchecken kann (eingeklappt angezeigt)
    // immer alle Verkehrsmittel (die Knöpfe filtern nur); in der Nähe: alle Halte bis 300 m zusammen
    const G = ck.group.length > 1 && ck.group[0].id === st.id ? ck.group : [st];
    const api = ck.mode !== "all" && ck.narrow ? MODES[ck.mode].api : "all"; // narrow: «Alle» zeigte zu wenige dieser Art, darum nur diese laden
    const R = await Promise.allSettled(G.map((g) => stationboard(g.id, ck.when || localInput(Date.now() - GONE_MS, g.tz), api, g.tz)));
    B = R.some((r) => r.status === "fulfilled") ? (G.length > 1 ? mergeBoards(G.map((g, i) => ({ st: g, board: R[i].status === "fulfilled" ? R[i].value : [] }))) : R[0].value) : null;
    if (seq !== boardSeq || ck.st !== st) return; // inzwischen anderer Bahnhof, Zeit oder Verkehrsmittel
    if (!B) { if (silent) return; ck.board = []; ck.err = { k: offline() ? "offline" : "load" }; }
    else {
      const old = ck.board || [];
      if (silent) B.forEach((j) => { const o = old.find((o) => o.toCH && o.name === j.name && o.stop?.departure === j.stop?.departure); if (o) { j.toCH = o.toCH; j.to = o.to; } }); // echtes Ziel nicht jedes Mal neu suchen
      ck.board = B; ck.err = null; ck.at = Date.now();
    }
    if (ck.filter === "hint" && !ck.board.some(hintMatch)) ck.filter = "alle"; // kein Zug hält im Ziel: alles zeigen
    if (ck.step === "board") draw();
    if (B && !silent && B.length) fixTargets(B);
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
    if (n && ck.step === "board") draw();
  }

  // Schrittanzeige oben (Abfahrt → Ausstieg → Bestätigen); erledigte Schritte sind anklickbar
  const steps = () => { const k = ["board", "exit", "confirm"], at = k.indexOf(ck.step); return html`<ol class="steps">${[["board", "Abfahrt"], ["exit", "Ausstieg"], ["confirm", "Bestätigen"]].map(([s, l], i) => html`<li class="${i === at ? "on" : i < at ? "done" : ""}">${i < at ? html`<button data-gostep="${s}">${i + 1}. ${l}</button>` : html`<span>${i + 1}. ${l}</span>`}</li>`)}</ol>`; };
  // «ab jetzt», heute «ab 14:30», sonst «ab 01.12.2026 08:15»
  const whenText = (w) => !w ? "ab jetzt" : w.slice(0, 10) === localDate(Date.now(), ck.st?.tz) ? `ab ${w.slice(11, 16)}` : `ab ${w.slice(8, 10)}.${w.slice(5, 7)}.${w.slice(0, 4)} ${w.slice(11, 16)}`;

  // ---------- Schritt 2: Abfahrtstafel (eine Tafel für Check-in und #/abfahrten) ----------
  function board() {
    const B = ck.board || [], now = Date.now(), T = !ck.prev && transfer();
    const modeK = (j) => (modeOf(j.category) === "metro" ? "tram" : modeOf(j.category)), BM = B.filter((j) => ck.mode === "all" || modeK(j) === ck.mode);
    const L0 = BM.filter((j) => ck.filter === "alle" || (ck.filter === "hint" ? hintMatch(j) : kind(j.category) === ck.filter));
    const isGone = (j) => !ck.when && boardRow(j).dep < now - 6e4, gone = L0.filter(isGone), L = L0.filter((j) => !isGone(j));
    const openGone = ck.showGone || !L.length; // fährt nichts mehr (z.B. nachts): abgefahrene gleich zeigen
    const kinds = uniq(BM.map((j) => kind(j.category))), modes = PICK.filter((k) => k === ck.mode || B.some((j) => modeK(j) === k));
    const multi = ck.group.length > 1 && ck.group[0].id === ck.st?.id;
    const nearOn = ck.near.length > 1 && ck.near.some((x) => x.id === ck.st?.id);
    return html`${steps()}${rideCard()}${T ? transferCard(T) : ""}${quickCard()}
      <div class="row ck-head"><div class="grow"><h2 class="ell">${multi ? "In deiner Nähe" : ck.st?.name || html`<span class="spin"></span> Suche Bahnhof in der Nähe …`}</h2></div>
        <button class="chip" data-change aria-label="Anderer Bahnhof">${icon.search} Ändern</button></div>
      ${ck.st ? html`<div class="chips scroll ck-more"><button class="ck-whent" data-whent aria-expanded="${ck.whenOpen ? "true" : "false"}">${whenText(ck.when)}<span aria-hidden="true"> ${ck.whenOpen ? "▴" : "▾"}</span></button>${!ck.locating && !ck.ride && !ck.when ? html`<button class="ck-ridefind" data-ridefind>Fahrt erkennen</button>` : ""}${ck.locating ? "" : html`<button data-latef>Nachtragen</button><a href="#/reise">Reise planen</a>`}</div>` : ""}
      ${ck.whenOpen && ck.st ? html`<div class="row ck-when" style="margin:10px 0 0;flex-wrap:wrap"><button class="chip" data-shift="-30">−30 Min.</button><button class="chip ${ck.when ? "" : "on"}" data-now>Jetzt</button><button class="chip" data-shift="30">+30 Min.</button><input id="wdate" type="date" value="${ck.when.slice(0, 10)}" aria-label="Datum"><input id="wtime" type="time" value="${ck.when.slice(11, 16)}" aria-label="Zeit"></div>` : ""}
      ${nearOn ? html`<div class="chips scroll ck-tabs ck-near">${ck.near.length > 1 && nearGroup(ck.near).length > 1 ? html`<button class="chip ${multi ? "on" : ""}" data-nearall>Alle in der Nähe</button>` : ""}${ck.near.map((x, i) => html`<button class="chip ${!multi && ck.st?.id === x.id ? "on" : ""}" data-near="${i}">${x.name}${x.distance ? html` <span class="mu">${num(Math.round(x.distance))} m</span>` : ""}</button>`)}</div>` : ""}
      ${modes.length > 1 || ck.mode !== "all" ? html`<div class="chips scroll ck-tabs ck-modes"><button class="chip ${ck.mode === "all" ? "on" : ""}" data-mode="all">Alle</button>${modes.map((k) => html`<button class="chip ${ck.mode === k ? "on" : ""}" data-mode="${k}">${MODES[k].label}</button>`)}</div>` : ""}
      ${sxHere()}
      ${source.fallback ? html`<div class="mu" style="margin-bottom:10px">Ersatz-Fahrplan von search.ch (der übliche Dienst ist gerade nicht erreichbar).</div>` : ""}
      ${old7() ? html`<div class="card" style="margin-bottom:10px">Der Fahrplan-Dienst liefert nur etwa die letzten 7 Tage. Für ältere Fahrten: <button class="btn g sm" data-manual style="padding:6px 0">Fahrt von Hand erfassen</button></div>` : ""}
      ${(kinds.length > 1 && ck.mode === "rail") || (ck.hint && BM.some(hintMatch)) ? html`<div class="chips scroll ck-tabs">${[["alle", "Alle"], ["hint", "Hält in " + hintName()], ["fern", "Fernverkehr"], ["regio", "Regio"], ["s", "S-Bahn"], ["andere", "Andere"]].filter(([k]) => k === "alle" || (k === "hint" ? ck.hint && B.some(hintMatch) : kinds.includes(k))).map(([k, l]) => html`<button class="chip ${ck.filter === k ? "on" : ""}" data-filter="${k}">${l}</button>`)}</div>` : ""}
      ${ck.err ? errCard(ck.err) : ck.board === null || ck.locating ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>` :
        L.length || gone.length ? html`${gone.length && L.length ? html`<button class="ck-gone" data-gone aria-expanded="${openGone ? "true" : "false"}">${openGone ? "▴" : "▾"} ${gone.length === 1 ? "1 eben abgefahren" : `${gone.length} eben abgefahren`}<span class="mu"> · schon im Zug?</span></button>` : ""}
          <div class="card list bd">${openGone ? gone.map((j) => row(j, now, true)) : ""}${L.map((j) => row(j, now))}</div>` : B.length ? html`<div class="card">${emptyBox("Keine Abfahrten mit diesem Filter.")}</div>` : errCard({ k: "none" })}
      ${!ck.when && ck.at && L.length ? html`<div class="mu" style="text-align:center;margin-top:8px">Stand ${new Date(ck.at).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })} · aktualisiert sich alle 30 s</div>` : ""}
      ${ck.st && isTr(ck.st.id) ? trNote() : ""}`;
  }
  // Stammstrecken (ab hier mindestens 3-mal gefahren): nächster Zug, mit einem Tipp eingecheckt
  function quickTrips() {
    if (ck.when || ck.prev || ck.plan || !ck.board?.length) return [];
    const now = Date.now(), out = [], my = mine();
    const usual = (n) => (usualOf[n] ||= count(my.filter((t) => t.from_station === n).map((t) => t.to_station)).filter(([, k]) => k >= 3).slice(0, 3).map(([to]) => to)), usualOf = {};
    for (const j of ck.board) {
      const r = boardRow(j); if (r.cancelled || r.dep < now - 6e4 || r.dep > now + 60 * 6e4) continue;
      for (const to of usual((j.at || ck.st).name)) if (!out.some((q) => q.to === to) && (j.passList || []).slice(1).some((p) => p.station?.name === to)) { out.push({ j, to, r }); break; }
      if (out.length === 2) break;
    }
    return out;
  }
  const quickCard = () => { const Q = quickTrips(); return Q.length ? html`<div class="card list ck-quick"><div class="sec">Deine Strecke</div>${Q.map(({ j, to, r }) => html`<div class="li"><button class="ck-q" data-j="${ck.board.indexOf(j)}">${lineBadge(jLine(j))}<span class="grow ell"><b>→ ${to}</b><span class="mu ell">${hm(j.stop.departure, ck.st.tz)}${r.delay > 0 ? ` +${r.delay}'` : ""} · ${inMin(r.dep, Date.now())}${r.plat ? ` · Gl. ${r.plat}` : ""}</span></span></button><button class="btn sm" data-quick="${ck.board.indexOf(j)}" data-to="${to}">Einchecken</button></div>`)}</div>` : ""; };
  async function quick(j, to) {
    chooseJourney(j);
    const i = ck.P.findIndex((p, k) => k > 0 && p.n === to), my = ck;
    if (i < 1) return;
    await chooseExit(i, true);
    for (let k = 0; k < 25 && my.lookup === "busy"; k++) await sleep(100); // kurz auf die Fahrzeugnummer warten
    const b = el("[data-send]"); if (ck === my && ck.step === "confirm" && b) send(b, true);
  }
  // Störungen an diesem Bahnhof (ungeplant, opentransportdata.swiss); Lifte nur als Zahl
  function sxHere() {
    if (!ck.st || ck.when) return "";
    const st = { n: ck.st.name, ref: ck.st.id }, all = sxAtStop(sxNow(), st, { lift: true }), L = all.filter((x) => !x.lift), lifts = all.length - L.length;
    if (!all.length) return "";
    return html`<a class="sx-here tap" href="#/stoerungen">${ic("warn")}<div class="grow">${L.slice(0, 2).map((x) => html`<div><b>${x.title}</b>${x.duration ? html` <span class="mu">· ${x.duration}</span>` : ""}</div>`)}${lifts ? html`<div class="mu">${lifts === 1 ? "1 Lift" : `${lifts} Lifte`} ausser Betrieb</div>` : ""}</div><span class="mu">›</span></a>`;
  }
  // Zeile: Zeit und Verspätung, Linie, Ziel (fällt aus, über, Auslastung, hält in), grosses Gleis mit Gleisänderung, «in X Min.»
  function row(j, now, past = false) {
    const r = boardRow(j);
    const sx = !r.cancelled && sxForJourney(sxNow(Date.parse(j.stop?.departure) || Date.now()), j.ojp?.j)[0];
    const atOther = j.at && ck.group.length > 1 && j.at.id !== ck.group[0].id;
    const sub = r.cancelled ? html`<span class="bad">fällt aus</span>` : html`${atOther ? html`<span class="bd-at">ab ${j.at.name}</span>${sx || j.toCH || r.load || hintMatch(j) ? " · " : ""}` : ""}${sx ? html`<span class="bad">${sx.title}</span>${j.toCH || r.load || hintMatch(j) ? " · " : ""}` : ""}${[j.toCH && "über " + j.toCH, LOAD[r.load], hintMatch(j) && "hält in " + hintName()].filter(Boolean).join(" · ")}`;
    return html`<button class="li tap bd-row ${r.cancelled ? "gone" : ""} ${past ? "past" : ""}" data-j="${ck.board.indexOf(j)}">
      <div class="bd-t"><b>${hm(j.stop.departure, ck.st.tz)}</b>${r.delay > 0 ? html`<span class="bad">+${r.delay}'</span>` : ""}</div>
      ${lineBadge(jLine(j))}
      <div class="grow ell"><b>${j.to}</b><div class="mu ell">${sub}</div></div>
      <div class="right">${r.plat ? html`<div class="bd-pl ${r.platOld ? "chg" : ""}"><span class="mu" style="font-size:12px;font-weight:500">Gl. </span>${r.plat}${r.platOld ? html` <s>${r.platOld}</s>` : ""}</div>` : ""}<div class="mu">${r.cancelled ? "" : inMin(r.dep, now)}</div></div></button>`;
  }
  const old7 = () => ck.when && Date.now() - new Date(ck.when) > 7 * 864e5;
  const sameName = (a, b) => !!a && !!b && String(a).toLowerCase().includes(String(b).toLowerCase());
  const hintName = () => { for (const j of ck.board || []) { const p = (j.passList || []).slice(1).find((p) => sameName(p.station?.name, ck.hint)); if (p) return p.station.name; } return ck.hint; };
  const hintMatch = (j) => !!ck.hint && (j.passList || []).slice(1).some((p) => sameName(p.station?.name, ck.hint));

  function chooseJourney(j) {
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
    if (ck.step === "exit" && !ck.going) { ck.P = baseP(j); draw(); }
  }
  // Reihung der Züge ab dem Trennbahnhof: daran sieht man, welches Fahrzeug wohin fährt
  async function loadParts(j) {
    await Promise.all(j.wings.map(async (w) => {
      const no = realNo(w.j), evu = evuOf(w.j.operator) || evuOf(j.operator); if (!no || !evu) return;
      try { w.cars = coachLayout((await formation({ evu, date: zurichDate(w.j.stop.departure), train: no })).raw, { n: j.split.n, id: j.split.id }); } catch { /* Ziel oder Sektoren reichen vielleicht */ }
    }));
    if (ck.j !== j || !main.isConnected) return;
    if (ck.step === "exit" && !ck.going) draw(); else if (ck.step === "confirm") { rideUnits(); fillVehicles(); }
  }
  const layoutHere = () => (ck.raw ? sectorOrder(coachLayout(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id })) : []);
  // Zugteil je Wagen (Position → Nummer des Zugteils), leer wenn es keine Teile gibt oder nichts gemeldet ist
  const partMap = (L = layoutHere()) => { const j = ck.j; return j?.wings?.length > 1 && L.length ? partOfCars(L, coachLayout(ck.raw, { n: j.split.n, id: j.split.id }), j.wings, j.split) : new Map(); };
  // Wo steht der Zugteil w am Einstieg? «Sektor A–B · 515 003»
  function partInfo(w, L, M) {
    const C = L.filter((c) => M.get(c.pos) === w), span = sectorSpan(C);
    return [span && `Sektor ${span}`, uniq(C.map((c) => c.unit).filter(Boolean)).join(", ")].filter(Boolean).join(" · ");
  }
  async function extendTrip(j) {
    j.ext = true;
    ck.trLoading = true;
    try { const x = await extendAbroad(j, ck.st); if (x) { j.passList = x.passList; j.trLine = x.line; j.trTrip = x.trip; j.to = x.passList.at(-1).station.name; j.extended = true; } } catch { /* Schweizer Halte reichen */ }
    ck.trLoading = false;
    if (ck.j === j) { ck.P = stopsOf(j, ck.st); if (ck.step === "exit") draw(); }
  }
  async function loadTrip(j) {
    ck.trLoading = true;
    try { const t = await tripTr(j); if (t?.passList?.length > 1) { j.passList = t.passList; j.tr.line = t.line; j.tr.done = true; } }
    catch { toast("Halte konnten nicht geladen werden."); }
    ck.trLoading = false;
    if (ck.j === j) { ck.P = stopsOf(j, ck.st); if (ck.step === "exit") draw(); }
  }

  const trNote = () => html`<p class="mu" style="font-size:12px;margin:10px 2px">Fahrplan im Ausland: <a href="https://transitous.org" target="_blank" rel="noopener">Transitous</a> (<a href="${TR_SOURCES}" target="_blank" rel="noopener">Datenquellen</a>) · © OpenStreetMap</p>`;

  // ---------- Schritt 3: Ausstieg ----------
  const isOut = () => !!ck.j && !ck.manual && boardRow(ck.j).cancelled;
  const goneNote = () => (isOut() ? html`<div class="banner bad" role="alert" style="margin:0 0 12px">Dieser Zug fällt aus.</div>` : "");
  function exitStep() {
    const j = ck.j, W = j.wings || []; if (W.length) ck.P = baseP(j);
    const usual = count(mine().filter((t) => t.from_station === ck.st.name).map((t) => t.to_station)).map(([n]) => n);
    const q = (ck.exitQ || "").toLowerCase();
    const pick = (P, w) => P.map((p, i) => ({ ...p, i, w })).filter((p) => p.i && p.n && (!q || p.n.toLowerCase().includes(q)));
    const stops = pick(ck.P), LH = W.length > 1 ? layoutHere() : [], PM = partMap(LH), parts = W.map((x, w) => ({ to: x.to, at: partInfo(w, LH, PM), stops: pick(stopsOf(x, ck.st), w).filter((p) => p.i > j.split.i) }));
    const fav = [...stops, ...parts.flatMap((x) => x.stops)].filter((p) => usual.includes(p.n) || sameName(p.n, ck.hint)).sort((a, b) => (sameName(a.n, ck.hint) ? -1 : sameName(b.n, ck.hint) ? 1 : 0) || usual.indexOf(a.n) - usual.indexOf(b.n)).slice(0, 4);
    const row = (p) => html`<button class="li tap" data-x="${p.i}" ${p.w === undefined ? "" : html`data-w="${p.w}"`}><div class="grow"><b>${p.n}</b></div>${anAb(p.t, p.ab, p.z, { late: p.d })}</button>`;
    return html`${steps()}${goneNote()}<div class="row">${lineBadge(jLine(j))}<div class="grow ell"><b>${W.length ? W.map((x) => x.to).join(" / ") : j.to}</b><div class="mu">ab ${ck.st.name} ${hm(j.stop.departure, ck.st.tz)}</div></div><button class="btn q sm" data-back>Zurück</button></div>
      <div id="fzbox">${fzBox()}</div>
      <h2 style="font-size:22px;margin:14px 0 8px">Wo steigst du aus?</h2>
      <div class="search">${icon.search}<input id="xq" placeholder="Halt suchen" enterkeyhint="search" aria-label="Halt suchen" value="${ck.exitQ || ""}" autocomplete="off"></div>
      ${!q && fav.length ? html`<div class="sec">Häufig</div><div class="card list">${fav.map(row)}</div>` : ""}
      <div class="sec">${W.length > 1 ? `Bis ${j.split.n} zusammen` : "Alle Halte"}</div>
      ${!stops.length && parts.some((x) => x.stops.length) ? "" : stops.length ? html`<div class="card list ${q ? "" : `trk ${lineClass(j)}`}">${stops.map(row)}</div>` : ck.trLoading ? html`<div class="card"><div class="mu"><span class="spin"></span> Halte werden geladen …</div></div>` : html`<div class="card">${emptyBox("Keine Halte. Bitte von Hand erfassen.")}</div>`}
      ${stops.length && ck.wingP && ck.trLoading ? html`<p class="mu" style="margin:10px 2px"><span class="spin"></span> Weitere Halte werden geladen …</p>` : ""}
      ${parts.filter((x) => x.stops.length).map((x) => html`<div class="sec">${W.length > 1 ? "Zugteil nach" : "Weiter nach"} ${x.to}${x.at ? html`<div class="mu ck-part">${x.at}</div>` : ""}</div><div class="card list ${q ? "" : `trk ${lineClass(j)}`}">${x.stops.map(row)}</div>`)}
      ${j.short ? html`<p class="mu" style="margin:10px 2px">Angeschrieben ist der Zug bis ${j.to}. Die Halte nach ${j.short} fehlen im Fahrplan.</p>` : ""}
      ${j.tr || j.extended ? trNote() : ""}`;
  }
  async function chooseExit(i, fast = false, w = -1) { // fast: ohne Animation der Strecke; w: Zugteil (Flügelzug)
    const j = ck.j; if (ck.going) return; ck.going = true;
    try { if (!fast) await fillTrack(el(`.trk [data-x="${i}"]${w < 0 ? "" : `[data-w="${w}"]`}`)); } finally { ck.going = false; }
    if (ck.j !== j || ck.step !== "exit" || !main.isConnected) return; // inzwischen zurück oder weg
    ck.wing = j.wings?.[w] || null; ck.P = ck.wing ? stopsOf(ck.wing, ck.st) : baseP(j);
    ck.exit = ck.P[i]; ck.exitI = i; rideUnits(); go("confirm"); }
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

  // Wagenreihung am Einstieg (sobald die Fahrzeugsuche Daten hat): Kurzinfo pro Sektor, Leiste, Zugteile
  function fzBox() {
    if (!ck.raw) return ck.lookup === "busy" ? html`<div class="mu fz-load"><span class="spin"></span> Wagenreihung wird geladen …</div>` : "";
    const L = sectorOrder(coachLayout(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id }));
    if (L.length < 2 || !L.some((c) => c.sector)) return "";
    const M = partMap(L), W = ck.j.wings || [], sum = stripSummary(L), parts = M.size ? W.map((w, i) => ({ to: w.to, span: sectorSpan(L.filter((c) => M.get(c.pos) === i)) })).filter((g) => g.span) : trainParts(L), track = L.find((c) => c.track)?.track;
    return html`<div class="card fz-card"><div class="row"><h3 class="grow" style="margin:0">Wagenreihung</h3>${track ? html`<span class="mu">Gleis ${track}</span>` : ""}</div>
      ${sum.length ? html`<div class="fz-sum">${sum.map((t) => html`<span>${t}</span>`)}</div>` : ""}
      ${parts.length ? html`<div class="pf-parts">${parts.map((g) => html`<div><b>Sektor ${g.span || "?"}</b> → ${g.to}</div>`)}</div>` : ""}
      ${trainStrip(L, sectorBand(L), { part: (c) => W[M.get(c.pos)]?.to })}${stripLegend(L, null)}<div class="mu" style="margin-top:4px;font-size:12px">laut Plan, kann abweichen</div></div>`;
  }
  const fillFz = () => { const b = el("#fzbox"); if (b && ck.step === "exit") b.innerHTML = String(fzBox()); };

  // ---------- Fahrzeugsuche (läuft schon ab Zugwahl) ----------
  async function startLookup(j) {
    const no = realNo(j), date = zurichDate(j.stop.departure), seq = ++lookupSeq;
    const known = evuOf(j.operator); ck.evu = known || "SBBP";
    if (j.tr) { ck.lookup = "abroad"; return; } // Formationsdaten gibt es offen nur für die Schweiz
    if (!no || modeOf(j.category) !== "rail") { ck.lookup = "none"; return; } // Fahrzeugdaten gibt es nur für Züge
    // Bekannter Betreiber ohne Formationsdaten (z. B. BOB, RBS): gar nicht fragen
    if (!known && j.operator && !/^\d+$/.test(j.operator)) { ck.lookup = "none"; return; }
    ck.lookup = "busy";
    try {
      // Betreiber unbekannt (OJP liefert ihn oft nicht): nacheinander die grossen Normalspur-EVU probieren
      let r = null, err = null;
      // SOB: Einige Züge laufen dort unter der SBB, darum danach auch dort fragen
      for (const evu of known === "SOB" ? ["SOB", "SBBP"] : known ? [known] : ["SBBP", "BLSP", "SOB", "THURBO"]) {
        try { r = await formation({ evu, date, train: no }); err = null; } catch (e) { err = e; r = null; }
        if (seq !== lookupSeq) return;
        if (r && (r.units.length || r.coaches)) { ck.evu = evu; break; }
      }
      if (!r && err) throw err;
      ck.raw = r.raw; ck.found = { units: r.units, coaches: r.coaches }; ck.units = r.units; ck.coaches = r.coaches;
      rideUnits(); ck.lookup = ck.units.length || ck.coaches ? "ok" : "none";
    } catch (e) { if (seq === lookupSeq) ck.lookup = /HTTP 502/.test(e?.message) ? "none" : "fail"; } // 502: Dienst hat für diesen Zug keine Formation
    if (ck.step === "confirm") fillVehicles();
    fillFz();
  }

  // ---------- Schritt 4: Bestätigen ----------
  function confirm() {
    if (ck.manual) return manualForm();
    const j = ck.j, x = ck.exit, dep = j.stop.departure, arr = x.t, km = ((j.tr?.line || j.trLine) && cutLine(j.tr?.line || j.trLine, ck.P.slice(0, ck.exitI + 1))?.km) || pathKm(ck.P.slice(0, ck.exitI + 1));
    const pts = previewPoints({ category: j.category, km, dep, arr });
    const min = arr && dep ? Math.round((new Date(arr) - new Date(dep)) / 6e4) : 0;
    return html`<div class="ck-fill">${steps()}${goneNote()}<div class="card"><div class="row" style="margin-bottom:12px">${lineBadge(jLine(j))}<span class="mu grow" style="text-align:right">${duration(min)} · ${km} km</span></div>
        <div class="od big ${lineClass(j)}"><span class="rail"><i></i><i></i></span><span class="ell">${ck.st.name}</span><span class="t">${hm(dep, ck.st.tz)}</span><span class="ell">${x.n}</span><span class="t">${hm(arr, x.z)}</span></div>
        <div class="tags"><span class="tag pt">≈ ${pts} ${pts === 1 ? "Punkt" : "Punkte"}</span>${j.stop.platform ? html`<span class="tag">Gleis ${j.stop.platform}</span>` : ""}${x.d > 0 || j.stop.delay > 0 ? html`<span class="tag">${delayText(Math.max(x.d || 0, j.stop.delay || 0))}</span>` : ""}</div></div>
      <div id="tkbox"></div><div class="card" id="veh"></div>
      <div class="card"><details id="more"><summary style="font-weight:600;cursor:pointer">Mehr Angaben (optional)</summary>${extra()}</details></div>
      ${sendBar("Einchecken")}</div>`;
  }
  // Unten im Daumenbereich angeheftet: Sichtbarkeit und Senden
  const sendBar = (label) => html`<div class="ck-gap"></div><div class="ck-send"><label class="ck-priv" for="d-priv"><span class="grow"><b>Nur für mich sichtbar</b><span class="mu">Nicht im Feed der anderen</span></span><input type="checkbox" id="d-priv" class="sw" role="switch"></label>
      ${!ck.manual && trwlLinked() ? html`<label class="ck-priv" for="d-trwl"><span class="grow"><b>Auch bei Träwelling</b><span class="mu">Gleicher Zug, gleiche Sichtbarkeit</span></span><input type="checkbox" id="d-trwl" class="sw" role="switch" ${mirrorOn() ? "checked" : ""}></label>` : ""}
      <button class="btn" data-send ${ck.sending ? "disabled" : ""}>${ck.sending ? "Wird gesendet …" : label}</button></div>`;
  const extra = () => html`<label class="f">Notiz</label><input id="d-note" maxlength="300" placeholder="Erlebnis, Sitzplatz …">
    <div class="row"><div class="grow"><label class="f">Wagen</label><input id="d-wagon" maxlength="20"></div><div class="grow"><label class="f">Klasse</label><select id="d-class"><option value="">–</option><option>1. Klasse</option><option>2. Klasse</option></select></div></div>
    <div class="row"><div class="grow"><label class="f" for="d-ticket-s">Billett</label>${ticketField("", { id: "d-ticket", more: ck.manual ? [] : suggested(rideNow()).map((x) => x.p.name), trip: ck.manual ? null : rideNow() })}</div><div class="grow"><label class="f">Preis CHF (nur du)</label><input id="d-price" type="number" min="0" step="0.05" inputmode="decimal"></div></div>
    <label class="chk"><input type="checkbox" id="d-checked">Ticket wurde kontrolliert</label>`;

  // Wagen in der Reihung antippen: Wagen (Nummer), Klasse und Fahrzeug für die Sammlung ausfüllen
  function pickCar(pos) {
    const c = coachLayout(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id }).find((x) => x.pos === pos); if (!c) return;
    ck.wpos = pos;
    const w = el("#d-wagon"); if (w) w.value = c.nr || "";
    const k = el("#d-class"); if (k && (c.cls === "1" || c.cls === "2")) k.value = `${c.cls}. Klasse`;
    remember(w); remember(k);
    if (c.unit && ck.units.includes(c.unit)) ck.picked = new Set([c.unit]);
    fillVehicles();
  }

  // Fahrzeug aus einer Liste wählen (fleetpick.js); Bahn des Betreibers zuerst
  // Eigene Billette, die für diese Fahrt gelten: sichtbar zum Antippen, das passende ist schon gewählt
  const rideNow = () => ({ id: 0, dep: ck.j.stop.departure, traveled_on: localDate(ck.j.stop.departure, ck.st.tz), stops: ck.P.slice(0, ck.exitI + 1), details: {} });
  function setTicket(name, cls = "") {
    const i = el("#d-ticket"), s = el("#d-ticket-s"), k = el("#d-class"); if (!i || !s) return;
    if (name && ![...s.options].some((o) => o.value === name)) s.add(new Option(name, name), 1);
    s.value = name; i.value = name; i.hidden = true; if (k && cls && !k.value) k.value = cls;
  }
  function fillTickets(first = false) {
    const b = el("#tkbox"); if (!b || ck.manual || !S.passesOk) return;
    const L = suggested(rideNow()); if (first && L[0]?.auto) setTicket(L[0].p.name, L[0].p.class);
    const now = el("#d-ticket")?.value || "", chip = (n, l, on) => html`<button type="button" class="chip ${on ? "on" : ""}" aria-pressed="${String(on)}" data-tkset="${n}">${l}</button>`;
    b.innerHTML = String(L.length || abroad(rideNow()) ? html`<div class="card"><h3>Billett</h3>${L.length ? html`<div class="chips">${L.map(({ p }) => chip(p.name, p.name, now === p.name))}${chip("", "Anderes", !L.some((x) => x.p.name === now))}</div>` : ""}<button type="button" class="btn ${L.length ? "q" : "s"} sm" data-tknew>${L.length ? "Neues Billett erfassen" : "Billett gekauft? Hier erfassen"}</button></div>` : "");
  }
  const opNow = () => (ck.manual ? el("#mop")?.value : ck.j?.operator) || "";
  const typedNrs = () => nrsOf(el("#nr")?.value ?? [...ck.picked].join(","), opNow());
  function fleetBox() { if (ck.ser === null) ck.ser = fleetDefault(opNow()); return fleetPick(opNow(), ck.ser, ck.picked); }

  function fillVehicles() {
    const v = el("#veh"); if (!v) return;
    const nr = html`${fleetBox()}<label class="f" for="nr">Oder Nummer eintippen (mit Komma)</label><input id="nr" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="z. B. 502 015, 502 004" value="${[...ck.picked].join(", ")}">`;
    if (ck.manual) { v.innerHTML = String(html`<h3>Fahrzeug</h3>${nr}`); return; }
    const busy = ck.lookup === "busy";
    const LW = layoutHere(), wsel = LW.find((c) => c.pos === ck.wpos) || null;
    const M = partMap(LW), W = ck.j?.wings || [], me = W.indexOf(ck.wing), other = (c) => me >= 0 && M.has(c.pos) && M.get(c.pos) !== me; // Wagen im anderen Zugteil
    const mineAt = me >= 0 ? partInfo(me, LW, M) : "";
    const pick = LW.length > 1 ? html`<h3>In welchem Wagen sitzt du?</h3><div class="mu">Antippen füllt Wagen, Klasse und Fahrzeug aus.</div>
      ${mineAt ? html`<div class="pf-parts"><div><b>Dein Zugteil nach ${ck.wing.to}:</b> ${mineAt}</div></div>` : ""}
      ${trainStrip(LW, sectorBand(LW), { mine: wsel, isShort: other, part: (c) => W[M.get(c.pos)]?.to })}${wsel && other(wsel) ? html`<div class="bad" role="alert" style="margin-top:8px">Dieser Wagen fährt nach ${W[M.get(wsel.pos)].to}, nicht nach ${ck.exit.n}.</div>` : ""}${wsel ? html`<div class="fz-picked">${wsel.nr ? `Wagen ${wsel.nr}` : `${wsel.pos}. Fahrzeug`} · ${clsText(wsel)} · Sektor ${sectorSpan([wsel]) || "?"}${wsel.unit ? ` · ${wsel.unit}` : ""} <button type="button" class="btn q sm" data-wpos="0">Wechseln</button></div>` : ""}<hr class="fz-hr">` : "";
    v.innerHTML = String(html`${pick}<h3>Fahrzeug</h3>${busy ? html`<div class="mu"><span class="spin"></span> Suche Fahrzeuge …</div>` : ""}
      ${ck.units.length ? html`<div class="mu" style="margin-bottom:8px">${ck.units.length > 1 ? "In welchem sitzt du? Nur das zählt für deine Sammlung." : "Gefunden:"}</div>
        <div class="chips">${ck.units.map((n) => html`<button class="chip ${ck.picked.has(n) ? "on" : ""}" data-u="${n}">${n}</button>`)}<button class="chip ${ck.units.length > 1 && !ck.picked.size ? "on" : ""}" data-u="">Weiss nicht</button></div>
        ${typeFor([...ck.picked], ck.j?.operator) ? html`<div class="mu" style="margin-top:8px">${typeFor([...ck.picked], ck.j.operator)}</div>` : ""}` :
        !busy ? html`<div class="mu">${ck.lookup === "fail" ? "Fahrzeugsuche gerade nicht möglich." : ck.lookup === "abroad" ? "Fahrzeugsuche gibt es nur für Züge in der Schweiz. Nummer gern von Hand eintragen." : ck.coaches ? "Nur Wagen gemeldet, kein Triebfahrzeug." : "Keine Formationsdaten für diesen Zug."}</div>` : ""}
      <details id="nrfix" class="ck-fix" ${(ck.nrOpen ?? (!busy && !ck.units.length)) ? "open" : ""}><summary>${ck.units.length ? "Nummer fehlt oder falsch?" : "Fahrzeug aus Liste wählen"}</summary>${nr}</details>`);
  }

  function manualForm() {
    return html`<div class="ck-fill"><div class="card"><h3>Fahrt von Hand</h3><label class="f">Von</label><input id="mfrom" required value="${ck.st?.name || ""}"><label class="f">Nach</label><input id="mto" required>
      <label class="f">Datum</label><input id="mdate" type="date" value="${zurichDate()}" required>
      <label class="f">Verkehrsmittel</label><select id="mmode">${PICK.concat("metro").map((k) => html`<option value="${k}">${MODES[k].label}</option>`)}</select>
      <label class="f">Zug- oder Liniennummer</label><input id="mzug" autocapitalize="characters" autocorrect="off" spellcheck="false">
      <label class="f">Betreiber</label><input id="mop" list="oplist" maxlength="40" autocomplete="off" placeholder="z. B. SBB"><datalist id="oplist">${operatorChoices(mine().map((x) => x.operator)).map((o) => html`<option value="${o}">`)}</datalist><p class="mu">Von Hand erfasste Fahrten geben keine Punkte.</p></div>
      <div class="card"><div id="veh"></div></div><div class="card">${extra()}</div><button class="btn g" data-back>Abbrechen</button>${sendBar("Speichern")}</div>`;
  }

  // sent: laufender Check-in bei Träwelling (Nummer oder null). Der wird mit zurückgenommen.
  async function undo(id, sent) {
    const { error } = await sb.from("trips").delete().eq("id", id); if (error) return toast(error.message);
    await load().catch(() => {}); if (/#\/(live|fahrt)\//.test(location.hash)) location.hash = "#/";
    let tid = null;
    try { tid = await sent; if (tid) await deleteStatus(tid); } catch { return toast("Check-in gelöscht. Bei Träwelling hat es nicht geklappt, bitte dort selber löschen."); }
    toast(tid ? "Check-in gelöscht, auch bei Träwelling" : "Check-in gelöscht");
  }
  async function send(btn, fast = false) { // fast: mit einem Tipp ab der Tafel, darum mit «Rückgängig»
    const g = (i) => el("#" + i)?.value?.trim() ?? "";
    const toTrwl = !ck.manual && !!el("#d-trwl")?.checked;
    const my = ck, label = btn.textContent; // my: dieser Check-in, auch wenn man inzwischen woanders ist
    if (my.sending) return;
    const again = !my.manual && !my.cid && [...mine(), ...pending().map((q) => q.row || {})].some((t) => t.dep && Date.parse(t.dep) === Date.parse(my.j.stop.departure) && t.train === trainNo(my.j) && t.from_station === my.st.name);
    if (again && !(await confirmSheet("Schon eingecheckt", "Diese Fahrt hast du schon erfasst.", "Nochmals einchecken"))) return;
    if (isOut() && !(await confirmSheet("Zug fällt aus", "Laut Fahrplan fährt dieser Zug heute nicht. Trotzdem einchecken?", "Trotzdem einchecken"))) return;
    my.sending = true; my.cid ||= newId(); btn.disabled = true; btn.textContent = "Wird gesendet …";
    const here = () => ck === my && main.isConnected; // noch auf der Check-in-Seite?
    try {
      let row;
      const common = { client_id: my.cid, rider: S.name, note: g("d-note"), delay_min: ck.manual ? 0 : Math.max(0, +ck.exit?.d || +ck.j?.stop.delay || 0), is_private: !!el("#d-priv")?.checked,
        details: buildDetails({ wagon: g("d-wagon"), class: g("d-class"), ticket: g("d-ticket"), checked: !!el("#d-checked")?.checked }) };
      const nrs = g("nr").split(",").map((x) => normNr(x, g("mop") || ck.j?.operator)).filter(Boolean);
      if (ck.manual) {
        const f = g("mfrom"), t = g("mto"), d = g("mdate"); if (!f || !t || !d) return toast("Von, Nach und Datum ausfüllen.");
        let s = [{ n: f, c: null }, { n: t, c: null }];
        try { s = await Promise.all([f, t].map(async (n) => { const x = (await searchStations(n))[0]; return x ? { n: x.name, c: [x.coordinate.x, x.coordinate.y] } : { n, c: null }; })); } catch { /* ohne Koordinaten */ }
        row = { ...common, from_station: s[0].n, to_station: s[1].n, stops: s, km: pathKm(s), traveled_on: d, train: g("mzug"), vehicle_numbers: nrs, vehicle_type: typeFor(nrs, g("mop")), operator: g("mop"), category: CODE[g("mmode")] ?? "" };
      } else {
        const j = ck.j, stops = ck.P.slice(0, ck.exitI + 1).filter((p) => p.n || p.c).map((p, i, A) => ({ n: p.n, c: p.c, t: p.t || null, ...(p.ab && i < A.length - 1 ? { ab: p.ab } : {}), ...(p.z ? { z: p.z } : {}) }));
        row = { ...common, from_station: ck.st.name, to_station: ck.exit.n, stops, km: pathKm(stops), dep: j.stop.departure, arr: ck.exit.t || null, operator: j.operator || "", category: j.category || "",
          previous_id: prevId(), traveled_on: localDate(j.stop.departure, ck.st.tz), train: trainNo(j), vehicle_numbers: nrs, vehicle_type: typeFor(nrs, j.operator) };
        if (lineNo(j) && lineNo(j) !== row.train) row.details = { ...row.details, line: lineNo(j) }; // Linie («S7»), wenn die Zugnummer sie nicht enthält
        if (j.ojp?.j && j.ojp?.d) row.details = { ...row.details, ojp: { j: j.ojp.j, d: j.ojp.d } }; // für den genauen Streckenverlauf
        const o2 = ck.wing?.j.ojp; if (o2?.j && o2.d && o2.j !== j.ojp?.j) row.details = { ...row.details, ojp2: { j: o2.j, d: o2.d, n: j.split.n } }; // Zug ab dem Trennbahnhof n (Live-Daten)
        if (ck.lookup === "ok" && realNo(j)) row.details = { ...row.details, fz: { evu: ck.evu, no: realNo(j), date: zurichDate(j.stop.departure) } }; // Wagenreihung später (Live-Seite)
        if (ck.wpos) row.details = { ...row.details, wpos: ck.wpos }; // gewählter Wagen (Position), auch ohne Wagennummer
        if (j.tr) { // Ausland (Transitous): Laufweg der Quelle übernehmen, wenn er echt ist; sonst rechnet die App die Linie wie gewohnt
          row.details = { ...row.details, tr: { trip: j.tr.trip } };
          const c = cutLine(j.tr.line, stops);
          if (c) { row.route = c.line; row.km = c.km; row.details.rv = ROUTE_VERSION; row.details.rs = "tr"; }
        } else if (j.extended && j.trLine) { // Zug ins Ausland: vorläufig der Laufweg aus Transitous; die App ersetzt den Schweizer Teil danach durch den SBB-Verlauf
          const c = cutLine(j.trLine, stops);
          if (c) { row.route = c.line; row.km = c.km; row.details = { ...row.details, rs: "trx" }; }
        }
        if (j.extended && j.trTrip) { // für die Live-Verspätung im Ausland
          row.details = { ...row.details, tr: { ...row.details?.tr, trip: j.trTrip } };
        }
      }
      const q = doubt(row, again ? [] : [...mine(), ...pending().map((x) => x.row || {})]);
      if (q && !(await confirmSheet(...q, "Trotzdem speichern", "Zurück"))) return;
      const r = await insertTrip(row, g("d-price"), toTrwl), plan = ck.plan;
      let sent = null; const back = fast ? { label: "Rückgängig", fn: () => undo(r.id, sent) } : undefined;
      if (plan && r.id) await legDone(plan.id, plan.i, r.id); // gespeicherte Reise: Abschnitt ist eingecheckt (vor dem Neuladen)
      if (row.route && row.details?.rs === "tr" && r.id) import("../api.js").then((m) => m.harvestRoute(r.id));
      if (r.queued) { const h = here(); if (ck === my) reset(); emit(); toast("Kein Netz: Check-in ist vorgemerkt und wird später gesendet."); if (h) location.hash = "#/"; return; }
      // Fahrt läuft gerade oder beginnt in der nächsten Stunde: gleich auf die Live-Seite; Nachgetragenes auf die Fahrt-Seite
      const dep = Date.parse(row.dep), live = !ck.manual && !!row.arr && (isActive({ ...row, id: r.id }) || (dep > Date.now() && dep - Date.now() <= 60 * 6e4));
      if (!r.priceError) try { navigator.vibrate?.([30, 40, 30]); } catch { /* nicht erlaubt */ }
      let h = here(); const big = h && btn.matches("[data-send]");
      if (big) { await doneButton(btn, String(icon.check)); h = here(); } // erst der Haken, dann neu zeichnen
      if (r.priceError) toast("Fahrt gespeichert, Preis nicht: " + r.priceError);
      else { toast(r.points ? `Eingecheckt · ${r.points} ${r.points === 1 ? "Punkt" : "Punkte"}` : "Gespeichert", back); }
      if (toTrwl && r.id) sent = toTraewelling(row, r.id, back); // erst nach der Meldung oben, sonst überschreibt sie jene von Träwelling; läuft im Hintergrund, meldet sich mit einer kurzen Nachricht
      left = h; if (ck === my) reset(); // left: diese Seite geht, nicht mehr neu zeichnen
      load().catch(() => {}); // die Fahrt ist gespeichert und schon in der Liste; das Neuladen darf scheitern
      if (!h) { emit(); return; }
      if (big) growFrom(btn);
      const run = live && mine().find((t) => t.id !== r.id && isActive(t)); // noch in der vorherigen Fahrt: deren Live-Seite (die neue wird erst nach der Ankunft live)
      location.hash = run ? "#/live/" + run.id : (live ? "#/live/" : "#/fahrt/") + r.id;
      // Einmal fragen, ob der Standort während der Fahrt geteilt werden darf
      if (live && !row.is_private && !shareAsked() && navigator.geolocation) { await sleep(700); setShare(await confirmSheet("Standort während der Fahrt teilen?", "Die anderen Mitglieder sehen dich dann auf der Karte, solange du eingecheckt bist und die App offen ist. Nie bei privaten Fahrten. Du kannst das in den Einstellungen jederzeit ändern.", "Ja, teilen", "Nein")); }
    } catch (e) { toast(/violates|constraint|relation|column/i.test(e.message) ? "Speichern hat nicht geklappt. Versuch es nochmals." : e.message || "Fehler beim Speichern"); }
    finally { my.sending = false; const b = ck === my && el("[data-send]"); if (b) { b.disabled = false; b.textContent = label; } }
  }

  // ---------- Zeichnen ----------
  function draw() {
    if (!main?.isConnected) return;
    if (ck.step === "board" && !ck.st && !ck.locating) ck.step = "start";
    const keep = document.activeElement?.id, val = document.activeElement?.value;
    main.innerHTML = String({ start, board, exit: exitStep, confirm }[ck.step]());
    if (ck.step === "confirm") { fillVehicles(); refill(); fillTickets(!ck.f?.["d-ticket"]); }
    if (ck.step === "start") bindSearch();
    if (keep && el("#" + keep) && ["xq", "q"].includes(keep)) { const i = el("#" + keep); i.focus(); i.setSelectionRange(val.length, val.length); }
    else if (desk()) { // PC: gleich lostippen bzw. mit Enter/Pfeiltasten weiter
      if (ck.step === "start") el("#q")?.focus();
      else if (ck.step === "exit") el("#xq")?.focus();
      else if (ck.step === "board") el("[data-j]")?.focus({ preventScroll: true });
    }
  }
  // Eingetipptes beim Bestätigen merken (auch Notiz und Schalter): Wer nochmals zurückgeht, verliert nichts
  function remember(t) { if (ck.step === "confirm" && /^d-/.test(t?.id || "") && t.id !== "d-ticket-s") (ck.f ||= {})[t.id] = t.type === "checkbox" ? t.checked : t.value; }
  function refill() {
    for (const [id, v] of Object.entries(ck.f || {})) {
      const i = el("#" + id); if (!i) continue;
      if (id === "d-ticket") setTicket(v); else if (i.type === "checkbox") i.checked = v; else i.value = v;
      if (v && i.closest("#more")) el("#more").open = true;
    }
  }
  const desk = () => matchMedia("(hover: hover) and (pointer: fine)").matches;
  function bindSearch() {
    const q = el("#q"); if (!q) return;
    let seq = 0;
    q.onkeydown = (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const first = el("[data-hit]");
      if (first) first.click(); else if (q.value.trim().length >= 2) pick(q.value.trim());
    };
    halteLoad();
    const show = (L) => {
      const hits = el("#hits"); if (!hits) return;
      if (!L.length) { hits.innerHTML = ""; return; }
      hits.className = "list card"; hits.innerHTML = String(L.map((x, i) => html`<button class="li tap" data-hit="${i}"><b class="grow">${x.name}</b>${x.code ? html`<span class="tag">${x.code}</span>` : ""}${x.country ? html`<span class="tag">${x.country}</span>` : ""}</button>`));
      hits.querySelectorAll("button").forEach((b) => (b.onclick = () => setStation(L[b.dataset.hit])));
    };
    const ask = debounce(async (k, v) => {
      if (k !== seq) return;
      try { const R = await searchStations(v); if (k === seq) show(mergeHalte(halteNow(v), R).slice(0, 7)); }
      catch { if (k === seq) toast("Bahnhofsuche geht gerade nicht."); }
    }, 250);
    q.oninput = () => { // Schweizer Bahnhöfe sofort vom Gerät, Haltestellen und Ausland kommen vom Dienst dazu
      const k = ++seq, v = q.value.trim(), L = v.length < 2 ? [] : halteNow(v);
      if (L.length || v.length < 2) show(L);
      if (v.length >= 2) ask(k, v);
    };
  }

  // Standort suchen und gleich die Tafel des nächsten Bahnhofs zeigen; weitere Bahnhöfe in der Nähe als Chips.
  // auto: beim Öffnen von selbst (dann ist die Tafel der Anfang des Check-ins).
  function locate(auto = false) {
    const seq = ++gpsSeq;
    ck.err = null;
    if (!navigator.geolocation) { ck.err = { k: "gps", nogeo: true }; go("start"); return; }
    Object.assign(ck, { locating: true, ride: null, st: null, board: null, near: [], group: [], boardSt: null, narrow: false, auto, hint: ck.to || null, filter: ck.to ? "hint" : "alle" });
    go("board");
    navigator.geolocation.getCurrentPosition(async (p) => {
      if (seq !== gpsSeq) return;
      let L = null;
      try { L = (await nearbyStations(p.coords.latitude, p.coords.longitude)).slice(0, 6); } catch { /* unten */ }
      if (seq !== gpsSeq) return;
      ck.locating = false;
      if (!L?.length) { ck.err = { k: !L && offline() ? "offline" : "near" }; go("start"); return; }
      ck.near = L; ck.group = nearGroup(L); ck.st = L[0]; draw(); loadBoard(); // alle Halte bis 300 m auf einer Tafel
      if (!ck.when) rideStart(p, ck.rideManual); ck.rideManual = false;
    }, (e) => { if (seq !== gpsSeq) return; ck.locating = false; ck.err = { k: "gps", code: e?.code }; go("start"); }, { timeout: 10000, maximumAge: 60000 });
  }
  const cancelGps = () => { gpsSeq++; ck.locating = false; };

  // ---------- Fahrt erkennen (schon im Zug, Tram oder Bus) ----------
  // Beim Standort für die Tafel läuft das GPS noch bis 25 s weiter. Bewegt man sich (ab 18 km/h), werden die Fahrten rund um die Position
  // gesucht (Transitous) und oben als «Du fährst wohl mit …» angeboten. Von Hand («Schon unterwegs?»): nach höchstens 12 s auch ohne Bewegung.
  const smp = (p) => ({ lat: p.coords.latitude, lon: p.coords.longitude, t: p.timestamp || Date.now(), speed: p.coords.speed ?? NaN, acc: p.coords.accuracy || 0 });
  function stopRide() { if (rideWatch != null) navigator.geolocation?.clearWatch(rideWatch); rideWatch = null; clearTimeout(rideTimer); rideTimer = null; }
  function rideStart(p0, manual = false) {
    stopRide();
    if (!navigator.geolocation) return;
    const seq = ++rideSeq, t0 = Date.now(), S = p0 ? [smp(p0)] : [];
    if (manual) { ck.ride = { busy: true }; draw(); }
    let done = false;
    const finish = async () => {
      if (done) return; done = true; stopRide();
      if (!S.length) { if (manual && seq === rideSeq) { ck.ride = { cands: [], manual }; draw(); } return; }
      const last = S[S.length - 1];
      let C = [];
      try { C = rideCandidates(await ridesNear(last.lat, last.lon), S).slice(0, 3); } catch { if (manual && seq === rideSeq) { ck.ride = { cands: [], err: true, manual }; draw(); } return; }
      if (seq !== rideSeq || !main?.isConnected || ck.step !== "board") return;
      if (!C.length && !manual) return; // still: nichts gefunden, die Tafel genügt
      ck.ride = { cands: C, sure: sure(C), manual }; draw();
    };
    const check = () => { if (moving(S) || (manual && S.length >= 3 && Date.now() - t0 > 4e3)) finish(); };
    rideWatch = navigator.geolocation.watchPosition((p) => { if (seq !== rideSeq) return; S.push(smp(p)); check(); }, (e) => { if (e?.code !== 1) return; if (manual) finish(); else stopRide(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    rideTimer = setTimeout(() => (manual ? finish() : (stopRide(), done = true)), manual ? 12e3 : 25e3);
    check();
  }
  const rideBadge = (c) => { const l = /^[A-Za-z]{1,5}\s*\d/.test(c.line) ? parseLine(c.line) : parseLine(c.line, "", c.mode); return lineBadge({ category: l.category, line: l.number || l.trainNumber || c.line }); };
  // Karte oben auf der Tafel
  function rideCard() {
    const r = ck.ride; if (!r) return "";
    const close = html`<button class="btn q sm" data-rideno aria-label="Schliessen">${icon.x}</button>`;
    if (r.busy) return html`<div class="card ck-ride" role="status"><div class="row"><span class="spin"></span><div class="grow"><b>Suche deine Fahrt …</b><div class="mu">GPS, dauert bis 12 Sekunden</div></div>${close}</div></div>`;
    if (!r.cands?.length) return html`<div class="card ck-ride" role="status"><div class="row"><div class="grow"><b>${r.err ? "Fahrtsuche geht gerade nicht" : "Keine Fahrt erkannt"}</b><div class="mu">${r.err ? "Bitte unten die Abfahrt wählen." : "Wähl unten die Abfahrt, mit «eben abgefahren» auch Züge der letzten 15 Minuten."}</div></div>${close}</div></div>`;
    if (r.stops) { // Einstieg wählen
      const c = r.cands[r.pick];
      return html`<div class="card ck-ride"><div class="row">${rideBadge(c)}<div class="grow"><b>Wo bist du eingestiegen?</b></div>${close}</div>
        <div class="list" style="margin-top:6px">${r.stops.map((x, i) => html`<button class="li tap" data-rideat="${i}"><div class="grow ell"><b>${x.n}</b>${r.tip === i ? html` <span class="tag">Vorschlag</span>` : ""}</div><span class="mu">${hm(x.dep, x.tz || "Europe/Zurich")}</span></button>`)}</div></div>`;
    }
    if (r.loading) return html`<div class="card ck-ride" role="status"><div class="row"><span class="spin"></span><div class="grow"><b>Halte werden geladen …</b></div>${close}</div></div>`;
    return html`<div class="card ck-ride"><div class="row"><div class="grow"><b>${r.sure ? "Du fährst wohl mit" : "Fährst du mit einer dieser Fahrten?"}</b></div>${close}</div>
      <div class="list" style="margin-top:6px">${(r.sure ? r.cands.slice(0, 1) : r.cands).map((c, i) => html`<button class="li tap" data-ride="${i}">${rideBadge(c)}<div class="grow ell"><b>${c.from} → ${c.to}</b><div class="mu">${c.lag > 1 ? `etwa ${c.lag} Min. später als geplant` : "nach Fahrplan"}</div></div><span class="chev">›</span></button>`)}</div>
      <div class="mu" style="font-size:12px;margin-top:6px">Erkannt aus GPS und Fahrplan von <a href="https://transitous.org" target="_blank" rel="noopener">Transitous</a> (<a href="${TR_SOURCES}" target="_blank" rel="noopener">Datenquellen</a>)</div></div>`;
  }
  // Fahrt gewählt: Halte bis hier laden, dann den Einstieg wählen (Vorschlag: Ankunft der letzten eigenen Fahrt oder Start der gespeicherten Reise)
  async function ridePick(i) {
    const r = ck.ride, c = r?.cands?.[i]; if (!c) return;
    r.pick = i; r.loading = true; draw();
    let stops = [];
    try { stops = boardings(await trTrip(c.trip), c.from); } catch { /* unten */ }
    if (ck.ride !== r) return;
    r.loading = false;
    if (!stops.length) { ck.ride = { cands: [], err: true }; draw(); return; }
    const last = transfer(), key = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
    const tip = last ? stops.findIndex((x) => key(x.n) === key(last.to_station)) : -1;
    if (stops.length === 1) return rideAt(c, stops[0]);
    r.stops = stops; r.tip = tip >= 0 ? tip : null; draw();
  }
  // Einstieg gewählt: Tafel dieses Halts zur Abfahrtszeit, den Zug darauf wählen; weiter wie gewohnt mit dem Ausstieg
  async function rideAt(c, x) {
    stopRide(); ck.ride = null;
    ck.when = localInput(Date.parse(x.dep) - 6e4, x.tz || undefined);
    await setStation({ id: x.id, name: x.n, coordinate: x.c ? { type: "WGS84", x: x.c[0], y: x.c[1] } : null, tz: x.tz });
    if (!main.isConnected || ck.step !== "board") return;
    const j = matchLeg(ck.board, { dep: x.dep, name: c.line });
    if (!j) { toast("Fahrt nicht auf der Tafel gefunden. Bitte wählen."); return; }
    chooseJourney(j);
  }
  // Zur Suche (Start): Verkehrsmittel, Zeit und Ziel bleiben
  function toSearch() { cancelGps(); stopRide(); Object.assign(ck, { ride: null, st: null, board: [], near: [], group: [], boardSt: null, prev: null, auto: false, err: ck.step === "start" ? ck.err : null }); go("start"); const q = el("#q"); q?.focus(); q?.scrollIntoView({ block: "center" }); }

  function back() { if (ck.step === "confirm" && !ck.manual) go("exit"); else if (ck.step === "exit") go("board"); else { cancelGps(); stopRide(); const m = ck.mode; reset(); ck.mode = m; go("start"); } }

  // Tastatur: ↑/↓ zwischen Suchfeld und Einträgen der Liste, Enter wählt (Knöpfe), Esc geht einen Schritt zurück
  function onKey(e) {
    if (!main?.isConnected || document.querySelector(".sheet-bg") || e.altKey || e.ctrlKey || e.metaKey) return;
    const a = document.activeElement;
    if (e.key === "Escape") {
      if (ck.step === "start") { const q = el("#q"); if (q?.value) { q.value = ""; el("#hits").innerHTML = ""; q.focus(); } return; }
      e.preventDefault(); back(); return;
    }
    if (e.key === "Enter" && a?.id === "fl-nr") { e.preventDefault(); el("[data-flnr]")?.click(); return; }
    if (e.key === "Enter" && a?.id === "xq") { e.preventDefault(); el("[data-x]")?.click(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const inField = a && (a.tagName === "INPUT" || a.tagName === "SELECT" || a.tagName === "TEXTAREA");
    if (inField && !["q", "xq"].includes(a.id)) return;
    const items = [...main.querySelectorAll("#q, #xq, .li.tap, [data-hit]")].filter((x) => x.offsetParent);
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(a), n = e.key === "ArrowDown" ? (i < 0 ? 0 : Math.min(i + 1, items.length - 1)) : Math.max(i - 1, 0);
    items[n].focus(); items[n].scrollIntoView({ block: "nearest" });
  }

  return {
    title: opts.board ? "Abfahrten" : "Einchecken", noQueue: false,
    busy: () => ck.step === "confirm", // beim Bestätigen nicht im Hintergrund neu laden
    refresh() { if (!left && ck.step === "start" && !el("#q")?.value && !el("#late")?.open) draw(); }, // Zuletzt/Umsteigen nachladen, ohne Eingaben zu löschen
    html: () => html`<div class="stack" id="ck"></div>`,
    mount(m) {
      main = m;
      m.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const d = b.dataset;
        if (d.tkset !== undefined) { setTicket(d.tkset, suggested(rideNow()).find((x) => x.p.name === d.tkset)?.p.class); remember(el("#d-ticket")); fillTickets(); }
        else if (d.tknew !== undefined) editPass(null, { day: rideNow().traveled_on, done: (p) => { if (el("#tkbox") && suggested(rideNow()).some((x) => x.p.id === p.id)) setTicket(p.name, p.class); fillTickets(); } });
        else if (d.gps !== undefined) locate(false);
        else if (d.find !== undefined || d.change !== undefined) toSearch();
        else if (d.retry !== undefined) { if (ck.st) { ck.err = null; loadBoard(); } else if (ck.err?.name) pick(ck.err.name, ck.err.hint); else locate(ck.auto); }
        else if (d.st) pick(d.st, d.hint);
        else if (d.near) { ck.st = ck.near[+d.near]; ck.group = []; ck.boardSt = null; ck.err = null; loadBoard(); }
        else if (d.ridefind !== undefined) { if (ck.step === "board" && ck.near.length && !ck.locating) { navigator.geolocation?.getCurrentPosition((p) => rideStart(p, true), () => rideStart(null, true), { timeout: 10000, maximumAge: 5000 }); ck.ride = { busy: true }; draw(); } else { ck.rideManual = true; locate(false); } }
        else if (d.rideno !== undefined) { stopRide(); rideSeq++; ck.ride = null; draw(); }
        else if (d.ride !== undefined) ridePick(+d.ride);
        else if (d.rideat !== undefined) { const r = ck.ride; if (r?.stops) rideAt(r.cands[r.pick], r.stops[+d.rideat]); }
        else if (d.nearall !== undefined) { ck.group = nearGroup(ck.near); ck.st = ck.group[0]; ck.boardSt = null; ck.err = null; loadBoard(); }
        else if (d.transfer) { const t = S.trips.find((t) => t.id == d.transfer); ck.prev = t.id; ck.when = t.arr ? localInput(t.arr, arrTz(t)) : ""; ck.to = ""; ck.hint = null; ck.whenOpen = false; ck.err = null; if (d.walk) ck.mode = "rail"; pick(d.walk || t.to_station); }
        else if (d.manual !== undefined) { cancelGps(); ck.manual = true; go("confirm"); }
        else if (d.back !== undefined) back();
        else if (d.gostep) go(d.gostep);
        else if (d.latef !== undefined) { ck.late = true; toSearch(); el("#late")?.scrollIntoView({ block: "start" }); el("#qdate")?.focus({ preventScroll: true }); }
        else if (d.quick !== undefined) quick(ck.board[+d.quick], d.to);
        else if (d.j !== undefined) chooseJourney(ck.board[+d.j]);
        else if (d.x) chooseExit(+d.x, false, +(d.w ?? -1));
        else if (d.mode) { // nur filtern, die Tafel hat alles; sind es zu wenige dieser Art (grosser Bahnhof), nur diese Art neu laden
          ck.mode = d.mode; ck.filter = ck.filter === "hint" ? "hint" : "alle";
          const few = d.mode !== "all" && (ck.board || []).filter((j) => (modeOf(j.category) === "metro" ? "tram" : modeOf(j.category)) === d.mode).length < 8;
          if (ck.st && (few || (d.mode === "all" && ck.narrow))) { ck.narrow = d.mode !== "all"; loadBoard(); } else draw();
        }
        else if (d.filter) { ck.filter = d.filter; draw(); }
        else if (d.whent !== undefined) { ck.whenOpen = !ck.whenOpen; draw(); }
        else if (d.gone !== undefined) { ck.showGone = !ck.showGone; draw(); }
        else if (d.now !== undefined) { ck.when = ""; loadBoard(); }
        else if (d.shift) { ck.when = shiftInput(ck.when || localInput(Date.now(), ck.st?.tz), +d.shift); loadBoard(); }
        else if (d.car !== undefined && ck.step === "confirm") pickCar(+d.car);
        else if (d.wpos !== undefined) { ck.wpos = 0; fillVehicles(); }
        else if (d.flnr !== undefined) { const n = busNr(FLEET[+ck.ser], el("#fl-nr")?.value); if (n) { ck.picked = new Set([...typedNrs().filter((x) => x !== n), n]); ck.nrOpen = true; fillVehicles(); } else el("#fl-nr")?.focus(); }
        else if (d.fl) { ck.picked = new Set(toggleNr(typedNrs(), d.fl)); ck.nrOpen = true; fillVehicles(); }
        else if (d.u !== undefined) { if (!d.u) ck.picked = new Set(); else ck.picked.has(d.u) ? ck.picked.delete(d.u) : ck.picked.add(d.u); fillVehicles(); }
        else if (d.send !== undefined) send(b);
      });
      m.addEventListener("toggle", (e) => { if (e.target.id === "nrfix") ck.nrOpen = e.target.open; }, true);
      m.addEventListener("input", (e) => { remember(e.target); if (e.target.id === "qto") { ck.to = e.target.value.trim(); ck.late = true; } if (e.target.id === "xq") { ck.exitQ = e.target.value; const pos = e.target.selectionStart; draw(); const i = el("#xq"); i?.focus(); i?.setSelectionRange(pos, pos); } });
      m.addEventListener("change", (e) => {
        remember(e.target); if (e.target.id === "d-ticket-s" || e.target.id === "d-ticket") setTimeout(() => { remember(el("#d-ticket")); fillTickets(); });
        const id = e.target.id;
        if (id === "qdate" || id === "qtime") { ck.when = joinWhen(el("#qdate").value, el("#qtime").value); ck.late = ck.whenOpen = true; } // Nachtragen: Zeitwahl auf der Tafel offen
        if (id === "fl-ser") { ck.picked = new Set(typedNrs()); ck.ser = e.target.value; ck.nrOpen = true; fillVehicles(); }
        if (id === "mop" && ck.manual) { ck.picked = new Set(typedNrs()); ck.ser = null; fillVehicles(); }
        if (id === "wdate" || id === "wtime") { ck.when = joinWhen(el("#wdate").value, el("#wtime").value, ck.st?.tz); loadBoard(); }
      });
      document.addEventListener("keydown", onKey);
      umLoad().then((ch) => ch && main.isConnected && this.refresh?.()); // Fusswege für «Weiter mit dem Zug»
      // Von der Live-Seite (Anschluss gewählt): Abfahrt gleich auswählen
      let pre = null; try { pre = JSON.parse(sessionStorage.getItem("komp-ck") || "null"); sessionStorage.removeItem("komp-ck"); } catch { /* privat */ }
      const late = sessionStorage.getItem("komposition-open-late");
      if (late && !preStation) reset(); // «Nachtragen» beginnt immer beim Suchschritt, auch wenn noch eine Tafel offen war
      if (pre && preStation && pre.st === preStation) {
        reset(); ck.prev = pre.prev ?? null; ck.when = pre.when || ""; if (pre.mode && MODES[pre.mode]) ck.mode = pre.mode;
        if (pre.leg) { // gespeicherte Reise: Zug auf der Tafel suchen, Ausstieg wählen, dann bleibt nur «Einchecken»
          ck.plan = { id: pre.plan, i: pre.i }; ck.to = pre.leg.to.n;
          const f = pre.leg.from, plan = ck.plan;
          (f.id ? setStation({ id: f.id, name: f.n, coordinate: f.c ? { type: "WGS84", x: f.c[0], y: f.c[1] } : null }, { hint: pre.leg.to.n }) : pick(preStation, pre.leg.to.n)).then(() => {
            if (!main.isConnected || ck.step !== "board") return;
            ck.plan = plan;
            const j = matchLeg(ck.board, pre.leg);
            if (!j) { toast("Zug nicht auf der Tafel gefunden. Bitte wählen."); return; }
            chooseJourney(j);
            const key = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, ""), exact = ck.P.findIndex((p, k) => k > 0 && key(p.n) === key(pre.leg.to.n));
            const x = exact > 0 ? exact : ck.P.findIndex((p, k) => k > 0 && sameName(p.n, pre.leg.to.n));
            if (x > 0) return chooseExit(x);
            ck.wingP?.then(() => { // Flügelzug: Ausstieg nach dem Trennbahnhof
              if (ck.j !== j || ck.step !== "exit" || !main.isConnected) return;
              for (const [w, W] of (j.wings || []).entries()) { const k = stopsOf(W, ck.st).findIndex((p, k) => k > 0 && key(p.n) === key(pre.leg.to.n)); if (k > 0) return chooseExit(k, false, w); }
            });
          });
        } else
        pick(preStation).then(() => { const j = (ck.board || []).find((j) => j.stop?.departure === pre.dep && j.name === pre.name) || (ck.board || []).find((j) => j.stop?.departure === pre.dep && j.to === pre.to); if (j && main.isConnected && ck.step === "board") chooseJourney(j); });
      } else if (preStation) { reset(); pick(preStation); }
      // Handy (und #/abfahrten): gleich die Tafel des nächsten Bahnhofs. PC mit Maus und Tastatur: Suche (N, /), Standort per Knopf.
      // Die Tafel, die von selbst kam, wird beim nächsten Öffnen neu gesucht (man ist inzwischen vielleicht woanders).
      else if (!late && (ck.step === "start" || (ck.step === "board" && (opts.board || ck.auto))) && (opts.board || !desk())) locate(true);
      else { draw(); syncLayer(); if (ck.step === "board" && ck.st && !ck.when && Date.now() - ck.at > 6e4) loadBoard(true); }
      if (late) { sessionStorage.removeItem("komposition-open-late"); const d = el("#late"); if (d) { d.open = true; el("#qdate")?.focus(); } }
      // Tafel «ab jetzt» alle 30 s still aktualisieren
      const iv = setInterval(() => { if (!document.hidden && main.isConnected && ck.step === "board" && ck.st && !ck.when && ck.board) loadBoard(true); }, 30e3);
      // Störungen für die Tafel (Hinweis oben, beim betroffenen Zug): laden und neu zeichnen, wenn sich etwas ändert
      let sxSeen = null;
      const sxTick = () => sxLoad().then((L) => { if (L !== sxSeen && main.isConnected && ck.step === "board") { sxSeen = L; draw(); } else sxSeen = L; });
      sxTick(); const ivSx = setInterval(() => !document.hidden && sxTick(), 60e3);
      const off = () => { stopRide(); clearInterval(iv); clearInterval(ivSx); document.removeEventListener("keydown", onKey); };
      return off;
    },
  };
}

// Fahrt auch bei Träwelling einchecken; die Träwelling-ID wird gespeichert (der Umzug überspringt sie dann)
async function toTraewelling(row, id, back) {
  const m = await sendTrip(row, id);
  if (!m.ok) { toast({ there: "Träwelling: Du bist dort zur gleichen Zeit schon eingecheckt.", nostation: "Träwelling: Haltestelle dort nicht gefunden. Bitte dort von Hand einchecken.", logout: "Träwelling: Verbindung abgelaufen. Bitte in den Einstellungen neu verbinden." }[m.why]
    || "Träwelling: Einchecken hat nicht geklappt. Die App versucht es beim nächsten Öffnen nochmals.", back); return null; }
  toast(m.how === "eigen" ? "Bei Träwelling als eigene Fahrt eingecheckt (Zug dort nicht gefunden)" : "Auch bei Träwelling eingecheckt", back);
  return m.id || null;
}
