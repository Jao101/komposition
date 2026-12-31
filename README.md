# Komposition

Zug-Check-in für Freunde und Kollegen: Check-in ab Abfahrtstafel, automatische Fahrzeugerkennung, Fahrzeugalbum, Feed, Karte, Statistik, Rangliste.

Live: https://jao101.github.io/komposition/ (GitHub Pages, Branch `main`)

## Aufbau

```
index.html          Hülle, lädt js/main.js
css/app.css         Design (hell/dunkel)
js/main.js          Anmeldung, Router (#/...), Tab-Leiste
js/api.js           Supabase, Fahrplan (transport.opendata.ch), Edge Functions
js/store.js         Zustand, Laden, Offline-Cache, Check-in-Warteschlange
js/live.js          Live-Fahrt und Verspätung
js/maps.js          Leaflet-Hilfen, Gleisrouten
js/lib/*            reine Logik ohne DOM (getestet)
js/views/*          Seiten: feed, checkin, trip, vehicles, profile, map, settings
sw.js               Service Worker (App-Hülle offline)
vendor/             supabase-js und Leaflet (siehe vendor/LICENSES.md)
tests/unit          node:test für js/lib
tests/e2e           Playwright mit simulierter Datenbank
docs/PLAN.md        Gap-Analyse und Plan
```

Kein Build-Schritt: Dateien direkt ausliefern.

## Lokal starten und testen

```
python3 -m http.server 8000      # dann http://localhost:8000
npm test                         # Unit-Tests
npm run e2e                      # Browser-Tests (Playwright + Chromium nötig), SHOTS=ordner für Screenshots
```

## Routen

`#/` Feed · `#/checkin` · `#/karte` · `#/fahrzeuge` · `#/fahrzeug/502%20015` · `#/fahrt/ID` · `#/ich` · `#/profil/UID` · `#/einstellungen`

## Backend

Verkehrsmittel: Zug, Tram, Metro (Schiene), Bus (Strasse), Schiff/Fähre (Fährlinien aus OpenStreetMap), Seilbahn (Luftlinie, gestrichelt). Die Art kommt aus der Fahrplan-Kategorie (`js/lib/modes.js`), die Linie und die km berechnet die Edge Function `route` (Quelltext in `supabase/functions/route/`, von Hand einspielen). Kein Flugzeug.

Supabase (Projekt `komposition`). Tabellen `members, trips, trip_prices, likes, comments, events`, RPCs `create_invite`, `redeem_invite`, Edge Functions `formation` und `route`. Das Schema ändert dieses Repo nicht von selbst. Optionale Migrationen (Profilbild/Bio, Folgen): `supabase/migrations/`, von Hand einspielen.

## Lizenz und Datenquellen

Komposition ist freie Software unter der **GNU Affero General Public License v3.0** (siehe `LICENSE`). Wer eine geänderte Version als Webdienst betreibt, muss den Quellcode den Nutzern zugänglich machen.

- Fahrplan Schweiz: transport.opendata.ch, search.ch, opentransportdata.swiss (OJP, Formation)
- Betreiber zu den Nummern im Fahrplan (`supabase/functions/*/betreiber.js`): [Geschäftsorganisationen (DiDok)](https://data.sbb.ch/explore/dataset/geschaeftsorganisation/) auf data.sbb.ch
- Zugänge am Perron: Sektortafeln der SBB ([data.sbb.ch](https://data.sbb.ch/explore/dataset/sektortafel/)); Treppen, Lifte, Rolltreppen, Rampen © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende (ODbL). Wöchentlich erzeugt von `.github/workflows/access.yml`, Ergebnis auf dem Branch `access-data` (ebenfalls ODbL)
- Auslastung: «Occupancy Forecast» von [opentransportdata.swiss](https://data.opentransportdata.swiss/dataset/occupancy-forecast-json-dataset) (SBB, BLS, Thurbo, SOB, zb). Täglich verkleinert von `.github/workflows/occ.yml`, Ergebnis auf dem Branch `occ-data`
- Fahrplan Ausland: [Transitous](https://transitous.org) ([Datenquellen](https://transitous.org/sources/)); Nutzung nur für Open-Source-Projekte ohne kommerziellen Zweck
- «Schweiz freifahren» (`data/netz.json`, gebaut mit `scripts/netz.py`): Schienennetz vom [Bundesamt für Verkehr BAV](https://opendata.swiss/de/dataset/schienennetz), Kantonsgrenzen © swisstopo, Personenverkehr nach GTFS von opentransportdata.swiss
- Verlauf des SBB-Gleises Zizers–Chur (`js/lib/sbblinie.js`): Schienennetz vom [Bundesamt für Verkehr BAV](https://opendata.swiss/de/dataset/schienennetz)
- Verlauf der Standseilbahnen (`js/lib/seildata.js`, gebaut mit `scripts/seilbahn.py`): Seilbahnen mit Bundeskonzession vom [Bundesamt für Verkehr BAV](https://data.geo.admin.ch/browser/index.html#/collections/ch.bav.seilbahnen-bundeskonzession)
- Gleise und Verspätungsgründe in Deutschland: Deutsche Bahn, [DB API Marketplace](https://developers.deutschebahn.com) (Timetables), über die Edge Function `gleise`. Bahnhofsnummern (`data/bahnde.json`, erzeugt mit `scripts/bahnde.mjs`): [Wikidata](https://www.wikidata.org) (CC0)
- Karte und Strecken: © OpenStreetMap-Mitwirkende (ODbL), BRouter
- Fotos im Album (`img/fz/`): [Wikimedia Commons](https://commons.wikimedia.org) und [Flickr](https://www.flickr.com), je Foto eigene freie Lizenz. Fotograf, Lizenz und Original stehen in `js/lib/fotodata.js` und in der App unter dem Foto. Die Fotos sind verkleinert und zugeschnitten und stehen nicht unter der AGPL des Codes.
- Von Mitgliedern hochgeladene Fotos im Album liegen nicht im Repo, sondern privat bei Supabase (Speicher `fahrzeugfotos`). Sichtbar sind sie nach der Prüfung und nur für Mitglieder.
- Fahrzeuge im Album (`js/lib/types.js`): Bahnen und Busbetriebe selbst (z. B. [vzo.ch](https://www.vzo.ch/fahrzeugparkt), [postauto.ch](https://www.postauto.ch)), Wikipedia ([Stadtbus Winterthur](https://de.wikipedia.org/wiki/Stadtbus_Winterthur), [VBZ](https://de.wikipedia.org/wiki/Verkehrsbetriebe_Z%C3%BCrich) u. a.) und juergs.ch; keine amtliche Liste
- Fremdbibliotheken: siehe `vendor/LICENSES.md`
