// Bausteine, die mehrere Seiten brauchen
import { hue, initials, hm, zurichDate, dateShort, localInput } from "../../../js/lib/format.js";
import { sectorBand } from "../../../js/lib/coaches.js";
import { carIcons, clsText, FZ_ICON } from "../../../js/views/formation.js";
import { activePlan, ms, prevTrip } from "../../../js/lib/plans.js";
import { myPlans } from "../../../js/plans.js";
import { lineClass, lineText } from "../../../js/ui.js";
export const badge = (t) => ({ t: lineText(t), k: lineClass(t) });
export const av = (name, uid = "") => ({ i: initials(name), h: hue(name), u: uid });
/** Textstück: s = Stil (b fett, m grau, bad, ok) */
export const tx = (t, s = "") => ({ t: String(t), s });
/** Wagenreihung als Kästchen (Masse wie trainStrip in js/views/formation.js, 2.6 px pro Meter) */
const PX = 2.6;
export function stripData(L, { mine = null, sel = null, short = () => false, part = () => "" } = {}) {
  const P = []; for (const c of L) { const to = part(c) || "", w = Math.round(c.len * PX) + (c.gapLeft ? 6 : 0), l = P.at(-1); if (l && l.to === to) l.w += w; else P.push({ to, w }); }
  const front = L.dir === "right" ? L.length - 1 : L.dir === "left" ? 0 : -1, keys = [...new Set(L.flatMap(carIcons))];
  return {
    dir: L.dir || "", to: P.some((x) => x.to) ? P : [], band: sectorBand(L).map((b) => ({ t: b.s, w: Math.round(b.len * PX) })),
    cars: L.map((c, i) => { const ic = carIcons(c); return { pos: c.pos, w: Math.round(c.len * PX) - 2, t: c.kind === "lok" ? "Lok" : c.cls === "WR" ? "" : c.closed ? "zu" : c.nr || c.cls || "", small: c.nr && c.kind !== "lok" && c.cls && c.cls !== "WR" ? `${c.cls}. Kl.` : "", wr: c.cls === "WR", first: c.cls === "1" || c.cls === "1/2", lok: c.kind === "lok",
      front: i === front, me: c === mine, sel: c === sel, closed: !!c.closed, gap: !!c.gapLeft, short: !!short(c), icons: ic.filter((k) => !(k === "dining" && c.cls === "WR")),
      label: `${c.nr ? `Wagen ${c.nr}, ` : ""}${clsText(c)}, Sektor ${c.sector || "unbekannt"}${ic.length ? ", " + ic.map((k) => FZ_ICON[k][0]).join(", ") : ""}${c.closed ? ", geschlossen" : ""}${c === mine ? ", dein Wagen" : ""}` }; }),
    legend: [mine && { k: "me", t: "Dein Wagen" }, L.some((c) => c.cls === "1" || c.cls === "1/2") && { k: "cls1", t: "1. Klasse" }, ...keys.map((k) => ({ k, t: FZ_ICON[k][0] }))].filter(Boolean),
  };
}
/** Gespeicherte Reise: nächster Zug (wie planCard in js/views/plan.js) */
export function planData(now = Date.now()) {
  const a = activePlan(myPlans(), now); if (!a) return null;
  const { plan, i, leg, soon } = a, n = plan.legs.length, dep = ms(leg.dep), day = (t) => (zurichDate(t) === zurichDate(now) ? "heute" : zurichDate(t) === zurichDate(now + 864e5) ? "morgen" : dateShort(new Date(t).toISOString()));
  const m = Math.round((dep - now) / 6e4), rel = m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`;
  return { id: plan.id, i, to: plan.to_station, nr: n > 1 ? `Zug ${i + 1} von ${n}` : "", badge: badge(leg), t: `${hm(dep)} ab ${leg.from.n}`, pl: leg.pl ? `· Gleis ${leg.pl}` : "", sub: `nach ${leg.to.n} · an ${hm(ms(leg.arr))}`, soon: !!soon, wait: `Abfahrt ${day(dep) === "heute" ? rel : `${day(dep)} ${hm(dep)}`} · Einchecken geht ab 60 Minuten vorher` };
}
/** «Einchecken» beim nächsten Zug der Reise: Abschnitt für den Check-in oder null */
export function planPre(id, i) { const p = myPlans().find((x) => x.id === id), leg = p?.legs[i]; return leg ? { st: leg.from.n, when: localInput(ms(leg.dep) - 5 * 6e4), leg, plan: id, i, prev: prevTrip(p, i) } : null; }
