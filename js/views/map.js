import { S, mine } from "../store.js";
import { html, esc } from "../lib/util.js";
import { years } from "../lib/stats.js";
import { pct } from "../lib/netz.js";
import { lastStand } from "../netz.js";
import { makeMap, lineOf, ensureRoutes, needsRoute, leaflet } from "../maps.js";
import { lineMark } from "../lib/sync.js";
import { drawLines } from "../motion.js";
import { keepAwake } from "../wakelock.js";
import { toast, icon as icons } from "../ui.js";
import { trainLayer, KINDS } from "../trainlayer.js";
import { liveTrips, tripsOf, lineStyle, overview, rideInfo, livePins, liveSource, myPlace } from "../kartenseite.js";

let scope = "meine", year = "", kind = "";

export function mapView(pre) {
  if (pre) scope = pre;
  let map, layer, zug = null; // zug: Karte «Züge» (alle Züge der Schweiz)
  const trips = () => tripsOf(scope, year);
  const controls = () => html`<div class="row" style="margin-bottom:10px"><div class="seg grow"><button class="${scope === "meine" ? "on" : ""}" data-s="meine">Meine</button><button class="${scope === "alle" ? "on" : ""}" data-s="alle">Alle</button><button class="${scope === "live" ? "on" : ""}" data-s="live">Unterwegs${liveTrips().length ? ` (${liveTrips().length})` : ""}</button><button class="${scope === "zuege" ? "on" : ""}" data-s="zuege">Züge</button></div></div>
    ${scope === "zuege" ? html`<div class="chips scroll" style="margin-bottom:10px">${KINDS.map(([k, n]) => html`<button class="chip ${kind === k ? "on" : ""}" data-k="${k}">${n}</button>`)}</div>` : ""}
    ${scope !== "live" && scope !== "zuege" && years(S.trips).length > 1 ? html`<div class="chips scroll" style="margin-bottom:10px"><button class="chip ${year === "" ? "on" : ""}" data-y="">Alle Jahre</button>${years(S.trips).map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : ""}
    ${scope === "meine" ? html`<a class="nz-link" href="#/netz"><b class="grow">Schweiz freifahren</b>${lastStand(S.me.id) ? html`<span class="mu">${pct(lastStand(S.me.id).part, 1)}</span>` : ""}<span class="chev">›</span></a>` : ""}`;

  let fit = true, liveLayer, live = null, meDot = null; // live: geteilte Standorte, siehe kartenseite.js
  // Infokarte: erstes Tippen zeigt Name, Zug, Strecke und Ankunft, erst der Knopf öffnet die Fahrt.
  // Sie hängt an der Karte (nicht am Punkt), damit sie das Neuzeichnen alle 2 s übersteht und dem Zug folgt.
  let pop = null, popKey = "";
  const popOpen = () => pop && map?.hasLayer(pop);
  function info(key, pos, content) {
    pop = L.popup({ maxWidth: 280, minWidth: 200, className: "mapinfo", autoPanPadding: [16, 16] }).setLatLng(pos).setContent(content).openOn(map);
    popKey = key;
  }
  const card = (t, extra) => { const r = rideInfo(t); return `<div class="mi-who"><b>${esc(r.who)}</b>${r.line ? ` · ${esc(r.line)}` : ""}</div><div>${esc(r.way)}</div><div class="mi-mu">${r.arr}${r.late ? ` <span class="late">${r.late}</span>` : ""}${extra ? "<br>" + extra : ""}</div><a class="btn sm" href="#/fahrt/${r.id}">Fahrt öffnen</a>`; };
  const infoHtml = (rows) => `<div class="livelist">${rows.map(({ t, extra }) => `<div class="mi">${card(t, extra)}</div>`).join("")}</div>`;
  // Punkte der laufenden Fahrten (in jeder Ansicht). → Positionen
  function drawLive() {
    liveLayer.clearLayers();
    if (scope === "zuege") return []; // eigene Ebene, siehe trainlayer.js
    const now = Date.now(), out = [], keys = new Set();
    // Eigene Fahrt läuft und «Unterwegs» ist offen: Bildschirm anlassen
    keepAwake(scope === "live" && liveTrips(now).some((t) => t.user_id === S.me.id));
    for (const g of livePins(live?.locs() || [], (p) => { const q = map.latLngToLayerPoint(p); return [q.x, q.y]; }, (xy) => map.layerPointToLatLng(xy), now)) {
      const man = g.kind === "person", w = man ? 26 : 30, content = infoHtml(g.rows);
      const icon = L.divIcon({ className: g.kind.replace("train", "live") + "pin" + (g.own ? " own" : ""), html: `<span>${icons[g.icon]}</span>${g.n > 1 ? `<i class="livecount">${g.n}</i>` : ""}`, iconSize: [w, w], iconAnchor: [w / 2, w / 2] });
      L.marker(g.pos, { icon, title: g.title, keyboard: true, zIndexOffset: man ? 500 : 0 }).addTo(liveLayer).on("click", () => info(g.key, g.pos, content));
      out.push(...g.all); keys.add(g.key); follow(g.key, g.pos, content);
      if (g.acc) L.circle(g.pos, { radius: g.acc, color: g.own ? "#40609f" : "#16a34a", weight: 1, fillOpacity: .08, interactive: false }).addTo(liveLayer);
    }
    // Offene Infokarte, deren Punkt verschwunden ist (Fahrt zu Ende, Gruppe beim Zoomen geteilt): schliessen
    if (popOpen() && !keys.has(popKey)) map.closePopup(pop);
    return out;
  }
  // Offene Infokarte mitführen: Position nachziehen, Inhalt nur bei Änderung ersetzen (sonst flackert der Knopf)
  function follow(key, pos, content) {
    if (!popOpen() || key !== popKey) return;
    pop.setLatLng(pos); if (pop.getContent() !== content) pop.setContent(content);
  }
  // Ganze Auswahl zeigen (Strecken bzw. laufende Fahrten)
  function showAll(main) { fit = true; draw(main); }
  // Auf mich: eigener GPS-Punkt, sonst eigene laufende Fahrt, sonst Standort des Handys
  function toMe() {
    const p = myPlace();
    if (p) return map.setView(p, Math.max(map.getZoom(), 12));
    if (!navigator.geolocation) return toast("Standort ist auf diesem Gerät nicht verfügbar.");
    navigator.geolocation.getCurrentPosition((g) => {
      if (!map) return;
      const c = [g.coords.latitude, g.coords.longitude];
      meDot?.remove(); meDot = L.circleMarker(c, { radius: 7, color: "#fff", weight: 2, fillColor: "#40609f", fillOpacity: 1, interactive: false }).addTo(map);
      map.setView(c, Math.max(map.getZoom(), 12));
    }, () => toast("Standort nicht gefunden. Ist er für Komposition erlaubt?"), { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }
  let drawnSig = "", O = null, round = 0;
  /** Strecken und Bahnhöfe zeichnen; viele Strecken in Portionen, damit die Seite bedienbar bleibt */
  function lines(T, anim) {
    const nr = ++round, ways = []; layer.clearLayers();
    const dots = () => O.stops.forEach((s) => L.circleMarker(s.c, { radius: s.r, color: "#40609f", fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(esc(s.t)).addTo(layer));
    const part = (i) => {
      if (!map || nr !== round) return;
      for (const t of T.slice(i, i + 200)) { const line = lineOf(t), y = lineStyle(t, scope); if (line.length > 1) ways.push(L.polyline(line, { color: y.color, weight: 3.5, opacity: y.opacity, dashArray: y.dash }).addTo(layer)); }
      if (i + 200 < T.length) return void setTimeout(part, 0, i + 200);
      dots(); if (anim && T.length <= 200) drawLines(ways, 1100);
    };
    part(0);
  }
  function draw(main) {
    if (!map) return;
    if (scope === "zuege") {
      round++; layer.clearLayers(); drawnSig = "";
      drawLive(); keepAwake(false);
      if (fit) map.fitBounds([[45.8, 5.95], [47.82, 10.5]], { animate: false });
      fit = false; zug ||= trainLayer(map, (t) => { const el = main.querySelector("#msum"); if (el && el.textContent !== t) el.textContent = t; }, kind, main.querySelector("#mhint"));
      return;
    }
    zug?.stop(); zug = null;
    // Nur neu zeichnen, wenn sich an den Fahrten etwas geändert hat (jeder Abgleich mit dem Server meldet sich hier)
    const T = trips(), sig = `${scope} ${year} ` + T.map((t) => [t.id, lineMark(t) > 0, t.details?.rv, t.updated_at, t.km, t.to_station, t.category]).join(), neu = sig !== drawnSig;
    if (neu) { O = overview(T, scope, year); drawnSig = sig; }
    const now = drawLive(); live?.pull();
    const first = fit;
    const pts = scope === "live" && now.length ? now : O.stops.map((s) => s.c);
    if (pts.length && fit) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: scope === "live" ? 12 : 11, animate: false });
    fit = false; if (neu) lines(T, first && scope !== "live"); // erst nach dem Ausschnitt: sonst rechnet Leaflet jede Linie zweimal
    const sum = main.querySelector("#msum");
    if (O.none) sum.innerHTML = 'Noch keine Fahrten. Nach dem ersten Check-in siehst du hier deine Strecken. <a href="#/checkin">Jetzt einchecken →</a>'; else sum.textContent = O.text;
  }
  // Legende als kleines ⓘ, damit die Karte Platz hat
  const legend = () => html`<details class="minfo"><summary aria-label="Legende">ⓘ</summary><ul class="mu">
    <li>Zug unterwegs: Ort geschätzt aus Fahrplan und Verspätung</li><li>Person mit geteiltem GPS-Standort</li>
    <li><i class="lg-dot"></i> Bahnhof, je grösser, desto öfter</li><li><i class="lg-line"></i> eigene Strecke (Farbe je Verkehrsmittel), <i class="lg-line o"></i> andere</li>
    <li>Zahl am Punkt: mehrere im gleichen Zug oder am gleichen Ort</li>
    <li>Züge: <i class="zdot ok"></i> unter 3 Min., <i class="zdot mid"></i> 3 bis 5, <i class="zdot bad"></i> ab 6 Min. zu spät, <i class="zdot"></i> keine Echtzeit. Ort berechnet, kein GPS. Daten: opentransportdata.swiss, BAV, im Ausland <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a></li></ul></details>`;
  const shell = () => html`<div id="mctl">${controls()}</div><div class="row msumrow"><div class="mu grow" id="msum"></div>${legend()}</div>
    <div class="mapwrap"><div id="map" class="map full"></div><div id="mhint" class="mhint" role="status" hidden></div><div class="mfab"><button class="mbtn" data-me aria-label="Auf mich zentrieren">Auf mich</button><button class="mbtn" data-all aria-label="Alles zeigen">Alles zeigen</button></div></div>`;
  // Handy: Karte bis knapp über die untere Leiste, ohne leere Fläche darunter. PC: bis zum Fensterrand.
  function fitHeight(main, last = false) {
    const el = main.querySelector("#map"); if (!el) return;
    const band = document.getElementById("lband"), nav = (band && !band.hidden && band.offsetHeight ? band : document.querySelector("nav.tabs")), nt = nav?.offsetTop, bottom = nt > innerHeight / 2 ? innerHeight - nt : 0; // offsetTop: die Lage ohne laufende Animation
    let top = 0; for (let e = el; e; e = e.offsetParent) top += e.offsetTop;
    el.style.height = Math.max(280, Math.round(innerHeight - top - bottom - (bottom ? 10 : 30))) + "px";
    map?.invalidateSize();
    // Nach dem Zeichnen nochmals: Kommt die Schrift genau dazwischen, sind die Zeilen darüber wieder gleich hoch wie zuvor und der ResizeObserver meldet nichts
    if (!last) requestAnimationFrame(() => requestAnimationFrame(() => map && el.isConnected && fitHeight(main, true)));
  }

  return {
    title: "Karte", html: shell, keepScroll: true,
    refresh(main) { draw(main); },
    mount(main) {
      let stop = false;
      const start = () => {
        if (stop) return;
        fitHeight(main);
        map = makeMap(main.querySelector("#map")); layer = L.layerGroup().addTo(map); liveLayer = L.layerGroup().addTo(map); draw(main); fitHeight(main);
        map.on("zoomend", () => map && drawLive());
      };
      if (window.L) start(); else leaflet().then(start, () => { main.querySelector("#map").innerHTML = '<div class="empty">Karte konnte nicht geladen werden.</div>'; });
      main.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.me !== undefined) return map && toMe();
        if (b.dataset.all !== undefined) return map && showAll(main);
        if (b.dataset.s) scope = b.dataset.s; else if (b.dataset.y !== undefined) year = b.dataset.y;
        else if (b.dataset.k !== undefined) { kind = b.dataset.k; main.querySelectorAll("[data-k]").forEach((x) => x.classList.toggle("on", x === b)); return zug?.kind(kind); }
        else return;
        fit = true; main.querySelector("#mctl").innerHTML = String(controls()); map?.closePopup(); draw(main); fitHeight(main);
      });
      const onResize = () => fitHeight(main); addEventListener("resize", onResize);
      // Kopfzeile, untere Leiste und Zeilen über der Karte ändern ihre Höhe (Schrift kommt später, Text bricht um): Karte passt sich an
      const above = new ResizeObserver(() => map && fitHeight(main)); [main.parentElement.querySelector("header.top"), document.querySelector("nav.tabs"), document.getElementById("lband"), ...main.querySelectorAll("#mctl,.msumrow")].forEach((e) => e && above.observe(e));
      ensureRoutes(mine().filter(needsRoute), () => { if (!stop) { drawnSig = ""; draw(main); } }); // neue Linie: sicher neu zeichnen
      live = liveSource(() => { if (!stop && map) drawLive(); });
      return () => { stop = true; removeEventListener("resize", onResize); above.disconnect(); keepAwake(false); live.stop(); live = null; zug?.stop(); zug = null; map?.remove(); map = null; };
    },
  };
}
