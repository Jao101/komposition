// Ersatz-Fahrplan: search.ch (nur wenn transport.opendata.ch ausfällt). Wandelt die Antworten in das Format von opendata.ch um.
// Bahnhofsnummern (UIC) sind bei beiden Diensten gleich.
const TZ = "Europe/Zurich";
const tzOffsetMs = (utcMs, tz = TZ) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(utcMs).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000;
};
/** «2026-12-17 21:02:00» (Schweizer Zeit) -> ISO-Zeit mit Zeitzone; null bei leerem Wert. */
export function zurichISO(s, tz = TZ) { // tz: auch für andere Zeitzonen (Ortszeit im Ausland)
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s || "");
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  let ms = guess - tzOffsetMs(guess, tz);
  ms = guess - tzOffsetMs(ms, tz); // zweiter Durchgang wegen Sommer-/Winterzeit
  const off = Math.round((guess - ms) / 6e4), a = Math.abs(off);
  return new Date(guess).toISOString().slice(0, 19) + (off >= 0 ? "+" : "-") + String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0");
}
const toStation = (x) => ({ id: x.id, name: x.label || x.name, coordinate: { type: "WGS84", x: x.lat, y: x.lon }, distance: x.dist != null ? Math.round(x.dist) : null });
/** completion.json (mit show_ids=1&show_coordinates=1) -> Liste wie opendata «locations». */
export const stationsFrom = (list) => (Array.isArray(list) ? list : []).filter((x) => x.id && x.lat != null).map(toStation);
const delayOf = (v) => { const n = parseInt(String(v ?? "").replace(/[^\d-]/g, ""), 10); return Number.isFinite(n) && n > 0 ? n : 0; };
const stopOf = (s) => ({ station: { name: s.name, coordinate: s.lat != null ? { type: "WGS84", x: s.lat, y: s.lon } : null }, arrival: zurichISO(s.arr), departure: zurichISO(s.dep), delay: delayOf(s.arr_delay ?? s.dep_delay), platform: null });
/** stationboard.json (mit show_subsequent_stops=1) -> Abfahrten wie opendata «stationboard». */
export function boardFrom(data, st) {
  const stop0 = data?.stop || st || {};
  return (data?.connections || []).map((c) => {
    const dep = zurichISO(c.time), delay = delayOf(c.dep_delay);
    return {
      name: c["*Z"] || "", category: c["*G"] || "", number: c["*L"] || "", operator: c.operator || "", to: c.terminal?.name || "",
      stop: { departure: dep, platform: c.track ? String(c.track).replace(/!$/, "") : null, delay, prognosis: {} },
      passList: [{ station: { name: stop0.name, coordinate: stop0.lat != null ? { type: "WGS84", x: stop0.lat, y: stop0.lon } : null }, arrival: null, departure: dep, delay, platform: null }, ...(c.subsequent_stops || []).map(stopOf)],
    };
  });
}
// Datum/Zeit für die Abfrage: «2026-12-17 08:15» oder «2026-12-17T08:15» -> date=12/17/2026&time=08:15
export function whenParams(datetime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(datetime || "");
  return m ? `&date=${m[2]}/${m[3]}/${m[1]}&time=${m[4]}` : "";
}
