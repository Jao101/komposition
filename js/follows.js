// Folgen. Braucht die Migration supabase/migrations/20261217180000_follows.sql.
// Fehlt die Tabelle, ist S.followsOk false und die Oberfläche blendet alles dazu aus.
import { sb } from "./api.js";
import { S, emit } from "./store.js";
import { toast } from "./ui.js";

export async function loadFollows() {
  const r = await sb.from("follows").select("*");
  S.followsOk = !r.error && Array.isArray(r.data);
  S.follows = S.followsOk ? r.data : [];
}
export const following = (uid) => S.follows.some((f) => f.follower_id === S.me.id && f.followee_id === uid);
export const followingIds = () => new Set(S.follows.filter((f) => f.follower_id === S.me.id).map((f) => f.followee_id));
export const followerCount = () => S.follows.filter((f) => f.followee_id === S.me.id).length;
export const followingCount = () => S.follows.filter((f) => f.follower_id === S.me.id).length;

export async function toggleFollow(uid) {
  const had = following(uid);
  S.follows = had ? S.follows.filter((f) => !(f.follower_id === S.me.id && f.followee_id === uid)) : [...S.follows, { follower_id: S.me.id, followee_id: uid }];
  emit();
  const r = had ? await sb.from("follows").delete().match({ follower_id: S.me.id, followee_id: uid }) : await sb.from("follows").insert({ followee_id: uid });
  if (r.error) { toast(r.error.message); await loadFollows(); emit(); }
}
