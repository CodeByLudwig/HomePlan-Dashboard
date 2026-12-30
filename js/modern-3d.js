// Oberfläche des 3D-Hauses im Design "neu": Symbole, Leiste, Gerätekarte, Übersicht, Editor, Rundgang, Kamera.
// Die Logik bleibt in homey-api.js, house-editor.js, animations-fpv.js und smart-enhancements.js. Gehört zu css/modern-3d.css.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const root = document.getElementById('hp-3d-root');
  if (!root) return;
  const $ = (sel, el = root) => el.querySelector(sel);
  const $$ = (sel, el = root) => [...el.querySelectorAll(sel)];
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const body = document.body;
  const compact = matchMedia('(max-width:900px), (max-height:500px) and (pointer:coarse)');
  const touch = matchMedia('(pointer:coarse)').matches;

  // ── Symbole statt Emojis ────────────────────────────────────────────────
  const OWN = {
    cube: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>',
    plan: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v7h8M4 14.500h8V20"/>',
    walk: '<circle cx="13" cy="4.300" r="1.700"/><path d="M8.500 13l1.500-3.500L13 8l2.500 3.500 3 1M13 8l-1 6 3 3 1 4.500M12 14l-1.800 4L7.500 21.500"/>',
    tag: '<path d="M4 4h7.500l8.500 8.500-7.500 7.500L4 11.500zM8 8h.01"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
    off: '<circle cx="12" cy="12" r="9"/><path d="M5.700 5.700l12.600 12.600"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.200"/>',
    wall: '<rect x="3" y="5" width="18" height="14" rx="1.500"/><path d="M3 9.700h18M3 14.300h18M9 5v4.700M15 9.700v4.600M9 14.300V19"/>',
    square: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
    sofa: '<path d="M5 11V8a2 2 0 012-2h10a2 2 0 012 2v3M3 12.500a2 2 0 014 0V14h10v-1.500a2 2 0 014 0V18H3zM6 18v1.500M18 18v1.500"/>',
    bed: '<path d="M3 18.500V6M3 15h18v3.500M21 15v-2a3 3 0 00-3-3h-7v5M7 11.500h.01"/>',
    laptop: '<rect x="5" y="5" width="14" height="10" rx="1.500"/><path d="M2.500 19h19"/>',
    pointer: '<path d="M5 3.500l14.500 7.500-6.300 1.900L10 19z"/>',
    undo: '<path d="M9 14L4 9l5-5M4 9h10a5.500 5.500 0 010 11h-3"/>',
    left: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    box: '<path d="M3 7.500L12 3l9 4.500v9L12 21l-9-4.500zM3 7.500l9 4.500 9-4.500M12 12v9"/>',
    upload: '<path d="M12 20V9M7 13l5-5 5 5M5 4h14"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    turnl: '<path d="M4 11a8 8 0 112.300 6.300M4 5v6h6"/>',
    turnr: '<path d="M20 11a8 8 0 10-2.300 6.300M20 5v6h-6"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1.500 0 2-1 1.500-2.200-.6-1.500.3-2.800 2-2.800H18a3 3 0 003-3c0-5.500-4-10-9-10z"/><path d="M7.500 11.500h.01M10 7.500h.01M14.500 7.500h.01"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    spark: '<path d="M12 3l1.900 5.100L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900z"/>'
  };
  const icon = name => `<svg class="n3-i" data-i="${name}" viewBox="0 0 24 24" aria-hidden="true">${OWN[name] || `<use href="#i-${name}"></use>`}</svg>`;
  const EMOJI = {
    '📐': 'cube', '⬆': 'up', '🚶': 'walk', '🏷': 'tag', '🛠': 'edit', '⛶': 'expand', '✕': 'x', '🗺': 'layers', '☀': 'sun', '🔅': 'sun',
    '🌡': 'thermometer', '⚡': 'bolt', '🌧': 'rain', '❄': 'snowfall', '🌫': 'fog', '☁': 'cloud', '🌤': 'cloudsun', '🚫': 'off', '🤖': 'robot',
    '💡': 'lamp', '🌈': 'palette', '🎨': 'palette', '🌐': 'globe', '🌙': 'moon', '🍳': 'flame', '🎵': 'music', '🏃': 'motion', '💻': 'laptop',
    '📡': 'sensor', '📺': 'tv', '🗣': 'speaker', '🚪': 'door', '🚿': 'drop', '🛋': 'sofa', '🛏': 'bed', '🪟': 'blinds', '👤': 'user', '🏠': 'home',
    '🛡': 'shield', '🚨': 'alert', '⚠': 'alert', '📈': 'chart', '🎚': 'sliders', '🔋': 'battery', '⏻': 'power', '▾': 'chevdown', '▸': 'chevup',
    '✏': 'edit', '👆': 'pointer', '🧱': 'wall', '⬜': 'square', '🖼': 'image', '🗑': 'trash', '🔄': 'turnr', '↩': 'undo', '✅': 'check', '✔': 'check',
    '⭐': 'star', '➕': 'plus', '📦': 'box', '📤': 'upload', '📥': 'download', '↺': 'turnl', '↻': 'turnr', '⬅': 'left', '➡': 'right', '⬇': 'down',
    '📍': 'pin', '🔌': 'plug', '🔗': 'link', '✨': 'spark', '▶': 'play', '💨': 'wind', '💾': 'check'
  };
  const FIND = new RegExp(`(${Object.keys(EMOJI).join('|')})\\uFE0F?\\s*`, 'gu');
  // Ersetzt bekannte Emojis in Textknoten durch Symbole. Danach ist keins mehr da, also keine Beobachter-Schleife.
  const dress = node => {
    if (!node || !node.isConnected) return;
    const list = [];
    if (node.nodeType === 3) list.push(node);
    else {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) list.push(walker.currentNode);
    }
    list.forEach(text => {
      if (!text.parentElement || text.parentElement.closest('select,option,svg,script,style')) return;
      FIND.lastIndex = 0;
      if (!FIND.test(text.nodeValue)) return;
      const box = document.createElement('span');
      text.nodeValue.split(FIND).forEach((part, i) => {
        if (i % 2) box.insertAdjacentHTML('beforeend', icon(EMOJI[part]));
        else if (part) box.append(part);
      });
      text.replaceWith(...box.childNodes);
    });
  };
  const watch = (el, after) => {
    if (!el) return;
    dress(el);
    after?.();
    new MutationObserver(records => {
      records.forEach(m => (m.type === 'characterData' ? dress(m.target) : m.addedNodes.forEach(dress)));
      after?.();
    }).observe(el, { childList: true, characterData: true, subtree: true });
  };

  const card = $('#light-control-card');
  const side = $('#sidebar');
  const hud = $('#overview-hud');
  const edHud = $('#house-editor-hud');
  const walkHud = $('#fpv-hud');
  const dock = $('#top-overlay');
  const stage = $('#canvas-container');

  // ── Leiste oben: Hauptknöpfe direkt, der Rest im Menü (css/modern-3d.css) ──
  const menu = document.createElement('div');
  menu.className = 'n3-menu';
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'dock-btn n3-more';
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML = `<span class="btn-icon">${icon('more')}</span><span class="btn-text">${t('Mehr', 'More')}</span>`;
  let markView = () => {};
  const setMenu = open => {
    menu.classList.toggle('is-open', open);
    more.classList.toggle('active', open);
    more.setAttribute('aria-expanded', String(open));
  };
  const MENU = ['btn-labels', 'btn-heatmap', 'btn-weather-3d', 'btn-clean-3d', 'btn-settings'];
  const sortDock = () => {
    MENU.forEach(id => { const b = document.getElementById(id); if (b && b.parentElement === dock) menu.append(b); });
    const last = document.getElementById('btn-settings');
    if (last && menu.lastElementChild !== last) menu.append(last);
    $$('.dock-btn', dock).forEach(b => {
      const label = b.querySelector('.btn-text')?.textContent.trim();
      if (label && b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    });
  };
  if (dock) {
    dock.insertBefore(menu, document.getElementById('btn-3d-fullscreen'));
    dock.append(more);
    const planIcon = dock.querySelectorAll('.dock-btn .btn-icon')[1];
    if (planIcon) planIcon.innerHTML = icon('plan');
    dock.firstElementChild.classList.add('is-view');
    watch(dock, sortDock);
    more.addEventListener('click', () => setMenu(!menu.classList.contains('is-open')));
    menu.addEventListener('click', e => { if (e.target.closest('#btn-settings,#btn-clean-3d,#btn-stars,#btn-preview,#btn-paint')) setMenu(false); });
    document.addEventListener('pointerdown', e => {
      if (menu.classList.contains('is-open') && !menu.contains(e.target) && !more.contains(e.target)) setMenu(false);
    });
    // Aktive Ansicht markieren
    const views = [...dock.children].filter(b => /setCameraPreset/.test(b.getAttribute('onclick') || ''));
    markView = preset => views.forEach(b => b.classList.toggle('is-view', b.getAttribute('onclick').includes(`'${preset}'`)));
  }

  // ── Gerätekarte: Vorschau, die Licht oder Rolllade live zeigt ───────────
  if (card) {
    $('.ctrl-card-header', card).insertAdjacentHTML('afterend', '<div class="n3-viz" aria-hidden="true"><div class="n3-window"><i></i></div><div class="n3-glow"></div></div>');
    const slider = $('#ctrl-dim-slider', card);
    slider.setAttribute('aria-labelledby', 'ctrl-dim-title');
    const syncCard = () => {
      const blinds = $('#ctrl-blinds-actions', card).style.display === 'grid';
      const colored = $('#ctrl-color-section', card).style.display !== 'none';
      const on = blinds || $('#ctrl-power-btn', card).classList.contains('active');
      const vars = { '--pct': slider.value, '--col': (colored && $('#ctrl-color-label', card).textContent.trim()) || '#ffd27a' };
      Object.entries(vars).forEach(([k, v]) => { if (card.style.getPropertyValue(k) !== String(v)) card.style.setProperty(k, v); });
      const kind = blinds ? 'blinds' : 'light';
      if (card.dataset.kind !== kind) card.dataset.kind = kind;
      if (card.dataset.on !== String(on)) card.dataset.on = String(on);
      $$('.ctrl-blinds-preset-btn', card).forEach(b => {
        const hit = parseInt(b.textContent, 10) === Number(slider.value);
        if (b.classList.contains('is-now') !== hit) b.classList.toggle('is-now', hit);
      });
      // Am PC steht die Karte neben dem Gerät: vollständig im Bild halten
      if (compact.matches || card.classList.contains('hidden') || card.style.transform !== 'none') return;
      const left = Math.max(12, Math.min(parseFloat(card.style.left), stage.clientWidth - card.offsetWidth - 12));
      const top = Math.max(12, Math.min(parseFloat(card.style.top), stage.clientHeight - card.offsetHeight - 12));
      if (Math.abs(left - parseFloat(card.style.left)) > 1) card.style.left = `${left}px`;
      if (Math.abs(top - parseFloat(card.style.top)) > 1) card.style.top = `${top}px`;
    };
    watch(card, syncCard);
    slider.addEventListener('input', syncCard);
    new MutationObserver(syncCard).observe(card, { attributes: true, attributeFilter: ['class', 'style'], subtree: true });
  }

  // ── Übersicht: Temperaturen als Chips, Medien als Zeilen ────────────────
  if (hud) {
    const temps = $('#ov-temps', hud);
    const media = $('#ov-media', hud);
    const shape = () => {
      if (temps && !temps.firstElementChild?.classList.contains('n3-chip') && /°C/.test(temps.textContent)) {
        const parts = temps.textContent.split(' · ').map(s => s.trim()).filter(Boolean);
        temps.replaceChildren(...parts.map(p => {
          const hit = p.match(/^(.*?)\s*(-?[\d.,]+\s*°C)\s*(.*)$/);
          const el = document.createElement('span');
          el.className = 'n3-chip';
          const name = document.createElement('i');
          const value = document.createElement('b');
          name.textContent = hit ? `${hit[1]} ${hit[3].replace(/[()]/g, '')}`.trim() : p;
          value.textContent = hit ? hit[2] : '';
          el.append(name, value);
          return el;
        }));
      }
      if (media && media.textContent.includes('|') && !media.querySelector('.n3-row')) {
        const rows = [document.createElement('span')];
        [...media.childNodes].forEach(n => {
          if (n.nodeType !== 3) return rows.at(-1).append(n);
          n.nodeValue.split('|').forEach((s, i) => {
            if (i) rows.push(document.createElement('span'));
            if (s.trim()) rows.at(-1).append(s.trim());
          });
        });
        rows.forEach(r => { r.className = 'n3-row'; });
        media.replaceChildren(...rows);
      }
    };
    watch(hud, shape);
  }

  // ── Editor-Leiste: Titel und Fertig oben, Werkzeuge darunter ────────────
  if (edHud) {
    const kids = [...edHud.children];
    const top = document.createElement('div');
    const tools = document.createElement('div');
    top.className = 'n3-ed-top';
    tools.className = 'n3-ed-tools';
    const done = kids.at(-1);
    done.classList.add('n3-ed-done');
    done.removeAttribute('style');
    const details = document.createElement('button');
    details.className = 'hud-pill n3-ed-details';
    details.innerHTML = `${icon('sliders')}${t('Details', 'Details')}`;
    details.addEventListener('click', () => {
      if (getComputedStyle(side).display === 'none') window.toggleSidebar?.();
      window.switchSidebarTab?.('house');
    });
    top.append(kids[0], kids[1], details, done);
    tools.append(...kids.slice(2, -1));
    edHud.append(top, tools);
    const pick = $('[data-ed-tool="select"]', edHud);
    if (pick) pick.append(t(' Wählen', ' Select'));
    const del = $('[data-ed-tool="delete"]', edHud);
    if (del) del.append(t(' Löschen', ' Delete'));
    const rot = $('[onclick*="rotateSelection"]', edHud);
    if (rot) rot.textContent = t('🔄 Drehen', '🔄 Rotate');
    watch(edHud);
  }

  // ── Rundgang: sichtbarer Ausstieg, Hinweis passend zum Gerät ────────────
  if (walkHud) {
    const end = document.createElement('button');
    end.type = 'button';
    end.className = 'n3-walk-end';
    end.innerHTML = `${icon('x')}${t('Rundgang beenden', 'End walkthrough')}`;
    end.addEventListener('click', () => window.toggleFPVMode?.(false));
    walkHud.append(end);
    const hint = $('#fpv-hint-pill', walkHud);
    const touchHint = () => {
      const text = t('Joystick zum Laufen, ziehen zum Umschauen', 'Joystick to walk, drag to look around');
      if (touch && hint && hint.textContent !== text) hint.textContent = text;
    };
    watch(walkHud, touchHint);
  }

  [side, $('#labels-container'), $('#status-toast')].forEach(el => watch(el));
  // Beides wird erst mit dem 3D-Haus erzeugt
  new MutationObserver(records => records.forEach(m => m.addedNodes.forEach(n => {
    if (n.id === 'hp-heatmap-legend') watch(n);
    if (n.id === 'hp-clean-popover') { dress(n); new MutationObserver(syncState).observe(n, { attributes: true, attributeFilter: ['hidden'] }); }
  }))).observe(stage, { childList: true });

  // ── Zustände für das Layout: offenes Blatt, Editor, Rundgang ────────────
  const scrim = document.createElement('div');
  scrim.className = 'n3-scrim';
  root.append(scrim);
  const cleanPop = () => document.getElementById('hp-clean-popover');
  const closeSheet = () => {
    if (card && !card.classList.contains('hidden')) window.closeControlCard?.();
    else if (cleanPop() && !cleanPop().hidden) cleanPop().hidden = true;
    else if (side && getComputedStyle(side).display !== 'none') window.toggleSidebar?.();
  };
  scrim.addEventListener('click', closeSheet);
  let editing = false;
  function syncState() {
    const cardOpen = Boolean(card && !card.classList.contains('hidden'));
    const cleanOpen = Boolean(cleanPop() && !cleanPop().hidden);
    const sideOpen = Boolean(side && side.style.display !== 'none');
    const nowEditing = Boolean(edHud && !edHud.classList.contains('hidden'));
    // Am Handy würde die Seitenleiste das Haus beim Bearbeiten verdecken
    if (nowEditing && !editing && compact.matches && sideOpen) setTimeout(() => window.toggleSidebar?.(), 0);
    if (nowEditing !== editing && compact.matches) setTimeout(() => window.setCameraPreset?.(nowEditing ? 'top' : 'iso'), 400);
    editing = nowEditing;
    const set = (name, on) => { if (body.classList.contains(name) !== on) body.classList.toggle(name, on); };
    set('n3-sheet', cardOpen || cleanOpen || sideOpen);
    set('n3-side', sideOpen);
    set('n3-edit', nowEditing);
    set('n3-walk', Boolean(walkHud && walkHud.style.display !== 'none'));
  }
  const states = new MutationObserver(syncState);
  [card, side, edHud, walkHud].forEach(el => el && states.observe(el, { attributes: true, attributeFilter: ['class', 'style'] }));
  syncState();
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && body.dataset.tab === 'v5' && body.classList.contains('n3-sheet')) { e.stopImmediatePropagation(); closeSheet(); }
  }, true);
  // Nach unten wischen schließt das Blatt
  [[card, '.ctrl-card-header'], [side, '.sidebar-header']].forEach(([sheet, grip]) => {
    const handle = sheet && $(grip, sheet);
    if (!handle) return;
    let from = null;
    handle.addEventListener('touchstart', e => { from = compact.matches ? e.touches[0].clientY : null; }, { passive: true });
    handle.addEventListener('touchend', e => {
      if (from !== null && e.changedTouches[0].clientY - from > 60) closeSheet();
      from = null;
    }, { passive: true });
  });

  // ── Kamera: Haus in die freie Fläche einpassen; überlappende Symbole auseinanderschieben ──
  const setup = () => {
    let moved = false;
    let last = 'iso';
    const original = window.setCameraPreset;
    const points = () => {
      const list = [];
      ROOMS.forEach(r => Array.isArray(r.labelPos) && list.push([r.labelPos[0], 0.2, r.labelPos[2]]));
      Object.values(deviceObjects).forEach(o => Array.isArray(o.data?.pos) && list.push(o.data.pos));
      (window.windowShutters || []).forEach(w => Number.isFinite(w.cx) && list.push([w.cx, 1.2, w.cz]));
      // Wände mitnehmen, damit auch leere Ecken im Bild bleiben
      const b = new THREE.Box3();
      const s = new THREE.Vector3();
      scene.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).getSize(s);
        if (s.y < 0.8 || s.y > 4 || Math.max(s.x, s.z) < 0.6 || Math.max(s.x, s.z) > 16 || b.min.y < -1) return;
        [b.min.x, b.max.x].forEach(x => [b.min.z, b.max.z].forEach(z => list.push([x, b.max.y, z], [x, 0, z])));
      });
      return list.map(p => new THREE.Vector3(...p));
    };
    const fit = preset => {
      last = preset;
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const pts = points();
      if (!w || !h || (w / h > 1.25 && !compact.matches) || pts.length < 3) return original(preset);
      const full = body.classList.contains('hp-3d-fullscreen');
      const css = getComputedStyle(root);
      const safe = name => (full ? parseFloat(css.getPropertyValue(name)) || 0 : 0);
      const editor = body.classList.contains('n3-edit');
      const pad = { x: 20, top: 84 + safe('--n3-top'), bottom: (editor ? 90 : 74) + safe('--n3-bottom') };
      const dir = preset === 'top' ? new THREE.Vector3(0, 1, 0.0006) : new THREE.Vector3(0, 13.5, 10.9);
      dir.normalize();
      const box = new THREE.Box3().setFromPoints(pts);
      const target = box.getCenter(new THREE.Vector3()).setY(0.2);
      let dist = 18;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const v = new THREE.Vector3();
      for (let i = 0; i < 14; i++) {
        camera.position.copy(target).addScaledVector(dir, dist);
        camera.lookAt(target);
        camera.updateMatrixWorld(true);
        let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
        pts.forEach(p => {
          v.copy(p).project(camera);
          const x = (v.x + 1) * w / 2;
          const y = (1 - v.y) * h / 2;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        });
        const scale = Math.max((x1 - x0) / (w - 2 * pad.x), (y1 - y0) / (h - pad.top - pad.bottom));
        const perPx = 2 * dist * Math.tan(camera.fov * Math.PI / 360) / h;
        target.x += ((x0 + x1) / 2 - w / 2) * perPx * 0.9;
        target.z += ((y0 + y1) / 2 - (pad.top + h - pad.bottom) / 2) * perPx * 0.9;
        dist = Math.min(60, Math.max(6, dist * (1 + (scale - 1) * 0.9)));
      }
      if (controls.maxDistance < dist) controls.maxDistance = dist * 1.3;
      camera.position.copy(target).addScaledVector(dir, dist);
      controls.target.copy(target);
      controls.update();
    };
    window.setCameraPreset = preset => { moved = false; markView(preset); fit(preset); };
    controls.addEventListener('start', () => { moved = true; });

    let timer = 0;
    const refit = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const w = stage.clientWidth;
        const h = stage.clientHeight;
        if (!w || !h) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        if (!moved && !window.HomePlanStars?.on && !(typeof fpvMode !== 'undefined' && fpvMode)) fit(last);
      }, 160);
    };
    new ResizeObserver(refit).observe(stage);
    refit();

    // Schilder: Beim Bewegen behält jedes seinen Versatz. Neu angeordnet wird erst, wenn die Kamera steht,
    // sonst springen eng stehende Schilder bei jedem Bild hin und her.
    const update = window.updateLabels;
    const pos = new THREE.Vector3();
    const seen = new THREE.Vector3(Infinity, 0, 0);
    const seenTarget = new THREE.Vector3();
    let settle = 0;
    let glide = 0;
    let solved = null;
    const walking = () => typeof fpvMode !== 'undefined' && fpvMode;
    const shown = () => [...labelsContainer.children].filter(el => el.style.display !== 'none' && el.style.left);
    const place = el => {
      el.style.left = `${Math.round(el._bx + (el._ox || 0))}px`;
      el.style.top = `${Math.round(el._by + (el._oy || 0))}px`;
      el._n3 = `${el.style.left}${el.style.top}`;
    };
    // Übernimmt neue Grundpositionen aus updateLabels (das schreibt immer alle Schilder zusammen)
    const follow = () => {
      const els = shown();
      if (!els.some(el => el._n3 !== `${el.style.left}${el.style.top}`)) return;
      els.forEach(el => { el._bx = parseFloat(el.style.left); el._by = parseFloat(el.style.top); place(el); });
    };
    const arrange = smooth => {
      clearTimeout(settle);
      if (walking()) return;
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (!w || !h) return;
      pos.copy(camera.position).sub(controls.target);
      const view = { dist: pos.length(), turn: Math.atan2(pos.x, pos.z), tilt: Math.acos(pos.y / pos.length()), w, h };
      const turned = solved ? Math.abs(Math.atan2(Math.sin(view.turn - solved.turn), Math.cos(view.turn - solved.turn))) : 0;
      // Nur bei deutlich anderer Ansicht von vorn anordnen, sonst von der jetzigen Lage aus nachrücken
      const anew = !solved || solved.w !== w || solved.h !== h || Math.abs(Math.log(view.dist / solved.dist)) > 0.35 || turned > 0.8 || Math.abs(view.tilt - solved.tilt) > 0.3;
      if (anew) solved = view;
      const items = shown().filter(el => Number.isFinite(el._bx) && el._bx > 0 && el._by > 0 && el._bx < w && el._by < h).map(el => ({
        el,
        x: el._bx + (anew ? 0 : el._ox || 0),
        y: el._by + (anew ? 0 : el._oy || 0),
        w: el.offsetWidth / 2 + 1.5,
        h: el.offsetHeight / 2 + 1.5,
        give: el.classList.contains('room-label') ? 0.25 : 1
      })).filter(i => i.w > 2);
      for (let round = 0; round < 40; round++) {
        let hit = false;
        for (let a = 0; a < items.length; a++) {
          for (let b = a + 1; b < items.length; b++) {
            const p = items[a];
            const q = items[b];
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const ox = p.w + q.w - Math.abs(dx);
            const oy = p.h + q.h - Math.abs(dy);
            if (ox <= 0.5 || oy <= 0.5) continue;
            hit = true;
            const sum = p.give + q.give;
            if (ox < oy) { const s = (dx < 0 ? -1 : 1) * ox / sum; p.x -= s * p.give; q.x += s * q.give; }
            else { const s = (dy < 0 ? -1 : 1) * oy / sum; p.y -= s * p.give; q.y += s * q.give; }
          }
        }
        items.forEach(i => { i.x = Math.max(i.w + 4, Math.min(w - i.w - 4, i.x)); });
        if (!hit) break;
      }
      clearTimeout(glide);
      labelsContainer.classList.toggle('n3-glide', smooth);
      if (smooth) glide = setTimeout(() => labelsContainer.classList.remove('n3-glide'), 320);
      items.forEach(i => { i.el._ox = i.x - i.el._bx; i.el._oy = i.y - i.el._by; place(i.el); });
    };
    window.updateLabels = force => {
      update(force);
      if (walking()) return;
      const moving = seen.distanceTo(camera.position) > 0.004 || seenTarget.distanceTo(controls.target) > 0.004;
      if (moving) {
        seen.copy(camera.position);
        seenTarget.copy(controls.target);
        labelsContainer.classList.remove('n3-glide');
      }
      follow();
      if (moving || force) { clearTimeout(settle); settle = setTimeout(() => arrange(true), 220); }
    };
    window.updateLabels(true);
    arrange(false);
  };
  // Das 3D-Haus lädt erst beim Öffnen des Tabs
  let waiting = 0;
  const wait = () => {
    if (waiting || body.dataset.tab !== 'v5') return;
    let tries = 0;
    waiting = setInterval(() => {
      if (++tries > 240) { clearInterval(waiting); waiting = 0; return; }
      if (typeof window.initSmart3D !== 'function' || !document.getElementById('hp-heatmap-legend') || typeof window.updateLabels !== 'function') return;
      if (typeof camera === 'undefined' || typeof controls === 'undefined' || typeof deviceObjects === 'undefined' || !stage.clientWidth) return;
      clearInterval(waiting);
      root.classList.add('n3-ready');
      // Handy quer: aufgeklappt würde die Übersicht das ganze Haus verdecken
      if (compact.matches && innerHeight < 500 && hud && !hud.classList.contains('collapsed')) {
        hud.classList.add('collapsed');
        $('#ov-toggle-btn', hud).textContent = '▸';
      }
      setup();
    }, 250);
  };
  new MutationObserver(wait).observe(body, { attributes: true, attributeFilter: ['data-tab'] });
  wait();
})();
