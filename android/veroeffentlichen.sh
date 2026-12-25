#!/bin/sh
# Neue App-Version bauen und bereitstellen: vorher versionCode und versionName in beta/build.gradle erhöhen und in neu.txt in einer kurzen Zeile sagen, was neu ist.
# Danach app/ einchecken; sobald es live ist, bietet die App das Update an. Zusätzliche Gradle-Optionen als Argumente.
set -e
cd "$(dirname "$0")"
gradle --console=plain "$@" :app:testReleaseUnitTest :beta:testDebugUnitTest :beta:assembleRelease
mkdir -p ../app
cp beta/build/outputs/apk/release/beta-release.apk ../app/komposition.apk
code=$(sed -n 's/.*versionCode \([0-9]*\).*/\1/p' beta/build.gradle); name=$(sed -n 's/.*versionName "\(.*\)".*/\1/p' beta/build.gradle)
printf '{ "code": %s, "name": "%s", "size": %s, "news": "%s" }\n' "$code" "$name" "$(wc -c < ../app/komposition.apk | tr -d ' ')" "$(head -1 neu.txt)" > ../app/version.json
cat ../app/version.json
