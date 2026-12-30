// Lazy/secondary ES module: collections-prefs
import { $, setTextIfChanged, coreHooks, lazyHooks, BOOKMARKS_KEY, COLLECTIONS_KEY, READING_PROGRESS_KEY, READING_PROGRESS_MIN_CHARS, READING_PROGRESS_MAX_ITEMS, DEFAULT_COLLECTION_ID, READER_FONT_MIN, READER_FONT_MAX, READER_FONT_DEFAULT, READER_LINE_HEIGHT_DEFAULT, safeGetStorageItem, safeSetStorageItem, readLocalStorageJson, writeLocalStorageJson, state, notifyBackupDataChanged, normalizePositiveIntIds, normalizeCollectionsList, getItemReadingTextLengthLight } from "./state.js";
import { $$, setAttrIfChanged, isSafeObjectKey, toPlainObject, stripArabicTashkeel, syncBoundStepperFocus, syncSavedDeedMetaCache } from "./ui-helpers.js";
import { clampReaderFontSize, computeUiFontScale, normalizeReaderLineHeight, saveReaderPrefsToStorage } from "./shell-dom.js";
import {
  syncReaderSaveButton,
  resolveCanonicalItem
} from "./core-app.js";

function syncSegmentedPressed(selector, isActive) {
  $$(selector).forEach(btn => setAttrIfChanged(btn, "aria-pressed", String(Boolean(isActive(btn)))));
}

function syncFontSizeControlsUI(size = state.readerFontSize || READER_FONT_DEFAULT) {
  const dec = $("#settingsFontDecBtn");
  const inc = $("#settingsFontIncBtn");
  const range = $("#settingsFontRange");
  const val = $("#settingsFontSizeVal");
  const controlsWrap = dec?.closest?.(".typo-size-controls") || inc?.closest?.(".typo-size-controls") || range?.closest?.(".typo-size-controls") || null;
  syncBoundStepperFocus(controlsWrap, {
    decBtn: dec,
    incBtn: inc,
    decDisabled: size <= READER_FONT_MIN,
    incDisabled: size >= READER_FONT_MAX,
    fallbackEl: range
  });
  const sizeStr = String(size);
  if (range && range.value !== sizeStr) range.value = sizeStr;
  setTextIfChanged(val, `${size}px`);
  syncSegmentedPressed("#settingsFontPresets .typo-seg-btn", btn => Number(btn.dataset.fontSize) === size);
}

function syncLineHeightControlsUI(lh = state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT) {
  setTextIfChanged($("#settingsLineHeightVal"), String(lh));
  syncSegmentedPressed("#settingsLineHeightGroup .typo-seg-btn", btn => Math.abs(Number(btn.dataset.lh) - lh) < 0.01);
}

function syncTypographyControlsUI() {
  const size = state.readerFontSize || READER_FONT_DEFAULT;
  const lh = state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT;
  const sepia = Boolean(state.readerSepia);
  const showTashkeel = state.readerShowTashkeel !== false;

  syncFontSizeControlsUI(size);
  syncLineHeightControlsUI(lh);

  const sepiaToggle = $("#settingsSepiaToggle");
  if (sepiaToggle) sepiaToggle.checked = sepia;
  const tashkeelToggle = $("#settingsTashkeelToggle");
  if (tashkeelToggle) tashkeelToggle.checked = showTashkeel;

  const rv = $("#readerView");
  const isAmlPage = Boolean(rv || (typeof document !== "undefined" && document.body?.dataset?.page === "aml"));
  if (typeof document !== "undefined" && document.documentElement) {
    if (isAmlPage && sepia) document.documentElement.setAttribute("data-reader-surface", "sepia");
    else document.documentElement.removeAttribute("data-reader-surface");
    if (isAmlPage) {
      const themeMeta = $("#themeMeta");
      if (themeMeta) {
        const dark = document.documentElement.getAttribute("data-theme") === "dark";
        themeMeta.content = dark ? (sepia ? "#211B14" : "#0F1512") : (sepia ? "#F6EFE0" : "#F5FBF8");
      }
    }
  }
  if (rv) {
    if (sepia) rv.setAttribute("data-reader-surface", "sepia");
    else rv.removeAttribute("data-reader-surface");
  }

  const preview = $(".settings-font-preview");
  if (preview) {
    if (sepia) preview.setAttribute("data-reader-surface", "sepia");
    else preview.removeAttribute("data-reader-surface");
    if (preview.dataset && preview.dataset.rawText == null) {
      preview.dataset.rawText = preview.textContent || "";
    }
    const rawPreview = preview.dataset?.rawText ?? (preview.textContent || "");
    preview.textContent = showTashkeel ? rawPreview : stripArabicTashkeel(rawPreview);
  }
}

