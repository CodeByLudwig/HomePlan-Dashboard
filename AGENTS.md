# Anleitung für KI-Agenten: homeplan

Smart-Home-Dashboard (2D) und 3D-Haus in einer Web-App, ohne Build-Schritt. Sprache in Oberfläche und Kommentaren: Deutsch.

## Grundregel

**`homeplan` ist die Quelle der Wahrheit.** Jede Änderung passiert zuerst hier.

| Projekt | Inhalt | Webserver |
|---|---|---|
| `homeplan` | alles: 2D-Dashboard und 3D-Haus | ja, im Hauptverzeichnis `/` |
| `../homeplan-3d` | nur das 3D-Haus, eigenständig nutzbar | nein |

`homeplan-3d` bekommt seinen 3D-Teil nur über `sync-3d.py`, immer in diese Richtung.

## Ablauf bei jeder Änderung

1. Hier in `homeplan` ändern.
2. Lokal im Browser testen: 2D-Ansicht und `?view=3d`.
3. `python preview.py` lädt den Stand in den Testordner `/neu` und zeigt den Testlink. Den Link dem Nutzer geben.
4. Ist das 3D-Haus betroffen: `python sync-3d.py`, danach `homeplan-3d` kurz testen.
5. Veröffentlichen mit `release.py` (siehe unten), **nur wenn der Nutzer darum bittet**. Das Skript pusht in die GitHub-Repos beider Projekte.

## Wo steht was

- `local/custom.js`: die echte Wohnung. Oben Räume, 3D-Geräte und Hausaufbau, unten die Dashboard-Daten (`dashboard`, `calcsHtml`, `heroHtml`, `viewsHtml`, `smartConfig`, `getRoomAt`). Der Kommentar `// Lokale, nicht getrackte Konfiguration` trennt beide Teile und wird von `sync-3d.py` gebraucht: nicht ändern.
- `local/wohnung-daniel.js`: alte Kopie, wird hier **nicht** geladen. Nicht bearbeiten.
- `config.json`: Zugangsdaten, Einstellungen und `mapping` (3D-Geräte-ID zu Homey-Geräte-ID).
- `js/dashboard.js`, `js/smart-enhancements.js`, `css/dashboard.css`: nur 2D-Dashboard und Zusatzfunktionen.
- `js/i18n.js`, `scene-core.js`, `devices-3d.js`, `ha-connector.js`, `homey-api.js`, `animations-fpv.js`, `house-editor.js`: gemeinsamer 3D-Code, geht auch an `homeplan-3d`. Er muss dort ohne Dashboard laufen, deshalb Dashboard-Elemente (`mz-…`) immer auf Vorhandensein prüfen.

`config.json` und `local/` stehen in `.gitignore`. Git sichert sie also nicht: vor dem Bearbeiten eine Kopie anlegen.

## Neues Gerät einbauen

1. Homey-Geräte-ID ermitteln.
2. `local/custom.js`: Gerät im passenden Raum in `WOHNUNG_DANIEL_ROOMS` eintragen. Ein vorhandenes Gerät gleicher Art als Vorlage nehmen.
3. `config.json`: `mapping` um `"<3d-id>": "<homey-id>"` ergänzen.
4. `local/custom.js`: Dashboard ergänzen, also `roomSheets` (Raum-Popup), die passenden Listen in `smartConfig` und die Kacheln in `viewsHtml`. Am schnellsten nach der ID eines gleichartigen Geräts suchen und alle Fundstellen durchgehen.

Bei Rollläden zusätzlich:
- `windowPos` ist die Mitte des Fensters `[x, z]`; darüber findet das Gerät sein Fenster. `pos` liegt etwa 0,15 davor im Raum.
- `0` ist zu, `1` ist offen.
- Mitziehen: Durchschnittswerte in `calcsHtml` und die Sammelbefehle (`data-macro="…|windowcoverings_state|up"` und `down`) in `viewsHtml`.

`calcsHtml`, `heroHtml` und `viewsHtml` sind lange JSON-Strings in einer Zeile. Per Skript ändern (`JSON.parse`, ersetzen, `JSON.stringify`) und die Trefferzahl prüfen, nicht von Hand.

## Veröffentlichen

