// Pässe (Interrail und andere) und Tages-Upgrades in die 1. Klasse. Reine Rechnung.
//   Pass:    { kind: "pass", name, price, class, days, starts_on, ends_on }, gilt für Fahrten mit diesem Billett im Zeitraum
//   Upgrade: { kind: "upgrade", price, starts_on }, gilt für alle Fahrten in der 1. Klasse an diesem Tag
import { ticketOf } from "./tickets.js";
import { localDate } from "./format.js";

const low = (s) => String(s || "").trim().toLowerCase();
export const passOf = (t, passes) => { const x = low(ticketOf(t)); return (x && passes.find((p) => p.kind === "pass" && x.startsWith(low(p.name)) && t.traveled_on >= p.starts_on && t.traveled_on <= p.ends_on)) || null; };
export const upgradeOn = (day, passes) => passes.find((p) => p.kind === "upgrade" && p.starts_on === day) || null;
/** Wie viel wurde der Pass gebraucht? { trips, used: Reisetage, perDay, perTrip (Franken, null ohne Preis) } */
export function passStats(p, trips) {
  const T = trips.filter((t) => passOf(t, [p])), used = new Set(T.map((t) => t.traveled_on)).size, per = (n) => (p.price != null && n ? p.price / n : null);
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
export const spent = (passes, year = "") => passes.filter((p) => !year || p.starts_on.startsWith(year)).reduce((n, p) => n + (+p.price || 0), 0);
export const today = () => localDate(Date.now());
