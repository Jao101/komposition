// Fahrzeugnummern und Baureihen.
// EVN = 12 Ziffern: UU NN T SSS NNN P (UIC-Typ, Land, Typ, Baureihe, Laufnummer, Prüfziffer).
// UIC-Typ 90–99 = Triebfahrzeuge/Triebzüge, alles andere sind Wagen.

import { COUNTRY, FOUR, SERIES } from "./fleetdata.js";
export const SER = SERIES.CH;

/**
 * Baureihe aus einer Fahrzeugnummer. Schweizer Nummern ohne Land («511 069»), ausländische mit Länderkürzel
 * («D 412 013», «A 1116 200»). Eine vierstellige Nummer ohne Kürzel gilt als österreichisch (z. B. von Hand «1116 200»).
 */
export function typeOf(n, op) {
  n = String(n);
  const loc = n.match(/^(Ge 4\/4 I{1,3}|Ge 6\/6 II|ABe 4\/4 III|ABe 4\/16|ABe 8\/12)( Capricorn| Allegra)? \d+$/);
  if (loc) return (loc[2] || "").trim() || loc[1];
  const m = n.match(/^(?:([A-Z]{1,3}) )?(\d{3,4}) \d{3}$/);
  if (!m) return "";
  const land = m[1] || (m[2].length === 4 ? "A" : "CH");
  if (land === "CH" && m[2] === "526") {
    op = String(op || "").toUpperCase();
    if (/SOB/.test(op)) return /^(CH )?526 1[0-2]\d$/.test(n) ? "Traverso" : "FLIRT";
    return /THU/.test(op) ? "GTW" : "RABe 526";
  }
  return SERIES[land]?.[+m[2]] || "";
}
export const typeFor = (list, op) => [...new Set(list.map((n) => typeOf(n, op)).filter(Boolean))].join(" + ");

/** Land einer Fahrzeugnummer («D 412 013» → "Deutschland"); Schweizer Nummern → "Schweiz". */
export function countryOf(n) {
  n = String(n);
  const m = n.match(/^([A-Z]{1,3}) \d{3,4} \d{3}$/);
  const code = m ? m[1] : /^\d{4} \d{3}$/.test(n) ? "A" : /^\d{3} \d{3}$/.test(n) ? "CH" : "";
  return Object.values(COUNTRY).find(([k]) => k === code)?.[1] || "";
}

/** "948505020152" → {kind, uic, series, number:"502 015", evn} oder null. Ausland zusätzlich country, number mit Kürzel. */
export function parseEvn(raw) {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.length !== 12) return null;
  const kind = d[0] === "9" ? "unit" : "coach";
  const land = COUNTRY[+d.slice(2, 4)]?.[0];
  if (!land || land === "CH") return { kind, uic: d.slice(0, 2), series: d.slice(5, 8), number: `${d.slice(5, 8)} ${d.slice(8, 11)}`, evn: d };
  const series = FOUR.has(land) ? d.slice(4, 8) : d.slice(5, 8);
  return { kind, uic: d.slice(0, 2), country: land, series, number: `${land} ${series} ${d.slice(8, 11)}`, evn: d };
}

/** Von Hand eingegebene Nummer vereinheitlichen: volle EVN eines Triebfahrzeugs → Kurzform, sonst unverändert. */
export const normNr = (s) => { s = String(s).trim(); const e = /^[\d\s-]+$/.test(s) && parseEvn(s); return e && e.kind === "unit" ? e.number : s; };

const nameKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
export const sameStop = (sp, q) => !!q && !!sp && ((q.id && sp.uic && String(sp.uic).slice(-5) === String(q.id).slice(-5)) || (q.n && nameKey(sp.name) === nameKey(q.n)));

