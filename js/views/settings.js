import { tagsOf } from "../lib/tags.js";
import { PUSH_GROUPS, groupOn, setGroup } from "../lib/pushprefs.js";
import { sb, dropSession } from "../api.js";
import { S, mine, allTrips, pending, flushQueue, failedCheckins, retryFailed, clearFailed, clearDevice } from "../store.js";
import { html } from "../lib/util.js";
import { toCSV } from "../lib/csv.js";
import { toast, confirmSheet, sheet } from "../ui.js";
import { trwlAccount, mirrorOn, setMirror, connect, disconnect, forget, saveLink } from "../traewelling.js";
import { shareOn, setShare } from "../locshare.js";
import { pushSupported, pushPermission, pushState, enablePush, disablePush, setPushPrefs, testPush, serverKey } from "../push.js";

function trwlCard() {
  const a = trwlAccount();
  if (!a) return html`<p class="mu set-lead">Verbinde dein Konto: Deine Check-ins erscheinen dann auch bei Träwelling. Du meldest dich bei Träwelling an, Komposition sieht dein Passwort nie. Die Verbindung wird in deinem Konto gespeichert.</p>
    <button class="btn" data-trwlcon>Mit Träwelling verbinden</button>`;
  return html`<p style="margin:0 0 8px">✓ Verbunden${a.user ? html` als <b>@${a.user}</b>` : ""}</p>
    ${a.saved ? "" : html`<p class="mu set-lead">Die Verbindung gilt nur in diesem Browser. Im Konto gespeichert, bleibt sie auch nach dem Abmelden und auf anderen Geräten.</p><button class="btn s sm" data-trwlsave style="margin-bottom:8px">Im Konto speichern</button>`}
    <label class="chk set-chk"><input type="checkbox" id="trwlmirror" ${mirrorOn() ? "checked" : ""}>Neue Check-ins auch bei Träwelling</label>
    <p class="mu set-lead">Die App sucht dort denselben Zug. Private Fahrten bleiben auch dort privat.</p>
    <div class="list"><a class="li tap" href="#/zu-traewelling" data-topush><div class="grow"><b>Alle Fahrten zu Träwelling senden</b><div class="mu">Was dort fehlt, wird nachgetragen</div></div><span class="chev">›</span></a></div>
    <button class="btn g sm" data-trwloff style="margin-top:8px">Trennen</button>
    <p class="mu" style="font-size:var(--fs-xs);margin:6px 0 0">${a.saved ? "Die Verbindung gilt auf allen deinen Geräten. Trennen löscht sie überall." : "Trennen löscht den Zugang auf diesem Gerät."} Ganz entfernen kannst du ihn bei Träwelling unter Einstellungen → Anwendungen.</p>`;
}

