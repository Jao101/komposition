import test from "node:test";
import assert from "node:assert/strict";
import { FLEET, BUSES, busOf, busNr, typeOf, typeFor, normNr, fleetNumbers, fleetGroupOf } from "../../js/lib/types.js";

const VZO = FLEET.filter((f) => f[3] === "VZO");

test("VZO: vier Bus-Modelle im Flottenalbum, ohne Nummernliste, mit Bestand", () => {
  assert.deepEqual(VZO.map((f) => [f[0], f[1], f[4]]), [
    ["Citaro (Standardbus)", "VZO Citaro", 46], ["Citaro G (Gelenkbus)", "VZO Citaro G", 55], ["eCitaro (Elektrobus)", "VZO eCitaro", 3], ["Sprinter (Kleinbus)", "VZO Sprinter", 3]]);
  VZO.forEach((f) => assert.deepEqual(fleetNumbers(f), []));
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
  assert.equal(normNr("Citaro 18", "BVB"), "Citaro 18"); // anderer Betrieb: nicht raten
  assert.equal(fleetGroupOf("VZO"), "VZO");
  assert.equal(fleetGroupOf("Verkehrsbetriebe Zürichsee und Oberland"), "VZO");
});

test("unitsOf: Busse und Schmalspur-Fahrzeuge mit Namen zählen mit", async () => {
  const { unitsOf } = await import("../../js/lib/stats.js");
  assert.deepEqual(unitsOf({ vehicle_numbers: ["511 069", "VZO Citaro G 114", "ABe 4/12 Walzer 1003", "Bus", "502 015 Steuerwagen"] }), ["511 069", "VZO Citaro G 114", "ABe 4/12 Walzer 1003"]);
});

test("Winterthur und VBZ: die Wagennummer genügt, das Modell kommt aus der Liste", () => {
  for (const [nr, op, soll, typ] of [["351", "Stadtbus Winterthur", "Winterthur Lion's City GL 351", "MAN Lion's City GL"], ["405", "Stadtbus Winterthur", "Winterthur lighTram 25 DC 405", "Hess lighTram 25 DC"], ["230", "Stadtbus Winterthur", "Winterthur Urbino 12 230", "Solaris Urbino 12"],
    ["405", "VBZ", "VBZ Citaro G 405", "Mercedes Citaro G"], ["5", "Verkehrsbetriebe Zürich", "VBZ lighTram 25 DC 5", "Hess lighTram 25 DC"], ["Citaro 605", "VBZ", "VBZ Citaro 605", "Mercedes Citaro"]]) {
    assert.equal(normNr(nr, op), soll); assert.equal(normNr(soll, op), soll); assert.equal(typeOf(soll), typ);
  }
  assert.equal(normNr("373", "Stadtbus Winterthur"), "373"); // steht in keiner Liste
  assert.equal(normNr("2098", "VBZ"), "2098"); assert.equal(normNr("4098", "VBZ"), "4098"); // Trams bleiben
  assert.equal(normNr("351", "VZO"), "351"); assert.equal(normNr("351", ""), "351");
});

test("PostAuto: Modell wählen, Nummer bis fünf Stellen", () => {
  const f = FLEET.find((x) => x[1] === "PostAuto eCitaro");
  assert.equal(busNr(f, "11423"), "PostAuto eCitaro 11423"); assert.equal(typeOf("PostAuto eCitaro 11423"), "Mercedes eCitaro");
  assert.equal(normNr("11423", "PostAuto"), "11423"); assert.equal(normNr("Citaro 11423", "PostAuto"), "PostAuto Citaro 11423");
  assert.equal(fleetGroupOf("CarPostal"), "PostAuto");
});

test("Busse: keine Nummer doppelt im gleichen Betrieb, Bestand passt in die Bereiche", () => {
  const seen = new Set();
  for (const [b, k, , , total, R] of BUSES) {
    if (!R) continue;
    let n = 0; for (const [x, y] of R) for (let i = x; i <= y; i++, n++) { assert.ok(!seen.has(`${b} ${i}`), `${b} ${i}`); seen.add(`${b} ${i}`); }
    assert.ok(total <= n, `${b} ${k}`);
  }
});
