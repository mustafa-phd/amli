if (typeof Object.hasOwn !== "function") Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
const CACHE_NAME = 'amli-v21';
const CACHE_VERSION = (CACHE_NAME.match(/-v(\d+)$/) || [])[1] || '';
let pendingUpgradeDetected = false;
let upgradeConfirmed = false;
const STATIC_IMMUTABLE_CACHE = 'amli-static-v2';
const DETAIL_CACHE_NAME = 'amli-details-v2';
const ALERT_SCHEDULE_CACHE = 'amli-alerts-v2';
const AUDIO_CACHE_NAME = 'amli-audio-v2';
const openCachePromises = new Map();
const inflightAudioFetches = new Map();
let cachedIndexById = null;
let cachedSourcesById = null;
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
const DEED_CACHE_MIGRATION_MARKER_KEY = './__deed_source_migration_v1__.json';
const DEFAULT_ALERT_CATCHUP_MS = 5 * 60 * 1000;
// عند استيقاظ المتصفح للـ Service Worker متأخراً (المزامنة الدورية) تُعرض التنبيهات الفائتة خلال هذه المدة بدل إسقاطها
const BACKGROUND_LATE_ALERT_MS = 45 * 60 * 1000;
const PERIODIC_SYNC_TAG = 'prayer-alerts-sync';
const PRECACHE_CONCURRENCY = 4;
const OBLIGATORY_ADHAN_STATION_IDS = new Set(['subh', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
const EXCUSED_MUTE_STATION_IDS = new Set([...OBLIGATORY_ADHAN_STATION_IDS, 'imsak', 'iftar']);
const CORE_ASSETS = [
  './index.html',
  './aml.html',
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/favicon.svg',
  './assets/icons/sprite.svg?v=21',
  './assets/fonts/noto-kufi-arabic-core.woff2',
  './assets/js/theme-boot.min.js?v=21',
  './assets/js/skeleton-boot.min.js?v=21',
  './assets/css/base.min.css?v=21',
  './assets/css/skeleton.min.css?v=21',
  './assets/js/state.min.js',
  './assets/js/core-app.min.js',
  './assets/js/shared-shell.min.js',
  './assets/js/tz-date.min.js',
  './assets/css/times.min.css?v=21',
  './assets/js/pages/times.min.js?v=21',
  './assets/js/sunset-boundary.min.js',
  './assets/js/astro-engine.min.js',
  './assets/js/day-buckets.min.js',
  './assets/js/prayer-timing.min.js',
  './assets/js/worship-schedule.min.js',
  './assets/js/worship-engine.min.js',
  './assets/js/catalog-store.min.js',
  './data/mafatih_home_index.json',
  './data/calendar_schedule.json',
  './data/hijri_day_buckets.json',
  './data/sources_catalog.json',
  './data/offline_fallback_cities.json'
];
const SHARED_SHELL_ASSETS = new Set(CORE_ASSETS.slice(2, 15));
const AML_ONLY_ASSETS = new Set(['./aml.html']);
const HTML_CLEAN_ROUTES = {
  './index.html': './',
  './calendar.html': './calendar',
  './library.html': './library',
  './tracker.html': './tracker',
  './settings.html': './settings',
  './aml.html': './aml'
};
const HTML_PAGES = Object.keys(HTML_CLEAN_ROUTES);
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
  return new Response(body, { status: res.status, statusText: res.statusText, headers });
}

function isImmutableStaticAsset(urlOrPath) {
  return (
    (urlOrPath.includes('/assets/fonts/') && urlOrPath.endsWith('.woff2')) ||
    (urlOrPath.includes('/assets/icons/') && !urlOrPath.includes('/sprite.svg') && (urlOrPath.endsWith('.png') || urlOrPath.endsWith('.svg')))
  );
}

const DEED_CHUNK_SIZE = 50;
const CHUNK_LRU_MAX = 4;
const detailChunkLru = new Map();
const detailChunkInflight = new Map();
const citationChunkLru = new Map();
const citationChunkInflight = new Map();

function clearDetailMemos() {
  cachedIndexById = null;
  detailChunkLru.clear();
  detailChunkInflight.clear();
  citationChunkLru.clear();
  citationChunkInflight.clear();
}

function getLruChunk(lruMap, bucket) {
  if (!lruMap.has(bucket)) return undefined;
  const val = lruMap.get(bucket);
  lruMap.delete(bucket);
  lruMap.set(bucket, val);
  return val;
}

function setLruChunk(lruMap, bucket, val) {
  if (lruMap.has(bucket)) lruMap.delete(bucket);
  lruMap.set(bucket, val);
  while (lruMap.size > CHUNK_LRU_MAX) {
    const oldestKey = lruMap.keys().next().value;
    lruMap.delete(oldestKey);
  }
}

function getMemoizedChunk(lruMap, inflightMap, relPath, bucket, detailCache) {
  const cached = getLruChunk(lruMap, bucket);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = inflightMap.get(bucket);
  if (existing) return existing;
  const url = new URL(relPath, self.location.href).href;
  const req = (async () => {
    try {
      const res = await detailCache.match(url);
      if (!res || !res.ok) return null;
      const parsed = await res.clone().json();
      if (!parsed || typeof parsed !== 'object') return null;
      if (inflightMap.get(bucket) === req) {
        setLruChunk(lruMap, bucket, parsed);
      }
      return parsed;
    } catch {
      return null;
    }
  })().finally(() => {
    if (inflightMap.get(bucket) === req) {
      inflightMap.delete(bucket);
    }
  });
  inflightMap.set(bucket, req);
  return req;
}

function invalidateDataMemo(pathname) {
  if (!pathname) return;
  if (pathname.endsWith('/data/mafatih_index.json') || pathname.endsWith('/data/mafatih_home_index.json')) {
    cachedIndexById = null;
  }
  if (pathname.endsWith('/data/sources_catalog.json')) cachedSourcesById = null;
  const detailChunkMatch = pathname.match(/\/data\/details\/chunk_(\d+)\.json$/);
  if (detailChunkMatch) {
    const bucket = Number(detailChunkMatch[1]);
    detailChunkLru.delete(bucket);
    detailChunkInflight.delete(bucket);
  }
  const citChunkMatch = pathname.match(/\/data\/citations\/chunk_(\d+)\.json$/);
  if (citChunkMatch) {
    const bucket = Number(citChunkMatch[1]);
    citationChunkLru.delete(bucket);
    citationChunkInflight.delete(bucket);
  }
}

function parseIndexListToMap(list) {
  if (!Array.isArray(list)) return null;
  const map = new Map();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = Number(item.id);
    if (Number.isInteger(id) && id > 0) map.set(id, item);
  }
  return map;
}

