import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildNet, newSeen, cover, coverTrips, coverCalm, gaps, counts, progress, pct, discovered } from "../../js/lib/netz.js";
import { badges } from "../../js/lib/stats.js";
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

test("neu entdeckt: nur was frühere Fahrten nicht schon hatten, mit frisch kompletten Kantonen", () => {
  const T = (id, a, b, o = {}) => ({ id, category: "IC", route: [[47, a], [47, (a + b) / 2], [47, b]], ...o });
  const L = [T(4, 8, 8.2), T(3, 8.1, 8.2), T(2, 8, 8.1, { category: "B" }), T(1, 8, 8.1)]; // neuste zuerst
  assert.deepEqual(discovered(net, L, 1), { km: 7.6, cantons: [] });
  assert.equal(discovered(net, L, 2), null); // Bus
  const d = discovered(net, L, 3); assert.ok(Math.abs(d.km - 7.6) < 1e-9); assert.deepEqual(d.cantons, ["Aa"]);
  assert.deepEqual(discovered(net, L, 4), { km: 0, cantons: [] });
  assert.equal(discovered(net, L, 99), null);
});
test("Abzeichen: Prozent der Schweiz und Kanton komplett", () => {
  const ok = (n) => badges([], n).filter((b) => b.ok).map((b) => b.name);
  assert.deepEqual(ok(null), []); assert.deepEqual(ok({ part: 0.0999, full: 0 }), []);
  assert.deepEqual(ok({ part: 0.334, full: 1 }), ["10 % der Schweiz", "25 % der Schweiz", "Kanton komplett"]);
  assert.equal(badges([], { part: 0.334, full: 0 }).find((b) => b.name === "50 % der Schweiz").have, 33);
});

test("in Häppchen gerechnet kommt das Gleiche heraus", async () => {
  const j = JSON.parse(fs.readFileSync(new URL("../../data/netz.json", import.meta.url))), net = buildNet(j), T = net.segs.filter((_, i) => i % 7 === 0).map((s) => ({ category: "IC", route: s.line }));
  const a = coverTrips(net, T), b = await coverCalm(net, T, undefined, 0); assert.deepEqual(b, a); assert.ok(progress(net, a).km > 0);
});

test("offene Strecken: zusammenhängend, an Verzweigungen getrennt, Abzweigung heisst wie der nächste Bahnhof, kurze zusammen", () => {
  const s = (a, b, A, B, km = 7.6, k = "A") => [k, km, a, b, encodePolyline([A, B])], n = buildNet({ ...J, s: [s("Eins", "Zwei", [47, 8], [47, 8.1]), s("Zwei", "Drei", [47, 8.1], [47, 8.2]), s("Drei", "Abzw", [47, 8.2], [47, 8.3]), s("Abzw", "Vier", [47, 8.3], [47, 8.4]), s("Abzw", "Süd", [47, 8.3], [46.9, 8.3], 11), s("Vier", "Gleis", [47, 8.4], [47, 8.402], .2), s("Vier", "Fünf", [47, 8.4], [47, 8.5], 7.6, "B")] });
  const kurz = (x) => x.L.map((g) => [g.a, g.b, Math.round(g.km * 10) / 10, g.i]);
  const alles = gaps(n, new Set(), "A"); assert.deepEqual(kurz(alles), [["Eins", "Abzw", 22.8, [0, 1, 2]], ["Abzw", "Süd", 11, [4]], ["Abzw", "Gleis", 7.8, [3, 5]]]);
  const H = [["Eins", [47, 8]], ["Drei", [47, 8.2]], ["Vier", [47, 8.4]], ["Ort", [47.005, 8.3]]].map(([name, c]) => ({ name, c }));
  const teil = gaps(n, new Set([1, 3]), "A", H); assert.deepEqual(kurz(teil), [["Drei", "Süd", 18.6, [2, 4]], ["Eins", "Zwei", 7.6, [0]]]); assert.deepEqual([teil.short.n, teil.short.i], [1, [5]]);
  assert.deepEqual(kurz(gaps(n, new Set([0, 1, 2]), "A", H)), [["Süd", "Vier", 18.8, [4, 3, 5]]]);
  assert.deepEqual(gaps(n, new Set([0, 1, 2, 3, 4, 5]), "A"), { L: [], short: { n: 0, km: 0, i: [] } });
});
test("offene Strecken im echten Netz: jedes offene Stück genau einmal, auch Ringe", () => {
  const n = buildNet(JSON.parse(fs.readFileSync("data/netz.json", "utf8"))), done = new Set(n.segs.map((_, i) => i).filter((i) => i % 7 === 0));
  for (const k of Object.keys(n.cantons)) { const g = gaps(n, done, k), I = [...g.L.flatMap((x) => x.i), ...g.short.i]; assert.deepEqual(I.sort((a, b) => a - b), n.segs.map((_, i) => i).filter((i) => n.segs[i].k === k && !done.has(i)), k); }
});
