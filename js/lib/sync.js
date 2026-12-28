// Fahrten abgleichen: Beim Neuladen kommen nur Fahrten, die sich seit dem letzten Mal geändert haben (Spalte updated_at),
// dazu die Liste aller sichtbaren IDs (gelöschte fallen weg). Für den Offline-Speicher werden Linien kompakt abgelegt.
// Reine Funktionen (getestet in tests/unit/sync.test.mjs).
import { decodePolyline } from "./transitous.js";

/** Späteste Änderung (ISO-Text, wie vom Server) oder null, wenn eine Fahrt keine hat (alte Datenbank: dann immer alles laden). */
export function lastStamp(rows) {
  let best = null, bt = -Infinity;
  for (const r of rows || []) {
    const t = Date.parse(r?.updated_at);
    if (!Number.isFinite(t)) return null;
    if (t > bt) { bt = t; best = r.updated_at; }
  }
  return best;
}
/** Etwas früher als die letzte Änderung fragen (gleichzeitige Änderungen nicht verpassen). */
export const since = (stamp, ms = 6e4) => new Date(Date.parse(stamp) - ms).toISOString();

/** Alte Liste + geänderte Fahrten; ids: alle Fahrten, die es noch gibt (Rest ist gelöscht oder nicht mehr sichtbar). */
export function mergeTrips(old, changed, ids) {
  const keep = new Set(ids), m = new Map();
  for (const t of old || []) if (keep.has(t.id)) m.set(t.id, t);
  for (const t of changed || []) if (keep.has(t.id)) m.set(t.id, t);
  return [...m.values()];
}

/** Google-Polyline (precision 5, etwa 1 m) aus [[lat, lon], ...]. */
export function encodePolyline(pts, precision = 5) {
  const f = 10 ** precision; let out = "", plat = 0, plon = 0;
  const enc = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ""; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const p of pts) { const la = Math.round(p[0] * f), lo = Math.round(p[1] * f); out += enc(la - plat) + enc(lo - plon); plat = la; plon = lo; }
  return out;
}
const isLine = (r) => Array.isArray(r) && r.length > 1 && r.every((c) => Array.isArray(c) && Number.isFinite(+c[0]) && Number.isFinite(+c[1]));
const texts = new WeakMap(), sleeping = new WeakMap(); // schon gerechnet: Linie → Text; Fahrt → Text, solange ihre Linie niemand gebraucht hat
const textOf = (r) => { let p = texts.get(r); if (!p) texts.set(r, (p = encodePolyline(r))); return p; };
/** Kennzahl der Linie einer Fahrt (ändert sich mit ihr), ohne sie zu entpacken */
export const lineMark = (t) => { const p = sleeping.get(t); if (p !== undefined) return p.length; const r = t.route; return Array.isArray(r) ? texts.get(r)?.length ?? r.length : 0; };
/** Für den Offline-Speicher: Linie als Text (etwa 5-mal kleiner). */
export const packTrips = (T) => (T || []).map((t) => {
  const p = sleeping.get(t); if (p === undefined) return isLine(t.route) ? { ...t, route: undefined, routeP: textOf(t.route) } : t;
  const o = { routeP: p }; for (const k of Object.keys(t)) if (k !== "route") o[k] = t[k]; return o;
});
/** Aus dem Offline-Speicher: Linie wieder als Punkte, aber erst, wenn sie jemand braucht (alle auf einmal bremst den Start). */
export const unpackTrips = (T) => (T || []).map((t) => {
  if (typeof t.routeP !== "string") return t;
  const { routeP, ...r } = t, put = (value) => { sleeping.delete(r); delete r.packed; Object.defineProperty(r, "route", { value, writable: true, enumerable: true, configurable: true }); return value; };
  sleeping.set(r, routeP);
  Object.defineProperty(r, "packed", { value: routeP.length, configurable: true }); // Länge des Textes, für Prüfungen ohne Entpacken (linecalc.js)
  return Object.defineProperty(r, "route", { enumerable: true, configurable: true, get() { const l = decodePolyline(routeP, 5); texts.set(l, routeP); return put(l); }, set: put });
});
