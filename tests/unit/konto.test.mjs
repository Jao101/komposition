import test from "node:test";
import assert from "node:assert/strict";
import { mergeAbos, mergeFares, mergeIds, same } from "../../js/lib/konto.js";
const A = { kl: "2", ga: true, routes: [] }, B = { kl: "1", ga: false, routes: [] }, now = 1e12, D = 864e5;

test("Abos: neues Gerät übernimmt, erstes Gerät schreibt, Änderungen gewinnen, zwei Eingaben fragen", () => {
  assert.deepEqual(mergeAbos(null, null), {});
  assert.deepEqual(mergeAbos(A, null), { up: A, now: A });
  assert.deepEqual(mergeAbos(null, A), { local: A, now: A });
  assert.deepEqual(mergeAbos(A, { routes: [], ga: true, kl: "2" }).ask, undefined, "Reihenfolge der Felder zählt nicht");
  assert.deepEqual(mergeAbos(A, B, A), { local: B, now: B }, "anderswo geändert");
  assert.deepEqual(mergeAbos(B, A, A), { up: B, now: B }, "hier geändert, vielleicht ohne Netz");
  assert.deepEqual(mergeAbos(A, B), { ask: { local: A, konto: B } });
});
test("Preise: der neuere Eintrag gilt, veraltete fallen weg, nur nötige Schreibvorgänge", () => {
  const f = (at) => ({ f: [1, 2, 3, 4], ids: [], m: 0, at }), m = mergeFares({ a: f(now - 5), b: f(now - 9) }, { b: f(now - 1), c: { at: now - D } }, now);
  assert.deepEqual([m.all.a.at, m.all.b.at, "c" in m.all, m.local, m.up], [now - 5, now - 1, true, true, true]);
  assert.deepEqual(Object.keys(mergeFares({ alt: f(now - 366 * D), leer: { at: now - 31 * D } }, {}, now).all), []);
  const x = mergeFares(m.all, m.all, now); assert.deepEqual([x.local, x.up], [false, false]);
  assert.equal(Object.keys(mergeFares(Object.fromEntries(Array.from({ length: 2100 }, (_, i) => ["k" + i, f(now - i)])), {}, now).all).length, 2000);
});
test("Merker: beide Listen ohne Doppel, höchstens 50", () => {
  assert.deepEqual(mergeIds([3, 1], [2, 3]), [1, 2, 3]); assert.equal(mergeIds(Array.from({ length: 60 }, (_, i) => i), null).length, 50); assert.ok(same({ a: 1, b: undefined }, { a: 1 }));
});
