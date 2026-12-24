// Störungen im öV Schweiz (SIRI-SX, ungeplante Ereignisse) von opentransportdata.swiss.
// Öffentliche Datei ohne Schlüssel (darf direkt aus dem Browser geladen werden, CORS offen, gzip).
// Reine Funktionen: lesen (parseSx) und zuordnen (sxForTrip, sxAtStop, sxForJourney). Getestet in tests/unit/sx.test.mjs.
// Gleiche Datei auf dem Server: supabase/functions/disruptions/sx.js (muss gleich bleiben, prüft ein Test).
export const SX_URL = "https://tools.opentransportdata.swiss/data/siri-sx/siri_sx-unplanned-latest-prod.xml";

const strip = (xml) => String(xml).replace(/<(\/?)[A-Za-z0-9_-]+:/g, "<$1");
const unesc = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const blocks = (x, tag) => [...String(x || "").matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const first = (x, tag) => blocks(x, tag)[0];
const val = (x, tag) => { const b = first(x, tag); return b == null ? "" : unesc(b.replace(/<[^>]+>/g, "").trim()); };
const vals = (x, tag) => blocks(x, tag).map((b) => unesc(b.replace(/<[^>]+>/g, "").trim())).filter(Boolean);
/** Text in Deutsch (xml:lang="DE"/"de"), sonst der erste. */
function de(x, tag) {
  const all = [...String(x || "").matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))];
  const hit = all.find((m) => /lang="de"/i.test(m[1] || "")) || all[0];
  return hit ? unesc(hit[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()) : "";
}
const key = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
/** «ch:1:sloid:1120» (auch mit Kante «:0:3») → UIC «8501120». */
export const uicOf = (ref) => { const m = String(ref || "").match(/sloid:(\d+)/); return m ? "85" + m[1].padStart(5, "0") : ""; };

const CAUSE = {
  accident: "Unfall", technicalProblem: "Technische Störung", vehicleFailure: "Fahrzeugstörung", signalProblem: "Stellwerk- oder Signalstörung",
  signalFailure: "Signalstörung", constructionWork: "Bauarbeiten", poorWeather: "Wetter", specialEvent: "Veranstaltung", liftFailure: "Lift ausser Betrieb",
  serviceDisruption: "Betriebsstörung", personInjured: "Personenunfall", fire: "Brand", powerProblem: "Stromausfall", overheadWireFailure: "Fahrleitungsstörung",
  obstruction: "Hindernis", trackProblem: "Gleisstörung", staffAbsence: "Personalausfall", emergencyServicesCall: "Polizei- oder Rettungseinsatz", unknown: "",
};

/**
 * SIRI-SX-Antwort → Liste von Störungen:
 * { id, title, reason, consequence, advice, duration, text, cause, causeText, operator, lift, resolved, from, to, updated,
 *   lines: ["9"], stops: [{ ref: "8501120", n: "Lausanne" }], journeys: ["ch:1:sjyid:100001:1708-001"], link }
 * Nur aktuelle (Gültigkeit jetzt bis now+ahead, Standard 6 Stunden) und nicht abgeschlossene. now: ms.
 * Dazu planned (Baustelle, Fahrplanänderung) und periods: [[von, bis], …] (ms, bis kann null sein = offen).
 */
export function parseSx(xml, now = Date.now(), { ahead = 6 * 36e5 } = {}) {
  const out = [];
  for (const e of blocks(strip(xml), "PtSituationElement")) {
    const progress = val(e, "Progress");
    if (progress === "closed") continue;
    // Gültigkeit: oft mehrere Zeiträume (z. B. jede Nacht). Nur die, die jetzt bis now+ahead berühren (höchstens 20).
    const periods = blocks(e, "ValidityPeriod").map((vp) => [Date.parse(val(vp, "StartTime")) || null, Date.parse(val(vp, "EndTime")) || null])
      .filter(([f, t]) => !(f && f > now + ahead) && !(t && t < now)).sort((a, b) => (a[0] || 0) - (b[0] || 0)).slice(0, 20);
    if (!periods.length) continue;
    const [from, to] = periods[0];
    // Text: Grösse S für den Titel, L für die Details (Deutsch); sonst Summary/Description oben
    const tcs = blocks(e, "TextualContent"), size = (s) => tcs.find((t) => val(t, "TextualContentSize") === s);
    const S = size("S") || tcs[0] || "", L = size("L") || size("M") || S;
    const title = de(S, "SummaryText") || de(e, "Summary");
    if (!title) continue;
    // Betroffen: alle Affects-Blöcke (oben und je Veröffentlichung)
    const aff = blocks(e, "Affects").join("\n");
    const stops = new Map();
    for (const sp of [...blocks(aff, "AffectedStopPlace"), ...blocks(aff, "AffectedStopPoint")]) {
      const ref = uicOf(val(sp, "StopPlaceRef") || val(sp, "StopPointRef")), n = val(sp, "PlaceName") || val(sp, "StopPointName");
      const k = ref || key(n);
      if (k && !stops.has(k)) stops.set(k, { ref, n });
    }
    const cause = val(e, "AlertCause");
    out.push({
      id: val(e, "SituationNumber"), title,
      reason: de(L, "ReasonText"), consequence: de(L, "ConsequenceText"), advice: de(L, "RecommendationText"), duration: de(L, "DurationText"),
      text: de(e, "Description"),
      cause, causeText: CAUSE[cause] ?? "", operator: val(first(e, "Source"), "Name"), lift: cause === "liftFailure",
      resolved: progress === "closing" || /^aufgehoben/i.test(title),
      planned: /<Planned>true</.test(e), periods,
      from, to, updated: Date.parse(val(e, "VersionedAtTime")) || from,
      lines: [...new Set(vals(aff, "PublishedLineName"))], stops: [...stops.values()], journeys: [...new Set(vals(aff, "DatedVehicleJourneyRef"))],
      link: (val(first(L, "InfoLink"), "Uri") || "").replace(/^http:/, "https:"),
    });
  }
  return out.sort((a, b) => (a.resolved - b.resolved) || (a.lift - b.lift) || (b.updated || 0) - (a.updated || 0));
}

