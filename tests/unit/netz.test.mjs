import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildNet, newSeen, cover, coverTrips, counts, progress, pct } from "../../js/lib/netz.js";
import { encodePolyline } from "../../js/lib/sync.js";

// Kleines Netz: Kanton A mit zwei Stücken hintereinander, Kanton B mit einem Stück quer dazu
const J = { stand: "2026-01-01", kantone: { A: "Aa", B: "Be", C: "Leer" }, s: [
  ["A", 7.6, "Eins", "Zwei", encodePolyline([[47, 8], [47, 8.1]])],
  ["A", 7.6, "Zwei", "Drei", encodePolyline([[47, 8.1], [47, 8.2]])],
  ["B", 0.3, "Quer", "Quer Süd", encodePolyline([[47.0013, 8.05], [46.9987, 8.05]])],
] };
const net = buildNet(J), P = (line) => progress(net, cover(net, line, newSeen(net)));

test("gefahrenes Stück zählt, das nächste nicht", () => {
  const p = P([[47.0003, 7.99], [47.0003, 8.1]]); // 33 m daneben
  assert.deepEqual([...p.done], [0]);
  assert.equal(p.km, 7.6);
  const a = p.cantons.find((c) => c.k === "A"); assert.equal(a.done, 7.6); assert.ok(!a.full); assert.ok(Math.abs(a.part - 0.5) < 1e-9);
});
test("zu weit daneben zählt nicht", () => assert.equal(P([[47.001, 7.99], [47.001, 8.2]]).done.size, 0));
test("Kreuzen zählt nicht, auch nicht bei kurzen Stücken", () => assert.ok(!P([[47, 7.99], [47, 8.21]]).done.has(2)));
test("Hälfte gefahren zählt nicht, zwei Hälften zusammen schon", () => {
  const s = newSeen(net); cover(net, [[47, 8], [47, 8.05]], s); assert.equal(progress(net, s).done.size, 0);
  cover(net, [[47, 8.1], [47, 8.05]], s); assert.deepEqual([...progress(net, s).done], [0]); // Gegenrichtung
});
test("Kantone: komplett zuerst, ohne Bahn weggelassen, nächstes Ziel = am wenigsten km", () => {
  let p = P([[47, 7.99], [47, 8.21]]);
  assert.deepEqual(p.cantons.map((c) => c.k), ["A", "B"]); assert.ok(p.cantons[0].full); assert.equal(p.cantons[0].open, 0); assert.equal(p.next.k, "B");
  p = P([[47, 8], [47, 8.1]]); assert.equal(p.next.k, "B");
});
test("nur Züge mit echter Strecke zählen", () => {
  const route = [[47, 8], [47, 8.1], [47, 8.2]];
  assert.ok(counts({ category: "IC", route })); assert.ok(!counts({ category: "B", route })); assert.ok(!counts({ category: "T", route }));
  assert.ok(!counts({ category: "IC", route: null })); assert.ok(!counts({ category: "IC", route: [[47, 8], [47, 8.2]] }));
  assert.equal(progress(net, coverTrips(net, [{ category: "B", route }])).done.size, 0);
  assert.equal(progress(net, coverTrips(net, [{ category: "IC", route }])).done.size, 2);
});
test("Prozent wird abgerundet: 100 % erst, wenn alles gefahren ist", () => {
  assert.equal(pct(0.9999, 1), "99.9 %"); assert.equal(pct(0.9999), "99 %"); assert.equal(pct(1, 1), "100 %"); assert.equal(pct(0, 1), "0.0 %"); assert.equal(pct(0.29, 0), "29 %");
});

test("data/netz.json: 26 Kantone, rund 5'100 km, Linien in der Schweiz und so lang wie angegeben", () => {
  const n = buildNet(JSON.parse(fs.readFileSync("data/netz.json", "utf8")));
  assert.equal(Object.values(n.cantons).filter((c) => c.km > 5).length, 26);
  assert.ok(n.km > 4800 && n.km < 5500, String(n.km));
  for (const s of n.segs) {
    assert.ok(s.km > 0 && s.line.length > 1);
    for (const [la, lo] of s.line) assert.ok(la > 45.7 && la < 47.9 && lo > 5.9 && lo < 10.6, `${s.a} – ${s.b}`);
  }
  // Jedes Stück gilt als gefahren, wenn man genau darauf fährt
  const seen = newSeen(n); for (const s of n.segs) cover(n, s.line, seen);
  const p = progress(n, seen); assert.equal(p.done.size, n.segs.length); assert.equal(p.next, null); assert.equal(pct(p.part), "100 %");
});
