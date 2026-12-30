// Stand einer gespeicherten Reise: Zeiten mit Verspätung, Umsteigen, Kurztext für die Liste. Reine Funktionen, ohne Netz und ohne Oberfläche.
import { ms } from "./plans.js";
import { connStatus, needTrip } from "./connections.js";
import { lineLabel, duration } from "./format.js";
import { normName } from "./transitous.js";

export const legName = (l) => lineLabel({ category: l.category, train: l.line }) || "Zug";
const min = (n) => `${n} Min.`;

/** Umsteigen zwischen zwei Abschnitten. a, b: { l, dep, arr, d, da, gone, pl, plArr }. → { t, k } (k: "", "ok", "warn", "bad") */
function change(a, b, um) {
  const plan = Math.round((ms(b.l.dep) - ms(a.l.arr)) / 6e4), buf = Math.floor((b.dep - a.arr) / 6e4), here = normName(a.l.to.n) === normName(b.l.from.n), what = here ? "umsteigen" : `bis zur Abfahrt in ${b.l.from.n}`;
  if (!Number.isFinite(plan)) return { t: "", k: "" };
  if (a.gone || b.gone) return { t: `${min(plan)} ${what}`, k: "", s: "" };
  const need = needTrip(um, { to_station: a.l.to.n }, { from_station: b.l.from.n }, a.plArr, b.pl), s = connStatus(buf, plan, need);
  if (s === "weg") return { t: buf < 0 ? "Anschluss klappt wohl nicht" : `Nur ${min(buf)} ${what}, klappt wohl nicht`, k: "bad", s };
  if (s === "knapp") return { t: `Nur ${min(buf)} ${what}, wird knapp`, k: "warn", s };
  if (b.l.stay) return { t: `${buf < Math.min(b.l.stay, plan) ? "Nur noch " : ""}${duration(buf)} Aufenthalt in ${a.l.to.n}`, k: buf < Math.min(b.l.stay, plan) ? "warn" : "", s };
  return { t: `${min(buf)} ${what}, ${buf < need ? "eng, aber so geplant" : buf >= need + 4 ? "reicht gut" : "reicht"}`, k: "ok", s };
}

/**
 * plan: gespeicherte Reise; live[i]: { x: fällt aus, d: Verspätung ab, da: Verspätung an, pl, was: geplantes Gleis, plArr } oder null (keine Live-Daten).
 * → { legs: [{ l, st: done|now|next|open, dep, arr (ms, mit Verspätung), d, da, gone, pl, neu: neues Gleis, plArr, live, change }], next: Index oder -1, sum: { t, k } }
 */
export function planStatus(plan, live = [], um = null, now = Date.now()) {
  const L = plan.legs.map((l, i) => {
    const v = live[i] || null, d = v?.d || 0, da = v ? v.da ?? d : 0, neu = v?.pl && (v.was || l.pl) && v.pl !== (v.was || l.pl) ? v.pl : "";
    return { l, d, da, dep: ms(l.dep) + d * 6e4, arr: ms(l.arr) + da * 6e4, gone: !!v?.x, live: !!v, pl: v?.pl || l.pl || "", was: v?.was || l.pl || "", neu, plArr: v?.plArr || l.plArr || "", change: null, st: "open" };
  });
  const next = L.findIndex((x) => x.arr > now);
  L.forEach((x, i) => { x.st = next < 0 || i < next ? "done" : i > next ? "open" : x.dep <= now && !x.gone ? "now" : "next"; if (i + 1 < L.length) x.change = change(x, L[i + 1], um); });
  return { legs: L, next, sum: next < 0 ? { t: "angekommen", k: "" } : summary(L, next, now) };
}
function summary(L, next, now) {
  const R = L.slice(next), gone = R.find((x) => x.gone && x.dep > now - 6e5); if (gone) return { t: `${legName(gone.l)} fällt aus`, k: "bad" };
  for (const s of ["weg", "knapp"]) { const i = L.findIndex((x, k) => k >= next && x.change?.s === s && L[k + 1].dep > now); if (i >= 0) return { t: `Anschluss in ${L[i + 1].l.from.n} ${s === "weg" ? "klappt wohl nicht" : "wird knapp"}`, k: s === "weg" ? "bad" : "warn" }; }
  const neu = R.find((x) => x.neu && x.dep > now); if (neu) return { t: `${legName(neu.l)} fährt neu ab Gleis ${neu.neu}`, k: "warn" };
  const F = R[0], late = F.st === "now" ? F.da : F.d; if (late > 0) return { t: `${legName(F.l)} +${late}`, k: "warn" };
  return F.live ? { t: "pünktlich", k: "ok" } : { t: "", k: "" };
}
