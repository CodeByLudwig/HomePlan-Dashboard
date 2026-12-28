#!/bin/bash
# Startet den Astro-Sammler (sammler.py). Vorher daten/sammler.json anlegen, siehe sammler.example.json.
# Einrichten oder erneuern:  sudo bash einrichten.sh
# Entfernen:                 sudo bash einrichten.sh weg      (Bilder und Werte in daten/ bleiben)
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
NAME=homeplan-astro
IMAGE=python:3.13-alpine
if [ "$1" = weg ]; then docker rm -f $NAME; echo ENTFERNT; exit 0; fi
[ -f "$DIR/daten/sammler.json" ] || { echo "ABBRUCH: daten/sammler.json fehlt"; exit 1; }
# Keine Sonderrechte, schreiben nur in daten/. Netz "host", damit er den Teleskop-PC im Heimnetz findet.
OPT="--network host --read-only --tmpfs /tmp --user $(stat -c %u:%g "$DIR/daten") --cap-drop ALL --security-opt no-new-privileges --memory 512m --pids-limit 128 -e DATEN=/daten -e TZ=CET-1CEST,M3.5.0,M10.5.0/3 -e PYTHONDONTWRITEBYTECODE=1 -v $DIR/daten:/daten -v $DIR/sammler.py:/sammler.py:ro"
if grep -q '"influx"' "$DIR/daten/sammler.json" && [ ! -f "$DIR/daten/import-fertig" ]; then
  echo "Alte Nächte aus InfluxDB übernehmen? Lese-Schlüssel einfügen (bleibt unsichtbar) und Enter. Nur Enter = ohne alte Nächte."
  read -rs INFLUX_TOKEN || true
  if [ -n "$INFLUX_TOKEN" ]; then
    export INFLUX_TOKEN
    if docker run --rm $OPT -e INFLUX_TOKEN $IMAGE python /sammler.py import /daten/altes-bild.jpg; then touch "$DIR/daten/import-fertig"; else echo "Übernehmen ging nicht, der Rest läuft trotzdem weiter. Einfach nochmal starten, um es zu wiederholen."; fi
    unset INFLUX_TOKEN
  fi
fi
docker rm -f $NAME >/dev/null 2>&1 || true
docker run -d --name $NAME --restart unless-stopped --log-opt max-size=1m $OPT $IMAGE python /sammler.py >/dev/null
sleep 4
docker logs --tail 5 $NAME
PORT=$(grep -oE '"port": *[0-9]+' "$DIR/daten/sammler.json" | grep -oE '[0-9]+' || echo 8097)
docker exec $NAME python -c "import urllib.request; print('Antwort:', urllib.request.urlopen('http://127.0.0.1:$PORT/naechte').status)"
echo EINGERICHTET
