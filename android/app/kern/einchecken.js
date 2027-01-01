// Einchecken: Ablauf aus js/checkin.js (wie die Website), hier als Daten zum Zeichnen und Knöpfe. Texte wie js/views/checkin.js.
import { ck, attach, go, transfer, walkOf, startData, errInfo, pick, setStation, whenText, boardNote, boardData, boardGroups, rowTime, quickTrips, quick, sxHere, rowData, old7, hintName, hintMatch, chooseJourney, partMap, partInfo, layoutHere, isOut, exitData, tapExit, toggleFz, fzData,
  confirmData, pickCar, rideNow, send, locate, ridePick, rideFrom, rideClose, rideFind, toSearch, back, retry, near, nearAll, goOn, manual, setMode, setWhen, shift, open, watch, jLine, joinWhen } from "../../../js/checkin.js";
import { S, mine } from "../../../js/store.js";
import { halteLoad, halteNow, searchStations, source } from "../../../js/api.js";
import { mergeHalte } from "../../../js/lib/halte.js";
import { isTr, parseLine } from "../../../js/lib/transitous.js";
import { hm, zurichDate, duration, num } from "../../../js/lib/format.js";
import { boardRow, inMin, LOAD } from "../../../js/lib/board.js";
import { sectorSpan } from "../../../js/lib/coaches.js";
import { clsText } from "../../../js/views/formation.js";
import { MODES, PICK } from "../../../js/lib/modes.js";
import { typeFor, operatorChoices } from "../../../js/lib/types.js";
import { fleetDefault, nrsOf } from "../../../js/views/fleetpick.js";
import { suggested } from "../../../js/tripsave.js";
import { abroad, openPass, passStats, endAfter, monthOf, today, PRESETS, AREAS } from "../../../js/lib/passes.js";
import { myPasses, store } from "../../../js/passes.js";
import { trwlLinked, mirrorOn } from "../../../js/traewelling.js";
import { umLoad } from "../../../js/umsteig.js";
import { sleep } from "../../../js/lib/util.js";
import { toast, confirmSheet } from "../../../js/ui.js";
import { askAgain } from "./mitteilungen.js";
import { shareAsked, setShare } from "../../../js/locshare.js";
import { badge, tx, stripData, accView, occView, planData } from "./teile.js";
import { planPre } from "../../../js/reiseseite.js";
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
  // Kurze Rückfrage vor dem Einchecken: Die Oberfläche zeigt V.sure als Fenster und antwortet mit ckDo("sure")
  sure: ({ j, ...q }) => new Promise((res) => { const my = ck; my.sure = { ...q, badge: badge(jLine(j)), res: (a) => { my.sure = null; redraw(); res(a); } }; redraw(); }),
  sending: redraw,
  async done() { ck.done = true; redraw(); await sleep(ck.goAt ? 1000 : 560); },
  leave: goTo,
  home: () => goTo("#/"),
  async after({ live, row }) { // einmal fragen, ob der Standort während der Fahrt geteilt werden darf
    if (live && !row.is_private && !shareAsked()) { await sleep(700); setShare(await confirmSheet("Standort während der Fahrt teilen?", "Die anderen Mitglieder sehen dich dann auf der Karte, solange du eingecheckt bist und die App offen ist. Nie bei privaten Fahrten. Du kannst das in den Einstellungen jederzeit ändern.", "Ja, teilen", "Nein")); }
    else if (live) { await sleep(4500); await askAgain(); } // erst wenn «Eingecheckt» weg ist, sonst liegt es über dem Knopf
  },
});

