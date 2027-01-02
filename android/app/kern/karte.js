// Karte, Züge, «Schweiz freifahren» und Störungen: Rechnung aus js/kartenseite.js, js/zugseite.js, js/netzseite.js und js/stoerseite.js (wie die Website), hier als Daten zum Zeichnen.
import { S, mine, on } from "../../../js/store.js";
import { years } from "../../../js/lib/stats.js";
import { pct } from "../../../js/lib/netz.js";
import { lateLevel } from "../../../js/lib/trains.js";
import { modeOf } from "../../../js/lib/modes.js";
import { lastStand, loadNet, standOf } from "../../../js/netz.js";
import { lineOf, ensureRoutes, needsRoute } from "../../../js/maps.js";
import { keepAwake } from "../../../js/wakelock.js";
import { toast } from "../../../js/ui.js";
import { sxLoad } from "../../../js/sx.js";
import { liveTrips, tripsOf, lineStyle, overview, rideInfo, livePins, liveSource, myPlace } from "../../../js/kartenseite.js";
import { KINDS, trainName, trainInfo, trainsNow, trainSource } from "../../../js/zugseite.js";
import { grow } from "../../../js/lib/ausland.js";
import { netName, netTitle, newNav, navBack, netGo, netScreen, netMark, netStyle, segInfo, netImage } from "../../../js/netzseite.js";
import { sxPage, sxInfo, SX_NOTE } from "../../../js/stoerseite.js";

const redraw = () => __host.emit("change", "");
/** Linie kurz als Text: Hunderttausendstel Grad, immer der Unterschied zum Punkt davor (Zahlen einzeln in JSON wären langsam) */
const packed = new WeakMap();
function pack(line) {
  let s = packed.get(line); if (s) return s;
  let a = 0, b = 0; const o = [];
  for (const [y, x] of line) { const p = Math.round(y * 1e5), q = Math.round(x * 1e5); o.push(p - a, q - b); a = p; b = q; }
  packed.set(line, s = o.join()); return s;
}

// ---- Karte: Meine, Alle, Unterwegs ----
let scope = "meine", year = "", kind = "", src = null, zug = null, zugErr = "", memo = { sig: "", O: null };
function pick() {
  const T = tripsOf(scope, year); let h = 0;
  for (const t of T) h = (h * 31 + t.id * 7 + (t.route ? t.route.length : -(t.stops || []).length) + Math.round((t.km || 0) * 10)) | 0;
  const sig = [scope, year, T.length, h].join("|"); if (memo.sig !== sig) memo = { sig, O: overview(T, scope, year) };
  return T;
}
export function mapPage() {
  if (scope !== "zuege") pick(); const Y = years(S.trips), st = lastStand(S.me.id), O = memo.O, train = scope === "zuege", n = liveTrips().length;
  return { scope, year, kind, tabs: [["meine", "Meine"], ["alle", "Alle"], ["live", n ? `Unterwegs (${n})` : "Unterwegs"], ["zuege", "Züge"]].map(([k, t]) => ({ k, t })), kinds: train ? KINDS.map(([k, t]) => ({ k, t })) : [],
    years: scope !== "live" && !train && Y.length > 1 ? [{ k: "", t: "Alle Jahre" }, ...Y.map((y) => ({ k: String(y), t: String(y) }))] : [], net: scope === "meine", pct: st ? pct(st.part, 1) : "", none: !train && O.none, text: train ? "" : O.text, sig: train ? "zuege" : memo.sig };
}
export function mapLines() {
  if (scope === "zuege") return { lines: [], stops: [] };
  const T = pick();
  return { lines: T.map((t) => [lineOf(t), t]).filter(([l]) => l.length > 1).map(([l, t]) => { const y = lineStyle(t, scope); return { c: y.color, o: y.opacity, d: !!y.dash, p: pack(l) }; }), stops: memo.O.stops.map((s) => ({ a: s.c[0], b: s.c[1], r: s.r, t: s.t })) };
}
/** Laufende Fahrten und Personen bei Zoomstufe z */
export function mapPins({ z }) {
  if (scope === "zuege" || !src) return { pins: [] };
  keepAwake(scope === "live" && liveTrips().some((t) => t.user_id === S.me.id)); // wie auf der Website: eigene Fahrt läuft und «Unterwegs» ist offen
  const w = 256 * 2 ** z, R = Math.PI / 180, xy = ([a, b]) => { const s = Math.sin(a * R); return [(b + 180) / 360 * w, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * w]; }, back = ([x, y]) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / w))) / R, x / w * 360 - 180];
  return { pins: livePins(src.locs(), xy, back).map((g) => ({ key: g.key, man: g.kind === "person", p: g.pos, all: g.all, own: g.own, n: g.n, icon: g.icon, title: g.title, acc: g.acc, rows: g.rows.map(({ t, extra }) => ({ ...rideInfo(t), extra })) })) };
}

