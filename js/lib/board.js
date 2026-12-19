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
