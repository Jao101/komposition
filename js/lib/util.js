// Kleine Helfer: HTML-Escape und ein html-Template, das Werte automatisch escaped.
const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => MAP[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);

const part = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : v === false || v == null ? "" : esc(v);
export const html = (strings, ...vals) => raw(strings.reduce((a, s, i) => a + s + (i < vals.length ? part(vals[i]) : ""), ""));
export const str = (v) => (v instanceof Raw ? v.s : String(v ?? ""));

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
// Fehlermeldungen von Server und Browser in verständliches Deutsch; Unbekanntes bleibt, wie es ist.
const ERR = [
  [/invalid login credentials/i, "E-Mail oder Passwort stimmt nicht."],
  [/email not confirmed/i, "Bestätige zuerst deine E-Mail: Der Link ist in deinem Postfach."],
  [/already registered|already been registered/i, "Mit dieser E-Mail gibt es schon ein Konto. Melde dich damit an."],
  [/rate limit|too many requests|only request this after/i, "Zu viele Versuche. Warte ein paar Minuten und versuch es nochmals."],
  [/signups? not allowed|user not found/i, "Zu dieser E-Mail gibt es kein Konto. Neue Konten brauchen einen Einladungslink."],
  [/password should|weak.?password|password is/i, "Dieses Passwort ist zu einfach. Nimm ein längeres."],
  [/validate email|invalid format|email address .* invalid/i, "Diese E-Mail-Adresse stimmt nicht."],
  [/failed to fetch|load failed|networkerror|^network/i, "Keine Verbindung. Versuch es nochmals, sobald du Netz hast."],
  [/timeout|timed out|aborted/i, "Der Server braucht gerade zu lange. Versuch es gleich nochmals."],
  [/row-level security|permission denied/i, "Das ist mit deinem Konto nicht erlaubt."],
  [/jwt/i, "Deine Anmeldung ist abgelaufen. Lade die App neu."],
  [/^typeerror|cannot read propert|undefined is not|null is not/i, "Etwas ging schief. Versuch es nochmals."],
];
export const deErr = (e) => { const t = String(e?.message ?? e ?? ""); return ERR.find(([r]) => r.test(t))?.[1] || t; };
export const uniq = (a) => [...new Set(a)];

export function count(list) {
  const m = {};
  for (const x of list) if (x) m[x] = (m[x] || 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
