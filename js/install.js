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

export const installCard = () => canInstall() ? html`<div class="card install"><div class="row"><span style="font-size:26px" aria-hidden="true">📲</span><div class="grow"><b>Komposition als App installieren</b><div class="mu">Eigenes Symbol auf dem Startbildschirm, startet schneller, ohne Browserleiste.</div></div></div><button class="btn" data-install style="margin-top:10px">Installieren</button></div>` : "";
