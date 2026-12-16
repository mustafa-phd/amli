// Lazy ES module: cross-tab-sync
import {
  $,
  state,
  coreHooks,
  lazyHooks,
  QADA_LEDGER_KEY,
  THEME_KEY,
  CONTRAST_KEY,
  WORSHIP_TOGGLES,
  normalizeQadaLedger,
  hydrateSavedLocationState,
  loadAlertPrefs,
  normalizeAlertPrefs,
  loadTasbihState,
  loadTimerFilters
} from "./state.js";
import {
  SYNCED_STORAGE_KEY_DOMAINS,
  SYNCED_STORAGE_KEYS,
  ALL_SYNC_DOMAINS,
  observedStorageRaw,
  safeGetStorageItem,
  captureObservedStorageSnapshot,
  rehydrateReaderPrefsFromStorage,
  dayMatchCache,
  applyTheme,
  applyContrast,
  syncLocationUI,
  syncHijriDisplay,
  syncNotifBtn,
  syncReaderSaveButton,
  refreshQiblaLocationUI,
  refreshCalendarTools,
  renderTrackerTab,
  renderTasbihUI,
  getHijriDateKey,
  getIslamicDayContext,
  addHijriDays,
  computeAutoHijriDate,
  scheduleNextSunsetRollover,
  hasActivePageConfig,
  rehydrateWorshipHistoryInPlace,
  rehydrateManifestHashesFromStorage,
  invalidateWorshipCache,
  readCalcSettings,
  readHijriOffset,
  renderWorshipTimes,
  refreshWorshipProgressUI,
  triggerBackgroundAlertSync
} from "./core-app.js";

const pendingSyncDomains = new Set();
let crossTabSyncRafId = null;
let crossTabSyncTimerId = null;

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
      rehydrateWorshipHistoryInPlace();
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
      try { coreHooks.syncSettingsQadaControls?.(); } catch {}
      break;
    }
    case "tasbih": {
      loadTasbihState();
      const modalRoot = $("#tasbihModalRoot");
      if (isTrackerPage || (modalRoot && !modalRoot.hidden)) {
        flags.needTasbihUI = true;
      }
      break;
    }
    case "collections": {
      lazyHooks.reloadCollectionsFromStorage?.({ force: true });
      if (isLibraryPage) flags.needLibraryTab = true;
      else state.dirtyTabs.library = true;
      if (isCalendarPage) flags.needDayOccasions = true;
      else state.dirtyTabs.calendar = true;
      if (state.activeReader && state.activeReader.item) flags.needReaderSaveBtn = true;
      break;
    }
    case "readingProgress": {
      if (typeof lazyHooks.readReadingProgressFromStorage === "function") {
        state.readingProgress = lazyHooks.readReadingProgressFromStorage();
      }
      if (isLibraryPage) flags.needLibraryTab = true;
      else state.dirtyTabs.library = true;
      break;
    }
    case "recentReads": {
      if (typeof lazyHooks.readRecentReadsFromStorage === "function") {
        state.recentReads = lazyHooks.readRecentReadsFromStorage();
      }
      if (isLibraryPage) flags.needLibraryTab = true;
      else state.dirtyTabs.library = true;
      break;
    }
    case "readerPrefs": {
      rehydrateReaderPrefsFromStorage();
      break;
    }
    case "location": {
      hydrateSavedLocationState();
      invalidateWorshipCache();
      lazyHooks.clearMonthlyTimetableCache?.();
      flags.needLocationUI = true;
      flags.needQiblaUI = true;
      flags.needMonthlyTimetable = true;
      if (isTimesPage) flags.needWorshipTimes = true;
      if (isTrackerPage) flags.needTrackerTab = true;
      if (isCalendarPage) {
        flags.needCalendar = true;
        flags.needDayOccasions = true;
        flags.needCalendarTools = true;
      }
      syncCrossTabRollover();
      break;
    }
    case "calcSettings": {
      state.calcSettings = readCalcSettings();
      invalidateWorshipCache();
      lazyHooks.clearMonthlyTimetableCache?.();
      flags.needLocationUI = true;
      flags.needMonthlyTimetable = true;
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
      syncHijriDisplay();
      if (hasActivePageConfig()) scheduleNextSunsetRollover(now);
      if (isTimesPage) flags.needWorshipTimes = true;
      if (isTrackerPage) flags.needTrackerTab = true;
      if (isLibraryPage) flags.needLibraryTab = true;
      if (isCalendarPage) {
        flags.needCalendar = true;
        flags.needDayOccasions = true;
        flags.needCalendarTools = true;
      }
      break;
    }
    case "alertPrefs": {
      state.alertPrefs = loadAlertPrefs();
      flags.needAlertPrefsUI = true;
      break;
    }
    case "timerFilters": {
      state.timerFilters = loadTimerFilters();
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
      if (isTimesPage) flags.needWorshipTimes = true;
      break;
    }
    case "manifestHashes": {
      rehydrateManifestHashesFromStorage();
      break;
    }
  }
}

