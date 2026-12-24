// Laufruhe aus dem Bewegungssensor. Reine Rechnung, ohne Browser (getestet).
// Wert = mittlere Erschütterung in m/s² (Effektivwert) ohne Schwerkraft und ohne langsame Bewegungen (Bremsen, Kurven, Neigung).
export const WARMUP = 3000, DAUER = 60000; // ms: erst einpendeln lassen, dann messen
const TAU = 1000, TILT = 15, FLAT = 30; // Filter in ms; Grad: Handy während der Messung gekippt bzw. liegt nicht flach
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const angle = (a, b) => (Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b) || 1)))) * 180) / Math.PI;

/** Neue Messung. add(x, y, z, ms) mit Schwerkraft; → "flach" oder "bewegt", wenn die Messung nichts taugt, sonst null. */
export function messung() {
  let g = null, g0 = null, t0 = 0, last = 0, sum = 0, n = 0;
  return {
    add(x, y, z, t) {
      const a = [x, y, z]; if (!a.every(Number.isFinite)) return null;
      if (!g) { g = a; t0 = last = t; return null; }
      const dt = t - last; if (dt <= 0) return null;
      last = t;
      const k = 1 - Math.exp(-dt / TAU); g = g.map((v, i) => v + k * (a[i] - v));
      if (t - t0 < WARMUP) return null;
      if (!g0) { g0 = g; if (Math.abs(g[2]) / (len(g) || 1) < Math.cos((FLAT * Math.PI) / 180)) return "flach"; }
      if (angle(g, g0) > TILT) return "bewegt";
      const d = len([a[0] - g[0], a[1] - g[1], a[2] - g[2]]); sum += d * d; n++;
      return null;
    },
    /** Zahl der Werte seit dem Einpendeln */
    get n() { return n; },
    /** Ergebnis oder null (zu wenige Werte: weniger als 15 pro Sekunde) */
    wert: () => (n >= (15 * (last - t0 - WARMUP)) / 1000 && n > 100 ? Math.round(Math.sqrt(sum / n) * 1000) / 1000 : null),
  };
}
/** Vorläufige Stufen: werden nach den ersten echten Messungen angepasst. */
export const stufe = (v) => (v < 0.15 ? "ruhig" : v < 0.3 ? "mittel" : "unruhig");
export const ruheText = (v) => `${stufe(v)} (${v.toFixed(2).replace(".", ",")} m/s²)`;
const avg = (L) => L.reduce((s, v) => s + v, 0) / L.length;
/** Mittel der Messungen einer Fahrt oder null. */
export const ruheOf = (t) => { const L = (Array.isArray(t?.details?.ruhe) ? t.details.ruhe : []).map((m) => m?.v).filter(Number.isFinite); return L.length ? { v: avg(L), n: L.length } : null; };
/** Vergleich nach Fahrzeugtyp: [{ typ, v, n }], ruhigste zuerst. Jede Fahrt zählt gleich viel. n = Fahrten. */
export function nachTyp(trips, typOf) {
  const M = new Map();
  for (const t of trips) { const r = ruheOf(t), k = r && typOf(t); if (k) M.set(k, [...(M.get(k) || []), r.v]); }
  return [...M].map(([typ, L]) => ({ typ, v: avg(L), n: L.length })).sort((a, b) => a.v - b.v);
}
