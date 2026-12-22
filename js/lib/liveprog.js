// Fortschritt einer laufenden Fahrt: wo ist der Zug, welcher Halt kommt als nächstes, wann ist er dort?
// Zeiten pro Halt = Fahrplan + Verspätung an diesem Halt (live, sonst die nächste bekannte). Zwischen zwei Halten
// wird nach der Zeit auf der Linie verteilt. Gibt es einen frischen GPS-Standort, zählt der (echte Position).
import { dist } from "./geo.js";

const cumKm = (line) => { const c = [0]; for (let i = 1; i < line.length; i++) c.push(c[i - 1] + dist(line[i - 1], line[i])); return c; };

// Punkt auf die Linie legen: km entlang der Linie und Abstand (km). from = ab welchem Linienpunkt gesucht wird.
function project(line, C, p, from = 0) {
  let best = { km: C[from] ?? 0, off: Infinity, i: from };
  const kx = Math.cos((p[0] * Math.PI) / 180);
  for (let i = Math.max(1, from); i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const ax = (a[1] - p[1]) * kx, ay = a[0] - p[0], bx = (b[1] - p[1]) * kx, by = b[0] - p[0];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const u = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
    const q = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], off = dist(q, p);
    if (off < best.off) best = { km: C[i - 1] + (C[i] - C[i - 1]) * u, off, i: i - 1 };
  }
  return best;
}

/** Punkt [lat, lon] bei km entlang der Linie. */
export function pointAt(line, km, C = cumKm(line)) {
  if (!line.length) return null;
  if (km <= 0) return line[0];
  for (let i = 1; i < line.length; i++) {
    if (km <= C[i]) { const f = C[i] - C[i - 1] ? (km - C[i - 1]) / (C[i] - C[i - 1]) : 0; return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f]; }
  }
  return line[line.length - 1];
}

/** Verspätung pro Halt auffüllen: unbekannte nehmen die letzte bekannte davor, sonst die erste danach, sonst 0. */
export function fillDelays(delays, n) {
  const out = Array.from({ length: n }, (_, i) => (Number.isFinite(delays?.[i]) ? delays[i] : null));
  const first = out.find((x) => x != null) ?? 0;
  let last = first;
  return out.map((x) => (x != null ? (last = x) : last));
}

/**
 * line: [[lat, lon]…] (Strecke oder Halte), stops: [{ n, c, t, ab }] (t = Ankunft, ab = Abfahrt laut Fahrplan), delays/depDelays: Minuten pro Halt bei Ankunft/Abfahrt (null = unbekannt),
 * dep/arr: geplante Abfahrt/Ankunft, gps: { lat, lon, acc, at, v } (optional, nur wenn frisch; v = Tempo in m/s).
 * Mit Tempo rollt die Position zwischen zwei GPS-Punkten weiter (höchstens 20 s und nie über den nächsten Halt hinaus).
 * → { km, total, f, next, eta: [Ankunft, ms pro Halt], etd: [Abfahrt, ms pro Halt], status: "before" | "running" | "arrived", src: "gps" | "plan", point }
 */
