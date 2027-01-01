// «Schweiz freifahren» (#/netz, #/netz/<Person>): was ist gefahren, was fehlt noch? Inhalt und Ebenen aus js/netzseite.js (gleich wie in der App)
import { S, mine } from "../store.js";
import { html } from "../lib/util.js";
import { modeOf } from "../lib/modes.js";
import { standOf } from "../netz.js";
import { DONE, EARLY, TODO, netName, netTitle, newNav, navBack, navTop, netGo, netScreen, netMark, netStyle, segInfo } from "../netzseite.js";
import { makeMap, leaflet, ensureRoutes, needsRoute } from "../maps.js";
import { emptyBox, toast, icon, pushLayer } from "../ui.js";
import { planRoute } from "../reiseseite.js";
import { shareNet } from "./tripshare.js";

export function netzView(who) {
  const uid = who || S.me.id, isMe = uid === S.me.id, nav = newNav();
  let map = null, lines = [], dots = [], look = "", st = null, scr = null, stop = false, run = 0, fitted = null, scrolls = [], part = false, tap = null, update = () => {};

  const gapRow = (g) => html`<button class="nz-g" data-g="${g.id}"><i style="background:${TODO}"></i><span class="grow"><b>${g.t}</b><span class="mu">${g.sub}</span></span><span class="chev">›</span></button>`;
  const gapList = (L, k) => html`${L.rows.map(gapRow)}${L.more ? html`<button class="lnk nz-all" data-all="${k}">${L.more}</button>` : ""}`;
  const bar = (p) => html`<span class="pbar" aria-hidden="true"><i style="width:${(p * 100).toFixed(1)}%"></i></span>`;
  const box = (t, k, L) => (L ? html`<div class="card nz-l"><div class="nz-h"><h2>${t}</h2><span class="mu">${L.t}</span></div>${gapList(L, k)}</div>` : "");
  const overview = (x) => html`<div class="nz-pct"><b>${x.pct}</b><span class="mu">${x.sum}</span></div>
    ${x.open ? html`<p class="mu" style="margin:0 2px">${x.open}</p>` : ""}
    <button class="card tap nz-kl" data-kantone><b>Kantone</b><span class="mu">${x.kant}</span><span class="chev">›</span></button>
    ${box("Kleine Lücken", "klein", x.small)}${box("Weitere Strecken", "weitere", x.rest)}
    <details class="card nz-info"><summary>So wird gezählt</summary>${x.info.map((t) => html`<p class="mu">${t}</p>`)}</details>`;
  const cantons = (x) => html`<div class="card">${x.cantons.map((c) => html`<button class="nz-k" data-k="${c.k}"><span class="row"><b class="grow ell">${c.name}</b><span class="mu">${c.left}</span><b>${c.pct}</b></span>${bar(c.part)}</button>`)}</div>`;
  const canton = (x) => html`<div class="card nz-c"><div class="row"><h2 class="grow">${x.c.pct}</h2></div>${bar(x.c.part)}<div class="mu">${x.c.t}</div>${x.head ? html`<div class="nz-h"><h2>${x.head}</h2></div>` : ""}${gapList(x.list, "kanton")}</div>`;
  const pick = (id, l, on, L) => html`<div><label class="f" for="${id}">${l}</label><select id="${id}">${L.map((n, i) => html`<option value="${i}" ${i === on ? "selected" : ""}>${n}</option>`)}</select></div>`;
  const stretch = (x) => html`<div class="card nz-s" data-state="${x.state}"><h2>${x.t}</h2><div class="mu">${x.sub}</div>${x.note ? html`<p class="mu">${x.note}</p>` : ""}
    ${x.go ? html`<button class="btn" data-reise>Verbindung suchen</button>` : ""}${x.mark ? html`<button class="btn s" data-mark="1">Schon früher gefahren</button>` : ""}${x.unmark ? html`<button class="btn s" data-mark="0">Markierung entfernen</button>` : ""}
    ${x.stops.length ? html`<details ${part ? "open" : ""}><summary>Nur ein Teil davon</summary><div class="nz-vb">${pick("nzvon", "Von", x.von, x.stops)}${pick("nzbis", "Bis", x.bis, x.stops)}</div></details>` : ""}</div>`;
  const shell = () => html`<div class="nz"><div class="nz-map"><div id="nmap" class="map"></div><div class="mu nz-leg"><span><i style="background:${DONE}"></i>gefahren</span>${isMe ? html`<span><i style="background:${EARLY}"></i>früher gefahren</span>` : ""}<span><i style="background:${TODO}"></i>offen</span></div></div>
    <div class="stack nz-side" id="nzside"><div class="card"><div class="mu">Bahnnetz wird geladen …</div></div></div></div>`;

  function paint() {
    if (!map || !scr) return;
    const m = { hi: scr.map.hi && new Set(scr.map.hi), sel: scr.map.sel }, as = (q) => ({ color: q.c, weight: q.w, opacity: q.o }), Q = st.net.segs.map((_, i) => netStyle(st, i, m)), now = JSON.stringify(Q);
    if (now !== look) {
      look = now;
      if (!lines.length) {
        const renderer = L.canvas({ padding: .3, tolerance: 8 });
        lines = st.net.segs.map((s, i) => L.polyline(s.line, { ...as(Q[i]), renderer }).addTo(map).on("click", (e) => tap?.(i, e.latlng)));
      } else lines.forEach((l, i) => l.setStyle(as(Q[i])));
      for (const z of [1, 2, 3]) lines.forEach((l, i) => Q[i].z === z && l.bringToFront());
    }
    dots.forEach((d) => d.remove()); dots = [];
    for (const c of scr.map.dots) dots.push(L.circleMarker(c, { radius: 6, color: "#2b3c60", weight: 3, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(map));
    if (fitted !== scr.map.key) {
      const first = fitted === null; fitted = scr.map.key; map.closePopup();
      const P = (scr.map.fit ? scr.map.fit.map((i) => st.net.segs[i]) : st.net.segs).flatMap((s) => s.line), pad = scr.map.hi ? 36 : 14;
      map.fitBounds(L.latLngBounds(P), { padding: [pad, pad], maxZoom: 14, animate: !first });
    }
  }

  return {
    back: isMe ? "#/ich" : "#/profil/" + uid, title: netTitle(uid), html: shell, keepScroll: true,
    action: isMe ? html`<button class="ib" data-share aria-label="Als Bild teilen">${icon.share}</button>` : "",
    refresh() { update(); },
    mount(main) {
      const head = document.querySelector("header.top"), h1 = head.querySelector("h1"), share = head.querySelector("[data-share]"), side = main.querySelector("#nzside");
      async function draw() {
        const n = ++run, x = await netScreen(nav, st, isMe, uid); if (stop || n !== run) return; scr = x;
        main.querySelector(".nz-map").classList.toggle("off", x.p === "kantone"); h1.textContent = x.title; if (share) share.hidden = !x.share;
        const neu = String(x.p === "kantone" ? cantons(x) : x.p === "kanton" ? canton(x) : x.p === "strecke" ? stretch(x) : overview(x));
        if (side.dataset.h !== neu) { const open = !!side.querySelector(".nz-info[open]"); side.innerHTML = neu; side.dataset.h = neu; if (open) side.querySelector(".nz-info")?.setAttribute("open", ""); }
        if (main.querySelector("#nmap").offsetHeight) { map?.invalidateSize(); paint(); }
        return true;
      }
      const back = () => { navBack(nav); part = false; draw().then((ok) => ok && window.scrollTo({ top: scrolls.pop() || 0, behavior: "instant" })); };
      async function step(o) {
        const deep = nav.stack.length, y = scrollY; if (!st || !(await netGo(nav, st, o)) || stop) return false;
        if (nav.stack.length > deep) { pushLayer(back); scrolls.push(y); }
        if (!o.all && o.von === undefined) part = false;
        if (await draw() && !o.all && o.von === undefined) { window.scrollTo({ top: 0, behavior: "instant" }); if (o.i === undefined) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); } }
        return true;
      }
      tap = (i, at) => step({ i }).then((ok) => { if (ok || stop || !map) return; const q = segInfo(st, i); L.popup().setLatLng(at).setContent(`<b>${esc(q.title)}</b><br>${q.t}`).openOn(map); });
      update = async () => {
        try { const r = await standOf(uid); if (stop || (r === st && scr)) return; st = r; } catch {
          if (!stop && !st) side.innerHTML = String(html`<div class="card">${emptyBox("Das Bahnnetz konnte nicht geladen werden.")}<button class="btn s" data-again>Nochmals versuchen</button></div>`);
          return;
        }
        await draw();
      };
      const ready = () => { if (stop) return; map = makeMap(main.querySelector("#nmap")); map.options.zoomSnap = .25; map.attributionControl.addAttribution("Schienennetz: BAV"); map.setView([46.82, 8.23], 7); paint(); };
      window.L ? ready() : leaflet().then(ready, () => { if (!stop) main.querySelector("#nmap").innerHTML = '<div class="empty">Karte konnte nicht geladen werden.</div>'; });
      if (share) share.hidden = true; update();
      // Eigene Zugfahrten ohne Strecke: nachrechnen, die Seite zählt danach mit
      if (isMe) ensureRoutes(mine().filter((t) => modeOf(t.category) === "rail" && needsRoute(t)), () => { if (!stop) update(); });
      share?.addEventListener("click", () => {
        share.disabled = true;
        standOf(uid, true).then((p) => (p.km > 0 ? shareNet(p, S.name || netName(uid), uid) : toast("Im Bild zählen nur öffentliche Fahrten. Du hast noch keine."))).catch(() => toast("Das Bild konnte nicht erstellt werden.")).finally(() => { share.disabled = false; });
      });
      main.addEventListener("change", (e) => { if (e.target.matches("#nzvon,#nzbis")) { part = true; const id = e.target.id; step({ von: +main.querySelector("#nzvon").value, bis: +main.querySelector("#nzbis").value }).then(() => main.querySelector("#" + id)?.focus({ preventScroll: true })); } });
      main.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
        if (d.again !== undefined) return update();
        if (d.kantone !== undefined) return step({ kantone: true });
        if (d.k) return step({ k: d.k });
        if (d.g !== undefined) return step({ id: +d.g });
        if (d.all) { const at = b.parentElement.querySelectorAll(".nz-g").length, id = b.parentElement.querySelector(".nz-g").dataset.g; await step({ all: d.all }); const R = [...main.querySelectorAll(".nz-g")]; return R[R.findIndex((x) => x.dataset.g === id) + at]?.focus({ preventScroll: true }); }
        if (d.mark) { b.disabled = true; try { await netMark(nav, st, d.mark === "1"); await update(); } catch { toast("Nicht gespeichert, kein Netz?"); b.disabled = false; } return; }
        if (d.reise !== undefined && scr.go) { planRoute(scr.go.from, scr.go.to); location.hash = "#/reise"; }
      });
      return () => { stop = true; map?.remove(); map = null; lines = []; };
    },
  };
}
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
