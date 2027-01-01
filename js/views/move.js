// «Umziehen»: Fahrten von Träwelling (Benutzername oder Verbindung) oder Viaduct (CSV-Export) oder einer CSV-Datei (csvimport.js) übernehmen, mit Vorschau.
// Ablauf in js/umzugseite.js
import { html } from "../lib/util.js";
import { num } from "../lib/format.js";
import { toast } from "../ui.js";
import { trwlAccount, connect } from "../traewelling.js";
import { mv, SOURCES, onMove, setMove, openMove, readTrwl, readViaduct, previewInfo, saveMove, saveText, doneInfo, clashInfo } from "../umzugseite.js";
import { csvCard, bindCsv } from "./csvimport.js";

const tabs = () => html`<div class="seg" role="tablist">${Object.entries(SOURCES).map(([k, l]) => html`<button class="${mv.src === k ? "on" : ""}" data-mvsrc="${k}" role="tab" aria-selected="${String(mv.src === k)}">${l}</button>`)}</div>`;
const errLine = () => (mv.err ? html`<p class="bad" role="alert" style="margin:10px 0 0">${mv.err}</p>` : "");

function introTrwl() {
  const me = trwlAccount()?.user || "";
  return html`<div class="card"><h3 aria-level="2">Deine Fahrten mitnehmen</h3>
  <p class="mu set-lead">${me ? html`Verbunden als <b>@${me}</b>: Die App holt alle deine Fahrten, auch private, mit Strecke, Linie, Verspätung und Notiz.` : "Gib deinen Benutzernamen bei Träwelling ein. Die App holt alle öffentlichen Fahrten mit Strecke, Linie, Verspätung und Notiz."} Nichts wird bei Träwelling geändert.</p>
  <form id="mv-form" class="row" style="gap:8px"><input id="mv-user" class="grow" placeholder="@benutzername" autocomplete="off" autocapitalize="off" spellcheck="false" value="${mv.user || me}" aria-label="Benutzername bei Träwelling" required><button class="btn" style="width:auto">Fahrten holen</button></form>
  ${errLine()}
  ${me ? "" : html`<details class="more"><summary>Private Fahrten?</summary><p class="mu">Fahrten, die bei Träwelling nur für Follower oder privat sind, sieht die App erst, wenn du dein Konto verbindest.</p><button class="btn s sm" data-mvcon>Mit Träwelling verbinden</button></details>`}</div>`;
}

const introVia = () => html`<div class="card"><h3 aria-level="2">Deine Fahrten mitnehmen</h3>
  <ol class="mu set-lead" style="padding-left:18px;margin:0 0 12px"><li>Öffne Viaduct im Browser und geh zu deinen Fahrten.</li><li>Über der Tabelle: als CSV herunterladen.</li><li>Die Datei hier wählen.</li></ol>
  <p class="mu set-lead">Züge, Tram, Metro, Bus und Schiff kommen mit Zeit, Linie, Betreiber, Verspätung, Klasse und Fahrzeugnummer. Die Strecke auf der Karte rechnet die App danach selbst. Hast du eine Fahrt schon, ergänzt die App nur, was fehlt.</p>
  <input type="file" id="mv-file" class="set-file" accept=".csv,text/csv" aria-label="Viaduct-Datei wählen" tabindex="-1"><label for="mv-file" class="btn" id="mv-filebtn" tabindex="0" role="button">Viaduct-Datei wählen</label>
  ${errLine()}</div>`;

function preview() {
  const p = previewInfo();
  if (p.none) return html`<div class="card"><h3>Nichts Neues</h3><p class="mu">${p.none}</p><button class="btn s" data-mvagain>Zurück</button></div>`;
  return html`<div class="card"><h3>${p.title}</h3>
    <div class="kpis">${p.kpis.map(([n, l]) => html`<div class="kpi"><b>${n}</b><span>${l}</span></div>`)}</div>
    <p class="mu">${p.sub}</p>
    <ul class="mv-list">${p.list.map(([t, m]) => html`<li><b>${t}</b><span class="mu">${m}</span></li>`)}${p.more ? html`<li class="mu">${p.more}</li>` : ""}</ul>
    ${p.check ? html`<label class="chk set-chk"><input type="checkbox" id="${mv.src === "trwl" ? "mv-vis" : "mv-pub"}" ${p.on ? "checked" : ""}>${p.check}</label>` : ""}
    <p class="mu set-lead">${p.note}</p>
    <button class="btn" data-mvgo>${p.go}</button> <button class="btn s" data-mvagain style="margin-top:8px">Abbrechen</button></div>`;
}

