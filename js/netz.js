// «Schweiz freifahren»: Netz laden (erst wenn gebraucht) und Fahrten auswerten
import { S, visibleTo } from "./store.js";
import { buildNet, coverCalm, counts, progress, discovered } from "./lib/netz.js";
import { modeOf } from "./lib/modes.js";
import { lineMark } from "./lib/sync.js";
import { marked, marksRev } from "./marken.js";

let netP = null;
/** Das Bahnnetz, einmal pro Start geladen (etwa 120 KB). */
export const loadNet = () => (netP ||= fetch("data/netz.json").then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(buildNet).catch((e) => { netP = null; throw e; }));

const KEY = (uid) => "komp-netz:" + uid;
const memo = new Map(); // Person -> { sig, st }: nur neu rechnen, wenn sich Fahrten oder Strecken geändert haben
const ridesOf = (uid, pub) => visibleTo(uid).filter((t) => !pub || !t.is_private);
const sigOf = (T) => T.reduce((n, t) => n + lineMark(t), 0) + ":" + T.map((t) => t.id).join();

/** Eigene Markierungen («früher gefahren») als Nummern der Stücke. Nur auf der eigenen Seite, nie in Rangliste und Bild. */
function marksOf(net, uid, pub) {
  const M = uid === S.me?.id && !pub ? marked() : []; if (!M.length) return null;
  net.byKey ||= new Map(net.segs.map((s, i) => [s.key, i])); return new Set(M.map((k) => net.byKey.get(k)).filter((i) => i !== undefined));
}
/** Stand einer Person. Eigene: alle Fahrten (auch private) und Markierungen, andere oder pub: nur öffentliche Fahrten. open: Zugfahrten, deren Strecke noch fehlt. */
export async function standOf(uid, pub = false) {
  const net = await loadNet(), T = ridesOf(uid, pub), rides = sigOf(T), sig = rides + (uid === S.me?.id && !pub ? "#" + marksRev() : ""), k = uid + (pub ? ":pub" : ""), m = memo.get(k);
  if (m?.sig === sig) return m.st;
  if (runs.get(k)?.sig === sig) return runs.get(k).p; // wird gerade gerechnet
  const p = calc(net, T, sig, rides, k, uid, pub).finally(() => { if (runs.get(k)?.p === p) runs.delete(k); }); runs.set(k, { sig, p }); return p;
}
const runs = new Map();
const fullOf = (p) => p.cantons.filter((c) => c.full).length;
async function calc(net, T, sig, rides, k, uid, pub) {
  const m = memo.get(k), seen = m?.rides === rides ? m.seen : await coverCalm(net, T), M = marksOf(net, uid, pub); // nur markiert: die Fahrten nicht nochmals rechnen
  const p = progress(net, seen, M), r = M ? progress(net, seen) : p, st = { net, ...p, full: fullOf(p), rec: { part: r.part, full: fullOf(r) }, open: T.filter((t) => modeOf(t.category) === "rail" && !counts(t)).length };
  memo.set(k, { sig, rides, seen, st });
  if (uid === S.me?.id && !pub) try { localStorage.setItem(KEY(uid), JSON.stringify({ part: st.part, full: st.full, rec: st.rec })); } catch { /* privat */ }
  return st;
}
/** Zuletzt gerechneter Stand { part, full, rec }, ohne etwas zu laden (eigener auch vom letzten Besuch), sonst null. rec: nur erfasste Fahrten, ohne Markierungen. */
export function lastStand(uid) {
  const m = memo.get(uid)?.st; if (m) return { part: m.part, full: m.full, rec: m.rec };
  if (uid !== S.me?.id) return null;
  try { const v = JSON.parse(localStorage.getItem(KEY(uid))); return typeof v === "number" ? { part: v, full: 0 } : Number.isFinite(v?.part) ? v : null; } catch { return null; }
}
/** Stand für die Abzeichen: nur erfasste Fahrten */
export const lastRidden = (uid) => { const s = lastStand(uid); return s?.rec || s; };

/** Rangliste: Anteil aller Personen, nur öffentliche Fahrten. */
export async function netRanking() {
  await loadNet();
  const who = new Map(); for (const t of S.trips) if (!t.is_private && !who.has(t.user_id)) who.set(t.user_id, t.rider || "?");
  const R = []; for (const [id, r] of who) { const s = await standOf(id, true); if (s.km > 0) R.push({ id, r, km: s.km, part: s.part, full: s.full, total: s.total }); }
  return R.sort((a, b) => b.part - a.part);
}

/** Neue km und Kantone einer Fahrt (siehe discovered). Lädt das Netz nur, wenn die Fahrt zählt. */
export async function newOn(t) {
  if (!t || !counts(t)) return null;
  const net = await loadNet(), T = visibleTo(t.user_id), i = T.findIndex((x) => x.id === t.id);
  return i < 0 ? null : discovered(net, T, t.id, await coverCalm(net, T.slice(i + 1)), marksOf(net, t.user_id, false));
}
