"""Holt neue, unterschriebene HomePlan-Versionen von GitHub und lädt sie auf den Homey-Webserver.

Läuft dauerhaft in einem Container (einrichten.sh). Von außen ist nichts erreichbar, der Dienst fragt nur selbst nach.
Eine Version wird nur geladen, wenn die Prüfung auf GitHub bestanden ist (dann erst gibt es das Release),
der Tag mit dem Schlüssel aus data/allowed_signers unterschrieben ist und die Nummer höher ist als die letzte.
config.json und local/ fasst der Dienst nie an.

Steuern über leere Dateien in data/:  jetzt = sofort nachsehen,  zurueck = vorherigen Stand wiederherstellen
Einmal von Hand:  python updater.py --einmal
"""
import datetime
import ftplib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

DATA = os.environ.get("HOMEPLAN_DATA", "/data")
EVERY = 300
KEEP = 5
ROOT_FILES = {"index.html", "sw.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"}
ASSET = re.compile(r"^(css|js)/\w[\w.-]*\.(css|js)$")
TAG = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")


class Rejected(Exception):
    """Diese Version wird nie geladen."""


def path(*parts):
    return os.path.join(DATA, *parts)


def log(msg):
    line = f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(line, flush=True)
    old = []
    if os.path.exists(path("log.txt")):
        with open(path("log.txt"), encoding="utf-8") as f:
            old = f.read().splitlines()[-499:]
    with open(path("log.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(old + [line]) + "\n")


def load(name, default):
    try:
        with open(path(name), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def save(name, value):
    with open(path(name + ".neu"), "w", encoding="utf-8") as f:
        json.dump(value, f, indent=2)
    os.replace(path(name + ".neu"), path(name))


def number(tag):
    m = TAG.match(tag or "")
    return tuple(map(int, m.groups())) if m else None


def latest(repo):
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases/latest",
                                 headers={"User-Agent": "homeplan-updater", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)["tag_name"]
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None  # noch kein Release
        raise


def git(*args, check=True):
    env = {"PATH": os.environ["PATH"], "HOME": DATA, "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull}
    p = subprocess.run(["git", "--git-dir", path("repo.git"), *args], capture_output=True, env=env, timeout=120)
    if check and p.returncode:
        raise OSError(f"git {args[0]}: {p.stderr.decode(errors='replace').strip()}")
    return p


def fetch(source, tag):
    if not os.path.isdir(path("repo.git")):
        git("init", "-q", "--bare", path("repo.git"))
    git("fetch", "-q", "--depth", "1", "--no-tags", source, f"+refs/tags/{tag}:refs/tags/{tag}")
    return git("rev-parse", f"refs/tags/{tag}").stdout.decode().strip()


def verified_files(tag):
    ref = f"refs/tags/{tag}"
    if git("cat-file", "-t", ref).stdout.strip() != b"tag":
        raise Rejected("Tag ist nicht unterschrieben")
    head = git("cat-file", "tag", ref).stdout.split(b"\n\n", 1)[0].decode(errors="replace").splitlines()
    # Der Name steht in der Unterschrift: ein alter Tag lässt sich so nicht als neuere Version ausgeben
    if f"tag {tag}" not in head or "type commit" not in head:
        raise Rejected("Name im Tag passt nicht zur Version")
    p = git("-c", "gpg.format=ssh", "-c", f"gpg.ssh.allowedSignersFile={path('allowed_signers')}", "verify-tag", ref, check=False)
    if p.returncode:
        why = p.stderr.decode(errors="replace").strip()
        # Klappt schon die Prüfung selbst nicht, später erneut versuchen statt die Version für immer abzulehnen
        if "No user exists" in why or "cannot run" in why:
            raise OSError(f"Unterschrift nicht prüfbar: {why}")
        raise Rejected(f"keine gültige Unterschrift ({why})")
    if json.loads(git("show", f"{ref}:package.json").stdout.decode("utf-8-sig"))["version"] != tag[1:]:
        raise Rejected("package.json nennt eine andere Version")
    files = {}
    for entry in git("ls-tree", "-r", "-z", ref).stdout.decode().split("\0"):
        if not entry:
            continue
        meta, rel = entry.split("\t", 1)
        mode, _, blob = meta.split(" ")
        if mode in ("100644", "100755") and (rel in ROOT_FILES or ASSET.match(rel)):
            files[rel] = git("cat-file", "blob", blob).stdout
    if "index.html" not in files or "js/dashboard.js" not in files:
        raise Rejected("Version ist unvollständig")
    return files


class Homey:
    def __init__(self, cfg):
        self.base = "/" + cfg.get("remote", "/").strip("/")
        self.ftp = ftplib.FTP()
        self.ftp.connect(cfg["homey"], int(cfg.get("port", 5081)), timeout=20)
        self.ftp.login()
        self.ftp.set_pasv(False)

    def full(self, rel):
        return f"{self.base.rstrip('/')}/{rel}"

    def get(self, rel):
        buf = io.BytesIO()
        try:
            self.ftp.retrbinary("RETR " + self.full(rel), buf.write)
        except ftplib.error_perm:
            return None
        return buf.getvalue()

    def put(self, rel, data):
        cur = ""
        self.ftp.cwd("/")
        for part in filter(None, os.path.dirname(self.full(rel)).split("/")):
            cur += "/" + part
            try:
                self.ftp.cwd(cur)
            except ftplib.error_perm:
                self.ftp.mkd(cur)
                self.ftp.cwd(cur)
        self.ftp.storbinary("STOR " + os.path.basename(rel), io.BytesIO(data))
        if self.get(rel) != data:
            raise OSError(f"{rel} kam nicht richtig an")

    def close(self):
        self.ftp.close()


def last_index(names):
    return sorted(names, key=lambda rel: (rel == "index.html", rel))  # index.html zuletzt, sie verweist auf den Rest


def restore(cfg, folder):
    homey = Homey(cfg)
    try:
        names = [os.path.relpath(os.path.join(d, f), folder).replace(os.sep, "/") for d, _, fs in os.walk(folder) for f in fs]
        for rel in last_index(names):
            with open(os.path.join(folder, *rel.split("/")), "rb") as f:
                homey.put(rel, f.read())
        return len(names)
    finally:
        homey.close()


def deploy(cfg, tag, files):
    homey = Homey(cfg)
    folder = path("backups", f"{datetime.datetime.now():%Y-%m-%d_%H-%M-%S}_vor_{tag}")
    started = False
    try:
        live = {rel: homey.get(rel) for rel in files}
        plan = last_index(rel for rel in files if live[rel] != files[rel])
        if not plan:
            return 0
        for rel in plan:
            if live[rel] is not None:
                target = os.path.join(folder, *rel.split("/"))
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with open(target, "wb") as f:
                    f.write(live[rel])
        started = True
        for rel in plan:
            homey.put(rel, files[rel])
    except Exception:
        homey.close()
        if started and os.path.isdir(folder):
            log("Fehler beim Laden, stelle den alten Stand wieder her")
            restore(cfg, folder)
        raise
    homey.close()
    for old in sorted(os.listdir(path("backups")))[:-KEEP] if os.path.isdir(path("backups")) else []:
        shutil.rmtree(path("backups", old))
    return len(plan)


def check(cfg, state):
    tag = cfg.get("tag") or latest(cfg["repo"])
    if not number(tag) or number(tag) <= (number(state.get("version")) or (0, 0, 0)):
        return
    sha = fetch(cfg.get("source") or f"https://github.com/{cfg['repo']}.git", tag)
    if state.get("rejected") == sha:
        return
    try:
        files = verified_files(tag)
    except Rejected as e:
        state["rejected"] = sha
        save("state.json", state)
        log(f"{tag} ABGELEHNT: {e}")
        return
    log(f"{tag} gefunden, Unterschrift gültig")
    n = deploy(cfg, tag, files)
    state.update(version=tag, at=f"{datetime.datetime.now():%Y-%m-%d %H:%M}")
    save("state.json", state)
    log(f"{tag} ist live ({n} Dateien geändert)")


def back(cfg):
    names = sorted(os.listdir(path("backups"))) if os.path.isdir(path("backups")) else []
    if not names:
        log("Keine Sicherung vorhanden")
        return
    n = restore(cfg, path("backups", names[-1]))
    log(f"Zurückgesetzt auf {names[-1]} ({n} Dateien). Die nächste neue Version wird wieder normal geladen.")


def take(name):
    try:
        os.remove(path(name))
        return True
    except FileNotFoundError:
        return False


def main():
    once = "--einmal" in sys.argv
    log("gestartet")
    due = 0.0
    problem = ""
    while True:
        try:
            cfg = load("einstellungen.json", {})
            if take("zurueck"):
                back(cfg)
            if take("jetzt") or time.monotonic() >= due or once:
                due = time.monotonic() + EVERY
                check(cfg, load("state.json", {}))
                problem = ""
        except Exception as e:  # weiterlaufen, beim nächsten Mal neu versuchen
            if f"{e}" != problem:
                problem = f"{e}"
                log(f"Problem, neuer Versuch folgt: {type(e).__name__}: {e}")
        if once:
            return
        time.sleep(5)


if __name__ == "__main__":
    main()
