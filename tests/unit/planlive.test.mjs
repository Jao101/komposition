import test from "node:test";
import assert from "node:assert/strict";
import { planStatus } from "../../js/lib/planlive.js";
const eq = assert.deepEqual, T = Date.parse("2026-12-30T15:00:00Z"), z = (m) => new Date(T + m * 6e4).toISOString();
const leg = (a, b, d, e, o = {}) => ({ from: { n: a }, to: { n: b }, dep: z(d), arr: z(e), category: "IC", line: "8", pl: "3", ...o });
const P = { legs: [leg("Gampel-Steg", "Brig", 0, 19, { category: "R", line: "91" }), leg("Brig", "Zürich HB", 38, 171), leg("Zürich HB", "Bubikon", 182, 208, { category: "S", line: "15" })] };
const S = (live, now = -10, p = P) => planStatus(p, live, null, T + now * 6e4);

test("ohne Live-Daten: kein Stand, Umsteigen nach Fahrplan", () => {
  const s = S([]); eq(s.sum, { t: "", k: "" }); eq(s.legs.map((x) => x.st), ["next", "open", "open"]); eq(s.legs[0].change, { t: "19 Min. umsteigen, reicht gut", k: "ok", s: "ok" }); eq(s.legs[2].change, null);
});
test("pünktlich, verspätet, neues Gleis, Ausfall: das Wichtigste zuerst", () => {
  const ok = { d: 0, da: 0, pl: "3", was: "3" };
  eq(S([ok]).sum, { t: "pünktlich", k: "ok" }); eq(S([{ ...ok, d: 2, da: 1 }]).sum, { t: "R91 +2", k: "warn" }); eq(S([{ ...ok, d: 2, da: 1 }], 5).sum, { t: "R91 +1", k: "warn" }, "unterwegs zählt die Ankunft");
  const g = S([ok, { d: 4, da: 4, pl: "5", was: "3" }]); assert.match(g.sum.t, /neu ab Gleis 5$/); eq(g.legs[1].neu, "5"); eq(S([{ ...ok, pl: "3" }]).legs[0].neu, "");
  eq(S([ok, { x: true }]).sum.k, "bad"); assert.match(S([ok, { x: true }]).sum.t, /fällt aus$/);
});
test("Anschluss: knapp, weg, und eine Verspätung des nächsten Zuges hilft", () => {
  const late = (da) => ({ d: da, da, pl: "3", was: "3" });
  eq(S([late(16)]).sum, { t: "Anschluss in Brig wird knapp", k: "warn" }); eq(S([late(18)]).sum, { t: "Anschluss in Brig klappt wohl nicht", k: "bad" });
  eq(S([late(25)]).legs[0].change.t, "Anschluss klappt wohl nicht"); eq(S([late(18), late(10)]).legs[0].change.s, "ok");
});
test("kurz geplanter Umstieg gilt, solange der Zug pünktlich ist", () => {
  const p = { legs: [leg("A", "B", 0, 10), leg("B", "C", 13, 20)] }; eq(S([], -5, p).legs[0].change, { t: "3 Min. umsteigen, eng, aber so geplant", k: "ok", s: "ok" });
});
test("andere Haltestelle: nicht «umsteigen»", () => {
  const p = { legs: [leg("Gampel (Talstation Jeizinen)", "Gampel, Post", 0, 9), leg("Gampel-Steg", "Brig", 40, 60)] }; eq(S([], -5, p).legs[0].change.t, "31 Min. bis zur Abfahrt in Gampel-Steg, reicht gut");
});
test("Verlauf: gefahren, unterwegs, nächster, angekommen", () => {
  eq(S([], 5).legs.map((x) => x.st), ["now", "open", "open"]); eq(S([], 25).legs.map((x) => x.st), ["done", "next", "open"]); eq(S([{ d: 8, da: 8 }], 25).legs[0].st, "now", "verspätet noch unterwegs"); const e = S([], 300); eq(e.next, -1); eq(e.sum.t, "angekommen");
});
