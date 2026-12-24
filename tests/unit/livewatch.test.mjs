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

import { connWatch } from "../../supabase/functions/live-push/watch.js";
test("Anschluss-Wächter: Umsteigezeit des Bahnhofs zählt", () => {
  const um = { min: { 7: "zurichhb" }, perron: { zurichhb: "33/34" } }, t = { arr: at(30), to_station: "Zürich HB" }, n = { id: 9, dep: at(40), category: "IR", train: "36", to_station: "Basel SBB", from_station: "Zürich HB" };
  const o = { t, n, um, ae: T + 34 * 6e4, de: T + 40 * 6e4, now: T + 6e5 };
  const r = connWatch({ ...o, plB: "33", plA: "7" }); assert.equal(r.conn.s, "knapp"); assert.match(r.msgs[0].body, /Noch 6 Min\..*üblich sind 7/);
  assert.equal(connWatch({ ...o, plB: "33", plA: "34" }).conn.s, "ok"); assert.equal(connWatch({ ...o, um: null, plB: "33", plA: "7" }).conn.s, "ok");
});
test("Anschluss-Wächter: knapp, weg mit Alternative, wieder sicher", () => {
  const t = { arr: at(30) }, n = { id: 9, dep: at(34), category: "IR", train: "36", to_station: "Basel SBB", from_station: "Zürich HB" };
  const ms = (m) => T + m * 6e4;
  let r = connWatch({ t, n, ae: ms(30), de: ms(34), prev: null, now: ms(10) });
  assert.equal(r.conn.s, "ok"); assert.deepEqual(r.msgs, []);
  r = connWatch({ t, n, ae: ms(32), de: ms(34), plB: "3", plA: "7", prev: r.conn, now: ms(11) });
  assert.equal(r.msgs[0].title, "Anschluss knapp: IR 36 nach Basel SBB"); assert.match(r.msgs[0].body, /2 Min\..*Gleis 3 → 7/);
  r = connWatch({ t, n, ae: ms(34), de: ms(34), prev: r.conn, alts: ["IC 5 18:16, Gleis 7"], now: ms(12) });
  assert.equal(r.msgs[0].title, "Anschluss weg: IR 36 nach Basel SBB"); assert.match(r.msgs[0].body, /IC 5 18:16/);
  r = connWatch({ t, n, ae: ms(34), de: ms(34), prev: r.conn, now: ms(13) });
  assert.deepEqual(r.msgs, []);
  r = connWatch({ t, n, ae: ms(30), de: ms(36), prev: r.conn, now: ms(14) });
  assert.equal(r.msgs[0].title, "Anschluss wieder sicher: IR 36 nach Basel SBB");
  // Geplant nur 2 Min. (gleicher Perron): bleibt ok, solange es nicht schlechter wird
  assert.equal(connWatch({ t, n: { ...n, dep: at(32) }, ae: ms(30), de: ms(32), now: ms(10) }).conn.s, "ok");
});

