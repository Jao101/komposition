import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { years } from "../lib/stats.js";
import { num } from "../lib/format.js";
import { makeMap, lineOf, ensureRoutes, needsRoute } from "../maps.js";
import { infoOf } from "../lib/modes.js";

let scope = "meine", year = "";

export function mapView() {
  let map, layer;
  const trips = () => (scope === "meine" ? mine() : S.trips).filter((t) => !year || t.traveled_on.startsWith(year));
  const controls = () => html`<div class="row" style="margin-bottom:10px"><div class="seg grow"><button class="${scope === "meine" ? "on" : ""}" data-s="meine">Meine</button><button class="${scope === "alle" ? "on" : ""}" data-s="alle">Alle</button></div></div>
    ${years(S.trips).length > 1 ? html`<div class="chips scroll" style="margin-bottom:10px"><button class="chip ${year === "" ? "on" : ""}" data-y="">Alle Jahre</button>${years(S.trips).map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : ""}`;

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
    const pts = Object.values(seen).map((s) => s.c);
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 11, animate: false });
    const sum = main.querySelector("#msum");
    if (T.length) sum.textContent = `${T.length} Fahrten · ${num(km)} km · ${Object.keys(seen).length} Bahnhöfe`;
    else sum.innerHTML = scope === "meine" && !year ? 'Noch keine Fahrten. Nach dem ersten Check-in siehst du hier deine Strecken. <a href="#/checkin">Jetzt einchecken →</a>' : "Keine Fahrten in dieser Auswahl.";
  }
  const shell = () => html`<div id="mctl">${controls()}</div><div class="mu" id="msum" style="margin:0 2px 8px"></div><div id="map" class="map"></div>`;

  return {
    title: "Karte", html: shell, keepScroll: true,
    refresh(main) { draw(main); },
    mount(main) {
      map = makeMap(main.querySelector("#map")); layer = L.layerGroup().addTo(map); draw(main);
      main.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.s) scope = b.dataset.s; else if (b.dataset.y !== undefined) year = b.dataset.y; else return;
        main.querySelector("#mctl").innerHTML = String(controls()); draw(main);
      });
      let stop = false;
      ensureRoutes(mine().filter(needsRoute), () => { if (!stop) draw(main); });
      return () => { stop = true; map?.remove(); map = null; };
    },
  };
}
