// Wann fahren die Rollläden als Nächstes? Liest die Antwort aus den Flows im Homey, statt sie fest einzutragen.
// Verfolgt normale und erweiterte Flows vom Auslöser bis zum Rollladen, auch über HomeyScripts mit Position als Argument.
(() => {
  const dash = () => window.MZ_DASH;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const DAY = 86400000;
  const MIN = 60000;
  const listOf = x => (Array.isArray(x) ? x : Object.values(x || {}));
  const api = p => dash().restApi(p);
  const blinds = () => Object.values(dash()?.state?.devices || {}).filter(d => d?.capabilitiesObj?.windowcoverings_set);

  // ── Kleine Prüfskripte aus Flows (z. B. "Ist heute ein Feiertag?") ──────
  // Laufen in einem abgeschotteten Rahmen ohne Zugriff auf Seite und Token, mit gestellter Uhr. Alles, was mehr als rechnet, bleibt "unbekannt".
  const known = new Map();
  const waiting = new Map();
  let box = null;
  let nextId = 0;
  const WORK = `onmessage=e=>{const {code,T}=e.data,R=Date;self.Date=class extends R{constructor(...a){a.length?super(...a):super(T)}static now(){return T}};let r=null;try{r=Function('args','log',code)([],()=>{})}catch{}postMessage(typeof r==='boolean'?r:null)}`;
  const FRAME = `<script>onmessage=e=>{const {id,work,code,T}=e.data,w=new Worker(URL.createObjectURL(new Blob([work])));const end=v=>{clearTimeout(t);w.terminate();parent.postMessage({hpCheck:id,v},'*')};const t=setTimeout(()=>end(null),6000);w.onmessage=m=>end(m.data);w.onerror=()=>end(null);w.postMessage({code,T})}</scr${''}ipt>`;
  addEventListener('message', e => { if (box && e.source === box.contentWindow && e.data && waiting.has(e.data.hpCheck)) waiting.get(e.data.hpCheck)(typeof e.data.v === 'boolean' ? e.data.v : null); });
  const frame = () => (box ||= Object.assign(document.createElement('iframe'), { hidden: true, srcdoc: FRAME }));
  let ready = null;
  // Ein Rahmen, der in der Seite bleibt, zwingt den Browser, alle Animationen selbst zu rechnen. Deshalb nach Gebrauch weg damit.
  let away = 0;
  let open = 0; // laufende Prüfungen
  const tidy = () => {
    clearTimeout(away);
    away = setTimeout(() => {
      if (open) { tidy(); return; }
      box?.remove();
      box = null;
      ready = null;
    }, 5000);
  };
  const runCheck = (code, T) => {
    if (/\b(Homey|fetch|require|import|await|tag|setCapabilityValue|XMLHttpRequest|WebSocket)\b/.test(code)) return Promise.resolve(null);
    const key = `${new Date(T).toDateString()}|${new Date(T).getHours()}|${code}`;
    if (!known.has(key)) {
      if (known.size > 60) known.clear();
      ready ||= new Promise(go => { const f = frame(); f.setAttribute('sandbox', 'allow-scripts'); f.onload = go; document.body.append(f); });
      open++;
      const job = ready.then(() => new Promise(done => {
        const id = ++nextId;
        const late = setTimeout(() => finish(null), 8000);
        const finish = v => { clearTimeout(late); waiting.delete(id); done(v); };
        waiting.set(id, finish);
        box.contentWindow.postMessage({ id, work: WORK, code, T }, '*');
      }));
      known.set(key, job);
      // Keine Antwort (z. B. Gerät ausgelastet) nicht merken, sondern beim nächsten Mal neu fragen
      job.then(v => { open--; tidy(); if (v === null) known.delete(key); });
    }
    return known.get(key);
  };

  // ── Zeiten ──────────────────────────────────────────────────────────────
  const clockAt = (day, hm) => { const [h, m] = String(hm).split(':').map(Number); const d = new Date(day); d.setHours(h, m || 0, 0, 0); return +d; };
  const sunAt = (day, set) => {
    const S = window.HomePlanSky;
    if (!S) return null;
    let a = clockAt(day, set ? '12:00' : '00:00');
    let b = clockAt(day, set ? '23:59' : '12:00');
    const up = T => S.sun(T).alt > -0.01454;
    if (up(a) === up(b)) return null;
    while (b - a > 20000) { const m = (a + b) / 2; if (up(m) === up(a)) a = m; else b = m; }
    return Math.round(a / MIN) * MIN;
  };
  const secs = d => (d ? Number(d.number || 0) * Number(d.multiplier || 1) * 1000 : 0);

  // true, false oder null (von hier aus nicht zu wissen)
  async function test(card, T, ctx) {
    const id = String(card.id || '').replace('homey:manager:', '');
    const a = card.args || {};
    const d = new Date(T);
    const hm = d.getHours() * 60 + d.getMinutes();
    const mins = v => { const [h, m] = String(v).split(':').map(Number); return h * 60 + (m || 0); };
    const dow = v => (v === 'weekday' ? d.getDay() > 0 && d.getDay() < 6 : v === 'weekend' ? d.getDay() % 6 === 0 : Number(v) % 7 === d.getDay());
    if (id === 'cron:day_equals') return dow(a.day);
    if (id === 'cron:day_equals_multiselect') return listOf(a.day).some(dow);
    if (id === 'cron:time_between') {
      const [x, y] = [mins(a.time1), mins(a.time2)];
      if (ctx.open) { ctx.from = a.time1; ctx.to = a.time2; return true; }
      return x <= y ? hm >= x && hm < y : hm >= x || hm < y;
    }
    if (id === 'cron:time_lt') return ctx.open ? null : hm < mins(a.time);
    if (id === 'cron:time_gt') return ctx.open ? null : hm > mins(a.time);
    if (id === 'cron:daytime') { const [r, s] = [sunAt(T, false), sunAt(T, true)]; return r && s && !ctx.open ? T >= r && T < s : null; }
    if (/homeyscript:runCode/.test(id) && a.code) return runCheck(a.code, T);
    if (id === 'logic:equation' && /weather\|temperature/.test(a.value1)) {
      const c = window.HomePlanSky?.at(T)?.temp;
      ctx.guess = true;
      return Number.isFinite(c) ? { gt: c > a.value2, lt: c < a.value2, gte: c >= a.value2, lte: c <= a.value2 }[a.operator] ?? null : null;
    }
    return null;
  }

  const scripts = new Map();
  const movesBlinds = async id => {
    const hit = scripts.get(id);
    if (hit && Date.now() - hit.at < 600000) return hit.yes;
    let yes = false;
    try { yes = /windowcoverings/.test((await api(`/api/app/com.athom.homeyscript/script/${encodeURIComponent(id)}`)).code || ''); } catch {}
    scripts.set(id, { at: Date.now(), yes });
    return yes;
  };
  // Zielposition 0..1, wenn diese Karte Rollläden fährt
  async function target(card, ids) {
    const m = String(card.id || '').match(/^homey:device:([^:]+):(.+)$/);
    const a = card.args || {};
    if (m && ids.has(m[1])) {
      if (m[2] === 'windowcoverings_set') return Number(a.windowcoverings_set);
      if (/windowcoverings_state$/.test(m[2])) return { up: 1, down: 0 }[a.state?.id || a.state] ?? null;
      return null;
    }
    if (/homeyscript:runWithArg/.test(card.id || '') && a.script?.id) {
      const v = parseFloat(String(a.argument).replace(',', '.'));
      if (v >= 0 && v <= 1 && await movesBlinds(a.script.id)) return v;
    }
    return null;
  }

  const LIVE = {
    user_awoke: 'awake', someone_awoke: 'awake', first_user_wakeup: 'awake', user_asleep: 'asleep', someone_asleep: 'asleep', last_user_asleep: 'asleep',
    user_enter: 'home', someone_enter: 'home', first_user_enter: 'home', user_leave: 'away', someone_leave: 'away', last_user_left: 'away'
  };
  // Wann feuert der Auslöser an diesem Tag? { T, why } oder { open } für Ereignisse ohne feste Uhrzeit
  const fires = (card, day) => {
    const id = String(card.id || '');
    const a = card.args || {};
    if (id === 'homey:manager:cron:time_exactly') return { T: clockAt(day, a.time) };
    if (id === 'homey:manager:cron:time_exactly_day') return listOf(a.day).some(x => Number(x) % 7 === new Date(day).getDay()) ? { T: clockAt(day, a.time) } : null;
    const sun = id.match(/^homey:manager:cron:(sunset|sunrise)$/);
    if (sun) { const s = sunAt(day, sun[1] === 'sunset'); return s ? { T: s - Number(a.before || 0) * MIN, sun: sun[1], base: s } : null; }
    const live = id.match(/^homey:manager:presence:(\w+)$/);
    if (live && LIVE[live[1]]) return { T: clockAt(day, '09:00'), open: LIVE[live[1]] };
    return null;
  };

  let flows = [];
  let asleep = true;
  async function read() {
    const [std, adv, users] = await Promise.all([api('/api/manager/flow/flow'), api('/api/manager/flow/advancedflow').catch(() => ({})), api('/api/manager/users/user').catch(() => null)]);
    // Normale Flows in dieselbe Form bringen: Auslöser → Bedingungen → Aktionen
    const simple = listOf(std).filter(f => f.enabled && !f.broken && f.trigger).map(f => ({ trigger: f.trigger, conditions: f.conditions || [], actions: f.actions || [] }));
    const wide = listOf(adv).filter(f => f.enabled && !f.broken).map(f => ({ cards: f.cards || {} }));
    flows = [...simple, ...wide];
    if (users) asleep = listOf(users).some(u => u.asleep);
  }

  async function eventsOf(day) {
    const ids = new Set(blinds().map(d => d.id));
    const out = [];
    const add = (fire, ctx, T, pos) => { if (pos !== null && Number.isFinite(pos)) out.push({ T, pos, open: fire.open, from: ctx.from, to: ctx.to, sun: fire.sun, base: fire.base, sure: ctx.sure, guess: ctx.guess }); };
    for (const f of flows) {
      if (f.trigger) {
        const fire = fires(f.trigger, day);
        if (!fire) continue;
        const moves = [];
        for (const a of f.actions) if (!a.group || a.group === 'then') moves.push([a, await target(a, ids)]);
        if (!moves.some(m => m[1] !== null)) continue;
        const ctx = { open: fire.open, sure: true };
        // Gruppen sind mit ODER verbunden, Karten darin mit UND
        const groups = {};
        for (const c of f.conditions) { let r = await test(c, fire.T, ctx); if (c.inverted && r !== null) r = !r; (groups[c.group || 'group1'] ||= []).push(r); }
        const res = Object.values(groups).map(g => (g.includes(false) ? false : g.includes(null) ? null : true));
        if (res.length && !res.some(r => r !== false)) continue;
        if (res.length && !res.includes(true)) ctx.sure = false;
        moves.forEach(([a, pos]) => add(fire, ctx, fire.T + secs(a.delay), pos));
        continue;
      }
      // Nur Wege verfolgen, die bei einem Rollladen enden. Verzweigte Flows würden sonst endlos dauern.
      const goal = new Map();
      for (const [id, c] of Object.entries(f.cards)) if (c.type === 'action') { const pos = await target(c, ids); if (pos !== null && Number.isFinite(pos)) goal.set(id, pos); }
      if (!goal.size) continue;
      const useful = new Set(goal.keys());
      for (let grew = true; grew;) {
        grew = false;
        for (const [id, c] of Object.entries(f.cards)) if (!useful.has(id) && [c.outputSuccess, c.outputTrue, c.outputFalse].some(o => (o || []).some(n => useful.has(n)))) { useful.add(id); grew = true; }
      }
      let steps = 0;
      const walk = async (id, fire, ctx, T, depth) => {
        const c = f.cards[id];
        if (!c || !useful.has(id) || depth > 40 || ++steps > 300) return;
        const go = async (next, x, at) => { for (const n of next || []) await walk(n, fire, { ...x }, at, depth + 1); };
        if (c.type === 'delay') return go(c.outputSuccess, ctx, T + secs(c.args?.delay));
        if (c.type === 'condition') {
          let r = await test(c, T, ctx);
          if (c.inverted && r !== null) r = !r;
          if (r !== false) await go(c.outputTrue, r === null ? { ...ctx, sure: false } : ctx, T);
          if (r !== true) await go(c.outputFalse, r === null ? { ...ctx, sure: false } : ctx, T);
          return;
        }
        if (c.type === 'action') { T += secs(c.delay); if (goal.has(id)) add(fire, ctx, T, goal.get(id)); }
        return go(c.outputSuccess, ctx, T);
      };
      for (const [id, c] of Object.entries(f.cards)) {
        if (c.type !== 'trigger') continue;
        const fire = useful.has(id) ? fires(c, day) : null;
        steps = 0;
        if (fire) await walk(id, fire, { open: fire.open, sure: true }, fire.T, 0);
      }
    }
    return out;
  }

  // ── Nächste Fahrt auswählen ─────────────────────────────────────────────
  let plan = [];
  const pick = (now = Date.now(), awake = !asleep) => {
    const all = blinds().map(d => Number(d.capabilitiesObj.windowcoverings_set.value));
    if (!all.length) return null;
    const pos = all.every(v => v >= 0.98) ? 1 : all.every(v => v <= 0.02) ? 0 : null;
    const same = (a, b) => a !== null && Math.abs(a - b) < 0.03;
    // Sichere Fahrten gehen vor. Hitzeschutz ohne Vorhersage wird gar nicht genannt.
    const next = plan.filter(x => !x.open && x.T > now && !same(pos, x.pos)).sort((a, b) => a.T - b.T);
    const e = next.find(x => x.sure) || next.find(x => !x.guess);
    // Ereignisse ohne Uhrzeit, z. B. "sobald du wach bist"
    const l = plan.filter(x => x.open && x.sure && x.to && !same(pos, x.pos) && clockAt(x.T, x.to) > now && !(x.open === 'awake' && awake && clockAt(x.T, x.from) <= now))
      .sort((a, b) => a.T - b.T).find(x => !e || (same(x.pos, e.pos) && clockAt(x.T, x.from) < e.T));
    return e || l ? { e, l } : null;
  };
  const hhmm = T => new Date(T).toLocaleTimeString(en() ? 'en-GB' : 'de-DE', { hour: '2-digit', minute: '2-digit' });
  function text(now = Date.now(), awake) {
    const p = pick(now, awake);
    if (!p) return '';
    const { e, l } = p;
    const x = e || l;
    const n = Math.round((clockAt(x.T, '12:00') - clockAt(now, '12:00')) / DAY);
    if (n > 1) return '';
    const day = n ? t('morgen', 'tomorrow') : t('heute', 'today');
    const move = x.pos >= 0.98 ? t('gehen {d} {w} hoch', 'open {d} {w}') : x.pos <= 0.02 ? t('schließen {d} {w}', 'close {d} {w}') : t(`fahren {d} {w} auf ${Math.round(x.pos * 100)} %`, `move to ${Math.round(x.pos * 100)} % {d} {w}`);
    const say = (when, tail = '') => `${t('Rollläden', 'Blinds')} ${move.replace('{d}', day).replace('{w}', when).replace(/\s+/g, ' ')}${tail}.`;
    const soon = { awake: t('sobald du wach bist', 'as soon as you are awake'), asleep: t('wenn du schlafen gehst', 'when you go to sleep'), home: t('wenn jemand heimkommt', 'when someone comes home'), away: t('wenn jemand geht', 'when someone leaves') };
    if (l) return say('', `, ${soon[l.open]}${e ? t(`, spätestens um ${hhmm(e.T)} Uhr`, `, at ${hhmm(e.T)} at the latest`) : ''}`);
    let why = '';
    if (e.sun) {
      const off = Math.round((e.T - e.base) / MIN);
      const word = e.sun === 'sunset' ? t('Sonnenuntergang', 'sunset') : t('Sonnenaufgang', 'sunrise');
      why = off ? ` (${Math.abs(off)} ${t('Min.', 'min')} ${off > 0 ? t('nach', 'after') : t('vor', 'before')} ${word})` : ` (${t('bei', 'at')} ${word})`;
    } else if (e.guess && e.pos < 0.98) why = t(' (Hitzeschutz)', ' (heat protection)');
    return say(`${e.sure && !e.guess ? '' : t('voraussichtlich ', 'probably ')}${t(`um ${hhmm(e.T)} Uhr`, `at ${hhmm(e.T)}`)}`, why);
  }

  let busy = null;
  let at = 0;
  const refresh = () => (busy ||= (async () => {
    if (!dash()?.state?.token || !blinds().length) return;
    await read();
    plan = [...await eventsOf(Date.now()), ...await eventsOf(clockAt(Date.now(), '12:00') + DAY)];
    at = Date.now();
    document.dispatchEvent(new CustomEvent('hp-blinds'));
  })().catch(() => {
    // Lieber keine Meldung als eine alte
    if (Date.now() - at > 900000) plan = [];
  }).finally(() => { busy = null; }));
  const first = setInterval(() => { if (at) clearInterval(first); else refresh(); }, 500);
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - at > 10000) refresh(); });
  window.HomePlanBlinds = { text, refresh, plan: () => plan, eventsOf, setPlan: p => { plan = p; } };
})();
