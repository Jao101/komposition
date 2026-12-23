// Seite «Abos und Kosten» (von «Ich» aus): Abos, Wert der Fahrten, Billette und Pässe
import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { summarize, years } from "../lib/stats.js";
import { num } from "../lib/format.js";
import { emptyBox } from "../ui.js";
import { myAbos } from "../fares.js";
import { hasAbo } from "../lib/fares.js";
import { worthOf, francs } from "../lib/worth.js";
import { known, fillPrices, retryFailed, quotaSpent } from "../worth.js";
import { ticketOf, ticketName } from "../lib/tickets.js";
import { editManyTickets } from "../ticketpick.js";
import { myPasses, passCard, editPass, assignPass } from "../passes.js";
import { aboCard, bindAbos } from "../abocard.js";

let year = "", moreOpen = false;
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

// ---------- Wert der Fahrten: Was hätten sie ohne Abo gekostet? ----------
let worthOn = false, worthState = ""; // worthOn: ohne Abo erst auf Tipp rechnen; worthState: "" | "run" | "err"
const aboName = (a) => (a.ga ? "Dein GA hat" : a.ht && !a.night && !a.routes.length ? "Dein Halbtax hat" : a.night && !a.ht && !a.routes.length ? "Dein GA Night hat" : a.routes.length === 1 && !a.ht && !a.night ? "Dein Strecken-Abo hat" : "Deine Abos haben");
function worthBox(T) {
  const a = myAbos(), tick = T.some(ticketOf), abo = hasAbo(a) || tick, w = worthOf(T, a, known, myPasses()), when = year ? ` ${year}` : "";
  if (!T.length) return "";
  if (!abo && !worthOn && !w.trips) return html`<div class="card p-worth" data-worth><b>Was hätten deine Fahrten gekostet?</b><p class="mu">Rechnet den Preis aller deiner Fahrten als Einzelbillette aus.</p><button class="btn s sm" data-worthgo>Ausrechnen</button> ${html`<button class="btn s sm" data-manytickets>Billette zuordnen</button>`}</div>`;
  const left = w.todo.length, saved = Math.max(0, w.full - w.pay), assign = html`<button class="btn s sm" data-manytickets>Billette zuordnen</button>`;
  return html`<div class="card p-worth" data-worth>
    ${w.trips ? html`<div class="mu">${abo ? `${tick ? "Deine Abos und Billette haben" : aboName(a)} dir${when}${left ? " bisher" : ""} gespart` : `Deine Fahrten${when} als Einzelbillette`}</div><div class="p-chf">CHF ${francs(abo ? saved : w.full)}</div>
      <p class="mu">${abo ? `Ohne Abo: CHF ${francs(w.full)}${w.pay ? ` · bezahlt: CHF ${francs(w.pay)}` : ""}` : `Mit Halbtax: CHF ${francs(w.half)}`}</p>` : html`<b>Preise deiner Fahrten</b>`}
    <p class="mu">${w.trips} von ${w.total} Fahrten gerechnet${left ? "" : w.none ? ` · ${w.none} ohne Preis (zum Beispiel Ausland)` : ""}${w.open ? ` · bei ${w.open} fehlt dein bezahlter Preis (Tageskarte, Sparbillett)` : ""}${w.pass ? ` · ${w.pass} mit eigenem Billett oder Pass, siehe unten` : ""}</p>
    ${w.by.length > 1 || (w.by[0]?.[0]) ? html`<div class="p-by">${w.by.map(([k, n, x]) => html`<div class="row"><span class="grow ell">${k ? ticketName(k) : hasAbo(a) ? "Wie meine Abos" : "Ohne Angabe"}</span><span class="mu">${plural(n, "Fahrt", "Fahrten")} · CHF ${francs(Math.max(0, x))} gespart</span></div>`)}</div>` : ""}
    ${left ? (worthState === "run" ? html`<div class="pbar" role="img" aria-label="${w.trips} von ${w.total}"><i style="width:${Math.round((w.trips + w.none) / w.total * 100)}%"></i></div><p class="mu">Wird ausgerechnet. Du kannst die App normal weiter benützen, auf anderen Seiten macht es Pause.</p>`
      : html`<p class="mu">${worthState === "err" ? "Der Preis-Dienst antwortet gerade nicht. " : ""}${left} ${left === 1 ? "Strecke fehlt" : "Strecken fehlen"} noch.${quotaSpent() ? " Für heute sind genug Preise geholt, morgen geht es weiter." : ""}</p>${quotaSpent() ? "" : html`<button class="btn s sm" data-worthgo>Weiter rechnen</button>`}`) : ""}
    ${assign}
    <details class="more" data-worthmore ${moreOpen ? "open" : ""}><summary>So wird gerechnet</summary><p class="mu">Heutige Preise für eine erwachsene Person, ${a.kl}. Klasse. Direkte Umstiege zählen als ein Billett. Häufige Strecken kommen zuerst dran. Ist bei einer Fahrt ein Billett gewählt, gilt dieses, sonst gelten deine Abos. Mit einem Abo der 2. Klasse in der 1. Klasse gefahren: Es zählt der Klassenwechsel, mit GA oder Halbtax zum halben Preis, einzeln pro Strecke gerechnet. Nicht berücksichtigt: Kaufpreis des Abos, Tageskarten und Sparbillette. Quelle: opentransportdata.swiss über transport.opendata.ch.</p></details></div>`;
}

export function costsView() {
  const page = () => {
    const T = mine(), Y = years(T);
    if (year && !Y.includes(year)) year = "";
    const list = summarize(T, year).trips;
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
    const list = () => summarize(mine(), year).trips, todo = () => worthOf(list(), myAbos(), known, myPasses()).todo;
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
