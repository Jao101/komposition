import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { stationsFromTr, boardFromTr, tripFromTr, cutLine, parseLine, decodePolyline, isTr, inSwitzerland } from "../../js/lib/transitous.js";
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
  assert.equal(rjx.to, "Flughafen Wien Bahnhof");
  assert.ok(rjx.tr.trip && rjx.stop.departure && rjx.passList.length === 1);
  const ice = B.filter((j) => j.category === "ICE" && j.trainNumber === "1219");
  assert.equal(ice.length, 1, "ICE 1219 doppelt (AT- und DE-Datensatz)");
  assert.ok(ice[0].rt, "Variante mit Echtzeit soll gewinnen");
});

test("Transitous: Halte ab dem Einstieg und echter Laufweg", () => {
  const B = boardFromTr(fx("tr-stoptimes.json")), j = B.find((j) => j.category === "RJX");
  const t = tripFromTr(fx("tr-trip.json"), j);
  assert.equal(t.passList[0].station.name, "Wien Meidling", "Einstieg muss Meidling sein, nicht Feldkirch");
  assert.equal(t.passList.at(-1).station.name, "Flughafen Wien Bahnhof");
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
