// GPX-Export: jede Fahrt als eigene Strecke (trk). Die Linie ist die berechnete Route, sonst die Halte mit Koordinaten.
const esc = (s) => String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
export const lineOf = (t) => (Array.isArray(t.route) && t.route.length > 1 ? t.route : (t.stops || []).filter((s) => Array.isArray(s.c)).map((s) => s.c));
/** Fahrten -> GPX-Text. Fahrten ohne Linie (weniger als 2 Punkte) werden übersprungen. */
export function toGPX(trips) {
  const out = [];
  for (const t of trips) {
    const line = lineOf(t).filter((p) => Number.isFinite(+p[0]) && Number.isFinite(+p[1]));
    if (line.length < 2) continue;
    const name = `${t.traveled_on || ""} ${t.from_station || ""} → ${t.to_station || ""}`.trim();
    out.push(`<trk><name>${esc(name)}</name>${t.train ? `<desc>${esc(t.train)}</desc>` : ""}<trkseg>${line.map((p) => `<trkpt lat="${(+p[0]).toFixed(5)}" lon="${(+p[1]).toFixed(5)}"/>`).join("")}</trkseg></trk>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Komposition" xmlns="http://www.topografix.com/GPX/1/1">\n${out.join("\n")}\n</gpx>\n`;
}
