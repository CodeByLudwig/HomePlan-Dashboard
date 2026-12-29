// Teleskop-Wächter: Zustand auf der Astro-Karte und Schalter in den Einstellungen.
// Gerechnet wird im Astro-Sammler (umbrel/astro/sammler.py), geschaltet und gemeldet wird vom Homey (homey/waechter.js).
(() => {
  const hub = window.HOMEPLAN_LOCAL?.astro?.sammler;
  if (document.documentElement.dataset.ui !== 'neu' || !hub) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const clock = s => new Date(s * 1000).toLocaleTimeString(en ? 'en-GB' : 'de-DE', { hour: '2-digit', minute: '2-digit' });
  const base = location.protocol === 'https:' ? `${location.origin}/astro` : String(hub).replace(/\/+$/, '');
  const talk = async body => {
    const r = await fetch(`${base}/wache`, { signal: AbortSignal.timeout(8000), cache: 'no-store', ...(body ? { method: 'POST', headers: { 'X-HomePlan': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw new Error('off');
    return r.json();
  };
  let now = null;

  // ── Zeile auf der Astro-Karte: nur wenn gerade aufgenommen wird oder etwas zu melden ist ──
  const line = document.createElement('div');
  line.className = 'nw-line';
  line.setAttribute('role', 'status');
  const dur = s => (s >= 5400 ? `${(s / 3600).toLocaleString(en ? 'en-GB' : 'de-DE', { maximumFractionDigits: 1 })} h` : `${Math.round(s / 60)} min`);
  const paint = () => {
    const home = document.querySelector('.n-astrobox');
    if (!home) return;
    const news = now?.an ? now.meldungen.find(m => Date.now() / 1000 - m.zeit < (/^bericht/.test(m.art) ? 50400 : 5400)) : null;
    const show = Boolean(now?.an && (now.astro || news));
    line.hidden = !show;
    if (!show) return;
    const bad = news && !/^bericht/.test(news.art);
    line.className = `nw-line${bad ? ' is-bad' : now.astro ? ' is-red' : ''}`;
    line.innerHTML = `<i></i><span><b>${bad ? t('Teleskop braucht dich', 'Telescope needs you') : now.astro ? t('Astro-Modus läuft', 'Astro mode is on') : t('Letzte Nacht', 'Last night')}</b><small>${news ? `${bad ? `${clock(news.zeit)} · ` : ''}${esc(news.text.replace(/^Letzte Nacht am Teleskop: /, ''))}` : t(`Seit ${clock(now.seit)}, ${now.bilder} Bilder, ${dur(now.sekunden)} belichtet`, `Since ${clock(now.seit)}, ${now.bilder} frames, ${dur(now.sekunden)} exposed`)}</small></span>`;
    const h = home.querySelector('h2');
    if (line.previousElementSibling !== h) h ? h.after(line) : home.prepend(line);
  };
  const look = async () => { if (document.hidden) return; try { now = await talk(); } catch { now = null; } paint(); draw(); };

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-starcfg') || document.querySelector('#mz-cfg-panel-optik > .section');
  const box = document.createElement('div');
  box.className = 'section n-wall n-watch';
  after?.after(box);
  function draw() {
    if (box.contains(document.activeElement) && document.activeElement.matches(':active')) return;
    const sw = (k, a, b) => `<label class="nw-row"><span><b>${a}</b><small>${b}</small></span><input type="checkbox" role="switch" data-k="${k}"${now?.[k] ? ' checked' : ''}${now ? '' : ' disabled'}></label>`;
    const late = now && Date.now() / 1000 - (now.homey || 0) > 600;
    const html = `<div class="section-title"><span>${t('Teleskop-Wächter', 'Telescope watch')}</span></div>${sw('an', t('Auf das Teleskop aufpassen', 'Watch the telescope'), t('Meldet Regen, Wolken, verlorenen Leitstern und stehende Aufnahmen aufs Handy, morgens gibt es eine Zusammenfassung', 'Reports rain, clouds, a lost guide star and stalled imaging to your phone, plus a summary in the morning'))}
      <div class="nw-more"${now?.an ? '' : ' hidden'}>${sw('licht', t('Rotes Licht', 'Red light'), t('Farblampen, die an sind, werden dunkelrot. Der Flur bleibt bei Bewegung dunkel.', 'Coloured lamps that are on turn dark red. The hallway stays dark on motion.'))}${sw('ansage', t('Auch über Echo ansagen', 'Also announce on Echo'), t('Nur bei Regen, stehender Aufnahme oder wenn der Teleskop-PC weg ist', 'Only for rain, stalled imaging or a lost telescope PC'))}</div>
      <div class="nw-note" role="status">${!now ? t('Der Sammler antwortet gerade nicht', 'The collector is not responding right now') : late ? t('Der Homey meldet sich nicht. Ist der Flow „Teleskop-Wächter und Hitzeschutz“ an?', 'Homey is not reporting. Is the flow “Teleskop-Wächter und Hitzeschutz” enabled?') : ''}</div>`;
    if (box.dataset.h !== html) { box.dataset.h = html; box.innerHTML = html; }
  }
  box.addEventListener('change', async e => { const k = e.target.dataset.k; if (!k) return; box.dataset.h = ''; try { now = await talk({ [k]: e.target.checked }); } catch { now = null; } paint(); draw(); });
  draw();
  setTimeout(look, 4000);
  setInterval(look, 60000);
  document.addEventListener('visibilitychange', look);
})();
