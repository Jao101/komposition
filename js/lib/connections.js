// Anschlüsse am Ziel: welche Abfahrten erreiche ich mit der echten Ankunft noch?
// board = Abfahrten wie opendata «stationboard», arr = echte Ankunft (ms), train = eigene Zugnummer (wird ausgelassen).
// Umsteigezeit: ab 5 Min. «erreichbar», 2–4 Min. «knapp». Was darunter liegt, ist weg und erscheint nicht (am grossen Bahnhof wäre sonst die ganze Liste voll davon).
// usual = eigene übliche Ziele ab hier, häufigste zuerst: fav nennt das Ziel, wenn der Zug dort hält.
const no = (j) => { const m = (j.name || "").match(/\d+/) || String(j.trainNumber || "").match(/\d+/); return m ? String(+m[0]) : ""; };

export function connectionsAt(board, { arr, train = "", now = Date.now(), max = Infinity, within = 90, usual = [] } = {}) {
  if (!Array.isArray(board) || !Number.isFinite(arr)) return [];
  const out = [];
  for (const j of board) {
    const plan = Date.parse(j.stop?.departure), d = Math.max(0, +j.stop?.delay || 0);
    if (!Number.isFinite(plan)) continue;
    const dep = plan + d * 6e4, buf = Math.floor((dep - arr) / 6e4);
    if (dep < now || buf < 2 || buf > within) continue; // schon weg, nicht zu schaffen oder zu weit weg
    if (train && no(j) === String(train) && buf <= 3) continue; // der eigene Zug fährt weiter
    if (j.cancelled) continue;
    const halts = (j.passList || []).slice(1).map((p) => nn(p.station?.name)).concat(nn(j.to)), fav = usual.find((n) => halts.includes(nn(n))) || "";
    out.push({ j, dep, buf, fav, key: `${j.stop.departure}|${j.name}|${j.to}`, state: buf >= 5 ? "ok" : "knapp" });
  }
  return out.sort((a, b) => a.dep - b.dep).slice(0, max);
}
export const CONN_TEXT = { ok: "erreichbar", knapp: "knapp", weg: "weg" };

// ---------- Gewählter Anschluss (eingecheckte Folgefahrt) ----------
const nn = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
/** Eigene Folgefahrt: zuerst über previous_id, sonst gleiche Person ab dem Ziel, Abfahrt bis 90 Min. nach der Ankunft. */
export function nextTrip(t, trips) {
  const later = trips.filter((o) => o.id !== t.id && o.user_id === t.user_id);
  const byLink = later.find((o) => o.previous_id === t.id);
  if (byLink) return byLink;
  const arr = Date.parse(t.arr);
  if (!Number.isFinite(arr)) return null;
  return later.filter((o) => nn(o.from_station) === nn(t.to_station) && Date.parse(o.dep) >= arr - 5 * 6e4 && Date.parse(o.dep) <= arr + 90 * 6e4)
    .sort((a, b) => Date.parse(a.dep) - Date.parse(b.dep))[0] || null;
}
/** Zustand eines gewählten Anschlusses: buf = echte Umsteigezeit, plan = geplante (Minuten). Was der Fahrplan vorsieht, gilt als machbar. */
export const connStatus = (buf, plan) => (buf >= Math.min(plan, 5) ? "ok" : buf >= 2 ? "knapp" : "weg");
