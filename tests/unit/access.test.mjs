import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAccess, accessAt, accStation, accRows, accShort, secList, trackKey, accInfo } from "../../js/lib/access.js";
import { readSeq } from "../../scripts/access.mjs";
const eq = assert.deepEqual;

const FX = JSON.parse(readFileSync("tests/fixtures/access-rapperswil.json", "utf8"));

test("buildAccess: Rapperswil, Unterführung in Sektor B mit Treppe und Rampe", () => {
  const j = buildAccess(FX.sek, FX.osm, 1);
  eq(Object.keys(j.st), ["8503110"]);
  const s = j.st["8503110"];
  assert.equal(s.n, "Rapperswil SG");
  for (const g of ["1", "2", "3", "4", "5"]) eq(s.g[g], { B: "TR" }, `Gleis ${g}`);
  eq(s.g["6"], { B: "R" }); eq(s.g["7"], { B: "R" });
  assert.match(j.src, /OpenStreetMap/); assert.match(j.src, /SBB/);
});

// Kleiner Perron von West nach Ost, Tafeln A (West) | A/B (Grenze) | B | B/C (Grenze) | C (Ost)
const sek = (g, f, b, lon, lat = 47) => ({ bpuic: "8500001", bps_name: "Teststadt", kundengleisnummer: g, sektor_vorderseite: f, sektor_ruckseiter: b, geopos: { lat, lon } });
const dLon = 1 / (111320 * Math.cos((47 * Math.PI) / 180)); // 1 m in Grad
const at = (m, n = 0) => [8 + m * dLon, 47 + n / 111320];
const ROWS = [sek("4", "A", "A", 8), sek("4", "B", "A", 8 + 40 * dLon), sek("4", "B", "B", 8 + 80 * dLon), sek("4", "C", "B", 8 + 120 * dLon), sek("4", "C", "C", 8 + 160 * dLon)];
const PLAT = { type: "Feature", properties: { railway: "platform", ref: "4" }, geometry: { type: "Polygon", coordinates: [[at(-50, -4), at(220, -4), at(220, 4), at(-50, 4), at(-50, -4)]] } };
const pt = (m, props) => ({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: at(m) } });
const steps = (m, props = {}) => ({ type: "Feature", properties: { highway: "steps", ...props }, geometry: { type: "LineString", coordinates: [at(m, 0), at(m, 30)] } });

test("buildAccess: Sektor an Grenztafeln nach der Seite, Lift, Rolltreppe, Abstand", () => {
  const j = buildAccess([...ROWS, sek("9", "A", "A", 8, 47.01)], [PLAT,
    pt(30, { highway: "elevator" }), // vor der Grenze A/B → A
    pt(50, { highway: "elevator" }), // nach der Grenze A/B → B
    steps(125), steps(150, { conveying: "yes" }), // nach der Grenze B/C → C
    steps(500), // weit weg vom Perron
    { ...pt(30, { highway: "elevator" }), geometry: { type: "Point", coordinates: at(30, 40) } }, // neben dem Perron
  ], 1);
  eq(j.st["8500001"].g, { 4: { A: "L", B: "L", C: "ET" } });
});

test("buildAccess: Buchstaben in die andere Richtung, und ohne Perron in OSM nichts", () => {
  const R = ROWS.map((r) => ({ ...r, geopos: { lat: 47, lon: 8 + 160 * dLon - (r.geopos.lon - 8) } })); // C im Westen
  const j = buildAccess(R, [PLAT, pt(30, { highway: "elevator" })], 1); // 30 m vom Westende: C
  eq(j.st["8500001"].g, { 4: { C: "L" } });
  eq(buildAccess(ROWS, [pt(30, { highway: "elevator" })], 1).st, {});
});

test("App: Station nach Koordinate oder Name, Gleis ohne Zusatz", () => {
  const j = buildAccess(FX.sek, FX.osm, 1);
  assert.equal(accStation(j, { n: "Irgendwo", c: [47.2248, 8.8168] })?.n, "Rapperswil SG");
  assert.equal(accStation(j, { n: "Rapperswil SG" })?.n, "Rapperswil SG");
  assert.equal(accStation(j, { n: "Bubikon", c: [47.267, 8.817] }), null);
  eq(accessAt(j, { n: "Rapperswil SG" }, "3"), { B: "TR" });
  eq(accessAt(j, { n: "Rapperswil SG" }, "3AB"), { B: "TR" });
  assert.equal(accessAt(j, { n: "Rapperswil SG" }, "12"), null);
  assert.equal(accessAt(j, { n: "Rapperswil SG" }, ""), null);
  assert.equal(trackKey("43/44"), "43"); assert.equal(trackKey(null), "");
});

test("Texte: Sektorliste und Kurzform", () => {
  assert.equal(secList(["C", "A", "D", "E"]), "A, C–E");
  assert.equal(secList(["A", "B"]), "A, B");
  eq(accRows({ A: "ET", B: "LTR", C: "T" }).map((r) => [r.name, r.sec.join("")]), [["Lift", "B"], ["Rolltreppe", "A"], ["Treppe", "ABC"], ["Rampe", "B"]]);
  assert.equal(accShort({ A: "ET", B: "LTR", C: "T" }), "Lift B · Rolltreppe A · Treppe A–C · Rampe B");
  assert.equal(accShort(null), "");
});

test("readSeq: GeoJSON-Zeilen mit Trennzeichen", () => {
  eq(readSeq('\x1e{"a":1}\n\n{"b":2}\n'), [{ a: 1 }, { b: 2 }]);
});

test("accInfo: Zugänge beim eigenen Wagen, sonst der nächste", () => {
  const D = { st: { 1: { n: "Testheim", c: [47, 8], g: { 2: { A: "TR", D: "L" } } } } }, at = { n: "Testheim" };
  assert.equal(accInfo(D, at, "2", ["A"]).near, "Bei deinem Wagen: Treppe, Rampe");
  assert.equal(accInfo(D, at, "2", ["C"]).near, "Nächster Zugang: Lift, Sektor D");
  assert.equal(accInfo(D, at, "2").near, "");
  assert.equal(accInfo(D, at, "9", ["A"]), null);
});
