// Live-Seite: Rechnung und Ablauf aus js/liveseite.js (wie die Website), hier als Daten zum Zeichnen. Texte wie js/views/live.js.
import { S, on } from "../../../js/store.js";
import { liveSeite } from "../../../js/liveseite.js";
import { exitInfo, exitYes } from "../../../js/views/exitcard.js";
import { dismissExit, onExitHint } from "../../../js/checkout.js";
import { ruheInfo, ruheBereit, ruheStop } from "../../../js/laufruhe.js";
import { tripSync } from "../../../js/livenotiz.js";
import { CONN_TEXT } from "../../../js/lib/connections.js";
import { secList, accShort } from "../../../js/lib/access.js";
import { hm } from "../../../js/lib/format.js";
import { infoOf } from "../../../js/lib/modes.js";
import { lineOf } from "../../../js/maps.js";
import { vtype, toast } from "../../../js/ui.js";
import { askSave } from "../../../js/traewelling.js";
import { badge, tx, stripData, accView, occView, planData } from "./teile.js";
import { nummerSpeichern, teilSpeichern } from "../../../js/nummer.js";
import { planPre } from "../../../js/reiseseite.js";

const redraw = () => __host.emit("change", "");
let M = null, id = null, stop = null, key = "";

const time = (t, z) => (t ? hm(t, z) : "");
const fzData = (F) => F && {
  icon: !!F.stay, sum: F.mine ? [tx(`${F.name} · `), tx(`Sektor ${F.sec}`, "b"), tx(` ${F.where}`, "m")] : F.first ? [tx(`1. Klasse: Sektor ${F.first}`), tx(` ${F.where}`, "m")] : [tx(F.where, "m")],
  chips: F.chips, big: F.mine ? [tx(`${F.name} · `), tx(`Sektor ${F.sec}`, "b"), ...(F.track ? [tx(` · Gleis ${F.track}`, "m")] : [])] : [], note: F.mine ? "" : F.missing || (F.track ? `Gleis ${F.track}` : ""),
  warn: [F.warn && F.warn.join(""), F.off].filter(Boolean), acc: accView(F.acc), occ: occView(F.occ, F.stop.n), info: F.info, parts: F.parts.map((g) => ({ s: `Sektor ${g.span || "?"}`, to: g.to })), strip: stripData(F.L, { acc: F.acc?.g, mine: F.mine, sel: F.sel, short: F.isShort }),
  car: F.car && { name: F.car.name, text: F.car.text, closed: F.car.closed, facts: F.car.facts, btn: F.car.btn }, hint: F.hint,
};
const connRow = (z) => (c) => ({ key: c.key, s: c.state, tag: CONN_TEXT[c.state], badge: badge({ category: c.j.category, line: c.j.number && !/^\d{3,}$/.test(c.j.number) ? c.j.number : "" }), to: c.j.to, t: hm(c.j.stop.departure, z), late: c.j.stop.delay > 0 ? `+${c.j.stop.delay}'` : "", wrap: !!c.same,
  sub: `Gleis ${c.j.stop.platform || "–"} · ${c.buf} Min. Zeit${c.same ? " · gleicher Perron" : ""}${c.fav && c.fav !== c.j.to ? ` · hält in ${c.fav}` : ""}` });
const myData = (c) => c && { id: c.n.id, s: c.s, tag: c.s === "ok" ? "sicher" : CONN_TEXT[c.s], badge: badge(c.n), to: `nach ${c.n.to_station}`, t: hm(c.dep, c.z), late: c.d > 0 ? `+${c.d}'` : "", pl: c.pl ? `Gleis ${c.pl}` : "", plOld: c.plChg || "", sub: c.text };

