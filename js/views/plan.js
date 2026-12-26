// Reisen (#/reise): Verbindung suchen (Von → Nach), als Reise speichern, gespeicherte Reisen ansehen und löschen.
// Später zeigt der Feed den nächsten Zug der Reise mit «Einchecken»: Der Check-in öffnet sich mit Zug und Ausstieg schon gewählt.
import { S } from "../store.js";
import { html, debounce } from "../lib/util.js";
import { hm } from "../lib/format.js";
import { lineBadge, emptyBox, toast, anAb } from "../ui.js";
import { searchStations } from "../api.js";
import { activePlan, upcoming, ms } from "../lib/plans.js";
import { aboCard, bindAbos } from "../abocard.js";
import { myPlans, deletePlan } from "../plans.js";
import { planBack, planShareText, planIcs, q, dayText, recent, searchPlan, prices, priceText, connRow, savedSub, saveHit, moreHits, checkHit, nearFrom, planPre, planLink, PRICE_NOTE } from "../reiseseite.js";

const inMin = (t, now) => { const m = Math.round((t - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };

// ---------- Nächster Zug einer Reise (Feed und Check-in) ----------

/** Karte «Deine Reise nach …» mit dem nächsten Zug; null, wenn keine Reise dran ist. */
export function planCard(now = Date.now()) {
  const a = activePlan(myPlans(), now); if (!a) return "";
  const { plan, i, leg, soon } = a, n = plan.legs.length, dep = ms(leg.dep);
  return html`<div class="card pl-next"><div class="row mu" style="font-size:13px"><span class="grow">Deine Reise nach <b>${plan.to_station}</b></span>${n > 1 ? html`<span>Zug ${i + 1} von ${n}</span>` : ""}</div>
    <div class="row" style="margin-top:6px">${lineBadge(leg)}<div class="grow ell"><b>${hm(dep)} ab ${leg.from.n}</b>${leg.pl ? html` <span class="mu">· Gleis ${leg.pl}</span>` : ""}
      <div class="mu ell">nach ${leg.to.n} · an ${hm(ms(leg.arr))}</div></div></div>
    ${soon ? html`<a class="btn" style="margin-top:10px;width:100%" href="#/checkin/${encodeURIComponent(leg.from.n)}" data-plck="${plan.id}:${i}">Einchecken</a>`
      : html`<div class="mu" style="margin-top:8px">Abfahrt ${dayText(dep, now) === "heute" ? inMin(dep, now) : `${dayText(dep, now)} ${hm(dep)}`} · Einchecken geht ab 60 Minuten vorher</div>`}</div>`;
}

/** Text teilen; ohne Teilen-Menü (PC) in die Zwischenablage */
async function shareText(text) {
  if (navigator.share) return navigator.share({ text }).catch(() => {});
  try { await navigator.clipboard.writeText(text); toast("Reise kopiert. Du kannst sie jetzt einfügen."); } catch { toast("Teilen geht auf diesem Gerät nicht."); }
}
/** In den Kalender: iPhone über das Teilen-Menü (Downloads gehen in der Home-Bildschirm-App nicht), sonst als Datei, die der Kalender öffnet */
function toCalendar(p) {
  const file = new File([planIcs(p)], "reise.ics", { type: "text/calendar" });
  if ("standalone" in navigator && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
  toast("Kalender-Datei gespeichert. Öffne sie, um die Reise einzutragen.");
}
const keepPre = (pre) => { try { sessionStorage.setItem("komp-ck", JSON.stringify(pre)); } catch { /* privat */ } };
// Tipp auf «Einchecken»: Abschnitt für den Check-in merken (Zug und Ausstieg werden dort gleich gewählt), dann zum Check-in.
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-plck]"); if (!b) return;
  const pre = planPre(...b.dataset.plck.split(":").map(Number)); if (pre) keepPre(pre);
});

// ---------- Seite ----------

