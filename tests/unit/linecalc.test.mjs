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
