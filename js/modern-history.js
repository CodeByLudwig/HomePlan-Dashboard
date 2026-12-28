// Verlauf: liest die Homey-Insights und schreibt zusätzlich selbst mit (IndexedDB auf diesem Gerät).
// Grund: Homey gibt bei Ein/Aus-Verläufen nur die letzten 50 Einträge heraus und speichert Rollläden, Dimmstufen und Farben gar nicht.
(() => {
  const dash = () => window.MZ_DASH;
  const CAPS = ['onoff', 'dim', 'windowcoverings_set', 'alarm_motion', 'alarm_presence', 'alarm_contact', 'speaker_playing', 'light_hue', 'light_saturation'];
  const DAY = 86400000;
  const KEEP = 14 * DAY;
  const GAP = 45000;

  // ── Eigener Speicher ────────────────────────────────────────────────────
  let dbReady = null;
  const db = () => (dbReady ||= new Promise((ok, no) => {
    const r = indexedDB.open('hp_history', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('ev', { autoIncrement: true }).createIndex('t', 't');
      r.result.createObjectStore('seg', { keyPath: 'start' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
  const tx = async (name, mode, fn) => {
    const d = await db();
    return new Promise((ok, no) => {
      const x = d.transaction(name, mode);
      const req = fn(x.objectStore(name));
      x.oncomplete = () => ok(req?.result);
      x.onerror = x.onabort = () => no(x.error);
    });
  };

  // ── Mitschreiber: nur ein offener Tab pro Gerät ─────────────────────────
  const me = Math.random().toString(36).slice(2);
  const last = new Map();
  let seg = null;
  let saved = 0;
  const lead = () => {
    try {
      const cur = JSON.parse(localStorage.getItem('hp_rec') || '{}');
      if (cur.id !== me && Date.now() - (cur.ts || 0) < 15000) return false;
      localStorage.setItem('hp_rec', JSON.stringify({ id: me, ts: Date.now() }));
      return true;
    } catch { return false; }
  };
  const readNow = () => {
    const out = new Map();
    const st = dash()?.state;
    Object.values(st?.devices || {}).forEach(d => CAPS.forEach(c => {
      const v = d.capabilitiesObj?.[c]?.value;
      if (v !== undefined && v !== null) out.set(`${d.id}:${c}`, v);
    }));
    Object.keys(st?.haEntities || {}).filter(id => /^(light|cover|binary_sensor|switch)\./.test(id)).forEach(id => CAPS.forEach(c => {
      const v = dash().resolveKey(`${id}:${c}`);
      if (v !== undefined && v !== null) out.set(`${id}:${c}`, v);
    }));
    return out;
  };
  // Ist der Homey weg, wäre der letzte Stand kein echter Verlauf
  let alive = 0;
  let own = null; // Name, unter dem der Homey dieses Dashboard führt
  const ping = async () => {
    try { own = (await dash().restApi('/api/manager/sessions/session/me'))?.clientName || own; alive = Date.now(); }
    catch (e) { if (/40[0-9]/.test(e?.message || '')) alive = Date.now(); }
  };
  const record = async () => {
    const now = Date.now();
    const st = dash()?.state;
    const hasHa = Object.keys(st?.haEntities || {}).length > 0;
    if (st?.token && now - alive > 30000) await ping();
    if (st?.token ? Date.now() - alive > GAP : !hasHa) return;
    if (!lead()) { seg = null; return; }
    const cur = readNow();
    if (!cur.size) return;
    const fresh = !seg || now - seg.end > GAP;
    if (fresh) { seg = { start: now, end: now }; last.clear(); }
    seg.end = now;
    const news = [...cur].filter(([k, v]) => last.get(k) !== v);
    news.forEach(([k, v]) => last.set(k, v));
    try {
      if (news.length) await tx('ev', 'readwrite', s => { news.forEach(([k, v]) => s.add({ t: now, k, v })); });
      if (fresh || now - saved > 20000) { saved = now; await tx('seg', 'readwrite', s => { s.put({ ...seg }); }); }
    } catch {}
  };
  const prune = async () => {
    const old = Date.now() - KEEP;
    try {
      await tx('ev', 'readwrite', s => { s.index('t').openCursor(IDBKeyRange.upperBound(old)).onsuccess = e => { const c = e.target.result; if (c) { c.delete(); c.continue(); } }; });
      await tx('seg', 'readwrite', s => { s.delete(IDBKeyRange.upperBound(old - DAY)); });
    } catch {}
  };
  setTimeout(() => { record(); prune(); setInterval(record, 4000); }, 8000);

  // ── Homey-Insights ──────────────────────────────────────────────────────
  let logs = null;
  const cache = new Map();
  const enc = encodeURIComponent;
  const insight = async (id, cap, res) => {
    const key = `${id}:${cap}:${res || ''}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 60000) return hit.data;
    const uri = `homey:device:${id}`;
    const r = await dash().restApi(`/api/manager/insights/log/${enc(uri)}/${enc(`${uri}:${cap}`)}/entry${res ? `?resolution=${res}` : ''}`);
    const data = (r?.values || []).filter(e => e.v !== null && e.v !== undefined).map(e => ({ t: Date.parse(e.t), v: e.v, o: e }));
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  const allLogs = async () => {
    if (!logs) {
      const r = await dash().restApi('/api/manager/insights/log');
      logs = (Array.isArray(r) ? r : Object.values(r || {})).map(l => ({ id: String(l.ownerUri || '').replace('homey:device:', ''), cap: l.ownerId, type: l.type, device: /^homey:device:/.test(l.ownerUri || '') })).filter(l => l.device);
    }
    return logs;
  };
  const pool = async (jobs, n = 8) => {
    const list = [...jobs];
    await Promise.all(Array.from({ length: n }, async () => { while (list.length) { try { await list.shift()(); } catch {} } }));
  };
  // Letzter Eintrag bis zum Zeitpunkt T
  const upTo = (ev, T) => {
    let lo = 0;
    let hi = ev.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m].t <= T) lo = m + 1; else hi = m; }
    return lo - 1;
  };

  async function load(days = 1, caps = CAPS, temps = true) {
    const to = Date.now();
    const from = to - days * DAY;
    if (!own && dash()?.state?.token) await ping();
    const homey = new Map();
    const heat = new Map();
    if (dash()?.state?.token) {
      let list = [];
      try { list = await allLogs(); } catch {}
      const jobs = list.filter(l => l.type === 'boolean' && caps.includes(l.cap)).map(l => async () => {
        const ev = await insight(l.id, l.cap);
        // 50 Einträge = abgeschnitten, davor ist nichts bekannt
        homey.set(`${l.id}:${l.cap}`, { ev, since: ev.length >= 50 ? ev[0].t : (ev.length ? 0 : Infinity) });
      });
      if (temps) jobs.push(...list.filter(l => l.cap === 'measure_temperature').map(l => async () => { heat.set(l.id, await insight(l.id, l.cap, days > 1 ? 'last7Days' : 'last24Hours')); }));
      await pool(jobs);
    }
    let segs = [];
    const mineEv = new Map();
    try {
      segs = (await tx('seg', 'readonly', s => s.getAll())) || [];
      if (seg) segs = [...segs.filter(s => s.start !== seg.start), { ...seg }];
      segs = segs.filter(s => s.end >= from).sort((a, b) => a.start - b.start);
      const first = segs.length ? Math.min(from, segs[0].start) : from;
      (await tx('ev', 'readonly', s => s.index('t').getAll(IDBKeyRange.lowerBound(first)))).forEach(e => {
        if (!mineEv.has(e.k)) mineEv.set(e.k, []);
        mineEv.get(e.k).push(e);
      });
    } catch {}
    const segAt = T => {
      let lo = 0;
      let hi = segs.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (segs[m].start <= T) lo = m + 1; else hi = m; }
      // Abschnitte können sich leicht überlappen
      for (let i = lo - 1; i >= 0 && i >= lo - 3; i--) if (T <= segs[i].end + GAP) return segs[i];
      return undefined;
    };
    const starts = new Set(segs.map(s => s.start));

    // Wert zum Zeitpunkt T, undefined = nicht bekannt
    const at = (key, T) => {
      const h = homey.get(key);
      if (h && T >= h.since) {
        const i = upTo(h.ev, T);
        return i >= 0 ? h.ev[i].v : !h.ev[0].v;
      }
      const s = segAt(T);
      const ev = s && mineEv.get(key);
      if (!ev) return undefined;
      const i = upTo(ev, T);
      return i >= 0 && ev[i].t >= s.start ? ev[i].v : undefined;
    };
    // Echte Wechsel im Zeitraum. Der Stand beim Start des Mitschreibers ist kein Wechsel.
    const known = new Map();
    const changes = key => {
      if (!known.has(key)) known.set(key, findChanges(key));
      return known.get(key);
    };
    const findChanges = key => {
      const h = homey.get(key);
      const since = h ? h.since : Infinity;
      const mine = (mineEv.get(key) || []).filter((e, i, a) => e.t < since && i > 0 && a[i - 1].v !== e.v && !starts.has(e.t));
      return [...mine, ...(h?.ev || [])].filter(e => e.t >= from && e.t <= to);
    };
    const temp = (id, T) => { const ev = heat.get(id); const i = ev ? upTo(ev, T) : -1; return i >= 0 && T - ev[i].t < 3 * 3600000 ? ev[i].v : undefined; };
    const all = [...new Set([...homey.keys(), ...mineEv.keys()])];
    return { from, to, at, changes, temp, segs, homey, keys: () => all };
  }

  // Wer oder was hat geschaltet?
  const origin = e => {
    const o = e?.o;
    if (!o) return null;
    const uri = String(o.originUri || '');
    if (/^homey:(flow|advancedflow)/.test(uri)) return { kind: 'flow', name: o.originName };
    if (/^homey:mood/.test(uri)) return { kind: 'mood', name: o.originName };
    if (o.originClientName === 'mobile_app') return { kind: 'user', name: 'Homey-App' };
    if (own && o.originClientName === own) return { kind: 'user', name: 'Dashboard' };
    if (o.originClientName) return { kind: 'user', name: o.originClientName };
    if (o.originName) return { kind: 'app', name: o.originName };
    return null;
  };
  window.HomePlanHistory = { load, origin, record, DAY };
})();
