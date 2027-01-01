// Sammelalbum: jede Baureihe aus FLEET ist eine Karte. Gesammelt ist sie nach der ersten Fahrt,
// auch wenn nur der Typ bekannt ist (ohne Wagennummer). Nummern füllen die Karte. Reine Rechnung, ohne DOM.
import { FLEET, fleetNumbers, fleetGroupOf, busOf } from "./types.js";

const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const plain = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
// Bild der Karte: Doppelstock, Schnellzug, Lok, Bus, Seilbahn, sonst Triebzug
const KIND = { 511: "dosto", 512: "dosto", 502: "dosto", 514: "dosto", 515: "dosto", 501: "fast", 503: "fast", 500: "fast", 460: "loco", 465: "loco", 450: "loco", 456: "loco", 420: "loco", 101: "loco", "Ge 4/4 II": "loco", "Ge 4/4 III": "loco" };
// Andere Schreibweisen, wie sie in Fahrten vorkommen (Fahrzeugtyp ohne Nummer)
const ALIAS = { 502: ["Twindexx", "Bombardier Twindexx Swiss Express", "Dosto"], 503: ["ETR 610"], 512: ["KISS"], 460: ["Re 460"], 465: ["Re 465"], 450: ["Re 450", "DPZ"], 500: ["RABDe 500"] };

/** Alle Karten: { i, key, name, sub, op, kind, series, total, nrs } */
export const CARDS = FLEET.map((f, i) => {
  const [, name, sub = ""] = /^(.*?)(?: \((.*)\))?$/.exec(f[0]), nrs = fleetNumbers(f);
  return { i, key: slug(`${f[3]} ${f[0]}`), name, sub, op: f[3], kind: !f[2] ? "bus" : /seilbahn/i.test(f[0]) ? "cable" : KIND[f[1]] || (/^\S+ (Ge|GDe|HGe|He(\(m\))?|H) \d/.test(f[1]) ? "loco" : "unit"), series: f[1], open: f[4] === "offen" || (!f[2] && !f[4]), total: f[4] === "offen" ? 0 : f[2] ? nrs.length : f[4] || 0, nrs };
});
const OPS = [...new Set(CARDS.map((c) => c.op))].join("|");
const byNr = new Map(CARDS.flatMap((c) => c.nrs.map((n) => [n, c])));
const names = CARDS.map((c) => new Set([c.name, c.sub, `${c.name} ${c.sub}`, ...(ALIAS[c.series] || [])].map(plain).filter((x) => x.length > 2)));

/** Karte zu einer Fahrzeugnummer, sonst null. Nummern ausserhalb der Liste zählen nicht (zum Beispiel ausgemustert). */
export function cardOfNr(n) {
  n = String(n).replace(/^(\d{3})-(\d{3})$/, "$1 $2");
  const b = busOf(n);
  return byNr.get(n) || (b && CARDS.find((c) => c.series === `${b[0]} ${b[1]}`)) || null;
}
/** Karte zu einem Fahrzeugtyp ohne Nummer («SBB RABe 511.1», «Giruno»). Nur wenn genau eine passt, sonst null: nicht raten. */
export function cardOfType(text, op) {
  const k = `${text}|${op || ""}`; let x = known.get(k);
  if (x === undefined) known.set(k, (x = findCard(text, op)));
  return x;
}
const known = new Map(); // bei vielen Fahrten immer wieder die gleichen paar Typen
function findCard(text, op) {
  const g = fleetGroupOf(op), t = String(text || "").trim();
  if (!t || (op && !g)) return null; // fremde Bahn: ein «ETR 500» ist kein ICN
  const p = plain(t.replace(new RegExp(`^(${OPS})\\s+`, "i"), "")), m = /^(?:.*\b(?:RABe|RABDe|RBDe|ABeh|ABe|Re|Be)\s*)?(\d{3})(?:\.(\d))?$/i.exec(t);
  const one = (L) => { const own = g ? L.filter((c) => c.op === g) : L; return own.length === 1 ? own[0] : null; };
  if (m) { const L = CARDS.filter((c) => c.series === +m[1]), s = m[2] !== undefined && L.filter((c) => c.sub.endsWith(`${m[1]}.${m[2]}`)); const hit = one(s && s.length ? s : L); if (hit) return hit; }
  return one(CARDS.filter((c) => names[c.i].has(p)));
}

