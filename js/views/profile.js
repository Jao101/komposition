import { S, visibleTo, mine } from "../store.js";
import { html, count } from "../lib/util.js";
import { summarize, years, badges, punctuality, DELAY_LIMITS, calendar, CAL_METRICS, lineKey } from "../lib/stats.js";
import { num, zurichDate, dateDe } from "../lib/format.js";
import { avatar, bars, emptyBox, icon, ic } from "../ui.js";
import { profileOf, editProfile, inviteFriend } from "../profiles.js";
import { following, toggleFollow, followerCount, followingCount } from "../follows.js";
import { tripCard, bindCards } from "./cards.js";
import { installCard, promptInstall } from "../install.js";
import { reviewYear } from "../lib/review.js";
import { albumOf } from "../lib/album.js";
import { pct } from "../lib/netz.js";
import { lastStand, standOf } from "../netz.js";
import { myAbos } from "../fares.js";
import { hasAbo } from "../lib/fares.js";
import { worthOf, francs } from "../lib/worth.js";
import { known, fillPrices, retryFailed, quotaSpent } from "../worth.js";
import { ticketOf, ticketName } from "../lib/tickets.js";
import { editManyTickets } from "../ticketpick.js";
import { myPasses, passCard, editPass, assignPass } from "../passes.js";
import { spent, money } from "../lib/passes.js";
import { aboCard, bindAbos } from "../abocard.js";

let year = "";
const LIM = "komposition-delay-limit";
const limit = () => { const v = +localStorage.getItem(LIM); return DELAY_LIMITS.includes(v) ? v : 5; };
const CALM = "komposition-cal-metric";
const calMetric = () => { const v = localStorage.getItem(CALM); return CAL_METRICS.some((m) => m[0] === v) ? v : "n"; };
const UNIT = { n: (v) => `${v} Fahrt${v === 1 ? "" : "en"}`, km: (v) => `${v} km`, min: (v) => `${v} Min.` };
function calendarCard(T, year) {
  const m = calMetric(), c = calendar(T, { year, metric: m, today: zurichDate() }), N = c.weeks.length;
  return html`<div class="card"><div class="row"><h3 class="grow">Aktivität${year ? " " + year : ""}</h3><select data-calm aria-label="Anzeige" style="width:auto">${CAL_METRICS.map(([k, l]) => html`<option value="${k}" ${k === m ? "selected" : ""}>${l}</option>`)}</select></div>
    <div class="cal-m" style="--n:${N}">${c.months.map((x) => html`<span style="grid-column:${x.col + 1}">${x.label}</span>`)}</div>
    <div class="cal" style="--n:${N}" role="img" aria-label="Aktivität pro Tag">${c.weeks.map((w) => w.map((d) => d ? html`<i class="l${d.level}" title="${d.date}: ${UNIT[m](d.v)}"></i>` : html`<b></b>`))}</div>
    <div class="mu" style="margin-top:8px">${c.active} aktive Tage · ${UNIT[m](c.total)}</div></div>`;
}
const nf = (v) => String(v); // Schweizer Schreibweise: Punkt
function punctualityCard(T) {
  const p = punctuality(T, limit()), max = Math.max(1, ...p.buckets.map((b) => b.value));
  return html`<div class="card"><div class="row" style="flex-wrap:wrap;gap:4px 8px"><h3 style="white-space:nowrap;flex:1 0 auto">Pünktlichkeit</h3><span class="row" style="gap:6px;flex:none"><label class="mu" for="plim">Verspätet ab</label><select id="plim" data-plim style="width:auto">${DELAY_LIMITS.map((m) => html`<option value="${m}" ${m === limit() ? "selected" : ""}>${m} Min.</option>`)}</select></span></div>
    <div class="row" style="gap:16px;margin-top:8px"><div class="ring" style="--p:${p.score}" role="img" aria-label="${nf(p.score)} Prozent pünktlich"><b>${nf(p.score)} %</b></div><div class="grow mu">${p.n - p.late} von ${p.n} ${p.n === 1 ? "Fahrt" : "Fahrten"} pünktlich, ${p.late} mit ${limit()} Min. oder mehr Verspätung.${p.measured ? html`<br>${p.measured} davon mit echter Ankunft aus den Live-Daten.` : ""}</div></div>
    ${p.buckets.map((b) => html`<div style="margin:8px 0"><div class="row"><span class="grow">${b.label}</span><b>${b.value}</b></div><div class="meter"><i style="width:${Math.round(b.value / max * 100)}%"></i></div></div>`)}
    ${p.lines.length ? html`<h3 style="margin-top:14px">Nach Linie</h3>${p.lines.slice(0, 6).map((o) => html`<div class="row" style="margin:6px 0"><span class="grow ell">${o.name}</span><span class="mu">${o.n} ${o.n === 1 ? "Fahrt" : "Fahrten"} · Ø +${nf(o.avg)} min</span><b style="min-width:52px;text-align:right">${nf(o.score)} %</b></div>`)}` : ""}
    ${p.operators.length > 1 ? html`<h3 style="margin-top:14px">Nach Betreiber</h3>${p.operators.slice(0, 6).map((o) => html`<div class="row" style="margin:6px 0"><span class="grow ell">${o.name}</span><span class="mu">${o.n} ${o.n === 1 ? "Fahrt" : "Fahrten"} · Ø +${nf(o.avg)} min</span><b style="min-width:52px;text-align:right">${nf(o.score)} %</b></div>`)}` : ""}</div>`;
}