async function getMemoizedIndexById() {
  if (cachedIndexById) return cachedIndexById;
  try {
    const fullUrl = new URL('./data/mafatih_index.json', self.location.href).href;
    let res = null;
    try {
      const detailCache = await getCache(DETAIL_CACHE_NAME);
      res = await detailCache.match(fullUrl);
    } catch {}
    if (!res || !res.ok) {
      const releaseCache = await getCache(CACHE_NAME);
      res = await releaseCache.match(fullUrl);
    }
    if (res && res.ok) {
      const map = parseIndexListToMap(await res.clone().json());
      if (map) {
        cachedIndexById = map;
        return map;
      }
    }
    const releaseCache = await getCache(CACHE_NAME);
    const homeRes = await releaseCache.match(new URL('./data/mafatih_home_index.json', self.location.href).href);
    if (homeRes && homeRes.ok) {
      return parseIndexListToMap(await homeRes.clone().json());
    }
    return null;
  } catch {
    return null;
  }
}

async function getMemoizedSourcesById() {
  if (cachedSourcesById) return cachedSourcesById;
  try {
    const cache = await getCache(CACHE_NAME);
    const res = await cache.match(new URL('./data/sources_catalog.json', self.location.href).href);
    if (!res || !res.ok) return null;
    const list = await res.clone().json();
    if (!Array.isArray(list)) return null;
    const map = new Map();
    for (const src of list) {
      if (src && typeof src === 'object' && typeof src.source_id === 'string' && src.source_id) {
        map.set(src.source_id, src);
      }
    }
    cachedSourcesById = map;
    return map;
  } catch {
    return null;
  }
}

