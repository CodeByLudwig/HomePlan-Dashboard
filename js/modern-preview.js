// Stimmungen anprobieren: zeigt im 3D-Haus, wie eine Stimmung oder ein Flow aussehen würde. Geschaltet wird erst nach "Jetzt schalten".
// Wie bei der Zeitreise sind solange alle Funktionen stillgelegt, die den echten Zustand ins Haus schreiben oder Geräte schalten.
(() => {
  const root = document.getElementById('hp-3d-root');
  const dock = document.getElementById('top-overlay');
  if (document.documentElement.dataset.ui !== 'neu' || !root || !dock) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const svg = p => `<svg class="n3-i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const EYE = svg('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>');
  let ask = true;
  try { ask = localStorage.getItem('hp_preview') !== '0'; } catch {}
  const dash = () => window.MZ_DASH;
  const devs = () => dash()?.state?.devices || {};
  const capOf = (id, c) => devs()[id]?.capabilitiesObj?.[c]?.value;

  // ── Was würde passieren? Plan: Gerät → { onoff, dim, pos, hex }, dazu Texte für alles ohne Licht ──
  const hue = (h, s) => (typeof hsvToHex === 'function' ? hsvToHex(h, s, 1) : '#ffd27a');
  const white = x => (x >= 0.7 ? '#ffcb88' : x <= 0.3 ? '#e0f2fe' : '#fff4dc');
  let home = null;
  let zones = {};
  const load = () => (home ||= Promise.all(['/api/manager/flow/flow', '/api/manager/moods/mood', '/api/manager/zones/zone'].map(p => dash().restApi(p).catch(() => ({}))))
    .then(([flows, moods, z]) => { zones = z || {}; setTimeout(() => { home = null; }, 300000); return { flows: flows || {}, moods: moods || {}, zones }; }));
  const add = (plan, id, v) => plan.dev.set(id, { ...plan.dev.get(id), ...v });
  const moodPlan = m => {
    const plan = { dev: new Map(), more: [] };
    Object.entries(m.devices || {}).forEach(([id, d]) => {
      const s = d.state || {};
      const v = {};
      if (typeof s.onoff === 'boolean') v.onoff = s.onoff;
      if (typeof s.dim === 'number') v.dim = s.dim;
      if (typeof s.windowcoverings_set === 'number') v.pos = s.windowcoverings_set;
      if (s.light_mode === 'temperature') v.hex = white(s.light_temperature ?? 0.5); else if (typeof s.light_hue === 'number') v.hex = hue(s.light_hue, s.light_saturation ?? 1);
      add(plan, id, v);
    });
    return plan;
  };
  const flowPlan = (h, id, plan = { dev: new Map(), more: [] }, depth = 0) => {
    const f = h.flows[id];
    if (!f || depth > 3) { plan.unknown = true; return plan; }
    const wait = a => (a.delay?.enabled ? Number(a.delay.number) * Number(a.delay.multiplier || 1) : 0);
    (f.actions || []).filter(a => a.group !== 'else').sort((a, b) => wait(a) - wait(b)).forEach(a => {
      const [, kind, target, cmd] = /^homey:(device|zone|manager):([^:]+):(.+)$/.exec(a.id) || [];
      const x = a.args || {};
      const d = devs()[target];
      if (kind === 'manager') {
        if (target === 'flow' && x.flow?.id) return flowPlan(h, x.flow.id, plan, depth + 1);
        // Anwesenheit und Alarm: hier soll nichts zwischen Tippen und Wirkung stehen
        if (target === 'presence' || target === 'logic' || target === 'alarms') plan.direct = true;
        if (x.mood?.id && h.moods[x.mood.id]) moodPlan(h.moods[x.mood.id]).dev.forEach((v, k) => add(plan, k, v));
        return undefined;
      }
      if (kind === 'zone') {
        if (!/turn_(on|off)|^(on|off)$/.test(cmd)) return undefined;
        const inZone = z => { for (let i = 0; z && i < 12; i++) { if (z === target) return true; z = h.zones[z]?.parent; } return false; };
        Object.values(devs()).filter(q => inZone(q.zone) && q.capabilitiesObj?.onoff && (q.virtualClass || q.class) === 'light').forEach(q => add(plan, q.id, { onoff: /on$/.test(cmd) }));
        return undefined;
      }
      if (!d) return undefined;
      const num = c => (typeof x[c] === 'number' ? x[c] : typeof Object.values(x)[0] === 'number' ? Object.values(x)[0] : null);
      if (cmd === 'on' || cmd === 'off') add(plan, target, { onoff: cmd === 'on' });
      else if (cmd === 'toggle') add(plan, target, { onoff: !(plan.dev.get(target)?.onoff ?? capOf(target, 'onoff')) });
      else if (cmd === 'dim' && num('dim') !== null) add(plan, target, { dim: num('dim'), onoff: num('dim') > 0 });
      else if (/hue/.test(cmd) && num('hue') !== null) add(plan, target, { hex: hue(num('hue'), capOf(target, 'light_saturation') || 1) });
      else if (/light_temperature|^temperature$/.test(cmd) && num('light_temperature') !== null) add(plan, target, { hex: white(num('light_temperature')) });
      else if (/windowcoverings_set/.test(cmd) && num('windowcoverings_set') !== null) add(plan, target, { pos: num('windowcoverings_set') });
      else if (cmd === 'launch_app') plan.more.push([target, `${d.name}: ${x.application?.name || 'App'}`]);
      else if (cmd === 'volume_set') { plan.more = plan.more.filter(m => m[0] !== `${target}v`); plan.more.push([`${target}v`, `${d.name}: ${t('Lautstärke', 'volume')} ${Math.round(num('volume_set') * 100)} %`]); } else if (/pause/.test(cmd)) plan.more.push([target, `${d.name}: ${t('Pause', 'pause')}`]);
      return undefined;
    });
    return plan;
  };
  // Gerät im Homey → Geräte im 3D-Haus
  const shapes = id => {
    if (typeof deviceMapping === 'undefined') return [];
    return Object.keys(deviceMapping).filter(k => deviceObjects[k] && parseMappingTarget(deviceMapping[k])?.rawId === id);
  };
  const mapped = id => Object.values(typeof deviceMapping !== 'undefined' ? deviceMapping : dash()?.state?.mapping || {}).some(v => String(v).endsWith(id));
  const isLamp = id => (devs()[id]?.virtualClass || devs()[id]?.class) === 'light';
  const worth = p => p && !p.direct && !p.unknown && [...p.dev.keys()].some(isLamp);

  const setAll = async m => {
    for (const [id, d] of Object.entries(m.devices || {})) {
      const s = d.state || {};
      const list = ['onoff', 'light_mode', ...(s.light_mode === 'temperature' ? ['light_temperature'] : ['light_hue', 'light_saturation']), 'dim', 'windowcoverings_set'];
      for (const c of s.onoff === false ? ['onoff'] : list) if (s[c] !== undefined && s[c] !== null && devs()[id]?.capabilitiesObj?.[c]) await dash().setCap(id, c, s[c]);
    }
  };
  const ofFlow = (h, ref, name) => ({ key: `f:${ref}`, name: name || h.flows[ref.replace(/^basic:/, '')]?.name, plan: flowPlan(h, ref.replace(/^basic:/, '')), run: () => dash().triggerFlow(ref) });
  const ofMixer = m => {
    const list = window.HomePlanAI?.moodPlan?.(m.id);
    if (!list) return null;
    return { key: `x:${m.id}`, name: m.label, grad: m.grad, plan: { dev: new Map(list.map(l => [l.id, { ...l.caps, hex: l.hex }])), more: [] }, run: () => window.HomePlanAI.moodRun(m.id) };
  };
  const all = h => {
    const zone = m => h.zones[m.zone]?.name || '';
    const moods = Object.values(h.moods).map(m => ({ key: `m:${m.id}`, name: m.name, note: zone(m), plan: moodPlan(m), run: () => setAll(m) }));
    const refs = [...new Map([...document.querySelectorAll('.view [data-flowrun^="basic:"]')].map(b => [b.dataset.flowrun, b.textContent.trim()]))];
    const flows = refs.map(([r, n]) => ofFlow(h, r, n)).filter(f => worth(f.plan));
    const mixer = (window.HomePlanAI?.moods?.() || []).map(ofMixer).filter(Boolean);
    return [...flows, ...moods, ...mixer];
  };

  // ── Feld ────────────────────────────────────────────────────────────────
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-preview';
  btn.className = 'dock-btn';
  btn.title = t('Stimmungen anprobieren, ohne etwas zu schalten', 'Try moods without switching anything');
  btn.innerHTML = `<span class="btn-icon">${EYE}</span><span class="btn-text">${t('Anprobe', 'Try moods')}</span>`;
  dock.querySelector('.n3-menu')?.prepend(btn);
  const bar = document.createElement('section');
  bar.className = 'n3-time n3-try';
  bar.hidden = true;
  bar.setAttribute('aria-label', t('Stimmung anprobieren', 'Try a mood'));
  bar.innerHTML = `<div class="ty-head" role="status"><b></b><span></span></div><ul class="ty-list"></ul><div class="ty-picks" role="group" aria-label="${t('Stimmungen', 'Moods')}"></div>
    <div class="ty-acts"><button type="button" data-ty="no">${t('Abbrechen', 'Cancel')}</button><button type="button" class="tm-now" data-ty="go">${t('Jetzt schalten', 'Switch now')}</button></div>`;
  root.append(bar);
  const $ = s => bar.querySelector(s);

  let on = false;
  let cur = null;
  let list = [];
  let job = 0;
  let idle = 0;
  const saved = {};
  const old = new Map(); // Farben und Helligkeit vor der Anprobe
  const FREEZE = ['applyDeviceState', 'applyHomeyDevices', 'applyHomeAssistantEntities', 'applyUnmappedLightsOff', 'saveDeviceStatesToCache', 'debounceSaveDeviceStates', 'toggleDevice', 'openControlCard', 'setAllLights'];
  const freeze = () => FREEZE.forEach(n => { if (typeof window[n] === 'function') { saved[n] = window[n]; window[n] = () => {}; } });
  const tint = (o, hex) => {
    const c = parseInt(hex.slice(1), 16);
    o.currentColor = hex;
    o.data.color = c;
    [o.light, o.fillLight, o.glowMat, o.haloMat].forEach(m => m?.color?.setHex(c));
    if (o.data.type === 'nanoleaf') o.glowMesh?.traverse(m => { if (m.isMesh && m.material && (m.userData.isBar || m.userData.isBacklight)) m.material.color.setHex(c); });
  };
  const colored = (k, o) => k !== 'az_wandlicht' && ['led', 'nanoleaf'].includes(o.data.type);
  const back = () => {
    old.forEach((v, k) => {
      const o = deviceObjects[k];
      if (!o) return;
      if (colored(k, o) && v.hex) tint(o, v.hex);
      o.currentColor = v.cur;
      o.dim = v.dim;
      saved.applyDeviceState(k, v.on, v.text);
      o.badge?.classList.remove('is-try');
    });
    old.clear();
  };
  const thaw = () => {
    FREEZE.forEach(n => { if (saved[n]) { window[n] = saved[n]; delete saved[n]; } });
    Object.values(deviceObjects).forEach(o => { o._hasApplied = false; });
    try { applyHomeyDevices(homeyRawDevicesById); } catch {}
    try { applyHomeAssistantEntities(haEntitiesById); } catch {}
    window.syncAllBridgesOnce?.();
  };
  const pct = v => `${Math.round(v * 100)} %`;
  const paint = () => {
    if (typeof deviceObjects === 'undefined' || !saved.applyDeviceState) return;
    back();
    cur?.plan.dev.forEach((v, id) => shapes(id).forEach(k => {
      const o = deviceObjects[k];
      old.set(k, { on: o.data.on, dim: o.dim, cur: o.currentColor, hex: o.data.color !== undefined ? `#${o.data.color.toString(16).padStart(6, '0')}` : null, text: o._lastCustomText ?? null });
      const go = v.onoff ?? (v.pos !== undefined ? v.pos > 0.02 : o.data.on);
      if (v.dim !== undefined) o.dim = v.dim;
      if (v.pos !== undefined) o.dim = v.pos;
      if (go && v.hex && colored(k, o)) tint(o, v.hex);
      saved.applyDeviceState(k, go, go && typeof o.dim === 'number' && o.data.type !== 'tv' ? `${Math.round(o.dim * 100)}%` : null);
      o.badge?.classList.add('is-try');
    }));
    window.HomePlanFast?.wake(2500);
  };
  const line = (id, v) => {
    const isOn = capOf(id, 'onoff');
    const dim = capOf(id, 'dim');
    const place = zones[devs()[id]?.zone]?.name || devs()[id]?.zoneName || '';
    const name = `${esc(devs()[id]?.name || '?')}${place ? `<small>${esc(place)}</small>` : ''}`;
    let text;
    let same = false;
    if (v.pos !== undefined) { text = v.pos < 0.02 ? t('zu', 'closed') : v.pos > 0.98 ? t('offen', 'open') : `${pct(v.pos)} ${t('offen', 'open')}`; same = Math.abs((capOf(id, 'windowcoverings_set') ?? -1) - v.pos) < 0.02; } else if (v.onoff === false) { text = t('aus', 'off'); same = isOn === false; } else {
      text = `${t('an', 'on')}${v.dim !== undefined && isLamp(id) ? `, ${pct(v.dim)}` : ''}`;
      same = isOn === true && (v.dim === undefined || Math.abs((dim ?? -1) - v.dim) < 0.02) && !v.hex;
    }
    return `<li class="${v.onoff === false || v.pos !== undefined ? '' : 'is-on'}${same ? ' is-same' : ''}"${v.hex && v.onoff !== false ? ` style="--c:${v.hex}"` : ''}><i></i><b>${name}</b><span>${same ? t('bleibt so', 'unchanged') : text}</span></li>`;
  };
  const text = state => {
    $('.ty-head b').textContent = cur ? cur.name : t('Welche Stimmung?', 'Which mood?');
    $('.ty-head span').textContent = state || (cur ? t('Nur Vorschau. Noch ist nichts geschaltet.', 'Preview only. Nothing has been switched yet.') : t('Antippen und im Haus ansehen. Geschaltet wird erst, wenn du es sagst.', 'Tap one to see it in the house. Nothing switches until you say so.'));
    $('.ty-list').innerHTML = cur ? [...cur.plan.dev].map(([id, v]) => line(id, v)).join('') + cur.plan.more.map(m => `<li class="is-more"><i></i><b>${esc(m[1])}</b></li>`).join('') : '';
    bar.querySelectorAll('[data-try]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.try === cur?.key)));
    $('[data-ty="go"]').hidden = !cur;
  };
  const chips = () => {
    $('.ty-picks').innerHTML = list.map(s => {
      const c = s.grad || [...s.plan.dev.values()].find(v => v.hex && v.onoff !== false)?.hex || '#ffd27a';
      return `<button type="button" data-try="${esc(s.key)}" aria-pressed="false"><i style="background:${c}"></i>${esc(s.name)}${s.note ? `<small>${esc(s.note)}</small>` : ''}</button>`;
    }).join('');
  };
  const pick = s => { cur = s; idle = Date.now(); text(); paint(); window.HomePlanTime?.frame?.(true, bar); };

  // ── Ein- und Aussteigen ─────────────────────────────────────────────────
  async function enter(first) {
    if (on) { if (first) pick(first); return; }
    const mine = ++job;
    on = true;
    cur = first || null;
    list = first ? [first] : [];
    idle = Date.now();
    if (document.body.dataset.tab !== 'v5') document.querySelector('.nav button[data-view="v5"]')?.click();
    window.HomePlanTime?.exit();
    window.HomePlanStars?.exit();
    document.body.classList.add('n3-past', 'n3-trying');
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    bar.hidden = false;
    chips();
    text();
    load().then(h => {
      if (mine !== job || !on) return;
      const l = all(h);
      list = first && !l.some(s => s.key === first.key) ? [first, ...l] : l;
      chips();
      text();
      bar.querySelector('[aria-pressed="true"][data-try]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
      window.HomePlanTime?.frame?.(true, bar);
    }).catch(() => {});
    for (let i = 0; i < 300 && mine === job && !(typeof deviceObjects !== 'undefined' && document.getElementById('hp-3d-loading')?.classList.contains('done') && Object.keys(deviceObjects).length); i++) await new Promise(r => setTimeout(r, 100));
    if (mine !== job || !on || typeof deviceObjects === 'undefined') return;
    if (window.HouseEditor?.state?.active) window.HouseEditor.toggle(false);
    if (typeof fpvMode !== 'undefined' && fpvMode) window.toggleFPVMode(false);
    window.closeControlCard?.();
    freeze();
    window.HomePlanTime?.frame?.(true, bar);
    // Zahl der Lampen mit Schatten festhalten, sonst stockt das Bild bei jedem Wechsel (siehe js/modern-fast.js)
    await window.HomePlanFast?.prepare?.(Object.values(deviceObjects).filter(o => o.isLampSource).length, p => { if (mine === job && on) $('.ty-head span').textContent = `${t('Bereite das Haus vor…', 'Preparing the house…')} ${Math.round(p * 100)} %`; });
    if (mine !== job || !on) return;
    text();
    paint();
  }
  function exit() {
    if (!on) return;
    on = false;
    job++;
    const frozen = Boolean(saved.applyDeviceState);
    if (frozen) back();
    cur = null;
    document.body.classList.remove('n3-past', 'n3-trying');
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
    bar.hidden = true;
    bar.classList.remove('is-busy');
    window.HomePlanTime?.frame?.(false);
    if (frozen) thaw();
    window.HomePlanFast?.release?.();
  }
  const go = async () => {
    const s = cur;
    if (!s || bar.classList.contains('is-busy')) return;
    const mine = job;
    bar.classList.add('is-busy');
    text(t('Wird geschaltet…', 'Switching…'));
    try { await s.run(); } catch (e) { console.error('Stimmung:', e); }
    // Das Bild bleibt stehen, bis die echten Zustände da sind
    await new Promise(r => setTimeout(r, 2200));
    if (mine === job) exit();
  };
  btn.addEventListener('click', () => (on ? exit() : enter()));
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || bar.classList.contains('is-busy')) return;
    if (b.dataset.ty === 'no') exit();
    else if (b.dataset.ty === 'go') go();
    else if (b.dataset.try) { const s = list.find(x => x.key === b.dataset.try); if (s) pick(s); }
  });
  document.addEventListener('keydown', e => { if (on && e.key === 'Escape') { e.stopImmediatePropagation(); exit(); } }, true);
  document.addEventListener('pointerdown', () => { idle = Date.now(); }, { capture: true, passive: true });
  setInterval(() => { if (on && !bar.classList.contains('is-busy') && (Date.now() - idle > 180000 || (document.body.dataset.tab && document.body.dataset.tab !== 'v5') || document.body.classList.contains('n-locked'))) exit(); }, 500);

  // ── Knöpfe im Dashboard: erst zeigen, dann schalten ─────────────────────
  let pass = false;
  document.addEventListener('click', e => {
    if (pass || !ask || !dash()?.state?.token) return;
    const b = e.target.closest?.('.view [data-flowrun^="basic:"], #mz-mood-card [data-mood-id]');
    if (!b) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const direct = () => { pass = true; try { b.click(); } finally { pass = false; } };
    if (b.dataset.moodId) { const s = ofMixer((window.HomePlanAI?.moods?.() || []).find(m => m.id === b.dataset.moodId) || {}); return s ? void enter(s) : direct(); }
    // Antwortet der Homey nicht schnell, wird wie früher sofort geschaltet
    Promise.race([load(), new Promise(r => setTimeout(r, 2500))]).then(h => {
      const s = h && ofFlow(h, b.dataset.flowrun, b.textContent.trim());
      if (s && worth(s.plan) && [...s.plan.dev.keys()].some(id => isLamp(id) && mapped(id))) enter(s); else direct();
    }).catch(direct);
    return undefined;
  }, true);

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-starcfg') || document.querySelector('#mz-cfg-panel-optik > .section');
  if (after) {
    const box = document.createElement('div');
    box.className = 'section n-wall';
    box.innerHTML = `<div class="section-title"><span>${t('Stimmungen', 'Moods')}</span></div><label class="nw-row"><span><b>${t('Erst im 3D-Haus zeigen', 'Show in the 3D house first')}</b><small>${t('Lichtstimmungen werden erst nach deinem Ja geschaltet. Alarm und Anwesenheit schalten immer sofort.', 'Light moods switch only after your OK. Alarm and presence always switch at once.')}</small></span><input type="checkbox" role="switch"${ask ? ' checked' : ''}></label>`;
    box.addEventListener('change', e => { ask = e.target.checked; try { localStorage.setItem('hp_preview', ask ? '1' : '0'); } catch {} });
    after.after(box);
  }

  window.HomePlanPreview = { enter, exit, active: () => on, plans: async () => all(await load()) };
})();