export function liveProgress({ line, stops, delays, depDelays = null, dep, arr, now = Date.now(), gps = null }) {
  const S = stops || [], n = S.length;
  const L = line?.length > 1 ? line : S.filter((s) => s.c).map((s) => s.c);
  const C = cumKm(L), total = C[C.length - 1] || 0;
  const d = fillDelays(delays, n);
  const plan = S.map((s, i) => (i === 0 && dep ? +new Date(dep) : i === n - 1 && arr ? +new Date(arr) : s.t ? +new Date(s.t) : NaN));
  const eta = plan.map((p, i) => (Number.isFinite(p) ? p + d[i] * 6e4 : NaN));
  // Abfahrt am Zwischenhalt: gemeldete Verspätung, sonst Ankunft plus höchstens eine Minute Halt, nie vor dem Fahrplan
  const etd = S.map((s, i) => {
    const ab = i && i < n - 1 && s.ab ? +new Date(s.ab) : NaN; if (!Number.isFinite(ab) || !Number.isFinite(eta[i])) return eta[i];
    return Math.max(eta[i], Number.isFinite(depDelays?.[i]) ? ab + depDelays[i] * 6e4 : Math.max(ab, eta[i] + Math.min(6e4, ab - plan[i])));
  });
  // Halte auf der Linie (der Reihe nach, damit Schlaufen nicht rückwärts springen)
  let from = 0;
  const K = S.map((s, i) => {
    if (i === 0) return 0;
    if (i === n - 1) return total;
    if (!s.c || L.length < 2) return NaN;
    const p = project(L, C, s.c, from); from = p.i; return p.km;
  });
  // fehlende Positionen zwischen bekannten nach der Zeit auffüllen
  for (let i = 1; i < n - 1; i++) if (!Number.isFinite(K[i])) {
    let a = i - 1, b = i + 1; while (b < n - 1 && !Number.isFinite(K[b])) b++;
    const f = Number.isFinite(eta[a]) && Number.isFinite(eta[b]) && eta[b] > eta[a] ? (eta[i] - eta[a]) / (eta[b] - eta[a]) : (i - a) / (b - a);
    K[i] = K[a] + (K[b] - K[a]) * Math.max(0, Math.min(1, Number.isFinite(f) ? f : 0.5));
  }
  const timed = S.map((_, i) => i).filter((i) => Number.isFinite(eta[i]));
  let km = 0, status = "running", src = "plan";
  if (timed.length >= 2 && now <= eta[timed[0]]) { km = 0; status = "before"; }
  else if (timed.length >= 2 && now >= eta[timed[timed.length - 1]]) { km = total; status = "arrived"; }
  else if (timed.length >= 2) {
    for (let k = 1; k < timed.length; k++) {
      const a = timed[k - 1], b = timed[k];
      if (now < eta[b]) { km = K[a] + (K[b] - K[a]) * Math.max(0, Math.min(1, (now - etd[a]) / Math.max(1, eta[b] - etd[a]))); break; }
    }
  }
  // GPS: echte Position, wenn frisch (≤ 3 Min.), genau genug und nahe an der Linie
  if (gps && L.length > 1 && now - (gps.at || 0) < 3 * 6e4 && (gps.acc || 0) < 1000) {
    const p = project(L, C, [gps.lat, gps.lon]);
    if (p.off < 1.5) {
      km = p.km; src = "gps";
      const age = Math.min(20, (now - (gps.at || now)) / 1000);
      if (gps.v > 2 && age > 0) { const stopAt = K.find((k) => k > km + 0.05) ?? total; km = Math.min(stopAt, km + (gps.v * age) / 1000); }
      status = km >= total - 0.3 ? "arrived" : km < 0.2 && status === "before" ? "before" : "running";
    }
  }
  let next = n - 1;
  for (let i = 1; i < n; i++) {
    if (src === "gps" ? K[i] > km + 0.2 : (Number.isFinite(eta[i]) ? eta[i] > now : K[i] > km)) { next = i; break; }
  }
  if (status === "before") next = 0;
  return { km, total, f: total ? Math.max(0, Math.min(1, km / total)) : 0, next, eta, etd, stopKm: K, status, src, point: pointAt(L, km, C) };
}

const R = 6371e3, rad = (d) => (d * Math.PI) / 180;
const meters = (a, b) => { const x = rad(b.lon - a.lon) * Math.cos(rad((a.lat + b.lat) / 2)), y = rad(b.lat - a.lat); return Math.hypot(x, y) * R; };
/** Tempo in m/s: vom Gerät, sonst aus den letzten zwei Punkten; leicht geglättet. Ungenaue Punkte zählen nicht. */
export function speedOf(prev, cur, last = null) {
  let v = cur.speed != null && Number.isFinite(cur.speed) && cur.speed >= 0 ? cur.speed : null;
  if (v == null && prev) {
    const dt = (cur.at - prev.at) / 1000;
    if (dt >= 1 && dt < 60 && (cur.acc || 0) < 100 && (prev.acc || 0) < 100) v = meters(prev, cur) / dt;
  }
  if (v == null || v > 120) return last; // > 430 km/h: Ausreisser
  return last == null ? v : last * 0.4 + v * 0.6;
}
