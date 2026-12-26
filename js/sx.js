// Störungen (SIRI-SX) für alle Seiten, mit gemeinsamem Stand:
// - ungeplante direkt von opentransportdata.swiss (höchstens einmal pro Minute)
// - geplante (Baustellen, Bahnersatz) als kleine Datei, die eine GitHub Action stündlich erzeugt (höchstens alle 30 Minuten)
import { parseSx, sxAt, SX_URL } from "./lib/sx.js";

export const SXP_URL = "https://raw.githubusercontent.com/Jao101/komposition/sx-data/sx-planned.json";
const c = { at: 0, list: [], ok: false, p: null }, pc = { at: 0, list: [], ok: false, p: null, v: 0 };
/** Ungeplante Störungen, jetzt (leer, solange noch nichts geladen ist). */
export const sxList = () => c.list;
export const sxReady = () => c.ok;
/** Noch nie geladen und der letzte Versuch ging schief (kein Netz) */
export const sxFail = (planned) => { const s = planned ? pc : c; return !s.ok && !!s.fail; };
/** Geplante Störungen der nächsten Tage (mit periods). */
export const sxPlanList = () => pc.list;
export const sxPlanReady = () => pc.ok;
/** Alles, was zum Zeitpunkt t gilt: ungeplante und geplante (ohne Doppelte). */
export function sxNow(t = Date.now()) {
  const ids = new Set(c.list.map((x) => x.id));
  return [...c.list, ...sxAt(pc.list, t).filter((x) => !ids.has(x.id) && !x.resolved)];
}

function once(s, maxAge, url, read) {
  if (Date.now() - s.at < maxAge) return Promise.resolve(s.list);
  if (s.p) return s.p;
  s.p = fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(3e4) })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then((x) => { s.list = read(x); s.ok = true; s.fail = false; s.at = Date.now(); return s.list; })
    .catch(() => { s.fail = true; s.at = Date.now() - maxAge + 15e3; return s.list; })
    .finally(() => { s.p = null; });
  return s.p;
}
/** Geplante laden (Standard: wenn älter als 30 Minuten). */
export const sxPlanLoad = (maxAge = 30 * 60e3) => once(pc, maxAge, SXP_URL, (x) => { pc.v++; return JSON.parse(x).list || []; });
/**
 * Laden, wenn älter als maxAge (ms); geplante gleich mit. Fehler: alte Liste behalten, in 15 s neu versuchen.
 * Gibt einen Stand zurück, der sich nur ändert, wenn sich etwas geändert hat (für «neu zeichnen?»).
 */
let stamp = { u: null, v: -1 };
export function sxLoad(maxAge = 60e3) {
  return Promise.all([once(c, maxAge, SX_URL, (x) => parseSx(x)), sxPlanLoad()]).then(([u]) => {
    if (stamp.u !== u || stamp.v !== pc.v) stamp = { u, v: pc.v };
    return stamp;
  });
}
