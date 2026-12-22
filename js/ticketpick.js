// Billett auswählen: Feld (Einchecken, Bearbeiten), Fenster für eine Fahrt und für viele Fahrten auf einmal.
import { sb } from "./api.js";
import { mine, load } from "./store.js";
import { html } from "./lib/util.js";
import { sheet, toast } from "./ui.js";
import { TICKETS, ticketOf, ticketName, pickTrips } from "./lib/tickets.js";

/** Auswahl mit «Anderes …». Der Wert steht immer im Textfeld (id bzw. name), sichtbar ist es nur bei «Anderes». */
export function ticketField(value = "", { id = "", name = "ticket" } = {}) {
  const other = !!value && !TICKETS.some(([k]) => k === value);
  return html`<div class="tk"><select data-tk id="${(id || "tk-" + name)}-s">${TICKETS.map(([k, l]) => html`<option value="${k}" ${!other && k === value ? "selected" : ""}>${l}</option>`)}<option value="*" ${other ? "selected" : ""}>Anderes …</option></select>
    <input id="${id || "tk-" + name}" name="${name}" maxlength="60" placeholder="Name des Billetts" aria-label="Name des Billetts" value="${value}" ${other ? "" : "hidden"}></div>`;
}
document.addEventListener("change", (e) => {
  const s = e.target.closest?.("[data-tk]"); if (!s) return;
  const i = s.parentElement.querySelector("input"), other = s.value === "*";
  i.hidden = !other; i.value = other ? "" : s.value; if (other) i.focus();
});

const klass = (v, keep) => html`<label class="f" for="tk-class">Klasse</label><select name="class" id="tk-class">${keep ? html`<option value="*">Nicht ändern</option>` : ""}<option value="">Wie meine Abos</option>${["1. Klasse", "2. Klasse"].map((c) => html`<option ${v === c ? "selected" : ""}>${c}</option>`)}</select>`;
async function save(ids, ticket, cls) {
  for (let i = 0; i < ids.length; i += 500) { const { error } = await sb.rpc("set_trip_tickets", { p_ids: ids.slice(i, i + 500), p_ticket: ticket, p_class: cls }); if (error) throw new Error(error.message); }
}

/** Fenster «Billett» für eine eigene Fahrt */
export function editTicket(t) {
  const s = sheet(html`<h3>Billett für diese Fahrt</h3><form>
    <label class="f" for="tk-ticket-s">Billett</label>${ticketField(ticketOf(t))}
    ${klass(t.details?.class || "", false)}
    <label class="f" for="tk-price">Selbst bezahlt, CHF (freiwillig)</label><input id="tk-price" name="price" type="number" min="0" step="0.05" inputmode="decimal" value="${t.price ?? ""}">
    <p class="mu" style="font-size:13px;margin:6px 0 0">Bei Tageskarte und Sparbillett braucht es den Preis zum Rechnen. Bei einer Tageskarte reicht er bei einer Fahrt des Tages. Den Preis siehst nur du, das Billett sehen auch die anderen.</p>
    <button class="btn" style="margin-top:14px">Speichern</button></form>`);
  s.el.querySelector("form").onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), price = String(f.get("price") || "").trim(), btn = e.target.querySelector("button:not([type=button])"); btn.disabled = true;
    try {
      await save([t.id], String(f.get("ticket") || "").trim(), String(f.get("class") || ""));
      const r = price === String(t.price ?? "") ? {} : price === "" ? await sb.from("trip_prices").delete().eq("trip_id", t.id) : await sb.from("trip_prices").upsert({ trip_id: t.id, price: +price });
      if (r.error) throw new Error(r.error.message);
    } catch (er) { btn.disabled = false; return toast("Nicht gespeichert: " + er.message); }
    s.close(); toast("Gespeichert"); await load();
  };
}

/** Fenster «Billette zuordnen»: gleiches Billett für alle eigenen Fahrten eines Zeitraums */
export function editManyTickets(year = "") {
  const s = sheet(html`<h3>Billette zuordnen</h3><form>
    <p class="mu" style="margin:0">Gleiches Billett für alle Fahrten in einem Zeitraum.</p>
    <div class="row" style="gap:8px"><div class="grow"><label class="f" for="tk-from">Von</label><input id="tk-from" name="from" type="date" value="${year ? `${year}-01-01` : ""}"></div><div class="grow"><label class="f" for="tk-to">Bis</label><input id="tk-to" name="to" type="date" value="${year ? `${year}-12-31` : ""}"></div></div>
    <label class="f" for="tk-ticket-s">Billett</label>${ticketField("GA")}
    ${klass("*", true)}
    <label class="chk"><input type="checkbox" name="only" checked>Nur Fahrten ohne Billett</label>
    <p class="mu" style="font-size:13px;margin:6px 0 0">Das Billett sehen auch die anderen bei deinen öffentlichen Fahrten.</p>
    <button class="btn" style="margin-top:14px" data-tkgo></button></form>`);
  const form = s.el.querySelector("form"), go = form.querySelector("[data-tkgo]");
  const list = () => { const f = new FormData(form); return pickTrips(mine(), { from: f.get("from"), to: f.get("to"), only: !!f.get("only") }); };
  const count = () => { const n = list().length; go.disabled = !n; go.textContent = n ? `Für ${n} ${n === 1 ? "Fahrt" : "Fahrten"} setzen` : "Keine Fahrten in diesem Zeitraum"; };
  form.addEventListener("input", count); form.addEventListener("change", count); count();
  form.onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(form), L = list(), tk = String(f.get("ticket") || "").trim(), c = String(f.get("class") || ""); if (!L.length) return;
    go.disabled = true; go.textContent = "Wird gespeichert …";
    try { await save(L.map((t) => t.id), tk, c === "*" ? null : c); } catch (er) { count(); await load(); return toast("Nicht alles gespeichert: " + er.message); }
    s.close(); toast(`${ticketName(tk)}: ${L.length} ${L.length === 1 ? "Fahrt" : "Fahrten"}`); await load();
  };
}
