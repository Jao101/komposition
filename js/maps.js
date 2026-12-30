import { sb, railRoute, ojpTrack, harvestRoute, trainLines } from "./api.js";
import { S, mine, emit } from "./store.js";
import { sleep } from "./lib/util.js";
import { infoOf, modeOf } from "./lib/modes.js";
import { clearStops, withStops } from "./lib/trainpick.js";
import { computeLine, saveFields, ROUTE_VERSION, needsRoute, lacksRoute } from "./lib/linecalc.js";

// Karten-Bibliothek erst laden, wenn eine Karte gebraucht wird (Feed startet so schneller).
let leafletP = null;
export function leaflet() {
  if (window.L) return Promise.resolve();
  return (leafletP ||= new Promise((ok, fail) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/leaflet.css";
    document.head.insertBefore(css, document.querySelector('link[href="css/app.css"]')); // vor app.css, damit unsere Anpassungen gelten
    const js = document.createElement("script"); js.src = "vendor/leaflet.js";
    js.onload = () => {
      // Leaflet 1.9 zoomt nach remove() noch fertig und stolpert dann über die fehlende Karte: Zoom vorher beenden
      const rm = L.Map.prototype.remove; L.Map.prototype.remove = function () { this._animatingZoom = false; return rm.call(this); };
      ok();
    }; js.onerror = () => { leafletP = null; js.remove(); fail(new Error("Karte konnte nicht geladen werden")); };
    document.head.append(js);
  }));
}

export function makeMap(el) {
  const map = L.map(el, { zoomControl: false, attributionControl: true }).setView([46.85, 8.2], 7);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap", maxZoom: 18 }).addTo(map);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  let dead = false; map.on("unload", () => (dead = true));
  setTimeout(() => { if (!dead) map.invalidateSize(); }, 50);
  return map;
}

/** Marker gleitend an einen neuen Punkt schieben (linear, ms lang). Grosse Sprünge ohne Animation. */
export function glide(m, to, ms = 1000) {
  const a = m.getLatLng(); cancelAnimationFrame(m._glide);
  const dl = to[0] - a.lat, dn = to[1] - a.lng;
  if (Math.abs(dl) < 1e-7 && Math.abs(dn) < 1e-7) return;
  if (Math.hypot(dl, dn) > 0.05 || document.hidden || !window.requestAnimationFrame) return void m.setLatLng(to);
  const t0 = performance.now();
  const step = (now) => { const k = Math.min(1, (now - t0) / ms); m.setLatLng([a.lat + dl * k, a.lng + dn * k]); if (k < 1) m._glide = requestAnimationFrame(step); };
  m._glide = requestAnimationFrame(step);
}

