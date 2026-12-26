// Route-scoped ES module: lean cold-boot catalog loader, state hydration, manifest hash checks, and lazy IndexedDB sync wrappers.
import { coreHooks, state, MAFATIH_MANIFEST_HASHES_KEY, MAFATIH_CATALOG_IDB_WARM_KEY, MAFATIH_CATALOG_IDB_WARM_HOME_KEY, MAFATIH_CATALOG_IDB_WARM_FULL_KEY, readLocalStorageJson, writeLocalStorageJson, isPlainRecord, safeGetStorageItem, safeRemoveStorageItem, indexSourcesCatalog, onFirstUserInteraction, clearTimer, createLazyModuleLoader } from "./state.js";
import { syncSavedDeedMetaCache } from "./saved-deed-meta.js";

const MAFATIH_IDB_CATALOG_KEY = "bundle_v1";
const MAFATIH_IDB_HOME_CATALOG_KEY = "bundle_home_v1";
const IDB_READ_TIMEOUT_MS = 1500;
const CATALOG_MANIFEST_URL = "./data/catalog_manifest.json";

let pendingColdPersistBundle = null;
let pendingColdManifestPromise = null;
let cancelColdPersistListener = null;
let coldPersistListenerDoc = null;

function flushPendingColdCatalogPersist() {
  const pending = pendingColdPersistBundle;
  pendingColdPersistBundle = null;
  if (cancelColdPersistListener) {
    const cancel = cancelColdPersistListener;
    cancelColdPersistListener = null;
    coldPersistListenerDoc = null;
    cancel();
  }
  if (!pending || !Array.isArray(pending.data) || !pending.data.length) return;
  scheduleIdlePersist(() => { writeCatalogToIdb(pending).catch(() => {}); }, 2000);
}

function scheduleColdCatalogPersist(bundle) {
  if (!bundle || !Array.isArray(bundle.data) || !bundle.data.length) return;
  if (catalogSyncLoader.get() || typeof document === "undefined" || typeof document.addEventListener !== "function") {
    pendingColdPersistBundle = null;
    if (cancelColdPersistListener) {
      cancelColdPersistListener();
      cancelColdPersistListener = null;
      coldPersistListenerDoc = null;
    }
    scheduleIdlePersist(() => { writeCatalogToIdb(bundle).catch(() => {}); }, 2000);
    return;
  }
  pendingColdPersistBundle = bundle;
  if (cancelColdPersistListener && coldPersistListenerDoc === document) return;
  if (cancelColdPersistListener) {
    cancelColdPersistListener();
    cancelColdPersistListener = null;
    coldPersistListenerDoc = null;
  }
  coldPersistListenerDoc = document;
  cancelColdPersistListener = onFirstUserInteraction(() => {
    flushPendingColdCatalogPersist();
  }, { includeVisibilityHidden: true });
}

const catalogSyncLoader = createLazyModuleLoader(() => import("./catalog-sync.js"), {
  onLoad() {
    if (pendingColdPersistBundle) {
      flushPendingColdCatalogPersist();
    }
  }
});

function loadCatalogSyncModule() {
  return catalogSyncLoader.load();
}

function scheduleIdlePersist(fn, timeoutMs = 2000) {
  if (typeof fn !== "function") return;
  if (typeof coreHooks.schedulePostPaintIdleWork === "function") {
    coreHooks.schedulePostPaintIdleWork(fn, timeoutMs);
  } else if (typeof coreHooks.scheduleIdleWork === "function") {
    coreHooks.scheduleIdleWork(fn, timeoutMs);
  } else if (typeof requestIdleCallback === "function") {
    requestIdleCallback(fn, { timeout: timeoutMs });
  } else if (typeof setTimeout === "function") {
    setTimeout(fn, 32);
  } else {
    fn();
  }
}

async function writeCatalogToIdb(bundle) {
  if (!bundle || !Array.isArray(bundle.data) || !bundle.data.length) return false;
  if (pendingColdManifestPromise) await pendingColdManifestPromise;
  const mod = await loadCatalogSyncModule();
  return mod.writeCatalogToIdb(bundle);
}

function hydrateColdManifestHashesAsync(bundle, { needsIndex, indexFilename, needsCalendarBundle }) {
  const task = loadCatalogManifest()
    .then(manifest => {
      if (!manifest) return null;
      state.catalogManifest = manifest;
      const manifestHashes = {};
      const hIndex = needsIndex && Array.isArray(bundle.data) && bundle.data.length > 0
        ? getManifestFileHash(manifest, indexFilename)
        : null;
      const hSchedule = needsCalendarBundle && (bundle.calendarSchedule || bundle.hijriDayBuckets)
        ? getManifestFileHash(manifest, "calendar_schedule.json")
        : null;
      if (hIndex) manifestHashes[indexFilename] = hIndex;
      if (hSchedule) manifestHashes["calendar_schedule.json"] = hSchedule;
      if (Object.keys(manifestHashes).length > 0) {
        state.manifestHashes = { ...(state.manifestHashes || {}), ...manifestHashes };
        bundle.manifestHashes = {
          ...(isPlainRecord(bundle.manifestHashes) ? bundle.manifestHashes : {}),
          ...manifestHashes
        };
      }
      return manifestHashes;
    })
    .catch(() => null)
    .finally(() => {
      if (pendingColdManifestPromise === task) pendingColdManifestPromise = null;
    });
  pendingColdManifestPromise = task;
  return task;
}

