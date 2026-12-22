// Reisen (#/reise): Verbindung suchen (Von → Nach), als Reise speichern, gespeicherte Reisen ansehen und löschen.
// Später zeigt der Feed den nächsten Zug der Reise mit «Einchecken»: Der Check-in öffnet sich mit Zug und Ausstieg schon gewählt.
import { S, mine } from "../store.js";
import { html, count, debounce } from "../lib/util.js";
import { hm, dateShort, localInput, localDate, zurichDate, duration } from "../lib/format.js";
import { lineBadge, emptyBox, toast } from "../ui.js";
import { searchStations, connections } from "../api.js";
import { connInfo, planFrom, activePlan, upcoming, ms, prevTrip } from "../lib/plans.js";
import { hasAbo, aboText, chf } from "../lib/fares.js";
import { myAbos, saveAbos, routeAbo, priceFor } from "../fares.js";
import { myPlans, savePlan, deletePlan } from "../plans.js";

const inMin = (t, now) => { const m = Math.round((t - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };
const dayText = (t, now = Date.now()) => (zurichDate(t) === zurichDate(now) ? "heute" : zurichDate(t) === zurichDate(now + 864e5) ? "morgen" : dateShort(new Date(t).toISOString()));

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

// Tipp auf «Einchecken»: Abschnitt für den Check-in merken (Zug und Ausstieg werden dort gleich gewählt), dann zum Check-in.
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-plck]"); if (!b) return;
  const [id, i] = b.dataset.plck.split(":").map(Number), plan = myPlans().find((p) => p.id === id), leg = plan?.legs[i];
  if (!leg) return;
  try { sessionStorage.setItem("komp-ck", JSON.stringify({ st: leg.from.n, when: localInput(ms(leg.dep) - 5 * 6e4), leg, plan: id, i, prev: prevTrip(plan, i) })); } catch { /* privat */ }
});

// ---------- Seite ----------

const q = { from: "", to: "", date: "", time: "", arr: false, res: null, busy: false, err: "", open: -1, price: [], abo: false, aboBusy: false };

