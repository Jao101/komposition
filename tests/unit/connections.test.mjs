import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionsAt } from "../../js/lib/connections.js";

const T = Date.parse("2026-12-19T10:00:00Z"), at = (m) => new Date(T + m * 6e4).toISOString();
const j = (name, m, delay = 0) => ({ name, to: "X", stop: { departure: at(m), delay } });

test("Anschlüsse: erreichbar, knapp, weg nach echter Ankunft", () => {
  const board = [j("IC 1", 1), j("S 7", 3), j("IR 36", 8), j("RE 9", 0, 6), j("S 9", 200)];
  const r = connectionsAt(board, { arr: T, now: T - 10 * 6e4 });
  assert.deepEqual(r.map((c) => [c.j.name, c.state]), [["IC 1", "weg"], ["S 7", "knapp"], ["RE 9", "ok"], ["IR 36", "ok"]]);
});
test("Anschlüsse: eigener Zug und abgefahrene weg", () => {
  const board = [j("S 7", 2), j("S 5", -3), j("S 8", 6)];
  const r = connectionsAt(board, { arr: T, train: "7", now: T });
  assert.deepEqual(r.map((c) => c.j.name), ["S 8"]);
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