export { lineOf } from "./lib/seil.js";
export { ROUTE_VERSION, needsRoute };
const tried = new Set();
export const retryRoute = (id) => tried.delete(id);
const cacheKey = (t) => `komp-rt:${t.id}:${ROUTE_VERSION}`;
const io = { route: (cs, kind) => railRoute(cs.map((c) => c.join(",")).join("|"), kind), track: ojpTrack, trains: trainLines };
const calc = (t) => computeLine(t, S.trips, io);
/** Eigene Fahrten: Linie neu berechnen und speichern. Fahrten anderer darf die App nicht ändern: Die Linie wird nur für die Anzeige berechnet und auf dem Gerät gemerkt. */
export async function ensureRoute(t) {
  if (t.user_id !== S.me.id) return ensureForeign(t);
  return ensureOwn(t);
}
async function ensureForeign(t) {
  if (!needsRoute(t) || !infoOf(t).route || tried.has(t.id)) return false;
  tried.add(t.id);
  try { const c = JSON.parse(localStorage.getItem(cacheKey(t)) || "null"); if (c?.length > 1) { t.route = c; return true; } } catch { /* ohne Cache */ }
  const r = await calc(t);
  if (!r?.final) return false;
  t.route = r.line;
  try { localStorage.setItem(cacheKey(t), JSON.stringify(r.line)); } catch { /* Speicher voll */ }
  return true;
}
const busy = new Map(); // Fahrt → laufende Berechnung: Wer die Fahrt öffnet, während sie im Hintergrund läuft, wartet auf dieselbe
function ensureOwn(t) {
  if (busy.has(t.id)) return busy.get(t.id);
  if (!infoOf(t).route || !needsRoute(t) || t.wait || t.user_id !== S.me.id || tried.has(t.id)) return Promise.resolve(false);
  tried.add(t.id);
  const p = ownLine(t).finally(() => busy.delete(t.id)); busy.set(t.id, p); return p;
}
async function ownLine(t) {
  const r = await calc(t);
  if (!r) return false;
  const now = mine().find((x) => x.id === t.id) || t; // inzwischen ergänzt (z. B. Träwelling-Nummer)? Nicht überschreiben
  const f = saveFields({ ...t, details: now.details }, r);
  const { error } = await sb.from("trips").update(f).eq("id", t.id);
  if (error) return false;
  if (r.final) harvestRoute(t.id);
  Object.assign(t, f); if (now !== t) Object.assign(now, f); return true;
}
export async function ensureRoutes(list, onOne) {
  for (const t of list) { if (await ensureRoute(t)) onOne?.(t); await sleep(1200); }
}
/** Eigene Fahrten ohne Strecke (gerade eingecheckt, importiert) im Hintergrund rechnen, auch wenn niemand die Fahrt oder die Karte öffnet: sonst sehen andere gerade Striche. */
let filling = false, more = false;
export async function fillRoutes() {
  if (filling) { more = true; return; } // kam während des Rechnens etwas dazu: danach nochmals schauen
  if (!navigator.onLine || !S.me) return;
  filling = true;
  try {
    do {
      more = false;
      for (const t of mine().filter((t) => !tried.has(t.id) && !t.wait && lacksRoute(t))) {
        if (!(await ensureOwn(t).catch(() => false))) later.add(t.id);
        await sleep(1200);
      }
      for (const { id } of mine().filter(needsStops)) { await fillStops(id).catch(() => {}); await sleep(600); }
    } while (more);
  } finally { filling = false; for (const id of later) tried.delete(id); later.clear(); } // nicht geklappt: beim Öffnen der Fahrt darf es nochmals versucht werden
}
const later = new Set();
/** Importiert und nur mit Ein- und Ausstieg gespeichert, noch nicht geprüft (details.sc). */
export const needsStops = (t) => { const d = t.details || {}; return !!(d.viaduct || d.trwl) && !d.ojp && !d.tr && !d.sc && t.stops?.length === 2 && t.stops.every((s) => s.c) && !!t.dep && !!t.arr; };
/** Fehlende Zwischenhalte aus dem heutigen Fahrplan ergänzen, wenn der Zug klar ist. Sonst nur merken, dass geprüft wurde. */
async function fillStops(id) {
  const find = () => mine().find((t) => t.id === id), t0 = find();
  if (!t0) return;
  const mid = clearStops(t0, await trainLines(t0.stops[0].c, t0.stops[1].c, modeOf(t0.category), t0, true)); // Ausfall: Fehler, nächstes Mal neu
  const t = find(); // inzwischen geändert oder gelöscht?
  if (!t || !needsStops(t) || JSON.stringify(t.stops) !== JSON.stringify(t0.stops)) return;
  const f = { details: { ...t.details, sc: 1 }, ...(mid?.length ? { stops: withStops(t.stops, mid) } : {}) };
  const { error } = await sb.from("trips").update(f).eq("id", id);
  if (!error) { Object.assign(t, f); if (mid?.length && location.hash === `#/fahrt/${id}`) emit(); } // Fahrt ist gerade offen: Halte gleich zeigen
}
