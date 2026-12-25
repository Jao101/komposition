// «App installieren» (Android/Chrome, Edge): Chrome meldet mit beforeinstallprompt, dass die App installierbar ist.
// Wir merken uns das Ereignis und zeigen im Profil einen eigenen Knopf. Auf dem iPhone gibt es das nicht (dort: Teilen → Zum Home-Bildschirm).
import { html } from "./lib/util.js";
import { emit } from "./store.js";

let deferred = null;
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; emit(); });
window.addEventListener("appinstalled", () => { deferred = null; emit(); });

export const canInstall = () => !!deferred && !standalone();

export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred; deferred = null;
  e.prompt();
  const r = await e.userChoice.catch(() => null);
  emit();
  return r?.outcome === "accepted";
}

// Android: dort gibt es die richtige App (android/), sie wird statt des Browser-Symbols angeboten. «Ausblenden» gilt für dieses Gerät, in den Einstellungen bleibt der Knopf.
const APK = "komp-apk-weg";
export const androidWeb = () => /Android/.test(navigator.userAgent) && !window.KompApp;
export const apkButton = () => html`<a class="btn" href="app/komposition.apk" download="Komposition.apk" data-apk>App laden</a>`;
export const APK_HELP = "Danach die Datei öffnen und «Installieren» antippen. Android fragt beim ersten Mal, ob dein Browser Apps installieren darf.";
const apkCard = () => { try { if (localStorage.getItem(APK)) return ""; } catch { /* egal */ } return html`<div class="card install"><b>Komposition gibt es als Android-App</b><div class="mu">Schneller, mit Live-Mitteilung während der Fahrt. ${APK_HELP}</div><div class="row" style="margin-top:10px;gap:8px">${apkButton()}<button class="btn s" data-apkoff>Ausblenden</button></div></div>`; };
export function hideApk() { try { localStorage.setItem(APK, "1"); } catch { /* egal */ } emit(); }

export const installCard = () => androidWeb() ? apkCard() : canInstall() ? html`<div class="card install"><div class="row"><div class="grow"><b>Komposition als App installieren</b><div class="mu">Eigenes Symbol auf dem Startbildschirm, startet schneller, ohne Browserleiste.</div></div></div><button class="btn" data-install style="margin-top:10px">Installieren</button></div>` : "";
