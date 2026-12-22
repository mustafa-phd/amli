// Lazy ES module: offline-details
// On-demand detail chunk loading and offline library pack downloader (extracted from core-app.js)

import {
  $,
  state,
  coreHooks,
  lazyHooks,
  MAFATIH_DETAIL_IDB_WARM_KEY,
  safeGetStorageItem,
  isAbortErr,
  runAbortablePool,
  getCitationChunkManifestKey,
  getRequiredDetailBuckets,
  hasDetailCachesApi,
  isSwControlledPage,
  getDetailCacheHandle,
  resetDetailCacheHandle,
  matchInDetailCache,
  putInDetailCache
} from "./state.js";

const DETAIL_CACHE_NAME = "amli-details-v2";
const FULL_INDEX_MANIFEST_KEY = "mafatih_index.json";
const FULL_INDEX_REL_URL = "./data/mafatih_index.json";
const detailChunkCache = new Map();
const detailChunkInflight = new Map();

function invalidateDetailChunk(bucket) {
  detailChunkCache.delete(bucket);
  detailChunkInflight.delete(bucket);
}

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  const abortErr = new Error("Aborted");
  abortErr.name = "AbortError";
  throw abortErr;
}

function getDetailChunkManifestKey(bucket) {
  return `details/chunk_${bucket}.json`;
}

