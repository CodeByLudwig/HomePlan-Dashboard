// Sicherheitsseite: Haus als Grafik mit Bewegung, Fenstern und Sonne, darunter Melder mit Tagesverlauf und Rollläden als Fenster.
// Ersetzt nur die Darstellung. Geschaltet wird über die vorhandenen Knöpfe und Regler von js/dashboard.js.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const clock = ms => new Date(ms).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const dash = () => window.MZ_DASH;
  const devs = () => Object.values(dash()?.state?.devices || {}).filter(d => d?.capabilitiesObj);
  const val = (d, c) => d.capabilitiesObj[c]?.value;
  const plain = s => String(s || '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-zäöü]/g, '');
  let zones = null;
  const loadZones = () => { if (zones || !dash()?.state?.token) return; zones = {}; dash().restApi('/api/manager/zones/zone').then(z => { zones = Object.fromEntries((Array.isArray(z) ? z : Object.values(z || {})).map(x => [x.id, x.name])); key = miniKey = ''; tick(); }).catch(() => { zones = null; }); };
  const place = d => zones?.[d.zone] || d.zoneName || d.name || '';
  const sideOf = d => (/ (links|rechts|left|right)\b/i.exec(d.name || '')?.[1] || '').toLowerCase();
  const MOVE = ['alarm_motion', 'alarm_presence', 'alarm_contact'];
  const kindOf = d => MOVE.find(c => d.capabilitiesObj[c]);
  const sensors = () => devs().filter(kindOf).sort((a, b) => place(a).localeCompare(place(b), loc));
  const blinds = () => devs().filter(d => d.capabilitiesObj.windowcoverings_set).sort((a, b) => place(a).localeCompare(place(b), loc) || a.name.localeCompare(b.name, loc));
  const real = () => Boolean(document.querySelector('.hero.sec-armed'));
  let want = null; // gewünschter Zustand, bis der Homey ihn bestätigt
  let wantAt = 0;
  let sameAt = 0;
  const armed = () => want ?? real();
  const HOT = { alarm_motion: t('Bewegung', 'Motion'), alarm_presence: t('Jemand da', 'Someone there'), alarm_contact: t('Offen', 'Open') };
  const CALM = { alarm_motion: t('Ruhig', 'Quiet'), alarm_presence: t('Niemand da', 'Nobody there'), alarm_contact: t('Zu', 'Closed') };

  // ── Himmelsrichtungen ───────────────────────────────────────────────────
  // Richtung, in die ein Fenster zeigt (0 = Norden, 90 = Osten), aus der Lage im 3D-Haus
  const plan3d = () => (typeof ROOMS !== 'undefined' && ROOMS.length ? ROOMS : Object.values(window.HOMEPLAN_LOCAL?.presets || {}).find(p => Array.isArray(p.rooms))?.rooms) || [];
  const homeyId = id => { try { return (typeof parseMappingTarget === 'function' && parseMappingTarget(deviceMapping[id])?.rawId) || ''; } catch { return ''; } };
  // Vor dem ersten Öffnen des 3D-Hauses ist die Zuordnung noch nicht geladen, dann zählen Raum und Seite im Namen
  const byName = (w, room) => { const l = blinds().filter(d => plain(place(d)) === plain(room)); return (l.length === 1 ? l[0] : l.find(d => sideOf(d) && sideOf(d) === sideOf(w)))?.id || ''; };
  const windows3d = () => plan3d().flatMap(r => (r.devices || []).filter(d => d.type === 'blinds' && Array.isArray(d.windowPos)).map(d => ({ room: r.id, id: homeyId(d.id) || byName(d, r.name), x: d.windowPos[0], z: d.windowPos[1], dx: d.windowPos[0] - d.pos[0], dz: d.windowPos[1] - d.pos[2] })));
  const facing = w => {
    const a = Math.abs(w.dx) >= Math.abs(w.dz) ? [Math.sign(w.dx), 0] : [0, Math.sign(w.dz)];
    return ((Math.atan2(-a[0], a[1]) * 180 / Math.PI - (window.HomePlanSky?.north || 0) + 180) % 360 + 360) % 360;
  };
  const sunNow = () => { const s = window.HomePlanSky?.sun(Date.now()); return s && { alt: s.alt * 180 / Math.PI, az: (s.az * 180 / Math.PI + 180 + 360) % 360 }; };
  const shines = dir => { const s = sunNow(); return Boolean(s && s.alt > 8 && Math.cos(s.alt * Math.PI / 180) * Math.cos((s.az - dir) * Math.PI / 180) > 0.2); };

  // ── Haus als Grafik ─────────────────────────────────────────────────────
  const rooms = () => {
    const c = window.currentHouseConfig;
    if (c?.mode === 'custom' && Array.isArray(c.rooms)) return c.rooms.map(r => ({ name: String(r.name || ''), x: (r.x1 + r.x2) / 2, z: (r.z1 + r.z2) / 2, w: Math.abs(r.x2 - r.x1), d: Math.abs(r.z2 - r.z1) }));
    return (window.HOMEPLAN_LOCAL?.smartConfig?.heatmapRooms || []).map(r => ({ ...r, name: String(r.name || r.id) }));
  };
  const H = 0.34; // Höhe der Bodenplatten
  const WALL = 1.15;
  const iso = (x, z, y = 0) => [(x - z) * 0.866, (x + z) * 0.5 - y];
  const path = p => `M${p.map(q => q.map(n => n.toFixed(2)).join(' ')).join('L')}Z`;
  // Schutzkuppel: Halbkugel über dem ganzen Haus, unten durch den Bodenrand begrenzt
  const dome = ([x, y, w, h]) => { const cx = x + w / 2; const cy = y + h * 0.6; const rx = w * 0.5; return `M${(cx - rx).toFixed(2)} ${cy.toFixed(2)}A${rx.toFixed(2)} ${(h * 0.6).toFixed(2)} 0 0 1 ${(cx + rx).toFixed(2)} ${cy.toFixed(2)}A${rx.toFixed(2)} ${(h * 0.39).toFixed(2)} 0 0 1 ${(cx - rx).toFixed(2)} ${cy.toFixed(2)}Z`; };
  // look(Raum) liefert { cls, mark }: Klasse für die Farbe und was in der Raummitte steht
  const dot = (cx, cy) => `<ellipse class="gh-eye" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx=".14" ry=".09"/>`;
  const waves = (cx, cy) => `<g transform="translate(${cx.toFixed(2)} ${cy.toFixed(2)}) scale(1 .577)"><circle class="gh-wave" r=".9"/><circle class="gh-wave is-2" r=".9"/><circle class="gh-dot" r=".17"/></g>`;
  const sameRoom = (name, r) => { const [a, b] = [plain(name), plain(r.name)]; return Boolean(a && b && (b.startsWith(a) || a.startsWith(b))); };
  const house = () => {
    const at = r => sensors().filter(d => sameRoom(place(d), r));
    return draw(r => { const l = at(r); return l.some(d => val(d, kindOf(d)) === true) ? { cls: 'is-hot', mark: waves } : l.length ? { cls: 'is-watch', mark: dot } : {}; });
  };
  const noAttrs = () => '';
  const draw = (look, windows = true, attrs = noAttrs) => {
    const list = rooms();
    if (list.length < 2) return '';
    const pts = [];
    const body = [...list].sort((a, b) => a.x + a.z - b.x - b.z).map((r, n) => {
      const [x1, x2, z1, z2] = [r.x - r.w / 2, r.x + r.w / 2, r.z - r.d / 2, r.z + r.d / 2];
      const top = [iso(x1, z1, H), iso(x2, z1, H), iso(x2, z2, H), iso(x1, z2, H)];
      const front = [iso(x1, z2, H), iso(x2, z2, H), iso(x2, z2), iso(x1, z2)];
      const side = [iso(x2, z1, H), iso(x2, z2, H), iso(x2, z2), iso(x2, z1)];
      pts.push(...top, ...front, ...side);
      // Wände aus Glas: hinten etwas dichter, vorne fast durchsichtig
      const wall = (a, b, c) => `<path class="gh-w${c}" d="${path([iso(...a, H), iso(...b, H), iso(...b, H + WALL), iso(...a, H + WALL)])}"/>`;
      const back = wall([x1, z1], [x2, z1], '') + wall([x1, z1], [x1, z2], '');
      const near = wall([x1, z2], [x2, z2], ' is-near') + wall([x2, z1], [x2, z2], ' is-near');
      pts.push(iso(x1, z1, H + WALL));
      const [cx, cy] = iso(r.x, r.z, H);
      const { cls = '', style = '', mark } = look(r) || {};
      return `<g class="gh-room ${cls}" style="--i:${n};${style}"${attrs(r)}><path class="gh-f" d="${path(front)}"/><path class="gh-s" d="${path(side)}"/><path class="gh-t" d="${path(top)}"/>${back}${mark && r.w * r.d > 5 ? mark(cx, cy) : ''}${near}</g>`;
    }).join('');
    // Fenster stehen als Scheiben auf der Außenkante, der Rollladen hängt als dunkle Fläche davor
    const all = blinds();
    const glass = !windows ? '' : windows3d().map(w => {
      const d = all.find(b => b.id === w.id);
      const open = d ? Number(val(d, 'windowcoverings_set') ?? 1) : 1;
      const along = Math.abs(w.dx) >= Math.abs(w.dz) ? [0, 0.62] : [0.62, 0];
      const quad = (lo, hi) => [iso(w.x - along[0], w.z - along[1], H + lo), iso(w.x + along[0], w.z + along[1], H + lo), iso(w.x + along[0], w.z + along[1], H + hi), iso(w.x - along[0], w.z - along[1], H + hi)];
      pts.push(...quad(0, WALL));
      return `<path class="gh-glass${shines(facing(w)) ? ' is-sun' : ''}" d="${path(quad(0.18, 1))}"/>${open < 0.97 ? `<path class="gh-blind" d="${path(quad(1 - 0.82 * (1 - open), 1))}"/>` : ''}`;
    }).join('');
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const box = [Math.min(...xs) - 0.3, Math.min(...ys) - 0.3, Math.max(...xs) - Math.min(...xs) + 0.6, Math.max(...ys) - Math.min(...ys) + 0.6].map((n, i) => n + [-0.5, -0.9, 1, 1.3][i]);
    return `<svg class="gh" viewBox="${box.map(n => n.toFixed(2)).join(' ')}"${attrs === noAttrs ? ' aria-hidden="true"' : ''}><defs><radialGradient id="gh-dg" cy=".75" r=".8"><stop offset=".55" stop-color="#4ade80" stop-opacity="0"/><stop offset="1" stop-color="#7dffc0" stop-opacity=".34"/></radialGradient></defs>${body}${glass}<path class="gh-dome" d="${dome(box)}"/></svg>`;
  };

  // ── Tagesverlauf der Melder ─────────────────────────────────────────────
  let past = null;
  let pastAt = 0;
  let job = null;
  const DAY = 864e5;
  const loadPast = () => {
    if (job || Date.now() - pastAt < 300000 || !window.HomePlanHistory) return;
    job = window.HomePlanHistory.load(1, MOVE, false).then(h => { past = h; pastAt = Date.now(); key = ''; paint(); }).catch(() => { pastAt = Date.now() - 240000; }).finally(() => { job = null; });
  };
  const spans = d => {
    if (!past) return null;
    const k = `${d.id}:${kindOf(d)}`;
    const out = [];
    let on = past.at(k, past.from) === true ? past.from : 0;
    past.changes(k).forEach(e => { if (e.v === true) on ||= e.t; else if (on) { out.push([on, e.t]); on = 0; } });
    if (on) out.push([on, past.to]);
    return out;
  };
  const day = d => {
    const l = spans(d);
    if (!l) return `<div class="gs-day"><span class="sk"></span></div>`;
    const x = T => (T - past.from) / DAY * 100;
    // Erste volle Stunde für die Beschriftung, dann alle sechs Stunden
    const marks = [];
    for (let T = new Date(past.from).setMinutes(0, 0, 0) + 36e5; T < past.to; T += 36e5) if (new Date(T).getHours() % 6 === 0) marks.push(T);
    return `<div class="gs-day" role="img" aria-label="${t(`${l.length} Mal in den letzten 24 Stunden`, `${l.length} times in the last 24 hours`)}"><svg viewBox="0 0 100 10" preserveAspectRatio="none">${marks.map(T => `<path class="gs-grid" d="M${x(T).toFixed(2)} 0V10"/>`).join('')}${l.map(([a, b]) => `<rect x="${x(a).toFixed(2)}" y="1" width="${Math.max(0.5, x(b) - x(a)).toFixed(2)}" height="8" rx=".3"/>`).join('')}</svg><p>${marks.map(T => `<span style="left:${x(T).toFixed(1)}%">${new Date(T).getHours()}</span>`).join('')}</p></div>`;
  };
  const ago = T => { const m = Math.round((Date.now() - T) / 60000); return m < 1 ? t('gerade eben', 'just now') : m < 60 ? t(`vor ${m} Min.`, `${m} min ago`) : t(`um ${clock(T)}`, `at ${clock(T)}`); };
  const ring = v => (Number.isFinite(v) ? `<span class="gs-bat${v < 20 ? ' is-low' : ''}" title="${t('Batterie', 'Battery')}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><circle class="gs-lvl" cx="12" cy="12" r="9.5" pathLength="100" stroke-dasharray="${Math.max(2, v)} 100"/></svg>${Math.round(v)}<small>%</small></span>` : '');

  // ── Seite ───────────────────────────────────────────────────────────────
  const page = document.createElement('div');
  page.className = 'card wide n-guard';
  page.innerHTML = '<div class="gd-top"></div><div class="gd-modes" role="group"></div><div class="gd-sens"></div><div class="gd-blinds"></div><div class="gd-heat"></div>';
  const part = c => page.querySelector(c);
  const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const SHIELD = '<path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z"/>';
  let key = '';
  const view = () => document.querySelector('.dash-main .view[data-view="v4"]');

  // Knöpfe aus der eigenen Einrichtung übernehmen: Schutz an/aus und die Abläufe daneben
  const modes = () => {
    const seen = new Set();
    return [...view().querySelectorAll('.card:not(.n-guard) [data-flowrun]')].filter(b => !page.contains(b) && !b.matches('.sec-on, .sec-off') && !seen.has(b.dataset.flowrun) && seen.add(b.dataset.flowrun));
  };
  const drawModes = () => {
    const l = modes();
    const k = l.map(b => b.dataset.flowrun).join();
    if (part('.gd-modes').dataset.k === k) return markModes();
    part('.gd-modes').dataset.k = k;
    part('.gd-modes').hidden = !l.length;
    part('.gd-modes').innerHTML = l.map(b => {
      return `<button type="button" data-flowrun="${esc(b.dataset.flowrun)}">${b.querySelector('svg')?.outerHTML || ''}<span>${esc(b.textContent.trim())}</span></button>`;
    }).join('');
    l.forEach(b => learn(b.dataset.flowrun));
    return markModes();
  };
  // Welcher Ablauf steht für welchen Zustand? Das sagt die Anwesenheits-Karte im Flow selbst.
  const STATE = { set_home: 'home', set_away: 'away', set_asleep: 'asleep' };
  const means = new Map(); // Flow → { kind, user }
  const learn = async ref => {
    if (means.has(ref) || !dash()?.state?.token) return;
    means.set(ref, null);
    const id = ref.slice(ref.indexOf(':') + 1);
    try {
      const f = await dash().restApi(`/api/manager/flow/${/^advanced:/.test(ref) ? 'advancedflow' : 'flow'}/${id}`);
      const a = [...(f.actions || []), ...Object.values(f.cards || {})].find(x => STATE[String(x.id || '').split(':').pop()] && /:presence:/.test(x.id));
      if (a) { means.set(ref, { kind: STATE[a.id.split(':').pop()], user: a.args?.user?.id }); markModes(); }
    } catch { means.delete(ref); }
  };
  const stateOf = id => { const u = people().find(x => x.id === id) || people()[0]; return !u ? '' : u.present === false ? 'away' : u.asleep ? 'asleep' : 'home'; };
  let pick = null; // gerade getippt: { ref, at }, gilt bis der Homey es bestätigt
  const markModes = () => part('.gd-modes').querySelectorAll('button').forEach(b => {
    const m = means.get(b.dataset.flowrun);
    if (!m) return;
    const on = pick ? pick.ref === b.dataset.flowrun : stateOf(m.user) === m.kind;
    b.classList.toggle('on', on);
    b.classList.toggle('is-busy', Boolean(pick && on));
    b.setAttribute('aria-pressed', String(on));
  });
  // Mithören statt selbst schalten: den Ablauf startet js/dashboard.js
  part('.gd-modes').addEventListener('click', e => {
    const ref = e.target.closest('button')?.dataset.flowrun;
    const m = means.get(ref);
    if (!m) return;
    const mine = pick = { ref, at: Date.now() };
    markModes();
    const again = setInterval(() => {
      const ok = stateOf(m.user) === m.kind;
      if (pick === mine && !ok && Date.now() - mine.at < 9000) return;
      clearInterval(again);
      if (pick !== mine) return;
      pick = null;
      markModes();
      if (!ok) window.showToast?.(t('Der Homey hat den Zustand nicht gewechselt', 'Homey did not change the state'));
    }, 300);
  });
  const people = () => Object.values(dash()?.state?.users || {}).filter(u => u && u.enabled !== false && u.name);

  // ── Kopf mit Haus, Aussage und Schieber (groß auf der Sicherheitsseite, klein auf der Startseite) ──
  const drawTop = (el, s) => {
    const on = armed();
    const hot = s.filter(d => val(d, kindOf(d)) === true);
    const cut = s.filter(d => val(d, 'alarm_tamper') === true);
    const low = s.filter(d => Number(val(d, 'measure_battery') ?? 100) < 20);
    const gone = s.filter(d => d.available === false);
    const alarm = on && hot.length;
    const names = l => [...new Set(l.map(place))].join(', ');
    const head = cut.length ? t('Melder wurde geöffnet', 'Sensor was opened') : alarm ? t('Bewegung im Haus', 'Motion in the house') : on ? t('Dein Zuhause ist geschützt', 'Your home is protected') : hot.length ? t(`Bewegung: ${names(hot)}`, `Motion: ${names(hot)}`) : t('Alles ruhig', 'All quiet');
    const notes = [cut.length ? names(cut) : alarm ? names(hot) : on ? t('Alle Melder ruhig', 'All sensors quiet') : t('Schutz ist aus', 'Protection is off'),
      ...(gone.length ? [t(`${names(gone)} antwortet nicht`, `${names(gone)} not responding`)] : []),
      ...(low.length ? [t(`Batterie schwach: ${names(low)}`, `Battery low: ${names(low)}`)] : []),
      ...people().map(u => `${u.name.split(' ')[0]} ${u.present === false ? t('ist unterwegs', 'is away') : u.asleep ? t('schläft', 'is asleep') : t('ist daheim', 'is home')}`)];
    if (!el.firstChild) el.innerHTML = `<div class="gd-house"></div><div class="gd-txt" role="status"><b></b><span></span></div>${refs().on && refs().off ? `<button type="button" class="gx" role="switch"><span class="gx-say"></span><i>${icon(`${SHIELD}<path class="gx-tick" pathLength="1" d="M9 12l2.2 2.2L15.2 10"/>`)}</i></button>` : ''}`;
    el.querySelector('.gd-house').innerHTML = house();
    el.querySelector('.gd-txt b').textContent = head;
    el.querySelector('.gd-txt span').textContent = notes.join(' · ');
    // Beim Umschalten laufen die Räume nacheinander an, danach steht das Bild still
    if (el.dataset.on && el.dataset.on !== String(on)) { el.classList.add('is-sweep'); clearTimeout(el.sweep); el.sweep = setTimeout(() => el.classList.remove('is-sweep'), 2200); }
    el.dataset.on = String(on);
    el.classList.toggle('is-armed', on);
    el.classList.toggle('is-alarm', Boolean(alarm || cut.length));
    el.classList.toggle('is-none', !loaded());
    drawSwitch(el.querySelector('.gx'));
  };

  // ── Schieber: antippen oder ziehen ──────────────────────────────────────
  const refs = () => ({ on: document.querySelector('.view .card .sec-on[data-flowrun]')?.dataset.flowrun, off: document.querySelector('.view .card .sec-off[data-flowrun]')?.dataset.flowrun });
  const loaded = () => Boolean(document.querySelector('.view .card :is(.sec-on, .sec-off).on'));
  const drawSwitch = b => {
    if (!b) return;
    const v = armed();
    b.setAttribute('aria-checked', String(v));
    b.setAttribute('aria-label', t('Schutz', 'Protection'));
    b.classList.toggle('is-busy', want !== null);
    b.querySelector('.gx-say').textContent = want === null ? (v ? t('Schutz ist an', 'Armed') : t('Schutz einschalten', 'Arm')) : v ? t('Wird scharf…', 'Arming…') : t('Wird ausgeschaltet…', 'Disarming…');
  };
  const flip = v => {
    const r = refs();
    if (want !== null || v === armed() || !r.on || !r.off) return;
    want = v;
    wantAt = Date.now();
    navigator.vibrate?.(v ? [18, 40, 28] : 18);
    dash().triggerFlow(v ? r.on : r.off);
    sameAt = 0;
    key = miniKey = '';
    tick();
    // Erst wenn der Homey den neuen Stand eine Weile meldet, gilt er. Kurz danach kommt oft noch der alte.
    const again = setInterval(() => {
      if (want === real()) sameAt ||= Date.now(); else sameAt = 0;
      const late = Date.now() - wantAt > 9000;
      if (!late && !(sameAt && Date.now() - sameAt > 1500)) return;
      clearInterval(again);
      if (late && want !== real()) window.showToast?.(t('Der Homey hat nicht umgeschaltet', 'Homey did not switch'));
      want = null;
      key = miniKey = '';
      tick();
    }, 250);
  };
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest?.('.gx');
    if (!b || e.button) return;
    drag = { b, x: e.clientX, from: b.getAttribute('aria-checked') === 'true' ? 1 : 0, way: b.clientWidth - b.querySelector('i').offsetWidth - 8, at: null };
    b.setPointerCapture(e.pointerId);
  });
  document.addEventListener('pointermove', e => {
    if (!drag || Math.abs(e.clientX - drag.x) < 6 && drag.at === null) return;
    drag.at = Math.max(0, Math.min(1, drag.from + (e.clientX - drag.x) / drag.way));
    drag.b.classList.add('is-drag');
    drag.b.style.setProperty('--x', drag.at);
  });
  const drop = ok => {
    if (!drag) return;
    const { b, at } = drag;
    drag = null;
    b.classList.remove('is-drag');
    b.style.removeProperty('--x');
    if (at !== null) { b.dataset.skip = '1'; setTimeout(() => delete b.dataset.skip, 50); if (ok) flip(at > 0.5); }
  };
  document.addEventListener('pointerup', () => drop(true));
  document.addEventListener('pointercancel', () => drop(false));
  document.addEventListener('click', e => {
    const b = e.target.closest?.('.gx');
    if (b) { e.stopPropagation(); if (!b.dataset.skip) flip(b.getAttribute('aria-checked') !== 'true'); return; }
    if (e.target.closest?.('.gd-mini')) document.querySelector('.nav button[data-view="v4"]')?.click();
  });

  // Startseite: die Karte mit den Knöpfen für den Schutz zeigt nur noch das Haus und den Schieber
  const mini = document.createElement('div');
  mini.className = 'gd-top gd-mini';
  let miniKey = '';
  const paintMini = () => {
    const v = document.querySelector('.dash-main .view[data-view="v0"]');
    if (!v?.classList.contains('active')) return;
    const card = v.querySelector('.grid > .card:has(.sec-on):has(.sec-off)');
    const s = sensors();
    if (!card || !s.length) return;
    loadZones();
    const k = JSON.stringify([s.map(d => [val(d, kindOf(d)), val(d, 'alarm_tamper'), d.available, Number(val(d, 'measure_battery') ?? 100) < 20]), blinds().map(d => val(d, 'windowcoverings_set')), armed(), loaded(), want, people().map(u => [u.present, u.asleep]), Boolean(zones), Math.floor(Date.now() / 300000)]);
    if (mini.parentElement !== card) { card.append(mini); card.classList.add('has-mini'); } else if (k === miniKey) return;
    miniKey = k;
    drawTop(mini, s);
  };

  function paint() {
    const v = view();
    const grid = v?.querySelector('.grid');
    if (!grid || document.hidden || !v.classList.contains('active')) return;
    const s = sensors();
    const b = blinds();
    if (!s.length && !b.length) { page.remove(); v.classList.remove('has-guard'); return; }
    if (page.parentElement !== grid) grid.prepend(page);
    v.classList.add('has-guard');
    document.getElementById('mz-activity-card')?.classList.add('wide');
    drawModes();
    loadPast();
    loadZones();
    const hot = s.filter(d => val(d, kindOf(d)) === true);
    const cut = s.filter(d => val(d, 'alarm_tamper') === true);
    const on = armed();
    const sig = JSON.stringify([s.map(d => [d.id, val(d, kindOf(d)), val(d, 'measure_battery'), val(d, 'alarm_tamper'), d.available]), b.map(d => [d.id, val(d, 'windowcoverings_set')]), on, loaded(), want, pastAt, people().map(u => [u.name, u.present, u.asleep]), Math.floor(Date.now() / 60000), typeof ROOMS === 'undefined', Boolean(zones), heat]);
    if (sig === key) return;
    key = sig;

    drawTop(part('.gd-top'), s);
    page.classList.toggle('is-armed', on);
    page.classList.toggle('is-alarm', Boolean(on && hot.length || cut.length));

    part('.gd-sens').hidden = !s.length;
    part('.gd-sens').innerHTML = s.map(d => {
      const k = kindOf(d);
      const now = val(d, k) === true;
      const last = spans(d)?.at(-1);
      const state = d.available === false ? t('Keine Verbindung', 'No connection') : val(d, 'alarm_tamper') === true ? t('Gehäuse offen', 'Case open') : now ? HOT[k] : CALM[k];
      return `<article class="${now ? 'is-hot' : ''}${d.available === false || val(d, 'alarm_tamper') === true ? ' is-bad' : ''}"><header><i></i><div><b>${esc(place(d))}</b><small>${state}${!now && last ? ` · ${t('zuletzt', 'last')} ${ago(last[1])}` : ''}</small></div>${ring(Number(val(d, 'measure_battery') ?? NaN))}</header>${day(d)}</article>`;
    }).join('');

    // Beim Ziehen am Regler nicht neu zeichnen
    if (!part('.gd-blinds').contains(document.activeElement) || !document.activeElement.matches(':active')) drawBlinds(b);
    drawHeat(b);
  }

  // ── Rollläden als Fenster ───────────────────────────────────────────────
  const pane = open => { const h = 40 * (1 - open); return `<svg class="gb-win" viewBox="0 0 60 52" aria-hidden="true"><defs><clipPath id="gb-c"><rect x="6" y="6" width="48" height="40" rx="2"/></clipPath></defs><rect class="gb-sky" x="6" y="6" width="48" height="40" rx="2"/><g clip-path="url(#gb-c)"><path class="gb-hill" d="M6 38q12-9 24-3t24-4v15H6z"/><circle class="gb-sun" cx="43" cy="17" r="5"/><path class="gb-bar" d="M30 6v40"/><g class="gb-slats" style="transform:translateY(${(h - 40).toFixed(1)}px)"><rect x="6" y="6" width="48" height="40"/><path d="M6 11h48M6 16h48M6 21h48M6 26h48M6 31h48M6 36h48M6 41h48M6 45.5h48"/></g></g><rect class="gb-frame" x="5" y="5" width="50" height="42" rx="3"/></svg>`; };
  const drawBlinds = l => {
    const box = part('.gd-blinds');
    box.hidden = !l.length;
    const ids = l.map(d => d.id).join();
    const k = `${ids}|${l.map(place).join()}`;
    const dirs = new Map(windows3d().map(w => [w.id, facing(w)]));
    if (box.dataset.k !== k) {
      box.dataset.k = k;
      const macro = (v, n) => `<button type="button" data-all="${v}">${n}</button>`;
      box.innerHTML = `<div class="gd-head"><b>${t('Rollläden', 'Blinds')}</b><span></span>${macro(1, t('Alle auf', 'All open'))}${macro(0, t('Alle zu', 'All closed'))}</div><div class="gb-list">${l.map(d => `<label data-b="${esc(d.id)}">${pane(1)}<b>${esc(place(d))}</b><small></small><input type="range" class="slider" data-device="${esc(d.id)}" data-cap="windowcoverings_set" data-scale="0.01" data-unit="%" min="0" max="100" aria-label="${esc(`${d.name} (${place(d)})`)}"></label>`).join('')}</div>`;
    }
    l.forEach(d => {
      const el = box.querySelector(`[data-b="${CSS.escape(d.id)}"]`);
      const open = Math.max(0, Math.min(1, Number(val(d, 'windowcoverings_set') ?? 1)));
      show(el, open);
      el.classList.toggle('is-sun', shines(heat?.fenster?.[d.id] ?? dirs.get(d.id) ?? NaN));
      if (el.querySelector('input') !== document.activeElement) el.querySelector('input').value = Math.round(open * 100);
      el.dataset.side = sideOf(d) ? `${sideOf(d)} · ` : '';
      label(el, open);
    });
  };
  const label = (el, open) => { el.querySelector('small').textContent = `${el.dataset.side || ''}${open > 0.97 ? t('offen', 'open') : open < 0.03 ? t('zu', 'closed') : t(`${Math.round(open * 100)} % offen`, `${Math.round(open * 100)}% open`)}`; };
  const show = (el, open) => { el.querySelector('.gb-slats').style.transform = `translateY(${(-40 * open).toFixed(1)}px)`; };
  page.addEventListener('click', e => { const b = e.target.closest('[data-all]'); if (b) blinds().forEach(d => dash().setCap(d.id, 'windowcoverings_set', Number(b.dataset.all))); });
  page.addEventListener('input', e => { if (e.target.matches('.gb-list input')) { const el = e.target.closest('label'); show(el, e.target.value / 100); label(el, e.target.value / 100); } });

  // ── Hitzeschutz (rechnet der Astro-Sammler, es schaltet der Homey) ──────
  const hub = window.HOMEPLAN_LOCAL?.astro?.sammler;
  const base = !hub ? '' : location.protocol === 'https:' ? `${location.origin}/astro` : String(hub).replace(/\/+$/, '');
  let heat = null;
  let heatAt = 0;
  let homeyAt = 0;
  let down = [];
  const DIRNAMES = t('Norden,Nordosten,Osten,Südosten,Süden,Südwesten,Westen,Nordwesten', 'north,northeast,east,southeast,south,southwest,west,northwest').split(',');
  const take = r => { heat = r.hitze; homeyAt = (r.homey || 0) * 1000; down = r.unten || []; key = ''; paint(); };
  const talk = async body => {
    const r = await fetch(`${base}/wache`, { signal: AbortSignal.timeout(8000), cache: 'no-store', ...(body ? { method: 'POST', headers: { 'X-HomePlan': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw new Error('off');
    return r.json();
  };
  const ask = () => { if (!base || Date.now() - heatAt < 60000) return; heatAt = Date.now(); talk().then(take).catch(() => {}); };
  const fillDirs = () => ({ ...Object.fromEntries(windows3d().filter(w => w.id).map(w => [w.id, Math.round(facing(w))])), ...(heat?.fenster || {}) });
  const save = async h => { try { take(await talk({ hitze: h })); } catch { window.showToast?.(t('Der Sammler antwortet nicht', 'The collector is not responding')); key = ''; heatKey = ''; paint(); } };
  let heatKey = '';
  const drawHeat = l => {
    const box = part('.gd-heat');
    box.hidden = !heat || !l.length;
    if (box.hidden) return;
    const dirs = fillDirs();
    const late = heat.an && Date.now() - homeyAt > 600000;
    const text = late ? t('Der Homey meldet sich gerade nicht', 'Homey is not reporting right now') : !heat.an ? t('Lässt an heißen Tagen nur die Rollläden herunter, auf die gerade die Sonne scheint', 'On hot days lowers only the blinds the sun is shining on') : down.length ? t(`Gerade unten: ${l.filter(d => down.includes(d.id)).map(d => place(d)).join(', ')}`, `Lowered now: ${l.filter(d => down.includes(d.id)).map(d => place(d)).join(', ')}`) : t(`Aktiv an Tagen ab ${heat.grad} Grad`, `Active on days above ${heat.grad} degrees`);
    const k = JSON.stringify([heat, dirs, text, l.map(d => d.id)]);
    if (k === heatKey || box.contains(document.activeElement) && document.activeElement.matches('select')) return;
    heatKey = k;
    const open = box.querySelector('details')?.open;
    box.innerHTML = `<label class="gh-main"><i>${icon('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>')}</i><span><b>${t('Hitzeschutz', 'Heat protection')}</b><small>${esc(text)}</small></span><input type="checkbox" role="switch"${heat.an ? ' checked' : ''}></label>${heat.an ? `<details${open ? ' open' : ''}><summary>${t('Einstellen', 'Adjust')}</summary><div><label>${t('Ab', 'From')}<select data-h="grad">${[22, 24, 26, 28, 30].map(g => `<option value="${g}"${g === heat.grad ? ' selected' : ''}>${g} °C</option>`).join('')}</select></label>${l.map(d => `<label>${esc(`${place(d)} ${sideOf(d)}`.trim())}<select data-w="${esc(d.id)}">${dirs[d.id] === undefined ? '<option value="" selected>–</option>' : ''}${DIRNAMES.map((n, i) => `<option value="${i * 45}"${dirs[d.id] !== undefined && Math.round(dirs[d.id] / 45) % 8 === i ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div></details>` : ''}`;
  };
  page.addEventListener('change', e => {
    const x = e.target;
    if (x.matches('.gh-main input')) save({ an: x.checked, fenster: fillDirs() });
    else if (x.dataset.h) { x.blur(); save({ grad: Number(x.value) }); }
    else if (x.dataset.w && x.value !== '') { x.blur(); save({ fenster: { ...fillDirs(), [x.dataset.w]: Number(x.value) } }); }
  });

  // Wer kommt oder geht, meldet der Homey hier nicht von selbst
  let usersAt = Date.now();
  const askUsers = () => { if (Date.now() - usersAt < 20000 || !dash()?.state?.token) return; usersAt = Date.now(); dash().restApi('/api/manager/users/user/').then(u => { if (u) dash().state.users = u; }).catch(() => {}); };
  const tick = () => { if (document.hidden) return; if (document.body.dataset.tab === 'v4') { ask(); askUsers(); paint(); } else paintMini(); };
  setInterval(tick, 1500);
  new MutationObserver(() => { key = ''; miniKey = ''; tick(); }).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  document.addEventListener('visibilitychange', tick);
  window.HomePlanGuard = { facing, windows3d, draw, waves, sameRoom, place, loadZones };
  tick();
})();
