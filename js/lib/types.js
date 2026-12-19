// Fahrzeugnummern und Baureihen.
// EVN = 12 Ziffern: UU NN T SSS NNN P (UIC-Typ, Land, Typ, Baureihe, Laufnummer, Prüfziffer).
// UIC-Typ 90–99 = Triebfahrzeuge/Triebzüge, alles andere sind Wagen.

export const SER = {
  // Lokomotiven
  420: "Re 420", 421: "Re 421", 430: "Re 430", 450: "Re 450", 460: "Re 460", 465: "Re 465", 475: "Re 475", 484: "Re 484", 485: "Re 485", 486: "Re 486",
  193: "Vectron", 187: "Traxx", 186: "Traxx", 610: "Ae 610", 620: "Re 620",
  // Triebzüge
  500: "ICN", 501: "Giruno", 502: "FV-Dosto", 503: "Astoro", 504: "RABe 504", 505: "RABe 505", 515: "MUTZ", 511: "KISS", 512: "KISS", 514: "DTZ",
  520: "GTW", 521: "FLIRT", 522: "FLIRT", 523: "FLIRT", 524: "FLIRT", 525: "NINA", 527: "FLIRT", 528: "MIKA",
  535: "Lötschberger", 560: "Domino", 562: "Domino",
};

