import { sb } from "./api.js";
import { S, load, cached, on, flushQueue, emit } from "./store.js";
import { html, str } from "./lib/util.js";
import { icon, toast, resetLayers } from "./ui.js";
import { hydrateAvatars } from "./profiles.js";
import { startLocShare, sync as syncLoc } from "./locshare.js";
import "./install.js";
import { feedView } from "./views/feed.js";
import { checkinView } from "./views/checkin.js";
import { tripView } from "./views/trip.js";
import { vehicleView, fleetView } from "./views/vehicles.js";
import { profileView } from "./views/profile.js";
import { mapView } from "./views/map.js";
import { settingsView } from "./views/settings.js";
import { liveView } from "./views/live.js";
import { boardView } from "./views/board.js";

const root = document.getElementById("root"), tabs = document.getElementById("tabs");

// ---- Einladung merken ----
let invite = new URLSearchParams(location.search).get("einladung");
try { if (invite) localStorage.setItem("einladung", invite); else invite = localStorage.getItem("einladung"); } catch { /* privat */ }
export const forgetInvite = () => { invite = null; try { localStorage.removeItem("einladung"); } catch { /* */ } history.replaceState(null, "", location.pathname + location.hash); };

// ---- Routen ----
const ROUTES = [
  [/^#?\/?$|^#\/feed$/, "feed", () => feedView("feed")],
  [/^#\/rangliste$/, "rang", () => feedView("rang")],
  [/^#\/events$/, "ev", () => feedView("ev")],
  [/^#\/checkin(?:\/(.*))?$/, "checkin", (m) => checkinView(m[1] ? decodeURIComponent(m[1]) : "")],
  [/^#\/fahrt\/(\d+)$/, "feed", (m) => tripView(m[1])],
  [/^#\/live\/(\d+)$/, "feed", (m) => liveView(m[1])],
  [/^#\/abfahrten(?:\/(.+))?$/, "abf", (m) => boardView(m[1] ? decodeURIComponent(m[1]) : "")],
  [/^#\/karte(?:\/(live))?$/, "karte", (m) => mapView(m[1])],
  [/^#\/fahrzeuge$/, "fahrzeuge", () => fleetView()],
  [/^#\/fahrzeug\/(.+)$/, "fahrzeuge", (m) => vehicleView(decodeURIComponent(m[1]))],
  [/^#\/ich$/, "ich", () => profileView(S.me.id, true)],
  [/^#\/profil\/([\w-]+)$/, "ich", (m) => profileView(m[1], m[1] === S.me.id)],
  [/^#\/einstellungen$/, "einst", () => settingsView({ invite, forgetInvite })],
];
let current = null, cleanup = null;

// Handy: Leiste unten (Feed, Karte, Check-in, Fahrzeuge, Ich). PC (ab 1000 px, CSS): Seitenleiste links mit allen Bereichen.
// d = nur auf dem PC sichtbar; sub = Bereiche, bei denen der Eintrag auf dem Handy als aktiv gilt (dort gibt es sie nicht als eigenen Eintrag).
const NAV = [
  { k: "checkin", href: "#/checkin", label: "Einchecken", ic: icon.plus, fab: true, sub: ["abf"] },
  { k: "feed", href: "#/", label: "Feed", ic: icon.feed, sub: ["rang", "ev"] },
  { k: "rang", href: "#/rangliste", label: "Rangliste", ic: icon.trophy, d: true },
  { k: "ev", href: "#/events", label: "Events", ic: icon.cal, d: true },
  { k: "abf", href: "#/abfahrten", label: "Abfahrten", ic: icon.clock, d: true },
  { k: "karte", href: "#/karte", label: "Karte", ic: icon.map },
  { k: "fahrzeuge", href: "#/fahrzeuge", label: "Fahrzeuge", ic: icon.train },
  { k: "ich", href: "#/ich", label: "Ich", ic: icon.user, sub: ["einst"] },
  { k: "einst", href: "#/einstellungen", label: "Einstellungen", ic: icon.gear, d: true },
];
const MOBILE_ORDER = ["feed", "karte", "checkin", "fahrzeuge", "ich"];
function renderTabs(active) {
  const a = (n) => `<a href="${n.href}" class="${n.k === active ? "on" : n.sub?.includes(active) ? "on msub" : ""}${n.fab ? " fab" : ""}${n.d ? " d" : ""}" style="--mo:${MOBILE_ORDER.indexOf(n.k)}" aria-label="${n.label}"${n.k === active ? ' aria-current="page"' : ""}>${n.fab ? `<span>${str(n.ic)}</span><em>${n.label}</em>` : `${str(n.ic)}<em>${n.label}</em>`}</a>`;
  tabs.innerHTML = `<div class="in"><a href="#/" class="brand"><span class="logo">K</span>Komposition</a>${NAV.map(a).join("")}</div>`;
  tabs.hidden = false;
}

export function route() {
  if (!S.name) return;
  cleanup?.(); cleanup = null; current = null;
  const h = location.hash || "#/";
  for (const [re, tab, make] of ROUTES) {
    const m = h.match(re);
    if (!m) continue;
    current = make(m);
    renderTabs(tab);
    root.innerHTML = str(frame(current));
    cleanup = current.mount?.(root.querySelector("main")) || null;
    hydrateAvatars(root);
    window.scrollTo(0, current.keepScroll ? scrollY : 0);
    return;
  }
  location.hash = "#/";
}

function frame(v) {
  return html`<header class="top">
    ${v.back ? html`<a class="ib" href="${v.back}" aria-label="Zurück">${icon.back}</a>` : html`<span class="logo">K</span>`}
    <h1>${v.title}</h1>${v.action || ""}
  </header>
  ${S.offline ? html`<div class="banner warn">Kein Netz. Du siehst den letzten Stand${v.noQueue ? "" : "; Check-ins werden später gesendet"}.</div>` : ""}
  <main>${v.html()}</main>`;
}

let wasOffline = S.offline;
on(() => { if (S.loaded) syncLoc(); if (wasOffline !== S.offline) { wasOffline = S.offline; route(); return; } if (current?.refresh) { const m = root.querySelector("main"); const y = scrollY; current.refresh(m); window.scrollTo(0, y); hydrateAvatars(root); } });
window.addEventListener("hashchange", () => { resetLayers(); route(); });
// Tooltips (PC): Symbol-Knöpfe ohne sichtbaren Text zeigen ihre Beschriftung beim Darüberfahren.
const tips = (el) => el.querySelectorAll("[aria-label]:not([title])").forEach((e) => { if (e.matches("a,button,select") && !e.textContent.trim()) e.title = e.getAttribute("aria-label"); });
new MutationObserver(() => tips(root)).observe(root, { childList: true, subtree: true });

// Tasten (PC): N = neuer Check-in, / = Bahnhof suchen. Nicht beim Tippen in Feldern und nicht in Dialogen.
document.addEventListener("keydown", (e) => {
  const a = document.activeElement, typing = a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
  if (typing || e.altKey || e.ctrlKey || e.metaKey || !S.name || document.querySelector(".sheet-bg")) return;
  if (e.key === "n" || e.key === "N" || e.key === "/") {
    e.preventDefault();
    if (!location.hash.startsWith("#/checkin")) location.hash = "#/checkin";
    setTimeout(() => document.getElementById("q")?.focus(), 0);
  }
});

// ---- Anmeldung ----
let uid = null;
function authView(kind) {
  tabs.hidden = true;
  if (kind === "join") {
    root.innerHTML = str(html`<div class="auth"><div class="logo">K</div><h2>Du bist eingeladen 🎉</h2>
      <form id="join"><label class="f" for="jname">Dein Vorname (für Feed und Rangliste)</label><input id="jname" maxlength="40" required autocomplete="given-name">
      <button class="btn" style="margin-top:14px">Beitreten</button></form></div>`);
    document.getElementById("join").onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await sb.rpc("redeem_invite", { invite_code: invite, display: document.getElementById("jname").value });
      if (error) return toast(error.message);
      forgetInvite(); uid = null; const { data: { session } } = await sb.auth.getSession(); show(session);
    };
    return;
  }
  if (kind === "pending") { root.innerHTML = str(html`<div class="auth"><div class="logo">K</div><h2>Noch nicht freigeschaltet</h2><p class="mu">Dein Konto ist angemeldet, aber noch kein Mitglied. Bitte lass dir einen Einladungslink schicken.</p><button class="btn s" id="out">Abmelden</button></div>`); document.getElementById("out").onclick = () => sb.auth.signOut(); return; }
  root.innerHTML = str(html`<div class="auth"><div class="logo">K</div><h2>Komposition</h2><p class="mu">${invite ? "Erstelle dein Konto oder melde dich an, um der Einladung zu folgen." : "Zug-Check-in für uns."}</p>
    <form id="login"><label class="f" for="email">E-Mail</label><input id="email" type="email" autocomplete="username" required>
    <label class="f" for="pw">Passwort</label><input id="pw" type="password" autocomplete="current-password">
    <button class="btn" value="in" style="margin-top:14px">Anmelden</button>
    ${invite ? html`<button class="btn s" value="up">Neues Konto erstellen</button>` : ""}
    <button class="btn g" value="link">Login-Link per Mail</button></form></div>`);
  document.getElementById("login").onsubmit = async (e) => {
    e.preventDefault();
    const k = e.submitter?.value || "in", email = document.getElementById("email").value, password = document.getElementById("pw").value;
    const back = location.origin + location.pathname + (invite ? "?einladung=" + encodeURIComponent(invite) : "");
    if (k === "link") { const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: back } }); return toast(error ? error.message : "Schau in deine Mails und tippe auf den Link."); }
    if (password.length < 8) return toast("Bitte ein Passwort mit mindestens 8 Zeichen eingeben.");
    const { data, error } = k === "up" ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: back } }) : await sb.auth.signInWithPassword({ email, password });
    if (error) return toast(error.message);
    if (k === "up" && !data.session) toast("Bitte bestätige zuerst deine E-Mail.");
  };
}

async function show(session) {
  const u = session?.user || null;
  if (u && u.id === uid && S.name) return;
  S.me = u; uid = u?.id || null; S.name = ""; S.trips = []; S.loaded = false;
  if (!u) { authView("login"); return; }
  const { data, error } = await sb.from("members").select("display_name").maybeSingle();
  S.name = data?.display_name || "";
  if (!S.name && error && !navigator.onLine) { S.name = localStorage.getItem("komposition-name") || ""; }
  if (S.name) { try { localStorage.setItem("komposition-name", S.name); } catch { /* */ } }
  if (!S.name) return authView(invite ? "join" : "pending");
  if (invite) forgetInvite();
  cached(); route();
  try { await flushQueue(); await load(); } catch (e) { toast(e.message); } // load() meldet per emit() an die Seite, kein neuer Aufbau (sonst geht Eingetipptes verloren)
  startLocShare();
}
sb.auth.onAuthStateChange((_e, s) => setTimeout(() => show(s)));

// ---- Hintergrund ----
const reload = () => { if (S.name && !document.hidden && !document.querySelector(".sheet-bg") && !current?.busy?.()) load().catch(() => {}); };
setInterval(reload, 120000);
document.addEventListener("visibilitychange", reload);
window.addEventListener("online", async () => { S.offline = false; try { await flushQueue(); } catch { /* load() meldet sich selbst */ } reload(); emit(); });
window.addEventListener("offline", () => { S.offline = true; emit(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
