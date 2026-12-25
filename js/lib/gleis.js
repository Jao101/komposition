// Gleise und Verspätungsgründe in Deutschland (Edge Function «gleise», Deutsche Bahn) den Fahrten aus Transitous zuordnen.
// rows: [{ c, n: Zugnummer, l: Linie, a: Ankunft, b: Abfahrt }], a/b: { t: Soll in ms, p: Gleis, cp: neues Gleis, x: fällt aus, w: Grund }

/** Grob: liegt der Punkt in Deutschland oder nahe daran? Die Funktion prüft es genau. */
export const nearGermany = (lat, lon) => lat > 47.2 && lat < 55.1 && lon > 5.8 && lon < 15.1;

const num = (x) => { const m = /\d+/.exec(String(x ?? "")); return m ? String(+m[0]) : ""; };
/** Halt des Zuges in rows: gleiche Zugnummer, Soll-Zeit ± 5 Min. (kind: "a" Ankunft, "b" Abfahrt). null, wenn nicht eindeutig. */
export function findRow(rows, no, t, kind = "b") {
  const n = num(no); if (!n || !Number.isFinite(t)) return null;
  const L = (rows || []).filter((r) => r.n === n).map((r) => r[kind] || r[kind === "a" ? "b" : "a"]).filter((s) => s && Math.abs(s.t - t) <= 5 * 6e4);
  const G = L.filter((s) => s.p || s.cp), A = G.length ? G : L;
  return A.length && new Set(A.map((s) => s.cp || s.p || "")).size === 1 ? A[0] : null;
}
/** Gleis für die Anzeige: { pl, plan (nur bei Gleiswechsel) } oder null */
export const trackOf = (s) => (s?.cp ? { pl: s.cp, plan: s.p || null } : s?.p ? { pl: s.p, plan: null } : null);

/** Abfahrtstafel ergänzen: fehlendes Gleis, Gleiswechsel. → true, wenn sich etwas geändert hat */
export function fillBoard(board, rows) {
  let n = 0;
  for (const j of board || []) {
    const s = j.stop, k = s && trackOf(findRow(rows, j.trainNumber, Date.parse(s.departure)));
    if (!k || (s.platform && !k.plan)) continue; // schon da und kein Wechsel: so lassen
    if (s.platform === k.pl && (s.platformPlan ?? null) === k.plan) continue;
    s.platform = k.pl; s.platformPlan = k.plan; n++;
  }
  return n > 0;
}

/** Welche Halte einer laufenden Fahrt nachschauen? Einstieg (bis zur Abfahrt), nächster Halt und Ziel. */
export function watchStops(stops, t, now = Date.now(), delay = 0) {
  const S = stops || [], last = S.length - 1, late = delay * 6e4, out = new Set();
  if (last < 1) return [];
  if (now < Date.parse(t.dep) + late) out.add(0);
  else { const k = S.findIndex((s, i) => i > 0 && s.t && Date.parse(s.t) + late > now); if (k > 0) out.add(k); }
  out.add(last);
  return [...out].filter((i) => S[i].c && nearGermany(S[i].c[0], S[i].c[1]));
}
/** Live-Zeilen einer Fahrt ergänzen. hits: [[Halt, Halt aus rows]]. → { rows, why } */
export function fillLive(live, hits) {
  const rows = live.map((r) => ({ ...r }));
  let why = "";
  for (const [i, s] of hits) {
    const k = trackOf(s); if (!s || !rows[i]) continue;
    if (k && (k.plan || !rows[i].pl)) { rows[i].pl = k.pl; rows[i].plPlan = k.plan; }
    if (s.w && !why) why = s.w;
  }
  return { rows, why };
}