let ptab = "ueb", lastUid = "";
const PTABS = [["ueb", "Übersicht"], ["stat", "Statistik"], ["fahrten", "Fahrten"]];

function head(uid, isMe, name, T, s) {
  return html`<div class="card p-head">
    <div class="p-who">${avatar(name, "lg", uid)}<div class="grow"><h2>${name}</h2>
      <div class="mu">${isMe ? "Das bist du" : `${T.length} ${T.length === 1 ? "öffentliche Fahrt" : "öffentliche Fahrten"}`}${S.followsOk && isMe ? ` · ${followerCount()} Follower · folgt ${followingCount()}` : ""}</div></div></div>
    ${profileOf(uid)?.bio ? html`<p class="p-bio">${profileOf(uid).bio}</p>` : ""}
    ${s.n ? html`<div class="p-big"><div><b>${num(s.km)}</b><span>km</span></div><div><b>${s.n}</b><span>Fahrten</span></div><div><b>${s.points}</b><span>Punkte</span></div></div>` : ""}
    ${s.n && navigator.share ? html`<button class="btn s sm" data-shareprofile aria-label="Profil teilen" style="margin-right:6px">Teilen</button>` : ""}${S.followsOk && !isMe ? html`<button class="btn ${following(uid) ? "s" : ""} sm" data-follow="${uid}">${following(uid) ? "Folge ich ✓" : "Folgen"}</button>` : ""}${isMe && S.profilesOk ? html`<button class="btn s sm" data-editprofile>Profil bearbeiten</button>` : ""}${isMe ? html`<button class="btn s sm" data-invitef style="margin-left:6px">Einladen</button>` : ""}</div>`;
}

// Zahl mit richtiger Einzahl/Mehrzahl: «1 Fahrt», «3 Fahrten»
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

