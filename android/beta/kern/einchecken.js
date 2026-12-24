// Einchecken: Ablauf aus js/checkin.js (wie die Website), hier als Daten zum Zeichnen und Knöpfe. Texte wie js/views/checkin.js.
import { ck, attach, go, transfer, walkOf, startData, errInfo, pick, setStation, whenText, boardData, quickTrips, quick, sxHere, rowData, old7, hintName, hintMatch, chooseJourney, partMap, partInfo, layoutHere, isOut, exitData, chooseExit, fzData,
  confirmData, pickCar, rideNow, send, locate, ridePick, rideFrom, rideClose, rideFind, toSearch, back, retry, near, nearAll, goOn, manual, setMode, setWhen, shift, open, watch, jLine, joinWhen } from "../../../js/checkin.js";
import { S, mine } from "../../../js/store.js";
import { halteLoad, halteNow, searchStations, source } from "../../../js/api.js";
import { mergeHalte } from "../../../js/lib/halte.js";
import { isTr, parseLine } from "../../../js/lib/transitous.js";
import { hm, zurichDate, dateShort, duration, num, localInput } from "../../../js/lib/format.js";
import { inMin, LOAD } from "../../../js/lib/board.js";
import { sectorBand, sectorSpan } from "../../../js/lib/coaches.js";
import { carIcons, clsText, FZ_ICON } from "../../../js/views/formation.js";
import { MODES, PICK } from "../../../js/lib/modes.js";
import { typeFor, operatorChoices } from "../../../js/lib/types.js";
import { fleetDefault, nrsOf } from "../../../js/views/fleetpick.js";
import { activePlan, ms, prevTrip } from "../../../js/lib/plans.js";
import { myPlans } from "../../../js/plans.js";
import { suggested } from "../../../js/tripsave.js";
import { abroad, openPass, endAfter, monthOf, today, PRESETS, AREAS } from "../../../js/lib/passes.js";
import { myPasses, store } from "../../../js/passes.js";
import { trwlLinked, mirrorOn } from "../../../js/traewelling.js";
import { umLoad } from "../../../js/umsteig.js";
import { sleep } from "../../../js/lib/util.js";
import { toast } from "../../../js/ui.js";
import { badge, tx } from "./teile.js";
import { tickets } from "./fahrt.js";

const redraw = () => __host.emit("change", ""), goTo = (h) => __host.emit("go", h);
let isOpen = false, stop = null, rev = 0, hits = { q: "", L: [] }, seq = 0; // rev: Eingaben beim Bestätigen haben sich von selbst geändert (Fahrzeug gefunden, Wagen angetippt)
const again = () => { rev++; redraw(); };

// Eingaben beim Bestätigen: ck.f (gleiche Namen wie auf der Website, bleibt beim Hin- und Hergehen), ck.m = «Fahrt von Hand», ck.nrText = Nummern, wie eingetippt
const val = (k) => ck.f?.["d-" + k], tk = () => ck.tk || {};
const trwl = () => !ck.manual && trwlLinked() && (val("trwl") ?? mirrorOn());
const nrText = () => ck.nrText ?? [...ck.picked].join(", ");
const opNow = () => (ck.manual ? ck.m?.op : ck.j?.operator) || "";
const typed = () => nrsOf(nrText(), opNow());
const form = () => ({ note: val("note"), wagon: val("wagon"), class: val("class") || tk().class, ticket: val("ticket") ?? tk().ticket, price: val("price"), checked: !!val("checked"), priv: !!val("priv"), trwl: trwl(), nr: nrText(), ...(ck.manual ? { from: ck.st?.name || "", date: zurichDate(), mode: PICK[0], ...ck.m } : {}) });
const setPicked = (L) => { ck.picked = new Set(L); ck.nrText = undefined; again(); };

