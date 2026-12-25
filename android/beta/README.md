# Komposition 3.0 (nativ)

Komplett native Android-App (Kotlin, Jetpack Compose). Gleiche Kennung und Signatur wie die bisherige App (`../app`, Fenster mit der Website), kommt also als Update. Seit 3.0 die angebotene App; `../veroeffentlichen.sh` baut und stellt neue Versionen bereit.

- `kern/`: Daten, Regeln und Texte kommen aus `js/` der Website. `bauen.mjs` bündelt sie zu `kern.js`, das in QuickJS läuft. `umgebung.js` ersetzt den Browser, `ersatz/` die Dateien, die eine Webseite brauchen.
- `Kern.kt` verbindet beides, die übrigen Dateien zeichnen nur. `Stil.kt` hat die Farben und Masse aus `css/app.css`.
- `Uebernahme.kt` holt beim ersten Start nach dem Update Anmeldung und Vormerkungen aus dem Speicher der bisherigen App. `Neu.kt` fragt nach neueren Versionen, laden und installieren macht `Updater.java` aus `:app`.
- Tests: `gradle :beta:testDebugUnitTest`, mit `-Dbilder=<Ordner>` auch Bilder. `node vergleich.mjs <Ordner>` stellt sie neben die Website.
- Datei: `gradle :beta:assembleRelease`

Etappen: 1 Anmeldung, Menü, Feed, Rangliste (fertig) · 2 Fahrt-Seite mit Karte, Kommentare, Bearbeiten, Billett, Löschen, Teilen (fertig) · 3 Einchecken mit Standort, Wagenreihung, Billett, von Hand und ohne Netz (fertig) · 4 Live-Seite, Anschlüsse, Wagen, Laufruhe und Live-Mitteilung (fertig; der Dienst dazu kommt beim Bauen aus `:app`) · 5 Karte, alle Züge live, «Schweiz freifahren», Störungen (fertig) · 6 Ich und Fahrzeuge: Profil, Statistik, Sammelalbum, Rückblick, Kosten (fertig) · 7 Einstellungen, Träwelling, Umzug, Reisen, Einführung (fertig) · 8 Abschluss: Bewegungen der Website (`Buehne.kt`), schnellerer Start, Schnellzugriffe (fertig)

Fremdes: Onest (SIL Open Font License 1.1), quickjs-kt, OkHttp, AndroidX, UnifiedPush mit Tink (Apache-2.0), QuickJS (MIT).

Mitteilungen von anderen (`kern/mitteilungen.js`, `Push.kt`): Web Push direkt über die Google-Dienste, wie Chrome. Die App steht als Gerät in `push_subscriptions` wie ein Browser, der Server unterscheidet nicht. Kein Firebase-Projekt nötig. Die eigene Fahrt zeigt weiterhin der `LiveService`. Nach einem Absturz fragt die App beim nächsten Start, ob man den Bericht teilen will (`Absturz.kt`); von selbst geht nichts weg.

## Website und App zusammen

Die Website ist die Grundlage. Logik, Daten und Symbole kommen beim Bauen aus `js/` und `data/`, das Aussehen ist hier eigener Code. GitHub baut und testet die App bei jeder Änderung (`ci.yml`, «Android»); `scripts/app-stand.mjs` meldet dort, ob ein App-Update offen ist und ob nur das Aussehen der Website geändert wurde. Veröffentlicht wird von Hand: kleine Änderungen gesammelt, wichtige Korrekturen sofort.

Fragen nach Mitteilungen: Beim Öffnen des Feeds zeigt die App einmal die Frage von Android, nach einem Nein noch einmal ein eigenes Blatt nach dem nächsten Check-in, dann nie mehr. Hat das Konto Mitteilungen schon in Chrome an, bietet sie einmal den Wechsel an. Wann gefragt wird, steht in `kern/mitteilungen.js`, die Android-Seite in `MainActivity.kt`. Auf dem iPhone macht das `js/pushfrage.js`.