function markCrossTabViews(ctx, { times = false, tracker = false, library = false, calendar = false, calendarTools = false } = {}) {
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
  if (calendar) {
    if (isCalendarPage) {
      flags.needCalendar = true;
      flags.needDayOccasions = true;
      if (calendarTools) flags.needCalendarTools = true;
    } else {
      state.dirtyTabs.calendar = true;
    }
  }
}

function applyCrossTabUiRefresh(flags, domains) {
  if (flags.needLocationUI) {
    try { syncLocationUI(); } catch {}
  }
  if (flags.needQiblaUI) {
    try { refreshQiblaLocationUI(); } catch {}
  }
  if (flags.needAlertPrefsUI) {
    try { if (typeof coreHooks.syncAlertPrefsUI === "function") coreHooks.syncAlertPrefsUI(); } catch {}
    try { syncNotifBtn(); } catch {}
    try {
      const now = new Date();
      const prefs = normalizeAlertPrefs(state.alertPrefs);
      const scheduleAlert = typeof coreHooks.scheduleNextStationAlert === "function"
        ? coreHooks.scheduleNextStationAlert
        : (typeof lazyHooks.scheduleNextStationAlert === "function" ? lazyHooks.scheduleNextStationAlert : null);
      if (scheduleAlert) {
        let coreStations = [];
        if (prefs.enabled !== false) {
          const cacheFresh = typeof coreHooks.isWorshipCacheValid === "function"
            ? coreHooks.isWorshipCacheValid(now)
            : false;
          let stations = cacheFresh ? (state.stations || []) : [];
          if (!stations.length && typeof coreHooks.buildWorshipStations === "function") {
            stations = coreHooks.buildWorshipStations(now) || [];
          }
          if (!stations.length && typeof coreHooks.isWorshipCacheValid !== "function") {
            stations = state.stations || [];
          }
          coreStations = stations.filter(s => s && s.isCore);
        }
        scheduleAlert(now, coreStations);
      }
      triggerBackgroundAlertSync({ now, force: true });
    } catch {}
  }
  if (flags.needMonthlyTimetable && state.activeModal?.isMonthlyTimetable) {
    try { lazyHooks.renderMonthlyTimetableBody?.(); } catch {}
  }
  if (flags.needWorshipTimes) {
    try { renderWorshipTimes(); } catch {}
  } else if (flags.needWorshipProgress) {
    try { refreshWorshipProgressUI(); } catch {}
  }
  if (flags.needTrackerTab) {
    try { renderTrackerTab(); } catch {}
  } else {
    if (flags.needTrackerQada) {
      try {
        if (typeof lazyHooks.renderTrackerQada === "function") lazyHooks.renderTrackerQada();
        else renderTrackerTab();
      } catch {}
    }
    if (flags.needTasbihUI) {
      try { renderTasbihUI(); coreHooks.syncSettingsTasbihControls?.(); } catch {}
    }
  }
  if (flags.needLibraryTab) {
    try { coreHooks.renderLibraryTab?.(); } catch {}
  }
  if (flags.needCalendar) {
    try { coreHooks.renderCalendar?.(); } catch {}
  }
  if (flags.needDayOccasions) {
    try { coreHooks.renderDayOccasions?.(); } catch {}
    try {
      if (domains.includes("collections")) {
        coreHooks.renderSearchCategories?.();
        if ($("#globalSearchGrid")) coreHooks.renderGlobalSearchResults?.({ announce: false });
      }
    } catch {}
  }
  if (flags.needCalendarTools) {
    try { refreshCalendarTools(); } catch {}
  }
  if (flags.needReaderSaveBtn && state.activeReader && state.activeReader.item) {
    try { syncReaderSaveButton(state.activeReader.item); } catch {}
  }
}

