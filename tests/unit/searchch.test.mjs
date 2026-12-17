import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { zurichISO, stationsFrom, boardFrom, whenParams } from "../../js/lib/searchch.js";
import { stopsOf } from "../../js/lib/stops.js";

const fx = (n) => JSON.parse(fs.readFileSync(new URL("../fixtures/" + n, import.meta.url), "utf8"));

test("Schweizer Zeit mit Sommer-/Winterzeit", () => {
  assert.equal(zurichISO("2026-12-17 21:02:00"), "2026-12-17T21:02:00+01:00");
  assert.equal(zurichISO("2026-07-01 12:00:00"), "2026-07-01T12:00:00+02:00");
  assert.equal(zurichISO("2026-03-29 03:30:00"), "2026-03-29T03:30:00+02:00"); // nach dem Wechsel
  assert.equal(zurichISO("2026-10-25 01:30:00"), "2026-10-25T01:30:00+02:00"); // vor dem Wechsel
  assert.equal(zurichISO(null), null); assert.equal(zurichISO("Quatsch"), null);
  assert.equal(new Date(zurichISO("2026-12-17 21:02:00")).toISOString(), "2026-12-17T20:02:00.000Z");
});

test("Bahnhöfe im Format des Hauptdienstes", () => {
  const L = stationsFrom(fx("sc-loc.json"));
  assert.ok(L.length >= 2); assert.equal(L[0].id, "8503110"); assert.equal(L[0].name, "Rapperswil SG");
  assert.ok(Math.abs(L[0].coordinate.x - 47.22) < 0.1 && Math.abs(L[0].coordinate.y - 8.81) < 0.1, "x = Breite, y = Länge");
  const N = stationsFrom(fx("sc-near.json"));
  assert.ok(N.every((s) => s.id), "Einträge ohne Nummer (Adressen) fallen weg"); assert.equal(N[0].distance, 0);
  assert.deepEqual(stationsFrom(null), []);
});

test("Abfahrtstafel im Format des Hauptdienstes", () => {
  const data = fx("sc-board.json"), B = boardFrom(data);
  assert.equal(B.length, data.connections.length);
  const j = B[0];
  assert.equal(j.category, "S"); assert.equal(j.number, "5"); assert.equal(j.name, "018582"); assert.equal(j.to, "Zug");
  assert.match(j.stop.departure, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+0[12]:00$/); assert.equal(j.stop.platform, data.connections[0].track);
  assert.equal(j.passList[0].station.name, "Rapperswil SG"); assert.ok(j.passList.length > 2);
  // stopsOf (Ausstiegsliste des Check-ins) kommt damit zurecht
  const P = stopsOf(j, { name: "Rapperswil SG" });
  assert.equal(P[0].n, "Rapperswil SG"); assert.ok(P.slice(1).every((p) => p.n)); assert.ok(P.at(-1).t, "letzter Halt hat eine Zeit");
  assert.ok(P.slice(1).every((p) => !p.c || (p.c[0] > 45 && p.c[0] < 48.5)), "Koordinaten: Breite zuerst");
  assert.equal(boardFrom({ connections: [{ time: "2026-12-17 08:00:00", dep_delay: "+4" }] })[0].stop.delay, 4);
  assert.deepEqual(boardFrom(null), []);
});

test("Datum für die Abfrage", () => {
  assert.equal(whenParams("2026-12-01T08:15"), "&date=12/01/2026&time=08:15");
  assert.equal(whenParams("2026-12-01 08:15"), "&date=12/01/2026&time=08:15");
  assert.equal(whenParams(""), "");
});
