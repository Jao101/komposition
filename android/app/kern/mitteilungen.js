// Mitteilungen von anderen (Check-ins, Likes, Kommentare, Störungen) und zu gespeicherten Reisen: Die App meldet sich wie ein Browser in push_subscriptions an, der Server braucht nichts Neues.
// Die eigene Fahrt gehört nicht dazu, die zeigt die App selbst (LiveService). Android-Teil: Push.kt
import { sb } from "../../../js/api.js";
import { S, emit } from "../../../js/store.js";
import { toast, ask } from "../../../js/ui.js";
import { askAbos } from "../../../js/konto.js";
import { serverKey } from "../../../js/push.js";
import { PUSH_GROUPS, groupOn, setGroup } from "../../../js/lib/pushprefs.js";
const KEY = "komp-app-push", NONE = { checkin: false, social: false, sx: false, live: false, ticker: false, plan: false }, ALL = { ...NONE, checkin: true, social: true, sx: true, plan: true };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, write = (x) => { localStorage.setItem(KEY, JSON.stringify(x)); emit(); };
const table = () => sb.from("push_subscriptions"), any = (p) => p.checkin || p.social || p.sx || p.plan !== false;
let asked = false, error = "", running = null;

export const notePage = () => { const st = read(); return { error, other: !!st.other, groups: PUSH_GROUPS.slice(1).map(([id, , t, sub]) => ({ id, t, sub, on: !!st.on && groupOn(st.prefs, id) })) }; };

/** Bei Google anmelden lassen; die Adresse kommt mit pushSave zurück */
async function register() { const k = await serverKey(); if (!k) return false; asked = true; error = ""; __host.emit("push", "ein:" + k); return true; }

/** Abmelden oder alles aus: Gerät beim Server und bei Google löschen */
export async function pushOff() {
  const { endpoint } = read(); localStorage.removeItem(KEY); asked = false; __host.emit("push", "aus");
  if (endpoint) await Promise.race([table().delete().eq("endpoint", endpoint).then(() => {}, () => {}), new Promise((r) => setTimeout(r, 4000))]);
}

