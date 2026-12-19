import { S, visibleTo } from "../store.js";
import { html } from "../lib/util.js";
import { summarize, years, badges, punctuality, DELAY_LIMITS, calendar, CAL_METRICS } from "../lib/stats.js";
import { num, zurichDate } from "../lib/format.js";
import { avatar, bars, topList, emptyBox, icon } from "../ui.js";
import { profileOf, editProfile } from "../profiles.js";
import { following, toggleFollow, followerCount, followingCount } from "../follows.js";
import { tripCard, bindCards } from "./cards.js";
import { installCard, promptInstall } from "../install.js";

let year = "";
const LIM = "komposition-delay-limit";
const limit = () => { const v = +localStorage.getItem(LIM); return DELAY_LIMITS.includes(v) ? v : 5; };
const CALM = "komposition-cal-metric";
const calMetric = () => { const v = localStorage.getItem(CALM); return CAL_METRICS.some((m) => m[0] === v) ? v : "n"; };
const UNIT = { n: (v) => `${v} Fahrt${v === 1 ? "" : "en"}`, km: (v) => `${v} km`, min: (v) => `${v} min` };
function calendarCard(T, year) {
  const m = calMetric(), c = calendar(T, { year, metric: m, today: zurichDate() }), N = c.weeks.length;
  return html`<div class="card"><div class="row"><h3 class="grow">Aktivität${year ? " " + year : ""}</h3><select data-calm aria-label="Anzeige" style="width:auto">${CAL_METRICS.map(([k, l]) => html`<option value="${k}" ${k === m ? "selected" : ""}>${l}</option>`)}</select></div>
    <div class="cal-m" style="--n:${N}">${c.months.map((x) => html`<span style="grid-column:${x.col + 1}">${x.label}</span>`)}</div>
    <div class="cal" style="--n:${N}" role="img" aria-label="Aktivität pro Tag">${c.weeks.map((w) => w.map((d) => d ? html`<i class="l${d.level}" title="${d.date}: ${UNIT[m](d.v)}"></i>` : html`<b></b>`))}</div>
    <div class="mu" style="margin-top:8px">${c.active} aktive Tage · ${UNIT[m](c.total)}</div></div>`;
}
const nf = (v) => String(v).replace(".", ",");
function punctualityCard(T) {
  const p = punctuality(T, limit()), max = Math.max(1, ...p.buckets.map((b) => b.value));
  return html`<div class="card"><div class="row"><h3 class="grow">Pünktlichkeit</h3><label class="mu" for="plim">Verspätet ab</label><select id="plim" data-plim style="width:auto;margin-left:6px">${DELAY_LIMITS.map((m) => html`<option value="${m}" ${m === limit() ? "selected" : ""}>${m} Min.</option>`)}</select></div>
    <div class="row" style="gap:16px;margin-top:8px"><div class="ring" style="--p:${p.score}" role="img" aria-label="${nf(p.score)} Prozent pünktlich"><b>${nf(p.score)} %</b></div><div class="grow mu">${p.n - p.late} von ${p.n} Fahrten pünktlich, ${p.late} mit ${limit()} Min. oder mehr Verspätung.${p.measured ? html`<br>📡 ${p.measured} davon mit echter Ankunft aus den Live-Daten.` : ""}</div></div>
    ${p.buckets.map((b) => html`<div style="margin:8px 0"><div class="row"><span class="grow">${b.label}</span><b>${b.value}</b></div><div class="meter"><i style="width:${Math.round(b.value / max * 100)}%"></i></div></div>`)}
    ${p.lines.length ? html`<h3 style="margin-top:14px">Nach Linie</h3>${p.lines.slice(0, 6).map((o) => html`<div class="row" style="margin:6px 0"><span class="grow ell">${o.name}</span><span class="mu">${o.n} Fahrten · Ø +${nf(o.avg)} min</span><b style="min-width:52px;text-align:right">${nf(o.score)} %</b></div>`)}` : ""}
    ${p.operators.length > 1 ? html`<h3 style="margin-top:14px">Nach Betreiber</h3>${p.operators.slice(0, 6).map((o) => html`<div class="row" style="margin:6px 0"><span class="grow ell">${o.name}</span><span class="mu">${o.n} Fahrten · Ø +${nf(o.avg)} min</span><b style="min-width:52px;text-align:right">${nf(o.score)} %</b></div>`)}` : ""}</div>`;
}

