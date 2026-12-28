"""Überträgt den 3D-Teil von homeplan (Quelle der Wahrheit) nach homeplan-3d.

  python sync-3d.py          abgleichen
  python sync-3d.py --check  nur anzeigen, was sich ändern würde

Es wird nur in eine Richtung übertragen. Übernommen werden die 3D-Skripte, der
3D-Teil der lokalen Wohnung und die Geräte-Zuordnung. index.html, CSS, Server
und Zugangsdaten von homeplan-3d bleiben eigenständig.
"""
import hashlib
import json
import os
import re
import sys

SRC = os.path.dirname(os.path.abspath(__file__))
DST = os.environ.get("HOMEPLAN_3D_DIR", os.path.join(os.path.dirname(SRC), "homeplan-3d"))
CHECK = "--check" in sys.argv[1:]

SHARED_JS = [
    "js/i18n.js",
    "js/scene-core.js",
    "js/devices-3d.js",
    "js/ha-connector.js",
    "js/homey-api.js",
    "js/animations-fpv.js",
    "js/house-editor.js",
]
LOCAL_SRC = "local/custom.js"
LOCAL_DST = "local/wohnung-daniel.js"
LOCAL_MARKER = "// Lokale, nicht getrackte Konfiguration"


def read(root, rel):
    with open(os.path.join(root, rel), "rb") as f:
        return f.read()


def find(pattern, text, what):
    m = re.search(pattern, text, re.S)
    if not m:
        sys.exit(f"Abbruch: {what} in {LOCAL_SRC} nicht gefunden.")
    return m.group(1)


def build_local():
    """Räume + Hausaufbau ohne Dashboard, plus die wenigen Werte, die der 3D-Code braucht."""
    text = read(SRC, LOCAL_SRC).decode("utf-8-sig").replace("\r\n", "\n")
    if text.count(LOCAL_MARKER) != 1:
        sys.exit(f"Abbruch: Trennmarke in {LOCAL_SRC} nicht eindeutig gefunden.")
    house = text.split(LOCAL_MARKER)[0].rstrip().rstrip(";").rstrip()
    dash = json.loads(find(r"const cfg = (\{.*?\n\});\n", text, "Dashboard-Konfiguration"))
    room_at = find(r"cfg\.getRoomAt = (function .*?\n  \});", text, "getRoomAt")
    robo = find(r"roborockId: '([^']+)'", text, "roborockId")
    security = json.dumps(dash["dashboard"]["security"], ensure_ascii=False, indent=2)
    return (
        "// Automatisch erzeugt von homeplan/sync-3d.py - Änderungen bitte in homeplan/local/custom.js\n"
        f"{house};\n\n"
        "window.HOMEPLAN_LOCAL = Object.assign(window.HOMEPLAN_LOCAL || {}, {\n"
        f"  dashboard: {{ security: {security} }},\n"
        f"  smartConfig: {{ roborockId: '{robo}' }},\n"
        f"  getRoomAt: {room_at},\n"
        "  presets: { wohnung_daniel: { rooms: window.WOHNUNG_DANIEL_ROOMS, build: window.buildWohnungDaniel } }\n"
        "});\n"
    ).encode("utf-8")


def main():
    if not os.path.isfile(os.path.join(DST, "index.html")):
        sys.exit(f"Abbruch: {DST} ist kein homeplan-3d-Projekt.")

    out = {rel: read(SRC, rel) for rel in SHARED_JS}
    out[LOCAL_DST] = build_local()

    cfg = json.loads(read(DST, "config.json").decode("utf-8-sig"))
    mapping = json.loads(read(SRC, "config.json").decode("utf-8-sig"))["mapping"]
    if cfg.get("mapping") != mapping:
        cfg["mapping"] = mapping
        out["config.json"] = (json.dumps(cfg, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    # Versionsnummern in index.html aus dem Dateiinhalt ableiten (Browser-Cache)
    index = read(DST, "index.html").decode("utf-8")
    for rel in SHARED_JS + [LOCAL_DST]:
        ver = hashlib.md5(out[rel]).hexdigest()[:10]
        index, n = re.subn(re.escape(rel) + r"\?v=[\w-]+", f"{rel}?v={ver}", index)
        if n != 1:
            sys.exit(f"Abbruch: {rel} ist in homeplan-3d/index.html {n}x statt 1x eingebunden.")
    out["index.html"] = index.encode("utf-8")

    changed = [
        rel for rel, data in out.items()
        if not os.path.isfile(os.path.join(DST, rel)) or read(DST, rel) != data
    ]
    for rel in changed:
        print(("würde ändern: " if CHECK else "aktualisiert: ") + rel)
        if not CHECK:
            with open(os.path.join(DST, rel), "wb") as f:
                f.write(out[rel])
    if not changed:
        print("homeplan-3d ist bereits aktuell.")


if __name__ == "__main__":
    main()
