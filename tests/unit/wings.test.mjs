import test from "node:test";
import assert from "node:assert/strict";
import { splitOf, wingsOf, joinLive, partOfCars } from "../../js/lib/wings.js";

const T = (hm) => `2026-12-24T${hm}:00+0100`;
const tr = (category, number, ...stops) => ({ category, number, to: stops.at(-1)[0], stop: { departure: T(stops[0][1]) },
  passList: stops.map(([name, t], i) => ({ station: { name }, arrival: i ? T(t) : null, departure: i < stops.length - 1 ? T(t) : null })) });
const names = (w) => w.passList.map((p) => p.station.name).join(",");
const find = (j, board) => { const s = splitOf(j); return s && wingsOf(j, s, board); };

const SPIEZ = [tr("RE", "9", ["Spiez", "12:06"], ["Interlaken Ost", "12:26"]), tr("RE", "1", ["Spiez", "12:12"], ["Kandersteg", "12:40"], ["Brig", "13:20"]),
  tr("R", "11", ["Spiez", "12:12"], ["Wimmis", "12:20"], ["Zweisimmen", "12:59"]), tr("RE", "1", ["Spiez", "12:50"], ["Thun", "12:59"], ["Bern", "13:22"])];

test("RE 1 ab Bern: Zugteile nach Brig und Zweisimmen", () => {
  const W = find(tr("RE", "1", ["Bern", "11:39"], ["Thun", "11:59"], ["Spiez", "12:10"]), SPIEZ);
  assert.deepEqual(W.map((w) => w.to), ["Brig", "Zweisimmen"]);
  assert.equal(names(W[1]), "Bern,Thun,Spiez,Wimmis,Zweisimmen");
  assert.equal(W[0].passList[2].arrival, T("12:10")); assert.equal(W[0].passList[2].departure, T("12:12"));
});
test("Gegenrichtung: ab Zweisimmen und Brig weiter nach Bern, nicht zurück", () => {
  assert.deepEqual(find(tr("R", "11", ["Zweisimmen", "12:02"], ["Wimmis", "12:38"], ["Spiez", "12:47"]), SPIEZ).map((w) => w.to), ["Bern"]);
  assert.deepEqual(find(tr("RE", "1", ["Brig", "11:36"], ["Kandersteg", "12:14"], ["Spiez", "12:44"]), SPIEZ).map((w) => w.to), ["Bern"]);
});
test("Wolhusen: RE 7 und S 6 ab Luzern haben zwei Zugteile, RE 7 ab Bern einen", () => {
  const B = [tr("RE", "7", ["Wolhusen", "13:15"], ["Bern", "14:27"]), tr("S", "7", ["Wolhusen", "13:16"], ["Langenthal", "14:08"]), tr("S", "6", ["Wolhusen", "13:19"], ["Luzern", "13:43"])];
  assert.deepEqual(find(tr("RE", "7", ["Luzern", "12:57"], ["Wolhusen", "13:13"]), B).map((w) => w.to), ["Bern", "Langenthal"]);
  const C = [tr("S", "6", ["Wolhusen", "12:44"], ["Langnau i.E.", "13:21"]), tr("RE", "7", ["Wolhusen", "12:45"], ["Luzern", "13:03"]), tr("S", "6", ["Wolhusen", "12:46"], ["Langenthal", "13:38"])];
  assert.deepEqual(find(tr("S", "6", ["Luzern", "12:16"], ["Wolhusen", "12:40"]), C).map((w) => w.to), ["Langnau i.E.", "Langenthal"]);
  assert.deepEqual(find(tr("RE", "7", ["Bern", "11:36"], ["Langnau i.E.", "12:10"], ["Wolhusen", "12:43"]), C).map((w) => w.to), ["Luzern"]);
});
test("Andere Züge und Einstieg am Trennbahnhof: nichts", () => {
  assert.equal(splitOf(tr("IC", "8", ["Bern", "12:07"], ["Spiez", "12:36"], ["Brig", "13:11"])), null);
  assert.equal(splitOf(SPIEZ[1]), null);
});
test("Live-Daten beider Zugteile verbinden", () => {
  const a = { cancelled: false, calls: [{ name: "Bern" }, { name: "Spiez", arr: 1, arrEst: 2, dep: null }], situations: [] }, b = { cancelled: false, calls: [{ name: "Spiez", dep: 3, depEst: 4 }, { name: "Zweisimmen" }], situations: [{ summary: "x" }] };
  const L = joinLive(a, b);
  assert.deepEqual(L.calls.map((c) => c.name), ["Bern", "Spiez", "Zweisimmen"]); assert.deepEqual([L.calls[1].arr, L.calls[1].dep, L.situations.length], [1, 3, 1]);
  assert.equal(joinLive(a, null), a);
});

test("Wagen den Zugteilen zuordnen: Nummer, Ziel, Sektoren, Rest", () => {
  const j = tr("RE", "1", ["Bern", "11:39"], ["Spiez", "12:10"]), s = splitOf(j), W = wingsOf(j, s, SPIEZ); // 0 = Brig, 1 = Zweisimmen
  const C = (pos, unit, to = "", sectors = []) => ({ pos, unit, to, sectors, kind: "wagen" }), of = (cars, at, w = W) => [...partOfCars(cars, at, w, s)];
  const two = [C(1, "515 001"), C(2, "515 001"), C(3, "515 002")];
  assert.deepEqual(of(two, [], [{ ...W[0], cars: [C(1, "515 002")] }, { ...W[1], cars: [C(1, "515 001")] }]), [[1, 1], [2, 1], [3, 0]]);
  assert.deepEqual(of(two, [], [{ ...W[0], cars: [C(1, "515 002")] }, W[1]]), [[3, 0], [1, 1], [2, 1]]); // Rest
  assert.deepEqual(of([C(1, "", "Brig"), C(2, "", "Zweisimmen"), C(3, "", "Spiez")], []), [[1, 0], [2, 1]]); // Spiez: endet dort
  const pl = [{ ...W[0], j: { ...W[0].j, stop: { platform: "2E-H" } } }, { ...W[1], j: { ...W[1].j, stop: { platform: "2A-D" } } }];
  assert.deepEqual(of([C(1, ""), C(2, ""), C(3, "")], [C(1, "", "", ["B"]), C(2, "", "", ["D", "E"]), C(3, "", "", ["F"])], pl), [[1, 1], [3, 0]]); // über beide Sektoren: offen
  assert.deepEqual(of(two, []), []);
  const both = [C(1, "515 001"), C(2, "515 002")]; assert.deepEqual(of(two, [], W.map((w) => ({ ...w, cars: both }))), []); // beide melden alles: nichts behaupten
});
