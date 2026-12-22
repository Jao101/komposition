import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { stationsFromTr, boardFromTr, tripFromTr, cutLine, parseLine, decodePolyline, isTr, inSwitzerland, delayAt } from "../../js/lib/transitous.js";
import { stopsOf } from "../../js/lib/stops.js";

const fx = (n) => JSON.parse(fs.readFileSync(new URL("../fixtures/" + n, import.meta.url)));

test("Transitous: Bahnhöfe ohne Schweizer Halte, mit tr:-Kennung", () => {
  const L = stationsFromTr(fx("tr-geocode.json"));
  assert.ok(L.length > 0);
  assert.equal(L[0].name, "Wien Meidling");
  assert.ok(isTr(L[0].id) && L[0].coordinate.x > 48 && L[0].country === "AT");
  assert.equal(stationsFromTr([{ type: "STOP", id: "x", name: "Rapperswil SG", lat: 47.2, lon: 8.8, country: "CH" }]).length, 0);
  assert.equal(stationsFromTr([{ type: "STOP", id: "a", name: "Paris Gare du Nord", lat: 48.88, lon: 2.355, country: "FR" }, { type: "STOP", id: "b", name: "Paris Gare du Nord", lat: 48.881, lon: 2.356, country: "FR" }]).length, 1, "doppelter Bahnhof");
  assert.equal(stationsFromTr([{ type: "STOP", id: "x", name: "Rapperswil SG", lat: 47.2, lon: 8.8, country: "CH" }], { keepCH: true }).length, 1);
});

test("Transitous: Linienname zerlegen", () => {
  assert.deepEqual(parseLine("IC 850", "IC 850", "LONG_DISTANCE"), { category: "IC", number: "850", trainNumber: "850" });
  assert.deepEqual(parseLine("RJX 569", "RJX 569", "HIGHSPEED_RAIL"), { category: "RJX", number: "569", trainNumber: "569" });
  assert.deepEqual(parseLine("S80", "", "SUBURBAN"), { category: "S", number: "80", trainNumber: "" });
  assert.deepEqual(parseLine("RE3 (3344)", "3344", "REGIONAL_RAIL"), { category: "RE", number: "3", trainNumber: "3344" });
  assert.equal(parseLine("18", "", "TRAM").category, "T");
  assert.deepEqual(parseLine("AVE 03263", "03263", "HIGHSPEED_RAIL"), { category: "AVE", number: "3263", trainNumber: "3263" });
  assert.equal(parseLine("gyorsvonat 10", "", "REGIONAL_RAIL").category, "");
});

test("Transitous: Abfahrtstafel im opendata-Format", () => {
  const B = boardFromTr(fx("tr-stoptimes.json"));
  assert.ok(B.length >= 5);
  const rjx = B.find((j) => j.category === "RJX");
  assert.ok(rjx, "RJX fehlt");
  assert.equal(rjx.trainNumber, "569");
  assert.equal(rjx.to, "Flughafen Wien");
  assert.ok(rjx.tr.trip && rjx.stop.departure && rjx.passList.length === 1);
  const ice = B.filter((j) => j.category === "ICE" && j.trainNumber === "1219");
  assert.equal(ice.length, 1, "ICE 1219 doppelt (AT- und DE-Datensatz)");
  assert.ok(ice[0].rt, "Variante mit Echtzeit soll gewinnen");
});

test("Transitous: Halte ab dem Einstieg und echter Laufweg", () => {
  const B = boardFromTr(fx("tr-stoptimes.json")), j = B.find((j) => j.category === "RJX");
  const t = tripFromTr(fx("tr-trip.json"), j);
  assert.equal(t.passList[0].station.name, "Wien Meidling", "Einstieg muss Meidling sein, nicht Feldkirch");
  assert.equal(t.passList.at(-1).station.name, "Flughafen Wien");
  assert.ok(t.line.length > 1000, "Laufweg zu kurz");
  const P = stopsOf({ ...j, passList: t.passList }, { name: "Wien Meidling" });
  const c = cutLine(t.line, P);
  assert.ok(c, "Ausschnitt fehlt");
  assert.ok(c.km > 15 && c.km < 40, "km unplausibel: " + c.km);
});

test("Transitous: Laufweg nur aus Geraden wird nicht übernommen", () => {
  const stops = [{ c: [48, 16] }, { c: [48.1, 16.1] }, { c: [48.2, 16.2] }];
  assert.equal(cutLine(stops.map((s) => s.c), stops), null);
});

