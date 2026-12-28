# Änderungen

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
