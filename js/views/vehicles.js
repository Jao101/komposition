import { S, mine } from "../store.js";
import { html, uniq, count } from "../lib/util.js";
import { dateDe, num } from "../lib/format.js";
import { typeOf, countryOf, FLEET, fleetNumbers } from "../lib/types.js";

// Ohne bekannte Baureihe wenigstens das Land zeigen (nur Ausland)
const label = (n, op, fallback) => typeOf(n, op) || (countryOf(n) && countryOf(n) !== "Schweiz" ? `Fahrzeug aus ${countryOf(n)}` : fallback);
import { unitsOf } from "../lib/stats.js";
import { emptyBox } from "../ui.js";
import { tripCard, bindCards } from "./cards.js";

let tab = "meine", q = "";
const trips = (n) => `${num(n)} ${n === 1 ? "Fahrt" : "Fahrten"}`;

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
      ${L.length ? html`<div class="card list">${L.map(([k, x]) => html`<a class="li tap" href="#/fahrzeug/${encodeURIComponent(k)}"><span class="ln">${k}</span><div class="grow"><b>${label(k, x.op, "Typ unbekannt")}</b><div class="mu">zuletzt ${dateDe(x.last)} · ${num(x.km)} km</div></div><b class="right">${trips(x.n)}</b></a>`)}</div>` : html`<div class="card">${(keys.length ? emptyBox("🔍", "Nichts gefunden.") : emptyBox("🚆", html`Noch keine Fahrzeuge erfasst. Beim Check-in werden sie automatisch gefunden.<br><a class="btn sm" style="margin-top:12px" href="#/checkin">Jetzt einchecken</a>`))}</div>`}` :
      html`${uniq(FLEET.map((f) => f[3])).map((op) => html`<h3 class="fleet-op">${op}</h3><div class="card">${FLEET.filter((f) => f[3] === op).map((f) => { const N = fleetNumbers(f), g = N.filter((n) => seen.has(n)).length;
        if (!f[2]) { const pre = f[1] + " ", G = keys.filter((n) => n.startsWith(pre) && /^\d+$/.test(n.slice(pre.length))).sort((a, b) => a.slice(pre.length) - b.slice(pre.length)); // Bus ohne Nummernliste
          return html`<details class="fleet"><summary>${f[0]} <span class="mu">· ${G.length} gefahren${f[4] ? ` · Bestand ${f[4]}` : ""}</span></summary>${f[4] ? html`<div class="pbar"><i style="width:${Math.min(100, Math.round(G.length / f[4] * 100))}%"></i></div>` : ""}${G.length ? html`<div class="tiles">${G.map((n) => html`<a href="#/fahrzeug/${encodeURIComponent(n)}" class="on">${n.slice(pre.length)}</a>`)}</div>` : html`<p class="mu" style="margin:8px 0 0">Noch keiner. Beim Einchecken unter «Fahrzeug aus Liste wählen» das Modell wählen und die Wagennummer eintippen.</p>`}</details>`; }
        return html`<details class="fleet"><summary>${f[0]} <span class="mu">· ${g} von ${N.length}</span></summary><div class="pbar"><i style="width:${Math.round(g / N.length * 100)}%"></i></div><div class="tiles">${N.map((n) => html`<a href="#/fahrzeug/${encodeURIComponent(n)}" class="${seen.has(n) ? "on" : ""}">${n.split(" ").pop()}</a>`)}</div></details>`; })}</div>`)}
      <p class="mu" style="font-size:13px;margin:4px 4px 16px">Nummern aus Wikipedia (Stand Dez. 2026), keine amtliche Liste. Einzelne Fahrzeuge können fehlen oder schon ausgemustert sein. RBS, AB und die Seilbahn von Hand erfassen (z. B. «Walzer 1003»). VZO-Busse: Modelle und Bestand laut <a href="https://www.vzo.ch/fahrzeugparkt" target="_blank" rel="noopener">vzo.ch</a>, die Wagennummern trägst du selbst ein.</p>`}`;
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
    const km = T.reduce((s, t) => s + t.km, 0), riders = count(T.map((t) => t.rider)), first = T[T.length - 1], last = T[0];
    const myN = T.filter((t) => t.user_id === S.me.id).length;
    // Link aufs Profil der Person (eigene Fahrten: «Ich»)
    const who = (name) => { const t = T.find((x) => x.rider === name); return t?.user_id === S.me.id ? "#/ich" : "#/profil/" + t?.user_id; };
    const max = riders[0]?.[1] || 1;
    return html`<div class="stack">
      <div class="card"><div class="row"><span class="ln" style="font-size:20px;padding:8px 12px">${n}</span><div class="grow"><b style="font-size:20px">${typ || "Fahrzeug"}</b><div class="mu">${land && land !== "Schweiz" ? `${land} · ` : ""}${T.length ? (myN ? `Du bist ${myN === 1 ? "einmal" : `${myN}-mal`} mitgefahren` : "Du bist noch nicht mitgefahren") : "Noch niemand ist damit gefahren"}</div></div></div>
        ${first ? html`<div class="v-when"><div><span class="mu">Zum ersten Mal</span><b>${dateDe(first.traveled_on)}</b><span class="mu ell">${first.rider}</span></div>${T.length > 1 ? html`<div><span class="mu">Zuletzt</span><b>${dateDe(last.traveled_on)}</b><span class="mu ell">${last.rider}</span></div>` : ""}</div>` : ""}
        <div class="kpis" style="margin-top:12px"><div class="kpi"><b>${T.length}</b><span>${T.length === 1 ? "Fahrt" : "Fahrten"}</span></div><div class="kpi"><b>${num(km)}</b><span>km</span></div><div class="kpi"><b>${riders.length}</b><span>${riders.length === 1 ? "Person" : "Personen"}</span></div></div></div>
      ${riders.length >= 3 ? html`<div class="card"><h3>Wer ist damit gefahren</h3>${riders.map(([k, v]) => html`<div style="margin:8px 0"><div class="row"><a class="grow ell" href="${who(k)}">${k}</a><b>${trips(v)}</b></div><div class="meter"><i style="width:${Math.round(v / max * 100)}%"></i></div></div>`)}</div>`
        : riders.length ? html`<div class="card list"><h3 class="v-h">Wer ist damit gefahren</h3>${riders.map(([k, v]) => html`<a class="li tap" href="${who(k)}"><span class="grow ell">${k}</span><span class="mu">${trips(v)}</span><span class="chev">›</span></a>`)}</div>` : ""}
      ${T.length ? html`<div class="sec">Fahrten</div>${T.slice(0, 30).map((t) => tripCard(t))}` : ""}</div>`;
  };
  return { back: "#/fahrzeuge", title: n, html: page, keepScroll: true, refresh(main) { main.innerHTML = String(page()); }, mount: bindCards };
}