function expandSynthesizedCitation(citation, sourcesMap) {
  if (!citation || typeof citation !== 'object') return null;
  const src = sourcesMap && typeof citation.source_id === 'string' ? sourcesMap.get(citation.source_id) : null;
  if (!src) return { ...citation };
  const expanded = {
    source_id: citation.source_id,
    source_tier: src.source_tier,
    primary_book: src.book_title,
    author: src.author,
    edition: src.edition,
    narrator: citation.narrator,
    narrator_specificity: citation.narrator_specificity,
    section: citation.section
  };
  if (citation.volume !== undefined) expanded.volume = citation.volume;
  if (citation.page !== undefined) expanded.page = citation.page;
  expanded.volume_page = citation.volume_page;
  expanded.note = citation.note;
  return expanded;
}

async function synthesizeDeedResponse(deedId, detailCache) {
  try {
    const bucket = Math.floor(deedId / DEED_CHUNK_SIZE);
    const [detailChunk, indexMap, citChunk, sourcesMap] = await Promise.all([
      getMemoizedChunk(detailChunkLru, detailChunkInflight, `./data/details/chunk_${bucket}.json`, bucket, detailCache),
      getMemoizedIndexById(),
      getMemoizedChunk(citationChunkLru, citationChunkInflight, `./data/citations/chunk_${bucket}.json`, bucket, detailCache),
      getMemoizedSourcesById()
    ]);
    const detailRecord = detailChunk && typeof detailChunk === 'object' ? detailChunk[String(deedId)] : null;
    if (!detailRecord || typeof detailRecord !== 'object') return null;

    const metaRecord = indexMap ? indexMap.get(deedId) : null;
    if (!metaRecord || typeof metaRecord !== 'object') return null;

    const citEntry = citChunk && typeof citChunk === 'object' ? (citChunk[String(deedId)] || null) : null;

    let citations = [];
    if (citEntry && Array.isArray(citEntry.citations)) {
      citations = citEntry.citations
        .map(c => expandSynthesizedCitation(c, sourcesMap))
        .filter(Boolean);
    } else if (Array.isArray(metaRecord.citations)) {
      citations = metaRecord.citations;
    }

    const bundle = {
      ...metaRecord,
      ...detailRecord,
      citations
    };
    if (citEntry && typeof citEntry.verification_status === 'string' && citEntry.verification_status) {
      bundle.verification_status = citEntry.verification_status;
    } else if (bundle.verification_status === undefined) {
      bundle.verification_status = 'pending_review';
    }

    return new Response(JSON.stringify(bundle), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-amli-synthesized': '1'
      }
    });
  } catch {
    return null;
  }
}

