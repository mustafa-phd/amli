// Lazy ES module: cross-tab-sync
import { loadAlertPrefs, normalizeAlertPrefs } from "./alert-prefs.js";
import { $, state, coreHooks, lazyHooks, QADA_LEDGER_KEY, FIRED_ALERTS_KEY, invalidateStorageCacheKey, clearStorageCache, THEME_KEY, CONTRAST_KEY, WORSHIP_TOGGLES, hasResolvedLocation, hydrateSavedLocationState, loadTimerFilters, safeGetStorageItem, cancelRaf, clearTimer } from "./state.js";
import { isExcusedPauseActiveCached, getFreshCoreStations, runSafe, normalizeQadaLedger } from "./ui-helpers.js";
import { rehydrateReaderPrefsFromStorage } from "./shell-dom.js";
import { loadTasbihState } from "./tasbih-state.js";
import {
  SYNCED_STORAGE_KEY_DOMAINS,
  SYNCED_STORAGE_KEYS,
  ALL_SYNC_DOMAINS,
  observedStorageRaw,
  captureObservedStorageSnapshot,
  dayMatchCache,
  applyTheme,
  applyContrast,
  syncLocationUI,
  syncAlertPrefsUI,
  syncHijriDisplay,
  syncNotifBtn,
  syncReaderSaveButton,
  refreshQiblaLocationUI,
  renderTrackerTab,
  renderTasbihUI,
  getHijriDateKey,
  getIslamicDayContext,
  addHijriDays,
  computeAutoHijriDate,
  scheduleNextSunsetRollover,
  ensureSunsetEngineForHijri,
  hasActivePageConfig,
  rehydrateWorshipHistoryInPlace,
  rehydrateManifestHashesFromStorage,
  invalidateWorshipCache,
  readCalcSettings,
  readHijriOffset,
  renderWorshipTimes,
  refreshWorshipProgressUI,
  triggerBackgroundAlertSync,
  armGestureAudioUnlock
} from "./core-app.js";

const pendingSyncDomains = new Set();
let crossTabSyncRafId = null;
let crossTabSyncTimerId = null;
let lastSyncedExcusedSig = null;
let lastSyncedExcusedPauseActive = null;

function getCrossTabExcusedSignature() {
  const pause = (typeof state.excusedPauseActive === "boolean" ? state.excusedPauseActive : isExcusedPauseActiveCached()) ? "1" : "0";
  const excusedKeys = [];
  if (state.worshipHistory && typeof state.worshipHistory === "object") {
    for (const [k, v] of Object.entries(state.worshipHistory)) {
      if (v && v.excused === true) excusedKeys.push(k);
    }
    excusedKeys.sort();
  }
  return `${pause}|${excusedKeys.join(",")}`;
}

