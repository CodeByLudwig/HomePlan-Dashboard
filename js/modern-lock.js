// Sperrbildschirm: große Uhr, Wetter, laufende Musik und Schnellknöpfe. Gehört zu css/modern-lock.css.
// Das Grundgerüst (.dash-saver, Öffnen, Tippen zum Schließen) kommt aus js/dashboard.js.
(() => {
  const root = document.querySelector('.dash-saver');
  if (document.documentElement.dataset.ui !== 'neu' || !root) return;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const ai = () => window.HomePlanAI;
  const icon = n => (n === 'spark'
    ? '<svg class="n-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4l1.900 5.100L18 11l-5.100 1.900L11 18l-1.900-5.100L4 11l5.100-1.900z"/><path d="M19 3v4M17 5h4"/></svg>'
    : `<svg class="n-i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${n}"></use></svg>`);
  const $ = s => root.querySelector(s);

  root.insertAdjacentHTML('afterbegin', '<div class="lk-back" aria-hidden="true"></div>');
  root.insertAdjacentHTML('beforeend', `
    <div class="lk-wx"></div>
    <div class="lk-low">
      <div class="lk-note" role="status" hidden></div>
      <div class="lk-music"></div>
      <div class="lk-tray" hidden></div>
      <div class="lk-keys" role="group" aria-label="${t('Schnellzugriff', 'Quick actions')}">
        ${[['light', 'lamp', t('Licht', 'Lights')], ['blinds', 'blinds', t('Rollläden', 'Blinds')], ['music', 'music', t('Musik', 'Music')], ['ask', 'spark', t('Assistent', 'Assistant')], ['night', 'moon', t('Nacht', 'Night')]]
          .map(([k, i, n]) => `<button type="button" data-lk="${k}"><span>${icon(i)}</span><b>${n}</b><small></small></button>`).join('')}
      </div>
      <div class="lk-hint">${t('Tippen zum Öffnen', 'Tap to open')}</div>
    </div>`);
  // Uhr, Datum und Wetter bilden den oberen Block
  const top = document.createElement('div');
  top.className = 'lk-top';
  top.append($('.sv-time'), $('.sv-date'), $('.lk-wx'));
  $('.lk-back').after(top);

  let tray = '';
  const LIGHTS = ['warmwhite', 'fireplace', 'cinema'];
  const drawTray = () => {
    const box = $('.lk-tray');
    box.hidden = !tray;
    root.querySelectorAll('[data-lk="light"],[data-lk="blinds"]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.lk === tray)));
    if (tray === 'light') {
      box.innerHTML = `<button type="button" data-do="off">${icon('power')}${t('Alle aus', 'All off')}</button>${(ai()?.moods?.() || []).filter(m => LIGHTS.includes(m.id)).map(m => `<button type="button" data-do="mood" data-id="${m.id}"><i style="background:${m.grad}"></i>${m.label}</button>`).join('')}`;
    } else if (tray === 'blinds') {
      box.innerHTML = [[100, t('Alle auf', 'All open')], [50, t('Halb', 'Half')], [0, t('Alle zu', 'All closed')]].map(([p, n]) => `<button type="button" data-do="blinds" data-id="${p}">${n}</button>`).join('');
    } else box.innerHTML = '';
  };

  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const cards = new Map();
  let wxKey = '';
  function update() {
    const c = ai()?.context?.() || {};
    const s = window.MZ_DASH?.state || {};
    const lock = s.lock || {};
    const num = n => Number(n).toFixed(1).replace('.', en() ? '.' : ',');

    const w = s.weather;
    const parts = [w && `${icon(String(w.icon || 'i-cloud').replace(/^i-/, ''))}<span>${num(w.temp)}° ${w.label || ''}</span>`, Number.isFinite(Number(lock.inTemp ?? NaN)) && `${icon('home')}<span>${num(lock.inTemp)}° ${t('drinnen', 'inside')}</span>`].filter(Boolean);
    const key = parts.join('');
    if (key !== wxKey) { wxKey = key; $('.lk-wx').innerHTML = parts.map(p => `<span>${p}</span>`).join(''); }

    // Hinweis nur, wenn wirklich etwas ist
    const note = $('.lk-note');
    note.hidden = !lock.alarm && !lock.armed;
    note.classList.toggle('is-alarm', Boolean(lock.alarm));
    if (!note.firstChild) note.innerHTML = `${icon('shield')}<span></span>`;
    setText(note.querySelector('span'), lock.alarm ? `${t('Bewegung', 'Motion')}: ${(lock.rooms || []).join(', ')}` : t('Schutz ist aktiv', 'Security is armed'));

    const state = (k, text, on) => { const b = $(`[data-lk="${k}"]`); setText(b.querySelector('small'), text); b.classList.toggle('is-on', Boolean(on)); };
    const lit = (c.lamps || []).filter(l => l.on).length;
    state('light', lit ? `${lit} ${t('an', 'on')}` : t('Aus', 'Off'), lit);
    const blinds = (c.blinds || []).filter(b => b.pct !== null);
    const open = blinds.filter(b => b.pct > 5).length;
    state('blinds', !blinds.length ? '–' : !open ? t('Zu', 'Closed') : open === blinds.length ? t('Offen', 'Open') : `${open} ${t('offen', 'open')}`, open);
    $('[data-lk="light"]').hidden = !c.lamps?.length;
    $('[data-lk="blinds"]').hidden = !blinds.length;

    // Was seit dem Sperren lief, bleibt stehen. So lässt es sich nach einer Pause wieder starten.
    const playing = window.HomePlanMusic?.playing?.() || [];
    playing.forEach(dev => {
      if (cards.has(dev.id) || cards.size > 1) return;
      const card = window.HomePlanMusic.card({ dev });
      cards.set(dev.id, card);
      $('.lk-music').append(card);
    });
    cards.forEach(card => card.update());
    state('music', playing.length ? t('Läuft', 'Playing') : t('Aussuchen', 'Pick'), playing.length);
    state('ask', t('Fragen', 'Ask'));
    state('night', 'Check');
    $('[data-lk="night"]').hidden = !c.lamps?.length && !blinds.length;
    const pic = (playing.length && cards.get(playing[0].id)?.querySelector('img')?.getAttribute('src')) || '';
    const back = $('.lk-back');
    if (back.dataset.pic !== pic) { back.dataset.pic = pic; back.style.backgroundImage = pic ? `url("${pic.replace(/["\\]/g, '')}")` : ''; back.classList.toggle('is-on', !!pic); }
  }

  root.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.lk === 'light' || d.lk === 'blinds') { tray = tray === d.lk ? '' : d.lk; return drawTray(); }
    if (d.lk === 'music') return window.openMusic?.();
    if (d.lk === 'ask') return window.openAssistant?.();
    if (d.lk === 'night') return ai()?.nightCheck?.();
    if (!d.do) return;
    tray = '';
    drawTray();
    await ai()?.act?.(d.do === 'off' ? { type: 'all_lights', on: false } : d.do === 'mood' ? { type: 'mood', moodId: d.id } : { type: 'all_blinds', pct: Number(d.id) });
    update();
  });
  document.addEventListener('keydown', e => {
    if (root.hidden || e.key !== 'Escape' || document.querySelector('dialog[open], #mz-cmd-modal:not([hidden]), #mz-precheck-modal:not([hidden])')) return;
    root.hidden = true;
  });

  let ticker = 0;
  const sync = () => {
    clearInterval(ticker);
    document.body.classList.toggle('n-locked', !root.hidden);
    if (root.hidden) return;
    tray = '';
    drawTray();
    cards.clear();
    $('.lk-music').innerHTML = '';
    window.HomePlanMusic?.prepare?.();
    update();
    ticker = setInterval(update, 1000);
  };
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  sync();
})();
