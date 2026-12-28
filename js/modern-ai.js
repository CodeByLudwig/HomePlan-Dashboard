// Oberfläche für Suche, KI-Assistent, Sprachmodus und die übrigen Popups (Design "neu").
// Die Logik bleibt in smart-enhancements.js; hier wird nur dargestellt. Gehört zu css/modern-popups.css.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const ai = () => window.HomePlanAI;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const touch = matchMedia('(pointer: coarse)').matches;

  // ── Symbole statt Emojis ────────────────────────────────────────────────
  const OWN = {
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
    mic: '<path d="M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11v1a7 7 0 0014 0v-1M12 19v3"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12.220 2h-.44a2 2 0 00-2 2v.18a2 2 0 01-1 1.730l-.43.25a2 2 0 01-2 0l-.15-.08a2 2 0 00-2.730.73l-.22.38a2 2 0 00.73 2.730l.15.1a2 2 0 011 1.720v.51a2 2 0 01-1 1.740l-.15.09a2 2 0 00-.73 2.730l.22.38a2 2 0 002.730.73l.15-.08a2 2 0 012 0l.43.25a2 2 0 011 1.730V20a2 2 0 002 2h.44a2 2 0 002-2v-.18a2 2 0 011-1.730l.43-.25a2 2 0 012 0l.15.08a2 2 0 002.730-.73l.22-.39a2 2 0 00-.73-2.730l-.15-.08a2 2 0 01-1-1.740v-.5a2 2 0 011-1.740l.15-.09a2 2 0 00.73-2.730l-.22-.38a2 2 0 00-2.730-.73l-.15.08a2 2 0 01-2 0l-.43-.25a2 2 0 01-1-1.730V4a2 2 0 00-2-2z"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1.500 0 2-1 1.500-2.200-.6-1.500.3-2.800 2-2.800H18a3 3 0 003-3c0-5.500-4-10-9-10z"/><path d="M7.500 11.500h.01M10 7.500h.01M14.500 7.500h.01"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.300 6.300M20 5v6h-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.500-3.500"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    exit: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>'
  };
  const icon = name => `<svg class="i n-i" viewBox="0 0 24 24" aria-hidden="true">${OWN[name] || `<use href="#i-${name}"></use>`}</svg>`;
  const EMOJI = {
    '✨': 'spark', '🎙': 'mic', '⚙': 'gear', '🎨': 'palette', '🌐': 'globe', '🔄': 'refresh', '↻': 'refresh', '＋': 'plus',
    '🔗': 'link', '💡': 'lamp', '🪟': 'blinds', '🤖': 'robot', '⚡': 'bolt', '🌙': 'moon', '☀': 'sun', '🌤': 'cloudsun',
    '🔌': 'plug', '🔑': 'key', '🏠': 'home', '📺': 'tv', '🛡': 'shield', '💨': 'wind', '📐': 'grid', '🏛': 'house',
    '🕶': 'contrast', '🌑': 'power', '🔊': 'volume', '🗑': 'trash', '✕': 'x', '🎵': 'music', '✅': 'check', '⚠': 'alert',
    '✏': 'edit', '📥': 'download', '▶': 'play', '🚪': 'door', '🔧': 'wrench', '⏸': 'pause', '⏳': 'clock'
  };
  const LEAD = new RegExp(`^\\s*(${Object.keys(EMOJI).join('|')})\\uFE0F?\\s*`, 'u');
  // Ersetzt ein führendes Emoji im ersten Textknoten. Schreibt nur, wenn eines da ist (keine Beobachter-Schleife).
  const swapEmoji = el => {
    const node = [...el.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim());
    const hit = node && node.nodeValue.match(LEAD);
    if (!hit) return;
    node.nodeValue = node.nodeValue.slice(hit[0].length);
    el.querySelectorAll(':scope > .n-i').forEach(i => i.remove());
    node.before(document.createRange().createContextualFragment(icon(EMOJI[hit[1]])));
  };
  const swapAll = (root, sel) => $$(sel, root).forEach(swapEmoji);

  // ── Hinweise unten (vorher nur im 3D-Haus sichtbar) ─────────────────────
  let toastTimer = 0;
  const toast = text => {
    let el = $('#n-toast');
    if (!el) {
      document.body.insertAdjacentHTML('beforeend', '<div id="n-toast" role="status" aria-live="polite"></div>');
      el = $('#n-toast');
    }
    el.textContent = text;
    swapEmoji(el);
    void el.offsetWidth;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2800);
  };
  if (typeof window.showToast !== 'function') window.showToast = toast;
  // Das 3D-Haus bringt später seine eigene Meldung mit; außerhalb des 3D-Tabs wird sie hier gezeigt
  const houseToast = $('#status-toast');
  if (houseToast) {
    new MutationObserver(() => {
      if (houseToast.classList.contains('visible') && document.body.dataset.tab !== 'v5') toast(houseToast.textContent);
    }).observe(houseToast, { attributes: true, attributeFilter: ['class'], childList: true });
  }

  // ── KI-Zustand ──────────────────────────────────────────────────────────
  const aiState = () => {
    const cfg = ai()?.config() || { provider: 'off' };
    const servers = (ai()?.mcpServers() || []).filter(s => s.enabled !== false && s.connected);
    const tools = servers.reduce((n, s) => n + (Array.isArray(s.tools) ? s.tools.length : 0), 0);
    return {
      off: cfg.provider === 'off',
      ready: cfg.provider !== 'off' && (cfg.provider === 'ollama' || !!cfg.apiKey),
      model: cfg.model || '', servers, tools
    };
  };
  const TOOLS = [
    [/^music_play$/, 'Musik gestartet', 'Music started'], [/^music_control$/, 'Musik gesteuert', 'Music controlled'], [/^music_info$/, 'Musik nachgesehen', 'Music checked'],
    [/zone_set/, 'Raum schalten', 'Switch room'], [/set_capab|devices_set|set_device/, 'Gerät schalten', 'Switch device'],
    [/zones?_(list|get)|list_zones/, 'Räume abfragen', 'Read rooms'], [/devices?_(find|list|get)|list_devices|get_device/, 'Geräte abfragen', 'Read devices'],
    [/mood/, 'Stimmung setzen', 'Set mood'], [/flows?_(trigger|start|run)|start_flow/, 'Flow starten', 'Run flow'], [/flow_draft/, 'Flow entworfen', 'Flow drafted'], [/flow/, 'Flows abfragen', 'Read flows'],
    [/insight|log/, 'Verlauf lesen', 'Read history'], [/weather/, 'Wetter abfragen', 'Read weather']
  ];
  const toolName = raw => {
    const name = String(raw).replace(/^.*:\s*/, '').replace(/…$/, '').trim();
    const times = name.match(/\s×\d+$/)?.[0] || '';
    const key = name.replace(/\s×\d+$/, '');
    const hit = TOOLS.find(([re]) => re.test(key));
    return (hit ? hit[en ? 2 : 1] : key.replace(/_/g, ' ')) + times;
  };
  const suggestions = () => {
    const ctx = ai()?.context?.() || {};
    const hour = new Date().getHours();
    const on = (ctx.lamps || []).filter(l => l.on).length;
    const open = (ctx.blinds || []).filter(b => b.pct > 10).length;
    const closed = (ctx.blinds || []).filter(b => b.pct !== null && b.pct <= 10).length;
    const out = [['thermometer', t('Wie warm ist es in den Räumen?', 'How warm are the rooms?')]];
    if (on) out.push(['lamp', t('Welche Lichter sind gerade an?', 'Which lights are on?')]);
    if (hour >= 17 || hour < 6) {
      if (open) out.push(['blinds', t('Mach alle Rollläden zu', 'Close all blinds')]);
      if (ctx.moods?.length) out.push(['palette', t('Mach es richtig gemütlich', 'Make it cozy')]);
    } else {
      if (closed) out.push(['blinds', t('Mach alle Rollläden auf', 'Open all blinds')]);
      out.push(['wind', t('Lohnt sich Lüften gerade?', 'Is it a good time to air out?')]);
    }
    if (window.HomePlanMusic) out.splice(1, 0, ['music', t('Spiel was zum Chillen', 'Play something chilled')]);
    if (on) out.push(['power', t('Mach alle Lichter aus', 'Turn off all lights')]);
    if (ctx.roborockRooms?.length) out.push(['robot', t('Was macht der Saugroboter?', 'What is the vacuum doing?')]);
    out.push(['blinds', t('Welche Rollläden sind offen?', 'Which blinds are open?')], ['bolt', t('Was verbraucht gerade Strom?', 'What is using power?')]);
    return out.slice(0, 4);
  };
  // Vorschau unter der Antwort: Musik-Karte und was sich an Licht und Rollläden wirklich geändert hat
  const CARD_ROWS = 4;
  function buildCards(msg, onGrow) {
    const box = document.createElement('div');
    box.className = 'n-cards';
    const music = (msg.music || []).map(c => window.HomePlanMusic.card(c));
    box.append(...music, ...(msg.flows || []).map(f => window.HomePlanFlows.card(f)));
    const rows = new Map();
    const more = document.createElement('div');
    more.className = 'n-card-more';
    const row = (id, ic) => {
      const r = document.createElement('div');
      r.className = 'n-card';
      r.innerHTML = `<span class="n-card-ic">${icon(ic)}</span><span class="n-card-txt"><b></b></span><em></em>`;
      rows.set(id, r);
      if (rows.size <= CARD_ROWS) box.append(r);
      else { more.textContent = `+ ${rows.size - CARD_ROWS} ${t('weitere', 'more')}`; box.append(more); }
      onGrow?.();
      return r;
    };
    const set = (r, name, state, on) => { $('b', r).textContent = name; $('em', r).textContent = state; r.classList.toggle('is-on', on); };
    box.update = () => {
      music.forEach(m => m.update());
      if (!msg.before) return;
      const now = ai()?.context?.() || {};
      // Neue Zeilen nur kurz nach dem Befehl, sonst landet auch Fremdes in der Liste
      const fresh = Date.now() - msg.doneAt < 8000;
      (now.lamps || []).forEach(l => {
        const old = msg.before.lamps.find(x => x.id === l.id);
        const diff = old && (old.on !== l.on || (l.on && old.dimPct !== l.dimPct));
        if (!rows.has(l.id) && !(fresh && diff)) return;
        set(rows.get(l.id) || row(l.id, 'lamp'), l.name, l.on ? (l.dimPct !== null && l.dimPct < 100 ? `${l.dimPct} %` : t('An', 'On')) : t('Aus', 'Off'), l.on);
      });
      (now.blinds || []).forEach(b => {
        const old = msg.before.blinds.find(x => x.id === b.id);
        if (!rows.has(b.id) && !(fresh && old && old.pct !== b.pct)) return;
        set(rows.get(b.id) || row(b.id, 'blinds'), b.name, b.pct >= 99 ? t('Offen', 'Open') : b.pct <= 1 ? t('Zu', 'Closed') : `${b.pct} % ${t('offen', 'open')}`, b.pct > 1);
      });
    };
    box.update();
    return box;
  }
  setInterval(() => { if (!document.hidden) $$('.n-cards').forEach(c => c.update?.()); }, 700);

  const ORB = '<span class="n-orb" aria-hidden="true"><i></i><i></i><i></i></span>';

  const openAiSettings = () => {
    const palette = $('#mz-cmd-modal');
    if (palette) palette.hidden = true;
    const fab = $('#mz-cfg-fab');
    if (fab) fab.click(); else $('#mz-cfg-modal')?.classList.add('open');
    $('#mz-cfg-modal [data-n-ki]')?.click();
  };

  // ── Suche + Assistent ───────────────────────────────────────────────────
  let nextMode = '';
  const openPalette = mode => { nextMode = mode; ai()?.openPalette(); };
  window.openAssistant = () => openPalette('ai');

  function setupPalette(modal) {
    if (modal.dataset.nReady) return;
    modal.dataset.nReady = '1';
    const box = $('.mz-cmd-box', modal);
    const head = $('.mz-cmd-head', modal);
    const input = $('#mz-cmd-input', modal);
    const cats = $('#mz-cmd-cats', modal);
    const chat = $('#mz-cmd-ai-box', modal);
    const list = $('#mz-cmd-list', modal);
    const foot = $('#mz-cmd-foot', modal);

    const scroll = document.createElement('div');
    scroll.className = 'n-scroll';
    chat.before(scroll);
    const hero = document.createElement('div');
    hero.className = 'n-hero';
    scroll.append(hero, chat, list);

    head.insertAdjacentHTML('afterbegin', ORB);
    $('.mz-cmd-esc', head).insertAdjacentHTML('beforebegin',
      `<button type="button" class="n-ask" title="${t('KI fragen', 'Ask AI')}" aria-label="${t('KI fragen', 'Ask AI')}">${icon('send')}</button>` +
      `<button type="button" class="n-mic" title="${t('Sprechen', 'Talk')}" aria-label="${t('Sprachmodus starten', 'Start voice mode')}">${icon('mic')}</button>`);
    head.insertAdjacentHTML('afterend',
      `<div class="n-modes" role="tablist"><button type="button" role="tab" data-n-mode="search">${icon('search')}${t('Suche', 'Search')}</button>` +
      `<button type="button" role="tab" data-n-mode="ai">${icon('spark')}${t('Assistent', 'Assistant')}</button></div>`);

    const mode = () => modal.dataset.nMode;
    const syncText = () => { box.classList.toggle('n-typed', !!input.value.trim()); };
    const drawHero = () => {
      const s = aiState();
      const info = !s.ready ? '' : `<div class="n-hero-info"><span class="n-live-dot"></span>${s.tools
        ? `${s.tools} ${t('MCP-Tools verbunden', 'MCP tools connected')}`
        : t('Verbunden', 'Connected')}${s.model ? `<em></em>` : ''}</div>`;
      hero.innerHTML = `${ORB}<h3>${s.ready ? t('Was kann ich für dich tun?', 'What can I do for you?') : t('Dein Zuhause, per KI gesteuert', 'Your home, run by AI')}</h3>` +
        (s.ready ? info : `<p>${t('Verbinde einmal dein KI-Modell, dann kannst du einfach schreiben oder sprechen.', 'Connect your AI model once, then just type or talk.')}</p>` +
          `<button type="button" class="n-cta" data-n-setup>${icon('spark')}${t('KI verbinden', 'Connect AI')}</button>`) +
        (s.ready ? `<div class="n-sugg">${suggestions().map(([ic, text]) => `<button type="button" data-n-say="${text}">${icon(ic)}<span>${text}</span></button>`).join('')}</div>` : '');
      const model = $('.n-hero-info em', hero);
      if (model) model.textContent = s.model;
    };
    const setMode = m => {
      const s = aiState();
      if (s.off) m = 'search';
      box.classList.toggle('n-noai', s.off);
      modal.dataset.nMode = m;
      $$('.n-modes button', modal).forEach(b => {
        const on = b.dataset.nMode === m;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      input.placeholder = m === 'ai' ? t('Frag dein Zuhause …', 'Ask your home …') : t('Licht, Raum, Mood oder Befehl …', 'Light, room, mood or command …');
      if (m === 'ai') { if (!$('#mz-ai-chat-feed', chat)) drawHero(); toEnd(); } else scroll.scrollTop = 0;
      syncText();
    };
    const toEnd = () => { if (mode() === 'ai') scroll.scrollTop = scroll.scrollHeight; };
    const ask = q => {
      if (box.matches('.is-ai-thinking,.is-ai-acting')) return;
      const text = String(q || '').trim();
      if (text.length < 2) return;
      if (!aiState().ready) return openAiSettings();
      steps = [];
      setMode('ai');
      ai().ask(text);
      syncText();
    };

    modal.addEventListener('click', e => {
      const m = e.target.closest('[data-n-mode]');
      if (m && m !== modal) { setMode(m.dataset.nMode); if (!touch) input.focus(); return; }
      const say = e.target.closest('[data-n-say]');
      if (say) return ask(say.dataset.nSay);
      if (e.target.closest('[data-n-setup]')) return openAiSettings();
      if (e.target.closest('.n-ask')) return ask(input.value);
      if (e.target.closest('.n-mic')) { modal.hidden = true; ai()?.openLive(); }
    });
    // Enter: im Assistenten immer fragen, in der Suche immer den markierten Treffer ausführen
    modal.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.target !== input || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      if (mode() === 'ai' || e.shiftKey) ask(input.value);
      else $('.mz-cmd-item.selected', list)?.click();
    }, true);
    // "KI fragen"-Zeile in der Trefferliste
    list.addEventListener('click', e => {
      const row = e.target.closest('.mz-cmd-item');
      if (row?.dataset.nAsk) { e.preventDefault(); e.stopPropagation(); ask(input.value); }
    }, true);
    input.addEventListener('input', syncText);
    // Am Handy die Tastatur nur öffnen, wenn man selbst ins Feld tippt
    if (touch) {
      let tapped = 0;
      input.addEventListener('pointerdown', () => { tapped = Date.now(); });
      input.addEventListener('focus', () => { if (Date.now() - tapped > 900) input.blur(); });
    }

    // Chat: MCP-Schritte sichtbar machen, Antwort Wort für Wort einblenden
    let steps = [];
    let lastAnswer = '';
    const decorateChat = () => {
      const feed = $('#mz-ai-chat-feed', chat);
      box.classList.toggle('n-chat', !!feed || !!$('.mz-cmd-ai-card', chat));
      const key = $('#mz-ai-open-cfg', chat);
      if (key && !key.dataset.nDone) {
        key.dataset.nDone = '1';
        key.innerHTML = `${icon('spark')}${t('KI verbinden', 'Connect AI')}`;
        key.addEventListener('click', e => { e.stopImmediatePropagation(); openAiSettings(); }, true);
      }
      const clear = $('#mz-ai-clear-chat', chat);
      if (clear && !clear.dataset.nDone) {
        clear.dataset.nDone = '1';
        clear.innerHTML = `${icon('plus')}<span>${t('Neuer Chat', 'New chat')}</span>`;
        clear.addEventListener('click', () => { lastAnswer = ''; steps = []; setTimeout(() => setMode('ai')); });
      }
      if (!feed) { if (mode() === 'ai' && !hero.firstChild) drawHero(); return; }
      const rows = $$('.mz-ai-msg-row', feed);
      rows.forEach((row, i) => {
        if (row.dataset.nDone) return;
        row.dataset.nDone = '1';
        if (row.classList.contains('is-user')) return;
        const bubble = $('.mz-ai-bubble-bot', row);
        const latest = i === rows.length - 1;
        const status = $('.mz-ai-thinking-line', bubble);
        if (status) {
          const raw = status.textContent;
          if (/^🔧/u.test(raw)) steps.push(toolName(raw));
          else if (!/^⚡/u.test(raw)) steps = [];
          const label = /^🔧/u.test(raw) ? '' : /^⚡/u.test(raw) ? t('Führt es aus', 'Running it') : t('Denkt nach', 'Thinking');
          const li = (text, done) => { const d = document.createElement('div'); d.className = done ? 'is-done' : 'is-now'; d.innerHTML = done ? icon('check') : '<i></i>'; d.append(text); return d; };
          const wrap = document.createElement('div');
          wrap.className = 'n-steps';
          steps.forEach((s, n) => wrap.append(li(s, label || n < steps.length - 1)));
          if (label) wrap.append(li(label, false));
          status.replaceWith(wrap);
        }
        const slot = $('.mz-ai-cards', bubble);
        const msg = slot && ai()?.message?.(Number(slot.dataset.aiCards));
        if (msg) {
          msg.cardsEl = msg.cardsEl || buildCards(msg, () => { if (latest) toEnd(); });
          slot.replaceWith(msg.cardsEl);
        }
        const foot = $('.mz-cmd-ai-acts', bubble);
        if (foot) {
          const used = $$('.mz-mcp-pill', foot);
          if (used.length) {
            const line = document.createElement('div');
            line.className = 'n-used';
            used.forEach(p => {
              const s = document.createElement('span');
              s.title = p.textContent;
              s.innerHTML = icon('check');
              s.append(toolName(p.textContent));
              line.append(s);
              p.remove();
            });
            bubble.append(line);
          }
          swapAll(foot, 'button');
          if (!foot.children.length) foot.remove();
        }
        const text = $(':scope > div:not([class])', bubble);
        if (text && latest) {
          const full = text.textContent;
          if (full !== lastAnswer) {
            lastAnswer = full;
            text.setAttribute('aria-label', full);
            text.textContent = '';
            full.split(/(\s+)/).forEach((word, n) => {
              if (!word.trim()) return text.append(word);
              const s = document.createElement('span');
              s.className = 'n-word';
              s.style.animationDelay = `${Math.min(n * 16, 1400)}ms`;
              s.textContent = word;
              text.append(s);
            });
          }
        }
        row.insertAdjacentHTML('afterbegin', ORB);
      });
      toEnd();
    };
    new MutationObserver(decorateChat).observe(chat, { childList: true });
    const decorateList = () => {
      swapAll(list, '.mz-cmd-ico-box');
      const last = $$('.mz-cmd-item', list).at(-1);
      if (last && $('.mz-cmd-ico-box .n-i', last) && /^(KI fragen|Ask AI)/.test($('.mz-cmd-item-t', last).textContent.trim())) last.dataset.nAsk = '1';
    };
    new MutationObserver(decorateList).observe(list, { childList: true });
    const decorateCats = () => swapAll(cats, 'button');
    new MutationObserver(decorateCats).observe(cats, { childList: true });
    const decorateFoot = () => {
      if ($('kbd', foot)) return;
      foot.innerHTML = `<span><kbd>↑</kbd><kbd>↓</kbd>${t('Auswählen', 'Select')}</span><span><kbd>↵</kbd>${t('Ausführen', 'Run')}</span><span><kbd>⇧</kbd><kbd>↵</kbd>${t('KI fragen', 'Ask AI')}</span><span><kbd>Esc</kbd>${t('Schließen', 'Close')}</span>`;
    };
    new MutationObserver(decorateFoot).observe(foot, { childList: true });
    const opened = () => {
      if (modal.hidden) return;
      setMode(nextMode || 'search');
      nextMode = '';
      // Beim allerersten Öffnen ist der Inhalt schon da, bevor die Beobachter laufen
      decorateChat(); decorateList(); decorateCats(); decorateFoot();
    };
    new MutationObserver(opened).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
    opened();
  }

  // ── Sprachmodus ─────────────────────────────────────────────────────────
  function setupLive(modal) {
    if (modal.dataset.nReady) return;
    modal.dataset.nReady = '1';
    const status = $('#mz-live-status', modal);
    const lines = $('#mz-live-transcript', modal);
    const hint = $('#mz-live-hint', modal);
    document.addEventListener('hp-ai-cards', e => {
      $('.n-cards', modal)?.remove();
      if (e.detail && !modal.hidden) lines.after(buildCards(e.detail));
    });
    $('#mz-live-sheet', modal).insertAdjacentHTML('afterbegin', `<div class="n-live-top"><span>${t('Sprachmodus', 'Voice mode')}</span></div>`);
    $('.n-live-top', modal).append($('#mz-live-voice', modal));
    if (!modal.classList.contains('is-text')) $('.mz-live-bot-line', lines).textContent = t('Sprich einfach los. Ich höre zu und steuere dein Zuhause.', 'Just talk. I am listening and control your home.');
    const syncStatus = () => {
      const raw = status.textContent;
      if (/^🔧/u.test(raw)) status.textContent = toolName(raw);
      else swapEmoji(status);
    };
    new MutationObserver(syncStatus).observe(status, { childList: true, characterData: true, subtree: true });
    const syncLines = () => $$('.mz-live-user-line,.mz-live-bot-line', lines).forEach(l => {
      const clean = l.textContent.replace(/^(Du|KI):\s*/, '');
      if (clean !== l.textContent) l.textContent = clean;
    });
    new MutationObserver(syncLines).observe(lines, { childList: true });
    syncLines();
    new MutationObserver(() => {
      if (hint.innerHTML.includes('Allgemein &amp; 3D →')) hint.innerHTML = hint.innerHTML.replace('Allgemein &amp; 3D → KI-Assistent', 'KI &amp; MCP');
    }).observe(hint, { childList: true });
    syncStatus();
  }

  // ── Zuhause-Check ───────────────────────────────────────────────────────
  function setupCheck(modal) {
    if (modal.dataset.nReady) return;
    modal.dataset.nReady = '1';
    swapAll(modal, '.mz-modal-head b,#mz-precheck-close');
    $('.mz-modal-head b', modal).lastChild.nodeValue = t('Zuhause-Check', 'Home check');
    const body = $('#mz-precheck-body', modal);
    const draw = () => $$('.mz-pc-row', body).forEach(row => {
      if (row.dataset.nDone) return;
      row.dataset.nDone = '1';
      const label = $('span', row);
      const kind = ({ '💡': 'light', '📺': 'media', '🪟': 'blind', '🛡': 'secure' })[label.textContent.match(LEAD)?.[1]] || '';
      swapEmoji(label);
      const ic = $('.n-i', label);
      if (ic) { const w = document.createElement('i'); w.className = 'n-ic'; w.append(ic); row.prepend(w); }
      const count = Number(label.textContent.match(/\((\d+)\)\s*$/)?.[1] || 0);
      label.textContent = label.textContent.replace(/\s*\(\d+\)\s*$/, '');
      const value = $('b', row);
      const active = kind === 'secure' ? value.classList.contains('mz-pc-sec-on') : count > 0;
      row.classList.add(`k-${kind}`);
      row.classList.toggle('is-on', active);
      if (count) {
        const names = value.textContent.split(', ');
        value.textContent = '';
        names.forEach(n => { const s = document.createElement('span'); s.textContent = n.replace(/\s*\(100%\)$/, ''); value.append(s); });
        row.insertAdjacentHTML('beforeend', `<em>${count}</em>`);
      }
    });
    new MutationObserver(draw).observe(body, { childList: true });
    draw();
  }

  // ── Raum-Popup ──────────────────────────────────────────────────────────
  function drawRoom(box) {
    $$('.rs-body > .card', box).forEach(card => {
      if (card.dataset.nDone) return;
      card.dataset.nDone = '1';
      const toggle = $('button[data-cap="onoff"]', card);
      const blind = $('.segs', card);
      const title = toggle ? toggle.previousElementSibling : card.firstElementChild;
      const name = title?.textContent || '';
      const put = (el, ic) => { if (el && !$('.n-ic', el)) el.insertAdjacentHTML('afterbegin', `<i class="n-ic">${icon(ic)}</i>`); };
      if (toggle) {
        const on = toggle.classList.contains('on');
        card.classList.add('n-dev');
        card.classList.toggle('is-on', on);
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-checked', String(on));
        toggle.setAttribute('aria-label', name);
        put(title, /tv|fernseh|magenta/i.test(name) ? 'tv' : /anlage|echo|speaker|box/i.test(name) ? 'speaker' : 'lamp');
      } else if (blind) {
        card.classList.add('n-dev', 'n-blind');
        title.textContent = name.replace(/^🪟\s*/u, '').replace(/\s*\(\d+%\)$/, '');
        put(title, 'blinds');
      } else {
        $$('.row > span:first-child', card).forEach(swapEmoji);
      }
      $$('input.slider', card).forEach(i => i.style.setProperty('--p', `${i.value}%`));
    });
  }
  document.addEventListener('input', e => {
    if (e.target.matches?.('.rs-box input.slider,.mz-modal input[type="range"]')) {
      const i = e.target;
      i.style.setProperty('--p', `${((i.value - i.min) / (i.max - i.min)) * 100}%`);
    }
  });
  function setupRoom(sheet) {
    if (sheet.dataset.nReady) return;
    sheet.dataset.nReady = '1';
    const box = $('.rs-box', sheet);
    if (!box) return;
    const close = $('.rs-close', box);
    if (close) { close.setAttribute('aria-label', t('Schließen', 'Close')); close.innerHTML = icon('x'); }
    new MutationObserver(() => drawRoom(box)).observe(box, { childList: true, subtree: true });
    drawRoom(box);
  }

  // ── Einstellungen: eigener Bereich für KI und MCP ───────────────────────
  const cfg = $('#mz-cfg-modal');
  if (cfg) {
    const tabs = $('.mz-cfg-tabs', cfg);
    const general = $('[data-cfg-tab="optik"]', tabs);
    const names = { bridges: t('Verbindung', 'Connection'), optik: t('Allgemein', 'General') };
    const ki = document.createElement('button');
    ki.type = 'button';
    ki.dataset.nKi = '';
    ki.innerHTML = `${icon('spark')}KI &amp; MCP`;
    general.before(ki);
    cfg.dataset.nTab = 'bridges';
    ki.addEventListener('click', () => {
      general.click();
      cfg.dataset.nTab = 'ki';
      general.classList.remove('on');
      ki.classList.add('on');
      $('.mz-modal', cfg).scrollTop = 0;
    });
    $$('[data-cfg-tab]', tabs).forEach(b => b.addEventListener('click', () => { cfg.dataset.nTab = b.dataset.cfgTab; ki.classList.remove('on'); $('.mz-modal', cfg).scrollTop = 0; }));
    // KI und MCP speichern sich beim Verbinden selbst: dort reicht "Fertig"
    const cancel = $('#mz-cfg-close', cfg);
    const cancelText = cancel.textContent;
    new MutationObserver(() => { cancel.textContent = cfg.dataset.nTab === 'ki' ? t('Fertig', 'Done') : cancelText; })
      .observe(cfg, { attributes: true, attributeFilter: ['data-n-tab'] });
    const draw = () => {
      swapAll(cfg, 'h3,.segs button,.section-title > span,.mz-ai-sublabel,.btn-row button,.mz-ai-link-btn,.mz-ai-adv > summary,.mz-btn-icon,.bridge-hint');
      $$('[data-cfg-tab]', tabs).forEach(b => {
        const text = [...b.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim());
        if (text && text.nodeValue !== names[b.dataset.cfgTab]) text.nodeValue = names[b.dataset.cfgTab];
      });
      $$('input[type="range"]', cfg).forEach(i => { const p = `${((i.value - i.min) / (i.max - i.min)) * 100}%`; if (i.style.getPropertyValue('--p') !== p) i.style.setProperty('--p', p); });
    };
    new MutationObserver(draw).observe(cfg, { childList: true, characterData: true, subtree: true });
    draw();
  }
  const wizard = $('#hp-house-wizard');
  if (wizard) {
    const draw = () => swapAll(wizard, 'h3,.hp-wizard-btn > span:first-child');
    new MutationObserver(draw).observe(wizard, { childList: true, characterData: true, subtree: true });
    draw();
  }

  // ── Einstieg im Kopfbereich ─────────────────────────────────────────────
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const setupTrigger = () => {
    const trigger = $('.hero .mz-spotlight-trigger');
    if (!trigger || $('.n-askbar') || !ai()) return;
    const top = trigger.parentElement;
    const bar = document.createElement('div');
    bar.className = 'n-askbar';
    bar.innerHTML = `<button type="button" class="n-ai-btn" aria-label="${t('KI-Assistent öffnen', 'Open AI assistant')}">${ORB}<span class="n-ask-txt"><b>${t('Frag dein Zuhause', 'Ask your home')}</b><span class="n-ask-line" aria-hidden="true"></span></span></button>`;
    trigger.before(bar);
    bar.append(trigger); // Suche sitzt als eigene Taste in derselben Leiste
    trigger.setAttribute('aria-label', t('Suche öffnen', 'Open search'));
    const btn = $('.n-ai-btn', bar);
    const line = $('.n-ask-line', bar);

    // Vorschläge aus dem Zustand im Haus, wechseln alle paar Sekunden
    let at = 0;
    const next = () => {
      swapAll(document, '#mz-vent-card h2,#mz-vent-card h2 span');
      if (document.hidden || bar.classList.contains('is-off') || $('#mz-cmd-modal:not([hidden])')) return;
      const list = suggestions();
      const words = `„${list[at++ % list.length][1]}“`.split(' ');
      line.replaceChildren(...words.flatMap((w, i) => {
        const el = document.createElement('span');
        el.className = 'n-word';
        el.style.animationDelay = `${i * 55}ms`;
        el.textContent = w;
        return i ? [' ', el] : [el];
      }));
    };
    next();
    setInterval(next, 6000);

    // Licht und Orb folgen dem Zeiger
    bar.addEventListener('pointermove', e => {
      const r = bar.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      bar.style.setProperty('--mx', `${x * 100}%`);
      bar.style.setProperty('--my', `${y * 100}%`);
      bar.style.setProperty('--ox', `${(x - .5) * 10}px`);
      bar.style.setProperty('--oy', `${(y - .5) * 8}px`);
    });
    bar.addEventListener('pointerleave', () => ['--ox', '--oy'].forEach(v => bar.style.removeProperty(v)));

    // Das Fenster wächst aus der Leiste heraus
    const grow = () => {
      const box = $('#mz-cmd-modal .mz-cmd-box');
      if (!box || calm.matches || !box.animate) return;
      const from = bar.getBoundingClientRect(), to = box.getBoundingClientRect();
      if (!to.width || !to.height) return;
      const dx = from.left + from.width / 2 - to.left - to.width / 2;
      const dy = from.top + from.height / 2 - to.top - to.height / 2;
      box.animate([
        { transform: `translate(${dx}px,${dy}px) scale(${from.width / to.width},${from.height / to.height})`, opacity: .2, borderRadius: '60px' },
        { transform: 'none', opacity: 1 }
      ], { duration: 420, easing: 'cubic-bezier(.2,.9,.25,1)' });
    };
    btn.addEventListener('click', () => { openPalette('ai'); grow(); });
    trigger.addEventListener('click', grow);

    const sync = () => { const off = aiState().off; bar.classList.toggle('is-off', off); btn.hidden = off; top.classList.toggle('n-has-ai', !off); };
    sync();
    if (cfg) new MutationObserver(sync).observe(cfg, { attributes: true, attributeFilter: ['class'] });
  };

  // Popups entstehen erst beim ersten Öffnen
  const scan = () => {
    const p = $('#mz-cmd-modal'); if (p) setupPalette(p);
    const l = $('#mz-live-modal'); if (l) setupLive(l);
    const c = $('#mz-precheck-modal'); if (c) setupCheck(c);
    $$('body > .room-sheet').forEach(setupRoom);
  };
  new MutationObserver(scan).observe(document.body, { childList: true });
  scan();
  setupTrigger();
  const hero = $('.hero');
  if (hero) new MutationObserver(setupTrigger).observe(hero, { childList: true, subtree: true });
  // Saugroboter-Auswahl im 3D-Haus
  document.addEventListener('click', () => {
    const pop = $('#hp-clean-popover');
    if (pop && !pop.dataset.nDone) { pop.dataset.nDone = '1'; swapAll(pop, '.hp-clean-head span,.hp-clean-head button,.hp-clean-act'); }
  });
})();
