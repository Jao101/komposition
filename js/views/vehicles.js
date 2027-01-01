import { html, raw } from "../lib/util.js";
import { artOf, colorOf } from "../lib/album.js";
import { emptyBox, sheet, toast, confirmSheet } from "../ui.js";
import { shrink } from "../profiles.js";
import { loadFotos, sendFoto, dropFoto, okFoto, CONSENT } from "../fahrzeugfotos.js";
import { tripCard, bindCards } from "./cards.js";
import { ownFleet, albumInfo, seriesInfo, vehicleInfo, ALBUM_NOTE } from "../fahrzeugseite.js";

// Foto, sonst die Zeichnung (auch wenn das Foto nicht lädt)
const bild = (x) => html`<span class="al-art ${x.foto ? "foto" : ""}">${raw(artOf(x))}${x.foto ? html`<img src="${x.foto.src}" alt="" loading="lazy" decoding="async" width="640" height="360" onerror="this.parentNode.classList.remove('foto');this.remove()">` : ""}</span>`;
const quelle = (f) => (f && !f.lic ? html`<p class="mu al-q">${f.by}</p>` : f ? html`<p class="mu al-q"><a href="${f.url}" target="_blank" rel="noopener">${f.by}</a>, ${f.licUrl ? html`<a href="${f.licUrl}" target="_blank" rel="noopener">${f.lic}</a>` : f.lic}, zugeschnitten</p>` : "");
let lastOpen = false; // «weitere» bei der letzten Chance ausgeklappt
let tab = "meine", q = "", show = "alle";
const kpiRow = (L) => html`<div class="kpis" style="margin-top:12px">${L.map(([v, , l]) => html`<div class="kpi"><b>${v}</b><span>${l}</span></div>`)}</div>`;
const bar = (f) => `width:${(f * 100).toFixed(1)}%`;

