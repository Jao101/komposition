// «Umziehen»: Fahrten von Träwelling (Benutzername oder Verbindung) oder Viaduct (CSV-Export) oder einer CSV-Datei (csvimport.js) übernehmen, mit Vorschau
import { sb, searchStations } from "../api.js";
import { allTrips, S, mine, load } from "../store.js";
import { html, sleep } from "../lib/util.js";
import { num, dateDe, hm, depTz, arrTz } from "../lib/format.js";
import { clashes } from "../lib/tripedit.js";
import { parseCSV } from "../lib/csv.js";
import { usernameOf, fetchStatuses, toTrip, fillCategories, pairUp, fill, sameStation, lineNameOf } from "../lib/trwl.js";
import { isViaduct, records, stationsOf, toTrip as viaTrip, inCountry, lineBook, shortOp } from "../lib/viaduct.js";
import { toast } from "../ui.js";
import { trwlAccount, authedFetch, connect } from "../traewelling.js";
import { fillImported } from "../maps.js";
import { csvCard, bindCsv } from "./csvimport.js";

// neue Fahrten und schon vorhandene, denen die zweite Quelle leere Felder füllt
const split = (rows) => { const { fresh, pairs } = pairUp(rows, mine()); return { fresh, add: pairs.map(([r, h]) => [h.id, fill(h, r)]).filter(([, f]) => f) }; };
const NAME = { trwl: "Träwelling", via: "Viaduct", csv: "CSV-Datei" };
let st = { src: "trwl", phase: "start", user: "", fresh: [], add: [], skipped: 0, n: 0, err: "", keepVis: true, pub: false, done: 0, of: 0 };

const tabs = () => html`<div class="seg" role="tablist">${Object.entries(NAME).map(([k, l]) => html`<button class="${st.src === k ? "on" : ""}" data-mvsrc="${k}" role="tab" aria-selected="${String(st.src === k)}">${l}</button>`)}</div>`;
const errLine = () => (st.err ? html`<p class="bad" role="alert" style="margin:10px 0 0">${st.err}</p>` : "");

function introTrwl() {
  const me = trwlAccount()?.user || "";
  return html`<div class="card"><h3>Deine Fahrten mitnehmen</h3>
  <p class="mu set-lead">${me ? html`Verbunden als <b>@${me}</b>: Die App holt alle deine Fahrten, auch private, mit Strecke, Linie, Verspätung und Notiz.` : "Gib deinen Benutzernamen bei Träwelling ein. Die App holt alle öffentlichen Fahrten mit Strecke, Linie, Verspätung und Notiz."} Nichts wird bei Träwelling geändert.</p>
  <form id="mv-form" class="row" style="gap:8px"><input id="mv-user" class="grow" placeholder="@benutzername" autocomplete="off" autocapitalize="off" spellcheck="false" value="${st.user || me}" aria-label="Benutzername bei Träwelling" required><button class="btn" style="width:auto">Fahrten holen</button></form>
  ${errLine()}
  ${me ? "" : html`<details class="more"><summary>Private Fahrten?</summary><p class="mu">Fahrten, die bei Träwelling nur für Follower oder privat sind, sieht die App erst, wenn du dein Konto verbindest.</p><button class="btn s sm" data-mvcon>Mit Träwelling verbinden</button></details>`}</div>`;
}

const introVia = () => html`<div class="card"><h3>Deine Fahrten mitnehmen</h3>
  <ol class="mu set-lead" style="padding-left:18px;margin:0 0 12px"><li>Öffne Viaduct im Browser und geh zu deinen Fahrten.</li><li>Über der Tabelle: als CSV herunterladen.</li><li>Die Datei hier wählen.</li></ol>
  <p class="mu set-lead">Züge, Tram, Metro, Bus und Schiff kommen mit Zeit, Linie, Betreiber, Verspätung und Klasse. Die Strecke auf der Karte rechnet die App danach selbst.</p>
  <input type="file" id="mv-file" class="set-file" accept=".csv,text/csv" aria-label="Viaduct-Datei wählen" tabindex="-1"><label for="mv-file" class="btn" id="mv-filebtn" tabindex="0" role="button">Viaduct-Datei wählen</label>
  ${errLine()}</div>`;