/**
 * Störungen, die zum Zeitpunkt t gelten (Standard jetzt). from/to zeigen dann den Zeitraum, der gilt.
 * Für geplante Störungen aus der kompakten Datei (gelten oft nur nachts oder an einzelnen Tagen).
 */
export function sxAt(list, t = Date.now()) {
  const out = [];
  for (const x of list || []) {
    const P = x.periods?.length ? x.periods : [[x.from, x.to]], p = P.find(([f, e]) => (!f || f <= t) && (!e || e >= t));
    if (p) out.push(p[0] === x.from && p[1] === x.to ? x : { ...x, from: p[0], to: p[1] });
  }
  return out;
}

/** Geplante Störungen, die zwischen a und b beginnen oder gelten (z. B. morgen). */
export const sxBetween = (list, a, b) => (list || []).filter((x) => (x.periods?.length ? x.periods : [[x.from, x.to]]).some(([f, e]) => (!f || f < b) && (!e || e > a)));

const sameStop = (s, q) => (s.ref && q.ref && String(q.ref).slice(-5) === s.ref.slice(-5)) || (!!s.n && !!q.n && key(s.n) === key(q.n));
const hits = (sx, stops) => stops.filter((q) => sx.stops.some((s) => sameStop(s, q)));

/** Störungen eines Zuges (genau dieser Zug, OJP-Fahrt «ch:1:sjyid:…»). */
export const sxForJourney = (list, j) => (j ? list.filter((x) => x.journeys.includes(j)) : []);

/** Störungen an einem Bahnhof ({ n, ref? }). Lift-Störungen nur mit { lift: true }. */
export const sxAtStop = (list, stop, { lift = false } = {}) => list.filter((x) => (lift || !x.lift) && !x.resolved && hits(x, [stop]).length);

/**
 * Störungen, die eine Fahrt betreffen: derselbe Zug; oder zwei Halte der Fahrt sind betroffen (Strecke);
 * oder Ein-/Ausstieg ist betroffen bei einer Störung mit höchstens zwei Halten (z. B. Haltestelle verschoben, Lift);
 * oder gleiche Linie beim gleichen Betreiber (Bus, Tram).
 * trip: { stops: [{ n, ref? }], from_station, to_station, details: { ojp: { j }, ojp2 (Zug ab dem Trennbahnhof) }, category, train, operator, line? }
 */
export function sxForTrip(list, trip, line = "") {
  const S = (trip?.stops || []).filter((s) => s?.n);
  const ends = [S[0] || { n: trip?.from_station }, S.at(-1) || { n: trip?.to_station }].filter((s) => s.n);
  const J = [trip?.details?.ojp?.j, trip?.details?.ojp2?.j].filter(Boolean), op = key(trip?.operator);
  return list.filter((x) => {
    if (x.resolved) return false;
    if (J.some((j) => x.journeys.includes(j))) return true;
    if (x.lift) return hits(x, ends).length > 0;
    if (S.length >= 2 && hits(x, S).length >= 2) return true;
    if (x.stops.length <= 2 && hits(x, ends).length) return true;
    return !!line && x.lines.includes(String(line)) && !!op && !!x.operator && (key(x.operator).includes(op) || op.includes(key(x.operator)));
  });
}

/** Bahnhöfe, die jemand oft fährt (Ein- oder Ausstieg, mindestens min Mal): Liste der Namen. */
export function frequentStops(trips, min = 2) {
  const n = new Map();
  for (const t of trips || []) for (const s of [t.from_station, t.to_station]) if (s) n.set(s, (n.get(s) || 0) + 1);
  return [...n].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).map(([s]) => s);
}
