// Gespeicherte Reisen live: Verspätung, Gleis, Ausfall und Wagenreihung zu jedem Zug holen. Ohne Oberfläche; gebraucht von js/views/plan.js, js/views/reise.js und der nativen App.
import { S } from "./store.js";
import { stationboard, ojpLive, formation } from "./api.js";
import { umData, umLoad } from "./umsteig.js";
import { liveStops, liveInfo, delayOf, refreshDelay, liveChecked } from "./live.js";
import { hm, duration, localInput, zurichDate } from "./lib/format.js";
import { ms, matchLeg, upcoming, changeText } from "./lib/plans.js";
import { planStatus, legName } from "./lib/planlive.js";
import { normName } from "./lib/transitous.js";
import { modeOf } from "./lib/modes.js";
import { evuTry, realNo } from "./lib/types.js";
import { coachLayout, sectorOrder, sectorSpan } from "./lib/coaches.js";
import { stripSummary } from "./views/formation.js";
import { myPlans, gone } from "./plans.js";
import { dayText } from "./reiseseite.js";

const AHEAD = 2 * 36e5, GAP = 55e3, OLD = 10 * 6e4; // so früh vor der Abfahrt; höchstens jede Minute; ältere Angaben gelten nicht mehr
const got = new Map(), key = (l) => `${l.from.id || l.from.n}|${ms(l.dep)}|${l.name}`; // Zug → { at: gefragt, ok: beantwortet, ref, v }
const late = (plan, est) => (plan && est ? Math.max(0, Math.floor(Date.parse(est) / 6e4) - Math.floor(Date.parse(plan) / 6e4)) : null);
const num = (x) => (Number.isFinite(+x) && x !== null && x !== "" ? Math.max(0, +x) : null);
const tripOf = (l) => (l.trip > 0 && (S.trips || []).find((t) => t.id === l.trip && normName(t.to_station) === normName(l.to.n))) || null;

/** Angaben eines Zuges: aus der eingecheckten Fahrt, sonst aus der eigenen Abfrage; null = keine */
function legLive(l, now) {
  const t = tripOf(l);
  if (t) { const A = liveStops[t.id]?.[0], B = liveStops[t.id]?.at(-1), done = ms(l.arr) < now; return liveChecked(t.id) || done ? { x: !!liveInfo[t.id]?.cancelled, d: A?.dd ?? A?.d ?? 0, da: delayOf(t), pl: A?.pl || "", was: A?.plPlan || "", plArr: B?.pl || "" } : null; }
  const g = got.get(key(l)); return g?.v && now - g.ok < OLD ? g.v : null;
}
async function ask(l, g) {
  if (g.ref) {
    const L = await ojpLive(g.ref.j, g.ref.d), C = L?.calls || [], a = C.findIndex((c) => normName(c.name) === normName(l.from.n)), A = C[a], B = C.find((c, i) => i > a && normName(c.name) === normName(l.to.n));
    if (A) return { x: !!(L.cancelled || A.notServiced || B?.notServiced), d: late(A.dep, A.depEst), da: late(B?.arr, B?.arrEst), pl: A.quay || "", was: A.quayPlan || "", plArr: B?.quay || "" };
  }
  const j = matchLeg(await stationboard(l.from.id, localInput(ms(l.dep)), "all"), l), P = (j?.passList || []).slice(1), B = P.find((p) => normName(p.station?.name) === normName(l.to.n));
  if (!j || (P.length && !B)) return null; // lieber keine Angabe als die eines anderen Zuges
  g.ref = j.ojp?.j ? { j: j.ojp.j, d: j.ojp.d } : null;
  return { x: !!j.cancelled, d: num(j.stop?.delay), da: num(B?.delay), pl: j.stop?.platform || "", was: j.stop?.platformPlan || "", plArr: B?.platform || "" };
}
/** Live-Daten einer Reise holen, wo es Zeit dafür ist. draw(): es gibt etwas Neues */
export function planLoad(p, draw, now = Date.now()) {
  umLoad().then((neu) => neu && draw());
  if (navigator.onLine === false) return;
  for (const l of p?.legs || []) {
    const t = tripOf(l), g = got.get(key(l)) || { at: 0, ok: 0, ref: null, v: null };
    if (ms(l.dep) > now + AHEAD || now > ms(l.arr) + ((t ? delayOf(t) : g.v?.da) || 0) * 6e4 + 6e4) continue;
    if (t) { refreshDelay(t, draw); continue; }
    if (!l.from.id || now - g.at < GAP) continue;
    g.at = now; got.set(key(l), g);
    ask(l, g).then((v) => { g.ok = Date.now(); const neu = JSON.stringify(v) !== JSON.stringify(g.v); g.v = v; if (neu) draw(); }, () => {});
  }
}
/** Für die Liste: die nächsten Reisen */
export const plansLoad = (draw, now = Date.now()) => upcoming(myPlans(), now).filter((p) => ms(p.dep) < now + AHEAD).slice(0, 3).forEach((p) => planLoad(p, draw, now));
const status = (p, now) => planStatus(p, p.legs.map((l) => legLive(l, now)), umData(), now);

