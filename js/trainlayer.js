// Karte «Züge»: alle Züge der Schweiz und, nahe herangezoomt, jene im Ausland als Punkte, auf einer Leinwand gezeichnet (schnell genug für viele hundert Züge).
import { esc } from "./lib/util.js";
import { KINDS, trainName as label, dotStyle, trainInfo, trainsNow, trainSource } from "./zugseite.js";
export { KINDS };

/** onText(text) bekommt die Zeile über der Karte, hint ist das Feld für den Hinweis auf der Karte. → { stop(), kind(k) } */
export function trainLayer(map, onText, kind = "", hint = null) {
  const canvas = L.canvas({ padding: .3, tolerance: 10 }), group = L.layerGroup().addTo(map), dots = new Map();
  let src = null, net = null, dead = false, pop = null, sel = null;
  const card = (x) => {
    const i = trainInfo(net, x);
    return `<div class="mi-who"><b>${esc(i.name)}</b>${i.nr ? ` · ${esc(i.nr)}` : ""}</div><div>${esc(i.way)}</div>
      <div class="mi-mu"><span class="zt ${i.lv}">${i.late}</span><br>${i.rows.map((r) => `${r.k}: ${esc(r.t)}${r.late ? ` <span class="late">${r.late}</span>` : ""}<br>`).join("")}${esc(i.op)}</div>`;
  };
  function draw() {
    if (dead || !net) return;
    const z = map.getZoom(), B = map.getBounds(), { list, text, hint: tip, names } = trainsNow(src, { z, box: [B.getSouth(), B.getWest(), B.getNorth(), B.getEast()] }, kind), box = B.pad(.2), seen = new Set();
    for (const x of list) {
      const key = x.r, inside = box.contains(x.p); if (!inside && sel !== key) continue;
      seen.add(key);
      const style = dotStyle(x, z);
      let m = dots.get(key);
      if (!m) { m = L.circleMarker(x.p, { renderer: canvas, color: "#fff", weight: 1.5, fillOpacity: .95, ...style }).addTo(group).on("click", () => open(m.x)); dots.set(key, m); }
      else { m.setLatLng(x.p); if (m.options.radius !== style.radius || m.options.fillColor !== style.fillColor) { m.setRadius(style.radius); m.setStyle(style); } }
      m.x = x;
      if (names && inside !== !!m.getTooltip()) { if (inside) m.bindTooltip(esc(label(x)), { permanent: true, direction: "right", offset: [8, 0], className: "ztip" }); else m.unbindTooltip(); }
      else if (!names && m.getTooltip()) m.unbindTooltip();
    }
    for (const [k, m] of dots) if (!seen.has(k)) { m.remove(); dots.delete(k); }
    if (sel) {
      const m = dots.get(sel);
      if (!m || !map.hasLayer(pop)) { if (!m && pop) map.closePopup(pop); sel = null; }
      else { pop.setLatLng(m.x.p); const c = card(m.x); if (pop.getContent() !== c) pop.setContent(c); }
    }
    onText(text); if (hint && hint.textContent !== tip) { hint.textContent = tip; hint.hidden = !tip; }
  }
  function open(x) {
    sel = x.r; pop = L.popup({ maxWidth: 280, minWidth: 200, className: "mapinfo", autoPanPadding: [16, 16] }).setLatLng(x.p).setContent(card(x)).openOn(map);
  }
  onText("Züge werden geladen …");
  src = trainSource(() => { net = src.net(); draw(); }, onText);
  const iv = setInterval(() => { if (!document.hidden) draw(); }, 2000);
  map.on("moveend zoomend", draw);
  return {
    kind(k) { kind = k; draw(); },
    stop() { dead = true; clearInterval(iv); src.stop(); map.off("moveend zoomend", draw); if (pop) map.closePopup(pop); group.remove(); canvas.remove(); if (hint) hint.hidden = true; },
  };
}
