// Umzug von Viaduct: deren CSV-Export (Fahrten-Tabelle → CSV) in Komposition-Fahrten umwandeln.
// Viaduct hat keine offene Schnittstelle; die Datei enthält keine Koordinaten, die sucht die App danach selbst.
import { splitLine, kmBetween } from "./trwl.js";
import { CODE, modeOf as modeOfCat } from "./modes.js";
import { cardOfType } from "./album.js";
import { SERIES } from "./fleetdata.js";
import { normNr, typeFor } from "./types.js";

/** Erkennt den Viaduct-Export an seinen Spalten. */
export const isViaduct = (header) => ["trip_id", "departure_date", "departure_time", "from_station_name", "to_station_name", "mode"].every((k) => (header || []).map((h) => String(h).trim().replace(/^\ufeff/, "")).includes(k));

// Verkehrsmittel von Viaduct → Kategorie-Code der App (Zug: Gattung aus der Linie)
const MODE = { train: "rail", tram: "tram", metro: "metro", subway: "metro", bus: "bus", coach: "bus", ferry: "ship", boat: "ship", ship: "ship", "cable car": "cable", gondola: "cable", funicular: "cable" };
export const modeOf = (m) => MODE[String(m || "").trim().toLowerCase()] || "rail";

// Lange Betreibernamen → die Kürzel, die die App sonst auch verwendet
const OPS = {
  "Schweizerische Bundesbahnen": "SBB", "BLS AG": "BLS", "Schweizerische Südostbahn": "SOB", "Schweizerische Südostbahn (SOB)": "SOB", "Zentralbahn": "ZB", "Rhätische Bahn": "RhB",
  "Montreux-Berner Oberland-Bahn": "MOB", "Matterhorn Gotthard Bahn": "MGB", "Verkehrsbetriebe Zürich": "VBZ", "Sihltal-Zürich-Uetliberg-Bahn": "SZU",
  "Transports publics fribourgeois": "TPF", "Transports de Martigny et Régions": "TMR", "Aare Seeland mobil": "ASm", "Österreichische Bundesbahnen": "ÖBB",
  "Société Nationale des Chemins de fer Français": "SNCF", "Société Nationale des Chemins de fer Belges": "SNCB", "Nederlandse Spoorwegen": "NS",
  "DB Fernverkehr": "DB", "DB Regio": "DB", "Deutsche Bahn": "DB", "Trenitalia": "Trenitalia",
};
// Weitere Schreibweisen, vor allem aus Träwelling und den Fahrplänen im Ausland (Transitous). Getrennt von OPS, damit der Export für Viaduct (longOp) gleich bleibt
const MORE = new Map(Object.entries({
  "Verkehrsbetriebe Zürichsee und Oberland": "VZO", "Verkehrsbetriebe Glattal": "VBG", "Basler Verkehrsbetriebe": "BVB", "Baselland Transport": "BLT", "Transports Publics Genevois": "TPG",
  "Transports publics de la région lausannoise": "TL", "Transports de la région Morges-Bière-Cossonay": "MBC", "Lausanne-Echallens-Bercher": "LEB", "Chemins de fer du Jura": "CJ", "Transports Publics du Chablais": "TPC",
  "Service d'automobiles TPF": "TPF", "Service d'automobiles TMR": "TMR", "Sierre-Montana-Crans": "SMC", "Regionalps": "RegionAlps", "Regionalverkehr Bern-Solothurn": "RBS", "Appenzeller Bahnen": "AB",
  "Matterhorn-Gotthard-Bahn": "MGB", "Montreux Berner Oberland Bahn": "MOB", "PostAuto Schweiz": "PostAuto",
  "OEBB Personenverkehr AG Kundenservice": "ÖBB", "ÖBB-Personenverkehr AG": "ÖBB", "SNCB-NMBS": "SNCB", "NMBS/SNCB": "SNCB",
  "Aargau Verkehr": "AVA", "Aargau Verkehr AG": "AVA", "Städtische Verkehrsbetriebe Bern": "Bernmobil", "Verkehrsbetriebe der Stadt St.Gallen": "VBSG", "Verkehrsbetriebe Luzern AG": "VBL", "Transports Publics Neuchâtelois SA": "TRN", "tl": "TL",
  "SNCF Voyageurs": "SNCF", "Société nationale des chemins de fer français (SNCF)": "SNCF", "Société Nationale des Chemins de Fer Luxembourgeois (CFL)": "CFL",
}).map(([k, v]) => [k.toLowerCase(), v]));
/** Betreiber beim Einchecken und für die Importe: bekanntes Kürzel, sonst der Name, wie er ist */
export const shortOp = (o) => { const s = String(o || "").trim(); const n = s.replace(/ \([a-z]{2,5}\)$/, ""); return OPS[s] || MORE.get(s.toLowerCase()) || OPS[n] || MORE.get(n.toLowerCase()) || (/^DB (Regio|Fernverkehr)\b/.test(s) ? "DB" : s); };

