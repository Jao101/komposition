import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { usernameOf, splitLine, thin, toTrip, onlyNew, fetchStatuses } from "../../js/lib/trwl.js";

const F = JSON.parse(fs.readFileSync(new URL("../fixtures/trwl-statuses.json", import.meta.url)));
const [re, bus] = F.pages[0].data, [plane, s7] = F.pages[1].data;

test("Benutzername aus Eingabe, Link oder @", () => {
  assert.equal(usernameOf("@zugfan"), "zugfan");
  assert.equal(usernameOf("https://traewelling.de/@zug.fan_1"), "zug.fan_1");
  assert.equal(usernameOf(" zugfan "), "zugfan");
  assert.equal(usernameOf("zwei wörter"), "");
});

test("Linie aufteilen", () => {
  assert.deepEqual(splitLine("RE 36"), ["RE", "36"]);
  assert.deepEqual(splitLine("ICE123"), ["ICE", "123"]);
  assert.deepEqual(splitLine("209"), ["", "209"]);
  assert.deepEqual(splitLine("Einrücken"), ["", "Einrücken"]);
});

test("Status → Fahrt: Zug mit Tags, Strecke, Verspätung", () => {
  const t = toTrip(re, F.polyline.features[0].geometry.coordinates);
  assert.equal(t.from_station, "Ziegelbrücke"); assert.equal(t.to_station, "Chur");
  assert.equal(t.traveled_on, "2026-11-14"); assert.equal(t.km, 61.5);
  assert.equal(t.category, "RE"); assert.equal(t.details.line, "36"); assert.equal(t.train, "4321");
  assert.equal(t.delay_min, 7); assert.deepEqual(t.vehicle_numbers, ["511 107"]);
  assert.equal(t.details.wagon, "7"); assert.equal(t.details.class, "1. Klasse"); assert.equal(t.details.seat, "45");
  assert.equal(t.details.trwl, 9001); assert.equal(t.details.rs, "tr");
  assert.deepEqual(t.route[0], [47.1366, 9.0623], "Linie als [lat, lon]");
  assert.deepEqual(t.stops[0].c, [47.1366, 9.0623]);
  assert.equal(t.is_private, false); assert.equal(t.note, "Schöne Fahrt");
});

test("Status → Fahrt: Bus nach Mitternacht (Zürcher Datum), nur Follower = privat, Flug weg", () => {
  const b = toTrip(bus);
  assert.equal(b.category, "B"); assert.equal(b.details.line, "209"); assert.equal(b.train, "209");
  assert.equal(b.traveled_on, "2026-11-16"); assert.equal(b.is_private, true); assert.equal(b.route, null);
  assert.equal(toTrip(plane), null);
});

test("Doppelte: gleiche Träwelling-ID oder gleiche Abfahrt am gleichen Ort", () => {
  const rows = [toTrip(re), toTrip(bus), toTrip(s7), toTrip(s7)];
  const have = [{ from_station: "Rapperswil, Bahnhof", dep: "2026-11-16T00:15:00+01:00", details: {} }, { details: { trwl: 9001 } }];
  assert.deepEqual(onlyNew(rows, have).map((t) => t.details.trwl), [9004]);
});

test("Linie verdünnen", () => {
  const L = Array.from({ length: 1001 }, (_, i) => [i, i]);
  const T = thin(L, 400);
  assert.ok(T.length <= 401); assert.deepEqual(T[0], [0, 0]); assert.deepEqual(T.at(-1), [1000, 1000]);
});

test("Alle Seiten holen, mit Linien; unbekannter Name", async () => {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    if (url.includes("/polyline/")) return { ok: true, status: 200, json: async () => ({ data: url.includes("9001") ? F.polyline : { features: [] } }) };
    if (url.includes("nobody")) return { ok: false, status: 404 };
    const p = +new URL(url).searchParams.get("page");
    return { ok: true, status: 200, json: async () => F.pages[p - 1] };
  };
  const steps = [];
  const L = await fetchStatuses("testperson", { fetch: f, pause: 0, onStep: (n) => steps.push(n) });
  assert.equal(L.length, 4); assert.deepEqual(steps, [2, 4]);
  assert.equal(L[0][1].length, 3); assert.equal(L[1][1], null);
  assert.ok(calls.some((u) => u.endsWith("/polyline/9001,9002")));
  await assert.rejects(fetchStatuses("nobody", { fetch: f, pause: 0 }), /notfound/);
});

