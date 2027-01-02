const CACHE_NAME = 'amli-v203';
const CACHE_VERSION = (CACHE_NAME.match(/-v(\d+)$/) || [])[1] || '';
let pendingUpgradeDetected = false;
let upgradeConfirmed = false;
const STATIC_IMMUTABLE_CACHE = 'amli-static-v2';
const DETAIL_CACHE_NAME = 'amli-details-v11';
const ALERT_SCHEDULE_CACHE = 'amli-alerts-v2';
const AUDIO_CACHE_NAME = 'amli-audio-v3';
const openCachePromises = new Map();
const inflightAudioFetches = new Map();
const AUDIO_BLOB_CACHE_TTL_MS = 60 * 1000;
let activeAudioBlobEntry = null;
function clearActiveAudioBlob(expectedUrl = '', expectedPromise = null) {
  if (!activeAudioBlobEntry) return;
  if (expectedUrl && activeAudioBlobEntry.url !== expectedUrl) return;
  if (expectedPromise && activeAudioBlobEntry.promise !== expectedPromise) return;
  if (activeAudioBlobEntry.timer !== null) clearTimeout(activeAudioBlobEntry.timer);
  activeAudioBlobEntry = null;
}
function touchActiveAudioBlob(entry) {
  if (!entry || activeAudioBlobEntry !== entry) return;
  if (entry.timer !== null) clearTimeout(entry.timer);
  entry.expiresAt = Date.now() + AUDIO_BLOB_CACHE_TTL_MS;
  const timer = setTimeout(() => {
    if (activeAudioBlobEntry === entry) activeAudioBlobEntry = null;
  }, AUDIO_BLOB_CACHE_TTL_MS);
  if (timer && typeof timer.unref === 'function') timer.unref();
  entry.timer = timer;
}
function getAudioBlobValidators(headers) {
  return [
    headers?.get?.('etag') || '',
    headers?.get?.('last-modified') || '',
    headers?.get?.('content-length') || '',
    headers?.get?.('date') || ''
  ].join('\0');
}
let secondaryWarmPromise = null;
let secondaryWarmCompleted = false;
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
const trimStr = (val, fallback = '') => (typeof val === 'string' && val.trim() ? val.trim() : fallback);
const ALERT_SCHEDULE_KEY = './__prayer_schedule__.json';
const ALERT_FIRED_KEY = './__prayer_fired__.json';
const PUSH_CONTEXT_KEY = './__push_context__.json';
const PRECACHE_HASHES_KEY = './__precache_hashes__.json';
const LEGACY_DETAIL_CLEANUP_MARKER_KEY = './__legacy_deed_citation_cleanup_v2__.json';
const LEGACY_DEED_MIGRATION_MARKER_V1_KEY = './__deed_source_migration_v1__.json';
const DEFAULT_ALERT_CATCHUP_MS = 5 * 60 * 1000;
// نافذة تأخير مرنة للصلوات والصيام عند استيقاظ المزامنة الدورية، مع دمج التنبيهات الأقدم في إشعار ملخّص واحد
const BACKGROUND_PRAYER_LATE_ALERT_MS = 15 * 60 * 1000;
const BACKGROUND_STALE_SUMMARY_MAX_MS = 45 * 60 * 1000;
const MAX_NOTIFICATIONS_PER_PASS = 4;
const PERIODIC_SYNC_TAG = 'prayer-alerts-sync';
const PRECACHE_CONCURRENCY = 4;
const SECONDARY_WARM_CONCURRENCY = 2;
const OBLIGATORY_ADHAN_STATION_IDS = new Set(['subh', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
const EXCUSED_MUTE_STATION_IDS = new Set([...OBLIGATORY_ADHAN_STATION_IDS, 'imsak', 'iftar']);
const REMOVED_ALERT_STATION_IDS = new Set(['midnight', 'ghufayla']);
const SW_STATION_PREF_KEY_MAP = Object.freeze({
  subh: 'fajr',
  fajr: 'fajr',
  shuruq: 'shuruq',
  dhuhr: 'dhuhr',
  asr: 'asr',
  maghrib: 'maghrib',
  isha: 'isha',
  imsak: 'imsak',
  iftar: 'iftar',
  layl: 'nightPrayer',
  nafila_fajr: 'nawafil',
  nafila_dhuhr: 'nawafil',
  nafila_asr: 'nawafil',
  nafila_maghrib: 'nawafil',
  watira: 'nawafil'
});

function resolveSwPushPrefKey(stationId, { isHijriOccasion = false, hasDeedsList = false } = {}) {
  const id = trimStr(stationId).toLowerCase();
  if (isHijriOccasion || id.startsWith('hijri_occ_')) return 'hijriOccasions';
  if (id.startsWith('deeds_slot_layl_')) return 'nightPrayer';
  if (id.startsWith('deeds_slot_nawafil_')) return 'nawafil';
  if (hasDeedsList || id.startsWith('deeds_slot_') || id === 'deeds') return 'extraStations';
  return Object.hasOwn(SW_STATION_PREF_KEY_MAP, id) ? SW_STATION_PREF_KEY_MAP[id] : '';
}
const HTML_CLEAN_ROUTES = {
  './index.html': './',
  './calendar.html': './calendar',
  './library.html': './library',
  './tracker.html': './tracker',
  './settings.html': './settings',
  './aml.html': './aml'
};
const HTML_PAGES = Object.keys(HTML_CLEAN_ROUTES);
const SHARED_SHELL_ASSETS_LIST = [
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/favicon.svg',
  './assets/icons/sprite.svg?v=e15f2c13',
  './assets/fonts/noto-kufi-arabic-core.woff2',
  './assets/js/skeleton-boot.min.js?v=56e315ce',
  './assets/css/base.min.css?v=8889c2f9',
  './assets/js/state.min.js',
  './assets/js/tz-calc.min.js',
  './assets/js/shell-dom.min.js',
  './assets/js/core-app.min.js'
];
const ROUTE_ASSETS = {
  './index.html': [
    './assets/css/times.min.css?v=d410a9ba',
    './assets/js/pages/times.min.js?v=d1866a3f',
    './assets/js/astro-engine.min.js',
    './assets/js/worship-core.min.js',
    './assets/js/worship-engine.min.js',
    './assets/js/pages/times-sections.min.js',
    './assets/js/catalog-store.min.js',
    './data/mafatih_home_index.json',
    './data/calendar_schedule.json'
  ],
  './calendar.html': [
    './assets/css/calendar.min.css?v=0a8a28b2',
    './assets/js/pages/calendar.min.js?v=f3672a4a',
    './assets/js/astro-engine.min.js',
    './assets/js/ui-helpers.min.js',
    './assets/js/collections-prefs.min.js',
    './assets/js/catalog-store.min.js',
    './assets/js/search-helpers.min.js'
  ],
  './library.html': [
    './assets/css/library.min.css?v=71fe1eff',
    './assets/js/pages/library.min.js?v=68a2a4a8',
    './assets/js/astro-engine.min.js',
    './assets/js/ui-helpers.min.js',
    './assets/js/collections-prefs.min.js',
    './assets/js/search-helpers.min.js'
  ],
  './tracker.html': [
    './assets/css/tracker.min.css?v=c289b7ad',
    './assets/js/pages/tracker.min.js?v=edbfa687',
    './assets/js/astro-engine.min.js',
    './assets/js/worship-history.min.js',
    './assets/js/ui-helpers.min.js'
  ],
  './settings.html': [
    './assets/css/settings.min.css?v=7fa79fc1',
    './assets/js/pages/settings.min.js?v=791fd789',
    './assets/js/tasbih-state.min.js',
    './assets/js/astro-engine.min.js',
    './assets/js/ui-helpers.min.js',
    './assets/js/notif-ui.min.js',
    './assets/js/alert-rules.min.js',
    './assets/js/collections-prefs.min.js'
  ],
  './aml.html': [
    './assets/css/deed-shared.min.css?v=6357e2ad',
    './assets/css/aml.min.css?v=1dbb5f94',
    './assets/js/pages/aml.min.js?v=2ae448f0',
    './assets/js/tasbih-state.min.js',
    './assets/js/ui-helpers.min.js',
    './data/sources_catalog.json'
  ]
};
const OVERLAY_WARMUP_ASSETS = [
  './assets/css/overlays.min.css?v=9cf136ea',
  './assets/js/tasbih-modal.min.js',
  './assets/js/location-hub.min.js',
  './assets/js/location-ip.min.js',
  './assets/js/imsakiyah-modal.min.js',
  './assets/js/qibla.min.js',
  './assets/js/backup.min.js',
  './assets/js/provenance-popover.min.js',
  './assets/js/adhan-audio.min.js',
  './assets/js/alert-rules.min.js',
  './assets/js/catalog-sync.min.js',
  './assets/js/pages/times-interactions.min.js',
  './assets/js/alert-sync.min.js',
  './assets/js/timed-deeds-manifest.min.js',
  './assets/js/cross-tab-sync.min.js'
];
const AML_ONLY_ASSETS = new Set(['./data/sources_catalog.json']);
const DEFERRED_FRESH_ASSETS = new Set(['./data/cities.json']);
const CORE_ASSETS = Array.from(new Set([
  ...HTML_PAGES,
  ...SHARED_SHELL_ASSETS_LIST,
  ...Object.values(ROUTE_ASSETS).flat(),
  ...DEFERRED_FRESH_ASSETS
]));
const PRECACHE_HASHES = Object.freeze({
  './aml.html': '7a0b2438fd894d0a',
  './assets/css/aml.min.css': '1dbb5f94eea5fd70',
  './assets/css/base.min.css': '8889c2f991527d5d',
  './assets/css/calendar.min.css': '0a8a28b23604d248',
  './assets/css/deed-shared.min.css': '6357e2adfcc1ae59',
  './assets/css/library.min.css': '71fe1effca9439a1',
  './assets/css/overlays.min.css': '9cf136ea26d4835d',
  './assets/css/settings.min.css': '7fa79fc13fae346f',
  './assets/css/times.min.css': 'd410a9ba3f90dd84',
  './assets/css/tracker.min.css': 'c289b7adca01ea3f',
  './assets/icons/sprite.svg': 'e15f2c13e50b78e0',
  './assets/js/adhan-audio.min.js': 'a954c5e55607b0dc',
  './assets/js/alert-rules.min.js': '9e95eab8d341f119',
  './assets/js/alert-sync.min.js': 'f65d627a3d391d80',
  './assets/js/astro-engine.min.js': 'e7a6614d7248716c',
  './assets/js/backup.min.js': '938c038958be00ac',
  './assets/js/catalog-store.min.js': '5c2c366e64d8650d',
  './assets/js/catalog-sync.min.js': '3c5cbd0ec059cfa4',
  './assets/js/collections-prefs.min.js': '268f9c1beeebef58',
  './assets/js/core-app.min.js': '4446ac53e5eca81e',
  './assets/js/cross-tab-sync.min.js': '2c7b6747b1a9127e',
  './assets/js/imsakiyah-modal.min.js': 'e8ce7a1a68c8831a',
  './assets/js/location-hub.min.js': '180afb8895337a19',
  './assets/js/location-ip.min.js': '2c9c21ccb382afcd',
  './assets/js/notif-ui.min.js': '7842d3f431b86135',
  './assets/js/pages/aml.min.js': '2ae448f09fa41981',
  './assets/js/pages/calendar.min.js': 'f3672a4acc52d35c',
  './assets/js/pages/library.min.js': '68a2a4a8a10d4998',
  './assets/js/pages/settings.min.js': '791fd7897aa92a85',
  './assets/js/pages/times-interactions.min.js': 'bab631b3f7a74ed0',
  './assets/js/pages/times-sections.min.js': '47157fcc0d02dc91',
  './assets/js/pages/times.min.js': 'd1866a3f3d512a59',
  './assets/js/pages/tracker.min.js': 'edbfa687384ae1a6',
  './assets/js/provenance-popover.min.js': '5f1a5eb967dfef08',
  './assets/js/qibla.min.js': '06f3accb1f8c8b75',
  './assets/js/search-helpers.min.js': '2d25a5c0c9bf1af3',
  './assets/js/shell-dom.min.js': '0aeb581d11136451',
  './assets/js/skeleton-boot.min.js': '56e315ce089a413d',
  './assets/js/state.min.js': 'b897fb790b3801cd',
  './assets/js/tasbih-modal.min.js': 'e5c7146f9fd46431',
  './assets/js/tasbih-state.min.js': '9b361026120cae1d',
  './assets/js/timed-deeds-manifest.min.js': 'a0d92f155cd7c569',
  './assets/js/tz-calc.min.js': '1a3f382ec941ec2b',
  './assets/js/ui-helpers.min.js': '4b0b0be4bb54ab6c',
  './assets/js/worship-core.min.js': 'cf86aac3ade9ea9f',
  './assets/js/worship-engine.min.js': 'fa7bf784ed97c8cf',
  './assets/js/worship-history.min.js': '32825bb96519bb43',
  './calendar.html': 'd8f86b70ee22f7c2',
  './data/calendar_schedule.json': '5d1d8252186b48a6',
  './data/cities.json': '9f034b600d415c7c',
  './data/mafatih_home_index.json': '9cd30db922b49f4e',
  './data/sources_catalog.json': '5ac75641813993e4',
  './index.html': '4f5aefc93a649309',
  './library.html': 'fad5715a86401010',
  './manifest.json': 'ee66211ca226211e',
  './settings.html': 'a93651c57a5fd9e3',
  './tracker.html': 'a73d2e7edb38988a'
});
const SELF_ORIGIN = self.location.origin;
const getBaseHref = () => self.location?.href || 'https://amli.local/';
function parseSwUrl(rawUrl, base = getBaseHref()) {
  if (!rawUrl) return null;
  try { return new URL(rawUrl, base); } catch { return null; }
}
function parseSwPathname(rawUrl, base = getBaseHref()) {
  return parseSwUrl(rawUrl, base)?.pathname || '';
}
async function collectCacheKeyUrls(cache) {
  const entries = [];
  for (const req of await cache.keys()) {
    const reqUrl = typeof req === 'string' ? req : req?.url;
    if (typeof reqUrl === 'string' && reqUrl) entries.push({ req, url: reqUrl });
  }
  return entries;
}
const ROOT_PATH = new URL('./', self.location.href).pathname;
function getExpectedAssetVersion(pathname) {
  if (!pathname) return '';
  const hashKey = pathname.startsWith(ROOT_PATH)
    ? `./${pathname.slice(ROOT_PATH.length)}`
    : (pathname.startsWith('/') ? `.${pathname}` : `./${pathname}`);
  const fullHash = Object.hasOwn(PRECACHE_HASHES, hashKey) ? PRECACHE_HASHES[hashKey] : '';
  return fullHash ? fullHash.slice(0, 8) : '';
}
const HTML_VERSIONED_REF_RE = /(?:href|src)\s*=\s*["']([^"'?#]+)\?v=([0-9A-Za-z._-]+)(?:#[^"']*)?["']/gi;
function hasMismatchedAssetVersionInHtml(html) {
  HTML_VERSIONED_REF_RE.lastIndex = 0;
  let m;
  while ((m = HTML_VERSIONED_REF_RE.exec(html)) !== null) {
    const parsed = parseSwUrl(m[1], self.location.href);
    if (!parsed || parsed.origin !== SELF_ORIGIN) continue;
    const expectedVersion = getExpectedAssetVersion(parsed.pathname);
    if (expectedVersion && m[2] !== expectedVersion) return true;
  }
  return false;
}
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

const cleanIfRedirected = res => (res && res.redirected ? sanitizeResponse(res) : res);
const offlineResponse = () => new Response('', { status: 503, statusText: 'Offline' });
const sanitizeOrOffline = res => (res ? sanitizeResponse(res) : offlineResponse());

function parseSingleByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = rangeHeader.trim().match(/^bytes=(.+)$/i);
  if (!match) return { kind: 'invalid' };
  const spec = match[1].trim();
  if (!spec || spec.includes(',')) return { kind: 'invalid' };
  const parts = spec.match(/^(\d*)-(\d*)$/);
  if (!parts) return { kind: 'invalid' };
  const [, startStr, endStr] = parts;
  if (!startStr && !endStr) return { kind: 'invalid' };

  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || totalLength <= 0) {
      return { kind: 'unsatisfiable' };
    }
    return { kind: 'range', start: Math.max(0, totalLength - suffix), end: totalLength - 1 };
  }

  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalLength) {
    return { kind: 'unsatisfiable' };
  }
  if (!endStr) {
    return { kind: 'range', start, end: totalLength - 1 };
  }
  const endRaw = Number(endStr);
  if (!Number.isSafeInteger(endRaw) || start > endRaw) {
    return { kind: 'unsatisfiable' };
  }
  return { kind: 'range', start, end: Math.min(endRaw, totalLength - 1) };
}

