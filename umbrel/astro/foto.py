"""Bringt ein fertig bearbeitetes Astrofoto ins Dashboard: an den echten Platz am Himmel und in die Galerie.

  python foto.py --sammler http://IP:8097 bild.jpg [weitere Bilder ...]

ASTAP (kostenlos, https://www.hnsky.org/astap.htm) misst aus den Sternen, wo am Himmel das Foto entstand, wie groß
es ist und wie es gedreht ist. Braucht außerdem Pillow (pip install pillow). Das Original bleibt unverändert.
"""
import argparse
import io
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import urllib.parse
import urllib.request

from PIL import Image

Image.MAX_IMAGE_PIXELS = None


def solver():
    for p in (shutil.which("astap_cli"), shutil.which("astap"), r"C:\Program Files\astap\astap_cli.exe", r"C:\Program Files\astap\astap.exe", "/opt/astap/astap_cli", "/opt/astap/astap"):
        if p and os.path.isfile(p):
            return p
    return None


def solve(path, width):
    """Bildmitte, Breite und Drehung in Grad, oder {} wenn ASTAP nichts findet."""
    exe = solver()
    if not exe:
        print("  ASTAP nicht gefunden: Das Foto kommt ohne Platz am Himmel ins Dashboard.")
        return {}
    ini = os.path.splitext(path)[0] + ".ini"
    subprocess.run([exe, "-f", path, "-r", "180", "-fov", "0", "-z", "0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)
    if os.path.isfile(ini):
        with open(ini, encoding="utf-8", errors="replace") as f:
            v = dict(line.strip().split("=", 1) for line in f if "=" in line)
        if v.get("PLTSOLVD") == "T":
            a, b, c, d = (float(v[k]) for k in ("CD1_1", "CD1_2", "CD2_1", "CD2_2"))
            # (b, d) ist die Richtung "oben" im Bild als (Osten, Norden). Normal liegt Osten links von Norden.
            return {"ra": float(v["CRVAL1"]) % 360, "dec": float(v["CRVAL2"]), "grad": math.hypot(a, c) * width,
                    "dreh": math.degrees(math.atan2(b, d)) % 360, "spiegel": int(a * d - b * c > 0)}
    print("  Position nicht gefunden: Das Foto kommt ohne Platz am Himmel ins Dashboard.")
    return {}


def jpeg(img, size, quality):
    img = img.copy()
    img.thumbnail((size, size), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=quality, optimize=True)
    return img.size, out.getvalue()


def post(url, data, kind="image/jpeg"):
    req = urllib.request.Request(url, data, {"X-HomePlan": "1", "Content-Type": kind})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def main():
    p = argparse.ArgumentParser(description="Fertige Astrofotos ins Dashboard bringen")
    p.add_argument("bilder", nargs="+")
    p.add_argument("--sammler", required=True, help="Adresse des Astro-Sammlers, z. B. http://IP:8097")
    p.add_argument("--name", help="Name des Fotos, sonst der Dateiname")
    a = p.parse_args()
    base = a.sammler.rstrip("/")
    for path in a.bilder:
        print(os.path.basename(path))
        img = Image.open(path)
        if img.mode.startswith("I") or img.mode == "F":
            print("  Bitte als JPG oder 8-Bit-PNG speichern.")
            continue
        img = img.convert("RGB")
        (w, h), big = jpeg(img, 2800, 90)
        with tempfile.TemporaryDirectory() as tmp:
            copy = os.path.join(tmp, "foto.jpg")
            with open(copy, "wb") as f:
                f.write(big)
            print("  Suche den Platz am Himmel, das dauert bis zu ein paar Minuten ...")
            pos = solve(copy, w)
        name = a.name or re.sub(r"[_\-]+", " ", os.path.splitext(os.path.basename(path))[0]).strip()
        n = post(f"{base}/foto?" + urllib.parse.urlencode({"name": name, "b": w, "h": h, **pos}), big)["id"]
        post(f"{base}/foto/{n}/klein", jpeg(img, 560, 84)[1])
        print("  Fertig." + (f" Bildmitte RA {pos['ra']:.3f}°, Dec {pos['dec']:.3f}°, {pos['grad']:.2f}° breit." if pos else ""))


if __name__ == "__main__":
    main()
