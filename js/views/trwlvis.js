// «Fahrten bei Träwelling öffentlich machen»: schauen, was dort nicht alle sehen, Vorschau, dann einzeln umstellen
import { html, sleep } from "../lib/util.js";
import { num, dateDe } from "../lib/format.js";
import { hiddenStatuses } from "../lib/trwl.js";
import { trwlAccount, statusList, makePublic, defaultVisibility } from "../traewelling.js";

let st = { phase: "start" }, draw = () => {}; // draw: immer die gerade offene Seite, auch wenn man während des Umstellens weg war
const card = (x) => html`<div class="stack set">${x}</div>`;
const n1 = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const picked = () => (st.priv ? [...st.h.limited, ...st.h.priv] : st.h.limited);

function page() {
  if (!trwlAccount() && st.phase !== "run" && st.phase !== "done") return card(html`<div class="card"><p>Zuerst in den Einstellungen mit Träwelling verbinden.</p><a class="btn" href="#/einstellungen">Zu den Einstellungen</a></div>`);
  if (st.phase === "check") return card(html`<div class="card"><p><span class="spin"></span> Schaue bei Träwelling nach … <b id="tv-n">${st.n || 0}</b> Fahrten</p></div>`);
  if (st.phase === "err") return card(html`<div class="card"><p class="bad" role="alert">Träwelling ist gerade nicht erreichbar. Versuch es später nochmals.</p><button class="btn s" data-tvcheck>Nochmals</button></div>`);
  // Neue Fahrten, die man direkt bei Träwelling eincheckt, richten sich nach dieser Einstellung dort (die App darf sie nicht ändern)
  const std = st.def > 1 ? html`<div class="card" id="tv-default"><h3>Auch neue Fahrten</h3><p class="mu set-lead">Checkst du direkt bei Träwelling ein, ist deine Standard-Sichtbarkeit dort nicht öffentlich. Stell sie dort in den Einstellungen unter «Standard-Sichtbarkeit» auf «Öffentlich».</p>
    <a class="btn s" href="https://traewelling.de/settings" target="_blank" rel="noopener">Einstellungen bei Träwelling</a></div>` : "";
  if (st.phase === "preview") {
    const { limited: L, priv: P } = st.h, k = picked().length;
    if (!L.length && !P.length) return card(html`<div class="card"><h3>Alle können alles sehen</h3><p class="mu">${n1(st.all, "Fahrt ist", "Fahrten sind")} bei Träwelling sichtbar.</p><a class="btn s" href="#/einstellungen">Fertig</a></div>${std}`);
    return card(html`<div class="card"><h3>${n1(L.length, "Fahrt sehen", "Fahrten sehen")} nicht alle</h3>
      <p class="mu set-lead">Von ${num(st.all)} Fahrten bei Träwelling sind ${num(L.length)} nur für Follower oder andere Gruppen sichtbar. Öffentlich heisst: Alle im Internet sehen, wann du wo unterwegs warst, samt Text.</p>
      ${P.length ? html`<label class="chk"><input type="checkbox" id="tv-priv" ${st.priv ? "checked" : ""}>Auch ${n1(P.length, "private Fahrt", "private Fahrten")}, die nur du siehst</label>` : ""}
      ${k ? html`<button class="btn" data-tvgo>${n1(k, "Fahrt", "Fahrten")} öffentlich machen</button>` : ""} <a class="btn s" href="#/einstellungen" style="margin-top:8px">Abbrechen</a></div>${std}`);
  }
  if (st.phase === "run" || st.phase === "done") {
    const r = st.res, done = r.ok + r.errs.length;
    return card(html`<div class="card"><h3>${st.phase === "run" ? html`<span class="spin"></span> Stelle um` : st.stop || r.logout ? "Angehalten" : "Fertig"}</h3>
      <div class="pbar" role="img" aria-label="${done} von ${r.all}"><i style="width:${Math.round(done / r.all * 100)}%"></i></div>
      <p id="tv-prog">${num(r.ok)} von ${num(r.all)} sind jetzt öffentlich.</p>
      ${r.logout ? html`<p class="bad" role="alert">Die Verbindung zu Träwelling ist abgelaufen. Bitte in den Einstellungen neu verbinden.</p>` : ""}
      ${r.errs.length ? html`<details class="more"><summary>${num(r.errs.length)} nicht geklappt</summary><ul class="mu" style="padding-left:18px">${r.errs.slice(0, 30).map((s) => html`<li>${s.checkin?.origin?.departurePlanned ? dateDe(s.checkin.origin.departurePlanned.slice(0, 10)) : ""} ${s.checkin?.origin?.station?.name || ""} → ${s.checkin?.destination?.station?.name || ""}</li>`)}</ul></details>` : ""}
      ${st.phase === "run" ? html`<p class="mu">Lass die App offen, bis es fertig ist.</p><button class="btn s" data-tvstop>Anhalten</button>` : html`<a class="btn" href="#/einstellungen">Fertig</a>${done < r.all || r.errs.length ? html` <button class="btn s" data-tvcheck style="margin-top:8px">Nochmals schauen</button>` : ""}`}</div>${st.phase === "done" ? std : ""}`);
  }
  return card(html`<div class="card"><h3>Fahrten für alle sichtbar machen</h3><p class="mu set-lead">Die App schaut, welche deiner Fahrten bei Träwelling nicht alle sehen können. Umgestellt wird erst, wenn du bestätigst.</p><button class="btn" data-tvcheck>Nachschauen</button></div>`);
}

export function trwlVisView() {
  if (st.phase !== "run") st = { phase: "start" };
  return {
    back: "#/einstellungen", title: "Sichtbar bei Träwelling", html: page,
    busy: () => st.phase === "run" || st.phase === "check",
    mount(main) {
      draw = () => { if (main.isConnected) main.innerHTML = String(page()); };
      main.addEventListener("change", (e) => { if (e.target.id === "tv-priv") { st.priv = e.target.checked; draw(); } });
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-tvstop]")) { st.stop = true; return; }
        if (e.target.closest("[data-tvcheck]")) {
          st = { phase: "check", n: 0 }; draw();
          try {
            const def = await defaultVisibility();
            const L = await statusList((n) => { st.n = n; const el = main.querySelector("#tv-n"); if (el) el.textContent = n; });
            st = { phase: "preview", def, all: L.length, h: hiddenStatuses(L), priv: false };
          } catch { st = { phase: "err" }; }
          return draw();
        }
        if (!e.target.closest("[data-tvgo]") || st.phase !== "preview") return;
        const L = picked(); st = { ...st, phase: "run", stop: false, res: { all: L.length, ok: 0, errs: [] } }; draw();
        for (const s of L) {
          if (st.stop) break;
          const r = await makePublic(s.id);
          if (r === "logout") { st.res.logout = true; break; }
          if (r === "ok") st.res.ok++; else st.res.errs.push(s);
          draw(); await sleep(400); // Träwelling erlaubt 500 Anfragen in 5 Minuten
        }
        st.phase = "done"; draw();
      });
    },
  };
}