export function planView() {
  const legRow = (l) => html`<div class="pl-leg">${lineBadge(l)}<div class="grow ell"><b>${hm(ms(l.dep))}</b> ${l.from.n}${l.pl ? html` <span class="mu">Gl. ${l.pl}</span>` : ""}
    <div><b>${hm(ms(l.arr))}</b> ${l.to.n}${l.plArr ? html` <span class="mu">Gl. ${l.plArr}</span>` : ""}</div><div class="mu ell" style="font-size:12px">Richtung ${l.dir}</div></div>${l.trip ? html`<span class="ok" title="eingecheckt">✓</span>` : ""}</div>`;
  const result = (c, k) => {
    const x = connInfo(c); if (!x) return "";
    const open = q.open === k;
    return html`<div class="pl-c ${open ? "open" : ""}"><button class="li tap" data-plc="${k}" aria-expanded="${String(open)}"><div class="grow"><b>${hm(x.depMs)} → ${hm(x.arrMs)}</b>
      <div class="mu">${duration(x.min)} · ${x.changes ? `${x.changes} Umstieg${x.changes > 1 ? "e" : ""}` : "direkt"}${dayText(x.depMs) !== "heute" ? ` · ${dayText(x.depMs)}` : ""}</div></div>
      <span class="pl-r"><span class="pl-bs">${x.legs.map((l) => lineBadge(l))}</span><span class="pl-p" data-price="${k}">${priceText(k)}</span></span></button>
      ${open ? html`<div class="pl-legs">${x.legs.map(legRow)}<button class="btn" data-plsave="${k}" style="width:100%;margin-top:8px" ${S.plansOk ? "" : "disabled"}>Reise speichern</button></div>` : ""}</div>`;
  };
  // Preis: undefined = wird geholt, null = unbekannt
  function priceText(k) { const p = q.price[k]; return p === undefined ? "" : p === null ? html`<span class="mu">Preis unbekannt</span>` : p.all ? "im Abo" : `${p.max ? "höchstens " : p.part ? "Rest " : ""}${chf(p.chf)}`; }
  const aboCard = () => { const a = myAbos();
    return html`<details class="card pl-abo" ${q.abo ? "open" : ""}><summary><span class="grow"><b>Meine Abos</b><span class="mu">${hasAbo(a) ? aboText(a) : "Kein Abo"} · ${a.kl}. Klasse</span></span><span class="lk">Ändern</span></summary>
      <div class="seg" role="group" aria-label="Klasse">${["2", "1"].map((k) => html`<button class="${a.kl === k ? "on" : ""}" data-kl="${k}" aria-pressed="${String(a.kl === k)}">${k}. Klasse</button>`)}</div>
      ${[["ga", "GA", "auch GA FVP"], ["ht", "Halbtax", ""], ["night", "GA Night", "19 bis 5 Uhr, am Wochenende bis 7 Uhr, 2. Klasse"]].map(([k, l, t]) => html`<label class="chk set-chk"><input type="checkbox" data-abo="${k}" ${a[k] ? "checked" : ""}><span>${l}${t ? html`<span class="mu">${t}</span>` : ""}</span></label>`)}
      <h3>Strecken-Abo</h3>
      ${a.routes.map((r, i) => html`<div class="row pl-ra"><span class="grow">${r.from} – ${r.to}${r.via ? ` über ${r.via}` : ""}<span class="mu">${r.ids.length} Halte</span></span><button class="btn q sm" data-radel="${i}" aria-label="Strecke ${r.from} bis ${r.to} löschen">Löschen</button></div>`)}
      <div class="pl-raf"><input id="rafrom" list="plst" aria-label="Strecken-Abo von" placeholder="Von" autocomplete="off"><input id="rato" list="plst" aria-label="Strecken-Abo nach" placeholder="Nach" autocomplete="off"><input id="ravia" list="plst" aria-label="Strecken-Abo über (freiwillig)" placeholder="Über (freiwillig)" autocomplete="off"><button class="btn s sm" data-raadd ${q.aboBusy ? "disabled" : ""}>${q.aboBusy ? "Sucht …" : "Hinzufügen"}</button></div>
      <p class="mu pl-note">Bleibt nur auf diesem Gerät. Verbund-Abos mit Zonen (zum Beispiel ZVV) kennt die App noch nicht.</p></details>`; };
  const saved = () => {
    const L = upcoming(myPlans());
    if (!L.length) return "";
    return html`<div class="sec">Gespeicherte Reisen</div><div class="stack">${L.map((p) => html`<div class="card pl-saved"><div class="row"><div class="grow ell"><b>${p.from_station} → ${p.to_station}</b>
        <div class="mu">${dayText(ms(p.dep))} ${hm(ms(p.dep))}–${hm(ms(p.arr))} · ${p.legs.filter((l) => l.trip).length}/${p.legs.length} eingecheckt</div></div>
        <button class="btn q sm" data-pldel="${p.id}" aria-label="Reise löschen">Löschen</button></div>
      <details><summary class="mu">Züge</summary>${p.legs.map(legRow)}</details></div>`)}</div>`;
  };
  const recent = () => count(mine().flatMap((t) => [t.from_station, t.to_station])).slice(0, 5).map(([n]) => n);
  const page = () => html`<div class="stack">
    ${S.plansOk ? "" : html`<div class="banner warn pl-nodb">Reisen speichern ist noch nicht eingerichtet. Suchen geht schon.</div>`}
    ${planCard()}
    <div class="card pl-form">
      <div class="row" style="align-items:flex-end"><div class="grow"><label class="f" for="pfrom">Von</label><input id="pfrom" list="plst" value="${q.from}" autocomplete="off" placeholder="Bahnhof" enterkeyhint="next"></div>
        <button class="btn q sm" data-plswap aria-label="Von und Nach tauschen" title="Tauschen">⇅</button></div>
      <label class="f" for="pto">Nach</label><input id="pto" list="plst" value="${q.to}" autocomplete="off" placeholder="Bahnhof" enterkeyhint="search">
      <datalist id="plst"></datalist>
      ${recent().length ? html`<div class="chips" style="margin-top:8px">${recent().map((n) => html`<button class="chip" data-plst="${n}">${n}</button>`)}</div>` : ""}
      <div class="row" style="margin-top:10px;gap:8px;align-items:flex-end"><div class="grow"><label class="f" for="pdate">Datum</label><input id="pdate" type="date" value="${q.date}"></div>
        <div class="grow"><label class="f" for="ptime">Zeit</label><input id="ptime" type="time" value="${q.time}"></div>
        <div class="seg" role="group" aria-label="Zeit ist"><button class="${q.arr ? "" : "on"}" data-plarr="0">Ab</button><button class="${q.arr ? "on" : ""}" data-plarr="1">An</button></div></div>
      <button class="btn" data-plsearch style="width:100%;margin-top:12px" ${q.busy ? "disabled" : ""}>${q.busy ? "Sucht …" : "Verbindungen suchen"}</button>
      <p class="mu" style="font-size:12px;margin:8px 0 0">Speichere deine Reise. Kurz vor der Abfahrt checkst du im Feed mit einem Tipp ein.</p></div>
    ${aboCard()}
    ${q.err ? html`<div class="card">${emptyBox(q.err)}</div>` : ""}
    ${q.res ? html`<div class="sec">Verbindungen</div><div class="card list pl-res">${q.res.map(result)}</div><p class="mu pl-note">Preise für eine erwachsene Person, ohne Gewähr. Ohne Sparbillette. Quelle: opentransportdata.swiss über transport.opendata.ch.</p>` : ""}
    ${saved()}</div>`;

  return {
    back: "#/checkin", title: "Reisen", html: page, keepScroll: true,
    refresh(main) { if (!main.querySelector("input:focus")) main.innerHTML = String(page()); },
    mount(main) {
      const draw = () => { main.innerHTML = String(page()); };
      const val = (id) => main.querySelector("#" + id)?.value.trim() || "";
      const take = () => { q.from = val("pfrom"); q.to = val("pto"); q.date = val("pdate"); q.time = val("ptime"); };
      const fill = debounce(async (s) => {
        if (s.length < 2) return;
        let L = []; try { L = await searchStations(s); } catch { return; }
        const d = main.querySelector("#plst"); if (d) d.innerHTML = L.slice(0, 8).map((x) => `<option value="${String(x.name).replace(/"/g, "&quot;")}">`).join("");
      }, 250);
      // Preise der Trefferliste holen: höchstens zwei Anfragen gleichzeitig, gleiche Züge nur einmal
      let run = 0;
      function prices() {
        const R = q.res, mineRun = ++run, abos = myAbos(); q.price = []; if (!R) return;
        let i = 0;
        const next = async () => { while (i < R.length) { const k = i++, p = await priceFor(R[k], abos).catch(() => null); if (mineRun !== run || q.res !== R) return; q.price[k] = p; const el = main.querySelector(`[data-price="${k}"]`); if (el) el.innerHTML = String(html`${priceText(k)}`); } };
        next(); next();
      }
      const setAbo = (f) => { take(); const a = myAbos(); f(a); saveAbos(a); q.abo = true; prices(); draw(); };
      async function addRoute() {
        const n = ["rafrom", "rato", "ravia"].map(val); if (!n[0] || !n[1]) { toast("Von und Nach ausfüllen."); return; }
        take(); q.aboBusy = true; const btn = main.querySelector("[data-raadd]"); btn.disabled = true; btn.textContent = "Sucht …"; let r = null, err = "Keine Verbindung für diese Strecke gefunden.";
        try { const [a, b, v] = await Promise.all(n.map(async (x) => (x ? (await searchStations(x))[0] : null))); if (!a || !b || (n[2] && !v)) err = "Bahnhof nicht gefunden."; else r = await routeAbo(a, b, v); }
        catch { err = "Der Fahrplan-Dienst antwortet gerade nicht. Versuch es nochmals."; }
        q.aboBusy = false;
        if (r) setAbo((a) => a.routes.push(r)); else { btn.disabled = false; btn.textContent = "Hinzufügen"; toast(err); }
      }
      main.addEventListener("toggle", (e) => { if (e.target.classList?.contains("pl-abo")) q.abo = e.target.open; }, true);
      main.addEventListener("change", (e) => { const k = e.target.dataset?.abo; if (k) setAbo((a) => { a[k] = e.target.checked; }); });
      async function search() {
        take();
        if (!q.from || !q.to) { toast("Von und Nach ausfüllen."); return; }
        q.busy = true; q.err = ""; q.res = null; q.open = -1; draw();
        try {
          const [a, b] = await Promise.all([q.from, q.to].map(async (n) => (await searchStations(n))[0]));
          if (!a || !b) throw new Error(`«${!a ? q.from : q.to}» nicht gefunden.`);
          q.from = a.name; q.to = b.name;
          const when = q.date || q.time ? `${q.date || localDate(Date.now())}T${q.time || localInput(Date.now()).slice(11, 16)}` : "";
          const L = await connections(a.id, b.id, when, q.arr);
          q.res = L.filter((c) => planFrom(c));
          if (!q.res.length) q.err = "Keine Verbindung gefunden. Versuch eine andere Zeit.";
          if (q.res.length === 1) q.open = 0;
        } catch (e) { q.err = /nicht gefunden/.test(e.message) ? e.message : "Der Fahrplan-Dienst antwortet gerade nicht. Versuch es nochmals."; q.res = null; }
        q.busy = false; prices(); draw();
      }
      main.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const d = b.dataset;
        if (d.plsearch !== undefined) search();
        else if (d.kl) setAbo((a) => { a.kl = d.kl; });
        else if (d.radel) setAbo((a) => a.routes.splice(+d.radel, 1));
        else if (d.raadd !== undefined) addRoute();
        else if (d.plswap !== undefined) { take(); [q.from, q.to] = [q.to, q.from]; draw(); }
        else if (d.plarr) { take(); q.arr = d.plarr === "1"; draw(); }
        else if (d.plst) { take(); if (!q.from) q.from = d.plst; else q.to = d.plst; draw(); }
        else if (d.plc) { q.open = q.open === +d.plc ? -1 : +d.plc; draw(); }
        else if (d.plsave) {
          const p = planFrom(q.res?.[+d.plsave]); if (!p) return;
          b.disabled = true;
          try { await savePlan(p); q.res = null; q.open = -1; draw(); toast("Reise gespeichert"); }
          catch (err) { b.disabled = false; toast("Nicht gespeichert: " + (err.message || "Fehler")); }
        } else if (d.pldel) {
          if (!confirm("Diese Reise löschen?")) return;
          try { await deletePlan(+d.pldel); draw(); } catch (err) { toast("Nicht gelöscht: " + (err.message || "Fehler")); }
        }
      });
      main.addEventListener("input", (e) => { if (/^(pfrom|pto|rafrom|rato|ravia)$/.test(e.target.id)) fill(e.target.value.trim()); });
      main.addEventListener("keydown", (e) => { if (e.key === "Enter" && /^ra/.test(e.target.id)) { e.preventDefault(); addRoute(); return; } if (e.key === "Enter" && (e.target.id === "pto" || e.target.id === "pfrom")) { e.preventDefault(); if (e.target.id === "pfrom") main.querySelector("#pto")?.focus(); else search(); } });
    },
  };
}
