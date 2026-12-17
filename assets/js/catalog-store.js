// Route-scoped ES module: IndexedDB catalog/detail store & manifest-driven background catalog loader.
import {
  coreHooks,
  lazyHooks,
  state,
  MAFATIH_MANIFEST_HASHES_KEY,
  MAFATIH_CATALOG_IDB_WARM_KEY as STATE_CATALOG_IDB_WARM_KEY,
  MAFATIH_CATALOG_IDB_WARM_HOME_KEY as STATE_CATALOG_IDB_WARM_HOME_KEY,
  MAFATIH_CATALOG_IDB_WARM_FULL_KEY as STATE_CATALOG_IDB_WARM_FULL_KEY,
  MAFATIH_DETAIL_IDB_WARM_KEY as STATE_DETAIL_IDB_WARM_KEY,
  readLocalStorageJson,
  writeLocalStorageJson,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  indexSourcesCatalog
} from "./state.js";

const MAFATIH_IDB_NAME = "mafatih_library_db";
const MAFATIH_IDB_VERSION = 1;
const MAFATIH_IDB_CATALOG_STORE = "catalog";
const MAFATIH_IDB_DETAILS_STORE = "details";
const MAFATIH_IDB_CATALOG_KEY = "bundle_v1";
const MAFATIH_IDB_HOME_CATALOG_KEY = "bundle_home_v1";
const MAFATIH_IDB_SCHEMA_VERSION = 1;
const MAFATIH_IDB_CHUNKED_SCHEMA_VERSION = 2;
const MAFATIH_IDB_ITEMS_CHUNK_SIZE = 100;
const MAFATIH_CATALOG_IDB_WARM_KEY = typeof STATE_CATALOG_IDB_WARM_KEY !== "undefined" ? STATE_CATALOG_IDB_WARM_KEY : "mafatih_catalog_idb_warm_v1";
const MAFATIH_CATALOG_IDB_WARM_HOME_KEY = typeof STATE_CATALOG_IDB_WARM_HOME_KEY !== "undefined" ? STATE_CATALOG_IDB_WARM_HOME_KEY : "mafatih_catalog_idb_warm_home_v1";
const MAFATIH_CATALOG_IDB_WARM_FULL_KEY = typeof STATE_CATALOG_IDB_WARM_FULL_KEY !== "undefined" ? STATE_CATALOG_IDB_WARM_FULL_KEY : "mafatih_catalog_idb_warm_full_v1";
const MAFATIH_DETAIL_IDB_WARM_KEY = typeof STATE_DETAIL_IDB_WARM_KEY !== "undefined" ? STATE_DETAIL_IDB_WARM_KEY : "mafatih_detail_idb_warm_v1";
let libraryDbPromise = null;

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

function scheduleIdlePersist(fn, timeoutMs = 2000) {
  if (typeof fn !== "function") return;
  if (typeof coreHooks.scheduleIdleWork === "function") {
    coreHooks.scheduleIdleWork(fn, timeoutMs);
  } else if (typeof requestIdleCallback === "function") {
    requestIdleCallback(fn, { timeout: timeoutMs });
  } else if (typeof setTimeout === "function") {
    setTimeout(fn, 32);
  } else {
    fn();
  }
}

function yieldToIdleSlice() {
  return new Promise(resolve => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(resolve, { timeout: 120 });
    } else if (typeof setTimeout === "function") {
      setTimeout(resolve, 0);
    } else {
      resolve();
    }
  });
}

function markIdbWarm(key) {
  if (typeof safeSetStorageItem === "function") safeSetStorageItem(key, "1");
}

function openLibraryDb() {
  if (libraryDbPromise) return libraryDbPromise;
  if (typeof indexedDB === "undefined" || !indexedDB || typeof indexedDB.open !== "function") {
    return Promise.resolve(null);
  }
  libraryDbPromise = new Promise(resolve => {
    const fail = () => {
      libraryDbPromise = null;
      resolve(null);
    };
    try {
      const req = indexedDB.open(MAFATIH_IDB_NAME, MAFATIH_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MAFATIH_IDB_CATALOG_STORE)) {
          db.createObjectStore(MAFATIH_IDB_CATALOG_STORE);
        }
        if (!db.objectStoreNames.contains(MAFATIH_IDB_DETAILS_STORE)) {
          db.createObjectStore(MAFATIH_IDB_DETAILS_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch {}
          libraryDbPromise = null;
        };
        db.onclose = () => { libraryDbPromise = null; };
        resolve(db);
      };
      req.onerror = req.onblocked = fail;
    } catch {
      fail();
    }
  });
  return libraryDbPromise;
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

