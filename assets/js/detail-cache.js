import {
  coreHooks,
  state,
  DETAIL_CHUNK_STEP
} from "./state.js";

const DETAIL_CACHE_NAME = "amli-details-v10";
const DETAIL_CHUNK_COUNT = 15;
let detailCachePromise = null;
let detailCacheOwner = null;

function hasDetailCachesApi() {
  return typeof caches !== "undefined" && Boolean(caches) && typeof caches.open === "function";
}

function isSwControlledPage() {
  try {
    return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

function getDetailCacheHandle() {
  if (!hasDetailCachesApi()) return Promise.resolve(null);
  if (detailCacheOwner !== caches) {
    detailCacheOwner = caches;
    detailCachePromise = null;
  }
  if (!detailCachePromise) {
    detailCachePromise = caches.open(DETAIL_CACHE_NAME).catch(() => {
      if (detailCacheOwner === caches) detailCachePromise = null;
      return null;
    });
  }
  return detailCachePromise;
}

function resetDetailCacheHandle() {
  detailCachePromise = null;
  detailCacheOwner = null;
}

async function matchInDetailCache(relUrl) {
  if (!hasDetailCachesApi()) return null;
  try {
    const cache = await getDetailCacheHandle();
    if (!cache) return null;
    const res = await cache.match(relUrl);
    return res && res.ok ? res : null;
  } catch {
    return null;
  }
}

async function putInDetailCache(relUrl, res) {
  if (!res || !res.ok || !hasDetailCachesApi()) return false;
  try {
    const cache = await getDetailCacheHandle();
    if (!cache) return false;
    await cache.put(relUrl, res.clone());
    return true;
  } catch {
    return false;
  }
}

function isAbortErr(err, signal) {
  return Boolean(signal?.aborted || err?.name === "AbortError");
}

async function runAbortablePool(items, workerFn, { concurrency = 3, signal, isAborted } = {}) {
  let aborted = Boolean(signal?.aborted || isAborted?.());
  if (!Array.isArray(items) || !items.length || aborted) {
    return { aborted };
  }
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < items.length) {
      if (aborted || signal?.aborted || isAborted?.()) {
        aborted = true;
        return;
      }
      const item = items[nextIdx++];
      try {
        await workerFn(item);
      } catch (err) {
        if (isAbortErr(err, signal)) {
          aborted = true;
          return;
        }
        throw err;
      }
    }
  };
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { aborted };
}

