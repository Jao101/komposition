// «Schweiz freifahren» ohne Oberfläche: Texte, Ebenen der Seite und Linienfarben. Gemeinsam für die Website (js/views/netz.js) und die native App (android/app/kern/karte.js).
import { S } from "./store.js";
import { num } from "./lib/format.js";
import { pct, gaps, chains, kmOf, beyond } from "./lib/netz.js";
import { halteLoad } from "./api.js";
import { setMarks } from "./marken.js";
import { fitLine } from "./lib/tripcard.js";

export const DONE = "#2f8a6f", EARLY = "#86cdb4", TODO = "#e07a1f"; // gefahren, früher gefahren, offen
export const km = (v) => num(v, v < 10 ? 1 : 0) + " km";
// Fehlende km: aufgerundet, damit nie «noch 0 km» steht
const leftKm = (v) => num(v < 10 ? Math.ceil(v * 10 - 1e-9) / 10 : Math.ceil(v), 1) + " km";
export const netName = (uid) => S.trips.find((t) => t.user_id === uid)?.rider || "Unbekannt";
export const netTitle = (uid) => (uid === S.me.id ? "Schweiz freifahren" : `Schweiz freifahren: ${netName(uid)}`);

const halts = async () => ((await halteLoad().catch(() => null)) || []).map((h) => ({ name: h[1], c: [h[3], h[4]] }));
const lists = new WeakMap();
/** Offene Strecken zum Stand st (gaps), einmal gerechnet */
export const netGaps = (st) => lists.get(st) || lists.set(st, halts().then((H) => ({ ...gaps(st.net, st.done, H), known: new Set(H.map((h) => h.name)), H }))).get(st);

const line = (a, b) => (a === b ? `Bei ${a}` : `${a} – ${b}`);
const inside = (net, ks) => (ks.length > 3 ? `${ks.length} Kantone` : ks.map((k) => net.cantons[k].name).join(", "));
const row = (st, x, id) => ({ id, t: line(x.a, x.b), sub: `${leftKm(x.km)}${x.via ? ` über ${x.via}` : ""} · ${inside(st.net, x.ks)}` });
const bits = (st, I, id) => ({ id, t: I.length === 1 ? "1 kurzes Stück" : `${I.length} kurze Stücke`, sub: `zusammen ${leftKm(kmOf(st.net, I))}, meist Gleise bei Bahnhöfen` });
const stateOf = (st, I) => (I.every((i) => st.early.has(i)) ? "early" : I.every((i) => st.done.has(i)) ? "done" : "open");

