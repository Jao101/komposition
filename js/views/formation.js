// Zug-Grafik «schlichte Leiste»: Sektoren oben, darunter die Fahrzeuge als flache Kästchen, Fahrtrichtung als Pfeil.
// Eingabe: Liste aus sectorOrder(coachLayout(...)) (Perron-Reihenfolge, A links, mit .dir). Eigene, schlichte Symbole (keine Emojis).
import { html, raw } from "../lib/util.js";
import { sectorSpan } from "../lib/coaches.js";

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
export const fzIcon = (k) => S(FZ_ICON[k][1], FZ_ICON[k][0]);
/** Symbole eines Fahrzeugs als Schlüssel von FZ_ICON. */
export const carIcons = (c) => [c.restaurant && c.cls !== "WR" && "dining", c.wheelchair && "wheelchair", c.bikes && "bike", c.family && "family", c.business && "business", c.stroller && !c.wheelchair && "stroller"].filter(Boolean);
export const clsText = (c) => (c.kind === "lok" ? "Lok" : c.cls === "WR" ? "Speisewagen" : c.cls === "1/2" ? "1. und 2. Klasse" : c.cls ? `${c.cls}. Klasse` : "Wagen");

const PX = 2.6; // Pixel pro Meter
/**
 * Leiste: L = Perron-Reihenfolge, band = sectorBand(L), mine/sel = Fahrzeug oder null, isShort(c) = fährt nicht bis zum Ziel.
 * part(c) = Ziel des Zugteils, zu dem der Wagen gehört (Flügelzug).
 * Vorne (Fahrtrichtung) bekommt das Fahrzeug eine runde Spitze und der Pfeil steht auf dieser Seite.
 */
export function trainStrip(L, band, { mine = null, sel = null, isShort = () => false, part = () => "" } = {}) {
  // Zugteile (Flügelzug): Ziel über den Wagen, zusammenhängende Wagen gemeinsam
  const P = []; for (const c of L) { const to = part(c) || "", w = Math.round(c.len * PX) + (c.gapLeft ? 6 : 0), l = P.at(-1); if (l && l.to === to) l.w += w; else P.push({ to, w }); }
  const W = Math.round(L.reduce((n, c) => n + c.len, 0) * PX + 8 + (L.filter((c) => c.gapLeft).length * 6));
  const front = L.dir === "right" ? L.length - 1 : L.dir === "left" ? 0 : -1;
  const arrow = L.dir ? html`<div class="fz-dir fz-${L.dir}">${L.dir === "left" ? "‹‹ " : ""}Fahrtrichtung${L.dir === "right" ? " ››" : ""}</div>` : "";
  return html`${arrow}<div class="pf-wrap"><div class="pf" style="width:${W}px">
    ${P.some((x) => x.to) ? html`<div class="pf-to">${P.map((x) => html`<span class="${x.to ? "on" : ""}" style="width:${x.w}px">${x.to ? `→ ${x.to}` : ""}</span>`)}</div>` : ""}
    <div class="pf-band">${band.map((b) => html`<span style="width:${Math.round(b.len * PX)}px">${b.s}</span>`)}</div>
    <div class="pf-train">${L.map((c, i) => {
      const ic = carIcons(c), big = c.kind === "lok" ? "" : c.cls === "WR" ? "" : c.nr || c.cls || "";
      const small = c.nr && c.kind !== "lok" && c.cls && c.cls !== "WR" ? `${c.cls}. Kl.` : "";
      return html`<button class="pf-car ${c.kind} cls${c.cls.replace("/", "")} ${i === front ? "front front-" + L.dir : ""} ${c === mine ? "me" : ""} ${c === sel ? "sel" : ""} ${c.closed ? "closed" : ""} ${c.gapLeft ? "gap" : ""} ${isShort(c) ? "short" : ""}"
        style="width:${Math.round(c.len * PX) - 2}px" data-car="${c.pos}" aria-label="${c.nr ? `Wagen ${c.nr}, ` : ""}${clsText(c)}, Sektor ${c.sector || "unbekannt"}${ic.length ? ", " + ic.map((k) => FZ_ICON[k][0]).join(", ") : ""}${c.closed ? ", geschlossen" : ""}${c === mine ? ", dein Wagen" : ""}">
        ${c === mine ? html`<span class="me-tag">Du</span>` : ""}
        <b>${c.kind === "lok" ? "Lok" : c.cls === "WR" ? fzIcon("dining") : c.closed ? "zu" : big}</b>${small ? html`<small>${small}</small>` : ""}
        ${ic.filter((k) => !(k === "dining" && c.cls === "WR")).length ? html`<span class="ic">${ic.map((k) => fzIcon(k))}</span>` : ""}</button>`;
    })}</div></div></div>`;
}

/** Legende: nur, was in der Leiste vorkommt. */
export function stripLegend(L, mine) {
  const keys = [...new Set(L.flatMap(carIcons))];
  const items = [mine && html`<span><b class="pf-sw me"></b>Dein Wagen</span>`,
    L.some((c) => c.cls === "1" || c.cls === "1/2") && html`<span><b class="pf-sw cls1"></b>1. Klasse</span>`,
    ...keys.map((k) => html`<span>${fzIcon(k)}${FZ_ICON[k][0]}</span>`)].filter(Boolean);
  return items.length ? html`<div class="pf-legend">${items}</div>` : "";
}

/** Kurz für den Perron: «1. Klasse: Sektor A · Velo: Sektor D · Speisewagen: Sektor B · Rollstuhl: Sektor C» (nur was es gibt). */
export function stripSummary(L) {
  const W = L.filter((c) => c.kind !== "lok"), at = (f) => sectorSpan(W.filter(f));
  return [["1. Klasse", (c) => c.cls === "1" || c.cls === "1/2"], ["Speisewagen", (c) => c.restaurant], ["Velo", (c) => c.bikes], ["Rollstuhl", (c) => c.wheelchair], ["Familienzone", (c) => c.family]]
    .map(([t, f]) => [t, at(f)]).filter(([, s]) => s).map(([t, s]) => `${t}: Sektor ${s}`);
}