const loading = () => (mv.src === "trwl"
  ? html`<div class="card"><p><span class="spin"></span> Hole Fahrten von @${mv.user} … <b id="mv-n">${mv.n}</b></p><p class="mu">Bei vielen Fahrten dauert das eine Minute.</p></div>`
  : html`<div class="card"><p><span class="spin"></span> Suche Bahnhöfe … <b id="mv-n">${mv.n}</b> / ${mv.of}</p><p class="mu">Damit die Fahrten auf der Karte erscheinen. Bei vielen Bahnhöfen dauert das eine Minute.</p></div>`);

const ride = (t) => html`<a href="#/fahrt/${t.id}"><b>${t.line}</b> ${t.route} <span class="mu">${t.time}</span></a>`;
function clashCard() {
  const c = clashInfo(), li = (x) => html`<li><span class="mu">${x.day}</span>${x.rides.map(ride)}</li>`;
  return c ? html`<div class="card mv-clash"><h3>${c.title}</h3>
    <p class="mu set-lead">Hier stimmt vielleicht eine Zeit oder ein Zug nicht. Tippe auf eine Fahrt, um sie zu ändern.</p>
    <ul>${c.list.slice(0, 5).map(li)}</ul>${c.list.length > 5 ? html`<details class="more"><summary>${num(c.list.length - 5)} weitere</summary><ul>${c.list.slice(5).map(li)}</ul></details>` : ""}</div>` : "";
}

const page = () => html`<div class="stack set">
  ${mv.phase === "start" ? html`${tabs()}${mv.src === "trwl" ? introTrwl() : mv.src === "via" ? introVia() : csvCard()}` :
    mv.phase === "load" ? loading() :
    mv.phase === "preview" ? preview() :
    mv.phase === "save" ? html`<div class="card"><p><span class="spin"></span> ${saveText()}</p></div>` :
    html`<div class="card"><h3>${doneInfo().fresh ? "✓ Willkommen in Komposition" : "✓ Ergänzt"}</h3><p>${doneInfo().text}</p>${mv.src === "via" && doneInfo().fresh ? html`<p class="mu">Die Strecken rechnet die App jetzt im Hintergrund, solange sie offen ist.</p>` : ""}<div class="set-btns"><a class="btn" href="#/ich">Zu meinem Profil</a><a class="btn s" href="#/rueckblick/${new Date().getFullYear()}">Jahresrückblick</a></div></div>${clashCard()}`}
  ${mv.src === "trwl" ? html`<p class="mu" style="font-size:var(--fs-xs)">Daten von <a href="https://traewelling.de" target="_blank" rel="noopener" style="text-decoration:underline">Träwelling</a>, abgefragt über deren öffentliche Schnittstelle.</p>` : ""}</div>`;

export function moveView(src = "") {
  openMove(src);
  return {
    back: "#/einstellungen/daten", title: "Fahrten übernehmen", html: page,
    busy: () => mv.phase === "load" || mv.phase === "save" || mv.src === "csv",
    refresh: (main) => { if (mv.phase === "done" && main?.querySelector(".mv-clash")) main.innerHTML = String(page()); }, // berichtigte Fahrt kommt erst nach dem Zurückgehen an
    mount(main) {
      onMove((nr) => { if (!main.isConnected) return; if (!nr) main.innerHTML = String(page()); else { const el = main.querySelector("#mv-n"); if (el) el.textContent = mv.n; } });
      bindCsv(main);
      main.addEventListener("submit", (e) => { if (e.target.id !== "mv-form") return; e.preventDefault(); readTrwl(main.querySelector("#mv-user").value); });
      main.addEventListener("keydown", (e) => { if (e.target.id === "mv-filebtn" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); main.querySelector("#mv-file").click(); } });
      main.addEventListener("change", async (e) => {
        if (e.target.id === "mv-vis") mv.keepVis = e.target.checked;
        if (e.target.id === "mv-pub") mv.pub = e.target.checked;
        if (e.target.id === "mv-file" && e.target.files[0]) readViaduct(await e.target.files[0].text());
      });
      main.addEventListener("click", async (e) => {
        if (mv.phase === "done" && e.target.closest(".set-btns a")) Object.assign(mv, { phase: "start", fresh: [] }); // fertig: das nächste Mal wieder von vorn
        const s = e.target.closest("[data-mvsrc]"); if (s) return setMove({ src: s.dataset.mvsrc, err: "" });
        if (e.target.closest("[data-mvcon]")) return connect("#/umzug");
        if (e.target.closest("[data-mvagain]")) return setMove({ phase: "start", err: "" });
        if (e.target.closest("[data-mvgo]")) { const err = await saveMove(); if (err) toast(err); }
      });
    },
  };
}
