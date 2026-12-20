import test from "node:test";
import assert from "node:assert/strict";
import { sameRide, ridesWith, sharedPart, vehicleWord } from "../../js/lib/together.js";

const t = (o) => ({ id: 1, user_id: "a", train: "880", category: "B", traveled_on: "2026-12-19", dep: "2026-12-19T06:57:00Z", arr: "2026-12-19T07:10:00Z", from_station: "Bubikon, Dorf", to_station: "Hombrechtikon, Niderfeld", is_private: false, stops: [], ...o });

test("Zusammen: gleiche Linie zu anderer Zeit zählt nicht", () => {
  assert.ok(sameRide(t(), t({ id: 2, user_id: "b", dep: "2026-12-19T07:05:00Z", arr: "2026-12-19T07:20:00Z" })), "überschneidet sich");
  assert.ok(!sameRide(t(), t({ id: 2, user_id: "b", dep: "2026-12-19T09:57:00Z", arr: "2026-12-19T10:10:00Z" })), "späterer Bus 880");
  assert.ok(!sameRide(t(), t({ id: 2, user_id: "b", traveled_on: "2026-12-18" })), "anderer Tag");
  assert.ok(!sameRide(t({ category: "IC", train: "1" }), t({ id: 2, user_id: "b", category: "T", train: "1" })), "Tram 1 ist nicht IC 1");
  assert.ok(sameRide(t({ category: "ic" }), t({ id: 2, category: "IC" })), "Gross-/Kleinschreibung egal");
});
test("Zusammen: ohne Zeiten nur bei gleicher Strecke", () => {
  const n = { dep: null, arr: null };
  assert.ok(sameRide(t(n), t({ ...n, id: 2 })));
  assert.ok(!sameRide(t(n), t({ ...n, id: 2, to_station: "Rüti ZH" })));
});
test("Zusammen: eigene und private Fahrten zählen nicht", () => {
  const me = t(), L = [me, t({ id: 2, user_id: "a" }), t({ id: 3, user_id: "b", is_private: true }), t({ id: 4, user_id: "c" })];
  assert.deepEqual(ridesWith(me, L).map((x) => x.id), [4]);
});
test("Zusammen: gemeinsames Teilstück und Wort", () => {
  const s = (...n) => n.map((x) => ({ n: x }));
  assert.deepEqual(sharedPart({ stops: s("Zürich HB", "Sargans", "Buchs SG") }, { stops: s("Zürich HB", "Sargans") }), { from: "Zürich HB", to: "Sargans" });
  assert.equal(sharedPart({ stops: s("A", "B") }, { stops: s("C", "D") }), null);
  assert.equal(vehicleWord({ category: "B" }), "Bus"); assert.equal(vehicleWord({ category: "IC" }), "Zug"); assert.equal(vehicleWord({ category: "BAT" }), "Schiff");
});

test("groupRides: gleiches Fahrzeug in eine Gruppe, eigene Fahrt vorne, private anderer bleiben allein", async () => {
  const { groupRides, groupMain } = await import("../../js/lib/together.js");
  const r = (id, user_id, o = {}) => ({ id, user_id, train: "775", category: "IC", traveled_on: "2026-12-20", dep: "2026-12-20T13:07:00Z", arr: "2026-12-20T14:00:00Z", from_station: "Basel SBB", to_station: "Zürich HB", ...o });
  const T = [r(141, "b"), r(140, "me"), r(9, "c", { is_private: true }), r(8, "d", { train: "776" }), r(7, "e", { dep: "2026-12-20T18:07:00Z", arr: "2026-12-20T19:00:00Z" })];
  const G = groupRides(T, "me");
  assert.deepEqual(G.map((g) => g.map((t) => t.id)), [[141, 140], [9], [8], [7]]);
  assert.equal(groupMain(G[0], "me").id, 140);
});