function preview() {
  const R = st.fresh, D = R.map((t) => t.traveled_on).sort(), km = R.reduce((n, t) => n + (+t.km || 0), 0), pub = R.filter((t) => !t.is_private).length, who = st.src === "trwl" ? `@${st.user}` : "der Datei";
  if (!R.length) return html`<div class="card"><h3>Nichts Neues</h3><p class="mu">${st.n ? `Alle ${st.n} Fahrten von ${who} sind schon in Komposition.` : st.src === "trwl" ? `@${st.user} hat keine öffentlichen Fahrten.` : "In der Datei stehen keine Fahrten."}</p><button class="btn s" data-mvagain>Zurück</button></div>`;
  const modes = st.src === "via" ? Object.entries(R.reduce((m, t) => { const k = t.category === "T" ? "Tram" : t.category === "M" ? "Metro" : t.category === "B" ? "Bus" : t.category === "BAT" ? "Schiff" : "Zug"; m[k] = (m[k] || 0) + 1; return m; }, {})).map(([k, v]) => `${v} ${k}`).join(" · ") : "";
  return html`<div class="card"><h3>${num(R.length)} Fahrten gefunden</h3>
    <div class="kpis"><div class="kpi"><b>${num(R.length)}</b><span>Fahrten</span></div><div class="kpi"><b>${num(km)}</b><span>km</span></div>${st.src === "trwl" ? html`<div class="kpi"><b>${num(R.filter((t) => t.route).length)}</b><span>mit Strecke</span></div>` : html`<div class="kpi"><b>${num(R.filter((t) => t.stops[0].c && t.stops.at(-1).c).length)}</b><span>auf der Karte</span></div>`}</div>
    <p class="mu">${dateDe(D[0])} bis ${dateDe(D.at(-1))}${modes ? ` · ${modes}` : ""}${st.n - R.length ? ` · ${st.n - R.length} schon vorhanden` : ""}${st.skipped ? ` · ${st.skipped} ${st.src === "trwl" ? "Flüge oder unvollständige" : "abgesagte oder unvollständige"} übersprungen` : ""}</p>
    <ul class="mv-list">${R.slice(0, 5).map((t) => html`<li><b>${t.from_station} → ${t.to_station}</b><span class="mu"> · ${dateDe(t.traveled_on)}${t.category || t.details.line ? ` · ${[t.category, t.details.line].filter(Boolean).join(" ")}` : ""}</span></li>`)}${R.length > 5 ? html`<li class="mu">und ${R.length - 5} weitere</li>` : ""}</ul>
    ${st.src === "trwl" ? html`<label class="chk set-chk"><input type="checkbox" id="mv-vis" ${st.keepVis ? "checked" : ""}>Sichtbar wie bei Träwelling (${pub} öffentlich)</label>
    <p class="mu set-lead">Ohne Haken sind alle Fahrten zuerst nur für dich sichtbar.${st.n - R.length ? " Schon vorhandene Fahrten behalten ihre Sichtbarkeit." : ""} Für nachgetragene Fahrten gibt es weniger Punkte.</p>` :
    html`<label class="chk set-chk"><input type="checkbox" id="mv-pub" ${st.pub ? "checked" : ""}>Für alle sichtbar</label>
    <p class="mu set-lead">Ohne Haken sind die Fahrten zuerst nur für dich sichtbar. Für nachgetragene Fahrten gibt es weniger Punkte.</p>`}
    <button class="btn" data-mvgo>${num(R.length)} Fahrten übernehmen</button> <button class="btn s" data-mvagain style="margin-top:8px">Abbrechen</button></div>`;
}

const loading = () => (st.src === "trwl"
  ? html`<div class="card"><p><span class="spin"></span> Hole Fahrten von @${st.user} … <b id="mv-n">${st.n}</b></p><p class="mu">Bei vielen Fahrten dauert das eine Minute.</p></div>`
  : html`<div class="card"><p><span class="spin"></span> Suche Bahnhöfe … <b id="mv-n">${st.n}</b> / ${st.of}</p><p class="mu">Damit die Fahrten auf der Karte erscheinen. Bei vielen Bahnhöfen dauert das eine Minute.</p></div>`);

