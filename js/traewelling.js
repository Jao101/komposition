// Verbindung zu Träwelling (OAuth mit PKCE, ohne Geheimnis): Login bei Träwelling, Token bleibt nur auf diesem Gerät.
// Damit: Check-ins gleichzeitig bei Träwelling, und der Umzug holt auch private Fahrten.
import { TRWL, departuresFor, legOnTrip, newDestination, statusUrl, trwlCheckinBody, manualTripBody, midStops, kmBetween, fetchStatuses, sameStation } from "./lib/trwl.js";

const CLIENT_ID = "498"; // öffentliche Client-ID der bei Träwelling registrierten App «Komposition»
const SITE = "https://traewelling.de";
const SCOPES = "read-statuses write-statuses";
const KEY = "komposition-trwl", PKCE = "komposition-trwl-pkce", PREF = "komposition-trwl-mirror";

// Muss genau der bei Träwelling eingetragenen Adresse entsprechen
const redirect = () => (location.hostname === "jao101.github.io" ? "https://jao101.github.io/komposition/" : location.origin + location.pathname);
const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const jset = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat */ } };

export const trwlAccount = () => jget(KEY); // { access, refresh, exp, user }
export const trwlLinked = () => !!trwlAccount()?.access;
export const mirrorOn = () => trwlLinked() && localStorage.getItem(PREF) !== "0";
export const setMirror = (on) => { try { localStorage.setItem(PREF, on ? "1" : "0"); } catch { /* */ } };
export const disconnect = () => jset(KEY, null);

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

/** Zu Träwelling weiterleiten. Nach dem Login kommt man auf `back` (Hash) zurück. */
export async function connect(back = "#/einstellungen") {
  const verifier = rand(48), state = rand(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  jset(PKCE, { verifier, state, back, at: Date.now() });
  const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: redirect(), response_type: "code", scope: SCOPES, state, code_challenge: challenge, code_challenge_method: "S256" });
  location.assign(`${SITE}/oauth/authorize?${q}`);
}