attach({
  on: () => isOpen, draw: redraw, show: redraw, strip: redraw,
  go() { if (ck.step === "confirm") { ck.nrText = undefined; ck.tk = {}; if (!ck.manual && S.passesOk && !val("ticket")) { const L = suggested(rideNow()); if (L[0]?.auto) ck.tk = { ticket: L[0].p.name, class: L[0].p.class || "" }; } } again(); },
  veh() { ck.nrText = undefined; again(); }, form,
  async fill(i, w) { ck.fillAt = [i, w]; redraw(); await sleep(300); ck.fillAt = null; },
  sending: redraw,
  async done() { ck.done = true; redraw(); await sleep(560); },
  leave: (hash, id) => goTo(id ? "#/fahrt/" + id : hash), // Live-Seite kommt in Etappe 4, bis dann zur Fahrt
  home: () => goTo("#/"),
});

// ---------- Teile ----------
const transferData = (t) => { const w = walkOf(t); return { id: t.id, to: t.to_station, walk: w ? { name: w.name, min: w.min } : null }; };
const errData = (e) => { const [t, sub, btn] = errInfo(e); return { t, sub: e.k === "gps" && e.code === 1 ? "Komposition darf deinen Standort nicht sehen. Erlaube den Standort in den Einstellungen des Handys. Oder such den Bahnhof." : sub, btn, soft: e.code === 1, denied: e.k === "gps" && e.code === 1 }; };
function planData(now = Date.now()) {
  const a = activePlan(myPlans(), now); if (!a) return null;
  const { plan, i, leg, soon } = a, n = plan.legs.length, dep = ms(leg.dep), day = (t) => (zurichDate(t) === zurichDate(now) ? "heute" : zurichDate(t) === zurichDate(now + 864e5) ? "morgen" : dateShort(new Date(t).toISOString()));
  const m = Math.round((dep - now) / 6e4), rel = m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`;
  return { id: plan.id, i, to: plan.to_station, nr: n > 1 ? `Zug ${i + 1} von ${n}` : "", badge: badge(leg), t: `${hm(dep)} ab ${leg.from.n}`, pl: leg.pl ? `· Gleis ${leg.pl}` : "", sub: `nach ${leg.to.n} · an ${hm(ms(leg.arr))}`, soon: !!soon, wait: `Abfahrt ${day(dep) === "heute" ? rel : `${day(dep)} ${hm(dep)}`} · Einchecken geht ab 60 Minuten vorher` };
}
const rideBadge = (c) => { const l = /^[A-Za-z]{1,5}\s*\d/.test(c.line) ? parseLine(c.line) : parseLine(c.line, "", c.mode); return badge({ category: l.category, line: l.number || l.trainNumber || c.line }); };
function rideData() {
  const r = ck.ride; if (!r) return null;
  if (r.busy) return { spin: true, t: "Suche deine Fahrt …", sub: "GPS, dauert bis 12 Sekunden" };
  if (!r.cands?.length) return { t: r.err ? "Fahrtsuche geht gerade nicht" : "Keine Fahrt erkannt", sub: r.err ? "Bitte unten die Abfahrt wählen." : "Wähl unten die Abfahrt, mit «eben abgefahren» auch Züge der letzten 15 Minuten." };
  if (r.stops) return { t: "Wo bist du eingestiegen?", badge: rideBadge(r.cands[r.pick]), stops: r.stops.map((x, i) => ({ n: x.n, tip: r.tip === i, t: hm(x.dep, x.tz || "Europe/Zurich") })) };
  if (r.loading) return { spin: true, t: "Halte werden geladen …", sub: "" };
  return { t: r.sure ? "Du fährst wohl mit" : "Fährst du mit einer dieser Fahrten?", sub: "", src: true, cands: (r.sure ? r.cands.slice(0, 1) : r.cands).map((c) => ({ badge: rideBadge(c), t: `${c.from} → ${c.to}`, sub: c.lag > 1 ? `etwa ${c.lag} Min. später als geplant` : "nach Fahrplan" })) };
}
/** Wagenreihung als Kästchen (Masse wie trainStrip in js/views/formation.js, 2.6 px pro Meter) */
const PX = 2.6;
function stripData(L, { mine = null, short = () => false, part = () => "" } = {}) {
  const P = []; for (const c of L) { const to = part(c) || "", w = Math.round(c.len * PX) + (c.gapLeft ? 6 : 0), l = P.at(-1); if (l && l.to === to) l.w += w; else P.push({ to, w }); }
  const front = L.dir === "right" ? L.length - 1 : L.dir === "left" ? 0 : -1, keys = [...new Set(L.flatMap(carIcons))];
  return {
    dir: L.dir || "", to: P.some((x) => x.to) ? P : [], band: sectorBand(L).map((b) => ({ t: b.s, w: Math.round(b.len * PX) })),
    cars: L.map((c, i) => { const ic = carIcons(c); return { pos: c.pos, w: Math.round(c.len * PX) - 2, t: c.kind === "lok" ? "Lok" : c.cls === "WR" ? "" : c.closed ? "zu" : c.nr || c.cls || "", small: c.nr && c.kind !== "lok" && c.cls && c.cls !== "WR" ? `${c.cls}. Kl.` : "", wr: c.cls === "WR", first: c.cls === "1" || c.cls === "1/2", lok: c.kind === "lok",
      front: i === front, me: c === mine, closed: !!c.closed, gap: !!c.gapLeft, short: !!short(c), icons: ic.filter((k) => !(k === "dining" && c.cls === "WR")),
      label: `${c.nr ? `Wagen ${c.nr}, ` : ""}${clsText(c)}, Sektor ${c.sector || "unbekannt"}${ic.length ? ", " + ic.map((k) => FZ_ICON[k][0]).join(", ") : ""}${c.closed ? ", geschlossen" : ""}${c === mine ? ", dein Wagen" : ""}` }; }),
    legend: [L.some((c) => c.cls === "1" || c.cls === "1/2") && { k: "cls1", t: "1. Klasse" }, ...keys.map((k) => ({ k, t: FZ_ICON[k][0] }))].filter(Boolean),
  };
}

// ---------- Seiten ----------
const STEPS = ["board", "exit", "confirm"];
/** Zurück geht einen Schritt zurück; die Tafel, die von selbst kam, ist der Anfang */
const layer = () => ck.step !== "start" && !(ck.step === "board" && ck.auto);
export function checkinPage() {
  if (ck.step === "board" && !ck.st && !ck.locating) ck.step = "start";
  const s = ck.step, base = { step: s, at: STEPS.indexOf(s), layer: layer(), rev, manual: !!ck.manual };
  return { ...base, ...{ start: startPage, board: boardPage, exit: exitPage, confirm: () => (ck.manual ? manualPage() : confirmPage()) }[s]() };
}
function startPage() {
  const T = transfer(), { recent, routes } = startData();
  return { err: ck.err ? errData(ck.err) : null, plan: planData(), transfer: T ? transferData(T) : null, recent, routes: routes.map(([a, b]) => ({ a, b })), late: !!ck.late, date: ck.when.slice(0, 10), time: ck.when.slice(11, 16), to: ck.to, hits: hits.L.map((x) => ({ n: x.name, code: x.code || "", land: x.country || "" })), q: hits.q };
}
function boardRowData(j, now, past) {
  const { r, sx, other } = rowData(j), info = [j.toCH && "über " + j.toCH, LOAD[r.load], hintMatch(j) && "hält in " + hintName()].filter(Boolean).join(" · "), sub = [];
  if (r.cancelled) sub.push(tx("fällt aus", "bad"));
  else for (const x of [other && tx("ab " + other, "at"), sx && tx(sx.title, "bad"), info && tx(info)].filter(Boolean)) { if (sub.length) sub.push(tx(" · ")); sub.push(x); }
  return { j: ck.board.indexOf(j), t: hm(j.stop.departure, ck.st.tz), late: r.delay > 0 ? `+${r.delay}'` : "", badge: badge(jLine(j)), to: j.to || "", sub, pl: r.plat || "", old: r.platOld || "", gone: !!r.cancelled, past, in: r.cancelled ? "" : inMin(r.dep, now) };
}
function boardPage() {
  const { B, now, T, gone, L, openGone, modes, multi, nearOn, filters, nearAll } = boardData(), X = sxHere(), busy = !ck.err && (ck.board === null || ck.locating);
  return {
    ride: rideData(), transfer: T ? transferData(T) : null,
    quick: quickTrips().map(({ j, to, r }) => ({ j: ck.board.indexOf(j), to, badge: badge(jLine(j)), sub: `${hm(j.stop.departure, ck.st.tz)}${r.delay > 0 ? ` +${r.delay}'` : ""} · ${inMin(r.dep, now)}${r.plat ? ` · Gl. ${r.plat}` : ""}` })),
    title: multi ? "In deiner Nähe" : ck.st?.name || "", has: !!ck.st, when: whenText(ck.when), whenOpen: !!ck.whenOpen, whenSet: !!ck.when, date: ck.when.slice(0, 10), time: ck.when.slice(11, 16), rideFind: !ck.locating && !ck.ride && !ck.when, locating: !!ck.locating,
    near: nearOn ? [...(nearAll ? [{ k: -1, t: "Alle in der Nähe", d: "", on: multi }] : []), ...ck.near.map((x, i) => ({ k: i, t: x.name, d: x.distance ? `${num(Math.round(x.distance))} m` : "", on: !multi && ck.st?.id === x.id }))] : [],
    modes: modes.length > 1 || ck.mode !== "all" ? [{ k: "all", t: "Alle" }, ...modes.map((k) => ({ k, t: MODES[k].label }))].map((m) => ({ ...m, on: ck.mode === m.k })) : [],
    filters: filters.map(([k, t]) => ({ k, t, on: ck.filter === k })), sx: X ? { L: X.L.map((x) => ({ t: x.title, d: x.duration || "" })), lifts: X.lifts ? `${X.lifts === 1 ? "1 Lift" : `${X.lifts} Lifte`} ausser Betrieb` : "" } : null,
    fallback: !!source.fallback, old7: !!old7(), busy, err: ck.err ? errData(ck.err) : !busy && !L.length && !gone.length && !B.length ? errData({ k: "none" }) : null, empty: !busy && !L.length && !gone.length && !!B.length,
    gone: gone.length && L.length ? (gone.length === 1 ? "1 eben abgefahren" : `${gone.length} eben abgefahren`) : "", goneOpen: !!openGone, rows: busy || ck.err ? [] : [...(openGone ? gone.map((j) => boardRowData(j, now, true)) : []), ...L.map((j) => boardRowData(j, now, false))],
    stand: !ck.when && ck.at && L.length ? `Stand ${hm(ck.at)} · aktualisiert sich alle 30 s` : "", tr: !!ck.st && isTr(ck.st.id),
  };
}
const stopRow = (p) => ({ i: p.i, w: p.w ?? -1, n: p.n, an: p.t ? hm(p.t, p.z) : "", ab: p.ab ? hm(p.ab, p.z) : "", late: p.d > 0 ? `+${p.d}'` : "" });
function exitPage() {
  const { j, W, q, stops, parts, fav } = exitData(), X = fzData();
  return {
    out: isOut(), badge: badge(jLine(j)), to: W.length ? W.map((x) => x.to).join(" / ") : j.to, sub: `ab ${ck.st.name} ${hm(j.stop.departure, ck.st.tz)}`, q: ck.exitQ || "", track: !q, fill: ck.fillAt ? { i: ck.fillAt[0], w: ck.fillAt[1] } : null,
    fz: !ck.raw ? { load: ck.lookup === "busy" } : !X ? { load: false } : { load: false, track: X.track ? `Gleis ${X.track}` : "", sum: X.sum, parts: X.parts.map((g) => ({ s: `Sektor ${g.span || "?"}`, to: g.to })), strip: stripData(X.L, { part: (c) => X.W[X.M.get(c.pos)]?.to }) },
    fav: q ? [] : fav.map(stopRow), head: W.length > 1 ? `Bis ${j.split.n} zusammen` : "Alle Halte", stops: stops.map(stopRow), loading: !!ck.trLoading, more: !!(stops.length && ck.wingP && ck.trLoading), none: !stops.length && !parts.some((x) => x.stops.length) && !ck.trLoading,
    parts: parts.filter((x) => x.stops.length).map((x) => ({ t: `${W.length > 1 ? "Zugteil nach" : "Weiter nach"} ${x.to}`, at: x.at || "", stops: x.stops.map(stopRow) })), short: j.short ? `Angeschrieben ist der Zug bis ${j.to}. Die Halte nach ${j.short} fehlen im Fahrplan.` : "", tr: !!(j.tr || j.extended),
  };
}
const shared = () => ({ f: { note: val("note") || "", wagon: val("wagon") || "", class: val("class") || tk().class || "", ticket: val("ticket") ?? tk().ticket ?? "", price: val("price") || "", nr: nrText(), op: opNow() }, checked: !!val("checked"), priv: !!val("priv"), more: ["note", "wagon", "class", "ticket", "price", "checked"].some(val), ser: fleetDefault(opNow()), trwl: trwlLinked() && !ck.manual ? { on: trwl() } : null, sending: !!ck.sending, done: !!ck.done });
function confirmPage() {
  const { j, x, dep, arr, km, pts, min } = confirmData(), late = Math.max(x.d || 0, j.stop.delay || 0), ride = rideNow(), L = S.passesOk ? suggested(ride) : [], now = val("ticket") ?? tk().ticket ?? "";
  const LW = layoutHere(), sel = LW.find((c) => c.pos === ck.wpos) || null, M = partMap(LW), W = j.wings || [], me = W.indexOf(ck.wing), other = (c) => me >= 0 && M.has(c.pos) && M.get(c.pos) !== me, at = me >= 0 ? partInfo(me, LW, M) : "", busy = ck.lookup === "busy", U = ck.units;
  return {
    ...shared(), out: isOut(), badge: badge(jLine(j)), meta: `${duration(min)} · ${km} km`, from: ck.st.name, dep: hm(dep, ck.st.tz), to: x.n, arr: hm(arr, x.z), pts: `≈ ${pts} ${pts === 1 ? "Punkt" : "Punkte"}`, track: j.stop.platform ? `Gleis ${j.stop.platform}` : "", late: late > 0 ? `+${late}'` : "", bad: late >= 5,
    tickets: tickets(now, ride), tk: S.passesOk && (L.length || abroad(ride)) ? { list: L.length ? [...L.map(({ p }) => ({ k: p.name, t: p.name, c: p.class || "", on: now === p.name })), { k: "", t: "Anderes", c: "", on: !L.some((y) => y.p.name === now) }] : [] } : null, day: ride.traveled_on,
    seat: LW.length > 1 ? { strip: stripData(LW, { mine: sel, short: other, part: (c) => W[M.get(c.pos)]?.to }), part: at ? { t: `Dein Zugteil nach ${ck.wing.to}:`, at } : null, wrong: sel && other(sel) ? `Dieser Wagen fährt nach ${W[M.get(sel.pos)].to}, nicht nach ${ck.exit.n}.` : "", sel: sel ? `${sel.nr ? `Wagen ${sel.nr}` : `${sel.pos}. Fahrzeug`} · ${clsText(sel)} · Sektor ${sectorSpan([sel]) || "?"}${sel.unit ? ` · ${sel.unit}` : ""}` : "" } : null,
    busy, units: U.map((n) => ({ t: n, on: ck.picked.has(n) })), unitText: U.length > 1 ? "In welchem sitzt du? Nur das zählt für deine Sammlung." : "Gefunden:", dunno: U.length > 1 && !ck.picked.size, typ: (U.length && typeFor([...ck.picked], j.operator)) || "",
    none: U.length || busy ? "" : ck.lookup === "fail" ? "Fahrzeugsuche gerade nicht möglich." : ck.lookup === "abroad" ? "Fahrzeugsuche gibt es nur für Züge in der Schweiz. Nummer gern von Hand eintragen." : ck.coaches ? "Nur Wagen gemeldet, kein Triebfahrzeug." : "Keine Formationsdaten für diesen Zug.",
    fix: U.length ? "Nummer fehlt oder falsch?" : "Fahrzeug aus Liste wählen", fixOpen: ck.nrOpen ?? (!busy && !U.length),
  };
}
function manualPage() {
  const m = { from: ck.st?.name || "", to: "", date: zurichDate(), zug: "", mode: PICK[0], ...ck.m }, x = shared();
  return { ...x, f: { ...x.f, ...m }, modes: PICK.concat("metro").map((k) => ({ k, t: MODES[k].label })), ops: operatorChoices(mine().map((t) => t.operator)), tickets: tickets(x.f.ticket, {}) };
}
/** Fenster «Billett hinzufügen» (wie editPass in js/passes.js) */
export function passPage({ day }) {
  const o = day ? null : openPass(mine(), myPasses()), d = day || today();
  return { f: { name: o?.name || "", price: "", currency: day ? "EUR" : "CHF", from: o?.starts_on || d, to: o?.ends_on || d, area: day ? "abroad" : "all", class: "", days: String(o?.days || "") }, names: PRESETS.map(([n]) => n), areas: AREAS.map(([k, t]) => ({ k, t })) };
}

const MANUAL = ["from", "to", "date", "zug", "op", "mode"], TEXT = ["note", "wagon", "class", "ticket", "price", "checked", "priv", "trwl"];
export const checkinActions = {
  /** Seite geöffnet (st: Bahnhof aus der Adresse, board: Abfahrtstafel) und verlassen */
  async ckOpen({ st, board }) {
    isOpen = true; halteLoad(); umLoad().then((n) => n && redraw()).catch(() => {});
    let pre = null; try { pre = JSON.parse(sessionStorage.getItem("komp-ck") || "null"); sessionStorage.removeItem("komp-ck"); } catch { /* egal */ }
    open(st || "", { pre, board: !!board, gps: true }); stop?.(); stop = watch(); redraw(); return {};
  },
  async ckClose() { isOpen = false; stop?.(); stop = null; return {}; },
  /** Bahnhofsuche: sofort vom Gerät, nach kurzer Pause dazu die Dienste */
  async ckSearch({ q }) {
    const k = ++seq, v = String(q).trim(), L = v.length < 2 ? [] : halteNow(v), show = (X) => { hits = { q: v, L: X }; redraw(); };
    if (L.length || v.length < 2) show(L);
    if (v.length >= 2) setTimeout(async () => { if (k !== seq) return; try { const R = await searchStations(v); if (k === seq) show(mergeHalte(halteNow(v), R).slice(0, 7)); } catch { if (k === seq) toast("Bahnhofsuche geht gerade nicht."); } }, 250);
    return {};
  },
  async ckHit({ i, q }) { const x = hits.L[i]; seq++; hits = { q: "", L: [] }; if (x) setStation(x); else if (String(q || "").trim().length >= 2) pick(String(q).trim()); return {}; },
  async ckPick({ st, hint }) { seq++; hits = { q: "", L: [] }; pick(st, hint || undefined); return {}; },
  async ckDo({ k, v, a, b }) {
    ({
      gps: () => locate(false), search: toSearch, retry, manual, back, near: () => (v < 0 ? nearAll() : near(v)), go: () => go(v), goOn: () => goOn(v, a || undefined), mode: () => setMode(v), filter: () => { ck.filter = v; redraw(); },
      late: () => { ck.late = true; toSearch(); }, when: () => { ck.whenOpen = !ck.whenOpen; redraw(); }, now: () => setWhen(""), shift: () => shift(v), at: () => setWhen(joinWhen(a, b, ck.st?.tz)), gone: () => { ck.showGone = !ck.showGone; redraw(); },
      find: rideFind, noRide: rideClose, ride: () => ridePick(v), rideAt: () => rideFrom(v), quick: () => quick(ck.board[v], a), train: () => ck.board?.[v] && chooseJourney(ck.board[v]), exit: () => chooseExit(v, false, a), exitQ: () => { ck.exitQ = v; redraw(); },
      lateAt: () => { ck.when = joinWhen(a, b); ck.late = ck.whenOpen = true; redraw(); }, lateTo: () => { ck.to = String(v).trim(); ck.late = true; },
      car: () => { const c = pickCar(v); if (!c) return; ck.f = { ...ck.f, "d-wagon": c.wagon, ...(c.class ? { "d-class": c.class } : {}) }; ck.nrText = undefined; again(); }, noCar: () => { ck.wpos = 0; again(); },
      unit: () => { if (!v) return setPicked([]); const P = new Set(ck.picked); if (!P.delete(v)) P.add(v); setPicked(P); }, open: () => { ck.nrOpen = v; }, send: () => send(),
      plan: () => { const p = myPlans().find((x) => x.id === v), leg = p?.legs[a]; if (!leg) return; open(leg.from.n, { gps: true, pre: { st: leg.from.n, when: localInput(ms(leg.dep) - 5 * 6e4), leg, plan: v, i: a, prev: prevTrip(p, a) } }); },
      ticket: () => { ck.f = { ...ck.f, "d-ticket": v }; if (a && !val("class")) ck.f["d-class"] = a; again(); },
    })[k]();
    return {};
  },
  /** Eingabe beim Bestätigen merken */
  async ckSet({ k, v }) { if (k === "nr") { ck.nrText = v; ck.picked = new Set(typed()); } else if (ck.manual && MANUAL.includes(k)) (ck.m ||= {})[k] = v; else if (TEXT.includes(k)) (ck.f ||= {})["d-" + k] = v; if (["checked", "priv", "trwl"].includes(k)) redraw(); return {}; },
  async passFill({ name }) { const x = PRESETS.find(([n]) => n.toLowerCase() === String(name).trim().toLowerCase()); return x ? { area: x[1], currency: x[2], span: x[3] || "" } : {}; },
  async passEnd({ from, months }) { return months === "month" ? { from: monthOf(from)[0], to: monthOf(from)[1] } : { from, to: +months ? endAfter(from, +months) : from }; },
  async passSave({ f }) {
    const g = (k) => String(f[k] || "").trim(); if (!g("name")) return { msg: "Bitte einen Namen eingeben." }; if (g("to") < g("from")) return { msg: "«Gültig bis» liegt vor «Gültig von»." };
    let n; try { n = await store({ kind: "pass", name: g("name"), class: g("class"), price: g("price") === "" ? null : +g("price"), currency: g("currency"), area: g("area"), days: +g("days") || null, starts_on: g("from"), ends_on: g("to") }); } catch (e) { return { msg: "Nicht gespeichert: " + e.message }; }
    toast("Gespeichert"); if (ck.step === "confirm" && !ck.manual && suggested(rideNow()).some((x) => x.p.id === n.id)) { ck.f = { ...ck.f, "d-ticket": n.name }; if (n.class && !val("class")) ck.f["d-class"] = n.class; } again(); return { ok: true };
  },
};
