// Fahrzeugnummer über den Umlauf: Der Dienst kennt vom Zug selbst nur die Halte (Ersatzweg «stop_based», ohne Nummern).
// Dann zählt, was am Startbahnhof direkt vorher ankam und am Endbahnhof direkt nachher weiterfuhr, beides auf derselben Linie.
// Nur wenn beide Züge aus genau denselben Fahrzeugen bestehen (Lok und Wagen), war es auch dieser. Sonst null, geraten wird nie.
import { requestXML } from "./ojp.js";
import { findFormations, unitsOnRide } from "../../../js/lib/types.js";

const MIN = 6e4, WEIT = 75; // so lange (Min.) darf ein Zug höchstens am Endbahnhof stehen
const eins = (x, tag) => new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(x || "")?.[1] ?? "";
const text = (x, tag) => eins(x, tag).replace(/<[^>]+>/g, "").trim();
const linie = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Anfrage für Ankünfte ("arrival") oder Abfahrten ("departure") */
export const tafelXML = (stop, ms, art) => requestXML(stop, new Date(ms).toISOString(), 100).replace("<StopEventType>departure<", `<StopEventType>${art}<`).replace("<IncludeOnwardCalls>true<", "<IncludeOnwardCalls>false<");
/** Antwort → [{ no, l: Linie, t }] nach Zeit */
export function tafel(xml, art) {
  const x = String(xml).replace(/<(\/?)[A-Za-z0-9_-]+:/g, "<$1");
  return [...x.matchAll(/<StopEvent>([\s\S]*?)<\/StopEvent>/g)].map(([, e]) => ({ no: text(e, "TrainNumber").replace(/^0+/, ""), l: linie(text(e, "PublishedServiceName") || text(e, "PublicCode")),
    t: Date.parse(text(eins(eins(e, "ThisCall"), art === "arrival" ? "ServiceArrival" : "ServiceDeparture"), "TimetabledTime")), weg: /<Cancelled>\s*(true|1)/i.test(e) })).filter((e) => e.no && e.t && !e.weg).sort((a, b) => a.t - b.t);
}
/** Start und Ende eines Zugs aus der Antwort «pro Halt» */
export function enden(raw) {
  const H = (raw?.formationsAtScheduledStops || []).map((x) => x.scheduledStop).filter(Boolean), a = H[0], z = H.at(-1);
  const r = a && z && a !== z ? { von: a.stopPoint?.uic, ab: Date.parse(a.stopTime?.departureTime), nach: z.stopPoint?.uic, an: Date.parse(z.stopTime?.arrivalTime) } : null;
  return r && r.von && r.nach && r.ab && r.an ? r : null;
}
/** Alle Fahrzeuge an einem Halt, als vergleichbarer Text; "" = unbekannt */
const bestand = (raw, uic) => (findFormations(raw) || []).flatMap((f) => f?.formationVehicles || []).filter((v) => (v.formationVehicleAtScheduledStops || []).some((s) => +s.stopPoint?.uic === +uic)).map((v) => v.vehicleIdentifier?.evn || "?").sort().join("|");

/**
 * raw: Antwort «pro Halt» des eigenen Zugs. q: { evu, date, train }, name: Linie wie «IC8».
 * ojp(xml) → XML oder null, ask(q) → { data }. → { nr, vor, nach } oder { warum }
 */
export async function umlauf(raw, q, name, { ojp, ask, now = Date.now() }) {
  const E = enden(raw), l = linie(name), no = String(q.train); if (!E || !l) return { warum: "Halte" };
  if (now < E.an + 3 * MIN) return { warum: "noch unterwegs" };
  const hole = async (stop, ab, art) => tafel((await ojp(tafelXML(stop, ab, art))) || "", art), nah = E.ab - WEIT * MIN;
  const [an1, ab1, an2, ab2] = await Promise.all([hole(E.von, nah, "arrival"), hole(E.von, nah, "departure"), hole(E.nach, E.an, "arrival"), hole(E.nach, E.an, "departure")]);
  // Die Tafel ist begrenzt: reicht sie nicht bis zur eigenen Abfahrt, fehlt vielleicht der richtige Zug
  if (!(an1.at(-1)?.t >= E.ab - 3 * MIN) || !ab1.some((e) => e.no === no)) return { warum: "Tafel Start" };
  const vor = an1.filter((e) => e.l === l && e.no !== no && e.t <= E.ab - 3 * MIN).at(-1), nach = ab2.find((e) => e.l === l && e.no !== no && e.t >= E.an + 3 * MIN);
  if (!vor || !nach || nach.t > E.an + WEIT * MIN) return { warum: "kein Zug davor oder danach" };
  if (nach.t > now) return { warum: "nächster Zug noch nicht gefahren" };
  // Dazwischen darf kein anderer Zug der Linie gewendet haben
  if (ab1.some((e) => e.l === l && e.no !== no && e.t > vor.t && e.t < E.ab) || an2.some((e) => e.l === l && e.no !== no && e.t < nach.t)) return { warum: "nicht eindeutig" };
  const [A, B] = await Promise.all([vor, nach].map((e) => ask({ ...q, train: e.no }))), a = bestand(A?.data, E.von), b = bestand(B?.data, E.nach), zuege = { vor: vor.no, nach: nach.no };
  if (!a || !b || a.includes("?") || a !== b) return { ...zuege, warum: a && b ? "andere Fahrzeuge" : "keine Fahrzeuge" };
  const halt = { id: E.von }; return { ...zuege, nr: unitsOnRide(A.data, halt, halt, q.evu)?.units || [] };
}
