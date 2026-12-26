// Schalter für Mitteilungen: vier auf der Seite, dahinter die sechs Arten, die der Server kennt (prefs in push_subscriptions).
export const PUSH_GROUPS = [
  ["fahrt", ["live", "ticker"], "Meine Fahrt", "Live mit Countdown, Verspätung, Gleisänderung, Ausfall, gleich da"],
  ["reise", ["plan"], "Gespeicherte Reisen", "Ausfall, Verspätung, neues Gleis, Anschluss und Erinnerung zum Einchecken"],
  ["stoerung", ["sx"], "Störungen", "Auf meiner Fahrt und an meinen Bahnhöfen"],
  ["kollegen", ["checkin", "social"], "Kollegen", "Check-ins von Leuten, denen ich folge, Likes und Kommentare"],
];
/** An, sobald eine Art davon an ist (nicht gesetzt zählt als an). */
export const groupOn = (prefs, id) => PUSH_GROUPS.find((g) => g[0] === id)[1].some((k) => prefs?.[k] !== false);
/** Nur diesen Schalter umlegen; alle anderen Einstellungen bleiben, wie sie waren. */
export const setGroup = (prefs, id, on) => ({ ...prefs, ...Object.fromEntries(PUSH_GROUPS.find((g) => g[0] === id)[1].map((k) => [k, !!on])) });
