// Automatische Check-ins vom Server zu Träwelling (supabase/functions/live-push/trwl.js), mit erfundener Datenbank und erfundenem Träwelling
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessOf, sendOne, trwlPush } from "../../supabase/functions/live-push/trwl.js";
const eq = assert.deepEqual, MIN = 6e4, NOW = Date.now(), iso = (m) => new Date(NOW + m * MIN).toISOString();

// Kleine Nachbildung der Abfragen, die trwl.js braucht
function datenbank(T) {
  const wert = (r, k) => { const m = /^(\w+)->>?(\w+)$/.exec(k); const v = m ? r[m[1]]?.[m[2]] : r[k]; return k.includes("->>") && v != null ? String(v) : v; };
  return { T, from(name) {
    const F = []; let upd = null;
    const rows = () => (T[name] ||= []).filter((r) => F.every((f) => f(r)));
    const run = () => { const R = rows(); if (upd) R.forEach((r) => Object.assign(r, structuredClone(upd))); return structuredClone(R); };
    const q = { select: () => q, limit: () => q, update: (u) => ((upd = u), q), eq: (k, v) => (F.push((r) => wert(r, k) === v), q), is: (k) => (F.push((r) => wert(r, k) == null), q),
      gte: (k, v) => (F.push((r) => Date.parse(r[k]) >= Date.parse(v)), q), lte: (k, v) => (F.push((r) => Date.parse(r[k]) <= Date.parse(v)), q),
      or: (s) => { const t = /lt\."([^"]+)"/.exec(s)[1]; F.push((r) => !r.lock_at || r.lock_at < t); return q; },
      maybeSingle: async () => ({ data: run()[0] || null, error: null }), then: (ok, no) => Promise.resolve({ data: run(), error: null }).then(ok, no),
      insert: async (r) => { if ((T[name] ||= []).some((x) => x.key === r.key)) return { error: { code: "23505" } }; T[name].push(r); return { error: null }; } };
    return q;
  } };
}
const link = (o) => ({ user_id: "u", access: "alt", refresh: "r1", exp: NOW + 30 * MIN, username: "test", mirror: true, lock_at: null, ...o });
const trip = (o) => ({ id: 7, user_id: "u", from_station: "Bubikon", to_station: "Uster", dep: iso(-2.5), arr: iso(10), category: "S", train: "5", operator: "SBB", note: "", details: { auto: 1, wpos: 2 },
  stops: [{ n: "Bubikon", c: [47.27, 8.82], t: iso(-2.5) }, { n: "Uster", c: [47.35, 8.72], t: iso(10) }], ...o });
/** Erfundenes Träwelling: status = schon vorhandene Check-ins */
function traewelling({ status = [], vorher = () => {} } = {}) {
  const log = [], H = [{ id: 1, name: "Bubikon", latitude: 47.27, longitude: 8.82 }, { id: 2, name: "Uster", latitude: 47.35, longitude: 8.72 }];
  const f = async (url, o = {}) => {
    const u = new URL(url), p = u.pathname.replace("/api/v1", ""), m = o.method || "GET"; log.push(`${m} ${p}`); assert.equal(o.headers.Authorization, "Bearer alt"); assert.match(o.headers["User-Agent"], /^komposition/);
    const j = (data) => new Response(JSON.stringify({ data }), { status: 200 });
    if (p === "/user/test/statuses") return j(status);
    if (p === "/trains/station/nearby") return j(H.find((h) => String(h.latitude) === u.searchParams.get("latitude")));
    if (p === "/station/1/departures") return j([{ tripId: "T1", when: iso(-2.5), plannedWhen: iso(-2.5), line: { name: "S5", id: "s5", product: "suburban" } }]);
    if (p === "/trains/trip") return j({ stopovers: [{ id: 11, station: H[0], departurePlanned: iso(-2.5) }, { id: 12, station: H[1], arrivalPlanned: iso(10) }] });
    if (p === "/trains/checkin") { vorher(); return j({ status: { id: 999 } }); }
    if (m === "DELETE") return j(null);
    return new Response("{}", { status: 404 });
  };
  return { f, log };
}

