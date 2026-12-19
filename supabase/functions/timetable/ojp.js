// OJP 2.0 (opentransportdata.swiss): Abfahrtstafel. Baut die Anfrage (XML) und wandelt die Antwort in das Format
// von transport.opendata.ch «stationboard» um, damit die App nichts Neues lernen muss.
// ACHTUNG: Der Aufbau der Antwort ist aus der Schnittstellen-Beschreibung abgeleitet und noch nicht gegen
// eine echte Antwort geprüft (dafür fehlt der Schlüssel). Findet der Parser nichts, meldet die Funktion einen Fehler,
// die App nimmt dann den nächsten Dienst.
const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

/** Anfrage-XML. stop = Bahnhofsnummer (UIC, z. B. 8507000), whenISO = Zeitpunkt (ISO), n = Anzahl Abfahrten. */
export function requestXML(stop, whenISO, n = 40, nowISO = new Date().toISOString()) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<OJP xmlns="http://www.vdv.de/ojp" xmlns:siri="http://www.siri.org.uk/siri" version="2.0">
<OJPRequest><siri:ServiceRequest>
<siri:RequestTimestamp>${nowISO}</siri:RequestTimestamp>
<siri:RequestorRef>komposition</siri:RequestorRef>
<OJPStopEventRequest>
<siri:RequestTimestamp>${nowISO}</siri:RequestTimestamp>
<Location><PlaceRef><siri:StopPointRef>${esc(stop)}</siri:StopPointRef><Name><Text>n/a</Text></Name></PlaceRef><DepArrTime>${esc(whenISO)}</DepArrTime></Location>
<Params><NumberOfResults>${n}</NumberOfResults><StopEventType>departure</StopEventType><IncludePreviousCalls>false</IncludePreviousCalls><IncludeOnwardCalls>true</IncludeOnwardCalls><UseRealtimeData>explanatory</UseRealtimeData></Params>
</OJPStopEventRequest>
</siri:ServiceRequest></OJPRequest>
</OJP>`;
}

const strip = (xml) => String(xml).replace(/<(\/?)[A-Za-z0-9_-]+:/g, "<$1"); // Namespace-Präfixe weg
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const blocks = (x, tag) => [...x.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const first = (x, tag) => blocks(x || "", tag)[0];
const text = (x, tag) => { const b = first(x, tag); if (b == null) return ""; const t = first(b, "Text"); return unesc((t ?? b).replace(/<[^>]+>/g, "").trim()); };
const delayMin = (planned, est) => { const a = Date.parse(planned), b = Date.parse(est); return Number.isFinite(a) && Number.isFinite(b) && b > a ? Math.round((b - a) / 6e4) : 0; };

/** Koordinaten aus «Places»: Schlüssel sind StopPointRef, ParentRef, StopPlaceRef und der Name. Wert: [lat, lon]. */
function placeIndex(x) {
  const idx = new Map();
  for (const pl of blocks(x, "Place")) {
    const g = first(pl, "GeoPosition"); if (!g) continue;
    const lat = parseFloat(text(g, "Latitude")), lon = parseFloat(text(g, "Longitude"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const sp = first(pl, "StopPoint") ?? "", sx = first(pl, "StopPlace") ?? "";
    for (const k of [text(sp, "StopPointRef"), text(sp, "ParentRef"), text(sx, "StopPlaceRef")]) if (k && !idx.has("r" + k)) idx.set("r" + k, [lat, lon]);
    const n = text(pl, "Name") || text(sp, "StopPointName") || text(sx, "StopPlaceName");
    if (n && !idx.has("n" + n)) idx.set("n" + n, [lat, lon]);
  }
  return idx;
}
function call(block) {
  const c = first(block, "CallAtStop") ?? block;
  const arr = first(c, "ServiceArrival"), dep = first(c, "ServiceDeparture");
  const tt = (b, t) => text(b, t) || null;
  const depPlan = tt(dep, "TimetabledTime"), arrPlan = tt(arr, "TimetabledTime");
  const depEst = tt(dep, "EstimatedTime"), arrEst = tt(arr, "EstimatedTime");
  return {
    name: text(c, "StopPointName"), ref: text(c, "StopPointRef"),
    arrival: arrPlan, departure: depPlan,
    delay: delayMin(arrPlan || depPlan, arrEst || depEst),
    platform: text(c, "EstimatedQuay") || text(c, "PlannedQuay") || null,
    platformPlan: text(c, "PlannedQuay") || null,
    gone: /^(true|1)$/i.test(text(c, "NotServicedStop")),
  };
}
// Betreiber: OJP liefert nur die Nummer der Geschäftsorganisation (OperatorRef, z. B. "ojp:11"). Bestätigte Nummern -> Kurzname.
// Unbekannte Nummern bleiben leer (statt «ojp:…» anzuzeigen) und werden von der Funktion protokolliert, damit wir sie ergänzen können.
// Transportunternehmen-Nummern (wie agency_id im Schweizer GTFS). Die Kürzel passen zu den EVU-Codes der Formationsdaten.
export const OPERATORS = {
  11: "SBB", 10785: "SBB", 33: "BLS", 82: "SOB", 65: "THURBO", 10492: "THURBO", 72: "RhB", 86: "ZB", 78: "SZU", 29: "MBC", 53: "TPF", 73: "TRN",
  35: "BOB", 88: "RBS", 22: "AB", 838: "VZO", 801: "PostAuto", 849: "VBZ", 827: "Bernmobil", 151: "tl", 820: "VBL", 885: "VBSG",
};
export const operatorName = (ref) => OPERATORS[String(ref || "").replace(/^\D+/, "")] ?? "";
// Kürzel wie bei opendata (js/lib/modes.js), damit das Verkehrsmittel stimmt, auch wenn der Name nur "733" heisst
const CAT = { tram: "T", metro: "M", bus: "B", coach: "B", trolleyBus: "B", water: "BAT", ferry: "BAT", telecabin: "GB", cableway: "GB", funicular: "GB", lift: "GB" };
const MODE = { rail: "train", tram: "tram", metro: "tram", bus: "bus", coach: "bus", water: "ship", ferry: "ship", telecabin: "cableway", cableway: "cableway", funicular: "cableway", lift: "cableway", trolleyBus: "bus" };
/** Antwort-XML -> Abfahrten wie opendata «stationboard» (mit passList). transport = train|tram|bus|ship|cableway filtert nach Art. */
export function parseBoard(xml, transport) {
  const x = strip(xml), out = [], idx = placeIndex(x);
  // Station mit Koordinate wie opendata: x = Breite, y = Länge
  const st = (o) => { const c = idx.get("r" + o.ref) ?? idx.get("n" + o.name) ?? (o.ref.includes(":") ? idx.get("r" + o.ref.split(":").slice(0, 3).join(":")) : null); return { name: o.name, coordinate: c ? { type: "WGS84", x: c[0], y: c[1] } : null }; };
  for (const ev of blocks(x, "StopEvent")) {
    const svc = first(ev, "Service") ?? "";
    const mode = MODE[text(svc, "PtMode")] ?? "train";
    if (transport && mode !== transport && !(transport === "tram" && mode === "tram")) continue;
    const here = call(first(ev, "ThisCall") ?? "");
    if (!here.departure) continue;
    const onward = blocks(ev, "OnwardCall").map(call);
    const name = text(svc, "PublishedServiceName") || text(svc, "PublicCode");
    const m = /^([A-Za-zÄÖÜäöü]+)?\s*(\d+\S*)?/.exec(name.trim());
    const ptm = text(svc, "PtMode"), letters = m?.[1] ?? "";
    const category = ptm === "rail" || !CAT[ptm] ? letters : CAT[ptm]; // Bus/Tram/Schiff/Bahn: Kürzel nach Verkehrsmittel
    const to = text(svc, "DestinationText") || onward[onward.length - 1]?.name || "";
    out.push({
      name, category, number: m?.[2] ?? (CAT[ptm] ? text(svc, "PublicCode") : ""), trainNumber: text(svc, "TrainNumber") || text(svc, "JourneyNumber"),
      operator: operatorName(text(svc, "OperatorRef")), operatorRef: text(svc, "OperatorRef"), to, ojp: { j: text(svc, "JourneyRef"), d: text(svc, "OperatingDayRef") },
      stop: { departure: here.departure, platform: here.platform, platformPlan: here.platformPlan, delay: here.delay, prognosis: {} },
      cancelled: /^(true|1)$/i.test(text(svc, "Cancelled")) || here.gone,
      passList: [{ station: st(here), arrival: null, departure: here.departure, delay: here.delay, platform: here.platform }, ...onward.map((o) => ({ station: st(o), arrival: o.arrival, departure: o.departure, delay: o.delay, platform: o.platform }))],
    });
  }
  return out;
}

/** Anfrage für den Streckenverlauf einer Fahrt (journey = JourneyRef, day = OperatingDayRef, z. B. 2026-12-18). */
export function tripInfoXML(journey, day, nowISO = new Date().toISOString()) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<OJP xmlns="http://www.vdv.de/ojp" xmlns:siri="http://www.siri.org.uk/siri" version="2.0">
<OJPRequest><siri:ServiceRequest>
<siri:RequestTimestamp>${nowISO}</siri:RequestTimestamp>
<siri:RequestorRef>komposition</siri:RequestorRef>
<OJPTripInfoRequest>
<siri:RequestTimestamp>${nowISO}</siri:RequestTimestamp>
<JourneyRef>${esc(journey)}</JourneyRef><OperatingDayRef>${esc(day)}</OperatingDayRef>
<Params><IncludeCalls>false</IncludeCalls><IncludeService>false</IncludeService><IncludeTrackProjection>true</IncludeTrackProjection><IncludePlacesContext>false</IncludePlacesContext><IncludeSituationsContext>false</IncludeSituationsContext></Params>
</OJPTripInfoRequest>
</siri:ServiceRequest></OJPRequest>
</OJP>`;
}
/** Antwort -> Linie [[lat, lon], ...] aus allen Positionen des Streckenverlaufs (leer, wenn keiner geliefert wird). */
export function parseTrack(xml) {
  const x = strip(xml), line = [];
  for (const t of blocks(x, "JourneyTrack").length ? blocks(x, "JourneyTrack") : blocks(x, "LegTrack")) {
    for (const pos of blocks(t, "Position")) {
      const lat = parseFloat(text(pos, "Latitude")), lon = parseFloat(text(pos, "Longitude"));
      const l = line[line.length - 1];
      if (Number.isFinite(lat) && Number.isFinite(lon) && !(l && l[0] === lat && l[1] === lon)) line.push([lat, lon]);
    }
  }
  return line;
}
const dm = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.68) * 111000; // grob in Metern
/**
 * Teil der Linie für alle Halte der Fahrt (stops = [[lat, lon], ...], mindestens 2, in Reihenfolge).
 * Fährt eine Linie mehrmals an einem Halt vorbei (Schleifen), wird die Kombination gewählt, die das kürzeste Stück ergibt.
 * null, wenn die Halte nicht der Reihe nach auf der Linie liegen.
 */
