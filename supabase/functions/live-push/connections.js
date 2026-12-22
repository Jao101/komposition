// Anschlüsse am Ziel: welche Abfahrten erreiche ich mit der echten Ankunft noch?
// board = Abfahrten wie opendata «stationboard», arr = echte Ankunft (ms), train = eigene Zugnummer (wird ausgelassen).
// Umsteigezeit: ab der nötigen Zeit «erreichbar» (needMin: laut Fahrplan pro Bahnhof, sonst 5 Min.), ab der Hälfte davon «knapp».
// Was darunter liegt, ist weg und erscheint nicht (am grossen Bahnhof wäre sonst die ganze Liste voll davon).
// usual = eigene übliche Ziele ab hier, häufigste zuerst: fav nennt das Ziel, wenn der Zug dort hält.
const NEED = 5, SAME = 2; // Minuten: ohne Angabe, am gleichen Perron
const nums = (g) => (String(g || "").match(/\d+/g) || []).map(Number);
let idxOf = null, idx = null;
/** Liegen zwei Gleise am gleichen Perron? data = data/umsteig.json. "41/42" gilt für beide Gleise. */
export function samePerron(data, station, a, b) {
  const A = nums(a), B = nums(b); if (!A.length || !B.length) return false;
  if (A.some((x) => B.includes(x))) return true;
  return String(data?.perron?.[nn(station)] || "").split(",").some((p) => { const P = nums(p); return A.some((x) => P.includes(x)) && B.some((x) => P.includes(x)); });
}
/** Nötige Umsteigezeit in Minuten: am gleichen Perron 2, sonst der offizielle Wert des Bahnhofs, unbekannt 5. */
export function needMin(data, station, a, b) {
  if (samePerron(data, station, a, b)) return SAME;
  if (data?.min && idxOf !== data) { idx = new Map(); for (const [m, l] of Object.entries(data.min)) for (const n of l.split("|")) idx.set(n, +m); idxOf = data; }
  return (data?.min && idx.get(nn(station))) || NEED;
}
let wayOf = null, way = null;
/** Fussweg von einer Haltestelle (Bus, Tram) zum Bahnhof: { id, name, min } oder null. */
export function walkTo(data, stop) {
  if (!data?.fuss) return null;
  if (wayOf !== data) { way = new Map(); for (const [id, [name, l]] of Object.entries(data.fuss)) for (const x of l.split("|")) { const [k, m] = x.split(":"); way.set(k, { id, name, min: +m }); } wayOf = data; }
  return way.get(nn(stop)) || null;
}
/** Fussweg in Minuten zwischen Ziel von t und Start von n, wenn es der Weg von der Haltestelle zu ihrem Bahnhof ist, sonst null. */
const walkMin = (data, t, n) => { const w = walkTo(data, t.to_station); return w && nn(w.name) === nn(n.from_station) ? w.min : null; };
/** Nötige Zeit für eine eingecheckte Folgefahrt n nach t. Gleise zählen nur, wenn beide Halte gleich heissen; von der Haltestelle zum Bahnhof zählt der Fussweg. */
export const needTrip = (data, t, n, plB, plA) => (nn(t.to_station) === nn(n.from_station) ? needMin(data, n.from_station, plB, plA) : walkMin(data, t, n) ?? Math.max(NEED, needMin(data, t.to_station), needMin(data, n.from_station)));
const no = (j) => { const m = (j.name || "").match(/\d+/) || String(j.trainNumber || "").match(/\d+/); return m ? String(+m[0]) : ""; };

export function connectionsAt(board, { arr, train = "", now = Date.now(), max = Infinity, within = 90, usual = [], data = null, station = "", track = "", walk = 0 } = {}) {
  if (!Array.isArray(board) || !Number.isFinite(arr)) return [];
  const out = [];
  for (const j of board) {
    const plan = Date.parse(j.stop?.departure), d = Math.max(0, +j.stop?.delay || 0);
    if (!Number.isFinite(plan)) continue;
    const dep = plan + d * 6e4, buf = Math.floor((dep - arr) / 6e4);
    if (dep < now || buf < 2 || buf > within) continue;
    const need = walk ? Math.max(SAME, walk) : needMin(data, station, track, j.stop.platform); // walk: Fussweg zum Bahnhof (Minuten)
    if (buf < Math.ceil(walk ? (need * 2) / 3 : need / 2)) continue; // schon weg, nicht zu schaffen oder zu weit weg
    if (train && no(j) === String(train) && buf <= 3) continue; // der eigene Zug fährt weiter
    if (j.cancelled) continue;
    const halts = (j.passList || []).slice(1).map((p) => nn(p.station?.name)).concat(nn(j.to)), fav = usual.find((n) => halts.includes(nn(n))) || "";
    out.push({ j, dep, buf, need, same: !walk && samePerron(data, station, track, j.stop.platform), fav, key: `${j.stop.departure}|${j.name}|${j.to}`, state: buf >= need ? "ok" : "knapp" });
  }
  return out.sort((a, b) => a.dep - b.dep).slice(0, max);
}
export const CONN_TEXT = { ok: "erreichbar", knapp: "knapp", weg: "weg" };

// ---------- Gewählter Anschluss (eingecheckte Folgefahrt) ----------
const nn = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
/** Eigene Folgefahrt: zuerst über previous_id, sonst gleiche Person ab dem Ziel (oder dem Bahnhof daneben, data = Fusswege), Abfahrt bis 90 Min. nach der Ankunft. */
export function nextTrip(t, trips, data = null) {
  const later = trips.filter((o) => o.id !== t.id && o.user_id === t.user_id);
  const byLink = later.find((o) => o.previous_id === t.id);
  if (byLink) return byLink;
  const arr = Date.parse(t.arr);
  if (!Number.isFinite(arr)) return null;
  return later.filter((o) => (nn(o.from_station) === nn(t.to_station) || walkMin(data, t, o) !== null) && Date.parse(o.dep) >= arr - 5 * 6e4 && Date.parse(o.dep) <= arr + 90 * 6e4)
    .sort((a, b) => Date.parse(a.dep) - Date.parse(b.dep))[0] || null;
}
/** Zustand eines gewählten Anschlusses: buf = echte Umsteigezeit, plan = geplante, need = nötige (Minuten). Was der Fahrplan vorsieht, gilt als machbar. */
export const connStatus = (buf, plan, need = NEED) => (buf >= Math.min(plan, need) ? "ok" : buf >= 2 ? "knapp" : "weg");
