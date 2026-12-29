"""Astro-Sammler: holt Bilder und Messwerte direkt aus N.I.N.A. und hebt sie für das Dashboard auf.

N.I.N.A. (Plugin "Advanced API") -> dieses Programm -> HomePlan. Läuft auf einem Gerät, das immer an ist.
Braucht nur Python 3.11+, keine Zusatzpakete.

  python sammler.py                 sammeln und bereitstellen
  python sammler.py import          einmalig alte Nächte aus InfluxDB holen (Lese-Schlüssel in INFLUX_TOKEN)

Einstellungen: daten/sammler.json, siehe sammler.example.json.
"""
import concurrent.futures
import csv
import hashlib
import io
import json
import os
import re
import shutil
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DATA = os.environ.get("DATEN") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "daten")
with open(os.path.join(DATA, "sammler.json"), encoding="utf-8") as f:
    CFG = json.load(f)
PICS = os.path.join(DATA, "bilder")
os.makedirs(PICS, exist_ok=True)
FOTOS = os.path.join(DATA, "fotos")  # fertig bearbeitete Fotos, werden nie von selbst gelöscht
os.makedirs(FOTOS, exist_ok=True)
HIMMEL = os.path.join(DATA, "himmel")
os.makedirs(HIMMEL, exist_ok=True)
SICHT = os.path.join(DATA, "sicht.json")
DAY = 86400
EVERY = float(CFG.get("takt", 30))  # Messwerte; nach neuen Bildern wird alle LOOK Sekunden gesehen
LOOK = min(5.0, EVERY)
MAX_BYTES = float(CFG.get("max_gb", 10)) * 1e9
LOCK = threading.Lock()

DB = sqlite3.connect(os.path.join(DATA, "astro.db"), check_same_thread=False)
DB.executescript("""
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS bilder(id INTEGER PRIMARY KEY, schluessel TEXT UNIQUE, zeit REAL, nacht INTEGER, ziel TEXT, filter TEXT, sekunden REAL, hfr REAL, sterne INTEGER, datei TEXT);
CREATE INDEX IF NOT EXISTS bilder_nacht ON bilder(nacht);
CREATE TABLE IF NOT EXISTS werte(name TEXT, zeit REAL, nacht INTEGER, wert REAL, PRIMARY KEY(name, zeit)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS werte_nacht ON werte(nacht);
CREATE TABLE IF NOT EXISTS ereignisse(zeit REAL, nacht INTEGER, name TEXT, PRIMARY KEY(zeit, name)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS stapel(ziel TEXT, filter TEXT, zeit REAL, datei TEXT, PRIMARY KEY(ziel, filter)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fotos(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, info TEXT, zeit REAL, b INTEGER, h INTEGER, ra REAL, dec REAL, grad REAL, dreh REAL, spiegel INTEGER);
""")

if "rms" not in [r[1] for r in DB.execute("PRAGMA table_info(bilder)")]:
    DB.execute("ALTER TABLE bilder ADD COLUMN rms REAL")
    DB.commit()


