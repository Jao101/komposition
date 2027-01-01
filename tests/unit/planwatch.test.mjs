import test from "node:test";
import assert from "node:assert/strict";
import { findLeg, legEvents, planStep, pickNext, legRow, fzOf, legCid, autoMsg, failMsg, rideOf } from "../../supabase/functions/live-push/planwatch.js";
import { legCid as appCid } from "../../js/lib/plans.js";
import { evuOf } from "../../js/lib/types.js";
import { stopsOf } from "../../js/lib/stops.js";
import { pathKm } from "../../js/lib/geo.js";
const eq = assert.deepEqual, MIN = 6e4, T = Date.parse("2026-12-26T10:00:00Z"), at = (m) => new Date(T + m * MIN).toISOString();
const A = { from: { n: "Rapperswil SG", id: "8503110" }, to: { n: "Zürich HB", id: "8503000" }, dep: at(60), arr: at(96), name: "019546", category: "S", number: "15", line: "15" };
const B = { from: { n: "Zürich HB", id: "8503000" }, to: { n: "Bern", id: "8507000" }, dep: at(108), arr: at(164), name: "000818", category: "IC", number: "8", line: "8" };
const call = (name, m, d = 0, o = {}) => ({ name, arr: at(m), arrEst: at(m + d), dep: at(m), depEst: at(m + d), quay: "4", quayPlan: "4", notServiced: false, ...o });
const live = (l, d = 0, dArr = d, oA = {}, o = {}) => ({ cancelled: false, calls: [call("Vorher", 0), call(l.from.n, (Date.parse(l.dep) - T) / MIN, d, oA), call(l.to.n, (Date.parse(l.arr) - T) / MIN, dArr)], ...o });
const Q = { quay: "9", quayPlan: "9" };
const step = (prev, now, L, o = {}) => planStep({ id: 7, legs: [A, B] }, prev, { now: T + now * MIN, done: [false, false], tripOf: () => null, find: async (l) => ({ j: l === A ? "a" : "b", d: "x" }), live: async (r) => L[r.j], um: async () => null, alts: async () => ["IC1 um 13:32"], next: async () => [], ...o });
const titles = (r) => r.msgs.map((m) => m.title);