// Nach dem Import: Paare, die sich zeitlich überschneiden. Berichtigte Fahrten verschwinden beim Zurückkommen aus der Liste.
const srcId = (t) => t.details?.trwl ?? t.details?.viaduct;
const found = () => { const ids = new Set(st.fresh.map(srcId).filter(Boolean).map(String)); return ids.size ? clashes(mine(), (t) => ids.has(String(srcId(t)))) : []; };
const ride = (t) => html`<a href="#/fahrt/${t.id}"><b>${lineNameOf(t)}</b> ${t.from_station} → ${t.to_station} <span class="mu">${hm(t.dep, depTz(t))}–${hm(t.arr, arrTz(t))}</span></a>`;
function clashCard() {
  const L = found(), li = ([a, b]) => html`<li><span class="mu">${dateDe(a.traveled_on)}</span>${ride(a)}${ride(b)}</li>`;
  return L.length ? html`<div class="card mv-clash"><h3>${L.length === 1 ? "2 Fahrten überschneiden" : `An ${num(L.length)} Stellen überschneiden`} sich</h3>
    <p class="mu set-lead">Hier stimmt vielleicht eine Zeit oder ein Zug nicht. Tippe auf eine Fahrt, um sie zu ändern.</p>
    <ul>${L.slice(0, 5).map(li)}</ul>${L.length > 5 ? html`<details class="more"><summary>${num(L.length - 5)} weitere</summary><ul>${L.slice(5).map(li)}</ul></details>` : ""}</div>` : "";
}

const page = () => html`<div class="stack set">
  ${st.phase === "start" ? html`${tabs()}${st.src === "trwl" ? introTrwl() : st.src === "via" ? introVia() : csvCard()}` :
    st.phase === "load" ? loading() :
    st.phase === "preview" ? preview() :
    st.phase === "save" ? html`<div class="card"><p><span class="spin"></span> Speichere … ${st.done} / ${st.fresh.length}</p></div>` :
    html`<div class="card"><h3>✓ Willkommen in Komposition</h3><p>${num(st.done)} Fahrten von ${NAME[st.src]} übernommen.</p>${st.src === "via" ? html`<p class="mu">Die Strecken rechnet die App jetzt im Hintergrund, solange sie offen ist.</p>` : ""}<div class="set-btns"><a class="btn" href="#/ich">Zu meinem Profil</a><a class="btn s" href="#/rueckblick/${new Date().getFullYear()}">Jahresrückblick</a></div></div>${clashCard()}`}
  ${st.src === "trwl" ? html`<p class="mu" style="font-size:var(--fs-xs)">Daten von <a href="https://traewelling.de" target="_blank" rel="noopener" style="text-decoration:underline">Träwelling</a>, abgefragt über deren öffentliche Schnittstelle.</p>` : ""}</div>`;

/** Bahnhöfe der Viaduct-Datei suchen (Koordinaten), nur Treffer im richtigen Land. */
async function locate(list, onStep) {
  const m = new Map();
  for (const [i, [n, cc]] of list.entries()) {
    try {
      const R = await searchStations(n);
      // richtiges Land, passender Name, und im Ausland keine Schweizer Haltestelle (die Länder-Rechtecke überlappen sich)
      const ok = (o) => o.c[0] != null && inCountry(o.c, cc) && sameStation(n, o.r.name) && !(cc && cc !== "CH" && /^85\d{5}$/.test(String(o.r.id)));
      const x = R.map((r) => ({ r, c: [r.coordinate?.x, r.coordinate?.y] })).find(ok);
      if (x) m.set(n, x.c);
    } catch { /* ohne Koordinaten */ }
    onStep(i + 1);
    await sleep(250);
  }
  return m;
}

