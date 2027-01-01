// Feed und Rangliste: gleiche Auswahl und Texte wie js/views/feed.js und js/views/cards.js, als Daten statt HTML
import { S, mine } from "../../../js/store.js";
import { uniq } from "../../../js/lib/util.js";
import { hm, num, arrTz, depTz, lineNo, ago, dateShort, duration, minutes, earlyOf } from "../../../js/lib/format.js";
import { followingIds } from "../../../js/follows.js";
import { nummerSuchen } from "../../../js/nummer.js";
import { isActive, ebenDa, progressOf, refreshDelay, saveRealDelay, liveState } from "../../../js/live.js";
import { livePositions } from "../../../js/locshare.js";
import { vehicleWord, groupRides, groupMain, ridesWith } from "../../../js/lib/together.js";
import { tagsOf } from "../../../js/lib/tags.js";
import { sxList, sxNow, sxLoad, sxReady } from "../../../js/sx.js";
import { sxForTrip, sxAtStop, frequentStops } from "../../../js/lib/sx.js";
import { toggleLike, herz } from "../../../js/views/cards.js";
import { pct } from "../../../js/lib/netz.js";
import { netRanking } from "../../../js/netz.js";
import { sb } from "../../../js/api.js";
import { vtype } from "../../../js/ui.js";
import { badge, av, tx } from "./teile.js";

