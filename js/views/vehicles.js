import { S, mine } from "../store.js";
import { html, uniq, count } from "../lib/util.js";
import { dateDe, num } from "../lib/format.js";
import { typeOf, countryOf, FLEET, fleetNumbers } from "../lib/types.js";

// Ohne bekannte Baureihe wenigstens das Land zeigen (nur Ausland)
const label = (n, op, fallback) => typeOf(n, op) || (countryOf(n) && countryOf(n) !== "Schweiz" ? `Fahrzeug aus ${countryOf(n)}` : fallback);
import { unitsOf } from "../lib/stats.js";
import { emptyBox, topList } from "../ui.js";
import { tripCard, bindCards } from "./cards.js";

let tab = "meine", q = "";

export function fleetView() {
  const own = () => {
    const m = {};
    mine().forEach((t) => unitsOf(t).forEach((n) => { const x = m[n] || (m[n] = { n: 0, km: 0, last: t.traveled_on, op: t.operator }); x.n++; x.km += t.km; if (t.traveled_on > x.last) x.last = t.traveled_on; }));
    return m;
  };
  const page = () => {
    const m = own(), keys = Object.keys(m), seen = new Set(keys);
    const L = Object.entries(m).filter(([k]) => (k + " " + typeOf(k, m[k].op)).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last));
    return html`<div class="seg" style="margin-bottom:12px">${[["meine", `Meine (${keys.length})`], ["album", "Flottenalbum"]].map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`)}</div>
    ${tab === "meine" ? html`<div class="search" style="margin-bottom:12px"><input id="vq" type="search" enterkeyhint="search" autocorrect="off" spellcheck="false" placeholder="Fahrzeug oder Typ suchen" value="${q}"></div>
      ${L.length ? html`<div class="card list">${L.map(([k, x]) => html`<a class="li tap" href="#/fahrzeug/${encodeURIComponent(k)}"><span class="ln">${k}</span><div class="grow"><b>${label(k, x.op, "Typ unbekannt")}</b><div class="mu">zuletzt ${dateDe(x.last)} · ${num(x.km)} km</div></div><b>${x.n}×</b></a>`)}</div>` : html`<div class="card">${(keys.length ? emptyBox("🔍", "Nichts gefunden.") : emptyBox("🚆", html`Noch keine Fahrzeuge erfasst. Beim Check-in werden sie automatisch gefunden.<br><a class="btn sm" style="margin-top:12px" href="#/checkin">Jetzt einchecken</a>`))}</div>`}` :
      html`<div class="card">${FLEET.map((f) => { const N = fleetNumbers(f), g = N.filter((n) => seen.has(n)).length;
        return html`<details class="fleet"><summary>${f[0]} <span class="mu">· ${g} von ${N.length}</span></summary><div class="pbar"><i style="width:${Math.round(g / N.length * 100)}%"></i></div><div class="tiles">${N.map((n) => html`<a href="#/fahrzeug/${encodeURIComponent(n)}" class="${seen.has(n) ? "on" : ""}">${n.slice(4)}</a>`)}</div></details>`; })}</div>`}`;
  };
  return {
    title: "Fahrzeuge", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("#vq")?.matches(":focus")) { const open = [...main.querySelectorAll("details[open]")].map((d) => d.firstChild.textContent); main.innerHTML = String(page()); main.querySelectorAll("details").forEach((d) => open.includes(d.firstChild.textContent) && (d.open = true)); } },
    mount(main) {
      main.addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; main.innerHTML = String(page()); } });
      main.addEventListener("input", (e) => { if (e.target.id === "vq") { q = e.target.value; const pos = q.length; main.innerHTML = String(page()); const i = main.querySelector("#vq"); i.focus(); i.setSelectionRange(pos, pos); } });
    },
  };
}

export function vehicleView(n) {
  const page = () => {
    const T = S.trips.filter((t) => (t.vehicle_numbers || []).includes(n)).sort((a, b) => b.traveled_on.localeCompare(a.traveled_on) || b.id - a.id);
    const typ = typeOf(n, T[0]?.operator) || T.find((t) => t.vehicle_type)?.vehicle_type || label(n, "", "");
    const land = countryOf(n);
    const km = T.reduce((s, t) => s + t.km, 0), riders = count(T.map((t) => t.rider)), first = T[T.length - 1];
    const myN = T.filter((t) => t.user_id === S.me.id).length;
    return html`<div class="stack">
      <div class="card"><div class="row"><span class="ln" style="font-size:20px;padding:8px 12px">${n}</span><div class="grow"><b style="font-size:20px">${typ || "Fahrzeug"}</b><div class="mu">${land && land !== "Schweiz" ? `${land} · ` : ""}${T.length ? (myN ? `Du bist ${myN}× mitgefahren` : "Du bist noch nicht mitgefahren") : "Noch niemand ist damit gefahren"}</div></div></div>
        <div class="kpis" style="margin-top:12px"><div class="kpi"><b>${T.length}</b><span>Fahrten</span></div><div class="kpi"><b>${num(km)}</b><span>km</span></div><div class="kpi"><b>${riders.length}</b><span>Personen</span></div></div>
        ${first ? html`<p class="mu" style="margin-bottom:0">Zum ersten Mal erfasst am ${dateDe(first.traveled_on)} (${first.rider}).</p>` : ""}</div>
      ${riders.length > 1 ? topList("Wer ist damit gefahren", riders) : ""}
      ${T.length ? html`<div class="sec">Fahrten</div>${T.slice(0, 30).map((t) => tripCard(t))}` : ""}</div>`;
  };
  return { back: "#/fahrzeuge", title: n, html: page, keepScroll: true, refresh(main) { main.innerHTML = String(page()); }, mount: bindCards };
}
