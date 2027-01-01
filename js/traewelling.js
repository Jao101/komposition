// Verbindung zu Träwelling (OAuth mit PKCE, ohne Geheimnis): Login bei Träwelling, Token liegt auf dem Gerät und im eigenen Konto (Tabelle trwl_link).
// Damit: Check-ins gleichzeitig bei Träwelling, und der Umzug holt auch private Fahrten.
import { sb } from "./api.js";
import { S } from "./store.js";
import { TRWL, newDestination, statusUrl, fetchStatuses } from "./lib/trwl.js";
import { pusher, token, CLIENT_ID, SITE, SCOPES } from "./lib/trwlpush.js";

const KEY = "komposition-trwl", PKCE = "komposition-trwl-pkce", PREF = "komposition-trwl-mirror";

// Muss genau der bei Träwelling eingetragenen Adresse entsprechen
const redirect = () => (location.hostname === "jao101.github.io" ? "https://jao101.github.io/komposition/" : location.origin + location.pathname);
const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const jset = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat */ } };

export const trwlAccount = () => jget(KEY); // { access, refresh, exp, user, saved: steht im Konto, save: soll noch ins Konto }
export const trwlLinked = () => !!trwlAccount()?.access;
export const mirrorOn = () => trwlLinked() && localStorage.getItem(PREF) !== "0";
const pref = (on) => { try { localStorage.setItem(PREF, on ? "1" : "0"); } catch { /* */ } };
export const setMirror = (on) => { pref(on); if (trwlAccount()?.saved) row().update({ mirror: on }).eq("user_id", S.me.id).then(() => {}, () => {}); };
/** Nur auf diesem Gerät vergessen (Abmelden, Konto gelöscht). */
export const forget = () => jset(KEY, null);

// ---- Verbindung im Konto: gilt auf jedem Gerät, auch nach dem Abmelden ----
const row = () => sb.from("trwl_link");
const same = (id) => !!id && S.me?.id === id; // inzwischen abgemeldet oder andere Person?
/** Verbindung ins eigene Konto speichern. */
export async function saveLink() {
  const a = trwlAccount(), id = S.me?.id; if (!a?.access || !id) return false;
  const { error } = await row().upsert({ user_id: id, access: a.access, refresh: a.refresh || null, exp: Math.round(a.exp || 0), username: a.user || "", mirror: mirrorOn(), updated_at: new Date().toISOString() });
  const b = trwlAccount(); if (!same(id) || !b) return false;
  jset(KEY, error ? { ...b, save: true } : { ...b, saved: true, save: undefined });
  return !error;
}
// Hinweis im Feed: verbunden, aber nur in diesem Browser. Erst wenn klar ist, dass im Konto nichts steht. «Später» gilt zwei Wochen.
const LATER = "komposition-trwl-later"; let onlyHere = false;
export const askSave = () => { const a = trwlAccount(); return onlyHere && !!a?.access && !a.saved && !a.save && Date.now() > (+localStorage.getItem(LATER) || 0); };
export const saveLater = () => { try { localStorage.setItem(LATER, Date.now() + 14 * 864e5); } catch { /* */ } };
/** Verbindung aus dem Konto holen. Gibt true zurück, wenn sich auf diesem Gerät etwas geändert hat. */
export async function pullLink() {
  const id = S.me?.id; if (!id) return false;
  if (trwlAccount()?.save) { await saveLink(); return false; } // eben verbunden oder erneuert, aber noch nicht gespeichert
  const { data, error } = await row().select("access,refresh,exp,username,mirror").eq("user_id", id).limit(1);
  if (error || !Array.isArray(data) || !same(id)) return false;
  const a = trwlAccount(), d = data[0];
  if (!d && a && !a.saved) { const was = askSave(); onlyHere = true; return askSave() !== was; } // bisherige Verbindung: nicht ungefragt speichern, aber empfehlen
  if (!d) { if (!a) return false; jset(KEY, null); return true; } // auf einem anderen Gerät getrennt
  if (a?.save || (a?.saved && a.access === d.access)) return false;
  jset(KEY, { access: d.access, refresh: d.refresh, exp: d.exp, user: d.username, saved: true }); pref(d.mirror);
  return true;
}
/** Trennen, auf allen Geräten. Gibt false zurück, wenn es im Konto nicht geklappt hat (dann bleibt die Verbindung). */
export async function disconnect() {
  if (trwlAccount()?.saved) { const { error } = await row().delete().eq("user_id", S.me.id); if (error) return false; }
  jset(KEY, null); return true;
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

/** Zu Träwelling weiterleiten. Nach dem Login kommt man auf `back` (Hash) zurück. */
export async function connect(back = "#/einstellungen/traewelling") {
  const verifier = rand(48), state = rand(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  jset(PKCE, { verifier, state, back, at: Date.now() });
  const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: redirect(), response_type: "code", scope: SCOPES, state, code_challenge: challenge, code_challenge_method: "S256" });
  location.assign(`${SITE}/oauth/authorize?${q}`);
}

