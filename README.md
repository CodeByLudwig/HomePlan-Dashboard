# 🏠 HomePlan

[![Homey Pro](https://img.shields.io/badge/Homey%20Pro-WebSocket%20%26%20REST-00A4E4)](https://homey.app/)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-WebSocket%20%26%20REST-18BCF2?logo=homeassistant&logoColor=white)](https://www.home-assistant.io/)
[![Three.js](https://img.shields.io/badge/Three.js-r128-000000?logo=threedotjs)](https://threejs.org/)
[![PWA Ready](https://img.shields.io/badge/PWA-Ready-5A0FC8)](https://web.dev/progressive-web-apps/)
[![Version](https://img.shields.io/badge/Version-2.4.0-2563EB)](CHANGELOG.md)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

**HomePlan** vereint ein modernes **2D Smart-Home-Dashboard** und ein interaktives **3D-Hausmodell (Three.js + Grundriss-Editor)** in einer einzigen Web-App – **ohne `<iframe>`**, mit gemeinsamer **Homey Pro & Home Assistant Multi-Bridge**, zentralen Einstellungen, Dark/Light/Auto-Mode, Homey-Insights-Charts und iPhone-/PWA-Optimierung.

---

## ✨ Features

- **Neues Design (2.0):** Oberfläche mit SVG-Symbolen, farbigen Zuständen, Hell/Dunkel und eigenem Layout für Handy, Tablet und PC.
- **KI-Assistent:** „Frag dein Zuhause“ mit Chat, Suche (Strg+K), MCP-Servern, mehreren Anbietern (z. B. Claude, Groq) und Live-Sprachmodus. Das Mikrofon braucht am Handy eine https-Adresse.
- **Alles in einer App (ohne `<iframe>`):**
  - **2D-Dashboard** (*Übersicht*, *Räume*, *Energie & Charts*, *Medien & System*, *Sicherheit*) startet sofort ohne Verzögerung.
  - **Natives 3D-Haus** (*3D-Haus*-Tab) wird erst bei Bedarf per Lazy-Loading geladen – inkl. 3D-Kamera-Presets, **First-Person-Rundgang**, **4-Schritte-Haus-Editor** und **3D-Vollbildmodus**.
- **Direkt-Links:**
  - `index.html?view=3d` → Öffnet direkt die 3D-Ansicht.
  - `index.html?view=3d&fullscreen=1` → Startet direkt im 3D-Vollbild (auch `?3d=fullscreen` oder `?kiosk=1`).
- **Zentrale Einstellungen (`⚙️ Einstellungen`) & Multi-Bridge:**
  - **Homey Pro** (Socket.IO WebSocket + REST API) und **Home Assistant** (WebSocket + REST API) parallel oder einzeln nutzbar.
  - Einheitliche Konfiguration über `config.json` (bzw. `localStorage`) für 2D **und** 3D.
  - Globales **Dark / Light / Auto**-Design (inkl. angepasstem Sperrbildschirm) und Sprachauswahl (`Auto / DE / EN`).
- **Räume & Geräte-Sync:**
  - Räume und Geräte-Verknüpfungen aus dem 3D-Haus synchronisieren sich automatisch in den **Räume**-Tab (Lichter, Dimmer, Rolladen, TV, Speaker, Sensoren).
  - Einrichtungs-Wizard beim ersten Start, falls noch kein eigenes Haus angelegt wurde.
- **Medien, Energie & Sicherheit:**
  - **Medien:** Automatische Album-Cover-Aktualisierung beim Songwechsel & Song-Fortschritt (`speaker_position`/`speaker_duration` + Laufzeit-Fallback).
  - **Musik aussuchen:** Songs, Künstler und Alben suchen (Deezer-Katalog) und auf Echo- oder Spotify-Geräten starten, mit Favoriten, Radio und Steuerung.
  - **Energie & Insights:** *Energie heute* (Tagesverbrauch & Live-Verteilung nach Raum) sowie Verlaufscharts (`Heute`, `24h`, `7 Tage`, `30 Tage`) mit Klick-Filter pro Raum/Serie.
  - **Roborock Cloud:** Status, Start/Pause/Station/Orten, gezielte Raumreinigung, Saugkraft & Wischintensität.
  - **Sicherheit:** Aktiver Schutz-Status (*Schutz AN/AUS*), Protokoll & Alarm-Overlay.

---

## 📁 Projektstruktur

```text
homeplan/
├── index.html            # Einheitliche App (2D-Dashboard + natives #hp-3d-root Canvas)
├── css/
│   ├── dashboard.css     # 2D-Dashboard, Dark/Light/Mobile, Modals & 3D-Overlay-Styles
│   ├── 3d.css            # Scoped 3D-Szene, Editor & HUD Styles
│   ├── modern.css        # Neues Design: Raster, Kopf, Navigation, Kacheln
│   ├── modern-popups.css # Neues Design: Popups, Suche, KI-Assistent
│   └── modern-3d.css     # Neues Design: 3D-Haus
├── js/
│   ├── dashboard.js      # 2D-Dashboard, Lazy-3D-Loader, Insights, Media, Roborock & Multi-Bridge
│   ├── i18n.js           # Mehrsprachigkeit (DE / EN)
│   ├── scene-core.js     # Three.js Szene, Räume, Wände, Rolladen & ResizeObserver
│   ├── devices-3d.js     # 3D-Geräte, Lichter & Halos
│   ├── ha-connector.js   # Home Assistant Connector
│   ├── homey-api.js      # 3D Homey/HA Sync & HUD
│   ├── animations-fpv.js # Render-Loop & First-Person-Rundgang
│   ├── house-editor.js   # 3D-Haus-Editor
│   ├── smart-enhancements.js # KI-Assistent, Moods, Cover-Sync, Heatmap, Wetter
│   └── modern*.js        # Verhalten des neuen Designs (Dashboard, KI, 3D)
├── server.js             # Optionaler Node.js Server (/api/config, /api/proxy, /api/bootstrap.js)
├── deploy.py             # FTP-Deploy-Script für Homey Micro Web Server
├── sync-3d.py            # Überträgt den 3D-Teil nach ../homeplan-3d (--check = nur anzeigen)
├── release.py            # Release: 3D-Abgleich, unterschriebener Tag und GitHub-Push (oder Release.bat)
├── preview.py            # Arbeitsstand in den Testordner /neu laden
├── check.py              # Prüfung vor jeder Version (lokal und in GitHub Actions)
├── umbrel/               # Optionaler Dienst: lädt neue Versionen von GitHub auf den Homey
├── CHANGELOG.md          # Änderungen je Version
├── config.example.json   # Vorlage für Multi-Bridge config.json
├── manifest.webmanifest  # PWA-Manifest
└── sw.js                 # Service Worker (Network-First)
```

---

## 🚀 Starten & Deployment

### Option A: Statisch auf Homey Micro Web Server
```powershell
$env:HOMEY_HOST = "192.168.x.x"
$env:HOMEY_REMOTE_DIR = "/homeplan"
python deploy.py
```

**Automatisch aktualisieren (optional):** Der Dienst in `umbrel/` läuft auf jedem Linux-Rechner mit Docker im Heimnetz. Er holt neue Versionen von GitHub, prüft die Unterschrift und lädt sie auf den Homey. `config.json` und `local/` bleiben unberührt. Einrichtung: siehe Kopf von `umbrel/einrichten.sh`.

### Option B: Node.js Server (empfohlen bei Home Assistant wegen `/api/proxy`)
```bash
node server.js
```

### Konfiguration (`config.json`)
Kopiere `config.example.json` nach `config.json` und trage dort deine Homey-/Home-Assistant-Zugangsdaten ein (`config.json` und `local/` stehen in `.gitignore` und werden nicht in Git eingecheckt).

Mehr brauchst du nicht: Lichter, Rollläden, Fernseher, Echos und Spotify-Geräte findet HomePlan selbst. Dein 3D-Haus baust du beim ersten Start im Grundriss-Editor. Wer Kacheln und Gerätelisten genau festlegen will, legt sie in `local/custom.js` als `window.HOMEPLAN_LOCAL` ab.

### Wandtablet
Unter **Einstellungen → Allgemein → Wandtablet** sperrt sich das Dashboard nach einer Pause von selbst und wird nachts dunkel. Die Einstellung gilt nur für das jeweilige Gerät.

### Zeitreise, Flows und Ansagen
- **Licht malen** im 3D-Haus: Pinsel antippen und durch die Zimmer wischen. Halten und hochziehen dimmt.
- **Modellhaus** auf dem Sperrbildschirm: dein Haus als Miniatur mit echtem Wetter und echten Lichtern (*Einstellungen → Allgemein*).
- **Zeitreise** im 3D-Haus: Regler ziehen und sehen, was in den letzten 1, 3 oder 7 Tagen los war. Homey gibt je Gerät nur die letzten 50 Ein/Aus-Wechsel heraus und speichert Rollläden nicht. Deshalb schreibt das Dashboard selbst mit, solange es offen ist (nur im Browser dieses Geräts, 14 Tage).
- **Sterne** im 3D-Haus: Sterne, Planeten und Mond stehen so wie draußen an deinem Ort. Dazu die **Astro-Ampel**: wann die Nacht klar wird und welcher Nebel oder welche Galaxie gut steht. Eigene Kamera optional in `local/custom.js`: `astro: { focal: 750, sensor: [23.5, 15.7], narrowband: true }`, dann erscheint das Bildfeld als weißer Rahmen.
- **Teleskop über N.I.N.A.**: Mit dem Plugin „Advanced API“ (v2) zeigt der Sternenhimmel, wohin das Teleskop schaut und wie die Sequenz läuft. Ziele gehen an den Bildplaner, in die Sequenz oder nach Bestätigung direkt ans Teleskop. Die Astro-Zentrale zeigt alle Bilder und Messwerte vergangener Nächte. Dafür läuft der Astro-Sammler auf einem Gerät mit Docker, das immer an ist: `umbrel/astro/sammler.example.json` als `daten/sammler.json` anpassen, `sudo bash einrichten.sh` starten und in `local/custom.js` `astro: { sammler: 'http://IP:8097' }` eintragen. Ohne Sammler reicht zum Steuern im Heimnetz die Adresse des Astro-PCs unter Einstellungen → Allgemein.
- **Vorhersage zum Aufbauen**: die nächsten acht Nächte aus drei Wettermodellen, mit der besten Nacht und der Uhrzeit zum Aufbauen.
- **Nachricht an klaren Tagen**: `homey/astro-nachricht.js` rechnet im Homey (App HomeyScript) mit denselben Dateien wie das Dashboard und meldet sich per Push. Der Flow steht oben in der Datei.
- **Teleskop-Wächter, Hitzeschutz und Wochenrückblick** (braucht Astro-Sammler und HomeyScript, `homey/waechter.js`): rotes Licht und Meldungen während der Aufnahmen, Rollläden nur an den Fenstern mit Sonne, sonntags die Woche als kurze Geschichte.
- **Zielplaner**: Rangliste der besten Ziele für die Nacht, berechnet aus Wolken, Mond, freier Sicht, Brennweite, Sensor und Filtern. Einstellen in `local/custom.js`: `astro = { focal: 750, sensor: [23.5, 15.7], filters: [{ name: 'Mein Filter', kind: 'dual' }] }`. `kind` ist `dual` (eng, nur Leuchtnebel), `tri` (breiter, auch Galaxien) oder `none`.
- **Eigene Astrofotos** hängen am echten Platz im Sternenhimmel und laufen als Galerie im Sperrbildschirm. Dazu ein **Film der Nacht** aus den Aufnahmen. Beides braucht den Astro-Sammler, siehe `umbrel/astro`.
- **Anprobe**: Lichtstimmungen und Flows mit Licht erst im 3D-Haus ansehen, geschaltet wird nach „Jetzt schalten“. Alarm und Anwesenheit schalten immer sofort. Beides lässt sich unter Einstellungen → Allgemein abschalten.
- **Himmel** passend zu Sonnenstand und Wetter. Die Ausrichtung des Hauses stellst du unter Einstellungen → Allgemein ein.
- **Flows per Satz:** Sag dem Assistenten „Wenn ich nach 22 Uhr heimkomme, mach den Flur an“. Er zeigt einen Vorschlag, angelegt wird erst nach deinem Tipp.
- **Ansagen über Echo** und **Handzeichen** für die Musik sind ausgeschaltet, bis du sie unter Einstellungen → Allgemein einschaltest. Für Handzeichen braucht es eine https-Adresse; das Kamerabild verlässt das Gerät nicht.

---

## 📄 Lizenz

Dieses Projekt steht unter der [GNU General Public License v3.0 (GPLv3)](LICENSE).  
Für eine kommerzielle Nutzung ohne Open-Source-Pflicht oder individuelle Anpassungen ist eine separate Lizenzierung auf Anfrage möglich.
