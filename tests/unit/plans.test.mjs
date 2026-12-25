import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planFrom, connInfo, matchLeg, nextLeg, activePlan, upcoming, prevTrip, ms, connLate, mergeConns } from "../../js/lib/plans.js";
const eq = assert.deepEqual;

const C = JSON.parse(readFileSync("tests/fixtures/conn-rapperswil-bern.json", "utf8")).connections;

test("planFrom: echte Verbindung Rapperswil → Bern mit Umstieg", () => {
  const p = planFrom(C[0]);
  assert.equal(p.from_station, "Rapperswil SG"); assert.equal(p.to_station, "Bern");
  assert.equal(p.legs.length, 2);
  const [a, b] = p.legs;
  eq([a.category, a.number, a.line, a.name, a.from.n, a.from.id], ["S", "15", "15", "019528", "Rapperswil SG", "8503110"]);
  eq([b.category, b.number, b.name, b.to.n], ["IC", "1", "000710", "Bern"]);
  assert.equal(a.to.n, b.from.n, "Umstieg am selben Bahnhof");
  assert.ok(a.from.c?.length === 2, "Koordinaten");
  assert.equal(ms(p.dep), Date.parse("2026-12-22T07:44:00+01:00"));
  const x = connInfo(C[0]);
  eq([x.min, x.changes], [104, 1]);
  assert.equal(planFrom({ sections: [{ walk: { duration: 5 } }] }), null);
});

const leg = { dep: "2026-12-22T07:44:00+0100", name: "019528", category: "S", number: "15" };
test("matchLeg: gleiche Abfahrt, dann Zugnummer, Linie, Gattung", () => {
  const j = (dep, o) => ({ stop: { departure: dep }, ...o });
  const opendata = j("2026-12-22T07:44:00+0100", { name: "019528", category: "S", number: "15" });
  const ojp = j("2026-12-22T06:44:00Z", { name: "S15", category: "S", number: "15", trainNumber: "19528" });
  const other = j("2026-12-22T07:44:00+0100", { name: "S7", category: "S", number: "7", trainNumber: "18766" });
  assert.equal(matchLeg([other, opendata], leg), opendata);
  assert.equal(matchLeg([other, ojp], leg), ojp, "OJP-Tafel (Zeit in UTC, Zugnummer ohne Nullen)");
  assert.equal(matchLeg([j("2026-12-22T07:45:00+0100", { name: "019528" })], leg), null, "andere Minute");
  const only = j("2026-12-22T07:44:00+0100", { name: "X", category: "B", number: "880" });
  assert.equal(matchLeg([only], leg), only, "einzige Abfahrt zur Zeit");
  const busA = j("2026-12-22T07:44:00+0100", { category: "B", number: "1" }), busB = j("2026-12-22T07:44:00+0100", { category: "B", number: "2" });
  assert.equal(matchLeg([busA, busB], leg), null, "mehrere, keine passt");
  assert.equal(matchLeg([], leg), null);
});

test("nextLeg, activePlan, upcoming, prevTrip", () => {
  const T = Date.parse("2026-12-22T07:00:00+01:00");
  const p = { id: 1, ...planFrom(C[0]) };
  assert.equal(nextLeg(p, T), 0);
  let a = activePlan([p], T);
  eq([a.plan.id, a.i, a.soon], [1, 0, true], "44 Min. vorher: Einchecken");
  assert.equal(activePlan([p], T - 3 * 36e5), null, "mehr als 3 Stunden vorher: noch nicht");
  eq(activePlan([p], T - 2 * 36e5).soon, false, "2 Stunden vorher: sichtbar, noch kein Knopf");
  p.legs[0].trip = 140;
  a = activePlan([p], T);
  eq([a.i, a.leg.category], [1, "IC"], "erster Zug eingecheckt: der zweite");
  assert.equal(prevTrip(p, 1), 140); assert.equal(prevTrip(p, 0), null);
  p.legs[1].trip = 141;
  assert.equal(activePlan([p], T), null, "alles eingecheckt");
  const q = { id: 2, ...planFrom(C[1]) };
  assert.equal(activePlan([q, { id: 1, ...planFrom(C[0]) }], T).plan.id, 1, "die frühere zuerst");
  assert.equal(activePlan([q], Date.parse("2026-12-22T11:00:00+01:00")), null, "vorbei");
  eq(upcoming([q, p], Date.parse("2026-12-22T10:15:00+01:00")).map((x) => x.id), [1, 2]);
  eq(upcoming([q, p], Date.parse("2026-12-22T11:30:00+01:00")).map((x) => x.id), []);
});

test("connLate: Verspätung und Anschluss, soweit der Dienst sie liefert", () => {
  eq(connLate(C[0]), { dep: 0, arr: 0, miss: null }, "ohne Echtzeit");
  const v = (a, b, c, d) => { const x = structuredClone(C[0]), s = x.sections.filter((y) => y.journey); s[0].departure.delay = a; s[0].arrival.delay = b; s[1].departure.delay = c; s[1].arrival.delay = d; return connLate(x); };
  eq(v(3, 2, 0, 1), { dep: 3, arr: 1, miss: null }, "12 Min. Umsteigezeit reichen");
  eq(v(3, 9, null, null).miss, { at: "Zürich HB", s: "knapp", buf: 3 }); eq(v(3, 11, 0, 0).miss, { at: "Zürich HB", s: "weg", buf: 1 });
  eq(v(3, 11, 6, 6).miss, null, "der Anschluss ist auch später"); eq(connLate({ sections: [] }), { dep: 0, arr: 0, miss: null });
});
test("mergeConns: ohne doppelte, nach Abfahrt", () => {
  eq(mergeConns([C[1]], [C[0], structuredClone(C[1])]), [C[0], C[1]]); eq(mergeConns(C, structuredClone(C)).length, C.length);
});
