// Live-Seite einer laufenden Fahrt, wie ein Display im Zug: Uhr, nächster Halt, Ankunft, alle Halte, kleine Karte.
// Die Seite passt sich der Fahrt an: vor der Abfahrt zuerst Wagen und Sektor, unterwegs Meldungen und Halte,
// kurz vor dem Ziel die Anschlüsse. Wagen, Anschlüsse, Halte und Karte lassen sich einklappen.
// Läuft flüssig: Uhr, Balken, Kilometer, Countdown und Karte jede Sekunde (Zug gleitet), eigenes GPS bei jedem Punkt,
// Standorte der anderen in Echtzeit, Live-Daten (Verspätung, Gleis) alle 30 s. Bildschirm bleibt an.
import { S, tripById } from "../store.js";
import { html } from "../lib/util.js";
import { hm, arrTz, localInput } from "../lib/format.js";
import { searchStations, stationboard, formation } from "../api.js";
import { coachLayout, coachOf, sectorOrder, sectorBand, sectorSpan, trainParts, fzStops } from "../lib/coaches.js";
import { connectionsAt, CONN_TEXT, nextTrip, connStatus } from "../lib/connections.js";
import { lineBadge, emptyBox } from "../ui.js";
import { isActive, progressOf, refreshDelay, liveStops, liveInfo, saveRealDelay, liveChecked } from "../live.js";
import { livePositions, ownPos, onOwnPos, subscribeLive, speedOf } from "../locshare.js";
import { keepAwake } from "../wakelock.js";
import { makeMap, lineOf, leaflet, glide } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { sameStop } from "../lib/types.js";
import { ridesWith } from "../lib/together.js";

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

