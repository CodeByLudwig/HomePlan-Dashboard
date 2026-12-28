"""Prüft den Stand vor der Veröffentlichung. Läuft auf GitHub (.github/workflows/release.yml) und in release.py.

  python check.py              alles prüfen
  python check.py --tag v1.2.3 zusätzlich: passt der Tag zur Versionsnummer?
  python check.py --notes      Text der aktuellen Version aus CHANGELOG.md ausgeben
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PRIVATE = re.compile(r"^(config\.json|\.env.*|local/.*|\.release/.*|umbrel/(data|einstellungen)[/.].*)$")
SECRETS = {
    "Homey-Token": rb"[0-9a-f-]{36}:[0-9a-f-]{36}:[0-9a-f]{40}",
    "Anmelde-Token (JWT)": rb"eyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{20,}",
    "Groq-Schlüssel": rb"gsk_[A-Za-z0-9]{30,}",
    "KI-Schlüssel": rb"\bsk-[A-Za-z0-9_-]{30,}",
    "Google-Schlüssel": rb"AIza[\w-]{35}",
    "GitHub-Token": rb"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})",
    "privater Schlüssel": rb"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "Tailscale-Adresse": rb"\btail[0-9a-f]{5,}\.ts\.net",
}


def read(rel):
    with open(os.path.join(ROOT, rel), "rb") as f:
        return f.read()


def digest(data):
    # Zeilenenden zählen nicht: Windows und Git speichern sie verschieden
    return hashlib.md5(data.replace(b"\r\n", b"\n")).hexdigest()[:10]


def version():
    return json.loads(read("package.json").decode("utf-8-sig"))["version"]


def notes():
    text = read("CHANGELOG.md").decode("utf-8-sig").replace("\r\n", "\n")
    m = re.search(rf"^## {re.escape(version())}\b[^\n]*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    return m.group(1).strip() if m else ""


def problems(tag=None):
    out = []
    ls = subprocess.run(["git", "ls-files", "-z", "-c", "-o", "--exclude-standard"], cwd=ROOT, capture_output=True, check=True)
    files = [f for f in ls.stdout.decode().split("\0") if f and os.path.isfile(os.path.join(ROOT, f))]
    for rel in files:
        if PRIVATE.match(rel):
            out.append(f"{rel} ist privat und darf nicht ins Repo")
        data = read(rel)
        out += [f"{rel} enthält: {name}" for name, pattern in SECRETS.items() if re.search(pattern, data)]
        if rel.endswith(".js"):
            p = subprocess.run(["node", "--check", os.path.join(ROOT, rel)], capture_output=True, text=True, encoding="utf-8", errors="replace")
            if p.returncode:
                out.append(f"{rel}: {p.stderr.strip()[:400]}")
        if rel.endswith(".py"):
            try:
                compile(data, rel, "exec")
            except SyntaxError as e:
                out.append(f"{rel}: {e}")
    v = version()
    if not re.fullmatch(r"\d+\.\d+\.\d+", v):
        out.append(f"package.json: Version '{v}' ist keine Nummer wie 1.2.3")
    index = read("index.html")
    if f">Version {v}<".encode() not in index:
        out.append(f"index.html zeigt nicht Version {v}")
    if f">HomePlan v{v} ".encode() not in index:
        out.append(f"Fußzeile in index.html zeigt nicht Version {v}")
    for ref, old in re.findall(rb"((?:css|js)/[\w.-]+\.(?:css|js))\?v=([\w-]+)", index):
        rel = ref.decode()
        if not os.path.isfile(os.path.join(ROOT, rel)):
            out.append(f"index.html verweist auf {rel}, die Datei fehlt")
        elif digest(read(rel)) != old.decode():
            out.append(f"index.html: Cache-Version von {rel} ist veraltet")
    if not notes():
        out.append(f"CHANGELOG.md hat keinen Abschnitt für {v}")
    if tag and tag != f"v{v}":
        out.append(f"Tag {tag} passt nicht zu Version {v}")
    return out


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag")
    ap.add_argument("--notes", action="store_true")
    a = ap.parse_args()
    if a.notes:
        print(notes())
        return
    found = problems(a.tag)
    if found:
        sys.exit("FEHLER:\n- " + "\n- ".join(found))
    print(f"Version {version()}: in Ordnung")


if __name__ == "__main__":
    main()
