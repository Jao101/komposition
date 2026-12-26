// Versuch «Laufruhe messen»: Handy eine Minute flach auf den Tisch legen, der Wert kommt zur Fahrt (details.ruhe).
// Vorerst nur für ein Konto sichtbar; auf anderen Geräten zum Testen mit localStorage komp-ruhe = 1.
import { sb } from "./api.js";
import { S, mine, realId, tripById } from "./store.js";
import { html } from "./lib/util.js";
import { messung, ruheOf, ruheText, nachTyp, WARMUP, DAUER } from "./lib/ruhe.js";

const KEY = "komp-ruhe-wart"; // gemessen, aber noch nicht gespeichert (Tunnel, kein Netz)
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export const ruheAn = () => String(S.me?.id || "").startsWith("2da7ea44") || get("komp-ruhe") === "1";
export const ruheGeht = () => ruheAn() && "DeviceMotionEvent" in window;

const WARUM = {
  flach: "Leg das Handy flach hin, zum Beispiel auf den Tisch.", bewegt: "Das Handy wurde bewegt. Lass es während der Messung liegen.",
  sensor: "Dein Gerät liefert keine Bewegungsdaten.", nein: "Der Bewegungssensor ist nicht erlaubt. Erlaube ihn in den Einstellungen des Browsers und versuch es nochmals.", weg: "Die App war nicht im Vordergrund. Lass sie während der Messung offen.",
  steht: "Der Zug fuhr kaum. Miss nochmals, wenn er schnell fährt.",
};
let run = null, res = null; // laufende Messung; letztes Ergebnis { id, v } oder { id, err }
export const ruheRest = () => (run ? String(Math.max(0, Math.ceil((run.end - Date.now()) / 1000))) : "");
export function ruheStop(err = "") {
  if (!run) return;
  const r = run; run = null;
  window.removeEventListener("devicemotion", r.on); document.removeEventListener("visibilitychange", r.hid); clearInterval(r.iv);
  if (err) res = { id: r.id, err }; r.changed();
}
/** Messung starten (muss direkt aus einem Tipp kommen, sonst fragt das iPhone nicht). kmh(): Tempo vom GPS oder null. */
export async function ruheStart(id, kmh, changed) {
  if (run) return;
  res = null;
  try { if (typeof DeviceMotionEvent.requestPermission === "function" && (await DeviceMotionEvent.requestPermission()) !== "granted") throw 0; }
  catch { res = { id, err: "nein" }; return changed(); }
  if (run) return;
  const m = messung(), speeds = [], t0 = Date.now(), r = run = { id, changed, end: t0 + WARMUP + DAUER };
  r.on = (e) => { const a = e.accelerationIncludingGravity, bad = a && a.x != null && m.add(a.x, a.y, a.z, e.timeStamp); if (bad) ruheStop(bad); };
  r.hid = () => { if (document.hidden) ruheStop("weg"); };
  window.addEventListener("devicemotion", r.on); document.addEventListener("visibilitychange", r.hid);
  r.iv = setInterval(() => {
    const now = Date.now(), v = kmh(); if (v != null) speeds.push(v);
    if (now - t0 > WARMUP + 3000 && !m.n) return ruheStop("sensor");
    if (now < r.end) return;
    const w = m.wert(), sp = speeds.length ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : null;
    if (w == null) return ruheStop("sensor");
    if (sp != null && sp < 30) return ruheStop("steht");
    ruheStop(); res = { id, v: w }; warte([...wartend(), { id, m: { v: w, at: new Date(now).toISOString(), ...(sp != null ? { kmh: sp } : {}) } }]);
    changed(); ruheSenden().then((ok) => ok && changed());
  }, 500);
  changed();
}
const wartend = () => { try { return JSON.parse(get(KEY)) || []; } catch { return []; } };
const warte = (L) => { try { if (L.length) localStorage.setItem(KEY, JSON.stringify(L)); else localStorage.removeItem(KEY); } catch { /* privat */ } };
let busy = false;
/** Gemessene Werte zur Fahrt speichern. Neuere Angaben der Fahrt bleiben. */
export async function ruheSenden() {
  if (busy || navigator.onLine === false || !wartend().length) return false;
  busy = true; let ok = false;
  try {
    for (const w of wartend()) {
      const done = () => warte(wartend().filter((x) => x.m.at !== w.m.at));
      const id = realId(w.id); if (tripById(w.id)?.wait) continue; // Check-in selbst noch nicht gesendet
      const { data, error } = await sb.from("trips").select("details").eq("id", id).maybeSingle();
      if (error) break;
      if (!data) { done(); continue; } // Fahrt gibt es nicht mehr
      const old = Array.isArray(data.details?.ruhe) ? data.details.ruhe : [], ruhe = old.some((x) => x.at === w.m.at) ? old : [...old, w.m].slice(-20);
      const u = await sb.from("trips").update({ details: { ...(data.details || {}), ruhe } }).eq("id", id);
      if (u.error) break;
      done(); const t = mine().find((x) => x.id === id); if (t) t.details = { ...(t.details || {}), ruhe }; ok = true;
    }
  } catch { /* kein Netz: später nochmals */ } finally { busy = false; }
  return ok;
}
const fahrten = (n) => (n === 1 ? "1 Fahrt" : `${n} Fahrten`);
/** Stand auf der Live-Seite (nur während und nach einer Messung) oder null: { run: Restsekunden } | { err } | { v, offen, typen: [{ typ, v, n }] }. typOf(t) → Fahrzeugtyp */
export function ruheInfo(x, typOf) {
  if (!ruheGeht()) return null;
  if (run?.id === x.id) return { run: ruheRest() };
  if (res?.id !== x.id) return null;
  if (res.err) return { err: WARUM[res.err] };
  const L = nachTyp(mine(), typOf), zahl = (v) => v.toFixed(2).replace(".", ",");
  return { v: ruheText(res.v), offen: wartend().some((w) => w.id === x.id) ? "Wird gespeichert, sobald wieder Netz da ist." : "", typen: L.length > 1 ? L.map((r) => ({ typ: r.typ, n: fahrten(r.n), v: zahl(r.v) })) : [] };
}
export function ruheCard(x, typOf) {
  const r = ruheInfo(x, typOf); if (!r) return "";
  if (r.run != null) return html`<div class="card" style="margin-bottom:10px" data-ruhecard><h3>Laufruhe</h3><div>Leg das Handy flach auf den Tisch und lass es liegen. Noch <b data-dyn="ruhe">${r.run}</b> Sekunden.</div><button class="btn s sm" data-ruhestop style="margin-top:10px">Abbrechen</button></div>`;
  if (r.err) return html`<div class="card" style="margin-bottom:10px" data-ruhecard role="alert"><h3>Messung nicht möglich</h3><div>${r.err}</div></div>`;
  return html`<div class="card" style="margin-bottom:10px" data-ruhecard><h3>Laufruhe</h3><div>Diese Messung: <b>${r.v}</b></div>${r.offen ? html`<div class="mu">${r.offen}</div>` : ""}
    ${r.typen.length ? html`<div class="list" style="margin-top:8px">${r.typen.map((y) => html`<div class="li" style="padding:6px 0"><span class="grow ell">${y.typ}</span><span class="mu">${y.n}</span><b>${y.v}</b></div>`)}</div>` : ""}</div>`;
}
export const ruheBereit = () => ruheGeht() && !run;
export const ruheKnopf = () => (ruheBereit() ? html`<button class="btn s" data-ruhe>Laufruhe messen</button>` : "");
/** Zeile für Fahrt- und Fahrzeugseite oder "". */
export const ruheZeile = (t) => { const r = ruheAn() && ruheOf(t); return r ? ruheText(r.v) : ""; };
export const ruheTyp = (typ, typOf) => { const r = ruheAn() && nachTyp(mine(), typOf).find((x) => x.typ === typ); return r ? `Laufruhe im Schnitt ${ruheText(r.v)}, ${fahrten(r.n)}` : ""; };
