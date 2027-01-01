import { html, raw, str, esc, deErr } from "./lib/util.js";
import { hue, initials, hm, dateShort, duration, minutes, num, ago, lineLabel, lineKind } from "./lib/format.js";
import { sheetOut } from "./motion.js";
import { modeOf } from "./lib/modes.js";
import { typeFor, typeOf } from "./lib/types.js";

const svg = (d, extra = "") => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`);
export const icon = {
  // Zeichen von Komposition: ein K aus einer Strecke (Start als Ring, Ziel als Punkt), wie im App-Symbol
  logo: raw('<svg class="mark" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M36 34V66" stroke-linecap="butt"/><path d="M70 27 45 50 70 73"/><circle cx="36" cy="27" r="7.5" stroke-width="6"/><circle cx="36" cy="73" r="10.5" fill="currentColor" stroke="none"/></svg>'),
  sync: svg('<path d="M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4.5v5h5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 19.5v-5h-5"/>'),
  x: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  check: svg('<path d="m5 12 5 5 9-10"/>'),
  pin: svg('<path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  tool: svg('<path d="M14.5 6.5a4 4 0 0 1 5-3.5l-2.5 2.5 1.5 1.5L21 4.5a4 4 0 0 1-5.5 5L7 18a2 2 0 0 1-3-3l8.5-8.5z"/>'),
  lift: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 10 3-3 3 3M9 14l3 3 3-3"/>'),
  route: svg('<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7"/>'),
  ticket: svg('<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10"/>'),
  moon: svg('<path d="M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10z"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
  book: svg('<path d="M5 4h13v16H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM4 18a2 2 0 0 1 2-2h12"/>'),
  bus: svg('<rect x="4" y="4" width="16" height="14" rx="2"/><path d="M4 12h16M7 18v2M17 18v2"/>'),
  ship: svg('<path d="M4 13h16l-2 6H6zM7 13V8h10v5M12 8V4"/>'),
  cable: svg('<path d="M3 6l18-3M12 5v4"/><rect x="5" y="9" width="14" height="10" rx="2"/><path d="M5 14h14"/>'),
  feed: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  map: svg('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  train: svg('<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l2-4M15 21l-2-4"/><circle cx="9" cy="14" r=".6"/><circle cx="15" cy="14" r=".6"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>'),
  trophy: svg('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'),
  cal: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  warn: svg('<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17v.5"/>'),
  share: svg('<path d="M12 15V4M8 8l4-4 4 4M5 12v7h14v-7"/>'),
  back: svg('<path d="m15 18-6-6 6-6"/>'),
  heart: svg('<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z"/>'),
  chat: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
};

export const avatar = (name, cls = "", uid = "") => html`<span class="av ${cls}" ${uid ? raw(`data-uid="${esc(uid)}"`) : ""} style="background:hsl(${hue(name)} 28% 42%)">${initials(name)}</span>`;

/** Farbklasse der Linie: ic, s, re, ir, bus oder leer. */
export const lineClass = (t) => lineKind(t.category) || (modeOf(t.category) === "bus" ? "bus" : "");
export function lineBadge(t) {
  return html`<span class="ln ${lineClass(t)}">${lineLabel(t) || "Zug"}</span>`;
}

export const delayText = (d) => d > 0 ? html`<span class="${d >= 5 ? "bad" : "warn"}">+${d}'</span>` : html`<span class="ok">pünktlich</span>`;

/** Fahrzeugtyp-Anzeige einer Fahrt. */
export const vtype = (t) => t.vehicle_type || typeFor(t.vehicle_numbers || [], t.operator);

export function vehicleLinks(nums) {
  return nums.map((n) => /^\d{3} \d{3}$/.test(n) ? html`<a class="tag" href="#/fahrzeug/${encodeURIComponent(n)}">${n}</a>` : html`<span class="tag">${n}</span>`);
}