export function moveView(src = "") {
  if (src) st.src = src;
  if (st.phase !== "load" && st.phase !== "save" && !(st.phase === "done" && found().length)) st = { ...st, phase: "start", err: "" };
  return {
    back: "#/einstellungen", title: "Fahrten übernehmen", html: page,
    busy: () => st.phase === "load" || st.phase === "save" || st.src === "csv",
    refresh: (main) => { if (st.phase === "done" && main?.querySelector(".mv-clash")) main.innerHTML = String(page()); }, // berichtigte Fahrt kommt erst nach dem Zurückgehen an
    mount(main) {
      const draw = () => { if (main.isConnected) main.innerHTML = String(page()); };
      bindCsv(main);
      const count = (n) => { st.n = n; const el = main.querySelector("#mv-n"); if (el) el.textContent = n; };
      main.addEventListener("submit", async (e) => {
        if (e.target.id !== "mv-form") return;
        e.preventDefault();
        const u = usernameOf(main.querySelector("#mv-user").value);
        if (!u) { st.err = "Das ist kein gültiger Benutzername."; return draw(); }
        st = { ...st, phase: "load", user: u, n: 0, err: "" }; draw();
        try {
          await allTrips();
          const own = trwlAccount()?.user && trwlAccount().user.toLowerCase() === u.toLowerCase();
          const L = await fetchStatuses(u, { fetch: own ? authedFetch : fetch, onStep: count });
          const rows = fillCategories(L.map(([s, line]) => [s, toTrip(s, line)])).map(([, t]) => t && { ...t, operator: shortOp(t.operator) }).filter(Boolean);
          st = { ...st, phase: "preview", n: rows.length, skipped: L.length - rows.length, ...split(rows) };
        } catch (x) {
          st = { ...st, phase: "start", err: x.message === "notfound" ? `@${u} gibt es bei Träwelling nicht.` : "Träwelling ist gerade nicht erreichbar. Versuch es später nochmals." };
        }
        draw();
      });
      main.addEventListener("keydown", (e) => { if (e.target.id === "mv-filebtn" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); main.querySelector("#mv-file").click(); } });
      main.addEventListener("change", async (e) => {
        if (e.target.id === "mv-vis") st.keepVis = e.target.checked;
        if (e.target.id === "mv-pub") st.pub = e.target.checked;
        if (e.target.id !== "mv-file" || !e.target.files[0]) return;
        const rows = parseCSV(await e.target.files[0].text());
        if (!rows.length || !isViaduct(rows[0])) { st.err = "Das ist keine Viaduct-Datei. Andere CSV-Dateien kannst du oben unter «CSV-Datei» laden."; return draw(); }
        await allTrips();
        const R = records(rows), have = new Set(mine().map((t) => t.details?.viaduct).filter(Boolean));
        const todo = R.filter((r) => !have.has(r.trip_id)), list = stationsOf(todo);
        st = { ...st, phase: "load", n: 0, of: list.length, err: "" }; draw();
        const coords = await locate(list, count);
        const book = lineBook(S.trips), T = R.map((r) => viaTrip(r, coords, book)).filter(Boolean);
        st = { ...st, phase: "preview", n: T.length, skipped: R.length - T.length, ...split(T) };
        draw();
      });
      main.addEventListener("click", async (e) => {
        if (st.phase === "done" && e.target.closest(".set-btns a")) st = { ...st, phase: "start", fresh: [] }; // fertig: das nächste Mal wieder von vorn
        const s = e.target.closest("[data-mvsrc]"); if (s) { st = { ...st, src: s.dataset.mvsrc, err: "" }; return draw(); }
        if (e.target.closest("[data-mvcon]")) return connect("#/umzug");
        if (e.target.closest("[data-mvagain]")) { st = { ...st, phase: "start", err: "" }; return draw(); }
        if (!e.target.closest("[data-mvgo]")) return;
        const vis = (t) => (st.src === "trwl" ? (st.keepVis ? t.is_private : true) : !st.pub);
        const R = st.fresh.map((t) => ({ ...t, rider: S.name, is_private: vis(t) }));
        st = { ...st, phase: "save", done: 0 }; draw();
        for (let i = 0; i < R.length; i += 50) {
          const { error } = await sb.from("trips").insert(R.slice(i, i + 50));
          if (error) { toast(error.message); st = { ...st, phase: "preview", fresh: st.fresh.slice(st.done) }; await load(); return draw(); }
          st.done += Math.min(50, R.length - i); draw();
        }
        // Fehlt etwas davon, ist das nicht schlimm: Beim nächsten Import wird es nachgeholt
        for (let i = 0; i < st.add.length; i += 10) await Promise.allSettled(st.add.slice(i, i + 10).map(([id, f]) => sb.from("trips").update(f).eq("id", id)));
        await load(); await allTrips(); st.phase = "done"; draw(); fillImported().catch(() => {});
      });
    },
  };
}
