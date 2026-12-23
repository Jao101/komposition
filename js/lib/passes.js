// Gekaufte Billette und Pässe (Baden-Württemberg-Ticket, Tageskarte, Interrail …) und Tages-Upgrades in die 1. Klasse. Reine Rechnung.
//   Billett: { kind: "pass", name, price, currency, class, days, area, starts_on, ends_on }, gilt für Fahrten mit diesem Billett im Zeitraum
//            days: nur bei Pässen mit begrenzten Reisetagen · area: "all" überall, "ch" nur Schweiz, "abroad" nur Ausland
//   Upgrade: { kind: "upgrade", price, starts_on }, gilt für alle Fahrten in der 1. Klasse an diesem Tag
import { ticketOf } from "./tickets.js";
import { localDate } from "./format.js";
import { inCH } from "./chborder.js";

/** Vorlagen für den Namen: [Name, gilt wo, Währung, Dauer: "day" ein Tag, "month" Kalendermonat, "" offen] */
export const PRESETS = [["Baden-Württemberg-Ticket", "abroad", "EUR", "day"], ["Bayern-Ticket", "abroad", "EUR", "day"], ["Quer-durchs-Land-Ticket", "abroad", "EUR", "day"], ["Deutschlandticket", "abroad", "EUR", "month"], ["Interrail", "all", "CHF", ""], ["Tageskarte", "ch", "CHF", "day"], ["Spartageskarte", "ch", "CHF", "day"]];
export const AREAS = [["abroad", "Im Ausland"], ["ch", "In der Schweiz"], ["all", "Überall"]];
const low = (s) => String(s || "").trim().toLowerCase();
export const money = (x, cur) => `${cur || "CHF"} ${(+x || 0).toFixed(2)}`;
export const addDays = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/** Gilt das Billett am Tag der Fahrt? Billette ohne Reisetage gelten auch noch in der Nacht danach (Abfahrt vor 3 Uhr). */
export const validOn = (t, p) => p.kind === "pass" && t.traveled_on >= p.starts_on && (t.traveled_on <= p.ends_on || (!p.days && !!t.dep && t.traveled_on === addDays(p.ends_on, 1) && +new Date(t.dep).toLocaleString("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" }) < 3));
/** Führt die Fahrt durchs Ausland (Start oder Ziel nicht in der Schweiz)? null: unbekannt */
export function abroad(t) { const L = (t.stops || []).filter((s) => s.c), x = [L[0], L.at(-1)].map((s) => inCH(s?.c)); return x.includes(false) ? true : x.includes(null) ? null : false; }
const fits = (t, p) => { const a = p.area || "all", x = abroad(t); return a === "all" || x === null || (a === "abroad") === x; };

/** Zu welchem Billett gehört die Fahrt? Gleicher Name und im Zeitraum; bei mehreren das kürzeste. */
const span = (p) => Date.parse(p.ends_on) - Date.parse(p.starts_on);
export const passOf = (t, passes) => { const x = low(ticketOf(t)); return (x && passes.filter((p) => p.kind === "pass" && x.startsWith(low(p.name)) && validOn(t, p)).sort((a, b) => low(b.name).length - low(a.name).length || span(a) - span(b))[0]) || null; };
export const upgradeOn = (day, passes) => passes.find((p) => p.kind === "upgrade" && p.starts_on === day) || null;
/** Welche Billette passen zur Fahrt? [{ p, auto }], auto: gleich vorauswählen. Pässe mit Reisetagen nur, wenn der Tag schon zählt (sonst wäre ein Tag verbraucht). */
export function suggest(t, passes, trips) {
  return passes.filter((p) => validOn(t, p) && fits(t, p)).map((p) => ({ p, auto: p.days ? trips.some((x) => x.id !== t.id && x.traveled_on === t.traveled_on && passOf(x, [p])) : (p.area || "all") !== "all" || abroad(t) === true }))
    .sort((a, b) => b.auto - a.auto || span(a.p) - span(b.p));
}
/** Eigene Fahrten ohne Billett, die zu diesem Billett passen: [{ t, auto }] */
export const openFor = (p, trips) => trips.filter((t) => !ticketOf(t) && t.price == null).flatMap((t) => suggest(t, [p], trips).map(({ auto }) => ({ t, auto })));

/** Alle Fahrten im Zeitraum eines Passes zum Auswählen, nach Tag: [{ day, trips: [{ t, on }] }], on: zählt schon. Auch Fahrten mit einem anderen Billett. */
export function passDays(p, trips, all = [p]) {
  const M = new Map();
  for (const t of trips) { const on = passOf(t, all) === p; if (on || (validOn(t, p) && fits(t, p))) M.set(t.traveled_on, [...(M.get(t.traveled_on) || []), { t, on }]); }
  return [...M].map(([day, L]) => ({ day, trips: L.sort((a, b) => ((a.t.dep || "") < (b.t.dep || "") ? -1 : 1)) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Wie viel wurde der Pass gebraucht? { trips, used: Reisetage, perDay, perTrip (in der Währung des Billetts, null ohne Preis) } */
export function passStats(p, trips, all = [p]) {
  const T = trips.filter((t) => passOf(t, all) === p), used = new Set(T.map((t) => t.traveled_on)).size, per = (n) => (p.price != null && n ? p.price / n : null);
  return { trips: T.length, used, perDay: per(used), perTrip: per(T.length) };
}
/** Vorschlag für einen neuen Pass: Fahrten mit diesem Billett, die noch zu keinem Pass gehören. null: keine */
export function openPass(trips, passes, name = "Interrail") {
  const D = trips.filter((t) => low(ticketOf(t)).startsWith(low(name)) && !passOf(t, passes)).map((t) => t.traveled_on).sort();
  return D.length ? { name, n: D.length, starts_on: D[0], ends_on: D.at(-1), days: new Set(D).size } : null;
}
/** Ende eines Passes mit n Monaten: gleicher Tag minus einen Tag (26. September + 2 Monate = 25. November) */
export function endAfter(start, months) {
  const [y, m, d] = start.split("-").map(Number), last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const e = new Date(Date.UTC(y, m - 1 + months, Math.min(d, last + 1)) - 864e5); return e.toISOString().slice(0, 10);
}
/** Ganzer Kalendermonat: [erster, letzter Tag] */
export const monthOf = (day) => { const [y, m] = day.split("-").map(Number); return [`${day.slice(0, 7)}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]; };
/** Ausgegeben in einer Währung (ohne Umrechnen) */
export const spent = (passes, year = "", cur = "CHF") => passes.filter((p) => (p.currency || "CHF") === cur && (!year || p.starts_on.startsWith(year))).reduce((n, p) => n + (+p.price || 0), 0);
export const today = () => localDate(Date.now());
