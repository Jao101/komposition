// Live-Seite einer laufenden Fahrt, wie ein Display im Zug: oben Uhr, nächster Halt, Ankunft.
// Darunter nur, was gerade wichtig ist (Ausfall, Anschluss knapp, Störung), dann Reiter: Halte, Karte, Wagen, Anschluss, Meldungen.
// Ohne eigene Wahl zeigt der Reiter, was zur Phase passt: vor der Abfahrt Wagen, kurz vor dem Ziel Anschluss, sonst Halte.
// Läuft flüssig: Uhr, Balken, Kilometer, Countdown und Karte jede Sekunde (Zug gleitet), eigenes GPS bei jedem Punkt,
// Standorte der anderen in Echtzeit, Live-Daten (Verspätung, Gleis) alle 30 s. Bildschirm bleibt an.
import { S } from "../store.js";
import { html, esc } from "../lib/util.js";
import { hm } from "../lib/format.js";
import { trainStrip, stripLegend, accHtml, occHtml } from "./formation.js";
import { CONN_TEXT } from "../lib/connections.js";
import { toast, lineBadge, emptyBox, ic, icon, anAb } from "../ui.js";
import { progressOf } from "../live.js";
import { makeMap, lineOf, leaflet, glide } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { swapText } from "../motion.js";
import { ruheStop, ruheCard, ruheKnopf } from "../laufruhe.js";
import { typeFor } from "../lib/types.js";
import { accShort } from "../lib/access.js";
import { liveSeite, countdown } from "../liveseite.js";
import { planCard } from "./plancard.js";
import { exitCard } from "./exitcard.js";
import { bindCards, likeBtn } from "./cards.js";
import { nummerSpeichern, teilSpeichern } from "../nummer.js";
export { countdown };

const myConnCard = (c) => html`<a class="card lv-conn lv-my cn-${c.s}" href="#/fahrt/${c.n.id}"><h3>Dein Anschluss</h3>
    <div class="row" style="gap:10px">${lineBadge(c.n)}<div class="grow ell"><b>nach ${c.n.to_station}</b><div class="mu">${c.pl ? html`Gleis ${c.pl}${c.plChg ? html` <s>${c.plChg}</s>` : ""} · ` : ""}${c.text}</div></div>
    <div class="right"><b>${hm(c.dep, c.z)}</b>${c.d > 0 ? html` <span class="bad">+${c.d}'</span>` : ""}<div class="cn-tag">${c.s === "ok" ? "sicher" : CONN_TEXT[c.s]}</div></div></div></a>`;
