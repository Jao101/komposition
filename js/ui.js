import { html, raw, str, esc } from "./lib/util.js";
import { hue, initials, hm, dateShort, duration, minutes, num, ago } from "./lib/format.js";
import { typeFor, typeOf } from "./lib/types.js";

const svg = (d, extra = "") => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`);
export const icon = {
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
  back: svg('<path d="m15 18-6-6 6-6"/>'),
  heart: svg('<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z"/>'),
  chat: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
};

export const avatar = (name, cls = "", uid = "") => html`<span class="av ${cls}" ${uid ? raw(`data-uid="${esc(uid)}"`) : ""} style="background:hsl(${hue(name)} 55% 42%)">${initials(name)}</span>`;

export function lineBadge(t) {
  const c = String(t.category || "").toUpperCase();
  const k = ["IC", "ICE", "EC", "TGV", "RJ", "RJX"].includes(c) ? "ic" : c.startsWith("S") ? "s" : ["RE", "PE"].includes(c) ? "re" : ["IR", "IRE"].includes(c) ? "ir" : "";
  const label = (t.category || "") + (t.line || (t.train && !/^\d{3,}$/.test(t.train) ? t.train : ""));
  return html`<span class="ln ${k}">${label || "Zug"}</span>`;
}

export const delayText = (d) => d > 0 ? html`<span class="${d >= 5 ? "bad" : "warn"}">+${d}'</span>` : html`<span class="ok">pünktlich</span>`;

/** Fahrzeugtyp-Anzeige einer Fahrt. */
export const vtype = (t) => t.vehicle_type || typeFor(t.vehicle_numbers || [], t.operator);

export function vehicleLinks(nums) {
  return nums.map((n) => /^\d{3} \d{3}$/.test(n) ? html`<a class="tag" href="#/fahrzeug/${encodeURIComponent(n)}">🚆 ${n}</a>` : html`<span class="tag">🚆 ${n}</span>`);
}

export const emptyBox = (emoji, text) => html`<div class="empty"><b>${emoji}</b>${text}</div>`;

// ---- Toast / Sheet ----
let tt;
export function toast(t) {
  const el = document.getElementById("toast");
  el.textContent = t; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => (el.hidden = true), 3800);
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
export const resetLayers = () => { layers.length = 0; };
window.addEventListener("popstate", (ev) => {
  if (skip) { skip--; waiters.splice(0).forEach((r) => r()); return; }
  const e = layers.pop();
  if (e) return e.onBack();
  if (ev.state?.komp) history.back(); // übrig gebliebener Eintrag ohne Fenster: überspringen
});

export function sheet(content, { onClose } = {}) {
  const bg = document.createElement("div");
  bg.className = "sheet-bg";
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${str(content)}</div>`;
  let open = true;
  const shut = () => { if (!open) return false; open = false; bg.remove(); onClose?.(); return true; };
  const layer = pushLayer(shut);
  // Schliessen in der App: Fenster weg und Verlaufseintrag entfernen (Promise: erst danach navigieren)
  const close = () => (shut() ? dropLayer(layer) : Promise.resolve());
  bg.addEventListener("click", (e) => { if (e.target === bg) close(); });
  document.body.append(bg);
  return { el: bg.firstChild, close };
}
export const confirmSheet = (title, body, yes = "Ja") => new Promise((res) => {
  let ok = false;
  // «Ja» antwortet erst, wenn das Fenster zu und der Verlauf zurückgesetzt ist (danach darf der Aufrufer navigieren)
  const s = sheet(html`<h3>${title}</h3><p class="mu">${body}</p><button class="btn" data-y>${yes}</button><button class="btn s" data-n>Abbrechen</button>`, { onClose: () => { if (!ok) res(false); } });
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
