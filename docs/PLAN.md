# Komposition: Gap-Analyse und Plan

Referenzen: Träwelling (traewelling.de, AGPL-3.0, Code nur als Ideenquelle gelesen, nichts kopiert), Viaduct (viaduct.world, nicht Open Source, nur öffentliche Beschreibung).

## Was die grossen Apps besser machen

| Bereich | Träwelling / Viaduct | Komposition vorher |
|---|---|---|
| Check-in | Standort, Abfahrten, Ziel, fertig. Letzte Orte, Umsteigen mit einem Tipp | Mehrere Formulare in einer Liste, viele Pflichtfelder sichtbar |
| Fahrt-Seite | Eigene Seite pro Fahrt mit Karte, Halten, Kommentaren | Nur Karte im Feed, keine Detailseite |
| Profile | Profilseite mit Statistik und Fahrten | Keine |
| Fahrzeuge | (Viaduct) Fahrzeugseiten, Sammlung | Nur Liste und Flottenalbum |
| Karte | Route der Fahrt, Gesamtkarte | Eine Karte, keine Filter |
| Statistik | Zeitverlauf, Jahre, Verteilungen | Kacheln und Top-5-Listen |
| Unterwegs | «Wer ist gerade unterwegs», Live-Verspätung | Nur eigene Live-Karte |
| Handy | Native Navigation, schnelle Listen, Offline-tolerant | Prototyp-Look, kein Offline |

## Plan (Reihenfolge = Priorität)

1. **Struktur:** index.html + css/ + js/ (ES-Module, kein Build-Schritt, GitHub Pages bleibt unverändert). Reine Logik (Geo, Punkte, Typen, CSV, Statistik) in `js/lib` mit Unit-Tests. Bibliotheken liegen in `vendor/` (kein CDN nötig, Offline möglich).
2. **Handy-UI:** Tab-Leiste mit grossem Check-in-Knopf, Karten-Feed, Bottom-Sheets, Dunkelmodus, Safe-Areas.
3. **Schneller Check-in:** automatische Standortsuche, letzte Bahnhöfe, Umsteigen, häufige Ausstiege zuerst, Fahrzeugsuche startet sofort, Details eingeklappt, Punktevorschau, automatisches Event.
4. **Detailseiten:** Fahrt (`#/fahrt/ID`), Fahrzeug (`#/fahrzeug/502 015`), Profil (`#/profil/UID`).
5. **Karte und Statistik:** Filter (Meine/Alle, Jahr), Monats- und Wochentagsdiagramme, Rekorde.
6. **Offline:** Service Worker für die App-Hülle, letzter Datenstand lokal, Check-ins ohne Netz werden vorgemerkt und später gesendet.
7. **Fahrzeugerkennung:** Wagen (UIC-Typ 5x/6x/7x) werden nicht mehr als Triebzug gezeigt; mehr Baureihen.
8. **Tests:** Unit-Tests (node:test) und Browser-Tests mit simulierter Datenbank (Playwright).

## Bewusst nicht gemacht (braucht Entscheid vom User)

- Push-Nachrichten, Realtime (Datenbank-Einstellung).
- Folgen: Migration liegt in `supabase/migrations/`, ist aber nicht eingespielt.
- Profilbild/Bio: Migration liegt in `supabase/migrations/`, ist aber nicht eingespielt.
- Keine Änderung an der Live-Datenbank in diesem PR: alles läuft mit dem bestehenden Schema.

## Gefunden bei der Durchsicht der DB (nicht angefasst)

- `private.invites` hat RLS aus. Das Schema `private` ist nicht über die API freigegeben, deshalb nicht ausnutzbar, trotzdem lohnt sich `ALTER TABLE private.invites ENABLE ROW LEVEL SECURITY;`. Entscheid beim User.
- Der Trigger `trips_server_fields` rechnet die Distanz für die Punkte, setzt aber `km` nicht. `km` kommt weiter vom Client.
