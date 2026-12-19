// Live-Seite einer laufenden Fahrt, wie ein Display im Zug: Uhr, nächster Halt, Ankunft, alle Halte, kleine Karte.
// Aktualisiert sich selbst (Uhr jede Sekunde, Position alle 5 s, Verspätung jede Minute). Bildschirm bleibt an.
import { S, tripById } from "../store.js";
import { html } from "../lib/util.js";
import { hm, arrTz, localInput } from "../lib/format.js";
import { searchStations, stationboard, formation } from "../api.js";
import { coachLayout, coachOf } from "../lib/coaches.js";
import { connectionsAt, CONN_TEXT, nextTrip, connStatus } from "../lib/connections.js";
import { lineBadge, emptyBox } from "../ui.js";
import { isActive, progressOf, refreshDelay, liveStops, liveInfo, saveRealDelay } from "../live.js";
import { livePositions, ownPos } from "../locshare.js";
import { keepAwake } from "../wakelock.js";
import { makeMap, lineOf, leaflet } from "../maps.js";
import { infoOf } from "../lib/modes.js";
import { ridesWith } from "../lib/together.js";

// Uhr in der Zeitzone der Strecke (wie alle anderen Zeiten; im Ausland die dortige Ortszeit)
let clockTz = "Europe/Zurich";
const clock = () => { try { return new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: clockTz }); } catch { return new Date().toLocaleTimeString("de-CH"); } };
const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };

