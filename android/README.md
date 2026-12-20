# Komposition als Android-App (APK)

Trusted Web Activity: Die App öffnet https://jao101.github.io/komposition/ in Chrome, ohne Browser-Oberfläche.
Inhalt, Mitteilungen und Updates kommen von der Web-App. Eine neue APK braucht es nur, wenn sich hier etwas ändert.

## Bauen

    export ANDROID_HOME=/pfad/zum/android-sdk   # platforms;android-35, build-tools;35.0.0
    cd android && gradle assembleDebug
    # -> app/build/outputs/apk/debug/app-debug.apk

Signiert wird mit dem Debug-Schlüssel des Rechners, der baut. Eine APK mit anderem Schlüssel lässt sich nur nach
Deinstallieren der alten installieren. Schlüssel (*.keystore, *.jks) gehören nie ins Repo.

## Ohne Adressleiste

Chrome blendet die schmale Adressleiste nur aus, wenn https://jao101.github.io/.well-known/assetlinks.json die App
bestätigt (Paket `io.github.jao101.komposition` und SHA-256 des Signier-Zertifikats). Diese Datei muss im Repo
`Jao101.github.io` liegen, nicht hier.