function selectFreshInstallAssets(clientsList) {
  const list = Array.isArray(clientsList) ? clientsList : [];
  if (list.length === 0) return CORE_ASSETS.filter(url => !AML_ONLY_ASSETS.has(url));
  let needsHome = false;
  let needsAml = false;
  for (const client of list) {
    if (!client?.url) continue;
    try {
      const key = HTML_PATH_TO_KEY.get(new URL(client.url).pathname);
      if (key === './index.html') needsHome = true;
      else if (key === './aml.html') needsAml = true;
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
    if (!clean.redirected) await targetCache.put(url, clean);
  }

  async function precacheOne(url) {
    if (isImmutableStaticAsset(url)) {
      const existing = await immutableCache.match(url);
      if (existing?.ok) return;
      await putPrecachedResponse(immutableCache, url, await fetch(url, { cache: 'default' }));
      return;
    }

    if (Object.hasOwn(HTML_CLEAN_ROUTES, url)) {
      const htmlFetchOpts = isUpgrade ? { cache: 'no-cache' } : { cache: 'force-cache' };
      let res = await fetch(HTML_CLEAN_ROUTES[url], htmlFetchOpts);
      if (!res || res.status === 404) res = await fetch(url, htmlFetchOpts);
      await putPrecachedResponse(cache, url, res);
      return;
    }

    const existing = await cache.match(url);
    if (existing?.ok) return;
    const cacheMode = url.includes('?v=') ? 'default' : (isUpgrade ? 'no-cache' : 'force-cache');
    await putPrecachedResponse(cache, url, await fetch(url, { cache: cacheMode }));
  }

  async function worker() {
    while (nextIdx < urls.length) await precacheOne(urls[nextIdx++]);
  }

  const workerCount = Math.min(PRECACHE_CONCURRENCY, urls.length);
  await Promise.all(Array.from({ length: workerCount }, worker));
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const existingKeys = await caches.keys();
    const isUpgrade = existingKeys.some(k => (k.startsWith('amli-v') || k.startsWith('mafatih-m3-v')) && k !== CACHE_NAME);
    let urlsToPrecache = CORE_ASSETS;
    if (!isUpgrade) {
      let clientsList = [];
      try {
        if (typeof self.clients?.matchAll === 'function') {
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

async function cleanupLegacyDeedCache() {
  try {
    const detailCache = await getCache(DETAIL_CACHE_NAME);
    if (typeof detailCache.match !== 'function' || typeof detailCache.keys !== 'function') return;
    const marker = await detailCache.match(DEED_CACHE_MIGRATION_MARKER_KEY);
    if (marker && marker.ok) return;
    const detailReqs = await detailCache.keys();
    const deedReqs = detailReqs.filter(req => {
      const reqUrl = typeof req === 'string' ? req : req?.url;
      if (!reqUrl) return false;
      try {
        return /\/data\/deeds\/\d+\.json$/.test(new URL(reqUrl, self.location.href).pathname);
      } catch {
        return false;
      }
    });
    let nextIdx = 0;
    async function worker() {
      while (nextIdx < deedReqs.length) {
        const req = deedReqs[nextIdx++];
        const cachedRes = await detailCache.match(req);
        if (!cachedRes || cachedRes.headers?.get?.('x-amli-deed-source') !== 'network') {
          await detailCache.delete(req);
        }
      }
    }
    const workerCount = Math.min(PRECACHE_CONCURRENCY, deedReqs.length);
    if (workerCount > 0) {
      await Promise.all(Array.from({ length: workerCount }, worker));
    }
    if (typeof detailCache.put === 'function') {
      await detailCache.put(
        DEED_CACHE_MIGRATION_MARKER_KEY,
        new Response(JSON.stringify({ v: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8' }
        })
      );
    }
  } catch {}
}

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    clearDetailMemos();
    cachedSourcesById = null;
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
    if (typeof self.registration?.navigationPreload?.enable === 'function') {
      try { await self.registration.navigationPreload.enable(); } catch {}
    }
    await self.clients.claim();
    if (keys.includes(DETAIL_CACHE_NAME)) {
      await cleanupLegacyDeedCache();
    }
  })());
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const reqUrl = e.request.url;
  if (!reqUrl.startsWith(SELF_ORIGIN)) return;

  const url = new URL(reqUrl);
  if (url.origin !== SELF_ORIGIN) return;
  if (url.pathname.endsWith('/data/catalog_manifest.json')) return;
  if (url.pathname === '/v2' || url.pathname.startsWith('/v2/')) return; // v2 manages itself; never cache its pages as the v1 shell

  const offlineResponse = () => new Response('', { status: 503, statusText: 'Offline' });
  const isAudioPath = url.pathname.includes('/assets/audio/');

  if (isAudioPath) {
    e.respondWith((async () => {
      const cache = await getCache(AUDIO_CACHE_NAME);
      const cached = await cache.match(reqUrl);
      if (cached) return cached.redirected ? sanitizeResponse(cached) : cached;

      while (inflightAudioFetches.has(reqUrl)) {
        await inflightAudioFetches.get(reqUrl).catch(() => {});
        const populated = await cache.match(reqUrl);
        if (populated) return populated.redirected ? sanitizeResponse(populated) : populated;
      }

      let finishInflight;
      const inflight = new Promise(resolve => { finishInflight = resolve; });
      inflightAudioFetches.set(reqUrl, inflight);
      let settled = false;
      const releaseInflight = () => {
        if (settled) return;
        settled = true;
        if (inflightAudioFetches.get(reqUrl) === inflight) {
          inflightAudioFetches.delete(reqUrl);
        }
        finishInflight();
      };

      try {
        const res = await fetch(e.request);
        if (res && res.ok && res.status === 200) {
          const clean = await sanitizeResponse(res);
          if (!clean.redirected) {
            try {
              const copy = clean.clone();
              const write = Promise.resolve()
                .then(() => cache.put(reqUrl, copy))
                .catch(() => {})
                .finally(releaseInflight);
              if (typeof e.waitUntil === 'function') e.waitUntil(write);
            } catch {
              releaseInflight();
            }
            return clean;
          }
          releaseInflight();
          return clean;
        }
        releaseInflight();
        return res;
      } catch {
        releaseInflight();
        return offlineResponse();
      }
    })());
    return;
  }

  const isStaticAsset =
    url.pathname.includes('/assets/css/') ||
    url.pathname.includes('/assets/js/') ||
    url.pathname.includes('/assets/fonts/') ||
    url.pathname.includes('/assets/icons/');
  const isConditional = e.request.headers.has('if-none-match') || e.request.headers.has('if-modified-since');
  const isDataRequest = !isStaticAsset && url.pathname.includes('/data/');
  const isDetailRequest = isDataRequest && (
    url.pathname.includes('/data/details/') ||
    url.pathname.includes('/data/citations/') ||
    url.pathname.includes('/data/deeds/') ||
    url.pathname.endsWith('/data/mafatih_index.json')
  );
  const deedMatch = isDetailRequest ? url.pathname.match(/\/data\/deeds\/(\d+)\.json$/) : null;
  const targetCacheName = isDetailRequest ? DETAIL_CACHE_NAME : CACHE_NAME;
  const forceRefresh = e.request.cache === 'reload' || e.request.cache === 'no-cache';

  const scheduleCachePut = (cacheOrPromise, key, response) => {
    const copy = response.clone();
    const write = Promise.resolve(cacheOrPromise)
      .then(c => c.put(key, copy))
      .catch(() => {});
    if (typeof e.waitUntil === 'function') e.waitUntil(write);
  };

  const cacheResponseIfOk = async (res, cache, cacheKey) => {
    if (res && res.ok && res.status === 200) {
      invalidateDataMemo(url.pathname);
      const clean = await sanitizeResponse(res);
      if (!clean.redirected) {
        if (deedMatch) {
          const copy = clean.clone();
          const headers = new Headers(copy.headers);
          headers.set('x-amli-deed-source', 'network');
          const write = Promise.resolve(cache)
            .then(async c => {
              const body = await copy.arrayBuffer();
              await c.put(cacheKey, new Response(body, {
                status: copy.status,
                statusText: copy.statusText,
                headers
              }));
            })
            .catch(() => {});
          if (typeof e.waitUntil === 'function') e.waitUntil(write);
        } else {
          scheduleCachePut(cache, cacheKey, clean);
        }
      }
      return clean;
    }
    return res;
  };

  const networkFirstWithCache = (cacheName = targetCacheName) =>
    fetch(e.request)
      .then(res => cacheResponseIfOk(res, getCache(cacheName), reqUrl))
      .catch(() =>
        getCache(cacheName)
          .then(async c => {
            const cached = (await c.match(reqUrl)) || (await c.match(reqUrl, { ignoreSearch: true }));
            if (cached) return sanitizeResponse(cached);
            if (deedMatch) {
              const synthesized = await synthesizeDeedResponse(Number(deedMatch[1]), c);
              if (synthesized) return synthesized;
            }
            return offlineResponse();
          })
      );

  if (isConditional) {
    invalidateDataMemo(url.pathname);
    e.respondWith(networkFirstWithCache(targetCacheName));
    return;
  }

  if (isDataRequest) {
    if (forceRefresh) {
      invalidateDataMemo(url.pathname);
      e.respondWith(networkFirstWithCache(targetCacheName));
      return;
    }
    e.respondWith(
      getCache(targetCacheName).then(async cache => {
        const cached = await cache.match(e.request);
        if (cached) return sanitizeResponse(cached);
        return fetch(e.request)
          .then(res => cacheResponseIfOk(res, cache, e.request))
          .catch(async () => {
            if (deedMatch) {
              const synthesized = await synthesizeDeedResponse(Number(deedMatch[1]), cache);
              if (synthesized) return synthesized;
            }
            return offlineResponse();
          });
      })
    );
    return;
  }

  const matchedHtmlKey = isStaticAsset ? null : (HTML_PATH_TO_KEY.get(url.pathname) || null);
  if (e.request.mode === 'navigate' && !matchedHtmlKey) return;
  const isNavDoc = Boolean(matchedHtmlKey);
  const isManifest = !isStaticAsset && !isNavDoc && url.pathname === MANIFEST_PATH;
  const staticCacheName = isStaticAsset && isImmutableStaticAsset(url.pathname) ? STATIC_IMMUTABLE_CACHE : CACHE_NAME;
  const cacheKey = matchedHtmlKey || e.request;

  if (isStaticAsset || (!isNavDoc && !isManifest)) {
    if (forceRefresh) {
      e.respondWith(networkFirstWithCache(staticCacheName));
      return;
    }

    const reqVersion = url.searchParams.get('v');
    const isNewerVersionedAsset = Boolean(CACHE_VERSION && reqVersion && reqVersion !== CACHE_VERSION);
    const isUnversionedJs = url.pathname.includes('/assets/js/') && !url.searchParams.has('v');
    const fetchStaticAsset = () => (isUnversionedJs ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request));

    if (isNewerVersionedAsset && !pendingUpgradeDetected) {
      pendingUpgradeDetected = true;
      if (typeof self.registration?.update === 'function') {
        try { Promise.resolve(self.registration.update()).catch(() => {}); } catch {}
      }
    }

    if (isUnversionedJs && pendingUpgradeDetected) {
      e.respondWith(
        fetch(e.request, { cache: 'no-cache' })
          .then(res => (res?.ok ? sanitizeResponse(res) : res))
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
        cache.match(cacheKey).then(cached => {
          if (cached) return cached.redirected ? sanitizeResponse(cached) : cached;
          return fetchStaticAsset()
            .then(res => {
              if (isNewerVersionedAsset && res && res.ok && res.status === 200) {
                upgradeConfirmed = true;
                pendingUpgradeDetected = true;
                if (typeof self.registration?.update === 'function') {
                  try { Promise.resolve(self.registration.update()).catch(() => {}); } catch {}
                }
              }
              return cacheResponseIfOk(res, cache, cacheKey);
            })
            .catch(() => {
              if (isNewerVersionedAsset && !upgradeConfirmed) pendingUpgradeDetected = false;
              return (isStaticAsset ? cache.match(cacheKey, { ignoreSearch: true }) : Promise.resolve(null))
                .then(fallback => (fallback ? sanitizeResponse(fallback) : offlineResponse()));
            });
        })
      )
    );
    return;
  }

  const navCachePromise = getCache(CACHE_NAME);

  // A fresh page whose asset version differs from this worker's is never mixed into this cache:
  // the new worker is fetched instead and takes over with a complete, consistent precache.
  const cacheNavigationIfSameVersion = async (res, cachePromise, key) => {
    if (!res || !res.ok || res.status !== 200) return;
    try {
      const html = await res.clone().text();
      const m = html.match(/\?v=([0-9A-Za-z._-]+)/);
      if (m && CACHE_VERSION && m[1] !== String(CACHE_VERSION)) {
        if (typeof self.registration?.update === 'function') {
          try { await self.registration.update(); } catch {}
        }
        return;
      }
      const clean = res.redirected ? await sanitizeResponse(res) : res;
      if (!clean.redirected) {
        const cache = await cachePromise;
        await cache.put(key, clean);
      }
    } catch {}
  };

  if (isNavDoc) {
    // Stale-while-revalidate: the cached page is shown instantly, the network refreshes it in the background.
    // On cache misses, resolve e.respondWith() as soon as headers arrive and run version inspection/caching in e.waitUntil().
    let bgCachePromise = Promise.resolve();
    const scheduleNavCache = res => {
      try {
        bgCachePromise = cacheNavigationIfSameVersion(res.clone(), navCachePromise, cacheKey);
      } catch {}
    };
    const navNetworkPromise = Promise.resolve(e.preloadResponse)
      .then(preloaded => preloaded || fetch(e.request, { cache: 'no-cache' }))
      .catch(() => fetch(e.request, { cache: 'no-cache' }))
      .then(res => {
        if (res && res.redirected) {
          return sanitizeResponse(res).then(clean => {
            if (clean && clean.ok && clean.status === 200 && !clean.redirected) {
              scheduleNavCache(clean);
            }
            return clean;
          });
        }
        if (res && res.ok && res.status === 200) {
          scheduleNavCache(res);
        }
        return res;
      });
    const offlineFallback = () => navCachePromise
      .then(cache => cache.match('./index.html'))
      .then(fallback => (fallback ? sanitizeResponse(fallback) : offlineResponse()));
    e.respondWith(
      navCachePromise
        .then(cache => cache.match(cacheKey))
        .then(cached => (cached ? (cached.redirected ? sanitizeResponse(cached) : cached) : navNetworkPromise))
        .catch(() => navNetworkPromise.catch(offlineFallback))
        .then(res => res || offlineFallback())
    );
    e.waitUntil(
      navNetworkPromise
        .then(() => bgCachePromise)
        .catch(() => {})
    );
    return;
  }

  const networkPromise = fetch(e.request).then(res => cacheResponseIfOk(res, navCachePromise, cacheKey));

  e.respondWith(
    navCachePromise.then(cache =>
      cache.match(cacheKey).then(cached => {
        if (cached) return cached.redirected ? sanitizeResponse(cached) : cached;
        return networkPromise.catch(offlineResponse);
      })
    )
  );

  e.waitUntil(networkPromise.catch(() => {}));
});

