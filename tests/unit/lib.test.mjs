import test from "node:test";
import { tagsOf, buildDetails, editDetails } from "../../js/lib/tags.js";
import assert from "node:assert/strict";
import { pathKm, dist } from "../../js/lib/geo.js";
import { parseEvn, extractUnits, unitsOnRide, localName, typeOf, typeFor, countryOf, normNr } from "../../js/lib/types.js";
import { previewPoints, baseFor } from "../../js/lib/points.js";
import { parseCSV, parseDate, parseTime, guessColumns, toCSV, unCell } from "../../js/lib/csv.js";
import { summarize, longestStreak, badges, punctuality, calendar } from "../../js/lib/stats.js";
import { html, esc } from "../../js/lib/util.js";
import { duration, ago, actualArr, earlyText, earlyOf, lineLabel, lineKind } from "../../js/lib/format.js";

test("Distanz Zürich–Bern ~ 95 km Luftlinie", () => {
  const d = dist([47.378, 8.54], [46.949, 7.439]);
  assert.ok(d > 90 && d < 100, d);
  assert.equal(pathKm([{ c: [47.378, 8.54] }, { n: "x" }, { c: [46.949, 7.439] }]), 0);
});

test("EVN: Triebzug vs. Wagen", () => {
  assert.deepEqual(parseEvn("94 85 0 502 015-2"), { kind: "unit", uic: "94", series: "502", number: "502 015", evn: "948505020152" });
  assert.equal(parseEvn("50 85 20-73 301-4").kind, "coach");
  assert.equal(parseEvn("abc"), null);
});

test("extractUnits ignoriert Wagen", () => {
  const j = { f: [{ evn: "948505020152" }, { evn: "508520733014" }, { evn: "508520733015" }, { evn: "918544600123" }] };
  assert.deepEqual(extractUnits(j), { units: ["502 015", "460 012"], coaches: 2 });
});

test("extractUnits: Parent-EVN hat Vorrang vor generierter EVN (Form nur aus der Doku abgeleitet, nicht verifiziert)", () => {
  const j = { vehicles: [{ evn: "948505029991", parentEvn: "948505020152" }, { evn: "948505029992", parentEvn: "948505020152" }, { evn: "508520733014" }] };
  assert.deepEqual(extractUnits(j), { units: ["502 015"], coaches: 1 });
  assert.deepEqual(extractUnits({ a: [{ parentEVN: "918544600123" }] }).units, ["460 012"]);
  assert.deepEqual(extractUnits({ a: [] }), { units: [], coaches: 0 });
});

test("unitsOnRide: nur Fahrzeuge zwischen Ein- und Ausstieg (Format laut OpenAPI v2, nicht mit echter Antwort geprüft)", () => {
  const at = (...names) => names.map((name, i) => ({ stopPoint: { uic: 8503000 + i, name } }));
  const veh = (evn, stops, parentEvn) => ({ vehicleIdentifier: { evn, ...(parentEvn ? { parentEvn } : {}) }, formationVehicleAtScheduledStops: stops });
  const j = { formations: [{ formationVehicles: [
    veh("94857515005-7", at("Zürich HB", "Zürich Oerlikon", "Winterthur")),
    veh("00007515005-7", at("Zürich HB", "Zürich Oerlikon", "Winterthur"), "94857515005-7"), // Kind mit Pseudo-EVN
    veh("94857515017-2", at("Zürich HB", "Zürich Oerlikon")), // wird in Oerlikon abgehängt
    veh("50852073301-4", at("Zürich HB", "Zürich Oerlikon", "Winterthur")),
  ] }] };
  assert.deepEqual(unitsOnRide(j, { n: "Zürich HB" }, { n: "Winterthur" }), { units: ["515 005"], coaches: 1, filtered: true });
  assert.deepEqual(unitsOnRide(j, { n: "Zurich HB" }, null).units, ["515 005", "515 017"]);
  // Einstieg über UIC-Nummer, unbekannter Ausstieg wird ignoriert
  assert.deepEqual(unitsOnRide(j, { id: "8503000", n: "x" }, { n: "Bern" }).units, ["515 005", "515 017"]);
  assert.equal(unitsOnRide({ f: [] }, { n: "a" }), null);
});

test("unitsOnRide mit echter Antwort: KISS-Wagen ergeben ein Fahrzeug, Halte per Name oder UIC", () => {
  const sp = (name, uic) => ({ accessToPreviousVehicle: false, sectors: "B", stopPoint: { name, uic }, stopTime: {}, track: "1" });
  const run = [sp("Niederweningen", 8503319), sp("Zürich Oerlikon", 8503006), sp("Zürich HB", 8503000), sp("Rapperswil SG", 8503110)];
  const car = (evn, typeCodeName, stops = run) => ({ formationVehicleAtScheduledStops: stops, number: 0, position: 1,
    vehicleIdentifier: { buildTypeCode: "94", countryCode: "85", evn, parentEvn: null, typeCode: 6054, typeCodeName, vehicleNumber: evn.replace(/\D/g, "").slice(4, 11) },
    vehicleProperties: { closed: false, vehicleWillBePutAway: true, fromStop: { name: "Niederweningen", uic: 8503319 }, toStop: { name: "Rapperswil SG", uic: 8503110 } } });
  const raw = { vehicleJourneyType: "VehicleJourney", formations: [{ formationVehicles: [
    car("94 85 1 511 069-0", "Bt511-SBZ"), car("94 85 2 511 069-8", "AB511-SBZ"),
    car("94 85 1 511 012-0", "Bt511-SBZ", run.slice(0, 3)), // fährt nur bis Zürich HB
  ] }] };
  assert.deepEqual(unitsOnRide(raw, { n: "Niederweningen", id: "8503319" }, { n: "Rapperswil SG" }).units, ["511 069"]);
  assert.deepEqual(unitsOnRide(raw, { n: "Zürich Oerlikon" }, { n: "Zürich HB" }).units, ["511 069", "511 012"]);
  assert.deepEqual(unitsOnRide({ document: raw }, { n: "Niederweningen" }, { n: "Rapperswil SG" }).units, ["511 069"]);
  assert.deepEqual(unitsOnRide(JSON.stringify(raw), { n: "Niederweningen" }, null).units, ["511 069", "511 012"]);
  assert.equal(typeFor(["511 069"]), "KISS");
});

