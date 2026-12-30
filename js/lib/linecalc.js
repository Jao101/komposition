// Linie einer Fahrt berechnen. Wird von der App (js/maps.js) und vom Server (Funktion «route», Kopie in supabase/functions/route/lib/) benutzt.
// Routing und SBB-Verlauf werden hineingereicht: route(points[], kind) → { km, line, failed }, track(journey, day, coords[]) → { line } | null.
import { pathKm, lineKm, despike, roundKm, dist } from "./geo.js";
import { insertVia, viaFor, withSchlaufe } from "./via.js";
import { planHybrid, joinLines, coarse } from "./hybrid.js";
import { infoOf, modeOf } from "./modes.js";
import { fixTrack } from "./sbblinie.js";

// Version der Streckenberechnung. Wird sie erhöht (weil Regeln oder Routing besser wurden), bekommen auch alte Fahrten die neue Linie.
export const ROUTE_VERSION = 5;
// rs = "tr": Linie stammt aus dem Laufweg der Fahrplanquelle im Ausland (Transitous) und bleibt auch bei einer neuen Version.
// rs = "trx": Zug ab der Schweiz ins Ausland, vorläufig ganz mit dem Laufweg aus Transitous gespeichert. Die App rechnet die Linie
//   neu: Schweizer Teil mit dem SBB-Verlauf, der Rest aus diesem Laufweg. Danach rs = "mix" (gespeicherte Linie dient weiter als Vorlage).
// Früher übernommene Luftlinien der SBB (siehe coarse) werden auch neu berechnet. Schiffe fahren wirklich so.
// Importierte Linie (rs "tr"), die fast nur aus geraden Strichen besteht: einmal selber rechnen (danach steht rv). Schiffe und Seilbahnen bleiben.
// Hat die Fahrt sicher mehr als n Punkte? packed = Länge der noch gepackten Linie (sync.js), ein Punkt braucht höchstens 12 Zeichen
const sleepsWith = (t, n) => (t.packed || 0) > 12 * n;
// Zuerst prüfen, was ohne die Linie geht: Sie zu entpacken dauert, und beim Start sind es alle Fahrten
export const flatImport = (t) => t.details?.rs === "tr" && !((t.details.rv ?? 0) >= ROUTE_VERSION) && ["rail", "road"].includes(infoOf(t).route) && !sleepsWith(t, Math.max(12, (t.stops || []).length))
  && t.route?.length > 0 && (t.route.length <= (t.stops || []).length || (t.route.length <= 12 && lineKm(t.route) / (t.route.length - 1) > 1.5));
/** Fehlt die Linie, ist sie nur vorläufig oder ein Import aus geraden Strichen? Für den Hintergrund: entpackt keine fertigen Linien. */
export const lacksRoute = (t) => !!infoOf(t).route && ((!sleepsWith(t, 0) && !t.route) || (!t.details?.rv && t.details?.rs !== "tr") || flatImport(t) || (!!t.details?.viaduct && needsRoute(t)));
export const needsRoute = (t) => (!sleepsWith(t, 0) && !t.route) || flatImport(t) || ((t.details?.rv ?? 0) < ROUTE_VERSION && t.details?.rs !== "tr") || (!!t.details?.ojp && !t.details.rs && infoOf(t).route !== "ship" && coarse(t.route));

const r5 = (c) => c.map((v) => +v.toFixed(5));
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
/**
 * Stücke zwischen zwei Halten, die das Routing nur als Luftlinie geliefert hat, durch den Verlauf echter Züge ersetzen.
 * trains(a, b) → [{ line, km }] (heutige Direktverbindungen, beste zuerst). want = bekannte Länge der ganzen Fahrt (z. B. aus Viaduct):
 * Bei mehreren Varianten zählt die Kombination, die am besten dazu passt; sonst die erste Variante.
 */
export async function fixStraight(g, pts, trains, want = 0) {
  if (!trains || !g?.line) return g;
  const holes = [];
  let from = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = r5(pts[i - 1].c), b = r5(pts[i].c);
    if (!pts[i - 1].stop || !pts[i].stop || dist(a, b) < 0.5) continue;
    const at = g.line.findIndex((c, k) => k >= from && same(r5(c), a) && same(g.line[k + 1] && r5(g.line[k + 1]), b));
    if (at < 0) continue;
    from = at + 1; holes.push({ at, km: dist(a, b), a: pts[i - 1].c, b: pts[i].c });
  }
  if (!holes.length) return g;
  for (const h of holes) h.cand = ((await trains(h.a, h.b).catch(() => null)) || []).filter((c, i, A) => c.line && A.findIndex((o) => o.line && Math.abs(o.km - c.km) < 0.3) === i).slice(0, 3);
  const open = holes.filter((h) => h.cand.length);
  if (!open.length) return g;
  const rest = lineKm(g.line) - open.reduce((n, h) => n + h.km, 0);
  let pick = open.map(() => 0);
  if (want > 0 && open.length <= 5) {
    let bd = Infinity;
    const walk = (i, km, sel) => {
      if (i === open.length) { const d = Math.abs(km - want); if (d < bd) { bd = d; pick = sel; } return; }
      open[i].cand.forEach((c, k) => walk(i + 1, km + c.km, [...sel, k]));
    };
    walk(0, rest, []);
  }
  let line = g.line.slice();
  for (let i = open.length - 1; i >= 0; i--) line.splice(open[i].at + 1, 0, ...open[i].cand[pick[i]].line);
  line = joinLines([line]);
  return { ...g, line, km: roundKm(lineKm(line)), failed: open.length === holes.length ? 0 : g.failed };
}