```bash
python release.py --dry-run          # zeigt nur, was passieren würde
python release.py -m "Beschreibung"  # Release mit Rückfrage
```

Weitere Optionen: `--yes` (ohne Rückfrage), `--no-github`, `--no-homey`, `--force`, `--direkt`. Der Nutzer kann auch `Release.bat` doppelklicken.

So kommt eine Version live:
1. Nummer in `package.json` erhöhen und `CHANGELOG.md` ergänzen. Ohne neue Nummer bricht `release.py` ab, wenn sich Live-Dateien geändert haben.
2. `release.py` prüft (auch über `check.py`), setzt Cache-Versionen (`?v=` und `v` in `js/dashboard.js`, nicht von Hand pflegen), führt `sync-3d.py` aus, lädt nur Privates (`config.json`, `local/`) selbst auf den Homey, committet und pusht beide Repos mit allen offenen Änderungen und legt den unterschriebenen Tag `vX.Y.Z` an (Schlüssel `~/.ssh/homeplan_sign`, nur auf dem PC des Nutzers).
3. GitHub Actions (`.github/workflows/release.yml`) führt `check.py` aus und legt danach das Release an.
4. Der Dienst `umbrel/updater.py` auf dem Umbrel (`~/homeplan-update`) sieht alle 5 Minuten nach, prüft die Unterschrift, sichert den alten Stand und lädt die Version auf den Homey. `release.py` wartet, bis sie live ist.

Auf dem Umbrel in `~/homeplan-update/data`: `log.txt` ansehen, `touch jetzt` = sofort nachsehen, `touch zurueck` = vorherigen Stand wiederherstellen. Änderungen an `umbrel/` wirken erst, wenn der Nutzer die Dateien dort erneuert und `sudo bash einrichten.sh` ausführt; das ist Absicht, damit GitHub den Dienst nicht verändern kann.

Fällt GitHub oder der Umbrel aus: `python release.py --direkt` lädt alles selbst hoch, Sicherungen liegen dann in `.release/backups/`.

Keinen GitHub-Runner im Heimnetz einrichten: Das Repo ist öffentlich.

Die Nummer in den Einstellungen und in der Fußzeile von `index.html` setzt `release.py` selbst.

Meldet es fremde Änderungen auf dem Server, erst mit dem Nutzer klären und nicht einfach `--force` nehmen.

Hintergrund: Ziel ist der Homey Micro Web Server per FTP (Port 5081, anonym, aktiver Modus), die IP kommt aus `config.json`. **Live ist das Hauptverzeichnis `/`**; der Standardwert `/homeplan` in `deploy.py` ist nicht die Live-Version, deshalb `deploy.py` nicht direkt benutzen. Andere Ordner auf dem Server nicht anfassen und **`homeplan-3d` nie ins Hauptverzeichnis laden**, das überschreibt das Dashboard.

## Vorsicht

- Die App steuert echte Geräte. Beim Testen nichts schalten oder fahren, außer der Nutzer will es. In automatischen Tests alle Anfragen außer GET blockieren und keine Gerätekacheln anklicken.
- Beim Test mit `server.js` kann die Seite `config.json` überschreiben (`POST /api/config`): mit einer Kopie des Projekts testen.
- Token und IP-Adressen nie ausgeben, committen oder in getrackte Dateien schreiben.

## Design (live seit Version 2.0.0)

- Das neue Design liegt als eigene Schicht in `css/modern.css` und `js/modern.js` und gilt nur mit `data-ui="neu"` am `<html>` in `index.html`. Attribut entfernen = altes Design.
- Der Look muss erhalten bleiben: Aurora, Glas, Raumfarben, farbige Zustände, Song-Cover als Kartenhintergrund. Eine schlichte, einfarbige Fassung hat der Nutzer abgelehnt. `modern.css` ändert nur Raster, Abstände, Handy-Bedienung und macht Zustände deutlicher.
- Das neue Design ist seit 2026-12-28 der Standard und live (`/`). `/neu` auf dem Homey ist nur noch ein Testordner.

