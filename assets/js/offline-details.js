// Lazy ES module: offline-details
// On-demand detail chunk loading and offline library pack downloader (extracted from core-app.js)

import { $, state, coreHooks, lazyHooks, MAFATIH_DETAIL_IDB_WARM_KEY, safeGetStorageItem, isAbortErr, getCitationChunkManifestKey, getRequiredDetailBuckets } from "./state.js";

const DETAIL_CACHE_NAME = "mafatih-details-v25";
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

function loadDetailChunk(bucket, options = {}) {
  const chunkFile = getDetailChunkManifestKey(bucket);
  const stale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(chunkFile);
  const forceRefresh = Boolean((options && options.forceRefresh) || stale);
  if (!forceRefresh && detailChunkCache.has(bucket)) {
    return Promise.resolve(detailChunkCache.get(bucket));
  }
  const existing = detailChunkInflight.get(bucket);
  if (existing && (!forceRefresh || existing.forceRefresh)) {
    return existing.promise;
  }
  const fetchOpts = {};
  if (forceRefresh) fetchOpts.cache = "reload";
  if (options && options.signal) fetchOpts.signal = options.signal;
  const req = (Object.keys(fetchOpts).length > 0
    ? fetch(`./data/details/chunk_${bucket}.json`, fetchOpts)
    : fetch(`./data/details/chunk_${bucket}.json`))
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(chunk => {
      detailChunkCache.set(bucket, chunk);
      if (detailChunkInflight.get(bucket)?.promise === req) {
        detailChunkInflight.delete(bucket);
      }
      if (typeof coreHooks.writeChunkToIdb === "function") {
        const persistPromise = coreHooks.writeChunkToIdb(chunk)
          .then(written => {
            if (written && typeof coreHooks.recordManifestFileHash === "function") {
              coreHooks.recordManifestFileHash(chunkFile);
            }
            return written;
          })
          .catch(() => false);
        if (options && options.awaitPersistence) {
          return persistPromise.then(() => chunk);
        }
      }
      return chunk;
    })
    .catch(err => {
      if (detailChunkInflight.get(bucket)?.promise === req) {
        detailChunkInflight.delete(bucket);
      }
      throw err;
    });
  detailChunkInflight.set(bucket, { promise: req, forceRefresh });
  return req;
}

async function getCachedDetailBuckets(buckets = getRequiredDetailBuckets()) {
  const cached = new Set();
  if (!Array.isArray(buckets) || !buckets.length) return cached;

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

  let idbKeySet = null;
  let idbBucketCounts = null;
  if (typeof coreHooks.readCachedDetailKeysFromIdb === "function") {
    try {
      const keys = await coreHooks.readCachedDetailKeysFromIdb();
      if (Array.isArray(keys) && keys.length) {
        idbKeySet = new Set(keys.map(String));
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
    } catch {}
  }

  const hasCachesApi = typeof caches !== "undefined" && caches && typeof caches.open === "function";
  let cachedPathnames = null;
  if (hasCachesApi) {
    try {
      const hasDetailCache = typeof caches.has === "function"
        ? await caches.has(DETAIL_CACHE_NAME)
        : true;
      if (hasDetailCache) {
        const cache = await caches.open(DETAIL_CACHE_NAME);
        const reqs = cache && typeof cache.keys === "function" ? await cache.keys() : [];
        cachedPathnames = new Set();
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
      }
    } catch {}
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
    if (typeof coreHooks.isManifestFileStale === "function" && (
      coreHooks.isManifestFileStale(getDetailChunkManifestKey(bucket)) ||
      coreHooks.isManifestFileStale(getCitationChunkManifestKey(bucket))
    )) {
      continue;
    }
    let detailCached = detailChunkCache.has(bucket);
    if (!detailCached && idbKeySet) {
      const expectedIds = bucketItems.get(bucket);
      if ((expectedIds && expectedIds.length > 0 && expectedIds.every(id => idbKeySet.has(id))) ||
          (idbBucketCounts && (idbBucketCounts.get(bucket) || 0) > 0)) {
        detailCached = true;
      }
    }
    if (!detailCached) {
      detailCached = isPathInDetailCache(`/data/details/chunk_${bucket}.json`);
    }
    if (!detailCached) continue;

    const citationCached = Boolean(lazyHooks.isCitationBucketCached?.(bucket)) ||
      isPathInDetailCache(`/data/citations/chunk_${bucket}.json`);
    if (citationCached) {
      cached.add(bucket);
    }
  }

  return cached;
}

async function downloadOfflineLibraryPack({ onProgress, signal } = {}) {
  const buckets = getRequiredDetailBuckets();
  const total = buckets.length;
  const cachedSet = await getCachedDetailBuckets(buckets);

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

  const missing = buckets.filter(b => !cachedSet.has(b));
  let downloaded = 0;
  const failed = [];
  let aborted = false;

  if (typeof onProgress === "function") {
    onProgress({ completed: cachedSet.size, total, downloaded, failed: 0, bucket: null });
  }

  const runCitationsLoad = async () => {
    if (typeof coreHooks.ensureCitationsLoaded !== "function") return true;
    try {
      const citRes = await coreHooks.ensureCitationsLoaded({ all: true, buckets, signal });
      if (!citRes || typeof citRes !== "object") return true;
      if (citRes.aborted) {
        aborted = true;
        return false;
      }
      const failedCitBuckets = Array.isArray(citRes.failedBuckets) ? citRes.failedBuckets : [];
      for (const b of failedCitBuckets) failed.push(`citations:${b}`);
      if (citRes.sourcesLoaded === false) failed.push("sources_catalog");
      return citRes.complete !== false && failedCitBuckets.length === 0 && citRes.sourcesLoaded !== false;
    } catch (err) {
      if (isAbortErr(err, signal)) aborted = true;
      else failed.push("citations");
      return false;
    }
  };

  let citComplete;
  if (missing.length) {
    const CONCURRENCY = 3;
    let nextIdx = 0;

    async function worker() {
      while (nextIdx < missing.length) {
        if (signal?.aborted) {
          aborted = true;
          return;
        }
        const bucket = missing[nextIdx++];
        try {
          await loadDetailChunk(bucket, { signal, awaitPersistence: true });
          cachedSet.add(bucket);
          downloaded++;
          state.offlinePack?.cachedBuckets.add(bucket);
        } catch (err) {
          if (isAbortErr(err, signal)) {
            aborted = true;
            return;
          }
          failed.push(bucket);
        }
        if (typeof onProgress === "function") {
          onProgress({ completed: cachedSet.size, total, downloaded, failed: failed.length, bucket });
        }
      }
    }

    const workerCount = Math.min(CONCURRENCY, missing.length);
    [, citComplete] = await Promise.all([
      Promise.all(Array.from({ length: workerCount }, () => worker())),
      runCitationsLoad()
    ]);
  } else {
    citComplete = await runCitationsLoad();
  }

  coreHooks.flushManifestHashes?.();
  const complete = !aborted && failed.length === 0 && cachedSet.size === total && citComplete;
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
  coreHooks.bodySearchIndexCache?.clear?.();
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
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  fetchItemDetailFromNetwork,
  fetchItemDetail
};
