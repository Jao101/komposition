// Profilbild und Bio. Braucht die Migration supabase/migrations/20261217170000_profiles_avatar_bio.sql.
// Fehlt die Tabelle, ist S.profilesOk false und die Oberfläche blendet alles dazu aus.
import { sb } from "./api.js";
import { S, emit } from "./store.js";
import { sheet, toast } from "./ui.js";
import { html } from "./lib/util.js";

export const profileOf = (uid) => S.profiles?.find((p) => p.user_id === uid) || null;

export async function loadProfiles() {
  const r = await sb.from("profiles").select("*");
  S.profilesOk = !r.error && Array.isArray(r.data);
  S.profiles = S.profilesOk ? r.data : [];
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
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Bild nicht lesbar"))), "image/jpeg", 0.85));
}

export function editProfile(onDone) {
  const mine = profileOf(S.me.id);
  const s = sheet(html`<h3>Profil bearbeiten</h3><form>
    <label class="f">Profilbild (wird auf 256 px verkleinert)</label><input name="img" type="file" accept="image/*">
    <label class="f">Bio (max. 200 Zeichen)</label><textarea name="bio" maxlength="200" rows="3">${mine?.bio || ""}</textarea>
    <button class="btn" style="margin-top:14px">Speichern</button>
    ${mine?.avatar_path ? html`<button class="btn s" type="button" data-rm>Bild entfernen</button>` : ""}</form>`);
  const form = s.el.querySelector("form");
  const save = async (patch) => {
    const { error } = await sb.from("profiles").upsert({ user_id: S.me.id, bio: mine?.bio || "", avatar_path: mine?.avatar_path || null, ...patch });
    if (error) return toast(error.message);
    await loadProfiles(); emit(); s.close(); onDone?.(); toast("Gespeichert ✓");
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.img.files[0], patch = { bio: e.target.bio.value.trim() };
    try {
      if (f) {
        const path = `${S.me.id}/avatar-${Date.now()}.jpg`;
        const { error } = await sb.storage.from("avatars").upload(path, await shrink(f), { contentType: "image/jpeg" });
        if (error) return toast(error.message);
        patch.avatar_path = path;
        if (mine?.avatar_path) sb.storage.from("avatars").remove([mine.avatar_path]); // altes Bild aufräumen
      }
    } catch (err) { return toast(err.message); }
    save(patch);
  };
  form.querySelector("[data-rm]")?.addEventListener("click", async () => { await sb.storage.from("avatars").remove([mine.avatar_path]); save({ avatar_path: null }); });
}