def night(ts):
    """Eine Nacht geht von 11 bis 11 Uhr UTC, also von Mittag bis Mittag."""
    return int((ts - 39600) // DAY * DAY + 39600)


def rows(sql, args=()):
    with LOCK:
        return DB.execute(sql, args).fetchall()


def write(sql, many):
    with LOCK, DB:
        DB.executemany(sql, many)


def number(v):
    try:
        v = float(v)
        return v if v == v and abs(v) < 1e12 else None
    except (TypeError, ValueError):
        return None


def stamp(text):
    try:
        d = datetime.fromisoformat(re.sub(r"(\.\d{6})\d+", r"\1", str(text)).replace("Z", "+00:00"))
        return d.timestamp()  # ohne Zeitzone gilt die Ortszeit des Geräts
    except ValueError:
        return time.time()


# ── N.I.N.A. ────────────────────────────────────────────────────────────────
class Nina:
    host = ""
    searched = 0

    def get(self, path, query=None, timeout=8, host=None):
        q = f"?{urllib.parse.urlencode(query)}" if query else ""
        with urllib.request.urlopen(f"http://{host or self.host}/v2/api{path}{q}", timeout=timeout) as r:
            return r.read(), r.headers.get("Content-Type", "")

    def json(self, path, query=None, timeout=8, host=None):
        d = json.loads(self.get(path, query, timeout, host)[0])
        if not d.get("Success"):
            raise ValueError(d.get("Error"))
        return d["Response"]

    def test(self, host, timeout=2.0):
        try:
            return host if self.json("/version", timeout=timeout, host=host) else ""
        except Exception:
            return ""

    def find(self):
        """Erst die bekannte Adresse, dann alle zehn Minuten das eigene Heimnetz."""
        known = [self.host, CFG.get("nina", "")]
        for h in dict.fromkeys(h for h in known if h):
            if self.test(h):
                self.host = h
                return True
        net = CFG.get("heimnetz")
        if net and time.time() - self.searched > 600:
            self.searched = time.time()
            with concurrent.futures.ThreadPoolExecutor(32) as pool:
                hit = next(filter(None, pool.map(lambda i: self.test(f"{net}.{i}:1888", 1.0), range(1, 255))), "")
            if hit:
                print("N.I.N.A. gefunden:", hit, flush=True)
                self.host = hit
                return True
        return False


NINA = Nina()
NINA.host = CFG.get("nina", "")
STATE = {"online": False, "gesehen": 0.0}
GRACE = 45  # erst nach so vielen Sekunden ohne Antwort gilt N.I.N.A. als aus


def samples():
    def info(kind):
        try:
            d = NINA.json(f"/equipment/{kind}/info")
            return d if d.get("Connected") else {}
        except Exception:
            return {}

    cam, mount, guide, focus, wx = (info(k) for k in ("camera", "mount", "guider", "focuser", "weather"))
    rms = guide.get("RMSError") or {}
    arc = lambda k: (rms.get(k) or {}).get("Arcseconds") or None  # 0 heißt: führt gerade nicht nach
    out = {
        "rms": arc("Total"), "rms_ra": arc("RA"), "rms_dec": arc("Dec"),
        "kamera": cam.get("Temperature"), "kuehlung": cam.get("CoolerPower"),
        "hoehe": mount.get("Altitude"), "fokus_temp": focus.get("Temperature"), "fokus": focus.get("Position"),
        "aussen": wx.get("Temperature"), "taupunkt": wx.get("DewPoint"), "feuchte": wx.get("Humidity"),
        "wolken": wx.get("CloudCover"), "wind": wx.get("WindSpeed"), "boeen": wx.get("WindGust"),
    }
    now = time.time()
    write("INSERT OR REPLACE INTO werte VALUES(?,?,?,?)", [(k, now, night(now), v) for k, v in ((k, number(v)) for k, v in out.items()) if v is not None])


def save(name, data, folder=PICS):
    """Nur echte JPEG speichern, und erst wenn sie ganz da sind."""
    if not data.startswith(b"\xff\xd8"):
        raise ValueError("kein Bild")
    tmp = os.path.join(folder, name + ".neu")
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, os.path.join(folder, name))


def rms_of(text):
    """Aus 'Tot: 0.60 (0.62")' die Bogensekunden; 0 heißt, dass nicht nachgeführt wurde."""
    m = re.search(r"\(([\d.,]+)", str(text or ""))
    return (number(m[1].replace(",", ".")) or None) if m else None


def guider():
    """Merkt sich, wann der Leitstern oder der ganze Guider wegbricht und wann es weitergeht."""
    d = NINA.json("/equipment/guider/info")
    now = "weg" if not d.get("Connected") else "stern" if d.get("State") == "LostLock" else "gut" if d.get("State") == "Guiding" else "steht"
    was = STATE.get("guider")
    STATE["guider"] = now
    name = {("gut", "stern"): "STERN-VERLOREN", ("stern", "gut"): "STERN-WIEDER-DA", ("gut", "weg"): "GUIDER-WEG", ("stern", "weg"): "GUIDER-WEG"}.get((was, now))
    if name:
        write("INSERT OR IGNORE INTO ereignisse VALUES(?,?,?)", [(time.time(), night(time.time()), name)])