function moreNumbers(s, isMe) {
  const k = (v, unit, label) => html`<div class="kpi"><b>${v}${unit ? html`<small> ${unit}</small>` : ""}</b><span>${label}</span></div>`;
  return html`<div class="kpis">
    ${k(num(s.min / 60, 1), "h", "Unterwegs")}${k(num(s.vehicles.length), "", s.vehicles.length === 1 ? "Fahrzeug" : "Fahrzeuge")}${k(num(s.stations.length), "", s.stations.length === 1 ? "Bahnhof" : "Bahnhöfe")}
    ${k(num(s.delay), "Min.", "Verspätung total")}${k(num(s.streak), s.streak === 1 ? "Tag" : "Tage", "Längste Serie")}${isMe ? k(num(s.price + spent(myPasses(), year)), "CHF", ["Ausgegeben", ...["EUR", "GBP"].map((c) => [spent(myPasses(), year, c), c]).filter(([x]) => x).map(([x, c]) => `+ ${money(x, c)}`)].join(" ")) : k(num(s.operators.length), "", "Betreiber")}</div>`;
}

// Eingeklappte Teile (Abschnitte, «Alle Abzeichen») und aufgeklappte Toplisten bleiben beim Neuzeichnen so, wie man sie gelassen hat
const secOpen = new Map(), allRows = new Set();
const isOpen = (id, def) => (secOpen.has(id) ? secOpen.get(id) : def);
const section = (id, title, body, def) => html`<details class="psec" data-sec="${id}" ${isOpen(id, def) ? "open" : ""}><summary>${title}</summary><div class="stack">${body}</div></details>`;

/** Abzeichen, das man am ehesten als nächstes erreicht (grösster Anteil geschafft). */
function nextGoal(b) {
  return b.filter((x) => !x.ok && x.need).sort((p, q) => q.have / q.need - p.have / p.need)[0] || null;
}

const badge = (x) => html`<div class="badge ${x.ok ? "" : "off"}" title="${x.ok ? "Erreicht" : x.need ? `${x.have} von ${x.need}` : "Noch nicht erreicht"}">${icon[x.icon]}${x.name}</div>`;

// Jahresrückblick: gewähltes Jahr, sonst im Dezember/Januar das passende Jahr
function reviewCard(uid, isMe, T) {
  const y = year || reviewYear();
  if (!y || !T.some((t) => t.traveled_on.startsWith(y))) return "";
  return html`<a class="li tap rv-cta" href="#/rueckblick/${y}${isMe ? "" : "/" + uid}"><div class="grow"><b>${isMe ? "Dein" : "Das"} Jahr ${y}</b><div class="mu">Jahresrückblick ansehen</div></div><span class="chev">›</span></a>`;
}

// «Schweiz freifahren»: Prozentzahl vom letzten Öffnen der Seite (das Netz wird hier nicht extra geladen)
function netzCard(uid, isMe) {
  const p = lastStand(uid)?.part;
  return html`<a class="li tap nz-cta" href="#/netz${isMe ? "" : "/" + uid}"><div class="grow"><b>Schweiz freifahren</b><div class="mu">${p != null ? `${pct(p, 1)} vom Bahnnetz gefahren` : isMe ? "Wie viel vom Bahnnetz bist du schon gefahren?" : "Gefahrene Strecken im Bahnnetz"}</div></div><span class="chev">›</span></a>`;
}

