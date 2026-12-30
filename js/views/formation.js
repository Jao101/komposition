// Zug-Grafik «schlichte Leiste»: die Fahrzeuge als flache Kästchen, darunter das Perron mit Sektoren und Zugängen (Lift, Rolltreppe, Treppe, Rampe), Fahrtrichtung als Pfeil.
// Eingabe: Liste aus sectorOrder(coachLayout(...)) (Perron-Reihenfolge, A links, mit .dir). Eigene, schlichte Symbole (keine Emojis).
import { html, raw } from "../lib/util.js";
import { sectorSpan, sectorBand } from "../lib/coaches.js";
import { secList } from "../lib/access.js";
import { LOAD } from "../lib/board.js";

const S = (d, label) => raw(`<svg class="fzi" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><title>${label}</title>${d}</svg>`);
/** Symbole: Rollstuhl, Velo, Familie, Business, Kinderwagen, Speisewagen. */
export const FZ_ICON = {
  wheelchair: ["Rollstuhl", '<circle cx="7" cy="2.6" r="1.3" fill="currentColor" stroke="none"/><path d="M7 4.5v4.2h3.6l1.6 3.6M7 6.6h3"/><path d="M5 7.6a3.6 3.6 0 1 0 5 4.4"/>'],
  bike: ["Velo", '<circle cx="4" cy="11" r="2.8"/><circle cx="12" cy="11" r="2.8"/><path d="M4 11l2.6-5h4.2L12 11M6.6 6 8.5 11h1.2M9.5 4.2h1.6"/>'],
  family: ["Familienzone", '<circle cx="5" cy="3.4" r="1.6"/><circle cx="11.5" cy="6.4" r="1.3"/><path d="M2.5 14V8.6a2.5 2.5 0 0 1 5 0V14M9.6 14v-3.4a1.9 1.9 0 0 1 3.8 0V14"/>'],
  business: ["Businesszone", '<rect x="2" y="5" width="12" height="8.5" rx="1.5"/><path d="M5.6 5V3.4h4.8V5M2 9h12"/>'],
  stroller: ["Kinderwagen", '<path d="M2.5 3h1.6l1.4 6.5h7l1-4.5H5"/><circle cx="6" cy="12.6" r="1.3"/><circle cx="11.5" cy="12.6" r="1.3"/>'],
  dining: ["Speisewagen", '<path d="M4.5 2v12M3 2v3.5a1.5 1.5 0 0 0 3 0V2M11.5 14V2c-1.8 1-2.5 3-2.5 5.5h2.5"/>'],
};
/** Zugänge am Perron, Buchstaben wie in js/lib/access.js. */
export const ACC_ICON = {
  L: '<rect x="2.5" y="1.5" width="11" height="13" rx="1.5"/><path d="M5.8 7 8 4.6 10.2 7M5.8 9.4 8 11.8l2.2-2.4"/>',
  E: '<path d="M1.5 13.5h3l7-7h3M6.5 5.5l4-4M7.6 1.5h2.9v2.9"/>',
  T: '<path d="M1.5 13.5h3.3v-3.3h3.3V6.9h3.3V3.6h3.1"/>',
  R: '<path d="M1.5 12.5h13V5z"/>',
};
const accIcon = (k) => raw(`<svg class="fzi" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ACC_ICON[k]}</svg>`);
export const fzIcon = (k) => S(FZ_ICON[k][1], FZ_ICON[k][0]);
/** Symbole eines Fahrzeugs als Schlüssel von FZ_ICON. */
export const carIcons = (c) => [c.restaurant && c.cls !== "WR" && "dining", c.wheelchair && "wheelchair", c.bikes && "bike", c.family && "family", c.business && "business", c.stroller && !c.wheelchair && "stroller"].filter(Boolean);
export const clsText = (c) => (c.kind === "lok" ? "Lok" : c.art ? c.art : c.cls === "WR" ? "Speisewagen" : c.declass ? "2. Klasse (deklassiert)" : c.cls === "1/2" ? "1. und 2. Klasse" : c.cls ? `${c.cls}. Klasse` : "Wagen");

