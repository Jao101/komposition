# Komposition als Android-App (APK)

Eigenes Fenster (WebView) mit https://jao101.github.io/komposition/, dazu die laufende Fahrt als feste Live-Mitteilung.
Seiten und Funktionen kommen von der Web-App. Eine neue APK braucht es nur, wenn sich hier etwas ändert.

- `MainActivity`: Fenster, Links nach aussen, Standort, Dateien, Teilen, Speichern. Nachrichten kommen von `js/native.js`.
- `LiveService`: Mitteilung ab 30 Min. vor der Abfahrt bis 2 Min. nach der Ankunft. Countdown und Balken rechnet das Handy, Verspätung und Gleis kommen jede Minute von der Funktion `live-push` (`?app=`).
- `Ride`: reines Rechnen (Texte, Fortschritt, welche Fahrt dran ist).
- `Updater`: lädt `app/komposition.apk` von GitHub Pages und installiert sie, wenn man in der App auf «Aktualisieren» tippt.
- `WakeReceiver`: Wecker vor der Abfahrt, Neustart, Update.

## Bauen und testen

    export ANDROID_HOME=/pfad/zum/android-sdk   # platforms;android-36, build-tools;35.0.0
    cd android && gradle testDebugUnitTest assembleDebug

Neue Version herausgeben: in `app/build.gradle` versionCode und versionName erhöhen, in `neu.txt` kurz schreiben, was neu ist, dann `./veroeffentlichen.sh`
(schreibt `/app/komposition.apk` und `/app/version.json`) und einchecken. Die App bietet das Update beim nächsten Öffnen an.

Signiert wird mit dem Debug-Schlüssel des Rechners, der baut. Eine APK mit anderem Schlüssel lässt sich nur nach
Deinstallieren der alten installieren. Schlüssel (*.keystore, *.jks) gehören nie ins Repo.
