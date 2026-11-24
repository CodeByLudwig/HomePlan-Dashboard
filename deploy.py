import ftplib
import os

HOST = os.environ.get("HOMEY_HOST", "192.168.1.100")
PORT = int(os.environ.get("HOMEY_FTP_PORT", "5081"))
REMOTE_DIR = os.environ.get("HOMEY_REMOTE_DIR", "/homeplan").rstrip("/") or "/"

ROOT_FILES = [
    "index.html",
    "sw.js",
    "manifest.webmanifest",
    "icon.svg",
    "icon-192.png",
    "icon-512.png",
    "config.json",
]

ASSET_DIRS = [
    "css",
    "js",
    "local",
]


def collect_files(root):
    files = []
    for name in ROOT_FILES:
        if os.path.isfile(os.path.join(root, name)):
            files.append(name)

    for folder in ASSET_DIRS:
        dir_path = os.path.join(root, folder)
        if not os.path.isdir(dir_path):
            continue
        for entry in sorted(os.listdir(dir_path)):
            if entry.startswith("."):
                continue
            full = os.path.join(dir_path, entry)
            if os.path.isfile(full):
                files.append(f"{folder}/{entry}")
    return files


def ensure_dir(ftp, path):
    parts = [p for p in path.split("/") if p]
    if not parts:
        ftp.cwd("/")
        return
    cur = ""
    for p in parts:
        cur += "/" + p
        try:
            ftp.cwd(cur)
        except ftplib.error_perm:
            ftp.mkd(cur)
            ftp.cwd(cur)


def main():
    root = os.path.dirname(os.path.abspath(__file__))
    files = collect_files(root)

    ftp = ftplib.FTP()
    ftp.connect(HOST, PORT, timeout=10)
    ftp.login()
    ftp.set_pasv(False)

    for rel in files:
        local_path = os.path.join(root, rel.replace("/", os.sep))
        sub = os.path.dirname(rel)
        if REMOTE_DIR == "/":
            target_dir = f"/{sub}" if sub else "/"
        else:
            target_dir = f"{REMOTE_DIR}/{sub}" if sub else REMOTE_DIR
        ensure_dir(ftp, target_dir)
        fname = os.path.basename(rel)
        with open(local_path, "rb") as f:
            ftp.storbinary(f"STOR {fname}", f)
        print(f"Uploaded {rel} ({os.path.getsize(local_path)} bytes)")

    ftp.quit()
    print("Deploy abgeschlossen.")


if __name__ == "__main__":
    main()
