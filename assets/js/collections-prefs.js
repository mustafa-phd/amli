// Lazy/secondary ES module: collections-prefs
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  FAVORITES_TAG,
  READING_PROGRESS_KEY,
  RECENT_READS_KEY,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  RECENT_READS_MAX_ITEMS,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_LINE_HEIGHT_DEFAULT,
  READER_KEEP_AWAKE_DEFAULT,
  READER_AUTO_SCROLL_SPEEDS,
  isSafeObjectKey,
  toPlainObject,
  state,
  announceStatus,
  notifyBackupDataChanged
} from "./state.js";
import {
  clampReaderFontSize,
  computeAppFontSizePx,
  computeUiFontScale,
  normalizeReaderLineHeight,
  normalizeReaderAutoScrollSpeed,
  getReaderAutoScrollSpeedIndex,
  getReaderAutoScrollSpeedLabel,
  isWakeLockSupported,
  saveReaderPrefsToStorage,
  syncReciteDockUI,
  acquireReaderWakeLock,
  releaseReaderWakeLock,
  syncReaderSaveButton,
  hasArabicText
} from "./core-app.js";

function syncTypographyControlsUI() {
  const size = state.readerFontSize || READER_FONT_DEFAULT;
  const lh = state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT;
  const sepia = Boolean(state.readerSepia);
  const showTashkeel = state.readerShowTashkeel !== false;
  const keepAwake = typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT;
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed);

  const rDec = $("#readerFontDecBtn");
  const rInc = $("#readerFontIncBtn");
  const rRange = $("#readerFontRange");
  const rVal = $("#readerFontSizeVal");
  if (rDec) rDec.disabled = size <= READER_FONT_MIN;
  if (rInc) rInc.disabled = size >= READER_FONT_MAX;
  if (rRange) rRange.value = String(size);
  if (rVal) rVal.textContent = `${size}px`;

  const lhVal = $("#readerLineHeightVal");
  if (lhVal) lhVal.textContent = String(lh);
  $$("#readerLineHeightGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Math.abs(Number(btn.dataset.lh) - lh) < 0.01;
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  const sepiaToggle = $("#readerSepiaToggle");
  if (sepiaToggle) sepiaToggle.checked = sepia;
  const tashkeelToggle = $("#readerTashkeelToggle");
  if (tashkeelToggle) tashkeelToggle.checked = showTashkeel;
  const rv = $("#readerView");
  if (rv) {
    if (sepia) rv.setAttribute("data-reader-surface", "sepia");
    else rv.removeAttribute("data-reader-surface");
  }

  const speedVal = $("#readerAutoScrollSpeedVal");
  if (speedVal) speedVal.textContent = getReaderAutoScrollSpeedLabel(autoScrollSpeed);
  $$("#readerAutoScrollSpeedGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Number(btn.dataset.speed) === autoScrollSpeed;
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  const wakeSupported = isWakeLockSupported();
  const keepAwakeRow = $("#readerKeepAwakeRow");
  const keepAwakeToggle = $("#readerKeepAwakeToggle");
  if (keepAwakeRow) keepAwakeRow.hidden = !wakeSupported;
  if (keepAwakeToggle) {
    keepAwakeToggle.disabled = !wakeSupported;
    keepAwakeToggle.checked = keepAwake;
  }

  const sDec = $("#settingsFontDecBtn");
  const sInc = $("#settingsFontIncBtn");
  const sRange = $("#settingsFontRange");
  const sVal = $("#settingsFontSizeVal");
  if (sDec) sDec.disabled = size <= READER_FONT_MIN;
  if (sInc) sInc.disabled = size >= READER_FONT_MAX;
  if (sRange) sRange.value = String(size);
  if (sVal) sVal.textContent = `${size}px`;
  $$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
    const isMatch = Number(btn.dataset.fontSize) === size;
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  const sLhVal = $("#settingsLineHeightVal");
  if (sLhVal) sLhVal.textContent = String(lh);
  $$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Math.abs(Number(btn.dataset.lh) - lh) < 0.01;
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  const sSepia = $("#settingsSepiaToggle");
  if (sSepia) sSepia.checked = sepia;
  const sTashkeel = $("#settingsTashkeelToggle");
  if (sTashkeel) sTashkeel.checked = showTashkeel;
}

function applyReaderFontSize(size, persist = false) {
  const clamped = clampReaderFontSize(size);
  state.readerFontSize = clamped;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${clamped}px`);
    document.documentElement.style.setProperty("--app-font-size", `${computeAppFontSizePx(clamped)}px`);
    document.documentElement.style.setProperty("--ui-font-scale", String(computeUiFontScale(clamped)));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return clamped;
}

function applyReaderLineHeight(lh, persist = false) {
  const normalized = normalizeReaderLineHeight(lh);
  state.readerLineHeight = normalized;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-line-height", String(normalized));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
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

function applyReaderKeepAwake(enabled, persist = false) {
  state.readerKeepAwake = Boolean(enabled);
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (state.readerKeepAwake) {
    const rv = $("#readerView");
    if (rv && !rv.hidden) {
      acquireReaderWakeLock();
    }
  } else {
    releaseReaderWakeLock();
  }
  syncReciteDockUI();
  return state.readerKeepAwake;
}

function applyReaderAutoScrollSpeed(speed, persist = false) {
  const normalized = normalizeReaderAutoScrollSpeed(speed);
  state.readerAutoScrollSpeed = normalized;
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  syncReciteDockUI();
  return normalized;
}

function stepReaderAutoScrollSpeed(delta) {
  const curIdx = getReaderAutoScrollSpeedIndex(state.readerAutoScrollSpeed);
  const nextIdx = Math.max(0, Math.min(READER_AUTO_SCROLL_SPEEDS.length - 1, curIdx + delta));
  const next = applyReaderAutoScrollSpeed(READER_AUTO_SCROLL_SPEEDS[nextIdx], true);
  announceStatus(`سرعة التمرير التلقائي ${nextIdx + 1} من ${READER_AUTO_SCROLL_SPEEDS.length}`);
  return next;
}


function stepReaderFontSize(delta) {
  const next = applyReaderFontSize((state.readerFontSize || READER_FONT_DEFAULT) + delta, true);
  announceStatus(`حجم الخط ${next}`);
  return next;
}

function resolveCanonicalNumericId(itemId) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return null;
  if (typeof coreHooks.resolveCanonicalItem === "function") {
    const resolved = coreHooks.resolveCanonicalItem(num);
    if (resolved && Number.isInteger(Number(resolved.id)) && Number(resolved.id) > 0) {
      return Number(resolved.id);
    }
  }
  return num;
}

function normalizeBookmarksList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const v of raw) {
    const num = resolveCanonicalNumericId(v);
    if (num !== null && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

function normalizeCollectionsStore(raw, legacyBookmarks = []) {
  const fallbackFav = {
    id: DEFAULT_COLLECTION_ID,
    name: FAVORITES_TAG,
    isDefault: true,
    items: normalizeBookmarksList(legacyBookmarks)
  };
  if (!Array.isArray(raw) || !raw.length) {
    return [fallbackFav];
  }
  const seenIds = new Set();
  const out = [];
  let favCol = null;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
    const id = isDef ? DEFAULT_COLLECTION_ID : (typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `col-${out.length + 1}`);
    if (seenIds.has(id)) continue;
    const name = isDef
      ? FAVORITES_TAG
      : (typeof entry.name === "string" ? entry.name.trim().slice(0, 40) : "");
    if (!name) continue;
    seenIds.add(id);
    const col = {
      id,
      name,
      isDefault: isDef,
      items: normalizeBookmarksList(entry.items)
    };
    if (isDef) favCol = col;
    else out.push(col);
  }
  if (!favCol) {
    favCol = fallbackFav;
  } else if (legacyBookmarks.length) {
    favCol.items = normalizeBookmarksList([...favCol.items, ...legacyBookmarks]);
  }
  return [favCol, ...out];
}

let cachedCollectionsRaw;
let cachedBookmarksRaw;

function syncBookmarksFromCollections(persist = true) {
  const fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  state.bookmarks = fav ? [...fav.items] : [];
  if (persist) {
    try {
      const serialized = JSON.stringify(state.bookmarks);
      if (localStorage.getItem(BOOKMARKS_KEY) !== serialized) {
        localStorage.setItem(BOOKMARKS_KEY, serialized);
      }
      cachedBookmarksRaw = serialized;
    } catch {}
  }
}

function readCollectionsFromStorage() {
  let legacyBookmarks = [];
  let savedCollections = null;
  let hasStored = false;
  let rawBm;
  let rawCols;
  try {
    if (typeof localStorage !== "undefined") {
      rawBm = localStorage.getItem(BOOKMARKS_KEY);
      if (rawBm !== null) {
        hasStored = true;
        if (rawBm) legacyBookmarks = normalizeBookmarksList(JSON.parse(rawBm));
      }
    }
  } catch {
    legacyBookmarks = [];
  }
  try {
    if (typeof localStorage !== "undefined") {
      rawCols = localStorage.getItem(COLLECTIONS_KEY);
      if (rawCols !== null) {
        hasStored = true;
        if (rawCols) savedCollections = JSON.parse(rawCols);
      }
    }
  } catch {
    savedCollections = null;
  }
  if (typeof localStorage !== "undefined") {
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

function invalidateCollectedIdsCache() {
  collectedIdsCacheCols = null;
  collectedIdsCacheSig = "";
  collectedIdsCacheSet = null;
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
    const items = cols[i] && Array.isArray(cols[i].items) ? cols[i].items : null;
    if (!items) continue;
    for (let j = 0; j < items.length; j++) {
      const raw = Number(items[j]);
      if (Number.isInteger(raw)) set.add(raw);
      const canon = resolveCanonicalNumericId(items[j]);
      if (canon !== null) set.add(canon);
    }
  }
  collectedIdsCacheCols = cols;
  collectedIdsCacheSig = sig;
  collectedIdsCacheSet = set;
  return set;
}

function reloadCollectionsFromStorage({ force = false } = {}) {
  if (
    !force &&
    Array.isArray(state.collections) &&
    state.collections.length &&
    cachedCollectionsRaw !== undefined &&
    cachedBookmarksRaw !== undefined &&
    typeof localStorage !== "undefined"
  ) {
    try {
      const rawCols = localStorage.getItem(COLLECTIONS_KEY);
      const rawBm = localStorage.getItem(BOOKMARKS_KEY);
      if (rawCols === cachedCollectionsRaw && rawBm === cachedBookmarksRaw) {
        return state.collections;
      }
    } catch {}
  }
  const { hasStored, collections } = readCollectionsFromStorage();
  if (hasStored || force || !Array.isArray(state.collections) || !state.collections.length) {
    state.collections = collections;
    invalidateCollectedIdsCache();
    syncBookmarksFromCollections(false);
  }
  return state.collections;
}

function saveCollectionsStore() {
  invalidateCollectedIdsCache();
  syncBookmarksFromCollections(true);
  try {
    const serialized = JSON.stringify(state.collections);
    localStorage.setItem(COLLECTIONS_KEY, serialized);
    cachedCollectionsRaw = serialized;
  } catch {}
  notifyBackupDataChanged();
}

function getItemCollectionIds(itemId) {
  const rawNum = Number(itemId);
  const canonNum = resolveCanonicalNumericId(itemId);
  if (canonNum === null) return [];
  return (state.collections || [])
    .filter(c => c.items.includes(canonNum) || (Number.isInteger(rawNum) && rawNum !== canonNum && c.items.includes(rawNum)) || c.items.some(id => resolveCanonicalNumericId(id) === canonNum))
    .map(c => c.id);
}

function isItemInAnyCollection(itemId) {
  const set = getCollectedItemIdsSet();
  if (!set.size) return false;
  const rawNum = Number(itemId);
  if (Number.isInteger(rawNum) && set.has(rawNum)) return true;
  const canonNum = resolveCanonicalNumericId(itemId);
  return canonNum !== null && set.has(canonNum);
}

function createCollection(rawName) {
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  reloadCollectionsFromStorage();
  const exists = state.collections.some(c => c.name.trim() === name);
  if (exists) return { ok: false, reason: "duplicate" };
  const col = {
    id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    isDefault: false,
    items: []
  };
  state.collections.push(col);
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function renameCollection(colId, rawName) {
  reloadCollectionsFromStorage();
  const col = state.collections.find(c => c.id === colId);
  if (!col) return { ok: false, reason: "not_found" };
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "default" };
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  const exists = state.collections.some(c => c.id !== col.id && c.name.trim() === name);
  if (exists) return { ok: false, reason: "duplicate" };
  col.name = name;
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function deleteCollection(colId) {
  reloadCollectionsFromStorage();
  const idx = state.collections.findIndex(c => c.id === colId);
  if (idx === -1) return { ok: false, reason: "not_found" };
  const col = state.collections[idx];
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "default" };
  state.collections.splice(idx, 1);
  if (state.activeLibraryCollectionId === col.id) {
    state.activeLibraryCollectionId = "all";
  }
  saveCollectionsStore();
  markCollectionsViewsDirty();
  if (state.activeReader && state.activeReader.item) {
    syncReaderSaveButton(state.activeReader.item);
  }
  return { ok: true, collection: col };
}

function toggleItemInCollection(colId, itemId, options = {}) {
  reloadCollectionsFromStorage();
  const col = state.collections.find(c => c.id === colId);
  const num = resolveCanonicalNumericId(itemId);
  if (!col || num === null) return { ok: false, saved: false };
  const matchingIndices = [];
  for (let i = 0; i < col.items.length; i++) {
    if (resolveCanonicalNumericId(col.items[i]) === num) matchingIndices.push(i);
  }
  let saved;
  if (matchingIndices.length === 0) {
    col.items.push(num);
    saved = true;
  } else {
    for (let i = matchingIndices.length - 1; i >= 0; i--) {
      col.items.splice(matchingIndices[i], 1);
    }
    saved = false;
  }
  saveCollectionsStore();
  markCollectionsViewsDirty(options);
  if (state.activeReader && state.activeReader.item && resolveCanonicalNumericId(state.activeReader.item.id) === num) {
    syncReaderSaveButton(state.activeReader.item);
  }
  return { ok: true, saved, collection: col };
}

function setItemMembershipInCollections(colIds, itemId, present, options = {}) {
  const num = resolveCanonicalNumericId(itemId);
  if (!Array.isArray(colIds) || !colIds.length || num === null) {
    return { ok: false, changed: false, updatedCount: 0 };
  }
  reloadCollectionsFromStorage();
  const targetIdSet = new Set(colIds);
  const wantPresent = Boolean(present);
  let updatedCount = 0;
  for (let c = 0; c < state.collections.length; c++) {
    const col = state.collections[c];
    if (!col || !targetIdSet.has(col.id)) continue;
    const matchingIndices = [];
    for (let i = 0; i < col.items.length; i++) {
      if (resolveCanonicalNumericId(col.items[i]) === num) matchingIndices.push(i);
    }
    if (wantPresent) {
      if (matchingIndices.length === 0) {
        col.items.push(num);
        updatedCount++;
      }
    } else if (matchingIndices.length > 0) {
      for (let i = matchingIndices.length - 1; i >= 0; i--) {
        col.items.splice(matchingIndices[i], 1);
      }
      updatedCount++;
    }
  }
  if (updatedCount > 0) {
    saveCollectionsStore();
    markCollectionsViewsDirty(options);
    if (state.activeReader && state.activeReader.item && resolveCanonicalNumericId(state.activeReader.item.id) === num) {
      syncReaderSaveButton(state.activeReader.item);
    }
  }
  return { ok: true, changed: updatedCount > 0, updatedCount };
}

function markCollectionsViewsDirty(options = {}) {
  const deferLibraryRender = Boolean(options && options.deferLibraryRender);
  if (state.renderedTabs.calendar) {
    coreHooks.renderDayOccasions?.();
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
  if (!item || typeof item !== "object") return 0;
  const arabic = hasArabicText(item) ? item.arabic_text.trim() : "";
  const after = typeof item.after_ziyarah === "string" ? item.after_ziyarah.trim() : "";
  return arabic.length + after.length;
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

function readReadingProgressFromStorage() {
  try {
    if (typeof localStorage === "undefined") return {};
    const rawProg = localStorage.getItem(READING_PROGRESS_KEY);
    return rawProg ? pruneReadingProgressMap(JSON.parse(rawProg)) : {};
  } catch {
    return {};
  }
}

function readRecentReadsFromStorage() {
  try {
    if (typeof localStorage === "undefined") return [];
    const rawRec = localStorage.getItem(RECENT_READS_KEY);
    const parsedRec = rawRec ? JSON.parse(rawRec) : [];
    return Array.isArray(parsedRec)
      ? parsedRec.filter(r => r && Number.isInteger(Number(r.id)) && Number(r.id) > 0).slice(0, RECENT_READS_MAX_ITEMS)
      : [];
  } catch {
    return [];
  }
}

function saveReadingProgressStore() {
  state.readingProgress = pruneReadingProgressMap(state.readingProgress, READING_PROGRESS_MAX_ITEMS);
  try {
    localStorage.setItem(READING_PROGRESS_KEY, JSON.stringify(state.readingProgress));
  } catch {}
  notifyBackupDataChanged();
}

function recordReadingProgress(itemId, ratio, textLength, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  if (Number(textLength) <= READING_PROGRESS_MIN_CHARS) return false;
  const clamped = Math.max(0, Math.min(1, Number(ratio)));
  if (!Number.isFinite(clamped)) return false;
  state.readingProgress = readReadingProgressFromStorage();
  if (clamped < 0.02) {
    if (state.readingProgress[String(num)]) {
      delete state.readingProgress[String(num)];
      saveReadingProgressStore();
    }
    return false;
  }
  state.readingProgress[String(num)] = {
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

function recordRecentRead(itemId, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return;
  const latest = readRecentReadsFromStorage();
  const filtered = latest.filter(r => r && Number(r.id) !== num);
  filtered.unshift({ id: num, updatedAt: nowMs });
  state.recentReads = filtered.slice(0, RECENT_READS_MAX_ITEMS);
  try {
    localStorage.setItem(RECENT_READS_KEY, JSON.stringify(state.recentReads));
  } catch {}
  notifyBackupDataChanged();
  state.dirtyTabs.library = true;
}


function hydrateCollectionsAndReadingState() {
  state.collections = readCollectionsFromStorage().collections;
  syncBookmarksFromCollections(false);
  state.readingProgress = readReadingProgressFromStorage();
  state.recentReads = readRecentReadsFromStorage();
}

hydrateCollectionsAndReadingState();

Object.assign(lazyHooks, {
  syncTypographyControlsUI,
  reloadCollectionsFromStorage,
  readReadingProgressFromStorage,
  readRecentReadsFromStorage,
  isItemInAnyCollection
});

Object.assign(coreHooks, {
  syncTypographyControlsUI,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderTashkeel,
  applyReaderKeepAwake,
  applyReaderAutoScrollSpeed,
  stepReaderAutoScrollSpeed,
  stepReaderFontSize,
  normalizeBookmarksList,
  normalizeCollectionsStore,
  pruneReadingProgressMap,
  getItemReadingTextLength,
  isItemInAnyCollection,
  createCollection,
  toggleItemInCollection,
  setItemMembershipInCollections,
  recordReadingProgress,
  getSavedReadingProgress,
  recordRecentRead
});

export {
  syncTypographyControlsUI,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderTashkeel,
  applyReaderKeepAwake,
  applyReaderAutoScrollSpeed,
  stepReaderAutoScrollSpeed,
  stepReaderFontSize,
  normalizeBookmarksList,
  normalizeCollectionsStore,
  reloadCollectionsFromStorage,
  getItemCollectionIds,
  isItemInAnyCollection,
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  setItemMembershipInCollections,
  getItemReadingTextLength,
  pruneReadingProgressMap,
  readReadingProgressFromStorage,
  readRecentReadsFromStorage,
  recordReadingProgress,
  getSavedReadingProgress,
  recordRecentRead
};
