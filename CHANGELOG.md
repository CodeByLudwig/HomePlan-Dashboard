# Änderungen

## 2.11.7 – 31.12.2026

### Behoben
- Ist das 3D-Haus auf dem Sperrbildschirm an, stehen oben links keine Texte der Astrofotos mehr.

## 2.11.6 – 30.12.2026

### Geändert
- Übersicht auf der Startseite flacher und ruhiger: Farbe gibt es nur noch dort, wo gerade etwas an ist. Räume mit Licht, laufende Musik und der Sauger stehen direkt in den Feldern.
- Musik auf der Startseite als schmale Zeile mit Bild, Suchen, Pause und Weiter. Die großen Kacheln gibt es im Medien-Tab.
- Der Astro-Block lässt sich einklappen.

### Behoben
- Der Musik-Abschnitt lässt sich wieder einklappen, auch während etwas läuft.
- Das Wetter im Kopf wird auf dem Tablet im Querformat nicht mehr abgeschnitten.

## 2.11.5 – 30.12.2026

### Geändert
- Einstellungen und Werkzeuge sitzen jetzt im Kopf. Die Zeile mit dem Namen darüber entfällt, alles rückt nach oben. Die Werkzeuge öffnen sich als Menü mit Beschriftung.
- Die erste Sektion jeder Seite hat keinen doppelten Rahmen mehr.
- Sternansicht auf dem Tablet im Querformat: flaches Fenster unten mit den Knöpfen nebeneinander, mehr Platz für den Himmel.

### Behoben
- Das Fenster der Sternansicht wird bei langen Texten nicht mehr abgeschnitten.
- Gleicher Abstand über und unter dem Hinweis des Tages im Kopf.

## 2.11.4 – 29.12.2026

### Behoben
- „Im Himmel zeigen“ öffnet die Sternansicht auch dann, wenn der Wetterdienst nicht antwortet.
- Wer während des Ladens zurückgeht und ein anderes Ziel wählt, landet jetzt beim zuletzt gewählten.
- Die Sternansicht wartet auf langsamen Tablets länger auf das 3D-Haus und meldet, wenn es nicht geladen werden kann.

## 2.11.3 – 29.12.2026

### Behoben
- Die Musikauswahl öffnet sich immer im sichtbaren Bereich, auch nach dem Scrollen. Am Handy im Querformat ist die Liste wieder gut erreichbar.
- Die Leiste des Assistenten sitzt im Querformat auf dem Tablet genau in der Mitte.

### Geändert
- Schnellerer Start über https: Programmdateien bleiben auf dem Gerät gespeichert, bis es eine neue Fassung gibt.
- Leicht-Modus: weniger Schatten, damit das Scrollen flüssiger läuft.

## 2.11.2 – 29.12.2026

### Neu
- Leicht-Modus für ältere Tablets wie das iPad 7: keine Dauerbewegung und kein Weichzeichner im Hintergrund, einfacheres 3D-Haus. Er schaltet sich auf kleinen iPads selbst ein, umstellen unter Einstellungen → Allgemein → Leistung.

## 2.11.1 – 29.12.2026

### Geändert
- Der Kopf ist auf allen Seiten gleich hoch. Er zeigt Titel, Suche, Wetter und „Check / Nacht“, darunter mittig den Homey-Status und den Hinweis des Tages.
- Startseite: „Zuhause im Blick“ und die Schnellaktionen sind eine gemeinsame Karte, Strom und Rollläden stehen mit in der Leiste.
- Die Schnellinfos im Kopf der einzelnen Seiten entfallen.

## 2.11.0 – 29.12.2026

