// Einstieg der nativen App: Anmeldung, Laden im Hintergrund und eine Ansicht (Daten zum Zeichnen) je Seite.
// Ablauf wie in js/main.js der Website; Daten, Regeln und Texte kommen aus js/.
import { sb, storedUser } from "../../../js/api.js";
import { S, load, cached, on, emit, flushQueue, refreshAll, pending, clearDevice } from "../../../js/store.js";
import { deErr } from "../../../js/lib/util.js";
import { toast, actions, answer } from "../../../js/ui.js";
import { fillRoutes } from "../../../js/maps.js";
import { feedPage, livePart, rankPage, feedActions } from "./feed.js";
import { tripPage, editPage, fleetPage, ticketPage, tripActions } from "./fahrt.js";
import { checkinPage, passPage, checkinActions } from "./einchecken.js";
import { livePage, liveNow, feedTop, liveActions, startNotify } from "./live.js";
import { mapPage, mapLines, mapPins, mapTrains, netPage, netLines, netPart, sxSeite, mapActions } from "./karte.js";
import { mePage, reviewPage, vehiclesPage, seriesPage, vehiclePage, editMePage, meActions } from "./ich.js";
import { costPage, passTripsPage, manyPage, costActions } from "./kosten.js";
import { settingsPage, privacyPage, tourPage, tourOpen, tourDone, offerTour, linkUp, setActions } from "./setzen.js";
import { notePage, noteActions, pushOff } from "./mitteilungen.js";
import { movePage, pushPage, moveActions } from "./umzug.js";
import { planPage, planTripPage, planActions, startWidget, clearWidget } from "./reise.js";
import { startLocShare } from "../../../js/locshare.js";
import { startExitWatch } from "../../../js/checkout.js";
import { shell, avatars } from "./shell.js";

const NAME = "komposition-name", UID = "komposition-uid", INV = "einladung";
let uid = null, booting = null, screen = "start"; // start | login | retry | pending | join | app
const invite = () => localStorage.getItem(INV) || "";
const setScreen = (s) => { screen = s; tell(); };
let told = false; // mehrere Änderungen kurz nacheinander nur einmal melden
const tell = () => { if (told) return; told = true; queueMicrotask(() => { told = false; __host.emit("change", ""); }); };
on(tell);

function begin(u, name) {
  Object.assign(S, { me: u, name, trips: [], likes: [], comments: [], syncAt: null, loaded: false, partial: false });
  return (booting = cached().catch(() => {}).then(() => { if (S.me?.id === u.id && S.name) setScreen("app"); }));
}
async function show(session) {
  await booting;
  const u = session?.user || null;
  if (!u && storedUser()) { if (!S.name) setScreen("retry"); return; }
  if (!u) { uid = null; clearWidget(); Object.assign(S, { me: null, name: "", trips: [], syncAt: null, loaded: false }); return setScreen("login"); }
  if (u.id === uid) { S.me = u; return; }
  uid = u.id;
  const same = localStorage.getItem(UID) === u.id, known = same ? localStorage.getItem(NAME) : "";
  if (localStorage.getItem(UID) && !same) { clearWidget(); await clearDevice(); } // andere Person an diesem Gerät
  if (S.me?.id === u.id && S.name) S.me = u; else if (known) await begin(u, known); else Object.assign(S, { me: u, name: "" });
  // Bekanntes Konto: neue Fahrten gleich mitladen, nicht erst nach der Prüfung der Mitgliedschaft (spart bei langsamem Netz eine ganze Wartezeit)
  const early = S.name && !pending().length ? load().then(() => null, (e) => e) : null;
  let r; try { r = await sb.from("members").select("display_name").maybeSingle(); } catch (error) { r = { error }; }
  if (uid !== u.id) return;
  if (r.error) { if (!S.name) { uid = null; return setScreen("retry"); } }
  else if (!r.data?.display_name) { S.name = ""; localStorage.removeItem(NAME); return setScreen(invite() ? "join" : "pending"); }
  else {
    localStorage.setItem(NAME, r.data.display_name); localStorage.setItem(UID, u.id);
    if (S.name) S.name = r.data.display_name; else await begin(u, r.data.display_name);
  }
  localStorage.removeItem(INV);
  try { if (!(await sendPending())) { const e = early ? await early : await load(); if (e) throw e; } } catch (e) { toast(e.message); }
  linkUp(); offerTour(u.id); startLocShare(); startExitWatch(); // beides mehrfach aufrufen ist harmlos
  setTimeout(() => fillRoutes().catch(() => {}), 4000);
}
async function sendPending() {
  const n = await flushQueue().catch(() => 0);
  if (n) setTimeout(() => fillRoutes().catch(() => {}), 3000);
  if (n) toast(n === 1 ? "Vorgemerkter Check-in gesendet" : `${n} vorgemerkte Check-ins gesendet`);
  return n;
}
const reload = async () => { if (!S.name || document.hidden) return; if (await sendPending()) return; await load().catch(() => {}); };

