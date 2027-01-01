import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseCSV } from "../../js/lib/csv.js";
import { isViaduct, records, stationsOf, toTrip, zonedIso, modeOf, shortOp, inCountry } from "../../js/lib/viaduct.js";

const rows = parseCSV(fs.readFileSync(new URL("../fixtures/viaduct-trips.csv", import.meta.url), "utf8"));
const R = records(rows);

test("Viaduct-Datei erkennen", () => {
  assert.ok(isViaduct(rows[0]));
  assert.ok(!isViaduct(["Datum", "Von", "Nach"]));
  assert.equal(R.length, 5);
});

test("Ortszeit mit Zeitzone → UTC (Sommer, Winter, London)", () => {
  assert.equal(zonedIso("2026-07-04", "07:10", "Europe/Paris"), "2026-07-04T05:10:00.000Z");
  assert.equal(zonedIso("2026-12-21", "07:10", "Europe/Zurich"), "2026-12-21T06:10:00.000Z");
  assert.equal(zonedIso("2026-08-01", "08:00", "Europe/London"), "2026-08-01T07:00:00.000Z");
  assert.equal(zonedIso("2026-03-29", "03:30", "Europe/Zurich"), "2026-03-29T01:30:00.000Z", "Tag der Umstellung");
  assert.equal(zonedIso("", "07:00"), null);
});

test("Zug: Linie, Zugnummer, Betreiber, Verspätung, Pendeln, Zwischenhalt mit Koordinaten", () => {
  const coords = new Map([["Rapperswil SG", [47.2249, 8.8167]], ["Zürich HB", [47.3779, 8.5403]], ["Meilen", [47.2696, 8.6436]]]);
  const t = toTrip(R[0], coords);
  assert.equal(t.dep, "2026-07-04T05:10:00.000Z"); assert.equal(t.arr, "2026-07-04T05:41:00.000Z");
  assert.deepEqual([t.category, t.train, t.details.line, t.operator, t.delay_min, t.km], ["S", "18766", "7", "SBB", 3, 33.2]);
  assert.deepEqual(t.details.tags, ["pendeln"]); assert.equal(t.details.class, "2. Klasse"); assert.equal(t.details.viaduct, "900001");
  assert.deepEqual(t.stops.map((s) => s.n), ["Rapperswil SG", "Zürich HB"], "ein Zwischenhalt unbekannt: keiner, die App ergänzt alle aus dem Fahrplan");
  assert.equal(t.vehicle_type, "DTZ"); assert.equal(t.is_private, true);
});

test("Tram, Schiff, Ausland; abgesagt und verpasst fallen weg", () => {
  const tram = toTrip(R[1]), ship = toTrip(R[2]), gb = toTrip(R[3]);
  assert.deepEqual([tram.category, tram.train, tram.details.line, tram.operator], ["T", "4", "4", "VBZ"]);
  assert.deepEqual([ship.category, ship.details.class, ship.note], ["BAT", "1. Klasse", "Sonnig"]);
  assert.equal(gb.dep, "2026-08-01T07:00:00.000Z"); assert.equal(gb.category, "AZUMA");
  assert.equal(toTrip(R[4]), null);
  assert.ok(toTrip({ ...R[1], status: "Completed" })); assert.equal(toTrip({ ...R[1], status: "Missed" }), null, "verpasst: nicht gefahren");
  assert.equal(modeOf("Metro"), "metro"); assert.equal(modeOf("Bus"), "bus"); assert.equal(modeOf("???"), "rail");
  assert.equal(shortOp("BLS AG"), "BLS"); assert.equal(shortOp("Eigenes"), "Eigenes");
  for (const [l, k] of [["Aargau Verkehr", "AVA"], ["Aare Seeland mobil (snb)", "ASm"], ["Transports de Martigny et Régions (mc)", "TMR"], ["Transports Publics Neuchâtelois SA (tn)", "TRN"], ["Eigenes (abc)", "Eigenes (abc)"]]) assert.equal(shortOp(l), k);
  for (const [l, k] of [["Verkehrsbetriebe Zürichsee und Oberland", "VZO"], ["SNCF VOYAGEURS", "SNCF"], ["DB Regio AG, Regio Südwest", "DB"], ["DB Regio Baden-Württemberg", "DB"], ["Basler Verkehrsbetriebe", "BVB"], ["Transports Publics Genevois", "TPG"], ["Transports publics fribourgeois", "TPF"], ["DB Regiobus Bayern", "DB Regiobus Bayern"], ["VZO", "VZO"], ["OEBB Personenverkehr AG Kundenservice", "ÖBB"], ["DB Regio AG Baden-Württemberg", "DB"], ["DB Fernverkehr AG", "DB"], [null, ""]]) assert.equal(shortOp(l), k);
});

test("Bahnhöfe für die Suche, Länderprüfung", () => {
  const L = stationsOf(R);
  assert.ok(L.some(([n, c]) => n === "York" && c === "GB"));
  assert.equal(new Set(L.map((x) => x[0])).size, L.length);
  assert.ok(inCountry([47.37, 8.54], "CH")); assert.ok(!inCountry([51.5, -0.1], "CH")); assert.ok(inCountry([1, 1], "XX"), "unbekanntes Land: nicht prüfen");
});

