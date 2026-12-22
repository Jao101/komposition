import { tagsOf } from "../lib/tags.js";
import { sb, dropSession } from "../api.js";
import { S, mine, load, allTrips, pending, flushQueue, failedCheckins, retryFailed, clearFailed, clearDevice } from "../store.js";
import { html } from "../lib/util.js";
import { toGPX } from "../lib/gpx.js";
import { toICS } from "../lib/ics.js";
import { years } from "../lib/stats.js";
import { isViaduct } from "../lib/viaduct.js";
import { parseCSV, parseDate, FIELDS, guessColumns, toCSV, unCell } from "../lib/csv.js";
import { searchStations, stationboard, formationTest } from "../api.js";
import { evuOf, realNo } from "../lib/types.js";
import { zurichDate } from "../lib/format.js";
import { pathKm } from "../lib/geo.js";
import { sleep } from "../lib/util.js";
import { toast, confirmSheet } from "../ui.js";
import { trwlAccount, mirrorOn, setMirror, connect, disconnect } from "../traewelling.js";
import { shareOn, setShare } from "../locshare.js";
import { pushSupported, pushPermission, pushState, enablePush, disablePush, setPushPrefs, testPush, serverKey, generateVapid } from "../push.js";

function trwlCard() {
  const a = trwlAccount();
  const move = html`<a class="li tap mv-cta" href="#/umzug/traewelling"><div class="grow"><b>Fahrten von Träwelling übernehmen</b><div class="mu">${a ? "Alle, auch private" : "Alle öffentlichen, ohne Verbindung"}</div></div><span class="chev">›</span></a>`;
  if (!a) return html`<p class="mu set-lead">Verbinde dein Konto: Deine Check-ins erscheinen dann auch bei Träwelling, und du kannst alle Fahrten übernehmen. Du meldest dich bei Träwelling an, Komposition sieht dein Passwort nie.</p>
    <button class="btn" data-trwlcon>Mit Träwelling verbinden</button><div class="list" style="margin-top:10px">${move}</div>`;
  return html`<p style="margin:0 0 8px">✓ Verbunden${a.user ? html` als <b>@${a.user}</b>` : ""}</p>
    <label class="chk set-chk"><input type="checkbox" id="trwlmirror" ${mirrorOn() ? "checked" : ""}>Neue Check-ins auch bei Träwelling</label>
    <p class="mu set-lead">Die App sucht dort denselben Zug. Private Fahrten bleiben auch dort privat.</p>
    <div class="list">${move}<a class="li tap" href="#/zu-traewelling" data-topush><div class="grow"><b>Alle Fahrten zu Träwelling senden</b><div class="mu">Was dort fehlt, wird nachgetragen</div></div><span class="chev">›</span></a>
      <a class="li tap" href="#/traewelling-sichtbar" data-tovis><div class="grow"><b>Fahrten bei Träwelling öffentlich machen</b><div class="mu">Wenn sie dort nur Follower sehen</div></div><span class="chev">›</span></a>
      <a class="li tap" href="#/traewelling-linien" data-toline><div class="grow"><b>Linien bei Träwelling verbessern</b><div class="mu">Zwischenhalte statt gerader Linie</div></div><span class="chev">›</span></a></div>
    <button class="btn g sm" data-trwloff style="margin-top:8px">Trennen</button>
    <p class="mu" style="font-size:var(--fs-xs);margin:6px 0 0">Trennen löscht den Zugang auf diesem Gerät. Ganz entfernen kannst du ihn bei Träwelling unter Einstellungen → Anwendungen.</p>`;
}

