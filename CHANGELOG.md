# Änderungen

## 2.2.0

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
