// iPhone, Komposition auf dem Home-Bildschirm: einmal von selbst fragen, ob Mitteilungen eingeschaltet werden sollen, nach «Später» noch einmal nach einem Check-in, dann nie mehr.
// Apple erlaubt seine eigene Frage nur direkt nach einem Tippen, darum zuerst unser Fenster. Android hat die App (kern/mitteilungen.js), am Computer wird nicht gefragt.
import { html } from "./lib/util.js";
import { sheet, toast } from "./ui.js";
import { pushSupported, pushPermission, enablePush } from "./push.js";
const KEY = "komp-push-frage"; // Anzahl gestellter Fragen
const count = () => { try { return +localStorage.getItem(KEY) || 0; } catch { return 9; } };
export const iPhoneApp = () => navigator.standalone === true && !window.KompApp;

/** nach = 1: nach einem Check-in (zweite Frage) */
export function askPush(nach = 0) {
  const n = count();
  if (!iPhoneApp() || !pushSupported() || pushPermission() !== "default" || n > nach || document.querySelector(".sheet-bg,.to-bg")) return false;
  localStorage.setItem(KEY, nach + 1);
  const s = nach ? sheet(html`<h3>Fahrt auf dem Sperrbildschirm?</h3><p class="mu">Mit Mitteilungen siehst du Verspätung, Gleisänderung und nächsten Halt, ohne die App zu öffnen.</p><button class="btn" data-y>Erlauben</button><button class="btn s" data-n>Nein danke</button>`)
    : sheet(html`<h3>Mitteilungen einschalten?</h3><p class="mu">Du siehst deine Fahrt live auf dem Sperrbildschirm und erfährst von Störungen, Likes und Kommentaren.</p><button class="btn" data-y>Einschalten</button><button class="btn s" data-n>Später</button>`);
  s.el.querySelector("[data-n]").onclick = () => s.close();
  s.el.querySelector("[data-y]").onclick = () => { const p = enablePush(); s.close(); p.then(() => toast("Mitteilungen sind an"), (e) => toast(e.message)); }; // zuerst fragen: nach einem await zählt das Tippen nicht mehr
  return true;
}
