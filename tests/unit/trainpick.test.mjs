import test from "node:test";
import assert from "node:assert/strict";
import { trainsFromPlan, rankTrains, clearStops, withStops, searchTimes } from "../../js/lib/trainpick.js";
import { simplify } from "../../js/lib/transitous.js";
import { summarize } from "../../js/lib/stats.js";
import { sliceStops } from "../../js/lib/tripedit.js";

const enc = (L) => { let s = "", p = [0, 0]; for (const c of L) for (const k of [0, 1]) { const v = Math.round(c[k] * 1e6); let d = v - p[k]; p[k] = v; d = d < 0 ? ~(d << 1) : d << 1; while (d >= 32) { s += String.fromCharCode((32 | (d & 31)) + 63); d >>= 5; } s += String.fromCharCode(d + 63); } return s; };
const a = [47, 8], b = [47, 8.2], line = (h) => Array.from({ length: 21 }, (_, i) => [47 + (i > 5 && i < 15 ? h : 0), 8 + i / 100]);
const P = (n, lon = 8.1) => ({ name: n, lat: 47, lon });
const leg = (name, trip, min, mid, x = {}) => ({ mode: "SUBURBAN", routeShortName: name, tripShortName: trip, duration: min * 60, from: P("A", 8), to: P("B", 8.2), intermediateStops: mid.map((n) => P(n)), legGeometry: { points: enc(line(0.03)), precision: 6 }, ...x });
const plan = (...L) => trainsFromPlan({ itineraries: L.map((l) => ({ legs: [{ mode: "WALK" }, l] })) }, a, b);
const trip = (x = {}) => ({ category: "S", train: "18520", dep: "2026-09-06T04:00:00Z", arr: "2026-09-06T04:26:00Z", km: 20, ...x, details: { line: "5", ...x.details } });

test("trainsFromPlan: nur Direktzüge ab dem richtigen Halt, Doppelte einmal, Linie vereinfacht", () => {
  const l = leg("S5", "18520", 26, ["U"]), L = plan(l, l, leg("S5", "1", 26, ["U"], { from: P("Nachbar", 8.012) }));
  assert.equal(L.length, 1); assert.deepEqual([L[0].cat, L[0].no, L[0].trip, L[0].min], ["S", "5", "18520", 26]);
  assert.deepEqual(L[0].line[0], a); assert.deepEqual(L[0].line.at(-1), b); assert.ok(L[0].line.length < 10); assert.deepEqual(L[0].stops, [{ n: "U", c: [47, 8.1] }]);
  assert.equal(trainsFromPlan({ itineraries: [{ legs: [l, l] }] }, a, b).length, 0);
  assert.deepEqual(simplify([[47, 8], [47, 8.1], [47, 8.2]]), [[47, 8], [47, 8.2]]);
});
test("rankTrains: gleicher Zug vor gleicher Linie vor anderer Gattung", () => {
  const L = plan(leg("IR75", "2110", 26, []), leg("S5", "18530", 26, ["U"]), leg("S5", "18520", 27, ["U"]));
  assert.deepEqual(rankTrains(trip(), L).map((c) => c.trip), ["18520", "18530", "2110"]);
});
test("clearStops: Zugnummer oder einheitliche Linie; sonst nichts ergänzen", () => {
  const n = (L, t = trip()) => clearStops(t, L)?.map((s) => s.n) ?? null;
  assert.deepEqual(n(plan(leg("S5", "18520", 26, ["U", "W"]), leg("S5", "18530", 26, ["U"]))), ["U", "W"]);
  assert.deepEqual(n(plan(leg("S5", "1", 26, ["U"]), leg("S15", "2", 26, ["X"]))), ["U"]);
  assert.equal(n(plan(leg("S5", "1", 26, ["U"]), leg("S5", "2", 26, ["U", "W"]))), null); // zwei Haltemuster
  assert.equal(n(plan(leg("S5", "1", 40, ["U"]))), null); // Fahrzeit passt nicht
  assert.deepEqual(n(plan(leg("S5", "18520", 26, []))), []); // ohne Halt
  const lner = trip({ category: "LNER", train: "GR6500", details: { line: undefined } });
  assert.equal(n(plan(leg("LNER", "GR612000", 26, ["U"])), lner), null); // Linie unbekannt, nur ein Zug
  assert.deepEqual(n(plan(leg("LNER", "GR612000", 26, ["U"]), leg("LNER", "GR614000", 26, ["U"])), lner), ["U"]);
  assert.equal(n(plan(leg("S5", "18520", 26, ["Bahnhof"]))), null); // Name ohne Ort
});
test("Ergänzte Halte zählen nicht in der Statistik; beim Kürzen wird ein gewählter Halt normal", () => {
  const S = withStops([{ n: "A", c: a, t: "x" }, { n: "B", c: b }], [{ n: "U", c: a }, { n: "W", c: a }]);
  assert.deepEqual(S.map((s) => s.x || 0), [0, 1, 1, 0]); assert.equal(S[0].t, "x");
  assert.deepEqual(sliceStops(S, "U", "B").map((s) => s.x || 0), [0, 1, 0]);
  const s = summarize([{ traveled_on: "2026-09-06", stops: S, km: 1, category: "S", vehicle_numbers: [] }]);
  assert.equal(s.stations.length, 2);
});
test("searchTimes: gleiche Ortszeit, ähnlicher Tag, keine Feiertage", () => {
  const now = Date.parse("2026-12-21T12:00:00Z"); // Montag
  assert.deepEqual(searchTimes({ dep: "2026-09-08T04:35:00Z" }, now), ["2026-12-22T05:00:00.000Z", "2026-12-22T10:00:00.000Z"]); // Sommerzeit
  assert.equal(searchTimes({ dep: "2026-11-21T09:00:00Z" }, now)[0].slice(0, 10) > "2026-12-26", true); // Samstag, nicht Stephanstag
  assert.deepEqual(searchTimes({}, now), ["2026-12-22T10:00:00.000Z"]);
});