/** Kürzel → langer Name, wie ihn Viaduct schreibt */
export const longOp = (o, cat = "") => { const s = String(o || "").trim(); return s === "DB" ? (/^(ICE|IC|EC|ECE|EN|NJ)$/.test(cat) ? "DB Fernverkehr" : "DB Regio") : Object.keys(OPS).find((k) => OPS[k] === s) || s; };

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

const viasOf = (r) => String(r.vias || "").split("|").map((x) => x.trim()).filter(Boolean);
/** Bahnhöfe, die gesucht werden müssen: [[Name, Land], …] ohne Doppelte. Zwischenhalte nicht: Das wären fünfmal so viele Anfragen, die App ergänzt sie später aus dem Fahrplan. */
export function stationsOf(R) {
  const m = new Map();
  for (const r of R) for (const [n, c] of [[r.from_station_name, r.from_station_country], [r.to_station_name, r.to_station_country]]) if (n && !m.has(n)) m.set(n, c);
  return [...m.entries()];
}

// ---- Gattung, Zugnummer und Linie ----
// Bahnen, die Viaduct vor die Linie schreibt («DB S1»): keine Gattung
const FIRM = /^(DB|ÖBB|OEBB|SBB|CFF|FFS|BLS|SOB|NS|SNCF|SNCB|NMBS|CFL)$/i, FIRM_PRE = /^(?:DB|ÖBB|OEBB|SBB|CFF|FFS|BLS|SOB|NS|SNCF|SNCB|NMBS|CFL)\s+(?=[A-Za-z]{1,5}\s*\d)/i;
// Bei diesen Gattungen ist die Nummer immer die Zugnummer, auch wenn sie kurz ist (ICE 7, EC 8)
const RUNS = new Set(["ICE", "EC", "ECE", "ECD", "EN", "NJ", "RJ", "RJX", "TGV", "EST", "THA"]);
// Gattungen, die in der Zugnummer stehen dürfen und dann gelten («L3» + «TER23484» → TER). In GB steht dort das Kürzel der Bahn («GR6120»): bleibt ganz stehen
const INCODE = new Set([...RUNS, "IC", "IR", "IRE", "RE", "RB", "R", "S", "SN", "REX", "PE", "TER"]);
/** Ist die Nummer nach der Gattung die Zugnummer (nicht die Linie)? «IC 529», «IR 1758», «ICE 73» ja; «IC 5», «RE 33», «S 15», «RB 110» nein. */
const isRun = (cat, n) => /^\d+$/.test(n) && (RUNS.has(cat) || n.length >= (/^(IC|IR|IRE)$/.test(cat) ? 3 : 4));
const bare = (n) => (/^\d+$/.test(n) ? n.replace(/^0+(?=\d)/, "") : n); // «0619» → «619» wie bei Träwelling

