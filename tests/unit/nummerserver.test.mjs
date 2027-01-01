// Fehlende Fahrzeugnummern vom Server (supabase/functions/live-push/nummern.js), mit erfundener Datenbank und erfundener Formation
import { test } from "node:test";
import assert from "node:assert/strict";
import { faellig, nummernPush } from "../../supabase/functions/live-push/nummern.js";
import { coachLayout } from "../../js/lib/coaches.js";
import { formationAsk } from "../../supabase/functions/formation/fragen.js";
const eq = assert.deepEqual, NOW = Date.parse("2026-12-30T12:00:00Z"), iso = (m) => new Date(NOW + m * 6e4).toISOString();
const fahrt = (o) => ({ id: 5, from_station: "Zürich HB", to_station: "Winterthur", dep: iso(-3), arr: iso(20), created_at: iso(-10), category: "S", operator: "SBB", vehicle_numbers: [], vehicle_type: "", updated_at: "a", details: { ojp: { j: "ch:1:sjyid:100001:20474-002", d: "2026-12-30" } }, ...o });
const wagen = (evn, von, bis) => ({ vehicleIdentifier: { evn }, formationVehicleAtScheduledStops: [von, bis].map((name) => ({ stopPoint: { name } })) });
const FORM = { formations: [{ formationVehicles: [wagen("948505110540", "Zürich HB", "Winterthur")] }] };
function datenbank(trips, vorUpdate = () => {}) {
  const sent = new Set();
  return { sent, trips, from: (n) => {
    if (n === "push_sent") return { insert: async ({ key }) => (sent.has(key) ? { error: 1 } : (sent.add(key), { error: null })) };
    const F = []; let upd; const run = () => { if (upd) vorUpdate(trips); const R = trips.filter((t) => F.every((f) => f(t))); if (upd) R.forEach((r) => Object.assign(r, upd)); return structuredClone(R); };
    const q = { select: () => q, limit: () => q, not: () => q, gte: () => q, lte: () => q, update: (u) => ((upd = u), q), eq: (k, v) => (F.push((r) => (k === "vehicle_numbers" ? !r[k].length : r[k] === v)), q), maybeSingle: async () => ({ data: run()[0] || null }), then: (ok) => Promise.resolve({ data: run() }).then(ok) };
    return q;
  } };
}
test("Nummern vom Server: wann gefragt wird", () => {
  eq(faellig(fahrt(), NOW), { no: "20474", date: "2026-12-30", evus: ["SBBP"], k: 1 });
  assert.equal(faellig(fahrt({ dep: iso(-1) }), NOW), null, "erst 2 Min. nach der Abfahrt");
  assert.equal(faellig(fahrt({ dep: iso(-240), arr: iso(-200), created_at: iso(-15) }), NOW).k, 2, "später eingecheckt: ab dem Check-in gezählt");
  for (const o of [{ vehicle_numbers: ["511 001"] }, { category: "B" }, { operator: "RegionAlps" }, { details: { ...fahrt().details, nr0: 1 } }, { details: { ojp: { ...fahrt().details.ojp, d: "2026-12-29" } } }, { details: {} }]) assert.equal(faellig(fahrt(o), NOW), null, JSON.stringify(o));
});
test("Nummern vom Server: um 23.58 Uhr ein letzter Versuch, danach keiner mehr", () => {
  const um = (x) => Date.parse(x), t = fahrt({ dep: "2026-12-30T22:39:00Z", arr: "2026-12-30T23:20:00Z", created_at: "2026-12-30T22:30:00Z" });
  eq(["22:41", "22:57", "22:58", "22:59"].map((h) => faellig(t, um(`2026-12-30T${h}:00Z`)).k), [1, 2, 9, 9]); assert.equal(faellig(t, um("2026-12-30T23:01:00Z")), null);
  assert.equal(faellig(fahrt({ dep: "2026-12-30T22:58:00Z", created_at: "2026-12-30T22:30:00Z" }), um("2026-12-30T22:59:00Z")).k, 9, "gerade erst abgefahren"); assert.equal(faellig(fahrt({ dep: "2026-12-30T22:59:30Z", created_at: "2026-12-30T22:30:00Z" }), um("2026-12-30T22:59:00Z")), null);
});
test("Nummern vom Server: eintragen, pro Versuch nur einmal fragen", async () => {
  const db = datenbank([fahrt()]); let n = 0; const ask = async (q) => { n++; eq(q, { evu: "SBBP", date: "2026-12-30", train: "20474" }); return { data: FORM }; };
  eq(await nummernPush(db, { now: NOW, ask }), [{ fahrt: 5, nr: ["511 054"] }]); const t = db.trips[0]; eq([t.vehicle_numbers, t.details.fz, t.details.ojp.d], [["511 054"], { evu: "SBBP", no: "20474", date: "2026-12-30" }, "2026-12-30"]); assert.equal(t.vehicle_type, "KISS");
  const leer = datenbank([fahrt()]); n = 0; const nichts = async () => (n++, { error: "upstream" }); await nummernPush(leer, { now: NOW, ask: nichts }); await nummernPush(leer, { now: NOW + 6e4, ask: nichts }); eq([n, leer.trips[0].vehicle_numbers], [1, []]);
});
test("Nummern vom Server: von Hand Eingetragenes und neuere Angaben bleiben", async () => {
  const hand = datenbank([fahrt()]); await nummernPush(hand, { now: NOW, ask: async () => { hand.trips[0].vehicle_numbers = ["511 001"]; return { data: FORM }; } }); eq(hand.trips[0].vehicle_numbers, ["511 001"]);
  const neuer = datenbank([fahrt()], (T) => { T[0].updated_at = "b"; }); eq(await nummernPush(neuer, { now: NOW, ask: async () => ({ data: FORM }) }), [{ fahrt: 5, nr: [] }]); eq([neuer.trips[0].vehicle_numbers, neuer.trips[0].details.fz], [[], undefined]);
});
test("Formation: Ersatzweg nur, wenn Planung und Echtzeit nicht zusammenpassen, Schlüssel nur in der Anfrage", async () => {
  const urls = [], f = (R) => async (u, o) => { urls.push(/formations_(\w+)\?/.exec(u)[1]); assert.equal(o.headers.Authorization, "Bearer k"); const [s, b] = R.shift(); return new Response(JSON.stringify(b), { status: s }); }, q = { evu: "SBBP", date: "2026-12-30", train: "829" };
  eq((await formationAsk(q, "k", f([[400, { error: "different numbers of vehicles" }], [400, {}], [200, FORM]]))).data, { ...FORM, ersatz: "vehicle_based" }); eq(urls.splice(0), ["full", "stop_based", "vehicle_based"]);
  const e = await formationAsk(q, "k", f([[404, { error: "nichts" }]])); eq([e.error, e.status, urls], ["upstream", 404, ["full"]]);
});
test("Formation: anderer Start oder lückenhafte Angaben (SN 5 in der Silvesternacht): Wagenreihung vom Ersatzweg", async () => {
  const halt = (name, text) => ({ scheduledStop: { stopPoint: { name }, track: "43" }, formationShort: { formationShortString: text } }), q = { evu: "SBBP", date: "2027-01-01", train: "14753" };
  const STOP = { formationsAtScheduledStops: [halt("Zug", null), halt("Zürich HB", "@A,F,[(2#NF,12#NF@B,2#BHP;NF,2#VH;KW;NF@C,12#NF,2)#NF@D,(2,12@E,2#VH,2#BHP@F,12,2)]"), halt("Rapperswil SG", "@C,[(2#NF,12#NF,2#BHP;NF,2#VH;KW;NF,12#NF,2)#NF@B,-(2,-12,-2,-2@A,-12,-2)],F")] };
  for (const error of ["Was not able to find CUS Formation with appropriate From/To to match against FOS", "getFormationsV2.toCode: must not be null"]) {
    const R = [[400, { error }], [200, STOP]], r = await formationAsk(q, "k", async () => { const [s, b] = R.shift(); return new Response(JSON.stringify(b), { status: s }); });
    eq(r.data, { ...STOP, ersatz: "stop_based" });
    const L = coachLayout(r.data, { n: "Zürich HB" }); eq([L.length, L[0].sector, L[11].sector, L.some((c) => c.closed)], [12, "A", "F", false]); // ohne Angaben am Starthalt
    eq(coachLayout(r.data, { n: "Rapperswil SG" }).filter((c) => c.closed).length, 6);
  }
});
