import { test } from "node:test";
import assert from "node:assert/strict";
import { boardRow } from "../../js/lib/board.js";

test("Abfahrtstafel-Zeile: Gleisänderung aus OJP und opendata, Ausfall, Auslastung", () => {
  const ojp = boardRow({ cancelled: true, stop: { departure: "2026-12-19T10:00:00Z", platform: "7", platformPlan: "5", delay: 3, prognosis: {} } });
  assert.deepEqual([ojp.plat, ojp.platOld, ojp.delay, ojp.cancelled], ["7", "5", 3, true]);
  assert.equal(ojp.dep, Date.parse("2026-12-19T10:03:00Z"));
  const od = boardRow({ stop: { departure: "2026-12-19T10:00:00Z", platform: "3", delay: 0, prognosis: { platform: "4", capacity2nd: 2 } } });
  assert.deepEqual([od.plat, od.platOld, od.load], ["4", "3", 2]);
  const same = boardRow({ stop: { departure: "2026-12-19T10:00:00Z", platform: "3", platformPlan: "3" } });
  assert.equal(same.platOld, null);
});
