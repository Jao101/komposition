// «Alle Fahrten zu Träwelling senden»: abgleichen, Vorschau, dann eine nach der anderen nachtragen (Ablauf in js/umzugseite.js)
import { html } from "../lib/util.js";
import { num } from "../lib/format.js";
import { trwlAccount } from "../traewelling.js";
import { ps, onPush, openPush, resetPush, stopPush, checkPush, sendPush, pushPreview, pushResult } from "../umzugseite.js";

const card = (x) => html`<div class="stack set">${x}</div>`;

function page() {
  if (!trwlAccount()) return card(html`<div class="card"><p>Zuerst in den Einstellungen mit Träwelling verbinden.</p><a class="btn" href="#/einstellungen/traewelling">Zu den Einstellungen</a></div>`);
  if (ps.phase === "check") return card(html`<div class="card"><p><span class="spin"></span> Gleiche mit Träwelling ab … <b id="ps-n">${ps.n || 0}</b> Fahrten dort</p></div>`);
  if (ps.phase === "err") return card(html`<div class="card"><p class="bad" role="alert">Träwelling ist gerade nicht erreichbar. Versuch es später nochmals.</p><button class="btn s" data-psback>Zurück</button></div>`);
  if (ps.phase === "preview") {
    const p = pushPreview(), bad = p.bad ? html`<div class="card" id="ps-bad"><h3>${p.bad.title}</h3>
      <p class="mu">Träwelling nimmt diese nicht an. Korrigiere die Zeit in der Fahrt, dann nochmals abgleichen.</p>
      <ul class="mu" style="padding-left:18px">${p.bad.list.map((x) => html`<li><a href="#/fahrt/${x.id}">${x.t}</a></li>`)}</ul></div>` : "";
    if (!p.n) return card(html`${bad}<div class="card"><h3>${p.title}</h3><p class="mu">${p.sub}</p><a class="btn s" href="#/einstellungen/traewelling">Fertig</a></div>`);
    return card(html`${bad}<div class="card"><h3>${p.title}</h3>
      <p class="mu">${p.sub}</p>
      <ul class="mu set-lead" style="padding-left:18px">${p.notes.map((x) => html`<li>${x}</li>`)}</ul>
      <button class="btn" data-psgo>${p.go}</button> <button class="btn s" data-psback style="margin-top:8px">Abbrechen</button></div>`);
  }
  if (ps.phase === "run" || ps.phase === "done") {
    const r = pushResult();
    return card(html`<div class="card"><h3>${r.end ? r.title : html`<span class="spin"></span> ${r.title}`}</h3>
      <div class="pbar" role="img" aria-label="${r.done} von ${r.all}"><i style="width:${Math.round(r.done / r.all * 100)}%"></i></div>
      <p id="ps-prog">${r.prog}</p>
      <div class="kpis">${r.kpis.map(([n, l]) => html`<div class="kpi"><b>${n}</b><span>${l}</span></div>`)}</div>
      ${r.there ? html`<p class="mu">${r.there}</p>` : ""}
      ${r.errs.length ? html`<details class="more"><summary>${num(r.fail)} nicht geklappt</summary><ul class="mu" style="padding-left:18px">${r.errs.map((x) => html`<li>${x}</li>`)}</ul></details>` : ""}
      ${r.end ? html`<a class="btn" href="#/einstellungen/traewelling">Fertig</a>${r.again ? html` <button class="btn s" data-psagain style="margin-top:8px">Nochmals abgleichen</button>` : ""}` : html`<button class="btn s" data-psstop>Anhalten</button>`}</div>`);
  }
  return card(html`<div class="card"><h3>Alle Fahrten zu Träwelling</h3><p class="mu set-lead">Die App schaut, welche deiner Fahrten bei Träwelling fehlen, und zeigt sie dir zuerst. Gesendet wird erst, wenn du bestätigst.</p><button class="btn" data-pscheck>Abgleichen</button></div>`);
}

export function pushView() {
  openPush();
  return {
    back: "#/einstellungen/traewelling", title: "Zu Träwelling senden", html: page,
    busy: () => ps.phase === "run" || ps.phase === "check",
    mount(main) {
      onPush((nr) => { if (!main.isConnected) return; if (!nr) main.innerHTML = String(page()); else { const el = main.querySelector("#ps-n"); if (el) el.textContent = ps.n; } });
      main.addEventListener("click", (e) => {
        if (e.target.closest("[data-pscheck],[data-psagain]")) return checkPush();
        if (e.target.closest("[data-psback]")) return resetPush();
        if (e.target.closest("[data-psstop]")) return stopPush();
        if (e.target.closest("[data-psgo]")) return sendPush();
      });
    },
  };
}
