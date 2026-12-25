// Mitteilungen von anderen (Check-ins, Likes, Kommentare, Störungen): Die App meldet sich wie ein Browser in push_subscriptions an, der Server braucht nichts Neues.
// Die eigene Fahrt gehört nicht dazu, die zeigt die App selbst (LiveService). Android-Teil: Push.kt
import { sb } from "../../../js/api.js";
import { S, emit } from "../../../js/store.js";
import { toast } from "../../../js/ui.js";
import { serverKey } from "../../../js/push.js";
import { PUSH_GROUPS, groupOn, setGroup } from "../../../js/lib/pushprefs.js";
const KEY = "komp-app-push", NONE = { checkin: false, social: false, sx: false, live: false, ticker: false }, ALL = { ...NONE, checkin: true, social: true, sx: true };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, write = (x) => { localStorage.setItem(KEY, JSON.stringify(x)); emit(); };
const table = () => sb.from("push_subscriptions"), any = (p) => p.checkin || p.social || p.sx;
let asked = false, error = "", running = null;

export const notePage = () => { const st = read(); return { error, other: !!st.other, groups: PUSH_GROUPS.slice(1).map(([id, , t, sub]) => ({ id, t, sub, on: !!st.on && groupOn(st.prefs, id) })) }; };

/** Bei Google anmelden lassen; die Adresse kommt mit pushSave zurück */
async function register() { const k = await serverKey(); if (!k) return false; asked = true; error = ""; __host.emit("push", "ein:" + k); return true; }

/** Abmelden oder alles aus: Gerät beim Server und bei Google löschen */
export async function pushOff() {
  const { endpoint } = read(); localStorage.removeItem(KEY); asked = false; __host.emit("push", "aus");
  if (endpoint) await Promise.race([table().delete().eq("endpoint", endpoint).then(() => {}, () => {}), new Promise((r) => setTimeout(r, 4000))]);
}

async function check() {
  if (asked) return {};
  for (let i = 0; i < 60 && !S.name; i++) await new Promise((r) => setTimeout(r, 250)); // Beim Start ist das Mitglied vielleicht noch nicht geladen
  if (!S.name) return {};
  const st = read();
  if (st.on === undefined) { const { data, error: e } = await table().select("endpoint"); if (e) return {}; write(data.length ? { on: false, other: true, prefs: NONE } : { on: true, prefs: ALL }); }
  if (read().on && !asked) await register().catch(() => {});
  return {};
}

export const noteActions = {
  /** Beim Öffnen der App, einmal pro Start. Von selbst an, ausser das Konto hat schon ein anderes Gerät (sonst käme auf dem gleichen Handy alles doppelt). */
  pushCheck: () => running ||= check().finally(() => { running = null; }),
  async pushSave({ endpoint, p256dh, auth }) {
    const st = read(); if (!S.name || !st.on) return {};
    if (st.endpoint && st.endpoint !== endpoint) await table().delete().eq("endpoint", st.endpoint);
    const { error: e } = await table().upsert({ endpoint, p256dh, auth, prefs: st.prefs }, { onConflict: "endpoint" });
    if (e) { asked = false; console.error("push", e.message); return {}; }
    write({ ...read(), endpoint }); return {};
  },
  /** Schalter in den Einstellungen */
  async pushSet({ id, on }) {
    const st = read(), prefs = setGroup(st.on ? st.prefs : NONE, id, on);
    try {
      if (!any(prefs)) { await pushOff(); write({ on: false, prefs: NONE, other: st.other }); }
      else if (!st.on || !st.endpoint) { write({ ...st, on: true, prefs }); if (!(await register())) throw 0; }
      else { const { data, error: e } = await table().update({ prefs }).eq("endpoint", st.endpoint).select("prefs"); if (e) throw e; write({ ...st, prefs }); if (!data?.length) await register(); }
      toast("Gespeichert");
    } catch { write(st); toast("Nicht gespeichert, kein Netz?"); }
    return {};
  },
  async pushFail({ google }) { error = google ? "Auf diesem Handy gehen diese Mitteilungen nicht, weil die Google-Dienste fehlen." : "Die Anmeldung bei Google hat nicht geklappt. Die App versucht es beim nächsten Öffnen nochmals."; if (!google) asked = false; emit(); return {}; },
};
