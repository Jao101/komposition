// Zeile der Live-Abfahrtstafel aus einer Abfahrt (OJP, opendata oder Transitous im gleichen Format).
// → { plat, platOld (nur bei Gleisänderung), delay, cancelled, load (1–3 oder 0), dep (echte Abfahrt in ms) }
export function boardRow(j) {
  const s = j.stop || {}, pr = s.prognosis || {};
  const plat = pr.platform || s.platform || null;
  const plan = s.platformPlan ?? (pr.platform ? s.platform : null);
  const delay = Math.max(0, +s.delay || 0), cap = +pr.capacity2nd || 0;
  return { plat, platOld: plan && plat && plan !== plat ? plan : null, delay, cancelled: !!j.cancelled, load: cap >= 1 && cap <= 3 ? cap : 0, dep: Date.parse(s.departure) + delay * 6e4 };
}
export const LOAD = ["", "wenig besetzt", "mittel besetzt", "stark besetzt"];
// Abfahrt relativ zu jetzt für die Tafel: «jetzt», «in 4 Min.», eben abgefahren «vor 3 Min.»; länger als 1 Std. (vorher/nachher): leer
export function inMin(ms, now = Date.now()) {
  const m = Math.round((ms - now) / 6e4);
  return m >= 60 || m <= -60 ? "" : m < -1 ? `vor ${-m} Min.` : m <= 0 ? "jetzt" : `in ${m} Min.`;
}

/** Gross links in der Zeile: [Minuten, "Min."], sonst null (ab 1 Std. oder bei gewählter Zeit: die Uhrzeit zeigen) */
export function bigMin(ms, now = Date.now()) {
  const m = Math.round((ms - now) / 6e4);
  return m >= 60 || m <= -60 ? null : m < -1 ? [`vor ${-m}`, "Min."] : m <= 0 ? ["jetzt", ""] : [String(m), "Min."];
}

// ---------- Tafel für alle Halte in der Nähe ----------

/** Halte für die gemeinsame Tafel: der nächste und alle weiteren bis 300 m (höchstens 4). L: nach Entfernung sortiert, mit distance in m. */
export function nearGroup(L, max = 300, n = 4) {
  const A = (L || []).filter(Boolean);
  if (!A.length) return [];
  return [A[0], ...A.slice(1).filter((x) => Number.isFinite(+x.distance) && x.distance !== null && +x.distance <= max)].slice(0, n);
}

/**
 * Tafeln mehrerer Halte zu einer: jede Abfahrt bekommt .at (ihr Halt), gleiche Fahrten an zwei Halten nur einmal (die am näheren Halt),
 * dann nach Abfahrtszeit. parts: [{ st, board }] in der Reihenfolge der Entfernung.
 */
export function mergeBoards(parts) {
  const seen = new Map(), out = []; // gleiche Linie und Ziel innert 5 Min. an einem näheren Halt = dieselbe Fahrt
  for (const { st, board } of parts) {
    const mine = [];
    for (const j of board || []) {
      const k = [j.category, j.number, j.trainNumber || j.name, j.to].map((x) => String(x ?? "").trim().toLowerCase()).join("|"), t = Date.parse(j.stop?.departure) || 0;
      if ((seen.get(k) || []).some((u) => Math.abs(u - t) <= 5 * 6e4)) continue;
      mine.push([k, t]); j.at = st; out.push(j);
    }
    for (const [k, t] of mine) seen.set(k, [...(seen.get(k) || []), t]);
  }
  return out.map((j, i) => [Date.parse(j.stop?.departure) || 0, i, j]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((r) => r[2]);
}