export const emptyBox = (text) => html`<div class="empty">${text}</div>`;
/** Kleines Symbol im Text (nur wo es etwas bedeutet). */
export const ic = (k) => html`<span class="i" aria-hidden="true">${icon[k]}</span>`;

// ---- Toast / Sheet ----
let tt;
/** Kurze Meldung. act: { label, fn } = Knopf darin (z. B. «Rückgängig»), dann bleibt sie 8 s stehen. */
export function toast(t, act) {
  const el = document.getElementById("toast");
  el.hidden = false; el.textContent = deErr(t); clearTimeout(tt); tt = setTimeout(() => (el.hidden = true), act ? 8000 : 3800);
  if (act) { const b = document.createElement("button"); b.className = "toast-b"; b.textContent = act.label; b.onclick = () => { el.hidden = true; act.fn(); }; el.append(b); }
}
// ---- Zurück-Taste (Android, Wischgeste, Browser) ----
// Ein offenes Fenster oder ein Check-in-Schritt legt einen Eintrag in den Verlauf. «Zurück» schliesst dann zuerst
// dieses Fenster, statt die Seite zu verlassen. Schliesst man es in der App, wird der Eintrag wieder entfernt.
const layers = [];
let skip = 0, waiters = [];
export function pushLayer(onBack) {
  const e = { onBack };
  layers.push(e);
  history.pushState({ komp: 1 }, "");
  return e;
}
/** Entfernt den Eintrag (und alle darüber), ohne onBack aufzurufen. Wartet, bis der Verlauf zurückgesetzt ist. */
export function dropLayer(e) {
  const i = layers.indexOf(e);
  if (i < 0) return Promise.resolve();
  const n = layers.length - i;
  layers.length = i;
  return new Promise((r) => { skip++; waiters.push(r); history.go(-n); setTimeout(r, 500); });
}
/** Bei einem Seitenwechsel: alte Einträge vergessen. */
export const layerOpen = () => layers.length > 0;
export const resetLayers = () => { layers.length = 0; };
window.addEventListener("popstate", (ev) => {
  if (skip) { skip--; waiters.splice(0).forEach((r) => r()); return; }
  const e = layers.pop();
  if (e) return e.onBack();
  if (ev.state?.komp) history.back(); // übrig gebliebener Eintrag ohne Fenster: überspringen
});

let fid = 0;
/** Beschriftungen (label.f ohne «for») mit dem Feld danach verbinden: für Vorlesehilfen und damit Antippen ins Feld springt. */
export function tieLabels(root) {
  root.querySelectorAll("label.f:not([for])").forEach((l) => {
    const f = l.nextElementSibling; if (l.querySelector("input,select,textarea") || !f?.matches("input,select,textarea")) return;
    f.id ||= "lf" + ++fid; l.htmlFor = f.id;
  });
}

