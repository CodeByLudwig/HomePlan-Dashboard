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
  // Schnellaktionen stehen als Leiste in derselben Karte, eine eigene Karte braucht es dafür nicht
  const quick = grid.querySelector(':scope > .card.k-tiles');
  if (quick && sum && quick.style.display !== 'none') {
    const row = quick.querySelector('.tiles');
    if (row) { row.classList.add('nh-do'); sum.querySelector('.s2-grid').after(row); sum.classList.add('nh-one'); quick.remove(); }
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

  // Der Kopf ist auf allen Seiten gleich hoch. Die Chips von früher stehen deshalb in der ersten Karte der Startseite
  const hero = document.querySelector('.hero');
  if (!hero || !sum?.classList.contains('nh-one')) return;
  const stats = sum.querySelector('.s2-grid');
  const doing = sum.querySelector('.active-grid');
  hero.querySelectorAll('.chip2:not(.nh-twice)').forEach(c => {
    const value = c.querySelector('[data-live]');
    if (!value || c.id) return;
    if (c.dataset.showIf) { // nur zeitweise da, zum Beispiel der Saugroboter
      if (!doing) return;
      const item = document.createElement('div');
      item.className = 'active-item';
      item.dataset.showIf = c.dataset.showIf;
      item.style.display = 'none';
      const name = document.createElement('span');
      name.className = 'ai-name';
      name.append(value.cloneNode(true));
      item.append(name);
      doing.prepend(item);
      return;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 's2';
    b.dataset.goto = c.dataset.goto || '';
    b.innerHTML = '<span class="s2-ico"></span><span class="s2-txt"><span class="s2-t"></span><span class="s2-c"></span></span>';
    const svg = c.querySelector('svg');
    if (svg) b.firstChild.append(svg.cloneNode(true));
    const label = c.querySelector('.c2-l')?.firstChild?.textContent.trim();
    b.querySelector('.s2-t').textContent = value.dataset.fmt === 'watt' ? (en ? 'Power' : 'Strom') : label || c.dataset.goto || '';
    const v = value.cloneNode(true);
    b.querySelector('.s2-c').append(v);
    stats.append(b);
  });
  stats.style.setProperty('--n', stats.children.length);
  // Zweite Zeile im Kopf: Zustand vom Homey und der Hinweis des Tages. Rechts oben stehen Wetter und „Check / Nacht“
  const foot = document.createElement('div');
  foot.className = 'nh-foot';
  const state = hero.querySelector('.home-row [data-status]');
  if (state) foot.append(state);
  const side = document.createElement('div');
  side.className = 'nh-side';
  hero.querySelector('.hero-top').append(side);
  hero.querySelector('.hero-top').after(foot);
  hero.classList.add('nh-flat');
  // Diese drei legen andere Skripte erst später an
  const fetchLate = () => {
    const wx = hero.querySelector('.mz-hero-wx');
    const check = document.getElementById('mz-open-precheck');
    const brief = document.getElementById('mz-briefing-bar');
    if (wx && wx.parentElement !== side) side.prepend(wx);
    if (check && check.parentElement !== side) { side.append(check); check.title = check.textContent.trim(); check.setAttribute('aria-label', check.title); }
    if (brief && brief.parentElement !== foot) foot.append(brief);
  };
  fetchLate();
  new MutationObserver(fetchLate).observe(hero, { childList: true, subtree: true });

  // „Einstellungen“ und „Werkzeuge“ sitzen mit im Kopf, die Zeile mit dem Namen darüber entfällt
  const dockTools = () => {
    const bar = document.querySelector('body > .dash-tools');
    if (!bar) return false;
    const menu = document.createElement('div');
    menu.className = 'nh-tools';
    const cfg = bar.querySelector('.dash-tool-cfg');
    if (cfg) { // am Handy ist nur Platz für einen Knopf, dort steht „Einstellungen“ im Menü
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dash-tool more is-cfg';
      b.title = en ? 'Settings' : 'Einstellungen';
      b.append(cfg.querySelector('svg').cloneNode(true));
      b.addEventListener('click', () => cfg.click());
      menu.append(b);
    }
    menu.append(...bar.querySelectorAll('.dash-tool.more'));
    bar.append(menu);
    side.append(bar);
    document.body.classList.add('nh-notop');
    document.addEventListener('pointerdown', e => { if (!bar.contains(e.target)) bar.classList.remove('open'); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') bar.classList.remove('open'); });
    return true;
  };
  if (!dockTools()) {
    const wait = new MutationObserver(() => { if (dockTools()) wait.disconnect(); });
    wait.observe(document.body, { childList: true });
  }
})();
