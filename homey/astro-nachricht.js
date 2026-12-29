// HomeyScript: schickt am Nachmittag Bescheid, wenn sich die Nacht zum Fotografieren lohnt.
// Rechnet mit denselben Dateien wie das Dashboard. Gibt den Text zurück, sonst "zu bewölkt".
// Advanced Flow: "Die Zeit ist 16:00" > "Code ausführen, gib Text-Tag zurück" (dieses Skript)
//   > "Ergebnis enthält klar von" > "Push-Benachrichtigung senden" mit dem Tag "Ergebnis"
const DASHBOARD = 'http://IP-DEINES-HOMEY:5080';
const ZONE = 'Europe/Berlin';
const EINSTELLUNG = {
  weatherCoords: { lat: 51.16, lon: 10.45 },
  // wie in local/custom.js; sammler nur, wenn du den Astro-Sammler hast
  astro: { focal: 750, sensor: [23.5, 15.7], filters: [{ name: 'Mein Filter', kind: 'dual' }], sammler: '' }
};

// Platzhalter für alles, was nur im Browser da ist
const leer = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : k === 'length' ? 0 : leer), set: () => true, apply: () => leer, construct: () => leer });
const doc = { documentElement: { dataset: { ui: 'neu' }, lang: 'de' }, hidden: true, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createElement: () => leer, addEventListener() {}, body: leer, head: leer };
const win = { HOMEPLAN_LOCAL: EINSTELLUNG, HOMEPLAN_ZONE: ZONE, addEventListener() {} };
const hole = (url, o = {}) => fetch(url, { method: o.method, headers: o.headers });
const zeit = { timeout: () => undefined };
const los = async () => {
  for (const datei of ['modern-sky.js', 'modern-stars.js', 'modern-plan.js']) {
    const r = await fetch(`${DASHBOARD}/js/${datei}`);
    if (!r.ok) throw new Error(`${datei}: ${r.status}`);
    const lauf = new Function('window', 'document', 'localStorage', 'location', 'matchMedia', 'addEventListener', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'fetch', 'AbortSignal', 'navigator', 'MutationObserver', 'ResizeObserver', 'Image', await r.text());
    lauf(win, doc, { getItem: () => null, setItem() {} }, { protocol: 'http:', origin: DASHBOARD }, () => ({ matches: false, addEventListener() {} }), () => {}, () => 0, () => 0, () => 0, hole, zeit, {}, leer, leer, leer);
  }
  return (await win.HomePlanPlan.message()) || 'zu bewölkt';
};
return los();
