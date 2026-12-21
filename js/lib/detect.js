// Fahrt erkennen: In welchem Zug, Tram oder Bus sitzt man gerade?
// Grundlage sind die Fahrten, die Transitous für einen Ausschnitt der Karte liefert (api/v1/map/trips): je Abschnitt zwischen zwei Halten
// der Laufweg (Polyline) mit Abfahrt und Ankunft. Die GPS-Position wird auf jeden Laufweg gelegt: Wer nahe daran ist, zur passenden Zeit
// (Fahrplan, Verspätung bis 25 Min.) und in Fahrtrichtung unterwegs, sitzt wahrscheinlich in dieser Fahrt.
import { decodePolyline } from "./transitous.js";

const R = 6371000, rad = Math.PI / 180;
/** Entfernung in Metern (für kurze Strecken genau genug). */
export const meters = (a, b) => { const k = Math.cos(((a[0] + b[0]) / 2) * rad); return Math.hypot((a[0] - b[0]) * rad, (a[1] - b[1]) * rad * k) * R; };

/** Punkt c auf die Linie legen: { d: Abstand in m, along: Meter ab Anfang, len: Länge der Linie in m }. */
export function project(line, c) {
  let best = { d: Infinity, along: 0 }, run = 0;
  const k = Math.cos(c[0] * rad);
  const xy = (p) => [(p[1] - c[1]) * rad * k * R, (p[0] - c[0]) * rad * R]; // lokale Ebene um c (in m), c = Nullpunkt
  for (let i = 1; i < line.length; i++) {
    const a = xy(line[i - 1]), b = xy(line[i]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
    const t = L2 ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / L2)) : 0;
    const d = Math.hypot(a[0] + t * dx, a[1] + t * dy);
    if (d < best.d) best = { d, along: run + t * L };
    run += L;
  }
  return { ...best, len: run };
}

/** Haltestellen-ID der Schweiz aus der SLOID von Transitous («…ch:1:sloid:3115:2:2» -> «8503115»), sonst null. */
export function uicOf(stopId) {
  const m = /ch:1:sloid:(\d{1,5})(?::|$)/.exec(String(stopId || ""));
  return m ? "85" + m[1].padStart(5, "0") : null;
}

/** Bewegt man sich? Aus den GPS-Punkten [{ lat, lon, t, speed }]: Geschwindigkeit des Geräts oder Weg pro Zeit ab 5 m/s (18 km/h). */
export function moving(S) {
  if (!S?.length) return false;
  const last = S[S.length - 1];
  if (Number.isFinite(last.speed) && last.speed >= 5) return true;
  const first = S[0], d = meters([first.lat, first.lon], [last.lat, last.lon]), dt = (last.t - first.t) / 1e3;
  return d >= 100 && dt > 0 && d / dt >= 5;
}

const NO = new Set(["AIRPLANE", "WALK", "BIKE", "CAR"]);
/**
 * Fahrten zu den GPS-Punkten S (alt -> neu) finden. segs: Antwort von map/trips.
 * -> [{ trip, line, mode, from, to, fromId, dep, arr, d, lag, score }], beste zuerst, jede Fahrt nur einmal.
 * d = Abstand zum Laufweg (m), lag = Verspätung, die zur Position passen würde (Min.).
 */
export function rideCandidates(segs, S, { maxD = 250, minLag = -3, maxLag = 25 } = {}) {
  if (!S?.length || !Array.isArray(segs)) return [];
  const last = S[S.length - 1], first = S[0], c = [last.lat, last.lon];
  const moved = S.length > 1 && meters([first.lat, first.lon], c) >= 80;
  const lim = Math.min(400, maxD + Math.max(0, +last.acc || 0)); // ungenaues GPS: etwas mehr Abstand erlauben
  const out = new Map();
  for (const s of segs) {
    if (!s?.polyline || NO.has(s.mode) || !s.trips?.length) continue;
    const line = decodePolyline(s.polyline, 5);
    if (line.length < 2) continue;
    const p = project(line, c);
    if (p.d > lim || !p.len) continue;
    const t0 = Date.parse(s.departure), t1 = Date.parse(s.arrival);
    if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) continue;
    const lag = (last.t - (t0 + (t1 - t0) * (p.along / p.len))) / 6e4;
    if (lag < minLag || lag > maxLag) continue;
    if (moved) { const p0 = project(line, [first.lat, first.lon]); if (p0.along > p.along + 20) continue; } // Gegenrichtung
    const score = p.d / 100 + Math.abs(lag) / (lag < 0 ? 1.5 : 4) + (s.realTime ? 0 : 0.2);
    for (const t of s.trips) {
      const key = `${t.routeShortName}|${s.from?.name}|${s.scheduledDeparture || s.departure}`; // derselbe Zug aus mehreren Datensätzen: einmal
      const o = { trip: t.tripId, line: t.routeShortName || "", mode: s.mode, from: s.from?.name || "", to: s.to?.name || "", fromId: s.from?.stopId || "", dep: s.scheduledDeparture || s.departure, arr: s.scheduledArrival || s.arrival, d: Math.round(p.d), lag: Math.round(lag), score };
      if (!out.has(key) || out.get(key).score > score) out.set(key, o);
    }
  }
  return [...out.values()].sort((a, b) => a.score - b.score);
}

/** Ist der beste Treffer eindeutig? (nur einer, oder deutlich besser als der zweite) */
export const sure = (C) => C.length === 1 || (C.length > 1 && C[1].score - C[0].score >= 1.5);

/**
 * Halte einer Fahrt bis zum letzten erreichten Halt (aus api/v5/trip), neuester zuerst: mögliche Einstiege.
 * fromName: letzter Halt vor der Position (aus der Erkennung). -> [{ n, id (UIC oder tr:…), dep, tz }]
 */
export function boardings(trip, fromName) {
  const L = trip?.legs?.[0]; if (!L) return [];
  const all = [L.from, ...(L.intermediateStops || []), L.to].filter(Boolean);
  let k = all.findIndex((s) => s.name === fromName);
  if (k < 0) k = all.length - 2;
  return all.slice(0, k + 1).filter((s) => s.scheduledDeparture || s.departure).map((s) => ({ n: s.name, id: uicOf(s.stopId) || uicOf(s.parentId) || "tr:" + s.stopId, dep: s.scheduledDeparture || s.departure, tz: s.tz || "", c: s.lat != null ? [s.lat, s.lon] : null })).reverse();
}
