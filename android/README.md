# Komposition als Android-App (APK)

Eigenes Fenster (WebView) mit https://jao101.github.io/komposition/, dazu die laufende Fahrt als feste Live-Mitteilung.
Seiten und Funktionen kommen von der Web-App. Eine neue APK braucht es nur, wenn sich hier etwas ändert.

- `MainActivity`: Fenster, Links nach aussen, Standort, Dateien, Teilen, Speichern. Nachrichten kommen von `js/native.js`.
- `LiveService`: Mitteilung ab 30 Min. vor der Abfahrt bis 2 Min. nach der Ankunft. Countdown und Balken rechnet das Handy, Verspätung und Gleis kommen jede Minute von der Funktion `live-push` (`?app=`).
- `Ride`: reines Rechnen (Texte, Fortschritt, welche Fahrt dran ist).
- `WakeReceiver`: Wecker vor der Abfahrt, Neustart, Update.

## Bauen und testen

    export ANDROID_HOME=/pfad/zum/android-sdk   # platforms;android-36, build-tools;35.0.0
    cd android && gradle testDebugUnitTest assembleDebug
    # -> app/build/outputs/apk/debug/app-debug.apk

Signiert wird mit dem Debug-Schlüssel des Rechners, der baut. Eine APK mit anderem Schlüssel lässt sich nur nach
Deinstallieren der alten installieren. Schlüssel (*.keystore, *.jks) gehören nie ins Repo.