test("Typen", () => {
  assert.equal(typeOf("502 015"), "FV-Dosto");
  assert.equal(typeOf("526 650", "THURBO"), "GTW"); assert.equal(typeOf("526 011", "SOB"), "FLIRT"); assert.equal(typeOf("526 105", "SOB"), "Traverso"); assert.equal(typeOf("515 009"), "MUTZ");
  assert.equal(typeFor(["511 001", "512 002", "999 001"]), "KISS");
  assert.equal(typeOf("12"), "");
});

test("Punkte-Vorschau wie Trigger", () => {
  const dep = "2026-01-01T10:00:00Z", arr = "2026-01-01T11:00:00Z", now = +new Date("2026-01-01T10:30:00Z");
  assert.equal(baseFor("IC"), 10);
  assert.equal(previewPoints({ category: "IC", km: 100, dep, arr, now }), 20);
  assert.equal(previewPoints({ category: "IC", km: 100, dep, arr, now: +new Date("2026-01-01T09:20:00Z") }), 5);
  assert.equal(previewPoints({ category: "IC", km: 100, dep, arr, now: +new Date("2026-01-01T05:00:00Z") }), 1);
  assert.equal(previewPoints({ category: "IC", km: 100, now }), 0);
});

test("CSV", () => {
  const r = parseCSV('\ufeffDatum;Von;Nach\n"17.12.2026";"Bern";"Zürich ""HB"""\n');
  assert.equal(r.length, 2);
  assert.equal(r[1][2], 'Zürich "HB"');
  assert.equal(parseDate("17.12.2026"), "2026-12-17");
  assert.equal(parseDate("2026-02-30"), null);
  assert.deepEqual(guessColumns(r[0]), { date: 0, from: 1, to: 2, train: -1, typ: -1, nrs: -1, note: -1, dep: -1, arr: -1 });
  assert.match(toCSV([["=1+1"]]), /"'=1\+1"/);
});

test("html escaped Werte", () => {
  assert.equal(String(html`<b>${"<i>"}</b>${[1, html`<u>x</u>`]}`), "<b>&lt;i&gt;</b>1<u>x</u>");
  assert.equal(esc(`"'`), "&quot;&#39;");
});

const T = (o) => ({ id: 1, traveled_on: "2026-03-01", km: 10, delay_min: 0, vehicle_numbers: [], stops: [], points: 5, operator: "SBB", category: "IC", ...o });
test("Statistik", () => {
  const trips = [T({ traveled_on: "2026-03-01", vehicle_numbers: ["502 015"] }), T({ traveled_on: "2026-03-02", km: 30, vehicle_numbers: ["502 015", "bla"] }), T({ traveled_on: "2025-12-31", delay_min: 61 })];
  const s = summarize(trips, "2026");
  assert.equal(s.n, 2); assert.equal(s.km, 40); assert.deepEqual(s.vehicles, [["502 015", 2]]);
  assert.equal(s.perMonth[2].value, 40);
  assert.equal(s.streak, 2);
  assert.equal(longestStreak(["2026-01-01", "2026-01-03"]), 1);
  assert.ok(badges(trips).find((b) => b.name === "60 Min. Verspätung").ok);
});

test("Abzeichen: Fortschritt fürs nächste Ziel", () => {
  const b = badges([T({}), T({ traveled_on: "2026-03-02" }), T({ traveled_on: "2026-03-03" })]);
  assert.deepEqual(["10 Fahrten", "5 Tage in Folge"].map((n) => { const x = b.find((y) => y.name === n); return [x.have, x.need, x.ok]; }), [[3, 10, false], [3, 5, false]]);
  assert.equal(b.find((y) => y.name === "Erste Fahrt").have, 1); // nie mehr als das Ziel
  assert.equal(b.find((y) => y.name === "Nachteule (nach 23 Uhr)").need, undefined); // ohne Zählwert
});

test("Formate", () => {
  assert.equal(duration(75), "1 h 15 Min.");
  assert.equal(duration(20), "20 Min.");
  assert.equal(duration(0), "");
  assert.equal(ago(new Date(Date.now() - 5 * 60000)), "vor 5 Min.");
});

