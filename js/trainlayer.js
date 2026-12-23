// Karte «Züge»: alle Züge der Schweiz als Punkte, auf einer Leinwand gezeichnet (schnell genug für viele hundert Züge).
import { esc } from "./lib/util.js";
import { hm } from "./lib/format.js";
import { onTheWay, lateLevel, lateText, summary } from "./lib/trains.js";
import { loadTrains, loadDelays } from "./trains.js";

const COL = { "": "#6b7280", ok: "#15803d", mid: "#d97706", bad: "#b91c1c" };
export const KINDS = [["", "Alle"], ["fern", "Fernverkehr"], ["regio", "Regional"], ["late", "Verspätet"]];
const shows = (k, x) => !k || (k === "late" ? x.late !== null && x.late >= 180 : (k === "fern") === x.r.T.far);

/** onText(text) bekommt die Zeile über der Karte. → { stop(), kind(k) } */
export function trainLayer(map, onText, kind = "") {
  const canvas = L.canvas({ padding: .3, tolerance: 10 }), group = L.layerGroup().addTo(map), dots = new Map();
  let net = null, live = false, dead = false, pop = null, sel = null;
  const label = (x) => x.r.T.line || x.r.T.cat;
  const card = (x) => {
    const { T, t0, late } = x.r, i = x.next, name = (k) => net.stops[T.st[k]][0], at = (k) => t0 + T.arr[k] * 6e4, off = (k) => t0 + T.dep[k] * 6e4;
    const lv = lateLevel(x.late), last = T.st.length - 1, row = (k) => `${esc(name(k))} an ${hm(at(k), "Europe/Zurich")}${k < last ? `, ab ${hm(off(k), "Europe/Zurich")}` : ""}${late && late[k] >= 60 ? ` <span class="late">+${Math.floor(late[k] / 60)}′</span>` : ""}`;
    return `<div class="mi-who"><b>${esc(label(x))}</b>${T.nr ? ` · Zug ${esc(T.nr)}` : ""}</div><div>${esc(name(0))} → ${esc(T.dest || name(last))}</div>
      <div class="mi-mu"><span class="zt ${lv}">${lateText(x.late)}</span><br>${i < last ? `Nächster Halt: ${row(i)}<br>` : ""}Ziel: ${row(last)}<br>${esc(T.op)}</div>`;
  };
  function draw() {
    if (dead || !net) return;
    const all = onTheWay(net, Date.now()), L0 = all.filter((x) => shows(kind, x)), z = map.getZoom(), names = z >= 11, box = map.getBounds().pad(.2), seen = new Set();
    for (const x of L0) {
      const key = x.r, inside = box.contains(x.p); if (!inside && sel !== key) continue;
      seen.add(key);
      const style = { radius: (z >= 11 ? 8 : z >= 9 ? 6 : 4) + (x.r.T.far ? 1 : 0), fillColor: COL[lateLevel(x.late)] };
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
    onText((kind ? `${L0.length} von ${summary(all)}` : summary(all)) + (live ? "" : " · nur Fahrplan, ohne Echtzeit"));
  }
  function open(x) {
    sel = x.r; pop = L.popup({ maxWidth: 280, minWidth: 200, className: "mapinfo", autoPanPadding: [16, 16] }).setLatLng(x.p).setContent(card(x)).openOn(map);
  }
  const pull = async () => { if (dead || document.hidden || !net) return; const ok = await loadDelays(); if (!dead) { live = ok; draw(); } };
  onText("Züge werden geladen …");
  loadTrains().then((n) => { if (dead) return; net = n; draw(); pull(); }, () => { if (!dead) onText("Die Züge konnten nicht geladen werden. Bitte später nochmals versuchen."); });
  const iv = setInterval(() => { if (!document.hidden) draw(); }, 2000), iv2 = setInterval(pull, 6e4);
  map.on("moveend zoomend", draw); document.addEventListener("visibilitychange", pull);
  return {
    kind(k) { kind = k; draw(); },
    stop() { dead = true; clearInterval(iv); clearInterval(iv2); map.off("moveend zoomend", draw); document.removeEventListener("visibilitychange", pull); if (pop) map.closePopup(pop); group.remove(); canvas.remove(); },
  };
}
