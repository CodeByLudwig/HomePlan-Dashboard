// Gewohnheiten: sucht im Homey-Verlauf Lichter, die von Hand fast täglich zur gleichen Zeit geschaltet werden, und schlägt einen Flow vor.
(() => {
  const F = window.HomePlanFlows;
  const H = window.HomePlanHistory;
  if (!F || !H) return;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const DAY = 86400000;
  const store = { get: () => { try { return JSON.parse(localStorage.getItem('hp_habits_off') || '[]'); } catch { return []; } }, add: k => { try { localStorage.setItem('hp_habits_off', JSON.stringify([...new Set([...store.get(), k])].slice(-60))); } catch {} } };
  const mins = T => { const d = new Date(T); return d.getHours() * 60 + d.getMinutes(); };
  // Nach Mitternacht zählt noch zum Vorabend
  const dayOf = T => new Date(T - 4 * 3600000).toDateString();
  const hhmm = m => `${String(Math.floor(((m + 1440) % 1440) / 60)).padStart(2, '0')}:${String((m + 1440) % 60).padStart(2, '0')}`;
  const WIN = 25;

  // Ein Gerät, ein Schaltzustand: dichtestes Zeitfenster suchen
  function cluster(ev, from) {
    const list = ev.map(e => ({ day: dayOf(e.t), m: (mins(e.t) - 240 + 1440) % 1440, dow: new Date(e.t - 4 * 3600000).getDay() })).sort((a, b) => a.m - b.m);
    const span = Math.min(21, Math.floor((Date.now() - from) / DAY));
    const daysIn = pick => { let n = 0; for (let i = 0; i < span; i++) if (pick(new Date(Date.now() - i * DAY - 4 * 3600000).getDay())) n++; return n; };
    let best = null;
    for (const [name, pick] of [['all', () => true], ['weekdays', d => d > 0 && d < 6]]) {
      const l = list.filter(x => pick(x.dow));
      const total = daysIn(pick);
      if (total < 5) continue;
      l.forEach((a, i) => {
        const w = l.slice(i).filter(b => b.m - a.m <= WIN * 2);
        const n = new Set(w.map(x => x.day)).size;
        const rate = n / total;
        if (n < 4 || rate < 0.6) return;
        const score = rate + (name === 'all' ? 0.05 : 0);
        if (!best || score > best.score) best = { score, n, total, days: name, m: (w[w.length >> 1].m + 240) % 1440 };
      });
    }
    return best;
  }
  async function analyse() {
    await F.prepare();
    const data = await H.load(21, ['onoff'], false);
    const found = [];
    F.devices().filter(d => F.kindOf(d) === 'light').forEach(d => {
      const h = data.homey.get(`${d.id}:onoff`);
      if (!h?.ev.length) return;
      // Was ein Flow oder eine Stimmung schaltet, ist schon automatisch
      const manual = h.ev.filter(e => { const o = H.origin(e); return !o || (o.kind !== 'flow' && o.kind !== 'mood'); });
      [true, false].forEach(v => {
        const c = cluster(manual.filter(e => e.v === v), Math.max(h.ev[0].t, Date.now() - 21 * DAY));
        if (c) found.push({ ...c, v, d });
      });
      // Kurz an und gleich wieder aus ist keine Gewohnheit, die man übernehmen will
      const [a, b] = found.slice(-2);
      if (a?.d === d && b?.d === d && a !== b && Math.abs(a.m - b.m) <= 30) found.splice(-2);
    });
    // Lichter mit gleicher Zeit gehören zusammen
    const groups = [];
    found.sort((a, b) => b.score - a.score).forEach(f => {
      const g = groups.find(x => x.v === f.v && x.days === f.days && Math.abs(x.m - f.m) <= 20);
      if (g) g.list.push(f.d); else groups.push({ ...f, list: [f.d] });
    });
    return groups.map(g => {
      const m = Math.round(g.m / 5) * 5;
      return { ...g, m, key: `${g.v}|${g.days}|${Math.round(g.m / 30)}|${g.list.map(d => d.id).sort().join()}` };
    }).filter(g => !store.get().includes(g.key)).slice(0, 3);
  }

  const box = document.createElement('section');
  box.className = 'n-habit';
  box.hidden = true;
  let list = [];
  const names = g => { const n = g.list.map(F.nameOf); return n.length > 2 ? `${n.slice(0, 2).join(', ')} ${t(`und ${n.length - 2} weitere`, `and ${n.length - 2} more`)}` : n.join(t(' und ', ' and ')); };
  const draw = () => {
    const g = list[0];
    box.hidden = !g;
    if (!g) return;
    box.innerHTML = `<div class="nh-ic"><svg class="n-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4l1.900 5.100L18 11l-5.100 1.900L11 18l-1.900-5.100L4 11l5.100-1.900z"/><path d="M19 3v4M17 5h4"/></svg></div>
      <div class="nh-txt"><b>${t('Mir ist etwas aufgefallen', 'I noticed something')}</b><span>${t(`Du schaltest ${esc(names(g))} ${g.days === 'weekdays' ? 'werktags ' : ''}meist gegen ${hhmm(g.m)} Uhr ${g.v ? 'an' : 'aus'} (an ${g.n} von ${g.total} Tagen). Soll ich das übernehmen?`, `You usually turn ${g.v ? 'on' : 'off'} ${esc(names(g))} around ${hhmm(g.m)}${g.days === 'weekdays' ? ' on weekdays' : ''} (${g.n} of ${g.total} days). Shall I take over?`)}</span></div>
      <div class="nh-acts"><button type="button" data-nh="no">${t('Nein danke', 'No thanks')}</button><button type="button" class="is-main" data-nh="yes">${t('Ja, zeig mal', 'Yes, show me')}</button></div>`;
  };
  const drop = () => { const g = list.shift(); if (g) store.add(g.key); draw(); };
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-nh]');
    if (!b) return;
    e.stopPropagation();
    if (b.dataset.nh === 'no') return drop();
    const g = list[0];
    const when = hhmm(g.m);
    const draft = F.build({ name: `${names(g)} ${g.v ? t('an', 'on') : t('aus', 'off')}`, trigger: { type: 'time', time: when, days: g.days === 'weekdays' ? 'weekdays' : undefined }, conditions: g.v ? [{ type: 'somebody_home' }] : [], actions: g.list.map(d => ({ type: g.v ? 'on' : 'off', device: d.id })) });
    const card = F.card(draft, { onDone: () => { store.add(g.key); list.shift(); setTimeout(draw, 5000); }, onDrop: drop });
    box.querySelector('.nh-acts').remove();
    box.append(card);
  });
  const mount = () => {
    const hero = document.querySelector('.dash-main .view[data-view="v0"]');
    if (hero && box.parentElement !== hero) hero.prepend(box);
  };
  const run = async () => {
    if (!window.MZ_DASH?.state?.token || !Object.keys(window.MZ_DASH.state.devices || {}).length) return false;
    try { list = await analyse(); mount(); draw(); } catch {}
    return true;
  };
  const wait = setInterval(async () => { if (await run()) { clearInterval(wait); setInterval(run, 6 * 3600000); } }, 6000);
  window.HomePlanHabits = { analyse, cluster, show: l => { list = l; mount(); draw(); } };
})();
