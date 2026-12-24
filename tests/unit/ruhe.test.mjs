import test from "node:test";
import assert from "node:assert/strict";
import { messung, stufe, ruheOf, ruheText, nachTyp } from "../../js/lib/ruhe.js";
// amp: Amplitude eines 2-Hz-Schaukelns; tilt(ms): Neigung in Grad
const lauf = (amp, { hz = 60, tilt = () => 0, s = 63 } = {}) => {
  const m = messung(); let err = null;
  for (let t = 0; t <= s * 1000 && !err; t += 1000 / hz) { const w = (tilt(t) * Math.PI) / 180; err = m.add(9.81 * Math.sin(w) + amp * Math.sin((2 * Math.PI * 2 * t) / 1000), 0, 9.81 * Math.cos(w), t + 5); }
  return { err, v: m.wert() };
};
test("Laufruhe: Effektivwert ohne Schwerkraft, mehr Schaukeln = höherer Wert, unabhängig von der Messrate", () => {
  assert.ok(lauf(0).v < 0.001);
  const a = lauf(0.3), b = lauf(0.6), c = lauf(0.3, { hz: 30 });
  assert.ok(Math.abs(a.v - 0.3 / Math.SQRT2) < 0.02, String(a.v)); assert.ok(Math.abs(b.v / a.v - 2) < 0.05); assert.ok(Math.abs(c.v - a.v) < 0.02);
  assert.ok(lauf(0, { tilt: (t) => 5 * Math.sin(t / 8000) }).v < 0.12, "Überhöhung in Kurven zählt kaum");
});
test("Laufruhe: Handy schräg, bewegt oder zu wenige Werte → kein Ergebnis", () => {
  assert.equal(lauf(0.1, { tilt: () => 60 }).err, "flach");
  assert.equal(lauf(0.1, { tilt: (t) => (t > 20000 ? 40 : 0) }).err, "bewegt");
  assert.equal(lauf(0.1, { hz: 5 }).v, null); assert.equal(messung().wert(), null);
  assert.equal(messung().add(null, 1, 2, 3), null);
});
test("Laufruhe: Mittel pro Fahrt und Vergleich nach Typ", () => {
  const f = (typ, ...v) => ({ vehicle_type: typ, details: { ruhe: v.map((x) => ({ v: x })) } });
  assert.deepEqual(ruheOf(f("A", 0.1, 0.3)), { v: 0.2, n: 2 }); assert.equal(ruheOf({ details: {} }), null); assert.equal(ruheOf({}), null);
  assert.deepEqual(nachTyp([f("FV-Dosto", 0.4), f("IC 2000", 0.1), f("FV-Dosto", 0.2), f("", 0.9), { details: {} }], (t) => t.vehicle_type).map((r) => [r.typ, +r.v.toFixed(2), r.n]), [["IC 2000", 0.1, 1], ["FV-Dosto", 0.3, 2]]);
  assert.deepEqual([0.1, 0.2, 0.4].map(stufe), ["ruhig", "mittel", "unruhig"]); assert.equal(ruheText(0.123), "ruhig (0,12 m/s²)");
});
