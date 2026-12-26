// Folgen. Braucht die Migration supabase/migrations/20261217180000_follows.sql.
// Fehlt die Tabelle, ist S.followsOk false und die Oberfläche blendet alles dazu aus.
import { sb } from "./api.js";
import { S, emit } from "./store.js";
import { toast } from "./ui.js";

const KEY = "komp-follows"; // letzter Stand auf dem Gerät (Start ohne Netz)
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: S.me?.id, rows: S.follows })); } catch { /* voll oder privat */ } };
/** Gespeicherten Stand zeigen, bevor das Netz antwortet */
export function restore() {
  if (!S.followsOk) try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); if (c?.rows && c.uid === S.me?.id) { S.follows = c.rows; S.followsOk = true; } } catch { /* kaputt */ }
}
/** Ohne Netz bleibt der letzte Stand. Nur wenn die Tabelle fehlt, wird alles dazu ausgeblendet. */
export async function loadFollows() {
  const me = S.me?.id;
  const r = await sb.from("follows").select("*");
  if (S.me?.id !== me) return;
  if (r.error) { if (/^(42P01|PGRST205)$/.test(r.error.code || "") || /schema cache|does not exist/i.test(r.error.message || "")) { S.followsOk = false; S.follows = []; } return; }
  S.followsOk = Array.isArray(r.data); S.follows = r.data || []; keep();
}
export const following = (uid) => S.follows.some((f) => f.follower_id === S.me.id && f.followee_id === uid);
export const followingIds = () => new Set(S.follows.filter((f) => f.follower_id === S.me.id).map((f) => f.followee_id));
export const followerCount = () => S.follows.filter((f) => f.followee_id === S.me.id).length;
export const followingCount = () => S.follows.filter((f) => f.follower_id === S.me.id).length;

export async function toggleFollow(uid) {
  const had = following(uid), was = S.follows;
  S.follows = had ? S.follows.filter((f) => !(f.follower_id === S.me.id && f.followee_id === uid)) : [...S.follows, { follower_id: S.me.id, followee_id: uid }];
  emit();
  const r = had ? await sb.from("follows").delete().match({ follower_id: S.me.id, followee_id: uid }) : await sb.from("follows").insert({ followee_id: uid });
  if (r.error) { S.follows = was; toast(r.error.message); emit(); } else keep();
}
