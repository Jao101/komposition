// Fahrplan ausserhalb der Schweiz: Transitous (https://transitous.org, offenes europaweites Routing auf MOTIS-Basis).
// Nutzungsregeln: nur für Open-Source-Projekte ohne kommerziellen Zweck, sichtbarer Link auf https://transitous.org/sources/.
// Wandelt die Antworten in das Format von transport.opendata.ch um, damit der Check-in gleich bleibt.
import { lineKm, roundKm, dist } from "./geo.js";

export const TR_API = "https://api.transitous.org/api/";
export const TR_SOURCES = "https://transitous.org/sources/";
export const TR_PREFIX = "tr:";
export const isTr = (id) => String(id || "").startsWith(TR_PREFIX);

// Verkehrsmittel der App (MODES[..].api) -> Transitous-Modi
export const TR_MODES = {
  // Als eine Liste mit Kommas schicken (mehrere mode=-Parameter wertet die API nur zum ersten aus). «RAIL» nicht: das schliesst U-Bahnen ein.
  train: ["HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL", "REGIONAL_FAST_RAIL", "REGIONAL_RAIL", "SUBURBAN"],
  tram: ["TRAM", "SUBWAY"],
  bus: ["BUS", "COACH"],
  ship: ["FERRY"],
  cableway: ["AERIAL_LIFT", "FUNICULAR"],
};
const MODE_CAT = { TRAM: "T", SUBWAY: "M", BUS: "B", COACH: "B", FERRY: "BAT", AERIAL_LIFT: "GB", FUNICULAR: "FUN" };

/** Grob: liegt der Punkt in der Schweiz (inkl. Liechtenstein)? Nur für die Wahl der Quelle bei «In der Nähe». */
export const inSwitzerland = (lat, lon) => lat > 45.8 && lat < 47.81 && lon > 5.95 && lon < 10.5;

/** geocode / reverse-geocode -> Liste wie opendata «locations». Schweizer Halte weglassen (die kommen aus den Schweizer Quellen). */
export function stationsFromTr(list, { keepCH = false } = {}) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x.type === "STOP" && x.id && x.lat != null && (x.modes?.length ?? 1) && (keepCH || x.country !== "CH"))
    .map((x) => ({ id: TR_PREFIX + x.id, name: x.name, coordinate: { type: "WGS84", x: x.lat, y: x.lon }, country: x.country || "", tz: x.tz || "" }))
    // derselbe Bahnhof aus mehreren Datensätzen: nur einmal (Abfahrten kommen ohnehin über den Umkreis aus allen)
    .filter((x, i, L) => !L.slice(0, i).some((y) => y.name.toLowerCase() === x.name.toLowerCase() && dist([y.coordinate.x, y.coordinate.y], [x.coordinate.x, x.coordinate.y]) < 1));
}

const minutesLate = (t, s) => (t && s ? Math.max(0, Math.round((Date.parse(t) - Date.parse(s)) / 6e4)) : 0);

/** «IC 850», «RJX 768», «S80», «RE3 (3344)», «U1», «18» -> { category, number, trainNumber } */
export function parseLine(display, tripShort, mode) {
  const d = String(display || tripShort || "").trim(), ts = String(tripShort || "").trim();
  const nz = (x) => (x ? String(+x) : x); // «03263» -> «3263»
  const paren = nz(/\((\d{2,6})\)/.exec(d)?.[1]);
  const long = nz(/\b(\d{3,6})\b/.exec(ts)?.[1] || /\b(\d{3,6})\b/.exec(d)?.[1]);
  const m = /^([A-Za-z]{1,5})\s*(\S.*)?$/.exec(d);
  if (MODE_CAT[mode]) return { category: MODE_CAT[mode], number: d.replace(/\s*\(.*\)$/, ""), trainNumber: "" };
  if (m && /^[A-Z]+$/.test(m[1].toUpperCase()) && m[1].length <= 5 && (!m[2] || /^\d/.test(m[2]))) {
    const raw = (m[2] || "").replace(/\s*\(.*\)$/, "").split(/[\s/]/)[0], num = /^\d+$/.test(raw) ? nz(raw) : raw;
    return { category: m[1].toUpperCase(), number: num, trainNumber: paren || long || (num.length >= 3 ? num : "") };
  }
  return { category: "", number: "", trainNumber: paren || long || "" };
}

