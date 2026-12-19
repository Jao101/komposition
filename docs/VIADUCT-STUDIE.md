# Studie: Wie ein bekanntes Fahrten-Tagebuch aufgebaut ist

Ideenquelle für Komposition, **nichts wird kopiert**. Alles in eigenen Worten, ohne Texte, Bilder, Icons oder Farbcodes der Vorlage und ohne Daten anderer Personen.
Angesehen am 17.12.2026 auf einem Desktop-Browser, nur lesen: nichts erfasst, gespeichert oder geändert.
Screenshots liegen bewusst nicht im Repo (fremdes Design, persönliche Fahrten).

**Nicht geprüft:** die Handy-Ansicht. Die Fenstergrösse liess sich im Browser-Werkzeug nicht ändern, die Seite blieb in Desktop-Breite. Aussagen zum Handy fehlen deshalb.
Nicht angesehen: Jahresrückblick, Suche, Benachrichtigungen, Fahrkarten, Data check, Meilenstein-Seite, Bezahl-Bereich.

## 1. Aufbau und Navigation

Obere Leiste mit: Start (Übersicht), Karte, Reisen, Fahrten, Statistik (Aufklappmenü), Feed, Knopf «Neu» (Aufklappmenü), Suche, Benachrichtigungen, Konto.
- **Neu** bietet drei Wege: Fahrt erfassen, Fahrt aus Bild oder PDF, Reise anlegen.
- **Statistik** ist ein Menü mit zwölf eigenen Seiten: Fahrten, Reisen, Bahnhöfe, Länder, Streckendaten, Streckenabdeckung, Bahnhofsabdeckung, Bahngesellschaften, Tags, Ausgaben, Verspätung, Fahrzeuge.
- Fusszeile mit Hilfe, Ideen/Fehler melden (öffentliche Wunschliste mit Abstimmung und Status), Unterstützung und Shop.
- Oben auf fast jeder Seite: Filter (nach Fahrteigenschaften) und Zeitraum (gesamt, Jahr …).

## 2. Seiten und Bedienung

**Start (Übersicht):** Weltkarte mit Kontinent-Auswahl, besuchte und durchquerte Länder, «Aktuelle Fahrten» (laufend), Kennzahlen (Fahrten, Zeit im Zug, Nächte im Zug, Schienenkilometer, verspätete Fahrten, Reisetage), Länder mit der höchsten Abdeckung als Ringe in Prozent, Fahrtstatus (abgeschlossen/abgesagt), ein Kalender-Raster wie bei Code-Aktivität (umschaltbar: Zeit, Nächte, Kilometer), Meilensteine, letzte Fahrten, Zeitkarten und Ausgaben, Balkendiagramme (Länder, Bahnhöfe, Klassen, Bahngesellschaften). Werbe- und Shop-Kacheln dazwischen.

**Fahrten:** Tabelle mit Route (Zeiten, durchgestrichene Plan-Zeit bei Verspätung), Datum, Dauer, Entfernung, Linie, Bahngesellschaft, Tags, Reise. Spalten wählbar, Mehrfachauswahl, 25/50/100 pro Seite, Sortierung. Ein Klick öffnet ein **Seitenpanel** statt einer neuen Seite.

**Fahrt-Detail (Seitenpanel):** Kopf mit Typ, Datum, Status; Hauptknopf «Bearbeiten», dazu Hinzufügen, Link, Menü. Reiter: Karte, Start, Ziel, Fahrzeuge. Darunter Höhenprofil (Auf-/Abstieg, tiefster/höchster Punkt), Streckendaten (einklappbar), Dauer, Reise, Klasse, Grund, Bahngesellschaft, Fahrzeug, Halteliste. «Vorherige Fahrt» unten zum Blättern.

**Karte:** Auswahl «Ansehen»: Fahrten, Streckenabdeckung, Bahnhofsabdeckung, «Nebel-Karte» (aufgedeckte Gebiete, Spielidee). Filter und Zeitraum, Karte teilen, Vollbild, 2D/3D-Umschalter, Kartenstil, Einstellungen. Gruppen-Blasen mit Anzahl bei vielen Fahrten.

**Reisen:** Tabelle mit Name, Anzahl Fahrten, Dauer, Entfernung, Zeitraum, Länder-Flaggen, Sichtbarkeit (Schloss), Menü. Eine Reise fasst mehrere Fahrten zusammen. Reisen können als Video erzeugt werden (mit Fahrtenlimit, laut Wunschliste ein Thema).

**Feed:** Fahrten gefolgter Personen. Linke Spalte: Feed, Personen finden, Gespeichert, Inspirations-Feed, Einstellungen. Ohne Gefolgte leer mit Aufforderung, Personen zu finden.