/** Linie, Zugnummer und Zugtyp aus einer Liste → { category, train, line }. Unbekannte Linie bleibt leer, train ist dann die Zugnummer. */
export function service(lineText, code, type = "", mode = "rail") {
  let L = String(lineText || "").trim().replace(/^S N(?=\d)/i, "SN").replace(FIRM_PRE, "");
  if (FIRM.test(L)) L = "";
  const C = String(code || "").trim(), T = FIRM.test(String(type || "").trim()) ? "" : String(type || "").trim().toUpperCase();
  if (mode !== "rail") { // Tram, Metro, Bus, Schiff: Nummer = Linie
    const [p, n] = splitLine(L || C), own = p && modeOfCat(p) === mode, line = own ? n : (L || C).replace(/^(tram|bus|metro)\s+/i, "");
    return { category: own ? p : CODE[mode] || "", train: line, line };
  }
  let [cat, line] = splitLine(L), no = "";
  if (!cat && T && L.toUpperCase().startsWith(T + " ")) { cat = T; line = L.slice(T.length).trim(); } // «PE LIX»
  if (L) cat ||= T; else if (T && C.match(/^[A-Za-z]{1,5}/)?.[0].toUpperCase() !== T && !INCODE.has(C.match(/^[A-Za-z]{1,5}/)?.[0].toUpperCase())) cat = T;
  const m = C.match(/^([A-Za-z]{1,5})\s*(\d+)$/);
  if (m) {
    const p = m[1].toUpperCase();
    if (!L && !isRun(p, m[2])) { cat = p; line = m[2]; } // «R1» ist eine Linie
    else {
      if (cat && cat !== p && !INCODE.has(p)) no = C;
      else { if (cat !== p) line = ""; cat = p; no = m[2]; }
    }
  } else no = C;
  cat ||= T;
  if (RUNS.has(cat)) line = line.replace(/^[A-Z]+\s+(?=\d+$)/i, ""); // «TGV INOUI 9210»
  if (!no && isRun(cat, line)) { no = line; line = ""; }
  no = bare(no);
  if (bare(line) === no) line = "";
  return { category: cat, train: no || line || L, line };
}
/** Zugnummer → Linie aus schon vorhandenen Fahrten («IC 529» → «5»). Eine Zugnummer gehört zu einer Linie; widersprechen sich Fahrten, gilt keine. */
export function lineBook(trips) {
  const m = new Map();
  for (const t of trips || []) {
    const c = String(t.category || "").toUpperCase(), n = String(t.train || ""), l = String(t.details?.line || "").trim().replace(new RegExp(`^${c.replace(/\W/g, "")}\\s*`, "i"), "");
    if (!/^(IC|IR|RE|S)$/.test(c) || !/^\d{3,}$/.test(n) || !/^\d{1,2}$/.test(l)) continue;
    const k = c + n; m.set(k, m.has(k) && m.get(k) !== l ? "" : l);
  }
  return m;
}

// ---- Fahrzeugtyp ----
/**
 * Verständlicher Name: «RABe 514» → «DTZ», «Bombardier Twindexx Swiss Express» → «FV-Dosto». Ist der Name allein nicht eindeutig,
 * bleibt die Baureihe dabei («KISS (RABe 511)»), sonst fehlt der Zug im Sammelalbum. Unbekanntes bleibt, ohne Bahn davor.
 */
export function vehicleType(v, op = "") {
  const one = (x) => {
    x = x.trim();
    const card = cardOfType(x, op);
    if (card && /^Re \d/.test(card.sub)) return card.sub; // Lok: «Re 450»
    if (card) return cardOfType(card.name, op) === card ? card.name : `${card.name} (${card.sub})`;
    const de = x.match(/\b(?:BR|Baureihe)\s*(\d{3})\b/i); if (de && SERIES.D[+de[1]]) return SERIES.D[+de[1]];
    const at = x.match(/(?:ÖBB|Rh|Reihe)\s*(\d{4})\b/i); if (at && SERIES.A[+at[1]]) return SERIES.A[+at[1]];
    return x.replace(/^(SBB-CFF-FFS|SBB|BLS|SOB|SZU|SNCF|DB|ÖBB|British Rail)\s+/i, "");
  };
  return [...new Set(String(v || "").split(/[|,;]/).map(one).filter(Boolean))].join(" + ").slice(0, 60);
}

/** Fahrzeugnummern der Datei in der Schreibweise der App («RABe 511 040», «511040», «94 85 7 511 040-1» → «511 040»), sonst fehlen sie im Sammelalbum */
export const vehicleNumbers = (v, op = "") => [...new Set(String(v || "").split(/[,;|+&\n]|(?<=\d{3})\s*\/\s*(?=\d{3})/).map((x) => x.trim() && normNr(x, op)).filter(Boolean))].slice(0, 8);

/** Ankunft vor der Abfahrt: über Mitternacht ohne Datum → nächster Tag, sonst ist die Zeit falsch → ohne Ankunft. */
function fixArr(dep, arr) {
  if (!arr || Date.parse(arr) >= Date.parse(dep)) return arr;
  const n = Date.parse(arr) + 864e5, h = (n - Date.parse(dep)) / 36e5;
  return h > 0 && h <= 14 ? new Date(n).toISOString() : null;
}

