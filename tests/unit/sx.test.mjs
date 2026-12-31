import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSx, sxForTrip, sxAtStop, sxForJourney, uicOf, frequentStops } from "../../js/lib/sx.js";
const eq = assert.deepEqual;

const XML = readFileSync("tests/fixtures/sx-unplanned.xml", "utf8");
const NOW = Date.parse("2026-12-20T14:20:00Z");

test("parseSx: echte Störungsdatei (20.12.2026, gekürzt)", () => {
  const L = parseSx(XML, NOW);
  assert.equal(L.length, 6);
  const la = L.find((x) => x.title === "Einschränkung Lausanne - Genève");
  assert.ok(la, "Lausanne - Genève");
  assert.equal(la.operator, "SBB"); assert.equal(la.causeText, "Technische Störung");
  assert.ok(la.stops.some((s) => s.ref === "8501120" && s.n === "Lausanne"));
  assert.ok(la.journeys.includes("ch:1:sjyid:100001:1708-001"));
  assert.ok(la.consequence || la.text, "Details");
  const bus = L.find((x) => x.title.startsWith("Einschränkung Linien 182"));
  assert.deepEqual(bus.lines.sort(), ["182", "572"]); assert.equal(bus.reason.length > 0, true); assert.match(bus.duration, /16:00/);
  const lift = L.find((x) => x.lift); assert.ok(lift && lift.stops.length === 1);
  assert.ok(L.some((x) => x.resolved), "«Aufgehoben» erkannt");
  assert.equal(L.at(-1).resolved, true, "Aufgehobene zuletzt");
  assert.equal(parseSx(XML, Date.parse("2026-12-22T12:00:00Z")).filter((x) => x.title.includes("Lausanne")).length, 0, "abgelaufen");
  assert.equal(uicOf("ch:1:sloid:7000:0:3"), "8507000");
});

test("Zuordnung: Zug, Strecke, Ein-/Ausstieg, Linie, Bahnhof", () => {
  const L = parseSx(XML, NOW);
  const t = (o) => ({ stops: [], details: {}, ...o });
  assert.equal(sxForJourney(L, "ch:1:sjyid:100001:1715-001").length, 1);
  // genau der Zug
  assert.equal(sxForTrip(L, t({ details: { ojp: { j: "ch:1:sjyid:100001:1708-001" } }, stops: [{ n: "Bern" }, { n: "Fribourg" }] })).length, 1);
  // Strecke Morges → Genève (zwei betroffene Halte)
  assert.equal(sxForTrip(L, t({ stops: [{ n: "Morges" }, { n: "Nyon" }, { n: "Genève" }] }))[0].title, "Einschränkung Lausanne - Genève");
  // nur durch Lausanne nach Bern: nicht betroffen
  assert.equal(sxForTrip(L, t({ stops: [{ n: "Lausanne" }, { n: "Fribourg" }, { n: "Bern" }] })).filter((x) => x.title.includes("Genève")).length, 0);
  // Lift: nur an Ein- oder Ausstieg
  const lift = L.find((x) => x.lift), at = lift.stops[0];
  assert.ok(sxForTrip(L, t({ stops: [{ n: at.n }, { n: "Irgendwo" }] })).includes(lift));
  assert.ok(!sxForTrip(L, t({ stops: [{ n: "A" }, { n: at.n }, { n: "B" }] })).includes(lift));
  // Bus-Linie beim Betreiber
  assert.equal(sxForTrip(L, t({ operator: "PostAuto", stops: [{ n: "X" }, { n: "Y" }] }), "182").length, 1);
  assert.equal(sxForTrip(L, t({ operator: "VBZ", stops: [{ n: "X" }, { n: "Y" }] }), "182").length, 0);
  // Bahnhof: mit UIC oder Name, Lift nur auf Wunsch
  assert.equal(sxAtStop(L, { n: "Nyon" }).length, 1); assert.equal(sxAtStop(L, { n: "x", ref: "8501030" }).length, 1);
  assert.equal(sxAtStop(L, { n: at.n }).length, 0); assert.equal(sxAtStop(L, { n: at.n }, { lift: true }).length, 1);
  assert.deepEqual(frequentStops([{ from_station: "A", to_station: "B" }, { from_station: "B", to_station: "A" }, { from_station: "C", to_station: "B" }]), ["B", "A"]);
});

test("pushPlan: laufende Fahrt, oft gefahrener Bahnhof (nur neue Störungen), je einmal", async () => {
  const { pushPlan, pushText } = await import("../../supabase/functions/disruptions/plan.js");
  const L = parseSx(XML, NOW), la = L.find((x) => x.title.includes("Genève"));
  const run = { id: 7, user_id: "u1", from_station: "Morges", to_station: "Genève", stops: [{ n: "Morges" }, { n: "Nyon" }, { n: "Genève" }], dep: "2026-12-20T14:10:00Z", arr: "2026-12-20T14:45:00Z", details: {} };
  const old = (i) => ({ id: 100 + i, user_id: "u2", from_station: "Nyon", to_station: "Bern", stops: [], dep: "2026-12-01T08:00:00Z", arr: "2026-12-01T09:00:00Z", details: {} });
  const P = pushPlan(L, [run, old(1), old(2), old(3)], NOW, { fresh: 365 * 864e5 });
  assert.deepEqual(P.filter((p) => p.sx === la).map((p) => [p.user_id, p.trip?.id ?? null]), [["u1", 7], ["u2", null]]);
  assert.equal(pushPlan(L, [old(1), old(2), old(3)], NOW + 3 * 36e5).length, 0, "alte Störung am Bahnhof: keine Meldung");
  assert.equal(pushPlan(L, [old(1), old(2)], NOW, { fresh: 365 * 864e5 }).length, 0, "erst ab 3 Fahrten");
  const m = pushText(P[0]); assert.match(m.title, /Genève/); assert.match(m.body, /Morges → Genève/); assert.equal(m.url, "./#/live/7");
});

