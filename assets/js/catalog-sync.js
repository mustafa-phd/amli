// Lazy ES module: IndexedDB detail fallback, URL fallback lookup, on-demand manifest staleness checks, and offline library pack downloader.
import { $, coreHooks, lazyHooks, state, DETAIL_CACHE_NAME, MAFATIH_DETAIL_IDB_WARM_KEY, isSwControlledPage, safeGetStorageItem, safeSetStorageItem, safeRemoveStorageItem, DETAIL_CHUNK_STEP, isAbortErr, createCachedCacheOpener } from "./state.js";
import { getRequiredDetailBuckets, itemDetailCache, ensureCitationsLoaded, getCivilWorshipDayKey } from "./core-app.js";
import {
  readStoredManifestHashes,
  loadCatalogManifest
} from "./catalog-store.js";

const OFFLINE_CHUNK_CONCURRENCY = 10;
const detailCacheOpener = createCachedCacheOpener(DETAIL_CACHE_NAME);
const hasDetailCachesApi = detailCacheOpener.hasApi;
const getDetailCacheHandle = detailCacheOpener.open;
const resetDetailCacheHandle = detailCacheOpener.reset;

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

async function runAbortablePool(items, workerFn, { concurrency = OFFLINE_CHUNK_CONCURRENCY, signal, isAborted } = {}) {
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
      const parseAndCacheChunk = (raw, recordHash = true) => {
        const val = parseChunk(raw, chunkKey, { fromCache: false });
        if (val !== null && val !== undefined && cache) cache.set(bucket, val);
        if (recordHash) coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      };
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
        return parseAndCacheChunk(await res.json());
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
        return parseAndCacheChunk(await res.json());
      }
      const raw = await res.json();
      const val = parseAndCacheChunk(raw, false);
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

const MAFATIH_IDB_NAME = "mafatih_library_db";
const MAFATIH_IDB_VERSION = 1;
const MAFATIH_IDB_DETAILS_STORE = "details";
const libraryDbOpener = createCachedIdbOpener({
  name: MAFATIH_IDB_NAME,
  version: MAFATIH_IDB_VERSION,
  stores: [MAFATIH_IDB_DETAILS_STORE]
});

function markIdbWarm(key) {
  if (typeof safeSetStorageItem === "function") safeSetStorageItem(key, "1");
}

function runIdbReadOnlyRequest(db, storeName, createRequest, mapResult, fallbackValue = null, onError = null) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = createRequest(store);
      if (!req) {
        resolve(fallbackValue);
        return;
      }
      req.onsuccess = () => resolve(mapResult ? mapResult(req.result) : req.result);
      req.onerror = () => resolve(fallbackValue);
      tx.onabort = () => resolve(fallbackValue);
    } catch {
      onError?.();
      resolve(fallbackValue);
    }
  });
}

function runIdbReadWriteTx(db, storeName, onStore, onError = null) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      onStore(store);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      onError?.();
      resolve(false);
    }
  });
}

async function readDetailFromIdb(itemId) {
  if (!libraryDbOpener.hasCached() && typeof localStorage !== "undefined" && safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1") {
    return null;
  }
  const db = await libraryDbOpener.open();
  if (!db) return null;
  return runIdbReadOnlyRequest(
    db,
    MAFATIH_IDB_DETAILS_STORE,
    store => (typeof store.get === "function" ? store.get(String(itemId)) : null),
    rec => (rec && rec.detail ? rec.detail : null),
    null
  );
}

let cachedIdbDetailKeys = null;

async function runDetailsReadWriteTx(onStore) {
  const db = await libraryDbOpener.open();
  if (!db) return false;
  return runIdbReadWriteTx(db, MAFATIH_IDB_DETAILS_STORE, onStore);
}

function invalidateDetailCaches() {
  cachedIdbDetailKeys = null;
}

async function writeChunkToIdb(chunkObj) {
  if (!chunkObj || typeof chunkObj !== "object" || Array.isArray(chunkObj)) return false;
  const entries = Object.entries(chunkObj).filter(([, detail]) => Boolean(detail));
  if (!entries.length) return false;
  invalidateDetailCaches();
  const written = await runDetailsReadWriteTx(store => {
    const updatedAt = Date.now();
    for (const [itemId, detail] of entries) {
      store.put({ detail, updatedAt }, String(itemId));
    }
  });
  if (written) markIdbWarm(MAFATIH_DETAIL_IDB_WARM_KEY);
  return written;
}

