import { test } from "node:test";
import assert from "node:assert/strict";
import { boardRow, inMin, nearGroup, mergeBoards, bigMin } from "../../js/lib/board.js";

test("Abfahrtstafel-Zeile: Gleisänderung aus OJP und opendata, Ausfall, Auslastung", () => {
  const ojp = boardRow({ cancelled: true, stop: { departure: "2026-12-19T10:00:00Z", platform: "7", platformPlan: "5", delay: 3, prognosis: {} } });
  assert.deepEqual([ojp.plat, ojp.platOld, ojp.delay, ojp.cancelled], ["7", "5", 3, true]);
  assert.equal(ojp.dep, Date.parse("2026-12-19T10:03:00Z"));
  const od = boardRow({ stop: { departure: "2026-12-19T10:00:00Z", platform: "3", delay: 0, prognosis: { platform: "4", capacity2nd: 2 } } });
  assert.deepEqual([od.plat, od.platOld, od.load], ["4", "3", 2]);
  const same = boardRow({ stop: { departure: "2026-12-19T10:00:00Z", platform: "3", platformPlan: "3" } });
  assert.equal(same.platOld, null);
});

test("Abfahrtstafel: «in X Min.» nur für die nächste Stunde, weg = leer", () => {
  const now = Date.parse("2026-12-19T10:00:00Z");
  assert.equal(inMin(now + 4 * 6e4, now), "in 4 Min.");
  assert.equal(inMin(now + 20e3, now), "jetzt");
  assert.equal(inMin(now - 50e3, now), "jetzt");
  assert.equal(inMin(now - 5 * 6e4, now), "vor 5 Min.", "eben abgefahren");
  assert.equal(inMin(now - 90 * 6e4, now), "");
  assert.equal(inMin(now + 75 * 6e4, now), "");
});

test("nearGroup: nächster Halt und weitere bis 300 m, höchstens 4", () => {
  const s = (id, distance) => ({ id, name: id, distance });
  assert.deepEqual(nearGroup([s("A", 20), s("B", 150), s("C", 310), s("D", 290)]).map((x) => x.id), ["A", "B", "D"]);
  assert.deepEqual(nearGroup([s("A", null), s("B", null)]).map((x) => x.id), ["A"], "ohne Entfernung nur der erste");
  assert.deepEqual(nearGroup([s("A", 900), s("B", 1000)]).map((x) => x.id), ["A"], "der nächste immer, auch weit weg");
  assert.equal(nearGroup([s("A", 1), s("B", 2), s("C", 3), s("D", 4), s("E", 5)]).length, 4);
  assert.deepEqual(nearGroup([]), []);
});
test("mergeBoards: nach Zeit, Halt an jeder Abfahrt, gleiche Fahrt nur einmal", () => {
  const A = { id: "1", name: "Bahnhof" }, B = { id: "2", name: "Bahnhof Süd" };
  const j = (cat, nr, to, t) => ({ category: cat, number: nr, name: cat + nr, to, stop: { departure: `2026-12-21T08:${String(t).padStart(2, "0")}:00+01:00` } });
  const L = mergeBoards([
    { st: A, board: [j("S", "5", "Zug", 3), j("B", "993", "Wald", 10), j("B", "993", "Wald", 20)] },
    { st: B, board: [j("B", "993", "Wald", 12), j("B", "1", "Spital", 1), j("B", "993", "Wald", 30)] },
  ]);
  assert.deepEqual(L.map((x) => `${x.name}@${x.at.id}:${x.stop.departure.slice(14, 16)}`), ["B1@2:01", "S5@1:03", "B993@1:10", "B993@1:20", "B993@2:30"]);
  assert.deepEqual(mergeBoards([{ st: A, board: null }]), []);
});

test("Minuten gross auf der Tafel: bis 59 Minuten, danach zählt die Uhrzeit", () => {
  const f = (min) => bigMin(min * 6e4, 0);
  assert.deepEqual([f(6), f(59), f(0), f(-1), f(-3)], [["6", "Min."], ["59", "Min."], ["jetzt", ""], ["jetzt", ""], ["vor 3", "Min."]]);
  assert.deepEqual([f(60), f(-60)], [null, null]);
});
