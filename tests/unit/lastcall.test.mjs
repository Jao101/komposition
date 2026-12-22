import test from "node:test";
import assert from "node:assert/strict";
import { LAST, lastOf, lastChance } from "../../js/lib/lastcall.js";
import { CARDS } from "../../js/lib/album.js";

test("Letzte Chance: jede Baureihe gibt es im Album, einmal, mit Ort, Grund und Quelle", () => {
  const keys = new Set(CARDS.map((c) => c.key));
  assert.equal(new Set(LAST.map((x) => x.key)).size, LAST.length);
  for (const x of LAST) { assert.ok(keys.has(x.key), x.key); assert.ok(x.where && x.why && /^https:\/\//.test(x.src[1]), x.key); assert.ok(typeof x.end === "string" || x.when, x.key); }
});
test("Letzte Chance: Countdown, letzter Tag, danach weg aus der Liste", () => {
  const k = "ab-rheineck-walzenhausen-bdeh-1-2";
  assert.equal(lastOf(k, "2026-12-22").when, "Letzte Fahrt am 7. März 2027 (noch 75 Tage)");
  assert.match(lastOf(k, "2027-03-06").when, /\(morgen\)$/); assert.match(lastOf(k, "2027-03-07").when, /\(heute\)$/);
  assert.equal(lastOf(k, "2027-03-08").when, "fuhr am 7. März 2027 zum letzten Mal");
  assert.equal(lastChance(CARDS, "2027-03-07")[0].card.key, k); assert.ok(!lastChance(CARDS, "2027-03-08").some((x) => x.card.key === k));
  assert.equal(lastOf("sbb-giruno-rabe-501", "2026-12-22"), null);
});
test("Letzte Chance: nach Dringlichkeit, bald heisst in vier Jahren", () => {
  const L = lastChance(CARDS, "2026-12-22"), y = L.map((x) => +String(x.last.end).slice(0, 4));
  assert.deepEqual(y, [...y].sort((a, b) => a - b)); assert.equal(L.length, LAST.length);
  assert.ok(L.find((x) => x.card.key === "fb-be-8-8").last.soon); assert.ok(!L.find((x) => x.card.key === "sbb-domino-rbde-560").last.soon);
});
