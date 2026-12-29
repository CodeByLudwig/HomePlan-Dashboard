// Film der Nacht: legt die Aufnahmen einer Nacht nacheinander übereinander. Mit jeder wird das Bild ruhiger, bis der Nebel aus dem Rauschen auftaucht.
// Alles läuft im Browser. Aufruf aus js/modern-astro.js: HomePlanFilm.open({ base, shots, title })
(() => {
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const time = v => (v >= 3600 ? `${(v / 3600).toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('Std.', 'h')}` : `${Math.round(v / 60)} min`);
  const clock = ms => new Date(ms).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const MOST = 90; // so viele Aufnahmen höchstens laden, gleichmäßig über die Nacht verteilt

  // Die hellsten Sterne: Stellen, die deutlich über ihrer Umgebung liegen
  const stars = (d, W, H) => {
    const L = (x, y) => { const i = (y * W + x) * 4; return d[i] + d[i + 1] * 2 + d[i + 2]; };
    const out = [];
    const C = 32;
    for (let cy = 8; cy < H - C; cy += C) for (let cx = 8; cx < W - C; cx += C) {
      let m = -1;
      let sum = 0;
      let bx = 0;
      let by = 0;
      for (let y = cy; y < cy + C; y += 2) for (let x = cx; x < cx + C; x += 2) { const v = L(x, y) + L(x + 1, y) + L(x, y + 1) + L(x + 1, y + 1); sum += v; if (v > m) { m = v; bx = x; by = y; } }
      const over = m - sum / (C * C / 4);
      if (over < 200) continue;
      let sx = 0;
      let sy = 0;
      let sw = 0;
      const floor = m / 4 - over / 8;
      for (let y = by - 4; y <= by + 5; y++) for (let x = bx - 4; x <= bx + 5; x++) { const w = Math.max(0, L(x, y) - floor); sx += x * w; sy += y * w; sw += w; }
      if (sw) out.push([sx / sw, sy / sw, over]);
    }
    return out.sort((a, b) => b[2] - a[2]).slice(0, 70);
  };
  // Versatz zum ersten Bild: Welche Verschiebung bringt die meisten Sterne zur Deckung? Nach dem Meridian steht das Bild kopf.
  const match = (ref, now, W, H) => {
    let best = { n: 0 };
    for (const turn of [false, true]) {
      const l = turn ? now.map(([x, y]) => [W - 1 - x, H - 1 - y]) : now;
      const votes = new Map();
      ref.forEach(a => l.forEach(b => { const k = `${Math.round((a[0] - b[0]) / 5)},${Math.round((a[1] - b[1]) / 5)}`; votes.set(k, (votes.get(k) || 0) + 1); }));
      const [k] = [...votes].sort((a, b) => b[1] - a[1])[0] || [];
      if (!k) continue;
      const [gx, gy] = k.split(',').map(v => v * 5);
      const hit = [];
      ref.forEach(a => l.forEach(b => { const dx = a[0] - b[0]; const dy = a[1] - b[1]; if (Math.abs(dx - gx) < 5 && Math.abs(dy - gy) < 5) hit.push([dx, dy]); }));
      const mid = i => hit.map(h => h[i]).sort((a, b) => a - b)[hit.length >> 1];
      if (hit.length > best.n) best = { n: hit.length, dx: mid(0), dy: mid(1), turn };
    }
    return best.n >= Math.max(6, Math.min(ref.length, now.length) * 0.22) ? best : null;
  };

  async function open({ base, shots, title }) {
    const targets = [...new Set(shots.map(s => s.ziel || ''))].map(n => ({ n, l: shots.filter(s => (s.ziel || '') === n) })).filter(x => x.l.length > 4).sort((a, b) => b.l.length - a.l.length);
    if (!targets.length) return;
    let now = targets[0];
    let run = 0;
    let file = null;
    const dlg = document.createElement('dialog');
    dlg.className = 'fi';
    dlg.setAttribute('aria-label', t('Film der Nacht', 'Film of the night'));
    dlg.innerHTML = `<div class="fi-stage"><canvas width="1280" height="854"></canvas><div class="fi-load" role="status"></div></div>
      <div class="fi-bar">${targets.length > 1 ? `<div class="fi-pick" role="group" aria-label="${t('Ziel', 'Target')}">${targets.map((x, i) => `<button type="button" data-i="${i}" aria-pressed="${!i}">${esc(x.n || t('Ohne Ziel', 'No target'))}</button>`).join('')}</div>` : ''}<button type="button" data-fi="again" disabled>${t('Nochmal', 'Again')}</button><button type="button" data-fi="save" disabled>${t('Film speichern', 'Save film')}</button><button type="button" data-fi="close" class="is-main">${t('Fertig', 'Done')}</button></div>`;
    const cv = dlg.querySelector('canvas');
    const note = dlg.querySelector('.fi-load');
    const act = n => dlg.querySelector(`[data-fi="${n}"]`);
    const say = s => { note.textContent = s; note.hidden = !s; };

    const play = async () => {
      const mine = ++run;
      const alive = () => mine === run && dlg.isConnected;
      file = null;
      act('again').disabled = act('save').disabled = true;
      const all = now.l;
      const pick = all.length <= MOST ? all.map((s, i) => [s, i]) : Array.from({ length: MOST }, (_, i) => { const k = Math.round(i * (all.length - 1) / (MOST - 1)); return [all[k], k]; });
      // Erst alles holen, dann läuft der Film ohne Ruckeln
      const blobs = new Array(pick.length);
      let done = 0;
      let next = 0;
      say(t('Lade die Aufnahmen…', 'Loading frames…'));
      await Promise.all(Array.from({ length: 5 }, async () => {
        while (next < pick.length && alive()) {
          const i = next++;
          try { const r = await fetch(`${base}/bild/${pick[i][0].id}?film`, { signal: AbortSignal.timeout(20000) }); if (r.ok) blobs[i] = await r.blob(); } catch { /* fehlt eben eins */ }
          if (alive()) say(`${t('Lade Aufnahme', 'Loading frame')} ${++done} ${t('von', 'of')} ${pick.length}`);
        }
      }));
      if (!alive()) return;
      const first = blobs.findIndex(Boolean);
      if (first < 0) { say(t('Die Aufnahmen lassen sich gerade nicht laden.', 'The frames cannot be loaded right now.')); act('again').disabled = false; return; }
      say('');
      const probe = await createImageBitmap(blobs[first]);
      const W = Math.min(1280, probe.width) & ~1;
      const H = Math.round(W * probe.height / probe.width) & ~1;
      probe.close();
      cv.width = W;
      cv.height = H;
      const g = cv.getContext('2d');
      const work = document.createElement('canvas');
      work.width = W;
      work.height = H;
      const wg = work.getContext('2d', { willReadFrequently: true });
      const sum = new Float32Array(W * H * 3);
      const cnt = new Uint16Array(W * H);
      const out = g.createImageData(W, H);
      out.data.fill(255);
      let ref = null;
      let used = 0;
      let skipped = 0;
      let dark = null;

      let rec = null;
      const parts = [];
      const kind = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm'].find(k => window.MediaRecorder?.isTypeSupported?.(k));
      const step = Math.max(110, Math.min(420, 14000 / pick.length));
      for (let i = 0; i < pick.length && alive(); i++) {
        if (!blobs[i]) continue;
        const began = performance.now();
        const [shot, nr] = pick[i];
        const bmp = await createImageBitmap(blobs[i], { resizeWidth: W, resizeHeight: H, resizeQuality: 'medium' });
        wg.setTransform(1, 0, 0, 1, 0, 0);
        wg.clearRect(0, 0, W, H);
        wg.drawImage(bmp, 0, 0);
        let px = wg.getImageData(0, 0, W, H).data;
        const st = stars(px, W, H);
        let fit = { dx: 0, dy: 0, turn: false };
        if (!ref) ref = st;
        else if (ref.length > 5) fit = match(ref, st, W, H);
        if (!fit) { skipped++; bmp.close(); continue; } // Wolken oder anderer Ausschnitt
        if (fit.turn || Math.abs(fit.dx) > 0.2 || Math.abs(fit.dy) > 0.2) {
          wg.clearRect(0, 0, W, H);
          wg.setTransform(fit.turn ? -1 : 1, 0, 0, fit.turn ? -1 : 1, fit.dx + (fit.turn ? W - 1 : 0), fit.dy + (fit.turn ? H - 1 : 0));
          wg.drawImage(bmp, 0, 0);
          px = wg.getImageData(0, 0, W, H).data;
        }
        bmp.close();
        for (let p = 0, q = 0, s = 0; p < cnt.length; p++, q += 4, s += 3) if (px[q + 3] > 250) { cnt[p]++; sum[s] += px[q]; sum[s + 1] += px[q + 1]; sum[s + 2] += px[q + 2]; }
        used++;
        // Himmelshintergrund je Farbe messen. Je ruhiger das Bild, desto mehr Kontrast verträgt es.
        const mids = [0, 1, 2].map(c => { const v = []; for (let p = 53; p < cnt.length; p += 211) if (cnt[p]) v.push(sum[p * 3 + c] / cnt[p]); v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.4)] || 0; });
        dark = dark ? dark.map((d, c) => d * 0.7 + mids[c] * 0.3) : mids;
        const gain = 1 + 1.15 * (1 - 1 / Math.sqrt(used));
        const D = out.data;
        for (let p = 0, q = 0, s = 0; p < cnt.length; p++, q += 4, s += 3) {
          const n = cnt[p] || 1;
          for (let c = 0; c < 3; c++) {
            const v = (sum[s + c] / n - dark[c]) / (255 - dark[c]);
            D[q + c] = v <= 0 ? 20 + v * 60 : 20 + 235 * (v * gain) / (1 + v * (gain - 1)); // Lichter laufen weich aus
          }
        }
        g.putImageData(out, 0, 0);
        const shade = g.createLinearGradient(0, H * 0.74, 0, H);
        shade.addColorStop(0, 'rgba(4,7,18,0)');
        shade.addColorStop(1, 'rgba(4,7,18,.82)');
        g.fillStyle = shade;
        g.fillRect(0, H * 0.74, W, H * 0.26);
        const u = W / 1280;
        const sec = all.slice(0, nr + 1).reduce((a, b) => a + (b.sekunden || 0), 0);
        g.fillStyle = '#fff';
        g.font = `700 ${34 * u}px system-ui, sans-serif`;
        g.fillText(now.n || title, 32 * u, H - 58 * u);
        g.font = `500 ${21 * u}px system-ui, sans-serif`;
        g.fillStyle = '#d3dcf5';
        g.fillText(`${title}, ${clock(shot.x)}`, 32 * u, H - 27 * u);
        g.textAlign = 'right';
        g.fillText(`${t('Bild', 'Frame')} ${nr + 1} ${t('von', 'of')} ${all.length}${sec ? `, ${time(sec)}` : ''}`, W - 32 * u, H - 27 * u);
        g.textAlign = 'left';
        g.fillStyle = 'rgba(255,255,255,.2)';
        g.fillRect(0, H - 5 * u, W, 5 * u);
        g.fillStyle = '#ffd34d';
        g.fillRect(0, H - 5 * u, W * (nr + 1) / all.length, 5 * u);
        if (!rec && kind) { try { rec = new MediaRecorder(cv.captureStream(30), { mimeType: kind, videoBitsPerSecond: 9e6 }); rec.ondataavailable = e => e.data.size && parts.push(e.data); rec.start(500); } catch { rec = null; } }
        await new Promise(r => setTimeout(r, Math.max(8, (used === 1 ? 900 : step) - (performance.now() - began))));
      }
      dlg.dataset.used = `${used}/${skipped}`;
      if (rec) {
        if (alive()) await new Promise(r => setTimeout(r, 2200)); // das fertige Bild bleibt im Film kurz stehen
        await new Promise(r => { rec.onstop = r; rec.stop(); });
        rec.stream.getTracks().forEach(x => x.stop());
        if (alive() && parts.length) file = new Blob(parts, { type: kind.split(';')[0] });
      }
      if (!alive()) return;
      act('again').disabled = false;
      act('save').disabled = !file;
      act('save').hidden = !kind;
    };
    dlg.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.i) { now = targets[b.dataset.i]; dlg.querySelectorAll('[data-i]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); play(); }
      if (b.dataset.fi === 'again') play();
      if (b.dataset.fi === 'close') dlg.close();
      if (b.dataset.fi === 'save' && file) {
        const name = `${(now.n || 'Nacht').replace(/[^\wäöüÄÖÜß-]+/g, '-')}-${new Date(now.l[0].x).toISOString().slice(0, 10)}.${file.type.includes('mp4') ? 'mp4' : 'webm'}`;
        const f = new File([file], name, { type: file.type });
        // Am Handy über das Teilen-Menü in die Fotos, sonst als Download
        if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { navigator.share({ files: [f] }).catch(() => {}); return; }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(f);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
    });
    dlg.addEventListener('close', () => { run++; dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
    play();
  }
  window.HomePlanFilm = { open };
})();