let locs = [], locsAt = 0;
const gpsOf = (t) => { const r = locs.find((x) => x.trip_id === t.id); return r ? { lat: r.lat, lon: r.lon, acc: r.acc, at: Date.parse(r.updated_at), v: r.v } : null; };
const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : `in ${m} Min.`; };
function stateText(t, p, now, short = false) {
  const S0 = t.stops || [], z = (i) => S0[i]?.z || (i === S0.length - 1 ? arrTz(t) : undefined);
  if (p.status === "before") return [tx(`Abfahrt ${hm(p.eta[0], z(0))} `), tx(`(${inMin(p.eta[0], now)})`, "m"), ...(p.platforms[0] ? [tx(` · Gleis ${p.platforms[0]}`)] : [])];
  if (p.status === "arrived") return [tx("Angekommen in "), tx(t.to_station, "b")];
  const ns = S0[p.next], eta = p.eta[p.next]; if (!ns) return [tx("Unterwegs")];
  return [...(short ? [] : [tx("Nächster Halt ")]), tx(ns.n, "b"), ...(Number.isFinite(eta) ? [tx(` ${hm(eta, z(p.next))}${short ? "" : " "}`), ...(short ? [] : [tx(`(${inMin(eta, now)})`, "m")])] : []), ...(!short && p.platforms[p.next] ? [tx(` · Gleis ${p.platforms[p.next]}`)] : [])];
}
function alertLine(p, sx) {
  const i = p.status === "before" ? 0 : p.next, chg = p.platforms[i] && p.platformPlan[i] && p.platformPlan[i] !== p.platforms[i];
  const M = [...new Set([...(p.info?.situations || []).map((m) => m.summary), ...sx.map((x) => x.title)].filter(Boolean))];
  return [p.info?.cancelled && "Zug fällt aus", p.gone[i] && "Nächster Halt fällt aus", chg && `Gleisänderung: neu Gleis ${p.platforms[i]}`, M.length && (M.length > 1 ? `${M[0]} und ${M.length - 1} weitere` : M[0])].filter(Boolean).join(" · ");
}
function sxRow() {
  if (!sxReady()) return null;
  const L = sxList(), my = frequentStops(mine(), 2).slice(0, 20), top = L.filter((x) => !x.lift && !x.resolved && my.some((n) => sxAtStop([x], { n }).length));
  return top.length ? { mine: true, text: top[0].title, side: `${top.length > 1 ? `+${top.length - 1} ` : ""}›` } : { mine: false, text: "Störungen im öV", side: `${L.filter((x) => !x.resolved && !x.lift).length} aktuell ›` };
}
const lateOf = (t, arr) => Math.round((arr - +new Date(t.arr)) / 6e4) || 0;
function live(now) {
  const act = S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private)); const d = ebenDa(S.trips, now), da = d && { id: d.id, t: `Angekommen in ${d.to_station}` }; if (!act.length) return { mine: null, da, others: [], n: 0 };
  const G = groupRides(act, S.me.id), myG = G.find((g) => g.some((t) => t.user_id === S.me.id)), others = G.filter((g) => g !== myG);
  const card = (g) => {
    const t = groupMain(g, S.me.id), p = progressOf(t, now, gpsOf(t)), arr = p.eta.at(-1), mates = uniq(g.filter((o) => o !== t).map((o) => o.rider));
    return { id: t.id, src: p.src === "gps" ? "GPS" : "Fahrplan", badge: badge(t), route: `${t.from_station} → ${t.to_station}`, f: p.f, state: stateText(t, p, now), alert: alertLine(p, sxReady() ? sxForTrip(sxNow(), t, lineNo(t)).filter((x) => !x.lift) : []), arr: hm(arr, arrTz(t)), late: lateOf(t, arr), plan: lateOf(t, arr) <= 0 && liveState(t.id) !== "ok", mates: mates.length ? `du und ${mates.join(", ")} im selben ${vehicleWord(t)}` : "" };
  };
  const row = (g) => { const t = g[0], p = progressOf(t, now, gpsOf(t)); return { id: t.id, herz: g.length === 1 && !t.wait ? herz(t) : null, av: g.slice(0, 3).map((o) => av(o.rider, o.user_id)), names: g.map((o) => o.rider).join(" · "), gps: p.src === "gps", late: Math.max(0, lateOf(t, p.eta.at(-1))), badge: badge(t), route: `${t.from_station} → ${t.to_station}`, f: p.f, state: [...stateText(t, p, now, true), tx(` · an ${hm(p.eta.at(-1), arrTz(t))}`)] }; };
  return { mine: myG ? card(myG) : null, da, others: others.map(row), n: others.reduce((n, g) => n + g.length, 0) };
}
/** Eine Fahrt als Karte (wie tripCard) */
export function card(t, { showUser = true, group = null } = {}) {
  const L = S.likes.filter((l) => l.trip_id === t.id), C = S.comments.filter((c) => c.trip_id === t.id), who = t.rider || S.name, others = group ? group.filter((o) => o !== t) : [];
  const mates = group ? [] : uniq(ridesWith(t, S.trips).map((o) => o.rider).filter(Boolean)), times = !!(t.dep && t.arr), min = minutes(t), nrs = t.vehicle_numbers || [];
  const tags = [t.km ? { t: `${num(t.km)} km${times ? ` · ${duration(min)}` : ""}` } : times ? { t: duration(min) } : null, nrs.length ? { t: nrs[0], v: /^\d{3} \d{3}$/.test(nrs[0]) ? nrs[0] : "", more: nrs.length > 1 ? `+${nrs.length - 1}` : "" } : null, ...tagsOf(t).map((g) => ({ t: "#" + g }))].filter(Boolean).slice(0, 3);
  return {
    id: t.id, av: showUser ? [t, ...others].slice(0, 3).map((o) => av(o.rider || who, o.user_id)) : [], title: showUser ? [who, ...others.map((o) => o.rider || "?")].join(" · ") : dateShort(t.traveled_on),
    grey: [showUser && dateShort(t.traveled_on), ago(t.created_at), t.is_private && "privat", t.operator ? t.operator.replace(/-.*/, "") : "", vtype(t)].filter(Boolean).join(" · "), badge: badge(t),
    from: t.from_station, to: t.to_station, dep: times ? hm(t.dep, depTz(t)) : "", arr: times ? hm(t.arr, arrTz(t)) : "", late: t.delay_min > 0 ? t.delay_min : 0, early: times ? earlyOf(t, others) : 0, note: t.note || "",
    mates: mates.length ? `mit ${mates.join(", ")} im selben ${vehicleWord(t)}` : "",
    with: others.length ? { list: others.map((o) => ({ id: o.id, t: `${o.rider}${o.from_station !== t.from_station || o.to_station !== t.to_station ? ` (${o.from_station} → ${o.to_station})` : ""}${o.delay_min > 0 ? ` +${o.delay_min}'` : ""}` })), end: ` im selben ${vehicleWord(t)}` } : null,
    wait: !!t.wait, tags, likes: L.length, liked: L.some((l) => l.user_id === S.me.id), comments: C.length,
  };
}
/** Laufende Fahrten und Störungen: wird im Feed alle 2 s neu gerechnet, darum getrennt vom Rest */
export const livePart = ({ now = Date.now() }) => ({ sx: sxRow(), ...live(now) });
export function feedPage({ scope = "alle", shown = 20 }) {
  let T = S.trips; if (scope === "meine") T = mine();
  if (scope === "folge" && S.followsOk) { const f = followingIds(); T = T.filter((t) => t.user_id === S.me.id || f.has(t.user_id)); }
  const G = S.loaded ? groupRides(T, S.me.id, shown + 1) : [];
  return { loaded: S.loaded, follows: S.followsOk, followNone: scope === "folge" && S.loaded && !followingIds().size, more: G.length > shown,
    cards: G.slice(0, shown).map((g) => { const m = groupMain(g, S.me.id); return card(m, g.length > 1 ? { group: [m, ...g.filter((o) => o !== m)] } : {}); }) };
}

let netR = null;
export function rankPage({ period = 30 }) {
  if (period === "netz") return { period, net: netR === "err" ? null : (netR || []).map((x) => ({ id: x.id, av: av(x.r, x.id), name: x.r, sub: `${num(x.km)} km${x.full ? ` · ${x.full} ${x.full === 1 ? "Kanton" : "Kantone"} komplett` : ""}`, val: pct(x.part, 1), f: x.part })), busy: !netR };
  const min = period ? Date.now() - period * 864e5 : 0, m = {};
  S.trips.filter((t) => !t.is_private && +new Date(t.traveled_on) >= min).forEach((t) => { const x = (m[t.user_id] ||= { id: t.user_id, r: t.rider || "?", p: 0, km: 0, n: 0 }); x.p += t.points || 0; x.km += t.km; x.n++; });
  const R = Object.values(m).sort((a, b) => b.p - a.p), top = R[0]?.p || 1;
  return { period, rows: R.map((x) => ({ id: x.id, av: av(x.r, x.id), name: x.r, sub: `${x.n} ${x.n === 1 ? "Fahrt" : "Fahrten"} · ${num(x.km)} km`, val: `${x.p} P.`, f: x.p / top })) };
}
let woke = false; document.addEventListener("visibilitychange", () => { if (!document.hidden) woke = true; });
export const feedActions = {
  async like({ id }) { await toggleLike(id); return {}; },
  /** Solange der Feed offen ist: Verspätungen, Standorte und Störungen nachladen (js/views/feed.js: liveTick) */
  async tick() {
    if (!S.me) return {};
    const act = S.trips.filter((t) => isActive(t) && (t.user_id === S.me.id || !t.is_private)), redraw = () => __host.emit("change", "");
    const gap = woke ? 3e3 : undefined; if (woke) { woke = false; locsAt = 0; } // Bildschirm wieder an: sofort aktuell
    act.forEach((t) => refreshDelay(t, redraw, gap));
    const now = Date.now(); S.trips.filter((t) => t.user_id === S.me.id && !t.details?.rt && t.arr && !isActive(t, now) && now > +new Date(t.dep) && now - new Date(t.arr) < 36e5).forEach((t) => { refreshDelay(t, () => saveRealDelay(t)); saveRealDelay(t); });
    nummerSuchen().then((neu) => neu && redraw());
    if (act.length && now - locsAt > 14e3) { locsAt = now; locs = await livePositions().catch(() => []); }
    const was = sxReady() && sxList(); await sxLoad(); if (sxList() !== was) redraw();
    return {};
  },
  async net() { netR = await netRanking().catch(() => (Array.isArray(netR) ? netR : "err")); return {}; },
  async makeInvite() { const { data, error } = await sb.rpc("create_invite"); if (error) throw error; return { url: `${location.origin}${location.pathname}?einladung=${data}` }; },
};
