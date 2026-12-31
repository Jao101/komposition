#!/bin/sh
# Neue App-Version bauen und bereitstellen: vorher versionCode und versionName in app/build.gradle erhöhen und in neu.txt in einer kurzen Zeile sagen, was neu ist.
# Danach app/ einchecken; sobald es live ist, bietet die App das Update an. Zusätzliche Gradle-Optionen als Argumente.
# Alle Tests laufen auf GitHub (CI) und müssen grün sein, bevor die Version auf main kommt. Hier nur bauen, das spart Minuten. Mit TESTS=1 auch hier testen.
set -e
cd "$(dirname "$0")"
gradle --console=plain "$@" ${TESTS:+:app:testDebugUnitTest} :app:assembleRelease
mkdir -p ../app
cp app/build/outputs/apk/release/app-release.apk ../app/komposition.apk
code=$(sed -n 's/.*versionCode \([0-9]*\).*/\1/p' app/build.gradle); name=$(sed -n 's/.*versionName "\(.*\)".*/\1/p' app/build.gradle)
printf '{ "code": %s, "name": "%s", "size": %s, "news": "%s" }\n' "$code" "$name" "$(wc -c < ../app/komposition.apk | tr -d ' ')" "$(head -1 neu.txt)" > ../app/version.json
cat ../app/version.json
