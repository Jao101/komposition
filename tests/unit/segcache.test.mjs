import test from "node:test";
import assert from "node:assert/strict";
import { splitAtStops, findPiece, goodPiece, rankOfTrip } from "../../js/lib/segcache.js";

// Gerade Linie von Süd nach Nord, Punkt alle ~110 m
const line = Array.from({ length: 101 }, (_, i) => [47 + i * 0.001, 8.5]);

test("splitAtStops: Stücke zwischen den Halten, Halte neben dem Gleis werden eingerastet", () => {
  const stops = [[47.0, 8.5005], [47.05, 8.501], [47.1, 8.5]];
  const p = splitAtStops(line, stops);
  assert.equal(p.length, 2);
  assert.deepEqual(p[0].a, stops[0]); assert.deepEqual(p[0].b, stops[1]);
  assert.equal(p[0].line.length, 51);
  assert.ok(Math.abs(p[0].km - 5.56) < 0.05, String(p[0].km));
});

test("splitAtStops: Halt weit weg wird übersprungen, Stück geht bis zum nächsten passenden Halt", () => {
  const p = splitAtStops(line, [[47.0, 8.5], [47.05, 8.6], [47.1, 8.5]]);
  assert.equal(p.length, 1);
  assert.deepEqual(p[0].b, [47.1, 8.5]);
});

test("goodPiece: keine Luftlinie, kein grosser Umweg", () => {
  assert.equal(goodPiece({ a: [47, 8.5], b: [47.05, 8.5], line: [[47, 8.5], [47.05, 8.5]], km: 5.56 }), false);
  assert.equal(goodPiece({ a: [47, 8.5], b: [47.05, 8.5], line: [[47, 8.5], [47.02, 8.6], [47.05, 8.5]], km: 30 }), false);
  assert.equal(goodPiece({ a: [47, 8.5], b: [47.05, 8.5], line: [[47, 8.5], [47.025, 8.501], [47.05, 8.5]], km: 5.6 }), true);
});

test("findPiece: passt in beiden Richtungen, bester Rang gewinnt", () => {
  const s = (rank, l) => ({ a_lat: 47, a_lon: 8.5, b_lat: 47.05, b_lon: 8.5, line: l, km: 5.6, rank });
  const A = [[47, 8.5], [47.025, 8.5], [47.05, 8.5]], B = [[47, 8.5], [47.03, 8.501], [47.05, 8.5]];
  const c = [s(2, A), s(3, B)];
  assert.deepEqual(findPiece(c, [47.001, 8.5], [47.05, 8.5]).line, B);
  assert.deepEqual(findPiece(c, [47.05, 8.5], [47, 8.5]).line, [...B].reverse());
  assert.equal(findPiece(c, [47, 8.5], [47.1, 8.5]), null);
});

test("rankOfTrip: Transitous und SBB-Verlauf vor BRouter", () => {
  assert.equal(rankOfTrip({ details: { rs: "tr" } }), 3);
  assert.equal(rankOfTrip({ details: { ojp: { j: "x" }, rv: 5 } }), 3);
  assert.equal(rankOfTrip({ details: { rv: 5 } }), 2);
});
