import { sb, railRoute, ojpTrack } from "./api.js";
import { S } from "./store.js";
import { pathKm, lineKm, despike } from "./lib/geo.js";
import { sleep } from "./lib/util.js";
import { infoOf } from "./lib/modes.js";
import { insertVia, viaFor, withSchlaufe } from "./lib/via.js";

export function makeMap(el) {
  const map = L.map(el, { zoomControl: false, attributionControl: true }).setView([46.85, 8.2], 7);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap", maxZoom: 18 }).addTo(map);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  let dead = false; map.on("unload", () => (dead = true));
  setTimeout(() => { if (!dead) map.invalidateSize(); }, 50);
  return map;
}

export const lineOf = (t) => t.route || (t.stops || []).filter((s) => s.c).map((s) => s.c);

// Version der Streckenberechnung. Wird sie erhöht (weil Regeln oder Routing besser wurden), bekommen auch alte Fahrten beim nächsten Öffnen
// die neue Linie: ensureRoute rechnet jede eigene Fahrt neu, deren gespeicherte Version (details.rv) kleiner ist.
export const ROUTE_VERSION = 3;
export const needsRoute = (t) => !t.route || (t.details?.rv ?? 0) < ROUTE_VERSION;
const tried = new Set();
export const retryRoute = (id) => tried.delete(id);
/** Holt einmal pro Sitzung die Linie passend zum Verkehrsmittel (Schiene, Strasse, Fährlinie) und speichert sie samt km, nur für eigene Fahrten. */
export async function ensureRoute(t) {
  const via = viaFor(t, S.trips); // Via-Orte: eigene Angabe, gleiche Fahrten oder bekannte Regeln
  const P0 = insertVia((t.stops || []).filter((s) => s.c), via), P = withSchlaufe(P0); // Via-Orte: Durchfahrten, die der Fahrplan nicht kennt
  const kind = infoOf(t).route; // null = Seilbahn: Luftlinie ist richtig
  if (!kind || !needsRoute(t) || t.user_id !== S.me.id || P.length < 2 || P.length > 60 || tried.has(t.id)) return false;
  tried.add(t.id);
  try {
    // 1. genauer Streckenverlauf der offiziellen Schnittstelle (nur Fahrten mit Kennung), 2. sonst Routing
    const o = t.details?.ojp;
    if (o?.j && o?.d && !via.length && P.length === P0.length) {
      try {
        const tr = await ojpTrack(o.j, o.d, P.map((s) => s.c));
        if (tr?.line?.length > 1) {
          const line = despike(tr.line), km = Math.round(lineKm(line));
          const details = { ...(t.details || {}), rv: ROUTE_VERSION };
          const { error } = await sb.from("trips").update({ route: line, km, details }).eq("id", t.id);
          if (!error) { t.route = line; t.km = km; t.details = details; return true; }
        }
      } catch { /* weiter mit dem Routing */ }
    }
    const g = await railRoute(P.map((s) => s.c.join(",")).join("|"), kind);
    const direct = pathKm(P);
    if (g.km > Math.max(direct * 2.5, direct + 15)) return false; // unplausibel, Luftlinie behalten
    const line = despike(g.line), km = g.km; // km vom Server (Zacken sind nur wenige hundert Meter)
    const details = { ...(t.details || {}), rv: ROUTE_VERSION };
    const { error } = await sb.from("trips").update({ route: line, km, details }).eq("id", t.id);
    if (error) return false;
    t.route = line; t.km = km; t.details = details; return true;
  } catch { return false; }
}
export async function ensureRoutes(list, onOne) {
  for (const t of list) { if (await ensureRoute(t)) onOne?.(t); await sleep(1200); }
}
