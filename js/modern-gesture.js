// Handzeichen fürs Wandtablet: offene Hand = Musik anhalten/weiter, Hand zur Seite bewegen = nächster/voriger Titel. Standard: aus.
// Das Kamerabild bleibt auf dem Gerät. Die Erkennung (MediaPipe) kommt aus dem Netz und läuft deshalb in einem abgeschotteten
// Rahmen ohne Zugriff auf Token oder Seite; er bekommt nur Einzelbilder und liefert Zeichen und Handposition zurück.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const en = () => (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en() ? eng : de);
  const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';
  let on = false;
  try { on = localStorage.getItem('hp_gesture') === '1'; } catch {}
  let status = '';
  let frame = null;
  let stream = null;
  let video = null;
  let ready = false;
  let waiting = 0;
  let timer = 0;
  let gen = 0;

  const SRC = `<!doctype html><script type="module">
    import { FilesetResolver, GestureRecognizer } from '${LIB}/vision_bundle.mjs';
    let rec = null, last = 0;
    const post = m => parent.postMessage(m, '*');
    try {
      rec = await GestureRecognizer.createFromOptions(await FilesetResolver.forVisionTasks('${LIB}/wasm'), { baseOptions: { modelAssetPath: '${MODEL}', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 1 });
      post({ hp: 'ready' });
    } catch (e) { post({ hp: 'fail', text: String(e && e.message || e) }); }
    onmessage = e => {
      if (e.source !== parent || !rec || !e.data.img) return;
      const img = e.data.img;
      try {
        last = Math.max(last + 1, performance.now());
        const r = rec.recognizeForVideo(img, last);
        const g = r.gestures[0] && r.gestures[0][0], h = r.landmarks[0];
        post({ hp: 'hand', name: g ? g.categoryName : '', score: g ? g.score : 0, x: h ? 1 - h[9].x : null, size: h ? Math.hypot(h[0].x - h[9].x, h[0].y - h[9].y) : 0 });
      } catch (err) { post({ hp: 'hand', name: '', score: 0, x: null, size: 0 }); }
      img.close();
    };
  </scr${''}ipt>`;

  // ── Zeichen deuten ──────────────────────────────────────────────────────
  let trail = [];
  let openSince = 0;
  let pause = 0;
  let armed = true;
  const reset = () => { trail = []; openSince = 0; };
  // Liefert 'toggle', 'next', 'prev' oder ''
  const read = (m, now) => {
    if (m.x === null || m.x === undefined || m.size < 0.09) { reset(); armed = true; return ''; }
    if (now < pause) return '';
    trail.push({ x: m.x, t: now });
    trail = trail.filter(p => now - p.t < 800);
    const move = m.x - trail[0].x;
    const dir = trail.slice(1).filter((p, i) => Math.sign(p.x - trail[i].x) === Math.sign(move)).length;
    if (trail.length >= 3 && Math.abs(move) > 0.32 && dir >= (trail.length - 1) * 0.7) {
      reset();
      pause = now + 1600;
      armed = false;
      return move > 0 ? 'next' : 'prev';
    }
    const still = Math.max(...trail.map(p => p.x)) - Math.min(...trail.map(p => p.x)) < 0.07;
    if (m.name === 'Open_Palm' && m.score > 0.55 && still && armed) {
      openSince ||= now;
      if (now - openSince > 750) { reset(); pause = now + 1600; armed = false; return 'toggle'; }
    } else openSince = 0;
    return '';
  };

  const hud = document.createElement('div');
  hud.className = 'n-hand';
  hud.hidden = true;
  hud.setAttribute('role', 'status');
  document.body.append(hud);
  let hudTimer = 0;
  const ICON = { toggle: '<path d="M8 6v12M16 6v12" stroke-width="3"/>', play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', next: '<path d="M6 6l8 6-8 6zM18 6v12"/>', prev: '<path d="M18 6l-8 6 8 6zM6 6v12"/>', no: '<path d="M6 6l12 12M18 6L6 18"/>' };
  const tell = (ic, text) => {
    hud.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[ic]}</svg><span>${text}</span>`;
    hud.hidden = false;
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => { hud.hidden = true; }, 1700);
  };
  const act = async what => {
    const M = window.HomePlanMusic;
    if (!M) return;
    const plays = (M.playing?.() || []).length > 0;
    if (what !== 'toggle' && !plays) return tell('no', t('Es läuft gerade keine Musik', 'No music is playing'));
    const action = what === 'toggle' ? (plays ? 'pause' : 'play') : what;
    tell(what === 'toggle' && !plays ? 'play' : what, { pause: t('Pause', 'Paused'), play: t('Weiter', 'Playing'), next: t('Nächster Titel', 'Next track'), prev: t('Voriger Titel', 'Previous track') }[action]);
    try { const r = await M.call('music_control', { action }); if (r?.error) throw new Error(r.error); }
    catch { tell('no', t('Hat nicht geklappt', 'That did not work')); }
  };

  // ── Ausprobieren: Kamerabild und erkanntes Zeichen, ohne die Musik zu steuern ──
  let trial = null;
  const tryOut = () => {
    if (trial || !stream) return;
    const dlg = document.createElement('dialog');
    dlg.className = 'n-try';
    dlg.setAttribute('aria-label', t('Handzeichen ausprobieren', 'Try hand signs'));
    dlg.innerHTML = `<div class="ty-pic"><video muted playsinline autoplay></video><i hidden></i></div>
      <b class="ty-now" role="status"></b><div class="ty-bar"><i></i></div>
      <ul><li data-ty="toggle">${t('Offene Hand 1 Sekunde ruhig halten', 'Hold an open hand still for 1 second')}</li><li data-ty="next">${t('Hand nach rechts bewegen', 'Move your hand to the right')}</li><li data-ty="prev">${t('Hand nach links bewegen', 'Move your hand to the left')}</li></ul>
      <button type="button">${t('Fertig', 'Done')}</button>`;
    document.body.append(dlg);
    const pic = dlg.querySelector('video');
    pic.srcObject = stream;
    pic.play().catch(() => {});
    const now = dlg.querySelector('.ty-now');
    const spot = dlg.querySelector('.ty-pic i');
    let hold = 0;
    trial = {
      show(m, what) {
        const there = m.x !== null && m.x !== undefined;
        spot.hidden = !there;
        if (there) spot.style.left = `${m.x * 100}%`;
        dlg.querySelector('.ty-bar i').style.width = `${openSince ? Math.min(100, (performance.now() - openSince) / 7.5) : 0}%`;
        if (what) {
          hold = Date.now() + 1500;
          dlg.querySelector(`[data-ty="${what}"]`).classList.add('is-ok');
          now.textContent = { toggle: t('Erkannt: Pause oder weiter', 'Recognised: pause or play'), next: t('Erkannt: nächster Titel', 'Recognised: next track'), prev: t('Erkannt: voriger Titel', 'Recognised: previous track') }[what];
        }
        dlg.classList.toggle('is-hit', Date.now() < hold);
        if (Date.now() < hold) return;
        now.textContent = !there ? t('Keine Hand zu sehen', 'No hand in view') : m.size < 0.09 ? t('Zu weit weg, komm näher', 'Too far away, come closer') : !armed ? t('Hand kurz aus dem Bild nehmen', 'Take your hand out of view briefly') : m.name === 'Open_Palm' ? t('Offene Hand, ruhig halten', 'Open hand, hold still') : t('Hand erkannt', 'Hand detected');
      },
      close() { trial = null; pic.srcObject = null; dlg.close(); dlg.remove(); }
    };
    trial.show({ x: null, size: 0 }, '');
    dlg.querySelector('button').addEventListener('click', () => trial?.close());
    dlg.addEventListener('cancel', e => { e.preventDefault(); trial?.close(); });
    dlg.showModal();
  };

  const dot = document.createElement('div');
  dot.className = 'n-cam';
  dot.hidden = true;
  dot.title = t('Kamera für Handzeichen ist an', 'Camera for hand signs is on');
  document.body.append(dot);

  const stop = () => {
    gen++;
    trial?.close();
    clearInterval(timer);
    stream?.getTracks().forEach(x => x.stop());
    frame?.remove();
    stream = frame = video = null;
    ready = false;
    waiting = 0;
    dot.hidden = true;
    reset();
  };
  const start = async () => {
    stop();
    const mine = gen;
    if (!navigator.mediaDevices?.getUserMedia) { status = t('Die Kamera geht nur über die https-Adresse.', 'The camera only works on the https address.'); return draw(); }
    status = t('Kamera wird gestartet…', 'Starting camera…');
    draw();
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 } }, audio: false }); }
    catch { status = t('Kein Zugriff auf die Kamera. Erlaube sie im Browser.', 'No camera access. Allow it in the browser.'); return draw(); }
    if (mine !== gen) return stream.getTracks().forEach(x => x.stop());
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play().catch(() => {});
    dot.hidden = false;
    status = t('Erkennung wird geladen (einmalig etwa 18 MB)…', 'Loading recognition (about 18 MB once)…');
    draw();
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.className = 'n-hand-box';
    frame.srcdoc = SRC;
    document.body.append(frame);
    timer = setInterval(async () => {
      if (!ready || document.hidden || !video?.videoWidth || (waiting && Date.now() - waiting < 3000)) return;
      waiting = Date.now();
      try { const img = await createImageBitmap(video); frame?.contentWindow.postMessage({ img }, '*', [img]); } catch { waiting = 0; }
    }, 110);
  };
  addEventListener('message', e => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data || {};
    if (m.hp === 'ready') { ready = true; status = t('Bereit. Zeig deine offene Hand.', 'Ready. Show your open hand.'); draw(); }
    if (m.hp === 'fail') { stop(); status = t('Die Erkennung lässt sich nicht laden. Ist Internet da?', 'Recognition could not be loaded. Is there internet?'); draw(); }
    if (m.hp === 'hand') { waiting = 0; const what = read(m, performance.now()); if (trial) trial.show(m, what); else if (what) act(what); }
  });

  const after = document.querySelector('#mz-cfg-panel-optik > .n-say') || document.querySelector('#mz-cfg-panel-optik > .section');
  const box = document.createElement('div');
  box.className = 'section n-wall n-gest';
  function draw() {
    box.innerHTML = `<div class="section-title"><span>${t('Handzeichen (nur dieses Gerät)', 'Hand signs (this device only)')}</span></div>
      <label class="nw-row"><span><b>${t('Musik mit der Hand steuern', 'Control music by hand')}</b><small>${t('Offene Hand: Pause oder weiter. Hand zur Seite: nächster oder voriger Titel. Das Kamerabild verlässt das Gerät nicht.', 'Open hand: pause or play. Move hand sideways: next or previous track. The camera image never leaves the device.')}</small></span><input type="checkbox" role="switch"${on ? ' checked' : ''}></label>
      ${on && status ? `<div class="nw-note" role="status">${status}</div>` : ''}
      ${on && ready ? `<button type="button" class="nm-show" data-hand="try">${t('Ausprobieren', 'Try it')}</button>` : ''}`;
  }
  if (after) { draw(); after.after(box); }
  box.addEventListener('click', e => { if (e.target.closest('[data-hand="try"]')) tryOut(); });
  box.addEventListener('change', () => {
    on = box.querySelector('input').checked;
    try { localStorage.setItem('hp_gesture', on ? '1' : '0'); } catch {}
    if (on) start(); else { stop(); status = ''; draw(); }
  });
  if (on) setTimeout(start, 6000);
  window.HomePlanHand = { read, tryOut, trial: () => trial, state: () => ({ on, ready, status }) };
})();
