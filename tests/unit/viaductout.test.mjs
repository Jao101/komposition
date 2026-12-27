import { test } from "node:test";
import assert from "node:assert/strict";
import { COLS, toRow, toFile, pick, modeOut, landOf } from "../../js/lib/viaductout.js";
import { parseCSV } from "../../js/lib/csv.js";
import { records, service } from "../../js/lib/viaduct.js";

const ZH = [47.378, 8.54], BE = [46.949, 7.438];
const T = (o) => ({ id: 1, traveled_on: "2026-07-01", dep: "2026-07-01T22:10:00Z", arr: "2026-07-01T23:06:00Z", from_station: "Zürich HB", to_station: "Bern", category: "IC", train: "1", operator: "SBB", delay_min: 2, stops: [{ n: "Zürich HB", c: ZH }, { n: "Bern", c: BE }], details: {}, vehicle_numbers: [], ...o });

test("Zeile: Ortszeit, Linie und Zugnummer, Klasse, Preis, Fahrzeug in der Notiz", () => {
  const r = toRow(T({ price: 27.5, note: "Test", vehicle_type: "FV-Dosto", vehicle_numbers: ["502 227"], details: { class: "2. Klasse", wagon: "6", checked: true, tags: ["pendeln"], ojp: { j: "ch:1:sjyid:100001:736-001" } } }));
  assert.deepEqual([r.departure_date, r.departure_time, r.arrival_time, r.from_station_country, r.train_code, r.line_number, r.operator], ["2026-07-02", "00:10", "01:06", "CH", "736", "IC 1", "Schweizerische Bundesbahnen"]);
  assert.deepEqual([r.delay, r.travel_class, r.reason, r.price, r.currency, r.notes, r.coach, r.ticket_checked, r.mode], ["2", "Economy (2nd)", "Commute", "27.5", "CHF", "Test · Fahrzeug: FV-Dosto 502 227", "6", "true", "Train"]);
  const s = toRow(T({ category: "S", train: "18563" })); assert.deepEqual([s.train_code, s.line_number], ["18563", "S"]);
  const j = toRow(T({ category: "RJX", train: "367" })); assert.deepEqual([j.train_code, j.line_number], ["367", "RJX 367"]);
  assert.equal(toRow(T({ category: "RE", operator: "DB" })).operator, "DB Regio");
});
test("Verkehrsmittel: Bus und Gondel nicht, Standseilbahn ja", () => {
  assert.equal(modeOut(T({ category: "B" })), ""); assert.equal(modeOut(T({ category: "T" })), "Tram");
  assert.equal(modeOut(T({ category: "GB", stops: [{ c: [46.3155, 7.73929] }, { c: [46.3263, 7.7228] }] })), "");
  assert.equal(modeOut(T({ category: "GB", stops: [{ c: [46.29278, 7.52989] }, { c: [46.31296, 7.48922] }] })), "Funicular");
  assert.equal(landOf({ c: [47.5, 6.99], z: "Europe/Paris" }), "FR"); assert.equal(landOf({}), "");
  const O = { DE: [[47.98449, 7.893667], [48.02858, 7.809082], [48.14, 11.56], [47.99, 8.52], [48.477, 7.947], [49.234, 6.991]], FR: [[48.585, 7.735], [47.742, 7.343], [48.08, 7.35]], IT: [[46.115, 8.296], [45.486, 9.204]], AT: [[47.24, 9.604]] };
  for (const [k, L] of Object.entries(O)) for (const c of L) assert.equal(landOf({ c }), k, k + c);
  const P = (o) => T({ category: "T", stops: [{ c: [47.37685, 8.5463915] }, { c: [47.376526, 8.544353] }], ...o });
  assert.deepEqual([modeOut(P({ operator: "Poly-Bahn Zürich" })), modeOut(P({ operator: "VBZ" }))], ["Funicular", "Tram"]);
});
test("Datei: Spalten der Vorlage, Sonderzeichen, wieder lesbar", () => {
  const f = toFile([T({ note: 'Er sagte "hoi", dann\nnichts' }), T({ note: "=1+1" })]), R = records(parseCSV(f));
  assert.equal(f.split("\r\n")[0], COLS.join(",")); assert.equal(R.length, 2);
  assert.equal(R[0].notes, 'Er sagte "hoi", dann nichts'); assert.equal(R[1].notes, "'=1+1"); assert.equal(R[0].mode, "Train");
  assert.deepEqual(service(R[0].line_number, R[0].train_code).category, "IC");
});
test("Auswahl: beim ersten Mal nach der letzten Viaduct-Fahrt, danach nur Neues; Laufende erst später", () => {
  const now = Date.parse("2026-07-10T12:00:00Z"), at = (d, h = 10) => ({ traveled_on: `2026-07-0${d}`, dep: `2026-07-0${d}T${h}:00:00Z`, arr: `2026-07-0${d}T${h + 1}:00:00Z` });
  const L = [T({ id: 1, ...at(1) }), T({ id: 2, ...at(3), details: { viaduct: "9" } }), T({ id: 3, ...at(5) }), T({ id: 4, ...at(6), category: "B" }), T({ id: 5, traveled_on: "2026-07-10", dep: "2026-07-10T11:30:00Z", arr: "2026-07-10T12:30:00Z" })];
  const a = pick(L, null, now); assert.deepEqual([a.list.map((t) => t.id), a.out, a.next], [[3], 1, { upto: 5, skip: [5] }]);
  assert.deepEqual(pick(L, a.next, now).list, []);
  const b = pick([...L, T({ id: 6, ...at(2) })], a.next, now + 36e5); assert.deepEqual([b.list.map((t) => t.id), b.next], [[6, 5], { upto: 6, skip: [] }]); // auch nachgetragene
  assert.equal(pick([...L, T({ id: 2e9 + 1, ...at(7), wait: true })], a.next, now).next.upto, 5); // noch nicht gesendet: vorläufige Nummer zählt nicht
});
