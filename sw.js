const CACHE_NAME = 'mafatih-m3-v38';
const CORE_ASSETS = [
  './',
  './index.html',
  './adhan.umd.min.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './fonts/noto-kufi-arabic-arabic.woff2',
  './fonts/noto-kufi-arabic-latin.woff2',
  './data/mafatih_index.json',
  './data/calendar_schedule.json'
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
  if (url.pathname.startsWith('/api/push/')) return;
  if (url.pathname.endsWith('/data/catalog_manifest.json')) return;

  const isConditional = e.request.headers.has('if-none-match') || e.request.headers.has('if-modified-since');
  const isDataRequest = url.pathname.includes('/data/') || url.pathname.startsWith('/api/mafatih/');
  const cachePromise = caches.open(CACHE_NAME);

  if (isConditional) {
    e.respondWith(
      fetch(e.request).then(res => {
        if (res && res.ok && res.status === 200) {
          const copy = res.clone();
          return cachePromise.then(c => c.put(e.request.url, copy)).catch(() => {}).then(() => res);
        }
        return res;
      }).catch(() =>
        cachePromise.then(c =>
          c.match(e.request.url).then(cached => cached || new Response('', { status: 503, statusText: 'Offline' }))
        )
      )
    );
    return;
  }

  if (isDataRequest) {
    const forceRefresh = e.request.cache === 'reload' || e.request.cache === 'no-cache';
    if (forceRefresh) {
      e.respondWith(
        fetch(e.request).then(res => {
          if (res && res.ok && res.status === 200) {
            const copy = res.clone();
            return cachePromise.then(c => c.put(e.request.url, copy)).catch(() => {}).then(() => res);
          }
          return res;
        }).catch(() =>
          cachePromise.then(c =>
            c.match(e.request.url).then(cached => cached || new Response('', { status: 503, statusText: 'Offline' }))
          )
        )
      );
      return;
    }

    e.respondWith(
      cachePromise.then(c =>
        c.match(e.request).then(cached => {
          if (cached) return cached;
          return fetch(e.request).then(res => {
            if (res && res.ok && res.status === 200) {
              const copy = res.clone();
              return c.put(e.request, copy).catch(() => {}).then(() => res);
            }
            return res;
          }).catch(() => new Response('', { status: 503, statusText: 'Offline' }));
        })
      )
    );
    return;
  }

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

self.addEventListener('push', e => {
  let payload = {};
  if (e.data) {
    try {
      payload = e.data.json();
    } catch {
      try {
        const text = e.data.text();
        if (text) payload = { body: text };
      } catch {}
    }
  }
  const title = typeof payload.title === 'string' && payload.title.trim()
    ? payload.title.trim()
    : 'مفاتيح الجنان — تنبيه وقت الصلاة';
  const body = typeof payload.body === 'string' && payload.body.trim()
    ? payload.body.trim()
    : 'حان الآن وقت الصلاة.';
  const options = {
    body,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: typeof payload.tag === 'string' && payload.tag ? payload.tag : 'mafatih-prayer-push',
    dir: 'rtl',
    lang: 'ar',
    renotify: false,
    data: {
      url: typeof payload.url === 'string' && payload.url ? payload.url : './index.html',
      prayerId: payload.prayerId || null
    }
  };
  e.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const targetUrl = (e.notification && e.notification.data && e.notification.data.url) || './index.html';
  const resolvedUrl = new URL(targetUrl, self.location.href).href;

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && typeof client.focus === 'function') {
            return client.focus();
          }
        } catch {}
      }
      if (self.clients && typeof self.clients.openWindow === 'function') {
        return self.clients.openWindow(resolvedUrl);
      }
      return undefined;
    })
  );
});
