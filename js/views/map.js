import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { years } from "../lib/stats.js";
import { num } from "../lib/format.js";
import { makeMap, lineOf, ensureRoutes, needsRoute } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { isActive, delayOf, refreshDelay } from "../live.js";
import { positionOf } from "../lib/livepos.js";
import { hm, arrTz } from "../lib/format.js";

// Laufende Fahrten: eigene immer, fremde nur wenn nicht privat
const liveTrips = (now = Date.now()) => S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private));
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let scope = "meine", year = "";

export function mapView() {
  let map, layer;
  const trips = () => (scope === "live" ? liveTrips() : (scope === "meine" ? mine() : S.trips).filter((t) => !year || t.traveled_on.startsWith(year)));
  const controls = () => html`<div class="row" style="margin-bottom:10px"><div class="seg grow"><button class="${scope === "meine" ? "on" : ""}" data-s="meine">Meine</button><button class="${scope === "alle" ? "on" : ""}" data-s="alle">Alle</button><button class="${scope === "live" ? "on" : ""}" data-s="live">Unterwegs${liveTrips().length ? ` (${liveTrips().length})` : ""}</button></div></div>
    ${scope !== "live" && years(S.trips).length > 1 ? html`<div class="chips scroll" style="margin-bottom:10px"><button class="chip ${year === "" ? "on" : ""}" data-y="">Alle Jahre</button>${years(S.trips).map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : ""}`;

  let fit = true, liveLayer;
  // Punkte der laufenden Fahrten (in jeder Ansicht). → Positionen
  function drawLive() {
    liveLayer.clearLayers();
    const now = Date.now(), out = [];
    for (const t of liveTrips(now)) {
      const p = positionOf(t, now, delayOf(t));
      if (!p) continue;
      out.push(p);
      const d = delayOf(t), own = t.user_id === S.me.id;
      const icon = L.divIcon({ className: "livepin" + (own ? " own" : ""), html: `<span>${infoOf(t).icon}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
      L.marker(p, { icon, title: `${t.rider} unterwegs`, keyboard: true }).bindTooltip(`<b>${esc(t.rider)}</b> · ${esc(t.train || "")}<br>${esc(t.from_station)} → ${esc(t.to_station)}<br>an ${hm(+new Date(t.arr) + d * 6e4, arrTz(t))}${d ? ` (+${d}′)` : ""}`)
        .on("click", () => { location.hash = "#/fahrt/" + t.id; }).addTo(liveLayer);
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
    const live = drawLive();
    const pts = scope === "live" && live.length ? live : Object.values(seen).map((s) => s.c);
    if (pts.length && fit) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: scope === "live" ? 12 : 11, animate: false });
    fit = false;
    const sum = main.querySelector("#msum");
    if (scope === "live") sum.textContent = T.length ? `${T.length} ${T.length === 1 ? "Fahrt" : "Fahrten"} gerade unterwegs · Position geschätzt aus Fahrplan und Verspätung` : "Gerade ist niemand unterwegs.";
    else if (T.length) sum.textContent = `${T.length} Fahrten · ${num(km)} km · ${Object.keys(seen).length} Bahnhöfe`;
    else sum.innerHTML = scope === "meine" && !year ? 'Noch keine Fahrten. Nach dem ersten Check-in siehst du hier deine Strecken. <a href="#/checkin">Jetzt einchecken →</a>' : "Keine Fahrten in dieser Auswahl.";
  }
  const shell = () => html`<div id="mctl">${controls()}</div><div class="mu" id="msum" style="margin:0 2px 8px"></div><div id="map" class="map"></div>`;

  return {
    title: "Karte", html: shell, keepScroll: true,
    refresh(main) { draw(main); },
    mount(main) {
      map = makeMap(main.querySelector("#map")); layer = L.layerGroup().addTo(map); liveLayer = L.layerGroup().addTo(map); draw(main);
      main.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.s) scope = b.dataset.s; else if (b.dataset.y !== undefined) year = b.dataset.y; else return;
        fit = true; main.querySelector("#mctl").innerHTML = String(controls()); draw(main);
      });
      let stop = false;
      ensureRoutes(mine().filter(needsRoute), () => { if (!stop) draw(main); });
      // Laufende Fahrten: alle 30 s weiterrücken, Verspätung höchstens 1× pro Minute holen
      const tick = () => { if (stop || document.hidden || !map) return; liveTrips().forEach((t) => refreshDelay(t, () => !stop && map && drawLive())); drawLive(); };
      tick();
      const iv = setInterval(tick, 30000);
      return () => { stop = true; clearInterval(iv); map?.remove(); map = null; };
    },
  };
}