async function deleteDetailKeysFromIdb(itemIds) {
  if (!itemIds) return false;
  const keys = Array.from(itemIds, id => String(id)).filter(Boolean);
  if (!keys.length) return true;
  invalidateDetailCaches();
  let remainingCount = null;
  const deleted = await runDetailsReadWriteTx(store => {
    for (const key of keys) {
      store.delete(key);
    }
    if (typeof store.count === "function") {
      const req = store.count();
      req.onsuccess = () => { remainingCount = Number(req.result); };
    } else if (typeof store.getAllKeys === "function") {
      const req = store.getAllKeys();
      req.onsuccess = () => { remainingCount = Array.isArray(req.result) ? req.result.length : null; };
    }
  });
  if (deleted && remainingCount === 0) {
    cachedIdbDetailKeys = [];
    if (typeof safeRemoveStorageItem === "function") safeRemoveStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY);
  }
  return deleted;
}

async function readCachedDetailKeysFromIdb() {
  if (Array.isArray(cachedIdbDetailKeys)) {
    return cachedIdbDetailKeys.slice();
  }
  if (!libraryDbOpener.hasCached() && typeof localStorage !== "undefined" && typeof safeGetStorageItem === "function" && safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1") {
    return [];
  }
  const db = await libraryDbOpener.open();
  if (!db) return [];
  return runIdbReadOnlyRequest(
    db,
    MAFATIH_IDB_DETAILS_STORE,
    store => (typeof store.getAllKeys === "function" ? store.getAllKeys() : null),
    res => {
      const keys = Array.isArray(res) ? res : [];
      cachedIdbDetailKeys = keys.slice();
      return keys;
    },
    []
  );
}

async function probeDetailCachePathnames() {
  if (typeof caches === "undefined" || !caches || typeof caches.open !== "function") return null;
  try {
    if (typeof caches.has === "function" && !(await caches.has(DETAIL_CACHE_NAME))) return null;
    const c = await caches.open(DETAIL_CACHE_NAME), reqs = c?.keys ? await c.keys() : [], out = new Set(), base = typeof location !== "undefined" && location?.href ? location.href : "https://example.invalid/";
    for (const r of reqs) {
      const u = r?.url;
      if (typeof u !== "string" || !u) continue;
      try { const p = new URL(u, base).pathname; if (p) out.add(p); } catch { out.add(u.split("?")[0]); }
    }
    return out;
  } catch { return null; }
}

async function inspectCachedBuckets(buckets = getRequiredDetailBuckets()) {
  const cachedBuckets = new Set(), missingDetailBuckets = [];
  if (!Array.isArray(buckets) || !buckets.length) return { buckets: [], cachedBuckets, missingDetailBuckets, indexCached: false };
  const bItems = new Map();
  if (Array.isArray(state.data)) {
    for (const it of state.data) {
      const id = it && typeof it === "object" ? Number(it.id) : -1;
      if (Number.isFinite(id) && id >= 0) {
        const b = Math.floor(id / DETAIL_CHUNK_STEP);
        (bItems.get(b) || bItems.set(b, []).get(b)).push(String(id));
      }
    }
  }
  const probeIdb = async () => {
    try {
      const k = typeof coreHooks.readCachedDetailKeysFromIdb === "function"
        ? await coreHooks.readCachedDetailKeysFromIdb()
        : (safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) === "1" ? await readCachedDetailKeysFromIdb() : null);
      return Array.isArray(k) && k.length ? k : null;
    } catch { return null; }
  };
  const [rawIdb, paths] = await Promise.all([probeIdb(), probeDetailCachePathnames()]);
  let idbSet = null, idbCnt = null;
  if (rawIdb) {
    idbSet = new Set(rawIdb.map(String));
    if (!bItems.size) {
      idbCnt = new Map();
      for (const k of idbSet) {
        const n = Number(k);
        if (Number.isFinite(n) && n >= 0) {
          const b = Math.floor(n / DETAIL_CHUNK_STEP);
          idbCnt.set(b, (idbCnt.get(b) || 0) + 1);
        }
      }
    }
  }
  const hasPath = s => Boolean(paths?.size && (paths.has(s) || [...paths].some(p => p.endsWith(s))));
  const isStale = f => typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(f);
  for (const b of buckets) {
    const stale = isStale(`details/chunk_${b}.json`);
    let ok = !stale && Boolean(lazyHooks.hasCachedDetailChunk?.(b));
    if (!stale && !ok && idbSet) {
      const ids = bItems.get(b);
      if ((ids?.length && ids.every(id => idbSet.has(id))) || (idbCnt?.get(b) || 0) > 0) ok = true;
    }
    if (!stale && !ok) ok = hasPath(`/data/details/chunk_${b}.json`);
    if (ok) cachedBuckets.add(b); else missingDetailBuckets.push(b);
  }
  return { buckets: Array.from(buckets), cachedBuckets, missingDetailBuckets, indexCached: !isStale("mafatih_index.json") && hasPath("/data/mafatih_index.json") };
}