function connBody(I) {
  if (I.busy) return html`<div class="mu">Wird geladen…</div>`;
  const row = (c) => html`<button class="li tap cn-${c.state}" data-cn="${c.key}">
      ${lineBadge({ category: c.j.category, line: c.j.number && !/^\d{3,}$/.test(c.j.number) ? c.j.number : "" })}<div class="grow ell"><b>${c.j.to}</b><div class="mu${c.same ? "" : " ell"}">Gleis ${c.j.stop.platform || "–"} · ${c.buf} Min. Zeit${c.same ? " · gleicher Perron" : ""}${c.fav && c.fav !== c.j.to ? ` · hält in ${c.fav}` : ""}</div></div>
      <div class="right"><b>${hm(c.j.stop.departure, I.z)}</b>${c.j.stop.delay > 0 ? html` <span class="bad">+${c.j.stop.delay}'</span>` : ""}<div class="cn-tag">${CONN_TEXT[c.state]}</div></div></button>`;
  return html`<div class="mu" style="margin-bottom:4px">${I.text}</div>${I.favs.length ? html`<div class="sec">Deine Strecken</div><div class="list">${I.favs.map(row)}</div>${I.shown.length ? html`<div class="sec">Weitere</div>` : ""}` : ""}<div class="list">${I.shown.map(row)}</div>
      ${I.more > 0 ? html`<button class="btn q sm" data-cnall>${I.more} weitere anzeigen</button>` : ""}
      ${I.favs.length || I.shown.length ? html`<div class="mu" style="margin-top:6px">Tippen zum Einchecken.</div>` : ""}`;
}
// Perron-Ansicht, Aufbau wie beim Einchecken: Halt wählen, gross dein Wagen, Warnungen nur wenn nötig, Kurzinfo pro Sektor, Zugteile, Leiste, Legende, Wagen antippen für Details
const fzSum = (F) => (F.mine ? html`${F.stay ? ic("warn") : ""}${F.name} · <b>Sektor ${F.sec}</b> <span class="mu">${F.where}</span>` : F.first ? html`1. Klasse: Sektor ${F.first} <span class="mu">${F.where}</span>` : html`<span class="mu">${F.where}</span>`);
const fzBody = (F) => html`
      ${F.chips.length > 1 ? html`<div class="pf-stops">${F.chips.map((a) => html`<button class="chip ${a.on ? "on" : ""}" data-fzs="${a.i}" aria-pressed="${String(a.on)}">${a.t}</button>`)}</div>` : html`<div class="mu">${F.chips[0].t}</div>`}
      ${F.mine ? html`<div class="lv-fzbig">${F.name} · <b>Sektor ${F.sec}</b>${F.track ? html` <span class="mu">· Gleis ${F.track}</span>` : ""}</div>`
    : F.missing ? html`<div class="mu">${F.missing}</div>` : F.track ? html`<div class="mu">Gleis ${F.track}</div>` : ""}
      ${F.warn ? html`<div class="pf-warn">${F.warn[0]}${F.warn[1] ? html`<b>${F.warn[1]}</b>` : ""}${F.warn[2] || ""}</div>` : ""}
      ${F.off ? html`<div class="pf-warn">${F.off}</div>` : ""}
      ${occHtml(F.occ, F.stop.n)}
      ${F.info.length ? html`<div class="fz-sum">${F.info.map((v) => html`<span>${v}</span>`)}</div>` : ""}
      ${F.parts.length ? html`<div class="pf-parts">${F.parts.map((g) => html`<div><b>Sektor ${g.span || "?"}</b> → ${g.to}</div>`)}</div>` : ""}
      ${trainStrip(F.L, { acc: F.acc?.g, mine: F.mine, sel: F.sel, isShort: F.isShort })}
      ${accHtml(F.acc)}${stripLegend(F.L, F.mine)}
      ${F.car ? html`<div class="pf-detail"><b>${F.car.name}</b>${F.car.text}${F.car.closed ? html` · <span class="bad">geschlossen</span>` : ""}
      ${F.car.facts.length ? html`<ul>${F.car.facts.map((v) => html`<li>${v}</li>`)}</ul>` : html`<div class="mu">Keine weiteren Angaben.</div>`}${F.car.btn ? html`<button class="btn sm ${F.car.btn === "Hier sitze ich" ? "" : "s"}" data-sit>${F.car.btn}</button>` : ""}</div>` : ""}
      <div class="mu" style="margin-top:4px;font-size:12px">${F.hint}</div>`;
// Fahrzeugnummer fehlt: gleich hier eintippen
const modelle = (N) => html`<select id="lvnr-m" aria-label="Modell"><option value="">Modell (freiwillig)</option>${N.models.map((m) => html`<option value="${m.k}">${m.t}</option>`)}</select>`;
const nrCard = (N) => html`<form class="card lv-nr ${N.oben ? "bus" : ""}" id="lvnr"><label for="lvnr-in"><b>${N.title}</b></label>
      ${N.mate ? html`<button type="button" class="btn s sm" data-nrmate="${N.mate.nr}">Übernehmen von ${N.mate.t}</button>` : ""}
      ${N.models.length && !N.oben ? modelle(N) : ""}
      <div class="row"><input id="lvnr-in" class="grow" maxlength="60" inputmode="${N.oben ? "numeric" : "text"}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="${N.hint}"><button class="btn sm">Speichern</button></div>${N.models.length && N.oben ? modelle(N) : ""}</form>`;
