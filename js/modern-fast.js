// Tempo im 3D-Haus: zeichnet nur, wenn sich etwas ändert, fasst unbewegte Teile zusammen und rechnet Schatten nur bei Bedarf neu.
// Die Bildschleife in js/animations-fpv.js fragt due(). Die Originalteile bleiben in der Szene (für Editor, Kamera und Klicks), nur unsichtbar über layers.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const HIDDEN = 30;
  const fast = { on: true };
  window.HomePlanFast = fast;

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
  let shadowKey = '';
  const moving = () => Object.values(apartmentDoors).some(d => d.pivot && typeof d.targetRot === 'number' && Math.abs(d.targetRot - d.pivot.rotation.y) > 0.002)
    || (window.windowShutters || []).some(w => w.targetPosition !== w.position);
  const vacuum = () => Object.values(deviceObjects).some(o => o.data?.type === 'vacuum' && o.data.on);
  const editing = () => Boolean(window.HouseEditor?.state?.active);
  fast.shadows = now => {
    renderer.shadowMap.autoUpdate = false;
    const p = dirLight.position;
    let lamps = '';
    for (const id in deviceObjects) lamps += deviceObjects[id].light?.castShadow ? 1 : 0;
    const key = [p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1), lamps, houseRoot.children.length, moving() || editing() || vacuum() ? now : ''].join('|');
    if (key === shadowKey) return;
    shadowKey = key;
    renderer.shadowMap.needsUpdate = true;
  };

  // ── Wann ein neues Bild nötig ist ───────────────────────────────────────
  let awake = 0;
  let last = 0;
  let cam = '';
  let slow = { n: 0, sum: 0 };
  fast.wake = (ms = 1200) => { awake = Math.max(awake, performance.now() + ms); };
  ['pointerdown', 'pointermove', 'wheel', 'touchmove', 'keydown', 'click'].forEach(n => document.addEventListener(n, () => fast.wake(), { capture: true, passive: true }));
  addEventListener('resize', () => fast.wake());
  document.addEventListener('visibilitychange', () => fast.wake());
  new MutationObserver(() => fast.wake()).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-tab'] });
  const RATIO = [1.5, 1, 0.8];
  let step = 0;
  fast.due = now => {
    if (!fast.on || window.HomePlanModel?.on) return true;
    const c = camera.position;
    const t = controls.target;
    const cv = renderer.domElement;
    const view = `${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)},${t.x.toFixed(3)},${t.y.toFixed(3)},${t.z.toFixed(3)},${camera.fov},${camera.zoom},${cv.width},${cv.height}`;
    if (view !== cam) { cam = view; awake = Math.max(awake, now + 400); }
    const full = now < awake || (typeof fpvMode !== 'undefined' && fpvMode) || editing() || moving() || vacuum() || window.HomePlanTime?.active() || window.HomePlanPaint?.active();
    const half = window.HomePlanSky?.falling?.() || window.HomePlanGlow?.items().length || (typeof roborockScanRing !== 'undefined' && roborockScanRing.visible) || (typeof secAlarmPulseTimer !== 'undefined' && secAlarmPulseTimer);
    const gap = now - last;
    // Bewegung bis 60 Bilder, Regen und Musiklicht 30, sonst viermal je Sekunde für alles, was sich leise ändert
    if (gap < (full ? 14 : half ? 31 : 250)) return false;
    if (full && gap < 1000) {
      slow.n++;
      slow.sum += gap;
      if (slow.n >= 50 || slow.sum > 4000) {
        // Zu langsam: etwas gröber zeichnen
        if (slow.sum / slow.n > 42 && step < RATIO.length - 1) { step++; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, RATIO[step])); }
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
  fast.info = () => ({ teile: merged.length, ersetzt: nodes.filter(x => x.mesh).length, stufe: step });
})();
