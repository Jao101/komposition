import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { requestXML, parseBoard, tripInfoXML, parseTrack, sliceTrack, sliceTrackVia, sliceTrackPart } from "../../supabase/functions/timetable/ojp.js";
// Hinweis: Die Antwort-Datei ist von Hand nach der Schnittstellen-Beschreibung gebaut, keine echte Antwort.
const xml = readFileSync(new URL("../fixtures/ojp-ser.xml", import.meta.url), "utf8");

test("Anfrage: Haltestelle, Zeit und Sonderzeichen", () => {
  const x = requestXML("8507000", "2026-12-17T20:00:00.000Z", 40, "2026-12-17T19:59:00Z");
  assert.match(x, /<siri:StopPointRef>8507000<\/siri:StopPointRef>/);
  assert.match(x, /<DepArrTime>2026-12-17T20:00:00.000Z<\/DepArrTime>/);
  assert.match(requestXML("1<2", "x"), /1&lt;2/);
});
test("Antwort: nur Züge, Verspätung, Gleis, Halte", () => {
  const b = parseBoard(xml, "train");
  assert.equal(b.length, 1);
  const t = b[0];
  assert.equal(t.name, "IC 61"); assert.equal(t.category, "IC"); assert.equal(t.number, "61"); assert.equal(t.trainNumber, "861"); assert.equal(t.to, "Interlaken Ost");
  assert.equal(t.stop.delay, 3); assert.equal(t.stop.platform, "7");
  assert.deepEqual(t.passList.map((p) => p.station.name), ["Bern", "Thun", "Spiez & Co"]);
  assert.equal(t.passList[1].delay, 3);
});
test("Koordinaten: über StopPointRef, StopPlaceRef und Name", () => {
  const p = parseBoard(xml, "train")[0].passList;
  assert.deepEqual(p[0].station.coordinate, { type: "WGS84", x: 46.94884, y: 7.43913 }); // Bern: über StopPointRef
  assert.deepEqual(p[1].station.coordinate, { type: "WGS84", x: 46.75493, y: 7.62955 }); // Thun: über den Namen
  assert.equal(p[2].station.coordinate.x, 46.68); // Spiez: über Name
  assert.equal(parseBoard("<StopEvent><ThisCall><CallAtStop><StopPointName><Text>X</Text></StopPointName><ServiceDeparture><TimetabledTime>2026-12-17T20:03:00Z</TimetabledTime></ServiceDeparture></CallAtStop></ThisCall></StopEvent>")[0].passList[0].station.coordinate, null);
});
test("Antwort: Bus über den Filter, unbekannter Inhalt gibt leer", () => {
  assert.equal(parseBoard(xml, "bus")[0].to, "Ostermundigen");
  assert.deepEqual(parseBoard("<x/>", "train"), []);
});

test("Fahrt-Kennung wird mitgegeben", () => {
  const x = xml.replace("<Service><OperatingDayRef>2026-12-17</OperatingDayRef>", "<Service><OperatingDayRef>2026-12-17</OperatingDayRef><JourneyRef>ch:1:sjyid:100001:861-001</JourneyRef>");
  assert.deepEqual(parseBoard(x, "train")[0].ojp, { j: "ch:1:sjyid:100001:861-001", d: "2026-12-17" });
});
test("Streckenverlauf: Anfrage, Auswertung ohne Doppelpunkt, Zuschnitt auf Ein- und Ausstieg", () => {
  assert.match(tripInfoXML("a<b", "2026-12-18"), /<IncludeTrackProjection>true<\/IncludeTrackProjection>/);
  assert.match(tripInfoXML("a<b", "2026-12-18"), /a&lt;b/);
  const line = parseTrack(readFileSync(new URL("../fixtures/ojp-tir.xml", import.meta.url), "utf8"));
  assert.equal(line.length, 5); assert.deepEqual(line[0], [47.3786, 8.5368]);
  const cut = sliceTrack(line, [47.3786, 8.5368], [47.445, 8.56]);
  assert.deepEqual(cut.map((p) => p[0]), [47.3786, 47.39, 47.4119, 47.445]);
  assert.equal(sliceTrack(line, [47.445, 8.56], [47.3786, 8.5368]), null); // falsche Richtung
  assert.deepEqual(parseTrack("<x/>"), []);
});

