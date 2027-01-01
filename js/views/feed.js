import { pct } from "../lib/netz.js";
import { netRanking } from "../netz.js";
import { S, mine, refreshAll } from "../store.js";
import { html, uniq } from "../lib/util.js";
import { avatar, emptyBox, lineBadge, icon, ic, toast } from "../ui.js";
import { hm, num, arrTz, lineNo } from "../lib/format.js";
import { tripCard, bindCards, likeBtn, herz } from "./cards.js";
import { followingIds } from "../follows.js";
import { inviteFriend } from "../profiles.js";
import { nummerSuchen } from "../nummer.js";
import { isActive, ebenDa, progressOf, refreshDelay, saveRealDelay, liveState } from "../live.js";
import { livePositions, ownPos, onOwnPos } from "../locshare.js";
import { vehicleWord, groupRides, groupMain } from "../lib/together.js";
import { sxList, sxNow, sxLoad, sxReady } from "../sx.js";
import { sxForTrip, sxAtStop, frequentStops } from "../lib/sx.js";
import { planCard } from "./plancard.js";
import { exitCard } from "./exitcard.js";
import { askSave, saveLater, saveLink } from "../traewelling.js";

let tab = "feed", scope = "alle", period = 30, shown = 20;

// ---- Live: eigene Fahrt und wer gerade unterwegs ist (aktualisiert sich alle 10 s selbst) ----
let locs = [], locsAt = 0, kick = () => {};
const gpsOf = (t) => {
  const r = (t.user_id === S.me.id && ownPos()?.trip_id === t.id && ownPos()) || locs.find((x) => x.trip_id === t.id);
  return r ? { lat: r.lat, lon: r.lon, acc: r.acc, at: Date.parse(r.updated_at), v: r.v } : null;
};
const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : `in ${m} Min.`; };
const delayTag = (d, id) => (d > 0 ? html`<b class="bad">+${d}'</b>` : liveState(id) === "ok" ? html`<b class="ok">pünktlich</b>` : html`<span>laut Fahrplan</span>`);
// Text zum Stand der Fahrt: vor Abfahrt, unterwegs (nächster Halt), angekommen
function stateText(t, p, now, short = false) {
  const S0 = t.stops || [], z = (i) => S0[i]?.z || (i === S0.length - 1 ? arrTz(t) : undefined);
  if (p.status === "before") return html`Abfahrt ${hm(p.eta[0], z(0))} <span class="mu">(${inMin(p.eta[0], now)})</span>${p.platforms[0] ? html` · Gleis ${p.platforms[0]}` : ""}`;
  if (p.status === "arrived") return html`Angekommen in <b>${t.to_station}</b>`;
  const ns = S0[p.next], eta = p.eta[p.next];
  if (!ns) return "Unterwegs";
  return html`${short ? "" : "Nächster Halt "}<b>${ns.n}</b> ${Number.isFinite(eta) ? html`${hm(eta, z(p.next))}${short ? "" : html` <span class="mu">(${inMin(eta, now)})</span>`}` : ""}${!short && p.platforms[p.next] ? html` · Gleis ${p.platforms[p.next]}` : ""}`;
}
// Wichtige Live-Hinweise: Ausfall, Gleisänderung am nächsten Halt, Störungsmeldungen
function alertLine(p, sx = []) {
  const i = p.status === "before" ? 0 : p.next, chg = p.platforms[i] && p.platformPlan[i] && p.platformPlan[i] !== p.platforms[i];
  const M = [...new Set([...(p.info?.situations || []).map((m) => m.summary), ...sx.map((x) => x.title)].filter(Boolean))];
  const a = [p.info?.cancelled && "Zug fällt aus", p.gone[i] && "Nächster Halt fällt aus", chg && `Gleisänderung: neu Gleis ${p.platforms[i]}`, M.length && (M.length > 1 ? `${M[0]} und ${M.length - 1} weitere` : M[0])].filter(Boolean);
  return a.length ? html`<div class="bad" style="font-weight:600;margin-top:4px">${a.join(" · ")}</div>` : "";
}
const srcTag = (p) => (p.src === "gps" ? html`<span class="tag" title="Position aus GPS">GPS</span>` : html`<span class="tag" title="Position geschätzt aus Fahrplan und Verspätung">Fahrplan</span>`);