import { matchDeparture, trwlCheckinBody } from "../../js/lib/trwl.js";
const dep = (tripId, name, fahrtNr, when, cancelled = false) => ({ tripId, line: { name, fahrtNr }, plannedWhen: when, when, cancelled });

test("Zug bei Träwelling finden: gleiche Abfahrt, bei mehreren die gleiche Linie", () => {
  const row = { dep: "2026-12-21T07:10:00Z", category: "S", details: { line: "7" }, train: "18766" };
  const D = [dep("a", "S 7", "18766", "2026-12-21T08:10:00+01:00"), dep("b", "S 15", "19555", "2026-12-21T08:10:30+01:00"), dep("c", "S 7", "18768", "2026-12-21T08:40:00+01:00")];
  assert.equal(matchDeparture(D, row).tripId, "a");
  assert.equal(matchDeparture([D[1]], { ...row, details: {}, category: "", train: "" }).tripId, "b", "einziger Zug zur Zeit");
  assert.equal(matchDeparture([D[1], dep("d", "IR 36", "", "2026-12-21T08:10:00+01:00")], { ...row, details: {}, category: "", train: "" }), null, "zwei ohne Linie: unsicher");
  assert.equal(matchDeparture([dep("a", "S 7", "18766", "2026-12-21T08:10:00+01:00", true)], row), null, "ausgefallen");
  assert.equal(matchDeparture([dep("e", "IC 5", "1021", "2026-12-21T08:10:00+01:00"), D[1]], { dep: row.dep, category: "IC", train: "1021", details: {} }).tripId, "e", "per Zugnummer");
});

test("Check-in-Anfrage: privat bleibt privat", () => {
  const d = dep("a", "S 7", "18766", "2026-12-21T08:10:00+01:00");
  const b = trwlCheckinBody({ arr: "2026-12-21T07:41:00Z", note: "Hallo", is_private: true }, d, { id: 11 }, { id: 22 });
  assert.deepEqual([b.tripId, b.lineName, b.start, b.destination, b.visibility, b.body, b.toot], ["a", "S 7", 11, 22, 3, "Hallo", false]);
  assert.equal(trwlCheckinBody({ is_private: false }, d, { id: 1 }, { id: 2 }).visibility, 0);
});

import { planPush, trwlCategory, lineNameOf, manualTripBody } from "../../js/lib/trwl.js";

test("Senden planen: schon dort (±2 Min. oder Träwelling-ID), Zukunft, ohne Zeit", () => {
  const T = [
    { id: 1, dep: "2026-10-01T06:00:00Z", arr: "2026-10-01T06:30:00Z", details: {} },
    { id: 2, dep: "2026-10-02T06:00:00Z", arr: "2026-10-02T06:30:00Z", details: {} },
    { id: 3, dep: "2026-10-03T06:00:00Z", arr: "2026-10-03T06:30:00Z", details: { trwl: 5 } },
    { id: 4, dep: "2027-10-03T06:00:00Z", arr: "2027-10-03T06:30:00Z", details: {} },
    { id: 5, dep: null, arr: null, details: {} },
    { id: 6, dep: "2026-09-01T06:00:00Z", arr: "2026-09-01T06:30:00Z", details: {} },
  ];
  const S = [{ checkin: { origin: { departurePlanned: "2026-10-02T08:01:00+02:00" } } }];
  const p = planPush(T, S, Date.parse("2026-12-21T12:00:00Z"));
  assert.deepEqual(p.send.map((t) => t.id), [6, 1], "älteste zuerst");
  assert.deepEqual([p.there, p.future, p.noTime], [2, 1, 1]);
});

