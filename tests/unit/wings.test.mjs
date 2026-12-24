import test from "node:test";
import assert from "node:assert/strict";
import { splitOf, wingsOf, partOfCars, sureStops } from "../../js/lib/wings.js";
import { joinLive } from "../../js/lib/joinlive.js";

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
test("Halteliste hört vor dem Ziel auf: Weiterlauf mit gleicher Linie oder bis zum Ziel", () => {
  const to = (j, t, operator = "SBB") => ({ ...j, to: t, operator });
  const ZH = [to(tr("IC", "3", ["Zürich HB", "14:55"], ["Sargans", "15:50"], ["Chur", "16:15"]), "Chur"), to(tr("ICE", "277", ["Zürich HB", "14:57"], ["Basel SBB", "15:50"], ["Berlin", "22:00"]), "Berlin"), to(tr("IC", "3", ["Zürich HB", "14:59"], ["Basel SBB", "15:53"]), "Basel SBB"), to(tr("IR", "13", ["Zürich HB", "15:08"], ["Buchs SG", "16:20"], ["Sargans", "16:40"]), "Sargans")];
  assert.deepEqual(find(to(tr("IC", "3", ["Chur", "13:38"], ["Sargans", "14:00"], ["Zürich HB", "14:53"]), "Basel SBB"), ZH).map((w) => w.to), ["Basel SBB"]);
  assert.deepEqual(find(to(tr("IR", "70", ["Luzern", "14:09"], ["Zürich HB", "14:51"]), "Sargans"), ZH).map((w) => w.to), ["Sargans"]); // andere Linie, endet am Ziel
  assert.deepEqual(find(to(tr("IR", "70", ["Luzern", "14:09"], ["Zürich HB", "14:51"]), "Sargans", "BLS"), ZH), []); // anderer Betreiber
  assert.deepEqual(find(to(tr("IC", "3", ["Chur", "13:38"], ["Sargans", "14:00"], ["Zürich HB", "14:53"]), "Chur"), [ZH[0]]), []); // nur Rückweg
  const ring = to(tr("S", "11", ["Oensingen", "12:44"], ["Niederbipp", "12:50"], ["Langenthal", "13:10"]), "Langenthal");
  assert.deepEqual(find(to(tr("S", "11", ["Solothurn", "12:16"], ["Niederbipp", "12:35"], ["Oensingen", "12:41"]), "Langenthal"), [ring]).map((w) => w.to), ["Langenthal"]); // Spitzkehre
  assert.equal(splitOf(to(tr("IR", "36", ["Zürich HB", "12:00"], ["Zürich Flughafen", "12:10"]), "Zürich Flughafen, Bahnhof")), null); // nur anders geschrieben
  assert.equal(splitOf(to(tr("RE", "1", ["Kandersteg", "12:00"], ["Brig", "12:40"]), "Brig | Brig")), null);
});
test("Sichere Halte für die Suche bei Träwelling: Trennbahnhof, dann der letzte vor dem Ausstieg", () => {
  const h = (n) => ({ n, ab: "x" }), stops = [{ n: "Bern" }, h("Thun"), h("Spiez"), h("Kandersteg"), { n: "Brig" }], of = (details) => sureStops({ stops, details }).map((s) => s.n);
  assert.deepEqual(of({ ojp2: { j: "a" } }), ["Spiez", "Kandersteg"]); assert.deepEqual(of({ ojp2: { j: "a", n: "Thun" } }), ["Thun", "Kandersteg"]); assert.deepEqual(of({}), ["Kandersteg"]);
  assert.deepEqual(sureStops({ stops: [stops[0], stops[4]] }), []);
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

test("Kerzers: Wer mit der S5 nach Bern fährt, bekommt Avenches nicht angeboten", () => {
  const to = (j, t) => ({ ...j, to: t, operator: "BLS" }), K = [to(tr("S", "5", ["Kerzers", "12:30"], ["Gümmenen", "12:36"], ["Bern", "12:53"]), "Bern"), to(tr("S", "5", ["Kerzers", "12:35"], ["Murten/Morat", "12:45"], ["Avenches", "12:55"]), "Avenches"), to(tr("S", "5", ["Kerzers", "12:31"], ["Ins", "12:38"], ["Neuchâtel", "12:52"]), "Neuchâtel")];
  assert.deepEqual(find(to(tr("S", "5", ["Neuchâtel", "12:04"], ["Ins", "12:18"], ["Kerzers", "12:27"]), "Bern"), K).map((w) => w.to), ["Bern"]);
  assert.deepEqual(find(to(tr("S", "5", ["Bern", "12:08"], ["Gümmenen", "12:22"], ["Kerzers", "12:30"]), "Neuchâtel"), K).map((w) => w.to).sort(), ["Avenches", "Neuchâtel"]); // hier trennt er sich wirklich
});