### Neu
- Sicherheit, Räume, Energie & Charts und Medien & System zeigen oben das Haus als Grafik: Bewegung, Licht in der echten Lampenfarbe, Verbrauch oder Musik je Raum.
- Räume: Ein Tipp auf einen Raum im Haus schaltet dessen Licht, dazu gibt es „Alle Lichter aus“.
- Schutz an und aus per Schieber mit Schild, auf der Sicherheitsseite und der Startseite.
- Sicherheit: Tagesverlauf und Batterie je Melder, Rollläden als Fenster, Daheim, Unterwegs und Schlafen zeigen den aktiven Zustand.
- Saugroboter: Raum im Grundriss auswählen.
- Gute-Nacht-Welle: Rollläden und Licht gehen Raum für Raum aus.
- Teleskop-Wächter, Hitzeschutz und Wochenrückblick. Sie brauchen den neuen Astro-Sammler und das Skript `homey/waechter.js` im Homey.

### Geändert
- Homey-System als zwei Tachos mit Speicher und Laufzeit darunter.
- Überschriften und Legenden der Diagramme sind ruhiger.
- Die Karte „Letzte Ereignisse“ auf der Seite Medien & System entfällt.

## 2.10.1 – 29.12.2026

### Geändert
- Astro-Block der Startseite: Vorhersage und Aussage stehen in einer Leiste, die Nacht mit der besten Aussicht ist breiter und trägt den Text. Der Block ist dadurch flacher.
- Am Handy lassen sich die Ziele zur Seite schieben.

## 2.10.0 – 29.12.2026

### Neu
- Zielplaner: Jedes Ziel der Liste lässt sich in der Grafik mit Mond und Wolken anzeigen, die gewählte Uhrzeit bleibt beim Wechsel stehen. Dazu steht der Abstand zwischen Ziel und Mond.
- Die acht Nächte und die Ziele auf der Startseite öffnen den Planer direkt an der passenden Stelle.
- Das Fenster der Sternansicht lässt sich einklappen, per Pfeil, Tippen oder Wischen. Am Handy startet es klein.

### Geändert
- Der Astro-Block der Startseite ist neu gestaltet und am Handy deutlich kompakter.
- Die Zielkarten einer Reihe sind gleich hoch, ihre Knöpfe stehen nebeneinander.

### Behoben
- Ziehen in der Grafik des Zielplaners hat unbemerkt „Freie Sicht ab“ verstellt.

## 2.9.3 – 29.12.2026

### Geändert
- Das 3D-Haus pausiert, sobald eine andere Ansicht offen ist, und schläft im Leerlauf bis zur nächsten Berührung oder Änderung.
- Regen und Schnee fallen im 3D-Haus auf einer eigenen Ebene, dafür wird nicht mehr ständig das ganze Haus neu gezeichnet.
- Die Startseite braucht im Leerlauf weniger Leistung: Unsichtbare Hilfsrahmen verschwinden nach Gebrauch.

## 2.9.2 – 29.12.2026

### Behoben
- Lampen leuchten im 3D-Haus sofort auf. Vorher fror das Bild beim Einschalten bis zu mehrere Sekunden ein, weil die Grafikkarte alle Materialien neu übersetzen musste.
- Lampen, die ausgeschaltet Helligkeit 0 melden, gehen mit ihrer letzten Helligkeit an statt dunkel zu bleiben.
- Schaltet jemand per Wandschalter, App oder Kachel, zieht das 3D-Haus sofort nach statt erst nach bis zu einer Sekunde.

## 2.9.1 – 29.12.2026

### Geändert
- Das 3D-Haus öffnet beim ersten Mal deutlich schneller: Die Grafikkarte bereitet Materialien und Licht im Hintergrund vor.

### Behoben
- Das kleine Haus beim Laden zeichnet sich von Anfang an flüssig, statt erst zu hängen. In schmalen Fenstern liegt die Info-Leiste nicht mehr darüber.

## 2.9.0 – 29.12.2026

### Neu
- Beim Laden steht alles schon an seinem Platz: Himmel, Zielplaner, Astro-Zentrale und Fotos zeigen schimmernde Platzhalter in der Form dessen, was gleich kommt.
- Auch Raumwerte, Wettervorhersage, Verlaufskurven und Playlists schimmern, bis die Daten da sind. Beim 3D-Haus zeichnet sich ein kleines Haus, dann geht das Licht an.
- `replacedDevices` in `config.json`: Wird ein Gerät ausgetauscht, übernehmen auch Browser mit gespeicherter Zuordnung das neue.