async function buildAudioRangeResponse(res, rangeHeader, reqUrl = '') {
  const base = await cleanIfRedirected(res);
  if (!rangeHeader || !base || base.status !== 200) return base;
  let blobPromise;
  let baseHeaders = base.headers;
  let baseStatusText = base.statusText;
  if (reqUrl) {
    const validators = getAudioBlobValidators(base.headers);
    if (
      activeAudioBlobEntry &&
      activeAudioBlobEntry.url === reqUrl &&
      activeAudioBlobEntry.expiresAt > Date.now() &&
      activeAudioBlobEntry.validators === validators
    ) {
      touchActiveAudioBlob(activeAudioBlobEntry);
      try { base.body?.cancel?.().catch?.(() => {}); } catch {}
      blobPromise = activeAudioBlobEntry.promise;
      baseHeaders = activeAudioBlobEntry.headers;
      baseStatusText = activeAudioBlobEntry.statusText;
    } else {
      clearActiveAudioBlob();
      blobPromise = base.blob();
      const entry = {
        url: reqUrl,
        promise: blobPromise,
        headers: new Headers(base.headers),
        statusText: base.statusText,
        validators,
        expiresAt: 0,
        timer: null
      };
      activeAudioBlobEntry = entry;
      touchActiveAudioBlob(entry);
      blobPromise.catch(() => clearActiveAudioBlob(reqUrl, blobPromise));
      baseHeaders = entry.headers;
      baseStatusText = entry.statusText;
    }
  } else {
    blobPromise = base.blob();
  }
  const makeHeaders = (extra = null) => {
    const headers = new Headers(baseHeaders);
    headers.delete('content-encoding');
    headers.set('accept-ranges', 'bytes');
    if (extra) {
      for (const [k, v] of Object.entries(extra)) headers.set(k, v);
    }
    return headers;
  };
  const blob = await blobPromise;
  const total = blob.size;
  const parsed = parseSingleByteRange(rangeHeader, total);
  if (!parsed || parsed.kind === 'invalid') {
    return new Response(blob, { status: 200, statusText: baseStatusText, headers: makeHeaders({ 'content-length': String(total) }) });
  }
  if (parsed.kind === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: makeHeaders({ 'content-range': `bytes */${total}`, 'content-length': '0' })
    });
  }
  const slice = blob.slice(parsed.start, parsed.end + 1, blob.type);
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: makeHeaders({
      'content-range': `bytes ${parsed.start}-${parsed.end}/${total}`,
      'content-length': String(slice.size)
    })
  });
}

async function runWithConcurrency(items, concurrency, task) {
  if (!items.length) return;
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < items.length) await task(items[nextIdx++]);
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

function triggerWorkerUpdate() {
  if (typeof self.registration?.update !== 'function') return Promise.resolve();
  try {
    return Promise.resolve(self.registration.update()).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

function isImmutableStaticAsset(urlOrPath) {
  return (
    (urlOrPath.includes('/assets/fonts/') && urlOrPath.endsWith('.woff2')) ||
    (urlOrPath.includes('/assets/icons/') && !urlOrPath.includes('/sprite.svg') && (urlOrPath.endsWith('.png') || urlOrPath.endsWith('.svg')))
  );
}

function selectFreshInstallAssets(clientsList) {
  const list = Array.isArray(clientsList) ? clientsList : [];
  if (list.length === 0) {
    return CORE_ASSETS.filter(url => !AML_ONLY_ASSETS.has(url) && !DEFERRED_FRESH_ASSETS.has(url));
  }
  const activeHtmlPages = new Set();
  for (const client of list) {
    const pathname = parseSwPathname(client?.url);
    const key = pathname && HTML_PATH_TO_KEY.get(pathname);
    if (key) activeHtmlPages.add(key);
  }
  if (activeHtmlPages.size === 0) {
    activeHtmlPages.add('./index.html');
  }
  const selected = new Set([...activeHtmlPages, ...SHARED_SHELL_ASSETS_LIST]);
  for (const htmlKey of activeHtmlPages) {
    const routeList = ROUTE_ASSETS[htmlKey] || [];
    for (const url of routeList) {
      if (!DEFERRED_FRESH_ASSETS.has(url)) selected.add(url);
    }
  }
  return Array.from(selected);
}

function jsonCacheResponse(value) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });
}

async function fetchRouteAsset(url, fetchOpts = { cache: 'default' }) {
  if (Object.hasOwn(HTML_CLEAN_ROUTES, url)) {
    const cleanRes = await fetch(HTML_CLEAN_ROUTES[url], fetchOpts);
    if (cleanRes && cleanRes.status !== 404) return cleanRes;
  }
  return fetch(url, fetchOpts);
}

async function sanitizeAndPutAsset(targetCache, url, res, { throwOnFail = false } = {}) {
  if (!res || !res.ok || res.status !== 200) {
    if (throwOnFail) throw new Error(`Failed to precache ${url}: ${res ? res.status : 'no response'}`);
    return false;
  }
  const clean = await sanitizeResponse(res);
  if (clean.redirected) return false;
  await targetCache.put(url, clean);
  return true;
}

function warmSecondaryRoutes() {
  if (secondaryWarmCompleted) return Promise.resolve(true);
  if (secondaryWarmPromise) return secondaryWarmPromise;
  secondaryWarmPromise = (async () => {
    try {
      const cache = await getCache(CACHE_NAME);
      const candidates = new Set(HTML_PAGES);
      for (const htmlKey of HTML_PAGES) {
        const routeList = ROUTE_ASSETS[htmlKey] || [];
        for (const url of routeList) {
          if (url.includes('/assets/css/') || url.includes('/assets/js/')) {
            candidates.add(url);
          }
        }
      }
      for (const url of OVERLAY_WARMUP_ASSETS) {
        candidates.add(url);
      }
      const cachedHrefSet = new Set((await collectCacheKeyUrls(cache)).map(entry => entry.url));
      const baseHref = getBaseHref();
      const missing = [];
      for (const url of candidates) {
        if (!cachedHrefSet.has(new URL(url, baseHref).href)) missing.push(url);
      }
      if (!missing.length) {
        secondaryWarmCompleted = true;
        return true;
      }
      let allSucceeded = true;
      await runWithConcurrency(missing, SECONDARY_WARM_CONCURRENCY, async url => {
        try {
          const ok = await sanitizeAndPutAsset(cache, url, await fetchRouteAsset(url, { cache: 'default' }));
          if (!ok) allSucceeded = false;
        } catch {
          allSucceeded = false;
        }
      });
      if (allSucceeded) secondaryWarmCompleted = true;
      return allSucceeded;
    } catch {
      return false;
    } finally {
      secondaryWarmPromise = null;
    }
  })();
  return secondaryWarmPromise;
}

