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
import math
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
CREATE TABLE IF NOT EXISTS meldungen(nr INTEGER PRIMARY KEY AUTOINCREMENT, zeit REAL, art TEXT, text TEXT, laut INTEGER, weg INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS musik(zeit REAL, titel TEXT, von TEXT, ort TEXT, PRIMARY KEY(zeit, ort)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS haus(zeit REAL PRIMARY KEY, lichter INTEGER, strom REAL) WITHOUT ROWID;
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
    if was != now:
        STATE["guider_seit"] = time.time()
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


# ── Wächter, Hitzeschutz und Wochenrückblick ────────────────────────────────
# Homey meldet jede Minute, was im Haus an ist (homey/waechter.js), und bekommt zurück, was zu tun ist.
# Hier wird nur gerechnet; geschaltet wird ausschließlich von Homey.
WACHE = os.path.join(DATA, "wache.json")
HAUS = {"an": True, "licht": True, "ansage": True, "ort": None, "hitze": {"an": False, "grad": 26, "zu": 0.25, "fenster": {}}, "vorher": {}, "rollos": {}}
if os.path.isfile(WACHE):
    with open(WACHE, encoding="utf-8") as f:
        HAUS.update(json.load(f))
HLOCK = threading.RLock()
WETTER = {"zeit": 0.0, "versuch": 0.0, "d": None}
RAD = math.pi / 180


def haus_save():
    tmp = WACHE + ".neu"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(HAUS, f, ensure_ascii=False)
    os.replace(tmp, WACHE)


def sun(ts):
    """Höhe und Himmelsrichtung der Sonne in Grad (0 = Norden, 90 = Osten)."""
    lat, lon = HAUS["ort"] or (51.16, 10.45)
    d = ts / DAY - 10957.5
    m = (357.5291 + 0.98560028 * d) * RAD
    el = m + (1.9148 * math.sin(m) + 0.02 * math.sin(2 * m) + 0.0003 * math.sin(3 * m) + 102.9372 + 180) * RAD
    e, p = 23.4397 * RAD, lat * RAD
    dec = math.asin(math.sin(e) * math.sin(el))
    h = (280.16 + 360.9856235 * d + lon) * RAD - math.atan2(math.sin(el) * math.cos(e), math.cos(el))
    alt = math.asin(math.sin(p) * math.sin(dec) + math.cos(p) * math.cos(dec) * math.cos(h))
    az = math.atan2(math.sin(h), math.cos(h) * math.sin(p) - math.tan(dec) * math.cos(p))
    return alt / RAD, (az / RAD + 180) % 360


def weather(now):
    """Vorhersage höchstens alle zehn Minuten holen. Älter als zwei Stunden zählt sie nicht mehr."""
    if HAUS["ort"] and now - WETTER["zeit"] > 600 and now - WETTER["versuch"] > 120:
        WETTER["versuch"] = now
        lat, lon = HAUS["ort"]
        try:
            with urllib.request.urlopen(f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&hourly=cloud_cover,temperature_2m,direct_radiation"
                                        "&minutely_15=precipitation&past_days=1&forecast_days=2&timeformat=unixtime", timeout=15) as r:
                WETTER.update(d=json.load(r), zeit=now)
        except (OSError, ValueError) as x:
            print("Wetter ging nicht:", x, flush=True)
    return WETTER["d"] if now - WETTER["zeit"] < 7200 else None


def series(d, part, key, a, b):
    p = (d or {}).get(part) or {}
    return [(t, v) for t, v in zip(p.get("time", []), p.get(key, [])) if v is not None and a <= t <= b]


def run_since(now):
    """Beginn der laufenden Aufnahme-Sequenz, sonst None."""
    last = rows("SELECT zeit, name FROM ereignisse WHERE name IN ('SEQUENCE-STARTING','SEQUENCE-FINISHED') AND zeit>? AND zeit<=? ORDER BY zeit DESC LIMIT 1", (now - 57600, now + 60))
    pic = rows("SELECT MAX(zeit) FROM bilder WHERE zeit>? AND zeit<=?", (now - 57600, now + 60))[0][0]
    if not STATE["online"] and now - STATE["gesehen"] > 1800:
        return None
    if last and last[0][1] == "SEQUENCE-FINISHED" and (not pic or pic <= last[0][0] + 60):
        return None
    start = last[0][0] if last and last[0][1] == "SEQUENCE-STARTING" else None
    if start and (not pic or pic < start):
        return start if now - start < 25200 else None  # wartet noch auf die Dunkelheit
    if pic and now - pic < (10800 if start else 3600):
        return start or rows("SELECT MIN(zeit) FROM bilder WHERE nacht=? AND zeit>?", (night(pic), now - 57600))[0][0]
    return None


def say(art, text, laut=False, pause=5400, now=None):
    now = now or time.time()
    if not rows("SELECT 1 FROM meldungen WHERE art=? AND zeit>?", (art, now - pause)):
        write("INSERT INTO meldungen(zeit,art,text,laut) VALUES(?,?,?,?)", [(now, art, text, int(laut))])
        print("Meldung:", text, flush=True)


def soon(sec):
    m = max(5, round(sec / 300) * 5)
    return f"in etwa {m} Minuten" if m < 90 else f"in etwa {round(m / 60)} Stunden"


def watch(now):
    """Sieht nach, ob während der Aufnahmen etwas schiefgeht."""
    since = run_since(now)
    dark = sun(now)[0] < -6
    with HLOCK:
        STATE["lauf"] = since
        STATE["astro"] = bool(HAUS["an"] and since and dark)
        if not HAUS["an"]:
            return
    if since and dark:
        w = weather(now)
        rain = next((t for t, v in series(w, "minutely_15", "precipitation", now - 900, now + 3600) if v >= 0.1), None)
        if rain is not None:
            say("regen", "Achtung, am Teleskop regnet es laut Vorhersage gleich. Bitte abdecken." if rain <= now + 300 else f"Achtung, Regen {soon(rain - now)}. Bitte das Teleskop abdecken.", True, now=now)
        clouds = series(w, "hourly", "cloud_cover", now - 1800, now + 9000)
        if rain is None and len(clouds) > 1 and clouds[0][1] < 50 and (c := next((t for t, v in clouds[1:] if v >= 75), None)):
            say("wolken", f"Beim Teleskop ziehen {soon(c - now)} Wolken auf.", pause=14400, now=now)
        bad = STATE.get("guider")
        if STATE["online"] and bad in ("stern", "weg") and now - STATE.get("guider_seit", now) > 240:
            say("guider", "Das Teleskop hat den Leitstern verloren." if bad == "stern" else "Beim Teleskop ist die Verbindung zur Nachführung weg.", now=now)
        rms = rows("SELECT zeit, wert FROM werte WHERE name='rms' AND zeit>? AND zeit<=? ORDER BY wert", (max(since, now - 14400), now))
        fresh = [v for t, v in rms if t > now - 300]
        if len(rms) > 40 and len(fresh) > 5 and (m := sum(fresh) / len(fresh)) > max(1.2, 1.7 * rms[len(rms) // 2][1]):
            say("rms", f"Die Nachführung vom Teleskop ist unruhig: {m:.1f} statt sonst {rms[len(rms) // 2][1]:.1f} Bogensekunden.".replace(".", ",", 2), now=now)
        if STATE["online"]:
            last = rows("SELECT zeit, sekunden FROM bilder WHERE zeit>=? AND zeit<=? ORDER BY zeit DESC LIMIT 1", (since - 60, now + 60))
            if last and now - last[0][0] > max(1200, 3 * (last[0][1] or 0) + 600):
                say("steht", f"Das Teleskop macht keine Bilder mehr. Das letzte kam vor {round((now - last[0][0]) / 60)} Minuten.", True, now=now)
            elif not last and now - since > 3600 and sun(now - 3600)[0] < -18:
                say("steht", "Die Sequenz läuft, aber vom Teleskop ist noch kein Bild gekommen.", now=now)
        elif now - STATE["gesehen"] > 300:
            say("weg", "N.I.N.A. antwortet nicht mehr. Läuft der Teleskop-PC noch?", True, 43200, now)
    if not since and sun(now)[0] > -3:
        r = report(rows("SELECT MAX(nacht) FROM bilder")[0][0])
        if r and now - r["ende"] < 64800 and r["ende"] > STATE["begonnen"] - 43200:
            say(f"bericht{r['nacht']}", r["text"], pause=10 * DAY, now=now)


def report(n):
    pics = rows("SELECT id, zeit, ziel, sekunden, hfr, sterne FROM bilder WHERE nacht=? ORDER BY zeit", (n,))
    if not pics:
        return None
    stars = sorted(p[5] for p in pics if p[5]) or [0]
    good = [p for p in pics if p[4] and (p[5] or 0) >= 0.7 * stars[len(stars) // 2]]
    best = min(good, key=lambda p: p[4]) if good else None
    names = [z for z in dict.fromkeys(p[2] for p in pics) if z and z != "Target"]
    sec = sum(p[3] or 0 for p in pics)
    time_ = f"{int(sec // 3600)} Stunden {int(sec % 3600 // 60)} Minuten" if sec >= 7200 else f"{round(sec / 60)} Minuten"
    text = f"Letzte Nacht am Teleskop: {len(pics)} {'Bild' if len(pics) == 1 else 'Bilder'} mit zusammen {time_} Belichtung"
    text += f", Ziel {' und '.join(names)}." if names else "."
    if best:
        text += f" Am schärfsten war Bild {pics.index(best) + 1}" + (f" von {best[2]}" if best[2] in names else "") + f", HFR {best[4]:.1f}".replace(".", ",") + "."
    return {"nacht": n, "ende": pics[-1][1], "bilder": len(pics), "sekunden": sec, "ziele": names, "bestes": best and {"id": best[0], "ziel": best[2], "hfr": best[4]}, "text": text}


def lamps(list_):
    """Rotlicht: nur Farblampen, die schon an sind. Nach der Nacht kommt die alte Farbe zurück."""
    out, red = [], bool(STATE.get("astro") and HAUS["licht"])
    for x in list_:
        i, old = str(x["id"]), HAUS["vorher"].get(str(x["id"]))
        if red and x.get("an") and x.get("farbe") and not old:
            HAUS["vorher"][i] = {k: x.get(k) for k in ("hue", "sat", "dim", "mode")}
            out.append({"id": i, "werte": [["light_mode", "color"], ["light_hue", 0], ["light_saturation", 1], ["dim", 0.05]]})
        elif not red and old and x.get("an"):  # eine ausgeschaltete Lampe bekommt ihre Farbe beim nächsten Einschalten zurück
            del HAUS["vorher"][i]
            # Inzwischen von Hand umgestellt: so lassen
            if x.get("an") and (x.get("sat") or 0) > 0.9 and min(x.get("hue") or 0, 1 - (x.get("hue") or 0)) < 0.03 and (x.get("dim") or 0) < 0.12:
                back = [["dim", old["dim"]]]
                back += [["light_mode", "temperature"]] if old.get("mode") == "temperature" else [["light_hue", old["hue"]], ["light_saturation", old["sat"]]]
                out.append({"id": i, "werte": [b for b in back if b[1] is not None]})
    if not red:
        HAUS["vorher"] = {k: v for k, v in HAUS["vorher"].items() if k in {str(x["id"]) for x in list_}}
    return out


def shade(list_, now, clock):
    """Hitzeschutz: Rollläden nur dort herunter, wo die Sonne gerade ins Fenster scheint."""
    h, out = HAUS["hitze"], []
    alt, az = sun(now)
    w = weather(now) if h["an"] and alt > 0 else None
    warm = max((v for _, v in series(w, "hourly", "temperature_2m", now - 21600, now + 32400)), default=-99) >= h["grad"]
    bright = max((v for _, v in series(w, "hourly", "direct_radiation", now - 1800, now + 3600)), default=0) >= 120
    for x in list_:
        i, pos = str(x["id"]), number(x.get("pos"))
        if i not in h["fenster"] or pos is None:
            continue
        st = HAUS["rollos"].get(i)
        shine = math.cos(alt * RAD) * math.cos((az - h["fenster"][i]) * RAD) if alt > 8 else 0
        if st and st["was"] == "pause":
            if shine < 0.1:
                del HAUS["rollos"][i]
            continue
        if st and now - st["zeit"] > 180 and abs(pos - st["ziel"]) > 0.08:
            del HAUS["rollos"][i]
            # Um 12 Uhr öffnet der Flow am freien Tag alle Rollläden, das war niemand von Hand
            if not "12:00" <= clock <= "12:06" and h["an"] and shine >= 0.1:
                HAUS["rollos"][i] = {"was": "pause"}
                continue
            st = None
        if st:
            if shine < 0.1 or not h["an"]:
                del HAUS["rollos"][i]
                out.append({"id": i, "werte": [["windowcoverings_set", st["alt"]]]})
        elif h["an"] and warm and bright and shine > 0.2 and pos > h["zu"] + 0.08:
            HAUS["rollos"][i] = {"was": "zu", "alt": pos, "ziel": h["zu"], "zeit": now}
            out.append({"id": i, "werte": [["windowcoverings_set", h["zu"]]]})
    return out


def pulse(d, now=None):
    now = now or time.time()
    clock = str(d.get("uhr") or "12:30")
    with HLOCK:
        before = json.dumps(HAUS, sort_keys=True)
        if isinstance(d.get("ort"), list) and len(d["ort"]) == 2:
            HAUS["ort"] = [max(-90.0, min(90.0, float(d["ort"][0]))), max(-180.0, min(180.0, float(d["ort"][1])))]
        todo = lamps(d.get("lampen") or []) + shade(d.get("rollos") or [], now, clock)
        if json.dumps(HAUS, sort_keys=True) != before:
            haus_save()
        write("INSERT OR REPLACE INTO haus VALUES(?,?,?)", [(now, sum(bool(x.get("an")) for x in d.get("lampen") or []), number(d.get("strom")))])
        write("INSERT OR REPLACE INTO musik VALUES(?,?,?,?)", [(now, str(m["titel"])[:200], str(m.get("von") or "")[:200], str(m.get("ort") or "")[:80]) for m in (d.get("musik") or [])[:10] if m.get("titel")])
        news = [] if not HAUS["an"] else rows("SELECT nr, art, text, laut FROM meldungen WHERE weg=0 AND zeit>? ORDER BY nr", (now - 1200,)) + (
            rows("SELECT nr, art, text, laut FROM meldungen WHERE weg=0 AND zeit>? AND zeit<=? AND art LIKE 'bericht%'", (now - 43200, now - 1200)))
        news = [n for n in news if not n[1].startswith("bericht") or "08:00" <= clock <= "21:00"]
        write("UPDATE meldungen SET weg=1 WHERE nr=?", [(n[0],) for n in news])
        return {"astro": bool(STATE.get("astro")), "hitze": HAUS["hitze"]["an"], "tun": todo,
                "text": " ".join(n[2] for n in news), "laut": bool(HAUS["ansage"] and any(n[3] for n in news))}


def wache_view(now):
    since = STATE.get("lauf")
    n = rows("SELECT COUNT(*), SUM(sekunden), MAX(zeit) FROM bilder WHERE zeit>=?", ((since or now) - 60,))[0]
    return {**{k: HAUS[k] for k in ("an", "licht", "ansage", "hitze")}, "astro": bool(STATE.get("astro")), "seit": since, "bilder": n[0] if since else 0, "sekunden": (n[1] or 0) if since else 0,
            "unten": [k for k, v in HAUS["rollos"].items() if v["was"] == "zu"], "homey": (rows("SELECT MAX(zeit) FROM haus")[0][0]),
            "meldungen": [dict(zip(("zeit", "art", "text"), r)) for r in rows("SELECT zeit, art, text FROM meldungen WHERE zeit>? ORDER BY nr DESC LIMIT 12", (now - DAY,))]}


def wache_set(d):
    with HLOCK:
        for k in ("an", "licht", "ansage"):
            if k in d:
                HAUS[k] = bool(d[k])
        if isinstance(d.get("hitze"), dict):
            h, x = HAUS["hitze"], d["hitze"]
            if "an" in x:
                h["an"] = bool(x["an"])
            if "grad" in x:
                h["grad"] = max(15, min(40, int(x["grad"])))
            if "fenster" in x:
                h["fenster"] = {str(k)[:60]: float(v) % 360 for k, v in list(dict(x["fenster"]).items())[:40]}
        haus_save()


def week(end):
    """Zahlen einer Woche für den Rückblick. Jede Meldung von Homey steht für eine Minute."""
    a = end - 7 * DAY
    span = (a, end)
    top = rows("SELECT titel, von, COUNT(*) FROM musik WHERE zeit>? AND zeit<=? AND von<>'' GROUP BY titel, von ORDER BY 3 DESC, 1 LIMIT 5", span)
    by = rows("SELECT von, COUNT(*) FROM musik WHERE zeit>? AND zeit<=? AND von<>'' GROUP BY von ORDER BY 2 DESC, 1 LIMIT 3", span)
    days = {}
    prev = None
    for ts, on, kwh in rows("SELECT zeit, lichter, strom FROM haus WHERE zeit>? AND zeit<=? ORDER BY zeit", span):
        o = days.setdefault(night(ts), {"tag": night(ts), "licht": 0, "bis": None, "strom": 0.0})
        if on:
            o["licht"] += 1
            if (ts - 39600) % DAY < 61200:  # bis 4 Uhr UTC zählt es noch zum Abend
                o["bis"] = ts
        if kwh is not None:
            if prev is not None and 0 < kwh - prev < 5:
                o["strom"] = round(o["strom"] + kwh - prev, 4)
            prev = kwh
    astro = rows("SELECT COUNT(*), SUM(sekunden), COUNT(DISTINCT nacht) FROM bilder WHERE zeit>? AND zeit<=?", span)[0]
    names = [r[0] for r in rows("SELECT ziel FROM bilder WHERE zeit>? AND zeit<=? AND ziel NOT IN ('','Target') GROUP BY ziel ORDER BY SUM(sekunden) DESC LIMIT 3", span)]
    foto = rows("SELECT id, name, info, b, h FROM fotos ORDER BY zeit>? DESC, id DESC LIMIT 1", (a,))
    return {"von": a, "bis": end, "seit": rows("SELECT MIN(zeit) FROM haus")[0][0], "lieder": top, "kuenstler": by, "musik": rows("SELECT COUNT(DISTINCT zeit) FROM musik WHERE zeit>? AND zeit<=?", span)[0][0],
            "tage": sorted(days.values(), key=lambda o: o["tag"]), "bilder": astro[0], "sekunden": astro[1] or 0, "naechte": astro[2], "ziele": names, "foto": foto and dict(zip(("id", "name", "info", "b", "h"), foto[0])) or None}


def guard():
    STATE["begonnen"] = time.time()
    while True:
        try:
            watch(time.time())
            write("DELETE FROM haus WHERE zeit<?", [(time.time() - 400 * DAY,)])
            write("DELETE FROM musik WHERE zeit<?", [(time.time() - 400 * DAY,)])
        except Exception as x:
            print("Wächter ging nicht:", x, flush=True)
        time.sleep(30)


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
        if path == "/puls":  # von Homey, jede Minute
            return self.send(200, pulse(json.loads(body)))
        if path == "/wache":
            wache_set(json.loads(body))
            return self.send(200, wache_view(time.time()))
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
        if path == "/wache":
            return self.send(200, wache_view(time.time()))
        if path == "/woche":
            q = dict(urllib.parse.parse_qsl(url.query))
            return self.send(200, week(min(time.time(), number(q.get("bis")) or time.time())))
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
    threading.Thread(target=guard, daemon=True).start()
    print("Astro-Sammler läuft", datetime.now(timezone.utc).isoformat(timespec="seconds"), flush=True)
    Server((CFG.get("adresse", "0.0.0.0"), int(CFG.get("port", 8097))), Web).serve_forever()
