// Linie einer Fahrt berechnen. Wird von der App (js/maps.js) und vom Server (Funktion «route», Kopie in supabase/functions/route/lib/) benutzt.
// Routing und SBB-Verlauf werden hineingereicht: route(points[], kind) → { km, line, failed }, track(journey, day, coords[]) → { line } | null.
import { pathKm, lineKm, despike, roundKm } from "./geo.js";
import { insertVia, viaFor, withSchlaufe } from "./via.js";
import { planHybrid, joinLines } from "./hybrid.js";
import { infoOf } from "./modes.js";

// Version der Streckenberechnung. Wird sie erhöht (weil Regeln oder Routing besser wurden), bekommen auch alte Fahrten die neue Linie.
export const ROUTE_VERSION = 5;
// rs = "tr": Linie stammt aus dem Laufweg der Fahrplanquelle im Ausland (Transitous) und bleibt auch bei einer neuen Version.
// rs = "trx": Zug ab der Schweiz ins Ausland, vorläufig ganz mit dem Laufweg aus Transitous gespeichert. Die App rechnet die Linie
//   neu: Schweizer Teil mit dem SBB-Verlauf, der Rest aus diesem Laufweg. Danach rs = "mix" (gespeicherte Linie dient weiter als Vorlage).
export const needsRoute = (t) => !t.route || ((t.details?.rv ?? 0) < ROUTE_VERSION && t.details?.rs !== "tr");

/**
 * { line, km, final } oder null.
 * 1. SBB-Linie (OJP) der Fahrt; Abschnitte, die an Via-Punkten vorbeigehen (z. B. über die Seestrecke statt durch den Tunnel), werden neu geroutet.
 * 2. ohne SBB-Linie: Routing über alle Punkte.
 * final = false, wenn das Routing Teilstücke nicht geliefert hat (dann ohne Version speichern und später neu versuchen).
 */
export async function computeLine(t, trips, { route, track }) {
  const kind = infoOf(t).route, S0 = (t.stops || []).filter((s) => s.c).map((s) => ({ ...s, stop: true }));
  const P = withSchlaufe(insertVia(S0, viaFor(t, trips)));
  if (!kind || P.length < 2 || P.length > 60) return null;
  const rt = (pts) => route(pts.map((s) => s.c), kind);
  // Laufweg aus Transitous (bei Zügen ins Ausland gespeichert): Vorlage für Abschnitte, die der SBB-Verlauf nicht abdeckt
  const rs = t.details?.rs, base = (rs === "trx" || rs === "mix") && t.route?.length > 1 ? planHybrid(t.route, P) : null;
  try {
    const o = t.details?.ojp;
    let tr = null;
    if (o?.j && o?.d) { try { tr = await track(o.j, o.d, S0.map((s) => s.c)); } catch { /* weiter mit Vorlage oder Routing */ } }
    const plan = tr?.line?.length > 1 ? planHybrid(tr.line, P) : base;
    if (plan) {
      let failed = 0;
      const parts = [];
      for (const [k, p] of plan.entries()) {
        if (p.ojp) { parts.push(p.ojp); continue; }
        if (base?.[k]?.ojp) { parts.push(base[k].ojp); continue; }
        const g = await rt(p.route); failed += g.failed || 0; parts.push(g.line);
      }
      const line = despike(joinLines(parts));
      return { line, km: roundKm(lineKm(line)), final: !failed, ...(base ? { rs: "mix" } : {}) };
    }
    const g = await rt(P);
    if (g.km > Math.max(pathKm(P) * 2.5, pathKm(P) + 15)) return null; // unplausibel, Luftlinie behalten
    const line = despike(g.line);
    return { line, km: g.km < 10 ? roundKm(Math.max(g.km, lineKm(line))) : g.km, final: !g.failed };
  } catch { return null; }
}

/** Felder zum Speichern: Linie mit Ausfällen ist nur vorläufig (ohne Version, beim nächsten Mal neu versuchen). */
export function saveFields(t, r) {
  const details = { ...(t.details || {}) };
  if (r.final) details.rv = ROUTE_VERSION; else delete details.rv;
  if (r.rs) details.rs = r.rs;
  return { route: r.line, km: r.km, details };
}