def images():
    done = {r[0] for r in rows("SELECT schluessel FROM bilder WHERE datei IS NOT NULL OR zeit < ?", (time.time() - 2 * DAY,))}
    for i, e in enumerate(NINA.json("/image-history", {"all": "true"}, 20) or []):
        if e.get("ImageType") not in ("LIGHT", "SNAPSHOT"):
            continue
        key = f"{e.get('Date')}|{e.get('Filename')}"
        if key in done:
            continue
        ts = stamp(e.get("Date"))
        name = hashlib.sha1(key.encode()).hexdigest()[:16] + ".jpg"
        write("INSERT OR IGNORE INTO bilder(schluessel,zeit,nacht,ziel,filter,sekunden,hfr,sterne,rms) VALUES(?,?,?,?,?,?,?,?,?)",
              [(key, ts, night(ts), e.get("TargetName") or "", e.get("Filter") or "", number(e.get("ExposureTime")), number(e.get("HFR")), number(e.get("Stars")), rms_of(e.get("RmsText")))])
        try:
            q = {"stream": "true", "resize": "true", "autoPrepare": "true", "quality": 88}
            save(name, NINA.get(f"/image/{i}", {**q, "size": "2000x1333"}, 60)[0])
            save("k_" + name, NINA.get(f"/image/{i}", {**q, "size": "360x240"}, 60)[0])
            write("UPDATE bilder SET datei=? WHERE schluessel=?", [(name, key)])
        except Exception as x:
            print("Bild kommt beim nächsten Mal:", x, flush=True)
            return


def stacks():
    for s in NINA.json("/livestack/image/available") or []:
        target, flt = str(s.get("Target")), str(s.get("Filter"))
        name = "s_" + hashlib.sha1(f"{target}|{flt}".encode()).hexdigest()[:16] + ".jpg"
        path = "/livestack/image/" + urllib.parse.quote(target, safe="") + "/" + urllib.parse.quote(flt, safe="")
        try:
            data = NINA.get(path, {"stream": "true", "resize": "true", "size": "2000x1333", "quality": 90}, 60)[0]
        except Exception as e:  # ein Filter ohne Bild darf die anderen nicht aufhalten
            print("Stapel fehlt:", target, flt, e)
            continue
        old = os.path.join(PICS, name)
        if os.path.isfile(old) and open(old, "rb").read() == data:
            continue
        save(name, data)
        write("INSERT OR REPLACE INTO stapel VALUES(?,?,?,?)", [(target, flt, time.time(), name)])


KEEP = re.compile(r"^(SEQUENCE|AUTOFOCUS-FINISHED|ERROR|MOUNT-(PARKED|UNPARKED|AFTER-FLIP)|SAFETY-CHANGED|GUIDER-(START|STOP)|CAMERA-DOWNLOAD|DOME-SHUTTER)")


def events():
    out = [(stamp(e.get("Time")), str(e.get("Event"))) for e in NINA.json("/event-history") or [] if KEEP.match(str(e.get("Event")))]
    write("INSERT OR IGNORE INTO ereignisse VALUES(?,?,?)", [(ts, night(ts), n) for ts, n in out])


def tidy():
    """Wird es zu viel, gehen die ältesten großen Bilder zuerst. Messwerte und kleine Bilder bleiben."""
    size = sum(e.stat().st_size for e in os.scandir(PICS))
    for i, name in rows("SELECT id, datei FROM bilder WHERE datei IS NOT NULL ORDER BY zeit"):
        if size <= MAX_BYTES:
            break
        path = os.path.join(PICS, name)
        if os.path.isfile(path):
            size -= os.path.getsize(path)
            os.remove(path)


