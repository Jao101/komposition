// Reisen: Suche, Preise und Texte aus js/reiseseite.js (wie die Website), hier als Daten zum Zeichnen.
import { S, emit, on } from "../../../js/store.js";
import { hm } from "../../../js/lib/format.js";
import { upcoming, ms } from "../../../js/lib/plans.js";
import { toast, confirmSheet } from "../../../js/ui.js";
import { myPlans, deletePlan } from "../../../js/plans.js";
import { planBack, planShareText, planEvent, planLink, q, prices, recent, searchPlan, priceText, connRow, savedSub, saveHit, moreHits, checkHit, nearFrom, PRICE_NOTE } from "../../../js/reiseseite.js";
import { badge, planData } from "./teile.js";
import { aboData } from "./kosten.js";

const leg = (l, mid = [], v = null) => ({ gone: !!v?.x, neu: v?.pl && v.was && v.pl !== v.was ? v.pl : "", badge: badge(l), dep: hm(ms(l.dep)), from: l.from.n, pl: l.pl || "", arr: hm(ms(l.arr)), to: l.to.n, plArr: l.plArr || "", dir: l.dir || "", done: !!l.trip, mid: mid.map((p) => ({ n: p.station.name, an: p.arrival ? hm(p.arrival) : "", ab: p.departure ? hm(p.departure) : "" })) });
export const planPage = () => ({
  ok: !!S.plansOk, plan: planData(), from: q.from, to: q.to, via: q.via, date: q.date, time: q.time, arr: q.arr, recent: recent(), busy: q.busy, err: q.err, more: q.more, end1: !!q.end[-1], end2: !!q.end[1], note: PRICE_NOTE, fill: q.fill, shared: q.shared, swap: q.swap ? { t: q.swap.text, sub: `Die gewählte Verbindung ersetzt deine Reise ab ${q.swap.from}.` } : null, abo: aboData(),
  res: q.res ? q.res.map((c, k) => { const x = connRow(c); return x && { k, t: x.t, dep: x.dep, arr: x.arr, d1: x.late.dep, d2: x.late.arr, warn: x.warn, bad: x.bad, sub: x.sub, badges: x.legs.map(badge), price: priceText(k), open: q.open === k, legs: q.open === k ? x.legs.map((l, i) => leg(l, x.mid[i], x.live[i])) : [] }; }).filter(Boolean) : null,
  saved: upcoming(myPlans()).map((p) => ({ id: p.id, t: `${p.from_station} → ${p.to_station}`, sub: savedSub(p), legs: p.legs.map((l) => leg(l)) })),
});
const WEB = "https://jao101.github.io/komposition/";
// ---- Widget «Nächste Reise»: offene Züge an die App melden (Widget.kt) ----
let told = null;
const tellPlans = (L) => { const s = JSON.stringify(L); if (s !== told) { told = s; __host.emit("plans", s); } };
/** Nach dem Start aufrufen; meldet jede Änderung. Vor der Anmeldung nichts: sonst wäre das Widget nach jedem Start kurz leer. */
export function startWidget() {
  on(() => { if (S.me && S.name && S.plansOk && S.plansUid === S.me.id) tellPlans(upcoming(myPlans()).flatMap((p) => p.legs.flatMap((l, i) => (l.trip ? [] : [{ id: p.id, i, dep: ms(l.dep), arr: ms(l.arr), from: l.from.n, st: l.from.id || "", to: l.to.n, line: badge(l).t || "Zug", nr: l.name || "", pl: l.pl || "" }])))); });
}
export const clearWidget = () => tellPlans([]);
export const planActions = {
  async plSearch({ from, to, via, date, time, arr }) { Object.assign(q, { from: from.trim(), to: to.trim(), via: (via || "").trim(), date, time, arr }); const msg = await searchPlan(emit, emit); return { msg, from: q.from, to: q.to, via: q.via }; },
  async plOpen({ k }) { q.open = q.open === k ? -1 : k; emit(); if (q.open >= 0) checkHit(k, emit); return {}; },
  async plMore({ dir }) { const msg = await moreHits(dir, emit, emit); if (msg) toast(msg); return {}; },
  /** Link aus einer Mitteilung («einchecken/7/0», «ersatz/7/1/29806123») oder geteilte Reise («geteilt/8503110/8507000/29806123/19550-722»): go = Seite danach */
  async plLink({ link }) {
    const r = await planLink(...link.split("/")); if (r.msg) toast(r.msg);
    if (r.pre) sessionStorage.setItem("komp-ck", JSON.stringify(r.pre)); if (r.swap) searchPlan(emit, emit); if (r.shared) { prices(emit); checkHit(0, emit); emit(); }
    return { go: r.pre ? "#/checkin/" + encodeURIComponent(r.pre.st) : "" };
  },
  async plKeep() { q.swap = null; q.res = null; emit(); return {}; },
  async plOther() { q.shared = null; q.res = null; emit(); return {}; },
  async plBack({ id }) { if (planBack(id)) emit(); return {}; },
  async plShare({ id }) { const p = myPlans().find((x) => x.id === id); return p ? { text: planShareText(p, WEB) } : {}; },
  async plCal({ id }) { const p = myPlans().find((x) => x.id === id); return p ? planEvent(p, WEB) : {}; },
  async plNear({ auto }) { return nearFrom(!!auto); },
  async plSave({ k }) { try { toast(await saveHit(k)); } catch (e) { toast("Nicht gespeichert: " + (e.message || "Fehler")); } emit(); return {}; },
  async plDelete({ id }) { if (!(await confirmSheet("Reise löschen?", "Deine Fahrten bleiben.", "Löschen"))) return {}; try { await deletePlan(id); } catch (e) { toast("Nicht gelöscht: " + (e.message || "Fehler")); } return {}; },
};
