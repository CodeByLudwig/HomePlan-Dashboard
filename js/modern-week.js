// Wochenrückblick: die letzten sieben Tage als kurze, bewegte Geschichte. Die Zahlen sammelt der Astro-Sammler (/woche).
// Sonntag ab 17 Uhr und Montag steht oben ein Knopf, sonst geht es über „Frag dein Zuhause“ → „Deine Woche“.
(() => {
  const hub = window.HOMEPLAN_LOCAL?.astro?.sammler;
  if (document.documentElement.dataset.ui !== 'neu' || !hub) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const num = (v, d = 0) => Number(v).toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d });
  const base = location.protocol === 'https:' ? `${location.origin}/astro` : String(hub).replace(/\/+$/, '');
  const DAY = 86400;
  const LONG = 7000;
  const wday = (s, f = 'long') => new Date(s * 1000).toLocaleDateString(loc, { weekday: f });
  const clock = s => new Date(s * 1000).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const load = async bis => { const r = await fetch(`${base}/woche${bis ? `?bis=${Math.round(bis)}` : ''}`, { signal: AbortSignal.timeout(12000), cache: 'no-store' }); if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw new Error('off'); return r.json(); };
  const count = (v, d = 0) => `<span data-to="${v}" data-d="${d}">${num(0, d)}</span>`;
  const hours = m => (m >= 90 ? [m / 60, m < 600 ? 1 : 0, t('Stunden', 'hours')] : [m, 0, t('Minuten', 'minutes')]);

  // Eine Woche als sieben Säulen, die beste ist hell
  const bars = (days, get, best, label) => `<div class="wk-bars">${days.map((o, i) => { const v = get(o); const max = Math.max(...days.map(get)) || 1; return `<div class="${o === best ? 'is-best' : ''}"><em>${o === best ? label(v) : ''}</em><i style="--h:${Math.max(0.02, v / max).toFixed(3)};--i:${i}"></i><span>${wday(o.tag + 3600, 'short').replace('.', '')}</span></div>`; }).join('')}</div>`;

  const build = (w, prev) => {
    const out = [];
    const days = Array.from({ length: 7 }, (_, i) => { const tag = Math.floor((w.bis - 39600) / DAY) * DAY + 39600 - (6 - i) * DAY; return w.tage.find(o => o.tag === tag) || { tag, licht: 0, bis: null, strom: 0 }; });
    const since = w.seit && w.seit > w.von + DAY ? t(`Gezählt seit ${wday(w.seit)}`, `Counted since ${wday(w.seit)}`) : '';
    const range = f => new Date(f * 1000).toLocaleDateString(loc, { day: 'numeric', month: 'long' });
    out.push({ c: 'start', html: `<small>${range(w.von + DAY)} ${t('bis', 'to')} ${range(w.bis)}</small><h3>${t('Deine Woche zu Hause', 'Your week at home')}</h3><p>${since}</p>` });
    const top = w.lieder[0];
    if (top) {
      const [h, d, unit] = hours(w.musik);
      out.push({ c: 'song', html: `<div class="wk-disc" aria-hidden="true"><i></i></div><small>${t('Dein Lied der Woche', 'Your song of the week')}</small><h3>${esc(top[0])}</h3><p>${esc(top[1])} · ${t(`${top[2]} Minuten`, `${top[2]} minutes`)}</p>` });
      out.push({ c: 'music', html: `<small>${t('Musik lief', 'Music played for')}</small><h3 class="wk-big">${count(h, d)}<em>${unit}</em></h3><ol>${w.lieder.slice(0, 4).map(([a, b, m], i) => `<li style="--i:${i}"><b>${i + 1}</b><span>${esc(a)}<small>${esc(b)}</small></span><em>${m} min</em></li>`).join('')}</ol>` });
    }
    const late = days.filter(o => o.bis).sort((a, b) => (b.bis - b.tag) - (a.bis - a.tag))[0];
    if (late) out.push({ c: 'light', html: `<small>${t('Deine längste Lichtnacht', 'Your longest night of light')}</small><h3>${t(`${wday(late.tag + 3600)}, bis ${clock(late.bis)}`, `${wday(late.tag + 3600)}, until ${clock(late.bis)}`)}</h3>${bars(days, o => (o.bis ? Math.max(0.1, (o.bis - o.tag) / 3600 - 4) : 0), late, () => clock(late.bis))}<p>${t('So lange brannte an den Abenden noch Licht', 'How late the lights stayed on each evening')}</p>` });
    const kwh = days.reduce((a, o) => a + o.strom, 0);
    const most = [...days].sort((a, b) => b.strom - a.strom)[0];
    if (kwh > 0.01) {
      const before = (prev?.tage || []).reduce((a, o) => a + o.strom, 0);
      const full = prev?.seit && prev.seit < prev.von + DAY && before > 0.01;
      const diff = full ? Math.round((kwh / before - 1) * 100) : 0;
      out.push({ c: 'power', html: `<small>${t('Gemessener Strom', 'Measured power')}</small><h3 class="wk-big">${count(kwh, kwh < 10 ? 2 : 1)}<em>kWh</em></h3>${bars(days, o => o.strom, most, v => num(v, 2))}<p>${!full ? '' : Math.abs(diff) < 3 ? t('So viel wie in der Woche davor', 'Same as the week before') : diff < 0 ? t(`${-diff} % weniger als in der Woche davor`, `${-diff}% less than the week before`) : t(`${diff} % mehr als in der Woche davor`, `${diff}% more than the week before`)}</p>` });
    }
    if (w.bilder) {
      const [h, d, unit] = hours(w.sekunden / 60);
      out.push({ c: 'astro', html: `<small>${t(w.naechte === 1 ? 'Eine Nacht am Teleskop' : `${w.naechte} Nächte am Teleskop`, w.naechte === 1 ? 'One night at the telescope' : `${w.naechte} nights at the telescope`)}</small><h3 class="wk-big">${count(h, d)}<em>${t(`${unit} belichtet`, `${unit} exposed`)}</em></h3><p>${t(`${w.bilder} Bilder`, `${w.bilder} frames`)}${w.ziele.length ? ` · ${w.ziele.map(esc).join(', ')}` : ''}</p>` });
    }
    // Nur fertig bearbeitete Fotos, nie Rohbilder
    if (w.foto) out.push({ c: 'foto', html: `<img src="${base}/foto/${w.foto.id}" alt=""><small>${t('Dein schönstes Astrofoto', 'Your nicest astrophoto')}</small><h3>${esc(w.foto.name)}</h3><p>${esc(w.foto.info)}</p>` });
    if (out.length === 1) out.push({ c: 'start', html: `<h3>${t('Noch zu früh', 'Still too early')}</h3><p>${t('Ab jetzt zählt dein Zuhause mit. In ein paar Tagen gibt es hier etwas zu sehen.', 'Your home is counting from now on. Check back in a few days.')}</p>` });
    return out;
  };

  let dlg = null;
  async function open() {
    if (dlg) return;
    dlg = document.createElement('dialog');
    dlg.className = 'wk';
    dlg.setAttribute('aria-label', t('Deine Woche', 'Your week'));
    dlg.innerHTML = `<div class="wk-box is-start"><div class="wk-run"></div><button type="button" class="wk-x" aria-label="${t('Schließen', 'Close')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button><button type="button" class="wk-prev" aria-label="${t('Zurück', 'Back')}"></button><button type="button" class="wk-next" aria-label="${t('Weiter', 'Next')}"></button><div class="wk-page" aria-live="polite"><p>${t('Wird zusammengestellt…', 'Putting it together…')}</p></div></div>`;
    document.body.append(dlg);
    const me = dlg;
    const box = me.querySelector('.wk-box');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let list = [];
    let at = 0;
    let used = 0;
    let last = 0;
    let hold = false;
    let raf = 0;
    const end = () => { cancelAnimationFrame(raf); me.remove(); if (dlg === me) dlg = null; };
    me.addEventListener('close', end);
    me.querySelector('.wk-x').addEventListener('click', () => me.close());
    const show = i => {
      at = i;
      used = 0;
      box.className = `wk-box is-${list[i].c}`;
      me.querySelector('.wk-page').innerHTML = list[i].html;
      me.querySelectorAll('.wk-run i').forEach((e, k) => e.style.setProperty('--p', k < i ? 1 : 0));
    };
    const go = n => { if (!list.length) return; if (at + n >= list.length) me.close(); else show(Math.max(0, at + n)); };
    me.querySelector('.wk-next').addEventListener('click', () => go(1));
    me.querySelector('.wk-prev').addEventListener('click', () => go(-1));
    me.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); });
    // Finger drauf hält an
    box.addEventListener('pointerdown', () => { hold = true; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => box.addEventListener(n, () => { hold = false; }));
    const frame = T => {
      if (!me.isConnected) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, T - (last || T));
      last = T;
      if (hold || !list.length) return;
      used += dt;
      const k = still ? 1 : Math.min(1, used / 1400);
      me.querySelectorAll('[data-to]').forEach(e => { e.textContent = num(e.dataset.to * (1 - (1 - k) ** 3), Number(e.dataset.d)); });
      if (still) return; // ohne Bewegung blättert man selbst
      me.querySelectorAll('.wk-run i')[at]?.style.setProperty('--p', Math.min(1, used / LONG));
      if (used >= LONG && at < list.length - 1) show(at + 1);
    };
    me.showModal();
    try {
      const w = await load();
      const prev = await load(w.von).catch(() => null);
      if (!me.isConnected) return;
      list = build(w, prev);
      me.querySelector('.wk-run').innerHTML = list.map(() => '<i></i>').join('');
      show(0);
      raf = requestAnimationFrame(frame);
    } catch { if (me.isConnected) me.querySelector('.wk-page').innerHTML = `<h3>${t('Gerade nicht erreichbar', 'Not reachable right now')}</h3><p>${t('Der Astro-Sammler auf dem Umbrel antwortet nicht.', 'The collector on the Umbrel is not responding.')}</p>`; }
  }

  // Knopf auf der Startseite, nur am Ende der Woche
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'wk-chip';
  chip.innerHTML = `<i></i><span><b>${t('Deine Woche ist da', 'Your week is here')}</b><small>${t('Musik, Licht, Strom und Sterne in einer Minute', 'Music, light, power and stars in one minute')}</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
  chip.addEventListener('click', e => { e.stopPropagation(); open(); });
  // Erst zeigen, wenn der Sammler den Rückblick wirklich liefert
  let ready = false;
  let askedAt = 0;
  const place = () => {
    const d = new Date();
    const due = (d.getDay() === 0 && d.getHours() >= 17) || d.getDay() === 1;
    const home = document.querySelector('.dash-main .view[data-view="v0"] .card.k-summary2');
    if (due && !ready && Date.now() - askedAt > 6e5) { askedAt = Date.now(); load().then(() => { ready = true; place(); }).catch(() => {}); }
    if (due && ready && home) { if (chip.parentElement !== home) home.append(chip); } else chip.remove();
  };
  setTimeout(place, 3000);
  setInterval(place, 600000);
  window.HomePlanWeek = { open, build };
})();