function applyReaderFontSize(size, persist = false, options = null) {
  const clamped = clampReaderFontSize(size);
  const changed = state.readerFontSize !== clamped;
  state.readerFontSize = clamped;
  const docStyle = typeof document !== "undefined" ? document.documentElement?.style : null;
  if (docStyle) {
    const readerPx = `${clamped}px`;
    const uiScale = String(computeUiFontScale(clamped));
    if (changed || docStyle.getPropertyValue("--reader-font-size") !== readerPx) {
      docStyle.setProperty("--reader-font-size", readerPx);
    }
    if (changed || docStyle.getPropertyValue("--ui-font-scale") !== uiScale) {
      docStyle.setProperty("--ui-font-scale", uiScale);
    }
  }
  if (persist) saveReaderPrefsToStorage();
  if (options && options.lightUI) syncFontSizeControlsUI(clamped);
  else syncTypographyControlsUI();
  return clamped;
}

function applyReaderLineHeight(lh, persist = false, options = null) {
  const normalized = normalizeReaderLineHeight(lh);
  state.readerLineHeight = normalized;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-line-height", String(normalized));
  }
  if (persist) saveReaderPrefsToStorage();
  if (options && options.lightUI) syncLineHeightControlsUI(normalized);
  else syncTypographyControlsUI();
  return normalized;
}

function applyReaderSepia(enabled, persist = false) {
  state.readerSepia = Boolean(enabled);
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return state.readerSepia;
}

function applyReaderTashkeel(enabled, persist = false) {
  const next = enabled !== false;
  const changed = state.readerShowTashkeel !== next;
  state.readerShowTashkeel = next;
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (changed && typeof lazyHooks.refreshReaderTextDisplay === "function") {
    lazyHooks.refreshReaderTextDisplay();
  }
  return state.readerShowTashkeel;
}

function resolveCanonicalNumericId(itemId) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return null;
  const resolved = resolveCanonicalItem(num);
  if (resolved && Number.isInteger(Number(resolved.id)) && Number(resolved.id) > 0) {
    return Number(resolved.id);
  }
  return num;
}

function normalizeBookmarksList(raw) {
  return normalizePositiveIntIds(raw, resolveCanonicalNumericId);
}

function sanitizeCollectionName(rawName) {
  return typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
}

function normalizeCollectionsStore(raw, legacyBookmarks = []) {
  return normalizeCollectionsList(raw, legacyBookmarks, resolveCanonicalNumericId);
}

let cachedCollectionsRaw;
let cachedBookmarksRaw;

function syncBookmarksFromCollections(persist = true) {
  const fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  state.bookmarks = fav ? [...fav.items] : [];
  if (persist) {
    try {
      const serialized = JSON.stringify(state.bookmarks);
      if (safeGetStorageItem(BOOKMARKS_KEY) !== serialized) {
        if (!safeSetStorageItem(BOOKMARKS_KEY, serialized)) return;
      }
      cachedBookmarksRaw = serialized;
    } catch {}
  }
}

function readCollectionsFromStorage({ fresh = false } = {}) {
  let legacyBookmarks = [];
  let savedCollections = null;
  let hasStored = false;
  let rawBm;
  let rawCols;
  if (typeof localStorage !== "undefined") {
    rawBm = safeGetStorageItem(BOOKMARKS_KEY, { fresh });
    if (rawBm !== null) {
      hasStored = true;
      if (rawBm) {
        const parsedBm = readLocalStorageJson(BOOKMARKS_KEY, null);
        if (parsedBm !== null) legacyBookmarks = normalizeBookmarksList(parsedBm);
      }
    }
    rawCols = safeGetStorageItem(COLLECTIONS_KEY, { fresh });
    if (rawCols !== null) {
      hasStored = true;
      if (rawCols) {
        savedCollections = readLocalStorageJson(COLLECTIONS_KEY, null);
      }
    }
    cachedBookmarksRaw = rawBm;
    cachedCollectionsRaw = rawCols;
  }
  return {
    hasStored,
    collections: normalizeCollectionsStore(savedCollections, legacyBookmarks)
  };
}

