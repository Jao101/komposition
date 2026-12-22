// «Schweiz freifahren» (#/netz, #/netz/<Person>): Bahnnetz grau, gefahrene Strecken farbig, Prozent pro Kanton
import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { num } from "../lib/format.js";
import { pct, counts } from "../lib/netz.js";
import { modeOf } from "../lib/modes.js";
import { standOf } from "../netz.js";
import { makeMap, leaflet, ensureRoutes, needsRoute } from "../maps.js";
import { emptyBox, toast } from "../ui.js";
import { shareNet } from "./tripshare.js";

const OPEN = "#64748b", DONE = "#0f9d8a";
const km = (v) => num(v, v < 10 ? 1 : 0) + " km";
// Fehlende km: aufgerundet, damit nie «noch 0 km» steht
const leftKm = (v) => num(v < 10 ? Math.ceil(v * 10 - 1e-9) / 10 : Math.ceil(v), 1) + " km";

export function netzView(who) {
  const uid = who || S.me.id, isMe = uid === S.me.id;
  let map = null, lines = [], st = null, sel = "", stop = false, run = 0;
  const name = () => S.trips.find((t) => t.user_id === uid)?.rider || "Unbekannt";

  const row = (c) => html`<button class="nz-k ${sel === c.k ? "on" : ""}" data-k="${c.k}" aria-pressed="${sel === c.k}">
    <span class="row"><b class="grow ell">${c.name}${c.full ? " ✓" : ""}</b><b>${pct(c.part)}</b></span>
    <span class="pbar" aria-hidden="true"><i style="width:${(c.part * 100).toFixed(1)}%"></i></span>
    <span class="mu">${c.full ? `Komplett · ${km(c.km)}` : `${km(c.done)} von ${km(c.km)} · noch ${leftKm(Math.min(c.open, Math.round(c.km)))}`}</span></button>`;
  const numbers = () => html`<div class="card nz-top"><div class="nz-pct"><b>${pct(st.part, 1)}</b><span class="mu">vom Schweizer Bahnnetz</span></div>
      <div class="pbar" role="img" aria-label="${pct(st.part, 1)} gefahren"><i style="width:${(st.part * 100).toFixed(1)}%"></i></div>
      <div class="mu">${km(st.km)} von ${km(st.total)} gefahren</div>
      ${isMe ? html`<div class="nz-share"><button class="btn s sm" data-share>↗ Als Bild teilen</button>${mine().some((t) => t.is_private && counts(t)) ? html`<span class="mu">Im Bild zählen nur öffentliche Fahrten.</span>` : ""}</div>` : ""}</div>
    ${st.next ? html`<button class="card tap nz-next" data-k="${st.next.k}"><span class="p-ic" aria-hidden="true">🎯</span><span class="grow"><span class="mu">Nächstes Ziel</span><b>${st.next.name}</b><span class="mu">Noch ${leftKm(st.next.open)} bis zum ganzen Kanton</span></span><span class="chev">›</span></button>` : ""}
    ${isMe && st.open ? html`<p class="mu" style="margin-bottom:0">${st.open === 1 ? "Bei 1 Zugfahrt fehlt" : `Bei ${st.open} Zugfahrten fehlt`} noch die genaue Strecke. Sie ${st.open === 1 ? "zählt" : "zählen"}, sobald sie berechnet ist.</p>` : ""}`;
  const list = () => html`<div class="card"><h3>Kantone</h3><p class="mu" style="margin:0 0 4px">Antippen zeigt den Kanton auf der Karte.</p>${st.cantons.map(row)}</div>
    <details class="card nz-info"><summary>So wird gezählt</summary><p class="mu">Es zählen nur Züge, keine Trams, Busse und Museumsbahnen. Ein Streckenstück gilt als gefahren, wenn du den grössten Teil davon gefahren bist. Tunnel und alte Strecke zählen einzeln.${isMe ? " Deine privaten Fahrten zählen mit, das siehst nur du." : " Hier zählen nur öffentliche Fahrten."}</p>
      <p class="mu">Quelle Schienennetz: Bundesamt für Verkehr BAV, Stand ${new Date(st.net.stand + "T12:00:00").toLocaleDateString("de-CH")}. Kantonsgrenzen: swisstopo.</p></details>`;
  const shell = () => html`<div class="nz"><div class="nz-map"><div id="nmap" class="map"></div><div class="mu nz-leg"><i style="background:${DONE}"></i> gefahren <i style="background:${OPEN}"></i> noch offen <button class="lnk" data-ch hidden>Ganze Schweiz</button></div></div>
    <div class="stack nz-side" id="nzside"><div class="card"><div class="mu">Bahnnetz wird geladen …</div></div></div></div>`;

  function side(main) { main.querySelector("#nzside").innerHTML = String(html`${numbers()}${list()}`); main.querySelector("[data-ch]").hidden = !sel; }
  const style = (i) => { const d = st.done.has(i), off = sel && st.net.segs[i].k !== sel; return { color: d ? DONE : OPEN, weight: d ? 4 : 2, opacity: off ? .2 : d ? .95 : .6 }; };
  function paint() {
    if (!map || !st) return;
    if (!lines.length) {
      const renderer = L.canvas({ padding: .3, tolerance: 8 });
      lines = st.net.segs.map((s, i) => L.polyline(s.line, { ...style(i), renderer }).addTo(map).bindPopup(() => `<b>${esc(s.a)} – ${esc(s.b)}</b><br>${km(s.km)} · ${st.done.has(i) ? "gefahren ✓" : "noch offen"}`));
    } else lines.forEach((l, i) => l.setStyle(style(i)));
    lines.forEach((l, i) => st.done.has(i) && l.bringToFront());
  }
  function zoom() {
    if (!map || !st) return;
    const P = st.net.segs.filter((s) => !sel || s.k === sel).flatMap((s) => s.line);
    map.fitBounds(L.latLngBounds(P), { padding: [14, 14] });
  }
  async function update(main, first) {
    const n = ++run;
    try { const r = await standOf(uid); if (stop || n !== run) return; st = r; } catch {
      if (!stop && !st) main.querySelector("#nzside").innerHTML = String(html`<div class="card">${emptyBox("📡", "Das Bahnnetz konnte nicht geladen werden.")}<button class="btn s" data-again>Nochmals versuchen</button></div>`);
      return;
    }
    side(main); paint(); if (first) zoom();
  }

  return {
    back: isMe ? "#/ich" : "#/profil/" + uid, title: isMe ? "Schweiz freifahren" : `Schweiz freifahren: ${name()}`, html: shell, keepScroll: true,
    refresh(main) { update(main); },
    mount(main) {
      const ready = () => { if (stop) return; map = makeMap(main.querySelector("#nmap")); map.options.zoomSnap = .25; map.attributionControl.addAttribution("Schienennetz: BAV"); map.setView([46.82, 8.23], 7); paint(); zoom(); };
      window.L ? ready() : leaflet().then(ready, () => { if (!stop) main.querySelector("#nmap").innerHTML = '<div class="empty">Karte konnte nicht geladen werden.</div>'; });
      update(main, true);
      // Eigene Zugfahrten ohne Strecke: nachrechnen, die Seite zählt danach mit
      if (isMe) ensureRoutes(mine().filter((t) => modeOf(t.category) === "rail" && needsRoute(t)), () => { if (!stop) update(main); });
      main.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.share !== undefined) {
          b.disabled = true;
          return void standOf(uid, true).then((p) => (p.km > 0 ? shareNet(p, S.name || name(), uid) : toast("Im Bild zählen nur öffentliche Fahrten. Du hast noch keine."))).catch(() => toast("Das Bild konnte nicht erstellt werden.")).finally(() => { b.disabled = false; });
        }
        if (b.dataset.again !== undefined) return update(main, true);
        if (b.dataset.ch !== undefined) sel = ""; else if (b.dataset.k) sel = sel === b.dataset.k && b.matches(".nz-k") ? "" : b.dataset.k; else return;
        const k = b.dataset.k, inList = b.matches(".nz-k"); side(main); paint(); zoom();
        if (inList) main.querySelector(`.nz-k[data-k="${k}"]`)?.focus({ preventScroll: true });
        main.querySelector(".nz-map").scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      return () => { stop = true; map?.remove(); map = null; lines = []; };
    },
  };
}
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