function overview(s, b, rv = "") {
  const got = b.filter((x) => x.ok), open = b.filter((x) => !x.ok), next = nextGoal(b), L = s.longest, W = s.worstDelay;
  return html`${rv}${L ? html`<div class="card list">
      <a class="li tap p-hl" href="#/fahrt/${L.id}"><div class="grow"><div class="mu">Längste Fahrt</div><b>${L.from_station} → ${L.to_station}</b><div class="mu">${num(L.km)} km · ${dateDe(L.traveled_on)}</div></div><span class="chev">›</span></a>
      ${W?.delay_min ? html`<a class="li tap p-hl" href="#/fahrt/${W.id}"><div class="grow"><div class="mu">Grösste Verspätung</div><b>+${W.delay_min}'</b><div class="mu">${W.from_station} → ${W.to_station} · ${dateDe(W.traveled_on)}</div></div><span class="chev">›</span></a>` : ""}</div>` : ""}
    <div class="card"><h3>Abzeichen · ${got.length} von ${b.length}</h3>
      ${got.length ? html`<div class="badges">${got.map(badge)}</div>` : html`<p class="mu" style="margin:0">Noch keine Abzeichen.</p>`}
      ${next ? html`<div class="p-next"><div class="mu">Nächstes Ziel</div><div class="row">${ic(next.icon)}<b class="grow">${next.name}</b><span class="mu">${num(next.have)}/${num(next.need)}</span></div><div class="pbar" role="img" aria-label="${next.have} von ${next.need}"><i style="width:${Math.round(next.have / next.need * 100)}%"></i></div></div>` : ""}
      ${open.length ? html`<details class="more" data-sec="badges" ${isOpen("badges", false) ? "open" : ""}><summary>Alle Abzeichen</summary><div class="badges">${open.map(badge)}</div></details>` : ""}</div>
    <div class="row sec"><span class="grow">Letzte Fahrten</span>${s.trips.length > 3 ? html`<button class="lnk" data-ptab="fahrten">Alle ${s.trips.length} →</button>` : ""}</div>
    ${s.trips.slice(0, 3).map((t) => tripCard(t, { showUser: false }))}`;
}

/** Topliste: 5 Einträge, der Rest über «Alle zeigen». */
function rank(key, title, list, link) {
  if (!list.length) return "";
  const all = allRows.has(key), max = list[0][1];
  return html`<div class="card" data-rank="${key}"><h3>${title}</h3>${(all ? list : list.slice(0, 5)).map(([k, v]) => html`<div class="p-rk"><div class="row"><span class="grow ell">${link ? html`<a href="${link(k)}">${k}</a>` : k}</span><b>${plural(v, "Fahrt", "Fahrten")}</b></div><div class="meter"><i style="width:${Math.round(v / max * 100)}%"></i></div></div>`)}
    ${list.length > 5 ? html`<button class="lnk p-all" data-allk="${key}" aria-expanded="${String(all)}">${all ? "Weniger zeigen" : `Alle ${list.length} zeigen`}</button>` : ""}</div>`;
}

function statistics(s, isMe) {
  const y = year ? " " + year : "";
  return html`${section("ueb", "Überblick" + y, html`${moreNumbers(s, isMe)}${punctualityCard(s.trips)}<div class="card"><h3>km pro Monat${y}</h3>${bars(s.perMonth)}</div>`, true)}
    ${section("kal", "Kalender", html`${calendarCard(s.trips, year)}<div class="card"><h3>Fahrten pro Wochentag</h3>${bars(s.perDay)}</div>`, true)}
    ${section("rang", "Ranglisten", html`${rank("fz", "Fahrzeuge", s.vehicles, (k) => "#/fahrzeug/" + encodeURIComponent(k))}${rank("typ", "Fahrzeugtypen", s.types)}${rank("str", "Strecken", s.routes)}${rank("bhf", "Bahnhöfe", s.stations)}${rank("evu", "Betreiber", count(s.trips.map((t) => String(t.operator || "").replace(/-.*/, "")).filter(Boolean)))}${rank("lin", "Linien", count(s.trips.map(lineKey).filter(Boolean)))}`, false)}`;
}

const emptyMe = () => html`<div class="card">${emptyBox(html`<b class="e-t">Noch keine Fahrten</b>Checke beim nächsten Zug ein. Hier siehst du danach deine Kilometer, Punkte, Abzeichen und Statistik.<br><a class="btn sm" style="margin-top:14px" href="#/checkin">Erste Fahrt einchecken</a><br><a class="mu" style="display:inline-block;margin-top:10px" href="#/checkin" data-late>oder eine Fahrt nachtragen</a><br><a class="mu" style="display:inline-block;margin-top:6px;text-decoration:underline" href="#/umzug">Schon bei Träwelling oder Viaduct? Fahrten übernehmen</a>`)}</div>`;

