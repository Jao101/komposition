const TZ = "Europe/Zurich";
// Uhrzeit in der Ortszeit des Bahnhofs (tz, z. B. «Europe/London»). Weicht sie von der Schweizer Zeit ab, steht das Kürzel dabei (z. B. «07:15 GMT»).
const offset = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(ms).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 6e4) * 6e4; };
/** Minuten seit Mitternacht in der Zeitzone. Der Abstand zu UTC wird pro Tag gemerkt (im Umstellmonat pro Stunde): Bei Tausenden Fahrten ist er sonst spürbar langsam */
const offs = new Map();
export function dayMinute(ms, tz = TZ) {
  const m = new Date(ms).getUTCMonth(), key = `${tz} ${Math.floor(ms / (m === 2 || m === 3 || m === 9 || m === 10 ? 36e5 : 864e5))} ${m}`;
  let o = offs.get(key); if (o === undefined) offs.set(key, (o = offset(ms, tz)));
  return Math.floor((((ms + o) % 864e5) + 864e5) % 864e5 / 6e4);
}
const okTz = (tz) => { try { return !!tz && !!new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { return false; } };
export const otherZone = (d, tz) => okTz(tz) && tz !== TZ && offset(+new Date(d), tz) !== offset(+new Date(d), TZ);
export const hm = (d, tz) => {
  if (!d) return "";
  const z = okTz(tz) ? tz : TZ, s = new Date(d).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: z });
  return otherZone(d, z) ? s + " " + (new Intl.DateTimeFormat("de-CH", { timeZone: z, timeZoneName: "short" }).formatToParts(new Date(d)).find((x) => x.type === "timeZoneName")?.value || "") : s;
};
/** Zeitzone bei Abfahrt bzw. Ankunft einer Fahrt (aus den Halten; ohne Angabe Schweizer Zeit). */
export const depTz = (t) => (t.stops || [])[0]?.z || "";
export const arrTz = (t) => (t.stops || []).at(-1)?.z || "";
/** Datum (JJJJ-MM-TT) in der Ortszeit. */
/** «JJJJ-MM-TTTHH:MM» in der Ortszeit (für Datum-/Zeitfelder). */
export const localInput = (d, tz) => new Date(d).toLocaleString("sv", { timeZone: okTz(tz) ? tz : TZ }).slice(0, 16).replace(" ", "T");
/** Zeit «JJJJ-MM-TTTHH:MM» um Minuten verschieben, ohne Zeitzone (Wanduhr bleibt Wanduhr). */
export const shiftInput = (w, min) => new Date(Date.parse(w + ":00Z") + min * 6e4).toISOString().slice(0, 16);
export const localDate = (d, tz) => new Date(d).toLocaleDateString("sv", { timeZone: okTz(tz) ? tz : TZ });
export const dateDe = (d) => d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("de-CH", { day: "numeric", month: "short", year: "numeric" }) : "";
export const dateShort = (d) => d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("de-CH", { weekday: "short", day: "numeric", month: "short", timeZone: TZ }) : "";
export const zurichDate = (d = new Date()) => new Date(d).toLocaleDateString("sv", { timeZone: TZ });
export const zurichLocalInput = (d) => new Date(d).toLocaleString("sv", { timeZone: TZ }).slice(0, 16).replace(" ", "T");

export function minutes(t) {
  return t.dep && t.arr ? Math.max(0, Math.round((new Date(t.arr) - new Date(t.dep)) / 6e4)) : 0;
}
/** Minuten vor der Fahrplanzeit abgefahren (details.early), sonst 0 */
export const earlyMin = (t) => Math.max(0, +t.details?.early || 0);
/** Für eine Karte mit mehreren Leuten im selben Zug: auch wenn nur jemand mit gleichem Einstieg es eingetragen hat */
export const earlyOf = (t, others = []) => earlyMin(t) || Math.max(0, ...others.filter((o) => o.from_station === t.from_station && +new Date(o.dep) === +new Date(t.dep)).map(earlyMin));
/** Zu früh abgefahren: «2 Min. zu früh (15:28)» oder leer */
export function earlyText(t) {
  const n = earlyMin(t); if (!n) return "";
  return `${n} Min. zu früh${t.dep ? ` (${hm(+new Date(t.dep) - n * 6e4, depTz(t))})` : ""}`;
}
/** Tatsächliche Ankunft = geplante Ankunft + Verspätung (null ohne Ankunftszeit oder ohne Verspätung). */
export const actualArr = (t) => (t.arr && t.delay_min > 0 ? new Date(+new Date(t.arr) + t.delay_min * 6e4).toISOString() : null);
export function duration(min) {
  if (!min) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} Min.` : `${m} Min.`;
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

// ---- Linien-Anzeige («S7», «IC5», «RE33») ----
const FERN = ["IC", "ICE", "EC", "TGV", "RJ", "RJX"];
/** Farbklasse der Linie nach Gattung (ic, s, re, ir oder leer). */
export const lineKind = (cat) => {
  const c = String(cat || "").toUpperCase();
  return FERN.includes(c) ? "ic" : c.startsWith("S") ? "s" : ["RE", "PE"].includes(c) ? "re" : ["IR", "IRE"].includes(c) ? "ir" : "";
};
// Schweizer Bahn-Gattungen mit kurzen Liniennummern: hier ist eine Nummer ab drei Ziffern («18566») die Zugnummer, nicht die Linie.
const RUN = ["S", "SN", "R", "RE", "PE", "IR", "IRE", "IC"];
/**
 * Liniennummer einer Fahrt oder Abfahrt ohne Gattung: t.line, sonst details.line (beim Einchecken gespeichert), sonst t.train –
 * ausser bei Schweizer Zügen eine reine Zugnummer. Busse, Trams und internationale Züge behalten ihre Nummer (B 880, EC 164).
 * Steht die Gattung schon in der Nummer («S 7»), wird sie abgeschnitten.
 */
export function lineNo(t) {
  const c = String(t?.category || "").trim();
  let l = String(t?.line || t?.details?.line || "").trim();
  if (!l && t?.train) { const n = String(t.train).trim(); if (!(/^\d{3,}$/.test(n) && RUN.includes(c.toUpperCase()))) l = n; }
  if (c && l.toUpperCase().startsWith(c.toUpperCase())) l = l.slice(c.length);
  return l.replace(/\s+/g, "");
}
/** Text der Linie: Gattung + Liniennummer («S7», «IC5», «B880»). */
export function lineLabel(t) { return String(t?.category || "").trim() + lineNo(t); }
