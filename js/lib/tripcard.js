// Fahrt als Bild teilen: reine Hilfen (Strecke einpassen, Texte), ohne DOM
import { lineNameOf } from "./trwl.js";
import { minutes, duration, num } from "./format.js";

/** Punkte [lat, lon] winkeltreu (Breite mit cos korrigiert) in ein Rechteck einpassen. @returns [[x, y], …] oder [] */
export function fitLine(pts, { x = 0, y = 0, w, h, pad = 40 }) {
  const P = (pts || []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (P.length < 2) return [];
  const k = Math.cos(P.reduce((s, p) => s + p[0], 0) / P.length * Math.PI / 180);
  const X = P.map((p) => p[1] * k), Y = P.map((p) => -p[0]);
  const x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y);
  const s = Math.min((w - 2 * pad) / ((x1 - x0) || 1e-9), (h - 2 * pad) / ((y1 - y0) || 1e-9));
  const ox = x + (w - (x1 - x0) * s) / 2, oy = y + (h - (y1 - y0) * s) / 2;
  return P.map((_, i) => [ox + (X[i] - x0) * s, oy + (Y[i] - y0) * s]);
}

/** Inhalt der Karte: Titelzeile, Linie, Kennzahlen, Fahrzeug, Link. */
export function cardText(t, base) {
  const min = minutes(t), line = lineNameOf(t);
  const stats = [
    t.km > 0 && ["Strecke", `${num(t.km, t.km < 10 ? 1 : 0)} km`],
    min && ["Dauer", duration(min)],
    t.dep && t.arr && ["Verspätung", t.delay_min > 0 ? `+${t.delay_min} Min.` : "pünktlich"],
  ].filter(Boolean);
  const veh = [t.vehicle_type, (t.vehicle_numbers || []).slice(0, 3).join(", ")].filter(Boolean).join(" · ");
  return {
    line: line === "Fahrt" ? "" : line, from: t.from_station || "", to: t.to_station || "", stats, veh,
    url: t.is_private ? "" : `${base}#/fahrt/${t.id}`,
    text: `${t.rider ? t.rider + ": " : ""}${t.from_station} → ${t.to_station}${line && line !== "Fahrt" ? ` mit ${line}` : ""}${veh ? ` (${veh})` : ""}`,
  };
}
