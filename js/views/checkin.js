import { mergeHalte } from "../lib/halte.js";
import { searchStations, halteLoad, halteNow, source } from "../api.js";
import { ticketField } from "../ticketpick.js";
import { suggested } from "../tripsave.js";
import { editPass } from "../passes.js";
import { abroad } from "../lib/passes.js";
import { isTr, TR_SOURCES, parseLine } from "../lib/transitous.js";
import { S, mine } from "../store.js";
import { html, sleep, debounce } from "../lib/util.js";
import { hm, zurichDate, duration, num } from "../lib/format.js";
import { typeFor, operatorChoices, FLEET, busNr } from "../lib/types.js";
import { fleetPick, fleetDefault, nrsOf, toggleNr } from "./fleetpick.js";
import { MODES, PICK } from "../lib/modes.js";
import { lineBadge, lineClass, delayText, toast, confirmSheet, sheet, emptyBox, icon, pushLayer, dropLayer, ic } from "../ui.js";
import { stepIn, fillTrack, doneButton, growFrom } from "../motion.js";
import { boardRow, inMin, LOAD } from "../lib/board.js";
import { sectorSpan } from "../lib/coaches.js";
import { trainStrip, stripLegend, clsText, accHtml, occHtml } from "./formation.js";
import { planCard, planTabs } from "./plancard.js";
import { shareAsked, setShare } from "../locshare.js";
import { umLoad } from "../umsteig.js";
import { trwlLinked, mirrorOn } from "../traewelling.js";
import { attach, joinWhen, ck, jLine, transfer, walkOf, startData, errInfo, pick, setStation, whenText, boardNote, boardData, boardGroups, rowTime, quickTrips, quick, sxHere, rowData, old7, hintName, hintMatch, chooseJourney, layoutHere, partMap, partInfo, isOut, exitData, tapExit, toggleFz, fzData, confirmData, pickCar, rideNow, send, locate, ridePick, rideFrom, rideClose, rideFind, toSearch, back, retry, near, nearAll, goOn, manual, setMode, setWhen, shift, open, watch } from "../checkin.js";

