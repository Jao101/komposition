import { test } from "node:test";
import assert from "node:assert/strict";
import { yearReview, reviewYear, depMinute, clock } from "../../js/lib/review.js";

const t = (o) => ({ id: Math.random(), user_id: "me", km: 10, stops: [], vehicle_numbers: [], delay_min: 0, points: 5, operator: "SBB", category: "S", ...o });
const T = [
  t({ traveled_on: "2025-05-01", from_station: "Zürich HB", to_station: "Bern", km: 120 }),
  t({ traveled_on: "2026-03-02", from_station: "Zürich HB", to_station: "Rapperswil", km: 35, dep: "2026-03-02T05:12:00Z", vehicle_numbers: ["511 069"], delay_min: 7 }),
  t({ traveled_on: "2026-03-03", from_station: "Zürich HB", to_station: "Rapperswil", km: 35, dep: "2026-03-03T22:40:00Z", vehicle_numbers: ["511 069"] }),
  t({ traveled_on: "2026-08-10", from_station: "Zürich HB", to_station: "Genève", km: 160, dep: "2026-08-10T09:00:00Z", vehicle_numbers: ["502 015"] }),
];

test("Jahresrückblick: Zahlen, Lieblingsstrecke, neu entdeckt", () => {
  const r = yearReview(T, "2026", { uid: "me" });
  assert.equal(r.n, 3);
  assert.equal(r.km, 230);
  assert.equal(r.topRoute.name, "Zürich HB → Rapperswil");
  assert.equal(r.topRoute.n, 2);
  assert.equal(r.topPlace.name, "Zürich HB");
  assert.deepEqual(r.newPlaces.sort(), ["Genève", "Rapperswil"]);
  assert.equal(r.vehicles, 2);
  assert.equal(r.topUnit.nr, "511 069");
  assert.equal(r.topUnit.n, 2);
  assert.equal(r.longest.to_station, "Genève");
  assert.equal(r.worstDelay.delay_min, 7);
  assert.equal(r.topMonth.name, "August");
  assert.equal(r.streak, 2);
  assert.equal(r.rank, null);
});

test("Jahresrückblick: früheste und späteste Abfahrt (Zürcher Zeit)", () => {
  const r = yearReview(T, "2026", { uid: "me" });
  assert.equal(clock(r.early.m), "06:12");
  assert.equal(clock(r.late.m), "23:40");
  assert.equal(depMinute({ dep: "" }), null);
});

test("Jahresrückblick: Rang nur mit öffentlichen Fahrten der anderen, leeres Jahr gibt null", () => {
  const others = [t({ user_id: "a", traveled_on: "2026-01-05", km: 500 }), t({ user_id: "b", traveled_on: "2026-01-05", km: 900, is_private: true }), t({ user_id: "c", traveled_on: "2025-01-05", km: 900 })];
  const r = yearReview(T, "2026", { uid: "me", others: [...T, ...others] });
  assert.deepEqual(r.rank, { pos: 2, of: 2 });
  assert.equal(yearReview(T, "2024", { uid: "me" }), null);
});

test("Rückblick-Jahr: Dezember laufendes, Januar letztes, sonst keins", () => {
  assert.equal(reviewYear(new Date("2026-12-21T10:00:00Z")), "2026");
  assert.equal(reviewYear(new Date("2027-01-15T10:00:00Z")), "2026");
  assert.equal(reviewYear(new Date("2026-06-15T10:00:00Z")), "");
  assert.equal(reviewYear(new Date("2026-12-31T23:30:00Z")), "2026", "Silvester 23:30 UTC ist in Zürich schon Januar 2027, also Rückblick 2026");
});

test("Uhrzeit in der Zeitzone, auch rund um die Umstellung; Abzeichen Frühzug und Nachteule", async () => {
  const { dayMinute } = await import("../../js/lib/format.js"), { badges } = await import("../../js/lib/stats.js");
  for (const tz of ["Europe/Zurich", "Europe/London"]) for (const d of ["2026-03-29", "2026-10-25", "2026-12-28", "2026-07-01"]) for (let h = 0; h < 24; h++) {
    const x = new Date(`${d}T${String(h).padStart(2, "0")}:17:00Z`), [a, b] = x.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).split(":").map(Number);
    assert.equal(dayMinute(+x, tz), a * 60 + b, `${x.toISOString()} ${tz}`);
  }
  const got = (dep) => badges([t({ traveled_on: "2026-12-14", from_station: "A", to_station: "B", dep })]).filter((x) => x.ok).map((x) => x.name);
  assert.ok(got("2026-12-14T04:28:00Z").includes("Frühzug (vor 6 Uhr)")); assert.ok(got("2026-12-14T22:15:00Z").includes("Nachteule (nach 23 Uhr)"));
  assert.ok(!got("2026-12-14T05:28:00Z").some((x) => /Frühzug|Nachteule/.test(x)));
});

test("Rückblick-Texte: keine Lieblingsstrecke bei lauter einzelnen Strecken, über 40 075 km «-mal um die Erde»", async () => {
  const P = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : P), apply: () => P }), mem = new Map();
  globalThis.supabase ??= { createClient: () => P }; globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {}; globalThis.location ??= { hash: "", href: "https://x/" };
  globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }; globalThis.document ??= { addEventListener() {}, hidden: false };
  const { slides, reviewImage } = await import("../../js/rueckseite.js"), txt = (r) => JSON.stringify(slides(r, "Kim", true));
  const one = yearReview([t({ traveled_on: "2026-01-02", from_station: "Zürich HB", to_station: "Bern" }), t({ traveled_on: "2026-01-03", from_station: "Zürich HB", to_station: "Chur", km: 42323 })], "2026", { uid: "me" });
  assert.ok(!txt(one).includes("Lieblingsstrecke") && txt(one).includes("2-mal Start oder Ziel"), txt(one)); assert.equal(reviewImage(one, "Kim").rows[0][0], "Stammbahnhof");
  assert.ok(txt(one).includes("1.1-mal") && !txt(one).includes("einmal um die Erde"));
});
