// Nächster Zug der gespeicherten Reise (Feed, Check-in, Live-Seite) und Umschalter «Einchecken | Reise planen». Klein, weil der Feed es beim Start braucht; die Seite selbst ist js/views/plan.js.
import { html } from "../lib/util.js";
import { hm } from "../lib/format.js";
import { lineBadge } from "../ui.js";
import { activePlan, ms } from "../lib/plans.js";
import { myPlans } from "../plans.js";
import { dayText, planPre } from "../reiseseite.js";

const inMin = (t, now) => { const m = Math.round((t - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };

// ---------- Nächster Zug einer Reise (Feed und Check-in) ----------

/** Karte «Deine Reise nach …» mit dem nächsten Zug; null, wenn keine Reise dran ist. */
export function planCard(now = Date.now()) {
  const a = activePlan(myPlans(), now); if (!a) return "";
  const { plan, i, leg, soon } = a, n = plan.legs.length, dep = ms(leg.dep);
  return html`<div class="card pl-next"><div class="row mu" style="font-size:13px"><a class="grow" href="#/reise/${plan.id}">Deine Reise nach <b>${plan.to_station}</b> ›</a>${n > 1 ? html`<span>Zug ${i + 1} von ${n}</span>` : ""}</div>
    <div class="row" style="margin-top:6px">${lineBadge(leg)}<div class="grow ell"><b>${hm(dep)} ab ${leg.from.n}</b>${leg.pl ? html` <span class="mu">· Gleis ${leg.pl}</span>` : ""}
      <div class="mu ell">nach ${leg.to.n} · an ${hm(ms(leg.arr))}</div></div></div>
    ${soon ? html`<a class="btn" style="margin-top:10px;width:100%" href="#/checkin/${encodeURIComponent(leg.from.n)}" data-plck="${plan.id}:${i}">Einchecken</a>`
      : html`<div class="mu" style="margin-top:8px">Abfahrt ${dayText(dep, now) === "heute" ? inMin(dep, now) : `${dayText(dep, now)} ${hm(dep)}`} · Einchecken geht ab 60 Minuten vorher</div>`}</div>`;
}

export const keepPre = (pre) => { try { sessionStorage.setItem("komp-ck", JSON.stringify(pre)); } catch { /* privat */ } };
// Tipp auf «Einchecken»: Abschnitt für den Check-in merken (Zug und Ausstieg werden dort gleich gewählt), dann zum Check-in.
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-plck]"); if (!b) return;
  const pre = planPre(...b.dataset.plck.split(":").map(Number)); if (pre) keepPre(pre);
});

/** Umschalter oben beim Einchecken und bei den Reisen (nur Handy, am PC steht «Reisen» links) */
export const planTabs = (on) => html`<div class="seg m-seg" style="margin-bottom:14px">${[["checkin", "Einchecken"], ["reise", "Reise planen"]].map(([k, l]) => html`<button class="${k === on ? "on" : ""}" aria-pressed="${String(k === on)}" data-pltab="${k}">${l}</button>`)}</div>`;
document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-pltab]"); if (b && !b.classList.contains("on")) location.hash = "#/" + b.dataset.pltab; });
