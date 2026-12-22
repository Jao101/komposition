// «Alle Fahrten zu Träwelling senden»: abgleichen, Vorschau, dann eine nach der anderen nachtragen
import { sb } from "../api.js";
import { mine, load, allTrips } from "../store.js";
import { html, sleep } from "../lib/util.js";
import { num, dateDe } from "../lib/format.js";
import { planPush, wrongStations } from "../lib/trwl.js";
import { trwlAccount, ownStatuses, pushTrip, deleteStatus } from "../traewelling.js";

let st = { phase: "start" };
const card = (x) => html`<div class="stack set">${x}</div>`;

function page() {
  const a = trwlAccount();
  if (!a) return card(html`<div class="card"><p>Zuerst in den Einstellungen mit Träwelling verbinden.</p><a class="btn" href="#/einstellungen">Zu den Einstellungen</a></div>`);
  if (st.phase === "check") return card(html`<div class="card"><p><span class="spin"></span> Gleiche mit Träwelling ab … <b id="ps-n">${st.n || 0}</b> Fahrten dort</p></div>`);
  if (st.phase === "err") return card(html`<div class="card"><p class="bad" role="alert">Träwelling ist gerade nicht erreichbar. Versuch es später nochmals.</p><button class="btn s" data-psback>Zurück</button></div>`);
  if (st.phase === "fix" || st.phase === "fixdone") {
    const f = st.fix, done = f.ok + f.fail;
    return card(html`<div class="card"><h3>${st.phase === "fixdone" ? "Repariert ✓" : html`<span class="spin"></span> Repariere bei Träwelling`}</h3>
      <div class="pbar" role="img" aria-label="${done} von ${f.all}"><i style="width:${Math.round(done / f.all * 100)}%"></i></div>
      <p id="ps-fixprog">${num(done)} / ${num(f.all)} · ${num(f.ok)} neu gesendet</p>
      ${f.errs.length ? html`<ul class="mu" style="padding-left:18px">${f.errs.map((x) => html`<li>${dateDe(x.t.traveled_on)} ${x.t.from_station} → ${x.t.to_station}: ${x.msg || "Fehler"}</li>`)}</ul>` : ""}
      ${st.phase === "fixdone" ? html`<button class="btn" data-psagain>Nochmals abgleichen</button>` : ""}</div>`);
  }
  if (st.phase === "preview") {
    const p = st.plan, S0 = p.send, pub = S0.filter((t) => !t.is_private).length;
    const W = st.wrong || [], B = p.badTime || [];
    const bad = B.length ? html`<div class="card" id="ps-bad"><h3>${num(B.length)} ${B.length === 1 ? "Fahrt kommt" : "Fahrten kommen"} vor der Abfahrt an</h3>
      <p class="mu">Träwelling nimmt diese nicht an. Korrigiere die Zeit in der Fahrt, dann nochmals abgleichen.</p>
      <ul class="mu" style="padding-left:18px">${B.map((t) => html`<li><a href="#/fahrt/${t.id}">${dateDe(t.traveled_on)} ${t.from_station} → ${t.to_station}</a></li>`)}</ul></div>` : "";
    const fix = W.length ? html`<div class="card" id="ps-wrong"><h3>${num(W.length)} ${W.length === 1 ? "Fahrt" : "Fahrten"} mit falschem Bahnhof bei Träwelling</h3>
      <ul class="mu" style="padding-left:18px">${W.slice(0, 30).map((w) => html`<li>${dateDe(w.t.traveled_on)} ${w.t.from_station} → ${w.t.to_station}<br><small>dort: ${w.from} → ${w.to}</small></li>`)}</ul>
      <p class="mu">Die App löscht diese Check-ins bei Träwelling und sendet sie mit den richtigen Bahnhöfen neu. Likes und Kommentare dort gehen dabei verloren.</p>
      <button class="btn" data-psfix>${num(W.length)} reparieren</button></div>` : "";
    if (!S0.length) return card(html`${fix}${bad}<div class="card"><h3>Alles schon dort ✓</h3><p class="mu">${num(p.there)} Fahrten sind schon bei Träwelling${p.links.length ? `, ${p.links.length} davon eben verknüpft` : ""}.</p><a class="btn s" href="#/einstellungen">Fertig</a></div>`);
    return card(html`${fix}${bad}<div class="card"><h3>${num(S0.length)} Fahrten fehlen bei @${a.user}</h3>
      <p class="mu">${dateDe(S0[0].traveled_on)} bis ${dateDe(S0.at(-1).traveled_on)} · ${num(p.there)} schon dort${p.future ? ` · ${p.future} in der Zukunft (später)` : ""}${p.noTime ? ` · ${p.noTime} ohne Uhrzeit` : ""}</p>
      <ul class="mu set-lead" style="padding-left:18px"><li>${pub} öffentlich, ${S0.length - pub} privat, wie in Komposition.</li><li>Die App sucht zuerst den echten Zug. Findet sie ihn nicht, legt sie bei Träwelling eine eigene Fahrt an.</li><li>Lass die App offen, bis es fertig ist. Das dauert etwa ${Math.max(1, Math.round(S0.length * 2.5 / 60))} Minuten.</li><li>Löschen geht danach nur bei Träwelling von Hand.</li></ul>
      <button class="btn" data-psgo>${num(S0.length)} Fahrten senden</button> <button class="btn s" data-psback style="margin-top:8px">Abbrechen</button></div>`);
  }
  if (st.phase === "run" || st.phase === "done") {
    const r = st.res, all = st.plan.send.length, done = r.zug + r.eigen + r.there + r.fail;
    return card(html`<div class="card"><h3>${st.phase === "done" ? (st.stop ? "Angehalten" : "Fertig ✓") : html`<span class="spin"></span> Sende zu Träwelling`}</h3>
      <div class="pbar" role="img" aria-label="${done} von ${all}"><i style="width:${Math.round(done / all * 100)}%"></i></div>
      <p id="ps-prog">${num(done)} / ${num(all)}</p>
      <div class="kpis"><div class="kpi"><b>${num(r.zug)}</b><span>Zug gefunden</span></div><div class="kpi"><b>${num(r.eigen)}</b><span>eigene Fahrt</span></div><div class="kpi"><b>${num(r.there + r.fail)}</b><span>nicht gesendet</span></div></div>
      ${r.there ? html`<p class="mu">${r.there} überschneiden sich dort mit einer anderen Fahrt und wurden übersprungen.</p>` : ""}
      ${r.errs.length ? html`<details class="more"><summary>${r.fail} nicht geklappt</summary><ul class="mu" style="padding-left:18px">${r.errs.slice(0, 30).map((x) => html`<li>${dateDe(x.t.traveled_on)} ${x.t.from_station} → ${x.t.to_station}: ${x.why === "nostation" ? "Halt bei Träwelling nicht gefunden" : x.msg || "Fehler"}</li>`)}</ul></details>` : ""}
      ${st.phase === "run" ? html`<button class="btn s" data-psstop>Anhalten</button>` : html`<a class="btn" href="#/einstellungen">Fertig</a>${st.stop || r.fail ? html` <button class="btn s" data-psagain style="margin-top:8px">Nochmals abgleichen</button>` : ""}`}</div>`);
  }
  return card(html`<div class="card"><h3>Alle Fahrten zu Träwelling</h3><p class="mu set-lead">Die App schaut, welche deiner Fahrten bei Träwelling fehlen, und zeigt sie dir zuerst. Gesendet wird erst, wenn du bestätigst.</p><button class="btn" data-pscheck>Abgleichen</button></div>`);
}

