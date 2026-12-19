import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { years } from "../lib/stats.js";
import { num } from "../lib/format.js";
import { makeMap, lineOf, ensureRoutes, needsRoute, leaflet } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { isActive, delayOf, refreshDelay, progressOf } from "../live.js";
import { clusterNear } from "../lib/livepos.js";
import { livePositions, ownPos, onOwnPos, subscribeLive } from "../locshare.js";
import { keepAwake } from "../wakelock.js";
import { hm, arrTz } from "../lib/format.js";

// Laufende Fahrten: eigene immer, fremde nur wenn nicht privat
const liveTrips = (now = Date.now()) => S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private));
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let scope = "meine", year = "";

export function mapView(pre) {
  if (pre === "live") scope = "live";
  let map, layer;
  const trips = () => (scope === "live" ? liveTrips() : (scope === "meine" ? mine() : S.trips).filter((t) => !year || t.traveled_on.startsWith(year)));
  const controls = () => html`<div class="row" style="margin-bottom:10px"><div class="seg grow"><button class="${scope === "meine" ? "on" : ""}" data-s="meine">Meine</button><button class="${scope === "alle" ? "on" : ""}" data-s="alle">Alle</button><button class="${scope === "live" ? "on" : ""}" data-s="live">Unterwegs${liveTrips().length ? ` (${liveTrips().length})` : ""}</button></div></div>
    ${scope !== "live" && years(S.trips).length > 1 ? html`<div class="chips scroll" style="margin-bottom:10px"><button class="chip ${year === "" ? "on" : ""}" data-y="">Alle Jahre</button>${years(S.trips).map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : ""}`;

  let fit = true, liveLayer, locs = [], locsAt = 0;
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
    for (const g of clusterNear(items)) {
      const T = g.items.map((i) => i.t), own = T.some((t) => t.user_id === S.me.id), n = T.length;
      const pos = n === 1 ? g.items[0].p : map.layerPointToLatLng(g.xy);
      const icon = L.divIcon({ className: "livepin" + (own ? " own" : ""), html: `<span>${infoOf(T[0]).icon}</span>${n > 1 ? `<i class="livecount">${n}</i>` : ""}`, iconSize: [30, 30], iconAnchor: [15, 15] });
      const line = (t) => { const d = delayOf(t); return `<b>${esc(t.rider)}</b> · ${esc(t.train || "")}<br>${esc(t.from_station)} → ${esc(t.to_station)}<br>an ${hm(+new Date(t.arr) + d * 6e4, arrTz(t))}${d ? ` (+${d}′)` : ""}`; };
      const m = L.marker(pos, { icon, title: n > 1 ? `${n} unterwegs: ${T.map((t) => t.rider).join(", ")}` : `${T[0].rider} unterwegs`, keyboard: true }).addTo(liveLayer);
      if (n === 1) m.bindTooltip(line(T[0])).on("click", () => { location.hash = "#/fahrt/" + T[0].id; });
      else m.bindTooltip(T.map((t) => `<b>${esc(t.rider)}</b> · ${esc(t.train || "")}`).join("<br>"))
        .bindPopup(`<div class="livelist">${T.map((t) => `<a href="#/fahrt/${t.id}">${line(t)}</a>`).join("")}</div>`, { maxWidth: 260 });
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
      const icon = L.divIcon({ className: "personpin" + (own ? " own" : ""), html: `<span>🧍</span>${n > 1 ? `<i class="livecount">${n}</i>` : ""}`, iconSize: [26, 26], iconAnchor: [13, 13] });
      const tip = g.items.map(({ t, r }) => `<b>${esc(t.rider)}</b> · GPS ${ago(r)}${r.acc ? ` · ±${r.acc} m` : ""}`).join("<br>");
      const m = L.marker(pos, { icon, title: `Standort von ${g.items.map((i) => i.t.rider).join(", ")}`, keyboard: true, zIndexOffset: 500 }).bindTooltip(tip).addTo(liveLayer);
      if (n === 1) m.on("click", () => { location.hash = "#/fahrt/" + g.items[0].t.id; });
      if (n === 1 && g.items[0].r.acc > 50) L.circle(pos, { radius: g.items[0].r.acc, color: own ? "#c60018" : "#16a34a", weight: 1, fillOpacity: .08, interactive: false }).addTo(liveLayer);
    }
    return out;
  }
  function draw(main) {
    if (!map) return;
    layer.clearLayers();
    const T = trips(), seen = {};
    let km = 0;
    T.forEach((t) => {
      const line = lineOf(t); km += t.km;
      if (line.length > 1) L.polyline(line, { color: t.user_id === S.me.id ? infoOf(t).color : "#2563eb", weight: 3.5, opacity: scope === "alle" ? .45 : .6, dashArray: infoOf(t).dash }).addTo(layer);
      (t.stops || []).filter((s) => s.c && s.n).forEach((s) => { (seen[s.n] ||= { c: s.c, n: 0 }).n++; });
    });
    Object.entries(seen).forEach(([name, s]) => L.circleMarker(s.c, { radius: Math.min(4 + Math.sqrt(s.n), 11), color: "#c60018", fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(`${name} · ${s.n}×`).addTo(layer));
    const live = drawLive(); pullLocs();
    const pts = scope === "live" && live.length ? live : Object.values(seen).map((s) => s.c);
    if (pts.length && fit) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: scope === "live" ? 12 : 11, animate: false });
    fit = false;
    const sum = main.querySelector("#msum");
    if (scope === "live") sum.textContent = T.length ? `${T.length} ${T.length === 1 ? "Fahrt" : "Fahrten"} gerade unterwegs · 🚆 geschätzt aus Fahrplan und Verspätung, 🧍 GPS-Standort (wenn geteilt)` : "Gerade ist niemand unterwegs.";
    else if (T.length) sum.textContent = `${T.length} Fahrten · ${num(km)} km · ${Object.keys(seen).length} Bahnhöfe`;
    else sum.innerHTML = scope === "meine" && !year ? 'Noch keine Fahrten. Nach dem ersten Check-in siehst du hier deine Strecken. <a href="#/checkin">Jetzt einchecken →</a>' : "Keine Fahrten in dieser Auswahl.";
  }
  const shell = () => html`<div id="mctl">${controls()}</div><div class="mu" id="msum" style="margin:0 2px 8px"></div><div id="map" class="map"></div>`;

  return {
    title: "Karte", html: shell, keepScroll: true,
    refresh(main) { draw(main); },
    mount(main) {
      let stop = false;
      const start = () => {
        if (stop) return;
        map = makeMap(main.querySelector("#map")); layer = L.layerGroup().addTo(map); liveLayer = L.layerGroup().addTo(map); draw(main);
        map.on("zoomend", () => map && drawLive());
      };
      if (window.L) start(); else leaflet().then(start, () => { main.querySelector("#map").innerHTML = '<div class="empty">Karte konnte nicht geladen werden.</div>'; });
      main.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.s) scope = b.dataset.s; else if (b.dataset.y !== undefined) year = b.dataset.y; else return;
        fit = true; main.querySelector("#mctl").innerHTML = String(controls()); draw(main);
      });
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
      return () => { stop = true; keepAwake(false); clearInterval(iv); clearInterval(iv2); offOwn(); offRt(); map?.remove(); map = null; };
    },
  };
}