async function cacheOfflineFullIndex({ signal, forceRefresh = false } = {}) {
  throwIfAborted(signal);
  const stale = typeof coreHooks.isManifestFileStale === "function" &&
    coreHooks.isManifestFileStale(FULL_INDEX_MANIFEST_KEY);
  const shouldReload = Boolean(forceRefresh || stale);
  const swControlled = isSwControlledPage();
  const fetchOpts = {};
  if (shouldReload) fetchOpts.cache = "reload";
  if (signal) fetchOpts.signal = signal;
  const res = Object.keys(fetchOpts).length > 0
    ? await fetch(FULL_INDEX_REL_URL, fetchOpts)
    : await fetch(FULL_INDEX_REL_URL);
  if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 0}`);
  if (swControlled) {
    try {
      if (res.body && typeof res.body.cancel === "function") {
        await res.body.cancel().catch(() => {});
      }
    } catch {}
    coreHooks.recordManifestFileHash?.(FULL_INDEX_MANIFEST_KEY);
    return true;
  }
  const stored = await putInDetailCache(FULL_INDEX_REL_URL, res);
  if (stored) {
    coreHooks.recordManifestFileHash?.(FULL_INDEX_MANIFEST_KEY);
    return true;
  }
  throw new Error("Failed to cache mafatih_index.json");
}

function loadDetailChunk(bucket, options = {}) {
  const chunkFile = getDetailChunkManifestKey(bucket);
  const stale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(chunkFile);
  const forceRefresh = Boolean((options && options.forceRefresh) || stale);
  const cacheOnly = Boolean(options && options.cacheOnly);
  const skipCacheMatch = Boolean(options && options.skipCacheMatch);
  const swControlled = isSwControlledPage();
  if (!forceRefresh && !cacheOnly && detailChunkCache.has(bucket)) {
    return Promise.resolve(detailChunkCache.get(bucket));
  }
  const existing = !cacheOnly ? detailChunkInflight.get(bucket) : null;
  if (existing && (!forceRefresh || existing.forceRefresh)) {
    return existing.promise;
  }
  const relUrl = `./data/details/chunk_${bucket}.json`;
  const fetchOpts = {};
  if (forceRefresh) fetchOpts.cache = "reload";
  if (options && options.signal) fetchOpts.signal = options.signal;
  const req = (async () => {
    if (!forceRefresh && !swControlled && !skipCacheMatch) {
      const cachedRes = await matchInDetailCache(relUrl);
      if (cachedRes) {
        if (cacheOnly) {
          coreHooks.recordManifestFileHash?.(chunkFile);
          return true;
        }
        try {
          const cachedChunk = await cachedRes.json();
          detailChunkCache.set(bucket, cachedChunk);
          coreHooks.recordManifestFileHash?.(chunkFile);
          return cachedChunk;
        } catch {}
      }
    }
    try {
      const res = Object.keys(fetchOpts).length > 0
        ? await fetch(relUrl, fetchOpts)
        : await fetch(relUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (swControlled) {
        if (cacheOnly) {
          try {
            if (res.body && typeof res.body.cancel === "function") {
              await res.body.cancel().catch(() => {});
            }
          } catch {}
          coreHooks.recordManifestFileHash?.(chunkFile);
          return true;
        }
        const chunk = await res.json();
        detailChunkCache.set(bucket, chunk);
        coreHooks.recordManifestFileHash?.(chunkFile);
        return chunk;
      }
      const cachePutPromise = putInDetailCache(relUrl, res);
      if (cacheOnly) {
        const storedInCache = await cachePutPromise;
        if (storedInCache) {
          coreHooks.recordManifestFileHash?.(chunkFile);
          return true;
        }
        const chunk = await res.json();
        if (typeof coreHooks.writeChunkToIdb === "function") {
          const written = await coreHooks.writeChunkToIdb(chunk).catch(() => false);
          if (written) coreHooks.recordManifestFileHash?.(chunkFile);
        }
        return true;
      }
      const chunk = await res.json();
      detailChunkCache.set(bucket, chunk);
      const storedInCache = await cachePutPromise;
      if (storedInCache) {
        coreHooks.recordManifestFileHash?.(chunkFile);
      } else if (typeof coreHooks.writeChunkToIdb === "function") {
        const persistPromise = coreHooks.writeChunkToIdb(chunk)
          .then(written => {
            if (written && typeof coreHooks.recordManifestFileHash === "function") {
              coreHooks.recordManifestFileHash(chunkFile);
            }
            return written;
          })
          .catch(() => false);
        if (options && options.awaitPersistence) {
          await persistPromise;
        }
      }
      return chunk;
    } catch (err) {
      if (forceRefresh && !cacheOnly && !swControlled && !isAbortErr(err, options?.signal)) {
        const fallbackRes = await matchInDetailCache(relUrl);
        if (fallbackRes) {
          try {
            const fallbackChunk = await fallbackRes.json();
            detailChunkCache.set(bucket, fallbackChunk);
            return fallbackChunk;
          } catch {}
        }
      }
      throw err;
    }
  })().finally(() => {
    if (!cacheOnly && detailChunkInflight.get(bucket)?.promise === req) {
      detailChunkInflight.delete(bucket);
    }
  });
  if (!cacheOnly) detailChunkInflight.set(bucket, { promise: req, forceRefresh });
  return req;
}

async function probeDetailCachePathnames() {
  if (!hasDetailCachesApi()) return null;
  try {
    const hasDetailCache = typeof caches.has === "function"
      ? await caches.has(DETAIL_CACHE_NAME)
      : true;
    if (!hasDetailCache) return null;
    const cache = await getDetailCacheHandle();
    const reqs = cache && typeof cache.keys === "function" ? await cache.keys() : [];
    const cachedPathnames = new Set();
    const baseHref = typeof location !== "undefined" && location?.href ? location.href : "https://example.invalid/";
    for (let i = 0; i < reqs.length; i++) {
      const rawUrl = reqs[i]?.url;
      if (typeof rawUrl !== "string" || !rawUrl) continue;
      try {
        const pathname = new URL(rawUrl, baseHref).pathname;
        if (pathname) cachedPathnames.add(pathname);
      } catch {
        cachedPathnames.add(rawUrl.split("?")[0]);
      }
    }
    return cachedPathnames;
  } catch {
    return null;
  }
}

async function inspectCachedBuckets(buckets = getRequiredDetailBuckets()) {
  const cachedBuckets = new Set();
  const missingDetailBuckets = [];
  const missingCitationBuckets = [];
  if (!Array.isArray(buckets) || !buckets.length) {
    return { buckets: [], cachedBuckets, missingDetailBuckets, missingCitationBuckets, indexCached: false };
  }

  const bucketItems = new Map();
  if (Array.isArray(state.data)) {
    for (const it of state.data) {
      if (!it || typeof it !== "object") continue;
      const id = Number(it.id);
      if (!Number.isFinite(id) || id < 0) continue;
      const b = Math.floor(id / 50);
      if (!bucketItems.has(b)) bucketItems.set(b, []);
      bucketItems.get(b).push(String(id));
    }
  }

  const probeIdbKeys = async () => {
    if (typeof coreHooks.readCachedDetailKeysFromIdb !== "function") return null;
    try {
      const keys = await coreHooks.readCachedDetailKeysFromIdb();
      return Array.isArray(keys) && keys.length ? keys : null;
    } catch {
      return null;
    }
  };

  const [rawIdbKeys, cachedPathnames] = await Promise.all([
    probeIdbKeys(),
    probeDetailCachePathnames()
  ]);

  let idbKeySet = null;
  let idbBucketCounts = null;
  if (rawIdbKeys) {
    idbKeySet = new Set(rawIdbKeys.map(String));
    if (bucketItems.size === 0) {
      idbBucketCounts = new Map();
      for (const k of idbKeySet) {
        const num = Number(k);
        if (!Number.isFinite(num) || num < 0) continue;
        const b = Math.floor(num / 50);
        idbBucketCounts.set(b, (idbBucketCounts.get(b) || 0) + 1);
      }
    }
  }

  const isPathInDetailCache = suffix => {
    if (!cachedPathnames || cachedPathnames.size === 0) return false;
    if (cachedPathnames.has(suffix)) return true;
    for (const p of cachedPathnames) {
      if (p.endsWith(suffix)) return true;
    }
    return false;
  };

  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i];
    const detailStale = typeof coreHooks.isManifestFileStale === "function" &&
      coreHooks.isManifestFileStale(getDetailChunkManifestKey(bucket));
    const citationStale = typeof coreHooks.isManifestFileStale === "function" &&
      coreHooks.isManifestFileStale(getCitationChunkManifestKey(bucket));

    let detailCached = !detailStale && detailChunkCache.has(bucket);
    if (!detailStale && !detailCached && idbKeySet) {
      const expectedIds = bucketItems.get(bucket);
      if ((expectedIds && expectedIds.length > 0 && expectedIds.every(id => idbKeySet.has(id))) ||
          (idbBucketCounts && (idbBucketCounts.get(bucket) || 0) > 0)) {
        detailCached = true;
      }
    }
    if (!detailStale && !detailCached) {
      detailCached = isPathInDetailCache(`/data/details/chunk_${bucket}.json`);
    }

    const citationCached = !citationStale && (
      Boolean(lazyHooks.isCitationBucketCached?.(bucket)) ||
      isPathInDetailCache(`/data/citations/chunk_${bucket}.json`)
    );

    if (!detailCached) missingDetailBuckets.push(bucket);
    if (!citationCached) missingCitationBuckets.push(bucket);
    if (detailCached && citationCached) {
      cachedBuckets.add(bucket);
    }
  }

  const indexStale = typeof coreHooks.isManifestFileStale === "function" &&
    coreHooks.isManifestFileStale(FULL_INDEX_MANIFEST_KEY);
  const indexCached = !indexStale && isPathInDetailCache("/data/mafatih_index.json");

  return { buckets: Array.from(buckets), cachedBuckets, missingDetailBuckets, missingCitationBuckets, indexCached };
}

async function getCachedDetailBuckets(buckets = getRequiredDetailBuckets()) {
  const { cachedBuckets } = await inspectCachedBuckets(buckets);
  return cachedBuckets;
}

function matchesPreInspected(preInspected, buckets) {
  if (!preInspected || typeof preInspected !== "object") return false;
  if (
    !(preInspected.cachedBuckets instanceof Set) ||
    !Array.isArray(preInspected.missingDetailBuckets) ||
    !Array.isArray(preInspected.missingCitationBuckets)
  ) {
    return false;
  }
  if (!Array.isArray(preInspected.buckets) || preInspected.buckets.length !== buckets.length) {
    return false;
  }
  for (let i = 0; i < buckets.length; i++) {
    if (preInspected.buckets[i] !== buckets[i]) return false;
  }
  return true;
}

async function downloadOfflineLibraryPack({ onProgress, signal, buckets, preInspected } = {}) {
  const targetBuckets = Array.isArray(buckets) ? buckets : getRequiredDetailBuckets();
  const total = targetBuckets.length;
  const inspected = matchesPreInspected(preInspected, targetBuckets)
    ? {
        cachedBuckets: new Set(preInspected.cachedBuckets),
        missingDetailBuckets: [...preInspected.missingDetailBuckets],
        missingCitationBuckets: [...preInspected.missingCitationBuckets],
        indexCached: preInspected.indexCached === true
      }
    : await inspectCachedBuckets(targetBuckets);
  const { cachedBuckets: cachedSet, missingDetailBuckets, missingCitationBuckets } = inspected;
  const indexStale = typeof coreHooks.isManifestFileStale === "function" &&
    coreHooks.isManifestFileStale(FULL_INDEX_MANIFEST_KEY);
  const needIndex = !inspected.indexCached || indexStale;

  if (state.offlinePack) {
    state.offlinePack.totalBuckets = total;
    state.offlinePack.cachedBuckets = new Set(cachedSet);
    state.offlinePack.probed = true;
  }

  if (!total) {
    if (typeof onProgress === "function") {
      onProgress({ completed: 0, total: 0, downloaded: 0, failed: 0, bucket: null });
    }
    return { total: 0, completed: 0, downloaded: 0, failed: [], aborted: false, complete: true };
  }

  let downloaded = 0;
  const failed = [];
  const failedCitBucketSet = new Set();
  let aborted = false;

  if (typeof onProgress === "function") {
    onProgress({ completed: cachedSet.size, total, downloaded, failed: 0, bucket: null });
  }

  const runCitationsLoad = async () => {
    if (typeof coreHooks.ensureCitationsLoaded !== "function") return true;
    try {
      const citRes = await coreHooks.ensureCitationsLoaded({
        all: true,
        buckets: missingCitationBuckets,
        cacheOnly: true,
        skipCacheMatch: true,
        signal
      });
      if (!citRes || typeof citRes !== "object") return true;
      if (citRes.aborted) {
        aborted = true;
        return false;
      }
      const failedCitBuckets = Array.isArray(citRes.failedBuckets) ? citRes.failedBuckets : [];
      for (const b of failedCitBuckets) {
        failedCitBucketSet.add(b);
        failed.push(`citations:${b}`);
      }
      if (citRes.sourcesLoaded === false) failed.push("sources_catalog");
      return citRes.complete !== false && failedCitBuckets.length === 0 && citRes.sourcesLoaded !== false;
    } catch (err) {
      if (isAbortErr(err, signal)) aborted = true;
      else failed.push("citations");
      return false;
    }
  };

  const runIndexLoad = async () => {
    if (!needIndex) return true;
    try {
      return await cacheOfflineFullIndex({ signal, forceRefresh: indexStale });
    } catch (err) {
      if (isAbortErr(err, signal)) aborted = true;
      else failed.push("mafatih_index");
      return false;
    }
  };

  let citComplete;
  let indexComplete;
  if (missingDetailBuckets.length) {
    let poolRes;
    [poolRes, citComplete, indexComplete] = await Promise.all([
      runAbortablePool(missingDetailBuckets, async bucket => {
        try {
          await loadDetailChunk(bucket, { signal, cacheOnly: true, skipCacheMatch: true });
          cachedSet.add(bucket);
          downloaded++;
          state.offlinePack?.cachedBuckets.add(bucket);
        } catch (err) {
          if (isAbortErr(err, signal)) throw err;
          failed.push(bucket);
        }
        if (typeof onProgress === "function") {
          onProgress({ completed: cachedSet.size, total, downloaded, failed: failed.length, bucket });
        }
      }, { concurrency: 3, signal }),
      runCitationsLoad(),
      runIndexLoad()
    ]);
    if (poolRes.aborted) aborted = true;
  } else {
    [citComplete, indexComplete] = await Promise.all([
      runCitationsLoad(),
      runIndexLoad()
    ]);
  }

  let cachedChanged = false;
  for (const b of failedCitBucketSet) {
    if (cachedSet.delete(b)) cachedChanged = true;
    state.offlinePack?.cachedBuckets.delete(b);
  }
  if (!aborted) {
    const missingDetailSet = new Set(missingDetailBuckets);
    for (const b of missingCitationBuckets) {
      if (!missingDetailSet.has(b) && !failedCitBucketSet.has(b) && !cachedSet.has(b)) {
        cachedSet.add(b);
        state.offlinePack?.cachedBuckets.add(b);
        cachedChanged = true;
      }
    }
  }
  if (cachedChanged && typeof onProgress === "function") {
    onProgress({ completed: cachedSet.size, total, downloaded, failed: failed.length, bucket: null });
  }

  coreHooks.flushManifestHashes?.();
  const complete = !aborted && failed.length === 0 && cachedSet.size === total && citComplete && indexComplete;
  return { total, completed: cachedSet.size, downloaded, failed, aborted, complete };
}

async function clearOfflineLibraryPack() {
  if (state.offlinePack && state.offlinePack.abortController) {
    try { state.offlinePack.abortController.abort(); } catch {}
    state.offlinePack.abortController = null;
  }
  detailChunkCache.clear();
  detailChunkInflight.clear();
  lazyHooks.invalidateCitationChunks?.();
  state.citationsLoaded = false;
  state.citationsById = null;
  coreHooks.itemDetailCache?.clear?.();
  let idbDeleted = 0;
  if (
    typeof coreHooks.readCachedDetailKeysFromIdb === "function" &&
    typeof coreHooks.deleteDetailKeysFromIdb === "function"
  ) {
    try {
      const keys = await coreHooks.readCachedDetailKeysFromIdb();
      if (Array.isArray(keys) && keys.length > 0) {
        idbDeleted = keys.length;
        await coreHooks.deleteDetailKeysFromIdb(keys);
      }
    } catch {}
  }
  if (typeof caches !== "undefined" && caches && typeof caches.delete === "function") {
    try {
      await caches.delete(DETAIL_CACHE_NAME);
    } catch {}
  }
  resetDetailCacheHandle();
  if (typeof navigator !== "undefined" && navigator.serviceWorker) {
    try {
      const msg = { type: "CLEAR_DETAIL_MEMO" };
      if (typeof navigator.serviceWorker.controller?.postMessage === "function") {
        navigator.serviceWorker.controller.postMessage(msg);
      } else if (typeof navigator.serviceWorker.getRegistration === "function") {
        navigator.serviceWorker.getRegistration().then(reg => {
          reg?.active?.postMessage?.(msg);
        }).catch(() => {});
      }
    } catch {}
  }
  if (state.offlinePack) {
    state.offlinePack.downloading = false;
    state.offlinePack.error = false;
    state.offlinePack.cachedBuckets = new Set();
    state.offlinePack.probed = true;
  }
  return { cleared: true, idbDeleted };
}

function refreshActiveReaderWithDetail(itemId, detail) {
  if (!detail || !state.activeReader || !state.activeReader.item) return;
  const numId = Number(itemId);
  if (Number(state.activeReader.item.id) !== numId) return;
  const rv = $("#readerView");
  if (!rv || rv.hidden) return;
  const baseItem = (state.dataById && state.dataById.get(numId)) || state.activeReader.item;
  const dateKey = state.activeReader.dateKey || coreHooks.getHijriDateKey(state.hijri);
  if (typeof coreHooks.loadReaderModule === "function") {
    coreHooks.loadReaderModule()
      .then(mod => {
        if (!mod || typeof mod.renderReaderItemContent !== "function") return;
        if (!state.activeReader || !state.activeReader.item || Number(state.activeReader.item.id) !== numId) return;
        const currentRv = $("#readerView");
        if (!currentRv || currentRv.hidden) return;
        mod.renderReaderItemContent(baseItem, detail, dateKey);
      })
      .catch(() => {});
  }
}

async function fetchItemDetailFromNetwork(itemId, signal, options = {}) {
  throwIfAborted(signal);
  const bucket = Math.floor(itemId / 50);
  const chunk = await loadDetailChunk(bucket, options);
  const detail = chunk && chunk[String(itemId)];
  if (!detail) throw new Error("Detail not found");
  return detail;
}

async function fetchItemDetail(itemId, signal) {
  throwIfAborted(signal);
  const bucket = Math.floor(itemId / 50);
  const chunkStale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(getDetailChunkManifestKey(bucket));
  const netOpts = chunkStale ? { forceRefresh: true } : undefined;
  let skipColdIdbRead = false;
  try {
    if (typeof localStorage !== "undefined") {
      skipColdIdbRead = safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1";
    }
  } catch {}
  const cached = skipColdIdbRead ? null : await coreHooks.readDetailFromIdb(itemId);
  if (cached) {
    if (chunkStale) {
      fetchItemDetailFromNetwork(itemId, undefined, { forceRefresh: true })
        .then(fresh => {
          if (!fresh) return;
          coreHooks.itemDetailCache?.set(itemId, fresh);
          if (JSON.stringify(fresh) !== JSON.stringify(cached)) {
            refreshActiveReaderWithDetail(itemId, fresh);
          }
        })
        .catch(() => {});
    }
    return cached;
  }
  return fetchItemDetailFromNetwork(itemId, signal, netOpts);
}

Object.assign(lazyHooks, {
  invalidateDetailChunk,
  refreshActiveReaderWithDetail
});

export {
  inspectCachedBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  fetchItemDetailFromNetwork,
  fetchItemDetail
};
