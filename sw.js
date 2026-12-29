// Dateien mit ?v=<Prüfsumme> ändern sich nie: einmal laden, danach aus dem Speicher (schneller Start). Alles andere kommt immer frisch vom Server.
const CACHE_NAME = 'mein-zuhause-v57';
const KEEP = 3; // so viele Fassungen je Datei bleiben liegen

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

async function store(request, response) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response);
    const same = await cache.keys(request, { ignoreSearch: true });
    await Promise.all(same.slice(0, -KEEP).map((k) => cache.delete(k)));
  } catch {} // Speicher voll oder gesperrt: dann eben ohne
}

async function versioned(event) {
  const hit = await caches.match(event.request).catch(() => null);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.status === 200) event.waitUntil(store(event.request, response.clone()));
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Nur Programm und Gestaltung mit Prüfsumme; alles andere übernimmt der Browser selbst
  if (/\/(js|css|local)\/[\w.-]+\.(js|css)$/.test(url.pathname) && /^\?v=[0-9a-f]{10}$/.test(url.search)) event.respondWith(versioned(event));
});