/** stoptimes -> Abfahrten wie opendata «stationboard». passList wird erst beim Wählen über tripFromTr nachgeladen. */
export function boardFromTr(data) {
  const rows = (data?.stopTimes || []).filter((s) => !s.place?.cancelled && !s.cancelled).map((s) => {
    const p = s.place || {}, l = parseLine(s.displayName || s.routeShortName, s.tripShortName, s.mode);
    const dep = p.departure || p.scheduledDeparture;
    return {
      name: l.trainNumber && l.category ? `${l.category} ${l.trainNumber}` : s.displayName || s.routeShortName || "",
      category: l.category, number: l.number, trainNumber: l.trainNumber, operator: s.agencyName || "", to: cleanName(s.headsign),
      stop: { departure: p.scheduledDeparture || dep, platform: p.track || p.scheduledTrack || null, delay: minutesLate(dep, p.scheduledDeparture), prognosis: {} },
      passList: [{ station: { name: cleanName(p.name), coordinate: p.lat != null ? { type: "WGS84", x: p.lat, y: p.lon } : null, tz: p.tz || "" }, arrival: null, departure: p.scheduledDeparture || dep, delay: minutesLate(dep, p.scheduledDeparture), platform: null }],
      tr: { trip: s.tripId, stop: p.stopId || "", parent: p.parentId || "" }, rt: !!s.realTime,
    };
  });
  // Derselbe Zug kommt oft aus mehreren Länder-Datensätzen (z. B. ICE aus AT und DE). Gleiche Gattung, Nummer und Abfahrt = einmal;
  // die Variante mit Echtzeit gewinnt, die anderen Fahrten bleiben als «alts» (beim Wählen zählt die mit den meisten Halten).
  const seen = new Map(), out = [];
  for (const r of rows) {
    const n = r.trainNumber || r.number, k = n && r.category ? `${r.category}|${n}|${r.stop.departure}` : null;
    if (!k) { out.push(r); continue; }
    const i = seen.get(k);
    if (i == null) { seen.set(k, out.length); out.push(r); continue; }
    const keep = r.rt && !out[i].rt ? r : out[i], other = keep === r ? out[i] : r;
    keep.tr.alts = [...(keep.tr.alts || []), other.tr.trip, ...(other.tr.alts || [])];
    out[i] = keep;
  }
  return out;
}

/** Google-Polyline (precision 5 oder 6) -> [[lat, lon], ...] */
export function decodePolyline(str, precision = 6) {
  const f = 10 ** precision, out = [];
  let i = 0, lat = 0, lon = 0;
  while (i < (str || "").length) {
    for (const k of [0, 1]) {
      let shift = 0, res = 0, b;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const v = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += v; else lon += v;
    }
    out.push([lat / f, lon / f]);
  }
  return out;
}

// Haltestellennamen: Die deutschen Daten (DELFI) hängen oft «Bahnhof» an («Engen Bahnhof», «Horb Bahnhof/ZOB») oder lassen den Ort weg
// («Hauptbahnhof» für Stuttgart Hbf). Anhängsel weg; Namen ohne Ort ergänzt die App über die Umgebungssuche (placeName).
export const cleanName = (n) => {
  const t = String(n || "").trim(), r = t.replace(/\s+(Bahnhof(\s*\/?\s*ZOB)?|Bf\.?)$/i, "").replace(/,\s*$/, "");
  return r && !isGenericName(r) ? r : t;
};
const GENERIC_STOP = /^(haupt)?bahnhof(\s*\/?\s*zob)?$|^hbf\.?$|^zob$|^busbahnhof$|^bahnhof(platz|strasse|straße)$|^gare( sncf)?$|^stazione$|^station$/i;
export const isGenericName = (n) => GENERIC_STOP.test(String(n || "").trim());
/**
 * Voller Name für einen Halt ohne Ort. rev = Antwort von reverse-geocode am Halt (nächste zuerst).
 * 1. ein Treffer in der Nähe, der den Namen enthält und länger ist («Stuttgart Hauptbahnhof»); 2. sonst Ort + Name. Sonst null.
 */
