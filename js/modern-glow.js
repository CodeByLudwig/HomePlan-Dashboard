// Musik im 3D-Haus: Wo ein Lautsprecher spielt, liegt ein leises Licht in den Farben des Covers auf dem Boden, mit langsamen Wellen.
// Der echte Takt ist nicht bekannt, die Bewegung ist nur Stimmung. Stellt außerdem HomePlanAreas (Bodenflächen der Räume) bereit.
(() => {
  if (document.documentElement.dataset.ui !== 'neu') return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);

  // Bodenflächen je Raum: { room, x, z, w, d }. Aus dem Hausplaner oder der eigenen Wohnung (local/custom.js).
  const rects = () => {
    const c = window.currentHouseConfig;
    if (c?.mode === 'custom' && Array.isArray(c.rooms)) return c.rooms.map(r => ({ room: r.id, x: (r.x1 + r.x2) / 2, z: (r.z1 + r.z2) / 2, w: Math.abs(r.x2 - r.x1), d: Math.abs(r.z2 - r.z1) }));
    return (window.HOMEPLAN_LOCAL?.smartConfig?.heatmapRooms || []).map(r => ({ room: getCurrentFpvRoomId(r.x, r.z) || r.id, x: r.x, z: r.z, w: r.w, d: r.d }));
  };
  const hit = (list, x, z, pad = 0) => list.find(r => Math.abs(x - r.x) <= r.w / 2 + pad && Math.abs(z - r.z) <= r.d / 2 + pad);
  window.HomePlanAreas = { rects, hit };

  let on = localStorage.getItem('hp_glow') !== '0';
  let items = [];
  const colorOf = dev => {
    const im = (dev.images || []).find(i => i.id === 'albumart' || i.type === 'media') || dev.images?.[0];
    const c = dev.capabilitiesObj || {};
    const key = im?.imageObj ? `${im.imageObj.id}:${im.imageObj.lastUpdated || ''}:${c.speaker_track?.value || ''}|${c.speaker_artist?.value || ''}|${c.speaker_album?.value || ''}` : '';
    const rgb = window.MZ_DASH?.state?.artColorCache?.[key];
    return rgb ? rgb.split(',').map(v => Number(v) / 255) : null;
  };
  const make = (id, pos) => {
    const r = hit(rects(), pos[0], pos[2], 0.2) || { x: pos[0], z: pos[2], w: 3, d: 3 };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Vector3(0.55, 0.4, 1) }, t: { value: 0 }, a: { value: 0 }, o: { value: new THREE.Vector2(pos[0], pos[2]) }, m: { value: new THREE.Vector4(r.x, r.z, r.w / 2, r.d / 2) } },
      vertexShader: 'varying vec2 p;void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xz;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `uniform vec3 c;uniform float t,a;uniform vec2 o;uniform vec4 m;varying vec2 p;
        void main(){float d=distance(p,o);float k=exp(-d*.5);
        float w=pow(.5+.5*sin(d*3.2-t*1.1),6.)*smoothstep(.15,.7,d);
        vec2 e=m.zw-abs(p-m.xy);float s=smoothstep(0.,.35,min(e.x,e.y));
        gl_FragColor=vec4(c,a*s*k*(.30+.05*sin(t*.7)+.24*w));}`
    }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(r.x, 0.026, r.z);
    mesh.raycast = () => {};
    houseRoot.add(mesh);
    return { id, mesh, want: 1, house: window.windowShutters };
  };
  const drop = g => { g.mesh.parent?.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.material.dispose(); };

  let clock = 0;
  let next = 0;
  const look = () => {
    const live = window.MZ_DASH?.state?.devices || {};
    const past = window.HomePlanTime?.active();
    const now = !on || past ? [] : Object.entries(deviceMapping).filter(([id, raw]) => {
      const o = deviceObjects[id];
      return o?.data?.type === 'media' && Array.isArray(o.data.pos) && live[parseMappingTarget(raw)?.rawId]?.capabilitiesObj?.speaker_playing?.value === true;
    });
    items.forEach(g => { g.want = 0; });
    now.forEach(([id, raw]) => {
      let g = items.find(x => x.id === id);
      if (g && g.house !== window.windowShutters) { drop(g); items.splice(items.indexOf(g), 1); g = null; }
      if (!g) items.push(g = make(id, deviceObjects[id].data.pos));
      g.want = 1;
      g.rgb = colorOf(live[parseMappingTarget(raw).rawId]) || [0.55, 0.4, 1];
    });
  };
  window.HomePlanGlow = {
    // Läuft in der Bildschleife des 3D-Hauses mit (Aufruf aus js/modern-sky.js)
    tick(dt) {
      clock += dt;
      if (clock > next) { next = clock + 1; look(); }
      items = items.filter(g => {
        const u = g.mesh.material.uniforms;
        u.t.value = clock;
        u.a.value += (g.want - u.a.value) * Math.min(1, dt * 1.2);
        if (g.rgb) { const v = u.c.value; const f = Math.min(1, dt * 1.5); v.set(v.x + (g.rgb[0] - v.x) * f, v.y + (g.rgb[1] - v.y) * f, v.z + (g.rgb[2] - v.z) * f); }
        if (g.want || u.a.value > 0.01) return true;
        drop(g);
        return false;
      });
    },
    items: () => items,
    enabled: () => on,
    set(v) { on = v; next = 0; try { localStorage.setItem('hp_glow', v ? '1' : '0'); } catch {} }
  };

  const after = document.querySelector('#mz-cfg-panel-optik > .n-north');
  if (!after) return;
  after.insertAdjacentHTML('beforeend', `<label class="nw-row"><span><b>${t('Musik im 3D-Haus', 'Music in the 3D house')}</b><small>${t('Leises Licht in den Farben des Covers, wo gerade Musik läuft', 'A soft light in the cover colours where music is playing')}</small></span><input type="checkbox" role="switch"${on ? ' checked' : ''}></label>`);
  after.querySelector('input').addEventListener('change', e => window.HomePlanGlow.set(e.target.checked));
})();
