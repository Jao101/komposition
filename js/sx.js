// Störungen (SIRI-SX, ungeplant) direkt von opentransportdata.swiss: höchstens einmal pro Minute laden, alle Seiten teilen sich den Stand.
import { parseSx, SX_URL } from "./lib/sx.js";

const c = { at: 0, list: [], ok: false, p: null };
/** Aktuelle Störungen (leer, solange noch nichts geladen ist). */
export const sxList = () => c.list;
export const sxReady = () => c.ok;
/** Laden, wenn älter als maxAge (ms). Fehler: alte Liste behalten, in 15 s neu versuchen. */
export function sxLoad(maxAge = 60e3) {
  if (Date.now() - c.at < maxAge) return Promise.resolve(c.list);
  if (c.p) return c.p;
  c.p = fetch(SX_URL, { cache: "no-cache" })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then((x) => { c.list = parseSx(x); c.ok = true; c.at = Date.now(); return c.list; })
    .catch(() => { c.at = Date.now() - maxAge + 15e3; return c.list; })
    .finally(() => { c.p = null; });
  return c.p;
}