**Statistik-Seiten:** Jede hat Kopfbild, Kennzahlen, Diagramme und eine Tabelle.
- *Verspätung:* abweichende, verspätete, verfrühte Fahrten; Verteilung in Zeitstufen; ein **eigener Pünktlichkeits-Wert** (Person wählt ab wie vielen Minuten «verspätet» gilt, Halbkreis-Anzeige); Verspätung im Zeitverlauf; Belastung pro Betreiber; Tabelle pro Länderkombination; optionale Verspätungsgründe.
- *Fahrzeuge:* erfasste Fahrzeugtypen und eigene Fahrzeugnummern getrennt; zuletzt gefahrenes Fahrzeug mit Foto und technischen Daten aus einer offenen Wissensdatenbank; Rangliste der Typen; Tabelle mit Fahrten, Strecke, Dauer, Durchschnittstempo, Reisetagen, Ländern und Bahngesellschaft.
- Weitere: Abdeckung (wie viel des Netzes gefahren, in Prozent pro Land), Ausgaben (inkl. Zeitkarten), Tags.

## 3. Fahrt erfassen, Schritt für Schritt

Eine einzige Seite mit Karte links, Formular rechts. Die Bereiche sind zuerst ausgegraut und werden aktiv, sobald Von und Nach gewählt sind.
1. **Von / Nach:** Suchfeld mit Vorschlägen (Name, Land als Flagge, Region). Tauschen-Knopf. Umschalter für Region und Verkehrsmittel (hier: Bahn). Hinweis: jede Fahrt einzeln erfassen, möglichst Direktverbindungen.
2. **Datum und ungefähre Zeit** sind vorausgefüllt (heute, aktuelle Stunde). Knopf «Verbindungen laden».
3. **Verbindung aus dem Fahrplan:** Liste mit Abfahrt, Ankunft, Dauer, Linie, Zugnummer, Betreiber. Auswahl per Auswahlkreis. Umschalter «nur Regionalverkehr». Die Route erscheint sofort auf der Karte (mit Länge).
4. **Route und Wegpunkte:** Start und Ziel, dazwischen Wegpunkt oder Bahnhof einfügbar, Knopf «Vorschau der Route aktualisieren».
5. **Zeiten:** Modi «Zeiten», «Dauer», «Keine Zeiten». Reiter «Ist-Zeiten» und «Verspätungen». Plan-Zeit und tatsächliche Zeit je für Abfahrt und Ankunft, Knopf «Pünktlich», Löschen, berechnete Reisezeit.
6. **Preis, Zeitkarte, Rabatt:** Zeitkarte wählen, Kosten, Währung.
7. **Fahrtdetails:** Bahngesellschaft, Linie/Zugnummer, Reiseklasse (lange Liste inkl. Schlaf- und Liegewagen), Grund (Freizeit, Beruf, Pendeln, Arbeiten an Bord, andere), Status (abgeschlossen, geplant, gebucht, reserviert, abgesagt, Entwurf), Reise, Tags, weitere Details und Notizen.
8. **Fahrzeuginformationen (Beta):** Fahrzeugtyp und Nummern.
9. Knopf «Neue Fahrt hinzufügen» (nicht gedrückt).

Auffällig: Alles liegt auf einer Seite, die meisten Felder sind optional, der Fahrplan füllt vieles vor.

## 3b. Profil, Freunde, Sichtbarkeit, Import und Export

**Konto-Menü:** Profil, Gespeichert, Freunde, Einstellungen, Meilensteine, Jahresrückblick, Tags, Fahrkarten, Fahrten importieren, Datenprüfung, Bezahl-Angebote, Wunschliste, Änderungsliste, Abmelden.

**Einstellungen (links Unterseiten):** Profil, Präferenzen, Darstellung, Datenschutz, Sprache und Region, Benachrichtigungen; dazu Fahrtvorlagen, eigene Punkte, Abrechnung, Daten exportieren, Konto.
- *Profil:* Bild (jpg/png/webp, bis 5 MB), Nutzername, Webseite, Bio (bis 400 Zeichen).
- *Präferenzen:* Standardwerte für neue Fahrten (Verkehrsmittel, Klasse, Grund, bevorzugte Bahnhöfe) und **schaltbare Zusatzfelder**: Fahrtstatus, Zugname, Wagennummer, Sitzplatz und Sitztyp, Fahrzeuginfos, Verspätungsgrund, WLAN an Bord, «Ticket kontrolliert». So bleibt das Formular schlank, wer mehr will, schaltet es ein. Dazu «intelligente Bahnhofsvorschläge» (letzte Fahrten und beliebte Strecken) und ein gespeicherter Standardfilter.
- *Fahrtvorlagen:* Eine Fahrt als Vorlage speichern (z. B. Arbeitsweg) und später mit einem Tippen hinzufügen.