// main: Inhalt der zuletzt geöffneten Check-in-Seite. Modulweit, damit späte Antworten (GPS, Tafel) einer früheren Seite dort zeichnen.
let main = null;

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
  const step = (now, was) => { const ord = ["start", "board", "exit", "confirm"], dir = Math.sign(ord.indexOf(now) - ord.indexOf(was)), seen = !!main?.querySelector(".ck-kopf,.ck-find,.ck-such"); draw(); window.scrollTo({ top: 0, behavior: "instant" }); syncLayer(); if (dir && seen && main) stepIn(main, dir); };
  const el = (s) => main.querySelector(s);

  // ---------- Schritt 1: Start (nur wenn kein Standort oder «Anderer Bahnhof») ----------
  // Haltestelle neben einem Bahnhof: dort gleich die Züge anbieten
  const walkCard = (t) => { const w = walkOf(t); return w ? html`<button class="card ck-transfer" data-transfer="${t.id}" data-walk="${w.name}"><div class="grow"><div class="mu">${w.min} Min. zu Fuss</div><b>Weiter mit dem Zug ab ${w.name}</b></div><span class="chev">›</span></button>` : ""; };
  const transferCard = (t) => html`<button class="card ck-transfer" data-transfer="${t.id}"><div class="grow"><div class="mu">Umsteigen</div><b>Weiter ab ${t.to_station}</b></div><span class="chev">›</span></button>${walkCard(t)}`;
  function start() {
    const T = transfer(), { recent, routes } = startData();
    return html`${planTabs("checkin")}${ck.err ? errCard(ck.err) : ""}${planCard()}${T ? transferCard(T) : ""}
      <div class="card"><div class="row ck-find"><div class="search grow">${icon.search}<input id="q" placeholder="Bahnhof suchen" autocomplete="off" enterkeyhint="search" aria-label="Bahnhof suchen"></div><button class="btn s sm" data-gps title="Abfahrten in meiner Nähe" aria-label="Abfahrten in meiner Nähe">In der Nähe</button></div>
        <div id="hits" class="list" style="margin-top:8px"></div>
        <button class="btn g sm ck-ridefind" data-ridefind style="padding:6px 0">Schon unterwegs? Fahrt erkennen</button>
        ${recent.length ? html`<div class="chips ck-recent" style="margin-top:10px">${recent.map((n) => html`<button class="chip" data-st="${n}" title="${n}">${n}</button>`)}</div>` : ""}
        <div class="mu kbd-hint">Tipp: <kbd>/</kbd> sucht, <kbd>↑</kbd> <kbd>↓</kbd> und <kbd>Enter</kbd> wählen, <kbd>Esc</kbd> geht zurück.</div></div>
      ${routes.length ? html`<div><div class="sec">Meine Strecken</div><div class="card list">${routes.map(([a, b]) => html`<button class="li tap" data-st="${a}" data-hint="${b}"><div class="grow ell"><b>${a}</b> → ${b}</div><span class="chev">›</span></button>`)}</div></div>` : ""}
      <div class="card"><details id="late" ${ck.late ? "open" : ""}><summary style="font-weight:600;cursor:pointer">Andere Fahrt erfassen</summary>
          <p class="mu" style="margin:8px 0 0"><b>Nachtragen:</b> Datum, Zeit und Ziel wählen, dann oben den Bahnhof. Züge, die im Ziel halten, stehen zuoberst. Nachträglich gibt es nur 1 Punkt.</p>
          <div class="row"><div class="grow"><label class="f" for="qdate">Datum (leer = heute)</label><input id="qdate" type="date" value="${ck.when.slice(0, 10)}"></div><div class="grow"><label class="f" for="qtime">Zeit</label><input id="qtime" type="time" value="${ck.when.slice(11, 16)}"></div></div>
          <label class="f" for="qto">Nach (optional)</label><input id="qto" enterkeyhint="search" placeholder="z. B. Zürich HB" value="${ck.to}" autocomplete="off" maxlength="60">
          <p class="mu" style="margin:12px 0 8px">Der Fahrplan reicht etwa 7 Tage zurück. Ältere Fahrten oder Fahrten ohne Fahrplan:</p>
          <button class="btn s" data-manual>Fahrt von Hand erfassen</button></details></div>`;
  }
  // Fehler als Karte mit Grund und Ausweg (statt nur Toast)
  function errCard(e) {
    const E = errInfo(e);
    const B = { hand: html`<button class="btn s sm" data-manual>Von Hand erfassen</button>`, gps: html`<button class="btn ${e.code === 1 ? "s" : ""} sm" data-gps>Nochmals</button>`, retry: html`<button class="btn sm" data-retry>Nochmals</button>`, find: html`<button class="btn ${E[2][0] === "find" ? "" : "s"} sm" data-find>Bahnhof suchen</button>` };
    return html`<div class="card ck-err" role="alert" data-err="${e.k}"><div class="row" style="align-items:flex-start"><div class="grow"><b>${E[0]}</b><div class="mu">${E[1]}</div>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:8px">${E[2].map((k) => B[k])}</div></div></div></div>`;
  }

  // Kopf beim Ausstieg und beim Bestätigen (statt des Seitentitels): Zurück und die gewählte Abfahrt
  const kopf = (inner) => html`<div class="ck-kopf"><button class="ib" data-back aria-label="Zurück">${icon.back}</button>${inner}</div>`;
  // ---------- Schritt 2: Abfahrtstafel (eine Tafel für Check-in und #/abfahrten) ----------
  function board() {
    const D = boardData(), { B, now, T, gone, L, openGone, modes, multi, filters } = D, G = boardGroups(D), busy = !ck.err && (ck.board === null || ck.locating), low = ck.rideLow;
    const km = (d) => (d ? html`<span class="mu">${num(d)} m</span>` : "");
    return html`${planTabs("checkin")}<div class="ck-such"><button class="ck-sq" data-change>${icon.search}<span>Bahnhof suchen</span></button>
        ${ck.st ? html`<button class="ck-whent" data-whent aria-expanded="${ck.whenOpen ? "true" : "false"}">${icon.clock}<span>${ck.when ? whenText(ck.when) : "Jetzt"}</span></button>` : ""}</div>
      ${ck.whenOpen && ck.st ? html`<div class="row ck-when"><button class="chip" data-shift="-30">−30 Min.</button><button class="chip ${ck.when ? "" : "on"}" data-now>Jetzt</button><button class="chip" data-shift="30">+30 Min.</button><input id="wdate" type="date" value="${ck.when.slice(0, 10)}" aria-label="Datum"><input id="wtime" type="time" value="${ck.when.slice(11, 16)}" aria-label="Zeit"></div>` : ""}
      ${low ? "" : rideCard()}${T ? transferCard(T) : ""}${quickCard()}
      ${G.back ? html`<button class="ck-back" data-nearall>${icon.back}Alle in der Nähe</button>` : ""}
      ${(!multi && modes.length > 1) || ck.mode !== "all" ? html`<div class="chips scroll ck-modes"><button class="chip ${ck.mode === "all" ? "on" : ""}" data-mode="all">Alle</button>${modes.map((k) => html`<button class="chip ${ck.mode === k ? "on" : ""}" data-mode="${k}">${MODES[k].label}</button>`)}</div>` : ""}
      ${sxCard()}
      ${source.fallback ? html`<div class="mu" style="margin-bottom:10px">Ersatz-Fahrplan von search.ch (der übliche Dienst ist gerade nicht erreichbar).</div>` : ""}
      ${old7() ? html`<div class="card" style="margin-bottom:10px">Der Fahrplan-Dienst liefert nur etwa die letzten 7 Tage. Für ältere Fahrten: <button class="btn g sm" data-manual style="padding:6px 0">Fahrt von Hand erfassen</button></div>` : ""}
      ${filters.length ? html`<div class="chips scroll">${filters.map(([k, l]) => html`<button class="chip ${ck.filter === k ? "on" : ""}" data-filter="${k}">${l}</button>`)}</div>` : ""}
      ${!G.groups.length && (!multi || busy) ? html`<div class="ck-st"><h2>${multi || !ck.st ? html`<span class="spin"></span> ${ck.st ? "Abfahrten in der Nähe …" : "Suche Bahnhof in der Nähe …"}` : ck.st.name}</h2></div>` : ""}
      ${ck.err ? errCard(ck.err) : busy ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>${note()}` : html`${G.groups.map((g) => html`<div class="ck-st"><h2>${g.n}</h2>${km(g.d)}</div><div class="card list bd">${g.rows.map((j) => row(j, now))}${g.all && g.i >= 0 ? html`<button class="li ck-all" data-near="${g.i}" aria-label="${g.all} ab ${g.n}">${g.all}</button>` : ""}</div>`)}
        ${L.length ? "" : gone.length ? html`<div class="mu" style="margin-left:4px">Im Moment fährt nichts mehr.</div>` : B.length ? html`<div class="card">${emptyBox("Keine Abfahrten mit diesem Filter.")}</div>` : errCard({ k: "none" })}`}
      ${ck.board && !busy && boardNote() ? note() : ""}
      ${ck.st && !busy ? html`<div class="card list ck-mehr">${ck.when ? "" : html`<button class="li" data-gone aria-expanded="${openGone ? "true" : "false"}"><span class="grow"><b>Schon im Zug?</b><span class="mu">Fahrt erkennen oder eben abgefahrene zeigen</span></span><span class="ck-pf">${icon.back}</span></button>
          ${openGone ? html`<div class="ck-im">${low && ck.ride ? rideCard() : ck.ride ? "" : html`<button class="btn s" data-ridefind>Fahrt erkennen</button>`}<div class="mu">${gone.length ? "In den letzten 15 Minuten abgefahren:" : "In den letzten 15 Minuten ist hier nichts abgefahren."}</div></div>${gone.map((j) => row(j, now, true))}` : ""}`}
        <button class="li" data-latef><b class="grow">Frühere Fahrt nachtragen</b><span class="chev">›</span></button></div>` : ""}
      ${!busy && G.other.length ? html`<div class="sec">Weitere Haltestellen</div><div class="card list ck-near">${G.other.map((x) => html`<button class="li" data-near="${x.i}"><b class="grow ell">${x.n}</b>${km(x.d)}<span class="chev">›</span></button>`)}</div>` : ""}
      ${!ck.when && ck.at && L.length && !boardNote() ? html`<div class="mu" style="text-align:center;margin-top:8px">Stand ${new Date(ck.at).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })} · aktualisiert sich alle 30 s</div>` : ""}
      ${ck.st && isTr(ck.st.id) ? trNote() : ""}`;
  }
  const note = () => { const t = boardNote(); return t ? html`<div class="mu" role="status" style="text-align:center;margin-top:12px"><span class="spin"></span> ${t}</div>` : ""; };
  const quickCard = () => { const Q = quickTrips(); return Q.length ? html`<div class="card list ck-quick"><div class="sec">Deine Strecke</div>${Q.map(({ j, to, r }) => html`<div class="li"><button class="ck-q" data-j="${ck.board.indexOf(j)}">${lineBadge(jLine(j))}<span class="grow ell"><b>→ ${to}</b><span class="mu ell">${hm(j.stop.departure, ck.st.tz)}${r.delay > 0 ? ` +${r.delay}'` : ""} · ${inMin(r.dep, Date.now())}${r.plat ? ` · Gl. ${r.plat}` : ""}</span></span></button><button class="btn sm" data-quick="${ck.board.indexOf(j)}" data-to="${to}">Einchecken</button></div>`)}</div>` : ""; };
  // Störungen an diesem Bahnhof (ungeplant, opentransportdata.swiss); Lifte nur als Zahl
  function sxCard() {
    const X = sxHere(); if (!X) return "";
    return html`<a class="sx-here tap" href="#/stoerungen">${ic("warn")}<div class="grow">${X.L.map((x) => html`<div><b>${x.title}</b>${x.duration ? html` <span class="mu">· ${x.duration}</span>` : ""}</div>`)}${X.lifts ? html`<div class="mu">${X.lifts === 1 ? "1 Lift" : `${X.lifts} Lifte`} ausser Betrieb</div>` : ""}</div><span class="mu">›</span></a>`;
  }
  // Zeile: Minuten gross, Linie, Ziel, darunter Zeit mit Verspätung (fällt aus, über, Auslastung, hält in), Gleis mit Gleisänderung
  function row(j, now, past = false) {
    const { r, sx, other } = rowData(j), z = rowTime(j, r, now);
    const sub = [z.clock ? "" : hm(j.stop.departure, ck.st.tz), r.delay > 0 && !r.cancelled && html`<span class="bad">+${r.delay} Min.</span>`, r.cancelled && html`<span class="bad">fällt aus</span>`].filter(Boolean);
    const info = r.cancelled ? [] : [past && other && html`<span class="bd-at">ab ${other}</span>`, sx && html`<span class="bad">${sx.title}</span>`, j.toCH && "über " + j.toCH, LOAD[r.load], hintMatch(j) && "hält in " + hintName()].filter(Boolean);
    return html`<button class="li tap bd-row ${r.cancelled ? "gone" : ""} ${past ? "past" : ""}" data-j="${ck.board.indexOf(j)}">
      <span class="bd-t ${z.b && z.a.length < 3 ? "" : "kl"}"><b>${z.a}</b>${z.b ? html`<small>${z.b}</small>` : ""}</span>
      ${lineBadge(jLine(j))}
      <span class="grow"><b>${j.to}</b>${sub.length ? html`<span class="mu">${sub.map((x, i) => html`${i ? " " : ""}${x}`)}</span>` : ""}${info.length ? html`<span class="mu">${info.map((x, i) => html`${i ? " · " : ""}${x}`)}</span>` : ""}</span>
      ${r.plat ? html`<span class="bd-pl ${r.platOld ? "chg" : ""}"><small>Gleis</small><b>${r.plat}${r.platOld ? html` <s>${r.platOld}</s>` : ""}</b></span>` : ""}</button>`;
  }

  const trNote = () => html`<p class="mu" style="font-size:12px;margin:10px 2px">Fahrplan im Ausland: <a href="https://transitous.org" target="_blank" rel="noopener">Transitous</a> (<a href="${TR_SOURCES}" target="_blank" rel="noopener">Datenquellen</a>) · © OpenStreetMap</p>`;

  const goneNote = () => (isOut() ? html`<div class="banner bad" role="alert" style="margin:0 0 12px">Dieser Zug fällt aus.</div>` : "");
  function exitStep() {
    const { j, W, q, stops, parts, fav, many } = exitData(), pl = boardRow(j).plat;
    const at = (p) => html`data-x="${p.i}" ${p.w === undefined ? "" : html`data-w="${p.w}"`}`, late = (p) => (p.d > 0 ? html` <span class="bad">+${p.d}'</span>` : "");
    const row = (p) => html`<button class="li tap" ${at(p)}><b class="grow">${p.n}</b><span class="x-t">${p.t ? html`<b>${hm(p.t, p.z)}</b>${late(p)}` : ""}${p.ab && (!p.t || Date.parse(p.ab) - Date.parse(p.t) >= 12e4) ? html`<small class="mu">ab ${hm(p.ab, p.z)}</small>` : ""}</span></button>`;
    return html`${kopf(html`${lineBadge(jLine(j))}<div class="grow"><b class="ell">${W.length ? W.map((x) => x.to).join(" / ") : j.to}</b><div class="mu ell">ab ${ck.st.name}, ${hm(j.stop.departure, ck.st.tz)}${pl ? `, Gleis ${pl}` : ""}</div></div>`)}${goneNote()}
      <h2 class="ck-wo">Wo steigst du aus?</h2>
      ${!q && fav.length ? html`<div class="ck-oft">${fav.map((p) => html`<button ${at(p)}><b>${p.n}</b><span class="x-t">${p.t ? html`an ${hm(p.t, p.z)}${p.d > 0 ? ` +${p.d}'` : ""}` : ""}</span></button>`)}</div>` : ""}
      ${many || desk() ? html`<div class="search ck-xs">${icon.search}<input id="xq" placeholder="Halt suchen" enterkeyhint="search" aria-label="Halt suchen" value="${ck.exitQ || ""}" autocomplete="off"></div>` : ""}
      ${W.length > 1 ? html`<div class="sec">Bis ${j.split.n} zusammen</div>` : ""}
      ${!stops.length && parts.some((x) => x.stops.length) ? "" : stops.length ? html`<div class="card list ${q ? "" : `trk ${lineClass(j)}`}">${stops.map(row)}</div>` : ck.trLoading ? html`<div class="card"><div class="mu"><span class="spin"></span> Halte werden geladen …</div></div>` : html`<div class="card">${emptyBox("Keine Halte. Bitte von Hand erfassen.")}</div>`}
      ${stops.length && ck.wingP && ck.trLoading ? html`<p class="mu" style="margin:10px 2px"><span class="spin"></span> Weitere Halte werden geladen …</p>` : ""}
      ${parts.filter((x) => x.stops.length).map((x) => html`<div class="sec">${W.length > 1 ? "Zugteil nach" : "Weiter nach"} ${x.to}${x.at ? html`<div class="mu ck-part">${x.at}</div>` : ""}</div><div class="card list ${q ? "" : `trk ${lineClass(j)}`}">${x.stops.map(row)}</div>`)}
      ${j.short ? html`<p class="mu" style="margin:10px 2px">Angeschrieben ist der Zug bis ${j.to}. Die Halte nach ${j.short} fehlen im Fahrplan.</p>` : ""}
      ${fzBox() ? html`<div class="card list ck-mehr"><div id="fzbox">${fzBox()}</div></div>` : html`<div id="fzbox"></div>`}
      ${j.tr || j.extended ? trNote() : ""}`;
  }
  // Wagenreihung am Einstieg (sobald die Fahrzeugsuche Daten hat): Kurzinfo pro Sektor, Leiste, Zugteile
  function fzBox() {
    if (!ck.raw) return ck.lookup === "busy" ? html`<div class="li mu fz-load"><span class="spin"></span> Wagenreihung wird geladen …</div>` : "";
    const X = fzData(); if (!X) return "";
    const { L, M, W, sum, parts, track, acc, occ } = X, open = !!ck.fzOpen;
    return html`<button class="li" data-fz aria-expanded="${String(open)}"><span class="grow"><b>Wagenreihung</b><span class="mu">${sum[0] || (track ? `Gleis ${track}` : "Wagen und Sektoren")}</span></span><span class="ck-pf">${icon.back}</span></button>${open ? html`<div class="fz-card">${track ? html`<div class="mu">Gleis ${track}</div>` : ""}
      ${occHtml(occ, ck.st.name)}${sum.length ? html`<div class="fz-sum">${sum.map((t) => html`<span>${t}</span>`)}</div>` : ""}
      ${parts.length ? html`<div class="pf-parts">${parts.map((g) => html`<div><b>Sektor ${g.span || "?"}</b> → ${g.to}</div>`)}</div>` : ""}
      ${trainStrip(L, { acc: acc?.g, part: (c) => W[M.get(c.pos)]?.to })}${accHtml(acc)}${stripLegend(L, null)}<div class="mu" style="margin-top:4px;font-size:12px">laut Plan, kann abweichen</div></div>` : ""}`;
  }
  const fillFz = () => { const b = el("#fzbox"); if (!b || ck.step !== "exit") return; if (b.parentElement.matches(".ck-mehr")) b.innerHTML = String(fzBox()); else if (!ck.going) draw(); };
  // Halt, mit dem gerade eingecheckt wird: dreht, danach der Haken
  const goRows = () => (ck.goAt ? [...main.querySelectorAll(`[data-x="${ck.goAt.i}"]${ck.goAt.w < 0 ? "" : `[data-w="${ck.goAt.w}"]`}`)] : []);
  const markGo = (inner) => goRows().forEach((b) => { b.classList.add("go"); b.querySelector(".x-t").innerHTML = inner; });

  // ---------- Schritt 4: Bestätigen ----------
  function confirm() {
    if (ck.manual) return manualForm();
    const { j, x, dep, arr, km, pts, min } = confirmData();
    return html`<div class="ck-fill">${kopf(html`<h2 class="grow">Bestätigen</h2>`)}${goneNote()}<div class="card"><div class="row" style="margin-bottom:12px">${lineBadge(jLine(j))}<span class="mu grow" style="text-align:right">${duration(min)} · ${km} km</span></div>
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
  function tapCar(pos) {
    const c = pickCar(pos); if (!c) return;
    const w = el("#d-wagon"); if (w) w.value = c.wagon;
    const k = el("#d-class"); if (k && c.class) k.value = c.class;
    remember(w); remember(k); fillVehicles();
  }

  // Fahrzeug aus einer Liste wählen (fleetpick.js); Bahn des Betreibers zuerst
  // Eigene Billette, die für diese Fahrt gelten: sichtbar zum Antippen, das passende ist schon gewählt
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
      ${trainStrip(LW, { mine: wsel, isShort: other, part: (c) => W[M.get(c.pos)]?.to })}${wsel && other(wsel) ? html`<div class="bad" role="alert" style="margin-top:8px">Dieser Wagen fährt nach ${W[M.get(wsel.pos)].to}, nicht nach ${ck.exit.n}.</div>` : ""}${wsel ? html`<div class="fz-picked">${wsel.nr ? `Wagen ${wsel.nr}` : `${wsel.pos}. Fahrzeug`} · ${clsText(wsel)} · Sektor ${sectorSpan([wsel]) || "?"}${wsel.unit ? ` · ${wsel.unit}` : ""} <button type="button" class="btn q sm" data-wpos="0">Wechseln</button></div>` : ""}<hr class="fz-hr">` : "";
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

  // Eingaben beim Bestätigen für send() in checkin.js
  const form = () => { const g = (i) => el("#" + i)?.value ?? "", on = (i) => !!el("#" + i)?.checked;
    return { note: g("d-note"), wagon: g("d-wagon"), class: g("d-class"), ticket: g("d-ticket"), price: g("d-price"), checked: on("d-checked"), priv: on("d-priv"), trwl: on("d-trwl"), nr: g("nr"), from: g("mfrom"), to: g("mto"), date: g("mdate"), zug: g("mzug"), op: g("mop"), mode: g("mmode") }; };
  let label = "";
  const hooks = { on: () => !!main?.isConnected, draw, go: step, show: () => { draw(); syncLayer(); }, veh: fillVehicles, strip: fillFz, form,
    fill: (i, w) => fillTrack(el(`.trk [data-x="${i}"]${w < 0 ? "" : `[data-w="${w}"]`}`)),
    sure: (q) => new Promise((res) => { // kurze Rückfrage vor dem Einchecken
      let a = ""; const s = sheet(html`<h3>${q.title}</h3><div class="card ck-sure"><div class="row">${lineBadge(jLine(q.j))}<b class="grow ell">${q.towards}</b><span class="mu">${q.min}</span></div>
        <div class="od big ${lineClass(q.j)}"><span class="rail"><i></i><i></i></span><span class="ell">${q.from}</span><span class="t">${q.dep}</span><span class="ell">${q.to}</span><span class="t">${q.arr}</span></div>
        ${q.track || q.late ? html`<div class="tags">${q.track ? html`<span class="tag">${q.track}</span>` : ""}${q.late ? html`<span class="tag bad">${q.late}</span>` : ""}</div>` : ""}</div>
        <button class="btn" data-sure="go">Einchecken</button><button class="btn q" data-sure="fill">Zuerst Angaben ausfüllen</button>`, { onClose: () => { if (!a) res(""); } });
      s.el.querySelectorAll("[data-sure]").forEach((b) => { b.onclick = async () => { if (a) return; a = b.dataset.sure; await s.close(); res(a); }; });
    }),
    sending(on, same) { if (ck.goAt) { if (on) markGo('<span class="spin"></span>'); return; } const b = same && el("[data-send]"); if (!b) return; b.disabled = on; if (on) label = b.textContent; b.textContent = on ? "Wird gesendet …" : label; },
    async done() { if (!ck.goAt) return doneButton(el("[data-send]"), String(icon.check)); markGo(String(icon.check)); await sleep(1000); }, // erst der Haken, dann neu zeichnen
    leave(hash) { left = true; if (hash !== "#/") growFrom(goRows()[0] || el("[data-send]")); location.hash = hash; }, // left: diese Seite geht, nicht mehr neu zeichnen
    home() { if (/#\/(live|fahrt)\//.test(location.hash)) location.hash = "#/"; },
    async after({ live, row }) { // einmal fragen, ob der Standort während der Fahrt geteilt werden darf
      if (live && !row.is_private && !shareAsked() && navigator.geolocation) { await sleep(700); setShare(await confirmSheet("Standort während der Fahrt teilen?", "Die anderen Mitglieder sehen dich dann auf der Karte, solange du eingecheckt bist und die App offen ist. Nie bei privaten Fahrten. Du kannst das in den Einstellungen jederzeit ändern.", "Ja, teilen", "Nein")); }
      else if (live && navigator.standalone === true) { await sleep(4500); (await import("../pushfrage.js")).askPush(1); }
    } };

  // ---------- Zeichnen ----------
  function draw() {
    if (!main?.isConnected) return;
    if (ck.step === "board" && !ck.st && !ck.locating) ck.step = "start";
    const keep = document.activeElement?.id, val = document.activeElement?.value;
    main.innerHTML = String({ start, board, exit: exitStep, confirm }[ck.step]());
    if (ck.step === "confirm") { fillVehicles(); refill(); fillTickets(!ck.f?.["d-ticket"]); }
    if (ck.step === "start") bindSearch();
    if (ck.step === "exit" && ck.goAt) markGo('<span class="spin"></span>');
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

  const rideBadge = (c) => { const l = /^[A-Za-z]{1,5}\s*\d/.test(c.line) ? parseLine(c.line) : parseLine(c.line, "", c.mode); return lineBadge({ category: l.category, line: l.number || l.trainNumber || c.line }); };
  // Karte oben auf der Tafel
  function rideCard() {
    const r = ck.ride; if (!r) return "";
    const close = html`<button class="btn q sm" data-rideno aria-label="Schliessen">${icon.x}</button>`;
    if (r.busy) return html`<div class="card ck-ride" role="status"><div class="row"><span class="spin"></span><div class="grow"><b>Suche deine Fahrt …</b><div class="mu">GPS, dauert bis 12 Sekunden</div></div>${close}</div></div>`;
    if (!r.cands?.length) return html`<div class="card ck-ride" role="status"><div class="row"><div class="grow"><b>${r.err ? "Fahrtsuche geht gerade nicht" : "Keine Fahrt erkannt"}</b><div class="mu">${r.err ? "Bitte unten die Abfahrt wählen." : "Wähl unten die Abfahrt, bei «Schon im Zug?» auch Züge der letzten 15 Minuten."}</div></div>${close}</div></div>`;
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
  const search = () => { toSearch(); const q = el("#q"); q?.focus(); q?.scrollIntoView({ block: "center" }); };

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
      main = m; attach(hooks);
      m.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const d = b.dataset;
        if (d.tkset !== undefined) { setTicket(d.tkset, suggested(rideNow()).find((x) => x.p.name === d.tkset)?.p.class); remember(el("#d-ticket")); fillTickets(); }
        else if (d.tknew !== undefined) editPass(null, { day: rideNow().traveled_on, done: (p) => { if (el("#tkbox") && suggested(rideNow()).some((x) => x.p.id === p.id)) setTicket(p.name, p.class); fillTickets(); } });
        else if (d.gps !== undefined) locate(false);
        else if (d.find !== undefined || d.change !== undefined) search();
        else if (d.retry !== undefined) retry();
        else if (d.st) pick(d.st, d.hint);
        else if (d.near) near(+d.near);
        else if (d.ridefind !== undefined) rideFind();
        else if (d.rideno !== undefined) rideClose();
        else if (d.ride !== undefined) ridePick(+d.ride);
        else if (d.rideat !== undefined) rideFrom(+d.rideat);
        else if (d.nearall !== undefined) nearAll();
        else if (d.transfer) goOn(d.transfer, d.walk);
        else if (d.manual !== undefined) manual();
        else if (d.back !== undefined) back();
        else if (d.fz !== undefined) toggleFz();
        else if (d.latef !== undefined) { ck.late = true; search(); el("#late")?.scrollIntoView({ block: "start" }); el("#qdate")?.focus({ preventScroll: true }); }
        else if (d.quick !== undefined) quick(ck.board[+d.quick], d.to);
        else if (d.j !== undefined) chooseJourney(ck.board[+d.j]);
        else if (d.x) tapExit(+d.x, +(d.w ?? -1));
        else if (d.mode) setMode(d.mode);
        else if (d.filter) { ck.filter = d.filter; draw(); }
        else if (d.whent !== undefined) { ck.whenOpen = !ck.whenOpen; draw(); }
        else if (d.gone !== undefined) { ck.showGone = !ck.showGone; draw(); }
        else if (d.now !== undefined) setWhen("");
        else if (d.shift) shift(+d.shift);
        else if (d.car !== undefined && ck.step === "confirm") tapCar(+d.car);
        else if (d.wpos !== undefined) { ck.wpos = 0; fillVehicles(); }
        else if (d.flnr !== undefined) { const n = busNr(FLEET[+ck.ser], el("#fl-nr")?.value); if (n) { ck.picked = new Set([...typedNrs().filter((x) => x !== n), n]); ck.nrOpen = true; fillVehicles(); } else el("#fl-nr")?.focus(); }
        else if (d.fl) { ck.picked = new Set(toggleNr(typedNrs(), d.fl)); ck.nrOpen = true; fillVehicles(); }
        else if (d.u !== undefined) { if (!d.u) ck.picked = new Set(); else ck.picked.has(d.u) ? ck.picked.delete(d.u) : ck.picked.add(d.u); fillVehicles(); }
        else if (d.send !== undefined) send();
      });
      m.addEventListener("toggle", (e) => { if (e.target.id === "nrfix") ck.nrOpen = e.target.open; }, true);
      m.addEventListener("input", (e) => { remember(e.target); if (e.target.id === "qto") { ck.to = e.target.value.trim(); ck.late = true; } if (e.target.id === "xq") { ck.exitQ = e.target.value; const pos = e.target.selectionStart; draw(); const i = el("#xq"); i?.focus(); i?.setSelectionRange(pos, pos); } });
      m.addEventListener("change", (e) => {
        remember(e.target); if (e.target.id === "d-ticket-s" || e.target.id === "d-ticket") setTimeout(() => { remember(el("#d-ticket")); fillTickets(); });
        const id = e.target.id;
        if (id === "qdate" || id === "qtime") { ck.when = joinWhen(el("#qdate").value, el("#qtime").value); ck.late = ck.whenOpen = true; } // Nachtragen: Zeitwahl auf der Tafel offen
        if (id === "fl-ser") { ck.picked = new Set(typedNrs()); ck.ser = e.target.value; ck.nrOpen = true; fillVehicles(); }
        if (id === "mop" && ck.manual) { ck.picked = new Set(typedNrs()); ck.ser = null; fillVehicles(); }
        if (id === "wdate" || id === "wtime") setWhen(joinWhen(el("#wdate").value, el("#wtime").value, ck.st?.tz));
      });
      document.addEventListener("keydown", onKey);
      umLoad().then((ch) => ch && main.isConnected && this.refresh?.()); // Fusswege für «Weiter mit dem Zug»
      // Von der Live-Seite (Anschluss gewählt): Abfahrt gleich auswählen
      let pre = null; try { pre = JSON.parse(sessionStorage.getItem("komp-ck") || "null"); sessionStorage.removeItem("komp-ck"); } catch { /* privat */ }
      const late = sessionStorage.getItem("komposition-open-late");
      open(preStation, { pre, late: !!late, board: !!opts.board, gps: !desk() });
      if (late) { sessionStorage.removeItem("komposition-open-late"); const d = el("#late"); if (d) { d.open = true; el("#qdate")?.focus(); } }
      const stop = watch(), off = () => { stop(); document.removeEventListener("keydown", onKey); };
      return off;
    },
  };
}
