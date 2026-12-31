// Eine gespeicherte Reise (#/reise/<Nummer>): Ablauf mit Live-Stand, Umsteigen, Wagenreihung, Ändern und Teilen. Daten aus js/reiselive.js.
import { html } from "../lib/util.js";
import { lineBadge, toast } from "../ui.js";
import { planDetail, planLoad, carsLoad, planGone, AUTO } from "../reiselive.js";
import { myPlans, deletePlan, planAuto } from "../plans.js";
import { planBack, planEdit, planShareText } from "../reiseseite.js";
import { S } from "../store.js";
import { trainStrip } from "./formation.js";
import { shareText, toCalendar, sumLine } from "./plan.js";

const plus = (d) => (d > 0 ? html` <span class="late">+${d}</span>` : "");
const gleis = (pl, neu) => (neu ? html` <span class="late">neu Gleis ${neu}</span>` : pl ? html` <span class="mu">Gleis ${pl}</span>` : "");
const wagons = (c, id, open) => html`<details class="rj-fz" data-fz="${id}" ${open ? "open" : ""}><summary>Wagenreihung</summary>${c.warn ? html`<p class="pl-warn">${c.warn}</p>` : ""}${trainStrip(c.L, { isShort: c.short })}${c.sum.length ? html`<div class="rj-sum">${c.sum.map((t) => html`<span>${t}</span>`)}</div>` : ""}</details>`;
const leg = (x, id, open) => html`<li class="rj-l ${x.st} ${x.gone ? "gone" : ""}" ${x.st === "now" || x.st === "next" ? html`aria-current="step"` : ""}>
    <div class="rj-h"><span class="rj-t"><b>${x.dep}</b>${plus(x.d)}</span><span class="rj-o"><b>${x.from}</b>${gleis(x.pl, x.neu)}</span></div>
    <div class="rj-m"><div class="rj-z">${lineBadge(x.l)}<span class="mu">${x.sub}</span></div>
      ${x.gone ? html`<div class="pl-warn bad">Fällt aus</div>` : x.trip ? html`<div class="rj-ok">Eingecheckt</div>` : x.st === "now" ? html`<div class="mu">Unterwegs, nicht eingecheckt</div>` : ""}
      ${x.go ? html`<a class="btn" href="#/checkin/${encodeURIComponent(x.from)}" data-plck="${id}:${x.i}">Einchecken</a>` : ""}
      ${x.cars ? wagons(x.cars, x.i, open(x)) : ""}</div>
    <div class="rj-h"><span class="rj-t"><b>${x.arr}</b>${plus(x.da)}</span><span class="rj-o"><b>${x.to}</b>${gleis(x.plArr)}</span></div>
  </li>${x.change ? html`<li class="rj-u ${x.change.k}">${x.change.t}</li>` : ""}`;

export function planTripView(id) {
  const fz = new Map(); // von Hand auf- oder zugeklappte Wagenreihungen
  const page = () => {
    const d = planDetail(id); if (!d) return html`<div class="mu">Reise wird geladen …</div>`;
    const open = (x) => fz.get(x.i) ?? (x.st === "next"); // der nächste Zug steht offen
    return html`<div class="stack"><div class="card rj-top"><h2>${d.title}</h2><div class="mu">${d.sub}</div>${sumLine(d.sum)}
      ${d.swap ? html`<a class="btn" href="#/reise/${d.swap}">Andere Verbindung suchen</a>` : ""}${d.edit ? html`<button class="btn s sm" data-rj="edit">Reise ändern</button><label class="ck-priv rj-auto"><span class="grow"><b>${AUTO[0]}</b><span class="mu">${AUTO[1]}</span></span><input type="checkbox" class="sw" role="switch" data-rjauto ${d.auto ? "checked" : ""}></label>` : ""}</div>
      <ol class="card rj">${d.legs.map((x) => leg(x, d.id, open))}</ol>
      <div class="card pl-acts rj-acts"><button class="btn q sm" data-rj="back">Rückreise</button><button class="btn q sm" data-rj="share">Teilen</button><button class="btn q sm" data-rj="cal">Kalender</button><button class="btn q sm" data-rj="del">Löschen</button></div></div>`;
  };
  return {
    back: "#/reise", title: "Reise", html: page, keepScroll: true,
    refresh(main) { const x = main.querySelector(".rj-fz[open] .pf-wrap")?.scrollLeft || 0; main.innerHTML = String(page()); const w = main.querySelector(".rj-fz[open] .pf-wrap"); if (w && x) w.scrollLeft = x; },
    mount(main) {
      let stop = false; const p = () => myPlans().find((x) => x.id === +id);
      const draw = () => { if (!stop) this.refresh(main); };
      const missing = () => { if (stop || p() || !S.loaded) return false; stop = true; if (!planGone(id)) toast("Diese Reise gibt es nicht mehr."); location.replace("#/reise"); return true; };
      const tick = () => { if (stop || document.hidden || missing()) return; planLoad(p(), draw); carsLoad(p(), draw); draw(); };
      setTimeout(tick); const timer = setInterval(tick, 3e4); document.addEventListener("visibilitychange", tick);
      main.addEventListener("toggle", (e) => { const d = e.target.closest?.("[data-fz]"); if (d) fz.set(+d.dataset.fz, d.open); }, true);
      main.addEventListener("change", async (e) => {
        const b = e.target.closest("[data-rjauto]"), x = p(); if (!b || !x) return; const on = b.checked;
        try { await planAuto(x.id, on); toast(on ? "Diese Reise checkt sich selbst ein" : "Automatisches Einchecken ausgeschaltet"); } catch { toast("Nicht gespeichert, kein Netz?"); draw(); }
      });
      main.addEventListener("click", async (e) => {
        const k = e.target.closest("[data-rj]")?.dataset.rj, x = p(); if (!k || !x) return;
        if (k === "edit") { const msg = planEdit(x.id); if (msg) return toast(msg); location.hash = "#/reise/suchen"; }
        else if (k === "back") { planBack(x.id); location.hash = "#/reise"; }
        else if (k === "share") shareText(planShareText(x));
        else if (k === "cal") toCalendar(x);
        else if (confirm("Diese Reise löschen?")) { try { stop = true; await deletePlan(x.id); toast("Reise gelöscht"); location.replace("#/reise"); } catch (err) { stop = false; toast("Nicht gelöscht: " + (err.message || "Fehler")); } }
      });
      return () => { stop = true; clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
    },
  };
}
