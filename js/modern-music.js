// Musik: Songs suchen, auf Echo oder Spotify-Gerät starten und steuern. Gehört zu css/modern-music.css.
// Gestartet wird über Homey-Flow-Karten: "play-music" (Alexa-App) und "play_track"/"play_playlist"/"play_album" (Spotify-App).
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const FLOW = '/api/manager/flow/flowcardaction';
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const OWN = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.800-3.800"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    radio: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M6 8l11-5"/><circle cx="8.500" cy="14" r="2.500"/><path d="M14.500 12.500h3.500M14.500 16h3.500"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.500"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  const icon = n => `<svg class="n-i" viewBox="0 0 24 24" aria-hidden="true">${OWN[n] || `<use href="#i-${n}"></use>`}</svg>`;
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(`hp_music_${k}`)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`hp_music_${k}`, JSON.stringify(v)); } catch {} }
  };
  const dash = () => window.MZ_DASH;
  const api = (path, body) => dash().restApi(path, body ? { method: 'POST', body: JSON.stringify(body) } : {});
  const cardPath = (dev, card) => `${FLOW}/${encodeURIComponent(`homey:device:${dev}`)}/${encodeURIComponent(`homey:device:${dev}:${card}`)}`;
  const lookup = (dev, card, name, query) => api(`${cardPath(dev, card)}/autocomplete?name=${name}&query=${encodeURIComponent(query)}`);
  const run = (dev, card, args = {}) => api(`${cardPath(dev, card)}/run`, { args });
  // Wie setCap, meldet aber Fehler zurück
  const setDev = async (dev, cap, value) => {
    await dash().restApi(`/api/manager/devices/device/${dev}/capability/${cap}`, { method: 'PUT', body: JSON.stringify({ value }) });
    const c = dash().state.devices?.[dev]?.capabilitiesObj?.[cap];
    if (c && !/_(next|prev)$/.test(cap)) c.value = value;
  };
  const val = (dev, cap) => dash()?.resolveKey(`${dev}:${cap}`);

  const RADIO = ['SWR3', 'Bayern 3', '1LIVE', 'Radio BOB', 'Antenne Bayern', 'Klassik Radio'];
  const VIBES = [
    ['Gute Laune', 'sun', '#f59e0b', '#ef4444'], ['Chillen', 'moon', '#0ea5e9', '#4f46e5'], ['Party', 'bolt', '#ec4899', '#7c3aed'],
    ['Fokus', 'power', '#10b981', '#0369a1'], ['Rock', 'flame', '#ef4444', '#7f1d1d'], ['Einschlafen', 'cloud', '#6366f1', '#1e1b4b']
  ];

  let targets = store.get('targets', []);
  let target = store.get('target', '');
  let provider = null;
  let lists = null; // null = noch nicht geladen, 'fehler' = Spotify im Homey abgemeldet
  let mode = 'song';
  let results = [];
  let search = 0;
  let busy = '';
  const favs = () => store.get('favs', []);
  const recent = () => store.get('recent', []);
  // Ist Spotify im Homey abgemeldet, lassen sich diese Geräte nicht benutzen
  const usable = () => (lists === 'fehler' ? targets.filter(x => x.kind === 'echo') : targets);
  const cur = () => usable().find(x => x.id === target) || usable()[0];
  const keyOf = i => `${i.kind}|${i.title}|${i.artist || ''}`.toLowerCase();

  async function loadTargets() {
    const [cards, zones] = await Promise.all([api(FLOW), api('/api/manager/zones/zone').catch(() => ({}))]);
    const devices = dash().state.devices || {};
    const found = new Map();
    Object.values(cards).forEach(c => {
      const hit = /^homey:device:([\w-]+):(play-music|play_track)$/.exec(c.id);
      if (!hit) return;
      const zone = zones[devices[hit[1]]?.zone]?.name || '';
      found.set(hit[1], { id: hit[1], kind: hit[2] === 'play-music' ? 'echo' : 'spotify', name: c.ownerName || devices[hit[1]]?.name || 'Player', zone });
    });
    // Echos zuerst; ein Spotify-Gerät mit gleichem Namen wäre derselbe Lautsprecher noch einmal
    const all = [...found.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.zone.localeCompare(b.zone));
    // Zum Echo gehörendes Spotify-Gerät merken: gleicher Name, sonst ein "Echo" im selben Raum. Es liefert die eigenen Playlists und wird nicht doppelt angezeigt.
    all.filter(x => x.kind === 'echo').forEach(x => {
      const spot = all.filter(y => y.kind === 'spotify');
      x.twin = (spot.find(y => y.name === x.name) || spot.find(y => x.zone && y.zone === x.zone && /echo/i.test(y.name)))?.id || '';
    });
    targets = all.filter(x => x.kind === 'echo' || !all.some(y => y.twin === x.id));
    store.set('targets', targets);
    if (!targets.some(x => x.id === target)) target = (targets.find(x => val(x.id, 'speaker_playing')) || targets[0])?.id || '';
  }

  async function loadLists() {
    const dev = targets.find(x => x.kind === 'spotify')?.id || targets.find(x => x.twin)?.twin;
    if (!dev) return;
    try {
      const found = await lookup(dev, 'play_playlist', 'playlist', '');
      lists = found.slice(0, 40).map(p => ({ kind: 'playlist', title: p.name, artist: p.description || '', img: /^https:/.test(p.image || '') ? p.image : '', hit: p }));
    } catch { lists = 'fehler'; }
  }

  // Deezer erlaubt aus dem Browser nur JSONP, also fremdes JavaScript. Das läuft in einem abgeschotteten Rahmen ohne
  // Zugriff auf diese Seite und ihr Token. (Die Apple-Suche geht nicht: Sie leitet auf dem iPhone in die Musik-App um.)
  const box = document.createElement('iframe');
  box.setAttribute('sandbox', 'allow-scripts');
  box.hidden = true;
  box.srcdoc = `<script>onmessage=e=>{const s=document.createElement('script'),n='r'+e.data.id,done=d=>{parent.postMessage({id:e.data.id,data:d},'*');delete window[n];s.remove()};window[n]=d=>done(d&&d.data||null);s.onerror=()=>done(null);s.src='https://api.deezer.com/'+e.data.path+'&output=jsonp&callback='+n;document.head.append(s)};parent.postMessage({ready:true},'*')<\/script>`;
  const asked = new Map();
  let askId = 0;
  let boxReady = null;
  let isReady = null;
  let away = 0;
  window.addEventListener('message', e => {
    if (!box.contentWindow || e.source !== box.contentWindow) return;
    if (e.data?.ready) { isReady?.(); isReady = null; return; }
    asked.get(e.data?.id)?.(e.data.data);
    asked.delete(e.data?.id);
  });
  // Bleibt der Rahmen in der Seite, muss der Browser alle Animationen selbst rechnen. Deshalb nach Gebrauch weg damit.
  const tidy = () => {
    clearTimeout(away);
    away = setTimeout(() => {
      if (asked.size || isReady) { tidy(); return; }
      box.remove();
      boxReady = null;
    }, 20000);
  };
  const ask = async path => {
    tidy();
    if (!boxReady) {
      boxReady = new Promise(done => { isReady = done; });
      document.body.append(box);
    }
    await boxReady;
    // Hängt die Antwort, nach 2,5 s ein zweites Mal fragen; die erste gültige Antwort zählt
    return new Promise((done, fail) => {
      const ids = [];
      const finish = (fn, x) => { clearTimeout(again); clearTimeout(end); ids.forEach(id => asked.delete(id)); fn(x); };
      const send = () => {
        const id = ++askId;
        ids.push(id);
        asked.set(id, data => { if (Array.isArray(data)) finish(done, data); });
        box.contentWindow.postMessage({ id, path }, '*');
      };
      const again = setTimeout(send, 2500);
      const end = setTimeout(() => finish(fail, new Error('Suche')), 9000);
      send();
    });
  };

  async function findMusic(q) {
    const path = { song: 'search', album: 'search/album', artist: 'search/artist' }[mode];
    const pic = u => (/^https:\/\//.test(u || '') ? u : '');
    const kind = mode;
    const seen = new Set();
    return (await ask(`${path}?q=${encodeURIComponent(q)}&limit=30`)).map(r => ({
      kind,
      title: String((kind === 'artist' ? r.name : r.title) || ''),
      artist: kind === 'artist' ? '' : String(r.artist?.name || ''),
      img: pic(kind === 'song' ? r.album?.cover_medium : kind === 'album' ? r.cover_medium : r.picture_medium),
      artistImg: pic(r.artist?.picture_medium),
      sec: kind === 'song' ? Number(r.duration) || 0 : 0
    })).filter(i => i.title && !seen.has(keyOf(i)) && seen.add(keyOf(i)));
  }

  // ── Starten ─────────────────────────────────────────────────────────────
  const phrase = i => ({
    song: i.artist ? `${i.title} von ${i.artist}` : i.title, album: `Album ${i.title}${i.artist ? ` von ${i.artist}` : ''}`, artist: i.title,
    playlist: `Playlist ${i.title.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim() || i.title}`, radio: i.title, text: i.title
  })[i.kind];

  // Kacheln und Zeilen markieren, ohne die Liste neu zu bauen (sonst springt sie und die Cover flackern)
  const mark = () => dlg.querySelectorAll('[data-play]').forEach(b => b.classList.toggle('is-busy', busy !== '' && keyOf(shown[b.dataset.play]) === busy));
  const snapshot = d => ({ on: Boolean(val(d.id, 'speaker_playing')), what: ['track', 'artist', 'album'].map(c => val(d.id, `speaker_${c}`) || '').join('|') });
  let attempt = 0;

  async function start(item, { dev = cur() } = {}) {
    if (!dev) return { ok: false, error: 'no player' };
    const mine = ++attempt;
    const before = snapshot(dev);
    const since = Date.now();
    let sent = false;
    let changed = 0;
    busy = keyOf(item);
    mark();
    // Erst "läuft" melden, wenn das Gerät es selbst meldet; bis dahin zählt die Anzeige mit
    const finish = (text, tone) => { clearInterval(timer); if (mine !== attempt) return; busy = ''; mark(); say(text, tone); };
    const look = () => {
      if (mine !== attempt) return clearInterval(timer);
      const sec = Math.round((Date.now() - since) / 1000);
      const now = snapshot(dev);
      // Titel, Künstler und Album kommen nacheinander: nach der ersten Änderung kurz warten, sonst steht der alte Titel da
      if (sent && !changed && now.on && (now.what !== before.what || !before.on)) changed = Date.now();
      if (changed && now.on && Date.now() - changed > 1500) {
        const song = val(dev.id, 'speaker_track');
        return finish(song ? t(`Läuft: ${song}`, `Playing: ${song}`) : t('Läuft.', 'Playing.'), 'ok');
      }
      if (sent && dev.kind === 'spotify') return finish(t(`„${item.title}“ ist an ${label(dev)} geschickt.`, `“${item.title}” was sent to ${label(dev)}.`), 'ok');
      if (sent && sec >= 30) return finish(t('Der Echo hat noch nichts gemeldet. Falls nichts läuft, tippe noch einmal.', 'The Echo has not reported anything yet. If nothing plays, tap again.'), 'bad');
      say(`${sent ? t(`Warte auf ${dev.name}`, `Waiting for ${dev.name}`) : t(`„${item.title}“ wird gestartet`, `Starting “${item.title}”`)} … ${sec > 1 ? `${sec} s` : ''}`, 'wait');
    };
    const timer = setInterval(look, 300);
    look();
    try {
      // Echos immer über Alexa: play_playlist der Spotify-App nimmt der Homey an, der Echo spielt aber nicht los
      if (dev.kind === 'echo') {
        const all = await lookup(dev.id, 'play-music', 'provider', '');
        const want = item.kind === 'radio' ? 'TUNEIN' : (provider || store.get('provider', 'SPOTIFY'));
        const service = all.find(p => p.data?.id === want) || all[0];
        if (!service) throw new Error(t('In der Alexa-App ist kein Musikdienst verknüpft.', 'No music service is linked in the Alexa app.'));
        await run(dev.id, 'play-music', { search: phrase(item), provider: service });
      } else {
        if (item.kind === 'radio') throw new Error(t('Radio geht nur auf einem Echo.', 'Radio only works on an Echo.'));
        const [card, name] = { playlist: ['play_playlist', 'playlist'], album: ['play_album', 'album'], artist: ['play_artist', 'artist'] }[item.kind] || ['play_track', 'track'];
        const hits = item.hit ? [item.hit] : await lookup(dev.id, card, name, item.kind === 'playlist' ? item.title : `${item.title} ${item.artist || ''}`.trim());
        const same = hits.filter(h => h.name?.toLowerCase() === item.title.toLowerCase());
        const hit = same.find(h => !item.artist || h.description?.toLowerCase().includes(item.artist.toLowerCase())) || same[0] || hits[0];
        if (!hit) throw new Error(t('Bei Spotify nicht gefunden.', 'Not found on Spotify.'));
        await run(dev.id, card, { [name]: hit });
      }
      sent = true;
      if (dev.kind === 'spotify') store.set(`on_${dev.id}`, true);
      store.set('recent', [item, ...recent().filter(r => keyOf(r) !== keyOf(item))].slice(0, 12));
      return { ok: true };
    } catch (e) {
      const spotifyOut = dev.kind === 'spotify' && !/Echo|Not found|nicht gefunden/.test(e.message);
      finish(spotifyOut && Array.isArray(lists) ? t(`${label(dev)} ist für Spotify gerade nicht erreichbar. Ist das Gerät an und Spotify dort offen?`, `Spotify cannot reach ${label(dev)}. Is it on with Spotify open?`)
        : spotifyOut ? t('Spotify antwortet nicht. Wahrscheinlich ist es im Homey abgemeldet.', 'Spotify does not respond. It is probably signed out in Homey.')
        : /^HTTP|Failed/.test(e.message) ? t('Das hat nicht geklappt. Bitte noch einmal versuchen.', 'That did not work. Please try again.') : e.message, 'bad');
      return { ok: false, error: spotifyOut ? 'Spotify cannot reach this device. It must be switched on with Spotify open.' : e.message };
    }
  }
  const label = d => [d.name, d.zone].filter(Boolean).join(' · ');

  // ── Fenster ─────────────────────────────────────────────────────────────
  const dlg = document.createElement('dialog');
  dlg.className = 'n-music';
  dlg.setAttribute('aria-label', t('Musik', 'Music'));
  dlg.innerHTML = `
    <div class="nm-top">
      <div class="nm-head"><span class="nm-logo">${icon('music')}</span><h2>${t('Musik', 'Music')}</h2><button type="button" class="nm-round" data-nm="close" aria-label="${t('Schließen', 'Close')}">${icon('x')}</button></div>
      <label class="nm-search">${icon('search')}<input type="search" enterkeyhint="search" autocomplete="off" placeholder="${t('Song, Künstler, Album oder Playlist', 'Song, artist, album or playlist')}" aria-label="${t('Musik suchen', 'Search music')}"><button type="button" class="nm-clear" data-nm="clear" aria-label="${t('Suche leeren', 'Clear search')}" hidden>${icon('x')}</button></label>
      <div class="nm-targets" role="group" aria-label="${t('Abspielen auf', 'Play on')}"></div>
    </div>
    <div class="nm-body"></div>
    <div class="nm-say" role="status" hidden></div>
    <div class="nm-now"></div>`;
  document.body.append(dlg);
  const el = s => dlg.querySelector(s);
  const input = el('input');
  const bodyEl = el('.nm-body');
  let sayTimer = 0;
  function say(text, tone = '') {
    clearTimeout(sayTimer);
    const s = el('.nm-say');
    if (s.dataset.tone !== tone) s.dataset.tone = tone;
    let line = s.querySelector('span');
    if (!line) { s.innerHTML = '<span></span>'; line = s.firstChild; }
    if (line.textContent !== text) line.textContent = text;
    s.hidden = !text;
    if (tone === 'ok' || tone === 'bad') sayTimer = setTimeout(() => { s.hidden = true; }, tone === 'ok' ? 4500 : 9000);
  }

  const shown = [];
  const ref = item => shown.push(item) - 1;
  const cover = i => `<span class="nm-pic">${art(i)}<span class="nm-go">${icon('play')}</span></span>`;
  const art = i => (i.img ? `<img src="${esc(i.img)}" alt="" loading="lazy">` : `<span class="nm-ph" data-kind="${i.kind}">${icon({ playlist: 'list', radio: 'radio', text: 'search', artist: 'user', album: 'disc' }[i.kind] || 'music')}</span>`);
  const row = i => {
    const n = ref(i);
    const fav = favs().some(f => keyOf(f) === keyOf(i));
    const sub = i.sub || (i.kind === 'artist' && t('Künstler · alles gemischt', 'Artist · mix')) || [i.artist, i.sec ? `${Math.floor(i.sec / 60)}:${String(i.sec % 60).padStart(2, '0')}` : ''].filter(Boolean).join(' · ');
    return `<div class="nm-row"><button type="button" class="nm-play" data-play="${n}">${cover(i)}<span class="nm-txt"><b>${esc(i.title)}</b><small>${esc(sub)}</small></span></button>${i.kind === 'text' ? '' : `<button type="button" class="nm-fav${fav ? ' is-fav' : ''}" data-fav="${n}" aria-pressed="${fav}" aria-label="${t('Favorit', 'Favourite')}: ${esc(i.title)}">${icon('star')}</button>`}</div>`;
  };
  const tile = i => `<button type="button" class="nm-cov" data-play="${ref(i)}">${cover(i)}<b>${esc(i.title)}</b><small>${esc(i.artist || { radio: 'Radio', playlist: 'Playlist' }[i.kind] || '')}</small></button>`;
  const section = (title, html, cls) => (html ? `<section><h3>${title}${cls === 'nm-shelf' ? `<span class="nm-arrows"><button type="button" data-slide="-1" aria-label="${t('Zurückblättern', 'Scroll back')}">${icon('left')}</button><button type="button" data-slide="1" aria-label="${t('Weiterblättern', 'Scroll on')}">${icon('right')}</button></span>` : ''}</h3><div class="${cls}" data-shelf="${title}">${html}</div></section>` : '');

  function paint() {
    if (!dlg.open) return;
    shown.length = 0;
    const q = input.value.trim();
    const at = [bodyEl.scrollTop, new Map([...bodyEl.querySelectorAll('.nm-shelf')].map(x => [x.dataset.shelf, x.scrollLeft]))];
    el('.nm-clear').hidden = !q;
    el('.nm-targets').innerHTML = usable().map(x => `<button type="button" data-target="${x.id}" aria-pressed="${x === cur()}">${icon(x.kind === 'echo' ? 'speaker' : 'tv')}<span><b>${esc(x.zone || x.name)}</b><small>${esc(x.zone ? x.name : 'Spotify')}</small></span>${val(x.id, 'speaker_playing') ? '<i class="nm-eq" aria-hidden="true"><i></i><i></i><i></i></i>' : ''}</button>`).join('');
    if (q) {
      const artist = mode === 'song' && results.find(r => r.artist.toLowerCase() === q.toLowerCase());
      const own = Array.isArray(lists) ? lists.filter(l => l.title.toLowerCase().includes(q.toLowerCase())).slice(0, 4) : [];
      bodyEl.innerHTML = `<div class="nm-seg" role="group">${[['song', 'Songs'], ['artist', t('Künstler', 'Artists')], ['album', t('Alben', 'Albums')]].map(([k, n]) => `<button type="button" data-mode="${k}" aria-pressed="${mode === k}">${n}</button>`).join('')}</div><div class="nm-list">${
        artist ? row({ kind: 'artist', title: artist.artist, artist: '', img: artist.artistImg || artist.img, sub: t('Künstler · alles gemischt', 'Artist · mix') }) : ''}${own.map(row).join('')}${results.map(row).join('')}${
        search ? '<div class="nm-wait"></div>'.repeat(results.length ? 0 : 5) : ''}${
        row({ kind: 'text', title: q, artist: '', sub: t('Genau so an Alexa oder Spotify geben, z. B. für eigene Playlists', 'Send as typed, e.g. for your own playlists') })}</div>`;
    } else {
      const mine = favs();
      bodyEl.innerHTML =
        section(t('Favoriten', 'Favourites'), mine.map(tile).join(''), 'nm-shelf') +
        section(t('Zuletzt gespielt', 'Recently played'), recent().map(tile).join(''), 'nm-shelf') +
        (Array.isArray(lists) ? section(t('Deine Playlists', 'Your playlists'), lists.map(tile).join(''), 'nm-shelf') : loading && !lists ? `<section aria-hidden="true"><h3>${t('Deine Playlists', 'Your playlists')}</h3><div class="nm-shelf is-wait">${'<div><span class="sk"></span><span class="sk"></span></div>'.repeat(7)}</div></section>` : '') +
        section(t('Stimmung', 'Mood'), VIBES.map(([n, i, a, b]) => `<button type="button" data-play="${ref({ kind: 'playlist', title: n, artist: '' })}" style="--a:${a};--b:${b}">${icon(i)}<b>${n}</b></button>`).join(''), 'nm-vibes') +
        section('Radio', RADIO.map(n => `<button type="button" data-play="${ref({ kind: 'radio', title: n, artist: '' })}">${icon('radio')}${n}</button>`).join(''), 'nm-chips') +
        (lists === 'fehler' ? `<p class="nm-hint">${icon('alert')}<span>${t('Deine Spotify-Playlists fehlen hier, weil Spotify im Homey nicht antwortet. Melde es dort in der Homey-App neu an. Bis dahin sind auch die Spotify-Geräte ausgeblendet. Auf den Echos geht alles.', 'Your Spotify playlists are missing because Spotify in Homey does not respond. Sign in again in the Homey app. Until then the Spotify devices are hidden. Your Echos work.')}</span></p>` : '');
    }
    bodyEl.scrollTop = at[0];
    bodyEl.querySelectorAll('.nm-shelf:not(.is-wait)').forEach(x => { x.scrollLeft = at[1].get(x.dataset.shelf) || 0; arrows(x); });
    mark();
    paintNow();
  }
  const arrows = x => {
    const [back, on] = x.parentElement.querySelectorAll('[data-slide]');
    back.disabled = x.scrollLeft < 4;
    on.disabled = x.scrollLeft + x.clientWidth > x.scrollWidth - 4;
    back.parentElement.hidden = x.scrollWidth <= x.clientWidth + 4;
  };
  bodyEl.addEventListener('scroll', e => { if (e.target.classList?.contains('nm-shelf')) arrows(e.target); }, true);

  const liveArt = d => document.querySelector(`.k-media [data-device="${d.id}"]`)?.closest('.k-media')?.querySelector('.mz-media-art')?.getAttribute('src') || '';
  let nowKey = '';
  function paintNow() {
    const d = cur();
    if (!dlg.open || !d) return;
    const on = playing(d);
    const track = val(d.id, 'speaker_track') || '';
    const artist = val(d.id, 'speaker_artist') || '';
    const art = liveArt(d);
    const vol = val(d.id, 'volume_set');
    const shuffle = store.get(`shuffle_${d.id}`, false);
    const repeat = store.get(`repeat_${d.id}`, 'none');
    const key = JSON.stringify([d.id, on, track, artist, art, shuffle, repeat, typeof vol]);
    const slider = el('.nm-vol input');
    if (key === nowKey) {
      if (slider && typeof vol === 'number' && document.activeElement !== slider) { slider.value = Math.round(vol * 100); slider.style.setProperty('--v', slider.value); }
      return;
    }
    nowKey = key;
    const btn = (act, i, name, extra = '') => `<button type="button" data-nm="${act}" aria-label="${name}" ${extra}>${icon(i)}</button>`;
    el('.nm-now').innerHTML = `<div class="nm-np"><span class="nm-art">${art ? `<img src="${esc(art)}" alt="">` : icon('music')}</span><span class="nm-txt"><b>${esc(track || t('Gerade nichts', 'Nothing playing'))}</b><small>${esc([artist, d.zone || d.name].filter(Boolean).join(' · '))}</small></span></div>
      <div class="nm-ctl">${btn('shuffle', 'shuffle', t('Zufall', 'Shuffle'), `aria-pressed="${shuffle}"`)}${btn('prev', 'prev', t('Zurück', 'Previous'))}${btn('toggle', on ? 'pause' : 'play', on ? 'Pause' : 'Play', 'class="nm-main"')}${btn('next', 'next', t('Weiter', 'Next'))}${btn('repeat', 'repeat', { none: t('Wiederholen aus', 'Repeat off'), playlist: t('Playlist wiederholen', 'Repeat playlist'), track: t('Song wiederholen', 'Repeat song') }[repeat], `aria-pressed="${repeat !== 'none'}" data-one="${repeat === 'track'}"`)}</div>
      ${typeof vol === 'number' ? `<label class="nm-vol">${icon('volume')}<input type="range" min="0" max="100" value="${Math.round(vol * 100)}" style="--v:${Math.round(vol * 100)}" aria-label="${t('Lautstärke', 'Volume')}"></label>` : ''}`;
  }

  // Spotify-Geräte melden ihren Zustand nicht an den Homey, deshalb den letzten eigenen Befehl merken
  const playing = d => (d.kind === 'spotify' ? store.get(`on_${d.id}`, false) : Boolean(val(d.id, 'speaker_playing')));
  async function command(d, act, value) {
    const spot = d.kind === 'spotify';
    if (act === 'play' || act === 'pause') {
      if (spot) { await run(d.id, act); store.set(`on_${d.id}`, act === 'play'); } else await setDev(d.id, 'speaker_playing', act === 'play');
    } else if (act === 'next' || act === 'prev') {
      await (spot ? run(d.id, act) : setDev(d.id, `speaker_${act}`, true));
    } else if (act === 'shuffle') {
      await run(d.id, value ? 'set_shuffle_true' : 'set_shuffle_false');
      store.set(`shuffle_${d.id}`, value);
    } else if (act === 'repeat') {
      await run(d.id, 'set_repeat', { value });
      store.set(`repeat_${d.id}`, value);
    } else if (act === 'volume') {
      await (spot ? run(d.id, 'volume_set', { volume_set: value }) : setDev(d.id, 'volume_set', value));
    } else throw new Error(`unknown action ${act}`);
  }

  async function control(act) {
    const d = cur();
    if (!d) return;
    try {
      if (act === 'toggle') await command(d, playing(d) ? 'pause' : 'play');
      if (act === 'next' || act === 'prev') await command(d, act);
      if (act === 'shuffle') {
        const on = !store.get(`shuffle_${d.id}`, false);
        await command(d, act, on);
        say(on ? t('Zufall an', 'Shuffle on') : t('Zufall aus', 'Shuffle off'), 'ok');
      }
      if (act === 'repeat') {
        const next = { none: 'playlist', playlist: 'track', track: 'none' }[store.get(`repeat_${d.id}`, 'none')];
        await command(d, act, next);
        say({ none: t('Wiederholen aus', 'Repeat off'), playlist: t('Playlist wird wiederholt', 'Repeating playlist'), track: t('Song wird wiederholt', 'Repeating song') }[next], 'ok');
      }
    } catch { say(t('Das hat nicht geklappt.', 'That did not work.'), 'bad'); }
    paintNow();
  }

  // ── Für den KI-Assistenten (js/smart-enhancements.js, askSpotlightAI) ─────
  let loading = null;
  const ready = () => loading || (loading = loadTargets().then(() => { paint(); return loadLists(); }).then(paint).catch(e => { loading = null; paint(); throw e; }));
  const plain = x => String(x || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
  function playerFor(room) {
    const q = plain(room);
    const all = usable();
    if (!q) return all.find(playing) || cur();
    return all.find(x => plain(x.zone) === q || plain(x.name) === q)
      || (/fernseh|tv/.test(q) && all.find(x => x.kind === 'spotify' && /lg|tv|fernseh/i.test(x.name)))
      || all.find(x => [x.zone, x.name].some(n => plain(n) && (q.includes(plain(n)) || (q.length > 2 && plain(n).includes(q)))));
  }
  const players = () => usable().map(x => ({
    room: x.zone, player: x.name, playing: playing(x),
    ...(playing(x) && x.kind === 'echo' ? { track: val(x.id, 'speaker_track') || '', artist: val(x.id, 'speaker_artist') || '' } : {}),
    ...(typeof val(x.id, 'volume_set') === 'number' ? { volume: Math.round(val(x.id, 'volume_set') * 100) } : {})
  }));
  // Kleine Karte im Assistenten: zeigt, was der Lautsprecher gerade wirklich spielt
  let cards = [];
  function card({ dev, item, before, since, volume }) {
    const box = document.createElement('div');
    box.className = 'n-card is-music';
    box.innerHTML = `<button type="button" class="n-card-art" aria-label="${t('Musik öffnen', 'Open music')}"></button><span class="n-card-txt"><b></b><small></small></span>
      <button type="button" class="n-card-btn" data-act="toggle"></button><button type="button" class="n-card-btn" data-act="next" aria-label="${t('Weiter', 'Next')}">${icon('next')}</button>${volume ? '<i class="n-card-vol"></i>' : ''}`;
    const $ = s => box.querySelector(s);
    let arrived = !item;
    let drawn = '';
    box.update = () => {
      const now = snapshot(dev);
      if (!arrived && (dev.kind === 'spotify' || Date.now() - since > 30000 || (now.on && (now.what !== before.what || !before.on)))) arrived = true;
      const live = arrived && dev.kind === 'echo';
      const on = playing(dev);
      const track = (live && val(dev.id, 'speaker_track')) || item?.title || t('Gerade nichts', 'Nothing playing');
      const by = live ? val(dev.id, 'speaker_artist') : item?.artist;
      const pic = (live && liveArt(dev)) || item?.img || '';
      const vol = val(dev.id, 'volume_set');
      const state = !arrived ? t('Wird gestartet …', 'Starting …') : volume && typeof vol === 'number' ? `${t('Lautstärke', 'Volume')} ${Math.round(vol * 100)} %` : on ? by : t('Pausiert', 'Paused');
      const key = JSON.stringify([track, state, pic, on, arrived]);
      if (key === drawn) return;
      drawn = key;
      box.classList.toggle('is-wait', !arrived);
      $('b').textContent = track;
      $('small').textContent = [state, dev.zone || dev.name].filter(Boolean).join(' · ');
      $('.n-card-art').innerHTML = pic ? `<img src="${esc(pic)}" alt="">` : icon('music');
      $('[data-act="toggle"]').innerHTML = icon(on ? 'pause' : 'play');
      $('[data-act="toggle"]').setAttribute('aria-label', on ? 'Pause' : 'Play');
      if (volume && typeof vol === 'number') $('.n-card-vol').style.setProperty('--v', `${Math.round(vol * 100)}%`);
    };
    box.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (!b.dataset.act) return open(dev.id);
      b.disabled = true;
      await command(dev, b.dataset.act === 'next' ? 'next' : playing(dev) ? 'pause' : 'play').catch(() => { $('small').textContent = t('Das hat nicht geklappt.', 'That did not work.'); drawn = ''; });
      b.disabled = false;
      setTimeout(box.update, 300);
    });
    box.update();
    return box;
  }
  const TOOLS = {
    async music_play({ kind = 'song', title, artist = '', room }) {
      const name = String(title || (kind === 'artist' ? artist : '') || '').trim();
      if (!name) throw new Error('title is missing');
      if (!['song', 'artist', 'album', 'playlist', 'radio'].includes(kind)) kind = 'text';
      const dev = playerFor(room);
      if (!dev) throw new Error(`No player for "${room}". Available: ${usable().map(label).join(', ')}`);
      const own = kind === 'playlist' && Array.isArray(lists) && plain(name)
        ? lists.find(l => plain(l.title) === plain(name)) || lists.find(l => plain(l.title).length > 2 && plain(name).length > 2 && (plain(l.title).includes(plain(name)) || plain(name).includes(plain(l.title)))) : null;
      target = dev.id;
      paint();
      const item = own || { kind, title: name, artist: kind === 'artist' ? '' : String(artist || ''), img: '' };
      const before = snapshot(dev);
      const out = await start(item, { dev });
      if (!out.ok) throw new Error(out.error);
      cards.push({ dev, item, before, since: Date.now() });
      return { sent: own?.title || name, player: label(dev), note: `${kind === 'playlist' ? (own ? 'own Spotify playlist. ' : 'not one of the own playlists, a public one is searched. ') : ''}Command accepted, music usually starts within some seconds.` };
    },
    async music_control({ action, value, room }) {
      const everywhere = /^(alle|all|everywhere|überall)$/i.test(String(room || '').trim());
      const devs = everywhere ? usable().filter(x => x.kind === 'echo' && (action !== 'pause' || playing(x))) : [playerFor(room)].filter(Boolean);
      if (!devs.length) throw new Error(everywhere ? 'Nothing is playing.' : `No player for "${room}". Available: ${usable().map(label).join(', ')}`);
      const done = [];
      for (const d of devs) {
        if (action === 'volume' || action === 'volume_up' || action === 'volume_down') {
          const now = val(d.id, 'volume_set');
          const step = (Math.abs(Number(value)) || 10) / 100;
          if (action !== 'volume' && typeof now !== 'number') throw new Error('Current volume is unknown, use an absolute value.');
          if (action === 'volume' && !(value !== '' && value !== null && Number.isFinite(Number(value)))) throw new Error('value 0-100 is missing');
          const v = Math.min(1, Math.max(0, action === 'volume' ? Number(value) / 100 : now + (action === 'volume_up' ? step : -step)));
          await command(d, 'volume', Math.round(v * 100) / 100);
          done.push(`${label(d)}: volume ${Math.round(v * 100)}`);
        } else {
          if (action === 'repeat' && !['none', 'track', 'playlist'].includes(value)) throw new Error('value must be none, track or playlist');
          await command(d, action, action === 'shuffle' ? !(value === false || /^(false|off|aus)$/i.test(String(value))) : value);
          done.push(`${label(d)}: ${action}`);
        }
      }
      paintNow();
      devs.slice(0, 3).forEach(dev => cards.push({ dev, volume: /^volume/.test(action) }));
      return { done };
    },
    async music_info() {
      return { players: players(), own_playlists: Array.isArray(lists) ? lists.map(l => l.title) : 'Spotify is signed out in Homey' };
    }
  };
  window.HomePlanMusic = {
    // Beim allerersten Mal sind die Lautsprecher noch unbekannt: kurz darauf warten
    prepare: () => (targets.length ? null : Promise.race([ready().catch(() => {}), new Promise(done => setTimeout(done, 3000))])),
    has: name => Object.hasOwn(TOOLS, name),
    card,
    playing: () => targets.filter(x => x.kind === 'echo' && playing(x)),
    takeCards: () => cards.splice(0),
    call: async (name, args) => { await ready(); return TOOLS[name](args || {}); },
    prompt: () => (targets.length ? [
      'MUSIC: for anything about music, radio, playlists or speaker volume use ONLY these built-in tools with server "dashboard", also via {"tool_calls":[{"server":"dashboard","name":"...","arguments":{...}}]}:',
      '- music_play {"kind":"song"|"artist"|"album"|"playlist"|"radio","title":"...","artist":"...","room":"..."}: starts music. Mood wishes like "something calm" = kind playlist with a fitting title. Omit room if the user named none.',
      '- music_control {"action":"play"|"pause"|"next"|"prev"|"volume"|"volume_up"|"volume_down"|"shuffle"|"repeat","value":0-100|true|false|"none"|"track"|"playlist","room":"..."|"all"}.',
      '- music_info {}: names of the own playlists and what is playing.',
      'After the tool result answer with {"answer":"..."}; never call music_play twice for one wish. If the result is an error, say so.',
      `Players: ${JSON.stringify(players())}`
    ] : [])
  };

  let ticker = 0;
  async function open(dev) {
    if (dev) target = dev;
    if (!dlg.open) dlg.showModal();
    nowKey = '';
    paint();
    clearInterval(ticker);
    ticker = setInterval(paintNow, 1000);
    if (matchMedia('(pointer:fine)').matches) input.focus();
    try {
      await ready();
      if (!targets.length) say(t('Kein Echo oder Spotify-Gerät im Homey gefunden.', 'No Echo or Spotify device found in Homey.'), 'bad');
    } catch { say(t('Der Homey antwortet gerade nicht.', 'Homey is not responding.'), 'bad'); }
  }
  dlg.addEventListener('close', () => { clearInterval(ticker); if (!busy) say(''); });
  dlg.addEventListener('click', e => {
    if (e.target === dlg) return dlg.close();
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.slide) { const x = b.closest('section').querySelector('.nm-shelf'); return x.scrollBy({ left: d.slide * x.clientWidth * 0.8, behavior: 'smooth' }); }
    if (d.nm === 'close') return dlg.close();
    if (d.nm === 'clear') { input.value = ''; results = []; input.focus(); return paint(); }
    if (d.nm) return control(d.nm);
    if (d.target) { target = d.target; store.set('target', target); return paint(); }
    if (d.mode) { mode = d.mode; return lookFor(0); }
    if (d.fav) {
      const i = shown[d.fav];
      const rest = favs().filter(f => keyOf(f) !== keyOf(i));
      store.set('favs', rest.length === favs().length ? [i, ...rest].slice(0, 40) : rest);
      return paint();
    }
    if (d.play) start(shown[d.play]);
  });
  dlg.addEventListener('input', e => { if (e.target.type === 'range') e.target.style.setProperty('--v', e.target.value); });
  dlg.addEventListener('change', e => { if (e.target.type === 'range') dash().setCap(cur().id, 'volume_set', Number(e.target.value) / 100); });
  dlg.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.classList.add('is-broken'); }, true);

  let wait = 0;
  let round = 0;
  function lookFor(delay) {
    clearTimeout(wait);
    const q = input.value.trim();
    const mine = ++round;
    search = q.length > 1 ? 1 : 0;
    results = [];
    paint();
    if (!search) return;
    wait = setTimeout(async () => {
      let found = [];
      try { found = await findMusic(q); } catch { if (mine === round) say(t('Die Suche antwortet gerade nicht. Der getippte Text lässt sich trotzdem starten.', 'Search is not responding. You can still play the typed text.'), 'bad'); }
      if (mine !== round) return;
      results = found;
      search = 0;
      paint();
      bodyEl.scrollTop = 0;
    }, delay);
  }
  input.addEventListener('input', () => lookFor(380));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); lookFor(0); } });

  // ── Einstiege: Leiste im Medien-Tab und Knopf an jeder Musik-Kachel ──────
  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'nm-launch';
  launcher.innerHTML = `<span class="nm-logo">${icon('music')}</span><span class="nm-txt"><b>${t('Musik aussuchen', 'Pick music')}</b><small>${t('Songs suchen, Favoriten, Radio', 'Search songs, favourites, radio')}</small></span>${icon('search')}`;
  launcher.addEventListener('click', () => open());
  const mount = () => {
    const view = document.querySelector('.dash-main .view[data-view="v3"]');
    if (view && launcher.parentElement !== view) view.prepend(launcher);
    document.querySelectorAll('.dash-main .k-media').forEach(card => {
      const head = card.querySelector('h2');
      const dev = card.querySelector('[data-cap="speaker_playing"]')?.dataset.device;
      if (!head || !dev || card.querySelector('.nm-open')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nm-open';
      b.setAttribute('aria-label', t('Musik aussuchen', 'Pick music'));
      b.innerHTML = icon('search');
      b.addEventListener('click', e => { e.stopPropagation(); open(dev); });
      head.append(b);
    });
  };
  window.openMusic = open;
  mount();
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; mount(); });
  }).observe(document.querySelector('.dash-main'), { childList: true, subtree: true });
})();
