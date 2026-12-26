// Fahrten aus einer beliebigen CSV-Datei übernehmen: Datei wählen, Spalten zuordnen, importieren (Teil von «Fahrten übernehmen», Ablauf in js/umzugseite.js)
import { html } from "../lib/util.js";
import { FIELDS } from "../lib/csv.js";
import { toast } from "../ui.js";
import { readCsv, importCsv } from "../umzugseite.js";

export const csvCard = () => html`<div class="card"><h3>Eigene Liste mitnehmen</h3>
  <p class="mu set-lead">Zum Beispiel aus Excel. Nötig sind Datum, Von und Nach. Gibt es Abfahrt und Ankunft, kommen die Uhrzeiten mit. Die Spalten ordnest du danach zu. Importierte Fahrten sind zuerst nur für dich sichtbar.</p>
  <input type="file" id="file" class="set-file" accept=".csv,.tsv,.txt" aria-label="CSV-Datei wählen" tabindex="-1"><label for="file" class="btn" id="filebtn" tabindex="0" role="button">CSV-Datei wählen</label>
  <span id="filename" class="mu"></span><div id="mapping"></div></div>`;

export function bindCsv(main) {
  let rows = [];
  main.addEventListener("keydown", (e) => { if (e.target.id === "filebtn" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); main.querySelector("#file").click(); } });
  main.addEventListener("click", (e) => { const b = e.target.closest("[data-doimport]"); if (b) doImport(b); });
  main.addEventListener("change", async (e) => {
    if (e.target.id !== "file") return;
    const f = e.target.files[0], map = main.querySelector("#mapping"); if (!f) return;
    main.querySelector("#filename").textContent = f.name;
    const r = readCsv(await f.text()); rows = r.rows;
    if (r.kind === "via") { map.innerHTML = String(html`<p>Das ist eine Viaduct-Datei. Über <a href="#/umzug/viaduct" style="text-decoration:underline">Fahrten von Viaduct übernehmen</a> kommt alles mit, auch Verkehrsmittel und Zeiten.</p>`); return; }
    if (r.kind === "empty") { map.innerHTML = '<p class="mu">In der Datei stehen keine Fahrten.</p>'; return; }
    map.innerHTML = String(html`${FIELDS.map(([k, n]) => html`<label class="f">${n}</label><select data-k="${k}"><option value="-1">– nicht importieren –</option>${r.head.map((c, i) => html`<option value="${i}" ${i === r.guess[k] ? "selected" : ""}>${c}</option>`)}</select>`)}
      <p class="mu">${rows.length - 1} Zeilen gefunden. Prüfe die Spalten.</p><button type="button" class="btn" data-doimport>Importieren</button>`);
  });
  async function doImport(btn) {
    const M = {}; main.querySelectorAll("#mapping select").forEach((s) => (M[s.dataset.k] = +s.value));
    btn.disabled = true;
    const r = await importCsv(rows, M, (i, n) => { btn.textContent = `Lese ${i} / ${n} …`; });
    if (r.need || r.err) { btn.disabled = false; btn.textContent = "Importieren"; return toast(r.need || r.err); }
    const map = main.querySelector("#mapping");
    if (!map) return toast(`${r.n} Fahrten importiert`); // inzwischen woanders
    map.innerHTML = String(html`<p>${r.text}</p>`);
    main.querySelector("#file").value = ""; main.querySelector("#filename").textContent = "";
  }
}
