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

import { sectorOrder, sectorBand, sectorSpan, trainParts, fzStops } from "../../js/lib/coaches.js";
// Geteilter Zug: vorne nach Chur, hinten nach St. Gallen (trennt in Zürich), mit Symbolen und Sitzplätzen
const P = (to, more = {}) => ({ closed: false, length: 26.4, number1class: 0, number2class: 80, numberBikeHooks: 0, pictoProperties: {}, toStop: { name: to }, ...more });
const sp2 = (name, sectors, acc = true) => ({ accessToPreviousVehicle: acc, sectors, stopPoint: { name }, track: "8" });
const v = (position, number, type, stops, props) => ({ position, number, vehicleIdentifier: { typeCodeName: type }, formationVehicleAtScheduledStops: stops, vehicleProperties: props });
const split = { formations: [{ formationVehicles: [
  v(1, 0, "Re460", [sp2("Bern", "F"), sp2("Zürich HB", "A"), sp2("Chur", "A")], P("Chur", { length: 18.5, number2class: 0 })),
  v(2, 21, "", [sp2("Bern", "E,F"), sp2("Zürich HB", "A,B"), sp2("Chur", "B")], P("Chur", { number1class: 50, number2class: 0, pictoProperties: { businessZonePicto: true } })),
  v(3, 22, "", [sp2("Bern", "E"), sp2("Zürich HB", "B"), sp2("Chur", "C")], P("Chur", { pictoProperties: { familyZonePicto: true }, numberBikeHooks: 6 })),
  v(4, 31, "", [sp2("Bern", "D", false), sp2("Zürich HB", "C", false)], P("St. Gallen", { pictoProperties: { wheelchairPicto: true }, lowFloorTrolley: true })),
  v(5, 32, "", [sp2("Bern", "C"), sp2("Zürich HB", "D")], P("St. Gallen", { closed: true })),
] }] };

test("coachLayout: Symbole, Sitzplätze, Klasse aus Plätzen, kein Durchgang, Ziel pro Wagen", () => {
  const L = coachLayout(split, { n: "Bern" }, { dest: { n: "Chur" } });
  const c21 = L.find((c) => c.nr === "21"), c22 = L.find((c) => c.nr === "22"), c31 = L.find((c) => c.nr === "31"), c32 = L.find((c) => c.nr === "32");
  assert.equal(c21.cls, "1"); assert.equal(c21.business, true); assert.deepEqual(c21.sectors, ["E", "F"]);
  assert.equal(c22.cls, "2"); assert.equal(c22.bikes, 6); assert.equal(c22.family, true); assert.equal(c22.len, 26.4);
  assert.equal(c31.wheelchair, true); assert.equal(c31.lowFloor, true); assert.equal(c31.gapBefore, true); assert.equal(c31.to, "St. Gallen");
  assert.equal(c32.closed, true);
  assert.equal(c22.reaches, true); assert.equal(c31.reaches, false, "fährt nicht nach Chur");
  assert.equal(coachLayout(split, { n: "Bern" })[0].reaches, null, "ohne Ziel: unbekannt");
});

test("sectorOrder/sectorBand/sectorSpan: A links, Band nach Länge, Bereich als Text", () => {
  const L = sectorOrder(coachLayout(split, { n: "Bern" }));
  assert.deepEqual(L.map((c) => c.nr), ["32", "31", "22", "21", ""], "in Bern steht Sektor C links");
  const band = sectorBand(L);
  assert.deepEqual(band.map((b) => b.s), ["C", "D", "E", "F"]);
  assert.ok(Math.abs(band.find((b) => b.s === "E").len - (26.4 + 13.2)) < 1e-9, "Wagen über zwei Sektoren zählt halb");
  assert.deepEqual(L.map((c) => c.gapLeft), [false, false, true, false, false], "gedreht: Lücke zwischen 31 und 22 bleibt dort");
  assert.deepEqual(sectorOrder(coachLayout(split, { n: "Zürich HB" })).map((c) => c.gapLeft), [false, false, false, true, false]);
  assert.equal(sectorSpan(L.slice(0, 2)), "C–D"); assert.equal(sectorSpan([L[0]]), "C"); assert.equal(sectorSpan([]), "");
});

test("trainParts: geteilter Zug nach Ziel gruppiert, sonst leer; fzStops nur Halte mit Sektoren", () => {
  const parts = trainParts(sectorOrder(coachLayout(split, { n: "Zürich HB" })));
  assert.deepEqual(parts.map((g) => [g.to, g.span]), [["Chur", "A–B"], ["St. Gallen", "C–D"]]);
  assert.deepEqual(trainParts(coachLayout(split, { n: "Chur" })), [], "nur ein Ziel");
  assert.ok(coachLayout(split, { n: "Chur" }).every((c) => c.endsHere), "in Chur enden alle");
  assert.deepEqual(fzStops(split, [{ n: "Bern" }, { n: "Olten" }, { n: "Zürich HB" }, { n: "Chur" }]).map((s) => s.i), [0, 2, 3]);
});

// Echte Reihung (R1 Delle ab Delémont, Gleis 2) mit Foto der Perron-Anzeige: A links, Rollstuhl im 2. Fahrzeug von links,
// Steuerwagen (Fahrzeug 1) rechts vorne, Fahrtrichtung nach rechts.
import fs from "node:fs";
test("echte Reihung R1 Delémont stimmt mit der Perron-Anzeige überein", () => {
  const raw = JSON.parse(fs.readFileSync(new URL("../fixtures/fz-r1-delemont.json", import.meta.url)));
  const L = sectorOrder(coachLayout(raw, { n: "Delémont" }));
  assert.deepEqual(L.map((c) => c.pos), [4, 3, 2, 1]);
  assert.deepEqual(L.map((c) => c.wheelchair), [false, true, false, false]);
  assert.deepEqual(sectorBand(L).map((b) => b.s), ["A", "B", "C"]);
  assert.equal(L.dir, "right");
  assert.equal(L[3].sector, "B,C");
  // Porrentruy: andere Sektoren, gleiche Richtung
  const P = sectorOrder(coachLayout(raw, { n: "Porrentruy" }));
  assert.deepEqual(sectorBand(P).map((b) => b.s), ["B", "C", "D"]); assert.equal(P.dir, "right");
});
