/* Smart Enhancements (generisch, liest wohnungsspezifische IDs/Räume aus window.HOMEPLAN_LOCAL.smartConfig)
 * Punkt 1 (3D-Haus): Echtzeit-Sonnenstand & Fenster-Lichtkegel, leichtes 3D-Wetter (1 Draw Call, Auto-Pause), 3D-Heatmap, Roborock Tap-to-Clean
 * Punkt 2 (Dashboard): Kontext-Briefing-Zeile, Lüftungs- & Taupunkt-Check, Gute-Nacht / Haus-verlassen Pre-Check-Modal
 */
(() => {
  'use strict';

  function getSmartCfg() {
    return window.HOMEPLAN_LOCAL?.smartConfig || autoSmartCfg();
  }

  // Ohne local/custom.js: Lichter, Rollläden und Fernseher aus den gefundenen Geräten (Homey und Home Assistant) ableiten
  let autoCfg = {};
  let autoCfgAt = 0;
  let zoneNames = null;
  function autoSmartCfg() {
    const st = window.MZ_DASH?.state;
    if (!st || Date.now() - autoCfgAt < 5000) return autoCfg;
    const homey = Object.values(st.devices || {}).filter(d => d?.id && d.capabilitiesObj);
    const ha = Object.values(st.haEntities || {}).filter(e => e?.entity_id && e.state !== 'unavailable');
    if (!homey.length && !ha.length) return autoCfg;
    autoCfgAt = Date.now();
    if (homey.length && !zoneNames) {
      zoneNames = {};
      window.MZ_DASH.restApi('/api/manager/zones/zone').then(z => { zoneNames = z || {}; autoCfgAt = 0; }).catch(() => {});
    }
    const cls = d => d.virtualClass || d.class;
    const fromHomey = d => {
      const room = zoneNames?.[d.zone]?.name;
      return { id: d.id, name: room && !d.name.toLowerCase().includes(room.toLowerCase()) ? `${d.name} (${room})` : d.name };
    };
    const fromHa = kind => ha.filter(e => e.entity_id.startsWith(`${kind}.`)).map(e => ({ id: e.entity_id, name: e.attributes?.friendly_name || e.entity_id }));
    const lights = homey.filter(d => cls(d) === 'light' && d.capabilitiesObj.onoff);
    autoCfg = {
      lampDevices: [...lights.map(fromHomey), ...fromHa('light')],
      blindsDevices: [...homey.filter(d => d.capabilitiesObj.windowcoverings_set).map(fromHomey), ...fromHa('cover')],
      mediaDevices: homey.filter(d => ['tv', 'amplifier'].includes(cls(d)) && d.capabilitiesObj.onoff).map(fromHomey),
      moodLights: lights.filter(d => d.capabilitiesObj.light_hue || d.capabilitiesObj.light_temperature)
        .map(d => ({ ...fromHomey(d), whiteOnly: !d.capabilitiesObj.light_hue, hasTemp: Boolean(d.capabilitiesObj.light_temperature) }))
    };
    return autoCfg;
  }

  function svgIco(id, cls = '') {
    return `<svg class="i${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"></use></svg>`;
  }

  function dash() {
    return window.MZ_DASH || null;
  }

  function tr(key, fallback, vars) {
    let s = typeof window.t === 'function' ? window.t(key, fallback) : fallback;
    if (vars && typeof s === 'string') {
      Object.keys(vars).forEach(k => {
        s = s.replace(new RegExp(`\\{${k}\\}`, 'g'), String(vars[k]));
      });
    }
    return s;
  }

  function getVal(key) {
    if (!key) return undefined;
    const d = dash();
    return d && typeof d.resolveKey === 'function' ? d.resolveKey(key) : undefined;
  }

  // =========================================================================
  // TEIL A: DASHBOARD (Kontext-Briefing, Lüftungs-Check, Pre-Check-Modal)
  // =========================================================================

  function computeAbsHumidity(tempC, relHum) {
    if (!Number.isFinite(tempC) || !Number.isFinite(relHum) || relHum <= 0) return null;
    const svp = 6.112 * Math.exp((17.67 * tempC) / (tempC + 243.5));
    return (svp * relHum * 2.1674) / (273.15 + tempC);
  }

  function computeDewPoint(tempC, relHum) {
    if (!Number.isFinite(tempC) || !Number.isFinite(relHum) || relHum <= 0) return null;
    const a = 17.67;
    const b = 243.5;
    const gamma = Math.log(relHum / 100) + (a * tempC) / (b + tempC);
    return (b * gamma) / (a - gamma);
  }

  function buildBriefingText() {
    const sc = getSmartCfg();
    const roboId = sc.roborockId;
    if (roboId) {
      const tankEmpty = Boolean(getVal(`${roboId}:alarm_tank_empty`));
      const tankFull = Boolean(getVal(`${roboId}:alarm_tank_full`));
      const waterEmpty = Boolean(getVal(`${roboId}:alarm_water_box_empty`));
      const mopDry = getVal(`${roboId}:mop_dry_status`);
      if (tankEmpty || waterEmpty) return { icon: '🤖', text: tr('smart.brief_tank_empty', 'Roborock: Frischwassertank leer – bitte vor dem nächsten Wischen auffüllen.'), tone: 'warn' };
      if (tankFull) return { icon: '🤖', text: tr('smart.brief_tank_full', 'Roborock: Schmutzwassertank voll – bitte kurz entleeren.'), tone: 'warn' };
      if (mopDry && String(mopDry).toLowerCase() === 'drying') return { icon: '🤖', text: tr('smart.brief_mop_drying', 'Roborock: Mopp wird aktuell an der Station getrocknet.'), tone: 'info' };
    }

    // Nächste Fahrt der Rollläden, live aus den Homey-Flows (js/modern-blinds.js)
    const blindsText = window.HomePlanBlinds?.text();
    if (blindsText) return { icon: '🪟', text: blindsText, tone: 'ok' };

    const lamps = sc.lampDevices || [];
    const lampsOn = lamps.filter(l => Boolean(getVal(`${l.id}:onoff`))).length;
    const secOn = sc.secLogicId ? Boolean(getVal(`__logic:${sc.secLogicId}`)) : false;
    const lampsTxt = lampsOn === 0
      ? tr('smart.brief_all_lights_off', 'Alle Lichter aus')
      : (lampsOn === 1 ? tr('smart.brief_one_light_on', '1 Licht noch an') : tr('smart.brief_n_lights_on', '{n} Lichter noch an', { n: lampsOn }));
    const secTxt = sc.secLogicId
      ? ` · ${secOn ? tr('smart.brief_sec_on', 'Schutzsystem AKTIV') : tr('smart.brief_sec_off', 'Schutzsystem AUS')}`
      : '';
    return {
      icon: secOn ? '🛡️' : '🌙',
      text: `${lampsTxt}${secTxt}.`,
      tone: secOn ? 'ok' : 'neutral'
    };
  }

  function ensureBriefingBar() {
    const hero = document.querySelector('.hero');
    if (!hero) return null;
    const sc = getSmartCfg();
    const homeMain = hero.querySelector('.home-main') || hero;
    const chipRow = hero.querySelector('.chiprow');

    let bar = document.getElementById('mz-briefing-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'mz-briefing-bar';
      bar.className = 'mz-briefing-bar';
      bar.innerHTML = `
        <span class="mz-briefing-ico" id="mz-briefing-ico">✨</span>
        <span id="mz-briefing-txt">${tr('smart.brief_loading', 'Lade Tages-Briefing…')}</span>
      `;
      homeMain.appendChild(bar);
    }

    const hasPreCheckDevices = (sc.lampDevices?.length || sc.mediaDevices?.length || sc.blindsDevices?.length);
    if (chipRow && hasPreCheckDevices && !document.getElementById('mz-open-precheck')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'mz-open-precheck';
      btn.className = 'chip2 mz-precheck-chip';
      btn.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-moon"></use></svg><span class="c2-x" data-i18n="smart.precheck_chip">${tr('smart.precheck_chip', 'Check / Nacht')}</span>`;
      btn.addEventListener('click', openPreCheckModal);
      chipRow.appendChild(btn);
    }

    const heroTop = hero.querySelector('.hero-top');
    if (heroTop) {
      let spBtn = document.getElementById('mz-open-cmd');
      if (!spBtn) {
        spBtn = document.createElement('button');
        spBtn.type = 'button';
        spBtn.id = 'mz-open-cmd';
        spBtn.className = 'mz-spotlight-trigger';
        const isMac = /mac/i.test(navigator.platform || '');
        spBtn.innerHTML = `<svg class="mz-sp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="mz-sp-ph" data-i18n="smart.cmd_trigger">${tr('smart.cmd_trigger', 'Suche nach Licht, Raum, Mood…')}</span><kbd class="mz-sp-kbd">${isMac ? '⌘ K' : 'Ctrl K'}</kbd>`;
        spBtn.addEventListener('click', openCommandPalette);
        heroTop.appendChild(spBtn);
      } else {
        const ph = spBtn.querySelector('.mz-sp-ph');
        if (ph) ph.textContent = tr('smart.cmd_trigger', 'Suche nach Licht, Raum, Mood…');
      }
    }

    const info = buildBriefingText();
    bar.dataset.tone = info.tone;
    const icoEl = document.getElementById('mz-briefing-ico');
    const txtEl = document.getElementById('mz-briefing-txt');
    if (icoEl) icoEl.textContent = info.icon;
    if (txtEl) txtEl.textContent = info.text;
    return bar;
  }

  document.addEventListener('hp-blinds', () => { if (document.getElementById('mz-briefing-bar')) ensureBriefingBar(); });

  function ensureVentCard() {
    const sc = getSmartCfg();
    if (!sc.ventSensor?.tempKey || !sc.ventSensor?.humKey) return;
    const grid = document.querySelector('[data-view="v0"] > .grid');
    if (!grid) return;
    let card = document.getElementById('mz-vent-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'mz-vent-card';
      card.className = 'card mz-vent-card';
      card.innerHTML = `
        <h2><span data-i18n="smart.vent_title">${tr('smart.vent_title', '💨 Lüftungs- & Taupunkt-Check')}</span></h2>
        <div class="mz-vent-badge" id="mz-vent-badge">
          <span class="mz-vent-dot" id="mz-vent-dot"></span>
          <span id="mz-vent-title">${tr('smart.vent_loading', 'Werte werden geladen…')}</span>
        </div>
        <div class="mz-vent-sub" id="mz-vent-sub">${tr('smart.vent_loading_sub', 'Vergleiche Raumklima mit Außenluft…')}</div>
        <div class="mz-vent-grid">
          <div class="mz-vent-stat"><span class="mz-vent-lbl">${sc.ventSensor.label || tr('smart.vent_indoor', 'Innen')}</span><b id="mz-vent-in">–</b></div>
          <div class="mz-vent-stat"><span class="mz-vent-lbl" data-i18n="smart.vent_outdoor">${tr('smart.vent_outdoor', 'Außen')}</span><b id="mz-vent-out">–</b></div>
          <div class="mz-vent-stat"><span class="mz-vent-lbl" data-i18n="smart.vent_dew">${tr('smart.vent_dew', 'Taupunkt innen')}</span><b id="mz-vent-dew">–</b></div>
        </div>
      `;
      const tempsCard = grid.querySelector('.k-roomtemps');
      if (tempsCard && tempsCard.nextSibling) grid.insertBefore(card, tempsCard.nextSibling);
      else grid.appendChild(card);
    }

    const inTemp = Number(getVal(sc.ventSensor.tempKey));
    const inHum = Number(getVal(sc.ventSensor.humKey));
    const w = dash()?.state?.weather;
    const outTemp = w && typeof w.temp === 'number' ? w.temp : NaN;
    const outHum = w && typeof w.humidity === 'number' ? w.humidity : NaN;

    const absIn = computeAbsHumidity(inTemp, inHum);
    const absOut = computeAbsHumidity(outTemp, outHum);
    const dew = computeDewPoint(inTemp, inHum);

    const inEl = document.getElementById('mz-vent-in');
    const outEl = document.getElementById('mz-vent-out');
    const dewEl = document.getElementById('mz-vent-dew');
    const badgeEl = document.getElementById('mz-vent-badge');
    const titleEl = document.getElementById('mz-vent-title');
    const subEl = document.getElementById('mz-vent-sub');

    if (inEl) inEl.textContent = absIn !== null ? `${inTemp.toFixed(1)}°C · ${Math.round(inHum)}% (${absIn.toFixed(1)} g/m³)` : '–';
    if (outEl) outEl.textContent = absOut !== null ? `${outTemp.toFixed(1)}°C · ${Math.round(outHum)}% (${absOut.toFixed(1)} g/m³)` : '–';
    if (dewEl) dewEl.textContent = dew !== null ? `${dew.toFixed(1)} °C` : '–';

    if (absIn !== null && absOut !== null && badgeEl && titleEl && subEl) {
      const diff = absIn - absOut;
      if (diff >= 1.5) {
        badgeEl.dataset.state = 'good';
        titleEl.textContent = tr('smart.vent_good', 'Lüften empfohlen');
        subEl.textContent = tr('smart.vent_good_sub', 'Außenluft ist um {diff} g/m³ trockener – 10 Min. Stoßlüften ideal.', { diff: diff.toFixed(1) });
      } else if (diff <= -1.0) {
        badgeEl.dataset.state = 'bad';
        titleEl.textContent = tr('smart.vent_bad', 'Fenster lieber zu');
        subEl.textContent = tr('smart.vent_bad_sub', 'Außenluft bringt +{diff} g/m³ Feuchtigkeit ins Haus.', { diff: Math.abs(diff).toFixed(1) });
      } else {
        badgeEl.dataset.state = 'neutral';
        titleEl.textContent = tr('smart.vent_neutral', 'Lüften neutral');
        subEl.textContent = tr('smart.vent_neutral_sub', 'Kaum Feuchteunterschied zwischen innen und außen.');
      }
    }
  }

  function ensurePreCheckModal() {
    let modal = document.getElementById('mz-precheck-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'mz-precheck-modal';
    modal.className = 'mz-modal-bg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="mz-modal mz-precheck-box" role="dialog" aria-modal="true" aria-label="Status-Check">
        <div class="mz-modal-head">
          <b data-i18n="smart.pc_title">${tr('smart.pc_title', '🌙 Zuhause-Check vor Nacht / Gehen')}</b>
          <button type="button" class="mz-btn" id="mz-precheck-close">✕</button>
        </div>
        <div class="mz-precheck-body" id="mz-precheck-body"></div>
        <div class="mz-precheck-actions">
          <button type="button" class="mz-precheck-act night" id="mz-act-night">
            <span class="mz-pc-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-moon"></use></svg></span>
            <span class="mz-pc-txt">
              <strong data-i18n="smart.pc_night">${tr('smart.pc_night', 'Gute Nacht')}</strong>
              <small data-i18n="smart.pc_night_sub">${tr('smart.pc_night_sub', 'Lichter & Medien aus · Rolladen zu · Schlafen')}</small>
            </span>
          </button>
          <button type="button" class="mz-precheck-act away" id="mz-act-away">
            <span class="mz-pc-ico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-shield"></use></svg></span>
            <span class="mz-pc-txt">
              <strong data-i18n="smart.pc_away">${tr('smart.pc_away', 'Haus verlassen')}</strong>
              <small data-i18n="smart.pc_away_sub">${tr('smart.pc_away_sub', 'Alles aus · Rolladen zu · Unterwegs + Schutz')}</small>
            </span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener('click', e => {
      if (e.target === modal) modal.hidden = true;
    });
    modal.querySelector('#mz-precheck-close')?.addEventListener('click', () => { modal.hidden = true; });
    modal.querySelector('#mz-act-night')?.addEventListener('click', () => runPreCheckAction('night'));
    modal.querySelector('#mz-act-away')?.addEventListener('click', () => runPreCheckAction('away'));
    return modal;
  }

  function openPreCheckModal() {
    const sc = getSmartCfg();
    const modal = ensurePreCheckModal();
    const body = document.getElementById('mz-precheck-body');
    if (body) {
      const lamps = sc.lampDevices || [];
      const media = sc.mediaDevices || [];
      const blinds = sc.blindsDevices || [];
      const activeLamps = lamps.filter(l => Boolean(getVal(`${l.id}:onoff`)));
      const activeMedia = media.filter(m => Boolean(getVal(`${m.id}:onoff`)));
      const openBlinds = blinds
        .map(b => ({ ...b, pct: Math.round(Number(getVal(`${b.id}:windowcoverings_set`) ?? 1) * 100) }))
        .filter(b => b.pct > 5);
      const secOn = sc.secLogicId ? Boolean(getVal(`__logic:${sc.secLogicId}`)) : null;

      body.innerHTML = `
        <div class="mz-pc-row">
          <span>${tr('smart.pc_lights', '💡 Aktive Lichter ({n})', { n: activeLamps.length })}</span>
          <b>${activeLamps.length ? activeLamps.map(l => l.name.split(' ')[0]).join(', ') : tr('smart.pc_all_off', 'Alle aus')}</b>
        </div>
        <div class="mz-pc-row">
          <span>${tr('smart.pc_media', '📺 Medien ({n})', { n: activeMedia.length })}</span>
          <b>${activeMedia.length ? activeMedia.map(m => m.name).join(', ') : tr('smart.pc_all_off', 'Alles aus')}</b>
        </div>
        <div class="mz-pc-row">
          <span>${tr('smart.pc_blinds', '🪟 Offene Rollläden ({n})', { n: openBlinds.length })}</span>
          <b>${openBlinds.length ? openBlinds.map(b => `${b.name} (${b.pct}%)`).join(', ') : tr('smart.pc_all_closed', 'Alle zu')}</b>
        </div>
        ${secOn !== null ? `
        <div class="mz-pc-row">
          <span>${tr('smart.pc_security', '🛡️ Sicherheit')}</span>
          <b class="${secOn ? 'mz-pc-sec-on' : 'mz-pc-sec-off'}">${secOn ? tr('smart.pc_armed', 'AKTIV') : tr('smart.pc_off', 'AUS')}</b>
        </div>` : ''}
      `;
    }
    modal.hidden = false;
  }

  async function runPreCheckAction(mode) {
    const d = dash();
    if (!d) return;
    const sc = getSmartCfg();
    const modal = document.getElementById('mz-precheck-modal');
    const tasks = [];

    (sc.lampDevices || []).forEach(l => {
      if (getVal(`${l.id}:onoff`)) tasks.push(() => d.setCap(l.id, 'onoff', false));
    });
    (sc.mediaDevices || []).forEach(m => {
      if (getVal(`${m.id}:onoff`)) tasks.push(() => d.setCap(m.id, 'onoff', false));
    });
    (sc.blindsDevices || []).forEach(b => {
      tasks.push(() => d.setCap(b.id, 'windowcoverings_set', 0));
    });

    const flowIds = sc.flows?.[mode] || [];
    flowIds.forEach(fid => tasks.push(() => d.triggerFlow(fid)));

    // Gute Nacht als Welle durch die Räume (js/modern-night.js)
    if (mode === 'night' && window.HomePlanNight?.start({ lamps: sc.lampDevices || [], media: sc.mediaDevices || [], blinds: sc.blindsDevices || [], flows: flowIds })) {
      if (modal) modal.hidden = true;
      return;
    }

    if (modal) modal.hidden = true;
    await Promise.allSettled(tasks.map(run => run()));
    if (typeof window.showToast === 'function') {
      window.showToast(mode === 'night' ? tr('smart.toast_night', '🌙 Gute-Nacht-Routine ausgeführt') : tr('smart.toast_away', '🚪 Haus-verlassen-Routine aktiviert'));
    }
  }

  const MOOD_SCENES = [
    { id: 'cyberpunk', label: 'Cyberpunk', temp: 0.25, hue: 0.82, sat: 0.95, dim: 0.85, hex: '#d946ef', grad: 'linear-gradient(135deg,#ec4899,#8b5cf6)' },
    { id: 'fireplace', label: 'Kaminlicht', temp: 0.95, hue: 0.06, sat: 0.90, dim: 0.70, hex: '#f97316', grad: 'linear-gradient(135deg,#f97316,#ef4444)' },
    { id: 'focus', label: 'Fokus-Tag', temp: 0.10, hue: 0.56, sat: 0.20, dim: 1.00, hex: '#bae6fd', grad: 'linear-gradient(135deg,#e0f2fe,#38bdf8)' },
    { id: 'sunset', label: 'Sonnenuntergang', temp: 0.85, hue: 0.96, sat: 0.85, dim: 0.80, hex: '#fb7185', grad: 'linear-gradient(135deg,#f59e0b,#fb7185)' },
    { id: 'aurora', label: 'Nordlicht', temp: 0.20, hue: 0.44, sat: 0.88, dim: 0.78, hex: '#2dd4bf', grad: 'linear-gradient(135deg,#10b981,#06b6d4)' },
    { id: 'ocean', label: 'Ozean', temp: 0.15, hue: 0.58, sat: 0.92, dim: 0.72, hex: '#38bdf8', grad: 'linear-gradient(135deg,#0284c7,#2563eb)' },
    { id: 'cinema', label: 'Kino-Dim', temp: 0.90, hue: 0.73, sat: 0.80, dim: 0.25, hex: '#a855f7', grad: 'linear-gradient(135deg,#6366f1,#9333ea)' },
    { id: 'forest', label: 'Waldruhe', temp: 0.55, hue: 0.34, sat: 0.78, dim: 0.65, hex: '#4ade80', grad: 'linear-gradient(135deg,#22c55e,#15803d)' },
    { id: 'warmwhite', label: 'Warmweiß', mode: 'temperature', temp: 0.90, hue: 0.08, sat: 0.28, dim: 0.85, hex: '#ffd8a8', grad: 'linear-gradient(135deg,#fde68a,#f59e0b)' },
    { id: 'purewhite', label: 'Tageslicht', mode: 'temperature', temp: 0.15, hue: 0.56, sat: 0.06, dim: 1.00, hex: '#f8fafc', grad: 'linear-gradient(135deg,#ffffff,#cbd5e1)' }
  ];

  function whiteHexFromTemp(t) {
    if (t >= 0.7) return '#ffcb88';
    if (t <= 0.3) return '#e0f2fe';
    return '#fff4dc';
  }

  async function applyMoodScene(sceneDef, opts) {
    const d = dash();
    const sc = getSmartCfg();
    const lights = (sc.moodLights || []).filter(l => !opts?.onlyLit || getVal(`${l.id}:onoff`) === true);
    if (!d || !lights.length) return;

    const tasks = lights.map(async l => {
      if (!sceneDef) {
        await d.setCap(l.id, 'onoff', false);
        if (l.dev3dId && typeof window.applyDeviceState === 'function') {
          window.applyDeviceState(l.dev3dId, false, 'Aus');
        }
        return;
      }

      const useTempMode = l.whiteOnly || sceneDef.mode === 'temperature';
      await d.setCap(l.id, 'onoff', true);
      if (useTempMode) {
        await d.setCap(l.id, 'light_mode', 'temperature');
        if (l.hasTemp !== false) {
          await d.setCap(l.id, 'light_temperature', sceneDef.temp ?? 0.5);
        }
      } else {
        await d.setCap(l.id, 'light_mode', 'color');
        await d.setCap(l.id, 'light_hue', sceneDef.hue);
        await d.setCap(l.id, 'light_saturation', sceneDef.sat);
      }
      await d.setCap(l.id, 'dim', sceneDef.dim);

      if (l.dev3dId) {
        if (typeof window.applyDeviceState === 'function') window.applyDeviceState(l.dev3dId, true, `${Math.round(sceneDef.dim * 100)}%`);
        const previewHex = l.whiteOnly ? whiteHexFromTemp(sceneDef.temp ?? 0.5) : sceneDef.hex;
        if (typeof window.setDeviceColor === 'function') window.setDeviceColor(l.dev3dId, previewHex);
      }
    });
    await Promise.allSettled(tasks);
    if (!opts?.silent && typeof window.showToast === 'function') {
      const label = sceneDef ? tr(`smart.mood_${sceneDef.id}`, sceneDef.label) : '';
      window.showToast(sceneDef ? tr('smart.mood_toast_on', '🎨 Mood „{label}“ aktiviert', { label }) : tr('smart.mood_toast_off', '🌑 Mood-LEDs ausgeschaltet'));
    }
  }

  function ensureMoodMixerCard() {
    const sc = getSmartCfg();
    if (!Array.isArray(sc.moodLights) || !sc.moodLights.length) return;
    const grid = document.querySelector('[data-view="v1"] > .grid');
    if (!grid) return;

    let card = document.getElementById('mz-mood-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'mz-mood-card';
      card.className = 'card mz-mood-card';
      card.innerHTML = `
        <div class="mz-card-head-row">
          <h2><span data-i18n="smart.mood_title">${tr('smart.mood_title', '🎨 Mood-Mixer')}</span></h2>
          <button type="button" class="mz-mood-off" id="mz-mood-off-btn" data-i18n="smart.mood_off">${tr('smart.mood_off', 'LEDs aus')}</button>
        </div>
        <div class="mz-mood-grid">
          ${MOOD_SCENES.map(s => `
            <button type="button" class="mz-mood-btn" data-mood-id="${s.id}">
              <span class="mz-mood-dot" style="background:${s.grad}"></span>
              <span data-i18n="smart.mood_${s.id}">${tr(`smart.mood_${s.id}`, s.label)}</span>
            </button>
          `).join('')}
        </div>
      `;
      grid.appendChild(card);

      card.querySelector('#mz-mood-off-btn')?.addEventListener('click', () => applyMoodScene(null));
      card.querySelectorAll('[data-mood-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const s = MOOD_SCENES.find(x => x.id === btn.dataset.moodId);
          if (s) applyMoodScene(s);
        });
      });
    }
  }

  function ensureRoborockPitstopCard() {
    const sc = getSmartCfg();
    const roboId = sc.roborockId;
    if (!roboId) return;
    const vacCard = document.querySelector('[data-view="v3"] .card.k-vacuum');
    if (!vacCard) return;

    let wrap = document.getElementById('mz-pitstop-inline');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'mz-pitstop-inline';
      wrap.className = 'mz-pitstop-inline';
      wrap.innerHTML = `
        <div class="mz-pitstop-pills" id="mz-pitstop-pills"></div>
        <details class="mz-pitstop-details">
          <summary class="mz-pitstop-summary">
            <span data-i18n="smart.robo_maint">${tr('smart.robo_maint', '🔧 Wartung & Verschleißteile')}</span>
            <span class="mz-ps-chev">▾</span>
          </summary>
          <div class="mz-pitstop-bars" id="mz-pitstop-bars"></div>
        </details>
        ${Array.isArray(sc.roborockRooms) && sc.roborockRooms.length ? `
          <div class="mz-pitstop-rooms">
            ${sc.roborockRooms.map(r => `<button type="button" class="mz-ps-room" data-ps-room="${r.id}">${r.icon} ${r.label}</button>`).join('')}
          </div>
        ` : ''}
      `;
      vacCard.appendChild(wrap);

      wrap.querySelectorAll('[data-ps-room]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const rid = btn.getAttribute('data-ps-room');
          const d = dash();
          if (d?.setCap) await d.setCap(roboId, 'clean_room_pick', rid);
          if (typeof window.showToast === 'function') window.showToast(tr('smart.robo_toast_room', '🤖 Roborock startet: {room}', { room: btn.textContent.trim() }));
        });
      });
    }

    const tankEmpty = Boolean(getVal(`${roboId}:alarm_tank_empty`) || getVal(`${roboId}:alarm_water_box_empty`));
    const tankFull = Boolean(getVal(`${roboId}:alarm_tank_full`));
    const binFull = Boolean(getVal(`${roboId}:alarm_bin_full`));
    const mopDry = getVal(`${roboId}:mop_dry_status`);

    const pillsEl = document.getElementById('mz-pitstop-pills');
    if (pillsEl) {
      const pills = [];
      pills.push({ txt: tankEmpty ? tr('smart.robo_fresh_empty', '💧 Frischwasser leer') : tr('smart.robo_fresh_ok', '💧 Frischwasser OK'), cls: tankEmpty ? 'bad' : 'ok' });
      pills.push({ txt: tankFull ? tr('smart.robo_dirty_full', '🪣 Schmutzwasser voll') : tr('smart.robo_dirty_ok', '🪣 Schmutzwasser OK'), cls: tankFull ? 'warn' : 'ok' });
      if (binFull) pills.push({ txt: tr('smart.robo_bin_full', '🗑️ Staubbehälter voll'), cls: 'warn' });
      if (mopDry && String(mopDry).toLowerCase() === 'drying') pills.push({ txt: tr('smart.robo_mop_drying', '💨 Mopp trocknet'), cls: 'info' });
      pillsEl.innerHTML = pills.map(p => `<span class="mz-ps-pill ${p.cls}">${p.txt}</span>`).join('');
    }

    const barsEl = document.getElementById('mz-pitstop-bars');
    if (barsEl) {
      const consumables = [
        { label: tr('smart.robo_main_brush', 'Hauptbürste'), key: 'consumable_main_brush_hours_left', max: 300 },
        { label: tr('smart.robo_side_brush', 'Seitenbürste'), key: 'consumable_side_brush_hours_left', max: 200 },
        { label: tr('smart.robo_filter', 'Filter'), key: 'consumable_filter_hours_left', max: 150 },
        { label: tr('smart.robo_sensors', 'Sensoren'), key: 'consumable_sensor_hours_left', max: 30 }
      ];
      barsEl.innerHTML = consumables.map(c => {
        const raw = Number(getVal(`${roboId}:${c.key}`));
        const has = Number.isFinite(raw);
        const pct = has ? Math.max(0, Math.min(100, Math.round((raw / c.max) * 100))) : 0;
        const tone = !has ? 'ok' : (pct <= 15 ? 'bad' : (pct <= 35 ? 'warn' : 'ok'));
        return `
          <div class="mz-bar-row">
            <div class="mz-bar-head"><span>${c.label}</span><b>${has ? `${raw.toFixed(1)} h (${pct}%)` : '–'}</b></div>
            <div class="mz-bar-track"><div class="mz-bar-fill ${tone}" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join('');
    }
  }

  let savedCoverSyncDev = null;
  try { savedCoverSyncDev = localStorage.getItem('mz_cover_sync_dev') || null; } catch {}
  // lastSyncKey null = Seite frisch geladen: laufenden Song nur merken. turnOn = der Nutzer hat Cover-Sync gerade selbst eingeschaltet.
  const coverSyncState = { devId: savedCoverSyncDev, lastSyncKey: null, turnOn: false };

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return { h, s, v: max };
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }

  function syncLedsToCover(rgbStr, onlyLit) {
    const parts = String(rgbStr || '').split(',').map(n => Number(n.trim()));
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return;
    const [r, g, b] = parts;
    const { h, s } = rgbToHsv(r, g, b);
    const hex = rgbToHex(r, g, b);
    const isWhite = s < 0.14;
    applyMoodScene({
      id: 'coversync',
      label: tr('smart.cs_btn', 'Cover-Sync'),
      mode: isWhite ? 'temperature' : 'color',
      temp: 0.35,
      hue: h,
      sat: isWhite ? 0.1 : Math.min(1, Math.max(0.55, s * 1.15)),
      dim: 0.85,
      hex
    }, { silent: true, onlyLit });
  }

  function applyMediaGlow() {
    const sc = getSmartCfg();
    const hasMoodLights = Array.isArray(sc.moodLights) && sc.moodLights.length > 0;
    document.querySelectorAll('.card.k-media').forEach(card => {
      const playBtn = card.querySelector('[data-cap="speaker_playing"]');
      const devId = playBtn?.dataset.device || card.querySelector('[data-live*=":speaker_track"]')?.dataset.live?.split(':')[0] || '';
      const trkEl = card.querySelector('.m-track');
      const trk = (trkEl?.textContent || '').trim();
      const isPlaying = playBtn ? playBtn.dataset.state === 'on' : (!card.classList.contains('m-idle') && trk && trk !== '–');
      card.classList.toggle('mz-playing-glow', Boolean(isPlaying));
      if (isPlaying && card.dataset.artRgb) {
        card.style.setProperty('--mz-glow-rgb', card.dataset.artRgb);
      }

      if (hasMoodLights && devId) {
        const h2 = card.querySelector('h2');
        if (h2) {
          h2.classList.add('mz-media-head-row');
          let csBtn = h2.querySelector('.mz-cover-sync-btn');
          if (!csBtn) {
            csBtn = document.createElement('button');
            csBtn.type = 'button';
            csBtn.className = 'mz-cover-sync-btn';
            csBtn.innerHTML = `<span>🎨</span><span class="mz-cs-lbl">${tr('smart.cs_btn', 'Cover-Sync')}</span>`;
            h2.appendChild(csBtn);
            csBtn.addEventListener('click', () => {
              const wasActive = coverSyncState.devId === devId;
              coverSyncState.devId = wasActive ? null : devId;
              coverSyncState.lastSyncKey = '';
              coverSyncState.turnOn = !wasActive;
              try {
                if (coverSyncState.devId) localStorage.setItem('mz_cover_sync_dev', coverSyncState.devId);
                else localStorage.removeItem('mz_cover_sync_dev');
              } catch {}
              applyMediaGlow();
              coverSyncState.turnOn = false;
              if (typeof window.showToast === 'function') {
                const devName = card.querySelector('h2 > span')?.textContent?.trim() || devId;
                window.showToast(coverSyncState.devId ? tr('smart.cs_on', '🎵 Cover-Sync aktiv für {name}', { name: devName }) : tr('smart.cs_off', '🎵 Cover-Sync deaktiviert'));
              }
            });
          }
          const isSynced = coverSyncState.devId === devId;
          csBtn.title = tr('smart.cs_title', 'LEDs automatisch an die Albumcover-Farbe anpassen');
          csBtn.setAttribute('aria-pressed', String(isSynced));
          const lbl = csBtn.querySelector('.mz-cs-lbl');
          if (lbl) lbl.textContent = isSynced ? tr('smart.cs_btn_on', 'Cover-Sync: AN') : tr('smart.cs_btn', 'Cover-Sync');
          csBtn.classList.toggle('active', isSynced);
        }
      }

      if (coverSyncState.devId === devId && isPlaying && card.dataset.artRgb) {
        const syncKey = `${devId}|${trk}|${card.dataset.artRgb}`;
        if (syncKey !== coverSyncState.lastSyncKey) {
          // Automatisch (Neuladen, nächster Song) nie Lichter einschalten, nur brennende umfärben
          const justLoaded = coverSyncState.lastSyncKey === null;
          coverSyncState.lastSyncKey = syncKey;
          if (!justLoaded) syncLedsToCover(card.dataset.artRgb, !coverSyncState.turnOn);
        }
      }
    });
  }

  window.onMediaArtworkUpdated = () => applyMediaGlow();

  // Spotlight Command Palette (Strg+K)
  const CMD_RECENT_KEY = 'mz_cmd_recent';
  let cmdSelectedIdx = 0;
  let cmdFiltered = [];
  let cmdCategory = 'all';

  function getRecentCmdIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(CMD_RECENT_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }

  function pushRecentCmdId(id) {
    if (!id || String(id).startsWith('smart:')) return;
    const next = [id, ...getRecentCmdIds().filter(x => x !== id)].slice(0, 4);
    try { localStorage.setItem(CMD_RECENT_KEY, JSON.stringify(next)); } catch {}
  }

  function normText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
      .replace(/\baz\b/g, 'arbeitszimmer')
      .replace(/\bwz\b/g, 'wohnzimmer')
      .replace(/\bsz\b/g, 'schlafzimmer')
      .replace(/\bkueche\b/g, 'kuche');
  }

  function highlightMatch(text, query) {
    const raw = String(text || '');
    const tokens = String(query || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return raw;
    let out = raw;
    tokens.forEach(tok => {
      const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      try {
        out = out.replace(new RegExp(`(${esc})`, 'ig'), '<mark>$1</mark>');
      } catch {}
    });
    return out;
  }

  function parseSmartCommands(rawQuery) {
    const q = normText(rawQuery).trim();
    if (!q) return [];
    const sc = getSmartCfg();
    const d = dash();
    const smart = [];
    const group = tr('smart.cmd_smart', 'Schnellbefehl');

    if (/(alle\s*licht|all\s*light|licht\s*aus|lights?\s*off)/.test(q) && (sc.lampDevices || []).length) {
      if (/aus|off/.test(q)) {
        smart.push({
          id: 'smart:all_lights_off',
          cat: 'lights',
          icon: '🌑',
          label: tr('smart.cmd_all_lights_off', 'Alle Lichter ausschalten'),
          sub: `${sc.lampDevices.length} ${tr('smart.cmd_grp_lights', 'Licht')}`,
          group,
          run: () => sc.lampDevices.forEach(l => d?.setCap?.(l.id, 'onoff', false))
        });
      }
      if (/an|ein|on/.test(q)) {
        smart.push({
          id: 'smart:all_lights_on',
          cat: 'lights',
          icon: '💡',
          label: tr('smart.cmd_all_lights_on', 'Alle Lichter einschalten'),
          sub: `${sc.lampDevices.length} ${tr('smart.cmd_grp_lights', 'Licht')}`,
          group,
          run: () => sc.lampDevices.forEach(l => d?.setCap?.(l.id, 'onoff', true))
        });
      }
    }

    const blindMatch = q.match(/(rollad|rolllad|blind|shutter).*?(\d{1,3})\s*%?/);
    if ((blindMatch || /(rollad|rolllad|blind).*(zu|close|runter|hoch|open|auf)/.test(q)) && (sc.blindsDevices || []).length) {
      const pct = blindMatch
        ? Math.max(0, Math.min(100, Number(blindMatch[2])))
        : (/zu|close|runter/.test(q) ? 0 : 100);
      smart.push({
        id: `smart:blinds_${pct}`,
        cat: 'blinds',
        icon: '🪟',
        label: tr('smart.cmd_all_blinds_pct', 'Alle Rollläden auf {pct}% fahren', { pct }),
        sub: `${sc.blindsDevices.length} ${tr('smart.cmd_grp_blinds', 'Rollladen')}`,
        group,
        run: () => sc.blindsDevices.forEach(b => d?.setCap?.(b.id, 'windowcoverings_set', pct / 100))
      });
    }

    const pctMatch = q.match(/(\d{1,3})\s*%?$/);
    if (pctMatch && !blindMatch) {
      const pct = Math.max(0, Math.min(100, Number(pctMatch[1])));
      const namePart = q.slice(0, pctMatch.index).trim();
      if (namePart.length >= 2) {
        const words = namePart.split(/\s+/).filter(Boolean);
        const matchedLamps = (sc.lampDevices || []).filter(l => {
          const ln = normText(l.name);
          return words.every(w => ln.includes(w));
        });
        matchedLamps.slice(0, 3).forEach(l => {
          smart.push({
            id: `smart:dim_${l.id}_${pct}`,
            cat: 'lights',
            icon: '🔆',
            label: tr('smart.cmd_dim_to', '{name} auf {pct}% dimmen', { name: l.name, pct }),
            sub: tr('smart.cmd_grp_lights', 'Licht'),
            group,
            run: async () => {
              await d?.setCap?.(l.id, 'onoff', pct > 0);
              if (pct > 0) await d?.setCap?.(l.id, 'dim', pct / 100);
            }
          });
        });
      }
    }

    if (/^(dark|dunkel|nachtmode)/.test(q)) {
      smart.push({
        id: 'smart:theme_dark',
        cat: 'scenes',
        icon: '🌙',
        label: tr('smart.cmd_theme_dark', 'Dark Mode aktivieren'),
        group: tr('smart.cmd_grp_sys', 'System'),
        run: () => document.querySelector('[data-global-theme="dark"]')?.click()
      });
    } else if (/^(light|hell|tagmode)/.test(q)) {
      smart.push({
        id: 'smart:theme_light',
        cat: 'scenes',
        icon: '☀️',
        label: tr('smart.cmd_theme_light', 'Light Mode aktivieren'),
        group: tr('smart.cmd_grp_sys', 'System'),
        run: () => document.querySelector('[data-global-theme="light"]')?.click()
      });
    }

    if (/^(english|englisch)/.test(q)) {
      smart.push({
        id: 'smart:lang_en',
        cat: 'scenes',
        icon: '🇬🇧',
        label: tr('smart.cmd_lang_en', 'Sprache: English'),
        group: tr('smart.cmd_grp_sys', 'System'),
        run: () => window.setLanguage?.('en')
      });
    } else if (/^(deutsch|german)/.test(q)) {
      smart.push({
        id: 'smart:lang_de',
        cat: 'scenes',
        icon: '🇩🇪',
        label: tr('smart.cmd_lang_de', 'Sprache: Deutsch'),
        group: tr('smart.cmd_grp_sys', 'System'),
        run: () => window.setLanguage?.('de')
      });
    }

    return smart;
  }

  function buildCommandItems() {
    const sc = getSmartCfg();
    const d = dash();
    const items = [];

    (sc.lampDevices || []).forEach(l => {
      const isOn = Boolean(getVal(`${l.id}:onoff`));
      const dimVal = Number(getVal(`${l.id}:dim`));
      const statusText = isOn
        ? (Number.isFinite(dimVal) && dimVal > 0 ? `${Math.round(dimVal * 100)}%` : tr('smart.act_on', 'An'))
        : tr('smart.act_off', 'Aus');
      const pm = String(l.name || '').match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      items.push({
        id: `lamp:${l.id}`,
        cat: 'lights',
        svgId: 'i-lamp',
        icoTone: isOn ? 'on' : '',
        label: pm ? pm[1].trim() : l.name,
        sub: pm ? pm[2].trim() : '',
        statusText,
        statusTone: isOn ? 'ok' : 'muted',
        group: tr('smart.cmd_grp_lights', 'Licht'),
        keywords: `${l.name} licht lamp light ${isOn ? 'an on' : 'aus off'}`,
        run: () => d?.setCap?.(l.id, 'onoff', !isOn)
      });
    });

    (sc.mediaDevices || []).forEach(m => {
      const isOn = Boolean(getVal(`${m.id}:onoff`));
      items.push({
        id: `media:${m.id}`,
        cat: 'scenes',
        svgId: 'i-tv',
        icoTone: isOn ? 'on' : '',
        label: m.name,
        sub: '',
        statusText: isOn ? tr('smart.act_on', 'An') : tr('smart.act_off', 'Aus'),
        statusTone: isOn ? 'info' : 'muted',
        group: tr('smart.cmd_grp_media', 'Medien'),
        keywords: 'tv fernseher speaker media anlage',
        run: () => d?.setCap?.(m.id, 'onoff', !isOn)
      });
    });

    (sc.blindsDevices || []).forEach(b => {
      const raw = Number(getVal(`${b.id}:windowcoverings_set`));
      const curPct = Number.isFinite(raw) ? `${Math.round(raw * 100)}%` : '–';
      items.push({
        id: `blind_up:${b.id}`,
        cat: 'blinds',
        svgId: 'i-blinds',
        icoTone: 'on',
        label: `${b.name} – ${tr('smart.cmd_open', 'öffnen (100%)')}`,
        sub: '',
        statusText: curPct,
        statusTone: 'info',
        group: tr('smart.cmd_grp_blinds', 'Rollladen'),
        keywords: 'rolladen rolllade blind shutter hoch auf open',
        run: () => d?.setCap?.(b.id, 'windowcoverings_set', 1)
      });
      items.push({
        id: `blind_dn:${b.id}`,
        cat: 'blinds',
        svgId: 'i-blinds',
        label: `${b.name} – ${tr('smart.cmd_close', 'schließen (0%)')}`,
        sub: '',
        statusText: curPct,
        statusTone: 'muted',
        group: tr('smart.cmd_grp_blinds', 'Rollladen'),
        keywords: 'rolladen rolllade blind shutter zu runter close',
        run: () => d?.setCap?.(b.id, 'windowcoverings_set', 0)
      });
    });

    if (Array.isArray(sc.moodLights) && sc.moodLights.length) {
      MOOD_SCENES.forEach(s => {
        items.push({
          id: `mood:${s.id}`,
          cat: 'moods',
          icon: '🎨',
          colorDot: s.grad,
          label: tr(`smart.mood_${s.id}`, s.label),
          sub: `${sc.moodLights.length} LEDs`,
          group: tr('smart.cmd_grp_moods', 'Mood'),
          keywords: `mood farbe color led ${s.id}`,
          run: () => applyMoodScene(s)
        });
      });
      items.push({
        id: 'mood:off',
        cat: 'moods',
        svgId: 'i-power',
        label: tr('smart.mood_off', 'LEDs aus'),
        sub: `${sc.moodLights.length} LEDs`,
        group: tr('smart.cmd_grp_moods', 'Mood'),
        keywords: 'mood led aus off',
        run: () => applyMoodScene(null)
      });
    }

    if (sc.roborockId) {
      (sc.roborockRooms || []).forEach(r => {
        items.push({
          id: `clean:${r.id}`,
          cat: 'clean',
          svgId: 'i-robot',
          label: r.label,
          sub: tr('smart.clean_btn', 'Raum saugen'),
          group: tr('smart.cmd_grp_clean', 'Roborock'),
          keywords: `saugen vacuum roborock clean ${r.label}`,
          run: async () => {
            await d?.setCap?.(sc.roborockId, 'clean_room_pick', r.id);
            if (typeof window.showToast === 'function') window.showToast(tr('smart.robo_toast_room', '🤖 Roborock startet: {room}', { room: r.label }));
          }
        });
      });
      items.push({
        id: 'clean:full',
        cat: 'clean',
        svgId: 'i-robot',
        icoTone: 'ok',
        label: tr('smart.clean_full', '▶ Vollreinigung').replace(/^▶\s*/, ''),
        sub: 'Roborock',
        group: tr('smart.cmd_grp_clean', 'Roborock'),
        keywords: 'roborock saugen vollreinigung full clean',
        run: () => d?.setCap?.(sc.roborockId, 'clean_full', true)
      });
      items.push({
        id: 'clean:dock',
        cat: 'clean',
        svgId: 'i-home',
        label: tr('smart.clean_dock', '🏠 Zur Station').replace(/^🏠\s*/, ''),
        sub: 'Roborock',
        group: tr('smart.cmd_grp_clean', 'Roborock'),
        keywords: 'roborock dock station home laden',
        run: () => d?.setCap?.(sc.roborockId, 'cancel_and_dock', true)
      });
    }

    items.push({
      id: 'scene:night',
      cat: 'scenes',
      svgId: 'i-moon',
      label: tr('smart.pc_night', 'Gute Nacht'),
      sub: tr('smart.pc_night_sub', 'Lichter & Medien aus · Rolladen zu · Schlafen'),
      group: tr('smart.cmd_grp_scenes', 'Routine'),
      keywords: 'nacht schlafen sleep night routine',
      run: () => runPreCheckAction('night')
    });
    if (window.HomePlanWeek) items.push({
      id: 'scene:week',
      cat: 'scenes',
      svgId: 'i-star',
      label: document.documentElement.lang === 'en' ? 'Your week' : 'Deine Woche',
      sub: document.documentElement.lang === 'en' ? 'Music, light, power and stars' : 'Rückblick: Musik, Licht, Strom und Sterne',
      group: tr('smart.cmd_grp_scenes', 'Routine'),
      keywords: 'woche rückblick wochenrückblick week review wrapped',
      run: () => window.HomePlanWeek.open()
    });
    items.push({
      id: 'scene:away',
      cat: 'scenes',
      svgId: 'i-shield',
      label: tr('smart.pc_away', 'Haus verlassen'),
      sub: tr('smart.pc_away_sub', 'Alles aus · Rolladen zu · Unterwegs + Schutz'),
      group: tr('smart.cmd_grp_scenes', 'Routine'),
      keywords: 'away verlassen unterwegs schutz security',
      run: () => runPreCheckAction('away')
    });

    [
      ['v0', tr('nav.overview', 'Übersicht'), 'i-home'],
      ['v1', tr('nav.rooms', 'Räume'), 'i-lamp'],
      ['v2', tr('nav.energy', 'Energie & Charts'), 'i-bolt'],
      ['v3', tr('nav.media', 'Medien & System'), 'i-music'],
      ['v4', tr('nav.security', 'Sicherheit'), 'i-shield'],
      ['v5', tr('nav.house3d', '3D-Haus'), 'i-house']
    ].forEach(([vid, lbl, ico]) => {
      items.push({
        id: `nav:${vid}`,
        cat: 'scenes',
        svgId: ico,
        label: lbl,
        group: tr('smart.cmd_grp_nav', 'Ansicht'),
        keywords: `tab view ansicht ${lbl}`,
        run: () => d?.showView?.(vid)
      });
    });

    return items;
  }

  function renderCmdCats() {
    const catsEl = document.getElementById('mz-cmd-cats');
    if (!catsEl) return;
    const sc = getSmartCfg();
    const cats = [
      ['all', tr('smart.cmd_cat_all', 'Alle')],
      ['lights', `💡 ${tr('smart.cmd_grp_lights', 'Licht')}`],
      ...(Array.isArray(sc.moodLights) && sc.moodLights.length ? [['moods', `🎨 ${tr('smart.cmd_grp_moods', 'Mood')}`]] : []),
      ...(Array.isArray(sc.blindsDevices) && sc.blindsDevices.length ? [['blinds', `🪟 ${tr('smart.cmd_grp_blinds', 'Rollladen')}`]] : []),
      ...(sc.roborockId ? [['clean', `🤖 ${tr('smart.cmd_grp_clean', 'Roborock')}`]] : []),
      ['scenes', `⚡ ${tr('smart.cmd_grp_scenes', 'Routine')}`]
    ];
    catsEl.innerHTML = cats.map(([id, lbl]) => `
      <button type="button" class="mz-cmd-cat${cmdCategory === id ? ' active' : ''}" data-cmd-cat="${id}">${lbl}</button>
    `).join('');
    catsEl.querySelectorAll('[data-cmd-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        cmdCategory = btn.dataset.cmdCat;
        cmdSelectedIdx = 0;
        renderCmdCats();
        renderCommandResults(document.getElementById('mz-cmd-input')?.value || '');
        document.getElementById('mz-cmd-input')?.focus();
      });
    });
  }

  // KI-Assistent Konfiguration (Gemini / OpenAI / Ollama) & Stufe 1 Kontext-Vorschläge
  const AI_CFG_KEY = 'hp_ai_cfg';
  const AI_MODELS_KEY = 'hp_ai_models';
  // Claude liegt in einem eigenen Eintrag: der bisherige Anbieter bleibt gespeichert, und ältere
  // Fassungen der Seite (gleiche Adresse, gleicher Speicher) bekommen den Claude-Key nie zu sehen.
  const CLAUDE_CFG_KEY = 'hp_ai_claude';
  const CLAUDE_MODELS = { 'claude-opus-5-6': 'Claude Opus 5.6 · am klügsten', 'claude-sonnet-5-6': 'Claude Sonnet 5.6 · ausgewogen', 'claude-haiku-5-5': 'Claude Haiku 5.5 · am günstigsten' };
  const AI_DEFAULT_MODELS = {
    claude: Object.keys(CLAUDE_MODELS),
    gemini: ['gemini-2.0-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
    groq: ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b'],
    openai: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    ollama: ['llama3.2', 'qwen2.5:7b', 'mistral']
  };

  function getClaudeCfg() {
    try { return JSON.parse(localStorage.getItem(CLAUDE_CFG_KEY) || '{}') || {}; } catch { return {}; }
  }
  // Gespeicherte Einstellungen eines Anbieters, auch wenn er gerade nicht aktiv ist
  function getStoredAiCfg(provider) {
    if (provider === 'claude') return { apiKey: '', model: AI_DEFAULT_MODELS.claude[0], endpoint: '', ...getClaudeCfg(), provider: 'claude' };
    try { return JSON.parse(localStorage.getItem(AI_CFG_KEY) || '{}') || {}; } catch { return {}; }
  }
  function getAiCfg() {
    if (getClaudeCfg().active) return getStoredAiCfg('claude');
    const def = { provider: 'gemini', apiKey: '', model: 'gemini-2.0-flash', endpoint: '' };
    try {
      const saved = JSON.parse(localStorage.getItem(AI_CFG_KEY) || '{}');
      return { ...def, ...saved };
    } catch { return def; }
  }
  function saveAiCfg(cfg) {
    try {
      const claude = getClaudeCfg();
      if (cfg.provider === 'claude') {
        localStorage.setItem(CLAUDE_CFG_KEY, JSON.stringify({ apiKey: cfg.apiKey || '', model: cfg.model, connected: !!cfg.connected, active: true }));
        return;
      }
      if (claude.active) localStorage.setItem(CLAUDE_CFG_KEY, JSON.stringify({ ...claude, active: false }));
      localStorage.setItem(AI_CFG_KEY, JSON.stringify(cfg));
    } catch {}
  }
  function getCachedModels(provider) {
    try {
      const map = JSON.parse(localStorage.getItem(AI_MODELS_KEY) || '{}');
      if (Array.isArray(map[provider]) && map[provider].length) return map[provider];
    } catch {}
    return AI_DEFAULT_MODELS[provider] || [];
  }
  function saveCachedModels(provider, list) {
    try {
      const map = JSON.parse(localStorage.getItem(AI_MODELS_KEY) || '{}');
      map[provider] = list;
      localStorage.setItem(AI_MODELS_KEY, JSON.stringify(map));
    } catch {}
  }

  function populateModelSelect(models, selected) {
    const sel = document.getElementById('mz-cfg-ai-model');
    if (!sel) return;
    const list = Array.isArray(models) && models.length ? models : ['gemini-2.0-flash'];
    const merged = (selected && !list.includes(selected)) ? [selected, ...list] : list;
    const rec = merged.find(m => /flash/i.test(m) && !/lite|preview|exp/i.test(m))
      || merged.find(m => /flash|mini|llama3\.2/i.test(m))
      || merged[0];
    const recLabel = tr('cfg.ai_rec', '⭐ Empfohlen · Schnell');
    sel.innerHTML = merged.map(m => `<option value="${m}">${CLAUDE_MODELS[m] || (m === rec ? `${m} (${recLabel})` : m)}</option>`).join('');
    sel.value = (selected && merged.includes(selected)) ? selected : (rec || merged[0]);
  }

  // Direkter Aufruf der Claude API aus dem Browser (der Key liegt wie bei den anderen Anbietern nur lokal)
  async function callClaude(apiKey, model, system, messages, maxTokens = 16000) {
    const headers = {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
    const first = messages.findIndex(m => m.role === 'user');
    const body = { model, max_tokens: maxTokens, output_config: { effort: 'low' }, messages: messages.slice(Math.max(0, first)) };
    if (system) body.system = system;
    // Lehnt das Modell ab, antwortet automatisch ein Ersatzmodell (bei Haiku nicht verfügbar)
    if (!/haiku/.test(model)) {
      headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      body.fallbacks = 'default';
    }
    const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (res.status === 401) throw new Error('Der Claude-Key ist ungültig.');
      if (/credit balance/i.test(msg)) throw new Error('Kein API-Guthaben im Claude-Konto (platform.claude.com → Billing).');
      throw new Error(msg);
    }
    if (data.stop_reason === 'refusal') throw new Error('Claude hat diese Anfrage abgelehnt.');
    return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  }

  async function fetchAvailableAiModels(provider, apiKey, endpoint) {
    if (provider === 'claude') return AI_DEFAULT_MODELS.claude;
    if (provider === 'gemini') {
      if (!apiKey) return getCachedModels('gemini');
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      const allGen = (data.models || [])
        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(id => /^gemini-/i.test(id));
      let ids = allGen.filter(id => !/(embedding|imagen|veo|aqa|tts|audio|image|robotics|computer-use|deep-research|learnlm|gemma|thinking|exp|preview|-\d{2}-\d{2}|-00\d)/i.test(id));
      if (!ids.length) ids = allGen.filter(id => !/(embedding|imagen|veo|aqa|tts|audio)/i.test(id));
      ids.sort((a, b) => {
        const score = x => (/flash/i.test(x) && !/lite|latest/i.test(x) ? 0 : (/flash-latest/i.test(x) ? 1 : (/lite/i.test(x) ? 2 : 5)));
        return score(a) - score(b) || b.localeCompare(a);
      });
      ids = ids.slice(0, 5);
      if (ids.length) saveCachedModels('gemini', ids);
      return ids.length ? ids : getCachedModels('gemini');
    }
    if (provider === 'groq') {
      if (!apiKey) return getCachedModels('groq');
      const res = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${apiKey}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      const scoreGroq = id => {
        if (/^llama-3\.3-70b-versatile$/i.test(id)) return 0;
        if (/^llama-3\.1-8b-instant$/i.test(id)) return 1;
        if (/llama-4/i.test(id)) return 2;
        if (/qwen/i.test(id)) return 3;
        if (/gpt-oss/i.test(id)) return 4;
        return 10;
      };
      const ids = (data.data || [])
        .filter(m => m && m.active !== false && m.id && !/(whisper|guard|tts|distil-whisper|orpheus|safeguard|playai|embed|rerank)/i.test(m.id))
        .map(m => m.id)
        .sort((a, b) => scoreGroq(a) - scoreGroq(b) || a.localeCompare(b))
        .slice(0, 12);
      if (ids.length) saveCachedModels('groq', ids);
      return ids.length ? ids : getCachedModels('groq');
    }
    if (provider === 'openai') {
      if (!apiKey) return getCachedModels('openai');
      const base = (endpoint ? endpoint.replace(/\/chat\/completions\/?$/, '') : 'https://api.openai.com/v1');
      const res = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      const preferred = ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4.1', 'o4-mini'];
      const available = new Set((data.data || []).map(m => m.id));
      const ids = preferred.filter(id => available.has(id));
      const finalIds = ids.length ? ids : (data.data || []).map(m => m.id).filter(id => /(gpt-4|o4|gemini|claude|llama|qwen)/i.test(id)).slice(0, 5);
      if (finalIds.length) saveCachedModels('openai', finalIds);
      return finalIds.length ? finalIds : getCachedModels('openai');
    }
    if (provider === 'ollama') {
      const origin = endpoint ? new URL(endpoint).origin : 'http://localhost:11434';
      const res = await fetch(`${origin}/api/tags`);
      const data = await res.json();
      const ids = (data.models || []).map(m => m.name).filter(Boolean).slice(0, 6);
      if (ids.length) saveCachedModels('ollama', ids);
      return ids.length ? ids : getCachedModels('ollama');
    }
    return [];
  }

  let aiSettingsBound = false;
  function initAiSettingsUI() {
    const provEl = document.getElementById('mz-cfg-ai-provider');
    const keyEl = document.getElementById('mz-cfg-ai-key');
    const modelEl = document.getElementById('mz-cfg-ai-model');
    const urlEl = document.getElementById('mz-cfg-ai-url');
    const badgeEl = document.getElementById('mz-ai-badge');
    const disconnEl = document.getElementById('mz-ai-disconnected');
    const connEl = document.getElementById('mz-ai-connected');
    const connInfoEl = document.getElementById('mz-ai-conn-info');
    const connBtn = document.getElementById('mz-ai-connect-btn');
    const disconnBtn = document.getElementById('mz-ai-disconnect-btn');
    const refreshBtn = document.getElementById('mz-ai-refresh-models');
    const msgEl = document.getElementById('mz-ai-msg');
    if (!provEl || !keyEl || !modelEl || !urlEl) return;

    const modelWrap = modelEl.parentElement;

    const renderAiCardState = () => {
      const cfg = getAiCfg();
      const p = cfg.provider || 'gemini';
      const isConn = p !== 'off' && Boolean(cfg.connected) && (p === 'ollama' || Boolean(cfg.apiKey));
      if (disconnEl) disconnEl.hidden = isConn;
      if (connEl) connEl.hidden = !isConn;
      if (badgeEl) {
        badgeEl.className = `mz-row-pill ${isConn ? 'is-ok' : 'is-muted'}`;
        badgeEl.textContent = isConn ? tr('cfg.ai_status_on', 'Verbunden') : tr('cfg.ai_status_off', 'Nicht verbunden');
      }
      if (connInfoEl) {
        const provLabel = p === 'claude' ? 'Claude' : p === 'gemini' ? 'Google Gemini' : (p === 'groq' ? 'Groq' : (p === 'openai' ? 'OpenAI / OpenRouter' : 'Ollama'));
        connInfoEl.textContent = `${provLabel} · ${cfg.model || 'gemini-2.0-flash'}`;
      }
      const linkBtn = disconnEl?.querySelector('.mz-ai-link-btn');
      if (linkBtn) {
        if (p === 'claude') {
          linkBtn.href = 'https://platform.claude.com/keys/api-keys';
          linkBtn.textContent = tr('cfg.ai_get_claude', '🔑 Claude-Key holen');
          linkBtn.style.display = '';
        } else if (p === 'groq') {
          linkBtn.href = 'https://console.groq.com/keys';
          linkBtn.textContent = tr('cfg.ai_get_groq', '🔑 Groq-Key holen');
          linkBtn.style.display = '';
        } else if (p === 'gemini') {
          linkBtn.href = 'https://aistudio.google.com/apikey';
          linkBtn.textContent = tr('cfg.ai_get_key', '🔑 Gemini-Key holen');
          linkBtn.style.display = '';
        } else {
          linkBtn.style.display = 'none';
        }
      }
      keyEl.style.display = (p === 'ollama' || p === 'off') ? 'none' : '';
      urlEl.style.display = (p === 'claude' || p === 'gemini' || p === 'groq' || p === 'off') ? 'none' : '';
      if (modelWrap) modelWrap.style.display = p === 'off' ? 'none' : 'flex';
    };

    const syncVisibility = () => {
      const p = provEl.value;
      const list = getCachedModels(p);
      const curModel = modelEl.value;
      const keep = list.includes(curModel) ? curModel : list[0];
      populateModelSelect(list, keep);
      keyEl.style.display = (p === 'ollama' || p === 'off') ? 'none' : '';
      urlEl.style.display = (p === 'claude' || p === 'gemini' || p === 'groq' || p === 'off') ? 'none' : '';
      if (modelWrap) modelWrap.style.display = p === 'off' ? 'none' : 'flex';
    };

    const persistFromUI = (extra = {}) => {
      const cur = getAiCfg();
      saveAiCfg({
        ...cur,
        provider: provEl.value || 'gemini',
        apiKey: keyEl.value.trim(),
        model: modelEl.value || 'gemini-2.0-flash',
        endpoint: urlEl.value.trim(),
        ...extra
      });
    };

    if (!aiSettingsBound) {
      aiSettingsBound = true;
      const cfg = getAiCfg();
      provEl.value = cfg.provider || 'gemini';
      keyEl.value = cfg.apiKey || '';
      urlEl.value = cfg.endpoint || '';
      populateModelSelect(getCachedModels(provEl.value), cfg.model);
      syncVisibility();
      renderAiCardState();

      if (provEl.value === 'gemini' && cfg.apiKey) {
        fetchAvailableAiModels('gemini', cfg.apiKey, cfg.endpoint)
          .then(models => { populateModelSelect(models, modelEl.value); })
          .catch(() => {});
      }

      provEl.addEventListener('change', () => {
        const p = provEl.value;
        const before = getAiCfg().provider;
        const stored = getStoredAiCfg(p);
        if ((p === 'claude' || before === 'claude') && stored.provider === p) {
          // Wechsel von oder zu Claude: gespeicherten Zugang dieses Anbieters wieder einsetzen
          keyEl.value = stored.apiKey || '';
          urlEl.value = stored.endpoint || '';
          syncVisibility();
          populateModelSelect(getCachedModels(p), stored.model);
          saveAiCfg(stored);
        } else {
          if (p === 'claude' || before === 'claude') { keyEl.value = ''; urlEl.value = ''; }
          syncVisibility();
          persistFromUI({ connected: false });
        }
        renderAiCardState();
      });
      keyEl.addEventListener('change', () => { persistFromUI({ connected: false }); renderAiCardState(); });
      urlEl.addEventListener('change', () => { persistFromUI({ connected: false }); renderAiCardState(); });
      modelEl.addEventListener('change', () => { persistFromUI(); renderAiCardState(); });
      document.getElementById('mz-cfg-save')?.addEventListener('click', () => { persistFromUI(); renderAiCardState(); });

      refreshBtn?.addEventListener('click', async () => {
        const p = provEl.value || 'gemini';
        refreshBtn.disabled = true;
        try {
          const models = await fetchAvailableAiModels(p, keyEl.value.trim(), urlEl.value.trim());
          populateModelSelect(models, modelEl.value);
          persistFromUI();
          renderAiCardState();
          if (typeof window.showToast === 'function') window.showToast(`✨ ${models.length} Modelle geladen`);
        } catch (err) {
          if (msgEl) { msgEl.textContent = tr('smart.ai_err', 'KI-Anfrage fehlgeschlagen: {msg}', { msg: err?.message || 'Error' }); msgEl.hidden = false; }
        } finally {
          refreshBtn.disabled = false;
        }
      });

      connBtn?.addEventListener('click', async () => {
        const p = provEl.value || 'gemini';
        const apiKey = keyEl.value.trim();
        const endpoint = urlEl.value.trim();
        if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
        if ((p === 'claude' || p === 'gemini' || p === 'groq' || p === 'openai') && !apiKey) {
          if (msgEl) { msgEl.textContent = tr('smart.ai_no_key', 'Bitte zuerst deinen API-Key eintragen.'); msgEl.hidden = false; }
          return;
        }
        connBtn.disabled = true;
        connBtn.textContent = tr('cfg.ai_testing', '⏳ Prüfe…');
        try {
          let model = modelEl.value || (p === 'groq' ? 'llama-3.1-8b-instant' : (p === 'ollama' ? 'llama3.2' : (p === 'openai' ? 'gpt-4o-mini' : 'gemini-2.0-flash')));
          let liveModels = [];
          try {
            liveModels = await fetchAvailableAiModels(p, apiKey, endpoint);
          } catch {}

          const candidates = Array.from(new Set(
            (liveModels.length && !liveModels.includes(model) ? liveModels : [model, ...liveModels]).filter(Boolean)
          )).slice(0, 4);
          if (!candidates.length) candidates.push(model);

          const isRetryableModelErr = (status, msg) =>
            status === 400 || status === 403 || status === 404 || status === 429 || status === 503 ||
            /does not exist|not found|do not have access|decommissioned|deprecated|high demand|overload|unavailable/i.test(msg);

          let workingModel = model;
          if (p === 'claude') {
            await callClaude(apiKey, model, '', [{ role: 'user', content: 'Antworte nur mit OK' }], 256);
          } else if (p === 'gemini') {
            let lastErr = null;
            for (let i = 0; i < candidates.length; i++) {
              const cand = candidates[i];
              const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cand)}:generateContent?key=${encodeURIComponent(apiKey)}`;
              const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }], generationConfig: { maxOutputTokens: 8 } })
              });
              const data = await res.json();
              if (res.ok) {
                workingModel = cand;
                lastErr = null;
                break;
              }
              const msg = data?.error?.message || `HTTP ${res.status}`;
              lastErr = new Error(msg);
              if (!isRetryableModelErr(res.status, msg) || i === candidates.length - 1) throw lastErr;
            }
            if (lastErr) throw lastErr;
          } else if (p !== 'off') {
            const ep = p === 'groq'
              ? 'https://api.groq.com/openai/v1/chat/completions'
              : (endpoint || (p === 'ollama' ? 'http://localhost:11434/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions'));
            const headers = { 'Content-Type': 'application/json' };
            if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
            let lastErr = null;
            for (let i = 0; i < candidates.length; i++) {
              const cand = candidates[i];
              const res = await fetch(ep, {
                method: 'POST',
                headers,
                body: JSON.stringify({ model: cand, messages: [{ role: 'user', content: 'OK' }], max_tokens: 8 })
              });
              const data = await res.json();
              if (res.ok) {
                workingModel = cand;
                lastErr = null;
                break;
              }
              const msg = data?.error?.message || `HTTP ${res.status}`;
              lastErr = new Error(msg);
              if (!isRetryableModelErr(res.status, msg) || i === candidates.length - 1) throw lastErr;
            }
            if (lastErr) throw lastErr;
          }
          populateModelSelect(liveModels.length ? liveModels : getCachedModels(p), workingModel);
          persistFromUI({ connected: true, model: workingModel });
          renderAiCardState();
          if (typeof window.showToast === 'function') window.showToast(tr('cfg.ai_ok_toast', '✨ KI-Assistent erfolgreich verbunden'));
        } catch (err) {
          if (msgEl) { msgEl.textContent = tr('smart.ai_err', 'KI-Anfrage fehlgeschlagen: {msg}', { msg: err?.message || 'Error' }); msgEl.hidden = false; }
        } finally {
          connBtn.disabled = false;
          connBtn.textContent = tr('cfg.ai_connect', '🔌 Verbinden & testen');
        }
      });

      disconnBtn?.addEventListener('click', () => {
        keyEl.value = '';
        saveAiCfg({ ...getAiCfg(), apiKey: '', connected: false });
        if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
        renderAiCardState();
        if (typeof window.showToast === 'function') window.showToast(tr('cfg.ai_disc_toast', 'KI-Assistent getrennt'));
      });
    } else {
      renderAiCardState();
    }
  }

  // =========================================================================
  // MCP-Server Client (Streamable HTTP / Homey MCP & Spotlight Tool-Loop)
  // =========================================================================
  const MCP_SERVERS_KEY = 'hp_mcp_servers';

  function getMcpServers() {
    try {
      const list = JSON.parse(localStorage.getItem(MCP_SERVERS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  function saveMcpServers(list) {
    try { localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify(Array.isArray(list) ? list : [])); } catch {}
  }

  function compactMcpSchema(schema) {
    if (!schema || typeof schema !== 'object') return '';
    const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    const req = new Set(Array.isArray(schema.required) ? schema.required : []);
    return Object.keys(props).slice(0, 8).map(k => (req.has(k) ? `${k}*` : k)).join(', ');
  }

  function parseMcpResponseText(text, contentType) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    if (/event-stream/i.test(contentType || '') || /^event:|^data:/m.test(raw)) {
      const lines = raw.split(/\r?\n/);
      let lastParsed = null;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const obj = JSON.parse(payload);
          if (obj && (obj.result !== undefined || obj.error !== undefined)) lastParsed = obj;
        } catch {}
      }
      if (lastParsed) return lastParsed;
    }
    try { return JSON.parse(raw); } catch { return null; }
  }

  async function mcpRpc(server, method, params = {}, isNotification = false) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream'
    };
    const tok = String(server.token || '').trim();
    if (tok) headers.Authorization = /^Bearer\s+/i.test(tok) ? tok : `Bearer ${tok}`;
    if (server.sessionId) headers['Mcp-Session-Id'] = server.sessionId;

    const rpcBody = isNotification
      ? { jsonrpc: '2.0', method, params }
      : { jsonrpc: '2.0', id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, method, params };

    let res;
    try {
      res = await fetch(server.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(rpcBody)
      });
    } catch (directErr) {
      if (directErr && directErr.name === 'TypeError') {
        try {
          res = await fetch('/api/proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: server.url, method: 'POST', headers, body: rpcBody })
          });
        } catch {
          throw new Error(`MCP nicht erreichbar (${directErr.message || 'CORS / Netzwerkfehler'})`);
        }
      } else {
        throw directErr;
      }
    }

    const sid = res.headers?.get?.('mcp-session-id');
    if (sid) server.sessionId = sid;

    if (isNotification && (res.status === 202 || res.status === 204)) return null;

    const ct = res.headers?.get?.('content-type') || '';
    const text = await res.text();
    const data = parseMcpResponseText(text, ct);

    if (!res.ok) {
      throw new Error(data?.error?.message || `MCP HTTP ${res.status}`);
    }
    if (isNotification) return null;
    if (!data) throw new Error('Ungültige MCP-Antwort (kein JSON-RPC)');
    if (data.error) throw new Error(data.error.message || `MCP Fehler ${data.error.code || ''}`);
    return data.result;
  }

  async function connectMcpServer(server) {
    server.sessionId = '';
    await mcpRpc(server, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'HomePlan', version: '2.0.0' }
    });
    try {
      await mcpRpc(server, 'notifications/initialized', {}, true);
    } catch {}

    const tools = [];
    let cursor = undefined;
    for (let page = 0; page < 5; page++) {
      const result = await mcpRpc(server, 'tools/list', cursor ? { cursor } : {});
      const batch = Array.isArray(result?.tools) ? result.tools : [];
      for (const t of batch) {
        if (!t || !t.name) continue;
        tools.push({
          name: String(t.name),
          description: String(t.description || '').replace(/\s+/g, ' ').slice(0, 140),
          params: compactMcpSchema(t.inputSchema)
        });
      }
      cursor = result?.nextCursor;
      if (!cursor) break;
    }
    server.connected = true;
    server.tools = tools;
    return tools;
  }

  async function callMcpTool(server, toolName, args) {
    const runOnce = async () => {
      if (!server.sessionId) {
        await mcpRpc(server, 'initialize', {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'HomePlan', version: '2.0.0' }
        });
        try { await mcpRpc(server, 'notifications/initialized', {}, true); } catch {}
      }
      return await mcpRpc(server, 'tools/call', { name: toolName, arguments: args || {} });
    };

    let result;
    try {
      result = await runOnce();
    } catch (err) {
      if (/session|initialize|404|400/i.test(err?.message || '')) {
        server.sessionId = '';
        result = await runOnce();
      } else {
        throw err;
      }
    }

    const list = getMcpServers();
    const idx = list.findIndex(s => s.id === server.id);
    if (idx >= 0 && list[idx].sessionId !== server.sessionId) {
      list[idx].sessionId = server.sessionId;
      saveMcpServers(list);
    }

    if (Array.isArray(result?.content)) {
      return result.content.map(c => (c.type === 'text' ? c.text : JSON.stringify(c))).join('\n');
    }
    return typeof result === 'string' ? result : JSON.stringify(result ?? {});
  }

  function selectMcpToolsForQuery(servers, query, maxTools = 16) {
    const active = (servers || []).filter(s => s.enabled !== false && s.connected && Array.isArray(s.tools) && s.tools.length);
    if (!active.length) return [];

    const q = String(query || '').toLowerCase();
    const rawTokens = q.split(/[^a-z0-9äöüß_]+/i).filter(t => t.length >= 2);
    const expansions = {
      licht: ['light', 'lamp', 'onoff', 'dim', 'device', 'zone', 'capability'],
      lampe: ['light', 'lamp', 'onoff', 'dim', 'device'],
      rollladen: ['windowcoverings', 'blind', 'cover', 'device', 'capability'],
      jalousie: ['windowcoverings', 'blind', 'cover', 'device'],
      temperatur: ['temperature', 'thermostat', 'measure', 'target', 'device', 'devices_find'],
      grad: ['temperature', 'measure_temperature', 'devices_find'],
      warm: ['temperature', 'measure_temperature', 'devices_find'],
      kalt: ['temperature', 'measure_temperature', 'devices_find'],
      feuchtigkeit: ['humidity', 'measure_humidity', 'devices_find'],
      heizung: ['thermostat', 'target_temperature', 'device', 'capability'],
      strom: ['energy', 'power', 'watt', 'kwh', 'measure_power'],
      energie: ['energy', 'power', 'solar', 'price', 'report'],
      solar: ['solar', 'energy', 'forecast'],
      stimmung: ['mood', 'moods', 'scene'],
      mood: ['mood', 'moods'],
      aktivier: ['activate', 'trigger', 'set', 'onoff'],
      szene: ['mood', 'flow', 'scene'],
      flow: ['flow', 'flows', 'trigger'],
      raum: ['zone', 'zones', 'room'],
      zimmer: ['zone', 'zones', 'device', 'find'],
      zone: ['zone', 'zones', 'device'],
      wetter: ['weather', 'forecast'],
      alarm: ['alarm', 'alarms'],
      musik: ['audio', 'volume', 'speaker', 'media'],
      lautstärke: ['volume', 'audio'],
      status: ['state', 'get', 'list', 'briefing', 'devices_find'],
      einschalten: ['set', 'capability', 'onoff', 'activate'],
      ausschalten: ['set', 'capability', 'onoff'],
      dimmen: ['dim', 'capability', 'set'],
      heller: ['dim', 'capability', 'set'],
      dunkler: ['dim', 'capability', 'set'],
      wärmer: ['target_temperature', 'thermostat', 'set'],
      kälter: ['target_temperature', 'thermostat', 'set'],
      batterie: ['battery', 'health', 'state', 'devices_find'],
      akku: ['battery', 'health', 'state', 'devices_find'],
      tür: ['contact', 'lock', 'door', 'state', 'devices_find'],
      fenster: ['contact', 'window', 'state', 'devices_find'],
      bewegung: ['motion', 'alarm_motion', 'zone', 'activity'],
      kamera: ['camera', 'image', 'stream'],
      zuhause: ['presence', 'home', 'briefing'],
      wer: ['presence', 'users'],
      briefing: ['home_briefing', 'briefing']
    };
    const tokens = new Set(rawTokens);
    rawTokens.forEach(t => {
      for (const [k, vals] of Object.entries(expansions)) {
        if (t.includes(k)) vals.forEach(v => tokens.add(v));
      }
    });

    const coreBonus = new Set([
      'devices_set_capability', 'devices_zone_set_capability', 'moods_activate',
      'flows_trigger', 'devices_get_state', 'devices_resolve',
      'zones_list', 'moods_list', 'flows_list',
      'energy_get_live', 'weather_get', 'home_briefing'
    ]);

    const scored = [];
    for (const srv of active) {
      for (const tool of srv.tools) {
        const hay = `${tool.name} ${tool.description}`.toLowerCase();
        let score = coreBonus.has(tool.name) ? 5 : 0;
        tokens.forEach(tk => {
          if (tool.name.toLowerCase().includes(tk)) score += 4;
          else if (hay.includes(tk)) score += 2;
        });
        scored.push({ serverId: srv.id, serverName: srv.name, tool, score });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
    return scored.slice(0, maxTools);
  }

  let mcpSettingsBound = false;
  function initMcpSettingsUI() {
    const listEl = document.getElementById('mz-mcp-list');
    const badgeEl = document.getElementById('mz-mcp-badge');
    const nameEl = document.getElementById('mz-mcp-name');
    const urlEl = document.getElementById('mz-mcp-url');
    const tokenEl = document.getElementById('mz-mcp-token');
    const addBtn = document.getElementById('mz-mcp-add-btn');
    const presetBtn = document.getElementById('mz-mcp-preset-homey');
    const msgEl = document.getElementById('mz-mcp-msg');
    if (!listEl || !addBtn || !urlEl) return;

    const escapeHtml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const renderMcpList = () => {
      const servers = getMcpServers();
      const activeCount = servers.filter(s => s.enabled !== false && s.connected).length;
      if (badgeEl) {
        badgeEl.className = `mz-row-pill ${activeCount > 0 ? 'is-ok' : 'is-muted'}`;
        badgeEl.textContent = activeCount > 0 ? `${activeCount} aktiv` : 'Aus';
      }
      listEl.innerHTML = servers.map(s => {
        const toolCount = Array.isArray(s.tools) ? s.tools.length : 0;
        const chips = (s.tools || []).map(t => `<span class="mz-mcp-chip" title="${escapeHtml(t.description)}">${escapeHtml(t.name)}</span>`).join('');
        return `
          <div class="mz-mcp-item" data-mcp-id="${escapeHtml(s.id)}">
            <div class="mz-mcp-item-head">
              <div class="mz-mcp-item-title">
                <input type="checkbox" class="mz-mcp-toggle" ${s.enabled !== false ? 'checked' : ''} aria-label="${escapeHtml(s.name || 'MCP')}">
                <span class="mz-mcp-name">${escapeHtml(s.name || 'MCP')}</span>
                <span class="mz-mcp-count">· ${toolCount} Tools</span>
              </div>
              <div class="mz-mcp-item-actions">
                <button type="button" class="mz-btn mz-btn-icon mz-mcp-refresh" title="Tools neu laden">↻</button>
                <button type="button" class="mz-btn mz-btn-icon mz-mcp-del" title="Entfernen">🗑️</button>
              </div>
            </div>
            <div class="mz-mcp-item-url" title="${escapeHtml(s.url)}">${escapeHtml(s.url)}</div>
            ${toolCount ? `<details class="mz-mcp-tools-details"><summary>Tools anzeigen (${toolCount})</summary><div class="mz-mcp-tools-chips">${chips}</div></details>` : ''}
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.mz-mcp-item').forEach(row => {
        const id = row.dataset.mcpId;
        row.querySelector('.mz-mcp-toggle')?.addEventListener('change', ev => {
          const all = getMcpServers();
          const item = all.find(x => x.id === id);
          if (item) {
            item.enabled = ev.target.checked;
            saveMcpServers(all);
            renderMcpList();
          }
        });
        row.querySelector('.mz-mcp-del')?.addEventListener('click', () => {
          saveMcpServers(getMcpServers().filter(x => x.id !== id));
          renderMcpList();
          if (typeof window.showToast === 'function') window.showToast('MCP-Server entfernt');
        });
        row.querySelector('.mz-mcp-refresh')?.addEventListener('click', async btnEv => {
          const btn = btnEv.currentTarget;
          const all = getMcpServers();
          const item = all.find(x => x.id === id);
          if (!item) return;
          btn.disabled = true;
          try {
            const tools = await connectMcpServer(item);
            saveMcpServers(all);
            renderMcpList();
            if (typeof window.showToast === 'function') window.showToast(`🔌 ${tools.length} MCP-Tools aktualisiert`);
          } catch (err) {
            if (msgEl) { msgEl.textContent = `MCP-Fehler: ${err?.message || 'Error'}`; msgEl.hidden = false; }
          } finally {
            btn.disabled = false;
          }
        });
      });
    };

    if (!mcpSettingsBound) {
      mcpSettingsBound = true;
      presetBtn?.addEventListener('click', () => {
        const homeyIp = window.__INITIAL_CONFIG__?.connections?.homey?.ip || localStorage.getItem('hp_ip') || '';
        if (nameEl && !nameEl.value.trim()) nameEl.value = 'Homey MCP';
        if (urlEl && !urlEl.value.trim()) {
          urlEl.value = homeyIp ? `http://${homeyIp}:3000/mcp` : 'http://192.168.178.x:3000/mcp';
        }
        urlEl.focus();
      });

      addBtn.addEventListener('click', async () => {
        const name = (nameEl?.value || '').trim() || 'MCP Server';
        const url = (urlEl?.value || '').trim();
        const token = (tokenEl?.value || '').trim();
        if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
        if (!url || !/^https?:\/\//i.test(url)) {
          if (msgEl) { msgEl.textContent = 'Bitte eine gültige http(s):// MCP-URL eingeben.'; msgEl.hidden = false; }
          return;
        }
        addBtn.disabled = true;
        const origText = addBtn.textContent;
        addBtn.textContent = '⏳ Verbinde MCP…';
        try {
          const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'mcp'}_${Date.now().toString(36).slice(-4)}`;
          const srv = { id, name, url, token, enabled: true, connected: false, sessionId: '', tools: [] };
          const tools = await connectMcpServer(srv);
          const all = getMcpServers();
          all.push(srv);
          saveMcpServers(all);
          if (nameEl) nameEl.value = '';
          if (urlEl) urlEl.value = '';
          if (tokenEl) tokenEl.value = '';
          renderMcpList();
          if (typeof window.showToast === 'function') window.showToast(`🔌 ${name} verbunden (${tools.length} Tools)`);
        } catch (err) {
          if (msgEl) { msgEl.textContent = `MCP-Verbindung fehlgeschlagen: ${err?.message || 'Error'}`; msgEl.hidden = false; }
        } finally {
          addBtn.disabled = false;
          addBtn.textContent = origText;
        }
      });
    }
    renderMcpList();
  }

  // =========================================================================
  // ElevenLabs Neural TTS (für Live-Sprachgespräch)
  // =========================================================================
  const EL_CFG_KEY = 'hp_el_cfg';
  const EL_DEFAULT_VOICES = [
    { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Natürlich & Warm)' },
    { id: 'FGY2WhTYpPnrIDTdsKH5', name: 'Laura (Klar & Freundlich)' },
    { id: 'IKne3meq5aSn9XLyUdCD', name: 'Charlie (Entspannt)' },
    { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George (Ruhig & Tief)' },
    { id: '9BWtsMINqrJLrRacOk9x', name: 'Aria (Ausdrucksstark)' }
  ];

  function getElevenLabsCfg() {
    const def = { apiKey: '', voiceId: EL_DEFAULT_VOICES[0].id, voiceName: EL_DEFAULT_VOICES[0].name, connected: false, voices: EL_DEFAULT_VOICES };
    try {
      const saved = JSON.parse(localStorage.getItem(EL_CFG_KEY) || '{}');
      return {
        ...def,
        ...saved,
        voices: Array.isArray(saved.voices) && saved.voices.length ? saved.voices : EL_DEFAULT_VOICES
      };
    } catch { return def; }
  }

  function saveElevenLabsCfg(cfg) {
    try { localStorage.setItem(EL_CFG_KEY, JSON.stringify(cfg)); } catch {}
  }

  async function fetchElevenLabsVoices(apiKey) {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': apiKey }
    });
    if (res.status === 401) throw new Error('Ungültiger ElevenLabs API-Key');
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { const d = await res.json(); msg = d?.detail?.message || d?.detail || msg; } catch {}
      if (/missing_permissions|voices_read/i.test(String(msg))) return EL_DEFAULT_VOICES;
      throw new Error(String(msg));
    }
    const data = await res.json();
    const list = (data.voices || [])
      .map(v => ({ id: v.voice_id, name: v.name }))
      .filter(v => v.id && v.name)
      .slice(0, 25);
    return list.length ? list : EL_DEFAULT_VOICES;
  }

  async function speakWithElevenLabs(text, apiKey, voiceId) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg'
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_flash_v2_5',
        voice_settings: { stability: 0.48, similarity_boost: 0.78, style: 0.25, use_speaker_boost: true }
      })
    });
    if (!res.ok) {
      let msg = `ElevenLabs HTTP ${res.status}`;
      try { const d = await res.json(); msg = d?.detail?.message || d?.detail || msg; } catch {}
      throw new Error(String(msg));
    }
    await playLiveBlob(await res.blob());
  }

  let elSettingsBound = false;
  function initElevenLabsUI() {
    const badgeEl = document.getElementById('mz-el-badge');
    const disconnEl = document.getElementById('mz-el-disconnected');
    const connEl = document.getElementById('mz-el-connected');
    const keyEl = document.getElementById('mz-cfg-el-key');
    const voiceEl = document.getElementById('mz-cfg-el-voice');
    const connBtn = document.getElementById('mz-el-connect-btn');
    const testBtn = document.getElementById('mz-el-test-btn');
    const disconnBtn = document.getElementById('mz-el-disconnect-btn');
    const msgEl = document.getElementById('mz-el-msg');
    if (!keyEl || !voiceEl || !connBtn) return;

    const renderElCard = () => {
      const cfg = getElevenLabsCfg();
      const isConn = Boolean(cfg.connected && cfg.apiKey);
      if (disconnEl) disconnEl.hidden = isConn;
      if (connEl) connEl.hidden = !isConn;
      if (badgeEl) {
        badgeEl.className = `mz-row-pill ${isConn ? 'is-ok' : 'is-muted'}`;
        badgeEl.textContent = isConn ? 'ElevenLabs' : 'Browser';
      }
      const list = cfg.voices?.length ? cfg.voices : EL_DEFAULT_VOICES;
      voiceEl.innerHTML = list.map(v => `<option value="${v.id}">${v.name}</option>`).join('');
      if (cfg.voiceId && list.some(v => v.id === cfg.voiceId)) voiceEl.value = cfg.voiceId;
    };

    if (!elSettingsBound) {
      elSettingsBound = true;
      const cfg = getElevenLabsCfg();
      keyEl.value = cfg.apiKey || '';

      connBtn.addEventListener('click', async () => {
        const apiKey = keyEl.value.trim();
        if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
        if (!apiKey) {
          if (msgEl) { msgEl.textContent = 'Bitte zuerst deinen ElevenLabs API-Key eintragen.'; msgEl.hidden = false; }
          return;
        }
        connBtn.disabled = true;
        const orig = connBtn.textContent;
        connBtn.textContent = '⏳ Prüfe Key…';
        try {
          const voices = await fetchElevenLabsVoices(apiKey);
          const cur = getElevenLabsCfg();
          const chosen = voices.find(v => v.id === cur.voiceId) || voices[0];
          saveElevenLabsCfg({
            apiKey,
            voiceId: chosen.id,
            voiceName: chosen.name,
            connected: true,
            voices
          });
          renderElCard();
          populateLiveVoiceSelect();
          if (typeof window.showToast === 'function') window.showToast(`🎙️ ElevenLabs verbunden (${voices.length} Stimmen)`);
        } catch (err) {
          if (msgEl) { msgEl.textContent = `Fehler: ${err?.message || 'Ungültiger Key'}`; msgEl.hidden = false; }
        } finally {
          connBtn.disabled = false;
          connBtn.textContent = orig;
        }
      });

      voiceEl.addEventListener('change', () => {
        const cur = getElevenLabsCfg();
        const opt = voiceEl.options[voiceEl.selectedIndex];
        saveElevenLabsCfg({
          ...cur,
          voiceId: voiceEl.value,
          voiceName: opt ? opt.textContent : cur.voiceName
        });
        renderElCard();
        populateLiveVoiceSelect();
      });

      testBtn?.addEventListener('click', async () => {
        const cur = getElevenLabsCfg();
        if (!cur.apiKey || !cur.voiceId) return;
        testBtn.disabled = true;
        try {
          await speakWithElevenLabs('Hallo! Ich bin dein Smart-Home-Assistent und bereit für dich.', cur.apiKey, cur.voiceId);
        } catch (err) {
          if (typeof window.showToast === 'function') window.showToast(`⚠️ ${err?.message || 'Test fehlgeschlagen'}`);
        } finally {
          testBtn.disabled = false;
        }
      });

      disconnBtn?.addEventListener('click', () => {
        keyEl.value = '';
        saveElevenLabsCfg({ ...getElevenLabsCfg(), apiKey: '', connected: false });
        if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
        renderElCard();
        populateLiveVoiceSelect();
        if (typeof window.showToast === 'function') window.showToast('ElevenLabs getrennt');
      });
    }
    renderElCard();
  }

  function buildContextSuggestions() {
    const sc = getSmartCfg();
    const d = dash();
    const out = [];
    const now = new Date();
    const h = now.getHours();

    const blinds = sc.blindsDevices || [];
    const anyBlindOpen = blinds.some(b => {
      const v = Number(getVal(`${b.id}:windowcoverings_set`));
      return Number.isFinite(v) && v > 0.10;
    });
    if ((h >= 19 || h < 6) && anyBlindOpen) {
      out.push({
        id: 'ctx:close_blinds',
        cat: 'blinds',
        icon: '🪟',
        label: tr('smart.ctx_close_blinds', 'Alle Rollläden schließen'),
        sub: tr('smart.cmd_ctx', 'Passend zu jetzt'),
        group: tr('smart.cmd_ctx', 'Passend zu jetzt'),
        _isCtx: true,
        run: () => blinds.forEach(b => d?.setCap?.(b.id, 'windowcoverings_set', 0))
      });
    }

    const activeLamps = (sc.lampDevices || []).filter(l => Boolean(getVal(`${l.id}:onoff`)));
    if ((h >= 22 || h < 5) && activeLamps.length > 0) {
      out.push({
        id: 'ctx:night_check',
        cat: 'scenes',
        icon: '🌙',
        label: tr('smart.ctx_night_check', 'Gute-Nacht-Check öffnen'),
        sub: `${activeLamps.length} ${tr('smart.cmd_grp_lights', 'Licht')}`,
        group: tr('smart.cmd_ctx', 'Passend zu jetzt'),
        _isCtx: true,
        run: () => openPreCheckModal()
      });
    }

    if (Array.isArray(sc.moodLights) && sc.moodLights.length) {
      document.querySelectorAll('.card.k-media').forEach(card => {
        if (out.length >= 3) return;
        const playBtn = card.querySelector('[data-cap="speaker_playing"]');
        const devId = playBtn?.dataset.device || card.querySelector('[data-live*=":speaker_track"]')?.dataset.live?.split(':')[0] || '';
        const isPlaying = playBtn ? playBtn.dataset.state === 'on' : !card.classList.contains('m-idle');
        if (devId && isPlaying && coverSyncState.devId !== devId) {
          const devName = (card.querySelector('h2 > span')?.textContent || '').replace(/^\s*Läuft gerade:\s*/i, '').trim() || devId;
          if (out.some(x => x.id === `ctx:cs_${devId}`)) return;
          out.push({
            id: `ctx:cs_${devId}`,
            cat: 'moods',
            icon: '🎨',
            label: tr('smart.ctx_cover_sync', 'Cover-Sync für {name} aktivieren', { name: devName }),
            sub: tr('smart.cmd_ctx', 'Passend zu jetzt'),
            group: tr('smart.cmd_ctx', 'Passend zu jetzt'),
            _isCtx: true,
            run: () => {
              coverSyncState.devId = devId;
              coverSyncState.lastSyncKey = '';
              coverSyncState.turnOn = true;
              try { localStorage.setItem('mz_cover_sync_dev', devId); } catch {}
              applyMediaGlow();
              coverSyncState.turnOn = false;
            }
          });
        }
      });
    }

    if (sc.ventSensor?.tempKey && sc.ventSensor?.humKey) {
      const inT = Number(getVal(sc.ventSensor.tempKey));
      const inH = Number(getVal(sc.ventSensor.humKey));
      const w = d?.state?.weather;
      const absIn = computeAbsHumidity(inT, inH);
      const absOut = w && typeof w.temp === 'number' && typeof w.humidity === 'number' ? computeAbsHumidity(w.temp, w.humidity) : null;
      if (absIn !== null && absOut !== null && absIn - absOut >= 1.5) {
        out.push({
          id: 'ctx:vent',
          cat: 'scenes',
          icon: '💨',
          label: tr('smart.ctx_vent', 'Stoßlüften empfohlen ({diff} g/m³ trockener)', { diff: (absIn - absOut).toFixed(1) }),
          sub: tr('smart.vent_title', 'Lüftungs- & Taupunkt-Check').replace(/^💨\s*/, ''),
          group: tr('smart.cmd_ctx', 'Passend zu jetzt'),
          _isCtx: true,
          run: () => d?.showView?.('v0')
        });
      }
    }

    return out.slice(0, 3);
  }

  function buildAiHomeContext() {
    const sc = getSmartCfg();
    const d = dash();
    const w = d?.state?.weather;
    return {
      time: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }),
      lang: typeof window.getCurrentLanguage === 'function' ? window.getCurrentLanguage() : 'de',
      weather: w ? { temp: w.temp, humidity: w.humidity, todayMax: w.todayMax } : null,
      totalWatts: getVal('__calc:gesamt_watt'),
      securityArmed: sc.secLogicId ? Boolean(getVal(`__logic:${sc.secLogicId}`)) : null,
      lamps: (sc.lampDevices || []).map(l => ({
        id: l.id,
        name: l.name,
        on: Boolean(getVal(`${l.id}:onoff`)),
        dimPct: Number.isFinite(Number(getVal(`${l.id}:dim`))) ? Math.round(Number(getVal(`${l.id}:dim`)) * 100) : null
      })),
      blinds: (sc.blindsDevices || []).map(b => ({
        id: b.id,
        name: b.name,
        pct: Number.isFinite(Number(getVal(`${b.id}:windowcoverings_set`))) ? Math.round(Number(getVal(`${b.id}:windowcoverings_set`)) * 100) : null
      })),
      media: (sc.mediaDevices || []).map(m => ({ id: m.id, name: m.name, on: Boolean(getVal(`${m.id}:onoff`)) })),
      moods: (sc.moodLights?.length ? MOOD_SCENES.map(s => s.id) : []),
      roborockRooms: (sc.roborockRooms || []).map(r => ({ id: r.id, label: r.label }))
    };
  }

  async function executeAiAction(act) {
    if (!act || !act.type) return;
    const d = dash();
    const sc = getSmartCfg();
    if (act.type === 'lamp' && act.id) {
      const on = act.on !== undefined ? Boolean(act.on) : (Number(act.dim) > 0);
      await d?.setCap?.(act.id, 'onoff', on);
      if (on && Number.isFinite(Number(act.dim))) {
        await d?.setCap?.(act.id, 'dim', Math.max(0.05, Math.min(1, Number(act.dim) / 100)));
      }
    } else if (act.type === 'all_lights') {
      await Promise.allSettled((sc.lampDevices || []).map(l => d?.setCap?.(l.id, 'onoff', Boolean(act.on))));
    } else if (act.type === 'blind' && act.id) {
      const pct = Math.max(0, Math.min(100, Number(act.pct ?? 0)));
      await d?.setCap?.(act.id, 'windowcoverings_set', pct / 100);
    } else if (act.type === 'all_blinds') {
      const pct = Math.max(0, Math.min(100, Number(act.pct ?? 0)));
      await Promise.allSettled((sc.blindsDevices || []).map(b => d?.setCap?.(b.id, 'windowcoverings_set', pct / 100)));
    } else if (act.type === 'mood') {
      if (act.moodId === 'off' || act.moodId === null) await applyMoodScene(null);
      else {
        const s = MOOD_SCENES.find(x => x.id === act.moodId);
        if (s) await applyMoodScene(s);
      }
    } else if (act.type === 'media' && act.id) {
      await d?.setCap?.(act.id, 'onoff', Boolean(act.on));
    } else if (act.type === 'clean_room' && sc.roborockId && act.roomId) {
      await d?.setCap?.(sc.roborockId, 'clean_room_pick', String(act.roomId));
    } else if (act.type === 'clean_full' && sc.roborockId) {
      await d?.setCap?.(sc.roborockId, 'clean_full', true);
    } else if (act.type === 'clean_dock' && sc.roborockId) {
      await d?.setCap?.(sc.roborockId, 'cancel_and_dock', true);
    } else if (act.type === 'routine' && (act.mode === 'night' || act.mode === 'away')) {
      await runPreCheckAction(act.mode);
    } else if (act.type === 'theme' && (act.theme === 'dark' || act.theme === 'light')) {
      document.querySelector(`[data-global-theme="${act.theme}"]`)?.click();
    }
  }

  let aiGlowHideTimer = null;
  function setAiVisualState(mode) {
    const cmdBox = document.querySelector('#mz-cmd-modal .mz-cmd-box');
    if (cmdBox) {
      cmdBox.classList.toggle('is-ai-thinking', mode === 'thinking');
      cmdBox.classList.toggle('is-ai-acting', mode === 'acting');
    }
    let glow = document.getElementById('mz-ai-screen-glow');
    if (!glow && document.body) {
      glow = document.createElement('div');
      glow.id = 'mz-ai-screen-glow';
      glow.setAttribute('aria-hidden', 'true');
      document.body.appendChild(glow);
    }
    if (glow) {
      if (aiGlowHideTimer) { clearTimeout(aiGlowHideTimer); aiGlowHideTimer = null; }
      if (mode === 'acting') {
        glow.classList.add('is-visible');
      } else {
        aiGlowHideTimer = setTimeout(() => {
          glow.classList.remove('is-visible');
        }, 1450);
      }
    }
  }

  let aiChatHistory = [];
  function escapeAiHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderAiBox(html) {
    const box = document.getElementById('mz-cmd-ai-box');
    if (!box) return;
    if (!html) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = `<div class="mz-cmd-ai-card">${html}</div>`;
  }

  function renderAiChat() {
    const box = document.getElementById('mz-cmd-ai-box');
    if (!box) return;
    if (getAiCfg().provider === 'off' && !aiChatHistory.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    const rowsHtml = aiChatHistory.map((msg, msgIdx) => {
      if (msg.role === 'user') {
        return `<div class="mz-ai-msg-row is-user"><div class="mz-ai-bubble-user">${escapeAiHtml(msg.text)}</div></div>`;
      }
      const statusHtml = msg.status ? `<div class="mz-ai-thinking-line">${escapeAiHtml(msg.status)}</div>` : '';
      const textHtml = msg.text ? `<div>${escapeAiHtml(msg.text)}</div>` : '';
      const mcpCounts = new Map();
      (msg.mcpBadges || []).forEach(m => mcpCounts.set(m, (mcpCounts.get(m) || 0) + 1));
      const mcpBadges = Array.from(mcpCounts.entries())
        .map(([m, cnt]) => `<span class="mz-mcp-pill is-exec"><span class="mz-mcp-dot"></span>${escapeAiHtml(cnt > 1 ? `${m} ×${cnt}` : m)}</span>`)
        .join('');
      const acts = Array.isArray(msg.actions) ? msg.actions : [];
      const btnPrefix = msg.autoRan ? '✅' : '✨';
      const actsHtml = acts.map((a, i) => `<button type="button" class="mz-cmd-ai-btn" data-ai-msg="${msgIdx}" data-ai-act="${i}">${btnPrefix} ${escapeAiHtml(a.label || a.type)}</button>`).join('');
      const runAllHtml = !msg.autoRan && acts.length > 1 ? `<button type="button" class="mz-cmd-ai-all" data-ai-run-all="${msgIdx}">${tr('smart.ai_run_all', '▶ Alle ausführen')}</button>` : '';
      const footerHtml = (mcpBadges || actsHtml || runAllHtml) ? `<div class="mz-cmd-ai-acts">${mcpBadges}${actsHtml}${runAllHtml}</div>` : '';
      const cardsHtml = msg.music?.length || msg.flows?.length || msg.before ? `<div class="mz-ai-cards" data-ai-cards="${msgIdx}"></div>` : '';
      return `<div class="mz-ai-msg-row is-bot"><div class="mz-ai-bubble-bot">${statusHtml}${textHtml}${cardsHtml}${footerHtml}</div></div>`;
    }).join('');

    const mcpToolCount = getMcpServers()
      .filter(s => s.enabled !== false && s.connected && Array.isArray(s.tools))
      .reduce((sum, s) => sum + s.tools.length, 0);
    const mcpHeadPill = mcpToolCount > 0 ? `<span class="mz-mcp-pill" title="${mcpToolCount} MCP Tools"><span class="mz-mcp-dot"></span>${mcpToolCount}<span class="mz-mcp-pill-lbl"> MCP Tools</span></span>` : '';
    const clearBtnHtml = aiChatHistory.length
      ? '<button type="button" class="mz-ai-chat-clear" id="mz-ai-clear-chat" title="Chat leeren" aria-label="Chat leeren"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg></button>'
      : '';
    const livePillHtml = `
      <button type="button" class="mz-ai-live-pill" id="mz-ai-live-pill" title="Live-Sprachgespräch starten">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
        <span>Live</span>
      </button>
    `;

    box.innerHTML = `
      <div class="mz-ai-chat-wrap">
        <div class="mz-ai-chat-head">
          <div class="mz-ai-chat-title"><span class="mz-ai-orb"></span><span class="mz-ai-chat-title-txt">KI-Assistent</span>${mcpHeadPill}</div>
          <div class="mz-ai-chat-head-r">${livePillHtml}${clearBtnHtml}</div>
        </div>
        ${aiChatHistory.length ? `<div class="mz-ai-chat-feed" id="mz-ai-chat-feed">${rowsHtml}</div>` : ''}
      </div>
    `;
    const feed = document.getElementById('mz-ai-chat-feed');
    if (feed) feed.scrollTop = feed.scrollHeight;

    document.getElementById('mz-ai-live-pill')?.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const cmdModal = document.getElementById('mz-cmd-modal');
      if (cmdModal) cmdModal.hidden = true;
      openLiveVoiceMode();
    });
    document.getElementById('mz-ai-clear-chat')?.addEventListener('click', () => {
      aiChatHistory = [];
      renderAiChat();
      setAiVisualState('idle');
      document.getElementById('mz-cmd-input')?.focus();
    });
    box.querySelectorAll('[data-ai-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const msg = aiChatHistory[Number(btn.dataset.aiMsg)];
        const act = msg?.actions?.[Number(btn.dataset.aiAct)];
        if (!act) return;
        setAiVisualState('acting');
        try {
          await executeAiAction(act);
          if (typeof window.showToast === 'function') window.showToast(tr('smart.ai_done', '✨ KI-Aktion ausgeführt'));
        } finally {
          setAiVisualState('idle');
          document.getElementById('mz-cmd-input')?.focus();
        }
      });
    });
    box.querySelectorAll('[data-ai-run-all]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const msg = aiChatHistory[Number(btn.dataset.aiRunAll)];
        const acts = msg?.actions || [];
        if (!acts.length) return;
        setAiVisualState('acting');
        try {
          for (const act of acts) await executeAiAction(act);
          if (typeof window.showToast === 'function') window.showToast(tr('smart.ai_done', '✨ KI-Aktion ausgeführt'));
        } finally {
          setAiVisualState('idle');
          document.getElementById('mz-cmd-input')?.focus();
        }
      });
    });
  }

  async function callSpotlightLlm(cfg, sysPrompt, messages) {
    if (cfg.provider === 'claude') return callClaude(cfg.apiKey, cfg.model, sysPrompt, messages);
    if (cfg.provider === 'gemini') {
      const candidates = Array.from(new Set([
        cfg.model || 'gemini-2.0-flash',
        ...getCachedModels('gemini'),
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
        'gemini-flash-latest'
      ].filter(Boolean))).slice(0, 4);
      const contents = messages.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      }));
      let lastErr = null;
      for (let i = 0; i < candidates.length; i++) {
        const model = candidates[i];
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents,
            generationConfig: { responseMimeType: 'application/json', temperature: 0.3 }
          })
        });
        const data = await res.json();
        if (res.ok) return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const msg = data?.error?.message || `HTTP ${res.status}`;
        lastErr = new Error(msg);
        const retryable = res.status === 503 || res.status === 429 || res.status === 404 || /high demand|overload|not found|unavailable/i.test(msg);
        if (!retryable || i === candidates.length - 1) throw lastErr;
      }
      throw lastErr;
    }

    const endpoint = cfg.provider === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : (cfg.endpoint || (cfg.provider === 'ollama' ? 'http://localhost:11434/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions'));
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const initialModel = cfg.model || (cfg.provider === 'groq' ? 'llama-3.1-8b-instant' : (cfg.provider === 'ollama' ? 'llama3.2' : 'gpt-4o-mini'));
    const callOpenAiCompat = async (mdl, useJsonFmt = ((cfg.provider === 'groq' || cfg.provider === 'openai') && !/qwen/i.test(mdl))) => {
      const payload = {
        model: mdl,
        temperature: 0.3,
        messages: [{ role: 'system', content: sysPrompt }, ...messages]
      };
      if (useJsonFmt) payload.response_format = { type: 'json_object' };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        if (res.status === 400 && (
          (useJsonFmt && /response_format|json_object|failed to generate json|json_validate_failed/i.test(msg)) ||
          /tool choice is none|model called a tool|tool_use_failed/i.test(msg)
        )) {
          const fg = data?.error?.failed_generation;
          if (typeof fg === 'string' && fg.includes('{')) return fg;
          if (useJsonFmt) return callOpenAiCompat(mdl, false);
        }
        throw new Error(msg);
      }
      return data?.choices?.[0]?.message?.content || '';
    };
    try {
      return await callOpenAiCompat(initialModel);
    } catch (firstErr) {
      const msg0 = firstErr?.message || '';
      const isRateLimit = /rate limit|429|tokens per minute|too many requests/i.test(msg0);
      const isModelMissing = /does not exist|not found|do not have access|decommissioned|deprecated/i.test(msg0);
      if (!isRateLimit && !isModelMissing) {
        throw firstErr;
      }
      let avail = getCachedModels(cfg.provider);
      if (!avail.length || isModelMissing) {
        try { avail = await fetchAvailableAiModels(cfg.provider, cfg.apiKey, cfg.endpoint); } catch {}
      }
      const fallbacks = (avail || []).filter(m => m && m !== initialModel).slice(0, 3);
      if (!fallbacks.length) throw firstErr;
      let lastErr = firstErr;
      for (const fb of fallbacks) {
        try {
          const out = await callOpenAiCompat(fb);
          if (isModelMissing) {
            saveAiCfg({ ...cfg, model: fb });
            const modelEl = document.getElementById('mz-cfg-ai-model');
            if (modelEl) populateModelSelect(avail.length ? avail : getCachedModels(cfg.provider), fb);
          }
          return out;
        } catch (e) {
          lastErr = e;
          const em = e?.message || '';
          if (!/rate limit|429|tokens per minute|too many requests|does not exist|not found|do not have access|decommissioned|deprecated/i.test(em)) break;
        }
      }
      throw lastErr;
    }
  }

  function parseSpotlightAiJson(rawText) {
    const cleaned = String(rawText || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<\/?tool_call>/gi, '')
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    const normalize = obj => {
      if (obj && typeof obj === 'object' && obj.name && obj.arguments && !obj.tool_calls && !obj.answer) {
        return { tool_calls: [{ server: obj.server || '', name: obj.name, arguments: obj.arguments }] };
      }
      return obj;
    };
    if (!cleaned) return { answer: '', autoRun: false, actions: [] };
    try { return normalize(JSON.parse(cleaned)); } catch {}

    const start = cleaned.indexOf('{');
    if (start >= 0) {
      const end = cleaned.lastIndexOf('}');
      const slice = end > start ? cleaned.slice(start, end + 1) : cleaned.slice(start);
      const noTrailing = slice.replace(/,\s*([}\]])/g, '$1');
      try { return normalize(JSON.parse(noTrailing)); } catch {}

      let repaired = noTrailing;
      let inStr = false;
      let esc = false;
      const stack = [];
      for (let i = 0; i < repaired.length; i++) {
        const ch = repaired[i];
        if (esc) { esc = false; continue; }
        if (ch === '\\' && inStr) { esc = true; continue; }
        if (ch === '"') { inStr = !inStr; continue; }
        if (inStr) continue;
        if (ch === '{') stack.push('}');
        else if (ch === '[') stack.push(']');
        else if (ch === '}' || ch === ']') {
          if (stack.length && stack[stack.length - 1] === ch) stack.pop();
        }
      }
      if (inStr) repaired += '"';
      repaired = repaired.replace(/,\s*$/, '');
      while (stack.length) repaired += stack.pop();
      try { return normalize(JSON.parse(repaired)); } catch {}
    }

    const ansMatch = cleaned.match(/"answer"\s*:\s*"((?:[^"\\]|\\.)*)/);
    if (ansMatch) {
      try {
        return { answer: JSON.parse(`"${ansMatch[1]}"`), autoRun: false, actions: [] };
      } catch {
        return { answer: ansMatch[1].replace(/\\n/g, '\n'), autoRun: false, actions: [] };
      }
    }
    return { answer: cleaned, autoRun: false, actions: [] };
  }

  async function askSpotlightAI(query, opts = {}) {
    const cfg = getAiCfg();
    if (cfg.provider === 'off') return null;

    const inputEl = document.getElementById('mz-cmd-input');
    if (inputEl) {
      inputEl.value = '';
      cmdSelectedIdx = 0;
      renderCommandResults('');
      if (!opts.silentFocus) inputEl.focus();
    }

    if ((cfg.provider === 'claude' || cfg.provider === 'gemini' || cfg.provider === 'groq' || cfg.provider === 'openai') && !cfg.apiKey) {
      renderAiBox(`
        <div class="mz-cmd-ai-ans">${tr('smart.ai_no_key', 'Bitte zuerst deinen Gemini API-Key unter ⚙️ → Allgemein & 3D eintragen.')}</div>
        <div class="mz-cmd-ai-acts">
          <button type="button" class="mz-cmd-ai-btn" id="mz-ai-open-cfg">⚙️ ${tr('cfg.tab_general', '🎨 Allgemein & 3D').replace(/^🎨\s*/, '')}</button>
        </div>
      `);
      document.getElementById('mz-ai-open-cfg')?.addEventListener('click', () => {
        const cmdModal = document.getElementById('mz-cmd-modal');
        if (cmdModal) cmdModal.hidden = true;
        document.getElementById('mz-cfg-fab')?.click();
        document.querySelector('[data-cfg-tab="optik"]')?.click();
      });
      return { answer: tr('smart.ai_no_key', 'Bitte zuerst einen API-Key eintragen.'), executedMcp: [], isError: true };
    }

    aiChatHistory.push({ id: `u_${Date.now()}`, role: 'user', text: query });
    const botMsg = {
      id: `b_${Date.now()}`,
      role: 'assistant',
      text: '',
      status: tr('smart.ai_loading', '✨ KI denkt nach…'),
      mcpBadges: [],
      actions: [],
      autoRan: false
    };
    aiChatHistory.push(botMsg);
    if (aiChatHistory.length > 12) aiChatHistory = aiChatHistory.slice(-12);
    renderAiChat();
    setAiVisualState('thinking');
    opts.onStatus?.('thinking', botMsg.status);

    const ctx = buildAiHomeContext();
    const compactCtx = {
      time: ctx.time,
      lang: ctx.lang,
      temp: ctx.weather?.temp ?? null,
      lamps: (ctx.lamps || []).map(l => `${l.id}|${l.name}|${l.on ? 'on' : 'off'}`),
      blinds: (ctx.blinds || []).map(b => `${b.id}|${b.name}|${b.pct ?? 0}%`),
      media: (ctx.media || []).map(m => `${m.id}|${m.name}|${m.on ? 'on' : 'off'}`),
      moods: ctx.moods || [],
      rooms: (ctx.roborockRooms || []).map(r => `${r.id}|${r.label}`)
    };
    // Fragen rund um Astrofotografie: die berechnete Rangliste mitgeben, dann rät die KI nicht
    if (/astro|telesk|aufbau|klare nacht|fotograf|nebel|galax|himmel|stern|belicht|nina|nebula|telescope|night sky/i.test(query)) compactCtx.astro = await window.HomePlanPlan?.summary?.().catch(() => undefined);
    const mcpServers = getMcpServers();
    const mcpSelected = selectMcpToolsForQuery(mcpServers, query, 12);
    const hasMcp = mcpSelected.length > 0;

    const promptParts = hasMcp ? [
      'You are a Smart Home assistant connected to Homey via live MCP tools.',
      'Respond ONLY with valid JSON. NEVER use XML <tool_call> tags; output plain JSON only.',
      'Execute Smart Home commands IMMEDIATELY in 1 step via {"tool_calls":[{"server":"<serverId>","name":"<toolName>","arguments":{...}}]} (max 3 calls per turn):',
      '- Single device: devices_set_capability with {"device_id":"<id>","capability":"onoff","value":true|false} or {"name":"<deviceName>","capability":"onoff","value":true|false} (or "dim", 0.0..1.0).',
      '- Room/zone lights: devices_zone_set_capability with {"zone_id":"<roomName>","class":"light","capability":"onoff","value":true|false}.',
      '- Mood: moods_activate with {"name":"<moodName>"}.',
      '- Flow: flows_trigger (or flows_list first if ID/name is unknown).',
      '- Room temperature / sensors / status: ALWAYS call devices_find with {"capability":"measure_temperature","operator":"truthy","compact":true} WITHOUT zone_id (multiple floors share room names like Flur/Wohnzimmer!). If you need to map a zone UUID to a room name, also call zones_list. NEVER guess sensor values.',
      'Avoid unnecessary lookup calls when a device ID/name is in Context or fuzzy-matchable by name.',
      'NEVER claim you switched or activated something without actually calling the MCP tool first.',
      `When finished (or for pure UI dark/light theme changes), respond with: {"answer":"short text in ${ctx.lang === 'en' ? 'English' : 'German'}","autoRun":false,"actions":[]}.`,
      'Optional UI-only action: {"type":"theme","label":"...","theme":"dark"|"light"} (set autoRun:true for theme).',
      'Available MCP tools (serverId::toolName(params): description):',
      ...mcpSelected.map(x => `- ${x.serverId}::${x.tool.name}(${x.tool.params}): ${String(x.tool.description || '').slice(0, 55)}`),
      'Context:', JSON.stringify({ time: ctx.time, lang: ctx.lang, lamps: compactCtx.lamps, blinds: compactCtx.blinds })
    ] : [
      'You are a concise Smart Home assistant embedded in a dashboard.',
      `Respond ONLY with valid JSON: {"answer":"short helpful text in ${ctx.lang === 'en' ? 'English' : 'German'}","autoRun":true|false,"actions":[...]}.`,
      'Set "autoRun":true when the user gives a direct command to switch/change/control something now (e.g. lights, dimming, blinds, moods, media, vacuum, routine, theme). Set "autoRun":false only when the user is merely asking an informational question or for suggestions.',
      'Allowed dashboard action objects (max 5):',
      '- {"type":"lamp","label":"...","id":"<lampId>","on":true|false,"dim":0..100}',
      '- {"type":"all_lights","label":"...","on":true|false}',
      '- {"type":"blind","label":"...","id":"<blindId>","pct":0..100}',
      '- {"type":"all_blinds","label":"...","pct":0..100}',
      '- {"type":"mood","label":"...","moodId":"<id or off>"}',
      '- {"type":"media","label":"...","id":"<mediaId>","on":true|false}',
      '- {"type":"clean_room","label":"...","roomId":"<roomId>"}',
      '- {"type":"clean_full","label":"..."}',
      '- {"type":"clean_dock","label":"..."}',
      '- {"type":"routine","label":"...","mode":"night"|"away"}',
      '- {"type":"theme","label":"...","theme":"dark"|"light"}',
      'Home state:', JSON.stringify(compactCtx)
    ];
    const music = window.HomePlanMusic;
    // Für die Vorschau unter der Antwort: Stand vorher merken, js/modern-ai.js zeigt die Unterschiede
    const before = { lamps: ctx.lamps || [], blinds: ctx.blinds || [] };
    let switched = false;
    music?.takeCards();
    document.dispatchEvent(new CustomEvent('hp-ai-cards', { detail: null }));
    await music?.prepare();
    const flows = window.HomePlanFlows;
    flows?.takeCards();
    await flows?.prepare();
    // Werkzeuge, die das Dashboard selbst mitbringt: Musik und Flow-Vorschläge
    const musicPrompt = [...(music?.prompt() || []), ...(flows?.prompt() || [])];
    promptParts.push(...musicPrompt);
    const blindsPlan = window.HomePlanBlinds?.text();
    if (blindsPlan) promptParts.push(`Next automatic blinds movement (from the Homey flows): ${blindsPlan}`);
    if (opts.live) {
      promptParts.push('LIVE VOICE MODE: Answer in natural, friendly, concise spoken German (1-2 short sentences, no bullet lists, no device IDs, sound like a helpful human assistant).');
    }
    const sysPrompt = promptParts.join('\n');

    try {
      const priorMsgs = aiChatHistory
        .slice(0, -2)
        .filter(m => m.text && !m.isError)
        .slice(-2)
        .map(m => ({ role: m.role, content: String(m.text).slice(0, 180) }));
      const messages = [...priorMsgs, { role: 'user', content: query }];
      const executedMcp = [];
      let parsed = null;

      for (let round = 0; round < 4; round++) {
        const rawText = await callSpotlightLlm(cfg, sysPrompt, messages);
        const cleaned = String(rawText || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        parsed = parseSpotlightAiJson(rawText);

        const toolCalls = (hasMcp || musicPrompt.length) && Array.isArray(parsed.tool_calls) ? parsed.tool_calls.slice(0, 3) : [];
        if (!toolCalls.length || round === 3) break;

        messages.push({ role: 'assistant', content: cleaned });
        const toolResults = [];
        for (const tc of toolCalls) {
          const own = [music, flows].find(x => x?.has(tc.name));
          if (own) {
            const ownName = own === music ? 'Musik' : 'Flow';
            setAiVisualState('acting');
            botMsg.status = `🔧 ${ownName}: ${tc.name}…`;
            renderAiChat();
            opts.onStatus?.('acting', botMsg.status);
            try {
              const out = await own.call(tc.name, tc.arguments);
              executedMcp.push(`${ownName}: ${tc.name}`);
              toolResults.push({ tool: tc.name, result: out });
            } catch (toolErr) {
              toolResults.push({ tool: tc.name, error: toolErr?.message || 'Tool error' });
            }
            continue;
          }
          const srv = mcpServers.find(s => s.id === tc.server && s.enabled !== false) || mcpServers.find(s => s.enabled !== false && s.connected);
          if (!srv) {
            toolResults.push({ tool: tc.name, error: `MCP server "${tc.server}" not found` });
            continue;
          }
          setAiVisualState('acting');
          botMsg.status = `🔧 ${srv.name}: ${tc.name}…`;
          renderAiChat();
          opts.onStatus?.('acting', botMsg.status);
          try {
            const out = await callMcpTool(srv, tc.name, tc.arguments || {});
            executedMcp.push(`${srv.name}: ${tc.name}`);
            if (/set|activate|trigger|start|run|toggle/i.test(tc.name)) switched = true;
            toolResults.push({ server: srv.id, tool: tc.name, result: String(out).slice(0, 1500) });
          } catch (toolErr) {
            toolResults.push({ server: srv.id, tool: tc.name, error: toolErr?.message || 'Tool error' });
          }
        }
        messages.push({ role: 'user', content: `Tool results:\n${JSON.stringify(toolResults)}` });
      }

      const answer = String(parsed?.answer || '').trim();
      const actions = Array.isArray(parsed?.actions) ? parsed.actions.slice(0, 5) : [];
      const shouldAutoRun = actions.length > 0 && parsed?.autoRun !== false;

      if (shouldAutoRun) {
        switched = true;
        setAiVisualState('acting');
        botMsg.status = '⚡ Führe Aktion aus…';
        renderAiChat();
        opts.onStatus?.('acting', botMsg.status);
        for (const act of actions) await executeAiAction(act);
        // Im neuen Design zeigen die Karten unter der Antwort das Ergebnis
        if (document.documentElement.dataset.ui !== 'neu' && typeof window.showToast === 'function') window.showToast(tr('smart.ai_done', '✨ KI-Aktion ausgeführt'));
      }

      botMsg.status = '';
      botMsg.text = answer || (executedMcp.length ? 'Erledigt.' : '');
      botMsg.mcpBadges = executedMcp;
      botMsg.music = music?.takeCards() || [];
      botMsg.flows = flows?.takeCards() || [];
      botMsg.before = switched ? before : null;
      botMsg.doneAt = Date.now();
      if (botMsg.music.length || botMsg.flows.length || switched) document.dispatchEvent(new CustomEvent('hp-ai-cards', { detail: botMsg }));
      botMsg.actions = actions;
      botMsg.autoRan = shouldAutoRun;
      renderAiChat();
      setAiVisualState('idle');
      return { answer: botMsg.text, executedMcp, isError: false };
    } catch (err) {
      botMsg.status = '';
      botMsg.isError = true;
      botMsg.text = tr('smart.ai_err', 'KI-Anfrage fehlgeschlagen: {msg}', { msg: err?.message || 'Error' });
      renderAiChat();
      setAiVisualState('idle');
      return { answer: botMsg.text, executedMcp: [], isError: true };
    } finally {
      if (!opts.silentFocus) {
        setTimeout(() => document.getElementById('mz-cmd-input')?.focus(), 0);
      }
    }
  }

  function renderCommandResults(query) {
    const list = document.getElementById('mz-cmd-list');
    if (!list) return;
    const rawQ = String(query || '').trim();
    const nq = normText(rawQ);
    const tokens = nq.split(/\s+/).filter(Boolean);
    const all = buildCommandItems();
    const catFiltered = cmdCategory === 'all' ? all : all.filter(it => it.cat === cmdCategory);
    const aiEnabled = getAiCfg().provider !== 'off';

    if (tokens.length) {
      const smartItems = parseSmartCommands(rawQ);
      const scored = [];
      catFiltered.forEach(it => {
        const lblN = normText(it.label);
        const hay = `${lblN} ${normText(it.sub)} ${normText(it.group)} ${normText(it.keywords)}`;
        if (tokens.every(t => hay.includes(t))) {
          const score = (lblN.startsWith(nq) ? 3 : 0) + (lblN.includes(nq) ? 2 : 0);
          scored.push({ it, score });
        }
      });
      scored.sort((a, b) => b.score - a.score);
      const localHits = [...smartItems, ...scored.map(s => s.it)];
      const aiItem = (aiEnabled && rawQ.length >= 3) ? [{
        id: 'ai:ask',
        cat: 'scenes',
        icon: '✨',
        label: tr('smart.ai_ask', 'KI fragen: „{q}“', { q: rawQ }),
        sub: tr('smart.ai_sub', 'Gemini / KI-Assistent (Shift+Enter)'),
        group: 'KI',
        _keepOpen: true,
        run: () => askSpotlightAI(rawQ)
      }] : [];
      cmdFiltered = localHits.length ? [...localHits, ...aiItem] : aiItem;
    } else if (cmdCategory === 'all') {
      const ctxItems = buildContextSuggestions();
      const recIds = getRecentCmdIds();
      const recItems = recIds
        .map(id => all.find(x => x.id === id))
        .filter(Boolean)
        .map(x => ({ ...x, _isRecent: true }));
      const usedSet = new Set([...ctxItems.map(x => x.id), ...recItems.map(x => x.id)]);
      const rest = catFiltered.filter(x => !usedSet.has(x.id)).slice(0, 12);
      cmdFiltered = [...ctxItems, ...recItems, ...rest];
    } else {
      cmdFiltered = catFiltered;
    }

    if (cmdSelectedIdx >= cmdFiltered.length) cmdSelectedIdx = 0;

    if (!cmdFiltered.length) {
      list.innerHTML = `<div class="mz-cmd-empty">${tr('smart.cmd_empty', 'Keine passenden Befehle gefunden.')}</div>`;
      return;
    }

    let lastSec = '';
    const htmlParts = [];
    cmdFiltered.forEach((it, idx) => {
      const secTitle = it._isCtx
        ? tr('smart.cmd_ctx', 'Passend zu jetzt')
        : (it._isRecent ? tr('smart.cmd_recent', 'Zuletzt genutzt') : it.group);
      if (secTitle !== lastSec) {
        lastSec = secTitle;
        htmlParts.push(`<div class="mz-cmd-sec">${secTitle}</div>`);
      }
      const icoHtml = it.colorDot
        ? `<span class="mz-cmd-ico-box"><span class="mz-mood-dot" style="background:${it.colorDot}"></span></span>`
        : `<span class="mz-cmd-ico-box${it.icoTone ? ` is-${it.icoTone}` : ''}">${it.svgId ? svgIco(it.svgId) : it.icon}</span>`;
      const statusHtml = it.statusText
        ? `<span class="mz-row-pill is-${it.statusTone || 'muted'}">${it.statusText}</span>`
        : '';
      htmlParts.push(`
        <button type="button" class="mz-cmd-item${idx === cmdSelectedIdx ? ' selected' : ''}" data-cmd-idx="${idx}">
          <span class="mz-cmd-item-l">
            ${icoHtml}
            <span class="mz-cmd-txt-col">
              <span class="mz-cmd-item-t">${it.id === 'ai:ask' ? it.label : highlightMatch(it.label, rawQ)}</span>
              ${it.sub ? `<span class="mz-cmd-item-sub">${it.sub}</span>` : ''}
            </span>
          </span>
          <span class="mz-cmd-item-r">
            ${statusHtml}
            <span class="mz-cmd-enter">↵</span>
          </span>
        </button>
      `);
    });
    list.innerHTML = htmlParts.join('');

    const selEl = list.querySelector('.mz-cmd-item.selected');
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });

    list.querySelectorAll('[data-cmd-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.cmdIdx);
        const item = cmdFiltered[idx];
        const inp = document.getElementById('mz-cmd-input');
        if (item && typeof item.run === 'function') {
          pushRecentCmdId(item.id);
          item.run();
        }
        if (item?.id !== 'ai:ask' && inp) {
          inp.value = '';
          cmdSelectedIdx = 0;
          renderCommandResults('');
        }
        setTimeout(() => inp?.focus(), 0);
      });
    });
  }

  function ensureCommandPalette() {
    let modal = document.getElementById('mz-cmd-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'mz-cmd-modal';
    modal.className = 'mz-modal-bg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="mz-cmd-box" role="dialog" aria-modal="true" aria-label="Spotlight Search">
        <div class="mz-cmd-head">
          <svg class="mz-cmd-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input type="text" class="mz-cmd-input" id="mz-cmd-input" autocomplete="off" spellcheck="false" />
          <button type="button" class="mz-cmd-esc" id="mz-cmd-close" title="Schließen" aria-label="Schließen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
        </div>
        <div class="mz-cmd-cats" id="mz-cmd-cats"></div>
        <div id="mz-cmd-ai-box" hidden></div>
        <div class="mz-cmd-list" id="mz-cmd-list"></div>
        <div class="mz-cmd-foot" id="mz-cmd-foot"></div>
      </div>
    `;
    document.body.appendChild(modal);

    const input = modal.querySelector('#mz-cmd-input');
    modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
    modal.querySelector('#mz-cmd-close')?.addEventListener('click', () => { modal.hidden = true; });
    input?.addEventListener('input', () => {
      cmdSelectedIdx = 0;
      if (!aiChatHistory.length) renderAiBox('');
      renderCommandResults(input.value);
    });
    input?.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (cmdFiltered.length) {
          cmdSelectedIdx = (cmdSelectedIdx + 1) % cmdFiltered.length;
          renderCommandResults(input.value);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (cmdFiltered.length) {
          cmdSelectedIdx = (cmdSelectedIdx - 1 + cmdFiltered.length) % cmdFiltered.length;
          renderCommandResults(input.value);
        }
      } else if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        const q = input.value.trim();
        if (q.length >= 2) askSpotlightAI(q);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const q = input.value.trim();
        if (aiChatHistory.length > 0 && getAiCfg().provider !== 'off' && q.length >= 2 && cmdSelectedIdx === 0) {
          askSpotlightAI(q);
          return;
        }
        const item = cmdFiltered[cmdSelectedIdx];
        if (item && typeof item.run === 'function') {
          pushRecentCmdId(item.id);
          item.run();
        }
        if (item?.id !== 'ai:ask') {
          input.value = '';
          cmdSelectedIdx = 0;
          renderCommandResults('');
        }
        setTimeout(() => input.focus(), 0);
      } else if (e.key === 'Escape') {
        modal.hidden = true;
      }
    });
    return modal;
  }

  function openCommandPalette() {
    const modal = ensureCommandPalette();
    const input = modal.querySelector('#mz-cmd-input');
    const foot = modal.querySelector('#mz-cmd-foot');
    if (input) {
      input.placeholder = tr('smart.cmd_ph', 'Aktion, Raum, Mood, Licht oder Befehl (z.B. „Alle Lichter aus“, „LED 40%“)…');
      input.value = '';
    }
    if (foot) foot.textContent = tr('smart.cmd_hint', '↑↓ Navigieren · Enter Ausführen · Esc Schließen');
    renderAiChat();
    cmdCategory = 'all';
    cmdSelectedIdx = 0;
    modal.hidden = false;
    renderCmdCats();
    renderCommandResults('');
    setTimeout(() => input?.focus(), 20);
  }

  // Schnittstelle für js/modern-ai.js (Oberfläche von Suche und KI-Assistent)
  window.HomePlanAI = {
    ask: q => askSpotlightAI(q),
    openPalette: () => openCommandPalette(),
    openLive: () => openLiveVoiceMode(),
    context: () => buildAiHomeContext(),
    config: () => getAiCfg(),
    mcpServers: () => getMcpServers(),
    message: i => aiChatHistory[i],
    act: a => executeAiAction(a),
    moods: () => (getSmartCfg().moodLights?.length ? MOOD_SCENES.map(({ id, label, grad }) => ({ id, label, grad })) : []),
    // Was eine Stimmung schalten würde (für die Vorschau in js/modern-preview.js) und das echte Schalten
    moodPlan: id => {
      const s = MOOD_SCENES.find(x => x.id === id);
      return s && (getSmartCfg().moodLights || []).map(l => ({ id: l.id, caps: { onoff: true, dim: s.dim }, hex: l.whiteOnly || s.mode === 'temperature' ? whiteHexFromTemp(s.temp ?? 0.5) : s.hex }));
    },
    moodRun: id => applyMoodScene(MOOD_SCENES.find(x => x.id === id)),
    nightCheck: () => openPreCheckModal()
  };

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const modal = document.getElementById('mz-cmd-modal');
      if (modal && !modal.hidden) modal.hidden = true;
      else openCommandPalette();
    } else if (e.key === 'Escape') {
      const liveModal = document.getElementById('mz-live-modal');
      if (liveModal && !liveModal.hidden) {
        stopLiveVoiceMode();
        return;
      }
      const modal = document.getElementById('mz-cmd-modal');
      if (modal && !modal.hidden) modal.hidden = true;
    }
  });

  // =========================================================================
  // Live-Sprachgespräch (Hands-Free VAD + Groq/OpenAI Whisper + MCP + TTS)
  // =========================================================================
  const liveState = {
    active: false,
    paused: false,
    phase: 'idle', // idle | listening | hearing | thinking | acting | speaking | paused
    stream: null,
    audioCtx: null,
    analyser: null,
    speakAnalyser: null,
    speakSource: null,
    micLevel: 0,
    recorder: null,
    chunks: [],
    rafId: 0,
    vizRafId: 0,
    speechStartAt: 0,
    lastVoiceAt: 0,
    heardSpeech: false,
    recStartAt: 0,
    bargeStartAt: 0,
    processing: false,
    stopSpeak: null,
    audioEl: null,
    player: null,
    textMode: false,
    wakeLock: null
  };

  // Handys spielen Ton nur ab, wenn das Abspielen beim Antippen begann. Deshalb wird dort ein
  // Player beim Öffnen freigeschaltet und für jede Antwort wiederverwendet.
  const LIVE_TOUCH = matchMedia('(pointer: coarse)').matches;
  const LIVE_SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  function primeLiveAudio() {
    if (!LIVE_TOUCH || liveState.player) return;
    const audio = new Audio(LIVE_SILENCE);
    audio.playsInline = true;
    audio.play().catch(() => {});
    liveState.player = audio;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {}
  }
  function playLiveBlob(blob) {
    const url = URL.createObjectURL(blob);
    return new Promise(resolve => {
      const audio = liveState.player || new Audio();
      audio.src = url;
      liveState.audioEl = audio;
      // Am Handy direkt ausgeben: über den AudioContext bliebe es stumm, sobald das System ihn anhält
      const detachViz = LIVE_TOUCH ? () => {} : attachSpeakAnalyser(audio);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        audio.onended = audio.onerror = null;
        detachViz();
        liveState.stopSpeak = null;
        liveState.audioEl = null;
        URL.revokeObjectURL(url);
        resolve();
      };
      liveState.stopSpeak = finish;
      audio.onended = finish;
      audio.onerror = finish;
      audio.play().catch(finish);
    });
  }

  function attachSpeakAnalyser(audio) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return () => {};
      if (!liveState.audioCtx || liveState.audioCtx.state === 'closed') {
        liveState.audioCtx = new AC();
      }
      const ctx = liveState.audioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);
      analyser.connect(ctx.destination);
      liveState.speakSource = src;
      liveState.speakAnalyser = analyser;
      return () => {
        try { src.disconnect(); } catch {}
        try { analyser.disconnect(); } catch {}
        if (liveState.speakSource === src) liveState.speakSource = null;
        if (liveState.speakAnalyser === analyser) liveState.speakAnalyser = null;
      };
    } catch {
      return () => {};
    }
  }

  const LIVE_VOICE_KEY = 'hp_live_voice';
  function scoreGermanVoice(v) {
    if (!v) return -999;
    const n = String(v.name || '');
    const l = String(v.lang || '');
    let s = /^de/i.test(l) ? 20 : -50;
    if (/de[-_]DE/i.test(l)) s += 10;
    if (/natural|online/i.test(n)) s += 50;
    if (/google/i.test(n)) s += 35;
    if (/katja|amala|conrad|killian|seraphina|florian|anna|petra|yannick/i.test(n)) s += 20;
    if (/hedda|stefan/i.test(n)) s -= 15;
    return s;
  }

  function populateLiveVoiceSelect() {
    const sel = document.getElementById('mz-live-voice');
    if (!sel) return;
    const voices = (window.speechSynthesis?.getVoices?.() || []).slice();
    const de = voices.filter(v => /^de/i.test(v.lang)).sort((a, b) => scoreGermanVoice(b) - scoreGermanVoice(a));
    const list = de.length ? de : voices.slice(0, 12);
    const saved = localStorage.getItem(LIVE_VOICE_KEY) || '';
    const cfg = getAiCfg();
    const elCfg = getElevenLabsCfg();
    const optsHtml = [];
    if (elCfg.connected && elCfg.apiKey) {
      (elCfg.voices || EL_DEFAULT_VOICES).forEach(v => {
        optsHtml.push(`<option value="__el__:${escapeAiHtml(v.id)}">✨ ElevenLabs · ${escapeAiHtml(v.name)}</option>`);
      });
    }
    if (cfg.provider === 'openai' && cfg.apiKey) {
      optsHtml.push('<option value="__openai_nova__">✨ OpenAI Neural (Nova)</option>');
    }
    list.forEach(v => {
      optsHtml.push(`<option value="${escapeAiHtml(v.name)}">🔊 ${escapeAiHtml(v.name)}</option>`);
    });
    if (!optsHtml.length) optsHtml.push('<option value="">Standard-Stimme</option>');
    sel.innerHTML = optsHtml.join('');
    if (elCfg.connected && elCfg.apiKey && (!saved || !saved.startsWith('__el__:'))) {
      const elOpt = `__el__:${elCfg.voiceId}`;
      if (Array.from(sel.options).some(o => o.value === elOpt)) sel.value = elOpt;
    } else if (saved && Array.from(sel.options).some(o => o.value === saved)) {
      sel.value = saved;
    }
  }

  function stopLiveSpeaking() {
    try { window.speechSynthesis?.cancel(); } catch {}
    if (liveState.audioEl) {
      try { liveState.audioEl.pause(); liveState.audioEl.src = ''; } catch {}
      liveState.audioEl = null;
    }
    if (typeof liveState.stopSpeak === 'function') {
      const fn = liveState.stopSpeak;
      liveState.stopSpeak = null;
      fn();
    }
  }

  const LIVE_SVG_PAUSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg><span>Pause</span>';
  const LIVE_SVG_PLAY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>Weiter</span>';

  function ensureLiveVoiceModal() {
    let modal = document.getElementById('mz-live-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'mz-live-modal';
    modal.className = 'mz-modal-bg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="mz-live-sheet" id="mz-live-sheet" role="dialog" aria-modal="true" aria-label="KI Live-Gespräch">
        <div class="mz-live-stage">
          <div class="mz-live-aura"></div>
          <canvas id="mz-live-canvas" class="mz-live-canvas" aria-hidden="true"></canvas>
        </div>
        <div class="mz-live-status" id="mz-live-status">🎙️ Ich höre zu…</div>
        <div class="mz-live-transcript" id="mz-live-transcript">
          <div class="mz-live-bot-line">Sprich einfach los – ich antworte automatisch und schalte dein Zuhause per MCP.</div>
        </div>
        <select id="mz-live-voice" class="mz-live-voice-sel" title="Stimme wählen"></select>
        <div class="mz-live-hint" id="mz-live-hint" hidden></div>
        <form class="mz-live-form" id="mz-live-form" hidden>
          <div class="mz-live-form-row">
            <input type="text" id="mz-live-input" enterkeyhint="send" autocomplete="off" placeholder="Schreiben oder diktieren…" aria-label="Nachricht an den Assistenten">
            <button type="submit" aria-label="Senden"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
          </div>
          <p id="mz-live-form-note"></p>
        </form>
        <div class="mz-live-controls">
          <button type="button" class="mz-live-ctrl-btn" id="mz-live-pause-btn">${LIVE_SVG_PAUSE}</button>
          <button type="button" class="mz-live-ctrl-btn" id="mz-live-skip-btn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg><span>Unterbrechen</span></button>
          <button type="button" class="mz-live-ctrl-btn is-end" id="mz-live-end-btn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg><span>Beenden</span></button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', e => { if (e.target === modal) stopLiveVoiceMode(); });
    modal.querySelector('#mz-live-end-btn')?.addEventListener('click', () => stopLiveVoiceMode());
    modal.querySelector('#mz-live-voice')?.addEventListener('change', e => {
      try { localStorage.setItem(LIVE_VOICE_KEY, e.target.value); } catch {}
    });
    if (typeof window.speechSynthesis !== 'undefined') {
      window.speechSynthesis.onvoiceschanged = () => populateLiveVoiceSelect();
    }
    modal.querySelector('#mz-live-pause-btn')?.addEventListener('click', () => {
      liveState.paused = !liveState.paused;
      const pauseBtn = document.getElementById('mz-live-pause-btn');
      if (pauseBtn) pauseBtn.innerHTML = liveState.paused ? LIVE_SVG_PLAY : LIVE_SVG_PAUSE;
      if (liveState.paused) {
        stopLiveSpeaking();
        stopCurrentLiveRecorder(false);
        setLivePhase('paused', '⏸️ Pausiert');
      } else {
        resumeLiveMic();
      }
    });
    modal.querySelector('#mz-live-form').addEventListener('submit', async e => {
      e.preventDefault();
      const input = document.getElementById('mz-live-input');
      const text = input.value.trim();
      if (!text || liveState.processing) return;
      primeLiveAudio();
      stopLiveSpeaking();
      input.value = '';
      input.blur();
      await answerLive(text);
    });
    modal.querySelector('#mz-live-skip-btn')?.addEventListener('click', () => {
      stopLiveSpeaking();
      if (!liveState.paused && liveState.active && !liveState.processing) liveReady();
    });
    // Wechselt man die App oder sperrt das Handy, endet die Aufnahme: sauber pausieren statt hängen bleiben
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && liveState.active && !liveState.paused && !liveState.textMode && LIVE_TOUCH) {
        document.getElementById('mz-live-pause-btn')?.click();
      } else if (!document.hidden && liveState.active) keepLiveAwake();
    });
    return modal;
  }

  function liveReady() {
    if (liveState.textMode) {
      setLivePhase('paused', '✏️ Schreib oder diktiere');
      return;
    }
    setLivePhase('listening', '🎙️ Ich höre zu…');
    startLiveRecorder();
  }

  async function keepLiveAwake() {
    try { liveState.wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  }

  // Ohne Mikrofonfreigabe: schreiben oder über die Tastatur diktieren, die Antwort wird vorgelesen
  function startLiveTextMode(note) {
    liveState.active = true;
    liveState.paused = false;
    liveState.processing = false;
    liveState.textMode = true;
    document.getElementById('mz-live-modal')?.classList.add('is-text');
    document.getElementById('mz-live-form').hidden = false;
    document.getElementById('mz-live-form-note').innerHTML = note;
    setLiveTranscript('', 'Was kann ich für dich tun?');
    liveReady();
  }

  function setLivePhase(phase, statusText) {
    liveState.phase = phase;
    const sheet = document.getElementById('mz-live-sheet');
    if (sheet) {
      sheet.className = `mz-live-sheet is-${phase}`;
    }
    const st = document.getElementById('mz-live-status');
    if (st && statusText) st.textContent = statusText;
    setAiVisualState(phase === 'acting' ? 'acting' : (phase === 'thinking' ? 'thinking' : 'idle'));
  }

  function setLiveTranscript(userText, botText) {
    const box = document.getElementById('mz-live-transcript');
    if (!box) return;
    const parts = [];
    if (userText) parts.push(`<div class="mz-live-user-line">Du: ${escapeAiHtml(userText)}</div>`);
    if (botText) parts.push(`<div class="mz-live-bot-line">KI: ${escapeAiHtml(botText)}</div>`);
    if (parts.length) {
      box.innerHTML = parts.join('');
      box.scrollTop = box.scrollHeight;
    }
  }

  function pickGermanVoice() {
    const voices = window.speechSynthesis?.getVoices?.() || [];
    const selVal = document.getElementById('mz-live-voice')?.value || localStorage.getItem(LIVE_VOICE_KEY) || '';
    if (selVal) {
      const exact = voices.find(v => v.name === selVal);
      if (exact) return exact;
    }
    const sorted = voices.slice().sort((a, b) => scoreGermanVoice(b) - scoreGermanVoice(a));
    return sorted[0] || null;
  }

  async function speakLiveAnswer(text) {
    const clean = String(text || '')
      .replace(/[*_`#]/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .trim();
    if (!clean) return;

    const cfg = getAiCfg();
    const elCfg = getElevenLabsCfg();
    const selVal = document.getElementById('mz-live-voice')?.value || localStorage.getItem(LIVE_VOICE_KEY) || '';
    if (elCfg.connected && elCfg.apiKey && (!selVal || selVal.startsWith('__el__:'))) {
      const vid = selVal.startsWith('__el__:') ? selVal.slice(7) : elCfg.voiceId;
      try {
        await speakWithElevenLabs(clean, elCfg.apiKey, vid);
        return;
      } catch {}
    }
    if (cfg.provider === 'openai' && cfg.apiKey && (!selVal || selVal === '__openai_nova__')) {
      try {
        const base = cfg.endpoint ? cfg.endpoint.replace(/\/chat\/completions\/?$/, '') : 'https://api.openai.com/v1';
        const res = await fetch(`${base}/audio/speech`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({ model: 'tts-1', voice: 'nova', input: clean })
        });
        if (res.ok) {
          await playLiveBlob(await res.blob());
          return;
        }
      } catch {}
    }

    if (typeof window.speechSynthesis === 'undefined') return;
    await new Promise(resolve => {
      try { window.speechSynthesis.cancel(); } catch {}
      const utt = new SpeechSynthesisUtterance(clean);
      utt.lang = 'de-DE';
      utt.rate = 1.03;
      const v = pickGermanVoice();
      if (v) utt.voice = v;
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          liveState.stopSpeak = null;
          resolve();
        }
      };
      liveState.stopSpeak = finish;
      utt.onend = finish;
      utt.onerror = finish;
      setTimeout(finish, Math.max(4500, clean.length * 95));
      window.speechSynthesis.speak(utt);
    });
  }

  async function transcribeLiveAudio(blob, cfg) {
    if (!blob || blob.size < 1600) return '';
    const isOpenAi = cfg.provider === 'openai';
    const url = isOpenAi
      ? ((cfg.endpoint ? cfg.endpoint.replace(/\/chat\/completions\/?$/, '') : 'https://api.openai.com/v1') + '/audio/transcriptions')
      : 'https://api.groq.com/openai/v1/audio/transcriptions';
    const model = isOpenAi ? 'whisper-1' : 'whisper-large-v3-turbo';
    const ext = /ogg/i.test(blob.type) ? 'ogg' : (/mp4/i.test(blob.type) ? 'mp4' : 'webm');

    const fd = new FormData();
    fd.append('file', blob, `voice.${ext}`);
    fd.append('model', model);
    fd.append('language', 'de');
    fd.append('response_format', 'json');

    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: fd
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `STT HTTP ${res.status}`);
    const txt = String(data?.text || '').trim();
    if (/^(\.+|vielen dank\.?|danke\.?|untertitel.*|thanks for watching\.?)$/i.test(txt)) return '';
    return txt;
  }

  function stopCurrentLiveRecorder(processAudio) {
    const rec = liveState.recorder;
    if (!rec) return;
    liveState._discardNext = !processAudio;
    liveState.recorder = null;
    if (rec.state !== 'inactive') {
      try { rec.stop(); } catch {}
    }
  }

  function startLiveRecorder() {
    if (!liveState.active || liveState.paused || liveState.processing || !liveState.stream) return;
    if (liveState.recorder && liveState.recorder.state === 'recording') return;

    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', ''];
    const mimeType = mimeCandidates.find(m => !m || (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m))) || '';
    let rec;
    try {
      rec = mimeType ? new MediaRecorder(liveState.stream, { mimeType }) : new MediaRecorder(liveState.stream);
    } catch {
      rec = new MediaRecorder(liveState.stream);
    }
    liveState.recorder = rec;
    liveState.chunks = [];
    liveState.heardSpeech = false;
    liveState.speechStartAt = 0;
    liveState.lastVoiceAt = 0;
    liveState.recStartAt = performance.now();
    liveState._discardNext = false;

    rec.ondataavailable = ev => {
      if (ev.data && ev.data.size > 0) liveState.chunks.push(ev.data);
    };
    rec.onstop = async () => {
      const discard = liveState._discardNext;
      const chunks = liveState.chunks;
      liveState.chunks = [];
      if (discard || !liveState.active || !chunks.length) return;
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      await handleLiveUtterance(blob);
    };
    rec.start(200);
  }

  async function handleLiveUtterance(blob) {
    if (!liveState.active || liveState.paused) return;
    const cfg = getAiCfg();
    if (!cfg.apiKey && (cfg.provider === 'groq' || cfg.provider === 'openai')) {
      setLivePhase('paused', 'Bitte erst Groq/OpenAI API-Key eintragen.');
      return;
    }
    liveState.processing = true;
    let text = '';
    try {
      setLivePhase('thinking', '✨ Verstehe Sprache…');
      text = await transcribeLiveAudio(blob, cfg);
    } catch (err) {
      if (liveState.active) setLiveTranscript('', `Fehler: ${err?.message || 'Unbekannt'}`);
    }
    liveState.processing = false;
    if (!liveState.active) return;
    if (!text || text.length < 2) {
      if (!liveState.paused) liveReady();
      return;
    }
    await answerLive(text);
  }

  async function answerLive(text) {
    liveState.processing = true;
    try {
      setLiveTranscript(text, '…');
      setLivePhase('thinking', '✨ KI denkt nach…');
      const res = await askSpotlightAI(text, {
        live: true,
        silentFocus: true,
        onStatus: (mode, label) => {
          if (liveState.active) setLivePhase(mode, label);
        }
      });
      if (!liveState.active) return;

      const ans = res?.answer || 'Erledigt.';
      setLiveTranscript(text, ans);
      setLivePhase('speaking', '🔊 Spricht…');
      liveState.processing = false;
      await speakLiveAnswer(ans);
    } catch (err) {
      if (liveState.active) setLiveTranscript('', `Fehler: ${err?.message || 'Unbekannt'}`);
    } finally {
      liveState.processing = false;
      if (liveState.active && !liveState.paused) liveReady();
    }
  }

  function runLiveAudioLoop() {
    if (!liveState.active || !liveState.analyser) return;
    const buf = new Uint8Array(liveState.analyser.fftSize);
    const tick = () => {
      if (!liveState.active || !liveState.analyser) return;
      liveState.analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / buf.length);
      const level = Math.min(1, rms * 8.5);
      liveState.micLevel = level;
      const sheet = document.getElementById('mz-live-sheet');
      if (sheet) sheet.style.setProperty('--mz-live-level', level.toFixed(3));

      const now = performance.now();
      if (liveState.phase === 'speaking') {
        // Handy: Lautsprecher und Mikrofon liegen nah beieinander, sonst unterbricht sich die Stimme selbst
        if (rms > (LIVE_TOUCH ? 0.09 : 0.036)) {
          if (!liveState.bargeStartAt) liveState.bargeStartAt = now;
          if (now - liveState.bargeStartAt > (LIVE_TOUCH ? 320 : 140)) {
            liveState.bargeStartAt = 0;
            stopLiveSpeaking();
          }
        } else {
          liveState.bargeStartAt = 0;
        }
      } else if (!liveState.paused && !liveState.processing && liveState.recorder?.state === 'recording') {
        if (rms > 0.024) {
          if (!liveState.speechStartAt) liveState.speechStartAt = now;
          liveState.lastVoiceAt = now;
          if (!liveState.heardSpeech && now - liveState.speechStartAt >= 120) {
            liveState.heardSpeech = true;
            setLivePhase('hearing', '🎙️ Hört zu…');
          }
        } else {
          liveState.speechStartAt = 0;
        }

        if (liveState.heardSpeech) {
          const silenceMs = now - (liveState.lastVoiceAt || now);
          const totalMs = now - liveState.recStartAt;
          if (silenceMs > 900 || totalMs > 14000) {
            stopCurrentLiveRecorder(true);
          }
        } else if (now - liveState.recStartAt > 8000) {
          // Roll over silent buffer so first words are never clipped
          stopCurrentLiveRecorder(false);
          startLiveRecorder();
        }
      }

      liveState.rafId = requestAnimationFrame(tick);
    };
    liveState.rafId = requestAnimationFrame(tick);
  }

  function stopLiveVisualizer() {
    if (liveState.vizRafId) {
      cancelAnimationFrame(liveState.vizRafId);
      liveState.vizRafId = 0;
    }
  }

  function startLiveVisualizer() {
    stopLiveVisualizer();
    const canvas = document.getElementById('mz-live-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let t = 0;
    let smoothEnergy = 0.12;
    let smoothBass = 0.10;
    let smoothMid = 0.10;
    let smoothHigh = 0.10;
    let lastShockAt = 0;
    const freqBuf = new Uint8Array(128);
    const particles = [];
    const shockwaves = [];

    const PALETTES = {
      speaking: ['56, 189, 248', '168, 85, 247', '244, 114, 182', '251, 146, 60'],
      hearing: ['56, 189, 248', '52, 211, 153', '129, 140, 248', '34, 211, 238'],
      listening: ['56, 189, 248', '99, 102, 241', '52, 211, 153', '168, 85, 247'],
      thinking: ['168, 85, 247', '96, 165, 250', '244, 114, 182', '129, 140, 248'],
      acting: ['52, 211, 153', '56, 189, 248', '251, 191, 36', '16, 185, 129'],
      paused: ['100, 116, 139', '148, 163, 184', '71, 85, 105', '100, 116, 139'],
      idle: ['56, 189, 248', '129, 140, 248', '168, 85, 247', '52, 211, 153']
    };

    const spawnParticle = (cx, cy, color, speedScale) => {
      if (particles.length >= 28) return;
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 1.4) * speedScale;
      particles.push({
        x: cx + Math.cos(angle) * 28,
        y: cy + Math.sin(angle) * 28,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        r: 1.2 + Math.random() * 2.2,
        life: 1,
        decay: 0.012 + Math.random() * 0.018,
        color
      });
    };

    const frame = () => {
      const modal = document.getElementById('mz-live-modal');
      if (!modal || modal.hidden) {
        liveState.vizRafId = 0;
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const W = Math.max(240, Math.round(rect.width));
      const H = Math.max(140, Math.round(rect.height));
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const phase = liveState.phase || 'listening';
      const pal = PALETTES[phase] || PALETTES.listening;
      t += phase === 'speaking' ? 0.036 : (phase === 'thinking' || phase === 'acting' ? 0.042 : (phase === 'paused' ? 0.012 : 0.024));

      let targetBass = 0.08;
      let targetMid = 0.08;
      let targetHigh = 0.08;
      let targetEnergy = 0.10;

      if (phase === 'speaking') {
        if (liveState.speakAnalyser) {
          liveState.speakAnalyser.getByteFrequencyData(freqBuf);
          let b = 0, m = 0, h = 0;
          for (let i = 1; i <= 6; i++) b += freqBuf[i] || 0;
          for (let i = 7; i <= 24; i++) m += freqBuf[i] || 0;
          for (let i = 25; i <= 60; i++) h += freqBuf[i] || 0;
          targetBass = Math.min(1, (b / (6 * 255)) * 1.45);
          targetMid = Math.min(1, (m / (18 * 255)) * 1.65);
          targetHigh = Math.min(1, (h / (36 * 255)) * 1.95);
          targetEnergy = Math.max(0.28, targetBass * 0.45 + targetMid * 0.38 + targetHigh * 0.25);
        } else {
          // Organic multi-harmonic speech envelope for browser SpeechSynthesis fallback
          const syl = Math.max(0, Math.sin(t * 5.8) * 0.5 + 0.5) * Math.max(0, Math.sin(t * 2.3 + 0.7) * 0.5 + 0.5);
          targetBass = 0.30 + 0.52 * syl;
          targetMid = 0.26 + 0.56 * Math.abs(Math.sin(t * 7.4));
          targetHigh = 0.20 + 0.48 * Math.abs(Math.cos(t * 10.6));
          targetEnergy = 0.38 + 0.46 * syl;
        }
      } else if (phase === 'hearing' || phase === 'listening') {
        const mic = liveState.micLevel || 0;
        if (liveState.analyser && mic > 0.03) {
          liveState.analyser.getByteFrequencyData(freqBuf);
          let b = 0, m = 0;
          for (let i = 1; i <= 8; i++) b += freqBuf[i] || 0;
          for (let i = 9; i <= 32; i++) m += freqBuf[i] || 0;
          targetBass = Math.min(1, Math.max(mic * 0.85, (b / (8 * 255)) * 1.3));
          targetMid = Math.min(1, Math.max(mic * 0.7, (m / (24 * 255)) * 1.4));
          targetHigh = Math.min(1, mic * 0.65);
        } else {
          targetBass = 0.10 + mic * 0.85;
          targetMid = 0.08 + mic * 0.75;
          targetHigh = 0.06 + mic * 0.55;
        }
        targetEnergy = Math.min(1, 0.14 + mic * 0.86);
      } else if (phase === 'thinking' || phase === 'acting') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.8);
        targetBass = 0.34 + 0.24 * pulse;
        targetMid = 0.38 + 0.26 * Math.cos(t * 4.9);
        targetHigh = 0.32 + 0.25 * Math.sin(t * 6.2);
        targetEnergy = 0.48 + 0.20 * pulse;
      } else if (phase === 'paused') {
        targetBass = 0.04;
        targetMid = 0.04;
        targetHigh = 0.04;
        targetEnergy = 0.06;
      }

      const atk = 0.28;
      const rel = 0.14;
      smoothEnergy += (targetEnergy - smoothEnergy) * (targetEnergy > smoothEnergy ? atk : rel);
      smoothBass += (targetBass - smoothBass) * (targetBass > smoothBass ? atk : rel);
      smoothMid += (targetMid - smoothMid) * (targetMid > smoothMid ? atk : rel);
      smoothHigh += (targetHigh - smoothHigh) * (targetHigh > smoothHigh ? atk : rel);

      const cx = W * 0.5;
      const cy = H * 0.5;

      // 1. Ambient Nebula Glow
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.min(W, H) * (0.48 + smoothEnergy * 0.26);
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, glowR);
      bgGrad.addColorStop(0, `rgba(${pal[0]}, ${0.22 + smoothEnergy * 0.28})`);
      bgGrad.addColorStop(0.45, `rgba(${pal[1]}, ${0.12 + smoothEnergy * 0.16})`);
      bgGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 2. Siri-Style Luminous Sound Ribbons across full width
      const ribbonCount = 4;
      const ribbonBaseAmp = phase === 'speaking' ? (16 + smoothEnergy * 42) : (phase === 'paused' ? 3 : 7 + smoothEnergy * 24);
      for (let r = 0; r < ribbonCount; r++) {
        const amp = ribbonBaseAmp * (1 - r * 0.16) * (r % 2 === 0 ? 1 : -0.88);
        const freq = 2.2 + r * 0.75;
        const speed = t * (2.4 + r * 0.65);
        const col = pal[r % pal.length];
        const alpha = phase === 'speaking' ? (0.42 - r * 0.06) : (0.18 + smoothEnergy * 0.22 - r * 0.03);

        ctx.beginPath();
        const steps = 64;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * W;
          const env = Math.pow(Math.sin(Math.PI * u), 1.75);
          const wave = Math.sin(u * Math.PI * freq + speed) * 0.65
                     + Math.sin(u * Math.PI * (freq * 1.8) - speed * 1.3 + r) * 0.35;
          const y = cy + wave * amp * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(W, cy);
        for (let i = steps; i >= 0; i--) {
          const u = i / steps;
          const x = u * W;
          const env = Math.pow(Math.sin(Math.PI * u), 1.75);
          const wave = Math.sin(u * Math.PI * freq + speed) * 0.65
                     + Math.sin(u * Math.PI * (freq * 1.8) - speed * 1.3 + r) * 0.35;
          const y = cy - wave * amp * 0.55 * env;
          ctx.lineTo(x, y);
        }
        ctx.closePath();

        const rGrad = ctx.createLinearGradient(0, cy - ribbonBaseAmp, W, cy + ribbonBaseAmp);
        rGrad.addColorStop(0, `rgba(${col}, 0)`);
        rGrad.addColorStop(0.25, `rgba(${col}, ${Math.max(0.05, alpha * 0.55)})`);
        rGrad.addColorStop(0.5, `rgba(${pal[(r + 1) % pal.length]}, ${Math.max(0.08, alpha)})`);
        rGrad.addColorStop(0.75, `rgba(${col}, ${Math.max(0.05, alpha * 0.55)})`);
        rGrad.addColorStop(1, `rgba(${col}, 0)`);
        ctx.fillStyle = rGrad;
        ctx.fill();

        ctx.strokeStyle = `rgba(${col}, ${Math.min(0.85, alpha * 1.65)})`;
        ctx.lineWidth = phase === 'speaking' ? 1.6 : 1.1;
        ctx.stroke();
      }

      // 3. Morphing Liquid-Plasma Energy Core (3 overlapping organic blobs)
      const coreBaseR = Math.min(W, H) * (0.21 + smoothEnergy * 0.055);
      const blobVerts = 64;
      for (let b = 0; b < 3; b++) {
        const bR = coreBaseR * (1.06 - b * 0.14);
        const colA = pal[b % pal.length];
        const colB = pal[(b + 1) % pal.length];
        const warp = (phase === 'speaking' ? 0.20 : 0.11) + smoothBass * 0.18 + smoothMid * 0.12;

        ctx.beginPath();
        for (let i = 0; i <= blobVerts; i++) {
          const theta = (i / blobVerts) * Math.PI * 2;
          const n1 = Math.sin(theta * 2 + t * (2.1 + b * 0.7) + b * 1.4) * (0.45 * warp);
          const n2 = Math.sin(theta * 3 - t * (3.0 + b * 0.5) + b * 2.1) * (0.35 * warp);
          const n3 = Math.sin(theta * 5 + t * (4.4 - b * 0.6)) * (0.20 * warp * (0.5 + smoothHigh));
          const r = bR * (1 + n1 + n2 + n3);
          const px = cx + Math.cos(theta) * r;
          const py = cy + Math.sin(theta) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();

        const ox = Math.cos(t * 1.7 + b * 2) * (bR * 0.25);
        const oy = Math.sin(t * 1.9 + b * 2) * (bR * 0.25);
        const bGrad = ctx.createRadialGradient(cx + ox, cy + oy, 2, cx, cy, bR * 1.28);
        bGrad.addColorStop(0, `rgba(255, 255, 255, ${b === 2 ? 0.62 : 0.26})`);
        bGrad.addColorStop(0.35, `rgba(${colA}, ${0.52 + smoothEnergy * 0.28})`);
        bGrad.addColorStop(0.82, `rgba(${colB}, ${0.28 + smoothEnergy * 0.24})`);
        bGrad.addColorStop(1, `rgba(${colB}, 0)`);
        ctx.fillStyle = bGrad;
        ctx.fill();

        if (b === 0) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${0.18 + smoothEnergy * 0.30})`;
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
      }

      // 4. Sonic Shockwaves & Micro-Sparks on vocal peaks
      const now = performance.now();
      if ((phase === 'speaking' || phase === 'acting' || phase === 'hearing') && smoothEnergy > 0.42) {
        if (now - lastShockAt > (phase === 'speaking' ? 280 : 420) && shockwaves.length < 6) {
          lastShockAt = now;
          shockwaves.push({
            r: coreBaseR * 0.85,
            maxR: Math.min(W, H) * 0.62,
            alpha: 0.55,
            color: pal[Math.floor(Math.random() * pal.length)]
          });
        }
        if (Math.random() < 0.45) {
          spawnParticle(cx, cy, pal[Math.floor(Math.random() * pal.length)], 0.9 + smoothEnergy * 1.4);
        }
      } else if (phase !== 'paused' && Math.random() < 0.08) {
        spawnParticle(cx, cy, pal[0], 0.45);
      }

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.r += 2.2 + smoothEnergy * 2.6;
        sw.alpha *= 0.94;
        if (sw.alpha < 0.02 || sw.r >= sw.maxR) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, sw.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${sw.color}, ${sw.alpha})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= p.decay;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.color}, ${p.life * 0.8})`;
        ctx.fill();
      }

      ctx.restore();
      liveState.vizRafId = requestAnimationFrame(frame);
    };

    liveState.vizRafId = requestAnimationFrame(frame);
  }

  async function openLiveVoiceMode() {
    try {
      const modal = ensureLiveVoiceModal();
      populateLiveVoiceSelect();
      const hintEl = document.getElementById('mz-live-hint');
      const pauseBtn = document.getElementById('mz-live-pause-btn');
      if (hintEl) { hintEl.hidden = true; hintEl.innerHTML = ''; }
      if (pauseBtn) pauseBtn.innerHTML = LIVE_SVG_PAUSE;

      primeLiveAudio();
      liveState.textMode = false;
      modal.classList.remove('is-text');
      document.getElementById('mz-live-form').hidden = true;
      modal.hidden = false;
      startLiveVisualizer();

      const cfg = getAiCfg();
      if (!navigator.mediaDevices?.getUserMedia) {
        startLiveTextMode(LIVE_TOUCH
          ? 'Tipp ins Feld und dann auf das Mikrofon deiner Tastatur. Freihändig sprechen erlauben Handys nur über https.' + (/Android/i.test(navigator.userAgent)
            ? `<details><summary>In Chrome trotzdem freischalten</summary><code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code> öffnen, <code>${location.origin}</code> eintragen, auf „Enabled“ stellen und Chrome neu starten.</details>` : '')
          : `Freihändig sprechen erlauben Browser nur über https.<details><summary>Am PC trotzdem freischalten</summary><b>Einmalig aktivieren:</b><br>• <b>Firefox:</b> <code>about:config</code> → <code>media.devices.insecure.enabled</code> &amp; <code>media.getusermedia.insecure.enabled</code> auf <code>true</code><br>• <b>Chrome/Edge:</b> <code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code> → <code>${escapeAiHtml(location.origin)}</code> eintragen</details>`);
        return;
      }
      if (cfg.provider !== 'groq' && cfg.provider !== 'openai') {
        startLiveTextMode('Freihändig sprechen geht mit Groq oder OpenAI als Anbieter. Hier kannst du schreiben oder über die Tastatur diktieren.');
        return;
      }

      liveState.active = true;
      liveState.paused = false;
      liveState.processing = false;
      liveState.micLevel = 0;
      // Noch im Antippen anlegen, sonst startet iOS den AudioContext stumm
      const AC = window.AudioContext || window.webkitAudioContext;
      liveState.audioCtx = new AC();
      liveState.audioCtx.resume().catch(() => {});
      try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
      keepLiveAwake();
      await startLiveMic();
    } catch (err) {
      liveMicFailed(err);
    }
  }

  function liveMicFailed(err) {
    if (!liveState.active) return;
    const denied = err?.name === 'NotAllowedError';
    startLiveTextMode(denied
      ? 'Das Mikrofon ist für diese Seite gesperrt. Du kannst es in den Einstellungen des Browsers erlauben oder hier schreiben.'
      : `Mikrofon nicht verfügbar (${escapeAiHtml(err?.message || 'unbekannter Fehler')}). Du kannst hier schreiben.`);
  }

  async function startLiveMic() {
    setLivePhase('listening', '🎙️ Verbinde Mikrofon…');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    if (!liveState.active) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    liveState.stream = stream;
    const audioCtx = liveState.audioCtx;
    if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    liveState.analyser = analyser;
    if (liveState.rafId) cancelAnimationFrame(liveState.rafId);
    runLiveAudioLoop();
    if (!liveState.paused) liveReady();
  }

  // Nach einer Pause: hat das System die Aufnahme beendet, das Mikrofon neu holen
  async function resumeLiveMic() {
    if (liveState.textMode) return liveReady();
    const alive = liveState.stream?.getAudioTracks().some(t => t.readyState === 'live' && !t.muted);
    if (liveState.audioCtx?.state !== 'running') liveState.audioCtx?.resume().catch(() => {});
    if (alive) return liveReady();
    try {
      liveState.stream?.getTracks().forEach(t => t.stop());
      await startLiveMic();
    } catch (err) { liveMicFailed(err); }
  }

  function stopLiveVoiceMode() {
    liveState.active = false;
    liveState.paused = false;
    liveState.processing = false;
    liveState.micLevel = 0;
    stopLiveVisualizer();
    if (liveState.rafId) { cancelAnimationFrame(liveState.rafId); liveState.rafId = 0; }
    stopCurrentLiveRecorder(false);
    stopLiveSpeaking();
    if (liveState.stream) {
      liveState.stream.getTracks().forEach(t => t.stop());
      liveState.stream = null;
    }
    if (liveState.audioCtx) {
      try { liveState.audioCtx.close(); } catch {}
      liveState.audioCtx = null;
    }
    liveState.analyser = null;
    liveState.player = null;
    liveState.wakeLock?.release().catch(() => {});
    liveState.wakeLock = null;
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch {}
    setAiVisualState('idle');
    const modal = document.getElementById('mz-live-modal');
    if (modal) modal.hidden = true;
  }

  // Live-Aktivitäts-Feed
  const ACT_STORAGE_KEY = 'mz_activity_feed';
  let activityFeed = [];
  try {
    activityFeed = JSON.parse(localStorage.getItem(ACT_STORAGE_KEY) || '[]');
    if (!Array.isArray(activityFeed)) activityFeed = [];
  } catch { activityFeed = []; }
  let activityInitialized = false;
  let activityFilter = 'all';
  const prevActivitySnap = {};

  function pushActivityEntry(cat, icon, name, valKey, tone) {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    activityFeed.unshift({ ts, cat, icon, name, valKey, tone });
    if (activityFeed.length > 30) activityFeed.length = 30;
    try { localStorage.setItem(ACT_STORAGE_KEY, JSON.stringify(activityFeed)); } catch {}
  }

  function trackActivityChanges() {
    const sc = getSmartCfg();
    const d = dash();
    if (!d) return;
    const current = {};

    (sc.lampDevices || []).forEach(l => {
      const v = getVal(`${l.id}:onoff`);
      if (v === undefined) return;
      const b = Boolean(v);
      current[`lamp:${l.id}`] = { val: b, cat: 'lights', icon: b ? '💡' : '🌑', name: l.name, valKey: b ? 'smart.act_on' : 'smart.act_off', tone: b ? 'ok' : 'muted' };
    });

    (sc.mediaDevices || []).forEach(m => {
      const v = getVal(`${m.id}:onoff`);
      if (v === undefined) return;
      const b = Boolean(v);
      current[`media:${m.id}`] = { val: b, cat: 'media', icon: '📺', name: m.name, valKey: b ? 'smart.act_on' : 'smart.act_off', tone: b ? 'info' : 'muted' };
    });

    (sc.blindsDevices || []).forEach(bl => {
      const raw = Number(getVal(`${bl.id}:windowcoverings_set`));
      if (!Number.isFinite(raw)) return;
      const pct = Math.round(raw * 10) * 10;
      current[`blind:${bl.id}`] = { val: pct, cat: 'lights', icon: '🪟', name: bl.name, valKey: `raw:${pct}%`, tone: pct > 0 ? 'info' : 'muted' };
    });

    if (sc.roborockId) {
      const v = getVal(`${sc.roborockId}:is_cleaning`);
      if (v !== undefined) {
        const b = Boolean(v);
        current[`robo:${sc.roborockId}`] = { val: b, cat: 'media', icon: '🤖', name: 'Roborock', valKey: b ? 'smart.act_playing' : 'smart.act_paused', tone: b ? 'ok' : 'muted' };
      }
    }

    if (sc.secLogicId) {
      const v = getVal(`__logic:${sc.secLogicId}`);
      if (v !== undefined) {
        const b = Boolean(v);
        current[`sec:${sc.secLogicId}`] = { val: b, cat: 'sensors', icon: '🛡️', name: tr('smart.pc_security', 'Sicherheit').replace(/^🛡️\s*/, ''), valKey: b ? 'smart.pc_armed' : 'smart.pc_off', tone: b ? 'ok' : 'warn' };
      }
    }

    const devs = d.state?.devices || {};
    Object.keys(devs).forEach(id => {
      const dev = devs[id];
      const caps = dev?.capabilitiesObj;
      if (!caps) return;
      if (caps.alarm_motion) {
        const b = Boolean(caps.alarm_motion.value);
        current[`mot:${id}`] = { val: b, cat: 'sensors', icon: '🏃', name: dev.name, valKey: b ? 'smart.act_motion' : 'smart.act_quiet', tone: b ? 'warn' : 'muted' };
      } else if (caps.alarm_presence) {
        const b = Boolean(caps.alarm_presence.value);
        current[`pres:${id}`] = { val: b, cat: 'sensors', icon: '📡', name: dev.name, valKey: b ? 'smart.act_motion' : 'smart.act_quiet', tone: b ? 'ok' : 'muted' };
      }
    });

    if (!activityInitialized) {
      Object.keys(current).forEach(k => { prevActivitySnap[k] = current[k].val; });
      if (Object.keys(current).length > 0) activityInitialized = true;
      return;
    }

    Object.keys(current).forEach(k => {
      const item = current[k];
      if (k in prevActivitySnap && prevActivitySnap[k] !== item.val) {
        pushActivityEntry(item.cat, item.icon, item.name, item.valKey, item.tone);
      }
      prevActivitySnap[k] = item.val;
    });
  }

  function ensureActivityFeedCard() {
    const grid = document.querySelector('[data-view="v4"] > .grid');
    if (!grid) return;

    let card = document.getElementById('mz-activity-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'mz-activity-card';
      card.className = 'card mz-activity-card';
      card.innerHTML = `
        <div class="mz-card-head-row">
          <h2><span data-i18n="smart.act_title">${tr('smart.act_title', 'Letzte Ereignisse')}</span></h2>
          <button type="button" class="mz-mood-off" id="mz-act-clear-btn">${tr('smart.act_clear', 'Leeren')}</button>
        </div>
        <div class="mz-act-filters" id="mz-act-filters"></div>
        <div class="mz-act-list" id="mz-act-list"></div>
      `;
      grid.appendChild(card);

      card.querySelector('#mz-act-clear-btn')?.addEventListener('click', () => {
        activityFeed = [];
        try { localStorage.removeItem(ACT_STORAGE_KEY); } catch {}
        ensureActivityFeedCard();
      });
    }

    const titleEl = card.querySelector('[data-i18n="smart.act_title"]');
    if (titleEl) titleEl.textContent = tr('smart.act_title', 'Letzte Ereignisse');
    const clearBtn = card.querySelector('#mz-act-clear-btn');
    if (clearBtn) clearBtn.textContent = tr('smart.act_clear', 'Leeren');

    const filtersEl = card.querySelector('#mz-act-filters');
    if (filtersEl) {
      const filters = [
        ['all', tr('smart.act_all', 'Alle')],
        ['lights', tr('smart.act_lights', 'Lichter')],
        ['sensors', tr('smart.act_sensors', 'Sensoren')],
        ['media', tr('smart.act_media', 'Medien & Sauger')]
      ];
      filtersEl.innerHTML = filters.map(([id, lbl]) => `
        <button type="button" class="mz-act-pill${activityFilter === id ? ' active' : ''}" data-act-filter="${id}">${lbl}</button>
      `).join('');
      filtersEl.querySelectorAll('[data-act-filter]').forEach(btn => {
        btn.addEventListener('click', () => {
          activityFilter = btn.dataset.actFilter;
          ensureActivityFeedCard();
        });
      });
    }

    const listEl = card.querySelector('#mz-act-list');
    if (listEl) {
      const rows = activityFilter === 'all' ? activityFeed : activityFeed.filter(e => e.cat === activityFilter);
      if (!rows.length) {
        listEl.innerHTML = `<div class="mz-act-empty">${tr('smart.act_empty', 'Noch keine neuen Ereignisse seit dem Start.')}</div>`;
      } else {
        listEl.innerHTML = rows.slice(0, 15).map(e => {
          const valTxt = String(e.valKey || '').startsWith('raw:') ? e.valKey.slice(4) : tr(e.valKey, e.valKey);
          return `
            <div class="mz-act-row">
              <span class="mz-act-l">
                <span class="mz-act-time">${e.ts}</span>
                <span>${e.icon}</span>
                <span class="mz-act-name">${e.name}</span>
              </span>
              <span class="mz-row-pill is-${e.tone || 'muted'}">${valTxt}</span>
            </div>
          `;
        }).join('');
      }
    }
  }

  window.updateSmartDashboard = function () {
    initAiSettingsUI();
    initElevenLabsUI();
    initMcpSettingsUI();
    ensureBriefingBar();
    ensureVentCard();
    ensureMoodMixerCard();
    ensureRoborockPitstopCard();
    applyMediaGlow();
    trackActivityChanges();
    ensureActivityFeedCard();
  };

  // =========================================================================
  // TEIL B: 3D-HAUS (Sonnenstand & Sunbeams, Ultra-leichtes Wetter, Heatmap, Tap-to-Clean)
  // =========================================================================

  const smart3d = {
    initialized: false,
    weatherMode: localStorage.getItem('hp_3d_weather_mode') || 'auto',
    heatmapMode: localStorage.getItem('hp_3d_heatmap_mode') || 'off',
    sunBeams: [],
    heatmapMeshes: [],
    weatherPoints: null,
    weatherVel: null,
    weatherCount: 110,
    activeWeatherType: 'none',
    sunTimer: 0,
    sunFactor: 0.5,
    lastShutterKey: ''
  };

  function getSunState(now) {
    const h = now.getHours() + now.getMinutes() / 60;
    const w = dash()?.state?.weather;
    let sr = 7.5;
    let ss = 17.5;
    if (w?.sunrise && w?.sunset) {
      const dSr = new Date(w.sunrise);
      const dSs = new Date(w.sunset);
      if (!isNaN(dSr.getTime())) sr = dSr.getHours() + dSr.getMinutes() / 60;
      if (!isNaN(dSs.getTime())) ss = dSs.getHours() + dSs.getMinutes() / 60;
    }

    if (h >= sr && h <= ss) {
      const t = (h - sr) / Math.max(1, ss - sr);
      const az = (1 - t * 2) * 10;
      const elev = 5 + Math.sin(t * Math.PI) * 11;
      const warmth = Math.sin(t * Math.PI);
      const colorHex = warmth < 0.35 ? 0xffb36b : (warmth < 0.7 ? 0xfff1d6 : 0xf8fafc);
      return {
        isDay: true,
        pos: [az, elev, 6.5 - Math.sin(t * Math.PI) * 4.5],
        color: colorHex,
        dirIntensity: 0.28 + warmth * 0.22,
        ambColor: warmth < 0.35 ? 0xb8a398 : 0xa3b3c6,
        sunFactor: 0.35 + warmth * 0.65
      };
    }
    return {
      isDay: false,
      pos: [-6, 13, 8],
      color: 0x93c5fd,
      dirIntensity: 0.22,
      ambColor: 0x64748b,
      sunFactor: 0.08
    };
  }

  function getWeatherKind() {
    if (smart3d.weatherMode === 'off') return 'off';
    if (smart3d.weatherMode === 'rain') return 'rain';
    if (smart3d.weatherMode === 'snow') return 'snow';
    const code = dash()?.state?.weather?.code;
    if (typeof code !== 'number') return 'clear';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code === 45 || code === 48) return 'fog';
    if (code === 2 || code === 3) return 'cloudy';
    return 'clear';
  }

  function applySunAndBeams(force = false) {
    if (typeof dirLight === 'undefined' || typeof ambientLight === 'undefined') return;
    // Neues Design: echter Sonnenstand und Wetter aus js/modern-sky.js
    if (window.HomePlanSky) {
      smart3d.sunBeams.forEach(b => { b.mesh.visible = false; });
      try { window.HomePlanSky.apply(smart3d.weatherMode, smart3d.heatmapMode !== 'off', force); } catch (e) { console.error('Himmel:', e); }
      return;
    }
    const sun = getSunState(new Date());
    const wx = getWeatherKind();
    smart3d.sunFactor = sun.sunFactor;

    let wxDim = 1.0;
    let fogColor = null;
    let fogDensity = 0;
    if (wx === 'cloudy') { wxDim = 0.68; fogColor = 0x1e293b; fogDensity = 0.014; }
    else if (wx === 'fog') { wxDim = 0.52; fogColor = 0x475569; fogDensity = 0.032; }
    else if (wx === 'rain') { wxDim = 0.50; fogColor = 0x0f172a; fogDensity = 0.022; }
    else if (wx === 'snow') { wxDim = 0.78; fogColor = 0x334155; fogDensity = 0.018; }

    dirLight.position.set(sun.pos[0], sun.pos[1], sun.pos[2]);
    dirLight.color.setHex(wx === 'rain' ? 0x93c5fd : (wx === 'cloudy' ? 0xcbd5e1 : sun.color));
    dirLight.intensity = sun.dirIntensity * wxDim;
    ambientLight.color.setHex(wx === 'cloudy' || wx === 'fog' ? 0x94a3b8 : sun.ambColor);

    if (typeof scene !== 'undefined' && typeof THREE !== 'undefined') {
      if (fogColor && fogDensity > 0) {
        if (!scene.fog || !(scene.fog instanceof THREE.FogExp2)) {
          scene.fog = new THREE.FogExp2(fogColor, fogDensity);
        } else {
          scene.fog.color.setHex(fogColor);
          scene.fog.density = fogDensity;
        }
      } else if (scene.fog) {
        scene.fog = null;
      }
    }

    const canvasBox = document.getElementById('canvas-container');
    if (canvasBox) canvasBox.dataset.weather = wx;

    const shutters = Array.isArray(window.windowShutters) ? window.windowShutters : [];
    const key = sun.sunFactor.toFixed(2) + '|' + wx + '|' + shutters.map(s => s.position.toFixed(2)).join(',');
    if (!force && key === smart3d.lastShutterKey) return;
    smart3d.lastShutterKey = key;

    smart3d.sunBeams.forEach(item => {
      const openRatio = item.shutter ? item.shutter.position : 1;
      const op = Math.max(0, Math.min(0.24, openRatio * sun.sunFactor * wxDim * 0.22));
      item.mesh.visible = op > 0.015 && smart3d.heatmapMode === 'off';
      item.mesh.material.opacity = op;
      item.mesh.material.color.setHex(sun.isDay ? 0xfde68a : 0x60a5fa);
    });
  }

  function buildSunBeams() {
    if (typeof THREE === 'undefined' || typeof houseRoot === 'undefined') return;
    smart3d.sunBeams.forEach(b => houseRoot.remove(b.mesh));
    smart3d.sunBeams = [];

    const shutters = Array.isArray(window.windowShutters) ? window.windowShutters : [];
    shutters.forEach(ws => {
      const geo = new THREE.PlaneGeometry(Math.max(0.6, ws.len * 0.85), 1.35);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = -ws.angle;
      const inX = ws.cx > 5.5 ? -0.75 : 0;
      const inZ = ws.cz < -4.0 ? 0.75 : 0;
      mesh.position.set(ws.cx + inX, 0.025, ws.cz + inZ);
      houseRoot.add(mesh);
      smart3d.sunBeams.push({ mesh, shutter: ws });
    });
    applySunAndBeams(true);
  }

  function buildWeatherPoints() {
    if (typeof THREE === 'undefined' || typeof scene === 'undefined' || smart3d.weatherPoints) return;
    const count = smart3d.weatherCount;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 14 + 1.7;
      pos[i * 3 + 1] = Math.random() * 6.5 + 0.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 15 + 1.0;
      vel[i] = 0.8 + Math.random() * 0.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x93c5fd,
      size: 0.08,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    const pts = new THREE.Points(geo, mat);
    pts.visible = false;
    pts.frustumCulled = false;
    scene.add(pts);
    smart3d.weatherPoints = pts;
    smart3d.weatherVel = vel;
  }

  function resolveEffectiveWeather() {
    if (smart3d.weatherMode === 'off') return 'none';
    if (smart3d.weatherMode === 'rain' || smart3d.weatherMode === 'snow') return smart3d.weatherMode;
    const code = dash()?.state?.weather?.code;
    if (typeof code !== 'number') return 'none';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    return 'none';
  }

  function syncWeatherVisual() {
    if (!smart3d.weatherPoints || window.HomePlanSky) return;
    const view5 = document.querySelector('.view[data-view="v5"]');
    const is3dVisible = !view5 || view5.classList.contains('active');
    const eff = is3dVisible ? resolveEffectiveWeather() : 'none';
    smart3d.activeWeatherType = eff;
    if (eff === 'none') {
      smart3d.weatherPoints.visible = false;
      return;
    }
    smart3d.weatherPoints.visible = true;
    const mat = smart3d.weatherPoints.material;
    if (eff === 'rain') {
      mat.color.setHex(0x7dd3fc);
      mat.size = 0.075;
      mat.opacity = 0.52;
    } else {
      mat.color.setHex(0xf1f5f9);
      mat.size = 0.11;
      mat.opacity = 0.72;
    }
  }

  function buildHeatmapMeshes() {
    if (typeof THREE === 'undefined' || typeof houseRoot === 'undefined') return;
    smart3d.heatmapMeshes.forEach(h => houseRoot.remove(h.mesh));
    smart3d.heatmapMeshes = [];
    const rooms = getSmartCfg().heatmapRooms || [];
    rooms.forEach(r => {
      const geo = new THREE.PlaneGeometry(r.w, r.d);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.44,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(r.x, 0.018, r.z);
      mesh.visible = false;
      houseRoot.add(mesh);
      smart3d.heatmapMeshes.push({ room: r, mesh });
    });
  }

  function tempToHex(t) {
    if (!Number.isFinite(t)) return 0x475569;
    if (t <= 18) return 0x3b82f6;
    if (t <= 21) return 0x06b6d4;
    if (t <= 23.5) return 0x22c55e;
    if (t <= 25.5) return 0xf59e0b;
    return 0xef4444;
  }

  function luxToHex(lx) {
    if (!Number.isFinite(lx)) return 0x334155;
    if (lx < 15) return 0x1e293b;
    if (lx < 80) return 0x3b82f6;
    if (lx < 250) return 0x0ea5e9;
    return 0xfacc15;
  }

  function getRoomPowerWatts(room) {
    const sc = getSmartCfg();
    const list = sc.energyRooms || [];
    const rName = String(room.name || '').toLowerCase();
    const match = list.find(e => {
      const en = String(e.name || '').toLowerCase();
      return rName === en || rName.startsWith(en) || en.startsWith(rName);
    });
    if (!match || !Array.isArray(match.ids)) return NaN;
    let sum = 0;
    let hasAny = false;
    match.ids.forEach(id => {
      const v = Number(getVal(`${id}:measure_power`));
      if (Number.isFinite(v)) {
        sum += v;
        hasAny = true;
      }
    });
    return hasAny ? sum : NaN;
  }

  function powerToHex(w) {
    if (!Number.isFinite(w) || w <= 1) return 0x334155;
    if (w < 30) return 0x22c55e;
    if (w < 120) return 0x38bdf8;
    if (w < 300) return 0xf59e0b;
    return 0xef4444;
  }

  function applyHeatmap() {
    const mode = smart3d.heatmapMode;
    const powerSummaries = [];
    smart3d.heatmapMeshes.forEach(({ room, mesh }) => {
      if (mode === 'off') {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      if (mode === 'power') {
        const w = getRoomPowerWatts(room);
        mesh.material.color.setHex(powerToHex(w));
        mesh.material.opacity = Number.isFinite(w) && w > 0 ? 0.48 : 0.16;
        if (Number.isFinite(w) && w > 0) powerSummaries.push(`${room.name}: ${Math.round(w)}W`);
      } else {
        const key = mode === 'temp' ? room.tempKey : room.luxKey;
        const val = key ? Number(getVal(key)) : NaN;
        mesh.material.color.setHex(mode === 'temp' ? tempToHex(val) : luxToHex(val));
        mesh.material.opacity = Number.isFinite(val) ? 0.45 : 0.16;
      }
    });
    const legend = document.getElementById('hp-heatmap-legend');
    if (legend) {
      legend.style.display = mode === 'off' ? 'none' : 'flex';
      if (mode === 'temp') {
        legend.innerHTML = `<span>${tr('smart.hm_leg_temp', '🌡️ Temperatur:')}</span><i style="background:#3b82f6"></i>&lt;18°<i style="background:#22c55e"></i>21–23°<i style="background:#f59e0b"></i>24–25°<i style="background:#ef4444"></i>&gt;26°`;
      } else if (mode === 'power') {
        const extra = powerSummaries.length ? ` · ${powerSummaries.slice(0, 2).join(' · ')}` : '';
        legend.innerHTML = `<span>${tr('smart.hm_leg_power', '⚡ Leistung:')}</span><i style="background:#22c55e"></i>&lt;30W<i style="background:#38bdf8"></i>&lt;120W<i style="background:#f59e0b"></i>&lt;300W<i style="background:#ef4444"></i>&gt;300W<span>${extra}</span>`;
      } else {
        legend.innerHTML = `<span>${tr('smart.hm_leg_lux', '☀️ Helligkeit:')}</span><i style="background:#1e293b"></i>${tr('smart.hm_dark', 'Dunkel')}<i style="background:#3b82f6"></i>&lt;80 lx<i style="background:#0ea5e9"></i>&lt;250 lx<i style="background:#facc15"></i>${tr('smart.hm_bright', 'Hell')}`;
      }
    }
    applySunAndBeams(true);
  }

  let _updateHmBtnRef = null;
  let _updateWxBtnRef = null;

  window.refreshSmart3DLabels = function () {
    if (typeof _updateHmBtnRef === 'function') _updateHmBtnRef();
    if (typeof _updateWxBtnRef === 'function') _updateWxBtnRef();
    const cBtn = document.getElementById('btn-clean-3d');
    if (cBtn) {
      cBtn.title = tr('smart.clean_title', 'Roborock Tap-to-Clean: Raum direkt saugen');
      const txt = cBtn.querySelector('.btn-text');
      if (txt) txt.textContent = tr('smart.clean_btn', 'Raum saugen');
    }
    const pop = document.getElementById('hp-clean-popover');
    if (pop) {
      const fBtn = pop.querySelector('[data-vac-cmd="clean_full"]');
      const dBtn = pop.querySelector('[data-vac-cmd="cancel_and_dock"]');
      if (fBtn) fBtn.textContent = tr('smart.clean_full', '▶ Vollreinigung');
      if (dBtn) dBtn.textContent = tr('smart.clean_dock', '🏠 Zur Station');
    }
    applyHeatmap();
  };

  function inject3dControls() {
    const dock = document.getElementById('top-overlay');
    const canvasBox = document.getElementById('canvas-container');
    if (!dock || !canvasBox) return;
    const sc = getSmartCfg();

    if ((sc.heatmapRooms || []).length && !document.getElementById('btn-heatmap')) {
      const hmBtn = document.createElement('button');
      hmBtn.id = 'btn-heatmap';
      hmBtn.className = 'dock-btn';
      const updateHmBtn = () => {
        hmBtn.title = tr('smart.hm_title', '3D-Heatmap umschalten (Lux-Map / Temp-Map / Watt-Map / Aus)');
        const lbl = smart3d.heatmapMode === 'off'
          ? tr('smart.hm_off', 'Heatmap: Aus')
          : (smart3d.heatmapMode === 'temp'
            ? tr('smart.hm_temp', 'Temp-Map')
            : (smart3d.heatmapMode === 'power' ? tr('smart.hm_power', 'Watt-Map') : tr('smart.hm_lux', 'Lux-Map')));
        const ico = smart3d.heatmapMode === 'lux'
          ? '☀️'
          : (smart3d.heatmapMode === 'temp' ? '🌡️' : (smart3d.heatmapMode === 'power' ? '⚡' : '🗺️'));
        hmBtn.innerHTML = `<span class="btn-icon">${ico}</span><span class="btn-text" id="btn-heatmap-text">${lbl}</span>`;
        hmBtn.classList.toggle('active', smart3d.heatmapMode !== 'off');
      };
      _updateHmBtnRef = updateHmBtn;
      updateHmBtn();
      hmBtn.onclick = () => {
        const order = ['off', 'lux', 'temp', 'power'];
        smart3d.heatmapMode = order[(order.indexOf(smart3d.heatmapMode) + 1) % order.length];
        try { localStorage.setItem('hp_3d_heatmap_mode', smart3d.heatmapMode); } catch {}
        updateHmBtn();
        applyHeatmap();
      };
      dock.appendChild(hmBtn);
    }

    if (!document.getElementById('btn-weather-3d')) {
      const wBtn = document.createElement('button');
      wBtn.id = 'btn-weather-3d';
      wBtn.className = 'dock-btn';
      const updateWeatherLabel = () => {
        wBtn.title = tr('smart.wx_title', '3D-Wetter umschalten (Auto / Regen / Schnee / Aus)');
        const m = smart3d.weatherMode;
        const wx = getWeatherKind();
        const wxLabel = {
          clear: tr('smart.wx_clear', 'Klar'),
          cloudy: tr('smart.wx_cloudy', 'Bedeckt'),
          fog: tr('smart.wx_fog', 'Nebel'),
          rain: tr('smart.wx_rain', 'Regen'),
          snow: tr('smart.wx_snow', 'Schnee'),
          off: tr('smart.wx_off', 'Aus')
        }[wx] || 'Auto';
        const map = { auto: `Auto (${wxLabel})`, rain: tr('smart.wx_rain', 'Regen'), snow: tr('smart.wx_snow', 'Schnee'), off: tr('smart.wx_btn_off', 'Wetter: Aus') };
        const icoMap = { clear: '☀️', cloudy: '☁️', fog: '🌫️', rain: '🌧️', snow: '❄️', off: '🚫' };
        const ico = m === 'auto' ? (icoMap[wx] || '🌤️') : (icoMap[m] || '🌤️');
        wBtn.innerHTML = `<span class="btn-icon">${ico}</span><span class="btn-text">${map[m]}</span>`;
        wBtn.classList.toggle('active', m === 'rain' || m === 'snow');
      };
      _updateWxBtnRef = updateWeatherLabel;
      updateWeatherLabel();
      wBtn.onclick = () => {
        const order = ['auto', 'rain', 'snow', 'off'];
        smart3d.weatherMode = order[(order.indexOf(smart3d.weatherMode) + 1) % order.length];
        try { localStorage.setItem('hp_3d_weather_mode', smart3d.weatherMode); } catch {}
        updateWeatherLabel();
        applySunAndBeams(true);
        syncWeatherVisual();
      };
      dock.appendChild(wBtn);
    }

    if (sc.roborockId && (sc.roborockRooms || []).length && !document.getElementById('btn-clean-3d')) {
      const cBtn = document.createElement('button');
      cBtn.id = 'btn-clean-3d';
      cBtn.className = 'dock-btn';
      cBtn.title = tr('smart.clean_title', 'Roborock Tap-to-Clean: Raum direkt saugen');
      cBtn.innerHTML = `<span class="btn-icon">🤖</span><span class="btn-text">${tr('smart.clean_btn', 'Raum saugen')}</span>`;
      cBtn.onclick = (e) => {
        e.stopPropagation();
        const pop = document.getElementById('hp-clean-popover');
        if (pop) pop.hidden = !pop.hidden;
      };
      dock.appendChild(cBtn);
    }

    if (!document.getElementById('hp-heatmap-legend')) {
      const leg = document.createElement('div');
      leg.id = 'hp-heatmap-legend';
      leg.className = 'hp-heatmap-legend';
      leg.style.display = 'none';
      canvasBox.appendChild(leg);
    }

    if (sc.roborockId && (sc.roborockRooms || []).length && !document.getElementById('hp-clean-popover')) {
      const pop = document.createElement('div');
      pop.id = 'hp-clean-popover';
      pop.className = 'hp-clean-popover';
      pop.hidden = true;
      pop.innerHTML = `
        <div class="hp-clean-head"><span>🤖 Roborock Tap-to-Clean</span><button type="button" id="hp-clean-close">✕</button></div>
        <div class="hp-clean-grid">
          ${sc.roborockRooms.map(r => `<button type="button" class="hp-clean-room" data-room-pick="${r.id}"><span>${r.icon}</span><span>${r.label}</span></button>`).join('')}
        </div>
        <div class="hp-clean-foot">
          <button type="button" class="hp-clean-act" data-vac-cmd="clean_full">${tr('smart.clean_full', '▶ Vollreinigung')}</button>
          <button type="button" class="hp-clean-act" data-vac-cmd="cancel_and_dock">${tr('smart.clean_dock', '🏠 Zur Station')}</button>
        </div>
      `;
      canvasBox.appendChild(pop);
      pop.querySelector('#hp-clean-close')?.addEventListener('click', () => { pop.hidden = true; });
      pop.querySelectorAll('[data-room-pick]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const rid = btn.getAttribute('data-room-pick');
          const rName = btn.textContent.trim();
          pop.hidden = true;
          const d = dash();
          if (d?.setCap) await d.setCap(sc.roborockId, 'clean_room_pick', rid);
          if (typeof window.showToast === 'function') window.showToast(tr('smart.robo_toast_room', '🤖 Roborock startet: {room}', { room: rName }));
        });
      });
      pop.querySelectorAll('[data-vac-cmd]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const cmd = btn.getAttribute('data-vac-cmd');
          pop.hidden = true;
          const d = dash();
          if (d?.setCap) await d.setCap(sc.roborockId, cmd, true);
          if (typeof window.showToast === 'function') window.showToast(cmd === 'clean_full' ? tr('smart.robo_toast_full', '🤖 Vollreinigung gestartet') : tr('smart.robo_toast_dock', '🏠 Roborock fährt zur Station'));
        });
      });
    }
  }

  window.initSmart3D = function () {
    buildSunBeams();
    buildWeatherPoints();
    buildHeatmapMeshes();
    inject3dControls();
    applyHeatmap();
    syncWeatherVisual();
    smart3d.initialized = true;
  };

  window.updateSmart3D = function (dt) {
    if (!smart3d.initialized) return;

    smart3d.sunTimer += dt;
    if (smart3d.sunTimer >= 15 || Array.isArray(window.windowShutters)) {
      if (smart3d.sunTimer >= 15) smart3d.sunTimer = 0;
      applySunAndBeams(false);
    }

    if (window.HomePlanSky) return window.HomePlanSky.tick(dt);
    syncWeatherVisual();
    if (smart3d.activeWeatherType === 'none' || !smart3d.weatherPoints || !smart3d.weatherPoints.visible) {
      return;
    }

    const posAttr = smart3d.weatherPoints.geometry.getAttribute('position');
    const arr = posAttr.array;
    const vel = smart3d.weatherVel;
    const count = smart3d.weatherCount;
    const isRain = smart3d.activeWeatherType === 'rain';
    const fallSpeed = isRain ? 7.2 : 1.15;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      arr[idx + 1] -= dt * fallSpeed * vel[i];
      if (!isRain) {
        arr[idx] += Math.sin(arr[idx + 1] * 2 + i) * dt * 0.25;
      }
      if (arr[idx + 1] < 0.05) {
        arr[idx + 1] = 6.2 + Math.random() * 0.8;
      }
    }
    posAttr.needsUpdate = true;
  };
})();
