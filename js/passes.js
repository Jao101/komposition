// Eigene Pässe und Tages-Upgrades (Tabelle «passes», nur eigene, supabase/migrations/20261222150000_passes.sql) und ihre Fenster und Karten.
import { sb } from "./api.js";
import { S, emit, mine } from "./store.js";
import { html } from "./lib/util.js";
import { sheet, toast, confirmSheet } from "./ui.js";
import { dateDe } from "./lib/format.js";
import { chf } from "./lib/fares.js";
import { passStats, openPass, endAfter, upgradeOn, today } from "./lib/passes.js";

const KEY = "komp-passes";
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: S.me?.id, passes: S.passes })); } catch { /* voll oder privat */ } };
try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); if (c?.passes) { S.passes = c.passes; S.passesUid = c.uid; S.passesOk = true; } } catch { /* kaputt */ }
const tidy = (p) => ({ ...p, price: p.price == null ? null : +p.price });

export async function loadPasses() {
  if (!S.me) return;
  if (S.passesUid && S.passesUid !== S.me.id) S.passes = [];
  const r = await sb.from("passes").select("*").order("starts_on");
  if (r.error) { if (/passes|relation|schema cache|does not exist/i.test(r.error.message || "")) S.passesOk = false; return; } // ohne Netz: alter Stand bleibt
  S.passesOk = true; S.passes = (r.data || []).map(tidy); S.passesUid = S.me.id; keep();
}
export const myPasses = () => (S.passesOk && S.passesUid === S.me?.id ? S.passes || [] : []);
async function store(row, id) {
  const { data, error } = id ? await sb.from("passes").update(row).eq("id", id).select("*") : await sb.from("passes").insert(row).select("*");
  if (error) throw new Error(error.message);
  S.passes = [...myPasses().filter((p) => p.id !== data[0].id), tidy(data[0])].sort((a, b) => (a.starts_on < b.starts_on ? -1 : 1)); S.passesUid = S.me.id; keep(); emit();
}
async function remove(id) {
  const { error } = await sb.from("passes").delete().eq("id", id); if (error) throw new Error(error.message);
  S.passes = myPasses().filter((p) => p.id !== id); keep(); emit();
}
/** Tages-Upgrade setzen (Preis in Franken) oder mit null entfernen */
export async function setUpgrade(day, price) {
  const u = upgradeOn(day, myPasses());
  if (price === null) return u ? remove(u.id) : undefined;
  if (!u || u.price !== price) await store({ kind: "upgrade", name: "Tages-Upgrade", class: "1. Klasse", price, starts_on: day, ends_on: day }, u?.id);
}

/** Karte «Meine Pässe» auf der Seite «Ich»; leer, wenn es nichts zu zeigen gibt */
export function passCard() {
  if (!S.passesOk) return "";
  const T = mine(), P = myPasses().filter((p) => p.kind === "pass"), o = openPass(T, myPasses());
  if (!P.length && !o) return "";
  return html`<div class="card p-pass"><h3>Meine Pässe</h3>
    ${P.slice().reverse().map((p) => { const s = passStats(p, T), over = p.days && s.used > p.days;
      return html`<div class="p-pa"><div class="row"><b class="grow ell">${p.name}</b><button class="btn q sm" data-passedit="${p.id}" aria-label="${p.name} ändern">Ändern</button></div>
        <div class="mu">${dateDe(p.starts_on)} bis ${dateDe(p.ends_on)}${p.class ? ` · ${p.class}` : ""}${p.price != null ? ` · ${chf(p.price)}` : ""}</div>
        ${p.days ? html`<div class="pbar" role="img" aria-label="${s.used} von ${p.days} Reisetagen"><i style="width:${Math.min(100, Math.round(s.used / p.days * 100))}%"></i></div>` : ""}
        <div>${p.days ? `${s.used} von ${p.days} Reisetagen gebraucht` : `${s.used} ${s.used === 1 ? "Reisetag" : "Reisetage"}`} · ${s.trips} ${s.trips === 1 ? "Fahrt" : "Fahrten"}</div>
        ${s.perDay != null ? html`<div><b>${chf(s.perDay)}</b> pro Reisetag · <b>${chf(s.perTrip)}</b> pro Fahrt</div>` : p.price == null ? html`<div class="mu">Preis eintragen, dann siehst du die Kosten pro Tag und Fahrt.</div>` : ""}
        ${over ? html`<div class="warn">Mehr Tage als im Pass. Stimmt das Billett bei allen Fahrten?</div>` : ""}</div>`; })}
    ${o ? html`<p class="mu">${o.n} ${o.n === 1 ? "Fahrt" : "Fahrten"} mit ${o.name} ohne Pass. Trage den Pass ein, dann rechnet die App die Kosten pro Tag aus.</p>` : ""}
    <button class="btn s sm" data-passadd>Pass hinzufügen</button></div>`;
}