**Freunde und Sichtbarkeit:**
- Das Profil ist standardmässig **privat**. Drei Stufen: privat, nur Freunde, öffentlich. Gleiches pro Reise (Standard einstellbar). Als «privat» markierte Reisen bleiben auch bei öffentlichem Profil verborgen. Einzelne Reisen lassen sich per Link teilen.
- Freunde statt Folgen: Einladung per E-Mail oder QR-Code. Niemand sonst sieht, wer befreundet ist. Man kann sich zusätzlich in der Personensuche auffindbar machen.

**Import:** Quellen: Ticket oder Buchung (Foto, Screenshot, PDF), CSV, Interrail-Planer, Träwelling, travelynx, Trainlog, RailMiles. Liste bisheriger Importe. Eine Vorschau mit Prüfung vor dem Speichern gehört zum Ablauf (Hinweis in den Einstellungen).

**Export:** CSV einzeln für Fahrten, Reisen, Tags, Fahrzeuge, Reisepässe, Reisefotos, Freunde. Routen als GPX, GeoJSON oder KML sind dort ein Bezahl-Angebot.

## 4. Was fehlt in Komposition (nach Nutzen sortiert)

Komposition hat schon: schnellen Check-in mit Standort, Umsteigen, Offline-Warteschlange, Fahrzeugerkennung, Profil, Folgen, Statistik, Karte, CSV, Dunkelmodus.

1. **Pünktlichkeits-Wert mit eigener Schwelle** (ab wie vielen Minuten gilt «verspätet»). Einfach, nur Auswertung der vorhandenen Verspätungen. Dazu Verspätung im Zeitverlauf und pro Betreiber.
2. **Fahrt nachträglich erfassen mit Fahrplan-Liste** (Datum und Zeit wählen, Verbindungen laden, antippen). Heute ist Check-in auf «jetzt» ausgerichtet. Hilft beim Nachtragen vergessener Fahrten.
3. **Ist-Zeit und Soll-Zeit sichtbar und editierbar** (Plan durchgestrichen, tatsächliche Zeit daneben) in der Fahrtliste und im Detail.
4. **Reisen zusammenfassen** (mehrere Fahrten zu einer Reise, mit Summe von Dauer, km, Ländern). Ersetzt lose Notizen und Events.
5. **Abdeckung in Prozent** (wie viel vom Netz oder von den Bahnhöfen eines Landes gefahren). Motivierend, braucht aber Netzdaten.
6. **Kalender-Raster** («Aktivität pro Tag») auf Profil oder Start. Billig zu bauen.
7. **Fahrt-Detail als Seitenpanel** mit «Vorherige/Nächste Fahrt» statt Seitenwechsel.
8. **Höhenprofil** der Strecke. Nur wenn es kostenlose Höhendaten gibt.
9. **Tabellenansicht** aller Fahrten mit wählbaren Spalten, Sortierung und Mehrfachauswahl (Desktop-Hilfe).
10. **Fahrzeugseite: Foto und technische Daten** aus einer offenen Datenbank, Rangliste der Typen, Durchschnittstempo.
11. **Kennzahl «Nächte im Zug»**, **Reisetage**, **Meilensteine** (Abzeichen gibt es teils schon).
12. **Fahrtstatus** (geplant, gebucht, abgesagt, Entwurf) und **Grund der Fahrt** (Freizeit, Beruf, Pendeln).
13. **Nebel-Karte** (Spielidee: aufgedeckte Gebiete).
14. **Import aus anderen Apps** (z. B. Träwelling-Export). Komposition kann nur CSV. Ein Reader für das JSON anderer Dienste wäre ein klarer Gewinn beim Wechsel.
15. **Zusatzfelder ein- und ausschaltbar** (Sitzplatz, Wagennummer, WLAN, Verspätungsgrund; «Ticket kontrolliert» und Tags gibt es in Komposition schon) statt alles immer anzuzeigen. Passt zum schlanken Check-in.
16. **Fahrtvorlagen** (Arbeitsweg mit einem Tippen).
17. **Sichtbarkeit in drei Stufen** (privat, Freunde, öffentlich) pro Fahrt und als Standard. Komposition hat nur «privat» ja/nein.
18. **Route als GPX/GeoJSON exportieren.**
19. **Fahrt aus Bild oder PDF** (Ticket einlesen). Aufwendig, Datenschutz prüfen.
20. **Öffentliche Wunschliste mit Abstimmung** für Rückmeldungen der Freunde.

**Eher nicht:** Shop, Poster, Unterstützungs-Werbung, Videos, weltweite Kontinent-Auswahl. Passt nicht zu einem privaten Freundeskreis.

## 5. Was Komposition besser macht (nicht ändern)

- Check-in in wenigen Tippen mit Standort und automatischer Fahrzeugerkennung.
- Sehr schlanker Ablauf, kein Formular mit vielen Bereichen.
- Offline-Warteschlange und installierbare App.
- Geschlossener Freundeskreis mit Einladung statt offenem Netzwerk.