test("Träwelling vom Server: echter Zug, nur die Nummer kommt dazu", async () => {
  const db = datenbank({ trwl_link: [link()], trips: [trip()] }), w = traewelling();
  assert.equal(await sendOne(db, trip(), { f: w.f }), "zug");
  eq(db.T.trips[0].details, { auto: 1, wpos: 2, trwl: 999 }); assert.equal(w.log.filter((x) => x === "POST /trains/checkin").length, 1);
});
test("Träwelling vom Server: schon dort eingecheckt = nur verknüpfen", async () => {
  const st = { id: 555, checkin: { origin: { departurePlanned: iso(-2.5), station: { name: "Bubikon" } }, destination: { arrivalPlanned: iso(10), station: { name: "Uster" } } } };
  const db = datenbank({ trwl_link: [link()], trips: [trip()] }), w = traewelling({ status: [st] });
  assert.equal(await sendOne(db, trip(), { f: w.f }), "verknuepft"); assert.equal(db.T.trips[0].details.trwl, 555); assert.ok(!w.log.some((x) => x.startsWith("POST")));
});
test("Träwelling vom Server: während dem Senden «Rückgängig» = dort auch löschen", async () => {
  const db = datenbank({ trwl_link: [link()], trips: [trip()] }), w = traewelling({ vorher: () => { db.T.trips = []; } });
  assert.equal(await sendOne(db, trip(), { f: w.f }), "zurueckgenommen"); assert.equal(w.log.at(-1), "DELETE /status/999");
});
test("Träwelling vom Server: nicht verbunden oder ausgeschaltet = nichts senden", async () => {
  for (const L of [[], [link({ mirror: false })], [link({ exp: 0, refresh: null })]]) { const w = traewelling(); assert.equal(await sendOne(datenbank({ trwl_link: L, trips: [trip()] }), trip(), { f: w.f }), "kein Zugang"); eq(w.log, []); }
});
test("Träwelling-Zugang: nur einer erneuert, gespeichert wird sofort, ein Fehler trennt nie", async () => {
  const o = (renew) => ({ now: () => NOW, renew, pause: async () => {} }), neu = async () => ({ access: "neu", refresh: "r2", exp: NOW + 60 * MIN });
  let db = datenbank({ trwl_link: [link({ exp: NOW - MIN })] }), n = 0;
  assert.equal((await accessOf(db, "u", o(async (b) => { n++; assert.equal(b.refresh_token, "r1"); return neu(); }))).access, "neu"); eq([n, db.T.trwl_link[0].access, db.T.trwl_link[0].refresh], [1, "neu", "r2"]);
  // Die App ist dran: warten, bis ihr neuer Zugang im Konto steht
  db = datenbank({ trwl_link: [link({ exp: NOW - MIN, lock_at: iso(-0.1) })] }); let k = 0;
  assert.equal((await accessOf(db, "u", { ...o(async () => assert.fail("doppelt erneuert")), pause: async () => { if (++k === 2) Object.assign(db.T.trwl_link[0], { access: "app", exp: NOW + 60 * MIN }); } })).access, "app");
  // alte Sperre (App abgestürzt) hält niemanden auf
  db = datenbank({ trwl_link: [link({ exp: NOW - MIN, lock_at: iso(-3) })] }); assert.equal((await accessOf(db, "u", o(neu))).access, "neu");
  db = datenbank({ trwl_link: [link({ exp: NOW - MIN })] }); assert.equal(await accessOf(db, "u", o(async () => { throw new Error("token 400"); })), null); eq([db.T.trwl_link.length, db.T.trwl_link[0].refresh, db.T.trwl_link[0].lock_at], [1, "r1", null]);
});
test("Träwelling vom Server: 2 bis 5 Min. nach der Abfahrt, nur automatische, nur ein Versuch", async () => {
  const T = [trip({ id: 1, dep: iso(-1) }), trip({ id: 2, dep: iso(-3) }), trip({ id: 3, dep: iso(-6) }), trip({ id: 4, dep: iso(-3), details: {} }), trip({ id: 5, dep: iso(-3), details: { auto: 1, trwl: 8 } }), trip({ id: 6, dep: iso(-4) })];
  const db = datenbank({ trips: T }), da = [], one = async (_, t) => { da.push(t.id); if (t.id === 6) throw new Error("http 503"); return "zug"; };
  eq((await trwlPush(db, { now: NOW, one })).sort(), ["Fehler: http 503", "zug"]); eq(da.sort(), [2, 6]); eq(await trwlPush(db, { now: NOW, one }), []); eq(da.length, 2);
});
