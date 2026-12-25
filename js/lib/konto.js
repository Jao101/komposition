// Gerät und Konto zusammenführen. Reine Rechnung, ohne Netz und ohne DOM. Geholt und gespeichert wird in js/konto.js.
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => [k, sorted(x[k])])) : x);
/** Gleicher Inhalt? Die Datenbank ordnet die Felder um, das zählt nicht. */
export const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** Abos: local = Gerät, konto = Datenbank, last = zuletzt abgeglichen (null: nie eingetragen).
 *  → { local: aufs Gerät schreiben, up: ins Konto schreiben, now: neuer gemeinsamer Stand } oder { ask } bei zwei verschiedenen Eingaben */
export function mergeAbos(local, konto, last) {
  if (!local && !konto) return {};
  if (!konto) return { up: local, now: local };
  if (!local) return { local: konto, now: konto };
  if (same(local, konto)) return { now: konto };
  if (last && same(local, last)) return { local: konto, now: konto }; // auf einem anderen Gerät geändert
  if (last) return { up: local, now: local }; // hier geändert
  return { ask: { local, konto } };
}

const DAY = 864e5, MAX = 2000;
/** Preise: je Strecke der neuere Eintrag. Veraltete fallen weg (Preis 365 Tage, «kein Preis» 30 Tage), höchstens die 2000 neusten. */
export function mergeFares(a, b, now = Date.now()) {
  const L = new Map();
  for (const src of [b, a]) for (const [k, e] of Object.entries(src || {})) if (e?.at && now - e.at <= (e.f ? 365 : 30) * DAY && !(L.get(k)?.at >= e.at)) L.set(k, e);
  const all = Object.fromEntries([...L].sort((x, y) => y[1].at - x[1].at).slice(0, MAX)), K = Object.keys(all);
  const lacks = (x) => K.some((k) => x?.[k]?.at !== all[k].at);
  return { all, local: lacks(a), up: lacks(b) };
}
/** Fahrten mit «Nein, stimmt so»: beide Listen, die letzten 50 */
export const mergeIds = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])].sort((x, y) => x - y).slice(-50);
