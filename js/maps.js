import { sb, railRoute, ojpTrack } from "./api.js";
import { S } from "./store.js";
import { pathKm, lineKm, despike, roundKm } from "./lib/geo.js";
import { sleep } from "./lib/util.js";
import { infoOf } from "./lib/modes.js";
import { insertVia, viaFor, withSchlaufe } from "./lib/via.js";
import { planHybrid, joinLines } from "./lib/hybrid.js";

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
export const ROUTE_VERSION = 5;
export const needsRoute = (t) => !t.route || (t.details?.rv ?? 0) < ROUTE_VERSION;
const tried = new Set();
export const retryRoute = (id) => tried.delete(id);
const cacheKey = (t) => `komp-rt:${t.id}:${ROUTE_VERSION}`;
/** Eigene Fahrten: Linie neu berechnen und speichern. Fahrten anderer darf die App nicht ändern: Die Linie wird nur für die Anzeige berechnet und auf dem Gerät gemerkt. */
export async function ensureRoute(t) {
  if (t.user_id !== S.me.id) return ensureForeign(t);
  return ensureOwn(t);
}
async function ensureForeign(t) {
  if (!needsRoute(t) || !infoOf(t).route || tried.has(t.id)) return false;
  tried.add(t.id);
  try { const c = JSON.parse(localStorage.getItem(cacheKey(t)) || "null"); if (c?.length > 1) { t.route = c; return true; } } catch { /* ohne Cache */ }
  const line = await ensureForeignLine(t);
  if (!line) return false;
  t.route = line;
  try { localStorage.setItem(cacheKey(t), JSON.stringify(line)); } catch { /* Speicher voll */ }
  return true;
}
/**
 * Linie für eine Fahrt, ohne zu speichern: { line, km, final } oder null.
 * 1. SBB-Linie (OJP) der Fahrt; Abschnitte, die an Via-Punkten vorbeigehen (z. B. Rapperswil statt Thalwil), werden neu geroutet.
 * 2. ohne SBB-Linie: Routing über alle Punkte.
 * final = false, wenn das Routing Teilstücke nicht geliefert hat (dann ohne Version speichern und später neu versuchen).
 */
async function computeLine(t) {
  const kind = infoOf(t).route, S0 = (t.stops || []).filter((s) => s.c).map((s) => ({ ...s, stop: true }));
  const P = withSchlaufe(insertVia(S0, viaFor(t, S.trips)));
  if (!kind || P.length < 2 || P.length > 60) return null;
  const route = async (pts) => railRoute(pts.map((s) => s.c.join(",")).join("|"), kind);
  try {
    const o = t.details?.ojp;
    if (o?.j && o?.d && S0.length <= 60) {
      let tr = null;
      try { tr = await ojpTrack(o.j, o.d, S0.map((s) => s.c)); } catch { /* weiter mit dem Routing */ }
      const plan = tr?.line?.length > 1 ? planHybrid(tr.line, P) : null;
      if (plan) {
        let failed = 0;
        const parts = [];
        for (const p of plan) {
          if (p.ojp) { parts.push(p.ojp); continue; }
          const g = await route(p.route); failed += g.failed || 0; parts.push(g.line);
        }
        const line = despike(joinLines(parts));
        return { line, km: roundKm(lineKm(line)), final: !failed };
      }
    }
    const g = await route(P);
    if (g.km > Math.max(pathKm(P) * 2.5, pathKm(P) + 15)) return null; // unplausibel, Luftlinie behalten
    const line = despike(g.line);
    return { line, km: g.km < 10 ? roundKm(Math.max(g.km, lineKm(line))) : g.km, final: !g.failed };
  } catch { return null; }
}
async function ensureForeignLine(t) { const r = await computeLine(t); return r?.final ? r.line : null; }
async function ensureOwn(t) {
  if (!infoOf(t).route || !needsRoute(t) || t.user_id !== S.me.id || tried.has(t.id)) return false;
  tried.add(t.id);
  const r = await computeLine(t);
  if (!r) return false;
  // Linie mit Ausfällen ist nur vorläufig: ohne Version speichern, beim nächsten Öffnen neu versuchen
  const details = { ...(t.details || {}) };
  if (r.final) details.rv = ROUTE_VERSION; else delete details.rv;
  const { error } = await sb.from("trips").update({ route: r.line, km: r.km, details }).eq("id", t.id);
  if (error) return false;
  t.route = r.line; t.km = r.km; t.details = details; return true;
}
export async function ensureRoutes(list, onOne) {
  for (const t of list) { if (await ensureRoute(t)) onOne?.(t); await sleep(1200); }
}
