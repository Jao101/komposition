import test from "node:test";
import assert from "node:assert/strict";
import { ticketKind, ticketName, klOf, pickTrips, TICKETS } from "../../js/lib/tickets.js";
import { costOf, worthOf, unitsOf } from "../../js/lib/worth.js";
import { cleanAbos } from "../../js/lib/fares.js";

let n = 0;
const T = (ticket, o = {}) => ({ id: ++n, from_station: "A", to_station: "B", dep: "2026-12-01T08:00:00+01:00", arr: "2026-12-01T08:30:00+01:00", traveled_on: "2026-12-01", category: "S", stops: [], details: ticket ? { ticket } : {}, price: null, ...o });
const E = { f: [20, 10, 34, 17], ids: [1, 2], m: 0 }, GA = cleanAbos({ ga: true }), NO = cleanAbos(null);

test("Billett-Art, auch für frei getippte Texte", () => {
  assert.deepEqual(TICKETS.map(([k]) => ticketKind(k)), ["", "ga", "ga", "half", "full", "free", "free", "free", "own", "own", "own", "free"]);
  assert.deepEqual(["GA 2. Klasse", "GA FVP", "Baden-Württemberg-Ticket", "Halbtax", "Spartageskarte Halbtax", "Einzelbillett"].map(ticketKind), ["ga", "ga", "own", "half", "own", "full"]);
  assert.equal(ticketName("Halbtax"), "Einzelbillett mit Halbtax"); assert.equal(ticketName("Interrail"), "Interrail");
  assert.equal(ticketName("Einzelbillett"), "Einzelbillett"); assert.equal(ticketName("Einzelbillett", true), "Einzelbillett ohne Halbtax"); assert.equal(ticketName("GA", true), "GA");
});
test("Billett der Fahrt zählt vor den Abos, eigener Preis vor allem", () => {
  const pay = (t, a) => costOf(E, [t], a).pay;
  assert.equal(pay(T(""), GA), 0); assert.equal(pay(T("Halbtax"), GA), 10); assert.equal(pay(T("Einzelbillett"), GA), 20); assert.equal(pay(T("GA"), NO), 0);
  assert.equal(pay(T("Sparbillett"), GA), null); assert.equal(pay(T("Sparbillett", { price: 7.4 }), GA), 7.4); assert.equal(pay(T("", { price: 3 }), GA), 3);
  assert.equal(costOf({ ...E, m: 1 }, [T("GA")], NO).pay, 10); const one = (ticket, a) => { const c = costOf(E, [T("", { details: { ticket, class: "1. Klasse" } })], a); return [c.full, c.pay, c.up]; };
  assert.deepEqual(one("GA", NO), [34, 7, true], "Klassenwechsel: (34 − 20) / 2"); assert.deepEqual(one("GA 1. Klasse", NO), [34, 0, false]); assert.deepEqual(one("GA", cleanAbos({ ga: true, kl: "1" })), [34, 0, false]);
  assert.deepEqual(one("", GA), [34, 7, true], "ohne Billett, GA 2. Klasse im Profil"); assert.deepEqual(one("Strecken-Abo", NO), [34, 14, true]); assert.deepEqual(one("Gratis", NO), [34, 0, false]);
  assert.equal(costOf({ ...E, f: [3, 2.4, 5, 4] }, [T("", { details: { ticket: "GA", class: "1. Klasse" } })], NO).pay, 2, "mindestens CHF 2"); assert.equal(klOf(T(""), cleanAbos({ kl: "1" })), "1");
});
test("Summe: Tageskarte einmal pro Tag bezahlt, fehlende Preise gezählt, nach Billett", () => {
  const L = [T("Tageskarte", { price: 25 }), T("Tageskarte", { dep: "2026-12-01T12:00:00+01:00" }), T("Tageskarte", { traveled_on: "2026-12-02", dep: "2026-12-02T12:00:00+01:00" }), T("GA", { dep: "2026-12-03T12:00:00+01:00" })];
  const w = worthOf(L, NO, () => E); assert.deepEqual([w.full, w.pay, w.trips, w.open], [60, 25, 3, 1]); assert.deepEqual(w.by, [["Tageskarte", 2, 15], ["GA", 1, 20]]);
});
test("Anderes Billett ist kein gemeinsames Billett; häufige Strecken zuerst", () => {
  const b = (tk) => T(tk, { from_station: "B", to_station: "C", dep: "2026-12-01T08:40:00+01:00", arr: "2026-12-01T09:00:00+01:00" });
  assert.equal(unitsOf([T("GA"), b("GA")]).length, 1); assert.equal(unitsOf([T("GA"), b("Halbtax")]).length, 2);
  const x = T("", { from_station: "X", to_station: "Y", dep: "2026-11-01T08:00:00+01:00" }), w = worthOf([x, T(""), T("", { dep: "2026-12-05T08:00:00+01:00" })], NO, () => undefined);
  assert.deepEqual(w.todo.map((u) => u[0].from_station), ["A", "X"]);
});
test("Sammel-Auswahl nach Zeitraum", () => {
  const L = [T("", { traveled_on: "2026-01-01" }), T("GA", { traveled_on: "2026-06-01" }), T("", { traveled_on: "2026-12-31" })];
  assert.equal(pickTrips(L, {}).length, 2); assert.equal(pickTrips(L, { from: "2026-02-01", only: false }).length, 2); assert.equal(pickTrips(L, { from: "2026-02-01", to: "2026-07-01" }).length, 0);
});
