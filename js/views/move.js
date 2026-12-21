// «Von Träwelling umziehen»: Benutzername eingeben, alle öffentlichen Fahrten holen, Vorschau, dann übernehmen
import { sb } from "../api.js";
import { S, mine, load } from "../store.js";
import { html } from "../lib/util.js";
import { num, dateDe } from "../lib/format.js";
import { usernameOf, fetchStatuses, toTrip, onlyNew } from "../lib/trwl.js";
import { toast } from "../ui.js";
import { trwlAccount, authedFetch, connect } from "../traewelling.js";

let st = { phase: "start", user: "", rows: [], fresh: [], skipped: 0, n: 0, err: "", keepVis: true, done: 0 };

const intro = () => {
  const me = trwlAccount()?.user || "";
  return html`<div class="card"><h3>Deine Fahrten mitnehmen</h3>
  <p class="mu set-lead">${me ? html`Verbunden als <b>@${me}</b>: Die App holt alle deine Fahrten, auch private, mit Strecke, Linie, Verspätung und Notiz.` : "Gib deinen Benutzernamen bei Träwelling ein. Die App holt alle öffentlichen Fahrten mit Strecke, Linie, Verspätung und Notiz."} Nichts wird bei Träwelling geändert.</p>
  <form id="mv-form" class="row" style="gap:8px"><input id="mv-user" class="grow" placeholder="@benutzername" autocomplete="off" autocapitalize="off" spellcheck="false" value="${st.user || me}" aria-label="Benutzername bei Träwelling" required><button class="btn" style="width:auto">Fahrten holen</button></form>
  ${st.err ? html`<p class="bad" role="alert" style="margin:10px 0 0">${st.err}</p>` : ""}
  ${me ? "" : html`<details class="more"><summary>Private Fahrten?</summary><p class="mu">Fahrten, die bei Träwelling nur für Follower oder privat sind, sieht die App erst, wenn du dein Konto verbindest.</p><button class="btn s sm" data-mvcon>Mit Träwelling verbinden</button></details>`}</div>`;
};

function preview() {
  const R = st.fresh, D = R.map((t) => t.traveled_on).sort(), km = R.reduce((n, t) => n + (+t.km || 0), 0), pub = R.filter((t) => !t.is_private).length;
  if (!R.length) return html`<div class="card"><h3>Nichts Neues</h3><p class="mu">${st.n ? `Alle ${st.n} Fahrten von @${st.user} sind schon in Komposition.` : `@${st.user} hat keine öffentlichen Fahrten.`}</p><button class="btn s" data-mvagain>Anderen Namen versuchen</button></div>`;
  return html`<div class="card"><h3>${num(R.length)} Fahrten gefunden</h3>
    <div class="kpis"><div class="kpi"><b>${num(R.length)}</b><span>Fahrten</span></div><div class="kpi"><b>${num(km)}</b><span>km</span></div><div class="kpi"><b>${num(R.filter((t) => t.route).length)}</b><span>mit Strecke</span></div></div>
    <p class="mu">${dateDe(D[0])} bis ${dateDe(D.at(-1))}${st.n - R.length ? ` · ${st.n - R.length} schon vorhanden` : ""}${st.skipped ? ` · ${st.skipped} Flüge oder unvollständige übersprungen` : ""}</p>
    <ul class="mv-list">${R.slice(0, 5).map((t) => html`<li><b>${t.from_station} → ${t.to_station}</b><span class="mu"> · ${dateDe(t.traveled_on)}${t.category || t.details.line ? ` · ${[t.category, t.details.line].filter(Boolean).join(" ")}` : ""}</span></li>`)}${R.length > 5 ? html`<li class="mu">und ${R.length - 5} weitere</li>` : ""}</ul>
    <label class="chk set-chk"><input type="checkbox" id="mv-vis" ${st.keepVis ? "checked" : ""}>Sichtbar wie bei Träwelling (${pub} öffentlich)</label>
    <p class="mu set-lead">Ohne Haken sind alle Fahrten zuerst nur für dich sichtbar. Für nachgetragene Fahrten gibt es weniger Punkte.</p>
    <button class="btn" data-mvgo>${num(R.length)} Fahrten übernehmen</button> <button class="btn s" data-mvagain style="margin-top:8px">Abbrechen</button></div>`;
}

