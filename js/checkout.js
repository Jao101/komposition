// Auto-Checkout: Während einer eigenen Fahrt und bis 20 Min. nach der Ankunft GPS-Punkte sammeln (nur im Speicher, nie gesendet)
// und prüfen, ob der Ausstieg stimmt. Fragt nie selbst nach der GPS-Erlaubnis: nur wenn sie schon erteilt ist.
import { sb } from "./api.js";
import { S, mine, load, realId, patchPending } from "./store.js";
import { exitCheck, cutAt } from "./lib/checkout.js";
import { liveDelay } from "./live.js";
import { pathKm } from "./lib/geo.js";

import { changed, EXIT as KEY } from "./konto.js"; // Fahrten, bei denen man «Nein» gesagt hat
const AFTER = 20 * 6e4;
let watch = null, tripId = null, fixes = [], hint = null, granted = false;
const listeners = new Set();
const nope = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };

/** Eigene Fahrt, für die jetzt GPS gesammelt wird: läuft oder ist höchstens 20 Min. angekommen. */
export const watchTrip = (now = Date.now()) => mine().filter((t) => t.dep && t.arr && now >= Date.parse(t.dep) - 6e4 && now <= Date.parse(t.arr) + ((liveDelay[t.id] ?? t.delay_min) || 0) * 6e4 + AFTER && !nope().includes(t.id) && !t.details?.exit)
  .sort((a, b) => Date.parse(a.dep) - Date.parse(b.dep))[0] || null;

/** Vorschlag für eine Fahrt: { kind: "early", i, n } | { kind: "later" } | null */
export const exitHint = (t) => (hint && t && hint.id === t.id && !nope().includes(t.id) && !(t.wait && hint.kind === "later") ? hint : null);
/** Meldet neue Vorschläge (für Feed und Live-Seite). Gibt eine Abmelde-Funktion zurück. */
export const onExitHint = (f) => (listeners.add(f), () => listeners.delete(f));
const emit = () => listeners.forEach((f) => f());

function check(t) {
  const h = exitCheck(t, fixes, Date.now(), liveDelay[t.id] ?? t.delay_min ?? 0);
  const next = h ? { ...h, id: t.id } : null;
  if (JSON.stringify(next) !== JSON.stringify(hint)) { hint = next; emit(); }
}
function fix(p) {
  const t = S.trips.find((x) => x.id === tripId); if (!t) return;
  fixes.push({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy || 0, v: p.coords.speed ?? null, at: p.timestamp || Date.now() });
  if (fixes.length > 2000) fixes = fixes.slice(-1500);
  check(t);
}

/** Startet oder beendet das Sammeln. Mehrfach aufrufen ist harmlos. */
export function syncExit() {
  const t = granted && !document.hidden && navigator.geolocation ? watchTrip() : null;
  if (t && t.id !== tripId) { fixes = []; hint = null; tripId = t.id; emit(); }
  if (t && !watch) watch = navigator.geolocation.watchPosition(fix, () => {}, { enableHighAccuracy: true, maximumAge: 5e3, timeout: 30e3 });
  else if (!t && watch) { navigator.geolocation.clearWatch(watch); watch = null; }
  if (!t && tripId && !hint) tripId = null;
  if (t) check(t);
}

/** «Nein, stimmt so»: für diese Fahrt nicht mehr fragen. */
export function dismissExit(id) {
  try { localStorage.setItem(KEY, JSON.stringify([...nope(), id].slice(-50))); changed(); } catch { /* privat */ }
  if (hint?.id === id) { hint = null; emit(); }
  syncExit();
}

/** Früher ausgestiegen übernehmen: Ziel, Halte, Ankunft und Kilometer; Linie wird neu gerechnet. */
export async function applyEarlyExit(t, i) {
  const upd = cutAt(t, i, pathKm), det = { ...(t.details || {}), exit: { from: t.to_station, src: "gps" } };
  delete det.rt; // echte Ankunft galt für das alte Ziel
  if (t.wait && patchPending(t.id, () => ({ ...upd, route: null, details: det }))) { hint = null; emit(); changed(); return; } // noch nicht gesendet: dort ändern
  const { error } = await sb.from("trips").update({ ...upd, route: null, details: det }).eq("id", realId(t.id));
  if (error) throw error;
  hint = null; emit();
  await load();
}

let iv = null;
export function startExitWatch() {
  if (iv) return;
  const perm = () => navigator.permissions?.query({ name: "geolocation" }).then((s) => { granted = s.state === "granted"; s.onchange = () => { granted = s.state === "granted"; syncExit(); }; syncExit(); }, () => {});
  perm();
  iv = setInterval(syncExit, 15e3);
  document.addEventListener("visibilitychange", syncExit);
}
