import test from "node:test";
import assert from "node:assert/strict";
import { planHybrid, joinLines, lineDist } from "../../js/lib/hybrid.js";

const A = { n: "A", c: [47.0, 8.0], stop: true }, B = { n: "B", c: [47.0, 8.2], stop: true }, C = { n: "C", c: [47.0, 8.4], stop: true };
const line = [[47.0, 8.0], [47.0, 8.1], [47.0, 8.2], [47.0, 8.3], [47.0, 8.4]];

test("lineDist: Abstand zur Linie", () => {
  assert.ok(lineDist(line, [47.0, 8.15]) < 0.01);
  assert.ok(Math.abs(lineDist(line, [47.01, 8.15]) - 1.112) < 0.01);
});
test("planHybrid: ohne Via überall SBB-Linie", () => {
  const p = planHybrid(line, [A, B, C]);
  assert.equal(p.length, 2);
  assert.deepEqual(p[0].ojp, line.slice(0, 3));
  assert.deepEqual(p[1].ojp, line.slice(2));
});
test("planHybrid: Via auf der Linie bleibt SBB-Linie, Via daneben wird geroutet", () => {
  const on = { n: "x", c: [47.001, 8.1] }, off = { n: "Thalwil", c: [47.05, 8.3] };
  const p = planHybrid(line, [A, on, B, off, C]);
  assert.ok(p[0].ojp);
  assert.deepEqual(p[1].route.map((s) => s.n), ["B", "Thalwil", "C"]);
});
test("planHybrid: zu wenig Daten", () => {
  assert.equal(planHybrid(line, [A]), null);
  assert.equal(planHybrid([[47, 8]], [A, B]), null);
});
test("joinLines: doppelte Punkte an den Nahtstellen weg", () => {
  assert.deepEqual(joinLines([[[1, 1], [2, 2]], [[2, 2], [3, 3]]]), [[1, 1], [2, 2], [3, 3]]);
});