test("Linie: Gattung nicht doppelt («SS 7»), Liniennummer statt Zugnummer", () => {
  // Fehler aus dem Feed: Gattung «S» und Zug «S 7» ergab «SS 7»
  assert.equal(lineLabel({ category: "S", train: "S 7" }), "S7");
  assert.equal(lineLabel({ category: "S", train: "s7" }), "S7");
  assert.equal(lineLabel({ category: "S", train: "7" }), "S7");
  assert.equal(lineLabel({ category: "IR", train: "IR 36" }), "IR36");
  assert.equal(lineLabel({ category: "S", train: "SN5" }), "SN5");
  // Live-Kopf zeigte nur «S»: gespeichert ist die Zugnummer (transport.opendata.ch: «018566»), die Linie steht in details.line
  assert.equal(lineLabel({ category: "S", train: "18566" }), "S");
  assert.equal(lineLabel({ category: "S", train: "18566", details: { line: "5" } }), "S5");
  assert.equal(lineLabel({ category: "S", line: "7", train: "18566", details: { line: "5" } }), "S7");
  assert.equal(lineLabel({ category: "", train: "S 7" }), "S7");
  assert.equal(lineLabel({ category: "IC", train: "563" }), "IC");
  assert.equal(lineLabel({}), "");
  // Busse, Trams und internationale Züge behalten auch dreistellige Nummern
  assert.equal(lineLabel({ category: "B", train: "880" }), "B880");
  assert.equal(lineLabel({ category: "EC", train: "164" }), "EC164");
  assert.equal(lineLabel({ category: "RJX", train: "367" }), "RJX367");
  assert.equal(lineKind("s"), "s"); assert.equal(lineKind("RJX"), "ic"); assert.equal(lineKind("IRE"), "ir"); assert.equal(lineKind("BUS"), "");
});

test("Tags und Zusatzangaben", () => {
  assert.deepEqual(tagsOf({ details: { tags: ["a", 3, "b"] } }), ["a", "b"]); assert.deepEqual(tagsOf({}), []);
  assert.deepEqual(buildDetails({ wagon: " 12 ", class: "", checked: true }), { wagon: "12", checked: true });
  assert.deepEqual(buildDetails({}), {});
});

test("CSV: Uhrzeiten lesen und Spalten dazu erkennen", () => {
  for (const [v, t] of [["8:15", "08:15"], ["08.15", "08:15"], ["8h05", "08:05"], ["08:15:30", "08:15"], ["8:15 PM", "20:15"], ["12:05 am", "00:05"], ["02.01.2026 23:59", "23:59"], ["2026-01-02T07:15", "07:15"], ["8.15 Uhr", "08:15"]]) assert.equal(parseTime(v)?.t, t, v);
  assert.equal(parseTime("02.01.2026 23:59").d, "2026-01-02");
  assert.equal(parseTime("2026-01-02T07:15:00Z").iso, "2026-01-02T07:15:00.000Z"); assert.equal(parseTime("2026-01-02 08:15+0100").iso, "2026-01-02T07:15:00.000Z");
  for (const v of ["", "Bern", "02.01.2026", "2026-01-02", "25:00", "8:75", "815", "S 7"]) assert.equal(parseTime(v), null, v);
  const g = (h, r) => { const { date, from, to, dep, arr } = guessColumns(h, [r]); return [date, from, to, dep, arr]; };
  assert.deepEqual(g(["Datum", "Von", "Nach", "Abfahrt", "Ankunft"], ["2.1.2026", "Bern", "Thun", "8:15", "8:33"]), [0, 1, 2, 3, 4]);
  assert.deepEqual(g(["Datum", "Von", "Nach", "Abfahrt", "Ankunft"], ["2.1.2026", "Bern", "Thun", "", "x"]), [0, 1, 2, -1, -1], "keine Uhrzeiten drin");
  assert.deepEqual(g(["departure_time", "arrival_time", "date", "from", "to"], ["8:15", "8:33", "2026-01-02", "Bern", "Thun"]), [2, 3, 4, 0, 1]);
  assert.deepEqual(g(["Abfahrt", "Ankunft", "Von", "Nach"], ["2.1.2026 8:15", "2.1.2026 8:33", "Bern", "Thun"]), [0, 2, 3, 0, 1], "Datum und Uhrzeit in einer Spalte");
});

test("CSV: Leerzeichen vor dem Anführungszeichen, Tab-Zellen, Abfahrtsort", () => {
  assert.deepEqual(parseCSV('a;b\n x; "p;q"\n'), [["a", "b"], [" x", "p;q"]]);
  assert.deepEqual(parseCSV(toCSV([["\tx"], ["-5"], ["=1+1"]])).map((r) => unCell(r[0])), ["\tx", "-5", "=1+1"]);
  const g = guessColumns(["Abfahrtsort", "Ankunftsort", "Datum"]);
  assert.equal(g.from, 0); assert.equal(g.date, 2);
});

test("Pünktlichkeit mit eigener Schwelle", () => {
  const T = [0, 0, 2, 4, 5, 12, 61].map((d, i) => ({ delay_min: d, operator: i < 4 ? "SBB" : "SOB-x" }));
  const p5 = punctuality(T, 5), p1 = punctuality(T, 1);
  assert.equal(p5.late, 3); assert.equal(p5.score, 57.1);
  assert.equal(p1.late, 5); assert.equal(p1.score, 28.6);
  assert.equal(punctuality([], 5).score, null);
  assert.equal(punctuality([{ delay_min: -3 }, { delay_min: null }], 1).score, 100);
});

