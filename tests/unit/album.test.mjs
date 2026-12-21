import test from "node:test";
import assert from "node:assert/strict";
import { CARDS, cardOfNr, cardOfType, albumOf, newInAlbum, artOf } from "../../js/lib/album.js";
import { badges } from "../../js/lib/stats.js";
import { fleetGroupOf, typeOf } from "../../js/lib/types.js";

const name = (c) => c && `${c.op} ${c.name}`;
test("Karten: eindeutige Schlüssel, keine Nummer doppelt, jede mit Zeichnung", () => {
  assert.equal(new Set(CARDS.map((c) => c.key)).size, CARDS.length);
  const all = CARDS.flatMap((c) => c.nrs); assert.equal(new Set(all).size, all.length);
  for (const c of CARDS) { assert.ok(c.total > 0, c.key); assert.match(c.key, /^[a-z0-9-]+$/); assert.match(artOf(c), /^<svg.*<\/svg>$/); }
});
test("Karte zur Nummer", () => {
  assert.equal(name(cardOfNr("511 003")), "SBB KISS"); assert.equal(name(cardOfNr("526 786")), "Thurbo GTW"); assert.equal(name(cardOfNr("526 005")), "SOB FLIRT"); assert.equal(name(cardOfNr("526 110")), "SOB Traverso");
  assert.equal(name(cardOfNr("500-013")), "SBB ICN"); assert.equal(name(cardOfNr("VZO Citaro G 114")), "VZO Citaro G"); assert.equal(name(cardOfNr("460 024")), "SBB Lok 2000"); assert.equal(name(cardOfNr("Felseneggbahn Kabine 2")), "SZU Luftseilbahn Adliswil–Felsenegg");
  for (const n of ["D 412 013", "999 001", "RJ", "526", "450 025"]) assert.equal(cardOfNr(n), null, n);
  assert.equal(typeOf("526 262"), "GTW");
});
test("Karte zum Typ ohne Nummer: nur wenn eindeutig", () => {
  const T = (t, op) => name(cardOfType(t, op));
  assert.equal(T("SBB RABe 511.1", "SBB"), "SBB KISS"); assert.equal(T("502", "SBB"), "SBB FV-Dosto"); assert.equal(T("Bombardier Twindexx Swiss Express", "SBB"), "SBB FV-Dosto");
  assert.equal(T("SOB RABe 526.0", "SOB"), "SOB FLIRT"); assert.equal(T("SOB Traverso", "SOB"), "SOB Traverso"); assert.equal(T("RABe 526", "THURBO"), "Thurbo GTW"); assert.equal(T("Re 450", "SBB"), "SBB S-Bahn Zürich");
  assert.equal(T("Giruno", "Schweizerische Bundesbahnen"), "SBB Giruno"); assert.equal(T("FLIRT", "Transports publics fribourgeois"), "TPF FLIRT");
  for (const [t, op] of [["KISS", "SBB"], ["FLIRT", "SBB"], ["RABe 526", "SOB"], ["ETR 500", "Trenitalia"], ["ETR 500", ""], ["ICE 4", "DB"], ["Cobra", "VBZ"], ["", "SBB"]]) assert.equal(cardOfType(t, op), null, `${t} ${op}`);
  assert.equal(fleetGroupOf("Schweizerische Bundesbahnen"), "SBB"); assert.equal(fleetGroupOf("ZB"), "zb");
});
const t = (id, o) => ({ id, traveled_on: "2026-01-0" + id, km: 10, operator: "SBB", vehicle_numbers: [], ...o });
const L = [t(4, { vehicle_numbers: ["511 003", "501 002"] }), t(3, { vehicle_numbers: ["511 003", "511 004"] }), t(2, { vehicle_type: "RABe 511" }), t(1, { vehicle_numbers: ["511 003"] })];
test("Album: Nummern einmal, Fahrten, erste Fahrt", () => {
  const a = albumOf(L), k = a.cards.find((c) => c.name === "KISS");
  assert.equal(a.owned, 2); assert.equal(a.nrs, 3); assert.equal(a.full, 0);
  assert.deepEqual([...k.got].sort(), ["511 003", "511 004"]); assert.equal(k.rides, 4); assert.equal(k.km, 40); assert.equal(k.first.id, 1); assert.equal(k.total, 93);
  const w = albumOf([t(1, { vehicle_numbers: [1, 2, 3, 4, 5].map((n) => `ABe 4/12 Walzer 100${n}`) })]); assert.equal(w.full, 1);
  assert.ok(badges([], null, w).find((b) => b.name === "Baureihe komplett").ok); assert.ok(!badges([], null, w).find((b) => b.name === "10 Baureihen").ok);
});
test("Neu im Album: Baureihe, neue Nummer, nichts Neues", () => {
  const n = (id) => newInAlbum(L, id).map((x) => [x.card.name, x.isNew, x.nrs, x.have]);
  assert.deepEqual(n(1), [["KISS", true, ["511 003"], 1]]); assert.deepEqual(n(2), []); assert.deepEqual(n(3), [["KISS", false, ["511 004"], 2]]); assert.deepEqual(n(4), [["Giruno", true, ["501 002"], 1]]); assert.deepEqual(n(9), []);
});