let ptab = "ueb", lastUid = "";
const PTABS = [["ueb", "Übersicht"], ["stat", "Statistik"], ["fahrten", "Fahrten"]];

function head(uid, isMe, name, T, s) {
  return html`<div class="card p-head">
    <div class="p-who">${avatar(name, "lg", uid)}<div class="grow"><h2>${name}</h2>
      <div class="mu">${isMe ? "Das bist du" : `${T.length} öffentliche Fahrten`}${S.followsOk && isMe ? ` · ${followerCount()} Follower · folgt ${followingCount()}` : ""}</div></div></div>
    ${profileOf(uid)?.bio ? html`<p class="p-bio">${profileOf(uid).bio}</p>` : ""}
    ${s.n ? html`<div class="p-big"><div><b>${num(s.km)}</b><span>km</span></div><div><b>${s.n}</b><span>Fahrten</span></div><div><b>${s.points}</b><span>Punkte</span></div></div>` : ""}
    ${s.n && navigator.share ? html`<button class="btn s sm" data-shareprofile aria-label="Profil teilen" style="margin-right:6px">↗ Teilen</button>` : ""}${S.followsOk && !isMe ? html`<button class="btn ${following(uid) ? "s" : ""} sm" data-follow="${uid}">${following(uid) ? "Folge ich ✓" : "Folgen"}</button>` : ""}${isMe && S.profilesOk ? html`<button class="btn s sm" data-editprofile>Profil bearbeiten</button>` : ""}</div>`;
}

function moreNumbers(s, isMe) {
  return html`<div class="kpis">
    <div class="kpi"><b>${num(s.min / 60, 1)}</b><span>Stunden</span></div><div class="kpi"><b>${s.vehicles.length}</b><span>Fahrzeuge</span></div><div class="kpi"><b>${s.stations.length}</b><span>Bahnhöfe</span></div>
    <div class="kpi"><b>${s.delay}</b><span>Min. Verspätung</span></div><div class="kpi"><b>${s.streak}</b><span>Tage am Stück</span></div>${isMe ? html`<div class="kpi"><b>${num(s.price)}</b><span>CHF ausgegeben</span></div>` : html`<div class="kpi"><b>${s.operators.length}</b><span>Betreiber</span></div>`}</div>`;
}

function overview(s, b) {
  return html`${s.longest ? html`<div class="card list"><a class="li tap" href="#/fahrt/${s.longest.id}"><span style="flex:none">🏆 Längste Fahrt</span><b class="val">${num(s.longest.km)} km · ${s.longest.from_station} → ${s.longest.to_station}</b></a>${s.worstDelay?.delay_min ? html`<a class="li tap" href="#/fahrt/${s.worstDelay.id}"><span style="flex:none">🐌 Grösste Verspätung</span><b class="val">+${s.worstDelay.delay_min} min</b></a>` : ""}</div>` : ""}
    <div class="card"><h3>Abzeichen · ${b.filter((x) => x.ok).length} von ${b.length}</h3><div class="badges">${b.map((x) => html`<div class="badge ${x.ok ? "" : "off"}" title="${x.ok ? "Erreicht" : "Noch nicht erreicht"}"><b>${x.icon}</b>${x.name}</div>`)}</div></div>
    <div class="row sec"><span class="grow">Letzte Fahrten</span>${s.trips.length > 3 ? html`<button class="lnk" data-ptab="fahrten">Alle ${s.trips.length} →</button>` : ""}</div>
    ${s.trips.slice(0, 3).map((t) => tripCard(t, { showUser: false }))}`;
}

function statistics(s) {
  return html`${calendarCard(s.trips, year)}
    <div class="card"><h3>km pro Monat${year ? " " + year : ""}</h3>${bars(s.perMonth)}</div>
    <div class="card"><h3>Fahrten pro Wochentag</h3>${bars(s.perDay)}</div>
    ${punctualityCard(s.trips)}
    ${topList("Meistgefahrene Fahrzeuge", s.vehicles, { link: (k) => "#/fahrzeug/" + encodeURIComponent(k) })}${topList("Fahrzeugtypen", s.types)}${topList("Strecken", s.routes)}${topList("Bahnhöfe", s.stations)}${topList("Betreiber", s.operators.map(([k, v]) => [k.replace(/-.*/, ""), v]))}`;
}