const page = () => html`<div class="stack set">
  ${st.phase === "start" ? intro() :
    st.phase === "load" ? html`<div class="card"><p><span class="spin"></span> Hole Fahrten von @${st.user} … <b id="mv-n">${st.n}</b></p><p class="mu">Bei vielen Fahrten dauert das eine Minute.</p></div>` :
    st.phase === "preview" ? preview() :
    st.phase === "save" ? html`<div class="card"><p><span class="spin"></span> Speichere … ${st.done} / ${st.fresh.length}</p></div>` :
    html`<div class="card"><h3>✓ Willkommen in Komposition</h3><p>${num(st.done)} Fahrten von Träwelling übernommen.</p><div class="set-btns"><a class="btn" href="#/ich">Zu meinem Profil</a><a class="btn s" href="#/rueckblick/${new Date().getFullYear()}">Jahresrückblick</a></div></div>`}
  <p class="mu" style="font-size:var(--fs-xs)">Daten von <a href="https://traewelling.de" target="_blank" rel="noopener" style="text-decoration:underline">Träwelling</a>, abgefragt über deren öffentliche Schnittstelle.</p></div>`;

export function moveView() {
  if (st.phase === "done" || st.phase === "preview") st = { ...st, phase: "start", err: "" };
  return {
    back: "#/einstellungen", title: "Von Träwelling umziehen", html: page,
    mount(main) {
      const draw = () => { main.innerHTML = String(page()); };
      main.addEventListener("submit", async (e) => {
        if (e.target.id !== "mv-form") return;
        e.preventDefault();
        const u = usernameOf(main.querySelector("#mv-user").value);
        if (!u) { st.err = "Das ist kein gültiger Benutzername."; return draw(); }
        st = { ...st, phase: "load", user: u, n: 0, err: "" }; draw();
        try {
          const own = trwlAccount()?.user && trwlAccount().user.toLowerCase() === u.toLowerCase();
          const L = await fetchStatuses(u, { fetch: own ? authedFetch : fetch, onStep: (n) => { st.n = n; const el = main.querySelector("#mv-n"); if (el) el.textContent = n; } });
          const rows = L.map(([s, line]) => toTrip(s, line)).filter(Boolean);
          st = { ...st, phase: "preview", n: rows.length, skipped: L.length - rows.length, fresh: onlyNew(rows, mine()) };
        } catch (x) {
          st = { ...st, phase: "start", err: x.message === "notfound" ? `@${u} gibt es bei Träwelling nicht.` : "Träwelling ist gerade nicht erreichbar. Versuch es später nochmals." };
        }
        if (main.isConnected) draw();
      });
      main.addEventListener("change", (e) => { if (e.target.id === "mv-vis") st.keepVis = e.target.checked; });
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-mvcon]")) return connect("#/umzug");
        if (e.target.closest("[data-mvagain]")) { st = { ...st, phase: "start", err: "" }; return draw(); }
        if (!e.target.closest("[data-mvgo]")) return;
        const R = st.fresh.map((t) => ({ ...t, rider: S.name, is_private: st.keepVis ? t.is_private : true }));
        st = { ...st, phase: "save", done: 0 }; draw();
        for (let i = 0; i < R.length; i += 50) {
          const { error } = await sb.from("trips").insert(R.slice(i, i + 50));
          if (error) { toast(error.message); st = { ...st, phase: "preview", fresh: st.fresh.slice(st.done) }; await load(); return draw(); }
          st.done += Math.min(50, R.length - i); if (main.isConnected) draw();
        }
        st.phase = "done"; await load(); if (main.isConnected) draw();
      });
    },
  };
}
