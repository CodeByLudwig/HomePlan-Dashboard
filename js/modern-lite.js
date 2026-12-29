// Leicht-Modus für schwache Tablets (z. B. iPad 7): gleicher Look, aber ohne Dauerbewegung und Live-Weichzeichner, 3D-Haus einfacher.
// Steht im <head>, damit er vor dem ersten Bild gilt. Gestaltung: css/modern-lite.css, 3D: js/modern-fast.js, modern-sky.js, modern-model.js.
// Gilt nur für dieses Gerät (localStorage hp_lite): auto, on oder off.
(() => {
  const html = document.documentElement;
  if (html.dataset.ui !== 'neu') return;
  let mode = 'auto';
  try { mode = localStorage.getItem('hp_lite') || 'auto'; } catch {}
  // iPads melden sich als Mac mit Touch. 810 Punkte breit sind iPad 7 bis 9, 768 die älteren; neuere sind breiter.
  const ipad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const weak = ipad && Math.min(screen.width, screen.height) <= 810;
  const on = mode === 'on' || (mode !== 'off' && weak);
  window.HomePlanLite = { on };
  if (on) html.dataset.tempo = 'leicht';

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', () => {
    const after = document.querySelector('#mz-cfg-panel-optik > .n-wall') || document.querySelector('#mz-cfg-panel-optik > .section');
    if (!after) return;
    const en = (window.getLanguage?.() || html.lang) === 'en';
    const t = (de, eng) => (en ? eng : de);
    const box = document.createElement('div');
    box.className = 'section n-wall n-lite';
    box.innerHTML = `<div class="section-title"><span>${t('Leistung (nur dieses Gerät)', 'Performance (this device only)')}</span></div>
      <label class="nw-row"><span><b>${t('Leicht-Modus', 'Light mode for slow devices')}</b><small>${t('Weniger Effekte, dafür flüssiger auf älteren Tablets. Lädt die Seite neu.', 'Fewer effects, smoother on older tablets. Reloads the page.')}</small></span>
      <select><option value="auto">${weak ? t('Automatisch (an)', 'Automatic (on)') : t('Automatisch (aus)', 'Automatic (off)')}</option><option value="on">${t('An', 'On')}</option><option value="off">${t('Aus', 'Off')}</option></select></label>`;
    const sel = box.querySelector('select');
    sel.value = mode;
    sel.addEventListener('change', () => {
      try { localStorage.setItem('hp_lite', sel.value); } catch {}
      location.reload();
    });
    after.after(box);
  });
})();