// ---- Wagenreihung am Einstieg: am Reisetag, für Züge mit Formationsdaten ----
const cars = new Map(); // «Zugnummer|Tag» → { s: busy|ok|none|fail, raw, at }
const carKey = (l) => { const no = realNo({ name: l.name }); return no && modeOf(l.category) === "rail" && evuTry(l.operator).length ? `${no}|${zurichDate(ms(l.dep))}` : ""; };
export async function carsLoad(p, draw, now = Date.now()) {
  if (navigator.onLine === false) return;
  for (const l of p?.legs || []) {
    const k = carKey(l), old = cars.get(k); if (!k || ms(l.dep) < now - 6e5 || zurichDate(ms(l.dep)) !== zurichDate(now) || (old && !(old.s === "fail" && now - old.at > 6e4))) continue;
    const c = { s: "busy", raw: null, at: now }, [train, date] = k.split("|"); cars.set(k, c);
    for (const evu of evuTry(l.operator)) {
      try { const r = await formation({ evu, date, train }); if (r.units.length || r.coaches) { c.raw = r.raw; c.stand = r.at || 0; c.s = "ok"; break; } c.s = "none"; } catch (e) { c.s = /HTTP 502/.test(e?.message) ? "none" : "fail"; } // 502: für diesen Zug gibt es keine Formation
    }
    if (c.s === "ok") draw();
  }
}
/** { L: Wagen in Perron-Reihenfolge, sum: Kurztexte, warn, short(c) } oder null */
function carsOf(l) {
  const c = cars.get(carKey(l)); if (c?.s !== "ok") return null;
  const L = sectorOrder(coachLayout(c.raw, { n: l.from.n, id: l.from.id }, { dest: { n: l.to.n, id: l.to.id } })); if (L.length < 2 || !L.some((x) => x.sector)) return null;
  const W = L.filter((x) => x.kind !== "lok"), reach = W.filter((x) => x.reaches), cut = reach.length && W.some((x) => x.reaches === false);
  return { L, sum: [...stripSummary(L), ...(c.stand ? [`Stand ${hm(c.stand)}`] : [])], warn: cut ? `Nicht alle Wagen fahren bis ${l.to.n}: Sektor ${sectorSpan(reach)} nehmen.` : "", short: (x) => !!cut && (x.reaches === false || x.endsHere) };
}