### Geändert
- Die Himmel-Kachel und die Vorhersage erscheinen früher.
- Die Astro-Zentrale unterscheidet „nicht erreichbar“ von „noch keine Aufnahmen“, und die Wettervorhersage sagt es, wenn der Wetterdienst nicht antwortet.

### Behoben
- Das Wandlicht im 3D-Haus wird als reine Weißlampe behandelt und bekommt keine Farbe mehr geschickt.

## 2.8.1 – 29.12.2026

### Geändert
- Neues App-Icon im Stil des Dashboards: Haus unter dem Nachthimmel mit warmem Fenster und Mond. Browser, iPhone und Android zeigen jetzt alle dasselbe, ohne schwarze Ecken.

## 2.8.0 – 29.12.2026

### Neu
- Die ganze Nacht in einem Bild: Dämmerung, Wolken, Mond und das beste Ziel auf ihrer echten Bahn. Mit dem Finger oder der Maus über das Bild fahren zeigt Wolken, Höhe und Mond zu jeder Uhrzeit.
- Countdown an guten Tagen: Die Himmel-Kachel zeigt, wann es ans Aufbauen geht und wie lange es noch klar bleibt.
- Nachricht aufs Handy, wenn sich die Nacht lohnt: `homey/astro-nachricht.js` für HomeyScript.
- Die nächsten acht Nächte als kleine Himmel mit echter Mondphase und Wolken.

### Geändert
- In der Himmel-Kachel ziehen Wolken statt Balken. Sie und die Vorhersage nutzen jetzt dieselbe Grenze für „klar“.

## 2.7.0 – 29.12.2026

### Neu
- Vorhersage zum Aufbauen: zeigt für die nächsten acht Nächte, wann es lange genug klar ist, ab wann sich das Aufbauen lohnt und ob sich drei Wettermodelle einig sind.
- Zielplaner: Rangliste der besten Ziele für jede dieser Nächte, passend zu Standort, Wolken, Mond, freier Sicht, Teleskop, Kamera und Filtern. Mit Vorschaubild im eigenen Bildfeld, Uhrzeit, Höhe und Grund.
- Eigene fertige Astrofotos: Sie hängen am echten Platz im Sternenhimmel und laufen als Galerie im Sperrbildschirm. `umbrel/astro/foto.py` lädt sie hoch und misst den Platz.
- Film der Nacht: zeigt, wie das Bild mit jeder Aufnahme besser wird, zum Speichern als Video.
- Livestack-Bilder je Ziel und Filter in der Astro-Zentrale.
- Der Assistent kennt die Vorhersage und die besten Ziele.
- 42 weitere Ziele im Sternenhimmel.

### Geändert
- Aufgeräumte Startseite mit einklappbaren Bereichen. „Gerade aktiv“ steckt jetzt in „Zuhause im Blick“.

### Behoben
- Der Sternenhimmel bleibt beim Umsehen nicht mehr an der Maus hängen.
- Fenster der Astro-Zentrale rutschen beim Scrollen nicht mehr weg.

## 2.6.0 – 29.12.2026

### Neu
- Sternenhimmel im 3D-Haus: echte Sterne, Planeten und Mond stehen so hinter dem Haus wie draußen. Mit Sternbildern, lohnenden Zielen und einer Zeitleiste der Nacht.
- Astro-Ampel: zeigt auf der Übersicht, ob die Nacht klar wird und was gut steht.
- Teleskop über N.I.N.A. (Plugin „Advanced API“): Blickrichtung im Sternenhimmel, laufende Sequenz, Ziele an den Bildplaner, die Sequenz oder nach Bestätigung ans Teleskop senden.
- Astro-Zentrale: alle Aufnahmen und Messwerte jeder Nacht mit Galerie, Diagrammen, Tabellen und Live-Kurve der Nachführung.
- Astro-Sammler (`umbrel/astro`): kleiner Dienst für ein Gerät, das immer an ist. Er holt Bilder und Werte direkt aus N.I.N.A. und hebt sie auf.
- Stimmungen anprobieren: Das 3D-Haus zeigt eine Lichtstimmung, bevor wirklich etwas geschaltet wird.

