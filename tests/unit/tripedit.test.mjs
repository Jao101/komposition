import test from "node:test";
import assert from "node:assert/strict";
import { zonedIso, sliceStops, applyTimes, timeOf, dateOf } from "../../js/lib/tripedit.js";

test("zonedIso: Ortszeit → UTC, auch mit Sommerzeit und anderer Zeitzone", () => {
  assert.equal(zonedIso("2026-12-20", "14:05"), "2026-12-20T13:05:00.000Z");
  assert.equal(zonedIso("2026-07-01", "08:00"), "2026-07-01T06:00:00.000Z");
  assert.equal(zonedIso("2026-03-29", "03:30"), "2026-03-29T01:30:00.000Z"); // Tag der Umstellung
  assert.equal(zonedIso("2026-12-20", "9:00", "Europe/London"), "2026-12-20T09:00:00.000Z");
  assert.equal(zonedIso("", "10:00"), null); assert.equal(zonedIso("2026-12-20", ""), null);
});

test("sliceStops: früher ausgestiegen → Teilstück, fremder Bahnhof → null", () => {
  const L = [{ n: "Rapperswil", t: "a" }, { c: [1, 2] }, { n: "Pfäffikon SZ", t: "b" }, { n: "Zürich HB", t: "c" }];
  assert.deepEqual(sliceStops(L, "Rapperswil", "pfaffikon sz"), L.slice(0, 3));
  assert.equal(sliceStops(L, "Rapperswil", "Bern"), null);
  assert.equal(sliceStops(L, "Zürich HB", "Rapperswil"), null);
  assert.equal(sliceStops(null, "a", "b"), null);
});

test("applyTimes: neues Datum, Ankunft nach Mitternacht, Halte verschoben", () => {
  const t = { traveled_on: "2026-12-19", dep: "2026-12-19T22:00:00Z", arr: "2026-12-19T22:30:00Z",
    stops: [{ n: "A", t: "2026-12-19T22:00:00Z" }, { n: "B", t: "2026-12-19T22:30:00Z" }] };
  const r = applyTimes(t, { date: "2026-12-18", dep: "23:00", arr: "00:20" });
  assert.equal(r.traveled_on, "2026-12-18"); assert.equal(r.dep, "2026-12-18T22:00:00.000Z"); assert.equal(r.arr, "2026-12-18T23:20:00.000Z");
  assert.equal(r.stops[1].t, "2026-12-18T22:30:00.000Z");
  const n = applyTimes({ traveled_on: "2026-12-01", stops: [] }, { date: "2026-12-02", dep: "", arr: "" });
  assert.deepEqual([n.traveled_on, n.dep, n.arr], ["2026-12-02", null, null]);
  assert.equal(timeOf("2026-12-19T22:00:00Z"), "23:00"); assert.equal(timeOf(null), "");
  assert.equal(dateOf({ dep: "2026-12-19T23:30:00Z" }), "2026-12-20");
});