export function typeOf(n, op) {
  const loc = String(n).match(/^(Ge 4\/4 I{1,3}|ABe 4\/16|ABe 8\/12)( Capricorn| Allegra)? \d+$/);
  if (loc) return (loc[2] || "").trim() || loc[1];
  const m = String(n).match(/^(\d{3}) \d{3}$/);
  if (!m) return "";
  if (m[1] === "526") {
    op = String(op || "").toUpperCase();
    if (/SOB/.test(op)) return /^526 1[0-2]\d$/.test(n) ? "Traverso" : "FLIRT";
    return /THU/.test(op) ? "GTW" : "RABe 526";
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

const nameKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const sameStop = (sp, q) => !!q && !!sp && ((q.id && sp.uic && String(sp.uic).slice(-5) === String(q.id).slice(-5)) || (q.n && nameKey(sp.name) === nameKey(q.n)));

// Triebfahrzeug nach Schweizer Bezeichnung: Grossbuchstaben + e/m/h (Ge, ABe, BDe, Gem); Wagen sind A, B, WR, Bt …
const MOTOR = /^[A-Z]{1,4}(e|em|eh|m|h)$/;
// RhB-Baureihen nach Nummernbereich (allgemein bekannte Bereiche, unbekannte Nummern zeigen nur den Typ)
// Triebzüge: Wagennummern sind 5-stellig (31065 = Wagen 0 von Zug 3165); Typ des Endwagens egal (Be oder ABe).
const LOCAL = [["Ge", 601, 610, "Ge 4/4 I"], ["Ge", 611, 633, "Ge 4/4 II"], ["Ge", 641, 652, "Ge 4/4 III"], [null, 3101, 3105, "ABe 4/16"], [null, 3111, 3166, "ABe 4/16 Capricorn"], [null, 3501, 3515, "ABe 8/12 Allegra"]];
export function localName(type, nr) {
  nr = String(nr);
  const n = nr.length === 5 ? +(nr.slice(0, 2) + nr.slice(3)) : +nr;
  const hit = LOCAL.find(([t, a, b]) => (t === null || t === type) && n >= a && n <= b);
  return `${hit ? hit[3] : type} ${n}`;
}

/**
 * Liest die Antwort des Formation Service v2 (formations[].formationVehicles[]) und gibt nur die Fahrzeuge
 * zurück, die auf der eigenen Strecke im Zug sind: Halt beim Einstieg und (falls bekannt) beim Ausstieg.
 * Format mit echter Antwort geprüft (S-Bahn mit KISS, Dez. 2026). Ohne diese Struktur → null, dann gilt die tolerante Suche unten.
 * from/to: { n: Name, id?: UIC-Nummer }.
 */
// «formations» liegt oben in der Antwort; je nach Weg auch eingepackt (z. B. in «document»)
function findFormations(o, depth = 0) {
  if (!o || typeof o !== "object" || depth > 3) return null;
  if (Array.isArray(o.formations)) return o.formations;
  for (const v of Object.values(o)) { const f = !Array.isArray(v) && findFormations(v, depth + 1); if (f) return f; }
  return null;
}

export function unitsOnRide(json, from, to) {
  const forms = findFormations(typeof json === "string" ? (() => { try { return JSON.parse(json); } catch { return null; } })() : json);
  if (!Array.isArray(forms) || !forms.some((f) => Array.isArray(f?.formationVehicles))) return null;
  const vehicles = forms.flatMap((f) => f?.formationVehicles || []);
  const stopsOfV = (v) => (v.formationVehicleAtScheduledStops || []).map((x) => x.stopPoint);
  const knows = (q) => q && vehicles.some((v) => stopsOfV(v).some((sp) => sameStop(sp, q)));
  const useFrom = knows(from), useTo = knows(to);
  const units = new Set(), coaches = new Set();
  for (const v of vehicles) {
    const sps = stopsOfV(v);
    if (useFrom && !sps.some((sp) => sameStop(sp, from))) continue;
    if (useTo && !sps.some((sp) => sameStop(sp, to))) continue;
    const id = v.vehicleIdentifier || {};
    const own = parseEvn(id.evn), parent = parseEvn(id.parentEvn);
    // Schmalspur (z. B. RhB): Ersatz-EVN. Erkennbar an einer Hausnummer unter 7 Stellen (echte EVN: 7 Stellen)
    // oder an einer Baureihe, die mit 0 beginnt. Dann zählen Typ (Ge, ABe …) und Hausnummer.
    // Der Endwagen (Parent) ist oft ein Steuerwagen (ABt, At); gezählt wird darum der Wagen mit Antrieb (ABe, Be, Ge).
    // Mehrere Triebwagen desselben Zugs ergeben dieselbe Nummer und werden über den Namen zusammengefasst.
    if (own && (own.series[0] === "0" || (id.vehicleNumber && String(id.vehicleNumber).length < 7))) {
      if (MOTOR.test(id.typeCodeName || "") && id.vehicleNumber) units.add(localName(id.typeCodeName, id.vehicleNumber));
      else coaches.add(own.evn);
      continue;
    }
    const unit = parent?.kind === "unit" ? parent : own?.kind === "unit" ? own : null;
    if (unit) units.add(unit.number);
    else if (own && !/^0000/.test(own.evn)) coaches.add(own.evn);
  }
  return { units: [...units], coaches: coaches.size, filtered: !!(useFrom || useTo) };
}

/**
 * Sucht alle EVNs in einer beliebigen OTD-Antwort (Notlösung, falls das Format unbekannt ist).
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

/** EVU-Code des Formationsdienstes aus dem Betreiber (leer = unbekannt). */
export const evuOf = (op = "") => { const o = op.toUpperCase(); return /^SBB/.test(o) ? "SBBP" : /BLS/.test(o) ? "BLSP" : /SOB/.test(o) ? "SOB" : /THURBO|^THU/.test(o) ? "THURBO" : /RHB/.test(o) ? "RhB" : /^ZB|ZENTRAL/.test(o) ? "ZB" : /TPF/.test(o) ? "TPF" : /SZU/.test(o) ? "SZU" : /MBC/.test(o) ? "MBC" : /^TRN|^TR\b/.test(o) ? "TRN" : /ÖBB|OEBB|OBB/.test(o) ? "OeBB" : ""; };
// Nie die Liniennummer nehmen (IC 1 ≠ Zug 1): ohne Zugnummer nur eine mindestens dreistellige Zahl aus dem Namen
export const realNo = (j) => { const m = String(j.trainNumber || "").match(/\d+/) || String(j.name || "").match(/\d{3,}/); return m ? String(+m[0]) : ""; };