test("Tatsächliche Ankunft", () => {
  assert.equal(earlyText({ dep: "2026-01-01T10:00:00.000Z", details: { early: 2 } }), "2 Min. zu früh (10:58)");
  const E = { from_station: "A", dep: "2026-01-01T10:00:00Z" }, e2 = { ...E, details: { early: 2 } }; assert.equal(earlyOf(E, [e2]), 2); assert.equal(earlyOf(E, [{ ...e2, from_station: "B" }]), 0); assert.equal(earlyOf(e2), 2); assert.equal(earlyOf(E), 0);
  assert.equal(earlyText({ details: { early: 3 } }), "3 Min. zu früh"); assert.equal(earlyText({ dep: "2026-01-01T10:00:00.000Z", details: {} }), "");
  assert.equal(actualArr({ arr: "2026-01-01T10:00:00.000Z", delay_min: 7 }), "2026-01-01T10:07:00.000Z");
  assert.equal(actualArr({ arr: "2026-01-01T10:00:00.000Z", delay_min: 0 }), null);
  assert.equal(actualArr({ arr: null, delay_min: 7 }), null);
});

test("Kalender-Raster", () => {
  const T = [{ traveled_on: "2026-03-02", km: 30 }, { traveled_on: "2026-03-02", km: 10 }, { traveled_on: "2026-03-05", km: 5 }, { traveled_on: "2025-12-31", km: 7 }];
  const c = calendar(T, { year: "2026", metric: "n" });
  assert.equal(c.weeks.length, 53); assert.ok(c.weeks.every((w) => w.length === 7));
  assert.equal(c.weeks[0][0], null); assert.equal(c.weeks[0][3].date, "2026-01-01"); // Do
  const cells = c.weeks.flat().filter(Boolean);
  assert.equal(cells.length, 365); assert.equal(c.total, 3); assert.equal(c.active, 2); assert.equal(c.max, 2);
  assert.equal(cells.find((x) => x.date === "2026-03-02").level, 4); assert.equal(cells.find((x) => x.date === "2026-03-05").level, 2);
  assert.equal(cells.find((x) => x.date === "2026-03-03").level, 0);
  assert.equal(calendar(T, { year: "2026", metric: "km" }).total, 45);
  assert.equal(c.months.length, 12); assert.equal(c.months[0].label, "Jan");
  const r = calendar(T, { metric: "n", today: "2026-03-10" }); // ohne Jahr: letzte 53 Wochen, keine Zukunft
  assert.ok([53, 54].includes(r.weeks.length)); assert.ok(r.months.every((m, i) => !i || m.col - r.months[i - 1].col >= 4), "Monatsnamen überlappen"); assert.equal(r.weeks.flat().filter(Boolean).at(-1).date, "2026-03-10");
  assert.equal(r.weeks.flat().filter(Boolean).length, 371); assert.equal(r.total, 4);
});

