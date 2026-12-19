import { test } from "node:test";
import assert from "node:assert/strict";
import { liveEvents } from "../../supabase/functions/live-push/watch.js";

const T = Date.parse("2026-12-19T10:00:00Z"), at = (m) => new Date(T + m * 6e4).toISOString();
const trip = { from_station: "Rapperswil", to_station: "Zürich HB", stops: [{ n: "Rapperswil" }, { n: "Meilen" }, { n: "Zürich HB" }], dep: at(0), arr: at(30) };
const call = (name, m, late = 0, o = {}) => ({ name, arr: at(m), arrEst: at(m + late), dep: at(m), depEst: at(m + late), quay: "1", quayPlan: "1", notServiced: false, ...o });
const live = (late, o = {}) => ({ cancelled: false, calls: [call("Rapperswil", 0, 0, o.A), call("Meilen", 15, late), call("Zürich HB", 30, late, o.B)], situations: [] });

test("Verspätung: ab 3 Min. melden, dann erst bei weiterer Änderung", () => {
  let r = liveEvents(trip, live(2), null, T - 5 * 6e4);
  assert.deepEqual(r.msgs, []);
  r = liveEvents(trip, live(4), r.state, T + 6e4);
  assert.deepEqual(r.msgs.map((m) => m.title), ["+4' Verspätung"]);
  r = liveEvents(trip, live(5), r.state, T + 2 * 6e4);
  assert.deepEqual(r.msgs, []);
  r = liveEvents(trip, live(0), r.state, T + 3 * 6e4);
  assert.deepEqual(r.msgs.map((m) => m.title), ["Wieder pünktlich"]);
});
test("Gleisänderung, Ausfall und «gleich da» je einmal", () => {
  let r = liveEvents(trip, live(0, { A: { quay: "3", quayPlan: "2" }, B: { notServiced: true } }), null, T - 10 * 6e4);
  assert.deepEqual(r.msgs.map((m) => m.kind).sort(), ["gone", "platform"]);
  r = liveEvents(trip, live(0, { A: { quay: "3", quayPlan: "2" }, B: { notServiced: true } }), r.state, T - 9 * 6e4);
  assert.deepEqual(r.msgs, []);
  let s = liveEvents(trip, live(0), null, T + 27 * 6e4);
  assert.deepEqual(s.msgs.map((m) => m.kind), ["near"]);
  s = liveEvents(trip, live(0), s.state, T + 28 * 6e4);
  assert.deepEqual(s.msgs, []);
  const c = liveEvents(trip, { ...live(0), cancelled: true }, null, T);
  assert.deepEqual(c.msgs.map((m) => m.kind), ["cancel"]);
  assert.equal(liveEvents(trip, live(0), null, T + 40 * 6e4).state.done, true);
});
