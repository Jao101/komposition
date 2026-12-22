// Billettpreise mit Abos. Reine Rechnung, ohne Netz und ohne DOM.
// Die Preise liefert transport.opendata.ch «/fare» (NOVA, opentransportdata.swiss): voller Preis und Halbtax, 1. und 2. Klasse.
// Diese Datei entscheidet, welche Teile einer Verbindung ein Abo schon deckt und was noch bezahlt werden muss.
//   Abos: { kl: "2"|"1", ga, ht, night, routes: [{ from, to, ids: [Haltestellen] }] }
import { ms } from "./plans.js";

export const NO_ABOS = { kl: "2", ga: false, ht: false, night: false, routes: [] };
/** Gespeicherte Abos prüfen (kaputte oder alte Angaben fallen weg). */
export const cleanAbos = (a) => ({ kl: a?.kl === "1" ? "1" : "2", ga: !!a?.ga, ht: !!a?.ht, night: !!a?.night, routes: (Array.isArray(a?.routes) ? a.routes : []).filter((r) => r?.from && r?.to && Array.isArray(r.ids) && r.ids.length > 1) });
export const hasAbo = (a) => a.ga || a.ht || a.night || a.routes.length > 0;
/** «Halbtax, Strecke Rapperswil SG–Zürich HB» */
export const aboText = (a) => [a.ga && "GA", !a.ga && a.ht && "Halbtax", !a.ga && a.night && "GA Night", ...(a.ga ? [] : a.routes.map((r) => `Strecke ${r.from}–${r.to}`))].filter(Boolean).join(", ");

// Zahnrad-, Seil- und Gondelbahnen: Das GA deckt sie nicht immer ganz. Der Preis ist dort eine Obergrenze.
const MOUNTAIN = /^(CC|GB|PB|SL|FUN|ASC)$/;
const id = (p) => String(p?.station?.id || "").replace(/^0+/, "");

// GA Night: 19 bis 5 Uhr, Samstag und Sonntag bis 7 Uhr, nur 2. Klasse; es zählt die Abfahrt laut Fahrplan (Schweizer Zeit)
export function atNight(dep) {
  const t = ms(dep); if (!Number.isFinite(t)) return false;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(t).map((x) => [x.type, x.value]));
  return +p.hour >= 19 || +p.hour < (/Sat|Sun/.test(p.weekday) ? 7 : 5);
}

// Teil einer Zugfahrt: Halte i bis k
const slice = (s, i, k) => { const L = s.journey.passList; return i === 0 && k === L.length - 1 ? s : { ...s, departure: i ? L[i] : s.departure, arrival: k < L.length - 1 ? L[k] : s.arrival, journey: { ...s.journey, passList: L.slice(i, k + 1) } }; };

/** Was vom Strecken-Abo nicht gedeckt ist: gedeckte Halte am Anfang und am Ende des Zuges fallen weg. null: alles gedeckt. */
function restOf(s, sets) {
  const L = s.journey.passList || []; if (L.length < 2) return sets.some((S) => S.has(id(s.departure)) && S.has(id(s.arrival))) ? null : s;
  const on = (i) => sets.some((S) => S.has(id(L[i])) && S.has(id(L[i + 1])));
  let a = 0, b = L.length - 1;
  while (a < b && on(a)) a++;
  while (b > a && on(b - 1)) b--;
  return a === b ? null : slice(s, a, b);
}

/**
 * Welche Teile der Verbindung kosten noch etwas?
 * @returns { groups: [[Abschnitt, …]] zusammenhängende Teile (je ein Billett), all: alles gedeckt, part: teils gedeckt, max: Preis ist eine Obergrenze }
 */
export function toPay(c, abos) {
  const rides = (c?.sections || []).filter((s) => s.journey), sets = abos.routes.map((r) => new Set(r.ids)), groups = [];
  let cur = null, max = false, part = false;
  for (const s of rides) {
    const mount = MOUNTAIN.test(s.journey.category || ""), flat = abos.ga || (abos.night && abos.kl === "2" && atNight(s.departure?.departure));
    let r = s;
    if (flat && !mount) r = null; else if (!abos.ga && sets.length) r = restOf(s, sets);
    if (flat && mount && r) max = true;
    if (r !== s) part = true;
    if (!r) { cur = null; continue; }
    // Beginnt der Rest erst unterwegs, ist es ein neues Billett; hört er unterwegs auf, endet es hier
    if (!cur || id(r.departure) !== id(s.departure)) groups.push(cur = []);
    cur.push(r);
    if (id(r.arrival) !== id(s.arrival)) cur = null;
  }
  return { groups, all: rides.length > 0 && !groups.length, part: part && groups.length > 0, max };
}

/** Schlüssel für den Zwischenspeicher: gleiche Halte, Züge und Bahnen kosten gleich viel, egal zu welcher Zeit. */
export const fareKey = (sections) => sections.map((s) => [id(s.departure), s.journey.category, s.journey.operator, ...(s.journey.passList || []).map(id), id(s.arrival)].join(",")).join("|");

/** Preis aus einer Antwort von «/fare»; null, wenn es für die Klasse keinen Einzelpreis gibt.
 *  Bei Bergbahnen steht für die 1. Klasse oft der Preis einer Tageskarte: Dann gilt die 2. Klasse. */
export function priceOf(f, kl, half) {
  const p = (k) => f?.fares?.[k]?.[half ? "halfFare" : "full"], two = p("2nd"), one = p("1st");
  const x = kl === "1" && one > 0 && !(two > 0 && one > 2.5 * two) ? one : two ?? (kl === "1" ? null : undefined);
  return x > 0 ? x : null;
}

/** Alles zusammen: { chf, part, max, all } oder null. fares: Antworten zu den Gruppen, whole: Antwort zur ganzen Verbindung (falls das ganze Billett billiger ist). */
export function total(pay, fares, abos, whole = null) {
  if (pay.all) return { chf: 0, all: true, part: false, max: false };
  const half = abos.ht || abos.ga, P = fares.map((f) => priceOf(f, abos.kl, half));
  if (!P.length || P.some((x) => x === null)) return null;
  const sum = Math.round(P.reduce((a, b) => a + b, 0) * 100) / 100, w = whole && priceOf(whole, abos.kl, half);
  return w && w < sum ? { chf: w, all: false, part: false, max: pay.max } : { chf: sum, all: false, part: pay.part, max: pay.max };
}
export const chf = (x) => `CHF ${x.toFixed(2)}`;
