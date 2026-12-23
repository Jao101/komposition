// Mit welchem Billett war man unterwegs? Gespeichert als Text in details.ticket (leer: es gelten die Abos unter «Meine Abos»). Reine Rechnung.
/** [gespeicherter Text, Anzeige] */
export const TICKETS = [["", "Wie meine Abos"], ["GA", "GA"], ["GA 1. Klasse", "GA 1. Klasse"], ["Halbtax", "Einzelbillett mit Halbtax"], ["Einzelbillett", "Einzelbillett"], ["GA Night", "GA Night"], ["Strecken-Abo", "Strecken-Abo"], ["Verbund-Abo", "Verbund-Abo (Zonen)"],
  ["Tageskarte", "Tageskarte"], ["Sparbillett", "Sparbillett"], ["Interrail", "Interrail"], ["Gratis", "Gratis oder Dienstfahrt"]];
export const ticketOf = (t) => String(t?.details?.ticket || "").trim();
/** Anzeige. swiss: Fahrt ganz in der Schweiz, nur dort gibt es das Halbtax */
export const ticketName = (s, swiss = false) => (swiss && s === "Einzelbillett" ? "Einzelbillett ohne Halbtax" : TICKETS.find(([k]) => k === s)?.[1] || s);
/** Wie rechnet das Billett? "" Abos aus dem Profil, "ga", "half", "full", "free" (gedeckt), "own" (Preis muss man selbst eintragen). Auch für alte, frei getippte Texte. */
export function ticketKind(s) {
  const x = String(s || "").trim().toLowerCase(); if (!x) return "";
  if (/tageskarte|day ?pass|spar/.test(x)) return "own";
  if (/^ga night|seven ?25|(strecken|verbund|modul)-?abo|gratis|dienstfahrt/.test(x)) return "free";
  if (/^ga\b|generalabo/.test(x)) return "ga";
  if (/^fvp/.test(x)) return "free";
  if (/halbtax/.test(x)) return "half";
  if (/^einzel/.test(x)) return "full";
  return "own";
}
/** Klasse der Fahrt, sonst die aus «Meine Abos» */
export const klOf = (t, abos) => (/^1/.test(t?.details?.class || "") ? "1" : /^2/.test(t?.details?.class || "") ? "2" : abos.kl);
/** Klasse des Abos selbst: steht sie im Billett («GA 1. Klasse»), gilt sie, sonst die aus «Meine Abos» */
export const aboKl = (s, abos) => /\b([12])\.? ?(kl|klasse)/i.exec(s)?.[1] || abos.kl;
export const isGratis = (s) => /gratis|dienstfahrt|^fvp/i.test(s);
/** Fahrten für die Sammel-Auswahl: von/bis (JJJJ-MM-TT, leer = offen), only: nur ohne Billett */
export const pickTrips = (trips, { from = "", to = "", only = true }) => trips.filter((t) => (!from || t.traveled_on >= from) && (!to || t.traveled_on <= to) && (!only || !ticketOf(t)));
