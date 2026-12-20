// Störungsseite (#/stoerungen): ungeplante Störungen im öV Schweiz, «Meine Bahnhöfe» oder alle, mit Suche.
// Quelle: opentransportdata.swiss (Ereignisdaten öV, SIRI-SX). Aktualisiert sich jede Minute.
import { mine } from "../store.js";
import { html } from "../lib/util.js";
import { hm } from "../lib/format.js";
import { emptyBox } from "../ui.js";
import { sxAtStop, frequentStops } from "../lib/sx.js";
import { sxList, sxLoad, sxReady } from "../sx.js";

let tab = null, q = "";
const key = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Eine Störung als Karte (auch für andere Seiten). */
export function sxCard(x, { open = false } = {}) {
  const until = x.to ? `bis ${hm(x.to)}` : "", names = x.stops.map((s) => s.n).filter(Boolean);
  const meta = [x.operator, x.causeText, x.resolved ? "aufgehoben" : until].filter(Boolean).join(" · ");
  const more = [x.consequence, x.reason, x.advice, x.duration, !x.consequence && x.text].filter(Boolean);
  return html`<div class="card sx-card ${x.resolved ? "sx-done" : ""} ${x.lift ? "sx-lift" : ""}">
    <div class="row" style="align-items:flex-start;gap:10px"><span class="sx-ic" aria-hidden="true">${x.lift ? "♿" : x.resolved ? "✓" : "⚠"}</span>
      <div class="grow"><b>${x.title}</b><div class="mu" style="font-size:13px">${meta}</div>
        ${x.lines.length ? html`<div class="chips" style="margin-top:6px">${x.lines.slice(0, 8).map((l) => html`<span class="chip sm">Linie ${l}</span>`)}</div>` : ""}
        ${names.length ? html`<div class="mu sx-stops">${names.slice(0, 6).join(", ")}${names.length > 6 ? ` und ${names.length - 6} weitere` : ""}</div>` : ""}
        ${more.length ? html`<details class="sx-more" ${open ? "open" : ""}><summary>Details</summary>${more.map((m) => html`<p>${m}</p>`)}${x.link ? html`<p><a href="${x.link}" target="_blank" rel="noopener">Mehr beim Betreiber</a></p>` : ""}</details>` : ""}</div></div></div>`;
}

export function sxView() {
  const page = () => {
    const L = sxList(), my = frequentStops(mine(), 2).slice(0, 20);
    if (tab === null) tab = my.length ? "meine" : "alle";
    const mineL = L.filter((x) => my.some((n) => sxAtStop([x], { n }, { lift: true }).length));
    let show = tab === "meine" ? mineL : L;
    if (q) show = show.filter((x) => key([x.title, x.operator, ...x.lines, ...x.stops.map((s) => s.n)].join(" ")).includes(key(q)));
    const lifts = show.filter((x) => x.lift), rest = show.filter((x) => !x.lift);
    return html`<div class="seg" style="margin-bottom:12px">${[["meine", `Meine Bahnhöfe (${mineL.length})`], ["alle", `Alle (${L.length})`]].map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-sxtab="${k}">${l}</button>`)}</div>
      <div class="search" style="margin-bottom:12px"><input id="sxq" type="search" enterkeyhint="search" autocorrect="off" spellcheck="false" placeholder="Bahnhof, Linie oder Betreiber" value="${q}"></div>
      ${!sxReady() ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>` :
        rest.length || lifts.length ? html`<div class="stack">${rest.map((x) => sxCard(x))}
          ${lifts.length ? html`<details class="card sx-lifts"><summary><b>Lifte ausser Betrieb</b> <span class="mu">· ${lifts.length}</span></summary><div class="stack" style="margin-top:8px">${lifts.map((x) => sxCard(x))}</div></details>` : ""}</div>` :
        html`<div class="card">${emptyBox("✅", tab === "meine" && !q ? html`Keine Störungen an deinen Bahnhöfen.${my.length ? html`<div class="mu" style="margin-top:6px">${my.slice(0, 6).join(", ")}</div>` : ""}` : "Keine Störungen gefunden.")}</div>`}
      <p class="mu" style="font-size:12px;margin:12px 4px">Ungeplante Störungen im öV Schweiz, jede Minute neu. «Meine Bahnhöfe»: wo du mindestens zweimal ein- oder ausgestiegen bist. Quelle: <a href="https://opentransportdata.swiss" target="_blank" rel="noopener">opentransportdata.swiss</a> (Ereignisdaten öV).</p>`;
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