// ---------- Wert der Fahrten: Was hätten sie ohne Abo gekostet? ----------
let worthOn = false, worthState = ""; // worthOn: ohne Abo erst auf Tipp rechnen; worthState: "" | "run" | "err"
const aboName = (a) => (a.ga ? "Dein GA hat" : a.ht && !a.night && !a.routes.length ? "Dein Halbtax hat" : a.night && !a.ht && !a.routes.length ? "Dein GA Night hat" : a.routes.length === 1 && !a.ht && !a.night ? "Dein Strecken-Abo hat" : "Deine Abos haben");
function worthBox(T) {
  const a = myAbos(), tick = T.some(ticketOf), abo = hasAbo(a) || tick, w = worthOf(T, a, known, myPasses()), when = year ? ` ${year}` : "";
  if (!T.length) return "";
  if (!abo && !worthOn && !w.trips) return html`<div class="card p-worth" data-worth><b>Was hätten deine Fahrten gekostet?</b><p class="mu">Rechnet den Preis aller deiner Fahrten als Einzelbillette aus.</p><button class="btn s sm" data-worthgo>Ausrechnen</button> ${html`<button class="btn s sm" data-manytickets>Billette zuordnen</button>`}</div>`;
  const left = w.todo.length, saved = Math.max(0, w.full - w.pay), assign = html`<button class="btn s sm" data-manytickets>Billette zuordnen</button>`;
  return html`<div class="card p-worth" data-worth>
    ${w.trips ? html`<div class="mu">${abo ? `${tick ? "Deine Abos und Billette haben" : aboName(a)} dir${when}${left ? " bisher" : ""} gespart` : `Deine Fahrten${when} als Einzelbillette`}</div><div class="p-chf">CHF ${francs(abo ? saved : w.full)}</div>
      <p class="mu">${abo ? `Ohne Abo: CHF ${francs(w.full)}${w.pay ? ` · bezahlt: CHF ${francs(w.pay)}` : ""}` : `Mit Halbtax: CHF ${francs(w.half)}`}</p>` : html`<b>Preise deiner Fahrten</b>`}
    <p class="mu">${w.trips} von ${w.total} Fahrten gerechnet${left ? "" : w.none ? ` · ${w.none} ohne Preis (zum Beispiel Ausland)` : ""}${w.open ? ` · bei ${w.open} fehlt dein bezahlter Preis (Tageskarte, Sparbillett)` : ""}${w.pass ? ` · ${w.pass} mit eigenem Billett oder Pass, siehe unten` : ""}</p>
    ${w.by.length > 1 || (w.by[0]?.[0]) ? html`<div class="p-by">${w.by.map(([k, n, x]) => html`<div class="row"><span class="grow ell">${k ? ticketName(k) : hasAbo(a) ? "Wie meine Abos" : "Ohne Angabe"}</span><span class="mu">${plural(n, "Fahrt", "Fahrten")} · CHF ${francs(Math.max(0, x))} gespart</span></div>`)}</div>` : ""}
    ${left ? (worthState === "run" ? html`<div class="pbar" role="img" aria-label="${w.trips} von ${w.total}"><i style="width:${Math.round((w.trips + w.none) / w.total * 100)}%"></i></div><p class="mu">Wird ausgerechnet. Du kannst die App normal weiter benützen, auf anderen Seiten macht es Pause.</p>`
      : html`<p class="mu">${worthState === "err" ? "Der Preis-Dienst antwortet gerade nicht. " : ""}${left} ${left === 1 ? "Strecke fehlt" : "Strecken fehlen"} noch.${quotaSpent() ? " Für heute sind genug Preise geholt, morgen geht es weiter." : ""}</p>${quotaSpent() ? "" : html`<button class="btn s sm" data-worthgo>Weiter rechnen</button>`}`) : ""}
    ${assign}
    <details class="more" data-sec="worth" ${isOpen("worth", false) ? "open" : ""}><summary>So wird gerechnet</summary><p class="mu">Heutige Preise für eine erwachsene Person, ${a.kl}. Klasse. Direkte Umstiege zählen als ein Billett. Häufige Strecken kommen zuerst dran. Ist bei einer Fahrt ein Billett gewählt, gilt dieses, sonst gelten deine Abos. Mit einem Abo der 2. Klasse in der 1. Klasse gefahren: Es zählt der Klassenwechsel, mit GA oder Halbtax zum halben Preis, einzeln pro Strecke gerechnet. Nicht berücksichtigt: Kaufpreis des Abos, Tageskarten und Sparbillette. Quelle: opentransportdata.swiss über transport.opendata.ch.</p></details></div>`;
}