export function placeName(n, rev, c) {
  const L = (Array.isArray(rev) ? rev : []).filter((x) => x.name && (!c || x.lat == null || dist([x.lat, x.lon], c) < 0.6));
  const want = String(n || "").toLowerCase();
  const full = L.find((x) => x.name.toLowerCase().includes(want) && x.name.trim().length > want.length && !isGenericName(x.name));
  if (full) return cleanName(full.name);
  const a = (L[0]?.areas || []).filter((x) => x.adminLevel >= 6 && x.adminLevel <= 8);
  const city = (a.find((x) => x.default) || a.find((x) => x.unique) || a[0])?.name;
  return city ? `${city} ${n}` : null;
}
const stopRow = (s) => ({ station: { name: cleanName(s.name), coordinate: s.lat != null ? { type: "WGS84", x: s.lat, y: s.lon } : null, tz: s.tz || "" },
  arrival: s.scheduledArrival || s.arrival || null, departure: s.scheduledDeparture || s.departure || null,
  delay: minutesLate(s.arrival || s.departure, s.scheduledArrival || s.scheduledDeparture), platform: s.track || s.scheduledTrack || null });

/**
 * trip -> { passList ab dem Einstiegshalt, line (ganzer Laufweg oder null) }.
 * Der Einstiegshalt wird über die Halte-ID oder den nächsten Halt zur Abfahrtsstation gefunden.
 */
export function tripFromTr(data, board, { strict = false } = {}) {
  const L = data?.legs?.[0];
  if (!L) return null;
  const all = [L.from, ...(L.intermediateStops || []), L.to].filter(Boolean);
  const want = board?.tr || {}, c0 = board?.passList?.[0]?.station?.coordinate;
  let i = all.findIndex((s) => (want.stop && s.stopId === want.stop) || (want.parent && s.parentId === want.parent));
  if (i < 0 && c0) { let best = Infinity; all.forEach((s, k) => { const d = dist([s.lat, s.lon], [c0.x, c0.y]); if (d < best && k < all.length - 1) { best = d; i = k; } }); if (best > 2) i = -1; }
  if (i < 0) { if (strict) return null; i = 0; }
  const g = L.legGeometry, line = g?.points ? decodePolyline(g.points, g.precision ?? 6) : null;
  return { passList: all.slice(i).map(stopRow), line: line && line.length > 1 ? line : null };
}

const nearestIdx = (line, c, from = 0) => { let best = Infinity, k = from; for (let i = from; i < line.length; i++) { const d = dist(line[i], c); if (d < best) { best = d; k = i; } } return [k, best]; };

/**
 * Laufweg zwischen Ein- und Ausstieg ausschneiden. null, wenn er nur aus Geraden zwischen den Halten besteht
 * (manche Quellen liefern keinen echten Gleisverlauf) oder nicht zu den Halten passt; dann rechnet die App die Linie selbst.
 */
export function cutLine(line, stops, factor = 2.5) {
  const S = (stops || []).filter((s) => s.c);
  if (!line || line.length < 2 || S.length < 2) return null;
  const [a, da] = nearestIdx(line, S[0].c), [b, db] = nearestIdx(line, S[S.length - 1].c, a);
  if (da > 1.5 || db > 1.5 || b <= a) return null;
  const part = line.slice(a, b + 1).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
  if (part.length < Math.max(S.length * 2, 8)) return null; // kaum mehr Punkte als Halte: keine echte Strecke
  const km = lineKm(part), direct = S.reduce((n, s, i) => (i ? n + dist(S[i - 1].c, s.c) : 0), 0);
  if (km < direct * 0.9 || km > direct * factor + 5) return null;
  return { line: part, km: roundKm(km) };
}