/** Kleine Zeile im Kästchen: Klasse unter der Wagennummer, «dekl.» wenn die 1. Klasse als 2. fährt */
export const carSmall = (c) => (c.kind === "lok" ? "" : [c.nr && c.cls && c.cls !== "WR" && `${c.cls}. Kl.`, c.declass && "dekl."].filter(Boolean).join(" "));
/** Beschriftung über dem Zug: Ziel des Zugteils oder «Modul». → [{ t, w }], leer wenn es nichts anzuschreiben gibt */
export function stripParts(L, part = () => "") {
  const P = [];
  for (const c of L) { const to = part(c), t = to ? `→ ${to}` : c.modul ? "Modul" : "", w = Math.round(c.len * PX) + (c.gapLeft ? 6 : 0), l = P.at(-1); if (l && l.t === t) l.w += w; else P.push({ t, w }); }
  return P.some((x) => x.t) ? P : [];
}
export const PX = 2.6; // Pixel pro Meter
const OUT = 36; // Breite eines Sektors neben dem Zug
/**
 * Das Perron unter dem Zug: Sektoren in Pixeln mit ihren Zugängen. acc = { A: "LT", … } (accessAt) oder null.
 * Zugänge in Sektoren, wo der Zug nicht steht, kommen links oder rechts dazu. → { cells: [{ s, w, k, me, out }], left: Versatz des Zuges, right, h: Höhe }
 */
export function perron(L, acc = null, mine = null) {
  const cells = sectorBand(L.map((c) => (c.gapLeft ? { ...c, len: c.len + 6 / PX } : c))).map((b) => ({ s: b.s, w: Math.round(b.len * PX), k: (b.s && acc?.[b.s]) || "", me: !!mine && mine.sectors.includes(b.s), out: false }));
  const S = cells.map((c) => c.s).filter(Boolean).sort(), side = (f) => (S.length ? Object.keys(acc || {}).filter(f).sort().map((s) => ({ s, w: OUT, k: acc[s], me: false, out: true })) : []);
  const l = side((s) => s < S[0]), r = side((s) => s > S.at(-1)), all = [...l, ...cells, ...r];
  const lines = Math.max(0, ...all.map((c) => Math.ceil(c.k.length / Math.max(1, Math.floor((c.w - 4) / 17)))));
  return { cells: all, left: l.length * OUT, right: r.length * OUT, h: 24 + lines * 18 };
}
/**
 * Leiste: L = Perron-Reihenfolge, acc = Zugänge am Gleis ({ A: "LT" } oder null), mine/sel = Fahrzeug oder null, isShort(c) = fährt nicht bis zum Ziel.
 * part(c) = Ziel des Zugteils, zu dem der Wagen gehört (Flügelzug).
 * Vorne (Fahrtrichtung) bekommt das Fahrzeug eine runde Spitze und der Pfeil steht auf dieser Seite.
 */
export function trainStrip(L, { acc = null, mine = null, sel = null, isShort = () => false, part = () => "" } = {}) {
  // Zugteile (Flügelzug): Ziel über den Wagen, zusammenhängende Wagen gemeinsam
  const P = stripParts(L, part);
  const W = Math.round(L.reduce((n, c) => n + c.len, 0) * PX + 8 + (L.filter((c) => c.gapLeft).length * 6));
  const B = perron(L, acc, mine);
  const front = L.dir === "right" ? L.length - 1 : L.dir === "left" ? 0 : -1;
  const arrow = L.dir ? html`<div class="fz-dir fz-${L.dir}">${L.dir === "left" ? "‹‹ " : ""}Fahrtrichtung${L.dir === "right" ? " ››" : ""}</div>` : "";
  return html`${arrow}<div class="pf-wrap"><div class="pf" style="width:${W + B.left + B.right}px">
    ${P.length ? html`<div class="pf-to" style="margin-left:${B.left}px">${P.map((x) => html`<span class="${x.t ? "on" : ""}" style="width:${x.w}px">${x.t}</span>`)}</div>` : ""}
    <div class="pf-train" style="margin-left:${B.left}px">${L.map((c, i) => {
      const ic = carIcons(c), big = c.kind === "lok" ? "" : c.cls === "WR" ? "" : c.nr || c.cls || "";
      return html`<button class="pf-car ${c.kind} cls${c.cls.replace("/", "")} ${i === front ? "front front-" + L.dir : ""} ${c === mine ? "me" : ""} ${c === sel ? "sel" : ""} ${c.closed ? "closed" : ""} ${c.gapLeft ? "gap" : ""} ${isShort(c) ? "short" : ""}"
        style="width:${Math.round(c.len * PX) - 2}px" data-car="${c.pos}" aria-label="${c.nr ? `Wagen ${c.nr}, ` : ""}${clsText(c)}, Sektor ${c.sector || "unbekannt"}${ic.length ? ", " + ic.map((k) => FZ_ICON[k][0]).join(", ") : ""}${c.closed ? ", geschlossen" : ""}${c === mine ? ", dein Wagen" : ""}">
        ${c === mine ? html`<span class="me-tag">Du</span>` : ""}
        <b>${c.kind === "lok" ? "Lok" : c.cls === "WR" ? fzIcon("dining") : c.closed ? "zu" : big}</b>${carSmall(c) ? html`<small>${carSmall(c)}</small>` : ""}
        ${ic.filter((k) => !(k === "dining" && c.cls === "WR")).length ? html`<span class="ic">${ic.map((k) => fzIcon(k))}</span>` : ""}</button>`;
    })}</div>
    <div class="pf-band" style="height:${B.h}px">${B.cells.map((b) => html`<span class="${b.me ? "me" : ""} ${b.out ? "out" : ""}" style="width:${b.w}px">${b.s}${b.k ? html`<i>${[...b.k].map(accIcon)}</i>` : ""}</span>`)}</div></div></div>`;
}