async function precacheAssets(cache, urls, { isUpgrade = true, prevCacheName = null } = {}) {
  const immutableCache = await getCache(STATIC_IMMUTABLE_CACHE);
  const baseHref = getBaseHref();
  let prevCache = null;
  let prevHashes = null;
  let prevByPathname = null;

  if (isUpgrade && prevCacheName) {
    try {
      prevCache = await caches.open(prevCacheName);
      const prevHashesRes = await prevCache.match(PRECACHE_HASHES_KEY);
      if (prevHashesRes?.ok) {
        const parsed = await prevHashesRes.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          prevHashes = parsed;
          prevByPathname = new Map();
          for (const { req, url: reqUrl } of await collectCacheKeyUrls(prevCache)) {
            const p = parseSwPathname(reqUrl, baseHref);
            if (p) prevByPathname.set(p, req);
          }
        }
      }
    } catch {
      prevCache = null;
      prevHashes = null;
      prevByPathname = null;
    }
  }

  async function tryCarryOver(url) {
    if (!prevCache || !prevHashes || !prevByPathname) return false;
    const q = url.indexOf('?');
    const hashKey = q >= 0 ? url.slice(0, q) : url;
    const newHash = PRECACHE_HASHES[hashKey];
    if (!newHash || prevHashes[hashKey] !== newHash) return false;
    const pathname = parseSwPathname(hashKey, baseHref);
    if (!pathname) return false;
    const prevReq = prevByPathname.get(pathname);
    if (!prevReq) return false;
    const prevRes = await prevCache.match(prevReq);
    if (!prevRes || !prevRes.ok || prevRes.status !== 200) return false;
    const clean = await sanitizeResponse(prevRes.clone());
    if (clean.redirected) return false;
    await cache.put(url, clean);
    return true;
  }

  async function precacheOne(url) {
    if (isImmutableStaticAsset(url)) {
      const existing = await immutableCache.match(url);
      if (existing?.ok) return;
      await sanitizeAndPutAsset(immutableCache, url, await fetch(url, { cache: 'default' }), { throwOnFail: true });
      return;
    }

    if (isUpgrade && await tryCarryOver(url)) return;

    if (Object.hasOwn(HTML_CLEAN_ROUTES, url)) {
      const htmlFetchOpts = isUpgrade ? { cache: 'no-cache' } : { cache: 'force-cache' };
      await sanitizeAndPutAsset(cache, url, await fetchRouteAsset(url, htmlFetchOpts), { throwOnFail: true });
      return;
    }

    const existing = await cache.match(url);
    if (existing?.ok) return;
    const cacheMode = url.includes('?v=') ? 'default' : (isUpgrade ? 'no-cache' : 'force-cache');
    await sanitizeAndPutAsset(cache, url, await fetch(url, { cache: cacheMode }), { throwOnFail: true });
  }

  await runWithConcurrency(urls, PRECACHE_CONCURRENCY, precacheOne);

  if (isUpgrade && prevHashes) {
    const precachedSet = new Set(urls);
    const carryOverCandidates = [];
    for (const url of [...CORE_ASSETS, ...OVERLAY_WARMUP_ASSETS]) {
      if (!precachedSet.has(url) && !isImmutableStaticAsset(url)) {
        carryOverCandidates.push(url);
      }
    }
    await runWithConcurrency(carryOverCandidates, PRECACHE_CONCURRENCY, async url => {
      try { await tryCarryOver(url); } catch {}
    });
  }

  await cache.put(PRECACHE_HASHES_KEY, jsonCacheResponse(PRECACHE_HASHES));
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const existingKeys = await caches.keys();
    const prevAmliCaches = existingKeys
      .filter(k => k.startsWith('amli-v') && k !== CACHE_NAME)
      .sort((a, b) => (Number((b.match(/-v(\d+)$/) || [])[1]) || 0) - (Number((a.match(/-v(\d+)$/) || [])[1]) || 0));
    const prevCacheName = prevAmliCaches[0] || null;
    const isUpgrade = Boolean(prevCacheName || existingKeys.some(k => k.startsWith('mafatih-m3-v')));
    let clientsList = [];
    try {
      if (typeof self.clients?.matchAll === 'function') {
        clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      }
    } catch {}
    const urlsToPrecache = selectFreshInstallAssets(clientsList);
    const c = await getCache(CACHE_NAME);
    await precacheAssets(c, urlsToPrecache, { isUpgrade, prevCacheName });
  })());
  self.skipWaiting();
});

