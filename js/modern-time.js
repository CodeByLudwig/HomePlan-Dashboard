// Zeitreise im 3D-Haus: zeigt Lichter, Rollläden, Bewegung, Temperatur, Sonne und Wetter zu einem früheren Zeitpunkt.
// Daten kommen aus js/modern-history.js, der Himmel aus js/modern-sky.js. Solange sie läuft, wird nichts geschaltet.
(() => {
  const root = document.getElementById('hp-3d-root');
  const dock = document.getElementById('top-overlay');
  if (document.documentElement.dataset.ui !== 'neu' || !root || !dock || !window.HomePlanHistory) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const svg = p => `<svg class="n3-i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const I = {
    clock: svg('<path d="M3.500 12a8.500 8.500 0 108.500-8.500A8.700 8.700 0 005.500 6.500M3.500 3.500v4h4M12 7.500V12l3 2"/>'),
    play: svg('<path d="M8 5.500l10 6.500-10 6.500z" fill="currentColor"/>'),
    pause: svg('<path d="M8.500 6v12M15.500 6v12" stroke-width="3"/>'),
    prev: svg('<path d="M17 6l-8 6 8 6zM6.500 6v12"/>'),
    next: svg('<path d="M7 6l8 6-8 6zM17.500 6v12"/>')
  };
  const clock = T => new Date(T).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const dayName = T => {
    const d = new Date(T);
    const diff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(T).setHours(0, 0, 0, 0)) / 86400000);
    const long = d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' });
    return diff === 0 ? t('Heute', 'Today') : diff === 1 ? t('Gestern', 'Yesterday') : long;
  };

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-time';
  btn.className = 'dock-btn';
  btn.title = t('Zeitreise: sehen, was vorhin los war', 'Time travel: see what happened earlier');
  btn.innerHTML = `<span class="btn-icon">${I.clock}</span><span class="btn-text">${t('Zeitreise', 'Time travel')}</span>`;
  dock.insertBefore(btn, dock.querySelector('.n3-menu') || null);

  const bar = document.createElement('section');
  bar.className = 'n3-time';
  bar.hidden = true;
  bar.setAttribute('aria-label', t('Zeitreise', 'Time travel'));
  bar.innerHTML = `
    <div class="tm-head">
      <div class="tm-when"><b>--:--</b><span></span></div>
      <div class="tm-wx"></div>
      <button type="button" class="tm-now" data-tm="exit">${t('Zurück zu jetzt', 'Back to now')}</button>
    </div>
    <div class="tm-log" role="status"></div>
    <div class="tm-track"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="10000" value="10000" aria-label="${t('Zeitpunkt', 'Point in time')}"></div>
    <div class="tm-scale" aria-hidden="true"></div>
    <div class="tm-foot">
      <button type="button" data-tm="prev" aria-label="${t('Vorheriges Ereignis', 'Previous event')}">${I.prev}</button>
      <button type="button" class="tm-play" data-tm="play" aria-label="${t('Abspielen', 'Play')}">${I.play}</button>
      <button type="button" data-tm="next" aria-label="${t('Nächstes Ereignis', 'Next event')}">${I.next}</button>
      <button type="button" class="tm-speed" data-tm="speed" aria-label="${t('Geschwindigkeit', 'Speed')}">1×</button>
      <div class="tm-range" role="group" aria-label="${t('Zeitraum', 'Range')}">${[[1, t('Tag', 'day')], [3, t('Tage', 'days')], [7, t('Tage', 'days')]].map(([d, n]) => `<button type="button" data-days="${d}">${d}<span> ${n}</span></button>`).join('')}</div>
    </div>
    <div class="tm-hint"></div>`;
  root.append(bar);
  const $ = s => bar.querySelector(s);
  const input = $('input');
  const canvas = $('canvas');

  let on = false;
  let days = 1;
  let data = null;
  let T = 0;
  let playing = false;
  let speed = 1;
  let links = []; // 3D-Gerät ↔ Verlauf
  let events = [];
  let glow = [];
  let focus = null;
  let load = 0;
  let autoplay = false; // soll nach dem Laden weiterlaufen
  const saved = {};

  const LAMP = ['light', 'led', 'panel_leds', 'nanoleaf'];
  const lampOf = l => LAMP.includes(l.obj.data.type);
  const collect = () => Object.entries(deviceMapping).map(([id, raw]) => {
    const m = parseMappingTarget(raw);
    const obj = deviceObjects[id];
    return m && obj ? { id, dev: m.rawId, obj, name: obj.data.name } : null;
  }).filter(Boolean);
  const seen = l => (l.obj.data.type === 'blinds' ? ['windowcoverings_set'] : ['alarm_motion', 'alarm_presence', 'onoff', 'speaker_playing']).map(c => `${l.dev}:${c}`);

  // ── Bewegung und Temperatur als Farbe auf dem Boden ─────────────────────
  const buildGlow = () => {
    glow.forEach(g => { g.mesh.parent?.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.material.dispose(); });
    const rooms = window.HOMEPLAN_LOCAL?.smartConfig?.heatmapRooms || [];
    const plane = (geo, x, z, y) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, fog: false }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      mesh.raycast = () => {};
      mesh.visible = false;
      houseRoot.add(mesh);
      return mesh;
    };
    const inside = (r, p) => Math.abs(p[0] - r.x) <= r.w / 2 + 0.2 && Math.abs(p[2] - r.z) <= r.d / 2 + 0.2;
    glow = links.filter(l => ['alarm_motion', 'alarm_presence'].some(c => data.keys().includes(`${l.dev}:${c}`))).flatMap(l => {
      const p = l.obj.data.pos || [0, 0, 0];
      const room = rooms.find(r => inside(r, p));
      const same = room ? rooms.filter(r => r.tempKey && r.tempKey === room.tempKey) : [];
      const list = same.length ? same : room ? [room] : [];
      const shapes = list.length ? list.map(r => plane(new THREE.PlaneGeometry(r.w, r.d), r.x, r.z, 0.02)) : [plane(new THREE.CircleGeometry(1.3, 40), p[0], p[2], 0.02)];
      return shapes.map(mesh => { mesh.material.color.setHex(0x4dc3ff); mesh.material.blending = THREE.AdditiveBlending; return { mesh, kind: 'move', link: l }; });
    });
    rooms.filter(r => r.tempKey).forEach(r => glow.push({ mesh: plane(new THREE.PlaneGeometry(r.w, r.d), r.x, r.z, 0.016), kind: 'temp', dev: r.tempKey.split(':')[0] }));
  };
  const heat = c => {
    const stops = [[17, [59, 130, 246]], [20, [34, 190, 200]], [22, [70, 200, 110]], [24, [245, 158, 11]], [27, [239, 68, 68]]];
    let i = stops.findIndex(s => c <= s[0]);
    if (i < 0) i = stops.length - 1;
    if (i === 0) return new THREE.Color(...stops[0][1].map(v => v / 255));
    const f = Math.min(1, (c - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
    return new THREE.Color(...stops[i][1].map((v, k) => (stops[i - 1][1][k] + (v - stops[i - 1][1][k]) * f) / 255));
  };

  // Letzter Eintrag bis zum Zeitpunkt x
  const before = (list, x) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].t <= x) lo = m + 1; else hi = m; }
    return lo - 1;
  };
  // Wie viele Lampen im Zeitraum höchstens gleichzeitig an waren
  const mostLamps = () => {
    const lamps = links.filter(l => l.obj.isLampSource).map(l => seen(l));
    const times = new Set([data.from]);
    lamps.flat().forEach(k => data.changes(k).forEach(e => times.add(e.t)));
    data.segs.forEach(s => { if (s.start > data.from) times.add(s.start); });
    let most = 0;
    times.forEach(x => { most = Math.max(most, lamps.filter(keys => keys.some(k => data.at(k, x) === true)).length); });
    return most;
  };

  // ── Haus auf den Zeitpunkt T stellen ────────────────────────────────────
  const paintHouse = () => {
    links.forEach(l => {
      const { obj, dev, id } = l;
      const type = obj.data.type;
      if (type === 'vacuum') return;
      let state;
      let known = true;
      if (type === 'blinds') {
        const v = data.at(`${dev}:windowcoverings_set`, T);
        known = v !== undefined;
        if (known) obj.dim = Math.max(0, Math.min(1, v));
        state = obj.dim < 0.98;
      } else {
        const v = seen(l).map(k => data.at(k, T)).filter(x => x !== undefined);
        known = v.length > 0;
        state = v.some(x => x === true);
        const dim = data.at(`${dev}:dim`, T);
        if (dim !== undefined && lampOf(l)) obj.dim = dim > 0 ? dim : 1;
      }
      saved.apply(id, state);
      if (type === 'blinds') obj.shutterControl?.setPosition(obj.dim, true);
      obj.badge?.classList.toggle('is-unknown', !known);
    });
    glow.forEach(g => {
      let o = 0;
      if (g.kind === 'temp') {
        const c = data.temp(g.dev, T);
        if (c !== undefined) { o = 0.17; g.mesh.material.color.copy(heat(c)); }
      } else {
        // Leuchtet bei Bewegung auf und klingt dann ab
        for (const c of ['alarm_motion', 'alarm_presence']) {
          const key = `${g.link.dev}:${c}`;
          if (data.at(key, T) === true) { o = 0.42; break; }
          const list = data.changes(key);
          let i = before(list, T);
          while (i >= 0 && list[i].v !== false) i--;
          const past = list[i];
          if (past) o = Math.max(o, 0.36 * Math.max(0, 1 - (T - past.t) / (days * 600000)));
        }
      }
      g.mesh.material.opacity = o;
      g.mesh.visible = o > 0.01;
    });
  };

  const via = e => {
    const o = window.HomePlanHistory.origin(e);
    if (!o?.name) return '';
    return o.kind === 'flow' ? `Flow „${o.name}“` : o.kind === 'mood' ? `${t('Stimmung', 'Mood')} „${o.name}“` : o.kind === 'user' ? `${t('über', 'via')} ${o.name}` : '';
  };
  const what = e => {
    if (e.cap === 'windowcoverings_set') return e.v >= 0.98 ? t('offen', 'open') : e.v <= 0.02 ? t('zu', 'closed') : `${Math.round(e.v * 100)} %`;
    if (/^alarm_(motion|presence)/.test(e.cap)) return t('Bewegung', 'motion');
    return e.v ? t('an', 'on') : t('aus', 'off');
  };
  const row = (e, now) => `<div class="tm-ev${now ? ' is-now' : ''}${e.v ? ' is-on' : ''}"><time>${clock(e.t)}</time><b>${esc(e.link.name)}</b><span>${what(e)}</span><small>${esc(via(e))}</small></div>`;

  let textKey = '';
  const paintText = () => {
    $('.tm-when b').textContent = clock(T);
    $('.tm-when span').textContent = dayName(T);
    const w = window.HomePlanSky?.at(T);
    $('.tm-wx').textContent = w ? `${Math.round(w.temp)}° ${w.code === 0 ? t('Klar', 'Clear') : { rain: t('Regen', 'Rain'), snow: t('Schnee', 'Snow'), fog: t('Nebel', 'Fog'), cloudy: t('Bewölkt', 'Cloudy'), clear: t('Heiter', 'Fair') }[window.HomePlanSky.kind(w.code)]}` : '';
    const list = focus ? events.filter(e => e.link === focus) : events;
    const i = before(list, T) + 1;
    const show = list.slice(Math.max(0, i - 2), i).reverse();
    const key = `${focus?.id}|${show.map(e => e.t + e.link.id).join()}`;
    if (key === textKey) return;
    textKey = key;
    const head = focus ? `<button type="button" class="tm-focus" data-tm="unfocus">${esc(focus.name)} <i>×</i></button>` : '';
    $('.tm-log').innerHTML = head + (show.length ? show.map((e, n) => row(e, n === 0)).join('') : `<div class="tm-ev"><span>${focus ? t('Davor ist nichts bekannt', 'Nothing known before this') : t('Bis hier war nichts los', 'Nothing happened up to here')}</span></div>`);
  };
  const show = () => {
    if (!data) return;
    T = Math.max(data.from, Math.min(data.to, T));
    if (window.HomePlanSky) window.HomePlanSky.time = T;
    input.value = String(Math.round((T - data.from) / (data.to - data.from) * 10000));
    input.setAttribute('aria-valuetext', `${dayName(T)} ${clock(T)}`);
    bar.style.setProperty('--tm', `${(T - data.from) / (data.to - data.from) * 100}%`);
    paintHouse();
    paintText();
  };

  // ── Zeitleiste: Tag und Nacht, wie viele Lichter an waren, Bewegung ─────
  const paintTrack = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !data) return;
    const r = Math.min(2, devicePixelRatio || 1);
    canvas.width = w * r;
    canvas.height = h * r;
    const g = canvas.getContext('2d');
    g.scale(r, r);
    const at = x => data.from + (data.to - data.from) * x / w;
    const lamps = links.filter(lampOf).map(l => `${l.dev}:onoff`);
    const moves = links.flatMap(l => ['alarm_motion', 'alarm_presence'].map(c => `${l.dev}:${c}`)).filter(k => data.keys().includes(k));
    const count = [];
    for (let x = 0; x < w; x += 2) {
      const deg = (window.HomePlanSky?.sun(at(x)).alt ?? 0) * 57.3;
      const f = Math.max(0, Math.min(1, (deg + 6) / 14));
      g.fillStyle = `rgba(${Math.round(30 + 70 * f)}, ${Math.round(41 + 120 * f)}, ${Math.round(92 + 130 * f)}, ${0.45 + 0.2 * f})`;
      g.fillRect(x, 0, 2, h);
      count.push(lamps.filter(k => data.at(k, at(x)) === true).length);
    }
    const max = Math.max(3, ...count);
    const base = h - 9;
    g.beginPath();
    g.moveTo(0, base);
    count.forEach((c, i) => { const y = base - c / max * (base - 6); g.lineTo(i * 2, y); g.lineTo(i * 2 + 2, y); });
    g.lineTo(w, base);
    const fill = g.createLinearGradient(0, 0, 0, base);
    fill.addColorStop(0, 'rgba(255,205,110,.95)');
    fill.addColorStop(1, 'rgba(255,170,70,.35)');
    g.fillStyle = fill;
    g.fill();
    for (let x = 0; x < w; x += 2) {
      const T0 = at(x);
      const T1 = at(x + 2);
      const known = moves.some(k => data.at(k, T0) !== undefined);
      if (!known) { if (x % 6 === 0) { g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x, h - 5, 2, 2); } continue; }
      const busy = moves.some(k => {
        if (data.at(k, T0) === true) return true;
        const list = data.changes(k);
        for (let i = before(list, T1 - 1); i >= 0 && list[i].t >= T0; i--) if (list[i].v) return true;
        return false;
      });
      if (busy) { g.fillStyle = '#5ccbff'; g.fillRect(x, h - 7, 2, 6); }
    }
    const steps = days === 1 ? 4 : days === 3 ? 6 : 7;
    $('.tm-scale').innerHTML = Array.from({ length: steps + 1 }, (_, i) => {
      const x = data.from + (data.to - data.from) * i / steps;
      return `<span>${days === 1 ? clock(x) : new Date(x).toLocaleDateString(loc, { weekday: 'short' }) + (days === 3 ? ` ${new Date(x).getHours()}h` : '')}</span>`;
    }).join('');
    const from = moves.map(k => { for (let i = 0; i <= 200; i++) { const x = data.from + (data.to - data.from) * i / 200; if (data.at(k, x) !== undefined) return x; } return Infinity; });
    const start = Math.max(...from.filter(Number.isFinite));
    const blinds = links.some(l => l.obj.data.type === 'blinds' && data.at(`${l.dev}:windowcoverings_set`, data.from) === undefined);
    const gap = Number.isFinite(start) && start - data.from > 3600000;
    $('.tm-hint').innerHTML = `<i class="is-lamp"></i>${t('Lichter an', 'Lights on')}<i class="is-move"></i>${t('Bewegung', 'Motion')}${gap ? ` ${t('(vollständig ab', '(complete from')} ${start < Date.now() - 86400000 ? `${new Date(start).toLocaleDateString(loc, { weekday: 'short' })} ` : ''}${clock(start)})` : ''}${blinds ? `<span>${t('Ältere Lücken füllen sich, je länger das Dashboard mitschreibt.', 'Older gaps fill in the longer the dashboard records.')}</span>` : ''}`;
  };

  // Haus in den freien Platz über dem Feld rücken
  const frame = (open, bar_ = bar) => {
    if (typeof camera === 'undefined') return;
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (open && w && h) {
      const side = w >= 900 && bar_.offsetWidth < 400; // breites Fenster: Platz ist darüber, nicht daneben
      if (side) {
        camera.zoom = 0.96;
        camera.setViewOffset(w, h, Math.round(-(bar_.offsetWidth + 20) / 2), 0, w, h);
        camera.updateProjectionMatrix();
        if (typeof updateLabels === 'function') updateLabels(true);
        return;
      }
      const top = dock.offsetTop + dock.offsetHeight + 14;
      const low = h - bar_.offsetHeight - 30;
      camera.zoom = Math.max(0.5, Math.min(1, (low - top) / (h - top - 30) * 1.12));
      camera.setViewOffset(w, h, 0, Math.round(h / 2 - (top + low) / 2), w, h);
    } else {
      camera.zoom = 1;
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
    if (typeof updateLabels === 'function') updateLabels(true);
  };

  // ── Ein- und Aussteigen ─────────────────────────────────────────────────
  const freeze = () => {
    saved.apply = applyDeviceState;
    ['applyDeviceState', 'applyHomeyDevices', 'applyHomeAssistantEntities', 'applyUnmappedLightsOff', 'saveDeviceStatesToCache', 'debounceSaveDeviceStates', 'toggleDevice', 'openControlCard', 'setAllLights'].forEach(n => {
      if (typeof window[n] !== 'function') return;
      saved[n] = window[n];
      window[n] = () => {};
    });
  };
  const thaw = () => {
    Object.keys(saved).forEach(n => { if (n !== 'apply') { window[n] = saved[n]; delete saved[n]; } });
    links.forEach(l => { l.obj._hasApplied = false; l.obj.badge?.classList.remove('is-unknown'); });
    try { applyHomeyDevices(homeyRawDevicesById); } catch {}
    try { applyHomeAssistantEntities(haEntitiesById); } catch {}
    syncAllBridgesOnce?.();
  };
  const setPlay = p => {
    playing = p;
    autoplay = p;
    const b = $('.tm-play');
    b.innerHTML = p ? I.pause : I.play;
    b.setAttribute('aria-label', p ? t('Anhalten', 'Pause') : t('Abspielen', 'Play'));
  };
  // Lädt den Verlauf. play = danach loslaufen, auch wenn zwischendurch der Zeitraum gewechselt wurde
  async function fetchData(keep, play) {
    const mine = ++load;
    bar.classList.add('is-loading');
    bar.querySelectorAll('[data-days]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days)));
    const [d] = await Promise.all([window.HomePlanHistory.load(days), window.HomePlanSky?.weather().catch(() => {})]);
    if (mine !== load || !on) return;
    data = d;
    links = collect();
    events = links.flatMap(l => seen(l).flatMap(k => {
      const cap = k.split(':').pop();
      const move = /^alarm_(motion|presence)/.test(cap);
      return d.changes(k).filter(e => !move || e.v).map(e => ({ ...e, cap, link: l }));
    })).sort((a, b) => a.t - b.t);
    buildGlow();
    if (!keep) T = d.from;
    textKey = '';
    const note = $('.tm-log');
    await window.HomePlanFast?.prepare?.(mostLamps(), p => { if (mine === load && on) note.innerHTML = `<div class="tm-ev"><span>${t('Bereite das Haus vor…', 'Preparing the house…')} ${Math.round(p * 100)} %</span></div>`; });
    if (mine !== load || !on) return;
    textKey = '';
    paintTrack();
    show();
    frame(true);
    // Zwei Bilder abwarten: Hier baut die Grafikkarte einmal alles auf, danach läuft es ohne Aussetzer
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (mine !== load || !on) return;
    bar.classList.remove('is-loading');
    lastFrame = 0;
    if (play) setPlay(true);
  }
  async function enter() {
    if (on) return exit();
    if (typeof deviceObjects === 'undefined' || typeof deviceMapping === 'undefined') return;
    window.HomePlanPreview?.exit();
    window.HomePlanStars?.exit();
    if (window.HouseEditor?.state?.active) window.HouseEditor.toggle(false);
    if (typeof fpvMode !== 'undefined' && fpvMode) window.toggleFPVMode(false);
    window.closeControlCard?.();
    on = true;
    focus = null;
    links = collect();
    freeze();
    document.body.classList.add('n3-past');
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    bar.hidden = false;
    $('.tm-log').innerHTML = `<div class="tm-ev"><span>${t('Hole den Verlauf…', 'Loading history…')}</span></div>`;
    requestAnimationFrame(loop);
    autoplay = true;
    await fetchData(false, true);
  }
  function exit() {
    if (!on) return;
    on = false;
    load++;
    setPlay(false);
    if (window.HomePlanSky) window.HomePlanSky.time = null;
    glow.forEach(g => { g.mesh.parent?.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.material.dispose(); });
    glow = [];
    document.body.classList.remove('n3-past');
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
    bar.hidden = true;
    data = null;
    frame(false);
    thaw();
    window.HomePlanFast?.release?.();
  }

  let lastFrame = 0;
  function loop(now) {
    if (!on) return;
    requestAnimationFrame(loop);
    if (document.body.dataset.tab && document.body.dataset.tab !== 'v5') return exit();
    const dt = Math.min(100, now - (lastFrame || now));
    lastFrame = now;
    if (!playing || !data) return;
    T += (data.to - data.from) / 60000 * dt * speed;
    if (T >= data.to) { T = data.to; setPlay(false); }
    show();
  }
  const jump = dir => {
    const list = focus ? events.filter(e => e.link === focus) : events;
    const e = dir > 0 ? list.find(x => x.t > T + 500) : list.filter(x => x.t < T - 500).at(-1);
    setPlay(false);
    if (e) { T = e.t; show(); }
  };

  btn.addEventListener('click', enter);
  input.addEventListener('input', () => { if (!data) return; setPlay(false); T = data.from + (data.to - data.from) * Number(input.value) / 10000; show(); });
  input.addEventListener('keydown', e => {
    const step = { ArrowLeft: -300000, ArrowRight: 300000, PageDown: -3600000, PageUp: 3600000 }[e.key];
    if (!step || !data) return;
    e.preventDefault();
    setPlay(false);
    T += step;
    show();
  });
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.days) { const go = autoplay; days = Number(b.dataset.days); setPlay(false); autoplay = go; return fetchData(Boolean(data), go); }
    const a = b.dataset.tm;
    if (a === 'exit') exit();
    else if (a === 'play') { if (!data) return; if (!playing && T >= data.to - 1000) T = data.from; lastFrame = 0; setPlay(!playing); }
    else if (a === 'speed') { speed = { 1: 2, 2: 4, 4: 0.5, 0.5: 1 }[speed]; b.textContent = `${String(speed).replace('.', en ? '.' : ',')}×`; }
    else if (a === 'prev') jump(-1);
    else if (a === 'next') jump(1);
    else if (a === 'unfocus') { focus = null; textKey = ''; show(); }
  });
  // Antippen schaltet in der Zeitreise nichts, sondern zeigt den Verlauf dieses Geräts
  document.getElementById('labels-container')?.addEventListener('click', e => {
    if (!on) return;
    const badge = e.target.closest('.device-badge');
    if (!badge) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    focus = links.find(l => l.obj.badge === badge) || null;
    textKey = '';
    show();
  }, true);
  document.addEventListener('keydown', e => { if (on && e.key === 'Escape') { e.stopImmediatePropagation(); exit(); } }, true);
  addEventListener('resize', () => { if (on) { paintTrack(); frame(true); } });
  window.HomePlanTime = { enter, exit, active: () => on, frame, seek: x => { T = x; setPlay(false); show(); } };
})();
