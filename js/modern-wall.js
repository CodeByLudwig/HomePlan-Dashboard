// Wandtablet-Modus: sperrt nach einer Pause von selbst und wird nachts dunkel. Gilt nur für dieses Gerät (localStorage hp_wall).
// Der Sperrbildschirm selbst steckt in js/modern-lock.js.
(() => {
  const root = document.querySelector('.dash-saver');
  if (document.documentElement.dataset.ui !== 'neu' || !root) return;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const cfg = { on: false, min: 3, night: true, from: 22, to: 6 };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('hp_wall') || '{}')); } catch {}

  let last = Date.now();
  const born = Date.now();
  let swallow = 0;
  const isNight = () => {
    const h = new Date().getHours();
    return cfg.night && cfg.from !== cfg.to && (cfg.from < cfg.to ? h >= cfg.from && h < cfg.to : h >= cfg.from || h < cfg.to);
  };
  const shown = s => [...document.querySelectorAll(s)].some(e => e.getClientRects().length > 0);
  // Nicht mitten in Einstellungen, Hausplaner oder Sprachgespräch sperren
  const inUse = () => shown('#mz-live-modal,#mz-cfg-modal,#hp-house-wizard') || document.body.classList.contains('n3-edit');

  const lock = () => {
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    document.querySelectorAll('#mz-cmd-modal,#mz-precheck-modal').forEach(m => { m.hidden = true; });
    document.querySelector('.nav button[data-view="v0"]')?.click();
    window.scrollTo(0, 0);
    root.hidden = false;
  };

  // Nachts weckt der erste Tipp nur die Anzeige, er öffnet und schaltet nichts
  document.addEventListener('pointerdown', e => {
    last = Date.now();
    if (!root.classList.contains('is-night')) return;
    root.classList.remove('is-night');
    swallow = Date.now() + 700;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', e => {
    if (Date.now() > swallow) return;
    swallow = 0;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  ['keydown', 'wheel', 'touchmove', 'pointermove'].forEach(n => document.addEventListener(n, () => { last = Date.now(); }, { capture: true, passive: true }));

  // Einmal pro Nacht frisch laden, damit ein Dauergerät neue Versionen bekommt. Nur wenn der Server antwortet.
  let reloading = false;
  const freshen = async () => {
    if (reloading || new Date().getHours() !== 4 || Date.now() - born < 7200000) return;
    reloading = true;
    try {
      const r = await fetch(location.href, { cache: 'no-store' });
      if (!r.ok) throw new Error();
      sessionStorage.setItem('hp_wall_lock', '1');
      location.reload();
    } catch { setTimeout(() => { reloading = false; }, 600000); }
  };

  // Bildschirm anlassen, wo der Browser es kann (nur über https)
  let awake = null;
  const keepAwake = async () => {
    if (!cfg.on) { awake?.release?.().catch(() => {}); awake = null; return; }
    if (awake && !awake.released) return;
    if (document.hidden || !navigator.wakeLock) return;
    try { awake = await navigator.wakeLock.request('screen'); } catch {}
  };

  const tick = () => {
    keepAwake();
    const idle = Date.now() - last;
    if (cfg.on && root.hidden && idle > cfg.min * 60000 && !inUse()) lock();
    const alarm = window.MZ_DASH?.state?.lock?.alarm;
    root.classList.toggle('is-night', cfg.on && !root.hidden && !alarm && idle > 20000 && isNight() && !shown('dialog[open],#mz-cmd-modal,#mz-precheck-modal,#mz-live-modal'));
    // Alles minimal wandern lassen, damit sich auf Dauer nichts einbrennt
    const m = Math.floor(Date.now() / 60000);
    root.style.setProperty('--sx', cfg.on ? `${[0, 4, 7, 4, 0, -4, -7, -4][m % 8]}px` : '0px');
    root.style.setProperty('--sy', cfg.on ? `${[0, 3, 6, 3, 0, -3, -6, -3][(m >> 3) % 8]}px` : '0px');
    if (cfg.on && !root.hidden) freshen();
  };
  setInterval(tick, 2000);
  if (cfg.on && sessionStorage.getItem('hp_wall_lock')) lock();
  sessionStorage.removeItem('hp_wall_lock');

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .section');
  if (!after) return;
  const hours = sel => Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === sel ? ' selected' : ''}>${h}:00</option>`).join('');
  const box = document.createElement('div');
  box.className = 'section n-wall';
  const draw = () => {
    box.innerHTML = `<div class="section-title"><span>${t('Wandtablet (nur dieses Gerät)', 'Wall tablet (this device only)')}</span></div>
      <label class="nw-row"><span><b>${t('Von selbst sperren', 'Lock automatically')}</b><small>${t('Zeigt nach einer Pause Uhr, Musik und Schnellknöpfe', 'Shows clock, music and quick actions when idle')}</small></span><input type="checkbox" role="switch" data-w="on"${cfg.on ? ' checked' : ''}></label>
      <div class="nw-more"${cfg.on ? '' : ' hidden'}>
        <label class="nw-row"><span>${t('Sperren nach', 'Lock after')}</span><select data-w="min">${[1, 3, 5, 10, 15, 30].map(m => `<option value="${m}"${m === cfg.min ? ' selected' : ''}>${m} ${m === 1 ? t('Minute', 'minute') : t('Minuten', 'minutes')}</option>`).join('')}</select></label>
        <label class="nw-row"><span><b>${t('Nachts dunkel', 'Dark at night')}</b><small>${t('Nur eine schwache Uhr. Der erste Tipp macht wieder hell.', 'Only a dim clock. The first tap brightens it.')}</small></span><input type="checkbox" role="switch" data-w="night"${cfg.night ? ' checked' : ''}></label>
        <div class="nw-row"${cfg.night ? '' : ' hidden'}><span>${t('Von', 'From')}</span><select data-w="from" aria-label="${t('Nacht beginnt', 'Night starts')}">${hours(cfg.from)}</select><span class="nw-to">${t('bis', 'to')}</span><select data-w="to" aria-label="${t('Nacht endet', 'Night ends')}">${hours(cfg.to)}</select></div>
      </div>`;
  };
  draw();
  after.after(box);
  box.addEventListener('change', e => {
    const k = e.target.dataset.w;
    if (!k) return;
    cfg[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    try { localStorage.setItem('hp_wall', JSON.stringify(cfg)); } catch {}
    last = Date.now();
    draw();
    box.querySelector(`[data-w="${k}"]`)?.focus();
    tick();
  });
})();
