import test from "node:test";
import assert from "node:assert/strict";
import { fitLine, cardText } from "../../js/lib/tripcard.js";

test("fitLine: Strecke passt ins Rechteck, Norden oben, Seitenverhältnis bleibt", () => {
  const P = fitLine([[47.2249, 8.8167], [47.3779, 8.5403]], { x: 80, y: 500, w: 920, h: 400, pad: 40 });
  assert.equal(P.length, 2);
  for (const [a, b] of P) { assert.ok(a >= 120 - 1e-6 && a <= 960 + 1e-6, "x " + a); assert.ok(b >= 540 - 1e-6 && b <= 860 + 1e-6, "y " + b); }
  assert.ok(P[0][0] > P[1][0], "Rapperswil liegt östlich"); assert.ok(P[0][1] > P[1][1], "Rapperswil liegt südlich = weiter unten");
  assert.deepEqual(fitLine([[47, 8]], { w: 100, h: 100 }), []);
  assert.deepEqual(fitLine(null, { w: 100, h: 100 }), []);
});

test("cardText: Linie, Kennzahlen, Fahrzeug; privater Link fehlt", () => {
  const t = { id: 7, rider: "Mia", from_station: "Zürich HB", to_station: "Chur", category: "IC", train: "3", km: 118, dep: "2026-11-30T10:00:00Z", arr: "2026-11-30T11:30:00Z", delay_min: 4, vehicle_type: "FV-Dosto", vehicle_numbers: ["502 015"] };
  const T = cardText(t, "https://x.test/k/");
  assert.equal(T.line, "IC 3");
  assert.deepEqual(T.stats.map((s) => s[0]), ["Strecke", "Dauer", "Verspätung"]);
  assert.equal(T.stats[2][1], "+4 Min.");
  assert.equal(T.veh, "FV-Dosto · 502 015");
  assert.equal(T.url, "https://x.test/k/#/fahrt/7");
  assert.match(T.text, /Mia: Zürich HB → Chur mit IC 3/);
  assert.equal(cardText({ ...t, is_private: true }, "b").url, "");
  assert.equal(cardText({ ...t, delay_min: 0 }, "b").stats[2][1], "pünktlich");
});