test("Via-Orte werden dort eingefügt, wo sie den kleinsten Umweg ergeben", async () => {
  const { insertVia } = await import("../../js/lib/via.js");
  const hb = { n: "Zürich HB", c: [47.378, 8.54] }, sa = { n: "Sargans", c: [47.045, 9.445] }, bu = { n: "Buchs SG", c: [47.17, 9.479] }, th = { n: "Thalwil", c: [47.292, 8.566] };
  assert.deepEqual(insertVia([hb, sa, bu], [th]).map((s) => s.n), ["Zürich HB", "Thalwil", "Sargans", "Buchs SG"]);
  assert.deepEqual(insertVia([hb, sa], []).map((s) => s.n), ["Zürich HB", "Sargans"]);
});
test("Via-Ort, der schon ein Halt ist, wird ignoriert (keine Schlaufe)", async () => {
  const { insertVia } = await import("../../js/lib/via.js");
  const a = { n: "Zürich HB", c: [47.378, 8.54] }, b = { n: "Sargans", c: [47.045, 9.445] };
  assert.deepEqual(insertVia([a, b], [{ n: "Sargans", c: [47.0448, 9.4463] }]).map((s) => s.n), ["Zürich HB", "Sargans"]);
});
test("Via automatisch: Regel Zürich–Ostschweiz, eigene Angabe und gleiche Fahrten gehen vor", async () => {
  const { viaFor } = await import("../../js/lib/via.js");
  const st = (...n) => n.map((x, i) => ({ n: x, c: [47 + i * 0.1, 8 + i * 0.1] })), mid = (n) => ({ n, c: [47.05, 8.05] });
  const rjx = { id: 1, category: "RJX", from_station: "Zürich HB", to_station: "Buchs SG", stops: st("Zürich HB", "Sargans", "Buchs SG") };
  assert.deepEqual(viaFor(rjx, []).map((v) => v.n), ["Zimmerberg-Basistunnel"]);
  assert.deepEqual(viaFor({ ...rjx, category: "S", stops: st("Zürich HB", "Sargans") }, []), []); // S-Bahn: keine Regel
  assert.deepEqual(viaFor({ ...rjx, stops: st("Zürich HB", "Rapperswil") }, []), []);
  assert.deepEqual(viaFor({ ...rjx, details: { via: [mid("X")] } }, []).map((v) => v.n), ["X"]);
  const other = { id: 2, category: "IC", from_station: "Bern", to_station: "Olten", stops: st("Bern", "Olten"), details: { via: [mid("Y")] } };
  assert.deepEqual(viaFor({ id: 3, category: "IC", from_station: "Bern", to_station: "Olten", stops: st("Bern", "Olten") }, [other]).map((v) => v.n), ["Y"]);
});
test("Via: unpassende Orte (falscher Treffer) werden abgelehnt, auch bei gelernten Fahrten", async () => {
  const { plausibleVia, viaFor } = await import("../../js/lib/via.js");
  const hb = { n: "Zürich HB", c: [47.378, 8.54] }, sa = { n: "Sargans", c: [47.045, 9.445] };
  const th = { n: "Thalwil", c: [47.296, 8.565] }, kr = { n: "Kreuzlingen Hafen", c: [47.649, 9.182] };
  assert.equal(plausibleVia([hb, sa], th), true);
  assert.equal(plausibleVia([hb, sa], kr), false);
  const bad = { id: 1, category: "RJX", from_station: "Zürich HB", to_station: "Sargans", stops: [hb, sa], details: { via: [kr] } };
  assert.deepEqual(viaFor({ id: 2, category: "RJX", from_station: "Zürich HB", to_station: "Sargans", stops: [hb, sa] }, [bad]).map((v) => v.n), ["Zimmerberg-Basistunnel"]); // fällt auf die Regel zurück
});
test("Zacken: hinaus und zurück wird entfernt, normale Linie und lange Schleifen bleiben", async () => {
  const { despike } = await import("../../js/lib/geo.js");
  const m = 1 / 111000; // Grad pro Meter (Breite)
  const west = Array.from({ length: 10 }, (_, i) => [47, 9.44 + i * 0.0001]); // fährt nach Osten
  const spur = Array.from({ length: 12 }, (_, i) => [47, 9.441 + i * 0.0005]); // weiter hinaus (ca. 400 m)
  const back = spur.slice().reverse().map(([a, b]) => [a + 20 * m, b]); // zurück, 20 m daneben
  const north = Array.from({ length: 10 }, (_, i) => [47 + 0.0005 * (i + 1), 9.4415]);
  const line = [...west, ...spur, ...back, ...north];
  const r = despike(line);
  assert.ok(r.length < line.length / 2 + 5, "Ausflug entfernt");
  assert.deepEqual(r[0], line[0]); assert.deepEqual(r[r.length - 1], line[line.length - 1]);
  const straight = Array.from({ length: 50 }, (_, i) => [47 + i * 0.001, 9]);
  assert.deepEqual(despike(straight), straight);
});
test("Schlaufe Sargans: Punkte werden zwischen Sargans und dem Rheintal eingefügt", async () => {
  const { withSchlaufe } = await import("../../js/lib/via.js");
  const n = (...x) => x.map((a) => ({ n: a, c: [47, 9] }));
  assert.deepEqual(withSchlaufe(n("Zürich HB", "Sargans", "Buchs SG")).map((s) => s.n), ["Zürich HB", "Sargans", "Schlaufe Sargans", "Schlaufe Sargans", "Buchs SG"]);
  const rev = withSchlaufe(n("Buchs SG", "Sargans", "Zürich HB"));
  assert.equal(rev[1].n, "Schlaufe Sargans");
  assert.equal(rev.length, 5);
  assert.equal(withSchlaufe(n("Zürich HB", "Sargans", "Chur")).length, 3); // Richtung Chur: keine Schlaufe
  assert.equal(withSchlaufe(n("Chur", "Sargans", "Buchs SG")).length, 3); // von Chur: kommt nicht über die Zürcher Seite
});
test("km: kurze Strecken mit einer Stelle nach dem Komma", async () => {
  const { roundKm, pathKm } = await import("../../js/lib/geo.js");
  assert.equal(roundKm(0.43), 0.4); assert.equal(roundKm(9.96), 10); assert.equal(roundKm(106.4), 106);
  assert.equal(pathKm([{ c: [47.27107, 8.82225] }, { c: [47.26825, 8.81899] }]), 0.4);
});

test("unitsOnRide RhB (echte Antwort, gekürzt): Lok mit Ersatz-EVN wird als Ge 4/4 III 644 erkannt, Wagen zählen als Wagen", () => {
  const at = [{ stopPoint: { name: "Chur", uic: 8509000 } }, { stopPoint: { name: "St. Moritz", uic: 8509253 } }];
  const v = (evn, typeCodeName, vehicleNumber) => ({ formationVehicleAtScheduledStops: at, vehicleIdentifier: { buildTypeCode: evn.slice(0, 2), countryCode: "85", evn, parentEvn: "808500006446", typeCode: 9001, typeCodeName, vehicleNumber } });
  const raw = { formations: [{ formationVehicles: [v("808500006446", "Ge", "644"), v("918500024362", "B", "2436"), v("918500038123", "WR", "3812"), v("918500578045", "At", "57804")] }] };
  assert.deepEqual(unitsOnRide(raw, { n: "Chur", id: "8509000" }, { n: "St. Moritz" }), { units: ["Ge 4/4 III 644"], coaches: 3, filtered: true });
  assert.equal(typeOf("Ge 4/4 III 644"), "Ge 4/4 III");
  assert.equal(typeOf("ABe 8/12 Allegra 3505"), "Allegra");
  assert.equal(typeOf("ABe 4/16 Capricorn 3120"), "Capricorn");
  // SOB-FLIRT: Wagen ohne eigene EVN, nur Parent-EVN (echte Antwort)
  const sob = { formations: [{ formationVehicles: ["ABt526", "B526", "B526", "Bt526"].map((t) => ({ formationVehicleAtScheduledStops: at, vehicleIdentifier: { evn: null, parentEvn: "94 85 7 526 011-2", typeCodeName: t, vehicleNumber: null } })) }] };
  assert.deepEqual(unitsOnRide(sob, null, null).units, ["526 011"]);
});

