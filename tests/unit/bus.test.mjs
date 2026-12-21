import test from "node:test";
import assert from "node:assert/strict";
import { FLEET, BUSES, busOf, busNr, typeOf, typeFor, normNr, fleetNumbers, fleetGroupOf } from "../../js/lib/types.js";

const VZO = FLEET.filter((f) => f[3] === "VZO");

test("VZO: vier Bus-Modelle im Flottenalbum, ohne Nummernliste, mit Bestand", () => {
  assert.deepEqual(VZO.map((f) => [f[0], f[1], f[4]]), [
    ["Citaro (Standardbus)", "VZO Citaro", 46], ["Citaro G (Gelenkbus)", "VZO Citaro G", 55], ["eCitaro (Elektrobus)", "VZO eCitaro", 3], ["Sprinter (Kleinbus)", "VZO Sprinter", 3]]);
  VZO.forEach((f) => assert.deepEqual(fleetNumbers(f), []));
  assert.equal(BUSES.length, 4);
});

test("busOf/typeOf: Modell steht in der Nummer", () => {
  assert.equal(typeOf("VZO Citaro G 114"), "Mercedes Citaro G");
  assert.equal(typeOf("VZO Citaro 18"), "Mercedes Citaro");
  assert.equal(typeOf("VZO eCitaro 201"), "Mercedes eCitaro");
  assert.equal(typeOf("VZO Sprinter 5"), "Mercedes Sprinter");
  assert.equal(busOf("VZO Citaro X 5"), null);
  assert.equal(typeFor(["VZO Citaro G 114", "VZO Citaro G 115"]), "Mercedes Citaro G");
  assert.equal(typeOf("511 069"), "KISS"); // Züge unverändert
});

test("busNr: Modell + eingetippte Nummer", () => {
  const g = VZO[1];
  assert.equal(busNr(g, "114"), "VZO Citaro G 114");
  assert.equal(busNr(g, " 0114 "), "VZO Citaro G 114");
  assert.equal(busNr(g, ""), "");
  assert.equal(busNr(FLEET[0], "5"), ""); // Baureihe mit Nummernliste: nicht so
});

test("normNr: von Hand «Citaro G 114» beim Betreiber VZO", () => {
  assert.equal(normNr("Citaro G 114", "VZO"), "VZO Citaro G 114");
  assert.equal(normNr("vzo citaro 18", ""), "VZO Citaro 18");
  assert.equal(normNr("Citaro 18", "VBZ"), "Citaro 18"); // anderer Betrieb: nicht raten
  assert.equal(fleetGroupOf("VZO"), "VZO");
  assert.equal(fleetGroupOf("Verkehrsbetriebe Zürichsee und Oberland"), "VZO");
});

test("unitsOf: Busse und Schmalspur-Fahrzeuge mit Namen zählen mit", async () => {
  const { unitsOf } = await import("../../js/lib/stats.js");
  assert.deepEqual(unitsOf({ vehicle_numbers: ["511 069", "VZO Citaro G 114", "ABe 4/12 Walzer 1003", "Bus", "502 015 Steuerwagen"] }), ["511 069", "VZO Citaro G 114", "ABe 4/12 Walzer 1003"]);
});