Popups, Suche, KI-Assistent und Sprachmodus: `css/modern-popups.css` und `js/modern-ai.js` (nur Darstellung).
Die Logik (KI-Anfragen, MCP, Sprache) steht in `js/smart-enhancements.js` und wird über `window.HomePlanAI` angesprochen.
Neue Popups dort mit gleicher Fläche, runder Schließen-Taste und SVG-Symbolen statt Emojis gestalten; am Handy kommen sie von unten.

3D-Haus: `css/modern-3d.css` und `js/modern-3d.js` (nur homeplan, `homeplan-3d` nutzt sie nicht). Die Logik bleibt in den 3D-Dateien. `modern-3d.js` ersetzt Emojis in der 3D-Oberfläche durch SVG-Symbole (neue Emojis in `EMOJI` eintragen), sortiert die Leiste, passt die Kamera ein (`fit`) und schiebt überlappende Schilder auseinander (`spread`). Bis 900 px Breite sind Gerätekarte, Raum saugen und Geräte & Editor Blätter von unten; dafür darf `#hp-3d-root` dort kein `backdrop-filter` haben, sonst klemmt `position:fixed` im 3D-Kasten.

Sperrbildschirm: `css/modern-lock.css` und `js/modern-lock.js`, baut auf `.dash-saver` aus `js/dashboard.js` auf. Knöpfe schalten nicht direkt, Licht und Rollläden öffnen erst eine Auswahl. Der Wandtablet-Modus (automatisch sperren, nachts dunkel) steckt in `js/modern-wall.js`.

Verlauf und Zeitreise: `js/modern-history.js` (Homey-Insights plus eigener Mitschreiber in IndexedDB `hp_history`) und `js/modern-time.js`. Homey liefert bei Ein/Aus-Logs immer nur die letzten 50 Einträge, egal welche Auflösung; Rollläden, Dimmen und Farben gar nicht. Während der Zeitreise werden globale Funktionen wie `toggleDevice` und `applyHomeyDevices` durch leere ersetzt und beim Verlassen zurückgesetzt: es darf dabei nie etwas geschaltet werden.

Sterne und Astro-Ampel: `js/modern-stars.js` (Katalog `js/stars-data.js`, erst bei Bedarf geladen, BSD-Lizenz liegt daneben). Rechnet ohne THREE, zeichnet auf ein 2D-Canvas in `.n3-sky`; `draw()` läuft nach jedem Bild, `view()` führt die Kamera in der Sternansicht. Geprüft gegen NASA Horizons auf rund 0,1°.

Teleskop: `js/modern-nina.js` steuert N.I.N.A. (Plugin Advanced API v2, Port 1888), `js/modern-astro.js` ist die Astro-Zentrale mit Bildern und Diagrammen. Beide reden über den Astro-Sammler `umbrel/astro/sammler.py` (Port 8097, Container `homeplan-astro`): Er fragt N.I.N.A. ab, speichert Bilder und Messwerte in `daten/`, findet den Teleskop-PC nach einem Adresswechsel wieder und reicht nur Befehle aus einer festen Liste weiter. Neue Fassung einspielen: `sammler.py` auf dem Umbrel in `~/homeplan-astro` an Ort und Stelle überschreiben (`cat >`, nicht ersetzen), er startet sich dann selbst neu. Node-RED, MQTT, InfluxDB und Grafana sind nicht beteiligt (InfluxDB nur für den einmaligen Import). Über https leitet die Weiterleitung auf dem Umbrel `/astro/*` an den Sammler. Alles, was das Teleskop bewegt oder die Sequenz ändert, braucht eine Bestätigung; Hinfahren ist bei Tag und unter 15° Höhe gesperrt. **Befehle nie gegen ein echtes N.I.N.A. testen**, nur gegen einen Nachbau.

Startseite: `css/modern-home.css` legt die Reihenfolge der Karten fest (Zehnerschritte je Bereich), `js/modern-home.js` setzt die Überschriften. Neue Karten dort einem Bereich zuordnen, sonst landen sie ganz unten.

Fertige Astrofotos: `js/modern-fotos.js` (Verwaltung in der Astro-Zentrale, Platz am Himmel, Galerie im Sperrbildschirm), gespeichert im Sammler (`/fotos`, `/foto`). `umbrel/astro/foto.py` lädt Bilder hoch und misst mit ASTAP Mitte, Breite und Drehung. `js/modern-film.js` baut aus den Aufnahmen einer Nacht einen Film.