export function profileView(uid, isMe) {
  if (uid !== lastUid) { ptab = "ueb"; lastUid = uid; }
  const page = () => {
    const T = visibleTo(uid);
    const name = isMe ? S.name : T[0]?.rider || S.trips.find((t) => t.user_id === uid)?.rider || "Unbekannt";
    if (year && !T.some((t) => t.traveled_on.startsWith(year))) year = "";
    const s = summarize(T, year), Y = years(T), b = badges(T, lastStand(uid), albumOf(T));
    const yearChips = Y.length > 1 ? html`<div class="chips scroll"><button class="chip ${year === "" ? "on" : ""}" data-y="">Gesamt</button>${Y.map((y) => html`<button class="chip ${year === y ? "on" : ""}" data-y="${y}">${y}</button>`)}</div>` : "";
    if (!T.length) return html`<div class="stack">${isMe ? installCard() : ""}${head(uid, isMe, name, T, s)}${isMe ? emptyMe() : html`<div class="card">${emptyBox("Noch keine öffentlichen Fahrten.")}</div>`}</div>`;
    const body = ptab === "stat" ? statistics(s, isMe) : ptab === "fahrten" ? html`${s.trips.slice(0, shownT).map((t) => tripCard(t, { showUser: false }))}${s.trips.length > shownT ? html`<button class="btn s" data-moret>Mehr laden (${s.trips.length - shownT})</button>` : ""}` : overview(s, b, html`${isMe ? html`${aboCard()}${worthBox(s.trips)}${passCard()}` : ""}<div class="card list">${reviewCard(uid, isMe, T)}${netzCard(uid, isMe)}</div>`);
    return html`<div class="p-grid">
      <aside class="stack p-side">${isMe ? installCard() : ""}${head(uid, isMe, name, T, s)}${yearChips}</aside>
      <div class="stack p-main"><div class="seg" role="tablist">${PTABS.map(([k, l]) => html`<button class="${ptab === k ? "on" : ""}" data-ptab="${k}" role="tab" aria-selected="${String(ptab === k)}">${l}</button>`)}</div>
      ${s.n ? body : html`<div class="card">${emptyBox("In diesem Jahr keine Fahrten.")}</div>`}</div>
    </div>`;
  };
  let shownT = 30;
  const redraw = (main) => { main.innerHTML = String(page()); };
  // «Schweiz freifahren» im Hintergrund rechnen: Prozentzahl und Abzeichen, neu zeichnen nur bei einer Änderung
  async function netz(main) {
    if (!visibleTo(uid).length) return;
    const old = JSON.stringify(lastStand(uid)); await standOf(uid).catch(() => {});
    if (main.isConnected && !gone && JSON.stringify(lastStand(uid)) !== old) redraw(main);
  }
  let gone = false;
  let mineRuns = false;
  // Fehlende Preise holen, solange die Seite offen ist; nur die Karte neu zeichnen
  async function worth(main) {
    if (!isMe || gone || mineRuns || !(hasAbo(myAbos()) || worthOn || mine().some(ticketOf))) return;
    if (worthState === "run") return void setTimeout(() => worth(main), 1500); // eine frühere Seite hört gerade erst auf
    const list = () => summarize(visibleTo(uid), year).trips, todo = () => worthOf(list(), myAbos(), known, myPasses()).todo;
    if (!todo().length || quotaSpent()) return;
    const show = () => { const el = main.querySelector("[data-worth]"); if (el) el.outerHTML = String(worthBox(list())); };
    worthState = "run"; mineRuns = true; show();
    const ok = await fillPrices(todo, show, () => !gone && main.isConnected);
    mineRuns = false; worthState = ok || gone ? "" : "err"; if (!gone) show();
  }
  return {
    back: isMe ? null : "#/", title: isMe ? "Ich" : "Profil", keepScroll: true, html: page,
    action: isMe ? html`<a class="ib" href="#/einstellungen" aria-label="Einstellungen" title="Einstellungen">${icon.gear}</a>` : "",
    refresh(main) { if (!main.querySelector(".pl-raf input:focus")) redraw(main); netz(main); worth(main); },
    mount(main) {
      netz(main); worth(main);
      bindAbos(main, () => { redraw(main); worth(main); });
      bindCards(main);
      // «toggle» steigt nicht auf: in der Erfassungsphase mithören
      main.addEventListener("toggle", (e) => { const d = e.target; if (d.matches?.("details[data-sec]")) secOpen.set(d.dataset.sec, d.open); }, true);
      main.addEventListener("change", (e) => { if (e.target.matches("[data-calm]")) { localStorage.setItem(CALM, e.target.value); redraw(main); } if (e.target.matches("[data-plim]")) { localStorage.setItem(LIM, e.target.value); redraw(main); } });
      main.addEventListener("click", (e) => {
        if (e.target.closest("[data-passadd]")) return editPass();
        const pe = e.target.closest("[data-passedit]"); if (pe) return editPass(+pe.dataset.passedit);
        const pf = e.target.closest("[data-passfit]"); if (pf) { const p = myPasses().find((x) => x.id === +pf.dataset.passfit); return p && assignPass(p); }
        if (e.target.closest("[data-manytickets]")) return editManyTickets(year);
        if (e.target.closest("[data-worthgo]")) { worthOn = true; retryFailed(); return worth(main); }
        if (e.target.closest("[data-editprofile]")) return editProfile();
        if (e.target.closest("[data-invitef]")) return inviteFriend();
        if (e.target.closest("[data-install]")) return promptInstall();
        if (e.target.closest("[data-shareprofile]")) {
          const T = visibleTo(uid), st = summarize(T, ""), who = isMe ? S.name : T[0]?.rider || "Profil";
          return navigator.share({ title: `${who} auf Komposition`, text: `${who}: ${num(st.km)} km in ${st.n} ${st.n === 1 ? "Fahrt" : "Fahrten"}`, url: location.origin + location.pathname + "#/profil/" + uid }).catch(() => {});
        }
        if (e.target.closest("[data-late]")) sessionStorage.setItem("komposition-open-late", "1");
        const fb = e.target.closest("[data-follow]"); if (fb) return toggleFollow(fb.dataset.follow);
        if (e.target.closest("[data-moret]")) { shownT += 50; const y = scrollY; redraw(main); window.scrollTo(0, y); return; }
        const t = e.target.closest("[data-ptab]"); if (t) { ptab = t.dataset.ptab; redraw(main); main.querySelector(".p-main")?.scrollIntoView({ block: "nearest" }); return; }
        const b = e.target.closest("[data-y]"); if (b) { year = b.dataset.y; redraw(main); worth(main); return; }
        const r = e.target.closest("[data-allk]"); if (r) { const k = r.dataset.allk; allRows.has(k) ? allRows.delete(k) : allRows.add(k); redraw(main); main.querySelector(`[data-allk="${k}"]`)?.focus({ preventScroll: true }); }
      });
      return () => { gone = true; };
    },
  };
}