test("findLeg: gleiche Minute, hält am Ausstieg, Nummer oder Linie stimmt; sonst lieber keiner", () => {
  const j = (o) => ({ ojp: { j: "1", d: "x" }, stop: { departure: A.dep }, trainNumber: "19546", number: "15", passList: [{ station: { name: "Rapperswil SG" } }, { station: { name: "Zürich HB" } }], ...o });
  const good = j({}); assert.equal(findLeg([j({ trainNumber: "1", number: "7" }), good], A), good); assert.equal(findLeg([j({ trainNumber: "9" })], A)?.number, "15", "über die Linie");
  assert.equal(findLeg([j({ trainNumber: "1", number: "7" })], A), null); assert.equal(findLeg([j({ passList: [{ station: { name: "Rapperswil SG" } }, { station: { name: "Meilen" } }] })], A), null, "fährt woanders hin");
  assert.equal(findLeg([j({ stop: { departure: at(61) } })], A), null); assert.equal(findLeg([j({ ojp: null })], A), null);
});
test("legEvents: Ausfall, Verspätung ab 3 Min., Gleis; jede Meldung nur einmal", () => {
  let r = legEvents(A, live(A, 2), null, T); eq(r.msgs, []);
  r = legEvents(A, live(A, 5), r.state, T); eq(titles(r), ["S15 fährt 5 Minuten später"]); assert.equal(r.msgs[0].body, "Neue Abfahrt in Rapperswil SG: 12:05");
  r = legEvents(A, live(A, 6), r.state, T); eq(r.msgs, []);
  r = legEvents(A, live(A, 0), r.state, T); eq(titles(r), ["S15 wieder pünktlich"]);
  r = legEvents(A, live(A, 0, 0, { quay: "2" }), r.state, T); eq(titles(r), ["Neu Gleis 2 statt 4"]); eq(legEvents(A, live(A, 0, 0, { quay: "2" }), r.state, T).msgs, []);
  r = legEvents(A, live(A, 0), r.state, T); eq(titles(r), ["Doch Gleis 4"]);
  r = legEvents(A, live(A, 0, 0, {}, { cancelled: true }), r.state, T); eq(titles(r), ["S15 fällt aus"]); eq(legEvents(A, live(A, 9, 9, { quay: "1" }, { cancelled: true }), r.state, T).msgs, []);
  eq(titles(legEvents(A, live(A), r.state, T)), ["S15 fährt doch"]); eq(titles(legEvents(A, live(A, 0, 0, { notServiced: true }), null, T)), ["Kein Halt in Rapperswil SG"]);
  eq(legEvents(A, live(A, 0, 0, {}, { cancelled: true }), null, T + 70 * MIN).msgs, [], "nach der Abfahrt nichts mehr"); assert.equal(legEvents(A, { calls: [] }, null, T), null);
});
test("planStep: ab 90 Min. vorher, früh nur alle 3 Min., Anschluss knapp und weg", async () => {
  eq((await step(null, -40, {})).asked, 0, "noch zu früh");
  let r = await step(null, 0, { a: live(A) }); assert.equal(r.asked, 2); eq(r.state.r, { 0: { j: "a", d: "x" } }); eq(r.msgs, []);
  assert.equal((await step(r.state, 1, { a: live(A) })).asked, 0); assert.equal((await step(r.state, 3, { a: live(A) })).asked, 1);
  r = await step(r.state, 45, { a: live(A), b: live(B, 0, 0, Q) }); eq(r.msgs, []); eq(r.state.c, { 0: { s: "ok" } });
  r = await step(r.state, 65, { a: live(A, 6, 9), b: live(B, 0, 0, Q) }); eq(titles(r), ["S15 fährt 6 Minuten später", "IC8 nach Bern wird knapp", "S15 fährt um 12:06 ab Gleis 4"]);
  r = await step(r.state, 80, { a: live(A, 6, 13), b: live(B, 0, 0, Q) }); eq(titles(r), ["IC8 nach Bern verpasst"]); assert.equal(r.msgs[0].body, "Nächster: IC1 um 13:32"); assert.equal(r.msgs[0].i, 1);
  eq((await step(r.state, 84, { a: live(A, 6, 13), b: live(B, 0, 0, Q) })).msgs, []);
});
test("planStep: eingecheckte Züge nicht mehr melden, ihre echte Ankunft zählt für den Anschluss", async () => {
  const o = { done: [true, false], tripOf: () => ({ ae: T + 107 * MIN, plB: "33", cancelled: false }) };
  const r = await step(null, 70, { b: live(B) }, o); assert.equal(r.asked, 4); eq(titles(r), ["IC8 nach Bern verpasst"]);
  eq((await step(null, 70, {}, { done: [true, true] })).asked, 0);
});
test("planStep: Zug nicht gefunden höchstens viermal suchen; ohne Antwort bleibt der alte Zustand", async () => {
  let s = null, n = 0; for (let m = 0; m < 50; m += 1) { const r = await step(s, m - 31, {}, { find: async () => (n++, null) }); s = r.state; }
  assert.ok(n <= 8, "je Zug höchstens vier: " + n);
  const a = await step(null, 0, { a: live(A, 5) }), b = await step(a.state, 5, {}); eq(b.state.l, a.state.l); eq(b.msgs, []);
});