/** Fenster: Pass anlegen oder ändern */
export function editPass(id = null) {
  const p = myPasses().find((x) => x.id === id), o = p ? null : openPass(mine(), myPasses());
  const v = p || { name: o?.name || "Interrail", class: "", price: null, days: o?.days || "", starts_on: o?.starts_on || today(), ends_on: o?.ends_on || endAfter(today(), 1) };
  const s = sheet(html`<h3>${p ? "Pass ändern" : "Pass hinzufügen"}</h3><form>
    <label class="f" for="pa-name">Name</label><input id="pa-name" name="name" maxlength="60" required value="${v.name}">
    <div class="row" style="gap:8px"><div class="grow"><label class="f" for="pa-price">Preis, CHF</label><input id="pa-price" name="price" type="number" min="0" step="0.05" inputmode="decimal" value="${v.price ?? ""}"></div>
      <div class="grow"><label class="f" for="pa-days">Reisetage im Pass</label><input id="pa-days" name="days" type="number" min="1" max="366" inputmode="numeric" placeholder="alle" value="${v.days ?? ""}"></div></div>
    <label class="f" for="pa-class">Klasse</label><select id="pa-class" name="class"><option value="">–</option>${["1. Klasse", "2. Klasse"].map((c) => html`<option ${v.class === c ? "selected" : ""}>${c}</option>`)}</select>
    <div class="row" style="gap:8px"><div class="grow"><label class="f" for="pa-from">Gültig von</label><input id="pa-from" name="from" type="date" required value="${v.starts_on}"></div><div class="grow"><label class="f" for="pa-to">Gültig bis</label><input id="pa-to" name="to" type="date" required value="${v.ends_on}"></div></div>
    <div class="chips" style="margin-top:8px">${[1, 2, 3].map((n) => html`<button type="button" class="chip" data-months="${n}">${n} ${n === 1 ? "Monat" : "Monate"}</button>`)}</div>
    <p class="mu" style="font-size:13px;margin:8px 0 0">Zum Pass zählen alle Fahrten in diesem Zeitraum, bei denen das Billett gleich heisst. Den Pass siehst nur du.</p>
    <button class="btn" style="margin-top:14px">Speichern</button>${p ? html`<button type="button" class="btn q" data-passdel>Pass löschen</button>` : ""}</form>`);
  const form = s.el.querySelector("form");
  form.addEventListener("click", async (e) => {
    const m = e.target.closest("[data-months]"), F = form.elements;
    if (m) { if (F.from.value) F.to.value = endAfter(F.from.value, +m.dataset.months); return; }
    if (e.target.closest("[data-passdel]") && (await confirmSheet("Pass löschen?", "Die Fahrten und ihre Billette bleiben.", "Löschen"))) { try { await remove(p.id); s.close(); toast("Pass gelöscht"); } catch (er) { toast(er.message); } }
  });
  form.onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(form), g = (k) => String(f.get(k) || "").trim();
    if (g("to") < g("from")) return toast("«Gültig bis» liegt vor «Gültig von».");
    const btn = form.querySelector(".btn:not([type=button])"); btn.disabled = true;
    try { await store({ kind: "pass", name: g("name"), class: g("class"), price: g("price") === "" ? null : +g("price"), days: +g("days") || null, starts_on: g("from"), ends_on: g("to") }, p?.id); }
    catch (er) { btn.disabled = false; return toast("Nicht gespeichert: " + er.message); }
    s.close(); toast("Gespeichert");
  };
}
