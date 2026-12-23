// Datenschutz: was gespeichert wird, wer es sieht, wohin die App Anfragen schickt. Auch ohne Anmeldung lesbar (Startseite).
import { html } from "../lib/util.js";

const PARTS = [
  ["Was gespeichert wird", ["Deine E-Mail, dein Vorname und, wenn du willst, Bild und Text im Profil.", "Deine Fahrten mit Halten, Zeiten, Fahrzeug, Notiz und Billett.", "Likes, Kommentare, wem du folgst, gespeicherte Reisen und Abos, und ob du die Einführung gesehen hast.", "Für Mitteilungen die Adresse deines Geräts bei Google, Apple oder Mozilla.", "Die Datenbank liegt bei Supabase in Zürich. Ein Teil der Daten liegt zusätzlich auf deinem Gerät, damit die App ohne Netz startet."]],
  ["Wer was sieht", ["Alle Mitglieder sehen deinen Namen, dein Profil und deine Fahrten mit Notiz, Billett, Likes und Kommentaren.", "Private Fahrten, Preise, Abos und gespeicherte Reisen siehst in der App nur du. Deine E-Mail sehen andere Mitglieder nicht.", "Dein Standort ist nur sichtbar, wenn du das einschaltest, und nur während einer Fahrt. Gespeichert wird nur der letzte Punkt, kein Verlauf.", "Wer die App betreibt, verwaltet die Datenbank und könnte technisch alles darin sehen."]],
  ["Wohin die App Anfragen schickt", ["Fahrplan: transport.opendata.ch, search.ch, opentransportdata.swiss und Transitous. Für «in der Nähe» geht dein Standort an diese Dienste, ohne deinen Namen.", "Karte und Strecken: OpenStreetMap und BRouter.", "App und Zusatzdaten: GitHub.", "Träwelling nur, wenn du dein Konto verbindest oder Fahrten von dort holst. Der Zugang wird in deinem Konto gespeichert, damit er auf allen Geräten gilt. Andere Mitglieder sehen ihn nicht. Wer die Datenbank verwaltet, hat technisch Zugriff. Mit «Trennen» wird er gelöscht.", "Diese Dienste sehen wie jede Website deine IP-Adresse. Werbung und Tracking gibt es nicht, und Daten werden nicht verkauft."]],
  ["Deine Rechte", ["Fahrten exportieren und dein Konto löschen kannst du selbst in den Einstellungen.", "Beim Löschen verschwinden dein Konto und alle deine Daten sofort aus der Datenbank. Was bei Träwelling steht, bleibt dort."]],
];
export const privacyHtml = () => html`${PARTS.map(([t, L]) => html`<h3>${t}</h3><ul class="pv">${L.map((x) => html`<li>${x}</li>`)}</ul>`)}
  <p class="mu">Fragen? <a href="https://github.com/Jao101/komposition/issues" target="_blank" rel="noopener">Schreib auf GitHub</a>. Dort ist alles öffentlich, bitte keine privaten Angaben. Stand: 23. Dezember 2026.</p>`;

export function privacyView() {
  return { back: "#/einstellungen", title: "Datenschutz", html: () => html`<div class="card pv-card">${privacyHtml()}</div>` };
}
