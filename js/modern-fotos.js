// Fertig bearbeitete Astrofotos: Sammlung in der Astro-Zentrale, am echten Platz im Sternenhimmel und als Galerie auf dem Sperrbildschirm.
// Gespeichert werden sie im Astro-Sammler. umbrel/astro/foto.py lädt vom PC hoch und misst mit ASTAP den genauen Platz am Himmel aus.
(() => {
  const cfg = window.HOMEPLAN_LOCAL?.astro || {};
  const S = window.HomePlanStars;
  if (document.documentElement.dataset.ui !== 'neu' || !cfg.sammler || !S) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const base = location.protocol === 'https:' ? `${location.origin}/astro` : String(cfg.sammler).replace(/\/+$/, '');
  const url = (f, small) => `${base}/foto/${f.id}${small ? '/klein' : ''}`;
  const post = async (path, body, type = 'application/json') => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'X-HomePlan': '1', 'Content-Type': type }, body, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  // So weit weg sind die bekannten Ziele, in Lichtjahren (gerundet)
  const FAR = { M42: 1350, 'IC 434': 1300, 'NGC 2244': 5000, 'NGC 2264': 2600, 'NGC 2174': 6400, 'IC 443': 5000, 'IC 405': 1500, M1: 6500, 'IC 1805': 7500, 'IC 1848': 7500, 'NGC 1499': 1000, 'NGC 281': 9200, 'NGC 7635': 7100, 'NGC 7380': 8000, 'IC 1396': 2400, 'NGC 7000': 2600, 'IC 5070': 2600, 'NGC 6992': 2400, 'NGC 6888': 5000, M27: 1360, M16: 5700, M17: 5500, M8: 4100, M31: 2.5e6, M33: 2.7e6, M81: 12e6, M101: 21e6, M51: 28e6, M66: 35e6, M86: 52e6, M45: 440, 'NGC 6960': 2400, 'NGC 2024': 1300, M78: 1350, 'NGC 1977': 1500, 'NGC 7822': 3000, 'NGC 7023': 1300, 'IC 5146': 2500, 'Sh2-155': 2400, M20: 4100, 'NGC 7293': 650, M106: 24e6, M104: 30e6, M3: 34000, M5: 25000, M15: 34000, 'NGC 869': 7500, M13: 23000, M44: 580 };
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
  const target = f => {
    const n = norm(f.name);
    const named = S.targets.find(o => n.includes(norm(o.name)) || new RegExp(`(^|[^0-9a-z])${o.id.toLowerCase().replace(' ', '\\s*')}([^0-9]|$)`).test(String(f.name).toLowerCase()));
    return named || (f.ra === null ? null : S.nearest({ ra: f.ra, dec: f.dec }));
  };
  const far = f => {
    const ly = FAR[target(f)?.id];
    if (!ly) return '';
    const v = ly >= 1e6 ? `${(ly / 1e6).toLocaleString(en ? 'en-GB' : 'de-DE')} ${t('Millionen', 'million')}` : ly.toLocaleString(en ? 'en-GB' : 'de-DE');
    return t(`Das Licht war rund ${v} Jahre unterwegs`, `The light travelled for about ${v} years`);
  };

  let list = [];
  let asked = false;
  const watchers = new Set();
  const load = async () => {
    const r = await fetch(`${base}/fotos`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('off');
    list = await r.json();
    asked = true;
    S.fotos = list.filter(f => f.ra !== null && f.dec !== null && f.grad).map(f => ({ ...f, src: url(f), klein: url(f, true) }));
    watchers.forEach(w => w());
  };
  const save = async (f, change) => { Object.assign(f, change); await post(`/foto/${f.id}`, JSON.stringify(change)); await load(); };

  // ── Bereich „Deine Fotos“ in der Astro-Zentrale ─────────────────────────
  let host = null;
  let open = null; // Foto, das gerade bearbeitet wird
  let busy = '';
  let sure = false;
  const draw = () => {
    if (!host?.isConnected) return;
    host.innerHTML = `<h3>${t('Deine fertigen Fotos', 'Your finished photos')}<small>${t('hängen am echten Platz im Sternenhimmel und laufen als Galerie auf dem Sperrbildschirm', 'hang at their real place in the sky and run as a gallery on the lock screen')}</small></h3>
      <div class="fo-grid">${list.map(f => `<button type="button" data-foto="${f.id}" aria-expanded="${open?.id === f.id}"><img alt="" loading="lazy" src="${url(f, true)}"><span>${esc(f.name)}</span></button>`).join('')}${asked ? '' : '<span class="sk" aria-hidden="true"></span>'.repeat(3)}
        <label class="fo-add"><input type="file" accept="image/jpeg,image/png,image/webp" multiple><b>${busy || t('Foto hinzufügen', 'Add photo')}</b><small>${t('JPG oder PNG', 'JPG or PNG')}</small></label></div>
      ${open ? `<form class="fo-edit"><label>${t('Name', 'Name')}<input name="name" maxlength="120" value="${esc(open.name)}"></label><label>${t('Notiz', 'Note')}<input name="info" maxlength="180" value="${esc(open.info)}" placeholder="${t('zum Beispiel 6 Stunden belichtet', 'for example 6 hours of exposure')}"></label>
        <div class="fo-acts"><button type="submit" class="is-main">${t('Speichern', 'Save')}</button>${open.ra !== null && open.grad ? `<button type="button" data-fo="sky">${t('Im Himmel zeigen', 'Show in sky')}</button>` : ''}<button type="button" data-fo="big">${t('Groß ansehen', 'View large')}</button><button type="button" data-fo="del">${sure ? t('Wirklich löschen?', 'Really delete?') : t('Löschen', 'Delete')}</button></div>
        ${open.ra === null ? `<p>${t('Dieses Foto hat noch keinen Platz am Himmel. Schreib das Ziel in den Namen, zum Beispiel M 42, und speichere.', 'This photo has no place in the sky yet. Put the target into the name, for example M 42, and save.')}</p>` : ''}</form>` : ''}`;
  };
  const shrink = (bmp, size, q) => {
    const k = Math.min(1, size / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((ok, bad) => c.toBlob(b => (b ? ok({ b, w: c.width, h: c.height }) : bad(new Error('Bild'))), 'image/jpeg', q));
  };
  const guess = f => { // ohne gemessenen Platz: Mitte des Ziels und das Bildfeld der eigenen Kamera
    const o = target({ ...f, ra: null });
    const w = S.field()?.[0];
    return o && w ? { ra: o.ra, dec: o.dec, grad: w, dreh: 0, spiegel: 0 } : {};
  };
  const add = async files => {
    const l = [...files];
    let bad = 0;
    for (const [i, file] of l.entries()) {
      busy = l.length > 1 ? `${t('Lädt', 'Uploading')} ${i + 1}/${l.length}` : t('Lädt…', 'Uploading…');
      draw();
      try {
        const bmp = await createImageBitmap(file);
        const big = await shrink(bmp, 2800, 0.9);
        const small = await shrink(bmp, 560, 0.84);
        bmp.close();
        const name = file.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').trim() || 'Foto';
        const { id } = await post(`/foto?${new URLSearchParams({ name, b: big.w, h: big.h, ...guess({ name }) })}`, big.b, 'image/jpeg');
        await post(`/foto/${id}/klein`, small.b, 'image/jpeg');
        await load();
        open = list.find(f => f.id === id) || null;
      } catch { bad++; }
    }
    busy = '';
    if (bad) window.showToast?.(t('Ein Foto konnte nicht geladen werden. Geht es als JPG?', 'A photo could not be uploaded. Try JPG.'));
    draw();
  };
  const large = f => {
    const d = document.createElement('dialog');
    d.className = 'nn-big';
    d.innerHTML = `<img alt="${esc(f.name)}" src="${url(f)}"><p>${esc([f.name, f.info, far(f)].filter(Boolean).join(', '))}</p><button type="button">${t('Schließen', 'Close')}</button>`;
    d.addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
  };
  const mount = el => {
    host = el;
    open = null;
    sure = false;
    draw();
    load().catch(() => { asked = true; draw(); });
    el.addEventListener('change', e => { if (e.target.type === 'file' && e.target.files.length) add(e.target.files); });
    el.addEventListener('submit', async e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      const f = open;
      try { await save(f, { ...d, ...(f.ra === null ? guess(d) : {}) }); open = null; window.showToast?.(t('Gespeichert', 'Saved')); } catch { window.showToast?.(t('Speichern ging nicht', 'Could not save')); }
      draw();
    });
    el.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.foto) { const f = list.find(x => x.id === Number(b.dataset.foto)); open = open?.id === f.id ? null : f; sure = false; draw(); const box = el.closest('dialog'); const ed = el.querySelector('.fo-edit'); if (box && ed) box.scrollTop += Math.max(0, ed.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 20); return; }
      const what = b.dataset.fo;
      if (what === 'big') large(open);
      if (what === 'sky') { const f = open; el.closest('dialog')?.close(); await S.enter(); S.showFoto(f.id); }
      if (what === 'del') {
        if (!sure) { sure = true; draw(); return; }
        try { await post(`/foto/${open.id}/weg`, '{}'); open = null; await load(); } catch { window.showToast?.(t('Löschen ging nicht', 'Could not delete')); }
        sure = false;
        draw();
      }
    });
  };
  watchers.add(draw);

  // ── Im Himmel ausrichten: für Fotos, deren Platz nur geschätzt ist ──────
  const adjust = (box, o) => {
    const f = list.find(x => x.id === o.id);
    if (!f) return;
    const step = (k, name, min, max, st, v) => `<label>${name}<input type="range" data-k="${k}" min="${min}" max="${max}" step="${st}" value="${v}"></label>`;
    box.innerHTML = `${step('dreh', t('Drehen', 'Rotate'), 0, 360, 0.5, f.dreh || 0)}${step('grad', t('Größe', 'Size'), 0.2, Math.max(6, f.grad * 2), 0.01, f.grad)}${step('dx', t('Rechts', 'Right'), -1.5, 1.5, 0.01, 0)}${step('dy', t('Hoch', 'Up'), -1.5, 1.5, 0.01, 0)}
      <div><button type="button" data-k="spiegel" aria-pressed="${Boolean(f.spiegel)}">${t('Spiegeln', 'Mirror')}</button><button type="button" data-k="ok" class="is-main">${t('Speichern', 'Save')}</button></div>`;
    const from = { ra: f.ra, dec: f.dec };
    const now = { dreh: f.dreh || 0, grad: f.grad, spiegel: f.spiegel ? 1 : 0, ...from };
    const show = () => S.moveFoto(f.id, now);
    box.oninput = e => {
      const k = e.target.dataset.k;
      if (k === 'dreh' || k === 'grad') now[k] = Number(e.target.value);
      else { const v = s => Number(box.querySelector(`[data-k="${s}"]`).value); now.dec = Math.max(-89, Math.min(89, from.dec + v('dy'))); now.ra = (from.ra - v('dx') / Math.cos(from.dec * Math.PI / 180) + 360) % 360; }
      show();
    };
    box.onclick = async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.k === 'spiegel') { now.spiegel = 1 - now.spiegel; b.setAttribute('aria-pressed', String(Boolean(now.spiegel))); show(); return; }
      try { await save(f, { ...now, dreh: now.dreh % 360 }); box.replaceChildren(); window.showToast?.(t('Gespeichert', 'Saved')); } catch { window.showToast?.(t('Speichern ging nicht', 'Could not save')); }
    };
  };

  // ── Galerie auf dem Sperrbildschirm ─────────────────────────────────────
  const root = document.querySelector('.dash-saver');
  const KEY = 'hp_fotos_lock';
  let on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch { /* dann an */ }
  if (root) {
    const wall = document.createElement('div');
    wall.className = 'lk-foto';
    wall.setAttribute('aria-hidden', 'true');
    root.prepend(wall);
    const cap = document.createElement('div');
    cap.className = 'lk-cap';
    root.append(cap);
    let at = Math.floor(Math.random() * 1000);
    let turn = 0;
    let mine = 0;
    const clear = () => { root.classList.remove('has-foto'); wall.replaceChildren(); cap.replaceChildren(); };
    const next = async () => {
      if (root.hidden || document.hidden || root.classList.contains('is-night')) return;
      // Das Modellhaus füllt den Sperrbildschirm selbst: dann weder Foto noch Beschriftung
      if (!on || !list.length || window.HomePlanModel?.wanted?.()) { clear(); return; }
      const f = list[at++ % list.length];
      if (wall.lastChild?.dataset?.id === String(f.id)) return; // nur ein Foto da: es bleibt stehen
      const run = ++mine;
      const img = new Image();
      img.alt = '';
      img.dataset.id = f.id;
      img.src = url(f);
      try { await img.decode(); } catch { return; }
      if (run !== mine || root.hidden) return;
      wall.append(img);
      const old = [...wall.children].slice(0, -1);
      requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('is-on')));
      setTimeout(() => old.forEach(o => o.remove()), 2600);
      cap.innerHTML = `<b>${esc(f.name)}</b><span>${esc([f.info, far(f)].filter(Boolean).join('. '))}</span>`;
      root.classList.add('has-foto');
    };
    const sync = async () => {
      clearInterval(turn);
      mine++;
      if (root.hidden) { clear(); return; }
      if (!on) return;
      next();
      turn = setInterval(next, 45000);
      const had = list.length;
      try { await load(); if (!had) next(); } catch { /* Sammler aus: Sperrbildschirm wie sonst */ }
    };
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['hidden'] });
    sync();

    const after = document.querySelector('#mz-cfg-panel-optik .n-starcfg') || document.querySelector('#mz-cfg-panel-optik > .section');
    after?.insertAdjacentHTML('beforeend', `<label class="nw-row"><span><b>${t('Astrofotos auf dem Sperrbildschirm', 'Astro photos on the lock screen')}</b><small>${t('Deine fertigen Fotos laufen als Galerie, auch am Wandtablet', 'Your finished photos run as a gallery, also on the wall tablet')}</small></span><input type="checkbox" role="switch" data-fotos${on ? ' checked' : ''}></label>`);
    after?.addEventListener('change', e => {
      if (!e.target.matches('[data-fotos]')) return;
      on = e.target.checked;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* gilt bis zum Neuladen */ }
      sync();
    });
  }
  setTimeout(() => load().catch(() => {}), 5000);
  window.HomePlanFotos = { mount, adjust, load, large: id => { const f = list.find(x => x.id === id); if (f) large(f); }, far, get list() { return list; } };
})();
