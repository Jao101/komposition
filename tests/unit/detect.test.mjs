import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { project, uicOf, moving, rideCandidates, sure, boardings, meters } from "../../js/lib/detect.js";
import { decodePolyline } from "../../js/lib/transitous.js";

// Aufgezeichnet (Transitous map/trips um Rapperswil, 21.12.2026) und eine ganze Fahrt der S6
const SEG = JSON.parse(readFileSync("tests/fixtures/tr-maptrips-rapperswil.json", "utf8"));
const TRIP = JSON.parse(readFileSync("tests/fixtures/tr-trip-s6.json", "utf8"));
const seg = (line, from) => SEG.find((s) => s.trips[0].routeShortName === line && s.from.name === from);
// Punkt bei Anteil f der Strecke, zur passenden Fahrplanzeit plus lag Minuten
function at(s, f, lag = 0) {
  const L = decodePolyline(s.polyline, 5), len = project(L, L[0]).len;
  let run = 0;
  for (let i = 1; i < L.length; i++) {
    const d = meters(L[i - 1], L[i]);
    if (run + d >= f * len) { const t = (f * len - run) / d; return { lat: L[i - 1][0] + (L[i][0] - L[i - 1][0]) * t, lon: L[i - 1][1] + (L[i][1] - L[i - 1][1]) * t, t: Date.parse(s.departure) + (Date.parse(s.arrival) - Date.parse(s.departure)) * f + lag * 6e4, speed: 20 }; }
    run += d;
  }
}

test("project: Abstand und Weg entlang der Linie", () => {
  const L = [[47, 8], [47, 8.01]];
  const p = project(L, [47.001, 8.005]);
  assert.ok(Math.abs(p.d - 111) < 2, String(p.d));
  assert.ok(Math.abs(p.along - p.len / 2) < 2);
});

test("uicOf: SLOID -> Schweizer Haltestellennummer", () => {
  assert.equal(uicOf("ch-opentransportdataswiss27_ch:1:sloid:3115:2:2"), "8503115");
  assert.equal(uicOf("ch-opentransportdataswiss27_Parentch:1:sloid:3000"), "8503000");
  assert.equal(uicOf("ch-opentransportdataswiss27_ch:1:sloid:91746:0:1"), "8591746");
  assert.equal(uicOf("de-DELFI_de:08317:14500"), null);
});

test("moving: Geschwindigkeit oder Weg pro Zeit", () => {
  assert.equal(moving([{ lat: 47, lon: 8, t: 0, speed: 12 }]), true);
  assert.equal(moving([{ lat: 47, lon: 8, t: 0, speed: 1 }]), false);
  assert.equal(moving([{ lat: 47, lon: 8, t: 0 }, { lat: 47.002, lon: 8, t: 20e3 }]), true); // 222 m in 20 s
  assert.equal(moving([{ lat: 47, lon: 8, t: 0 }, { lat: 47.0002, lon: 8, t: 20e3 }]), false);
});

test("rideCandidates: S6 zwischen Schmerikon und Blumenau wird erkannt, auch mit Verspätung", () => {
  const s = seg("S6", "Schmerikon");
  for (const lag of [0, 4]) {
    const C = rideCandidates(SEG, [at(s, 0.5, lag), at(s, 0.55, lag)]);
    assert.equal(C[0].line, "S6");
    assert.equal(C[0].from, "Schmerikon");
    assert.equal(C[0].lag, lag);
    assert.ok(sure(C));
  }
});

test("rideCandidates: Gegenrichtung und falsche Zeit fallen weg", () => {
  const s = seg("S7", "Feldbach");
  const fwd = [at(s, 0.3), at(s, 0.6)];
  assert.equal(rideCandidates(SEG, fwd)[0]?.line, "S7");
  assert.equal(rideCandidates(SEG, fwd)[0]?.from, "Feldbach");
  const back = [fwd[1], { ...fwd[0], t: fwd[1].t + 30e3 }]; // gleiche Strecke, aber rückwärts
  assert.ok(!rideCandidates(SEG, back).some((c) => c.from === "Feldbach" && c.line === "S7"));
  const late = fwd.map((p) => ({ ...p, t: p.t + 60 * 6e4 })); // eine Stunde später fährt hier diese S7 nicht mehr
  assert.ok(!rideCandidates(SEG, late).some((c) => c.from === "Feldbach"));
});

test("rideCandidates: Bus 622 in Jona", () => {
  const s = seg("622", "Jona, Bollwies");
  const C = rideCandidates(SEG, [at(s, 0.2), at(s, 0.7)]);
  assert.equal(C[0].line, "622");
  assert.equal(C[0].mode, "BUS");
});

test("rideCandidates: weit weg von jeder Linie -> nichts", () => {
  const s = seg("S6", "Schmerikon"), p = at(s, 0.5);
  assert.deepEqual(rideCandidates(SEG, [{ ...p, lat: p.lat + 0.02 }]), []);
});

test("boardings: Halte bis zum letzten erreichten, neuester zuerst, mit Schweizer Nummer", () => {
  const B = boardings(TRIP, "Schmerikon");
  assert.equal(B[0].n, "Schmerikon");
  assert.equal(B[0].id, "8503115");
  assert.equal(B.at(-1).n, "Schwanden GL");
  assert.equal(B.at(-1).dep, "2026-12-21T14:34:00Z");
  assert.ok(!B.some((x) => x.n === "Blumenau" || x.n === "Rapperswil SG"));
  assert.equal(boardings(TRIP, "Unbekannt")[0].n, "Blumenau"); // Name nicht gefunden: alles bis vor dem Ziel
});
