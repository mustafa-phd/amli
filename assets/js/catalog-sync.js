// Lazy ES module: IndexedDB catalog/detail persistence, warm-cache readers, URL fallback lookup, and manifest revalidation.
import {
  coreHooks,
  lazyHooks,
  state,
  MAFATIH_CATALOG_IDB_WARM_KEY,
  MAFATIH_CATALOG_IDB_WARM_HOME_KEY,
  MAFATIH_CATALOG_IDB_WARM_FULL_KEY,
  MAFATIH_DETAIL_IDB_WARM_KEY,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  createCachedIdbOpener
} from "./state.js";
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
  loadHijriDayBuckets,
  normalizeIndexMeta,
  normalizeScheduleMeta
} from "./catalog-store.js";

const MAFATIH_IDB_NAME = "mafatih_library_db";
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
}

export {
  hasCachedLibraryDb,
  readCatalogFromIdb,
  writeCatalogToIdb,
  readDetailFromIdb,
  writeChunkToIdb,
  deleteDetailKeysFromIdb,
  readCachedDetailKeysFromIdb,
  resolveDeedByIdForUrl,
  revalidateCachedBundle
};