test("Eigene Fahrt bei Träwelling: Verkehrsart, Linie, Zeiten", () => {
  assert.equal(trwlCategory({ category: "S" }), "suburban");
  assert.equal(trwlCategory({ category: "IC" }), "national");
  assert.equal(trwlCategory({ category: "ICE" }), "nationalExpress");
  assert.equal(trwlCategory({ category: "IR" }), "national");
  assert.equal(trwlCategory({ category: "RE" }), "regionalExp");
  assert.equal(trwlCategory({ category: "T" }), "tram");
  assert.equal(trwlCategory({ category: "BAT" }), "ferry");
  assert.equal(trwlCategory({ category: "" }), "regional");
  assert.equal(lineNameOf({ category: "S", details: { line: "7" }, train: "18766" }), "S 7");
  assert.equal(lineNameOf({ category: "IC", train: "563", details: {} }), "IC 563");
  assert.equal(lineNameOf({ category: "PE", details: { line: "PE LIX" } }), "PE LIX");
  assert.equal(lineNameOf({ category: "", train: "", details: {} }), "Fahrt");
  const b = manualTripBody({ category: "S", train: "18766", details: { line: "7" }, dep: "2026-10-01T06:00:00Z", arr: "2026-10-01T06:00:00Z" }, { id: 1 }, { id: 2 });
  assert.deepEqual([b.category, b.lineName, b.journeyNumber, b.originId, b.destinationId], ["suburban", "S 7", 18766, 1, 2]);
  assert.equal(b.destinationArrivalPlanned, "2026-10-01T06:01:00.000Z", "Ankunft nach Abfahrt");
});

test("Doppelte: gegen andere Quellen nach Zeit und Ort, innerhalb von Träwelling nur nach ID", () => {
  const have = [{ dep: "2026-12-21T17:26:00Z", from_station: "Bubikon, Bahnhof", details: {} }];
  const rows = [{ dep: "2026-12-21T17:27:00Z", from_station: "Bubikon", details: { trwl: 1 } }, { dep: "2026-12-21T17:40:00Z", from_station: "Bubikon", details: { trwl: 2 } }, { dep: "2026-12-21T17:41:00Z", from_station: "X", details: { trwl: 3 } }];
  assert.deepEqual(onlyNew(rows, have).map((t) => t.details.trwl), [2, 3], "kurzer Umstieg bleibt");
});

test("sameStation: gleicher Ort ja, anderer Ort mit gleichem Wort nein", async () => {
  const { sameStation } = await import("../../js/lib/trwl.js");
  assert.equal(sameStation("Frankfurt am Main Flughafen Fernbahnhof", "Zürich Flughafen, Bahnhof"), false);
  assert.equal(sameStation("Frankfurt am Main Flughafen Fernbahnhof", "Frankfurt (Main) Flughafen Fernbahnhof"), true);
  assert.equal(sameStation("Altglashütten-Falkau", "Glashütten, Kirche"), false);
  assert.equal(sameStation("Altglashütten-Falkau", "Altglashütten-Falkau, Bahnhof"), true);
  assert.equal(sameStation("Vallorcine", "Vallorbe"), false);
  assert.equal(sameStation("Bruxelles-Midi - Brussel-Zuid", "Brux.-Midi/Brus.-Zuid"), true);
  assert.equal(sameStation("Bahnhof Glattbrugg", "Glattbrugg, Bahnhof"), true);
  assert.equal(sameStation("Zürich HB", "Zürich HB"), true);
  assert.equal(sameStation("Freiburg(Breisgau) Hbf", "Freiburg (Breisgau) Hauptbahnhof"), true);
});

test("planPush: direkt bei Träwelling eingecheckt (Zeit anders) wird verknüpft; Ankunft vor Abfahrt nicht gesendet", async () => {
  const { planPush } = await import("../../js/lib/trwl.js");
  const S = [{ id: 77, checkin: { origin: { station: { name: "Bubikon" }, departurePlanned: "2026-12-20T07:21:00Z" }, destination: { station: { name: "Zürich HB" }, arrivalPlanned: "2026-12-20T07:50:00Z" } } }];
  const T = [
    { id: 1, from_station: "Bubikon", to_station: "Zürich HB", dep: "2026-12-20T07:24:00Z", arr: "2026-12-20T07:50:00Z" }, // 3 Min. anders, gleicher Ort
    { id: 2, from_station: "Rüti ZH", to_station: "Rapperswil", dep: "2026-12-20T07:30:00Z", arr: "2026-12-20T07:40:00Z" }, // gleiche Zeit, anderer Ort
    { id: 3, from_station: "Glattbrugg", to_station: "Zürich Flughafen", dep: "2026-11-30T20:15:00Z", arr: "2026-11-30T19:21:00Z" },
  ];
  const p = planPush(T, S, Date.parse("2026-12-21T12:00:00Z"));
  assert.deepEqual(p.links.map((l) => [l.t.id, l.id]), [[1, 77]]);
  assert.deepEqual(p.send.map((t) => t.id), [2]);
  assert.deepEqual(p.badTime.map((t) => t.id), [3]);
  assert.equal(p.there, 1);
});

