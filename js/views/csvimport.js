// Fahrten aus einer beliebigen CSV-Datei übernehmen: Datei wählen, Spalten zuordnen, importieren (Teil von «Fahrten übernehmen»)
import { sb, searchStations } from "../api.js";
import { S, mine, load, allTrips } from "../store.js";
import { html, sleep } from "../lib/util.js";
import { isViaduct, service } from "../lib/viaduct.js";
import { sameStation } from "../lib/trwl.js";
import { CODE, modeOf } from "../lib/modes.js";
import { parseCSV, parseDate, FIELDS, guessColumns, unCell } from "../lib/csv.js";
import { normNr } from "../lib/types.js";
import { pathKm } from "../lib/geo.js";
import { toast } from "../ui.js";

export const csvCard = () => html`<div class="card"><h3>Eigene Liste mitnehmen</h3>
  <p class="mu set-lead">Zum Beispiel aus Excel. Nötig sind Datum, Von und Nach. Die Spalten ordnest du danach zu. Importierte Fahrten sind zuerst nur für dich sichtbar.</p>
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
    rows = parseCSV(await f.text());
    if (rows.length && isViaduct(rows[0])) { map.innerHTML = String(html`<p>Das ist eine Viaduct-Datei. Über <a href="#/umzug/viaduct" style="text-decoration:underline">Fahrten von Viaduct übernehmen</a> kommt alles mit, auch Verkehrsmittel und Zeiten.</p>`); return; }
    if (rows.length < 2) { map.innerHTML = '<p class="mu">In der Datei stehen keine Fahrten.</p>'; return; }
    const g = guessColumns(rows[0]);
    map.innerHTML = String(html`${FIELDS.map(([k, n]) => html`<label class="f">${n}</label><select data-k="${k}"><option value="-1">– nicht importieren –</option>${rows[0].map((c, i) => html`<option value="${i}" ${i === g[k] ? "selected" : ""}>${c}</option>`)}</select>`)}
      <p class="mu">${rows.length - 1} Zeilen gefunden. Prüfe die Spalten.</p><button type="button" class="btn" data-doimport>Importieren</button>`);
  });
  async function doImport(btn) {
    const M = {}; main.querySelectorAll("#mapping select").forEach((s) => (M[s.dataset.k] = +s.value));
    if (M.date < 0 || M.from < 0 || M.to < 0) return toast("Datum, Von und Nach müssen zugeordnet sein.");
    btn.disabled = true; await allTrips();
    const g = (r, k) => (M[k] < 0 ? "" : unCell(r[M[k]])), C = {}, T = []; let skip = 0, dup = 0;
    const key = (t) => [t.traveled_on, t.from_station, t.to_station, service(t.train, "").train].join("|").toLowerCase(), have = new Set(mine().map(key));
    const data = rows.slice(1);
    for (const [i, r] of data.entries()) {
      btn.textContent = `Lese ${i + 1} / ${data.length} …`;
      const d = parseDate(g(r, "date")), a = g(r, "from"), bb = g(r, "to");
      if (!d || !a || !bb) { skip++; continue; }
      const s = [];
      for (const n of [a, bb]) {
        if (!(n in C)) { try { const L = await searchStations(n), x = L.find((y) => sameStation(n, y.name)) || L[0]; C[n] = x ? { n: x.name, c: [x.coordinate.x, x.coordinate.y] } : { n, c: null }; } catch { C[n] = { n, c: null }; } await sleep(350); }
        s.push(C[n]);
      }
      const v = service(g(r, "train"), ""), m = modeOf(v.category); // «IC 5», «Bus 880»: Gattung und Nummer trennen
      const t = { traveled_on: d, from_station: s[0].n, to_station: s[1].n, stops: s, km: pathKm(s), rider: S.name, train: v.train, category: m === "rail" ? v.category : CODE[m], details: v.line ? { line: v.line } : {}, vehicle_type: g(r, "typ"), vehicle_numbers: g(r, "nrs").split(/[,\/]/).map((x) => normNr(x)).filter(Boolean), note: g(r, "note").slice(0, 300), is_private: true };
      if (have.has(key(t))) { dup++; continue; } have.add(key(t)); T.push(t);
    }
    if (T.length) { const { error } = await sb.from("trips").insert(T); if (error) { btn.disabled = false; btn.textContent = "Importieren"; return toast(error.message); } }
    const map = main.querySelector("#mapping"); await load();
    if (!map) return toast(`${T.length} Fahrten importiert`); // inzwischen woanders
    map.innerHTML = `<p>${T.length} Fahrten importiert${dup ? `, ${dup} waren schon da` : ""}${skip ? `, ${skip} Zeilen übersprungen (Datum oder Bahnhof fehlt)` : ""}.</p>`;
    main.querySelector("#file").value = ""; main.querySelector("#filename").textContent = "";
  }
}
