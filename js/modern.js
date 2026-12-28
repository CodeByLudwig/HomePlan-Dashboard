// Ergänzt für css/modern.css Icons und kurze Namen in der Navigation und ein paar Zustandsklassen.
// Schaltet keine Geräte.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const NAV = {
    v0: ['home', 'Start', 'Home'],
    v1: ['lamp', 'Räume', 'Rooms'],
    v2: ['bolt', 'Energie', 'Energy'],
    v3: ['music', 'Medien', 'Media'],
    v4: ['shield', 'Schutz', 'Security'],
    v5: ['cube', '3D', '3D']
  };
  const OWN = {
    bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'
  };
  const nav = document.querySelector('.nav');
  if (!nav) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';

  nav.querySelectorAll('button[data-view]').forEach(btn => {
    const def = NAV[btn.dataset.view];
    if (!def) return;
    const body = OWN[def[0]] || `<use href="#i-${def[0]}"></use>`;
    btn.insertAdjacentHTML('afterbegin', `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`);
    btn.insertAdjacentHTML('beforeend', `<span class="nav-short">${def[en ? 2 : 1]}</span>`);
    btn.setAttribute('aria-label', btn.dataset.viewName || def[1]);
  });

  const syncTab = () => {
    const view = nav.querySelector('button.active')?.dataset.view || 'v0';
    if (document.body.dataset.tab === view) return;
    document.body.dataset.tab = view;
    const title = document.querySelector('.hero .hero-page');
    const label = nav.querySelector(`button[data-view="${view}"] > span:not(.nav-cnt):not(.nav-short)`);
    if (title && label) title.textContent = label.textContent;
  };
  new MutationObserver(syncTab).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
  syncTab();

  // Räume: eigenes Symbol, Statuszeile, Spalten passend zur Geräteanzahl, Balken für Helligkeit und Öffnung
  const ROOM_ICONS = [
    [/wohn|living/i, '<path d="M5 11V8a2 2 0 012-2h10a2 2 0 012 2v3M3 13a2 2 0 014 0v2h10v-2a2 2 0 014 0v5H3zM6 18v2M18 18v2"/>'],
    [/arbeit|b(ü|ue)ro|office/i, '<path d="M4 5h16v10H4zM9 19h6M12 15v4"/>'],
    [/k(ü|ue)che|kitchen/i, '<path d="M7 3v7a2 2 0 01-4 0V3M5 12v9M5 3v5M17 3c-2 1-3 4-3 7v3h3zM17 13v8"/>'],
    [/schlaf|bed/i, '<path d="M3 19v-6a2 2 0 012-2h14a2 2 0 012 2v6M3 16h18M6 11V8a2 2 0 012-2h8a2 2 0 012 2v3"/>'],
    [/bad|bath|wc/i, '<path d="M3 12h18v2a5 5 0 01-5 5H8a5 5 0 01-5-5zM6 12V6a2 2 0 014 0M7 19l-1 2M17 19l1 2"/>'],
    [/flur|eingang|hall/i, '<path d="M6 21V4h12v17M3 21h18M14 12v1"/>']
  ];
  const setVar = (el, name, value) => { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); };
  const span = n => (n <= 1 ? '6' : n % 3 === 0 ? '2' : '3');
  function syncRoom(room) {
    const open = room.querySelector('.room-open');
    const grid = room.querySelector('.rm-grid');
    if (!open || !grid) return;
    if (!open.dataset.nIcon) {
      open.dataset.nIcon = '1';
      const found = ROOM_ICONS.find(([re]) => re.test(open.dataset.name || ''));
      const svg = open.querySelector('.rm-ico svg');
      if (found && svg) svg.innerHTML = found[1];
      open.insertAdjacentHTML('beforeend', '<span class="rm-sub"></span>');
    }
    const lamps = [...grid.querySelectorAll('.rm-lamp')];
    const blinds = [...grid.querySelectorAll('.rm-blind')];
    setVar(grid, '--ls', span(lamps.length));
    setVar(grid, '--bs', span(blinds.length));
    const on = lamps.filter(l => l.classList.contains('on')).length;
    const text = on ? `<b>${on} ${en ? 'of' : 'von'} ${lamps.length} ${en ? 'on' : 'an'}</b>` : (en ? 'All off' : 'Alles aus');
    const sub = open.querySelector('.rm-sub');
    if (sub && sub.innerHTML !== text) sub.innerHTML = text;
    [...lamps, ...blinds].forEach(tile => {
      const state = tile.querySelector('.t-st')?.textContent.trim() || '';
      const level = /%$/.test(state) ? state : /^(Offen|An|Open|On)$/.test(state) ? '100%' : '0%';
      setVar(tile, '--lvl', level);
    });
  }

  // Karten ohne Lücken auf die Spalten verteilen. Die Reihenfolge am Handy bleibt unberührt.
  const MASON = '.dash-main .view:is([data-view="v1"],[data-view="v3"],[data-view="v4"]).active > .grid.g-cols';
  const layout = () => {
    const grid = document.querySelector(MASON);
    if (!grid) return;
    if (window.innerWidth < 1000) {
      if (grid.classList.contains('n-mason')) {
        grid.classList.remove('n-mason');
        grid.style.removeProperty('grid-template-columns');
        [...grid.children].forEach(c => { c.style.removeProperty('grid-column'); c.style.removeProperty('grid-row'); });
      }
      return;
    }
    const gap = 16;
    const cols = Math.max(2, Math.min(4, Math.floor((grid.clientWidth + gap) / (380 + gap))));
    grid.classList.add('n-mason');
    grid.style.setProperty('grid-template-columns', `repeat(${cols},minmax(0,1fr))`, 'important');
    const cards = [...grid.children].filter(c => c.classList.contains('card') && c.offsetParent);
    const place = (card, column, row, h) => {
      const col = column, r = `${row} / span ${h}`;
      const pos = `${col}|${r}`;
      if (card.nPos === pos && card.style.gridRow) return;
      card.nPos = pos;
      card.style.setProperty('grid-column', col, 'important');
      card.style.setProperty('grid-row', r, 'important');
    };
    let top = 1;
    const items = [];
    cards.forEach((card, index) => {
      if (card.classList.contains('wide')) { card.style.setProperty('grid-column', '1 / -1', 'important'); const h = card.offsetHeight; place(card, '1 / -1', top, h); top += h + gap; }
      else items.push({ card, index, h: card.offsetHeight });
    });
    const lanes = Array.from({ length: cols }, () => ({ h: 0, items: [] }));
    [...items].sort((a, b) => b.h - a.h).forEach(item => {
      const lane = lanes.reduce((min, l) => (l.h < min.h ? l : min));
      lane.items.push(item); lane.h += item.h + gap;
    });
    lanes.forEach(l => l.items.sort((a, b) => a.index - b.index));
    lanes.sort((a, b) => (a.items[0]?.index ?? 99) - (b.items[0]?.index ?? 99));
    lanes.forEach((lane, i) => {
      let row = top;
      lane.items.forEach(({ card, h }) => { place(card, String(i + 1), row, h); row += h + gap; });
    });
  };
  let layoutQueued = false;
  const queueLayout = () => {
    if (layoutQueued) return;
    layoutQueued = true;
    setTimeout(() => { layoutQueued = false; layout(); }, 0);
  };
  const sizes = new ResizeObserver(queueLayout);
  const watchCards = () => document.querySelectorAll('.dash-main .view:is([data-view="v1"],[data-view="v3"],[data-view="v4"]) > .grid > .card').forEach(card => {
    if (card.dataset.nWatch) return;
    card.dataset.nWatch = '1';
    sizes.observe(card);
  });
  window.addEventListener('resize', queueLayout);

  // Statusreihe im Kopfbereich gleichmäßig auf eine oder zwei Reihen verteilen
  const chipRow = document.querySelector('.hero .chiprow');
  const syncChips = () => {
    if (!chipRow) return;
    const chips = [...chipRow.children].filter(c => c.style.display !== 'none' && !c.hidden);
    const per = chipRow.clientWidth < 1080 && chips.length > 5 ? Math.ceil(chips.length / 2) : chips.length;
    chips.forEach((c, i) => {
      const n = String(i < per ? per : chips.length - per);
      if (c.style.getPropertyValue('--n-per') !== n) c.style.setProperty('--n-per', n);
    });
  };
  window.addEventListener('resize', syncChips);
  // Zwei Symbole, die bisher nur als Punkt zu sehen waren
  const SIGNS = [
    ['.hero .chip2:has([data-live="__calc:gesamt_watt"]) svg', OWN.bolt],
    ['.dash-main .s2-grid .s2:nth-child(3) svg', '<circle cx="12" cy="12" r="2"/><path d="M8 16a5.500 5.500 0 010-8M16 8a5.500 5.500 0 010 8M5 19a10 10 0 010-14M19 5a10 10 0 010 14"/>']
  ];
  SIGNS.forEach(([sel, body]) => { const svg = document.querySelector(sel); if (svg) svg.innerHTML = body; });

  const syncState = () => {
    syncChips();
    document.querySelectorAll('.dash-main .k-active').forEach(card => {
      const items = card.querySelectorAll('.active-item');
      card.classList.toggle('n-empty', ![...items].some(i => i.style.display !== 'none'));
    });
    document.querySelectorAll('.dash-main .s2').forEach(s => {
      s.classList.toggle('n-lit', !!s.querySelector('.s2-c')?.dataset.track || Number(s.querySelector('.stat-n')?.textContent) > 0);
    });
    document.querySelectorAll('.dash-main .k-room').forEach(room => {
      room.classList.toggle('n-on', !!room.querySelector('.rm-lamp.on'));
      syncRoom(room);
    });
    document.querySelectorAll('.dash-main .k-media').forEach(card => {
      const play = card.querySelector('[data-cap="speaker_playing"]');
      card.classList.toggle('n-playing', play?.dataset.state === 'on');
      const icon = play?.querySelector('use');
      const want = play?.dataset.state === 'on' ? '#i-pause' : '#i-play';
      if (icon && icon.getAttribute('href') !== want) icon.setAttribute('href', want);
      const name = card.querySelector('h2 > span');
      if (name && !card.querySelector('.n-eq')) name.insertAdjacentHTML('afterend', '<span class="n-eq" aria-hidden="true"><i></i><i></i><i></i></span>');
    });
    syncMediaTile();
    watchCards();
  };
  // Die Medien-Kachel zählt nur Fernseher. Läuft Musik, zeigt sie den Titel.
  const syncMediaTile = () => {
    const tile = document.querySelector('.dash-main .s2[data-goto^="Medien"]');
    const text = tile?.querySelector('.s2-c');
    if (!text) return;
    const playing = [...document.querySelectorAll('.dash-main [data-view="v0"] .k-media.n-playing')];
    const track = playing.length > 1 ? `${playing.length}\u00d7 Musik` : playing[0]?.querySelector('.m-track')?.textContent.trim();
    // Hat dashboard.js inzwischen etwas Eigenes geschrieben (Fernseher an), gilt das
    if (text.dataset.track && text.textContent !== text.dataset.track) delete text.dataset.track;
    const free = text.dataset.track || text.textContent === tile.dataset.w0;
    if (!free) return;
    if (track && track !== '\u2013') {
      if (text.textContent !== track) text.textContent = track;
      if (text.dataset.track !== track) text.dataset.track = track;
      tile.classList.toggle('n-lit', true);
    } else if (text.dataset.track) {
      delete text.dataset.track;
      text.textContent = tile.dataset.w0;
      tile.classList.remove('n-lit');
    }
  };
  let queued = false;
  const main = document.querySelector('.dash-main');
  if (main) {
    new MutationObserver(records => {
      // Neu gebaute Karten sofort einsortieren, noch vor dem Zeichnen
      if (records.some(m => m.type === 'childList' && [...m.addedNodes].some(n => n.classList?.contains('card')))) { syncState(); layout(); }
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; syncState(); }, 120);
    }).observe(main, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'data-state'] });
  }
  syncState();

  // Hochformat: Kamera so weit zurück, dass das ganze Haus in die Breite passt.
  // Das 3D-Haus lädt erst beim Öffnen des Tabs, deshalb wird kurz darauf gewartet.
  const fitHouse = () => {
    let tries = 0;
    const timer = setInterval(() => {
      if (++tries > 120) return clearInterval(timer);
      if (typeof window.setCameraPreset !== 'function' || typeof camera === 'undefined' || typeof controls === 'undefined') return;
      const box = document.querySelector('#hp-3d-root canvas')?.parentElement;
      if (!box || !box.clientWidth) return;
      clearInterval(timer);
      if (window.setCameraPreset.fits) return;
      const original = window.setCameraPreset;
      const fitted = preset => {
        original(preset);
        const aspect = box.clientWidth / Math.max(1, box.clientHeight);
        if (aspect >= 0.95) return;
        const zoom = 0.96 / aspect;
        if (preset === 'iso') camera.position.set(1.7, 13.5 * zoom, 11.2 * zoom);
        else if (preset === 'top') camera.position.set(1.7, 17.5 * zoom, 0.01);
        controls.update();
      };
      fitted.fits = true;
      window.setCameraPreset = fitted;
      if (box.clientWidth < box.clientHeight) fitted('iso');
      // Vollbild ändert das Seitenverhältnis: im Hochformat neu einpassen, im Rundgang nicht
      let full = document.body.classList.contains('hp-3d-fullscreen');
      new MutationObserver(() => {
        const now = document.body.classList.contains('hp-3d-fullscreen');
        if (now === full) return;
        full = now;
        setTimeout(() => {
          const walking = typeof fpvMode !== 'undefined' && fpvMode;
          if (!walking && box.clientWidth && box.clientWidth < box.clientHeight) fitted('iso');
        }, 350);
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }, 250);
  };
  new MutationObserver(() => { layout(); queueLayout(); }).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  layout();
  nav.addEventListener('click', e => { if (e.target.closest('[data-view="v5"]')) fitHouse(); });
  if (document.body.dataset.tab === 'v5') fitHouse();
})();
