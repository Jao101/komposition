import test from "node:test";
import assert from "node:assert/strict";
import { exitCheck, cutAt } from "../../js/lib/checkout.js";

// Rapperswil – Uster – Zürich HB (gerade Linien zwischen den Halten genügen für die Tests)
const T0 = Date.parse("2026-12-21T07:00:00Z"), at = (m) => T0 + m * 6e4, iso = (m) => new Date(at(m)).toISOString();
const trip = {
  dep: iso(0), arr: iso(40),
  stops: [{ n: "Rapperswil", c: [47.2266, 8.8184], t: iso(0) }, { n: "Uster", c: [47.3471, 8.7180], t: iso(20) }, { n: "Zürich HB", c: [47.3779, 8.5403], t: iso(40) }],
};
const f = (lat, lon, m, v = 0) => ({ lat, lon, at: at(m), acc: 15, v });
const mid = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const onTrain = [f(...mid(trip.stops[0].c, trip.stops[1].c, 0.5), 10, 20), f(47.3470, 8.7182, 20)];

test("früher ausgestiegen: in Uster, danach weg vom Laufweg", () => {
  const F = [...onTrain, f(47.3440, 8.7290, 24), f(47.3420, 8.7350, 26)]; // zu Fuss Richtung Osten, über 500 m weg
  assert.deepEqual(exitCheck(trip, F, at(26)), { kind: "early", i: 1, n: "Uster" });
});

test("früher ausgestiegen: bleibt in Uster, während der Zug weiterfährt", () => {
  const F = [...onTrain, f(47.3472, 8.7181, 25), f(47.3471, 8.7179, 27)];
  assert.deepEqual(exitCheck(trip, F, at(27)), { kind: "early", i: 1, n: "Uster" });
  assert.equal(exitCheck(trip, F, at(27), 10), null, "Zug 10 Min. verspätet: steht noch in Uster");
});

test("im Zug geblieben: nichts", () => {
  const F = [...onTrain, f(...mid(trip.stops[1].c, trip.stops[2].c, 0.5), 30, 20), f(47.3778, 8.5404, 40)];
  assert.equal(exitCheck(trip, F, at(40)), null);
});

test("am Ziel angekommen und weggegangen: kein «früher ausgestiegen»", () => {
  const F = [...onTrain, f(47.3778, 8.5404, 40), f(47.3700, 8.5300, 45), f(47.3650, 8.5250, 47)];
  assert.equal(exitCheck(trip, F, at(47)), null);
});

test("weitergefahren: nach der Ankunft schnell und weit weg vom Ziel", () => {
  const F = [...onTrain, f(47.3778, 8.5404, 40, 0), f(47.4000, 8.5000, 43, 25), f(47.4200, 8.4700, 45, 28)];
  assert.deepEqual(exitCheck(trip, F, at(45)), { kind: "later" });
  assert.equal(exitCheck(trip, F.slice(0, 3), at(43)), null, "ein Punkt reicht nicht");
});

test("ungenaues GPS zählt nicht", () => {
  const F = [...onTrain, { ...f(47.3440, 8.7290, 24), acc: 800 }, { ...f(47.3420, 8.7350, 26), acc: 900 }];
  assert.equal(exitCheck(trip, F, at(26)), null);
});

test("cutAt: Ziel, Halte, Ankunft und km bis Uster", () => {
  const r = cutAt(trip, 1, (s) => s.length * 10);
  assert.deepEqual(r, { to_station: "Uster", stops: trip.stops.slice(0, 2), arr: iso(20), km: 20 });
});
