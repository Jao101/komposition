import { androidWeb, apkButton, APK_HELP } from "../install.js";
import { PUSH_GROUPS, groupOn, setGroup } from "../lib/pushprefs.js";
import { sb, dropSession } from "../api.js";
import { S, pending, flushQueue, failedCheckins, retryFailed, clearFailed, clearDevice, on } from "../store.js";
import { html } from "../lib/util.js";
import { toast, confirmSheet, sheet } from "../ui.js";
import { trwlAccount, mirrorOn, setMirror, connect, disconnect, forget, saveLink } from "../traewelling.js";
import { shareOn, setShare } from "../locshare.js";
import { quickOn, setQuick } from "../checkin.js";
import { viaNow, viaOpen, viaFile } from "../viaductseite.js";
import { exportCsv, CSV_NAME, DELETE_TEXT, nameFits, deleteMyAccount, unsentText, SHARE_MORE, QUICK_TEXT, ABOUT, TEILE } from "../setzseite.js";
import { linked } from "./privacy.js";
import { pushSupported, pushPermission, pushState, enablePush, disablePush, setPushPrefs, testPush, serverKey } from "../push.js";

function trwlCard() {
  const a = trwlAccount();
  if (!a) return html`<p class="mu set-lead">Deine Check-ins erscheinen dann auch bei Träwelling. Komposition sieht dein Passwort nie.</p>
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
  const s = sheet(html`<h3>Konto löschen</h3><p>${DELETE_TEXT[0]}</p>
    <p class="mu">${DELETE_TEXT[1]}</p>
    <form><label class="f" for="delname">Zum Bestätigen deinen Namen eintippen: ${S.name}</label><input id="delname" autocomplete="off" autocapitalize="off" required>
    <button class="btn danger" style="margin-top:14px" disabled>Endgültig löschen</button></form>`);
  const f = s.el.querySelector("form"), i = f.querySelector("input"), b = f.querySelector("button.btn"), same = () => nameFits(i.value);
  i.oninput = () => (b.disabled = !same());
  f.onsubmit = async (e) => {
    e.preventDefault(); if (!same() || b.disabled) return;
    if (!navigator.onLine) return toast("Kein Netz: Bitte später nochmals.");
    b.disabled = true; b.textContent = "Wird gelöscht …";
    try {
      await deleteMyAccount();
    } catch { b.disabled = false; b.textContent = "Endgültig löschen"; return toast("Das Konto liess sich nicht löschen. Bitte nochmals versuchen."); }
    await Promise.race([disablePush().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    forget(); S.me = null; await clearDevice(); dropSession();
    history.replaceState(null, "", location.pathname); location.reload();
  };
}

const saveFile = (name, text) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = name; a.click(); };
/** «Neue Fahrten für Viaduct»: nur für Leute, die Fahrten aus Viaduct übernommen haben */
function viaCard(main) {
  const v = viaNow(), box = main.querySelector("#viacard"); if (!box) return; box.hidden = !v.show; if (!v.show) return;
  box.innerHTML = String(html`<div class="row"><div class="grow"><b>Neue Fahrten für Viaduct</b><div class="mu" role="status">${v.text}</div></div>${v.n ? html`<button class="btn s sm" data-via="new">Datei erstellen</button>` : ""}</div>
    ${v.made ? html`<a class="btn" style="margin-top:12px" href="${v.url}" target="_blank" rel="noopener">Import bei Viaduct öffnen</a>` : ""}
    ${v.again ? html`<button class="btn g sm" style="margin-top:8px" data-via="again">Letzte Datei nochmals</button>` : ""}`);
}

const PARTS = {
  mitteilungen: () => html`<div class="card" id="pushcard"><p class="mu set-lead">Auf dem iPhone zuerst Komposition zum Home-Bildschirm hinzufügen.</p><div id="pushbody" class="mu">…</div></div>`,
  konto: () => html`<div class="card set-acc">
      <div class="row"><div class="grow"><div class="mu">Angemeldet als</div><b>${S.name || "Unbekannt"}</b></div></div>
      <form id="pwform" class="set-part"><label class="f" for="newpw">Passwort setzen</label><p class="mu set-lead">Damit meldest du dich in der Homescreen-App ohne Mail an.</p><div class="row"><input id="newpw" class="grow" type="password" minlength="8" autocomplete="new-password" placeholder="Mindestens 8 Zeichen" required><button class="btn s sm">Speichern</button></div></form>
      <button class="set-out" data-out>Abmelden</button></div>
    <div class="card list"><a class="li tap" href="#/datenschutz"><b class="grow">Datenschutz</b><span class="chev">›</span></a><button class="li tap set-del" data-delacc><b class="grow">Konto löschen</b><span class="chev">›</span></button></div>`,
  traewelling: () => html`<div class="card" id="trwlcard">${trwlCard()}</div>`,
  daten: () => html`<a class="card tap mv-cta" href="#/umzug"><div class="grow"><b>Fahrten übernehmen</b><div class="mu">Von Träwelling, aus Viaduct oder einer CSV-Datei</div></div><span class="chev">›</span></a>
    <div class="card row"><div class="grow"><b>Fahrten exportieren</b><div class="mu">Als CSV-Datei, zum Beispiel für Excel</div></div><button class="btn s sm" data-export>Exportieren</button></div>
    <div class="card" id="viacard" hidden></div>`,
  einladen: () => html`<div class="card"><p class="mu set-lead">Jeder Link gilt 7 Tage und für eine Person.</p><button class="btn s" data-invite>Einladungslink erstellen</button>
      <div id="invout" hidden><label class="f">Link</label><input id="invlink" readonly><button class="btn s" data-copy>Kopieren</button></div></div>`,
  ueber: () => html`<div class="card" id="appver" hidden></div>
    <button class="card tap set-tour" data-tour><span class="grow"><b>Einführung ansehen</b><span class="mu" style="display:block">Was Komposition alles kann</span></span><span class="chev">›</span></button>
    ${androidWeb() ? html`<div class="card"><b>Android-App</b><p class="mu" style="margin:4px 0 10px">${APK_HELP}</p>${apkButton()}</div>` : ""}
    <div class="card">${ABOUT.map((p, i) => html`<p class="mu" style="margin:${i ? "8px 0 0" : "0"}">${linked(p)}</p>`)}</div>`,
};

/** teil: "" = Übersicht, sonst eine Seite aus TEILE */
export function settingsView(teil = "") {
  const q = pending().length, bad = failedCheckins(), a = trwlAccount();
  const start = () => html`
    ${bad.length ? html`<div class="card"><b>${bad.length} Check-in${bad.length > 1 ? "s" : ""} abgelehnt</b><div class="mu">${bad.map((x) => `${x.row.from_station} → ${x.row.to_station}: ${x.error}`).join(" · ")}</div><div class="row" style="margin-top:8px"><button class="btn s" data-retryfail>Nochmals versuchen</button><button class="btn s" data-clearfail>Verwerfen</button></div></div>` : ""}
    ${q ? html`<div class="card"><b>${q} Check-in${q > 1 ? "s" : ""} warten auf Netz</b><div class="mu">Sie werden automatisch gesendet, sobald du online bist. Nachträglich gibt es nur 1 Punkt.</div><button class="btn s" data-flush style="margin-top:8px">Jetzt senden</button></div>` : ""}
    <div class="card" id="appver" hidden></div>
    <div class="card"><label class="chk set-chk"><input type="checkbox" id="quickck" ${quickOn() ? "checked" : ""}>Schnell einchecken</label>
      <p class="mu set-lead" style="margin-top:4px">${QUICK_TEXT}</p>
      <div class="set-part"><label class="chk set-chk"><input type="checkbox" id="locshare" ${shareOn() ? "checked" : ""}>Standort während der Fahrt teilen</label>
      <p class="mu set-lead" style="margin-top:4px">Andere sehen dich auf der Karte, nur solange du eingecheckt bist.</p>
      <details class="more"><summary>Mehr erfahren</summary><p class="mu">${SHARE_MORE}</p></details></div></div>
    <div class="card list">${TEILE.map(([k, t, sub]) => html`<a class="li tap" href="#/einstellungen/${k}"><div class="grow"><b>${t}</b><div class="mu" data-sub="${k}">${k === "mitteilungen" ? "…" : k === "traewelling" && a ? `Verbunden${a.user ? ` als @${a.user}` : ""}` : sub}</div></div><span class="chev">›</span></a>`)}</div>`;
  const page = () => html`<div class="stack set">${(PARTS[teil] || start)()}</div>`;
  return {
    back: teil ? "#/einstellungen" : "#/ich", title: TEILE.find(([k]) => k === teil)?.[1] || "Einstellungen", html: page, busy: () => true,
    mount(main) {
      // Zeile «Mitteilungen» in der Übersicht: an oder aus auf diesem Gerät
      const pushSub = async () => {
        const el = main.querySelector("[data-sub=mitteilungen]"); if (!el) return;
        const an = window.KompApp ? (await import("../native.js")).nativeState().notify : pushSupported() && !!(await pushState().catch(() => null));
        el.textContent = an ? "An auf diesem Gerät" : "Aus auf diesem Gerät";
      };
      const appVersion = async () => {
        const v = main.querySelector("#appver"); if (!v || !window.KompApp) return;
        const { nativeState, newerApp } = await import("../native.js"), n = await newerApp(); if (!nativeState().name || (!teil && !n)) return; // in der Übersicht nur, wenn es etwas zu tun gibt
        v.hidden = false; v.innerHTML = String(html`<b>App-Version ${nativeState().name}</b><p class="mu" style="margin:4px 0 0">${n ? `Version ${n.name} ist da.` : "Das ist die neuste Version."}</p>${n ? html`<button class="btn" data-appupdate style="margin-top:8px">Aktualisieren</button>` : ""}`);
      };
      // Mitteilungen: Zustand dieses Geräts anzeigen
      let pushPrefs = {};
      const pushBody = async () => {
        const box = main.querySelector("#pushbody"); if (!box) return;
        if (window.KompApp) {
          const on = (await import("../native.js")).nativeState().notify;
          box.className = ""; box.innerHTML = String(html`<p style="margin:0 0 8px">${on ? "Die Live-Mitteilung deiner Fahrt ist an: Countdown, nächster Halt, Verspätung, Gleisänderung, Ausfall, gleich da." : "Für die Live-Mitteilung deiner Fahrt braucht die App deine Erlaubnis."}</p>${on ? "" : html`<button class="btn" data-appnotify>Mitteilungen erlauben</button>`}<p class="mu" style="margin:8px 0 0">Likes, Kommentare, Check-ins von Freunden und Störungen kommen vorerst nur über den Browser, wenn du sie dort eingeschaltet hast.</p>`);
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
      const off = on(() => (main.querySelector("#viacard") ? viaCard(main) : off())); viaOpen().catch(() => {});
      const show = () => { pushBody(); pushSub(); appVersion(); }; show();
      const onApp = () => (main.isConnected ? show() : document.removeEventListener("kompapp", onApp)); document.addEventListener("kompapp", onApp);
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
      main.querySelector("#quickck")?.addEventListener("change", (e) => { setQuick(e.target.checked); toast(e.target.checked ? "Schnell einchecken ist an" : "Vor dem Einchecken kommen die Angaben"); });
      main.querySelector("#locshare")?.addEventListener("change", (e) => { setShare(e.target.checked); toast(e.target.checked ? "Standort wird während der Fahrt geteilt" : "Standort wird nicht mehr geteilt"); });
      main.addEventListener("click", async (e) => {
        if (e.target.closest("[data-tour]")) return import("../tour.js").then((m) => m.openTour()).catch(() => toast("Kein Netz."));
        const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
        if (d.trwlcon !== undefined) { b.disabled = true; return connect("#/einstellungen/traewelling"); }
        if (d.trwlsave !== undefined) { b.disabled = true; const ok = await saveLink().catch(() => false); main.querySelector("#trwlcard").innerHTML = String(trwlCard()); return toast(ok ? "Im Konto gespeichert" : "Speichern hat nicht geklappt. Bitte nochmals versuchen."); }
        if (d.trwloff !== undefined) { b.disabled = true; if (!(await disconnect().catch(() => false))) { b.disabled = false; return toast("Trennen hat nicht geklappt. Bitte nochmals versuchen."); } main.querySelector("#trwlcard").innerHTML = String(trwlCard()); return toast("Träwelling getrennt"); }
        if (d.out !== undefined) {
          const n = unsentText(); if (n && !(await confirmSheet("Trotzdem abmelden?", n, "Abmelden"))) return;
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
        else if (d.pushon !== undefined) { b.disabled = true; try { await enablePush(); toast("Mitteilungen sind an"); } catch (err) { toast(err.message); } b.disabled = false; pushBody(); }
        else if (d.pushoff !== undefined) { await disablePush().catch(() => {}); toast("Mitteilungen aus"); pushBody(); }
        else if (d.pushtest !== undefined) { try { const r = await testPush(); toast(r.sent ? "Test gesendet" : "Kein Gerät erreicht"); } catch (err) { toast(err.message); } }
        else if (d.retryfail !== undefined) { retryFailed(); const n = await flushQueue(); toast(n ? `${n} Check-in(s) gesendet` : "Wieder vorgemerkt"); location.hash = "#/einstellungen"; }
        else if (d.clearfail !== undefined) { clearFailed(); b.closest(".card")?.remove(); toast("Verworfen"); }
        else if (d.flush !== undefined) { const n = await flushQueue(); toast(n ? `${n} Check-in(s) gesendet` : "Nichts gesendet (offline?)"); location.hash = "#/"; }
        else if (d.invite !== undefined) { const { data, error } = await sb.rpc("create_invite"); if (error) return toast(error.message); main.querySelector("#invlink").value = location.origin + location.pathname + "?einladung=" + data; main.querySelector("#invout").hidden = false; }
        else if (d.copy !== undefined) { try { await navigator.clipboard.writeText(main.querySelector("#invlink").value); toast("Link kopiert"); } catch { main.querySelector("#invlink").select(); } }
        else if (d.export !== undefined) {
          saveFile(CSV_NAME, await exportCsv());
        }
        else if (d.via !== undefined) {
          b.disabled = true; const r = await viaFile(d.via === "again"); b.disabled = false;
          if (r.msg) return toast(r.msg);
          saveFile(r.name, r.text); 
        }
      });
      const pf = main.querySelector("#pwform"); if (pf) pf.onsubmit = async (e) => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: main.querySelector("#newpw").value }); if (error) return toast(error.message); e.target.reset(); toast("Passwort gespeichert"); };
    },
  };
}
