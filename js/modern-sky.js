// Himmel über dem 3D-Haus: echter Sonnenstand, Sonnenflecken durch die Fenster, Regen, Schnee, Wolken, Sterne, Gewitter.
// js/smart-enhancements.js ruft hier apply() und tick() auf. Die Zeitreise (js/modern-time.js) stellt über HomePlanSky.time die Uhr zurück.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const RAD = Math.PI / 180;
  const num = v => { const n = parseFloat(v ?? ''); return Number.isFinite(n) ? n : null; };
  const ls = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const coords = () => {
    const s = window._serverCfgCache?.settings || {};
    for (const [a, b] of [[ls('mz_wx_lat'), ls('mz_wx_lon')], [s.weatherLat, s.weatherLon]]) if (num(a) !== null && num(b) !== null) return { lat: num(a), lon: num(b) };
    return window.HOMEPLAN_LOCAL?.weatherCoords || { lat: 51.16, lon: 10.45 };
  };
  const sky = {
    time: null,
    north: num(ls('hp_3d_north')) ?? 0,
    now: () => sky.time ?? Date.now(),
    coords
  };

  // Sonnenstand: Höhe und Richtung (0 = Süden, positiv = Westen), beides im Bogenmaß
  sky.sun = T => {
    const { lat, lon } = coords();
    const d = T / 86400000 - 10957.5;
    const M = (357.5291 + 0.98560028 * d) * RAD;
    const L = M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M) + 102.9372 + 180) * RAD;
    const e = 23.4397 * RAD;
    const dec = Math.asin(Math.sin(e) * Math.sin(L));
    const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
    const H = (280.16 + 360.9856235 * d + lon) * RAD - ra;
    const p = lat * RAD;
    return {
      alt: Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)),
      az: Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(dec) * Math.cos(p))
    };
  };

  // ── Wetter: Stundenwerte der letzten 7 Tage, dazu Regen in 15-Minuten-Schritten ──
  let wx = null;
  let wxAt = 0;
  let wxJob = null;
  sky.weather = () => {
    if (wx && Date.now() - wxAt < 900000) return Promise.resolve(wx);
    return (wxJob ||= (async () => {
      const { lat, lon } = coords();
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=weather_code,temperature_2m,cloud_cover,precipitation,dew_point_2m,wind_gusts_10m&minutely_15=precipitation&past_days=7&forecast_days=4&timeformat=unixtime`);
      if (!r.ok) throw new Error('Wetter');
      const d = await r.json();
      wx = { h: d.hourly, m: d.minutely_15 };
      wxAt = Date.now();
      return wx;
    })().finally(() => { wxJob = null; }));
  };
  sky.at = T => {
    const h = wx?.h;
    if (!h) return null;
    const i = Math.round((T / 1000 - h.time[0]) / 3600);
    return i < 0 || i >= h.time.length || h.weather_code[i] === null ? null : { code: h.weather_code[i], temp: h.temperature_2m[i], cloud: h.cloud_cover[i] ?? 0, rain: h.precipitation[i] ?? 0, dew: h.dew_point_2m?.[i] ?? null, gust: h.wind_gusts_10m?.[i] ?? null };
  };
  sky.kind = code => {
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code === 45 || code === 48) return 'fog';
    return code === 2 || code === 3 ? 'cloudy' : 'clear';
  };
  sky.weather().catch(() => {});

  // ── Himmel hinter dem Haus ──────────────────────────────────────────────
  let el = null;
  const mix = (a, b, f) => a.map((v, i) => Math.round(v + (b[i] - v) * f));
  // Sonnenhöhe in Grad → Farbe oben, Mitte, Horizont
  const STOPS = [
    [-14, [4, 7, 20], [8, 13, 34], [14, 20, 46]],
    [-6, [11, 17, 48], [35, 34, 84], [86, 58, 104]],
    [0, [30, 42, 92], [120, 78, 120], [226, 124, 88]],
    [8, [42, 82, 144], [96, 132, 178], [208, 172, 140]],
    [25, [38, 98, 172], [74, 142, 204], [142, 188, 222]]
  ];
  const colors = deg => {
    if (deg <= STOPS[0][0]) return STOPS[0].slice(1);
    for (let i = 1; i < STOPS.length; i++) if (deg <= STOPS[i][0]) {
      const f = (deg - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0]);
      return [1, 2, 3].map(k => mix(STOPS[i - 1][k], STOPS[i][k], f));
    }
    return STOPS.at(-1).slice(1);
  };
  const paintSky = (deg, kind, cloud, code) => {
    const box = document.getElementById('canvas-container');
    if (!box) return;
    if (!el || !el.isConnected) {
      el = document.createElement('div');
      el.className = 'n3-sky';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i class="sk-stars"></i><i class="sk-clouds"></i><i class="sk-ground"></i><i class="sk-flash"></i>';
      const back = document.getElementById('ambient-backdrop');
      if (back) back.after(el); else box.prepend(el);
    }
    const grey = [92, 104, 122].map(v => v * Math.max(0.16, Math.min(1, (deg + 10) / 30)));
    const g = kind === 'clear' ? cloud * 0.35 : kind === 'cloudy' ? 0.55 : 0.8;
    const raw = colors(deg).map(x => mix(x, grey, g));
    const c = raw.map(x => `rgb(${x.join(' ')})`);
    // Boden: dunkel, nur leicht in der Farbe des Himmels, unter dem Haus etwas heller
    const night = [10, 15, 31];
    const snow = kind === 'snow' ? 0.14 : 0;
    el.style.setProperty('--gr1', `rgb(${mix(raw[1], night, 0.66 - snow).join(' ')})`);
    el.style.setProperty('--gr2', `rgb(${mix(raw[1], night, 0.88 - snow).join(' ')})`);
    el.style.setProperty('--sk1', c[0]);
    el.style.setProperty('--sk2', c[1]);
    el.style.setProperty('--sk3', c[2]);
    el.style.setProperty('--stars', String(Math.max(0, Math.min(1, (-deg - 3) / 8)) * (1 - g)));
    el.style.setProperty('--clouds', String(kind === 'clear' ? cloud * 0.5 : 0.85));
    el.classList.toggle('is-storm', code >= 95);
  };

  // ── Sonnenlicht durch die Fenster ───────────────────────────────────────
  // Jedes Fenster wirft einen Lichtfleck auf den Boden und einen schwachen Strahl dorthin. Länge und Richtung folgen der Sonne.
  let rays = [];
  const LOW = 0.6;
  const HIGH = 1.64;
  const inward = ws => {
    const n = [-Math.sin(ws.angle), Math.cos(ws.angle)];
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 3);
    ray.layers.enableAll(); // auch zusammengefasste Teile treffen (js/modern-fast.js)
    ray.camera = camera;
    const floor = s => {
      ray.ray.origin.set(ws.cx + n[0] * s * 0.7, 2.6, ws.cz + n[1] * s * 0.7);
      return ray.intersectObject(houseRoot, true).some(h => h.object.visible && h.point.y > -0.1);
    };
    const a = floor(1);
    const b = floor(-1);
    if (a !== b) return a ? n : [-n[0], -n[1]];
    const all = window.windowShutters;
    const mx = all.reduce((s, w) => s + w.cx, 0) / all.length;
    const mz = all.reduce((s, w) => s + w.cz, 0) / all.length;
    return (mx - ws.cx) * n[0] + (mz - ws.cz) * n[1] >= 0 ? n : [-n[0], -n[1]];
  };
  const quad = (opacity, count) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    m.frustumCulled = false;
    m.raycast = () => {};
    houseRoot.add(m);
    return m;
  };
  const buildRays = () => {
    rays.forEach(r => [r.patch, r.shaft].forEach(m => { m.parent?.remove(m); m.geometry.dispose(); m.material.dispose(); }));
    rays = (window.windowShutters || []).map(ws => {
      const patch = quad(0.3, 4);
      patch.geometry.setIndex([0, 1, 2, 0, 2, 3]);
      const shaft = quad(0.05, 8);
      shaft.geometry.setIndex([0, 1, 5, 0, 5, 4, 3, 2, 6, 3, 6, 7, 0, 3, 7, 0, 7, 4, 1, 2, 6, 1, 6, 5]);
      return { ws, n: inward(ws), patch, shaft };
    });
  };
  const paintRays = (dir, power, warm) => {
    const flat = Math.hypot(dir[0], dir[2]) || 1;
    const run = Math.min(1.7, flat / Math.max(0.05, dir[1])); // so weit wandert der Lichtfleck je Meter Höhe
    const h = [-dir[0] / flat, -dir[2] / flat];
    rays.forEach(({ ws, n, patch, shaft }) => {
      const facing = h[0] * n[0] + h[1] * n[1];
      const open = Math.max(0, Math.min(1, ws.position));
      const p = power * Math.min(1, Math.max(0, facing) * 1.8) * (open > 0.03 ? 1 : 0);
      patch.visible = shaft.visible = p > 0.02;
      if (!patch.visible) return;
      const low = HIGH - (HIGH - LOW) * open; // Rollladen kommt von oben, offen bleibt der untere Teil
      const top = LOW + (HIGH - low);
      const ux = Math.cos(ws.angle) * ws.len * 0.44;
      const uz = Math.sin(ws.angle) * ws.len * 0.44;
      const pt = (s, y) => [ws.cx + ux * s + h[0] * run * y, ws.cz + uz * s + h[1] * run * y];
      const F = [pt(-1, LOW), pt(1, LOW), pt(1, top), pt(-1, top)];
      const W = [[-1, LOW], [1, LOW], [1, top], [-1, top]];
      const a = patch.geometry.attributes.position;
      const b = shaft.geometry.attributes.position;
      F.forEach(([x, z], i) => {
        a.setXYZ(i, x, 0.022, z);
        b.setXYZ(i, ws.cx + ux * W[i][0], W[i][1], ws.cz + uz * W[i][0]);
        b.setXYZ(i + 4, x, 0.024, z);
      });
      a.needsUpdate = b.needsUpdate = true;
      patch.material.color.setHex(warm);
      shaft.material.color.setHex(warm);
      patch.material.opacity = 0.5 * p;
      shaft.material.opacity = 0.09 * p;
    });
  };

  // ── Regen und Schnee: fällt rund ums Haus, im Haus bleibt es trocken ────
  const DROPS = 420;
  let fall = null;
  let area = null;
  const buildFall = () => {
    area = new THREE.Box3();
    (window.windowShutters || []).forEach(w => area.expandByPoint(new THREE.Vector3(w.cx, 0, w.cz)));
    if (area.isEmpty()) area.set(new THREE.Vector3(-3, 0, -5), new THREE.Vector3(6.5, 0, 7));
    area.expandByVector(new THREE.Vector3(0.25, 0, 0.25));
    if (fall) return;
    const seeds = Array.from({ length: DROPS }, () => ({ x: 0, y: Math.random() * 7, z: 0, s: 0.75 + Math.random() * 0.5, p: Math.random() * 6.28 }));
    const rain = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3)), new THREE.LineBasicMaterial({ color: 0xa5d8ff, transparent: true, opacity: 0.42, depthWrite: false }));
    const snow = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 3), 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.085, transparent: true, opacity: 0.85, depthWrite: false }));
    [rain, snow].forEach(m => { m.frustumCulled = false; m.visible = false; m.raycast = () => {}; scene.add(m); });
    fall = { seeds, rain, snow };
    seeds.forEach(place);
  };
  function place(s) {
    const w = area.max.x - area.min.x + 7;
    const d = area.max.z - area.min.z + 7;
    do {
      s.x = area.min.x - 3.5 + Math.random() * w;
      s.z = area.min.z - 3.5 + Math.random() * d;
    } while (s.x > area.min.x && s.x < area.max.x && s.z > area.min.z && s.z < area.max.z);
  }

  let kind = 'clear';
  let key = '';
  let houseKey = null;
  let drawn = 0;
  // mode kommt vom Wetterknopf im 3D-Haus: auto, rain, snow, off
  sky.apply = (mode, heat, force) => {
    if (typeof dirLight === 'undefined') return 0;
    if (sky.astro) mode = 'off'; // Sternansicht: freier Himmel, auch wenn es regnet
    if (houseKey !== window.windowShutters || rays.length !== (window.windowShutters || []).length || rays.some((r, i) => r.ws !== window.windowShutters[i])) {
      houseKey = window.windowShutters;
      buildRays();
      buildFall();
      force = true;
    }
    const T = sky.now();
    const past = sky.time !== null;
    const live = window.MZ_DASH?.state?.weather;
    const w = sky.at(T);
    const code = past || typeof live?.code !== 'number' ? w?.code : live.code;
    kind = mode === 'off' ? 'off' : mode === 'rain' || mode === 'snow' ? mode : typeof code === 'number' ? sky.kind(code) : 'clear';
    const cloud = (w?.cloud ?? 0) / 100;
    const box = document.getElementById('canvas-container');
    if (box && box.dataset.weather !== kind) box.dataset.weather = kind;

    // Nebel nie ganz entfernen, nur auf 0 stellen: An/Aus würde alle Shader neu bauen
    const fog = { fog: [0x64748b, 0.034], rain: [0x16203a, 0.012], snow: [0x475569, 0.012] }[kind] || [0x0c0f16, 0];
    if (!scene.fog) scene.fog = new THREE.FogExp2(fog[0], fog[1]);
    scene.fog.color.setHex(fog[0]);
    scene.fog.density = fog[1];

    const k = [Math.floor(T / (past ? 60000 : 20000)), kind, code, cloud, sky.north, heat, (window.windowShutters || []).map(s => s.position.toFixed(2)).join()].join('|');
    if (!force && k === key) return;
    // In der Zeitreise ändert sich der Himmel sonst in jedem Bild
    if (!force && past && performance.now() - drawn < 100) return;
    drawn = performance.now();
    key = k;
    const { alt, az } = sky.sun(T);
    const deg = alt / RAD;
    const a = az + sky.north * RAD;
    const dir = [-Math.sin(a) * Math.cos(alt), Math.sin(alt), Math.cos(a) * Math.cos(alt)];
    const day = Math.max(0, Math.min(1, (deg + 1) / 9));
    const dim = { clear: 1 - cloud * 0.35, cloudy: 0.6, fog: 0.45, rain: 0.38, snow: 0.62, off: 1 }[kind];
    const warm = deg < 6 ? 0xff9d5c : deg < 16 ? 0xffcf94 : 0xfff3dc;

    if (day > 0.02) {
      const y = Math.max(dir[1], 0.2);
      dirLight.position.set(1.7 + dir[0] * 15, y * 15, 1 + dir[2] * 15);
      dirLight.color.setHex(kind === 'rain' ? 0xb9d4f2 : warm);
      dirLight.intensity = 0.16 + day * 0.95 * dim;
      ambientLight.color.setHex(deg < 8 ? 0xb8a398 : 0xa9b8ca);
    } else {
      dirLight.position.set(-6, 13, 8);
      dirLight.color.setHex(0x93c5fd);
      dirLight.intensity = 0.2;
      ambientLight.color.setHex(0x64748b);
    }
    dirLight.target.position.set(1.7, 0, 1);
    dirLight.target.updateMatrixWorld();

    paintSky(deg, kind === 'off' ? 'clear' : kind, kind === 'off' ? 0 : cloud, kind === 'off' ? 0 : code);
    paintRays(dir, heat ? 0 : Math.min(1, day * 1.6) * (kind === 'clear' || kind === 'off' ? dim : dim * 0.35), warm);
  };

  // ── Eigene Ebene für Regen und Schnee ──
  // Sonst müsste für jeden Tropfen das ganze Haus neu gezeichnet werden. Hier sind es nur die Tropfen, dazu unsichtbar die Wände und
  // Rollläden, damit nichts durch das Haus hindurch fällt. Im Rundgang, in der Sternansicht und im Modellhaus fällt es weiter im Haus-Bild.
  let veil = null; // false = geht auf diesem Gerät nicht
  const wet = () => kind === 'rain' || kind === 'snow';
  const apart = () => Boolean(veil !== false && window.HomePlanFast?.on && fall && wet() && !(typeof fpvMode !== 'undefined' && fpvMode) && !window.HomePlanStars?.on && !window.HomePlanModel?.on);
  const makeVeil = () => {
    try {
      const r = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      r.toneMapping = renderer.toneMapping;
      r.toneMappingExposure = renderer.toneMappingExposure;
      r.domElement.className = 'n-fall';
      r.domElement.setAttribute('aria-hidden', 'true');
      // Nimmt der Browser den Zeichenbereich weg, fällt der Regen wieder im Haus-Bild
      r.domElement.addEventListener('webglcontextlost', () => { r.domElement.remove(); veil = false; });
      renderer.domElement.after(r.domElement);
      const s = new THREE.Scene();
      const rain = new THREE.LineSegments(fall.rain.geometry, fall.rain.material.clone());
      const snow = new THREE.Points(fall.snow.geometry, fall.snow.material.clone());
      const solid = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
      const walls = new THREE.Group();
      walls.renderOrder = -1;
      s.add(walls, rain, snow);
      [rain, snow].forEach(m => { m.frustumCulled = false; });
      veil = { r, s, rain, snow, solid, walls, sig: '', last: 0 };
    } catch (e) {
      console.warn('Eigene Ebene für Regen geht nicht', e);
      veil = false;
    }
  };
  const fitVeil = () => {
    const size = renderer.getSize(new THREE.Vector2());
    const own = veil.r.getSize(new THREE.Vector2());
    if (veil.r.getPixelRatio() !== renderer.getPixelRatio()) veil.r.setPixelRatio(renderer.getPixelRatio());
    if (!own.equals(size)) veil.r.setSize(size.x, size.y, false);
    const sig = `${wallMeshes.length}|${wallMeshes[0]?.uuid}|${wallMeshes[0]?.scale.y}|${window.windowShutters?.length}`;
    if (sig === veil.sig) return;
    veil.sig = sig;
    veil.walls.clear();
    const add = o => {
      const m = new THREE.Mesh(o.geometry, veil.solid);
      m.matrixAutoUpdate = false;
      o.updateWorldMatrix(true, false);
      m.matrix = o.matrixWorld; // wandert mit, wenn der Rollladen fährt
      veil.walls.add(m);
    };
    wallMeshes.forEach(g => g.traverse(o => { if (o.isMesh && o.castShadow) add(o); }));
    (window.windowShutters || []).forEach(w => add(w.curtain));
  };
  sky.nextDrop = () => (apart() && veil?.last ? veil.last + (window.HomePlanLite?.on ? 62 : 31) : Infinity);
  // Ruft die Bildschleife bei jedem Durchlauf auf. with3d: Das Haus wurde gerade neu gezeichnet, also muss der Regen mit
  sky.drizzle = (now, with3d) => {
    if (!apart() || !window.HomePlanFast.shown()) {
      if (veil && veil.last && !apart()) { veil.last = 0; veil.r.domElement.hidden = true; }
      return;
    }
    if (!veil) makeVeil();
    if (!veil || (!with3d && now - veil.last < (window.HomePlanLite?.on ? 58 : 28))) return;
    move(veil.last ? Math.min(0.1, (now - veil.last) / 1000) : 0.016);
    veil.last = now;
    veil.r.domElement.hidden = false;
    fitVeil();
    veil.rain.visible = kind === 'rain';
    veil.snow.visible = kind === 'snow';
    veil.s.fog = scene.fog;
    veil.r.render(veil.s, camera);
  };

  sky.tick = dt => {
    window.HomePlanGlow?.tick(dt);
    if (!fall) return;
    const here = wet() && !apart();
    fall.rain.visible = here && kind === 'rain';
    fall.snow.visible = here && kind === 'snow';
    if (here) move(dt);
  };
  const move = dt => {
    const rain = kind === 'rain';
    const p = (rain ? fall.rain : fall.snow).geometry.attributes.position;
    const a = p.array;
    fall.seeds.forEach((s, i) => {
      s.y -= dt * s.s * (rain ? 9 : 1);
      if (s.y < 0) { s.y = 6.5 + Math.random(); place(s); }
      if (rain) {
        const o = i * 6;
        a[o] = s.x; a[o + 1] = s.y; a[o + 2] = s.z;
        a[o + 3] = s.x + 0.03; a[o + 4] = s.y + 0.3 * s.s; a[o + 5] = s.z;
      } else {
        const o = i * 3;
        a[o] = s.x + Math.sin(s.y * 1.6 + s.p) * 0.22; a[o + 1] = s.y; a[o + 2] = s.z + Math.cos(s.y * 1.3 + s.p) * 0.18;
      }
    });
    p.needsUpdate = true;
  };
  sky.falling = () => wet() && !apart();
  window.HomePlanSky = sky;

  // ── Einstellungen → Allgemein: Ausrichtung des Hauses ───────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-wall') || document.querySelector('#mz-cfg-panel-optik > .section');
  if (!after) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const names = en ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] : ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  const box = document.createElement('div');
  box.className = 'section n-wall n-north';
  box.innerHTML = `<div class="section-title"><span>${t('Sonne im 3D-Haus', 'Sun in the 3D house')}</span></div>
    <label class="nw-row"><span><b>${t('Oben im Grundriss liegt', 'Top of the floor plan faces')}</b><small>${t('Damit die Sonne durch die richtigen Fenster scheint', 'So the sun shines through the right windows')}</small></span>
    <select>${names.map((n, i) => `<option value="${i * 45}">${n}</option>`).join('')}</select></label>`;
  const sel = box.querySelector('select');
  sel.value = String(((-sky.north % 360) + 360) % 360);
  sel.addEventListener('change', () => {
    sky.north = -Number(sel.value);
    try { localStorage.setItem('hp_3d_north', String(sky.north)); } catch {}
  });
  after.after(box);
})();