test("Gattung in der Zugnummer wird getrennt", () => {
  const t = toTrip({ ...R[0], line_number: "", train_code: "IR 2028", train_type: "IR" });
  assert.deepEqual([t.category, t.train], ["IR", "2028"]);
  const f = toTrip({ ...R[0], line_number: "", train_code: "TER96121", train_type: "" });
  assert.deepEqual([f.category, f.train], ["TER", "96121"]);
});

test("Viaduct: Gattung, Zugnummer und Linie auseinanderhalten", async () => {
  const { service, lineBook, vehicleType } = await import("../../js/lib/viaduct.js");
  const go = (...a) => { const v = service(...a); return [v.category, v.train, v.line].join("|"); };
  assert.equal(go("DB S1", "", "DB"), "S|1|1");
  assert.equal(go("IC 529", "529"), "IC|529|", "Zugnummer ist nicht die Linie");
  assert.equal(go("L3", "TER23484"), "TER|23484|");
  assert.equal(go("S N5", ""), "SN|5|5");
  assert.equal(go("S15", "19569"), "S|19569|15");
  const book = lineBook([{ category: "IC", train: "529", details: { line: "5" } }, { category: "IC", train: "700", details: { line: "1" } }, { category: "IC", train: "700", details: { line: "8" } }]);
  assert.deepEqual([book.get("IC529"), book.get("IC700")], ["5", ""]);
  assert.equal(vehicleType("SBB RABDe 502", "SBB").includes("Dosto"), true);
});

test("Viaduct: Fahrzeugnummern in der Schreibweise der App, Typ aus der Nummer", async () => {
  const { vehicleNumbers } = await import("../../js/lib/viaduct.js"), { pairUp, fill } = await import("../../js/lib/trwl.js");
  for (const [x, want] of [["RABe 511 040", ["511 040"]], ["511040", ["511 040"]], ["511 040-1 | 511 041", ["511 040", "511 041"]], ["514 012/514 013", ["514 012", "514 013"]], ["514 012 + 514 012", ["514 012"]], ["", []], [undefined, []]]) assert.deepEqual(vehicleNumbers(x, "SBB"), want, String(x));
  const t = toTrip({ ...R[0], vehicles: "", vehicle_numbers: "RABe 514 012" }); assert.deepEqual([t.vehicle_numbers, t.vehicle_type], [["514 012"], "DTZ"]);
  // Die Fahrt gibt es schon: nur die Nummer kommt dazu; eine eingetragene bleibt
  const h = { id: 5, ...t, vehicle_numbers: [], vehicle_type: "DTZ", details: { class: "2. Klasse" } }, { fresh, pairs } = pairUp([t], [h]);
  assert.equal(fresh.length, 0); assert.deepEqual(fill(pairs[0][1], pairs[0][0]), { vehicle_numbers: ["514 012"], details: { class: "2. Klasse", viaduct: "900001" } });
  assert.equal(fill({ ...h, vehicle_numbers: ["514 099"] }, t).vehicle_numbers, undefined);
});

test("Viaduct: gleichnamige Haltestelle in einer anderen Stadt gibt keinen Strich quer durchs Land und keine doppelte Fahrt", async () => {
  const r = { trip_id: "9", status: "Completed", mode: "tram", departure_date: "2026-11-01", departure_time: "14:13", arrival_date: "2026-11-01", arrival_time: "14:16", from_station_name: "Johanneskirche", to_station_name: "Heinrich-von-Stephan-Straße", from_station_country: "DE", to_station_country: "DE", line_number: "4", distance_km: "367" };
  const t = toTrip(r, new Map([["Johanneskirche", [48.8315, 9.1756]], ["Heinrich-von-Stephan-Straße", [52.0421, 10.3858]]]));
  assert.deepEqual([t.stops.map((s) => s.c), t.km], [[null, null], 0]);
  const h = { id: 7, traveled_on: "2026-11-01", dep: t.dep, arr: t.arr, train: "4", from_station: "Freiburg, Johanneskirche", to_station: "Freiburg, H.-von-Stephan-Straße", details: { trwl: 1 }, stops: [{ n: "Freiburg, Johanneskirche", c: [47.9892, 7.8479] }, { n: "Freiburg, H.-von-Stephan-Straße", c: [47.9863, 7.8368] }] };
  const { pairUp } = await import("../../js/lib/trwl.js"), { fresh, pairs } = pairUp([t], [h]); assert.deepEqual([fresh.length, pairs[0]?.[1].id], [0, 7]);
  const near = toTrip({ ...r, distance_km: "0.9" }, new Map([["Johanneskirche", [47.9892, 7.8479]], ["Heinrich-von-Stephan-Straße", [47.9863, 7.8368]]])); assert.deepEqual([near.stops[0].c, near.km], [[47.9892, 7.8479], .9]);
});
