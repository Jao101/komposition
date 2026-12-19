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
