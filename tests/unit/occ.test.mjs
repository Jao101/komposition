import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOcc, occTrain, occAt, shardOf } from "../../js/lib/occ.js";
import { perron } from "../../js/views/formation.js";

const lv = ["unknown", "manySeatsAvailable", "fewSeatsAvailable", "standingRoomOnly"];
const sec = (a, b, l1, l2) => ({ departureStationName: a, destinationStationName: b, expectedDepartureOccupancies: [{ fareClass: "firstClass", occupancyLevel: lv[l1] }, { fareClass: "secondClass", occupancyLevel: lv[l2] }] });
const S = buildOcc([{ trains: [{ trainNumber: "18566", sections: [sec("Aheim", "Bëdorf", 1, 2), sec("Bëdorf", "Cstadt", 1, 3), sec("Cstadt", "Dwil", 0, 0)] }, { trainNumber: "22", sections: [sec("Aheim", "Dwil", 0, 0)] }] }]);
const t = occTrain(S[shardOf(18566)], "18566");

test("Prognose verkleinern: Halte und Stufen pro Zug, ohne Daten weglassen", () => {
  assert.deepEqual(t, { n: ["Aheim", "Bëdorf", "Cstadt", "Dwil"], l: "121300" });
  assert.equal(occTrain(S[shardOf(22)], "22"), null);
  assert.equal(shardOf("abc"), -1); assert.equal(shardOf(null), -1);
});
test("Auslastung am Einstieg, wo es voller wird, und am Ziel", () => {
  assert.deepEqual(occAt(t, "Aheim", "Cstadt"), { arr: false, rows: [{ c: "1. Klasse", l: 1 }, { c: "2. Klasse", l: 2 }], peak: { n: "Bëdorf", l: 3 } });
  assert.equal(occAt(t, "Aheim", "Bëdorf").peak, null); // steigt vorher aus
  assert.equal(occAt(t, "Aheim").peak, null); // Ziel noch unbekannt
  assert.deepEqual(occAt(t, "Bedorf", "Bëdorf", false), { arr: true, rows: [{ c: "2. Klasse", l: 2 }], peak: null });
  assert.equal(occAt(t, "Dwil", "Dwil"), null); assert.equal(occAt(t, "Anderswo"), null); assert.equal(occAt(null, "Aheim"), null);
});
test("Perron unter dem Zug: Zugänge im Sektor, Sektoren neben dem Zug aussen", () => {
  const c = (s) => ({ len: 25, sectors: [s], kind: "coach" }), L = [c("B"), c("C")], P = perron(L, { A: "T", C: "LETR", E: "R" }, L[0]);
  assert.deepEqual(P.cells.map((x) => [x.s, x.k, x.me, x.out]), [["A", "T", false, true], ["B", "", true, false], ["C", "LETR", false, false], ["E", "R", false, true]]);
  assert.deepEqual([P.left, P.right, P.h], [36, 36, 60]);
  assert.equal(perron(L).h, 24);
});
