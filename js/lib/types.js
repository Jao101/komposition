// Fahrzeugnummern und Baureihen.
// EVN = 12 Ziffern: UU NN T SSS NNN P (UIC-Typ, Land, Typ, Baureihe, Laufnummer, Prüfziffer).
// UIC-Typ 90–99 = Triebfahrzeuge/Triebzüge, alles andere sind Wagen.

export const SER = {
  // Lokomotiven
  420: "Re 420", 421: "Re 421", 430: "Re 430", 450: "Re 450", 460: "Re 460", 465: "Re 465", 475: "Re 475", 484: "Re 484", 485: "Re 485", 486: "Re 486",
  193: "Vectron", 187: "Traxx", 186: "Traxx", 610: "Ae 610", 620: "Re 620",
  // Triebzüge
  500: "ICN", 501: "Giruno", 502: "FV-Dosto", 503: "Astoro", 504: "RABe 504", 511: "KISS", 512: "KISS", 514: "DTZ",
  520: "GTW", 521: "FLIRT", 522: "FLIRT", 523: "FLIRT", 524: "FLIRT", 525: "NINA", 527: "FLIRT", 528: "MIKA",
  535: "Lötschberger", 560: "Domino", 562: "Domino",
};

export function typeOf(n, op) {
  const m = String(n).match(/^(\d{3}) \d{3}$/);
  if (!m) return "";
  if (m[1] === "526") {
    op = String(op || "").toUpperCase();
    return /THU/.test(op) ? "GTW" : /SOB/.test(op) ? "Traverso / FLIRT" : "RABe 526";
  }
  return SER[m[1]] || "";
}
export const typeFor = (list, op) => [...new Set(list.map((n) => typeOf(n, op)).filter(Boolean))].join(" + ");

/** "948500502015" → {kind, series, number:"502 015"} oder null */
export function parseEvn(raw) {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.length !== 12) return null;
  const kind = d[0] === "9" ? "unit" : "coach";
  return { kind, uic: d.slice(0, 2), series: d.slice(5, 8), number: `${d.slice(5, 8)} ${d.slice(8, 11)}`, evn: d };
}

/**
 * Sucht alle EVNs in einer beliebigen OTD-Antwort.
 * Laut Dokumentation haben Teile eines Gliederzugs oft nur eine «generierte» EVN und verweisen mit einer
 * Parent-EVN auf die echte. Darum: Felder mit «parent…evn» zählen zuerst; gibt es keine, gelten die normalen «evn»-Felder.
 * Die genauen Feldnamen der echten Antwort sind NICHT verifiziert (kein API-Schlüssel); deshalb bewusst tolerant.
 */
export function extractUnits(json) {
  const text = typeof json === "string" ? json : JSON.stringify(json);
  const grab = (re) => [...text.matchAll(re)].map((m) => parseEvn(m[1])).filter(Boolean);
  const parents = grab(/"[A-Za-z]*parent[A-Za-z]*evn[A-Za-z]*"\s*:\s*"?([^",}]+)/gi);
  const plain = grab(/"(?:evn|vehicleNumber)"\s*:\s*"?([^",}]+)/gi);
  const parentUnits = parents.filter((e) => e.kind === "unit");
  const evns = parentUnits.length ? [...parentUnits, ...plain.filter((e) => e.kind === "coach")] : [...plain, ...parents];
  const units = [...new Set(evns.filter((e) => e.kind === "unit").map((e) => e.number))];
  const coaches = new Set(evns.filter((e) => e.kind === "coach").map((e) => e.evn)).size;
  return { units, coaches };
}

/** Familie für das Flottenalbum (KISS = 511+512). */
export const FLEET = [
  ["KISS (RABe 511)", 511, [[1, 69], [101, 124]]],
  ["KISS IR (RABe 512)", 512, [[1, 60]]],
  ["FV-Dosto (RABe 502)", 502, [[1, 23], [201, 230], [401, 409]]],
  ["Giruno (RABe 501)", 501, [[1, 41]]],
  ["ICN (RABe 500)", 500, [[0, 43]]],
  ["DTZ (RABe 514)", 514, [[1, 61]]],
];
export const fleetNumbers = ([, s, ranges]) =>
  ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => `${s} ${String(a + i).padStart(3, "0")}`));
