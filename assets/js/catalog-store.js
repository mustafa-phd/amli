// Route-scoped ES module: lean catalog loader via SW CacheStorage/fetch, state hydration, and manifest hash checks.
import { coreHooks, state, MAFATIH_MANIFEST_HASHES_KEY, readLocalStorageJson, writeLocalStorageJson, isPlainRecord, indexSourcesCatalog, createDebouncedStorageWriter, createLazyModuleLoader, isDailyScheduledItem } from "./state.js";

const CATALOG_MANIFEST_URL = "./data/catalog_manifest.json";

const savedDeedMetaLoader = createLazyModuleLoader(() => import("./ui-helpers.js"));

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

function hydrateCatalogState(bundle) {
  const validTiming = isPlainRecord(bundle.timingWindows) ? bundle.timingWindows : null;
  state.timingWindows = validTiming;
  state.data = mergeTimingWindows(Array.isArray(bundle.data) ? bundle.data : [], validTiming);
  state.dataById = new Map(state.data.map(it => [it.id, it]));
  state.dailyItems = state.data.filter(isDailyScheduledItem);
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
    if (typeof coreHooks.syncSavedDeedMetaCache === "function") {
      coreHooks.syncSavedDeedMetaCache();
    } else {
      savedDeedMetaLoader.load().then(mod => mod?.syncSavedDeedMetaCache?.()).catch(() => {});
    }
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

const manifestHashesWriter = createDebouncedStorageWriter({
  key: MAFATIH_MANIFEST_HASHES_KEY,
  delayMs: 150,
  resetTimerOnSchedule: false,
  flushOnPageHide: true,
  onFlush: () => {
    if (state.manifestHashes && typeof state.manifestHashes === "object") {
      saveStoredManifestHashes(state.manifestHashes);
    }
  }
});

function flushManifestHashes() {
  manifestHashesWriter.flush();
}

function scheduleManifestHashesFlush() {
  manifestHashesWriter.schedule();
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
  const fetchOpts = buildConditionalFetchOpts(options);
  const staticRes = !fetchOpts && options && options.prefetchedResponsePromise
    ? await options.prefetchedResponsePromise
    : await fetch(indexUrl, fetchOpts);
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
    const res = !fetchOpts && options && options.prefetchedResponsePromise
      ? await options.prefetchedResponsePromise
      : (fetchOpts ? await fetch(url, fetchOpts) : await fetch(url));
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

function loadCatalogInBackground(catalogNeeds, prefetched = null) {
  const needs = normalizeCatalogNeeds(catalogNeeds);
  if (!needs.index && !needs.schedule && !needs.buckets) {
    return Promise.resolve(state.data || []);
  }
  const useHomeIndex = Boolean(needs.homeIndex);
  const catalogScope = useHomeIndex ? "home" : "full";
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
        ? loadCatalogIndex({ withMeta: true, homeIndex: useHomeIndex, prefetchedResponsePromise: prefetched?.indexPromise || null })
        : Promise.resolve({ notModified: true, data: state.data || [], etag: null, lastModified: null, dataMode: state.dataMode || "static" }),
      needsCalendarBundle
        ? loadCalendarSchedule({ withMeta: true, prefetchedResponsePromise: prefetched?.schedulePromise || null })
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

  state.dataPromise = fetchColdBundle()
    .then(fresh => {
      hydrateCatalogState(fresh);
      state.dataPromise = null;
      return state.data;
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
  resolveDeedByIdForUrl,
  readStoredManifestHashes,
  isManifestFileStale,
  rehydrateManifestHashesFromStorage,
  loadCatalogManifest,
  loadCatalogIndex,
  loadCatalogInBackground
};
