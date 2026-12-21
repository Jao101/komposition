// Umzug von Viaduct: deren CSV-Export (Fahrten-Tabelle → CSV) in Komposition-Fahrten umwandeln.
// Viaduct hat keine offene Schnittstelle; die Datei enthält keine Koordinaten, die sucht die App danach selbst.
import { splitLine } from "./trwl.js";
import { CODE } from "./modes.js";

/** Erkennt den Viaduct-Export an seinen Spalten. */
export const isViaduct = (header) => ["trip_id", "departure_date", "departure_time", "from_station_name", "to_station_name", "mode"].every((k) => (header || []).map((h) => String(h).trim().replace(/^\ufeff/, "")).includes(k));

// Verkehrsmittel von Viaduct → Kategorie-Code der App (Zug: Gattung aus der Linie)
const MODE = { train: "rail", tram: "tram", metro: "metro", subway: "metro", bus: "bus", coach: "bus", ferry: "ship", boat: "ship", ship: "ship", "cable car": "cable", gondola: "cable", funicular: "cable" };
export const modeOf = (m) => MODE[String(m || "").trim().toLowerCase()] || "rail";

// Lange Betreibernamen → die Kürzel, die die App sonst auch verwendet
const OPS = {
  "Schweizerische Bundesbahnen": "SBB", "BLS AG": "BLS", "Schweizerische Südostbahn": "SOB", "Zentralbahn": "ZB", "Rhätische Bahn": "RhB",
  "Montreux-Berner Oberland-Bahn": "MOB", "Matterhorn Gotthard Bahn": "MGB", "Verkehrsbetriebe Zürich": "VBZ", "Sihltal-Zürich-Uetliberg-Bahn": "SZU",
  "Transports publics fribourgeois": "TPF", "Transports de Martigny et Régions": "TMR", "Aare Seeland mobil": "ASm", "Österreichische Bundesbahnen": "ÖBB",
  "Société Nationale des Chemins de fer Français": "SNCF", "Société Nationale des Chemins de fer Belges": "SNCB", "Nederlandse Spoorwegen": "NS",
  "DB Fernverkehr": "DB", "DB Regio": "DB", "Deutsche Bahn": "DB", "Trenitalia": "Trenitalia",
};
export const shortOp = (o) => OPS[String(o || "").trim()] || String(o || "").trim();

/** Ortszeit («2026-09-06», «05:54») in der Zeitzone `tz` → ISO-Zeit in UTC. */
export function zonedIso(date, time, tz = "Europe/Zurich") {
  if (!/^\d{4}-\d\d-\d\d$/.test(date || "") || !/^\d\d:\d\d/.test(time || "")) return null;
  const guess = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  let zone = "Europe/Zurich";
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); zone = tz; } catch { /* unbekannt: Zürich */ }
  const off = (ms) => { const p = new Date(ms).toLocaleString("sv", { timeZone: zone }).replace(" ", "T") + "Z"; return Date.parse(p) - ms; };
  let ms = guess - off(guess);
  ms = guess - off(ms); // zweimal: stimmt auch an der Umstellung Sommer-/Winterzeit
  return new Date(ms).toISOString();
}

// Grobe Ländergrenzen, damit die Bahnhofsuche nicht einen gleichnamigen Ort im falschen Land nimmt
const BOX = { CH: [45.8, 47.85, 5.9, 10.55], DE: [47.2, 55.1, 5.8, 15.1], FR: [41.3, 51.2, -5.2, 9.6], GB: [49.8, 60.9, -8.7, 1.8], BE: [49.4, 51.6, 2.5, 6.5], NL: [50.7, 53.6, 3.3, 7.3], AT: [46.3, 49.1, 9.5, 17.2], IT: [36.6, 47.1, 6.6, 18.6], LU: [49.4, 50.2, 5.7, 6.6], LI: [47.0, 47.3, 9.4, 9.7] };
export const inCountry = (c, cc) => { const b = BOX[cc]; return !b || (c && c[0] >= b[0] && c[0] <= b[1] && c[1] >= b[2] && c[1] <= b[3]); };