async function resolveDeedByIdForUrl(deedId) {
  if (state.dataById instanceof Map && state.dataById.has(deedId)) {
    return state.dataById.get(deedId);
  }
  if (state.catalogScope === "full" && state.dataLoaded) return null;
  const mod = await loadCatalogSyncModule();
  return mod.resolveDeedByIdForUrl(deedId);
}

function hydrateCatalogState(bundle) {
  const validTiming = isPlainRecord(bundle.timingWindows) ? bundle.timingWindows : null;
  state.timingWindows = validTiming;
  state.data = mergeTimingWindows(Array.isArray(bundle.data) ? bundle.data : [], validTiming);
  state.dataById = new Map(state.data.map(it => [it.id, it]));
  state.dailyItems = state.data.filter(it => {
    if (!it || it.schedule_mode === "excluded") return false;
    const rec = it.recurrence || (it.execution_window && it.execution_window.recurrence) || (it.temporal === "يومي / أوقات اليوم" ? "daily" : "anytime");
    return rec === "daily";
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
  if (isPlainRecord(bundle.hijriMonths)) {
    coreHooks.applyHijriMonthsFromSchedule?.(bundle.hijriMonths);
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
  if (state.catalogScope === "full") {
    syncSavedDeedMetaCache();
  }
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
    coreHooks.markFirstPaintReady?.();
  }
  coreHooks.maybeOpenDeedFromUrl?.();
  return state.data;
}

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
  manifestHashesFlushTimer = clearTimer(manifestHashesFlushTimer);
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

function extractCalendarBundle(raw) {
  if (!isPlainRecord(raw)) {
    return { rules: null, buckets: null, hijriMonths: null };
  }
  if (isPlainRecord(raw.rules) || isPlainRecord(raw.buckets) || isPlainRecord(raw.hijri_months)) {
    return {
      rules: isPlainRecord(raw.rules) ? raw.rules : null,
      buckets: isPlainRecord(raw.buckets) && raw.buckets.hijri ? raw.buckets : null,
      hijriMonths: isPlainRecord(raw.hijri_months) ? raw.hijri_months : null
    };
  }
  return { rules: raw, buckets: null, hijriMonths: null };
}

async function loadCalendarSchedule(options = {}) {
  return fetchConditionalJson("./data/calendar_schedule.json", options);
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

function normalizeIndexMeta(indexRes, fallbackMode) {
  return Array.isArray(indexRes)
    ? { notModified: false, data: indexRes, etag: null, lastModified: null, dataMode: fallbackMode }
    : (indexRes && typeof indexRes === "object"
      ? indexRes
      : { notModified: false, data: [], etag: null, lastModified: null, dataMode: fallbackMode });
}

function normalizeScheduleMeta(scheduleRes) {
  return isPlainRecord(scheduleRes) && ("notModified" in scheduleRes)
    ? scheduleRes
    : { notModified: false, data: isPlainRecord(scheduleRes) ? scheduleRes : null, etag: null, lastModified: null };
}

function createCatalogBundle(fields = {}) {
  return {
    notModified: Boolean(fields.notModified),
    catalogScope: fields.catalogScope || "full",
    data: Array.isArray(fields.data) ? fields.data : [],
    calendarSchedule: fields.calendarSchedule ?? null,
    hijriDayBuckets: fields.hijriDayBuckets ?? null,
    hijriMonths: fields.hijriMonths ?? null,
    timingWindows: fields.timingWindows ?? null,
    sourcesCatalog: Array.isArray(fields.sourcesCatalog) ? fields.sourcesCatalog : [],
    citationsById: fields.citationsById ?? null,
    dataMode: fields.dataMode || "static",
    etag: fields.etag ?? null,
    lastModified: fields.lastModified ?? null,
    scheduleEtag: fields.scheduleEtag ?? null,
    scheduleLastModified: fields.scheduleLastModified ?? null,
    manifestHashes: fields.manifestHashes ?? null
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

  const needsCalendarBundle = needs.schedule || needs.buckets;
  const fetchColdBundle = () => {
    return Promise.all([
      needs.index
        ? loadCatalogIndex({ withMeta: true, homeIndex: useHomeIndex })
        : Promise.resolve({ notModified: true, data: state.data || [], etag: null, lastModified: null, dataMode: state.dataMode || "static" }),
      needsCalendarBundle
        ? loadCalendarSchedule({ withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: null, lastModified: null })
    ]).then(([indexRes, scheduleRes]) => {
      const indexMeta = normalizeIndexMeta(indexRes, state.dataMode || "static");
      const scheduleMeta = normalizeScheduleMeta(scheduleRes);
      const data = Array.isArray(indexMeta.data) ? indexMeta.data : [];
      const extracted = extractCalendarBundle(scheduleMeta.data);
      const calendarSchedule = extracted.rules;
      const hijriDayBuckets = extracted.buckets;
      const hijriMonths = extracted.hijriMonths;
      return createCatalogBundle({
        notModified: false,
        catalogScope,
        data,
        calendarSchedule,
        hijriDayBuckets,
        hijriMonths,
        dataMode: indexMeta.dataMode || state.dataMode || "static",
        etag: indexMeta.etag || null,
        lastModified: indexMeta.lastModified || null,
        scheduleEtag: scheduleMeta.etag || null,
        scheduleLastModified: scheduleMeta.lastModified || null
      });
    });
  };

  const scopeWarmKey = useHomeIndex ? MAFATIH_CATALOG_IDB_WARM_HOME_KEY : MAFATIH_CATALOG_IDB_WARM_FULL_KEY;
  const hasLocalStorage = typeof localStorage !== "undefined";
  const hasHomeWarmFlag = hasLocalStorage && safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_HOME_KEY) === "1";
  const hasFullWarmFlag = hasLocalStorage && safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_FULL_KEY) === "1";
  const isScopeWarm = useHomeIndex ? hasHomeWarmFlag : hasFullWarmFlag;
  const isLegacyWarmOnly = hasLocalStorage && !hasHomeWarmFlag && !hasFullWarmFlag && safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_KEY) === "1";
  const hasCachedDb = Boolean(catalogSyncLoader.get()?.hasCachedLibraryDb?.());
  const skipColdIdbRead = Boolean(!hasCachedDb && hasLocalStorage && !isScopeWarm && !isLegacyWarmOnly);

  const warmReadPromise = skipColdIdbRead
    ? Promise.resolve({ cached: null, syncMod: null })
    : loadCatalogSyncModule()
      .then(async syncMod => ({
        cached: await syncMod.readCatalogFromIdb(idbKey, IDB_READ_TIMEOUT_MS),
        syncMod
      }))
      .catch(() => ({ cached: null, syncMod: null }));

  state.dataPromise = warmReadPromise
    .then(({ cached, syncMod }) => {
      if (cached) {
        hydrateCatalogState(cached);
        const storedLsOnHydrate = readStoredManifestHashes();
        manifestHashesHydratedFromStorage = true;
        state.manifestHashes = {
          ...(isPlainRecord(cached.manifestHashes) ? cached.manifestHashes : {}),
          ...storedLsOnHydrate
        };
        if (syncMod && typeof syncMod.revalidateCachedBundle === "function") {
          syncMod.revalidateCachedBundle(cached, { needs, catalogScope, indexFilename, useHomeIndex })
            .then(fresh => {
              if (!fresh || fresh.notModified || !Array.isArray(fresh.data) || !fresh.data.length) return;
              hydrateCatalogState(fresh);
              scheduleIdlePersist(() => { syncMod.writeCatalogToIdb(fresh).catch(() => {}); }, 2000);
            })
            .catch(() => {});
        }
        state.dataPromise = null;
        return state.data;
      }
      if (typeof safeRemoveStorageItem === "function") {
        if (safeGetStorageItem(scopeWarmKey) === "1") {
          safeRemoveStorageItem(scopeWarmKey);
        } else if (
          safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_HOME_KEY) !== "1" &&
          safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_FULL_KEY) !== "1" &&
          safeGetStorageItem(MAFATIH_CATALOG_IDB_WARM_KEY) === "1"
        ) {
          safeRemoveStorageItem(MAFATIH_CATALOG_IDB_WARM_KEY);
        }
      }
      return fetchColdBundle().then(fresh => {
        hydrateCatalogState(fresh);
        scheduleColdCatalogPersist(fresh);
        hydrateColdManifestHashesAsync(fresh, { needsIndex: needs.index, indexFilename, needsCalendarBundle });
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
  retryLoadCatalog
});

export {
  MAFATIH_MANIFEST_HASHES_KEY,
  MAFATIH_IDB_CATALOG_KEY,
  MAFATIH_IDB_HOME_CATALOG_KEY,
  IDB_READ_TIMEOUT_MS,
  writeCatalogToIdb,
  hydrateCatalogState,
  resolveDeedByIdForUrl,
  getManifestFileHash,
  readStoredManifestHashes,
  saveStoredManifestHashes,
  isManifestFileStale,
  recordManifestFileHash,
  flushManifestHashes,
  rehydrateManifestHashesFromStorage,
  loadCatalogManifest,
  loadCatalogIndex,
  loadCalendarSchedule,
  extractCalendarBundle,
  normalizeIndexMeta,
  normalizeScheduleMeta,
  createCatalogBundle,
  scheduleColdCatalogPersist,
  loadCatalogInBackground
};