const emptyMe = () => html`<div class="card">${emptyBox("🚆", html`<b class="e-t">Noch keine Fahrten</b>Checke beim nächsten Zug ein. Hier siehst du danach deine Kilometer, Punkte, Abzeichen und Statistik.<br><a class="btn sm" style="margin-top:14px" href="#/checkin">Erste Fahrt einchecken</a><br><a class="mu" style="display:inline-block;margin-top:10px" href="#/checkin" data-late>oder eine Fahrt nachtragen</a>`)}</div>`;

export function profileView(uid, isMe) {
  if (uid !== lastUid) { ptab = "ueb"; lastUid = uid; }
  const page = () => {
    const T = visibleTo(uid);
    const name = isMe ? S.name : T[0]?.rider || S.trips.find((t) => t.user_id === uid)?.rider || "Unbekannt";
    if (year && !T.some((t) => t.traveled_on.startsWith(year))) year = "";
    const s = summarize(T, year), Y = years(T), b = badges(T);
    const yearChips = Y.length > 1 ? html`<div class="chips scroll"><button class="chip ${year === "" ? "on" : ""}" data-y="">Gesamt</button>${Y.map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : "";
    if (!T.length) return html`<div class="stack">${isMe ? installCard() : ""}${head(uid, isMe, name, T, s)}${isMe ? emptyMe() : html`<div class="card">${emptyBox("🚆", "Noch keine öffentlichen Fahrten.")}</div>`}</div>`;
    const body = ptab === "stat" ? statistics(s) : ptab === "fahrten" ? s.trips.map((t) => tripCard(t, { showUser: false })) : overview(s, b);
    return html`<div class="p-grid">
      <aside class="stack p-side">${isMe ? installCard() : ""}${head(uid, isMe, name, T, s)}${yearChips}${moreNumbers(s, isMe)}</aside>
      <div class="stack p-main"><div class="seg" role="tablist">${PTABS.map(([k, l]) => html`<button class="${ptab === k ? "on" : ""}" data-ptab="${k}" role="tab" aria-selected="${ptab === k}">${l}</button>`)}</div>
      ${s.n ? body : html`<div class="card">${emptyBox("📅", "In diesem Jahr keine Fahrten.")}</div>`}</div>
    </div>`;
  };
  const redraw = (main) => { main.innerHTML = String(page()); };
  return {
    back: isMe ? null : "#/", title: isMe ? "Ich" : "Profil", keepScroll: true, html: page,
    action: isMe ? html`<a class="ib" href="#/einstellungen" aria-label="Einstellungen" title="Einstellungen">${icon.gear}</a>` : "",
    refresh: redraw,
    mount(main) {
      bindCards(main);
      main.addEventListener("change", (e) => { if (e.target.matches("[data-calm]")) { localStorage.setItem(CALM, e.target.value); redraw(main); } if (e.target.matches("[data-plim]")) { localStorage.setItem(LIM, e.target.value); redraw(main); } });
      main.addEventListener("click", (e) => {
        if (e.target.closest("[data-editprofile]")) return editProfile();
        if (e.target.closest("[data-install]")) return promptInstall();
        if (e.target.closest("[data-shareprofile]")) {
          const T = visibleTo(uid), st = summarize(T, ""), who = isMe ? S.name : T[0]?.rider || "Profil";
          return navigator.share({ title: `${who} auf Komposition`, text: `${who}: ${num(st.km)} km in ${st.n} Fahrten`, url: location.origin + location.pathname + "#/profil/" + uid }).catch(() => {});
        }
        if (e.target.closest("[data-late]")) sessionStorage.setItem("komposition-open-late", "1");
        const fb = e.target.closest("[data-follow]"); if (fb) return toggleFollow(fb.dataset.follow);
        const t = e.target.closest("[data-ptab]"); if (t) { ptab = t.dataset.ptab; redraw(main); main.querySelector(".p-main")?.scrollIntoView({ block: "nearest" }); return; }
        const b = e.target.closest("[data-y]"); if (b) { year = b.dataset.y; redraw(main); }
      });
    },
  };
}
