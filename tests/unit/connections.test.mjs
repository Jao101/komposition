import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionsAt } from "../../js/lib/connections.js";

const T = Date.parse("2026-12-19T10:00:00Z"), at = (m) => new Date(T + m * 6e4).toISOString();
const j = (name, m, delay = 0) => ({ name, to: "X", stop: { departure: at(m), delay } });

test("Anschlüsse: erreichbar oder knapp nach echter Ankunft, was weg ist, erscheint nicht", () => {
  const board = [j("IC 1", 1), j("S 7", 3), j("IR 36", 8), j("RE 9", 0, 6), j("S 9", 200)];
  const r = connectionsAt(board, { arr: T, now: T - 10 * 6e4 });
  assert.deepEqual(r.map((c) => [c.j.name, c.state]), [["S 7", "knapp"], ["RE 9", "ok"], ["IR 36", "ok"]]);
});
test("Anschlüsse: eigener Zug und abgefahrene weg", () => {
  const board = [j("S 7", 2), j("S 5", -3), j("S 8", 6)];
  const r = connectionsAt(board, { arr: T, train: "7", now: T });
  assert.deepEqual(r.map((c) => c.j.name), ["S 8"]);
});

test("Grosser Bahnhof: Züge kurz vor und nach der Ankunft verdrängen die erreichbaren nicht; übliche Ziele erkannt", () => {
  const S = (name, m, ...n) => ({ ...j(name, m), passList: [{ station: { name: "Zürich HB" } }, ...n.map((x) => ({ station: { name: x } }))] });
  const board = [...[-1, 0, 0, 1, 1, 1, 1].map((m, i) => j("IC " + (20 + i), m)), S("S 15", 4, "Uster", "Rapperswil SG"), S("S 14", 6, "Hinwil"), { ...S("S 5", 7, "Rapperswil SG"), cancelled: true }];
  const r = connectionsAt(board, { arr: T, now: T - 20 * 6e4, usual: ["Rapperswil SG"] }); assert.deepEqual(r.map((c) => [c.j.name, c.state, c.fav]), [["S 15", "knapp", "Rapperswil SG"], ["S 14", "ok", ""]]); assert.equal(new Set(r.map((c) => c.key)).size, 2);
});

import { needMin, needTrip, samePerron } from "../../js/lib/connections.js";
import { readFileSync } from "node:fs";
test("Umsteigezeit nach Bahnhof und Gleis (echte Tabelle)", () => {
  const um = JSON.parse(readFileSync("data/umsteig.json", "utf8")), z = "Zürich HB";
  assert.equal(needMin(um, z), 7); assert.equal(needMin(um, z, "33", "7"), 7); assert.equal(needMin(um, z, "33", "34"), 2); assert.equal(needMin(um, z, "41/42", "42"), 2); assert.equal(needMin(um, z, "5A-C", "4"), 2);
  assert.equal(needMin(um, "Winterthur", "3", "4"), 3); assert.equal(needMin(um, "Bern"), 6); assert.equal(needMin(um, "Bubikon", "2", "3"), 2);
  assert.equal(needMin(um, "Lausanne", "1", "7"), 5, "unglaubwürdige Gruppe zählt nicht"); assert.equal(needMin(um, "Irgendwo"), 5); assert.equal(needMin(null, z, "33", "7"), 5);
  assert.equal(samePerron(um, z, "", "7"), false);
  assert.equal(needTrip(um, { to_station: "Rüti ZH, Bahnhof" }, { from_station: "Rüti ZH" }, "2", "2"), 2, "Bus → Bahnhof: Fussweg, Gleise nicht vergleichen");
  const b = (name, m, platform) => ({ ...j(name, m), stop: { departure: at(m), delay: 0, platform } });
  const r = connectionsAt([b("S 1", 3, "7"), b("S 2", 3, "34"), b("S 3", 4, "7"), b("S 4", 7, "7")], { arr: T, now: T, data: um, station: z, track: "33" });
  assert.deepEqual(r.map((c) => [c.j.name, c.state, c.same]), [["S 2", "ok", true], ["S 3", "knapp", false], ["S 4", "ok", false]]);
  assert.equal(connStatus(6, 9, 7), "knapp"); assert.equal(connStatus(4, 4, 7), "ok"); assert.equal(connStatus(2, 9, 7), "knapp"); assert.equal(connStatus(1, 9, 7), "weg");
});

import { walkTo } from "../../js/lib/connections.js";
test("Fussweg von der Haltestelle zum Bahnhof (echte Tabelle)", () => {
  const um = JSON.parse(readFileSync("data/umsteig.json", "utf8"));
  assert.deepEqual(walkTo(um, "Rüti ZH, Bahnhof"), { id: "8503121", name: "Rüti ZH", min: 2 });
  assert.equal(walkTo(um, "Bubikon, Bahnhof").name, "Bubikon"); assert.equal(walkTo(um, "Rapperswil SG, Bahnhof").min, 4); assert.equal(walkTo(um, "Zürich, Bahnhofquai/HB").name, "Zürich HB");
  assert.equal(walkTo(um, "Rüti ZH"), null); assert.equal(walkTo(um, "Bubikon, Dorf"), null); assert.equal(walkTo(null, "Rüti ZH, Bahnhof"), null);
  const r = connectionsAt([j("S 1", 2), j("S 2", 3), j("S 3", 4)], { arr: T, now: T, data: um, station: "Rapperswil SG", walk: 4 });
  assert.deepEqual(r.map((c) => [c.j.name, c.state]), [["S 2", "knapp"], ["S 3", "ok"]]);
  const bus = { id: 1, user_id: "u", to_station: "Rüti ZH, Bahnhof", arr: at(0) }, zug = { id: 2, user_id: "u", from_station: "Rüti ZH", dep: at(6) };
  assert.equal(nextTrip(bus, [bus, zug], um).id, 2); assert.equal(nextTrip(bus, [bus, zug]), null); assert.equal(nextTrip(bus, [bus, { ...zug, from_station: "Bubikon" }], um), null);
});

import { nextTrip, connStatus } from "../../js/lib/connections.js";
test("Folgefahrt finden und Zustand", () => {
  const t = { id: 1, user_id: "u", to_station: "Zürich HB", arr: at(30) };
  const a = { id: 2, user_id: "u", from_station: "Zürich HB", dep: at(40) }, b = { id: 3, user_id: "u", from_station: "Zuerich HB", dep: at(36), previous_id: 1 };
  assert.equal(nextTrip(t, [t, a, b]).id, 3);
  assert.equal(nextTrip(t, [t, a]).id, 2);
  assert.equal(nextTrip(t, [t, { ...a, user_id: "x" }]), null);
  assert.equal(connStatus(3, 3), "ok"); assert.equal(connStatus(3, 6), "knapp"); assert.equal(connStatus(1, 4), "weg"); assert.equal(connStatus(7, 9), "ok");
});
