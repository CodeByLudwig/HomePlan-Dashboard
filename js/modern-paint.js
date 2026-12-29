// Licht malen: im 3D-Haus mit dem Finger durch die Zimmer wischen. Halten und hoch- oder runterziehen dimmt den Raum.
(() => {
  const root = document.getElementById('hp-3d-root');
  const stage = document.getElementById('canvas-container');
  const menu = document.querySelector('#top-overlay .n3-menu');
  if (document.documentElement.dataset.ui !== 'neu' || !root || !stage || !menu) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const svg = p => `<svg class="n3-i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const BRUSH = svg('<path d="M20 4c-5 1.500-9 5-11.500 9l2.500 2.500C15 13 18.500 9 20 4zM8 13.500c-2.500 0-3.500 1.800-3.500 3.500 0 1.200-.6 2.200-1.500 2.800 3.500.7 7.500-.3 7.500-3.800"/>');
  const COLORS = [['#ff8a1f', t('Orange', 'Orange')], ['#ff3b30', t('Rot', 'Red')], ['#ff4fa3', t('Pink', 'Pink')], ['#8b5cff', t('Violett', 'Violet')], ['#2f7bff', t('Blau', 'Blue')], ['#17d3c4', t('Türkis', 'Teal')], ['#38d66b', t('Grün', 'Green')]];

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-paint';
  btn.className = 'dock-btn';
  btn.title = t('Licht malen: mit dem Finger durch die Zimmer wischen', 'Paint light: swipe through the rooms');
  btn.innerHTML = `<span class="btn-icon">${BRUSH}</span><span class="btn-text">${t('Licht malen', 'Paint light')}</span>`;
  menu.prepend(btn);

  const layer = document.createElement('div');
  layer.className = 'n3-paint';
  layer.hidden = true;
  layer.innerHTML = `<canvas aria-hidden="true"></canvas><div class="pt-tip" role="status" hidden></div>
    <div class="pt-bar" role="toolbar" aria-label="${t('Licht malen', 'Paint light')}">
      <div class="pt-row">
        <button type="button" data-pt="on" class="pt-word" aria-pressed="true">${t('An', 'On')}</button>
        <button type="button" data-pt="off" class="pt-word" aria-pressed="false">${t('Aus', 'Off')}</button>
        <span class="pt-dots">${COLORS.map(([c, n]) => `<button type="button" data-pt="${c}" aria-label="${n}" title="${n}" aria-pressed="false" style="--c:${c}"></button>`).join('')}</span>
      </div>
      <div class="pt-row pt-foot">
        <span class="pt-hint">${t('Wischen schaltet. Halten und hochziehen macht heller.', 'Swipe to switch. Hold and drag up to brighten.')}</span>
        <button type="button" data-pt="undo" class="pt-word" disabled>${t('Rückgängig', 'Undo')}</button>
        <button type="button" data-pt="done" class="pt-word pt-done">${t('Fertig', 'Done')}</button>
      </div>
    </div>`;
  root.append(layer);
  const $ = s => layer.querySelector(s);
  const canvas = $('canvas');
  const tip = $('.pt-tip');
  const LAMP = ['light', 'led', 'panel_leds', 'nanoleaf'];

  let on = false;
  let brush = 'on';
  let areas = [];
  let history = [];
  let stroke = null;
  let trail = [];
  let flashes = [];
  let raf = 0;

  // ── Lampen und Räume ────────────────────────────────────────────────────
  const capsOf = id => { const m = parseMappingTarget(deviceMapping[id]); return m?.bridge === 'homey' ? homeyRawDevicesById[m.rawId]?.capabilitiesObj || {} : {}; };
  const hasColor = id => id !== 'az_wandlicht' && Boolean(capsOf(id).light_hue) || parseMappingTarget(deviceMapping[id])?.bridge === 'ha' && ['led', 'nanoleaf'].includes(deviceObjects[id].data.type);
  const canDim = id => Boolean(capsOf(id).dim) || parseMappingTarget(deviceMapping[id])?.bridge === 'ha';
  const lampsOf = room => Object.keys(deviceObjects).filter(id => deviceRoomMap[id] === room && LAMP.includes(deviceObjects[id].data.type) && parseMappingTarget(deviceMapping[id]));
  const nameOf = room => ROOMS.find(r => r.id === room)?.name?.replace(/<[^>]*>/g, '') || '';
  let ray = null; // THREE lädt erst mit dem 3D-Haus
  const roomAt = e => {
    const b = stage.getBoundingClientRect();
    const r = (ray ||= new THREE.Raycaster());
    r.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), camera);
    const { origin: o, direction: d } = r.ray;
    if (d.y > -0.01) return null;
    const k = (0.3 - o.y) / d.y;
    const x = o.x + d.x * k;
    const z = o.z + d.z * k;
    if (areas.length) { const a = window.HomePlanAreas.hit(areas, x, z, 0.1); return a ? a.room : null; }
    const near = ROOMS.filter(q => Array.isArray(q.labelPos)).map(q => [Math.hypot(q.labelPos[0] - x, q.labelPos[2] - z), q.id]).sort((p, q) => p[0] - q[0])[0];
    return near && near[0] < 2.6 ? near[1] : null;
  };

  // ── Schalten ────────────────────────────────────────────────────────────
  const send = async (id, list, note = stroke?.before.get(id)) => {
    list.forEach(([cap]) => note?.sent.add(cap));
    const m = parseMappingTarget(deviceMapping[id]);
    if (m?.bridge !== 'homey' || !homeyConnected) return;
    const caps = capsOf(id);
    for (const [cap, v] of list) {
      if (!caps[cap]) continue;
      caps[cap].value = v;
      let ok = false;
      try { ok = await sendHomeyCapability(m.rawId, cap, v); } catch {}
      if (!ok) { showToast(`${deviceObjects[id].data.name}: ${t('antwortet nicht', 'not responding')}`); return; }
    }
  };
  const isHa = id => parseMappingTarget(deviceMapping[id])?.bridge === 'ha';
  const tint = (id, hex) => {
    const o = deviceObjects[id];
    const n = parseInt(hex.slice(1), 16);
    o.currentColor = hex;
    o.data.color = n;
    [o.light, o.fillLight].forEach(l => l?.color?.setHex(n));
    [o.glowMat, o.haloMat].forEach(l => l?.color?.setHex(n));
    if (o.data.type === 'nanoleaf') o.glowMesh?.traverse(c => { if (c.isMesh && (c.userData.isBar || c.userData.isBacklight)) c.material.color.setHex(n); });
  };
  const keep = id => {
    if (stroke.before.has(id)) return;
    const o = deviceObjects[id];
    const c = capsOf(id);
    const v = k => c[k]?.value;
    stroke.before.set(id, { sent: new Set(), on: o.data.on, dim: o.dim, color: o.currentColor, data: o.data.color, caps: ['light_mode', 'light_hue', 'light_saturation', 'light_temperature', 'dim'].filter(k => v(k) !== undefined && v(k) !== null).map(k => [k, v(k)]) });
  };
  const paintRoom = room => {
    if (!room || stroke.rooms.has(room)) return;
    stroke.rooms.add(room);
    const all = lampsOf(room);
    const color = brush[0] === '#' ? brush : null;
    // Farbe nur auf Farblampen. Gibt es im Raum keine, geht das normale Licht an.
    const list = color && all.some(hasColor) ? all.filter(hasColor) : all;
    flash(room, brush === 'off' ? '#5b6b8c' : color || '#ffd27a');
    say(all.length ? `${nameOf(room)} ${brush === 'off' ? t('aus', 'off') : t('an', 'on')}` : `${nameOf(room)}: ${t('keine Lampe', 'no lamp')}`);
    list.forEach(id => {
      const o = deviceObjects[id];
      const want = brush !== 'off';
      const dye = color && hasColor(id);
      if (o.data.on === want && !dye) return;
      keep(id);
      if (isHa(id)) { if (dye) setDeviceColor(id, color); else toggleDevice(id); return; }
      if (dye) tint(id, color);
      const was = o.data.on;
      // Ausgeschaltete Lampen melden oft Helligkeit 0. Beim Einschalten nehmen sie ihre letzte Helligkeit.
      if (want && !was && !o.dim) o.dim = 1;
      applyDeviceState(id, want);
      const hsv = dye ? hexToHsv(color) : null;
      send(id, [...(was !== want ? [['onoff', want]] : []), ...(dye ? [['light_mode', 'color'], ['light_hue', hsv.h], ['light_saturation', hsv.s]] : [])]);
    });
  };
  const level = room => {
    const l = lampsOf(room).filter(canDim);
    const lit = l.filter(id => deviceObjects[id].data.on);
    return lit.length ? lit.reduce((s, id) => s + (deviceObjects[id].dim || 1), 0) / lit.length : 0.05;
  };
  const dimRoom = (room, v, final) => {
    // Sind schon Lampen an, werden nur diese gedimmt. Sonst geht der Raum an.
    stroke.dims ||= (l => (l.some(id => deviceObjects[id].data.on) ? l.filter(id => deviceObjects[id].data.on) : l))(lampsOf(room).filter(canDim));
    stroke.dims.forEach(id => {
      keep(id);
      deviceObjects[id].dim = v;
      applyDeviceState(id, true);
      if (!final) return;
      if (isHa(id)) window.HAConnector?.setDim(haBaseUrl, haToken, parseMappingTarget(deviceMapping[id]).rawId, deviceObjects[id].data, v);
      else send(id, [...(stroke.before.get(id).on ? [] : [['onoff', true]]), ['dim', v]]);
    });
  };
  const undo = () => {
    const last = history.pop();
    $('[data-pt="undo"]').disabled = !history.length;
    last?.forEach((b, id) => {
      const o = deviceObjects[id];
      if (!o) return;
      if (isHa(id)) { if (o.data.on !== b.on) toggleDevice(id); return; }
      if (b.color) tint(id, b.color); else if (b.data !== undefined && b.data !== o.data.color) { tint(id, `#${b.data.toString(16).padStart(6, '0')}`); o.currentColor = undefined; }
      o.dim = b.dim;
      applyDeviceState(id, b.on);
      // Nur zurückstellen, was dieser Wisch geändert hat. Aus kommt zuletzt: Manche Lampen gehen bei einem neuen Wert von selbst an.
      const dyed = b.sent.has('light_hue');
      const mode = b.caps.find(c => c[0] === 'light_mode')?.[1];
      const list = b.caps.filter(([k, v]) => (k === 'dim' ? b.sent.has('dim') && v > 0 : dyed && (mode === 'temperature' ? !['light_hue', 'light_saturation'].includes(k) : k !== 'light_temperature')));
      send(id, [...list, ...(list.length || b.sent.has('onoff') ? [['onoff', b.on]] : [])], null);
    });
    if (last) say(t('Zurückgenommen', 'Undone'));
  };

  // ── Spur, Aufleuchten, Hinweis ──────────────────────────────────────────
  let tipTimer = 0;
  const say = (text, e) => {
    tip.textContent = text;
    tip.hidden = false;
    if (e) { const b = layer.getBoundingClientRect(); stroke.at = [Math.max(80, Math.min(b.width - 80, e.clientX - b.left)), Math.max(70, e.clientY - b.top - 64)]; }
    if (stroke?.at) { tip.style.left = `${stroke.at[0]}px`; tip.style.top = `${stroke.at[1]}px`; }
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { tip.hidden = true; }, 1100);
  };
  const flash = (room, color) => {
    areas.filter(a => a.room === room).forEach(a => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(a.w, a.d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(a.x, 0.03, a.z);
      m.raycast = () => {};
      houseRoot.add(m);
      flashes.push({ m, t: performance.now() });
    });
    run();
  };
  const killFlash = f => { f.m.parent?.remove(f.m); f.m.geometry.dispose(); f.m.material.dispose(); };
  const draw = now => {
    raf = 0;
    flashes = flashes.filter(f => {
      const k = 1 - (now - f.t) / 700;
      if (k > 0) { f.m.material.opacity = 0.55 * k * k; return true; }
      killFlash(f);
      return false;
    });
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    trail = trail.filter(p => now - p.t < 480);
    g.lineCap = 'round';
    g.globalCompositeOperation = 'lighter';
    for (let i = 1; i < trail.length; i++) {
      const [a, b] = [trail[i - 1], trail[i]];
      if (b.first) continue;
      const k = 1 - (now - b.t) / 480;
      [[34, 0.1], [16, 0.22], [5, 0.85]].forEach(([w, o]) => {
        g.strokeStyle = b.c;
        g.globalAlpha = o * k;
        g.lineWidth = w * (0.4 + 0.6 * k);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      });
    }
    if (trail.length || flashes.length) run();
  };
  const run = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const mark = (e, first) => {
    const b = canvas.getBoundingClientRect();
    trail.push({ x: e.clientX - b.left, y: e.clientY - b.top, t: performance.now(), first, c: brush === 'off' ? '#7f93bd' : brush === 'on' ? '#ffd27a' : brush });
    run();
  };

  // ── Finger ──────────────────────────────────────────────────────────────
  const finish = () => {
    clearTimeout(stroke.hold);
    if (stroke.before.size) { history.push(stroke.before); history = history.slice(-20); }
    $('[data-pt="undo"]').disabled = !history.length;
    layer.classList.remove('is-dim');
    stroke = null;
  };
  canvas.addEventListener('pointerdown', e => {
    if (stroke || e.button > 0) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const room = roomAt(e);
    stroke = { id: e.pointerId, x: e.clientX, y: e.clientY, room, rooms: new Set(), before: new Map(), mode: '' };
    mark(e, true);
    stroke.hold = setTimeout(() => {
      if (!stroke || stroke.mode || !room) return;
      stroke.mode = 'dim';
      if (!lampsOf(room).some(canDim)) { stroke.mode = 'none'; return say(`${nameOf(room)}: ${t('nicht dimmbar', 'not dimmable')}`, e); }
      stroke.from = stroke.v = level(room);
      layer.classList.add('is-dim');
      navigator.vibrate?.(12);
      say(`${nameOf(room)} ${Math.round(stroke.from * 100)} %`, e);
    }, 420);
  });
  canvas.addEventListener('pointermove', e => {
    if (!stroke || e.pointerId !== stroke.id) return;
    if (stroke.mode === 'dim') {
      stroke.v = Math.max(0.05, Math.min(1, stroke.from + (stroke.y - e.clientY) / 220));
      if (Math.abs(e.clientY - stroke.y) > 6) stroke.moved = true;
      if (stroke.moved) dimRoom(stroke.room, stroke.v, false);
      return say(`${nameOf(stroke.room)} ${Math.round(stroke.v * 100)} %`, e);
    }
    if (stroke.mode === 'none') return;
    if (!stroke.mode && Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) < 9) return;
    if (!stroke.mode) { stroke.mode = 'paint'; clearTimeout(stroke.hold); say('', e); tip.hidden = true; paintRoom(stroke.room); }
    (e.getCoalescedEvents?.() || []).concat(e).forEach(p => {
      if (p.clientX === undefined) return;
      const b = layer.getBoundingClientRect();
      stroke.at = [Math.max(80, Math.min(b.width - 80, p.clientX - b.left)), Math.max(70, p.clientY - b.top - 64)];
      mark(p);
      paintRoom(roomAt(p));
    });
  });
  const up = e => {
    if (!stroke || e.pointerId !== stroke.id) return;
    if (e.type === 'pointerup') {
      if (!stroke.mode) { say('', e); tip.hidden = true; paintRoom(stroke.room); }
      else if (stroke.mode === 'dim' && stroke.moved) dimRoom(stroke.room, stroke.v, true);
    } else if (stroke.mode === 'dim' && stroke.moved) dimRoom(stroke.room, stroke.v, true);
    finish();
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  // ── Ein- und Aussteigen ─────────────────────────────────────────────────
  // Das Haus rückt über die Leiste, damit kein Zimmer verdeckt ist
  const size = () => {
    const w = canvas.width = layer.clientWidth;
    const h = canvas.height = layer.clientHeight;
    const dock = document.getElementById('top-overlay');
    const top = dock.offsetTop + dock.offsetHeight + 8;
    const low = layer.querySelector('.pt-bar').offsetTop - 12;
    if (!w || low <= top) return;
    camera.zoom = Math.max(0.5, Math.min(1, (low - top) / (h - top - 12)));
    camera.setViewOffset(w, h, 0, Math.round(h / 2 - (top + low) / 2), w, h);
    camera.updateProjectionMatrix();
    updateLabels(true);
  };
  function enter() {
    if (on) return exit();
    if (typeof deviceObjects === 'undefined' || typeof deviceMapping === 'undefined' || typeof deviceRoomMap === 'undefined') return;
    if (window.HouseEditor?.state?.active) window.HouseEditor.toggle(false);
    if (typeof fpvMode !== 'undefined' && fpvMode) window.toggleFPVMode(false);
    window.HomePlanTime?.exit();
    window.HomePlanPreview?.exit();
    window.HomePlanStars?.exit();
    window.closeControlCard?.();
    on = true;
    areas = window.HomePlanAreas?.rects() || [];
    history = [];
    $('[data-pt="undo"]').disabled = true;
    document.body.classList.add('n3-painting');
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    layer.hidden = false;
    size();
  }
  function exit() {
    if (!on) return;
    if (stroke) finish();
    on = false;
    document.body.classList.remove('n3-painting');
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
    layer.hidden = true;
    tip.hidden = true;
    flashes.forEach(killFlash);
    flashes = [];
    trail = [];
    camera.zoom = 1;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    updateLabels(true);
  }
  btn.addEventListener('click', enter);
  layer.querySelector('.pt-bar').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = b.dataset.pt;
    if (k === 'done') return exit();
    if (k === 'undo') return undo();
    brush = k;
    layer.querySelectorAll('[aria-pressed]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  document.getElementById('btn-time')?.addEventListener('click', exit, true);
  document.addEventListener('keydown', e => { if (on && e.key === 'Escape') { e.stopImmediatePropagation(); exit(); } }, true);
  addEventListener('resize', () => { if (on) size(); });
  new MutationObserver(() => { if (on && (document.body.dataset.tab !== 'v5' || document.body.classList.contains('n-locked'))) exit(); }).observe(document.body, { attributes: true, attributeFilter: ['data-tab', 'class'] });
  window.HomePlanPaint = { enter, exit, active: () => on, lampsOf };
})();