/** Andere Geräte des Kontos, auf denen es doppelt käme: alles ausser iPhone und Firefox (Chrome und die App melden sich beide bei Google an). null = kein Netz */
async function others() {
  const { data, error: e } = await table().select("endpoint"); if (e) return null;
  return data.map((x) => x.endpoint).filter((x) => x !== read().endpoint && !/^https:\/\/[^/]*(apple\.com|mozilla\.com)\//.test(x));
}

// ---- Von selbst fragen: einmal beim Öffnen (Android), nach «Nicht zulassen» einmal nach einem Check-in, dann nie mehr ----
const ZWEI = "komp-app-frage"; let perm = null, first = false; // { ok: Mitteilungen erlaubt, asked: Android hat schon gefragt }, von MainActivity
/** Nach einem Check-in. Gibt true zurück, wenn gefragt wurde. */
export async function askAgain() {
  if (!perm || perm.ok || !perm.asked || localStorage.getItem(ZWEI)) return false;
  localStorage.setItem(ZWEI, "1");
  if ((await ask("Fahrt auf dem Sperrbildschirm?", "Mit Mitteilungen siehst du Verspätung, Gleisänderung und nächsten Halt, ohne die App zu öffnen.", [["1", "Erlauben"], ["", "Nein danke"]])) === "1") __host.emit("erlaubnis", "nochmals");
  return true;
}
/** Bisher nur im Browser an: einmal anbieten, in die App zu wechseln */
async function offerMove() {
  await noteActions.pushCheck(); const st = read(); if (st.on !== false || !st.other || st.moved) return;
  const L = await others(); if (!L) return; write({ ...read(), moved: true }); if (!L.length) return void write({ on: true, prefs: ALL }), register().catch(() => {});
  const k = await ask("Mitteilungen neu in der App empfangen?", "Bisher kommen sie über den Browser. Beim Wechseln schaltet die App sie in Chrome und ähnlichen Browsern aus, auch am Computer. So kommt nichts doppelt.", [["1", "Wechseln"], ["", "So lassen"]]);
  if (k !== "1") return;
  write({ on: true, prefs: ALL, moved: true, drop: L }); // die alten erst löschen, wenn die App angemeldet ist (pushSave)
  if (!(await register().catch(() => false))) { write({ on: false, prefs: NONE, other: true }); toast("Nicht gewechselt, kein Netz?"); }
}

async function check() {
  if (asked) return {};
  for (let i = 0; i < 60 && !S.name; i++) await new Promise((r) => setTimeout(r, 250)); // Beim Start ist das Mitglied vielleicht noch nicht geladen
  if (!S.name) return {};
  const st = read();
  if (st.on === undefined) { const L = await others(); if (!L) return {}; write(L.length ? { on: false, other: true, prefs: NONE } : { on: true, prefs: ALL }); }
  if (read().on && !asked) await register().catch(() => {});
  return {};
}

export const noteActions = {
  /** Von der App bei jedem Öffnen und nach jeder Antwort auf die Android-Frage */
  async notePerm({ ok, asked: a }) { perm = { ok: !!ok, asked: !!a }; const f = first; first = false; if (perm.ok) await (f ? offerMove() : noteActions.pushCheck()); return {}; },
  /** Feed offen, nichts anderes davor, Einführung vorbei: höchstens eine Frage */
  async noteStart() { if (!S.name || (await askAbos()) || !perm) return {}; if (perm.ok) await offerMove(); else if (!perm.asked) { perm.asked = first = true; __host.emit("erlaubnis", "erste"); } return {}; },
  /** Beim Öffnen der App, einmal pro Start. Von selbst an, ausser das Konto hat schon ein anderes Gerät (sonst käme auf dem gleichen Handy alles doppelt). */
  pushCheck: () => running ||= check().finally(() => { running = null; }),
  async pushSave({ endpoint, p256dh, auth }) {
    const st = read(); if (!S.name || !st.on) return {};
    if (st.endpoint && st.endpoint !== endpoint) await table().delete().eq("endpoint", st.endpoint);
    const { error: e } = await table().upsert({ endpoint, p256dh, auth, prefs: st.prefs }, { onConflict: "endpoint" });
    if (e) { asked = false; console.error("push", e.message); return {}; }
    const { drop, ...rest } = read(); let left = false;
    for (const x of drop || []) if (x !== endpoint) { const { error: d } = await table().delete().eq("endpoint", x); left ||= !!d; }
    write({ ...rest, endpoint, ...(left ? { drop } : {}) }); if (drop && !left) toast("Mitteilungen kommen jetzt in der App"); return {};
  },
  /** Schalter in den Einstellungen */
  async pushSet({ id, on }) {
    const st = read(), prefs = setGroup(st.on ? st.prefs : NONE, id, on);
    try {
      if (!any(prefs)) { await pushOff(); write({ on: false, prefs: NONE, other: st.other, moved: true }); }
      else if (!st.on || !st.endpoint) { write({ ...st, on: true, prefs }); if (!(await register())) throw 0; }
      else { const { data, error: e } = await table().update({ prefs }).eq("endpoint", st.endpoint).select("prefs"); if (e) throw e; write({ ...st, prefs }); if (!data?.length) await register(); }
      toast("Gespeichert");
    } catch { write(st); toast("Nicht gespeichert, kein Netz?"); }
    return {};
  },
  async pushFail({ google }) { error = google ? "Auf diesem Handy gehen diese Mitteilungen nicht, weil die Google-Dienste fehlen." : "Die Anmeldung bei Google hat nicht geklappt. Die App versucht es beim nächsten Öffnen nochmals."; if (!google) asked = false; emit(); return {}; },
};
