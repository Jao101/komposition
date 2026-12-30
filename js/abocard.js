// Karte «Meine Abos» (Seite «Abos und Kosten» und «Reise planen»): Klasse, GA, Halbtax, GA Night, Strecken-Abos.
import { html, debounce } from "./lib/util.js";
import { hasAbo, aboText } from "./lib/fares.js";
import { myAbos, saveAbos, routeAbo } from "./fares.js";
import { planOrt, searchStations } from "./api.js";
import { toast } from "./ui.js";

export const ABOS = [["ga", "GA", "auch GA FVP"], ["ht", "Halbtax", ""], ["night", "GA Night", "19 bis 5 Uhr, am Wochenende bis 7 Uhr, 2. Klasse"]];
export const ABO_NOTE = "Gilt auf allen deinen Geräten, andere sehen es nicht. Verbund-Abos mit Zonen (zum Beispiel ZVV) kennt die App noch nicht.";
const st = { open: false, busy: false };
export function aboCard(extra = "") {
  const a = myAbos(), old = document.querySelector("details.pl-abo"); if (old) st.open = old.open; // «toggle» kommt erst danach: beim Neuzeichnen gilt, was gerade zu sehen ist
  return html`<details class="card pl-abo" ${st.open ? "open" : ""}><summary><span class="grow"><b>Meine Abos</b><span class="mu">${hasAbo(a) ? aboText(a) : "Kein Abo"} · ${a.kl}. Klasse</span></span><span class="lk">Ändern</span></summary>
      <div class="seg" role="group" aria-label="Klasse">${["2", "1"].map((k) => html`<button class="${a.kl === k ? "on" : ""}" data-kl="${k}" aria-pressed="${String(a.kl === k)}">${k}. Klasse</button>`)}</div>
      ${ABOS.map(([k, l, t]) => html`<label class="chk set-chk"><input type="checkbox" data-abo="${k}" ${a[k] ? "checked" : ""}><span>${l}${t ? html`<span class="mu">${t}</span>` : ""}</span></label>`)}
      <h3>Strecken-Abo</h3>
      ${a.routes.map((r, i) => html`<div class="row pl-ra"><span class="grow">${r.from} – ${r.to}${r.via ? ` über ${r.via}` : ""}<span class="mu">${r.ids.length} Halte</span></span><button class="btn q sm" data-radel="${i}" aria-label="Strecke ${r.from} bis ${r.to} löschen">Löschen</button></div>`)}
      <div class="pl-raf"><input id="rafrom" list="ralst" aria-label="Strecken-Abo von" placeholder="Von" autocomplete="off"><input id="rato" list="ralst" aria-label="Strecken-Abo nach" placeholder="Nach" autocomplete="off"><input id="ravia" list="ralst" aria-label="Strecken-Abo über (freiwillig)" placeholder="Über (freiwillig)" autocomplete="off"><button class="btn s sm" data-raadd ${st.busy ? "disabled" : ""}>${st.busy ? "Sucht …" : "Hinzufügen"}</button></div><datalist id="ralst"></datalist>
      <p class="mu pl-note">${ABO_NOTE}</p></details>${extra}`;
}

/** Strecken-Abo suchen: [von, nach, über] → { r: Strecke oder null, err } */
export async function findRoute(n) {
  try { const [a, b, v] = await Promise.all(n.map(async (x) => (x ? planOrt((await searchStations(x))[0]) : null))); if (!a || !b || (n[2] && !v)) return { r: null, err: "Bahnhof nicht gefunden." }; return { r: await routeAbo(a, b, v), err: "Keine Verbindung für diese Strecke gefunden." }; }
  catch { return { r: null, err: "Der Fahrplan-Dienst antwortet gerade nicht. Versuch es nochmals." }; }
}

/** Knöpfe und Felder der Karte. changed(): nach jeder Änderung (Seite neu zeichnen). */
export function bindAbos(main, changed) {
  const val = (id) => main.querySelector("#" + id)?.value.trim() || "";
  const set = (f) => { const a = myAbos(); f(a); saveAbos(a); st.open = true; changed(); };
  const fill = debounce(async (s) => {
    if (s.length < 2) return;
    let L = []; try { L = await searchStations(s); } catch { return; }
    const d = main.querySelector("#ralst"); if (d) d.innerHTML = String(html`${L.slice(0, 8).map((x) => html`<option value="${x.name}">`)}`);
  }, 250);
  async function addRoute() {
    const n = ["rafrom", "rato", "ravia"].map(val); if (!n[0] || !n[1]) { toast("Von und Nach ausfüllen."); return; }
    st.busy = true; const btn = main.querySelector("[data-raadd]"); btn.disabled = true; btn.textContent = "Sucht …"; const { r, err } = await findRoute(n);
    st.busy = false;
    if (r) return main.isConnected ? set((a) => a.routes.push(r)) : undefined;
    const b2 = main.querySelector("[data-raadd]"); if (b2) { b2.disabled = false; b2.textContent = "Hinzufügen"; } toast(err);
  }
  main.addEventListener("toggle", (e) => { if (e.target.classList?.contains("pl-abo")) st.open = e.target.open; }, true);
  main.addEventListener("change", (e) => { const k = e.target.dataset?.abo; if (k) set((a) => { a[k] = e.target.checked; }); });
  main.addEventListener("input", (e) => { if (e.target.closest?.(".pl-raf")) fill(e.target.value.trim()); });
  main.addEventListener("keydown", (e) => { if (e.key === "Enter" && /^ra(from|to|via)$/.test(e.target.id) && !st.busy) { e.preventDefault(); addRoute(); } });
  main.addEventListener("click", (e) => {
    const d = e.target.closest("button")?.dataset; if (!d) return;
    if (d.kl) set((a) => { a.kl = d.kl; }); else if (d.radel) set((a) => a.routes.splice(+d.radel, 1)); else if (d.raadd !== undefined) addRoute();
  });
}
