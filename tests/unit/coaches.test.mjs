import { readFileSync } from "node:fs";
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

import { sectorOrder, vonVorne, sectorBand, sectorSpan, trainParts, fzStops } from "../../js/lib/coaches.js";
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

// Echte Antwort des Dienstes (IC 8, Zug 829 vom 30.12.2026, nur vier Halte): wendet in Bern, Modul mit Lok und Wagen 18–20, Wagen 18 deklassiert
import { parseShort } from "../../js/lib/coaches.js";
import { stripParts, stripSummary, carSmall } from "../../js/views/formation.js";
const ic8 = JSON.parse(fs.readFileSync(new URL("../fixtures/fz-ic8-829.json", import.meta.url)));
test("IC 8 mit Wende in Bern: jeder Wagen einmal, Reihenfolge und Sektoren wie angeschrieben", () => {
  const at = (n) => sectorOrder(coachLayout(ic8, { n }, { dest: { n: "Zürich HB" } })), nr = (L) => L.map((c) => (c.kind === "lok" ? "Lok" : c.nr)).join(" ");
  assert.equal(nr(at("Brig")), "Lok 18 19 20 9 7 8 6 5 4 2 3 1 Lok");
  assert.equal(nr(at("Bern")), "Lok 1 3 2 4 5 6 8 7 9 20 19 18 Lok");
  assert.equal(nr(at("Romanshorn")).split(" ").length, 14);
  const B = at("Brig"), Z = at("Zürich HB"), c = (L, n) => L.find((x) => x.nr === n);
  assert.deepEqual(sectorBand(B).map((b) => b.s), ["A", "B", "C", "D"]); assert.equal(c(B, "9").sector, "A,B"); assert.equal(B[0].track, "3");
  assert.ok(B.every((x) => x.to === "Romanshorn" && x.reaches && !x.endsHere), "Bern ist nur der Wendeort"); assert.ok(at("Bern").every((x) => !x.endsHere)); assert.deepEqual(trainParts(B), []);
  assert.ok(B.every((x) => x.nr ? c(Z, x.nr).pos === x.pos : true), "Position bleibt nach der Wende gleich");
  assert.deepEqual(B.filter((x) => x.gapLeft).map((x) => x.nr), ["9"]);
  assert.ok(c(B, "9").family && c(B, "18").wheelchair && c(B, "1").business && c(B, "19").bikes && c(B, "4").restaurant && c(B, "4").cls === "2");
});
test("IC 8: Modul und deklassierter Wagen", () => {
  const L = sectorOrder(coachLayout(ic8, { n: "Brig" })), w = L.find((c) => c.nr === "18");
  assert.deepEqual([w.cls, w.declass, w.seats1], ["2", true, 60]); assert.deepEqual(L.filter((c) => c.declass).map((c) => c.nr), ["18"]); assert.equal(carSmall(w), "2. Kl. dekl.");
  assert.deepEqual(L.filter((c) => c.modul).map((c) => c.nr || c.kind), ["lok", "18", "19", "20"]);
  assert.deepEqual(stripParts(L).map((p) => p.t), ["Modul", ""]);
  const T = stripSummary(L); assert.ok(T.includes("1. Klasse: Sektor C–D"), T.join()); assert.ok(T.includes("Rollstuhl: Sektor A, D")); assert.ok(T.includes("Modul: Wagen 18–20, Sektor A")); assert.ok(T.includes("Deklassiert: Wagen 18, Sektor A"));
});
test("Kurztext: abgestellte Fahrzeuge, geschlossen, unbedient, Triebzüge; Unbekanntes wird nicht geraten", () => {
  const P = parseShort("@A,F,X,[(2:1#VH,-2:2@B,%W1:5,>=2):7#VH;KW],F@C,F");
  assert.deepEqual(P.map((c) => [c.type, c.nr, c.flags, c.sectors.join("")]), [["2", "1", "", "A"], ["2", "2", "-", "AB"], ["W1", "5", "%", "B"], ["2", "7", ">=", "B"]]);
  assert.deepEqual(P[3].offers, ["VH", "KW"]); assert.equal(parseShort("[2,??]"), null); assert.deepEqual(parseShort(""), []);
  const D = parseShort("@A,F,[(2#NF,12#NF@B,2)#NF,(2#NF,12#NF,2)#NF],F"); assert.deepEqual(D.map((c) => c.gapBefore), [false, false, false, true, false, false]); assert.deepEqual(D[2].offers, ["NF"]);
});
test("trolleyStatus ohne Kurztext: deklassiert und geschlossen", () => {
  const f = (st) => coachLayout({ formations: [{ formationVehicles: [v(1, 1, "A(2E)", [sp2("Bern", "A")], P("Chur", { number1class: 86, number2class: 0, trolleyStatus: st }))] }] }, { n: "Bern" })[0];
  assert.deepEqual([f("Normal").cls, f("Normal").declass], ["1", false]); assert.deepEqual([f("Deklassiert").cls, f("Deklassiert").declass], ["2", true]); assert.equal(f("GeschlossenTechnisch").closed, true);
});

test("Ersatzweg: nur die Reihung pro Halt, ohne Fahrzeugliste (Zug kurzfristig umformiert)", async () => {
  const { shortCars } = await import("../../js/lib/coaches.js"), full = JSON.parse(readFileSync(new URL("../fixtures/fz-ic8-829.json", import.meta.url), "utf8")), stop = { ...full, formations: undefined };
  const names = full.formationsAtScheduledStops.map((x) => x.scheduledStop.stopPoint.name), pick = (L) => L.map((c) => [c.nr, c.sector, c.cls, c.kind, c.track, c.gapBefore]);
  assert.ok(names.length >= 4);
  for (const n of names) { const A = coachLayout(full, { n }), B = coachLayout(stop, { n }); if (A.length === B.length) assert.deepEqual(pick(B), pick(A), n); else assert.ok(B.length > 0, n); }
  const nr = coachLayout(stop, { n: names[0] }).find((c) => c.nr).nr, pos = names.map((n) => coachLayout(stop, { n }).find((c) => c.nr === nr)?.pos); assert.equal(new Set(pos.filter(Boolean)).size, 1, "gleiche Position über den ganzen Lauf: " + pos);
  assert.ok(shortCars(stop) >= 8); assert.equal(shortCars({}), 0); assert.deepEqual(coachLayout({ formationsAtScheduledStops: [{}] }, { n: "Bern" }), []);
  assert.ok(coachLayout(stop, { n: names[0] }, { dest: { n: "Gibtsnicht" } }).every((c) => c.reaches === null), "Ziel unbekannt: keine Warnung");
  assert.ok(fzStops(stop, names.map((n) => ({ n }))).length >= 4);
});

test("vonVorne: von der Spitze gezählt, ohne Lok, egal wie der Zug am Perron steht", () => {
  const c = (pos, s, kind = "wagen") => ({ pos, kind, sectors: [s], gapBefore: false }), zug = (...S) => S.map((s, i) => c(i + 1, s, i ? "wagen" : "lok"));
  for (const L of [zug("A", "B", "C", "D"), zug("D", "C", "B", "A")]) assert.deepEqual([1, 2, 3, 4, 9].map((p) => vonVorne(sectorOrder(L), p)), [0, 1, 2, 3, 0]);
});