### Geändert
- Kürzere Leiste im 3D-Haus, seltene Knöpfe stecken unter „Mehr“.

## 2.5.0 – 28.12.2026

### Neu
- Eigene Lampenformen im 3D-Haus: Über `window.HOMEPLAN_SHAPES` in `local/custom.js` bekommt jedes Gerät auf Wunsch sein eigenes Modell statt der Standardform.

### Schneller
- Die Zeitreise läuft ohne Hänger. Die Grafikkarte wird einmal beim Start vorbereitet (mit Fortschritt in Prozent), Schatten und Himmel werden beim Abspielen seltener neu berechnet.
- Lange Verläufe werden schneller durchsucht.

### Behoben
- Die Zeitreise lief nicht los, wenn man den Zeitraum schon während des Ladens gewechselt hat.
- Runde Formen und Blätter haben im 3D-Haus keine Schattenstreifen mehr.

## 2.4.2 – 28.12.2026

### Behoben
- Die Fußzeile zeigt jetzt immer die aktuelle Version.
- Der Umbrel-Dienst prüft Unterschriften auch im Container richtig.

## 2.4.1 – 28.12.2026

### Geändert
- Veröffentlicht wird jetzt über GitHub: Jede Version wird dort geprüft, und ein kleiner Dienst auf dem Umbrel lädt sie auf den Homey. Er nimmt nur unterschriebene Versionen.
- Neu für die Entwicklung: `preview.py` lädt den Arbeitsstand in den Testordner und zeigt den Testlink.

## 2.4.0 – 28.12.2026

### Neu
- Modellhaus auf dem Sperrbildschirm: das 3D-Haus als Miniatur mit echtem Himmel, Wetter und echten Lichtern. Ziehen dreht es, Antippen fliegt hinein. Im Wandtablet-Modus an, sonst unter Einstellungen → Allgemein einschaltbar. Die Qualität passt sich dem Gerät an.
- Licht malen im 3D-Haus: mit dem Finger durch die Zimmer wischen schaltet oder färbt das Licht, halten und hochziehen dimmt, „Rückgängig“ nimmt den letzten Wisch zurück.
- Handzeichen: „Ausprobieren“ zeigt das Kamerabild und das erkannte Zeichen, ohne die Musik zu steuern.
- Wo Musik läuft, liegt im 3D-Haus ein leises Licht in den Farben des Covers (abschaltbar).

### Schneller
- Das 3D-Haus zeichnet nur, wenn sich etwas ändert, und fasst unbewegte Teile zusammen. Schatten werden nur bei Bedarf neu berechnet.
- Das 3D-Haus nutzt die Live-Daten des Dashboards, statt den Homey alle drei Sekunden abzufragen.
- Startseite und Sperrbildschirm rechnen deutlich weniger im Hintergrund.

### Behoben
- Das Modellhaus blieb fast stehen, wenn das Fenster nicht aktiv war.

## 2.3.0 – 28.12.2026