/** Konto löschen: zur Sicherheit den eigenen Namen eintippen. Zuerst die Bilder, dann alles andere in einem Schritt auf dem Server. */
function deleteAccount() {
  const s = sheet(html`<h3>Konto löschen</h3><p>Alle deine Fahrten, Kommentare, Likes, Abos und dein Profil werden sofort gelöscht. Das lässt sich nicht rückgängig machen.</p>
    <p class="mu">Willst du deine Fahrten behalten, exportiere sie zuerst (Einstellungen, «Meine Daten»). Was bei Träwelling steht, bleibt dort.</p>
    <form><label class="f" for="delname">Zum Bestätigen deinen Namen eintippen: ${S.name}</label><input id="delname" autocomplete="off" autocapitalize="off" required>
    <button class="btn danger" style="margin-top:14px" disabled>Endgültig löschen</button></form>`);
  const f = s.el.querySelector("form"), i = f.querySelector("input"), b = f.querySelector("button.btn"), same = () => i.value.trim().toLowerCase() === S.name.trim().toLowerCase();
  i.oninput = () => (b.disabled = !same());
  f.onsubmit = async (e) => {
    e.preventDefault(); if (!same() || b.disabled) return;
    if (!navigator.onLine) return toast("Kein Netz: Bitte später nochmals.");
    b.disabled = true; b.textContent = "Wird gelöscht …";
    try {
      const box = sb.storage.from("avatars"), L = await box.list(S.me.id); if (L.error) throw L.error;
      if (L.data?.length) { const r = await box.remove(L.data.map((x) => `${S.me.id}/${x.name}`)); if (r.error) throw r.error; }
      const { error } = await sb.rpc("delete_my_account"); if (error) throw error;
    } catch { b.disabled = false; b.textContent = "Endgültig löschen"; return toast("Das Konto liess sich nicht löschen. Bitte nochmals versuchen."); }
    await Promise.race([disablePush().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    forget(); S.me = null; await clearDevice(); dropSession();
    history.replaceState(null, "", location.pathname); location.reload();
  };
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
    <div class="card list"><a class="li tap" href="#/datenschutz"><b class="grow">Datenschutz</b><span class="chev">›</span></a><button class="li tap set-del" data-delacc><b class="grow">Konto löschen</b><span class="chev">›</span></button></div>

    <h2 class="sec">Träwelling</h2>
    <div class="card" id="trwlcard">${trwlCard()}</div>

    <h2 class="sec">Meine Daten</h2>
    <a class="card tap mv-cta" href="#/umzug"><div class="grow"><b>Fahrten übernehmen</b><div class="mu">Von Träwelling, aus Viaduct oder einer CSV-Datei</div></div><span class="chev">›</span></a>
    <div class="card row"><div class="grow"><b>Fahrten exportieren</b><div class="mu">Als CSV-Datei, zum Beispiel für Excel</div></div><button class="btn s sm" data-export>Exportieren</button></div>

    <h2 class="sec">Kollegen einladen</h2>
    <div class="card"><p class="mu set-lead">Jeder Link gilt 7 Tage und für eine Person.</p><button class="btn s" data-invite>Einladungslink erstellen</button>
      <div id="invout" hidden><label class="f">Link</label><input id="invlink" readonly><button class="btn s" data-copy>Kopieren</button></div></div>

    <h2 class="sec">Über</h2>
    <div class="card" id="appver" hidden></div>
    <button class="card tap set-tour" data-tour><span class="grow"><b>Einführung ansehen</b><span class="mu" style="display:block">Was Komposition alles kann</span></span><span class="chev">›</span></button>
    <div class="card"><p class="mu" style="margin:0">Komposition ist freie Software unter der Lizenz AGPL-3.0. <a href="https://github.com/Jao101/komposition" target="_blank" rel="noopener">Quellcode und Kontakt auf GitHub</a>.</p>
      <p class="mu" style="margin:8px 0 0">Fahrplan Schweiz: transport.opendata.ch, search.ch, opentransportdata.swiss. Landesgrenze: swisstopo. Fahrplan Ausland: <a href="https://transitous.org" target="_blank" rel="noopener">Transitous</a> (<a href="https://transitous.org/sources/" target="_blank" rel="noopener">Datenquellen</a>). Karte und Strecken: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende, BRouter. Zugänge am Perron: Treppen und Lifte aus OpenStreetMap (ODbL), Sektortafeln der SBB (data.sbb.ch). Bahnhöfe und Kürzel: DiDok über data.sbb.ch. «Schweiz freifahren»: Schienennetz vom Bundesamt für Verkehr BAV, Kantonsgrenzen von swisstopo.</p></div></div>`;
  return {
    back: "#/ich", title: "Einstellungen", html: page, busy: () => true,
    mount(main) {
      // Mitteilungen: Zustand dieses Geräts anzeigen
      let pushPrefs = {};
      const pushBody = async () => {
        const box = main.querySelector("#pushbody"); if (!box) return;
        if (window.KompApp) {
          const { nativeState, newerApp } = await import("../native.js"), on = nativeState().notify, v = main.querySelector("#appver");
          newerApp().then((n) => { if (!nativeState().name) return; v.hidden = false; v.innerHTML = String(html`<b>App-Version ${nativeState().name}</b><p class="mu" style="margin:4px 0 0">${n ? `Version ${n.name} ist da.` : "Das ist die neuste Version."}</p>${n ? html`<button class="btn" data-appupdate style="margin-top:8px">Aktualisieren</button>` : ""}`); });
          box.className = ""; box.innerHTML = String(html`<p style="margin:0 0 8px">${on ? "Die Live-Mitteilung deiner Fahrt ist an: Countdown, nächster Halt, Verspätung, Gleisänderung, Ausfall, gleich da." : "Für die Live-Mitteilung deiner Fahrt braucht die App deine Erlaubnis."}</p>${on ? html`<button class="btn s sm" data-apptest>Test anzeigen</button>` : html`<button class="btn" data-appnotify>Mitteilungen erlauben</button>`}<p class="mu" style="margin:8px 0 0">Likes, Kommentare, Check-ins von Freunden und Störungen kommen vorerst nur über den Browser, wenn du sie dort eingeschaltet hast.</p>`);
          return;
        }
        if (!pushSupported()) { box.textContent = "Dieser Browser kann keine Mitteilungen empfangen."; return; }
        const st = await pushState().catch(() => null);
        if (!st && (await serverKey().catch(() => "?")) === null) {
          box.textContent = "Mitteilungen sind auf dem Server noch nicht eingerichtet.";
          return;
        }
        if (!st) {
          box.className = "";
          box.innerHTML = String(html`${pushPermission() === "denied" ? html`<p class="mu" style="margin:0 0 8px">Mitteilungen sind für Komposition blockiert. Erlaube sie in den Einstellungen des Browsers (Website-Einstellungen → Benachrichtigungen).</p>` : ""}<button class="btn" data-pushon>Mitteilungen einschalten</button>`);
          return;
        }
        const p = pushPrefs = st.prefs || {};
        box.className = "";
        box.innerHTML = String(html`${PUSH_GROUPS.map(([id, , t, sub]) => html`<label class="chk" style="min-height:40px;margin-top:0"><input type="checkbox" data-pp="${id}" ${groupOn(p, id) ? "checked" : ""}><span><b>${t}</b><span class="mu" style="display:block">${sub}</span></span></label>`)}
          <div class="row" style="margin-top:8px;gap:8px"><button class="btn s sm" data-pushtest>Test senden</button><button class="btn g sm" data-pushoff>Ausschalten</button></div>`);
      };
      pushBody(); const onApp = () => (main.querySelector("#pushbody") ? pushBody() : document.removeEventListener("kompapp", onApp)); document.addEventListener("kompapp", onApp);
      main.addEventListener("change", async (e) => {
        if (!e.target.matches("[data-pp]")) return;
        const box = e.target, all = [...main.querySelectorAll("[data-pp]")], next = setGroup(pushPrefs, box.dataset.pp, box.checked);
        all.forEach((x) => { x.disabled = true; }); // eins nach dem anderen
        const ok = await setPushPrefs(next);
        if (ok) pushPrefs = next; else box.checked = !box.checked;
        all.forEach((x) => { x.disabled = false; });
        toast(ok ? "Gespeichert" : "Nicht gespeichert, kein Netz?");
      });
      main.addEventListener("change", (e) => { if (e.target.id === "trwlmirror") { setMirror(e.target.checked); toast(e.target.checked ? "Check-ins gehen auch an Träwelling" : "Check-ins nur noch in Komposition"); } });
      main.querySelector("#locshare")?.addEventListener("change", (e) => { setShare(e.target.checked); toast(e.target.checked ? "Standort wird während der Fahrt geteilt" : "Standort wird nicht mehr geteilt"); });
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-tour]")) return import("../tour.js").then((m) => m.openTour()).catch(() => toast("Kein Netz."));
        const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
        if (d.trwlcon !== undefined) { b.disabled = true; return connect("#/einstellungen"); }
        if (d.trwlsave !== undefined) { b.disabled = true; const ok = await saveLink().catch(() => false); main.querySelector("#trwlcard").innerHTML = String(trwlCard()); return toast(ok ? "Im Konto gespeichert" : "Speichern hat nicht geklappt. Bitte nochmals versuchen."); }
        if (d.trwloff !== undefined) { b.disabled = true; if (!(await disconnect().catch(() => false))) { b.disabled = false; return toast("Trennen hat nicht geklappt. Bitte nochmals versuchen."); } main.querySelector("#trwlcard").innerHTML = String(trwlCard()); return toast("Träwelling getrennt"); }
        if (d.out !== undefined) {
          const n = pending().length + failedCheckins().length;
          if (n && !(await confirmSheet("Trotzdem abmelden?", `${n === 1 ? "1 Check-in ist" : n + " Check-ins sind"} noch nicht gesendet und ${n === 1 ? "geht" : "gehen"} beim Abmelden verloren.`, "Abmelden"))) return;
          b.disabled = true;
          const wait = new Promise((r) => setTimeout(r, 5000)); // ohne Netz nicht hängen bleiben
          await Promise.race([disablePush().catch(() => {}), wait]);
          const r = await Promise.race([sb.auth.signOut().catch((error) => ({ error })), wait.then(() => ({ error: true }))]);
          S.me = null; await clearDevice(); dropSession();
          location.hash = "#/"; if (r.error) location.reload(); // Server nicht erreicht: hier trotzdem abgemeldet
        }
        else if (d.delacc !== undefined) deleteAccount();
        else if (d.appnotify !== undefined) (await import("../native.js")).askNotify();
        else if (d.appupdate !== undefined) (await import("../native.js")).updateApp();
        else if (d.apptest !== undefined) { (await import("../native.js")).testRide(); toast("Test läuft 5 Minuten"); }
        else if (d.pushon !== undefined) { b.disabled = true; try { await enablePush(); toast("Mitteilungen sind an"); } catch (err) { toast(err.message); } b.disabled = false; pushBody(); }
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
        }
      });
      main.querySelector("#pwform").onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: main.querySelector("#newpw").value }); if (error) return toast(error.message); e.target.reset(); toast("Passwort gespeichert"); };
    },
  };
}