/**
 * Beim Start: Kommt man von Träwelling zurück (?code=…&state=…), Token holen und die Adresse aufräumen.
 * @returns null (kein Rückweg), { ok: true, user } oder { ok: false }
 */
export async function finishConnect() {
  const p = new URLSearchParams(location.search), saved = jget(PKCE);
  if (!saved || !p.get("state") || p.get("state") !== saved.state) return null;
  jset(PKCE, null);
  const keep = new URLSearchParams(location.search); ["code", "state", "error", "error_description", "hint", "message"].forEach((k) => keep.delete(k));
  history.replaceState(null, "", location.pathname + (keep.toString() ? "?" + keep : "") + (saved.back || ""));
  if (!p.get("code")) return { ok: false };
  try {
    const t = await token({ grant_type: "authorization_code", redirect_uri: redirect(), code_verifier: saved.verifier, code: p.get("code") });
    jset(KEY, t);
    const me = await api("/auth/user");
    const user = me?.data?.username || "";
    jset(KEY, { ...t, user, save: true });
    if (localStorage.getItem(PREF) == null) pref(true);
    return { ok: true, user };
  } catch { jset(KEY, null); return { ok: false }; }
}

const frei = () => row().update({ lock_at: null }).eq("user_id", S.me?.id).then(() => {}, () => {}); // Sperre lösen, auch nach einem Fehler
let renewing = null; // mehrere Anfragen gleichzeitig erneuern den Zugang nur einmal
async function renew(a) {
  // Vielleicht hat ihn ein anderes Gerät schon erneuert: dann steht der neue im Konto
  if (a.saved && await pullLink().catch(() => false)) { if (trwlLinked()) return; throw new Error("abgemeldet"); }
  if (!a.refresh) return;
  // Erneuern darf immer nur einer, auch der Server tut es (live-push/trwl.js). Ist jemand anders dran: auf den neuen Zugang warten.
  if (a.saved) {
    const t = Date.now(), { data } = await row().update({ lock_at: new Date(t).toISOString() }).eq("user_id", S.me.id).or(`lock_at.is.null,lock_at.lt."${new Date(t - 6e4).toISOString()}"`).select("user_id").then((r) => r, () => ({}));
    if (Array.isArray(data) && !data.length) {
      for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 1500)); if (await pullLink().catch(() => false)) { if (trwlLinked()) return; throw new Error("abgemeldet"); } }
      throw new Error("Träwelling-Zugang wird gerade erneuert");
    }
    if (await pullLink().catch(() => false)) { if (trwlLinked()) return; throw new Error("abgemeldet"); } // zwischen Nachschauen und Vormerken erneuert
  }
  try { jset(KEY, { ...a, ...(await token({ grant_type: "refresh_token", refresh_token: a.refresh, scope: SCOPES })) }); }
  catch (e) {
    if (a.saved) await frei();
    if (!e.gone) throw e; // kein Netz oder Störung bei Träwelling: Verbindung behalten
    if (a.saved && await pullLink().catch(() => false) && trwlLinked()) return; // anderes Gerät war im selben Moment schneller
    await disconnect().catch(() => {}); throw new Error("abgemeldet", { cause: e });
  }
  if (a.saved) { await saveLink().catch(() => jset(KEY, { ...trwlAccount(), save: true })); await frei(); }
}