let collectedIdsCacheCols = null;
let collectedIdsCacheSig = "";
let collectedIdsCacheSet = null;
const collectionIndexCache = new Map();

function invalidateCollectedIdsCache({ keepPerCollection = false } = {}) {
  collectedIdsCacheCols = null;
  collectedIdsCacheSig = "";
  collectedIdsCacheSet = null;
  if (!keepPerCollection) collectionIndexCache.clear();
}

function getCollectionItemIndex(col) {
  const items = col && Array.isArray(col.items) ? col.items : null;
  const len = items ? items.length : 0;
  const first = len ? items[0] : undefined;
  const last = len > 1 ? items[len - 1] : first;
  const cached = col ? collectionIndexCache.get(col) : null;
  if (cached && cached.itemsRef === items && cached.len === len && cached.first === first && cached.last === last) {
    return cached;
  }
  const rawSet = new Set();
  const canonSet = new Set();
  if (items) {
    for (let j = 0; j < len; j++) {
      const raw = Number(items[j]);
      if (Number.isInteger(raw)) rawSet.add(raw);
      const canon = resolveCanonicalNumericId(items[j]);
      if (canon !== null) canonSet.add(canon);
    }
  }
  const entry = { itemsRef: items, len, first, last, rawSet, canonSet };
  if (col) collectionIndexCache.set(col, entry);
  return entry;
}

function syncCollectionIndexMeta(entry, items) {
  const len = items.length;
  entry.itemsRef = items;
  entry.len = len;
  entry.first = len ? items[0] : undefined;
  entry.last = len > 1 ? items[len - 1] : entry.first;
}

function updateCollectionIndexOnAdd(col, num) {
  const entry = collectionIndexCache.get(col);
  if (!entry) return;
  entry.rawSet.add(num);
  entry.canonSet.add(num);
  syncCollectionIndexMeta(entry, col.items);
}

function updateCollectionIndexOnRemove(col, removedRawIds, canonNum) {
  const entry = collectionIndexCache.get(col);
  if (!entry) return;
  entry.canonSet.delete(canonNum);
  for (let i = 0; i < removedRawIds.length; i++) {
    entry.rawSet.delete(removedRawIds[i]);
  }
  syncCollectionIndexMeta(entry, col.items);
}

function isCanonIdInOtherCollections(canonNum, excludedCol = null) {
  const cols = Array.isArray(state.collections) ? state.collections : [];
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    if (!col || col === excludedCol) continue;
    if (getCollectionItemIndex(col).canonSet.has(canonNum)) return true;
  }
  return false;
}

function getCollectedItemIdsSet() {
  const cols = Array.isArray(state.collections) ? state.collections : [];
  let sig = String(cols.length);
  for (let i = 0; i < cols.length; i++) {
    const items = cols[i] && Array.isArray(cols[i].items) ? cols[i].items : null;
    const n = items ? items.length : 0;
    sig += `|${n}:${n ? items[0] : ""}:${n > 1 ? items[n - 1] : ""}`;
  }
  if (collectedIdsCacheSet && collectedIdsCacheCols === cols && collectedIdsCacheSig === sig) {
    return collectedIdsCacheSet;
  }
  const set = new Set();
  for (let i = 0; i < cols.length; i++) {
    const idx = getCollectionItemIndex(cols[i]);
    for (const id of idx.rawSet) set.add(id);
    for (const id of idx.canonSet) set.add(id);
  }
  collectedIdsCacheCols = cols;
  collectedIdsCacheSig = sig;
  collectedIdsCacheSet = set;
  return set;
}

