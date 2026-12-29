// Startseite in Bereiche ordnen: Überschriften zum Auf- und Zuklappen, doppelte Angaben im Kopf ausblenden.
// Die Reihenfolge der Karten steht in css/modern-home.css.
(() => {
  const grid = document.querySelector('.dash-main .view[data-view="v0"] > .grid');
  if (!grid) return;
  const en = document.documentElement.lang === 'en';
  // „Gerade aktiv“ steht als Zeile in „Zuhause im Blick“. Die Klasse k-active bleibt, daran hängen Stil und n-empty (js/modern.js)
  const now = grid.querySelector(':scope > .card.k-active');
  const sum = grid.querySelector(':scope > .card.k-summary2');
  if (now && sum) {
    const row = document.createElement('div');
    row.className = 'k-active nh-aktiv';
    row.append(now.querySelector('.active-grid'));
    sum.append(row);
    now.remove();
  }
  const KEY = 'hp-home-zu';
  let shut;
  try { shut = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { shut = new Set(); }
  const GROUPS = [
    ['musik', en ? 'Music' : 'Musik', '.k-media'],
    ['klima', en ? 'Climate' : 'Klima', '.k-roomtemps, .mz-vent-card, .k-forecast'],
    ['schutz', en ? 'Security and energy' : 'Sicherheit und Energie', '.k-stack, .k-history']
  ];
  const heads = GROUPS.map(([id, name, sel]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `nh-head nh-${id}`;
    b.innerHTML = `<span>${name}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
    const show = () => { grid.classList.toggle(`nh-zu-${id}`, shut.has(id)); b.setAttribute('aria-expanded', String(!shut.has(id))); };
    b.addEventListener('click', e => {
      e.stopPropagation();
      if (!shut.delete(id)) shut.add(id);
      try { localStorage.setItem(KEY, JSON.stringify([...shut])); } catch { /* ohne Speicher gilt es bis zum Neuladen */ }
      show();
    });
    show();
    grid.append(b);
    return { b, sel };
  });
  // Eine Überschrift ohne Karte darunter verschwindet
  const check = () => heads.forEach(({ b, sel }) => {
    const none = ![...grid.children].some(c => c.matches(sel) && c.style.display !== 'none' && !c.hidden);
    if (b.hidden !== none) b.hidden = none;
  });
  check();
  new MutationObserver(check).observe(grid, { childList: true });
  grid.querySelectorAll(':scope > .card').forEach(c => new MutationObserver(check).observe(c, { attributes: true, attributeFilter: ['style', 'hidden'] }));

  // Was eine Karte der Startseite schon zeigt, muss oben nicht noch einmal stehen
  const known = [...grid.querySelectorAll('.s2[data-count]')].map(s => s.dataset.count);
  const players = [...grid.querySelectorAll('.k-media [data-id], .k-media [data-dev], .k-media [data-live]')].map(e => e.dataset.id || e.dataset.dev || e.dataset.live);
  document.querySelectorAll('.hero .chip2').forEach(c => {
    const live = c.querySelector('[data-live]')?.dataset.live;
    const twice = (c.dataset.count && known.includes(c.dataset.count)) || (live && !live.startsWith('__calc') && (known.some(k => k.startsWith(`${live}|`)) || players.includes(live)));
    c.classList.toggle('nh-twice', Boolean(twice));
  });
})();