/** Karten einer Fahrt: Map Karte -> Set der Nummern (leer = nur der Typ ist bekannt). */
export function cardsOnTrip(t) {
  const m = new Map(), nrs = t.vehicle_numbers || [];
  for (const n of nrs) { const c = cardOfNr(n); if (c) (m.get(c) || m.set(c, new Set()).get(c)).add(String(n).replace(/^(\d{3})-(\d{3})$/, "$1 $2")); }
  if (!nrs.length) for (const x of String(t.vehicle_type || "").split(/\s*[+,]\s*/)) { const c = cardOfType(x, t.operator); if (c && !m.has(c)) m.set(c, new Set()); }
  return m;
}

/** Album aus Fahrten (Reihenfolge egal): je Karte Nummern, Fahrten, km, erste Fahrt; dazu die Summen. */
export function albumOf(trips) {
  const cards = CARDS.map((c) => ({ ...c, got: new Set(), rides: 0, km: 0, first: null }));
  for (const t of trips) for (const [c, nrs] of cardsOnTrip(t)) {
    const x = cards[c.i]; nrs.forEach((n) => x.got.add(n)); x.rides++; x.km += +t.km || 0;
    if (!x.first || t.traveled_on < x.first.traveled_on || (t.traveled_on === x.first.traveled_on && t.id < x.first.id)) x.first = t;
  }
  for (const x of cards) { x.owned = x.rides > 0; x.full = !x.open && !!x.nrs.length && x.got.size >= x.total; }
  return { cards, owned: cards.filter((x) => x.owned).length, full: cards.filter((x) => x.full).length, nrs: cards.reduce((n, x) => n + x.got.size, 0) };
}

/** Bald komplett? Zahl der fehlenden Fahrzeuge, wenn das Ziel nahe ist (höchstens 3, bei grossen Baureihen höchstens 10), sonst 0. Weit weg zeigt die App nur, was man hat. */
export const nahe = (have, total) => { const miss = total - have; return have > 0 && miss > 0 && (miss <= 3 || (miss <= 10 && have / total >= 0.8)) ? miss : 0; };
/** «5 gesammelt», nahe am Ziel «Noch 2 bis komplett» */
export const standText = (have, total) => { const n = nahe(have, total); return n ? `Noch ${n} bis komplett` : total && have >= total ? "✓ komplett" : `${have} gesammelt`; };

/** Was kam mit dieser Fahrt neu ins Album? trips: alle eigenen Fahrten, neuste zuerst.
 *  @returns [{ card, isNew: Baureihe zum ersten Mal, nrs: [neue Nummern], have: Nummern danach }] */
export function newInAlbum(trips, id) {
  const i = trips.findIndex((t) => t.id == id); if (i < 0) return [];
  const on = cardsOnTrip(trips[i]); if (!on.size) return [];
  const old = albumOf(trips.slice(i + 1)).cards, out = [];
  for (const [c, nrs] of on) {
    const o = old[c.i], fresh = [...nrs].filter((n) => !o.got.has(n));
    if (!o.owned || fresh.length) out.push({ card: c, isNew: !o.owned, nrs: fresh, have: o.got.size + fresh.length });
  }
  return out;
}

/** Das Gleiche als Zeilen zum Anzeigen: [{ key, t, sub }] */
export const albumNeu = (trips, id) => newInAlbum(trips, id).map((n) => ({ key: n.card.key,
  t: n.isNew ? `Neu im Album: ${n.card.name}` : n.nrs.length === 1 ? `Neues Fahrzeug: ${n.card.name} ${n.nrs[0].split(" ").pop()}` : `${n.nrs.length} neue Fahrzeuge: ${n.card.name}`,
  sub: n.have ? standText(n.have, n.card.open ? 0 : n.card.total) : "" }));

