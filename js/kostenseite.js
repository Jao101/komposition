// Seite «Abos und Kosten» ohne Oberfläche: Wert der Fahrten, Billette und Pässe. Gemeinsam für die Website (js/views/costs.js, js/passes.js) und die native App (android/beta/kern/kosten.js).
import { S, mine } from "./store.js";
import { num, dateDe } from "./lib/format.js";
import { myAbos } from "./fares.js";
import { hasAbo } from "./lib/fares.js";
import { worthOf, francs } from "./lib/worth.js";
import { known, quotaSpent } from "./worth.js";
import { ticketOf, ticketName } from "./lib/tickets.js";
import { passStats, passDays, openPass, openFor, money } from "./lib/passes.js";

const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
export const fahrten = (n) => `${n} ${n === 1 ? "Fahrt" : "Fahrten"}`;
const aboName = (a) => (a.ga ? "Dein GA hat" : a.ht && !a.night && !a.routes.length ? "Dein Halbtax hat" : a.night && !a.ht && !a.routes.length ? "Dein GA Night hat" : a.routes.length === 1 && !a.ht && !a.night ? "Dein Strecken-Abo hat" : "Deine Abos haben");
/** Was hätten die Fahrten T ohne Abo gekostet? on: auch ohne Abo rechnen, state: "" | "run" | "err". null: keine Fahrten, { ask }: erst auf Tipp rechnen */
export function worthInfo(T, year, passes, on, state) {
  if (!T.length) return null;
  const a = myAbos(), tick = T.some(ticketOf), abo = hasAbo(a) || tick, w = worthOf(T, a, known, passes), when = year ? ` ${year}` : "";
  if (!abo && !on && !w.trips) return { ask: true, title: "Was hätten deine Fahrten gekostet?", text: "Rechnet den Preis aller deiner Fahrten als Einzelbillette aus." };
  const left = w.todo.length, saved = Math.max(0, w.full - w.pay), spentUp = quotaSpent();
  return {
    ask: false, f: w.total ? (w.trips + w.none) / w.total : 0, of: `${w.trips} von ${w.total}`,
    head: w.trips ? (abo ? `${tick ? "Deine Abos und Billette haben" : aboName(a)} dir${when}${left ? " bisher" : ""} gespart` : `Deine Fahrten${when} als Einzelbillette`) : "", chf: w.trips ? `CHF ${francs(abo ? saved : w.full)}` : "",
    sub: w.trips ? (abo ? `Ohne Abo: CHF ${francs(w.full)}${w.pay ? ` · bezahlt: CHF ${francs(w.pay)}` : ""}` : `Mit Halbtax: CHF ${francs(w.half)}`) : "",
    count: `${w.trips} von ${w.total} Fahrten gerechnet${left ? "" : w.none ? ` · ${w.none} ohne Preis (zum Beispiel Ausland)` : ""}${w.open ? ` · bei ${w.open} fehlt dein bezahlter Preis (Tageskarte, Sparbillett)` : ""}${w.pass ? ` · ${w.pass} mit eigenem Billett oder Pass, siehe unten` : ""}`,
    by: w.by.length > 1 || w.by[0]?.[0] ? w.by.map(([k, n, x]) => ({ k: k ? ticketName(k) : hasAbo(a) ? "Wie meine Abos" : "Ohne Angabe", t: `${plural(n, "Fahrt", "Fahrten")} · CHF ${francs(Math.max(0, x))} gespart` })) : [],
    run: left > 0 && state === "run", left: !left ? "" : state === "run" ? "Wird ausgerechnet. Du kannst die App normal weiter benützen, auf anderen Seiten macht es Pause."
      : `${state === "err" ? "Der Preis-Dienst antwortet gerade nicht. " : ""}${left} ${left === 1 ? "Strecke fehlt" : "Strecken fehlen"} noch.${spentUp ? " Für heute sind genug Preise geholt, morgen geht es weiter." : ""}`, go: left > 0 && state !== "run" && !spentUp,
    info: `Heutige Preise für eine erwachsene Person, ${a.kl}. Klasse. Direkte Umstiege zählen als ein Billett. Häufige Strecken kommen zuerst dran. Ist bei einer Fahrt ein Billett gewählt, gilt dieses, sonst gelten deine Abos. Mit einem Abo der 2. Klasse in der 1. Klasse gefahren: Es zählt der Klassenwechsel, mit GA oder Halbtax zum halben Preis, einzeln pro Strecke gerechnet. Nicht berücksichtigt: Kaufpreis des Abos, Tageskarten und Sparbillette. Quelle: opentransportdata.swiss über transport.opendata.ch.`,
  };
}

const when = (p) => (p.starts_on === p.ends_on ? dateDe(p.starts_on) : `${dateDe(p.starts_on)} bis ${dateDe(p.ends_on)}`);
/** «Meine Billette und Pässe» (all: alle eigenen), null: gibt es auf dem Server nicht */
export function passList(all) {
  if (!S.passesOk) return null;
  const T = mine(), o = openPass(T, all);
  return {
    none: "Billett gekauft, zum Beispiel ein Baden-Württemberg-Ticket, eine Tageskarte oder Interrail? Einmal erfassen, dann schlägt die App es bei deinen Fahrten vor.",
    open: o ? `${fahrten(o.n)} mit ${o.name} ohne Pass. Erfasse den Pass, dann rechnet die App die Kosten pro Tag aus.` : "",
    list: all.filter((p) => p.kind === "pass").reverse().map((p) => { const s = passStats(p, T, all), free = openFor(p, T).length;
      return { id: p.id, name: p.name, when: `${when(p)}${p.class ? ` · ${p.class}` : ""}`, price: p.price != null ? money(p.price, p.currency) : "", f: p.days ? Math.min(1, s.used / p.days) : null, of: `${s.used} von ${p.days} Reisetagen`,
        used: `${p.days ? `${s.used} von ${p.days} Reisetagen gebraucht · ` : s.used > 1 ? `${s.used} Reisetage · ` : ""}${fahrten(s.trips)}`,
        per: s.perTrip != null ? [...(s.used > 1 ? [[money(s.perDay, p.currency), " pro Reisetag"]] : []), [money(s.perTrip, p.currency), " pro Fahrt"]] : [], hint: s.perTrip == null && p.price == null ? "Preis eintragen, dann siehst du die Kosten pro Tag und Fahrt." : "",
        warn: p.days && s.used > p.days ? "Mehr Tage als im Pass. Wähle aus, welche Fahrten zählen." : "", fit: p.days ? (passDays(p, T, all).length ? "Fahrten auswählen" : "") : free ? (free === 1 ? "1 passende Fahrt ohne Billett" : `${free} passende Fahrten ohne Billett`) : "" }; }),
  };
}