/** Zwischenhalte nur ganz oder gar nicht: Fehlt einer oder liegt einer weiter weg, als die Strecke lang ist, sucht die App später alle im Fahrplan. */
function viaStops(r, c) {
  const V = viasOf(r).map((n) => ({ n, c: c(n) })), a = c(r.from_station_name), b = c(r.to_station_name), km = parseFloat(r.distance_km) || 0;
  const ok = V.every((v) => v.c && (!a || !b || !km || kmBetween(a, v.c) + kmBetween(v.c, b) <= km * 1.1 + 3));
  return ok ? V : [];
}

/** Liegen zwei Orte für die Fahrzeit unmöglich weit auseinander? (Luftlinie; 2 Minuten Spielraum, weil die Zeiten gerundet sind) */
export function tooFast(a, b, dep, arr, mode = "rail") {
  const h = (Date.parse(arr) - Date.parse(dep) + 12e4) / 36e5;
  return !!a && !!b && h > 0 && kmBetween(a, b) / h > (mode === "rail" ? 450 : 150);
}

/**
 * Eine Viaduct-Zeile → Zeile für die Tabelle trips. Abgesagte und verpasste Fahrten → null.
 * @param coords Map Name → [lat, lon] (aus der Bahnhofsuche), fehlende = null
 * @param book lineBook(alle sichtbaren Fahrten): ergänzt die Linie, wenn Viaduct nur die Zugnummer kennt
 */
export function toTrip(r, coords = new Map(), book = null) {
  if (/cancel|missed/i.test(r.status || "") || !r.from_station_name || !r.to_station_name) return null;
  const dep = zonedIso(r.departure_date, r.departure_time, r.from_station_tz);
  if (!dep) return null;
  const arr = fixArr(dep, zonedIso(r.arrival_date || r.departure_date, r.arrival_time, r.to_station_tz || r.from_station_tz));
  const mode = modeOf(r.mode);
  const { category, train, line: own } = service(r.line_number, r.train_code, r.train_type, mode), line = own || book?.get(category + train) || "";
  const details = { viaduct: r.trip_id };
  if (line) details.line = String(line);
  if (/1st|first|1\./i.test(r.travel_class)) details.class = "1. Klasse"; else if (/2nd|second|economy|2\./i.test(r.travel_class)) details.class = "2. Klasse";
  if (r.coach) details.wagon = r.coach.slice(0, 20);
  if (r.seat) details.seat = r.seat.slice(0, 20);
  const tags = [/commute/i.test(r.reason) && "pendeln", /business/i.test(r.reason) && "geschäftlich", ...String(r.tags || "").split(/[,;|]/)].map((x) => String(x || "").trim().toLowerCase().replace(/^#/, "").slice(0, 20)).filter(Boolean);
  if (tags.length) details.tags = [...new Set(tags)].slice(0, 8);
  // Ohne Ort im Namen («Johanneskirche») trifft die Suche leicht eine andere Stadt: Was in der Zeit nicht zu schaffen ist, kommt ohne Koordinaten und ohne km
  const far = tooFast(coords.get(r.from_station_name), coords.get(r.to_station_name), dep, arr, mode), c = (n) => (far ? null : coords.get(n) || null);
  const late = Math.max(0, parseInt(r.delay) || 0), op = shortOp(r.operator), nrs = vehicleNumbers(r.vehicle_numbers, op);
  return {
    traveled_on: r.departure_date, dep, arr,
    from_station: r.from_station_name, to_station: r.to_station_name,
    stops: [{ n: r.from_station_name, c: c(r.from_station_name), t: dep }, ...viaStops(r, c), { n: r.to_station_name, c: c(r.to_station_name), ...(arr ? { t: arr } : {}) }],
    km: far ? 0 : Math.max(0, Math.round((parseFloat(r.distance_km) || 0) * 10) / 10),
    category, train, operator: op,
    vehicle_type: vehicleType(r.vehicles, op) || typeFor(nrs, op).slice(0, 60),
    vehicle_numbers: nrs,
    delay_min: late,
    note: [r.notes, r.journey && `Reise: ${r.journey}`].filter(Boolean).join(" · ").slice(0, 300),
    route: null, details, is_private: true,
  };
}
