import { sb, storedUser } from "./api.js";
import { S, load, cached, on, flushQueue, emit, mine, pending, clearDevice } from "./store.js";
import { html, str, raw, deErr } from "./lib/util.js";
import { icon, toast, sheet, resetLayers, layerOpen, lineBadge, tieLabels } from "./ui.js";
import { hydrateAvatars } from "./profiles.js";
import { startLocShare, sync as syncLoc, ownPos } from "./locshare.js";
import { startExitWatch } from "./checkout.js";
import { isActive, progressOf } from "./live.js";
import { hm, arrTz } from "./lib/format.js";
import { leave, alive, slidePip } from "./motion.js";
import { announceApp, offerOpen } from "./install.js";
import { feedView } from "./views/feed.js";
import { finishConnect, pullLink } from "./traewelling.js";
import { sent, resend } from "./trwlsend.js";
import { fillRoutes } from "./maps.js";

const root = document.getElementById("root"), tabs = document.getElementById("tabs");
// Zurück vom Träwelling-Login (?code=…): Token holen; die Adresse wird dabei sofort aufgeräumt
finishConnect().then((r) => { if (r) { toast(r.ok ? `Mit Träwelling verbunden${r.user ? " als @" + r.user : ""}` : "Verbindung mit Träwelling hat nicht geklappt."); if (S.name) { linkUp(); route(); } } });

// ---- Einladung merken ----
let invite = new URLSearchParams(location.search).get("einladung");
try { if (invite) localStorage.setItem("einladung", invite); else invite = localStorage.getItem("einladung"); } catch { /* privat */ }
export const forgetInvite = () => { invite = null; try { localStorage.removeItem("einladung"); } catch { /* */ } history.replaceState(null, "", location.pathname + location.hash); };

offerOpen();

