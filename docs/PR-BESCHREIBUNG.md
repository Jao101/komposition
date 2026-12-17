## Was ist neu

Die App ist neu aufgebaut. Gleiche Datenbank, gleiche Funktionen, aber richtig fürs Handy, mit mehr Seiten und besser strukturiert. Plan und Gap-Analyse: `docs/PLAN.md`.

- **Struktur:** `index.html` + `css/` + `js/` (ES-Module, kein Build-Schritt, GitHub Pages bleibt gleich). Bibliotheken liegen in `vendor/`.
- **Handy-UI:** Tab-Leiste mit grossem Check-in-Knopf, Karten-Feed, Dunkelmodus, Safe-Areas.
- **Schneller Check-in:** Standort, zuletzt benutzte Bahnhöfe, Umsteigen mit einem Tipp, häufige Ausstiege zuerst, Fahrzeugsuche startet schon bei der Zugwahl, Punktevorschau, Event wird automatisch gesetzt, Details eingeklappt.
- **Neue Seiten:** Fahrt (Karte, Halte, Kommentare, Anschlüsse), Fahrzeug (wer ist damit gefahren), Profil (Statistik, Abzeichen, Rekorde).
- **Karte und Statistik:** Meine/Alle, Jahresfilter, Diagramme pro Monat und Wochentag, Tage am Stück, Top-Listen.
- **Gerade unterwegs:** Freunde mit laufender Fahrt im Feed, Live-Fortschritt der eigenen Fahrt.
- **Offline:** Service Worker, letzter Datenstand lokal, Check-ins ohne Netz werden vorgemerkt und später gesendet.
- **Fahrzeugerkennung:** Wagen (UIC-Typ 5x–7x) werden nicht mehr als Triebzug angezeigt, mehr Baureihen.
- **Tests:** 10 Unit-Tests (`npm test`), 20 Browser-Tests (`npm run e2e`).

## Screenshots (390 px, simulierte Daten)

| Feed | Dunkel | Fahrt |
|---|---|---|
| ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/01-feed.png?raw=true) | ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/02-feed-dark.png?raw=true) | ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/03-trip.png?raw=true) |

| Abfahrten | Bestätigen | Fahrzeug |
|---|---|---|
| ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/05-checkin-board.png?raw=true) | ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/07-checkin-confirm.png?raw=true) | ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/08-vehicle.png?raw=true) |

