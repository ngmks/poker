// Complété à la compilation par vite.config.ts.
const CACHE = 'poker-' + '__VERSION__';
const FILES = ['__FILES__'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('poker-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Les appels au relais (autre origine) ne passent jamais par le cache.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (new URL(request.url).pathname.endsWith('/version.json')) return; // toujours le réseau : sert à détecter les mises à jour
  if (request.mode === 'navigate') {
    // Réseau d'abord, 4 secondes au plus, sinon la copie gardée sur l'appareil.
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('délai dépassé')), 4000));
    event.respondWith(Promise.race([fetch(request.url, { cache: 'no-store' }), timeout]).catch(() => caches.match('./', { cacheName: CACHE })));
    return;
  }
  event.respondWith(caches.match(request, { cacheName: CACHE }).then((hit) => hit ?? fetch(request)));
});