async function token(body) {
  const r = await fetch(`${SITE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ client_id: CLIENT_ID, ...body }) });
  if (!r.ok) throw new Error("token " + r.status);
  const j = await r.json();
  return { access: j.access_token, refresh: j.refresh_token || null, exp: Date.now() + (j.expires_in || 0) * 1000 };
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
    jset(KEY, { ...t, user });
    if (localStorage.getItem(PREF) == null) setMirror(true);
    return { ok: true, user };
  } catch { jset(KEY, null); return { ok: false }; }
}

/** Anfrage an die Träwelling-API mit dem eigenen Token (erneuert es einmal, wenn es abgelaufen ist). */
export async function api(path, { method = "GET", body } = {}, retry = true) {
  const a = trwlAccount();
  if (!a?.access) throw new Error("nicht verbunden");
  const r = await fetch(TRWL + path, { method, headers: { Authorization: "Bearer " + a.access, Accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401 && retry && a.refresh) {
    try { jset(KEY, { ...a, ...(await token({ grant_type: "refresh_token", refresh_token: a.refresh, scope: SCOPES })) }); } catch { disconnect(); throw new Error("abgemeldet"); }
    return api(path, { method, body }, false);
  }
  if (r.status === 401) { disconnect(); throw new Error("abgemeldet"); }
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error(j?.message || "http " + r.status); e.status = r.status; throw e; }
  return j;
}

/** Fetch mit Token, für den Umzug (dann kommen auch private Fahrten). */
export const authedFetch = (url, o = {}) => fetch(url, { ...o, headers: { ...(o.headers || {}), Authorization: "Bearer " + trwlAccount()?.access } });

const nearest = async (c) => {
  if (!Array.isArray(c) || c[0] == null) return null;
  const j = await api(`/trains/station/nearby?latitude=${c[0]}&longitude=${c[1]}`);
  return j?.data?.id ? j.data : Array.isArray(j?.data) ? j.data[0] || null : null;
};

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

/** Träwelling-Halt zu einem Halt der App: über Koordinaten, sonst über den Namen. Mit Zwischenspeicher. */
export async function stationFor(stop, cache = new Map()) {
  const k = stop?.n || JSON.stringify(stop?.c);
  if (cache.has(k)) return cache.get(k);
  let near = null, s = null;
  try { near = await nearest(stop?.c); } catch { /* weiter mit Name */ }
  // Der nächste Halt zählt nur, wenn er zum Namen passt (sonst waren die Koordinaten falsch, z. B. Frankfurt Flughafen → Zürich Flughafen)
  if (near && (!stop?.n || sameStation(stop.n, near.name))) s = near;
  else if (stop?.n) {
    try { const A = (await api(`/trains/station/autocomplete/${encodeURIComponent(stop.n)}`))?.data || []; s = A.find((x) => sameStation(stop.n, x.name)) || near || A[0] || null; } catch { s = near; }
  }
  cache.set(k, s);
  return s;
}

/** Zwischenhalte mit ihrer Träwelling-Nummer. Halte, die dort weiter als 800 m weg liegen oder fehlen, fallen weg. */
async function midStations(t, from, to, cache) {
  const out = [], seen = new Set([from.id, to.id]);
  for (const m of midStops(t).slice(0, 60)) {
    const s = await stationFor(m, cache);
    if (!s?.id || seen.has(s.id) || s.latitude == null || kmBetween(m.c, [+s.latitude, +s.longitude]) > 0.8) continue;
    seen.add(s.id); out.push({ id: s.id, uuid: s.uuid, t: m.t });
  }
  return out;
}

/** Züge zur Abfahrt der Fahrt; findet sich am Halt keiner, auch an den Halten bis 300 m daneben (Bahnhof und Bushof sind dort getrennt). */
async function realTrains(t, from) {
  const when = encodeURIComponent(new Date(Date.parse(t.dep) - 5 * 6e4).toISOString());
  for (const r of ["", "&radius=300"]) {
    const L = departuresFor((await api(`/station/${from.id}/departures?when=${when}${r}`))?.data, t);
    if (L.length) return L.slice(0, 3);
  }
  return [];
}

/**
 * Eine gespeicherte Fahrt bei Träwelling einchecken: erst den echten Zug suchen, sonst dort eine eigene Fahrt anlegen.
 * @returns { ok: true, id, how: "zug" | "eigen", note } (note: warum es kein echter Zug wurde) oder { ok: false, why: "there" | "nostation" | "logout" | "error", msg }
 */
export async function pushTrip(t, cache, tries = 3) {
  const stop = (e) => e.status === 409 || e.status === 429 || e.message === "abgemeldet"; // hilft auch mit einer eigenen Fahrt nicht
  try {
    const from = await stationFor(t.stops?.[0], cache); let to = null;
    if (!from || !t.dep) return { ok: false, why: "nostation" };
    const checkin = async (d, a, b, arrival) => (await api("/trains/checkin", { method: "POST", body: { ...trwlCheckinBody(t, d, a, b), arrival: arrival || new Date(t.arr).toISOString() } }))?.data?.status?.id || null;
    let D = [], note = "kein Zug zur Abfahrtszeit";
    try { D = await realTrains(t, from); } catch (e) { if (stop(e)) throw e; note = "Abfahrten: " + e.message; } // Abfahrten nicht verfügbar: eigene Fahrt
    for (const d of D) {
      try {
        let S = null;
        note = "keine Halte zum Zug";
        try { S = (await api(`/trains/trip?hafasTripId=${encodeURIComponent(d.tripId)}&lineName=${encodeURIComponent(d.line?.name || "")}`))?.data?.stopovers; } catch (e) { if (stop(e)) throw e; note = "Halte: " + e.message; }
        if (S?.length) {
          const leg = legOnTrip(S, t); note = "Halte oder Zeiten passen nicht";
          if (leg) return { ok: true, id: await checkin({ ...d, plannedWhen: leg.departure }, leg.from, leg.to, leg.arrival), how: "zug" };
        } else if (D.length === 1 && (to = await stationFor(t.stops?.at(-1), cache))) return { ok: true, id: await checkin(d, from, to), how: "zug" }; // Halte nicht verfügbar
      } catch (e) { if (stop(e)) throw e; note = "Einchecken: " + e.message; } // Ziel nicht auf dem Zug o. ä.: nächster Zug, sonst eigene Fahrt
    }
    to ||= await stationFor(t.stops?.at(-1), cache);
    if (!to || !t.arr) return { ok: false, why: "nostation" };
    const mids = await midStations(t, from, to, cache), create = async (M) => (await api("/trips", { method: "POST", body: manualTripBody(t, from, to, M) }))?.data;
    let m;
    try { m = await create(mids); } catch (e) { if (stop(e) || !mids.length) throw e; m = await create([]); } // Zwischenhalte abgelehnt: ohne
    if (!m?.tripId) return { ok: false, why: "error", msg: "Fahrt nicht angelegt" };
    return { ok: true, id: await checkin({ tripId: m.tripId, line: { name: m.lineName }, plannedWhen: new Date(t.dep).toISOString() }, from, to), how: "eigen", note: String(note).slice(0, 120) };
  } catch (e) {
    if (e.status === 429 && tries > 0) { await new Promise((r) => setTimeout(r, 20e3)); return pushTrip(t, cache, tries - 1); }
    return { ok: false, why: e.status === 409 ? "there" : e.message === "abgemeldet" ? "logout" : "error", msg: e.message };
  }
}

/** Gibt es den Check-in dort nicht mehr (gelöscht)? Ohne Anmeldung gefragt; nicht öffentliche melden 403 und gelten als da. */
const goneIds = new Map();
export async function statusGone(id) {
  if (!goneIds.has(id)) try { goneIds.set(id, (await fetch(`${TRWL}/status/${id}`, { headers: { Accept: "application/json" } })).status === 404); } catch { return false; }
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
/** Standard-Sichtbarkeit des Kontos dort (0 = öffentlich); null wenn unbekannt. */
export const defaultVisibility = async () => (await api("/auth/user"))?.data?.defaultStatusVisibility ?? null;
/** Einen eigenen Check-in dort öffentlich machen. → "ok" | "logout" | "error" (z. B. von der Moderation gesperrt) */
export async function makePublic(id, tries = 3) {
  try { return (await api(`/status/${id}`, { method: "PUT", body: { visibility: 0 } }))?.data?.visibility === 0 ? "ok" : "error"; } catch (e) {
    if (e.status === 429 && tries > 0) { await new Promise((r) => setTimeout(r, 20e3)); return makePublic(id, tries - 1); }
    return e.message === "abgemeldet" || e.message === "nicht verbunden" ? "logout" : "error";
  }
}

// ---- Zwischenhalte nachtragen ----
/** Alle selbst angelegten Fahrten bei Träwelling, mit Halten. */
export async function manualTrips() {
  const out = []; let q = "";
  for (let i = 0; i < 60; i++) {
    const j = await patient(() => api("/trips" + q)), next = j?.meta?.next_cursor || new URLSearchParams(String(j?.links?.next || "").split("?")[1] || "").get("cursor");
    out.push(...(j?.data || [])); if (!next) break;
    q = "?cursor=" + encodeURIComponent(next); await new Promise((r) => setTimeout(r, 250));
  }
  return out;
}
/** Bei «zu viele Anfragen» warten und nochmals. */
async function patient(f, tries = 4) {
  for (;;) try { return await f(); } catch (e) { if (e.status !== 429 || tries-- <= 0) throw e; await new Promise((r) => setTimeout(r, 20e3)); }
}
/** Zwischenhalte einer eigenen Fahrt dort eintragen (x aus straightTrips). → { n: eingetragene Halte, logout, msg } */
export async function addMidStops(x, cache) {
  const out = { n: 0 };
  try {
    for (const m of await midStations(x.row, x.from, x.to, cache)) {
      if (!m.uuid) continue;
      const at = new Date(m.t).toISOString();
      try { await patient(() => api(`/trips/${x.uuid}/stopovers`, { method: "POST", body: { stationUuid: m.uuid, arrivalPlanned: at, departurePlanned: at } })); out.n++; } catch (e) { if (!e.status) throw e; out.msg = e.message; if (e.status === 403 || e.status === 404) break; } // ein Halt abgelehnt: die anderen trotzdem
      await new Promise((r) => setTimeout(r, 500)); // Träwelling erlaubt 500 Anfragen in 5 Minuten
    }
  } catch (e) { out.msg = e.message; out.logout = e.message === "abgemeldet" || e.message === "nicht verbunden"; }
  return out;
}
