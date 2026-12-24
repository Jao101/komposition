// Eigene Billette, Pässe und Tages-Upgrades (Tabelle «passes», nur eigene, supabase/migrations/20261222150000_passes.sql) und ihre Fenster und Karten.
import { sb } from "./api.js";
import { S, emit, mine, load } from "./store.js";
import { html } from "./lib/util.js";
import { sheet, toast, confirmSheet } from "./ui.js";
import { dateDe, dateShort, hm } from "./lib/format.js";
import { TICKETS, ticketOf, ticketName } from "./lib/tickets.js";
import { PRESETS, AREAS, passStats, passOf, passDays, openPass, openFor, endAfter, monthOf, abroad, upgradeOn, today, money } from "./lib/passes.js";

const KEY = "komp-passes";
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: S.me?.id, passes: S.passes })); } catch { /* voll oder privat */ } };
try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); if (c?.passes) { S.passes = c.passes; S.passesUid = c.uid; S.passesOk = true; } } catch { /* kaputt */ }
const tidy = (p) => ({ ...p, price: p.price == null ? null : +p.price, currency: p.currency || "CHF", area: p.area || "all" });

export async function loadPasses() {
  if (!S.me) return;
  if (S.passesUid && S.passesUid !== S.me.id) S.passes = [];
  const r = await sb.from("passes").select("*").order("starts_on");
  if (r.error) { if (/passes|relation|schema cache|does not exist/i.test(r.error.message || "")) S.passesOk = false; return; } // ohne Netz: alter Stand bleibt
  S.passesOk = true; S.passes = (r.data || []).map(tidy); S.passesUid = S.me.id; keep();
}
export const myPasses = () => (S.passesOk && S.passesUid === S.me?.id ? S.passes || [] : []);
export async function store(row, id) {
  const { data, error } = id ? await sb.from("passes").update(row).eq("id", id).select("*") : await sb.from("passes").insert(row).select("*");
  if (error) throw new Error(error.message);
  S.passes = [...myPasses().filter((p) => p.id !== data[0].id), tidy(data[0])].sort((a, b) => (a.starts_on < b.starts_on ? -1 : 1)); S.passesUid = S.me.id; keep(); emit();
  return tidy(data[0]);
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

/** Billett (und Klasse, null: unverändert) für eigene Fahrten setzen */
export async function saveTickets(ids, ticket, cls) {
  for (let i = 0; i < ids.length; i += 500) { const { error } = await sb.rpc("set_trip_tickets", { p_ids: ids.slice(i, i + 500), p_ticket: ticket, p_class: cls }); if (error) throw new Error(error.message); }
}

const fahrten = (n) => `${n} ${n === 1 ? "Fahrt" : "Fahrten"}`;
const when = (p) => (p.starts_on === p.ends_on ? dateDe(p.starts_on) : `${dateDe(p.starts_on)} bis ${dateDe(p.ends_on)}`);
/** Karte «Meine Billette und Pässe» auf der Seite «Abos und Kosten» */
export function passCard() {
  if (!S.passesOk) return "";
  const T = mine(), all = myPasses(), P = all.filter((p) => p.kind === "pass").reverse(), o = openPass(T, all);
  const row = (p) => { const s = passStats(p, T, all), over = p.days && s.used > p.days, free = openFor(p, T).length;
    return html`<div class="p-pa"><div class="row"><b class="grow ell">${p.name}</b><button class="btn q sm" data-passedit="${p.id}" aria-label="${p.name} ändern">Ändern</button></div>
      <div class="mu">${when(p)}${p.class ? ` · ${p.class}` : ""}${p.price != null ? html` · <span class="nw">${money(p.price, p.currency)}</span>` : ""}</div>
      ${p.days ? html`<div class="pbar" role="img" aria-label="${s.used} von ${p.days} Reisetagen"><i style="width:${Math.min(100, Math.round(s.used / p.days * 100))}%"></i></div>` : ""}
      <div>${p.days ? `${s.used} von ${p.days} Reisetagen gebraucht · ` : s.used > 1 ? `${s.used} Reisetage · ` : ""}${fahrten(s.trips)}</div>
      ${s.perTrip != null ? html`<div>${s.used > 1 ? html`<b>${money(s.perDay, p.currency)}</b> pro Reisetag · ` : ""}<b>${money(s.perTrip, p.currency)}</b> pro Fahrt</div>` : p.price == null ? html`<div class="mu">Preis eintragen, dann siehst du die Kosten pro Tag und Fahrt.</div>` : ""}
      ${over ? html`<div class="warn">Mehr Tage als im Pass. Wähle aus, welche Fahrten zählen.</div>` : ""}
      ${p.days && passDays(p, T, all).length ? html`<button class="btn s sm" data-passfit="${p.id}">Fahrten auswählen</button>` : ""}
      ${free && !p.days ? html`<button class="btn s sm" data-passfit="${p.id}">${free === 1 ? "1 passende Fahrt ohne Billett" : `${free} passende Fahrten ohne Billett`}</button>` : ""}</div>`; };
  return html`<div class="card p-pass"><h3>Meine Billette und Pässe</h3>
    ${P.length ? "" : html`<p class="mu" style="margin:0">Billett gekauft, zum Beispiel ein Baden-Württemberg-Ticket, eine Tageskarte oder Interrail? Einmal erfassen, dann schlägt die App es bei deinen Fahrten vor.</p>`}
    ${P.slice(0, 3).map(row)}${P.length > 3 ? html`<details class="more"><summary>${P.length - 3} ältere</summary>${P.slice(3).map(row)}</details>` : ""}
    ${o ? html`<p class="mu">${fahrten(o.n)} mit ${o.name} ohne Pass. Erfasse den Pass, dann rechnet die App die Kosten pro Tag aus.</p>` : ""}
    <button class="btn s sm" data-passadd>Billett hinzufügen</button></div>`;
}

/** Fenster: passende Fahrten ohne Billett zuordnen */
export function assignPass(p) {
  if (p.days) return pickTrips(p.id);
  const L = openFor(p, mine()).sort((a, b) => (a.t.dep || a.t.traveled_on) < (b.t.dep || b.t.traveled_on) ? -1 : 1); if (!L.length) return;
  const s = sheet(html`<h3>${p.name}: passende Fahrten</h3><form><p class="mu" style="margin:0">Diese Fahrten haben noch kein Billett. Mit welchen warst du mit «${p.name}» unterwegs?</p>
    ${L.map(({ t, auto }) => html`<label class="chk"><input type="checkbox" name="t" value="${t.id}" ${auto ? "checked" : ""}><span class="grow">${t.from_station} → ${t.to_station}<span class="mu" style="display:block">${dateShort(t.traveled_on)}</span></span></label>`)}
    <button class="btn" style="margin-top:14px">Zuordnen</button></form>`);
  s.el.querySelector("form").onsubmit = async (e) => {
    e.preventDefault(); const ids = new FormData(e.target).getAll("t").map(Number), b = e.target.querySelector(".btn"); if (!ids.length) return s.close();
    b.disabled = true; try { await saveTickets(ids, p.name, p.class || null); } catch (er) { b.disabled = false; return toast("Nicht gespeichert: " + er.message); }
    s.close(); toast(`${p.name}: ${fahrten(ids.length)}`); await load();
  };
}

/** Fenster: Welche Fahrten im Zeitraum waren mit dem Pass? Höchstens an so vielen Tagen, wie er Reisetage hat. */
function pickTrips(id) {
  const all = myPasses(), p = all.find((x) => x.id === id), L = p ? passDays(p, mine(), all) : [], X = L.flatMap((d) => d.trips); if (!L.length) return;
  const s = sheet(html`<h3>${p.name}: Fahrten auswählen</h3><form><p class="mu" style="margin:0">Mit welchen Fahrten warst du mit «${p.name}» unterwegs? Hier sind alle vom ${dateDe(p.starts_on)} bis ${dateDe(p.ends_on)}.</p>
    ${L.map((d) => html`<div class="row pk-day"><b class="grow">${dateShort(d.day)}</b><button type="button" class="btn q sm" data-day="${d.day}"></button></div>
      ${d.trips.map(({ t, on }) => html`<label class="chk"><input type="checkbox" name="t" value="${t.id}" data-on="${d.day}" ${on ? "checked" : ""}><span class="grow">${t.from_station} → ${t.to_station}<span class="mu" style="display:block">${[t.dep ? hm(t.dep) : "", ticketName(ticketOf(t), abroad(t) === false)].filter(Boolean).join(" · ")}</span></span></label>`)}`)}
    <div class="pk-foot"><div data-off hidden><label class="f" for="pd-other">Billett für die abgewählten Fahrten</label><select id="pd-other" name="other">${TICKETS.filter(([k]) => k !== "Interrail").map(([k, l]) => html`<option value="${k}" ${k === "Einzelbillett" ? "selected" : ""}>${l}</option>`)}</select></div>
    <p data-count role="status"></p><button class="btn">Speichern</button></div></form>`);
  const form = s.el.querySelector("form"), btn = form.querySelector(".btn:not([type=button])"), boxes = [...form.querySelectorAll("[name=t]")], of = (day) => boxes.filter((b) => b.dataset.on === day);
  const days = () => new Set(boxes.filter((b) => b.checked).map((b) => b.dataset.on)).size, picked = () => new Set(boxes.filter((b) => b.checked).map((b) => +b.value));
  const show = () => {
    const n = days(), over = n - p.days, c = form.querySelector("[data-count]"), P = picked();
    c.textContent = `${fahrten(P.size)} an ${n} von ${p.days} Reisetagen.${over > 0 ? ` Wähle noch ${over === 1 ? "1 Tag" : `${over} Tage`} ab.` : ""}`; c.className = over > 0 ? "warn" : "mu";
    btn.disabled = over > 0; form.querySelector("[data-off]").hidden = !X.some(({ t, on }) => on && !P.has(t.id));
    form.querySelectorAll("[data-day]").forEach((b) => { const full = of(b.dataset.day).every((x) => x.checked); b.textContent = full ? "Tag abwählen" : "Ganzer Tag"; b.setAttribute("aria-label", `${dateShort(b.dataset.day)}: ${b.textContent}`); });
  };
  form.addEventListener("change", show); show();
  form.addEventListener("click", (e) => { const b = e.target.closest("[data-day]"); if (!b) return; const B = of(b.dataset.day), to = !B.every((x) => x.checked); B.forEach((x) => { x.checked = to; }); boxes[0].dispatchEvent(new Event("change", { bubbles: true })); });
  form.onsubmit = async (e) => {
    e.preventDefault(); const P = picked(), n = days(), add = X.filter(({ t, on }) => !on && P.has(t.id)).map(({ t }) => t), off = X.filter(({ t, on }) => on && !P.has(t.id)).map(({ t }) => t.id);
    const put = [[off, form.elements.other.value, null], [add.filter((t) => t.details?.class || !p.class).map((t) => t.id), p.name, null], [add.filter((t) => !t.details?.class && p.class).map((t) => t.id), p.name, p.class]].filter(([ids]) => ids.length); // Klasse der Fahrt bleibt, wenn sie schon eingetragen ist
    btn.disabled = true;
    try { for (const x of put) await saveTickets(...x); } catch (er) { btn.disabled = false; return toast("Nicht gespeichert: " + er.message); }
    await s.close(); toast(`${p.name}: ${fahrten(P.size)} an ${n} von ${p.days} Reisetagen`); if (put.length) await load();
  };
}

/** Fenster: Billett oder Pass erfassen oder ändern. day: Vorgabe für das Datum, done(p): nach dem Speichern (sonst werden passende Fahrten angeboten) */
export function editPass(id = null, { day = "", done } = {}) {
  const p = myPasses().find((x) => x.id === id), o = p || day ? null : openPass(mine(), myPasses()), d = day || today();
  const v = p || { name: o?.name || "", class: "", price: null, currency: o || !day ? "CHF" : "EUR", area: o || !day ? "all" : "abroad", days: o?.days || "", starts_on: o?.starts_on || d, ends_on: o?.ends_on || d };
  const s = sheet(html`<h3>${p ? "Billett ändern" : "Billett hinzufügen"}</h3><form>
    <label class="f" for="pa-name">Name</label><input id="pa-name" name="name" maxlength="60" required autocomplete="off" list="pa-list" placeholder="z. B. Baden-Württemberg-Ticket" value="${v.name}"><datalist id="pa-list">${PRESETS.map(([n]) => html`<option value="${n}">`)}</datalist>
    <div class="row" style="gap:8px"><div class="grow"><label class="f" for="pa-price">Preis</label><input id="pa-price" name="price" type="number" min="0" step="0.01" inputmode="decimal" value="${v.price ?? ""}"></div>
      <div><label class="f" for="pa-cur">Währung</label><select id="pa-cur" name="currency">${["CHF", "EUR", "GBP"].map((c) => html`<option ${v.currency === c ? "selected" : ""}>${c}</option>`)}</select></div></div>
    <div class="row" style="gap:8px"><div class="grow"><label class="f" for="pa-from">Gültig von</label><input id="pa-from" name="from" type="date" required value="${v.starts_on}"></div><div class="grow"><label class="f" for="pa-to">Gültig bis</label><input id="pa-to" name="to" type="date" required value="${v.ends_on}"></div></div>
    <div class="chips" style="margin-top:8px">${[[0, "1 Tag"], [1, "1 Monat"], [2, "2 Monate"], [3, "3 Monate"]].map(([n, l]) => html`<button type="button" class="chip" data-months="${n}">${l}</button>`)}</div>
    <label class="f" for="pa-area">Gilt</label><select id="pa-area" name="area">${AREAS.map(([k, l]) => html`<option value="${k}" ${v.area === k ? "selected" : ""}>${l}</option>`)}</select>
    <div class="row" style="gap:8px"><div class="grow"><label class="f" for="pa-class">Klasse</label><select id="pa-class" name="class"><option value="">–</option>${["1. Klasse", "2. Klasse"].map((c) => html`<option ${v.class === c ? "selected" : ""}>${c}</option>`)}</select></div>
      <div class="grow"><label class="f" for="pa-days">Anzahl Reisetage</label><input id="pa-days" name="days" type="number" min="1" max="366" inputmode="numeric" placeholder="alle" value="${v.days ?? ""}"></div></div>
    <p class="mu" style="font-size:13px;margin:8px 0 0">Reisetage nur bei Pässen wie Interrail ausfüllen. Den Preis siehst nur du.</p>
    <button class="btn" style="margin-top:14px">Speichern</button>${p ? html`<button type="button" class="btn q" data-passdel>Löschen</button>` : ""}</form>`);
  const form = s.el.querySelector("form"), F = form.elements;
  // Bekannter Name: Währung, Gebiet und Dauer gleich passend setzen
  F.name.addEventListener("input", () => {
    const x = !p && PRESETS.find(([n]) => n.toLowerCase() === F.name.value.trim().toLowerCase()); if (!x) return;
    F.area.value = x[1]; F.currency.value = x[2]; if (F.from.value && x[3] === "day") F.to.value = F.from.value; if (F.from.value && x[3] === "month") [F.from.value, F.to.value] = monthOf(F.from.value);
  });
  let span = !p && v.starts_on === v.ends_on; // ein Tag: das Enddatum geht mit
  F.from.addEventListener("change", () => { if (span || F.to.value < F.from.value) F.to.value = F.from.value; }); F.to.addEventListener("change", () => { span = false; });
  form.addEventListener("click", async (e) => {
    const m = e.target.closest("[data-months]");
    if (m) { if (F.from.value) { span = m.dataset.months === "0"; F.to.value = span ? F.from.value : endAfter(F.from.value, +m.dataset.months); } return; }
    if (e.target.closest("[data-passdel]") && (await confirmSheet("Billett löschen?", "Die Fahrten und ihre Billette bleiben.", "Löschen"))) { try { await remove(p.id); s.close(); toast("Gelöscht"); } catch (er) { toast(er.message); } }
  });
  form.onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(form), g = (k) => String(f.get(k) || "").trim();
    if (g("to") < g("from")) return toast("«Gültig bis» liegt vor «Gültig von».");
    const btn = form.querySelector(".btn:not([type=button])"); btn.disabled = true; let n;
    try { n = await store({ kind: "pass", name: g("name"), class: g("class"), price: g("price") === "" ? null : +g("price"), currency: g("currency"), area: g("area"), days: +g("days") || null, starts_on: g("from"), ends_on: g("to") }, p?.id); }
    catch (er) { btn.disabled = false; return toast("Nicht gespeichert: " + er.message); }
    await s.close(); toast("Gespeichert"); if (done) done(n); else if (!p || (n.days && passStats(myPasses().find((x) => x.id === n.id), mine(), myPasses()).used > n.days)) assignPass(n);
  };
}
