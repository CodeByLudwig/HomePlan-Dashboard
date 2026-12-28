// Flows aus einem Satz: Der KI-Assistent liefert einen einfachen Bauplan (flow_draft), hier wird daraus ein echter Homey-Flow.
// Angelegt wird erst, wenn der Nutzer in der Vorschau auf "Anlegen" tippt. Auch js/modern-habits.js nutzt diese Vorschau.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const icon = n => `<svg class="n-i" viewBox="0 0 24 24" aria-hidden="true">${{
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>',
    say: '<path d="M4 5.500h16v11H11l-5 4v-4H4z"/>',
    flow: '<circle cx="5.500" cy="12" r="2.500"/><circle cx="18.500" cy="6" r="2.500"/><circle cx="18.500" cy="18" r="2.500"/><path d="M8 12h3.500c3 0 2-6 4.500-6M11.500 12c3 0 2 6 4.500 6"/>'
  }[n] || `<use href="#i-${n}"></use>`}</svg>`;
  const dash = () => window.MZ_DASH;
  const norm = s => String(s || '').toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
  const CRON = 'homey:manager:cron:';
  const HOME = 'homey:manager:presence:';
  const DAYS = en() ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  let zones = null;
  let cards = null;
  const listOf = x => (Array.isArray(x) ? x : Object.values(x || {}));
  const prepare = async () => {
    if (!dash()?.state?.token) return;
    try { zones ||= await dash().restApi('/api/manager/zones/zone'); } catch {}
  };
  const loadCards = async () => {
    if (cards) return cards;
    const [a, b, c] = await Promise.all(['trigger', 'condition', 'action'].map(k => dash().restApi(`/api/manager/flow/flowcard${k}`)));
    cards = { trigger: new Set(listOf(a).map(x => x.id)), condition: new Set(listOf(b).map(x => x.id)), action: new Set(listOf(c).map(x => x.id)) };
    return cards;
  };
  const cls = d => d.virtualClass || d.class;
  const devices = () => Object.values(dash()?.state?.devices || {}).filter(d => d?.id && d.capabilitiesObj && (['light', 'tv', 'amplifier', 'socket'].includes(cls(d)) && d.capabilitiesObj.onoff || d.capabilitiesObj.windowcoverings_set || d.capabilitiesObj.alarm_motion || d.capabilitiesObj.alarm_presence || d.capabilitiesObj.alarm_contact || /echo/i.test(d.name)));
  const roomOf = d => zones?.[d.zone]?.name || '';
  const kindOf = d => {
    const c = d.capabilitiesObj;
    return c.windowcoverings_set ? 'blinds' : c.alarm_motion || c.alarm_presence ? 'motion' : c.alarm_contact ? 'contact' : cls(d) === 'light' ? 'light' : /echo/i.test(d.name) ? 'speaker' : 'device';
  };
  const nameOf = d => { const r = roomOf(d); const n = d.name.trim(); return r && !norm(n).includes(norm(r)) ? `${n} (${r})` : n; };
  // Gerät über ID, Name oder Raum finden. Passt es nicht eindeutig, lieber nachfragen als raten.
  const find = (q, kinds) => {
    const all = devices().filter(d => !kinds || kinds.includes(kindOf(d)));
    const hit = all.find(d => d.id === q);
    if (hit) return [hit];
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return [];
    const exact = all.filter(d => norm(nameOf(d)) === words.join(' '));
    if (exact.length) return exact;
    const room = all.filter(d => norm(roomOf(d)) === words.join(' '));
    if (room.length) return room;
    return all.filter(d => { const n = norm(`${d.name} ${roomOf(d)}`); return words.every(w => n.includes(w)); });
  };
  const need = (q, kinds, what) => {
    const f = find(q, kinds);
    if (!f.length) throw new Error(`${what} "${q}" not found. Known: ${devices().filter(d => !kinds || kinds.includes(kindOf(d))).map(nameOf).join(', ')}`);
    return f;
  };
  const time = v => {
    const m = String(v || '').match(/^(\d{1,2})(?::(\d{2}))?/);
    if (!m || +m[1] > 23 || +(m[2] || 0) > 59) throw new Error(`invalid time "${v}", use HH:MM`);
    return `${m[1].padStart(2, '0')}:${m[2] || '00'}`;
  };
  const dayIds = d => {
    if (d === 'weekdays') return ['1', '2', '3', '4', '5'];
    if (d === 'weekend') return ['6', '0'];
    return Array.isArray(d) ? [...new Set(d.map(x => String(Number(x) % 7)).filter(x => /^[0-6]$/.test(x)))] : [];
  };
  const dayText = ids => (ids.join() === '1,2,3,4,5' ? t('Mo bis Fr', 'Mon to Fri') : ids.join() === '6,0' ? t('am Wochenende', 'on weekends') : ids.map(i => DAYS[i]).join(', '));
  const pct = v => Math.max(0, Math.min(100, Math.round(Number(v))));

  // Bauplan → Homey-Karten und lesbare Zeilen
  function build(plan) {
    const rows = [];
    const out = { name: String(plan.name || t('Neuer Flow', 'New flow')).slice(0, 60), enabled: true, trigger: null, conditions: [], actions: [] };
    const tr = plan.trigger || {};
    let wait = 0;
    const trigger = (id, args, ic, text) => { out.trigger = { id, args }; rows.push(['when', ic, text]); };
    if (tr.type === 'time') {
      const at = time(tr.time);
      const ids = dayIds(tr.days);
      if (ids.length && ids.length < 7) trigger(`${CRON}time_exactly_day`, { time: at, day: ids }, 'clock', t(`${dayText(ids)} um ${at} Uhr`, `${dayText(ids)} at ${at}`));
      else trigger(`${CRON}time_exactly`, { time: at }, 'clock', t(`Jeden Tag um ${at} Uhr`, `Every day at ${at}`));
    } else if (tr.type === 'sunset' || tr.type === 'sunrise') {
      const off = Math.max(-120, Math.min(180, Math.round(Number(tr.offset_minutes) || 0)));
      wait = off > 0 ? off : 0;
      const word = tr.type === 'sunset' ? t('Sonnenuntergang', 'sunset') : t('Sonnenaufgang', 'sunrise');
      trigger(`${CRON}${tr.type}`, { before: off < 0 ? -off : 0 }, 'sun', off ? `${Math.abs(off)} ${t('Min.', 'min')} ${off < 0 ? t('vor', 'before') : t('nach', 'after')} ${word}` : t(`Bei ${word}`, `At ${word}`));
    } else if (['someone_home', 'first_home', 'someone_left', 'last_left'].includes(tr.type)) {
      const [id, text] = { someone_home: ['someone_enter', t('Jemand kommt nach Hause', 'Someone comes home')], first_home: ['first_user_enter', t('Die erste Person kommt nach Hause', 'The first person comes home')], someone_left: ['someone_leave', t('Jemand geht aus dem Haus', 'Someone leaves')], last_left: ['last_user_left', t('Die letzte Person geht', 'The last person leaves')] }[tr.type];
      trigger(HOME + id, {}, 'home', text);
    } else if (['motion', 'device_on', 'device_off', 'opened', 'closed'].includes(tr.type)) {
      const kinds = tr.type === 'motion' ? ['motion'] : /ed$/.test(tr.type) ? ['contact'] : ['light', 'device'];
      const f = need(tr.device, kinds, 'trigger device');
      if (f.length > 1) throw new Error(`trigger device "${tr.device}" is ambiguous: ${f.map(nameOf).join(', ')}. Ask the user which one.`);
      const d = f[0];
      const cap = tr.type === 'motion' ? (d.capabilitiesObj.alarm_motion ? 'alarm_motion_true' : 'alarm_presence_true') : { device_on: 'onoff_true', device_off: 'onoff_false', opened: 'alarm_contact_true', closed: 'alarm_contact_false' }[tr.type];
      trigger(`homey:device:${d.id}:${cap}`, {}, tr.type === 'motion' ? 'motion' : 'power', `${nameOf(d)}: ${{ motion: t('Bewegung erkannt', 'motion detected'), device_on: t('geht an', 'turns on'), device_off: t('geht aus', 'turns off'), opened: t('wird geöffnet', 'opens'), closed: t('wird geschlossen', 'closes') }[tr.type]}`);
    } else throw new Error(`unknown trigger type "${tr.type}"`);

    (plan.conditions || []).slice(0, 4).forEach(c => {
      const add = (id, args, inverted, ic, text) => { out.conditions.push({ id, args, inverted, group: 'group1' }); rows.push(['and', ic, text]); };
      if (c.type === 'time_between') add(`${CRON}time_between`, { time1: time(c.from), time2: time(c.to) }, false, 'clock', t(`Zwischen ${time(c.from)} und ${time(c.to)} Uhr`, `Between ${time(c.from)} and ${time(c.to)}`));
      else if (c.type === 'days') { const ids = dayIds(c.days); if (!ids.length) throw new Error('condition days needs days'); add(`${CRON}day_equals_multiselect`, { day: ids }, false, 'clock', dayText(ids)); }
      else if (c.type === 'nobody_home' || c.type === 'somebody_home') add(`${HOME}noone_athome`, {}, c.type === 'somebody_home', 'home', c.type === 'nobody_home' ? t('Niemand ist zu Hause', 'Nobody is home') : t('Jemand ist zu Hause', 'Somebody is home'));
      else if (c.type === 'device_on' || c.type === 'device_off') {
        const f = need(c.device, ['light', 'device'], 'condition device');
        if (f.length > 1) throw new Error(`condition device "${c.device}" is ambiguous: ${f.map(nameOf).join(', ')}`);
        add(`homey:device:${f[0].id}:on`, {}, c.type === 'device_off', 'power', `${nameOf(f[0])} ${c.type === 'device_on' ? t('ist an', 'is on') : t('ist aus', 'is off')}`);
      } else throw new Error(`unknown condition type "${c.type}"`);
    });

    (plan.actions || []).slice(0, 8).forEach(a => {
      const delay = wait + Math.max(0, Math.min(240, Math.round(Number(a.delay_minutes) || 0)));
      const add = (id, args, ic, text) => {
        out.actions.push({ id, args, group: 'then', delay: delay ? { number: String(delay), multiplier: 60 } : null, duration: null });
        rows.push(['then', ic, delay - wait ? `${text}, ${t(`nach ${delay - wait} Min.`, `after ${delay - wait} min`)}` : text]);
      };
      if (a.type === 'say') {
        const text = String(a.text || '').trim().slice(0, 240);
        if (!text) throw new Error('say needs text');
        const d = (a.device ? need(a.device, ['speaker'], 'speaker') : devices().filter(x => kindOf(x) === 'speaker'))[0];
        if (!d) throw new Error('no Echo speaker found');
        return add(`homey:device:${d.id}:message`, { speech: 'speak', message: text }, 'say', `${nameOf(d)} ${t('sagt', 'says')}: „${text}“`);
      }
      const blinds = a.type === 'blinds';
      if (!blinds && !['on', 'off', 'dim'].includes(a.type)) throw new Error(`unknown action type "${a.type}"`);
      // Ein Raumname meint alle Lichter darin, Steckdosen und Fernseher nur, wenn sie genannt sind
      let list = blinds ? need(a.device, ['blinds'], 'blind') : find(a.device, ['light']);
      if (!list.length) list = need(a.device, ['light', 'device'], 'device');
      list.slice(0, 8).forEach(d => {
        const id = `homey:device:${d.id}:`;
        if (blinds) {
          const p = pct(a.percent ?? 0);
          return add(`${id}windowcoverings_set`, { windowcoverings_set: p / 100 }, 'blinds', `${nameOf(d)} ${p >= 99 ? t('öffnen', 'open') : p <= 1 ? t('schließen', 'close') : t(`auf ${p} %`, `to ${p} %`)}`);
        }
        if (a.type === 'dim' && d.capabilitiesObj.dim) { const p = pct(a.percent ?? 30); return add(`${id}dim`, { dim: p / 100 }, 'lamp', `${nameOf(d)} ${t(`auf ${p} %`, `to ${p} %`)}`); }
        add(`${id}${a.type === 'off' ? 'off' : 'on'}`, {}, 'lamp', `${nameOf(d)} ${a.type === 'off' ? t('aus', 'off') : t('an', 'on')}${a.type === 'dim' ? t(' (nicht dimmbar)', ' (not dimmable)') : ''}`);
      });
    });
    if (!out.actions.length) throw new Error('no actions');
    return { flow: out, rows };
  }
  // Gibt es jede Karte in diesem Homey wirklich?
  const verify = async flow => {
    const c = await loadCards();
    const miss = [[c.trigger, flow.trigger], ...flow.conditions.map(x => [c.condition, x]), ...flow.actions.map(x => [c.action, x])].filter(([set, x]) => !set.has(x.id));
    if (miss.length) throw new Error(`not supported by this Homey: ${miss.map(([, x]) => x.id.split(':').pop()).join(', ')}`);
  };

  const LABEL = { when: t('Wenn', 'When'), and: t('Und', 'And'), then: t('Dann', 'Then') };
  function card(draft, { onDone, onDrop } = {}) {
    const el = document.createElement('div');
    el.className = 'n-flow';
    const draw = state => {
      let lastKind = '';
      el.dataset.state = state;
      el.innerHTML = `<div class="nf-head"><span class="nf-logo">${icon('flow')}</span><b>${esc(draft.flow.name)}</b><small>${{ draft: t('Vorschlag', 'Draft'), busy: t('Wird angelegt…', 'Creating…'), done: t('Angelegt', 'Created'), drop: t('Verworfen', 'Dismissed'), bad: t('Hat nicht geklappt', 'Failed') }[state]}</small></div>
        <ol>${draft.rows.map(([kind, ic, text]) => { const first = kind !== lastKind; lastKind = kind; return `<li class="is-${kind}"><em>${first ? LABEL[kind] : ''}</em><span class="nf-ic">${icon(ic)}</span><span>${esc(text)}</span></li>`; }).join('')}</ol>
        ${state === 'draft' || state === 'bad' ? `<div class="nf-acts"><button type="button" data-nf="drop">${t('Verwerfen', 'Dismiss')}</button><button type="button" class="is-main" data-nf="make">${state === 'bad' ? t('Nochmal versuchen', 'Try again') : t('Flow anlegen', 'Create flow')}</button></div>` : ''}
        ${state === 'done' ? `<div class="nf-note">${t('Du findest ihn in der Homey-App unter Flows.', 'You will find it in the Homey app under Flows.')}</div>` : ''}`;
    };
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-nf]');
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.nf === 'drop') { draw('drop'); return onDrop?.(); }
      draw('busy');
      try {
        await verify(draft.flow);
        await dash().restApi('/api/manager/flow/flow', { method: 'POST', body: JSON.stringify(draft.flow) });
        draw('done');
        onDone?.();
      } catch { draw('bad'); }
    });
    draw('draft');
    return el;
  }

  const drafts = [];
  window.HomePlanFlows = {
    build, verify, card, prepare, find, nameOf, kindOf, devices,
    has: name => name === 'flow_draft',
    takeCards: () => drafts.splice(0),
    call: async (name, args) => {
      await prepare();
      const d = build(args || {});
      await verify(d.flow);
      drafts.splice(0, drafts.length, d);
      return { status: 'draft shown to the user, NOT created yet. The user must tap "Flow anlegen".', summary: d.rows.map(r => `${r[0]}: ${r[2]}`) };
    },
    prompt: () => (dash()?.state?.token ? [
      'AUTOMATIONS: if the user describes a rule ("wenn…dann", "immer wenn", "jeden Abend", "every day at") do NOT switch anything now. Call the built-in tool flow_draft with server "dashboard" once, via {"tool_calls":[{"server":"dashboard","name":"flow_draft","arguments":{...}}]}. It only shows a preview, the user creates it by tapping.',
      'arguments: {"name":"short title","trigger":{...},"conditions":[...],"actions":[...]}',
      '- trigger: {"type":"time","time":"HH:MM","days":"weekdays"|"weekend"|[0-6, 0=Sunday]} | {"type":"sunset"|"sunrise","offset_minutes":-120..180} | {"type":"someone_home"|"first_home"|"someone_left"|"last_left"} | {"type":"motion"|"device_on"|"device_off"|"opened"|"closed","device":"name"}',
      '- conditions (all must be true): {"type":"time_between","from":"22:00","to":"06:00"} (use this for "after 22:00") | {"type":"days","days":...} | {"type":"nobody_home"|"somebody_home"} | {"type":"device_on"|"device_off","device":"name"}',
      '- actions: {"type":"on"|"off","device":"name or room"} | {"type":"dim","device":"...","percent":30} | {"type":"blinds","device":"...","percent":0=closed..100=open} | {"type":"say","text":"...","device":"Echo name"}; each may have "delay_minutes".',
      `Devices for flows: ${devices().map(d => `${nameOf(d)} [${kindOf(d)}]`).join('; ')}`,
      'If the tool returns an error, fix the arguments or ask the user. Afterwards answer in one short sentence that the draft is below and has to be confirmed.'
    ] : [])
  };
})();