// ---- Karte «Züge» ----
let nr = 0; const no = new WeakMap(), noOf = (r) => { let n = no.get(r); if (!n) no.set(r, n = ++nr); return n; };
/** Züge im Ausschnitt box [Süd, West, Nord, Ost], rundum um 40 % grösser als die Karte: t = [Nr, Breite, Länge (Hunderttausendstel), Stufe, Fernverkehr, Name …]; sel: Zug mit offener Infokarte */
export function mapTrains({ z, box: [s, w, n, e], sel }) {
  const net = zug?.net(); if (!net) return { text: zugErr || "Züge werden geladen …", hint: "", t: [], sel: null };
  const { list, text, hint, names } = trainsNow(zug, { z, box: grow([s, w, n, e], 1 / 1.4 - 1) }, kind), t = []; let info = null;
  for (const x of list) {
    const id = noOf(x.r), p = x.p;
    if (id === sel) info = { ...trainInfo(net, x), a: p[0], b: p[1] };
    if (p[0] >= s && p[0] <= n && p[1] >= w && p[1] <= e) t.push(id, Math.round(p[0] * 1e5), Math.round(p[1] * 1e5), ["", "ok", "mid", "bad"].indexOf(lateLevel(x.late)), x.r.T.far ? 1 : 0, names ? trainName(x) : "");
  }
  return { text, hint, t, sel: info };
}
function trains(run) { if (run && !zug) { zugErr = ""; zug = trainSource(redraw, (t) => { zugErr = t; redraw(); }); } else if (!run && zug) { zug.stop(); zug = null; } }

// ---- Schweiz freifahren ----
let N = null; // { uid, st, scr, nav, err, run }
const isMe = () => N.uid === S.me.id;
async function netDraw() { const m = N, n = ++m.run, x = await netScreen(m.nav, m.st, isMe(), m.uid); if (N !== m || n !== m.run) return; m.scr = x; redraw(); }
async function netLoad() {
  const m = N; if (!m) return; const n = (m.load = (m.load || 0) + 1);
  try { const st = await standOf(m.uid); if (N !== m || n !== m.load || (st === m.st && !m.err)) return; m.st = st; m.err = false; } catch { if (N !== m || m.st) return; m.err = true; return redraw(); }
  await netDraw();
}
on(() => { if (N?.st) netLoad(); });
/** scr: was die Seite zeigt (netScreen), w: Aussehen je Linie als [Farbe, Breite, Deckkraft, Reihenfolge, Nummern] */
export function netPage({ uid }) {
  const id = uid || S.me.id, o = { title: netTitle(id), me: id === S.me.id }; if (N?.uid !== id) return o; if (!N.scr) return { ...o, err: N.err };
  if (N.view?.of !== N.scr) { // nur neu rechnen, wenn sich die Seite geändert hat
    const { map, ...x } = N.scr, m = { hi: map.hi && new Set(map.hi), sel: map.sel }, W = new Map();
    N.st.net.segs.forEach((_, i) => { const q = netStyle(N.st, i, m), k = `${q.z} ${q.w} ${q.o} ${q.c}`; (W.get(k) || W.set(k, []).get(k)).push(i); });
    N.view = { of: N.scr, scr: { ...x, back: N.nav.stack.length, key: map.key, fit: map.fit ? map.fit.join() : "", hi: !!map.hi, dots: map.dots, w: [...W].map(([k, I]) => { const [z, w, a, c] = k.split(" "); return { c, w: +w, o: +a, z: +z, i: I.join() }; }).sort((p, q) => p.z - q.z) } };
  }
  return { ...o, title: N.scr.title, scr: N.view.scr };
}
export const netLines = () => (N?.st ? { segs: N.st.net.segs.map((s) => ({ p: pack(s.line) })) } : null);
export const netPart = ({ i }) => (N?.st ? segInfo(N.st, i) : null);

