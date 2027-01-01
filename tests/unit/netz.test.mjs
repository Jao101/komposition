import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildNet, newSeen, cover, coverTrips, coverCalm, gaps, chains, kmOf, newKm, beyond, counts, progress, pct, discovered } from "../../js/lib/netz.js";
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
test("Kantone: komplett zuerst, ohne Bahn weggelassen", () => {
  const p = P([[47, 7.99], [47, 8.21]]);
  assert.deepEqual(p.cantons.map((c) => c.k), ["A", "B"]); assert.ok(p.cantons[0].full); assert.equal(p.cantons[0].open, 0);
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
  const p = progress(n, seen); assert.equal(p.done.size, n.segs.length); assert.equal(pct(p.part), "100 %");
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

const s1 = (a, b, A, B, km = 7.6, k = "A") => [k, km, a, b, encodePolyline([A, B])];
const baum = () => buildNet({ ...J, s: [s1("Eins", "Zwei", [47, 8], [47, 8.1]), s1("Zwei", "Drei", [47, 8.1], [47, 8.2]), s1("Drei", "Abzw", [47, 8.2], [47, 8.3]), s1("Abzw", "Vier", [47, 8.3], [47, 8.4]), s1("Abzw", "Süd", [47, 8.3], [46.9, 8.3], 11), s1("Vier", "Gleis", [47, 8.4], [47, 8.402], .2), s1("Vier", "Fünf", [47, 8.4], [47, 8.46], 5, "B"), s1("Fünf", "Sechs", [47, 8.46], [47, 8.6], 11, "B")] });
const Hs = [["Eins", [47, 8]], ["Drei", [47, 8.2]], ["Vier", [47, 8.4]], ["Fünf", [47, 8.46]], ["Sechs", [47, 8.6]], ["Ort", [47.005, 8.3]]].map(([name, c]) => ({ name, c }));
const kurz = (L) => L.map((g) => [g.a, g.b, Math.round(g.km * 10) / 10, g.i]);
test("offene Strecken: über die Kantonsgrenze zusammenhängend, an Verzweigungen getrennt, Abzweigung heisst wie der nächste Bahnhof, kurze für sich", () => {
  const n = baum(), g = gaps(n, new Set([0, 1, 2, 4]), Hs);
  assert.deepEqual(kurz(g.L), [["Vier", "Sechs", 16, [6, 7]], ["Ort", "Vier", 7.6, [3]]]); assert.deepEqual(g.short, [5]); assert.deepEqual(g.L[0].ks, ["B"]);
  const ganz = gaps(n, new Set([5]), Hs); assert.deepEqual(kurz(ganz.L)[0], ["Ort", "Sechs", 23.6, [3, 6, 7]]); assert.deepEqual(ganz.L[0].ks, ["A", "B"]); assert.deepEqual(ganz.L[0].stops, [{ n: "Ort", at: 0 }, { n: "Vier", at: 1 }, { n: "Fünf", at: 2 }, { n: "Sechs", at: 3 }]);
  assert.deepEqual(gaps(n, new Set([0, 1, 2, 3, 4, 5, 6, 7])), { L: [], short: [] });
});
test("kleine Lücke: unter 6 km und an beiden Enden schon gefahren", () => {
  const n = baum(), small = (D) => gaps(n, new Set(D), Hs).L.filter((x) => x.small).map((x) => x.i);
  assert.deepEqual(small([0, 1, 2, 3, 4, 5, 7]), [[6]]); assert.deepEqual(small([0, 1, 2, 3, 4, 5]), []); // zu lang
  assert.deepEqual(gaps(n, new Set([7]), Hs).L.filter((x) => x.small), []);
});
test("gleicher Name weit auseinander ist ein anderer Ort", () => {
  const n = buildNet({ ...J, s: [s1("Eins", "Rank", [47, 8], [47, 8.1]), s1("Rank", "Zwei", [46.5, 9], [46.5, 9.1])] }); assert.equal(gaps(n, new Set()).L.length, 2);
});
test("zwei Gleise derselben Strecke: eine Fahrt reicht; Alternativen mit anderer Länge zählen einzeln", () => {
  const A = [47, 8], B = [47, 8.1], t = (km2) => buildNet({ ...J, s: [["A", 7.6, "Eins", "Zwei", encodePolyline([A, B])], ["A", km2, "Eins", "Zwei", encodePolyline([A, [47.02, 8.05], B])]] });
  const z = t(8), p = progress(z, cover(z, [A, B], newSeen(z))); assert.deepEqual([...p.done].sort(), [0, 1]); assert.ok(p.cantons[0].full);
  assert.deepEqual(gaps(z, new Set()).L.map((x) => [x.km, x.i]), [[7.6, [0, 1]]]); assert.equal(kmOf(z, [0, 1]), 7.6);
  const o = t(12); assert.deepEqual([...progress(o, cover(o, [A, B], newSeen(o))).done], [0]);
});
test("früher gefahren: zählt mit, bleibt aber unterscheidbar; eine erfasste Fahrt geht vor; nicht als neu entdeckt", () => {
  const seen = cover(net, [[47, 8], [47, 8.1]], newSeen(net)), p = progress(net, seen, new Set([0, 1]));
  assert.deepEqual([...p.done], [0, 1]); assert.deepEqual([...p.early], [1]); assert.equal(p.km, 15.2); assert.equal(progress(net, seen).km, 7.6);
  const T = [{ id: 1, category: "IC", route: [[47, 8], [47, 8.05], [47, 8.1]] }]; assert.equal(discovered(net, T, 1).km, 7.6); assert.equal(discovered(net, T, 1, null, new Set([0])).km, 0);
});
test("offene Strecken im echten Netz: jedes offene Stück genau einmal, auch Ringe; Schlüssel eindeutig", () => {
  const n = buildNet(JSON.parse(fs.readFileSync("data/netz.json", "utf8"))), done = new Set(n.segs.map((_, i) => i).filter((i) => i % 7 === 0));
  const g = gaps(n, done), I = [...g.L.flatMap((x) => x.i), ...g.short]; assert.deepEqual(I.sort((a, b) => a - b), n.segs.map((_, i) => i).filter((i) => !done.has(i)));
  assert.equal(new Set(n.segs.map((s) => s.key)).size, n.segs.length); assert.ok(n.segs.every((s) => s.key.length <= 160));
  assert.deepEqual([...new Set(n.segs.filter((s) => s.twin !== undefined).map((s) => s.a + "–" + s.b))].sort(), ["Sarè–Vezia", "Sisikon–Gruonbach"]);
});
test("neue km einer Verbindung: nur wenn der Weg klar ist", () => {
  const n = baum(), h = (name) => ({ n: name, c: Hs.find((x) => x.name === name).c });
  assert.equal(newKm(n, new Set([0, 1]), [[h("Eins"), h("Drei"), h("Vier")]]), 15.2); assert.equal(newKm(n, new Set([2, 3]), [[h("Drei"), h("Vier")]]), 0);
  assert.equal(newKm(n, new Set(), [[h("Eins"), { n: "Ausland", c: [48, 9] }]]), null); assert.equal(newKm(n, new Set(), []), 0);
  assert.equal(newKm(n, new Set([2]), [[h("Drei"), h("Vier")], [h("Vier"), h("Drei")]]), 7.6, "hin und zurück zählt einmal");
  const echt = buildNet(JSON.parse(fs.readFileSync("data/netz.json", "utf8"))), P = (name, a, b) => ({ n: name, c: [a, b] }), tunnel = new Set(echt.segs.map((s, i) => (s.a === "Muttenz Ost" && s.b === "Liestal Nord" ? i : -1)).filter((i) => i >= 0));
  assert.equal(newKm(echt, tunnel, [[P("Basel SBB", 47.5476, 7.5897), P("Liestal", 47.4845, 7.7312)]]), null, "Tunnel oder alte Strecke? Unklar");
  const s3 = newKm(echt, tunnel, [[P("Pratteln", 47.5226, 7.6906), P("Frenkendorf-Füllinsdorf", 47.5042, 7.7220), P("Liestal", 47.4845, 7.7312)]]); assert.ok(s3 > 4 && s3 < 7, String(s3));
});
test("endet eine Lücke nicht an einem Bahnhof, sucht die Verbindung ab dem nächsten dahinter", () => {
  const n = baum(), known = new Set(["Eins", "Vier"]); assert.equal(beyond(n, "Drei", [2, 3, 4], known), "Eins"); assert.equal(beyond(n, "Süd", [4], known), null);
});