/** Linie vereinfachen (Douglas-Peucker): Punkte weg, die weniger als tol km neben der Linie liegen. */
export function simplify(line, tol = 0.006) {
  if (line.length < 3) return line;
  const k = Math.cos(line[0][0] * Math.PI / 180) * 111.32, X = line.map((p) => [p[1] * k, p[0] * 111.2]), keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const todo = [[0, line.length - 1]];
  while (todo.length) {
    const [i, j] = todo.pop(), dx = X[j][0] - X[i][0], dy = X[j][1] - X[i][1], l = dx * dx + dy * dy;
    let far = tol, m = -1;
    for (let q = i + 1; q < j; q++) {
      const s = l ? Math.max(0, Math.min(1, ((X[q][0] - X[i][0]) * dx + (X[q][1] - X[i][1]) * dy) / l)) : 0;
      const d = Math.hypot(X[q][0] - X[i][0] - s * dx, X[q][1] - X[i][1] - s * dy);
      if (d > far) { far = d; m = q; }
    }
    if (m > 0) { keep[m] = 1; todo.push([i, m], [m, j]); }
  }
  return line.filter((_, i) => keep[i]);
}

/** Verläufe direkter Züge aus einer Transitous-Verbindungssuche, auf a → b zugeschnitten. → [{ line, km }], gleiche Längen nur einmal. */
export function linesFromPlan(data, a, b) {
  const out = [];
  for (const it of data?.itineraries || []) {
    const L = (it.legs || []).filter((l) => l.mode !== "WALK");
    if (L.length !== 1 || !L[0].legGeometry?.points) continue;
    const r = cutLine(decodePolyline(L[0].legGeometry.points, L[0].legGeometry.precision ?? 6), [{ c: a }, { c: b }], 3.2);
    if (r && !out.some((o) => Math.abs(o.km - r.km) < 0.3)) out.push({ line: simplify(r.line), km: r.km });
  }
  return out;
}

const norm = (n) => String(n || "").toLowerCase().replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(hbf|hauptbahnhof|bahnhof|bf|stazione|gare|centrale)\b|[^a-z0-9]/g, "");
const sameStop = (a, b) => {
  const ca = a.station?.coordinate, cb = b.station?.coordinate;
  if (ca?.x && cb?.x && dist([ca.x, ca.y], [cb.x, cb.y]) < 1.5) return true;
  return !!norm(a.station?.name) && norm(a.station?.name) === norm(b.station?.name);
};

/**
 * Schweizer Halteliste (endet oft kurz nach der Grenze) mit der Halteliste aus Transitous verlängern:
 * ab dem letzten gemeinsamen Halt werden die weiteren Halte angehängt. Ohne gemeinsamen Halt bleibt die Liste, wie sie ist.
 */
export function extendPassList(own, more) {
  if (!own?.length || !more?.length || !sameStop(more[0], own[0])) return own; // muss am selben Bahnhof einsteigen
  // nur am letzten oder vorletzten eigenen Halt anknüpfen (sonst könnte ein anderer Zug mit gleicher Nummer passen)
  for (let k = own.length - 1; k >= Math.max(1, own.length - 2); k--) {
    const m = more.findIndex((x, i) => i > 0 && sameStop(x, own[k]));
    if (m >= 0) return m < more.length - 1 ? [...own.slice(0, k + 1), ...more.slice(m + 1)] : own;
  }
  return own;
}

/**
 * Gleicher Zug in einer Transitous-Abfahrtstafel: gleiche Gattung, gleiche Zugnummer, Abfahrt ± 2 min.
 * Die Gattung muss stimmen, sonst passt z. B. eine S11 zum EC 11. Hat die Gegenseite eine Zugnummer, zählt nur diese.
 */