// ---- Ebenen: Übersicht, darüber «kantone», «kanton» (k) oder «strecke» (x). Zurück geht eine Ebene hinunter. ----
export const newNav = () => ({ stack: [], all: "" });
export const navTop = (nav) => nav.stack.at(-1) || { p: "" };
const go = (nav, e) => { nav.all = ""; if (e.p === "strecke" && navTop(nav).p === "strecke") nav.stack[nav.stack.length - 1] = e; else nav.stack.push(e); return true; };
export const navBack = (nav) => { nav.all = ""; return !!nav.stack.pop(); };
/** Schritt auf der Seite. Gibt true zurück, wenn sich die Ansicht ändert. o: { kantone }, { k: Kanton }, { id: Zeile der Liste }, { i: Stück auf der Karte }, { all: Liste }, { von, bis: Teil der Strecke } */
export async function netGo(nav, st, o) {
  const top = navTop(nav), G = await netGaps(st);
  if (o.all) { nav.all = o.all; return true; }
  if (o.kantone) return go(nav, { p: "kantone" });
  if (o.k) return go(nav, { p: "kanton", k: o.k });
  if (o.id !== undefined) {
    if (o.id >= 0) return !!G.L[o.id] && go(nav, { p: "strecke", x: G.L[o.id] });
    const k = top.p === "kanton" ? top.k : "", I = G.short.filter((i) => !k || st.net.segs[i].k === k); return !!I.length && go(nav, { p: "strecke", x: { short: true, i: I, k } });
  }
  if (o.i !== undefined) { // Linie auf der Karte
    if (st.done.has(o.i) && !st.early.has(o.i)) return false;
    const x = st.early.has(o.i) ? chains(st.net, st.early, G.H).find((c) => c.i.includes(o.i)) : G.L.find((c) => c.i.includes(o.i)) || chains(st.net, new Set(G.short), G.H).find((c) => c.i.includes(o.i));
    return !!x && go(nav, { p: "strecke", x });
  }
  if (o.von !== undefined && top.p === "strecke") { const w = top.x.whole || top.x, a = Math.min(o.von, o.bis), b = Math.max(o.von, o.bis); if (a === b) return false; top.x = a === 0 && b === w.stops.length - 1 ? w : part(st.net, w, a, b); return true; }
  return false;
}
/** Nur ein Teil einer Strecke: von Halt a bis Halt b */
function part(net, w, a, b) {
  const i = w.i.slice(w.stops[a].at, w.stops[b].at), A = w.stops[a].n, B = w.stops[b].n;
  return { a: A, b: B, via: "", km: kmOf(net, i), i, ks: [...new Set(i.map((x) => net.segs[x].k))], ends: [a ? null : w.ends[0], b === w.stops.length - 1 ? w.ends[1] : null], off: w.off, stops: w.stops, whole: w, von: a, bis: b };
}
/** Start und Ziel für «Verbindung suchen»: Endet die Strecke mehr als 1 km neben einem Bahnhof, der nächste dahinter */
function trip(st, x, known) {
  if (x.short) return null;
  const end = (j, n) => (x.ends[j] && x.off[j] > 1 ? beyond(st.net, x.ends[j], x.i, known) : null) || n, a = end(0, x.a), b = end(1, x.b);
  return a !== b && known.has(a) && known.has(b) ? { from: a, to: b } : null;
}
/** Anfang und Ende der gewählten Strecke: die zwei Knoten, die nur einmal vorkommen */
function dots(net, I) {
  const S = new Set(I), N = new Map(); for (const i of I) { const s = net.segs[i]; if (s.twin < i && S.has(s.twin)) continue; for (const [n, c] of [[s.A, s.line[0]], [s.B, s.line.at(-1)]]) N.set(n, N.has(n) ? null : c); }
  const E = [...N.values()].filter(Boolean); return E.length === 2 ? E : [];
}
/** Was die Seite gerade zeigt. p: Ebene, fit: Stücke, auf die die Karte zoomt (null = ganze Schweiz), hi: angetippte Stücke, dots: ihre Enden, key: ändert sich, wenn die Karte neu zoomen soll */
export async function netScreen(nav, st, isMe, uid) {
  const G = await netGaps(st), top = navTop(nav), net = st.net, map = { hi: null, sel: "", fit: null, dots: [], key: top.p === "kantone" ? "" : top.p };
  const canton = (c) => ({ k: c.k, name: c.name, pct: pct(c.part), part: c.part, left: c.full ? "fertig" : `noch ${leftKm(Math.min(c.open, Math.round(c.km)))}`, t: c.full ? `Komplett · ${km(c.km)}` : `${km(c.done)} von ${km(c.km)} · noch ${leftKm(Math.min(c.open, Math.round(c.km)))}` });
  const cut = (L, n, k) => ({ rows: nav.all === k ? L : L.slice(0, n), more: nav.all !== k && L.length > n ? `Alle ${L.length} zeigen` : "" });
  if (top.p === "kantone") return { p: top.p, title: "Kantone", cantons: st.cantons.map(canton), map };
  if (top.p === "kanton") {
    const I = G.short.filter((i) => net.segs[i].k === top.k), L = G.L.map((x, i) => [x, i]).filter(([x]) => x.ks.includes(top.k)), n = L.length;
    return { p: top.p, title: net.cantons[top.k].name, c: canton(st.cantons.find((c) => c.k === top.k)), head: n ? (n === 1 ? "Noch 1 Strecke offen" : `Noch ${n} Strecken offen`) : I.length ? "Fast geschafft" : "",
      list: cut([...L.map(([x, i]) => row(st, x, i)), ...(I.length ? [bits(st, I, -1)] : [])], 8, "kanton"), map: { ...map, sel: top.k, key: "k:" + top.k, fit: net.segs.map((_, i) => i).filter((i) => net.segs[i].k === top.k) } };
  }
  if (top.p === "strecke") {
    const x = top.x, s = stateOf(st, x.i), w = x.whole || x, t = s === "open" ? trip(st, x, G.known) : null, r = x.short ? bits(st, x.i) : row(st, x);
    return { p: top.p, title: netTitle(uid), t: r.t, sub: `${r.sub} · ${{ open: "noch offen", early: "früher gefahren", done: "gefahren" }[s]}`, state: s, mark: isMe && S.marksOk && s === "open", unmark: isMe && s === "early", note: isMe && s === "early" ? NOTE : "", go: isMe ? t : null,
      stops: isMe && s === "open" && w.stops?.length > 2 ? w.stops.map((y) => y.n) : [], von: x.von ?? 0, bis: x.bis ?? (w.stops?.length || 1) - 1, map: { ...map, hi: x.i, fit: x.i, dots: x.short ? [] : dots(net, x.i), key: "s:" + x.i.join() } };
  }
  const A = G.L.map((x, i) => [x, i]), small = A.filter(([x]) => x.small), rest = A.filter(([x]) => !x.small), last = G.short.length ? [bits(st, G.short, -1)] : [];
  return { p: "", title: netTitle(uid), pct: pct(st.part, 1), part: st.part, sum: `${num(st.km)} von ${num(st.total)} km gefahren`, kant: `${st.full} von ${st.cantons.length} fertig`, share: isMe, map,
    open: isMe && st.open ? `${st.open === 1 ? "Bei 1 Zugfahrt fehlt" : `Bei ${st.open} Zugfahrten fehlt`} noch die genaue Strecke. Sie ${st.open === 1 ? "zählt" : "zählen"}, sobald sie berechnet ist.` : "",
    small: small.length ? { ...cut(small.map(([x, i]) => row(st, x, i)), 3, "klein"), t: `${small.length} · ${leftKm(small.reduce((n, [x]) => n + x.km, 0))}` } : null,
    rest: rest.length || last.length ? { ...cut([...rest.map(([x, i]) => row(st, x, i)), ...last], 8, "weitere"), t: String(rest.length) } : null,
    info: [`Es zählen nur Züge, keine Trams, Busse und Museumsbahnen. Ein Streckenstück gilt als gefahren, wenn ${isMe ? "du den grössten Teil davon gefahren bist" : "der grösste Teil davon gefahren ist"}. Tunnel und alte Strecke zählen einzeln.${isMe ? " Deine privaten Fahrten zählen mit, das siehst nur du. In der Rangliste und im Bild zum Teilen zählen nur öffentliche, erfasste Fahrten." : " Hier zählen nur öffentliche, erfasste Fahrten."}`,
      `Kleine Lücken sind kürzer als 6 km und an beiden Enden schon gefahren.${isMe ? " Was du gefahren bist, bevor du die App hattest, kannst du antippen und als früher gefahren markieren." : ""}`,
      `Quelle Schienennetz: Bundesamt für Verkehr BAV, Stand ${new Date(net.stand + "T12:00:00").toLocaleDateString("de-CH")}. Kantonsgrenzen: swisstopo.`] };
}
const NOTE = "Zählt auf deiner Seite mit. In der Rangliste und im Bild zum Teilen zählen nur erfasste Fahrten.";
/** Gewählte Strecke als früher gefahren markieren oder die Markierung entfernen. Wirft, wenn es nicht gespeichert ist. */
export async function netMark(nav, st, on) { const x = navTop(nav).x; if (!x) return; const M = x.i.filter((i) => (on ? !st.done.has(i) : st.early.has(i))); if (M.length) await setMarks(M.map((i) => st.net.segs[i].key), on); }
/** Aussehen einer Linie: { c: Farbe, w: Breite, o: Deckkraft, z: Reihenfolge }. hi: Set der angetippten Stücke oder null, sel: gewählter Kanton */
export function netStyle(st, i, { hi, sel }) {
  const e = st.early.has(i), d = st.done.has(i), c = e ? EARLY : d ? DONE : TODO, far = sel && st.net.segs[i].k !== sel;
  if (hi) return hi.has(i) ? { c, w: 8, o: 1, z: 3 } : { c, w: d ? 4 : 2.5, o: d ? .8 : .5, z: d ? 1 : 0 };
  if (far) return { c, w: 2, o: .25, z: 0 };
  return sel && !d ? { c, w: 5, o: 1, z: 2 } : { c, w: d ? 4 : 2, o: .95, z: d ? 1 : 0 };
}
/** Ein Streckenstück angetippt */
export const segInfo = (st, i) => { const s = st.net.segs[i]; return { title: `${s.a} – ${s.b}`, t: `${km(s.km)} · ${st.early.has(i) ? "früher gefahren" : st.done.has(i) ? "gefahren ✓" : "noch offen"}` }; };
/** Angaben zum Teilen-Bild (1080 × 1350). st: Stand nur aus öffentlichen Fahrten */
export function netImage(st, name, uid) {
  // Alle Linien gemeinsam einpassen, danach wieder in Stücke teilen
  const P = fitLine(st.net.segs.flatMap((s) => s.line), { x: 60, y: 400, w: 960, h: 620, pad: 10 }); let at = 0;
  return { head: name, pct: pct(st.part, 1), text: "vom Schweizer Bahnnetz gefahren", lines: st.net.segs.map((s, i) => ({ done: st.done.has(i), p: P.slice(at, (at += s.line.length)) })), foot: "Schienennetz: BAV",
    stats: [["Gefahren", `${num(st.km)} km`], ["Bahnnetz", `${num(st.total)} km`], ["Kantone komplett", `${st.full} von ${st.cantons.length}`]], name: "komposition-schweiz-freifahren.png", title: "Schweiz freifahren",
    share: `${name}: ${pct(st.part, 1)} vom Schweizer Bahnnetz gefahren\n${location.origin + location.pathname}#/netz/${uid}` };
}
