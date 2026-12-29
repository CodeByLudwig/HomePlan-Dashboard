// Tempo im 3D-Haus: zeichnet nur, wenn sich etwas ändert, fasst unbewegte Teile zusammen und rechnet Schatten nur bei Bedarf neu.
// Die Bildschleife in js/animations-fpv.js fragt due(). Die Originalteile bleiben in der Szene (für Editor, Kamera und Klicks), nur unsichtbar über layers.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const HIDDEN = 30;
  const fast = { on: true };
  window.HomePlanFast = fast;
  const lite = Boolean(window.HomePlanLite?.on); // schwaches Gerät, siehe js/modern-lite.js

  // ── Animationen, die der Browser sonst bei jedem Bild komplett neu berechnet: 10 Schritte je Sekunde reichen ──
  const SLOW = ['n-turn', 'mzLiveDotPulse'];
  let held = [];
  let round = 0;
  setInterval(() => {
    if (document.hidden || !document.getAnimations) return;
    if (round++ % 10 === 0) {
      held = document.getAnimations().filter(a => SLOW.includes(a.animationName) && a.effect?.target);
      held.forEach(a => { if (a.playState === 'running') a.pause(); });
    }
    if (document.body.classList.contains('n-locked')) return;
    held.forEach(a => { a.currentTime = (Number(a.currentTime) || 0) + 100; });
  }, 100);

  // ── Schatten ────────────────────────────────────────────────────────────
  // Lampenschatten hängen nur vom Haus ab, der Sonnenschatten auch vom Sonnenstand. Jede Lampe wird deshalb nur neu gerechnet, wenn es nötig ist.
  let houseShadow = '';
  let sunShadow = '';
  let sunAt = 0;
  const cast = new Map(); // Lampe → hatte sie beim letzten Bild schon Schatten?
  // Die Zahl der Lampen mit Schatten steckt fest in den Shadern: Ändert sie sich, baut die Grafikkarte alle neu (Hänger bis zu Sekunden).
  // Die Zeitreise hält sie deshalb fest: ausgeschaltete Lampen füllen auf, über CAP hinaus bekommen nur die hellsten einen Schatten.
  const CAP = lite ? 2 : 5;
  let held3d = 0;
  let ready3d = false; // erstes Bild der Zeitreise rechnet alle Schatten auf einmal
  const due3d = new Set();
  // Bereitet die Grafikkarte darauf vor, ein Material nach dem anderen, damit die Seite dabei nicht einfriert
  let busy3d = 0;
  fast.prepare = async (n, tell) => {
    const mine = ++busy3d; // solange nicht zeichnen, sonst baut das nächste Bild alles auf einmal
    balanceTo(Math.max(1, Math.min(CAP, n)));
    const list = [];
    const seen = new Set();
    scene.traverseVisible(o => { if (o.material && !Array.isArray(o.material) && o.layers.test(camera.layers) && !seen.has(o.material)) { seen.add(o.material); list.push(o); } });
    const lights = [];
    scene.traverseVisible(o => { if (o.isLight) lights.push(o); });
    let t0 = performance.now();
    for (let i = 0; i < list.length && busy3d === mine; i++) {
      renderer.compile({ isScene: true, fog: scene.fog, environment: scene.environment, traverseVisible: f => lights.forEach(f), traverse: f => f(list[i]) }, camera);
      if (performance.now() - t0 < 30) continue;
      tell?.((i + 1) / list.length);
      await new Promise(r => requestAnimationFrame(r));
      t0 = performance.now();
    }
    if (busy3d === mine) busy3d = 0;
    fast.wake();
  };
  // ── Erstes Öffnen ──
  // Das Übersetzen der Shader hält sonst die ganze Grafikausgabe an, auch die Ladeanimation. Deshalb erst alle gleichzeitig
  // im Hintergrund übersetzen lassen und warten. Danach holt three.js sie fertig aus dem Zwischenspeicher des Browsers.
  let warming = false; // solange wird nicht gezeichnet
  const breathe = () => new Promise(r => { requestAnimationFrame(() => r()); setTimeout(r, 100); });
  fast.hold = on => { warming = on; };
  const things = () => {
    const items = new Map();
    const lights = [];
    scene.traverseVisible(o => {
      if (o.isLight) lights.push(o);
      else if (o.material && o.layers.test(camera.layers)) [].concat(o.material).forEach(m => { if (!items.has(m)) items.set(m, o); });
    });
    return { items, compile: o => renderer.compile({ isScene: true, fog: scene.fog, environment: scene.environment, traverseVisible: f => lights.forEach(f), traverse: f => f(o) }, camera) };
  };
  // Übersetzt alle Shader für n Lampen mit Schatten im Hintergrund und wartet, bis sie fertig sind
  const translate = async (n, until) => {
    const gl = renderer.getContext();
    const DONE = gl.getExtension('KHR_parallel_shader_compile')?.COMPLETION_STATUS_KHR;
    if (!DONE) return true; // geht hier nur mit kurzem Hänger
    const { items, compile } = things();
    const programs = [];
    // Probelauf: three.js stößt das Übersetzen an, bekommt auf Rückfragen aber keine Antwort, denn die würde warten
    const quick = f => {
      const check = renderer.debug.checkShaderErrors;
      const lamps = lampLights();
      const was = lamps.map(o => o.light.castShadow);
      lamps.forEach((o, i) => { o.light.castShadow = i < n; });
      gl.getProgramParameter = (p, what) => (what === gl.LINK_STATUS ? true : 0);
      gl.deleteProgram = p => { programs.push(p); };
      renderer.debug.checkShaderErrors = false;
      try { f(); } finally {
        delete gl.getProgramParameter;
        delete gl.deleteProgram;
        renderer.debug.checkShaderErrors = check;
        lamps.forEach((o, i) => { o.light.castShadow = was[i]; });
      }
    };
    const copies = [];
    let ready = false;
    try {
      let t0 = performance.now();
      for (const [m, o] of items) {
        // Kopie, damit das echte Material unberührt bleibt
        const copy = m.clone();
        ['onBeforeCompile', 'customProgramCacheKey'].forEach(k => { if (Object.prototype.hasOwnProperty.call(m, k)) copy[k] = m[k]; });
        copies.push(copy);
        const own = o.material;
        quick(() => { o.material = copy; try { compile(o); } finally { o.material = own; } });
        if (performance.now() - t0 > 8) { await breathe(); t0 = performance.now(); }
      }
    } finally {
      quick(() => copies.forEach(c => c.dispose()));
      while (performance.now() < until && !programs.every(p => gl.getProgramParameter(p, DONE))) await new Promise(r => setTimeout(r, 30));
      // Zu viele Schatten schafft nicht jede Grafikkarte: Dann schlägt das Übersetzen fehl und die Stufe wird nicht benutzt
      ready = programs.every(p => gl.getProgramParameter(p, DONE) && gl.getProgramParameter(p, gl.LINK_STATUS));
      programs.forEach(p => gl.deleteProgram(p));
    }
    return ready;
  };
  fast.warm = async () => {
    warming = true;
    if (lite) {
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, RATIO[0]));
      dirLight.shadow.mapSize.set(1024, 1024);
    }
    const until = performance.now() + 8000;
    try {
      window.updateSmart3D?.(0); // legt beim ersten Mal noch Teile an
      scene.updateMatrixWorld(true);
      balance();
      await translate(level, until);
      const { items, compile } = things();
      const pictures = new Set();
      items.forEach((o, m) => MAPS.forEach(k => { if (m[k]?.isTexture && m[k].image && m[k].version > 0) pictures.add(m[k]); }));
      let t0 = performance.now();
      for (const job of [...[...items.values()].map(o => () => compile(o)), ...[...pictures].map(x => () => renderer.initTexture(x))]) {
        if (performance.now() > until) break;
        job();
        if (performance.now() - t0 > 12) { await breathe(); t0 = performance.now(); }
      }
    } catch (e) {
      console.warn('Vorbereiten der Grafik übersprungen', e);
    } finally {
      warming = false;
      fast.wake();
    }
    // Das erste Bild abwarten, dann darf die Ladeanimation gehen
    await breathe();
    await breathe();
  };
  // Ohne Zeitreise gilt dasselbe in Stufen: Platz für 3 Lampen, dann für 6, darüber genau so viele, wie an sind. Eine Lampe leuchtet
  // deshalb sofort auf. Reicht der Platz nicht, übersetzt die Grafikkarte die nächste Stufe im Hintergrund, und so lange haben nur die
  // hellsten Lampen einen Schatten. Zurück geht es bis zum Neuladen nicht.
  let level = 0;
  let goal = 0; // daran wird gerade gearbeitet
  const done = new Set(); // Stufen, die fertig übersetzt sind
  const failed = new Set();
  const stage = n => (lite ? 1 : n <= 3 ? 3 : n <= 6 ? 6 : n);
  const learn = async n => {
    goal = n;
    // Klappt es nicht rechtzeitig, bleibt es bei der jetzigen Stufe
    try { if (await translate(n, performance.now() + 60000)) done.add(n); } catch (e) { console.warn('Nächste Stufe übersprungen', e); }
    if (!done.has(n)) failed.add(n);
    goal = 0;
    fast.wake();
  };
  const climb = list => {
    const n = Math.min(list.length, stage(list.filter(o => o.data.on).length));
    if (!level) level = Math.min(6, n); // beim Öffnen übersetzt fast.warm() diese Stufe
    if (n > level && done.has(n)) level = n;
    else if (n > level && !goal && !failed.has(n)) learn(n);
    else if (level === 3 && list.length >= 6 && !goal && !done.has(6) && !failed.has(6)) { goal = 6; setTimeout(() => learn(6), 2500); }
  };
  // Zeitreise zu Ende: Schatten wieder nur für Lampen, die an sind
  fast.release = () => { busy3d = 0; balanceTo(0); };
  const lampLights = () => Object.values(deviceObjects).filter(o => o.isLampSource && o.light?.isLight);
  const balanceTo = n => { held3d = n; balance(); fast.wake(); };
  const balance = () => {
    const list = lampLights();
    // Zuerst Lampen, die an sind (die hellsten), dann solche, die schon Schatten haben
    const rank = o => (o.data.on ? 1000 + o.light.intensity : o.light.castShadow ? 1 : 0);
    if (!held3d) climb(list);
    const pick = new Set([...list].sort((a, b) => rank(b) - rank(a)).slice(0, held3d || level));
    list.forEach(o => {
      const want = pick.has(o);
      if (o.light.castShadow !== want) o.light.castShadow = want;
    });
  };
  const moving = () => Object.values(apartmentDoors).some(d => d.pivot && typeof d.targetRot === 'number' && Math.abs(d.targetRot - d.pivot.rotation.y) > 0.002)
    || (window.windowShutters || []).some(w => w.targetPosition !== w.position);
  const vacuum = () => Object.values(deviceObjects).some(o => o.data?.type === 'vacuum' && o.data.on);
  const editing = () => Boolean(window.HouseEditor?.state?.active);
  fast.shadows = now => {
    renderer.shadowMap.autoUpdate = false;
    const p = dirLight.position;
    const blinds = (window.windowShutters || []).map(w => w.position.toFixed(2)).join();
    // Rollläden ändern am Lampenschatten kaum etwas, in der Zeitreise zählt dort nur die Sonne
    const house = [houseRoot.uuid, houseRoot.children.length, held3d ? '' : blinds, moving() || editing() || vacuum() ? now : ''].join('|');
    const sun = [p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1), blinds].join('|');
    const all = house !== houseShadow;
    houseShadow = house;
    let any = all;
    lampLights().forEach(({ light, data }) => {
      const on = light.castShadow && Boolean(held3d || data.on); // Platzhalter brauchen kein Schattenbild
      light.shadow.autoUpdate = false;
      if (!on) due3d.delete(light); else if (all || !cast.get(light)) due3d.add(light);
      cast.set(light, on);
    });
    // In der Zeitreise nur zwei Lampen je Bild, sonst ruckelt es beim Rollladenwechsel. Die hellen zuerst.
    [...due3d].sort((a, b) => b.intensity - a.intensity).slice(0, held3d && ready3d ? 2 : Infinity).forEach(light => { due3d.delete(light); light.shadow.needsUpdate = true; any = true; });
    ready3d = held3d > 0;
    // In der Zeitreise wandert die Sonne ständig: höchstens 4 Schattenbilder je Sekunde
    dirLight.shadow.autoUpdate = false;
    if (all || (sun !== sunShadow && (!held3d || now - sunAt > 250))) { sunShadow = sun; sunAt = now; dirLight.shadow.needsUpdate = true; any = true; }
    if (any) renderer.shadowMap.needsUpdate = true;
  };

  // ── Wann ein neues Bild nötig ist ───────────────────────────────────────
  let awake = 0;
  // Nicht zu sehen (andere Ansicht offen): gar nicht zeichnen. Beim Zurückkommen stehen die Rollläden gleich richtig.
  let shown = true;
  let eye = null; // startet beim ersten Bild, vorher gibt es die Zeichenfläche noch nicht
  const watch = () => { eye = new IntersectionObserver(list => {
    const now = list[list.length - 1].isIntersecting;
    if (now && !shown) {
      (window.windowShutters || []).forEach(w => { if (w.movingState === 'idle') w.setPosition(w.targetPosition, true); });
      fast.wake();
    }
    shown = now;
  }); eye.observe(container); };
  let last = 0;
  let cam = '';
  let slow = { n: 0, sum: 0 };
  // Die Bildschleife schläft bis zum nächsten nötigen Bild, statt bei jedem Bildschirmtakt nachzusehen. wake() weckt sie sofort.
  let loop = null;
  let nap = 0;
  let alert = true; // beim letzten Mal war volle Bildrate nötig
  let need = 250;
  fast.again = f => {
    const now = performance.now();
    const model = window.HomePlanModel?.on;
    let wait = 0;
    if (!model && (!shown || document.body.classList.contains('n-locked'))) wait = 250;
    else if (!model && fast.on && !warming && !busy3d && !alert && now >= awake) wait = Math.min(100, Math.min(last + need, window.HomePlanSky?.nextDrop?.() ?? Infinity) - now - 6);
    loop = f;
    if (wait < 12) { requestAnimationFrame(f); return; }
    nap = setTimeout(() => { nap = 0; requestAnimationFrame(f); }, wait);
  };
  fast.wake = (ms = 1200) => {
    awake = Math.max(awake, performance.now() + ms);
    if (nap) { clearTimeout(nap); nap = 0; requestAnimationFrame(loop); }
  };
  ['pointerdown', 'pointermove', 'wheel', 'touchmove', 'keydown', 'click'].forEach(n => document.addEventListener(n, () => fast.wake(), { capture: true, passive: true }));
  addEventListener('resize', () => fast.wake());
  document.addEventListener('visibilitychange', () => fast.wake());
  new MutationObserver(() => fast.wake()).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-tab'] });
  const RATIO = lite ? [1, 0.8, 0.65] : [1.5, 1, 0.8];
  let step = 0;
  fast.due = now => {
    if (!eye) watch();
    if (busy3d || warming || (!shown && !window.HomePlanModel?.on)) return false;
    balance(); // vor jedem Bild, sonst baut die Grafikkarte beim Einschalten alles neu
    if (!fast.on || window.HomePlanModel?.on) return true;
    const c = camera.position;
    const t = controls.target;
    const cv = renderer.domElement;
    const view = `${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)},${t.x.toFixed(3)},${t.y.toFixed(3)},${t.z.toFixed(3)},${camera.fov},${camera.zoom},${cv.width},${cv.height}`;
    if (view !== cam) { cam = view; awake = Math.max(awake, now + 400); }
    const full = now < awake || (typeof fpvMode !== 'undefined' && fpvMode) || editing() || moving() || vacuum() || window.HomePlanTime?.active() || window.HomePlanPaint?.active();
    // Regen und Schnee fallen auf einer eigenen Ebene (js/modern-sky.js), dafür muss das Haus nicht neu gezeichnet werden
    const half = window.HomePlanStars?.on || window.HomePlanSky?.falling?.() || (typeof roborockScanRing !== 'undefined' && roborockScanRing.visible) || (typeof secAlarmPulseTimer !== 'undefined' && secAlarmPulseTimer);
    const soft = window.HomePlanGlow?.items().length; // Das Licht der Musik wandert langsam, 15 Bilder je Sekunde reichen
    const gap = now - last;
    // Bewegung bis 60 Bilder, Sternansicht und Saugroboter 30, sonst viermal je Sekunde für alles, was sich leise ändert
    alert = Boolean(full);
    need = full ? 14 : half ? 31 : soft ? (lite ? 125 : 62) : lite ? 500 : 250;
    if (gap < need) return false;
    if (full && gap < 1000) {
      slow.n++;
      slow.sum += gap;
      if (slow.n >= 50 || slow.sum > 4000) {
        // Zu langsam: etwas gröber zeichnen
        if (slow.sum / slow.n > (lite ? 28 : 42) && step < RATIO.length - 1) { step++; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, RATIO[step])); }
        slow = { n: 0, sum: 0 };
      }
    } else slow = { n: 0, sum: 0 };
    last = now;
    fast.shadows(now);
    tidy(now);
    return true;
  };

  // ── Unbewegte Teile zusammenfassen ──────────────────────────────────────
  // Gleiches Material und gleiche Schatten = ein Teil. Ändert sich eines davon doch, fliegt es heraus und es wird neu gebaut.
  let merged = [];
  let nodes = [];
  let looks = [];
  let sig = null;
  let nextLook = 0;
  let buildAt = 0;
  let loose = new WeakSet();
  let solo = new WeakSet();
  const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'bumpMap', 'aoMap', 'emissiveMap', 'alphaMap', 'lightMap', 'envMap', 'displacementMap'];
  const look = m => [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.opacity, m.transparent, m.visible, m.side, m.flatShading, m.vertexColors, m.wireframe, m.clearcoat, m.clearcoatRoughness, m.transmission, m.reflectivity, m.shininess, m.envMapIntensity, m.depthWrite, m.depthTest, m.polygonOffset, m.polygonOffsetFactor, m.alphaTest, m.fog, m.toneMapped, ...MAPS.map(k => m[k]?.uuid || 0)].join();
  const pose = o => [...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray(), o.visible].join();
  const house = () => `${window.windowShutters?.length}|${wallMeshes[0]?.uuid}|${wallMeshes.length}`;
  const split = () => {
    merged.forEach(m => { m.parent?.remove(m); m.geometry.dispose(); });
    nodes.forEach(({ o, mesh }) => { o.matrixAutoUpdate = true; if (mesh) o.layers.set(0); });
    scene.matrixAutoUpdate = houseRoot.matrixAutoUpdate = true;
    merged = [];
    nodes = [];
    looks = [];
  };
  const movers = () => {
    const set = new Set();
    const add = v => { if (v?.isObject3D && v !== houseRoot && v !== scene) set.add(v); };
    [...Object.values(apartmentDoors), ...(window.windowShutters || []), ...Object.values(deviceObjects)].forEach(o => Object.values(o).forEach(v => { add(v); if (Array.isArray(v)) v.forEach(add); }));
    return set;
  };
  const build = () => {
    houseRoot.updateMatrixWorld(true);
    const skip = movers();
    const groups = new Map();
    const seen = new Map();
    const walk = (o, chain) => {
      if (!o.visible || skip.has(o) || loose.has(o)) return;
      const m = o.material;
      const g = o.geometry;
      if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && m && !Array.isArray(m) && !m.transparent && !m.isShaderMaterial && m.visible !== false && !o.renderOrder
        && g?.attributes?.position && g.attributes.normal && !g.attributes.color && !Object.keys(g.morphAttributes || {}).length && g.drawRange.count === Infinity && o.layers.mask === 1 && o.matrixWorld.determinant() > 0) {
        const key = `${solo.has(m) ? m.uuid : look(m)}|${o.castShadow}|${o.receiveShadow}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(o);
        seen.set(o, chain);
      }
      o.children.forEach(c => walk(c, [...chain, o]));
    };
    houseRoot.children.forEach(c => walk(c, []));
    const n = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const watch = new Map();
    const mats = new Map();
    groups.forEach(list => {
      if (list.length < 2) return;
      let vc = 0;
      let ic = 0;
      list.forEach(({ geometry: g }) => { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; });
      const pos = new Float32Array(vc * 3);
      const nor = new Float32Array(vc * 3);
      const uv = new Float32Array(vc * 2);
      const idx = new Uint32Array(ic);
      let a = 0;
      let b = 0;
      list.forEach(o => {
        const g = o.geometry;
        const { position: P, normal: N, uv: U } = g.attributes;
        n.getNormalMatrix(o.matrixWorld);
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(pos, (a + i) * 3);
          v.fromBufferAttribute(N, i).applyMatrix3(n).normalize().toArray(nor, (a + i) * 3);
          if (U) { uv[(a + i) * 2] = U.getX(i); uv[(a + i) * 2 + 1] = U.getY(i); }
        }
        const count = g.index ? g.index.count : P.count;
        for (let i = 0; i < count; i++) idx[b++] = a + (g.index ? g.index.getX(i) : i);
        a += P.count;
        watch.set(o, true);
        seen.get(o).forEach(p => { if (!watch.has(p)) watch.set(p, false); });
        mats.set(o.material, true);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (list.some(o => o.geometry.attributes.uv2)) geo.setAttribute('uv2', geo.attributes.uv);
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(geo, list[0].material);
      mesh.castShadow = list[0].castShadow;
      mesh.receiveShadow = list[0].receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.userData.hpMerged = true;
      merged.push(mesh);
    });
    watch.forEach((mesh, o) => { nodes.push({ o, mesh, p: pose(o) }); o.matrixAutoUpdate = false; if (mesh) o.layers.set(HIDDEN); });
    mats.forEach((_, m) => { if (!solo.has(m)) looks.push({ m, l: look(m) }); });
    merged.forEach(m => scene.add(m));
    scene.matrixAutoUpdate = houseRoot.matrixAutoUpdate = false;
    shadowKey = '';
  };
  function tidy(now) {
    if (now < nextLook) return;
    nextLook = now + 1000;
    const h = house();
    if (editing() || h !== sig) {
      if (merged.length) { split(); shadowKey = ''; }
      if (h !== sig) { loose = new WeakSet(); solo = new WeakSet(); }
      sig = h;
      buildAt = now + 2500;
      return;
    }
    if (merged.length) {
      const walls = new Set(wallMeshes);
      const moved = nodes.filter(x => pose(x.o) !== x.p);
      const dyed = looks.filter(x => look(x.m) !== x.l);
      if (!moved.length && !dyed.length) return;
      split();
      moved.forEach(x => { if (!walls.has(x.o)) loose.add(x.o); });
      dyed.forEach(x => solo.add(x.m));
      buildAt = now + 1500;
      return;
    }
    if (buildAt && now >= buildAt && wallMeshes.length) {
      buildAt = 0;
      // Geht dabei etwas schief, bleibt das Haus einfach unverändert
      try { build(); } catch (e) { split(); console.warn('Zusammenfassen übersprungen', e); }
      fast.wake(300);
    }
  }
  fast.split = () => { split(); buildAt = 0; };
  fast.shown = () => shown && !warming && !busy3d;
  fast.info = () => ({ schattenstufe: level, arbeitet: goal, teile: merged.length, ersetzt: nodes.filter(x => x.mesh).length, stufe: step });
})();
