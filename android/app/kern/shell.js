// Rahmen: laufende Fahrt für den runden Knopf und die Live-Kapsel, Profilbilder
import { sb } from "../../../js/api.js";
import { S, mine, emit } from "../../../js/store.js";
import { isActive, progressOf } from "../../../js/live.js";
import { hm } from "../../../js/lib/format.js";
import { badge } from "./teile.js";

const inMin = (ms, now) => { const m = Math.round((ms - now) / 6e4); return m <= 0 ? "jetzt" : m < 60 ? `in ${m} Min.` : `in ${Math.floor(m / 60)} h ${m % 60} Min.`; };
/** Wie bandText und paintBand in js/main.js */
export function shell(now = Date.now()) {
  const t = mine().find((x) => isActive(x, now)); if (!t) return { live: null };
  const p = progressOf(t, now, null), S0 = t.stops || [], arrived = p.status === "arrived", ns = S0[p.next];
  const min = Math.max(0, Math.round((p.eta[p.status === "before" ? 0 : arrived ? p.eta.length - 1 : p.next] - now) / 6e4));
  const text = p.status === "before" ? `Abfahrt ${hm(p.eta[0], S0[0]?.z)} ${inMin(p.eta[0], now)}${p.platforms[0] ? ` · Gleis ${p.platforms[0]}` : ""}` : arrived ? `Angekommen in ${t.to_station}` : ns ? `${ns.n} ${inMin(p.eta[p.next], now)}` : "Unterwegs";
  return { live: { id: t.id, text, to: t.to_station, badge: badge(t), f: arrived ? 1 : p.f || 0, ring: arrived ? "✓" : min > 99 ? "" : String(min) } };
}

const urls = new Map(), busy = new Set();
/** Profilbilder { user_id: Adresse }, fehlende werden im Hintergrund geholt (Adressen gelten eine Stunde) */
export function avatars() {
  const out = {};
  if (S.profilesOk) for (const p of S.profiles) {
    if (!p.avatar_path) continue; const c = urls.get(p.avatar_path);
    if (c) out[p.user_id] = { url: c.url, key: p.avatar_path };
    if ((!c || Date.now() - c.at > 50 * 6e4) && !busy.has(p.avatar_path)) { busy.add(p.avatar_path); sb.storage.from("avatars").createSignedUrl(p.avatar_path, 3600).then(({ data }) => { if (data) { urls.set(p.avatar_path, { url: data.signedUrl, at: Date.now() }); emit(); } }, () => {}).finally(() => setTimeout(() => busy.delete(p.avatar_path), 6e4)); }
  }
  return out;
}