async function revalidateCachedDetails() {
  const manifest = await loadCatalogManifest().catch(() => null);
  if (!manifest) {
    return { manifest: null, staleBuckets: [] };
  }
  state.catalogManifest = manifest;

  const storedLsHashes = readStoredManifestHashes();
  const staleBuckets = [];
  const chunkKeyRe = /^details\/chunk_(\d+)\.json$/;
  for (const [fname, localHash] of Object.entries(storedLsHashes)) {
    const m = chunkKeyRe.exec(fname);
    if (!m || typeof localHash !== "string" || !localHash) continue;
    const remoteHash = manifest.files && manifest.files[fname];
    if (typeof remoteHash === "string" && remoteHash && localHash !== remoteHash) {
      staleBuckets.push(Number(m[1]));
    }
  }

  if (staleBuckets.length > 0) {
    const staleBucketSet = new Set(staleBuckets);
    const idsToDelete = new Set();
    const addIfStale = rawId => {
      const id = Number(rawId);
      if (Number.isFinite(id) && id >= 0 && staleBucketSet.has(Math.floor(id / DETAIL_CHUNK_STEP))) {
        idsToDelete.add(String(rawId));
      }
    };
    const catalogItems = Array.isArray(state.data) ? state.data : [];
    for (const it of catalogItems) {
      if (it && typeof it === "object") addIfStale(it.id);
    }
    try {
      const existingKeys = await readCachedDetailKeysFromIdb();
      for (const k of existingKeys) addIfStale(k);
    } catch {}

    for (const bucket of staleBuckets) {
      lazyHooks.invalidateDetailChunk?.(bucket);
      state.offlinePack?.cachedBuckets?.delete(bucket);
    }
    for (const idStr of idsToDelete) {
      itemDetailCache.delete(Number(idStr));
      itemDetailCache.delete(idStr);
    }
    if (idsToDelete.size > 0) {
      await deleteDetailKeysFromIdb(idsToDelete);
    }
    coreHooks.renderOfflineLibraryCard?.();
    if (state.activeReader?.item) {
      const activeId = Number(state.activeReader.item.id);
      if (Number.isFinite(activeId) && staleBucketSet.has(Math.floor(activeId / DETAIL_CHUNK_STEP))) {
        coreHooks.fetchItemDetailFromNetwork?.(activeId, undefined, { forceRefresh: true })
          ?.then(fresh => {
            if (!fresh) return;
            itemDetailCache.set(activeId, fresh);
            lazyHooks.refreshActiveReaderWithDetail?.(activeId, fresh);
          })
          .catch(() => {});
      }
    }
  }

  return { manifest, staleBuckets };
}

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
  return fetchCachedDetailChunk(bucket, {
    cache: detailChunkCache,
    inflight: detailChunkInflight,
    forceRefresh: Boolean(options && options.forceRefresh),
    cacheOnly: Boolean(options && options.cacheOnly),
    skipCacheMatch: Boolean(options && options.skipCacheMatch),
    signal: options && options.signal,
    dedupeWithSignal: true,
    throwOnError: true,
    onCachePutFailed: async (chunk, chunkFile, { cacheOnly }) => {
      const writeFn = typeof coreHooks.writeChunkToIdb === "function"
        ? coreHooks.writeChunkToIdb
        : writeChunkToIdb;
      const persistPromise = writeFn(chunk)
        .then(written => {
          if (written && typeof coreHooks.recordManifestFileHash === "function") {
            coreHooks.recordManifestFileHash(chunkFile);
          }
          return written;
        })
        .catch(() => false);
      if (cacheOnly || (options && options.awaitPersistence)) {
        await persistPromise;
      }
    }
  });
}

