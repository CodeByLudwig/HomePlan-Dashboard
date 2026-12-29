(() => {
  const metaToken = document.querySelector('meta[name="dash-token"]')?.content || '';
  const isBridge = Boolean(metaToken);
  const pathParts = location.pathname.replace(/^\/+|\/+$/g, '').split('/');
  const bridgeSlug = (pathParts[0] === 'dashboard' && pathParts[1]) ? decodeURIComponent(pathParts[1]) : '';

  const state = {
    isBridge,
    token: metaToken || localStorage.getItem('mz_homey_token') || localStorage.getItem('homey_3d_token') || '',
    slug: bridgeSlug,
    ip: localStorage.getItem('mz_homey_ip') || localStorage.getItem('homey_3d_ip') || (location.hostname && location.hostname !== 'localhost' ? location.hostname : 'homey.local'),
    haUrl: localStorage.getItem('mz_ha_url') || localStorage.getItem('homey_3d_ha_url') || '',
    haToken: localStorage.getItem('mz_ha_token') || localStorage.getItem('homey_3d_ha_token') || '',
    values: {},      // Bridge flat key->value map (e.g. "devId:cap": val)
    devices: {},     // Standalone REST devices map
    haEntities: {},  // Home Assistant entities map (entity_id -> state obj)
    haWsAuthed: false,
    logic: {},       // Standalone REST logic map
    users: {},       // Standalone REST users map
    calcs: {},
    system: {},
    weather: null,
    artCache: {},
    artBlurCache: {},
    artColorCache: {},
    mediaProg: {},
    insightsCache: {},
    todayEnergy: { loading: false, ts: 0, kwh: null },
    powerHistory: JSON.parse(localStorage.getItem('mz_power_history') || '[]'),
    tempHistory: JSON.parse(localStorage.getItem('mz_temp_history') || '{}'),
    secTimeline: JSON.parse(localStorage.getItem('mz_sec_timeline') || '[]'),
    es: null
  };

  if (isBridge) {
    const fab = document.getElementById('mz-cfg-open');
    if (fab) fab.style.display = 'none';
  }

  function getLocalDashCfg() {
    return window.HOMEPLAN_LOCAL?.dashboard || {};
  }

  // Lokale Dashboard-HTML-Konfiguration (z. B. via gitignored local/*.js) vor Event-Bindung einhängen
  if (window.HOMEPLAN_LOCAL?.calcsHtml) {
    const calcsEl = document.querySelector('.dash-calcs');
    if (calcsEl) calcsEl.outerHTML = window.HOMEPLAN_LOCAL.calcsHtml;
  }
  if (window.HOMEPLAN_LOCAL?.heroHtml) {
    const heroEl = document.querySelector('.hero');
    if (heroEl) heroEl.outerHTML = window.HOMEPLAN_LOCAL.heroHtml;
  }
  if (window.HOMEPLAN_LOCAL?.viewsHtml) {
    const mainEl = document.querySelector('main.dash-main');
    const v5El = mainEl?.querySelector('.view[data-view="v5"]');
    if (mainEl && v5El) {
      mainEl.querySelectorAll('.view:not([data-view="v5"])').forEach(v => v.remove());
      v5El.insertAdjacentHTML('beforebegin', window.HOMEPLAN_LOCAL.viewsHtml);
    }
  }

  const SCENE_COLORS = getLocalDashCfg().sceneColors || {};

  // Auf einer https-Seite darf nur https geladen werden: der Homey hat dafür einen eigenen Namen mit Zertifikat
  // Über Tailscale (*.ts.net) liefert eine Weiterleitung Dashboard und Homey unter derselben Adresse aus
  const viaTailscale = location.hostname.endsWith('.ts.net');
  function homeyHost(raw) {
    if (viaTailscale) return location.host;
    const host = String(raw).replace(/^https?:\/\//, '').replace(/\/+$/, '');
    return location.protocol === 'https:' && /^\d+(\.\d+){3}$/.test(host) ? `${host.replace(/\./g, '-')}.homey.homeylocal.com` : host;
  }

  function baseUrl() {
    const raw = (state.ip || 'homey.local').trim().replace(/\/+$/, '');
    if (viaTailscale) return location.origin;
    if (location.protocol === 'https:') return `https://${homeyHost(raw)}`;
    return raw.startsWith('http') ? raw : `http://${raw}`;
  }

  async function bridgePost(path, body) {
    const headers = {
      'Content-Type': 'application/json',
      'X-Dashboard-Token': state.token
    };
    if (state.slug) headers['X-Dashboard-Slug'] = state.slug;
    const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function restApi(path, options = {}) {
    if (!state.token) throw new Error('Kein API-Token');
    const res = await fetch(`${baseUrl()}${path}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${state.token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function collectAllKeys() {
    const keys = new Set();
    document.querySelectorAll('[data-live]').forEach(el => keys.add(el.dataset.live));
    document.querySelectorAll('[data-show-if]').forEach(el => {
      const p = el.dataset.showIf.split(':');
      if (p.length >= 2) keys.add(`${p[0]}:${p[1]}`);
    });
    document.querySelectorAll('[data-count]').forEach(el => {
      const [idsPart, cap] = el.dataset.count.split('|');
      idsPart.split(',').filter(Boolean).forEach(id => {
        keys.add(id.startsWith('__') ? id : `${id}:${cap}`);
      });
    });
    document.querySelectorAll('[data-dial]').forEach(el => keys.add(el.dataset.dial));
    document.querySelectorAll('[data-device][data-cap]').forEach(el => keys.add(`${el.dataset.device}:${el.dataset.cap}`));
    document.querySelectorAll('[data-dim]').forEach(el => keys.add(el.dataset.dim));
    document.querySelectorAll('[data-segfor]').forEach(el => keys.add(el.dataset.segfor));
    document.querySelectorAll('[data-ppl]').forEach(el => keys.add(el.dataset.ppl));
    document.querySelectorAll('[data-attention]').forEach(el => keys.add(el.dataset.attention));
    document.querySelectorAll('[data-status]').forEach(el => keys.add(el.dataset.status));
    document.querySelectorAll('[data-calc]').forEach(el => {
      const parts = el.dataset.calc.split('|');
      const startIdx = parts[1] === 'avg' ? 2 : 1;
      for (let i = startIdx; i < parts.length; i++) {
        const k = parts[i].replace(/^[+-]/, '');
        if (k) keys.add(k);
      }
    });
    return Array.from(keys).filter(Boolean);
  }

  function resolveKey(key) {
    if (!key) return undefined;
    if (key.startsWith('__calc:')) return state.calcs[key.slice(7)];
    if (isBridge) return state.values[key];

    if (key.startsWith('__logic:')) {
      const id = key.slice(8);
      return state.logic[id] ? state.logic[id].value : undefined;
    }
    if (key.startsWith('__system:')) {
      return state.system[key.slice(9)];
    }
    if (key.startsWith('__')) return undefined;
    const idx = key.indexOf(':');
    if (idx === -1) return undefined;
    const id = key.slice(0, idx);
    const cap = key.slice(idx + 1);
    if (id.includes('.')) return resolveHaValue(id, cap);
    return state.devices[id]?.capabilitiesObj?.[cap]?.value;
  }

  function normalizeHaUrl(raw) {
    let u = String(raw || '').trim().replace(/\/+$/, '');
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = u.includes(':') ? `http://${u}` : `http://${u}:8123`;
    return u;
  }

  async function haApi(path, options = {}) {
    const base = normalizeHaUrl(state.haUrl);
    if (!base || !state.haToken) throw new Error('Kein Home Assistant Token/URL');
    const res = await fetch(`${base}${path}`, {
      ...options,
      cache: 'no-store',
      headers: {
        'Authorization': `Bearer ${state.haToken}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    if (!res.ok) throw new Error(`HA HTTP ${res.status}`);
    return res.json();
  }

  function resolveHaValue(entityId, cap) {
    const ent = state.haEntities[entityId];
    if (!ent) return undefined;
    const attr = ent.attributes || {};
    const st = ent.state;
    if (cap === 'onoff') return st === 'on' || st === 'playing';
    if (cap === 'dim') return attr.brightness !== undefined ? Number(attr.brightness) / 255 : (st === 'on' ? 1 : 0);
    if (cap === 'windowcoverings_set') {
      if (attr.current_position !== undefined) return Number(attr.current_position) / 100;
      return st === 'open' ? 1 : 0;
    }
    if (cap === 'measure_temperature') return Number(attr.current_temperature ?? st);
    if (cap === 'measure_humidity') return Number(attr.current_humidity ?? st);
    if (cap === 'measure_power' || cap === 'measure_battery') return Number(st);
    if (cap === 'alarm_motion' || cap === 'alarm_presence' || cap === 'alarm_tamper') return st === 'on';
    if (cap === 'speaker_playing') return st === 'playing';
    if (cap === 'speaker_track') return attr.media_title || '';
    if (cap === 'speaker_artist') return attr.media_artist || '';
    if (cap === 'speaker_album') return attr.media_album_name || '';
    if (cap === 'volume_set') return attr.volume_level;
    if (cap === 'is_cleaning') return st === 'cleaning';
    if (cap === 'dock') return st === 'docked';
    return attr[cap] !== undefined ? attr[cap] : st;
  }

  async function setHaCapability(entityId, cap, val) {
    const domain = entityId.split('.')[0];
    let service = null;
    let body = { entity_id: entityId };
    if (cap === 'onoff') {
      service = val ? 'turn_on' : 'turn_off';
    } else if (cap === 'dim') {
      const b = Math.max(0, Math.min(255, Math.round(Number(val) * 255)));
      if (b <= 0) service = 'turn_off';
      else { service = 'turn_on'; body.brightness = b; }
    } else if (cap === 'windowcoverings_set') {
      service = 'set_cover_position';
      body.position = Math.max(0, Math.min(100, Math.round(Number(val) * 100)));
    } else if (cap === 'volume_set') {
      service = 'volume_set';
      body.volume_level = Math.max(0, Math.min(1, Number(val)));
    } else if (cap === 'speaker_playing') {
      service = 'media_play_pause';
    } else if (cap === 'speaker_next') {
      service = 'media_next_track';
    } else if (cap === 'speaker_prev') {
      service = 'media_previous_track';
    } else if (cap === 'clean_full') {
      service = 'start';
    } else if (cap === 'pause_clean') {
      service = 'pause';
    } else if (cap === 'cancel_and_dock') {
      service = 'return_to_base';
    } else if (cap === 'locate') {
      service = 'locate';
    }
    if (!service) return;
    try {
      await haApi(`/api/services/${domain}/${service}`, { method: 'POST', body: JSON.stringify(body) });
      setTimeout(fetchHaStates, 400);
    } catch (e) { console.error('HA service error:', e); }
  }

  function computeCalcs() {
    document.querySelectorAll('[data-calc]').forEach(el => {
      const parts = el.dataset.calc.split('|');
      const name = parts[0];
      const isAvg = parts[1] === 'avg';
      const startIdx = isAvg ? 2 : 1;
      let sum = 0;
      let cnt = 0;
      for (let i = startIdx; i < parts.length; i++) {
        const expr = parts[i];
        const sign = expr.startsWith('-') ? -1 : 1;
        const k = (expr.startsWith('+') || expr.startsWith('-')) ? expr.slice(1) : expr;
        const raw = resolveKey(k);
        if (raw === undefined || raw === null) continue;
        const v = Number(raw);
        if (Number.isFinite(v)) {
          sum += sign * v;
          cnt++;
        }
      }
      if (isAvg) {
        state.calcs[name] = cnt > 0 ? (sum / cnt) : undefined;
      } else {
        state.calcs[name] = Math.round(sum);
      }
    });
  }

  function formatVal(val, fmt, mapAttr) {
    if (val === undefined || val === null) return '–';
    if (mapAttr) {
      try {
        if (mapAttr.startsWith('{')) {
          const obj = JSON.parse(mapAttr);
          const k = String(val);
          if (k in obj) return obj[k];
        } else {
          for (const pair of mapAttr.split('|')) {
            const [k, v] = pair.split(':');
            if (String(val) === k) return v;
          }
        }
      } catch {}
    }
    switch (fmt) {
      case 'temp': return `${Number(val).toFixed(1)}°C`;
      case 'humid': return `${Math.round(Number(val))}%`;
      case 'watt': return `${Math.round(Number(val))} W`;
      case 'power': return `${Math.round(Number(val))}`;
      case 'mb': {
        const mb = Number(val);
        return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB frei` : `${Math.round(mb)} MB frei`;
      }
      case 'pct': {
        const num = Number(val);
        return `${Math.round(num <= 1 ? num * 100 : num)}%`;
      }
      case 'alarm': return val ? 'Alarm!' : 'Ruhig';
      default: return String(val);
    }
  }

  function hslToHex(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = n => {
      const k = (n + h / 30) % 12;
      const c = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  function lampColor(devId) {
    const hue = resolveKey(`${devId}:light_hue`);
    const sat = resolveKey(`${devId}:light_saturation`);
    if (typeof hue === 'number' && typeof sat === 'number' && sat > 0.08) {
      return hslToHex(hue * 360, sat, 0.56);
    }
    return '#fbbf24';
  }

  function applySceneColors() {
    document.querySelectorAll('.tile.scene').forEach(tile => {
      const key = tile.dataset.flowrun || tile.dataset.macro || '';
      const color = SCENE_COLORS[key];
      if (!color) return;
      tile.style.borderColor = '';
      tile.style.background = '';
      const ico = tile.querySelector('.t-ico');
      if (ico) ico.style.color = color;
    });
  }

  function updateClock() {
    const _t = typeof window.t === 'function' ? window.t : (k, f) => f;
    const now = new Date();
    const h = now.getHours();
    const greetText = h < 11 ? _t('greet.morning', 'Guten Morgen') : h < 18 ? _t('greet.day', 'Willkommen') : _t('greet.evening', 'Guten Abend');
    document.querySelectorAll('[data-greet]').forEach(el => {
      const name = el.dataset.greet || '';
      el.textContent = name ? `${greetText}, ${name}` : `${greetText} ${_t('greet.home', 'Zuhause')}`;
    });
    const locale = (typeof window.getCurrentLanguage === 'function' && window.getCurrentLanguage() === 'en') ? 'en-US' : 'de-DE';
    const t = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    const d = now.toLocaleDateString(locale, { weekday: 'long', day: '2-digit', month: 'long' });
    document.querySelectorAll('[data-clock]').forEach(el => {
      const mode = el.dataset.clock;
      if (mode === 'time') el.textContent = t;
      else if (mode === 'date') el.textContent = d;
      else el.textContent = `${t} · ${d}`;
    });
  }

  function renderAll() {
    computeCalcs();
    applySceneColors();

    document.querySelectorAll('[data-live]').forEach(el => {
      if (el.tagName === 'INPUT') return;
      const key = el.dataset.live || '';
      const val = resolveKey(key);
      el.textContent = formatVal(val, el.dataset.fmt || '', el.dataset.map || '');
      const rowVal = el.closest('.row .v');
      if (rowVal) {
        el.classList.remove('mz-row-pill', 'is-ok', 'is-warn', 'is-bad', 'is-info', 'is-muted');
        const cap = key.split(':')[1] || '';
        if (/^alarm_/.test(cap) && val !== undefined && val !== null) {
          el.classList.add('mz-row-pill', val ? 'is-bad' : 'is-ok');
        } else if (cap === 'measure_battery' && Number.isFinite(Number(val))) {
          const pct = Number(val);
          el.classList.add('mz-row-pill', pct >= 50 ? 'is-ok' : (pct >= 20 ? 'is-warn' : 'is-bad'));
        } else if (cap === 'windowcoverings_set' && Number.isFinite(Number(val))) {
          el.classList.add('mz-row-pill', Number(val) > 0.05 ? 'is-info' : 'is-muted');
        }
      }
    });

    document.querySelectorAll('[data-show-if]').forEach(el => {
      const parts = el.dataset.showIf.split(':');
      const v = resolveKey(`${parts[0]}:${parts[1]}`);
      let show = false;
      if (parts[2] === 'truthy') show = Boolean(v);
      else if (parts[2] === 'gt') show = Number(v) > Number(parts[3] || 0);
      else show = String(v) === parts[2];
      el.style.display = show ? '' : 'none';
    });

    document.querySelectorAll('[data-active-group]').forEach(grp => {
      const items = Array.from(grp.querySelectorAll('.active-item'));
      const anyVisible = items.some(it => it.style.display !== 'none');
      const emptyEl = grp.querySelector('.active-empty');
      if (emptyEl) emptyEl.style.display = anyVisible ? 'none' : '';
    });

    document.querySelectorAll('[data-count]').forEach(el => {
      const [idsPart, cap] = el.dataset.count.split('|');
      const ids = idsPart.split(',').filter(Boolean);
      const activeNames = [];
      let n = 0;
      ids.forEach(id => {
        const key = id.startsWith('__') ? id : `${id}:${cap}`;
        if (resolveKey(key)) {
          n++;
          const nmEl = el.querySelector(`[data-nm="${id}"]`);
          activeNames.push(nmEl ? nmEl.textContent : (state.devices[id]?.name || id));
        }
      });
      const w0 = el.dataset.w0 || '0';
      const w1 = el.dataset.w1 || '1';
      const wn = el.dataset.wn || '{n}';
      const text = (n === 0 ? w0 : n === 1 ? w1 : wn)
        .replace('{n}', String(n))
        .replace('{names}', activeNames.join(', '));
      const statN = el.querySelector('.stat-n');
      if (statN) statN.textContent = String(n);
      const c2x = el.querySelector('.c2-x');
      if (c2x) c2x.textContent = text;
      const s2c = el.querySelector('.s2-c');
      if (s2c) s2c.textContent = text;
      const sbl = el.querySelector('.sb-l');
      if (sbl) sbl.textContent = n === 1 ? 'Licht an' : 'Lichter an';
      if (el.classList.contains('s2') || el.classList.contains('chip2')) el.classList.toggle('on', n > 0);
      if (el.classList.contains('home')) document.querySelector('.hero.has-home')?.classList.toggle('lit', n > 0);
    });

    document.querySelectorAll('.chip2[data-tones]').forEach(el => {
      const liveEl = el.querySelector('[data-live]');
      if (!liveEl) return;
      const val = Number(resolveKey(liveEl.dataset.live));
      if (!Number.isFinite(val)) return;
      let tone = '';
      el.dataset.tones.split(',').forEach(pair => {
        const [thr, col] = pair.split('|');
        if (val >= Number(thr)) tone = col;
      });
      if (tone) {
        el.style.setProperty('--c2', tone);
        el.classList.add('c2-t');
        const m = tone.match(/--(ok|warn|bad|info)\b/);
        if (m) el.dataset.c2Tone = m[1];
        else delete el.dataset.c2Tone;
      } else {
        el.style.removeProperty('--c2');
        el.classList.remove('c2-t');
        delete el.dataset.c2Tone;
      }
    });

    document.querySelectorAll('[data-dial]').forEach(el => {
      const raw = resolveKey(el.dataset.dial);
      const val = Number(raw);
      const has = raw !== undefined && raw !== null && Number.isFinite(val);
      el.classList.toggle('d-has', has);
      if (!has) return;
      const min = Number(el.dataset.min || 0);
      const max = Number(el.dataset.max || 100);
      const pct = Math.max(0, Math.min(100, ((val - min) / (max - min || 1)) * 100));
      const path = el.querySelector('.d-val');
      if (path) path.setAttribute('stroke-dasharray', `${pct.toFixed(1)} 200`);
      if (el.dataset.zones) {
        let zCol = '';
        for (const z of el.dataset.zones.split('|')) {
          const [lim, col] = z.split(':');
          zCol = col;
          if (val <= Number(lim)) break;
        }
        if (zCol) {
          if (path) path.style.stroke = zCol;
          const zonePath = el.querySelector('.d-zone');
          if (zonePath) zonePath.style.stroke = zCol;
        }
      }
    });

    document.querySelectorAll('[data-device][data-cap]').forEach(el => {
      const devId = el.dataset.device;
      const cap = el.dataset.cap;
      const rawVal = resolveKey(`${devId}:${cap}`);
      const isBlind = cap === 'windowcoverings_set';
      const blindPct = isBlind && rawVal !== undefined && rawVal !== null ? Math.round(Number(rawVal) <= 1 ? Number(rawVal) * 100 : Number(rawVal)) : null;
      const isOn = isBlind ? (blindPct !== null && blindPct > 5) : Boolean(rawVal);
      if (el.dataset.state !== undefined) el.dataset.state = isOn ? 'on' : 'off';
      el.classList.toggle('on', isOn);
      if (el.dataset.lampcolor) {
        if (isOn) {
          el.classList.add('lamp-c');
          el.style.setProperty('--lamp', lampColor(el.dataset.lampcolor));
        } else {
          el.classList.remove('lamp-c');
          el.style.removeProperty('--lamp');
        }
      }
      const st = el.querySelector('.t-st');
      if (st) {
        if (isBlind) {
          st.textContent = blindPct === null ? '–' : (blindPct >= 99 ? 'Offen' : (blindPct <= 1 ? 'Zu' : `${blindPct}%`));
        } else if (el.dataset.dim) {
          const dVal = Number(resolveKey(el.dataset.dim)) || 0;
          st.textContent = isOn ? `${Math.round(dVal <= 1 ? dVal * 100 : dVal)}%` : 'Aus';
          const fill = el.querySelector('.t-fill');
          if (fill) fill.style.height = isOn ? `${Math.round(dVal <= 1 ? dVal * 100 : dVal)}%` : '0%';
        } else {
          st.textContent = isOn ? 'An' : 'Aus';
        }
      }
    });

    document.querySelectorAll('input.slider[data-device][data-cap]').forEach(inp => {
      const val = resolveKey(`${inp.dataset.device}:${inp.dataset.cap}`);
      if (val === undefined || val === null) return;
      const scale = Number(inp.dataset.scale || 1);
      const uiVal = Math.round(Number(val) / scale);
      if (document.activeElement !== inp) inp.value = String(uiVal);
      const valSpan = inp.parentElement?.querySelector('.slider-val');
      if (valSpan) valSpan.textContent = `${uiVal}${inp.dataset.unit || ''}`;
    });

    document.querySelectorAll('[data-segfor]').forEach(seg => {
      const cur = String(resolveKey(seg.dataset.segfor) ?? '');
      seg.querySelectorAll('button[data-set]').forEach(btn => btn.classList.toggle('on', btn.dataset.set === cur));
    });

    document.querySelectorAll('[data-ag]').forEach(ag => {
      const items = Array.from(ag.querySelectorAll('[data-ag-item]'));
      const triggered = items.filter(it => Boolean(resolveKey(it.dataset.live))).map(it => it.dataset.name);
      const line = ag.querySelector('.ag-x');
      if (line) {
        line.textContent = triggered.length
          ? (ag.dataset.agAlarm || '{names}').replace('{names}', triggered.join(', '))
          : (ag.dataset.agOk || 'Alles ruhig');
      }
      const hasAlert = triggered.length > 0;
      ag.classList.toggle('is-alarm', hasAlert);
      ag.classList.toggle('ag-ok', !hasAlert);
      ag.classList.toggle('ag-bad', hasAlert);
    });

    document.querySelectorAll('[data-ppl]').forEach(el => {
      const users = isBridge ? (resolveKey(el.dataset.ppl) || []) : Object.values(state.users || {});
      if (Array.isArray(users) && users.length) {
        el.innerHTML = users.map(u => `
          <div class="p-row" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0;">
            <span style="display:flex;align-items:center;gap:10px;min-width:0;">
              <span style="width:32px;height:32px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:${u.present ? 'var(--on-tint,rgba(20,184,166,.16))' : 'rgba(255,255,255,.06)'};color:${u.present ? 'var(--on,#5eead4)' : 'var(--muted)'};flex:0 0 auto;">
                <svg class="i" style="width:16px;height:16px;" viewBox="0 0 24 24"><use href="#i-user"></use></svg>
              </span>
              <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${u.name}</span>
            </span>
            <span style="display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${u.present ? 'rgba(48,209,88,.16)' : 'rgba(255,255,255,.06)'};color:${u.present ? '#86efac' : 'var(--muted)'};">
              <svg class="i" style="width:13px;height:13px;" viewBox="0 0 24 24"><use href="#${u.present ? 'i-home' : 'i-route'}"></use></svg>
              ${u.present ? 'Daheim' : 'Unterwegs'}
            </span>
          </div>
        `).join('');
      } else {
        el.innerHTML = '<div class="muted">Keine Benutzerdaten</div>';
      }
    });

    document.querySelectorAll('[data-attention]').forEach(el => {
      const list = el.querySelector('.attn-list') || el;
      if (isBridge) {
        const attn = resolveKey(el.dataset.attention);
        if (Array.isArray(attn) && attn.length) {
          list.innerHTML = attn.map(a => `<div class="attn-row"><span>${a.name || a.title || 'Hinweis'}</span><b>${a.value ?? ''}</b></div>`).join('');
          return;
        }
      }
      const low = Object.values(state.devices).filter(d => d.capabilitiesObj?.measure_battery?.value < 20);
      if (low.length) {
        list.innerHTML = low.map(d => `
          <div class="attn-row" style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;">
            <span style="display:flex;align-items:center;gap:8px;color:var(--warn);">
              <svg class="i" style="width:16px;height:16px;" viewBox="0 0 24 24"><use href="#i-battery"></use></svg>
              ${d.name}
            </span>
            <b>${d.capabilitiesObj.measure_battery.value}%</b>
          </div>
        `).join('');
      } else {
        list.innerHTML = `
          <div class="attn-ok" style="gap:12px;padding:4px 0;">
            <div class="attn-ic" style="display:flex;align-items:center;justify-content:center;background:rgba(48,209,88,.16);color:#86efac;">
              <svg class="i" style="width:20px;height:20px;" viewBox="0 0 24 24"><use href="#i-check"></use></svg>
            </div>
            <div>
              <b style="display:block;font-size:15px;">Alles OK</b>
              <span class="muted" style="font-size:12px;">Alle Systeme &amp; Batterien OK</span>
            </div>
          </div>
        `;
      }
    });

    const INSIGHTS_RES = {
      today: 'today',
      '24h': 'last24Hours',
      '7d': 'last7Days',
      '31d': 'last31Days'
    };
    const RANGE_LABELS = {
      today: 'Heute',
      '24h': '24h',
      '7d': '7 Tage',
      '31d': '30 Tage'
    };

    async function fetchSeriesPoints(hkey, resName) {
      const devCaps = [];
      hkey.split(',').forEach(part => {
        const clean = part.replace(/^sum:/, '').replace(/^[+-]/, '');
        const m = clean.match(/^([0-9a-f-]{36}):([a-z0-9_.]+)$/i);
        if (m) devCaps.push({ devId: m[1], cap: m[2] });
      });
      if (!devCaps.length) return [];

      const seriesList = await Promise.all(devCaps.map(async ({ devId, cap }) => {
        const uri = `homey:device:${devId}`;
        const suffixes = cap === 'measure_power' ? ['energy_power', 'measure_power'] : [cap];
        for (const logSuffix of suffixes) {
          try {
            const logId = `${uri}:${logSuffix}`;
            const data = await restApi(`/api/manager/insights/log/${encodeURIComponent(uri)}/${encodeURIComponent(logId)}/entry?resolution=${encodeURIComponent(resName)}`);
            const rows = Array.isArray(data) ? data : (Array.isArray(data?.values) ? data.values : []);
            const pts = rows
              .map(r => ({ t: new Date(r.t).getTime(), v: Number(r.v) }))
              .filter(p => Number.isFinite(p.t) && Number.isFinite(p.v))
              .sort((a, b) => a.t - b.t);
            if (pts.length) return pts;
          } catch {}
        }
        return [];
      }));

      const nonEmpty = seriesList.filter(s => s.length > 0);
      if (!nonEmpty.length) return [];
      if (nonEmpty.length === 1 && !hkey.startsWith('sum:')) return nonEmpty[0];

      const minT = Math.min(...nonEmpty.map(s => s[0].t));
      const maxT = Math.max(...nonEmpty.map(s => s[s.length - 1].t));
      const buckets = Math.min(96, Math.max(24, Math.max(...nonEmpty.map(s => s.length))));
      const span = Math.max(1, maxT - minT);
      const idxs = nonEmpty.map(() => 0);
      const combined = [];

      for (let b = 0; b < buckets; b++) {
        const t = buckets === 1 ? maxT : minT + (span * b) / (buckets - 1);
        let sum = 0;
        nonEmpty.forEach((s, si) => {
          while (idxs[si] + 1 < s.length && s[idxs[si] + 1].t <= t) idxs[si]++;
          sum += s[idxs[si]].v;
        });
        combined.push({ t, v: Math.round(sum * 10) / 10 });
      }
      return combined;
    }

    async function fetchInsightsHistory(histEl, force = false) {
      if (!state.token || isBridge || !histEl) return;
      const spec = histEl.dataset.history || '';
      const range = histEl.dataset.range || '24h';
      const cacheKey = `${spec}|${range}`;
      const existing = state.insightsCache[cacheKey];
      if (!force && existing && (existing.loading || (Date.now() - existing.ts < 60000))) return;

      const legs = Array.from(histEl.querySelectorAll('.h-leg[data-hkey]'));
      const keys = legs.length ? legs.map(l => l.dataset.hkey) : [spec];
      const resName = INSIGHTS_RES[range] || 'last24Hours';
      state.insightsCache[cacheKey] = { loading: true, ts: existing?.ts || 0, series: existing?.series || {} };

      try {
        const results = await Promise.all(keys.map(k => fetchSeriesPoints(k, resName)));
        const series = {};
        keys.forEach((k, i) => { series[k] = results[i]; });
        state.insightsCache[cacheKey] = { loading: false, ts: Date.now(), series };
        renderAll();
      } catch {
        state.insightsCache[cacheKey] = { loading: false, ts: Date.now(), series: existing?.series || {} };
        renderAll();
      }
    }

    // Moderne Smooth-Area-Charts (Bezier + Gradient + Grid + Endpunkt)
    document.querySelectorAll('.hist[data-history]').forEach(el => {
      const svg = el.querySelector('.h-plot svg');
      if (!svg) return;
      const note = el.querySelector('.h-note');
      const range = el.dataset.range || '24h';
      const cardTitle = el.closest('.card')?.querySelector('h2 span');
      if (cardTitle) {
        const base = cardTitle.textContent.replace(/\s*\([^)]*\)\s*$/, '');
        cardTitle.textContent = `${base} (${RANGE_LABELS[range] || range})`;
      }

      const cacheKey = `${el.dataset.history || ''}|${range}`;
      const cachedInsights = state.insightsCache[cacheKey];
      if (!cachedInsights || (!cachedInsights.loading && Date.now() - cachedInsights.ts >= 60000)) {
        fetchInsightsHistory(el);
      }

      const nowMs = Date.now();
      let cutoff = 0;
      if (range === 'today') {
        const d = new Date(); d.setHours(0, 0, 0, 0); cutoff = d.getTime();
      } else if (range === '24h') {
        cutoff = nowMs - 24 * 3600 * 1000;
      } else if (range === '7d') {
        cutoff = nowMs - 7 * 24 * 3600 * 1000;
      } else if (range === '31d') {
        cutoff = nowMs - 31 * 24 * 3600 * 1000;
      }

      const resolveHistoryLive = hkey => {
        if (!hkey) return NaN;
        if (hkey.startsWith('sum:')) {
          let sum = 0;
          let found = false;
          hkey.split(',').forEach(part => {
            const clean = part.replace(/^sum:/, '').replace(/^[+-]/, '');
            const m = clean.match(/^([0-9a-f-]{36}):([a-z0-9_.]+)$/i);
            if (m) {
              const v = resolveKey(`${m[1]}:${m[2]}`);
              if (v !== undefined && v !== null && Number.isFinite(Number(v))) {
                sum += Number(v);
                found = true;
              }
            }
          });
          return found ? Math.round(sum * 10) / 10 : NaN;
        }
        const v = resolveKey(hkey);
        return (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) ? Number(v) : NaN;
      };

      const legs = Array.from(el.querySelectorAll('.h-leg[data-hkey]'));
      const focusKey = legs.length > 1 ? (el.dataset.focusKey || '') : '';
      const seriesList = legs.map((leg, idx) => {
        const hkey = leg.dataset.hkey || '';
        const isFocused = !focusKey || focusKey === hkey;
        leg.classList.toggle('is-focus', Boolean(focusKey && focusKey === hkey));
        leg.classList.toggle('is-dim', Boolean(focusKey && focusKey !== hkey));
        leg.style.cursor = legs.length > 1 ? 'pointer' : '';
        let pts = (cachedInsights?.series?.[hkey] || []).slice();
        if (pts.length < 2 && hkey.startsWith('sum:')) {
          pts = state.powerHistory.filter(p => p.t >= cutoff).slice();
        }
        const liveVal = resolveHistoryLive(hkey);
        if (Number.isFinite(liveVal) && pts.length > 0) {
          pts.push({ t: nowMs, v: liveVal });
        }
        const unit = leg.dataset.unit || (leg.dataset.hfmt === 'watt' ? ' W' : '');
        const isWatt = leg.dataset.hfmt === 'watt' || unit.trim() === 'W';
        const palette = ['#3b82f6', '#ff9f0a', '#30d158', '#a855f7', '#ec4899'];
        const color = leg.dataset.color || palette[idx % palette.length];
        return { leg, hkey, pts, liveVal, unit, isWatt, color, visible: isFocused };
      });

      const validSeries = seriesList.filter(s => s.visible && s.pts.length >= 2);
      const ymax = el.querySelector('.h-ymax');
      const ymin = el.querySelector('.h-ymin');
      const axis = el.querySelector('.h-axis');
      const plot = svg.closest('.h-plot');
      const oldDot = plot?.querySelector('.mz-chart-dot');

      const waiting = !validSeries.length && Boolean(state.insightsCache[cacheKey]?.loading);
      if (plot && plot.classList.contains('is-wait') !== waiting) plot.classList.toggle('is-wait', waiting);
      if (!validSeries.length) {
        svg.innerHTML = '';
        if (oldDot) oldDot.style.display = 'none';
        if (ymax) ymax.textContent = '';
        if (ymin) ymin.textContent = '';
        seriesList.forEach(s => { const st = s.leg.querySelector('.h-stats'); if (st) st.textContent = ''; });
        if (axis) axis.innerHTML = '';
        if (note) { note.style.display = ''; note.textContent = waiting ? 'Lade Verlaufsdaten…' : 'Sammle Live-Verlaufsdaten…'; }
        return;
      }
      if (note) note.style.display = 'none';

      const allVals = validSeries.flatMap(s => s.pts.map(p => p.v));
      const allTimes = validSeries.flatMap(s => s.pts.map(p => p.t));
      const minT = Math.min(...allTimes);
      const maxT = Math.max(...allTimes);
      const tSpan = Math.max(1, maxT - minT);

      const isWattChart = validSeries.some(s => s.isWatt) || (el.dataset.history || '').includes('min:0');
      const rawMin = Math.min(...allVals);
      const rawMax = Math.max(...allVals);
      const minV = isWattChart ? 0 : Math.floor(rawMin - 1);
      const maxV = isWattChart ? Math.max(20, Math.ceil(rawMax * 1.15)) : Math.max(minV + 2, Math.ceil(rawMax + 1));
      const vSpan = Math.max(1, maxV - minV);
      const unitLabel = validSeries[0].unit || (isWattChart ? ' W' : '');

      let defsHtml = '';
      let pathsHtml = '';
      let lastPt = null;

      validSeries.forEach((s, si) => {
        const coords = s.pts.map(p => ({
          x: ((p.t - minT) / tSpan) * 300,
          y: 110 - ((p.v - minV) / vSpan) * 96
        }));
        let lineD = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
        for (let i = 1; i < coords.length; i++) {
          const p0 = coords[i - 1], p1 = coords[i];
          const cx = ((p0.x + p1.x) / 2).toFixed(1);
          lineD += ` C ${cx},${p0.y.toFixed(1)} ${cx},${p1.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
        }
        if (validSeries.length === 1) {
          const gradId = `mzGrad-${si}-${Math.random().toString(36).slice(2, 6)}`;
          const strokeId = `mzStroke-${si}-${Math.random().toString(36).slice(2, 6)}`;
          defsHtml += `
            <linearGradient id="${strokeId}" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#3b82f6"/>
              <stop offset="55%" stop-color="#4f46e5"/>
              <stop offset="100%" stop-color="#8b5cf6"/>
            </linearGradient>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.48"/>
              <stop offset="100%" stop-color="#172554" stop-opacity="0.0"/>
            </linearGradient>
          `;
          pathsHtml += `<path d="${lineD} L 300,118 L 0,118 Z" fill="url(#${gradId})"/>`;
          pathsHtml += `<path d="${lineD}" fill="none" stroke="url(#${strokeId})" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linecap="round"/>`;
          lastPt = coords[coords.length - 1];
        } else {
          pathsHtml += `<path d="${lineD}" fill="none" stroke="${s.color}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linecap="round"/>`;
        }
      });

      svg.innerHTML = `
        <defs>${defsHtml}</defs>
        <line x1="0" y1="30" x2="300" y2="30" stroke="rgba(148,163,184,0.10)" stroke-dasharray="3 3"/>
        <line x1="0" y1="70" x2="300" y2="70" stroke="rgba(148,163,184,0.10)" stroke-dasharray="3 3"/>
        ${pathsHtml}
      `;

      if (plot) {
        if (lastPt) {
          let dot = oldDot;
          if (!dot) {
            dot = document.createElement('span');
            dot.className = 'mz-chart-dot';
            plot.appendChild(dot);
          }
          dot.style.left = `${(lastPt.x / 300) * 100}%`;
          dot.style.top = `${(lastPt.y / 120) * 100}%`;
          dot.style.display = '';
        } else if (oldDot) {
          oldDot.style.display = 'none';
        }
      }

      if (ymax) ymax.textContent = `${maxV}${unitLabel}`;
      if (ymin) ymin.textContent = `${minV}${unitLabel}`;
      seriesList.forEach(s => {
        const st = s.leg.querySelector('.h-stats');
        if (!st) return;
        if (!s.pts.length) { st.textContent = ''; return; }
        const vals = s.pts.map(p => p.v);
        const cur = vals[vals.length - 1];
        const pk = Math.max(...vals);
        const fmt = v => s.isWatt ? `${Math.round(v)} W` : `${Number(v).toFixed(1)}${s.unit}`;
        st.textContent = `Aktuell ${fmt(cur)} · Peak ${fmt(pk)}`;
      });
      if (axis) {
        const fmtT = ts => (range === '7d' || range === '31d')
          ? new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
          : new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        axis.innerHTML = `<span>${fmtT(minT)}</span><span>${fmtT(minT + tSpan / 2)}</span><span>${fmtT(maxT)}</span>`;
      }
    });

    // Sparklines für Raumtemperaturen
    document.querySelectorAll('svg[data-spark]').forEach(svg => {
      const key = svg.dataset.spark;
      const arr = state.tempHistory[key] || [];
      if (arr.length < 2) return;
      const minT = Math.min(...arr) - 0.3;
      const maxT = Math.max(...arr) + 0.3;
      const pts = arr.map((v, i) => `${((i / (arr.length - 1)) * 100).toFixed(1)},${(22 - ((v - minT) / (maxT - minT || 1)) * 18).toFixed(1)}`).join(' ');
      const poly = svg.querySelector('polyline');
      if (poly) poly.setAttribute('points', pts);
    });

    // Wetter rendern
    if (state.weather) {
      const curTemp = document.querySelector('[data-live="__weather:temperature"]');
      const curState = document.querySelector('[data-live="__weather:state"]');
      if (curTemp) curTemp.textContent = `${state.weather.temp.toFixed(1)}°C`;
      if (curState) curState.textContent = state.weather.label;
      document.querySelectorAll('.sv-wx').forEach(el => {
        el.textContent = `${state.weather.temp.toFixed(1)}°C · ${state.weather.label}`;
      });
      // Live-Wetter-Pill oben rechts im Hero-Header einhängen / aktualisieren
      const heroTop = document.querySelector('.hero .hero-top');
      if (heroTop) {
        let wxPill = heroTop.querySelector('.mz-hero-wx');
        if (!wxPill) {
          wxPill = document.createElement('button');
          wxPill.type = 'button';
          wxPill.className = 'mz-hero-wx';
          wxPill.title = 'Zur Wettervorhersage';
          wxPill.addEventListener('click', () => {
            const fc = document.querySelector('.k-forecast');
            if (fc) fc.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
          heroTop.appendChild(wxPill);
        }
        const ico = state.weather.icon || 'i-cloudsun';
        wxPill.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#${ico}"></use></svg><b>${state.weather.temp.toFixed(1)}°C</b><span>${state.weather.label}</span>`;
      }
      document.querySelectorAll('.fc-days').forEach(box => {
        box.innerHTML = state.weather.days.map(d => `
          <div class="fc-day">
            <span class="fc-d">${d.day}</span>
            <span class="fc-i"><svg class="i" viewBox="0 0 24 24"><use href="#${d.icon}"></use></svg></span>
            <span class="fc-max">${d.max}°</span>
            <span class="fc-min">${d.min}°</span>
          </div>
        `).join('');
      });
    }

    document.querySelectorAll('[data-status="__attention:all"]').forEach(hs => {
      const homeyOk = Boolean(state.token);
      const haOk = Boolean(normalizeHaUrl(state.haUrl) && state.haToken);
      hs.classList.toggle('ok', homeyOk || haOk);
      const x = hs.querySelector('.hs-x');
      if (x) {
        if (isBridge) x.textContent = 'Echtzeit (SSE)';
        else {
          const parts = [];
          if (homeyOk) parts.push(restWsAuthed ? 'Homey (Echtzeit)' : 'Homey (Verbunden)');
          if (haOk) parts.push(state.haWsAuthed ? 'HA (Echtzeit)' : 'HA (Verbunden)');
          x.textContent = parts.length ? parts.join(' · ') : 'Token über ⚙️ setzen';
        }
      }
    });

    // Schutz aktiv + Bewegung -> auffälliges Alarm-Banner + Puls-Vignette
    const secCfg = getLocalDashCfg().security || {};
    const secLogicId = secCfg.logicId || '';
    const secVarLoaded = Boolean(secLogicId && state.logic[secLogicId]);
    const secActive = Boolean(secLogicId && resolveKey(`__logic:${secLogicId}`));
    document.querySelector('.hero.has-home')?.classList.toggle('sec-armed', secActive);
    if (secCfg.flowOn) {
      document.querySelectorAll(`[data-flowrun="${secCfg.flowOn}"]`).forEach(b => {
        const on = secVarLoaded && secActive;
        b.classList.add('sec-on');
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    if (secCfg.flowOff) {
      document.querySelectorAll(`[data-flowrun="${secCfg.flowOff}"]`).forEach(b => {
        const on = secVarLoaded && !secActive;
        b.classList.add('sec-off');
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    document.querySelectorAll('.mz-inline-stack').forEach(el => {
      el.style.borderColor = secActive ? 'rgba(48,209,88,.48)' : '';
      const num = el.querySelector('.k-metrics .metric .n');
      if (num) num.style.color = secActive ? '#4ade80' : '#fca5a5';
    });
    const motionHits = Array.isArray(secCfg.sensors) && secCfg.sensors.length
      ? secCfg.sensors.map(s => resolveKey(`${s.id}:${s.cap || 'alarm_motion'}`) ? s.name : null).filter(Boolean)
      : Object.values(state.devices || {}).filter(d => {
          const c = d?.capabilitiesObj;
          return c && (c.alarm_motion?.value || c.alarm_presence?.value);
        }).map(d => d.name || 'Sensor');
    const alarmTriggered = secActive && motionHits.length > 0;
    document.body.classList.toggle('mz-alarm-active', alarmTriggered);
    const roomsEl = document.getElementById('mz-alarm-rooms');
    if (roomsEl && alarmTriggered) {
      roomsEl.textContent = `Ausgelöst in: ${motionHits.join(' · ')}`;
    }

    // Dezente Status-Pills auf dem Uhr-Startbildschirm (.dash-saver)
    const svPills = document.getElementById('sv-pills');
    if (svPills) {
      const saverCfg = getLocalDashCfg().saver || {};
      const allDevs = Object.values(state.devices || {});
      const inTemp = saverCfg.tempKey
        ? resolveKey(saverCfg.tempKey)
        : allDevs.find(d => typeof d?.capabilitiesObj?.measure_temperature?.value === 'number')?.capabilitiesObj?.measure_temperature?.value;
      const watt = resolveKey('__calc:gesamt_watt');
      const blinds = saverCfg.blindsKey
        ? resolveKey(saverCfg.blindsKey)
        : allDevs.find(d => typeof d?.capabilitiesObj?.windowcoverings_set?.value === 'number')?.capabilitiesObj?.windowcoverings_set?.value;
      const lampIds = Array.isArray(saverCfg.lampIds) && saverCfg.lampIds.length
        ? saverCfg.lampIds
        : allDevs.filter(d => d?.class === 'light' || d?.virtualClass === 'light').map(d => d.id);
      const lampsOn = lampIds.filter(id => Boolean(resolveKey(`${id}:onoff`))).length;
      const tempTxt = inTemp !== undefined && inTemp !== null ? `${Number(inTemp).toFixed(1)}°C innen` : '–';
      const lampsTxt = lampsOn === 0 ? 'Lichter aus' : lampsOn === 1 ? '1 Licht an' : `${lampsOn} Lichter an`;
      const wattTxt = watt !== undefined ? `${Math.round(watt)} W` : '– W';
      const blindsTxt = blinds !== undefined && blinds !== null ? `Rollade ${Math.round(Number(blinds) <= 1 ? Number(blinds) * 100 : Number(blinds))}%` : 'Rollade –';
      state.lock = { inTemp, armed: secActive, alarm: alarmTriggered, rooms: motionHits };
      const secCls = alarmTriggered ? 'warn' : (secActive ? 'ok' : '');
      const secTxt = alarmTriggered ? `Bewegung: ${motionHits.join(', ')}` : (secActive ? 'Schutz: AKTIV' : 'Schutz: AUS');
      svPills.innerHTML = `
        <span class="sv-pill">🌡️ ${tempTxt}</span>
        <span class="sv-pill">💡 ${lampsTxt}</span>
        <span class="sv-pill">⚡ ${wattTxt}</span>
        <span class="sv-pill">🪟 ${blindsTxt}</span>
        <span class="sv-pill ${secCls}">🛡️ ${secTxt}</span>
      `;
    }

    // Überwachungs-Protokoll ([data-timeline])
    document.querySelectorAll('[data-timeline]').forEach(el => {
      const max = Number(el.dataset.max || 8);
      const items = state.secTimeline.slice(0, max);
      if (!items.length) {
        el.innerHTML = '<div class="muted" style="padding:6px 0">Keine Ereignisse seit Öffnen aufgezeichnet</div>';
        return;
      }
      el.innerHTML = items.map(it => `
        <div class="tl-row" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:13px;">
          <span style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span style="width:7px;height:7px;border-radius:50%;background:${it.tone || 'var(--on)'};flex:0 0 auto;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${it.text}</span>
          </span>
          <span class="muted" style="font-size:12px;font-variant-numeric:tabular-nums;flex:0 0 auto;">${it.time}</span>
        </div>
      `).join('');
    });

    if (typeof window.updateSmartDashboard === 'function') window.updateSmartDashboard();

    async function fetchTodayEnergy() {
      if (!state.token || isBridge) return;
      const te = state.todayEnergy;
      if (te.loading || (Date.now() - te.ts < 60000 && te.kwh !== null)) return;
      te.loading = true;
      try {
        const d = new Date();
        const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        let kwh = null;
        for (const ep of [
          `/api/manager/energy/report/day?date=${todayStr}`,
          `/api/manager/energy/report/day`
        ]) {
          try {
            const rep = await restApi(ep);
            if (typeof rep?.electricity?.consumedPeriod === 'number') {
              kwh = rep.electricity.consumedPeriod;
              break;
            }
          } catch {}
        }
        if (kwh === null) {
          const meterDevs = Object.values(state.devices || {}).filter(dev => dev?.capabilitiesObj?.meter_power);
          if (meterDevs.length) {
            const deltas = await Promise.all(meterDevs.map(async dev => {
              try {
                const uri = `homey:device:${dev.id}`;
                const logId = `${uri}:meter_power`;
                const data = await restApi(`/api/manager/insights/log/${encodeURIComponent(uri)}/${encodeURIComponent(logId)}/entry?resolution=today`);
                const rows = Array.isArray(data) ? data : (Array.isArray(data?.values) ? data.values : []);
                const nums = rows.map(r => Number(r.v)).filter(Number.isFinite);
                if (nums.length >= 2) return Math.max(0, nums[nums.length - 1] - nums[0]);
              } catch {}
              return 0;
            }));
            kwh = deltas.reduce((a, b) => a + b, 0);
          }
        }
        state.todayEnergy = { loading: false, ts: Date.now(), kwh: kwh ?? 0 };
        renderAll();
      } catch {
        state.todayEnergy = { loading: false, ts: Date.now(), kwh: te.kwh ?? 0 };
      }
    }

    document.querySelectorAll('[data-today]').forEach(el => {
      const te = state.todayEnergy;
      if (!te.loading && (Date.now() - te.ts >= 60000 || te.kwh === null)) {
        fetchTodayEnergy();
      }
      const energyCfg = getLocalDashCfg().energy || {};
      const allDevs = Object.values(state.devices || {});
      const wattNow = typeof state.calcs.gesamt_watt === 'number' ? Math.round(state.calcs.gesamt_watt) : null;
      const powerIds = Array.isArray(energyCfg.powerIds) && energyCfg.powerIds.length
        ? energyCfg.powerIds
        : allDevs.filter(d => d?.capabilitiesObj?.measure_power).map(d => d.id);
      const activePowerDevs = powerIds.filter(id => Number(resolveKey(`${id}:measure_power`) || 0) >= 0.5).length;
      if (te.kwh === null) {
        if (!state.token && !state.haToken) {
          el.innerHTML = '<div class="muted">Bridge über ⚙️ verbinden</div>';
        }
        return;
      }
      const palette = ['#3b82f6', '#30d158', '#ff9f0a', '#f43f5e', '#a78bfa', '#38bdf8'];
      const rooms = Array.isArray(energyCfg.rooms) && energyCfg.rooms.length
        ? energyCfg.rooms.map(r => ({
            name: r.name,
            color: r.color,
            w: (r.ids || []).reduce((sum, id) => sum + Number(resolveKey(`${id}:measure_power`) || 0), 0)
          }))
        : (() => {
            const byName = new Map();
            allDevs.filter(d => d?.capabilitiesObj?.measure_power).forEach(d => {
              const rName = d.zoneName || d.name || 'Geräte';
              byName.set(rName, (byName.get(rName) || 0) + Number(d.capabilitiesObj.measure_power.value || 0));
            });
            return Array.from(byName.entries()).slice(0, 6).map(([name, w], i) => ({
              name,
              color: palette[i % palette.length],
              w
            }));
          })();
      const totalRoomW = rooms.reduce((s, r) => s + Math.max(0, r.w), 0);
      const barSegs = totalRoomW > 0
        ? rooms.filter(r => r.w > 0).map(r => `<span style="width:${((r.w / totalRoomW) * 100).toFixed(1)}%;background:${r.color}" title="${r.name}: ${Math.round(r.w)} W"></span>`).join('')
        : '<span style="width:100%;background:rgba(148,163,184,.18)"></span>';
      const roomPills = rooms.map(r => `
        <span class="td-rm${r.w >= 0.5 ? ' on' : ''}">
          <i style="background:${r.color}"></i>${r.name} <b>${r.w >= 0.5 && r.w < 1 ? r.w.toFixed(1) : Math.round(r.w)} W</b>
        </span>
      `).join('');
      const kwhStr = te.kwh < 0.1 ? `${Math.round(te.kwh * 1000)}<small>Wh</small>` : `${te.kwh.toFixed(2)}<small>kWh</small>`;
      el.innerHTML = `
        <div class="td td-kwh"><div class="td-l"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-bolt"></use></svg><span>Verbrauch heute</span></div><div class="td-v">${kwhStr}</div></div>
        <div class="td td-now${wattNow > 0 ? ' live' : ''}"><div class="td-l"><span class="td-dot" aria-hidden="true"></span><span>Aktuell</span></div><div class="td-v">${wattNow !== null ? wattNow : '–'}<small>W</small></div></div>
        <div class="td td-cnt"><div class="td-l"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-lamp"></use></svg><span>Verbraucher</span></div><div class="td-v">${activePowerDevs}<small>/ ${powerIds.length}</small></div></div>
        <div class="td-dist">
          <div class="td-bar">${barSegs}</div>
          <div class="td-rooms">${roomPills}</div>
        </div>
      `;
    });

    document.querySelectorAll('.k-vacuum[data-vac-dev]').forEach(card => {
      const devId = card.dataset.vacDev;
      const isCleaning = Boolean(resolveKey(`${devId}:is_cleaning`));
      const isPaused = Boolean(resolveKey(`${devId}:pause_clean`));
      const isDocked = Boolean(resolveKey(`${devId}:dock`));
      const isStuck = Boolean(resolveKey(`${devId}:alarm_stuck`));
      const isProblem = Boolean(resolveKey(`${devId}:alarm_problem`));
      const isDrying = Boolean(resolveKey(`${devId}:mop_dry_status`));
      const waterEmpty = Boolean(resolveKey(`${devId}:alarm_water_box_empty`));
      const chargeState = String(resolveKey(`${devId}:battery_charging_state`) || '');

      let stText = 'Bereit';
      if (isStuck) stText = 'Blockiert!';
      else if (isProblem) stText = 'Störung!';
      else if (isCleaning) stText = 'Reinigt gerade';
      else if (isPaused) stText = 'Pausiert';
      else if (isDrying) stText = 'Mopp trocknet';
      else if (chargeState === 'charging') stText = 'Lädt in Station';
      else if (isDocked) stText = 'In der Station';

      const stEl = card.querySelector('[data-vac-state]');
      if (stEl) {
        stEl.textContent = stText;
        stEl.style.color = (isStuck || isProblem) ? '#fca5a5' : (isCleaning ? '#60a5fa' : '');
      }
      card.classList.toggle('is-cleaning', isCleaning);

      const lastH = resolveKey(`${devId}:clean_last`);
      const area = resolveKey(`${devId}:clean_area`);
      const durH = resolveKey(`${devId}:clean_time`);
      const subEl = card.querySelector('[data-vac-sub]');
      if (subEl) {
        const parts = [];
        if (Number.isFinite(Number(lastH))) parts.push(`Vor ${Math.round(Number(lastH))} h`);
        if (Number.isFinite(Number(area))) parts.push(`${Number(area).toFixed(1)} m²`);
        if (Number.isFinite(Number(durH))) parts.push(`${Math.round(Number(durH) * 60)} min`);
        if (waterEmpty) parts.push('Wassertank leer');
        subEl.textContent = parts.join(' · ');
      }

      card.querySelector('[data-vac-cap="clean_full"]')?.classList.toggle('on', isCleaning);
      card.querySelector('[data-vac-cap="pause_clean"]')?.classList.toggle('on', isPaused && !isCleaning);
      card.querySelector('[data-vac-cap="cancel_and_dock"]')?.classList.toggle('on', isDocked && !isCleaning);

      card.querySelectorAll('select[data-vac-cap], select[data-vac-auto]').forEach(sel => {
        const cap = sel.dataset.vacCap || sel.dataset.vacAuto;
        const v = resolveKey(`${devId}:${cap}`);
        if (v !== undefined && v !== null && document.activeElement !== sel) {
          sel.value = String(v);
        }
      });
    });

    if (!window.HOMEPLAN_LOCAL?.viewsHtml) {
      const allHomey = Object.values(state.devices || {});
      const allHa = Object.values(state.haEntities || {});
      const hasAnyBridge = allHomey.length > 0 || allHa.length > 0;
      if (typeof state.calcs.gesamt_watt !== 'number') {
        const sumH = allHomey.reduce((s, d) => s + Number(d?.capabilitiesObj?.measure_power?.value || 0), 0);
        const sumHa = allHa.filter(e => e?.attributes?.unit_of_measurement === 'W' && Number.isFinite(Number(e.state))).reduce((s, e) => s + Number(e.state), 0);
        state.calcs.gesamt_watt = Math.round(sumH + sumHa);
      }
      const heroTemp = document.getElementById('mz-hero-temp');
      if (heroTemp) {
        const tDev = allHomey.find(d => typeof d?.capabilitiesObj?.measure_temperature?.value === 'number');
        const tHa = allHa.find(e => e?.attributes?.device_class === 'temperature' && Number.isFinite(Number(e.state)));
        const tVal = tDev ? tDev.capabilitiesObj.measure_temperature.value : (tHa ? Number(tHa.state) : null);
        heroTemp.textContent = tVal !== null ? `${Number(tVal).toFixed(1).replace('.', ',')} °C` : '–';
      }
      const chipLamps = document.getElementById('mz-chip-lamps');
      if (chipLamps) {
        const hLights = allHomey.filter(d => d?.class === 'light' || d?.virtualClass === 'light');
        const haLights = allHa.filter(e => String(e?.entity_id || '').startsWith('light.'));
        const onCount = hLights.filter(d => d?.capabilitiesObj?.onoff?.value).length
          + haLights.filter(e => e.state === 'on').length;
        chipLamps.textContent = onCount === 0 ? 'Lichter: Aus' : onCount === 1 ? '1 Licht an' : `${onCount} Lichter an`;
      }
      const v0 = document.getElementById('mz-dyn-v0');
      if (v0 && hasAnyBridge) {
        const lightTiles = [
          ...allHomey.filter(d => d?.capabilitiesObj?.onoff && (d.class === 'light' || d.virtualClass === 'light' || d.class === 'socket')).slice(0, 12).map(d => {
            const on = Boolean(d.capabilitiesObj.onoff.value);
            return `<button class="tile lamp${on ? ' on' : ''}" data-device="${d.id}" data-cap="onoff" aria-pressed="${on}"><span class="t-ico"><svg class="i" viewBox="0 0 24 24"><use href="#i-lamp"></use></svg></span><span class="t-name">${d.name}</span></button>`;
          }),
          ...allHa.filter(e => /^(light|switch)\./.test(e?.entity_id || '')).slice(0, 12).map(e => {
            const on = e.state === 'on';
            const name = e.attributes?.friendly_name || e.entity_id;
            return `<button class="tile lamp${on ? ' on' : ''}" data-device="${e.entity_id}" data-cap="onoff" aria-pressed="${on}"><span class="t-ico"><svg class="i" viewBox="0 0 24 24"><use href="#i-lamp"></use></svg></span><span class="t-name">${name}</span></button>`;
          })
        ];
        const mediaCards = allHomey.filter(d => d?.capabilitiesObj?.speaker_track).slice(0, 4).map(d => {
          const playing = Boolean(d.capabilitiesObj.speaker_playing?.value);
          const track = d.capabilitiesObj.speaker_track?.value || 'Bereit';
          const artist = d.capabilitiesObj.speaker_artist?.value || '';
          const album = d.capabilitiesObj.speaker_album?.value || '';
          return `<div class="card k-media${playing ? '' : ' m-idle'}"><h2><span>${d.name}</span></h2><div class="m-head"><div class="m-text"><div class="m-track" data-live="${d.id}:speaker_track">${track}</div><div class="muted" data-live="${d.id}:speaker_artist">${artist}</div><div class="m-album" data-live="${d.id}:speaker_album">${album}</div></div></div><div class="m-info"></div><div class="m-prog" data-pos="${d.id}:speaker_position" data-dur="${d.id}:speaker_duration"><span></span></div><div class="tiles m-ctl"><button class="tile" data-device="${d.id}" data-cap="speaker_prev"><span class="t-ico">⏮</span></button><button class="tile${playing ? ' on' : ''}" data-device="${d.id}" data-cap="speaker_playing"><span class="t-ico">${playing ? '⏸' : '▶'}</span></button><button class="tile" data-device="${d.id}" data-cap="speaker_next"><span class="t-ico">⏭</span></button></div></div>`;
        }).join('');
        v0.innerHTML = `${mediaCards}<div class="card"><h2><span>Geräte &amp; Licht</span></h2><div class="tiles">${lightTiles.join('') || '<div class="muted">Keine schaltbaren Geräte gefunden.</div>'}</div></div>`;
      }
      const v1 = document.getElementById('mz-dyn-v1');
      if (v1 && hasAnyBridge) {
        const byZone = new Map();
        allHomey.filter(d => d?.capabilitiesObj?.onoff).forEach(d => {
          const z = d.zoneName || 'Allgemein';
          if (!byZone.has(z)) byZone.set(z, []);
          byZone.get(z).push(d);
        });
        if (byZone.size) {
          v1.innerHTML = Array.from(byZone.entries()).map(([zName, devs]) => {
            const rows = devs.slice(0, 8).map(d => {
              const on = Boolean(d.capabilitiesObj.onoff.value);
              return `<button class="tile${on ? ' on' : ''}" data-device="${d.id}" data-cap="onoff" aria-pressed="${on}"><span class="t-ico"><svg class="i" viewBox="0 0 24 24"><use href="#i-lamp"></use></svg></span><span class="t-name">${d.name}</span></button>`;
            }).join('');
            return `<div class="card"><h2><span>${zName}</span></h2><div class="tiles">${rows}</div></div>`;
          }).join('');
        } else if (allHa.length) {
          const rows = allHa.filter(e => /^(light|switch|cover)\./.test(e?.entity_id || '')).slice(0, 24).map(e => {
            const on = e.state === 'on' || e.state === 'open';
            return `<button class="tile${on ? ' on' : ''}" data-device="${e.entity_id}" data-cap="onoff" aria-pressed="${on}"><span class="t-ico"><svg class="i" viewBox="0 0 24 24"><use href="#i-lamp"></use></svg></span><span class="t-name">${e.attributes?.friendly_name || e.entity_id}</span></button>`;
          }).join('');
          v1.innerHTML = `<div class="card"><h2><span>Home Assistant Geräte</span></h2><div class="tiles">${rows}</div></div>`;
        }
      }
      const v3 = document.getElementById('mz-dyn-v3');
      if (v3 && hasAnyBridge) {
        const players = allHomey.filter(d => d?.capabilitiesObj?.speaker_track);
        v3.innerHTML = players.length
          ? players.map(d => {
              const playing = Boolean(d.capabilitiesObj.speaker_playing?.value);
              return `<div class="card k-media${playing ? '' : ' m-idle'}"><h2><span>${d.name}</span></h2><div class="m-head"><div class="m-text"><div class="m-track" data-live="${d.id}:speaker_track">${d.capabilitiesObj.speaker_track?.value || 'Bereit'}</div><div class="muted" data-live="${d.id}:speaker_artist">${d.capabilitiesObj.speaker_artist?.value || ''}</div><div class="m-album" data-live="${d.id}:speaker_album">${d.capabilitiesObj.speaker_album?.value || ''}</div></div></div><div class="m-info"></div><div class="m-prog" data-pos="${d.id}:speaker_position" data-dur="${d.id}:speaker_duration"><span></span></div><div class="tiles m-ctl"><button class="tile" data-device="${d.id}" data-cap="speaker_prev"><span class="t-ico">⏮</span></button><button class="tile${playing ? ' on' : ''}" data-device="${d.id}" data-cap="speaker_playing"><span class="t-ico">${playing ? '⏸' : '▶'}</span></button><button class="tile" data-device="${d.id}" data-cap="speaker_next"><span class="t-ico">⏭</span></button></div></div>`;
            }).join('')
          : '<div class="card"><h2><span>Medien</span></h2><div class="muted">Keine aktiven Medien-Player gefunden.</div></div>';
      }
    }

    const upd = document.getElementById('dash-updated');
    if (upd) upd.textContent = new Date().toLocaleTimeString('de-DE');

    document.querySelectorAll('.room-sheet:not([hidden])').forEach(s => populateRoomSheet(s));
    updateMediaArtwork();
    updateMediaProgress();
    updateBridgeModalBadges();
    updateRoomCountFrom3D();
  }

  function fmtMediaSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function updateMediaProgress() {
    const now = Date.now();
    document.querySelectorAll('.m-prog[data-pos][data-dur]').forEach(el => {
      const devId = el.dataset.pos?.split(':')[0];
      const span = el.querySelector('span');
      if (!devId || !span) return;

      const isPlaying = Boolean(resolveKey(`${devId}:speaker_playing`));
      const track = resolveKey(`${devId}:speaker_track`) || '';
      const artist = resolveKey(`${devId}:speaker_artist`) || '';
      const album = resolveKey(`${devId}:speaker_album`) || '';
      const trackKey = `${track}|${artist}|${album}`;

      const rawPos = resolveKey(el.dataset.pos);
      const rawDur = resolveKey(el.dataset.dur);
      let pos = (rawPos !== undefined && rawPos !== null && rawPos !== '') ? Number(rawPos) : NaN;
      let dur = (rawDur !== undefined && rawDur !== null && rawDur !== '') ? Number(rawDur) : NaN;
      if (Number.isFinite(dur) && dur > 36000) {
        dur /= 1000;
        if (Number.isFinite(pos)) pos /= 1000;
      }

      let st = state.mediaProg[devId];
      if (!st || st.trackKey !== trackKey) {
        st = state.mediaProg[devId] = {
          trackKey,
          pos: Number.isFinite(pos) ? pos : 0,
          dur: Number.isFinite(dur) ? dur : 0,
          posAt: now,
          elapsed: 0,
          lastTick: now,
          wasPlaying: isPlaying
        };
      }

      const card = el.closest('.card.k-media');
      let progRow = el.closest('.mz-prog-row');
      if (!progRow && el.parentNode) {
        progRow = document.createElement('div');
        progRow.className = 'mz-prog-row';
        el.parentNode.insertBefore(progRow, el);
        progRow.appendChild(el);
      }
      // Remove any legacy timeChip from .m-info if present
      const legacyChip = card?.querySelector('.m-info .mz-prog-time');
      if (legacyChip) legacyChip.remove();
      let timeChip = progRow?.querySelector('.mz-prog-time');
      if (progRow && !timeChip) {
        timeChip = document.createElement('span');
        timeChip.className = 'm-chip mz-prog-time';
        timeChip.style.display = 'none';
        progRow.prepend(timeChip);
      }

      // Option A: Echter Fortschritt (speaker_position & speaker_duration vorhanden)
      if (Number.isFinite(pos) && Number.isFinite(dur) && dur > 0) {
        if (pos !== st.pos || dur !== st.dur || isPlaying !== st.wasPlaying) {
          st.pos = pos;
          st.dur = dur;
          st.posAt = now;
          st.wasPlaying = isPlaying;
        }
        const curPos = isPlaying ? Math.min(dur, st.pos + (now - st.posAt) / 1000) : Math.min(dur, st.pos);
        const pct = Math.max(0, Math.min(100, (curPos / dur) * 100));
        el.classList.remove('is-live-fallback');
        span.style.width = `${pct.toFixed(1)}%`;
        if (timeChip) {
          timeChip.style.display = '';
          timeChip.textContent = `${fmtMediaSec(curPos)} / ${fmtMediaSec(dur)}`;
        }
        return;
      }

      // Option B (Fallback): Laufzeit-Anzeige + Live-Balken während Wiedergabe
      if (isPlaying) {
        if (st.wasPlaying) st.elapsed += (now - st.lastTick) / 1000;
        st.lastTick = now;
        st.wasPlaying = true;
        el.classList.add('is-live-fallback');
        span.style.width = '';
        if (timeChip) {
          timeChip.style.display = '';
          timeChip.textContent = `▶ ${fmtMediaSec(st.elapsed)}`;
        }
      } else {
        st.lastTick = now;
        st.wasPlaying = false;
        el.classList.remove('is-live-fallback');
        span.style.width = '0%';
        if (timeChip) {
          if (st.elapsed > 0 && track) {
            timeChip.style.display = '';
            timeChip.textContent = `⏸ ${fmtMediaSec(st.elapsed)}`;
          } else {
            timeChip.style.display = 'none';
          }
        }
      }
    });
  }

  const mediaRefreshTimers = {};
  function scheduleMediaRefresh(devId) {
    if (!state.token || isBridge || !devId) return;
    if (mediaRefreshTimers[devId]) {
      mediaRefreshTimers[devId].forEach(clearTimeout);
    }
    const run = async () => {
      try {
        const fresh = await restApi(`/api/manager/devices/device/${devId}`);
        if (fresh && fresh.id) {
          state.devices[devId] = fresh;
          updateMediaArtwork();
        }
      } catch {}
    };
    mediaRefreshTimers[devId] = [
      setTimeout(run, 600),
      setTimeout(run, 2500)
    ];
  }

  function buildBlurredArtUrl(srcUrl) {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          try {
            const size = 64;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return resolve('');
            ctx.drawImage(img, 0, 0, size, size);
            const imgData = ctx.getImageData(0, 0, size, size);
            const data = imgData.data;

            let rSum = 0, gSum = 0, bSum = 0;
            let crSum = 0, cgSum = 0, cbSum = 0, cWeight = 0;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i], g = data[i + 1], b = data[i + 2];
              rSum += r; gSum += g; bSum += b;
              const c = Math.max(r, g, b) - Math.min(r, g, b);
              if (c > 24) {
                crSum += r * c;
                cgSum += g * c;
                cbSum += b * c;
                cWeight += c;
              }
            }
            const n = data.length / 4;
            const ar = rSum / n, ag = gSum / n, ab = bSum / n;
            let fr, fg, fb;
            if (cWeight / n > 18 && cWeight > 0) {
              fr = (crSum / cWeight) * 0.75 + ar * 0.25;
              fg = (cgSum / cWeight) * 0.75 + ag * 0.25;
              fb = (cbSum / cWeight) * 0.75 + ab * 0.25;
              const mx = Math.max(fr, fg, fb);
              if (mx < 130) {
                const sc = Math.min(2.2, 165 / Math.max(1, mx));
                fr = Math.min(255, fr * sc);
                fg = Math.min(255, fg * sc);
                fb = Math.min(255, fb * sc);
              }
            } else if ((ar + ag + ab) / 3 >= 140) {
              fr = Math.max(225, Math.min(255, ar));
              fg = Math.max(225, Math.min(255, ag));
              fb = Math.max(225, Math.min(255, ab));
            } else {
              fr = 205; fg = 215; fb = 228;
            }
            const glowRgb = `${Math.round(fr)}, ${Math.round(fg)}, ${Math.round(fb)}`;

            const tmp = new Uint8ClampedArray(data.length);
            const radius = 5;
            const win = radius * 2 + 1;

            // 3-pass separable box blur (approximates smooth Gaussian blur; works reliably on iOS WebKit)
            for (let pass = 0; pass < 3; pass++) {
              // Horizontal pass
              for (let y = 0; y < size; y++) {
                const row = y * size;
                for (let x = 0; x < size; x++) {
                  let r = 0, g = 0, b = 0;
                  for (let k = -radius; k <= radius; k++) {
                    const cx = x + k < 0 ? 0 : (x + k >= size ? size - 1 : x + k);
                    const idx = (row + cx) * 4;
                    r += data[idx];
                    g += data[idx + 1];
                    b += data[idx + 2];
                  }
                  const out = (row + x) * 4;
                  tmp[out] = r / win;
                  tmp[out + 1] = g / win;
                  tmp[out + 2] = b / win;
                  tmp[out + 3] = 255;
                }
              }
              // Vertical pass
              for (let x = 0; x < size; x++) {
                for (let y = 0; y < size; y++) {
                  let r = 0, g = 0, b = 0;
                  for (let k = -radius; k <= radius; k++) {
                    const cy = y + k < 0 ? 0 : (y + k >= size ? size - 1 : y + k);
                    const idx = (cy * size + x) * 4;
                    r += tmp[idx];
                    g += tmp[idx + 1];
                    b += tmp[idx + 2];
                  }
                  const out = (y * size + x) * 4;
                  data[out] = r / win;
                  data[out + 1] = g / win;
                  data[out + 2] = b / win;
                  data[out + 3] = 255;
                }
              }
            }

            // Boost saturation (1.85x) & adjust brightness (0.62x) for rich ambient glow on OLED/mobile
            const sat = 1.85;
            const bright = 0.62;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i], g = data[i + 1], b = data[i + 2];
              const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              data[i] = Math.max(0, Math.min(255, (lum + (r - lum) * sat) * bright));
              data[i + 1] = Math.max(0, Math.min(255, (lum + (g - lum) * sat) * bright));
              data[i + 2] = Math.max(0, Math.min(255, (lum + (b - lum) * sat) * bright));
              data[i + 3] = 255;
            }
            ctx.putImageData(imgData, 0, 0);
            resolve({ url: canvas.toDataURL('image/jpeg', 0.86), rgb: glowRgb });
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = srcUrl;
      } catch {
        resolve(null);
      }
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve) => {
      try {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      } catch {
        resolve('');
      }
    });
  }

  async function loadArtBlob(url, cacheKey) {
    if (state.artCache[cacheKey]) return state.artCache[cacheKey];
    state.artCache[cacheKey] = 'loading';
    const rawUrl = url.startsWith('http') ? url : `${baseUrl()}${url}`;
    const sep = rawUrl.includes('?') ? '&' : '?';
    const fullUrl = `${rawUrl}${sep}_cb=${encodeURIComponent(cacheKey)}`;
    try {
      let res = null;
      try {
        const fetchOpts = { cache: 'no-store' };
        if (state.token) fetchOpts.headers = { 'Authorization': `Bearer ${state.token}` };
        res = await fetch(fullUrl, fetchOpts);
      } catch {
        res = null;
      }
      if (!res || !res.ok) {
        try {
          res = await fetch(rawUrl, { cache: 'no-store' });
        } catch {
          res = null;
        }
      }
      if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'network'}`);
      const blob = await res.blob();
      const dataUrl = (await blobToDataUrl(blob)) || URL.createObjectURL(blob);
      state.artCache[cacheKey] = dataUrl;
      const artRes = await buildBlurredArtUrl(dataUrl);
      if (artRes?.url) state.artBlurCache[cacheKey] = artRes.url;
      if (artRes?.rgb) state.artColorCache[cacheKey] = artRes.rgb;
      updateMediaArtwork();
      return dataUrl;
    } catch {
      // Fallback: direct URL in <img> (works even if fetch() is blocked by CORS/redirect on iOS)
      state.artCache[cacheKey] = rawUrl;
      updateMediaArtwork();
      return rawUrl;
    }
  }

  function updateMediaArtwork() {
    document.querySelectorAll('.card.k-media').forEach(card => {
      const liveEl = card.querySelector('[data-live*=":speaker_track"]');
      const devId = liveEl?.dataset.live?.split(':')[0];
      if (!devId) return;
      const dev = state.devices[devId];
      const imgEntry = (dev?.images || []).find(im => im.id === 'albumart' || im.type === 'media') || (dev?.images || [])[0];
      const imgUrl = imgEntry?.imageObj?.url;
      const track = dev?.capabilitiesObj?.speaker_track?.value || '';
      const artist = dev?.capabilitiesObj?.speaker_artist?.value || '';
      const album = dev?.capabilitiesObj?.speaker_album?.value || '';
      const cacheKey = imgEntry?.imageObj ? `${imgEntry.imageObj.id}:${imgEntry.imageObj.lastUpdated || ''}:${track}|${artist}|${album}` : '';

      let bg = card.querySelector('.mz-media-bg');
      if (!bg) {
        bg = document.createElement('div');
        bg.className = 'mz-media-bg';
        bg.setAttribute('aria-hidden', 'true');
        card.prepend(bg);
      }
      let bgImg = bg.querySelector('.mz-media-bg-img');
      if (!bgImg) {
        bgImg = document.createElement('img');
        bgImg.className = 'mz-media-bg-img';
        bgImg.alt = '';
        bgImg.setAttribute('aria-hidden', 'true');
        bg.appendChild(bgImg);
      }
      const head = card.querySelector('.m-head');
      let artPh = head?.querySelector('.mz-media-art-ph');
      if (head && !artPh) {
        artPh = document.createElement('div');
        artPh.className = 'mz-media-art-ph';
        artPh.setAttribute('aria-hidden', 'true');
        head.prepend(artPh);
      }
      if (artPh) {
        const isTv = dev?.class === 'tv' || /^(hdmi|tv)$/i.test(String(track).trim());
        const iconId = isTv ? 'i-tv' : 'i-music';
        if (artPh.dataset.icon !== iconId) {
          artPh.dataset.icon = iconId;
          artPh.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#${iconId}"></use></svg>`;
        }
      }
      let art = head?.querySelector('.mz-media-art');
      if (head && !art) {
        art = document.createElement('img');
        art.className = 'mz-media-art';
        art.alt = '';
        art.addEventListener('error', () => {
          if (art.dataset.artKey) state.artCache[art.dataset.artKey] = 'failed';
          card.classList.remove('has-art');
          art.removeAttribute('src');
          const bgI = card.querySelector('.mz-media-bg-img');
          if (bgI) bgI.removeAttribute('src');
        });
        head.prepend(art);
      }

      const cached = cacheKey ? state.artCache[cacheKey] : null;
      if (!imgUrl || !cacheKey || cached === 'failed') {
        card.classList.remove('has-art');
        delete card.dataset.artRgb;
        card.style.removeProperty('--mz-glow-rgb');
        if (art && art.hasAttribute('src')) art.removeAttribute('src');
        if (bgImg && bgImg.hasAttribute('src')) bgImg.removeAttribute('src');
        return;
      }

      if (cached && cached !== 'loading') {
        if (art) art.dataset.artKey = cacheKey;
        card.classList.add('has-art');
        const artRgb = state.artColorCache[cacheKey];
        if (artRgb) {
          card.dataset.artRgb = artRgb;
          card.style.setProperty('--mz-glow-rgb', artRgb);
        }
        if (art && art.getAttribute('src') !== cached) art.src = cached;
        const blurred = state.artBlurCache[cacheKey];
        const targetBgSrc = blurred || cached;
        bg.classList.toggle('is-preblurred', Boolean(blurred));
        if (bgImg.getAttribute('src') !== targetBgSrc) {
          bgImg.src = targetBgSrc;
        }
      } else if (!cached) {
        loadArtBlob(imgUrl, cacheKey);
      }
    });
    if (typeof window.onMediaArtworkUpdated === 'function') window.onMediaArtworkUpdated();
  }

  async function setCap(devId, cap, val) {
    if (devId && devId.includes('.')) {
      return setHaCapability(devId, cap, val);
    }
    if (isBridge) {
      state.values[`${devId}:${cap}`] = val;
      renderAll();
      await bridgePost('/dashboard/action', { action: 'set', device_id: devId, capability: cap, value: val }).catch(console.error);
      return;
    }
    try {
      await restApi(`/api/manager/devices/device/${devId}/capability/${cap}`, {
        method: 'PUT',
        body: JSON.stringify({ value: val })
      });
      if (state.devices[devId]?.capabilitiesObj?.[cap]) state.devices[devId].capabilitiesObj[cap].value = val;
      window.hp3dPush?.();
      renderAll();
    } catch (e) { console.error(e); }
  }

  async function triggerFlow(flowRef) {
    if (flowRef.startsWith('ha:')) {
      const entityId = flowRef.slice(3);
      const domain = entityId.split('.')[0];
      await haApi(`/api/services/${domain}/turn_on`, { method: 'POST', body: JSON.stringify({ entity_id: entityId }) }).catch(console.error);
      return;
    }
    const idx = flowRef.indexOf(':');
    const kind = idx !== -1 ? flowRef.slice(0, idx) : 'basic';
    const id = idx !== -1 ? flowRef.slice(idx + 1) : flowRef;
    if (isBridge) {
      await bridgePost('/dashboard/action', { action: 'flow', flow_id: id, advanced: kind === 'advanced' }).catch(console.error);
      return;
    }
    try {
      const secCfg = getLocalDashCfg().security || {};
      const flowOnId = secCfg.flowOn ? String(secCfg.flowOn).replace(/^basic:/, '') : '';
      const flowOffId = secCfg.flowOff ? String(secCfg.flowOff).replace(/^basic:/, '') : '';
      if (secCfg.logicId && (id === flowOnId || id === flowOffId)) {
        const nextVal = id === flowOnId;
        state.logic[secCfg.logicId] = {
          ...(state.logic[secCfg.logicId] || { id: secCfg.logicId }),
          value: nextVal
        };
        renderAll();
      }
      try { await restApi(`/api/manager/flow/flow/${id}/trigger`, { method: 'POST', body: '{}' }); }
      catch { await restApi(`/api/manager/flow/advancedflow/${id}/trigger`, { method: 'POST', body: '{}' }); }
      setTimeout(fetchRestData, 600);
      setTimeout(fetchRestData, 1800);
    } catch (e) { console.error(e); }
  }

  // --- Bridge Realtime SSE (kein Polling!) ---
  async function startBridgeRealtime() {
    const keys = collectAllKeys();
    try {
      const initial = await bridgePost('/dashboard/state', { keys, slug: state.slug });
      Object.assign(state.values, initial || {});
      renderAll();
    } catch (e) { console.error('Initial state error:', e); }

    try {
      const ticketRes = await bridgePost('/dashboard/ticket', { keys, slug: state.slug });
      if (ticketRes?.ticket) {
        if (state.es) state.es.close();
        state.es = new EventSource(`/dashboard/events?ticket=${encodeURIComponent(ticketRes.ticket)}`);
        state.es.addEventListener('patch', (ev) => {
          try {
            const patch = JSON.parse(ev.data);
            Object.assign(state.values, patch || {});
            computeCalcs();
            if (typeof state.calcs.gesamt_watt === 'number') {
              state.powerHistory.push({ t: Date.now(), v: state.calcs.gesamt_watt });
              if (state.powerHistory.length > 120) state.powerHistory.shift();
            }
            renderAll();
          } catch {}
        });
      }
    } catch (e) { console.error('SSE ticket error:', e); }
  }

  // --- Standalone REST + Homey WebSocket (kein 5s-Polling!) ---
  let restWs = null;
  let restWsAuthed = false;
  let restReconnectTimer = null;
  let wsAckSeq = 1;

  function subscribeHomeyEntities() {
    if (!restWs || restWs.readyState !== 1 || !restWsAuthed) return;
    const uris = ['homey:manager:devices', 'homey:manager:logic', 'homey:manager:users'];
    Object.keys(state.devices || {}).forEach(id => uris.push(`homey:device:${id}`));
    uris.forEach(uri => {
      restWs.send(`42/api,${wsAckSeq++}["subscribe",${JSON.stringify(uri)}]`);
    });
  }

  function connectHomeyWebSocket() {
    if (!state.token || isBridge) return;
    if (restWs) {
      try { restWs.close(); } catch {}
      restWs = null;
    }
    restWsAuthed = false;
    const host = homeyHost((state.ip || 'homey.local').trim());
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${proto}://${host}/socket.io/?EIO=4&transport=websocket`;

    try {
      restWs = new WebSocket(wsUrl);
      restWs.onmessage = (ev) => {
        const msg = String(ev.data || '');
        if (msg.startsWith('0')) {
          restWs.send('40');
        } else if (msg === '2') {
          restWs.send('3');
        } else if (msg.startsWith('40{')) {
          restWs.send(`420["handshakeClient",${JSON.stringify({ token: state.token })}]`);
        } else if (msg.startsWith('430')) {
          restWs.send('40/api,');
        } else if (msg.startsWith('40/api,')) {
          restWsAuthed = true;
          fetchRestData().then(() => subscribeHomeyEntities());
        } else if (msg.startsWith('42/api,') || msg.startsWith('42[')) {
          try {
            const jsonStart = msg.indexOf('[');
            const payload = JSON.parse(msg.slice(jsonStart));
            const evName = payload[0];
            const data = payload.length >= 3 ? payload[2] : payload[1];
            const capObj = data?.data || data;
            // Capability update from homey:device:<id> or manager
            const devId = capObj?.deviceId || (typeof evName === 'string' && evName.startsWith('homey:device:') ? evName.split(':')[2] : null) || capObj?.id;
            const capId = capObj?.capabilityId || capObj?.id;
            if (devId && capId && capObj?.value !== undefined && state.devices[devId]?.capabilitiesObj?.[capId]) {
              const prev = state.devices[devId].capabilitiesObj[capId].value;
              state.devices[devId].capabilitiesObj[capId].value = capObj.value;
              if (prev !== capObj.value && (capId === 'speaker_track' || capId === 'speaker_artist' || capId === 'speaker_album' || capId === 'speaker_playing')) {
                scheduleMediaRefresh(devId);
              }
              if (prev !== capObj.value && (capId === 'alarm_motion' || capId === 'alarm_presence' || capId === 'alarm_tamper' || capId === 'windowcoverings_set')) {
                const devName = state.devices[devId].name || devId;
                const label = capId === 'windowcoverings_set'
                  ? `${devName}: ${Math.round(Number(capObj.value) * 100)}%`
                  : `${devName}: ${capObj.value ? 'Ausgelöst!' : 'Ruhig'}`;
                const tone = capObj.value ? (capId === 'alarm_tamper' ? '#f43f5e' : '#ff9f0a') : '#30d158';
                state.secTimeline.unshift({
                  text: label,
                  tone,
                  time: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                });
                if (state.secTimeline.length > 30) state.secTimeline.length = 30;
                localStorage.setItem('mz_sec_timeline', JSON.stringify(state.secTimeline));
              }
              computeCalcs();
              if (typeof state.calcs.gesamt_watt === 'number') {
                state.powerHistory.push({ t: Date.now(), v: state.calcs.gesamt_watt });
                if (state.powerHistory.length > 120) state.powerHistory.shift();
              }
              if (/^(onoff|dim|light_|windowcoverings_)/.test(capId)) window.hp3dPush?.();
              renderAll();
            } else {
              fetchRestData();
            }
          } catch {
            fetchRestData();
          }
        }
      };
      restWs.onclose = () => {
        restWs = null;
        restWsAuthed = false;
        clearTimeout(restReconnectTimer);
        restReconnectTimer = setTimeout(connectHomeyWebSocket, 5000);
      };
      restWs.onerror = () => {
        try { restWs?.close(); } catch {}
      };
    } catch (e) {
      console.error('WebSocket error:', e);
    }
  }

  let haWs = null;
  let haReconnectTimer = null;

  async function fetchHaStates() {
    if (!normalizeHaUrl(state.haUrl) || !state.haToken) return;
    try {
      const list = await haApi('/api/states');
      if (Array.isArray(list)) {
        const map = {};
        list.forEach(item => { if (item?.entity_id) map[item.entity_id] = item; });
        state.haEntities = map;
        computeCalcs();
        renderAll();
      }
    } catch (e) { console.error('HA states error:', e); }
  }

  function connectHaWebSocket() {
    const base = normalizeHaUrl(state.haUrl);
    if (!base || !state.haToken || isBridge) return;
    if (haWs) {
      try { haWs.close(); } catch {}
      haWs = null;
    }
    state.haWsAuthed = false;
    const wsUrl = `${base.replace(/^http/i, 'ws')}/api/websocket`;
    try {
      haWs = new WebSocket(wsUrl);
      haWs.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'auth_required') {
            haWs.send(JSON.stringify({ type: 'auth', access_token: state.haToken }));
          } else if (msg.type === 'auth_ok') {
            state.haWsAuthed = true;
            haWs.send(JSON.stringify({ id: 1, type: 'subscribe_events', event_type: 'state_changed' }));
            fetchHaStates();
          } else if (msg.type === 'event' && msg.event?.data?.new_state) {
            const ns = msg.event.data.new_state;
            state.haEntities[ns.entity_id] = ns;
            computeCalcs();
            renderAll();
          }
        } catch {}
      };
      haWs.onclose = () => {
        haWs = null;
        state.haWsAuthed = false;
        clearTimeout(haReconnectTimer);
        haReconnectTimer = setTimeout(connectHaWebSocket, 5000);
      };
      haWs.onerror = () => { try { haWs?.close(); } catch {} };
    } catch (e) { console.error('HA WebSocket error:', e); }
  }

  function wmoInfo(code) {
    if (code === 0) return { label: 'Klar', icon: 'i-sun' };
    if (code <= 3) return { label: 'Leicht bewölkt', icon: 'i-cloudsun' };
    if (code <= 48) return { label: 'Nebel', icon: 'i-fog' };
    if (code <= 67 || (code >= 80 && code <= 82)) return { label: 'Regen', icon: 'i-rain' };
    if (code <= 77 || (code >= 85 && code <= 86)) return { label: 'Schnee', icon: 'i-snowfall' };
    if (code >= 95) return { label: 'Gewitter', icon: 'i-storm' };
    return { label: 'Bewölkt', icon: 'i-cloud' };
  }

  async function fetchWeather() {
    try {
      const savedLat = parseFloat(localStorage.getItem('mz_wx_lat') || '');
      const savedLon = parseFloat(localStorage.getItem('mz_wx_lon') || '');
      const srvLat = parseFloat(window._serverCfgCache?.settings?.weatherLat ?? '');
      const srvLon = parseFloat(window._serverCfgCache?.settings?.weatherLon ?? '');
      const coords = (Number.isFinite(savedLat) && Number.isFinite(savedLon))
        ? { lat: savedLat, lon: savedLon }
        : (Number.isFinite(srvLat) && Number.isFinite(srvLon))
          ? { lat: srvLat, lon: srvLon }
          : (window.HOMEPLAN_LOCAL?.weatherCoords || { lat: 51.16, lon: 10.45 });
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&current=temperature_2m,relative_humidity_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&forecast_days=5&timezone=auto`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      const curCode = d.current?.weather_code ?? 2;
      const cur = wmoInfo(curCode);
      state.weather = {
        temp: Number(d.current?.temperature_2m ?? 0),
        humidity: d.current?.relative_humidity_2m !== undefined ? Number(d.current.relative_humidity_2m) : null,
        code: curCode,
        label: cur.label,
        icon: cur.icon,
        sunrise: d.daily?.sunrise?.[0] || null,
        sunset: d.daily?.sunset?.[0] || null,
        todayMax: d.daily?.temperature_2m_max?.[0] !== undefined ? Number(d.daily.temperature_2m_max[0]) : null,
        days: (d.daily?.time || []).map((dt, idx) => {
          const info = wmoInfo(d.daily.weather_code[idx]);
          return {
            day: new Date(dt).toLocaleDateString('de-DE', { weekday: 'short' }),
            icon: info.icon,
            max: Math.round(d.daily.temperature_2m_max[idx]),
            min: Math.round(d.daily.temperature_2m_min[idx])
          };
        })
      };
      renderAll();
    } catch (e) {
      console.error('Weather error:', e);
      if (!state.weather) document.querySelectorAll('.fc-days').forEach(b => { b.innerHTML = '<div class="muted">Der Wetterdienst antwortet gerade nicht.</div>'; });
    }
  }

  async function fetchRestData() {
    if (!state.token) { document.documentElement.classList.remove('n-wait'); renderAll(); return; }
    try {
      const secLogicId = getLocalDashCfg().security?.logicId || '';
      const [devices, users, secVar, sysInfo] = await Promise.all([
        restApi('/api/manager/devices/device/'),
        restApi('/api/manager/users/user/').catch(() => ({})),
        secLogicId ? restApi(`/api/manager/logic/variable/${secLogicId}`).catch(() => null) : Promise.resolve(null),
        restApi('/api/manager/system/').catch(() => null)
      ]);
      state.devices = devices || {};
      document.documentElement.classList.remove('n-wait');
      state.users = users || {};
      if (secVar) state.logic[secVar.id] = secVar;
      if (sysInfo) {
        const cores = Array.isArray(sysInfo.cpus) && sysInfo.cpus.length ? sysInfo.cpus.length : 4;
        const load = Array.isArray(sysInfo.loadavg) ? Number(sysInfo.loadavg[0] || 0) : 0;
        const cpuPct = Math.max(2, Math.min(100, Math.round((load / cores) * 100)));
        const memPct = sysInfo.totalmem ? Math.round(((sysInfo.totalmem - sysInfo.freemem) / sysInfo.totalmem) * 100) : null;
        const upSec = Number(sysInfo.uptime || 0);
        const upDays = Math.floor(upSec / 86400);
        const upHours = Math.floor((upSec % 86400) / 3600);
        const upStr = upDays > 0 ? `${upDays}T ${upHours}h` : `${upHours}h`;
        state.system = {
          cpu: cpuPct,
          mem: memPct,
          memFree: sysInfo.freemem ? Math.round(sysInfo.freemem / (1024 * 1024)) : null,
          temp: sysInfo.videoCoreTemperature ?? sysInfo.cpuTemperature ?? sysInfo.temperature ?? null,
          uptime: upStr,
          version: sysInfo.homeyVersion ? `v${sysInfo.homeyVersion}` : '–'
        };
      }
      computeCalcs();
      if (typeof state.calcs.gesamt_watt === 'number') {
        state.powerHistory.push({ t: Date.now(), v: state.calcs.gesamt_watt });
        if (state.powerHistory.length > 120) state.powerHistory.shift();
        localStorage.setItem('mz_power_history', JSON.stringify(state.powerHistory));
      }
      document.querySelectorAll('svg[data-spark]').forEach(svg => {
        const k = svg.dataset.spark;
        const v = Number(resolveKey(k));
        if (Number.isFinite(v)) {
          state.tempHistory[k] = state.tempHistory[k] || [];
          state.tempHistory[k].push(v);
          if (state.tempHistory[k].length > 30) state.tempHistory[k].shift();
        }
      });
      localStorage.setItem('mz_temp_history', JSON.stringify(state.tempHistory));
      renderAll();
    } catch (e) { console.error(e); renderAll(); }
  }

  const ROOM_SHEETS = getLocalDashCfg().roomSheets || {};

  function populateRoomSheet(sheet) {
    const name = sheet.getAttribute('aria-label') || sheet.querySelector('.rs-head b')?.textContent || '';
    const cfg = ROOM_SHEETS[name];
    const box = sheet.querySelector('.rs-box');
    if (!cfg || !box) return;
    let body = box.querySelector('.rs-body');
    if (!body) {
      body = document.createElement('div');
      body.className = 'rs-body';
      body.style.cssText = 'display:flex;flex-direction:column;gap:12px;margin-top:12px;';
      box.appendChild(body);
    }
    const devsHtml = (cfg.devices || []).map(d => {
      const isOn = Boolean(resolveKey(`${d.id}:onoff`));
      const dimVal = Math.round((Number(resolveKey(`${d.id}:dim`) ?? 1)) * 100);
      return `
        <div class="card" style="padding:12px 14px;gap:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <span style="font-weight:600;">${d.name}</span>
            <button type="button" class="tile ${isOn ? 'on' : ''}" style="min-height:32px;padding:4px 14px;flex:0 0 auto;" data-device="${d.id}" data-cap="onoff">${isOn ? 'AN' : 'AUS'}</button>
          </div>
          ${d.dim ? `<div class="slider-row"><input type="range" class="slider" data-device="${d.id}" data-cap="dim" data-scale="0.01" data-unit="%" min="0" max="100" value="${dimVal}"><span class="slider-val">${dimVal}%</span></div>` : ''}
        </div>
      `;
    }).join('');

    const blindsArr = Array.isArray(cfg.blindsList)
      ? cfg.blindsList
      : (cfg.blindsId ? [{ id: cfg.blindsId, name: 'Rollade Rechts' }] : []);
    const blindsHtml = blindsArr.map(b => {
      const bPct = Math.round((Number(resolveKey(`${b.id}:windowcoverings_set`) ?? 1)) * 100);
      return `
        <div class="card" style="padding:12px 14px;gap:10px;">
          <div style="font-weight:600;">🪟 ${b.name} (${bPct}%)</div>
          <div class="slider-row"><input type="range" class="slider" data-device="${b.id}" data-cap="windowcoverings_set" data-scale="0.01" data-unit="%" min="0" max="100" value="${bPct}"><span class="slider-val">${bPct}%</span></div>
          <div class="segs" data-segfor="${b.id}:windowcoverings_state">
            <button type="button" data-set="up">Hoch</button>
            <button type="button" data-set="idle">Stopp</button>
            <button type="button" data-set="down">Runter</button>
          </div>
        </div>
      `;
    }).join('');

    let mediaHtml = '';
    if (cfg.media) {
      const trk = resolveKey(`${cfg.media.id}:speaker_track`) || '–';
      mediaHtml = `<div class="card" style="padding:12px 14px;"><div class="row"><span>🎵 ${cfg.media.name}</span><span class="v">${trk}</span></div></div>`;
    }

    let sensHtml = '';
    if (cfg.sensors && cfg.sensors.length) {
      sensHtml = `<div class="card" style="padding:12px 14px;">${cfg.sensors.map(s => {
        const val = formatVal(resolveKey(s.key), s.fmt || '', s.map || '');
        return `<div class="row"><span>${s.label}</span><span class="v">${val}</span></div>`;
      }).join('')}</div>`;
    }

    body.innerHTML = devsHtml + blindsHtml + mediaHtml + sensHtml;
  }

  function showView(viewId) {
    document.querySelectorAll('.nav button[data-view]').forEach(b => {
      const active = b.dataset.view === viewId;
      b.classList.toggle('active', active);
      if (active && window.innerWidth <= 768) {
        try { b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); } catch {}
      }
    });
    document.querySelectorAll('.view[data-view]').forEach(v => v.classList.toggle('active', v.dataset.view === viewId));
    document.body.classList.toggle('mz-3d-active', viewId === 'v5');
    if (viewId === 'v5') {
      ensure3dLoaded();
      setTimeout(() => {
        try { frame3d?.contentWindow?.dispatchEvent(new Event('resize')); } catch {}
        window.dispatchEvent(new Event('resize'));
      }, 60);
    }
  }

  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('.nav button[data-view]');
    if (navBtn) return showView(navBtn.dataset.view);

    const gotoBtn = e.target.closest('[data-goto]');
    if (gotoBtn) {
      const targetName = gotoBtn.dataset.goto.trim();
      const match = Array.from(document.querySelectorAll('.nav button[data-view]')).find(b => {
        const baseName = (b.childNodes[0]?.textContent || b.textContent).trim();
        return b.dataset.viewName === targetName || baseName === targetName || b.textContent.trim() === targetName;
      });
      if (match) showView(match.dataset.view);
      return;
    }

    const flowBtn = e.target.closest('[data-flowrun]');
    if (flowBtn) return triggerFlow(flowBtn.dataset.flowrun);

    const macroBtn = e.target.closest('[data-macro]');
    if (macroBtn) {
      const [idsPart, cap, rawVal] = macroBtn.dataset.macro.split('|');
      const val = rawVal === 'true' ? true : rawVal === 'false' ? false : rawVal;
      idsPart.split(',').forEach(id => setCap(id, cap, val));
      return;
    }

    const devBtn = e.target.closest('[data-device][data-cap]');
    if (devBtn && devBtn.tagName === 'BUTTON') {
      const id = devBtn.dataset.device;
      const cap = devBtn.dataset.cap;
      if (cap === 'windowcoverings_set') {
        const cur = Number(resolveKey(`${id}:${cap}`) ?? 1);
        return setCap(id, cap, cur > 0.5 ? 0 : 1);
      }
      if (devBtn.dataset.action === 'on') return setCap(id, cap, true);
      return setCap(id, cap, !resolveKey(`${id}:${cap}`));
    }

    const segBtn = e.target.closest('[data-segfor] button[data-set]');
    if (segBtn) {
      const segfor = segBtn.closest('[data-segfor]').dataset.segfor;
      const idx = segfor.indexOf(':');
      if (idx !== -1) return setCap(segfor.slice(0, idx), segfor.slice(idx + 1), segBtn.dataset.set);
    }

    const vacBtn = e.target.closest('[data-vac-dev] button[data-vac-cap]');
    if (vacBtn) {
      const devId = vacBtn.closest('[data-vac-dev]').dataset.vacDev;
      return setCap(devId, vacBtn.dataset.vacCap, true);
    }

    const vacRoomGo = e.target.closest('[data-vac-dev] [data-vac-room-go]');
    if (vacRoomGo) {
      const card = vacRoomGo.closest('[data-vac-dev]');
      const sel = card.querySelector('select[data-vac-cap="clean_room_pick"]');
      if (sel) return setCap(card.dataset.vacDev, 'clean_room_pick', sel.value);
    }

    const openRoom = e.target.closest('[data-room-open]');
    if (openRoom) {
      const name = openRoom.dataset.name || openRoom.getAttribute('aria-label') || '';
      const sheet = openRoom.parentElement?.querySelector('.room-sheet') || document.querySelector(`.room-sheet[aria-label="${name}"]`);
      if (sheet) {
        if (sheet.parentElement !== document.body) document.body.appendChild(sheet);
        populateRoomSheet(sheet);
        sheet.hidden = false;
      }
      return;
    }
    const closeRoom = e.target.closest('[data-room-close]');
    if (closeRoom) {
      const sheet = closeRoom.closest('.room-sheet');
      if (sheet) sheet.hidden = true;
      return;
    }
    if (e.target.classList && e.target.classList.contains('room-sheet')) {
      e.target.hidden = true;
      return;
    }

    const hrangeBtn = e.target.closest('[data-hrange]');
    if (hrangeBtn) {
      const hist = hrangeBtn.closest('[data-history]');
      if (hist) {
        hist.dataset.range = hrangeBtn.dataset.hrange;
        hist.querySelectorAll('[data-hrange]').forEach(b => b.classList.toggle('on', b === hrangeBtn));
        renderAll();
      }
      return;
    }

    const hlegBtn = e.target.closest('.h-leg[data-hkey]');
    if (hlegBtn) {
      const hist = hlegBtn.closest('.hist[data-history]');
      if (hist && hist.querySelectorAll('.h-leg[data-hkey]').length > 1) {
        const k = hlegBtn.dataset.hkey || '';
        hist.dataset.focusKey = hist.dataset.focusKey === k ? '' : k;
        renderAll();
      }
      return;
    }

    const houseBtn = e.target.closest('.house');
    if (houseBtn) {
      const cur = document.querySelector('.nav button[data-view].active')?.dataset.view;
      showView(cur === 'v5' ? 'v0' : 'v5');
    }
  });

  document.addEventListener('change', (e) => {
    const slider = e.target.closest('input.slider[data-device][data-cap]');
    if (slider) {
      const scale = Number(slider.dataset.scale || 1);
      setCap(slider.dataset.device, slider.dataset.cap, Number(slider.value) * scale);
    }
    const vacAuto = e.target.closest('[data-vac-dev] select[data-vac-auto]');
    if (vacAuto) {
      const devId = vacAuto.closest('[data-vac-dev]').dataset.vacDev;
      setCap(devId, vacAuto.dataset.vacAuto, vacAuto.value);
    }
  });

  function sync3dBridgeConfig() {
    try {
      if (state.ip) localStorage.setItem('homey_3d_ip', state.ip);
      if (state.token) localStorage.setItem('homey_3d_token', state.token);
      if (state.haUrl) localStorage.setItem('homey_3d_ha_url', state.haUrl);
      if (state.haToken) localStorage.setItem('homey_3d_ha_token', state.haToken);
      const ipEl = document.getElementById('homey-ip');
      const tokEl = document.getElementById('homey-token');
      const haUrlEl = document.getElementById('ha-url');
      const haTokEl = document.getElementById('ha-token');
      if (ipEl && state.ip) ipEl.value = state.ip;
      if (tokEl && state.token) tokEl.value = state.token;
      if (haUrlEl && state.haUrl) haUrlEl.value = state.haUrl;
      if (haTokEl && state.haToken) haTokEl.value = state.haToken;
    } catch {}
  }

  let hp3dState = 'idle';
  function loadScriptSeq(src, optional = false) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => (optional ? resolve() : reject(new Error(`Failed to load ${src}`)));
      document.body.appendChild(s);
    });
  }

  async function ensure3dLoaded() {
    if (hp3dState === 'ready') {
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      return;
    }
    if (hp3dState === 'loading') return;
    hp3dState = 'loading';
    const loaderEl = document.getElementById('hp-3d-loading');
    // Erst die Ladeanimation zeigen, dann laden. Der Zeitgeber hilft, wenn der Tab im Hintergrund ist
    await new Promise(r => {
      setTimeout(r, 400);
      requestAnimationFrame(() => Promise.all((loaderEl?.getAnimations?.({ subtree: true }) || []).map(x => x.ready)).catch(() => {}).then(() => setTimeout(r, 100)));
    });
    window.HomePlanFast?.hold(true);
    try {
      sync3dBridgeConfig();
      const v = 'd51ad4390b';
      await loadScriptSeq('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js');
      await loadScriptSeq('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js');
      if (typeof window.t !== 'function') await loadScriptSeq(`js/i18n.js?v=${v}`);
      await loadScriptSeq(`js/scene-core.js?v=${v}`);
      await loadScriptSeq(`js/devices-3d.js?v=${v}`);
      await loadScriptSeq(`js/ha-connector.js?v=${v}`);
      await loadScriptSeq(`js/homey-api.js?v=${v}`);
      await loadScriptSeq(`js/animations-fpv.js?v=${v}`);
      await loadScriptSeq(`local/custom.js?v=${v}`, true);
      await loadScriptSeq(`js/house-editor.js?v=${v}`);
      if (typeof window.applyTranslations === 'function') window.applyTranslations();
      sync3dBridgeConfig();
      if (typeof window.pullConfigFromServerIfNeeded === 'function') {
        await window.pullConfigFromServerIfNeeded();
      }
      if (!window._initialHouseBuilt && typeof window.rebuildHouseScene === 'function') {
        const h = (Array.isArray(window.savedHouses) && window.activeHouseId && window.activeHouseId !== 'demo')
          ? window.savedHouses.find(x => x.id === window.activeHouseId) || null
          : null;
        window.rebuildHouseScene(h);
      }
      if (typeof window.connectToHomey === 'function' && state.ip && state.token) {
        window.connectToHomey(true);
      }
      if (typeof window.connectToHomeAssistant === 'function' && state.haUrl && state.haToken) {
        window.connectToHomeAssistant(true);
      }
      if (typeof window.initSmart3D === 'function') window.initSmart3D();
      await window.HomePlanFast?.warm();
      hp3dState = 'ready';
      if (loaderEl) loaderEl.classList.add('done');
      maybeShowHouseWizard();
      if (typeof window.renderRoomsFrom3D === 'function') window.renderRoomsFrom3D();
      updateRoomCountFrom3D();
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      setTimeout(() => window.dispatchEvent(new Event('resize')), 180);
    } catch (e) {
      console.error('3D load error:', e);
      window.HomePlanFast?.hold(false);
      hp3dState = 'idle';
      if (loaderEl) loaderEl.innerHTML = '<span>Fehler beim Laden der 3D-Ansicht</span>';
    }
  }

  const modal = document.getElementById('mz-cfg-modal');
  function updateBridgeModalBadges() {
    const homeyOn = Boolean(state.token && (restWsAuthed || Object.keys(state.devices || {}).length > 0));
    const haOn = Boolean(normalizeHaUrl(state.haUrl) && state.haToken && (state.haWsAuthed || Object.keys(state.haEntities || {}).length > 0));
    const hc = document.getElementById('mz-bridge-homey');
    const hb = document.getElementById('mz-badge-homey');
    if (hc) hc.classList.toggle('is-connected', homeyOn);
    if (hb) {
      hb.classList.toggle('connected', homeyOn);
      hb.textContent = homeyOn ? (restWsAuthed ? 'Echtzeit' : 'Verbunden') : 'Aus';
    }
    const ac = document.getElementById('mz-bridge-ha');
    const ab = document.getElementById('mz-badge-ha');
    if (ac) ac.classList.toggle('is-connected', haOn);
    if (ab) {
      ab.classList.toggle('connected', haOn);
      ab.textContent = haOn ? (state.haWsAuthed ? 'Echtzeit' : 'Verbunden') : 'Aus';
    }
  }

  function openCfgModal() {
    document.getElementById('cfg-ip'); // noop
    document.getElementById('mz-cfg-ip').value = state.ip;
    document.getElementById('mz-cfg-token').value = state.token;
    const haUrlEl = document.getElementById('mz-cfg-ha-url');
    const haTokEl = document.getElementById('mz-cfg-ha-token');
    if (haUrlEl) haUrlEl.value = state.haUrl;
    if (haTokEl) haTokEl.value = state.haToken;
    updateBridgeModalBadges();
    modal.classList.add('open');
  }
  document.getElementById('mz-cfg-close')?.addEventListener('click', () => modal.classList.remove('open'));
  document.querySelectorAll('[data-cfg-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.cfgTab;
      document.querySelectorAll('[data-cfg-tab]').forEach(b => b.classList.toggle('on', b === btn));
      document.getElementById('mz-cfg-panel-bridges').hidden = t !== 'bridges';
      document.getElementById('mz-cfg-panel-optik').hidden = t !== 'optik';
    });
  });
  document.getElementById('mz-cfg-save')?.addEventListener('click', () => {
    state.ip = document.getElementById('mz-cfg-ip').value.trim() || 'homey.local';
    state.token = document.getElementById('mz-cfg-token').value.trim();
    state.haUrl = document.getElementById('mz-cfg-ha-url')?.value.trim() || '';
    state.haToken = document.getElementById('mz-cfg-ha-token')?.value.trim() || '';
    localStorage.setItem('mz_homey_ip', state.ip);
    localStorage.setItem('mz_homey_token', state.token);
    localStorage.setItem('mz_ha_url', state.haUrl);
    localStorage.setItem('mz_ha_token', state.haToken);
    const wxLat = document.getElementById('mz-cfg-wx-lat')?.value.trim();
    const wxLon = document.getElementById('mz-cfg-wx-lon')?.value.trim();
    if (wxLat && wxLon && Number.isFinite(Number(wxLat)) && Number.isFinite(Number(wxLon))) {
      localStorage.setItem('mz_wx_lat', String(Number(wxLat)));
      localStorage.setItem('mz_wx_lon', String(Number(wxLon)));
    } else {
      localStorage.removeItem('mz_wx_lat');
      localStorage.removeItem('mz_wx_lon');
    }
    modal.classList.remove('open');
    fetchWeather();
    sync3dBridgeConfig();
    fetchRestData();
    connectHomeyWebSocket();
    fetchHaStates();
    connectHaWebSocket();
    if (typeof window.connectToHomey === 'function' && state.token) window.connectToHomey();
    if (typeof window.connectToHomeAssistant === 'function' && state.haToken && state.haUrl) window.connectToHomeAssistant();
  });

  // --- Original-Toolbar (.dash-tools) & Uhr-Startbildschirm (.dash-saver) ---
  function initToolbarAndSaver() {
    const saver = document.createElement('div');
    saver.className = 'dash-saver';
    saver.hidden = true;
    saver.innerHTML = '<div class="sv-time" data-clock="time">--:--</div><div class="sv-date" data-clock="date">--</div><div class="sv-wx"></div><div class="sv-pills" id="sv-pills"></div>';
    document.body.appendChild(saver);

    let swallowClick = false;
    saver.addEventListener('pointerdown', (e) => {
      // Knöpfe auf dem Sperrbildschirm (js/modern-lock.js) bedienen, ohne ihn zu schließen
      if (e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      saver.hidden = true;
      swallowClick = true;
    }, true);
    document.addEventListener('click', (e) => {
      if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); }
    }, true);

    const bar = document.createElement('div');
    bar.className = 'dash-tools';
    const svgIco = (id) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"></use></svg>`;
    const mkBtn = (title, icon, onClick, isMain = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = isMain ? 'dash-tool' : 'dash-tool more';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.innerHTML = svgIco(icon);
      b.addEventListener('click', onClick);
      return b;
    };

    bar.appendChild(mkBtn('Werkzeuge & Modi', 'sliders', () => bar.classList.toggle('open'), true));

    // Theme (dark / light / auto)
    const themes = ['dark', 'light', 'auto'];
    let curTheme = localStorage.getItem('dash-theme') || 'dark';
    const mqLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
    const applyTheme = (m) => {
      const resolved = m === 'auto' ? (mqLight && mqLight.matches ? 'light' : 'dark') : m;
      const isLight = resolved === 'light';
      document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', isLight ? '#e8edf5' : '#03060f');
    };
    applyTheme(curTheme);
    if (mqLight?.addEventListener) {
      mqLight.addEventListener('change', () => { if (curTheme === 'auto') applyTheme('auto'); });
    }
    const themeIco = { auto: 'theme', light: 'sun', dark: 'moon' };
    const syncGlobalThemeBtns = () => {
      document.querySelectorAll('[data-global-theme]').forEach(b => {
        b.classList.toggle('active', b.dataset.globalTheme === curTheme);
      });
    };
    syncGlobalThemeBtns();
    document.querySelectorAll('[data-global-theme]').forEach(b => {
      b.addEventListener('click', () => {
        curTheme = b.dataset.globalTheme;
        localStorage.setItem('dash-theme', curTheme);
        applyTheme(curTheme);
        tb.innerHTML = svgIco(themeIco[curTheme]);
        syncGlobalThemeBtns();
      });
    });
    const tb = mkBtn('Design wechseln', themeIco[curTheme] || 'theme', () => {
      curTheme = themes[(themes.indexOf(curTheme) + 1) % themes.length];
      localStorage.setItem('dash-theme', curTheme);
      applyTheme(curTheme);
      tb.innerHTML = svgIco(themeIco[curTheme]);
      syncGlobalThemeBtns();
    });
    bar.appendChild(tb);

    // Schriftgröße
    const zooms = [1, 1.15, 1.3];
    let curZoom = Number(localStorage.getItem('dash-zoom') || 1);
    document.documentElement.style.zoom = curZoom === 1 ? '' : String(curZoom);
    bar.appendChild(mkBtn('Schriftgröße', 'text', () => {
      curZoom = zooms[(zooms.indexOf(curZoom) + 1) % zooms.length];
      localStorage.setItem('dash-zoom', String(curZoom));
      document.documentElement.style.zoom = curZoom === 1 ? '' : String(curZoom);
    }));

    // Uhr-Startbildschirm / Ruhemodus
    bar.appendChild(mkBtn('Sperrbildschirm', 'clock', () => {
      bar.classList.remove('open');
      updateClock();
      saver.hidden = false;
    }));

    // Hoher Kontrast
    let contrast = localStorage.getItem('dash-contrast') === '1';
    if (contrast) document.documentElement.setAttribute('data-contrast', '1');
    bar.appendChild(mkBtn('Hoher Kontrast', 'contrast', () => {
      contrast = !contrast;
      localStorage.setItem('dash-contrast', contrast ? '1' : '0');
      if (contrast) document.documentElement.setAttribute('data-contrast', '1');
      else document.documentElement.removeAttribute('data-contrast');
    }));

    // Vollbild
    if (document.documentElement.requestFullscreen) {
      bar.appendChild(mkBtn('Vollbild', 'expand', () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else document.documentElement.requestFullscreen().catch(() => {});
      }));
    }

    // Zentrale Einstellungen (immer sichtbar)
    if (!isBridge) {
      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'dash-tool dash-tool-cfg';
      cfgBtn.title = 'Einstellungen & Bridges';
      cfgBtn.setAttribute('aria-label', 'Einstellungen');
      cfgBtn.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>Einstellungen</span>`;
      cfgBtn.addEventListener('click', () => {
        bar.classList.remove('open');
        openCfgModal();
      });
      bar.appendChild(cfgBtn);
    }

    document.body.appendChild(bar);

    // Sticky-Nav Glass-Effekt aktivieren, sobald die Nav oben an der Safe Area anliegt
    const navEl = document.querySelector('.nav');
    if (navEl) {
      let ticking = false;
      const syncStickyNav = () => {
        ticking = false;
        const topVal = parseFloat(getComputedStyle(navEl).top) || 0;
        const rect = navEl.getBoundingClientRect();
        navEl.classList.toggle('is-stuck', window.scrollY > 12 && rect.top <= topVal + 2);
      };
      const onScroll = () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(syncStickyNav);
        }
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll, { passive: true });
      syncStickyNav();
    }
  }

  initToolbarAndSaver();
  updateClock();
  setInterval(() => { updateClock(); updateMediaProgress(); }, 1000);
  fetchWeather();
  setInterval(fetchWeather, 900000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  let serverHouseConfigured = false;
  async function loadServerConfig() {
    try {
      let res = await fetch('/api/config', { cache: 'no-store' }).catch(() => null);
      if (!res || !res.ok) res = await fetch('config.json', { cache: 'no-store' });
      if (!res || !res.ok) return;
      const cfg = await res.json();
      const cfgIp = cfg?.connections?.homey?.ip || cfg?.ip || '';
      const cfgTok = cfg?.connections?.homey?.token || cfg?.token || '';
      const cfgHaUrl = cfg?.connections?.homeassistant?.url || cfg?.haUrl || '';
      const cfgHaTok = cfg?.connections?.homeassistant?.token || cfg?.haToken || '';
      if (cfgIp && !localStorage.getItem('mz_homey_ip') && !localStorage.getItem('homey_3d_ip')) state.ip = String(cfgIp).trim();
      if (cfgTok && !localStorage.getItem('mz_homey_token') && !localStorage.getItem('homey_3d_token')) state.token = String(cfgTok).trim();
      if (cfgHaUrl && !localStorage.getItem('mz_ha_url') && !localStorage.getItem('homey_3d_ha_url')) state.haUrl = String(cfgHaUrl).trim();
      if (cfgHaTok && !localStorage.getItem('mz_ha_token') && !localStorage.getItem('homey_3d_ha_token')) state.haToken = String(cfgHaTok).trim();
      if ((Array.isArray(cfg?.houses) && cfg.houses.length > 0) || cfg?.house?.mode === 'custom' || (cfg?.defaultHouseId && cfg.defaultHouseId !== 'demo')) {
        serverHouseConfigured = true;
      }
      if (cfg && typeof window.renderRoomsFrom3D === 'function') {
        window._serverCfgCache = cfg;
      }
      const latEl = document.getElementById('mz-cfg-wx-lat');
      const lonEl = document.getElementById('mz-cfg-wx-lon');
      const curLat = localStorage.getItem('mz_wx_lat') || cfg?.settings?.weatherLat;
      const curLon = localStorage.getItem('mz_wx_lon') || cfg?.settings?.weatherLon;
      if (latEl && curLat !== undefined && curLat !== null) latEl.value = curLat;
      if (lonEl && curLon !== undefined && curLon !== null) lonEl.value = curLon;
      fetchWeather();
    } catch {}
  }

  window.toggle3dFullscreen = function (explicit) {
    const next = typeof explicit === 'boolean' ? explicit : !document.body.classList.contains('hp-3d-fullscreen');
    document.body.classList.toggle('hp-3d-fullscreen', next);
    const btn = document.getElementById('btn-3d-fullscreen');
    if (btn) {
      const ico = btn.querySelector('.btn-icon');
      const txt = btn.querySelector('.btn-text');
      if (ico) ico.textContent = next ? '✕' : '⛶';
      if (txt) txt.textContent = next ? 'Beenden' : 'Vollbild';
    }
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    setTimeout(() => window.dispatchEvent(new Event('resize')), 120);
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('hp-3d-fullscreen')) {
      window.toggle3dFullscreen(false);
    }
  });

  function parse3dMapTarget(raw) {
    if (!raw || typeof raw !== 'string') return null;
    if (raw.startsWith('ha:')) return raw.slice(3);
    if (raw.startsWith('homey:')) return raw.slice(6);
    return raw;
  }

  window.renderRoomsFrom3D = function () {
    const grid = document.querySelector('.view[data-view="v1"] > .grid');
    if (!grid) return;

    let rooms = Array.isArray(window.ROOMS) && window.ROOMS.length ? window.ROOMS : null;
    let mapping = (typeof window.deviceMapping === 'object' && window.deviceMapping) ? window.deviceMapping : null;

    if (!rooms) {
      try {
        const houses = JSON.parse(localStorage.getItem('homey_3d_houses') || '[]');
        const activeId = localStorage.getItem('homey_3d_active_house') || window._serverCfgCache?.activeHouseId || 'demo';
        const srcHouses = houses.length ? houses : (window._serverCfgCache?.houses || []);
        const active = srcHouses.find(h => h.id === activeId) || srcHouses[0];
        if (active && Array.isArray(active.rooms) && active.rooms.length) {
          rooms = active.rooms;
        }
      } catch {}
    }
    if (!mapping) {
      try {
        mapping = JSON.parse(localStorage.getItem('homey_3d_mapping') || 'null') || window._serverCfgCache?.mapping || {};
      } catch { mapping = {}; }
    }

    if (!rooms || !rooms.length) return;
    const mappedRooms = rooms.map(r => {
      const devs = (r.devices || []).map(d => {
        const targetId = parse3dMapTarget(mapping[d.id]);
        return targetId ? { ...d, targetId } : null;
      }).filter(Boolean);
      return { ...r, mappedDevs: devs };
    });

    grid.innerHTML = mappedRooms.map(r => {
      const lights = r.mappedDevs.filter(d => d.type === 'light' || d.type === 'led' || d.type === 'nanoleaf' || d.type === 'panel_leds');
      const lightIds = lights.map(d => d.targetId).join(',');
      const tempDev = r.mappedDevs.find(d => d.type === 'sensor' && (resolveKey(`${d.targetId}:measure_temperature`) !== undefined));
      const tilesHtml = r.mappedDevs.filter(d => d.type !== 'sensor').map(d => {
        if (d.type === 'blinds') {
          return `<button class="tile rm-blind" data-device="${d.targetId}" data-cap="windowcoverings_set" data-state="off"><span class="t-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-blinds"></use></svg></span><span class="t-name">${d.name}</span><span class="t-val t-st" data-live="${d.targetId}:windowcoverings_set" data-fmt="pct">&#8211;</span></button>`;
        }
        const ico = d.type === 'tv' ? '#i-tv' : (d.type === 'speaker' ? '#i-speaker' : (d.type === 'roborock' ? '#i-robot' : '#i-lamp'));
        const cap = d.type === 'speaker' ? 'speaker_playing' : (d.type === 'roborock' ? 'is_cleaning' : 'onoff');
        const dimAttr = (d.type === 'light' || d.type === 'led' || d.type === 'nanoleaf') && resolveKey(`${d.targetId}:dim`) !== undefined ? ` data-dim="${d.targetId}:dim"` : '';
        return `<button class="tile rm-lamp" data-device="${d.targetId}" data-cap="${cap}"${dimAttr} data-state="off"><span class="t-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="${ico}"></use></svg></span><span class="t-name">${d.name}</span><span class="t-val t-st">Aus</span></button>`;
      }).join('');

      const tempHtml = tempDev
        ? `<span class="rm-nums"><span class="rm-t" data-cold="18" data-warm="24" data-hot="27"><span data-live="${tempDev.targetId}:measure_temperature" data-fmt="temp">&#8211;</span></span></span>`
        : '';
      const macroHtml = lightIds
        ? `<span class="rm-tag rm-lamps rm-cnt" data-count="${lightIds}|onoff|1"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-lamp"></use></svg><b class="stat-n">&#8211;</b>/${lights.length}</span>`
        : '';
      const macroBtns = lightIds
        ? `<button type="button" class="rm-on m-on" data-macro="${lightIds}|onoff|true" aria-label="Alles an in ${r.name}" title="Alles an"><span class="t-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-lamp"></use></svg></span></button><button type="button" class="rm-off m-off" data-macro="${lightIds}|onoff|false" aria-label="Alles aus in ${r.name}" title="Alles aus"><span class="t-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-power"></use></svg></span></button>`
        : '';

      return `<div class="card k-room"><h2><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-dot"></use></svg><span>${r.name}</span></h2><div class="room rm2${tempDev ? '' : ' no-temp'}"><div class="rm-head"><button type="button" class="room-open" data-name="${r.name}" onclick="if(typeof focusRoomFromOutside==='function')focusRoomFromOutside('${r.id}')"><span class="rm-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-home"></use></svg></span><span class="rm-name">${r.name}</span>${tempHtml}${macroHtml}</button>${macroBtns}</div><div class="rm-grid">${tilesHtml || '<div class="muted" style="padding:8px 0">Keine schaltbaren Geräte verknüpft</div>'}</div></div></div>`;
    }).join('');

    renderAll();
  };

  function updateRoomCountFrom3D() {
    let count = 0;
    if (Array.isArray(window.ROOMS) && window.ROOMS.length) {
      count = window.ROOMS.length;
    } else {
      try {
        const houses = JSON.parse(localStorage.getItem('homey_3d_houses') || '[]');
        const activeId = localStorage.getItem('homey_3d_active_house') || 'demo';
        const active = houses.find(h => h.id === activeId) || houses[0];
        if (active && Array.isArray(active.rooms)) count = active.rooms.length;
      } catch {}
    }
    if (!count) count = document.querySelectorAll('.view[data-view="v1"] .k-room').length;
    const navRooms = document.querySelector('.nav button[data-view="v1"]');
    if (navRooms && count > 0) {
      let badge = navRooms.querySelector('.nav-cnt');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nav-cnt';
        navRooms.appendChild(badge);
      }
      badge.textContent = String(count);
    }
  }

  function maybeShowHouseWizard() {
    const wiz = document.getElementById('hp-house-wizard');
    if (!wiz) return;
    let hasLocalHouses = false;
    try {
      const h = JSON.parse(localStorage.getItem('homey_3d_houses') || '[]');
      hasLocalHouses = Array.isArray(h) && h.length > 0;
    } catch {}
    const hasCustom = serverHouseConfigured || hasLocalHouses || (Array.isArray(window.savedHouses) && window.savedHouses.length > 0);
    const hasPreset = Boolean(window.HOMEPLAN_LOCAL?.presets && Object.keys(window.HOMEPLAN_LOCAL.presets).length);
    const seen = localStorage.getItem('hp_house_wizard_seen') === '1';
    if (!hasCustom && !hasPreset && !seen) {
      wiz.hidden = false;
    }
  }

  document.getElementById('hp-wiz-build')?.addEventListener('click', async () => {
    localStorage.setItem('hp_house_wizard_seen', '1');
    document.getElementById('hp-house-wizard').hidden = true;
    showView('v5');
    await ensure3dLoaded();
    if (typeof window.toggleSidebar === 'function') window.toggleSidebar(true);
    if (typeof window.switchSidebarTab === 'function') window.switchSidebarTab('house');
    if (window.HouseEditor?.addHouse) window.HouseEditor.addHouse('starter');
    if (window.HouseEditor?.toggle) window.HouseEditor.toggle(true);
  });
  document.getElementById('hp-wiz-import')?.addEventListener('click', async () => {
    localStorage.setItem('hp_house_wizard_seen', '1');
    document.getElementById('hp-house-wizard').hidden = true;
    showView('v5');
    await ensure3dLoaded();
    document.getElementById('file-import-house')?.click();
  });
  document.getElementById('hp-wiz-demo')?.addEventListener('click', () => {
    localStorage.setItem('hp_house_wizard_seen', '1');
    document.getElementById('hp-house-wizard').hidden = true;
    showView('v5');
  });

  // Public Hook für Smart-Enhancements (Briefing, Lüftungs-Check, Pre-Check, 3D-Wetter/Heatmap)
  window.hpLoad3D = ensure3dLoaded;
  window.MZ_DASH = {
    state,
    resolveKey,
    setCap,
    restApi,
    triggerFlow,
    showView,
    updateClock,
    // Kommen Änderungen gerade live an? Dann braucht das 3D-Haus nicht selbst abzufragen.
    live: () => restWsAuthed && Object.keys(state.devices).length > 0
  };

  if (isBridge) {
    startBridgeRealtime();
  } else {
    loadServerConfig().finally(() => {
      sync3dBridgeConfig();
      maybeShowHouseWizard();
      if (typeof window.renderRoomsFrom3D === 'function') window.renderRoomsFrom3D();
      fetchRestData();
      connectHomeyWebSocket();
      fetchHaStates();
      connectHaWebSocket();
    });
  }

  // Direkt-Link Support: ?view=3d & ?fullscreen=1 (oder ?kiosk=1)
  try {
    const qp = new URLSearchParams(location.search);
    const viewParam = (qp.get('view') || '').toLowerCase();
    const wants3d = viewParam === '3d' || viewParam === 'v5' || qp.get('3d') === '1' || qp.get('3d') === 'fullscreen' || location.hash === '#3d';
    const wantsFs = qp.get('fullscreen') === '1' || qp.get('3d') === 'fullscreen' || qp.get('kiosk') === '1';
    if (wants3d) {
      showView('v5');
      if (wantsFs) window.toggle3dFullscreen(true);
    }
  } catch {}
})();