import { tickerOf } from "../../supabase/functions/live-push/watch.js";
test("Live-Mitteilung: vor Abfahrt, unterwegs, angekommen", () => {
  const tr = { ...trip, category: "S", train: "7" };
  assert.equal(tickerOf(tr, live(0), T - 20 * 6e4), null);
  const b = tickerOf(tr, live(0), T - 5 * 6e4);
  assert.equal(b.title, "S 7 → Zürich HB"); assert.match(b.body, /^Abfahrt \d\d:\d\d ab Rapperswil, Gleis 1 · Ankunft/);
  const r = tickerOf(tr, live(4), T + 10 * 6e4);
  assert.match(r.body, /^Nächster Halt Meilen \d\d:\d\d \(\+4'\) · Gleis 1 · Ankunft Zürich HB \d\d:\d\d \(\+4'\)$/);
  assert.match(tickerOf(tr, live(4), T + 25 * 6e4).body, /^Nächster Halt Zürich HB \d\d:\d\d \(\+4'\) · Gleis 1$/);
  assert.match(tickerOf(tr, live(4), T + 36 * 6e4).body, /^Angekommen in Zürich HB \d\d:\d\d \(\+4'\)$/);
  assert.equal(tickerOf(tr, live(4), T + 60 * 6e4), null);
});

import { lineText } from "../../supabase/functions/live-push/watch.js";
test("live-push: Linie wie in der App (details.line, keine Zugnummer)", () => {
  assert.equal(lineText({ category: "S", train: "18566", details: { line: "7" } }), "S 7");
  assert.equal(lineText({ category: "S", train: "S 7" }), "S 7");
  assert.equal(lineText({ category: "S", train: "18566" }), "S");
  assert.equal(lineText({ category: "B", train: "880" }), "B 880");
  assert.equal(lineText({ category: "EC", train: "164" }), "EC 164");
  assert.equal(lineText({}), "");
});

import { joinLive } from "../../supabase/functions/live-push/joinlive.js";
test("live-push: Verspätung und Ankunft auch nach dem Trennbahnhof (details.ojp2)", () => {
  const t = { from_station: "Bern", to_station: "Brig", category: "RE", details: { line: "1" }, stops: [{ n: "Bern" }, { n: "Spiez" }, { n: "Brig" }], dep: at(0), arr: at(90) };
  const a = { cancelled: false, calls: [call("Bern", 0), call("Spiez", 30, 0, { dep: null, depEst: null })], situations: [] };
  const b = (l, o) => ({ cancelled: false, calls: [call("Spiez", 32, l, { arr: null, arrEst: null }), call("Brig", 90, l, o)], situations: [] });
  assert.equal(tickerOf(t, a, T + 40 * 6e4), null); // nur der erste Teil: Ziel unbekannt
  let r = liveEvents(t, joinLive(a, b(0)), null, T + 5 * 6e4);
  assert.equal(r.state.hasB, true); assert.deepEqual(r.msgs, []);
  const L = joinLive(a, b(6, { quay: "4", quayPlan: "3" })); r = liveEvents(t, L, r.state, T + 40 * 6e4);
  assert.deepEqual(r.msgs.map((m) => m.kind).sort(), ["delay", "platform"]);
  assert.match(tickerOf(t, L, T + 40 * 6e4).body, /Nächster Halt Brig .*\(\+6'\)/);
  r = liveEvents(t, L, r.state, T + 94 * 6e4); assert.deepEqual(r.msgs.map((m) => m.kind), ["near"]);
  assert.equal(joinLive(null, b(0)), null);
});

import { abroadOf, callsFromTr, trDue } from "../../supabase/functions/live-push/abroad.js";
test("live-push im Ausland: Transitous wie OJP, Ortszeit des Halts, selten fragen", () => {
  const stop = (name, lat, m, l, o) => ({ name, lat, lon: 16, scheduledArrival: at(m), arrival: at(m + l), scheduledDeparture: at(m), departure: at(m + l), scheduledTrack: "3", track: "3", ...o });
  const data = (l, o) => ({ legs: [{ realTime: true, cancelled: false, from: stop("Start", 47, -20, 0), intermediateStops: [stop("Wien Meidling Bahnhof", 48.17, 0, 0), stop("Mitte", 48.5, 15, l)], to: stop("London", 51, 30, l, o) }] });
  const t = { from_station: "Wien Meidling", to_station: "London", stops: [{ n: "Wien Meidling", c: [48.17, 16] }, { n: "Mitte", c: [48.5, 16] }, { n: "London", c: [51, 16], z: "Europe/London" }], dep: at(0), arr: at(30), details: { tr: { trip: "x" } } };
  const r = liveEvents(t, callsFromTr(data(6, { track: "5" }), t.stops), null, T + 5 * 6e4);
  assert.deepEqual(r.msgs.map((m) => [m.kind, m.body]), [["platform", "Ankunft neu auf Gleis 5 (statt 3)."], ["delay", "Ankunft London 10:36 (statt 10:30)."]]);
  assert.match(tickerOf(t, callsFromTr(data(6), t.stops), T + 5 * 6e4).body, /^Nächster Halt Mitte 11:21 \(\+6'\) · Gleis 3 · Ankunft London 10:36/);
  const plan = data(6); plan.legs[0].realTime = false; assert.equal(liveEvents(t, callsFromTr(plan, t.stops), null, T).state.liveB, false);
  assert.equal(callsFromTr(data(0), [{ n: "Bern", c: [46.9, 7.4] }, t.stops[2]]), null); assert.equal(callsFromTr(null, t.stops), null);
  assert.equal(abroadOf(t), "x"); assert.equal(abroadOf({ details: { ojp: { j: "a" }, tr: { trip: "x" } }, stops: [{ c: [46.9, 7.4] }] }), ""); assert.equal(abroadOf({ details: { ojp: { j: "a" }, tr: { trip: "x" } }, stops: [{ c: [48.2, 16] }] }), "x"); assert.equal(abroadOf({ details: {} }), "");
  assert.equal(trDue(null, 0, T), true); assert.equal(trDue({ ae: T + 30 * 6e4 }, T - 6e4, T), false); assert.equal(trDue({ ae: T + 30 * 6e4 }, T - 3 * 6e4, T), true); assert.equal(trDue({ ae: T + 5 * 6e4 }, T - 6e4, T), true);
});
