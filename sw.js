const CACHE_NAME = 'mafatih-m3-v5';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './data/daily_weekly.json'
];
const RUNTIME_BUNDLES = [
  '/data/calendar_occasions.json',
  '/data/other_deeds.json'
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
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isRuntimeCacheable = url.origin === self.location.origin && (
    RUNTIME_BUNDLES.some(p => url.pathname.endsWith(p)) ||
    url.pathname.includes('/data/details/')
  );

  e.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (isRuntimeCacheable && res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