export function settingsView() {
  const q = pending().length, bad = failedCheckins();
  const page = () => html`<div class="stack set">
    ${bad.length ? html`<div class="card"><b>${bad.length} Check-in${bad.length > 1 ? "s" : ""} abgelehnt</b><div class="mu">${bad.map((x) => `${x.row.from_station} → ${x.row.to_station}: ${x.error}`).join(" · ")}</div><div class="row" style="margin-top:8px"><button class="btn s" data-retryfail>Nochmals versuchen</button><button class="btn s" data-clearfail>Verwerfen</button></div></div>` : ""}
    ${q ? html`<div class="card"><b>${q} Check-in${q > 1 ? "s" : ""} warten auf Netz</b><div class="mu">Sie werden automatisch gesendet, sobald du online bist. Nachträglich gibt es nur 1 Punkt.</div><button class="btn s" data-flush style="margin-top:8px">Jetzt senden</button></div>` : ""}

    <h2 class="sec">Mitteilungen</h2>
    <div class="card" id="pushcard"><p class="mu set-lead">Aufs Handy, auch wenn die App zu ist. Auf dem iPhone nur, wenn Komposition auf dem Home-Bildschirm installiert ist.</p><div id="pushbody" class="mu">…</div></div>

    <h2 class="sec">Privatsphäre</h2>
    <div class="card"><label class="chk set-chk"><input type="checkbox" id="locshare" ${shareOn() ? "checked" : ""}>Standort während der Fahrt teilen</label>
      <p class="mu set-lead" style="margin-top:4px">Andere sehen dich auf der Karte, nur solange du eingecheckt bist.</p>
      <details class="more"><summary>Mehr erfahren</summary><p class="mu">Solange du eingecheckt bist und die App offen ist, sehen alle Mitglieder auf der Karte, wo du gerade bist. Nur der letzte Standort wird gespeichert, kein Verlauf. Nie bei privaten Fahrten. Nach der Ankunft wird er gelöscht, spätestens 20 Minuten nach dem letzten Punkt.</p></details></div>

    <h2 class="sec">Konto</h2>
    <div class="card set-acc">
      <div class="row"><div class="grow"><div class="mu">Angemeldet als</div><b>${S.name || "Unbekannt"}</b></div></div>
      <form id="pwform" class="set-part"><label class="f" for="newpw">Passwort setzen</label><p class="mu set-lead">Damit meldest du dich in der Homescreen-App ohne Mail an.</p><div class="row"><input id="newpw" class="grow" type="password" minlength="8" autocomplete="new-password" placeholder="Mindestens 8 Zeichen" required><button class="btn s sm">Speichern</button></div></form>
      <button class="set-out" data-out>Abmelden</button></div>

    <h2 class="sec">Träwelling</h2>
    <div class="card" id="trwlcard">${trwlCard()}</div>

    <h2 class="sec">Meine Daten</h2>
    <a class="card tap mv-cta" href="#/umzug/viaduct" data-viaduct><div class="grow"><b>Fahrten von Viaduct übernehmen</b><div class="mu">Mit der CSV-Datei aus Viaduct, ohne Spalten zuordnen</div></div><span class="chev">›</span></a>
    <div class="card"><h3>Exportieren</h3><div class="set-btns"><button class="btn s sm" data-export>Als CSV</button><button class="btn s sm" data-gpx>Als GPX (Karten-Apps)</button></div>
      <p class="mu set-lead" style="margin-top:12px">Als Kalender: jede Fahrt wird ein Termin (Google, Apple, Outlook).</p><div class="row"><select id="ics-year" class="grow" aria-label="Zeitraum für Kalender"><option value="">Alle Fahrten</option>${years(mine()).map((y) => html`<option>${y}</option>`)}</select><button class="btn s sm" data-ics>Als Kalender (.ics)</button></div>
      <div class="set-part"><h3>Importieren</h3><p class="mu set-lead">CSV aus Excel, dem eigenen Export oder anderen Apps. Für Viaduct gibt es oben einen eigenen Weg. Importierte Fahrten sind zuerst nur für dich sichtbar.</p>
      <input type="file" id="file" class="set-file" accept=".csv,.tsv,.txt" aria-label="CSV-Datei wählen" tabindex="-1"><label for="file" class="btn s sm" id="filebtn" tabindex="0" role="button">CSV-Datei wählen</label><span class="mu" id="filename"></span><div id="mapping"></div></div></div>

    <h2 class="sec">Kollegen einladen</h2>
    <div class="card"><p class="mu set-lead">Jeder Link gilt 7 Tage und für eine Person.</p><button class="btn s" data-invite>Einladungslink erstellen</button>
      <div id="invout" hidden><label class="f">Link</label><input id="invlink" readonly><button class="btn s" data-copy>Kopieren</button></div></div>

    <h2 class="sec">Über</h2>
    <div class="card"><p class="mu" style="margin:0">Komposition ist freie Software unter der Lizenz AGPL-3.0. <a href="https://github.com/Jao101/komposition" target="_blank" rel="noopener">Quellcode und Kontakt auf GitHub</a>.</p>
      <p class="mu" style="margin:8px 0 0">Fahrplan Schweiz: transport.opendata.ch, search.ch, opentransportdata.swiss. Landesgrenze: swisstopo. Fahrplan Ausland: <a href="https://transitous.org" target="_blank" rel="noopener">Transitous</a> (<a href="https://transitous.org/sources/" target="_blank" rel="noopener">Datenquellen</a>). Karte und Strecken: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende, BRouter. Zugänge am Perron: Treppen und Lifte aus OpenStreetMap (ODbL), Sektortafeln der SBB (data.sbb.ch). «Schweiz freifahren»: Schienennetz vom Bundesamt für Verkehr BAV, Kantonsgrenzen von swisstopo.</p></div>

    <details class="card dev" id="dev"><summary>Für Entwickler</summary>
      <div class="set-part"><h3>Schlüssel für Mitteilungen</h3><p class="mu set-lead">Erzeugt die zwei VAPID-Schlüssel für den Server. Sie entstehen nur auf diesem Handy und werden nirgends hingeschickt.</p>
        <button class="btn s sm" data-vapid>Schlüssel erzeugen</button><div id="vapidout"></div></div>
      <div class="set-part"><h3>Fahrzeugsuche testen</h3><p class="mu set-lead">Fragt für die nächsten Züge ab einem Bahnhof die Formationsdaten ab und zeigt, was der Dienst antwortet.</p>
        <label class="f" for="ft-st">Bahnhof</label><input id="ft-st" value="Arth-Goldau">
        <label class="f" for="ft-evu">Betreiber</label><select id="ft-evu">${["SOB", "SBBP", "BLSP", "THURBO", "RhB", "ZB", "SZU", "MBC", "TPF", "TRN"].map((e) => html`<option>${e}</option>`)}</select>
        <button class="btn s" data-ftest style="margin-top:8px">Testen</button><div id="ft-out" class="list" style="margin-top:8px"></div></div></details></div>`;
  return {
    back: "#/ich", title: "Einstellungen", html: page, busy: () => true,
    mount(main) {
      let rows = [];
      // Mitteilungen: Zustand dieses Geräts anzeigen
      const pushBody = async () => {
        const box = main.querySelector("#pushbody"); if (!box) return;
        if (!pushSupported()) { box.textContent = "Dieser Browser kann keine Mitteilungen empfangen."; return; }
        const st = await pushState().catch(() => null);
        if (!st && (await serverKey().catch(() => "?")) === null) {
          // Server noch ohne Schlüssel: erzeugen geht unten unter «Für Entwickler», der Besitzer kopiert sie selbst in Supabase
          box.className = "";
          box.innerHTML = String(html`<p class="mu" style="margin:0 0 8px">Mitteilungen sind auf dem Server noch nicht eingerichtet. Es fehlen zwei Schlüssel.</p>
            <button class="btn s sm" data-opendev>Schlüssel einrichten</button>`);
          return;
        }
        if (!st) {
          box.className = "";
          box.innerHTML = String(html`${pushPermission() === "denied" ? html`<p class="mu" style="margin:0 0 8px">Mitteilungen sind für Komposition blockiert. Erlaube sie in den Einstellungen des Browsers (Website-Einstellungen → Benachrichtigungen).</p>` : ""}<button class="btn" data-pushon>Mitteilungen einschalten</button>`);
          return;
        }
        const p = st.prefs || {};
        box.className = "";
        box.innerHTML = String(html`<label class="chk" style="min-height:40px;margin-top:0"><input type="checkbox" data-pp="checkin" ${p.checkin !== false ? "checked" : ""}>Check-ins von Leuten, denen ich folge</label>
          <label class="chk" style="min-height:40px;margin-top:0"><input type="checkbox" data-pp="social" ${p.social !== false ? "checked" : ""}>Likes und Kommentare zu meinen Fahrten</label>
          <label class="chk" style="min-height:40px;margin-top:0"><input type="checkbox" data-pp="live" ${p.live !== false ? "checked" : ""}>Während meiner Fahrt: Verspätung, Gleisänderung, Ausfall, gleich da</label>
          <label class="chk" style="min-height:40px;margin-top:0"><input type="checkbox" data-pp="ticker" ${p.ticker !== false ? "checked" : ""}>Live-Mitteilung während der Fahrt (nächster Halt, ohne Ton)</label>
          <label class="chk" style="min-height:40px;margin-top:0"><input type="checkbox" data-pp="sx" ${p.sx !== false ? "checked" : ""}>Störungen auf meiner Fahrt und an meinen Bahnhöfen</label>
          <div class="row" style="margin-top:8px;gap:8px"><button class="btn s sm" data-pushtest>Test senden</button><button class="btn g sm" data-pushoff>Ausschalten</button></div>`);
      };
      pushBody();
      main.addEventListener("change", async (e) => {
        if (!e.target.matches("[data-pp]")) return;
        const prefs = Object.fromEntries([...main.querySelectorAll("[data-pp]")].map((x) => [x.dataset.pp, x.checked]));
        await setPushPrefs(prefs); toast("Gespeichert");
      });
      main.addEventListener("change", (e) => { if (e.target.id === "trwlmirror") { setMirror(e.target.checked); toast(e.target.checked ? "Check-ins gehen auch an Träwelling" : "Check-ins nur noch in Komposition"); } });
      main.querySelector("#locshare")?.addEventListener("change", (e) => { setShare(e.target.checked); toast(e.target.checked ? "Standort wird während der Fahrt geteilt" : "Standort wird nicht mehr geteilt"); });
      main.addEventListener("click", async (e) => {
        const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
        if (d.trwlcon !== undefined) { b.disabled = true; return connect("#/einstellungen"); }
        if (d.trwloff !== undefined) { disconnect(); main.querySelector("#trwlcard").innerHTML = String(trwlCard()); return toast("Träwelling getrennt"); }
        if (d.opendev !== undefined) { const dev = main.querySelector("#dev"); dev.open = true; dev.scrollIntoView({ block: "start" }); }
        else if (d.out !== undefined) {
          const n = pending().length + failedCheckins().length;
          if (n && !(await confirmSheet("Trotzdem abmelden?", `${n === 1 ? "1 Check-in ist" : n + " Check-ins sind"} noch nicht gesendet und ${n === 1 ? "geht" : "gehen"} beim Abmelden verloren.`, "Abmelden"))) return;
          b.disabled = true;
          const wait = new Promise((r) => setTimeout(r, 5000)); // ohne Netz nicht hängen bleiben
          await Promise.race([disablePush().catch(() => {}), wait]);
          const r = await Promise.race([sb.auth.signOut().catch((error) => ({ error })), wait.then(() => ({ error: true }))]);
          S.me = null; await clearDevice(); dropSession();
          location.hash = "#/"; if (r.error) location.reload(); // Server nicht erreicht: hier trotzdem abgemeldet
        }
        else if (d.pushon !== undefined) { b.disabled = true; try { await enablePush(); toast("Mitteilungen sind an"); } catch (err) { toast(err.message); } b.disabled = false; pushBody(); }
        else if (d.vapid !== undefined) {
          const k = await generateVapid();
          main.querySelector("#vapidout").innerHTML = String(html`<ol class="mu" style="padding-left:18px;margin:10px 0 0">
            <li>Öffne im Browser supabase.com → dein Projekt → <b>Edge Functions</b> → <b>Secrets</b>.</li>
            <li>Lege <b>VAPID_PUBLIC_KEY</b> an und füge diesen Wert ein:<div class="row" style="gap:6px;margin:4px 0"><input readonly value="${k.publicKey}" aria-label="Public Key" class="grow"><button class="btn s sm" data-copyv="${k.publicKey}">Kopieren</button></div></li>
            <li>Lege <b>VAPID_PRIVATE_KEY</b> an und füge diesen Wert ein (geheim, niemandem schicken):<div class="row" style="gap:6px;margin:4px 0"><input readonly value="${k.privateKey}" aria-label="Private Key" class="grow"><button class="btn s sm" data-copyv="${k.privateKey}">Kopieren</button></div></li>
            <li>Speichern, dann diese Seite neu öffnen und «Mitteilungen einschalten» antippen.</li></ol>
            <p class="mu" style="margin:8px 0 0">Wichtig: beide Werte aus <b>demselben</b> Durchgang verwenden. Erst eintragen, dann die Seite verlassen.</p>`);
        }
        else if (d.copyv) { try { await navigator.clipboard.writeText(d.copyv); toast("Kopiert"); } catch { b.previousElementSibling?.select(); toast("Markiert: jetzt kopieren"); } }
        else if (d.pushoff !== undefined) { await disablePush().catch(() => {}); toast("Mitteilungen aus"); pushBody(); }
        else if (d.pushtest !== undefined) { try { const r = await testPush(); toast(r.sent ? "Test gesendet" : "Kein Gerät erreicht"); } catch (err) { toast(err.message); } }
        else if (d.retryfail !== undefined) { retryFailed(); const n = await flushQueue(); toast(n ? `${n} Check-in(s) gesendet` : "Wieder vorgemerkt"); location.hash = "#/einstellungen"; }
        else if (d.clearfail !== undefined) { clearFailed(); b.closest(".card")?.remove(); toast("Verworfen"); }
        else if (d.flush !== undefined) { const n = await flushQueue(); toast(n ? `${n} Check-in(s) gesendet` : "Nichts gesendet (offline?)"); location.hash = "#/"; }
        else if (d.invite !== undefined) { const { data, error } = await sb.rpc("create_invite"); if (error) return toast(error.message); main.querySelector("#invlink").value = location.origin + location.pathname + "?einladung=" + data; main.querySelector("#invout").hidden = false; }
        else if (d.copy !== undefined) { try { await navigator.clipboard.writeText(main.querySelector("#invlink").value); toast("Link kopiert"); } catch { main.querySelector("#invlink").select(); } }
        else if (d.export !== undefined) {
          await allTrips();
          const R = [["Datum", "Von", "Nach", "Zug", "Typ", "Fahrzeuge", "km", "Verspätung", "Notiz", "Tags", "Ticket kontrolliert"], ...mine().map((t) => [t.traveled_on, t.from_station, t.to_station, t.train, t.vehicle_type, t.vehicle_numbers.join(" / "), t.km, t.delay_min, t.note, tagsOf(t).join(" "), t.details?.checked ? "ja" : ""])];
          const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([toCSV(R)], { type: "text/csv" })); a.download = "komposition-fahrten.csv"; a.click();
        } else if (d.gpx !== undefined) {
          await allTrips();
          const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([toGPX(mine())], { type: "application/gpx+xml" })); a.download = "komposition-fahrten.gpx"; a.click();
        } else if (d.ics !== undefined) {
          await allTrips();
          const y = main.querySelector("#ics-year").value, list = mine().filter((t) => !y || t.traveled_on?.startsWith(y));
          if (!list.length) return toast("Keine Fahrten im Zeitraum");
          const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([toICS(list)], { type: "text/calendar" })); a.download = `komposition-fahrten${y ? "-" + y : ""}.ics`; a.click();
          toast(`${list.length} Fahrt${list.length > 1 ? "en" : ""} als Kalender`);
        } else if (d.doimport !== undefined) doImport(b);
        else if (d.ftest !== undefined) formTest(main, b);
        else if (d.ftraw) { try { await navigator.clipboard.writeText(JSON.stringify(ftRaw[d.ftraw], null, 1)); toast("Kopiert. Du kannst es mir schicken."); } catch { toast("Kopieren nicht möglich."); } }
      });
      main.querySelector("#pwform").onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: main.querySelector("#newpw").value }); if (error) return toast(error.message); e.target.reset(); toast("Passwort gespeichert"); };
      // Eigener Knopf statt des Browser-Dateifelds (sonst englisch beschriftet): Enter und Leertaste öffnen die Auswahl
      main.querySelector("#filebtn").onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); main.querySelector("#file").click(); } };
      main.querySelector("#file").onchange = async (e) => {
        const f = e.target.files[0], map = main.querySelector("#mapping"); if (!f) return;
        main.querySelector("#filename").textContent = f.name;
        rows = parseCSV(await f.text());
        if (rows.length && isViaduct(rows[0])) { map.innerHTML = String(html`<p>Das ist eine Viaduct-Datei. Über <a href="#/umzug/viaduct" style="text-decoration:underline">Fahrten von Viaduct übernehmen</a> kommt alles mit, auch Verkehrsmittel und Zeiten.</p>`); return; }
        if (rows.length < 2) { map.innerHTML = '<p class="mu">In der Datei stehen keine Fahrten.</p>'; return; }
        const g = guessColumns(rows[0]);
        map.innerHTML = String(html`${FIELDS.map(([k, n]) => html`<label class="f">${n}</label><select data-k="${k}"><option value="-1">– nicht importieren –</option>${rows[0].map((c, i) => html`<option value="${i}" ${i === g[k] ? "selected" : ""}>${c}</option>`)}</select>`)}
          <p class="mu">${rows.length - 1} Zeilen gefunden. Prüfe die Spalten.</p><button type="button" class="btn" data-doimport>Importieren</button>`);
      };
      async function doImport(btn) {
        const M = {}; main.querySelectorAll("#mapping select").forEach((s) => (M[s.dataset.k] = +s.value));
        if (M.date < 0 || M.from < 0 || M.to < 0) return toast("Datum, Von und Nach müssen zugeordnet sein.");
        btn.disabled = true; await allTrips();
        const g = (r, k) => (M[k] < 0 ? "" : unCell(r[M[k]])), C = {}, T = []; let skip = 0, dup = 0;
        const key = (t) => [t.traveled_on, t.from_station, t.to_station, t.train].join("|").toLowerCase(), have = new Set(mine().map(key));
        const data = rows.slice(1);
        for (const [i, r] of data.entries()) {
          btn.textContent = `Lese ${i + 1} / ${data.length} …`;
          const d = parseDate(g(r, "date")), a = g(r, "from"), bb = g(r, "to");
          if (!d || !a || !bb) { skip++; continue; }
          const s = [];
          for (const n of [a, bb]) {
            if (!(n in C)) { try { const x = (await searchStations(n))[0]; C[n] = x ? { n: x.name, c: [x.coordinate.x, x.coordinate.y] } : { n, c: null }; } catch { C[n] = { n, c: null }; } await sleep(350); }
            s.push(C[n]);
          }
          const t = { traveled_on: d, from_station: s[0].n, to_station: s[1].n, stops: s, km: pathKm(s), rider: S.name, train: g(r, "train"), vehicle_type: g(r, "typ"), vehicle_numbers: g(r, "nrs").split(/[,\/]/).map((x) => x.trim()).filter(Boolean), note: g(r, "note").slice(0, 300), is_private: true };
          if (have.has(key(t))) { dup++; continue; } have.add(key(t)); T.push(t);
        }
        if (T.length) { const { error } = await sb.from("trips").insert(T); if (error) { btn.disabled = false; btn.textContent = "Importieren"; return toast(error.message); } }
        main.querySelector("#mapping").innerHTML = `<p>${T.length} Fahrten importiert${dup ? `, ${dup} waren schon da` : ""}${skip ? `, ${skip} Zeilen übersprungen (Datum oder Bahnhof fehlt)` : ""}.</p>`;
        main.querySelector("#file").value = ""; main.querySelector("#filename").textContent = ""; await load();
      }
    },
  };
}

