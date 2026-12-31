// Fahrzeugnummern und Baureihen.
// EVN = 12 Ziffern: UU NN T SSS NNN P (UIC-Typ, Land, Typ, Baureihe, Laufnummer, Prüfziffer).
// UIC-Typ 90–99 = Triebfahrzeuge/Triebzüge, alles andere sind Wagen.

import { COUNTRY, FOUR, SERIES } from "./fleetdata.js";
export const SER = SERIES.CH;

/**
 * Baureihe aus einer Fahrzeugnummer. Schweizer Nummern ohne Land («511 069»), ausländische mit Länderkürzel
 * («D 412 013», «A 1116 200»). Eine vierstellige Nummer ohne Kürzel gilt als österreichisch (z. B. von Hand «1116 200»).
 */
const known = new Map(); // gleiche Nummer, gleicher Betreiber: nur einmal suchen
export function typeOf(n, op) {
  const k = `${n}|${op || ""}`; let x = known.get(k);
  if (x === undefined) known.set(k, (x = findType(n, op)));
  return x;
}
function findType(n, op) {
  n = String(n);
  const bus = busOf(n);
  if (bus) return bus[2];
  const own = LOCAL.find(([, , , name]) => n.startsWith(name + " ") && /^\d+$/.test(n.slice(name.length + 1)));
  if (own) return own[4] || own[7] || own[3];
  const loc = n.match(/^(Ge 4\/4 I{1,3}|Ge 6\/6 II|ABe 4\/4 III|ABe 4\/16|ABe 8\/12)( Capricorn| Allegra)? \d+$/);
  if (loc) return (loc[2] || "").trim() || loc[1];
  const m = n.match(/^(?:([A-Z]{1,3}) )?(\d{3,4}) (\d{3})$/);
  if (!m) return "";
  const land = m[1] || (m[2].length === 4 ? "A" : "CH");
  if (land === "CH" && m[2] === "526") {
    // Nummern gelten für die ganze Baureihe: SOB FLIRT 001–013 und 041–063, Traverso 101–130 (zweites Ende 201–230), Thurbo GTW ab 650
    const k = +m[3];
    if ((k >= 1 && k <= 13) || (k >= 41 && k <= 63)) return "FLIRT";
    if ((k >= 101 && k <= 130) || (k >= 201 && k <= 230)) return "Traverso";
    if (k >= 650 || (k >= 260 && k <= 286)) return "GTW"; // 260–286: früher RM/BLS
    op = String(op || "").toUpperCase();
    return /SOB/.test(op) ? "FLIRT" : /THU/.test(op) ? "GTW" : "RABe 526";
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

/**
 * Von Hand eingegebene Nummer vereinheitlichen: volle EVN eines Triebfahrzeugs → Kurzform.
 * Schmalspur und Seilbahn («Walzer 1003», «ABe 4/12 1003» oder nur «1003» mit Betreiber AB) → Name wie im Flottenalbum.
 */
export const normNr = (s, op) => {
  s = String(s).trim();
  const e = /^[\d\s-]+$/.test(s) && parseEvn(s);
  if (e && e.kind === "unit") return e.number;
  // «500-013», «500013», «RABe 511 040», «d147 565», «511 069-0» → «500 013», «511 040», «D 147 565». Nur bekannte Baureihen, damit Wagen- und Busnummern bleiben
  const g = s.match(/^(?:([A-Za-z]{1,6})[\s-]*)?(\d{3,4})[\s.-]*(\d{3})(?:-\d)?$/);
  if (g) {
    const land = !g[1] || MOTOR.test(g[1]) ? (g[2].length === 4 ? "A" : "CH") : g[1].toUpperCase();
    if (SERIES[land]?.[+g[2]] || (land === "CH" && g[2] === "526")) return `${land === "CH" || (land === "A" && !g[1]) ? "" : land + " "}${g[2]} ${g[3]}`;
  }
  const m = s.match(/^(.*?)\s*(\d{1,5})$/);
  if (!m || (m[1] && !/[a-z]/i.test(m[1]))) return s;
  // «Citaro G 114» beim Betreiber VZO -> «VZO Citaro G 114»; nur «351» bei Betrieben mit bekannten Wagennummern -> Modell aus der Nummer
  const w = nameKey(m[1]), G = fleetGroupOf(op), bus = BUSES.find(([b, k, , , , R]) => w === nameKey(b + k) || (b === G && (w ? w === nameKey(k) : R?.some(([x, y]) => +m[2] >= x && +m[2] <= y))));
  if (bus) return `${bus[0]} ${bus[1]} ${+m[2]}`;
  const p = nameKey(m[1]), n = +m[2], bahn = localOp(op);
  const hit = LOCAL.filter(([, a, b, name, nick, b2, , typ]) => n >= a && n <= b && (p ? (nameKey(name).includes(p) || nameKey(nick) === p || (typ && nameKey(b2 + nick) === p)) && (!bahn || !b2 || b2 === bahn) : b2 && b2 === bahn));
  // Privatbahnen: nur mit passender Bahn (Betreiber oder im Text), damit ein Tram «Be 4/6 61» keine Forchbahn wird
  const own = hit.filter((h) => !h[7] || !p || ((b2) => (bahn === b2 || p.startsWith(nameKey(b2))) && [h[7], b2 + h[7], h[4], b2 + h[4]].some((x) => x && nameKey(x) === p))(h[5]));
  return own.length === 1 ? `${own[0][3]} ${own[0][6] && n % 2 === 0 ? n - 1 : n}` : s;
};

/** Nur die Baureihe statt einer ganzen Nummer («526» bei der SOB)? Nur bei Zügen dieser Bahnen, denn anderswo sind dreistellige Nummern normal. */
export const seriesOnly = (list, op) => /SBB|Bundesbahn|SOB|S[uü]dostbahn|THURBO|BLS|TILO/i.test(op || "") ? list.find((n) => /^\d{3}$/.test(n) && (n === "526" || SER[+n])) || "" : "";

const nameKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
export const sameStop = (sp, q) => !!q && !!sp && ((q.id && sp.uic && String(sp.uic).slice(-5) === String(q.id).slice(-5)) || (q.n && nameKey(sp.name) === nameKey(q.n)));

// Triebfahrzeug nach Schweizer Bezeichnung: Grossbuchstaben + e/m/h (Ge, ABe, BDe, Gem); Wagen sind A, B, WR, Bt …
const MOTOR = /^[A-Z]{1,4}(e|em|eh|m|h)$/;
// Privatbahnen mit eigenen Hausnummern: [Bahn, Typ, Übername, Bereiche, "paar"?]. Name eines Fahrzeugs: «MGB ABeh 8/12 304».
// «paar»: Züge aus zwei Triebwagen mit Doppelnummer (401/402), gezählt wird die ungerade. Quelle: Wikipedia (Dez. 2026), keine amtliche Liste.
const PRIVAT = [
  ["MGB", "ABeh 8/12", "Orion", [[301, 337]]], ["MGB", "ABDeh 4/10", "Komet", [[2011, 2014]]], ["MGB", "ABDeh 4/8", "Komet", [[2021, 2028]]], ["MGB", "BDSeh 4/8", "Zermatt Shuttle", [[2051, 2054]]], ["MGB", "HGe 4/4 II", "", [[3, 5], [101, 109]]],
  ["MOB", "ABe 4/4", "", [[9301, 9306]]], ["MOB", "Be 4/4", "", [[5001, 5004], [9201, 9206]]], ["MOB", "Ge 4/4", "", [[8001, 8002], [8004, 8004]]], ["MOB", "GDe 4/4", "", [[6002, 6003], [6005, 6006]]],
  ["MVR", "ABeh 2/6", "", [[7501, 7508]]], ["MVR", "Bhe 4/8", "", [[301, 305]]],
  ["TPC", "Beh 2/6", "", [[541, 547]]], ["TPC", "ABe 4/8", "", [[471, 473]]], ["TPC", "Beh 4/8", "", [[91, 93], [591, 592]]], ["TPC", "BDeh 4/4", "", [[81, 83], [301, 302], [311, 313], [501, 503]]],
  ["TPF", "ABe 2/4 + Be 2/4", "", [[101, 110]]], ["TPF", "Be 4/4", "", [[121, 124]]],
  ["TMR", "Beh 4/8", "", [[71, 72], [91, 97]]], ["TMR", "BDeh 4/8", "", [[21, 22]]],
  ["MBC", "Be 4/4", "", [[31, 38]], "paar"], ["MBC", "Ge 4/4", "", [[21, 22]]],
  ["NStCM", "ABe 4/8", "", [[401, 420]], "paar"], ["LEB", "RBe 4/8", "", [[41, 50]]], ["LEB", "Be 4/8", "", [[61, 66], [71, 74]]],
  ["travys", "Be 4/4", "", [[3001, 3006]], "paar"], ["travys", "Be 2/6", "GTW", [[2000, 2001]]],
  ["transN", "ABe 4/8", "", [[9, 10]]], ["transN", "Be 4/8", "Littorail", [[31, 35]]],
  ["CJ", "ABe 4/12", "", [[671, 675]]], ["CJ", "ABe 4/8", "", [[676, 676]]], ["CJ", "ABe 2/6", "GTW", [[631, 634]]], ["CJ", "Be 4/4", "", [[651, 651]]],
  ["ASm", "Be 4/8", "Star", [[110, 115]]], ["ASm", "Be 2/6", "GTW", [[501, 507], [509, 513]]],
  ["AVA", "ABe 4/12", "Saphir", [[70, 74]]], ["AVA", "ABe 4/8", "Saphir II", [[41, 45]]], ["AVA", "ABe 4/8 WSB", "", [[28, 39]]], ["AVA", "ABe 4/8 BDB", "Diamant", [[5001, 5014]]], ["AVA", "Be 6/8", "Limmattalbahn", [[8001, 8008]]],
  ["AB", "ABe 4/8", "Frauenfeld–Wil", [[7001, 7005]]], ["AB", "BDeh 3/6", "Rorschach–Heiden", [[25, 25]]], ["AB", "ABDeh 2/4", "Rorschach–Heiden", [[23, 24]]], ["AB", "BDeh 1/2", "Rheineck–Walzenhausen", [[1, 1]]],
  ["FB", "Be 4/6", "", [[61, 73]]], ["FB", "Be 4/4", "", [[51, 58]]], ["FB", "Be 8/8", "", [[21, 32]], "paar"],
  ["WB", "Be 6/8", "Tramlink", [[101, 110]]], ["FLP", "Be 6/8", "Tramlink", [[51, 59]]], ["FART", "ABe 8/16 und 6/12", "Centovalli", [[1101, 1108]]],
  ["BOB", "ABeh 4/8", "", [[331, 345]]], ["BOB", "ABDeh 8/8", "", [[321, 326]]],
  ["WAB", "Bhe 4/8", "", [[141, 150]]], ["WAB", "BDhe 4/8", "", [[131, 134]]], ["WAB", "He(m) 4/4", "", [[41, 43]]], ["JB", "Bhe 4/8", "", [[221, 224]]], ["JB", "BDhe 4/8", "", [[211, 218]]],
  ["BLM", "Be 4/6", "", [[101, 103]]], ["SPB", "He 2/2", "", [[11, 14], [16, 16], [18, 20], [61, 63]]],
  ["GGB", "Bhe 4/6 II", "Polaris", [[3091, 3095]]], ["GGB", "Bhe 4/6", "", [[3081, 3084]]], ["GGB", "Bhe 4/8", "", [[3051, 3054]]], ["GGB", "Bhe 4/4", "", [[3061, 3062]]],
  ["PB", "Bhe 2/2", "", [[41, 48]]], ["RB", "Bhe 4/6", "", [[41, 46]]], ["RB", "BDhe 4/4", "", [[15, 15], [21, 22]]], ["MG", "Bhe 4/8", "", [[11, 14]]],
  ["BRB", "H 2/3", "Dampflok", [[2, 2], [5, 7], [12, 12], [14, 16]]], ["Dolderbahn", "Bhe 1/2", "", [[1, 2]]],
];
// Ausgemustert: nicht mehr im Album, aber alte Fahrten behalten ihren Fahrzeugnamen. Gleicher Aufbau wie PRIVAT.
const EHEMALS = [
  ["MGB", "HGe 4/4 II", "", [[1, 2]]], ["MOB", "GDe 4/4", "", [[6001, 6001], [6004, 6004]]], ["TPC", "BDe 4/4", "", [[401, 404]]], ["transN", "BDe 4/4", "", [[6, 8]]], ["CJ", "BDe 4/4 II", "", [[611, 614]]],
];
// Zeilen für LOCAL: [Typ der Formation, von, bis, Name, Übername, Bahn, "paar"?, Typ]
const PRIV_ROWS = [...PRIVAT, ...EHEMALS].flatMap(([bahn, typ, nick, R, pair]) => R.map(([a, b]) => [null, a, b, `${bahn} ${typ}`, nick, bahn, pair, typ]));
// Schmalspur und Seilbahn nach Hausnummer: [Typ der Formation oder null, von, bis, Name, Kurzname, Bahn].
// RhB: allgemein bekannte Bereiche, Triebzüge haben 5-stellige Wagennummern (31065 = Wagen 0 von Zug 3165); Typ des Endwagens egal.
// Mit «Bahn» gilt ein Bereich nur, wenn der Betreiber bekannt ist (gleiche Nummern gibt es bei mehreren Bahnen).
// Quellen der Bereiche: Wikipedia (Dez. 2026), keine amtliche Liste.
const LOCAL = [
  ["Ge", 601, 610, "Ge 4/4 I"], ["Ge", 611, 633, "Ge 4/4 II"], ["Ge", 641, 653, "Ge 4/4 III"], [null, 3101, 3105, "ABe 4/16"], [null, 3111, 3172, "ABe 4/16 Capricorn", "Capricorn"],
  [null, 3501, 3515, "ABe 8/12 Allegra", "Allegra"], ["Ge", 701, 707, "Ge 6/6 II"], ["ABe", 51, 56, "ABe 4/4 III"],
  [null, 1001, 1005, "ABe 4/12 Walzer", "Walzer", "AB"], [null, 4001, 4011, "ABe 8/12 Tango", "Tango", "AB"],
  [null, 1, 17, "Be 4/10 Worbla", "Worbla", "RBS"], [null, 21, 34, "RABe 4/12 NExT", "NExT", "RBS"], [null, 62, 72, "Be 4/12 Seconda", "Seconda", "RBS"],
  [null, 1, 2, "Felseneggbahn Kabine", "Luftseilbahn Adliswil–Felsenegg", "SZU"],
  ...PRIV_ROWS,
];
/** Fahrzeug mit Namen und Hausnummer aus dem Flottenalbum («ABe 4/12 Walzer 1003», «VZO Citaro G 114»), zählt wie eine Nummer «511 069». */
export const namedUnit = (n) => !!busOf(n) || LOCAL.some(([, , , name]) => String(n).startsWith(name + " ") && /^\d+$/.test(String(n).slice(name.length + 1)));
/** Bahn für die Hausnummern (die meisten sind nicht im Formationsdienst, darum eigene Erkennung aus Kürzel oder Name). */
const BAHNEN = [
  ["RBS", /RBS|BERN[–-]SOLOTHURN/], ["AB", /^AB\b|APPENZELL/], ["SZU", /SZU|SIHLTAL|FELSENEGG/], ["RhB", /RHB|RHÄTISCH/],
  ["MGB", /^MGB|MATTERHORN.GOTTHARD/], ["MVR", /^MVR|MONTREUX.VEVEY/], ["MOB", /^MOB\b|^GPX\b|MONTREUX[ -](BERNER )?OBERLAND/], ["TPC", /^TPC\b|PUBLICS DU CHABLAIS/], ["TPF", /^TPF\b|FRIBOURGEOIS|FREIBURGISCHE VERK/],
  ["RegionAlps", /REGION ?ALPS/], ["TMR", /^TMR\b|TRANSPORTS DE MARTIGNY/], ["MBC", /^MBC\b|MORGES.BI[ÈE]RE/], ["NStCM", /^NSTCM|NYON.S(AIN)?T.C/], ["LEB", /^LEB\b|LAUSANNE.[ÉE]CHALLENS/], ["travys", /^TRAVYS|YVERDON.LES.BAINS.S/], ["transN", /^TRANSN|^TRN\b|NEUCH[ÂA]TELOIS/],
  ["CJ", /^CJ\b|CHEMINS DE FER DU JURA/], ["ASm", /^ASM\b|AARE SEELAND/], ["AVA", /^AVA\b|^WSB\b|^BDWM|AARGAU VERKEHR/], ["FB", /^FB\b|FORCHBAHN/], ["WB", /^WB\b|WALDENBURG/], ["FLP", /^FLP\b|FERROVIE LUGANESI/], ["FART", /^FART\b|AUTOLINEE REGIONALI TICINESI/],
  ["BOB", /^BOB\b|BERNER OBERLAND-BAHN/], ["WAB", /^WAB\b|WENGERNALP/], ["JB", /^JB\b|^JUNGFRAUBAHN/], ["BLM", /^BLM\b|LAUTERBRUNNEN.MÜRREN/], ["SPB", /^SPB\b|SCHYNIGE/], ["GGB", /^GGB\b|GORNERGRAT/], ["PB", /^PILATUS/], ["RB", /^RIGI/], ["MG", /MONTE GENEROSO/], ["BRB", /^BRB\b|BRIENZ.ROTHORN/], ["Dolderbahn", /DOLDER/],
];
export const localOp = (op = "") => { const o = String(op || "").toUpperCase(); return BAHNEN.find(([, re]) => re.test(o))?.[0] || ""; };
export function localName(type, nr, op) {
  nr = String(nr);
  const n = nr.length === 5 ? +(nr.slice(0, 2) + nr.slice(3)) : +nr, bahn = localOp(op);
  const hit = LOCAL.find(([t, a, b, , , b2]) => (t === null || t === type) && n >= a && n <= b && (!b2 || b2 === bahn));
  return `${hit ? hit[3] : type} ${hit?.[6] && n % 2 === 0 ? n - 1 : n}`;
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
export function unitOfVehicle(v, op) {
  const id = v?.vehicleIdentifier || {};
  const own = parseEvn(id.evn), parent = parseEvn(id.parentEvn);
  if (own && ((!own.country && own.series[0] === "0") || (id.vehicleNumber && String(id.vehicleNumber).length < 7))) {
    return MOTOR.test(id.typeCodeName || "") && id.vehicleNumber ? { unit: localName(id.typeCodeName, id.vehicleNumber, op) } : { coach: own.evn };
  }
  const unit = parent?.kind === "unit" ? parent : own?.kind === "unit" ? own : null;
  return unit ? { unit: unit.number } : own && !/^0000/.test(own.evn) ? { coach: own.evn } : {};
}

export function unitsOnRide(json, from, to, op) {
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
    const u = unitOfVehicle(v, op);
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

/**
 * Busse: [Betrieb, Kurzname in der Nummer, Typ, Name im Album, Bestand (0 = nicht bekannt), Nummernbereiche?].
 * Mit Nummernbereichen (Winterthur, VBZ) genügt die Wagennummer: «351» bei Stadtbus Winterthur -> «Winterthur Lion's City GL 351».
 * VZO: Modelle und Bestand laut vzo.ch «Unser Fahrzeugpark» (Dez. 2026: 46 Standardbusse, 55 Gelenkbusse, 3 Kleinbusse, alle Mercedes;
 * die 3 Elektrobusse seit 2024 sind darin mitgezählt). Eine Liste der Wagennummern gibt es nicht öffentlich.
 * Winterthur und VBZ: Wikipedia (Dez. 2026), keine amtliche Liste. Winterthur 146–158 werden bis 2027 geliefert. Bestand 0 bei VBZ: Serie wird gerade ausgemustert, die Quellen nennen verschiedene Zahlen.
 * PostAuto: häufige Modelle laut postauto.ch, Wikipedia und Flottenseite eines Postauto-Unternehmens; weder Bestand noch Nummern sind öffentlich.
 */
export const BUSES = [
  ["VZO", "Citaro", "Mercedes Citaro", "Citaro (Standardbus)", 46],
  ["VZO", "Citaro G", "Mercedes Citaro G", "Citaro G (Gelenkbus)", 55],
  ["VZO", "eCitaro", "Mercedes eCitaro", "eCitaro (Elektrobus)", 3],
  ["VZO", "Sprinter", "Mercedes Sprinter", "Sprinter (Kleinbus)", 3],
  ["PostAuto", "Citaro", "Mercedes Citaro", "Citaro (Standardbus)", 0],
  ["PostAuto", "Citaro K", "Mercedes Citaro K", "Citaro K (kurzer Bus)", 0],
  ["PostAuto", "Citaro G", "Mercedes Citaro G", "Citaro G (Gelenkbus)", 0],
  ["PostAuto", "eCitaro", "Mercedes eCitaro", "eCitaro (Elektrobus)", 0],
  ["PostAuto", "Urbino 12", "Solaris Urbino 12", "Urbino 12 (Standardbus)", 0],
  ["PostAuto", "Urbino 18", "Solaris Urbino 18", "Urbino 18 (Gelenkbus)", 0],
  ["PostAuto", "Urbino electric", "Solaris Urbino electric", "Urbino electric (Elektrobus)", 0],
  ["PostAuto", "Lion's City", "MAN Lion's City", "Lion's City (Gelenkbus)", 0],
  ["PostAuto", "Enviro500", "Alexander Dennis Enviro500", "Enviro500 (Doppelstockbus)", 0],
  ["PostAuto", "Sprinter", "Mercedes Sprinter", "Sprinter (Kleinbus)", 0],
  ["Winterthur", "Swisstrolley 3", "Hess Swisstrolley 3", "Swisstrolley 3 (Gelenk-Trolleybus)", 24, [[101, 124]]],
  ["Winterthur", "lighTram 19 DC", "Hess lighTram 19 DC", "lighTram 19 DC (Gelenk-Trolleybus)", 15, [[131, 158]]],
  ["Winterthur", "lighTram 25 DC", "Hess lighTram 25 DC", "lighTram 25 DC (Doppelgelenk-Trolleybus)", 11, [[401, 411]]],
  ["Winterthur", "Lion's City", "MAN Lion's City", "Lion's City (Standardbus)", 13, [[231, 236], [241, 247]]],
  ["Winterthur", "Lion's City GL", "MAN Lion's City GL", "Lion's City GL (Gelenkbus)", 27, [[351, 372], [374, 378]]],
  ["Winterthur", "Urbino 12", "Solaris Urbino 12", "Urbino 12 (Standardbus)", 4, [[227, 230]]],
  ["Winterthur", "Urbino 18", "Solaris Urbino 18", "Urbino 18 (Gelenkbus)", 8, [[343, 350]]],
  ["VBZ", "Swisstrolley 3", "Hess Swisstrolley 3", "Swisstrolley 3 (Gelenk-Trolleybus)", 0, [[144, 161]]],
  ["VBZ", "Swisstrolley 4", "Hess Swisstrolley 4", "Swisstrolley 4 (Gelenk-Trolleybus)", 21, [[162, 182]]],
  ["VBZ", "Swisstrolley plus", "Hess Swisstrolley plus", "Swisstrolley plus (Gelenk-Trolleybus)", 1, [[183, 183]]],
  ["VBZ", "lighTram 19 DC", "Hess lighTram 19 DC", "lighTram 19 DC (Gelenk-Trolleybus)", 30, [[200, 229]]],
  ["VBZ", "lighTram 3", "Hess lighTram 3", "lighTram 3 (Doppelgelenk-Trolleybus)", 0, [[61, 77]]],
  ["VBZ", "lighTram 4", "Hess lighTram 4", "lighTram 4 (Doppelgelenk-Trolleybus)", 14, [[78, 91]]],
  ["VBZ", "lighTram 5", "Hess lighTram 5", "lighTram 5 (Doppelgelenk-Trolleybus)", 3, [[92, 94]]],
  ["VBZ", "lighTram 25 DC", "Hess lighTram 25 DC", "lighTram 25 DC (Doppelgelenk-Trolleybus)", 13, [[1, 13]]],
  ["VBZ", "Citaro", "Mercedes Citaro", "Citaro (Standardbus)", 0, [[601, 619], [791, 791]]],
  ["VBZ", "Citaro G", "Mercedes Citaro G", "Citaro G (Gelenkbus)", 31, [[401, 431]]],
  ["VBZ", "Volvo 7900", "Volvo 7900 Electric Hybrid", "Volvo 7900 (Hybridbus)", 16, [[620, 635]]],
  ["VBZ", "Volvo 7900 G", "Volvo 7900 Hybrid", "Volvo 7900 G (Hybrid-Gelenkbus)", 32, [[190, 190], [440, 472]]],
  ["VBZ", "Lion's City M", "MAN Lion's City M", "Lion's City M (Midibus)", 0, [[331, 338]]],
  ["VBZ", "Lion's City GL", "MAN Lion's City GL", "Lion's City GL (Gelenkbus)", 6, [[510, 515]]],
  ["VBZ", "Lion's City 12 E", "MAN Lion's City 12 E", "Lion's City 12 E (Elektrobus)", 22, [[636, 657]]],
  ["VBZ", "Lion's City 18 E", "MAN Lion's City 18 E", "Lion's City 18 E (Elektro-Gelenkbus)", 28, [[474, 497], [500, 503]]],
  ["VBZ", "lighTram 10 Plug", "Hess lighTram 10 Plug", "lighTram 10 Plug (Elektro-Midibus)", 15, [[340, 354]]],
  ["VBZ", "Sprinter", "Mercedes Sprinter", "Sprinter (Kleinbus)", 0, [[325, 327]]],
];
/** «VZO Citaro G 114» -> Eintrag aus BUSES, sonst null. Längster Kurzname zuerst (Citaro G vor Citaro). */
export const busOf = (n) => { const m = /^(\S+) (.+) (\d{1,5})$/.exec(String(n).trim()); return m ? BUSES.find(([b, k]) => b === m[1] && k === m[2]) || null : null; };
/** Kennt die App die Wagennummern dieses Modells? Dann muss man es nicht wählen. */
export const busNrKnown = (f) => !f[2] && !!BUSES.find(([b, k]) => `${b} ${k}` === f[1])?.[5];
/** Bus-Nummer aus Modell (Index in FLEET) und eingetippter Wagennummer. */
export const busNr = (f, nr) => { const k = String(nr || "").replace(/\D/g, ""); if (!f || !k) return "";
  if (f[4] === "offen") return f[2].some(([a, b]) => +k >= a && +k <= b) ? `${f[1]} ${String(+k).padStart(3, "0")}` : ""; // neue Züge: Nummer eintippen, im Bereich der Bahn
  return f[2] ? "" : `${f[1]} ${+k}`; };

/**
 * Flottenalbum: [Name, Baureihe (Zahl = Normalspur «SSS NNN», Text = Name + Hausnummer), Nummernbereiche, Bahn].
 * Nur Fahrzeuge, die noch fahren (Stand Dez. 2026). Quellen: Flottenseiten der Bahnen (Thurbo, RBS, zb, TPF, transN, BLT, Brienz Rothorn Bahn),
 * sonst Wikipedia und juergs.ch. Keine amtliche Liste. Ausgemusterte Privatbahn-Fahrzeuge stehen in EHEMALS.
 */
export const FLEET = [
  ["KISS (RABe 511)", 511, [[1, 69], [101, 124]], "SBB"],
  ["KISS IR (RABe 512)", 512, [[1, 60]], "SBB"],
  ["FV-Dosto (RABe 502)", 502, [[1, 23], [201, 230], [401, 409]], "SBB"],
  ["Giruno (RABe 501)", 501, [[1, 41]], "SBB"],
  ["Astoro (RABe 503)", 503, [[1, 7], [11, 22]], "SBB"],
  ["ICN (RABe 500)", 500, [[0, 43]], "SBB"],
  ["DTZ (RABe 514)", 514, [[1, 61]], "SBB"],
  ["FLIRT (RABe 521)", 521, [[1, 30]], "SBB"],
  ["FLIRT (RABe 522)", 522, [[201, 232]], "SBB"],
  ["FLIRT (RABe 523)", 523, [[1, 73], [101, 114], [501, 511]], "SBB"],
  ["FLIRT TILO (RABe 524)", 524, [[1, 19], [101, 117], [201, 204], [301, 301], [303, 314]], "SBB"],
  ["Domino (RBDe 560)", 560, [[201, 212], [214, 234], [248, 268], [270, 273], [275, 275], [277, 293], [295, 303], [384, 385]], "SBB"],
  ["FLIRT Evo (RABe 531)", 531, [[1, 299]], "SBB", "offen"],
  ["FLIRT Evo (RABe 532)", 532, [[1, 299]], "SBB", "offen"],
  ["FLIRT Evo (RABe 533)", 533, [[1, 299]], "SBB", "offen"],
  ["GTW Seetal (RABe 520)", 520, [[1, 15]], "SBB"],
  ["Lok 2000 (Re 460)", 460, [[0, 118]], "SBB"],
  ["S-Bahn Zürich (Re 450)", 450, [[0, 24], [26, 66], [68, 69], [71, 114]], "SBB"],
  ["LION (Re 420)", 420, [[201, 230]], "SBB"],
  ["MIKA (RABe 528)", 528, [[101, 139], [201, 228]], "BLS"],
  ["MUTZ (RABe 515)", 515, [[1, 39]], "BLS"],
  ["NINA (RABe 525)", 525, [[1, 30], [32, 37]], "BLS"],
  ["Lötschberger (RABe 535)", 535, [[101, 125]], "BLS"],
  ["Lok 2000 (Re 465)", 465, [[2, 3], [5, 9], [13, 18]], "BLS"],
  ["GTW (RABe 526)", 526, [[260, 265], [280, 286], [701, 708], [719, 805]], "Thurbo"],
  ["GTW Seetaler (RABe 520)", 520, [[0, 0], [16, 16]], "Thurbo"],
  ["FLIRT Evo (RABe 531)", 531, [[401, 499]], "Thurbo", "offen"],
  ["FLIRT Evo (RABe 533)", 533, [[301, 399], [501, 599]], "Thurbo", "offen"],
  ["FLIRT (RABe 526.0)", 526, [[1, 13], [41, 63]], "SOB"],
  ["Traverso (RABe 526.1)", 526, [[101, 130]], "SOB"],
  ["Be 552 (Uetlibergbahn)", 552, [[511, 516], [571, 575]], "SZU"],
  ["Re 456 (S4)", 456, [[542, 547]], "SZU"],
  ["Luftseilbahn Adliswil–Felsenegg", "Felseneggbahn Kabine", [[1, 2]], "SZU"],
  ["Allegra (ABe 8/12)", "ABe 8/12 Allegra", [[3501, 3515]], "RhB"],
  ["Allegra (ABe 4/16)", "ABe 4/16", [[3101, 3105]], "RhB"],
  ["Capricorn (ABe 4/16)", "ABe 4/16 Capricorn", [[3111, 3172]], "RhB"],
  ["Ge 4/4 II", "Ge 4/4 II", [[611, 612], [614, 615], [617, 618], [620, 627], [629, 633]], "RhB"],
  ["Ge 4/4 III", "Ge 4/4 III", [[641, 653]], "RhB"],
  ["Walzer (ABe 4/12)", "ABe 4/12 Walzer", [[1001, 1005]], "AB"],
  ["Tango (ABe 8/12)", "ABe 8/12 Tango", [[4001, 4011]], "AB"],
  ["Worbla (Be 4/10)", "Be 4/10 Worbla", [[1, 17]], "RBS"],
  ["NExT (RABe 4/12)", "RABe 4/12 NExT", [[21, 31], [33, 34]], "RBS"],
  ["Seconda (Be 4/12)", "Be 4/12 Seconda", [[62, 72]], "RBS"],
  ["Adler (ABeh 150)", 150, [[1, 4]], "zb"],
  ["Fink (ABeh 160)", 160, [[1, 6]], "zb"],
  ["Fink (ABeh 161)", 161, [[11, 15]], "zb"],
  ["Fink (ABeh 162)", 162, [[21, 30]], "zb"],
  ["HGe 4/4 II (HGe 101)", 101, [[961, 968]], "zb"],
  ["Spatz (ABe 130)", 130, [[1, 10]], "zb"],
  ["Meiringen–Innertkirchen (Be 125)", 125, [[13, 13]], "zb"],
  ["FLIRT (RABe 527)", 527, [[191, 198]], "TPF"],
  ["Domino (RBDe 560)", 560, [[235, 247], [269, 269]], "TPF"],
  ["FLIRT Evo (RABe 533)", 533, [[701, 724]], "RegionAlps"],
  ["Domino (RBDe 560)", 560, [[401, 409], [411, 416]], "RegionAlps"],
  ["NINA (RABe 525)", 525, [[38, 41]], "RegionAlps"],
  ["NPZ (RBDe 567)", 567, [[181, 182]], "CJ"],
  ["FLIRT (RABe 527)", 527, [[331, 333]], "transN"],
  ["FLIRT (RABe 523)", 523, [[74, 77]], "transN"],
  ...PRIVAT.map(([bahn, typ, nick, R, pair]) => [nick ? `${nick} (${typ})` : typ, `${bahn} ${typ}`, R, bahn, pair]),
  // Busse ohne Nummernliste: Nummer von Hand, das Modell steht in der Nummer («VZO Citaro G 114»). 5. Feld: Bestand
  ...BUSES.map(([bahn, short, , label, total]) => [label, `${bahn} ${short}`, null, bahn, total]),
];
export const fleetNumbers = ([, s, ranges, , pair]) => !ranges ? [] :
  ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => i).filter((i) => pair !== "paar" || i % 2 === 0).map((i) => typeof s === "number" ? `${s} ${String(a + i).padStart(3, "0")}` : `${s} ${a + i}`));

/** Bahn im Flottenalbum zum Betreiber («SBB», «AB» …), leer = unbekannt. */
export const fleetGroupOf = (op = "") => { const e = evuOf(op); return localOp(op) || (/\bVZO\b|ZÜRICHSEE UND OBERLAND/i.test(op) ? "VZO" : "") || (/^VBZ\b|VERKEHRSBETRIEBE ZÜRICH\b/i.test(op) ? "VBZ" : "") || (/STADTBUS WINTERTHUR/i.test(op) ? "Winterthur" : "") || (/POSTAUTO|CARPOSTAL|AUTOPOSTALE/i.test(op) ? "PostAuto" : "") || (/SCHWEIZERISCHE BUNDESBAHNEN/i.test(op) ? "SBB" : "") || { SBBP: "SBB", BLSP: "BLS", SOB: "SOB", SZU: "SZU", RhB: "RhB", THURBO: "Thurbo", ZB: "zb", TPF: "TPF" }[e] || ""; };

/** EVU-Code des Formationsdienstes aus dem Betreiber (leer = unbekannt). */
export const evuOf = (op = "") => { const o = op.toUpperCase(); return /^SBB/.test(o) ? "SBBP" : /BLS/.test(o) ? "BLSP" : /SOB/.test(o) ? "SOB" : /THURBO|^THU/.test(o) ? "THURBO" : /RHB/.test(o) ? "RhB" : /^ZB|ZENTRAL/.test(o) ? "ZB" : /TPF/.test(o) ? "TPF" : /SZU/.test(o) ? "SZU" : /MBC/.test(o) ? "MBC" : /^TRN|^TR\b/.test(o) ? "TRN" : /ÖBB|OEBB|OBB/.test(o) ? "OeBB" : ""; };
/** Wo nach der Formation fragen, der Reihe nach. Leer: Betreiber ohne Formationsdaten. SOB: einige Züge laufen dort unter der SBB. */
export const evuTry = (op = "") => { const e = evuOf(op); return e === "SOB" ? ["SOB", "SBBP"] : e ? [e] : op && !/^\d+$/.test(op) ? [] : ["SBBP", "BLSP", "SOB", "THURBO"]; };
// Nie die Liniennummer nehmen (IC 1 ≠ Zug 1): ohne Zugnummer nur eine mindestens dreistellige Zahl aus dem Namen
export const realNo = (j) => { const m = String(j.trainNumber || "").match(/\d+/) || String(j.name || "").match(/\d{3,}/); return m ? String(+m[0]) : ""; };

/** Betreiber zur Auswahl (Vorschläge beim Bearbeiten). Freier Text bleibt möglich. */
export const OPERATOR_NAMES = ["SBB", "BLS", "SOB", "Thurbo", "RhB", "zb", "MGB", "MOB", "SZU", "MBC", "TPF", "transN", "TPC", "TMR", "RegionAlps", "AB", "BOB", "RBS", "FART", "ASm", "AVA", "MVR", "LEB", "NStCM", "travys", "CJ", "FB", "WB", "FLP", "WAB", "JB", "BLM", "SPB", "GGB", "Pilatusbahn", "Rigi Bahnen", "Dolderbahn", "VZO", "PostAuto", "VBZ", "Stadtbus Winterthur", "Bernmobil", "tl", "TPG", "VBL", "VBSG", "BVB", "SGV", "ZSG", "ÖBB", "DB", "SNCF", "Trenitalia", "Flixtrain", "Westbahn"];
/** Vorschlagsliste: bekannte Betreiber plus eigene frühere Einträge, ohne Doppel (Gross/klein egal). */
export function operatorChoices(used = []) {
  const seen = new Set(), out = [];
  for (const o of [...OPERATOR_NAMES, ...used]) { const n = String(o || "").replace(/-.*/, "").trim(), k = n.toLowerCase(); if (n && !/^\d+$/.test(n) && !seen.has(k)) { seen.add(k); out.push(n); } }
  return out;
}
