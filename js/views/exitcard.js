// Karte «Ausgestiegen in …?» / «Weitergefahren?» (Auto-Checkout) für Feed und Live-Seite.
import { html } from "../lib/util.js";
import { toast } from "../ui.js";
import { mine } from "../store.js";
import { syncDestination, syncText } from "../traewelling.js";
import { exitHint, dismissExit, applyEarlyExit, watchTrip } from "../checkout.js";

/** Karte zur Fahrt t (oder zur gerade beobachteten eigenen Fahrt); "" wenn es nichts zu fragen gibt. */
export function exitCard(t = watchTrip()) {
  const h = exitHint(t); if (!h) return "";
  if (h.kind === "early") return html`<div class="card ex-card" role="status"><b>Ausgestiegen in ${h.n}?</b>
    <div class="mu">Laut GPS bist du in ${h.n} ausgestiegen, nicht in ${t.to_station}.</div>
    <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><button class="btn sm" data-exitok="${t.id}:${h.i}">Ja, Fahrt anpassen</button><button class="btn s sm" data-exitno="${t.id}">Nein, stimmt so</button></div></div>`;
  return html`<div class="card ex-card" role="status"><b>Weitergefahren?</b>
    <div class="mu">Laut GPS bist du nach ${t.to_station} noch weitergefahren.</div>
    <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><a class="btn sm" href="#/fahrt/${t.id}" data-exitlater="${t.id}">Ziel ändern</a><button class="btn s sm" data-exitno="${t.id}">Nein, stimmt so</button></div></div>`;
}

document.addEventListener("click", async (e) => {
  const ok = e.target.closest?.("[data-exitok]"), no = e.target.closest?.("[data-exitno]"), later = e.target.closest?.("[data-exitlater]");
  if (no) { dismissExit(+no.dataset.exitno); return; }
  if (later) { try { sessionStorage.setItem("komp-edit", later.dataset.exitlater); } catch { /* privat */ } return; } // Fahrt-Seite öffnet «Bearbeiten»
  if (!ok) return;
  const [id, i] = ok.dataset.exitok.split(":").map(Number), t = mine().find((x) => x.id === id); if (!t) return;
  ok.disabled = true;
  try { const n = t.stops[i].n; await applyEarlyExit(t, i); toast(`Angepasst: Ausstieg ${n}`);
    const now = mine().find((x) => x.id === id); if (now) syncDestination(now).then((r) => syncText(r) && toast(syncText(r))); }
  catch (er) { ok.disabled = false; toast(er?.message || "Anpassen ging nicht."); }
});