const conn = (...R) => ({ sections: [{ walk: {} }, ...R.map(([name, category, number, d, a, delay = 0]) => ({ journey: { name, category, number }, departure: { departure: at(d).replace(".000Z", "+0000"), delay }, arrival: { arrival: at(a), delay } }))] });
test("pickNext: ohne den Zug selbst, nichts Verpasstes, früheste Ankunft; Verspätung zählt mit", () => {
  const C = [conn(["019546", "S", "15", 60, 96]), conn(["1", "S", "7", 58, 90]), conn(["2", "S", "5", 75, 120], ["3", "IC", "1", 125, 180]), conn(["4", "IR", "35", 80, 170, 3])];
  eq(pickNext(C, A, T + 60 * MIN), { line: "IR35", dep: T + 83 * MIN, arr: T + 173 * MIN, n: 0 }); assert.equal(pickNext(C, A, T + 90 * MIN), null); assert.equal(pickNext(null, A, T), null);
});
test("planStep: Ausfall und verpasster Anschluss nennen die nächste Verbindung bis ans Ziel, mit Knopf zum Ersetzen", async () => {
  let asked = []; const next = async (l, t) => { asked.push([l.from.n, (t - T) / MIN]); return [conn(["2", "S", "5", 75, 120], ["3", "IC", "1", 125, 180]), conn(["9", "IC", "1", 138, 194])]; };
  let r = await step(null, 30, { a: live(A, 0, 0, {}, { cancelled: true }) }, { next }); eq(titles(r), ["S15 fällt aus"]); eq(asked, [["Rapperswil SG", 60]]);
  assert.match(r.msgs[0].body, /\nNächste Verbindung: S5 um 12:15, am Ziel um 14:00 \(1 Umstieg\)$/); eq(r.msgs[0].acts[0], ["Andere Verbindung", `./#/reise/ersatz/7/0/${T / MIN + 60}`]); assert.equal(r.msgs[0].acts.length, 2);
  eq((await step(r.state, 34, { a: live(A, 0, 0, {}, { cancelled: true }) }, { next })).msgs, []); assert.equal(asked.length, 1, "nur einmal gefragt");
  asked = []; r = await step(null, 70, { b: live(B) }, { next, done: [true, false], tripOf: () => ({ ae: T + 107 * MIN, plB: "33" }) }); eq(asked, [["Zürich HB", 109]]);
  assert.equal(r.msgs[0].body, "Nächster: IC1 um 13:18, am Ziel um 14:14"); eq(r.msgs[0].acts[0], ["Andere Verbindung", `./#/reise/ersatz/7/1/${T / MIN + 109}`]);
});
test("planStep: 7 Min. vor der Abfahrt einmal an das Einchecken erinnern; zweiter Zug nur, wenn der erste eingecheckt ist", async () => {
  const ck = (r) => r.msgs.filter((m) => m.kind === "ckin"); let r = await step(null, 50, { a: live(A) }); eq(ck(r), []);
  r = await step(r.state, 53, { a: live(A) }); eq(ck(r).map((m) => [m.title, m.body, m.acts]), [["S15 fährt um 12:00 ab Gleis 4", "Rapperswil SG → Zürich HB\nJetzt einchecken?", [["Einchecken", "./#/reise/einchecken/7/0"]]]]);
  eq(ck(await step(r.state, 54, { a: live(A) })), []); eq(ck(await step(null, 53, { a: live(A, 10) })), [], "fährt später"); eq(ck(await step(null, 53, { a: live(A, 0, 0, {}, { cancelled: true }) })), [], "fällt aus");
  assert.equal(ck(await step(null, 55, {}, { find: async () => null }))[0].title, "S15 fährt um 12:00", "auch ohne Echtzeit"); eq(ck(await step(null, 61, {})), [], "schon weg");
  eq(ck(await step(null, 102, { b: live(B) })), []); assert.equal(ck(await step(null, 102, { b: live(B) }, { done: [true, false] }))[0].i, 1); eq(ck(await step(null, 53, {}, { done: [true, false] })), []);
});