test("unitsOnRide RhB Capricorn und Glacier Express (echte Antworten, gekürzt)", () => {
  const at = [{ stopPoint: { name: "Chur", uic: 8509000 } }, { stopPoint: { name: "Ilanz", uic: 8509171 } }];
  const v = (evn, parentEvn, typeCodeName, vehicleNumber) => ({ formationVehicleAtScheduledStops: at, vehicleIdentifier: { buildTypeCode: evn.slice(0, 2), countryCode: "85", evn, parentEvn, typeCode: 9001, typeCodeName, vehicleNumber } });
  // RE 7 (Zug 1737): zwei Capricorn in Doppeltraktion
  const re7 = { formations: [{ formationVehicles: [
    v("808500310657", "808500310657", "Be", "31065"), v("808500316654", "808500310657", "Bi", "31665"), v("808500317652", "808500310657", "B", "31765"), v("808500318650", "808500310657", "At", "31865"),
    v("808500310210", "808500310210", "Be", "31021"), v("808500316217", "808500310210", "Bi", "31621"), v("808500317215", "808500310210", "B", "31721"), v("808500318213", "808500310210", "At", "31821"),
  ] }] };
  assert.deepEqual(unitsOnRide(re7, { n: "Chur" }, { n: "Ilanz" }), { units: ["ABe 4/16 Capricorn 3165", "ABe 4/16 Capricorn 3121"], coaches: 6, filtered: true });
  assert.equal(localName("ABe", "31002"), "ABe 4/16 3102");
  assert.equal(typeOf("ABe 4/16 Capricorn 3165"), "Capricorn");
  // GEX 905: Glacier-Wagen haben Ersatz-EVN mit «Baureihe» 104, aber nur 6-stellige Hausnummer
  const gex = { formations: [{ formationVehicles: [v("808500006206", "808500006206", "Ge", "620"), v("918501040458", "808500006206", "Ap", "104045"), v("918501038353", "808500006206", "WRp", "103835"), v("918501040656", "808500006206", "Bp", "104065")] }] };
  assert.deepEqual(unitsOnRide(gex, null, null), { units: ["Ge 4/4 II 620"], coaches: 3, filtered: false });
  // Endwagen ist ein Steuerwagen (ABt / At): S1 1547 und S2 1513 ab Schiers
  const s1 = { formations: [{ formationVehicles: [v("808500318023", "808500318023", "ABt", "31802"), v("808500312026", "808500318023", "B", "31202"), v("808500316027", "808500318023", "Bi", "31602"), v("808500310020", "808500318023", "ABe", "31002")] }] };
  assert.deepEqual(unitsOnRide(s1, null, null), { units: ["ABe 4/16 3102"], coaches: 3, filtered: false });
  const s2 = { formations: [{ formationVehicles: [v("808500318494", "808500318494", "At", "31849"), v("808500317496", "808500318494", "B", "31749"), v("808500316498", "808500318494", "Bi", "31649"), v("808500310491", "808500318494", "Be", "31049")] }] };
  assert.deepEqual(unitsOnRide(s2, null, null), { units: ["ABe 4/16 Capricorn 3149"], coaches: 3, filtered: false });
});

test("Fahrzeuge aus Europa: Länderkürzel, Baureihe, Land", () => {
  assert.equal(parseEvn("91 81 1116 200-5").number, "A 1116 200");
  assert.equal(parseEvn("93 80 5412 013-1").number, "D 412 013");
  assert.equal(parseEvn("94 85 0 511 069-0").number, "511 069");
  assert.equal(typeOf("A 1116 200"), "Taurus");
  assert.equal(typeOf("1116 200"), "Taurus");
  assert.equal(typeOf("D 412 013"), "ICE 4");
  assert.equal(typeOf("D 511 001"), "");
  assert.equal(typeOf("511 069"), "KISS");
  assert.equal(typeOf("482 001"), "Re 482");
  assert.equal(typeOf("Ge 6/6 II 704"), "Ge 6/6 II");
  assert.equal(localName("Ge", "704"), "Ge 6/6 II 704");
  assert.equal(countryOf("D 412 013"), "Deutschland");
  assert.equal(countryOf("511 069"), "Schweiz");
  assert.equal(countryOf("PL 370 001"), "Polen");
  assert.equal(normNr("91 81 1116 200-5"), "A 1116 200");
  assert.equal(normNr("511 069"), "511 069");
  assert.equal(normNr("50 85 20-73 301-4"), "50 85 20-73 301-4");
  // Ausländische Lok in einer Schweizer Formation: keine Ersatz-EVN, normale Lok
  const v = (evn, typeCodeName) => ({ formationVehicleAtScheduledStops: [], vehicleIdentifier: { evn, parentEvn: null, typeCodeName, vehicleNumber: null } });
  assert.deepEqual(unitsOnRide({ formations: [{ formationVehicles: [v("918110160015", "Re"), v("738180900011", "Bt")] }] }, null, null), { units: ["A 1016 001"], coaches: 1, filtered: false });
});

