import { S, mine } from "../store.js";
import { html, esc } from "../lib/util.js";
import { years } from "../lib/stats.js";
import { pct } from "../lib/netz.js";
import { lastStand } from "../netz.js";
import { num, lineLabel } from "../lib/format.js";
import { makeMap, lineOf, ensureRoutes, needsRoute, leaflet } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { drawLines } from "../motion.js";
import { isActive, delayOf, refreshDelay, progressOf } from "../live.js";
import { clusterNear } from "../lib/livepos.js";
import { livePositions, ownPos, onOwnPos, subscribeLive } from "../locshare.js";
import { keepAwake } from "../wakelock.js";
import { hm, arrTz } from "../lib/format.js";
import { toast, icon as icons } from "../ui.js";
import { trainLayer, KINDS } from "../trainlayer.js";

// Laufende Fahrten: eigene immer, fremde nur wenn nicht privat
const liveTrips = (now = Date.now()) => S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private));

let scope = "meine", year = "", kind = "";

export function mapView(pre) {
  if (pre) scope = pre;
  let map, layer, zug = null; // zug: Karte «Züge» (alle Züge der Schweiz)
  const trips = () => (scope === "zuege" ? [] : scope === "live" ? liveTrips() : (scope === "meine" ? mine() : S.trips).filter((t) => !year || t.traveled_on.startsWith(year)));
  const controls = () => html`<div class="row" style="margin-bottom:10px"><div class="seg grow"><button class="${scope === "meine" ? "on" : ""}" data-s="meine">Meine</button><button class="${scope === "alle" ? "on" : ""}" data-s="alle">Alle</button><button class="${scope === "live" ? "on" : ""}" data-s="live">Unterwegs${liveTrips().length ? ` (${liveTrips().length})` : ""}</button><button class="${scope === "zuege" ? "on" : ""}" data-s="zuege">Züge</button></div></div>
    ${scope === "zuege" ? html`<div class="chips scroll" style="margin-bottom:10px">${KINDS.map(([k, n]) => html`<button class="chip ${kind === k ? "on" : ""}" data-k="${k}">${n}</button>`)}</div>` : ""}
    ${scope !== "live" && scope !== "zuege" && years(S.trips).length > 1 ? html`<div class="chips scroll" style="margin-bottom:10px"><button class="chip ${year === "" ? "on" : ""}" data-y="">Alle Jahre</button>${years(S.trips).map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : ""}
    ${scope === "meine" ? html`<a class="nz-link" href="#/netz"><b class="grow">Schweiz freifahren</b>${lastStand(S.me.id) ? html`<span class="mu">${pct(lastStand(S.me.id).part, 1)}</span>` : ""}<span class="chev">›</span></a>` : ""}`;

  let fit = true, liveLayer, locs = [], locsAt = 0, meDot = null;
  // Infokarte: erstes Tippen zeigt Name, Zug, Strecke und Ankunft, erst der Knopf öffnet die Fahrt.
  // Sie hängt an der Karte (nicht am Punkt), damit sie das Neuzeichnen alle 2 s übersteht und dem Zug folgt.
  let pop = null, popKey = "";
  const popOpen = () => pop && map?.hasLayer(pop);
  function info(key, pos, content) {
    pop = L.popup({ maxWidth: 280, minWidth: 200, className: "mapinfo", autoPanPadding: [16, 16] }).setLatLng(pos).setContent(content).openOn(map);
    popKey = key;
  }
  const arrival = (t) => { const d = delayOf(t); return `an ${hm(+new Date(t.arr) + d * 6e4, arrTz(t))}${d ? ` <span class="late">+${d}′</span>` : ""}`; };
  const card = (t, extra = "") => `<div class="mi-who"><b>${esc(t.rider)}</b>${lineLabel(t) ? ` · ${esc(lineLabel(t))}` : ""}</div><div>${esc(t.from_station)} → ${esc(t.to_station)}</div><div class="mi-mu">${arrival(t)}${extra}</div><a class="btn sm" href="#/fahrt/${t.id}">Fahrt öffnen</a>`;
  const infoHtml = (rows) => `<div class="livelist">${rows.map(([t, extra]) => `<div class="mi">${card(t, extra)}</div>`).join("")}</div>`;
  // Geteilte Standorte holen (höchstens alle 10 s), danach die Punkte neu zeichnen
  async function pullLocs(force) {
    if (!liveTrips().length) { locs = []; return; }
    if (!force && Date.now() - locsAt < 1e4) return;
    locsAt = Date.now(); locs = await livePositions();
    if (map) drawLive();
  }
  // Punkte der laufenden Fahrten (in jeder Ansicht). → Positionen
  function drawLive() {
    liveLayer.clearLayers();
    if (scope === "zuege") return []; // eigene Ebene, siehe trainlayer.js
    const now = Date.now(), out = [], items = [];
    // Eigene Fahrt läuft und «Unterwegs» ist offen: Bildschirm anlassen
    keepAwake(scope === "live" && liveTrips(now).some((t) => t.user_id === S.me.id));
    for (const t of liveTrips(now)) {
      const p = progressOf(t, now).point; // Fahrplan + Verspätung pro Halt (ohne GPS: das zeigt die Person)
      if (!p) continue;
      out.push(p);
      const pt = map.latLngToLayerPoint(p);
      items.push({ t, p, xy: [pt.x, pt.y] });
    }
    // Wer im gleichen Zug oder am gleichen Ort ist, wird ein Punkt mit Zahl (beim Hineinzoomen wieder einzeln)
    const keys = new Set();
    for (const g of clusterNear(items)) {
      const T = g.items.map((i) => i.t), own = T.some((t) => t.user_id === S.me.id), n = T.length;
      const pos = n === 1 ? g.items[0].p : map.layerPointToLatLng(g.xy);
      const icon = L.divIcon({ className: "livepin" + (own ? " own" : ""), html: `<span>${icons[infoOf(T[0]).icon]}</span>${n > 1 ? `<i class="livecount">${n}</i>` : ""}`, iconSize: [30, 30], iconAnchor: [15, 15] });
      const key = "t" + T.map((t) => t.id).sort().join(","), content = infoHtml(T.map((t) => [t]));
      L.marker(pos, { icon, title: n > 1 ? `${n} unterwegs: ${T.map((t) => t.rider).join(", ")}` : `${T[0].rider} unterwegs`, keyboard: true }).addTo(liveLayer)
        .on("click", () => info(key, pos, content));
      keys.add(key); follow(key, pos, content);
    }
    // Personen mit geteiltem GPS-Standort (echte Position, solange die App offen ist)
    const byTrip = new Map(liveTrips(now).map((t) => [t.id, t]));
    const P = [];
    const mineNow = ownPos(), rows = mineNow ? [...locs.filter((r) => r.user_id !== mineNow.user_id), mineNow] : locs;
    for (const r of rows) {
      const t = byTrip.get(r.trip_id); if (!t) continue;
      const p = [r.lat, r.lon]; out.push(p);
      const pt = map.latLngToLayerPoint(p); P.push({ t, r, p, xy: [pt.x, pt.y] });
    }
    const ago = (r) => { const s = Math.max(0, Math.round((now - new Date(r.updated_at)) / 1e3)); return s < 60 ? "gerade eben" : `vor ${Math.round(s / 60)} Min.`; };
    for (const g of clusterNear(P, 22)) {
      const n = g.items.length, own = g.items.some((i) => i.t.user_id === S.me.id);
      const pos = n === 1 ? g.items[0].p : map.layerPointToLatLng(g.xy);
      const icon = L.divIcon({ className: "personpin" + (own ? " own" : ""), html: `<span>${icons.user}</span>${n > 1 ? `<i class="livecount">${n}</i>` : ""}`, iconSize: [26, 26], iconAnchor: [13, 13] });
      const key = "p" + g.items.map((i) => i.t.id).sort().join(","), content = infoHtml(g.items.map(({ t, r }) => [t, `<br>GPS ${ago(r)}${r.acc ? ` · ±${r.acc} m` : ""}`]));
      L.marker(pos, { icon, title: `Standort von ${g.items.map((i) => i.t.rider).join(", ")}`, keyboard: true, zIndexOffset: 500 }).addTo(liveLayer)
        .on("click", () => info(key, pos, content));
      keys.add(key); follow(key, pos, content);
      if (n === 1 && g.items[0].r.acc > 50) L.circle(pos, { radius: g.items[0].r.acc, color: own ? "#40609f" : "#16a34a", weight: 1, fillOpacity: .08, interactive: false }).addTo(liveLayer);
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
    const own = ownPos(), t = liveTrips().find((x) => x.user_id === S.me.id), p = own ? [own.lat, own.lon] : t && progressOf(t, Date.now()).point;
    if (p) return map.setView(p, Math.max(map.getZoom(), 12));
    if (!navigator.geolocation) return toast("Standort ist auf diesem Gerät nicht verfügbar.");
    navigator.geolocation.getCurrentPosition((g) => {
      if (!map) return;
      const c = [g.coords.latitude, g.coords.longitude];
      meDot?.remove(); meDot = L.circleMarker(c, { radius: 7, color: "#fff", weight: 2, fillColor: "#40609f", fillOpacity: 1, interactive: false }).addTo(map);
      map.setView(c, Math.max(map.getZoom(), 12));
    }, () => toast("Standort nicht gefunden. Ist er für Komposition erlaubt?"), { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }
  function draw(main) {
    if (!map) return;
    layer.clearLayers();
    if (scope === "zuege") {
      drawLive(); keepAwake(false);
      if (fit) map.fitBounds([[45.8, 5.95], [47.82, 10.5]], { animate: false });
      fit = false; zug ||= trainLayer(map, (t) => { const el = main.querySelector("#msum"); if (el && el.textContent !== t) el.textContent = t; }, kind);
      return;
    }
    zug?.stop(); zug = null;
    const T = trips(), seen = {}, ways = [];
    let km = 0;
    T.forEach((t) => {
      const line = lineOf(t); km += t.km;
      if (line.length > 1) ways.push(L.polyline(line, { color: t.user_id === S.me.id ? infoOf(t).color : "#2f8a6f", weight: 3.5, opacity: scope === "alle" ? .45 : .6, dashArray: infoOf(t).dash }).addTo(layer));
      (t.stops || []).filter((s) => s.c && s.n && !s.x).forEach((s) => { (seen[s.n] ||= { c: s.c, n: 0 }).n++; });
    });
    Object.entries(seen).forEach(([name, s]) => L.circleMarker(s.c, { radius: Math.min(4 + Math.sqrt(s.n), 11), color: "#40609f", fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(esc(`${name} · ${s.n}×`)).addTo(layer));
    const live = drawLive(); pullLocs();
    const first = fit;
    const pts = scope === "live" && live.length ? live : Object.values(seen).map((s) => s.c);
    if (pts.length && fit) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: scope === "live" ? 12 : 11, animate: false });
    fit = false; if (first && scope !== "live") drawLines(ways, 1100);
    const sum = main.querySelector("#msum");
    if (scope === "live") sum.textContent = T.length ? `${T.length} ${T.length === 1 ? "Fahrt" : "Fahrten"} gerade unterwegs` : "Gerade ist niemand unterwegs.";
    else if (T.length) { const n = Object.keys(seen).length; sum.textContent = `${T.length} ${T.length === 1 ? "Fahrt" : "Fahrten"} · ${num(km)} km · ${n} ${n === 1 ? "Bahnhof" : "Bahnhöfe"}`; }
    else sum.innerHTML = scope === "meine" && !year ? 'Noch keine Fahrten. Nach dem ersten Check-in siehst du hier deine Strecken. <a href="#/checkin">Jetzt einchecken →</a>' : "Keine Fahrten in dieser Auswahl.";
  }
  // Legende als kleines ⓘ, damit die Karte Platz hat
  const legend = () => html`<details class="minfo"><summary aria-label="Legende">ⓘ</summary><ul class="mu">
    <li>Zug unterwegs: Ort geschätzt aus Fahrplan und Verspätung</li><li>Person mit geteiltem GPS-Standort</li>
    <li><i class="lg-dot"></i> Bahnhof, je grösser, desto öfter</li><li><i class="lg-line"></i> eigene Strecke (Farbe je Verkehrsmittel), <i class="lg-line o"></i> andere</li>
    <li>Zahl am Punkt: mehrere im gleichen Zug oder am gleichen Ort</li>
    <li>Züge: <i class="zdot ok"></i> unter 3 Min., <i class="zdot mid"></i> 3 bis 5, <i class="zdot bad"></i> ab 6 Min. zu spät, <i class="zdot"></i> keine Echtzeit. Ort berechnet, kein GPS. Daten: opentransportdata.swiss, BAV</li></ul></details>`;
  const shell = () => html`<div id="mctl">${controls()}</div><div class="row msumrow"><div class="mu grow" id="msum"></div>${legend()}</div>
    <div class="mapwrap"><div id="map" class="map full"></div><div class="mfab"><button class="mbtn" data-me aria-label="Auf mich zentrieren">Auf mich</button><button class="mbtn" data-all aria-label="Alles zeigen">Alles zeigen</button></div></div>`;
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
      ensureRoutes(mine().filter(needsRoute), () => { if (!stop) draw(main); });
      // Laufende Fahrten: alle 15 s weiterrücken und geteilte Standorte holen, Verspätung höchstens 1× pro Minute holen
      const tick = async () => {
        if (stop || document.hidden || !map) return;
        const L0 = liveTrips(); L0.forEach((t) => refreshDelay(t, () => !stop && map && drawLive()));
        await pullLocs(true);
        if (!stop && map) drawLive();
      };
      tick();
      // eigener GPS-Punkt kommt etwa jede Sekunde: höchstens alle 2 s neu zeichnen (Tooltips bleiben bedienbar)
      let ownAt = 0;
      const iv = setInterval(tick, 15000), offOwn = onOwnPos(() => { if (stop || !map || Date.now() - ownAt < 2e3) return; ownAt = Date.now(); drawLive(); });
      // Zug-Symbole alle 2 s weiterrücken (nur Rechnen, keine Abfrage)
      const iv2 = setInterval(() => { if (!stop && map && !document.hidden && liveTrips().length) drawLive(); }, 2000);
      // Standorte anderer sofort, sobald sie gesendet werden (Realtime)
      let raf = 0;
      const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (!stop && map) drawLive(); }); };
      const offRt = subscribeLive((r) => { locs = [...locs.filter((x) => x.user_id !== r.user_id), r]; redraw(); },
        (uid) => { if (uid) { locs = locs.filter((x) => x.user_id !== uid); redraw(); } });
      return () => { stop = true; removeEventListener("resize", onResize); above.disconnect(); keepAwake(false); clearInterval(iv); clearInterval(iv2); offOwn(); offRt(); zug?.stop(); zug = null; map?.remove(); map = null; };
    },
  };
}
