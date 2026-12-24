// Live-Seite einer laufenden Fahrt, wie ein Display im Zug: oben Uhr, nächster Halt, Ankunft.
// Darunter nur, was gerade wichtig ist (Ausfall, Anschluss knapp, Störung), dann Reiter: Halte, Karte, Wagen, Anschluss, Meldungen.
// Ohne eigene Wahl zeigt der Reiter, was zur Phase passt: vor der Abfahrt Wagen, kurz vor dem Ziel Anschluss, sonst Halte.
// Läuft flüssig: Uhr, Balken, Kilometer, Countdown und Karte jede Sekunde (Zug gleitet), eigenes GPS bei jedem Punkt,
// Standorte der anderen in Echtzeit, Live-Daten (Verspätung, Gleis) alle 30 s. Bildschirm bleibt an.
import { S, tripById } from "../store.js";
import { html, esc, count } from "../lib/util.js";
import { hm, arrTz, localInput, lineNo } from "../lib/format.js";
import { searchStations, stationboard, formation } from "../api.js";
import { coachLayout, coachOf, sectorOrder, sectorBand, sectorSpan, trainParts, fzStops } from "../lib/coaches.js";
import { trainStrip, stripLegend, stripSummary, clsText } from "./formation.js";
import { connectionsAt, CONN_TEXT, nextTrip, connStatus, needMin, needTrip, walkTo } from "../lib/connections.js";
import { umData, umLoad } from "../umsteig.js";
import { lineBadge, emptyBox, ic, icon, anAb } from "../ui.js";
import { isActive, progressOf, refreshDelay, liveStops, liveInfo, saveRealDelay, liveChecked } from "../live.js";
import { livePositions, ownPos, onOwnPos, subscribeLive, speedOf } from "../locshare.js";
import { keepAwake } from "../wakelock.js";
import { makeMap, lineOf, leaflet, glide } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { swapText } from "../motion.js";
import { ruheStart, ruheStop, ruheRest, ruheCard, ruheKnopf, ruheSenden } from "../laufruhe.js";
import { typeFor } from "../lib/types.js";
import { sameStop } from "../lib/types.js";
import { ridesWith } from "../lib/together.js";
import { sxForTrip } from "../lib/sx.js";
import { sxNow, sxLoad } from "../sx.js";
import { accessAt, accRows, secList, accShort } from "../lib/access.js";
import { accData, accLoad } from "../access.js";
import { planCard } from "./plan.js";
import { exitCard } from "./exitcard.js";
import { activePlan } from "../lib/plans.js";
import { myPlans } from "../plans.js";

// Zugänge am Perron (Treppe, Lift, Rolltreppe, Rampe) für einen Halt und ein Gleis.
// Mit Wagenreihung: bei wenigen Sektoren auch die Wagen, und ob der eigene Wagen dort hält.
export function accBlock(stop, track, L = [], mine = null) {
  const a = accessAt(accData(), stop, track); if (!a) return "";
  const rows = accRows(a), W = L.filter((c) => c.kind !== "lok" && c.nr);
  const near = (r) => mine && mine.sectors.some((s) => r.sec.includes(s));
  return html`<div class="lv-acc"><div class="lv-sm">Zugänge auf Gleis ${track}${stop.n ? ` in ${stop.n}` : ""}</div>
    ${rows.map((r) => {
      const w = r.sec.length <= 2 ? [...new Set(W.filter((c) => c.sectors.some((s) => r.sec.includes(s))).map((c) => c.nr))].slice(0, 4) : [];
      return html`<div class="lv-acc1"><b>${r.name}</b> <span>Sektor ${secList(r.sec)}${w.length ? html` <span class="mu">· Wagen ${w.join(", ")}</span>` : ""}</span>${near(r) ? html` <span class="ok">✓ bei deinem Wagen</span>` : ""}</div>`;
    })}
    <div class="mu lv-accsrc">Zugänge: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, Sektoren: SBB · kann unvollständig sein</div></div>`;
}