Zielplaner: `js/modern-plan.js` zeigt an, gerechnet wird in `rank()` in `js/modern-stars.js` (Höhe, freie Sicht, Wolken, Mond, Bildfeld, Filter). Filter stehen in `astro.filters` mit `kind` `dual` (nur Leuchtnebel), `tri` (auch Galaxien) oder `none`. Die freie Sicht liegt im Sammler (`/plan`, `/sicht`). Die Vorhersage der nächsten Nächte macht `outlook()` (drei Wettermodelle, mittlerer Wert). `homey/astro-nachricht.js` lädt `modern-sky.js`, `modern-stars.js` und `modern-plan.js` ohne Browser im HomeyScript. Diese drei dürfen deshalb beim Laden nichts aus dem DOM brauchen. Vorschaubilder kommen aus der Himmelsdurchmusterung DSS2 (CDS Straßburg), der Sammler hebt sie auf (`/himmel`). Neue Ziele kommen in die Liste `DSO`, Koordinaten J2000 in Grad.

Wächter, Hitzeschutz, Wochenrückblick: Alle Regeln stehen in `umbrel/astro/sammler.py` (`watch`, `shade`, `lamps`, `week`). `homey/waechter.js` läuft jede Minute im Homey, schickt den Stand an `/puls` und schaltet nur, was zurückkommt. Anzeige: `js/modern-watch.js` (Astro-Karte, Schalter), `js/modern-week.js`, Hitzeschutz in `js/modern-guard.js`. Zwei Logik-Variablen für andere Flows: `Astro_Modus` und `Hitzeschutz_Sonne`.

Sicherheit: `js/modern-guard.js` ersetzt die Karten auf der Seite „Sicherheit“ und die Schutz-Karte der Startseite nur in der Darstellung. Die alten Karten bleiben versteckt im DOM, weil der Schieber deren Flow-Knöpfe (`.sec-on`, `.sec-off`) nutzt. `js/modern-night.js` ist die Gute-Nacht-Welle.

Energie und Medien: `js/modern-pages.js` zeichnet die Köpfe von „Räume“, „Energie“ und „Medien“ (bei „Räume“ schaltet ein Tipp auf den Raum dessen Licht), die Homey-Karte und den Grundriss beim Saugroboter. Das Haus kommt aus `HomePlanGuard.draw(look)` in `js/modern-guard.js`, muss also danach geladen werden. Alte Karten bleiben auch hier versteckt im DOM.

Kopf: auf allen Seiten gleich hoch (`.nh-flat`). Einstellungen und Werkzeuge (`.dash-tools`) schiebt `js/modern-home.js` in den Kopf, die Zeile mit dem Namen darüber gibt es nicht mehr. `js/modern-home.js` schiebt die Chips aus dem Kopf und die Schnellaktionen in die erste Karte der Startseite. Im Kopf stehen rechts Wetter und „Check / Nacht“ (`.nh-side`), darunter Homey-Status und Tageshinweis (`.nh-foot`). Neue Chips in der Einrichtung landen dort automatisch.

Dialoge brauchen `position: fixed !important`, sonst setzt eine alte Regel `absolute` und das Fenster rutscht beim Scrollen weg.