// ---- Von selbst einchecken (plan.auto) ----
const auto = (prev, now, L, o = {}) => planStep({ id: 7, auto: true, legs: [A, B] }, prev, { now: T + now * MIN, done: [false, false], tripOf: () => null, find: async (l) => ({ j: l === A ? "a" : "b", d: "x", row: { train: l.line } }), live: async (r) => L[r.j], um: async () => null, alts: async () => [], next: async () => [], ...o });
const ins = (r) => r.ckin.map((c) => c.i);
test("auto: erst in der letzten Minute vor der echten Abfahrt, genau einmal, ohne Erinnerung", async () => {
  let r = await auto(null, 50, { a: live(A) }); eq(ins(r), []); r = await auto(r.state, 54, { a: live(A, 2) }); eq([ins(r), titles(r)], [[], []]);
  r = await auto(r.state, 59, { a: live(A, 2) }); eq(ins(r), [], "zwei Minuten später"); r = await auto(r.state, 61, { a: live(A, 2, 4) }); eq(ins(r), [0]); eq(r.ckin[0].row, { train: "15", delay_min: 4 });
  eq(ins(await auto(r.state, 62, { a: live(A, 2) })), []); eq((await step(null, 59, { a: live(A) })).ckin, [], "ohne Schalter nie");
});
test("auto: nicht bei Ausfall, verpasstem Anschluss, fehlendem ersten Zug oder anderer Fahrt", async () => {
  eq(ins(await auto(null, 59, { a: live(A, 0, 0, {}, { cancelled: true }) })), []);
  eq(ins(await auto(null, 107, { b: live(B) }, { done: [true, false], tripOf: () => ({ ae: T + 108 * MIN, plB: "33" }) })), [], "Anschluss weg");
  eq(ins(await auto(null, 107, { b: live(B) })), [], "erster Zug nicht eingecheckt"); eq(ins(await auto(null, 107, { b: live(B) }, { done: [true, false], has: () => false })), [], "erste Fahrt gelöscht");
  eq(ins(await auto(null, 107, { b: live(B) }, { done: [true, false], has: () => true })), [1]);
  const r = await auto(null, 59, { a: live(A) }, { busy: () => true }); eq(ins(r), []); assert.match(r.msgs[0].body, /anderen Fahrt/); eq((await auto(r.state, 60, { a: live(A) }, { busy: () => true })).msgs, []);
});
test("auto: Zug nicht gefunden → Erinnerung wie bisher; ohne frischen Stand nicht einchecken, sondern melden", async () => {
  let r = await auto(null, 54, {}, { find: async () => null }); eq(titles(r), ["S15 fährt um 12:00"]); eq((await auto(r.state, 62, {}, { find: async () => null })).msgs, []);
  r = await auto(null, 59, {}); eq([ins(r), r.msgs], [[], []]); r = await auto(r.state, 60, {}); eq(r.msgs, []); r = await auto(r.state, 62, {}); eq(titles(r), ["S15 nicht von selbst eingecheckt"]); eq((await auto(r.state, 63, {})).msgs, []);
});
test("auto: später eingeschaltet, die Angaben zum Zug werden nachgeholt", async () => {
  const s = (await step(null, 30, { a: live(A) })).state; eq(s.r[0], { j: "a", d: "x" }); const r = await auto(s, 59, { a: live(A) }); eq(ins(r), [0]);
});
test("legRow: gleiche Fahrt, wie der Check-in der App sie speichert", () => {
  const st = (name, x, y) => ({ name, coordinate: x ? { x, y } : null }), l = { ...A, from: { ...A.from, c: [47.2249, 8.8167] } };
  const j = { name: "S 15", category: "S", number: "15", trainNumber: "19546", operator: "SBB", ojp: { j: "ch:1:x", d: "2026-12-26" }, stop: { departure: A.dep }, passList: [{ station: st("Rapperswil SG", 47.2249, 8.8167), departure: A.dep }, { station: st("Uster", 47.35, 8.72), arrival: at(80), departure: at(81) }, { station: st("Zürich HB", 47.378, 8.54), arrival: A.arr, departure: at(98) }, { station: st("Niederweningen", 47.5, 8.37), arrival: at(130) }] };
  const r = legRow(l, j), app = stopsOf(j, { name: "Rapperswil SG" }).slice(0, 3).map((p, i, P) => ({ n: p.n, c: p.c, t: p.t, ...(p.ab && i < P.length - 1 ? { ab: p.ab } : {}) }));
  eq(r.stops, app); assert.equal(r.km, pathKm(app)); eq([r.from_station, r.to_station, r.dep, r.arr, r.train, r.category, r.operator, r.traveled_on], ["Rapperswil SG", "Zürich HB", A.dep, A.arr, "15", "S", "SBB", "2026-12-26"]); eq(r.details, { ojp: { j: "ch:1:x", d: "2026-12-26" }, auto: 1 });
  eq(legRow(l, { ...j, passList: j.passList.slice(0, 2) }), null); assert.equal(legRow(l, { ...j, name: "19546" }).details.line, "15", "Linie, wenn nur die Zugnummer da ist");
  // Form wie tripsForApp in js/livenotiz.js
  eq(rideOf(9, { ...r, delay_min: 2 }, "k"), { id: 9, l: "S15", c: "s", a: "Rapperswil SG", b: "Zürich HB", dep: Date.parse(A.dep), arr: Date.parse(A.arr), d: 2, k: "k", s: [["Rapperswil SG", A.dep], ["Uster", at(80)], ["Zürich HB", A.arr]].map(([n, t]) => ({ n, t: Date.parse(t) })) });
});
test("Kennung in App und Server gleich, gültig und für jeden Zug anders; Mitteilungen führen zurück", () => {
  assert.equal(legCid(17, 1), appCid(17, 1)); assert.match(legCid(17, 11), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/); assert.equal(new Set([legCid(1, 0), legCid(1, 1), legCid(16, 0), legCid(2, 0)]).size, 4);
  const m = autoMsg({ id: 7, legs: [A, B] }, 1, 55, T + 170 * MIN); assert.equal(m.title, "Eingecheckt: IC8 nach Bern"); assert.match(m.body, /Ankunft um 13:50/); eq([m.url, m.acts], ["./#/live/55", [["Zug verpasst", "./#/reise/verpasst/7/1"], ["Rückgängig", "./#/reise/zurueck/7/1"]]]);
  eq(failMsg({ id: 7, legs: [A] }, 0, "x").acts, [["Einchecken", "./#/reise/einchecken/7/0"]]);
});
test("Angaben für die Wagenreihung: Zugnummer aus der Fahrplan-Kennung, Betreiber-Code wie in der App; unklar = keine", () => {
  const j = (nr, category = "IC") => ({ category, ojp: { j: nr, d: "2026-12-31" } }), J = j("ch:1:sjyid:100001:824-001");
  eq(fzOf(J, "SBB"), { evu: "SBBP", no: "824", date: "2026-12-31" }); eq(fzOf(j("ch:1:sjyid:100053:01033", "R"), "RhB"), { evu: "RhB", no: "1033", date: "2026-12-31" });
  for (const o of ["SBB", "BLS", "THURBO", "RhB", "zb", "Zentralbahn", "TPF", "SZU", "MBC", "transN", "TRN", "OeBB", "MGB", "PostAuto", "VZO", "RegionAlps", ""]) assert.equal(fzOf(J, o)?.evu || "", evuOf(o), o);
  eq([fzOf(J, "SOB"), fzOf(j("ch:1:sjyid:100015:12-001", "B"), "BLS"), fzOf(j("ch:1:x"), "SBB"), fzOf({ category: "IC" }, "SBB")], [null, null, null, null]);
  const st = (name) => ({ name, coordinate: null }), row = legRow(A, { name: "S 15", category: "S", number: "15", operator: "SBB", ojp: { j: "ch:1:sjyid:100001:19546-001", d: "2026-12-26" }, stop: { departure: A.dep }, passList: [{ station: st(A.from.n), departure: A.dep }, { station: st(A.to.n), arrival: A.arr }] });
  eq(row.details.fz, { evu: "SBBP", no: "19546", date: "2026-12-26" });
});