### Neu
- Zeitreise im 3D-Haus: Lichter, Rollläden, Bewegung, Temperatur, Sonne und Wetter der letzten 1, 3 oder 7 Tage abspielen. Ein Gerät antippen zeigt dessen Verlauf und wer es geschaltet hat.
- Das Dashboard schreibt den Verlauf selbst mit (14 Tage, nur auf dem Gerät), weil Homey nur 50 Wechsel je Gerät herausgibt.
- Echter Sonnenstand im 3D-Haus: Tageslicht, Abendrot, Sterne, Wolken, Regen, Schnee und Gewitter, Sonnenflecken durch die Fenster je nach Rollladen.
- Der KI-Assistent entwirft Homey-Flows aus einem Satz. Angelegt wird erst nach Bestätigung.
- Gewohnheiten: schlägt einen Flow vor, wenn Lichter fast täglich zur gleichen Zeit von Hand geschaltet werden.
- Ansagen über einen Echo: Regen, guten Morgen, vergessenes Licht (standardmäßig aus).
- Die Meldung zu den Rollläden kommt jetzt direkt aus den Homey-Flows: nächste Fahrt hoch oder runter, auch für morgen, an Feiertagen und nach dem Aufwachen.
- Handzeichen für die Musik über die Kamera (standardmäßig aus, braucht https).

## 2.2.0 – 28.12.2026

### Neu
- Wandtablet-Modus unter Einstellungen → Allgemein: sperrt nach einer Pause von selbst, wird nachts dunkel und lädt sich einmal pro Nacht frisch. Gilt nur für das jeweilige Gerät.
- Das 3D-Haus pausiert, solange der Sperrbildschirm davorliegt.
- Ohne `local/custom.js` erkennen Assistent, Moods und Sperrbildschirm Lichter und Rollläden jetzt selbst.

## 2.1.0 – 28.12.2026

### Neu
- „Musik aussuchen“ im Medien-Tab und an jeder Musik-Kachel: Songs, Künstler und Alben suchen, auf einem Echo oder Spotify-Gerät starten und dort steuern (Pause, vor, zurück, Zufall, Wiederholen, Lautstärke).
- Der KI-Assistent kann Musik: „Spiel Linkin Park im Wohnzimmer“, „leiser“, „nächster Song“, „mach meine Playlist an“, auch im Live-Gespräch.
- Unter der Antwort zeigt der Assistent, was passiert ist: Musik mit Cover, Pause und Weiter, dazu geänderte Lichter und Rollläden.
- Neuer Sperrbildschirm: große Uhr, Wetter, laufende Musik mit Steuerung und Schnellknöpfe für Licht, Rollläden, Musik, Assistent und Nacht-Check.
- Eigene Spotify-Playlists mit Cover zum Antippen, auf Echos gestartet über Alexa; die Anzeige wartet, bis der Echo die Wiedergabe wirklich meldet.
- Favoriten, zuletzt Gespieltes, Stimmungen, Radiosender und eigene Spotify-Playlists als Schnellstart.

## 2.0.0 – 28.12.2026

### Neu
- Komplett neues Design für Übersicht, Räume, Energie, Medien, Sicherheit und alle Popups, hell und dunkel.
- Eigenes Layout für Handy und Tablet, auch als installierte App (PWA).
- KI-Assistent „Frag dein Zuhause“ mit neuer Oberfläche und Claude als Anbieter.
- Live-Sprachmodus fürs Smartphone (braucht eine https-Adresse).
- 3D-Haus im neuen Design: SVG-Symbole statt Emojis, neue Gerätekarten mit Licht- und Rollladen-Vorschau, neue Übersicht und Editor-Leiste.
- 3D-Haus am Handy: das ganze Haus passt ins Bild, Popups kommen von unten, der Rundgang hat einen Knopf zum Beenden.

### Behoben
- Cover-Sync schaltet beim Neuladen der Seite keine Lichter mehr ein. Bei einem neuen Song färbt es nur Lichter um, die schon an sind.
- Schilder im 3D-Haus verdecken sich nicht mehr und bleiben beim Drehen und Zoomen ruhig.
- Nach dem Rundgang stehen die Schilder wieder an den richtigen Stellen.

### Technik
- `release.py` prüft, lädt auf den Homey, gleicht `homeplan-3d` ab, pusht beide Projekte und legt den Versions-Tag an.

## 1.1.0

- Erste gemeinsame Fassung aus 2D-Dashboard und 3D-Haus.
