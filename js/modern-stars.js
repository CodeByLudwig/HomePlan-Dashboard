// Echter Sternenhimmel: Sterne, Planeten und Mond stehen so wie draußen, hinter dem 3D-Haus und in der eigenen Ansicht "Sterne".
// Dazu die Astro-Ampel: Lohnt es sich heute Nacht zu fotografieren oder zu schauen, und welches Ziel steht gut?
// Ort, Uhr und Ausrichtung kommen aus js/modern-sky.js, der Katalog aus js/stars-data.js (erst bei Bedarf geladen).
(() => {
  const sky = window.HomePlanSky;
  if (document.documentElement.dataset.ui !== 'neu' || !sky) return;
  const en = (window.getLanguage?.() || document.documentElement.lang) === 'en';
  const t = (de, eng) => (en ? eng : de);
  const loc = en ? 'en-GB' : 'de-DE';
  const RAD = Math.PI / 180;
  const { sin, cos, tan, asin, atan2, max, min, abs, hypot, PI } = Math;
  const cfg = { stars: true, card: true };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('hp_stars') || '{}')); } catch {}
  const clock = T => new Date(T).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const hour = T => { const d = new Date(Math.round(T / 1800000) * 1800000); return d.getMinutes() || en ? clock(d) : String(d.getHours()); };

  // ── Rechnen: Himmelsort → Höhe und Richtung (Süden 0, Westen positiv), im Bogenmaß ──
  const dayNo = T => T / 86400000 - 10957.5; // Tage seit J2000
  const sidereal = T => (280.46062 + 360.98564737 * dayNo(T) + sky.coords().lon) * RAD;
  // Achse der Erde wandert: Katalogwerte von 2000 auf heute bringen
  const precess = (ra, de, T) => {
    const y = dayNo(T) / 365.25;
    return [ra + (0.0128125 + 0.0055675 * sin(ra) * tan(max(-1.5, min(1.5, de)))) * y * RAD, de + 0.0055675 * cos(ra) * y * RAD];
  };
  const horizon = (ra, de, T) => {
    const p = sky.coords().lat * RAD;
    const H = sidereal(T) - ra;
    return { alt: asin(sin(p) * sin(de) + cos(p) * cos(de) * cos(H)), az: atan2(sin(H), cos(H) * sin(p) - tan(de) * cos(p)) };
  };
  const place = (raDeg, deDeg, T) => horizon(...precess(raDeg * RAD, deDeg * RAD, T), T);

  // Bahnen der Planeten (JPL, gültig 1800 bis 2050): a, e, i, L, Perihel, Knoten und Änderung je Jahrhundert
  const ORBIT = {
    earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
    mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
    mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]
  };
  const PLANETS = [['mercury', t('Merkur', 'Mercury'), '#d8cfc4', 2.6], ['venus', 'Venus', '#fff6d8', 4.6], ['mars', 'Mars', '#ff9a6b', 3.2], ['jupiter', 'Jupiter', '#ffe6bd', 4.2], ['saturn', 'Saturn', '#f3dca0', 3.4]];
  const helio = (k, T) => {
    const o = ORBIT[k];
    const c = dayNo(T) / 36525;
    const [a, e, i, L, w, n] = [0, 1, 2, 3, 4, 5].map(q => o[q] + o[q + 6] * c);
    const M = ((L - w) % 360) * RAD;
    let E = M;
    for (let q = 0; q < 8; q++) E -= (E - e * sin(E) - M) / (1 - e * cos(E));
    const x = a * (cos(E) - e);
    const y = a * Math.sqrt(1 - e * e) * sin(E);
    const [W, N, I] = [(w - n) * RAD, n * RAD, i * RAD];
    return [
      (cos(W) * cos(N) - sin(W) * sin(N) * cos(I)) * x + (-sin(W) * cos(N) - cos(W) * sin(N) * cos(I)) * y,
      (cos(W) * sin(N) + sin(W) * cos(N) * cos(I)) * x + (-sin(W) * sin(N) + cos(W) * cos(N) * cos(I)) * y,
      sin(W) * sin(I) * x + cos(W) * sin(I) * y
    ];
  };
  const EPS = 23.43928 * RAD;
  const planet = (k, T) => {
    const p = helio(k, T);
    const q = helio('earth', T);
    const [x, y, z] = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    const ye = y * cos(EPS) - z * sin(EPS);
    const ze = y * sin(EPS) + z * cos(EPS);
    return horizon(...precess(atan2(ye, x), atan2(ze, hypot(x, ye)), T), T);
  };
  const moon = T => {
    const d = dayNo(T);
    const L = 218.3164477 + 13.17639648 * d;
    const D = (297.8501921 + 12.19074912 * d) * RAD;
    const M = (357.5291092 + 0.98560028 * d) * RAD;
    const m = (134.9633964 + 13.06499295 * d) * RAD;
    const F = (93.272095 + 13.22935024 * d) * RAD;
    const lon = (L + 6.289 * sin(m) + 1.274 * sin(2 * D - m) + 0.658 * sin(2 * D) + 0.214 * sin(2 * m) - 0.185 * sin(M) - 0.114 * sin(2 * F)
      + 0.059 * sin(2 * D - 2 * m) + 0.057 * sin(2 * D - M - m) + 0.053 * sin(2 * D + m) + 0.046 * sin(2 * D - M) - 0.041 * sin(M - m) - 0.035 * sin(D) - 0.03 * sin(M + m)) * RAD;
    const lat = (5.128 * sin(F) + 0.281 * sin(m + F) + 0.278 * sin(m - F) + 0.173 * sin(2 * D - F) + 0.055 * sin(2 * D - m + F) + 0.046 * sin(2 * D - m - F) + 0.033 * sin(2 * D + F)) * RAD;
    const e = EPS - 0.013 * d / 36525 * RAD;
    const h = horizon(atan2(sin(lon) * cos(e) - tan(lat) * sin(e), cos(lon)), asin(sin(lat) * cos(e) + cos(lat) * sin(e) * sin(lon)), T);
    h.alt -= 0.95 * RAD * cos(h.alt); // der Mond ist nah: vom Boden aus steht er etwas tiefer
    const s = sky.sun(T);
    const el = Math.acos(max(-1, min(1, sin(h.alt) * sin(s.alt) + cos(h.alt) * cos(s.alt) * cos(h.az - s.az))));
    return { ...h, lit: (1 - cos(el)) / 2, waxing: sin(lon - (280.46 + 0.98564736 * d + 1.915 * sin(M)) * RAD) > 0 };
  };

  // ── Ziele für Kamera und Fernrohr: Name, Ort, Größe in Bogenminuten, Art (em = Leuchtnebel), Beliebtheit ──
  const DSO = [
    ['Orionnebel', 'Orion Nebula', 'M42', 83.82, -5.39, 75, 'em', 3], ['Pferdekopfnebel', 'Horsehead Nebula', 'IC 434', 85.25, -2.46, 70, 'em', 2.8], ['Rosettennebel', 'Rosette Nebula', 'NGC 2244', 97.98, 4.95, 80, 'em', 2.8],
    ['Weihnachtsbaum und Konusnebel', 'Cone Nebula', 'NGC 2264', 100.24, 9.88, 60, 'em', 2.2], ['Affenkopfnebel', 'Monkey Head Nebula', 'NGC 2174', 92.35, 20.5, 40, 'em', 2], ['Quallennebel', 'Jellyfish Nebula', 'IC 443', 94.25, 22.57, 50, 'em', 2.4],
    ['Flammensternnebel', 'Flaming Star Nebula', 'IC 405', 79.07, 34.25, 37, 'em', 2.2], ['Krebsnebel', 'Crab Nebula', 'M1', 83.63, 22.01, 7, 'em', 1.7], ['Herznebel', 'Heart Nebula', 'IC 1805', 38.2, 61.45, 110, 'em', 2.6], ['Seelennebel', 'Soul Nebula', 'IC 1848', 43.3, 60.4, 95, 'em', 2.5],
    ['Kaliforniennebel', 'California Nebula', 'NGC 1499', 60.3, 36.4, 140, 'em', 2.3], ['Pacman-Nebel', 'Pacman Nebula', 'NGC 281', 13.2, 56.62, 35, 'em', 2.2], ['Blasennebel', 'Bubble Nebula', 'NGC 7635', 350.2, 61.2, 15, 'em', 2], ['Zauberernebel', 'Wizard Nebula', 'NGC 7380', 341.8, 58.1, 25, 'em', 2.1],
    ['Elefantenrüssel', "Elephant's Trunk", 'IC 1396', 324.75, 57.5, 150, 'em', 2.5], ['Nordamerikanebel', 'North America Nebula', 'NGC 7000', 314.75, 44.3, 120, 'em', 3], ['Pelikannebel', 'Pelican Nebula', 'IC 5070', 312.75, 44.37, 60, 'em', 2.5], ['Cirrusnebel', 'Veil Nebula', 'NGC 6992', 314.07, 31.74, 70, 'em', 3],
    ['Sichelnebel', 'Crescent Nebula', 'NGC 6888', 303.03, 38.35, 18, 'em', 2.3], ['Hantelnebel', 'Dumbbell Nebula', 'M27', 299.9, 22.72, 8, 'em', 2], ['Adlernebel', 'Eagle Nebula', 'M16', 274.7, -13.8, 35, 'em', 2.7], ['Omeganebel', 'Omega Nebula', 'M17', 275.2, -16.18, 25, 'em', 2.5],
    ['Lagunennebel', 'Lagoon Nebula', 'M8', 270.92, -24.38, 70, 'em', 2.7], ['Andromedagalaxie', 'Andromeda Galaxy', 'M31', 10.68, 41.27, 178, 'gal', 3], ['Dreiecksgalaxie', 'Triangulum Galaxy', 'M33', 23.46, 30.66, 65, 'gal', 2.4], ['Bodes Galaxie', "Bode's Galaxy", 'M81', 148.89, 69.07, 38, 'gal', 2.3],
    ['Feuerradgalaxie', 'Pinwheel Galaxy', 'M101', 210.8, 54.35, 27, 'gal', 2.3], ['Strudelgalaxie', 'Whirlpool Galaxy', 'M51', 202.47, 47.2, 11, 'gal', 2.3], ['Leo-Triplett', 'Leo Triplet', 'M66', 169.95, 13.2, 45, 'gal', 2.2], ['Markarjansche Kette', "Markarian's Chain", 'M86', 186.9, 13.05, 90, 'gal', 2.3],
    ['Plejaden', 'Pleiades', 'M45', 56.75, 24.12, 110, 'ref', 3], ['Doppelhaufen im Perseus', 'Double Cluster', 'NGC 869', 35.2, 57.13, 60, 'cl', 2], ['Kugelsternhaufen M13', 'Hercules Cluster', 'M13', 250.42, 36.46, 20, 'cl', 2.2], ['Krippe', 'Beehive Cluster', 'M44', 130.05, 19.62, 95, 'cl', 1.7],
    ['Westlicher Cirrus', 'Western Veil', 'NGC 6960', 311.43, 30.72, 70, 'em', 2.6], ['Flammennebel', 'Flame Nebula', 'NGC 2024', 85.43, -1.86, 30, 'em', 2.6], ['M78', 'M78', 'M78', 86.69, 0.08, 30, 'ref', 2.4],
    ['Running-Man-Nebel', 'Running Man Nebula', 'NGC 1977', 83.83, -4.82, 30, 'ref', 2.2], ['Hexenkopfnebel', 'Witch Head Nebula', 'IC 2118', 76.23, -7.25, 180, 'ref', 1.8], ['Thors Helm', 'Thor’s Helmet', 'NGC 2359', 109.62, -13.22, 12, 'em', 2],
    ['NGC 7822', 'NGC 7822', 'NGC 7822', 0.9, 67.15, 80, 'em', 2.3], ['Irisnebel', 'Iris Nebula', 'NGC 7023', 315.4, 68.17, 18, 'ref', 2.5], ['Kokonnebel', 'Cocoon Nebula', 'IC 5146', 328.38, 47.27, 12, 'em', 2.2],
    ['Schmetterlingsnebel', 'Butterfly Nebula', 'IC 1318', 305.56, 40.26, 90, 'em', 2.4], ['Tulpennebel', 'Tulip Nebula', 'Sh2-101', 299.99, 35.29, 18, 'em', 2.1], ['Höhlennebel', 'Cave Nebula', 'Sh2-155', 344.2, 62.62, 50, 'em', 2.1],
    ['Löwennebel', 'Lion Nebula', 'Sh2-132', 334.82, 56.1, 40, 'em', 2], ['Spaghettinebel', 'Spaghetti Nebula', 'Sh2-240', 85.25, 28.11, 180, 'em', 1.8], ['Fischkopfnebel', 'Fishhead Nebula', 'IC 1795', 36.37, 62.02, 25, 'em', 2.1],
    ['Kaulquappennebel', 'Tadpoles Nebula', 'IC 410', 80.69, 33.41, 45, 'em', 2.3], ['Spinnennebel', 'Spider Nebula', 'IC 417', 82.02, 34.42, 13, 'em', 1.8], ['NGC 1333', 'NGC 1333', 'NGC 1333', 52.32, 31.42, 20, 'ref', 2],
    ['Trifidnebel', 'Trifid Nebula', 'M20', 270.63, -22.99, 28, 'em', 2.5], ['Eulennebel und M108', 'Owl Nebula and M108', 'M97', 168.3, 55.35, 50, 'gal', 2.2], ['Helixnebel', 'Helix Nebula', 'NGC 7293', 337.41, -20.84, 18, 'em', 2.2],
    ['M106', 'M106', 'M106', 184.74, 47.31, 19, 'gal', 2.3], ['Sonnenblumengalaxie', 'Sunflower Galaxy', 'M63', 198.95, 42.03, 13, 'gal', 2.1], ['Black-Eye-Galaxie', 'Black Eye Galaxy', 'M64', 194.18, 21.68, 10, 'gal', 1.8],
    ['Sombrerogalaxie', 'Sombrero Galaxy', 'M104', 190, -11.62, 9, 'gal', 2], ['NGC 2903', 'NGC 2903', 'NGC 2903', 143.04, 21.5, 13, 'gal', 1.8], ['Nadelgalaxie', 'Needle Galaxy', 'NGC 4565', 189.09, 25.99, 16, 'gal', 2.2],
    ['Walgalaxie', 'Whale Galaxy', 'NGC 4631', 190.53, 32.54, 16, 'gal', 2], ['NGC 891', 'NGC 891', 'NGC 891', 35.64, 42.35, 12, 'gal', 2], ['NGC 7331 und Stephans Quintett', 'NGC 7331 and Stephan’s Quintet', 'NGC 7331', 339.27, 34.42, 30, 'gal', 2.1],
    ['IC 342', 'IC 342', 'IC 342', 56.7, 68.1, 21, 'gal', 2], ['Feuerwerksgalaxie', 'Fireworks Galaxy', 'NGC 6946', 308.72, 60.15, 12, 'gal', 2.1], ['NGC 2403', 'NGC 2403', 'NGC 2403', 114.21, 65.6, 23, 'gal', 2],
    ['M74', 'M74', 'M74', 24.17, 15.78, 10, 'gal', 1.7], ['Kugelsternhaufen M3', 'M3 Cluster', 'M3', 205.55, 28.38, 18, 'cl', 2], ['Kugelsternhaufen M5', 'M5 Cluster', 'M5', 229.64, 2.08, 23, 'cl', 2],
    ['Kugelsternhaufen M15', 'M15 Cluster', 'M15', 322.49, 12.17, 18, 'cl', 1.9], ['Kugelsternhaufen M92', 'M92 Cluster', 'M92', 259.28, 43.14, 14, 'cl', 1.8], ['Sternhaufen M35', 'M35 Cluster', 'M35', 92.25, 24.35, 28, 'cl', 1.8],
    ['Sternhaufen M37', 'M37 Cluster', 'M37', 88.08, 32.55, 24, 'cl', 1.8], ['Wildentenhaufen', 'Wild Duck Cluster', 'M11', 282.77, -6.27, 14, 'cl', 1.8], ['Carolines Rose', 'Caroline’s Rose', 'NGC 7789', 359.37, 56.71, 25, 'cl', 1.7]
  ].map(([de, eng, id, ra, dec, size, type, love]) => ({ name: t(de, eng), id, ra, dec, size, type, love }));
  // Eigene Ausrüstung (local/custom.js): astro = { focal: mm, sensor: [breit, hoch] in mm, narrowband: true }
  const gear = () => window.HOMEPLAN_LOCAL?.astro || {};
  const field = () => { const g = gear(); return g.focal && g.sensor ? g.sensor.map(s => 2 * Math.atan(s / 2 / g.focal) / RAD) : null; };

  // ── Astro-Ampel ─────────────────────────────────────────────────────────
  const STEP = 1200000;
  // Laufende oder nächste Nacht: Sonnenuntergang bis Sonnenaufgang
  const night = now => {
    const down = T => sky.sun(T).alt < -0.0145;
    let a = Math.floor(now / STEP) * STEP;
    if (down(a)) { for (let i = 0; i < 72 && down(a - STEP); i++) a -= STEP; } else for (let i = 0; i < 72 && !down(a); i++) a += STEP;
    let b = a;
    for (let i = 0; i < 72 && down(b); i++) b += STEP;
    return { from: a, to: b };
  };
  // ── Zielplaner: Punkte je Ziel aus Höhe, freier Sicht, Mond, Bildfeld und Filter ──
  // sight = was vom Standort aus frei ist: ab welcher Höhe, und welche Richtungen verstellt sind (0 = Süden, dann je 45° nach Westen)
  let sight = { min: 25, zu: [] };
  const free = h => h.alt / RAD > sight.min && !sight.zu.includes(((Math.round(h.az / RAD / 45) % 8) + 8) % 8);
  // Wie gut ein Filter zu einer Objektart passt, und wie viel davon bei Mondlicht verloren geht
  const FILTER = {
    dual: { em: [1, 0.3], ref: [0.12, 0.8], gal: [0.12, 0.8], cl: [0.12, 0.6] },
    tri: { em: [0.94, 0.62], ref: [0.92, 0.85], gal: [0.92, 0.85], cl: [0.92, 0.55] },
    none: { em: [0.62, 0.88], ref: [0.95, 0.92], gal: [0.95, 0.92], cl: [0.95, 0.6] }
  };
  const MIX = ['M42', 'M20', 'NGC 2264', 'IC 405', 'IC 5146']; // Leuchtnebel mit blauem Anteil: ein enger Filter verschenkt den
  const filters = () => gear().filters || [{ name: gear().narrowband ? t('Schmalbandfilter', 'narrowband filter') : '', kind: gear().narrowband ? 'dual' : 'none' }];
  const HOURS = STEP / 3600000;
  const rank = (slots, most = 99) => {
    const f = field();
    const moons = slots.map(s => { const m = moon(s.T); return m.alt > 0 ? { ...m, g: m.lit ** 1.2 * min(1, m.alt / RAD / 35 + 0.25) } : null; });
    return DSO.map(o => {
      const at = slots.map(s => place(o.ra, o.dec, s.T));
      const ok = at.map(free);
      const n = ok.filter(Boolean).length;
      if (!n) return null;
      const glow = at.map((h, i) => {
        const m = moons[i];
        if (!m) return 0;
        const sep = Math.acos(max(-1, min(1, sin(h.alt) * sin(m.alt) + cos(h.alt) * cos(m.alt) * cos(h.az - m.az)))) / RAD;
        return m.g * (1 - 0.65 * min(1, sep / 110));
      });
      const best = filters().map(x => {
        const [fit, loss] = FILTER[x.kind]?.[o.type] || FILTER.none[o.type];
        const k = x.kind === 'dual' && MIX.includes(o.id) ? fit * 0.86 : fit;
        return { x, q: at.reduce((s, h, i) => s + (ok[i] ? k * (1 - loss * glow[i]) * (0.3 + 0.7 * sin(h.alt)) : 0), 0) / n };
      }).sort((a, b) => b.q - a.q)[0];
      const r = f ? o.size / 60 / f[0] : 0.5;
      const frame = r < 0.07 ? 0.4 : r < 0.12 ? 0.62 : r < 0.25 ? 0.84 : r < 1.15 ? 1 : r < 1.9 ? 0.8 : 0.55;
      const top = max(...at.map((h, i) => (ok[i] ? h.alt / RAD : -90)));
      const i = at.findIndex(h => h.alt / RAD === top);
      // Längstes Stück ohne Unterbrechung
      let run = null;
      let span = null;
      ok.forEach((y, q) => { if (y && run && slots[q].T - slots[run[1]].T <= STEP * 1.5) run[1] = q; else run = y ? [q, q] : null; if (run && (!span || run[1] - run[0] > span[1] - span[0])) span = [...run]; });
      const seen = glow.filter((_, q) => ok[q]);
      return { ...o, top, at: slots[i].T, from: slots[span[0]].T, to: slots[span[1]].T + STEP, hours: n * HOURS, filter: best.x, glow: seen.reduce((a, b) => a + b, 0) / n, ratio: r,
        curve: at.map((h, q) => [slots[q].T, h.alt / RAD, ok[q]]), score: Math.round(100 * min(1, n * HOURS / 4) ** 0.55 * min(1, best.q * 1.08) * frame * (0.7 + 0.1 * o.love)) };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, most);
  };
  // Stunden mit freier Sicht in der Nacht um T, ohne Wetter: für „nur noch kurz gut“ und „wird noch besser“
  const hoursAt = (o, T) => { let n = 0; for (let q = T - 9 * 3600000; q < T + 9 * 3600000; q += STEP) if (sky.sun(q).alt / RAD < -14 && free(place(o.ra, o.dec, q))) n++; return n * HOURS; };
  const report = (now = Date.now()) => {
    const n = night(now);
    const all = [];
    for (let T = n.from; T <= n.to; T += STEP) { const m = moon(T); all.push({ T, sun: sky.sun(T).alt / RAD, moon: m.alt > 0 ? m.lit : 0, cloud: sky.at(T)?.cloud ?? null, wet: (sky.at(T)?.rain || 0) >= 0.1 }); }
    const deep = [-18, -12, -8].find(d => all.filter(s => s.sun < d).length >= 6) ?? -6;
    const dark = all.filter(s => s.sun < deep && s.T >= now - STEP);
    const known = dark.filter(s => s.cloud !== null);
    // Längstes Stück mit wenig Wolken
    let best = [];
    let run = [];
    known.forEach((s, i) => {
      const open = s.cloud <= 40 && !s.wet; // gleiche Grenze wie in js/modern-plan.js
      if (open && (!run.length || s.T - run.at(-1).T <= STEP)) run.push(s); else run = open ? [s] : [];
      if (run.length > best.length) best = [...run];
      if (i === known.length - 1 && run.length > best.length) best = [...run];
    });
    const hrs = best.length ? (best.at(-1).T - best[0].T + STEP) / 3600000 : 0;
    const mean = known.length ? known.reduce((s, x) => s + x.cloud, 0) / known.length : null;
    const light = !known.length ? 'none' : hrs >= 2 ? 'green' : hrs >= 1 || mean < 60 ? 'yellow' : 'red';
    const use = best.length >= 3 ? best : dark;
    const picks = rank(use, 6);
    const glare = use.filter(s => s.moon > 0.3);
    return { ...n, all, dark, light, hrs, mean, clear: best.length ? [best[0].T, best.at(-1).T + STEP] : null, picks, moon: moon((n.from + n.to) / 2), glare: glare.length > use.length / 3, tonight: n.from - now < 20 * 3600000 };
  };
  const words = r => {
    const now = Date.now();
    const when = new Date(r.from).toDateString() === new Date(now).toDateString() || r.from < now ? t('Heute Nacht', 'Tonight') : t('Morgen Nacht', 'Tomorrow night');
    const [a, b] = r.clear || [];
    const until = b ? t(`bis ${hour(b)} Uhr`, `until ${hour(b)}`) : '';
    const head = r.light === 'none' ? t('Noch keine Wolkenvorhersage', 'No cloud forecast yet')
      : r.light === 'green' ? (a <= now + STEP ? t(`Jetzt klar ${until}`, `Clear now ${until}`) : t(`${when} klar von ${hour(a)} bis ${hour(b)} Uhr`, `${when} clear from ${hour(a)} to ${hour(b)}`))
        : r.light === 'yellow' ? (r.hrs >= 1 ? t(`${when} nur kurz klar, ${hour(a)} bis ${hour(b)} Uhr`, `${when} only briefly clear, ${hour(a)} to ${hour(b)}`) : t(`${when} mit Lücken in den Wolken`, `${when} gaps in the clouds`))
          : t(`${when} zu viele Wolken`, `${when} too cloudy`);
    const p = r.picks[0];
    const aim = p && r.light !== 'red' ? t(`${p.name} steht gut, ${Math.round(p.top)}° hoch.`, `${p.name} is well placed, ${Math.round(p.top)}° up.`) : '';
    const lit = Math.round(r.moon.lit * 100);
    const lune = r.glare && r.light !== 'red' ? t(`Der Mond ist hell (${lit} %).`, `The moon is bright (${lit} %).`) : '';
    return { head, text: [aim, lune].filter(Boolean).join(' ') || (r.light === 'red' ? t(`Im Schnitt ${Math.round(r.mean)} % Wolken.`, `${Math.round(r.mean)} % clouds on average.`) : '') };
  };

  // ── Zeichnen ────────────────────────────────────────────────────────────
  const view = { on: false, T: 0, live: true, lines: true, sel: null };
  let cat = null;
  let job = null;
  const catalog = () => (job ||= new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = `js/stars-data.js?v=${document.querySelector('script[src*="modern-stars.js"]')?.src.split('v=')[1] || '1'}`;
    s.onload = () => {
      const D = window.HOMEPLAN_STARS;
      const raw = Uint8Array.from(atob(D.stars), c => c.charCodeAt(0));
      const dv = new DataView(raw.buffer);
      const n = raw.length / 6;
      const c = { n, ra: new Float32Array(n), de: new Float32Array(n), mag: new Float32Array(n), col: [], lines: D.lines, names: D.names, bright: D.bright };
      for (let i = 0; i < n; i++) {
        c.ra[i] = dv.getUint16(i * 6, true) / 65536 * 360;
        c.de[i] = dv.getInt16(i * 6 + 2, true) / 360;
        c.mag[i] = raw[i * 6 + 4] / 30 - 1.5;
        const bv = raw[i * 6 + 5] / 100 - 0.4;
        c.col.push(bv < 0 ? '#b9ceff' : bv < 0.3 ? '#dbe6ff' : bv < 0.6 ? '#fffaf2' : bv < 1 ? '#ffedcf' : bv < 1.4 ? '#ffd9a6' : '#ffc089');
      }
      cat = c;
      delete window.HOMEPLAN_STARS;
      place3d.T = 0;
      ok();
    };
    s.onerror = () => { job = null; bad(new Error('Sterne')); };
    document.head.append(s);
  }));

  // Richtung im 3D-Raum, gleiche Achsen wie die Sonne in js/modern-sky.js
  const world = ({ alt, az }) => { const a = az + sky.north * RAD; return [-sin(a) * cos(alt), sin(alt), cos(a) * cos(alt)]; };
  // Alle Orte einmal je Zeitpunkt ausrechnen, beim Drehen wird nur noch projiziert
  const place3d = { T: 0, north: null };
  const compute = T => {
    if (place3d.T && abs(place3d.T - T) < (view.on ? 15000 : 60000) && place3d.north === sky.north && place3d.full === view.on) return;
    Object.assign(place3d, { T, north: sky.north, full: view.on });
    const c = sky.coords();
    const p = c.lat * RAD;
    const S = sidereal(T);
    const y = dayNo(T) / 365.25 * RAD;
    const [sp, cp, sn, cn] = [sin(p), cos(p), sin(sky.north * RAD), cos(sky.north * RAD)];
    const put = (out, o, raD, deD) => {
      const r0 = raD * RAD;
      const d0 = deD * RAD;
      const ra = r0 + (0.0128125 + 0.0055675 * sin(r0) * tan(max(-1.5, min(1.5, d0)))) * y;
      const de = d0 + 0.0055675 * cos(r0) * y;
      const H = S - ra;
      const up = sp * sin(de) + cp * cos(de) * cos(H);
      const west = cos(de) * sin(H);
      const south = cos(de) * cos(H) * sp - sin(de) * cp;
      out[o] = -(west * cn + south * sn);
      out[o + 1] = up;
      out[o + 2] = south * cn - west * sn;
    };
    const n = view.on ? cat.n : cat.mag.findIndex(m => m > 4.9);
    place3d.n = n;
    place3d.stars ||= new Float32Array(cat.n * 3);
    for (let i = 0; i < n; i++) put(place3d.stars, i * 3, cat.ra[i], cat.de[i]);
    // Milchstraße: weiche Flecken entlang der galaktischen Ebene, zur Mitte hin heller
    place3d.milky ||= Array.from({ length: 90 }, (_, i) => {
      const l = i * 4 * RAD;
      const b = (sin(i * 2.4) * 3.5) * RAD;
      const d = asin(cos(b) * sin(l - 0.5747) * 0.8899 + sin(b) * 0.456);
      const a = atan2(cos(b) * sin(l - 0.5747) * 0.456 - sin(b) * 0.8899, cos(b) * cos(l - 0.5747)) + 4.9368;
      return { ra: a / RAD, de: d / RAD, w: 0.35 + 0.65 * max(0, cos(l)) ** 1.5 + 0.2 * max(0, cos(l - 1.4)), v: [0, 0, 0] };
    });
    place3d.milky.forEach(m => put(m.v, 0, m.ra, m.de));
    place3d.planets = PLANETS.map(([k, name, col, r]) => { const h = planet(k, T); return { kind: 'planet', k, name, col, r, ...h, v: world(h) }; });
    const m = moon(T);
    place3d.moon = { kind: 'moon', name: t('Mond', 'Moon'), ...m, v: world(m) };
    const s = sky.sun(T);
    place3d.sun = { ...s, v: world(s) };
    if (!view.on) return;
    place3d.lines = cat.lines.map(l => { const o = new Float32Array(l.length / 2 * 3); for (let i = 0; i < l.length / 2; i++) put(o, i * 3, l[i * 2], l[i * 2 + 1]); return o; });
    place3d.names = cat.names.map(([de, la, ra, d, rank]) => { const v = [0, 0, 0]; put(v, 0, ra, d); return { name: en ? la : de, rank, v }; });
    place3d.fotos = fotos.map(f => {
      const [x, y] = [f.grad / 2, f.grad * f.h / f.b / 2];
      const v = [0, 0, 0];
      put(v, 0, f.ra, f.dec);
      return { ...f, kind: 'foto', v, alt: asin(v[1]), k: [[-x, y], [x, y], [-x, -y]].map(([p, q]) => { const o = [0, 0, 0]; put(o, 0, ...corner(f, p, q)); return o; }) };
    });
    place3d.dso = DSO.map(o => { const v = [0, 0, 0]; put(v, 0, o.ra, o.dec); return { ...o, kind: 'dso', v, alt: asin(v[1]) }; });
  };

  // Eigene fertige Fotos (js/modern-fotos.js) an ihrem echten Platz. Ecken aus Bildmitte, Breite und Drehung
  let fotos = [];
  const pics = new Map();
  const corner = (f, x, y) => { // x nach rechts, y nach oben, in Grad ab der Mitte
    const d = f.dreh * RAD;
    const m = f.spiegel ? -1 : 1;
    const E = (-cos(d) * m * x + sin(d) * y) * RAD;
    const N = (sin(d) * m * x + cos(d) * y) * RAD;
    const d0 = f.dec * RAD;
    const q = cos(d0) - N * sin(d0);
    return [f.ra + atan2(E, q) / RAD, atan2(sin(d0) + N * cos(d0), hypot(E, q)) / RAD];
  };
  const picture = (src, now) => {
    let i = pics.get(src);
    if (!i && now) { i = new Image(); i.onload = () => { last = ''; window.HomePlanFast?.wake(); }; i.src = src; pics.set(src, i); }
    return i?.complete && i.naturalWidth ? i : null;
  };
  const drawFotos = (g, at, inside, label, deg) => {
    place3d.fotos.forEach(o => {
      if (o.v[1] < 0) return;
      const c = at(o.v);
      const [a, b, d] = o.k.map(v => at(v));
      const wide = o.grad * deg;
      if (!c || !a || !b || !d || !inside(c, wide)) return;
      const img = (wide * min(2, devicePixelRatio || 1) > 620 && picture(o.src, true)) || picture(o.klein, true);
      if (img) {
        const [w, h] = [img.naturalWidth, img.naturalHeight];
        g.save();
        g.transform((b[0] - a[0]) / w, (b[1] - a[1]) / w, (d[0] - a[0]) / h, (d[1] - a[1]) / h, a[0], a[1]);
        g.drawImage(img, 0, 0);
        g.restore();
      }
      const e = [b[0] + d[0] - a[0], b[1] + d[1] - a[1]];
      const chosen = view.sel?.kind === 'foto' && view.sel.id === o.id;
      g.strokeStyle = chosen ? '#ffffff' : 'rgba(190,210,255,.55)';
      g.lineWidth = chosen ? 1.6 : 1;
      g.beginPath();
      [a, b, e, d].forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
      g.stroke();
      if (look.fov > 6) { const low = max(a[1], b[1], d[1], e[1]); g.textAlign = 'center'; label(o.name, c[0], low + 17, '#fff', 13, 650); g.textAlign = 'left'; }
      hits.push({ o, p: c });
    });
  };
  // Wohin das Teleskop schaut (js/modern-nina.js): Rektaszension und Deklination in Grad, now = schon auf heute gerechnet
  let scope = null;
  const scopeAt = s => world(s.now ? horizon(s.ra * RAD, s.dec * RAD, view.on ? view.T : Date.now()) : place(s.ra, s.dec, view.on ? view.T : Date.now()));
  let canvas = null;
  let last = '';
  let hits = [];
  const phase = (g, x, y, r, m, sx, sy) => {
    g.save();
    g.translate(x, y);
    g.shadowColor = 'rgba(214,226,255,.75)';
    g.shadowBlur = r * 1.6;
    g.fillStyle = '#2a3147';
    g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    g.shadowBlur = 0;
    g.rotate(atan2(sy - y, sx - x)); // helle Seite zeigt zur Sonne
    g.fillStyle = '#f2efe6';
    g.beginPath();
    g.arc(0, 0, r, -PI / 2, PI / 2);
    const q = 1 - 2 * m.lit;
    g.ellipse(0, 0, abs(q) * r, r, 0, PI / 2, PI * 1.5, q > 0);
    g.fill();
    g.clip();
    g.fillStyle = 'rgba(120,124,140,.28)';
    [[0.25, -0.35, 0.3], [-0.2, -0.2, 0.34], [0.35, 0.15, 0.24], [-0.35, 0.3, 0.2], [0.05, 0.5, 0.16]].forEach(([a, b, c]) => { g.beginPath(); g.arc(a * r, b * r, c * r, 0, 7); g.fill(); });
    g.restore();
  };
  // Fläche der Bodenplatte im Bild (vorne an der Kamera abgeschnitten), dort sind keine Sterne zu sehen
  const plate = (W, H) => {
    const g = groundGrid.position;
    let P = [[-18, -18], [18, -18], [18, 18], [-18, 18]].map(([x, z]) => new THREE.Vector3(g.x + x, g.y, g.z + z).applyMatrix4(camera.matrixWorldInverse));
    P = P.flatMap((a, i) => {
      const b = P[(i + 1) % 4];
      const out = a.z < -0.1 ? [a] : [];
      if ((a.z < -0.1) !== (b.z < -0.1)) out.push(a.clone().lerp(b, (-0.1 - a.z) / (b.z - a.z)));
      return out;
    });
    return P.map(p => { p.applyMatrix4(camera.projectionMatrix); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H]; });
  };
  const draw = () => {
    const box = document.querySelector('#canvas-container .n3-sky');
    if (!box || typeof camera === 'undefined' || !cfg.stars && !view.on) { if (canvas) { canvas.remove(); canvas = null; last = ''; } box?.classList.remove('has-stars'); return; }
    const T = view.on ? view.T : sky.now();
    const walk = view.on || (typeof fpvMode !== 'undefined' && fpvMode && !window.HomePlanModel?.on);
    if (walk && !view.on) {
      // Rundgang: der Boden beginnt am Horizont, auch beim Blick nach oben oder unten
      const m = camera.matrixWorld.elements;
      const hz = `${Math.round(max(-20, min(130, 50 - m[9] / max(0.05, hypot(m[8], m[10])) * camera.projectionMatrix.elements[5] * 50)))}%`;
      if (box.style.getPropertyValue('--hz') !== hz) box.style.setProperty('--hz', hz);
    }
    if (!view.on && !(parseFloat(box.style.getPropertyValue('--stars')) > 0.02)) { if (canvas) canvas.style.display = 'none'; last = ''; return; }
    if (!cat) { catalog().then(() => window.HomePlanFast?.wake()).catch(() => {}); return; }
    if (!canvas || canvas.parentElement !== box) {
      canvas = document.createElement('canvas');
      canvas.className = 'sk-real';
      box.querySelector('.sk-stars').after(canvas);
      box.classList.add('has-stars');
      last = '';
    }
    canvas.style.display = '';
    const W = box.clientWidth;
    const H = box.clientHeight;
    if (!W || !H) return;
    compute(T);
    const e = camera.matrixWorld.elements;
    let R; // Zeilen: rechts, oben, hinten
    let fx;
    let fy;
    let ox = 0;
    let oy = 0;
    if (walk) {
      const P = camera.projectionMatrix.elements;
      R = [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]];
      fx = P[0] * W / 2; fy = P[5] * H / 2; ox = P[8] * W / 2; oy = P[9] * H / 2;
    } else {
      // Von oben gesehen läge der Himmel unter dem Bild: Himmelsrichtung stimmt, der Blick ist angehoben
      const a = atan2(e[8] - e[4], e[10] - e[6]);
      const q = 24 * RAD;
      R = [[cos(a), 0, -sin(a)], [sin(q) * sin(a), cos(q), sin(q) * cos(a)], [sin(a) * cos(q), -sin(q), cos(a) * cos(q)]];
      fx = fy = H / 2 / tan(30 * RAD);
    }
    const px = min(2, devicePixelRatio || 1);
    const beat = view.on ? Math.floor(performance.now() / 90) : 0; // Funkeln nur in der Sternansicht
    const cut = !walk && groundGrid.visible ? plate(W, H) : [];
    const key = [W, H, cut.map(p => p.map(Math.round)).join(), place3d.T, place3d.north, place3d.full, beat, view.lines, view.sel?.name, scope && [scope.ra, scope.dec, scope.slewing].join(), fx.toFixed(1), fy.toFixed(1), ox.toFixed(1), oy.toFixed(1), R.flat().map(v => v.toFixed(view.on ? 6 : 4))].join();
    if (key === last) return;
    last = key;
    if (canvas.width !== Math.round(W * px) || canvas.height !== Math.round(H * px)) { canvas.width = Math.round(W * px); canvas.height = Math.round(H * px); }
    const g = canvas.getContext('2d');
    g.setTransform(px, 0, 0, px, 0, 0);
    g.clearRect(0, 0, W, H);
    const at = (v, o = 0) => {
      const z = R[2][0] * v[o] + R[2][1] * v[o + 1] + R[2][2] * v[o + 2];
      if (z > -0.05) return null;
      return [W / 2 + (fx * (R[0][0] * v[o] + R[0][1] * v[o + 1] + R[0][2] * v[o + 2]) + ox * z) / -z, H / 2 - (fy * (R[1][0] * v[o] + R[1][1] * v[o + 1] + R[1][2] * v[o + 2]) + oy * z) / -z];
    };
    const inside = (p, m = 20) => p && p[0] > -m && p[0] < W + m && p[1] > -m && p[1] < H + m;
    const deg = fy * RAD; // Pixel je Grad
    const zoom = max(1, min(2.4, Math.sqrt(deg / 12)));

    // Milchstraße
    g.globalCompositeOperation = 'lighter';
    place3d.milky.forEach(m => {
      const p = at(m.v);
      const r = 9 * deg;
      if (!inside(p, r)) return;
      const f = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
      f.addColorStop(0, `rgba(150,165,215,${0.1 * m.w})`);
      f.addColorStop(1, 'rgba(120,140,210,0)');
      g.fillStyle = f;
      g.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
    });
    g.globalCompositeOperation = 'source-over';

    if (view.on && view.lines) {
      g.strokeStyle = 'rgba(140,175,255,.3)';
      g.lineWidth = 1;
      g.beginPath();
      place3d.lines.forEach(l => {
        let prev = null;
        for (let i = 0; i < l.length; i += 3) {
          const p = at(l, i);
          if (p && prev && (inside(p) || inside(prev))) { g.moveTo(prev[0], prev[1]); g.lineTo(p[0], p[1]); }
          prev = p;
        }
      });
      g.stroke();
    }
    hits = [];
    const S = place3d.stars;
    for (let i = place3d.n - 1; i >= 0; i--) {
      if (S[i * 3 + 1] < -0.02) continue;
      const p = at(S, i * 3);
      if (!inside(p, 4)) continue;
      const m = cat.mag[i];
      let r = max(0.6, (5.7 - m) * 0.46) * zoom;
      let a = min(1, max(0.34, 1.3 - m * 0.16)) * min(1, 0.5 + S[i * 3 + 1] * 2.2);
      if (beat && m < 3) a *= 0.86 + 0.14 * sin(beat * 0.55 + i * 1.7);
      g.globalAlpha = a;
      g.fillStyle = cat.col[i];
      if (r < 0.8) g.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
      else { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); if (m < 2.3) { g.globalAlpha = a * 0.13; g.beginPath(); g.arc(p[0], p[1], r * 2.2, 0, 7); g.fill(); g.beginPath(); g.arc(p[0], p[1], r * 4, 0, 7); g.fill(); } }
    }
    g.globalAlpha = 1;
    const label = (s, x, y, col, size = 12, weight = 500) => { g.font = `${weight} ${size}px system-ui, sans-serif`; g.fillStyle = 'rgba(5,9,24,.55)'; g.fillText(s, x + 1, y + 1); g.fillStyle = col; g.fillText(s, x, y); };
    place3d.planets.forEach(o => {
      if (o.alt < 0) return;
      const p = at(o.v);
      if (!inside(p)) return;
      const r = o.r * (view.on ? zoom : 0.8);
      g.fillStyle = o.col;
      g.globalAlpha = 0.2; g.beginPath(); g.arc(p[0], p[1], r * 2.4, 0, 7); g.fill();
      g.globalAlpha = 1; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill();
      if (o.k === 'saturn' && view.on) { g.strokeStyle = o.col; g.lineWidth = 1.4; g.beginPath(); g.ellipse(p[0], p[1], r * 2, r * 0.6, -0.3, 0, 7); g.stroke(); }
      if (view.on) label(o.name, p[0] + r + 6, p[1] + 4, o.col, 13, 650);
      hits.push({ o, p });
    });
    const M = place3d.moon;
    if (M.alt > -0.01) {
      const p = at(M.v);
      if (inside(p, 40)) {
        const r = max(view.on ? 13 : 9, 0.26 * deg);
        // Richtung zur Sonne entlang des Himmels, auch wenn sie unter dem Horizont steht
        const u = place3d.sun.v;
        const k = M.v[0] * u[0] + M.v[1] * u[1] + M.v[2] * u[2];
        const s = at(M.v.map((q, i) => q + (u[i] - q * k) * 0.05)) || [p[0] + 1, p[1]];
        phase(g, p[0], p[1], r, M, s[0], s[1]);
        if (view.on) label(`${M.name} ${Math.round(M.lit * 100)} %`, p[0] + r + 8, p[1] + 4, '#f2efe6', 13, 650);
        hits.push({ o: M, p });
      }
    }
    if (cut.length > 2) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = '#000';
      g.beginPath();
      cut.forEach(p => g.lineTo(p[0], p[1]));
      g.fill();
      g.globalCompositeOperation = 'source-over';
    }
    if (!view.on) return;

    drawFotos(g, at, inside, label, deg);
    if (view.lines) {
      place3d.names.forEach(o => { if (o.v[1] < 0.05 || (o.rank > 1 && deg < 14)) return; const p = at(o.v); if (inside(p)) { g.textAlign = 'center'; label(o.name.toUpperCase(), p[0], p[1], 'rgba(150,180,255,.5)', 11, 600); g.textAlign = 'left'; } });
      cat.bright.forEach(([i, de, eng]) => { if (cat.mag[i] > (deg > 16 ? 2.6 : 1.4) || S[i * 3 + 1] < 0.02) return; const p = at(S, i * 3); if (inside(p)) label(en ? eng : de, p[0] + 8, p[1] + 4, 'rgba(226,234,255,.72)'); });
    }
    const picks = rep?.picks.map(p => p.id) || [];
    const used = [];
    const free = (x, y, w) => { const r = [x, y - 12, x + w, y + 4]; if (used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) return false; used.push(r); return true; };
    [...place3d.dso].sort((a, b) => (b.id === view.sel?.id) - (a.id === view.sel?.id) || picks.includes(b.id) - picks.includes(a.id)).forEach(o => {
      const chosen = view.sel?.id === o.id;
      if (!chosen && place3d.fotos.some(f => hypot((f.ra - o.ra) * cos(o.dec * RAD), f.dec - o.dec) < f.grad / 2)) return; // dort hängt schon ein eigenes Foto
      if (o.v[1] < 0.02 || !(chosen || picks.includes(o.id) || deg > 20)) return;
      const p = at(o.v);
      if (!inside(p)) return;
      const r = max(6, o.size / 120 * deg);
      g.strokeStyle = o.type === 'em' ? '#ff8fa8' : o.type === 'gal' ? '#c4b2ff' : '#8fd8ff';
      g.globalAlpha = chosen ? 1 : 0.65;
      g.lineWidth = chosen ? 2 : 1.3;
      g.setLineDash([4, 4]);
      g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.stroke();
      g.setLineDash([]);
      const f = field();
      if (chosen) {
        if (f) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.2; g.strokeRect(p[0] - f[0] * deg / 2, p[1] - f[1] * deg / 2, f[0] * deg, f[1] * deg); }
        else { g.beginPath(); g.arc(p[0], p[1], r + 6, 0, 7); g.stroke(); }
      }
      const lx = p[0] + (chosen && f ? max(r, f[0] * deg / 2) : r) + 8;
      if ((chosen || deg > 12) && free(lx, p[1] + 4, o.name.length * 7.2)) label(o.name, lx, p[1] + 4, chosen ? '#fff' : 'rgba(255,214,224,.85)', 12.5, 650);
      g.globalAlpha = 1;
      hits.push({ o, p });
    });
    if (scope) {
      const p = at(scopeAt(scope));
      if (inside(p)) {
        const f = field();
        const w = max(11, f ? f[0] * deg / 2 : 0);
        const h = max(11, f ? f[1] * deg / 2 : 0);
        g.strokeStyle = '#ffd34d';
        g.lineWidth = 2;
        g.strokeRect(p[0] - w, p[1] - h, w * 2, h * 2);
        g.beginPath();
        [[-1, 0, w], [1, 0, w], [0, -1, h], [0, 1, h]].forEach(([a, b, q]) => { g.moveTo(p[0] + a * q, p[1] + b * q); g.lineTo(p[0] + a * (q + 9), p[1] + b * (q + 9)); });
        g.stroke();
        label(scope.slewing ? t('Teleskop fährt', 'Telescope moving') : t('Teleskop', 'Telescope'), p[0] - w, p[1] - h - 14, '#ffd34d', 13, 700);
      }
    }
    // Boden unter dem Horizont
    const low = H / 2 + tan(look.pitch) * fy + oy;
    if (low < H) {
      const f = g.createLinearGradient(0, low - 30, 0, low + 50);
      f.addColorStop(0, 'rgba(8,12,26,0)');
      f.addColorStop(0.5, '#0a1022');
      f.addColorStop(1, '#070b18');
      g.fillStyle = f;
      g.fillRect(0, low - 30, W, H - low + 30);
    }
    // Himmelsrichtungen am Horizont
    [['S', 0], [t('SW', 'SW'), 45], ['W', 90], ['NW', 135], ['N', 180], [t('NO', 'NE'), 225], [t('O', 'E'), 270], [t('SO', 'SE'), 315]].forEach(([n, a]) => {
      const p = at(world({ alt: 0.035, az: a * RAD }));
      if (!inside(p)) return;
      g.textAlign = 'center';
      label(n, p[0], p[1], n.length === 1 ? '#ffd68a' : 'rgba(255,214,138,.6)', n.length === 1 ? 17 : 12, 750);
      g.textAlign = 'left';
    });
  };

  // ── Ansicht "Sterne": hinter dem Haus stehen, darüber der Himmel ─────────
  let rep = null;
  const root = document.getElementById('hp-3d-root');
  const dock = document.getElementById('top-overlay');
  const svg = p => `<svg class="n3-i" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const STAR = svg('<path d="M12 3.500l2 6.500 6.500 2-6.500 2-2 6.500-2-6.500-6.500-2 6.500-2z"/><path d="M19 3v3M17.500 4.500h3"/>');
  const btn = document.createElement('button');
  const bar = document.createElement('section');
  const $ = s => bar.querySelector(s);
  let cam = null;
  let fly = null;
  const look = { yaw: 0, pitch: 0.6, fov: 62 };
  const NEAR = () => (fotos.length ? 1.5 : 8); // in eigene Fotos darf man weit hinein
  const aim = o => ({ yaw: atan2(-o.v[0], -o.v[2]), pitch: asin(o.v[1]) });
  const turnTo = (to, ms = 1100) => {
    const dy = atan2(sin(to.yaw - look.yaw), cos(to.yaw - look.yaw));
    fly = { t: performance.now(), ms, a: { ...look }, b: { yaw: look.yaw + dy, pitch: to.pitch, fov: to.fov ?? look.fov } };
    window.HomePlanFast?.wake(ms + 300);
  };
  let fold = null; // klappt das Fenster ein und aus
  const info = o => {
    const tip = $('.as-sel');
    if (!o) { tip.innerHTML = `<span>${t('Ziehen: umsehen. Mit zwei Fingern oder dem Mausrad: näher ran. Antippen zeigt, was es ist.', 'Drag to look around. Pinch or scroll to zoom. Tap to identify.')}</span>`; return; }
    const alt = Math.round(o.alt / RAD);
    if (o.kind === 'foto') {
      tip.innerHTML = '<b></b><span></span><div class="as-links"></div><div class="as-fit"></div>';
      tip.children[0].textContent = o.name;
      tip.children[1].textContent = [o.info, alt > 0 ? t(`${alt}° hoch`, `${alt}° up`) : t('gerade unter dem Horizont', 'below the horizon'), t(`${o.grad.toFixed(1).replace('.', ',')}° breit`, `${o.grad.toFixed(1)}° wide`)].filter(Boolean).join(', ');
      tip.children[2].innerHTML = `<button type="button" data-as="foto">${t('Foto ansehen', 'View photo')}</button><button type="button" data-as="fit">${t('Ausrichten', 'Align')}</button>`;
      return;
    }
    const extra = o.kind === 'moon' ? `${Math.round(o.lit * 100)} % ${o.waxing ? t('beleuchtet, zunehmend', 'lit, waxing') : t('beleuchtet, abnehmend', 'lit, waning')}` : o.kind === 'dso' ? `${o.id}, ${{ em: t('Leuchtnebel', 'emission nebula'), gal: t('Galaxie', 'galaxy'), ref: t('Sternhaufen mit Nebel', 'cluster with nebula'), cl: t('Sternhaufen', 'star cluster') }[o.type]}` : t('Planet', 'planet');
    const f = field();
    const fit = o.kind === 'dso' && f ? (o.size / 60 > f[0] * 1.15 ? t('Größer als dein Bildfeld.', 'Larger than your frame.') : o.size / 60 < f[0] * 0.12 ? t('Klein in deinem Bildfeld.', 'Small in your frame.') : t('Passt gut in dein Bildfeld (weißer Rahmen).', 'Fits your frame well (white box).')) : '';
    tip.innerHTML = `<b>${o.name}</b><span>${extra}, ${alt > 0 ? t(`${alt}° hoch`, `${alt}° up`) : t('gerade unter dem Horizont', 'below the horizon')}. ${fit}</span>`;
  };
  const select = o => {
    view.sel = o;
    info(o);
    document.dispatchEvent(new CustomEvent('hp-star', { detail: o })); // für js/modern-nina.js
    bar.querySelectorAll('[data-dso]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dso === o?.id)));
    last = '';
    window.HomePlanFast?.wake();
  };
  const setT = (T, live) => {
    view.T = T;
    view.live = live;
    sky.time = live ? null : T;
    $('.as-when').textContent = `${clock(T)}${live ? t(' (jetzt)', ' (now)') : ''}`;
    const i = $('input');
    if (rep) { i.value = String((T - rep.from) / (rep.to - rep.from) * 1000); bar.style.setProperty('--tm', `${max(0, min(100, i.value / 10))}%`); }
    $('[data-as="now"]').hidden = live;
    if (view.sel?.kind === 'foto' && cat) { // nah dran: mitdrehen, sonst wandert das Foto aus dem Bild
      const was = aim(view.sel);
      compute(T);
      const fresh = place3d.fotos.find(f => f.id === view.sel.id);
      if (fresh) { view.sel = fresh; if (look.fov < 30 && !fly) { const to = aim(fresh); look.yaw += atan2(sin(to.yaw - was.yaw), cos(to.yaw - was.yaw)); look.pitch += to.pitch - was.pitch; } }
    } else if (view.sel && cat) { compute(T); const s = view.sel; const fresh = s.kind === 'dso' ? place3d.dso.find(d => d.id === s.id) : s.kind === 'moon' ? place3d.moon : place3d.planets.find(p => p.k === s.k); if (fresh) { view.sel = fresh; info(fresh); } }
    window.HomePlanFast?.wake();
  };
  const paintNight = () => {
    const c = $('canvas');
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !rep) return;
    const r = min(2, devicePixelRatio || 1);
    c.width = w * r; c.height = h * r;
    const g = c.getContext('2d');
    g.scale(r, r);
    const n = rep.all.length;
    rep.all.forEach((s, i) => {
      const x = i / n * w;
      const f = max(0, min(1, (s.sun + 18) / 18));
      g.fillStyle = `rgb(${Math.round(22 + 70 * f)} ${Math.round(30 + 80 * f)} ${Math.round(74 + 90 * f)})`;
      g.fillRect(x, 0, w / n + 1, h);
      if (s.cloud !== null) { const q = s.cloud / 100 * (h - 6); g.fillStyle = 'rgba(200,210,230,.55)'; g.fillRect(x, h - q, w / n + 1, q); }
      if (s.moon) { g.fillStyle = `rgba(255,232,170,${0.35 + s.moon * 0.6})`; g.fillRect(x, 0, w / n + 1, 4); }
    });
    if (rep.clear && rep.hrs >= 1) { const a = (rep.clear[0] - rep.from) / (rep.to - rep.from) * w; const b = min(w, (rep.clear[1] - rep.from) / (rep.to - rep.from) * w); g.strokeStyle = '#4ade80'; g.lineWidth = 2; g.strokeRect(a + 1, 1, b - a - 2, h - 2); }
    $('.tm-scale').innerHTML = Array.from({ length: 5 }, (_, i) => `<span>${clock(rep.from + (rep.to - rep.from) * i / 4)}</span>`).join('');
  };
  const fill = () => {
    const w = words(rep);
    bar.dataset.light = rep.light;
    $('.as-head b').textContent = w.head;
    $('.as-head span').textContent = w.text;
    $('.as-picks').innerHTML = fotos.slice(0, 24).map(f => `<button type="button" class="is-foto" data-foto="${f.id}"><img alt="" src="${f.klein}"><span></span></button>`).join('') + rep.picks.map(p => `<button type="button" data-dso="${p.id}" aria-pressed="false">${p.name}<small>${Math.round(p.top)}°</small></button>`).join('');
    $('.as-picks').querySelectorAll('.is-foto span').forEach((s, i) => { s.textContent = fotos[i].name; });
    paintNight();
  };
  // Zum eigenen Foto fliegen und so nah ran, dass es das Bild füllt
  const showFoto = id => {
    const f = fotos.find(x => x.id === id);
    if (!view.on || !f) return;
    if (place(f.ra, f.dec, view.T).alt < 0.12) {
      let best = { a: -9 };
      for (let T = rep.from; T <= rep.to; T += STEP) { const a = place(f.ra, f.dec, T).alt; if (a > best.a) best = { a, T }; }
      if (best.a < 0.08) { window.showToast?.(t('Dieses Ziel kommt heute Nacht nicht über den Horizont', 'This target does not rise tonight')); return; }
      setT(best.T, false);
    }
    compute(view.T);
    const o = place3d.fotos.find(x => x.id === id);
    select(o);
    const box = document.getElementById('canvas-container');
    const high = hypot(f.grad, f.grad * f.h / f.b) * 1.3;
    if (view.move) view.move.ms = 1;
    turnTo({ ...aim(o), fov: max(2, min(50, high / min(1, box.clientWidth / box.clientHeight))) }, 3200);
  };
  // Mehrfach tippen, während das 3D-Haus noch lädt, startet nur einmal
  let entering = null;
  const enter = id => (entering ||= begin(id).finally(() => { entering = null; }));
  async function begin(id) {
    if (view.on && document.body.dataset.tab !== 'v5') exit();
    if (view.on) return;
    if (document.body.dataset.tab !== 'v5') document.querySelector('.nav button[data-view="v5"]')?.click();
    // data-tab zieht erst einen Moment nach dem Tipp nach
    for (let i = 0; i < 40 && document.body.dataset.tab !== 'v5'; i++) await new Promise(r => setTimeout(r, 50));
    const until = Date.now() + 90000; // ältere Tablets brauchen für das 3D-Haus lange
    while (Date.now() < until && document.body.dataset.tab === 'v5' && !(typeof camera !== 'undefined' && document.getElementById('hp-3d-loading')?.classList.contains('done'))) await new Promise(r => setTimeout(r, 100));
    if (document.body.dataset.tab !== 'v5') return; // inzwischen woanders hingegangen
    if (typeof camera === 'undefined') { window.showToast?.(t('Das 3D-Haus konnte nicht geladen werden', 'Could not load the 3D house')); return; }
    window.HomePlanTime?.exit();
    window.HomePlanPreview?.exit();
    if (window.HouseEditor?.state?.active) window.HouseEditor.toggle(false);
    if (typeof fpvMode !== 'undefined' && fpvMode) window.toggleFPVMode(false);
    window.closeControlCard?.();
    await Promise.all([catalog().catch(() => {}), Promise.race([sky.weather(), new Promise(r => setTimeout(r, 5000))]).catch(() => {})]);
    if (document.body.dataset.tab !== 'v5') return;
    if (!cat) return window.showToast?.(t('Die Sterne konnten nicht geladen werden', 'Could not load the stars'));
    cam = { p: camera.position.clone(), q: camera.quaternion.clone(), t: controls.target.clone(), fov: camera.fov, enabled: controls.enabled };
    controls.enabled = false;
    rep = report();
    view.on = sky.astro = true;
    document.body.classList.add('n3-astro');
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    bar.hidden = false;
    const now = Date.now();
    const dark = sky.sun(now).alt / RAD < -9;
    select(null);
    // Tagsüber gleich in die nächste dunkle Stunde springen
    setT(dark ? now : (rep.clear?.[0] ?? rep.dark[0]?.T ?? (rep.from + rep.to) / 2), dark);
    fill();
    fold(matchMedia('(max-width: 700px)').matches);
    compute(view.T);
    const first = place3d.dso.find(o => o.id === (id || rep.picks[0]?.id));
    const to = first && first.v[1] > 0.1 ? aim(first) : { yaw: PI, pitch: 0.7 };
    const e = new THREE.Euler().setFromQuaternion(cam.q, 'YXZ');
    Object.assign(look, { yaw: e.y, pitch: e.x, fov: camera.fov });
    const house = new THREE.Box3();
    (window.windowShutters || []).forEach(w => house.expandByPoint(new THREE.Vector3(w.cx, 0, w.cz)));
    if (house.isEmpty()) house.expandByPoint(cam.t);
    const size = house.getSize(new THREE.Vector3());
    view.hub = { c: house.getCenter(new THREE.Vector3()), r: max(9, hypot(size.x, size.z) * 0.95) };
    cam.grid = groundGrid.visible;
    groundGrid.visible = false;
    view.move = { a: cam.p.clone(), t: performance.now(), ms: matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 2200 };
    turnTo({ yaw: to.yaw, pitch: 0.2, fov: 66 }, view.move.ms);
    if (id && first) select(first);
  }
  function exit() {
    if (!view.on) return;
    view.on = sky.astro = false;
    sky.time = null;
    view.move = fly = null;
    document.body.classList.remove('n3-astro');
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
    bar.hidden = true;
    groundGrid.visible = cam.grid;
    window.HomePlanTime?.frame?.(false);
    camera.position.copy(cam.p);
    camera.fov = cam.fov;
    camera.rotation.order = 'XYZ';
    camera.updateProjectionMatrix();
    controls.target.copy(cam.t);
    controls.enabled = cam.enabled;
    controls.update();
    place3d.T = 0;
    last = '';
    if (typeof updateLabels === 'function') updateLabels(true);
    window.HomePlanFast?.wake();
  }
  // Kamera der Sternansicht, Aufruf aus der Bildschleife in js/animations-fpv.js
  const move = () => {
    const ease = k => 1 - (1 - k) ** 3;
    if (document.body.dataset.tab !== 'v5' || document.body.classList.contains('n-locked')) return exit();
    if (view.live && Date.now() - view.T > 20000) setT(Date.now(), true);
    if (fly) { const k = min(1, (performance.now() - fly.t) / fly.ms); ['yaw', 'pitch', 'fov'].forEach(n => { look[n] = fly.a[n] + (fly.b[n] - fly.a[n]) * ease(k); }); if (k >= 1) fly = null; }
    // Die Kamera kreist beim Umsehen mit, so bleibt das Haus unter dem Himmel im Bild
    const hub = view.hub;
    camera.position.set(hub.c.x + sin(look.yaw) * hub.r, 5.2, hub.c.z + cos(look.yaw) * hub.r);
    if (view.move) { const k = min(1, (performance.now() - view.move.t) / view.move.ms); camera.position.lerpVectors(view.move.a, camera.position.clone(), ease(k)); if (k >= 1) view.move = null; }
    if (camera.fov !== look.fov) { camera.fov = look.fov; camera.updateProjectionMatrix(); }
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
  };

  // Anderer Reiter: gleich beenden. Die Bildschleife ruht dort und würde es nicht merken, dann ginge der nächste Aufruf ins Leere
  new MutationObserver(() => { if (view.on && document.body.dataset.tab !== 'v5') exit(); }).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });

  if (root && dock) {
    btn.type = 'button';
    btn.id = 'btn-stars';
    btn.className = 'dock-btn';
    btn.title = t('Der echte Sternenhimmel über deinem Zuhause', 'The real night sky above your home');
    btn.innerHTML = `<span class="btn-icon">${STAR}</span><span class="btn-text">${t('Sterne', 'Stars')}</span>`;
    dock.querySelector('.n3-menu')?.prepend(btn);
    btn.addEventListener('click', () => (view.on ? exit() : enter()));
    bar.className = 'n3-time n3-stars';
    bar.hidden = true;
    bar.setAttribute('aria-label', t('Sternenhimmel', 'Night sky'));
    bar.innerHTML = `
      <div class="as-head"><i class="as-dot" aria-hidden="true"></i><div><b></b><span></span></div><button type="button" class="as-fold" data-as="fold"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><button type="button" class="tm-now" data-as="exit">${t('Fertig', 'Done')}</button></div>
      <div class="as-picks" role="group" aria-label="${t('Gute Ziele', 'Good targets')}"></div>
      <div class="as-sel" role="status"></div>
      <div class="as-row"><b class="as-when"></b><button type="button" data-as="now" hidden>${t('Jetzt', 'Now')}</button><button type="button" data-as="lines" aria-pressed="true">${t('Sternbilder', 'Constellations')}</button></div>
      <div class="tm-track"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="1000" aria-label="${t('Uhrzeit in der Nacht', 'Time of night')}"></div>
      <div class="tm-scale" aria-hidden="true"></div>
      <div class="tm-hint"><i class="is-cloud"></i>${t('Wolken', 'Clouds')}<i class="is-moon"></i>${t('Mond', 'Moon')}<i class="is-clear"></i>${t('Beste Zeit', 'Best time')}</div>`;
    root.append(bar);
    // Einklappen: Pfeil, Tippen auf den Kopf oder Wischen nach unten. Am Handy startet das Fenster klein
    fold = on => {
      bar.classList.toggle('is-fold', on);
      const b = $('.as-fold');
      b.setAttribute('aria-expanded', String(!on));
      b.setAttribute('aria-label', on ? t('Ziele und Uhrzeit zeigen', 'Show targets and time') : t('Einklappen', 'Collapse'));
      if (!view.on) return;
      if (!on) paintNight();
      window.HomePlanTime?.frame?.(true, bar);
      window.HomePlanFast?.wake();
    };
    let from = null;
    bar.addEventListener('pointerdown', e => { from = e.target.closest(bar.classList.contains('is-fold') ? '.as-head, .as-sel' : '.as-head') && !e.target.closest('button, input') ? e.clientY : null; });
    addEventListener('pointercancel', () => { from = null; });
    addEventListener('pointerup', e => {
      if (from === null) return;
      const d = e.clientY - from;
      from = null;
      fold(d > 24 ? true : d < -24 ? false : !bar.classList.contains('is-fold'));
    });
    bar.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.as === 'exit') exit();
      else if (b.dataset.as === 'fold') fold(!bar.classList.contains('is-fold'));
      else if (b.dataset.foto) showFoto(Number(b.dataset.foto));
      else if (b.dataset.as === 'foto') window.HomePlanFotos?.large(view.sel.id);
      else if (b.dataset.as === 'fit') { const x = $('.as-fit'); if (x.firstChild) x.replaceChildren(); else window.HomePlanFotos?.adjust(x, view.sel); window.HomePlanTime?.frame?.(true, bar); }
      else if (b.dataset.as === 'now') setT(Date.now(), true);
      else if (b.dataset.as === 'lines') { view.lines = !view.lines; b.setAttribute('aria-pressed', String(view.lines)); last = ''; } else if (b.dataset.dso) {
        const p = rep.picks.find(x => x.id === b.dataset.dso);
        if (place(p.ra, p.dec, view.T).alt < 0.15) setT(p.at, false);
        compute(view.T);
        const o = place3d.dso.find(x => x.id === p.id);
        select(o);
        turnTo({ ...aim(o), fov: field() ? 22 : 34 });
      }
    });
    $('input').addEventListener('input', e => setT(rep.from + (rep.to - rep.from) * e.target.value / 1000, false));
    addEventListener('resize', () => { if (view.on) setTimeout(() => { paintNight(); window.HomePlanTime?.frame?.(true, bar); }, 100); });
    document.addEventListener('keydown', e => { if (view.on && e.key === 'Escape') { e.stopImmediatePropagation(); exit(); } }, true);

    // Umsehen, näher ran, antippen
    const stage = document.getElementById('canvas-container');
    const fingers = new Map();
    let tap = null;
    const grab = e => view.on && !e.target.closest?.('.n3-time');
    stage.addEventListener('pointerdown', e => {
      if (!grab(e)) return;
      e.stopPropagation();
      if (e.pointerType === 'mouse') { fingers.clear(); if (e.button) return; }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      tap = fingers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
      fly = null;
      view.move && (view.move.ms = 1);
    }, true);
    // Maustaste nicht mehr gedrückt, aber das Loslassen ging verloren (z. B. außerhalb des Fensters)
    addEventListener('blur', () => fingers.clear());
    addEventListener('pointermove', e => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      if (!view.on || (e.pointerType === 'mouse' && !(e.buttons & 1))) { fingers.delete(e.pointerId); tap = null; return; }
      const old = [...fingers.values()].map(v => [...v]);
      const k = look.fov * RAD / stage.clientHeight;
      const dx = e.clientX - f[0];
      const dy = e.clientY - f[1];
      f[0] = e.clientX; f[1] = e.clientY;
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        look.fov = max(NEAR(), min(85, look.fov * hypot(old[0][0] - old[1][0], old[0][1] - old[1][1]) / max(20, hypot(a[0] - b[0], a[1] - b[1]))));
      } else {
        look.yaw += dx * k / max(0.35, cos(look.pitch));
        look.pitch = max(-0.5, min(1.5, look.pitch + dy * k));
      }
      if (tap && hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
    });
    ['pointerup', 'pointercancel'].forEach(n => addEventListener(n, e => {
      if (!fingers.delete(e.pointerId) || !view.on || !tap || n === 'pointercancel') return;
      const b = stage.getBoundingClientRect();
      const near = hits.map(h => ({ ...h, d: hypot(h.p[0] - (e.clientX - b.left), h.p[1] - (e.clientY - b.top)) })).sort((x, y) => x.d - y.d)[0];
      select(near && near.d < 34 ? near.o : null);
      tap = null;
    }, true)); // vor dem stopPropagation unten, sonst bleibt der Himmel an der Maus kleben
    // Türen und Geräte sollen beim Umsehen nicht reagieren
    ['pointerup', 'click'].forEach(n => stage.addEventListener(n, e => { if (grab(e) && e.target.tagName === 'CANVAS') e.stopPropagation(); }, true));
    stage.addEventListener('wheel', e => { if (!grab(e)) return; e.preventDefault(); e.stopPropagation(); look.fov = max(NEAR(), min(85, look.fov * (1 + e.deltaY * 0.0011))); }, { capture: true, passive: false });
  }

  // ── Astro-Ampel auf der Startseite ──────────────────────────────────────
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'n-astro';
  card.hidden = true;
  card.addEventListener('click', e => { e.stopPropagation(); enter(); });
  const known = () => { const c = sky.coords(); return !(c.lat === 51.16 && c.lon === 10.45); };
  // Gemeinsame Astro-Karte der Startseite: Himmel heute Nacht, daneben das Teleskop (modern-astro.js oder modern-nina.js)
  const box2 = document.createElement('div');
  box2.className = 'card n-astrobox';
  box2.innerHTML = `<h2><span>Astro</span></h2><div class="na-row"></div>`;
  const slot = el => {
    const grid = document.querySelector('.dash-main .view[data-view="v0"] > .grid');
    const row = box2.querySelector('.na-row');
    if (el.parentElement !== row) { if (el === card) row.prepend(el); else row.append(el); }
    if (grid && box2.parentElement !== grid) (grid.querySelector(':scope > .k-summary2') || grid.lastElementChild)?.after(box2);
    box2.hidden = ![...row.children].some(x => !x.hidden);
  };
  // Kleiner Himmel mit dem Mond, wie er heute aussieht
  // Wolken als Bild, auch für js/modern-plan.js. course: Bedeckung (0 bis 1) an der Stelle x, weich über die Zeit
  const rand = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Wolkenbank: runde Buckel entlang der Höhe top(x), darunter gefüllt
  const bank = (top, w, h, size, rnd, fill, opacity) => {
    let x = -size * rnd();
    let d = `M${x.toFixed(1)} ${h + 4}V${top(x).toFixed(1)}`;
    while (x < w + size) { const s = size * (0.65 + rnd() * 0.7); x += s; d += `A${(s * 0.56).toFixed(1)} ${(s * 0.5).toFixed(1)} 0 0 1 ${x.toFixed(1)} ${top(x).toFixed(1)}`; }
    return `<path d="${d}V${h + 4}Z" fill="${fill}" opacity="${opacity}"/>`;
  };
  const course = (pts, from, to, w) => x => {
    const T = from + max(0, min(1, x / w)) * (to - from);
    let q = 0;
    let k = 0;
    pts.forEach(s => { const g = Math.exp(-(((s.T - T) / 1500000) ** 2)); q += s.c * g; k += g; });
    return (k > 1e-6 ? q / k : pts.reduce((m, s) => (Math.abs(s.T - T) < Math.abs(m.T - T) ? s : m)).c) / 100;
  };
  const skyline = m => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dots = Array.from({ length: 90 }, () => `<circle cx="${(rnd() * 600).toFixed(0)}" cy="${(rnd() * 170).toFixed(0)}" r="${(0.5 + rnd() ** 4 * 1.7).toFixed(1)}" opacity="${(0.35 + rnd() * 0.65).toFixed(2)}"/>`).join('');
    const more = moon(Date.now() + 864e5).lit > moon(Date.now()).lit;
    const k = m.lit;
    const R = 25;
    const lune = `<g transform="translate(540 46) rotate(-18)${more ? '' : ' scale(-1 1)'}"><circle r="${R}" fill="#26335f"/><path d="M0 ${-R}A${R} ${R} 0 0 1 0 ${R}A${(R * Math.abs(1 - 2 * k)).toFixed(1)} ${R} 0 0 ${k < 0.5 ? 0 : 1} 0 ${-R}" fill="#fff3cf"/></g>`;
    return `<svg class="na-sky" viewBox="0 0 600 170" preserveAspectRatio="xMaxYMin slice" aria-hidden="true"><g fill="#fff">${dots}</g>${lune}</svg>`;
  };
  // Countdown an guten Tagen: aufbauen, warten, wie lange noch klar. Aufbauen eine Stunde vorher, damit das Teleskop auskühlt
  let go = null;
  const span = ms => { const m = Math.max(1, Math.round(ms / 60000)); const h = Math.floor(m / 60); return h ? t(`${h} Std.${m % 60 ? ` ${m % 60} Min.` : ''}`, `${h} h${m % 60 ? ` ${m % 60} min` : ''}`) : t(`${m} Min.`, `${m} min`); };
  const countdown = (g, now) => {
    if (!g || now >= g.clear[1]) return '';
    if (now >= g.clear[0]) return t(`Noch ${span(g.clear[1] - now)} klar`, `Clear for ${span(g.clear[1] - now)}`);
    const build = max(g.clear[0] - 3600000, g.from - 1800000);
    if (now >= build) return t(`Jetzt aufbauen, klar in ${span(g.clear[0] - now)}`, `Set up now, clear in ${span(g.clear[0] - now)}`);
    return build - now < 12 * 3600000 ? t(`In ${span(build - now)} aufbauen`, `Set up in ${span(build - now)}`) : '';
  };
  const tick = () => {
    const el = card.querySelector('.na-go');
    if (!el) return;
    const text = countdown(go, Date.now());
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
    card.classList.toggle('is-go', Boolean(text));
  };
  const paintCard = r => {
    const w = words(r);
    card.dataset.light = r.light;
    // Wolken über die Nacht, links Abend, rechts Morgen: wo sie hoch stehen, ist zu
    const l = r.all.filter(s => s.cloud !== null);
    let veil = '';
    if (l.length > 5) {
      const at = course(l.map(q => ({ T: q.T, c: q.cloud })), l[0].T, l.at(-1).T, 600);
      const y = x => 178 - at(x) * 138;
      const rnd = rand(41);
      veil = `<svg class="na-veil" viewBox="0 0 600 170" preserveAspectRatio="none" aria-hidden="true">${bank(x => y(x) - 8, 600, 170, 62, rnd, '#4a5683', 0.4)}${bank(x => y(x) + 14, 600, 170, 50, rnd, '#3b4672', 0.52)}</svg>`;
    }
    card.innerHTML = `${skyline(r.moon)}${veil}<span class="na-txt"><small class="na-kick"><i class="as-dot" aria-hidden="true"></i>${t('Himmel', 'Sky')}</small><b>${w.head}</b><small>${w.text}</small></span><span class="na-go" hidden></span>`;
    go = r.light === 'green' && r.clear ? { from: r.from, clear: r.clear } : null;
    tick();
    card.hidden = !cfg.card || !known() || r.light === 'none';
    slot(card);
  };
  const refresh = async () => {
    if (!cfg.card || document.hidden) return;
    try { await sky.weather(); paintCard(report()); } catch { if (card.classList.contains('is-wait')) { card.hidden = true; slot(card); } }
    card.classList.remove('is-wait');
  };
  // Bis das Wetter da ist, steht der Himmel schon mit Platzhaltern an seiner Stelle
  setTimeout(() => {
    if (!cfg.card || !known() || card.innerHTML) return;
    card.classList.add('is-wait');
    card.innerHTML = `${skyline(moon(Date.now()))}<span class="na-txt"><small class="na-kick"><i class="as-dot" aria-hidden="true"></i>${t('Himmel', 'Sky')}</small><b class="sk"></b><small class="sk"></small><span class="sk-say">${t('Lädt', 'Loading')}</span></span>`;
    card.hidden = false;
    slot(card);
  }, 0);
  setTimeout(refresh, 1500);
  setInterval(refresh, 900000);
  setInterval(() => { if (!document.hidden) tick(); }, 20000);
  document.addEventListener('visibilitychange', refresh);

  // ── Einstellungen → Allgemein ───────────────────────────────────────────
  const after = document.querySelector('#mz-cfg-panel-optik > .n-north') || document.querySelector('#mz-cfg-panel-optik > .section');
  if (after) {
    const box = document.createElement('div');
    box.className = 'section n-wall n-starcfg';
    const row = (k, a, b) => `<label class="nw-row"><span><b>${a}</b><small>${b}</small></span><input type="checkbox" role="switch" data-st="${k}"${cfg[k] ? ' checked' : ''}></label>`;
    box.innerHTML = `<div class="section-title"><span>${t('Sternenhimmel', 'Night sky')}</span></div>${row('stars', t('Echte Sterne hinter dem Haus', 'Real stars behind the house'), t('Sterne, Planeten und Mond stehen wie draußen', 'Stars, planets and moon as they are outside'))}${row('card', t('Astro-Ampel auf der Startseite', 'Astro forecast on the home page'), t('Zeigt, ob die Nacht klar wird und was gut steht', 'Shows whether the night is clear and what to look at'))}`;
    box.addEventListener('change', e => {
      cfg[e.target.dataset.st] = e.target.checked;
      try { localStorage.setItem('hp_stars', JSON.stringify(cfg)); } catch {}
      last = '';
      if (cfg.card) refresh(); else { card.hidden = true; slot(card); }
      window.HomePlanFast?.wake();
    });
    after.after(box);
  }

  window.HomePlanStars = {
    rank, hoursAt, countdown,
    clouds: { rand, bank, course },
    get sight() { return sight; },
    set sight(v) { sight = { min: max(5, min(60, Number(v?.min) || 25)), zu: Array.isArray(v?.zu) ? v.zu.map(Number) : [] }; refresh(); },
    get on() { return view.on; },
    slot,
    get scope() { return scope; },
    set scope(s) { scope = s; last = ''; },
    lookAt: s => { if (view.on && s) turnTo({ ...aim({ v: scopeAt(s) }), fov: 34 }); },
    targets: DSO,
    field,
    showFoto,
    // Ziel aus dem Zielplaner: zur besten Uhrzeit hinschauen
    showTarget: (id, T) => { const o = DSO.find(x => x.id === id); if (!view.on || !o) return; if (T && place(o.ra, o.dec, view.T).alt < sight.min * RAD) setT(T, false); compute(view.T); const v = place3d.dso.find(x => x.id === id); select(v); if (view.move) view.move.ms = 1; turnTo({ ...aim(v), fov: field() ? 14 : 30 }, 2600); },
    set fotos(l) { fotos = l; place3d.T = 0; last = ''; if (view.on) fill(); },
    // Vorschau beim Ausrichten, gespeichert wird in js/modern-fotos.js
    moveFoto: (id, v) => { fotos = fotos.map(f => (f.id === id ? { ...f, ...v } : f)); place3d.T = 0; last = ''; window.HomePlanFast?.wake(); },
    refit: () => window.HomePlanTime?.frame?.(true, bar),
    // Bekanntes Ziel höchstens 1,5 Grad neben dem Teleskop
    nearest: s => DSO.map(o => ({ o, d: hypot((o.ra - s.ra) * cos(o.dec * RAD), o.dec - s.dec) })).filter(x => x.d < 1.5).sort((a, b) => a.d - b.d)[0]?.o,
    enter, exit, view: move, report, words, moon, planet, place, night,
    // Aufruf nach jedem Bild aus js/animations-fpv.js
    draw: () => { try { draw(); } catch (e) { console.error('Sterne:', e); } }
  };
})();