/** Zugänge unter der Leiste: Symbol, Name und Sektoren; dazu, was beim eigenen Wagen ist. a = accInfo(...) oder null */
export const accHtml = (a) => (a ? html`<div class="lv-acc">${a.near ? html`<div class="lv-near">${a.near}</div>` : ""}
    <div class="pf-legend">${a.rows.map((r) => html`<span>${accIcon(r.k)}${r.name} ${secList(r.sec)}</span>`)}</div>
    <div class="mu lv-accsrc">Zugänge: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, Sektoren: SBB · kann unvollständig sein</div></div>` : "");

/** Auslastung laut Prognose: pro Klasse drei Balken und Text. o = occAt(...), n = Haltname */
export const occTitle = (o, n) => `Auslastung ${o.arr ? "bis" : "ab"} ${n}`;
export const occPeak = (o) => (o.peak ? `Ab ${o.peak.n} ist die 2. Klasse ${LOAD[o.peak.l]}.` : "");
export const occHtml = (o, n) => (o ? html`<div class="occ"><div class="occ-t">${occTitle(o, n)} <span class="mu">· Prognose: opentransportdata.swiss</span></div>
    ${o.rows.map((r) => html`<div class="occ-r"><span>${r.c}</span><span class="occ-b l${r.l}" aria-hidden="true"><i></i><i></i><i></i></span><b>${LOAD[r.l]}</b></div>`)}
    ${o.peak ? html`<div class="occ-p">${occPeak(o)}</div>` : ""}</div>` : "");

/** Legende: nur, was in der Leiste vorkommt. */
export function stripLegend(L, mine) {
  const keys = [...new Set(L.flatMap(carIcons))];
  const items = [mine && html`<span><b class="pf-sw me"></b>Dein Wagen</span>`,
    L.some((c) => c.cls === "1" || c.cls === "1/2") && html`<span><b class="pf-sw cls1"></b>1. Klasse</span>`,
    ...keys.map((k) => html`<span>${fzIcon(k)}${FZ_ICON[k][0]}</span>`)].filter(Boolean);
  return items.length ? html`<div class="pf-legend">${items}</div>` : "";
}

// «Wagen 18» / «Wagen 18–20»
const nrs = (C) => { const n = C.map((c) => +c.nr).filter(Boolean).sort((a, b) => a - b); return !n.length ? "" : n.length === 1 ? `Wagen ${n[0]}` : n.at(-1) - n[0] === n.length - 1 ? `Wagen ${n[0]}–${n.at(-1)}` : `Wagen ${n.join(", ")}`; };
function extra(W) {
  const D = W.filter((c) => c.declass), M = W.filter((c) => c.modul), t = (C) => [nrs(C), sectorSpan(C) && `Sektor ${sectorSpan(C)}`].filter(Boolean).join(", ");
  return [M.length && `Modul: ${t(M)}`, D.length && `Deklassiert: ${t(D)}`].filter(Boolean);
}
/** Kurz für den Perron: «1. Klasse: Sektor A · Velo: Sektor D · Speisewagen: Sektor B · Rollstuhl: Sektor C» (nur was es gibt). */
export function stripSummary(L) {
  const W = L.filter((c) => c.kind !== "lok"), at = (f) => sectorSpan(W.filter(f));
  return [["1. Klasse", (c) => c.cls === "1" || c.cls === "1/2"], ["Speisewagen", (c) => c.restaurant], ["Velo", (c) => c.bikes], ["Rollstuhl", (c) => c.wheelchair], ["Familienzone", (c) => c.family]]
    .map(([t, f]) => [t, at(f)]).filter(([, s]) => s).map(([t, s]) => `${t}: Sektor ${s}`).concat(extra(W));
}
