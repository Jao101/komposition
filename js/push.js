// Mitteilungen (Web Push): Gerät beim Push-Dienst anmelden und in push_subscriptions speichern.
// Verschickt wird von der Edge-Funktion «push». Auf Android geht das auch ohne Installation,
// auf dem iPhone nur, wenn die App auf dem Home-Bildschirm installiert ist.
import { sb, SB_URL } from "./api.js";

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const pushPermission = () => (pushSupported() ? Notification.permission : "unsupported");

async function call(params, body) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("nicht angemeldet");
  const r = await fetch(`${SB_URL}/functions/v1/push?` + new URLSearchParams(params), {
    method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + session.access_token, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Fehler " + r.status);
  return j;
}

const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };

/** Aktuelle Anmeldung dieses Geräts (oder null) samt gespeicherten Einstellungen. */
export async function pushState() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return null;
  const { data, error } = await sb.from("push_subscriptions").select("prefs").eq("endpoint", sub.endpoint).maybeSingle();
  if (error) return null;
  return data ? { sub, prefs: data.prefs || {} } : null;
}

/** Mitteilungen einschalten (fragt nach Erlaubnis). Gibt true zurück, wenn es geklappt hat. */
export async function enablePush(prefs = { checkin: true, social: true }) {
  if (!pushSupported()) throw new Error("Dieses Gerät oder dieser Browser kann keine Mitteilungen empfangen.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Mitteilungen sind für Komposition blockiert. Erlaube sie in den Browser- oder App-Einstellungen.");
  const { key } = await call({ key: 1 });
  if (!key) throw new Error("Mitteilungen sind auf dem Server noch nicht eingerichtet.");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options?.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") !== key) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  const j = sub.toJSON();
  const { error } = await sb.from("push_subscriptions").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, prefs }, { onConflict: "endpoint" });
  if (error) throw new Error(error.message);
  return true;
}

export async function setPushPrefs(prefs) {
  const s = await pushState(); if (!s) return;
  await sb.from("push_subscriptions").update({ prefs }).eq("endpoint", s.sub.endpoint);
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}

/** Meldet ein Ereignis an die Edge-Funktion (sie entscheidet, wer eine Mitteilung bekommt). Fehler sind egal. */
export const notify = (event, id) => call({ event, id }).catch(() => null);

/** Testmitteilung an die eigenen Geräte. */
export const testPush = () => call({ event: "test" });

/** Öffentlicher Schlüssel vom Server (null = noch nicht eingerichtet). */
export const serverKey = () => call({ key: 1 }).then((j) => j.key || null);

/**
 * Erzeugt ein neues VAPID-Schlüsselpaar direkt im Browser (P-256), im Format von web-push.
 * Die Schlüssel verlassen das Gerät nicht: der Besitzer kopiert sie selbst in die Supabase-Secrets.
 */
export async function generateVapid() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const b64u = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { publicKey: b64u(raw), privateKey: jwk.d };
}
