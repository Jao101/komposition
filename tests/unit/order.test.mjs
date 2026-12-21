import test from "node:test";
import assert from "node:assert/strict";
import { byTime, tripTime } from "../../js/lib/stats.js";

test("byTime: nach Fahrzeit, neueste zuerst; nachgetragene Fahrt am richtigen Platz", () => {
  const T = [
    { id: 5, traveled_on: "2026-12-01", dep: "2026-12-01T07:00:00Z" }, // eben nachgetragen (höchste id), aber alt
    { id: 4, traveled_on: "2026-12-21", dep: "2026-12-21T17:30:00Z" }, // Anschluss
    { id: 3, traveled_on: "2026-12-21", dep: "2026-12-21T17:00:00Z" },
    { id: 2, traveled_on: "2026-12-20" }, // ohne Zeit: Mittag
    { id: 1, traveled_on: "2026-12-20", dep: "2026-12-20T15:00:00Z" },
  ];
  assert.deepEqual(byTime(T).map((t) => t.id), [4, 3, 1, 2, 5]);
  assert.deepEqual(byTime([{ id: 1, traveled_on: "2026-12-20" }, { id: 2, traveled_on: "2026-12-20" }]).map((t) => t.id), [2, 1], "gleiche Zeit: zuletzt erfasste zuerst");
  assert.equal(tripTime({}), 0);
});
