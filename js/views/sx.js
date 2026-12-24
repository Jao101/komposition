// Störungsseite (#/stoerungen): ungeplante Störungen im öV Schweiz, «Meine Bahnhöfe» oder alle, mit Suche.
// Quelle: opentransportdata.swiss (Ereignisdaten öV, SIRI-SX). Aktualisiert sich jede Minute.
import { html } from "../lib/util.js";
import { emptyBox, icon } from "../ui.js";
import { sxLoad } from "../sx.js";
import { sxInfo, sxPage, SX_NOTE } from "../stoerseite.js";

let tab = null, q = "";

/** Eine Störung als Karte. */
function sxCard(o) {
  const x = sxInfo(o);
  return html`<div class="card sx-card ${x.done ? "sx-done" : ""} ${x.lift ? "sx-lift" : ""}">
    <div class="row" style="align-items:flex-start;gap:10px"><span class="sx-ic" aria-hidden="true">${icon[x.icon]}</span>
      <div class="grow"><b>${x.title}</b><div class="mu" style="font-size:13px">${x.meta}</div>
        ${x.lines.length ? html`<div class="chips" style="margin-top:6px">${x.lines.map((l) => html`<span class="chip sm">${l}</span>`)}</div>` : ""}
        ${x.stops ? html`<div class="mu sx-stops">${x.stops}</div>` : ""}
        ${x.more.length ? html`<details class="sx-more"><summary>Details</summary>${x.more.map((m) => html`<p>${m}</p>`)}${x.link ? html`<p><a href="${x.link}" target="_blank" rel="noopener">Mehr beim Betreiber</a></p>` : ""}</details>` : ""}</div></div></div>`;
}

export function sxView() {
  const page = () => {
    const V = sxPage(tab, q); tab = V.tab;
    return html`<div class="seg" style="margin-bottom:12px">${V.tabs.map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-sxtab="${k}">${l}</button>`)}</div>
      <div class="search" style="margin-bottom:12px"><input id="sxq" type="search" enterkeyhint="search" autocorrect="off" spellcheck="false" placeholder="Bahnhof, Linie oder Betreiber" value="${q}"></div>
      ${!V.ready ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>` :
        V.list.length || V.lifts.length ? html`<div class="stack">${V.list.map(sxCard)}
          ${V.more ? html`<p class="mu" style="margin:4px">${V.more}</p>` : ""}
          ${V.lifts.length ? html`<details class="card sx-lifts"><summary><b>Lifte ausser Betrieb</b> <span class="mu">· ${V.lifts.length}</span></summary><div class="stack" style="margin-top:8px">${V.lifts.map(sxCard)}</div></details>` : ""}</div>` :
        html`<div class="card">${emptyBox(html`${V.none}${V.noneAt ? html`<div class="mu" style="margin-top:6px">${V.noneAt}</div>` : ""}`)}</div>`}
      <p class="mu" style="font-size:12px;margin:12px 4px">${SX_NOTE[0]}<a href="https://opentransportdata.swiss" target="_blank" rel="noopener">${SX_NOTE[1]}</a>${SX_NOTE[2]}</p>`;
  };
  return {
    title: "Störungen", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("#sxq")?.matches(":focus")) main.innerHTML = String(page()); },
    mount(main) {
      const redraw = () => { if (main.querySelector("#sxq")?.matches(":focus")) return; const open = [...main.querySelectorAll("details[open] > summary")].map((s) => s.parentElement.closest(".sx-card,.sx-lifts")?.textContent.slice(0, 40)); main.innerHTML = String(page()); main.querySelectorAll(".sx-card details, .sx-lifts").forEach((d) => { if (open.includes(d.closest(".sx-card,.sx-lifts")?.textContent.slice(0, 40))) d.open = true; }); };
      main.addEventListener("click", (e) => { const b = e.target.closest("[data-sxtab]"); if (b) { tab = b.dataset.sxtab; main.innerHTML = String(page()); } });
      main.addEventListener("input", (e) => { if (e.target.id === "sxq") { q = e.target.value; const pos = q.length; main.innerHTML = String(page()); const i = main.querySelector("#sxq"); i.focus(); i.setSelectionRange(pos, pos); } });
      let stop = false;
      const load = () => sxLoad().then(() => !stop && redraw());
      load(); const iv = setInterval(() => !document.hidden && load(), 60e3);
      return () => { stop = true; clearInterval(iv); };
    },
  };
}