function reloadCollectionsFromStorage({ force = false, fresh = false } = {}) {
  if (
    !force &&
    Array.isArray(state.collections) &&
    state.collections.length &&
    cachedCollectionsRaw !== undefined &&
    cachedBookmarksRaw !== undefined &&
    typeof localStorage !== "undefined"
  ) {
    const rawCols = safeGetStorageItem(COLLECTIONS_KEY, { fresh });
    const rawBm = safeGetStorageItem(BOOKMARKS_KEY, { fresh });
    if (rawCols === cachedCollectionsRaw && rawBm === cachedBookmarksRaw) {
      return state.collections;
    }
  }
  const { hasStored, collections } = readCollectionsFromStorage({ fresh });
  if (hasStored || force || !Array.isArray(state.collections) || !state.collections.length) {
    state.collections = collections;
    invalidateCollectedIdsCache();
    syncBookmarksFromCollections(false);
  }
  return state.collections;
}

function saveCollectionsStore(metaOpts = null) {
  invalidateCollectedIdsCache({ keepPerCollection: Boolean(metaOpts && metaOpts.keepPerCollection) });
  syncBookmarksFromCollections(true);
  try {
    const serialized = JSON.stringify(state.collections);
    if (safeSetStorageItem(COLLECTIONS_KEY, serialized)) {
      cachedCollectionsRaw = serialized;
    }
  } catch {}
  if (!metaOpts || !metaOpts.skipMetaSync) {
    syncSavedDeedMetaCache(metaOpts ? { changedIds: metaOpts.changedIds || null, removedIds: metaOpts.removedIds || null, defer: metaOpts.defer !== false } : { defer: true });
  }
  notifyBackupDataChanged();
}

function getItemCollectionIds(itemId) {
  const rawNum = Number(itemId);
  const canonNum = resolveCanonicalNumericId(itemId);
  if (canonNum === null) return [];
  const cols = state.collections || [];
  const result = [];
  const hasDistinctRaw = Number.isInteger(rawNum) && rawNum !== canonNum;
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    if (!col) continue;
    const idx = getCollectionItemIndex(col);
    if (idx.canonSet.has(canonNum) || (hasDistinctRaw && idx.rawSet.has(rawNum))) {
      result.push(col.id);
    }
  }
  return result;
}

function isItemInAnyCollection(itemId) {
  const set = getCollectedItemIdsSet();
  if (!set.size) return false;
  const rawNum = Number(itemId);
  if (Number.isInteger(rawNum) && set.has(rawNum)) return true;
  const canonNum = resolveCanonicalNumericId(itemId);
  return canonNum !== null && set.has(canonNum);
}

function hasCustomCollections() {
  reloadCollectionsFromStorage();
  return (state.collections || []).some(c => c && !c.isDefault && c.id !== DEFAULT_COLLECTION_ID);
}

function createCollection(rawName) {
  const name = sanitizeCollectionName(rawName);
  if (!name) return { ok: false, reason: "empty" };
  reloadCollectionsFromStorage({ fresh: true });
  if (state.collections.some(c => c.name.trim() === name)) return { ok: false, reason: "duplicate" };
  const col = {
    id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    isDefault: false,
    items: []
  };
  state.collections.push(col);
  saveCollectionsStore({ skipMetaSync: true, keepPerCollection: true });
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function renameCollection(colId, rawName) {
  reloadCollectionsFromStorage({ fresh: true });
  const col = state.collections.find(c => c.id === colId);
  if (!col) return { ok: false, reason: "not_found" };
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "default" };
  const name = sanitizeCollectionName(rawName);
  if (!name) return { ok: false, reason: "empty" };
  if (state.collections.some(c => c.id !== col.id && c.name.trim() === name)) return { ok: false, reason: "duplicate" };
  col.name = name;
  saveCollectionsStore({ skipMetaSync: true, keepPerCollection: true });
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function deleteCollection(colId) {
  reloadCollectionsFromStorage({ fresh: true });
  const idx = state.collections.findIndex(c => c.id === colId);
  if (idx === -1) return { ok: false, reason: "not_found" };
  const col = state.collections[idx];
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "default" };
  const removedCanonIds = Array.from(getCollectionItemIndex(col).canonSet);
  state.collections.splice(idx, 1);
  collectionIndexCache.delete(col);
  if (state.activeLibraryCollectionId === col.id) {
    state.activeLibraryCollectionId = "all";
  }
  const orphanedIds = removedCanonIds.filter(id => !isCanonIdInOtherCollections(id));
  saveCollectionsStore(orphanedIds.length ? { removedIds: orphanedIds, defer: true, keepPerCollection: true } : { skipMetaSync: true, keepPerCollection: true });
  markCollectionsViewsDirty();
  if (state.activeReader && state.activeReader.item) {
    syncReaderSaveButton(state.activeReader.item);
  }
  return { ok: true, collection: col };
}