import { departuresFor, journeyNo, legOnTrip } from "../../js/lib/trwl.js";

test("Zugnummer aus der Fahrplan-ID, kurze Nummern sind Linien", () => {
  assert.equal(journeyNo({ train: "15", details: { ojp: { j: "ch:1:sjyid:100001:19569-001" } } }), "19569");
  assert.equal(journeyNo({ train: "880", details: { ojp: { j: "ch:1:sjyid:100637:plan:396843b4-2aee-4162-9bc9-359ae922e77a" } } }), "880");
  assert.equal(journeyNo({ train: "5", details: {} }), "");
});

test("S-Bahn ohne Linie in details: per Zugnummer, sonst «S5», nie das Tram 5", () => {
  const T = "2026-12-22T17:09:00Z", D = [dep("ir", "IR13", "3279", "2026-12-22T17:08:00Z"), dep("s15", "S15", "19569", T), dep("s5", "S5", "18568", T), dep("tram", "5", "32192", T)];
  assert.equal(matchDeparture(D, { dep: T, category: "S", train: "15", details: { ojp: { j: "ch:1:sjyid:100001:19569-001" } } }).tripId, "s15");
  assert.equal(matchDeparture(D, { dep: T, category: "S", train: "5", details: {} }).tripId, "s5");
  assert.equal(matchDeparture(D, { dep: T, category: "T", train: "5", details: {} }).tripId, "tram");
  assert.deepEqual(departuresFor(D, { dep: T, category: "S", train: "9", details: {} }), []);
  const two = [dep("hin", "885", "85347", T), dep("her", "885", "85348", T)];
  assert.deepEqual(departuresFor(two, { dep: T, category: "B", train: "885", details: {} }).map((d) => d.tripId), ["hin", "her"], "beide Richtungen: der Halt entscheidet");
});

test("Ein- und Ausstieg vom Träwelling-Zug nehmen, Gegenrichtung passt nicht", () => {
  const st = (id, name, latitude, longitude, arrivalPlanned, departurePlanned) => ({ station: { id, name, latitude, longitude }, latitude, longitude, arrivalPlanned, departurePlanned });
  const S = [st(1, "Zürich HB", 47.379, 8.539, "2026-12-22T17:08:00+00:00", "2026-12-22T17:09:00+00:00"), st(2, "Uster", 47.351, 8.718, "2026-12-22T17:23:00+00:00", "2026-12-22T17:24:00+00:00"), st(3, "Bubikon", 47.27, 8.824, "2026-12-22T17:36:00+00:00", null)];
  const row = { dep: "2026-12-22T17:09:00Z", arr: "2026-12-22T17:35:00Z", from_station: "Zürich HB", to_station: "Bubikon", stops: [{ n: "Zürich HB", c: [47.37905, 8.5389] }, { n: "Bubikon", c: [47.27006, 8.82414] }] };
  const L = legOnTrip(S, row);
  assert.deepEqual([L.from.id, L.to.id, L.arrival], [1, 3, "2026-12-22T17:36:00+00:00"], "Planzeit von Träwelling");
  assert.equal(legOnTrip(S.slice(0, 2), row), null);
  assert.equal(legOnTrip([], row), null);
});

import { newDestination } from "../../js/lib/trwl.js";

