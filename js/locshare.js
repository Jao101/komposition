// Live-Standort: Solange eine eigene, nicht private Fahrt läuft und die App offen ist, wird der GPS-Standort
// geteilt (Tabelle live_positions, nur der letzte Punkt, kein Verlauf). Erst nach einem Ja (Frage beim ersten Check-in), ausschalten in den Einstellungen.
import { sb } from "./api.js";
import { S, mine } from "./store.js";
import { isActive } from "./live.js";
import { speedOf } from "./lib/liveprog.js";
export { speedOf };

const KEY = "komp-loc";
/** Teilen erlaubt? Nur nach einem ausdrücklichen Ja. */
export const shareOn = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
/** Wurde die Frage schon beantwortet? */
export const shareAsked = () => { try { return localStorage.getItem(KEY) != null; } catch { return true; } };
export const setShare = (on) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* privat */ } sync(); if (!on) clearOwn(); };

let watch = null, trip = null, lastSent = 0, lastPos = null, missing = false, prevFix = null, speed = null;
const EVERY = 5e3, FRESH = 10 * 6e4; // GPS höchstens alle 5 s senden (auf dem eigenen Gerät jeden Punkt sofort zeigen)

const rowOf = (p) => ({ user_id: S.me.id, trip_id: trip.id, lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0), updated_at: new Date(p.timestamp || Date.now()).toISOString() });
function fix(p) {
  lastPos = p;
  if (!trip || !S.me) return;
  const cur = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy || 0, speed: p.coords.speed, at: p.timestamp || Date.now() };
  if (prevFix && cur.at <= prevFix.at) return; // gleicher Punkt nochmals
  speed = speedOf(prevFix, cur, speed); prevFix = cur;
  own.set({ ...rowOf(p), v: speed, local: true }); // sofort auf dem eigenen Gerät (Live-Seite, Karte)
  if (Date.now() - lastSent >= EVERY) send(p);
}

/** Laufende eigene Fahrt, die geteilt werden darf. */
export const shareTrip = (now = Date.now()) => mine().find((t) => !t.is_private && !t.wait && isActive(t, now)) || null;

async function send(p) {
  if (missing || !trip || !S.me) return;
  lastSent = Date.now(); try { localStorage.setItem(SENT, "1"); } catch { /* privat */ }
  const row = { ...rowOf(p), updated_at: new Date().toISOString() };
  const { error } = await sb.from("live_positions").upsert(row);
  if (error && /live_positions|relation|schema cache/i.test(error.message)) missing = true; // Tabelle fehlt: still aufhören
  else if (!error && !own.row?.local) own.set(row);
}
const SENT = "komposition-loc-sent"; // auf dem Server liegt ein Punkt von diesem Gerät: nach der Ankunft löschen, auch wenn die App dann zu war
function clearOwn() { try { localStorage.removeItem(SENT); } catch { /* privat */ } if (S.me && !missing) sb.from("live_positions").delete().eq("user_id", S.me.id).then(() => {}, () => {}); }

/** Startet oder beendet das Teilen je nach laufender Fahrt. Mehrfach aufrufen ist harmlos. */
export function sync() {
  const t = shareOn() && !document.hidden && navigator.geolocation ? shareTrip() : null;
  if (t && !watch) {
    trip = t;
    watch = navigator.geolocation.watchPosition(fix, () => {}, { enableHighAccuracy: true, maximumAge: 2e3, timeout: 30e3 });
  } else if (t && watch) {
    trip = t;
    if (lastPos && Date.now() - lastSent >= EVERY) send(lastPos);
  } else if (!t && watch) {
    navigator.geolocation.clearWatch(watch); watch = null; prevFix = null; speed = null;
    trip = null;
  }
  if (S.me && S.loaded && !S.partial && !document.hidden && !shareTrip()) { try { if (localStorage.getItem(SENT)) clearOwn(); } catch { /* privat */ } } // angekommen: Standort löschen
}

// Eigener Standort sofort (ohne Server-Runde) auf der Karte
const ownListeners = new Set();
const own = { row: null, set(r) { this.row = r; ownListeners.forEach((f) => f()); } };
/** Meldet jeden neuen eigenen GPS-Punkt (etwa jede Sekunde, für Karte und Live-Seite). Gibt eine Abmelde-Funktion zurück. */
export const onOwnPos = (f) => (ownListeners.add(f), () => ownListeners.delete(f));
/** Letzter eigener Standort (oder null); v = Tempo in m/s, falls bekannt. */
export const ownPos = () => own.row;

/** Standorte der anderen (und der eigene), nur frische. Gibt [] zurück, wenn die Tabelle fehlt. */
export async function livePositions() {
  if (missing) return own.row ? [own.row] : [];
  const { data, error } = await sb.from("live_positions").select("user_id,trip_id,lat,lon,acc,updated_at");
  if (error) { if (/live_positions|relation|schema cache/i.test(error.message)) missing = true; return []; }
  const now = Date.now(), rows = (data || []).filter((r) => now - new Date(r.updated_at) < FRESH);
  if (own.row && !rows.some((r) => r.user_id === own.row.user_id)) rows.push(own.row);
  return rows;
}

let iv = null;
export function startLocShare() {
  if (iv) return;
  iv = setInterval(sync, 15e3);
  document.addEventListener("visibilitychange", sync);
  sync();
}

/**
 * Standorte in Echtzeit (Supabase Realtime). onRow(row) bei neuem/geändertem Standort, onGone(user_id) beim Löschen.
 * Realtime prüft die Policies; ohne Freigabe der Tabelle kommt einfach nichts (die Karte holt dann alle 15 s ab).
 * Nur solange die App sichtbar ist: Die offene Verbindung hielte sonst auch bei gesperrtem Handy das Netz wach.
 * Gibt eine Abmelde-Funktion zurück.
 */
export function subscribeLive(onRow, onGone) {
  if (missing || !sb.channel) return () => {};
  let ch = null; const see = () => { if (document.hidden) { if (ch) sb.removeChannel(ch); ch = null; } else ch ||= join(onRow, onGone); };
  see(); document.addEventListener("visibilitychange", see);
  return () => { document.removeEventListener("visibilitychange", see); if (ch) sb.removeChannel(ch); ch = null; };
}
const join = (onRow, onGone) => sb.channel("live-positions")
    .on("postgres_changes", { event: "*", schema: "public", table: "live_positions" }, (m) => {
      if (m.eventType === "DELETE") onGone?.(m.old?.user_id);
      else if (m.new?.user_id) onRow(m.new);
    })
    .subscribe();