async function readAlertCacheJson(relKey) {
  try {
    const cache = await getCache(ALERT_SCHEDULE_CACHE);
    const res = await cache.match(new URL(relKey, self.location.href).href);
    return res ? await res.json() : null;
  } catch {
    return null;
  }
}

async function writeAlertCacheJson(relKey, value) {
  try {
    const cache = await getCache(ALERT_SCHEDULE_CACHE);
    await cache.put(
      new URL(relKey, self.location.href).href,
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
  if (Array.isArray(dayKeyOrKeys) || dayKeyOrKeys instanceof Set) {
    for (const item of dayKeyOrKeys) {
      const trimmed = typeof item === 'string' ? item.trim() : '';
      if (trimmed) out.add(trimmed);
    }
  } else if (typeof dayKeyOrKeys === 'string') {
    const trimmed = dayKeyOrKeys.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]) - 1;
      const d = Number(m[3]);
      for (const delta of [-1, 0, 1]) {
        out.add(formatUtcDateKey(new Date(Date.UTC(y, mo, d + delta))));
      }
    } else if (trimmed) {
      out.add(trimmed);
    }
  }
  return Array.from(out);
}

function pruneFiredMap(fired, dayKeyOrKeys) {
  const out = {};
  if (!fired || typeof fired !== 'object') return out;
  const prefixes = expandValidDayKeys(dayKeyOrKeys).map(k => `${k}-`);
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

async function checkScheduledAlertsInSw(nowMs = Date.now(), { lateMs = 0 } = {}) {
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

    const hasPauseFlag = typeof schedule.excusedPauseActive === 'boolean';
    const pauseMuted = hasPauseFlag ? schedule.excusedPauseActive : (schedule.excusedMuted === true);
    for (const st of schedule.stations) {
      if (!st || typeof st.timeMs !== 'number' || Number.isNaN(st.timeMs) || !st.tag) continue;
      if (pauseMuted || st.excusedMuted === true) {
        const baseId = (st.isPreAlert && st.baseStationId) ? st.baseStationId : st.id;
        if (EXCUSED_MUTE_STATION_IDS.has(baseId)) continue;
      }
      const elapsed = nowMs - st.timeMs;
      const allowedLateMs = st.isPreAlert ? catchupMs : Math.max(catchupMs, lateMs);
      if (elapsed < 0 || elapsed > allowedLateMs || fired[st.tag]) continue;
      fired[st.tag] = true;
      firedCount++;
      if (typeof self.registration?.showNotification === 'function') {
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
        const notifData = {
          url: clickUrl,
          stationId: st.id,
          stationName: st.name,
          isPreAlert,
          isHijriOccasion
        };
        if (isHijriOccasion) {
          if (st.occasionKey) notifData.occasionKey = st.occasionKey;
          if (st.occasionPhase) notifData.occasionPhase = st.occasionPhase;
        }
        await self.registration.showNotification(title, {
          body,
          icon: './assets/icons/icon-192.png',
          tag: st.tag,
          dir: 'rtl',
          lang: 'ar',
          data: notifData
        });
      }
    }

    if (firedCount > 0) await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
    return firedCount;
  });
}