function findCanonicalItemIndices(items, canonNum, col = null) {
  if (col && !getCollectionItemIndex(col).canonSet.has(canonNum)) {
    return [];
  }
  const matchingIndices = [];
  for (let i = 0; i < items.length; i++) {
    if (resolveCanonicalNumericId(items[i]) === canonNum) matchingIndices.push(i);
  }
  return matchingIndices;
}

function syncActiveReaderSaveIfMatching(canonNum) {
  if (state.activeReader?.item && resolveCanonicalNumericId(state.activeReader.item.id) === canonNum) {
    syncReaderSaveButton(state.activeReader.item);
  }
}

function removeSortedIndices(arr, indices) {
  const removed = [];
  for (let i = indices.length - 1; i >= 0; i--) {
    const val = Number(arr[indices[i]]);
    if (Number.isInteger(val)) removed.push(val);
    arr.splice(indices[i], 1);
  }
  return removed;
}

function toggleItemInCollection(colId, itemId, options = {}) {
  reloadCollectionsFromStorage({ fresh: true });
  const col = state.collections.find(c => c.id === colId);
  const num = resolveCanonicalNumericId(itemId);
  if (!col || num === null) return { ok: false, saved: false };
  const matchingIndices = findCanonicalItemIndices(col.items, num, col);
  let saved;
  let metaOpts;
  if (matchingIndices.length === 0) {
    col.items.push(num);
    updateCollectionIndexOnAdd(col, num);
    saved = true;
    metaOpts = { changedIds: [num], defer: true, keepPerCollection: true };
  } else {
    const removedRaw = removeSortedIndices(col.items, matchingIndices);
    updateCollectionIndexOnRemove(col, removedRaw, num);
    saved = false;
    metaOpts = isCanonIdInOtherCollections(num, col)
      ? { skipMetaSync: true, keepPerCollection: true }
      : { removedIds: [num], defer: true, keepPerCollection: true };
  }
  saveCollectionsStore(metaOpts);
  markCollectionsViewsDirty(options);
  syncActiveReaderSaveIfMatching(num);
  return { ok: true, saved, collection: col };
}

function setItemMembershipInCollections(colIds, itemId, present, options = {}) {
  const num = resolveCanonicalNumericId(itemId);
  if (!Array.isArray(colIds) || !colIds.length || num === null) {
    return { ok: false, changed: false, updatedCount: 0 };
  }
  reloadCollectionsFromStorage({ fresh: true });
  const targetIdSet = new Set(colIds);
  const wantPresent = Boolean(present);
  let updatedCount = 0;
  for (let c = 0; c < state.collections.length; c++) {
    const col = state.collections[c];
    if (!col || !targetIdSet.has(col.id)) continue;
    const matchingIndices = findCanonicalItemIndices(col.items, num, col);
    if (wantPresent) {
      if (matchingIndices.length === 0) {
        col.items.push(num);
        updateCollectionIndexOnAdd(col, num);
        updatedCount++;
      }
    } else if (matchingIndices.length > 0) {
      const removedRaw = removeSortedIndices(col.items, matchingIndices);
      updateCollectionIndexOnRemove(col, removedRaw, num);
      updatedCount++;
    }
  }
  if (updatedCount > 0) {
    const metaOpts = wantPresent
      ? { changedIds: [num], defer: true, keepPerCollection: true }
      : (isCanonIdInOtherCollections(num)
          ? { skipMetaSync: true, keepPerCollection: true }
          : { removedIds: [num], defer: true, keepPerCollection: true });
    saveCollectionsStore(metaOpts);
    markCollectionsViewsDirty(options);
    syncActiveReaderSaveIfMatching(num);
  }
  return { ok: true, changed: updatedCount > 0, updatedCount };
}