export function sameTrain(j, cands) {
  const num = (x) => { const m = String(x || "").match(/\d+/); return m ? String(+m[0]) : ""; };
  const cat = String(j.category || "").toUpperCase();
  const want = new Set([num(j.trainNumber), num(j.number), num(j.name)].filter(Boolean)), t = Date.parse(j.stop?.departure);
  return cands.filter((c) => {
    if (Math.abs(Date.parse(c.stop.departure) - t) > 12e4) return false;
    if (cat && c.category && String(c.category).toUpperCase() !== cat) return false;
    const n = num(c.trainNumber) || num(c.number);
    return !!n && want.has(n);
  });
}

/**
 * Echte Ziele für eine Schweizer Abfahrtstafel: Die Schweizer Dienste nennen bei Zügen ins Ausland oft nur den Grenzbahnhof
 * (z. B. «Feldkirch» statt «Wien Hauptbahnhof»). rows = einzelne Transitous-Abfahrten am selben Bahnhof (ohne Zusammenfassen).
 * Ergebnis: Liste gleicher Länge mit neuem Ziel oder null (dann bleibt das Schweizer Ziel).
 */
export function realDestinations(board, rows) {
  return (board || []).map((j) => {
    const m = sameTrain(j, rows || []);
    if (/^S/i.test(j.category || "")) return null; // S-Bahnen: Schweizer Ziel stimmt (auch S6 nach Zell)
    const own = norm(j.to), seen = (j.passList || []).map((p) => norm(p.station?.name));
    const word = (n) => norm(String(n || "").split(/[\s,(/-]+/).find((w) => w.length >= 4) || "");
    const alt = m.map((c) => c.to).find((t) => t && !isGenericName(t) && norm(t) !== own && !norm(t).includes(own) && !own.includes(norm(t))
      && !seen.includes(norm(t)) && word(t) !== word(j.to)); // nicht ein Halt davor und nicht derselbe Ort anders geschrieben
    return alt || null;
  });
}

/**
 * Verspätung (Minuten) am eigenen Ausstieg aus einer Transitous-Fahrt (v5/trip). target = { n, c:[lat,lon] }.
 * null, wenn es keine Echtzeit gibt oder der Halt nicht gefunden wird.
 */
export function delayAt(data, target) {
  const L = data?.legs?.[0];
  if (!L || !target) return null;
  const all = [L.from, ...(L.intermediateStops || []), L.to].filter(Boolean);
  let s = target.c && all.reduce((b, x) => { const d = x.lat != null ? dist([x.lat, x.lon], target.c) : Infinity; return d < b.d ? { x, d } : b; }, { x: null, d: 1.5 }).x;
  if (!s && target.n) s = all.find((x) => norm(cleanName(x.name)) === norm(target.n));
  if (!s || !(L.realTime || s.realTime)) return null;
  const v = minutesLate(s.arrival || s.departure, s.scheduledArrival || s.scheduledDeparture);
  return Number.isFinite(v) ? Math.max(0, v) : null;
}

/** Name zum Vergleichen (ohne Akzente, «Hbf» usw.). */
export const normName = norm;

/**
 * Live-Angaben pro Halt aus einer Transitous-Fahrt: [{ d: Verspätung in Minuten oder null, pl: Gleis oder null }],
 * passend zu stops ([{ n, c }]). Nur Halte mit Echtzeit bekommen eine Verspätung.
 */
export function stopsLive(data, stops) {
  const L = data?.legs?.[0];
  if (!L) return null;
  const all = [L.from, ...(L.intermediateStops || []), L.to].filter(Boolean);
  return (stops || []).map((st) => {
    let s = st.c && all.reduce((b, x) => { const d = x.lat != null ? dist([x.lat, x.lon], st.c) : Infinity; return d < b.d ? { x, d } : b; }, { x: null, d: 1.5 }).x;
    if (!s && st.n) s = all.find((x) => norm(cleanName(x.name)) === norm(st.n));
    if (!s) return { d: null, pl: null };
    const rt = L.realTime || s.realTime;
    return { d: rt ? minutesLate(s.arrival || s.departure, s.scheduledArrival || s.scheduledDeparture) : null, pl: s.track || s.scheduledTrack || null };
  });
}
