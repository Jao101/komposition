import test from "node:test";
import assert from "node:assert/strict";
import { fotoPush, fotoMsg } from "../../supabase/functions/live-push/fotos.js";

// kleine Datenbank: nur was fotoPush braucht
const fake = (T) => ({ from: (t) => {
  let rows = T[t]; const q = { select: () => q, order: () => q, limit: () => q, eq: (k, v) => ((rows = rows.filter((r) => r[k] === v)), q), in: (k, v) => ((rows = rows.filter((r) => v.includes(r[k]))), q),
    insert: async (r) => (T[t].some((x) => x.key === r.key) ? { error: { message: "duplicate" } } : (T[t].push(r), { error: null })), then: (ok) => ok({ data: rows, error: null }) }; return q; } });

test("Neues Foto: eine Mitteilung an die Geräte der Prüfenden, danach keine mehr", async () => {
  const T = { vehicle_photos: [{ id: 1, card: "vbz-citaro-standardbus", rider: "Mia", status: "neu" }, { id: 2, card: "x-y-z", rider: "Mia", status: "ja" }], push_sent: [], photo_reviewers: [{ user_id: "p" }], push_subscriptions: [{ id: 5, user_id: "p" }, { id: 6, user_id: "p" }, { id: 7, user_id: "andere" }] }, out = [];
  const push = async (s, m) => out.push([s.id, m]);
  assert.equal(await fotoPush(fake(T), push), 1); assert.deepEqual(out.map((x) => x[0]), [5, 6]);
  assert.equal(out[0][1].body, "Mia hat ein Foto hochgeladen: VBZ Citaro."); assert.equal(out[0][1].url, "./#/album/vbz-citaro-standardbus");
  assert.equal(await fotoPush(fake(T), push), 0); assert.equal(out.length, 2);
});
test("Neues Foto: ohne angemeldetes Gerät bleibt es offen", async () => {
  const T = { vehicle_photos: [{ id: 1, card: "a", rider: "", status: "neu" }], push_sent: [], photo_reviewers: [{ user_id: "p" }], push_subscriptions: [] };
  assert.equal(await fotoPush(fake(T), async () => {}), 0); assert.equal(T.push_sent.length, 0); assert.match(fotoMsg({ id: 1, card: "a" }).body, /^Jemand /);
});
