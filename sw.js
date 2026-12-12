const CACHE_NAME = 'mafatih-m3-v25';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './fonts/noto-kufi-arabic-arabic.woff2',
  './fonts/noto-kufi-arabic-latin.woff2',
  './data/mafatih_index.json',
  './data/cities.json',
  './data/calendar_schedule.json',
  './data/timing_windows.json',
  './data/sources_catalog.json',
  './data/citations_by_id.json'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(CORE_ASSETS)));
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
    if (res && res.ok && res.status === 200) {
      const copy = res.clone();
      return cachePromise.then(c => c.put(e.request, copy)).catch(() => {}).then(() => res);
    }
    return res;
  });

  e.respondWith(
    cachePromise.then(c =>
      c.match(e.request).then(cached => {
        if (cached) return cached;
        return networkPromise.catch(() => {
          if (e.request.mode === 'navigate') {
            return c.match('./index.html').then(fallback => fallback || new Response('', { status: 503, statusText: 'Offline' }));
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        });
      })
    )
  );

  e.waitUntil(networkPromise.catch(() => {}));
});