// Angekommen: die Fahrt auf einen Blick, was neu im Album ist, und ein «Gefällt mir» für alle, die mitgefahren sind
const fertigCard = (E) => html`<div class="card lv-fertig">${E.big.length ? html`<div class="lv-zahlen">${E.big.map(([z, l]) => html`<div><b>${z}</b><span>${l}</span></div>`)}</div>` : ""}
      ${E.album.map((n) => html`<a class="lv-z" href="#/album/${n.key}"><span class="grow"><b>${n.t}</b>${n.sub ? html`<span class="mu">${n.sub}</span>` : ""}</span><span class="chev">›</span></a>`)}
      ${E.mates.map((h) => html`<div class="lv-z"><span class="grow">Mit <b>${h.name}</b> gefahren</span><div class="acts">${likeBtn(h)}</div></div>`)}</div>`;
// Zwei Zugteile: in welchem sitzt du? Nur dieses Fahrzeug zählt für die Sammlung
const teilCard = (Q) => html`<div class="card lv-teil"><b>In welchem Zugteil sitzt du?</b><div class="chips">${Q.L.map((u) => html`<button class="btn s" data-teil="${u.nr}">${u.t ? html`<b>${u.t}</b>` : ""}<span>${u.nr}</span></button>`)}</div><button class="btn q sm" data-teil="">Weiss nicht</button></div>`;
const stopsBody = (V) => html`<div class="mu lv-psum">${V.stopsSum}</div>${V.nPast > 0 ? html`<button class="lv-past" data-past aria-expanded="${String(!V.hidePast)}">${V.hidePast ? (V.nPast === 1 ? "1 früheren Halt anzeigen" : `${V.nPast} frühere Halte anzeigen`) : "Frühere Halte ausblenden"}</button>` : ""}<div class="lv-stops">${V.rows.map((s, i) => html`${s.here ? html`<div class="lv-here">▶ ${V.gps ? "Du bist hier" : "Zug ungefähr hier"}</div>` : ""}<div class="lv-s ${s.passed ? "done" : ""} ${s.here ? "cur" : ""}"${V.hidePast && i < V.nPast ? " hidden" : ""}>
        <span class="lv-t">${anAb(s.an, s.ab, s.z, { ran: s.ran, rab: s.rab })}</span>
        <span class="lv-dot"></span><b class="grow ${s.gone ? "gone" : ""}">${s.n}${s.gone ? html` <span class="lv-gone">fällt aus</span>` : ""}</b>${s.pl ? (s.plOld ? html`<span class="bad" title="Gleisänderung">Gl. ${s.pl} <s class="mu">${s.plOld}</s></span>` : html`<span class="mu">Gl. ${s.pl}</span>`) : ""}</div>`)}</div>`;

