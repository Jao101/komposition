import test from "node:test";
import assert from "node:assert/strict";
import { passOf, passStats, openPass, endAfter, spent, upgradeOn } from "../../js/lib/passes.js";
import { worthOf } from "../../js/lib/worth.js";
import { cleanAbos } from "../../js/lib/fares.js";

let n = 0;
const T = (ticket, on, cls = "", o = {}) => ({ id: ++n, from_station: "A", to_station: "B" + n, dep: on + "T08:00:00Z", arr: on + "T08:30:00Z", traveled_on: on, category: "S", stops: [], details: { ticket, class: cls }, price: null, ...o });
const IR = { id: 1, kind: "pass", name: "Interrail", price: 300, days: 4, starts_on: "2026-09-26", ends_on: "2026-11-25" }, UP = { id: 2, kind: "upgrade", price: 33, starts_on: "2026-09-06", ends_on: "2026-09-06" };
const E = { f: [20, 10, 34, 17], ids: [1, 2], m: 0 };

test("Pass: Reisetage, Kosten pro Tag und Fahrt, nur im Zeitraum und mit diesem Billett", () => {
  const L = [T("Interrail", "2026-09-26"), T("interrail Global", "2026-09-26"), T("Interrail", "2026-10-11"), T("Interrail", "2026-12-01"), T("GA", "2026-10-01"), T("", "2026-10-01")];
  assert.deepEqual(passStats(IR, L), { trips: 3, used: 2, perDay: 150, perTrip: 100 }); assert.equal(passStats({ ...IR, price: null }, L).perDay, null); assert.equal(passStats(IR, []).perTrip, null);
  assert.equal(passOf(L[3], [IR]), null); assert.equal(passOf(L[5], [IR]), null);
  assert.deepEqual(openPass(L, [IR]), { name: "Interrail", n: 1, starts_on: "2026-12-01", ends_on: "2026-12-01", days: 1 }); assert.equal(openPass(L.slice(0, 3), [IR]), null);
});
test("Ende nach Monaten, auch am Monatsende", () => {
  assert.equal(endAfter("2026-09-26", 2), "2026-11-25"); assert.equal(endAfter("2026-12-01", 1), "2026-12-31"); assert.equal(endAfter("2027-01-31", 1), "2027-02-28"); assert.equal(endAfter("2026-12-15", 3), "2027-03-14");
});
test("Tages-Upgrade zählt einmal pro Tag, nur 1. Klasse; Pass-Fahrten zählen beim Pass", () => {
  const NO = cleanAbos(null), L = [T("GA", "2026-09-06", "1. Klasse"), T("GA", "2026-09-06", "1. Klasse", { dep: "2026-09-06T12:00:00Z" }), T("GA", "2026-09-07", "1. Klasse"), T("Interrail", "2026-10-01")];
  const w = worthOf(L, NO, () => E, [IR, UP]); assert.deepEqual([w.full, w.pay, w.trips, w.pass, w.open], [102, 40, 3, 1, 0]); assert.deepEqual(w.by, [["GA", 3, 62]]);
  assert.equal(worthOf([T("GA", "2026-09-06", "2. Klasse")], NO, () => E, [UP]).pay, 0, "2. Klasse braucht kein Upgrade"); assert.equal(worthOf([T("Halbtax", "2026-09-06", "1. Klasse")], NO, () => E, [UP]).pay, 43, "Halbtax 2. Klasse und Upgrade");
  assert.equal(worthOf([T("GA", "2026-09-06", "1. Klasse", { price: 33 })], NO, () => E, [UP]).pay, 33, "eigener Preis: nicht doppelt");
  assert.equal(spent([IR, UP]), 333); assert.equal(spent([IR, UP], "2027"), 0); assert.equal(upgradeOn("2026-09-07", [UP]), null);
});
