// Störungsseite ohne Oberfläche: Auswahl, Suche und Texte. Gemeinsam für die Website (js/views/sx.js) und die native App (android/app/kern/karte.js).
import { mine } from "./store.js";
import { hm, zurichDate, dateShort } from "./lib/format.js";
import { sxAtStop, frequentStops } from "./lib/sx.js";
import { sxList, sxReady, sxPlanList, sxPlanReady, sxFail } from "./sx.js";

const OPEN = Date.parse("2400-01-01");
const times = (x) => (x.periods?.length ? x.periods : [[x.from, x.to]]);
/** Wann gilt eine (geplante) Störung? «heute 22:30–05:00 · und 2 weitere Male», «bis auf Weiteres». */
export function sxWhen(x, now = Date.now()) {
  const P = times(x).filter(([, e]) => !e || e >= now);
  if (!P.length) return "";
  const day = (d) => (zurichDate(d) === zurichDate(now) ? "heute" : zurichDate(d) === zurichDate(now + 864e5) ? "morgen" : dateShort(new Date(d).toISOString()));
  const [f, e] = P[0], open = !e || e >= OPEN, endDay = (a) => (zurichDate(e) === zurichDate(a) ? "" : day(e) + " ");
  let s = !f || f <= now ? (open ? "bis auf Weiteres" : `bis ${endDay(now)}${hm(e)}`) : `${day(f)} ${hm(f)}–${open ? "offen" : endDay(f) + hm(e)}`;
  if (P.length > 1) s += ` · und ${P.length - 1} weitere ${P.length === 2 ? "Mal" : "Male"}`;
  return s;
}
/** Eine Störung zum Zeichnen */
export function sxInfo(x) {
  const until = x.planned ? sxWhen(x) : x.to ? `bis ${hm(x.to)}` : "", names = x.stops.map((s) => s.n).filter(Boolean);
  return { id: x.id, icon: x.lift ? "lift" : x.resolved ? "check" : x.planned ? "tool" : "warn", done: !!x.resolved, lift: !!x.lift, title: x.title, meta: [x.operator, x.causeText, x.resolved ? "aufgehoben" : until].filter(Boolean).join(" · "),
    lines: x.lines.slice(0, 8).map((l) => `Linie ${l}`), stops: names.slice(0, 6).join(", ") + (names.length > 6 ? ` und ${names.length - 6} weitere` : ""), more: [x.consequence, x.reason, x.advice, x.duration, !x.consequence && x.text].filter(Boolean), link: x.link || "" };
}
const key = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** tab: meine | alle | geplant oder null (je nachdem, ob es eigene Bahnhöfe gibt), q: Suche */
export function sxPage(tab, q) {
  const now = Date.now(), my = frequentStops(mine(), 2).slice(0, 20), hit = new Map(); // Sortieren fragt jede Störung oft: einmal rechnen
  const atMine = (x) => { let v = hit.get(x); if (v === undefined) hit.set(x, v = my.some((n) => sxAtStop([x], { n }, { lift: true }).length)); return v; };
  const L = sxList(), P = sxPlanList().filter((x) => !x.resolved && times(x).some(([, e]) => !e || e >= now))
    .sort((a, b) => (atMine(b) - atMine(a)) || ((a.from || 0) > now) - ((b.from || 0) > now) || (a.from || 0) - (b.from || 0));
  tab ??= my.length ? "meine" : "alle";
  const mineL = [...L.filter(atMine), ...P.filter(atMine)];
  let show = tab === "meine" ? mineL : tab === "geplant" ? P : L;
  if (q) show = show.filter((x) => key([x.title, x.operator, ...x.lines, ...x.stops.map((s) => s.n)].join(" ")).includes(key(q)));
  const lifts = show.filter((x) => x.lift), rest = show.filter((x) => !x.lift), max = q ? 200 : 60;
  const fail = sxFail(tab === "geplant"), n = (ok, k) => (ok ? ` (${k})` : ""); // ohne Daten keine Null: «0 Störungen» wäre falsch
  return { tab, tabs: [["meine", "Meine" + n(sxReady() || sxPlanReady(), mineL.length)], ["alle", "Aktuell" + n(sxReady(), L.length)], ["geplant", "Geplant" + n(sxPlanReady(), P.length)]], ready: fail || (tab === "geplant" ? sxPlanReady() : sxReady()), list: rest.slice(0, max), lifts,
    more: rest.length > max ? `und ${rest.length - max} weitere. Suche nach Bahnhof oder Linie.` : "", none: fail ? "Störungen konnten nicht geladen werden. Die App versucht es weiter." : tab === "meine" && !q ? "Keine Störungen an deinen Bahnhöfen." : "Keine Störungen gefunden.", noneAt: !fail && tab === "meine" && !q ? my.slice(0, 6).join(", ") : "" };
}
export const SX_NOTE = ["«Aktuell»: ungeplante Störungen, jede Minute neu. «Geplant»: Baustellen, Bahnersatz und Fahrplanänderungen der nächsten 3 Tage, stündlich neu. «Meine»: an Bahnhöfen, wo du mindestens zweimal ein- oder ausgestiegen bist. Quelle: ", "opentransportdata.swiss", " (Ereignisdaten öV)."];