export function sliceTrackVia(line, stops) {
  if (!line || line.length < 2 || !stops || stops.length < 2) return null;
  const cand = stops.map((c) => {
    const d = line.map((p) => dm(p, c)), m = Math.min(...d), lim = Math.max(60, m * 2 + 20);
    return d.map((x, i) => (x <= lim ? i : -1)).filter((i) => i >= 0);
  });
  let best = null;
  for (const i0 of cand[0]) {
    let at = i0, ok = true;
    for (let k = 1; k < cand.length; k++) { const n = cand[k].find((i) => i > at); if (n === undefined) { ok = false; break; } at = n; }
    if (ok && (!best || at - i0 < best.b - best.a || (at - i0 === best.b - best.a && i0 > best.a))) best = { a: i0, b: at };
  }
  if (!best) return null;
  return [stops[0], ...line.slice(best.a + 1, best.b), stops[stops.length - 1]];
}
/**
 * Wenn nicht alle Halte auf der Linie liegen (Züge ins Ausland: der SBB-Verlauf endet an der Grenze):
 * das längste zusammenhängende Stück Halte, die nahe (1.5 km) an der Linie liegen, mindestens 2. Sonst null.
 */
export function sliceTrackPart(line, stops) {
  if (!line || line.length < 2 || !stops || stops.length < 2) return null;
  const near = stops.map((c) => line.some((p) => dm(p, c) <= 1500));
  let best = null;
  for (let i = 0; i < stops.length; i++) {
    if (!near[i]) continue;
    let j = i;
    while (j + 1 < stops.length && near[j + 1]) j++;
    if (j > i && (!best || j - i > best[1] - best[0])) best = [i, j];
    i = j;
  }
  return best ? sliceTrackVia(line, stops.slice(best[0], best[1] + 1)) : null;
}
/** Teil der Linie zwischen Ein- und Ausstieg (Kurzform von sliceTrackVia). */
export const sliceTrack = (line, from, to) => sliceTrackVia(line, [from, to]);

