import { sb } from "../api.js";
import { S, load, mine } from "../store.js";
import { html, uniq } from "../lib/util.js";
import { avatar, emptyBox, sheet, toast, confirmSheet, lineBadge } from "../ui.js";
import { dateDe, hm, num, arrTz } from "../lib/format.js";
import { tripCard, bindCards } from "./cards.js";
import { followingIds } from "../follows.js";
import { isActive, delayOf, progress, nextStop, refreshDelay } from "../live.js";
import { ridesWith, vehicleWord } from "../lib/together.js";

let tab = "feed", scope = "alle", eventFilter = null, period = 30, shown = 20;

function liveBlock() {
  const now = Date.now(), act = S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private));
  if (!act.length) return "";
  const m = act.find((t) => t.user_id === S.me.id);
  const others = act.filter((t) => t !== m);
  return html`${m ? liveCard(m, now) : ""}
    ${others.length ? html`<div class="card"><h3>Gerade unterwegs</h3><div class="list">${others.map((t) => html`<a class="li tap" href="#/fahrt/${t.id}" style="padding:8px 0">${avatar(t.rider, "")}<div class="grow ell"><b>${t.rider}</b><div class="mu ell">${lineBadge(t)} ${t.from_station} → ${t.to_station}</div></div><span class="mu">bis ${hm(+new Date(t.arr) + delayOf(t) * 6e4, arrTz(t))}</span></a>`)}</div></div>` : ""}`;
}
function liveCard(t, now) {
  const dl = delayOf(t), ns = nextStop(t, now);
  const mates = uniq(ridesWith(t, S.trips).map((o) => o.rider));
  return html`<a href="#/fahrt/${t.id}" class="card live" style="display:block"><div class="mu"><span class="pulse"></span>Deine Fahrt läuft</div>
    <div class="row" style="margin-top:6px">${lineBadge(t)}<b class="grow ell">${t.from_station} → ${t.to_station}</b></div>
    <div class="prog"><i style="width:${Math.round(progress(t, now) * 100)}%"></i></div>
    <div class="row mu"><span class="grow">${ns ? html`Nächster Halt <b>${ns.n}</b> ${hm(+new Date(ns.t) + dl * 6e4, ns.z)}` : "Gleich am Ziel"}</span><span>Ankunft ${hm(+new Date(t.arr) + dl * 6e4, arrTz(t))} ${dl > 0 ? html`<b class="bad">+${dl}'</b>` : html`<b class="ok">pünktlich</b>`}</span></div>
    ${mates.length ? html`<div class="mu" style="margin-top:6px">🤝 ${mates.join(", ")} ${mates.length > 1 ? "sitzen" : "sitzt"} im selben ${vehicleWord(t)}</div>` : ""}</a>`;
}

function feedList() {
  let T = S.trips;
  if (scope === "meine") T = mine();
  if (scope === "folge" && S.followsOk) { const f = followingIds(); T = T.filter((t) => t.user_id === S.me.id || f.has(t.user_id)); }
  if (eventFilter) T = T.filter((t) => t.event_id === eventFilter);
  const ev = eventFilter && S.events.find((e) => e.id === eventFilter);
  return html`${ev ? html`<div class="banner" style="margin:0 0 12px;display:flex">📅 ${ev.name}<a class="right" data-clear-ev href="#/" style="text-decoration:underline">Filter löschen</a></div>` : ""}
    <div class="chips" style="margin-bottom:12px"><button class="chip ${scope === "alle" ? "on" : ""}" data-scope="alle">Alle</button><button class="chip ${scope === "meine" ? "on" : ""}" data-scope="meine">Nur meine</button>${S.followsOk ? html`<button class="chip ${scope === "folge" ? "on" : ""}" data-scope="folge">Folge ich</button>` : ""}</div>
    ${!S.loaded ? html`<div class="stack"><div class="skel"></div><div class="skel"></div></div>` :
      T.length ? html`<div class="stack">${T.slice(0, shown).map((t) => tripCard(t))}</div>${T.length > shown ? html`<button class="btn s" data-more style="margin-top:12px">Mehr laden</button>` : ""}` :
        html`<div class="card">${emptyBox("🚆", html`Noch keine Fahrten.<br><a class="btn sm" style="margin-top:12px" href="#/checkin">Jetzt einchecken</a>`)}</div>`}`;
}

function ranking(days) {
  const min = days ? Date.now() - days * 864e5 : 0, m = {};
  S.trips.filter((t) => !t.is_private && +new Date(t.traveled_on) >= min).forEach((t) => {
    const x = m[t.user_id] || (m[t.user_id] = { id: t.user_id, r: t.rider || "?", p: 0, km: 0, n: 0 });
    x.p += t.points || 0; x.km += t.km; x.n++;
  });
  return Object.values(m).sort((a, b) => b.p - a.p);
}

function rankList() {
  const R = ranking(period), top = R[0]?.p || 1;
  return html`<div class="seg" style="margin-bottom:12px">${[[7, "7 Tage"], [30, "30 Tage"], [0, "Ewig"]].map(([v, l]) => html`<button class="${period === v ? "on" : ""}" data-period="${v}">${l}</button>`)}</div>
    <div class="card list">${R.length ? R.map((x, i) => html`<a class="li tap" href="#/profil/${x.id}" style="display:block"><div class="row"><span style="width:28px;font-size:20px">${["🥇", "🥈", "🥉"][i] || i + 1 + "."}</span>${avatar(x.r, "", x.id)}<div class="grow"><b>${x.r}</b><div class="mu">${x.n} Fahrten · ${num(x.km)} km</div></div><b>${x.p} P.</b></div><div class="meter"><i style="width:${Math.round(x.p / top * 100)}%"></i></div></a>`) : emptyBox("🏁", "Noch keine Fahrten in diesem Zeitraum.")}</div>
    <p class="mu">Punkte wie bei Träwelling: voll von 20 min vor Abfahrt bis 10 min nach Ankunft, ein Viertel bis eine Stunde davor oder danach, nachträglich 1 Punkt.</p>`;
}

function eventList() {
  return html`<div class="card list">${S.events.length ? S.events.map((x) => {
    const T = S.trips.filter((t) => t.event_id === x.id);
    return html`<button class="li tap" data-ev="${x.id}"><div class="grow"><b>${x.name}</b><div class="mu">${dateDe(x.starts_on)} – ${dateDe(x.ends_on)} · ${T.length} Fahrten${T.length ? " · " + uniq(T.map((t) => t.rider)).join(", ") : ""}</div></div>${x.user_id === S.me.id ? html`<span data-evdel="${x.id}" class="chip" aria-label="Löschen">✕</span>` : ""}</button>`;
  }) : emptyBox("📅", "Noch keine Events.")}</div>
  <button class="btn" data-newev style="margin-top:12px">Neues Event</button>`;
}

// Rechte Spalte (nur auf dem PC sichtbar): laufende Fahrt, meine letzten 7 Tage, Rangliste kurz
function sideBlock() {
  const wk = mine().filter((t) => +new Date(t.traveled_on) >= Date.now() - 7 * 864e5);
  const R = ranking(30).slice(0, 5);
  return html`${liveBlock()}
    <div class="card"><h3>Meine letzten 7 Tage</h3><div class="kpis"><div class="kpi"><b>${wk.length}</b><span>Fahrten</span></div><div class="kpi"><b>${num(wk.reduce((n, t) => n + t.km, 0))}</b><span>km</span></div><div class="kpi"><b>${wk.reduce((n, t) => n + (t.points || 0), 0)}</b><span>Punkte</span></div></div></div>
    <div class="card"><h3>Rangliste · 30 Tage</h3>${R.length ? R.map((x, i) => html`<a class="rank" href="#/profil/${x.id}"><span style="width:24px">${["🥇", "🥈", "🥉"][i] || i + 1 + "."}</span>${avatar(x.r, "", x.id)}<b class="grow ell">${x.r}</b><b>${x.p} P.</b></a>`) : html`<div class="mu">Noch keine Fahrten.</div>`}<a class="mu" href="#/rangliste">Ganze Rangliste →</a></div>`;
}

const TAB_HASH = { feed: "#/", rang: "#/rangliste", ev: "#/events" };

export function feedView(initial = "feed") {
  tab = initial;
  // Auf dem PC steht die laufende Fahrt rechts; auf dem Handy oben im Feed (m-only)
  const body = () => tab === "feed" ? html`<div class="m-only stack">${liveBlock()}</div>${feedList()}` : tab === "rang" ? rankList() : eventList();
  const page = () => html`<div class="cols"><div class="colmain"><div class="seg m-seg" style="margin-bottom:12px">${[["feed", "Feed"], ["rang", "Rangliste"], ["ev", "Events"]].map(([k, l]) => html`<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`)}</div><div class="stack" id="fb">${body()}</div></div>
    ${tab === "feed" ? html`<aside class="side stack">${sideBlock()}</aside>` : ""}</div>`;
  return {
    title: { feed: "Feed", rang: "Rangliste", ev: "Events" }[initial], html: () => page(),
    refresh(main) { main.innerHTML = String(page()); if (tab === "feed") pokeLive(() => { if (main.isConnected && tab === "feed") main.innerHTML = String(page()); }); },
    mount(main) {
      bindCards(main);
      const redraw = () => { main.innerHTML = String(page()); };
      main.addEventListener("click", async (e) => {
        const t = e.target.closest("button,[data-clear-ev]");
        if (!t) return;
        if (t.dataset.tab) { location.hash = TAB_HASH[t.dataset.tab]; }
        else if (t.dataset.scope) { scope = t.dataset.scope; redraw(); }
        else if (t.dataset.more !== undefined) { shown += 20; redraw(); }
        else if (t.dataset.period) { period = +t.dataset.period; redraw(); }
        else if (t.dataset.clearEv !== undefined) { e.preventDefault(); eventFilter = null; redraw(); }
        else if (e.target.closest("[data-evdel]")) {
          e.stopPropagation(); const id = +e.target.closest("[data-evdel]").dataset.evdel;
          if (await confirmSheet("Event löschen?", "Die Fahrten bleiben erhalten, verlieren aber die Zuordnung.", "Löschen")) {
            const { error } = await sb.from("events").delete().eq("id", id); if (error) toast(error.message); await load();
          }
        } else if (t.dataset.ev) { eventFilter = +t.dataset.ev; scope = "alle"; if (location.hash === "#/" || location.hash === "") { tab = "feed"; redraw(); } else location.hash = "#/"; }
        else if (t.dataset.newev !== undefined) newEvent();
      });
      pokeLive(() => { if (main.isConnected && tab === "feed") redraw(); });
      const iv = setInterval(() => { if (tab === "feed" && !document.hidden && main.isConnected) { main.innerHTML = String(page()); pokeLive(() => { if (main.isConnected && tab === "feed") redraw(); }); } }, 30000);
      return () => clearInterval(iv);
    },
  };
}

function pokeLive(redraw) {
  const m = mine().find((t) => isActive(t));
  if (m) refreshDelay(m, redraw);
}

function newEvent() {
  const today = new Date().toLocaleDateString("sv");
  const s = sheet(html`<h3>Neues Event</h3><form><label class="f">Name</label><input name="n" maxlength="100" placeholder="z. B. Lehrlingsausflug" required>
    <label class="f">Von</label><input name="a" type="date" value="${today}" required><label class="f">Bis</label><input name="b" type="date" value="${today}" required>
    <button class="btn" style="margin-top:14px">Erstellen</button></form>`);
  s.el.querySelector("form").onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    if (f.get("b") < f.get("a")) return toast("«Bis» liegt vor «Von».");
    const { error } = await sb.from("events").insert({ name: f.get("n").trim(), starts_on: f.get("a"), ends_on: f.get("b") });
    if (error) return toast(error.message);
    s.close(); await load();
  };
}
