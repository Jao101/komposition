// Live-Abfahrtstafel: Bahnhof in der Nähe (GPS) oder gewählt, Abfahrten mit Verspätung, Gleisänderung, Ausfall und Auslastung.
// Aktualisiert sich alle 30 s. Antippen öffnet den Check-in mit dieser Abfahrt.
import { nearbyStations, searchStations, stationboard } from "../api.js";
import { html } from "../lib/util.js";
import { hm, localInput } from "../lib/format.js";
import { MODES, PICK } from "../lib/modes.js";
import { lineBadge, emptyBox } from "../ui.js";
import { boardRow, LOAD } from "../lib/board.js";

let mode = "rail";
const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `${m}'` : ""; };

export function boardView(name) {
  let st = null, near = [], board = null, at = 0, err = "", busy = false;
  const page = () => {
    const now = Date.now();
    const rows = (board || []).map((j) => ({ j, r: boardRow(j) })).filter((x) => x.r.dep > now - 6e4).slice(0, 25);
    return html`<div class="stack">
      <div class="card"><div class="row"><div class="grow"><div class="mu">Abfahrten ab</div><b style="font-size:20px">${st?.name || (err ? "–" : "Suche Bahnhof …")}</b></div><button class="btn s sm" data-here>📍 Hier</button></div>
        ${near.length > 1 ? html`<div class="chips scroll" style="margin-top:10px">${near.slice(0, 5).map((x, i) => html`<button class="chip ${st?.id === x.id ? "on" : ""}" data-near="${i}">${x.name}${x.distance ? html` <span class="mu">${Math.round(x.distance)} m</span>` : ""}</button>`)}</div>` : ""}
        <div class="chips scroll" style="margin-top:10px">${PICK.map((k) => html`<button class="chip ${mode === k ? "on" : ""}" data-bmode="${k}">${MODES[k].icon} ${MODES[k].label}</button>`)}</div></div>
      ${err ? html`<div class="card">${emptyBox("📍", err)}</div>` : !board ? html`<div class="card mu">Lädt …</div>` : !rows.length ? html`<div class="card">${emptyBox("🤷", "Keine Abfahrten gefunden.")}</div>` : html`
      <div class="card list bd">${rows.map(({ j, r }, i) => html`<button class="li tap bd-row ${r.cancelled ? "gone" : ""}" data-bj="${i}">
        <div class="bd-t"><b>${hm(j.stop.departure, st?.tz)}</b>${r.delay > 0 ? html`<span class="bad">+${r.delay}'</span>` : ""}</div>
        ${lineBadge({ category: j.category, line: j.number && !/^\d{3,}$/.test(j.number) ? j.number : "" })}
        <div class="grow ell"><b>${j.to}</b><div class="mu">${r.cancelled ? html`<span class="bad">fällt aus</span>` : r.load ? LOAD[r.load] : ""}</div></div>
        <div class="right">${r.plat ? html`<div class="bd-pl ${r.platOld ? "chg" : ""}"><span class="mu" style="font-size:12px;font-weight:500">Gl. </span>${r.plat}${r.platOld ? html` <s>${r.platOld}</s>` : ""}</div>` : ""}<div class="mu">${r.cancelled ? "" : inMin(r.dep, now)}</div></div></button>`)}</div>
      <div class="mu" style="text-align:center">Stand ${new Date(at).toLocaleTimeString("de-CH")} · aktualisiert sich alle 30 s · Antippen zum Einchecken</div>`}</div>`;
  };
  let main = null;
  const draw = () => { if (main?.isConnected) main.innerHTML = String(page()); };
  async function load() {
    if (!st || busy) return; busy = true;
    try { board = await stationboard(st.id, "", MODES[mode].api, st.tz || ""); at = Date.now(); err = ""; } catch { if (!board) err = "Abfahrten konnten nicht geladen werden."; } finally { busy = false; }
    draw();
  }
  const pickSt = (x) => { st = x; board = null; draw(); load(); };
  function here() {
    if (!navigator.geolocation) { err = "Dein Browser kann keinen Standort liefern."; return draw(); }
    navigator.geolocation.getCurrentPosition(async (p) => {
      try { near = (await nearbyStations(p.coords.latitude, p.coords.longitude)).slice(0, 5); if (!near.length) throw 0; err = ""; pickSt(near[0]); }
      catch { err = "Keine Bahnhöfe in der Nähe gefunden."; draw(); }
    }, () => { err = "Standort nicht verfügbar. Wähle den Bahnhof beim Check-in."; draw(); }, { timeout: 10000, maximumAge: 60000 });
  }
  return {
    back: "#/checkin", title: "Abfahrten", keepScroll: true,
    html: page,
    mount(m) {
      main = m;
      m.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const d = b.dataset;
        if (d.here !== undefined) here();
        else if (d.near) pickSt(near[+d.near]);
        else if (d.bmode) { mode = d.bmode; board = null; draw(); load(); }
        else if (d.bj) {
          const now = Date.now(), j = (board || []).filter((j) => boardRow(j).dep > now - 6e4)[+d.bj]; if (!j || !st) return;
          try { sessionStorage.setItem("komp-ck", JSON.stringify({ st: st.name, prev: null, when: localInput(Date.parse(j.stop.departure) - 6e4, st.tz || "Europe/Zurich"), dep: j.stop.departure, name: j.name, to: j.to, mode })); } catch { /* privat */ }
          location.hash = "#/checkin/" + encodeURIComponent(st.name);
        }
      });
      if (name) searchStations(name).then((L) => (L[0] ? pickSt(L[0]) : ((err = "Bahnhof nicht gefunden."), draw())), () => { err = "Bahnhof nicht gefunden."; draw(); });
      else here();
      const iv = setInterval(() => !document.hidden && load(), 30e3);
      return () => clearInterval(iv);
    },
  };
}