/** Anfrage an die Träwelling-API mit dem eigenen Token (erneuert es einmal, wenn es abgelaufen ist). */
export async function api(path, { method = "GET", body } = {}, retry = true) {
  const a = trwlAccount();
  if (!a?.access) throw new Error("nicht verbunden");
  const r = await fetch(TRWL + path, { signal: AbortSignal.timeout(2e4), method, headers: { Authorization: "Bearer " + a.access, Accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401 && retry && (a.refresh || a.saved)) {
    await (renewing ||= renew(a).finally(() => (renewing = null)));
    return api(path, { method, body }, false);
  }
  if (r.status === 401) { await disconnect().catch(() => {}); throw new Error("abgemeldet"); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error(j?.message || "http " + r.status); e.status = r.status; throw e; }
  return j;
}

/** Fetch mit Token, für den Umzug (dann kommen auch private Fahrten). */
export const authedFetch = (url, o = {}) => fetch(url, { signal: AbortSignal.timeout(3e4), ...o, headers: { ...(o.headers || {}), Authorization: "Bearer " + trwlAccount()?.access } });

export const { stationFor, pushTrip } = pusher((path, o) => api(path, o));
/** Eine eben gespeicherte Fahrt auch bei Träwelling einchecken (Rückgabe wie pushTrip). */
export const mirrorTrip = (row) => pushTrip(row, new Map(), 1);

// ---- Alle Fahrten zu Träwelling senden ----
/** Einen eigenen Check-in bei Träwelling löschen. Schon weg (404) gilt als gelöscht, sonst Fehler. */
export async function deleteStatus(id) {
  try { await api(`/status/${id}`, { method: "DELETE" }); } catch (e) { if (e.status !== 404) throw e; }
  goneIds.set(id, true);
}

/** Alle eigenen Status bei Träwelling (auch private), für den Abgleich. */
export const ownStatuses = (onStep) => fetchStatuses(trwlAccount().user, { fetch: authedFetch, onStep });

/** Gibt es den Check-in dort nicht mehr (gelöscht)? Ohne Anmeldung gefragt; nicht öffentliche melden 403 und gelten als da. */
const goneIds = new Map();
export async function statusGone(id) {
  if (!goneIds.has(id)) try { goneIds.set(id, (await fetch(`${TRWL}/status/${id}`, { signal: AbortSignal.timeout(1e4), headers: { Accept: "application/json" } })).status === 404); } catch { return false; }
  return goneIds.get(id);
}
export const knownGone = (id) => goneIds.get(id) === true;

/**
 * Geändertes Ziel einer verknüpften Fahrt auch bei Träwelling setzen (t: Fahrt mit den neuen Halten).
 * Das geht dort nur auf demselben Zug; der Einstieg lässt sich nicht ändern.
 * @returns "ok" | "same" | "none" (nicht verknüpft oder dort gelöscht) | "nostop" | "logout" | "error"
 */
export async function syncDestination(t) {
  if (!trwlLinked() || !statusUrl(t) || knownGone(t.details.trwl)) return "none";
  try {
    const c = (await api(`/status/${t.details.trwl}`))?.data?.checkin; if (!c) return "error";
    if (newDestination([], c, t)?.same) return "same";
    const trip = (await api(`/trains/trip?hafasTripId=${encodeURIComponent(c.hafasId)}&lineName=${encodeURIComponent(c.lineName || "")}`))?.data;
    const d = newDestination(trip?.stopovers, c, t); if (!d) return "nostop";
    await api(`/status/${t.details.trwl}`, { method: "PUT", body: { destinationId: d.id, destinationArrivalPlanned: d.arrival } });
    return "ok";
  } catch (e) { return e.status === 404 ? "none" : e.message === "abgemeldet" ? "logout" : "error"; }
}
/** Kurze Meldung zum Ergebnis, "" wenn es nichts zu sagen gibt. */
export const syncText = (r) => ({ ok: "Ziel auch bei Träwelling geändert", nostop: "Gespeichert. Bei Träwelling bleibt das alte Ziel: Die Fahrt hat dort keinen Halt an diesem Ort.", logout: "Gespeichert. Für Träwelling bitte in den Einstellungen neu verbinden.", error: "Gespeichert. Bei Träwelling hat das Ändern nicht geklappt." }[r] || "");

// ---- Sichtbarkeit bei Träwelling ----
/** Alle eigenen Status ohne Linien. */
export const statusList = async (onStep, o) => (await fetchStatuses(trwlAccount().user, { fetch: authedFetch, onStep, polylines: false, ...o })).map(([s]) => s);
/** Einen eigenen Check-in dort öffentlich machen. → geklappt? (nicht z. B. bei einer Sperre durch die Moderation) */
export async function makePublic(id) {
  try { return (await api(`/status/${id}`, { method: "PUT", body: { visibility: 0 } }))?.data?.visibility === 0; } catch { return false; }
}
