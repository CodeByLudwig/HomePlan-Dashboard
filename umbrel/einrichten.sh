#!/bin/bash
# Startet den Dienst, der neue HomePlan-Versionen von GitHub auf den Homey lädt.
# Vorher in data/ anlegen: einstellungen.json {"repo": "name/repo", "homey": "IP", "remote": "/"} und allowed_signers
# Einrichten oder erneuern:  sudo bash einrichten.sh
# Entfernen:                 sudo bash einrichten.sh weg
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
NAME=homeplan-updater
if [ "$1" = weg ]; then docker rm -f $NAME; docker rmi $NAME; echo ENTFERNT; exit 0; fi
for f in einstellungen.json allowed_signers; do [ -f "$DIR/data/$f" ] || { echo "ABBRUCH: data/$f fehlt"; exit 1; }; done
docker build -q -t $NAME --build-arg "ID=$(stat -c %u "$DIR/data")" "$DIR"
docker rm -f $NAME >/dev/null 2>&1 || true
# Keine offenen Ports, keine Sonderrechte, schreiben nur in data/. Netz "host", weil der Homey die FTP-Verbindung zurück aufbaut.
docker run -d --name $NAME --restart unless-stopped --network host --read-only --tmpfs /tmp \
  --user "$(stat -c %u:%g "$DIR/data")" --cap-drop ALL --security-opt no-new-privileges --memory 256m --pids-limit 64 \
  --log-opt max-size=1m -e TZ=Europe/Berlin -v "$DIR/data:/data" $NAME
sleep 45
docker logs --tail 5 $NAME
echo EINGERICHTET