async function cleanupLegacyDetailCache() {
  try {
    const detailCache = await getCache(DETAIL_CACHE_NAME);
    if (typeof detailCache.match !== 'function' || typeof detailCache.keys !== 'function') return;
    const marker = await detailCache.match(LEGACY_DETAIL_CLEANUP_MARKER_KEY);
    if (marker && marker.ok) return;
    const detailReqs = await detailCache.keys();
    const legacyReqs = detailReqs.filter(req => {
      const reqUrl = typeof req === 'string' ? req : req?.url;
      if (!reqUrl) return false;
      try {
        const pathname = new URL(reqUrl, self.location.href).pathname;
        return (
          pathname.includes('/data/deeds/') ||
          pathname.includes('/data/citations/') ||
          pathname.endsWith('/__deed_source_migration_v1__.json')
        );
      } catch {
        return false;
      }
    });
    await runWithConcurrency(legacyReqs, PRECACHE_CONCURRENCY, req => detailCache.delete(req));
    if (typeof detailCache.delete === 'function') {
      await detailCache.delete(LEGACY_DEED_MIGRATION_MARKER_V1_KEY).catch(() => {});
    }
    if (typeof detailCache.put === 'function') {
      await detailCache.put(LEGACY_DETAIL_CLEANUP_MARKER_KEY, jsonCacheResponse({ v: 2 }));
    }
  } catch {}
}

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    clearActiveAudioBlob();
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
    if (CACHE_VERSION) {
      await broadcastToWindowClients({ type: 'SW_ACTIVATED', version: CACHE_VERSION });
    }
    if (keys.includes(DETAIL_CACHE_NAME)) {
      await cleanupLegacyDetailCache();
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
  if (url.pathname.startsWith('/api/')) return; // never cache Worker API endpoints (/api/push/*)

  const scheduleCachePut = (cacheOrPromise, key, response, onFinally = null, onSettled = null) => {
    try {
      const copy = response.clone();
      let write = Promise.resolve(cacheOrPromise)
        .then(c => c.put(key, copy))
        .then(
          () => (typeof onSettled === 'function' ? Promise.resolve(onSettled(true)).catch(() => {}) : undefined),
          () => (typeof onSettled === 'function' ? Promise.resolve(onSettled(false)).catch(() => {}) : undefined)
        );
      if (typeof onFinally === 'function') write = write.finally(onFinally);
      if (typeof e.waitUntil === 'function') e.waitUntil(write);
    } catch {
      if (typeof onSettled === 'function') {
        const settled = Promise.resolve(onSettled(false)).catch(() => {});
        if (typeof e.waitUntil === 'function') e.waitUntil(settled);
      }
      if (typeof onFinally === 'function') onFinally();
    }
  };

  const cacheResponseIfOk = async (res, cache, cacheKey) => {
    if (res && res.ok && res.status === 200) {
      const clean = await sanitizeResponse(res);
      if (!clean.redirected) {
        scheduleCachePut(cache, cacheKey, clean);
      }
      return clean;
    }
    return res;
  };

  const isAudioPath = url.pathname.includes('/assets/audio/');

  if (isAudioPath) {
    const rangeHeader = e.request.headers?.get?.('range') || null;
    e.respondWith((async () => {
      const cache = await getCache(AUDIO_CACHE_NAME);
      const cached = await cache.match(reqUrl);
      if (cached) return buildAudioRangeResponse(cached, rangeHeader, reqUrl);
      clearActiveAudioBlob(reqUrl);

      while (inflightAudioFetches.has(reqUrl)) {
        await inflightAudioFetches.get(reqUrl).catch(() => {});
        const populated = await cache.match(reqUrl);
        if (populated) return buildAudioRangeResponse(populated, rangeHeader, reqUrl);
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

      let deferredRelease = false;
      try {
        const hasRangeOrIfRange = Boolean(rangeHeader || e.request.headers?.get?.('if-range'));
        let res;
        if (hasRangeOrIfRange) {
          const cleanHeaders = new Headers();
          if (e.request.headers && typeof e.request.headers.forEach === 'function') {
            e.request.headers.forEach((val, key) => {
              const lower = String(key).toLowerCase();
              if (lower !== 'range' && lower !== 'if-range') cleanHeaders.append(key, val);
            });
          }
          res = await fetch(reqUrl, { headers: cleanHeaders });
        } else {
          res = await fetch(e.request);
        }
        if (res && res.ok && res.status === 200) {
          const clean = await sanitizeResponse(res);
          if (!clean.redirected) {
            const notifyAudioCached = ok => broadcastToWindowClients({
              type: 'ADHAN_AUDIO_CACHED',
              url: reqUrl,
              ok: Boolean(ok)
            });
            if (rangeHeader) {
              deferredRelease = true;
              scheduleCachePut(cache, reqUrl, clean, releaseInflight, notifyAudioCached);
            } else {
              clearActiveAudioBlob(reqUrl);
              let cachedOk = false;
              try {
                await cache.put(reqUrl, clean.clone());
                cachedOk = true;
              } catch {}
              const notifyPromise = notifyAudioCached(cachedOk).catch(() => {});
              if (typeof e.waitUntil === 'function') e.waitUntil(notifyPromise);
            }
          }
          return buildAudioRangeResponse(clean, rangeHeader, reqUrl);
        }
        return res;
      } catch {
        return offlineResponse();
      } finally {
        if (!deferredRelease) releaseInflight();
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
    url.pathname.endsWith('/data/mafatih_index.json')
  );
  const targetCacheName = isDetailRequest ? DETAIL_CACHE_NAME : CACHE_NAME;
  const forceRefresh = e.request.cache === 'reload' || e.request.cache === 'no-cache';

  const matchSanitizedOrOffline = (cacheOrPromise, key, { ignoreSearchFallback = false } = {}) =>
    Promise.resolve(cacheOrPromise).then(async c => {
      const hit = (await c.match(key)) || (ignoreSearchFallback ? await c.match(key, { ignoreSearch: true }) : null);
      return sanitizeOrOffline(hit);
    });

  const networkFirstWithCache = (cacheName = targetCacheName, {
    fetchInit = null,
    skipCacheWrite = false,
    fallbackKey = reqUrl,
    ignoreSearchFallback = true
  } = {}) =>
    (fetchInit ? fetch(e.request, fetchInit) : fetch(e.request))
      .then(res => (skipCacheWrite ? (res?.ok ? sanitizeResponse(res) : res) : cacheResponseIfOk(res, getCache(cacheName), reqUrl)))
      .catch(() => matchSanitizedOrOffline(getCache(cacheName), fallbackKey, { ignoreSearchFallback }));

  if (isConditional) {
    e.respondWith(networkFirstWithCache(targetCacheName));
    return;
  }

  if (isDataRequest) {
    if (forceRefresh || (pendingUpgradeDetected && !isDetailRequest)) {
      e.respondWith(
        networkFirstWithCache(targetCacheName, {
          fetchInit: { cache: 'no-cache' },
          skipCacheWrite: pendingUpgradeDetected && !isDetailRequest
        })
      );
      return;
    }
    e.respondWith(
      getCache(targetCacheName).then(async cache => {
        const cached = await cache.match(e.request);
        if (cached) return sanitizeResponse(cached);
        return fetch(e.request)
          .then(res => cacheResponseIfOk(res, cache, e.request))
          .catch(() => offlineResponse());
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
    const expectedVersion = reqVersion ? getExpectedAssetVersion(url.pathname) : '';
    const isNewerVersionedAsset = Boolean(expectedVersion && reqVersion && reqVersion !== expectedVersion);
    const isUnversionedJs = url.pathname.includes('/assets/js/') && !url.searchParams.has('v');
    const fetchStaticAsset = () => (isUnversionedJs ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request));

    if (isNewerVersionedAsset && !pendingUpgradeDetected) {
      pendingUpgradeDetected = true;
      triggerWorkerUpdate();
    }

    if (isUnversionedJs && pendingUpgradeDetected) {
      e.respondWith(
        networkFirstWithCache(staticCacheName, {
          fetchInit: { cache: 'no-cache' },
          skipCacheWrite: true,
          fallbackKey: cacheKey,
          ignoreSearchFallback: false
        })
      );
      return;
    }

    e.respondWith(
      getCache(staticCacheName).then(cache =>
        cache.match(cacheKey).then(cached => {
          if (cached) return cleanIfRedirected(cached);
          return fetchStaticAsset()
            .then(res => {
              if (isNewerVersionedAsset && res && res.ok && res.status === 200) {
                upgradeConfirmed = true;
                pendingUpgradeDetected = true;
                triggerWorkerUpdate();
              }
              return cacheResponseIfOk(res, cache, cacheKey);
            })
            .catch(() => {
              if (isNewerVersionedAsset && !upgradeConfirmed) pendingUpgradeDetected = false;
              return (isStaticAsset ? cache.match(cacheKey, { ignoreSearch: true }) : Promise.resolve(null))
                .then(sanitizeOrOffline);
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
      if (hasMismatchedAssetVersionInHtml(html)) {
        pendingUpgradeDetected = true;
        upgradeConfirmed = true;
        await triggerWorkerUpdate();
        return;
      }
      const clean = await cleanIfRedirected(res);
      if (!clean.redirected) {
        const cache = await cachePromise;
        await cache.put(key, clean);
      }
    } catch {}
  };

  if (isNavDoc) {
    // Network-first for HTML navigations so deployments take effect immediately on the first load
    // without requiring multiple reloads, streaming the network response and falling back to cache offline.
    let bgCachePromise = Promise.resolve();
    const scheduleNavCache = res => {
      try {
        bgCachePromise = cacheNavigationIfSameVersion(res.clone(), navCachePromise, cacheKey);
      } catch {}
    };
    const offlineFallback = () => navCachePromise
      .then(async cache => (await cache.match(cacheKey)) || (await cache.match('./index.html')))
      .then(sanitizeOrOffline)
      .catch(offlineResponse);

    const preloadPromise = e.preloadResponse
      ? Promise.resolve(e.preloadResponse).catch(() => undefined)
      : Promise.resolve(undefined);
    const navResponsePromise = preloadPromise
      .then(preloaded => preloaded || fetch(e.request, { cache: 'no-cache' }))
      .then(res => Promise.resolve(cleanIfRedirected(res)).then(clean => {
        if (clean && clean.ok && clean.status === 200 && !clean.redirected) {
          scheduleNavCache(clean);
        }
        return clean;
      }))
      .catch(offlineFallback);

    e.respondWith(navResponsePromise);
    if (typeof e.waitUntil === 'function') {
      e.waitUntil(navResponsePromise.then(() => bgCachePromise).catch(() => {}));
    }
    return;
  }

  const networkPromise = fetch(e.request).then(res => cacheResponseIfOk(res, navCachePromise, cacheKey));

  e.respondWith(
    navCachePromise.then(cache =>
      cache.match(cacheKey).then(cached => {
        if (cached) return cleanIfRedirected(cached);
        return networkPromise.catch(offlineResponse);
      })
    )
  );

  e.waitUntil(networkPromise.catch(() => {}));
});

const alertCacheUrl = relKey => new URL(relKey, self.location.href).href;

async function withAlertCache(relKey, task, fallbackValue) {
  try {
    const cache = await getCache(ALERT_SCHEDULE_CACHE);
    return await task(cache, alertCacheUrl(relKey));
  } catch {
    return fallbackValue;
  }
}

function readAlertCacheJson(relKey) {
  return withAlertCache(relKey, async (cache, url) => {
    const res = await cache.match(url);
    return res ? await res.json() : null;
  }, null);
}

function writeAlertCacheJson(relKey, value) {
  return withAlertCache(relKey, async (cache, url) => {
    await cache.put(url, jsonCacheResponse(value));
    return true;
  }, false);
}

let lastWrittenPushContextJson = null;

async function writePushContextIfChanged(context) {
  let serialized = null;
  try {
    serialized = JSON.stringify(context);
  } catch {}
  if (serialized !== null) {
    if (lastWrittenPushContextJson === serialized) return false;
    if (lastWrittenPushContextJson === null) {
      const existing = await readAlertCacheJson(PUSH_CONTEXT_KEY);
      if (existing) {
        try {
          if (JSON.stringify(existing) === serialized) {
            lastWrittenPushContextJson = serialized;
            return false;
          }
        } catch {}
      }
    }
  }
  const wrote = await writeAlertCacheJson(PUSH_CONTEXT_KEY, context);
  if (wrote && serialized !== null) lastWrittenPushContextJson = serialized;
  return wrote;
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
      const trimmed = trimStr(item);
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

function resolveAlertClickUrl(stationId, isPreAlert, { fastingType = '', alertKind = '' } = {}) {
  const isObligatoryImsak = stationId === 'imsak' && fastingType === 'obligatory';
  const isAdhanStation = Boolean(
    stationId &&
    !isPreAlert &&
    (alertKind === 'adhan' || OBLIGATORY_ADHAN_STATION_IDS.has(stationId) || isObligatoryImsak)
  );
  const qs = isObligatoryImsak ? '&fastingType=obligatory' : '';
  return {
    isAdhanStation,
    url: isAdhanStation ? `/?playAdhan=${encodeURIComponent(stationId)}${qs}` : '/'
  };
}

function extractTagDatePrefix(tag) {
  const m = typeof tag === 'string' ? /^(\d{4}-\d{2}-\d{2})-/.exec(tag) : null;
  return m ? m[1] : '';
}

function splitPassNotifications(items, { existingOverflow = [], rankCompare = null } = {}) {
  const totalSlotsNeeded = items.length + (existingOverflow.length > 0 ? 1 : 0);
  if (totalSlotsNeeded <= MAX_NOTIFICATIONS_PER_PASS) {
    return { individual: items, overflow: existingOverflow };
  }
  const ordered = typeof rankCompare === 'function' ? [...items].sort(rankCompare) : items;
  return {
    individual: ordered.slice(0, MAX_NOTIFICATIONS_PER_PASS - 1),
    overflow: [...ordered.slice(MAX_NOTIFICATIONS_PER_PASS - 1), ...existingOverflow]
  };
}

function buildDeedNotificationPayload(deed, deedTitle, deedTag, formattedTime, { includeFlags = false, fromPush = false } = {}) {
  return {
    title: formatSwNotificationTitle(deedTitle),
    body: formattedTime ? `حان الآن وقت ${deedTitle} (${formattedTime})` : `حان الآن وقت ${deedTitle}`,
    tag: deedTag,
    stationId: `deed_${deed.id}`,
    stationName: deedTitle,
    ...(includeFlags ? { isPreAlert: false, isHijriOccasion: false } : {}),
    alertKind: 'dua',
    url: `/aml?id=${deed.id}`,
    extraData: { ...(fromPush ? { fromPush: true } : {}), isDeedAlert: true, deedId: deed.id }
  };
}

function addTagDateKeys(targetSet, tags) {
  for (const tag of tags) {
    const prefix = extractTagDatePrefix(tag);
    if (prefix) targetSet.add(prefix);
  }
}

async function getSameOriginWindowClients() {
  if (typeof self.clients?.matchAll !== 'function') return [];
  try {
    const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const out = [];
    for (const client of clientList) {
      try {
        if (new URL(client.url).origin === SELF_ORIGIN) out.push(client);
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

async function postToPreferredWindowClient(message) {
  if (!message) return false;
  const messagingClients = (await getSameOriginWindowClients()).filter(c => typeof c?.postMessage === 'function');
  const target = messagingClients.find(c => c.focused === true)
    || messagingClients.find(c => c.visibilityState === 'visible')
    || messagingClients[0];
  if (!target) return false;
  try {
    target.postMessage(message);
    return true;
  } catch {
    return false;
  }
}

async function broadcastToWindowClients(message, { excludeClientId = '' } = {}) {
  if (!message) return;
  const sameOriginClients = await getSameOriginWindowClients();
  for (const client of sameOriginClients) {
    if (excludeClientId && client.id === excludeClientId) continue;
    try {
      if (typeof client.postMessage === 'function') client.postMessage(message);
    } catch {}
  }
}

function broadcastFiredAlertsInSw(tags, dayKey = '', opts = undefined) {
  if (!Array.isArray(tags) || !tags.length) return Promise.resolve();
  return broadcastToWindowClients({ type: 'ALERT_FIRED', tags, dayKey }, opts);
}

function rollbackClaimedFiredTagsInSw(failedTags) {
  if (!Array.isArray(failedTags) || !failedTags.length) return Promise.resolve();
  return enqueueFiredCacheOp(async () => {
    const existing = await readAlertCacheJson(ALERT_FIRED_KEY);
    if (!existing || typeof existing !== 'object') return;
    const next = { ...existing };
    let changed = false;
    for (const tag of failedTags) {
      if (tag && Object.hasOwn(next, tag)) {
        delete next[tag];
        changed = true;
      }
    }
    if (changed) await writeAlertCacheJson(ALERT_FIRED_KEY, next);
  });
}

function formatSwPreAlertBody(preAlertMinutes, stationName, formattedTime) {
  const n = Math.max(0, Math.round(Number(preAlertMinutes) || 0));
  if (!n) return `اقترب وقت ${stationName} (${formattedTime})`;
  const mod100 = n % 100;
  const phrase = n === 1
    ? 'دقيقة واحدة'
    : (n === 2 ? 'دقيقتين' : (mod100 >= 3 && mod100 <= 10 ? `${n} دقائق` : `${n} دقيقة`));
  return `بعد ${phrase} يحين وقت ${stationName} (${formattedTime})`;
}

const PRIMARY_PRAYER_IDS = new Set(['subh', 'fajr', 'dhuhr', 'maghrib']);
const SECONDARY_PRAYER_IDS = new Set(['asr', 'isha']);

function getSwAlertPriorityRank(st) {
  if (!st) return 0;
  const id = String(st.id || '').trim().toLowerCase();
  if (!st.isPreAlert && !st.isDeedAlert && !st.isHijriOccasion) {
    if (PRIMARY_PRAYER_IDS.has(id)) return 4;
    if (SECONDARY_PRAYER_IDS.has(id)) return 3;
    if ((id === 'imsak' || id === 'iftar') && st.fastingType === 'obligatory') return 3;
    return 2;
  }
  if (st.isPreAlert) return 2;
  return 1;
}

function formatSwNotificationTitle(title, fallback = 'إعمالي') {
  const clean = trimStr(title);
  if (!clean || clean === 'إعمالي') return fallback;
  if (clean.endsWith('— إعمالي') || clean.endsWith('- إعمالي')) return clean;
  return `${clean} — إعمالي`;
}

function buildSwOverflowSummaryPayload(items, tag, { isDeedOnly = false, fromPush = false } = {}) {
  const names = items.map(it => (it?.name || it?.deedTitle || '').trim()).filter(Boolean);
  const preview = names.slice(0, 2).join('، ');
  const rest = items.length - Math.min(names.length, 2);
  const title = formatSwNotificationTitle(isDeedOnly ? 'تنبيهات أعمال متعددة' : 'تنبيهات متعددة');
  const body = preview
    ? (rest > 0 ? `لديك ${items.length} تنبيهات: ${preview} و${rest} أخرى` : `لديك ${items.length} تنبيهات: ${preview}`)
    : `لديك ${items.length} تنبيهات`;
  return {
    title,
    body,
    tag,
    stationId: isDeedOnly ? 'deeds_summary' : 'alerts_summary',
    stationName: title,
    isPreAlert: false,
    isHijriOccasion: false,
    alertKind: isDeedOnly ? 'dua' : 'prayer',
    url: '/',
    extraData: {
      ...(fromPush ? { fromPush: true } : {}),
      isOverflowSummary: true,
      count: items.length
    }
  };
}

async function dispatchSwAlertBatch({
  individual,
  overflow,
  getItemTag,
  buildIndividualPayload,
  buildOverflowPayload,
  visibilityTracker = null
}) {
  const tasks = individual.map(item => {
    const t = getItemTag(item);
    return { payload: buildIndividualPayload(item), tags: t ? [t] : [] };
  });
  if (overflow.length > 0) {
    const overflowTags = [];
    for (const item of overflow) {
      const t = getItemTag(item);
      if (t && !overflowTags.includes(t)) overflowTags.push(t);
    }
    tasks.push({ payload: buildOverflowPayload(overflow), tags: overflowTags });
  }
  const results = await Promise.all(
    tasks.map(task => showSwAlertNotification({ ...task.payload, visibilityTracker }))
  );
  const shownTags = [];
  const failedTags = [];
  let shownCount = 0;
  for (let i = 0; i < results.length; i++) {
    if (results[i]) {
      shownCount++;
      for (const t of tasks[i].tags) shownTags.push(t);
    } else {
      for (const t of tasks[i].tags) failedTags.push(t);
    }
  }
  return { shownTags, failedTags, shownCount };
}

async function checkScheduledAlertsInSw(nowMs = Date.now(), { lateMs = 0, backgroundSync = false } = {}) {
  const plan = await enqueueFiredCacheOp(async () => {
    const [schedule, rawFired] = await Promise.all([
      readAlertCacheJson(ALERT_SCHEDULE_KEY),
      readAlertCacheJson(ALERT_FIRED_KEY)
    ]);
    if (!schedule || schedule.enabled === false || !Array.isArray(schedule.stations) || !schedule.stations.length) return null;
    const catchupMs = Number.isFinite(schedule.catchupMs) && schedule.catchupMs > 0
      ? schedule.catchupMs
      : DEFAULT_ALERT_CATCHUP_MS;
    const fired = await loadPrunedFiredMap(schedule, schedule.stations.map(st => st?.tag), rawFired);

    const pauseMuted = isScheduleExcusedPaused(schedule);
    const freshCandidates = [];
    const staleMissed = [];
    for (const st of schedule.stations) {
      if (!st || typeof st.timeMs !== 'number' || Number.isNaN(st.timeMs) || !st.tag) continue;
      if (pauseMuted || st.excusedMuted === true) {
        const baseId = (st.isPreAlert && st.baseStationId) ? st.baseStationId : st.id;
        if (EXCUSED_MUTE_STATION_IDS.has(baseId)) continue;
      }
      if (fired[st.tag]) continue;
      const elapsed = nowMs - st.timeMs;
      if (elapsed < 0) continue;
      const isShortWindow = Boolean(st.isPreAlert || st.isDeedAlert || st.isHijriOccasion);
      const freshCutoffMs = isShortWindow ? catchupMs : Math.max(catchupMs, lateMs);
      if (elapsed <= freshCutoffMs) {
        freshCandidates.push(st);
      } else if (backgroundSync && elapsed <= BACKGROUND_STALE_SUMMARY_MAX_MS) {
        staleMissed.push(st);
      }
    }

    if (!freshCandidates.length && !staleMissed.length) return null;

    const { individual, overflow: collapsed } = splitPassNotifications(freshCandidates, {
      existingOverflow: staleMissed,
      rankCompare: (a, b) =>
        (getSwAlertPriorityRank(b) - getSwAlertPriorityRank(a)) ||
        (b.timeMs - a.timeMs)
    });

    let claimedAny = false;
    for (const st of [...individual, ...collapsed]) {
      if (st?.tag && !fired[st.tag]) {
        fired[st.tag] = true;
        claimedAny = true;
      }
    }
    if (claimedAny) {
      await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
    }
    return { schedule, individual, overflow: collapsed, dayKey: schedule.dayKey || '' };
  });

  if (!plan) return 0;

  const { schedule, individual, overflow: collapsed, dayKey } = plan;
  const { shownTags, failedTags, shownCount } = await dispatchSwAlertBatch({
    individual,
    overflow: collapsed,
    getItemTag: st => st?.tag || '',
    buildIndividualPayload: st => {
      const isPreAlert = Boolean(st.isPreAlert);
      const isHijriOccasion = Boolean(st.isHijriOccasion);
      const title = isPreAlert
        ? (st.title || formatSwNotificationTitle(st.name ? `تذكير قبل ${st.name}` : 'تذكير قبل الصلاة'))
        : (isHijriOccasion ? (st.title || 'تذكير بمناسبة هجرية — إعمالي') : formatSwNotificationTitle(st.name));
      const body = isPreAlert
        ? (st.body || formatSwPreAlertBody(st.preAlertMinutes || schedule.preAlertMinutes, st.name, st.formattedTime))
        : (isHijriOccasion ? (st.body || st.name) : `حان الآن وقت ${st.name} (${st.formattedTime})`);
      const notifData = {};
      if (isHijriOccasion) {
        if (st.occasionKey) notifData.occasionKey = st.occasionKey;
        if (st.occasionPhase) notifData.occasionPhase = st.occasionPhase;
      }
      if (st.isDeedAlert) {
        notifData.isDeedAlert = true;
        if (st.deedId) notifData.deedId = st.deedId;
      }
      return {
        title,
        body,
        tag: st.tag,
        stationId: st.id,
        stationName: st.name,
        isPreAlert,
        isHijriOccasion,
        fastingType: typeof st.fastingType === 'string' ? st.fastingType : '',
        alertKind: typeof st.alertKind === 'string' ? st.alertKind : '',
        url: (isHijriOccasion || st.isDeedAlert) ? (st.url || '') : '',
        extraData: notifData
      };
    },
    buildOverflowPayload: items => {
      const summaryDayKey = schedule.dayKey || formatUtcDateKey(new Date(nowMs));
      const summaryTag = `${summaryDayKey}-alerts-summary-${Math.floor(nowMs / 60000)}`;
      const isDeedOnly = items.every(st => Boolean(st?.isDeedAlert));
      return buildSwOverflowSummaryPayload(items, summaryTag, { isDeedOnly });
    }
  });

  if (failedTags.length > 0) {
    await rollbackClaimedFiredTagsInSw(failedTags);
  }
  if (shownTags.length > 0) {
    await broadcastFiredAlertsInSw(shownTags, dayKey);
  }
  return shownCount;
}

function isScheduleExcusedPaused(schedule) {
  if (!schedule || typeof schedule !== 'object') return false;
  return typeof schedule.excusedPauseActive === 'boolean'
    ? schedule.excusedPauseActive
    : schedule.excusedMuted === true;
}

function isTimeInExcusedWindows(targetMs, excusedWindows) {
  if (!Number.isFinite(targetMs) || !Array.isArray(excusedWindows) || !excusedWindows.length) return false;
  for (const win of excusedWindows) {
    if (!Array.isArray(win) || win.length < 2) continue;
    const startMs = Number(win[0]);
    const endMs = Number(win[1]);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && targetMs >= startMs && targetMs < endMs) {
      return true;
    }
  }
  return false;
}

async function loadPrunedFiredMap(schedule, extraTags = [], rawFired = undefined) {
  const validKeySet = new Set(expandValidDayKeys(schedule?.dayKey || formatUtcDateKey(new Date())));
  if (Array.isArray(schedule?.validDayKeys)) {
    for (const k of schedule.validDayKeys) {
      const cleanKey = trimStr(k);
      if (cleanKey) validKeySet.add(cleanKey);
    }
  }
  addTagDateKeys(validKeySet, extraTags);
  const source = rawFired !== undefined ? rawFired : await readAlertCacheJson(ALERT_FIRED_KEY);
  return pruneFiredMap(source, validKeySet);
}

async function tryShowSwNotification(title, options, visibilityTracker = null) {
  if (typeof self.registration?.showNotification !== 'function') return false;
  try {
    await self.registration.showNotification(title, options);
    if (visibilityTracker) visibilityTracker.shown = true;
    return true;
  } catch {
    return false;
  }
}

function showBareVisibleNotification(title, body, visibilityTracker = null) {
  return tryShowSwNotification(title || 'إعمالي', {
    body: body || 'تحديث تنبيهات الصلاة'
  }, visibilityTracker);
}

async function displaySwNotification(title, {
  body,
  tag,
  data,
  actions = null,
  silent = undefined,
  renotify = undefined,
  requireInteraction = undefined,
  vibrate = null,
  fallbackOptions = null,
  allowBareFallback = false,
  visibilityTracker = null
}) {
  if (typeof self.registration?.showNotification !== 'function') return false;
  const baseOptions = {
    body,
    icon: './assets/icons/icon-192.png',
    badge: './assets/icons/icon-192.png',
    tag,
    ...(typeof silent === 'boolean' ? { silent } : {}),
    ...(typeof renotify === 'boolean' ? { renotify } : {}),
    dir: 'rtl',
    lang: 'ar',
    data
  };
  const hasExtended = Boolean(actions || typeof requireInteraction === 'boolean' || Array.isArray(vibrate));
  const options = hasExtended
    ? {
        ...baseOptions,
        ...(typeof requireInteraction === 'boolean' ? { requireInteraction } : {}),
        ...(Array.isArray(vibrate) ? { vibrate } : {}),
        ...(actions ? { actions } : {})
      }
    : baseOptions;
  const retryOptions = fallbackOptions || (hasExtended ? baseOptions : null);
  if (await tryShowSwNotification(title, options, visibilityTracker)) return true;
  if (retryOptions && await tryShowSwNotification(title, retryOptions, visibilityTracker)) return true;
  return allowBareFallback ? showBareVisibleNotification(title, body, visibilityTracker) : false;
}

function sanitizeSuppressedClickUrl(rawUrl) {
  const trimmed = trimStr(rawUrl);
  if (!trimmed) return '/';
  try {
    const parsed = new URL(trimmed, self.location.href);
    if (parsed.origin !== self.location.origin) return '/';
    if (parsed.searchParams.has('playAdhan')) {
      parsed.searchParams.delete('playAdhan');
      parsed.searchParams.delete('fastingType');
      parsed.searchParams.delete('alertKind');
    }
    const pathname = parsed.pathname === '/index.html' ? '/' : parsed.pathname;
    const search = parsed.searchParams.toString();
    return `${pathname}${search ? `?${search}` : ''}${parsed.hash || ''}`;
  } catch {
    return '/';
  }
}

function unpackNotificationAlertMeta(rawData = {}) {
  const d = rawData && typeof rawData === 'object' ? rawData : {};
  const stationId = typeof d.stationId === 'string' ? d.stationId : '';
  const stationName = typeof d.stationName === 'string' ? d.stationName : '';
  const fastingType = typeof d.fastingType === 'string' ? d.fastingType : '';
  const alertKind = typeof d.alertKind === 'string' ? d.alertKind : '';
  const isPreAlert = Boolean(d.isPreAlert);
  const isHijriOccasion = Boolean(d.isHijriOccasion);
  const isSuppressed = Boolean(
    d.coalesced ||
    d.prefMuted ||
    d.excusedMuted ||
    d.fastRecommendedMuted ||
    d.removedStationMuted
  );
  const { isAdhanStation, url } = isSuppressed
    ? { isAdhanStation: false, url: '/' }
    : resolveAlertClickUrl(stationId, isPreAlert || isHijriOccasion, { fastingType, alertKind });
  return { stationId, stationName, fastingType, alertKind, isPreAlert, isHijriOccasion, isSuppressed, isAdhanStation, url };
}

async function showSwAlertNotification({
  title,
  body,
  tag,
  stationId = '',
  stationName = '',
  isPreAlert = false,
  isHijriOccasion = false,
  fastingType = '',
  alertKind = '',
  url = '',
  extraData = null,
  visibilityTracker = null
}) {
  const { isAdhanStation, url: defaultClickUrl } = unpackNotificationAlertMeta({ stationId, isPreAlert, isHijriOccasion, fastingType, alertKind });
  const resolvedAlertKind = alertKind || (isHijriOccasion ? 'dua' : (isAdhanStation ? 'adhan' : 'prayer'));
  const clickUrl = trimStr(url, defaultClickUrl);
  const data = {
    url: clickUrl,
    stationId,
    stationName,
    isPreAlert,
    isHijriOccasion,
    alertKind: resolvedAlertKind,
    ...(fastingType ? { fastingType } : {}),
    ...(extraData || {})
  };
  const actions = isAdhanStation
    ? [
        { action: 'play', title: 'تشغيل الأذان' },
        { action: 'stop', title: 'إيقاف الأذان' }
      ]
    : null;
  const shown = await displaySwNotification(title, {
    body,
    tag,
    data,
    actions,
    visibilityTracker,
    ...(isAdhanStation
      ? {
          silent: false,
          renotify: true,
          requireInteraction: true,
          vibrate: [300, 150, 300, 150, 400]
        }
      : {})
  });
  if (shown && isAdhanStation) {
    await postToPreferredWindowClient({
      type: 'PLAY_ADHAN',
      prayerId: stationId,
      stationName,
      fastingType,
      alertKind: resolvedAlertKind,
      fromPush: Boolean(extraData?.fromPush)
    });
  }
  return shown;
}

function showSilentCoalescedNotification({
  title = 'إعمالي',
  body = '',
  tag = '',
  preserveLiveTag = false,
  stationId = '',
  stationName = '',
  alertKind = 'prayer',
  url = '/',
  extraData = null,
  visibilityTracker = null
} = {}) {
  const baseTag = tag || `${formatUtcDateKey(new Date())}-push-fallback`;
  const resolvedTag = preserveLiveTag && tag && !tag.endsWith('-coalesced')
    ? `${tag}-coalesced`
    : baseTag;
  const resolvedBody = body || 'تحديث تنبيهات الصلاة';
  return displaySwNotification(title || 'إعمالي', {
    body: resolvedBody,
    tag: resolvedTag,
    silent: true,
    renotify: false,
    data: {
      url: sanitizeSuppressedClickUrl(url),
      stationId,
      stationName,
      alertKind,
      ...(extraData || {})
    },
    fallbackOptions: {
      body: resolvedBody,
      tag: resolvedTag,
      silent: true,
      renotify: false
    },
    allowBareFallback: true,
    visibilityTracker
  });
}

self.addEventListener('message', e => {
  const data = e?.data;
  if (!data || typeof data !== 'object') return;
  const waitForWork = (evt, work) => {
    if (typeof evt.waitUntil === 'function') evt.waitUntil(work);
  };
  if (data.type === 'SYNC_PRAYER_SCHEDULE' && data.schedule && Array.isArray(data.schedule.stations)) {
    const incoming = data.schedule;
    waitForWork(e, enqueueFiredCacheOp(async () => {
      const nextStations = [...incoming.stations];
      const nextSchedule = { ...incoming, stations: nextStations };
      const isDeedCategoryEnabled = prefKey => {
        if (incoming.enabled === false) return false;
        if (prefKey === 'nightPrayer') return incoming.nightPrayerEnabled === true || incoming.alertPrefs?.nightPrayer === true;
        if (prefKey === 'nawafil') return incoming.nawafilEnabled === true || incoming.alertPrefs?.nawafil === true;
        return incoming.extraStationsEnabled === true || incoming.alertPrefs?.extraStations === true;
      };
      const anyTimedDeedEnabled = incoming.enabled !== false && (
        incoming.extraStationsEnabled === true ||
        incoming.nawafilEnabled === true ||
        incoming.nightPrayerEnabled === true
      );
      if (!anyTimedDeedEnabled) {
        nextSchedule.stations = nextStations.filter(st => st?.isDeedAlert !== true);
      } else if (incoming.includesTimedDeeds === false) {
        const existing = await readAlertCacheJson(ALERT_SCHEDULE_KEY);
        const incomingFp = typeof incoming.contextFingerprint === 'string' ? incoming.contextFingerprint : '';
        const existingFp = typeof existing?.contextFingerprint === 'string' ? existing.contextFingerprint : '';
        if (incomingFp && existingFp && incomingFp === existingFp && Array.isArray(existing.stations)) {
          const validDaySet = new Set(expandValidDayKeys(incoming.validDayKeys || incoming.dayKey));
          const seenTags = new Set(nextStations.map(st => st?.tag).filter(Boolean));
          let merged = false;
          for (const st of existing.stations) {
            if (!st || st.isDeedAlert !== true || !st.tag || seenTags.has(st.tag)) continue;
            const deedPrefKey = typeof st.alertPrefKey === 'string' && st.alertPrefKey ? st.alertPrefKey : 'extraStations';
            if (!isDeedCategoryEnabled(deedPrefKey)) continue;
            const prefix = extractTagDatePrefix(st.tag);
            if (!prefix || !validDaySet.has(prefix)) continue;
            nextStations.push(st);
            seenTags.add(st.tag);
            merged = true;
          }
          if (merged) {
            nextStations.sort((a, b) => (Number(a?.timeMs) || 0) - (Number(b?.timeMs) || 0));
          }
        }
      }
      await writeAlertCacheJson(ALERT_SCHEDULE_KEY, nextSchedule);
    }));
  } else if (data.type === 'SYNC_PUSH_CONTEXT' && data.context && typeof data.context === 'object') {
    const context = data.context;
    waitForWork(e, enqueueFiredCacheOp(() => writePushContextIfChanged(context)));
  } else if (data.type === 'CLEAR_PUSH_CONTEXT') {
    waitForWork(e, enqueueFiredCacheOp(async () => {
      lastWrittenPushContextJson = null;
      await withAlertCache(PUSH_CONTEXT_KEY, async (cache, url) => {
        await cache.delete(url);
        return true;
      }, false);
      const existing = await readAlertCacheJson(ALERT_SCHEDULE_KEY);
      if (!existing || existing.enabled !== false) {
        await writeAlertCacheJson(ALERT_SCHEDULE_KEY, {
          ...(existing && typeof existing === 'object' ? existing : {}),
          enabled: false,
          alertPrefs: {
            ...(existing?.alertPrefs && typeof existing.alertPrefs === 'object' ? existing.alertPrefs : {}),
            enabled: false
          },
          stations: [],
          updatedAt: Date.now()
        });
      }
    }));
  } else if (data.type === 'STOP_ADHAN') {
    const sourceClientId = typeof e?.source?.id === 'string' ? e.source.id : '';
    const stopPayload = {
      type: 'STOP_ADHAN',
      playbackId: typeof data.playbackId === 'string' ? data.playbackId : '',
      stoppedAt: Number.isFinite(data.stoppedAt) ? data.stoppedAt : Date.now(),
      tabId: typeof data.tabId === 'string' ? data.tabId : ''
    };
    waitForWork(e, broadcastToWindowClients(stopPayload, { excludeClientId: sourceClientId }));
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
    const sourceClientId = typeof e?.source?.id === 'string' ? e.source.id : '';
    const dayKey = typeof data.dayKey === 'string' ? data.dayKey : '';
    waitForWork(e, enqueueFiredCacheOp(async () => {
      const existing = await readAlertCacheJson(ALERT_FIRED_KEY);
      const validKeys = new Set(expandValidDayKeys(data.validDayKeys || dayKey));
      addTagDateKeys(validKeys, incomingTags);
      const fired = pruneFiredMap(existing, validKeys);
      for (const t of incomingTags) fired[t] = true;
      await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
    }).then(() => broadcastFiredAlertsInSw(incomingTags, dayKey, { excludeClientId: sourceClientId })));
  } else if (data.type === 'SKIP_WAITING') {
    if (typeof self.skipWaiting === 'function') self.skipWaiting();
  } else if (data.type === 'WARM_SECONDARY_ROUTES') {
    const replyPort = e.ports?.[0];
    waitForWork(e, warmSecondaryRoutes().then(() => {
      try { replyPort?.postMessage({ ok: secondaryWarmCompleted, cacheName: CACHE_NAME }); } catch {}
    }));
  }
});

self.addEventListener('periodicsync', e => {
  if (e?.tag === PERIODIC_SYNC_TAG) {
    e.waitUntil(checkScheduledAlertsInSw(Date.now(), {
      lateMs: BACKGROUND_PRAYER_LATE_ALERT_MS,
      backgroundSync: true
    }));
  }
});

function parsePushPayload(pushData) {
  if (!pushData) return null;
  try {
    const parsed = typeof pushData.json === 'function' ? pushData.json() : null;
    if (parsed && typeof parsed === 'object') {
      const inner = (parsed.data && typeof parsed.data === 'object') ? parsed.data : parsed;
      return { ...parsed, ...inner };
    }
  } catch {}
  try {
    const text = typeof pushData.text === 'function' ? pushData.text() : '';
    if (text) return { body: text };
  } catch {}
  return null;
}

function resolvePushMuteReason({
  stationId,
  baseStationId,
  isPreAlert,
  isHijriOccasion,
  preAlertMinutes,
  fastingType,
  targetTimeMs,
  fallbackDatePrefix,
  hasDeedsPayload,
  schedule,
  pushCtx
}) {
  const effectivePrefs = (schedule?.alertPrefs && typeof schedule.alertPrefs === 'object')
    ? schedule.alertPrefs
    : ((pushCtx?.alertPrefs && typeof pushCtx.alertPrefs === 'object') ? pushCtx.alertPrefs : null);

  if (schedule?.enabled === false || effectivePrefs?.enabled === false) {
    return { body: 'تحديث تنبيهات الصلاة', tag: `${fallbackDatePrefix}-alerts-disabled-muted`, extraData: { prefMuted: true } };
  }

  const pushPrefKey = resolveSwPushPrefKey(baseStationId || stationId, { isHijriOccasion, hasDeedsList: hasDeedsPayload });
  if (effectivePrefs && pushPrefKey && effectivePrefs[pushPrefKey] === false) {
    return { body: 'تحديث تنبيهات الصلاة', tag: `${fallbackDatePrefix}-pref-muted-${pushPrefKey}`, extraData: { prefMuted: true, mutedPrefKey: pushPrefKey } };
  }

  const rawConfiguredPre = schedule?.preAlertMinutes ?? schedule?.alertPrefs?.preAlertMinutes ?? pushCtx?.alertPrefs?.preAlertMinutes;
  const configuredPre = (rawConfiguredPre !== undefined && rawConfiguredPre !== null && rawConfiguredPre !== '') ? Number(rawConfiguredPre) : NaN;
  if (isPreAlert && Number.isFinite(configuredPre) && configuredPre !== preAlertMinutes) {
    return { body: 'تحديث تنبيهات الصلاة', tag: `${fallbackDatePrefix}-pre-alert-muted`, extraData: { prefMuted: true } };
  }

  const normalizedBaseId = trimStr(baseStationId).toLowerCase();
  const isExcusedMuted = isScheduleExcusedPaused(schedule)
    || isTimeInExcusedWindows(targetTimeMs, schedule?.excusedWindows)
    || pushCtx?.excusedMuted === true;
  if (isExcusedMuted && normalizedBaseId && EXCUSED_MUTE_STATION_IDS.has(normalizedBaseId)) {
    return { body: 'تم كتم تنبيهات الأذان لوضع العذر الشرعي', tag: `${fallbackDatePrefix}-excused-muted`, extraData: { excusedMuted: true } };
  }

  if (fastingType === 'recommended' && pushCtx && pushCtx.fastRecommended !== true) {
    return { body: 'تحديث تنبيهات الصيام المستحب', tag: `${fallbackDatePrefix}-fast-recommended-muted`, extraData: { fastRecommendedMuted: true } };
  }

  return null;
}

async function handleIncomingPush(pushData, visibilityTracker = null) {
  if (typeof self.registration?.showNotification !== 'function') return false;
  const raw = parsePushPayload(pushData) || {};
  const stationId = trimStr(raw.stationId);
  const stationName = trimStr(raw.stationName);
  const isPreAlert = raw.isPreAlert === true || raw.isPreAlert === '1' || raw.isPreAlert === 'true';
  const isHijriOccasion = raw.isHijriOccasion === true || raw.isHijriOccasion === '1' || raw.isHijriOccasion === 'true';
  const fastingType = trimStr(raw.fastingType);
  const alertKind = trimStr(raw.alertKind);
  const baseStationId = trimStr(raw.baseStationId, stationId);
  const fireAtRaw = Number(raw.fireAtUtc);
  const baseTimeMs = Number.isFinite(fireAtRaw) && fireAtRaw > 0
    ? (fireAtRaw > 1e12 ? fireAtRaw : fireAtRaw * 1000)
    : Date.now();
  const fallbackDatePrefix = formatUtcDateKey(new Date(baseTimeMs));
  const tag = trimStr(raw.tag, `${fallbackDatePrefix}-push-${stationId || 'adhan'}-${Math.floor(baseTimeMs / 60000)}`);
  const preAlertMinutes = Number(raw.preAlertMinutes) || 0;
  const targetTimeMs = (isPreAlert && preAlertMinutes > 0)
    ? baseTimeMs + preAlertMinutes * 60000
    : baseTimeMs;

  const coalescePush = ({ extraData = null, ...opts }) => showSilentCoalescedNotification({
    title: 'إعمالي',
    stationId: baseStationId,
    stationName,
    alertKind: 'prayer',
    url: '/',
    ...opts,
    extraData: { fromPush: true, coalesced: true, ...(extraData || {}) },
    visibilityTracker
  }).then(() => false);

  const normalizedBaseId = baseStationId.toLowerCase();
  const normalizedStationId = stationId.toLowerCase();
  if (REMOVED_ALERT_STATION_IDS.has(normalizedBaseId) || REMOVED_ALERT_STATION_IDS.has(normalizedStationId)) {
    return coalescePush({
      body: 'تحديث تنبيهات الصلاة',
      tag: `${fallbackDatePrefix}-removed-station-muted`,
      extraData: { removedStationMuted: true }
    });
  }

  const formattedTime = trimStr(raw.formattedTime);

  let deedsList = null;
  if (raw.deeds) {
    let parsedDeeds = null;
    if (Array.isArray(raw.deeds)) {
      parsedDeeds = raw.deeds;
    } else if (typeof raw.deeds === 'string') {
      try {
        const parsed = JSON.parse(raw.deeds);
        if (Array.isArray(parsed)) parsedDeeds = parsed;
      } catch {}
    }
    if (Array.isArray(parsedDeeds)) {
      const clean = parsedDeeds.filter(d => d && d.id != null && typeof d.t === 'string' && d.t.trim());
      if (clean.length > 0) deedsList = clean;
    }
  }

  const plan = await enqueueFiredCacheOp(async () => {
    const [schedule, pushCtx, rawFired] = await Promise.all([
      readAlertCacheJson(ALERT_SCHEDULE_KEY),
      readAlertCacheJson(PUSH_CONTEXT_KEY),
      readAlertCacheJson(ALERT_FIRED_KEY)
    ]);
    const muteReason = resolvePushMuteReason({
      stationId,
      baseStationId,
      isPreAlert,
      isHijriOccasion,
      preAlertMinutes,
      fastingType,
      targetTimeMs,
      fallbackDatePrefix,
      hasDeedsPayload: Boolean(raw.deeds),
      schedule,
      pushCtx
    });
    if (muteReason) return { kind: 'coalesce', opts: muteReason };

    if (deedsList) {
      const civilDatePrefix = extractTagDatePrefix(tag) || fallbackDatePrefix;
      const slotMatch = /^deeds_slot_(?:(?:layl|nawafil)_)?(.+?)(?:_p\d+)?$/.exec(stationId);
      const slotId = trimStr(raw.slotKey, slotMatch ? slotMatch[1] : (stationId || String(Math.floor(baseTimeMs / 60000))));
      const deedTags = deedsList.map(d => `${civilDatePrefix}-deed-${d.id}-${slotId}`);
      const fired = await loadPrunedFiredMap(schedule, [tag, ...deedTags], rawFired);
      const unfiredDeeds = [];
      for (let i = 0; i < deedsList.length; i++) {
        const deedTag = deedTags[i];
        if (!fired[deedTag]) {
          unfiredDeeds.push({ deed: deedsList[i], deedTitle: deedsList[i].t.trim(), deedTag });
        }
      }
      if (!unfiredDeeds.length) {
        const firstDeed = deedsList[0];
        return { kind: 'coalesce', opts: buildDeedNotificationPayload(firstDeed, firstDeed.t.trim(), deedTags[0] || tag, formattedTime) };
      }
      const { individual: individualDeeds, overflow: overflowDeeds } = splitPassNotifications(unfiredDeeds);
      for (const entry of [...individualDeeds, ...overflowDeeds]) {
        if (entry.deedTag) fired[entry.deedTag] = true;
      }
      await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
      return { kind: 'deeds', individualDeeds, overflowDeeds, civilDatePrefix, slotId, deedTags };
    }

    const title = trimStr(raw.title) || formatSwNotificationTitle(stationName || 'تنبيه الصلاة');
    const body = trimStr(raw.body) || (stationName
      ? (formattedTime ? `حان الآن وقت ${stationName} (${formattedTime})` : `حان الآن وقت ${stationName}`)
      : 'حان الآن وقت الصلاة');

    const fired = await loadPrunedFiredMap(schedule, [tag], rawFired);
    if (fired[tag]) {
      return { kind: 'alreadyFired', title, body };
    }

    fired[tag] = true;
    await writeAlertCacheJson(ALERT_FIRED_KEY, fired);
    return { kind: 'single', title, body, dayKey: schedule?.dayKey || fallbackDatePrefix };
  });

  if (plan.kind === 'coalesce') return coalescePush(plan.opts);

  if (plan.kind === 'alreadyFired') {
    const { isAdhanStation } = unpackNotificationAlertMeta({ stationId, isPreAlert, isHijriOccasion, fastingType, alertKind });
    let preserveLiveTag = isAdhanStation;
    if (!preserveLiveTag && typeof self.registration?.getNotifications === 'function') {
      try {
        const active = await self.registration.getNotifications({ tag });
        preserveLiveTag = Array.isArray(active) && active.some(n => unpackNotificationAlertMeta(n?.data).isAdhanStation);
      } catch {}
    }
    return coalescePush({
      title: plan.title,
      body: plan.body,
      tag,
      preserveLiveTag,
      stationId,
      alertKind: alertKind || (isHijriOccasion ? 'dua' : 'prayer'),
      url: typeof raw.url === 'string' ? raw.url : '/'
    });
  }

  if (plan.kind === 'deeds') {
    const { shownTags: shownDeedTags, failedTags: failedDeedTags, shownCount } = await dispatchSwAlertBatch({
      individual: plan.individualDeeds,
      overflow: plan.overflowDeeds,
      getItemTag: entry => entry.deedTag,
      buildIndividualPayload: ({ deed, deedTitle, deedTag }) =>
        buildDeedNotificationPayload(deed, deedTitle, deedTag, formattedTime, { includeFlags: true, fromPush: true }),
      buildOverflowPayload: items => buildSwOverflowSummaryPayload(items, `${plan.civilDatePrefix}-deeds-overflow-${plan.slotId}`, { isDeedOnly: true, fromPush: true }),
      visibilityTracker
    });
    if (failedDeedTags.length > 0) {
      await rollbackClaimedFiredTagsInSw(failedDeedTags);
    }
    if (shownCount > 0) {
      await broadcastFiredAlertsInSw(shownDeedTags, plan.civilDatePrefix);
      return true;
    }
    const firstDeed = deedsList[0];
    return coalescePush(buildDeedNotificationPayload(firstDeed, firstDeed.t.trim(), plan.deedTags[0] || tag, formattedTime));
  }

  const extraData = { fromPush: true };
  if (isHijriOccasion) {
    const occasionKey = trimStr(raw.occasionKey);
    const occasionPhase = trimStr(raw.occasionPhase);
    if (occasionKey) extraData.occasionKey = occasionKey;
    if (occasionPhase) extraData.occasionPhase = occasionPhase;
  }
  const shown = await showSwAlertNotification({
    title: plan.title,
    body: plan.body,
    tag,
    stationId,
    stationName,
    isPreAlert,
    isHijriOccasion,
    fastingType,
    alertKind,
    url: typeof raw.url === 'string' ? raw.url : '',
    extraData,
    visibilityTracker
  });
  if (!shown) {
    await rollbackClaimedFiredTagsInSw([tag]);
    await showBareVisibleNotification(plan.title, plan.body, visibilityTracker);
    return false;
  }
  await broadcastFiredAlertsInSw([tag], plan.dayKey);
  return true;
}

function urlBase64ToUint8ArraySw(base64String) {
  const clean = String(base64String || '').trim();
  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

const MAX_SW_ROTATION_SYNC_PASSES = 3;

function canonicalizePushField(val) {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(canonicalizePushField);
  const out = {};
  for (const key of Object.keys(val).sort()) {
    if (val[key] !== undefined) out[key] = canonicalizePushField(val[key]);
  }
  return out;
}

function extractPushScheduleFields(src) {
  return {
    coords: src.coords ?? null,
    timezone: typeof src.timezone === 'string' ? src.timezone : '',
    cityLabel: typeof src.cityLabel === 'string' ? src.cityLabel : '',
    hijriOffset: Number.isInteger(src.hijriOffset) ? src.hijriOffset : 0,
    calcSettings: src.calcSettings ?? null,
    alertPrefs: src.alertPrefs ?? null,
    excusedMuted: Boolean(src.excusedMuted),
    fastRecommended: Boolean(src.fastRecommended),
    showAsrFadila: Boolean(src.showAsrFadila),
    showIshaOpt: Boolean(src.showIshaOpt)
  };
}

function buildPushContextDriftSnapshot(c) {
  const src = c && typeof c === 'object' ? c : {};
  return JSON.stringify(canonicalizePushField({
    sig: typeof src.sig === 'string' ? src.sig : '',
    ...extractPushScheduleFields(src)
  }));
}

async function handlePushSubscriptionChange(event) {
  const ctx = await readAlertCacheJson(PUSH_CONTEXT_KEY);
  if (!ctx || typeof ctx !== 'object' || !ctx.coords || ctx.alertPrefs?.enabled === false) {
    return false;
  }

  let vapidPublicKey = trimStr(ctx.vapidPublicKey);
  if (!vapidPublicKey) {
    try {
      const cfgRes = await fetch(new URL('/api/push/config', self.location.href).href, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json' }
      });
      if (cfgRes && cfgRes.ok) {
        const cfgData = await cfgRes.json();
        if (cfgData?.configured) vapidPublicKey = trimStr(cfgData.vapidPublicKey);
      }
    } catch {}
  }

  let sub = event?.newSubscription || null;
  if (!sub && typeof self.registration?.pushManager?.subscribe === 'function' && vapidPublicKey) {
    try {
      sub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8ArraySw(vapidPublicKey)
      });
    } catch {
      return false;
    }
  }
  const subJson = sub ? (typeof sub.toJSON === 'function' ? sub.toJSON() : sub) : null;
  if (!subJson?.endpoint) return false;

  const postPushApiJson = (path, payload) => fetch(new URL(path, self.location.href).href, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload)
  });
  const originPreviousFcmToken = trimStr(ctx.previousFcmToken) || trimStr(ctx.fcmToken);
  const basePayload = {
    previousBucketId: ctx.bucketId || undefined,
    previousBucketProof: ctx.bucketProof || undefined,
    previousFcmToken: originPreviousFcmToken || undefined,
    ...extractPushScheduleFields(ctx)
  };
  const filterStrings = arr => (Array.isArray(arr) ? arr.filter(t => typeof t === 'string' && t) : []);
  const persistAndBroadcast = async ({ fcmToken, previousFcmToken = '', bucketId, bucketProof, topics, sig, updatedAt, syncComplete }) => {
    let unsubPayload = null;
    let broadcastPayload = null;
    const persisted = await enqueueFiredCacheOp(async () => {
      const [liveCtx, liveSchedule] = await Promise.all([
        readAlertCacheJson(PUSH_CONTEXT_KEY),
        readAlertCacheJson(ALERT_SCHEDULE_KEY)
      ]);
      const resolvedBucketId = trimStr(bucketId) || trimStr(liveCtx?.bucketId);
      const resolvedBucketProof = trimStr(bucketProof) || trimStr(liveCtx?.bucketProof);
      const liveFcmToken = trimStr(liveCtx?.fcmToken);
      const candidatePrevToken = trimStr(previousFcmToken)
        || trimStr(liveCtx?.previousFcmToken)
        || (liveFcmToken && liveFcmToken !== fcmToken ? liveFcmToken : '')
        || (originPreviousFcmToken && originPreviousFcmToken !== fcmToken ? originPreviousFcmToken : '');
      const resolvedPrevToken = (candidatePrevToken && candidatePrevToken !== fcmToken) ? candidatePrevToken : '';
      if (!liveCtx || typeof liveCtx !== 'object' || liveSchedule?.enabled === false || liveCtx.alertPrefs?.enabled === false) {
        if (fcmToken) {
          unsubPayload = {
            fcmToken,
            ...(resolvedPrevToken ? { previousFcmToken: resolvedPrevToken } : {}),
            topics: Array.isArray(topics) ? topics : [],
            bucketId: resolvedBucketId,
            bucketProof: resolvedBucketProof
          };
        }
        return false;
      }
      const drifted = buildPushContextDriftSnapshot(ctx) !== buildPushContextDriftSnapshot(liveCtx);
      const effectiveSyncComplete = syncComplete !== false && !drifted;
      const hasFreshProof = Boolean(trimStr(bucketProof));
      const keepPrevToken = (effectiveSyncComplete && hasFreshProof) ? '' : resolvedPrevToken;
      const effectiveSig = effectiveSyncComplete ? trimStr(sig) : '';
      const effectiveUpdatedAt = effectiveSyncComplete ? (Number(updatedAt) || Date.now()) : 0;
      const rotatedFields = {
        fcmToken,
        ...(keepPrevToken ? { previousFcmToken: keepPrevToken } : {}),
        bucketId: resolvedBucketId,
        ...(resolvedBucketProof ? { bucketProof: resolvedBucketProof } : {}),
        topics,
        endpoint: subJson.endpoint,
        updatedAt: effectiveUpdatedAt,
        syncComplete: effectiveSyncComplete
      };
      const nextCtx = {
        ...liveCtx,
        ...rotatedFields,
        sig: effectiveSig,
        ...(vapidPublicKey ? { vapidPublicKey } : {})
      };
      if (!keepPrevToken) delete nextCtx.previousFcmToken;
      await writePushContextIfChanged(nextCtx);
      broadcastPayload = {
        type: 'PUSH_SUBSCRIPTION_ROTATED',
        ...rotatedFields,
        ...(effectiveSyncComplete === false ? { appliedTopics: topics } : {}),
        vapidPublicKey,
        sig: effectiveSig
      };
      return true;
    });
    if (unsubPayload) {
      try {
        await postPushApiJson('/api/push/unsubscribe', unsubPayload).catch(() => {});
      } catch {}
      return false;
    }
    if (broadcastPayload) {
      await broadcastToWindowClients(broadcastPayload);
    }
    return persisted;
  };
  const persistPartialFailure = (fcmToken, topics, bucketId = '', bucketProof = '') => persistAndBroadcast({
    fcmToken,
    previousFcmToken: originPreviousFcmToken,
    bucketId,
    bucketProof,
    topics,
    sig: '',
    updatedAt: 0,
    syncComplete: false
  });

  let currentToken = '';
  let currentBucketId = '';
  let currentBucketProof = '';
  let lastAppliedTopics = [];
  let pendingRemoveTopics = [];
  let pendingBestEffortRemoveTopics = [];
  let syncCompleted = false;

  try {
    for (let pass = 0; pass < MAX_SW_ROTATION_SYNC_PASSES; pass++) {
      const reqBody = pass === 0
        ? { ...basePayload, subscription: subJson, previousTopics: [] }
        : {
            ...basePayload,
            fcmToken: currentToken,
            previousTopics: Array.from(new Set([...lastAppliedTopics, ...pendingRemoveTopics])),
            ...(pendingBestEffortRemoveTopics.length ? { bestEffortRemoveTopics: pendingBestEffortRemoveTopics } : {})
          };
      let res;
      try {
        res = await postPushApiJson('/api/push/subscribe', reqBody);
      } catch {
        return false;
      }
      const applyResponseTokens = payload => {
        if (typeof payload?.fcmToken === 'string' && payload.fcmToken) currentToken = payload.fcmToken;
        if (typeof payload?.bucketId === 'string' && payload.bucketId) currentBucketId = payload.bucketId;
        if (typeof payload?.bucketProof === 'string' && payload.bucketProof) currentBucketProof = payload.bucketProof;
      };
      if (!res || !res.ok) {
        const errData = res ? await res.json().catch(() => null) : null;
        applyResponseTokens(errData);
        if (Array.isArray(errData?.appliedTopics)) lastAppliedTopics = filterStrings(errData.appliedTopics);
        return false;
      }
      const data = await res.json().catch(() => null);
      if (!data?.ok || !data.fcmToken) return false;
      applyResponseTokens(data);

      if (data.syncComplete === false) {
        lastAppliedTopics = filterStrings(data.appliedTopics);
        pendingRemoveTopics = filterStrings(data.pendingRemoveTopics);
        pendingBestEffortRemoveTopics = filterStrings(data.pendingBestEffortRemoveTopics);
        continue;
      }

      const nextTopics = filterStrings(data.topics);
      syncCompleted = true;
      return await persistAndBroadcast({
        fcmToken: currentToken,
        bucketId: currentBucketId,
        bucketProof: currentBucketProof,
        topics: nextTopics,
        sig: typeof ctx.sig === 'string' ? ctx.sig : '',
        updatedAt: Date.now(),
        syncComplete: true
      });
    }
    return false;
  } finally {
    if (!syncCompleted && currentToken) {
      await persistPartialFailure(currentToken, lastAppliedTopics, currentBucketId, currentBucketProof);
    }
  }
}

self.addEventListener('push', e => {
  const visibilityTracker = { shown: false };
  const fallback = () => showSilentCoalescedNotification({
    title: 'إعمالي',
    body: 'تحديث تنبيهات الصلاة',
    tag: `${formatUtcDateKey(new Date())}-push-fallback`,
    extraData: { fromPush: true, fallback: true },
    visibilityTracker
  }).catch(() => false);
  e.waitUntil(
    Promise.resolve()
      .then(() => handleIncomingPush(e?.data, visibilityTracker))
      .then(shown => (!visibilityTracker.shown ? fallback() : shown))
      .catch(fallback)
  );
});

self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil(handlePushSubscriptionChange(e).catch(() => false));
});

const TRANSIENT_HOME_ACTION_PARAMS = new Set([
  'playAdhan',
  'stopAdhan',
  'fastingType',
  'alertKind',
  'focus',
  'occ',
  'phase'
]);

function normalizeRouteForMatch(rawUrl, { stripHomeActionParams = false } = {}) {
  try {
    const parsed = new URL(rawUrl, self.location.href);
    const pathname = parsed.pathname === '/index.html' ? '/' : parsed.pathname;
    let search = parsed.search || '';
    if (stripHomeActionParams && pathname === '/' && search) {
      const params = new URLSearchParams(parsed.search);
      for (const k of TRANSIENT_HOME_ACTION_PARAMS) params.delete(k);
      const next = params.toString();
      search = next ? `?${next}` : '';
    }
    return { pathname, routeKey: `${pathname}${search}` };
  } catch {
    return { pathname: '', routeKey: '' };
  }
}

function broadcastStopAdhan() {
  return broadcastToWindowClients({ type: 'STOP_ADHAN', playbackId: '', stoppedAt: Date.now(), tabId: '' });
}

self.addEventListener('notificationclose', e => {
  const data = e?.notification?.data || {};
  if (data.isDeedAlert || data.coalesced) return;
  if (!unpackNotificationAlertMeta(data).isAdhanStation) return;
  if (typeof e.waitUntil === 'function') e.waitUntil(broadcastStopAdhan());
  else broadcastStopAdhan();
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const action = typeof e.action === 'string' ? e.action : '';
  if (action === 'stop') {
    e.waitUntil(broadcastStopAdhan());
    return;
  }
  const data = e.notification?.data || {};
  const { stationId, stationName, fastingType, alertKind, isHijriOccasion, isSuppressed, isAdhanStation, url: defaultUrl } = unpackNotificationAlertMeta(data);
  const clickTarget = isSuppressed ? sanitizeSuppressedClickUrl(data.url || defaultUrl) : (data.url || defaultUrl);
  const resolvedUrl = new URL(clickTarget, self.location.href).href;
  const targetRoute = normalizeRouteForMatch(resolvedUrl, { stripHomeActionParams: true });
  const targetPathname = targetRoute.pathname;
  const resolvedHasPlayAdhan = (() => {
    try { return new URL(resolvedUrl).searchParams.has('playAdhan'); } catch { return false; }
  })();

  e.waitUntil(
    getSameOriginWindowClients().then(clients => {
      const sameOriginClients = clients.filter(client => typeof client.focus === 'function');

      const matchingPathClient = sameOriginClients.find(c => {
        const clientRoute = normalizeRouteForMatch(c.url, { stripHomeActionParams: true });
        return Boolean(clientRoute.routeKey) && clientRoute.routeKey === targetRoute.routeKey;
      });
      const chosenClient = matchingPathClient || sameOriginClients[0] || null;

      if (chosenClient) {
        const chosenRoute = normalizeRouteForMatch(chosenClient.url, { stripHomeActionParams: true });
        const needsNavigation = chosenRoute.routeKey !== targetRoute.routeKey;

        const notifyClient = targetClient => {
          if (isAdhanStation && !(needsNavigation && resolvedHasPlayAdhan) && typeof targetClient?.postMessage === 'function') {
            try {
              targetClient.postMessage({ type: 'PLAY_ADHAN', prayerId: stationId, stationName, fastingType, alertKind, fromUserGesture: true });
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
