import test from "node:test";
import assert from "node:assert/strict";
import { unitsOf, unitKey, entryOf, costOf, worthOf, francs, inSwiss } from "../../js/lib/worth.js";
import { cleanAbos } from "../../js/lib/fares.js";

let n = 0;
const T = (a, b, dep, arr, o = {}) => ({ id: ++n, from_station: a, to_station: b, dep: `2026-12-01T${dep}:00+01:00`, arr: `2026-12-01T${arr}:00+01:00`, traveled_on: "2026-12-01", category: "S", stops: [], ...o });
const A = (o) => cleanAbos(o), E = (full, half, o = {}) => ({ f: [full, half, full * 1.7, half * 1.7], ids: [1, 2], m: 0, ...o });

test("Umstieg zählt als ein Billett, Rückweg und lange Pause nicht", () => {
  const a = T("A", "B", "08:00", "08:30"), b = T("B", "C", "08:40", "09:00"), z = T("C", "A", "09:10", "10:00"), d = T("A", "B", "12:00", "12:30");
  assert.deepEqual(unitsOf([d, z, b, a]).map((u) => u.map((t) => t.id)), [[a.id, b.id], [z.id], [d.id]]);
  assert.equal(unitKey([a, b]), "a>b:rail|b>c:rail"); assert.equal(unitKey([a]), unitKey([d]));
});
test("Ausland ohne Preis", () => { const s = (c) => ({ n: "x", c }); assert.equal(inSwiss(T("Zürich", "Wien", "08:00", "16:00", { stops: [s([47.4, 8.5]), s([48.2, 16.4])] })), false); assert.equal(inSwiss(T("A", "A", "08:00", "09:00")), false); });
test("Kosten mit GA, Halbtax, Bergbahn, GA Night, Strecken-Abo und 1. Klasse", () => {
  const day = [T("A", "B", "08:00", "08:30")], night = [T("A", "B", "20:00", "20:30")], pay = (e, u, o) => costOf(e, u, A(o)).pay;
  assert.equal(pay(E(20, 10), day, {}), 20); assert.equal(pay(E(20, 10), day, { ht: true }), 10); assert.equal(pay(E(20, 10), day, { ga: true }), 0);
  assert.equal(pay(E(20, 10, { m: 1 }), day, { ga: true }), 10); assert.equal(pay(E(20, 10), day, { night: true }), 20); assert.equal(pay(E(20, 10), night, { night: true }), 0);
  assert.equal(pay(E(20, 10), day, { routes: [{ from: "A", to: "B", ids: ["1", "2", "3"] }] }), 0); assert.equal(pay(E(20, 10), day, { routes: [{ from: "A", to: "B", ids: ["2", "3"] }] }), 20);
  assert.equal(costOf(E(20, 10), day, A({ kl: "1" })).full, 34); assert.equal(costOf({ ...E(20, 10), f: [20, 10, 90, 60] }, day, A({ kl: "1" })).full, 20);
});
test("Summe: fehlende Strecken einmal, Kette ohne Preis einzeln, ohne Preis gezählt", () => {
  const L = [T("A", "B", "08:00", "08:30"), T("B", "C", "08:40", "09:00"), T("X", "Y", "12:00", "12:30"), T("X", "Y", "15:00", "15:30"), T("Q", "R", "18:00", "18:10")];
  const P = { "a>b:rail|b>c:rail": null, "a>b:rail": E(10, 5), "b>c:rail": E(6.2, 3.1), "q>r:rail": null }, w = worthOf(L, A({ ht: true }), (k) => P[k]);
  assert.deepEqual([w.full, w.pay, w.trips, w.none, w.todo.length, w.total], [16.2, 8.1, 2, 1, 1, 5]);
});
test("Eintrag und Zahl", () => {
  assert.equal(entryOf({ fares: {} }, []), null);
  const e = entryOf({ fares: { "2nd": { full: 9, halfFare: 4.5 } } }, [{ departure: { station: { id: "8503000" } }, arrival: { station: { id: "008503001" } }, journey: { category: "FUN", passList: [] } }]);
  assert.deepEqual(e, { f: [9, 4.5, 0, 0], ids: [8503000, 8503001], m: 1 }); assert.equal(francs(2340.4), "2'340"); assert.equal(francs(999), "999");
});
