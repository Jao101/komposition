// Gleis, Gleiswechsel und Verspätungsgrund in Deutschland nachladen. Alles freiwillig: Klappt es nicht, bleibt die Anzeige von Transitous.
import { gleise } from "./api.js";
import { nearGermany, findRow, fillBoard, watchStops, fillLive } from "./lib/gleis.js";

const store = new Map(); // Ort und Stunde → { at, rows, p }
let off = 0;             // nicht eingerichtet oder gestört: bis dahin nicht mehr fragen
const keyOf = (c, t, h) => `${c[0].toFixed(4)},${c[1].toFixed(4)}|${Math.floor(t / 36e5)}|${h}`;
const known = (c, t, h) => store.get(keyOf(c, t, h))?.rows || null;
function rowsAt(c, t, h = 1) {
  const now = Date.now(), k = keyOf(c, t, h), s = store.get(k);
  const soon = (e) => Promise.race([e.p, new Promise((res) => setTimeout(() => res(e.rows), 4000))]); // nie lange auf die Bahn warten
  if (s?.p) return soon(s);
  if (s && now - s.at < 55e3) return Promise.resolve(s.rows);
  if (now < off || t < now - 10 * 36e5 || t > now + 18 * 36e5) return Promise.resolve(s?.rows || null);
  if (store.size > 60) store.clear();
  const e = { at: now, rows: s?.rows || null };
  e.p = gleise(`${c[0].toFixed(5)},${c[1].toFixed(5)}`, new Date(t).toISOString(), h).then((r) => { if (r?.off) off = Date.now() + 30 * 6e4; e.rows = r?.rows || []; return e.rows; })
    .catch(() => { off = Date.now() + 10 * 6e4; return e.rows; }).finally(() => { e.p = null; });
  store.set(k, e);
  return soon(e);
}

// Halte der Tafel: jede Abfahrt gehört zu ihrem Halt (at) oder zum gewählten
const groups = (board, st) => {
  const M = new Map();
  for (const j of board || []) {
    const c = (j.at || st)?.coordinate, t = Date.parse(j.stop?.departure);
    if (!j.tr || !j.trainNumber || c?.x == null || !Number.isFinite(t) || !nearGermany(c.x, c.y)) continue;
    const k = `${c.x},${c.y}`; if (!M.has(k)) M.set(k, { c: [c.x, c.y], t, L: [] });
    const g = M.get(k); g.t = Math.min(g.t, t); g.L.push(j);
  }
  return [...M.values()];
};
/** Sofort eintragen, was schon geladen ist (damit beim Erneuern nichts flackert). */
export function tracksNow(board, st) { for (const g of groups(board, st)) fillBoard(g.L, known(g.c, g.t, 2)); }
/** Tafel ergänzen. → true, wenn sich etwas geändert hat */
export async function boardTracks(board, st) {
  const R = await Promise.all(groups(board, st).slice(0, 2).map(async (g) => fillBoard(g.L, await rowsAt(g.c, g.t, 2))));
  return R.some(Boolean);
}
/** Laufende Fahrt ergänzen. rows: Live-Zeilen pro Halt. → { rows, why } */
export async function liveTracks(t, rows, delay = 0) {
  const S0 = t.stops || [], last = S0.length - 1;
  const hits = await Promise.all(watchStops(S0, t, Date.now(), delay).map(async (i) => {
    const at = Date.parse(i ? S0[i].t || (i === last ? t.arr : "") : t.dep); if (!Number.isFinite(at)) return [i, null];
    return [i, findRow(await rowsAt(S0[i].c, at), t.train, at, i ? "a" : "b")];
  }));
  return fillLive(rows, hits);
}
