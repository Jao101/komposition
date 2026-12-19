import { searchStations, nearbyStations, stationboard, stopsOf, formation, source, tripTr, extendAbroad, realTargets } from "../api.js";
import { isTr, cutLine, TR_SOURCES } from "../lib/transitous.js";
import { ROUTE_VERSION } from "../lib/linecalc.js";
import { S, mine, insertTrip } from "../store.js";
import { buildDetails } from "../lib/tags.js";
import { html, count, debounce, uniq } from "../lib/util.js";
import { hm, zurichDate, zurichLocalInput, duration, num, localDate, localInput, shiftInput, arrTz } from "../lib/format.js";
import { pathKm } from "../lib/geo.js";
import { typeFor, unitsOnRide, evuOf, realNo, normNr } from "../lib/types.js";
import { previewPoints } from "../lib/points.js";
import { MODES, PICK, CODE, modeOf } from "../lib/modes.js";
import { lineBadge, delayText, toast, emptyBox, icon, pushLayer, dropLayer } from "../ui.js";

// Datum und Zeit aus zwei Feldern: nur Zeit = heute; nur Datum = jetzige Uhrzeit; beides leer = jetzt
const joinWhen = (d, t, tz) => (!d && !t ? "" : `${d || localDate(Date.now(), tz)}T${t || localInput(Date.now(), tz).slice(11, 16)}`); // tz: Ortszeit des Bahnhofs

// Zustand des laufenden Check-ins (bleibt beim Hin- und Herwechseln der Tabs erhalten)
let ck = { mode: "rail", step: "start", st: null, board: [], filter: "alle", when: "", to: "", j: null, P: [], exit: null, units: [], coaches: 0, picked: new Set(), lookup: "idle", manual: false, prev: null };
const reset = () => (ck = { mode: "rail", step: "start", st: null, board: [], filter: "alle", when: "", to: "", j: null, P: [], exit: null, units: [], coaches: 0, picked: new Set(), lookup: "idle", manual: false, prev: null });

const EVU = [["SBBP", "SBB"], ["BLSP", "BLS"], ["SOB", "SOB"], ["THURBO", "Thurbo"], ["RhB", "RhB"], ["ZB", "zb"], ["TPF", "TPF"], ["TRN", "TRN"], ["MBC", "MBC"], ["OeBB", "ÖBB"], ["VDBB", "DB"]];
// Nummer für die Anzeige: Liniennummer aus dem Namen (IC 61, S5); Fernzüge ohne Liniennummer (EC, RJX, NJ) bekommen die Zugnummer
const trainNo = (j) => { const m = (j.name || "").match(/\d+/) || String(j.trainNumber || "").match(/\d+/); return m ? String(+m[0]) : ""; };
// Für die Zugformation zählt die echte Zugnummer (IC 61 fährt z. B. als Zug 861)
const kind = (c) => { c = String(c).toUpperCase(); return ["IC", "ICE", "EC", "TGV", "RJ", "RJX", "NJ"].includes(c) ? "fern" : ["IR", "IRE", "RE", "PE"].includes(c) ? "regio" : c.startsWith("S") ? "s" : "andere"; };

