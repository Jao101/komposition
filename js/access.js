// Zugänge am Perron (Treppe, Lift, Rolltreppe, Rampe) nach Gleis und Sektor.
// Kleine Datei, die eine GitHub Action wöchentlich erzeugt (.github/workflows/access.yml). Höchstens alle 12 Stunden neu laden;
// der letzte Stand bleibt im Speicher des Browsers, damit er unterwegs auch ohne Netz da ist.
export const ACC_URL = "https://raw.githubusercontent.com/Jao101/komposition/access-data/access.json";
const KEY = "komp-acc", MAX = 12 * 3600e3;
const c = { at: 0, data: null, p: null, v: 0 };
try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s?.data?.st) { c.data = s.data; c.at = s.at || 0; } } catch { /* privat oder kaputt */ }

/** Geladene Daten oder null. */
export const accData = () => c.data;

/** Laden, wenn älter als 12 Stunden. Gibt true zurück, wenn sich etwas geändert hat. */
export function accLoad() {
  if (Date.now() - c.at < MAX) return Promise.resolve(false);
  if (c.p) return c.p;
  c.p = fetch(ACC_URL, { cache: "no-cache", signal: AbortSignal.timeout(3e4) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d) => {
      if (!d?.st) return false;
      const changed = d.at !== c.data?.at;
      c.data = d; c.at = Date.now();
      try { localStorage.setItem(KEY, JSON.stringify({ at: c.at, data: d })); } catch { /* voll */ }
      return changed;
    })
    .catch(() => { c.at = Date.now() - MAX + 10 * 60e3; return false; }) // in 10 Minuten nochmals
    .finally(() => { c.p = null; });
  return c.p;
}