export function liveView(id) {
  let locs = [], locsAt = 0, map = null, layer = null, fitted = false;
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
  const connCard = (x, arr, now, title = `Anschlüsse in ${x.to_station}`) => {
    if (!conn.board) return conn.st === null && conn.at ? "" : html`<div class="card"><h3>${title}</h3><div class="mu">Wird geladen…</div></div>`;
    const L = connectionsAt(conn.board, { arr, train: x.train, now }), z = arrTz(x);
    if (!L.length) return "";
    return html`<div class="card lv-conn"><h3>${title}</h3><div class="list">${L.map((c, i) => html`<button class="li tap cn-${c.state}" data-cn="${i}">
      ${lineBadge({ category: c.j.category, line: c.j.number && !/^\d{3,}$/.test(c.j.number) ? c.j.number : "" })}<div class="grow ell"><b>${c.j.to}</b><div class="mu">Gleis ${c.j.stop.platform || "–"} · ${c.buf < 0 ? "fährt vorher" : c.buf + " Min. Zeit"}</div></div>
      <div class="right"><b>${hm(c.j.stop.departure, z)}</b>${c.j.stop.delay > 0 ? html` <span class="bad">+${c.j.stop.delay}'</span>` : ""}<div class="cn-tag">${CONN_TEXT[c.state]}</div></div></button>`)}</div>
      <div class="mu" style="margin-top:6px">Tippen zum Einchecken.</div></div>`;
  };
  // Wagenreihung (Formationsdaten, einmal pro Seite): wo hält mein Wagen?
  let fz = { raw: null, state: "idle" };
  async function loadFz(x) {
    const f = x.details?.fz; if (!f || fz.state !== "idle") return false;
    fz.state = "busy";
    try { fz.raw = (await formation({ evu: f.evu, date: f.date, train: f.no })).raw; fz.state = "ok"; } catch { fz.state = "fail"; }
    return true;
  }
  const fzCard = (x, p) => {
    if (fz.state !== "ok") return "";
    const S0 = x.stops || [], atStart = p.status === "before", stop = atStart ? S0[0] : S0.at(-1);
    const L = coachLayout(fz.raw, stop && { n: stop.n }); if (L.length < 2 || !L.some((c) => c.sector)) return "";
    if ((L[0].sector || "") > (L.at(-1).sector || "")) L.reverse(); // wie die Sektortafeln am Perron: A links
    const mine = coachOf(L, x.details?.wagon), first = L.find((c) => c.cls === "1" || c.cls === "1/2"), wr = L.find((c) => c.cls === "WR");
    const where = atStart ? `in ${stop.n}` : `am Ziel ${stop.n}`;
    return html`<div class="card lv-fz"><h3>Wagen und Sektor ${where}</h3>
      ${mine ? html`<div class="lv-fzbig">Wagen ${mine.nr}: <b>Sektor ${mine.sector || "?"}</b></div>` : x.details?.wagon ? html`<div class="mu">Wagen ${x.details.wagon} ist in der Reihung nicht zu finden.</div>` : ""}
      <div class="lv-strip" role="img" aria-label="Wagenreihung">${L.map((c) => html`<div class="lv-car ${c.kind} ${c === mine ? "me" : ""} ${c.cls === "1" || c.cls === "1/2" ? "first" : ""} ${c.cls === "WR" ? "wr" : ""}"><span class="sec">${c.sector}</span><b>${c.kind === "lok" ? "🚂" : c.cls === "WR" ? "🍴" : c.nr || "·"}</b><span class="cl">${c.kind === "lok" ? "" : c.cls === "1/2" ? "1/2" : c.cls}</span></div>`)}</div>
      <div class="mu" style="margin-top:6px">${[first && `1. Klasse: Sektor ${first.sector}`, wr && `Speisewagen: Sektor ${wr.sector}`].filter(Boolean).join(" · ")}${first || wr ? " · " : ""}laut Plan, kann abweichen</div></div>`;
  };
  const connList = () => { const x = t(); return x && conn.board ? connectionsAt(conn.board, { arr: progressOf(x, Date.now(), gpsOf(x)).eta.at(-1), train: x.train }) : []; };
  const t = () => tripById(id);
  const gpsOf = (x) => {
    const r = (x.user_id === S.me.id && ownPos()?.trip_id === x.id && ownPos()) || locs.find((l) => l.trip_id === x.id);
    return r ? { lat: r.lat, lon: r.lon, acc: r.acc, at: Date.parse(r.updated_at), r } : null;
  };

  // Liefert [oberer Teil, unterer Teil]; die Karte dazwischen bleibt beim Aktualisieren stehen
  function body() {
    const x = t(), now = Date.now();
    if (!x) return [html`<div class="card">${emptyBox("🚆", "Fahrt nicht gefunden. Vielleicht wird sie noch geladen.")}</div>`, ""];
    const S0 = x.stops || [], gps = gpsOf(x), p = progressOf(x, now, gps), arr = p.eta.at(-1);
    const dArr = Math.round((arr - +new Date(x.arr)) / 6e4) || 0, z = (i) => S0[i]?.z || (i === S0.length - 1 ? arrTz(x) : undefined);
    const ns = p.status === "before" ? S0[0] : S0[p.next], nEta = p.status === "before" ? p.eta[0] : p.eta[p.next], nI = p.status === "before" ? 0 : p.next, nPl = p.platforms[nI], nChg = nPl && p.platformPlan[nI] && p.platformPlan[nI] !== nPl;
    const own = x.user_id === S.me.id, running = isActive(x, now);
    clockTz = z(p.status === "before" ? 0 : p.next) || arrTz(x) || "Europe/Zurich";
    const mates = ridesWith(x, S.trips).map((o) => o.rider);
    const head = html`<div class="lv-top"><div class="row">${lineBadge(x)}<div class="grow ell"><div class="lv-sm">${own ? "Deine Fahrt" : x.rider}</div><b class="ell">nach ${x.to_station}</b></div><div class="lv-clock" id="lvclock">${clock()}</div></div>`;
    const big = p.status === "arrived"
      ? html`<div class="lv-next"><div class="lv-sm">Angekommen</div><div class="lv-name">${x.to_station}</div><div>${hm(arr, arrTz(x))}</div></div>`
      : html`<div class="lv-next"><div class="lv-sm">${p.status === "before" ? `Abfahrt ab ${S0[0]?.n || x.from_station}` : "Nächster Halt"}</div>
          <div class="lv-name">${p.status === "before" ? hm(nEta, z(0)) : ns?.n || x.to_station}</div>
          <div class="row" style="gap:10px;justify-content:center;flex-wrap:wrap">${p.status !== "before" && Number.isFinite(nEta) ? html`<span>${hm(nEta, z(p.next))}</span>` : ""}<b>${Number.isFinite(nEta) ? inMin(nEta, now) : ""}</b>${nPl ? html`<span class="lv-pl ${nChg ? "chg" : ""}">Gleis ${nPl}${nChg ? html` <s>${p.platformPlan[nI]}</s>` : ""}</span>` : ""}</div>${p.gone[nI] ? html`<div class="lv-alert">Halt fällt aus</div>` : ""}</div>`;
    return [html`${head}${big}
      <div class="lv-prog"><i style="width:${Math.round(p.f * 100)}%"></i></div>
      <div class="row lv-sm" style="margin-top:4px"><span class="grow">${Math.round(p.km)} von ${Math.round(p.total)} km</span><span>${p.src === "gps" ? "📍 Position aus GPS" : "🕒 geschätzt aus Fahrplan"}</span></div></div>
      ${p.info?.cancelled ? html`<div class="banner bad">⚠ Dieser Zug fällt aus. Prüfe deine Verbindung.</div>` : ""}
      ${!running && p.status !== "arrived" && p.status !== "before" ? html`<div class="banner warn">Diese Fahrt läuft gerade nicht.</div>` : ""}
      ${p.info?.situations?.length ? html`<div class="card lv-msg"><h3>⚠ Meldungen</h3>${p.info.situations.map((m) => html`<div style="margin-top:6px"><b>${m.summary}</b>${m.detail ? html`<div class="mu">${m.detail}</div>` : ""}</div>`)}</div>` : ""}
      <div class="card row"><div class="grow"><div class="mu">Ankunft ${x.to_station}</div><b style="font-size:22px">${hm(arr, arrTz(x))}</b> ${dArr > 0 ? html`<b class="bad">+${dArr}'</b>` : html`<b class="ok">pünktlich</b>`}</div>
        <div style="text-align:right"><div class="mu">Noch</div><b style="font-size:22px">${p.status === "arrived" ? "–" : inMin(arr, now).replace("in ", "")}</b></div></div>
      ${p.status !== "arrived" ? fzCard(x, p) : ""}
      ${own && p.status !== "arrived" ? (() => { const c = myConn(x, arr); return c ? html`${myConnCard(x, c)}${c.s !== "ok" && arr - now < 90 * 6e4 ? connCard(x, arr, now, `Alternativen in ${x.to_station}`) : ""}` : arr - now < 90 * 6e4 ? connCard(x, arr, now) : ""; })() : ""}
      ${mates.length ? html`<div class="card mu">🤝 ${mates.join(", ")} ${mates.length > 1 ? "sind" : "ist"} auch in diesem Zug</div>` : ""}`, html`
      <div class="card"><h3>Halte</h3><div class="lv-stops">${S0.map((s, i) => {
        const passed = p.status === "arrived" || (p.status !== "before" && i < p.next), cur = p.status !== "before" && p.status !== "arrived" && i === p.next;
        const plan = i === 0 && x.dep ? +new Date(x.dep) : i === S0.length - 1 && x.arr ? +new Date(x.arr) : s.t ? +new Date(s.t) : NaN, d = Number.isFinite(plan) ? Math.round((p.eta[i] - plan) / 6e4) : 0;
        return html`${cur ? html`<div class="lv-here">▶ ${p.src === "gps" ? "Du bist hier" : "Zug ungefähr hier"}</div>` : ""}<div class="lv-s ${passed ? "done" : ""} ${cur ? "cur" : ""}">
          <span class="lv-t">${Number.isFinite(plan) ? hm(plan, z(i)) : ""}${d > 0 ? html`<b class="bad">${hm(p.eta[i], z(i))}</b>` : ""}</span>
          <span class="lv-dot"></span><b class="grow ${p.gone[i] ? "gone" : ""}">${s.n}${p.gone[i] ? html` <span class="bad" style="font-weight:600">fällt aus</span>` : ""}</b>${p.platforms[i] ? (p.platformPlan[i] && p.platformPlan[i] !== p.platforms[i] ? html`<span class="bad" title="Gleisänderung">Gl. ${p.platforms[i]} <s class="mu">${p.platformPlan[i]}</s></span>` : html`<span class="mu">Gl. ${p.platforms[i]}</span>`) : ""}</div>`;
      })}</div></div>
      <a class="btn s" href="#/fahrt/${x.id}">Fahrt-Details</a>`];
  }

  function drawMap(main) {
    const x = t(), el = main.querySelector("#lvmap");
    if (!x || !el || !window.L) return;
    if (!map) { map = makeMap(el); layer = L.layerGroup().addTo(map); fitted = false; }
    layer.clearLayers();
    const line = lineOf(x), m = infoOf(x), gps = gpsOf(x), p = progressOf(x, Date.now(), gps);
    if (line.length > 1) L.polyline(line, { color: m.color, weight: 4, opacity: .8, dashArray: m.dash }).addTo(layer);
    (x.stops || []).filter((s) => s.c).forEach((s) => L.circleMarker(s.c, { radius: 3.5, color: m.color, fillColor: "#fff", fillOpacity: 1, weight: 2 }).bindTooltip(s.n).addTo(layer));
    if (p.point) L.marker(p.point, { icon: L.divIcon({ className: "livepin" + (x.user_id === S.me.id ? " own" : ""), html: `<span>${m.icon}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }), title: "Zug" }).addTo(layer);
    if (gps) L.marker([gps.lat, gps.lon], { icon: L.divIcon({ className: "personpin" + (x.user_id === S.me.id ? " own" : ""), html: "<span>🧍</span>", iconSize: [26, 26], iconAnchor: [13, 13] }), title: "Standort", zIndexOffset: 500 }).addTo(layer);
    // Karte folgt dem Zug; zu Beginn ganze Strecke zeigen
    if (!fitted && line.length > 1) { map.fitBounds(L.latLngBounds(line), { padding: [20, 20], animate: false }); fitted = true; }
    else if (p.point && !map.getBounds().pad(-0.15).contains(p.point)) map.panTo(p.point);
  }

  return {
    back: "#/", title: "Live", keepScroll: true, busy: () => true,
    html: () => { const [a, b] = body(); return html`<div class="stack lv"><div id="lvtop" class="stack">${a}</div><div class="card" style="padding:0;overflow:hidden"><div id="lvmap" class="map" style="height:220px;border-radius:0"></div></div><div id="lvrest" class="stack">${b}</div></div>`; },
    refresh(main) { paint(main); },
    mount(main) {
      let stop = false;
      const paint0 = () => paint(main);
      paint = (m) => { const a = m.querySelector("#lvtop"), b = m.querySelector("#lvrest"); if (!a || !b) return; const [x, y] = body(); a.innerHTML = String(x); b.innerHTML = String(y); drawMap(m); };
      if (window.L) drawMap(main); else leaflet().then(() => !stop && drawMap(main), () => {});
      const tick = async () => {
        const x = t(); if (stop || document.hidden || !x) return;
        keepAwake(isActive(x));
        refreshDelay(x, paint0); saveRealDelay(x);
        const p = progressOf(x, Date.now(), gpsOf(x)), arr = p.eta.at(-1);
        loadFz(x).then((ch) => ch && !stop && paint0());
        const nx = x.user_id === S.me.id && nextTrip(x, S.trips); if (nx) refreshDelay(nx, paint0); // Live-Daten des Anschlusses
        if (x.user_id === S.me.id && p.status !== "arrived" && arr - Date.now() < 90 * 6e4) loadConn(x, arr).then((ch) => ch && !stop && paint0());
        if (Date.now() - locsAt > 14e3) { locsAt = Date.now(); locs = await livePositions().catch(() => []); }
        if (!stop) paint0();
      };
      main.addEventListener("click", (e) => {
        const b = e.target.closest("[data-cn]"), x = t(); if (!b || !x) return;
        const c = connList()[+b.dataset.cn]; if (!c) return;
        // Check-in mit dieser Abfahrt vorbereiten (Umsteigen: gleiche Kette wie «Weiter ab …»)
        try { sessionStorage.setItem("komp-ck", JSON.stringify({ st: x.to_station, prev: x.id, when: localInput(c.j.stop.departure, conn.st?.tz || arrTz(x) || "Europe/Zurich"), dep: c.j.stop.departure, name: c.j.name, to: c.j.to })); } catch { /* privat */ }
        location.hash = "#/checkin/" + encodeURIComponent(x.to_station);
      });
      tick();
      const iv = setInterval(tick, 5000);
      const ivc = setInterval(() => { const c = main.querySelector("#lvclock"); if (c) c.textContent = clock(); }, 1000);
      return () => { stop = true; clearInterval(iv); clearInterval(ivc); keepAwake(false); map?.remove(); map = null; };
    },
  };
}
let paint = () => {};
