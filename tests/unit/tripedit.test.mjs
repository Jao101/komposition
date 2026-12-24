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

test("Abfahrten der Zwischenhalte: Einstieg nimmt die Abfahrt, Ausstieg die Ankunft, Verschieben nimmt beide mit", () => {
  const L = [{ n: "A", t: "2026-12-18T08:00:00.000Z" }, { n: "B", t: "2026-12-18T08:10:00.000Z", ab: "2026-12-18T08:12:00.000Z" }, { n: "C", t: "2026-12-18T08:20:00.000Z", ab: "2026-12-18T08:21:00.000Z" }, { n: "D", t: "2026-12-18T08:30:00.000Z", ab: "2026-12-18T08:33:00.000Z" }, { n: "E", t: "2026-12-18T08:40:00.000Z" }];
  assert.deepEqual(sliceStops(L, "B", "D"), [{ n: "B", t: L[1].ab }, L[2], { n: "D", t: L[3].t }]);
  const r = applyTimes({ traveled_on: "2026-12-18", dep: L[0].t, stops: L }, { date: "2026-12-18", dep: "10:00", arr: "10:40" }); assert.equal(r.stops[1].ab, "2026-12-18T09:12:00.000Z"); assert.equal("ab" in r.stops[4], false);
});

test("applyTimes: Nacht der Zeitumstellung, Halte nach der Uhr", () => {
  const t = { traveled_on: "2026-10-23", dep: "2026-10-23T21:30:20.000Z", stops: [{ n: "A", t: "2026-10-23T21:30:20.000Z" }, { n: "B", t: "2026-10-23T22:30:00.000Z", ab: "2026-10-23T22:35:00.000Z" }, { n: "C", t: "2026-10-24T03:00:00.000Z" }] }; // 23:30, 00:30, 05:00
  const r = applyTimes(t, { date: "2026-10-24", dep: "23:30", arr: "05:00" }); // Winterzeit ab 3 Uhr
  assert.equal(r.arr, "2026-10-25T04:00:00.000Z"); assert.equal(r.stops[2].t, "2026-10-25T03:59:40.000Z"); assert.equal(r.stops[1].ab, "2026-10-24T22:34:40.000Z"); assert.equal(r.stops[0].t, r.dep);
  const s = applyTimes(t, { date: "2027-03-27", dep: "23:30", arr: "05:00" }); // Sommerzeit ab 2 Uhr
  assert.equal(s.arr, "2027-03-28T03:00:00.000Z"); assert.equal(s.stops[2].t, "2027-03-28T02:59:40.000Z");
  const same = applyTimes(t, { date: "2026-10-22", dep: "23:30", arr: "05:00" }); assert.equal(same.stops[2].t, "2026-10-23T02:59:40.000Z"); // normale Nacht wie bisher
});
