const CACHE_NAME = 'mafatih-m3-v5';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './data/mafatih_index.json'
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

function isCacheableDataPath(pathname) {
  return (
    pathname === '/api/mafatih/index' ||
    pathname.startsWith('/api/mafatih/items/') ||
    pathname.endsWith('/data/mafatih_index.json') ||
    /\/data\/items\/[^/]+\.json$/.test(pathname) ||
    /\/data\/details\/chunk_\d+\.json$/.test(pathname)
  );
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const isCacheableData =
    url.origin === self.location.origin && isCacheableDataPath(url.pathname);

  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (isCacheableData && res.ok && res.status === 200) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE_NAME).then(c => c.put(e.request, copy)));
        }
        return res;
      });
    })
  );
});