// ---- Daten zum Zeichnen ----
/** Gespeicherte Reisen nach Tag: [{ t: Heute|Morgen|Später, L: [{ p, id, t, sub, sum, legs, go: Index zum Einchecken oder -1 }] }] */
export function planGroups(now = Date.now()) {
  const G = [["Heute", []], ["Morgen", []], ["Später", []]];
  for (const p of upcoming(myPlans(), now)) {
    const s = status(p, now), day = dayText(ms(p.dep), now), dep = ms(p.dep), n = p.legs.filter((l) => l.trip).length, later = day !== "heute" && day !== "morgen" && dep > now;
    const sub = [`${later ? `${day} ` : ""}${hm(dep)}–${hm(ms(p.arr))}`, duration(Math.round((ms(p.arr) - dep) / 6e4)), changeText(p.legs), n && `${n}/${p.legs.length} eingecheckt`, p.auto && n < p.legs.length && "checkt selbst ein"].filter(Boolean).join(" · ");
    G[later ? 2 : day === "morgen" ? 1 : 0][1].push({ p, id: p.id, t: `${p.from_station} → ${p.to_station}`, sub, sum: s.sum, legs: p.legs, go: goOf(s, now) });
  }
  return G.filter(([, L]) => L.length).map(([t, L]) => ({ t, L }));
}
/** Abschnitt, der jetzt eingecheckt werden kann (ab 60 Minuten vor der Abfahrt), sonst -1 */
const goOf = (s, now) => { const i = s.legs.findIndex((x) => !x.l.trip && x.arr > now && !x.gone); return i >= 0 && s.legs[i].dep - now <= 36e5 ? i : -1; };
/** Eine Reise für ihre eigene Seite; null = gibt es nicht (mehr) */
export function planDetail(id, now = Date.now()) {
  const p = myPlans().find((x) => x.id === +id); if (!p) return null;
  const s = status(p, now), dep = ms(p.dep), go = goOf(s, now), bad = s.legs.findIndex((x, i) => x.st !== "done" && ((x.gone && !x.l.trip) || (s.legs[i + 1] && !s.legs[i + 1].l.trip && x.change?.s === "weg")));
  // Ersatz suchen: ab dem Zug, der ausfällt, oder ab dem Anschluss, der nicht klappt (wie die Mitteilung)
  const at = bad < 0 ? 0 : s.legs[bad].gone ? Math.max(now, s.legs[bad].dep) : s.legs[bad].arr + 12e4;
  return { id: p.id, p, title: `${p.from_station} → ${p.to_station}`, sub: `${dayText(dep, now)} ${hm(dep)}–${hm(ms(p.arr))} · ${duration(Math.round((ms(p.arr) - dep) / 6e4))} · ${changeText(p.legs)}`, sum: s.sum, edit: s.legs.some((x) => !x.l.trip && x.arr > now), auto: !!p.auto,
    swap: bad < 0 ? "" : `ersatz/${p.id}/${s.legs[bad].gone ? bad : bad + 1}/${Math.ceil(at / 6e4)}`,
    legs: s.legs.map((x, i) => ({ i, l: x.l, name: legName(x.l), st: x.st, trip: x.l.trip || null, go: i === go, dep: hm(ms(x.l.dep)), arr: hm(ms(x.l.arr)), d: x.d, da: x.da, from: x.l.from.n, to: x.l.to.n, pl: x.was, neu: x.neu, plArr: x.plArr, gone: x.gone,
      sub: [x.l.dir && `Richtung ${x.l.dir}`, duration(Math.round((ms(x.l.arr) - ms(x.l.dep)) / 6e4)).replace(/ /g, "\u00a0")].filter(Boolean).join(" · "), change: x.change?.t ? x.change : null, cars: x.st === "done" || x.st === "now" || x.gone ? null : carsOf(x.l) })) };
}
/** Schalter «Automatisch einchecken» */
export const AUTO = ["Automatisch einchecken", "Zur Abfahrt, auch wenn die App zu ist. In der Mitteilung kannst du es zurücknehmen."];
/** Wurde diese Reise eben ersetzt oder gelöscht? Dann ohne Meldung zur Liste. */
export const planGone = (id) => gone.has(+id);
