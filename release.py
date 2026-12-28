"""Release: homeplan-3d abgleichen und beides nach GitHub pushen. Von dort geht die Version von selbst live:
GitHub prüft sie (.github/workflows/release.yml), der Dienst auf dem Umbrel (umbrel/) lädt sie auf den Homey.

  python release.py --dry-run      nur zeigen, was passieren würde
  python release.py                Release mit Rückfrage
  python release.py -m "Text"      eigene Commit-Nachricht
  python release.py --yes          ohne Rückfrage
  python release.py --no-github    nur Homey und Abgleich
  python release.py --no-homey     nur Abgleich und GitHub
  python release.py --direkt       alles selbst auf den Homey laden (falls GitHub oder der Umbrel ausfällt)
  python release.py --force        auch hochladen, wenn der Server fremde Änderungen hat

Privates (config.json, local/) lädt dieses Skript immer selbst hoch, es kommt nie auf GitHub.
Für eine neue Live-Version muss die Nummer in package.json höher sein. Der Tag wird mit SIGN_KEY unterschrieben.
Überschriebene Serverdateien liegen danach in .release/backups/.
"""
import argparse
import datetime
import ftplib
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import time

import check
import deploy

ROOT = os.path.dirname(os.path.abspath(__file__))
P3D = os.environ.get("HOMEPLAN_3D_DIR", os.path.join(os.path.dirname(ROOT), "homeplan-3d"))
STATE_DIR = os.path.join(ROOT, ".release")
STATE = os.path.join(STATE_DIR, "state.json")
PORT = int(os.environ.get("HOMEY_FTP_PORT", "5081"))
REMOTE = "/" + os.environ.get("HOMEY_REMOTE_DIR", "").strip("/")  # live ist das Hauptverzeichnis

# Nur Versionen mit dieser Unterschrift lädt der Umbrel auf den Homey
SIGN_KEY = os.environ.get("HOMEPLAN_SIGN_KEY", os.path.join(os.path.expanduser("~"), ".ssh", "homeplan_sign"))

# Dateien, die dashboard.js beim Öffnen der 3D-Ansicht mit der Konstante v nachlädt
LAZY_3D = [
    "js/i18n.js", "js/scene-core.js", "js/devices-3d.js", "js/ha-connector.js",
    "js/homey-api.js", "js/animations-fpv.js", "js/house-editor.js", "local/custom.js",
]


def stop(msg):
    sys.exit(f"\nABBRUCH: {msg}")


def step(msg):
    print(f"\n== {msg}")


def md5(data):
    return hashlib.md5(data).hexdigest()


def read(root, rel):
    with open(os.path.join(root, rel), "rb") as f:
        return f.read()


def write(root, rel, data):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)


