"""Lädt den aktuellen Arbeitsstand in den Testordner /neu auf dem Homey. Die Live-Version bleibt unberührt.

  python preview.py     geänderte Dateien hochladen und den Testlink zeigen

Eine eigene Adresse für den Testlink kann in .release/testlink.txt stehen (wird nicht veröffentlicht).
"""
import io
import os
import sys

import deploy
import release

FOLDER = "neu"


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    release.REMOTE = "/" + FOLDER
    release.check_code([release.ROOT])
    versions = release.versioned()
    ftp = release.connect()
    changed = 0
    for rel in sorted(deploy.collect_files(release.ROOT), key=lambda r: (r == "index.html", r)):
        data = versions.get(rel) or release.read(release.ROOT, rel)
        if release.download(ftp, rel) == data:
            continue
        deploy.ensure_dir(ftp, os.path.dirname(release.remote_path(rel)))
        ftp.storbinary("STOR " + os.path.basename(rel), io.BytesIO(data))
        if release.download(ftp, rel) != data:
            release.stop(f"{rel} kam nicht richtig an")
        print(f"  hochgeladen: {rel}")
        changed += 1
    host = ftp.host
    ftp.close()
    link = os.path.join(release.STATE_DIR, "testlink.txt")
    url = open(link, encoding="utf-8").read().strip() if os.path.isfile(link) else f"http://{host}:5080/{FOLDER}/"
    print(f"{changed} Dateien geändert. Testlink: {url}")


if __name__ == "__main__":
    main()
