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

import { nextTrip, connStatus } from "../../js/lib/connections.js";
test("Folgefahrt finden und Zustand", () => {
  const t = { id: 1, user_id: "u", to_station: "Zürich HB", arr: at(30) };
  const a = { id: 2, user_id: "u", from_station: "Zürich HB", dep: at(40) }, b = { id: 3, user_id: "u", from_station: "Zuerich HB", dep: at(36), previous_id: 1 };
  assert.equal(nextTrip(t, [t, a, b]).id, 3);
  assert.equal(nextTrip(t, [t, a]).id, 2);
  assert.equal(nextTrip(t, [t, { ...a, user_id: "x" }]), null);
  assert.equal(connStatus(3, 3), "ok"); assert.equal(connStatus(3, 6), "knapp"); assert.equal(connStatus(1, 4), "weg"); assert.equal(connStatus(7, 9), "ok");
});