test("Ziel ändern: Halt auf demselben Träwelling-Zug nach dem Einstieg", () => {
  const h = (id, name, la, lo, a, d) => ({ id: id * 10, station: { id, name, latitude: la, longitude: lo }, latitude: la, longitude: lo, arrivalPlanned: a, departurePlanned: d });
  const S = [h(9, "Zürich Stadelhofen", 47.3667, 8.5487, null, "2026-12-22T17:00:00Z"), h(1, "Zürich HB", 47.379, 8.539, "2026-12-22T17:08:00Z", "2026-12-22T17:09:00Z"), h(2, "Uster", 47.351, 8.718, "2026-12-22T17:23:00Z", "2026-12-22T17:24:00Z"), h(3, "Bubikon", 47.27, 8.824, "2026-12-22T17:35:00Z", null)];
  const c = { origin: S[1], destination: S[3] }, to = (n, la, lo) => ({ to_station: n, stops: [{ n: "Zürich HB", c: [47.379, 8.539] }, { n, ...(la ? { c: [la, lo] } : {}) }] });
  assert.deepEqual(newDestination(S, c, to("Uster", 47.3511, 8.7181)), { id: 2, arrival: "2026-12-22T17:23:00Z" });
  assert.deepEqual(newDestination(S, c, to("Uster")), { id: 2, arrival: "2026-12-22T17:23:00Z" }, "ohne Koordinate nach Name");
  assert.deepEqual(newDestination(S, c, to("Bubikon", 47.27, 8.824)), { same: true });
  assert.equal(newDestination(S, c, to("Zürich Stadelhofen", 47.3667, 8.5487)), null, "vor dem Einstieg");
  assert.equal(newDestination(S, c, to("Chur", 46.853, 9.529)), null, "hält dort nicht");
});

test("planPush: gleiche Abfahrt ±2 Min. wird verknüpft, jede Nummer nur einmal", () => {
  const s = (id, dep, a, b) => ({ id, checkin: { origin: { station: { name: a }, departurePlanned: dep }, destination: { station: { name: b } } } });
  const S = [s(70, "2026-12-20T07:24:00Z", "Bubikon", "Zürich HB"), s(71, "2026-12-20T07:25:00Z", "Uster", "Wetzikon ZH"), s(72, "2026-12-19T12:39:00Z", "Bubikon", "Zürich Stadelhofen")];
  const t = (id, dep, a, b, details = {}) => ({ id, dep, arr: new Date(Date.parse(dep) + 18e5).toISOString(), from_station: a, to_station: b, details });
  const T = [t(1, "2026-12-20T07:25:00Z", "Bubikon", "Zürich HB"), t(2, "2026-12-19T12:39:00Z", "Bubikon", "Zürich Stadelhofen"), t(3, "2026-12-20T07:24:00Z", "Bern", "Thun", { trwl: 71 })];
  const p = planPush(T, S, Date.parse("2026-12-21T12:00:00Z"));
  assert.deepEqual([p.links.map((l) => [l.t.id, l.id]), p.there, p.send.length], [[[1, 70], [2, 72]], 3, 0]);
  assert.deepEqual(planPush([T[1]], S, Date.parse("2026-12-21T12:00:00Z"), [72]).links, [], "Nummer gehört schon zu einer anderen Fahrt");
});

import { midStops } from "../../js/lib/trwl.js";

test("Zwischenhalte für eine eigene Fahrt: Zeiten bekannt, verteilt und streng steigend", () => {
  const s = (n, la, t) => ({ n, c: [la, 8.5], ...(t ? { t } : {}) }), z = (m) => m.map((x) => [x.n, new Date(x.t).toISOString().slice(11, 19)]);
  const T = { dep: "2026-12-22T10:00:00Z", arr: "2026-12-22T10:40:00Z" };
  assert.deepEqual(z(midStops({ ...T, stops: [s("A", 47), s("B", 47.1), s("C", 47.2), s("D", 47.4)] })), [["B", "10:10:00"], ["C", "10:20:00"]], "nach Strecke verteilt");
  assert.deepEqual(z(midStops({ ...T, stops: [s("A", 47), s("B", 47.1, "2026-12-22T10:05:00Z"), s("", 47.15), s("C", 47.2, "2026-12-22T10:05:00Z"), s("D", 47.4)] })), [["B", "10:05:00"], ["C", "10:05:01"]], "gleiche Minute, Wegpunkt ohne Namen fällt weg");
  assert.deepEqual(z(midStops({ ...T, stops: [s("A", 47), s("B", 47.1, "2026-12-22T10:00:00Z"), s("C", 47.2, "2026-12-22T10:40:00Z"), s("D", 47.4)] })), [["B", "10:00:01"], ["C", "10:39:59"]]);
  assert.deepEqual(midStops({ ...T, stops: [s("A", 47), s("D", 47.4)] }), []);
  const b = manualTripBody({ ...T, category: "S", train: "4" }, { id: 1 }, { id: 2 }, [{ id: 3, t: Date.parse("2026-12-22T10:10:00Z") }]);
  assert.deepEqual(b.stopovers, [{ stationId: 3, arrival: "2026-12-22T10:10:00.000Z", departure: "2026-12-22T10:10:00.000Z" }]);
});


