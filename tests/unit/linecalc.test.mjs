import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeLine, saveFields, needsRoute, lacksRoute, ROUTE_VERSION } from "../../js/lib/linecalc.js";

test("Server-Kopien von js/lib sind gleich wie das Original", () => {
  for (const f of ["linecalc", "geo", "via", "hybrid", "modes", "segcache", "sbblinie"]) assert.equal(readFileSync(`supabase/functions/route/lib/${f}.js`, "utf8"), readFileSync(`js/lib/${f}.js`, "utf8"), f);
  assert.equal(readFileSync("supabase/functions/route/ojp.js", "utf8"), readFileSync("supabase/functions/timetable/ojp.js", "utf8"), "ojp.js");
  assert.equal(readFileSync("supabase/functions/live-push/ojp.js", "utf8"), readFileSync("supabase/functions/timetable/ojp.js", "utf8"), "live-push/ojp.js");
  for (const f of ["route", "live-push"]) assert.equal(readFileSync(`supabase/functions/${f}/betreiber.js`, "utf8"), readFileSync("supabase/functions/timetable/betreiber.js", "utf8"), f + "/betreiber.js");
  assert.equal(readFileSync("supabase/functions/live-push/connections.js", "utf8"), readFileSync("js/lib/connections.js", "utf8"), "live-push/connections.js");
  assert.equal(readFileSync("supabase/functions/live-push/joinlive.js", "utf8"), readFileSync("js/lib/joinlive.js", "utf8"), "live-push/joinlive.js");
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
test("computeLine: gleicher Halt zweimal hintereinander zählt einmal", async () => {
  let got; const route = async (cs) => { got = cs; return { km: 133, line: cs, failed: 0 }; };
  const r = await computeLine(vTrip(133, { stops: [vA, { ...vA }, vB] }), [], { route, track: async () => null });
  assert.equal(got.length, 2); assert.ok(r.final);
});

test("computeLine: Direktzug zuerst (ohne Routing), nur wenn er an allen Halten vorbeifährt; eigene Via-Orte → Routing", async () => {
  let n = 0; const mid = { n: "Mitte", c: [57.9, -4.9] }, route = async (cs) => { n++; return { km: 133, line: cs, failed: 0 }; }, whole = [];
  const trains = async (a, b, m, t, w) => { whole.push(w); return [bow(57.4, 130), bow(57.9, 133)]; };
  const r = await computeLine(vTrip(133, { stops: [vA, mid, vB] }), [], { route, track: async () => null, trains });
  assert.equal(n, 0); assert.equal(r.line[1][0], 57.9); assert.equal(r.km, 133); assert.ok(r.final); assert.deepEqual(whole, [true]);
  await computeLine(vTrip(200), [], { route, track: async () => null, trains }); assert.equal(n, 1); // Länge passt nicht
  await computeLine(vTrip(133, { details: { viaduct: "1", via: [mid] } }), [], { route, track: async () => null, trains }); assert.equal(n, 2);
});

test("SBB liefert nur Start und Ziel (IC 1 Zürich–Bern): Strecke wird geroutet; alte Luftlinie wird neu berechnet", async () => {
  const zh = { n: "Zürich HB", c: [47.37846, 8.53672] }, be = { n: "Bern", c: [46.94856, 7.43714] }, air = [zh.c, [47.37899, 8.53654], be.c];
  const good = Array.from({ length: 60 }, (_, i) => [47.37846 - i * 0.00729, 8.53672 - i * 0.01864 + (i % 2) * 0.01]); good.push(be.c);
  const t = { id: 5, category: "IC", from_station: zh.n, to_station: be.n, stops: [zh, be], details: { ojp: { j: "x", d: "2026-12-24" }, rv: ROUTE_VERSION } };
  let n = 0;
  const r = await computeLine(t, [], { track: async () => ({ line: air }), route: async () => { n++; return { km: 117, line: good, failed: 0 }; } });
  assert.equal(n, 1); assert.ok(r.final && r.line.length > 50);
  assert.equal(needsRoute({ ...t, route: air }), true, "alte Luftlinie");
  assert.equal(needsRoute({ ...t, route: good }), false);
  assert.equal(needsRoute({ ...t, category: "BAT", route: air }), false, "Schiff fährt wirklich gerade");
  assert.equal(needsRoute({ ...t, route: air, details: { ...t.details, rs: "tr" } }), false, "Linie aus Transitous bleibt");
});

test("Importierte gerade Linie (rs tr) wird einmal selber gerechnet; Umweg oder Seilbahn bleibt gerade", async () => {
  const a = { n: "Arth-Goldau", c: [47.0487, 8.5494] }, b = { n: "Biberbrugg", c: [47.1544, 8.7222] };
  const t = { id: 3, category: "", km: 17.8, stops: [a, b], route: [a.c, b.c], details: { rs: "tr" } };
  assert.ok(needsRoute(t));
  assert.ok(!needsRoute({ ...t, category: "BAT" }) && !needsRoute({ ...t, category: "GB" }));
  const many = Array.from({ length: 40 }, (_, i) => [47.0487 + i * 0.0027, 8.5494 + i * 0.0044]);
  assert.ok(!needsRoute({ ...t, route: many }));
  const io = (km, failed = 0) => ({ track: async () => null, route: async () => ({ km, line: many, failed }) });
  const f = saveFields(t, await computeLine(t, [], io(22)));
  assert.equal(f.details.rs, undefined); assert.equal(f.details.rv, ROUTE_VERSION); assert.equal(f.km, 22); assert.ok(!needsRoute({ ...t, ...f }));
  const u = saveFields(t, await computeLine(t, [], io(60)));
  assert.deepEqual(u.route, t.route); assert.equal(u.km, 17.8); assert.equal(u.details.rs, "tr"); assert.ok(!needsRoute({ ...t, ...u }));
  assert.equal(await computeLine(t, [], io(17.8, 1)), null);
  const s = { ...t, category: "H", km: 1, stops: [a, { n: "Berg", c: [47.0560, 8.5550] }], route: [a.c, [47.0560, 8.5550]] };
  const g = saveFields(s, await computeLine(s, [], io(1, 1)));
  assert.deepEqual(g.route, s.route); assert.ok(!needsRoute({ ...s, ...g }));
});

test("lacksRoute: was im Hintergrund gerechnet wird", () => {
  const S = [hb, sa], L = [hb.c, [47.2, 8.8], sa.c], t = (o) => ({ category: "IC", stops: S, route: null, details: {}, ...o });
  assert.ok(lacksRoute(t({})), "gerade eingecheckt, keine Linie");
  assert.ok(lacksRoute(t({ route: L })), "vorläufige Linie nach einem Ausfall");
  assert.ok(!lacksRoute(t({ route: L, details: { rv: ROUTE_VERSION } })), "fertig");
  assert.ok(!lacksRoute(t({ route: L, details: { rv: ROUTE_VERSION - 1 } })), "ältere Version: erst wenn die Karte aufgeht");
  assert.ok(!lacksRoute(t({ category: "GB" })), "Seilbahn: keine Strecke");
  assert.ok(!lacksRoute({ category: "IC", stops: S, packed: 5000, details: { rv: ROUTE_VERSION, ojp: { j: "x", d: "2026-12-30" } } }), "gepackte Linie bleibt gepackt");
});
