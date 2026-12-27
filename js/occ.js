// Auslastungs-Prognose eines Zuges laden (kleine Tagesdateien der GitHub Action .github/workflows/occ.yml, siehe js/lib/occ.js).
// Gespeichert wird nur der eigene Zug, damit die Prognose unterwegs auch ohne Netz da ist.
import { shardOf, occTrain } from "./lib/occ.js";
export const OCC_URL = "https://raw.githubusercontent.com/Jao101/komposition/occ-data/";
const KEY = "komp-occ", MAX = 6 * 3600e3, KEEP = 12;
let mem = {}; const busy = new Map();
try { mem = JSON.parse(localStorage.getItem(KEY) || "null") || {}; } catch { /* privat oder kaputt */ }

/** Geladener Zug oder null. */
export const occData = (day, no) => mem[`${day}|${no}`]?.t || null;

/** Laden, wenn älter als 6 Stunden. Gibt true zurück, wenn sich etwas geändert hat. */
export function occLoad(day, no) {
  const k = `${day}|${no}`, s = shardOf(no), old = mem[k];
  if (s < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(day || "") || (old && Date.now() - old.at < MAX)) return Promise.resolve(false);
  if (busy.has(k)) return busy.get(k);
  const p = fetch(`${OCC_URL}${day}/${s}.json`, { cache: "no-cache", signal: AbortSignal.timeout(2e4) })
    .then((r) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(String(r.status)))))
    .then((d) => {
      const t = d ? occTrain(d, no) : old?.t || null; mem[k] = { at: Date.now(), t };
      for (const x of Object.keys(mem).sort((a, b) => mem[b].at - mem[a].at).slice(KEEP)) delete mem[x];
      try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* voll */ }
      return JSON.stringify(t) !== JSON.stringify(old?.t || null);
    })
    .catch(() => { mem[k] = { at: Date.now() - MAX + 10 * 60e3, t: old?.t || null }; return false; }) // in 10 Minuten nochmals
    .finally(() => busy.delete(k));
  busy.set(k, p); return p;
}