/** Ankunft und Abfahrt an einem Halt untereinander («an 08:02 / ab 08:03»). late: Verspätung in Minuten, ran/rab: erwartete Zeiten (nur wenn später) */
export function anAb(an, ab, z, { late = 0, ran = 0, rab = 0 } = {}) {
  const row = (l, t, r, d) => (t ? html`<span class="mu">${l}</span><span>${hm(t, z)}${r ? html` <b class="bad">${hm(r, z)}</b>` : ""}${d > 0 ? html` <span class="bad">+${d}'</span>` : ""}</span>` : "");
  return an || ab ? html`<span class="anab">${row("an", an, ran, late)}${row("ab", ab, rab, an ? 0 : late)}</span>` : "";
}

export function sheet(content, { onClose } = {}) {
  const bg = document.createElement("div"), before = document.activeElement;
  bg.className = "sheet-bg";
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" tabindex="-1"><button type="button" class="x-btn sheet-x" data-sheetx aria-label="Schliessen">${icon.x}</button>${str(content)}</div>`;
  const box = bg.firstChild, h = box.querySelector("h2,h3");
  if (h) { h.id ||= "lf" + ++fid; box.setAttribute("aria-labelledby", h.id); }
  tieLabels(box);
  let open = true, dirty = false, layer;
  const shut = () => { if (!open) return false; open = false; sheetOut(bg); if (before?.isConnected) before.focus?.({ preventScroll: true }); onClose?.(); return true; };
  // Schliessen in der App: Fenster weg und Verlaufseintrag entfernen (Promise: erst danach navigieren)
  const close = () => (shut() ? dropLayer(layer) : Promise.resolve());
  // Schliessen durch den Nutzer (daneben tippen, ×, Escape, Zurück): bei geänderten Feldern zuerst fragen
  const discard = () => confirmSheet("Änderungen verwerfen?", "Deine Eingaben sind noch nicht gespeichert.", "Verwerfen");
  const ask = async () => { if (!dirty || (await discard())) close(); };
  const onBack = async () => { // «Zurück» hat den Verlaufseintrag schon entfernt
    if (!dirty) return shut();
    layer = pushLayer(onBack); if (await discard()) close();
  };
  layer = pushLayer(onBack);
  box.addEventListener("input", () => (dirty = !!box.querySelector("form")));
  bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-sheetx]")) ask(); });
  bg.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return ask(); }
    if (e.key !== "Tab") return; // Tab bleibt im Fenster
    const F = [...box.querySelectorAll("a[href],button,input,select,textarea,summary")].filter((x) => !x.disabled && x.offsetParent); if (!F.length) return e.preventDefault();
    const a = document.activeElement, first = F[0], last = F.at(-1);
    if (e.shiftKey ? a === first || a === box : a === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  });
  document.body.append(bg);
  box.focus({ preventScroll: true });
  return { el: box, close };
}
/** Auswahl: opts [[Antwort, Beschriftung]], "" = geschlossen */
export const choose = (title, body, opts) => new Promise((res) => {
  let k = "";
  const s = sheet(html`<h3>${title}</h3><p class="mu">${body}</p>${opts.map(([v, t], i) => html`<button class="btn ${i ? "s" : ""}" data-k="${v}">${t}</button>`)}`, { onClose: () => { if (!k) res(""); } });
  s.el.querySelectorAll("[data-k]").forEach((b) => { b.onclick = async () => { k = b.dataset.k; await s.close(); res(k); }; });
});
export const confirmSheet = (title, body, yes = "Ja", no = "Abbrechen") => new Promise((res) => {
  let ok = false;
  // «Ja» antwortet erst, wenn das Fenster zu und der Verlauf zurückgesetzt ist (danach darf der Aufrufer navigieren)
  const s = sheet(html`<h3>${title}</h3><p class="mu">${body}</p><button class="btn" data-y>${yes}</button><button class="btn s" data-n>${no}</button>`, { onClose: () => { if (!ok) res(false); } });
  s.el.querySelector("[data-y]").onclick = async () => { ok = true; await s.close(); res(true); };
  s.el.querySelector("[data-n]").onclick = () => s.close();
});

export function bars(data) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return html`<div class="bars">${data.map((d) => html`<div title="${d.label}: ${d.value}"><span>${d.value || ""}</span><i style="height:${Math.round(d.value / max * 80)}%"></i><span>${d.label}</span></div>`)}</div>`;
}
export function topList(title, list, { link, unit = "×", n = 5 } = {}) {
  if (!list.length) return "";
  const max = list[0][1];
  return html`<div class="card"><h3>${title}</h3>${list.slice(0, n).map(([k, v]) => html`<div style="margin:8px 0"><div class="row"><span class="grow ell">${link ? html`<a href="${link(k)}">${k}</a>` : k}</span><b>${v}${unit}</b></div><div class="meter"><i style="width:${Math.round(v / max * 100)}%"></i></div></div>`)}</div>`;
}