/** Aufbau der Seite; Sekundenwerte liefert liveNow */
export function livePage(a) {
  if (!M || a.id !== id) return null;
  const V = M.data(); if (!V) return { gone: true, loaded: S.loaded };
  const { x, next: N, F, c, I, bigM } = V, m = infoOf(x), ruhe = V.ruhe ? ruheInfo(x, vtype) : null, ex = V.own ? exitInfo(x) : null; key = V.D.key;
  return {
    id: x.id, badge: badge(x), who: V.own ? "Deine Fahrt" : x.rider || "", to: x.to_station, arrived: V.arrived, next: N, src: V.gps ? "Position aus GPS" : "geschätzt aus Fahrplan", arr: V.arrText, late: V.late > 0 ? `+${V.late}'` : "", sched: V.plan, mates: V.mates.length && !V.fertig ? `mit ${V.mates.join(", ")}` : "",
    banners: V.banners, tabs: V.T.map(([k, t]) => ({ k, t })), tab: V.cur,
    hints: [c && c.s !== "ok" && { k: c.s, tab: "conn", icon: true, go: true, t: [tx(`Anschluss nach ${c.n.to_station}: `), tx(c.cancelled ? "fällt aus" : CONN_TEXT[c.s], "b"), ...(c.buf >= 0 && !c.cancelled ? [tx(` (${c.buf} Min.)`)] : [])] },
      V.dAcc && { k: "acc", tab: F ? "fz" : "stops", icon: false, go: !!F, t: [tx(`Am Ziel, Gleis ${V.dTrack}: `), tx(accShort(V.dAcc), "b")] },
      bigM.length && { k: "", tab: "msg", icon: true, go: true, t: [tx(bigM[0].t, "b"), ...(bigM.length > 1 ? [tx(` und ${bigM.length - 1} weitere`, "g")] : [])] }].filter(Boolean),
    stops: V.cur === "stops" ? { sum: V.stopsSum, past: V.nPast > 0 ? (V.hidePast ? (V.nPast === 1 ? "1 früheren Halt anzeigen" : `${V.nPast} frühere Halte anzeigen`) : "Frühere Halte ausblenden") : "", here: V.gps ? "Du bist hier" : "Zug ungefähr hier",
      rows: V.rows.map((s, i) => ({ n: s.n, an: time(s.an, s.z), ran: time(s.ran, s.z), ab: time(s.ab, s.z), rab: time(s.rab, s.z), gone: s.gone, passed: s.passed, here: s.here, pl: s.pl, plOld: s.plOld, first: i === 0, last: i === V.rows.length - 1 })).slice(V.hidePast ? V.nPast : 0) } : null,
    fz: V.cur === "fz" ? fzData(F) : null,
    conn: V.cur === "conn" ? { my: myData(c), title: c ? "Alternativen" : "Anschlüsse", alt: I && (I.busy ? { busy: true } : { busy: false, text: I.text, favs: I.favs.map(connRow(I.z)), rows: I.shown.map(connRow(I.z)), more: I.more > 0 ? `${I.more} weitere anzeigen` : "" }) } : null,
    msg: V.cur === "msg" ? { L: V.M.map((q) => ({ t: q.t, d: q.d || "", lift: !!q.lift })), sx: V.sx } : null,
    map: V.cur === "map" ? { live: true, line: lineOf(x), dots: (x.stops || []).filter((s) => s.c).map((s) => ({ c: s.c, n: s.n || "" })), color: m.color, dash: !!m.dash, icon: m.icon } : null,
    fertig: V.fertig && { big: V.fertig.big.map(([z, l]) => ({ z, l })), album: V.fertig.album, mates: V.fertig.mates }, herz: V.herz,
    nummer: V.nummer, teil: V.teil, ruhe, ruheGo: V.ruhe && V.running && ruheBereit(), exit: ex, plan: V.planHere ? planData(V.now) : null, own: V.own, walk: V.walk,
  };
}
/** Werte, die sich jede Sekunde ändern */
export function liveNow() {
  const n = M?.now(); if (!n) return null;
  const { x, p, D } = n, g = M.gpsOf(x); if (D.key !== key) { key = D.key; redraw(); } // neuer Halt, angekommen …: ganz neu
  return { in: D.in, km: D.km, left: D.left, fresh: D.fresh, stale: D.stale, ruhe: D.ruhe, f: p.f, clock: M.clock(), src: p.src === "gps" ? "GPS" : "geschätzt", train: p.point || null, me: g ? [g.lat, g.lon] : null, own: x.user_id === S.me.id };
}
/** Karten über dem Feed: Ausstieg stimmt nicht, gespeicherte Reise */
export const feedTop = () => ({ exit: exitInfo(), plan: planData(), trwl: askSave() });
onExitHint(redraw);

// ---- Live-Mitteilung: Fahrten an den Dienst der App melden ----
const notify = tripSync((list) => __host.emit("trips", JSON.stringify(list)));
/** Nach dem Start aufrufen; meldet jede Änderung */
export function startNotify() { on(notify); notify(); setInterval(notify, 6e4); document.addEventListener("visibilitychange", () => { if (!document.hidden) notify(); }); }

const go = (h) => { if (h) __host.emit("go", "+" + h); };
export const liveActions = {
  async lvOpen({ id: n, tab }) { stop?.(); id = n; M = liveSeite(n, tab || undefined); stop = M.start(redraw, () => {}); redraw(); return {}; },
  async lvClose({ id: n }) { if (n !== id) return {}; stop?.(); stop = M = id = null; return {}; },
  async lvDo({ k, v }) {
    if (!M) return {};
    if (k === "sit") { const m = await M.sitHere(); if (m) toast(m); redraw(); return {}; }
    ({ tab: () => M.setTab(v), past: () => M.togglePast(), more: () => M.moreConn(), stop: () => M.setStop(v), car: () => M.setCar(v), on: () => go(M.goOn(!!v)), take: () => go(M.take(v)), ruhe: () => M.ruhe(redraw), ruheStop: () => ruheStop() })[k]();
    redraw(); return {};
  },
  /** Fahrzeugnummer von Hand oder von Mitfahrenden */
  async lvNr({ id: n, nr, model }) { const r = await nummerSpeichern(n, nr, model || ""); toast(r.t); redraw(); return { ok: r.ok }; },
  /** Zugteil gewählt (nr leer: «Weiss nicht») */
  async lvTeil({ id: n, nr }) { const ok = await teilSpeichern(n, nr); if (!ok) toast("Nicht gespeichert, kein Netz?"); else if (nr) toast(`Gespeichert: ${nr}`); redraw(); return { ok }; },
  async exitYes({ id: n, i }) { await exitYes(n, i); return {}; },
  async exitNo({ id: n }) { dismissExit(n); return {}; },
  /** «Einchecken» auf der Karte der gespeicherten Reise */
  async planGo({ id: n, i }) { const pre = planPre(n, i); if (pre) { sessionStorage.setItem("komp-ck", JSON.stringify(pre)); go("#/checkin/" + encodeURIComponent(pre.st)); } return {}; },
};