test("legOnTrip: Bushalte im Minutenabstand, der richtige Halt zählt (Jona, Geberit statt Grünfeld)", () => {
  const H = (id, name, c, m) => ({ id: 900 + id, station: { id, name, latitude: c[0], longitude: c[1] }, latitude: c[0], longitude: c[1], arrivalPlanned: `2026-12-23T14:${m}:00Z`, departurePlanned: `2026-12-23T14:${m}:00Z` });
  const S = [H(1, "Jona, Grünfeld", [47.22229, 8.8422], 50), H(2, "Jona, Geberit", [47.22499, 8.84378], 51), H(3, "Jona, Molkereistrasse", [47.23059, 8.8371], 56), H(4, "Jona, Bahnhof", [47.22977, 8.83459], 57), H(5, "Jona, Kreuz", [47.2275, 8.834], 58)];
  const row = { from_station: "Jona, Geberit", to_station: "Jona, Bahnhof", dep: "2026-12-23T14:51:00Z", arr: "2026-12-23T14:57:00Z", stops: [{ n: "Jona, Geberit", c: [47.22499, 8.84378] }, { n: "Jona, Bahnhof", c: [47.22977, 8.83459] }] };
  const ids = (L) => [L.from.id, L.to.id, L.departure];
  assert.deepEqual(ids(legOnTrip(S, row)), [2, 4, "2026-12-23T14:51:00Z"]);
  assert.deepEqual(ids(legOnTrip(S.map((x) => ({ ...x, station: { ...x.station, name: "Halt " + x.station.id } })), row)), [2, 4, "2026-12-23T14:51:00Z"]); // andere Namen: der nächste
  assert.deepEqual(ids(legOnTrip(S, { ...row, stops: [{ n: "Jona, Geberit" }, { n: "Jona, Bahnhof" }] })), [2, 4, "2026-12-23T14:51:00Z"]); // ohne Koordinaten: der Name
});

test("newDestination: Nachbarhalt ist nicht das richtige Ziel (Bahnhof Süd statt Bahnhof)", () => {
  const H = (id, name, c, m) => ({ id: 900 + id, station: { id, name, latitude: c[0], longitude: c[1] }, arrivalPlanned: `2026-12-23T12:${m}:00Z`, departurePlanned: `2026-12-23T12:${m}:00Z` });
  const S = [H(1, "Hinwil, Zürichstrasse", [47.306785, 8.819793], "06"), H(2, "Wetzikon ZH, Stadion", [47.314228, 8.799352], "08"), H(3, "Wetzikon ZH, Bahnhof Süd", [47.317275, 8.791801], "10"), H(4, "Wetzikon ZH, Bahnhof", [47.31803, 8.792288], "13")];
  const row = { to_station: "Wetzikon ZH, Bahnhof Süd", arr: "2026-12-23T12:10:00Z", stops: [{ n: "Hinwil, Zürichstrasse", c: [47.30699, 8.81956] }, { n: "Wetzikon ZH, Bahnhof Süd", c: [47.31727, 8.7919] }] };
  assert.deepEqual(newDestination(S, { origin: S[0], destination: S[3] }, row), { id: 3, arrival: "2026-12-23T12:10:00Z" });
  assert.deepEqual(newDestination([], { origin: S[0], destination: S[2] }, row), { same: true });
  assert.deepEqual(newDestination(S, { origin: S[0], destination: { station: { ...S[2].station, name: "Wetzikon Süd" } } }, row), { same: true }); // anderer Name, gleicher Halt
});

