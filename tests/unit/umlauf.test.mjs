// Fahrzeugnummer über den Zug davor und danach (supabase/functions/live-push/umlauf.js), mit erfundenen Zügen
import { test } from "node:test";
import assert from "node:assert/strict";
import { umlauf, tafel, tafelXML } from "../../supabase/functions/live-push/umlauf.js";
import { nummernPush } from "../../supabase/functions/live-push/nummern.js";
const eq = assert.deepEqual, iso = (hm) => `2026-12-30T${hm}:00Z`, ms = (hm) => Date.parse(iso(hm)), A = 8500001, B = 8500002;
const halt = (uic, an, ab) => ({ scheduledStop: { stopPoint: { uic, name: uic === A ? "Adorf" : "Bestadt" }, stopTime: { arrivalTime: an && iso(an), departureTime: ab && iso(ab) } } });
const EIGEN = { ersatz: "stop_based", formationsAtScheduledStops: [halt(A, null, "12:00"), halt(B, "13:00", null)] };
const zug = (...evn) => ({ formations: [{ formationVehicles: evn.map((e) => ({ vehicleIdentifier: { evn: e }, formationVehicleAtScheduledStops: [A, B].map((uic) => ({ stopPoint: { uic } })) })) }] });
const LOK = "918544600458", W1 = "508526940632", W2 = "508526941333";
const ev = ([no, l, hm], art) => `<StopEvent><ThisCall><CallAtStop><${art === "arrival" ? "ServiceArrival" : "ServiceDeparture"}><TimetabledTime>${iso(hm)}</TimetabledTime></${art === "arrival" ? "ServiceArrival" : "ServiceDeparture"}></CallAtStop></ThisCall><Service><PublishedServiceName><Text xml:lang="de">${l}</Text></PublishedServiceName><TrainNumber>${no}</TrainNumber></Service></StopEvent>`;
const TAFEL = { [`${A}arrival`]: [["817", "IC8", "11:30"], ["77", "S7", "11:58"]], [`${A}departure`]: [["824", "IC8", "12:00"]], [`${B}arrival`]: [["824", "IC8", "13:00"]], [`${B}departure`]: [["78", "S7", "13:05"], ["833", "IC8", "13:30"]] };
const welt = (T = {}, Z = {}) => {
  const tafeln = { ...TAFEL, ...T }, zuege = { 817: zug(LOK, W1, W2), 833: zug(W2, W1, LOK), ...Z };
  return { ojp: async (x) => { const art = /<StopEventType>(\w+)</.exec(x)[1]; return `<OJP>${tafeln[/StopPointRef>(\d+)</.exec(x)[1] + art].map((e) => ev(e, art)).join("")}</OJP>`; }, ask: async (q) => ({ data: zuege[q.train] }) };
};
const Q = { evu: "SBBP", date: "2026-12-30", train: "824" }, los = (w = welt(), now = ms("14:00")) => umlauf(EIGEN, Q, "IC8", { ...w, now });