function flushCrossTabSyncDomains() {
  if (crossTabSyncRafId !== null) {
    if (typeof cancelAnimationFrame === "function") {
      try { cancelAnimationFrame(crossTabSyncRafId); } catch {}
    }
    crossTabSyncRafId = null;
  }
  if (crossTabSyncTimerId !== null) {
    clearTimeout(crossTabSyncTimerId);
    crossTabSyncTimerId = null;
  }
  if (!pendingSyncDomains.size) return [];
  const domains = Array.from(pendingSyncDomains);
  pendingSyncDomains.clear();

  const activePage = (typeof document !== "undefined" && document.body?.dataset?.page) || state.activeTab || "";
  const isTimesPage = activePage === "times" || state.renderedTabs.times;
  const isTrackerPage = activePage === "tracker" || state.renderedTabs.tracker;
  const isLibraryPage = activePage === "library" || state.renderedTabs.library;
  const isCalendarPage = activePage === "calendar" || state.renderedTabs.calendar;

  const flags = {
    needWorshipTimes: false,
    needWorshipProgress: false,
    needTrackerTab: false,
    needTrackerQada: false,
    needTasbihUI: false,
    needLibraryTab: false,
    needCalendar: false,
    needDayOccasions: false,
    needCalendarTools: false,
    needLocationUI: false,
    needQiblaUI: false,
    needAlertPrefsUI: false,
    needMonthlyTimetable: false,
    needReaderSaveBtn: false
  };

  const syncCrossTabRollover = () => {
    const now = new Date();
    const prevHijriKey = state.hijri ? getHijriDateKey(state.hijri) : "";
    const prevViewKey = state.viewHijri ? getHijriDateKey(state.viewHijri) : "";
    const prevSelectedKey = state.selectedDay ? getHijriDateKey(state.selectedDay) : "";
    const dayCtx = getIslamicDayContext(now);
    const nextHijri = (dayCtx && dayCtx.hijriDate)
      ? dayCtx.hijriDate
      : addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
    const nextHijriKey = nextHijri ? getHijriDateKey(nextHijri) : "";
    if (nextHijri && nextHijriKey && nextHijriKey !== prevHijriKey) {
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
      syncHijriDisplay();
      markCrossTabViews(ctx, { times: true, tracker: true, library: true, calendar: true, calendarTools: true });
    }
    if (hasActivePageConfig()) scheduleNextSunsetRollover(now);
  };

  const ctx = { isTimesPage, isTrackerPage, isLibraryPage, isCalendarPage, flags, syncCrossTabRollover };
  for (const domain of domains) {
    try {
      rehydrateCrossTabDomain(domain, ctx);
    } catch {}
  }

  // Coalesced UI refresh pass (each active view renders at most once per animation frame)
  applyCrossTabUiRefresh(flags, domains);
  return domains;
}

function scheduleCrossTabSyncFlush() {
  if (crossTabSyncRafId !== null || crossTabSyncTimerId !== null) return;
  const run = () => {
    flushCrossTabSyncDomains();
  };
  const isHidden = typeof document !== "undefined" && Boolean(document.hidden);
  if (!isHidden && typeof requestAnimationFrame === "function") {
    crossTabSyncRafId = requestAnimationFrame(run);
    // Safety net for background/occluded windows where browsers throttle rAF
    crossTabSyncTimerId = setTimeout(run, 100);
  } else {
    crossTabSyncTimerId = setTimeout(run, 0);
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
    captureObservedStorageSnapshot();
    for (const domain of ALL_SYNC_DOMAINS) {
      pendingSyncDomains.add(domain);
    }
    scheduleCrossTabSyncFlush();
    return true;
  }
  const domain = Object.hasOwn(SYNCED_STORAGE_KEY_DOMAINS, event.key)
    ? SYNCED_STORAGE_KEY_DOMAINS[event.key]
    : null;
  if (!domain) return false;
  observedStorageRaw.set(event.key, safeGetStorageItem(event.key));
  pendingSyncDomains.add(domain);
  scheduleCrossTabSyncFlush();
  return true;
}

function reconcileStorageChangesOnVisible() {
  const changedDomains = [];
  for (const key of SYNCED_STORAGE_KEYS) {
    const prevRaw = observedStorageRaw.has(key) ? observedStorageRaw.get(key) : null;
    const nextRaw = safeGetStorageItem(key);
    if (nextRaw !== prevRaw) {
      observedStorageRaw.set(key, nextRaw);
      const domain = SYNCED_STORAGE_KEY_DOMAINS[key];
      if (domain) {
        pendingSyncDomains.add(domain);
        if (!changedDomains.includes(domain)) changedDomains.push(domain);
      }
    }
  }
  if (pendingSyncDomains.size > 0) {
    scheduleCrossTabSyncFlush();
  }
  return changedDomains;
}

Object.assign(lazyHooks, {
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
});

export {
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
};
