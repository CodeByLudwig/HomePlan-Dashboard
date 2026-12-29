// Gute-Nacht-Welle: Das Licht geht Raum für Raum aus, das Schlafzimmer zuletzt. Das 3D-Haus zeigt es live, danach kommen die Sterne.
// Aufruf aus runPreCheckAction('night') in js/smart-enhancements.js. Geschaltet wird auch, wenn das 3D-Haus nicht lädt.
(() => {
  const root = document.getElementById('hp-3d-root');
  if (document.documentElement.dataset.ui !== 'neu' || !root) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const dash = () => window.MZ_DASH;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const STEP = 1700;
  let run = 0;
  let box = null;

  // Namen der Einrichtung sind "Licht (Flur)", sonst zählt die Zone des Geräts
  const roomOf = d => /\(([^)]+)\)\s*$/.exec(d.name || '')?.[1] || d.name || '';
  const isBed = n => /schlaf|bed/i.test(n);
  const isOn = id => Boolean(dash()?.resolveKey?.(`${id}:onoff`));

  const sky = () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return `<svg class="gn-sky" viewBox="0 0 100 60" preserveAspectRatio="xMidYMin slice" aria-hidden="true">${Array.from({ length: 110 }, () => { const y = rnd(); return `<circle cx="${(rnd() * 100).toFixed(1)}" cy="${(y * y * 52).toFixed(1)}" r="${(0.06 + rnd() * 0.15).toFixed(2)}" style="--d:${(rnd() * 3).toFixed(1)}s"/>`; }).join('')}</svg>`;
  };
  const say = (head, text, rooms, at) => {
    box.querySelector('.gn-text b').textContent = head;
    box.querySelector('.gn-text span').textContent = text;
    box.querySelector('.gn-rooms').innerHTML = rooms.map((r, i) => `<i class="${i < at ? 'is-off' : i === at ? 'is-now' : ''}">${esc(r.name)}</i>`).join('');
  };
  // Haus etwas nach oben schieben, damit die Karte unten nichts verdeckt
  const lift = on => {
    if (typeof camera === 'undefined') return;
    const [w, h] = [root.clientWidth, root.clientHeight];
    if (on && w && h) camera.setViewOffset(w, h, 0, Math.round(h * 0.11), w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  const close = () => {
    if (box) lift(false);
    run++;
    box?.remove();
    box = null;
    document.body.classList.remove('n-night', 'n-night-done');
  };

  function start({ lamps, media, blinds, flows }) {
    const d = dash();
    if (!d || !lamps.length && !media.length) return false;
    close();
    const mine = run;
    const on = () => mine === run;
    // Nur Räume, in denen etwas an ist. Schlafzimmer zuletzt, damit der Weg ins Bett hell bleibt.
    const map = new Map();
    [...lamps, ...media].filter(x => isOn(x.id)).forEach(x => { const n = media.includes(x) ? d.state?.devices?.[x.id]?.zoneName || t('Fernseher und Musik', 'TV and music') : roomOf(x); if (!map.has(n)) map.set(n, { name: n, ids: [] }); map.get(n).ids.push(x.id); });
    const rooms = [...map.values()].sort((a, b) => isBed(a.name) - isBed(b.name));

    box = document.createElement('section');
    box.className = 'gn';
    box.setAttribute('role', 'status');
    box.innerHTML = `${sky()}<div class="gn-card"><div class="gn-text"><b></b><span></span></div><div class="gn-rooms"></div><button type="button">${t('Anhalten', 'Stop')}</button></div>`;
    let ended = false;
    box.querySelector('button').addEventListener('click', () => { const stopped = !ended; close(); if (stopped) window.showToast?.(t('Angehalten. Der Rest bleibt an.', 'Stopped. The rest stays on.')); });
    if (document.body.dataset.tab !== 'v5') document.querySelector('.nav button[data-view="v5"]')?.click();
    root.append(box);
    document.body.classList.add('n-night');
    say(t('Gute Nacht', 'Good night'), rooms.length ? t('Das Licht geht Raum für Raum aus', 'Lights go out room by room') : t('Es ist schon alles aus', 'Everything is already off'), rooms, -1);

    (async () => {
      // Auf das Haus warten, aber nicht ewig
      for (let i = 0; i < 24 && on() && !document.getElementById('hp-3d-loading')?.classList.contains('done'); i++) await wait(250);
      if (!on()) return;
      window.setCameraPreset?.('iso');
      lift(true);
      await wait(1200);
      if (!on()) return;
      blinds.forEach(b => { if (Number(d.resolveKey?.(`${b.id}:windowcoverings_set`) ?? 1) > 0.02) d.setCap(b.id, 'windowcoverings_set', 0); });
      for (let i = 0; i < rooms.length; i++) {
        if (!on()) return;
        say(rooms[i].name, t('wird dunkel', 'is going dark'), rooms, i);
        rooms[i].ids.forEach(id => d.setCap(id, 'onoff', false));
        await wait(STEP);
      }
      if (!on()) return;
      flows.forEach(f => d.triggerFlow(f));
      ended = true;
      document.body.classList.add('n-night-done');
      const left = [...lamps, ...media].filter(x => isOn(x.id));
      say(t('Gute Nacht', 'Good night'), left.length ? t(`Noch an: ${left.map(x => x.name).join(', ')}`, `Still on: ${left.map(x => x.name).join(', ')}`) : blinds.length ? t('Alles aus, Rollläden fahren zu', 'All off, blinds are closing') : t('Alles aus', 'All off'), rooms, rooms.length);
      box.querySelector('button').textContent = t('Schließen', 'Close');
      await wait(15000);
      if (on()) close();
    })().catch(e => { console.error('Gute Nacht:', e); if (on()) { rooms.forEach(r => r.ids.forEach(id => d.setCap(id, 'onoff', false))); flows.forEach(f => d.triggerFlow(f)); close(); } });
    return true;
  }
  window.HomePlanNight = { start, close, active: () => Boolean(box) };
})();
