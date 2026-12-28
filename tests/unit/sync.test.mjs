import test from "node:test";
import assert from "node:assert/strict";
import { lastStamp, since, mergeTrips, encodePolyline, packTrips, unpackTrips, lineMark } from "../../js/lib/sync.js";
import { decodePolyline } from "../../js/lib/transitous.js";

test("lastStamp: späteste Änderung, ohne Zeitstempel null", () => {
  assert.equal(lastStamp([{ updated_at: "2026-12-21T10:00:00.5+00:00" }, { updated_at: "2026-12-21T11:00:00+00:00" }]), "2026-12-21T11:00:00+00:00");
  assert.equal(lastStamp([{ updated_at: "2026-12-21T10:00:00Z" }, { id: 3 }]), null);
  assert.equal(lastStamp([]), null);
  assert.equal(since("2026-12-21T11:00:00Z"), "2026-12-21T10:59:00.000Z");
});

test("mergeTrips: geänderte ersetzen, neue dazu, gelöschte weg", () => {
  const old = [{ id: 1, v: "a" }, { id: 2, v: "a" }, { id: 3, v: "a" }];
  const r = mergeTrips(old, [{ id: 2, v: "b" }, { id: 4, v: "b" }], [1, 2, 4]);
  assert.deepEqual(r.map((t) => [t.id, t.v]), [[1, "a"], [2, "b"], [4, "b"]]);
  assert.equal(r[0], old[0], "unveränderte Fahrt bleibt dasselbe Objekt (mit nachgeladener Linie)");
});

test("packTrips/unpackTrips: Linie kompakt und zurück, auf etwa 1 m genau", () => {
  const route = Array.from({ length: 200 }, (_, i) => [47.2266 + i * 0.000731, 8.8184 - i * 0.000517]);
  const T = [{ id: 1, route, stops: [] }, { id: 2, route: null }];
  const P = packTrips(T), J = JSON.stringify(P);
  assert.ok(J.length < JSON.stringify(T).length / 3, `kleiner: ${J.length} vs ${JSON.stringify(T).length}`);
  const U = unpackTrips(JSON.parse(J));
  assert.equal(U[0].route.length, 200);
  U[0].route.forEach((c, i) => { assert.ok(Math.abs(c[0] - route[i][0]) < 1e-5 && Math.abs(c[1] - route[i][1]) < 1e-5); });
  assert.equal(U[1].route, null);
  assert.ok(!("routeP" in U[0]));
  assert.deepEqual(decodePolyline(encodePolyline([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]), 5), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});

test("Linie aus dem Offline-Speicher wird erst entpackt, wenn sie jemand braucht", () => {
  const route = [[47.1, 8.5], [47.2, 8.6], [47.3, 8.7]], [p] = packTrips([{ id: 1, route }]), [t] = unpackTrips([p]), before = lineMark(t);
  assert.ok("get" in Object.getOwnPropertyDescriptor(t, "route")); assert.deepEqual(packTrips([t]), [{ id: 1, routeP: p.routeP }]); assert.ok("get" in Object.getOwnPropertyDescriptor(t, "route"), "beim Speichern entpackt");
  assert.deepEqual(t.route, route); assert.equal(lineMark(t), before, "Kennzahl ändert sich beim Entpacken"); assert.equal(packTrips([t])[0].routeP, p.routeP);
  const [u] = unpackTrips([p]); Object.assign(u, { route: null }); assert.equal(u.route, null); assert.equal(packTrips([u])[0].route, null); assert.equal(lineMark(u), 0);
});

test("Beim Start entpackt die Prüfung auf fehlende Strecken keine Linien", async () => {
  const { needsRoute, flatImport, ROUTE_VERSION } = await import("../../js/lib/linecalc.js");
  const line = Array.from({ length: 200 }, (_, i) => [47 + i * .001, 8 + i * .001]), base = { category: "S", stops: [{ n: "A" }, { n: "B" }] };
  const T = unpackTrips(packTrips([{ ...base, route: line, details: { rs: "tr", trwl: 1 } }, { ...base, route: line, details: { rv: ROUTE_VERSION } }]));
  for (const t of T) { assert.equal(flatImport(t), false); assert.equal(needsRoute(t), false); assert.equal(typeof Object.getOwnPropertyDescriptor(t, "route").get, "function", "Linie wurde entpackt"); }
  const [flat] = unpackTrips(packTrips([{ ...base, route: [[47, 8], [47.5, 8.5]], details: { rs: "tr" } }])); assert.equal(needsRoute(flat), true, "gerader Strich wird weiterhin neu gerechnet");
});
