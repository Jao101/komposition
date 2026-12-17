import test from "node:test";
import assert from "node:assert/strict";
import { modeOf, MODES, PICK, CODE } from "../../js/lib/modes.js";
import { ferryRoute, shortest, buildGraph, hav } from "../../supabase/functions/route/ferry.js";

test("Verkehrsmittel aus der Kategorie", () => {
  assert.equal(modeOf("IC"), "rail"); assert.equal(modeOf("S"), "rail"); assert.equal(modeOf(""), "rail"); assert.equal(modeOf(undefined), "rail");
  assert.equal(modeOf("B"), "bus"); assert.equal(modeOf("nb"), "bus");
  assert.equal(modeOf("T"), "tram"); assert.equal(modeOf("M"), "metro");
  assert.equal(modeOf("BAT"), "ship"); assert.equal(modeOf("GB"), "cable"); assert.equal(modeOf("SL"), "cable");
});
test("Jede Art hat Beschriftung, Farbe und eine bekannte Routenart; kein Flugzeug", () => {
  for (const [k, m] of Object.entries(MODES)) { assert.ok(m.label && m.color && m.api, k); assert.ok([null, "rail", "road", "ship"].includes(m.route), k); }
  assert.ok(!Object.keys(MODES).some((k) => /fl|air|plane/i.test(k)));
  for (const k of PICK) assert.ok(MODES[k]);
  for (const [k, c] of Object.entries(CODE)) assert.equal(modeOf(c), k === "metro" ? "metro" : k);
});

// Kleiner See: Fährlinie läuft von A (0,0) über eine Bucht-Biegung nach B (0, 0.1). Gerade Linie wäre über Land.
const E = [
  { type: "node", id: 1, lat: 47.0, lon: 8.0 }, { type: "node", id: 2, lat: 47.02, lon: 8.03 }, { type: "node", id: 3, lat: 47.0, lon: 8.06 },
  { type: "node", id: 9, lat: 47.5, lon: 9.0 },
  { type: "way", id: 100, nodes: [1, 2, 3] },
];
test("Fährweg folgt der Fährlinie und ist länger als die Luftlinie", () => {
  const A = [47.0005, 8.0005], B = [47.0, 8.0595];
  const r = ferryRoute(E, [A, B]);
  assert.ok(r); assert.ok(r.km >= Math.round(hav(A, B))); assert.ok(r.line.some((p) => p[0] === 47.02 && p[1] === 8.03));
});
test("Ohne passende Fährlinie: null (Aufrufer nimmt gerade Linien)", () => {
  assert.equal(ferryRoute(E, [[46.0, 7.0], [46.1, 7.1]]), null);
  assert.equal(ferryRoute([], [[47, 8], [47.1, 8.1]]), null);
});
test("Kürzester Weg", () => {
  const g = buildGraph(E);
  assert.deepEqual(shortest(g, 1, 3), [1, 2, 3]); assert.equal(shortest(g, 1, 9), null);
});
