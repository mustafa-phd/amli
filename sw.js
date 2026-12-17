const CACHE_NAME = 'mafatih-m3-v262';
const CACHE_VERSION = (CACHE_NAME.match(/-v(\d+)$/) || [])[1] || '';
let pendingUpgradeDetected = false;
const STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1';
const DETAIL_CACHE_NAME = 'mafatih-details-v24';
const ALERT_SCHEDULE_CACHE = 'mafatih-alert-schedule-v1';
const AUDIO_CACHE_NAME = 'mafatih-audio-v1';
const openCachePromises = new Map();
function getCache(name) {
  let p = openCachePromises.get(name);
  if (!p) {
    p = caches.open(name).catch(err => {
      openCachePromises.delete(name);
      throw err;
    });
    openCachePromises.set(name, p);
  }
  return p;
}
const ALERT_SCHEDULE_KEY = './__prayer_schedule__.json';
const ALERT_FIRED_KEY = './__prayer_fired__.json';
const DEFAULT_ALERT_CATCHUP_MS = 5 * 60 * 1000;
const PERIODIC_SYNC_TAG = 'prayer-alerts-sync';
const PRECACHE_CONCURRENCY = 4;
const OBLIGATORY_ADHAN_STATION_IDS = new Set(['subh', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
const EXCUSED_MUTE_STATION_IDS = new Set([...OBLIGATORY_ADHAN_STATION_IDS, 'imsak']);
const CORE_ASSETS = [
  './index.html',
  './aml.html',
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/fonts/noto-kufi-arabic-core.woff2',
  './assets/js/theme-boot.js?v=262',
  './assets/css/base.css?v=262',
  './assets/css/times.css?v=262',
  './assets/js/pages/times.js?v=262',
  './assets/js/state.js',
  './assets/js/core-app.js',
  './assets/js/shared-shell.js',
  './assets/js/tz-date.js',
  './assets/js/sunset-boundary.js',
  './assets/js/astro-engine.js',
  './assets/js/day-buckets.js',
  './assets/js/prayer-timing.js',
  './assets/js/worship-schedule.js',
  './assets/js/worship-engine.js',
  './assets/js/catalog-store.js',
  './assets/js/worship-history.js',
  './assets/js/search-helpers.js',
  './data/mafatih_home_index.json',
  './data/calendar_schedule.json',
  './data/hijri_day_buckets.json',
  './data/sources_catalog.json'
];
const SHARED_SHELL_ASSETS = new Set([
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/fonts/noto-kufi-arabic-core.woff2',
  './assets/js/theme-boot.js?v=262',
  './assets/css/base.css?v=262',
  './assets/js/state.js',
  './assets/js/core-app.js',
  './assets/js/shared-shell.js',
  './assets/js/tz-date.js',
  './assets/js/sunset-boundary.js',
  './assets/js/astro-engine.js'
]);
const AML_ONLY_ASSETS = new Set(['./aml.html']);
const HTML_CLEAN_ROUTES = {
  './index.html': './',
  './calendar.html': './calendar',
  './library.html': './library',
  './tracker.html': './tracker',
  './settings.html': './settings',
  './aml.html': './aml'
};
const HTML_PAGES = [
  './index.html',
  './calendar.html',
  './library.html',
  './tracker.html',
  './settings.html',
  './aml.html'
];
const SELF_ORIGIN = self.location.origin;
const ROOT_PATH = new URL('./', self.location.href).pathname;
const MANIFEST_PATH = new URL('./manifest.json', self.location.href).pathname;
const HTML_PATH_TO_KEY = (() => {
  const map = new Map([[ROOT_PATH, './index.html']]);
  for (const rel of HTML_PAGES) {
    const pagePath = new URL(rel, self.location.href).pathname;
    const cleanPath = pagePath.replace(/\.html$/, '');
    map.set(pagePath, rel);
    map.set(cleanPath, rel);
    map.set(`${cleanPath}/`, rel);
  }
  return map;
})();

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

function selectFreshInstallAssets(clientsList) {
  const list = Array.isArray(clientsList) ? clientsList : [];
  if (list.length === 0) {
    return CORE_ASSETS.filter(url => !AML_ONLY_ASSETS.has(url));
  }
  const rootPath = new URL('./', self.location.href).pathname;
  const indexPath = new URL('./index.html', self.location.href).pathname;
  const amlPath = new URL('./aml.html', self.location.href).pathname;
  const amlCleanPath = amlPath.replace(/\.html$/, '');
  let needsHome = false;
  let needsAml = false;
  for (const client of list) {
    if (!client || !client.url) continue;
    try {
      const p = new URL(client.url).pathname;
      if (p === rootPath || p === indexPath || p === `${rootPath}index`) {
        needsHome = true;
      } else if (p === amlPath || p === amlCleanPath || p === `${amlCleanPath}/`) {
        needsAml = true;
      }
    } catch {}
  }
  return CORE_ASSETS.filter(url => {
    if (SHARED_SHELL_ASSETS.has(url)) return true;
    if (AML_ONLY_ASSETS.has(url)) return needsAml;
    return needsHome;
  });
}

async function precacheAssets(cache, urls, { isUpgrade = true } = {}) {
  const immutableCache = await getCache(STATIC_IMMUTABLE_CACHE);
  let nextIdx = 0;

  async function putPrecachedResponse(targetCache, url, res) {
    if (!res || !res.ok || res.status !== 200) {
      throw new Error(`Failed to precache ${url}: ${res ? res.status : 'no response'}`);
    }
    const clean = await sanitizeResponse(res);
    if (!clean.redirected) {
      await targetCache.put(url, clean);
    }
  }

  async function precacheOne(url) {
    if (isImmutableStaticAsset(url)) {
      const existing = await immutableCache.match(url);
      if (existing && existing.ok) return;
      await putPrecachedResponse(immutableCache, url, await fetch(url, { cache: 'default' }));
      return;
    }

    if (Object.hasOwn(HTML_CLEAN_ROUTES, url)) {
      const htmlFetchOpts = isUpgrade ? { cache: 'no-cache' } : { cache: 'force-cache' };
      let res = await fetch(HTML_CLEAN_ROUTES[url], htmlFetchOpts);
      if (!res || res.status === 404) {
        res = await fetch(url, htmlFetchOpts);
      }
      await putPrecachedResponse(cache, url, res);
      return;
    }

    const existing = await cache.match(url);
    if (existing && existing.ok) return;
    const cacheMode = url.includes('?v=') ? 'default' : (isUpgrade ? 'no-cache' : 'force-cache');
    await putPrecachedResponse(cache, url, await fetch(url, { cache: cacheMode }));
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
  e.waitUntil((async () => {
    const existingKeys = await caches.keys();
    const isUpgrade = existingKeys.some(k => k.startsWith('mafatih-m3-v') && k !== CACHE_NAME);
    let urlsToPrecache = CORE_ASSETS;
    if (!isUpgrade) {
      let clientsList = [];
      try {
        if (self.clients && typeof self.clients.matchAll === 'function') {
          clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        }
      } catch {}
      urlsToPrecache = selectFreshInstallAssets(clientsList);
    }
    const c = await getCache(CACHE_NAME);
    await precacheAssets(c, urlsToPrecache, { isUpgrade });
  })());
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
        .map(k => {
          openCachePromises.delete(k);
          return caches.delete(k);
        })
    );
    if (
      self.registration &&
      self.registration.navigationPreload &&
      typeof self.registration.navigationPreload.enable === 'function'
    ) {
      try {
        await self.registration.navigationPreload.enable();
      } catch {}
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const reqUrl = e.request.url;
  if (!reqUrl.startsWith(SELF_ORIGIN)) return;

  const isAudioPath = reqUrl.includes('/assets/audio/');
  const isStaticPath =
    !isAudioPath && (
      reqUrl.includes('/assets/css/') ||
      reqUrl.includes('/assets/js/') ||
      reqUrl.includes('/assets/fonts/') ||
      reqUrl.includes('/assets/icons/')
    );

  const url = new URL(reqUrl);
  if (url.origin !== SELF_ORIGIN) return;
  if (url.pathname.endsWith('/data/catalog_manifest.json')) return;

  const offlineResponse = () => new Response('', { status: 503, statusText: 'Offline' });

  if (isAudioPath && url.pathname.includes('/assets/audio/')) {
    e.respondWith(
      getCache(AUDIO_CACHE_NAME).then(cache =>
        cache.match(reqUrl).then(cached => cached || fetch(e.request).catch(offlineResponse))
      )
    );
    return;
  }

  const isConditional = e.request.headers.has('if-none-match') || e.request.headers.has('if-modified-since');
  const isDataRequest = !isStaticPath && url.pathname.includes('/data/');
  const isDetailRequest = isDataRequest && (url.pathname.includes('/data/details/') || url.pathname.includes('/data/citations/'));
  const targetCacheName = isDetailRequest ? DETAIL_CACHE_NAME : CACHE_NAME;

  const scheduleCachePut = (cacheOrPromise, key, response) => {
    const copy = response.clone();
    const write = Promise.resolve(cacheOrPromise)
      .then(c => c.put(key, copy))
      .catch(() => {});
    if (typeof e.waitUntil === 'function') e.waitUntil(write);
  };

  const cacheResponseIfOk = async (res, cache, cacheKey) => {
    if (res && res.ok && res.status === 200) {
      const clean = await sanitizeResponse(res);
      if (!clean.redirected) scheduleCachePut(cache, cacheKey, clean);
      return clean;
    }
    return res;
  };

  const networkFirstWithCache = (cacheName = targetCacheName) =>
    fetch(e.request)
      .then(res => cacheResponseIfOk(res, getCache(cacheName), reqUrl))
      .catch(() =>
        getCache(cacheName).then(c =>
          c.match(reqUrl).then(hit => hit || c.match(reqUrl, { ignoreSearch: true }))
        ).then(cached => (cached ? sanitizeResponse(cached) : offlineResponse()))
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
      getCache(targetCacheName).then(cache =>
        cache.match(e.request).then(async cached => {
          if (cached) return sanitizeResponse(cached);
          return fetch(e.request)
            .then(res => cacheResponseIfOk(res, cache, e.request))
            .catch(offlineResponse);
        })
      )
    );
    return;
  }

  const isStaticAsset = isStaticPath && (
    url.pathname.includes('/assets/css/') ||
    url.pathname.includes('/assets/js/') ||
    url.pathname.includes('/assets/fonts/') ||
    url.pathname.includes('/assets/icons/')
  );
  const matchedHtmlKey = isStaticAsset ? null : (HTML_PATH_TO_KEY.get(url.pathname) || null);
  const isNavDoc = !isStaticAsset && (e.request.mode === 'navigate' || Boolean(matchedHtmlKey));
  const isManifest = !isStaticAsset && !isNavDoc && url.pathname === MANIFEST_PATH;
  const isImmutableAsset = isStaticAsset && isImmutableStaticAsset(url.pathname);
  const staticCacheName = isImmutableAsset ? STATIC_IMMUTABLE_CACHE : CACHE_NAME;
  const cacheKey = matchedHtmlKey || (e.request.mode === 'navigate' ? './index.html' : e.request);

  if (isStaticAsset || (!isNavDoc && !isManifest)) {
    const forceRefresh = e.request.cache === 'reload' || e.request.cache === 'no-cache';
    if (forceRefresh) {
      e.respondWith(networkFirstWithCache(staticCacheName));
      return;
    }

    const reqVersion = url.searchParams.get('v');
    const isNewerVersionedAsset = Boolean(CACHE_VERSION && reqVersion && reqVersion !== CACHE_VERSION);
    const isUnversionedJs = url.pathname.includes('/assets/js/') && !url.searchParams.has('v');
    const fetchStaticAsset = () => (isUnversionedJs ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request));

    if (isUnversionedJs && pendingUpgradeDetected) {
      e.respondWith(
        fetch(e.request, { cache: 'no-cache' })
          .then(res => (res && res.ok ? sanitizeResponse(res) : res))
          .catch(() =>
            getCache(staticCacheName)
              .then(cache => cache.match(cacheKey))
              .then(fallback => (fallback ? sanitizeResponse(fallback) : offlineResponse()))
          )
      );
      return;
    }

    e.respondWith(
      getCache(staticCacheName).then(cache =>
        cache.match(cacheKey).then(async cached => {
          if (cached) {
            return cached.redirected ? sanitizeResponse(cached) : cached;
          }
          return fetchStaticAsset()
            .then(res => {
              if (isNewerVersionedAsset && res && res.ok && res.status === 200) {
                pendingUpgradeDetected = true;
                if (self.registration && typeof self.registration.update === 'function') {
                  try { Promise.resolve(self.registration.update()).catch(() => {}); } catch {}
                }
              }
              return cacheResponseIfOk(res, cache, cacheKey);
            })
            .catch(() =>
              (isStaticAsset ? cache.match(cacheKey, { ignoreSearch: true }) : Promise.resolve(null))
                .then(fallback => (fallback ? sanitizeResponse(fallback) : offlineResponse()))
            );
        })
      )
    );
    return;
  }

  const navCachePromise = getCache(CACHE_NAME);

  if (isNavDoc) {
    const navNetworkPromise = Promise.resolve(e.preloadResponse)
      .then(preloaded => preloaded || fetch(e.request, { cache: 'no-cache' }))
      .catch(() => fetch(e.request, { cache: 'no-cache' }))
      .then(res => cacheResponseIfOk(res, navCachePromise, cacheKey));
    e.respondWith(
      navNetworkPromise.catch(() =>
        navCachePromise.then(cache =>
          cache.match(cacheKey)
            .then(fallback => fallback || cache.match(matchedHtmlKey || './index.html'))
            .then(fallback => fallback || cache.match('./index.html'))
            .then(fallback => (fallback ? sanitizeResponse(fallback) : offlineResponse()))
        )
      )
    );
    return;
  }

  const networkPromise = fetch(e.request)
    .then(res => cacheResponseIfOk(res, navCachePromise, cacheKey));

  e.respondWith(
    navCachePromise.then(cache =>
      cache.match(cacheKey).then(async cached => {
        if (cached) {
          return cached.redirected ? sanitizeResponse(cached) : cached;
        }
        return networkPromise.catch(offlineResponse);
      })
    )
  );

  e.waitUntil(networkPromise.catch(() => {}));
});