test("Umlauf: gleiche Fahrzeuge davor und danach ergeben die Nummer", async () => eq(await los(), { vor: "817", nach: "833", nr: ["460 045"] }));
test("Umlauf: im Zweifel nichts", async () => {
  const warum = async (...a) => { const r = await los(...a); assert.equal(r.nr, undefined); return r.warum; };
  eq(await warum(welt({}, { 833: zug("918544600466", W1, W2) })), "andere Fahrzeuge"); eq(await warum(welt({}, { 833: zug(LOK, W1) })), "andere Fahrzeuge", "auch ein Wagen mehr oder weniger zählt");
  eq(await warum(welt({}, { 817: null })), "keine Fahrzeuge");
  eq(await warum(welt(), ms("13:01")), "noch unterwegs"); eq(await warum(welt(), ms("13:20")), "nächster Zug noch nicht gefahren");
  eq(await warum(welt({ [`${A}departure`]: [["822", "IC8", "11:45"], ["824", "IC8", "12:00"]] })), "nicht eindeutig"); eq(await warum(welt({ [`${B}arrival`]: [["824", "IC8", "13:00"], ["826", "IC8", "13:20"]] })), "nicht eindeutig");
  eq(await warum(welt({ [`${A}arrival`]: [["77", "S7", "11:58"]] })), "kein Zug davor oder danach"); eq(await warum(welt({ [`${A}arrival`]: [["817", "IC8", "11:30"]] })), "Tafel Start", "Tafel hört zu früh auf");
  eq(await warum({ ...welt(), ojp: async () => null }), "Tafel Start"); eq((await umlauf({}, Q, "IC8", welt())).warum, "Halte");
});
test("Umlauf: Anfrage für Ankünfte, Ausfälle zählen nicht", () => {
  assert.match(tafelXML(A, ms("12:00"), "arrival"), /<StopEventType>arrival</); eq(tafel(ev(["817", "IC8", "11:30"], "arrival").replace("<Service>", "<Service><Cancelled>true</Cancelled>"), "arrival"), []);
});
test("Umlauf: Server trägt ab dem dritten Versuch ein, vorher nicht", async () => {
  const mk = () => ({ id: 5, from_station: "Adorf", to_station: "Bestadt", dep: iso("12:00"), arr: iso("13:00"), created_at: iso("11:50"), train: "8", category: "IC", operator: "SBB", vehicle_numbers: [], vehicle_type: "", updated_at: "a", details: { ojp: { j: "ch:1:sjyid:100001:824-001", d: "2026-12-30" } } });
  const lauf = async (hm) => {
    const t = mk(), w = welt(), q = { select: () => q, not: () => q, gte: () => q, lte: () => q, eq: () => q, limit: async () => ({ data: [structuredClone(t)] }), maybeSingle: async () => ({ data: t }), update: (u) => (Object.assign(t, u), { eq: () => ({ eq: () => ({ select: async () => ({ data: [t] }) }) }) }) };
    await nummernPush({ from: (n) => (n === "push_sent" ? { insert: async () => ({}) } : q) }, { now: ms(hm), ojp: w.ojp, ask: async (x) => (x.train === "824" ? { data: EIGEN } : w.ask(x)) }); return [t.vehicle_numbers, t.vehicle_type];
  };
  eq(await lauf("12:13"), [[], ""]); eq(await lauf("14:01"), [["460 045"], "Re 460"]);
});

// ---- Angabe der Bahn: jeder Wagen nennt seinen vorherigen und nächsten Zug ----
const KURZ = { ...EIGEN, formationsAtScheduledStops: EIGEN.formationsAtScheduledStops.map((h) => ({ ...h, formationShort: { formationShortString: "@A,[(LK,2,12)],F" } })) };
const mit = (z, feld, no, date = Q.date, ab = 0) => { z.formations[0].formationVehicles.slice(ab).forEach((v) => (v.vehicleProperties = { vehicleRelation: { [feld]: { journeyMetaInformation: { operationDate: date }, trainMetaInformation: { trainNumber: no } } } })); return z; };
const spur = (Z, hm = "12:03", T = {}) => umlauf(KURZ, Q, "IC8", { ...welt(T, { 817: null, 833: null, ...Z }), now: ms(hm), fest: false });
test("Umlauf: Der Zug davor nennt unseren als nächsten, schon kurz nach der Abfahrt", async () => {
  eq(await spur({ 817: mit(zug(LOK, W1, W2), "nextVehicleJourney", 824) }), { laut: "817", nr: ["460 045"] });
  eq(await spur({ 77: mit(zug(LOK, W1, W2), "nextVehicleJourney", 824) }), { laut: "77", nr: ["460 045"] }, "auch von einer anderen Linie");
});
test("Umlauf: Der Zug danach nennt unseren als vorherigen, aber erst nach seiner Abfahrt", async () => {
  const Z = () => ({ 833: mit(zug(LOK, W1, W2), "previousVehicleJourney", 824) });
  assert.equal((await spur(Z(), "13:20")).nr, undefined); eq(await spur(Z(), "13:31"), { laut: "833", nr: ["460 045"] });
});
test("Umlauf: Angabe der Bahn nur, wenn sie ganz passt", async () => {
  for (const z of [mit(zug(LOK, W1, W2), "nextVehicleJourney", 826), mit(zug(LOK, W1, W2), "nextVehicleJourney", 824, "2026-12-31"), mit(zug(LOK, W1, W2), "nextVehicleJourney", 824, Q.date, 1), mit(zug(LOK, W1), "nextVehicleJourney", 824)]) eq(await spur({ 817: z }), { warum: "keine Angabe der Bahn" });
  eq((await spur({ 817: mit(zug(LOK, W1, W2), "nextVehicleJourney", 824), 833: mit(zug("918544600466", W1, W2), "previousVehicleJourney", 824) }, "13:31")).nr, undefined, "davor und danach widersprechen sich");
});