function rehydrateCrossTabDomain(domain, ctx) {
  const { isTimesPage, isTrackerPage, isLibraryPage, isCalendarPage, flags, syncCrossTabRollover } = ctx;
  switch (domain) {
    case "theme": {
      applyTheme(safeGetStorageItem(THEME_KEY) || "light", false);
      break;
    }
    case "contrast": {
      applyContrast(safeGetStorageItem(CONTRAST_KEY), false);
      break;
    }
    case "worshipHistory": {
      const prevExcused = Boolean(state.excusedPauseActive);
      const prevExcusedSig = getCrossTabExcusedSignature();
      rehydrateWorshipHistoryInPlace();
      const nextExcused = typeof state.excusedPauseActive === "boolean"
        ? state.excusedPauseActive
        : isExcusedPauseActiveCached();
      state.excusedPauseActive = nextExcused;
      const nextExcusedSig = getCrossTabExcusedSignature();
      if (nextExcused !== prevExcused || lastSyncedExcusedPauseActive === null || nextExcused !== lastSyncedExcusedPauseActive) {
        flags.needAlertPrefsUI = true;
      }
      lastSyncedExcusedPauseActive = nextExcused;
      if (nextExcusedSig !== prevExcusedSig || lastSyncedExcusedSig === null || nextExcusedSig !== lastSyncedExcusedSig) {
        flags.needAlertResync = true;
      }
      lastSyncedExcusedSig = nextExcusedSig;
      flags.needWorshipProgress = true;
      markCrossTabViews(ctx, { times: true, tracker: true, library: true, calendar: true });
      break;
    }
    case "qadaLedger": {
      if (typeof lazyHooks.loadQadaLedger === "function") {
        lazyHooks.loadQadaLedger();
      } else {
        try {
          const rawQada = safeGetStorageItem(QADA_LEDGER_KEY);
          state.qadaLedger = normalizeQadaLedger(rawQada ? JSON.parse(rawQada) : null);
        } catch {
          state.qadaLedger = normalizeQadaLedger(null);
        }
      }
      if (isTrackerPage) flags.needTrackerQada = true;
      else state.dirtyTabs.tracker = true;
      runSafe(() => coreHooks.syncSettingsQadaControls?.());
      break;
    }
    case "tasbih": {
      loadTasbihState();
      flags.needSettingsTasbih = true;
      const modalRoot = $("#tasbihModalRoot");
      if (isTrackerPage || (modalRoot && !modalRoot.hidden)) {
        flags.needTasbihUI = true;
      }
      break;
    }
    case "collections": {
      lazyHooks.reloadCollectionsFromStorage?.({ force: true });
      markCrossTabViews(ctx, { library: true, calendar: true });
      if (isCalendarPage) flags.needCalendarSearch = true;
      if (state.activeReader?.item) flags.needReaderSaveBtn = true;
      break;
    }
    case "readingProgress": {
      if (typeof lazyHooks.readReadingProgressFromStorage === "function") {
        state.readingProgress = lazyHooks.readReadingProgressFromStorage();
      }
      markCrossTabViews(ctx, { library: true });
      break;
    }
    case "readerPrefs": {
      rehydrateReaderPrefsFromStorage();
      break;
    }
    case "location":
    case "calcSettings": {
      if (domain === "location") {
        hydrateSavedLocationState();
        flags.needQiblaUI = true;
      }
      state.calcSettings = readCalcSettings();
      invalidateWorshipCache();
      lazyHooks.clearMonthlyTimetableCache?.();
      flags.needLocationUI = true;
      flags.needMonthlyTimetable = true;
      flags.needAlertResync = true;
      if (isTimesPage) flags.needWorshipTimes = true;
      if (isTrackerPage) flags.needTrackerTab = true;
      syncCrossTabRollover();
      break;
    }
    case "hijriOffset": {
      const now = new Date();
      state.hijriOffset = readHijriOffset();
      state.hijri = addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
      state.viewHijri = { ...state.hijri };
      state.selectedDay = { ...state.hijri };
      state.trackerSelectedDateKey = null;
      invalidateWorshipCache();
      dayMatchCache.clear();
      lazyHooks.clearMonthlyTimetableCache?.();
      flags.needMonthlyTimetable = true;
      flags.needAlertResync = true;
      flags.needActiveReaderRefresh = true;
      syncHijriDisplay();
      if (hasActivePageConfig()) scheduleNextSunsetRollover(now);
      if (isTimesPage) flags.needWorshipTimes = true;
      if (isTrackerPage) flags.needTrackerTab = true;
      if (isLibraryPage) flags.needLibraryTab = true;
      break;
    }
    case "alertPrefs": {
      state.alertPrefs = loadAlertPrefs({ persistMigration: false });
      flags.needAlertPrefsUI = true;
      flags.needAlertResync = true;
      break;
    }
    case "firedAlerts": {
      if (typeof lazyHooks.rehydrateFiredAlertsFromStorage === "function") {
        lazyHooks.rehydrateFiredAlertsFromStorage(new Date());
      } else {
        try {
          const rawFired = safeGetStorageItem(FIRED_ALERTS_KEY, { fresh: true });
          const parsed = rawFired ? JSON.parse(rawFired) : null;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            if (!state.firedToday || typeof state.firedToday !== "object") state.firedToday = {};
            for (const [k, v] of Object.entries(parsed)) {
              if (v) state.firedToday[k] = true;
            }
          }
        } catch {}
      }
      break;
    }
    case "timerFilters": {
      state.timerFilters = loadTimerFilters();
      flags.needMonthlyTimetable = true;
      flags.needAlertResync = true;
      if (isTimesPage) flags.needWorshipTimes = true;
      break;
    }
    case "worshipToggles": {
      WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
        const val = safeGetStorageItem(storageKey) === "1";
        state[stateKey] = val;
        const el = $(selector);
        if (el) el.checked = val;
      });
      invalidateWorshipCache();
      flags.needMonthlyTimetable = true;
      markCrossTabViews(ctx, { times: true, tracker: true });
      flags.needAlertResync = true;
      break;
    }
    case "manifestHashes": {
      rehydrateManifestHashesFromStorage();
      break;
    }
  }
}

