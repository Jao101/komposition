// Kalender-Export (iCalendar, RFC 5545): jede Fahrt als Termin. Mit Abfahrt und Ankunft als Zeitraum (UTC),
// sonst als ganztägiger Termin am Reisetag.
import { infoOf } from "./modes.js";

const escTxt = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utc = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const day = (s) => String(s || "").replace(/-/g, "").slice(0, 8);
const nextDay = (s) => { const d = new Date(String(s).slice(0, 10) + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return day(d.toISOString()); };

// Zeilen über 75 Bytes falten (Folgezeile beginnt mit Leerzeichen), ohne Zeichen zu zerschneiden
function fold(line) {
  const enc = new TextEncoder(), out = [];
  let cur = "", n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; n = 0; }
    cur += ch; n += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Fahrten → Text einer .ics-Datei. now: Zeitstempel (für DTSTAMP, im Test fest). */
export function toICS(trips, now = new Date()) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Komposition//Fahrten//DE", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Komposition – Fahrten"];
  const stamp = utc(now);
  for (const t of trips) {
    if (!t.traveled_on && !t.dep) continue;
    const m = infoOf(t), tr = String(t.train || "").trim(), cat = String(t.category || "").trim();
    const line = cat && !tr.toUpperCase().startsWith(cat.toUpperCase()) ? `${cat} ${tr}`.trim() : tr;
    const desc = [
      line && `${m.label} ${line}`, t.operator, t.km ? `${t.km} km` : "", t.delay_min ? `+${t.delay_min} Min. Verspätung` : "",
      (t.vehicle_numbers || []).length ? `Fahrzeug: ${t.vehicle_numbers.join(", ")}${t.vehicle_type ? ` (${t.vehicle_type})` : ""}` : "", t.note,
    ].filter(Boolean).join("\n");
    L.push("BEGIN:VEVENT", `UID:fahrt-${t.id}@komposition`, `DTSTAMP:${stamp}`);
    if (t.dep && t.arr && +new Date(t.arr) > +new Date(t.dep)) L.push(`DTSTART:${utc(t.dep)}`, `DTEND:${utc(t.arr)}`);
    else L.push(`DTSTART;VALUE=DATE:${day(t.traveled_on)}`, `DTEND;VALUE=DATE:${nextDay(t.traveled_on)}`);
    L.push(`SUMMARY:${escTxt(`${m.icon} ${line ? line + " " : ""}${t.from_station} → ${t.to_station}`)}`);
    if (t.from_station) L.push(`LOCATION:${escTxt(t.from_station)}`);
    if (desc) L.push(`DESCRIPTION:${escTxt(desc)}`);
    L.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
