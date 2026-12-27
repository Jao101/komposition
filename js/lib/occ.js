// Auslastung: Wie voll wird der Zug laut Prognose, pro Abschnitt und Klasse?
// Quelle: «Occupancy Forecast» von opentransportdata.swiss (SBB, BLS, Thurbo, SOB, zb). Täglich neu, für ganze Tage im Voraus.
// buildOcc läuft in der GitHub Action (scripts/occ.mjs), die übrigen Funktionen in der App.
//
// Ein Tag ist in SHARDS kleine Dateien geteilt (<Tag>/<Zugnummer mod SHARDS>.json), damit das Handy nur wenige KB lädt:
// { n: [Haltnamen], r: ["0 1 2", … Halte als Nummern aus n], t: { "<Zugnummer>": [Nummer in r, "1121…"] } }
// Die Ziffern: pro Abschnitt zwei, 1. und 2. Klasse. 0 = unbekannt, 1 = wenig, 2 = mittel, 3 = stark besetzt.

export const SHARDS = 16;
export const OCC_OPS = [11, 33, 65, 82, 86];
const LEVEL = { manySeatsAvailable: 1, fewSeatsAvailable: 2, standingRoomOnly: 3 };
const nameKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
export const shardOf = (no) => (/^\d{1,8}$/.test(String(no ?? "")) ? +no % SHARDS : -1);

/** Dateien eines Tages aus den Originaldaten (eine pro Betreiber) → [{ n, r, t }] der Länge SHARDS. */
export function buildOcc(files) {
  const out = Array.from({ length: SHARDS }, () => ({ n: [], r: [], t: {} })), ix = out.map(() => [new Map(), new Map()]);
  const num = (map, list, v) => { if (!map.has(v)) { map.set(v, list.length); list.push(v); } return map.get(v); };
  for (const f of files) for (const t of f.trains || []) {
    const k = shardOf(t.trainNumber), s = t.sections || []; if (k < 0 || !s.length) continue;
    const lv = s.map((x) => ["firstClass", "secondClass"].map((c) => LEVEL[(x.expectedDepartureOccupancies || []).find((o) => o.fareClass === c)?.occupancyLevel] || 0).join("")).join("");
    if (!/[1-3]/.test(lv)) continue;
    const o = out[k], [N, R] = ix[k];
    o.t[+t.trainNumber] = [num(R, o.r, [...s.map((x) => x.departureStationName), s.at(-1).destinationStationName].map((x) => num(N, o.n, x)).join(" ")), lv];
  }
  return out;
}

/** Ein Zug aus einer Datei: { n: [Haltnamen], l: "1121…" } oder null. */
export function occTrain(file, no) {
  const t = file?.t?.[+no]; if (!t) return null;
  return { n: String(file.r[t[0]]).split(" ").map((i) => file.n[i]), l: t[1] };
}

/**
 * Auslastung an einem Halt. at = Haltname; dest = Ziel der Fahrt (leer: noch unbekannt); first = Zug hat 1. Klasse.
 * Am Ziel zählt der Abschnitt davor. → { arr, rows: [{ c: "1. Klasse", l: 1–3 }], peak: { n, l } | null } oder null.
 * peak: Abschnitt bis zum Ziel, auf dem die 2. Klasse voller wird als hier.
 */
export function occAt(t, at, dest = "", first = true) {
  if (!t) return null;
  const K = t.n.map(nameKey), i = K.indexOf(nameKey(at)), d = dest ? K.indexOf(nameKey(dest)) : -1; if (i < 0) return null;
  const arr = i === d || i === K.length - 1, s = arr ? i - 1 : i, lv = (x, c) => +t.l[x * 2 + c] || 0; if (s < 0) return null;
  const rows = [first && { c: "1. Klasse", l: lv(s, 0) }, { c: "2. Klasse", l: lv(s, 1) }].filter((r) => r && r.l);
  if (!rows.length) return null;
  let peak = null;
  if (!arr) for (let x = s + 1; x < d; x++) if (lv(x, 1) > (peak?.l || lv(s, 1))) peak = { n: t.n[x], l: lv(x, 1) };
  return { arr, rows, peak };
}
