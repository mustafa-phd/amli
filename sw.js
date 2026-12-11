const CACHE_NAME = 'mafatih-m3-v4';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './data/mafatih_index.json'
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
  if (url.origin !== self.location.origin) return;

  const cachePromise = caches.open(CACHE_NAME);
  const networkPromise = fetch(e.request).then(res => {
    if (res && res.ok) {
      const clone = res.clone();
      return cachePromise.then(cache => cache.put(e.request, clone)).catch(() => {}).then(() => res);
    }
    return res;
  });

  e.respondWith(
    cachePromise.then(cache =>
      cache.match(e.request).then(cached => cached || networkPromise)
    )
  );

  e.waitUntil(networkPromise.catch(() => {}));
});