// ---- Störungen ----
let tab = null, q = "", sxIv = 0;
export function sxSeite() { const V = sxPage(tab, q); tab = V.tab; return { ...V, q, tabs: V.tabs.map(([k, t]) => ({ k, t })), list: V.list.map(sxInfo), lifts: V.lifts.map(sxInfo), note: SX_NOTE }; }
const sxPull = () => sxLoad().then(redraw);

export const mapActions = {
  async kaOpen({ pre }) { if (pre) scope = pre; src ||= liveSource(() => {}); trains(scope === "zuege"); ensureRoutes(mine().filter(needsRoute), redraw); redraw(); return {}; }, // Punkte holt die App selbst alle 2 s
  async kaClose() { src?.stop(); src = null; trains(false); keepAwake(false); return {}; },
  async kaSet(o) { if (o.s) scope = o.s; if (o.y !== undefined) year = o.y; if (o.k !== undefined) kind = o.k; if (scope === "zuege") keepAwake(false); trains(scope === "zuege" && !!src); src?.pull(); redraw(); return {}; },
  /** Auf mich: { p: Ort, dot: Standort des Handys } */
  kaMe: () => new Promise((ok) => { const p = myPlace(); if (p) return ok({ p }); navigator.geolocation.getCurrentPosition((g) => ok({ p: [g.coords.latitude, g.coords.longitude], dot: true }), () => { toast("Standort nicht gefunden. Ist er für Komposition erlaubt?"); ok({}); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }); }),
  async netOpen({ uid }) { N = { uid: uid || S.me.id, st: null, scr: null, nav: newNav(), err: false, run: 0 }; if (isMe()) ensureRoutes(mine().filter((t) => modeOf(t.category) === "rail" && needsRoute(t)), netLoad); await netLoad(); return {}; },
  /** Eine Ebene weiter (netGo), zurück oder andere Auswahl. ok: Die Ansicht hat sich geändert, tiefer: eine Ebene mehr */
  async netGo(o) { const t = N?.nav.stack.length; if (!N?.st || !(await netGo(N.nav, N.st, o))) return { ok: false }; const tiefer = N.nav.stack.length > t; await netDraw(); return { ok: true, tiefer }; },
  async netBack() { if (N?.st && navBack(N.nav)) await netDraw(); return {}; },
  async netMark({ on }) { try { await netMark(N.nav, N.st, on); await netLoad(); } catch { toast("Nicht gespeichert, kein Netz?"); } return {}; },
  async netAgain() { await netLoad(); return {}; },
  async netClose({ uid }) { if (N?.uid === (uid || S.me.id)) N = null; return {}; },
  async netShare() { const uid = N.uid; try { await loadNet(); const p = await standOf(uid, true); if (p.km > 0) return netImage(p, S.name || netName(uid), uid); toast("Im Bild zählen nur öffentliche Fahrten. Du hast noch keine."); } catch { toast("Das Bild konnte nicht erstellt werden."); } return {}; },
  async sxOpen() { clearInterval(sxIv); sxIv = setInterval(() => !document.hidden && sxPull(), 60e3); await sxPull(); return {}; },
  async sxClose() { clearInterval(sxIv); return {}; },
  async sxSet(o) { if (o.tab) tab = o.tab; if (o.q !== undefined) q = o.q; redraw(); return {}; },
};
