// „Räume“, „Energie & Charts“ und „Medien & System“ im Stil der Sicherheitsseite: oben das Haus als Grafik, darunter schlanke Leisten.
// Ersetzt nur die Darstellung. Die alten Karten bleiben versteckt im DOM, weil js/dashboard.js dort weiter die Werte einträgt.
(() => {
  const G = window.HomePlanGuard;
  if (document.documentElement.dataset.ui !== 'neu' || !G) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const num = (v, d = 0) => Number(v).toLocaleString(loc, { maximumFractionDigits: d });
  const dash = () => window.MZ_DASH;
  const devs = () => Object.values(dash()?.state?.devices || {}).filter(d => d?.capabilitiesObj);
  const val = (d, c) => d?.capabilitiesObj?.[c]?.value;
  const view = v => document.querySelector(`.dash-main .view[data-view="${v}"]`);
  const block = (cls, html) => { const e = document.createElement('div'); e.className = `card wide ${cls}`; e.innerHTML = html; return e; };
  const once = (el, html) => { if (el.dataset.h === html) return false; el.dataset.h = html; el.innerHTML = html; return true; };
  const watt = w => num(w, w > 0 && w < 10 ? 1 : 0);

  // Räume im Haus antippen, auch mit der Tastatur
  const onPick = (el, fn) => {
    const run = e => {
      const g = e.target.closest('[data-pick]');
      if (!g || (e.type === 'keydown' && !['Enter', ' '].includes(e.key))) return;
      e.preventDefault();
      fn(g.dataset.pick);
    };
    el.addEventListener('click', run);
    el.addEventListener('keydown', run);
  };
  const redraw = (el, html) => {
    const at = el.contains(document.activeElement) ? document.activeElement.dataset.pick : '';
    if (once(el, html) && at) [...el.querySelectorAll('[data-pick]')].find(g => g.dataset.pick === at)?.focus();
  };

  // ── Räume: das Haus als Lichtschalter ───────────────────────────────────
  const lights = block('n-rooms', `<div class="gd-top gp-top"><div class="gd-house"></div><div class="gd-txt" role="status"><b></b><span></span></div><button type="button" class="gp-pick gp-dark" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v9M6.300 7.200a8 8 0 1 0 11.400 0"/></svg><span>${t('Alle Lichter aus', 'All lights off')}</span></button></div>`.replace(/\.(\d)00/g, '.$1'));
  const lampRooms = () => [...(view('v1')?.querySelectorAll('.rm2') || [])].map(el => {
    const all = dash()?.state?.devices || {};
    const lamps = [...el.querySelectorAll('.rm-lamp[data-device]')].map(b => all[b.dataset.device]).filter(Boolean);
    return { el, name: el.querySelector('.room-open')?.dataset.name || '', lamps, on: lamps.filter(d => val(d, 'onoff') === true), temp: el.querySelector('.rm-t [data-live]')?.textContent.trim() || '' };
  }).filter(r => r.name && r.lamps.length);
  // Farbe der hellsten Farblampe, sonst warmes Licht
  const glow = r => {
    const l = r.on.filter(d => val(d, 'light_hue') != null && val(d, 'light_mode') !== 'temperature').sort((a, b) => (val(b, 'dim') ?? 1) - (val(a, 'dim') ?? 1))[0];
    const color = l ? `hsl(${Math.round(val(l, 'light_hue') * 360)} 85% ${Math.round(92 - 34 * (val(l, 'light_saturation') ?? 1))}%)` : '#ffc861';
    return `--lc:${color};--k:${Math.round(45 + 55 * Math.max(...r.on.map(d => Number(val(d, 'dim') ?? 1))))}%`;
  };
  const flip = (r, on) => r.el.querySelector(on ? '.rm-on' : '.rm-off')?.click();
  onPick(lights.querySelector('.gd-house'), name => { const r = lampRooms().find(x => x.name === name); if (r) { flip(r, !r.on.length); paintRooms(); } });
  lights.querySelector('.gp-dark').addEventListener('click', () => { lampRooms().filter(r => r.on.length).forEach(r => flip(r, false)); paintRooms(); });
  const paintRooms = () => {
    const v = view('v1');
    const grid = v?.querySelector('.grid');
    const list = lampRooms();
    if (!grid || !list.length) return;
    const of = q => list.find(r => G.sameRoom(r.name, q));
    const html = G.draw(q => {
      const r = of(q);
      const text = (x, y) => `<text class="gp-w" x="${x.toFixed(2)}" y="${(y + (r.temp ? -0.06 : 0.16)).toFixed(2)}">${esc(r.name)}</text>${r.temp ? `<text class="gp-w is-sub" x="${x.toFixed(2)}" y="${(y + 0.58).toFixed(2)}">${esc(r.temp)}</text>` : ''}`;
      return !r ? {} : { cls: `is-pick${r.on.length ? ' is-lit' : ''}`, style: r.on.length ? glow(r) : '', mark: text };
    }, true, q => { const r = of(q); return r ? ` data-pick="${esc(r.name)}" role="button" tabindex="0" aria-pressed="${Boolean(r.on.length)}" aria-label="${esc(t(`Licht ${r.name}`, `Light ${r.name}`))}"` : ''; });
    if (!html) return;
    if (lights.parentElement !== grid) grid.prepend(lights);
    redraw(lights.querySelector('.gd-house'), html);
    const lit = list.filter(r => r.on.length);
    const n = lit.reduce((a, r) => a + r.on.length, 0);
    once(lights.querySelector('.gd-txt b'), n ? t(`${n} ${n === 1 ? 'Licht' : 'Lichter'} an`, `${n} ${n === 1 ? 'light' : 'lights'} on`) : t('Alle Lichter aus', 'All lights off'));
    once(lights.querySelector('.gd-txt span'), n ? esc(lit.map(r => r.name).join(', ')) : t('Tippe auf einen Raum, um Licht zu machen', 'Tap a room to turn on its lights'));
    lights.querySelector('.gp-dark').disabled = !n;
    lights.classList.toggle('is-lit', Boolean(n));
  };

  // ── Energie ─────────────────────────────────────────────────────────────
  // Farben wie im Diagramm „Verbraucher nach Raum“ darunter
  const COL = ['var(--info)', 'var(--ok)', 'var(--warn)', 'var(--bad)', '#a78bfa', '#22d3ee'];
  const energy = block('n-power', '<div class="gd-top gp-top"><div class="gd-house"></div><div class="gd-txt" role="status"><b class="gp-num"></b><span></span></div></div><div class="gd-sens gp-rooms"></div>');
  const usage = () => {
    const all = dash()?.state?.devices || {};
    const own = window.HOMEPLAN_LOCAL?.smartConfig?.energyRooms;
    const list = own?.length ? own : Object.entries(devs().filter(d => d.capabilitiesObj.measure_power).reduce((o, d) => { (o[G.place(d)] ||= []).push(d.id); return o; }, {})).map(([name, ids]) => ({ name, ids }));
    return list.map(r => { const l = r.ids.map(id => all[id]).filter(Boolean); return { name: r.name, n: l.length, on: l.filter(d => Number(val(d, 'measure_power') || 0) > 0.3).length, w: l.reduce((a, d) => a + (Number(val(d, 'measure_power')) || 0), 0) }; });
  };
  const paintEnergy = () => {
    const v = view('v2');
    const grid = v?.querySelector('.grid');
    const list = usage();
    if (!grid || !list.length) return;
    G.loadZones();
    if (energy.parentElement !== grid) grid.prepend(energy);
    v.classList.add('has-power');
    // Der Zeitraum steht schon auf den Knöpfen daneben
    v.querySelectorAll('.k-history h2 > span:first-child').forEach(e => { if (/\s*\(24 ?h\)$/.test(e.textContent)) e.textContent = e.textContent.replace(/\s*\(24 ?h\)$/, ''); });
    const total = list.reduce((a, r) => a + r.w, 0);
    const day = v.querySelector('.td-kwh .td-v')?.textContent.trim().replace(/(\d)\s*([a-zA-Z])/, '$1 $2');
    const on = list.reduce((a, r) => a + r.on, 0);
    const n = list.reduce((a, r) => a + r.n, 0);
    // Je mehr Strom, desto wärmer leuchtet der Raum
    const top = Math.max(40, ...list.map(r => r.w));
    once(energy.querySelector('.gd-house'), G.draw(q => {
      const r = list.find(x => G.sameRoom(x.name, q));
      if (!r) return {};
      const k = r.w > 0.3 ? 0.25 + 0.75 * Math.sqrt(r.w / top) : 0;
      return { cls: k ? 'is-power' : 'is-watch', style: k ? `--k:${Math.round(k * 100)}%` : '', mark: (x, y) => (r.w > 0.3 ? `<text class="gp-w" x="${x.toFixed(2)}" y="${(y + 0.16).toFixed(2)}">${watt(r.w)} W</text>` : '') };
    }));
    once(energy.querySelector('.gp-num'), `${watt(total)}<small>W</small>`);
    once(energy.querySelector('.gd-txt span'), [t('gerade', 'right now'), day && t(`${esc(day)} heute`, `${esc(day)} today`), t(`${on} von ${n} an`, `${on} of ${n} on`)].filter(Boolean).join(' · '));
    once(energy.querySelector('.gp-rooms'), list.map((r, i) => `<article class="${r.on ? 'is-live' : ''}" style="--c:${COL[i % COL.length]}"><header><i></i><div><b>${esc(r.name)}</b><small>${r.on ? t(`${r.on} von ${r.n} an`, `${r.on} of ${r.n} on`) : t('Alles aus', 'All off')}</small></div><strong>${watt(r.w)}<small>W</small></strong></header><div class="gp-bar"><i style="width:${total > 0.3 ? (r.w / total * 100).toFixed(1) : 0}%"></i></div></article>`).join(''));
  };

  // ── Medien ──────────────────────────────────────────────────────────────
  const media = block('n-media', `<div class="gd-top gp-top"><div class="gd-house"></div><div class="gp-now"><img class="gp-cover" alt="" hidden><div class="gd-txt" role="status"><b></b><span></span></div></div><button type="button" class="gp-pick"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/></svg><span>${t('Musik aussuchen', 'Choose music')}</span></button></div><div class="gd-modes gp-flows" role="group"></div>`.replace(/\.500/g, '.5'));
  media.querySelector('.gp-pick').addEventListener('click', () => window.openMusic?.());
  // Schmale Karte, füllt eine Spalte neben Fernseher und Lautsprechern
  // Tacho: farbige Bereiche außen, dicker Bogen für den Wert (Viertel unten offen)
  const DIAL = { cpu: [0, 100, 50, 80], temp: [30, 90, 65, 78] };
  const arc = (cls, a, b, r) => `<circle class="${cls}" cx="50" cy="50" r="${r}" pathLength="400" stroke-dasharray="${((b - a) * 300).toFixed(1)} 400" stroke-dashoffset="${(-a * 300).toFixed(1)}"/>`;
  const dial = (k, n) => { const [lo, hi, w, b] = DIAL[k]; const x = v => (v - lo) / (hi - lo); return `<div class="gd-dial" data-s="${k}"><svg viewBox="0 0 100 88" aria-hidden="true"><g transform="rotate(135 50 50)">${arc('z-ok', 0, x(w) - 0.012, 46)}${arc('z-warn', x(w) + 0.012, x(b) - 0.012, 46)}${arc('z-bad', x(b) + 0.012, 1, 46)}${arc('z-track', 0, 1, 38)}${arc('gs-lvl', 0, 0, 38)}</g></svg><b>–</b><small>${n}</small></div>`; };
  const box = block('n-system', `<div class="gd-head"><b>Homey</b><span></span><small></small></div><div class="gp-sys">${dial('cpu', t('Prozessor', 'Processor'))}${dial('temp', t('Temperatur', 'Temperature'))}</div><div class="gp-mem"><p><span>${t('Arbeitsspeicher', 'Memory')}</span><b></b></p><div class="gp-bar"><i></i></div><p><span>${t('Läuft seit', 'Running for')}</span><b class="gp-up">–</b></p></div>`);
  box.classList.remove('wide');
  const cardOf = id => view('v3').querySelector(`.k-media:has([data-device="${CSS.escape(id)}"])`);
  const paintMedia = () => {
    const v = view('v3');
    const grid = v?.querySelector('.grid');
    if (!grid || !dash()?.state?.token) return;
    G.loadZones();
    const all = devs();
    const boxes = all.filter(d => 'speaker_playing' in d.capabilitiesObj && d.available !== false && val(d, 'speaker_track') && cardOf(d.id));
    const live = boxes.filter(d => val(d, 'speaker_playing') === true);
    const tv = all.find(d => (d.virtualClass || d.class) === 'tv' && val(d, 'onoff') === true);
    if (!boxes.length && !all.some(d => d.class === 'tv')) return;
    if (media.parentElement !== grid) { grid.prepend(media); grid.append(box); }
    v.classList.add('has-media');
    const main = live[0] || (tv ? null : boxes[0]);
    const top = media.querySelector('.gd-top');
    const card = main && cardOf(main.id);
    const art = card?.querySelector('.mz-media-art');
    const img = media.querySelector('.gp-cover');
    const src = art && art.getAttribute('src') && art.style.display !== 'none' ? art.src : '';
    if (src && img.src !== src) img.src = src;
    img.hidden = !src;
    top.classList.toggle('is-playing', Boolean(live.length));
    top.style.setProperty('--art', live.length && card?.dataset.artRgb ? card.dataset.artRgb : '96, 72, 200');
    const names = d => [val(d, 'speaker_artist'), G.place(d)].filter(Boolean).join(' · ');
    once(media.querySelector('.gd-txt b'), esc(live.length ? val(main, 'speaker_track') : tv ? t('Der Fernseher läuft', 'The TV is on') : t('Gerade ist es still', 'It is quiet right now')));
    once(media.querySelector('.gd-txt span'), esc(live.length ? names(main) + (live.length > 1 ? t(` und ${live.length - 1} weiterer`, ` and ${live.length - 1} more`) : '') : tv ? G.place(tv) : main ? t(`Zuletzt: ${[val(main, 'speaker_track'), val(main, 'speaker_artist')].filter(Boolean).join(' von ')}`, `Last: ${[val(main, 'speaker_track'), val(main, 'speaker_artist')].filter(Boolean).join(' by ')}`) : ''));
    const inRoom = (l, q) => l.some(d => G.sameRoom(G.place(d), q));
    once(media.querySelector('.gd-house'), G.draw(q => (inRoom(live, q) ? { cls: 'is-music', mark: G.waves } : tv && G.sameRoom(G.place(tv), q) ? { cls: 'is-tv', mark: G.waves } : inRoom(boxes, q) ? { cls: 'is-watch' } : {})));

    const flows = [...v.querySelectorAll('.mz-quick-flows [data-flowrun]')];
    media.querySelector('.gp-flows').hidden = !flows.length;
    once(media.querySelector('.gp-flows'), flows.map(b => `<button type="button" data-flowrun="${esc(b.dataset.flowrun)}">${b.querySelector('svg')?.outerHTML || ''}<span>${esc(b.textContent.trim())}</span></button>`).join(''));
    paintSystem();
    paintVacuum(v);
  };

  const paintSystem = () => {
    const get = k => dash()?.resolveKey?.(`__system:${k}`);
    for (const [k, [lo, hi, warn, bad]] of Object.entries(DIAL)) {
      const n = get(k);
      const v = n == null ? lo : Number(n);
      const el = box.querySelector(`[data-s="${k}"]`);
      el.className = `gd-dial${v >= bad ? ' is-bad' : v >= warn ? ' is-warn' : ''}`;
      el.querySelector('b').textContent = n == null ? '–' : k === 'cpu' ? `${num(v)}%` : `${num(v, 1)}°C`;
      el.querySelector('.gs-lvl').setAttribute('stroke-dasharray', `${(Math.max(0.015, Math.min(1, (v - lo) / (hi - lo))) * 300).toFixed(1)} 400`);
    }
    const mem = get('mem');
    const free = get('memFree');
    box.querySelector('.gp-up').textContent = get('uptime') || '–';
    box.querySelector('.gp-mem b').textContent = mem == null ? '–' : `${num(mem)}%${free == null ? '' : ` · ${num(free / 1024, 1)} GB ${t('frei', 'free')}`}`;
    box.querySelector('.gp-mem i').style.width = `${Number(mem) || 0}%`;
    box.querySelector('.gd-head small').textContent = get('version') || '';
  };

  // ── Saugroboter: Raum im Grundriss antippen, dann starten ───────────────
  let picked = null; // im Grundriss gewählter Raum, gilt zehn Minuten
  const paintVacuum = v => {
    const card = v.querySelector('.k-vacuum');
    const sel = card?.querySelector('select[data-vac-cap="clean_room_pick"]');
    if (!sel) return;
    let map = card.querySelector('.gv');
    if (!map) {
      map = document.createElement('div');
      map.className = 'gv';
      card.querySelector('.vac-room').before(map);
      onPick(map, id => { picked = { id, at: Date.now() }; paintVacuum(v); });
      // Kurz vor dem Start noch einmal setzen: neue Werte vom Homey stellen die Liste sonst zurück
      card.querySelector('[data-vac-room-go]')?.addEventListener('click', () => { if (picked) sel.value = picked.id; }, true);
    }
    if (picked && Date.now() - picked.at > 6e5) picked = null;
    if (picked && sel.value !== picked.id) sel.value = picked.id;
    const opts = [...sel.options];
    const of = q => opts.find(o => G.sameRoom(o.textContent, q));
    const busy = devs().some(d => val(d, 'is_cleaning') === true);
    const html = G.draw(q => { const o = of(q); return !o ? {} : { cls: `is-pick${o.value === sel.value ? ' is-on' : ''}`, mark: busy && o.value === sel.value ? G.waves : (x, y) => `<text class="gp-w" x="${x.toFixed(2)}" y="${(y + 0.13).toFixed(2)}">${esc(o.textContent)}</text>` }; }, false,
      q => { const o = of(q); return o ? ` data-pick="${esc(o.value)}" role="button" tabindex="0" aria-pressed="${o.value === sel.value}" aria-label="${esc(o.textContent)}"` : ''; });
    card.classList.toggle('has-map', Boolean(html));
    redraw(map, html);
    const go = card.querySelector('[data-vac-room-go]');
    const name = sel.selectedOptions[0]?.textContent || '';
    const text = html && name ? t(`${name} saugen`, `Clean ${name}`) : t('Raum saugen', 'Clean room');
    if (go && go.textContent !== text) go.textContent = text;
  };

  const tick = () => {
    if (document.hidden) return;
    const tab = document.body.dataset.tab;
    try { if (tab === 'v1') paintRooms(); else if (tab === 'v2') paintEnergy(); else if (tab === 'v3') paintMedia(); } catch (e) { console.error('Seite:', e); }
  };
  setInterval(tick, 1500);
  // Beim Schalten soll das Haus sofort mitgehen
  setInterval(() => { if (!document.hidden && document.body.dataset.tab === 'v1') tick(); }, 300);
  new MutationObserver(tick).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  document.addEventListener('visibilitychange', tick);
  tick();
})();
