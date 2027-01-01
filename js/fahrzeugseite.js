// Fahrzeuge, Sammelalbum und Fahrzeug-Seite ohne Oberfläche. Gemeinsam für die Website (js/views/vehicles.js) und die native App (android/app/kern/ich.js).
import { S, mine } from "./store.js";
import { uniq, count } from "./lib/util.js";
import { dateDe, num, zurichDate } from "./lib/format.js";
import { typeOf, typeFor, countryOf } from "./lib/types.js";
import { unitsOf } from "./lib/stats.js";
import { albumOf, nahe, standText, bahnName, cardsOnTrip, cardOfNr, cardOfType, CARDS } from "./lib/album.js";
import { bildOf, mitmachen, offene } from "./fahrzeugfotos.js";
import { lastOf, lastChance } from "./lib/lastcall.js";
import { ruheTyp } from "./laufruhe.js";

const today = () => zurichDate(), abroad = (n) => (countryOf(n) && countryOf(n) !== "Schweiz" ? countryOf(n) : "");
// Ohne bekannte Baureihe wenigstens das Land zeigen (nur Ausland)
const label = (n, op, fallback) => typeOf(n, op) || (abroad(n) ? `Fahrzeug aus ${abroad(n)}` : fallback);
export const trips = (n) => `${num(n)} ${n === 1 ? "Fahrt" : "Fahrten"}`;
export const ALBUM_NOTE = ["Trams, Schiffe und Standseilbahnen fehlen noch. Nur Fahrzeuge, die noch fahren (Stand Dez. 2026). Nummern von den Bahnen selbst, aus Wikipedia und von juergs.ch, keine amtliche Liste: Einzelne Angaben können veraltet sein. Fahrten mit ausgemusterten Zügen bleiben in deiner Liste, zählen hier aber nicht. RBS, AB und die Seilbahn von Hand erfassen (z. B. «Walzer 1003»). VZO-Busse: Modelle und Bestand laut ", "vzo.ch", ", die Wagennummern trägst du selbst ein, ebenso bei PostAuto (häufige Modelle, Bestand nicht bekannt). Stadtbus Winterthur und VBZ: Nummern aus Wikipedia, das Modell kommt aus der Nummer."];

/** «Meine»: gefahrene Fahrzeuge, die häufigsten zuerst; q: Suche */
export function ownFleet(q = "") {
  const m = {};
  mine().forEach((t) => unitsOf(t).forEach((n) => { const x = m[n] || (m[n] = { n: 0, km: 0, last: t.traveled_on, op: t.operator }); x.n++; x.km += t.km; if (t.traveled_on > x.last) x.last = t.traveled_on; }));
  const L = Object.entries(m).filter(([k]) => (k + " " + typeOf(k, m[k].op)).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last));
  return { all: Object.keys(m).length, list: L.map(([k, x]) => ({ nr: k, t: label(k, x.op, "Typ unbekannt"), sub: `zuletzt ${dateDe(x.last)} · ${num(x.km)} km`, n: trips(x.n) })) };
}