| Profil | Karte |
|---|---|
| ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/10-profile.png?raw=true) | ![](https://github.com/Jao101/komposition/blob/claude/intelligent-newton-owwc8h/docs/screenshots/11-map.png?raw=true) |

## Testanleitung

1. `npm test` und `npm run e2e` (Chromium nötig).
2. Von Hand: Branch auschecken, `python3 -m http.server 8000`, http://localhost:8000 öffnen, anmelden.
3. Auf dem Handy prüfen: Check-in im echten Zug (Standort, Fahrzeugsuche), Fahrt öffnen, Flugmodus an und einchecken, Homescreen-App neu installieren.

## Ehrlich: was ist getestet, was nicht

**Getestet** (Browser mit simulierter Datenbank und aufgezeichneten echten Fahrplan-Antworten): Feed, Check-in bis Speichern (Suche, Abfahrt, Ausstieg, Fahrzeugwahl, gesendete Daten), Standort-Knopf, Fahrt-/Fahrzeug-/Profilseite, Karte, Rangliste, Events, Likes, Kommentar, Bearbeiten, Löschen, Umsteigen, Preis nur beim Besitzer, Offline-Warteschlange, Login-Seite.

**Nicht getestet gegen die echte Datenbank oder in echt:** Magic-Link/Passwort-Login, Einladung mit zweitem Konto, echter CSV-Import, Gleisrouten (BRouter), Live-Verspätung unterwegs, echte GPS-Position, Service Worker auf dem Handy, die Anzeige auf echten iOS/Android-Geräten. Neu ausserdem: Auslastung in den Abfahrten, Teilen-Knopf. Die Fahrzeugsuche ist nur mit einer nachgebauten Antwort getestet; das echte Format der OTD-Formation kenne ich nur aus dem bestehenden Parsing-Code.

**Bekannte Grenzen:**
- Offline vorgemerkte Check-ins geben nachträglich nur 1 Punkt (der Server rechnet bei Eingang, das soll so bleiben).
- Wagen ohne Triebzugnummer (Lokzüge, IC2000) werden jetzt sauber ausgefiltert, aber nicht als eigene Wagen gesammelt.
- Profile zeigen nur Name und Fahrten (kein Bild, keine Bio, kein Folgen: bräuchte neue Tabellen).
- `km` kommt weiter vom Client.

## Datenbank

**Nichts eingespielt.** Alles läuft mit dem bestehenden Schema.

**Optional: Profilbild und Bio.** Migration liegt als Datei bereit: `supabase/migrations/20261217170000_profiles_avatar_bio.sql` (neue Tabelle `profiles`, privater Bucket `avatars`, nur neue Policies, nichts wird geändert oder gelöscht). Die App funktioniert ohne sie weiter und zeigt dann einfach keine Profilfelder. Einspielen macht der Besitzer selbst (Supabase SQL-Editor oder `supabase db push`); danach erscheint auf «Ich» der Knopf «Profil bearbeiten».
- Alle Mitglieder lesen alle Profile, jede Person schreibt nur ihr eigenes. Bio max. 200 Zeichen. Bild max. 512 kB (jpg/png/webp), im Browser auf 256 px verkleinert (entfernt EXIF/GPS), Bucket privat, Anzeige über signierte Links nur für Mitglieder.
- Getestet auf einem lokalen, wegwerfbaren Postgres 16 mit nachgebauten `auth`/`storage`-Schemas (kein Supabase): eigenes Profil anlegen ok, fremdes anlegen/ändern blockiert, fremder Bildpfad blockiert, Bio über 200 blockiert, Nicht-Mitglied sieht nichts und kann nicht hochladen, Upload nur im eigenen Ordner, zweiter Lauf der Migration ohne Fehler. **Nicht** getestet gegen das echte Supabase (echte Storage-Funktionen, Upload aus der App).

**Optional: Folgen.** Zweite Migration: `supabase/migrations/20261217180000_follows.sql` (neue Tabelle `follows`, nur neue Policies). Auch sie ist nicht eingespielt, die App läuft ohne sie weiter. Folgen ändert **keine Sichtbarkeit**: Fahrten sehen weiter alle Mitglieder (ausser privat). Es gibt nur den Feed-Filter «Folge ich» und den Folgen-Knopf auf Profilen.
- Man sieht nur Beziehungen, an denen man selbst beteiligt ist. Folgen nur im eigenen Namen und nur Mitgliedern (Fremdschlüssel auf `members`), nicht sich selbst, nicht doppelt. Kein UPDATE. Entfolgen nur eigene Einträge.
- Auf dem eigenen Profil stehen Zähler (Follower / folgt), bei anderen nur der Knopf (deren Follower-Zahl bleibt privat).
- Getestet auf lokalem Wegwerf-Postgres 16 mit nachgebauten Schemas: alle obigen Regeln inklusive «fremde Einträge löschen/ändern ergibt 0 Zeilen», zweiter Lauf ohne Fehler. Nicht gegen das echte Supabase.
- Reihenfolge ist egal, beide Migrationen sind unabhängig.

**Gefundener und behobener Fehler:** Nach dem Laden der Daten wurde die Seite neu aufgebaut und löschte dabei Eingetipptes (z. B. im Suchfeld des Check-ins). Jetzt aktualisiert sich nur der Inhalt. Aufgefallen durch einen flackernden Test.

**Zweiter behobener Fehler:** Die Offline-Warteschlange konnte eine vorgemerkte Fahrt doppelt senden (Start und «online»-Ereignis gleichzeitig). Jetzt läuft nur ein Sendevorgang auf einmal, mit Test (schlägt ohne den Fix fehl). Dazu ein Test, dass die Offline-Dateiliste des Service Workers vollständig ist. Beim Lesen aufgefallen (nicht angefasst): `private.invites` hat RLS aus. Das Schema `private` ist nicht über die API freigegeben, trotzdem wäre `ALTER TABLE private.invites ENABLE ROW LEVEL SECURITY;` sauberer. Entscheid beim Besitzer.

## Lizenzen

Kein Code aus Träwelling (AGPL) übernommen, nur Ideen. Viaduct ist nicht Open Source, nur öffentliche Beschreibung. Mitgeliefert: supabase-js (MIT) und Leaflet (BSD-2), siehe `vendor/LICENSES.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01G1VAvkwayCqb2VZwhmquNZ
