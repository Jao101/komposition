# Komposition Beta (nativ)

Komplett native Android-App (Kotlin, Jetpack Compose), eigene Kennung neben der heutigen App. Wird noch niemandem angeboten.

- `kern/`: Daten, Regeln und Texte kommen aus `js/` der Website. `bauen.mjs` bündelt sie zu `kern.js`, das in QuickJS läuft. `umgebung.js` ersetzt den Browser, `ersatz/` die Dateien, die eine Webseite brauchen.
- `Kern.kt` verbindet beides, die übrigen Dateien zeichnen nur. `Stil.kt` hat die Farben und Masse aus `css/app.css`.
- Tests: `gradle :beta:testDebugUnitTest`, mit `-Dbilder=<Ordner>` auch Bilder. `node vergleich.mjs <Ordner>` stellt sie neben die Website.
- Datei: `gradle :beta:assembleRelease`

Etappen: 1 Anmeldung, Menü, Feed, Rangliste (fertig) · 2 Fahrt-Seite mit Karte, Kommentare, Bearbeiten, Billett, Löschen, Teilen (fertig) · 3 Einchecken mit Standort, Wagenreihung, Billett, von Hand und ohne Netz (fertig) · 4 Live-Seite, Anschlüsse, Wagen, Laufruhe und Live-Mitteilung (fertig; der Dienst dazu kommt beim Bauen aus `:app`) · 5 Karte, alle Züge live, «Schweiz freifahren», Störungen (fertig) · 6 Ich und Fahrzeuge: Profil, Statistik, Sammelalbum, Rückblick, Kosten (fertig) · 7 Einstellungen, Träwelling, Umzug, Reisen, Einführung (fertig) · 8 Abschluss: Bewegungen der Website (`Buehne.kt`), schnellerer Start, Schnellzugriffe (fertig)

Fremdes: Onest (SIL Open Font License 1.1), quickjs-kt, OkHttp, AndroidX (Apache-2.0), QuickJS (MIT).