export function fleetView() {
  // Sammelalbum: eine Karte pro Baureihe, noch fehlende sind grau
  const card = (x) => html`<a class="al-c ${x.on ? "on" : ""} ${x.full ? "full" : ""}" href="#/album/${x.key}" style="--c:${colorOf(x.op)}">${bild(x)}<b class="ell">${x.name}</b><span class="mu ell">${x.sub}</span>
      ${x.bar ? html`<span class="pbar" aria-hidden="true"><i style="${bar(x.f)}"></i></span>` : ""}
      <span class="al-n">${x.t}</span></a>`;
  const lastRow = (l) => html`<a class="li tap" href="#/album/${l.key}"><span class="grow"><b class="ell">${l.t}</b><span class="mu">${l.when}<br>${l.where}</span></span><span class="al-s ${l.on ? "on" : ""}">${l.on ? "✓ gesammelt" : "fehlt noch"}</span></a>`;
  const last = (L) => html`<section class="card al-last"><h3>Letzte Chance</h3><p class="mu">Diese Züge werden bald ersetzt.</p><div class="list">${L.top.map(lastRow)}</div>
      ${L.more.length || L.far.length ? html`<details ${lastOpen ? "open" : ""}><summary>${L.more.length + L.far.length} weitere</summary><div class="list">${L.more.map(lastRow)}</div>${L.far.length ? html`<h4>${L.after}</h4><div class="list">${L.far.map(lastRow)}</div>` : ""}</details>` : ""}</section>`;
  const album = () => {
    const A = albumInfo(show);
    return html`<div class="card al-top"><div class="nz-pct"><b>${A.n}</b><span class="mu">${A.unit}</span></div>
        <div class="mu">${A.n ? A.sum : "Checke ein, dann landet dein erster Zug hier."}</div>
        ${A.neu.length ? html`<div class="al-neu">${A.neu.map((x) => html`<a class="on" href="#/album/${x.key}" style="--c:${colorOf(x.op)}">${bild(x)}<b class="ell">${x.name}</b></a>`)}</div>` : ""}</div>
      ${A.check ? html`<a class="card row tap" href="#/album/${A.check.key}" style="margin-top:12px"><b class="grow">${A.check.t}</b><span class="chev">›</span></a>` : ""}
      ${A.last ? last(A.last) : ""}
      <div class="chips" style="margin:12px 0">${A.tabs.map(([k, l]) => html`<button class="chip ${show === k ? "on" : ""}" data-show="${k}" aria-pressed="${String(show === k)}">${l}</button>`)}</div>
      ${A.find ? html`<input type="search" id="al-q" placeholder="Bahn oder Fahrzeug suchen" aria-label="Im Sammelalbum suchen" autocomplete="off" style="margin-bottom:12px"><p class="mu" data-al-none hidden>Nichts gefunden.</p>` : ""}
      ${A.ops.length ? A.ops.map((o) => html`<section data-al-op><h3 class="fleet-op">${o.t}</h3><div class="al-g">${o.cards.map(card)}</div></section>`) : html`<div class="card">${emptyBox(A.none)}</div>`}
      <p class="mu" style="font-size:13px;margin:4px 4px 16px">${ALBUM_NOTE[0]}<a href="https://www.vzo.ch/fahrzeugparkt" target="_blank" rel="noopener">${ALBUM_NOTE[1]}</a>${ALBUM_NOTE[2]}</p>`;
  };
  const page = () => {
    const M = ownFleet(q);
    return html`<div class="seg" style="margin-bottom:12px">${[["meine", `Meine (${M.all})`], ["album", "Sammelalbum"]].map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`)}</div>
    ${tab === "meine" ? html`<div class="search" style="margin-bottom:12px"><input id="vq" type="search" enterkeyhint="search" autocorrect="off" spellcheck="false" placeholder="Fahrzeug oder Typ suchen" value="${q}"></div>
      ${M.list.length ? html`<div class="card list">${M.list.map((x) => html`<a class="li tap fl-li" href="#/fahrzeug/${encodeURIComponent(x.nr)}"><span class="ln">${x.nr}</span><div class="grow"><b>${x.t}</b><div class="mu">${x.sub}</div></div><b class="right">${x.n}</b></a>`)}</div>` : html`<div class="card">${(M.all ? emptyBox("Nichts gefunden.") : emptyBox(html`Noch keine Fahrzeuge erfasst. Beim Check-in werden sie automatisch gefunden.<br><a class="btn sm" style="margin-top:12px" href="#/checkin">Jetzt einchecken</a>`))}</div>`}` :
      album()}`;
  };
  return {
    title: "Fahrzeuge", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("#vq")?.matches(":focus")) main.innerHTML = String(page()); },
    mount(main) {
      loadFotos();
      main.addEventListener("toggle", (e) => { if (e.target.closest?.(".al-last")) lastOpen = e.target.open; }, true);
      main.addEventListener("input", (e) => { if (e.target.id !== "al-q") return; const w = e.target.value.trim().toLowerCase(); let any = false;
        main.querySelectorAll("[data-al-op]").forEach((sec) => { const head = sec.firstElementChild.textContent.toLowerCase().includes(w); let n = 0; sec.querySelectorAll(".al-c").forEach((c) => { c.hidden = !(head || c.textContent.toLowerCase().includes(w)); n += !c.hidden; }); sec.hidden = !n; any ||= !!n; });
        main.querySelector("[data-al-none]").hidden = any; });
      main.addEventListener("click", (e) => { const f = e.target.closest("[data-show]"); if (f) { show = f.dataset.show; main.innerHTML = String(page()); main.querySelector(`[data-show="${show}"]`)?.focus({ preventScroll: true }); return; } const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; main.innerHTML = String(page()); } });
      main.addEventListener("input", (e) => { if (e.target.id === "vq") { q = e.target.value; const pos = q.length; main.innerHTML = String(page()); const i = main.querySelector("#vq"); i.focus(); i.setSelectionRange(pos, pos); } });
    },
  };
}

// «Hilf mit»: Foto hochladen, warten, prüfen (js/fahrzeugfotos.js)
const mit = (m) => html`<div class="card al-mit"><h3>${m.h}</h3><p class="mu">${m.t}</p>
  ${m.checks.map((c) => html`<span class="al-art foto"><img src="${c.src}" alt="${c.t}"></span><p class="mu">${c.t}</p><div class="row"><button class="btn" data-fok="${c.id}">Freigeben</button><button class="btn s" data-fno="${c.id}">Ablehnen</button></div>`)}
  ${m.src ? html`<span class="al-art foto"><img src="${m.src}" alt="Dein Foto"></span>` : ""}
  ${m.add ? html`<button class="btn" data-foto>Foto hochladen</button>` : ""}
  ${m.own ? html`<button class="btn s" data-fweg="${m.own}">Foto entfernen</button>` : ""}</div>`;
/** Eine Baureihe im Album: alle Nummern, gefahrene farbig. */
export function albumView(key) {
  const page = () => {
    const x = seriesInfo(key), l = x?.last;
    if (!x) return html`<div class="card">${emptyBox("Diese Baureihe gibt es im Album nicht.")}</div>`;
    return html`<div class="stack">
      <div class="card al-d ${x.on ? "on" : ""}" style="--c:${colorOf(x.op)}">${bild(x)}${quelle(x.foto)}<h2>${x.name}</h2><div class="mu">${x.sub}</div>
        ${x.bar ? html`<div class="pbar" role="img" aria-label="${x.have}"><i style="${bar(x.f)}"></i></div>` : ""}
        <b>${x.have}</b>${x.left ? html` <span class="mu">${x.left}</span>` : ""}
        ${x.notes.map((t) => html`<p class="mu">${t}</p>`)}
        ${x.first ? html`${kpiRow(x.kpis)}
          <a class="li tap al-f" href="#/fahrt/${x.first.id}"><span class="grow"><span class="mu">${x.first.k}</span><b class="ell">${x.first.t}</b></span><span class="chev">›</span></a>` : ""}</div>
      ${x.mit ? mit(x.mit) : ""}
      ${l ? html`<div class="card al-lc"><h3>${l.h}</h3><b>${l.when}</b>${l.rows.map((t) => html`<p>${t}</p>`)}<p class="mu">Quelle: <a href="${l.src[1]}" target="_blank" rel="noopener">${l.src[0]}</a> · Stand Dez. 2026, Pläne können sich ändern</p></div>` : ""}
      <div class="card"><h3>${x.head}</h3>${x.nrs.length ? html`<div class="tiles al-t" style="--c:${colorOf(x.op)}">${x.nrs.map((n) => html`<a href="#/fahrzeug/${encodeURIComponent(n.n)}" class="${n.on ? "on" : ""}" aria-label="${n.n}${n.on ? ", gefahren" : ", fehlt noch"}">${n.t}</a>`)}</div>` : html`<p class="mu" style="margin:0">${x.none}</p>`}</div></div>`;
  };
  const run = async (b, f, done) => { b.disabled = true; let e; try { e = await f(); } catch (x) { e = x.message; } if (b.isConnected) b.disabled = false; toast(e || done); return !e; };
  return {
    back: "#/fahrzeuge", title: "Sammelalbum", html: page, keepScroll: true, refresh(main) { main.innerHTML = String(page()); },
    mount(main) {
      loadFotos(); let pick; // nicht in der Seite, sonst ginge die Auswahl beim Neuzeichnen verloren
      const show = async (file) => {
        let img; try { img = await shrink(file, 960); } catch { return toast("Dieses Bild geht nicht. Nimm ein anderes."); }
        const url = URL.createObjectURL(img), s = sheet(html`<h3>Foto hochladen</h3><span class="al-art foto"><img src="${url}" alt="Dein Foto"></span><p class="mu">${CONSENT}</p><button class="btn" data-up>Hochladen</button>`, { onClose: () => URL.revokeObjectURL(url) });
        s.el.querySelector("[data-up]").onclick = async (ev) => { if (await run(ev.currentTarget, () => sendFoto(key, img), "Danke für dein Foto!")) s.close(); };
      };
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-foto]")) { pick = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", onchange: () => pick.files[0] && show(pick.files[0]) }); return pick.click(); }
        const b = e.target.closest("[data-fok],[data-fno],[data-fweg]"); if (!b) return;
        if (b.dataset.fok) return run(b, () => okFoto(b.dataset.fok), "Freigegeben");
        const no = !!b.dataset.fno; if (await confirmSheet(no ? "Foto ablehnen?" : "Foto entfernen?", "Es wird gelöscht.", no ? "Ablehnen" : "Entfernen")) run(b, () => dropFoto(b.dataset.fno || b.dataset.fweg), no ? "Abgelehnt" : "Entfernt");
      });
    },
  };
}

export function vehicleView(n) {
  const page = () => {
    const v = vehicleInfo(n), R = v.riders;
    return html`<div class="stack">
      <div class="card">${v.foto ? html`<div class="al-d on">${bild(v)}${quelle(v.foto)}</div>` : ""}<div class="row"><span class="ln" style="font-size:20px;padding:8px 12px">${n}</span><div class="grow"><b style="font-size:20px">${v.typ}</b><div class="mu">${v.sub}</div>${v.ruhe ? html`<div class="mu">${v.ruhe}</div>` : ""}</div></div>
        ${v.when.length ? html`<div class="v-when">${v.when.map(([k, d, who]) => html`<div><span class="mu">${k}</span><b>${d}</b><span class="mu ell">${who}</span></div>`)}</div>` : ""}
        ${kpiRow(v.kpis)}</div>
      ${R.length >= 3 ? html`<div class="card"><h3 aria-level="2">Wer ist damit gefahren</h3>${R.map((r) => html`<div style="margin:8px 0"><div class="row"><a class="grow ell" href="${r.to}">${r.name}</a><b>${r.n}</b></div><div class="meter"><i style="width:${Math.round(r.f * 100)}%"></i></div></div>`)}</div>`
        : R.length ? html`<div class="card list"><h3 class="v-h" aria-level="2">Wer ist damit gefahren</h3>${R.map((r) => html`<a class="li tap" href="${r.to}"><span class="grow ell">${r.name}</span><span class="mu">${r.n}</span><span class="chev">›</span></a>`)}</div>` : ""}
      ${v.trips.length ? html`<div class="sec">Fahrten</div>${v.trips.map((t) => tripCard(t))}` : ""}</div>`;
  };
  return { back: "#/fahrzeuge", title: n, html: page, keepScroll: true, refresh(main) { main.innerHTML = String(page()); }, mount: bindCards };
}