/** want: Reiter aus der Adresse (#/live/12/conn), z. B. vom Knopf einer Mitteilung. */
export function liveView(id, want) {
  const M0 = liveSeite(id, want), { trip: t, gpsOf } = M0;
  let map = null, layer = null, fitted = false, lineKey = "", trainM = null, gpsM = null, shownTab = "stops";

  // Liefert die Teile der Seite: { top, mid, rest, foot }. Jeder Teil wird nur neu aufgebaut, wenn er sich ändert; die Karte bleibt stehen.
  function body() {
    const V = M0.data();
    if (!V) return { top: html`<div class="card">${S.loaded && !S.partial ? emptyBox("Fahrt nicht gefunden.") : html`<div class="row mu" role="status"><span class="spin"></span>Fahrt wird geladen …</div>`}</div>`, mid: "", rest: "", foot: "" };
    const { x, D, next: N, F, c, I, M, bigM, cur } = V, late = V.late > 0 ? html`<b class="lv-late">+${V.late}'</b>` : V.plan ? html`<span class="lv-sm">laut Fahrplan</span>` : html`<b class="lv-ok">pünktlich</b>`;
    const head = html`<div class="lv-top"><div class="row">${lineBadge(x)}<div class="grow ell"><div class="lv-sm">${V.own ? "Deine Fahrt" : x.rider}</div><b class="ell lv-to">nach ${x.to_station}</b></div>
      <div class="lv-hr"><div class="lv-clock" id="lvclock">${V.clock}</div><a class="lv-det" href="#/fahrt/${x.id}">Fahrt-Details ›</a></div></div>`;
    const big = V.arrived
      ? html`<div class="lv-next"><div class="lv-sm">${N.small}</div><div class="lv-name">${N.name}</div></div>`
      : html`<div class="lv-next"><div class="lv-sm">${N.small}</div>
          <div class="lv-name ${N.gone ? "gone" : ""}">${N.name}</div>
          ${N.alert ? html`<div class="lv-alert">${N.alert}</div>` : ""}
          <div class="row lv-when">${N.then ? html`<span>Danach <b>${N.then}</b></span>` : ""}${N.time ? html`<span>${N.time}</span>` : ""}<b class="lv-in" data-dyn="in">${D.in}</b>${N.pl ? html`<span class="lv-pl ${N.plOld ? "chg" : ""}">Gleis ${N.pl}${N.plOld ? html` <s>${N.plOld}</s>` : ""}</span>` : ""}</div></div>`;
    const top = html`${head}${big}
      <div class="lv-prog"><i id="lvbar" style="width:${D.bar}"></i></div>
      ${V.arrived ? "" : html`<div class="row lv-sm" style="margin-top:4px"><span class="grow" data-dyn="km">${D.km}</span><span>${V.gps ? "Position aus GPS" : "geschätzt aus Fahrplan"}</span></div>`}
      <div class="lv-dest">${V.arrived ? html`Angekommen ${V.arrText} ${late}` : html`Ziel <b>${x.to_station}</b> ${V.arrText} ${late} · noch <b data-dyn="left">${D.left}</b>`}</div>
      ${V.mates.length && !V.fertig ? html`<div class="lv-sm lv-mates">mit ${V.mates.join(", ")}</div>` : ""}
      <div class="lv-sm lv-fresh"><span data-dyn="fresh">${D.fresh}</span><span class="lv-stale" data-dyn="stale">${D.stale}</span></div></div>`;

    // Darunter nur, was jetzt wichtig ist; alles andere in Reitern
    const hints = [
      c && c.s !== "ok" ? html`<button class="lv-hint ${c.s}" data-tab="conn">${ic("warn")}<span class="grow">Anschluss nach ${c.n.to_station}: <b>${c.cancelled ? "fällt aus" : CONN_TEXT[c.s]}</b>${c.buf >= 0 && !c.cancelled ? ` (${c.buf} Min.)` : ""}</span><span class="mu">›</span></button>` : "",
      V.dAcc ? html`<button class="lv-hint acc" data-tab="${F ? "fz" : "stops"}"><span class="grow">Am Ziel, Gleis ${V.dTrack}: <b>${accShort(V.dAcc)}</b></span>${F ? html`<span class="mu">›</span>` : ""}</button>` : "",
      bigM.length ? html`<button class="lv-hint" data-tab="msg">${ic("warn")}<span class="grow"><b>${bigM[0].t}</b>${bigM.length > 1 ? html` <span class="mu">und ${bigM.length - 1} weitere</span>` : ""}</span><span class="mu">›</span></button>` : "",
    ].filter(Boolean);
    const mid = html`${V.banners.map((b) => html`<div class="banner ${b.k}">${b.t}</div>`)}${hints}${V.fertig ? fertigCard(V.fertig) : ""}${V.herz ? html`<div class="card lv-herz"><span class="grow">Fahrt von <b>${V.herz.name}</b></span><div class="acts">${likeBtn(V.herz)}</div></div>` : ""}${V.teil ? teilCard(V.teil) : ""}${V.nummer?.oben ? nrCard(V.nummer) : ""}`;

    shownTab = cur;
    const tabs = html`<div class="seg lv-tabs" role="tablist">${V.T.map(([k, l]) => html`<button role="tab" class="${k === cur ? "on" : ""}" aria-selected="${String(k === cur)}" data-tab="${k}">${l}</button>`)}</div>`;
    const pane = cur === "stops" ? html`<div class="card lv-pane lv-halte">${stopsBody(V)}</div>`
      : cur === "fz" ? html`<div class="card lv-pane lv-fz"><div class="lv-psum">${fzSum(F)}</div>${fzBody(F)}</div>`
        : cur === "conn" ? html`<div class="stack lv-conn">${c ? myConnCard(c) : ""}${I ? html`<div class="card lv-pane lv-alt"><h3>${c ? "Alternativen" : "Anschlüsse"}</h3>${connBody(I)}</div>` : ""}</div>`
          : cur === "msg" ? html`<div class="card lv-pane lv-msg">${M.map((m) => html`<div class="lv-m1"><b>${m.lift ? ic("lift") : ""}${m.t}</b>${m.d ? html`<div class="mu">${m.d}</div>` : ""}</div>`)}${V.sx ? html`<a class="mu" href="#/stoerungen" style="display:block;margin-top:8px;font-size:13px">Alle Störungen ›</a>` : ""}</div>`
            : "";
    const rest = html`${tabs}${pane}`;

    // Weiterfahrt: neue Fahrt einchecken, beim eigenen Zug auch «Weiter ab Ziel» (Umsteigen)
    const foot = html`${V.nummer && !V.nummer.oben ? nrCard(V.nummer) : ""}${V.ruhe ? ruheCard(x, (t) => typeFor(t.vehicle_numbers || [], t.operator) || t.vehicle_type) : ""}${V.own ? exitCard(x) : ""}${V.planHere ? planCard(V.now) : ""}<div class="lv-acts">${V.ruhe && V.running ? ruheKnopf() : ""}${V.own ? html`${V.walk ? html`<button class="btn s" data-cont="zug">Weiter mit dem Zug ab ${V.walk}</button>` : ""}<button class="btn s" data-cont>Weiter ab ${x.to_station}</button>` : html`<a class="btn s" href="#/checkin" data-newck>＋ Neue Fahrt einchecken</a>`}</div>`;
    return { top, mid, rest, foot };
  }

  function drawMap(main) {
    const x = t(), el = main.querySelector("#lvmap");
    if (!x || !el || !window.L || !el.offsetHeight) return; // eingeklappt: nichts zeichnen (beim Aufklappen geht es weiter)
    if (!map) { map = makeMap(el); layer = L.layerGroup().addTo(map); fitted = false; lineKey = ""; trainM = gpsM = null; }
    const line = lineOf(x), m = infoOf(x), gps = gpsOf(x), p = progressOf(x, Date.now(), gps), own = x.user_id === S.me.id ? " own" : "";
    // Strecke und Halte nur neu zeichnen, wenn sie sich ändern; Zug und Standort gleiten weiter
    const key = `${line.length}|${line[0]}|${line.at(-1)}|${(x.stops || []).length}|${m.color}`;
    if (key !== lineKey) {
      lineKey = key; layer.clearLayers();
      if (line.length > 1) L.polyline(line, { color: m.color, weight: 4, opacity: .8, dashArray: m.dash }).addTo(layer);
      (x.stops || []).filter((s) => s.c).forEach((s) => L.circleMarker(s.c, { radius: 3.5, color: m.color, fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(esc(s.n)).addTo(layer));
    }
    if (p.point && !trainM) trainM = L.marker(p.point, { icon: L.divIcon({ className: "livepin" + own, html: `<span>${icon[m.icon]}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }), title: "Zug" }).addTo(map);
    else if (p.point) glide(trainM, p.point);
    else if (trainM) { trainM.remove(); trainM = null; }
    if (gps && !gpsM) gpsM = L.marker([gps.lat, gps.lon], { icon: L.divIcon({ className: "personpin" + own, html: `<span>${icon.user}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }), title: "Standort", zIndexOffset: 500 }).addTo(map);
    else if (gps) glide(gpsM, [gps.lat, gps.lon]);
    else if (gpsM) { gpsM.remove(); gpsM = null; }
    // Karte folgt dem Zug; zu Beginn ganze Strecke zeigen
    if (!fitted && line.length > 1) { map.fitBounds(L.latLngBounds(line), { padding: [20, 20], animate: false }); fitted = true; }
    else if (p.point && !map.getBounds().pad(-0.15).contains(p.point)) map.panTo(p.point);
  }

  return {
    back: "#/", title: "Live", keepScroll: true, busy: () => true,
    html: () => {
      const P = body();
      return html`<div class="stack lv"><div id="lvtop" class="stack">${P.top}</div><div id="lvmid" class="stack">${P.mid}</div><div id="lvrest" class="stack">${P.rest}</div>
        <div class="card lv-mapc" ${shownTab === "map" ? "" : "hidden"} style="padding:0;overflow:hidden"><div id="lvmap" class="map" style="height:320px;border-radius:0"></div><div class="lv-sm mu lv-msrc" data-dyn="src"></div></div>
        <div id="lvfoot">${P.foot}</div></div>`;
    },
    refresh(main) { paint(main); },
    mount(main) {
      let stop = false;
      const paint0 = () => paint(main);
      // Neu aufbauen nur, wenn sich mehr als die Sekundenwerte geändert hat (sonst flackert nichts)
      const norm = (h) => h.replace(/(data-dyn="\w+"[^>]*>)[^<]*/g, "$1").replace(/id="lvbar" style="[^"]*"/, "").replace(/(id="lvclock">)[^<]*/, "$1");
      const last = { top: "", mid: "", rest: "", foot: "" };
      let lastKey = "";
      paint = (m) => {
        const el = { top: m.querySelector("#lvtop"), mid: m.querySelector("#lvmid"), rest: m.querySelector("#lvrest"), foot: m.querySelector("#lvfoot") };
        if (!el.top || !el.mid || !el.rest || !el.foot) return;
        const P = body();
        for (const k of ["top", "mid", "rest", "foot"]) {
          const h = String(P[k]).trim(), n = norm(h);
          if (n === last[k]) continue;
          last[k] = n;
          const box = el[k];
          if (k === "top") { // Balken gleitet weiter statt zu springen
            const w = box.querySelector("#lvbar")?.style.width, was = box.querySelector(".lv-name")?.textContent; box.innerHTML = h; const nm = box.querySelector(".lv-name"), bar = box.querySelector("#lvbar");
            if (bar && w) { const nw = bar.style.width; bar.style.width = w; requestAnimationFrame(() => { bar.style.width = nw; }); }
            if (was && nm && nm.textContent !== was) swapText(nm); // neuer nächster Halt
          } else if (k === "rest") { // Perron-Ansicht: Scroll-Position behalten, sonst eigener Wagen in die Mitte
            const w0 = box.querySelector(".pf-wrap")?.scrollLeft; box.innerHTML = h;
            const w = box.querySelector(".pf-wrap"), me = w?.querySelector(".pf-car.me");
            if (w && w0 != null) w.scrollLeft = w0;
            else if (w && me) w.scrollLeft = me.offsetLeft - w.clientWidth / 2 + me.offsetWidth / 2;
          } else { // eingetippte Fahrzeugnummer behalten
            const a = box.querySelector("#lvnr-in"), keep = a && { v: a.value, m: box.querySelector("#lvnr-m")?.value, on: document.activeElement === a };
            box.innerHTML = h;
            const b = keep && box.querySelector("#lvnr-in"), s = box.querySelector("#lvnr-m");
            if (b) { b.value = keep.v; if (s && keep.m) s.value = keep.m; if (keep.on) b.focus(); }
          }
        }
        const mc = m.querySelector(".lv-mapc");
        if (mc && mc.hidden !== (shownTab !== "map")) { mc.hidden = shownTab !== "map"; if (!mc.hidden && window.L) { map?.invalidateSize(); drawMap(m); } }
        fast(m);
      };
      // jede Sekunde: nur die Zahlen, den Balken und die Karte
      const fast = (m) => {
        const now = M0.now(); if (!now) return;
        const { p, D } = now;
        if (lastKey && D.key !== lastKey) { lastKey = D.key; return paint(m); } // neuer Halt, angekommen …: ganz neu
        lastKey = D.key;
        D.src = p.src === "gps" ? "GPS" : "geschätzt";
        m.querySelectorAll("[data-dyn]").forEach((el) => { const v = D[el.dataset.dyn]; if (v != null && el.textContent !== v) el.textContent = v; });
        const bar = m.querySelector("#lvbar"); if (bar && bar.style.width !== D.bar) bar.style.width = D.bar;
        const c = m.querySelector("#lvclock"); if (c) { const v = M0.clock(); if (c.textContent !== v) c.textContent = v; }
        if (window.L) drawMap(m); // legt die Karte auch an, falls die Fahrt beim Öffnen noch nicht geladen war
      };
      if (window.L) drawMap(main); else leaflet().then(() => !stop && drawMap(main), () => {});
      bindCards(main);
      const nrSave = async (nr, model, btn) => {
        btn.disabled = true; const r = await nummerSpeichern(id, nr, model); if (btn.isConnected) btn.disabled = false;
        toast(r.t); if (r.ok && !stop) paint0();
      };
      const teilSave = async (nr, btn) => {
        btn.disabled = true; const ok = await teilSpeichern(id, nr); if (btn.isConnected) btn.disabled = false;
        if (!ok) toast("Nicht gespeichert, kein Netz?"); else { if (nr) toast(`Gespeichert: ${nr}`); if (!stop) paint0(); }
      };
      main.addEventListener("submit", (e) => {
        if (e.target.id !== "lvnr") return;
        e.preventDefault(); nrSave(e.target.querySelector("#lvnr-in").value, e.target.querySelector("#lvnr-m")?.value || "", e.target.querySelector(".row .btn"));
      });
      main.addEventListener("click", (e) => {
        const teil = e.target.closest("[data-teil]"); if (teil) return teilSave(teil.dataset.teil, teil);
        const mate = e.target.closest("[data-nrmate]"); if (mate) return nrSave(mate.dataset.nrmate, "", mate);
        const fs = e.target.closest("[data-fzs]"), car = e.target.closest("[data-car]"), tb = e.target.closest("[data-tab]");
        if (tb) {
          M0.setTab(tb.dataset.tab); paint0();
          if (tb.classList.contains("lv-hint")) main.querySelector(".lv-tabs")?.scrollIntoView({ block: "start", behavior: "smooth" });
          return;
        }
        if (e.target.closest("[data-cnall]")) { M0.moreConn(); return paint0(); }
        if (e.target.closest("[data-past]")) { M0.togglePast(); return paint0(); }
        if (fs) { M0.setStop(+fs.dataset.fzs); return paint0(); }
        if (car) { M0.setCar(+car.dataset.car); return paint0(); }
        const sit = e.target.closest("[data-sit]"); if (sit) { sit.disabled = true; return void M0.sitHere().then((m) => { if (m) toast(m); if (!stop) paint0(); }); }
        if (e.target.closest("[data-ruhestop]")) return ruheStop();
        if (e.target.closest("[data-ruhe]")) return M0.ruhe(() => !stop && paint0());
        const cont = e.target.closest("[data-cont]"), b = e.target.closest("[data-cn]"), to = cont ? M0.goOn(cont.dataset.cont === "zug") : b ? M0.take(b.dataset.cn) : "";
        if (to) location.hash = to;
      });
      const off = M0.start(paint0, () => fast(main));
      return () => { stop = true; off(); map?.remove(); map = null; trainM = gpsM = null; };
    },
  };
}
let paint = () => {};
