// Zielplaner: Was lohnt sich heute Nacht für genau dieses Teleskop, diese Filter und diesen Standort?
// Gerechnet wird in js/modern-stars.js (rank). Ausrüstung in local/custom.js:
//   astro = { focal: 750, sensor: [23.5, 15.7], filters: [{ name: 'Mein Filter', kind: 'dual' }] }
//   kind: 'dual' = eng, nur Leuchtnebel · 'tri' = breiter, auch Galaxien · 'none' = ohne Filter oder reiner Farbfilter
(() => {
  const S = window.HomePlanStars;
  const sky = window.HomePlanSky;
  if (document.documentElement.dataset.ui !== 'neu' || !S || !sky) return;
  const cfg = window.HOMEPLAN_LOCAL?.astro || {};
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const clock = T => new Date(T).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', timeZone: window.HOMEPLAN_ZONE });
  const num = (v, d = 1) => v.toLocaleString(loc, { maximumFractionDigits: d });
  const day = 864e5;
  const base = !cfg.sammler ? '' : location.protocol === 'https:' ? `${location.origin}/astro` : String(cfg.sammler).replace(/\/+$/, '');
  const KEY = 'hp_astro_sicht';
  const KINDS = { em: t('Leuchtnebel', 'Emission nebula'), ref: t('Blauer Nebel', 'Reflection nebula'), gal: t('Galaxie', 'Galaxy'), cl: t('Sternhaufen', 'Star cluster') };
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');

  try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) S.sight = v; } catch { /* Vorgabe gilt */ }
  let done = [];
  let asked = 0;
  const fetchPlan = async () => {
    if (!base || Date.now() - asked < 120000) return;
    asked = Date.now();
    try {
      const r = await fetch(`${base}/plan`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!r.ok) return;
      const d = await r.json();
      done = d.gesammelt || [];
      if (d.sicht) S.sight = d.sicht;
    } catch { /* ohne Sammler geht es auch */ }
  };
  const got = o => done.filter(d => { const n = norm(d.ziel); return n === norm(o.id) || n.startsWith(`${norm(o.id)}panel`) || n === norm(o.name); }).reduce((a, d) => a + (d.sekunden || 0), 0) / 3600;

  // ── Wetter der nächsten acht Nächte ─────────────────────────────────────
  // Drei unabhängige Wettermodelle. Es gilt der mittlere Wert, und sind sie sich einig, ist die Vorhersage sicherer
  const NIGHTS = 8;
  const MODELS = ['icon_seamless', 'ecmwf_ifs025', 'gfs_seamless'];
  const CLEAR = 40;
  let fc = null;
  let fcAt = 0;
  let fcJob = null;
  const forecast = () => {
    if (fc && Date.now() - fcAt < 1800000) return Promise.resolve();
    return (fcJob ||= (async () => {
      const { lat, lon } = sky.coords();
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=cloud_cover,precipitation,wind_gusts_10m,temperature_2m,dew_point_2m&models=${MODELS.join(',')}&forecast_days=${NIGHTS + 1}&timeformat=unixtime`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('Wetter');
      fc = (await r.json()).hourly;
      fcAt = Date.now();
    })().finally(() => { fcJob = null; }));
  };
  const median = l => { const s = l.filter(v => Number.isFinite(v)).sort((x, y) => x - y); return !s.length ? null : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
  const model = (key, T) => { const i = fc ? Math.round((T / 1000 - fc.time[0]) / 3600) : -1; return MODELS.map(m => fc?.[`${key}_${m}`]?.[i] ?? null); };
  const wxAt = (T, n) => {
    const s = sky.at(T);
    if (!n && s) return s; // heute gilt dieselbe Vorhersage wie bei der Astro-Ampel
    const cloud = median(model('cloud_cover', T));
    return cloud === null ? null : { cloud, rain: median(model('precipitation', T)) || 0, gust: median(model('wind_gusts_10m', T)), temp: median(model('temperature_2m', T)), dew: median(model('dew_point_2m', T)) };
  };
  const nightAt = n => { const f = S.night(Date.now()); return (f.from + f.to) / 2 + n * day; };
  const outlook = async () => {
    await Promise.all([sky.weather().catch(() => {}), forecast().catch(() => {})]);
    const now = Date.now();
    const STEP = 1200000;
    return Array.from({ length: NIGHTS }, (_, n) => {
      const { from, to } = S.night(n ? nightAt(n) : now);
      const all = [];
      for (let T = from; T <= to; T += STEP) if (n || T + STEP > now) all.push({ T, sun: sky.sun(T).alt * 180 / Math.PI });
      const deep = [-18, -12, -8].find(d => all.filter(s => s.sun < d).length >= 6) ?? -6;
      const dark = all.filter(s => s.sun < deep).map(s => ({ ...s, w: wxAt(s.T, n) }));
      const known = dark.some(s => s.w);
      let run = [];
      let best = [];
      dark.forEach(s => { if (s.w && s.w.cloud <= CLEAR && s.w.rain < 0.1) { run.push(s); if (run.length > best.length) best = run; } else run = []; });
      const hours = best.length / 3;
      const gust = Math.max(0, ...(best.length ? best : dark).map(s => s.w?.gust || 0));
      const votes = MODELS.map((_, i) => dark.map(s => model('cloud_cover', s.T)[i]).filter(v => v !== null)).filter(l => l.length);
      const agree = votes.filter(l => l.filter(c => c <= CLEAR).length >= Math.min(6, l.length * 0.6)).length;
      const long = hours >= Math.min(3, dark.length / 3 * 0.7) && hours >= 1;
      const m = S.moon((from + to) / 2);
      const seen = dark.filter(s => s.w);
      return { n, from, to, known, hours, cloud: seen.length ? Math.round(seen.reduce((q, s) => q + s.w.cloud, 0) / seen.length) : null, gust, agree, models: votes.length, moon: Math.round(m.lit * 100), phase: { lit: m.lit, more: S.moon((from + to) / 2 + day).lit > m.lit }, level: !known ? '' : long && gust < 50 ? 'good' : hours >= 1.5 ? 'ok' : 'bad',
        start: best[0]?.T, end: best.length ? best.at(-1).T + STEP : null, build: best.length ? Math.max(best[0].T - 3600000, from - 1800000, now) : null };
    });
  };
  const dayName = (o, long) => (o.n ? new Date(o.from).toLocaleDateString(loc, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric' }).replace('.,', '') : t('Heute', 'Tonight'));
  const sure = o => (o.n > 4 ? t('Noch weit weg, das kann sich ändern.', 'Still far off, this can change.') : o.models < 2 ? '' : o.agree === o.models ? t(`Alle ${o.models} Wettermodelle sagen klar.`, `All ${o.models} weather models say clear.`) : o.agree ? t(`${o.agree} von ${o.models} Wettermodellen ${o.agree === 1 ? 'sagt' : 'sagen'} klar.`, `${o.agree} of ${o.models} weather models say clear.`) : t('Alle Wettermodelle sagen bewölkt.', 'All weather models say cloudy.'));
  const when = o => t(`Klar von ${clock(o.start)} bis ${clock(o.end)}, Mond ${o.moon} %`, `Clear from ${clock(o.start)} to ${clock(o.end)}, moon ${o.moon}%`);
  // Die nächste gute Nacht, sonst die am wenigsten schlechte
  const nextNight = l => {
    const good = l.find(o => o.level === 'good');
    if (good) return { o: good, title: `${t('Aufbauen lohnt sich', 'Worth setting up')}: ${good.n ? dayName(good, true) : t('heute Nacht', 'tonight')}`, text: when(good) };
    const ok = l.filter(o => o.level === 'ok').sort((x, y) => y.hours - x.hours)[0];
    if (ok) return { o: ok, title: `${t('Am ehesten', 'Best chance')}: ${ok.n ? dayName(ok, true) : t('heute Nacht', 'tonight')}`, text: when(ok) };
    const seen = l.filter(o => o.known);
    if (!seen.length) return { o: null, title: t('Keine Wettervorhersage', 'No weather forecast'), text: t('Der Wetterdienst antwortet gerade nicht.', 'The weather service is not responding.') };
    const hope = seen.filter(o => o.agree).sort((x, y) => y.agree - x.agree || x.cloud - y.cloud)[0];
    return { o: null, at: hope?.n, title: t('Vorerst keine klare Nacht', 'No clear night for now'), text: hope ? t(`Kleine Chance ${hope.n ? `am ${dayName(hope, true)}` : 'heute Nacht'}: ${hope.agree} von ${hope.models} Wettermodellen ${hope.agree === 1 ? 'sagt' : 'sagen'} klar.`, `Small chance ${hope.n ? `on ${dayName(hope, true)}` : 'tonight'}: ${hope.agree} of ${hope.models} weather models say clear.`) : t(`Die nächsten ${seen.length} Nächte sind zu bewölkt.`, `The next ${seen.length} nights are too cloudy.`) };
  };
  // ── Himmel als Bild: Sterne, Mond in seiner echten Phase, Wolken steigen von unten bis zur Bedeckung ──
  const { rand, bank, course } = S.clouds;
  // through: nur der helle Teil, schwach über den Wolken, damit der Mond immer durchscheint
  const lune = (x, y, R, m, through) => {
    const k = m.lit;
    return `<g transform="translate(${x} ${y}) rotate(-18)${m.more ? '' : ' scale(-1 1)'}"${through ? ' opacity=".5"' : ''}>${through ? '' : `<circle r="${R}" fill="#26335f"/>`}<path d="M0 ${-R}A${R} ${R} 0 0 1 0 ${R}A${(R * Math.abs(1 - 2 * k)).toFixed(1)} ${R} 0 0 ${k < 0.5 ? 0 : 1} 0 ${-R}" fill="#fff3cf"/></g>`;
  };
  const dots = (n, w, h, rnd, big = 1) => `<g fill="#fff">${Array.from({ length: n }, () => `<circle cx="${(rnd() * w).toFixed(1)}" cy="${(rnd() * h).toFixed(1)}" r="${((0.45 + rnd() ** 4 * 0.9) * big).toFixed(1)}" opacity="${(0.4 + rnd() * 0.6).toFixed(2)}"/>`).join('')}</g>`;
  const disc = o => {
    if (o.cloud === null) return '<span class="pl-sky is-none"></span>';
    const rnd = rand(11 + o.n * 7);
    const c = o.cloud / 100;
    const y = 70 - c * 66;
    return `<span class="pl-sky is-${o.level}"><svg viewBox="0 0 64 64">${dots(16, 64, 64, rnd)}${lune(32, 29, 14, o.phase)}${c < 0.04 ? '' : bank(() => y - 3, 64, 64, 25, rnd, '#53608c', 0.5) + bank(() => y + 9, 64, 64, 21, rnd, '#5f6c98', 0.72) + lune(32, 29, 14, o.phase, true)}</svg></span>`;
  };
  // Die gewählte Nacht als Bild: Dämmerung, Wolken, Bahn des Mondes und des besten Ziels. Der Finger wählt die Uhrzeit
  const DUSK = [[90, [226, 142, 92]], [0, [203, 112, 92]], [-4, [118, 74, 122]], [-8, [50, 58, 122]], [-13, [22, 32, 78]], [-18, [8, 12, 32]], [-90, [8, 12, 32]]];
  const tint = alt => {
    const i = DUSK.findIndex((d, q) => q && alt >= d[0]);
    const [[h1, c1], [h0, c0]] = [DUSK[i - 1], DUSK[i]];
    const k = (alt - h0) / (h1 - h0 || 1);
    return `rgb(${c0.map((v, q) => Math.round(v + (c1[q] - v) * k)).join(' ')})`;
  };
  const DEG = 180 / Math.PI;
  const pano = (p, n, w, o) => {
    const h = 200;
    const { from, to } = p.rep;
    const all = p.rep.all;
    const pts = all.map(s => ({ T: s.T, c: wxAt(s.T, n)?.cloud ?? null })).filter(s => s.c !== null);
    const at = pts.length > 5 ? course(pts, from, to, w) : null;
    const X = T => (T - from) / (to - from) * w;
    const Y = alt => h - 6 - Math.max(-4, alt) / 90 * (h - 32);
    const top = x => h + 14 - at(x) * (h - 24);
    const rnd = rand(29 + n);
    const track = f => { let up = false; return all.map(s => { const alt = f(s.T) * DEG; if (alt < 0) { up = false; return ''; } const d = `${up ? 'L' : 'M'}${X(s.T).toFixed(1)} ${Y(alt).toFixed(1)}`; up = true; return d; }).join(''); };
    const best = o && all.map(s => ({ T: s.T, alt: S.place(o.ra, o.dec, s.T).alt * DEG })).reduce((q, s) => (s.alt > q.alt ? s : q));
    const hrs = Array.from({ length: 5 }, (_, i) => from + (to - from) * i / 4);
    const html = `<figure class="pl-pano"><div><svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="pl-dusk">${all.map(s => `<stop offset="${((s.T - from) / (to - from)).toFixed(3)}" stop-color="${tint(s.sun)}"/>`).join('')}</linearGradient></defs><rect width="${w}" height="${h}" fill="url(#pl-dusk)"/>
      <g transform="translate(${w * 0.12} 0) scale(.76 1)">${dots(Math.round(w / 7), w, h, rnd)}</g>${at ? bank(x => top(x) - 5, w, h, 46, rnd, '#53608c', 0.42) + bank(x => top(x) + 10, w, h, 36, rnd, '#5f6c98', 0.6) : ''}
      <path class="is-moon" d="${track(T => S.moon(T).alt)}"/>${o ? `<path class="is-aim" d="${track(T => S.place(o.ra, o.dec, T).alt)}"/><text x="${Math.max(70, Math.min(w - 70, X(best.T))).toFixed(0)}" y="${(Y(best.alt) - 12).toFixed(0)}" text-anchor="middle">${esc(o.name)}</text>` : ''}
      <line class="is-time" y1="0" y2="${h}"/><g class="pl-moon"></g><circle class="pl-aim" r="6"/></svg><input type="range" min="0" max="1000" step="1" aria-label="${t('Uhrzeit in der Nacht', 'Time of night')}"></div><figcaption>${hrs.map(T => `<span>${clock(T)}</span>`).join('')}</figcaption><p class="pl-read"></p></figure>`;
    const wire = box => {
      const input = box.querySelector('input');
      const line = box.querySelector('.is-time');
      const disc = box.querySelector('.pl-moon');
      const dot = box.querySelector('.pl-aim');
      const mid = S.moon((from + to) / 2);
      disc.innerHTML = lune(0, 0, 15, { lit: mid.lit, more: S.moon((from + to) / 2 + day).lit > mid.lit });
      const show = () => {
        const T = from + (to - from) * input.value / 1000;
        const x = X(T);
        const moon = S.moon(T);
        const m = moon.alt * DEG;
        const cover = at ? Math.round(Math.max(0, Math.min(1, at(x))) * 100) : null;
        const aimed = o && S.place(o.ra, o.dec, T);
        const alt = o ? aimed.alt * DEG : -1;
        const gap = o ? Math.round(Math.acos(Math.max(-1, Math.min(1, Math.sin(aimed.alt) * Math.sin(moon.alt) + Math.cos(aimed.alt) * Math.cos(moon.alt) * Math.cos(aimed.az - moon.az)))) * DEG) : 0;
        const sun = sky.sun(T).alt * DEG;
        line.setAttribute('x1', x); line.setAttribute('x2', x);
        disc.setAttribute('transform', `translate(${x.toFixed(1)} ${Y(m).toFixed(1)})`);
        disc.style.opacity = m < 0 ? 0 : at && Y(m) > top(x) ? 0.62 : 1;
        dot.setAttribute('cx', x); dot.setAttribute('cy', Y(alt)); dot.style.opacity = alt < 0 ? 0 : 1;
        const say = [cover === null ? '' : t(`${cover} % Wolken`, `${cover}% cloud`), sun > -12 ? t('noch zu hell', 'still too bright') : '', o ? (alt < 0 ? t(`${o.name} noch nicht zu sehen`, `${o.name} not visible`) : t(`${o.name} ${Math.round(alt)}° hoch`, `${o.name} ${Math.round(alt)}° up`)) : '', m < 0 ? t('kein Mond', 'no moon') : t(`Mond ${Math.round(m)}° hoch`, `moon ${Math.round(m)}° up`) + (alt < 0 ? '' : t(`, ${gap}° vom Ziel entfernt`, `, ${gap}° from the target`))].filter(Boolean);
        box.querySelector('.pl-read').innerHTML = `<b>${clock(T)}</b>${say.map(s => `<span>${esc(s)}</span>`).join('')}`;
        input.setAttribute('aria-valuetext', `${clock(T)}, ${say.join(', ')}`);
      };
      const keep = () => { spot = from + (to - from) * input.value / 1000; show(); };
      const go = e => { const b = input.getBoundingClientRect(); input.value = Math.round(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * 1000); keep(); };
      input.addEventListener('input', keep);
      input.addEventListener('pointerdown', go);
      input.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) go(e); });
      const now = Date.now();
      const T0 = spot ?? (!n && now > from && now < to ? now : o ? o.at : (from + to) / 2);
      input.value = Math.round((T0 - from) / (to - from) * 1000);
      show();
    };
    return { html, wire };
  };
  // Acht Nächte zum Antippen. Die mit der besten Aussicht ist breiter und sagt gleich, was dort zu erwarten ist
  const pitch = (l, x) => {
    const o = x.o || l.find(n => n.n === x.at);
    if (!o) return { top: -1, head: x.title, text: x.text };
    const name = o.n ? new Date(o.from).toLocaleDateString(loc, { weekday: 'long' }) : t('Heute Nacht', 'Tonight');
    if (x.o) return { top: o.n, head: `${name}: ${o.level === 'good' ? t('Aufbauen lohnt sich', 'worth setting up') : t('am ehesten klar', 'best chance')}`, text: when(o) };
    return { top: o.n, head: `${name}: ${t('kleine Chance', 'small chance')}`, text: t(`${o.agree} von ${o.models} Wettermodellen ${o.agree === 1 ? 'sagt' : 'sagen'} klar, sonst bewölkt`, `${o.agree} of ${o.models} weather models say clear, otherwise cloudy`) };
  };
  const bars = (l, say) => l.map(o => {
    const dark = !o.known ? t('offen', 'open') : o.hours >= 0.9 ? `${num(o.hours, 0)} h<i> ${t('klar', 'clear')}</i>` : `${o.cloud} %<i> ${t('Wolken', 'cloud')}</i>`;
    return `<button type="button" class="${o.n === say.top ? 'is-top' : ''}" data-at="${o.n}">${disc(o)}<span class="na-day"><em>${o.n ? new Date(o.from).toLocaleDateString(loc, { weekday: 'short' }).replace('.', '') : t('Heute', 'Now')}</em><small>${dark}</small></span>${o.n === say.top ? `<span class="na-msg"><b>${say.head}</b><small>${say.text}</small></span>` : ''}</button>`;
  }).join('');

  // Eine Nacht auswerten. Gibt es genug klare Stunden, zählen nur die, sonst die ganze dunkle Zeit
  const plan = async (which = 0) => {
    await Promise.all([sky.weather().catch(() => {}), forecast().catch(() => {}), fetchPlan()]);
    const rep = S.report(which ? S.night(nightAt(which)).from + 1200000 : Date.now());
    if (which) rep.dark = rep.dark.map(s => { const w = wxAt(s.T, which); return { ...s, cloud: !w ? null : w.rain >= 0.1 ? 100 : w.cloud }; });
    const known = rep.dark.filter(s => s.cloud !== null);
    const clear = known.filter(s => s.cloud <= CLEAR);
    const good = clear.length >= 6; // ab zwei klaren Stunden
    const slots = good ? clear : rep.dark;
    const list = S.rank(slots);
    const wx = slots.map(s => wxAt(s.T, which)).filter(Boolean);
    const gust = Math.max(0, ...wx.map(w => w.gust || 0));
    const damp = wx.some(w => w.dew !== null && w.temp - w.dew < 2);
    return { rep, list, good, known: known.length > 0, gust, damp, slots, hours: clear.length / 3 };
  };
  const why = (o, p) => {
    const out = [];
    const kind = o.filter.kind;
    if (o.type === 'em') out.push(o.glow > 0.22 ? (kind === 'dual' ? t('Der Mond stört, der enge Filter hält ihn gut fern.', 'The moon interferes, the narrow filter keeps it out well.') : t('Der Mond stört etwas.', 'The moon interferes a little.')) : t('Kaum Mondlicht.', 'Hardly any moonlight.'));
    else out.push(o.glow > 0.22 ? t('Mondlicht kostet hier Kontrast.', 'Moonlight costs contrast here.') : t('Dunkel genug, der Mond stört kaum.', 'Dark enough, the moon hardly interferes.'));
    if (S.field()) out.push(o.ratio > 1.9 ? t('Viel größer als dein Bildfeld, du nimmst einen Ausschnitt oder ein Mosaik.', 'Much larger than your frame: pick a part or a mosaic.') : o.ratio > 1.15 ? t('Etwas größer als dein Bildfeld.', 'Slightly larger than your frame.') : o.ratio < 0.12 ? t('Klein im Bild, du musst zuschneiden.', 'Small in the frame, you will crop.') : t('Passt gut in dein Bildfeld.', 'Fits your frame well.'));
    const mid = (p.rep.from + p.rep.to) / 2;
    const [a, b] = [S.hoursAt(o, mid), S.hoursAt(o, mid + 30 * day)];
    if (a > 1 && b < a * 0.55) out.push(t('In einem Monat ist es dafür zu spät, also jetzt.', 'In a month it will be too late, so do it now.'));
    else if (b > a * 1.5 && b > 2) out.push(t('Hat noch Zeit, in einem Monat steht es länger gut.', 'No hurry, in a month it is up for longer.'));
    const h = got(o);
    if (h > 0.2) out.push(t(`Davon hast du schon ${num(h)} Std. gesammelt.`, `You already have ${num(h)} h of it.`));
    return out;
  };
  const headline = p => (p.good ? t(`${num(p.hours)} klare dunkle Stunden erwartet`, `${num(p.hours)} clear dark hours expected`) : p.hours > 0.6 ? t('Nur kurz klar. Das wären die besten Ziele, falls es länger aufreißt.', 'Only briefly clear. These would be the best targets if it stays open.') : p.known ? t('Zu viele Wolken. Das wären die besten Ziele, falls es aufreißt.', 'Too cloudy. These would be the best targets if it clears.') : t('Für diese Nacht gibt es noch keine Wolkenvorhersage.', 'No cloud forecast for this night yet.'));

  // ── Fenster ─────────────────────────────────────────────────────────────
  let dlg = null;
  let which = 0;
  let aim = ''; // Ziel in der Grafik, sonst das beste
  let spot = null; // selbst gewählte Uhrzeit, bleibt beim Wechsel des Ziels stehen
  let jump = false; // von der Startseite mit einem Ziel gekommen: gleich zur Grafik
  let kind = '';
  let data = null;
  let week = null;
  const chartOf = (o, p) => {
    const [a, b] = [p.rep.from, p.rep.to];
    const X = T => (T - a) / (b - a) * 300;
    const Y = v => 78 - Math.max(0, v) / 90 * 74;
    const curve = p.rep.all.map(s => [s.T, S.place(o.ra, o.dec, s.T).alt * 180 / Math.PI]);
    const moon = p.rep.all.map(s => [s.T, S.moon(s.T).alt * 180 / Math.PI]);
    const path = l => `M${l.map(([T, v]) => `${X(T).toFixed(1)} ${Y(v).toFixed(1)}`).join('L')}`;
    const w = 300 / p.rep.all.length + 0.5;
    return `<svg class="pl-curve" viewBox="0 0 300 80" preserveAspectRatio="none" role="img" aria-label="${t('Höhe im Verlauf der Nacht', 'Altitude during the night')}">${o.curve.filter(c => c[2]).map(c => `<rect x="${X(c[0]).toFixed(1)}" width="${w}" y="0" height="80"/>`).join('')}<line x1="0" x2="300" y1="${Y(S.sight.min)}" y2="${Y(S.sight.min)}"/><path class="is-moon" d="${path(moon)}"/><path d="${path(curve)}"/></svg><div class="pl-scale"><span>${clock(a)}</span><span>${clock((a + b) / 2)}</span><span>${clock(b)}</span></div>`;
  };
  // Vorschau aus der DSS2-Himmelsdurchmusterung, der Rahmen ist das eigene Bildfeld (Norden oben).
  // Der Sammler hebt die Bilder auf; ohne ihn oder wenn er nicht mag, kommen sie direkt vom CDS in Straßburg
  const CDS = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&projection=TAN&format=jpg';
  const wide = o => { const f = S.field(); return Math.min(12, Math.max(f ? f[0] * 1.15 : 0.6, o.size / 60 * 1.3)).toFixed(2); };
  const shot = (o, b = 480) => {
    const direct = `${CDS}&ra=${o.ra}&dec=${o.dec}&fov=${wide(o)}&width=${b}&height=${b / 3 * 2}`;
    return `src="${esc(base ? `${base}/himmel?ra=${o.ra}&dec=${o.dec}&grad=${wide(o)}&b=${b}` : direct)}" data-direct="${esc(direct)}"`;
  };
  const rescue = e => { const i = e.target; if (i.tagName !== 'IMG') return; const d = i.dataset.direct; delete i.dataset.direct; if (d && i.getAttribute('src') !== d) i.src = d; else i.classList.add('is-off'); };
  const frame = o => {
    const f = S.field();
    const g = Number(wide(o));
    const own = window.HomePlanFotos?.list?.find(x => norm(x.name).includes(norm(o.name)) || norm(x.name).includes(norm(o.id)));
    return `<button type="button" class="pl-pic" data-big="${esc(o.id)}" aria-expanded="false" aria-label="${esc(t(`${o.name} größer zeigen`, `Enlarge ${o.name}`))}"><img ${shot(o)} alt="" loading="lazy" decoding="async">${f ? `<i style="width:${(f[0] / g * 100).toFixed(1)}%;height:${(f[1] / g * 150).toFixed(1)}%"></i>` : ''}${own ? `<em>${t('Foto fertig', 'Photo done')}</em>` : ''}</button>`;
  };
  const draw = () => {
    if (!dlg) return;
    const p = data;
    if (week) {
      const x = nextNight(week);
      dlg.querySelector('.pl-next').classList.remove('is-wait');
      dlg.querySelector('.pl-next').innerHTML = `<h3>${x.title}</h3><p>${x.text}${x.o ? `. ${t(`Bau gegen ${clock(x.o.build)} auf, dann kann das Teleskop auskühlen.`, `Set up around ${clock(x.o.build)} so the telescope can cool down.`)} ${sure(x.o)}${x.o.gust > 35 ? ` ${t(`Böen bis ${Math.round(x.o.gust)} km/h.`, `Gusts up to ${Math.round(x.o.gust)} km/h.`)}` : ''}` : ''}</p><div class="pl-week" role="group" aria-label="${t('Nacht wählen', 'Choose night')}">${week.map(o => `<button type="button" class="is-${o.level || 'none'}" data-night="${o.n}"><b>${dayName(o)}</b>${disc(o)}<small>${!o.known ? t('offen', 'open') : o.hours >= 0.9 ? t(`${num(o.hours, 0)} Std. klar`, `${num(o.hours, 0)} h clear`) : t(`${o.cloud} % Wolken`, `${o.cloud}% cloud`)}</small></button>`).join('')}</div>`;
    }
    dlg.querySelectorAll('[data-night]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.night) === which)));
    dlg.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    const out = dlg.querySelector('.pl-list');
    if (!p) {
      dlg.querySelector('.pl-head').innerHTML = `<span class="sk-say">${t('Rechne…', 'Calculating…')}</span>${lines(['min(380px, 80%)', 19], ['min(260px, 60%)', 14])}<span class="sk" style="height:200px;border-radius:18px"></span>`;
      out.innerHTML = `<article class="is-wait" aria-hidden="true"><span class="sk pl-pic-sk"></span><div>${lines(['70%', 20], ['45%', 13], ['92%', 13], ['84%', 13], ['100%', 80])}</div></article>`.repeat(4);
      return;
    }
    dlg.querySelector('.pl-head').innerHTML = `<p data-light="${p.good ? (which ? (p.hours >= 3 ? 'green' : 'yellow') : p.rep.light) : p.known ? 'red' : ''}"><i class="as-dot" aria-hidden="true"></i><b>${headline(p)}</b></p><p>${[t(`Mond ${Math.round(p.rep.moon.lit * 100)} %`, `Moon ${Math.round(p.rep.moon.lit * 100)}%`), p.gust > 35 && t(`Böen bis ${Math.round(p.gust)} km/h, Nachführung kann leiden`, `Gusts up to ${Math.round(p.gust)} km/h, guiding may suffer`), p.damp && t('Tau möglich, Heizband einschalten', 'Dew possible, switch on the heater')].filter(Boolean).join(' · ')}</p><div class="pl-night"></div>`;
    const l = p.list.filter(o => !kind || (kind === 'neb' ? o.type === 'em' || o.type === 'ref' : o.type === kind)).slice(0, 12);
    dlg.querySelector('.pl-night').innerHTML = '<div class="pl-stage"></div>';
    const row = dlg.querySelector('.pl-aims');
    row.hidden = l.length < 2;
    row.innerHTML = l.map(o => `<button type="button" data-aim="${esc(o.id)}"><img ${shot(o)} alt="" decoding="async"><span><b>${esc(o.name)}</b><small>${clock(o.from)}–${clock(o.to)}</small></span></button>`).join('');
    out.innerHTML = l.map(o => `<article>${frame(o)}<div class="pl-main"><header><span class="pl-score" style="--p:${o.score}"><b>${o.score}</b></span><div><h3>${esc(o.name)}</h3><small>${esc([o.name === o.id ? '' : o.id, KINDS[o.type]].filter(Boolean).join(', '))}</small></div></header>
      <div class="pl-facts"><span><b>${clock(o.from)} ${t('bis', 'to')} ${clock(o.to)}</b></span><span>${t('höchstens', 'up to')} ${Math.round(o.top)}°</span>${o.filter.name ? `<span class="is-filter">${esc(o.filter.name)}</span>` : ''}</div>
      <p>${esc(why(o, p).join(' '))}</p>${chartOf(o, p)}</div><div class="pl-acts"><button type="button" data-go="${esc(o.id)}" data-at="${o.at}">${t('Im Himmel zeigen', 'Show in sky')}</button><button type="button" data-aim="${esc(o.id)}" data-up="1">${t('In der Grafik zeigen', 'Show in chart')}</button></div></article>`).join('') + `<p class="pl-src">${t('Vorschau: DSS2-Himmelsaufnahmen über CDS Straßburg, Norden oben. Der Rahmen ist dein Bildfeld.', 'Preview: DSS2 sky survey via CDS Strasbourg, north up. The frame is your field of view.')}</p>`;
    if (!l.length) out.innerHTML = `<p class="pl-msg">${t('Davon ist in dieser Nacht nichts lange genug zu sehen.', 'Nothing of this kind is visible long enough tonight.')}</p>`;
    stage(l);
    if (jump) { jump = false; dlg.querySelector('.pl-head').scrollIntoView(); }
  };
  // Die Grafik allein neu zeichnen, die Liste darunter bleibt stehen
  let shownList = [];
  const stage = (l = shownList) => {
    shownList = l;
    const o = l.find(x => x.id === aim) || l[0];
    const place = dlg.querySelector('.pl-stage');
    const night = pano(data, which, Math.round(Math.max(300, place.clientWidth)), o);
    place.innerHTML = night.html;
    night.wire(place);
    dlg.querySelectorAll('[data-aim]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.aim === o?.id)));
    const row = dlg.querySelector('.pl-aims');
    const on = row.querySelector('[aria-pressed="true"]');
    dlg.querySelectorAll('.pl-list article').forEach(a => a.classList.toggle('is-aim', Boolean(a.querySelector('[data-aim][aria-pressed="true"]'))));
    if (on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.clientWidth) / 2, behavior: 'smooth' });
  };
  const load = async () => { const w = which; data = null; draw(); const p = await plan(w); if (dlg && w === which) { data = p; draw(); } };
  const DIR = [t('S', 'S'), 'SW', 'W', 'NW', 'N', t('NO', 'NE'), t('O', 'E'), t('SO', 'SE')];
  const drawSight = () => {
    const s = S.sight;
    dlg.querySelector('.pl-sight').innerHTML = `<label>${t('Freie Sicht ab', 'Clear view above')} <output>${s.min}°</output><input type="range" min="5" max="60" step="1" value="${s.min}"></label><div role="group" aria-label="${t('Freie Richtungen', 'Open directions')}">${[4, 5, 6, 7, 0, 1, 2, 3].map(i => `<button type="button" data-dir="${i}" aria-pressed="${!s.zu.includes(i)}">${DIR[i]}</button>`).join('')}</div><small>${t('Tippe Richtungen weg, die Haus oder Bäume verdecken. Gilt für alle Geräte.', 'Tap away directions blocked by house or trees. Applies to all devices.')}</small>`;
  };
  let later = 0;
  const saveSight = v => {
    S.sight = v;
    try { localStorage.setItem(KEY, JSON.stringify(S.sight)); } catch { /* dann nur im Sammler */ }
    clearTimeout(later);
    later = setTimeout(() => {
      if (base) fetch(`${base}/sicht`, { method: 'POST', headers: { 'X-HomePlan': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(S.sight) }).catch(() => {});
      load();
      paint();
    }, 500);
  };
  function open(night = 0, id = '') {
    if (dlg) return;
    aim = id;
    jump = Boolean(id);
    spot = null;
    which = night;
    kind = '';
    dlg = document.createElement('dialog');
    dlg.className = 'pl';
    dlg.setAttribute('aria-label', t('Zielplaner', 'Target planner'));
    const f = S.field();
    dlg.innerHTML = `<header><div><h2>${t('Wann und was fotografieren?', 'When and what to shoot?')}</h2><small>${esc([cfg.focal && `${cfg.focal} mm`, f && t(`Bildfeld ${num(f[0])}° × ${num(f[1])}°`, `field ${num(f[0])}° × ${num(f[1])}°`), (cfg.filters || []).map(x => x.name).join(', ')].filter(Boolean).join(' · '))}</small></div><button type="button" data-pl="close" class="is-main">${t('Fertig', 'Done')}</button></header>
      <div class="pl-body"><section class="pl-next" aria-label="${t('Vorhersage', 'Forecast')}"></section>
      <details class="pl-view"><summary>${t('Meine Sicht zum Himmel', 'My view of the sky')}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary><div class="pl-sight"></div></details><div class="pl-head" role="status"></div><div class="pl-pick"><div role="group" aria-label="${t('Art', 'Type')}">${[['', t('Alles', 'All')], ['neb', t('Nebel', 'Nebulae')], ['gal', t('Galaxien', 'Galaxies')], ['cl', t('Sternhaufen', 'Clusters')]].map(([k, n]) => `<button type="button" data-kind="${k}">${n}</button>`).join('')}</div></div><div class="pl-aims" role="group" aria-label="${t('Ziel in der Grafik', 'Target in the chart')}" hidden></div><div class="pl-list"></div></div>`;
    dlg.addEventListener('error', rescue, true);
    dlg.addEventListener('input', e => { if (e.target.closest('.pl-sight')) { e.target.previousElementSibling.textContent = `${e.target.value}°`; saveSight({ ...S.sight, min: Number(e.target.value) }); } });
    dlg.addEventListener('click', async e => {
      const d = e.target.closest('button')?.dataset;
      if (!d) return;
      if (d.pl === 'close') dlg.close();
      else if (d.big) {
        const b = e.target.closest('button');
        const on = b.closest('article').classList.toggle('is-big');
        b.setAttribute('aria-expanded', String(on));
        b.closest('article').scrollIntoView({ block: 'nearest' });
        const o = data?.list.find(x => x.id === d.big);
        // Erst scharf austauschen, wenn das große Bild da ist
        if (on && o && !b.dataset.sharp) { b.dataset.sharp = 1; const big = new Image(); big.onload = () => { b.querySelector('img').src = big.src; }; big.src = `${CDS}&ra=${o.ra}&dec=${o.dec}&fov=${wide(o)}&width=1200&height=800`; }
      } else if (d.aim) { aim = d.aim; stage(); if (d.up) dlg.querySelector('.pl-head').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); } else if (d.night) { which = Number(d.night); spot = null; load(); } else if (d.kind !== undefined) { kind = d.kind; draw(); } else if (d.dir) { const i = Number(d.dir); const z = S.sight.zu; saveSight({ ...S.sight, zu: z.includes(i) ? z.filter(x => x !== i) : [...z, i] }); drawSight(); } else if (d.go) { dlg.close(); await S.enter(); S.showTarget(d.go, Number(d.at)); }
    });
    dlg.addEventListener('close', () => { dlg.remove(); dlg = null; });
    document.body.append(dlg);
    dlg.showModal();
    drawSight();
    dlg.querySelector('.pl-next').classList.add('is-wait');
    dlg.querySelector('.pl-next').innerHTML = `${lines(['min(340px, 80%)', 22], ['min(560px, 100%)', 15])}<div class="pl-week" aria-hidden="true">${`<div>${lines(['60%', 13])}${orbs(1)}${lines(['75%', 11])}</div>`.repeat(NIGHTS)}</div>`;
    week = null;
    outlook().then(l => { week = l; draw(); });
    fetchPlan().then(() => { if (dlg) drawSight(); });
    load();
  }

  // ── Startseite: die drei besten Ziele unter den Astro-Kacheln ───────────
  const box = document.createElement('div');
  box.className = 'na-plan';
  box.hidden = true;
  box.addEventListener('error', rescue, true);
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); open(Number(b.dataset.at) || 0, b.dataset.id); });
  // Platzhalter in der Form des fertigen Planers, bis Wetter und Ziele berechnet sind
  const lines = (...w) => w.map(([b, h]) => `<span class="sk" style="width:${b};height:${h}px"></span>`).join('');
  const orbs = n => '<span class="sk is-round"></span>'.repeat(n);
  setTimeout(() => {
    const home = document.querySelector('.n-astrobox');
    const c = sky.coords();
    if (!home || box.innerHTML || (c.lat === 51.16 && c.lon === 10.45)) return;
    box.classList.add('is-wait');
    box.innerHTML = `<div class="na-week" role="status" aria-label="${t('Vorhersage lädt', 'Loading forecast')}"><div class="na-msg">${lines(['60%', 15], ['85%', 12])}</div>${`<span class="na-orb">${orbs(1)}</span>`.repeat(NIGHTS)}</div><div class="na-row3">${'<span class="sk na-ziel"></span>'.repeat(3)}<span class="sk na-ziel is-last"></span></div>`;
    box.hidden = false;
    home.append(box);
  }, 50);
  async function paint() {
    try { await fill(); } catch (e) { if (box.classList.contains('is-wait')) box.hidden = true; throw e; }
  }
  async function fill() {
    const home = document.querySelector('.n-astrobox');
    if (document.hidden || !home) return;
    const c = sky.coords();
    if (c.lat === 51.16 && c.lon === 10.45) return; // Standort noch nicht eingestellt
    const p = await plan();
    const l = await outlook();
    const x = nextNight(l);
    const say = pitch(l, x);
    box.innerHTML = `<div class="na-week${x.o ? ` is-${x.o.level}` : ''}${say.top < 0 ? ' is-lone' : ''}" role="group" aria-label="${t('Die nächsten Nächte', 'The next nights')}"><div class="na-msg"><b>${say.head}</b><small>${say.text}</small></div>${bars(l, say)}</div><div class="na-row3">${p.list.slice(0, 3).map(o => `<button type="button" class="na-ziel" data-id="${esc(o.id)}"><img ${shot(o)} alt="" decoding="async"><span><b>${esc(o.name)}</b><small>${clock(o.from)}–${clock(o.to)}${o.filter.name ? `<i>, ${esc(o.filter.name)}</i>` : ''}</small></span></button>`).join('')}<button type="button" class="is-all">${t('Alle Ziele', 'All targets')}</button></div>`;
    box.classList.remove('is-wait');
    box.hidden = !p.list.length;
    if (box.parentElement !== home) home.append(box);
  }
  setTimeout(paint, 2500);
  setInterval(paint, 900000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });

  // Kurzfassung für den Assistenten
  const summary = async () => {
    const p = await plan();
    const f = S.field();
    return { hinweis: 'Vom Dashboard berechnete Rangliste für heute Nacht am Standort. Bei Fragen nach Zielen genau diese nutzen.', nacht: headline(p), naechste_naechte: (await outlook()).map(o => ({ nacht: dayName(o, true), eignung: { good: 'gut', ok: 'mittel', bad: 'schlecht' }[o.level] || 'offen', ...(o.hours >= 1 ? { klar: `${clock(o.start)}-${clock(o.end)}`, aufbauen_ab: clock(o.build) } : {}), mond_prozent: o.moon, wolken_prozent: o.cloud, wetter: sure(o) })), mond_prozent: Math.round(p.rep.moon.lit * 100), ausruestung: { brennweite_mm: cfg.focal, bildfeld_grad: f?.map(v => Number(v.toFixed(2))), filter: (cfg.filters || []).map(x => x.name) },
      ziele: p.list.slice(0, 6).map(o => ({ name: o.name, id: o.id, punkte: o.score, zeit: `${clock(o.from)}-${clock(o.to)}`, hoehe: Math.round(o.top), filter: o.filter.name, grund: why(o, p).join(' ') })) };
  };
  // Text für die Nachricht aufs Handy (homey/astro-nachricht.js), leer wenn sich die Nacht nicht lohnt
  const message = async () => {
    const o = (await outlook())[0];
    if (o.level !== 'good') return '';
    const best = (await plan()).list[0];
    return t(`Heute lohnt sich das Teleskop: klar von ${clock(o.start)} bis ${clock(o.end)}. Bau gegen ${clock(o.build)} auf.`, `Worth setting up tonight: clear from ${clock(o.start)} to ${clock(o.end)}. Set up around ${clock(o.build)}.`)
      + (best ? ` ${t('Bestes Ziel', 'Best target')}: ${best.name}${best.filter.name ? t(` mit ${best.filter.name}`, ` with ${best.filter.name}`) : ''}.` : '') + (o.gust > 35 ? ` ${t(`Böen bis ${Math.round(o.gust)} km/h.`, `Gusts up to ${Math.round(o.gust)} km/h.`)}` : '');
  };
  window.HomePlanPlan = { open, plan, outlook, message, summary };
})();
