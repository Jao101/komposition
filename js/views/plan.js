// Reisen (#/reise): gespeicherte Reisen mit Live-Stand (eine einzelne: js/views/reise.js), Verbindung suchen (Von → Nach) und als Reise speichern oder ändern.
// Später zeigt der Feed den nächsten Zug der Reise mit «Einchecken»: Der Check-in öffnet sich mit Zug und Ausstieg schon gewählt.
import { S } from "../store.js";
import { html, debounce } from "../lib/util.js";
import { hm } from "../lib/format.js";
import { lineBadge, emptyBox, toast, anAb } from "../ui.js";
import { searchStations } from "../api.js";
import { ms, stayText } from "../lib/plans.js";
import { planTabs, keepPre } from "./plancard.js";
import { aboCard, bindAbos } from "../abocard.js";
import { myPlans } from "../plans.js";
import { planGroups, plansLoad } from "../reiselive.js";
import { planIcs, q, dayText, recent, searchPlan, prices, newText, priceText, connRow, saveHit, moreHits, checkHit, nearFrom, planLink, PRICE_NOTE } from "../reiseseite.js";

/** Text teilen; ohne Teilen-Menü (PC) in die Zwischenablage */
export async function shareText(text) {
  if (navigator.share) return navigator.share({ text }).catch(() => {});
  try { await navigator.clipboard.writeText(text); toast("Reise kopiert. Du kannst sie jetzt einfügen."); } catch { toast("Teilen geht auf diesem Gerät nicht."); }
}
/** In den Kalender: iPhone über das Teilen-Menü (Downloads gehen in der Home-Bildschirm-App nicht), sonst als Datei, die der Kalender öffnet */
export function toCalendar(p) {
  const file = new File([planIcs(p)], "reise.ics", { type: "text/calendar" });
  if ("standalone" in navigator && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
  toast("Kalender-Datei gespeichert. Öffne sie, um die Reise einzutragen.");
}
/** Eine Zeile, wie es um die Reise steht: «pünktlich», «IC 8 +6», «Anschluss in Brig wird knapp» */
export const sumLine = (s) => (s.t ? html`<div class="rj-s ${s.k}">${s.t}</div>` : "");
// ---------- Seite ----------

const STAYS = [[0, "Ohne"], [15, "15 Min."], [30, "30 Min."], [60, "1 Std."]];
let stayOwn = false; // eigene Dauer für den Aufenthalt
let viaOn = false; // Feld «Über» eingeblendet
let find = ""; // aus einem Link: "suchen" (Ersatz) oder "geteilt" (Treffer ist schon da)
/** link: [Art, Reise, Abschnitt, ab] aus einer Mitteilung */
export function planView(link = null) {
  // v: Ausfall und neues Gleis von der Abfahrtstafel (nur bei offenen Treffern)
  const legRow = (l, v) => html`<div class="pl-leg">${lineBadge(l)}<div class="grow ell">${v?.x ? html`<div class="late">Fällt aus</div>` : ""}<b>${hm(ms(l.dep))}</b> ${l.from.n}${v?.pl && v.was && v.pl !== v.was ? html` <span class="late">neu Gl. ${v.pl}</span>` : l.pl ? html` <span class="mu">Gl. ${l.pl}</span>` : ""}
    <div><b>${hm(ms(l.arr))}</b> ${l.to.n}${l.plArr ? html` <span class="mu">Gl. ${l.plArr}</span>` : ""}</div><div class="mu ell" style="font-size:12px">Richtung ${l.dir}</div></div>${l.trip ? html`<span class="ok" title="eingecheckt">✓</span>` : ""}</div>`;
  const midStops = (L) => (L.length ? html`<details class="pl-mid"><summary>${L.length} ${L.length === 1 ? "Zwischenhalt" : "Zwischenhalte"}</summary>${L.map((p) => html`<div class="row"><span class="grow">${p.station.name}</span>${anAb(p.arrival, p.departure)}</div>`)}</details>` : "");
  const result = (c, k) => {
    const x = connRow(c); if (!x) return "";
    const open = q.open === k;
    return html`<div class="pl-c ${open ? "open" : ""}"><button class="li tap" data-plc="${k}" aria-expanded="${String(open)}"><div class="grow"><b>${x.dep}${plus(x.late.dep)} → ${x.arr}${plus(x.late.arr)}</b>
      <div class="mu">${x.sub}</div>${x.warn ? html`<div class="pl-warn ${x.bad ? "bad" : ""}">${x.warn}</div>` : ""}</div>
      <span class="pl-r"><span class="pl-bs">${x.legs.map((l) => lineBadge(l))}</span><span class="pl-n" data-new-km="${k}">${newText(k)}</span><span class="pl-p" data-price="${k}">${price(k)}</span></span></button>
      ${open ? html`<div class="pl-legs">${x.legs.map((l, i) => html`${l.stay ? html`<div class="pl-stay">${stayText(x.legs, i)}</div>` : ""}${legRow(l, x.live[i])}${midStops(x.mid[i])}`)}<button class="btn" data-plsave="${k}" style="width:100%;margin-top:8px" ${S.plansOk ? "" : "disabled"}>${q.swap?.edit ? "Diese Verbindung nehmen" : q.swap ? "Reise ersetzen" : "Reise speichern"}</button></div>` : ""}</div>`;
  };
  const plus = (d) => (d > 0 ? html` <span class="late">+${d}</span>` : "");
  const more = (dir, w, l) => html`<button class="btn q sm pl-more" data-plmore="${dir}" ${q.more || q.end[dir] ? "disabled" : ""}>${q.more === w ? "Sucht …" : l}</button>`;
  const price = (k) => { const t = priceText(k); return t === "Preis unbekannt" ? html`<span class="mu">${t}</span>` : t; };
  const saved = () => planGroups().map(({ t, L }) => html`<div><div class="sec pl-day">${t}</div><div class="card list">${L.map((x) => html`<div class="pl-saved"><a class="tap" href="#/reise/${x.id}"><b>${x.t}</b><div class="mu">${x.sub}</div><div class="pl-sl"><span class="pl-bs">${x.legs.map((l) => lineBadge(l))}</span>${sumLine(x.sum)}</div></a>
      ${x.go >= 0 ? html`<a class="btn sm" href="#/checkin/${encodeURIComponent(x.legs[x.go].from.n)}" data-plck="${x.id}:${x.go}">Einchecken</a>` : ""}</div>`)}</div></div>`);
  // Ersatz aus einer Mitteilung: nur das Nötige, die Treffer stehen gleich darunter
  const editCard = () => html`<div class="card pl-swap"><b>${q.swap.text}</b><div class="mu">${q.busy ? "Sucht Verbindungen …" : q.swap.day ? "Wähle einen anderen Tag oder eine andere Verbindung. Sie ersetzt deine Reise." : "Wähle eine andere Verbindung. Eingecheckte Züge bleiben."}${q.busy ? "" : q.swap.stay}</div>
    <div class="row" style="margin-top:10px;gap:8px">${q.swap.day ? html`<div class="grow"><label class="f" for="pdate">Datum</label><input id="pdate" type="date" value="${q.date}"></div>` : ""}<div class="grow"><label class="f" for="ptime">Zeit</label><input id="ptime" type="time" value="${q.time}"></div></div>
    <button class="btn" data-plsearch style="width:100%;margin-top:12px" ${q.busy ? "disabled" : ""}>${q.busy ? "Sucht …" : "Verbindungen suchen"}</button><button class="btn q sm" data-plkeep style="margin:8px 0 0 -14px">Reise behalten</button></div>`;
  const swapCard = () => html`<div class="card pl-swap"><b>${q.swap.text}</b><div class="mu">${q.busy ? "Sucht Verbindungen …" : `Die gewählte Verbindung ersetzt deine Reise ab ${q.swap.from}.${q.swap.stay}`}</div><button class="btn q sm" data-plkeep style="margin:8px 0 0 -14px">Reise behalten</button></div>`;
  const sharedCard = () => html`<div class="card pl-shared"><b>${q.shared.t}</b><div class="mu">${q.shared.sub}</div><button class="btn q sm" data-plother style="margin:8px 0 0 -14px">Andere Verbindung suchen</button></div>`;
  const stayRow = () => { const own = stayOwn || !STAYS.some(([m]) => m === q.stay); return html`<div class="f">Aufenthalt dort</div><div class="chips" role="group" aria-label="Aufenthalt am Zwischenhalt">${STAYS.map(([m, t]) => html`<button class="chip ${!own && q.stay === m ? "on" : ""}" aria-pressed="${String(!own && q.stay === m)}" data-plstay="${m}">${t}</button>`)}<button class="chip ${own ? "on" : ""}" aria-pressed="${String(own)}" data-plstay="own">Eigene Dauer</button></div>
    ${own ? html`<label class="f" for="pstay">Minuten</label><input id="pstay" type="number" inputmode="numeric" min="1" max="720" value="${q.stay || ""}">` : ""}`; };
  const page = () => html`<div class="stack">
    ${planTabs("reise")}
    ${S.plansOk ? "" : html`<div class="banner warn pl-nodb">Reisen speichern ist noch nicht eingerichtet. Suchen geht schon.</div>`}
    ${q.swap?.edit ? editCard() : q.swap ? swapCard() : q.shared ? sharedCard() : html`${saved()}
    <div class="card pl-form">
      <div class="row" style="align-items:flex-end"><div class="grow"><label class="f" for="pfrom">Von</label><input id="pfrom" list="plst" value="${q.from}" autocomplete="off" placeholder="Bahnhof" enterkeyhint="next"></div>
        <button class="btn q sm" data-plswap aria-label="Von und Nach tauschen" title="Tauschen">⇅</button></div>
      <label class="f" for="pto">Nach</label><input id="pto" list="plst" value="${q.to}" autocomplete="off" placeholder="Bahnhof" enterkeyhint="search">
      ${viaOn || q.via ? html`<label class="f" for="pvia">Über</label><input id="pvia" list="plst" value="${q.via}" autocomplete="off" placeholder="Bahnhof (freiwillig)" enterkeyhint="search">` : ""}
      <datalist id="plst"></datalist>
      ${html`<div class="chips" style="margin-top:8px">${q.from ? "" : html`<button class="chip" data-plgps ${q.gps ? "disabled" : ""}>${q.gps ? "Sucht Standort …" : "Start in der Nähe"}</button>`}${viaOn || q.via ? "" : html`<button class="chip" data-plvia>Zwischenhalt</button>`}${recent().map((n) => html`<button class="chip" data-plst="${n}">${n}</button>`)}</div>`}
      ${viaOn || q.via ? stayRow() : ""}
      <div class="row" style="margin-top:10px;gap:8px;align-items:flex-end"><div class="grow"><label class="f" for="pdate">Datum</label><input id="pdate" type="date" value="${q.date}"></div>
        <div class="grow"><label class="f" for="ptime">Zeit</label><input id="ptime" type="time" value="${q.time}"></div>
        <div class="seg" role="group" aria-label="Zeit ist"><button class="${q.arr ? "" : "on"}" data-plarr="0">Ab</button><button class="${q.arr ? "on" : ""}" data-plarr="1">An</button></div></div>
      <button class="btn" data-plsearch style="width:100%;margin-top:12px" ${q.busy ? "disabled" : ""}>${q.busy ? "Sucht …" : "Verbindungen suchen"}</button>
      <p class="mu" style="font-size:12px;margin:8px 0 0">Speichere deine Reise. Mit Mitteilungen erfährst du Ausfall, Verspätung und neues Gleis schon vor der Abfahrt. Danach checkst du im Feed mit einem Tipp ein.</p></div>
    ${aboCard()}`}
    ${q.err ? html`<div class="card">${emptyBox(q.err)}</div>` : ""}
    ${q.res ? html`<div class="sec">Verbindungen</div>${more(-1, "vor", "Frühere")}<div class="card list pl-res">${q.res.map(result)}</div>${more(1, "nach", "Spätere")}<p class="mu pl-note">${PRICE_NOTE}</p>` : ""}</div>`;

  return {
    back: q.swap?.edit ? `#/reise/${q.swap.id}` : "#/checkin", title: "Reisen", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("input:focus")) main.innerHTML = String(page()); },
    mount(main) {
      const draw = () => { main.innerHTML = String(page()); };
      const val = (id) => main.querySelector("#" + id)?.value.trim() || "";
      const take = () => { if (q.swap?.edit) { q.date = val("pdate") || q.date; q.time = val("ptime") || q.time; return; } if (!main.querySelector("#pfrom")) return; q.from = val("pfrom"); q.to = val("pto"); q.via = val("pvia"); if (main.querySelector("#pstay")) q.stay = +val("pstay") || 0; q.date = val("pdate"); q.time = val("ptime"); };
      const fill = debounce(async (s) => {
        if (s.length < 2) return;
        let L = []; try { L = await searchStations(s); } catch { return; }
        const d = main.querySelector("#plst"); if (d) d.innerHTML = L.slice(0, 8).map((x) => `<option value="${String(x.name).replace(/"/g, "&quot;")}">`).join("");
      }, 250);
      const onPrice = (k) => { const el = main.querySelector(`[data-price="${k}"]`); if (el) el.innerHTML = String(html`${price(k)}`); const n = main.querySelector(`[data-new-km="${k}"]`); if (n) n.textContent = newText(k); };
      bindAbos(main, () => { take(); prices(onPrice); draw(); });
      const near = async (auto) => {
        if (q.gps) return; if (!auto) { take(); q.gps = true; draw(); }
        const r = await nearFrom(auto); q.gps = false; const f = main.querySelector("#pfrom"); if (!f || !location.hash.startsWith("#/reise")) return;
        const set = r.name && !f.value.trim(); if (set) q.from = r.name;
        if (auto) { if (set) { f.value = r.name; main.querySelector("[data-plgps]")?.remove(); } return; } // nichts neu zeichnen: wer schon tippt, verliert den Fokus nicht
        take(); if (set) q.from = r.name; draw(); if (r.msg) toast(r.msg);
      };
      if (Array.isArray(link)) {
        planLink(...link).then((r) => { if (!location.hash.startsWith("#/reise/")) return; if (r.msg) toast(r.msg); if (r.pre) keepPre(r.pre); find = r.swap ? "suchen" : r.shared ? "geteilt" : ""; location.replace(r.pre ? "#/checkin/" + encodeURIComponent(r.pre.st) : "#/reise"); });
        return;
      }
      if (link === "suchen") { if (!q.swap?.edit) return location.replace("#/reise"); find = "suchen"; }
      else if (q.swap?.edit) { q.swap = null; q.res = null; draw(); } // Ändern verlassen
      const live = () => { if (!document.hidden && !q.swap) plansLoad(() => { if (main.isConnected) this.refresh(main); }); };
      live(); const timer = setInterval(live, 3e4); document.addEventListener("visibilitychange", live);
      if (q.auto) { q.auto = false; find = "suchen"; }
      if (!q.from && !find) near(true);
      const search = async () => { take(); const err = await searchPlan(draw, onPrice); if (err) toast(err); };
      if (find === "suchen") search(); else if (find) { prices(onPrice); checkHit(0, draw); }
      find = "";
      main.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const d = b.dataset;
        if (d.plsearch !== undefined) search();
        else if (d.plgps !== undefined) near(false);
        else if (d.plmore) { const msg = await moreHits(+d.plmore, draw, onPrice); if (msg) toast(msg); }
        else if (d.plother !== undefined) { q.shared = null; q.res = null; draw(); }
        else if (d.plvia !== undefined) { take(); viaOn = true; draw(); main.querySelector("#pvia")?.focus(); }
        else if (d.plstay) { take(); stayOwn = d.plstay === "own"; if (!stayOwn) q.stay = +d.plstay; draw(); if (stayOwn) main.querySelector("#pstay")?.focus(); }
        else if (d.plkeep !== undefined) { const s = q.swap; q.swap = null; q.res = null; if (s?.edit) location.replace(`#/reise/${s.id}`); else draw(); }
        else if (d.plswap !== undefined) { take(); [q.from, q.to] = [q.to, q.from]; draw(); }
        else if (d.plarr) { take(); q.arr = d.plarr === "1"; draw(); }
        else if (d.plst) { take(); if (!q.from) q.from = d.plst; else q.to = d.plst; draw(); }
        else if (d.plc) { q.open = q.open === +d.plc ? -1 : +d.plc; draw(); if (q.open >= 0) checkHit(q.open, draw); }
        else if (d.plsave) {
          b.disabled = true;
          const edit = q.swap?.edit;
          try { const t = await saveHit(+d.plsave); toast(t); if (edit) return location.replace(`#/reise/${q.last}`); draw(); window.scrollTo({ top: 0 }); }
          catch (err) { b.disabled = false; toast("Nicht gespeichert: " + (err.message || "Fehler")); }
        }
      });
      main.addEventListener("input", (e) => { if (/^(pfrom|pto|pvia)$/.test(e.target.id)) fill(e.target.value.trim()); });
      main.addEventListener("keydown", (e) => { if (e.key === "Enter" && /^(pto|pfrom|pvia)$/.test(e.target.id)) { e.preventDefault(); if (e.target.id === "pfrom") main.querySelector("#pto")?.focus(); else search(); } });
      return () => { clearInterval(timer); document.removeEventListener("visibilitychange", live); };
    },
  };
}