async function readCatalogFromIdb(key = MAFATIH_IDB_CATALOG_KEY) {
  const IDB_READ_TIMEOUT_MS = 1500;
  let timerId = null;
  const timeoutPromise = new Promise(resolve => {
    timerId = setTimeout(() => resolve(null), IDB_READ_TIMEOUT_MS);
  });
  const readPromise = (async () => {
    const db = await openLibraryDb();
    if (!db) return null;
    const scope = getCatalogScopeFromKey(key);
    const chunked = await readChunkedCatalogFromStore(db, scope);
    if (chunked) return chunked;
    return readLegacyCatalogFromStore(db, key);
  })();
  try {
    return await Promise.race([readPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

function putCatalogEntryTx(db, entries, deleteKeys = []) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readwrite");
      const store = tx.objectStore(MAFATIH_IDB_CATALOG_STORE);
      for (let i = 0; i < entries.length; i++) {
        store.put(entries[i][1], entries[i][0]);
      }
      for (let i = 0; i < deleteKeys.length; i++) {
        if (typeof store.delete === "function") store.delete(deleteKeys[i]);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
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
  const db = await openLibraryDb();
  if (!db) return false;

  const prev = await readCatalogMetaTx(db, keys.meta);
  const nextManifestHashes = {
    ...(prev && isPlainRecord(prev.manifestHashes) ? prev.manifestHashes : {}),
    ...(isPlainRecord(bundle.manifestHashes) ? bundle.manifestHashes : {})
  };

  const chunkCount = Math.ceil(bundle.data.length / MAFATIH_IDB_ITEMS_CHUNK_SIZE);
  for (let i = 0; i < chunkCount; i++) {
    const start = i * MAFATIH_IDB_ITEMS_CHUNK_SIZE;
    const slice = bundle.data.slice(start, start + MAFATIH_IDB_ITEMS_CHUNK_SIZE);
    const ok = await putCatalogEntryTx(db, [[`${keys.itemsPrefix}${i}`, slice]]);
    if (!ok) return false;
    if (i + 1 < chunkCount) await yieldToIdleSlice();
  }

  const partWrites = [];
  if (isPlainRecord(bundle.calendarSchedule)) partWrites.push([keys.schedule, bundle.calendarSchedule]);
  if (isPlainRecord(bundle.hijriDayBuckets)) partWrites.push([keys.buckets, bundle.hijriDayBuckets]);
  if (isPlainRecord(bundle.timingWindows)) partWrites.push([keys.timing, bundle.timingWindows]);
  if (Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length > 0) partWrites.push([keys.sources, bundle.sourcesCatalog]);
  if (isPlainRecord(bundle.citationsById)) partWrites.push([keys.citations, bundle.citationsById]);

  for (let i = 0; i < partWrites.length; i++) {
    await yieldToIdleSlice();
    const ok = await putCatalogEntryTx(db, [partWrites[i]]);
    if (!ok) return false;
  }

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

  await yieldToIdleSlice();
  const committed = await putCatalogEntryTx(db, [[keys.meta, metaPayload]], staleKeys);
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
  if (!libraryDbPromise && typeof localStorage !== "undefined" && safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1") {
    return null;
  }
  const db = await openLibraryDb();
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
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readwrite");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      onStore(store);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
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
  if (!libraryDbPromise && typeof localStorage !== "undefined" && typeof safeGetStorageItem === "function" && safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) !== "1") {
    cachedIdbDetailKeys = [];
    return [];
  }
  const db = await openLibraryDb();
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

function hydrateCatalogState(bundle) {
  const validTiming = isPlainRecord(bundle.timingWindows) ? bundle.timingWindows : null;
  state.timingWindows = validTiming;
  state.data = mergeTimingWindows(Array.isArray(bundle.data) ? bundle.data : [], validTiming);
  const isTimesPage = typeof coreHooks.getCurrentPageId === "function"
    ? coreHooks.getCurrentPageId() === "times"
    : bundle.catalogScope === "home";
  if (!isTimesPage) {
    coreHooks.precomputeNormFields?.(state.data);
  }
  state.dataById = new Map(state.data.map(it => [it.id, it]));
  state.dailyItems = state.data.filter(it => {
    const rec = it && (it.recurrence || (it.execution_window && it.execution_window.recurrence));
    return rec ? rec === "daily" : (it && it.temporal === "يومي / أوقات اليوم");
  });
  if (isPlainRecord(bundle.calendarSchedule)) {
    state.calendarSchedule = bundle.calendarSchedule;
  } else if (!state.calendarSchedule) {
    state.calendarSchedule = null;
  }
  if (isPlainRecord(bundle.hijriDayBuckets)) {
    state.hijriDayBuckets = bundle.hijriDayBuckets;
  } else if (!state.hijriDayBuckets) {
    state.hijriDayBuckets = null;
  }
  if (Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length > 0) {
    state.sourcesCatalog = bundle.sourcesCatalog;
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
  } else if (!state.citationsLoaded) {
    state.sourcesCatalog = Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog : [];
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
  }
  if (isPlainRecord(bundle.citationsById)) {
    state.citationsById = bundle.citationsById;
  } else if (!state.citationsLoaded) {
    state.citationsById = null;
  }
  state.citationsLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0 && state.citationsById);
  if (bundle.dataMode) state.dataMode = bundle.dataMode;
  state.catalogScope = bundle.catalogScope || (state.data.length >= 600 ? "full" : "home");
  state.dataLoaded = true;
  state.dataError = null;
  coreHooks.dayMatchCache?.clear();
  coreHooks.invalidateWorshipCache?.();
  const activePageConfig = typeof coreHooks.getActivePageConfig === "function" ? coreHooks.getActivePageConfig() : null;
  if (activePageConfig && typeof activePageConfig.onCatalogHydrated === "function") {
    activePageConfig.onCatalogHydrated(state.data);
  } else if (state.activeTab === "times") {
    coreHooks.renderWorshipTimes?.();
  }
  state.dirtyTabs.calendar = true;
  state.dirtyTabs.library = true;
  state.dirtyTabs.tracker = true;
  if (state.activeTab === "calendar" || state.activeTab === "library" || state.activeTab === "tracker" || state.activeTab === "settings") {
    coreHooks.ensureTabRendered?.(state.activeTab);
  }
  coreHooks.maybeOpenDeedFromUrl?.();
  return state.data;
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

const CATALOG_MANIFEST_URL = "./data/catalog_manifest.json";

function getManifestFileHash(manifest, filename) {
  if (!manifest || typeof manifest !== "object" || !manifest.files || typeof manifest.files !== "object") {
    return null;
  }
  const hash = manifest.files[filename];
  return typeof hash === "string" && hash.length > 0 ? hash : null;
}

function readStoredManifestHashes() {
  return readLocalStorageJson(MAFATIH_MANIFEST_HASHES_KEY, {}, { plainObject: true });
}

function saveStoredManifestHashes(hashes) {
  writeLocalStorageJson(MAFATIH_MANIFEST_HASHES_KEY, hashes);
}

let manifestHashesHydratedFromStorage = false;

function ensureManifestHashesHydrated() {
  if (manifestHashesHydratedFromStorage) return;
  manifestHashesHydratedFromStorage = true;
  const stored = readStoredManifestHashes();
  if (!state.manifestHashes || typeof state.manifestHashes !== "object") {
    state.manifestHashes = { ...stored };
  } else {
    state.manifestHashes = { ...stored, ...state.manifestHashes };
  }
}

function isManifestFileStale(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return false;
  let localHash = state.manifestHashes && typeof state.manifestHashes === "object"
    ? (state.manifestHashes[filename] || null)
    : null;
  if (!localHash && !manifestHashesHydratedFromStorage) {
    ensureManifestHashesHydrated();
    localHash = state.manifestHashes[filename] || null;
  }
  return Boolean(localHash && localHash !== remoteHash);
}

let manifestHashesDirty = false;
let manifestHashesFlushTimer = null;

function flushManifestHashes() {
  if (manifestHashesFlushTimer !== null) {
    clearTimeout(manifestHashesFlushTimer);
    manifestHashesFlushTimer = null;
  }
  if (!manifestHashesDirty) return;
  manifestHashesDirty = false;
  if (state.manifestHashes && typeof state.manifestHashes === "object") {
    saveStoredManifestHashes(state.manifestHashes);
  }
}

function scheduleManifestHashesFlush() {
  manifestHashesDirty = true;
  if (typeof setTimeout !== "function") {
    flushManifestHashes();
    return;
  }
  if (manifestHashesFlushTimer !== null) return;
  manifestHashesFlushTimer = setTimeout(() => {
    manifestHashesFlushTimer = null;
    flushManifestHashes();
  }, 150);
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pagehide", flushManifestHashes);
}

function recordManifestFileHash(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return;
  ensureManifestHashesHydrated();
  const stored = state.manifestHashes;
  if (stored[filename] === remoteHash) {
    return;
  }
  stored[filename] = remoteHash;
  scheduleManifestHashesFlush();
}

function rehydrateManifestHashesFromStorage() {
  const stored = readStoredManifestHashes();
  manifestHashesHydratedFromStorage = true;
  state.manifestHashes = { ...stored };
}

async function loadCatalogManifest() {
  try {
    const res = await fetch(CATALOG_MANIFEST_URL, { cache: "no-cache" });
    if (!res.ok) return null;
    const parsed = await res.json();
    if (parsed && typeof parsed === "object" && isPlainRecord(parsed.files)) {
      return parsed;
    }
  } catch {}
  return null;
}

function buildConditionalHeaders(validators) {
  const headers = {};
  if (validators && typeof validators.etag === "string" && validators.etag) {
    headers["If-None-Match"] = validators.etag;
  }
  if (validators && typeof validators.lastModified === "string" && validators.lastModified) {
    headers["If-Modified-Since"] = validators.lastModified;
  }
  return Object.keys(headers).length ? headers : undefined;
}

function buildConditionalFetchOpts(options) {
  const forceRefresh = Boolean(options && options.forceRefresh);
  const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
  const fetchOpts = {};
  if (headers) fetchOpts.headers = headers;
  if (forceRefresh) fetchOpts.cache = "reload";
  return Object.keys(fetchOpts).length ? fetchOpts : undefined;
}

function getHeader(res, name, fallback = null) {
  return res.headers?.get(name) || fallback || null;
}

async function loadCatalogIndex(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  const homeIndex = Boolean(options && options.homeIndex);
  const indexUrl = homeIndex ? "./data/mafatih_home_index.json" : "./data/mafatih_index.json";
  const staticRes = await fetch(indexUrl, buildConditionalFetchOpts(options));
  if (staticRes.status === 304) {
    state.dataMode = "static";
    return withMeta
      ? {
        notModified: true,
        data: null,
        etag: getHeader(staticRes, "etag", options.etag),
        lastModified: getHeader(staticRes, "last-modified", options.lastModified),
        dataMode: "static"
      }
      : null;
  }
  if (!staticRes.ok) throw new Error(`HTTP ${staticRes.status}`);
  state.dataMode = "static";
  const data = await staticRes.json();
  return withMeta
    ? {
      notModified: false,
      data,
      etag: getHeader(staticRes, "etag"),
      lastModified: getHeader(staticRes, "last-modified"),
      dataMode: "static"
    }
    : data;
}

async function fetchConditionalJson(url, options = {}, isValid = null) {
  const withMeta = Boolean(options && options.withMeta);
  try {
    const fetchOpts = buildConditionalFetchOpts(options);
    const res = fetchOpts ? await fetch(url, fetchOpts) : await fetch(url);
    if (res.status === 304) {
      return withMeta
        ? {
          notModified: true,
          data: null,
          etag: getHeader(res, "etag", options.etag),
          lastModified: getHeader(res, "last-modified", options.lastModified)
        }
        : null;
    }
    if (res.ok) {
      const parsed = await res.json();
      if (isPlainRecord(parsed) && (!isValid || isValid(parsed))) {
        return withMeta
          ? {
            notModified: false,
            data: parsed,
            etag: getHeader(res, "etag"),
            lastModified: getHeader(res, "last-modified")
          }
          : parsed;
      }
    }
  } catch {}
  return withMeta ? { notModified: false, data: null, etag: null, lastModified: null } : null;
}

async function loadCalendarSchedule(options = {}) {
  return fetchConditionalJson("./data/calendar_schedule.json", options);
}

async function loadHijriDayBuckets(options = {}) {
  return fetchConditionalJson("./data/hijri_day_buckets.json", options, parsed => Boolean(parsed.hijri));
}

function mergeTimingWindows(items, timingMap) {
  if (!Array.isArray(items)) return [];
  if (!isPlainRecord(timingMap)) return items;
  return items.map(it => {
    if (!it || typeof it !== "object") return it;
    const key = String(it.id);
    const sidecar = Object.hasOwn(timingMap, key) ? timingMap[key] : null;
    if (isPlainRecord(sidecar)) {
      return { ...it, execution_window: sidecar };
    }
    return it;
  });
}

function normalizeCatalogNeeds(catalogNeeds) {
  const pageId = typeof coreHooks.getCurrentPageId === "function" ? coreHooks.getCurrentPageId() : "times";
  const defaultHomeIndex = pageId === "times";
  if (catalogNeeds === false) {
    return { index: false, schedule: false, buckets: false, homeIndex: defaultHomeIndex };
  }
  if (!catalogNeeds || typeof catalogNeeds !== "object") {
    return { index: true, schedule: true, buckets: true, homeIndex: defaultHomeIndex };
  }
  return {
    index: catalogNeeds.index !== false,
    schedule: Boolean(catalogNeeds.schedule),
    buckets: Boolean(catalogNeeds.buckets),
    homeIndex: typeof catalogNeeds.homeIndex === "boolean" ? catalogNeeds.homeIndex : defaultHomeIndex
  };
}

function loadCatalogInBackground(catalogNeeds) {
  const needs = normalizeCatalogNeeds(catalogNeeds);
  if (!needs.index && !needs.schedule && !needs.buckets) {
    return Promise.resolve(state.data || []);
  }
  const useHomeIndex = Boolean(needs.homeIndex);
  const catalogScope = useHomeIndex ? "home" : "full";
  const indexFilename = useHomeIndex ? "mafatih_home_index.json" : "mafatih_index.json";
  const idbKey = useHomeIndex ? MAFATIH_IDB_HOME_CATALOG_KEY : MAFATIH_IDB_CATALOG_KEY;
  const hasNeededIndex = !needs.index || (state.dataLoaded && (useHomeIndex || state.catalogScope === "full"));
  const hasNeededSchedule = !needs.schedule || Boolean(state.calendarSchedule);
  const hasNeededBuckets = !needs.buckets || Boolean(state.hijriDayBuckets);
  if (hasNeededIndex && hasNeededSchedule && hasNeededBuckets) {
    return Promise.resolve(state.data);
  }
  if (state.dataPromise) return state.dataPromise;

  state.dataError = null;
  const normalizeIndexMeta = (indexRes, fallbackMode) => (
    Array.isArray(indexRes)
      ? { notModified: false, data: indexRes, etag: null, lastModified: null, dataMode: fallbackMode }
      : (indexRes && typeof indexRes === "object"
        ? indexRes
        : { notModified: false, data: [], etag: null, lastModified: null, dataMode: fallbackMode })
  );
  const normalizeScheduleMeta = scheduleRes => (
    isPlainRecord(scheduleRes) && ("notModified" in scheduleRes)
      ? scheduleRes
      : { notModified: false, data: isPlainRecord(scheduleRes) ? scheduleRes : null, etag: null, lastModified: null }
  );

  const fetchColdBundle = () => {
    return Promise.all([
      needs.index
        ? loadCatalogIndex({ withMeta: true, homeIndex: useHomeIndex })
        : Promise.resolve({ notModified: true, data: state.data || [], etag: null, lastModified: null, dataMode: state.dataMode || "static" }),
      needs.schedule
        ? loadCalendarSchedule({ withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: null, lastModified: null }),
      needs.buckets
        ? loadHijriDayBuckets({ withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: null, lastModified: null }),
      loadCatalogManifest().catch(() => null)
    ]).then(([indexRes, scheduleRes, bucketsRes, manifest]) => {
      const indexMeta = normalizeIndexMeta(indexRes, state.dataMode || "static");
      const scheduleMeta = normalizeScheduleMeta(scheduleRes);
      const bucketsMeta = normalizeScheduleMeta(bucketsRes);
      const data = Array.isArray(indexMeta.data) ? indexMeta.data : [];
      const calendarSchedule = isPlainRecord(scheduleMeta.data) ? scheduleMeta.data : null;
      const hijriDayBuckets = isPlainRecord(bucketsMeta.data) ? bucketsMeta.data : null;
      const manifestHashes = {};
      if (manifest) {
        state.catalogManifest = manifest;
        const hIndex = needs.index && data.length > 0 ? getManifestFileHash(manifest, indexFilename) : null;
        const hSchedule = needs.schedule && calendarSchedule ? getManifestFileHash(manifest, "calendar_schedule.json") : null;
        const hBuckets = needs.buckets && hijriDayBuckets ? getManifestFileHash(manifest, "hijri_day_buckets.json") : null;
        if (hIndex) manifestHashes[indexFilename] = hIndex;
        if (hSchedule) manifestHashes["calendar_schedule.json"] = hSchedule;
        if (hBuckets) manifestHashes["hijri_day_buckets.json"] = hBuckets;
        if (Object.keys(manifestHashes).length > 0) {
          state.manifestHashes = { ...(state.manifestHashes || {}), ...manifestHashes };
        }
      }
      const bundle = {
        notModified: false,
        catalogScope,
        data,
        calendarSchedule,
        hijriDayBuckets,
        timingWindows: null,
        sourcesCatalog: [],
        citationsById: null,
        dataMode: indexMeta.dataMode || state.dataMode || "static",
        etag: indexMeta.etag || null,
        lastModified: indexMeta.lastModified || null,
        scheduleEtag: scheduleMeta.etag || null,
        scheduleLastModified: scheduleMeta.lastModified || null,
        bucketsEtag: bucketsMeta.etag || null,
        bucketsLastModified: bucketsMeta.lastModified || null,
        manifestHashes: Object.keys(manifestHashes).length ? manifestHashes : null
      };
      scheduleIdlePersist(() => { writeCatalogToIdb(bundle); }, 2000);
      return bundle;
    });
  };

  const revalidateCachedBundle = async cached => {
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
        if (Number.isFinite(id) && id >= 0 && staleBucketSet.has(Math.floor(id / 50))) {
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
        if (Number.isFinite(activeId) && staleBucketSet.has(Math.floor(activeId / 50))) {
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
    const remoteBucketsHash = getManifestFileHash(manifest, "hijri_day_buckets.json");
    const needIndex = needs.index && (!remoteIndexHash || storedHashes[indexFilename] !== remoteIndexHash);
    const needSchedule = needs.schedule && (!remoteScheduleHash || storedHashes["calendar_schedule.json"] !== remoteScheduleHash || !cached.calendarSchedule);
    const needBuckets = needs.buckets &&
      Boolean(remoteBucketsHash) &&
      (storedHashes["hijri_day_buckets.json"] !== remoteBucketsHash || !cached.hijriDayBuckets);

    if (!needIndex && !needSchedule && !needBuckets) {
      return { notModified: true };
    }

    const [indexRes, scheduleRes, bucketsRes] = await Promise.all([
      needIndex
        ? loadCatalogIndex({ dataMode: cached.dataMode, forceRefresh: true, withMeta: true, homeIndex: useHomeIndex })
        : Promise.resolve({ notModified: true, data: null, etag: cached.etag, lastModified: cached.lastModified, dataMode: cached.dataMode }),
      needSchedule
        ? loadCalendarSchedule({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.scheduleEtag, lastModified: cached.scheduleLastModified }),
      needBuckets
        ? loadHijriDayBuckets({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.bucketsEtag, lastModified: cached.bucketsLastModified })
    ]);

    const indexMeta = normalizeIndexMeta(indexRes, cached.dataMode || state.dataMode || "static");
    const scheduleMeta = normalizeScheduleMeta(scheduleRes);
    const bucketsMeta = normalizeScheduleMeta(bucketsRes);

    const hasFreshIndex = needIndex && !indexMeta.notModified && Array.isArray(indexMeta.data) && indexMeta.data.length > 0;
    const hasFreshSchedule = needSchedule && !scheduleMeta.notModified && isPlainRecord(scheduleMeta.data);
    const hasFreshBuckets = needBuckets && !bucketsMeta.notModified && isPlainRecord(bucketsMeta.data);

    const data = hasFreshIndex ? indexMeta.data : cached.data;
    const calendarSchedule = hasFreshSchedule ? scheduleMeta.data : cached.calendarSchedule;
    const hijriDayBuckets = hasFreshBuckets ? bucketsMeta.data : cached.hijriDayBuckets;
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
    if (remoteScheduleHash && ((needs.schedule && !needSchedule && cached.calendarSchedule) || hasFreshSchedule)) {
      nextHashes["calendar_schedule.json"] = remoteScheduleHash;
    }
    if (remoteBucketsHash && ((needs.buckets && !needBuckets && cached.hijriDayBuckets) || hasFreshBuckets)) {
      nextHashes["hijri_day_buckets.json"] = remoteBucketsHash;
    }
    state.manifestHashes = { ...(state.manifestHashes || {}), ...nextHashes };

    return {
      notModified: false,
      catalogScope,
      data,
      calendarSchedule,
      hijriDayBuckets,
      timingWindows: null,
      sourcesCatalog: [],
      citationsById: null,
      dataMode: indexMeta.dataMode || cached.dataMode || state.dataMode || "static",
      etag: indexMeta.etag || cached.etag || null,
      lastModified: indexMeta.lastModified || cached.lastModified || null,
      scheduleEtag: scheduleMeta.etag || cached.scheduleEtag || null,
      scheduleLastModified: scheduleMeta.lastModified || cached.scheduleLastModified || null,
      bucketsEtag: bucketsMeta.etag || cached.bucketsEtag || null,
      bucketsLastModified: bucketsMeta.lastModified || cached.bucketsLastModified || null,
      manifestHashes: Object.keys(nextHashes).length ? nextHashes : null
    };
  };

  const scopeWarmKey = useHomeIndex ? MAFATIH_CATALOG_IDB_WARM_HOME_KEY : MAFATIH_CATALOG_IDB_WARM_FULL_KEY;
  const skipColdIdbRead = Boolean(
    !libraryDbPromise &&
    typeof localStorage !== "undefined" &&
    safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_KEY) !== "1" &&
    safeGetStorageItem(scopeWarmKey) !== "1"
  );
  state.dataPromise = (skipColdIdbRead ? Promise.resolve(null) : readCatalogFromIdb(idbKey))
    .then(cached => {
      if (cached) {
        hydrateCatalogState(cached);
        const storedLsOnHydrate = readStoredManifestHashes();
        manifestHashesHydratedFromStorage = true;
        state.manifestHashes = {
          ...(isPlainRecord(cached.manifestHashes) ? cached.manifestHashes : {}),
          ...storedLsOnHydrate
        };
        revalidateCachedBundle(cached)
          .then(fresh => {
            if (!fresh || fresh.notModified || !Array.isArray(fresh.data) || !fresh.data.length) return;
            hydrateCatalogState(fresh);
            scheduleIdlePersist(() => { writeCatalogToIdb(fresh); }, 2000);
          })
          .catch(() => {});
        state.dataPromise = null;
        return state.data;
      }
      if (typeof safeRemoveStorageItem === "function" && safeGetStorageItem(scopeWarmKey) === "1") {
        safeRemoveStorageItem(scopeWarmKey);
      }
      return fetchColdBundle().then(fresh => {
        hydrateCatalogState(fresh);
        state.dataPromise = null;
        return state.data;
      });
    })
    .catch(err => {
      state.dataError = err || new Error("Failed to load catalog");
      state.dataLoaded = false;
      state.dataPromise = null;
      coreHooks.toast?.("تعذر تحميل قائمة الأعمال");
      return [];
    });
  return state.dataPromise;
}

function retryLoadCatalog() {
  state.dataError = null;
  return loadCatalogInBackground();
}

Object.assign(coreHooks, {
  isManifestFileStale,
  recordManifestFileHash,
  flushManifestHashes,
  rehydrateManifestHashesFromStorage,
  writeChunkToIdb,
  readCachedDetailKeysFromIdb,
  readDetailFromIdb,
  deleteDetailKeysFromIdb,
  loadCatalogInBackground,
  loadCatalogManifest,
  resolveDeedByIdForUrl,
  retryLoadCatalog
});

export {
  MAFATIH_MANIFEST_HASHES_KEY,
  writeCatalogToIdb,
  readDetailFromIdb,
  writeChunkToIdb,
  deleteDetailKeysFromIdb,
  readCachedDetailKeysFromIdb,
  hydrateCatalogState,
  resolveDeedByIdForUrl,
  isManifestFileStale,
  recordManifestFileHash,
  rehydrateManifestHashesFromStorage,
  loadCatalogManifest,
  loadCatalogInBackground
};
