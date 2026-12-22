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
  s.el.querySelector("[data-icopy]").onclick = async () => { try { await navigator.clipboard.writeText(url); toast("Link kopiert ✓"); } catch { s.el.querySelector("input").select(); toast("Link markiert. Bitte von Hand kopieren."); } };
}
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
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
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
    if (error) { toast(error.message); return false; }
    await loadProfiles(); emit(); s.close(); onDone?.(); toast("Gespeichert ✓");
    return true;
  };
  const btn = form.querySelector(".btn:not(.s)");
  const busy = (b) => form.querySelectorAll("button").forEach((x) => (x.disabled = b));
  // Reihenfolge: erst neues Bild hochladen, dann Datenbank umstellen, erst danach das alte Bild löschen.
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    const f = e.target.img.files[0], patch = { bio: e.target.bio.value.trim() };
    busy(true);
    let uploaded = null;
    try {
      if (f) {
        const path = `${S.me.id}/avatar-${Date.now()}.jpg`;
        const { error } = await sb.storage.from("avatars").upload(path, await shrink(f), { contentType: "image/jpeg" });
        if (error) throw error;
        uploaded = path; patch.avatar_path = path;
      }
    } catch (err) { busy(false); return toast(err.message); }
    if (await save(patch)) { if (uploaded && mine?.avatar_path) sb.storage.from("avatars").remove([mine.avatar_path]); }
    else { busy(false); if (uploaded) sb.storage.from("avatars").remove([uploaded]); }
  };
  form.querySelector("[data-rm]")?.addEventListener("click", async () => {
    busy(true);
    if (await save({ avatar_path: null })) sb.storage.from("avatars").remove([mine.avatar_path]); else busy(false);
  });
}
