import test from "node:test";
import assert from "node:assert/strict";
import { findLeg, legEvents, planStep } from "../../supabase/functions/live-push/planwatch.js";
const eq = assert.deepEqual, MIN = 6e4, T = Date.parse("2026-12-26T10:00:00Z"), at = (m) => new Date(T + m * MIN).toISOString();
const A = { from: { n: "Rapperswil SG", id: "8503110" }, to: { n: "Zürich HB", id: "8503000" }, dep: at(60), arr: at(96), name: "019546", category: "S", number: "15", line: "15" };
const B = { from: { n: "Zürich HB", id: "8503000" }, to: { n: "Bern", id: "8507000" }, dep: at(108), arr: at(164), name: "000818", category: "IC", number: "8", line: "8" };
const call = (name, m, d = 0, o = {}) => ({ name, arr: at(m), arrEst: at(m + d), dep: at(m), depEst: at(m + d), quay: "4", quayPlan: "4", notServiced: false, ...o });
const live = (l, d = 0, dArr = d, oA = {}, o = {}) => ({ cancelled: false, calls: [call("Vorher", 0), call(l.from.n, (Date.parse(l.dep) - T) / MIN, d, oA), call(l.to.n, (Date.parse(l.arr) - T) / MIN, dArr)], ...o });
const Q = { quay: "9", quayPlan: "9" };
const step = (prev, now, L, o = {}) => planStep({ legs: [A, B] }, prev, { now: T + now * MIN, done: [false, false], tripOf: () => null, find: async (l) => ({ j: l === A ? "a" : "b", d: "x" }), live: async (r) => L[r.j], um: async () => null, alts: async () => ["IC1 um 13:32"], ...o });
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
  r = await step(r.state, 65, { a: live(A, 6, 9), b: live(B, 0, 0, Q) }); eq(titles(r), ["S15 fährt 6 Minuten später", "IC8 nach Bern wird knapp"]);
  r = await step(r.state, 80, { a: live(A, 6, 13), b: live(B, 0, 0, Q) }); eq(titles(r), ["IC8 nach Bern verpasst"]); assert.equal(r.msgs[0].body, "Nächster: IC1 um 13:32"); assert.equal(r.msgs[0].i, 1);
  eq((await step(r.state, 84, { a: live(A, 6, 13), b: live(B, 0, 0, Q) })).msgs, []);
});
test("planStep: eingecheckte Züge nicht mehr melden, ihre echte Ankunft zählt für den Anschluss", async () => {
  const o = { done: [true, false], tripOf: () => ({ ae: T + 107 * MIN, plB: "33", cancelled: false }) };
  const r = await step(null, 70, { b: live(B) }, o); assert.equal(r.asked, 3); eq(titles(r), ["IC8 nach Bern verpasst"]);
  eq((await step(null, 70, {}, { done: [true, true] })).asked, 0);
});
test("planStep: Zug nicht gefunden höchstens viermal suchen; ohne Antwort bleibt der alte Zustand", async () => {
  let s = null, n = 0; for (let m = 0; m < 50; m += 1) { const r = await step(s, m - 31, {}, { find: async () => (n++, null) }); s = r.state; }
  assert.ok(n <= 8, "je Zug höchstens vier: " + n);
  const a = await step(null, 0, { a: live(A, 5) }), b = await step(a.state, 5, {}); eq(b.state.l, a.state.l); eq(b.msgs, []);
});
