import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { requestXML, parseBoard } from "../../supabase/functions/timetable/ojp.js";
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
  assert.equal(t.name, "IC 61"); assert.equal(t.category, "IC"); assert.equal(t.number, "861"); assert.equal(t.to, "Interlaken Ost");
  assert.equal(t.stop.delay, 3); assert.equal(t.stop.platform, "7");
  assert.deepEqual(t.passList.map((p) => p.station.name), ["Bern", "Thun", "Spiez & Co"]);
  assert.equal(t.passList[1].delay, 3);
});
test("Antwort: Bus über den Filter, unbekannter Inhalt gibt leer", () => {
  assert.equal(parseBoard(xml, "bus")[0].to, "Ostermundigen");
  assert.deepEqual(parseBoard("<x/>", "train"), []);
});