/** Anfrage für Live-Daten einer Fahrt: alle Halte mit Echtzeit, Gleis, Ausfällen und Störungsmeldungen. */
export function tripLiveXML(journey, day, nowISO = new Date().toISOString()) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<OJP xmlns="http://www.vdv.de/ojp" xmlns:siri="http://www.siri.org.uk/siri" version="2.0">
<OJPRequest><siri:ServiceRequest>
<siri:RequestTimestamp>${nowISO}</siri:RequestTimestamp>
<siri:RequestorRef>komposition</siri:RequestorRef>
<OJPTripInfoRequest>
<siri:RequestTimestamp>${nowISO}</siri:RequestTimestamp>
<JourneyRef>${esc(journey)}</JourneyRef><OperatingDayRef>${esc(day)}</OperatingDayRef>
<Params><UseRealtimeData>explanatory</UseRealtimeData><IncludeCalls>true</IncludeCalls><IncludeService>true</IncludeService><IncludeTrackProjection>false</IncludeTrackProjection><IncludePlacesContext>false</IncludePlacesContext><IncludeSituationsContext>true</IncludeSituationsContext></Params>
</OJPTripInfoRequest>
</siri:ServiceRequest></OJPRequest>
</OJP>`;
}
const yes = (x, tag) => /^(true|1)$/i.test(text(x, tag));
/**
 * Antwort -> { cancelled, deviation, calls: [{ name, ref, arr, arrEst, dep, depEst, quay, quayPlan, notServiced }], situations: [{ summary, detail }] }.
 * Zeiten als ISO, Schätzungen null, wenn es keine Echtzeit gibt. Ohne Halte: null.
 */
export function parseTripLive(xml) {
  const x = strip(xml);
  const res = first(x, "TripInfoResult") ?? x;
  const calls = [...res.matchAll(/<(PreviousCall|OnwardCall)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map((m) => {
    const c = m[2], arr = first(c, "ServiceArrival") ?? "", dep = first(c, "ServiceDeparture") ?? "";
    const quayPlan = text(c, "PlannedQuay") || null, quayEst = text(c, "EstimatedQuay") || null;
    return {
      name: text(c, "StopPointName"), ref: text(c, "StopPointRef"), order: +text(c, "Order") || 0,
      arr: text(arr, "TimetabledTime") || null, arrEst: text(arr, "EstimatedTime") || null,
      dep: text(dep, "TimetabledTime") || null, depEst: text(dep, "EstimatedTime") || null,
      quay: quayEst || quayPlan, quayPlan, notServiced: yes(c, "NotServicedStop") || yes(c, "Cancelled"),
    };
  });
  if (!calls.length) return null;
  if (calls.some((c) => c.order)) calls.sort((a, b) => a.order - b.order);
  const svc = first(res, "Service") ?? "";
  // Störungsmeldungen (SIRI-SX im Antwort-Kontext); doppelte Texte nur einmal
  const seen = new Set(), situations = [];
  for (const s of blocks(x, "PtSituation")) {
    const summary = text(s, "Summary"), detail = text(s, "Description") || text(s, "Detail") || text(s, "Advice");
    const k = summary + "|" + detail;
    if ((summary || detail) && !seen.has(k)) { seen.add(k); situations.push({ summary, detail }); }
  }
  return { cancelled: yes(svc, "Cancelled"), deviation: yes(svc, "Deviation"), calls, situations: situations.slice(0, 5) };
}
