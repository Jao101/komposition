// Mitmachen im Sammelalbum: eigene Fotos für Fahrzeuge ohne Bild. Website und native App.
// Braucht die Migration 20261231200000_vehicle_photos.sql; fehlt sie oder das Netz, bleibt alles wie ohne (Zeichnung, kein Knopf).
import { sb } from "./api.js";
import { S, emit } from "./store.js";
import { fotoOf } from "./lib/foto.js";

const BOX = "fahrzeugfotos", KEY = "komp-fotolinks", DAY = 864e5;
let rows = null, who = "", review = false, at = 0, running = null;
let links = {}; try { links = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { /* kaputt */ }

/** Stand holen (höchstens alle 5 Minuten, force: jetzt). Zeichnet neu, wenn sich etwas geändert hat. */
export function loadFotos(force = false) {
  const me = S.me?.id; if (!me) return Promise.resolve();
  if (!force && who === me && Date.now() - at < 3e5) return Promise.resolve();
  if (running) return force ? running.then(() => loadFotos(true)) : running;
  return (running = (async () => {
    const [a, b] = await Promise.all([sb.from("vehicle_photos").select("id,card,user_id,path,rider,status"), sb.from("photo_reviewers").select("user_id")]);
    if (a.error || S.me?.id !== me) return;
    const L = (a.data || []).filter((r) => r.path && !fotoOf(r.card)), need = L.filter((r) => !(links[r.path]?.[1] > Date.now() + DAY)).map((r) => r.path);
    // Links 30 Tage behalten: So bleibt das Bild auf dem Gerät und wird nicht jedes Mal neu geladen
    if (need.length) { const r = await sb.storage.from(BOX).createSignedUrls(need, 30 * 86400); for (const x of r.data || []) if (x.signedUrl) links[x.path] = [x.signedUrl, Date.now() + 30 * DAY]; }
    if (S.me?.id !== me) return;
    links = Object.fromEntries(L.filter((r) => links[r.path]).map((r) => [r.path, links[r.path]])); try { localStorage.setItem(KEY, JSON.stringify(links)); } catch { /* voll */ }
    const old = JSON.stringify([rows, review]); rows = L; review = !!b.data?.length; who = me; at = Date.now();
    if (JSON.stringify([rows, review]) !== old) emit();
  })().catch(() => { /* ohne Netz: später */ }).finally(() => (running = null)));
}
const list = () => (rows && who === S.me?.id ? rows : []), src = (r) => links[r.path]?.[0] || "";

/** Foto einer Karte: das feste, sonst ein freigegebenes von einem Mitglied, sonst null (Zeichnung) */
export function bildOf(key) {
  const f = fotoOf(key); if (f) return f;
  const r = list().find((x) => x.card === key && x.status === "ja" && src(x));
  return r ? { src: src(r), by: `Foto: ${r.rider}`, lic: "", licUrl: "", url: "" } : null;
}
/** Block «Hilf mit» auf der Seite einer Baureihe; null: nichts zeigen. checks: Fotos zum Prüfen (nur für Prüfende) */
export function mitmachen(key) {
  if (!rows || who !== S.me?.id || fotoOf(key)) return null;
  const L = list().filter((r) => r.card === key), ja = L.find((r) => r.status === "ja"), own = L.find((r) => r.user_id === S.me.id);
  const checks = review ? L.filter((r) => r.status === "neu" && r !== own).map((r) => ({ id: r.id, src: src(r), t: `Foto von ${r.rider}` })) : [];
  const wait = !!own && own.status === "neu";
  if (ja && !own && !checks.length) return null;
  return { add: !ja && !own && !checks.length, own: own ? own.id : 0, wait, src: wait ? src(own) : "", checks,
    h: checks.length ? "Foto prüfen" : wait ? "Danke für dein Foto!" : own ? "Dein Foto" : "Noch kein Foto. Hilf mit!",
    t: checks.length ? "Ist es das richtige Fahrzeug, gut zu sehen und ohne erkennbare Personen?" : wait ? "Es wird noch geprüft. Danach sehen es alle Mitglieder." : own ? "Alle Mitglieder sehen es hier mit deinem Namen." : "Hast du dieses Fahrzeug selbst fotografiert? Dann lade dein Foto hoch." };
}
/** Karten mit Fotos, die auf eine Prüfung warten (nur für Prüfende) */
export const offene = () => (review ? list().filter((r) => r.status === "neu" && r.user_id !== S.me?.id).map((r) => r.card) : []);
export const CONSENT = "Mit dem Hochladen bestätigst du: Das Foto ist von dir, und alle Mitglieder dürfen es mit deinem Namen sehen. Ort und Gerät werden aus dem Bild entfernt.";

const msg = (e) => (/duplicate|unique/i.test(e?.message || "") ? "Für dieses Fahrzeug gibt es schon ein Foto." : e?.message || "Das hat nicht geklappt.");
/** image: JPEG, schon verkleinert. Gibt "" oder den Fehlertext zurück. */
export async function sendFoto(key, image) {
  const path = `${S.me.id}/${key}-${Date.now()}.jpg`, box = sb.storage.from(BOX);
  const up = await box.upload(path, image, { contentType: "image/jpeg", cacheControl: "31536000" }); if (up.error) return msg(up.error);
  const { error } = await sb.from("vehicle_photos").insert({ card: key, path });
  if (error) { await box.remove([path]); return msg(error); }
  await loadFotos(true); return "";
}
/** Eigenes Foto entfernen oder eines ablehnen */
export async function dropFoto(id) {
  const r = list().find((x) => x.id === +id); if (!r) return "";
  const { error } = await sb.from("vehicle_photos").delete().eq("id", r.id); if (error) return msg(error);
  await sb.storage.from(BOX).remove([r.path]); await loadFotos(true); return "";
}
export async function okFoto(id) { const { error } = await sb.from("vehicle_photos").update({ status: "ja" }).eq("id", +id); if (error) return msg(error); await loadFotos(true); return ""; }
