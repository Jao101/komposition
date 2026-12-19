import test from "node:test";
import assert from "node:assert/strict";
import { toICS } from "../../js/lib/ics.js";

const NOW = new Date("2026-12-19T08:00:00Z");
const trip = { id: 7, traveled_on: "2026-12-18", dep: "2026-12-18T09:02:00+01:00", arr: "2026-12-18T10:28:00+01:00", category: "IC", train: "IC 5",
  from_station: "Zürich HB", to_station: "Bern", km: 120, delay_min: 3, vehicle_numbers: ["511 069"], vehicle_type: "RABe 511", note: "Mit Kaffee, gut; sehr" };

test("toICS: Termin mit Zeiten in UTC, CRLF, Escaping", () => {
  const s = toICS([trip], NOW);
  assert.ok(s.startsWith("BEGIN:VCALENDAR\r\n") && s.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(s), "nur CRLF");
  const u = s.replace(/\r\n /g, "");
  assert.match(u, /DTSTART:20261218T080200Z/);
  assert.match(u, /DTEND:20261218T092800Z/);
  assert.match(u, /UID:fahrt-7@komposition/);
  assert.match(u, /SUMMARY:🚆 IC 5 Zürich HB → Bern/);
  assert.match(u, /Mit Kaffee\\, gut\\; sehr/);
  assert.match(u, /RABe 511/);
});

test("toICS: ohne Zeiten ganztägig, lange Zeilen gefaltet", () => {
  const s = toICS([{ id: 8, traveled_on: "2026-12-31", from_station: "A", to_station: "B", note: "x".repeat(200) }], NOW);
  assert.match(s, /DTSTART;VALUE=DATE:20261231/);
  assert.match(s, /DTEND;VALUE=DATE:20270101/);
  for (const l of s.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
});