def collect():
    due = {images: LOOK, guider: LOOK, samples: EVERY, events: EVERY, stacks: EVERY * 4, tidy: 3600}
    last = dict.fromkeys(due, 0.0)
    own = os.path.getmtime(__file__)
    while True:
        began = time.time()
        if NINA.host and NINA.test(NINA.host, 5):
            if not STATE["online"]:
                print("N.I.N.A. ist da:", NINA.host, flush=True)
            STATE.update(online=True, gesehen=time.time())
        elif time.time() - STATE["gesehen"] > GRACE:
            if STATE["online"]:
                print("N.I.N.A. antwortet nicht mehr", flush=True)
            STATE["online"] = False
            if NINA.find():
                STATE.update(online=True, gesehen=time.time())
        if STATE["online"]:
            for job, every in due.items():
                if time.time() - last[job] < every - .5:
                    continue
                last[job] = time.time()
                try:
                    job()
                except Exception as x:
                    print(job.__name__, "ging nicht:", x, flush=True)
        if os.path.getmtime(__file__) != own:
            print("Neue Version, starte neu", flush=True)
            os._exit(0)  # Docker startet den Container mit der neuen Datei wieder
        time.sleep(max(1, LOOK - (time.time() - began)))


# ── Bereitstellen ───────────────────────────────────────────────────────────
READ = re.compile(r"^/(version|image-history|image/\d+|sequence/state|equipment/(mount|camera|guider)/info|equipment/guider/graph)$")
ACT = re.compile(r"^/(application/switch-tab|framing/set-coordinates|sequence/(set-target|start|stop)|equipment/mount/(slew|slew/stop|unpark))$")


def nights():
    out = {}
    for n, target, count, sec, pic in rows("SELECT nacht, ziel, COUNT(*), SUM(sekunden), MAX(CASE WHEN datei IS NOT NULL THEN id END) FROM bilder GROUP BY nacht, ziel"):
        o = out.setdefault(n, {"nacht": n, "bilder": 0, "sekunden": 0, "ziele": [], "bild": None})
        o["bilder"] += count
        o["sekunden"] += sec or 0
        o["bild"] = max(o["bild"] or 0, pic or 0) or None
        if target:
            o["ziele"].append(target)
    return sorted(out.values(), key=lambda o: -o["nacht"])


def one(n):
    werte = {}
    for name, ts, v in rows("SELECT name, CAST(zeit/120 AS INTEGER)*120, AVG(wert) FROM werte WHERE nacht=? GROUP BY 1, 2 ORDER BY 2", (n,)):
        werte.setdefault(name, []).append([ts, round(v, 3)])
    pics = [dict(zip(("id", "zeit", "ziel", "filter", "sekunden", "hfr", "sterne", "rms", "bild"), r)) for r in
            rows("SELECT id, zeit, ziel, filter, sekunden, hfr, sterne, rms, datei IS NOT NULL FROM bilder WHERE nacht=? ORDER BY zeit", (n,))]
    return {"werte": werte, "bilder": pics, "ereignisse": rows("SELECT zeit, name FROM ereignisse WHERE nacht=? ORDER BY zeit DESC LIMIT 80", (n,))}


# ── Fertige Fotos ───────────────────────────────────────────────────────────
# ra, dec = Bildmitte (J2000, Grad), grad = Bildbreite in Grad, dreh = Richtung von "oben" im Bild (0 = Norden, 90 = Osten)
FIELDS = {"ra": (0, 360), "dec": (-90, 90), "grad": (0.02, 60), "dreh": (-360, 360), "spiegel": (0, 1)}
SPALTEN = ("id", "name", "info", "zeit", "b", "h", "ra", "dec", "grad", "dreh", "spiegel")


def foto_fields(d):
    out = {k: str(d[k]).strip()[:200] for k in ("name", "info") if k in d}
    for k, (lo, hi) in FIELDS.items():
        if k in d:
            v = number(d[k])
            if v is None or not lo <= v <= hi:
                raise ValueError(k)
            out[k] = v
    return out


def foto_new(d, data):
    b, h = int(d["b"]), int(d["h"])
    if not (100 <= b <= 20000 and 100 <= h <= 20000):
        raise ValueError("Größe")
    f = {"name": "Foto", "info": "", **foto_fields(d), "zeit": time.time(), "b": b, "h": h}
    if not data.startswith(b"\xff\xd8"):
        raise ValueError("kein JPEG")
    with LOCK, DB:
        n = DB.execute(f"INSERT INTO fotos({','.join(f)}) VALUES({','.join('?' * len(f))})", list(f.values())).lastrowid
    save(f"{n}.jpg", data, FOTOS)
    return n