// Eigene, einfache Zeichnungen (kein Nachbau der echten Lackierungen). Farbe je Bahn.
const COLOR = { SBB: "#d9485f", BLS: "#5a9e3d", SOB: "#c98a1b", SZU: "#3f7fc1", RhB: "#b23a48", AB: "#c2563a", RBS: "#d9742b", Thurbo: "#2f9aa8", zb: "#7a5cc0", TPF: "#4a6fb5", VZO: "#3d8f7a", PostAuto: "#c79a12", Winterthur: "#c0455a", VBZ: "#2f6fb0" };
const MORE = ["#b5533c", "#3f7fc1", "#4b8f4e", "#a8792a", "#7a5cc0", "#2f8f9a", "#b04a7a", "#5b6fb8"];
export const colorOf = (op) => COLOR[op] || MORE[[...op].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % MORE.length];
const win = (x, y, n, w = 9, h = 7, gap = 4) => Array.from({ length: n }, (_, k) => `<rect x="${x + k * (w + gap)}" y="${y}" width="${w}" height="${h}" rx="1.5"/>`).join("");
const wheels = (...X) => X.map((x) => `<circle cx="${x}" cy="47" r="3.6"/>`).join("");
export const ART = {
  unit: [`<path d="M4 44V27q1-9 12-9h100v26z"/>`, win(10, 24, 1, 11, 9) + win(32, 24, 6), wheels(18, 28, 92, 102)],
  dosto: [`<path d="M4 44V22q1-13 14-13h98v35z"/>`, win(9, 17, 1, 11, 10) + win(32, 14, 6) + win(32, 30, 6), wheels(18, 28, 92, 102)],
  fast: [`<path d="M2 44q2-9 14-17 10-8 24-8h76v25z"/>`, `<path d="M17 31q8-7 17-7v7z"/>` + win(46, 25, 5), wheels(22, 32, 92, 102)],
  loco: [`<path d="M8 44V25l7-9h90l7 9v19z"/><path d="M42 16l9-9 9 9M72 16l9-9 9 9" fill="none" stroke="currentColor" stroke-width="2"/>`, win(16, 21, 1, 12, 9) + win(92, 21, 1, 12, 9), wheels(26, 38, 82, 94)],
  bus: [`<path d="M8 44V19q0-6 6-6h92q6 0 6 6v25z"/>`, win(13, 19, 6, 13, 11, 3), wheels(28, 90)],
  cable: [`<path d="M0 6L120 2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M60 4v14" stroke="currentColor" stroke-width="3"/><rect x="36" y="17" width="48" height="31" rx="7"/>`, win(41, 23, 3, 10, 11, 4), ""],
};
/** Zeichnung einer Karte als SVG-Text. */
export function artOf(c) {
  const [body, windows, w] = ART[c.kind] || ART.unit;
  return `<svg viewBox="0 0 120 54" aria-hidden="true" style="color:${colorOf(c.op)}"><g fill="currentColor">${body}</g><g fill="#fff" fill-opacity=".85">${windows}</g><g fill="#334155">${w}</g></svg>`;
}

// Ausgeschriebene Namen für die Überschriften der kleineren Bahnen
const LANG = { Winterthur: "Stadtbus", VBZ: "Zürich", zb: "Zentralbahn", AB: "Appenzeller Bahnen", MGB: "Matterhorn Gotthard Bahn", MOB: "Montreux–Oberland Bernois", MVR: "Montreux–Vevey–Riviera", TPC: "Chablais", TPF: "Freiburg", TMR: "Martigny", MBC: "Morges–Bière–Cossonay", NStCM: "Nyon–St-Cergue", LEB: "Lausanne–Echallens–Bercher", travys: "Yverdon–Ste-Croix", transN: "Neuenburg", CJ: "Jurabahnen", ASm: "Aare Seeland mobil", AVA: "Aargau Verkehr", FB: "Forchbahn", WB: "Waldenburgerbahn", FLP: "Lugano–Ponte Tresa", FART: "Centovallibahn", BOB: "Berner Oberland-Bahn", WAB: "Wengernalpbahn", JB: "Jungfraubahn", BLM: "Lauterbrunnen–Mürren", SPB: "Schynige Platte-Bahn", GGB: "Gornergratbahn", PB: "Pilatusbahn", RB: "Rigi Bahnen", MG: "Monte Generoso", BRB: "Brienz Rothorn Bahn" };
export const bahnName = (op) => (LANG[op] ? `${op} (${LANG[op]})` : op);
