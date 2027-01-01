// Profil ohne Oberfläche: Zahlen und Texte. Gemeinsam für die Website (js/views/profile.js) und die native App (android/app/kern/ich.js).
import { S } from "./store.js";
import { num, zurichDate, dateDe } from "./lib/format.js";
import { punctuality, calendar, CAL_METRICS } from "./lib/stats.js";
import { profileOf } from "./profiles.js";
import { followerCount, followingCount } from "./follows.js";
import { reviewYear } from "./lib/review.js";
import { pct } from "./lib/netz.js";
import { lastStand } from "./netz.js";
import { myAbos } from "./fares.js";
import { hasAbo, aboText } from "./lib/fares.js";
import { changed, CAL as CALM } from "./konto.js";
import { myPasses } from "./passes.js";
import { spent, money } from "./lib/passes.js";

export const PTABS = [["ueb", "Übersicht"], ["stat", "Statistik"], ["fahrten", "Fahrten"]];
/** Zahl mit richtiger Einzahl/Mehrzahl: «1 Fahrt», «3 Fahrten» */
export const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

export const calMetric = () => { const v = localStorage.getItem(CALM); return CAL_METRICS.some((m) => m[0] === v) ? v : "n"; };
export const setCalMetric = (v) => { localStorage.setItem(CALM, v); changed(); };
export const UNIT = { n: (v) => `${v} Fahrt${v === 1 ? "" : "en"}`, km: (v) => `${v} km`, min: (v) => `${v} Min.` };
/** Kalender «Aktivität»: Raster und Text */
export function calInfo(T, year) { const m = calMetric(), c = calendar(T, { year, metric: m, today: zurichDate() }); return { m, c, title: `Aktivität${year ? " " + year : ""}`, text: `${c.active} aktive Tage · ${UNIT[m](c.total)}` }; }
export function punctInfo(T) { const p = punctuality(T); return { score: p.score, text: `${p.n - p.late} von ${p.n} ${p.n === 1 ? "Fahrt" : "Fahrten"} mit weniger als 5 Min. Verspätung.` }; }

export const nameOf = (uid, isMe, T) => (isMe ? S.name : T[0]?.rider || S.trips.find((t) => t.user_id === uid)?.rider || "Unbekannt");
/** Kopf des Profils */
export const headInfo = (uid, isMe, T, s) => ({
  sub: `${isMe ? "Das bist du" : `${T.length} ${T.length === 1 ? "öffentliche Fahrt" : "öffentliche Fahrten"}`}${S.followsOk && isMe ? ` · ${followerCount()} Follower · folgt ${followingCount()}` : ""}`,
  bio: profileOf(uid)?.bio || "", big: s.n ? [[num(s.km), "km"], [String(s.n), "Fahrten"], [String(s.points), "Punkte"]] : [],
});
export const shareText = (who, st) => `${who}: ${num(st.km)} km in ${st.n} ${st.n === 1 ? "Fahrt" : "Fahrten"}`;

/** Kacheln: [Zahl, Einheit, Beschriftung] */
export const kpis = (s, isMe, year) => [
  [num(s.min / 60, 1), "h", "Unterwegs"], [num(s.vehicles.length), "", s.vehicles.length === 1 ? "Fahrzeug" : "Fahrzeuge"], [num(s.stations.length), "", s.stations.length === 1 ? "Bahnhof" : "Bahnhöfe"],
  [num(s.delay), "Min.", "Verspätung total"], [num(s.streak), s.streak === 1 ? "Tag" : "Tage", "Längste Serie"],
  isMe ? [num(s.price + spent(myPasses(), year)), "CHF", ["Ausgegeben", ...["EUR", "GBP"].map((c) => [spent(myPasses(), year, c), c]).filter(([x]) => x).map(([x, c]) => `+ ${money(x, c)}`)].join(" ")] : [num(s.operators.length), "", "Betreiber"],
];

/** Abzeichen, das man am ehesten als nächstes erreicht (grösster Anteil geschafft). */
export const nextGoal = (b) => b.filter((x) => !x.ok && x.need).sort((p, q) => q.have / q.need - p.have / p.need)[0] || null;

/** Abzeichen kurz: erst was man hat; «alle» zeigt eine Ebene tiefer auch die offenen */
export const badgeInfo = (b) => { const got = b.filter((x) => x.ok); return { title: got.length ? `${got.length} Abzeichen` : "Abzeichen", got, open: b.filter((x) => !x.ok), next: nextGoal(b) }; };

/** Jahresrückblick: gewähltes Jahr, sonst im Dezember/Januar das passende Jahr */
export function reviewInfo(isMe, T, year) { const y = year || reviewYear(); return !y || !T.some((t) => t.traveled_on.startsWith(y)) ? null : { y, t: `${isMe ? "Dein" : "Das"} Jahr ${y}`, sub: "Jahresrückblick ansehen" }; }
/** «Schweiz freifahren» der anderen; die eigene Karte steht bei «Karte» */
export function netzText(uid) { const p = lastStand(uid)?.part; return p != null ? `${pct(p, 1)} vom Bahnnetz gefahren` : "Gefahrene Strecken im Bahnnetz"; }
export function costText() { const a = myAbos(); return hasAbo(a) ? aboText(a) : "Abos, Billette und Preise deiner Fahrten"; }
/** Längste Fahrt und grösste Verspätung */
export function records(s) {
  const L = s.longest, W = s.worstDelay; if (!L) return [];
  return [{ id: L.id, k: "Längste Fahrt", t: `${L.from_station} → ${L.to_station}`, sub: `${num(L.km)} km · ${dateDe(L.traveled_on)}` },
    ...(W?.delay_min ? [{ id: W.id, k: "Grösste Verspätung", t: `+${W.delay_min}'`, sub: `${W.from_station} → ${W.to_station} · ${dateDe(W.traveled_on)}` }] : [])];
}
