// Einstellungen ohne Oberfläche: Konto löschen, Fahrten exportieren, Quellen und Datenschutz-Texte.
// Gebraucht von js/views/settings.js, js/views/privacy.js und von der nativen App.
import { sb } from "./api.js";
import { S, mine, allTrips, pending, failedCheckins } from "./store.js";
import { tagsOf } from "./lib/tags.js";
import { toCSV } from "./lib/csv.js";
import { hm } from "./lib/format.js";

/** Alle eigenen Fahrten als CSV-Text */
export async function exportCsv() {
  await allTrips();
  return toCSV([["Datum", "Von", "Nach", "Abfahrt", "Ankunft", "Zug", "Typ", "Fahrzeuge", "km", "Verspätung", "Notiz", "Tags", "Ticket kontrolliert"], ...mine().map((t) => [t.traveled_on, t.from_station, t.to_station, t.dep ? hm(t.dep) : "", t.arr ? hm(t.arr) : "", t.train, t.vehicle_type, t.vehicle_numbers.join(" / "), t.km, t.delay_min, t.note, tagsOf(t).join(" "), t.details?.checked ? "ja" : ""])]);
}
export const CSV_NAME = "komposition-fahrten.csv";

export const DELETE_TEXT = ["Alle deine Fahrten, Kommentare, Likes, Abos und dein Profil werden sofort gelöscht. Das lässt sich nicht rückgängig machen.",
  "Willst du deine Fahrten behalten, exportiere sie zuerst (Einstellungen, «Meine Daten»). Was bei Träwelling steht, bleibt dort."];
/** Zur Sicherheit tippt man zum Löschen den eigenen Namen ein. */
export const nameFits = (v) => !!S.name.trim() && String(v).trim().toLowerCase() === S.name.trim().toLowerCase();
/** Zuerst die Bilder, dann alles andere in einem Schritt auf dem Server. Wirft bei einem Fehler. */
export async function deleteMyAccount() {
  for (const b of ["avatars", "fahrzeugfotos"]) {
    const box = sb.storage.from(b), L = await box.list(S.me.id, { limit: 1000 }); if (L.error) throw L.error;
    if (L.data?.length) { const r = await box.remove(L.data.map((x) => `${S.me.id}/${x.name}`)); if (r.error) throw r.error; }
  }
  const { error } = await sb.rpc("delete_my_account"); if (error) throw error;
}
/** Rückfrage vor dem Abmelden, wenn noch Check-ins warten; sonst "" */
export function unsentText() {
  const n = pending().length + failedCheckins().length;
  return n ? `${n === 1 ? "1 Check-in ist" : n + " Check-ins sind"} noch nicht gesendet und ${n === 1 ? "geht" : "gehen"} beim Abmelden verloren.` : "";
}

export const QUICK_TEXT = "Ausstieg antippen, bestätigen, fertig. Wagen und Billett kannst du danach ergänzen.";
export const SHARE_MORE = "Sichtbar für alle Mitglieder, solange die App offen ist. Nur der letzte Standort wird gespeichert, kein Verlauf. Nie bei privaten Fahrten. Nach der Ankunft wird er gelöscht, spätestens 20 Minuten nach dem letzten Punkt.";

/** Seiten unter den Einstellungen (#/einstellungen/<k>): [k, Titel, Text] */
export const TEILE = [
  ["mitteilungen", "Mitteilungen", ""], // Text: an oder aus
  ["konto", "Konto", "Passwort, Datenschutz, Abmelden"],
  ["traewelling", "Träwelling", "Check-ins auch dort zeigen"], // verbunden: mit wem
  ["daten", "Meine Daten", "Fahrten übernehmen und exportieren"],
  ["einladen", "Kollegen einladen", "Mit einem persönlichen Link"],
  ["ueber", "Über Komposition", "Einführung, Kontakt, Lizenz, Quellen"],
];

