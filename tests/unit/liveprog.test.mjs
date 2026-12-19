import test from "node:test";
import assert from "node:assert/strict";
import { liveProgress, fillDelays, pointAt } from "../../js/lib/liveprog.js";

const T0 = Date.parse("2026-12-19T10:00:00Z"), at = (m) => new Date(T0 + m * 6e4).toISOString(), now = (m) => T0 + m * 6e4;
// Linie Süd → Nord (0.01° ≈ 1.11 km), Halte A (0'), B (10', bei 2/3), C (15')
const line = Array.from({ length: 31 }, (_, i) => [47 + i * 0.01, 8.5]);
const stops = [{ n: "A", c: [47, 8.5], t: at(0) }, { n: "B", c: [47.2, 8.5], t: at(10) }, { n: "C", c: [47.3, 8.5], t: at(15) }];
const base = { line, stops, dep: at(0), arr: at(15) };

test("fillDelays: Lücken mit der letzten bekannten, vorne mit der ersten", () => {
  assert.deepEqual(fillDelays([null, 3, null, 5, null], 5), [3, 3, 3, 5, 5]);
  assert.deepEqual(fillDelays([], 3), [0, 0, 0]);
});

test("liveProgress: zwischen Halten nach Zeit, nächster Halt richtig", () => {
  const r = liveProgress({ ...base, delays: [], now: now(5) });
  assert.equal(r.status, "running"); assert.equal(r.next, 1); assert.equal(r.src, "plan");
  assert.ok(Math.abs(r.km - r.stopKm[1] / 2) < 0.05, String(r.km));
  assert.equal(liveProgress({ ...base, delays: [], now: now(12) }).next, 2);
  assert.equal(liveProgress({ ...base, delays: [], now: now(-3) }).status, "before");
  assert.equal(liveProgress({ ...base, delays: [], now: now(16) }).status, "arrived");
});

test("liveProgress: Verspätung pro Halt (Abfahrt pünktlich, unterwegs +4')", () => {
  const r = liveProgress({ ...base, delays: [0, 4, 4], now: now(12) });
  assert.equal(r.next, 1, "B kommt erst um 14'"); assert.equal(r.eta[1], now(14)); assert.equal(r.eta[0], now(0));
});

test("liveProgress: GPS schlägt den Fahrplan", () => {
  const r = liveProgress({ ...base, delays: [], now: now(5), gps: { lat: 47.25, lon: 8.501, acc: 20, at: now(4.5) } });
  assert.equal(r.src, "gps"); assert.equal(r.next, 2); assert.ok(Math.abs(r.km - 0.25 * 111.2) < 0.5, String(r.km));
  const old = liveProgress({ ...base, delays: [], now: now(5), gps: { lat: 47.25, lon: 8.5, acc: 20, at: now(0) } });
  assert.equal(old.src, "plan", "alter Standort zählt nicht");
  const far = liveProgress({ ...base, delays: [], now: now(5), gps: { lat: 47.25, lon: 8.6, acc: 20, at: now(5) } });
  assert.equal(far.src, "plan", "weit weg von der Linie zählt nicht");
});

test("pointAt: Punkt bei km", () => {
  const p = pointAt(line, 0.5 * 111.2 * 0.3);
  assert.ok(Math.abs(p[0] - 47.15) < 0.002, String(p));
});
