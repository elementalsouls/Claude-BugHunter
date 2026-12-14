// Service worker : réseau d'abord (toujours la dernière version déployée),
// cache seulement en secours hors connexion. Les appels /api et les API
// externes ne sont jamais mis en cache.
const CACHE = 'trading-lab-v10';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    try {
      // no-store : on contourne aussi le cache HTTP du navigateur, la version en ligne gagne toujours
      const res = await fetch(req, { cache: 'no-store' });
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req);
      if (hit) return hit;
      throw new Error('hors connexion');
    }
  })());
});
