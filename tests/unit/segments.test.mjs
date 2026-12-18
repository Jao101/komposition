import test from "node:test";
import assert from "node:assert/strict";
import { pickSegment, join } from "../../supabase/functions/route/segments.js";
const HB = [47.37864, 8.53682], OE = [47.4119, 8.54407];
test("Umweg (5,3 km statt 3,8 km Luftlinie) wird zur Luftlinie", () => {
  const s = pickSegment(HB, OE, { km: 5.33, line: [HB, [47.3837, 8.5208], OE] });
  assert.equal(s.straight, true); assert.deepEqual(s.line, [HB, OE]); assert.ok(s.km > 3.5 && s.km < 4.1);
});
test("normale Strecke bleibt, auch kurze Teilstücke mit etwas Umweg", () => {
  assert.equal(pickSegment(HB, OE, { km: 4.4, line: [HB, [47.39, 8.54], OE] }).straight, false);
  const a = [47.0, 8.0], b = [47.003, 8.0]; // 0,33 km Luftlinie
  assert.equal(pickSegment(a, b, { km: 0.6, line: [a, [47.0015, 8.001], b] }).straight, false);
});
test("kein Ergebnis vom Routing: Luftlinie", () => {
  assert.equal(pickSegment(HB, OE, null).straight, true);
});
test("Teilstücke werden ohne doppelte Punkte verbunden", () => {
  const j = join([{ line: [[1, 1], [2, 2]], km: 1, straight: false }, { line: [[2, 2], [3, 3]], km: 2, straight: true }]);
  assert.deepEqual(j.line, [[1, 1], [2, 2], [3, 3]]); assert.equal(j.km, 3); assert.equal(j.straight, 1);
});
test("Routing-Ausfall wird als «failed» gezählt, gewollte Luftlinie (Umweg) nicht", () => {
  const ok = pickSegment(HB, OE, { km: 4.4, line: [HB, OE] }), detour = pickSegment(HB, OE, { km: 9, line: [HB, OE] }), fail = pickSegment(HB, OE, null);
  assert.equal(detour.failed, undefined); assert.equal(fail.failed, true);
  assert.equal(join([ok, detour, fail]).failed, 1); assert.equal(join([ok, detour, fail]).straight, 2);
});
