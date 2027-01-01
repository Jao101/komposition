import test from "node:test";
import assert from "node:assert/strict";
import { CARDS, cardOfNr, cardOfType, albumOf, newInAlbum, artOf } from "../../js/lib/album.js";
import { badges } from "../../js/lib/stats.js";
import { FLEET, busNr, fleetGroupOf, normNr, typeOf } from "../../js/lib/types.js";

const name = (c) => c && `${c.op} ${c.name}`;
test("Karten: eindeutige Schlüssel, keine Nummer doppelt, jede mit Zeichnung", () => {
  assert.equal(new Set(CARDS.map((c) => c.key)).size, CARDS.length);
  const all = CARDS.flatMap((c) => c.nrs); assert.equal(new Set(all).size, all.length);
  for (const c of CARDS) { assert.ok(c.open ? c.total === 0 : c.total > 0, c.key); assert.match(c.key, /^[a-z0-9-]+$/); assert.match(artOf(c), /^<svg.*<\/svg>$/); }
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
test("Privatbahnen: Hausnummer nur mit passender Bahn, Doppelnummern als ein Zug", () => {
  const N = (n, op) => normNr(n, op), C = (n, op) => name(cardOfNr(normNr(n, op)));
  assert.equal(N("304", "MGB"), "MGB ABeh 8/12 304"); assert.equal(typeOf("MGB ABeh 8/12 304"), "Orion"); assert.equal(C("Komet 2024", "Matterhorn Gotthard Bahn"), "MGB Komet");
  assert.equal(N("402", "NStCM"), "NStCM ABe 4/8 401"); assert.equal(N("ABe 4/8 401", "NStCM"), "NStCM ABe 4/8 401"); assert.equal(C("61", "Forchbahn"), "FB Be 4/6"); assert.equal(C("9303", "Montreux-Oberland Bernois"), "MOB ABe 4/4");
  assert.equal(C("Polaris 3091", ""), null); assert.equal(C("GGB Polaris 3091", ""), "GGB Polaris"); assert.equal(C("533 705", "RegionAlps"), "RegionAlps FLIRT Evo"); assert.equal(C("560 236", "TPF"), "TPF Domino");
  // Trams anderer Betriebe mit gleicher Bezeichnung bleiben, wie sie sind
  assert.equal(N("Be 4/6 61", "VBZ"), "Be 4/6 61"); assert.equal(N("Be 4/6 61", ""), "Be 4/6 61"); assert.equal(N("104", "BLT"), "104"); assert.equal(N("ABe 4/4 III 52", "RhB"), "ABe 4/4 III 52");
  // jede Nummer im Album bleibt beim Vereinheitlichen gleich und hat einen Typ
  for (const c of CARDS) for (const n of c.nrs) { assert.equal(normNr(n, c.op), n); assert.ok(typeOf(n, c.op), n); }
});
test("FLIRT Evo wird noch geliefert: keine Gesamtzahl, nie komplett", () => {
  const x = albumOf([t(1, { vehicle_numbers: ["533 501"] })]).cards.find((c) => c.owned); assert.equal(name(x), "Thurbo FLIRT Evo"); assert.equal(x.open, true); assert.equal(x.full, false);
});
test("FLIRT Evo: Nummer eintippen, nur im Bereich der Bahn", () => {
  const f = FLEET.find((x) => x[1] === 533 && x[3] === "Thurbo"); assert.equal(busNr(f, "501"), "533 501"); assert.equal(busNr(f, "12"), ""); assert.equal(busNr(FLEET.find((x) => x[1] === 533 && x[3] === "SBB"), "12"), "533 012"); assert.equal(busNr(FLEET[0], "3"), "");
});
test("Bahn aus dem Betreiber: Kürzel und ganze Namen", () => {
  for (const [op, g] of [["Montreux-Berner Oberland-Bahn", "MOB"], ["Berner Oberland-Bahnen", "BOB"], ["Transports publics neuchâtelois", "transN"], ["Transports publics fribourgeois", "TPF"], ["TMR", "TMR"], ["RegionAlps", "RegionAlps"], ["ASm", "ASm"], ["THURBO", "Thurbo"], ["ZB", "zb"], ["SBB", "SBB"], ["BVB", ""], ["Basler Verkehrsbetriebe", ""], ["Südbadenbus", ""], ["DB Regio AG, Regio Südwest", ""], ["SNCF", ""]]) assert.equal(fleetGroupOf(op), g, op);
});
test("Nur aktive Fahrzeuge: Ausgemustertes hat keine Karte, behält aber seinen Namen", () => {
  for (const n of ["565 731", "566 241", "561 081", "567 171", "560 213", "560 410", "524 302", "465 001", "Ge 4/4 II 628", "ABe 4/4 III 54", "RABe 4/12 NExT 32", "MOB GDe 4/4 6001"]) { assert.equal(cardOfNr(n), null, n); assert.ok(typeOf(n), n); }
  assert.equal(normNr("402", "TPC"), "TPC BDe 4/4 402"); assert.equal(cardOfNr("TPC BDe 4/4 402"), null); assert.equal(normNr("6004", "MOB"), "MOB GDe 4/4 6004");
  assert.equal(name(cardOfNr("560 246")), "TPF Domino"); assert.equal(name(cardOfNr("520 016")), "Thurbo GTW Seetaler"); assert.equal(name(cardOfNr("525 038")), "RegionAlps NINA"); assert.equal(name(cardOfNr(normNr("17", "RBS"))), "RBS Worbla"); assert.equal(name(cardOfNr("125 013")), "zb Meiringen–Innertkirchen");
  assert.equal(CARDS.find((c) => c.key === "thurbo-gtw-rabe-526").total, 108); // so viele nennt thurbo.ch (41 + 13 + 54)
});
test("Album: nur nahe am Ziel steht, wie viel noch fehlt", async () => {
  const { standText, nahe } = await import("../../js/lib/album.js");
  assert.deepEqual([[2, 62], [5, 93], [60, 62], [50, 62], [53, 62], [1, 2], [0, 2], [62, 62], [4, 0]].map(([a, b]) => standText(a, b)), ["2 gesammelt", "5 gesammelt", "Noch 2 bis komplett", "50 gesammelt", "Noch 9 bis komplett", "Noch 1 bis komplett", "0 gesammelt", "✓ komplett", "4 gesammelt"]);
  assert.equal(nahe(0, 2), 0);
});
