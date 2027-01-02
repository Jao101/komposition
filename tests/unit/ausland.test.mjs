import test from "node:test";
import assert from "node:assert/strict";
import { nameOf, segments, placeAbroad, abroadNow, look, grow, within, inBox } from "../../js/lib/ausland.js";

const enc = (P) => { let o = "", a = 0, b = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ""; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }; for (const [x, y] of P) { const i = Math.round(x * 1e5), j = Math.round(y * 1e5); o += e(i - a) + e(j - b); a = i; b = j; } return o; };
const T0 = Date.parse("2027-01-02T12:00:00Z"), iso = (m) => new Date(T0 + m * 6e4).toISOString();
const seg = (o = {}) => ({ trips: [{ tripId: o.id || "a", routeShortName: o.n || "S1" }], mode: o.mode || "REGIONAL_RAIL", to: { name: o.to || "B", tz: "Europe/Berlin" }, departure: iso(o.a ?? -10), arrival: iso(o.b ?? 10), scheduledDeparture: iso(o.a ?? -10), scheduledArrival: iso((o.b ?? 10) - (o.late || 0)), realTime: o.late !== undefined, polyline: enc(o.P || [[51, 7], [51, 7.2]]) });

test("Namen: Zugnummer in Klammern, FlixTrain, leer", () => {
  assert.deepEqual(nameOf("RE19 (20000)"), { line: "RE19", nr: "20000" }); assert.deepEqual(nameOf("FlixTrain FLX20"), { line: "FLX20", nr: "" }); assert.deepEqual(nameOf("(476)"), { line: "(476)", nr: "" }); assert.equal(nameOf("TGV INOUI 5500").line, "TGV 5500"); assert.deepEqual(nameOf("CS300401"), { line: "Zug", nr: "CS300401" }); assert.equal(nameOf("").line, "Zug");
});
test("Nur Züge: U-Bahn, Tram, Bus und Ausfälle fehlen", () => {
  const m = segments(["SUBWAY", "TRAM", "BUS", "COACH", "METRO", "HIGHSPEED_RAIL"].map((mode, i) => seg({ id: mode, n: "X" + i, mode })).concat({ ...seg({ id: "weg" }), cancelled: true }, null, {}));
  assert.deepEqual([...m.keys()], ["METRO", "HIGHSPEED_RAIL"]); assert.equal(m.get("HIGHSPEED_RAIL").T.far, true); assert.equal(segments({ error: 1 }).size, 0);
});
test("Ort: halber Weg in halber Zeit, am Bahnhof zwischen zwei Abschnitten, danach weg", () => {
  const r = segments([seg({ late: 4 }), seg({ a: 12, b: 20, P: [[51, 7.2], [51, 7.4]] })]).get("a");
  const x = placeAbroad(r, T0); assert.ok(Math.abs(x.p[1] - 7.1) < 1e-4); assert.equal(x.late, 240);
  assert.ok(Math.abs(placeAbroad(r, T0 + 11 * 6e4).p[1] - 7.2) < 1e-4); assert.equal(placeAbroad(r, T0 + 11 * 6e4).late, null); assert.equal(placeAbroad(r, T0 + 21 * 6e4), null); assert.equal(placeAbroad(r, T0 - 16 * 6e4), null);
});
test("Gleicher Zug behält beim Neuladen sein Objekt", () => { const a = segments([seg()]), b = segments([seg({ late: 2 })], a); assert.equal(a.get("a"), b.get("a")); assert.equal(b.get("a").legs.length, 1); });
test("Doppelte aus zwei Datensätzen zählen einmal, Gegenzüge bleiben", () => {
  assert.equal(segments([seg(), seg({ id: "b" })]).size, 1); assert.equal(segments([seg(), seg({ id: "b", P: [[51, 7.2], [51, 7]] })]).size, 2);
  assert.equal(abroadNow(segments([seg({ n: "ES 476", mode: "NIGHT_RAIL" }), seg({ id: "b", n: "DRF (476)", a: -11, mode: "NIGHT_RAIL" })]), T0).length, 1);
});
test("Schweiz: Züge im Inland und solche aus dem Schweizer Fahrplan kommen nicht doppelt", () => {
  assert.equal(abroadNow(segments([seg({ P: [[46.9, 7.4], [46.9, 7.6]] })]), T0).length, 0);
  const sw = (nr, line, p) => [{ p, r: { T: { nr, line, cat: "" } } }], m = segments([seg({ n: "ICE 71", P: [[48, 7.8], [48, 7.9]] })]);
  assert.equal(abroadNow(m, T0, sw("71", "ICE", [48.1, 7.8])).length, 0); assert.equal(abroadNow(m, T0, sw("75", "ICE", [48.1, 7.8])).length, 1); assert.equal(abroadNow(m, T0, sw("71", "ICE", [50, 8.6])).length, 1);
});
test("Ausschnitt: Inland, Grenze, weit draussen, zu gross", () => {
  assert.deepEqual(look({ z: 12, box: [46.9, 7.4, 46.95, 7.5] }), { any: false, mid: false, near: true }); assert.equal(look({ z: 11, box: [47.45, 7.45, 47.7, 7.75] }).any, true);
  assert.deepEqual(look({ z: 6, box: [48, 3, 54, 11] }), { any: true, mid: true, near: false }); assert.equal(look({ z: 9, box: [50, 5, 52, 9] }).near, false);
  assert.ok(within([1, 1, 2, 2], grow([1, 1, 2, 2], .2))); assert.ok(!inBox([3, 1], [1, 1, 2, 2]));
});
test("Inland: keine Abfrage, kein Hinweis", async (t) => {
  globalThis.supabase ??= { createClient: () => new Proxy(() => {}, { get: (_, k) => (k === "then" ? undefined : () => ({ data: { subscription: {} } })) }) }; globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.location ??= { hash: "", href: "https://x/" }; globalThis.document ??= { hidden: false, addEventListener() {} }; globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }; const { abroadSource } = await import("../../js/auslandzuege.js");
  t.mock.timers.enable({ apis: ["setTimeout"] }); let n = 0; const f = globalThis.fetch; globalThis.fetch = () => { n++; return Promise.reject(new Error("x")); };
  const a = abroadSource(() => {}); a.view({ z: 12, box: [46.9, 7.4, 46.95, 7.5] }); t.mock.timers.tick(5000); assert.equal(n, 0); assert.equal(a.hint(0), ""); assert.equal(a.on(), false); a.stop(); globalThis.fetch = f;
});
