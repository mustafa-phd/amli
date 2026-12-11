const CACHE_NAME = 'mafatih-m3-v4';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  '/api/mafatih/index'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const isCacheableApi =
    url.origin === self.location.origin &&
    (url.pathname === '/api/mafatih/index' || url.pathname.startsWith('/api/mafatih/items/'));

  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (isCacheableApi && res.ok && res.status === 200) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE_NAME).then(c => c.put(e.request, copy)));
        }
        return res;
      });
    })
  );
});