test("geplante: Zeiträume, sxAt, sxBetween", async () => {
  const { sxAt, sxBetween } = await import("../../js/lib/sx.js");
  const U = parseSx(XML, NOW);
  assert.ok(U.every((x) => x.planned === false && x.periods.length >= 1), "ungeplant mit periods");
  const P = JSON.parse(readFileSync(new URL("../fixtures/sx-planned.json", import.meta.url), "utf8")).list;
  const zer = P.find((x) => x.title.includes("Reisegepäck"));
  eq(sxAt([zer], Date.parse("2026-12-21T12:00:00Z")).length, 0, "zwischen den Zeiten");
  const on = sxAt([zer], Date.parse("2026-12-22T14:35:00Z"))[0];
  eq(new Date(on.from).toISOString(), "2026-12-22T14:30:00.000Z", "from = Zeitraum, der gilt");
  eq(sxBetween(P, Date.parse("2026-12-23T09:00:00Z"), Date.parse("2026-12-23T10:00:00Z")).map((x) => x.title.slice(0, 12)).sort(), ["Spreitenbach", "Unterbruch I", "Unterbruch S"]);
});

test("Vorabend-Push: nur was morgen neu beginnt, an oft gefahrenen Bahnhöfen", async () => {
  const { eveningPlan, eveningText, zurichHour } = await import("../../supabase/functions/disruptions/plan.js");
  const P = JSON.parse(readFileSync(new URL("../fixtures/sx-planned.json", import.meta.url), "utf8")).list;
  const at = Date.parse("2026-12-20T18:30:00Z"); eq(zurichHour(at), 19);
  const t = (u, from, to) => ({ user_id: u, from_station: from, to_station: to });
  const T = [t("a", "Visp", "Zermatt"), t("a", "Zermatt", "Visp"), t("a", "Täsch", "Zermatt"), t("b", "Moutier", "Biel/Bienne"), t("b", "Moutier", "Biel/Bienne"), t("b", "Biel/Bienne", "Moutier")];
  const E = eveningPlan(P, T, at);
  eq(E.map((e) => [e.user_id, e.sx.title]), [["a", "Beschränkter Platz für Reisegepäck"]], "Moutier läuft schon länger: keine Meldung");
  const m = eveningText(E[0]); assert.match(m.title, /^Morgen: Beschränkter Platz/); assert.match(m.body, /^Ab 15:30/);
});

test("sxForTrip: Störung nur am Zug ab dem Trennbahnhof", () => {
  const x = { journeys: ["ch:1:sjyid:1:4265-1"], stops: [], lines: [], operator: "" }, t = (details) => ({ stops: [{ n: "Bern" }, { n: "Brig" }], details });
  assert.equal(sxForTrip([x], t({ ojp: { j: "a" }, ojp2: { j: "ch:1:sjyid:1:4265-1" } })).length, 1); assert.equal(sxForTrip([x], t({ ojp: { j: "a" } })).length, 0);
});

test("Störungs-Mitteilungen: fertig gezählte Bahnhöfe geben dasselbe wie alle Fahrten", async () => {
  const { pushPlan, eveningPlan } = await import("../../supabase/functions/disruptions/plan.js");
  const now = Date.parse("2026-12-31T12:00:00Z"), u = "a", b = "b";
  const old = Array.from({ length: 4 }, (_, i) => ({ id: i, user_id: u, from_station: "Bubikon", to_station: "Uster", stops: [], dep: "2026-12-0" + (i + 1) + "T08:00:00Z", arr: "2026-12-0" + (i + 1) + "T08:20:00Z" }));
  const sx = (id, n, more = {}) => ({ id, stops: [{ n }], journeys: [], lines: [], updated: now - 6e4, periods: [], ...more });
  const list = [sx("1", "Uster"), sx("2", "Olten"), sx("3", "Bubikon", { lift: true })];
  const run = { id: 9, user_id: b, from_station: "Olten", to_station: "Bern", stops: [], dep: "2026-12-31T11:50:00Z", arr: "2026-12-31T12:30:00Z" };
  const often = new Map([[u, ["Bubikon", "Uster"]]]), ids = (r) => r.map((x) => [x.user_id, x.sx.id, x.trip?.id]).sort();
  const alle = ids(pushPlan(list, [...old, run], now)); assert.deepEqual(alle, [["a", "1", undefined], ["b", "2", 9]]);
  assert.deepEqual(ids(pushPlan(list, [run], now, { often })), alle);
  const m = [sx("5", "Uster", { from: now + 10 * 36e5, to: now + 20 * 36e5, periods: [[now + 10 * 36e5, now + 20 * 36e5]] })];
  assert.equal(eveningPlan(m, old, now).length, 1); assert.deepEqual(eveningPlan(m, [], now, { often }), eveningPlan(m, old, now));
});