test("Polyline dekodieren", () => {
  assert.deepEqual(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});

test("Schweiz grob erkennen", () => {
  assert.ok(inSwitzerland(47.22, 8.82));
  assert.ok(!inSwitzerland(48.18, 16.37));
});

test("Ortszeit: Uhrzeit in der Zeitzone des Bahnhofs, Kürzel nur bei Abweichung", async () => {
  const { hm, localDate, shiftInput, depTz, arrTz } = await import("../../js/lib/format.js");
  const d = "2026-12-18T21:27:00Z";
  assert.equal(hm(d), "22:27");
  assert.equal(hm(d, "Europe/Vienna"), "22:27", "gleiche Zeit wie die Schweiz: ohne Kürzel");
  assert.match(hm(d, "Europe/London"), /^21:27 \S+/);
  assert.match(hm(d, "Europe/Helsinki"), /^23:27 \S+/);
  assert.equal(hm(d, "Kein/Ort"), "22:27", "unbekannte Zone: Schweizer Zeit");
  assert.equal(localDate("2026-12-18T23:30:00Z", "Europe/London"), "2026-12-18");
  assert.equal(localDate("2026-12-18T23:30:00Z", "Europe/Zurich"), "2026-12-19");
  assert.equal(shiftInput("2026-12-18T23:45", 30), "2026-12-19T00:15");
  const t = { stops: [{ n: "London", z: "Europe/London" }, { n: "Paris", z: "Europe/Paris" }] };
  assert.equal(depTz(t), "Europe/London"); assert.equal(arrTz(t), "Europe/Paris"); assert.equal(depTz({ stops: [] }), "");
});

test("Ortszeit: eingegebene Zeit im Ausland wird als Ortszeit gelesen", async () => {
  const { zurichISO } = await import("../../js/lib/searchch.js");
  assert.equal(zurichISO("2026-12-18 08:00"), "2026-12-18T08:00:00+01:00");
  assert.equal(zurichISO("2026-12-18 08:00", "Europe/London"), "2026-12-18T08:00:00+00:00");
  assert.equal(zurichISO("2026-07-01 08:00", "Europe/Helsinki"), "2026-07-01T08:00:00+03:00");
});

const ps = (n, x, y) => ({ station: { name: n, coordinate: x ? { type: "WGS84", x, y } : null } });
test("Grenze: Schweizer Halteliste mit Transitous verlängern", async () => {
  const { extendPassList, sameTrain } = await import("../../js/lib/transitous.js");
  const own = [ps("Zürich HB", 47.378, 8.54), ps("Sargans", 47.045, 9.446), ps("Buchs SG", 47.168, 9.479), ps("Feldkirch", 47.241, 9.6)];
  const more = [ps("Zürich HB", 47.378, 8.54), ps("Sargans", 47.045, 9.446), ps("Buchs SG", 47.168, 9.479), ps("Feldkirch Bahnhof", 47.2405, 9.6002), ps("Bludenz Bahnhof", 47.155, 9.82), ps("Wien Hauptbahnhof", 48.185, 16.378)];
  const out = extendPassList(own, more);
  assert.deepEqual(out.map((p) => p.station.name), ["Zürich HB", "Sargans", "Buchs SG", "Feldkirch", "Bludenz Bahnhof", "Wien Hauptbahnhof"]);
  // anderer Zug (anderer Einstieg oder Gegenrichtung): nichts anhängen
  const wrong = [ps("Zürich HB", 47.378, 8.54), ps("Baden", 47.476, 8.307), ps("Aarau", 47.391, 8.051)];
  assert.equal(extendPassList([ps("Zürich HB", 47.378, 8.54), ps("Winterthur", 47.5, 8.72), ps("Sennhof-Kyburg", 47.47, 8.77)], wrong).length, 3);
  assert.equal(extendPassList(own, [ps("Bern", 46.95, 7.44), ...more.slice(1)]).length, 4);
  // gleicher Zug: Nummer und Abfahrt ± 2 min
  const j = { name: "000161", number: "000161", category: "RJX", stop: { departure: "2026-12-19T06:40:00+01:00" } };
  const c = [{ category: "RJX", trainNumber: "161", number: "161", stop: { departure: "2026-12-19T05:40:00Z" } }, { category: "RJX", trainNumber: "163", number: "163", stop: { departure: "2026-12-19T05:40:00Z" } }, { category: "RJX", trainNumber: "161", number: "161", stop: { departure: "2026-12-19T06:40:00Z" } }];
  assert.deepEqual(sameTrain(j, c), [c[0]]);
});

test("Grenze: echtes Ziel statt Grenzbahnhof auf der Schweizer Tafel", async () => {
  const { realDestinations } = await import("../../js/lib/transitous.js");
  const dep = "2026-12-19T06:40:00+01:00";
  const board = [
    { name: "000161", number: "000161", category: "RJX", to: "Feldkirch", stop: { departure: dep } },
    { name: "000740", number: "000740", category: "IC", to: "Bern", stop: { departure: dep } },
    { name: "000284", number: "000284", category: "IC", to: "Singen (Hohentwiel)", stop: { departure: dep } },
  ];
  const rows = [
    { category: "RJX", trainNumber: "161", number: "161", to: "Feldkirch", stop: { departure: "2026-12-19T05:40:00Z" } }, // Schweizer Datensatz, auch abgeschnitten
    { category: "RJX", trainNumber: "161", number: "161", to: "Wien Hauptbahnhof", stop: { departure: "2026-12-19T05:40:00Z" } },
    { category: "IC", trainNumber: "740", number: "740", to: "Bern", stop: { departure: "2026-12-19T05:40:00Z" } },
    { category: "IC", trainNumber: "284", number: "284", to: "Hauptbahnhof", stop: { departure: "2026-12-19T05:40:00Z" } }, // zu allgemein
  ];
  assert.deepEqual(realDestinations(board, rows), ["Wien Hauptbahnhof", null, null]);
});

test("Haltestellennamen: Anhängsel weg, Namen ohne Ort ergänzen", async () => {
  const { cleanName, isGenericName, placeName } = await import("../../js/lib/transitous.js");
  assert.equal(cleanName("Engen Bahnhof"), "Engen");
  assert.equal(cleanName("Horb Bahnhof/ZOB"), "Horb");
  assert.equal(cleanName("Singen (Htw) Bahnhof"), "Singen (Htw)");
  assert.equal(cleanName("Wien Hauptbahnhof"), "Wien Hauptbahnhof");
  assert.equal(cleanName("Hauptbahnhof"), "Hauptbahnhof");
  assert.equal(cleanName("Zürich HB"), "Zürich HB");
  assert.ok(isGenericName("Hauptbahnhof") && isGenericName("Bahnhof/ZOB") && isGenericName("hbf"));
  assert.ok(!isGenericName("Stuttgart Hauptbahnhof") && !isGenericName("Engen"));
  const c = [48.7841, 9.1817];
  const rev = [
    { name: "Stuttgart Hauptbahnhof", lat: 48.7838, lon: 9.1813, areas: [{ name: "Stuttgart", adminLevel: 6, default: true }] },
    { name: "Hauptbahnhof (Pariser Platz)", lat: 48.786, lon: 9.18, areas: [] },
  ];
  assert.equal(placeName("Hauptbahnhof", rev, c), "Stuttgart Hauptbahnhof");
  // kein voller Treffer: Ort + Name
  assert.equal(placeName("Bahnhof", [{ name: "Busbahnhof", lat: 48.7838, lon: 9.1813, areas: [{ name: "Deutschland", adminLevel: 2 }, { name: "Ulm", adminLevel: 6, default: true }] }], c), "Ulm Bahnhof");
  // Treffer zu weit weg: nichts
  assert.equal(placeName("Hauptbahnhof", [{ name: "Stuttgart Hauptbahnhof", lat: 48.9, lon: 9.3, areas: [] }], c), null);
});

test("delayAt: Live-Verspätung am Ausstieg aus Transitous", () => {
  const s = (name, lat, lon, sch, real) => ({ name, lat, lon, scheduledArrival: sch, arrival: real });
  const data = { legs: [{ realTime: true, from: s("Feldkirch", 47.24, 9.6, null, null),
    intermediateStops: [s("Innsbruck Hauptbahnhof", 47.263, 11.401, "2026-12-19T12:00:00Z", "2026-12-19T12:07:00Z")],
    to: s("Wien Hauptbahnhof", 48.185, 16.376, "2026-12-19T17:00:00Z", "2026-12-19T17:12:00Z") }] };
  assert.equal(delayAt(data, { n: "Innsbruck Hbf", c: [47.2632, 11.4012] }), 7);
  assert.equal(delayAt(data, { n: "Wien Hauptbahnhof" }), 12);
  assert.equal(delayAt(data, { n: "Bern" }), null);
  assert.equal(delayAt({ legs: [{ ...data.legs[0], realTime: false }] }, { n: "Wien Hauptbahnhof" }), null);
});

test("Halte mit Ankunft und Abfahrt; am Grenzbahnhof kommt die Abfahrt aus der Verlängerung", async () => {
  const { stopsOf } = await import("../../js/lib/stops.js"), { extendPassList } = await import("../../js/lib/transitous.js"), p = (name, arrival, departure) => ({ station: { name, coordinate: null }, arrival, departure });
  const L = extendPassList([p("Zürich", null, "2026-12-18T08:00:00Z"), p("Singen", "2026-12-18T09:00:00Z", null)], [p("Zürich", null, "2026-12-18T08:00:00Z"), p("Singen", "2026-12-18T09:00:00Z", "2026-12-18T09:05:00Z"), p("Stuttgart", "2026-12-18T11:00:00Z", null)]);
  assert.deepEqual(stopsOf({ passList: L }, { name: "Zürich" }).map((s) => [s.n, s.t.slice(11, 16), s.ab?.slice(11, 16)]), [["Zürich", "08:00", undefined], ["Singen", "09:00", "09:05"], ["Stuttgart", "11:00", undefined]]);
});