def run(args, cwd=ROOT, check=True):
    p = subprocess.run(args, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and p.returncode:
        stop(f"{' '.join(args)}\n{p.stdout}{p.stderr}")
    return p


def git(repo, *args, check=True):
    return run(["git", *args], repo, check)


def app_version(repo):
    return json.loads(read(repo, "package.json").decode("utf-8-sig"))["version"]


def versioned():
    """Cache-Versionen aus dem Dateiinhalt ableiten; gibt die geänderten Dateien zurück."""
    dash_old = read(ROOT, "js/dashboard.js")
    ver3d = check.digest(b"".join(read(ROOT, rel) for rel in LAZY_3D))
    dash, n = re.subn(rb"const v = '[\w-]+';", f"const v = '{ver3d}';".encode(), dash_old)
    if n != 1:
        stop(f"Versionskonstante v in js/dashboard.js {n}x statt 1x gefunden.")

    index_old = read(ROOT, "index.html")

    def ref(m):
        rel = m.group(1).decode()
        data = dash if rel == "js/dashboard.js" else read(ROOT, rel)
        return f"{rel}?v={check.digest(data)}".encode()

    index_new, n = re.subn(rb"(id=\"hp-version\"[^>]*>Version )[\d.]+", rb"\g<1>" + app_version(ROOT).encode(), index_old)
    if n != 1:
        stop(f"Versionsanzeige hp-version in index.html {n}x statt 1x gefunden.")
    index_new, n = re.subn(rb"(class=\"footer\">HomePlan v)[\d.]+", rb"\g<1>" + app_version(ROOT).encode(), index_new)
    if n != 1:
        stop(f"Versionsanzeige in der Fußzeile von index.html {n}x statt 1x gefunden.")
    index = re.sub(rb"((?:css|js|local)/[\w.-]+\.(?:css|js))\?v=[\w-]+", ref, index_new)
    out = {"js/dashboard.js": (dash_old, dash), "index.html": (index_old, index)}
    return {rel: new for rel, (old, new) in out.items() if old != new}


def pending_files(repo):
    out = git(repo, "ls-files", "-z", "-m", "-o", "-d", "--exclude-standard").stdout
    staged = git(repo, "diff", "--cached", "--name-only", "-z").stdout
    return sorted({f for f in (out + staged).split("\0") if f})


def secrets():
    found = set()

    def walk(value, key=""):
        if isinstance(value, dict):
            for k, v in value.items():
                walk(v, k)
        elif isinstance(value, list):
            for v in value:
                walk(v, key)
        elif isinstance(value, str) and len(value) >= 12 and re.search(r"token|key|secret|passw", key, re.I):
            found.add(value.encode())

    for root in (ROOT, P3D):
        walk(json.loads(read(root, "config.json").decode("utf-8-sig")))
    return found


def check_code(roots):
    for root in roots:
        for folder in ("js", "local"):
            for name in sorted(os.listdir(os.path.join(root, folder))):
                if name.endswith(".js"):
                    run(["node", "--check", os.path.join(root, folder, name)])
        run(["node", "--check", os.path.join(root, "server.js")])


def check_repo(repo):
    name = os.path.basename(repo)
    for rel in ("config.json", "local/custom.js", "local/wohnung-daniel.js"):
        if git(repo, "check-ignore", "-q", "--no-index", rel, check=False).returncode:
            stop(f"{name}: {rel} ist nicht mehr in .gitignore und könnte veröffentlicht werden.")
        if git(repo, "ls-files", rel).stdout.strip():
            stop(f"{name}: {rel} wird von Git verfolgt und würde veröffentlicht.")
    branch = git(repo, "branch", "--show-current").stdout.strip()
    if branch != "main":
        stop(f"{name}: aktueller Branch ist '{branch}', erwartet 'main'.")
    git(repo, "fetch", "origin", "main")
    if git(repo, "rev-list", "--count", "HEAD..origin/main").stdout.strip() != "0":
        stop(f"{name}: auf GitHub liegen neuere Commits. Erst 'git pull' ausführen.")


def check_secrets(repo):
    """Sucht Tokens im Arbeitsstand und in noch nicht gepushten Commits."""
    values = secrets()
    files = git(repo, "ls-files", "-z", "-c", "-o", "--exclude-standard").stdout.split("\0")
    for rel in filter(None, files):
        if os.path.isfile(os.path.join(repo, rel)):
            data = read(repo, rel)
            if any(v in data for v in values):
                stop(f"{os.path.basename(repo)}/{rel} enthält ein Token aus config.json.")
    unpushed = git(repo, "log", "-p", "--format=", "origin/main..HEAD").stdout.encode()
    if any(v in unpushed for v in values):
        stop(f"{os.path.basename(repo)}: ein noch nicht gepushter Commit enthält ein Token.")


def remote_path(rel):
    return f"{REMOTE.rstrip('/')}/{rel}"


def connect():
    cfg = json.loads(read(ROOT, "config.json").decode("utf-8-sig"))
    host = os.environ.get("HOMEY_HOST") or cfg.get("connections", {}).get("homey", {}).get("ip") or cfg.get("ip")
    if not host:
        stop("Keine Homey-IP in config.json gefunden.")
    try:
        ftp = ftplib.FTP()
        ftp.connect(host, PORT, timeout=10)
        ftp.login()
        ftp.set_pasv(False)
        return ftp
    except (OSError, ftplib.Error) as e:
        stop(f"Homey-Webserver nicht erreichbar: {e}")


def download(ftp, rel):
    buf = io.BytesIO()
    try:
        ftp.retrbinary("RETR " + remote_path(rel), buf.write)
    except ftplib.error_perm:
        return None
    return buf.getvalue()


def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def upload(ftp, plan, live, state):
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    # index.html zuletzt: sie verweist auf die neuen Versionen
    order = sorted(plan, key=lambda rel: (rel == "index.html", rel))
    for rel in order:
        if live[rel] is not None:
            write(os.path.join(STATE_DIR, "backups", stamp), rel, live[rel])
    for rel in order:
        deploy.ensure_dir(ftp, os.path.dirname(remote_path(rel)))
        ftp.storbinary("STOR " + os.path.basename(rel), io.BytesIO(plan[rel]))
        if download(ftp, rel) != plan[rel]:
            stop(f"{rel} kam nicht korrekt an. Sicherung: .release/backups/{stamp}")
        state[rel] = md5(plan[rel])
        write(STATE_DIR, "state.json", json.dumps(state, indent=2).encode())
        print(f"  hochgeladen und geprüft: {rel}")


def publish(repo, message):
    name = os.path.basename(repo)
    if pending_files(repo):
        git(repo, "add", "-A")
        if git(repo, "diff", "--cached", "--quiet", check=False).returncode:
            git(repo, "commit", "-m", message)
    ahead = git(repo, "rev-list", "--count", "origin/main..HEAD").stdout.strip()
    if ahead == "0":
        print(f"  {name}: nichts zu pushen")
    else:
        git(repo, "push", "origin", "main")
        print(f"  {name}: {ahead} Commit(s) gepusht")
    # Neue Versionsnummer in package.json = neuer Tag
    tag = f"v{app_version(repo)}"
    if not git(repo, "ls-remote", "--tags", "origin", f"refs/tags/{tag}").stdout.strip():
        if git(repo, "rev-parse", "-q", "--verify", f"refs/tags/{tag}", check=False).returncode:
            git(repo, "-c", "gpg.format=ssh", "-c", f"user.signingkey={SIGN_KEY}", "tag", "-s", tag, "-m", f"{name} {tag}")
        git(repo, "push", "origin", tag)
        print(f"  {name}: Version {tag} markiert")


def private(rel):
    return rel == "config.json" or rel.startswith("local/")


def needs_new_version(versions):
    """Geänderte Live-Dateien, obwohl es die Versionsnummer auf GitHub schon gibt."""
    tag = f"v{app_version(ROOT)}"
    if not git(ROOT, "ls-remote", "--tags", "origin", f"refs/tags/{tag}").stdout.strip():
        return []
    git(ROOT, "fetch", "origin", "tag", tag, check=False)
    changed = set(git(ROOT, "diff", "--name-only", "-z", tag).stdout.split("\0")) | set(pending_files(ROOT)) | set(versions)
    return sorted(changed & {rel for rel in deploy.collect_files(ROOT) if not private(rel)})


def wait_live():
    want = read(ROOT, "index.html").replace(b"\r\n", b"\n")
    end = time.time() + 900
    while time.time() < end:
        ftp = connect()
        now = download(ftp, "index.html") or b""
        ftp.close()
        if now.replace(b"\r\n", b"\n") == want:
            print(f"  Version {app_version(ROOT)} ist live.")
            return
        time.sleep(20)
    stop("Die neue Version ist nach 15 Minuten noch nicht live. Prüfung auf GitHub (Actions) und data/log.txt auf dem Umbrel ansehen.")


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Release für homeplan und homeplan-3d")
    ap.add_argument("-m", "--message", default=f"Release {datetime.datetime.now():%Y-%m-%d %H:%M}")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--yes", action="store_true")
    ap.add_argument("--no-homey", action="store_true")
    ap.add_argument("--no-github", action="store_true")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--direkt", action="store_true")
    a = ap.parse_args()
    repos = [ROOT, P3D]

    step("Prüfen")
    check_code(repos)
    if not a.no_github:
        for repo in repos:
            check_repo(repo)
            check_secrets(repo)
    if not a.no_github and not os.path.isfile(SIGN_KEY):
        stop(f"Schlüssel zum Unterschreiben fehlt: {SIGN_KEY}")
    sync = [sys.executable, "-X", "utf8", os.path.join(ROOT, "sync-3d.py")]
    sync_plan = run(sync + ["--check"]).stdout.strip()
    versions = versioned()
    if not a.no_github:
        same = needs_new_version(versions)
        if same:
            stop(f"Version {app_version(ROOT)} gibt es schon. Nummer in package.json erhöhen und CHANGELOG.md ergänzen. Geändert: " + ", ".join(same))
        if not check.notes():
            stop(f"CHANGELOG.md hat keinen Abschnitt für {app_version(ROOT)}.")
    print("  in Ordnung")

    plan, live, ftp, state = {}, {}, None, load_state()
    if not a.no_homey:
        step("Mit dem Homey-Webserver vergleichen")
        ftp = connect()
        foreign = []
        for rel in deploy.collect_files(ROOT):
            if not a.direkt and not private(rel):
                continue
            local = versions.get(rel) or read(ROOT, rel)
            live[rel] = download(ftp, rel)
            if live[rel] == local:
                state[rel] = md5(local)
                continue
            plan[rel] = local
            if live[rel] is not None and rel in state and state[rel] != md5(live[rel]):
                foreign.append(rel)
        ftp.close()
        if foreign and not a.force:
            stop("Auf dem Server wurden Dateien außerhalb dieses Skripts geändert: "
                 + ", ".join(foreign) + "\nErst prüfen, dann bei Bedarf mit --force wiederholen.")

    step("Geplant")
    print("  Cache-Versionen: " + (", ".join(versions) or "aktuell"))
    print("  homeplan-3d: " + sync_plan.replace("\n", "\n               "))
    if not a.no_homey:
        print(f"  Direkt auf den Homey ({REMOTE}): " + (", ".join(plan) or "nichts"))
    if not a.no_github:
        for repo in repos:
            extra = list(versions) if repo == ROOT else []
            names = sorted(set(pending_files(repo)) | set(extra))
            print(f"  GitHub {os.path.basename(repo)}: " + (", ".join(names) or "keine neuen Änderungen"))
        print(f"  Commit-Nachricht: {a.message}")
    if a.dry_run:
        print("\nProbelauf: nichts geändert.")
        return
    if not a.yes and input("\nJetzt veröffentlichen? [j/N] ").strip().lower() not in ("j", "ja", "y", "yes"):
        print("Abgebrochen, nichts geändert.")
        return

    step("Dateien aktualisieren")
    for rel, data in versions.items():
        write(ROOT, rel, data)
    print("  " + run(sync).stdout.strip().replace("\n", "\n  "))
    check_code(repos)
    if not a.no_github:
        for repo in repos:
            check_secrets(repo)
        found = check.problems()
        if found:
            stop("- " + "\n- ".join(found))

    if not a.no_homey:
        step("Auf den Homey laden")
        if plan:
            ftp = connect()
            upload(ftp, plan, live, state)
            ftp.close()
        else:
            write(STATE_DIR, "state.json", json.dumps(state, indent=2).encode())
            print("  bereits aktuell")

    if not a.no_github:
        step("Nach GitHub pushen")
        for repo in repos:
            publish(repo, a.message)
        if not a.no_homey:
            step("Warten, bis die Version live ist")
            wait_live()
    print("\nRelease fertig.")


if __name__ == "__main__":
    main()