import { PUSH_GROUPS, groupOn, setGroup } from "../../js/lib/pushprefs.js";
test("Mitteilungen: drei Schalter, die Arten dahinter bleiben erhalten", () => {
  assert.deepEqual(PUSH_GROUPS.flatMap((g) => g[1]).sort(), ["checkin", "live", "plan", "social", "sx", "ticker"]);
  assert.ok(PUSH_GROUPS.every((g) => groupOn({}, g[0]) && groupOn(null, g[0])), "nicht gesetzt = an");
  const p = { checkin: true, social: false, ticker: false };
  assert.ok(groupOn(p, "kollegen") && groupOn(p, "fahrt")); assert.ok(!groupOn({ sx: false }, "stoerung"));
  assert.deepEqual(setGroup(p, "stoerung", false), { checkin: true, social: false, ticker: false, sx: false }, "andere unverändert");
  assert.deepEqual(setGroup(p, "fahrt", false), { checkin: true, social: false, ticker: false, live: false });
});

import { operatorChoices } from "../../js/lib/types.js";
test("Betreiber-Vorschläge: bekannte plus eigene, ohne Doppel und Nummern", () => {
  const o = operatorChoices(["sbb", "SBB-Infra", "Appenzeller Bahnen", "11", ""]);
  assert.ok(o.includes("SBB") && o.includes("Appenzeller Bahnen"));
  assert.equal(o.filter((x) => x.toLowerCase() === "sbb").length, 1);
  assert.ok(!o.includes("11"));
});

test("Neue Baureihen: SOB 526, SZU, RBS, AB und Seilbahn; Flottenalbum", async () => {
  const { FLEET, fleetNumbers } = await import("../../js/lib/types.js");
  // SOB 526 ohne Betreiber: Nummer reicht
  assert.equal(typeOf("526 001"), "FLIRT"); assert.equal(typeOf("526 063"), "FLIRT");
  assert.equal(typeOf("526 130"), "Traverso"); assert.equal(typeOf("526 215"), "Traverso");
  assert.equal(typeOf("526 680"), "GTW"); assert.equal(typeOf("503 015"), "Astoro"); assert.equal(typeOf("552 571"), "Be 552");
  // Von Hand: Name oder nur Nummer mit Betreiber
  assert.equal(normNr("Walzer 1003"), "ABe 4/12 Walzer 1003");
  assert.equal(normNr("ABE 4/12 1003"), "ABe 4/12 Walzer 1003");
  assert.equal(normNr("4005", "Appenzeller Bahnen"), "ABe 8/12 Tango 4005");
  assert.equal(normNr("7", "RBS"), "Be 4/10 Worbla 7");
  assert.equal(normNr("NEXT 25"), "RABe 4/12 NExT 25");
  assert.equal(normNr("Seconda 70"), "Be 4/12 Seconda 70");
  assert.equal(normNr("2", "SZU"), "Felseneggbahn Kabine 2");
  assert.equal(normNr("7"), "7"); // ohne Betreiber nicht raten
  assert.equal(normNr("511 069", "RBS"), "511 069");
  assert.equal(typeOf("ABe 4/12 Walzer 1003"), "Walzer"); assert.equal(typeOf("Be 4/10 Worbla 7"), "Worbla");
  assert.equal(typeOf("RABe 4/12 NExT 25"), "NExT"); assert.equal(typeOf("Be 4/12 Seconda 70"), "Seconda");
  assert.equal(typeOf("Felseneggbahn Kabine 1"), "Luftseilbahn Adliswil–Felsenegg");
  // Formation: RBS-Nummern nur mit bekanntem Betreiber, RhB wie bisher
  assert.equal(localName("Be", "7", "RBS"), "Be 4/10 Worbla 7"); assert.equal(localName("Be", "7"), "Be 7");
  assert.equal(localName("ABe", "31002", "RhB"), "ABe 4/16 3102");
  // Album: jede Nummer erkennt ihr eigenes Album wieder
  for (const f of FLEET) for (const n of fleetNumbers(f)) assert.ok(typeOf(n), `${f[0]}: ${n} ohne Typ`);
  assert.ok(fleetNumbers(FLEET.find((f) => f[0].startsWith("Traverso"))).includes("526 101"));
  assert.ok(new Set(FLEET.map((f) => f[3])).size >= 6);
});