// ---- Routen ----
const ROUTES = [
  [/^#?\/?$|^#\/feed$/, "feed", () => feedView("feed")],
  [/^#\/rangliste$/, "rang", () => feedView("rang")],
  [/^#\/checkin(?:\/(.*))?$/, "checkin", (m, v) => v.checkinView(m[1] ? decodeURIComponent(m[1]) : ""), "checkin"],
  // «*tab»: Seite markiert den Tab, von dem man kam (sonst den nach dem Stern)
  [/^#\/fahrt\/(\d+)$/, "*feed", (m, v) => v.tripView(m[1]), "trip"],
  [/^#\/live\/(\d+)(?:\/(\w+))?$/, "*feed", (m, v) => v.liveView(m[1], m[2]), "live"],
  [/^#\/abfahrten(?:\/(.+))?$/, "abf", (m, v) => v.boardView(m[1] ? decodeURIComponent(m[1]) : ""), "board"],
  [/^#\/karte(?:\/(live|zuege))?$/, "karte", (m, v) => v.mapView(m[1]), "map"],
  [/^#\/netz(?:\/([\w-]+))?$/, "karte", (m, v) => v.netzView(m[1]), "netz"],
  [/^#\/stoerungen$/, "sx", (m, v) => v.sxView(), "sx"],
  [/^#\/reise(?:\/(einchecken|ersatz|geteilt|zurueck|verpasst)\/([^/]+)\/([^/]+)(?:\/(\d+))?(?:\/([\w-]+))?(?:\/([^/]+))?)?$/, "reise", (m, v) => v.planView(m[1] ? m.slice(1) : null), "plan"],
  [/^#\/reise\/suchen$/, "reise", (m, v) => v.planView("suchen"), "plan"],
  [/^#\/reise\/(\d+)$/, "reise", (m, v) => v.planTripView(m[1]), "reise"],
  [/^#\/fahrzeuge$/, "fahrzeuge", (m, v) => v.fleetView(), "vehicles"],
  [/^#\/album\/([\w-]+)$/, "fahrzeuge", (m, v) => v.albumView(m[1]), "vehicles"],
  [/^#\/fahrzeug\/(.+)$/, "fahrzeuge", (m, v) => v.vehicleView(decodeURIComponent(m[1])), "vehicles"],
  [/^#\/rueckblick\/(\d{4})(?:\/([\w-]+))?$/, "*ich", (m, v) => v.reviewView(m[1], m[2] || ""), "review"],
  [/^#\/kosten$/, "ich", (m, v) => v.costsView(), "costs"],
  [/^#\/ich$/, "ich", (m, v) => v.profileView(S.me.id, true), "profile"],
  [/^#\/profil\/([\w-]+)$/, "*ich", (m, v) => v.profileView(m[1], m[1] === S.me.id), "profile"],
  [/^#\/umzug(?:\/(viaduct|traewelling|csv))?$/, "einst", (m, v) => v.moveView({ viaduct: "via", traewelling: "trwl", csv: "csv" }[m[1]] || ""), "move"],
  [/^#\/zu-traewelling$/, "einst", (m, v) => v.pushView(), "push"],
  [/^#\/einstellungen(?:\/(\w+))?$/, "einst", (m, v) => v.settingsView(m[1]), "settings"],
  [/^#\/datenschutz$/, "einst", (m, v) => v.privacyView(), "privacy"],
];
// Seiten erst laden, wenn man sie braucht (letzte Angabe: Datei in js/views/). Kurz nach dem Start holt die App die übrigen im Hintergrund.
const VIEWS = { checkin: () => import("./views/checkin.js"), live: () => import("./views/live.js"), trip: () => import("./views/trip.js"), profile: () => import("./views/profile.js"), map: () => import("./views/map.js"), vehicles: () => import("./views/vehicles.js"),
  board: () => import("./views/board.js"), plan: () => import("./views/plan.js"), reise: () => import("./views/reise.js"), sx: () => import("./views/sx.js"), netz: () => import("./views/netz.js"), costs: () => import("./views/costs.js"), review: () => import("./views/review.js"),
  settings: () => import("./views/settings.js"), move: () => import("./views/move.js"), push: () => import("./views/push.js"), privacy: () => import("./views/privacy.js") };
const views = {}; let waiting = "", ahead = false;
const failed = {}; // Datei -> Fehlversuche: manche Browser merken sich einen Fehler und laden dieselbe Adresse nie mehr, darum danach mit Zusatz
const loadView = (f) => (failed[f] ? import(`./views/${f}.js?neu=${failed[f]}`) : VIEWS[f]()).then((m) => (views[f] = m), (e) => { failed[f] = (failed[f] || 0) + 1; throw e; });
function loadAhead() {
  if (ahead) return; ahead = true;
  setTimeout(async () => { for (const f of Object.keys(VIEWS)) if (!views[f]) await loadView(f).catch(() => {}); }, 1200);
}
let current = null, cleanup = null;

// Handy: Menü unten (Feed, Karte, Fahrzeuge, Ich, daneben der runde Knopf zum Einchecken). PC (ab 1000 px, CSS): Seitenleiste links mit allen Bereichen.
// d = nur auf dem PC sichtbar; sub = Bereiche, bei denen der Eintrag auf dem Handy als aktiv gilt (dort gibt es sie nicht als eigenen Eintrag).
const NAV = [
  { k: "checkin", href: "#/checkin", label: "Einchecken", ic: icon.plus, fab: true, sub: ["abf", "reise"] },
  { k: "feed", href: "#/", label: "Feed", ic: icon.feed, sub: ["rang", "sx"] },
  { k: "rang", href: "#/rangliste", label: "Rangliste", ic: icon.trophy, d: true },
  { k: "reise", href: "#/reise", label: "Reisen", ic: icon.cal, d: true },
  { k: "karte", href: "#/karte", label: "Karte", ic: icon.map },
  { k: "sx", href: "#/stoerungen", label: "Störungen", ic: icon.warn, d: true },
  { k: "fahrzeuge", href: "#/fahrzeuge", label: "Fahrzeuge", ic: icon.train },
  { k: "ich", href: "#/ich", label: "Ich", ic: icon.user, sub: ["einst"] },
  { k: "einst", href: "#/einstellungen", label: "Einstellungen", ic: icon.gear, d: true },
];
const MOBILE_ORDER = ["feed", "karte", "fahrzeuge", "ich", "checkin"];
// Laufende eigene Fahrt: Der mittlere Knopf wird zu «Live» (ausser auf der Live-Seite selbst, dort bleibt «Einchecken»)
const liveTrip = () => { const now = Date.now(); return S.me ? mine().find((t) => isActive(t, now)) || null : null; };
let tabsKey = "", curTab = "", curHash = "";
function renderTabs(active) {
  const lt = liveTrip(), onLive = /^#\/live\//.test(curHash), key = `${active}|${lt && !onLive ? lt.id : ""}`;
  curTab = active;
  if (key === tabsKey && !tabs.hidden) return; // nichts geändert: nicht neu aufbauen
  tabsKey = key;
  const a = (n) => {
    const live = n.fab && lt && !onLive, href = live ? `#/live/${lt.id}` : n.href, label = live ? "Live" : n.label;
    const inner = n.fab ? (live ? `<span><i class="lvdot"></i><b>Live</b></span><em>Live</em>` : `<span>${str(n.ic)}</span><em>${label}</em>`) : `${str(n.ic)}<em>${label}</em>`;
    return `<a href="${href}" class="${n.k === active ? "on" : n.sub?.includes(active) ? "on msub" : ""}${n.fab ? " fab" : ""}${live ? " golive" : ""}${n.d ? " d" : ""}" style="--mo:${MOBILE_ORDER.indexOf(n.k)}" aria-label="${live ? "Live: deine Fahrt läuft" : label}"${n.k === active ? ' aria-current="page"' : ""}>${inner}</a>`;
  };
  const was = tabs.querySelector("a.on:not(.fab):not(.msub)")?.getBoundingClientRect();
  tabs.innerHTML = `<div class="in"><a href="#/" class="brand"><span class="logo">${str(icon.logo)}</span>Komposition</a>${NAV.map(a).join("")}</div>`;
  tabs.hidden = false;
  slidePip(tabs.querySelector("a.on:not(.fab):not(.msub)"), was);
}

// ---- Live-Band: schmale Zeile über der unteren Leiste, solange die eigene Fahrt läuft ----
// Nicht im Feed (dort ist die Live-Karte), nicht auf der Live-Seite und nicht im Check-in.
const band = document.createElement("a");
band.id = "lband"; band.className = "lband"; band.hidden = true;
document.body.insertBefore(band, tabs);
const BAND_OFF = ["feed", "checkin"];
const ring = (f, t) => `<svg class="lb-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19"/><circle cx="22" cy="22" r="19" pathLength="1" stroke-dasharray="${Math.max(.02, f).toFixed(3)} 1"/><text x="22" y="26.5">${t}</text></svg>`;
const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };
export function bandText(t, now = Date.now()) {
  const own = ownPos(), gps = own?.trip_id === t.id ? { lat: own.lat, lon: own.lon, acc: own.acc, at: Date.parse(own.updated_at) } : null;
  const p = progressOf(t, now, gps), S0 = t.stops || [];
  if (p.status === "before") return `Abfahrt ${hm(p.eta[0], S0[0]?.z)} ${inMin(p.eta[0], now)}${p.platforms[0] ? ` · Gleis ${p.platforms[0]}` : ""}`;
  if (p.status === "arrived") return `Angekommen in ${t.to_station}`;
  const ns = S0[p.next];
  return ns ? `${ns.n} ${inMin(p.eta[p.next], now)}` : "Unterwegs";
}
// Hinweis, solange Check-ins auf Netz warten
const pend = document.createElement("a"); pend.className = "banner warn pend"; pend.href = "#/einstellungen";
function paintPending() {
  const n = S.name ? pending().length : 0, top = root.querySelector("header.top");
  if (!n || !top || /^#\/live\//.test(curHash)) return pend.remove(); // auf der Live-Seite läge er unter dem Kopf
  pend.textContent = n === 1 ? "1 Check-in wartet auf Netz und wird automatisch gesendet." : `${n} Check-ins warten auf Netz und werden automatisch gesendet.`;
  if (top.nextElementSibling !== pend) top.after(pend);
}
function paintBand() {
  paintPending();
  const t = liveTrip(), on = !!t && !!S.name && !BAND_OFF.includes(curTab) && !/^#\/(live|checkin)/.test(curHash);
  const was = !band.hidden;
  document.body.classList.toggle("has-band", on);
  if (!on) { band.hidden = true; if (was) dispatchEvent(new Event("resize")); return; }
  if (!was) requestAnimationFrame(() => dispatchEvent(new Event("resize"))); // z.B. Kartenhöhe neu rechnen
  const h = `#/live/${t.id}`;
  if (band.getAttribute("href") !== h) band.setAttribute("href", h);
  const now = Date.now(), own = ownPos(), p = progressOf(t, now, own?.trip_id === t.id ? { lat: own.lat, lon: own.lon, acc: own.acc, at: Date.parse(own.updated_at) } : null);
  const min = Math.max(0, Math.round((p.eta[p.status === "before" ? 0 : p.status === "arrived" ? p.eta.length - 1 : p.next] - now) / 6e4));
  const txt = bandText(t, now), html0 = str(html`${raw(ring(p.status === "arrived" ? 1 : p.f || 0, p.status === "arrived" ? "✓" : min > 99 ? "" : min))}<span class="grow lb-t"><b class="ell">${txt}</b><span class="lb-to">${lineBadge(t)}<span class="ell">→ ${t.to_station}</span></span></span><span class="lb-go" aria-hidden="true">›</span>`);
  if (band.dataset.h !== html0) { band.innerHTML = html0; band.dataset.h = html0; band.setAttribute("aria-label", `Live: ${t.to_station}, ${txt}`); }
  band.hidden = false;
}
// Zustand regelmässig prüfen: Knopf und Band verschwinden nach der Ankunft wieder
setInterval(() => { if (!S.name || tabs.hidden) return; renderTabs(curTab); paintBand(); }, 5000);

// ---- Verlauf: Zurück-Knopf und markierter Tab ----
// Jeder Seiteneintrag im Verlauf merkt sich die vorige App-Seite (kprev) und den markierten Tab (ktab).
function navState(h, tab) {
  const st = history.state || {};
  if (st.kh === h && st.ktab) return st.ktab;
  const ktab = tab.startsWith("*") ? (curHash && curTab ? curTab : tab.slice(1)) : tab;
  try { history.replaceState({ ...st, kh: h, ktab, kprev: curHash && curHash !== h ? curHash : st.kprev || null }, ""); } catch { /* */ }
  return ktab;
}

// Neue Seite: oben beginnen. Zurück (oder vorwärts): dort weiter, wo man war.
try { history.scrollRestoration = "manual"; } catch { /* */ }
const scrollPos = new Map(); // Seite -> Stelle
const jump = (y) => window.scrollTo({ top: y, behavior: "instant" }); // ohne weiches Gleiten (CSS)

export function route() {
  if (!S.name) return;
  const h = location.hash || "#/";
  for (const [re, tab, make, file] of ROUTES) {
    const m = h.match(re);
    if (!m) continue;
    if (file && !views[file]) { // Seite noch nicht geladen: die bisherige bleibt so lange stehen
      if (waiting === h) return; waiting = h;
      const go = () => { if (waiting !== h) return; waiting = ""; if ((location.hash || "#/") === h) route(); };
      loadView(file).then(go, () => { if (waiting !== h) return; waiting = ""; toast("Seite lässt sich nicht laden (kein Netz?).", { label: "Nochmals", fn: route }); });
      return;
    }
    waiting = ""; loadAhead();
    const go = leave(root, curHash, h, history.state?.kh === h);
    cleanup?.(); cleanup = null; current = null;
    const y0 = scrollY, moved = curHash && curHash !== h, again = moved && history.state?.kh === h;
    if (moved) scrollPos.set(curHash, y0);
    const ktab = navState(h, tab);
    curHash = h;
    current = make(m, views[file]);
    renderTabs(ktab);
    // Statusleiste des Handys: auf der Live-Seite in der Farbe der grossen Fläche
    document.querySelectorAll("meta[name=theme-color]").forEach((e) => { e.dataset.c ||= e.content; e.content = h.startsWith("#/live/") ? "#2b3c60" : e.dataset.c; });
    root.innerHTML = str(frame(current));
    // Vorlesehilfen: neue Seite ansagen (Titel und Fokus auf die Überschrift)
    const h1 = root.querySelector("header.top h1"); document.title = h1.textContent.trim() ? `${h1.textContent.trim()} · Komposition` : "Komposition";
    if (moved) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
    if (moved) jump(0);
    cleanup = current.mount?.(root.querySelector("main")) || null;
    hydrateAvatars(root);
    paintBand();
    if (again) jump(scrollPos.get(h) || 0);
    else if (!current.keepScroll) jump(0);
    else if (!moved) jump(y0);
    go(); alive(root.querySelector("main"));
    return;
  }
  location.hash = "#/";
}

function frame(v) {
  return html`<header class="top">
    ${v.back ? html`<a class="ib" href="${v.back}" data-back aria-label="Zurück">${icon.back}</a>` : html`<span class="logo">${icon.logo}</span>`}
    <h1>${v.title}</h1>${v.action || ""}
  </header>
  ${S.offline ? html`<div class="banner warn">Kein Netz. Du siehst den letzten Stand${v.noQueue ? "" : "; Check-ins werden später gesendet"}.</div>` : ""}
  <main>${v.html()}</main>`;
}
// Zurück in der Kopfzeile: echte vorige Seite, wenn sie aus der App stammt (nicht aus dem Check-in), sonst das feste Ziel
root.addEventListener("click", (e) => {
  const b = e.target.closest("a[data-back]"); if (!b || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (layerOpen()) { e.preventDefault(); return history.back(); } // offene Ebene der Seite zuerst schliessen
  const prev = history.state?.kh === curHash ? history.state.kprev : null;
  if (prev && !prev.startsWith("#/checkin")) { e.preventDefault(); history.back(); }
});

// Während eines Tippens nicht neu zeichnen: sonst verschwindet der Knopf unter dem Finger und das Tippen geht verloren
let pressed = false, late = false, presses = 0;
const redraw = () => {
  if (pressed) { late = true; return; }
  if (!current?.refresh) return;
  const m = root.querySelector("main"), y = scrollY; current.refresh(m); jump(y); hydrateAvatars(root);
};
const released = (e) => e.type === "blur" && e.target !== window ? 0 : setTimeout((n) => { if (n !== presses) return; pressed = false; if (late) { late = false; redraw(); } }, 0, presses); // erst nach dem «click»; nicht, wenn schon wieder getippt wird (Zeitgeber kommt bei viel Arbeit erst danach). «blur» nur vom Fenster: Beim Tippen verliert auch der vorher gewählte Knopf den Fokus
addEventListener("pointerdown", () => { pressed = true; presses++; }, true);
for (const e of ["pointerup", "pointercancel", "dragend", "blur"]) addEventListener(e, released, true);
// Verschiebt sich die Seite während des Tippens (oben kommt eine Zeile dazu), gilt der Knopf, auf dem der Finger war, nicht was jetzt dort liegt
let press = null;
addEventListener("pointerdown", (e) => { const el = e.target.closest?.("button,a[href]"); press = el ? { el, x: e.clientX, y: e.clientY } : null; }, true);
addEventListener("click", (e) => {
  const p = press; if (!e.isTrusted || !e.detail) return; press = null; // detail 0: Tastatur
  if (!p?.el.isConnected || p.el.contains(e.target) || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) return;
  e.preventDefault(); e.stopImmediatePropagation(); p.el.click();
}, true);
let wasOffline = S.offline;
on(() => { if (S.loaded) syncLoc(); if (S.name && !tabs.hidden) { renderTabs(curTab); paintBand(); } if (wasOffline !== S.offline) { wasOffline = S.offline; route(); return; } redraw(); });
window.addEventListener("hashchange", () => { resetLayers(); route(); showTour(); offerPush(); offerAbos(); offerApp(); });
// Tooltips (PC): Symbol-Knöpfe ohne sichtbaren Text zeigen ihre Beschriftung beim Darüberfahren.
const tips = (el) => el.querySelectorAll("[aria-label]:not([title])").forEach((e) => { if (e.matches("a,button,select") && !e.textContent.trim()) e.title = e.getAttribute("aria-label"); });
new MutationObserver(() => { tips(root); tieLabels(root); }).observe(root, { childList: true, subtree: true });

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

// ---- Startseite für Neue (nicht angemeldet): was die App kann, Umzug, Anmeldung ----
const FEATS = [
  ["Einchecken ab Standort", "Die App zeigt alle Abfahrten in deiner Nähe oder erkennt den Zug, in dem du schon sitzt."],
  ["Live unterwegs", "Nächster Halt, Gleis, Verspätung und Anschlüsse, auf Wunsch auch als Mitteilung."],
  ["Wagenreihung", "In welchem Sektor dein Wagen hält und welches Fahrzeug du erwischt hast."],
  ["Deine Karte", "Jede Strecke auf der Karte, dazu Bahnhöfe, Fahrzeuge und Abzeichen."],
  ["Statistik & Rückblick", "Kilometer, Pünktlichkeit, Lieblingsstrecke und dein Jahr zum Teilen."],
  ["Mit Kollegen", "Feed, Rangliste und sehen, wer im selben Zug sitzt."],
];
function landing(form) {
  return html`<div class="land">
    <div class="land-night"><header class="land-top"><span class="logo">${icon.logo}</span><b class="grow">Komposition</b><a class="btn s sm" href="#login-card" data-tologin>Anmelden</a></header>
    <section class="land-hero">
      ${invite ? html`<p class="land-inv">Du bist eingeladen</p>` : ""}
      <h1>Jede Fahrt festhalten.</h1>
      <p class="land-lead">Zug, Tram, Bus und Schiff: in Sekunden einchecken, live mitfahren und am Ende des Jahres sehen, wie weit du gekommen bist.</p>
      <p class="mu" style="margin:0">Einchecken heisst hier: deine Fahrt aufschreiben. Ein Billett brauchst du trotzdem.</p>
      <a class="btn" href="#login-card" data-tologin>${invite ? "Jetzt mitmachen" : "Anmelden"}</a>
      <div class="land-demo" aria-hidden="true">
        <div class="ld-row"><span class="ld-badge">S 7</span><b>Rapperswil → Zürich HB</b></div>
        <div class="ld-mu">Nächster Halt <b>Meilen</b> · 17:42 · Gleis 2</div>
        <div class="ld-prog"><i></i></div>
        <div class="ld-row ld-mu"><span>RABe 514 041</span><span class="grow"></span><span class="ld-late">+2'</span></div>
      </div>
    </section>
    </div>
    <section class="land-feat">${FEATS.map(([t, d]) => html`<div class="lf"><b>${t}</b><p>${d}</p></div>`)}</section>
    <section class="land-move card">
      <h2>Schon bei Träwelling oder Viaduct?</h2>
      <ul><li><b>Deine Fahrten kommen mit:</b> Träwelling über deinen Namen, Viaduct über die CSV-Datei. Doppelte werden übersprungen.</li>
      <li><b>Träwelling parallel weiter nutzen:</b> Verbinde dein Konto, dann checkt Komposition dort automatisch mit ein.</li></ul>
    </section>
    <section class="land-join card" id="login-card">
      <h2>${invite ? "Konto erstellen oder anmelden" : "Anmelden"}</h2>
      <p class="mu">${invite ? "Mit deinem Konto nimmst du die Einladung an." : html`Komposition läuft auf Einladung: Frag jemanden, der schon dabei ist, nach einem Link. Damit kannst du hier ein Konto erstellen.`}</p>
      ${form}
    </section>
    <footer class="land-foot mu">Offen und frei (AGPL) · <a href="https://github.com/Jao101/komposition" target="_blank" rel="noopener">Quellcode</a> · Fahrplandaten: opentransportdata.swiss, <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a>, Karten © OpenStreetMap · <button type="button" class="lnk" data-privacy>Datenschutz</button></footer>
  </div>`;
}

// Android-App: Live-Mitteilung und was dem eingebauten Browser fehlt (js/native.js)
if (window.KompApp) import("./native.js").catch(() => {});

// ---- Anmeldung ----
let uid = null;
function authView(kind) {
  tabs.hidden = true; band.hidden = true; document.body.classList.remove("has-band");
  if (kind === "join") {
    root.innerHTML = str(html`<div class="auth"><div class="logo">${icon.logo}</div><h2>Du bist eingeladen </h2>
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
  if (kind === "retry") {
    root.innerHTML = str(html`<div class="auth"><div class="logo">${icon.logo}</div><h2>Keine Verbindung</h2><p class="mu">Du bist angemeldet, aber der Server antwortet gerade nicht. Versuch es gleich nochmals.</p><button class="btn" id="again">Nochmals versuchen</button></div>`);
    document.getElementById("again").onclick = async (e) => { e.target.disabled = true; const { data } = await sb.auth.getSession().catch(() => ({ data: {} })); show(data?.session || null); };
    return;
  }
  if (kind === "pending") { root.innerHTML = str(html`<div class="auth"><div class="logo">${icon.logo}</div><h2>Noch nicht freigeschaltet</h2><p class="mu">Dein Konto ist angemeldet, aber noch kein Mitglied. Füge deinen Einladungslink ein. Hast du keinen, frag jemanden, der schon dabei ist.</p><form id="code"><label class="f" for="inv">Einladungslink</label><input id="inv" required autocomplete="off" placeholder="https://…?einladung=…"><button class="btn" style="margin:14px 0 10px">Weiter</button></form><button class="btn s" id="out">Abmelden</button></div>`); document.getElementById("out").onclick = () => sb.auth.signOut(); 
    document.getElementById("code").onsubmit = (e) => { e.preventDefault(); const v = document.getElementById("inv").value.trim(); invite = /[?&]einladung=([^&#\s]+)/.exec(v)?.[1] || v; try { invite = decodeURIComponent(invite); localStorage.setItem("einladung", invite); } catch { /* privat */ } authView("join"); };
    return; }
  // Mit Einladung ist «Konto erstellen» der Hauptknopf (auch für Enter); wer schon ein Konto hat, wechselt mit dem Link
  const up = !!invite && kind !== "have";
  root.innerHTML = str(landing(html`<form id="login"><label class="f" for="email">E-Mail</label><input id="email" type="email" autocomplete="username" required>
    <label class="f" for="pw">Passwort${up ? " (mindestens 8 Zeichen)" : ""}</label><input id="pw" type="password" autocomplete="${up ? "new-password" : "current-password"}">
    <p class="form-msg" id="lmsg" role="alert" hidden></p>
    <button class="btn" value="${up ? "up" : "in"}" style="margin-top:14px">${up ? "Konto erstellen" : "Anmelden"}</button>
    ${invite ? html`<button class="btn g" type="button" id="swap">${up ? "Ich habe schon ein Konto" : "Neues Konto erstellen"}</button>` : ""}
    <button class="btn g" value="link">${up ? "Ohne Passwort: Link per Mail" : "Passwort vergessen? Login-Link per Mail"}</button></form>`));
  const say = (t, good) => { const m = document.getElementById("lmsg"); m.hidden = false; m.classList.toggle("good", !!good); m.textContent = deErr(t); };
  document.getElementById("swap")?.addEventListener("click", () => { const v = document.getElementById("email").value; authView(up ? "have" : "login"); document.getElementById("email").value = v; document.getElementById("login-card").scrollIntoView(); });
  root.querySelector("[data-privacy]").onclick = () => import("./views/privacy.js").then((m) => { const s = sheet(html`<h2>Datenschutz</h2>${m.privacyHtml()}<button class="btn s" data-zu>Schliessen</button>`); s.el.querySelector("[data-zu]").onclick = () => s.close(); }).catch(() => toast("Kein Netz."));
  root.querySelectorAll("[data-tologin]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.getElementById("login-card").scrollIntoView({ behavior: "smooth" }); setTimeout(() => document.getElementById("email").focus({ preventScroll: true }), 400); }));
  document.getElementById("login").onsubmit = async (e) => { // Knöpfe sperren und zeigen, dass etwas läuft
    e.preventDefault();
    const B = [...e.target.querySelectorAll("button")], b = e.submitter || B[0], was = b.textContent;
    B.forEach((x) => (x.disabled = true)); b.textContent = "Einen Moment …";
    let stay = true; try { stay = await submit(e); } catch (x) { say(x); } finally { if (stay !== "in") { B.forEach((x) => (x.disabled = false)); b.textContent = was; } }
  };
  const submit = async (e) => {
    const k = e.submitter?.value || (up ? "up" : "in"), email = document.getElementById("email").value, password = document.getElementById("pw").value;
    const back = location.origin + location.pathname + (invite ? "?einladung=" + encodeURIComponent(invite) : "");
    if (k === "link") { const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: back, shouldCreateUser: !!invite } }); return error ? say(error) : say("Schau in deine Mails und tippe auf den Link.", true); }
    if (password.length < 8) return say("Bitte ein Passwort mit mindestens 8 Zeichen eingeben.");
    const { data, error } = k === "up" ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: back } }) : await sb.auth.signInWithPassword({ email, password });
    if (error) return say(error);
    if (k === "up" && !data.session) say("Fast fertig: Bestätige deine E-Mail mit dem Link in deinem Postfach.", true); else return "in"; // die App lädt
  };
}

// Name und Nutzer merken: Damit startet die App sofort mit dem gespeicherten Stand, auch ohne Netz oder bei einem Serverfehler
const NAME = "komposition-name", UID = "komposition-uid";
const lget = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
function knownName(id) {
  let who = lget(UID);
  if (!who) { try { who = JSON.parse(lget("komposition-cache-v2"))?.uid; } catch { /* leer */ } } // vor dieser Version gab es nur den Datenstand
  return who === id ? lget(NAME) : "";
}
let booting = null; // solange der gespeicherte Stand gelesen wird
function begin(u, name) { // App mit dem gespeicherten Stand zeigen
  Object.assign(S, { me: u, name, trips: [], likes: [], comments: [], syncAt: null, loaded: false, partial: false });
  return (booting = cached().catch(() => {}).then(() => { if (S.me?.id === u.id && S.name) route(); }));
}
async function show(session) {
  await booting;
  const u = session?.user || null;
  if (!u && storedUser()) { if (!S.name) authView("retry"); return; } // Anmeldung ist noch da, liess sich nur nicht erneuern (kein Netz)
  if (!u) { uid = null; Object.assign(S, { me: null, name: "", trips: [], syncAt: null, loaded: false }); authView("login"); return; }
  if (u.id === uid) { S.me = u; return; } // Supabase meldet dieselbe Anmeldung mehrmals
  uid = u.id;
  const known = knownName(u.id);
  if (lget(UID) && lget(UID) !== u.id) await clearDevice(); // andere Person an diesem Gerät: nichts vom letzten Konto übernehmen
  if (S.me?.id === u.id && S.name) S.me = u; else if (known) await begin(u, known); else Object.assign(S, { me: u, name: "" });
  // Bekanntes Konto: neue Fahrten gleich mitladen, nicht erst nach der Prüfung der Mitgliedschaft (spart bei langsamem Netz eine ganze Wartezeit)
  const early = S.name && !pending().length ? load().then(() => null, (e) => e) : null;
  let r; try { r = await sb.from("members").select("display_name").maybeSingle(); } catch (error) { r = { error }; }
  if (uid !== u.id) return;
  if (r.error) { if (!S.name) { uid = null; return authView("retry"); } } // Serverfehler heisst nicht «kein Mitglied»
  else if (!r.data?.display_name) { S.name = ""; try { localStorage.removeItem(NAME); } catch { /* */ } return authView(invite ? "join" : "pending"); }
  else {
    try { localStorage.setItem(NAME, r.data.display_name); localStorage.setItem(UID, u.id); } catch { /* privat */ }
    if (S.name) S.name = r.data.display_name; else await begin(u, r.data.display_name);
  }
  if (invite) forgetInvite();
  try { if (!(await sendPending())) { const e = early ? await early : await load(); if (e) throw e; } } catch (e) { toast(e.message); } // load() meldet per emit() an die Seite, kein neuer Aufbau (sonst geht Eingetipptes verloren)
  linkUp().then(catchUp); startLocShare(); startExitWatch(); offerTour(u.id);
  setTimeout(() => fillRoutes().catch(() => {}), 4000);
  setTimeout(() => { try { if (localStorage.getItem("komp-ruhe-wart")) import("./laufruhe.js").then((m) => m.ruheSenden()).catch(() => {}); } catch { /* privat */ } }, 5000);
}
// Einführung einmal zeigen: im Feed, damit sie niemanden beim Einchecken oder auf der Live-Seite stört
let tourFor = "";
const showTour = () => { if (tourFor !== S.me?.id || !S.name || !/^#?\/?$/.test(location.hash) || document.querySelector(".sheet-bg")) return; tourFor = ""; import("./tour.js").then((m) => m.openTour()).catch(() => {}); };
const offerTour = (id) => import("./tour.js").then((m) => m.tourDue()).then((due) => { if (due && S.me?.id === id) { tourFor = id; showTour(); } else if (!due) { pushReady = true; offerPush(); offerAbos(); offerApp(); } }).catch(() => {});
// iPhone: nach der Einführung einmal fragen, ob Mitteilungen eingeschaltet werden sollen (js/pushfrage.js)
let pushReady = false;
// Gerät und Konto haben verschiedene Abos: einmal fragen (js/konto.js), im Feed und nie über etwas anderem
const offerAbos = () => { if (pushReady) setTimeout(() => { if (S.name && /^#?\/?$/.test(location.hash) && !document.querySelector(".sheet-bg,.to-bg")) import("./konto.js").then((m) => m.askAbos()).catch(() => {}); }, 1500); };
// Android im Browser: die richtige App ankündigen (js/install.js), nach der Frage zu den Abos
const offerApp = () => { if (pushReady) setTimeout(() => { if (S.name && /^#?\/?$/.test(location.hash)) announceApp(); }, 2500); };
const offerPush = () => { if (pushReady && navigator.standalone === true) setTimeout(() => { if (S.name && /^#?\/?$/.test(location.hash)) import("./pushfrage.js").then((m) => m.askPush()).catch(() => {}); }, 900); };
document.addEventListener("tourzu", () => { pushReady = true; offerPush(); offerAbos(); offerApp(); });
// Träwelling-Verbindung aus dem Konto holen bzw. dort speichern
const linkUp = () => pullLink().then((neu) => { if (neu) { if (location.hash.startsWith("#/einstellungen")) route(); else emit(); } }).catch(() => {});
// Bei Träwelling noch nicht angekommene Check-ins nachholen
const catchUp = () => resend().then((n) => { if (n) { toast(n === 1 ? "Check-in bei Träwelling nachgeholt" : `${n} Check-ins bei Träwelling nachgeholt`); emit(); } }).catch(() => {});
// Vorgemerkte Check-ins senden. Gibt die Anzahl zurück.
async function sendPending() {
  const n = await flushQueue().catch(() => 0);
  if (n) { catchUp(); setTimeout(() => fillRoutes().catch(() => {}), 3000); }
  if (n) toast(n === 1 ? "Vorgemerkter Check-in gesendet" : `${n} vorgemerkte Check-ins gesendet`);
  paintPending();
  return n;
}
{ const u = storedUser(), n = u && knownName(u.id); if (n) begin(u, n); } // nicht auf Supabase warten
sb.auth.onAuthStateChange((_e, s) => setTimeout(() => show(s)));

// ---- Hintergrund ----
const reload = async () => {
  if (!S.name || document.hidden) return;
  if (await sendPending()) return; // hat schon neu geladen
  if (S.name && !document.hidden && !document.querySelector(".sheet-bg") && !current?.busy?.()) load().catch(() => {});
};
setInterval(reload, 60000);
document.addEventListener("visibilitychange", () => { reload(); if (S.name && S.loaded && !document.hidden) catchUp(); });
window.addEventListener("online", () => { S.offline = false; reload(); emit(); });
window.addEventListener("offline", () => { S.offline = true; emit(); });

// Neue Version: Der Service Worker holt sie im Hintergrund als Ganzes. Ist die App eben erst geöffnet und unberührt, gleich neu laden, sonst anbieten.
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller; let asked = Date.now();
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!had) return; // allererster Besuch
    if (performance.now() < 15e3 && !navigator.userActivation?.hasBeenActive) return location.reload();
    toast("Neue Version der App ist da.", { label: "Laden", fn: () => sent().then(() => location.reload()) });
  });
  navigator.serviceWorker.register("sw.js").then((r) => document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - asked > 36e5) { asked = Date.now(); r.update().catch(() => {}); } })).catch(() => {});
}