export function liveView(id) {
  let locs = [], locsAt = 0, map = null, layer = null, fitted = false, lineKey = "", trainM = null, gpsM = null;
  const spd = new Map(); // Tempo der anderen aus ihren letzten zwei Standorten (Echtzeit)
  // Anschlüsse am Ziel (nur eigene Fahrt): Abfahrtstafel ab der echten Ankunft, alle 2 Min. neu
  let conn = { board: null, at: 0, st: null, busy: false, arr: 0 };
  async function loadConn(x, arr) {
    if (conn.busy || (Date.now() - conn.at < 12e4 && Math.abs(arr - conn.arr) < 3 * 6e4)) return false;
    conn.busy = true; conn.at = Date.now(); conn.arr = arr;
    try {
      conn.st ||= (await searchStations(x.to_station))[0] || null;
      if (conn.st) conn.board = await stationboard(conn.st.id, localInput(arr - 2 * 6e4, conn.st.tz || arrTz(x) || "Europe/Zurich"), "train", conn.st.tz || "");
    } catch { /* offline: alte Liste bleibt */ } finally { conn.busy = false; }
    return true;
  }
  // Gewählter Anschluss (eingecheckte Folgefahrt) mit echter Umsteigezeit
  const myConn = (x, arr) => {
    const n = nextTrip(x, S.trips); if (!n?.dep) return null;
    const r0 = liveStops[n.id]?.[0], d = Math.max(0, r0?.d ?? 0), dep = Date.parse(n.dep) + d * 6e4;
    const plan = Math.floor((Date.parse(n.dep) - Date.parse(x.arr)) / 6e4), buf = Math.floor((dep - arr) / 6e4);
    return { n, d, dep, buf, pl: r0?.pl || null, plChg: r0?.pl && r0?.plPlan && r0.pl !== r0.plPlan ? r0.plPlan : null, s: liveInfo[n.id]?.cancelled ? "weg" : connStatus(buf, Number.isFinite(plan) ? plan : 5), cancelled: !!liveInfo[n.id]?.cancelled };
  };
  const myConnCard = (x, c) => html`<a class="card lv-conn lv-my cn-${c.s}" href="#/fahrt/${c.n.id}"><h3>Dein Anschluss</h3>
    <div class="row" style="gap:10px">${lineBadge(c.n)}<div class="grow ell"><b>nach ${c.n.to_station}</b><div class="mu">${c.pl ? html`Gleis ${c.pl}${c.plChg ? html` <s>${c.plChg}</s>` : ""} · ` : ""}${c.cancelled ? "fällt aus" : c.buf < 0 ? "fährt vor deiner Ankunft" : `${c.buf} Min. zum Umsteigen`}</div></div>
    <div class="right"><b>${hm(c.dep, arrTz(x))}</b>${c.d > 0 ? html` <span class="bad">+${c.d}'</span>` : ""}<div class="cn-tag">${c.s === "ok" ? "sicher" : CONN_TEXT[c.s]}</div></div></div></a>`;
  // Anschlüsse am Ziel: { sum, body } oder null
  const connInfo = (x, arr, now) => {
    if (!conn.board) return conn.st === null && conn.at ? null : { sum: html`<span class="mu">Wird geladen…</span>`, body: html`<div class="mu">Wird geladen…</div>` };
    const L = connectionsAt(conn.board, { arr, train: x.train, now }), z = arrTz(x);
    if (!L.length) return null;
    const good = L.filter((c) => c.state === "ok"), nx = good[0];
    const sum = nx ? html`${good.length} erreichbar · <span class="mu">${nx.j.to} ${hm(nx.j.stop.departure, z)}</span>` : html`<span class="bad">keiner sicher erreichbar</span>`;
    return { sum, body: html`<div class="mu" style="margin-bottom:4px">Ab ${x.to_station}, nach deiner Ankunft</div><div class="list">${L.map((c, i) => html`<button class="li tap cn-${c.state}" data-cn="${i}">
      ${lineBadge({ category: c.j.category, line: c.j.number && !/^\d{3,}$/.test(c.j.number) ? c.j.number : "" })}<div class="grow ell"><b>${c.j.to}</b><div class="mu">Gleis ${c.j.stop.platform || "–"} · ${c.buf < 0 ? "fährt vorher" : c.buf + " Min. Zeit"}</div></div>
      <div class="right"><b>${hm(c.j.stop.departure, z)}</b>${c.j.stop.delay > 0 ? html` <span class="bad">+${c.j.stop.delay}'</span>` : ""}<div class="cn-tag">${CONN_TEXT[c.state]}</div></div></button>`)}</div>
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
  const PX = 2.4; // Pixel pro Meter Zug
  const clsText = (c) => (c.kind === "lok" ? "Lok" : c.cls === "WR" ? "Speisewagen" : c.cls === "1/2" ? "1. und 2. Klasse" : c.cls ? `${c.cls}. Klasse` : "Wagen");
  const icons = (c) => [c.restaurant && c.cls !== "WR" && ["🍴", "Speisewagen"], c.wheelchair && ["♿", "Rollstuhl"], c.bikes && ["🚲", "Velo"], c.family && ["👪", "Familienzone"], c.business && ["💼", "Businesszone"], c.stroller && !c.wheelchair && ["🍼", "Kinderwagen"]].filter(Boolean);
  const carDetail = (c, stop) => {
    const L = [c.seats1 && `${c.seats1} Plätze 1. Klasse`, c.seats2 && `${c.seats2} Plätze 2. Klasse`, c.bikes > 0 ? `${c.bikes} Velohaken` : c.bikes && "Velo-Plätze", c.wheelchair && "Rollstuhlplätze",
      c.family && "Familienzone", c.business && "Businesszone", c.lowFloor && "Niederflur-Einstieg (Kinderwagen)", c.restaurant && "Speisewagen", c.gapBefore && "kein Durchgang zum Nachbarwagen",
      c.to && (sameStop({ name: c.to }, { n: stop.n }) ? "endet hier" : `fährt bis ${c.to}`)].filter(Boolean);
    return html`<div class="pf-detail"><b>${c.nr ? `Wagen ${c.nr}` : clsText(c)}</b> · ${c.nr ? clsText(c) + " · " : ""}Sektor ${c.sector || "?"}${c.closed ? html` · <span class="bad">geschlossen</span>` : ""}
      ${L.length ? html`<ul>${L.map((v) => html`<li>${v}</li>`)}</ul>` : html`<div class="mu">Keine weiteren Angaben.</div>`}</div>`;
  };
  // Legende unter dem Zug: nur, was im Zug vorkommt
  const legend = (L, mine, sel) => {
    const seen = new Map(); L.forEach((c) => icons(c).forEach(([e, t]) => seen.set(e, t)));
    const items = [mine && html`<span><b class="pf-sw me"></b>Mein Wagen</span>`, sel && html`<span><b class="pf-sw sel"></b>Ausgewählt</span>`,
      L.some((c) => c.cls === "1" || c.cls === "1/2") && html`<span><b class="pf-sw cls1"></b>1. Klasse</span>`, L.some((c) => c.cls === "WR") && html`<span><b class="pf-sw clsWR"></b>Speisewagen</span>`,
      ...[...seen].map(([e, t]) => html`<span><i aria-hidden="true">${e}</i>${t}</span>`)].filter(Boolean);
    return items.length ? html`<div class="pf-legend">${items}</div>` : "";
  };
  // Wagen und Sektor: { sum: Kurzinfo für die Kopfzeile, body: Inhalt } oder null
  const fzInfo = (x, p) => {
    if (fz.state !== "ok") return null;
    const S0 = x.stops || [], last = S0.length - 1, avail = fzStops(fz.raw, S0); if (!avail.length) return null;
    const auto = p.status === "before" ? 0 : last;
    let si = fz.sel ?? auto; if (!avail.some((a) => a.i === si)) si = avail.some((a) => a.i === auto) ? auto : avail[0].i;
    const stop = S0[si], dest = S0[last];
    const L = sectorOrder(coachLayout(fz.raw, { n: stop.n }, { dest: si < last ? { n: dest.n } : null }));
    const mine = coachOf(L, x.details?.wagon), parts = trainParts(L), band = sectorBand(L), track = L.find((c) => c.track)?.track;
    const reach = si < last ? L.filter((c) => c.kind !== "lok" && c.reaches) : [], short = si < last && reach.length && L.some((c) => c.kind !== "lok" && c.reaches === false);
    const off = si < last ? L.filter((c) => c.kind !== "lok" && c.endsHere) : [], sel = L.find((c) => c.pos === fz.car) || null;
    const first = L.filter((c) => c.cls === "1" || c.cls === "1/2"), wr = L.filter((c) => c.restaurant);
    const chipName = (a) => (a.i === 0 ? `Einstieg ${a.n}` : a.i === last ? `Ziel ${a.n}` : a.n);
    const where = si === 0 ? "beim Einstieg" : si === last ? "am Ziel" : `in ${stop.n}`;
    const sum = mine ? html`${mine.reaches === false && si < last ? "⚠ " : ""}Wagen ${mine.nr} · <b>Sektor ${mine.sector || "?"}</b> <span class="mu">${where}</span>`
      : first.length ? html`1. Klasse: Sektor ${sectorSpan(first)} <span class="mu">${where}</span>` : html`<span class="mu">${where}</span>`;
    const body = html`
      ${avail.length > 1 ? html`<div class="pf-stops">${avail.map((a) => html`<button class="chip ${a.i === si ? "on" : ""}" data-fzs="${a.i}" aria-pressed="${a.i === si}">${chipName(a)}</button>`)}</div>` : html`<div class="mu">${chipName({ i: si, n: stop.n })}</div>`}
      ${mine ? html`<div class="lv-fzbig">Wagen ${mine.nr}: <b>Sektor ${mine.sector || "?"}</b>${track ? html` <span class="mu">· Gleis ${track}</span>` : ""}</div>`
        : x.details?.wagon ? html`<div class="mu">Wagen ${x.details.wagon} ist hier nicht in der Reihung.${track ? ` Gleis ${track}.` : ""}</div>` : track ? html`<div class="mu">Gleis ${track}</div>` : ""}
      ${mine && mine.reaches === false ? html`<div class="pf-warn">⚠ Dein Wagen fährt nur bis ${mine.to || "vor dein Ziel"}. Für ${dest.n} in Sektor ${sectorSpan(reach)} einsteigen.</div>`
        : !mine && short ? html`<div class="pf-warn">Nicht alle Wagen fahren bis ${dest.n}: Sektor <b>${sectorSpan(reach)}</b> nehmen.</div>` : ""}
      ${parts.length ? html`<div class="pf-parts">${parts.map((g) => html`<div><b>Sektor ${g.span || "?"}</b> → ${g.to}</div>`)}</div>` : ""}
      ${off.length ? html`<div class="mu">Endet hier: ${off.length === 1 ? "1 Wagen" : `${off.length} Wagen`} (Sektor ${sectorSpan(off)}), nicht einsteigen</div>` : ""}
      ${L.dir ? html`<div class="pf-dir ${L.dir}">${L.dir === "left" ? "‹‹ " : ""}Fahrtrichtung${L.dir === "right" ? " ››" : ""}</div>` : ""}
      <div class="pf-wrap"><div class="pf" style="width:${Math.round(L.reduce((n, c) => n + c.len, 0) * PX + 8)}px">
        <div class="pf-band">${band.map((b) => html`<span style="width:${Math.round(b.len * PX)}px">${b.s}</span>`)}</div>
        <div class="pf-train">${L.map((c) => html`<button class="pf-car ${c.kind} cls${c.cls.replace("/", "")} ${c === mine ? "me" : ""} ${c === sel ? "sel" : ""} ${c.closed ? "closed" : ""} ${c.gapLeft ? "gap" : ""} ${si < last && (c.reaches === false || c.endsHere) ? "short" : ""}"
          style="width:${Math.round(c.len * PX) - 3}px" data-car="${c.pos}" aria-label="${c.nr ? `Wagen ${c.nr}, ` : ""}${clsText(c)}, Sektor ${c.sector || "?"}${c.closed ? ", geschlossen" : ""}">
          <span class="nr">${c.kind === "lok" ? "" : c.nr}</span><b>${c.kind === "lok" ? "🚂" : c.cls === "WR" ? "🍴" : c.closed ? "zu" : c.cls || "·"}</b>
          <span class="ic">${icons(c).map(([e, t]) => html`<i title="${t}">${e}</i>`)}</span></button>`)}</div></div></div>
      ${legend(L, mine, sel)}
      ${sel ? carDetail(sel, stop) : html`<div class="mu pf-hint">Wagen antippen für Details.</div>`}
      <div class="mu" style="margin-top:6px">${[first.length && `1. Klasse: Sektor ${sectorSpan(first)}`, wr.length && `Speisewagen: Sektor ${sectorSpan(wr)}`].filter(Boolean).join(" · ")}${first.length || wr.length ? " · " : ""}laut Plan, kann abweichen</div>`;
    return { sum, body };
  };
  const connList = () => { const x = t(); return x && conn.board ? connectionsAt(conn.board, { arr: progressOf(x, Date.now(), gpsOf(x)).eta.at(-1), train: x.train }) : []; };
  const t = () => tripById(id);
  const gpsOf = (x) => {
    const r = (x.user_id === S.me.id && ownPos()?.trip_id === x.id && ownPos()) || locs.find((l) => l.trip_id === x.id);
    return r ? { lat: r.lat, lon: r.lon, acc: r.acc, at: Date.parse(r.updated_at), v: r.v ?? spd.get(r.user_id)?.v, r } : null;
  };
  // Einklappbare Karten: Standard je nach Phase der Fahrt; was man selbst auf-/zuklappt, bleibt bis zum Verlassen der Seite.
  // Karte und Halte merken sich den Zustand dauerhaft (localStorage).
  const user = {}, openNow = {};
  let pastOpen = false;
  const LS = "komp-lv-fold", saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch { return {}; } })();
  const isOpen = (k, def) => (openNow[k] = user[k] ?? saved[k] ?? def);
  const fold = (k, def, title, sum, body, cls = "") => {
    const o = isOpen(k, def);
    return html`<div class="card lv-fold ${cls} ${o ? "open" : ""}"><button class="lv-fh" data-fold="${k}" aria-expanded="${o}"><span class="lv-ft">${title}</span><span class="lv-fs ell">${sum}</span><span class="lv-chev" aria-hidden="true">›</span></button>${o ? html`<div class="lv-fb">${body}</div>` : ""}</div>`;
  };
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
      fresh: v != null ? `🚄 ${v} km/h` : "",
      stale: staleOf(x, p, now),
      bar: `${(p.f * 100).toFixed(1)}%`, key: `${p.status}|${p.next}|${p.src}|${S0.length}|${phaseOf(p, arr, now)}`,
    };
  };

  // Liefert die Teile der Seite: { top, mid, rest, foot }. Jeder Teil wird nur neu aufgebaut, wenn er sich ändert; die Karte bleibt stehen.
  function body() {
    const x = t(), now = Date.now();
    if (!x) return { top: html`<div class="card">${emptyBox("🚆", "Fahrt nicht gefunden. Vielleicht wird sie noch geladen.")}</div>`, mid: "", rest: "", foot: "" };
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
          ${gone ? html`<div class="lv-alert">⚠ Zug hält nicht in ${ns?.n}</div>` : ""}
          <div class="row" style="gap:10px;justify-content:center;flex-wrap:wrap;margin-top:${gone ? 8 : 0}px">${gone && tI !== nI ? html`<span>Danach <b>${S0[tI].n}</b></span>` : ""}${!before && Number.isFinite(nEta) && (!gone || tI !== nI) ? html`<span>${hm(nEta, z(tI))}</span>` : ""}<b data-dyn="in">${D.in}</b>${nPl && (!gone || tI !== nI) ? html`<span class="lv-pl ${nChg ? "chg" : ""}">Gleis ${nPl}${nChg ? html` <s>${p.platformPlan[tI]}</s>` : ""}</span>` : ""}</div></div>`;
    const top = html`${head}${big}
      <div class="lv-prog"><i id="lvbar" style="width:${D.bar}"></i></div>
      <div class="row lv-sm" style="margin-top:4px"><span class="grow" data-dyn="km">${D.km}</span><span>${p.src === "gps" ? "📍 Position aus GPS" : "🕒 geschätzt aus Fahrplan"}</span></div>
      <div class="lv-dest">${p.status === "arrived" ? html`Angekommen ${hm(arr, arrTz(x))} ${late}` : html`Ziel <b>${x.to_station}</b> ${hm(arr, arrTz(x))} ${late} · noch <b data-dyn="left">${D.left}</b>`}</div>
      <div class="lv-sm lv-fresh"><span data-dyn="fresh">${D.fresh}</span><span class="lv-stale" data-dyn="stale">${D.stale}</span></div></div>`;

    // Karten darunter, je nach Phase geordnet
    const banners = html`${p.info?.cancelled ? html`<div class="banner bad">⚠ Dieser Zug fällt aus. Prüfe deine Verbindung.</div>` : ""}
      ${!running && p.status !== "arrived" && !before ? html`<div class="banner warn">Diese Fahrt läuft gerade nicht.</div>` : ""}`;
    const msgs = p.info?.situations?.length ? html`<div class="card lv-msg"><h3>⚠ Meldungen</h3>${p.info.situations.map((m) => html`<div style="margin-top:6px"><b>${m.summary}</b>${m.detail ? html`<div class="mu">${m.detail}</div>` : ""}</div>`)}</div>` : "";
    const F = p.status !== "arrived" ? fzInfo(x, p) : null;
    const wagons = F ? fold("fz", phase === "before", "Wagen", F.sum, F.body, "lv-fz") : "";
    let conns = "";
    if (own && p.status !== "arrived") {
      const c = myConn(x, arr), near = arr - now < 90 * 6e4;
      if (c) { const I = c.s !== "ok" && near ? connInfo(x, arr, now) : null; conns = html`${myConnCard(x, c)}${I ? fold("alt", phase === "soon", "Alternativen", I.sum, I.body, "lv-conn") : ""}`; }
      else if (near) { const I = connInfo(x, arr, now); conns = I ? fold("conn", phase === "soon", "Anschlüsse", I.sum, I.body, "lv-conn") : ""; }
    }
    const together = mates.length ? html`<div class="card mu">🤝 ${mates.join(", ")} ${mates.length > 1 ? "sind" : "ist"} auch in diesem Zug</div>` : "";
    const mid = phase === "before" ? html`${banners}${wagons}${msgs}${conns}${together}`
      : phase === "soon" ? html`${banners}${conns}${wagons}${msgs}${together}`
        : html`${banners}${msgs}${conns}${wagons}${together}`;

    // Halte: vorbeigefahrene bis auf den letzten einklappen
    const nPast = p.status === "running" && p.next >= 3 ? p.next - 1 : 0, hidePast = nPast > 0 && !pastOpen; // erst ab zwei früheren Halten
    const stopsSum = p.status === "arrived" ? `${S0.length} Halte` : before ? `${S0.length} Halte` : html`${p.next < last ? `noch ${last - p.next} bis zum Ziel` : "Ziel ist der nächste Halt"}`;
    const rows = html`${nPast > 0 ? html`<button class="lv-past" data-past aria-expanded="${!hidePast}">${hidePast ? (nPast === 1 ? "1 früheren Halt anzeigen" : `${nPast} frühere Halte anzeigen`) : "Frühere Halte ausblenden"}</button>` : ""}<div class="lv-stops">${S0.map((s, i) => {
      const passed = p.status === "arrived" || (!before && i < p.next), cur = !before && p.status !== "arrived" && i === p.next;
      const plan = i === 0 && x.dep ? +new Date(x.dep) : i === last && x.arr ? +new Date(x.arr) : s.t ? +new Date(s.t) : NaN, d = Number.isFinite(plan) ? Math.round((p.eta[i] - plan) / 6e4) : 0;
      return html`${cur ? html`<div class="lv-here">▶ ${p.src === "gps" ? "Du bist hier" : "Zug ungefähr hier"}</div>` : ""}<div class="lv-s ${passed ? "done" : ""} ${cur ? "cur" : ""}"${hidePast && i < nPast ? " hidden" : ""}>
        <span class="lv-t">${Number.isFinite(plan) ? hm(plan, z(i)) : ""}${d > 0 ? html`<b class="bad">${hm(p.eta[i], z(i))}</b>` : ""}</span>
        <span class="lv-dot"></span><b class="grow ${p.gone[i] ? "gone" : ""}">${s.n}${p.gone[i] ? html` <span class="lv-gone">fällt aus</span>` : ""}</b>${p.platforms[i] && !p.gone[i] ? (p.platformPlan[i] && p.platformPlan[i] !== p.platforms[i] ? html`<span class="bad" title="Gleisänderung">Gl. ${p.platforms[i]} <s class="mu">${p.platformPlan[i]}</s></span>` : html`<span class="mu">Gl. ${p.platforms[i]}</span>`) : ""}</div>`;
    })}</div>`;
    const rest = fold("stops", true, "Halte", stopsSum, rows, "lv-halte");

    // Weiterfahrt: neue Fahrt einchecken, beim eigenen Zug auch «Weiter ab Ziel» (Umsteigen)
    const foot = html`<div class="lv-acts">${own ? html`<button class="btn s" data-cont>Weiter ab ${x.to_station}</button>` : ""}<a class="btn s" href="#/checkin" data-newck>＋ Neue Fahrt einchecken</a></div>`;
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
      (x.stops || []).filter((s) => s.c).forEach((s) => L.circleMarker(s.c, { radius: 3.5, color: m.color, fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(s.n).addTo(layer));
    }
    if (p.point && !trainM) trainM = L.marker(p.point, { icon: L.divIcon({ className: "livepin" + own, html: `<span>${m.icon}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }), title: "Zug" }).addTo(map);
    else if (p.point) glide(trainM, p.point);
    else if (trainM) { trainM.remove(); trainM = null; }
    if (gps && !gpsM) gpsM = L.marker([gps.lat, gps.lon], { icon: L.divIcon({ className: "personpin" + own, html: "<span>🧍</span>", iconSize: [26, 26], iconAnchor: [13, 13] }), title: "Standort", zIndexOffset: 500 }).addTo(map);
    else if (gps) glide(gpsM, [gps.lat, gps.lon]);
    else if (gpsM) { gpsM.remove(); gpsM = null; }
    // Karte folgt dem Zug; zu Beginn ganze Strecke zeigen
    if (!fitted && line.length > 1) { map.fitBounds(L.latLngBounds(line), { padding: [20, 20], animate: false }); fitted = true; }
    else if (p.point && !map.getBounds().pad(-0.15).contains(p.point)) map.panTo(p.point);
  }

  const mapOpen = () => isOpen("map", true);
  return {
    back: "#/", title: "Live", keepScroll: true, busy: () => true,
    html: () => {
      const P = body(), mo = mapOpen();
      return html`<div class="stack lv"><div id="lvtop" class="stack">${P.top}</div><div id="lvmid" class="stack">${P.mid}</div><div id="lvrest" class="stack">${P.rest}</div>
        <div class="card lv-fold lv-mapc ${mo ? "open" : ""}" style="padding:0;overflow:hidden"><button class="lv-fh" data-fold="map" aria-expanded="${mo}"><span class="lv-ft">Karte</span><span class="lv-fs ell mu" data-dyn="src"></span><span class="lv-chev" aria-hidden="true">›</span></button><div id="lvmap" class="map" style="height:220px;border-radius:0"></div></div>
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
            const w = box.querySelector("#lvbar")?.style.width; box.innerHTML = h; const bar = box.querySelector("#lvbar");
            if (bar && w) { const nw = bar.style.width; bar.style.width = w; requestAnimationFrame(() => { bar.style.width = nw; }); }
          } else if (k === "mid") { // Perron-Ansicht: Scroll-Position behalten, sonst eigener Wagen in die Mitte
            const w0 = box.querySelector(".pf-wrap")?.scrollLeft; box.innerHTML = h;
            const w = box.querySelector(".pf-wrap"), me = w?.querySelector(".pf-car.me");
            if (w && w0 != null) w.scrollLeft = w0;
            else if (w && me) w.scrollLeft = me.offsetLeft - w.clientWidth / 2 + me.offsetWidth / 2;
          } else box.innerHTML = h;
        }
        fast(m);
      };
      // jede Sekunde: nur die Zahlen, den Balken und die Karte
      const fast = (m) => {
        const x = t(); if (!x) return;
        const now = Date.now(), p = progressOf(x, now, gpsOf(x)), D = dyn(x, p, now);
        if (lastKey && D.key !== lastKey) { lastKey = D.key; return paint(m); } // neuer Halt, angekommen …: ganz neu
        lastKey = D.key;
        D.src = p.src === "gps" ? "📍 GPS" : "🕒 geschätzt";
        m.querySelectorAll("[data-dyn]").forEach((el) => { const v = D[el.dataset.dyn]; if (v != null && el.textContent !== v) el.textContent = v; });
        const bar = m.querySelector("#lvbar"); if (bar && bar.style.width !== D.bar) bar.style.width = D.bar;
        const c = m.querySelector("#lvclock"); if (c) { const v = clock(); if (c.textContent !== v) c.textContent = v; }
        if (window.L) drawMap(m); // legt die Karte auch an, falls die Fahrt beim Öffnen noch nicht geladen war
      };
      if (window.L) drawMap(main); else leaflet().then(() => !stop && drawMap(main), () => {});
      const tick = async () => {
        const x = t(); if (stop || document.hidden || !x) return;
        keepAwake(isActive(x));
        refreshDelay(x, paint0, 3e4); saveRealDelay(x);
        const p = progressOf(x, Date.now(), gpsOf(x)), arr = p.eta.at(-1);
        loadFz(x).then((ch) => ch && !stop && paint0());
        const nx = x.user_id === S.me.id && nextTrip(x, S.trips); if (nx) refreshDelay(nx, paint0, 3e4); // Live-Daten des Anschlusses
        if (x.user_id === S.me.id && p.status !== "arrived" && arr - Date.now() < 90 * 6e4) loadConn(x, arr).then((ch) => ch && !stop && paint0());
        if (Date.now() - locsAt > 3e4) { locsAt = Date.now(); locs = await livePositions().catch(() => locs); } // Echtzeit unten; das hier nur zur Sicherheit
        if (!stop) paint0();
      };
      main.addEventListener("click", (e) => {
        const fs = e.target.closest("[data-fzs]"), car = e.target.closest("[data-car]"), fo = e.target.closest("[data-fold]");
        if (fo) {
          const k = fo.dataset.fold, o = !openNow[k]; user[k] = o; openNow[k] = o;
          if (k === "map" || k === "stops") { saved[k] = o; try { localStorage.setItem(LS, JSON.stringify(saved)); } catch { /* privat */ } }
          if (k === "map") { // Karte wird nie neu aufgebaut: nur ein- und ausblenden
            const card = fo.closest(".lv-mapc"); card.classList.toggle("open", o); fo.setAttribute("aria-expanded", String(o));
            if (o) { if (map) map.invalidateSize(); drawMap(main); }
            return;
          }
          return paint0();
        }
        if (e.target.closest("[data-past]")) { pastOpen = !pastOpen; return paint0(); }
        if (fs) { fz.sel = +fs.dataset.fzs; fz.car = null; return paint0(); }
        if (car) { fz.car = fz.car === +car.dataset.car ? null : +car.dataset.car; return paint0(); }
        const x = t();
        if (e.target.closest("[data-cont]") && x) { // Umsteigen: Check-in ab dem Ziel, Abfahrten ab der (echten) Ankunft
          const arr = progressOf(x, Date.now(), gpsOf(x)).eta.at(-1);
          try { sessionStorage.setItem("komp-ck", JSON.stringify({ st: x.to_station, prev: x.id, when: localInput(Number.isFinite(arr) ? arr : Date.parse(x.arr), arrTz(x) || "Europe/Zurich") })); } catch { /* privat */ }
          location.hash = "#/checkin/" + encodeURIComponent(x.to_station);
          return;
        }
        const b = e.target.closest("[data-cn]"); if (!b || !x) return;
        const c = connList()[+b.dataset.cn]; if (!c) return;
        // Check-in mit dieser Abfahrt vorbereiten (Umsteigen: gleiche Kette wie «Weiter ab …»)
        try { sessionStorage.setItem("komp-ck", JSON.stringify({ st: x.to_station, prev: x.id, when: localInput(c.j.stop.departure, conn.st?.tz || arrTz(x) || "Europe/Zurich"), dep: c.j.stop.departure, name: c.j.name, to: c.j.to })); } catch { /* privat */ }
        location.hash = "#/checkin/" + encodeURIComponent(x.to_station);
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
      const ivf = setInterval(() => { if (!stop && !document.hidden) fast(main); }, 1000);
      return () => { stop = true; clearInterval(iv); clearInterval(ivf); offRt(); offOwn(); keepAwake(false); map?.remove(); map = null; trainM = gpsM = null; };
    },
  };
}
let paint = () => {};
