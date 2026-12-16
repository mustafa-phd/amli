const CACHE_NAME = 'mafatih-m3-v194';
const STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1';
const DETAIL_CACHE_NAME = 'mafatih-details-v13';
const ALERT_SCHEDULE_CACHE = 'mafatih-alert-schedule-v1';
const AUDIO_CACHE_NAME = 'mafatih-audio-v1';
const ALERT_SCHEDULE_KEY = './__prayer_schedule__.json';
const ALERT_FIRED_KEY = './__prayer_fired__.json';
const DEFAULT_ALERT_CATCHUP_MS = 5 * 60 * 1000;
const PERIODIC_SYNC_TAG = 'prayer-alerts-sync';
const PRECACHE_CONCURRENCY = 4;
const OBLIGATORY_ADHAN_STATION_IDS = new Set(['subh', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
const CORE_ASSETS = [
  './index.html',
  './calendar.html',
  './library.html',
  './tracker.html',
  './settings.html',
  './assets/js/theme-boot.js?v=194',
  './assets/js/tz-date.js',
  './assets/js/astro-engine.js',
  './assets/js/sunset-boundary.js',
  './assets/js/prayer-timing.js',
  './assets/js/day-buckets.js',
  './assets/js/hijri-tools.js',
  './assets/js/worship-schedule.js',
  './assets/js/worship-engine.js',
  './assets/css/base.css?v=194',
  './assets/css/overlays.css?v=194',
  './assets/css/tasbih-shared.css?v=194',
  './assets/css/typography-controls.css?v=194',
  './assets/css/times.css?v=194',
  './assets/css/calendar.css?v=194',
  './assets/css/library.css?v=194',
  './assets/css/tracker.css?v=194',
  './assets/css/settings.css?v=194',
  './assets/js/state.js',
  './assets/js/shared-shell.js',
  './assets/js/core-app.js',
  './assets/js/pages/times.js?v=194',
  './assets/js/pages/calendar.js?v=194',
  './assets/js/pages/library.js?v=194',
  './assets/js/pages/tracker.js?v=194',
  './assets/js/pages/settings.js?v=194',
  './assets/js/location-ip.js',
  './assets/js/location-hub.js',
  './assets/js/reader.js',
  './assets/js/qibla.js',
  './assets/js/tasbih-modal.js',
  './assets/js/tracker-tasbih.js',
  './assets/js/backup.js',
  './assets/js/hijri-modal.js',
  './assets/js/adhan-audio.js',
  './assets/js/offline-details.js',
  './assets/js/provenance-popover.js',
  './assets/js/timetable-export.js?v=194',
  './assets/js/imsakiyah-modal.js',
  './assets/js/cross-tab-sync.js',
  './assets/js/notif-ui.js',
  './assets/js/deed-modal.js',
  './assets/js/collections-prefs.js',
  './assets/js/alert-sync.js?v=194',
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-512-maskable.png',
  './assets/fonts/noto-kufi-arabic-core.woff2',
  './data/mafatih_home_index.json',
  './data/mafatih_index.json',
  './data/calendar_schedule.json',
  './data/hijri_day_buckets.json',
  './data/sources_catalog.json'
];
const HTML_CLEAN_ROUTES = {
  './index.html': './',
  './calendar.html': './calendar',
  './library.html': './library',
  './tracker.html': './tracker',
  './settings.html': './settings'
};
const HTML_PAGES = [
  './index.html',
  './calendar.html',
  './library.html',
  './tracker.html',
  './settings.html'
];
const DETAIL_CHUNKS = [
  './data/details/chunk_0.json',
  './data/details/chunk_1.json',
  './data/details/chunk_2.json',
  './data/details/chunk_3.json',
  './data/details/chunk_4.json',
  './data/details/chunk_5.json',
  './data/details/chunk_6.json',
  './data/details/chunk_7.json',
  './data/details/chunk_8.json',
  './data/details/chunk_9.json',
  './data/details/chunk_10.json',
  './data/details/chunk_11.json',
  './data/details/chunk_12.json',
  './data/details/chunk_13.json',
  './data/details/chunk_14.json'
];

async function sanitizeResponse(res) {
  if (!res || !res.redirected) return res;
  const body = await res.arrayBuffer();
  const headers = new Headers(res.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}

function isImmutableStaticAsset(urlOrPath) {
  return (
    (urlOrPath.includes('/assets/fonts/') && urlOrPath.endsWith('.woff2')) ||
    (urlOrPath.includes('/assets/icons/') && urlOrPath.endsWith('.png'))
  );
}

async function precacheAssets(cache, urls) {
  const immutableCache = await caches.open(STATIC_IMMUTABLE_CACHE);
  let nextIdx = 0;

  async function precacheOne(url) {
    if (isImmutableStaticAsset(url)) {
      const existing = await immutableCache.match(url);
      if (existing && existing.ok) return;
      const res = await fetch(url, { cache: 'default' });
      if (!res || !res.ok || res.status !== 200) {
        throw new Error(`Failed to precache ${url}: ${res ? res.status : 'no response'}`);
      }
      const clean = await sanitizeResponse(res);
      if (!clean.redirected) {
        await immutableCache.put(url, clean);
      }
      return;
    }

    if (Object.hasOwn(HTML_CLEAN_ROUTES, url)) {
      let res = await fetch(HTML_CLEAN_ROUTES[url], { cache: 'no-cache' });
      if (!res || res.status === 404) {
        res = await fetch(url, { cache: 'no-cache' });
      }
      if (!res || !res.ok || res.status !== 200) {
        throw new Error(`Failed to precache ${url}: ${res ? res.status : 'no response'}`);
      }
      const clean = await sanitizeResponse(res);
      if (!clean.redirected) {
        await cache.put(url, clean);
      }
      return;
    }

    const existing = await cache.match(url);
    if (existing && existing.ok) return;
    const cacheMode = url.includes('?v=') ? 'default' : 'no-cache';
    const res = await fetch(url, { cache: cacheMode });
    if (!res || !res.ok || res.status !== 200) {
      throw new Error(`Failed to precache ${url}: ${res ? res.status : 'no response'}`);
    }
    const clean = await sanitizeResponse(res);
    if (!clean.redirected) {
      await cache.put(url, clean);
    }
  }

  async function worker() {
    while (nextIdx < urls.length) {
      const url = urls[nextIdx++];
      await precacheOne(url);
    }
  }

  const workerCount = Math.min(PRECACHE_CONCURRENCY, urls.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => precacheAssets(c, CORE_ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k =>
          k !== CACHE_NAME &&
          k !== STATIC_IMMUTABLE_CACHE &&
          k !== DETAIL_CACHE_NAME &&
          k !== ALERT_SCHEDULE_CACHE &&
          k !== AUDIO_CACHE_NAME
        )
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/data/catalog_manifest.json')) return;

  if (url.pathname.includes('/assets/audio/')) {
    e.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(cache =>
        cache.match(e.request.url).then(cached => {
          if (cached) return cached;
          return fetch(e.request).catch(() => new Response('', { status: 503, statusText: 'Offline' }));
        })
      )
    );
    return;
  }

  const isConditional = e.request.headers.has('if-none-match') || e.request.headers.has('if-modified-since');
  const isDataRequest = url.pathname.includes('/data/');
  const isDetailRequest = url.pathname.includes('/data/details/') || url.pathname.includes('/data/citations/');
  const targetCacheName = isDetailRequest ? DETAIL_CACHE_NAME : CACHE_NAME;

  const scheduleCachePut = (cacheOrPromise, key, response) => {
    const copy = response.clone();
    const write = Promise.resolve(cacheOrPromise)
      .then(c => c.put(key, copy))
      .catch(() => {});
    if (typeof e.waitUntil === 'function') e.waitUntil(write);
  };

  const networkFirstWithCache = (cacheName = targetCacheName) =>
    fetch(e.request).then(async res => {
      if (res && res.ok && res.status === 200) {
        const clean = await sanitizeResponse(res);
        if (!clean.redirected) {
          scheduleCachePut(caches.open(cacheName), e.request.url, clean);
        }
        return clean;
      }
      return res;
    }).catch(() =>
      caches.open(cacheName).then(c =>
        c.match(e.request.url).then(hit => hit || c.match(e.request.url, { ignoreSearch: true }))
      ).then(async cached => {
        if (cached) return sanitizeResponse(cached);
        return new Response('', { status: 503, statusText: 'Offline' });
      })
    );

  if (isConditional) {
    e.respondWith(networkFirstWithCache(targetCacheName));
    return;
  }

  if (isDataRequest) {
    const forceRefresh = e.request.cache === 'reload' || e.request.cache === 'no-cache';
    if (forceRefresh) {
      e.respondWith(networkFirstWithCache(targetCacheName));
      return;
    }

    e.respondWith(
      caches.open(targetCacheName).then(cache =>
        cache.match(e.request).then(async cached => {
          if (cached) return sanitizeResponse(cached);
          return fetch(e.request).then(async res => {
            if (res && res.ok && res.status === 200) {
              const clean = await sanitizeResponse(res);
              if (!clean.redirected) {
                scheduleCachePut(cache, e.request, clean);
              }
              return clean;
            }
            return res;
          }).catch(() => new Response('', { status: 503, statusText: 'Offline' }));
        })
      )
    );
    return;
  }

  const rootPath = new URL('./', self.location.href).pathname;
  const resolveHtmlCacheKey = pathname => {
    if (pathname === rootPath) return './index.html';
    for (const rel of HTML_PAGES) {
      const pagePath = new URL(rel, self.location.href).pathname;
      const cleanPath = pagePath.replace(/\.html$/, '');
      if (pathname === pagePath || pathname === cleanPath || pathname === `${cleanPath}/`) {
        return rel;
      }
    }
    return null;
  };
  const matchedHtmlKey = resolveHtmlCacheKey(url.pathname);
  const isNavDoc = e.request.mode === 'navigate' || Boolean(matchedHtmlKey);
  const isManifest = url.pathname === new URL('./manifest.json', self.location.href).pathname;
  const isStaticAsset =
    url.pathname.includes('/assets/css/') ||
    url.pathname.includes('/assets/js/') ||
    url.pathname.includes('/assets/fonts/') ||
    url.pathname.includes('/assets/icons/');
  const isImmutableAsset = isImmutableStaticAsset(url.pathname);
  const staticCacheName = isImmutableAsset ? STATIC_IMMUTABLE_CACHE : CACHE_NAME;
  const cacheKey = matchedHtmlKey || (e.request.mode === 'navigate' ? './index.html' : e.request);

  if (isStaticAsset || (!isNavDoc && !isManifest)) {
    const forceRefresh = e.request.cache === 'reload' || e.request.cache === 'no-cache';
    if (forceRefresh) {
      e.respondWith(networkFirstWithCache(staticCacheName));
      return;
    }

    e.respondWith(
      caches.open(staticCacheName).then(cache =>
        cache.match(cacheKey).then(async cached => {
          if (cached) {
            return cached.redirected ? sanitizeResponse(cached) : cached;
          }
          return fetch(e.request).then(async res => {
            if (res && res.ok && res.status === 200) {
              const clean = await sanitizeResponse(res);
              if (!clean.redirected) {
                scheduleCachePut(cache, cacheKey, clean);
              }
              return clean;
            }
            return res;
          }).catch(() =>
            (isStaticAsset ? cache.match(cacheKey, { ignoreSearch: true }) : Promise.resolve(null))
              .then(fallback => fallback ? sanitizeResponse(fallback) : new Response('', { status: 503, statusText: 'Offline' }))
          );
        })
      )
    );
    return;
  }

  const navCachePromise = caches.open(CACHE_NAME);
  const networkPromise = fetch(e.request).then(async res => {
    if (res && res.ok && res.status === 200) {
      const clean = await sanitizeResponse(res);
      if (!clean.redirected) {
        scheduleCachePut(navCachePromise, cacheKey, clean);
      }
      return clean;
    }
    return res;
  });

  e.respondWith(
    navCachePromise.then(cache =>
      cache.match(cacheKey).then(async cached => {
        if (cached) {
          return cached.redirected ? sanitizeResponse(cached) : cached;
        }
        return networkPromise.catch(() => {
          if (isNavDoc) {
            return cache.match(matchedHtmlKey || './index.html')
              .then(fallback => fallback || cache.match('./index.html'))
              .then(fallback => fallback ? sanitizeResponse(fallback) : new Response('', { status: 503, statusText: 'Offline' }));
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        });
      })
    )
  );

  e.waitUntil(networkPromise.catch(() => {}));
});

async function readAlertCacheJson(relKey) {
  try {
    const cache = await caches.open(ALERT_SCHEDULE_CACHE);
    const url = new URL(relKey, self.location.href).href;
    const res = await cache.match(url);
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function writeAlertCacheJson(relKey, value) {
  try {
    const cache = await caches.open(ALERT_SCHEDULE_CACHE);
    const url = new URL(relKey, self.location.href).href;
    await cache.put(
      url,
      new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
    );
    return true;
  } catch {
    return false;
  }
}

function formatUtcDateKey(date) {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function expandValidDayKeys(dayKeyOrKeys) {
  const out = new Set();
  const addWithWindow = raw => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw || '').trim());
    if (!m) {
      if (typeof raw === 'string' && raw.trim()) out.add(raw.trim());
      return;
    }
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const d = Number(m[3]);
    out.add(formatUtcDateKey(new Date(Date.UTC(y, mo, d - 1))));
    out.add(formatUtcDateKey(new Date(Date.UTC(y, mo, d))));
    out.add(formatUtcDateKey(new Date(Date.UTC(y, mo, d + 1))));
  };
  if (Array.isArray(dayKeyOrKeys) || dayKeyOrKeys instanceof Set) {
    for (const item of dayKeyOrKeys) {
      if (typeof item === 'string' && item.trim()) out.add(item.trim());
    }
  } else if (typeof dayKeyOrKeys === 'string' && dayKeyOrKeys.trim()) {
    addWithWindow(dayKeyOrKeys);
  }
  return Array.from(out);
}

function pruneFiredMap(fired, dayKeyOrKeys) {
  const out = {};
  if (!fired || typeof fired !== 'object') return out;
  const validKeys = expandValidDayKeys(dayKeyOrKeys);
  const prefixes = validKeys.map(k => `${k}-`);
  for (const [k, v] of Object.entries(fired)) {
    if (v && (!prefixes.length || prefixes.some(p => k.startsWith(p)))) out[k] = true;
  }
  return out;
}

let firedCacheQueue = Promise.resolve();

function enqueueFiredCacheOp(task) {
  const next = firedCacheQueue.then(task, task);
  firedCacheQueue = next.then(() => {}, () => {});
  return next;
}

async function checkScheduledAlertsInSw(nowMs = Date.now()) {
  return enqueueFiredCacheOp(async () => {
    const schedule = await readAlertCacheJson(ALERT_SCHEDULE_KEY);
    if (!schedule || !Array.isArray(schedule.stations) || !schedule.stations.length) return 0;
    const catchupMs = Number.isFinite(schedule.catchupMs) && schedule.catchupMs > 0
      ? schedule.catchupMs
      : DEFAULT_ALERT_CATCHUP_MS;
    const validKeySet = new Set(expandValidDayKeys(schedule.dayKey));
    if (Array.isArray(schedule.validDayKeys)) {
      for (const k of schedule.validDayKeys) {
        if (typeof k === 'string' && k.trim()) validKeySet.add(k.trim());
      }
    }
    for (const st of schedule.stations) {
      const m = st && typeof st.tag === 'string' ? /^(\d{4}-\d{2}-\d{2})-/.exec(st.tag) : null;
      if (m) validKeySet.add(m[1]);
    }
    const fired = pruneFiredMap(await readAlertCacheJson(ALERT_FIRED_KEY), validKeySet);
    let firedCount = 0;

    for (const st of schedule.stations) {
      if (!st || typeof st.timeMs !== 'number' || Number.isNaN(st.timeMs) || !st.tag) continue;
      const elapsed = nowMs - st.timeMs;
      if (elapsed >= 0 && elapsed <= catchupMs && !fired[st.tag]) {
        fired[st.tag] = true;
        firedCount++;
        if (self.registration && typeof self.registration.showNotification === 'function') {
          const isPreAlert = Boolean(st.isPreAlert);
          const title = isPreAlert
            ? (st.title || `مفاتيح الجنان — تذكير قبل ${st.name}`)
            : `مفاتيح الجنان — ${st.name}`;
          const body = isPreAlert
            ? (st.body || `اقترب وقت ${st.name} (${st.formattedTime})`)
            : `حان الآن وقت ${st.name} (${st.formattedTime})`;
          const isAdhanStation = !isPreAlert && OBLIGATORY_ADHAN_STATION_IDS.has(st.id);
          const clickUrl = isAdhanStation
            ? `./index.html?playAdhan=${encodeURIComponent(st.id)}`
            : './index.html';
          await self.registration.showNotification(title, {
            body,
            icon: './assets/icons/icon-192.png',
            tag: st.tag,
            dir: 'rtl',
            lang: 'ar',
            data: { url: clickUrl, stationId: st.id, stationName: st.name, isPreAlert }
          });
        }
      }
    }

    if (firedCount > 0) {
      await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
    }
    return firedCount;
  });
}

self.addEventListener('message', e => {
  const data = e && e.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SYNC_PRAYER_SCHEDULE' && data.schedule && Array.isArray(data.schedule.stations)) {
    const work = writeAlertCacheJson(ALERT_SCHEDULE_KEY, data.schedule);
    if (typeof e.waitUntil === 'function') e.waitUntil(work);
  } else if (data.type === 'MARK_PRAYER_FIRED' && (data.tag || (Array.isArray(data.tags) && data.tags.length))) {
    const incomingTags = [];
    if (Array.isArray(data.tags)) {
      for (const t of data.tags) {
        if (typeof t === 'string' && t) incomingTags.push(t);
      }
    }
    if (typeof data.tag === 'string' && data.tag && !incomingTags.includes(data.tag)) {
      incomingTags.push(data.tag);
    }
    if (!incomingTags.length) return;
    const work = enqueueFiredCacheOp(async () => {
      const existing = await readAlertCacheJson(ALERT_FIRED_KEY);
      const validKeys = new Set(expandValidDayKeys(data.validDayKeys || data.dayKey));
      for (const t of incomingTags) {
        const tagDate = /^(\d{4}-\d{2}-\d{2})-/.exec(t);
        if (tagDate) validKeys.add(tagDate[1]);
      }
      const fired = pruneFiredMap(existing, validKeys);
      for (const t of incomingTags) fired[t] = true;
      await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
    });
    if (typeof e.waitUntil === 'function') e.waitUntil(work);
  }
});

self.addEventListener('periodicsync', e => {
  if (e && e.tag === PERIODIC_SYNC_TAG) {
    e.waitUntil(checkScheduledAlertsInSw());
  }
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = (e.notification && e.notification.data) || {};
  const stationId = data.stationId || '';
  const stationName = data.stationName || '';
  const isPreAlert = Boolean(data.isPreAlert);
  const isAdhanStation = Boolean(stationId && !isPreAlert && OBLIGATORY_ADHAN_STATION_IDS.has(stationId));
  const defaultUrl = isAdhanStation
    ? `./index.html?playAdhan=${encodeURIComponent(stationId)}`
    : './index.html';
  const targetUrl = data.url || defaultUrl;
  const resolvedUrl = new URL(targetUrl, self.location.href).href;

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && typeof client.focus === 'function') {
            return Promise.resolve(client.focus()).then(focusedClient => {
              const targetClient = focusedClient || client;
              if (isAdhanStation && targetClient && typeof targetClient.postMessage === 'function') {
                try {
                  targetClient.postMessage({
                    type: 'PLAY_ADHAN',
                    prayerId: stationId,
                    stationName
                  });
                } catch {}
              }
              return targetClient;
            });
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
