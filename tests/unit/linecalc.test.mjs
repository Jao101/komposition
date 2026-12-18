import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeLine, saveFields, needsRoute, ROUTE_VERSION } from "../../js/lib/linecalc.js";

test("Server-Kopien von js/lib sind gleich wie das Original", () => {
  for (const f of ["linecalc", "geo", "via", "hybrid", "modes"]) assert.equal(readFileSync(`supabase/functions/route/lib/${f}.js`, "utf8"), readFileSync(`js/lib/${f}.js`, "utf8"), f);
  assert.equal(readFileSync("supabase/functions/route/ojp.js", "utf8"), readFileSync("supabase/functions/timetable/ojp.js", "utf8"), "ojp.js");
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
