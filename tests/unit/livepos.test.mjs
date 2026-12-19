import test from "node:test";
import assert from "node:assert/strict";
import { positionOf } from "../../js/lib/livepos.js";

const T0 = Date.parse("2026-12-19T10:00:00Z");
const at = (min) => new Date(T0 + min * 6e4).toISOString();
// Linie Süd → Nord, drei Halte: A (0 min), B (10 min, nach 2/3 der Strecke), C (15 min)
const line = Array.from({ length: 31 }, (_, i) => [47 + i * 0.01, 8.5]);
const trip = { dep: at(0), arr: at(15), route: line, stops: [{ c: [47, 8.5], t: at(0) }, { c: [47.2, 8.5], t: at(10) }, { c: [47.3, 8.5], t: at(15) }] };

test("positionOf: zwischen zwei Halten nach Zeit verteilt", () => {
  const p = positionOf(trip, T0 + 5 * 6e4);
  assert.ok(Math.abs(p[0] - 47.1) < 0.002, String(p));
  const q = positionOf(trip, T0 + 12.5 * 6e4);
  assert.ok(Math.abs(q[0] - 47.25) < 0.002, String(q));
});

test("positionOf: Verspätung schiebt die Position zurück", () => {
  const p = positionOf(trip, T0 + 5 * 6e4, 5);
  assert.deepEqual(p, line[0]);
});

test("positionOf: vor Abfahrt am Start, nach Ankunft am Ziel", () => {
  assert.deepEqual(positionOf(trip, T0 - 6e4), line[0]);
  assert.deepEqual(positionOf(trip, T0 + 20 * 6e4), line[30]);
});

test("positionOf: ohne Zeiten der Halte gleichmässig von Abfahrt bis Ankunft", () => {
  const t = { dep: at(0), arr: at(10), route: [[47, 8.5], [47.1, 8.5]], stops: [] };
  const p = positionOf(t, T0 + 5 * 6e4);
  assert.ok(Math.abs(p[0] - 47.05) < 0.001, String(p));
});

test("clusterNear: nahe Punkte zusammen, ferne einzeln", async () => {
  const { clusterNear } = await import("../../js/lib/livepos.js");
  const g = clusterNear([{ xy: [0, 0] }, { xy: [10, 0] }, { xy: [200, 0] }]);
  eq2(g.length, 2); eq2(g[0].items.length, 2); eq2(g[0].xy, [5, 0]); eq2(g[1].items.length, 1);
});
const eq2 = (a, b) => assert.deepEqual(a, b);