const status = (o = {}) => ({ id: 1, visibility: 0, tags: [], checkin: { category: "suburban", lineName: "S15", journeyNumber: 19569, operator: { name: "Schweizerische Bundesbahnen" }, distance: 1000,
  origin: { station: { name: "Zürich HB", latitude: 47.378, longitude: 8.54 }, departurePlanned: "2026-12-09T17:09:00Z" }, destination: { station: { name: "Bubikon", latitude: 47.27, longitude: 8.82 }, arrivalPlanned: "2026-12-09T17:35:00Z", arrivalReal: "2026-12-09T17:40:00Z" }, ...o } });
test("Import: von Hand eingetragene Zeit ist nicht der Fahrplan (Verspätung zählt nicht doppelt)", async () => {
  const { toTrip } = await import("../../js/lib/trwl.js");
  const t = toTrip(status({ manualArrival: "2026-12-09T17:40:00Z", manualDeparture: "2026-12-09T17:11:00Z" }));
  assert.deepEqual([t.dep, t.arr, t.delay_min, t.stops[1].t], ["2026-12-09T17:09:00Z", "2026-12-09T17:35:00Z", 5, "2026-12-09T17:35:00Z"]);
});
test("Import: fehlende Zugart nur ergänzen, wenn sie sicher ist", async () => {
  const { toTrip, fillCategories } = await import("../../js/lib/trwl.js");
  const go = (...L) => fillCategories(L.map((o) => { const s = status(o); return [s, toTrip(s)]; })).map(([, t]) => `${t.category}|${t.details.line}|${t.train}`);
  assert.deepEqual(go({ lineName: "9", journeyNumber: 18926 }, { category: "regional", lineName: "75", journeyNumber: 2109 }, { category: "regional", lineName: "1", journeyNumber: 5241, operator: { name: "THURBO" } }), ["S|9|18926", "IR|75|2109", "RE|1|5241"]);
  assert.deepEqual(go({ category: "regional", lineName: "1", journeyNumber: 5561, operator: { name: "Österreichische Bundesbahnen" } }), ["|1|5561"], "unsicher: leer lassen");
});
test("Import: Tram, Metro, Seilbahn und Ersatzbus", async () => {
  const { toTrip, cleanUnits } = await import("../../js/lib/trwl.js"), { modeOf } = await import("../../js/lib/modes.js");
  const go = (category, lineName, mode) => { const t = toTrip(status({ category, lineName, mode, journeyNumber: 77 })); return [t.category, t.train]; };
  assert.deepEqual([go("tram", "T1"), go("subway", "m2"), go("bus", "B 885"), go("tram", "24", "FUNICULAR"), go("tram", "A")], [["T", "1"], ["M", "2"], ["B", "885"], ["FUN", "24"], ["T", "A"]]);
  assert.equal(modeOf(go("bus", "EV2")[0]), "bus"); assert.equal(modeOf(go("subway", "U14")[0]), "metro");
  assert.deepEqual(cleanUnits("94 85 3 502 023-4, RJ, 501 ???"), ["502 023"]);
});
test("Zweite Quelle füllt nur leere Felder", async () => {
  const { pairUp, fill } = await import("../../js/lib/trwl.js");
  const h = { id: 9, dep: "2026-12-09T17:09:00Z", arr: "2026-12-09T17:35:00Z", from_station: "Zürich HB", to_station: "Bubikon", train: "19569", operator: "SBB", vehicle_type: "", note: "", is_private: false, details: { trwl: 1 } };
  const r = { ...h, id: undefined, operator: "X", vehicle_type: "DTZ", is_private: true, details: { viaduct: "7", class: "2. Klasse" } };
  const { fresh, pairs } = pairUp([r], [h]);
  assert.equal(fresh.length, 0);
  assert.deepEqual(fill(pairs[0][1], pairs[0][0]), { vehicle_type: "DTZ", details: { trwl: 1, viaduct: "7", class: "2. Klasse" } });
  assert.equal(fill(h, h), null);
});
