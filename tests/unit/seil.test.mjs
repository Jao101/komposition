import test from "node:test";
import assert from "node:assert/strict";
import { lineOf, funiPart } from "../../js/lib/seil.js";
import { FUNI } from "../../js/lib/seildata.js";
import { decodePolyline } from "../../js/lib/transitous.js";
import { dist, lineKm } from "../../js/lib/geo.js";
import { positionOf } from "../../js/lib/livepos.js";

const T = (category, C, x = {}) => ({ category, stops: C.map((c) => ({ n: "x", c })), ...x });
const MONTANA = [[46.31296, 7.48922], [46.31109, 7.49914], [46.29278, 7.52989]]; // Koordinaten aus dem Fahrplan

test("Standseilbahn folgt dem echten Verlauf, in beide Richtungen", () => {
  const ab = lineOf(T("GB", MONTANA)), auf = lineOf(T("GB", [...MONTANA].reverse()));
  assert.ok(ab.length > 20, `nur ${ab.length} Punkte`); assert.ok(lineKm(ab) > 3.9 && lineKm(ab) < 4.4, lineKm(ab));
  assert.ok(dist(ab[0], MONTANA[0]) < 0.2 && dist(ab.at(-1), MONTANA[2]) < 0.2); assert.deepEqual(auf, [...ab].reverse());
});
test("Zwischenhalt: nur das gefahrene Stück", () => {
  const l = lineOf(T("FUN", [[47.385914, 8.548368], [47.386265, 8.549932], [47.386765, 8.551081]])); // Rigiblick bis Hadlaubstrasse
  assert.ok(l.length > 2 && lineKm(l) > 0.15 && lineKm(l) < 0.3, `${l.length} ${lineKm(l)}`);
});
test("Umsteigen am Niesen: beide Bahnen hintereinander", () => {
  const L = ["Mülenen - Schwandegg", "Schwandegg - Niesen Kulm"].map((n) => decodePolyline(FUNI.find((f) => f[0] === n)[1], 5));
  const E = L.map((l) => [l[0], l.at(-1)]), mid = E[0].find((c) => E[1].some((d) => dist(c, d) < 0.2)), lo = E[0].find((c) => c !== mid), hi = E[1].reduce((a, b) => (dist(a, mid) > dist(b, mid) ? a : b));
  const l = lineOf(T("GB", [lo, mid, hi])); assert.ok(l.length > 10); assert.ok(lineKm(l) > 2.9 && lineKm(l) < 3.4, lineKm(l));
});
test("Luftseilbahn, Ausland und andere Verkehrsmittel bleiben unverändert", () => {
  const F = [[47.31318, 8.52004], [47.31014, 8.50741]]; assert.deepEqual(lineOf(T("GB", F)), F); // Adliswil–Felsenegg
  const P = [[47.02882, 9.43221], [47.00249, 9.42044]]; assert.deepEqual(lineOf(T("GB", P)), P); // Pizol
  assert.deepEqual(lineOf(T("B", MONTANA)), MONTANA); // Bus auf der gleichen Verbindung
  const r = [...MONTANA, [1, 1]]; assert.equal(lineOf(T("GB", MONTANA, { route: r })), r); // eigene Strecke gewinnt
  assert.deepEqual(lineOf({}), []); assert.equal(funiPart([0, 0], [1, 1]), null);
});
test("Position unterwegs liegt auf dem Verlauf", () => {
  const t = { ...T("GB", MONTANA), dep: "2026-12-26T16:00:00Z", arr: "2026-12-26T16:12:00Z" }, p = positionOf(t, Date.parse("2026-12-26T16:06:00Z"));
  const near = Math.min(...lineOf(t).map((c) => dist(c, p))); assert.ok(near < 0.2, near);
});
test("Jede Bahn hat einen sauberen Verlauf in der Schweiz", () => {
  assert.ok(FUNI.length > 50);
  for (const [n, p] of FUNI) { const l = decodePolyline(p, 5); assert.ok(l.length > 1 && lineKm(l) > 0.09 && lineKm(l) < 5 && l.every(([a, b]) => a > 45.8 && a < 47.9 && b > 5.9 && b < 10.6), n); }
});