// Störungen: eine Zeile. An eigenen Bahnhöfen mit Titel, sonst nur die Anzahl
function sxBlock() {
  if (!sxReady()) return html`<div class="sxblock"></div>`;
  const L = sxList(), my = frequentStops(mine(), 2).slice(0, 20);
  const top = L.filter((x) => !x.lift && !x.resolved && my.some((n) => sxAtStop([x], { n }).length));
  const n = L.filter((x) => !x.resolved && !x.lift).length;
  if (!top.length) return html`<div class="sxblock"><a class="f-row" href="#/stoerungen">${icon.warn}<span class="grow">Störungen im öV</span><span class="mu">${n} aktuell ›</span></a></div>`;
  return html`<div class="sxblock"><a class="f-row sx-mine" href="#/stoerungen" title="Störungen an deinen Bahnhöfen">${icon.warn}<b class="grow ell">${top[0].title}</b><span class="mu">${top.length > 1 ? `+${top.length - 1} ` : ""}›</span></a></div>`;
}
/** Störungen auf einer laufenden Fahrt (ohne Lifte), für die Live-Karte. */
const sxOnTrip = (t) => (sxReady() ? sxForTrip(sxNow(), t, lineNo(t)).filter((x) => !x.lift) : []);

// Laufende Fahrten, nach Fahrzeug gruppiert: die eigene gross (mit allen, die mitfahren), die anderen als Zeilen
function liveBlock() {
  const now = Date.now(), act = S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private));
  const plan = planCard(now), ex = exitCard(); // gespeicherte Reise: nächster Zug mit «Einchecken»; Auto-Checkout: «Ausgestiegen in …?»
  const da = ebenDa(S.trips, now), daRow = da ? html`<a class="card f-da" href="#/live/${da.id}"><span class="grow"><b>Angekommen in ${da.to_station}</b><span class="mu">Deine Fahrt auf einen Blick</span></span><span class="chev">›</span></a>` : "";
  if (!act.length) return html`<div class="liveblock ${plan || ex || da ? "stack" : ""}">${ex}${daRow}${plan}</div>`;
  const G = groupRides(act, S.me.id), myG = G.find((g) => g.some((t) => t.user_id === S.me.id)), others = G.filter((g) => g !== myG);
  return html`<div class="liveblock stack">${ex}${myG ? liveCard(groupMain(myG, S.me.id), now, myG) : ""}${daRow}${plan}
    ${others.length ? html`<div class="card"><h3>Gerade unterwegs · ${others.reduce((n, g) => n + g.length, 0)}</h3><div class="list">${others.map((g) => otherRow(g, now))}</div></div>` : ""}</div>`;
}
function otherRow(g, now) {
  const t = g[0], p = progressOf(t, now, gpsOf(t)), d = Math.round((p.eta.at(-1) - +new Date(t.arr)) / 6e4) || 0;
  return html`<div class="li uw"><a class="uw-a" href="#/fahrt/${t.id}">${g.length > 1 ? html`<span class="av-stack">${g.slice(0, 3).map((o) => avatar(o.rider, "", o.user_id))}</span>` : avatar(t.rider, "", t.user_id)}<div class="grow" style="min-width:0">
    <div class="row" style="gap:6px"><b class="ell grow">${g.map((o) => o.rider).join(" · ")}</b>${p.src === "gps" ? html`<span title="GPS-Standort">${ic("pin")}</span>` : ""}${d > 0 ? html`<b class="bad">+${d}'</b>` : ""}</div>
    <div class="mu ell">${lineBadge(t)} ${t.from_station} → ${t.to_station}</div>
    <div class="prog sm"><i style="width:${Math.round(p.f * 100)}%"></i></div>
    <div class="mu ell" style="font-size:13px">${stateText(t, p, now, true)} · an ${hm(p.eta.at(-1), arrTz(t))}</div></div></a>${g.length === 1 && !t.wait ? html`<div class="acts">${likeBtn(herz(t))}</div>` : ""}</div>`;
}
function liveCard(t, now, g = [t]) {
  const p = progressOf(t, now, gpsOf(t)), arr = p.eta.at(-1), d = Math.round((arr - +new Date(t.arr)) / 6e4) || 0;
  const mates = uniq(g.filter((o) => o !== t).map((o) => o.rider)), sx = sxOnTrip(t);
  return html`<a href="#/live/${t.id}" class="card live" style="display:block"><div class="row mu"><span class="grow"><span class="pulse"></span>Deine Fahrt läuft</span>${srcTag(p)}</div>
    <div class="row" style="margin-top:6px">${lineBadge(t)}<b class="grow ell">${t.from_station} → ${t.to_station}</b></div>
    <div class="prog"><i style="width:${Math.round(p.f * 100)}%"></i></div>
    <div>${stateText(t, p, now)}</div>
    ${alertLine(p, sx)}
    <div class="row mu" style="margin-top:4px"><span class="grow">Ankunft ${hm(arr, arrTz(t))} ${delayTag(d, t.id)}</span><span>Live-Anzeige ›</span></div>
    ${mates.length ? html`<div class="mu" style="margin-top:6px">du und ${mates.join(", ")} im selben ${vehicleWord(t)}</div>` : ""}</a>`;
}

function feedList() {
  let T = S.trips;
  if (scope === "meine") T = mine();
  if (scope === "folge" && S.followsOk) { const f = followingIds(); T = T.filter((t) => t.user_id === S.me.id || f.has(t.user_id)); }
  return html`<div class="f-scope" role="group" aria-label="Welche Fahrten"><button class="${scope === "alle" ? "on" : ""}" aria-pressed="${String(scope === "alle")}" data-scope="alle">Alle</button><button class="${scope === "meine" ? "on" : ""}" aria-pressed="${String(scope === "meine")}" data-scope="meine">Nur meine</button>${S.followsOk ? html`<button class="${scope === "folge" ? "on" : ""}" aria-pressed="${String(scope === "folge")}" data-scope="folge">Folge ich</button>` : ""}</div>
    ${scope === "folge" && S.loaded && !followingIds().size ? html`<div class="card" style="margin-bottom:12px">${emptyBox(html`<b class="e-t">Du folgst noch niemandem</b>Tippe in der Rangliste auf eine Person und dann auf «Folgen». Ihre Fahrten stehen danach hier.<br><a class="btn sm" style="margin-top:14px" href="#/rangliste">Zur Rangliste</a>`)}</div>` : ""}
    ${!S.loaded ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>` :
      T.length ? feedCards(T) :
        html`<div class="card">${emptyBox(html`<b class="e-t">Noch keine Fahrten</b>Checke beim nächsten Zug ein. Hier stehen danach deine Fahrten und die deiner Kollegen.<br><a class="btn sm" style="margin-top:14px" href="#/checkin">Erste Fahrt einchecken</a><br><button class="btn s sm" style="margin-top:10px" data-invitef>Kollegen einladen</button><br><a class="mu" style="display:inline-block;margin-top:12px;text-decoration:underline" href="#/umzug">Fahrten von Träwelling oder Viaduct übernehmen</a>`)}</div>`}`;
}

// Fahrten im selben Fahrzeug stehen zusammen in einer Karte (die eigene vorne)
function feedCards(T) {
  const G = groupRides(T, S.me.id, shown + 1);
  return html`<div class="stack">${G.slice(0, shown).map((g) => { const m = groupMain(g, S.me.id); return tripCard(m, g.length > 1 ? { group: [m, ...g.filter((o) => o !== m)] } : {}); })}</div>${G.length > shown ? html`<button class="btn s" data-more style="margin-top:12px">Mehr laden</button>` : ""}`;
}

function ranking(days) {
  const min = days ? Date.now() - days * 864e5 : 0, m = {};
  S.trips.filter((t) => !t.is_private && +new Date(t.traveled_on) >= min).forEach((t) => {
    const x = m[t.user_id] || (m[t.user_id] = { id: t.user_id, r: t.rider || "?", p: 0, km: 0, n: 0 });
    x.p += t.points || 0; x.km += t.km; x.n++;
  });
  return Object.values(m).sort((a, b) => b.p - a.p);
}

// Rangliste «Schweiz»: Anteil am Bahnnetz, wird beim Öffnen gerechnet (nur öffentliche Fahrten)
let netR = null;
function netList() {
  if (netR === "err") return html`<div class="card">${emptyBox("Das Bahnnetz konnte nicht geladen werden.")}</div>`;
  return html`<div class="card list">${!netR ? html`<div class="li mu">Wird berechnet …</div>` : netR.length ? netR.map((x, i) => html`<a class="li tap" href="#/netz/${x.id}" style="display:block"><div class="row"><span style="width:28px;font-weight:700;color:var(--mu)">${i + 1 + "."}</span>${avatar(x.r, "", x.id)}<div class="grow"><b>${x.r}</b><div class="mu">${num(x.km)} km${x.full ? ` · ${x.full} ${x.full === 1 ? "Kanton" : "Kantone"} komplett` : ""}</div></div><b>${pct(x.part, 1)}</b></div><div class="meter"><i style="width:${(x.part * 100).toFixed(1)}%;background:#0f9d8a"></i></div></a>`) : emptyBox("Noch keine öffentlichen Zugfahrten in der Schweiz.")}</div>
    <p class="mu">Wer hat am meisten vom Schweizer Bahnnetz gefahren? Hier zählen nur öffentliche Fahrten. <a href="#/netz">Deine Karte →</a></p>`;
}

function rankList() {
  const seg = html`<div class="seg" style="margin-bottom:12px">${[[7, "7 Tage"], [30, "30 Tage"], [0, "Ewig"], ["netz", "Schweiz"]].map(([v, l]) => html`<button class="${period === v ? "on" : ""}" data-period="${v}">${l}</button>`)}</div>`;
  if (period === "netz") return html`${seg}${netList()}`;
  const R = ranking(period), top = R[0]?.p || 1;
  return html`${seg}
    <div class="card list">${R.length ? R.map((x, i) => html`<a class="li tap" href="#/profil/${x.id}" style="display:block"><div class="row"><span style="width:28px;font-weight:700;color:var(--mu)">${i + 1 + "."}</span>${avatar(x.r, "", x.id)}<div class="grow"><b>${x.r}</b><div class="mu">${x.n} ${x.n === 1 ? "Fahrt" : "Fahrten"} · ${num(x.km)} km</div></div><b>${x.p} P.</b></div><div class="meter"><i style="width:${Math.round(x.p / top * 100)}%"></i></div></a>`) : emptyBox("Noch keine Fahrten in diesem Zeitraum.")}</div>
    <p class="mu">Punkte wie bei Träwelling: voll von 20 Min. vor Abfahrt bis 10 Min. nach Ankunft, ein Viertel bis eine Stunde davor oder danach, nachträglich 1 Punkt.</p>`;
}

// Rechte Spalte (nur auf dem PC sichtbar): laufende Fahrt, meine letzten 7 Tage, Rangliste kurz
function sideBlock() {
  const wk = mine().filter((t) => +new Date(t.traveled_on) >= Date.now() - 7 * 864e5);
  const R = ranking(30).slice(0, 5);
  return html`${liveBlock()}
    <div class="card"><h3>Meine letzten 7 Tage</h3><div class="kpis"><div class="kpi"><b>${wk.length}</b><span>Fahrten</span></div><div class="kpi"><b>${num(wk.reduce((n, t) => n + t.km, 0))}</b><span>km</span></div><div class="kpi"><b>${wk.reduce((n, t) => n + (t.points || 0), 0)}</b><span>Punkte</span></div></div></div>
    <div class="card"><h3>Rangliste · 30 Tage</h3>${R.length ? R.map((x, i) => html`<a class="rank" href="#/profil/${x.id}"><span style="width:24px">${i + 1 + "."}</span>${avatar(x.r, "", x.id)}<b class="grow ell">${x.r}</b><b>${x.p} P.</b></a>`) : html`<div class="mu">Noch keine Fahrten.</div>`}<a class="mu" href="#/rangliste">Ganze Rangliste →</a></div>`;
}

// Träwelling ist nur in diesem Browser verbunden: Speichern im Konto empfehlen
const trwlHint = () => askSave() ? html`<div class="card" id="trwlhint"><b>Träwelling im Konto speichern</b><div class="mu">Deine Verbindung gilt nur in diesem Browser und geht beim Abmelden verloren. Im Konto gespeichert, bleibt sie auf allen deinen Geräten.</div>
  <div class="row" style="margin-top:10px;gap:8px"><button class="btn sm" data-trwlsave style="margin:0">Speichern</button><button class="btn s sm" data-trwllater style="margin:0">Später</button></div></div>` : "";

const TAB_HASH = { feed: "#/", rang: "#/rangliste" };

export function feedView(initial = "feed") {
  tab = initial;
  // Auf dem PC steht die laufende Fahrt rechts; auf dem Handy oben im Feed (m-only)
  const body = () => tab === "feed" ? html`<div class="m-only stack">${liveBlock()}</div>${trwlHint()}<div class="card f-top"><a class="f-row m-only" href="#/reise">${icon.cal}<span class="grow">Reise planen</span><span class="mu">›</span></a>${sxBlock()}</div><div>${feedList()}</div>` : rankList();
  const page = () => html`<div class="cols"><div class="colmain"><div class="seg m-seg" style="margin-bottom:12px">${[["feed", "Feed"], ["rang", "Rangliste"]].map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`)}</div><div class="stack" id="fb">${body()}</div></div>
    ${tab === "feed" ? html`<aside class="side stack">${sideBlock()}</aside>` : ""}</div>`;
  const calcNet = async (main) => {
    if (tab !== "rang" || period !== "netz") return;
    netR = await netRanking().catch(() => (Array.isArray(netR) ? netR : "err"));
    if (main.isConnected && tab === "rang" && period === "netz" && main.querySelector("[data-period]")) main.innerHTML = String(page());
  };
  return {
    title: { feed: "Feed", rang: "Rangliste" }[initial], html: () => page(),
    action: html`<button class="ib" data-sync aria-label="Aktualisieren" title="Aktualisieren">${icon.sync}</button>`,
    refresh(main) { main.innerHTML = String(page()); kick(); calcNet(main); }, // neue Daten: Live-Teil gleich nachladen
    mount(main) {
      bindCards(main); calcNet(main);
      const sync = document.querySelector("header.top [data-sync]");
      sync.onclick = async () => { if (sync.classList.contains("busy")) return; sync.classList.add("busy"); const t = await refreshAll().catch((e) => e.message); if (main.isConnected) { kick(); calcNet(main); } sync.classList.remove("busy"); toast(t); };
      const redraw = () => { main.innerHTML = String(page()); };
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-invitef]")) return inviteFriend();
        const t = e.target.closest("button");
        if (!t) return;
        if (t.dataset.trwllater !== undefined) { saveLater(); redraw(); return toast("Geht jederzeit in den Einstellungen bei Träwelling."); }
        if (t.dataset.trwlsave !== undefined) { t.disabled = true; const ok = await saveLink().catch(() => false); if (main.isConnected) redraw(); return toast(ok ? "Im Konto gespeichert" : "Speichern hat nicht geklappt. Bitte nochmals versuchen."); }
        if (t.dataset.tab) { location.hash = TAB_HASH[t.dataset.tab]; }
        else if (t.dataset.scope) { scope = t.dataset.scope; redraw(); }
        else if (t.dataset.more !== undefined) { shown += 20; redraw(); }
        else if (t.dataset.period) { period = t.dataset.period === "netz" ? "netz" : +t.dataset.period; redraw(); calcNet(main); }
      });
      // Live-Teil alle 2 s neu rechnen (ohne die ganze Seite neu aufzubauen), alle 10 s Verspätung und Standorte nachladen
      const liveTick = async (gap) => {
        if (document.hidden || !main.isConnected) return;
        const act = S.trips.filter((t) => isActive(t) && (t.user_id === S.me.id || !t.is_private));
        act.forEach((t) => refreshDelay(t, paintLive, gap));
        // eben angekommen (bis 30 Min.): echte Verspätung holen und speichern, auch wenn die Fahrt nicht mehr live angezeigt wird
        const now = Date.now(), done = S.trips.filter((t) => t.user_id === S.me.id && !t.details?.rt && t.arr && !isActive(t, now) && now > +new Date(t.dep) && now - new Date(t.arr) < 60 * 6e4);
        done.forEach((t) => { refreshDelay(t, () => saveRealDelay(t)); saveRealDelay(t); });
        nummerSuchen();
        if (act.length && Date.now() - locsAt > 14e3) { locsAt = Date.now(); locs = await livePositions().catch(() => []); }
        paintLive();
      };
      // nur ersetzen, was sich geändert hat (kein Flackern, Fortschrittsbalken gleitet)
      let paintAt = 0;
      const paintLive = () => {
        if (!main.isConnected) return; paintAt = Date.now();
        const h = String(liveBlock());
        main.querySelectorAll(".liveblock").forEach((el) => {
          if (el._h === h) return;
          const old = el.querySelector(".prog i")?.style.width, tpl = document.createElement("template"); tpl.innerHTML = h;
          const nu = tpl.content.firstElementChild, bar = nu.querySelector(".prog i");
          if (bar && old) { const w = bar.style.width; bar.style.width = old; requestAnimationFrame(() => { bar.style.width = w; }); }
          nu._h = h; el.replaceWith(nu);
        });
      };
      kick = () => liveTick(); liveTick();
      const wake = () => { if (document.hidden) return; paintLive(); locsAt = 0; liveTick(3e3); }; // Bildschirm wieder an: sofort aktuell
      document.addEventListener("visibilitychange", wake);
      const paintSx = () => { if (!main.isConnected) return; const h = String(sxBlock()); main.querySelectorAll(".sxblock").forEach((el) => { if (el._h === h) return; const tpl = document.createElement("template"); tpl.innerHTML = h; const nu = tpl.content.firstElementChild; nu._h = h; el.replaceWith(nu); }); };
      const sxTick = () => { if (!document.hidden) sxLoad().then(paintSx); };
      paintSx(); sxTick(); const iv3 = setInterval(sxTick, 60e3);
      const iv = setInterval(() => liveTick(), 10000), iv2 = setInterval(() => { if (!document.hidden && Date.now() - paintAt > 1500) paintLive(); }, 2000);
      const off = onOwnPos(() => { if (Date.now() - paintAt > 2e3) paintLive(); }); // eigener GPS-Punkt: bald neu zeichnen
      return () => { document.removeEventListener("visibilitychange", wake); clearInterval(iv); clearInterval(iv2); clearInterval(iv3); off(); kick = () => {}; };
    },
  };
}
