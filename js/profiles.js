// Profilbild und Bio. Braucht die Migration supabase/migrations/20261217170000_profiles_avatar_bio.sql.
// Fehlt die Tabelle, ist S.profilesOk false und die Oberfläche blendet alles dazu aus.
import { sb } from "./api.js";
import { S, emit } from "./store.js";
import { sheet, toast } from "./ui.js";
import { html } from "./lib/util.js";

/** Einladungslink erstellen und zum Teilen anbieten (Feed, Profil). */
export async function inviteFriend() {
  const { data, error } = await sb.rpc("create_invite"); if (error) return toast(error.message);
  const url = location.origin + location.pathname + "?einladung=" + data;
  const s = sheet(html`<h3>Kollegen einladen</h3><p class="mu">Dieser Link gilt 7 Tage und für eine Person.</p><input readonly value="${url}" aria-label="Einladungslink">
    ${navigator.share ? html`<button class="btn" data-ishare style="margin-top:14px">Link teilen</button>` : ""}<button class="btn ${navigator.share ? "s" : ""}" data-icopy style="margin-top:10px">Link kopieren</button>`);
  s.el.querySelector("[data-ishare]")?.addEventListener("click", () => navigator.share({ title: "Komposition", text: "Komm zu Komposition: Zugfahrten einchecken und sammeln.", url }).catch(() => {}));
  s.el.querySelector("[data-icopy]").onclick = async () => { try { await navigator.clipboard.writeText(url); toast("Link kopiert"); } catch { s.el.querySelector("input").select(); toast("Link markiert. Bitte von Hand kopieren."); } };
}
export const profileOf = (uid) => S.profiles?.find((p) => p.user_id === uid) || null;

const KEY = "komp-profiles"; // letzter Stand auf dem Gerät (Start ohne Netz)
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: S.me?.id, rows: S.profiles })); } catch { /* voll oder privat */ } };
/** Gespeicherten Stand zeigen, bevor das Netz antwortet */
export function restore() {
  if (!S.profilesOk) try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); if (c?.rows && c.uid === S.me?.id) { S.profiles = c.rows; S.profilesOk = true; } } catch { /* kaputt */ }
}
/** Ohne Netz bleibt der letzte Stand. Nur wenn die Tabelle fehlt, wird alles dazu ausgeblendet. */
export async function loadProfiles() {
  const me = S.me?.id;
  const r = await sb.from("profiles").select("*");
  if (S.me?.id !== me) return;
  if (r.error) { if (/^(42P01|PGRST205)$/.test(r.error.code || "") || /schema cache|does not exist/i.test(r.error.message || "")) { S.profilesOk = false; S.profiles = []; } return; }
  S.profilesOk = Array.isArray(r.data); S.profiles = r.data || []; keep();
}

const urls = new Map(); // path → {url, at}
async function signed(path) {
  const c = urls.get(path);
  if (c && Date.now() - c.at < 50 * 60e3) return c.url;
  const { data, error } = await sb.storage.from("avatars").createSignedUrl(path, 3600);
  if (error) return null;
  urls.set(path, { url: data.signedUrl, at: Date.now() });
  return data.signedUrl;
}

/** Ersetzt die Anfangsbuchstaben-Kreise (.av[data-uid]) durch Profilbilder, wo vorhanden. */
export async function hydrateAvatars(root = document) {
  if (!S.profilesOk) return;
  for (const el of root.querySelectorAll(".av[data-uid]")) {
    const p = profileOf(el.dataset.uid);
    if (!p?.avatar_path || el.dataset.done === p.avatar_path) continue;
    const url = await signed(p.avatar_path);
    if (url && el.isConnected) { el.style.background = `center/cover url("${url}")`; el.textContent = ""; el.dataset.done = p.avatar_path; }
  }
}

/** Bild verkleinern (max. 256 px, JPEG), damit es klein bleibt und kein EXIF/GPS mitgeht. */
export async function shrink(file, max = 256) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Bild nicht lesbar"))), "image/jpeg", 0.85));
}

/** Profil speichern. image: neues Bild (JPEG) oder null, drop: Bild entfernen. → Fehlertext oder "" */
export async function saveProfile({ bio, image = null, drop = false }) {
  const mine = profileOf(S.me.id), old = mine?.avatar_path || null, box = sb.storage.from("avatars"); let path = old;
  // Reihenfolge: erst neues Bild hochladen, dann Datenbank umstellen, erst danach das alte Bild löschen.
  if (image) { path = `${S.me.id}/avatar-${Date.now()}.jpg`; const { error } = await box.upload(path, image, { contentType: "image/jpeg" }); if (error) return error.message; }
  if (drop) path = null;
  const { error } = await sb.from("profiles").upsert({ user_id: S.me.id, bio: bio ?? mine?.bio ?? "", avatar_path: path });
  if (error) { if (image) box.remove([path]); return error.message; }
  if (old && old !== path) box.remove([old]);
  await loadProfiles(); emit(); return "";
}

export function editProfile(onDone) {
  const mine = profileOf(S.me.id);
  const s = sheet(html`<h3>Profil bearbeiten</h3><form>
    <label class="f">Profilbild (wird auf 256 px verkleinert)</label><input name="img" type="file" accept="image/*">
    <label class="f">Bio (max. 200 Zeichen)</label><textarea name="bio" maxlength="200" rows="3">${mine?.bio || ""}</textarea>
    <button class="btn" style="margin-top:14px">Speichern</button>
    ${mine?.avatar_path ? html`<button class="btn s" type="button" data-rm>Bild entfernen</button>` : ""}</form>`);
  const form = s.el.querySelector("form"), btn = form.querySelector(".btn:not(.s)");
  const busy = (b) => form.querySelectorAll("button").forEach((x) => (x.disabled = b));
  const save = async (what) => {
    busy(true); let err; try { err = await saveProfile(await what()); } catch (e) { err = e.message; }
    if (err) { busy(false); return toast(err); }
    s.close(); onDone?.(); toast("Gespeichert");
  };
  form.onsubmit = (e) => {
    e.preventDefault(); if (btn.disabled) return;
    const f = form.img.files[0]; save(async () => ({ bio: form.bio.value.trim(), image: f ? await shrink(f) : null }));
  };
  form.querySelector("[data-rm]")?.addEventListener("click", () => save(async () => ({ drop: true })));
}