// Uhr in der Zeitzone der Strecke (wie alle anderen Zeiten; im Ausland die dortige Ortszeit)
let clockTz = "Europe/Zurich";
const clock = () => { try { return new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: clockTz }); } catch { return new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" }); } };
const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };
// Countdown zum nächsten Halt: unter 10 Min. sekundengenau
export const countdown = (ms, now) => {
  if (!Number.isFinite(ms)) return "";
  const s = Math.round((ms - now) / 1e3);
  if (s <= 0) return "jetzt";
  if (s >= 600) return inMin(ms, now);
  return `in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** want: Reiter aus der Adresse (#/live/12/conn), z. B. vom Knopf einer Mitteilung. */
export function liveView(id, want) {
  let locs = [], locsAt = 0, map = null, layer = null, fitted = false, lineKey = "", trainM = null, gpsM = null;
  const spd = new Map(); // Tempo der anderen aus ihren letzten zwei Standorten (Echtzeit)
  // Anschlüsse am Ziel (nur eigene Fahrt): Abfahrtstafel ab der echten Ankunft, alle 2 Min. neu
  let connAll = false, conn = { board: null, at: 0, st: null, busy: false, arr: 0 };
  async function loadConn(x, arr) {
    if (conn.busy || (Date.now() - conn.at < 12e4 && Math.abs(arr - conn.arr) < 3 * 6e4)) return false;
    conn.busy = true; conn.at = Date.now(); conn.arr = arr;
    try {
      await umLoad();
      const w = walkTo(umData(), x.to_station); // Bus- oder Tramhaltestelle: Züge am Bahnhof daneben
      conn.walk = w; conn.st ||= w ? { id: w.id, name: w.name } : (await searchStations(x.to_station))[0] || null;
      if (conn.st) conn.board = await stationboard(conn.st.id, localInput(arr - 2 * 6e4, conn.st.tz || arrTz(x) || "Europe/Zurich"), "train", conn.st.tz || "");
    } catch { /* offline: alte Liste bleibt */ } finally { conn.busy = false; }
    return true;
  }
  // Gewählter Anschluss (eingecheckte Folgefahrt) mit echter Umsteigezeit
  const myConn = (x, arr, track) => {
    const n = nextTrip(x, S.trips, umData()); if (!n?.dep) return null;
    const r0 = liveStops[n.id]?.[0], d = Math.max(0, r0?.d ?? 0), dep = Date.parse(n.dep) + d * 6e4;
    const plan = Math.floor((Date.parse(n.dep) - Date.parse(x.arr)) / 6e4), buf = Math.floor((dep - arr) / 6e4), need = needTrip(umData(), x, n, track, r0?.pl);
    return { n, d, dep, buf, need, pl: r0?.pl || null, plChg: r0?.pl && r0?.plPlan && r0.pl !== r0.plPlan ? r0.plPlan : null, s: liveInfo[n.id]?.cancelled ? "weg" : connStatus(buf, Number.isFinite(plan) ? plan : 5, need), cancelled: !!liveInfo[n.id]?.cancelled };
  };
  const myConnCard = (x, c) => html`<a class="card lv-conn lv-my cn-${c.s}" href="#/fahrt/${c.n.id}"><h3>Dein Anschluss</h3>
    <div class="row" style="gap:10px">${lineBadge(c.n)}<div class="grow ell"><b>nach ${c.n.to_station}</b><div class="mu">${c.pl ? html`Gleis ${c.pl}${c.plChg ? html` <s>${c.plChg}</s>` : ""} · ` : ""}${c.cancelled ? "fällt aus" : c.buf < 0 ? "fährt vor deiner Ankunft" : `${c.buf} Min. zum Umsteigen${c.s !== "ok" ? `, üblich sind ${c.need}` : ""}`}</div></div>
    <div class="right"><b>${hm(c.dep, arrTz(x))}</b>${c.d > 0 ? html` <span class="bad">+${c.d}'</span>` : ""}<div class="cn-tag">${c.s === "ok" ? "sicher" : CONN_TEXT[c.s]}</div></div></div></a>`;
  // Anschlüsse am Ziel: { sum, body } oder null
  const connInfo = (x, arr, now, track) => {
    if (!conn.board) return conn.st === null && conn.at ? null : { sum: html`<span class="mu">Wird geladen…</span>`, body: html`<div class="mu">Wird geladen…</div>` };
    const w = conn.walk, at = w ? w.name : x.to_station;
    const usual = count(S.trips.filter((o) => o.user_id === x.user_id && o.id !== x.id && o.from_station === at && o.to_station !== x.from_station).map((o) => o.to_station)).map(([n]) => n).slice(0, 5);
    const L = connectionsAt(conn.board, { arr, train: w ? "" : x.train, now, usual, data: umData(), station: at, track, walk: w?.min }), z = arrTz(x);
    if (!L.length) return null;
    const favs = L.filter((c) => c.fav).slice(0, 3), others = L.filter((c) => !favs.includes(c)), safe = others.map((c, i) => (c.state === "ok" ? i + 1 : 0)).filter(Boolean),
      shown = connAll ? others : others.slice(0, Math.max(8, safe[2] || safe.at(-1) || 0)); // mindestens 8, und so weit, dass drei sicher erreichbare dabei sind
    const good = L.filter((c) => c.state === "ok"), nx = favs.find((c) => c.state === "ok") || good[0];
    const row = (c) => html`<button class="li tap cn-${c.state}" data-cn="${c.key}">
      ${lineBadge({ category: c.j.category, line: c.j.number && !/^\d{3,}$/.test(c.j.number) ? c.j.number : "" })}<div class="grow ell"><b>${c.j.to}</b><div class="mu${c.same ? "" : " ell"}">Gleis ${c.j.stop.platform || "–"} · ${c.buf} Min. Zeit${c.same ? " · gleicher Perron" : ""}${c.fav && c.fav !== c.j.to ? ` · hält in ${c.fav}` : ""}</div></div>
      <div class="right"><b>${hm(c.j.stop.departure, z)}</b>${c.j.stop.delay > 0 ? html` <span class="bad">+${c.j.stop.delay}'</span>` : ""}<div class="cn-tag">${CONN_TEXT[c.state]}</div></div></button>`;
    const sum = nx ? html`${good.length} erreichbar · <span class="mu">${nx.j.to} ${hm(nx.j.stop.departure, z)}</span>` : html`<span class="bad">keiner sicher erreichbar</span>`;
    return { sum, body: html`<div class="mu" style="margin-bottom:4px">${w ? html`Züge ab ${at}, etwa ${w.min} Min. zu Fuss von deiner Haltestelle.` : html`Ab ${at}. Umsteigen dauert hier etwa ${needMin(umData(), at)} Min.${needMin(umData(), at) > 2 ? ", am gleichen Perron 2" : ""}.`}</div>${favs.length ? html`<div class="sec">Deine Strecken</div><div class="list">${favs.map(row)}</div>${shown.length ? html`<div class="sec">Weitere</div>` : ""}` : ""}<div class="list">${shown.map(row)}</div>
      ${others.length > shown.length ? html`<button class="btn q sm" data-cnall>${others.length - shown.length} weitere anzeigen</button>` : ""}
      <div class="mu" style="margin-top:6px">Tippen zum Einchecken.</div>` };
  };
  // Wagenreihung (Formationsdaten, einmal pro Seite): wo hält mein Wagen?
  let fz = { raw: null, state: "idle", sel: null, car: null };
  async function loadFz(x) {
    const f = x.details?.fz; if (!f || fz.state !== "idle") return false;
    fz.state = "busy";
    try { fz.raw = (await formation({ evu: f.evu, date: f.date, train: f.no })).raw; fz.state = "ok"; } catch { fz.state = "fail"; }
    return true;
  }
  // Perron-Ansicht: Sektor-Band über dem Zug, Wagen nach Länge, Symbole, Halt wählbar, Wagen antippen für Details
  const carDetail = (c, stop) => {
    const L = [c.seats1 && `${c.seats1} Plätze 1. Klasse`, c.seats2 && `${c.seats2} Plätze 2. Klasse`, c.bikes > 0 ? `${c.bikes} Velohaken` : c.bikes && "Velo-Plätze", c.wheelchair && "Rollstuhlplätze",
      c.family && "Familienzone", c.business && "Businesszone", c.lowFloor && "Niederflur-Einstieg (Kinderwagen)", c.restaurant && "Speisewagen", c.gapBefore && "kein Durchgang zum Nachbarwagen",
      c.to && (sameStop({ name: c.to }, { n: stop.n }) ? "endet hier" : `fährt bis ${c.to}`)].filter(Boolean);
    return html`<div class="pf-detail"><b>${c.nr ? `Wagen ${c.nr}` : clsText(c)}</b> · ${c.nr ? clsText(c) + " · " : ""}Sektor ${c.sector || "?"}${c.closed ? html` · <span class="bad">geschlossen</span>` : ""}
      ${L.length ? html`<ul>${L.map((v) => html`<li>${v}</li>`)}</ul>` : html`<div class="mu">Keine weiteren Angaben.</div>`}</div>`;
  };
  // Gleis laut Wagenreihung an einem Halt (oder leer)
  const fzTrack = (x, i) => { const s = x.stops?.[i]; if (fz.state !== "ok" || !s) return ""; return coachLayout(fz.raw, { n: s.n }).find((c) => c.track)?.track || ""; };
  // Wagen und Sektor: { sum: Kurzinfo für die Kopfzeile, body: Inhalt } oder null
  const fzInfo = (x, p) => {
    if (fz.state !== "ok") return null;
    const S0 = x.stops || [], last = S0.length - 1, avail = fzStops(fz.raw, S0); if (!avail.length) return null;
    const auto = p.status === "before" ? 0 : last;
    let si = fz.sel ?? auto; if (!avail.some((a) => a.i === si)) si = avail.some((a) => a.i === auto) ? auto : avail[0].i;
    const stop = S0[si], dest = S0[last];
    const L = sectorOrder(coachLayout(fz.raw, { n: stop.n }, { dest: si < last ? { n: dest.n } : null }));
    const mine = coachOf(L, x.details?.wagon, x.details?.wpos), parts = trainParts(L), band = sectorBand(L), track = L.find((c) => c.track)?.track;
    const reach = si < last ? L.filter((c) => c.kind !== "lok" && c.reaches) : [], short = si < last && reach.length && L.some((c) => c.kind !== "lok" && c.reaches === false);
    const off = si < last ? L.filter((c) => c.kind !== "lok" && c.endsHere) : [], sel = L.find((c) => c.pos === fz.car) || null;
    const first = L.filter((c) => c.cls === "1" || c.cls === "1/2");
    const chipName = (a) => (a.i === 0 ? `Einstieg ${a.n}` : a.i === last ? `Ziel ${a.n}` : a.n);
    const where = si === 0 ? "beim Einstieg" : si === last ? "am Ziel" : `in ${stop.n}`;
    const myName = (c) => (c.nr ? `Wagen ${c.nr}` : `${c.pos}. Fahrzeug`), mySec = (c) => sectorSpan([c]) || "?";
    const sum = mine ? html`${mine.reaches === false && si < last ? ic("warn") : ""}${myName(mine)} · <b>Sektor ${mySec(mine)}</b> <span class="mu">${where}</span>`
      : first.length ? html`1. Klasse: Sektor ${sectorSpan(first)} <span class="mu">${where}</span>` : html`<span class="mu">${where}</span>`;
    const info = stripSummary(L);
    // Aufbau wie beim Einchecken: Halt wählen, gross dein Wagen, Warnungen nur wenn nötig, Kurzinfo pro Sektor, Zugteile, Leiste, Legende
    const body = html`
      ${avail.length > 1 ? html`<div class="pf-stops">${avail.map((a) => html`<button class="chip ${a.i === si ? "on" : ""}" data-fzs="${a.i}" aria-pressed="${String(a.i === si)}">${chipName(a)}</button>`)}</div>` : html`<div class="mu">${chipName({ i: si, n: stop.n })}</div>`}
      ${mine ? html`<div class="lv-fzbig">${myName(mine)} · <b>Sektor ${mySec(mine)}</b>${track ? html` <span class="mu">· Gleis ${track}</span>` : ""}</div>`
        : x.details?.wagon ? html`<div class="mu">Wagen ${x.details.wagon} ist hier nicht in der Reihung.${track ? ` Gleis ${track}.` : ""}</div>` : track ? html`<div class="mu">Gleis ${track}</div>` : ""}
      ${mine && mine.reaches === false ? html`<div class="pf-warn">Dein Wagen fährt nur bis ${mine.to || "vor dein Ziel"}. Für ${dest.n} in Sektor ${sectorSpan(reach)} einsteigen.</div>`
        : !mine && short ? html`<div class="pf-warn">Nicht alle Wagen fahren bis ${dest.n}: Sektor <b>${sectorSpan(reach)}</b> nehmen.</div>` : ""}
      ${off.length ? html`<div class="pf-warn">Endet hier: Sektor ${sectorSpan(off)}, nicht einsteigen</div>` : ""}
      ${accBlock(stop, track || p.platforms?.[si], L, mine)}
      ${info.length ? html`<div class="fz-sum">${info.map((v) => html`<span>${v}</span>`)}</div>` : ""}
      ${parts.length ? html`<div class="pf-parts">${parts.map((g) => html`<div><b>Sektor ${g.span || "?"}</b> → ${g.to}</div>`)}</div>` : ""}
      ${trainStrip(L, band, { mine, sel, isShort: (c) => si < last && (c.reaches === false || c.endsHere) })}
      ${stripLegend(L, mine)}
      ${sel ? carDetail(sel, stop) : ""}
      <div class="mu" style="margin-top:4px;font-size:12px">laut Plan, kann abweichen · Wagen antippen für Details</div>`;
    return { sum, body };
  };
  const connList = () => { // gleiche Rechnung wie in connInfo
    const x = t(); if (!x || !conn.board) return [];
    const p = progressOf(x, Date.now(), gpsOf(x));
    return connectionsAt(conn.board, { arr: p.eta.at(-1), train: conn.walk ? "" : x.train, data: umData(), station: conn.walk?.name || x.to_station, track: p.platforms.at(-1), walk: conn.walk?.min });
  };
  const t = () => tripById(id);
  const gpsOf = (x) => {
    const r = (x.user_id === S.me.id && ownPos()?.trip_id === x.id && ownPos()) || locs.find((l) => l.trip_id === x.id);
    return r ? { lat: r.lat, lon: r.lon, acc: r.acc, at: Date.parse(r.updated_at), v: r.v ?? spd.get(r.user_id)?.v, r } : null;
  };
  // Reiter: eigene Wahl gilt, solange man auf der Seite ist; sonst je nach Phase
  let tab = null, shownTab = "stops", pastOpen = false;
  const TAB_KEY = "komp-lv-tab";
  try { if (want) sessionStorage.setItem(TAB_KEY + id, want); tab = want || sessionStorage.getItem(TAB_KEY + id) || null; } catch { tab = want || null; }
  // Phase: vor der Abfahrt, unterwegs, kurz vor dem Ziel (15 Min.), angekommen
  const phaseOf = (p, arr, now) => (p.status === "before" ? "before" : p.status === "arrived" ? "arrived" : arr - now <= 15 * 6e4 ? "soon" : "run");
  const staleOf = (x, p, now) => {
    const gps = gpsOf(x), lc = liveChecked(x.id);
    const ages = [p.src === "gps" && gps ? now - gps.at : 0, lc ? now - lc : 0].filter((a) => a > 6e4);
    return ages.length ? `Daten veraltet (vor ${Math.max(1, Math.round(Math.max(...ages) / 6e4))} Min.)` : "";
  };
  // Halt, auf den der Countdown zählt: der nächste, ausser er fällt aus (dann der nächste, an dem der Zug hält)
  const target = (p) => {
    if (p.status === "before") return 0;
    if (!p.gone[p.next]) return p.next;
    const k = p.gone.findIndex((g, i) => i > p.next && !g);
    return k > 0 ? k : p.next;
  };
  // Werte, die sich jede Sekunde ändern (werden ohne Neuaufbau direkt gesetzt)
  const dyn = (x, p, now) => {
    const S0 = x.stops || [], before = p.status === "before", arr = p.eta.at(-1), gps = gpsOf(x), nEta = p.eta[target(p)];
    const v = p.src === "gps" && gps?.v != null && now - gps.at < 6e4 ? Math.round(gps.v * 3.6) : null;
    return {
      in: p.status === "arrived" ? "" : countdown(nEta, now),
      km: `${p.status === "running" ? p.km.toFixed(1) : Math.round(p.km)} von ${Math.round(p.total)} km`,
      left: p.status === "arrived" ? "–" : inMin(arr, now).replace("in ", ""),
      fresh: v != null ? `${v} km/h` : "",
      stale: staleOf(x, p, now), ruhe: ruheRest(),
      bar: `${(p.f * 100).toFixed(1)}%`, key: `${p.status}|${p.next}|${p.src}|${S0.length}|${phaseOf(p, arr, now)}`,
    };
  };

  // Liefert die Teile der Seite: { top, mid, rest, foot }. Jeder Teil wird nur neu aufgebaut, wenn er sich ändert; die Karte bleibt stehen.
  function body() {
    const x = t(), now = Date.now();
    if (!x) return { top: html`<div class="card">${emptyBox("Fahrt nicht gefunden. Vielleicht wird sie noch geladen.")}</div>`, mid: "", rest: "", foot: "" };
    const S0 = x.stops || [], gps = gpsOf(x), p = progressOf(x, now, gps), arr = p.eta.at(-1), last = S0.length - 1;
    const dArr = Math.round((arr - +new Date(x.arr)) / 6e4) || 0, z = (i) => S0[i]?.z || (i === last ? arrTz(x) : undefined);
    const before = p.status === "before", nI = before ? 0 : p.next, ns = S0[nI], tI = target(p), nEta = p.eta[tI], nPl = p.platforms[tI], nChg = nPl && p.platformPlan[tI] && p.platformPlan[tI] !== nPl;
    const own = x.user_id === S.me.id, running = isActive(x, now), phase = phaseOf(p, arr, now);
    clockTz = z(nI) || arrTz(x) || "Europe/Zurich";
    const mates = ridesWith(x, S.trips).map((o) => o.rider), D = dyn(x, p, now);
    const late = dArr > 0 ? html`<b class="lv-late">+${dArr}'</b>` : html`<b class="lv-ok">pünktlich</b>`;
    const head = html`<div class="lv-top"><div class="row">${lineBadge(x)}<div class="grow ell"><div class="lv-sm">${own ? "Deine Fahrt" : x.rider}</div><b class="ell">nach ${x.to_station}</b></div>
      <div class="lv-hr"><div class="lv-clock" id="lvclock">${clock()}</div><a class="lv-det" href="#/fahrt/${x.id}">Fahrt-Details ›</a></div></div>`;
    // Fällt der nächste Halt aus: Name durchgestrichen, Hinweis direkt darunter, und wo der Zug als Nächstes hält
    const gone = !before && p.gone[nI];
    const big = p.status === "arrived"
      ? html`<div class="lv-next"><div class="lv-sm">Angekommen</div><div class="lv-name">${x.to_station}</div><div>${hm(arr, arrTz(x))}</div></div>`
      : html`<div class="lv-next"><div class="lv-sm">${before ? `Abfahrt ab ${S0[0]?.n || x.from_station}` : "Nächster Halt"}</div>
          <div class="lv-name ${gone ? "gone" : ""}">${before ? hm(nEta, z(0)) : ns?.n || x.to_station}</div>
          ${gone ? html`<div class="lv-alert">Zug hält nicht in ${ns?.n}</div>` : ""}
          <div class="row lv-when">${gone && tI !== nI ? html`<span>Danach <b>${S0[tI].n}</b></span>` : ""}${!before && Number.isFinite(nEta) && (!gone || tI !== nI) ? html`<span>${hm(nEta, z(tI))}</span>` : ""}<b class="lv-in" data-dyn="in">${D.in}</b>${nPl && (!gone || tI !== nI) ? html`<span class="lv-pl ${nChg ? "chg" : ""}">Gleis ${nPl}${nChg ? html` <s>${p.platformPlan[tI]}</s>` : ""}</span>` : ""}</div></div>`;
    const top = html`${head}${big}
      <div class="lv-prog"><i id="lvbar" style="width:${D.bar}"></i></div>
      <div class="row lv-sm" style="margin-top:4px"><span class="grow" data-dyn="km">${D.km}</span><span>${p.src === "gps" ? "Position aus GPS" : "geschätzt aus Fahrplan"}</span></div>
      <div class="lv-dest">${p.status === "arrived" ? html`Angekommen ${hm(arr, arrTz(x))} ${late}` : html`Ziel <b>${x.to_station}</b> ${hm(arr, arrTz(x))} ${late} · noch <b data-dyn="left">${D.left}</b>`}</div>
      ${mates.length ? html`<div class="lv-sm lv-mates">mit ${mates.join(", ")}</div>` : ""}
      <div class="lv-sm lv-fresh"><span data-dyn="fresh">${D.fresh}</span><span class="lv-stale" data-dyn="stale">${D.stale}</span></div></div>`;

    // Darunter nur, was jetzt wichtig ist; alles andere in Reitern
    const banners = html`${p.info?.cancelled ? html`<div class="banner bad">Dieser Zug fällt aus. Prüfe deine Verbindung.</div>` : ""}
      ${!running && p.status !== "arrived" && !before ? html`<div class="banner warn">Diese Fahrt läuft gerade nicht.</div>` : ""}`;
    // Meldungen zum Zug (Fahrplandienst) und Störungen auf der Strecke (SIRI-SX), ohne Doppelte, ohne Lifte unterwegs
    const sxs = p.status !== "arrived" ? sxForTrip(sxNow(Math.max(Date.now(), Date.parse(x.dep) || 0)), x, lineNo(x)) : [];
    const M = [...(p.info?.situations || []).map((m) => ({ t: m.summary, d: m.detail })), ...sxs.map((m) => ({ t: m.title, d: [m.consequence, m.duration].filter(Boolean).join(" ") || m.text, lift: m.lift }))]
      .filter((m, i, a) => m.t && a.findIndex((o) => o.t === m.t) === i);
    const bigM = M.filter((m) => !m.lift);
    const F = p.status !== "arrived" ? fzInfo(x, p) : null;
    const c = own && p.status !== "arrived" ? myConn(x, arr, p.platforms[last]) : null, near = arr - now < 90 * 6e4;
    const I = own && p.status !== "arrived" && near && (!c || c.s !== "ok") ? connInfo(x, arr, now, p.platforms[last]) : null;
    // Kurz vor dem Ziel: wo sind Treppe und Lift am Ankunftsgleis?
    const dTrack = F ? fzTrack(x, last) || p.platforms[last] : p.platforms[last], dAcc = phase === "soon" && S0[last] ? accessAt(accData(), S0[last], dTrack) : null;
    const hints = [
      c && c.s !== "ok" ? html`<button class="lv-hint ${c.s}" data-tab="conn">${ic("warn")}<span class="grow">Anschluss nach ${c.n.to_station}: <b>${c.cancelled ? "fällt aus" : CONN_TEXT[c.s]}</b>${c.buf >= 0 && !c.cancelled ? ` (${c.buf} Min.)` : ""}</span><span class="mu">›</span></button>` : "",
      dAcc ? html`<button class="lv-hint acc" data-tab="${F ? "fz" : "stops"}"><span class="grow">Am Ziel, Gleis ${dTrack}: <b>${accShort(dAcc)}</b></span>${F ? html`<span class="mu">›</span>` : ""}</button>` : "",
      bigM.length ? html`<button class="lv-hint" data-tab="msg">${ic("warn")}<span class="grow"><b>${bigM[0].t}</b>${bigM.length > 1 ? html` <span class="mu">und ${bigM.length - 1} weitere</span>` : ""}</span><span class="mu">›</span></button>` : "",
    ].filter(Boolean);
    const mid = html`${banners}${hints}`;

    // Reiter (nur die, die etwas zeigen)
    const T = [["stops", "Halte"], ["map", "Karte"], F && ["fz", "Wagen"], (c || I) && ["conn", c ? "Anschluss" : "Anschlüsse"], M.length && ["msg", `Meldungen ${M.length}`]].filter(Boolean);
    const auto = phase === "before" && F ? "fz" : phase === "soon" && (c || I) ? "conn" : "stops";
    const cur = T.some(([k]) => k === tab) ? tab : auto;
    shownTab = cur;
    const tabs = html`<div class="seg lv-tabs" role="tablist">${T.map(([k, l]) => html`<button role="tab" class="${k === cur ? "on" : ""}" aria-selected="${String(k === cur)}" data-tab="${k}">${l}</button>`)}</div>`;

    // Halte: vorbeigefahrene bis auf den letzten einklappen
    const nPast = p.status === "running" && p.next >= 3 ? p.next - 1 : 0, hidePast = nPast > 0 && !pastOpen; // erst ab zwei früheren Halten
    const stopsSum = p.status === "arrived" || before ? `${S0.length} Halte` : p.next < last ? `noch ${last - p.next} bis zum Ziel` : "Ziel ist der nächste Halt";
    const rows = () => html`<div class="mu lv-psum">${stopsSum}</div>${nPast > 0 ? html`<button class="lv-past" data-past aria-expanded="${String(!hidePast)}">${hidePast ? (nPast === 1 ? "1 früheren Halt anzeigen" : `${nPast} frühere Halte anzeigen`) : "Frühere Halte ausblenden"}</button>` : ""}<div class="lv-stops">${S0.map((s, i) => {
      const passed = p.status === "arrived" || (!before && i < p.next), here = !before && p.status !== "arrived" && i === p.next;
      const plan = i === 0 && x.dep ? +new Date(x.dep) : i === last && x.arr ? +new Date(x.arr) : s.t ? +new Date(s.t) : NaN, d = Number.isFinite(plan) ? Math.round((p.eta[i] - plan) / 6e4) : 0, ab = i && i < last && p.stops[i].ab ? +new Date(p.stops[i].ab) : null;
      return html`${here ? html`<div class="lv-here">▶ ${p.src === "gps" ? "Du bist hier" : "Zug ungefähr hier"}</div>` : ""}<div class="lv-s ${passed ? "done" : ""} ${here ? "cur" : ""}"${hidePast && i < nPast ? " hidden" : ""}>
        <span class="lv-t">${i ? anAb(Number.isFinite(plan) ? plan : null, ab, z(i), { ran: d > 0 ? p.eta[i] : 0, rab: ab && p.etd[i] - ab >= 6e4 ? p.etd[i] : 0 }) : anAb(null, Number.isFinite(plan) ? plan : null, z(0), { rab: d > 0 ? p.eta[0] : 0 })}</span>
        <span class="lv-dot"></span><b class="grow ${p.gone[i] ? "gone" : ""}">${s.n}${p.gone[i] ? html` <span class="lv-gone">fällt aus</span>` : ""}</b>${p.platforms[i] && !p.gone[i] ? (p.platformPlan[i] && p.platformPlan[i] !== p.platforms[i] ? html`<span class="bad" title="Gleisänderung">Gl. ${p.platforms[i]} <s class="mu">${p.platformPlan[i]}</s></span>` : html`<span class="mu">Gl. ${p.platforms[i]}</span>`) : ""}</div>`;
    })}</div>`;
    const pane = cur === "stops" ? html`<div class="card lv-pane lv-halte">${rows()}</div>`
      : cur === "fz" ? html`<div class="card lv-pane lv-fz"><div class="lv-psum">${F.sum}</div>${F.body}</div>`
        : cur === "conn" ? html`<div class="stack lv-conn">${c ? myConnCard(x, c) : ""}${I ? html`<div class="card lv-pane lv-alt"><h3>${c ? "Alternativen" : "Anschlüsse"}</h3>${I.body}</div>` : ""}</div>`
          : cur === "msg" ? html`<div class="card lv-pane lv-msg">${M.map((m) => html`<div class="lv-m1"><b>${m.lift ? ic("lift") : ""}${m.t}</b>${m.d ? html`<div class="mu">${m.d}</div>` : ""}</div>`)}${sxs.length ? html`<a class="mu" href="#/stoerungen" style="display:block;margin-top:8px;font-size:13px">Alle Störungen ›</a>` : ""}</div>`
            : "";
    const rest = html`${tabs}${pane}`;

    // Weiterfahrt: neue Fahrt einchecken, beim eigenen Zug auch «Weiter ab Ziel» (Umsteigen)
    // Gespeicherte Reise: nächster Zug ab diesem Ziel gleich hier einchecken
    const nx = own && activePlan(myPlans(), now), planHere = nx && sameStop({ name: nx.leg.from.n }, { n: x.to_station });
    const ruhe = own && infoOf(x).route === "rail"; // Versuch: Laufruhe messen (nur für ein Konto, siehe laufruhe.js)
    const foot = html`${ruhe ? ruheCard(x, (t) => typeFor(t.vehicle_numbers || [], t.operator) || t.vehicle_type) : ""}${own ? exitCard(x) : ""}${planHere ? planCard(now) : ""}<div class="lv-acts">${ruhe && running ? ruheKnopf() : ""}${own ? html`${walkTo(umData(), x.to_station) ? html`<button class="btn s" data-cont="zug">Weiter mit dem Zug ab ${walkTo(umData(), x.to_station).name}</button>` : ""}<button class="btn s" data-cont>Weiter ab ${x.to_station}</button>` : html`<a class="btn s" href="#/checkin" data-newck>＋ Neue Fahrt einchecken</a>`}</div>`;
    return { top, mid, rest, foot };
  }

  function drawMap(main) {
    const x = t(), el = main.querySelector("#lvmap");
    if (!x || !el || !window.L || !el.offsetHeight) return; // eingeklappt: nichts zeichnen (beim Aufklappen geht es weiter)
    if (!map) { map = makeMap(el); layer = L.layerGroup().addTo(map); fitted = false; lineKey = ""; trainM = gpsM = null; }
    const line = lineOf(x), m = infoOf(x), gps = gpsOf(x), p = progressOf(x, Date.now(), gps), own = x.user_id === S.me.id ? " own" : "";
    // Strecke und Halte nur neu zeichnen, wenn sie sich ändern; Zug und Standort gleiten weiter
    const key = `${line.length}|${line[0]}|${line.at(-1)}|${(x.stops || []).length}|${m.color}`;
    if (key !== lineKey) {
      lineKey = key; layer.clearLayers();
      if (line.length > 1) L.polyline(line, { color: m.color, weight: 4, opacity: .8, dashArray: m.dash }).addTo(layer);
      (x.stops || []).filter((s) => s.c).forEach((s) => L.circleMarker(s.c, { radius: 3.5, color: m.color, fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(esc(s.n)).addTo(layer));
    }
    if (p.point && !trainM) trainM = L.marker(p.point, { icon: L.divIcon({ className: "livepin" + own, html: `<span>${icon[m.icon]}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }), title: "Zug" }).addTo(map);
    else if (p.point) glide(trainM, p.point);
    else if (trainM) { trainM.remove(); trainM = null; }
    if (gps && !gpsM) gpsM = L.marker([gps.lat, gps.lon], { icon: L.divIcon({ className: "personpin" + own, html: `<span>${icon.user}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }), title: "Standort", zIndexOffset: 500 }).addTo(map);
    else if (gps) glide(gpsM, [gps.lat, gps.lon]);
    else if (gpsM) { gpsM.remove(); gpsM = null; }
    // Karte folgt dem Zug; zu Beginn ganze Strecke zeigen
    if (!fitted && line.length > 1) { map.fitBounds(L.latLngBounds(line), { padding: [20, 20], animate: false }); fitted = true; }
    else if (p.point && !map.getBounds().pad(-0.15).contains(p.point)) map.panTo(p.point);
  }

  return {
    back: "#/", title: "Live", keepScroll: true, busy: () => true,
    html: () => {
      const P = body();
      return html`<div class="stack lv"><div id="lvtop" class="stack">${P.top}</div><div id="lvmid" class="stack">${P.mid}</div><div id="lvrest" class="stack">${P.rest}</div>
        <div class="card lv-mapc" ${shownTab === "map" ? "" : "hidden"} style="padding:0;overflow:hidden"><div id="lvmap" class="map" style="height:320px;border-radius:0"></div><div class="lv-sm mu lv-msrc" data-dyn="src"></div></div>
        <div id="lvfoot">${P.foot}</div></div>`;
    },
    refresh(main) { paint(main); },
    mount(main) {
      let stop = false;
      const paint0 = () => paint(main);
      // Neu aufbauen nur, wenn sich mehr als die Sekundenwerte geändert hat (sonst flackert nichts)
      const norm = (h) => h.replace(/(data-dyn="\w+"[^>]*>)[^<]*/g, "$1").replace(/id="lvbar" style="[^"]*"/, "").replace(/(id="lvclock">)[^<]*/, "$1");
      const last = { top: "", mid: "", rest: "", foot: "" };
      let lastKey = "";
      paint = (m) => {
        const el = { top: m.querySelector("#lvtop"), mid: m.querySelector("#lvmid"), rest: m.querySelector("#lvrest"), foot: m.querySelector("#lvfoot") };
        if (!el.top || !el.mid || !el.rest || !el.foot) return;
        const P = body();
        for (const k of ["top", "mid", "rest", "foot"]) {
          const h = String(P[k]).trim(), n = norm(h);
          if (n === last[k]) continue;
          last[k] = n;
          const box = el[k];
          if (k === "top") { // Balken gleitet weiter statt zu springen
            const w = box.querySelector("#lvbar")?.style.width, was = box.querySelector(".lv-name")?.textContent; box.innerHTML = h; const nm = box.querySelector(".lv-name"), bar = box.querySelector("#lvbar");
            if (bar && w) { const nw = bar.style.width; bar.style.width = w; requestAnimationFrame(() => { bar.style.width = nw; }); }
            if (was && nm && nm.textContent !== was) swapText(nm); // neuer nächster Halt
          } else if (k === "rest") { // Perron-Ansicht: Scroll-Position behalten, sonst eigener Wagen in die Mitte
            const w0 = box.querySelector(".pf-wrap")?.scrollLeft; box.innerHTML = h;
            const w = box.querySelector(".pf-wrap"), me = w?.querySelector(".pf-car.me");
            if (w && w0 != null) w.scrollLeft = w0;
            else if (w && me) w.scrollLeft = me.offsetLeft - w.clientWidth / 2 + me.offsetWidth / 2;
          } else box.innerHTML = h;
        }
        const mc = m.querySelector(".lv-mapc");
        if (mc && mc.hidden !== (shownTab !== "map")) { mc.hidden = shownTab !== "map"; if (!mc.hidden && window.L) { map?.invalidateSize(); drawMap(m); } }
        fast(m);
      };
      // jede Sekunde: nur die Zahlen, den Balken und die Karte
      const fast = (m) => {
        const x = t(); if (!x) return;
        const now = Date.now(), p = progressOf(x, now, gpsOf(x)), D = dyn(x, p, now);
        if (lastKey && D.key !== lastKey) { lastKey = D.key; return paint(m); } // neuer Halt, angekommen …: ganz neu
        lastKey = D.key;
        D.src = p.src === "gps" ? "GPS" : "geschätzt";
        m.querySelectorAll("[data-dyn]").forEach((el) => { const v = D[el.dataset.dyn]; if (v != null && el.textContent !== v) el.textContent = v; });
        const bar = m.querySelector("#lvbar"); if (bar && bar.style.width !== D.bar) bar.style.width = D.bar;
        const c = m.querySelector("#lvclock"); if (c) { const v = clock(); if (c.textContent !== v) c.textContent = v; }
        if (window.L) drawMap(m); // legt die Karte auch an, falls die Fahrt beim Öffnen noch nicht geladen war
      };
      if (window.L) drawMap(main); else leaflet().then(() => !stop && drawMap(main), () => {});
      const tick = async () => {
        const x = t(); if (stop || document.hidden || !x) return;
        keepAwake(isActive(x));
        refreshDelay(x, paint0, 3e4); saveRealDelay(x); ruheSenden().then((ok) => ok && !stop && paint0());
        const p = progressOf(x, Date.now(), gpsOf(x)), arr = p.eta.at(-1);
        loadFz(x).then((ch) => ch && !stop && paint0());
        umLoad().then((ch) => ch && !stop && paint0());
        accLoad().then((ch) => ch && !stop && paint0());
        const nx = x.user_id === S.me.id && nextTrip(x, S.trips, umData()); if (nx) refreshDelay(nx, paint0, 3e4); // Live-Daten des Anschlusses
        if (x.user_id === S.me.id && p.status !== "arrived" && arr - Date.now() < 90 * 6e4) loadConn(x, arr).then((ch) => ch && !stop && paint0());
        if (Date.now() - locsAt > 3e4) { locsAt = Date.now(); locs = await livePositions().catch(() => locs); } // Echtzeit unten; das hier nur zur Sicherheit
        if (!stop) paint0();
      };
      main.addEventListener("click", (e) => {
        const fs = e.target.closest("[data-fzs]"), car = e.target.closest("[data-car]"), tb = e.target.closest("[data-tab]");
        if (tb) {
          tab = tb.dataset.tab; try { sessionStorage.setItem(TAB_KEY + id, tab); } catch { /* privat */ }
          paint0();
          if (tb.classList.contains("lv-hint")) main.querySelector(".lv-tabs")?.scrollIntoView({ block: "start", behavior: "smooth" });
          return;
        }
        if (e.target.closest("[data-cnall]")) { connAll = true; return paint0(); }
        if (e.target.closest("[data-past]")) { pastOpen = !pastOpen; return paint0(); }
        if (fs) { fz.sel = +fs.dataset.fzs; fz.car = null; return paint0(); }
        if (car) { fz.car = fz.car === +car.dataset.car ? null : +car.dataset.car; return paint0(); }
        const x = t();
        if (e.target.closest("[data-ruhestop]")) return ruheStop();
        if (e.target.closest("[data-ruhe]") && x) return void ruheStart(x.id, () => { const g = gpsOf(x); return g?.v != null && Date.now() - g.at < 2e4 ? g.v * 3.6 : null; }, () => !stop && paint0());
        const cont = e.target.closest("[data-cont]");
        if (cont && x) { // Umsteigen: Check-in ab dem Ziel, Abfahrten ab der (echten) Ankunft
          const arr = progressOf(x, Date.now(), gpsOf(x)).eta.at(-1);
          const w = cont.dataset.cont === "zug" ? walkTo(umData(), x.to_station) : null, st = w?.name || x.to_station;
          try { sessionStorage.setItem("komp-ck", JSON.stringify({ st, prev: x.id, ...(w ? { mode: "rail" } : {}), when: localInput(Number.isFinite(arr) ? arr : Date.parse(x.arr), arrTz(x) || "Europe/Zurich") })); } catch { /* privat */ }
          location.hash = "#/checkin/" + encodeURIComponent(st);
          return;
        }
        const b = e.target.closest("[data-cn]"); if (!b || !x) return;
        const c = connList().find((c) => c.key === b.dataset.cn); if (!c) return;
        // Check-in mit dieser Abfahrt vorbereiten (Umsteigen: gleiche Kette wie «Weiter ab …»)
        const st = conn.walk?.name || x.to_station;
        try { sessionStorage.setItem("komp-ck", JSON.stringify({ st, prev: x.id, ...(conn.walk ? { mode: "rail" } : {}), when: localInput(c.j.stop.departure, conn.st?.tz || arrTz(x) || "Europe/Zurich"), dep: c.j.stop.departure, name: c.j.name, to: c.j.to })); } catch { /* privat */ }
        location.hash = "#/checkin/" + encodeURIComponent(st);
      });
      // Standorte der anderen in Echtzeit (sobald gesendet), mit Tempo aus den letzten zwei Punkten
      const offRt = subscribeLive((r) => {
        const old = locs.find((l) => l.user_id === r.user_id), at = Date.parse(r.updated_at);
        if (old) { const o = spd.get(r.user_id); const prev = { lat: old.lat, lon: old.lon, acc: old.acc, at: Date.parse(old.updated_at) }; spd.set(r.user_id, { v: speedOf(prev, { lat: r.lat, lon: r.lon, acc: r.acc, at }, o?.v ?? null) }); }
        locs = [...locs.filter((l) => l.user_id !== r.user_id), r];
        if (!stop) fast(main);
      }, (uid) => { locs = locs.filter((l) => l.user_id !== uid); });
      const offOwn = onOwnPos(() => { if (!stop && !document.hidden) fast(main); }); // eigener GPS-Punkt: sofort
      tick();
      const iv = setInterval(tick, 5000);
      const sxTick = () => { if (!document.hidden) sxLoad().then(() => !stop && paint0()); };
      sxTick(); const ivSx = setInterval(sxTick, 60e3);
      const ivf = setInterval(() => { if (!stop && !document.hidden) fast(main); }, 1000);
      return () => { stop = true; ruheStop(); clearInterval(iv); clearInterval(ivf); clearInterval(ivSx); offRt(); offOwn(); keepAwake(false); map?.remove(); map = null; trainM = gpsM = null; };
    },
  };
}
let paint = () => {};
