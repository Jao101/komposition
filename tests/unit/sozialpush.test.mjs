import test from "node:test";
import assert from "node:assert/strict";
import { sozialPush, sozialMsg, sozialZeit } from "../../supabase/functions/live-push/sozial.js";

const fake = (T) => ({ from: (t) => {
  let rows = T[t]; const q = { select: () => q, order: () => q, limit: () => q, gte: (k, v) => ((rows = rows.filter((r) => r[k] && r[k] >= v)), q), in: (k, v) => ((rows = rows.filter((r) => v.includes(r[k]))), q),
    insert: async (r) => (T[t].some((x) => x.key === r.key) ? { error: { message: "duplicate" } } : (T[t].push(r), { error: null })), then: (ok) => ok({ data: rows, error: null }) }; return q; } });
const NOW = Date.parse("2027-01-10T18:03:00Z"), at = "2027-01-10T12:30:00.000Z"; // 19:03 in der Schweiz
const welt = () => ({
  members: [{ user_id: "m", display_name: "Mia" }, { user_id: "n", display_name: "Noa" }],
  trips: [{ id: 1, user_id: "a", from_station: "Bern", to_station: "Thun" }, { id: 2, user_id: "a", from_station: "Chur", to_station: "Arosa" }, { id: 3, user_id: "b", from_station: "Basel", to_station: "Olten" }, { id: 4, user_id: "c", from_station: "Zug", to_station: "Baar" }],
  likes: [{ trip_id: 1, user_id: "m", created_at: at }, { trip_id: 1, user_id: "n", created_at: at }, { trip_id: 2, user_id: "m", created_at: null }, { trip_id: 3, user_id: "m", created_at: at }, { trip_id: 4, user_id: "m", created_at: at }, { trip_id: 2, user_id: "n", created_at: at }],
  comments: [{ id: 9, trip_id: 2, user_id: "m", body: "Schöne Strecke!", created_at: at }, { id: 10, trip_id: 1, user_id: "a", body: "eigener", created_at: at }],
  push_sent: [{ key: "like:2:n" }], // schon sofort gemeldet (ältere App)
  push_subscriptions: [{ id: 1, user_id: "a", prefs: {} }, { id: 2, user_id: "a", prefs: null }, { id: 3, user_id: "b", prefs: { social: false } }],
});

test("Likes und Kommentare: eine Mitteilung pro Person, danach keine mehr", async () => {
  const T = welt(), out = [], push = async (s, m) => out.push([s.id, m]);
  assert.equal(await sozialPush(fake(T), push, NOW), 3); assert.deepEqual(out.map((x) => x[0]), [1, 2]);
  assert.equal(out[0][1].title, "2 Likes und 1 Kommentar"); assert.equal(out[0][1].body, "Mia: «Schöne Strecke!»\nMia und Noa gefällt Bern → Thun"); assert.equal(out[0][1].url, "./#/ich");
  assert.equal(await sozialPush(fake(T), push, NOW + 6e4), 0); assert.equal(out.length, 2);
  assert.ok(!T.push_sent.some((x) => x.key === "like:4:m"), "ohne Gerät bleibt es offen");
});
test("Likes und Kommentare: nur um 8, 13 und 19 Uhr, auch im Sommer", async () => {
  const T = welt(); assert.equal(await sozialPush(fake(T), async () => assert.fail(), NOW + 36e5), 0);
  assert.ok(sozialZeit(Date.parse("2027-01-10T07:00:00Z")) && sozialZeit(Date.parse("2027-07-10T06:09:59Z")) && !sozialZeit(Date.parse("2027-07-10T06:10:00Z")) && !sozialZeit(Date.parse("2027-07-10T23:00:00Z")));
});
test("Ein einzelnes Ereignis liest sich wie bisher", () => {
  const t = { id: 1, from_station: "Bern", to_station: "Thun" };
  assert.deepEqual(sozialMsg([{ name: "Mia", t }]), { url: "./#/fahrt/1", tag: "sozial", av: "Mia", title: "Mia gefällt deine Fahrt", body: "Bern → Thun" });
  const k = sozialMsg([{ name: "Mia", t, body: "Hoi" }]); assert.equal(k.title, "Mia hat kommentiert"); assert.deepEqual(k.acts, [["Antworten", "./#/fahrt/1"]]);
  assert.equal(sozialMsg([1, 2, 3].map((i) => ({ name: "P" + i, t }))).body, "3 Personen gefällt Bern → Thun");
});