/**
 * { line, km, final } oder null.
 * 1. SBB-Linie (OJP) der Fahrt; Abschnitte, die an Via-Punkten vorbeigehen (z. B. über die Seestrecke statt durch den Tunnel), werden neu geroutet.
 * 2. ohne SBB-Linie: Verlauf eines heutigen Direktzugs (trains), wenn er an allen Halten und Via-Punkten vorbeiführt und zur bekannten Länge passt.
 *    Nicht bei eigenen Via-Orten: dann will die Person genau diesen Weg.
 * 3. sonst Routing über alle Punkte.
 * final = false, wenn das Routing Teilstücke nicht geliefert hat (dann ohne Version speichern und später neu versuchen).
 */
export async function computeLine(t, trips, io) {
  const r = await lineFor(t, trips, io), line = r && fixTrack(r.line, t);
  return !r || line === r.line ? r : { ...r, line, km: roundKm(lineKm(line)) };
}
async function lineFor(t, trips, { route, track, trains }) {
  const kind = infoOf(t).route, S0 = (t.stops || []).filter((s) => s.c).filter((s, i, A) => !i || !same(s.c, A[i - 1].c)).map((s) => ({ ...s, stop: true })); // gleicher Halt zweimal: Stück mit Länge 0 wäre immer ein Ausfall
  const P = withSchlaufe(insertVia(S0, viaFor(t, trips)));
  if (!kind || P.length < 2 || P.length > 60) return null;
  // Import: lieber gerade lassen als ein Umweg (Museumsbahn, Seilbahn unter falscher Art). Kurze Strecken ohne Schiene: endgültig so lassen.
  const flat = flatImport(t), keep = { line: t.route, km: t.km, final: true, rs: "tr" }, air = pathKm(P);
  const want = t.details?.viaduct && t.km > 0 ? +t.km : 0; // Viaduct kennt die gefahrene Länge
  const rt = async (pts) => fixStraight(await route(pts.map((s) => s.c), kind), pts, kind === "rail" && trains ? (a, b) => trains(a, b, modeOf(t.category), t) : null, pts === P ? want : 0);
  // Laufweg aus Transitous (bei Zügen ins Ausland gespeichert): Vorlage für Abschnitte, die der SBB-Verlauf nicht abdeckt
  const rs = t.details?.rs, base = (rs === "trx" || rs === "mix") && t.route?.length > 1 ? planHybrid(t.route, P) : null;
  try {
    const o = t.details?.ojp;
    let tr = null;
    if (o?.j && o?.d) { try { tr = await track(o.j, o.d, S0.map((s) => s.c)); } catch { /* weiter mit Vorlage oder Routing */ } }
    const plan = tr?.line?.length > 1 ? planHybrid(tr.line, P, undefined, true) : base;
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
    if (kind === "rail" && trains && !t.details?.via?.length) {
      const L = await trains(S0[0].c, S0.at(-1).c, modeOf(t.category), t, true).catch(() => null);
      const c = (L || []).find((x) => x.line && (!want || Math.abs(x.km / want - 1) <= 0.1) && planHybrid(x.line, P)?.every((p) => p.ojp));
      if (c) return { line: despike(c.line), km: c.km, final: true };
    }
    const g = await rt(P);
    if (flat && !g.failed && g.km > air * 2 + 2) return keep;
    if (flat && g.failed) return air < 3 ? keep : null; // sonst später nochmals
    if (g.km > Math.max(pathKm(P) * 2.5, pathKm(P) + 15, want * 1.1)) return null; // unplausibel, Luftlinie behalten
    const line = despike(g.line);
    return { line, km: g.km < 10 ? roundKm(Math.max(g.km, lineKm(line))) : g.km, final: !g.failed };
  } catch { return null; }
}

/** Felder zum Speichern: Linie mit Ausfällen ist nur vorläufig (ohne Version, beim nächsten Mal neu versuchen). */
export function saveFields(t, r) {
  const details = { ...(t.details || {}) };
  if (r.final) details.rv = ROUTE_VERSION; else delete details.rv;
  if (r.rs) details.rs = r.rs; else if (details.rs === "tr" && r.final) delete details.rs; // Linie ist jetzt selber gerechnet
  return { route: r.line, km: r.km, details };
}