function markCrossTabViews(ctx, { times = false, tracker = false, library = false, calendar = false } = {}) {
  const { isTimesPage, isTrackerPage, isLibraryPage, isCalendarPage, flags } = ctx;
  if (times && isTimesPage) flags.needWorshipTimes = true;
  if (tracker) {
    if (isTrackerPage) flags.needTrackerTab = true;
    else state.dirtyTabs.tracker = true;
  }
  if (library) {
    if (isLibraryPage) flags.needLibraryTab = true;
    else state.dirtyTabs.library = true;
  }
  if (calendar && !isCalendarPage) {
    state.dirtyTabs.calendar = true;
  }
}

function applyCrossTabUiRefresh(flags) {
  if (flags.needLocationUI) runSafe(syncLocationUI);
  if (flags.needQiblaUI) runSafe(refreshQiblaLocationUI);
  if (flags.needAlertPrefsUI) {
    runSafe(syncAlertPrefsUI);
    runSafe(syncNotifBtn);
    runSafe(armGestureAudioUnlock);
  }
  if (flags.needAlertResync || flags.needAlertPrefsUI) {
    runSafe(() => {
      const now = new Date();
      const prefs = normalizeAlertPrefs(state.alertPrefs);
      const scheduleAlert = typeof coreHooks.scheduleNextStationAlert === "function"
        ? coreHooks.scheduleNextStationAlert
        : (typeof lazyHooks.scheduleNextStationAlert === "function" ? lazyHooks.scheduleNextStationAlert : null);
      const stations = prefs.enabled === false ? [] : getFreshCoreStations(now);
      if (stations.length || prefs.enabled === false) {
        scheduleAlert?.(now, stations);
      } else {
        scheduleAlert?.(now, []);
        if (hasActivePageConfig()) {
          Promise.resolve().then(() => {
            if (hasActivePageConfig()) coreHooks.runForegroundAlertCycleFromState?.({ now, syncSw: false });
          });
        }
      }
      triggerBackgroundAlertSync({ now, force: true });
    });
  }
  if (flags.needMonthlyTimetable && state.activeModal?.isMonthlyTimetable) {
    runSafe(() => lazyHooks.renderMonthlyTimetableBody?.());
  }
  if (flags.needWorshipTimes) {
    runSafe(renderWorshipTimes);
  }
  if (flags.needWorshipProgress) {
    runSafe(refreshWorshipProgressUI);
  }
  if ((flags.needWorshipProgress || flags.needActiveReaderRefresh) && state.activeReader?.item) {
    runSafe(() => lazyHooks.refreshActiveReaderOnVisible?.({ dateObj: state.hijri }));
  }
  if (flags.needTrackerTab) {
    runSafe(renderTrackerTab);
  } else {
    if (flags.needTrackerQada) {
      runSafe(() => (typeof lazyHooks.renderTrackerQada === "function" ? lazyHooks.renderTrackerQada() : renderTrackerTab()));
    }
    if (flags.needTasbihUI) {
      runSafe(renderTasbihUI);
    }
  }
  if (flags.needSettingsTasbih) {
    runSafe(() => coreHooks.syncSettingsTasbihControls?.());
  }
  if (flags.needLibraryTab) runSafe(() => coreHooks.renderLibraryTab?.());
  if (flags.needCalendarSearch) {
    runSafe(() => {
      coreHooks.renderSearchCategories?.();
      if ($("#globalSearchGrid")) coreHooks.renderGlobalSearchResults?.({ announce: false });
    });
  }
  if (flags.needReaderSaveBtn && state.activeReader?.item) {
    runSafe(() => syncReaderSaveButton(state.activeReader.item));
  }
}

