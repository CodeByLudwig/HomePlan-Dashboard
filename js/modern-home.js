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
  // In der schmalen Musikzeile reicht der Name des Geräts
  grid.querySelectorAll('.k-media > h2 > span:first-child').forEach(n => { n.textContent = n.textContent.replace(/^\s*Läuft gerade:\s*/i, ''); });
  const KEY = 'hp-home-zu';
  let shut;
  try { shut = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { shut = new Set(); }
  const GROUPS = [
    ['astro', 'Astro', '.n-astrobox'],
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
  // Manche Karten kommen erst später dazu (Astro), auch sie beobachten
  const seen = new WeakSet();
  const watch = () => {
    grid.querySelectorAll(':scope > .card').forEach(c => { if (!seen.has(c)) { seen.add(c); new MutationObserver(check).observe(c, { attributes: true, attributeFilter: ['style', 'hidden'] }); } });
    check();
  };
  watch();
  new MutationObserver(watch).observe(grid, { childList: true });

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
    if (/rolladen/.test(value.dataset.live)) b.classList.add('is-blinds'); // „100 %“ allein sagt nicht, ob offen oder zu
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
  const motion = stats.querySelector('.s2[data-count*="alarm_motion"] .s2-t');
  if (motion) motion.textContent = en ? 'Motion' : 'Bewegung';
  // „Gerade aktiv“ hat keine eigene Zeile mehr (die Liste bleibt versteckt): Räume mit Licht, laufende Musik und der Sauger stehen in den Feldern
  const lampTile = stats.querySelector('.s2[data-count$="|onoff|1"][data-goto="Räume"]');
  const mediaTile = stats.querySelector('.s2[data-goto^="Medien"]');
  const names = new Map([lampTile, mediaTile].filter(Boolean).map(b => [b, b.querySelector('.s2-t').textContent]));
  const say = (b, label, value) => {
    if (!b) return;
    const head = b.querySelector('.s2-t');
    const text = !label ? names.get(b) : b === lampTile ? label : `${names.get(b)} · ${label}`; // bei Licht reichen Symbol und Räume
    if (head.textContent !== text) head.textContent = text;
    let now = b.querySelector('.s2-now');
    if (!now) { now = document.createElement('span'); now.className = 's2-now'; b.querySelector('.s2-txt').append(now); }
    if (now.textContent !== value) now.textContent = value;
    b.classList.toggle('has-now', Boolean(value));
    b.title = value || label ? [text, value].filter(Boolean).join(': ') : '';
  };
  const robot = document.createElement('button');
  robot.type = 'button';
  robot.className = 's2 is-robot has-now';
  robot.dataset.goto = 'Medien & System';
  robot.innerHTML = `<span class="s2-ico"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="2.500"/><path d="M7.500 7.500h9"/></svg></span><span class="s2-txt"><span class="s2-t">${en ? 'Vacuum' : 'Sauger'}</span><span class="s2-now">${en ? 'Cleaning' : 'Saugt'}</span></span>`;
  const tell = () => {
    const on = [...doing.querySelectorAll('.active-item')].filter(i => i.style.display !== 'none').map(i => ({
      key: i.dataset.showIf || '', name: i.querySelector('.ai-name')?.textContent.trim() || '', val: i.querySelector('.ai-val')?.textContent.trim() || ''
    }));
    const lamps = lampTile?.dataset.count || '';
    const lit = on.filter(o => lamps.includes(o.key.split(':')[0]));
    say(lampTile, [...new Set(lit.map(o => (/\(([^)]+)\)/.exec(o.name) || [])[1]).filter(Boolean))].join(', '), '');
    const clean = on.some(o => o.key.includes(':is_cleaning'));
    const media = on.filter(o => !lit.includes(o) && !o.key.includes(':is_cleaning'));
    const track = media.length === 1 && /[^\s–-]/.test(media[0].val) && !/^(an|on)$/i.test(media[0].val) ? media[0].val : '';
    say(mediaTile, track ? media[0].name : '', track || media.map(o => o.name).join(', '));
    if (clean !== robot.isConnected) { if (clean) stats.append(robot); else robot.remove(); stats.style.setProperty('--n', stats.children.length); }
  };
  if (doing) {
    tell();
    new MutationObserver(tell).observe(doing, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  }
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
