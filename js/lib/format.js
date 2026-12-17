const TZ = "Europe/Zurich";
export const hm = (d) => d ? new Date(d).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";
export const dateDe = (d) => d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("de-CH", { day: "numeric", month: "short", year: "numeric" }) : "";
export const dateShort = (d) => d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("de-CH", { weekday: "short", day: "numeric", month: "short" }) : "";
export const zurichDate = (d = new Date()) => new Date(d).toLocaleDateString("sv", { timeZone: TZ });
export const zurichLocalInput = (d) => new Date(d).toLocaleString("sv", { timeZone: TZ }).slice(0, 16).replace(" ", "T");

export function minutes(t) {
  return t.dep && t.arr ? Math.max(0, Math.round((new Date(t.arr) - new Date(t.dep)) / 6e4)) : 0;
}
/** Tatsächliche Ankunft = geplante Ankunft + Verspätung (null ohne Ankunftszeit oder ohne Verspätung). */
export const actualArr = (t) => (t.arr && t.delay_min > 0 ? new Date(+new Date(t.arr) + t.delay_min * 6e4).toISOString() : null);
export function duration(min) {
  if (!min) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
export function ago(d, now = Date.now()) {
  const s = Math.round((now - new Date(d)) / 1000);
  if (s < 60) return "gerade eben";
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  if (s < 7 * 86400) return `vor ${Math.floor(s / 86400)} Tg.`;
  return dateDe(new Date(d).toISOString());
}
export const num = (n, d = 0) => Number(n || 0).toLocaleString("de-CH", { maximumFractionDigits: d });
export const initials = (n) => (String(n || "?").trim()[0] || "?").toUpperCase();
export function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