export function pushView() {
  if (st.phase !== "run" && st.phase !== "fix") st = { phase: "start" };
  return {
    back: "#/einstellungen", title: "Zu Träwelling senden", html: page,
    busy: () => st.phase === "run" || st.phase === "check" || st.phase === "fix",
    mount(main) {
      const draw = () => { if (main.isConnected) main.innerHTML = String(page()); };
      const check = async () => {
        st = { phase: "check", n: 0 }; draw();
        try {
          await allTrips();
          const L = await ownStatuses((n) => { st.n = n; const el = main.querySelector("#ps-n"); if (el) el.textContent = n; });
          const Ss = L.map(([s]) => s);
          const plan = planPush(mine(), Ss);
          // direkt bei Träwelling eingecheckt (Zeit etwas anders): verknüpfen, damit sie nicht jedes Mal wieder auftauchen
          for (const { t, id } of plan.links) await sb.from("trips").update({ details: { ...(t.details || {}), trwl: id } }).eq("id", t.id);
          st = { phase: "preview", plan, wrong: wrongStations(mine(), Ss) };
          if (plan.links.length) load().catch(() => {});
        } catch { st = { phase: "err" }; }
        draw();
      };
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-pscheck],[data-psagain]")) return check();
        if (e.target.closest("[data-psback]")) { st = { phase: "start" }; return draw(); }
        if (e.target.closest("[data-psstop]")) { st.stop = true; return; }
        if (e.target.closest("[data-psfix]")) {
          const W = st.wrong || [], cache = new Map();
          st = { ...st, phase: "fix", fix: { all: W.length, ok: 0, fail: 0, errs: [] } }; draw();
          for (const { t, s } of W) {
            try { await deleteStatus(s.id); } catch (err) { if (err.status !== 404) { st.fix.fail++; st.fix.errs.push({ t, msg: "Löschen ging nicht: " + err.message }); draw(); continue; } }
            const r = await pushTrip(t, cache), details = { ...(t.details || {}) };
            if (r.ok && r.id) { details.trwl = r.id; st.fix.ok++; } else { delete details.trwl; st.fix.fail++; st.fix.errs.push({ t, msg: r.why === "nostation" ? "Halt bei Träwelling nicht gefunden (bei «Abgleichen» nochmals senden)" : r.msg || "nicht gesendet" }); }
            await sb.from("trips").update({ details }).eq("id", t.id);
            draw(); await sleep(300);
          }
          st.phase = "fixdone"; draw(); load().catch(() => {});
          return;
        }
        if (!e.target.closest("[data-psgo]")) return;
        st = { ...st, phase: "run", stop: false, res: { zug: 0, eigen: 0, there: 0, fail: 0, errs: [] } }; draw();
        const cache = new Map();
        for (const t of st.plan.send) {
          if (st.stop) break;
          const r = await pushTrip(t, cache);
          if (r.ok) {
            st.res[r.how]++;
            if (r.id) await sb.from("trips").update({ details: { ...(t.details || {}), trwl: r.id } }).eq("id", t.id);
          } else if (r.why === "there") st.res.there++;
          else { st.res.fail++; st.res.errs.push({ t, ...r }); }
          draw(); await sleep(300);
        }
        st.phase = "done"; draw(); load().catch(() => {});
      });
    },
  };
}