function markCollectionsViewsDirty(options = {}) {
  const deferLibraryRender = Boolean(options && options.deferLibraryRender);
  if (state.renderedTabs.calendar) {
    if (typeof coreHooks.renderSearchCategories === "function") coreHooks.renderSearchCategories();
    if ($("#globalSearchGrid") && typeof coreHooks.renderGlobalSearchResults === "function") {
      coreHooks.renderGlobalSearchResults({ announce: false });
    }
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.renderedTabs.library && !deferLibraryRender) {
    coreHooks.renderLibraryTab?.();
  } else {
    state.dirtyTabs.library = true;
  }
}

/* Reading Progress (mafatih_reading_progress) & Recent Reads */
function getItemReadingTextLength(item) {
  return getItemReadingTextLengthLight(item);
}

function pruneReadingProgressMap(map, maxItems = READING_PROGRESS_MAX_ITEMS) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return {};
  const entries = [];
  for (const [k, v] of Object.entries(map)) {
    if (!isSafeObjectKey(k)) continue;
    const id = Number(k);
    if (!Number.isInteger(id) || id <= 0 || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const ratio = Number(v.ratio);
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) continue;
    const updatedAt = Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    entries.push([String(id), { ratio: Math.round(ratio * 1000) / 1000, updatedAt }]);
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const pruned = Object.create(null);
  for (const [k, v] of entries.slice(0, maxItems)) {
    if (!isSafeObjectKey(k)) continue;
    pruned[k] = v;
  }
  return toPlainObject(pruned);
}

function readReadingProgressFromStorage({ fresh = false } = {}) {
  const parsed = readLocalStorageJson(READING_PROGRESS_KEY, null, { fresh });
  return parsed ? pruneReadingProgressMap(parsed) : {};
}

function saveReadingProgressStore() {
  state.readingProgress = pruneReadingProgressMap(state.readingProgress, READING_PROGRESS_MAX_ITEMS);
  writeLocalStorageJson(READING_PROGRESS_KEY, state.readingProgress);
  notifyBackupDataChanged();
}

function recordReadingProgress(itemId, ratio, textLength, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  if (Number(textLength) <= READING_PROGRESS_MIN_CHARS) return false;
  const clamped = Math.max(0, Math.min(1, Number(ratio)));
  if (!Number.isFinite(clamped)) return false;
  state.readingProgress = readReadingProgressFromStorage({ fresh: true });
  const key = String(num);
  if (clamped < 0.02) {
    if (state.readingProgress[key]) {
      delete state.readingProgress[key];
      saveReadingProgressStore();
    }
    return false;
  }
  state.readingProgress[key] = {
    ratio: Math.round(clamped * 1000) / 1000,
    updatedAt: nowMs
  };
  saveReadingProgressStore();
  state.dirtyTabs.library = true;
  return true;
}

function getSavedReadingProgress(itemId) {
  const rec = state.readingProgress && state.readingProgress[String(itemId)];
  if (!rec || typeof rec !== "object") return null;
  const ratio = Number(rec.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.03 || ratio >= 0.98) return null;
  return rec;
}

function hydrateCollectionsAndReadingState() {
  state.collections = readCollectionsFromStorage().collections;
  syncBookmarksFromCollections(false);
  state.readingProgress = readReadingProgressFromStorage();
}

hydrateCollectionsAndReadingState();

Object.assign(lazyHooks, {
  syncTypographyControlsUI,
  reloadCollectionsFromStorage,
  readReadingProgressFromStorage
});

Object.assign(coreHooks, {
  normalizeBookmarksList,
  normalizeCollectionsStore,
  pruneReadingProgressMap,
  getItemReadingTextLength,
  isItemInAnyCollection,
  hasCustomCollections,
  createCollection,
  toggleItemInCollection,
  recordReadingProgress,
  getSavedReadingProgress
});

export {
  syncFontSizeControlsUI,
  syncLineHeightControlsUI,
  syncTypographyControlsUI,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderTashkeel,
  reloadCollectionsFromStorage,
  getItemCollectionIds,
  isItemInAnyCollection,
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  setItemMembershipInCollections
};