/** Kopfzeile + Zeilen (aus parseCSV) → Liste von Objekten mit Spaltennamen. */
export function records(rows) {
  const h = rows[0].map((x) => String(x).trim().replace(/^\ufeff/, ""));
  return rows.slice(1).filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, String(r[i] ?? "").trim()])));
}

/** Bahnhöfe, die gesucht werden müssen: [[Name, Land], …] ohne Doppelte. */
export function stationsOf(R) {
  const m = new Map();
  for (const r of R) for (const [n, c] of [[r.from_station_name, r.from_station_country], [r.to_station_name, r.to_station_country]]) if (n && !m.has(n)) m.set(n, c);
  return [...m.entries()];
}

/**
 * Eine Viaduct-Zeile → Zeile für die Tabelle trips. Abgesagte Fahrten → null.
 * @param coords Map Name → [lat, lon] (aus der Bahnhofsuche), fehlende = null
 */
export function toTrip(r, coords = new Map()) {
  if (/cancel/i.test(r.status || "") || !r.from_station_name || !r.to_station_name) return null;
  const dep = zonedIso(r.departure_date, r.departure_time, r.from_station_tz);
  if (!dep) return null;
  const arr = zonedIso(r.arrival_date || r.departure_date, r.arrival_time, r.to_station_tz || r.from_station_tz);
  const mode = modeOf(r.mode);
  const [pre, rest] = splitLine(r.line_number);
  let category = pre || (mode === "rail" ? String(r.train_type || "").toUpperCase() : CODE[mode]) || CODE[mode] || "";
  let train = String(r.train_code || "").trim() || String(r.line_number || "").trim();
  // «IR 2028», «TER96121»: Gattung steckt in der Zugnummer
  const tm = train.match(/^([A-Za-z]{1,5})\s*(\d+)$/);
  if (tm && (!category || tm[1].toUpperCase() === category)) { category = category || tm[1].toUpperCase(); train = tm[2]; }
  const line = rest || (!r.line_number && mode !== "rail" ? r.train_code : "");
  const details = { viaduct: r.trip_id };
  if (line) details.line = String(line);
  if (/1st|first|1\./i.test(r.travel_class)) details.class = "1. Klasse"; else if (/2nd|second|economy|2\./i.test(r.travel_class)) details.class = "2. Klasse";
  if (r.coach) details.wagon = r.coach.slice(0, 20);
  if (r.seat) details.seat = r.seat.slice(0, 20);
  const tags = [/commute/i.test(r.reason) && "pendeln", /business/i.test(r.reason) && "geschäftlich", ...String(r.tags || "").split(/[,;|]/)].map((x) => String(x || "").trim().toLowerCase().replace(/^#/, "").slice(0, 20)).filter(Boolean);
  if (tags.length) details.tags = [...new Set(tags)].slice(0, 8);
  const c = (n) => coords.get(n) || null;
  const vias = String(r.vias || "").split("|").map((x) => x.trim()).filter(Boolean);
  const late = Math.max(0, parseInt(r.delay) || 0);
  return {
    traveled_on: r.departure_date, dep, arr,
    from_station: r.from_station_name, to_station: r.to_station_name,
    stops: [{ n: r.from_station_name, c: c(r.from_station_name), t: dep }, ...vias.filter((n) => coords.get(n)).map((n) => ({ n, c: coords.get(n) })), { n: r.to_station_name, c: c(r.to_station_name), ...(arr ? { t: arr } : {}) }],
    km: Math.max(0, Math.round((parseFloat(r.distance_km) || 0) * 10) / 10),
    category, train, operator: shortOp(r.operator),
    vehicle_type: String(r.vehicles || "").slice(0, 60),
    vehicle_numbers: String(r.vehicle_numbers || "").split(/[,;|]/).map((x) => x.trim()).filter(Boolean).slice(0, 8),
    delay_min: late,
    note: [r.notes, r.journey && `Reise: ${r.journey}`].filter(Boolean).join(" · ").slice(0, 300),
    route: null, details, is_private: true,
  };
}