class Web(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 30

    def log_message(self, *_):
        pass

    def send(self, code, body, kind="application/json", cache="no-store"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Vary", "Origin")
        origin = self.headers.get("Origin")
        if origin in CFG.get("dashboards", []):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "X-HomePlan, Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send(204, b"")

    def do_POST(self):
        try:
            self.change()
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except (KeyError, ValueError, TypeError) as x:
            self.send(400, {"Success": False, "Error": f"ungültig: {x}"})
        except Exception as x:
            print("Ändern ging nicht:", x, flush=True)
            self.send(500, {"Success": False, "Error": "Sammler"})

    def change(self):
        """Fotos anlegen, ändern, löschen. Der Kopf X-HomePlan hält fremde Webseiten draußen."""
        size = int(self.headers.get("Content-Length") or 0)
        if self.headers.get("X-HomePlan") != "1" or not 0 <= size <= 30_000_000:
            self.close_connection = True
            return self.send(403 if size <= 30_000_000 else 413, {"Success": False, "Error": "nicht erlaubt"})
        body = self.rfile.read(size)
        url = urllib.parse.urlsplit(self.path)
        path = url.path.removeprefix("/astro")
        if path == "/sicht":  # freie Sicht am Standort, für alle Geräte gleich
            d = json.loads(body)
            v = {"min": max(5, min(60, int(d["min"]))), "zu": sorted({int(x) for x in d["zu"] if 0 <= int(x) <= 7})}
            with open(SICHT, "w", encoding="utf-8") as f:
                json.dump(v, f)
            return self.send(200, v)
        if path == "/foto":
            return self.send(200, {"id": foto_new(dict(urllib.parse.parse_qsl(url.query)), body)})
        m = re.fullmatch(r"/foto/(\d{1,9})(/klein|/weg)?", path)
        if not m or not rows("SELECT 1 FROM fotos WHERE id=?", (int(m[1]),)):
            return self.send(404, {"Success": False, "Error": "unbekannt"})
        n = int(m[1])
        if m[2] == "/klein":
            save(f"k_{n}.jpg", body, FOTOS)
        elif m[2] == "/weg":
            write("DELETE FROM fotos WHERE id=?", [(n,)])
            for name in (f"{n}.jpg", f"k_{n}.jpg"):
                if os.path.isfile(os.path.join(FOTOS, name)):
                    os.remove(os.path.join(FOTOS, name))
        else:
            f = foto_fields(json.loads(body))
            if f:
                write(f"UPDATE fotos SET {','.join(k + '=?' for k in f)} WHERE id=?", [(*f.values(), n)])
        return self.send(200, {"id": n})

    def do_GET(self):
        try:
            self.route()
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except Exception as x:
            print("Anfrage ging nicht:", x, flush=True)
            self.send(500, {"Success": False, "Error": "Sammler"})

    def route(self):
        url = urllib.parse.urlsplit(self.path)
        path = url.path.removeprefix("/astro")
        if path == "/naechte":
            return self.send(200, {"online": STATE["online"], "stand": rows("SELECT COUNT(*), COUNT(datei), MAX(id), (SELECT COUNT(*) FROM ereignisse) FROM bilder")[0], "naechte": nights(), "stapel": [dict(zip(("ziel", "filter", "zeit"), r)) for r in rows("SELECT ziel, filter, zeit FROM stapel ORDER BY zeit DESC")]})
        if m := re.fullmatch(r"/nacht/(\d{9,11})", path):
            return self.send(200, one(int(m[1])))
        if m := re.fullmatch(r"/bild/(\d+)(/klein)?", path):
            r = rows("SELECT datei FROM bilder WHERE id=?", (int(m[1]),))
            name = r and r[0][0]
            big = name and os.path.join(PICS, name)
            small = name and os.path.join(PICS, "k_" + name)
            return self.file(small if m[2] or (big and not os.path.isfile(big)) else big, "max-age=31536000, immutable")
        if path == "/stapel":
            q = dict(urllib.parse.parse_qsl(url.query))
            r = rows("SELECT datei FROM stapel WHERE ziel=? AND filter=?", (q.get("ziel", ""), q.get("filter", "")))
            return self.file(r and os.path.join(PICS, r[0][0]), "no-cache")
        if path == "/himmel":  # Vorschaubild aus der Himmelsdurchmusterung DSS2, einmal geholt und dann aufgehoben
            q = dict(urllib.parse.parse_qsl(url.query))
            try:
                ra, dec, grad, b = float(q["ra"]), float(q["dec"]), float(q["grad"]), int(q["b"])
            except (KeyError, ValueError):
                return self.send(400, {"Error": "ra, dec, grad, b"})
            if not (0 <= ra < 360 and -90 <= dec <= 90 and 0.05 <= grad <= 20 and b in (480, 1200)):
                return self.send(400, {"Error": "ra, dec, grad, b"})
            name = os.path.join(HIMMEL, f"{ra:.2f}_{dec:.2f}_{grad:.2f}_{b}.jpg")
            if not os.path.isfile(name):
                if len(os.listdir(HIMMEL)) > 600:
                    return self.send(507, {"Error": "voll"})
                try:
                    with urllib.request.urlopen("https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&projection=TAN&format=jpg"
                                                f"&ra={ra:.2f}&dec={dec:.2f}&fov={grad:.2f}&width={b}&height={b * 2 // 3}", timeout=25) as r:
                        pic = r.read(5_000_000)
                except (OSError, ValueError):
                    pic = b""
                if pic[:2] != b"\xff\xd8":
                    return self.send(502, {"Error": "Himmelskarte antwortet nicht"})
                tmp = f"{name}.{threading.get_ident()}"
                with open(tmp, "wb") as f:
                    f.write(pic)
                os.replace(tmp, name)
            return self.file(name, "max-age=31536000, immutable")
        if path == "/plan":
            sicht = None
            if os.path.isfile(SICHT):
                with open(SICHT, encoding="utf-8") as f:
                    sicht = json.load(f)
            done = rows("SELECT ziel, SUM(sekunden), COUNT(*) FROM bilder WHERE ziel<>'' GROUP BY ziel")
            return self.send(200, {"sicht": sicht, "gesammelt": [dict(zip(("ziel", "sekunden", "bilder"), r)) for r in done]})
        if path == "/fotos":
            return self.send(200, [dict(zip(SPALTEN, x)) for x in rows(f"SELECT {','.join(SPALTEN)} FROM fotos ORDER BY id DESC")])
        if m := re.fullmatch(r"/foto/(\d{1,9})(/klein)?", path):
            big, small = (os.path.join(FOTOS, f"{k}{m[1]}.jpg") for k in ("", "k_"))
            return self.file(small if m[2] and os.path.isfile(small) else big, "max-age=31536000, immutable")
        if path.startswith("/nina/v2/api/"):
            return self.nina(path.removeprefix("/nina/v2/api"), url.query)
        return self.send(404, {"Success": False, "Error": "unbekannt"})

    def file(self, path, cache):
        if not path or not os.path.isfile(path):
            return self.send(404, b"", "text/plain")
        with open(path, "rb") as f:
            return self.send(200, f.read(), "image/jpeg", cache)

    def nina(self, path, query):
        """Reicht nur bekannte Befehle weiter. Was etwas bewegt, braucht den Kopf X-HomePlan:
        fremde Webseiten dürfen den nicht setzen (nur die Adressen in "dashboards")."""
        if not READ.match(path) and not (ACT.match(path) and self.headers.get("X-HomePlan") == "1"):
            return self.send(403, {"Success": False, "StatusCode": 403, "Error": "nicht erlaubt"})
        if not STATE["online"]:
            return self.send(503, {"Success": False, "StatusCode": 503, "Error": "offline"})
        try:
            with urllib.request.urlopen(f"http://{NINA.host}/v2/api{path}{'?' + query if query else ''}", timeout=25) as r:
                return self.send(200, r.read(), r.headers.get("Content-Type", "application/json"))
        except urllib.error.HTTPError as x:
            return self.send(x.code, x.read())
        except OSError:
            return self.send(503, {"Success": False, "StatusCode": 503, "Error": "offline"})


# ── Einmalig: alte Nächte aus InfluxDB (Plugin "InfluxDB Exporter") ─────────
OLD = {"guider_rms_arcsec": "rms", "guider_rms_ra_arcsec": "rms_ra", "guider_rms_dec_arcsec": "rms_dec", "camera_sensor_temperature": "kamera",
       "camera_cooler_power": "kuehlung", "mount_altitude": "hoehe", "focuser_temperature": "fokus_temp", "focuser_position": "fokus", "wx_temperature": "aussen",
       "wx_dewpoint": "taupunkt", "wx_humidity": "feuchte", "wx_cloud_cover": "wolken", "wx_wind_speed": "wind", "wx_wind_gust": "boeen"}


def influx(flux):
    i = CFG["influx"]
    body = json.dumps({"query": f"from(bucket: {json.dumps(i['bucket'])}) |> range(start: -1500d) {flux}", "type": "flux", "dialect": {"header": True, "annotations": []}})
    req = urllib.request.Request(f"{i['url']}/api/v2/query?{urllib.parse.urlencode({'org': i['org']})}", body.encode(),
                                 {"Authorization": "Token " + os.environ["INFLUX_TOKEN"].strip(), "Content-Type": "application/json", "Accept": "application/csv"})
    with urllib.request.urlopen(req, timeout=600) as r:
        text = r.read().decode()
    head = None
    for line in csv.reader(io.StringIO(text)):
        if not line:
            head = None
        elif head is None:
            head = line
        else:
            yield dict(zip(head, line))


def import_old():
    names = "|".join(OLD)
    vals = [(OLD[r["_measurement"]], ts, night(ts), v) for r in influx(
        f'|> filter(fn: (r) => r._field == "value" and r._measurement =~ /^({names})$/) |> group(columns: ["_measurement"]) '
        '|> aggregateWindow(every: 2m, fn: mean, createEmpty: false) |> keep(columns: ["_measurement", "_time", "_value"])')
        if (v := number(r.get("_value"))) is not None and (ts := stamp(r["_time"]))]
    write("INSERT OR IGNORE INTO werte VALUES(?,?,?,?)", vals)
    pics = {}
    for r in influx('|> filter(fn: (r) => r._field == "value" and r._measurement =~ /^(image_hfr|image_star_count)$/) |> keep(columns: ["_measurement", "_time", "_value", "target_name"])'):
        pics.setdefault((r["_time"], r.get("target_name", "")), {})[r["_measurement"]] = number(r.get("_value"))
    write("INSERT OR IGNORE INTO bilder(schluessel,zeit,nacht,ziel,filter,hfr,sterne) VALUES(?,?,?,?,'',?,?)",
          [(f"influx|{t}|{z}", stamp(t), night(stamp(t)), z, v.get("image_hfr"), v.get("image_star_count")) for (t, z), v in pics.items()])
    print(f"{len(pics)} Bilder und {len(vals)} Messwerte aus alten Nächten geholt.")


def import_picture(path):
    """Das letzte gespeicherte Bild gehört zur zeitlich nächsten Aufnahme."""
    ts = os.path.getmtime(path)
    near = rows("SELECT id, ABS(zeit-?) AS d FROM bilder WHERE datei IS NULL ORDER BY d LIMIT 1", (ts,))
    if not near or near[0][1] > DAY:
        return
    name = "alt_" + str(near[0][0]) + ".jpg"
    small = path.replace(".jpg", "-klein.jpg")
    shutil.copyfile(path, os.path.join(PICS, name))
    shutil.copyfile(small if os.path.isfile(small) else path, os.path.join(PICS, "k_" + name))
    write("UPDATE bilder SET datei=? WHERE id=?", [(name, near[0][0])])
    print("Letztes altes Bild übernommen.")


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, *_):
        """Abgebrochene Verbindungen (Handy geht aus) sind normal und gehören nicht ins Protokoll."""


if __name__ == "__main__":
    if sys.argv[1:2] == ["import"]:
        import_old()
        if len(sys.argv) > 2 and os.path.isfile(sys.argv[2]):
            import_picture(sys.argv[2])
        sys.exit()
    threading.Thread(target=collect, daemon=True).start()
    print("Astro-Sammler läuft", datetime.now(timezone.utc).isoformat(timespec="seconds"), flush=True)
    Server((CFG.get("adresse", "0.0.0.0"), int(CFG.get("port", 8097))), Web).serve_forever()
