import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanAbos, toPay, atNight, priceOf, total, aboText, fareKey } from "../../js/lib/fares.js";

const C = JSON.parse(fs.readFileSync(new URL("../fixtures/conn-rapperswil-bern.json", import.meta.url))).connections[0];
// Zwischenhalte ergänzen (die aufgezeichnete Antwort ist gekürzt)
C.sections.filter((s) => s.journey).forEach((s, n) => { const L = s.journey.passList; if (L.length < 4) L.splice(1, 0, ...[1, 2, 3].map((k) => ({ ...L[0], station: { id: `850${n}00${k}`, name: `Halt ${k}` } }))); });
const R = C.sections.filter((s) => s.journey), ids = (s) => s.journey.passList.map((p) => p.station.id), A = (x) => cleanAbos(x);
const f = (full, one = full * 1.7) => ({ fares: { "2nd": { full, halfFare: full / 2 }, "1st": { full: one, halfFare: one / 2 } } });

test("Preise: ohne Abo ein Billett für alles, GA deckt alles", () => {
  const p = toPay(C, A()); assert.equal(p.groups.length, 1); assert.equal(p.groups[0].length, R.length); assert.ok(!p.all && !p.part);
  assert.deepEqual(total(p, [f(60)], A()), { chf: 60, all: false, part: false, max: false });
  assert.equal(total(p, [f(60)], A({ ht: true })).chf, 30); assert.equal(total(p, [f(60)], A({ kl: "1" })).chf, 102);
  assert.ok(toPay(C, A({ ga: true })).all); assert.equal(total(p, [null], A()), null);
});
test("Preise: Strecken-Abo deckt den ersten Zug, die Mitte und das Ende werden richtig geschnitten", () => {
  const one = toPay(C, A({ routes: [{ from: "a", to: "b", ids: ids(R[0]) }] })); assert.ok(one.part); assert.equal(one.groups.length, 1); assert.equal(one.groups[0][0], R[1]);
  const L = ids(R[0]), k = toPay(C, A({ routes: [{ from: "a", to: "b", ids: L.slice(0, 3) }] })), g = k.groups[0];
  assert.equal(g[0].departure.station.id, L[2]); assert.equal(g[0].journey.passList[0].station.id, L[2]); assert.equal(g.length, 2); assert.equal(R[0].journey.passList.length, L.length, "Original unverändert");
  const e = toPay(C, A({ routes: [{ from: "a", to: "b", ids: L.slice(-2) }] })); assert.equal(e.groups.length, 2, "Abo in der Mitte: zwei Billette"); assert.equal(e.groups[0][0].arrival.station.id, L.at(-2));
  assert.ok(toPay(C, A({ routes: [{ from: "a", to: "b", ids: [...L, ...ids(R[1])] }] })).all);
  assert.ok(!toPay(C, A({ routes: [{ from: "a", to: "b", ids: [L[0], "999"] }] })).part, "ein einzelner Halt deckt nichts");
  assert.notEqual(fareKey(g), fareKey(R));
  assert.deepEqual(total(e, [f(20), f(50)], A(), f(60)), { chf: 60, all: false, part: false, max: false }, "ganzes Billett billiger");
});
test("Preise: GA auf Bergbahnen nur Obergrenze, 1. Klasse als Tageskarte zählt nicht", () => {
  const berg = { sections: [R[0], { ...R[1], journey: { ...R[1].journey, category: "CC" } }] }, a = A({ ga: true }), p = toPay(berg, a);
  assert.ok(p.max && p.part && p.groups.length === 1); assert.equal(total(p, [f(50)], a).chf, 25);
  assert.equal(priceOf(f(7.4, 209), "1", false), 7.4); assert.equal(priceOf({ fares: { "2nd": { full: 51, halfFare: 25.5 } } }, "1", true), 25.5); assert.equal(priceOf(null, "2", false), null);
});
test("Preise: GA Night gilt 19 bis 5 Uhr, am Wochenende bis 7, nur 2. Klasse", () => {
  assert.ok(atNight("2026-12-22T19:00:00+0100") && atNight("2026-12-23T04:59:00+0100") && atNight("2026-12-26T06:59:00+0100"));
  assert.ok(!atNight("2026-12-22T18:59:00+0100") && !atNight("2026-12-23T05:00:00+0100") && !atNight("2026-12-26T07:00:00+0100"));
  const n = { sections: R.map((s) => ({ ...s, departure: { ...s.departure, departure: "2026-12-22T20:00:00+0100" } })) };
  assert.ok(toPay(n, A({ night: true })).all); assert.ok(!toPay(n, A({ night: true, kl: "1" })).all);
});
test("Abos: kaputte Angaben fallen weg, Text", () => {
  assert.deepEqual(cleanAbos({ kl: 5, routes: [{ from: "x" }, null] }), { kl: "2", ga: false, ht: false, night: false, routes: [] });
  assert.equal(aboText(A({ ht: true, routes: [{ from: "A", to: "B", ids: ["1", "2"] }] })), "Halbtax, Strecke A–B"); assert.equal(aboText(A({ ga: true, ht: true })), "GA");
});