// ---------- Teile ----------
const transferData = (t) => { const w = walkOf(t); return { id: t.id, to: t.to_station, walk: w ? { name: w.name, min: w.min } : null }; };
const errData = (e) => { const [t, sub, btn] = errInfo(e); return { t, sub: e.k === "gps" && e.code === 1 ? "Komposition darf deinen Standort nicht sehen. Erlaube den Standort in den Einstellungen des Handys. Oder such den Bahnhof." : sub, btn, soft: e.code === 1, denied: e.k === "gps" && e.code === 1 }; };
const rideBadge = (c) => { const l = /^[A-Za-z]{1,5}\s*\d/.test(c.line) ? parseLine(c.line) : parseLine(c.line, "", c.mode); return badge({ category: l.category, line: l.number || l.trainNumber || c.line }); };
function rideData() {
  const r = ck.ride; if (!r) return null;
  if (r.busy) return { spin: true, t: "Suche deine Fahrt …", sub: "GPS, dauert bis 12 Sekunden" };
  if (!r.cands?.length) return { t: r.err ? "Fahrtsuche geht gerade nicht" : "Keine Fahrt erkannt", sub: r.err ? "Bitte unten die Abfahrt wählen." : "Wähl unten die Abfahrt, bei «Schon im Zug?» auch Züge der letzten 15 Minuten." };
  if (r.stops) return { t: "Wo bist du eingestiegen?", badge: rideBadge(r.cands[r.pick]), stops: r.stops.map((x, i) => ({ n: x.n, tip: r.tip === i, t: hm(x.dep, x.tz || "Europe/Zurich") })) };
  if (r.loading) return { spin: true, t: "Halte werden geladen …", sub: "" };
  return { t: r.sure ? "Du fährst wohl mit" : "Fährst du mit einer dieser Fahrten?", sub: "", src: true, cands: (r.sure ? r.cands.slice(0, 1) : r.cands).map((c) => ({ badge: rideBadge(c), t: `${c.from} → ${c.to}`, sub: c.lag > 1 ? `etwa ${c.lag} Min. später als geplant` : "nach Fahrplan" })) };
}
// ---------- Seiten ----------
/** Zurück geht einen Schritt zurück; die Tafel, die von selbst kam, ist der Anfang */
const layer = () => ck.step !== "start" && !(ck.step === "board" && ck.auto);
export function checkinPage() {
  if (ck.step === "board" && !ck.st && !ck.locating) ck.step = "start";
  const s = ck.step, base = { step: s, layer: layer(), rev, manual: !!ck.manual };
  return { ...base, ...{ start: startPage, board: boardPage, exit: exitPage, confirm: () => (ck.manual ? manualPage() : confirmPage()) }[s]() };
}
function startPage() {
  const T = transfer(), { recent, routes } = startData();
  return { err: ck.err ? errData(ck.err) : null, plan: planData(), transfer: T ? transferData(T) : null, recent, routes: routes.map(([a, b]) => ({ a, b })), late: !!ck.late, date: ck.when.slice(0, 10), time: ck.when.slice(11, 16), to: ck.to, hits: hits.L.map((x) => ({ n: x.name, code: x.code || "", land: x.country || "" })), q: hits.q };
}
function boardRowData(j, now, past) {
  const { r, sx, other } = rowData(j), z = rowTime(j, r, now), info = [j.toCH && "über " + j.toCH, LOAD[r.load], hintMatch(j) && "hält in " + hintName()].filter(Boolean).join(" · "), sub = [], more = [];
  if (!z.clock) sub.push(tx(hm(j.stop.departure, ck.st.tz)));
  if (r.cancelled) sub.push(tx(`${sub.length ? " " : ""}fällt aus`, "bad")); else if (r.delay > 0) sub.push(tx(`${sub.length ? " " : ""}+${r.delay} Min.`, "bad"));
  if (!r.cancelled) for (const x of [past && other && tx("ab " + other, "at"), sx && tx(sx.title, "bad"), info && tx(info)].filter(Boolean)) { if (more.length) more.push(tx(" · ")); more.push(x); }
  return { j: ck.board.indexOf(j), a: z.a, b: z.b, badge: badge(jLine(j)), to: j.to || "", sub, more, pl: r.plat || "", old: r.platOld || "", gone: !!r.cancelled, past };
}
const meter = (d) => (d ? `${num(d)} m` : "");
function boardPage() {
  const D = boardData(), { B, now, T, gone, L, openGone, modes, multi, filters } = D, G = boardGroups(D), X = sxHere(), busy = !ck.err && (ck.board === null || ck.locating), low = !!ck.rideLow;
  return {
    ride: low ? null : rideData(), low: low ? rideData() : null, transfer: T ? transferData(T) : null,
    quick: quickTrips().map(({ j, to, r }) => ({ j: ck.board.indexOf(j), to, badge: badge(jLine(j)), sub: `${hm(j.stop.departure, ck.st.tz)}${r.delay > 0 ? ` +${r.delay}'` : ""} · ${inMin(r.dep, now)}${r.plat ? ` · Gl. ${r.plat}` : ""}` })),
    has: !!ck.st, when: ck.when ? whenText(ck.when) : "Jetzt", whenOpen: !!ck.whenOpen, whenSet: !!ck.when, date: ck.when.slice(0, 10), time: ck.when.slice(11, 16), rideFind: !ck.ride, back: !!G.back,
    title: G.groups.length || (multi && !busy) ? "" : multi ? "Abfahrten in der Nähe …" : ck.st?.name || "Suche Bahnhof in der Nähe …", spin: multi || !ck.st,
    groups: busy || ck.err ? [] : G.groups.map((g) => ({ n: g.n, d: meter(g.d), all: g.i >= 0 ? g.all : "", i: g.i, rows: g.rows.map((j) => boardRowData(j, now, false)) })),
    other: busy ? [] : G.other.map((x) => ({ n: x.n, d: meter(x.d), i: x.i })),
    modes: (!multi && modes.length > 1) || ck.mode !== "all" ? [{ k: "all", t: "Alle" }, ...modes.map((k) => ({ k, t: MODES[k].label }))].map((m) => ({ ...m, on: ck.mode === m.k })) : [],
    filters: filters.map(([k, t]) => ({ k, t, on: ck.filter === k })), sx: X ? { L: X.L.map((x) => ({ t: x.title, d: x.duration || "" })), lifts: X.lifts ? `${X.lifts === 1 ? "1 Lift" : `${X.lifts} Lifte`} ausser Betrieb` : "" } : null,
    fallback: !!source.fallback, old7: !!old7(), busy, err: ck.err ? errData(ck.err) : !busy && !L.length && !gone.length && !B.length ? errData({ k: "none" }) : null, empty: !busy && !L.length && !gone.length && !!B.length,
    still: !busy && !ck.err && !L.length && gone.length > 0, extra: !!ck.st && !busy, goneOpen: !!openGone, gone: openGone && !busy && !ck.when ? gone.map((j) => boardRowData(j, now, true)) : [],
    stand: boardNote() || (!ck.when && ck.at && L.length ? `Stand ${hm(ck.at)} · aktualisiert sich alle 30 s` : ""), tr: !!ck.st && isTr(ck.st.id),
  };
}
const stopRow = (p) => ({ i: p.i, w: p.w ?? -1, n: p.n, an: p.t ? hm(p.t, p.z) : "", ab: p.ab && (!p.t || Date.parse(p.ab) - Date.parse(p.t) >= 12e4) ? hm(p.ab, p.z) : "", late: p.d > 0 ? `+${p.d}'` : "" });
function exitPage() {
  const { j, W, q, stops, parts, fav, many } = exitData(), X = fzData(), pl = boardRow(j).plat, go = ck.goAt || null;
  return {
    out: isOut(), badge: badge(jLine(j)), to: W.length ? W.map((x) => x.to).join(" / ") : j.to, sub: `ab ${ck.st.name}, ${hm(j.stop.departure, ck.st.tz)}${pl ? `, Gleis ${pl}` : ""}`, q: ck.exitQ || "", many, track: !q, sure: ck.sure ? { ...ck.sure, res: undefined } : null, go: go ? { i: go.i, w: go.w, done: !!ck.done } : null, fill: go ? { i: go.i, w: go.w } : ck.fillAt ? { i: ck.fillAt[0], w: ck.fillAt[1] } : null,
    fz: !ck.raw ? { load: ck.lookup === "busy" } : !X ? { load: false } : { load: false, open: !!ck.fzOpen, short: X.sum[0] || (X.track ? `Gleis ${X.track}` : "Wagen und Sektoren"), track: X.track ? `Gleis ${X.track}` : "", sum: X.sum, parts: X.parts.map((g) => ({ s: `Sektor ${g.span || "?"}`, to: g.to })), acc: accView(X.acc), occ: occView(X.occ, ck.st.name), strip: stripData(X.L, { acc: X.acc?.g, part: (c) => X.W[X.M.get(c.pos)]?.to }) },
    fav: q ? [] : fav.map(stopRow), head: W.length > 1 ? `Bis ${j.split.n} zusammen` : "", stops: stops.map(stopRow), loading: !!ck.trLoading, more: !!(stops.length && ck.wingP && ck.trLoading), none: !stops.length && !parts.some((x) => x.stops.length) && !ck.trLoading,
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
export function passPage({ day, id }) {
  const p = id && myPasses().find((x) => x.id === id), more = { names: PRESETS.map(([n]) => n), areas: AREAS.map(([k, t]) => ({ k, t })) };
  if (p) return { f: { name: p.name, price: String(p.price ?? ""), currency: p.currency, from: p.starts_on, to: p.ends_on, area: p.area, class: p.class || "", days: String(p.days || "") }, ...more };
  const o = day ? null : openPass(mine(), myPasses()), d = day || today();
  return { f: { name: o?.name || "", price: "", currency: day ? "EUR" : "CHF", from: o?.starts_on || d, to: o?.ends_on || d, area: day ? "abroad" : "all", class: "", days: String(o?.days || "") }, ...more };
}

const MANUAL = ["from", "to", "date", "zug", "op", "mode"], TEXT = ["note", "wagon", "class", "ticket", "price", "checked", "priv", "trwl"];
export const checkinActions = {
  /** Seite geöffnet (st: Bahnhof aus der Adresse, board: Abfahrtstafel) und verlassen */
  async ckOpen({ st, board }) {
    isOpen = true; halteLoad(); umLoad().then((n) => n && redraw()).catch(() => {});
    let pre = null; try { pre = JSON.parse(sessionStorage.getItem("komp-ck") || "null"); sessionStorage.removeItem("komp-ck"); } catch { /* egal */ }
    const late = !!sessionStorage.getItem("komposition-open-late"); sessionStorage.removeItem("komposition-open-late");
    open(st || "", { pre, late, board: !!board, gps: true }); if (late) ck.late = true; stop?.(); stop = watch(); redraw(); return {};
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
      find: rideFind, noRide: rideClose, ride: () => ridePick(v), rideAt: () => rideFrom(v), quick: () => quick(ck.board[v], a), train: () => ck.board?.[v] && chooseJourney(ck.board[v]), exit: () => tapExit(v, a), sure: () => ck.sure?.res(v), fz: toggleFz, exitQ: () => { ck.exitQ = v; redraw(); },
      lateAt: () => { ck.when = joinWhen(a, b); ck.late = ck.whenOpen = true; redraw(); }, lateTo: () => { ck.to = String(v).trim(); ck.late = true; },
      car: () => { const c = pickCar(v); if (!c) return; ck.f = { ...ck.f, "d-wagon": c.wagon, ...(c.class ? { "d-class": c.class } : {}) }; ck.nrText = undefined; again(); }, noCar: () => { ck.wpos = 0; again(); },
      unit: () => { if (!v) return setPicked([]); const P = new Set(ck.picked); if (!P.delete(v)) P.add(v); setPicked(P); }, open: () => { ck.nrOpen = v; }, send: () => send(),
      plan: () => { const pre = planPre(v, a); if (pre) open(pre.st, { gps: true, pre }); },
      ticket: () => { ck.f = { ...ck.f, "d-ticket": v }; if (a && !val("class")) ck.f["d-class"] = a; again(); },
    })[k]();
    return {};
  },
  /** Eingabe beim Bestätigen merken */
  async ckSet({ k, v }) { if (k === "nr") { ck.nrText = v; ck.picked = new Set(typed()); } else if (ck.manual && MANUAL.includes(k)) (ck.m ||= {})[k] = v; else if (TEXT.includes(k)) (ck.f ||= {})["d-" + k] = v; if (["checked", "priv", "trwl"].includes(k)) redraw(); return {}; },
  async passFill({ name }) { const x = PRESETS.find(([n]) => n.toLowerCase() === String(name).trim().toLowerCase()); return x ? { area: x[1], currency: x[2], span: x[3] || "" } : {}; },
  async passEnd({ from, months }) { return months === "month" ? { from: monthOf(from)[0], to: monthOf(from)[1] } : { from, to: +months ? endAfter(from, +months) : from }; },
  async passSave({ f, id, assign }) {
    const g = (k) => String(f[k] || "").trim(); if (!g("name")) return { msg: "Bitte einen Namen eingeben." }; if (g("to") < g("from")) return { msg: "«Gültig bis» liegt vor «Gültig von»." };
    let n; try { n = await store({ kind: "pass", name: g("name"), class: g("class"), price: g("price") === "" ? null : +g("price"), currency: g("currency"), area: g("area"), days: +g("days") || null, starts_on: g("from"), ends_on: g("to") }, id); } catch (e) { return { msg: "Nicht gespeichert: " + e.message }; }
    toast("Gespeichert"); if (ck.step === "confirm" && !ck.manual && suggested(rideNow()).some((x) => x.p.id === n.id)) { ck.f = { ...ck.f, "d-ticket": n.name }; if (n.class && !val("class")) ck.f["d-class"] = n.class; } again();
    // Danach passende Fahrten anbieten: beim neuen Billett immer, beim geänderten nur, wenn der Pass zu viele Tage hat (wie die Website)
    return { ok: true, assign: assign && (!id || (n.days && passStats(n, mine(), myPasses()).used > n.days)) ? n.id : 0 };
  },
};