const ftRaw = {};
async function formTest(main, btn) {
  const out = main.querySelector("#ft-out"), evu = main.querySelector("#ft-evu").value, q = main.querySelector("#ft-st").value.trim();
  btn.disabled = true; out.innerHTML = String(html`<div class="mu"><span class="spin"></span> Suche Züge …</div>`);
  try {
    const st = (await searchStations(q))[0]; if (!st) { out.textContent = "Bahnhof nicht gefunden."; return; }
    const board = await stationboard(st.id, "", "train");
    const seen = new Set(), list = board.filter((j) => evuOf(j.operator) === evu && realNo(j) && !seen.has(realNo(j)) && seen.add(realNo(j))).slice(0, 6);
    if (!list.length) { out.textContent = `Keine Züge von ${evu} ab ${st.name} gefunden.`; return; }
    out.innerHTML = "";
    for (const j of list) {
      const no = realNo(j), r = await formationTest({ evu, date: zurichDate(j.stop.departure), train: no }).catch((e) => ({ ok: false, msg: e.message }));
      const res = r.ok ? (r.units.length ? r.units.join(", ") : r.coaches ? `nur Wagen (${r.coaches})` : "keine Fahrzeuge in der Antwort") : `Fehler: ${r.status || ""} ${r.msg || ""}`;
      out.insertAdjacentHTML("beforeend", String(html`<div class="li" style="padding:6px 0"><div class="grow"><b>${j.name || j.category} · Zug ${no}</b> → ${j.to}<div class="mu">${res}</div></div>${r.raw ? html`<button type="button" class="btn g s" data-ftraw="${no}">Rohdaten</button>` : ""}</div>`));
      if (r.raw) ftRaw[no] = r.raw;
    }
  } catch (e) { out.textContent = "Fehler: " + e.message; }
  finally { btn.disabled = false; }
}