function matchesPreInspected(preInspected, buckets) {
  if (!preInspected || typeof preInspected !== "object") return false;
  if (
    !(preInspected.cachedBuckets instanceof Set) ||
    !Array.isArray(preInspected.missingDetailBuckets)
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
        indexCached: preInspected.indexCached === true
      }
    : await inspectCachedBuckets(targetBuckets);
  const { cachedBuckets: cachedSet, missingDetailBuckets } = inspected;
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
  let aborted = false;

  if (typeof onProgress === "function") {
    onProgress({ completed: cachedSet.size, total, downloaded, failed: 0, bucket: null });
  }

  const runSourcesLoad = async () => {
    try {
      const citRes = await ensureCitationsLoaded({
        all: true,
        buckets: [],
        cacheOnly: true,
        skipCacheMatch: true,
        signal
      });
      if (!citRes || typeof citRes !== "object") return true;
      if (citRes.aborted) {
        aborted = true;
        return false;
      }
      if (citRes.sourcesLoaded === false) failed.push("sources_catalog");
      return citRes.sourcesLoaded !== false;
    } catch (err) {
      if (isAbortErr(err, signal)) aborted = true;
      else failed.push("sources_catalog");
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

  let sourcesComplete;
  let indexComplete;
  if (missingDetailBuckets.length) {
    let poolRes;
    [poolRes, sourcesComplete, indexComplete] = await Promise.all([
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
      }, { concurrency: OFFLINE_CHUNK_CONCURRENCY, signal }),
      runSourcesLoad(),
      runIndexLoad()
    ]);
    if (poolRes.aborted) aborted = true;
  } else {
    [sourcesComplete, indexComplete] = await Promise.all([
      runSourcesLoad(),
      runIndexLoad()
    ]);
  }

  coreHooks.flushManifestHashes?.();
  const complete = !aborted && failed.length === 0 && cachedSet.size === total && sourcesComplete && indexComplete;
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
  itemDetailCache.clear();
  let idbDeleted = 0;
  const readKeysFn = typeof coreHooks.readCachedDetailKeysFromIdb === "function"
    ? coreHooks.readCachedDetailKeysFromIdb
    : readCachedDetailKeysFromIdb;
  const deleteKeysFn = typeof coreHooks.deleteDetailKeysFromIdb === "function"
    ? coreHooks.deleteDetailKeysFromIdb
    : deleteDetailKeysFromIdb;
  try {
    const keys = await readKeysFn();
    if (Array.isArray(keys) && keys.length > 0) {
      idbDeleted = keys.length;
      await deleteKeysFn(keys);
    }
  } catch {}
  if (typeof caches !== "undefined" && caches && typeof caches.delete === "function") {
    try {
      await caches.delete(DETAIL_CACHE_NAME);
    } catch {}
  }
  resetDetailCacheHandle();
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
  const dateKey = state.activeReader.dateKey || getCivilWorshipDayKey();
  if (typeof lazyHooks.renderReaderItemContent === "function") {
    lazyHooks.renderReaderItemContent(baseItem, detail, dateKey);
  } else if (typeof coreHooks.loadReaderModule === "function") {
    coreHooks.loadReaderModule()
      .then(mod => {
        const renderFn = mod?.renderReaderItemContent || lazyHooks.renderReaderItemContent;
        if (typeof renderFn !== "function") return;
        if (!state.activeReader || !state.activeReader.item || Number(state.activeReader.item.id) !== numId) return;
        const currentRv = $("#readerView");
        if (!currentRv || currentRv.hidden) return;
        renderFn(baseItem, detail, dateKey);
      })
      .catch(() => {});
  }
}

async function fetchItemDetailFromNetwork(itemId, signal, options = {}) {
  throwIfAborted(signal);
  const bucket = Math.floor(itemId / DETAIL_CHUNK_STEP);
  const chunk = await loadDetailChunk(bucket, options);
  const detail = chunk && chunk[String(itemId)];
  if (!detail) throw new Error("Detail not found");
  return detail;
}

async function fetchItemDetail(itemId, signal) {
  throwIfAborted(signal);
  const bucket = Math.floor(itemId / DETAIL_CHUNK_STEP);
  const chunkStale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(getDetailChunkManifestKey(bucket));
  const netOpts = chunkStale ? { forceRefresh: true } : undefined;
  let skipColdIdbRead = false;
  try {
    if (typeof localStorage !== "undefined") {
      skipColdIdbRead = safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1";
    }
  } catch {}
  const readDetailFn = typeof coreHooks.readDetailFromIdb === "function"
    ? coreHooks.readDetailFromIdb
    : readDetailFromIdb;
  const cached = skipColdIdbRead ? null : await readDetailFn(itemId);
  if (cached) {
    if (chunkStale) {
      fetchItemDetailFromNetwork(itemId, undefined, { forceRefresh: true })
        .then(fresh => {
          if (!fresh) return;
          itemDetailCache.set(itemId, fresh);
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

Object.assign(coreHooks, {
  readDetailFromIdb,
  writeChunkToIdb,
  deleteDetailKeysFromIdb,
  readCachedDetailKeysFromIdb
});

Object.assign(lazyHooks, {
  invalidateDetailChunk,
  hasCachedDetailChunk: bucket => detailChunkCache.has(bucket),
  refreshActiveReaderWithDetail
});

export {
  DETAIL_CACHE_NAME,
  OFFLINE_CHUNK_CONCURRENCY,
  resetDetailCacheHandle,
  fetchCachedDetailChunk,
  runAbortablePool,
  createCachedIdbOpener,
  runIdbReadOnlyRequest,
  runIdbReadWriteTx,
  deleteDetailKeysFromIdb,
  readCachedDetailKeysFromIdb,
  revalidateCachedDetails,
  inspectCachedBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  fetchItemDetailFromNetwork,
  fetchItemDetail
};
