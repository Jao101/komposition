import test from "node:test";
import assert from "node:assert/strict";
import { parseRt } from "../../supabase/functions/trains/rt.js";
import { buildTrains, applyRt, placeOf, onTheWay, dayStart, lateLevel, lateText, summary } from "../../js/lib/trains.js";

// Kleiner Protobuf-Schreiber für erfundene Echtzeitdaten
const vi = (n) => { let x = BigInt.asUintN(64, BigInt(n)); const o = []; do { const b = Number(x & 127n); x >>= 7n; o.push(x ? b | 128 : b); } while (x); return o; };
const I = (f, n) => [...vi(f << 3), ...vi(n)], M = (f, b) => { const a = typeof b === "string" ? [...Buffer.from(b)] : b.flat(); return [...vi((f << 3) | 2), ...vi(a.length), ...a]; };
const stu = (q, ar, de, rel) => M(2, [I(1, q), ar === null ? [] : M(2, [I(1, ar)]), de === null ? [] : M(3, [I(1, de)]), rel ? I(5, rel) : []]);
const ent = (id, day, route, orig, rel, S) => M(2, [M(1, "e"), M(3, [M(1, [M(1, id), M(3, day), I(4, rel), M(5, route), orig ? M(8, orig) : []]), ...S])]);
const FEED = Uint8Array.from([M(1, [M(1, "2.0"), I(3, 1798000000), M(4, "20261219")]),
  ent("t1", "20261222", "R1", "sj:1", 0, [stu(1, null, 60), stu(2, 60, 60), stu(3, 300, null)]),
  ent("t2", "20261222", "R1", "", 0, [stu(1, null, -30)]),
  ent("t3", "20261222", "R1", "sj:3", 3, []),
  ent("b1", "20261222", "BUS", "sj:9", 0, [stu(1, null, 60)])].flat());

test("Echtzeit lesen: Verspätung, zu früh, Ausfall, nur Züge", () => {
  const d = parseRt(FEED, new Set(["R1"]));
  assert.equal(d.at, 1798000000); assert.equal(d.v, "20261219");
  assert.deepEqual(d.t, [["20261222", "sj:1", "t1", 0, [1, 60, 3, 300]], ["20261222", "t2", "", 0, [1, -30]], ["20261222", "sj:3", "t3", 1, []]]);
  assert.equal(parseRt(FEED).t.length, 4);
});

const DATA = { v: "20261219", days: ["2026-12-21", "2026-12-22"], ops: ["SBB"], cats: ["IC", "S"], stops: [["A", 47, 8], ["B", 47, 8.2], ["C", 47.1, 8.2]], geo: {},
  trips: [["sj:1", "1", "1", 0, 0, "C", 3, 600, [0, 1, 10, 2, 2, 10, 0], "t1"], ["t2", "2", "5", 1, 0, "A", 2, 600, [1, 0, 10, 0], ""], ["sj:3", "3", "1", 0, 0, "C", 2, 600, [0, 1, 10, 0], "t3"]] };
const at = (min) => dayStart("2026-12-22") + min * 6e4;
const find = (n, nr) => n.runs.find((r) => r.T.nr === nr && r.day === "20261222");

test("Betriebstag beginnt um Mitternacht, auch bei der Zeitumstellung (12 Stunden vor Mittag)", () => {
  assert.equal(new Date(dayStart("2026-12-22")).toISOString(), "2026-12-21T23:00:00.000Z");
  assert.equal(new Date(dayStart("2027-07-01")).toISOString(), "2027-06-30T22:00:00.000Z");
  assert.equal(new Date(dayStart("2027-03-28")).toISOString(), "2027-03-27T22:00:00.000Z");
});

test("Ort nach Fahrplan: unterwegs, am Halt, vorher und nachher", () => {
  const n = buildTrains(DATA), r = find(n, "1");
  assert.equal(n.runs.length, 4);
  assert.equal(placeOf(n, r, at(599)), null); assert.equal(placeOf(n, r, at(623)), null);
  const p = placeOf(n, r, at(605)); assert.ok(Math.abs(p.p[1] - 8.1) < 1e-6 && p.next === 1 && p.late === null);
  const h = placeOf(n, r, at(611)); assert.deepEqual(h.p, [47, 8.2]); assert.equal(h.at, true);
  assert.ok(Math.abs(placeOf(n, r, at(617)).p[0] - 47.05) < 1e-6);
  const back = placeOf(n, find(n, "2"), at(602.5)); assert.ok(Math.abs(back.p[1] - 8.15) < 1e-6, "Gegenrichtung");
});

test("Ort mit Verspätung, Ausfall und unbekannter Fahrplan-Version", () => {
  const n = buildTrains(DATA); assert.equal(applyRt(n, parseRt(FEED, new Set(["R1"]))), 3);
  const r = find(n, "1"); assert.deepEqual(r.late, [60, 60, 300]);
  assert.equal(placeOf(n, r, at(600.5)), null, "fährt erst eine Minute später");
  assert.ok(Math.abs(placeOf(n, r, at(606)).p[1] - 8.1) < 1e-6); assert.ok(placeOf(n, r, at(626)));
  assert.equal(find(n, "3").off, true); assert.equal(onTheWay(n, at(605)).length, 2);
  assert.equal(n.runs.find((x) => x.day === "20261221").late, null, "anderer Tag bleibt");
  const rt = parseRt(FEED, new Set(["R1"])); rt.v = "20261216"; rt.t = [["20261222", "neu", "t1", 0, [1, 60]]];
  assert.equal(applyRt(n, rt), 0, "trip_id gilt nur in der gleichen Version"); assert.equal(r.late, null);
});

test("Texte und Stufen", () => {
  assert.deepEqual([null, 0, 179, 180, 360].map(lateLevel), ["", "ok", "ok", "mid", "bad"]);
  assert.deepEqual([null, -30, 59, 125].map(lateText), ["keine Echtzeit", "pünktlich", "pünktlich", "+2 Min."]);
  assert.equal(summary([{ late: null }]), "1 Zug unterwegs");
  assert.equal(summary(Array.from({ length: 40 }, (_, i) => ({ late: i < 4 ? 400 : 0 }))), "40 Züge unterwegs · 90 % pünktlich");
});
