// Datenschutz: Texte in js/setzseite.js. Auch ohne Anmeldung lesbar (Startseite).
import { html } from "../lib/util.js";
import { PRIVACY, PRIVACY_END } from "../setzseite.js";

/** Absatz aus Text und Links [Text, Adresse] */
export const linked = (L) => L.map((x) => (Array.isArray(x) ? /^mailto:/.test(x[1]) ? html`<a href="${x[1]}">${x[0]}</a>` : html`<a href="${x[1]}" target="_blank" rel="noopener">${x[0]}</a>` : x));
export const privacyHtml = () => html`${PRIVACY.map(([t, L]) => html`<h3 aria-level="2">${t}</h3><ul class="pv">${L.map((x) => html`<li>${x}</li>`)}</ul>`)}
  <p class="mu">${linked(PRIVACY_END)}</p>`;

export function privacyView() {
  return { back: "#/einstellungen/konto", title: "Datenschutz", html: () => html`<div class="card pv-card">${privacyHtml()}</div>` };
}