function flushCrossTabSyncDomains() {
  crossTabSyncRafId = cancelRaf(crossTabSyncRafId);
  crossTabSyncTimerId = clearTimer(crossTabSyncTimerId);
  if (!pendingSyncDomains.size) return [];
  const domains = Array.from(pendingSyncDomains);
  pendingSyncDomains.clear();

  const activePage = (typeof document !== "undefined" && document.body?.dataset?.page) || state.activeTab || "";
  const isTimesPage = activePage === "times" || state.renderedTabs.times;
  const isTrackerPage = activePage === "tracker" || state.renderedTabs.tracker;
  const isLibraryPage = activePage === "library" || state.renderedTabs.library;
  const isCalendarPage = activePage === "calendar" || state.renderedTabs.calendar;

  const flags = {};

  const syncCrossTabRollover = () => {
    const now = new Date();
    const prevHijriKey = state.hijri ? getHijriDateKey(state.hijri) : "";
    const prevViewKey = state.viewHijri ? getHijriDateKey(state.viewHijri) : "";
    const prevSelectedKey = state.selectedDay ? getHijriDateKey(state.selectedDay) : "";
    const nextHijri = getIslamicDayContext(now)?.hijriDate || addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
    const nextHijriKey = nextHijri ? getHijriDateKey(nextHijri) : "";
    if (nextHijriKey && nextHijriKey !== prevHijriKey) {
      state.hijri = { ...nextHijri };
      if (!prevViewKey || prevViewKey === prevHijriKey) {
        state.viewHijri = { ...nextHijri };
      }
      if (!prevSelectedKey || prevSelectedKey === prevHijriKey) {
        state.selectedDay = { ...nextHijri };
      }
      if (!state.trackerSelectedDateKey || state.trackerSelectedDateKey === prevHijriKey) {
        state.trackerSelectedDateKey = null;
      }
      dayMatchCache.clear();
      lazyHooks.clearMonthlyTimetableCache?.();
      flags.needMonthlyTimetable = true;
      flags.needActiveReaderRefresh = true;
      syncHijriDisplay();
      markCrossTabViews(ctx, { times: true, tracker: true, library: true, calendar: true });
    }
    if (hasResolvedLocation(state.location, state.coords) && typeof coreHooks.getSunsetBoundaries !== "function") {
      ensureSunsetEngineForHijri(now);
    }
    if (hasActivePageConfig()) scheduleNextSunsetRollover(now);
  };

  const ctx = { isTimesPage, isTrackerPage, isLibraryPage, isCalendarPage, flags, syncCrossTabRollover };
  for (const domain of domains) {
    runSafe(() => rehydrateCrossTabDomain(domain, ctx));
  }

  // Coalesced UI refresh pass (each active view renders at most once per animation frame)
  applyCrossTabUiRefresh(flags);
  return domains;
}

function scheduleCrossTabSyncFlush() {
  if (crossTabSyncRafId !== null || crossTabSyncTimerId !== null) return;
  const isHidden = typeof document !== "undefined" && Boolean(document.hidden);
  if (!isHidden && typeof requestAnimationFrame === "function") {
    crossTabSyncRafId = requestAnimationFrame(flushCrossTabSyncDomains);
    // Safety net for background/occluded windows where browsers throttle rAF
    crossTabSyncTimerId = setTimeout(flushCrossTabSyncDomains, 100);
  } else {
    crossTabSyncTimerId = setTimeout(flushCrossTabSyncDomains, 0);
  }
}

function handleCrossTabStorageEvent(event) {
  if (!event) return false;
  try {
    if (event.storageArea && typeof localStorage !== "undefined" && event.storageArea !== localStorage) {
      return false;
    }
  } catch {}
  if (event.key === null) {
    clearStorageCache();
    captureObservedStorageSnapshot();
    for (const domain of ALL_SYNC_DOMAINS) {
      pendingSyncDomains.add(domain);
    }
    scheduleCrossTabSyncFlush();
    return true;
  }
  invalidateStorageCacheKey(event.key);
  const domain = Object.hasOwn(SYNCED_STORAGE_KEY_DOMAINS, event.key)
    ? SYNCED_STORAGE_KEY_DOMAINS[event.key]
    : null;
  if (!domain) return false;
  observedStorageRaw.set(event.key, safeGetStorageItem(event.key));
  pendingSyncDomains.add(domain);
  scheduleCrossTabSyncFlush();
  return true;
}

function reconcileStorageChangesOnVisible(opts = null) {
  clearStorageCache();
  const changedDomains = new Set();
  for (const key of SYNCED_STORAGE_KEYS) {
    const prevRaw = observedStorageRaw.get(key) ?? null;
    const nextRaw = safeGetStorageItem(key, { fresh: true });
    if (nextRaw !== prevRaw) {
      observedStorageRaw.set(key, nextRaw);
      const domain = SYNCED_STORAGE_KEY_DOMAINS[key];
      if (domain) {
        pendingSyncDomains.add(domain);
        changedDomains.add(domain);
      }
    }
  }
  if (pendingSyncDomains.size > 0) {
    if (opts && opts.immediate) {
      flushCrossTabSyncDomains();
    } else {
      scheduleCrossTabSyncFlush();
    }
  }
  return Array.from(changedDomains);
}

Object.assign(lazyHooks, {
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
});

export {
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
};
