// Einstellungen, Datenschutz, Träwelling verbinden und Einführung: Regeln und Texte aus js/ (wie die Website), hier als Daten zum Zeichnen.
import { sb, dropSession } from "../../../js/api.js";
import { S, emit, pending, flushQueue, failedCheckins, retryFailed, clearFailed, clearDevice, load } from "../../../js/store.js";
import { toast } from "../../../js/ui.js";
import { trwlAccount, mirrorOn, setMirror, connect, finishConnect, disconnect, forget, saveLink, saveLater, pullLink } from "../../../js/traewelling.js";
import { resend } from "../../../js/trwlsend.js";
import { shareOn, setShare } from "../../../js/locshare.js";
import { quickOn, setQuick } from "../../../js/checkin.js";
import { exportCsv, CSV_NAME, DELETE_TEXT, nameFits, deleteMyAccount, unsentText, SHARE_MORE, QUICK_TEXT, ABOUT, TEILE, PRIVACY, PRIVACY_END } from "../../../js/setzseite.js";
import { viaNow, viaOpen, viaFile } from "../../../js/viaductseite.js";
import { STEPS, todo, tourDue, markSeen } from "../../../js/tour.js";
import { BOX, OPEN, DRIVEN } from "../../../js/tourmap.js";

/** Absatz mit Links: [{ t, u }], u = Adresse oder "" */
const linked = (L) => L.map((x) => (Array.isArray(x) ? { t: x[0], u: x[1] } : { t: x, u: "" }));
export function settingsPage() {
  const a = trwlAccount(), bad = failedCheckins();
  return { bad: bad.length ? { t: `${bad.length} Check-in${bad.length > 1 ? "s" : ""} abgelehnt`, sub: bad.map((x) => `${x.row.from_station} → ${x.row.to_station}: ${x.error}`).join(" · ") } : null,
    wait: pending().length ? `${pending().length} Check-in${pending().length > 1 ? "s" : ""} warten auf Netz` : "", share: shareOn(), shareMore: SHARE_MORE, quick: quickOn(), quickText: QUICK_TEXT, name: S.name || "Unbekannt",
    trwl: a ? { user: a.user || "", saved: !!a.saved, mirror: mirrorOn() } : null, unsent: unsentText(), del: DELETE_TEXT, about: ABOUT.map(linked), teile: TEILE.map(([k, t, sub]) => ({ k, t, sub: k === "traewelling" && a ? `Verbunden${a.user ? ` als @${a.user}` : ""}` : sub })), via: viaNow() };
}
export const privacyPage = () => ({ parts: PRIVACY.map(([t, list]) => ({ t, list })), end: linked(PRIVACY_END) });

// ---- Einführung ----
let due = "", known = ""; // Nutzer, dem sie noch gezeigt werden soll
export const tourOpen = () => !!due && due === S.me?.id;
export const offerTour = (id) => tourDue().catch(() => false).then((d) => { if (S.me?.id !== id) return; if (d) due = id; known = id; emit(); });
/** Einführung vorbei (oder nicht nötig): erst dann fragt die App von selbst etwas */
export const tourDone = () => known === S.me?.id && !tourOpen();
export const tourPage = () => ({ steps: STEPS.map(({ pic, t, d = "", more = "" }) => ({ pic, t, d, more })), todo: todo().map(([t, d, href]) => ({ t, d, href })), year: String(new Date().getFullYear()), box: BOX, open: OPEN, driven: DRIVEN });

/** Verbindung aus dem Konto holen, dann nicht gesendete Check-ins nachholen (wie linkUp und catchUp in js/main.js) */
export const linkUp = () => pullLink().then((neu) => neu && emit()).catch(() => {}).then(resend).then((n) => { if (n) { toast(n === 1 ? "Check-in bei Träwelling nachgeholt" : `${n} Check-ins bei Träwelling nachgeholt`); emit(); } }).catch(() => {});

export const setActions = {
  async setShare({ on }) { setShare(on); toast(on ? "Standort wird während der Fahrt geteilt" : "Standort wird nicht mehr geteilt"); emit(); return {}; },
  async setQuick({ on }) { setQuick(on); toast(on ? "Schnell einchecken ist an" : "Vor dem Einchecken kommen die Angaben"); emit(); return {}; },
  async setPassword({ pw }) { if (String(pw).length < 8) return { msg: "Mindestens 8 Zeichen." }; const { error } = await sb.auth.updateUser({ password: pw }); if (error) return { msg: error.message }; toast("Passwort gespeichert"); return { ok: true }; },
  async setRetry() { retryFailed(); emit(); const n = await flushQueue(); toast(n ? `${n} Check-in(s) gesendet` : "Wieder vorgemerkt"); if (n) await load().catch(() => {}); emit(); return {}; },
  async setDrop() { clearFailed(); toast("Verworfen"); emit(); return {}; },
  async setFlush() { const n = await flushQueue(); toast(n ? `${n} Check-in(s) gesendet` : "Nichts gesendet (offline?)"); emit(); return {}; },
  async setExport() { return { name: CSV_NAME, text: await exportCsv() }; },
  async viaOpen() { await viaOpen().catch(() => {}); return {}; },
  async viaFile({ again }) { return viaFile(!!again); },
  async setDelete({ name }) {
    if (!nameFits(name)) return { msg: "Der Name stimmt nicht." };
    if (!navigator.onLine) return { msg: "Kein Netz: Bitte später nochmals." };
    try { await deleteMyAccount(); } catch { return { msg: "Das Konto liess sich nicht löschen. Bitte nochmals versuchen." }; }
    forget(); await sb.auth.signOut({ scope: "local" }).catch(() => {}); await clearDevice(); dropSession(); return { ok: true };
  },
  /** Anmeldung bei Träwelling: Die App öffnet die Seite (siehe location.assign in umgebung.js) und gibt mit trwlBack die Rücksprung-Adresse zurück */
  async trwlConnect() { await connect(""); return {}; },
  async trwlBack({ url }) {
    location.search = new URL(url).search; let r; try { r = await finishConnect(); } finally { location.search = ""; }
    toast(r?.ok ? `Mit Träwelling verbunden${r.user ? " als @" + r.user : ""}` : "Verbindung mit Träwelling hat nicht geklappt."); emit(); if (r?.ok) await linkUp(); emit(); return { ok: !!r?.ok };
  },
  async trwlSave() { const ok = await saveLink().catch(() => false); emit(); toast(ok ? "Im Konto gespeichert" : "Speichern hat nicht geklappt. Bitte nochmals versuchen."); return {}; },
  async trwlLater() { saveLater(); emit(); toast("Geht jederzeit in den Einstellungen bei Träwelling."); return {}; },
  async trwlMirror({ on }) { setMirror(on); emit(); toast(on ? "Check-ins gehen auch an Träwelling" : "Check-ins nur noch in Komposition"); return {}; },
  async trwlOff() { const ok = await disconnect().catch(() => false); emit(); toast(ok ? "Träwelling getrennt" : "Trennen hat nicht geklappt. Bitte nochmals versuchen."); return {}; },
  async tourSeen() { due = ""; emit(); await markSeen().catch(() => {}); return {}; },
};
