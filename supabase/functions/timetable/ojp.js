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

function call(block) {
  const c = first(block, "CallAtStop") ?? block;
  const arr = first(c, "ServiceArrival"), dep = first(c, "ServiceDeparture");
  const tt = (b, t) => text(b, t) || null;
  const depPlan = tt(dep, "TimetabledTime"), arrPlan = tt(arr, "TimetabledTime");
  const depEst = tt(dep, "EstimatedTime"), arrEst = tt(arr, "EstimatedTime");
  return {
    name: text(c, "StopPointName"),
    arrival: arrPlan, departure: depPlan,
    delay: delayMin(arrPlan || depPlan, arrEst || depEst),
    platform: text(c, "EstimatedQuay") || text(c, "PlannedQuay") || null,
  };
}
const MODE = { rail: "train", tram: "tram", metro: "tram", bus: "bus", coach: "bus", water: "ship", ferry: "ship", telecabin: "cableway", cableway: "cableway", funicular: "cableway", lift: "cableway", trolleyBus: "bus" };
/** Antwort-XML -> Abfahrten wie opendata «stationboard» (mit passList). transport = train|tram|bus|ship|cableway filtert nach Art. */
export function parseBoard(xml, transport) {
  const x = strip(xml), out = [];
  for (const ev of blocks(x, "StopEvent")) {
    const svc = first(ev, "Service") ?? "";
    const mode = MODE[text(svc, "PtMode")] ?? "train";
    if (transport && mode !== transport && !(transport === "tram" && mode === "tram")) continue;
    const here = call(first(ev, "ThisCall") ?? "");
    if (!here.departure) continue;
    const onward = blocks(ev, "OnwardCall").map(call);
    const name = text(svc, "PublishedServiceName") || text(svc, "PublicCode");
    const m = /^([A-Za-zÄÖÜäöü]+)\s*(\d+.*)?$/.exec(name);
    const to = text(svc, "DestinationText") || onward[onward.length - 1]?.name || "";
    out.push({
      name, category: m ? m[1] : "", number: text(svc, "TrainNumber") || text(svc, "JourneyNumber") || (m?.[2] ?? ""),
      operator: text(svc, "OperatorRef"), to,
      stop: { departure: here.departure, platform: here.platform, delay: here.delay, prognosis: {} },
      passList: [{ station: { name: here.name }, arrival: null, departure: here.departure, delay: here.delay, platform: here.platform }, ...onward.map((o) => ({ station: { name: o.name }, arrival: o.arrival, departure: o.departure, delay: o.delay, platform: o.platform }))],
    });
  }
  return out;
}
