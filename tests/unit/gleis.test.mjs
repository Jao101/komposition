import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseTt, rowsOf, evasAt, berlinMs, berlinHour, WHY } from "../../supabase/functions/gleise/tt.js";
import { findRow, fillBoard, fillLive, watchStops, trackOf } from "../../js/lib/gleis.js";

// Erfundene Züge im Aufbau der Schnittstelle
const PLAN = `<?xml version='1.0' encoding='UTF-8'?><timetable station='Musterstadt Hbf'>
<s id="1-2612251900-3"><tl f="N" t="p" o="X" c="RE" n="26833"/><ar pt="2612251947" pp="4" l="RE1" ppth="A|B"/><dp pt="2612251949" pp="4" l="RE1" ppth="C|D &amp; E"/></s>
<s id="2-2612251900-1"><tl f="F" t="p" o="80" c="ICE" n="615"/><dp pt="2612251955" pp="6 A-F" ppth="M"/></s>
<s id="3-2612251900-9"><tl f="S" t="p" o="S" c="S" n="31620"/><ar pt="2612251953" pp="11" l="6"/><dp pt="2612251954" pp="11" l="6"/></s></timetable>`;
const CHG = `<timetable station='Musterstadt Hbf' eva='8000001'>
<s id="1-2612251900-3" eva="8000001"><m id="r1" t="h" from="1" to="2"/><ar ct="2612251958" cp="5"><m id="r2" t="d" c="34" ts="2612251940"/><m id="r3" t="d" c="43" ts="2612251930"/><m id="r4" t="q" c="80" ts="2612251950"/></ar><dp ct="2612252000" cp="5" l="RE1"><m id="r2" t="d" c="34" ts="2612251940"/></dp></s>
<s id="2-2612251900-1" eva="8000001"><dp cs="c" clt="2612251900"><m id="q" t="d" c="36" ts="2612251900"/></dp></s>
<s id="3-2612251900-9" eva="8000001"><ar ct="2612251953" cp="11"/><dp ct="2612251954"><m id="q" t="d" c="8" ts="2612251900"/></dp></s></timetable>`;
const T = (h) => Date.parse(`2026-12-25T${h}:00+01:00`);
const rows = () => rowsOf([parseTt(PLAN)], parseTt(CHG));

test("Bahn: Soll und Änderungen lesen (Gleiswechsel, Grund, Ausfall)", () => {
  const R = rows(); assert.equal(R.length, 3);
  assert.deepEqual(R[0], { c: "RE", n: "26833", l: "1", a: { t: T("19:47"), p: "4", cp: "5", d: 11, w: WHY[34] }, b: { t: T("19:49"), p: "4", cp: "5", d: 11, w: WHY[34] } });
  assert.deepEqual(R[1].b, { t: T("19:55"), p: "6 A-F", x: true, w: WHY[36] });
  assert.deepEqual(R[2].b, { t: T("19:54"), p: "11" }, "pünktlich: kein Grund, gleiches Gleis ist kein Wechsel");
  assert.equal(rowsOf([parseTt(PLAN), parseTt(PLAN)], null).length, 3, "ohne Änderungen, Stunde doppelt");
  assert.equal(parseTt("kaputt").size, 0);
  assert.ok(Object.values(WHY).every((w) => !/ß/.test(w)));
});
test("Bahn: Ortszeit in Deutschland, auch im Sommer und über Mitternacht", () => {
  assert.equal(berlinMs("2607011200"), Date.parse("2026-07-01T10:00Z")); assert.equal(berlinMs("x"), null);
  assert.deepEqual(berlinHour(Date.parse("2026-12-31T23:30Z")), ["270101", "00"]); assert.deepEqual(berlinHour(Date.parse("2026-07-01T10:59:59Z")), ["260701", "12"]);
});
test("Bahnhofsnummern: Köln Hbf, Hamburg mit S-Bahn, nichts in Zürich", () => {
  const L = JSON.parse(fs.readFileSync(new URL("../../data/bahnde.json", import.meta.url)));
  assert.ok(evasAt(L, 50.9432, 6.9586).includes(8000207));
  const h = evasAt(L, 53.5528, 10.0067); assert.ok(h.includes(8002549) && h.includes(8098549), h.join());
  assert.deepEqual(evasAt(L, 47.3779, 8.5403), []);
});
test("Gleise zuordnen: nur gleiche Zugnummer und Zeit", () => {
  const R = rows(), j = (no, t, platform = null) => ({ trainNumber: no, stop: { departure: new Date(t).toISOString(), platform } });
  const B = [j("26833", T("19:49")), j("615", T("19:55"), "6"), j("31620", T("19:54")), j("31620", T("20:54")), j("", T("19:54"))];
  assert.equal(fillBoard(B, R), true);
  assert.deepEqual(B.map((x) => [x.stop.platform, x.stop.platformPlan ?? null]), [["5", "4"], ["6", null], ["11", null], [null, null], [null, null]]);
  assert.equal(fillBoard(B, R), false, "nichts Neues: nicht neu zeichnen"); assert.equal(fillBoard(B, null), false);
  assert.equal(findRow([...R, { ...R[2], b: { ...R[2].b, p: "1" } }], "31620", T("19:54")), null, "nicht eindeutig");
  assert.equal(trackOf(null), null);
});
test("Laufende Fahrt: welche Halte, Gleis und Grund eintragen", () => {
  const c = [50.94, 6.95], S = [{ n: "A", c }, { n: "B", c, t: "2026-12-25T19:30:00+01:00" }, { n: "C", c, t: "2026-12-25T19:47:00+01:00" }, { n: "D", c: [47.0, 7.4], t: "2026-12-25T21:00:00+01:00" }], t = { dep: "2026-12-25T19:00:00+01:00" };
  assert.deepEqual(watchStops(S, t, T("18:55")), [0]); assert.deepEqual(watchStops(S.slice(0, 3), t, T("18:55")), [0, 2]);
  assert.deepEqual(watchStops(S.slice(0, 3), t, T("19:20")), [1, 2]); assert.deepEqual(watchStops(S.slice(0, 3), t, T("19:35")), [2]); assert.deepEqual(watchStops(S.slice(0, 3), t, T("19:35"), 10), [1, 2]);
  const s = findRow(rows(), "26833", T("19:47"), "a"), live = [{ d: 0, pl: "1" }, { d: 11, pl: null }];
  assert.deepEqual(fillLive(live, [[1, s], [0, null]]), { rows: [{ d: 0, pl: "1" }, { d: 11, pl: "5", plPlan: "4" }], why: WHY[34] });
  assert.equal(live[1].pl, null, "Eingabe bleibt");
});