self.addEventListener('message', e => {
  const data = e?.data;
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
  } else if (data.type === 'CLEAR_DETAIL_MEMO') {
    clearDetailMemos();
  }
});

self.addEventListener('periodicsync', e => {
  if (e?.tag === PERIODIC_SYNC_TAG) e.waitUntil(checkScheduledAlertsInSw(Date.now(), { lateMs: BACKGROUND_LATE_ALERT_MS }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification?.data || {};
  const stationId = data.stationId || '';
  const stationName = data.stationName || '';
  const isHijriOccasion = Boolean(data.isHijriOccasion);
  const { isAdhanStation, url: defaultUrl } = resolveAlertClickUrl(stationId, Boolean(data.isPreAlert));
  const resolvedUrl = new URL(data.url || defaultUrl, self.location.href).href;
  const targetPathname = new URL(resolvedUrl).pathname;

  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      const sameOriginClients = [];
      for (const client of clientList) {
        try {
          if (new URL(client.url).origin === SELF_ORIGIN && typeof client.focus === 'function') {
            sameOriginClients.push(client);
          }
        } catch {}
      }

      const matchingPathClient = sameOriginClients.find(c => {
        try {
          return new URL(c.url).pathname === targetPathname;
        } catch {
          return false;
        }
      });
      const chosenClient = matchingPathClient || sameOriginClients[0] || null;

      if (chosenClient) {
        const chosenPathname = (() => {
          try { return new URL(chosenClient.url).pathname; } catch { return ''; }
        })();
        const needsNavigation = chosenPathname !== targetPathname;

        const notifyClient = targetClient => {
          if (isAdhanStation && typeof targetClient?.postMessage === 'function') {
            try {
              targetClient.postMessage({ type: 'PLAY_ADHAN', prayerId: stationId, stationName });
            } catch {}
          }
          if (isHijriOccasion && !needsNavigation && targetPathname === '/' && typeof targetClient?.postMessage === 'function') {
            try {
              const parsedUrl = new URL(resolvedUrl);
              const occasionKey = data.occasionKey || parsedUrl.searchParams.get('occ') || '';
              const occasionPhase = data.occasionPhase || parsedUrl.searchParams.get('phase') || '';
              if (occasionKey || occasionPhase) {
                targetClient.postMessage({ type: 'FOCUS_OCCASION', occasionKey, occasionPhase });
              } else {
                targetClient.postMessage({ type: 'FOCUS_DAILY_DEEDS' });
              }
            } catch {}
          }
          return targetClient;
        };

        if (needsNavigation) {
          if (typeof chosenClient.navigate === 'function') {
            return Promise.resolve(chosenClient.navigate(resolvedUrl))
              .then(navClient => {
                const target = navClient || chosenClient;
                return typeof target?.focus === 'function' ? Promise.resolve(target.focus()).then(() => target) : target;
              })
              .then(notifyClient)
              .catch(() => (typeof self.clients?.openWindow === 'function' ? self.clients.openWindow(resolvedUrl) : undefined));
          }
          if (typeof self.clients?.openWindow === 'function') {
            return self.clients.openWindow(resolvedUrl);
          }
        }

        return Promise.resolve(chosenClient.focus()).then(focusedClient => notifyClient(focusedClient || chosenClient));
      }

      if (typeof self.clients?.openWindow === 'function') {
        return self.clients.openWindow(resolvedUrl);
      }
      return undefined;
    })
  );
});
