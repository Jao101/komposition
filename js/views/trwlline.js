// «Linien bei Träwelling verbessern»: eigene Fahrten dort haben nur Start und Ziel (gerade Linie); Zwischenhalte nachtragen
import { html, sleep } from "../lib/util.js";
import { num, dateDe } from "../lib/format.js";
import { mine, allTrips } from "../store.js";
import { straightTrips } from "../lib/trwl.js";
import { trwlAccount, statusList, manualTrips, addMidStops } from "../traewelling.js";

let st = { phase: "start" }, draw = () => {}; // draw: immer die gerade offene Seite, auch wenn man währenddessen weg war
const card = (x) => html`<div class="stack set">${x}</div>`;
const n1 = (n) => `${num(n)} ${n === 1 ? "Fahrt" : "Fahrten"}`;

function page() {
  if (!trwlAccount() && st.phase !== "run" && st.phase !== "done") return card(html`<div class="card"><p>Zuerst in den Einstellungen mit Träwelling verbinden.</p><a class="btn" href="#/einstellungen">Zu den Einstellungen</a></div>`);
  if (st.phase === "check") return card(html`<div class="card"><p><span class="spin"></span> Schaue bei Träwelling nach … <b id="tl-n">${st.n || 0}</b> Fahrten</p></div>`);
  if (st.phase === "err") return card(html`<div class="card"><p class="bad" role="alert">Träwelling ist gerade nicht erreichbar. Versuch es später nochmals.</p><button class="btn s" data-tlcheck>Nochmals</button></div>`);
  if (st.phase === "preview") {
    const k = st.L.length, rest = st.none ? html`<p class="mu">${n1(st.none)} ohne Halt dazwischen ${st.none === 1 ? "bleibt" : "bleiben"} dort eine gerade Linie.</p>` : "";
    if (!k) return card(html`<div class="card"><h3>Nichts zu verbessern</h3><p class="mu">Bei keiner Fahrt fehlen Zwischenhalte.</p>${rest}<a class="btn s" href="#/einstellungen">Fertig</a></div>`);
    return card(html`<div class="card"><h3>${n1(k)} mit gerader Linie</h3>
      <p class="mu set-lead">Die App trägt bei Träwelling die Zwischenhalte nach. Die Linie geht dann von Halt zu Halt. Likes und Kommentare bleiben. Fehlt bei einem Halt die Zeit, wird sie geschätzt.</p>${rest}
      <button class="btn" data-tlgo>${n1(k)} verbessern</button> <a class="btn s" href="#/einstellungen" style="margin-top:8px">Abbrechen</a></div>`);
  }
  if (st.phase === "run" || st.phase === "done") {
    const r = st.res, done = r.ok + r.errs.length;
    return card(html`<div class="card"><h3>${st.phase === "run" ? html`<span class="spin"></span> Trage Halte nach` : st.stop || r.logout ? "Angehalten" : "Fertig"}</h3>
      <div class="pbar" role="img" aria-label="${done} von ${r.all}"><i style="width:${Math.round(done / r.all * 100)}%"></i></div>
      <p id="tl-prog">${num(r.ok)} von ${num(r.all)} verbessert, ${num(r.stops)} ${r.stops === 1 ? "Halt" : "Halte"} nachgetragen.</p>
      ${r.logout ? html`<p class="bad" role="alert">Die Verbindung zu Träwelling ist abgelaufen. Bitte in den Einstellungen neu verbinden.</p>` : ""}
      ${r.errs.length ? html`<details class="more"><summary>${num(r.errs.length)} nicht geklappt</summary><ul class="mu" style="padding-left:18px">${r.errs.slice(0, 30).map(({ t, msg }) => html`<li>${dateDe(t.traveled_on)} ${t.from_station} → ${t.to_station}: ${msg}</li>`)}</ul></details>` : ""}
      ${st.phase === "run" ? html`<p class="mu">Lass die App offen, bis es fertig ist.</p><button class="btn s" data-tlstop>Anhalten</button>` : html`<a class="btn" href="#/einstellungen">Fertig</a>${done < r.all || r.errs.length ? html` <button class="btn s" data-tlcheck style="margin-top:8px">Nochmals schauen</button>` : ""}`}</div>`);
  }
  return card(html`<div class="card"><h3>Linien verbessern</h3><p class="mu set-lead">Fand die App bei Träwelling den Zug nicht, steht dort nur eine gerade Linie. Die App schaut, bei welchen Fahrten sie Zwischenhalte nachtragen kann. Geändert wird erst, wenn du bestätigst.</p><button class="btn" data-tlcheck>Nachschauen</button></div>`);
}

export function trwlLineView() {
  if (st.phase !== "run") st = { phase: "start" };
  return {
    back: "#/einstellungen", title: "Linien bei Träwelling", html: page,
    busy: () => st.phase === "run" || st.phase === "check",
    mount(main) {
      draw = () => { if (main.isConnected) main.innerHTML = String(page()); };
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-tlstop]")) { st.stop = true; return; }
        if (e.target.closest("[data-tlcheck]")) {
          st = { phase: "check", n: 0 }; draw();
          try {
            await allTrips();
            const M = await manualTrips(), S = await statusList((n) => { st.n = n; const el = document.querySelector("#tl-n"); if (el) el.textContent = n; });
            st = { phase: "preview", ...straightTrips(mine(), S, M) };
          } catch { st = { phase: "err" }; }
          return draw();
        }
        if (!e.target.closest("[data-tlgo]") || st.phase !== "preview") return;
        const cache = new Map(); st = { ...st, phase: "run", stop: false, res: { all: st.L.length, ok: 0, stops: 0, errs: [] } }; draw();
        for (const x of st.L) {
          if (st.stop) break;
          const r = await addMidStops(x, cache); st.res.stops += r.n;
          if (r.logout) { st.res.logout = true; break; }
          if (r.n) st.res.ok++; else st.res.errs.push({ t: x.t, msg: r.msg || "Halte dort nicht gefunden" });
          draw(); await sleep(300);
        }
        st.phase = "done"; draw();
      });
    },
  };
}
