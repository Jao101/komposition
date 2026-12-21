import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeLine, saveFields, needsRoute, ROUTE_VERSION } from "../../js/lib/linecalc.js";

test("Server-Kopien von js/lib sind gleich wie das Original", () => {
  for (const f of ["linecalc", "geo", "via", "hybrid", "modes", "segcache"]) assert.equal(readFileSync(`supabase/functions/route/lib/${f}.js`, "utf8"), readFileSync(`js/lib/${f}.js`, "utf8"), f);
  assert.equal(readFileSync("supabase/functions/route/ojp.js", "utf8"), readFileSync("supabase/functions/timetable/ojp.js", "utf8"), "ojp.js");
  assert.equal(readFileSync("supabase/functions/live-push/ojp.js", "utf8"), readFileSync("supabase/functions/timetable/ojp.js", "utf8"), "live-push/ojp.js");
  assert.equal(readFileSync("supabase/functions/live-push/connections.js", "utf8"), readFileSync("js/lib/connections.js", "utf8"), "live-push/connections.js");
  assert.equal(readFileSync("supabase/functions/disruptions/sx.js", "utf8"), readFileSync("js/lib/sx.js", "utf8"), "disruptions/sx.js");
});

const hb = { n: "Zürich HB", c: [47.37869, 8.53643] }, sa = { n: "Sargans", c: [47.0449, 9.44535] };
const trip = { id: 1, category: "NJ", from_station: "Zürich HB", to_station: "Sargans", stops: [hb, sa], details: { ojp: { j: "x", d: "2026-12-18" } } };

test("computeLine: SBB-Linie ohne Tunnel → Abschnitt wird geroutet (durch den Tunnelpunkt)", async () => {
  const calls = [];
  const io = {
    track: async () => ({ line: [hb.c, [47.2266, 8.8169], sa.c] }), // über Rapperswil
    route: async (cs) => { calls.push(cs); return { km: 100, line: cs, failed: 0 }; },
  };
  const r = await computeLine(trip, [], io);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 3); // HB, Tunnel, Sargans
  assert.ok(r.final);
});
test("computeLine: Routing-Ausfall → nicht final; saveFields ohne Version", async () => {
  const io = { track: async () => null, route: async (cs) => ({ km: 100, line: cs, failed: 1 }) };
  const r = await computeLine({ ...trip, details: {} }, [], io);
  assert.equal(r.final, false);
  assert.equal(saveFields({ details: { rv: 1, x: 2 } }, r).details.rv, undefined);
  assert.equal(saveFields({ details: {} }, { ...r, final: true }).details.rv, ROUTE_VERSION);
  assert.ok(needsRoute({ route: [[1, 1]], details: { rv: ROUTE_VERSION - 1 } }));
});

test("computeLine: Zug ins Ausland (rs trx) → Schweizer Teil aus dem SBB-Verlauf, Rest aus dem Laufweg von Transitous, ohne Routing", async () => {
  const buchs = { n: "Buchs SG", c: [47.16973, 9.47851] }, fk = { n: "Feldkirch", c: [47.24098, 9.6041] }, bl = { n: "Bludenz", c: [47.15518, 9.81415] };
  const ojp = [buchs.c, [47.2, 9.53], fk.c];
  const trx = [buchs.c, [47.21, 9.54], fk.c, [47.2, 9.7], [47.18, 9.76], bl.c];
  const calls = [];
  const io = { track: async () => ({ line: ojp }), route: async (cs) => { calls.push(cs); return { km: 1, line: cs, failed: 0 }; } };
  const t = { id: 2, category: "RJX", stops: [buchs, fk, bl], route: trx, details: { ojp: { j: "x", d: "2026-12-18" }, rs: "trx" } };
  assert.ok(needsRoute(t));
  const r = await computeLine(t, [], io);
  assert.equal(calls.length, 0);
  assert.deepEqual(r.line, [buchs.c, [47.2, 9.53], fk.c, [47.2, 9.7], [47.18, 9.76], bl.c]);
  assert.equal(r.rs, "mix");
  const f = saveFields(t, r);
  assert.equal(f.details.rs, "mix"); assert.equal(f.details.rv, ROUTE_VERSION);
  // SBB-Verlauf fällt aus: ganz aus dem Laufweg von Transitous
  const r2 = await computeLine(t, [], { ...io, track: async () => null });
  assert.equal(calls.length, 0);
  assert.deepEqual(r2.line, trx);
  // ohne Vorlage (normale Fahrt): Abschnitt ohne SBB-Verlauf wird geroutet
  await computeLine({ ...t, details: { ojp: t.details.ojp } }, [], io);
  assert.equal(calls.length, 1);
});

