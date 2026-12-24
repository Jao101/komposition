// Verbindung zur Android-App (android/). Wird nur dort geladen: Die App legt window.KompApp an (postMessage/onmessage, nur für unsere Adresse).
// Hierher gehört nur, was der Browser in der App nicht kann: laufende Fahrt als Live-Mitteilung, Teilen, Speichern, Bildschirm anlassen.
import { sb, SB_URL } from "./api.js";
import { S, on, mine } from "./store.js";
import { toast } from "./ui.js";
import { delayOf } from "./live.js";
import { lineNo, lineKind } from "./lib/format.js";

const app = window.KompApp, post = (m) => app.postMessage(JSON.stringify(m));
const WORD = { B: "Bus", NFB: "Bus", BUS: "Bus", T: "Tram", TRAM: "Tram", BAT: "Schiff", GB: "Seilbahn" };
const keys = {};
let last = "", asking = false, state = { notify: false };
export const nativeState = () => state;

/** Eigene Fahrten, die laufen oder in den nächsten 24 Stunden kommen, für die Live-Mitteilung. */
export function tripsForApp(trips, now = Date.now()) {
  const ms = (d) => Date.parse(d || "") || 0;
  return trips.filter((t) => ms(t.dep) && ms(t.arr) > ms(t.dep) && ms(t.arr) + delayOf(t) * 6e4 > now - 3e5 && ms(t.dep) < now + 864e5).sort((a, b) => ms(a.dep) - ms(b.dep)).slice(0, 10).map((t) => {
    const c = String(t.category || "").trim(), w = WORD[c.toUpperCase()], n = lineNo(t);
    return { id: t.id, l: (w ? `${w} ${n}` : c + n).trim() || "Zug", c: w ? "bus" : lineKind(c), a: t.from_station, b: t.to_station, dep: ms(t.dep), arr: ms(t.arr), d: delayOf(t), s: (t.stops || []).filter((s) => ms(s.t)).map((s) => ({ n: s.n, t: ms(s.t) })) };
  });
}

async function fetchKeys(ids) {
  if (asking) return;
  asking = true;
  try {
    const { data: { session } } = await sb.auth.getSession(); if (!session) return;
    const r = await fetch(`${SB_URL}/functions/v1/live-push?` + new URLSearchParams({ open: ids.join(",") }), { headers: { Authorization: "Bearer " + session.access_token }, signal: AbortSignal.timeout(9e3) });
    if (r.ok) Object.assign(keys, (await r.json()).k);
  } catch { /* ohne Netz: Die Mitteilung läuft nach Fahrplan, beim nächsten Mal neu */ } finally { asking = false; }
}

async function sync() {
  if (!S.me) { if (last) { last = ""; post({ t: "trips", list: [] }); } return; } // abgemeldet
  if (!S.loaded) return;
  const send = () => {
    const list = tripsForApp(mine()).map((t) => ({ ...t, k: keys[t.id] || "" })), s = JSON.stringify(list);
    if (s !== last) { last = s; post({ t: "trips", list }); }
    return list;
  };
  const miss = send().filter((t) => !t.k && /^\d+$/.test(t.id)).map((t) => t.id);
  if (miss.length && navigator.onLine) { await fetchKeys(miss); if (S.me) send(); }
}

const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = no; r.readAsDataURL(blob); });
/** Was dem eingebauten Browser fehlt, über die App anbieten; der Rest der Seiten merkt davon nichts. */
function fill() {
  const def = (o, k, v) => Object.defineProperty(o, k, { value: v, configurable: true, writable: true });
  def(navigator, "canShare", (d) => !d?.files || d.files.every((f) => f.type.startsWith("image/")));
  def(navigator, "share", async (d) => { const f = d.files?.[0]; post({ t: "share", title: d.title || "", text: d.text || "", url: d.url || "", ...(f ? { name: f.name, type: f.type, data: await b64(f) } : {}) }); });
  if (!navigator.wakeLock) def(navigator, "wakeLock", { request: async () => { post({ t: "awake", on: true }); return { addEventListener() {}, release: async () => post({ t: "awake", on: false }) }; } });
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { // «Speichern» von selbst erzeugten Dateien (CSV, Bild)
    if (!this.download || !this.href.startsWith("blob:")) return click.call(this);
    const name = this.download; fetch(this.href).then((r) => r.blob()).then(async (b) => post({ t: "save", name, type: b.type.split(";")[0] || "application/octet-stream", data: await b64(b) })).catch(() => {});
  };
}

/** Neuere App-Datei auf dem Server? { code, name } oder null. Apps vor 2.3 (v < 5) können sich noch nicht selbst aktualisieren. */
export async function newerApp() { const n = state.v >= 5 ? await online() : null; return n?.code > state.v ? n : null; }
async function online() { const r = await fetch("app/version.json", { signal: AbortSignal.timeout(9e3) }).catch(() => null); return r?.ok ? r.json().catch(() => null) : null; }
export const updateApp = () => post({ t: "update" });
let checked = 0;
async function whatsNew() { // einmal nach jedem Update sagen, was neu ist (up: nicht frisch installiert)
  const was = +localStorage.getItem("komp-appv") || (state.up ? 1 : 0);
  if (!state.v || was === state.v) return;
  localStorage.setItem("komp-appv", state.v); if (!was || was > state.v) return;
  const n = await online(); toast(`Aktualisiert auf ${state.name}${n?.code === state.v && n.news ? `: ${n.news}` : ""}`, { label: "OK", fn() {} });
}
async function offerUpdate() { // beim Öffnen, höchstens einmal pro Stunde
  if (!state.v || Date.now() - checked < 36e5) return;
  checked = Date.now(); const n = await newerApp();
  if (n) toast(`App-Version ${n.name} ist da.`, { label: "Aktualisieren", fn: updateApp });
}
export const askNotify = () => post({ t: "perm" });

if (app) {
  app.onmessage = (e) => { try { state = { ...state, ...JSON.parse(e.data) }; document.dispatchEvent(new Event("kompapp")); whatsNew(); offerUpdate(); } catch { /* unbekannt */ } };
  fill(); on(sync); sync(); post({ t: "hello" });
  // Farbe der Statusleiste wie die Kopfzeile (main.js ändert sie auf der Live-Seite)
  const metas = [...document.querySelectorAll("meta[name=theme-color]")], bar = () => post({ t: "bar", c: metas.find((m) => !m.media || matchMedia(m.media).matches)?.content || "#ffffff" });
  metas.forEach((m) => new MutationObserver(bar).observe(m, { attributes: true, attributeFilter: ["content"] })); matchMedia("(prefers-color-scheme:dark)").addEventListener("change", bar); bar();
  setInterval(sync, 6e4); document.addEventListener("visibilitychange", () => { if (!document.hidden) { sync(); post({ t: "hello" }); } });
}
