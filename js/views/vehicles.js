import { S, mine } from "../store.js";
import { html, raw, uniq, count } from "../lib/util.js";
import { dateDe, num } from "../lib/format.js";
import { typeOf, typeFor, countryOf } from "../lib/types.js";
import { ruheTyp } from "../laufruhe.js";

// Ohne bekannte Baureihe wenigstens das Land zeigen (nur Ausland)
const label = (n, op, fallback) => typeOf(n, op) || (countryOf(n) && countryOf(n) !== "Schweiz" ? `Fahrzeug aus ${countryOf(n)}` : fallback);
import { unitsOf } from "../lib/stats.js";
import { albumOf, artOf, colorOf, bahnName, cardsOnTrip, CARDS } from "../lib/album.js";
import { lastOf, lastChance } from "../lib/lastcall.js";
import { emptyBox } from "../ui.js";
import { tripCard, bindCards } from "./cards.js";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" });
let lastOpen = false; // «weitere» bei der letzten Chance ausgeklappt
let tab = "meine", q = "", show = "alle";
const trips = (n) => `${num(n)} ${n === 1 ? "Fahrt" : "Fahrten"}`;

export function fleetView() {
  const own = () => {
    const m = {};
    mine().forEach((t) => unitsOf(t).forEach((n) => { const x = m[n] || (m[n] = { n: 0, km: 0, last: t.traveled_on, op: t.operator }); x.n++; x.km += t.km; if (t.traveled_on > x.last) x.last = t.traveled_on; }));
    return m;
  };
  // Sammelalbum: eine Karte pro Baureihe, noch fehlende sind grau
  const card = (x) => html`<a class="al-c ${x.owned ? "on" : ""} ${x.full ? "full" : ""}" href="#/album/${x.key}" style="--c:${colorOf(x.op)}"><span class="al-art">${raw(artOf(x))}</span><b class="ell">${x.name}</b><span class="mu ell">${x.sub || x.op}</span>
      <span class="pbar" aria-hidden="true"><i style="width:${x.total ? Math.min(100, x.got.size / x.total * 100).toFixed(1) : 0}%"></i></span>
      <span class="al-n">${x.full ? "✓ komplett" : x.got.size ? (x.open ? `${x.got.size} gesammelt` : `${x.got.size} von ${x.total}`) : x.owned ? "gefahren, ohne Nummer" : "fehlt noch"}</span></a>`;
  const opsOf = (V) => uniq(V.map((x) => x.op)); // Reihenfolge der Liste: grosse Bahnen zuerst
  // Letzte Chance: was bald ersetzt wird, das Dringendste zuerst
  const lastRow = ({ card: x, last: l }) => html`<a class="li tap" href="#/album/${x.key}"><span class="grow"><b class="ell">${x.name.startsWith(x.op) ? x.name : `${x.op} ${x.name}`}</b><span class="mu">${l.when}<br>${l.where}</span></span><span class="al-s ${x.owned ? "on" : ""}">${x.owned ? "✓ gesammelt" : "fehlt noch"}</span></a>`;
  const last = (cards) => { const L = lastChance(cards, today()), near = L.filter((x) => x.last.soon), far = L.filter((x) => !x.last.soon), top = near.slice(0, 3), more = near.slice(3);
    return L.length ? html`<section class="card al-last"><h3>Letzte Chance</h3><p class="mu">Diese Züge werden bald ersetzt.</p><div class="list">${top.map(lastRow)}</div>
      ${more.length || far.length ? html`<details ${lastOpen ? "open" : ""}><summary>${more.length + far.length} weitere</summary><div class="list">${more.map(lastRow)}</div>${far.length ? html`<h4>Nach ${new Date().getFullYear() + 4}</h4><div class="list">${far.map(lastRow)}</div>` : ""}</details>` : ""}</section>` : ""; };
  const album = () => {
    const A = albumOf(mine()), V = A.cards.filter((x) => show === "alle" || (show === "hab" ? x.owned : !x.owned));
    return html`<div class="card al-top"><div class="nz-pct"><b>${A.owned}</b><span class="mu">von ${A.cards.length} Baureihen gesammelt</span></div>
        <div class="pbar" role="img" aria-label="${A.owned} von ${A.cards.length} Baureihen"><i style="width:${(A.owned / A.cards.length * 100).toFixed(1)}%"></i></div>
        <div class="mu">${num(A.nrs)} ${A.nrs === 1 ? "Fahrzeug" : "verschiedene Fahrzeuge"}${A.full ? ` · ${A.full} ${A.full === 1 ? "Baureihe" : "Baureihen"} komplett` : ""}</div></div>
      ${last(A.cards)}
      <div class="chips" style="margin:12px 0">${[["alle", "Alle"], ["hab", `Gesammelt (${A.owned})`], ["fehlt", `Fehlt noch (${A.cards.length - A.owned})`]].map(([k, l]) => html`<button class="chip ${show === k ? "on" : ""}" data-show="${k}" aria-pressed="${String(show === k)}">${l}</button>`)}</div>
      ${V.length > 12 ? html`<input type="search" id="al-q" placeholder="Bahn oder Fahrzeug suchen" aria-label="Im Sammelalbum suchen" autocomplete="off" style="margin-bottom:12px"><p class="mu" data-al-none hidden>Nichts gefunden.</p>` : ""}
      ${V.length ? opsOf(V).map((op) => { const all = A.cards.filter((x) => x.op === op); return html`<section data-al-op><h3 class="fleet-op">${bahnName(op)} · ${all.filter((x) => x.owned).length} von ${all.length}</h3><div class="al-g">${V.filter((x) => x.op === op).map(card)}</div></section>`; }) : html`<div class="card">${show === "hab" ? emptyBox("Noch keine Baureihe gesammelt. Sobald beim Check-in ein Fahrzeug erkannt wird, landet es hier.") : emptyBox("Alle Baureihen gesammelt!")}</div>`}
      <p class="mu" style="font-size:13px;margin:4px 4px 16px">Trams, Schiffe und Standseilbahnen fehlen noch. Nur Fahrzeuge, die noch fahren (Stand Dez. 2026). Nummern von den Bahnen selbst, aus Wikipedia und von juergs.ch, keine amtliche Liste: Einzelne Angaben können veraltet sein. Fahrten mit ausgemusterten Zügen bleiben in deiner Liste, zählen hier aber nicht. RBS, AB und die Seilbahn von Hand erfassen (z. B. «Walzer 1003»). VZO-Busse: Modelle und Bestand laut <a href="https://www.vzo.ch/fahrzeugparkt" target="_blank" rel="noopener">vzo.ch</a>, die Wagennummern trägst du selbst ein.</p>`;
  };
  const page = () => {
    const m = own(), keys = Object.keys(m);
    const L = Object.entries(m).filter(([k]) => (k + " " + typeOf(k, m[k].op)).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last));
    return html`<div class="seg" style="margin-bottom:12px">${[["meine", `Meine (${keys.length})`], ["album", "Sammelalbum"]].map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`)}</div>
    ${tab === "meine" ? html`<div class="search" style="margin-bottom:12px"><input id="vq" type="search" enterkeyhint="search" autocorrect="off" spellcheck="false" placeholder="Fahrzeug oder Typ suchen" value="${q}"></div>
      ${L.length ? html`<div class="card list">${L.map(([k, x]) => html`<a class="li tap" href="#/fahrzeug/${encodeURIComponent(k)}"><span class="ln">${k}</span><div class="grow"><b>${label(k, x.op, "Typ unbekannt")}</b><div class="mu">zuletzt ${dateDe(x.last)} · ${num(x.km)} km</div></div><b class="right">${trips(x.n)}</b></a>`)}</div>` : html`<div class="card">${(keys.length ? emptyBox("Nichts gefunden.") : emptyBox(html`Noch keine Fahrzeuge erfasst. Beim Check-in werden sie automatisch gefunden.<br><a class="btn sm" style="margin-top:12px" href="#/checkin">Jetzt einchecken</a>`))}</div>`}` :
      album()}`;
  };
  return {
    title: "Fahrzeuge", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("#vq")?.matches(":focus")) main.innerHTML = String(page()); },
    mount(main) {
      main.addEventListener("toggle", (e) => { if (e.target.closest?.(".al-last")) lastOpen = e.target.open; }, true);
      main.addEventListener("input", (e) => { if (e.target.id !== "al-q") return; const w = e.target.value.trim().toLowerCase(); let any = false;
        main.querySelectorAll("[data-al-op]").forEach((sec) => { const head = sec.firstElementChild.textContent.toLowerCase().includes(w); let n = 0; sec.querySelectorAll(".al-c").forEach((c) => { c.hidden = !(head || c.textContent.toLowerCase().includes(w)); n += !c.hidden; }); sec.hidden = !n; any ||= !!n; });
        main.querySelector("[data-al-none]").hidden = any; });
      main.addEventListener("click", (e) => { const f = e.target.closest("[data-show]"); if (f) { show = f.dataset.show; main.innerHTML = String(page()); main.querySelector(`[data-show="${show}"]`)?.focus({ preventScroll: true }); return; } const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; main.innerHTML = String(page()); } });
      main.addEventListener("input", (e) => { if (e.target.id === "vq") { q = e.target.value; const pos = q.length; main.innerHTML = String(page()); const i = main.querySelector("#vq"); i.focus(); i.setSelectionRange(pos, pos); } });
    },
  };
}

/** Eine Baureihe im Album: alle Nummern, gefahrene farbig. */
export function albumView(key) {
  const page = () => {
    const x = albumOf(mine()).cards.find((c) => c.key === key);
    if (!x) return html`<div class="card">${emptyBox("Diese Baureihe gibt es im Album nicht.")}</div>`;
    const bus = x.kind === "bus", list = bus || x.open ? [...x.got].sort((a, b) => a.split(" ").pop() - b.split(" ").pop()) : x.nrs, miss = x.total - x.got.size;
    const l = lastOf(x.key, today()), seen = l && S.trips.filter((t) => cardsOnTrip(t).has(CARDS[x.i])).sort((a, b) => b.traveled_on.localeCompare(a.traveled_on))[0];
    return html`<div class="stack">
      <div class="card al-d ${x.owned ? "on" : ""}" style="--c:${colorOf(x.op)}"><span class="al-art">${raw(artOf(x))}</span><h2>${x.name}</h2><div class="mu">${[bahnName(x.op), x.sub].filter(Boolean).join(" · ")}</div>
        <div class="pbar" role="img" aria-label="${x.got.size} von ${x.total}"><i style="width:${x.total ? Math.min(100, x.got.size / x.total * 100).toFixed(1) : 0}%"></i></div>
        <b>${x.full ? "✓ Komplett gesammelt" : x.open ? `${x.got.size} gesammelt` : `${x.got.size} von ${x.total} ${bus ? "Bussen" : x.total === 1 ? "Fahrzeug" : "Fahrzeugen"}`}</b>${x.owned && !x.full && miss > 0 ? html` <span class="mu">· noch ${miss}</span>` : ""}
        ${x.open ? html`<p class="mu">Wird noch ausgeliefert, darum gibt es keine Gesamtzahl.</p>` : ""}
        ${x.owned && !x.got.size ? html`<p class="mu">Du bist schon damit gefahren, aber ohne Fahrzeugnummer. Trage die Nummer bei der Fahrt nach, dann füllt sich die Karte.</p>` : ""}
        ${x.owned ? html`<div class="kpis" style="margin-top:12px"><div class="kpi"><b>${num(x.rides)}</b><span>${x.rides === 1 ? "Fahrt" : "Fahrten"}</span></div><div class="kpi"><b>${num(x.km)}</b><span>km</span></div><div class="kpi"><b>${x.got.size}</b><span>gesammelt</span></div></div>
          <a class="li tap al-f" href="#/fahrt/${x.first.id}"><span class="grow"><span class="mu">Zum ersten Mal am ${dateDe(x.first.traveled_on)}</span><b class="ell">${x.first.from_station} → ${x.first.to_station}</b></span><span class="chev">›</span></a>` : html`<p class="mu">Noch nicht gesammelt.</p>`}</div>
      ${l ? html`<div class="card al-lc"><h3>${l.gone ? "Nicht mehr unterwegs" : "Letzte Chance"}</h3><b>${l.when[0].toUpperCase() + l.when.slice(1)}</b><p>${l.gone ? "Fuhr" : "Fährt"} hier: ${l.where}</p><p>${l.why}</p>${seen && !l.gone ? html`<p>In der App zuletzt gesehen: ${seen.from_station} → ${seen.to_station}, ${dateDe(seen.traveled_on)}</p>` : ""}<p class="mu">Quelle: <a href="${l.src[1]}" target="_blank" rel="noopener">${l.src[0]}</a> · Stand Dez. 2026, Pläne können sich ändern</p></div>` : ""}
      <div class="card"><h3>${bus ? "Gefahrene Busse" : x.open ? "Gefahrene Nummern" : "Alle Nummern"}</h3>${list.length ? html`<div class="tiles al-t" style="--c:${colorOf(x.op)}">${list.map((n) => html`<a href="#/fahrzeug/${encodeURIComponent(n)}" class="${x.got.has(n) ? "on" : ""}" aria-label="${n}${x.got.has(n) ? ", gefahren" : ", fehlt noch"}">${n.split(" ").pop()}</a>`)}</div>` : html`<p class="mu" style="margin:0">Noch keiner. Beim Einchecken unter «Fahrzeug aus Liste wählen» das Modell wählen und die Wagennummer eintippen.</p>`}</div></div>`;
  };
  return { back: "#/fahrzeuge", title: "Sammelalbum", html: page, keepScroll: true, refresh(main) { main.innerHTML = String(page()); } };
}

export function vehicleView(n) {
  const page = () => {
    const T = S.trips.filter((t) => (t.vehicle_numbers || []).includes(n)).sort((a, b) => b.traveled_on.localeCompare(a.traveled_on) || b.id - a.id);
    const typ = typeOf(n, T[0]?.operator) || T.find((t) => t.vehicle_type)?.vehicle_type || label(n, "", "");
    const land = countryOf(n), ruhe = ruheTyp(typ, (t) => typeFor(t.vehicle_numbers || [], t.operator) || t.vehicle_type);
    const km = T.reduce((s, t) => s + t.km, 0), riders = count(T.map((t) => t.rider)), first = T[T.length - 1], last = T[0];
    const myN = T.filter((t) => t.user_id === S.me.id).length;
    // Link aufs Profil der Person (eigene Fahrten: «Ich»)
    const who = (name) => { const t = T.find((x) => x.rider === name); return t?.user_id === S.me.id ? "#/ich" : "#/profil/" + t?.user_id; };
    const max = riders[0]?.[1] || 1;
    return html`<div class="stack">
      <div class="card"><div class="row"><span class="ln" style="font-size:20px;padding:8px 12px">${n}</span><div class="grow"><b style="font-size:20px">${typ || "Fahrzeug"}</b><div class="mu">${land && land !== "Schweiz" ? `${land} · ` : ""}${T.length ? (myN ? `Du bist ${myN === 1 ? "einmal" : `${myN}-mal`} mitgefahren` : "Du bist noch nicht mitgefahren") : "Noch niemand ist damit gefahren"}</div>${ruhe ? html`<div class="mu">${ruhe}</div>` : ""}</div></div>
        ${first ? html`<div class="v-when"><div><span class="mu">Zum ersten Mal</span><b>${dateDe(first.traveled_on)}</b><span class="mu ell">${first.rider}</span></div>${T.length > 1 ? html`<div><span class="mu">Zuletzt</span><b>${dateDe(last.traveled_on)}</b><span class="mu ell">${last.rider}</span></div>` : ""}</div>` : ""}
        <div class="kpis" style="margin-top:12px"><div class="kpi"><b>${T.length}</b><span>${T.length === 1 ? "Fahrt" : "Fahrten"}</span></div><div class="kpi"><b>${num(km)}</b><span>km</span></div><div class="kpi"><b>${riders.length}</b><span>${riders.length === 1 ? "Person" : "Personen"}</span></div></div></div>
      ${riders.length >= 3 ? html`<div class="card"><h3>Wer ist damit gefahren</h3>${riders.map(([k, v]) => html`<div style="margin:8px 0"><div class="row"><a class="grow ell" href="${who(k)}">${k}</a><b>${trips(v)}</b></div><div class="meter"><i style="width:${Math.round(v / max * 100)}%"></i></div></div>`)}</div>`
        : riders.length ? html`<div class="card list"><h3 class="v-h">Wer ist damit gefahren</h3>${riders.map(([k, v]) => html`<a class="li tap" href="${who(k)}"><span class="grow ell">${k}</span><span class="mu">${trips(v)}</span><span class="chev">›</span></a>`)}</div>` : ""}
      ${T.length ? html`<div class="sec">Fahrten</div>${T.slice(0, 30).map((t) => tripCard(t))}` : ""}</div>`;
  };
  return { back: "#/fahrzeuge", title: n, html: page, keepScroll: true, refresh(main) { main.innerHTML = String(page()); }, mount: bindCards };
}