function fetchCachedDetailChunk(bucket, {
  cache,
  inflight,
  forceRefresh: forceRefreshOpt = false,
  cacheOnly = false,
  skipCacheMatch = false,
  signal = null,
  dedupeWithSignal = true,
  throwOnError = true,
  parseChunk = parsed => parsed,
  onCachePutFailed = null
} = {}) {
  const chunkKey = `details/chunk_${bucket}.json`;
  const stale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(chunkKey);
  const forceRefresh = Boolean(forceRefreshOpt || stale);
  const swControlled = isSwControlledPage();
  if (!forceRefresh && !cacheOnly && cache && cache.has(bucket)) {
    return Promise.resolve(cache.get(bucket));
  }
  const canDedupe = Boolean(!cacheOnly && inflight && (dedupeWithSignal || !signal));
  const existing = canDedupe ? inflight.get(bucket) : null;
  if (existing && (!forceRefresh || existing.forceRefresh)) {
    return existing.promise;
  }
  const relUrl = `./data/${chunkKey}`;
  const fetchOpts = {};
  if (forceRefresh) fetchOpts.cache = "reload";
  if (signal) fetchOpts.signal = signal;
  const readCached = async (isCacheOnly = false, recordHash = true) => {
    const cachedRes = await matchInDetailCache(relUrl);
    if (!cachedRes) return null;
    if (isCacheOnly) {
      if (recordHash) coreHooks.recordManifestFileHash?.(chunkKey);
      return true;
    }
    try {
      const val = parseChunk(await cachedRes.json(), chunkKey, { fromCache: true, recordHash });
      if (val !== null && val !== undefined) {
        if (cache) cache.set(bucket, val);
        if (recordHash) coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      }
    } catch {}
    return null;
  };
  const tryFallback = () => (forceRefresh && !cacheOnly && !swControlled)
    ? readCached(false, !throwOnError)
    : Promise.resolve(null);
  const promise = (async () => {
    if (!forceRefresh && !swControlled && !skipCacheMatch) {
      const cached = await readCached(cacheOnly, true);
      if (cached !== null) return cached;
    }
    try {
      const res = Object.keys(fetchOpts).length > 0
        ? await fetch(relUrl, fetchOpts)
        : await fetch(relUrl);
      if (!res || !res.ok) {
        if (throwOnError) throw new Error(`HTTP ${res ? res.status : 0}`);
        return tryFallback();
      }
      if (swControlled) {
        if (cacheOnly) {
          try {
            if (res.body && typeof res.body.cancel === "function") {
              await res.body.cancel().catch(() => {});
            }
          } catch {}
          coreHooks.recordManifestFileHash?.(chunkKey);
          return true;
        }
        const val = parseChunk(await res.json(), chunkKey, { fromCache: false });
        if (val !== null && val !== undefined && cache) cache.set(bucket, val);
        coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      }
      const cachePutPromise = putInDetailCache(relUrl, res);
      if (cacheOnly) {
        const storedInCache = await cachePutPromise;
        if (storedInCache) {
          coreHooks.recordManifestFileHash?.(chunkKey);
          return true;
        }
        if (typeof onCachePutFailed === "function") {
          const parsed = await res.json();
          await onCachePutFailed(parsed, chunkKey, { cacheOnly: true });
          return true;
        }
        const val = parseChunk(await res.json(), chunkKey, { fromCache: false });
        if (val !== null && val !== undefined && cache) cache.set(bucket, val);
        coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      }
      const raw = await res.json();
      const val = parseChunk(raw, chunkKey, { fromCache: false });
      if (val !== null && val !== undefined && cache) cache.set(bucket, val);
      const storedInCache = await cachePutPromise;
      if (storedInCache) {
        coreHooks.recordManifestFileHash?.(chunkKey);
      } else if (typeof onCachePutFailed === "function") {
        await onCachePutFailed(raw, chunkKey, { cacheOnly: false });
      } else if (!throwOnError) {
        coreHooks.recordManifestFileHash?.(chunkKey);
      }
      return val;
    } catch (err) {
      if (isAbortErr(err, signal)) throw err;
      const fallback = await tryFallback();
      if (fallback !== null) return fallback;
      if (throwOnError) throw err;
      return null;
    }
  })().finally(() => {
    if (canDedupe && inflight.get(bucket)?.promise === promise) {
      inflight.delete(bucket);
    }
  });
  if (canDedupe) inflight.set(bucket, { promise, forceRefresh });
  return promise;
}

function createCachedIdbOpener({ name, version = 1, stores = [] } = {}) {
  let dbPromise = null;
  const storeNames = Array.isArray(stores) ? stores.slice() : [];
  const reset = () => {
    dbPromise = null;
  };
  const hasCached = () => Boolean(dbPromise);
  const open = () => {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === "undefined" || !indexedDB || typeof indexedDB.open !== "function") {
      return Promise.resolve(null);
    }
    let failedSync = false;
    let currentPromise = null;
    currentPromise = new Promise(resolve => {
      const clearIfCurrent = () => {
        if (currentPromise && dbPromise === currentPromise) {
          dbPromise = null;
        }
      };
      const fail = () => {
        failedSync = true;
        clearIfCurrent();
        resolve(null);
      };
      try {
        const req = indexedDB.open(name, version);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (let i = 0; i < storeNames.length; i++) {
            const storeName = storeNames[i];
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try { db.close(); } catch {}
            clearIfCurrent();
          };
          db.onclose = clearIfCurrent;
          resolve(db);
        };
        req.onerror = req.onblocked = fail;
      } catch {
        fail();
      }
    });
    if (!failedSync) {
      dbPromise = currentPromise;
    }
    return currentPromise;
  };
  return { open, reset, hasCached };
}

function getRequiredDetailBuckets(items = state.data) {
  if (!Array.isArray(items) || !items.length) return [];
  const buckets = new Set();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const id = Number(it.id);
    if (Number.isFinite(id) && id >= 0) {
      buckets.add(Math.floor(id / DETAIL_CHUNK_STEP));
    }
  }
  return Array.from(buckets).sort((a, b) => a - b);
}

export {
  DETAIL_CACHE_NAME,
  DETAIL_CHUNK_COUNT,
  hasDetailCachesApi,
  isSwControlledPage,
  getDetailCacheHandle,
  resetDetailCacheHandle,
  putInDetailCache,
  fetchCachedDetailChunk,
  isAbortErr,
  runAbortablePool,
  createCachedIdbOpener,
  getRequiredDetailBuckets
};