Vorschau für Stimmungen: `js/modern-preview.js`. Friert wie die Zeitreise alle schaltenden Funktionen ein. Für neue Aktionskarten in Flows `flowPlan()` erweitern. Niemals `setDeviceColor()` in der Vorschau nutzen, das schaltet echt. Flows mit Anwesenheit oder Alarm laufen absichtlich ohne Vorschau.
Himmel: `js/modern-sky.js`, aufgerufen aus `applySunAndBeams`/`updateSmart3D` in `js/smart-enhancements.js`. Fehler dort dürfen das Laden des 3D-Hauses nicht stoppen.
Flows: `js/modern-flows.js` übersetzt einen einfachen Bauplan in Homey-Karten (`POST /api/manager/flow/flow`), genutzt vom Assistenten (`flow_draft`) und von `js/modern-habits.js`. Nie ohne Tipp des Nutzers anlegen.
Rollladen-Meldung: `js/modern-blinds.js` liest die Flows jede Minute und verfolgt sie bis zum Rollladen (auch über HomeyScript `runWithArg`). Zeiten nie fest eintragen.
Modellhaus: `js/modern-model.js` holt die 3D-Leinwand und den Himmel in den Sperrbildschirm und gibt sie beim Öffnen zurück; die Bildschleife in `animations-fpv.js` fragt dafür `HomePlanModel.due()` und `.view()`. Licht malen: `js/modern-paint.js` (Lampen, die aus sind, melden oft `dim` 0, diesen Wert nie zurückschicken). Musiklicht und Raumflächen (`HomePlanAreas`): `js/modern-glow.js`. Gestaltung: `css/modern-magic.css`.
Tempo: `js/modern-fast.js` entscheidet, wann das 3D-Haus neu gezeichnet wird, und ersetzt unbewegte Teile durch zusammengefasste (Originale liegen auf Ebene 30, Raycaster brauchen `layers.enableAll()`). Wer im 3D-Haus etwas Neues bewegt, ruft `HomePlanFast.wake()`.
Leicht-Modus: `js/modern-lite.js` (im `<head>`) und `css/modern-lite.css` für schwache Tablets wie das iPad 7. Setzt `data-tempo="leicht"` am `<html>`, erkennt iPads bis 810 Punkte Breite selbst, Schalter unter Einstellungen → Allgemein (`localStorage hp_lite`). Dort gibt es kein `backdrop-filter` und keine dekorativen Dauer-Animationen; im 3D-Haus weniger Pixel und Schatten (`HomePlanLite.on`). Neue Effekte dort mit abschalten.
Ansagen: `js/modern-announce.js`. Handzeichen: `js/modern-gesture.js`; die fremde Bibliothek läuft in einem Rahmen mit `sandbox="allow-scripts"`, damit sie nicht an das Token kommt. Gestaltung aller Teile: `css/modern-plus.css`.

Musik: `css/modern-music.css` und `js/modern-music.js`. Geräte werden über die Homey-Flow-Karten gefunden (`play-music` = Echo, `play_track` = Spotify), keine IDs fest eintragen. Gesucht wird bei Deezer per JSONP in einem Rahmen mit `sandbox="allow-scripts"`, damit fremder Code nicht an das Token kommt; die Apple-Suche geht auf dem iPhone nicht. Favoriten liegen im `localStorage` (`hp_music_*`). Auf Echos immer `play-music` (Alexa) nehmen: `play_playlist` der Spotify-App startet dort nicht. Der KI-Assistent startet und steuert Musik über `window.HomePlanMusic` (`music_play`, `music_control`, `music_info`), eingebunden in `askSpotlightAI`. Ein MCP ist dafür nicht nötig; der offizielle Spotify-MCP kann keine Wiedergabe starten. Achtung: `css/3d.css` macht jeden `button` zu einer zentrierten Flex-Zeile, `display` deshalb selbst setzen.

Kopfbereich: feste Mittelachse (links Begrüßung, Mitte Assistenten-Leiste `.n-askbar`, rechts Temperaturen, darunter Statusreihe). Die Leiste baut `setupTrigger` in `js/modern-ai.js`.
Claude als KI-Anbieter: eigener Speichereintrag `hp_ai_claude` (nicht `hp_ai_cfg`), damit ältere Fassungen der Seite den Key nicht an einen anderen Anbieter schicken.

Sprachmodus am Handy: Mikrofon gibt es nur auf https. Ohne Freigabe schaltet `startLiveTextMode` auf Schreiben/Diktieren mit vorgelesener Antwort um. Ton muss beim Antippen freigeschaltet werden (`primeLiveAudio`).
Auf einer https-Seite wird der Homey über `<ip-mit-strichen>.homey.homeylocal.com` angesprochen (gültiges Zertifikat); FRITZ!Box braucht dafür eine Ausnahme beim DNS-Rebind-Schutz.

Tailscale: Auf dem Umbrel leitet der Container `homeplan-https` (Dateien in `~/homeplan-https`) die private https-Adresse (`*.ts.net:8443`) weiter: `/api/*` und `/socket.io/*` an den Homey, alles andere an den Webserver. Das Dashboard nutzt dort die eigene Adresse als Homey-Adresse.
