// «Schweiz freifahren» (#/netz, #/netz/<Person>): Bahnnetz grau, gefahrene Strecken farbig, Prozent pro Kanton
import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { modeOf } from "../lib/modes.js";
import { standOf } from "../netz.js";
import { OPEN, DONE, TODO, netName, netTitle, netInfo, segInfo, cantonInfo } from "../netzseite.js";
import { makeMap, leaflet, ensureRoutes, needsRoute } from "../maps.js";
import { emptyBox, toast } from "../ui.js";
import { shareNet } from "./tripshare.js";

export function netzView(who) {
  const uid = who || S.me.id, isMe = uid === S.me.id;
  let map = null, lines = [], st = null, sel = "", stop = false, run = 0, K = null, gap = -1, all = false; // K: gewählter Kanton, gap: angetippte Strecke daraus

  const row = (c) => html`<button class="nz-k ${sel === c.k ? "on" : ""}" data-k="${c.k}" aria-pressed="${String(sel === c.k)}">
    <span class="row"><b class="grow ell">${c.name}</b><b>${c.pct}</b></span>
    <span class="pbar" aria-hidden="true"><i style="width:${(c.part * 100).toFixed(1)}%"></i></span>
    <span class="mu">${c.t}</span></button>`;
  const numbers = (I) => html`<div class="card nz-top"><div class="nz-pct"><b>${I.pct}</b><span class="mu">vom Schweizer Bahnnetz</span></div>
      <div class="pbar" role="img" aria-label="${I.pct} gefahren"><i style="width:${(I.part * 100).toFixed(1)}%"></i></div>
      <div class="mu">${I.sum}</div>
      ${isMe ? html`<div class="nz-share"><button class="btn s sm" data-share>Als Bild teilen</button>${I.priv ? html`<span class="mu">${I.priv}</span>` : ""}</div>` : ""}</div>
    ${I.next ? html`<button class="card tap nz-next" data-k="${I.next.k}"><span class="grow"><span class="mu">Nächstes Ziel</span><b>${I.next.name}</b><span class="mu">${I.next.t}</span></span><span class="chev">›</span></button>` : ""}
    ${I.open ? html`<p class="mu" style="margin-bottom:0">${I.open}</p>` : ""}`;
  const list = (I) => html`<div class="card"><h3 aria-level="2">Kantone</h3><p class="mu" style="margin:0 0 4px">Antippen zeigt den Kanton auf der Karte.</p>${I.cantons.map(row)}</div>
    <details class="card nz-info"><summary>So wird gezählt</summary>${I.info.map((t) => html`<p class="mu">${t}</p>`)}</details>`;
  const MORE = 8;
  const canton = () => html`<div class="card nz-c"><div class="row"><h3 class="grow" aria-level="2">${K.name}</h3><b>${K.pct}</b></div>
      <div class="pbar" aria-hidden="true"><i style="width:${(K.part * 100).toFixed(1)}%"></i></div><div class="mu">${K.t}</div>
      ${K.L.length ? html`<h4>${K.head}</h4><div class="nz-gs">${(all ? K.L : K.L.slice(0, MORE)).map((g, i) => html`<button class="nz-g ${gap === i ? "on" : ""}" data-g="${i}" aria-pressed="${String(gap === i)}"><i style="background:${TODO}"></i><span class="grow"><b>${g.t}</b><span class="mu">${g.sub}</span></span></button>`)}</div>
      ${!all && K.L.length > MORE ? html`<button class="btn s sm" data-gall>Alle ${K.L.length} zeigen</button>` : ""}` : ""}</div>`;
  const shell = () => html`<div class="nz"><div class="nz-map"><div id="nmap" class="map"></div><div class="mu nz-leg"><i style="background:${DONE}"></i> gefahren <i data-offen style="background:${OPEN}"></i> noch offen <button class="lnk" data-ch hidden>Ganze Schweiz</button></div></div>
    <div class="stack nz-side" id="nzside"><div class="card"><div class="mu">Bahnnetz wird geladen …</div></div></div></div>`;

  function side(main) { const I = netInfo(st, isMe); main.querySelector("#nzside").innerHTML = String(html`${sel && K ? canton() : numbers(I)}${list(I)}`); main.querySelector("[data-ch]").hidden = !sel; main.querySelector("[data-offen]").style.background = sel ? TODO : OPEN; }
  const style = (i) => { const d = st.done.has(i), off = sel && st.net.segs[i].k !== sel, pick = K?.L[gap]?.i;
    if (!sel || off) return { color: d ? DONE : OPEN, weight: d && !off ? 4 : 2, opacity: off ? .2 : d ? .95 : .6 };
    return d ? { color: DONE, weight: 3, opacity: .7 } : { color: TODO, weight: pick?.includes(i) ? 8 : pick ? 3 : 5, opacity: pick && !pick.includes(i) ? .6 : 1 }; }; // im Kanton zählt, was noch fehlt
  function paint() {
    if (!map || !st) return;
    if (!lines.length) {
      const renderer = L.canvas({ padding: .3, tolerance: 8 });
      lines = st.net.segs.map((s, i) => L.polyline(s.line, { ...style(i), renderer }).addTo(map).bindPopup(() => { const q = segInfo(st, i); return `<b>${esc(q.title)}</b><br>${q.t}`; }));
    } else lines.forEach((l, i) => l.setStyle(style(i)));
    lines.forEach((l, i) => (sel ? st.net.segs[i].k === sel && !st.done.has(i) : st.done.has(i)) && l.bringToFront());
  }
  function zoom() {
    if (!map || !st) return;
    const pick = K?.L[gap]?.i, P = st.net.segs.filter((s, i) => (pick ? pick.includes(i) : !sel || s.k === sel)).flatMap((s) => s.line);
    map.fitBounds(L.latLngBounds(P), { padding: [pick ? 36 : 14, pick ? 36 : 14], maxZoom: 14 });
  }
  async function update(main, first) {
    const n = ++run;
    try { const r = await standOf(uid); if (stop || n !== run) return; st = r; } catch {
      if (!stop && !st) main.querySelector("#nzside").innerHTML = String(html`<div class="card">${emptyBox("Das Bahnnetz konnte nicht geladen werden.")}<button class="btn s" data-again>Nochmals versuchen</button></div>`);
      return;
    }
    if (sel) { const c = await cantonInfo(st, sel).catch(() => null); if (stop || n !== run) return; if (JSON.stringify(c?.L) !== JSON.stringify(K?.L)) gap = -1; K = c; }
    side(main); paint(); if (first) zoom();
  }

  return {
    back: isMe ? "#/ich" : "#/profil/" + uid, title: netTitle(uid), html: shell, keepScroll: true,
    refresh(main) { update(main); },
    mount(main) {
      const ready = () => { if (stop) return; map = makeMap(main.querySelector("#nmap")); map.options.zoomSnap = .25; map.attributionControl.addAttribution("Schienennetz: BAV"); map.setView([46.82, 8.23], 7); paint(); zoom(); };
      window.L ? ready() : leaflet().then(ready, () => { if (!stop) main.querySelector("#nmap").innerHTML = '<div class="empty">Karte konnte nicht geladen werden.</div>'; });
      update(main, true);
      // Eigene Zugfahrten ohne Strecke: nachrechnen, die Seite zählt danach mit
      if (isMe) ensureRoutes(mine().filter((t) => modeOf(t.category) === "rail" && needsRoute(t)), () => { if (!stop) update(main); });
      main.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.share !== undefined) {
          b.disabled = true;
          return void standOf(uid, true).then((p) => (p.km > 0 ? shareNet(p, S.name || netName(uid), uid) : toast("Im Bild zählen nur öffentliche Fahrten. Du hast noch keine."))).catch(() => toast("Das Bild konnte nicht erstellt werden.")).finally(() => { b.disabled = false; });
        }
        if (b.dataset.again !== undefined) return update(main, true);
        if (b.dataset.gall !== undefined) { all = true; side(main); return main.querySelectorAll(".nz-g")[MORE]?.focus({ preventScroll: true }); }
        if (b.dataset.g) { gap = gap === +b.dataset.g ? -1 : +b.dataset.g; side(main); paint(); zoom(); main.querySelector(`.nz-g[data-g="${b.dataset.g}"]`)?.focus({ preventScroll: true }); return main.querySelector(".nz-map").scrollIntoView({ behavior: "smooth", block: "nearest" }); }
        if (!st) return;
        if (b.dataset.ch !== undefined) sel = ""; else if (b.dataset.k) sel = sel === b.dataset.k && b.matches(".nz-k") ? "" : b.dataset.k; else return;
        gap = -1; all = false; K = null; const k = b.dataset.k, inList = b.matches(".nz-k"), want = sel;
        if (sel) { const c = await cantonInfo(st, sel).catch(() => null); if (stop || sel !== want) return; K = c; }
        side(main); paint(); zoom();
        if (inList) main.querySelector(`.nz-k[data-k="${k}"]`)?.focus({ preventScroll: true });
        main.querySelector(".nz-map").scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      return () => { stop = true; map?.remove(); map = null; lines = []; };
    },
  };
}
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