test("editDetails: Bearbeiten behält alle Angaben, auch unbekannte; nur Formularfelder ersetzt", () => {
  const old = { tr: { id: 1 }, rs: "tr", rv: 4, ojp: { j: "a" }, wpos: 2, neu: true, wagon: "7", seat: "12", ticket: "GA", tags: ["x"], checked: true, via: [{ n: "Thalwil", c: [1, 2] }] };
  assert.deepEqual(editDetails(old, { wagon: "", class: "", ticket: "GA", checked: false }),
    { tr: { id: 1 }, rs: "tr", rv: 4, ojp: { j: "a" }, wpos: 2, neu: true, ticket: "GA", seat: "12", tags: ["x"], via: [{ n: "Thalwil", c: [1, 2] }] });
  const v = editDetails(old, {}, { via: [], viaChanged: true });
  assert.deepEqual([v.via, v.rv, v.rs, v.tr], [undefined, undefined, undefined, { id: 1 }]);
  assert.deepEqual(editDetails(null, { ticket: "Halbtax" }), { ticket: "Halbtax" });
  assert.deepEqual(editDetails([1], {}), {});
});

import { seriesOnly } from "../../js/lib/types.js";
import { overlapping, doubt } from "../../js/lib/tripedit.js";
test("Fahrzeugnummer: Schreibweisen vereinheitlicht, Unbekanntes bleibt", () => {
  for (const [a, b] of [["500-013", "500 013"], ["500013", "500 013"], ["500.013", "500 013"], ["RABe 511 040", "511 040"], ["511 069-0", "511 069"], ["526-118", "526 118"], ["d147 565", "D 147 565"], ["1116-200", "1116 200"], ["A 1116 200", "A 1116 200"],
    ["4098", "4098"], ["999-013", "999-013"], ["Ge 4/4 II 627", "Ge 4/4 II 627"], ["26-94 012", "26-94 012"], ["526", "526"]]) assert.equal(normNr(a), b, a);
  assert.equal(seriesOnly(["526"], "SOB"), "526"); assert.equal(seriesOnly(["526 118"], "SOB"), ""); assert.equal(seriesOnly(["526"], "VBZ"), ""); assert.equal(seriesOnly(["526"], ""), "");
});
test("Überschneidung: Rückfrage erst ab mehr als 5 Minuten, Verspätung zählt mit", () => {
  const T = (id, dep, arr, x = {}) => ({ id, category: "IC", train: "5", from_station: "A", to_station: "B", dep: `2026-12-16T${dep}:00Z`, arr: `2026-12-16T${arr}:00Z`, delay_min: 0, ...x });
  const a = T(1, "13:43", "14:32");
  assert.equal(overlapping(T(2, "13:55", "14:16"), [a])?.id, 1); assert.equal(overlapping(T(2, "13:00", "13:55"), [a])?.id, 1, "auch umgekehrt");
  assert.equal(overlapping(T(2, "14:32", "15:00"), [a]), null); assert.equal(overlapping(T(2, "14:28", "15:00"), [a]), null, "knapper Umstieg");
  assert.equal(overlapping(T(2, "14:20", "15:00", { delay_min: 10 }), [a]), null, "verspäteter Anschluss");
  assert.equal(overlapping(a, [a]), null, "nicht mit sich selbst"); assert.equal(overlapping({ dep: null, arr: null }, [a]), null); assert.equal(overlapping(T(2, "13:55", "14:16"), [{}]), null);
  assert.match(doubt(T(2, "13:55", "14:16"), [a])[1], /IC 5 A – B, 14:43 bis 15:32.*14:55 bis 15:16/);
  assert.equal(doubt(T(2, "15:00", "15:16", { category: "IR", operator: "SOB", vehicle_numbers: ["526"] }), [a])[0], "Nummer unvollständig");
  assert.equal(doubt(T(2, "15:00", "15:16", { category: "B", operator: "BLS", vehicle_numbers: ["526"] }), [a]), null);
});

import { clashes } from "../../js/lib/tripedit.js";
test("Überschneidungen nach dem Import: alle Paare mit einer neuen Fahrt", () => {
  const T = (id, dep, arr, x = {}) => ({ id, dep: `2026-11-02T${dep}:00Z`, arr: `2026-11-02T${arr}:00Z`, delay_min: 0, ...x });
  const L = [T(1, "05:56", "06:14"), T(2, "05:58", "06:12"), T(3, "06:21", "06:28"), T(4, "06:26", "07:00"), { id: 5, dep: null, arr: null }, T(6, "10:00", "14:00"), T(7, "11:00", "11:10"), T(8, "12:00", "12:30")];
  assert.deepEqual(clashes(L).map((p) => p.map((t) => t.id)), [[6, 8], [6, 7], [1, 2]]);
  assert.deepEqual(clashes(L, (t) => t.id === 2).map((p) => p.map((t) => t.id)), [[1, 2]]);
  assert.deepEqual(clashes(L, (t) => t.id === 3), []);
});

{
  const { wagenText, wagenWahl } = await import("../../js/lib/tripedit.js");
  test("Wagen auf der Fahrt-Seite: Nummer, sonst von vorne gezählt, sonst Position; wählbar nur heute", () => {
    assert.deepEqual([{ wagon: "7", wpos: 3, wv: 2 }, { wpos: 6, wv: 5 }, { wpos: 4 }, {}, null].map(wagenText), ["7", "5. von vorne", "4. Fahrzeug", "", ""]);
    const t = (o, w) => wagenWahl({ wait: w, details: { fz: { no: "1", date: "2026-12-31", ...o } } }, "2026-12-31");
    assert.deepEqual([t({}), t({ date: "2026-12-30" }), t({ no: "" }), t({}, true), wagenWahl({}, "2026-12-31")], [true, false, false, false, false]);
  });
}