/** Umschalter oben beim Einchecken und bei den Reisen (nur Handy, am PC steht «Reisen» links) */
export const planTabs = (on) => html`<div class="seg m-seg" style="margin-bottom:14px">${[["checkin", "Einchecken"], ["reise", "Reise planen"]].map(([k, l]) => html`<button class="${k === on ? "on" : ""}" aria-pressed="${String(k === on)}" data-pltab="${k}">${l}</button>`)}</div>`;
document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-pltab]"); if (b && !b.classList.contains("on")) location.hash = "#/" + b.dataset.pltab; });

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
      <span class="pl-r"><span class="pl-bs">${x.legs.map((l) => lineBadge(l))}</span><span class="pl-p" data-price="${k}">${price(k)}</span></span></button>
      ${open ? html`<div class="pl-legs">${x.legs.map((l, i) => html`${legRow(l, x.live[i])}${midStops(x.mid[i])}`)}<button class="btn" data-plsave="${k}" style="width:100%;margin-top:8px" ${S.plansOk ? "" : "disabled"}>${q.swap ? "Reise ersetzen" : "Reise speichern"}</button></div>` : ""}</div>`;
  };
  const plus = (d) => (d > 0 ? html` <span class="late">+${d}</span>` : "");
  const more = (dir, w, l) => html`<button class="btn q sm pl-more" data-plmore="${dir}" ${q.more || q.end[dir] ? "disabled" : ""}>${q.more === w ? "Sucht …" : l}</button>`;
  const price = (k) => { const t = priceText(k); return t === "Preis unbekannt" ? html`<span class="mu">${t}</span>` : t; };
  const saved = () => {
    const L = upcoming(myPlans());
    if (!L.length) return "";
    return html`<div class="sec">Gespeicherte Reisen</div><div class="stack">${L.map((p) => html`<div class="card pl-saved"><div class="row"><div class="grow ell"><b>${p.from_station} → ${p.to_station}</b>
        <div class="mu">${savedSub(p)}</div></div></div>
      <details><summary class="mu">Züge</summary>${p.legs.map((l) => legRow(l))}</details>
      <div class="pl-acts"><button class="btn q sm" data-plback="${p.id}">Rückreise</button><button class="btn q sm" data-plshare="${p.id}">Teilen</button><button class="btn q sm" data-plcal="${p.id}" aria-label="In den Kalender">Kalender</button><button class="btn q sm" data-pldel="${p.id}" aria-label="Reise löschen">Löschen</button></div></div>`)}</div>`;
  };
  // Ersatz aus einer Mitteilung: nur das Nötige, die Treffer stehen gleich darunter
  const swapCard = () => html`<div class="card pl-swap"><b>${q.swap.text}</b><div class="mu">${q.busy ? "Sucht Verbindungen …" : `Die gewählte Verbindung ersetzt deine Reise ab ${q.swap.from}.`}</div><button class="btn q sm" data-plkeep style="margin:8px 0 0 -14px">Reise behalten</button></div>`;
  const sharedCard = () => html`<div class="card pl-shared"><b>${q.shared.t}</b><div class="mu">${q.shared.sub}</div><button class="btn q sm" data-plother style="margin:8px 0 0 -14px">Andere Verbindung suchen</button></div>`;
  const page = () => html`<div class="stack">
    ${planTabs("reise")}
    ${S.plansOk ? "" : html`<div class="banner warn pl-nodb">Reisen speichern ist noch nicht eingerichtet. Suchen geht schon.</div>`}
    ${q.swap ? swapCard() : q.shared ? sharedCard() : html`${planCard()}
    <div class="card pl-form">
      <div class="row" style="align-items:flex-end"><div class="grow"><label class="f" for="pfrom">Von</label><input id="pfrom" list="plst" value="${q.from}" autocomplete="off" placeholder="Bahnhof" enterkeyhint="next"></div>
        <button class="btn q sm" data-plswap aria-label="Von und Nach tauschen" title="Tauschen">⇅</button></div>
      <label class="f" for="pto">Nach</label><input id="pto" list="plst" value="${q.to}" autocomplete="off" placeholder="Bahnhof" enterkeyhint="search">
      ${viaOn || q.via ? html`<label class="f" for="pvia">Über</label><input id="pvia" list="plst" value="${q.via}" autocomplete="off" placeholder="Bahnhof (freiwillig)" enterkeyhint="search">` : ""}
      <datalist id="plst"></datalist>
      ${html`<div class="chips" style="margin-top:8px">${q.from ? "" : html`<button class="chip" data-plgps ${q.gps ? "disabled" : ""}>${q.gps ? "Sucht Standort …" : "Start in der Nähe"}</button>`}${viaOn || q.via ? "" : html`<button class="chip" data-plvia>Zwischenhalt</button>`}${recent().map((n) => html`<button class="chip" data-plst="${n}">${n}</button>`)}</div>`}
      <div class="row" style="margin-top:10px;gap:8px;align-items:flex-end"><div class="grow"><label class="f" for="pdate">Datum</label><input id="pdate" type="date" value="${q.date}"></div>
        <div class="grow"><label class="f" for="ptime">Zeit</label><input id="ptime" type="time" value="${q.time}"></div>
        <div class="seg" role="group" aria-label="Zeit ist"><button class="${q.arr ? "" : "on"}" data-plarr="0">Ab</button><button class="${q.arr ? "on" : ""}" data-plarr="1">An</button></div></div>
      <button class="btn" data-plsearch style="width:100%;margin-top:12px" ${q.busy ? "disabled" : ""}>${q.busy ? "Sucht …" : "Verbindungen suchen"}</button>
      <p class="mu" style="font-size:12px;margin:8px 0 0">Speichere deine Reise. Mit Mitteilungen erfährst du Ausfall, Verspätung und neues Gleis schon vor der Abfahrt. Danach checkst du im Feed mit einem Tipp ein.</p></div>
    ${aboCard()}`}
    ${q.err ? html`<div class="card">${emptyBox(q.err)}</div>` : ""}
    ${q.res ? html`<div class="sec">Verbindungen</div>${more(-1, "vor", "Frühere")}<div class="card list pl-res">${q.res.map(result)}</div>${more(1, "nach", "Spätere")}<p class="mu pl-note">${PRICE_NOTE}</p>` : ""}
    ${saved()}</div>`;

  return {
    back: "#/checkin", title: "Reisen", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("input:focus")) main.innerHTML = String(page()); },
    mount(main) {
      const draw = () => { main.innerHTML = String(page()); };
      const val = (id) => main.querySelector("#" + id)?.value.trim() || "";
      const take = () => { if (!main.querySelector("#pfrom")) return; q.from = val("pfrom"); q.to = val("pto"); q.via = val("pvia"); q.date = val("pdate"); q.time = val("ptime"); };
      const fill = debounce(async (s) => {
        if (s.length < 2) return;
        let L = []; try { L = await searchStations(s); } catch { return; }
        const d = main.querySelector("#plst"); if (d) d.innerHTML = L.slice(0, 8).map((x) => `<option value="${String(x.name).replace(/"/g, "&quot;")}">`).join("");
      }, 250);
      const onPrice = (k) => { const el = main.querySelector(`[data-price="${k}"]`); if (el) el.innerHTML = String(html`${price(k)}`); };
      bindAbos(main, () => { take(); prices(onPrice); draw(); });
      const near = async (auto) => {
        if (q.gps) return; if (!auto) { take(); q.gps = true; draw(); }
        const r = await nearFrom(auto); q.gps = false; const f = main.querySelector("#pfrom"); if (!f || !location.hash.startsWith("#/reise")) return;
        const set = r.name && !f.value.trim(); if (set) q.from = r.name;
        if (auto) { if (set) { f.value = r.name; main.querySelector("[data-plgps]")?.remove(); } return; } // nichts neu zeichnen: wer schon tippt, verliert den Fokus nicht
        take(); if (set) q.from = r.name; draw(); if (r.msg) toast(r.msg);
      };
      if (link) {
        planLink(...link).then((r) => { if (!location.hash.startsWith("#/reise/")) return; if (r.msg) toast(r.msg); if (r.pre) keepPre(r.pre); find = r.swap ? "suchen" : r.shared ? "geteilt" : ""; location.replace(r.pre ? "#/checkin/" + encodeURIComponent(r.pre.st) : "#/reise"); });
        return;
      }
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
        else if (d.plback) { if (planBack(+d.plback)) { draw(); window.scrollTo({ top: 0 }); } }
        else if (d.plshare) { const p = myPlans().find((x) => x.id === +d.plshare); if (p) shareText(planShareText(p)); }
        else if (d.plcal) { const p = myPlans().find((x) => x.id === +d.plcal); if (p) toCalendar(p); }
        else if (d.plvia !== undefined) { take(); viaOn = true; draw(); main.querySelector("#pvia")?.focus(); }
        else if (d.plkeep !== undefined) { q.swap = null; q.res = null; draw(); }
        else if (d.plswap !== undefined) { take(); [q.from, q.to] = [q.to, q.from]; draw(); }
        else if (d.plarr) { take(); q.arr = d.plarr === "1"; draw(); }
        else if (d.plst) { take(); if (!q.from) q.from = d.plst; else q.to = d.plst; draw(); }
        else if (d.plc) { q.open = q.open === +d.plc ? -1 : +d.plc; draw(); if (q.open >= 0) checkHit(q.open, draw); }
        else if (d.plsave) {
          b.disabled = true;
          try { const t = await saveHit(+d.plsave); draw(); toast(t); }
          catch (err) { b.disabled = false; toast("Nicht gespeichert: " + (err.message || "Fehler")); }
        } else if (d.pldel) {
          if (!confirm("Diese Reise löschen?")) return;
          try { await deletePlan(+d.pldel); draw(); } catch (err) { toast("Nicht gelöscht: " + (err.message || "Fehler")); }
        }
      });
      main.addEventListener("input", (e) => { if (/^(pfrom|pto|pvia)$/.test(e.target.id)) fill(e.target.value.trim()); });
      main.addEventListener("keydown", (e) => { if (e.key === "Enter" && /^(pto|pfrom|pvia)$/.test(e.target.id)) { e.preventDefault(); if (e.target.id === "pfrom") main.querySelector("#pto")?.focus(); else search(); } });
    },
  };
}