async function readAlertCacheJson(relKey) {
  try {
    const cache = await getCache(ALERT_SCHEDULE_CACHE);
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
    const cache = await getCache(ALERT_SCHEDULE_CACHE);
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

function resolveAlertClickUrl(stationId, isPreAlert) {
  const isAdhanStation = Boolean(stationId && !isPreAlert && OBLIGATORY_ADHAN_STATION_IDS.has(stationId));
  return {
    isAdhanStation,
    url: isAdhanStation ? `/?playAdhan=${encodeURIComponent(stationId)}` : '/'
  };
}

function addTagDateKeys(targetSet, tags) {
  for (const tag of tags) {
    const m = typeof tag === 'string' ? /^(\d{4}-\d{2}-\d{2})-/.exec(tag) : null;
    if (m) targetSet.add(m[1]);
  }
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
    addTagDateKeys(validKeySet, schedule.stations.map(st => st?.tag));
    const fired = pruneFiredMap(await readAlertCacheJson(ALERT_FIRED_KEY), validKeySet);
    let firedCount = 0;

    const excusedMuted = schedule.excusedMuted === true;
    for (const st of schedule.stations) {
      if (!st || typeof st.timeMs !== 'number' || Number.isNaN(st.timeMs) || !st.tag) continue;
      if (excusedMuted) {
        const baseId = (st.isPreAlert && st.baseStationId) ? st.baseStationId : st.id;
        if (EXCUSED_MUTE_STATION_IDS.has(baseId)) continue;
      }
      const elapsed = nowMs - st.timeMs;
      if (elapsed >= 0 && elapsed <= catchupMs && !fired[st.tag]) {
        fired[st.tag] = true;
        firedCount++;
        if (self.registration && typeof self.registration.showNotification === 'function') {
          const isPreAlert = Boolean(st.isPreAlert);
          const isHijriOccasion = Boolean(st.isHijriOccasion);
          const title = isPreAlert
            ? (st.title || `مفاتيح الجنان — تذكير قبل ${st.name}`)
            : (isHijriOccasion ? (st.title || 'مفاتيح الجنان — تذكير بمناسبة هجرية') : `مفاتيح الجنان — ${st.name}`);
          const body = isPreAlert
            ? (st.body || `اقترب وقت ${st.name} (${st.formattedTime})`)
            : (isHijriOccasion ? (st.body || st.name) : `حان الآن وقت ${st.name} (${st.formattedTime})`);
          const { url: defaultClickUrl } = resolveAlertClickUrl(st.id, isPreAlert || isHijriOccasion);
          const clickUrl = (isHijriOccasion && st.url) ? st.url : defaultClickUrl;
          await self.registration.showNotification(title, {
            body,
            icon: './assets/icons/icon-192.png',
            tag: st.tag,
            dir: 'rtl',
            lang: 'ar',
            data: { url: clickUrl, stationId: st.id, stationName: st.name, isPreAlert, isHijriOccasion }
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
      addTagDateKeys(validKeys, incomingTags);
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
  const { isAdhanStation, url: defaultUrl } = resolveAlertClickUrl(stationId, Boolean(data.isPreAlert));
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
