import { test } from "node:test";
import assert from "node:assert/strict";
import { coachLayout, coachOf } from "../../js/lib/coaches.js";

const sp = (name, uic, sectors, track = "7") => ({ accessToPreviousVehicle: true, sectors, stopPoint: { name, uic }, stopTime: {}, track });
const car = (position, number, typeCodeName, stops) => ({ position, number, formationVehicleAtScheduledStops: stops, vehicleIdentifier: { evn: "x", typeCodeName }, vehicleProperties: { closed: false } });
const raw = { formations: [{ formationVehicles: [
  car(1, 0, "Re460", [sp("Zürich HB", 8503000, "A"), sp("Bern", 8507000, "D")]),
  car(2, 1, "A-IC2000", [sp("Zürich HB", 8503000, "A"), sp("Bern", 8507000, "D")]),
  car(3, 5, "WR-IC2000", [sp("Zürich HB", 8503000, "B"), sp("Bern", 8507000, "C")]),
  car(4, 7, "B-IC2000", [sp("Zürich HB", 8503000, "C"), sp("Bern", 8507000, "B")]),
  car(5, 9, "B", [sp("Zürich HB", 8503000, "D")]), // fährt nicht bis Bern
] }] };

test("Wagenreihung pro Halt mit Sektor und Klasse", () => {
  const zh = coachLayout(raw, { n: "Zürich HB" });
  assert.deepEqual(zh.map((c) => [c.nr, c.sector, c.cls, c.kind]), [["", "A", "", "lok"], ["1", "A", "1", "wagen"], ["5", "B", "WR", "wagen"], ["7", "C", "2", "wagen"], ["9", "D", "2", "wagen"]]);
  const be = coachLayout(raw, { n: "Bern", id: "8507000" });
  assert.equal(be.length, 4);
  assert.equal(coachOf(be, "Wagen 7").sector, "B");
  assert.equal(coachOf(be, "9"), null);
  assert.deepEqual(coachLayout(null, { n: "Bern" }), []);
});
