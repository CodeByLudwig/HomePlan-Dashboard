// Modellhaus auf dem Sperrbildschirm: das 3D-Haus als Miniatur mit echtem Himmel und echten Lichtern. Ziehen dreht es, Antippen fliegt hinein.
// Die Bildschleife in js/animations-fpv.js fragt due() und view(). Wird es dem Gerät zu viel, sinkt die Qualität von selbst.
(() => {
  const root = document.querySelector('.dash-saver');
  const stage = document.getElementById('canvas-container');
  if (document.documentElement.dataset.ui !== 'neu' || !root || !stage) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const ls = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const wall = () => { try { return Boolean(JSON.parse(ls('hp_wall') || '{}').on); } catch { return false; } };
  // Ohne eigene Wahl: an im Wandtablet-Modus, sonst aus
  const wanted = () => (ls('hp_model') === null ? wall() : ls('hp_model') === '1');

  const box = document.createElement('div');
  box.className = 'lk-house';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = '<div class="lk-stage"></div><i class="lk-tilt"></i><i class="lk-veil"></i>';
  root.querySelector('.lk-back').after(box);
  const place = box.querySelector('.lk-stage');

  const FOV = 24;
  const model = { on: false };
  window.HomePlanModel = model;
  let saved = null;
  let plate = null;
  let fill = null;
  let fit = null;
  let angle = 0;
  let spin = 0;
  let drag = null;
  let time = 0;

  // ── Qualität: 30 Bilder je Sekunde reichen. Schafft das Gerät sie nicht, wird es schrittweise einfacher. ──
  const LEVELS = [{ ratio: 1.5, blur: true, ms: 32 }, { ratio: 1, blur: true, ms: 32 }, { ratio: 1, blur: false, ms: 32 }, { ratio: 0.75, blur: false, ms: 50 }, { ratio: 0.6, blur: false, ms: 80 }];
  let q = Math.min(LEVELS.length - 1, Number(sessionStorage.getItem('hp_model_stufe')) || (window.HomePlanLite?.on ? 3 : 0));
  let last = 0;
  let slow = { n: 0, sum: 0 };
  const setLevel = n => {
    q = n;
    sessionStorage.setItem('hp_model_stufe', String(n));
    slow = { n: 0, sum: 0 };
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, LEVELS[n].ratio));
    box.classList.toggle('no-blur', !LEVELS[n].blur);
  };
  model.due = now => {
    if (!model.on || root.classList.contains('is-night')) { last = 0; return false; }
    const gap = now - last;
    if (gap < LEVELS[q].ms - 3 && !drag) return false;
    // Ohne Fokus bremst der Browser selbst: das sagt nichts über das Gerät
    if (!document.hasFocus()) slow = { n: 0, sum: 0 };
    else if (last && gap < 3000 && q < LEVELS.length - 1 && !drag) {
      slow.n++;
      slow.sum += gap;
      if (slow.n >= 60 || (slow.sum > 4000 && slow.n >= 4)) {
        if (slow.sum / slow.n > LEVELS[q].ms * 1.7) setLevel(q + 1);
        slow = { n: 0, sum: 0 };
      }
    }
    last = now;
    window.HomePlanFast?.shadows(now);
    return true;
  };

  // ── Größe und Mitte des Hauses, dazu die Bodenplatte ────────────────────
  const measure = () => {
    const all = new THREE.Box3();
    const b = new THREE.Box3();
    const s = new THREE.Vector3();
    houseRoot.updateMatrixWorld(true);
    houseRoot.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (!o.geometry.boundingBox) return;
      b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).getSize(s);
      if (s.y < 0.8 || s.y > 4 || Math.max(s.x, s.z) < 0.6 || Math.max(s.x, s.z) > 16 || b.min.y < -1) return;
      all.union(b);
    });
    if (all.isEmpty()) all.set(new THREE.Vector3(-3, 0, -5), new THREE.Vector3(6.5, 2, 7));
    return all;
  };
  const buildPlate = b => {
    const m = 0.75;
    const [w, d, r] = [b.max.x - b.min.x + 2 * m, b.max.z - b.min.z + 2 * m, 0.7];
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, -d / 2);
    s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
    s.lineTo(w / 2, d / 2 - r); s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
    s.lineTo(-w / 2 + r, d / 2); s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
    s.lineTo(-w / 2, -d / 2 + r); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
    const g = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.34, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 10 }), new THREE.MeshStandardMaterial({ color: 0x3f4b6c, roughness: 0.55, metalness: 0.1 }));
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = -0.53;
    slab.receiveShadow = true;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    const f = x.createRadialGradient(64, 64, 24, 64, 64, 64);
    f.addColorStop(0, 'rgba(0,0,0,.75)'); f.addColorStop(0.55, 'rgba(0,0,0,.42)'); f.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = f; x.fillRect(0, 0, 128, 128);
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.5, d * 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = -0.62;
    g.add(slab, shade);
    g.position.set((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2);
    g.traverse(o => { o.raycast = () => {}; });
    return g;
  };

  // ── Kamera ──────────────────────────────────────────────────────────────
  const layout = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const wide = w >= 900 && w > h * 1.15;
    root.classList.toggle('is-wide', wide);
    const o = root.getBoundingClientRect();
    const low = root.querySelector('.lk-low').getBoundingClientRect();
    const top = root.querySelector('.lk-top').getBoundingClientRect();
    // Freier Platz fürs Haus: breit rechts neben Uhr und Knöpfen, hochkant dazwischen
    const free = wide ? { x: low.right - o.left, y: 0, w: o.right - low.right, h } : { x: 0, y: top.bottom - o.top, w, h: Math.max(120, low.top - top.bottom) };
    return { w, h, free };
  };
  let lay = null;
  let layAt = 0;
  const frame = () => {
    if (!lay || performance.now() - layAt > 1000) { lay = layout(); layAt = performance.now(); }
    const { w, h, free } = lay;
    const size = renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) renderer.setSize(w, h);
    camera.fov = FOV;
    camera.zoom = 1;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, Math.round(w / 2 - free.x - free.w / 2), Math.round(h / 2 - free.y - free.h / 2), w, h);
    const px = h / 2 / Math.tan(FOV * Math.PI / 360);
    return Math.min(90, Math.max(2 * fit.r * px / (free.w * 0.93), 1.62 * fit.r * px / (free.h * 0.93)));
  };
  model.view = dt => {
    time += dt;
    if (!drag) {
      angle += spin * dt;
      spin *= Math.max(0, 1 - dt * 2.2);
    }
    const a = angle + Math.sin(time * 0.045) * 0.55;
    fill.intensity += ((window.HomePlanSky && window.HomePlanSky.sun(window.HomePlanSky.now()).alt < -0.05 ? 0.03 : 0.5) - fill.intensity) * Math.min(1, dt);
    const tilt = 0.74 + Math.sin(time * 0.031) * 0.07;
    const dist = frame() * (1 + Math.sin(time * 0.037) * 0.025);
    camera.far = 200;
    camera.position.set(fit.c.x + Math.sin(a) * Math.cos(tilt) * dist, fit.c.y + Math.sin(tilt) * dist, fit.c.z + Math.cos(a) * Math.cos(tilt) * dist);
    camera.lookAt(fit.c);
    camera.updateProjectionMatrix();
  };

  // ── Haus herüberholen und zurückgeben ───────────────────────────────────
  const ready = () => typeof renderer !== 'undefined' && typeof camera !== 'undefined' && typeof deviceObjects !== 'undefined' && Array.isArray(window.windowShutters) && typeof window.updateSmart3D === 'function' && document.getElementById('hp-3d-loading')?.classList.contains('done');
  let waiting = 0;
  let failed = false; // Haus lädt auf diesem Gerät nicht: dann dürfen die Astrofotos ran
  const enter = () => {
    clearInterval(waiting);
    if (model.on || root.hidden || !wanted()) return;
    if (!ready()) {
      window.hpLoad3D?.();
      let n = 0;
      waiting = setInterval(() => { if (ready()) enter(); else if (++n > 120) { clearInterval(waiting); failed = true; } }, 500);
      return;
    }
    window.HomePlanTime?.exit();
    window.HomePlanPreview?.exit();
    window.HomePlanStars?.exit();
    if (typeof fpvMode !== 'undefined' && fpvMode) window.toggleFPVMode(false);
    if (window.HouseEditor?.state?.active) window.HouseEditor.toggle(false);
    window.closeControlCard?.();
    const b = measure();
    fit = { c: new THREE.Vector3((b.min.x + b.max.x) / 2, 0.3, (b.min.z + b.max.z) / 2), r: Math.hypot(b.max.x - b.min.x + 1.5, b.max.z - b.min.z + 1.5) / 2 };
    const sky = document.querySelector('.n3-sky');
    saved = {
      pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov, far: camera.far, target: controls.target.clone(),
      ratio: renderer.getPixelRatio(), grid: groundGrid.visible, shadow: groundShadowPlane.visible, base: pedestalGroup.visible, enabled: controls.enabled, sky
    };
    groundGrid.visible = groundShadowPlane.visible = pedestalGroup.visible = false;
    controls.enabled = false;
    plate = buildPlate(b);
    // Studiolicht, damit das Modell auch an trüben Tagen gut zu erkennen ist
    fill = new THREE.HemisphereLight(0xcfe0ff, 0x4a4660, 0.5);
    scene.add(plate, fill);
    if (sky) place.append(sky);
    place.append(renderer.domElement);
    root.classList.add('is-model');
    lay = null;
    last = 0;
    lastFrameTime = performance.now();
    model.on = true;
    setLevel(q);
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('is-on')));
  };
  const exit = () => {
    clearInterval(waiting);
    if (!model.on) return;
    model.on = false;
    drag = null;
    box.classList.remove('is-on');
    root.classList.remove('is-model', 'is-wide');
    scene.remove(plate, fill);
    plate.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
    plate = null;
    stage.append(renderer.domElement);
    const back = document.getElementById('ambient-backdrop');
    if (saved.sky) { if (back) back.after(saved.sky); else stage.prepend(saved.sky); }
    renderer.setPixelRatio(saved.ratio);
    groundGrid.visible = saved.grid;
    groundShadowPlane.visible = saved.shadow;
    pedestalGroup.visible = saved.base;
    controls.enabled = saved.enabled;
    camera.clearViewOffset();
    camera.fov = saved.fov;
    camera.far = saved.far;
    camera.position.copy(saved.pos);
    camera.quaternion.copy(saved.quat);
    controls.target.copy(saved.target);
    if (stage.clientWidth && stage.clientHeight) { renderer.setSize(stage.clientWidth, stage.clientHeight); camera.aspect = stage.clientWidth / stage.clientHeight; }
    camera.updateProjectionMatrix();
    lastFrameTime = performance.now();
    window.HomePlanFast?.wake();
  };

  // ── Ziehen dreht, Antippen fliegt ins Haus ──────────────────────────────
  const flyIn = () => {
    const from = { p: camera.position.clone().sub(fit.c), c: fit.c.clone() };
    root.hidden = true;
    exit();
    document.querySelector('.nav button[data-view="v5"]')?.click();
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    let start = 0;
    // Erst wenn der Tab steht, ist das Ziel der Kamera bekannt
    setTimeout(() => {
      if (document.body.dataset.tab !== 'v5' || !root.hidden) return;
      window.setCameraPreset?.('iso');
      const to = { p: camera.position.clone().sub(controls.target), c: controls.target.clone() };
      from.p.multiplyScalar(Math.tan(FOV * Math.PI / 360) / Math.tan(camera.fov * Math.PI / 360) * 1.25);
      const A = new THREE.Spherical().setFromVector3(from.p);
      const B = new THREE.Spherical().setFromVector3(to.p);
      A.theta = B.theta + Math.atan2(Math.sin(A.theta - B.theta), Math.cos(A.theta - B.theta));
      let stop = false;
      renderer.domElement.addEventListener('pointerdown', () => { stop = true; }, { once: true });
      const step = now => {
        start ||= now;
        const k = Math.min(1, (now - start) / 1300);
        const e = 1 - (1 - k) ** 3;
        if (stop || document.body.dataset.tab !== 'v5' || !root.hidden) return;
        controls.target.lerpVectors(from.c, to.c, e);
        camera.position.setFromSpherical(new THREE.Spherical(A.radius + (B.radius - A.radius) * e, A.phi + (B.phi - A.phi) * e, A.theta + (B.theta - A.theta) * e)).add(controls.target);
        if (k < 1) requestAnimationFrame(step); else setTimeout(() => window.updateLabels?.(true), 60);
      };
      step(performance.now());
    }, 240);
  };
  let swallow = 0;
  document.addEventListener('click', e => { if (e.isTrusted && Date.now() < swallow) { swallow = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('pointerdown', e => {
    if (!model.on || !e.target.closest?.('.lk-house')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, last: e.clientX, at: performance.now(), far: 0 };
    spin = 0;
  }, true);
  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.last;
    drag.far = Math.max(drag.far, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
    const now = performance.now();
    if (drag.far > 8) {
      angle -= dx * 0.007;
      spin = Math.max(-3, Math.min(3, -dx * 0.007 / Math.max(0.008, (now - drag.at) / 1000)));
    }
    drag.last = e.clientX;
    drag.at = now;
  }, true);
  const release = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const tap = e.type === 'pointerup' && drag.far <= 8;
    if (performance.now() - drag.at > 90) spin = 0;
    drag = null;
    swallow = Date.now() + 600;
    if (tap) flyIn();
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);

  const hint = root.querySelector('.lk-hint');
  const plain = hint?.textContent;
  const sync = () => {
    if (root.hidden) exit(); else enter();
    if (hint) hint.textContent = wanted() ? t('Haus ziehen zum Drehen, tippen zum Öffnen', 'Drag the house to turn it, tap to open') : plain;
  };
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  sync();
  addEventListener('resize', () => { lay = null; });
  Object.assign(model, { wanted: () => wanted() && (model.on || !failed), enter, exit, level: () => q, setLevel, angle: v => { angle = v; } });

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-wall');
  if (!after) return;
  const row = document.createElement('div');
  row.className = 'section n-wall n-model';
  row.innerHTML = `<div class="section-title"><span>${t('Modellhaus (nur dieses Gerät)', 'Model house (this device only)')}</span></div>
    <label class="nw-row"><span><b>${t('Auf dem Sperrbildschirm', 'On the lock screen')}</b><small>${t('Dein Haus als Miniatur, mit echtem Wetter und echten Lichtern', 'Your home as a miniature, with real weather and real lights')}</small></span><input type="checkbox" role="switch"></label>
    <button type="button" class="nm-show">${t('Jetzt ansehen', 'Show now')}</button>`;
  after.after(row);
  const input = row.querySelector('input');
  const put = v => { try { localStorage.setItem('hp_model', v ? '1' : '0'); } catch {} };
  const show = () => { input.checked = wanted(); };
  show();
  input.addEventListener('change', () => put(input.checked));
  after.addEventListener('change', () => setTimeout(show));
  row.querySelector('.nm-show').addEventListener('click', () => {
    put(true);
    show();
    document.getElementById('mz-cfg-modal')?.classList.remove('open');
    document.querySelector('.nav button[data-view="v0"]')?.click();
    scrollTo(0, 0);
    root.hidden = false;
  });
})();