test("Schleife: Linie fährt zweimal am Einstieg vorbei, es zählt die Stelle direkt vor dem nächsten Halt", () => {
  // OPC bei Punkt 0 und bei Punkt 6; Schleife dazwischen; Fracht bei Punkt 8; Ziel bei Punkt 12
  const O = [47.45235, 8.56555], F = [47.45256, 8.57216], Z = [47.45093, 8.59598];
  const line = [O, [47.4505, 8.5640], [47.4485, 8.5630], [47.4490, 8.5660], [47.4510, 8.5670], [47.4520, 8.5660], O, [47.4524, 8.5690], F, [47.4528, 8.5750], [47.4530, 8.5800], [47.4515, 8.5890], Z];
  const cut = sliceTrackVia(line, [O, F, Z]);
  assert.equal(cut.length, 2 + (12 - 6 - 1)); // Start O + Punkte 7..11 + Ziel
  assert.deepEqual(cut[1], line[7]);
  // nur Einstieg und Ausstieg: gleiche Wahl
  assert.deepEqual(sliceTrack(line, O, Z)[1], line[7]);
});
test("Zuschnitt: Reihenfolge der Halte passt nicht zur Linie", () => {
  const line = [[47.0, 8.0], [47.01, 8.0], [47.02, 8.0]];
  assert.equal(sliceTrackVia(line, [[47.02, 8.0], [47.0, 8.0]]), null);
});
test("Liniennummer und Verkehrsmittel: Bus nur mit Nummer, Tram, Schiff, S-Bahn", () => {
  const ev = (mode, name, extra = "") => `<StopEvent><ThisCall><CallAtStop><StopPointName><Text>A</Text></StopPointName><ServiceDeparture><TimetabledTime>2026-12-17T20:03:00Z</TimetabledTime></ServiceDeparture></CallAtStop></ThisCall><Service><Mode><PtMode>${mode}</PtMode></Mode><PublishedServiceName><Text>${name}</Text></PublishedServiceName>${extra}</Service></StopEvent>`;
  const one = (m, n, e) => parseBoard(ev(m, n, e))[0];
  assert.deepEqual([one("bus", "733").category, one("bus", "733").number], ["B", "733"]);
  assert.deepEqual([one("tram", "Tram 4").category, one("tram", "Tram 4").number], ["T", "4"]);
  assert.deepEqual([one("water", "BAT 3").category, one("water", "BAT 3").number], ["BAT", "3"]);
  assert.deepEqual([one("rail", "S2", "<TrainNumber>18234</TrainNumber>").category, one("rail", "S2").number], ["S", "2"]);
  assert.equal(one("rail", "IC 5").category, "IC");
});
test("Betreiber: bestätigte Nummern als Kurzname, unbekannte leer", async () => {
  const { operatorName } = await import("../../supabase/functions/timetable/ojp.js");
  assert.equal(operatorName("ojp:11"), "SBB"); assert.equal(operatorName("ojp:838"), "VZO"); assert.equal(operatorName("ojp:65"), "THURBO"); assert.equal(operatorName("ojp:72"), "RhB"); assert.equal(operatorName("ojp:99999"), ""); assert.equal(operatorName(""), "");
  // Lücken aus dem Betrieb (Dez. 2026), dazu Teile desselben Unternehmens
  for (const [nr, n] of [[74, "RegionAlps"], [814, "RegionAlps"], [48, "MGB"], [93, "MGB"], [142, "SMC"], [244, "LGJ"], [262, "Aletsch Bahnen AG"], [138, "Bus Ostschweiz"], [882, "Stadtbus Winterthur"], [204, "SZU"], [827, "Bernmobil"]]) assert.equal(operatorName("ojp:" + nr), n);
  assert.equal(operatorName("ojp:420"), "", "TILO bleibt leer, sonst fehlt die Wagenreihung");
});
test("Betreiber aus dem Fahrplan sind schon die Kürzel der App", async () => {
  const { OPERATORS } = await import("../../supabase/functions/timetable/betreiber.js"), { shortOp } = await import("../../js/lib/viaduct.js");
  assert.deepEqual(Object.values(OPERATORS).filter((n) => shortOp(n) !== n || !n), []); assert.ok(Object.keys(OPERATORS).length > 500);
});
test("Zug ins Ausland: SBB-Verlauf endet an der Grenze → Stück bis zum letzten Halt auf der Linie", () => {
  // Linie Buchs SG → Feldkirch (endet dort), Halte bis Wien
  const buchs = [47.16973, 9.47851], fk = [47.24098, 9.6041], ldk = [47.15518, 9.81415], wien = [48.18464, 16.3784];
  const line = [buchs, [47.19, 9.52], [47.22, 9.57], fk];
  assert.equal(sliceTrackVia(line, [buchs, fk, ldk, wien]), null);
  const cut = sliceTrackPart(line, [buchs, fk, ldk, wien]);
  assert.deepEqual(cut, [buchs, [47.19, 9.52], [47.22, 9.57], fk]);
  // nur ein Halt auf der Linie: nichts
  assert.equal(sliceTrackPart(line, [buchs, ldk, wien]), null);
  // aus dem Ausland in die Schweiz: hinterer Teil
  assert.deepEqual(sliceTrackPart([...line].reverse(), [wien, ldk, fk, buchs]).at(-1), buchs);
});