/** Kontakt, für alle sichtbar */
const CONTACT = ["zug474@gmail.com", "mailto:zug474@gmail.com"];
/** Lizenz und Quellen: Absätze aus Text und Links [Text, Adresse] */
export const ABOUT = [
  ["Komposition ist freie Software unter der Lizenz AGPL-3.0. ", ["Quellcode auf GitHub", "https://github.com/Jao101/komposition"], ". Kontakt: ", CONTACT, "."],
  ["Fahrplan Schweiz: transport.opendata.ch, search.ch, opentransportdata.swiss. Landesgrenze: swisstopo. Fahrplan Ausland: ", ["Transitous", "https://transitous.org"], " (", ["Datenquellen", "https://transitous.org/sources/"], "). Karte und Strecken: © ", ["OpenStreetMap", "https://www.openstreetmap.org/copyright"],
    "-Mitwirkende, BRouter. Zugänge am Perron: Treppen und Lifte aus OpenStreetMap (ODbL), Sektortafeln der SBB (data.sbb.ch). Bahnhöfe und Kürzel: DiDok über data.sbb.ch. Gleise und Verspätungsgründe in Deutschland: Deutsche Bahn (DB API Marketplace). «Schweiz freifahren»: Schienennetz vom Bundesamt für Verkehr BAV, Kantonsgrenzen von swisstopo. Verlauf der Standseilbahnen: Bundesamt für Verkehr BAV."],
];

/** Datenschutz: was gespeichert wird, wer es sieht, wohin die App Anfragen schickt. [Titel, Punkte] */
export const PRIVACY = [
  ["Was gespeichert wird", ["Deine E-Mail, dein Vorname und, wenn du willst, Bild und Text im Profil.", "Deine Fahrten mit Halten, Zeiten, Fahrzeug, Notiz und Billett.", "Likes, Kommentare, wem du folgst, gespeicherte Reisen, Strecken, die du als früher gefahren markierst, Abos und die dazu geholten Billettpreise, und ob du die Einführung gesehen hast.", "Fahrzeugfotos, die du fürs Sammelalbum hochlädst. Ort und Gerät werden vorher aus dem Bild entfernt.", "Für Mitteilungen die Adresse deines Geräts bei Google, Apple oder Mozilla.", "Die Datenbank liegt bei Supabase in Zürich. Ein Teil der Daten liegt zusätzlich auf deinem Gerät, damit die App ohne Netz startet."]],
  ["Wer was sieht", ["Alle Mitglieder sehen deinen Namen, dein Profil und deine Fahrten mit Notiz, Billett, Likes und Kommentaren. Freigegebene Fahrzeugfotos sehen sie mit deinem Namen.", "Private Fahrten, Preise, Abos, gespeicherte Reisen und markierte Strecken siehst in der App nur du. Deine E-Mail sehen andere Mitglieder nicht.", "Dein Standort ist nur sichtbar, wenn du das einschaltest, und nur während einer Fahrt. Gespeichert wird nur der letzte Punkt, kein Verlauf.", "Wer die App betreibt, verwaltet die Datenbank und könnte technisch alles darin sehen."]],
  ["Wohin die App Anfragen schickt", ["Fahrplan: transport.opendata.ch, search.ch, opentransportdata.swiss und Transitous. Für «in der Nähe» geht dein Standort an diese Dienste, ohne deinen Namen. Für die Züge im Ausland auf der Karte geht der gezeigte Ausschnitt an Transitous.", "Karte und Strecken: OpenStreetMap und BRouter.", "App und Zusatzdaten: GitHub.", "Träwelling nur, wenn du dein Konto verbindest oder Fahrten von dort holst. Der Zugang wird in deinem Konto gespeichert, damit er auf allen Geräten gilt. Andere Mitglieder sehen ihn nicht. Wer die Datenbank verwaltet, hat technisch Zugriff. Mit «Trennen» wird er gelöscht.", "Diese Dienste sehen wie jede Website deine IP-Adresse. Werbung und Tracking gibt es nicht, und Daten werden nicht verkauft."]],
  ["Deine Rechte", ["Fahrten exportieren und dein Konto löschen kannst du selbst in den Einstellungen.", "Beim Löschen verschwinden dein Konto und alle deine Daten sofort aus der Datenbank. Was bei Träwelling steht, bleibt dort."]],
];
export const PRIVACY_END = ["Fragen zu deinen Daten? Schreib an ", CONTACT, ". Stand: 2. Januar 2027."];