export function checkinView(preStation) {
  let main;
  // Android-Zurück: geht einen Check-in-Schritt zurück statt die Seite zu verlassen (ein Verlaufseintrag, solange nicht am Start)
  let layer = null;
  const onCheckin = () => main?.isConnected && (location.hash || "").startsWith("#/checkin");
  const syncLayer = () => {
    if (ck.step !== "start" && !layer && onCheckin()) layer = pushLayer(() => { layer = null; if (onCheckin()) back(); });
    else if (ck.step === "start" && layer) { const l = layer; layer = null; dropLayer(l); }
  };
  const go = (step) => { ck.step = step; draw(); window.scrollTo(0, 0); syncLayer(); };
  const el = (s) => main.querySelector(s);

  // ---------- Schritt 1: Start ----------
  function start() {
    const my = mine(), last = my.filter((t) => t.arr).sort((a, b) => +new Date(b.arr) - +new Date(a.arr))[0];
    const fresh = last && Date.now() - new Date(last.arr) < 3 * 36e5 && Date.now() - new Date(last.arr) > -36e5;
    const recent = count(my.flatMap((t) => [t.from_station, t.to_station])).slice(0, 8).map(([n]) => n);
    const routes = count(my.map((t) => `${t.from_station}→${t.to_station}`)).slice(0, 3);
    return html`${fresh ? html`<button class="card btn-card" data-transfer="${last.id}" style="width:100%;text-align:left;border:2px solid var(--ac)"><div class="mu">Umsteigen</div><b>Weiter ab ${last.to_station}</b></button>` : ""}
      <div class="card"><div class="row ck-find"><div class="search grow">${icon.search}<input id="q" placeholder="Bahnhof suchen" autocomplete="off" enterkeyhint="search" aria-label="Bahnhof suchen"></div><button class="btn s sm" data-gps title="Abfahrten in meiner Nähe">📍 In der Nähe</button></div>
        <a class="btn g sm" href="#/abfahrten" style="margin-top:8px">🕒 Live-Abfahrtstafel hier</a>
        <div id="hits" class="list" style="margin-top:8px"></div>
        ${recent.length ? html`<div class="chips" style="margin-top:10px">${recent.map((n) => html`<button class="chip" data-st="${n}">${n}</button>`)}</div>` : ""}
        <div class="chips scroll" style="margin-top:12px">${PICK.map((k) => html`<button class="chip ${ck.mode === k ? "on" : ""}" data-mode="${k}">${MODES[k].icon} ${MODES[k].label}</button>`)}</div>
        <div class="mu kbd-hint">Tipp: <kbd>/</kbd> sucht, <kbd>↑</kbd> <kbd>↓</kbd> und <kbd>Enter</kbd> wählen, <kbd>Esc</kbd> geht zurück.</div></div>
      ${routes.length ? html`<div><div class="sec">Meine Strecken</div><div class="card list">${routes.map(([r]) => { const [a, b] = r.split("→"); return html`<button class="li tap" data-st="${a}" data-hint="${b}"><div class="grow"><b>${a}</b> → ${b}</div><span class="chev">›</span></button>`; })}</div></div>` : ""}
      <div class="card"><details id="late" ${ck.when || ck.to ? "open" : ""}><summary style="font-weight:600;cursor:pointer">Fahrt nachtragen (anderes Datum, Ziel)</summary>
          <div class="row"><div class="grow"><label class="f" for="qdate">Datum (leer = heute)</label><input id="qdate" type="date" value="${ck.when.slice(0, 10)}"></div><div class="grow"><label class="f" for="qtime">Zeit</label><input id="qtime" type="time" value="${ck.when.slice(11, 16)}"></div></div>
          <label class="f" for="qto">Nach (optional)</label><input id="qto" enterkeyhint="search" placeholder="z. B. Zürich HB" value="${ck.to}" autocomplete="off" maxlength="60">
          <p class="mu" style="margin:8px 0 0">Dann Bahnhof wählen: du siehst die Abfahrten zu dieser Zeit, Züge die im Ziel halten stehen zuoberst. Nachträglich gibt es nur 1 Punkt. Der Fahrplan reicht etwa 7 Tage zurück, ältere Fahrten gehen nur von Hand.</p></details></div>
      <button class="btn g" data-manual>Fahrt von Hand erfassen</button>`;
  }

  async function pick(stOrName, hint) {
    ck.hint = hint || ck.to || null; ck.filter = ck.hint ? "hint" : "alle"; ck.prev = ck.prev;
    let st = stOrName;
    try { if (typeof st === "string") { const L = await searchStations(st); st = L[0]; if (!st) throw 0; } } catch { return toast("Bahnhof nicht gefunden."); }
    ck.st = st; go("board"); await loadBoard();
  }
  async function loadBoard() {
    ck.board = null; draw();
    try { ck.board = await stationboard(ck.st.id, ck.when, MODES[ck.mode].api, ck.st.tz); } catch { ck.board = []; toast("Abfahrten konnten nicht geladen werden."); }
    if (ck.filter === "hint" && !ck.board.some(hintMatch)) ck.filter = "alle"; // kein Zug hält im Ziel: alles zeigen
    draw();
    if (!isTr(ck.st.id) && ck.mode === "rail" && ck.board.length) fixTargets(ck.board);
  }
  // Schweizer Tafel: Züge ins Ausland zeigen oft nur den Grenzbahnhof als Ziel. Echtes Ziel aus Transitous nachtragen.
  async function fixTargets(B) {
    let T = [];
    try { T = await realTargets(B, ck.st); } catch { return; }
    if (ck.board !== B) return; // inzwischen andere Tafel
    let n = 0;
    T.forEach((t, i) => { if (t && B[i]) { B[i].toCH = B[i].toCH || B[i].to; B[i].to = t; n++; } });
    if (n && ck.step === "board") draw();
  }

  // Schrittanzeige oben (Abfahrt → Ausstieg → Bestätigen); erledigte Schritte sind anklickbar
  const steps = () => { const k = ["board", "exit", "confirm"], at = k.indexOf(ck.step); return html`<ol class="steps">${[["board", "Abfahrt"], ["exit", "Ausstieg"], ["confirm", "Bestätigen"]].map(([s, l], i) => html`<li class="${i === at ? "on" : i < at ? "done" : ""}">${i < at ? html`<button data-gostep="${s}">${i + 1}. ${l}</button>` : html`<span>${i + 1}. ${l}</span>`}</li>`)}</ol>`; };
  const whenText = (w) => w ? `ab ${w.slice(8, 10)}.${w.slice(5, 7)}.${w.slice(0, 4)} ${w.slice(11, 16)}` : "ab jetzt";

  // ---------- Schritt 2: Abfahrten ----------
  function board() {
    const L = (ck.board || []).filter((j) => ck.filter === "alle" || (ck.filter === "hint" ? hintMatch(j) : kind(j.category) === ck.filter));
    const kinds = uniq((ck.board || []).map((j) => kind(j.category)));
    return html`${steps()}<div class="row"><div class="grow"><h2 style="font-size:22px">${ck.st.name}</h2><div class="mu">${whenText(ck.when)}</div></div><button class="chip" data-back>Anderer Bahnhof</button></div>
      <div class="row ck-when" style="margin:12px 0;flex-wrap:wrap"><button class="chip" data-shift="-30">−30 min</button><button class="chip ${ck.when ? "" : "on"}" data-now>Jetzt</button><button class="chip" data-shift="30">+30 min</button><input id="wdate" type="date" value="${ck.when.slice(0, 10)}" aria-label="Datum"><input id="wtime" type="time" value="${ck.when.slice(11, 16)}" aria-label="Zeit"></div>
      ${source.fallback ? html`<div class="mu" style="margin-bottom:10px">Ersatz-Fahrplan von search.ch (der übliche Dienst ist gerade nicht erreichbar).</div>` : ""}
      ${old7() ? html`<div class="card" style="margin-bottom:10px">Der Fahrplan-Dienst liefert nur etwa die letzten 7 Tage. Für ältere Fahrten nimm <b>«Fahrt von Hand erfassen»</b> (ganz unten auf dem Startbildschirm).</div>` : ""}
      ${(kinds.length > 1 && ck.mode === "rail") || (ck.hint && (ck.board || []).some(hintMatch)) ? html`<div class="chips scroll" style="margin-bottom:10px">${[["alle", "Alle"], ["hint", "Hält in " + hintName()], ["fern", "Fernverkehr"], ["regio", "Regio"], ["s", "S-Bahn"], ["andere", "Andere"]].filter(([k]) => k === "alle" || (k === "hint" ? ck.hint && (ck.board || []).some(hintMatch) : kinds.includes(k))).map(([k, l]) => html`<button class="chip ${ck.filter === k ? "on" : ""}" data-filter="${k}">${l}</button>`)}</div>` : ""}
      ${ck.board === null ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>` :
        L.length ? html`<div class="card list">${L.map((j) => html`<button class="li tap" data-j="${ck.board.indexOf(j)}">${lineBadge({ category: j.category, line: j.number && !/^\d{3,}$/.test(j.number) ? j.number : !j.number && kind(j.category) === "fern" ? trainNo(j) : "" })}<div class="grow ell"><b>${j.to}</b><div class="mu">Gleis ${j.stop.platform || "–"}${j.toCH ? " · über " + j.toCH : ""}${load2(j)}${hintMatch(j) ? " · hält in " + hintName() : ""}</div></div><div class="right"><b>${hm(j.stop.departure, ck.st.tz)}</b><div class="mu">${j.stop.delay > 0 ? html`<span class="bad">+${j.stop.delay}'</span>` : ""}</div></div></button>`)}</div>` : html`<div class="card">${emptyBox("🤷", "Keine Züge gefunden.")}</div>`}
      ${isTr(ck.st.id) ? trNote() : ""}`;
  }
  const old7 = () => ck.when && Date.now() - new Date(ck.when) > 7 * 864e5;
  const load2 = (j) => { const c = j.stop?.prognosis?.capacity2nd; return c >= 1 && c <= 3 ? " · " + ["wenig besetzt", "mittel besetzt", "stark besetzt"][c - 1] : ""; };
  const sameName = (a, b) => !!a && !!b && String(a).toLowerCase().includes(String(b).toLowerCase());
  const hintName = () => { for (const j of ck.board || []) { const p = (j.passList || []).slice(1).find((p) => sameName(p.station?.name, ck.hint)); if (p) return p.station.name; } return ck.hint; };
  const hintMatch = (j) => !!ck.hint && (j.passList || []).slice(1).some((p) => sameName(p.station?.name, ck.hint));

  function chooseJourney(j) {
    ck.j = j; ck.P = stopsOf(j, ck.st); ck.exit = null; ck.units = []; ck.coaches = 0; ck.found = null; ck.raw = null; ck.picked = new Set(); ck.lookup = "idle"; ck.exitQ = "";
    startLookup(j);
    if (j.tr && !j.tr.done) loadTrip(j); // Ausland: Halte und Laufweg erst jetzt laden
    else if (!j.tr && !j.ext && modeOf(j.category) === "rail" && !/^S/i.test(j.category || "")) extendTrip(j); // Zug ab der Schweiz: Halte im Ausland ergänzen
    go("exit");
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
  function exitStep() {
    const j = ck.j, usual = count(mine().filter((t) => t.from_station === ck.st.name).map((t) => t.to_station)).map(([n]) => n);
    const q = (ck.exitQ || "").toLowerCase();
    const stops = ck.P.map((p, i) => ({ ...p, i })).filter((p) => p.i && p.n && (!q || p.n.toLowerCase().includes(q)));
    const fav = stops.filter((p) => usual.includes(p.n) || sameName(p.n, ck.hint)).sort((a, b) => (sameName(a.n, ck.hint) ? -1 : sameName(b.n, ck.hint) ? 1 : 0) || usual.indexOf(a.n) - usual.indexOf(b.n)).slice(0, 4);
    const row = (p) => html`<button class="li tap" data-x="${p.i}"><div class="grow"><b>${p.n}</b></div><span class="mu">${p.t ? hm(p.t, p.z) : ""}${p.d > 0 ? html` <span class="bad">+${p.d}'</span>` : ""}</span></button>`;
    return html`${steps()}<div class="row">${lineBadge(j)}<div class="grow ell"><b>${j.to}</b><div class="mu">ab ${ck.st.name} ${hm(j.stop.departure, ck.st.tz)}</div></div><button class="chip" data-back>Zurück</button></div>
      <h2 style="font-size:22px;margin:14px 0 8px">Wo steigst du aus?</h2>
      <div class="search">${icon.search}<input id="xq" placeholder="Halt suchen" enterkeyhint="search" aria-label="Halt suchen" value="${ck.exitQ || ""}" autocomplete="off"></div>
      ${!q && fav.length ? html`<div class="sec">Häufig</div><div class="card list">${fav.map(row)}</div>` : ""}
      <div class="sec">Alle Halte</div>
      ${stops.length ? html`<div class="card list">${stops.map(row)}</div>` : ck.trLoading ? html`<div class="card"><div class="mu"><span class="spin"></span> Halte werden geladen …</div></div>` : html`<div class="card">${emptyBox("🤷", "Keine Halte. Bitte von Hand erfassen.")}</div>`}
      ${j.tr || j.extended ? trNote() : ""}`;
  }
  function chooseExit(i) { ck.exit = ck.P[i]; ck.exitI = i; rideUnits(); go("confirm"); }
  // Nur Fahrzeuge, die zwischen Ein- und Ausstieg im Zug sind
  function rideUnits() {
    if (!ck.found) return;
    const r = unitsOnRide(ck.raw, { n: ck.P[0]?.n || ck.st?.name, id: ck.st?.id }, ck.exit && { n: ck.exit.n }) || ck.found;
    const keep = [...ck.picked].filter((n) => r.units.includes(n));
    ck.units = r.units; ck.coaches = r.coaches;
    ck.picked = new Set(r.units.length === 1 ? r.units : keep);
  }

  // ---------- Fahrzeugsuche (läuft schon ab Zugwahl) ----------
  async function startLookup(j) {
    const no = realNo(j), date = zurichDate(j.stop.departure), seq = (ck.seq = (ck.seq || 0) + 1);
    const known = evuOf(j.operator); ck.evu = known || "SBBP";
    if (j.tr) { ck.lookup = "abroad"; return; } // Formationsdaten gibt es offen nur für die Schweiz
    if (!no || modeOf(j.category) !== "rail") { ck.lookup = "none"; return; } // Fahrzeugdaten gibt es nur für Züge
    // Bekannter Betreiber ohne Formationsdaten (z. B. BOB, RBS): gar nicht fragen
    if (!known && j.operator && !/^\d+$/.test(j.operator)) { ck.lookup = "none"; return; }
    ck.lookup = "busy";
    try {
      // Betreiber unbekannt (OJP liefert ihn oft nicht): nacheinander die grossen Normalspur-EVU probieren
      let r = null, err = null;
      for (const evu of known ? [known] : ["SBBP", "BLSP", "SOB", "THURBO"]) {
        try { r = await formation({ evu, date, train: no }); err = null; } catch (e) { err = e; r = null; }
        if (seq !== ck.seq) return;
        if (r && (r.units.length || r.coaches)) { ck.evu = evu; break; }
      }
      if (!r && err) throw err;
      ck.raw = r.raw; ck.found = { units: r.units, coaches: r.coaches }; ck.units = r.units; ck.coaches = r.coaches;
      rideUnits(); ck.lookup = ck.units.length || ck.coaches ? "ok" : "none";
    } catch (e) { if (seq === ck.seq) ck.lookup = /HTTP 502/.test(e?.message) ? "none" : "fail"; } // 502: Dienst hat für diesen Zug keine Formation
    if (ck.step === "confirm") fillVehicles();
  }

  // ---------- Schritt 4: Bestätigen ----------
  function confirm() {
    if (ck.manual) return manualForm();
    const j = ck.j, x = ck.exit, dep = j.stop.departure, arr = x.t, km = ((j.tr?.line || j.trLine) && cutLine(j.tr?.line || j.trLine, ck.P.slice(0, ck.exitI + 1))?.km) || pathKm(ck.P.slice(0, ck.exitI + 1));
    const pts = previewPoints({ category: j.category, km, dep, arr });
    const ev = S.events.find((e) => e.starts_on <= zurichDate(dep) && e.ends_on >= zurichDate(dep));
    const min = arr && dep ? Math.round((new Date(arr) - new Date(dep)) / 6e4) : 0;
    return html`${steps()}<div class="card"><div class="row">${lineBadge(j)}<b class="grow ell">${ck.st.name} → ${x.n}</b></div>
        <div class="times row" style="margin-top:8px"><b>${hm(dep, ck.st.tz)}</b><span class="mu grow" style="text-align:center">${duration(min)} · ${km} km</span><b>${hm(arr, x.z)}</b></div>
        <div class="tags"><span class="tag pt">≈ ${pts} Punkte</span>${j.stop.platform ? html`<span class="tag">Gleis ${j.stop.platform}</span>` : ""}${x.d > 0 || j.stop.delay > 0 ? html`<span class="tag">${delayText(Math.max(x.d || 0, j.stop.delay || 0))}</span>` : ""}</div></div>
      <div class="card" id="veh"></div>
      <div class="card"><details id="more"><summary style="font-weight:600;cursor:pointer">Mehr Angaben (optional)</summary>${extra(ev)}</details></div>
      <button class="btn" data-send>Einchecken</button><button class="btn g" data-back>Zurück</button>`;
  }
  const extra = (ev) => html`<label class="f">Notiz</label><input id="d-note" maxlength="300" placeholder="Erlebnis, Sitzplatz …">
    <div class="row"><div class="grow"><label class="f">Wagen</label><input id="d-wagon" maxlength="20"></div><div class="grow"><label class="f">Sitzplatz</label><input id="d-seat" maxlength="20"></div></div>
    <label class="f">Klasse</label><select id="d-class"><option value="">–</option><option>1. Klasse</option><option>2. Klasse</option></select>
    <div class="row"><div class="grow"><label class="f">Ticket</label><input id="d-ticket" maxlength="60" placeholder="GA, Halbtax …"></div><div class="grow"><label class="f">Preis CHF (nur du)</label><input id="d-price" type="number" min="0" step="0.05" inputmode="decimal"></div></div>
    <label class="f">Tags (mit Komma)</label><input id="d-tags" maxlength="120" placeholder="pendeln, nachtzug …">
    <label class="chk"><input type="checkbox" id="d-checked">Ticket wurde kontrolliert</label>
    <label class="f">Verspätung (Min.)</label><input id="d-delay" type="number" min="0" inputmode="numeric" value="${Math.max(0, +ck.exit?.d || +ck.j?.stop.delay || 0)}">
    <label class="f">Event</label><select id="d-event"><option value="">Kein Event</option>${S.events.map((e) => html`<option value="${e.id}" ${ev && e.id === ev.id ? "selected" : ""}>${e.name}</option>`)}</select>
    <label class="chk"><input type="checkbox" id="d-priv">Nur für mich sichtbar</label>`;

  function fillVehicles() {
    const v = el("#veh"); if (!v) return;
    const busy = ck.lookup === "busy";
    v.innerHTML = String(html`<h3>Fahrzeug</h3>${busy ? html`<div class="mu"><span class="spin"></span> Suche Fahrzeuge …</div>` : ""}
      ${ck.units.length ? html`<div class="mu" style="margin-bottom:8px">${ck.units.length > 1 ? "In welchem sitzt du? Nur das zählt für deine Sammlung." : "Gefunden:"}</div>
        <div class="chips">${ck.units.map((n) => html`<button class="chip ${ck.picked.has(n) ? "on" : ""}" data-u="${n}">${n}</button>`)}<button class="chip ${ck.units.length > 1 && !ck.picked.size ? "on" : ""}" data-u="">Weiss nicht</button></div>
        ${typeFor([...ck.picked], ck.j?.operator) ? html`<div class="mu" style="margin-top:8px">${typeFor([...ck.picked], ck.j.operator)}</div>` : ""}` :
        !busy ? html`<div class="mu">${ck.lookup === "fail" ? "Fahrzeugsuche gerade nicht möglich." : ck.lookup === "abroad" ? "Fahrzeugsuche gibt es nur für Züge in der Schweiz. Nummer gern von Hand eintragen." : ck.coaches ? "Nur Wagen gemeldet, kein Triebfahrzeug." : "Keine Formationsdaten für diesen Zug."}</div>` : ""}
      ${ck.raw ? html`<button type="button" class="btn g" data-raw style="padding:4px 0;text-align:left;font-size:13px">Rohdaten der Fahrzeugsuche kopieren (falls etwas nicht stimmt)</button>` : ""}
      <label class="f">Fahrzeugnummern von Hand (mit Komma)</label><input id="nr" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="z. B. 502 015, 502 004" value="${[...ck.picked].join(", ")}">`);
  }

  function manualForm() {
    return html`<div class="card"><h3>Fahrt von Hand</h3><label class="f">Von</label><input id="mfrom" required><label class="f">Nach</label><input id="mto" required>
      <label class="f">Datum</label><input id="mdate" type="date" value="${zurichDate()}" required>
      <label class="f">Verkehrsmittel</label><select id="mmode">${PICK.concat("metro").map((k) => html`<option value="${k}">${MODES[k].icon} ${MODES[k].label}</option>`)}</select>
      <label class="f">Zug- oder Liniennummer</label><input id="mzug" autocapitalize="characters" autocorrect="off" spellcheck="false"><p class="mu">Von Hand erfasste Fahrten geben keine Punkte.</p></div>
      <div class="card"><div id="veh"></div></div><div class="card">${extra(null)}</div><button class="btn" data-send>Speichern</button><button class="btn g" data-back>Abbrechen</button>`;
  }

  async function send(btn) {
    const g = (i) => el("#" + i)?.value?.trim() ?? "";
    btn.disabled = true;
    try {
      let row;
      const common = { rider: S.name, note: g("d-note"), delay_min: Math.max(0, parseInt(g("d-delay")) || 0), is_private: !!el("#d-priv")?.checked, event_id: +g("d-event") || null,
        details: buildDetails({ wagon: g("d-wagon"), seat: g("d-seat"), class: g("d-class"), ticket: g("d-ticket"), tags: g("d-tags"), checked: !!el("#d-checked")?.checked }) };
      const nrs = g("nr").split(",").map(normNr).filter(Boolean);
      if (ck.manual) {
        const f = g("mfrom"), t = g("mto"), d = g("mdate"); if (!f || !t || !d) return toast("Von, Nach und Datum ausfüllen.");
        let s = [{ n: f, c: null }, { n: t, c: null }];
        try { s = await Promise.all([f, t].map(async (n) => { const x = (await searchStations(n))[0]; return x ? { n: x.name, c: [x.coordinate.x, x.coordinate.y] } : { n, c: null }; })); } catch { /* ohne Koordinaten */ }
        row = { ...common, from_station: s[0].n, to_station: s[1].n, stops: s, km: pathKm(s), traveled_on: d, train: g("mzug"), vehicle_numbers: nrs, vehicle_type: typeFor(nrs, ""), operator: "", category: CODE[g("mmode")] ?? "" };
      } else {
        const j = ck.j, stops = ck.P.slice(0, ck.exitI + 1).filter((p) => p.n || p.c).map((p) => ({ n: p.n, c: p.c, t: p.t || null, ...(p.z ? { z: p.z } : {}) }));
        row = { ...common, from_station: ck.st.name, to_station: ck.exit.n, stops, km: pathKm(stops), dep: j.stop.departure, arr: ck.exit.t || null, operator: j.operator || "", category: j.category || "",
          previous_id: ck.prev, traveled_on: localDate(j.stop.departure, ck.st.tz), train: trainNo(j), vehicle_numbers: nrs, vehicle_type: typeFor(nrs, j.operator) };
        if (j.ojp?.j && j.ojp?.d) row.details = { ...row.details, ojp: { j: j.ojp.j, d: j.ojp.d } }; // für den genauen Streckenverlauf
        if (ck.lookup === "ok" && realNo(j)) row.details = { ...row.details, fz: { evu: ck.evu, no: realNo(j), date: zurichDate(j.stop.departure) } }; // Wagenreihung später (Live-Seite)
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
      const r = await insertTrip(row, g("d-price"));
      if (row.route && row.details?.rs === "tr" && r.id) import("../api.js").then((m) => m.harvestRoute(r.id));
      if (r.queued) { reset(); toast("Kein Netz: Check-in ist vorgemerkt und wird später gesendet."); location.hash = "#/"; return; }
      if (r.priceError) toast("Fahrt gespeichert, Preis nicht: " + r.priceError);
      else { toast(r.points ? `Eingecheckt ✓ +${r.points} Punkte` : "Gespeichert ✓"); try { navigator.vibrate?.([30, 40, 30]); } catch { /* nicht erlaubt */ } }
      reset(); const { load } = await import("../store.js"); await load(); location.hash = "#/fahrt/" + r.id;
    } catch (e) { toast(e.message || "Fehler beim Speichern"); }
    finally { btn.disabled = false; }
  }

  // ---------- Zeichnen ----------
  function draw() {
    if (!main?.isConnected) return;
    const keep = document.activeElement?.id, val = document.activeElement?.value;
    main.innerHTML = String({ start, board, exit: exitStep, confirm }[ck.step]());
    if (ck.step === "confirm") fillVehicles();
    if (ck.step === "start") bindSearch();
    if (keep && el("#" + keep) && ["xq", "q"].includes(keep)) { const i = el("#" + keep); i.focus(); i.setSelectionRange(val.length, val.length); }
    else if (desk()) { // PC: gleich lostippen bzw. mit Enter/Pfeiltasten weiter
      if (ck.step === "start") el("#q")?.focus();
      else if (ck.step === "exit") el("#xq")?.focus();
      else if (ck.step === "board") el("[data-j]")?.focus({ preventScroll: true });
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
    q.oninput = debounce(async () => {
      const k = ++seq, v = q.value.trim(), hits = el("#hits");
      if (v.length < 2) { hits.innerHTML = ""; return; }
      try {
        const L = (await searchStations(v)).slice(0, 6); if (k !== seq) return;
        hits.className = "list card"; hits.innerHTML = String(L.map((x, i) => html`<button class="li tap" data-hit="${i}"><b class="grow">${x.name}</b>${x.country ? html`<span class="tag">${x.country}</span>` : ""}</button>`));
        hits.querySelectorAll("button").forEach((b) => (b.onclick = () => { ck.hint = ck.to || null; ck.filter = ck.hint ? "hint" : "alle"; ck.st = L[b.dataset.hit]; go("board"); loadBoard(); }));
      } catch { toast("Bahnhofsuche geht gerade nicht."); }
    }, 250);
  }

  async function gps(btn) {
    if (!navigator.geolocation) return toast("Dein Browser kann keinen Standort liefern.");
    btn.textContent = "Suche Standort …";
    navigator.geolocation.getCurrentPosition(async (p) => {
      try {
        const L = (await nearbyStations(p.coords.latitude, p.coords.longitude)).slice(0, 4);
        if (!L.length) throw 0;
        ck.hint = ck.to || null; ck.filter = ck.hint ? "hint" : "alle";
        if (L.length === 1 || L[0].distance < 150) { ck.st = L[0]; go("board"); loadBoard(); return; }
        const hits = el("#hits"); btn.textContent = "📍 Abfahrten in meiner Nähe";
        hits.className = "list card"; hits.innerHTML = String(L.map((x, i) => html`<button class="li tap" data-hit="${i}"><div class="grow"><b>${x.name}</b></div><span class="mu">${x.distance ? num(x.distance) + " m" : ""}</span></button>`));
        hits.querySelectorAll("button").forEach((b) => (b.onclick = () => { ck.st = L[b.dataset.hit]; go("board"); loadBoard(); }));
      } catch { btn.textContent = "📍 Abfahrten in meiner Nähe"; toast("Keine Bahnhöfe in der Nähe gefunden."); }
    }, () => { btn.textContent = "📍 Abfahrten in meiner Nähe"; toast("Standort nicht verfügbar. Such den Bahnhof von Hand."); }, { timeout: 10000, maximumAge: 60000 });
  }

  function back() { if (ck.step === "confirm" && !ck.manual) go("exit"); else if (ck.step === "exit") go("board"); else { reset(); go("start"); } }

  // Tastatur: ↑/↓ zwischen Suchfeld und Einträgen der Liste, Enter wählt (Knöpfe), Esc geht einen Schritt zurück
  function onKey(e) {
    if (!main?.isConnected || document.querySelector(".sheet-bg") || e.altKey || e.ctrlKey || e.metaKey) return;
    const a = document.activeElement;
    if (e.key === "Escape") {
      if (ck.step === "start") { const q = el("#q"); if (q?.value) { q.value = ""; el("#hits").innerHTML = ""; q.focus(); } return; }
      e.preventDefault(); back(); return;
    }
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
    title: "Check-in", noQueue: false,
    busy: () => ck.step === "confirm", // beim Bestätigen nicht im Hintergrund neu laden
    refresh() { if (ck.step === "start" && !el("#q")?.value && !el("#late")?.open) draw(); }, // Zuletzt/Umsteigen nachladen, ohne Eingaben zu löschen
    html: () => html`<div class="stack" id="ck"></div>`,
    mount(m) {
      main = m;
      m.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const d = b.dataset;
        if (d.gps !== undefined) gps(b);
        else if (d.st) pick(d.st, d.hint);
        else if (d.transfer) { const t = S.trips.find((t) => t.id == d.transfer); ck.prev = t.id; ck.when = t.arr ? localInput(t.arr, arrTz(t)) : ""; ck.to = ""; ck.hint = null; pick(t.to_station); }
        else if (d.manual !== undefined) { ck.manual = true; go("confirm"); }
        else if (d.back !== undefined) back();
        else if (d.gostep) go(d.gostep);
        else if (d.j !== undefined) chooseJourney(ck.board[+d.j]);
        else if (d.x) chooseExit(+d.x);
        else if (d.mode) { ck.mode = d.mode; draw(); }
        else if (d.filter) { ck.filter = d.filter; draw(); }
        else if (d.now !== undefined) { ck.when = ""; loadBoard(); }
        else if (d.shift) { ck.when = shiftInput(ck.when || localInput(Date.now(), ck.st?.tz), +d.shift); loadBoard(); }
        else if (d.u !== undefined) { if (!d.u) ck.picked = new Set(); else ck.picked.has(d.u) ? ck.picked.delete(d.u) : ck.picked.add(d.u); fillVehicles(); }
        else if (d.raw !== undefined) { try { await navigator.clipboard.writeText(JSON.stringify(ck.raw, null, 1)); toast("Kopiert. Du kannst es mir schicken."); } catch { toast("Kopieren nicht möglich."); } }
        else if (d.send !== undefined) send(b);
      });
      m.addEventListener("input", (e) => { if (e.target.id === "qto") ck.to = e.target.value.trim(); if (e.target.id === "xq") { ck.exitQ = e.target.value; const pos = e.target.selectionStart; draw(); const i = el("#xq"); i?.focus(); i?.setSelectionRange(pos, pos); } });
      m.addEventListener("change", (e) => {
        const id = e.target.id;
        if (id === "qdate" || id === "qtime") ck.when = joinWhen(el("#qdate").value, el("#qtime").value);
        if (id === "wdate" || id === "wtime") { ck.when = joinWhen(el("#wdate").value, el("#wtime").value, ck.st?.tz); loadBoard(); }
      });
      document.addEventListener("keydown", onKey);
      // Von der Live-Seite (Anschluss gewählt): Abfahrt gleich auswählen
      let pre = null; try { pre = JSON.parse(sessionStorage.getItem("komp-ck") || "null"); sessionStorage.removeItem("komp-ck"); } catch { /* privat */ }
      if (pre && preStation && pre.st === preStation) {
        reset(); ck.prev = pre.prev ?? null; ck.when = pre.when || ""; if (pre.mode && MODES[pre.mode]) ck.mode = pre.mode;
        pick(preStation).then(() => { const j = (ck.board || []).find((j) => j.stop?.departure === pre.dep && j.name === pre.name) || (ck.board || []).find((j) => j.stop?.departure === pre.dep && j.to === pre.to); if (j && main.isConnected && ck.step === "board") chooseJourney(j); });
      } else if (preStation) { reset(); pick(preStation); } else { draw(); syncLayer(); }
      if (sessionStorage.getItem("komposition-open-late")) { sessionStorage.removeItem("komposition-open-late"); const d = el("#late"); if (d) { d.open = true; el("#qdate")?.focus(); } }
      return () => document.removeEventListener("keydown", onKey);
    },
  };
}
