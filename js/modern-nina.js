// Teleskop über N.I.N.A.: zeigt im Sternenhimmel, wohin das Teleskop schaut, wie die Aufnahme läuft und das letzte Bild.
// Ziele aus der Astro-Ampel gehen an den Bildplaner, in die Sequenz oder (nach Bestätigung) direkt ans Teleskop.
// Braucht in N.I.N.A. das Plugin "Advanced API" (v2, https://github.com/christian-photo/ninaAPI). Zwei Wege, in local/custom.js:
//   astro = { sammler: 'http://IP:8097' }   über den Astro-Sammler (umbrel/astro), geht auch über https
//   astro = { nina: 'http://IP:1888' }      direkt, nur im Heimnetz; die Adresse kann auch in den Einstellungen stehen
(() => {
  const S = window.HomePlanStars;
  const sky = window.HomePlanSky;
  if (document.documentElement.dataset.ui !== 'neu' || !S || !sky) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const RAD = Math.PI / 180;
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} return null; };
  const clean = a => { const m = /^(?:https?:\/\/)?([\w.-]+)(?::(\d{2,5}))?/.exec(String(a || '').trim()); return m ? `http://${m[1]}:${m[2] || 1888}` : ''; };
  const address = () => clean(ls('hp_nina') || window.HOMEPLAN_LOCAL?.astro?.nina);
  // Eine https-Seite darf keine http-Adresse abfragen, deshalb geht es dort nur über den Sammler
  const hub = window.HOMEPLAN_LOCAL?.astro?.sammler;
  const https = location.protocol === 'https:';
  const base = () => (hub ? `${https ? `${location.origin}/astro` : hub.replace(/\/+$/, '')}/nina` : https ? '' : address());
  // Der Sammler nimmt Befehle nur mit diesem Kopf an, fremde Webseiten können ihn nicht senden
  const ACT = /^\/(application|framing|sequence\/(set-target|start|stop)|equipment\/mount\/(slew|unpark))/;
  const call = async (path, q, ms = 6000) => {
    const u = `${base()}/v2/api${path}${q ? `?${new URLSearchParams(q)}` : ''}`;
    const r = await fetch(u, { signal: AbortSignal.timeout(ms), cache: 'no-store', headers: hub && ACT.test(path) ? { 'X-HomePlan': '1' } : {} });
    const d = await r.json();
    if (d.Success === false || d.StatusCode >= 400) throw new Error(d.Error || `Fehler ${d.StatusCode}`);
    return d.Response;
  };
  const WHY = [
    [/mount not connected/i, t('Die Montierung ist in N.I.N.A. nicht verbunden.', 'The mount is not connected in N.I.N.A.')], [/mount parked/i, t('Das Teleskop ist geparkt.', 'The telescope is parked.')],
    [/already running/i, t('Die Sequenz läuft schon.', 'The sequence is already running.')], [/not initialized/i, t('Öffne in N.I.N.A. einmal den Sequenzer.', 'Open the sequencer in N.I.N.A. once.')],
    [/index|range/i, t('In deiner Sequenz fehlt ein Ziel-Block. Füge in N.I.N.A. einen hinzu.', 'Your sequence has no target container. Add one in N.I.N.A.')]
  ];
  const why = e => (WHY.find(([r]) => r.test(e.message)) || [0, /abort|timeout|fetch/i.test(`${e.name} ${e.message}`) ? t('N.I.N.A. antwortet nicht.', 'N.I.N.A. does not answer.') : `${t('N.I.N.A. meldet', 'N.I.N.A. says')}: ${e.message}`])[1];

  // ── Abfragen ────────────────────────────────────────────────────────────
  const st = { ok: false, mount: null, cam: null, guide: null, seq: null, count: 0, img: null, shot: '' };
  let turn = 0;
  let missed = 0;
  let timer = 0;
  const readSeq = root => {
    const o = { running: false, target: '', step: '', done: 0, all: 0, targets: 0 };
    const walk = (list, target) => (Array.isArray(list) ? list : []).forEach(i => {
      const name = String(i.Name || '').replace(/_Container$/, '');
      if (i.Target) o.targets++;
      const mine = i.Target ? i.Target.TargetName || name : target;
      if (i.Status === 'RUNNING') {
        o.running = true;
        if (mine) o.target = mine;
        const its = i.Iterations ?? i.Conditions?.find?.(c => c.Iterations)?.Iterations;
        if (its) { o.all = its; o.done = i.CompletedIterations ?? i.Conditions?.find?.(c => c.Iterations)?.CompletedIterations ?? 0; }
        if (!i.Items?.length) o.step = name;
      }
      walk(i.Items, mine);
    });
    walk(root, '');
    return o;
  };
  async function poll() {
    clearTimeout(timer);
    if (!base() || document.hidden) { timer = setTimeout(poll, 5000); return; }
    const was = st.ok;
    try {
      if (!st.ok) await call('/version', null, 4000);
      const soft = p => p.catch(() => null);
      const [m, c, g] = await Promise.all([call('/equipment/mount/info'), soft(call('/equipment/camera/info')), soft(call('/equipment/guider/info'))]);
      missed = 0;
      Object.assign(st, { ok: true, mount: m?.Connected ? m : null, cam: c?.Connected ? c : null, guide: g?.Connected ? g : null });
      if (turn++ % 3 === 0 || !was) {
        const [q, n] = await Promise.all([soft(call('/sequence/state', null, 9000)), soft(call('/image-history', { count: true }))]);
        st.seq = q ? readSeq(q) : null;
        const count = Number(n) || 0;
        if (count && (count !== st.count || !st.img)) {
          const last = await soft(call('/image-history', { index: count - 1 }));
          st.img = (Array.isArray(last) ? last[0] : last) || null;
          st.shot = `${base()}/v2/api/image/${count - 1}?${new URLSearchParams({ stream: true, resize: true, autoPrepare: true, quality: 80 })}`;
        }
        if (!count) { st.img = null; st.shot = ''; }
        st.count = count;
      }
      // Eine verpasste Antwort heißt noch nicht, dass N.I.N.A. aus ist
    } catch { if (++missed >= 3 || !st.ok) Object.assign(st, { ok: false, mount: null, cam: null, guide: null, seq: null }); }
    const k = st.mount?.Coordinates;
    const ra = k?.RADegrees ?? (st.mount ? st.mount.RightAscension * 15 : 0);
    const next = st.mount ? { ra, dec: k?.Dec ?? st.mount.Declination, now: (k?.Epoch || st.mount.EquatorialSystem) !== 'J2000', slewing: Boolean(st.mount.Slewing) } : null;
    if (JSON.stringify(next) !== JSON.stringify(S.scope)) { S.scope = next; window.HomePlanFast?.wake(); }
    draw();
    // Der Sammler antwortet immer sofort. Ohne ihn bei ausgeschaltetem N.I.N.A. nur einmal je Minute nachsehen
    timer = setTimeout(poll, st.mount?.Slewing ? 1200 : st.ok ? 4000 : hub ? 8000 : S.on ? 15000 : 60000);
  }

  // ── Anzeige ─────────────────────────────────────────────────────────────
  const box = document.createElement('div');
  box.className = 'as-nina';
  box.hidden = true;
  document.querySelector('.n3-stars .as-sel')?.after(box);
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'n-astro n-tele';
  card.hidden = true;
  let sel = null; // gewähltes Ziel im Himmel
  let ask = null; // wartet auf Bestätigung: { text, label, run }
  let note = '';
  let busy = false;
  let centering = 0; // bis dahin zentriert N.I.N.A. vielleicht noch, solange bleibt "Stopp" sichtbar
  const near = () => {
    if (!st.mount || !S.scope) return '';
    const o = S.nearest(S.scope);
    return o ? o.name : '';
  };
  const facts = () => {
    const l = [];
    if (st.cam && Number.isFinite(Number(st.cam.Temperature))) l.push(`${t('Kamera', 'Camera')} ${Math.round(st.cam.Temperature)}°`);
    const rms = st.guide?.RMSError?.Total?.Arcseconds;
    if (rms > 0) l.push(`${t('Nachführung', 'Guiding')} ${rms.toFixed(2).replace('.', en ? '.' : ',')}″`);
    const flip = st.mount?.TimeToMeridianFlip;
    if (flip > 0 && flip < 3 && st.seq?.running) l.push(`${t('Meridian in', 'Meridian in')} ${flip < 1 ? `${Math.round(flip * 60)} min` : `${flip.toFixed(1).replace('.', en ? '.' : ',')} h`}`);
    if (st.img?.HFR > 0) l.push(`HFR ${st.img.HFR.toFixed(2).replace('.', en ? '.' : ',')}`);
    return l.join(' · ');
  };
  const headline = () => {
    const q = st.seq;
    if (st.mount?.Slewing) return t('Teleskop fährt', 'Telescope is slewing');
    if (q?.running) return `${t('Nimmt auf', 'Imaging')}${q.target ? `: ${q.target}` : ''}${q.all ? `, ${t('Bild', 'frame')} ${Math.min(q.done + 1, q.all)} ${t('von', 'of')} ${q.all}` : ''}`;
    if (!st.mount) return t('N.I.N.A. läuft, Teleskop nicht verbunden', 'N.I.N.A. is running, telescope not connected');
    if (st.mount.AtPark) return t('Teleskop geparkt', 'Telescope parked');
    return `${t('Teleskop bereit', 'Telescope ready')}${near() ? `, ${t('zeigt auf', 'pointing at')} ${near()}` : ''}`;
  };
  const target = () => (sel?.kind === 'dso' ? sel : null);
  const button = (k, l, main) => `<button type="button" data-nina="${k}"${main ? ' class="is-main"' : ''}${busy ? ' disabled' : ''}>${l}</button>`;
  let html = '';
  function draw() {
    const set = Boolean(base());
    box.hidden = !st.ok && !set;
    const o = target();
    const moving = st.mount?.Slewing;
    let h;
    if (!st.ok) h = `<div class="nn-top"><i class="nn-dot"></i><b>${t('N.I.N.A. ist nicht erreichbar', 'N.I.N.A. is not reachable')}</b></div>`;
    else {
      const acts = ask ? button('yes', esc(ask.label), true) + button('no', t('Abbrechen', 'Cancel'))
        : (moving ? '' : (o ? button('frame', t('Im Bildplaner öffnen', 'Open in framing'), true) + button('seq', t('In die Sequenz', 'To sequence')) + (st.mount ? button('slew', t('Hinfahren', 'Slew')) : '') : '')
          + (st.mount?.AtPark ? button('unpark', t('Entparken', 'Unpark')) : '')
          + (!o && st.mount && !st.mount.AtPark ? button('look', t('Zeig mir wo', 'Show me where')) : '')
          + (!o && st.seq && !st.seq.running && st.seq.targets ? button('start', t('Sequenz starten', 'Start sequence')) : ''))
          + (!o && !moving && st.seq?.running ? button('halt', t('Sequenz anhalten', 'Stop sequence')) : '');
      h = `<div class="nn-top"><i class="nn-dot is-on${st.seq?.running || moving ? ' is-busy' : ''}"></i><div><b>${esc(headline())}</b><small>${esc(facts())}</small></div>${st.shot ? `<button type="button" class="nn-shot" data-nina="shot" aria-label="${t('Letztes Bild groß zeigen', 'Show last image')}"><img alt="" src="${esc(`${st.shot}&size=240x160`)}"></button>` : ''}</div>
        ${moving || Date.now() < centering ? `<button type="button" class="nn-stop" data-nina="stop">${t('Stopp', 'Stop')}</button>` : ''}
        ${ask || note ? `<p role="status">${esc(ask ? ask.text : note)}</p>` : ''}${acts ? `<div class="nn-acts">${acts}</div>` : ''}`;
    }
    if (h !== html) { html = h; box.innerHTML = h; if (S.on) S.refit(); }
    const show = st.ok && (st.seq?.running || st.mount?.Slewing || (st.mount && !st.mount.AtPark));
    if (show) {
      const c = `${st.shot ? `<img class="na-pic" alt="" src="${esc(`${st.shot}&size=900x600`)}">` : ''}<span class="na-txt"><small class="na-kick"><i class="nn-dot is-on" aria-hidden="true"></i>${t('Teleskop', 'Telescope')}</small><b>${esc(headline())}</b><small>${esc(facts())}</small></span>`;
      if (card.dataset.c !== c) { card.dataset.c = c; card.innerHTML = c; }
    }
    card.hidden = !show;
    if (!hub) S.slot(card); // mit Sammler zeigt die Astro-Zentrale den Stand selbst
  }
  card.addEventListener('click', async e => { e.stopPropagation(); await S.enter(); S.lookAt(S.scope); });
  document.addEventListener('hp-star', e => { sel = e.detail; ask = null; note = ''; draw(); });

  // ── Befehle ─────────────────────────────────────────────────────────────
  // Hinfahren nur nachts und nur zu Zielen, die hoch genug stehen
  const blocked = o => {
    const now = Date.now();
    if (sky.sun(now).alt / RAD > -4) return t('Es ist noch nicht dunkel. Zum Schutz vor der Sonne fährt das Teleskop von hier aus nur nachts.', 'It is not dark yet. To protect against the sun, slewing from here works at night only.');
    const alt = S.place(o.ra, o.dec, now).alt / RAD;
    if (alt < 15) return t(`${o.name} steht gerade nur ${Math.round(alt)}° hoch. Das ist zu tief.`, `${o.name} is only ${Math.round(alt)}° up right now. That is too low.`);
    return '';
  };
  const DO = {
    frame: async o => { await call('/application/switch-tab', { tab: 'framing' }).catch(() => {}); await call('/framing/set-coordinates', { RAangle: o.ra, DECangle: o.dec }); return t(`${o.name} liegt jetzt im Bildplaner von N.I.N.A.`, `${o.name} is now in the N.I.N.A. framing assistant.`); },
    seq: async o => { await call('/sequence/set-target', { name: o.name, ra: o.ra, dec: o.dec, rotation: 0, index: 0 }); return t(`${o.name} ist jetzt das erste Ziel in deiner Sequenz.`, `${o.name} is now the first target of your sequence.`); },
    slew: async o => { const b = blocked(o); if (b) return b; await call('/equipment/mount/slew', { ra: o.ra, dec: o.dec, center: Boolean(st.cam), waitForResult: false }); if (st.cam) centering = Date.now() + 120000; return st.cam ? t(`Fährt zu ${o.name} und zentriert.`, `Slewing to ${o.name} and centering.`) : t(`Fährt zu ${o.name}.`, `Slewing to ${o.name}.`); },
    unpark: async () => { await call('/equipment/mount/unpark'); return t('Wird entparkt.', 'Unparking.'); },
    start: async () => { await call('/sequence/start', { skipValidation: false }); return t('Sequenz gestartet.', 'Sequence started.'); },
    halt: async () => { await call('/sequence/stop'); return t('Sequenz wird angehalten.', 'Stopping the sequence.'); },
    stop: async () => { await call('/equipment/mount/slew/stop'); centering = 0; return t('Angehalten.', 'Stopped.'); }
  };
  const run = async (k, o) => {
    ask = null;
    note = t('Einen Moment…', 'One moment…');
    busy = k !== 'stop';
    draw();
    try { note = await DO[k](o); } catch (e) { note = why(e); }
    busy = false;
    draw();
    setTimeout(poll, 500);
  };
  const ASK = {
    seq: o => (st.seq?.running ? { text: t('Die Sequenz läuft gerade. Das erste Ziel wirklich ersetzen?', 'The sequence is running. Really replace the first target?'), label: t('Ziel ersetzen', 'Replace target') } : null) || { text: t(`Ersetzt das erste Ziel in deiner Sequenz durch ${o.name}.`, `Replaces the first target of your sequence with ${o.name}.`), label: t('Ziel ersetzen', 'Replace target') },
    slew: o => ({ text: `${t(`Das Teleskop fährt jetzt wirklich zu ${o.name}. Ist der Weg frei?`, `The telescope will really move to ${o.name}. Is the way clear?`)}${st.seq?.running ? ` ${t('Achtung: Die Sequenz läuft noch.', 'Careful: the sequence is still running.')}` : ''}`, label: t('Ja, hinfahren', 'Yes, slew') }),
    unpark: () => ({ text: t('Teleskop entparken? Danach kann es sich bewegen.', 'Unpark the telescope? It can move afterwards.'), label: t('Entparken', 'Unpark') }),
    start: () => ({ text: t('Startet die Sequenz in N.I.N.A. Das Teleskop kann sich dann bewegen.', 'Starts the sequence in N.I.N.A. The telescope may move.'), label: t('Sequenz starten', 'Start sequence') }),
    halt: () => ({ text: t('Laufende Aufnahme wirklich anhalten?', 'Really stop imaging?'), label: t('Ja, anhalten', 'Yes, stop') })
  };
  box.addEventListener('click', e => {
    const k = e.target.closest('[data-nina]')?.dataset.nina;
    if (!k) return;
    const o = target();
    if (k === 'no') { ask = null; note = ''; draw(); } else if (k === 'yes') { const a = ask; if (a) run(a.k, a.o); } else if (k === 'shot') big();
    else if (k === 'look') S.lookAt(S.scope);
    else if (k === 'slew' && blocked(o)) { note = blocked(o); draw(); } else if (ASK[k]) { ask = { ...ASK[k](o), k, o }; draw(); } else run(k, o);
  });
  const big = () => {
    const d = document.createElement('dialog');
    d.className = 'nn-big';
    const i = st.img || {};
    d.innerHTML = `<img alt="${t('Letztes Bild vom Teleskop', 'Last image from the telescope')}" src="${esc(`${st.shot}&size=1600x1066`)}"><p>${esc([i.TargetName, i.ExposureTime ? `${i.ExposureTime} s` : '', i.Filter, i.Stars ? `${i.Stars} ${t('Sterne', 'stars')}` : ''].filter(Boolean).join(' · '))}</p><button type="button">${t('Schließen', 'Close')}</button>`;
    d.addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
  };

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-starcfg');
  if (after && !hub && !https) {
    const s = document.createElement('div');
    s.className = 'section n-wall n-ninacfg';
    s.innerHTML = `<div class="section-title"><span>${t('Teleskop (N.I.N.A.)', 'Telescope (N.I.N.A.)')}</span></div>
      <label class="nw-row"><span><b>${t('Adresse des Astro-PCs', 'Address of the astro PC')}</b><small>${t('In N.I.N.A. muss das Plugin „Advanced API“ an sein', 'The “Advanced API” plugin must be enabled in N.I.N.A.')}</small></span><input type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="192.168.178.50"></label>
      <button type="button" class="nw-test" data-n="find">${t('Im Heimnetz suchen', 'Search home network')}</button>
      <button type="button" class="nw-test" data-n="test">${t('Verbindung testen', 'Test connection')}</button><div class="nw-note" role="status"></div>`;
    const input = s.querySelector('input');
    const say = x => { s.querySelector('.nw-note').textContent = x; };
    input.value = address().replace('http://', '').replace(':1888', '');
    const test = async () => {
      if (!address()) return say(t('Trag zuerst die Adresse ein.', 'Enter the address first.'));
      say(t('Teste…', 'Testing…'));
      try { const v = await call('/version', null, 5000); say(t(`Verbunden mit N.I.N.A. (Advanced API ${v}).`, `Connected to N.I.N.A. (Advanced API ${v}).`)); poll(); } catch { say(t('Keine Antwort. Läuft N.I.N.A. und ist das Plugin an? Manchmal blockt auch die Windows-Firewall Port 1888.', 'No answer. Is N.I.N.A. running with the plugin enabled? The Windows firewall may block port 1888.')); }
      return undefined;
    };
    input.addEventListener('change', () => { ls('hp_nina', input.value.trim() ? clean(input.value) : ''); st.ok = false; test(); });
    s.addEventListener('click', async e => {
      const b = e.target.closest('[data-n]');
      if (!b) return;
      if (b.dataset.n === 'test') { test(); return; }
      // Nur das eigene Heimnetz und nur auf Knopfdruck
      const net = /^(192\.168|10\.\d+|172\.(?:1[6-9]|2\d|3[01]))\.\d+(?=\.\d+$)/.exec(location.hostname)?.[0] || /^http:\/\/(\d+\.\d+\.\d+)\.\d+/.exec(address())?.[1];
      if (!net) { say(t('Öffne das Dashboard über die Adresse im Heimnetz, dann klappt die Suche.', 'Open the dashboard via its home network address to search.')); return; }
      b.disabled = true;
      let hit = '';
      const list = Array.from({ length: 254 }, (_, i) => `${net}.${i + 1}`);
      for (let i = 0; i < list.length && !hit; i += 40) {
        say(`${t('Suche', 'Searching')}… ${Math.round(i / 254 * 100)} %`);
        await Promise.all(list.slice(i, i + 40).map(ip => fetch(`http://${ip}:1888/v2/api/version`, { signal: AbortSignal.timeout(1800) }).then(r => r.json()).then(d => { if (d?.Success && d.Type === 'API') hit = ip; }).catch(() => {})));
      }
      b.disabled = false;
      if (!hit) { say(t('Nichts gefunden. N.I.N.A. muss dafür laufen.', 'Nothing found. N.I.N.A. must be running.')); return; }
      input.value = hit;
      ls('hp_nina', clean(hit));
      test();
    });
    after.after(s);
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  setTimeout(poll, 3000);
  window.HomePlanNina = { state: st, poll, readSeq, call, base, headline, facts };
})();
