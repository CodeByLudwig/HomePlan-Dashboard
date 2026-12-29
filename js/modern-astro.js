// Astro-Zentrale: alle Bilder vom Teleskop und die Messwerte ganzer Nächte an einem Ort.
// Die Daten kommen vom Astro-Sammler (umbrel/astro/sammler.py), der sie direkt aus N.I.N.A. holt und aufhebt.
// local/custom.js: astro = { sammler: 'http://IP:8097' }. Über https läuft alles über den eigenen Pfad /astro.
(() => {
  const cfg = window.HOMEPLAN_LOCAL?.astro || {};
  if (document.documentElement.dataset.ui !== 'neu' || !cfg.sammler) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const loc = en ? 'en-GB' : 'de-DE';
  const num = (v, d = 0) => Number(v).toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d });
  const clock = ms => new Date(ms).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const day = 864e5;
  const https = location.protocol === 'https:';
  const base = https ? `${location.origin}/astro` : String(cfg.sammler).replace(/\/+$/, '');
  const get = async path => { const r = await fetch(base + path, { signal: AbortSignal.timeout(12000), cache: 'no-store' }); if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw new Error('off'); return r.json(); };
  const nina = () => (window.HomePlanNina?.state.ok ? window.HomePlanNina : null);

  // ── Diagramme: je Kasten eine Einheit und höchstens drei Linien ─────────
  const C = ['#3987e5', '#d95926', '#199e70'];
  const CHARTS = [
    { id: 'hfr', de: 'Sterngröße (HFR)', en: 'Star size (HFR)', hint: t('kleiner ist schärfer', 'smaller is sharper'), unit: 'px', d: 2, dots: true, s: [['hfr', 'HFR']] },
    { id: 'guide', de: 'Nachführfehler', en: 'Guiding error', hint: t('kleiner ist besser', 'smaller is better'), unit: '″', d: 2, zero: true, s: [['rms', t('Gesamt', 'Total')], ['rms_ra', 'RA'], ['rms_dec', 'Dec']] },
    { id: 'stars', de: 'Sterne pro Bild', en: 'Stars per frame', hint: t('fällt bei Wolken', 'drops with clouds'), unit: '', d: 0, zero: true, dots: true, s: [['sterne', t('Sterne', 'Stars')]] },
    { id: 'sky', de: 'Wolken und Luftfeuchte', en: 'Clouds and humidity', unit: '%', d: 0, zero: true, s: [['wolken', t('Wolken', 'Clouds')], ['feuchte', t('Feuchte', 'Humidity')]] },
    { id: 'temp', de: 'Temperaturen', en: 'Temperatures', hint: t('nah am Taupunkt beschlägt die Optik', 'optics fog up near the dew point'), unit: '°', d: 1, s: [['aussen', t('Außen', 'Outside')], ['taupunkt', t('Taupunkt', 'Dew point')], ['fokus_temp', t('Fokussierer', 'Focuser')]] },
    { id: 'wind', de: 'Wind', en: 'Wind', unit: ' km/h', d: 0, k: 3.6, zero: true, s: [['wind', 'Wind'], ['boeen', t('Böen', 'Gusts')]] },
    { id: 'cam', de: 'Kameratemperatur', en: 'Camera temperature', unit: '°', d: 1, s: [['kamera', 'Sensor']] },
    { id: 'cool', de: 'Kühlleistung', en: 'Cooler power', unit: '%', d: 0, zero: true, s: [['kuehlung', t('Leistung', 'Power')]] },
    { id: 'alt', de: 'Höhe des Teleskops', en: 'Telescope altitude', unit: '°', d: 0, zero: true, s: [['hoehe', t('Teleskop', 'Telescope')]] }
  ];
  const EVENT = {
    'SEQUENCE-STARTING': t('Sequenz gestartet', 'Sequence started'), 'SEQUENCE-FINISHED': t('Sequenz fertig', 'Sequence finished'), 'AUTOFOCUS-FINISHED': t('Neu scharfgestellt', 'Autofocus finished'),
    'ERROR-AF': t('Scharfstellen ging nicht', 'Autofocus failed'), 'ERROR-PLATESOLVE': t('Himmelsausschnitt nicht erkannt', 'Plate solve failed'), 'MOUNT-PARKED': t('Teleskop geparkt', 'Telescope parked'), 'MOUNT-UNPARKED': t('Teleskop entparkt', 'Telescope unparked'),
    'MOUNT-AFTER-FLIP': t('Teleskop umgeschwenkt', 'Meridian flip done'), 'SAFETY-CHANGED': t('Sicherheitsmelder hat umgeschaltet', 'Safety monitor changed'), 'GUIDER-START': t('Nachführung an', 'Guiding started'), 'GUIDER-STOP': t('Nachführung aus', 'Guiding stopped'),
    'STERN-VERLOREN': t('Leitstern verloren', 'Guide star lost'), 'STERN-WIEDER-DA': t('Leitstern wieder da', 'Guide star back'), 'GUIDER-WEG': t('Verbindung zum Guider weg', 'Guider connection lost'),
    'CAMERA-DOWNLOAD-TIMEOUT': t('Kamera hat nicht geantwortet', 'Camera download timeout')
  };
  const load = async at => {
    const r = await get(`/nacht/${at / 1000}`);
    const data = {};
    // Nur Nullen heißt: das Gerät kann diesen Wert nicht messen
    Object.entries(r.werte).forEach(([k, l]) => { if (l.some(x => x[1])) data[k] = l.map(([x, v]) => ({ x: x * 1000, v })); });
    const shots = r.bilder.map(b => ({ ...b, x: b.zeit * 1000 }));
    [['hfr', b => b.hfr > 0], ['sterne', b => b.sterne !== null]].forEach(([k, ok]) => { const l = shots.filter(ok).map(b => ({ x: b.x, v: b[k], target: b.ziel, id: b.id })); if (l.length) data[k] = l; });
    return { data, shots, events: r.ereignisse.map(([x, n]) => ({ x: x * 1000, bad: /VERLOREN|WEG$|^ERROR|TIMEOUT/.test(n), text: EVENT[n] || n })) };
  };

  const ticks = (lo, hi, n) => {
    const raw = (hi - lo) / n || 1;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map(k => k * p).find(k => k >= raw);
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(v + 0); // macht aus -0 eine 0
    return { out, d: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
  };
  function chart(box, c, data, from, to) {
    const k = c.k || 1;
    const list = c.s.map(([m, name], i) => ({ name, color: C[i], p: (data[m] || []).map(q => ({ x: q.x, y: q.v * k, target: q.target })) })).filter(s => s.p.length);
    const W = Math.max(260, box.clientWidth);
    const H = 176;
    const L = 40;
    const R = 10;
    const T = 10;
    const B = 24;
    const all = list.flatMap(s => s.p.map(q => q.y));
    let lo = Math.min(...all, c.zero ? 0 : Infinity);
    let hi = Math.max(...all);
    if (hi - lo < 1e-6) { hi += 1; if (!c.zero) lo -= 1; }
    if (!c.zero) lo -= (hi - lo) * .08;
    hi = c.unit === '%' ? 100 : hi + (hi - lo) * .08;
    const X = x => L + (x - from) / (to - from) * (W - L - R);
    const Y = y => T + (hi - y) / (hi - lo) * (H - T - B);
    const g = ticks(lo, hi, 4);
    const hour = 36e5;
    const every = Math.max(1, Math.ceil((to - from) / hour / (W / 80))) * hour;
    let svg = g.out.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 7}" y="${Y(v) + 4}" text-anchor="end">${num(v, g.d)}</text>`).join('');
    for (let x = Math.ceil(from / every) * every; x <= to; x += every) if (X(x) > L + 14 && X(x) < W - 20) svg += `<text x="${X(x)}" y="${H - 6}" text-anchor="middle">${clock(x)}</text>`;
    list.forEach(s => {
      let d = '';
      let was = 0;
      s.p.forEach(q => { d += `${was && q.x - was < 45 * 6e4 ? 'L' : 'M'}${X(q.x).toFixed(1)} ${Y(q.y).toFixed(1)}`; was = q.x; });
      if (c.zero && list.length === 1 && !d.slice(1).includes('M')) svg += `<path class="az-area" d="${d}L${X(s.p.at(-1).x).toFixed(1)} ${H - B}L${X(s.p[0].x).toFixed(1)} ${H - B}Z" style="fill:${s.color}"/>`;
      svg += `<path d="${d}" stroke="${s.color}"/>`;
      if (c.dots && s.p.length < 90) svg += s.p.map(q => `<circle cx="${X(q.x).toFixed(1)}" cy="${Y(q.y).toFixed(1)}" r="4" fill="${s.color}"/>`).join('');
    });
    box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="${esc(c[en ? 'en' : 'de'])}">${svg}<g class="az-cross" hidden></g></svg><div class="az-tip" hidden></div>`;
    const node = box.firstChild;
    const cross = node.querySelector('.az-cross');
    const tip = box.lastChild;
    const xs = [...new Set(list.flatMap(s => s.p.map(q => q.x)))].sort((a, b) => a - b);
    let i = -1;
    const show = n => {
      i = Math.max(0, Math.min(xs.length - 1, n));
      const x = xs[i];
      const hit = list.map(s => { const q = s.p.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a)); return Math.abs(q.x - x) < 16 * 6e4 ? { s, q } : null; }).filter(Boolean);
      cross.removeAttribute('hidden');
      cross.innerHTML = `<line x1="${X(x)}" x2="${X(x)}" y1="${T}" y2="${H - B}"/>${hit.map(h => `<circle cx="${X(h.q.x)}" cy="${Y(h.q.y)}" r="5" fill="${h.s.color}"/>`).join('')}`;
      tip.hidden = false;
      tip.innerHTML = `<small>${clock(x)}${hit[0]?.q.target ? ` · ${esc(hit[0].q.target)}` : ''}</small>${hit.map(h => `<span><i style="background:${h.s.color}"></i><b>${num(h.q.y, c.d)}${c.unit === 'px' ? ' px' : c.unit}</b>${esc(h.s.name)}</span>`).join('')}`;
      tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, X(x) + (X(x) > W / 2 ? -tip.offsetWidth - 12 : 12)))}px`;
    };
    const hide = () => { cross.setAttribute('hidden', ''); tip.hidden = true; };
    const point = e => { const x = from + (e.clientX - node.getBoundingClientRect().left - L) / (W - L - R) * (to - from); let b = 0; xs.forEach((v, n) => { if (Math.abs(v - x) < Math.abs(xs[b] - x)) b = n; }); show(b); };
    node.addEventListener('pointermove', point);
    node.addEventListener('pointerdown', point);
    node.addEventListener('pointerleave', hide);
    node.addEventListener('blur', hide);
    node.addEventListener('keydown', e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s) { e.preventDefault(); show(i < 0 ? xs.length - 1 : i + s); } });
  }

  // ── Ansicht ─────────────────────────────────────────────────────────────
  let dlg = null;
  let list = [];
  let night = null;
  let got = null;
  let pic = null;
  let follow = true;
  let stacks = [];
  let timer = 0;
  let guide = 0;
  const folds = {};
  const $ = s => dlg.querySelector(s);
  const label = at => {
    const a = new Date(at);
    const b = new Date(at + day);
    const m = d => d.toLocaleDateString(loc, { month: 'short' }).replace('.', '');
    return `${a.getDate()}.${a.getMonth() === b.getMonth() ? '' : ` ${m(a)}`}/${b.getDate()}. ${m(b)}${a.getFullYear() === new Date().getFullYear() ? '' : ` ${a.getFullYear()}`}`;
  };
  const running = () => Boolean(night && Date.now() < night.at + day);
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const LIGHT = { RGB: t('Farbe', 'Colour'), R_OSC: t('Rot', 'Red'), G_OSC: t('Grün', 'Green'), B_OSC: t('Blau', 'Blue') };
  const time = v => (v >= 3600 ? `${num(v / 3600, 1)} ${t('Std.', 'h')}` : `${num(v / 60)} min`);
  // pic: { id } = einzelnes Bild, { ziel, filter } = gestapelt
  const source = small => (!pic ? '' : pic.id ? `${base}/bild/${pic.id}${small ? '/klein' : ''}` : `${base}/stapel?${new URLSearchParams({ ziel: pic.ziel, filter: pic.filter, t: Math.round(pic.zeit) })}`);
  const shown = () => (got?.shots || []).filter(b => b.bild);
  const drawPic = () => {
    const box = $('.az-pic');
    const src = source();
    dlg.querySelectorAll('[data-row]').forEach(b => b.classList.toggle('is-on', Number(b.dataset.row) === pic?.id));
    dlg.querySelectorAll('[data-shot]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.shot) === pic?.id)));
    dlg.querySelectorAll('[data-stack]').forEach(b => b.setAttribute('aria-pressed', String(stacks[b.dataset.stack] === pic)));
    if (box.dataset.src === src && (src || !got)) return;
    box.dataset.src = src;
    const cap = $('.az-cap');
    if (!src) { box.replaceChildren(); $('.az-glow').style.backgroundImage = ''; dlg.querySelectorAll('[data-step]').forEach(b => { b.hidden = true; }); cap.textContent = got?.shots.length ? t('Aus dieser Nacht sind nur die Messwerte gespeichert.', 'Only measurements are saved for this night.') : t('Noch kein Bild da.', 'No image yet.'); return; }
    const facts = pic.id ? [clock(pic.x), pic.sekunden && `${num(pic.sekunden)} s`, pic.filter, pic.hfr && `HFR ${num(pic.hfr, 2)}`, pic.sterne && `${num(pic.sterne)} ${t('Sterne', 'stars')}`, pic.rms && `${t('Nachführung', 'Guiding')} ${num(pic.rms, 2)}″`] : [t('Gestapelt', 'Stacked'), LIGHT[pic.filter] || pic.filter, new Date(pic.zeit * 1000).toLocaleDateString(loc)];
    cap.innerHTML = `<b>${esc(pic.ziel || t('Ohne Ziel', 'No target'))}</b>${facts.filter(Boolean).map(f => `<span>${esc(f)}</span>`).join('')}`;
    const l = shown().slice().reverse();
    const at = l.findIndex(x => x.id === pic.id);
    dlg.querySelectorAll('[data-step]').forEach(b => { b.hidden = at < 0 || !l[at + Number(b.dataset.step)]; });
    // Nur den Streifen schieben, scrollIntoView würde die ganze Seite mitnehmen
    const on = dlg.querySelector('[data-shot][aria-pressed="true"]');
    const strip = $('.az-strip');
    if (on) { const x = on.offsetLeft - strip.offsetLeft; if (x < strip.scrollLeft || x + on.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = x - strip.clientWidth / 2 + on.offsetWidth / 2; }
    $('.az-glow').style.backgroundImage = pic.id ? `url("${source(true)}")` : '';
    box.classList.add('is-busy');
    const img = new Image();
    img.alt = t('Aufnahme vom Teleskop', 'Image from the telescope');
    img.onload = () => { if (box.dataset.src !== src) return; box.classList.remove('is-busy'); box.replaceChildren(img); };
    img.onerror = () => { if (box.dataset.src !== src) return; box.classList.remove('is-busy'); box.replaceChildren(); cap.textContent = t('Dieses Bild lässt sich nicht laden.', 'This image could not be loaded.'); };
    img.src = src;
  };
  const drawStrip = () => {
    const l = shown().slice().reverse();
    const strip = $('.az-strip');
    const have = l.map(b => b.id).join();
    if (strip.dataset.have !== have) { strip.dataset.have = have; strip.innerHTML = l.map(b => `<button type="button" data-shot="${b.id}" aria-label="${esc(`${b.ziel} ${clock(b.x)}`)}"><img alt="" loading="lazy" src="${base}/bild/${b.id}/klein"></button>`).join(''); }
    $('.az-tabs').innerHTML = stacks.map((s, i) => `<button type="button" data-stack="${i}"><small>${t('Gestapelt', 'Stacked')}</small>${esc(s.ziel)}, ${esc(LIGHT[s.filter] || s.filter)}</button>`).join('');
    // Wer das neueste Bild sieht, bekommt auch das nächste
    if (!pic || follow) { pic = l[0] || null; follow = true; }
    drawPic();
  };
  const drawLive = () => {
    const n = nina();
    $('.az-live').innerHTML = n ? `<i class="nn-dot is-on"></i><b>${esc(n.headline())}</b><small>${esc(n.facts())}</small>` : `<i class="nn-dot"></i><b>${t('N.I.N.A. ist aus', 'N.I.N.A. is off')}</b>`;
    $('[data-az="sky"]').hidden = !window.HomePlanStars?.scope;
  };
  const avg = l => (l?.length ? l.reduce((a, b) => a + b.v, 0) / l.length : null);
  const drawNight = () => {
    const out = $('.az-data');
    if (!got || !night) return;
    const d = got.data;
    const h = d.hfr || [];
    const shots = got.shots;
    const targets = [...new Set(shots.map(x => x.ziel).filter(Boolean))];
    const sum = l => l.reduce((a, b) => a + (b.sekunden || 0), 0);
    const tile = (v, l) => (v === null || v === undefined || v === '' ? '' : `<div><b>${esc(v)}</b><small>${esc(l)}</small></div>`);
    const per = targets.map(n => { const l = shots.filter(x => x.ziel === n); return { n, c: l.length, sec: sum(l), hfr: avg(h.filter(x => x.target === n)), a: l[0].x, b: l.at(-1).x }; });
    const best = h.length ? h.reduce((a, b) => (b.v < a.v ? b : a)) : null;
    const low = d.aussen?.length ? Math.min(...d.aussen.map(x => x.v)) : null;
    const charts = CHARTS.filter(c => c.s.some(s => d[s[0]]?.length));
    const xs = charts.flatMap(c => c.s.flatMap(s => (d[s[0]] || []).map(q => q.x)));
    const from = Math.min(...xs);
    const to = Math.max(...xs, from + 36e5);
    // Beim Auffrischen bleiben Listen offen und an ihrer Stelle
    const scroll = {};
    out.querySelectorAll('[data-fold]').forEach(x => { folds[x.dataset.fold] = x.open; scroll[x.dataset.fold] = x.querySelector('.az-scroll').scrollTop; });
    const fold = (id, title, count, body) => `<details data-fold="${id}"${folds[id] ?? matchMedia('(min-width: 1001px)').matches ? ' open' : ''}><summary><b>${title}</b>${count ? `<span>${num(count)}</span>` : ''}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary><div class="az-scroll">${body}</div></details>`;
    const flt = shots.some(b => b.filter);
    const gd = shots.some(b => b.rms);
    $('.az-side').innerHTML = `<h3>${t('Nacht', 'Night')} ${esc(label(night.at))}</h3>
      <div class="az-tiles">${tile(num(shots.length), shots.length === 1 ? t('Bild', 'Frame') : t('Bilder', 'Frames'))}${tile(sum(shots) ? time(sum(shots)) : null, t('Belichtet', 'Exposed'))}${tile(h.length ? `${num(avg(h), 2)} px` : null, t('Sterngröße im Schnitt', 'Average star size'))}${tile(best ? clock(best.x) : null, t('Schärfstes Bild', 'Sharpest frame'))}${tile(d.rms ? `${num(avg(d.rms), 2)}″` : null, t('Nachführfehler im Schnitt', 'Average guiding error'))}${tile(low === null ? null : `${num(low, 1)}°`, t('Kälteste Temperatur', 'Coldest temperature'))}</div>
      ${window.HomePlanFilm && per.some(p => shots.filter(s => s.bild && s.ziel === p.n).length > 4) ? `<button type="button" class="is-film" data-az="film"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l11-6.500z"/></svg>${t('Film der Nacht', 'Film of the night')}</button>` : ''}
      ${per.length ? `<ul class="az-targets">${per.map(p => `<li><b>${esc(p.n)}</b><span>${num(p.c)} ${p.c === 1 ? t('Bild', 'frame') : t('Bilder', 'frames')}, ${clock(p.a)} ${t('bis', 'to')} ${clock(p.b)}${p.sec ? `, ${time(p.sec)}` : ''}${p.hfr ? `, HFR ${num(p.hfr, 2)}` : ''}</span></li>`).join('')}</ul>` : ''}`;
    out.innerHTML = `<div class="az-charts">${charts.map(c => { const s = c.s.map((x, i) => [x, i]).filter(([x]) => d[x[0]]?.length); return `<section><h3>${esc(c[en ? 'en' : 'de'])}<small>${esc(c.hint || '')}</small>${s.length === 1 ? `<output>${num(d[s[0][0][0]].at(-1).v * (c.k || 1), c.d)}${c.unit === 'px' ? ' px' : c.unit}</output>` : ''}</h3>${s.length > 1 ? `<p class="az-legend">${s.map(([x, i]) => `<span><i style="background:${C[i]}"></i>${esc(x[1])}</span>`).join('')}</p>` : ''}<div class="az-plot" data-c="${c.id}"></div></section>`; }).join('')}</div>
      ${charts.length ? '' : `<p class="az-msg">${t('Für diese Nacht gibt es keine Messwerte.', 'No measurements for this night.')}</p>`}
      <div class="az-lists">${shots.length ? fold('frames', t('Alle Aufnahmen', 'All frames'), shots.length, `<table class="is-frames"><thead><tr><th>${t('Zeit', 'Time')}</th><th>${t('Ziel', 'Target')}</th><th class="is-extra">${t('Belichtet', 'Exposure')}</th>${flt ? '<th class="is-extra">Filter</th>' : ''}<th>HFR</th><th>${t('Sterne', 'Stars')}</th>${gd ? `<th>${t('Nachführung', 'Guiding')}</th>` : ''}</tr></thead><tbody>${shots.slice().reverse().map(b => `<tr data-row="${b.id}"${b.bild ? ' tabindex="0"' : ''}><td>${clock(b.x)}</td><td>${esc(b.ziel || '–')}</td><td class="is-extra">${b.sekunden ? `${num(b.sekunden)} s` : '–'}</td>${flt ? `<td class="is-extra">${esc(b.filter || '–')}</td>` : ''}<td>${b.hfr ? num(b.hfr, 2) : '–'}${best && best.id === b.id && shots.length > 2 ? `<em>${t('schärfstes', 'sharpest')}</em>` : ''}</td><td>${b.sterne === null ? '–' : num(b.sterne)}</td>${gd ? `<td>${b.rms ? `${num(b.rms, 2)}″` : '–'}</td>` : ''}</tr>`).join('')}</tbody></table>`) : ''}
      ${charts.length ? fold('values', t('Messwerte der Nacht', 'Measurements of the night'), '', `<table><thead><tr><th>${t('Messwert', 'Value')}</th><th>Min</th><th>${t('Schnitt', 'Average')}</th><th>Max</th></tr></thead><tbody>${charts.flatMap(c => c.s.map((x, n) => [x, n]).filter(([x]) => d[x[0]]?.length).map(([x, n], _, all) => { const v = d[x[0]].map(q => q.v * (c.k || 1)); return `<tr><td><i style="background:${C[n]}"></i>${esc(c[en ? 'en' : 'de'])}${all.length > 1 ? `<small>${esc(x[1])}</small>` : ''}</td>${[Math.min(...v), v.reduce((a, b) => a + b, 0) / v.length, Math.max(...v)].map(y => `<td>${num(y, c.d)}${c.unit === 'px' ? ' px' : c.unit}</td>`).join('')}</tr>`; })).join('')}</tbody></table>`) : ''}
      ${got.events.length ? fold('events', t('Ereignisse', 'Events'), got.events.length, `<ol class="az-events">${got.events.map(e => `<li${e.bad ? ' class="is-bad"' : ''}><time>${clock(e.x)}</time><span>${esc(e.text)}</span></li>`).join('')}</ol>`) : ''}</div>`;
    out.querySelectorAll('.az-scroll').forEach(x => { x.scrollTop = scroll[x.parentElement.dataset.fold] || 0; });
    out.querySelectorAll('.az-plot').forEach(b => chart(b, CHARTS.find(c => c.id === b.dataset.c), d, from, to));
  };
  const drawNights = () => { $('.az-nights').innerHTML = list.slice(0, 40).map(n => `<button type="button" data-night="${n.at}" aria-pressed="${n === night}">${n.bild ? `<img alt="" loading="lazy" src="${base}/bild/${n.bild}/klein">` : ''}<span><b>${esc(label(n.at))}</b><small>${esc(n.ziele.slice(0, 2).join(', ') || t('ohne Ziel', 'no target'))} · ${n.bilder}</small></span></button>`).join(''); };
  let run = 0;
  const pick = async (at, quiet) => {
    const mine = ++run;
    const was = night?.at;
    night = list.find(n => n.at === at) || list[0];
    if (was !== night?.at) { pic = null; follow = true; }
    drawNights();
    const out = $('.az-data');
    if (!quiet) out.classList.add('is-busy');
    drawn = Date.now();
    try { const g = await load(night.at); if (mine !== run || !dlg) return; got = g; drawNight(); drawStrip(); } catch { if (mine === run && dlg && !quiet) fail(); }
    if (dlg) out.classList.remove('is-busy');
  };
  const fail = () => {
    if (!got) bare();
    $('.az-data').innerHTML = `<p class="az-msg">${t('Der Astro-Sammler antwortet nicht. Läuft der Umbrel?', 'The astro collector does not answer. Is its device running?')}</p><button type="button" data-az="again">${t('Nochmal versuchen', 'Try again')}</button>`;
  };
  // Nachführung live, wie in PHD2: Abweichung jedes Leitbildes in Bogensekunden
  const drawGuide = async () => {
    const box = $('.az-guide');
    const n = nina();
    box.hidden = !n;
    if (!n || document.hidden) return;
    const info = n.state.guide;
    const head = `<h3>${t('Nachführung live', 'Guiding live')}`;
    if (!info) { box.innerHTML = `${head}<small>${t('Der Guider ist in N.I.N.A. nicht verbunden.', 'The guider is not connected in N.I.N.A.')}</small></h3>`; return; }
    let g;
    try { g = await n.call('/equipment/guider/graph'); } catch { return; }
    if (!dlg) return;
    const k = Number(info.PixelScale) || Number(g.PixelScale) || 1;
    const p = (g.GuideSteps || []).map(s => ({ ra: s.RADistanceRaw * k, dec: s.DECDistanceRaw * k, dither: s.Dither && s.Dither !== 'NaN' }));
    const lost = info.State === 'LostLock';
    if (p.length < 2) { box.innerHTML = `${head}<small>${lost ? t('Leitstern verloren', 'Guide star lost') : t('Verbunden, führt gerade nicht nach.', 'Connected, not guiding right now.')}</small></h3>`; return; }
    const rms = f => Math.sqrt(p.reduce((a, s) => a + s[f] ** 2, 0) / p.length);
    const peak = Math.max(...p.map(s => Math.max(Math.abs(s.ra), Math.abs(s.dec))));
    const nr = Number(info.RMSError?.Total?.Arcseconds) || Math.hypot(rms('ra'), rms('dec'));
    const part = (o, f) => Number(info.RMSError?.[o]?.Arcseconds) || rms(f);
    const W = Math.max(260, box.clientWidth - 34);
    const H = 190;
    const max = Math.max(1, Math.ceil(peak * 1.1 * 2) / 2);
    const X = i => 40 + i / (p.length - 1) * (W - 50);
    const Y = v => H / 2 - v / max * (H / 2 - 10);
    const line = (f, c) => `<path d="M${p.map((s, i) => `${X(i).toFixed(1)} ${Y(s[f]).toFixed(1)}`).join('L')}" stroke="${c}"/>`;
    const fact = (v, l, c) => `<div>${c ? `<i style="background:${c}"></i>` : ''}<b>${num(v, 2)}″</b><small>${l}</small></div>`;
    box.innerHTML = `${head}<small>${t(`letzte ${p.length} Leitbilder, Abweichung in Bogensekunden`, `last ${p.length} guide frames, error in arcseconds`)}</small></h3>${lost ? `<p class="is-bad" role="alert">${t('Leitstern verloren', 'Guide star lost')}</p>` : ''}
      <div class="az-facts">${fact(nr, t('Gesamt', 'Total'))}${fact(part('RA', 'ra'), 'RA', C[1])}${fact(part('Dec', 'dec'), 'Dec', C[2])}${fact(peak, t('größter Ausschlag', 'largest error'))}</div>
      <div class="az-plot"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('Abweichung in RA und Dec', 'Error in RA and Dec')}">${[-max, -max / 2, 0, max / 2, max].map(v => `<line x1="40" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}"${v ? '' : ' class="is-zero"'}/><text x="33" y="${Y(v) + 4}" text-anchor="end">${num(v + 0, max % 2 ? (max % 1 ? 2 : 1) : 0)}</text>`).join('')}${p.map((s, i) => (s.dither ? `<line class="is-dither" x1="${X(i)}" x2="${X(i)}" y1="10" y2="${H - 10}"/>` : '')).join('')}${line('ra', C[1])}${line('dec', C[2])}</svg></div>
      ${p.some(s => s.dither) ? `<small>${t('Gestrichelt: gewollter Versatz zwischen zwei Bildern (Dithering)', 'Dashed: intended shift between frames (dithering)')}</small>` : ''}`;
  };
  const refresh = async () => {
    const r = await get('/naechte');
    list = r.naechte.map(n => ({ ...n, at: n.nacht * 1000 }));
    const same = pic && !pic.id && pic;
    stacks = r.stapel;
    known = JSON.stringify([r.stand, r.naechte.map(n => [n.nacht, n.bilder]), r.stapel]);
    if (same) pic = stacks.find(s => s.ziel === same.ziel && s.filter === same.filter) || null;
  };
  const STAR = '<span class="az-star" aria-hidden="true"><svg viewBox="0 0 100 100"><g><circle cx="50" cy="50" r="42" stroke-dasharray="62 202"/><circle cx="92" cy="50" r="2.6" fill="#9cc0ff"/></g><g><circle cx="50" cy="50" r="27" stroke-dasharray="44 126" opacity=".7"/><circle cx="23" cy="50" r="2" fill="#9cc0ff"/></g><circle class="is-core" cx="50" cy="50" r="7"/></svg></span>';
  const skeleton = () => {
    const sk = '<span class="sk"></span>';
    $('.az-nights').innerHTML = sk.repeat(6);
    const box = $('.az-pic');
    delete box.dataset.src;
    box.innerHTML = STAR;
    $('.az-cap').innerHTML = '<b class="sk"></b><span class="sk"></span><span class="sk"></span><span class="sk"></span>';
    $('.az-side').innerHTML = `${sk}<div class="az-tiles">${`<div>${sk}${sk}</div>`.repeat(6)}</div>`;
    delete $('.az-strip').dataset.have;
    $('.az-strip').innerHTML = sk.repeat(9);
    $('.az-data').innerHTML = `<p class="sk-say" role="status">${t('Lade deine Nächte…', 'Loading your nights…')}</p><div class="az-charts" aria-hidden="true">${`<section class="is-wait">${sk}<span class="sk is-wave"></span></section>`.repeat(3)}</div>`;
  };
  // Ohne Daten verschwinden die Platzhalter wieder
  const bare = () => { ['.az-nights', '.az-pic', '.az-cap', '.az-side', '.az-strip'].forEach(s => $(s).replaceChildren()); };
  const start = async () => {
    const out = $('.az-data');
    skeleton();
    try {
      await refresh();
      if (!dlg) return;
      if (!list.length) { out.innerHTML = `<p class="az-msg">${t('Noch keine Nacht gespeichert. Sobald N.I.N.A. Bilder macht, erscheinen sie hier von selbst.', 'No night saved yet. As soon as N.I.N.A. takes images they appear here.')}</p>`; got = null; bare(); drawStrip(); return; }
      await pick(list[0].at);
    } catch { if (dlg) fail(); }
  };
  // Alle paar Sekunden nachsehen, aber nur neu zeichnen, wenn es etwas Neues gibt
  let known = '';
  let drawn = 0;
  let looking = false;
  const tick = async () => {
    if (!dlg || document.hidden || looking) return;
    drawLive();
    looking = true;
    try {
      const newest = !night || night.at === list[0]?.at;
      const was = known;
      await refresh();
      const live = running() && Date.now() - drawn > 30000;
      if (dlg && list.length && (known !== was || live) && !dlg.querySelector('.az-tip:not([hidden])')) await pick(newest ? list[0].at : night.at, true);
      else if (known !== was) known = was;
    } catch { /* gleich wieder */ }
    looking = false;
  };
  const full = () => {
    const d = document.createElement('dialog');
    d.className = 'nn-big';
    const i = document.createElement('img');
    i.alt = '';
    i.src = source();
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t('Schließen', 'Close');
    d.append(i, document.createElement('p'), b);
    d.addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
  };
  function open() {
    if (dlg) return;
    pic = null;
    follow = true;
    got = null;
    night = null;
    list = [];
    stacks = [];
    dlg = document.createElement('dialog');
    dlg.className = 'az';
    dlg.setAttribute('aria-label', t('Astro-Zentrale', 'Astro centre'));
    dlg.innerHTML = `<header><h2>${t('Astro-Zentrale', 'Astro centre')}</h2><div class="az-live"></div><button type="button" data-az="sky" hidden>${t('Im Himmel zeigen', 'Show in sky')}</button><button type="button" data-az="close" class="is-main">${t('Fertig', 'Done')}</button></header>
      <div class="az-glow" aria-hidden="true"></div>
      <div class="az-body"><div class="az-nights" role="group" aria-label="${t('Nacht wählen', 'Choose night')}"></div>
      <div class="az-stage"><figure><button type="button" class="az-pic" data-az="full" aria-label="${t('Bild groß zeigen', 'Show image large')}"></button><figcaption class="az-cap" role="status"></figcaption>
        <button type="button" class="az-step is-prev" data-step="1" aria-label="${t('Älteres Bild', 'Older image')}">${ARROW}</button><button type="button" class="az-step" data-step="-1" aria-label="${t('Neueres Bild', 'Newer image')}">${ARROW}</button></figure><div class="az-side"></div></div>
      <div class="az-reel"><div class="az-tabs" role="group" aria-label="${t('Gestapelte Bilder', 'Stacked images')}"></div><div class="az-strip" role="group" aria-label="${t('Aufnahmen dieser Nacht', 'Frames of this night')}"></div></div>
      <section class="az-guide" hidden></section><div class="az-data"></div><section class="az-fotos"></section></div>`;
    const row = e => {
      const b = shown().find(x => x.id === Number(e.target.closest('[data-row]')?.dataset.row));
      if (!b) return;
      pic = b;
      follow = b === shown().at(-1);
      drawPic();
      dlg.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    dlg.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-row]')) row(e); });
    dlg.addEventListener('click', e => {
      if (e.target.closest('[data-row]')) { row(e); return; }
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.step) { const l = shown().slice().reverse(); const n = l[l.findIndex(x => x.id === pic?.id) + Number(b.dataset.step)]; if (n) { pic = n; follow = n === l[0]; drawPic(); } } else if (b.dataset.shot) { pic = shown().find(x => x.id === Number(b.dataset.shot)); follow = pic === shown().at(-1); drawPic(); } else if (b.dataset.stack) { pic = stacks[b.dataset.stack]; follow = false; drawPic(); } else if (b.dataset.night) pick(Number(b.dataset.night));
      else if (b.dataset.az === 'close') dlg.close(); else if (b.dataset.az === 'again') start(); else if (b.dataset.az === 'film') window.HomePlanFilm.open({ base, shots: shown(), title: label(night.at) }); else if (b.dataset.az === 'full') { if (b.firstChild) full(); } else if (b.dataset.az === 'sky') { const s = window.HomePlanStars; dlg.close(); Promise.resolve(s.enter()).then(() => s.lookAt(s.scope)); }
    });
    let width = 0;
    const ro = new ResizeObserver(() => { const w = dlg?.clientWidth; if (w && w !== width) { if (width) drawNight(); width = w; } });
    dlg.addEventListener('close', () => { clearInterval(timer); clearInterval(guide); ro.disconnect(); run++; dlg.remove(); dlg = null; got = null; });
    document.body.append(dlg);
    dlg.showModal();
    ro.observe(dlg);
    window.HomePlanFotos?.mount(dlg.querySelector('.az-fotos'));
    timer = setInterval(tick, 5000);
    guide = setInterval(drawGuide, 3000);
    drawGuide();
    drawLive();
    start();
  }

  // ── Startseite: letztes Bild als Kachel, bei laufender Sequenz mit Fortschritt ──
  const S = window.HomePlanStars;
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'n-astro n-azcard';
  card.innerHTML = `<span class="na-txt"><small class="na-kick"><i class="nn-dot" aria-hidden="true"></i>${t('Astro-Zentrale', 'Astro centre')}</small><b></b><small></small></span><span class="na-prog" hidden><i></i></span>`;
  card.addEventListener('click', e => { e.stopPropagation(); open(); });
  let latest = null;
  let heap = null;
  let asked = false; // erst nach der ersten Antwort steht fest, ob es Aufnahmen gibt
  let off = false;
  const paint = () => {
    const n = nina();
    const q = n?.state.seq;
    const busy = Boolean(q?.running || n?.state.mount?.Slewing);
    const sub = latest ? `${latest.ziele.slice(0, 2).join(', ') || t('Letzte Nacht', 'Last night')}, ${num(latest.bilder)} ${latest.bilder === 1 ? t('Bild', 'frame') : t('Bilder', 'frames')}${latest.sekunden ? `, ${time(latest.sekunden)}` : ''}` : t('Bilder und Messwerte deiner Nächte', 'Images and measurements of your nights');
    const wait = !asked && !busy;
    card.classList.toggle('is-wait', wait);
    card.querySelectorAll('.na-txt > :is(b, small:last-child)').forEach(x => x.classList.toggle('sk', wait));
    const put = (el, v) => { if (el.textContent !== v) el.textContent = v; };
    put(card.querySelector('b'), busy ? n.headline() : latest ? `${t('Nacht', 'Night')} ${label(latest.nacht * 1000)}` : wait ? '\u00a0' : off ? t('Gerade nicht erreichbar', 'Not reachable right now') : t('Noch keine Aufnahmen', 'No frames yet'));
    put(card.querySelector('.na-txt > small:last-child'), busy ? n.facts() || sub : wait ? '\u00a0' : sub);
    card.querySelector('.nn-dot').className = `nn-dot${n ? ' is-on' : ''}${busy ? ' is-busy' : ''}`;
    const p = card.querySelector('.na-prog');
    p.hidden = !(q?.running && q.all);
    if (!p.hidden) p.firstChild.style.width = `${Math.min(100, q.done / q.all * 100)}%`;
    // Gibt es aus dieser Nacht ein gestapeltes Bild, ist das schöner als die letzte Einzelaufnahme
    const src = heap ? `${base}/stapel?${new URLSearchParams({ ziel: heap.ziel, filter: heap.filter, t: Math.round(heap.zeit) })}` : latest?.bild ? `${base}/bild/${latest.bild}` : '';
    if ((card.dataset.src || '') !== src) {
      card.dataset.src = src;
      const img = new Image();
      img.className = 'na-pic';
      img.alt = '';
      card.classList.toggle('is-pic', Boolean(src));
      img.onerror = () => card.classList.remove('is-pic');
      img.onload = () => { if (card.dataset.src === src) { card.classList.remove('is-pic'); card.querySelector('.na-pic')?.remove(); card.prepend(img); } };
      if (src) img.src = src; else card.querySelector('.na-pic')?.remove();
    }
    S?.slot(card);
  };
  const look = async () => {
    if (document.hidden || dlg || !card.offsetParent && card.isConnected) return;
    try {
      const r = await get('/naechte');
      off = false;
      latest = r.naechte[0] || null;
      heap = latest && r.stapel.filter(s => s.zeit >= latest.nacht).sort((x, y) => y.zeit - x.zeit)[0] || null;
    } catch { off = true; /* Karte bleibt, wie sie ist */ }
    asked = true;
    paint();
  };
  paint();
  look();
  setInterval(look, 20000);
  setInterval(() => { if (!document.hidden && card.offsetParent) paint(); }, 4000);
  document.addEventListener('visibilitychange', look);
  window.HomePlanAstro = { open };
})();
