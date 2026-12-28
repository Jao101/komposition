// Jahresrückblick ohne Oberfläche: Texte der Karten und Zeilen des Bildes. Gemeinsam für die Website (js/views/review.js) und die native App (android/app/kern/ich.js).
import { S, visibleTo } from "./store.js";
import { num, dateDe } from "./lib/format.js";
import { yearReview, clock } from "./lib/review.js";

const pl = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
/** Person und Zahlen eines Jahres (r null: keine Fahrten) */
export function reviewData(uid, year) { const isMe = uid === S.me.id, T = visibleTo(uid); return { isMe, who: isMe ? S.name : T[0]?.rider || "Profil", r: yearReview(T, year, { uid, others: S.trips }) }; }

/** Karten: { cls, kicker, rows: [[Art, ...Textstücke]] }. Art: big (grosse Zahl), h (Titel), p, sub. Ein Textstück in [ ] ist fett. */
export function slides(r, who, isMe) {
  const du = isMe ? "Du" : who, dein = isMe ? "Dein" : /[sxzß]$/i.test(who) ? `${who}’` : `${who}s`, out = [];
  const add = (cls, kicker, ...rows) => out.push({ cls, kicker, rows: rows.filter(Boolean) });
  add("a", `${dein} ${r.year}`, ["big", pl(r.n, "Fahrt", "Fahrten")], ["p", `${du} ${isMe ? "warst" : "war"} an ${pl(r.days, "Tag", "Tagen")} unterwegs, total ${num(r.hours, 1)} Stunden.`]);
  add("b", "Kilometer", ["big", `${num(r.km)} km`], ["p", "Das ist ", ...(r.zrhGva >= 1 ? [[`${num(r.zrhGva, 1)}-mal`], " von Zürich nach Genf"] : [`gut ${Math.max(1, Math.round(r.zrhGva * 100))} % der Strecke Zürich–Genf`]), ...(r.earth >= 1 ? [" oder ", [`${num(r.earth, 1)}-mal`], " um die Erde"] : r.earth >= 0.01 ? [" oder ", [`${num(r.earth * 100, 1)} %`], " einmal um die Erde"] : []), "."]);
  if (r.topRoute?.n > 1) add("c", "Lieblingsstrecke", ["h", r.topRoute.name], ["p", pl(r.topRoute.n, "Fahrt", "Fahrten")], r.topPlace && ["sub", "Stammbahnhof: ", [r.topPlace.name], ` (${r.topPlace.n}×)`]);
  else if (r.topPlace?.n > 1) add("c", "Stammbahnhof", ["h", r.topPlace.name], ["p", `${r.topPlace.n}-mal Start oder Ziel`]); // jede Strecke nur einmal gefahren: keine Lieblingsstrecke
  if (r.vehicles || r.topType) add("d", "Fahrzeuge", r.vehicles && ["big", num(r.vehicles)], r.vehicles && ["p", "verschiedene Fahrzeuge"], r.topUnit && r.topUnit.n > 1 && ["sub", "Am häufigsten: ", [r.topUnit.nr], `${r.topUnit.type ? ` (${r.topUnit.type})` : ""}, ${r.topUnit.n}×`], r.topType && ["sub", "Lieblingstyp: ", [r.topType.name]]);
  if (r.longest?.km) add("e", "Längste Fahrt", ["h", `${r.longest.from_station} → ${r.longest.to_station}`], ["p", `${num(r.longest.km)} km am ${dateDe(r.longest.traveled_on)}`]);
  add("f", "Pünktlichkeit", ["big", `${r.punctual} %`], ["p", "der Fahrten mit weniger als 5 Minuten Verspätung"], r.worstDelay && ["sub", "Schlimmste: ", [`+${r.worstDelay.delay_min}'`], ` ${r.worstDelay.from_station} → ${r.worstDelay.to_station}`], r.delay && ["sub", `${num(r.delay)} Minuten Verspätung total`]);
  add("g", "Rhythmus", r.topMonth && ["p", "Stärkster Monat: ", [r.topMonth.name], ` (${num(r.topMonth.value)} km)`], ["p", "Lieblingstag: ", [r.topDay.name]], r.streak > 1 && ["p", "Längste Serie: ", [`${r.streak} Tage`], " in Folge"], r.early && ["p", "Früheste Abfahrt: ", [clock(r.early.m)]], r.late && ["p", "Späteste Abfahrt: ", [clock(r.late.m)]]);
  if (r.places) add("h", "Unterwegs", ["big", num(r.places)], ["p", `Bahnhöfe und Haltestellen als Start oder Ziel${r.operators > 1 ? `, mit ${num(r.operators)} Betreibern` : ""}`], r.newPlaces.length && r.newPlaces.length < r.places && ["sub", [`${r.newPlaces.length} neu`], ` in diesem Jahr: ${r.newPlaces.slice(0, 5).join(", ")}${r.newPlaces.length > 5 ? " …" : ""}`]);
  if (r.rank) add("i", "Im Vergleich", ["big", `Platz ${r.rank.pos}`], ["p", `von ${r.rank.of} Personen in der App, nach Kilometern ${r.year}`]);
  add("z", "Das war " + r.year, ["p", `${pl(r.n, "Fahrt", "Fahrten")} · ${num(r.km)} km${r.points ? ` · ${num(r.points)} Punkte` : ""}`]);
  return out;
}

/** Bild zum Teilen (1080 × 1350): Texte */
export const reviewImage = (r, who) => ({
  name: `komposition-${r.year}.png`, share: `Mein ${r.year} auf Komposition`, head: `${who} · ${r.year}`, km: `${num(r.km)} km`, sum: `${pl(r.n, "Fahrt", "Fahrten")} · ${num(r.hours, 1)} Stunden`,
  rows: [
    r.topRoute?.n > 1 ? ["Lieblingsstrecke", r.topRoute.name] : r.topPlace?.n > 1 && ["Stammbahnhof", r.topPlace.name],
    r.vehicles && ["Fahrzeuge", `${num(r.vehicles)} verschiedene${r.topUnit && r.topUnit.n > 1 ? ` · meist ${r.topUnit.nr}` : ""}`],
    r.longest?.km && [`Längste Fahrt · ${num(r.longest.km)} km`, `${r.longest.from_station} → ${r.longest.to_station}`],
    ["Pünktlich", `${r.punctual} %`],
  ].filter(Boolean),
});
