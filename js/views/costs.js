// Seite «Abos und Kosten» (von «Ich» aus): Abos, Wert der Fahrten, Billette und Pässe
import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { summarize, years } from "../lib/stats.js";
import { emptyBox } from "../ui.js";
import { myAbos } from "../fares.js";
import { hasAbo } from "../lib/fares.js";
import { worthOf } from "../lib/worth.js";
import { known, fillPrices, retryFailed, quotaSpent } from "../worth.js";
import { ticketOf } from "../lib/tickets.js";
import { editManyTickets } from "../ticketpick.js";
import { myPasses, passCard, editPass, assignPass } from "../passes.js";
import { aboCard, bindAbos } from "../abocard.js";
import { worthInfo } from "../kostenseite.js";

let year = "", moreOpen = false;

// ---------- Wert der Fahrten: Was hätten sie ohne Abo gekostet? ----------
let worthOn = false, worthState = ""; // worthOn: ohne Abo erst auf Tipp rechnen; worthState: "" | "run" | "err"
function worthBox(T) {
  const w = worthInfo(T, year, myPasses(), worthOn, worthState), assign = html`<button class="btn s sm" data-manytickets>Billette zuordnen</button>`;
  if (!w) return "";
  if (w.ask) return html`<div class="card p-worth" data-worth><b>${w.title}</b><p class="mu">${w.text}</p><button class="btn s sm" data-worthgo>Ausrechnen</button> ${assign}</div>`;
  return html`<div class="card p-worth" data-worth>
    ${w.chf ? html`<div class="mu">${w.head}</div><div class="p-chf">${w.chf}</div><p class="mu">${w.sub}</p>` : html`<b>Preise deiner Fahrten</b>`}
    <p class="mu">${w.count}</p>
    ${w.by.length ? html`<div class="p-by">${w.by.map((x) => html`<div class="row"><span class="grow ell">${x.k}</span><span class="mu">${x.t}</span></div>`)}</div>` : ""}
    ${w.run ? html`<div class="pbar" role="img" aria-label="${w.of}"><i style="width:${Math.round(w.f * 100)}%"></i></div>` : ""}${w.left ? html`<p class="mu">${w.left}</p>` : ""}${w.go ? html`<button class="btn s sm" data-worthgo>Weiter rechnen</button> ` : ""}
    ${assign}
    <details class="more" data-worthmore ${moreOpen ? "open" : ""}><summary>So wird gerechnet</summary><p class="mu">${w.info}</p></details></div>`;
}

export function costsView() {
  const page = () => {
    const T = mine(), Y = years(T);
    if (year && !Y.includes(year)) year = "";
    const list = year ? T.filter((t) => t.traveled_on.startsWith(year)) : T;
    return html`<div class="stack">${aboCard()}
      ${Y.length > 1 ? html`<div class="chips scroll"><button class="chip ${year === "" ? "on" : ""}" data-y="">Gesamt</button>${Y.map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : ""}
      ${worthBox(list)}${passCard()}
      ${!T.length && S.loaded ? html`<div class="card">${emptyBox("Nach deiner ersten Fahrt steht hier, was sie gekostet hätte.")}</div>` : ""}</div>`;
  };
  const redraw = (main) => { main.innerHTML = String(page()); };
  let gone = false, mineRuns = false;
  // Fehlende Preise holen, solange die Seite offen ist; nur die Karte neu zeichnen
  async function worth(main) {
    if (gone || mineRuns || !(hasAbo(myAbos()) || worthOn || mine().some(ticketOf))) return;
    if (worthState === "run") return void setTimeout(() => worth(main), 1500); // eine frühere Seite hört gerade erst auf
    const list = () => mine().filter((t) => t.traveled_on.startsWith(year)), todo = () => worthOf(list(), myAbos(), known, myPasses()).todo;
    if (!todo().length || quotaSpent()) return;
    const show = () => { const el = main.querySelector("[data-worth]"); if (el) el.outerHTML = String(worthBox(list())); };
    worthState = "run"; mineRuns = true; show();
    const ok = await fillPrices(todo, show, () => !gone && main.isConnected);
    mineRuns = false; worthState = ok || gone ? "" : "err"; if (!gone) show();
  }
  return {
    back: "#/ich", title: "Abos und Kosten", keepScroll: true, html: page,
    refresh(main) { if (!main.querySelector(".pl-raf input:focus")) redraw(main); worth(main); },
    mount(main) {
      worth(main);
      bindAbos(main, () => { redraw(main); worth(main); });
      main.addEventListener("toggle", (e) => { if (e.target.matches?.("[data-worthmore]")) moreOpen = e.target.open; }, true);
      main.addEventListener("click", (e) => {
        if (e.target.closest("[data-passadd]")) return editPass();
        const pe = e.target.closest("[data-passedit]"); if (pe) return editPass(+pe.dataset.passedit);
        const pf = e.target.closest("[data-passfit]"); if (pf) { const p = myPasses().find((x) => x.id === +pf.dataset.passfit); return p && assignPass(p); }
        if (e.target.closest("[data-manytickets]")) return editManyTickets(year);
        if (e.target.closest("[data-worthgo]")) { worthOn = true; retryFailed(); return worth(main); }
        const b = e.target.closest("[data-y]"); if (b) { year = b.dataset.y; redraw(main); worth(main); }
      });
      return () => { gone = true; };
    },
  };
}
