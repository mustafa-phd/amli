// Lazy ES module: IndexedDB catalog/detail persistence, warm-cache readers, URL fallback lookup, manifest revalidation, and offline library pack downloader.
import { $, coreHooks, lazyHooks, state, MAFATIH_CATALOG_IDB_WARM_KEY, MAFATIH_CATALOG_IDB_WARM_HOME_KEY, MAFATIH_CATALOG_IDB_WARM_FULL_KEY, isPlainRecord, safeGetStorageItem, safeSetStorageItem, safeRemoveStorageItem, DETAIL_CHUNK_STEP, clearTimer, getRequiredDetailBuckets } from "./state.js";
import {
  MAFATIH_IDB_CATALOG_KEY,
  MAFATIH_IDB_HOME_CATALOG_KEY,
  IDB_READ_TIMEOUT_MS,
  getManifestFileHash,
  readStoredManifestHashes,
  saveStoredManifestHashes,
  loadCatalogManifest,
  loadCatalogIndex,
  loadCalendarSchedule,
  extractCalendarBundle,
  normalizeIndexMeta,
  normalizeScheduleMeta
} from "./catalog-store.js";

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

const MAFATIH_IDB_NAME = "mafatih_library_db";
const MAFATIH_DETAIL_IDB_WARM_KEY = "mafatih_detail_idb_warm_v1";
const MAFATIH_IDB_VERSION = 1;
const MAFATIH_IDB_CATALOG_STORE = "catalog";
const MAFATIH_IDB_DETAILS_STORE = "details";
const MAFATIH_IDB_SCHEMA_VERSION = 1;
const MAFATIH_IDB_CHUNKED_SCHEMA_VERSION = 2;
const MAFATIH_IDB_ITEMS_CHUNK_SIZE = 100;
const libraryDbOpener = createCachedIdbOpener({
  name: MAFATIH_IDB_NAME,
  version: MAFATIH_IDB_VERSION,
  stores: [MAFATIH_IDB_CATALOG_STORE, MAFATIH_IDB_DETAILS_STORE]
});

function hasCachedLibraryDb() {
  return libraryDbOpener.hasCached();
}

function getCatalogScopeFromKey(key) {
  return key === MAFATIH_IDB_HOME_CATALOG_KEY ? "home" : "full";
}

function getCatalogChunkKeys(scope) {
  return {
    meta: `bundle_meta_v2:${scope}`,
    itemsPrefix: `bundle_items_v2:${scope}:`,
    schedule: `bundle_schedule_v2:${scope}`,
    buckets: `bundle_buckets_v2:${scope}`,
    timing: `bundle_timing_v2:${scope}`,
    sources: `bundle_sources_v2:${scope}`,
    citations: `bundle_citations_v2:${scope}`
  };
}

function markIdbWarm(key) {
  if (typeof safeSetStorageItem === "function") safeSetStorageItem(key, "1");
}