const share = (x) => (x.total ? Math.min(1, x.got.size / x.total) : 0);
const soll = (x) => (x.open ? 0 : nahe(x.got.size, x.total));
/** Eine Karte im Album; bar: Balken nur, wenn die Baureihe komplett oder fast komplett ist */
export const cardInfo = (x) => ({ key: x.key, foto: bildOf(x.key), kind: x.kind, op: x.op, name: x.name, sub: x.sub || x.op, on: x.owned, full: x.full, f: share(x), bar: x.full || soll(x) > 0, t: x.got.size ? standText(x.got.size, x.open ? 0 : x.total) : x.owned ? "gefahren, ohne Nummer" : "fehlt noch" });
/** Sammelalbum; show: alle | hab | fehlt | foto (ohne Bild) */
export function albumInfo(show) {
  const A = albumOf(mine()), ohne = A.cards.filter((x) => !bildOf(x.key)), wait = offene(), V = A.cards.filter((x) => show === "alle" || (show === "foto" ? ohne.includes(x) : false) || show !== "foto" && (show === "hab" ? x.owned : !x.owned));
  // Letzte Chance: was bald ersetzt wird, das Dringendste zuerst
  const L = lastChance(A.cards, today()), near = L.filter((x) => x.last.soon), far = L.filter((x) => !x.last.soon);
  const row = ({ card: x, last: l }) => ({ key: x.key, t: x.name.startsWith(x.op) ? x.name : `${x.op} ${x.name}`, when: l.when, where: l.where, on: x.owned });
  return {
    n: A.owned, unit: A.owned === 1 ? "Baureihe gesammelt" : "Baureihen gesammelt", neu: A.cards.filter((x) => x.owned).sort((a, b) => b.first.traveled_on.localeCompare(a.first.traveled_on) || b.first.id - a.first.id).slice(0, 3).map(cardInfo), sum: `${num(A.nrs)} ${A.nrs === 1 ? "Fahrzeug" : "verschiedene Fahrzeuge"}${A.full ? ` · ${A.full} ${A.full === 1 ? "Baureihe" : "Baureihen"} komplett` : ""}`,
    last: L.length ? { top: near.slice(0, 3).map(row), more: near.slice(3).map(row), far: far.map(row), after: `Nach ${new Date().getFullYear() + 4}` } : null,
    tabs: [["alle", "Alle"], ["hab", `Gesammelt (${A.owned})`], ["fehlt", "Fehlt noch"], ...(ohne.length || show === "foto" ? [["foto", `Ohne Foto (${ohne.length})`]] : [])], check: wait.length ? { key: wait[0], t: wait.length === 1 ? "1 Foto wartet auf deine Prüfung" : `${wait.length} Fotos warten auf deine Prüfung` } : null, find: V.length > 12,
    // Gesammeltes zuerst: Bahnen und Karten, sonst Reihenfolge der Liste (grosse Bahnen zuerst)
    ops: uniq(V.map((x) => x.op)).map((op) => { const n = A.cards.filter((x) => x.op === op && x.owned).length; return { op, n, t: bahnName(op) + (n ? ` · ${n} gesammelt` : ""), cards: V.filter((x) => x.op === op).sort((a, b) => b.owned - a.owned).map(cardInfo) }; }).sort((a, b) => !!b.n - !!a.n),
    none: show === "foto" ? "Alle Fahrzeuge haben ein Foto. Danke fürs Mitmachen!" : show === "hab" ? "Noch keine Baureihe gesammelt. Sobald beim Check-in ein Fahrzeug erkannt wird, landet es hier." : "Alle Baureihen gesammelt!",
  };
}
/** Eine Baureihe: alle Nummern, gefahrene markiert. null: gibt es nicht */
export function seriesInfo(key) {
  const x = albumOf(mine()).cards.find((c) => c.key === key); if (!x) return null;
  const bus = x.kind === "bus", list = bus || x.open ? [...x.got].sort((a, b) => a.split(" ").pop() - b.split(" ").pop()) : x.nrs;
  const l = lastOf(x.key, today()), seen = l && S.trips.filter((t) => cardsOnTrip(t).has(CARDS[x.i])).sort((a, b) => b.traveled_on.localeCompare(a.traveled_on))[0];
  return {
    ...cardInfo(x), mit: mitmachen(key), sub: [bahnName(x.op), x.sub].filter(Boolean).join(" · "), have: x.full ? "✓ Komplett gesammelt" : x.owned ? `${x.got.size} gesammelt` : "Fehlt noch", left: x.open || x.full || !x.total ? "" : soll(x) ? `· noch ${soll(x)} bis komplett` : `· es gibt ${x.total}`,
    notes: [x.open && bus && "Wie viele es davon gibt, ist nicht sicher bekannt, darum gibt es keine Gesamtzahl.", x.open && !bus && "Wird noch ausgeliefert, darum gibt es keine Gesamtzahl.", x.owned && !x.got.size && "Du bist schon damit gefahren, aber ohne Fahrzeugnummer. Trage die Nummer bei der Fahrt nach, dann füllt sich die Karte."].filter(Boolean),
    kpis: x.owned ? [[num(x.rides), "", x.rides === 1 ? "Fahrt" : "Fahrten"], [num(x.km), "", "km"], [String(x.got.size), "", "gesammelt"]] : [],
    first: x.owned ? { id: x.first.id, k: `Zum ersten Mal am ${dateDe(x.first.traveled_on)}`, t: `${x.first.from_station} → ${x.first.to_station}` } : null,
    last: l && { h: l.gone ? "Nicht mehr unterwegs" : "Letzte Chance", when: l.when[0].toUpperCase() + l.when.slice(1), rows: [`${l.gone ? "Fuhr" : "Fährt"} hier: ${l.where}`, l.why, ...(seen && !l.gone ? [`In der App zuletzt gesehen: ${seen.from_station} → ${seen.to_station}, ${dateDe(seen.traveled_on)}`] : [])], src: l.src },
    head: bus ? "Gefahrene Busse" : x.open ? "Gefahrene Nummern" : "Alle Nummern", nrs: list.map((n) => ({ n, t: n.split(" ").pop(), on: x.got.has(n) })), none: "Noch keiner. Beim Einchecken unter «Fahrzeug aus Liste wählen» das Modell wählen und die Wagennummer eintippen.",
  };
}
/** Ein Fahrzeug: wer ist wann damit gefahren */
export function vehicleInfo(n) {
  const T = S.trips.filter((t) => (t.vehicle_numbers || []).includes(n)).sort((a, b) => b.traveled_on.localeCompare(a.traveled_on) || b.id - a.id);
  const typ = typeOf(n, T[0]?.operator) || T.find((t) => t.vehicle_type)?.vehicle_type || label(n, "", "");
  const R = count(T.map((t) => t.rider)), first = T[T.length - 1], last = T[0], myN = T.filter((t) => t.user_id === S.me.id).length, max = R[0]?.[1] || 1;
  // Link aufs Profil der Person (eigene Fahrten: «Ich»)
  const who = (name) => { const t = T.find((x) => x.rider === name); return t?.user_id === S.me.id ? "#/ich" : "#/profil/" + t?.user_id; };
  const karte = cardOfNr(n) || cardOfType(typ, T[0]?.operator);
  return {
    foto: karte && bildOf(karte.key), kind: karte?.kind || "unit", op: karte?.op || "", typ: typ || "Fahrzeug", sub: `${abroad(n) ? `${abroad(n)} · ` : ""}${T.length ? (myN ? `Du bist ${myN === 1 ? "einmal" : `${myN}-mal`} mitgefahren` : "Du bist noch nicht mitgefahren") : "Noch niemand ist damit gefahren"}`,
    ruhe: ruheTyp(typ, (t) => typeFor(t.vehicle_numbers || [], t.operator) || t.vehicle_type),
    when: [first && ["Zum ersten Mal", dateDe(first.traveled_on), first.rider], T.length > 1 && ["Zuletzt", dateDe(last.traveled_on), last.rider]].filter(Boolean),
    kpis: [[String(T.length), "", T.length === 1 ? "Fahrt" : "Fahrten"], [num(T.reduce((s, t) => s + t.km, 0)), "", "km"], [String(R.length), "", R.length === 1 ? "Person" : "Personen"]],
    riders: R.map(([k, v]) => ({ name: k, n: trips(v), f: v / max, to: who(k) })), trips: T.slice(0, 30),
  };
}
