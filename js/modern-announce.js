// Haus sagt Bescheid: kurze Ansagen über einen Echo (Homey-Flow-Karte "Mitteilung sagen"). Standard: aus.
// Läuft nur auf dem Gerät, auf dem es eingeschaltet ist und solange das Dashboard dort offen ist, am besten auf dem Wandtablet.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const cfg = { on: false, speaker: '', rain: true, morning: true, away: true, quietFrom: 22, quietTo: 7 };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('hp_say') || '{}')); } catch {}
  const save = () => { try { localStorage.setItem('hp_say', JSON.stringify(cfg)); } catch {} };
  const dash = () => window.MZ_DASH;
  let echoes = [];
  const loadEchoes = async () => {
    const r = await dash().restApi('/api/manager/flow/flowcardaction');
    echoes = (Array.isArray(r) ? r : Object.values(r || {})).filter(c => /^homey:device:[^:]+:message$/.test(c.id) && (c.args || []).some(a => a.name === 'speech')).map(c => { const id = c.id.split(':')[2]; return { id, name: dash().state.devices?.[id]?.name || 'Echo' }; });
    if (!echoes.some(e => e.id === cfg.speaker)) cfg.speaker = echoes[0]?.id || '';
  };
  const speak = async text => {
    const uri = encodeURIComponent(`homey:device:${cfg.speaker}`);
    await dash().restApi(`/api/manager/flow/flowcardaction/${uri}/${encodeURIComponent(`homey:device:${cfg.speaker}:message`)}/run`, { method: 'POST', body: JSON.stringify({ args: { speech: 'speak', message: text } }) });
  };
  // Jede Ansage merkt sich, wann sie zuletzt kam
  const did = k => { try { return Number(JSON.parse(localStorage.getItem('hp_say_at') || '{}')[k] || 0); } catch { return 0; } };
  const mark = k => { try { localStorage.setItem('hp_say_at', JSON.stringify({ ...JSON.parse(localStorage.getItem('hp_say_at') || '{}'), [k]: Date.now() })); } catch {} };
  const quiet = (h = new Date().getHours()) => cfg.quietFrom !== cfg.quietTo && (cfg.quietFrom < cfg.quietTo ? h >= cfg.quietFrom && h < cfg.quietTo : h >= cfg.quietFrom || h < cfg.quietTo);
  const list = () => Object.values(dash()?.state?.devices || {}).filter(d => d?.capabilitiesObj);
  const names = a => (a.length > 2 ? `${a.slice(0, 2).join(', ')} ${t(`und ${a.length - 2} weitere`, `and ${a.length - 2} more`)}` : a.join(t(' und ', ' and ')));
  const deg = v => String(Math.round(v)).replace('-', t('minus ', 'minus '));

  const RULES = {
    // Regen in den nächsten 45 Minuten, gerade ist es noch trocken
    rain(now, wx) {
      if (!wx?.m || now - did('rain') < 5 * 3600000) return null;
      const i = wx.m.time.findIndex(s => s * 1000 > now);
      if (i < 1) return null;
      const next = wx.m.precipitation.slice(i, i + 3);
      const k = next.findIndex(v => v >= 0.1);
      if (k < 0 || (wx.m.precipitation[i - 1] || 0) >= 0.05) return null;
      const open = list().filter(d => d.capabilitiesObj.alarm_contact?.value === true).map(d => d.name);
      const min = Math.max(5, Math.round((wx.m.time[i + k] * 1000 - now) / 300000) * 5);
      return `${t(`In etwa ${min} Minuten fängt es an zu regnen.`, `Rain starts in about ${min} minutes.`)}${open.length ? ` ${t(`Noch offen: ${names(open)}.`, `Still open: ${names(open)}.`)}` : ''}`;
    },
    // Erste Bewegung am Morgen
    morning(now, wx) {
      const d = new Date(now);
      if (d.getHours() < 5 || d.getHours() > 10 || new Date(did('morning')).toDateString() === d.toDateString()) return null;
      if (!list().some(x => x.capabilitiesObj.alarm_motion?.value === true || x.capabilitiesObj.alarm_presence?.value === true)) return null;
      const w = dash().state.weather;
      if (!w) return null;
      const later = wx?.h ? wx.h.time.map((s, i) => ({ t: s * 1000, p: wx.h.precipitation[i] })).find(x => x.t > now && new Date(x.t).toDateString() === d.toDateString() && x.p >= 0.3) : null;
      return `${t('Guten Morgen.', 'Good morning.')} ${t(`Draußen sind es ${deg(w.temp)} Grad`, `It is ${deg(w.temp)} degrees outside`)}${Number.isFinite(w.todayMax) ? t(`, heute bis ${deg(w.todayMax)}`, `, up to ${deg(w.todayMax)} today`) : ''}.${later ? ` ${t(`Ab ${new Date(later.t).getHours()} Uhr regnet es.`, `Rain from ${new Date(later.t).getHours()}:00.`)}` : ''}`;
    },
    // Alle sind gegangen, aber es brennt noch Licht
    away(now, wx, home) {
      if (home !== 'left' || now - did('away') < 1800000) return null;
      const on = list().filter(d => (d.virtualClass || d.class) === 'light' && d.capabilitiesObj.onoff?.value === true).map(d => d.name.trim());
      return on.length ? `${t(on.length === 1 ? 'Es ist noch ein Licht an:' : `Es sind noch ${on.length} Lichter an:`, `${on.length} light${on.length > 1 ? 's are' : ' is'} still on:`)} ${names(on)}.` : null;
    }
  };

  let someone = null;
  let lastUsers = 0;
  const people = async () => {
    if (Date.now() - lastUsers < 60000) return 'same';
    lastUsers = Date.now();
    const u = Object.values(await dash().restApi('/api/manager/users/user')).filter(x => x.enabled !== false);
    const now = u.some(x => x.present);
    const left = someone === true && !now;
    someone = now;
    return left ? 'left' : 'same';
  };
  let busy = false;
  const check = async () => {
    if (!cfg.on || !cfg.speaker || busy || !dash()?.state?.token) return;
    busy = true;
    try {
      const home = cfg.away ? await people() : 'same';
      const wx = await window.HomePlanSky?.weather().catch(() => null);
      for (const k of ['morning', 'rain', 'away']) {
        if (!cfg[k] || quiet()) continue;
        const text = RULES[k](Date.now(), wx, home);
        if (!text) continue;
        mark(k);
        await speak(text);
        break;
      }
    } catch {} finally { busy = false; }
  };
  setInterval(check, 20000);

  // ── Einstellungen ───────────────────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-north') || document.querySelector('#mz-cfg-panel-optik > .section');
  if (!after) return;
  const box = document.createElement('div');
  box.className = 'section n-wall n-say';
  const sw = (k, a, b) => `<label class="nw-row"><span><b>${a}</b><small>${b}</small></span><input type="checkbox" role="switch" data-s="${k}"${cfg[k] ? ' checked' : ''}></label>`;
  const hours = sel => Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === sel ? ' selected' : ''}>${h}:00</option>`).join('');
  let note = '';
  const draw = () => {
    box.innerHTML = `<div class="section-title"><span>${t('Haus sagt Bescheid (nur dieses Gerät)', 'House announcements (this device only)')}</span></div>
      ${sw('on', t('Ansagen über Echo', 'Announce on Echo'), t('Am besten nur auf dem Wandtablet einschalten, sonst kommt alles doppelt', 'Best enabled on the wall tablet only, otherwise you hear it twice'))}
      <div class="nw-more"${cfg.on ? '' : ' hidden'}>
        <label class="nw-row"><span>${t('Lautsprecher', 'Speaker')}</span><select data-s="speaker">${echoes.map(e => `<option value="${esc(e.id)}"${e.id === cfg.speaker ? ' selected' : ''}>${esc(e.name)}</option>`).join('') || `<option value="">${t('Kein Echo gefunden', 'No Echo found')}</option>`}</select></label>
        ${sw('rain', t('Regen kommt', 'Rain ahead'), t('Etwa eine halbe Stunde vorher, mit offenen Fenstern (falls sie einen Sensor haben)', 'About half an hour ahead, with open windows (if they have a sensor)'))}
        ${sw('morning', t('Guten Morgen', 'Good morning'), t('Wetter bei der ersten Bewegung nach der Ruhezeit, bis 11 Uhr', 'Weather at the first motion after quiet hours, until 11'))}
        ${sw('away', t('Licht vergessen', 'Lights left on'), t('Wenn alle gegangen sind und noch Licht brennt', 'When everyone has left and lights are still on'))}
        <div class="nw-row"><span>${t('Ruhe von', 'Quiet from')}</span><select data-s="quietFrom" aria-label="${t('Ruhe beginnt', 'Quiet starts')}">${hours(cfg.quietFrom)}</select><span class="nw-to">${t('bis', 'to')}</span><select data-s="quietTo" aria-label="${t('Ruhe endet', 'Quiet ends')}">${hours(cfg.quietTo)}</select></div>
        <button type="button" class="nw-test" data-s-test>${t('Probe-Ansage abspielen', 'Play a test announcement')}</button><div class="nw-note" role="status">${esc(note)}</div>
      </div>`;
  };
  draw();
  after.after(box);
  box.addEventListener('change', async e => {
    const k = e.target.dataset.s;
    if (!k) return;
    cfg[k] = e.target.type === 'checkbox' ? e.target.checked : k === 'speaker' ? e.target.value : Number(e.target.value);
    if (k === 'on' && cfg.on) { someone = null; try { await loadEchoes(); } catch {} }
    save();
    draw();
    box.querySelector(`[data-s="${k}"]`)?.focus();
  });
  box.addEventListener('click', async e => {
    if (!e.target.closest('[data-s-test]')) return;
    e.preventDefault();
    try { await speak(t('Hallo, ich bin dein Zuhause. So klinge ich, wenn ich Bescheid sage.', 'Hello, this is your home speaking.')); note = t('Gesendet', 'Sent'); }
    catch { note = t('Der Echo hat nicht reagiert', 'The Echo did not respond'); }
    draw();
  });
  if (cfg.on) setTimeout(() => loadEchoes().then(draw).catch(() => {}), 9000);
  window.HomePlanSay = { RULES, quiet, cfg };
})();