function readLegacyCatalogFromStore(db, key) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readonly");
      const req = tx.objectStore(MAFATIH_IDB_CATALOG_STORE).get(key);
      req.onsuccess = () => {
        const rec = req.result;
        if (rec && rec.schemaVersion === MAFATIH_IDB_SCHEMA_VERSION && Array.isArray(rec.data) && rec.data.length > 0) {
          resolve(rec);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readChunkedCatalogFromStore(db, scope) {
  const keys = getCatalogChunkKeys(scope);
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readonly");
      const store = tx.objectStore(MAFATIH_IDB_CATALOG_STORE);
      const metaReq = store.get(keys.meta);
      let meta = null;
      let chunkArr = null;
      let calendarSchedule = null;
      let hijriDayBuckets = null;
      let timingWindows = null;
      let sourcesCatalog = [];
      let citationsById = null;
      let failed = false;

      metaReq.onsuccess = () => {
        const m = metaReq.result;
        if (!m || m.schemaVersion !== MAFATIH_IDB_CHUNKED_SCHEMA_VERSION || !Number.isInteger(m.chunkCount) || m.chunkCount <= 0) {
          return;
        }
        meta = m;
        chunkArr = new Array(m.chunkCount);
        for (let i = 0; i < m.chunkCount; i++) {
          const req = store.get(`${keys.itemsPrefix}${i}`);
          req.onsuccess = () => {
            if (Array.isArray(req.result)) {
              chunkArr[i] = req.result;
            } else {
              failed = true;
            }
          };
          req.onerror = () => { failed = true; };
        }
        const readOpt = (flag, key, onVal) => {
          if (!flag) return;
          const r = store.get(key);
          r.onsuccess = () => onVal(r.result);
          r.onerror = () => {};
        };
        readOpt(m.hasSchedule, keys.schedule, v => { calendarSchedule = isPlainRecord(v) ? v : null; });
        readOpt(m.hasBuckets, keys.buckets, v => { hijriDayBuckets = isPlainRecord(v) ? v : null; });
        readOpt(m.hasTimingWindows, keys.timing, v => { timingWindows = isPlainRecord(v) ? v : null; });
        readOpt(m.hasSourcesCatalog, keys.sources, v => { sourcesCatalog = Array.isArray(v) ? v : []; });
        readOpt(m.hasCitationsById, keys.citations, v => { citationsById = isPlainRecord(v) ? v : null; });
      };
      metaReq.onerror = () => { failed = true; };
      tx.oncomplete = () => {
        if (!meta || failed || !Array.isArray(chunkArr)) {
          resolve(null);
          return;
        }
        const data = [];
        for (let i = 0; i < chunkArr.length; i++) {
          const part = chunkArr[i];
          if (!Array.isArray(part)) {
            resolve(null);
            return;
          }
          for (let j = 0; j < part.length; j++) data.push(part[j]);
        }
        if (!data.length) {
          resolve(null);
          return;
        }
        resolve({
          schemaVersion: MAFATIH_IDB_CHUNKED_SCHEMA_VERSION,
          updatedAt: meta.updatedAt || Date.now(),
          catalogScope: meta.catalogScope || scope,
          data,
          calendarSchedule,
          hijriDayBuckets,
          timingWindows,
          sourcesCatalog,
          citationsById,
          dataMode: meta.dataMode || "static",
          etag: meta.etag || null,
          lastModified: meta.lastModified || null,
          scheduleEtag: meta.scheduleEtag || null,
          scheduleLastModified: meta.scheduleLastModified || null,
          bucketsEtag: meta.bucketsEtag || null,
          bucketsLastModified: meta.bucketsLastModified || null,
          manifestHashes: isPlainRecord(meta.manifestHashes) ? meta.manifestHashes : null
        });
      };
      tx.onerror = tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCatalogFromIdb(key = MAFATIH_IDB_CATALOG_KEY, timeoutMs = IDB_READ_TIMEOUT_MS) {
  let timerId = null;
  const timeoutPromise = new Promise(resolve => {
    timerId = setTimeout(() => resolve(null), timeoutMs);
  });
  const readPromise = (async () => {
    const db = await libraryDbOpener.open();
    if (!db) return null;
    const scope = getCatalogScopeFromKey(key);
    const chunked = await readChunkedCatalogFromStore(db, scope);
    if (chunked) return chunked;
    return readLegacyCatalogFromStore(db, key);
  })();
  try {
    return await Promise.race([readPromise, timeoutPromise]);
  } finally {
    timerId = clearTimer(timerId);
  }
}

function runIdbReadWriteTx(db, storeName, onStore) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      onStore(store);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function putCatalogEntryTx(db, entries, deleteKeys = []) {
  return runIdbReadWriteTx(db, MAFATIH_IDB_CATALOG_STORE, store => {
    for (let i = 0; i < entries.length; i++) {
      store.put(entries[i][1], entries[i][0]);
    }
    for (let i = 0; i < deleteKeys.length; i++) {
      if (typeof store.delete === "function") store.delete(deleteKeys[i]);
    }
  });
}

function readCatalogMetaTx(db, metaKey) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readonly");
      const store = tx.objectStore(MAFATIH_IDB_CATALOG_STORE);
      if (typeof store.get !== "function") {
        resolve(null);
        return;
      }
      const req = store.get(metaKey);
      req.onsuccess = () => resolve(isPlainRecord(req.result) ? req.result : null);
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCatalogToIdb(bundle) {
  if (!bundle || !Array.isArray(bundle.data) || !bundle.data.length) return false;
  const scope = bundle.catalogScope === "home" ? "home" : "full";
  const keys = getCatalogChunkKeys(scope);
  const db = await libraryDbOpener.open();
  if (!db) return false;

  const prev = await readCatalogMetaTx(db, keys.meta);
  const nextManifestHashes = {
    ...(prev && isPlainRecord(prev.manifestHashes) ? prev.manifestHashes : {}),
    ...(isPlainRecord(bundle.manifestHashes) ? bundle.manifestHashes : {})
  };

  const entries = [];
  const chunkCount = Math.ceil(bundle.data.length / MAFATIH_IDB_ITEMS_CHUNK_SIZE);
  for (let i = 0; i < chunkCount; i++) {
    const start = i * MAFATIH_IDB_ITEMS_CHUNK_SIZE;
    const slice = bundle.data.slice(start, start + MAFATIH_IDB_ITEMS_CHUNK_SIZE);
    entries.push([`${keys.itemsPrefix}${i}`, slice]);
  }

  if (isPlainRecord(bundle.calendarSchedule)) entries.push([keys.schedule, bundle.calendarSchedule]);
  if (isPlainRecord(bundle.hijriDayBuckets)) entries.push([keys.buckets, bundle.hijriDayBuckets]);
  if (isPlainRecord(bundle.timingWindows)) entries.push([keys.timing, bundle.timingWindows]);
  if (Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length > 0) entries.push([keys.sources, bundle.sourcesCatalog]);
  if (isPlainRecord(bundle.citationsById)) entries.push([keys.citations, bundle.citationsById]);

  const prevChunkCount = prev && Number.isInteger(prev.chunkCount) ? prev.chunkCount : 0;
  const staleKeys = [];
  for (let i = chunkCount; i < prevChunkCount; i++) {
    staleKeys.push(`${keys.itemsPrefix}${i}`);
  }

  const pickStr = k => (typeof bundle[k] === "string" && bundle[k]) || (prev && prev[k]) || null;
  const metaPayload = {
    schemaVersion: MAFATIH_IDB_CHUNKED_SCHEMA_VERSION,
    updatedAt: Date.now(),
    catalogScope: bundle.catalogScope || (prev && prev.catalogScope) || scope,
    chunkCount,
    hasSchedule: Boolean(isPlainRecord(bundle.calendarSchedule) || (prev && prev.hasSchedule)),
    hasBuckets: Boolean(isPlainRecord(bundle.hijriDayBuckets) || (prev && prev.hasBuckets)),
    hasTimingWindows: Boolean(isPlainRecord(bundle.timingWindows) || (prev && prev.hasTimingWindows)),
    hasSourcesCatalog: Boolean((Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length) || (prev && prev.hasSourcesCatalog)),
    hasCitationsById: Boolean(isPlainRecord(bundle.citationsById) || (prev && prev.hasCitationsById)),
    dataMode: bundle.dataMode || (prev && prev.dataMode) || "static",
    etag: pickStr("etag"),
    lastModified: pickStr("lastModified"),
    scheduleEtag: pickStr("scheduleEtag"),
    scheduleLastModified: pickStr("scheduleLastModified"),
    bucketsEtag: pickStr("bucketsEtag"),
    bucketsLastModified: pickStr("bucketsLastModified"),
    manifestHashes: Object.keys(nextManifestHashes).length ? nextManifestHashes : null
  };

  entries.push([keys.meta, metaPayload]);
  const committed = await putCatalogEntryTx(db, entries, staleKeys);
  if (committed) {
    markIdbWarm(MAFATIH_CATALOG_IDB_WARM_KEY);
    if (scope === "home" && metaPayload.hasSchedule && metaPayload.hasBuckets) {
      markIdbWarm(MAFATIH_CATALOG_IDB_WARM_HOME_KEY);
    } else if (scope === "full") {
      markIdbWarm(MAFATIH_CATALOG_IDB_WARM_FULL_KEY);
    }
  }
  return committed;
}

async function readDetailFromIdb(itemId) {
  if (!libraryDbOpener.hasCached() && typeof localStorage !== "undefined" && safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1") {
    return null;
  }
  const db = await libraryDbOpener.open();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const req = tx.objectStore(MAFATIH_IDB_DETAILS_STORE).get(String(itemId));
      req.onsuccess = () => {
        const rec = req.result;
        resolve(rec && rec.detail ? rec.detail : null);
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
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
    cachedIdbDetailKeys = [];
    return [];
  }
  const db = await libraryDbOpener.open();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      if (typeof store.getAllKeys !== "function") {
        resolve([]);
        return;
      }
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const res = Array.isArray(req.result) ? req.result : [];
        cachedIdbDetailKeys = res.slice();
        resolve(res);
      };
      req.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

let fullCatalogLookupPromise = null;

async function resolveDeedByIdForUrl(deedId) {
  if (state.dataById instanceof Map && state.dataById.has(deedId)) {
    return state.dataById.get(deedId);
  }
  if (state.catalogScope === "full" && state.dataLoaded) return null;
  try {
    if (!fullCatalogLookupPromise) {
      fullCatalogLookupPromise = loadCatalogIndex({ homeIndex: false, withMeta: false }).catch(() => null);
    }
    const fullList = await fullCatalogLookupPromise;
    if (Array.isArray(fullList)) {
      const found = fullList.find(it => it && Number(it.id) === deedId) || null;
      if (found) {
        if (state.dataById instanceof Map && !state.dataById.has(deedId)) {
          state.dataById.set(deedId, found);
        }
        return found;
      }
    }
  } catch {}
  return null;
}

async function revalidateCachedBundle(cached, { needs, catalogScope, indexFilename, useHomeIndex }) {
  const manifest = await loadCatalogManifest().catch(() => null);
  if (!manifest) {
    return { notModified: true };
  }
  state.catalogManifest = manifest;

  const storedHashes = isPlainRecord(cached.manifestHashes) ? cached.manifestHashes : {};
  const storedLsHashes = readStoredManifestHashes();

  const staleBuckets = [];
  const seededChunkHashes = {};
  const preservedChunkHashes = {};
  const chunkKeyRe = /^details\/chunk_(\d+)\.json$/;
  for (const [fname, remoteHash] of Object.entries(manifest.files || {})) {
    const m = chunkKeyRe.exec(fname);
    if (!m || typeof remoteHash !== "string" || !remoteHash) continue;
    const bucket = Number(m[1]);
    const localHash = storedLsHashes[fname] || storedHashes[fname] || null;
    if (!localHash) {
      seededChunkHashes[fname] = remoteHash;
    } else if (localHash !== remoteHash) {
      staleBuckets.push(bucket);
      preservedChunkHashes[fname] = localHash;
    } else {
      preservedChunkHashes[fname] = localHash;
    }
  }

  if (Object.keys(seededChunkHashes).length > 0) {
    if (!state.manifestHashes || typeof state.manifestHashes !== "object") state.manifestHashes = {};
    Object.assign(state.manifestHashes, seededChunkHashes);
    const nextLs = { ...storedLsHashes, ...seededChunkHashes };
    saveStoredManifestHashes(nextLs);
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
    const catalogItems = Array.isArray(state.data) && state.data.length
      ? state.data
      : (Array.isArray(cached.data) ? cached.data : []);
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
    const detailCache = coreHooks.itemDetailCache;
    for (const idStr of idsToDelete) {
      detailCache?.delete(Number(idStr));
      detailCache?.delete(idStr);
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
            detailCache?.set(activeId, fresh);
            lazyHooks.refreshActiveReaderWithDetail?.(activeId, fresh);
          })
          .catch(() => {});
      }
    }
  }

  const remoteIndexHash = getManifestFileHash(manifest, indexFilename);
  const remoteScheduleHash = getManifestFileHash(manifest, "calendar_schedule.json");
  const needsCalendarBundle = needs.schedule || needs.buckets;
  const needIndex = needs.index && (!remoteIndexHash || storedHashes[indexFilename] !== remoteIndexHash);
  const needSchedule = needsCalendarBundle && (
    !remoteScheduleHash ||
    storedHashes["calendar_schedule.json"] !== remoteScheduleHash ||
    (needs.schedule && !cached.calendarSchedule) ||
    (needs.buckets && !cached.hijriDayBuckets)
  );

  if (!needIndex && !needSchedule) {
    return { notModified: true };
  }

  const [indexRes, scheduleRes] = await Promise.all([
    needIndex
      ? loadCatalogIndex({ dataMode: cached.dataMode, forceRefresh: true, withMeta: true, homeIndex: useHomeIndex })
      : Promise.resolve({ notModified: true, data: null, etag: cached.etag, lastModified: cached.lastModified, dataMode: cached.dataMode }),
    needSchedule
      ? loadCalendarSchedule({ forceRefresh: true, withMeta: true })
      : Promise.resolve({ notModified: true, data: null, etag: cached.scheduleEtag, lastModified: cached.scheduleLastModified })
  ]);

  const indexMeta = normalizeIndexMeta(indexRes, cached.dataMode || state.dataMode || "static");
  const scheduleMeta = normalizeScheduleMeta(scheduleRes);
  const extracted = extractCalendarBundle(scheduleMeta.data);

  const hasFreshIndex = needIndex && !indexMeta.notModified && Array.isArray(indexMeta.data) && indexMeta.data.length > 0;
  const hasFreshSchedule = needSchedule && !scheduleMeta.notModified && Boolean(extracted.rules || extracted.buckets);

  const data = hasFreshIndex ? indexMeta.data : cached.data;
  const calendarSchedule = hasFreshSchedule && extracted.rules ? extracted.rules : cached.calendarSchedule;
  const hijriDayBuckets = hasFreshSchedule && extracted.buckets ? extracted.buckets : cached.hijriDayBuckets;
  const hijriMonths = hasFreshSchedule && extracted.hijriMonths ? extracted.hijriMonths : null;
  const latestLsHashes = readStoredManifestHashes();
  const nextHashes = {
    ...storedHashes,
    ...preservedChunkHashes,
    ...seededChunkHashes,
    ...latestLsHashes
  };
  if (remoteIndexHash && ((!needIndex && cached.data && cached.data.length > 0) || hasFreshIndex)) {
    nextHashes[indexFilename] = remoteIndexHash;
  }
  if (remoteScheduleHash && ((needsCalendarBundle && !needSchedule && (cached.calendarSchedule || cached.hijriDayBuckets)) || hasFreshSchedule)) {
    nextHashes["calendar_schedule.json"] = remoteScheduleHash;
  }
  state.manifestHashes = { ...(state.manifestHashes || {}), ...nextHashes };

  return {
    notModified: false,
    catalogScope,
    data,
    calendarSchedule,
    hijriDayBuckets,
    hijriMonths,
    timingWindows: null,
    sourcesCatalog: [],
    citationsById: null,
    dataMode: indexMeta.dataMode || cached.dataMode || state.dataMode || "static",
    etag: indexMeta.etag || cached.etag || null,
    lastModified: indexMeta.lastModified || cached.lastModified || null,
    scheduleEtag: scheduleMeta.etag || cached.scheduleEtag || null,
    scheduleLastModified: scheduleMeta.lastModified || cached.scheduleLastModified || null,
    manifestHashes: Object.keys(nextHashes).length ? nextHashes : null
  };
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
  if (!Array.isArray(buckets) || !buckets.length) {
    return { buckets: [], cachedBuckets, missingDetailBuckets, indexCached: false };
  }

  const bucketItems = new Map();
  if (Array.isArray(state.data)) {
    for (const it of state.data) {
      if (!it || typeof it !== "object") continue;
      const id = Number(it.id);
      if (!Number.isFinite(id) || id < 0) continue;
      const b = Math.floor(id / DETAIL_CHUNK_STEP);
      if (!bucketItems.has(b)) bucketItems.set(b, []);
      bucketItems.get(b).push(String(id));
    }
  }

  const probeIdbKeys = async () => {
    const readKeysFn = typeof coreHooks.readCachedDetailKeysFromIdb === "function"
      ? coreHooks.readCachedDetailKeysFromIdb
      : readCachedDetailKeysFromIdb;
    try {
      const keys = await readKeysFn();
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
        const b = Math.floor(num / DETAIL_CHUNK_STEP);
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

    if (!detailCached) missingDetailBuckets.push(bucket);
    else cachedBuckets.add(bucket);
  }

  const indexStale = typeof coreHooks.isManifestFileStale === "function" &&
    coreHooks.isManifestFileStale(FULL_INDEX_MANIFEST_KEY);
  const indexCached = !indexStale && isPathInDetailCache("/data/mafatih_index.json");

  return { buckets: Array.from(buckets), cachedBuckets, missingDetailBuckets, indexCached };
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
    if (typeof coreHooks.ensureCitationsLoaded !== "function") return true;
    try {
      const citRes = await coreHooks.ensureCitationsLoaded({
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
      }, { concurrency: 3, signal }),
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
  coreHooks.itemDetailCache?.clear?.();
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
  const dateKey = state.activeReader.dateKey || coreHooks.getHijriDateKey(state.hijri);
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

Object.assign(coreHooks, {
  readDetailFromIdb,
  writeChunkToIdb,
  deleteDetailKeysFromIdb,
  readCachedDetailKeysFromIdb
});

Object.assign(lazyHooks, {
  invalidateDetailChunk,
  refreshActiveReaderWithDetail
});

export {
  DETAIL_CACHE_NAME,
  DETAIL_CHUNK_COUNT,
  isSwControlledPage,
  resetDetailCacheHandle,
  fetchCachedDetailChunk,
  isAbortErr,
  runAbortablePool,
  createCachedIdbOpener,
  hasCachedLibraryDb,
  readCatalogFromIdb,
  writeCatalogToIdb,
  deleteDetailKeysFromIdb,
  readCachedDetailKeysFromIdb,
  resolveDeedByIdForUrl,
  revalidateCachedBundle,
  inspectCachedBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  fetchItemDetailFromNetwork,
  fetchItemDetail
};
