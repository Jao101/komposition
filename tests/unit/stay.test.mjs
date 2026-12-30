import test from "node:test";
import assert from "node:assert/strict";
import { stayConns, cleanStay } from "../../js/lib/stay.js";
import { planFrom, stayText, changeText } from "../../js/lib/plans.js";
import { planStatus } from "../../js/lib/planlive.js";
const eq = assert.deepEqual, T = Date.parse("2026-12-30T14:00:00Z"), z = (m) => new Date(T + m * 6e4).toISOString(); // 15:00 in der Schweiz
const con = (a, b, d, e, name) => ({ from: { departure: z(d) }, to: { arrival: z(e) }, sections: [{ journey: { name, category: "B", passList: [] }, departure: { station: { id: a, name: a }, departure: z(d) }, arrival: { station: { id: b, name: b }, arrival: z(e) } }] });
const bahn = [con("Berg", "Tal", 5, 14, "1"), con("Berg", "Tal", 40, 49, "2"), con("Berg", "Tal", 100, 109, "3")], bus = [con("Tal", "Ziel", 15, 30, "11"), con("Tal", "Ziel", 53, 70, "12"), con("Tal", "Ziel", 113, 130, "13"), con("Tal", "Ziel", 173, 190, "14")];
const calls = [], min = (w) => (w ? (Date.parse(w + ":00+01:00") - T) / 6e4 : 0), mm = (x) => (Date.parse(x) - T) / 6e4;
const get = async (a, b, when, arr) => { calls.push([a, b, when, arr]); const L = a === "Berg" ? bahn : bus; return L.filter((c) => (arr ? mm(c.to.arrival) <= min(when) : mm(c.from.departure) >= min(when))); };
const zeiten = (L) => L.map((c) => { const p = planFrom(c); return p.legs.map((l) => l.name).join("+"); });

test("Aufenthalt: auch die frühere Bahn, danach der nächste Bus, wenig Anfragen", async () => {
  calls.length = 0; const L = await stayConns(get, "Berg", "Tal", "Ziel", { when: "2026-12-30T15:00", min: 30 });
  eq(zeiten(L), ["1+12", "2+13", "3+14"]); eq(calls.length, 2, "ein Blick in den zweiten Teil reicht");
  const p = planFrom(L[0]); eq(p.legs.map((l) => l.stay), [undefined, 30]); eq(stayText(p.legs, 1), "39 Min. Aufenthalt in Tal"); eq(changeText(p.legs), "39\u00a0Min. Aufenthalt"); eq(p.from_station + p.to_station, "BergZiel");
});
test("Aufenthalt mit Ankunftszeit: späteste passende Bahn", async () => {
  eq(zeiten(await stayConns(get, "Berg", "Tal", "Ziel", { when: "2026-12-30T17:20", arr: true, min: 30 })), ["1+12", "2+13"]);
});
test("Aufenthalt: Fussweg zählt nicht dazu, ohne zweiten Teil kein Treffer", async () => {
  const zuFuss = async (a) => (a === "Berg" ? [{ ...bahn[0], to: { arrival: z(24) } }] : bus.filter((c) => mm(c.from.departure) >= 0));
  eq(zeiten(await stayConns(zuFuss, "Berg", "Tal", "Ziel", { min: 30 })), ["1+13"], "24 + 30 ist nach 53");
  eq(await stayConns(async (a) => (a === "Berg" ? bahn : []), "Berg", "Tal", "Ziel", { min: 30 }), []);
});
test("Aufenthalt: Umstiege zählen getrennt, Dauer wird begrenzt", () => {
  const l = (a, b, d, e, stay) => ({ from: { n: a }, to: { n: b }, dep: z(d), arr: z(e), ...(stay ? { stay } : {}) });
  eq(changeText([l("A", "B", 0, 10), l("B", "C", 20, 30), l("C", "D", 90, 99, 45)]), "1 Umstieg · 1\u00a0h\u00a000\u00a0Min. Aufenthalt"); eq(changeText([l("A", "B", 0, 9)]), "direkt"); eq(changeText([l("A", "B", 0, 9), l("B", "C", 12, 20)]), "1 Umstieg");
  eq([cleanStay("30"), cleanStay(-4), cleanStay("x"), cleanStay(9999)], [30, 0, 0, 720]);
});
test("Reise mit Aufenthalt live: normal, kürzer als gewünscht, zu knapp", () => {
  const P = { legs: [{ from: { n: "Berg" }, to: { n: "Tal" }, dep: z(5), arr: z(14), category: "PB" }, { from: { n: "Tal" }, to: { n: "Ziel" }, dep: z(53), arr: z(70), category: "B", stay: 30 }] };
  const S = (da) => planStatus(P, [da ? { x: false, d: 0, da } : null, null], null, T).legs[0].change;
  eq([S(0).t, S(0).k], ["39 Min. Aufenthalt in Tal", ""]); eq([S(15).t, S(15).k], ["Nur noch 24 Min. Aufenthalt in Tal", "warn"]); eq([S(36).k, S(36).s], ["warn", "knapp"]); eq(S(45).s, "weg");
});