// Triebfahrzeug nach Schweizer Bezeichnung: Grossbuchstaben + e/m/h (Ge, ABe, BDe, Gem); Wagen sind A, B, WR, Bt …
const MOTOR = /^[A-Z]{1,4}(e|em|eh|m|h)$/;
// RhB-Baureihen nach Nummernbereich (allgemein bekannte Bereiche, unbekannte Nummern zeigen nur den Typ)
// Triebzüge: Wagennummern sind 5-stellig (31065 = Wagen 0 von Zug 3165); Typ des Endwagens egal (Be oder ABe).
const LOCAL = [["Ge", 601, 610, "Ge 4/4 I"], ["Ge", 611, 633, "Ge 4/4 II"], ["Ge", 641, 652, "Ge 4/4 III"], [null, 3101, 3105, "ABe 4/16"], [null, 3111, 3166, "ABe 4/16 Capricorn"], [null, 3501, 3515, "ABe 8/12 Allegra"], ["Ge", 701, 707, "Ge 6/6 II"], ["ABe", 51, 56, "ABe 4/4 III"]];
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
export function findFormations(o, depth = 0) {
  if (!o || typeof o !== "object" || depth > 3) return null;
  if (Array.isArray(o.formations)) return o.formations;
  for (const v of Object.values(o)) { const f = !Array.isArray(v) && findFormations(v, depth + 1); if (f) return f; }
  return null;
}

/**
 * Fahrzeug (Triebzug/Lok) eines Eintrags der Formation: { unit } (Nummer für die Sammlung) oder { coach } (EVN eines Wagens ohne Antrieb).
 * Schmalspur (z. B. RhB): Ersatz-EVN. Erkennbar an einer Hausnummer unter 7 Stellen (echte EVN: 7 Stellen)
 * oder an einer Baureihe, die mit 0 beginnt. Dann zählen Typ (Ge, ABe …) und Hausnummer.
 * Der Endwagen (Parent) ist oft ein Steuerwagen (ABt, At); gezählt wird darum der Wagen mit Antrieb (ABe, Be, Ge).
 * Mehrere Triebwagen desselben Zugs ergeben dieselbe Nummer und werden über den Namen zusammengefasst.
 */
export function unitOfVehicle(v) {
  const id = v?.vehicleIdentifier || {};
  const own = parseEvn(id.evn), parent = parseEvn(id.parentEvn);
  if (own && ((!own.country && own.series[0] === "0") || (id.vehicleNumber && String(id.vehicleNumber).length < 7))) {
    return MOTOR.test(id.typeCodeName || "") && id.vehicleNumber ? { unit: localName(id.typeCodeName, id.vehicleNumber) } : { coach: own.evn };
  }
  const unit = parent?.kind === "unit" ? parent : own?.kind === "unit" ? own : null;
  return unit ? { unit: unit.number } : own && !/^0000/.test(own.evn) ? { coach: own.evn } : {};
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
    const u = unitOfVehicle(v);
    if (u.unit) units.add(u.unit); else if (u.coach) coaches.add(u.coach);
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

/** Betreiber zur Auswahl (Vorschläge beim Bearbeiten). Freier Text bleibt möglich. */
export const OPERATOR_NAMES = ["SBB", "BLS", "SOB", "Thurbo", "RhB", "zb", "MGB", "SZU", "MBC", "TPF", "TRN", "TPC", "AB", "BOB", "RBS", "FART", "ASM", "VZO", "PostAuto", "VBZ", "Bernmobil", "tl", "TPG", "VBL", "VBSG", "BVB", "SGV", "ZSG", "ÖBB", "DB", "SNCF", "Trenitalia", "Flixtrain", "Westbahn"];
/** Vorschlagsliste: bekannte Betreiber plus eigene frühere Einträge, ohne Doppel (Gross/klein egal). */
export function operatorChoices(used = []) {
  const seen = new Set(), out = [];
  for (const o of [...OPERATOR_NAMES, ...used]) { const n = String(o || "").replace(/-.*/, "").trim(), k = n.toLowerCase(); if (n && !/^\d+$/.test(n) && !seen.has(k)) { seen.add(k); out.push(n); } }
  return out;
}
