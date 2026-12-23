import test from "node:test";
import assert from "node:assert/strict";
import { passOf, passStats, openPass, endAfter, spent, upgradeOn, suggest, openFor, passDays, abroad, monthOf } from "../../js/lib/passes.js";
import { worthOf } from "../../js/lib/worth.js";
import { inCH } from "../../js/lib/chborder.js";
import { cleanAbos } from "../../js/lib/fares.js";

let n = 0;
const T = (ticket, on, cls = "", o = {}) => ({ id: ++n, from_station: "A", to_station: "B" + n, dep: on + "T08:00:00Z", arr: on + "T08:30:00Z", traveled_on: on, category: "S", stops: [], details: { ticket, class: cls }, price: null, ...o });
const IR = { id: 1, kind: "pass", name: "Interrail", price: 300, days: 4, starts_on: "2026-09-26", ends_on: "2026-11-25" }, UP = { id: 2, kind: "upgrade", price: 33, starts_on: "2026-09-06", ends_on: "2026-09-06" };
const E = { f: [20, 10, 34, 17], ids: [1, 2], m: 0 };

test("Pass: Reisetage, Kosten pro Tag und Fahrt, nur im Zeitraum und mit diesem Billett", () => {
  const L = [T("Interrail", "2026-09-26"), T("interrail Global", "2026-09-26"), T("Interrail", "2026-10-11"), T("Interrail", "2026-12-01"), T("GA", "2026-10-01"), T("", "2026-10-01")];
  assert.deepEqual(passStats(IR, L), { trips: 3, used: 2, perDay: 150, perTrip: 100 }); assert.equal(passStats({ ...IR, price: null }, L).perDay, null); assert.equal(passStats(IR, []).perTrip, null);
  assert.equal(passOf(L[3], [IR]), null); assert.equal(passOf(L[5], [IR]), null);
  assert.deepEqual(openPass(L, [IR]), { name: "Interrail", n: 1, starts_on: "2026-12-01", ends_on: "2026-12-01", days: 1 }); assert.equal(openPass(L.slice(0, 3), [IR]), null);
});
test("Ende nach Monaten, auch am Monatsende", () => {
  assert.equal(endAfter("2026-09-26", 2), "2026-11-25"); assert.equal(endAfter("2026-12-01", 1), "2026-12-31"); assert.equal(endAfter("2027-01-31", 1), "2027-02-28"); assert.equal(endAfter("2026-12-15", 3), "2027-03-14");
});
test("Tages-Upgrade zählt einmal pro Tag, nur 1. Klasse; Pass-Fahrten zählen beim Pass", () => {
  const NO = cleanAbos(null), L = [T("GA", "2026-09-06", "1. Klasse"), T("GA", "2026-09-06", "1. Klasse", { dep: "2026-09-06T12:00:00Z" }), T("GA", "2026-09-07", "1. Klasse"), T("Interrail", "2026-10-01")];
  const w = worthOf(L, NO, () => E, [IR, UP]); assert.deepEqual([w.full, w.pay, w.trips, w.pass, w.open], [102, 40, 3, 1, 0]); assert.deepEqual(w.by, [["GA", 3, 62]]);
  assert.equal(worthOf([T("GA", "2026-09-06", "2. Klasse")], NO, () => E, [UP]).pay, 0, "2. Klasse braucht kein Upgrade"); assert.equal(worthOf([T("Halbtax", "2026-09-06", "1. Klasse")], NO, () => E, [UP]).pay, 43, "Halbtax 2. Klasse und Upgrade");
  assert.equal(worthOf([T("GA", "2026-09-06", "1. Klasse", { price: 33 })], NO, () => E, [UP]).pay, 33, "eigener Preis: nicht doppelt");
  assert.equal(spent([IR, UP]), 333); assert.equal(spent([IR, UP], "2027"), 0); assert.equal(upgradeOn("2026-09-07", [UP]), null);
});
test("Landesgrenze: Orte nahe der Grenze", () => {
  const IN = [[47.65, 9.17], [47.698, 8.633], [47.547, 7.589], [45.832, 9.031], [46.21, 6.142], [47.453, 9.638], [46.949, 7.439]], OUT = [[47.759, 8.841], [47.737, 8.968], [47.658, 9.177], [47.544, 9.681], [47.652, 8.573], [46.115, 8.296], [47.139, 9.522], [48.784, 9.182]];
  assert.ok(IN.every(inCH)); assert.ok(!OUT.some(inCH)); assert.equal(inCH(null), null);
});
const G = (on, a, b, o = {}) => T("", on, "", { stops: [{ n: "a", c: a }, { n: "b", c: b }], ...o }), CH1 = [46.949, 7.439], CH2 = [47.378, 8.54], D1 = [47.759, 8.841], D2 = [48.784, 9.182];
const BW = { id: 5, kind: "pass", name: "Baden-Württemberg-Ticket", price: 29.5, currency: "EUR", area: "abroad", days: null, starts_on: "2026-12-05", ends_on: "2026-12-05" };
test("Vorschlag: Tagesbillett im Ausland automatisch, in der Schweiz nicht, auch in der Nacht danach", () => {
  const s = (t, P = [BW], L = []) => suggest(t, P, L).map((x) => [x.p.name, x.auto]);
  assert.deepEqual(s(G("2026-12-05", D1, D2)), [["Baden-Württemberg-Ticket", true]]); assert.deepEqual(s(G("2026-12-05", CH1, CH2)), []); assert.deepEqual(s(G("2026-12-06", D1, D2)), []);
  assert.deepEqual(s(G("2026-12-06", D1, D2, { dep: "2026-12-06T00:30:00Z" })), [["Baden-Württemberg-Ticket", true]], "1.30 Uhr"); assert.equal(abroad(G("2026-12-05", CH1, D1)), true); assert.equal(abroad(T("", "2026-12-05")), null);
  const DAY = { ...BW, id: 6, name: "Tageskarte", area: "ch" }; assert.deepEqual(s(G("2026-12-05", CH1, CH2), [BW, DAY]), [["Tageskarte", true]]); assert.deepEqual(s(G("2026-12-05", CH1, CH2), [{ ...BW, area: "all" }]), [["Baden-Württemberg-Ticket", false]]);
  const P = { ...IR, area: "all" }, x = G("2026-10-01", D1, D2); assert.deepEqual(s(x, [P]), [["Interrail", false]], "würde einen Reisetag verbrauchen"); assert.deepEqual(s(x, [P], [T("Interrail", "2026-10-01")]), [["Interrail", true]]);
});
test("Passende Fahrten ohne Billett; Währungen getrennt; gleicher Name an zwei Tagen", () => {
  const L = [G("2026-12-05", D1, D2), G("2026-12-05", CH1, CH2), G("2026-12-05", D2, D1, { details: { ticket: "Deutschlandticket" } }), G("2026-12-05", D2, D1, { price: 5 })]; assert.deepEqual(openFor(BW, L).map((x) => [x.t.id, x.auto]), [[L[0].id, true]]);
  assert.equal(spent([IR, BW]), 300); assert.equal(spent([IR, BW], "2026", "EUR"), 29.5); assert.deepEqual(monthOf("2027-02-14"), ["2027-02-01", "2027-02-28"]);
  const B2 = { ...BW, id: 7, starts_on: "2026-12-06", ends_on: "2026-12-06" }, t = T("Baden-Württemberg-Ticket", "2026-12-06"); assert.equal(passOf(t, [BW, B2]).id, 7); assert.equal(passStats(B2, [t], [BW, B2]).trips, 1); assert.equal(passStats(BW, [t], [BW, B2]).trips, 0);
});
test("Fahrten zum Auswählen: alle im Zeitraum nach Tag und Zeit, auch mit anderem Billett", () => {
  const L = [T("Interrail", "2026-10-02", "", { dep: "2026-10-02T12:00:00Z" }), T("Interrail", "2026-10-02"), T("", "2026-10-01"), T("GA", "2026-10-03"), T("Interrail", "2026-12-01"), T("GA", "2026-09-25")];
  assert.deepEqual(passDays(IR, L).map((x) => [x.day, x.trips.map(({ t, on }) => [t.id, on])]), [["2026-10-01", [[L[2].id, false]]], ["2026-10-02", [[L[1].id, true], [L[0].id, true]]], ["2026-10-03", [[L[3].id, false]]]]);
});