// ---- Was die App aufrufen kann: call(id, name, args) → Antwort über emit("reply") ----
const say = (e, good) => ({ msg: deErr(e), good: !!good });
const back = () => location.origin + location.pathname + (invite() ? "?einladung=" + encodeURIComponent(invite()) : "");
const codeOf = (v) => { v = String(v || "").trim(); const c = /[?&]einladung=([^&#\s]+)/.exec(v)?.[1] || v; try { return decodeURIComponent(c); } catch { return c; } };
const api = {
  async login({ mode, email, password }) {
    if (mode === "link") { const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: back(), shouldCreateUser: !!invite() } }); return error ? say(error) : say("Der Link in der Mail öffnet die Website. Setz dort unter Einstellungen ein Passwort und melde dich damit hier an.", true); }
    if (String(password).length < 8) return say("Bitte ein Passwort mit mindestens 8 Zeichen eingeben.");
    const { data, error } = mode === "up" ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: back() } }) : await sb.auth.signInWithPassword({ email, password });
    if (error) return say(error);
    return mode === "up" && !data.session ? say("Fast fertig: Bestätige deine E-Mail mit dem Link in deinem Postfach.", true) : {};
  },
  async join({ name }) { const { error } = await sb.rpc("redeem_invite", { invite_code: invite(), display: name }); if (error) return say(error); localStorage.removeItem(INV); uid = null; const { data: { session } } = await sb.auth.getSession(); await show(session); return {}; },
  async invite({ link }) { const c = codeOf(link); if (!c) return say("Bitte den Einladungslink einfügen."); localStorage.setItem(INV, c); setScreen(S.me ? "join" : "login"); return {}; },
  /** Link zur Website mit der App geöffnet: Einladung oder Anmeldung aus der Mail. Wer schon dabei ist, bleibt, wo er ist. */
  async link({ url }) {
    if (S.name) return {};
    const h = new URLSearchParams(String(url).split("#")[1] || ""), access_token = h.get("access_token"), refresh_token = h.get("refresh_token");
    if (/[?&]einladung=/.test(url)) await api.invite({ link: url });
    if (access_token && refresh_token) { const { error } = await sb.auth.setSession({ access_token, refresh_token }); if (error) toast(deErr(error)); }
    return {};
  },
  async retry() { const { data } = await sb.auth.getSession().catch(() => ({ data: {} })); await show(data?.session || null); return {}; },
  async logout() { await pushOff(); await sb.auth.signOut({ scope: "local" }); await clearDevice(); return {}; }, // nur dieses Gerät: Der Browser bleibt angemeldet
  async refresh() { toast(await refreshAll()); return {}; },
  async toast({ id }) { const f = actions.get(id); actions.delete(id); await f?.(); return {}; },
  async answer(a) { answer(a); return {}; },
  ...feedActions, ...tripActions, ...checkinActions, ...liveActions, ...mapActions, ...meActions, ...costActions, ...setActions, ...moveActions, ...planActions, ...noteActions,
};
globalThis.__call = (id, name, args) => {
  Promise.resolve().then(() => api[name](JSON.parse(args || "{}"))).then((r) => __host.emit("reply", JSON.stringify({ id, r: r ?? {} })), (e) => { console.error(e); __host.emit("reply", JSON.stringify({ id, r: say(e), failed: true })); });
};
// ---- Ansichten: view(name, args) → JSON zum Zeichnen ----
const pages = { mitteilungen: notePage, feed: feedPage, live: livePart, rang: rankPage, fahrt: tripPage, bearbeiten: editPage, flotte: fleetPage, billett: ticketPage, checkin: checkinPage, pass: passPage, fahrtlive: livePage, jetzt: liveNow, oben: feedTop, ich: mePage, rueckblick: reviewPage, fahrzeuge: vehiclesPage, baureihe: seriesPage, fahrzeug: vehiclePage, profilform: editMePage, kosten: costPage, passfahrten: passTripsPage, vielbillette: manyPage, karte: mapPage, kartelinien: mapLines, kartepunkte: mapPins, zuege: mapTrains, netz: netPage, netzlinien: netLines, netzstueck: netPart, stoerungen: sxSeite, einstellungen: settingsPage, datenschutz: privacyPage, einfuehrung: tourPage, umzug: movePage, senden: pushPage, reise: planPage, reiseplan: planTripPage };
globalThis.__view = (name, args) => {
  if (name === "shell") return JSON.stringify({ screen, invited: !!invite(), offline: S.offline, pending: S.name ? pending().length : 0, name: S.name, ...(screen === "app" ? { ...shell(), tour: tourOpen(), ready: tourDone() } : {}) });
  if (name === "avatars") return JSON.stringify(avatars());
  if (screen !== "app") return "null";
  return JSON.stringify(pages[name](JSON.parse(args || "{}")) ?? null);
};

{ const u = storedUser(), n = u && localStorage.getItem(UID) === u.id ? localStorage.getItem(NAME) : ""; if (n) begin(u, n); }
sb.auth.onAuthStateChange((_e, s) => setTimeout(() => show(s)));
setInterval(reload, 60000); startNotify(); startWidget();
document.addEventListener("visibilitychange", () => { if (document.hidden) sb.auth.stopAutoRefresh(); else { sb.auth.startAutoRefresh(); reload().then(() => S.name && S.loaded && linkUp()); } }); // danach nach Träwelling, was inzwischen von selbst eingecheckt wurde
window.addEventListener("online", () => { S.offline = false; reload(); emit(); });
window.addEventListener("offline", () => { S.offline = true; emit(); });