const vA = { n: "Inverness", c: [57.48, -4.223] }, vB = { n: "Kyle", c: [57.28, -5.714] };
const vTrip = (km, x = {}) => ({ id: 9, category: "SR", km, stops: [vA, vB], details: { viaduct: "1" }, ...x });
const bow = (lat, km) => ({ line: [[57.48, -4.223], [lat, -4.9], [57.28, -5.714]], km });
test("computeLine: Luftlinie wird durch den Verlauf echter Züge ersetzt, Länge aus Viaduct wählt die Variante", async () => {
  const route = async (cs) => ({ km: 92, line: cs, straight: 1, failed: 1 }), asked = [];
  const trains = async (a, b, mode) => { asked.push(mode); return [bow(57.4, 93), bow(57.9, 133)]; };
  const r = await computeLine(vTrip(133), [], { route, track: async () => null, trains });
  assert.equal(r.line.length, 3); assert.equal(r.line[1][0], 57.9); assert.ok(r.final);
  assert.equal((await computeLine(vTrip(94), [], { route, track: async () => null, trains })).line[1][0], 57.4);
  assert.deepEqual(asked, ["rail", "rail"]);
  // nichts gefunden oder Ausfall: bleibt vorläufig, wird später neu versucht
  for (const t of [async () => [], async () => { throw new Error("x"); }]) { const q = await computeLine(vTrip(133), [], { route, track: async () => null, trains: t }); assert.equal(q.line.length, 2); assert.equal(q.final, false); }
  // Bus: keine Zugverläufe
  let n = 0; await computeLine(vTrip(133, { category: "B" }), [], { route, track: async () => null, trains: async () => { n++; return []; } }); assert.equal(n, 0);
});
test("linesFromPlan: nur Direktzüge, gleiche Verläufe einmal; simplify behält die Form", async () => {
  const { linesFromPlan, simplify } = await import("../../js/lib/transitous.js");
  const enc = (L) => { let s = "", p = [0, 0]; for (const c of L) for (const k of [0, 1]) { const v = Math.round(c[k] * 1e6); let d = v - p[k]; p[k] = v; d = d < 0 ? ~(d << 1) : d << 1; while (d >= 32) { s += String.fromCharCode((32 | (d & 31)) + 63); d >>= 5; } s += String.fromCharCode(d + 63); } return s; };
  const a = [47, 8], b = [47, 8.2], L = Array.from({ length: 21 }, (_, i) => [47 + (i > 5 && i < 15 ? 0.03 : 0), 8 + i / 100]);
  const leg = { mode: "REGIONAL_RAIL", legGeometry: { points: enc(L), precision: 6 } };
  const R = linesFromPlan({ itineraries: [{ legs: [{ mode: "WALK" }, leg] }, { legs: [leg] }, { legs: [leg, leg] }] }, a, b);
  assert.equal(R.length, 1); assert.ok(R[0].km > 17); assert.deepEqual(R[0].line[0], a); assert.deepEqual(R[0].line.at(-1), b);
  assert.ok(R[0].line.length < 10);
  assert.deepEqual(simplify([[47, 8], [47, 8.1], [47, 8.2]]), [[47, 8], [47, 8.2]]);
});
test("computeLine: gleicher Halt zweimal hintereinander zählt einmal", async () => {
  let got; const route = async (cs) => { got = cs; return { km: 133, line: cs, failed: 0 }; };
  const r = await computeLine(vTrip(133, { stops: [vA, { ...vA }, vB] }), [], { route, track: async () => null });
  assert.equal(got.length, 2); assert.ok(r.final);
});
