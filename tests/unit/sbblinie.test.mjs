import test from "node:test";
import assert from "node:assert/strict";
import { fixTrack } from "../../js/lib/sbblinie.js";
import { computeLine } from "../../js/lib/linecalc.js";
import { lineKm } from "../../js/lib/geo.js";
// So liefert der Fahrplan den IC 3 (gekürzt): ab Untervaz auf dem Gleis der RhB
const F = [[46.96559, 9.55425], [46.95959, 9.55534], [46.94608, 9.55804], [46.93599, 9.55917], [46.93225, 9.55957], [46.92877, 9.56019], [46.92373, 9.56132], [46.9224, 9.56094], [46.92009, 9.55994], [46.91342, 9.5563], [46.91053, 9.55454], [46.90798, 9.55118], [46.90441, 9.54758], [46.89763, 9.54305], [46.8927, 9.5402], [46.88566, 9.53685], [46.88301, 9.535], [46.87589, 9.53307], [46.86296, 9.53154], [46.85915, 9.53171], [46.85692, 9.53196], [46.85498, 9.53108], [46.85354, 9.52866]];
const IC = { category: "IC", operator: "SBB" }, lonAt = (L, lat) => { const i = L.findIndex((p, k) => L[k + 1] && (p[0] - lat) * (L[k + 1][0] - lat) <= 0), [a, b] = [L[i], L[i + 1]]; return a[1] + (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]); };

test("IC 3 Landquart–Chur liegt auf dem SBB-Gleis, in beiden Richtungen", () => {
  const L = fixTrack(F, IC); assert.ok((lonAt(L, 46.9181) - lonAt(F, 46.9181)) * 76000 > 120, "über 120 m weiter östlich");
  assert.deepEqual([L[0], L.at(-1)], [F[0], F.at(-1)], "Anfang und Ende bleiben"); assert.ok(Math.abs(lineKm(L) - lineKm(F)) < .4, `${lineKm(L)} statt ${lineKm(F)}`);
  assert.deepEqual(fixTrack(F.slice().reverse(), IC), L.slice().reverse()); assert.ok(Math.abs(lineKm(fixTrack(L, IC)) - lineKm(L)) < .02, "zweimal ändert nichts");
});
test("RhB, Bus, unbekannte S-Bahn und Teilstücke bleiben, wie sie sind", () => {
  for (const t of [{ category: "S", operator: "RhB" }, { category: "R", operator: "" }, { category: "B", operator: "PostAuto" }]) assert.equal(fixTrack(F, t), F);
  const kurz = F.slice(0, 4); assert.equal(fixTrack(kurz, IC), kurz); assert.equal(fixTrack(null, IC), null); assert.notEqual(fixTrack(F, { category: "IR", operator: "" }), F);
});
test("computeLine legt die Linie aus dem Fahrplan auf das richtige Gleis", async () => {
  const t = { ...IC, stops: [{ n: "Landquart", c: F[0] }, { n: "Chur", c: F.at(-1) }], details: { ojp: { j: "x", d: "2026-12-28" } } };
  const r = await computeLine(t, [], { track: async () => ({ line: F }), route: async () => { throw new Error("nicht nötig"); } });
  assert.ok(r.final); assert.ok((lonAt(r.line, 46.9181) - lonAt(F, 46.9181)) * 76000 > 120); assert.equal(r.km, Math.round(lineKm(r.line)));
});
