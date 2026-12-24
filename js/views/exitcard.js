// Karte «Ausgestiegen in …?» / «Weitergefahren?» (Auto-Checkout) für Feed und Live-Seite.
import { html } from "../lib/util.js";
import { toast } from "../ui.js";
import { mine } from "../store.js";
import { syncDestination, syncText } from "../traewelling.js";
import { exitHint, dismissExit, applyEarlyExit, watchTrip } from "../checkout.js";

/** Frage zur Fahrt t (oder zur gerade beobachteten eigenen Fahrt) oder null: { id, kind: "early" | "later", i, title, text } */
export function exitInfo(t = watchTrip()) {
  const h = exitHint(t); if (!h) return null;
  return h.kind === "early" ? { id: t.id, kind: h.kind, i: h.i, title: `Ausgestiegen in ${h.n}?`, text: `Laut GPS bist du in ${h.n} ausgestiegen, nicht in ${t.to_station}.` }
    : { id: t.id, kind: h.kind, i: -1, title: "Weitergefahren?", text: `Laut GPS bist du nach ${t.to_station} noch weitergefahren.` };
}
/** Karte dazu; "" wenn es nichts zu fragen gibt. */
export function exitCard(t) {
  const x = exitInfo(t); if (!x) return "";
  return html`<div class="card ex-card" role="status"><b>${x.title}</b>
    <div class="mu">${x.text}</div>
    <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">${x.kind === "early" ? html`<button class="btn sm" data-exitok="${x.id}:${x.i}">Ja, Fahrt anpassen</button>` : html`<a class="btn sm" href="#/fahrt/${x.id}" data-exitlater="${x.id}">Ziel ändern</a>`}<button class="btn s sm" data-exitno="${x.id}">Nein, stimmt so</button></div></div>`;
}
/** «Ja, Fahrt anpassen»: Ausstieg am Halt i übernehmen. true, wenn es geklappt hat */
export async function exitYes(id, i) {
  const t = mine().find((x) => x.id === id); if (!t) return true;
  try { const n = t.stops[i].n; await applyEarlyExit(t, i); toast(`Angepasst: Ausstieg ${n}`);
    const now = mine().find((x) => x.id === id); if (now) syncDestination(now).then((r) => syncText(r) && toast(syncText(r))); return true; }
  catch (er) { toast(er?.message || "Anpassen ging nicht."); return false; }
}

document.addEventListener("click", async (e) => {
  const ok = e.target.closest?.("[data-exitok]"), no = e.target.closest?.("[data-exitno]"), later = e.target.closest?.("[data-exitlater]");
  if (no) { dismissExit(+no.dataset.exitno); return; }
  if (later) { try { sessionStorage.setItem("komp-edit", later.dataset.exitlater); } catch { /* privat */ } return; } // Fahrt-Seite öffnet «Bearbeiten»
  if (!ok) return;
  ok.disabled = true;
  if (!(await exitYes(...ok.dataset.exitok.split(":").map(Number)))) ok.disabled = false;
});
