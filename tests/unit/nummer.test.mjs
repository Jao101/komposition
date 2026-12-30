import test from "node:test";
import assert from "node:assert/strict";
import { suchNr, mateNrs } from "../../js/lib/nummer.js";

const J = "ch:1:sjyid:100001:829-001";
const T = (o) => ({ id: 1, user_id: "a", rider: "A", category: "IC", train: "8", traveled_on: "2026-12-30", from_station: "Brig", to_station: "Winterthur", dep: "2026-12-30T15:45:00Z", arr: "2026-12-30T18:30:00Z",
  stops: ["Brig", "Visp", "Zürich HB", "Winterthur"].map((n) => ({ n })), vehicle_numbers: [], details: { ojp: { j: J, d: "2026-12-30" } }, ...o });

test("Zugnummer für den Fahrzeugdienst", () => {
  assert.deepEqual(suchNr(T()), { no: "829", date: "2026-12-30" });
  assert.deepEqual(suchNr(T({ details: { ojp: { j: "ch:1:sjyid:100053:04621", d: "2026-12-28" } } })), { no: "4621", date: "2026-12-28" });
  for (const j of ["ch:1:sjyid:100007:plan:3118", "ojp:91043:_x0020_:R:j27:33", ""]) assert.equal(suchNr(T({ details: { ojp: { j, d: "2026-12-29" } } })), null, j);
  assert.equal(suchNr(T({ details: { ojp: { j: J, d: "2026-12-30" }, ojp2: { j: "x" } } })), null, "Zugteilung");
  assert.equal(suchNr(T({ details: null })), null);
});

test("Nummer von Mitfahrenden: ganze Strecke sicher, Teilstück nur als Vorschlag", () => {
  const kurz = T({ id: 2, user_id: "b", rider: "B", to_station: "Zürich HB", arr: "2026-12-30T18:00:00Z", stops: ["Brig", "Visp", "Zürich HB"].map((n) => ({ n })), vehicle_numbers: ["460 009", "460 055"] });
  assert.deepEqual(mateNrs(T(), [T(), kurz]), { nrs: ["460 009", "460 055"], who: "B", sure: false });
  const ganz = T({ id: 3, user_id: "c", rider: "C", vehicle_numbers: ["460 009"] });
  assert.equal(mateNrs(T(), [ganz]).sure, true);
  assert.equal(mateNrs(T(), [ganz, T({ id: 4, user_id: "d", vehicle_numbers: ["460 010"] })]).sure, false, "zwei verschiedene Angaben");
  assert.equal(mateNrs(T(), [{ ...ganz, is_private: true }]), null, "private Fahrten nie");
  assert.equal(mateNrs(T(), [{ ...ganz, details: { ...ganz.details, ojp2: { j: "x" } } }]), null, "geteilter Zug");
  assert.equal(mateNrs(T(), [{ ...ganz, traveled_on: "2026-12-29" }]), null);
});

test("Bus: nur bei der gleichen Fahrt, nicht bei der gleichen Linie", () => {
  const b = (o) => T({ category: "B", train: "850", details: { ojp: { j: "bus:1", d: "2026-12-30" } }, ...o }), o = b({ id: 2, user_id: "b", vehicle_numbers: ["VZO Citaro G 114"] });
  assert.equal(mateNrs(b(), [o]).sure, true);
  assert.equal(mateNrs(b(), [{ ...o, details: { ojp: { j: "bus:2", d: "2026-12-30" } } }]), null);
  assert.equal(mateNrs(b({ details: {} }), [{ ...o, details: {} }]), null);
});
