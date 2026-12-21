// «Schweiz freifahren»: Netz laden (erst wenn gebraucht) und Fahrten auswerten
import { S, visibleTo } from "./store.js";
import { buildNet, coverTrips, counts, progress } from "./lib/netz.js";
import { modeOf } from "./lib/modes.js";

let netP = null;
/** Das Bahnnetz, einmal pro Start geladen (etwa 120 KB). */
export const loadNet = () => (netP ||= fetch("data/netz.json").then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(buildNet).catch((e) => { netP = null; throw e; }));

const KEY = (uid) => "komp-netz:" + uid;
/** Eigener Anteil vom letzten Mal (für die Karte im Profil), sonst null. */
export function lastPart(uid) { try { const v = localStorage.getItem(KEY(uid)); return v === null || !Number.isFinite(+v) ? null : +v; } catch { return null; } }

/** Stand einer Person. Eigene: alle Fahrten (auch private), andere: nur öffentliche. open: Zugfahrten, deren Strecke noch fehlt. */
export async function standOf(uid) {
  const net = await loadNet(), T = visibleTo(uid), p = progress(net, coverTrips(net, T));
  if (uid === S.me?.id) try { localStorage.setItem(KEY(uid), String(p.part)); } catch { /* privat */ }
  return { net, ...p, open: T.filter((t) => modeOf(t.category) === "rail" && !counts(t)).length };
}
