// Automatisch eingecheckte Fahrten (gespeicherte Reisen) auch zu Träwelling schicken, ohne dass die App offen ist.
// Erst 2 Min. nach der geplanten Abfahrt: So bleibt Zeit für «Rückgängig». Ein einziger Versuch pro Fahrt, höchstens bis 5 Min. nach der Abfahrt.
// Klappt er nicht, holt es die App beim nächsten Öffnen nach (js/trwlsend.js, ab 8 Min. nach der Abfahrt). Beide schauen vor dem Senden, ob die Fahrt schon dort ist.
// Nur wer bei Träwelling verbunden ist und «Neue Check-ins auch bei Träwelling» eingeschaltet hat. Zugänge werden nie protokolliert.
import { pusher, call, token, SCOPES } from "../../../js/lib/trwlpush.js";
import { fetchStatuses, planPush, statusDep } from "../../../js/lib/trwl.js";

const MIN = 6e4, UA = { "User-Agent": "komposition (github.com/Jao101/komposition)" }, COLS = "access,refresh,exp,username,mirror";
export const FROM = 2 * MIN, TO = 5 * MIN;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Gültiger Zugang oder null. Erneuern darf immer nur einer (lock_at, auch die App hält sich daran), denn jeder Zugang lässt sich nur einmal erneuern. */
export async function accessOf(db, uid, { now = Date.now, renew = token, pause = wait } = {}) {
  const read = async () => (await db.from("trwl_link").select(COLS).eq("user_id", uid).maybeSingle()).data, good = (l) => l.access && +l.exp > now() + 2 * MIN;
  let l = await read(); if (!l?.mirror) return null;
  if (good(l)) return l;
  if (!l.refresh) return null;
  const t = now(), { data: mine } = await db.from("trwl_link").update({ lock_at: new Date(t).toISOString() }).eq("user_id", uid).or(`lock_at.is.null,lock_at.lt."${new Date(t - MIN).toISOString()}"`).select(COLS);
  if (!mine?.length) { // die App erneuert gerade
    for (let i = 0; i < 6; i++) { await pause(2000); l = await read(); if (!l) return null; if (good(l)) return l; }
    return null;
  }
  l = mine[0]; if (good(l)) return l; // eben erneuert
  let n; try { n = await renew({ grant_type: "refresh_token", refresh_token: l.refresh, scope: SCOPES }); }
  catch { await db.from("trwl_link").update({ lock_at: null }).eq("user_id", uid); l = await read(); return l && good(l) ? l : null; } // nie trennen: das entscheidet die App
  const neu = { access: n.access, refresh: n.refresh || l.refresh, exp: Math.round(n.exp), lock_at: null, updated_at: new Date(now()).toISOString() };
  for (let i = 0; i < 4; i++) { // muss gespeichert sein, der alte Zugang gilt nicht mehr
    const { error } = await db.from("trwl_link").update(neu).eq("user_id", uid); if (!error) break;
    if (i === 3) console.log("TRWLPUSH_FAIL", "Zugang nicht gespeichert"); else await pause(500);
  }
  return { ...l, ...neu };
}

/** Eine Fahrt senden. → "zug" | "eigen" | "verknuepft" | Grund */
export async function sendOne(db, t, { access = accessOf, f = fetch, now = Date.now } = {}) {
  const l = await access(db, t.user_id); if (!l) return "kein Zugang";
  const signal = AbortSignal.timeout(80e3), api = (path, o = {}) => call(l.access, path, { ...o, fetch: f, headers: UA, signal });
  const list = (url, o) => f(url, { ...o, signal, headers: { ...o?.headers, ...UA, Authorization: "Bearer " + l.access } });
  const from = Date.parse(t.dep) - 36e5, L = (await fetchStatuses(l.username, { fetch: list, polylines: false, maxPages: 3, until: (P) => (statusDep(P.at(-1)) || 0) < from })).map(([s]) => s);
  const { data: near } = await db.from("trips").select("id,details").eq("user_id", t.user_id).gte("dep", new Date(from - 24 * 36e5).toISOString());
  const { links, send } = planPush([t], L, now(), (near || []).map((x) => x.details?.trwl));
  let r = links[0] ? { ok: true, id: links[0].id, how: "verknuepft" } : null;
  if (!r) { if (!send.length) return "schon dort"; r = await pusher(api).pushTrip(t, new Map(), 1); }
  if (!r.ok || !r.id) return r.why || "keine Nummer";
  // Nur die Nummer ergänzen. Gibt es die Fahrt inzwischen nicht mehr («Rückgängig»), auch dort löschen.
  const { data: cur, error } = await db.from("trips").select("details").eq("id", t.id).maybeSingle();
  const { data: ok, error: e2 } = cur ? await db.from("trips").update({ details: { ...cur.details, trwl: r.id, ...(r.note ? { trwlwhy: r.note } : {}) } }).eq("id", t.id).select("id") : { data: [], error };
  if (!e2 && !ok?.length) { if (r.how !== "verknuepft") await api(`/status/${r.id}`, { method: "DELETE" }).catch(() => {}); return "zurueckgenommen"; }
  return e2 ? "nicht verknuepft" : r.how;
}

/** Fällige Fahrten suchen und senden (jede Minute aufgerufen). */
export async function trwlPush(db, { now = Date.now(), one = sendOne } = {}) {
  const { data } = await db.from("trips").select("id,user_id,from_station,to_station,stops,dep,arr,category,train,operator,note,is_private,details,created_at")
    .eq("details->>auto", "1").is("details->trwl", null).gte("dep", new Date(now - TO).toISOString()).lte("dep", new Date(now - FROM).toISOString()).limit(20);
  const out = [];
  await Promise.all((data || []).map(async (t) => {
    if ((await db.from("push_sent").insert({ key: `trwl:${t.id}` })).error) return; // schon versucht
    let r; try { r = await one(db, t); } catch (e) { r = "Fehler: " + String(e?.message || e).slice(0, 80); }
    out.push(r); console.log("TRWLPUSH", JSON.stringify({ fahrt: t.id, ergebnis: r }));
  }));
  return out;
}
