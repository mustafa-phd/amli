/**
 * Consolidated Storage, Tracker, Unified Backup & Sync Validator.
 */
import { registerHooks } from "node:module";
import { runCli, readJson, readText, createAssert, withPatched, runSourceChecks, validatorResult,
  createMockElement, createMockDocument, withMockEnv, createMockStorage, createMockIndexedDB, createFakeFrameScheduler, createFakeIdleScheduler, createFakeTimerScheduler, createFakeDateClass, createMockServiceWorker, flushMicrotasks, BAGHDAD_COORDS, BAGHDAD_LOCATION, BAGHDAD_TZ
} from "./lib/harness.mjs";

const EMPTY_QADA_COUNTS = Object.freeze({ subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 });

function createEmptyQadaLedger(overrides = {}) {
  const { counts, baselines, sameBaselines = false, ...rest } = overrides || {};
  const mergedCounts = { ...EMPTY_QADA_COUNTS, ...(counts || {}) };
  const mergedBaselines = baselines ? { ...EMPTY_QADA_COUNTS, ...baselines } : (sameBaselines ? { ...mergedCounts } : { ...EMPTY_QADA_COUNTS });
  return { counts: mergedCounts, baselines: mergedBaselines, dailyPace: 1, autoAccrualEnabled: false, lastReconciledDate: "", reconciledDates: [], recentLog: [], ...rest };
}
import TzDate from "../../assets/js/tz-calc.js";
import { showTopLayerPopover, openNativeDialog, closeNativeDialog } from "../../assets/js/shell-dom.js";
import { coreHooks, state, lazyHooks, FIRED_ALERTS_KEY, WORSHIP_HISTORY_KEY, WORSHIP_HISTORY_MAX_DAYS, OBLIGATORY_PRAYER_IDS, EXCUSED_PAUSE_ACTIVE_KEY, LINKED_BACKUP_ACTIVE_KEY, isLinkedBackupActiveCached, QADA_LEDGER_KEY, COLLECTIONS_KEY, READER_PREFS_KEY, TIMER_FILTERS_STORAGE_KEY, LOCATION_STORAGE_KEY, LOCATION_SETTINGS_KEY, LEGACY_COORDS_KEY, LEGACY_COORDS_SOURCE_KEY, CALC_SETTINGS_KEY, DEFAULT_COLLECTION_ID, hydrateSavedLocationState, safeGetStorageItem, safeSetStorageItem, safeRemoveStorageItem, readLocalStorageJson, invalidateStorageCacheKey, clearStorageCache } from "../../assets/js/state.js";
import { isExcusedPauseActiveCached, RECENT_SEARCHES_KEY, QADA_CATEGORY_IDS, normalizeQadaLedger, getQadaTotalCount, readSavedDeedMetaCache, syncSavedDeedMetaCache, buildTasbihLaunchButtonsHtml } from "../../assets/js/ui-helpers.js";
import { createCachedIdbOpener } from "../../assets/js/catalog-sync.js";
import { TASBIH_STATE_KEY, readTasbihStateFromStorage, markTasbihDirtyFields, scheduleTasbihStateSave, setTasbihHaptic, loadTasbihState, getTasbihStageInfo } from "../../assets/js/tasbih-state.js";
import {
  bootPage, hasActivePageConfig, scheduleNextSunsetRollover, addHijriDays, addHijriDateKeyDays,
  computeAutoHijriDate, resolveCivilHijriDate, computeWorshipStreaks, dismissToast, fmtTime,
  getActiveTimeZone, getHijriDateKey, getCivilWorshipDayKey, getIslamicDayKey, openItemReader,
  formatHijriDateAr, isWorshipDayExcused, setWorshipDayExcused, setExcusedPauseActive,
  loadWorshipHistory, rehydrateWorshipHistoryInPlace, syncStationToWorshipHistory, recordWorshipDhikr,
  resetWorshipHistory, setHijriOffset, saveWorshipHistory, flushWorshipHistorySave,
  flushPendingTasbihPersistence, readCalcSettings, captureObservedStorageSnapshot,
  reconcileStorageChangesOnVisible as coreReconcileStorageChangesOnVisible, DEFAULT_CALC_SETTINGS,
  autoDetectLocationByIpIfUnset
} from "../../assets/js/core-app.js";
import { loadProgressStore, getFastingDayRuling, setWorshipDayFastingStatus } from "../../assets/js/worship-history.js";
import PrayerTiming, { getSunsetBoundaries } from "../../assets/js/astro-engine.js";
import { isWorshipCacheValid, worshipCache, resolveCivilDayScheduleContext } from "../../assets/js/worship-engine.js";
import {
  isTrackerPrayerTimesFresh, loadQadaLedger, renderTrackerChecklist, renderTrackerHistory,
  renderTrackerQada, getPendingQadaAccrual, reconcilePendingQadaAccrual, getNextFajrBoundary,
  selectTrackerDate, stepTrackerDate, bindTrackerDateNavHandlers, QADA_HIJRI_YEAR_DAYS,
  QADA_RAMADAN_DAYS, computeQadaCustomAddInput, computeQadaProjection, computeQadaCategoryProgress,
  openQadaModal, resetQadaLedger, undoQadaAction, adjustQadaCategory, logQadaDay,
  applyQadaDurationCalculation, setQadaDailyPace, switchQadaTab, importQadaLedgerJson
} from "../../assets/js/pages/tracker.js";
import { tapTasbih } from "../../assets/js/tasbih-modal.js";
import { requestGPS } from "../../assets/js/location-hub.js";
import { findNearestCity } from "../../assets/js/location-ip.js";
import {
  BACKUP_ALLOWED_KEYS, BACKUP_FILE_MIME, BACKUP_SHARE_HEADER, QADA_BACKUP_SHARE_HEADER,
  BACKUP_ROLLBACK_SESSION_KEY, LINKED_BACKUP_UPDATED_AT_KEY, BACKUP_MODE_DESCRIPTORS,
  formatBackupFilename, getBackupFilename, buildBackupEnvelope, extractPortableBackupCode,
  encodePortableBackupCode, decodePortableBackupCode, validateAndNormalizeBackupEnvelope,
  applyBackupRestore, rehydrateAppStateAfterImport, restorePreRestoreSnapshot,
  shareBackupText, shareBackupForMode, readStoredBackupHandle, storeBackupHandle,
  clearStoredBackupHandle, syncLinkedBackupFileSilently, cancelLinkedBackupAutoSync
} from "../../assets/js/backup.js";
import { toggleItemInCollection, createCollection, getItemCollectionIds } from "../../assets/js/collections-prefs.js";
import { handleCrossTabStorageEvent, reconcileStorageChangesOnVisible } from "../../assets/js/cross-tab-sync.js";

// --- Worship Tracker & Qada Validator ---

const QADA_SHARED_ELEMENTS = [
  ["trackerQadaCard", "section"], ["qadaAccrualBanner", "div", { hidden: true }], ["qadaAccrualSummary", "p"]
];

const TRACKER_DOM_ELEMENTS = [
  ...QADA_SHARED_ELEMENTS,
  ["trackerHistoryCard", "section"], ["trackerHistoryGrid", "div"], ["trackerHistoryRangeBtn", "button"],
  ["trackerCurrentStreakVal", "span"], ["trackerLongestStreakVal", "span"], ["trackerTodayDhikrVal", "span"],
  ["trackerChecklistTitle", "h2"], ["trackerChecklistTitleText", "span"], ["trackerDateNav", "div"],
  ["trackerPrevDayBtn", "button"], ["trackerSelectedDateLabel", "span"], ["trackerNextDayBtn", "button", { disabled: true }]
];

const QADA_DOM_ELEMENTS = [
  ...QADA_SHARED_ELEMENTS,
  ["qadaSummaryPill", "span"], ["qadaOverviewRow", "div"],
  ["qadaTotalRemainingVal", "span"], ["qadaOverallPercentVal", "span"],
  ["qadaTabs", "div"], ["qadaTabManual", "button"], ["qadaTabCustom", "button"],
  ["qadaPanelManual", "div"], ["qadaPanelCustom", "div", { hidden: true }],
  ["qadaActionsRow", "div"], ["qadaLogDayBtn", "button"], ["qadaUndoBtn", "button"],
  ["qadaLedgerCategoryList", "div"], ["qadaCustomTypeGroup", "div"],
  ["qadaCustomTypePrayer", "button"], ["qadaCustomTypeFasting", "button"],
  ["qadaHijriWrap", "div", { hidden: true }], ["qadaHijriGrid", "div"],
  ["qadaCalcHijriYears", "input", { value: "0" }], ["qadaCalcRamadan", "input", { value: "0" }],
  ["qadaHijriHint", "p"], ["qadaCalcDays", "input", { value: "0" }],
  ["qadaCalcMonths", "input", { value: "0" }], ["qadaCalcYears", "input", { value: "0" }],
  ["qadaPaceWrap", "div"], ["qadaPaceInput", "input", { value: "1" }],
  ["qadaCalcError", "div", { hidden: true }], ["qadaCalcSubmitBtn", "button"],
  ["qadaCalcSubmitLabel", "span"], ["qadaProjectionBox", "div"],
  ["qadaProjectedDateVal", "span"], ["qadaProjectedDaysSub", "span"],
  ["qadaBackupRow", "div"], ["qadaImportBtn", "button"], ["qadaImportInput", "input"],
  ["qadaImportConfirmBox", "div", { hidden: true }], ["qadaImportError", "div", { hidden: true }],
  ["trackerQadaResetAskBtn", "button"]
];

function makeValidBackup(overrides = {}) {
  return {
    version: 1,
    exportedAt: "2026-12-14T00:00:00.000Z",
    ...createEmptyQadaLedger({
      counts: { subh: 2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2, fasting: 1 },
      sameBaselines: true
    }),
    ...overrides
  };
}

function sumMap(obj) {
  return QADA_CATEGORY_IDS.reduce((acc, id) => acc + (obj?.[id] || 0), 0);
}

function withTestEnv({
  doc: existingDoc,
  docOpts,
  storage: existingStorage,
  frames: useFrames = false,
  timers: useTimers = false,
  globals = {},
  stateKeys,
  state: stateOpt,
  coreHooks: extraCoreHooks,
  lazyHooks: extraLazyHooks,
  cleanup,
  dismissOnCleanup = false,
  ...rest
} = {}, fn) {
  const dom = existingDoc ? { doc: existingDoc } : (docOpts ? createMockDocument(docOpts) : null);
  const ls = existingStorage === false ? null : (existingStorage !== undefined ? existingStorage : null);
  const frames = useFrames ? createFakeFrameScheduler() : null;
  const timers = useTimers ? createFakeTimerScheduler() : null;
  return withMockEnv(
    {
      ...rest,
      ...(stateKeys ? { stateKeys } : {}),
      ...(stateOpt ? { state: stateOpt } : {}),
      globals: {
        ...(dom ? { document: dom.doc } : {}),
        ...(ls ? { localStorage: ls } : {}),
        ...(frames ? { requestAnimationFrame: frames.requestAnimationFrame, cancelAnimationFrame: frames.cancelAnimationFrame } : {}),
        ...(timers ? { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout } : {}),
        ...globals
      },
      ...(extraCoreHooks ? { coreHooks: extraCoreHooks } : {}),
      ...(extraLazyHooks ? { lazyHooks: extraLazyHooks } : {}),
      ...((cleanup || dismissOnCleanup) ? {
        cleanup() {
          cleanup?.();
          if (dismissOnCleanup) try { dismissToast(); } catch {}
        }
      } : {})
    },
    env => fn({ ...env, ...(dom || {}), ls, frames, timers })
  );
}

export async function validateTracker() {
  const { errors, assert } = createAssert();

  const ls1 = createMockStorage();
  const { doc: trackerDoc, byId } = createMockDocument({ presets: ["snack", "tracker"], elements: TRACKER_DOM_ELEMENTS });
  await withTestEnv(
    {
      preset: "tracker",
      doc: trackerDoc,
      storage: ls1,
      clearAlertSchedule: true,
      dismissOnCleanup: true,
      cleanup: () => { worshipCache.key = ""; }
    },
    async () => {
    const ls = ls1;
    const doc = trackerDoc;

    state.coords = { lat: 31.8356, lng: 47.1449 };
    state.location = { lat: 31.8356, lng: 47.1449, tz: "Asia/Baghdad", cityAr: "العمارة", source: "default" };
    state.hijriOffset = 0;

    const fixedNow = new Date();
    const todayHijri = resolveCivilHijriDate(fixedNow);
    const todayKey = getHijriDateKey(todayHijri);
    const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
    const minDateKey = getHijriDateKey(addHijriDays(todayHijri, -(WORSHIP_HISTORY_MAX_DAYS - 1)));
    const futureKey = addHijriDateKeyDays(todayKey, 3);
    const tooOldKey = addHijriDateKeyDays(minDateKey, -5);

    state.hijri = { ...todayHijri };
    state.viewHijri = { ...todayHijri };
    state.selectedDay = { ...todayHijri };
    state.historyRangeDays = 7;
    state.trackerSelectedDateKey = null;
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
    state.tasbih = { presetId: "zahra", stage: 0, count: 12, completed: false, customTarget: null, haptic: true };

    // Provide deterministic stations with prayer clock times
    state.stations = [
      { id: "subh", name: "صلاة الصبح", isCore: true, time: new Date("2026-12-13T05:15:00Z"), items: [] },
      { id: "dhuhr", name: "صلاة الظهر", isCore: true, time: new Date("2026-12-13T12:05:00Z"), items: [] },
      { id: "asr", name: "صلاة العصر", isCore: true, time: new Date("2026-12-13T15:10:00Z"), items: [] },
      { id: "maghrib", name: "صلاة المغرب", isCore: true, time: new Date("2026-12-13T17:20:00Z"), items: [] },
      { id: "isha", name: "صلاة العشاء", isCore: true, time: new Date("2026-12-13T18:35:00Z"), items: [] },
      { id: "naf_dhuhr", name: "نافلة الظهر", isCore: true, time: new Date("2026-12-13T11:50:00Z"), items: [] }
    ];

    // Seed history: today has all 5 prayers + 33 dhikr; yesterday has 4 of 5 (missing isha)
    const makeDayEntry = (ids, dhikrTotal = 0, tasbihSessions = 0) => ({
      stations: Object.fromEntries(ids.map(id => [id, { done: true, steps: [] }])), dhikrTotal, tasbihSessions
    });
    state.worshipHistory = {
      [todayKey]: makeDayEntry(OBLIGATORY_PRAYER_IDS, 33, 1),
      [yesterdayKey]: makeDayEntry(["subh", "dhuhr", "asr", "maghrib"])
    };
    saveWorshipHistory(fixedNow);

    // Enable Qada auto-accrual so yesterday's missing Isha triggers #qadaAccrualBanner
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(createEmptyQadaLedger({ autoAccrualEnabled: true })));
    loadQadaLedger();

    // 1. Initial render on today
    bindTrackerDateNavHandlers();
    renderTrackerChecklist(fixedNow);
    renderTrackerHistory(fixedNow);
    renderTrackerQada(fixedNow);

    const tomorrowKey = getHijriDateKey(addHijriDays(todayHijri, 1));
    const gridHtml = byId.get("trackerHistoryGrid").innerHTML;
    const allCells = [...gridHtml.matchAll(/<button\s+type="button"\s+class="([^"]*history-cell[^"]*)"[^>]*data-date-key="([^"]+)"([^>]*)>/g)];
    const interactiveButtons = gridHtml.match(/<button\s+type="button"\s+class="history-cell\s+sl[^"]*"/g) || [];
    const futureButtons = gridHtml.match(/<button\s+type="button"\s+class="history-cell\s+is-future"[^>]*\bdisabled\b/g) || [];
    assert(allCells.length === 7, `Expected 7 total <button class="history-cell"> elements, got ${allCells.length}`);
    assert(interactiveButtons.length === 6, `Expected 6 interactive <button class="history-cell sl"> elements (5 past + today), got ${interactiveButtons.length}`);
    assert(futureButtons.length === 1, `Expected 1 disabled upcoming <button class="history-cell is-future" disabled> element (tomorrow), got ${futureButtons.length}`);
    assert(allCells[5]?.[2] === todayKey && allCells[5]?.[1].includes("is-today"), `Today (${todayKey}) must be second-to-last (index 5), got ${allCells[5]?.[2]}`);
    assert(allCells[6]?.[2] === tomorrowKey && allCells[6]?.[1].includes("is-future") && /\bdisabled\b/.test(allCells[6]?.[3] || ""), `Tomorrow (${tomorrowKey}) must be last (index 6) and disabled, got ${allCells[6]?.[2]}`);
    assert(!gridHtml.includes('<div class="history-cell'), "History cells must be <button>, not <div>");
    assert(gridHtml.includes(`data-date-key="${todayKey}" aria-pressed="true"`), "Today cell must have aria-pressed=\"true\" by default");
    assert(gridHtml.includes(`data-date-key="${yesterdayKey}" aria-pressed="false"`), "Yesterday cell must have aria-pressed=\"false\" by default");
    assert(!/<button[^>]*class="history-cell[^"]*"[^>]*aria-label=/.test(gridHtml), "button.history-cell must NOT use overriding aria-label (WCAG 2.5.3 Label in Name)");
    assert(gridHtml.includes('class="history-day-lbl"') && gridHtml.includes('class="history-date-num"') && gridHtml.includes('class="history-dots" aria-hidden="true"') && gridHtml.includes('class="history-count-lbl"') && gridHtml.includes('<span class="sr-only">'), "button.history-cell must keep visible text, aria-hidden dots, and trailing .sr-only context span");

    // 1a. Clicking the disabled tomorrow cell must not select it or alter state.trackerSelectedDateKey
    {
      const fakeFutureCell = createMockElement("button");
      fakeFutureCell.className = "history-cell is-future";
      fakeFutureCell.disabled = true;
      fakeFutureCell.setAttribute("data-date-key", tomorrowKey);
      byId.get("trackerHistoryGrid").appendChild(fakeFutureCell);
      byId.get("trackerHistoryGrid").dispatchEvent({ type: "click", target: fakeFutureCell });
      assert(state.trackerSelectedDateKey === null, "Clicking disabled tomorrow cell must not select a future date");
      byId.get("trackerHistoryGrid").children.pop();
    }

    // 1b. Focus retention across renderTrackerHistory innerHTML rebuild
    {
      const gridEl = byId.get("trackerHistoryGrid");
      const origGridQuerySelector = gridEl.querySelector;
      const focusedBefore = createMockElement("button");
      focusedBefore.className = "history-cell sl";
      focusedBefore.setAttribute("data-date-key", yesterdayKey);
      gridEl.appendChild(focusedBefore);

      let restoredTarget = null;
      let focusOpts = null;
      const replacementCell = createMockElement("button");
      replacementCell.className = "history-cell sl";
      replacementCell.setAttribute("data-date-key", yesterdayKey);
      replacementCell.focus = opts => {
        restoredTarget = replacementCell;
        focusOpts = opts;
        doc.activeElement = replacementCell;
      };

      const origBody = doc.body;
      doc.body = doc.body || { tagName: "BODY" };
      doc.activeElement = focusedBefore;
      gridEl.querySelector = sel => (sel === `button.history-cell[data-date-key="${yesterdayKey}"]` ? replacementCell : null);
      const origDesc = Object.getOwnPropertyDescriptor(gridEl, "innerHTML");
      Object.defineProperty(gridEl, "innerHTML", {
        configurable: true,
        get() { return origDesc.get.call(this); },
        set(v) {
          if (gridEl.contains(doc.activeElement)) {
            focusedBefore.parentNode = null;
            doc.activeElement = doc.body;
          }
          origDesc.set.call(this, v);
        }
      });

      renderTrackerHistory(fixedNow);
      assert(restoredTarget === replacementCell, "renderTrackerHistory must restore focus to matching data-date-key cell after innerHTML rebuild");
      assert(focusOpts && focusOpts.preventScroll === true, "renderTrackerHistory focus restoration must pass { preventScroll: true }");

      // Outside focus must not be stolen
      const outsideEl = createMockElement("button", "trackerHistoryRangeBtn");
      doc.activeElement = outsideEl;
      restoredTarget = null;
      renderTrackerHistory(fixedNow);
      assert(doc.activeElement === outsideEl && restoredTarget === null, "renderTrackerHistory must not steal focus when activeElement is outside #trackerHistoryGrid");

      Object.defineProperty(gridEl, "innerHTML", origDesc);
      gridEl.querySelector = origGridQuerySelector;
      doc.body = origBody;
      doc.activeElement = null;
    }
    assert(byId.get("trackerNextDayBtn").disabled === true, "Next-day button must be disabled on today");
    assert(byId.get("trackerPrevDayBtn").disabled === false, "Previous-day button must be enabled on today");
    assert(byId.get("trackerReturnTodayBtn").hidden === true, "Return-to-today button must be hidden on today");
    assert(!byId.get("trackerChecklistCard").classList.contains("is-past-day"), "Checklist card must not have .is-past-day on today");
    const todayPrayerBtns = byId.get("trackerObligatoryGrid").children;
    assert(todayPrayerBtns.length === 5, `Expected 5 obligatory prayer buttons, got ${todayPrayerBtns.length}`);
    assert(todayPrayerBtns.every(b => b.innerHTML.includes("tracker-prayer-time")), "Today's obligatory prayer buttons should display prayer clock times");
    assert(byId.get("trackerCurrentStreakVal").textContent === "1", `Expected initial currentStreak 1, got ${byId.get("trackerCurrentStreakVal").textContent}`);
    assert(byId.get("qadaAccrualBanner").hidden === false, "Qada accrual banner should be visible when yesterday is missing Isha");

    // 2. Delegated click on yesterday's history cell
    const fakeCell = createMockElement("button");
    fakeCell.className = "history-cell sl";
    fakeCell.setAttribute("data-date-key", yesterdayKey);
    byId.get("trackerHistoryGrid").appendChild(fakeCell);
    byId.get("trackerHistoryGrid").dispatchEvent({ type: "click", target: fakeCell });

    assert(state.trackerSelectedDateKey === yesterdayKey, `Expected trackerSelectedDateKey=${yesterdayKey}, got ${state.trackerSelectedDateKey}`);
    assert(byId.get("trackerChecklistCard").classList.contains("is-past-day"), "Checklist card must have .is-past-day when viewing yesterday");
    assert(byId.get("trackerReturnTodayBtn").hidden === false, "Return-to-today button must be visible on past day");
    assert(byId.get("trackerPastDayBadge").hidden === false, "Past-day badge must be visible on past day");
    assert(byId.get("trackerNextDayBtn").disabled === false, "Next-day button must be enabled on yesterday");
    assert(byId.get("trackerChecklistCard").scrollIntoViewCalls >= 1, "Clicking a history cell must scroll #trackerChecklistCard into view");
    const yesterdayFormatted = formatHijriDateAr(addHijriDays(todayHijri, -1));
    assert(byId.get("trackerSelectedDateLabel").textContent.includes(yesterdayFormatted), `Expected formatted Hijri date "${yesterdayFormatted}" in #trackerSelectedDateLabel`);
    await new Promise(resolve => setTimeout(resolve, 35));
    assert(byId.get("a11yStatus").textContent.includes(yesterdayFormatted), "Selecting a past day must announce the formatted Hijri date via #a11yStatus");

    const pastPrayerBtns = byId.get("trackerObligatoryGrid").children;
    assert(pastPrayerBtns.every(b => !b.innerHTML.includes("tracker-prayer-time")), "Past-day obligatory prayer buttons must hide today's live prayer clock times");
    const ishaBtn = pastPrayerBtns.find(b => b.dataset.stationId === "isha");
    assert(Boolean(ishaBtn) && ishaBtn.getAttribute("aria-pressed") === "false", "Yesterday's Isha button should initially be unpressed");

    // 3. Toggle yesterday's Isha -> live sync streaks, history dots, Qada accrual without altering todayDhikrTotal
    ishaBtn.onclick();
    flushWorshipHistorySave();
    const persisted = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(persisted[yesterdayKey]?.stations?.isha?.done === true, "Toggling yesterday's Isha must persist under yesterdayKey in mafatih_worship_history");
    assert(byId.get("trackerCurrentStreakVal").textContent === "2", `Expected commitmentDays 2 after backfilling yesterday's Isha, got ${byId.get("trackerCurrentStreakVal").textContent}`);
    assert(byId.get("trackerLongestStreakVal").textContent === "2", `Expected longestStreak 2 after backfilling yesterday's Isha, got ${byId.get("trackerLongestStreakVal").textContent}`);

    // 3b. v205 regression guard: 'ايام التزام' (#trackerCurrentStreakVal) counts all 5/5 obligatory prayer days across multi-day gaps
    const gapDayKey1 = getHijriDateKey(addHijriDays(todayHijri, -5));
    const gapDayKey2 = getHijriDateKey(addHijriDays(todayHijri, -9));
    const fullStations = {
      subh: { done: true, steps: {} },
      dhuhr: { done: true, steps: {} },
      asr: { done: true, steps: {} },
      maghrib: { done: true, steps: {} },
      isha: { done: true, steps: {} }
    };
    state.worshipHistory[gapDayKey1] = { stations: fullStations, dhikrTotal: 0, tasbihSessions: 0 };
    state.worshipHistory[gapDayKey2] = { stations: fullStations, dhikrTotal: 0, tasbihSessions: 0 };
    renderTrackerHistory(fixedNow);
    assert(byId.get("trackerCurrentStreakVal").textContent === "4", `Expected commitmentDays 4 across multi-day gaps (today, -1, -5, -9), got ${byId.get("trackerCurrentStreakVal").textContent}`);
    assert(byId.get("trackerLongestStreakVal").textContent === "2", `Expected longestStreak 2 (today + -1 consecutive run), got ${byId.get("trackerLongestStreakVal").textContent}`);
    delete state.worshipHistory[gapDayKey1];
    delete state.worshipHistory[gapDayKey2];
    renderTrackerHistory(fixedNow);
    assert(byId.get("trackerTodayDhikrVal").textContent === "33", `Past-day edit must not alter todayDhikrTotal (got ${byId.get("trackerTodayDhikrVal").textContent})`);
    assert(state.tasbih.count === 12, `Past-day edit must not alter tasbih counter (got ${state.tasbih.count})`);
    assert(getPendingQadaAccrual(state.worshipHistory, state.qadaLedger, fixedNow).totalMissed === 0, "Pending Qada accrual should drop to 0 once yesterday's Isha is logged");
    assert(byId.get("qadaAccrualBanner").hidden === true, "Qada accrual banner must hide immediately once yesterday's Isha is logged");
    assert(byId.get("trackerHistoryGrid").innerHTML.includes(`data-date-key="${yesterdayKey}" aria-pressed="true"`), "Yesterday's history cell must stay highlighted after toggling prayer");

    // 3c. v206 regression guard: isolated Day 1 committed + Day 2 skipped + Day 3 committed = 2, updating live on toggle
    {
      const savedHist = state.worshipHistory;
      const savedSelected = state.trackerSelectedDateKey;
      const day1Key = getHijriDateKey(addHijriDays(todayHijri, -2));
      const day3Key = todayKey;
      state.worshipHistory = {
        [day1Key]: { stations: Object.fromEntries(OBLIGATORY_PRAYER_IDS.map(id => [id, { done: true, steps: [] }])), dhikrTotal: 0, tasbihSessions: 0 },
        [day3Key]: { stations: Object.fromEntries(OBLIGATORY_PRAYER_IDS.map(id => [id, { done: true, steps: [] }])), dhikrTotal: 0, tasbihSessions: 0 }
      };
      saveWorshipHistory(fixedNow);
      state.trackerSelectedDateKey = null;
      renderTrackerChecklist(fixedNow);
      renderTrackerHistory(fixedNow);
      assert(byId.get("trackerCurrentStreakVal").textContent === "2", `Expected commitmentDays 2 for Day 1 committed + Day 2 skipped + Day 3 committed, got ${byId.get("trackerCurrentStreakVal").textContent}`);
      assert(byId.get("trackerLongestStreakVal").textContent === "1", `Expected longestStreak 1 with Day 2 skipped, got ${byId.get("trackerLongestStreakVal").textContent}`);
      const todaySubhBtn = byId.get("trackerObligatoryGrid").children.find(b => b.dataset.stationId === "subh");
      assert(Boolean(todaySubhBtn), "Expected today's subh prayer button");
      todaySubhBtn.onclick();
      assert(byId.get("trackerCurrentStreakVal").textContent === "1", `Expected commitmentDays 1 after unchecking Day 3 prayer, got ${byId.get("trackerCurrentStreakVal").textContent}`);
      todaySubhBtn.onclick();
      assert(byId.get("trackerCurrentStreakVal").textContent === "2", `Expected commitmentDays 2 after re-checking Day 3 prayer, got ${byId.get("trackerCurrentStreakVal").textContent}`);
      state.worshipHistory = savedHist;
      saveWorshipHistory(fixedNow);
      state.trackerSelectedDateKey = savedSelected;
      renderTrackerChecklist(fixedNow);
      renderTrackerHistory(fixedNow);
    }

    // 4. Clamping tests: future dates clamp to today, dates older than -89 clamp to day -89
    const futureCtx = selectTrackerDate(futureKey, { announce: false, now: fixedNow });
    assert(futureCtx.activeDateKey === todayKey && state.trackerSelectedDateKey === null, `Future date ${futureKey} must clamp to today (${todayKey}), got ${futureCtx.activeDateKey}`);
    assert(byId.get("trackerNextDayBtn").disabled === true, "Next-day button must remain disabled after clamping future date to today");

    const tooOldCtx = selectTrackerDate(tooOldKey, { announce: false, now: fixedNow });
    assert(tooOldCtx.activeDateKey === minDateKey, `Date older than 89 days (${tooOldKey}) must clamp to ${minDateKey}, got ${tooOldCtx.activeDateKey}`);
    assert(tooOldCtx.isAtMin === true && byId.get("trackerPrevDayBtn").disabled === true, "Previous-day button must be disabled at day -89");

    const steppedPastMin = stepTrackerDate(-1, fixedNow);
    assert(steppedPastMin.activeDateKey === minDateKey, "Stepping backward from day -89 must remain clamped at day -89");

    const steppedForward = stepTrackerDate(1, fixedNow);
    assert(steppedForward.activeDateKey === addHijriDateKeyDays(minDateKey, 1), "Stepping forward from day -89 should move to day -88");
    assert(byId.get("trackerPrevDayBtn").disabled === false, "Previous-day button must re-enable after stepping forward from day -89");

    // 5. Return to Today button restores today's state
    byId.get("trackerReturnTodayBtn").onclick();
    assert(state.trackerSelectedDateKey === null, "Clicking Return to Today must reset state.trackerSelectedDateKey to null");
    assert(byId.get("trackerReturnTodayBtn").hidden === true, "Return to Today button must hide after returning to today");
    assert(byId.get("trackerNextDayBtn").disabled === true, "Next-day button must be disabled after returning to today");
    assert(!byId.get("trackerChecklistCard").classList.contains("is-past-day"), "Checklist card must clear .is-past-day after returning to today");

    // 6. Reset worship history & Hijri offset change both reset trackerSelectedDateKey to null
    selectTrackerDate(yesterdayKey, { announce: false, now: fixedNow });
    assert(state.trackerSelectedDateKey === yesterdayKey, "Expected yesterdayKey selected before resetWorshipHistory");
    resetWorshipHistory();
    assert(state.trackerSelectedDateKey === null, "resetWorshipHistory must reset trackerSelectedDateKey to null");

    selectTrackerDate(yesterdayKey, { announce: false, now: fixedNow });
    assert(state.trackerSelectedDateKey === yesterdayKey, "Expected yesterdayKey selected before setHijriOffset");
    setHijriOffset(1);
    assert(state.trackerSelectedDateKey === null, "setHijriOffset must reset trackerSelectedDateKey to null");
    setHijriOffset(0);

    // 7–8. Static checks: tracker.html card order & Fajr boundary refresh wiring in pages/tracker.js (v215)
    const trackerHtml = readText("tracker.html");
    const idxHistory = trackerHtml.indexOf('id="trackerHistoryCard"');
    const idxChecklist = trackerHtml.indexOf('id="trackerChecklistCard"');
    const idxQada = trackerHtml.indexOf('id="trackerQadaCard"');
    assert(idxHistory > 0 && idxHistory < idxChecklist && idxChecklist < idxQada, "tracker.html must preserve card order with #trackerHistoryCard first");
    runSourceChecks(assert, [
      { file: "tracker.html", mustExclude: [['id="trackerTasbihCard"', "tracker.html must not render inline #trackerTasbihCard"]] },
      {
        file: "assets/js/pages/tracker.js",
        mustInclude: [
          "onVisible()", "onHidden()", 'addEventListener("pagehide"',
          "isTrackerPrayerTimesFresh", "getSunsetBoundaries", "renderTrackerChecklist"
        ]
      }
    ]);

    // Runtime check: London 2026-03-21 pre-Fajr -> post-Fajr shifts Maghrib & Isha in #trackerObligatoryGrid
    withMockEnv({ stateKeys: ["showIshaOpt"] }, () => {
      state.coords = { lat: 51.5074, lng: -0.1278 };
      state.location = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "manual" };
      state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
      state.showIshaOpt = true;
      state.stations = [];
      state.trackerSelectedDateKey = null;
      worshipCache.key = "";

      const preFajrNow = new Date("2026-03-21T03:30:00Z");
      const postFajrNow = new Date("2026-03-21T05:30:00Z");
      const londonDayPrev = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-03-20T12:00:00Z"), state.calcSettings, { timeZone: "Europe/London" });
      const londonDayCurr = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-03-21T12:00:00Z"), state.calcSettings, { timeZone: "Europe/London" });
      const prevMaghribFmt = fmtTime(londonDayPrev.pt.maghrib);
      const currMaghribFmt = fmtTime(londonDayCurr.pt.maghrib);
      const prevIshaFmt = fmtTime(londonDayPrev.pt.isha);
      const currIshaFmt = fmtTime(londonDayCurr.pt.isha);
      assert(prevMaghribFmt !== currMaghribFmt && prevIshaFmt !== currIshaFmt, `London 2026-03-21 test requires Maghrib (${prevMaghribFmt} -> ${currMaghribFmt}) and Isha (${prevIshaFmt} -> ${currIshaFmt}) to differ across Fajr`);

      renderTrackerChecklist(preFajrNow);
      const getPrayerBtnHtml = id => byId.get("trackerObligatoryGrid").children.find(b => b.dataset.stationId === id)?.innerHTML || "";
      assert(getPrayerBtnHtml("maghrib").includes(currMaghribFmt), `Pre-Fajr #trackerObligatoryGrid must show current civil day Maghrib (${currMaghribFmt})`);
      assert(getPrayerBtnHtml("isha").includes(currIshaFmt), `Pre-Fajr #trackerObligatoryGrid must show current civil day Isha (${currIshaFmt})`);
      assert(isWorshipCacheValid(postFajrNow) === false, "isWorshipCacheValid must return false after crossing Fajr");

      renderTrackerChecklist(postFajrNow);
      assert(getPrayerBtnHtml("maghrib").includes(currMaghribFmt), `Post-Fajr #trackerObligatoryGrid must update Maghrib to ${currMaghribFmt}`);
      assert(getPrayerBtnHtml("isha").includes(currIshaFmt), `Post-Fajr #trackerObligatoryGrid must update Isha to ${currIshaFmt}`);

      // Past-day selection must remain intact when viewing a past day
      const londonYesterdayKey = addHijriDateKeyDays(getHijriDateKey(computeAutoHijriDate(postFajrNow)), -1);
      selectTrackerDate(londonYesterdayKey, { announce: false, now: postFajrNow });
      assert(state.trackerSelectedDateKey === londonYesterdayKey, "Past-day selection must remain active after Fajr boundary check");
      assert(byId.get("trackerObligatoryGrid").children.every(b => !b.innerHTML.includes("tracker-prayer-time")), "Past-day view must continue hiding live clock times");

      // 9. Standalone tracker.html fallback (without worship-engine.js hooks): DST spring-forward pre-Fajr, ordinary pre-Fajr, post-Fajr freshness invalidation, and isBeforePrevSunset
      withMockEnv(
        {
          stateKeys: ["cityTimeZone"],
          coreHooks: {
            buildWorshipStations: undefined,
            isWorshipCacheValid: undefined
          }
        },
        () => {
        state.trackerSelectedDateKey = null;
        state.stations = [];

        // 9a. Los Angeles DST spring-forward pre-Fajr (2026-03-08 03:30 PDT = 10:30Z -> post-Fajr 14:30Z)
        state.coords = { lat: 34.0522, lng: -118.2437 };
        state.location = { lat: 34.0522, lng: -118.2437, cityAr: "لوس أنجلوس", countryAr: "الولايات المتحدة", tz: "America/Los_Angeles", source: "manual" };
        state.cityTimeZone = "America/Los_Angeles";
        state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
        state.showIshaOpt = true;

        const laPreFajr = new Date("2026-03-08T10:30:00Z");
        const laPostFajr = new Date("2026-03-08T14:30:00Z");
        const laPrev = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-03-07T20:00:00Z"), state.calcSettings, { timeZone: "America/Los_Angeles" });
        const laCurr = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-03-08T20:00:00Z"), state.calcSettings, { timeZone: "America/Los_Angeles" });
        const laPrevMag = fmtTime(laPrev.pt.maghrib);
        const laCurrMag = fmtTime(laCurr.pt.maghrib);
        const laPrevIsha = fmtTime(laPrev.pt.isha);
        const laCurrIsha = fmtTime(laCurr.pt.isha);
        assert(laPrevMag !== laCurrMag, `LA DST spring-forward requires prev (${laPrevMag}) and curr (${laCurrMag}) Maghrib to differ`);

        renderTrackerChecklist(laPreFajr);
        assert(getPrayerBtnHtml("maghrib").includes(laCurrMag), `Standalone LA DST pre-Fajr must show current civil day PDT Maghrib (${laCurrMag})`);
        assert(getPrayerBtnHtml("isha").includes(laCurrIsha), `Standalone LA DST pre-Fajr must show current civil day PDT Isha (${laCurrIsha})`);
        assert(isTrackerPrayerTimesFresh(laPreFajr) === true, "Standalone isTrackerPrayerTimesFresh must return true before Fajr");
        assert(isTrackerPrayerTimesFresh(laPostFajr) === false, "Standalone isTrackerPrayerTimesFresh must return false after crossing Fajr on DST morning");

        renderTrackerChecklist(laPostFajr);
        assert(getPrayerBtnHtml("maghrib").includes(laCurrMag), `Standalone LA DST post-Fajr must update Maghrib to PDT (${laCurrMag})`);
        assert(getPrayerBtnHtml("isha").includes(laCurrIsha), `Standalone LA DST post-Fajr must update Isha to PDT (${laCurrIsha})`);

        // 9b. London ordinary pre-Fajr -> post-Fajr standalone invalidation
        state.coords = { lat: 51.5074, lng: -0.1278 };
        state.location = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "manual" };
        state.cityTimeZone = "Europe/London";

        renderTrackerChecklist(preFajrNow);
        assert(getPrayerBtnHtml("maghrib").includes(currMaghribFmt), `Standalone London pre-Fajr must show current civil day Maghrib (${currMaghribFmt})`);
        assert(getPrayerBtnHtml("isha").includes(currIshaFmt), `Standalone London pre-Fajr must show current civil day Isha (${currIshaFmt})`);
        assert(isTrackerPrayerTimesFresh(postFajrNow) === false, "Standalone London isTrackerPrayerTimesFresh must return false after crossing Fajr");

        renderTrackerChecklist(postFajrNow);
        assert(getPrayerBtnHtml("maghrib").includes(currMaghribFmt), `Standalone London post-Fajr must update Maghrib to ${currMaghribFmt}`);
        assert(getPrayerBtnHtml("isha").includes(currIshaFmt), `Standalone London post-Fajr must update Isha to ${currIshaFmt}`);

        // 9c. Reykjavik June solstice isBeforePrevSunset fallback (both eveningPt and dayPt from previous day)
        state.coords = { lat: 64.1466, lng: -21.9426 };
        state.location = { lat: 64.1466, lng: -21.9426, cityAr: "ريكيافيك", countryAr: "آيسلندا", tz: "Atlantic/Reykjavik", source: "manual" };
        state.cityTimeZone = "Atlantic/Reykjavik";
        const reykPrev = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-06-21T12:00:00Z"), state.calcSettings, { timeZone: "Atlantic/Reykjavik" });
        const reykBeforePrevSunset = new Date(reykPrev.pt.sunset.getTime() - 60000);
        const reykAfterPrevSunset = new Date(reykPrev.pt.sunset.getTime() + 60000);
        renderTrackerChecklist(reykBeforePrevSunset);
        assert(getPrayerBtnHtml("subh").includes(fmtTime(reykPrev.pt.fajr)), "Standalone isBeforePrevSunset must resolve Subh from previous day schedule");
        assert(getPrayerBtnHtml("maghrib").includes(fmtTime(reykPrev.pt.maghrib)), "Standalone isBeforePrevSunset must resolve Maghrib from previous day schedule");
        assert(isTrackerPrayerTimesFresh(reykAfterPrevSunset) === false, "Standalone isTrackerPrayerTimesFresh must invalidate after crossing prevSunset");
        }
      );
    });
    }
  );

  // Part 2: Qada zero-state, custom add, projections & strict JSON import
  {
  const ls2 = createMockStorage();
  const { byId, doc } = createMockDocument({ presets: ["snack", "tracker"], elements: QADA_DOM_ELEMENTS });
  await withTestEnv(
    { preset: "tracker", doc, storage: ls2, dismissOnCleanup: true },
    async () => {
    const ls = ls2;

    const fixedNow = new Date("2026-12-14T08:00:00Z");
    const todayHijri = computeAutoHijriDate(fixedNow);
    const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
    state.hijri = { ...todayHijri };
    state.worshipHistory = {};

    // 4a. Fresh empty ledger -> 2-tab layout visible with zero-state disabled/hidden guards
    switchQadaTab("manual", { now: fixedNow });
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Empty ledger must add .is-qada-zero-state");
    assert(byId.get("qadaOverviewRow").hidden === false, "Stats row must remain visible in empty state");
    assert(byId.get("qadaPanelManual").hidden === false, "Tab 1 (#qadaPanelManual) must be visible by default");
    assert(byId.get("qadaPanelCustom").hidden === true, "Tab 2 (#qadaPanelCustom) must be hidden by default");
    assert(byId.get("qadaLogDayBtn").disabled === true, "Empty ledger must disable #qadaLogDayBtn");
    assert(byId.get("qadaUndoBtn").disabled === true, "Fresh empty ledger must disable #qadaUndoBtn");
    assert(byId.get("trackerQadaResetAskBtn").hidden === true, "Empty ledger must hide #trackerQadaResetAskBtn");
    assert(byId.get("qadaLedgerCategoryList").innerHTML.includes('data-qada-cat="subh"'), "Tab 1 must render category rows even when empty");
    assert(byId.get("qadaProjectionBox").hidden === false, "Bottom projection box must be visible in Tab 1");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة"), "Bottom projection box must show pace label when empty");

    // 4b. openQadaModal in empty state focuses #qadaTabManual
    openQadaModal();
    assert(byId.get("qadaTabManual").focusCalls >= 1, "openQadaModal in empty state must focus #qadaTabManual");

    // 4c. Switching to Tab 2 reveals #qadaPanelCustom while keeping #qadaProjectionBox visible & live-previewing
    assert(QADA_HIJRI_YEAR_DAYS === 354, "Hijri lunar year constant must be 354 days per Mafatih al-Jinan");
    assert(QADA_RAMADAN_DAYS === 30, "Ramadan duration constant must be 30 days");

    byId.get("qadaTabCustom").click();
    assert(byId.get("qadaPanelManual").hidden === true, "Switching to Tab 2 must hide #qadaPanelManual");
    assert(byId.get("qadaPanelCustom").hidden === false, "Switching to Tab 2 must show #qadaPanelCustom");
    assert(byId.get("qadaTabCustom").getAttribute("aria-selected") === "true", "Tab 2 must set aria-selected=true");
    assert(byId.get("qadaProjectionBox").hidden === false, "Bottom projection box must remain visible in Tab 2");
    assert(byId.get("qadaPaceWrap").hidden === false, "#qadaPaceWrap must be visible in Prayer mode");
    assert(byId.get("qadaHijriWrap").hidden === true, "#qadaHijriWrap must be hidden in Prayer mode");

    // Prayer mode: ignores Hijri obligatory years & Ramadan completely; computes only from days/months/years
    const prayerIgnoresHijri = computeQadaCustomAddInput({ customType: "prayer", hijriYears: "2", ramadanCount: "3", days: "5", months: "0", years: "0" });
    assert(prayerIgnoresHijri.ok && prayerIgnoresHijri.prayerDays === 5 && prayerIgnoresHijri.totalPrayers === 25, `Expected 5 prayer days (25 prayers) ignoring hijriYears/ramadanCount in Prayer mode, got ${prayerIgnoresHijri.prayerDays}`);
    const prayerOnlyRamadan = computeQadaCustomAddInput({ customType: "prayer", hijriYears: "1", ramadanCount: "1", days: "0", months: "0", years: "0" });
    assert(!prayerOnlyRamadan.ok && prayerOnlyRamadan.allZero === true, "Prayer mode must ignore hijriYears/ramadanCount when days/months/years are 0");

    // Fasting mode: hides #qadaPaceWrap, shows #qadaHijriWrap, computes (Ramadan + Hijri obligatory years) * 30 + extra days
    const fastingBtn = byId.get("qadaCustomTypeFasting");
    const prayerBtn = byId.get("qadaCustomTypePrayer");
    fastingBtn.setAttribute("data-qada-custom-type", "fasting");
    prayerBtn.setAttribute("data-qada-custom-type", "prayer");
    fastingBtn.closest = sel => (sel === "[data-qada-custom-type]" ? fastingBtn : null);
    prayerBtn.closest = sel => (sel === "[data-qada-custom-type]" ? prayerBtn : null);
    byId.get("qadaCustomTypeGroup").dispatchEvent({ type: "click", target: fastingBtn });
    assert(byId.get("qadaPaceWrap").hidden === true, "#qadaPaceWrap must be hidden when Fasting is selected");
    assert(byId.get("qadaHijriWrap").hidden === false, "#qadaHijriWrap must be visible when Fasting is selected");
    assert(byId.get("qadaHijriHint").textContent === "رمضان 30 يوم، وسنة تحسب رمضان + ايام فريضة", `Expected updated Fasting helper text in #qadaHijriHint, got: ${byId.get("qadaHijriHint").textContent}`);

    byId.get("qadaCalcRamadan").value = "1";
    byId.get("qadaCalcDays").value = "5";
    renderTrackerQada(fixedNow);
    assert(byId.get("qadaPaceWrap").hidden === true, "renderTrackerQada must keep #qadaPaceWrap hidden in Fasting mode");
    assert(byId.get("qadaHijriWrap").hidden === false, "renderTrackerQada must keep #qadaHijriWrap visible in Fasting mode");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("35"), "Fasting live preview must reflect 1 Ramadan (30) + 5 days = 35 fasting days");
    byId.get("qadaCalcSubmitBtn").click();
    assert(state.qadaLedger.counts.fasting === 35, `Expected 35 fasting days after Ramadan+days submit, got ${state.qadaLedger.counts.fasting}`);
    assert(byId.get("qadaCalcRamadan").value === "0" && byId.get("qadaCalcDays").value === "0", "Fasting submit must reset Ramadan and Days inputs to 0");

    // Fasting mode: Hijri obligatory year adds 30 fasting days
    const hijriFastCalc = computeQadaCustomAddInput({ customType: "fasting", hijriYears: "2", ramadanCount: "1", days: "4", months: "0", years: "0" });
    assert(hijriFastCalc.ok && hijriFastCalc.fastingDays === 94, `Expected 94 fasting days (2*30 + 1*30 + 4), got ${hijriFastCalc.fastingDays}`);

    // Switch back to Prayer mode -> #qadaPaceWrap becomes visible again and #qadaHijriWrap hides again
    byId.get("qadaCustomTypeGroup").dispatchEvent({ type: "click", target: prayerBtn });
    assert(byId.get("qadaPaceWrap").hidden === false, "#qadaPaceWrap must become visible again when switching back to Prayer mode");
    assert(byId.get("qadaHijriWrap").hidden === true, "#qadaHijriWrap must hide again when switching back to Prayer mode");

    // Live preview in Tab 2 Prayer mode ignores stale Hijri year input and uses only days/months/years + pace
    byId.get("qadaCalcHijriYears").value = "1";
    byId.get("qadaCalcRamadan").value = "2";
    byId.get("qadaCalcDays").value = "10";
    setQadaDailyPace(2);
    byId.get("qadaPaceInput").value = "2";
    renderTrackerQada(fixedNow);
    assert(byId.get("qadaProjectedDateVal").textContent !== "—", "Tab 2 duration input must live-calculate projected completion date");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة 2/يوم"), "Tab 2 projection must reflect updated payoff pace");

    // Submitting Tab 2 Prayer adds ONLY 10 days (ignoring hijriYears=1 & ramadan=2) to all 5 obligatory prayers and resets inputs
    byId.get("qadaCalcSubmitBtn").click();
    assert(state.qadaLedger.counts.subh === 10 && state.qadaLedger.counts.isha === 10, `Tab 2 Prayer submit must add 10 days (ignoring hijri/ramadan) to all 5 obligatory prayers, got ${state.qadaLedger.counts.subh}`);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty ledger after Tab 2 submit must exit zero-state");
    assert(byId.get("qadaCalcHijriYears").value === "0" && byId.get("qadaCalcRamadan").value === "0" && byId.get("qadaCalcDays").value === "0", "Tab 2 submit must reset all duration inputs to 0");

    // Switch back to Tab 1 and verify projection box reflects committed ledger
    byId.get("qadaTabManual").click();
    assert(byId.get("qadaPanelManual").hidden === false, "Switching back to Tab 1 must show #qadaPanelManual");
    assert(byId.get("qadaLogDayBtn").disabled === false, "Populated ledger must enable #qadaLogDayBtn");
    assert(byId.get("qadaUndoBtn").disabled === false, "Populated ledger after add must enable #qadaUndoBtn");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة 2/يوم"), "Tab 1 projection box must reflect persisted pace");

    // 4d. Resetting populated ledger returns to zero-state with #qadaUndoBtn enabled, and undo restores full ledger
    resetQadaLedger(fixedNow);
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Resetting populated ledger must return to zero-state");
    assert(byId.get("qadaUndoBtn").disabled === false, "Zero-state after reset must keep #qadaUndoBtn enabled");
    byId.get("qadaUndoBtn").click();
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Undoing reset must restore full ledger");

    // 4e. Importing non-empty JSON exits zero-state automatically
    ls.removeItem(QADA_LEDGER_KEY);
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Cleared storage must enter zero-state");
    const impRes = importQadaLedgerJson(JSON.stringify(makeValidBackup()), fixedNow);
    assert(impRes.ok === true, "Importing valid backup should succeed");
    renderTrackerQada(fixedNow);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty imported ledger must exit zero-state");

    // 4f. Pending auto-accruals exit zero-state automatically
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(createEmptyQadaLedger({ autoAccrualEnabled: true })));
    state.worshipHistory = {
      [yesterdayKey]: {
        stations: Object.fromEntries(OBLIGATORY_PRAYER_IDS.slice(0, 4).map(id => [id, { done: true, steps: [] }])),
        dhikrTotal: 0,
        tasbihSessions: 0
      }
    };
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Pending auto-accruals must exit zero-state");
    assert(byId.get("qadaAccrualBanner").hidden === false, "Pending auto-accruals must show #qadaAccrualBanner");
    switchQadaTab("manual", { now: fixedNow });

    // 4g. getActiveTimeZone is exported and computeQadaProjection honors state.location.tz (v215)
    assert(typeof getActiveTimeZone === "function", "getActiveTimeZone must be exported as a function");
    state.location = { ...BAGHDAD_LOCATION };
    const baghdadLedger = createEmptyQadaLedger({
      counts: { subh: 1, dhuhr: 1, asr: 1, maghrib: 1, isha: 1 },
      sameBaselines: true
    });
    const baghdadNow = new Date("2026-12-16T22:00:00Z"); // 2026-12-17 01:00 in Asia/Baghdad (+03:00)
    const baghdadProj = computeQadaProjection(baghdadLedger, baghdadNow);
    const projectedKey = baghdadProj.projectedDate
      ? TzDate.getCivilDateKey(baghdadProj.projectedDate, "Asia/Baghdad")
      : "";
    assert(projectedKey === "2026-12-18", `computeQadaProjection for Asia/Baghdad at 2026-12-16T22:00:00Z must project 2026-12-18, got ${projectedKey}`);
    }
  );

  }

  // Part 3: Qada ledger reset & undo
  {
  const ls = createMockStorage();
  withTestEnv({ globals: { localStorage: ls } }, () => {

    // 1. Resetting a populated ledger clears both counts and baselines, records undo snapshot, and preserves settings
    const populated = createEmptyQadaLedger({
      counts: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, fasting: 5 },
      baselines: { subh: 12, dhuhr: 12, asr: 12, maghrib: 12, isha: 12, fasting: 5 },
      dailyPace: 3,
      autoAccrualEnabled: true,
      lastReconciledDate: "1448-07-01",
      reconciledDates: ["1448-06-29", "1448-07-01"]
    });
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(populated));
    loadQadaLedger();

    const resetPopulated = resetQadaLedger(new Date("2026-12-13T12:00:00Z"));
    assert(resetPopulated.changed === true, "Resetting populated ledger must return changed: true");
    assert(getQadaTotalCount(state.qadaLedger) === 0, `Expected counts total 0 after reset, got ${getQadaTotalCount(state.qadaLedger)}`);
    assert(sumMap(state.qadaLedger.baselines) === 0, `Expected baselines total 0 after reset, got ${sumMap(state.qadaLedger.baselines)}`);
    assert(state.qadaLedger.recentLog.length === 1 && state.qadaLedger.recentLog[0].type === "reset", "Resetting populated ledger must record a reset undo snapshot");
    assert(state.qadaLedger.dailyPace === 3, "Reset must preserve dailyPace");
    assert(state.qadaLedger.autoAccrualEnabled === true, "Reset must preserve autoAccrualEnabled");
    assert(state.qadaLedger.lastReconciledDate === "1448-07-01", "Reset must preserve lastReconciledDate");
    assert(state.qadaLedger.reconciledDates.length === 2, "Reset must preserve reconciledDates");

    const projAfterReset = computeQadaProjection(state.qadaLedger);
    assert(projAfterReset.totalRemaining === 0, `Expected totalRemaining 0 after reset, got ${projAfterReset.totalRemaining}`);
    assert(projAfterReset.totalBaseline === 0, `Expected totalBaseline 0 after reset, got ${projAfterReset.totalBaseline}`);
    assert(projAfterReset.overallPercent === 0, `Expected overallPercent 0 after reset, got ${projAfterReset.overallPercent}`);
    assert(projAfterReset.projectedDateLabel === "—", `Expected projectedDateLabel '—' after reset, got ${projAfterReset.projectedDateLabel}`);

    // 2. Undo after reset restores both counts and baselines
    const undonePopulated = undoQadaAction();
    assert(Boolean(undonePopulated) && undonePopulated.type === "reset", "undoQadaAction must revert reset snapshot");
    assert(state.qadaLedger.counts.subh === 10 && state.qadaLedger.counts.fasting === 5, "Undo must restore prevCounts");
    assert(state.qadaLedger.baselines.subh === 12 && state.qadaLedger.baselines.fasting === 5, "Undo must restore prevBaselines");
    assert(state.qadaLedger.recentLog.length === 0, "Undo must pop reset snapshot from recentLog");

    // 3. Resetting a genuinely completed ledger (zero counts, non-zero baselines) clears baselines and supports undo
    const completed = createEmptyQadaLedger({
      baselines: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, fasting: 5 },
      dailyPace: 2
    });
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(completed));
    loadQadaLedger();

    const projCompletedBefore = computeQadaProjection(state.qadaLedger);
    assert(projCompletedBefore.overallPercent === 100 && projCompletedBefore.projectedDateLabel === "مكتمل", "Completed ledger fixture should report 100% / مكتمل before reset");

    const resetCompleted = resetQadaLedger(new Date("2026-12-13T12:05:00Z"));
    assert(resetCompleted.changed === true, "Resetting completed ledger with non-zero baselines must return changed: true");
    assert(sumMap(state.qadaLedger.baselines) === 0, "Resetting completed ledger must zero all baselines");
    assert(state.qadaLedger.recentLog.length === 1 && state.qadaLedger.recentLog[0].type === "reset", "Resetting completed ledger must record undo snapshot");

    const projCompletedAfter = computeQadaProjection(state.qadaLedger);
    assert(projCompletedAfter.overallPercent === 0 && projCompletedAfter.projectedDateLabel === "—", "Completed ledger after reset must report 0% / —");

    const undoneCompleted = undoQadaAction();
    assert(Boolean(undoneCompleted) && undoneCompleted.type === "reset", "Undo must revert reset of completed ledger");
    assert(sumMap(state.qadaLedger.counts) === 0 && sumMap(state.qadaLedger.baselines) === 55, "Undo of completed reset must restore zero counts and non-zero baselines");
    const projCompletedRestored = computeQadaProjection(state.qadaLedger);
    assert(projCompletedRestored.overallPercent === 100 && projCompletedRestored.projectedDateLabel === "مكتمل", "Undo of completed reset must restore 100% / مكتمل");

    // 4. Resetting an already empty ledger is a no-op with no redundant undo entry
    const empty = createEmptyQadaLedger();
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(empty));
    loadQadaLedger();

    const resetEmpty = resetQadaLedger(new Date("2026-12-13T12:10:00Z"));
    assert(resetEmpty.changed === false, "Resetting already empty ledger must return changed: false");
    assert(state.qadaLedger.recentLog.length === 0, "Resetting already empty ledger must not push a redundant undo entry");

    // 5. Adding new entries after reset computes accurate baselines and progress percentages
    const addRes = applyQadaDurationCalculation({ days: 4, fastingDays: 0, mode: "add" }, new Date("2026-12-13T12:15:00Z"));
    assert(addRes.ok === true, "Adding new entries after reset should succeed");
    assert(state.qadaLedger.counts.subh === 4 && state.qadaLedger.baselines.subh === 4, "New entry after reset should set baseline equal to new count");
    assert(computeQadaCategoryProgress(state.qadaLedger.counts.subh, state.qadaLedger.baselines.subh).percent === 0, "Newly added entry after reset should start at 0% progress");

    const decOk = adjustQadaCategory("subh", -1, new Date("2026-12-13T12:16:00Z"));
    assert(decOk === true, "Decrementing subh after reset should succeed");
    const subhProg = computeQadaCategoryProgress(state.qadaLedger.counts.subh, state.qadaLedger.baselines.subh);
    assert(subhProg.cleared === 1 && subhProg.baseline === 4 && subhProg.percent === 25, `Expected 1/4 (25%) progress for subh, got ${subhProg.cleared}/${subhProg.baseline} (${subhProg.percent}%)`);
    const overallAfterAdd = computeQadaProjection(state.qadaLedger);
    assert(overallAfterAdd.totalRemaining === 19 && overallAfterAdd.totalBaseline === 20 && overallAfterAdd.overallPercent === 5, `Expected 19/20 (5%) overall progress, got ${overallAfterAdd.totalRemaining}/${overallAfterAdd.totalBaseline} (${overallAfterAdd.overallPercent}%)`);
  });

  }

  // Part 4: Excused-day worship pause, streak bridging, Qada accrual skipping & pending override resilience
  {
    runSourceChecks(assert, [
      {
        file: "tracker.html",
        mustInclude: [
          ['id="trackerExcusedPauseToggle"', "tracker.html must include #trackerExcusedPauseToggle"],
          ['id="trackerExcusedBanner"', "tracker.html must include #trackerExcusedBanner"],
          ["صيام", "tracker.html excused banner must explain Ja'fari fasting Qada rule"],
          ["يدوياً", "tracker.html excused banner must explain Ja'fari fasting Qada rule"]
        ],
        mustExclude: [
          ['id="trackerDayExcusedBtn"', "tracker.html must not render duplicate #trackerDayExcusedBtn inside #trackerChecklistCard"],
          ['id="trackerDayExcusedBar"', "tracker.html must not render duplicate #trackerDayExcusedBtn inside #trackerChecklistCard"],
          ['id="trackerNawafilDetails"', "tracker.html #trackerChecklistCard must not render Nawafil or Mafatih subsections"],
          ['id="trackerMafatihDetails"', "tracker.html #trackerChecklistCard must not render Nawafil or Mafatih subsections"],
          ["النوافل والأعمال اليومية", "tracker.html #trackerChecklistCard must not render Nawafil or Mafatih subsections"],
          ["أعمال مفاتيح الجنان", "tracker.html #trackerChecklistCard must not render Nawafil or Mafatih subsections"]
        ]
      },
      {
        file: "assets/css/tracker.css",
        mustInclude: [[".history-cell.is-excused", "tracker.css must style .history-cell.is-excused"]]
      },
      {
        file: "assets/js/backup.js",
        mustInclude: [
          ["BACKUP_SCHEMA_VERSION = 1", "Backup schema version must remain 1"],
          [`"${EXCUSED_PAUSE_ACTIVE_KEY}"`, "backup.js must allow mafatih_excused_pause_active"]
        ]
      }
    ]);

    const fullDayEntry = () => {
      const stations = {};
      for (const pid of OBLIGATORY_PRAYER_IDS) stations[pid] = { done: true, steps: {} };
      return { stations, dhikrCount: 0, tasbihSessions: 0, fasting: "fasted" };
    };
    const excStorage = createMockStorage();
    withMockEnv(
      {
        preset: "worshipHistory",
        storage: excStorage,
        globals: { setTimeout: () => 1, clearTimeout: () => {} },
        cleanup() { worshipCache.key = ""; }
      },
      () => {
        const now = new Date(2026, 2, 10, 12, 0, 0);
        const todayHijri = coreHooks.resolveHijriDate(now);
        const keyOf = offset => getHijriDateKey(addHijriDays(todayHijri, offset));
        const todayKey = keyOf(0);

        // Scenarios A/B/C: streak bridging, 0 inflation, unexcused gap
        const hist = {
          [keyOf(-4)]: fullDayEntry(),
          [keyOf(-3)]: fullDayEntry(),
          [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
          [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
          [todayKey]: fullDayEntry()
        };
        const sA = computeWorshipStreaks(hist, now);
        assert(sA.currentStreak === 3 && sA.longestStreak === 3, `Expected bridged streaks 3/3, got ${sA.currentStreak}/${sA.longestStreak}`);
        const sB = computeWorshipStreaks({
          [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
          [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
          [todayKey]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true }
        }, now);
        assert(sB.currentStreak === 0 && sB.longestStreak === 0, `Excused-only days must not inflate streaks (got ${sB.currentStreak}/${sB.longestStreak})`);
        const sC = computeWorshipStreaks({
          [keyOf(-3)]: fullDayEntry(),
          [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0 },
          [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
          [todayKey]: fullDayEntry()
        }, now);
        assert(sC.currentStreak === 1, `Unexcused gap must break currentStreak to 1, got ${sC.currentStreak}`);

        // Scenario D: getPendingQadaAccrual skips excused days
        const ledger = normalizeQadaLedger({ autoAccrualEnabled: true });
        const pending = getPendingQadaAccrual(hist, ledger, now);
        assert(!pending.dateKeys.includes(keyOf(-1)) && !pending.dateKeys.includes(keyOf(-2)), "getPendingQadaAccrual must skip excused days");

        // Scenarios E & E2: setWorshipDayExcused, setExcusedPauseActive, #trackerExcusedBanner toggle
        state.worshipHistory = {};
        state.hijri = todayHijri;
        setWorshipDayExcused(todayKey, true);
        assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "setWorshipDayExcused(today, true) must mark day excused");
        setWorshipDayExcused(todayKey, false);
        assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "setWorshipDayExcused(today, false) must unmark day");

        setExcusedPauseActive(true, now);
        assert(state.excusedPauseActive === true && excStorage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === "1" && isWorshipDayExcused(state.worshipHistory, todayKey) === true, "setExcusedPauseActive(true) must persist '1' and mark today excused");
        setExcusedPauseActive(false, now);
        assert(state.excusedPauseActive === false && excStorage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === null && isWorshipDayExcused(state.worshipHistory, todayKey) === false, "setExcusedPauseActive(false) must clear storage key and today's excused mark");

        state.worshipHistory = {
          [keyOf(-2)]: fullDayEntry(),
          [keyOf(-1)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true }
        };
        state.trackerSelectedDateKey = null;
        const { byId: excById, doc: excDoc } = createMockDocument({ presets: ["tracker"] });
        withMockEnv({ dom: { doc: excDoc } }, () => {
          setExcusedPauseActive(true, now);
          renderTrackerChecklist(now);
          assert(excById.get("trackerExcusedBanner").hidden === false, "Enabling excused pause must show #trackerExcusedBanner");
          setExcusedPauseActive(false, now);
          renderTrackerChecklist(now);
          assert(excById.get("trackerExcusedBanner").hidden === true, "Disabling excused pause must immediately hide #trackerExcusedBanner");
          assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false && isWorshipDayExcused(state.worshipHistory, keyOf(-1)) === true, "Disabling pause must unmark today while preserving historical excused days");
          assert(computeWorshipStreaks(state.worshipHistory, now).currentStreak === 1, "Historical excused day must still bridge streak=1 after disabling pause");
        });

        // Scenario F & G: loadWorshipHistory backfill + preserve fasting; syncStation/recordDhikr preserve excused
        excStorage.clear();
        excStorage.setItem(WORSHIP_HISTORY_KEY, JSON.stringify({
          [keyOf(-4)]: fullDayEntry(),
          [keyOf(-3)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true },
          [keyOf(-2)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" }
        }));
        excStorage.setItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
        state.worshipHistory = {};
        loadWorshipHistory(now);
        for (const off of [-3, -2, -1, 0]) {
          assert(isWorshipDayExcused(state.worshipHistory, keyOf(off)) === true, `loadWorshipHistory must backfill skipped paused day offset ${off} as excused`);
        }
        assert(state.worshipHistory[keyOf(-2)]?.fasting === "fasted", "loadWorshipHistory excused backfill must preserve existing.fasting");
        assert(computeWorshipStreaks(state.worshipHistory, now).currentStreak === 1, "Backfilled skipped excused days must preserve streak=1");
        const pendingAfterSkip = getPendingQadaAccrual(state.worshipHistory, ledger, now);
        assert(!pendingAfterSkip.dateKeys.includes(keyOf(-2)) && !pendingAfterSkip.dateKeys.includes(keyOf(-1)), "Backfilled skipped excused days must not accrue false Qada");

        syncStationToWorshipHistory(todayKey, "subh", { done: true, steps: [] }, now);
        syncStationToWorshipHistory(todayKey, "subh", null, now);
        assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "syncStationToWorshipHistory clearing last station must preserve excused flag");
        recordWorshipDhikr(0, false, now, { flush: true });
        assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "recordWorshipDhikr(0) cleanup must preserve excused flag");

        // Scenario K5: Pending ON/OFF excused overrides vs concurrent WORSHIP_HISTORY_KEY rehydration / remote supersede / clear
        state.coords = { ...BAGHDAD_COORDS };
        state.cityTimeZone = BAGHDAD_TZ;
        state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
        state.hijriOffset = 0;
        const daytimeNow = new Date("2026-12-17T09:00:00Z");
        const k5DayKey = coreHooks.getIslamicDayKey(daytimeNow);
        assert(Boolean(k5DayKey), "K5 requires a valid Islamic day key");

        // K5a: Pending ON toggle survives concurrent WORSHIP_HISTORY_KEY rehydration + flush
        excStorage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { stations: {}, dhikrTotal: 5, tasbihSessions: 0 } }));
        loadWorshipHistory(daytimeNow);
        setExcusedPauseActive(true, daytimeNow);
        assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === true, "K5a: local ON toggle must mark day excused in memory");
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { stations: { fajr: { done: true, steps: [0] } }, dhikrTotal: 12, tasbihSessions: 0 } }));
        rehydrateWorshipHistoryInPlace();
        assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === true && state.worshipHistory[k5DayKey]?.dhikrTotal === 12 && state.worshipHistory[k5DayKey]?.stations?.fajr?.done === true, "K5a: pending ON excused override must survive rehydrateWorshipHistoryInPlace while pulling remote fields");
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { stations: { fajr: { done: true, steps: [0] } }, dhikrTotal: 19, tasbihSessions: 1 } }));
        assert(flushWorshipHistorySave(daytimeNow) === true, "K5a: flushWorshipHistorySave must commit pending ON override");
        const k5aPersisted = JSON.parse(excStorage.map.get(WORSHIP_HISTORY_KEY) || "{}");
        assert(k5aPersisted[k5DayKey]?.excused === true && k5aPersisted[k5DayKey]?.dhikrTotal === 19 && k5aPersisted[k5DayKey]?.tasbihSessions === 1, "K5a: flushed storage must retain excused=true and latest remote dhikr/tasbih");

        // K5b: Pending OFF toggle survives concurrent WORSHIP_HISTORY_KEY rehydration + flush
        setExcusedPauseActive(false, daytimeNow);
        assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false, "K5b: local OFF toggle must clear excused in memory");
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { excused: true, stations: { fajr: { done: true, steps: [0] } }, dhikrTotal: 25, tasbihSessions: 1 } }));
        rehydrateWorshipHistoryInPlace();
        assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false && state.worshipHistory[k5DayKey]?.dhikrTotal === 25, "K5b: pending OFF excused override must survive rehydrateWorshipHistoryInPlace");
        assert(flushWorshipHistorySave(daytimeNow) === true, "K5b: flushWorshipHistorySave must commit pending OFF override");
        const k5bPersisted = JSON.parse(excStorage.map.get(WORSHIP_HISTORY_KEY) || "{}");
        assert(!k5bPersisted[k5DayKey]?.excused && k5bPersisted[k5DayKey]?.dhikrTotal === 25, "K5b: flushed storage must clear stale excused=true and preserve remote dhikrTotal");

        // K5c: Remote EXCUSED_PAUSE_ACTIVE_KEY toggle supersedes uncommitted local override
        excStorage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { stations: {}, dhikrTotal: 3, tasbihSessions: 0 } }));
        loadWorshipHistory(daytimeNow);
        setWorshipDayExcused(k5DayKey, true, daytimeNow);
        excStorage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
        const remoteSupersedeRaw = JSON.stringify({ [k5DayKey]: { stations: {}, dhikrTotal: 7, tasbihSessions: 0 } });
        excStorage.map.set(WORSHIP_HISTORY_KEY, remoteSupersedeRaw);
        rehydrateWorshipHistoryInPlace();
        assert(state.excusedPauseActive === true && isWorshipDayExcused(state.worshipHistory, k5DayKey) === false, "K5c: remote EXCUSED_PAUSE_ACTIVE_KEY toggle must supersede uncommitted local override");
        assert(flushWorshipHistorySave(daytimeNow) === false && excStorage.map.get(WORSHIP_HISTORY_KEY) === remoteSupersedeRaw, "K5c: clearing uncommitted override must cancel pending save without overwriting remote snapshot");

        // K5d: Remote storage clear supersedes uncommitted local override
        excStorage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { stations: {}, dhikrTotal: 2, tasbihSessions: 0 } }));
        loadWorshipHistory(daytimeNow);
        setWorshipDayExcused(k5DayKey, true, daytimeNow);
        excStorage.map.delete(WORSHIP_HISTORY_KEY);
        rehydrateWorshipHistoryInPlace();
        assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false && flushWorshipHistorySave(daytimeNow) === false && excStorage.map.get(WORSHIP_HISTORY_KEY) === undefined, "K5d: storage clear must discard uncommitted local override and cancel pending save");

        // K5e: loadWorshipHistory bypasses stale storageRawCache after direct storage writes
        excStorage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
        safeGetStorageItem(WORSHIP_HISTORY_KEY);
        excStorage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [k5DayKey]: { excused: true, stations: {}, dhikrTotal: 0, tasbihSessions: 0 } }));
        state.worshipHistory = {};
        loadWorshipHistory(daytimeNow);
        assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === true, "K5e: loadWorshipHistory must bypass stale storageRawCache and load fresh excused day");

        // Round 63: aml.html hijriOffset hydration, openItemReader dayKey forwarding, post-sunset fallback, and visibilitychange parity
        {
          excStorage.setItem("mafatih_hijri_offset", "1");
          state.hijriOffset = 0;
          state.hijri = null;
          let assignedUrl = "";
          const { doc: timesDoc } = createMockDocument({ page: "times" });
          withMockEnv(
            {
              globals: {
                document: timesDoc,
                window: {
                  location: {
                    pathname: "/index.html",
                    search: "",
                    assign(u) { assignedUrl = u; }
                  }
                }
              }
            },
            () => {
              openItemReader({ id: 51, title: "دعاء كميل" }, { from: "times", dayKey: "1447-08-15" });
              assert(
                assignedUrl === "/aml?id=51&from=times&dayKey=1447-08-15",
                `openItemReader must forward valid dayKey to /aml URL (got ${assignedUrl})`
              );
            }
          );

          const { doc: amlDoc } = createMockDocument({ page: "aml" });
          withMockEnv(
            {
              globals: {
                document: amlDoc,
                window: {
                  location: { pathname: "/aml", search: "?id=51&from=times&dayKey=1447-08-15" },
                  addEventListener() {},
                  removeEventListener() {}
                }
              }
            },
            () => {
              bootPage({
                pageId: "aml",
                catalogNeeds: { index: false, schedule: false, buckets: false },
                onRender() {}
              });
              assert(state.hijriOffset === 1, `bootPage on aml must hydrate state.hijriOffset=+1 (got ${state.hijriOffset})`);
              const postSunsetBaghdad = new Date("2026-02-02T19:00:00Z"); // 22:00 Asia/Baghdad
              const civilKeyWithOffset = getCivilWorshipDayKey(postSunsetBaghdad);
              const islamicKeyWithOffset = getIslamicDayKey(postSunsetBaghdad);
              assert(
                Boolean(civilKeyWithOffset) && civilKeyWithOffset !== islamicKeyWithOffset,
                `Post-sunset Baghdad civil key (${civilKeyWithOffset}) must differ from Islamic key (${islamicKeyWithOffset})`
              );
            }
          );

          runSourceChecks(assert, [{
            file: "assets/js/pages/aml.js",
            mustInclude: [
              ["getRequestedDayKeyFromUrl", "aml.js must prefer validated URL dayKey, fall back to getCivilWorshipDayKey(), and preserve active.dateKey when state.hijri is null on visibilitychange"],
              ["getCivilWorshipDayKey()", "aml.js must prefer validated URL dayKey, fall back to getCivilWorshipDayKey(), and preserve active.dateKey when state.hijri is null on visibilitychange"],
              ["resolveReaderDateKey", "aml.js must prefer validated URL dayKey, fall back to getCivilWorshipDayKey(), and preserve active.dateKey when state.hijri is null on visibilitychange"],
              ["const nextDateKey = resolveReaderDateKey({ explicitDayKey, dateObj }) || active.dateKey;", "aml.js must prefer validated URL dayKey, fall back to getCivilWorshipDayKey(), and preserve active.dateKey when state.hijri is null on visibilitychange"]
            ],
            mustExclude: [["coreHooks.getIslamicDayKey", "aml.js must prefer validated URL dayKey, fall back to getCivilWorshipDayKey(), and preserve active.dateKey when state.hijri is null on visibilitychange"]]
          }]);
        }

        // Round 67: Shared civil-day schedule context — legal-midnight Qada deferral, offset>=2 reconciliation, DST spring-forward checklist times, and legalMidnight refresh scheduling
        {
          const lmStorage = createMockStorage();
          const { byId: lmById, doc: lmDoc } = createMockDocument({ presets: ["tracker"] });
          const makeDoneDayEntry = (stationIds = ["subh", "dhuhr", "asr"]) => ({
            stations: Object.fromEntries(stationIds.map(id => [id, { done: true, steps: [] }])),
            dhikrTotal: 0,
            tasbihSessions: 0
          });
          withMockEnv(
            {
              presets: ["tracker"],
              dom: { doc: lmDoc },
              storage: lmStorage,
              state: {
                calcSettings: { ...DEFAULT_CALC_SETTINGS },
                hijriOffset: 0,
                showAsrFadila: false,
                showIshaOpt: false,
                trackerSelectedDateKey: null
              },
              cleanup: () => coreHooks.invalidateWorshipCache?.()
            },
            () => {
              const lateMidnightCases = [
                { label: "Madrid summer", coords: { lat: 40.4168, lng: -3.7038 }, tz: "Europe/Madrid", beforeNow: new Date("2026-06-20T22:15:00Z") },
                { label: "Casablanca summer", coords: { lat: 33.5731, lng: -7.5898 }, tz: "Africa/Casablanca", beforeNow: new Date("2026-06-20T23:15:00Z") },
                { label: "Urumqi winter", coords: { lat: 43.8256, lng: 87.6168 }, tz: "Asia/Shanghai", beforeNow: new Date("2026-12-20T17:00:00Z") }
              ];
              for (const tc of lateMidnightCases) {
                state.coords = { ...tc.coords };
                state.location = { name: tc.label, tz: tc.tz };
                coreHooks.invalidateWorshipCache?.();

                const civilCtx = resolveCivilDayScheduleContext(tc.beforeNow);
                assert(civilCtx.isOngoingEveningBeforeLegalMidnight === true && civilCtx.legalMidnight instanceof Date && civilCtx.legalMidnight.getTime() > tc.beforeNow.getTime() && civilCtx.activeCarriedObligatoryIds.includes("maghrib") && civilCtx.activeCarriedObligatoryIds.includes("isha"), `${tc.label}: resolveCivilDayScheduleContext must flag ongoing evening before legal midnight`);

                const todayHijri = resolveCivilHijriDate(tc.beforeNow);
                const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
                const hist = { [yesterdayKey]: makeDoneDayEntry() };
                const enabledLedger = normalizeQadaLedger({ autoAccrualEnabled: true });
                const pendingBefore = getPendingQadaAccrual(hist, enabledLedger, tc.beforeNow);
                assert(pendingBefore.totalMissed === 0 && !pendingBefore.dateKeys.includes(yesterdayKey) && pendingBefore.yesterdayReconcilable === false, `${tc.label}: getPendingQadaAccrual must defer yesterdayKey before legalMidnight (got ${JSON.stringify(pendingBefore)})`);

                const afterMidnight = new Date(civilCtx.legalMidnight.getTime() + 60000);
                const pendingAfter = getPendingQadaAccrual(hist, enabledLedger, afterMidnight);
                const yItem = pendingAfter.items.find(it => it.dateKey === yesterdayKey);
                assert(Boolean(yItem) && yItem.missed.length === 2 && yItem.missed.includes("maghrib") && yItem.missed.includes("isha") && pendingAfter.yesterdayReconcilable === true, `${tc.label}: getPendingQadaAccrual must flag missed maghrib & isha immediately after legalMidnight (got ${JSON.stringify(pendingAfter)})`);

                const nextBoundary = getNextFajrBoundary(tc.beforeNow);
                const todayBounds = getSunsetBoundaries(tc.beforeNow, state.coords, state.calcSettings, tc.tz);
                assert(nextBoundary instanceof Date && nextBoundary.getTime() === civilCtx.legalMidnight.getTime() && todayBounds?.fajr instanceof Date && nextBoundary.getTime() < todayBounds.fajr.getTime(), `${tc.label}: getNextFajrBoundary must schedule legalMidnight before fajr during carried-over evening`);
              }

              // Pre-00:00 getNextFajrBoundary must include tonight's post-midnight legal midnight (Madrid, Casablanca) and exclude pre-midnight legal midnight (Baghdad)
              const preMidnightCases = [
                { label: "Madrid pre-00:00 summer", coords: { lat: 40.4168, lng: -3.7038 }, tz: "Europe/Madrid", now: new Date("2026-06-20T21:30:00Z"), expectLegalMidnight: true },
                { label: "Casablanca pre-00:00 summer", coords: { lat: 33.5731, lng: -7.5898 }, tz: "Africa/Casablanca", now: new Date("2026-06-20T22:30:00Z"), expectLegalMidnight: true },
                { label: "Baghdad pre-00:00 winter", coords: BAGHDAD_COORDS, tz: BAGHDAD_TZ, now: new Date("2026-12-20T18:30:00Z"), expectLegalMidnight: false }
              ];
              for (const tc of preMidnightCases) {
                state.coords = { ...tc.coords };
                state.location = { name: tc.label, tz: tc.tz };
                coreHooks.invalidateWorshipCache?.();
                const bounds = getSunsetBoundaries(tc.now, state.coords, state.calcSettings, tc.tz);
                const { nextMidnight } = TzDate.getCivilMidnightBoundaries(tc.now, tc.tz);
                const nextBoundary = getNextFajrBoundary(tc.now);
                if (tc.expectLegalMidnight) {
                  assert(bounds?.sunnah?.middleOfTheNight instanceof Date && nextMidnight instanceof Date && bounds.sunnah.middleOfTheNight.getTime() >= nextMidnight.getTime() && nextBoundary instanceof Date && nextBoundary.getTime() === bounds.sunnah.middleOfTheNight.getTime() && bounds?.nextFajr instanceof Date && nextBoundary.getTime() < bounds.nextFajr.getTime(), `${tc.label}: pre-00:00 getNextFajrBoundary must target tonight's post-midnight legalMidnight before nextFajr`);
                } else {
                  assert(bounds?.sunnah?.middleOfTheNight instanceof Date && nextMidnight instanceof Date && bounds.sunnah.middleOfTheNight.getTime() < nextMidnight.getTime() && nextBoundary instanceof Date && bounds?.nextFajr instanceof Date && nextBoundary.getTime() === bounds.nextFajr.getTime(), `${tc.label}: pre-00:00 getNextFajrBoundary must skip pre-midnight legalMidnight and target nextFajr`);
                }
              }

              // Standalone tracker parity when worship-engine coreHooks.resolveCivilDayScheduleContext is absent
              state.coords = { lat: 40.4168, lng: -3.7038 };
              state.location = { name: "Madrid", tz: "Europe/Madrid" };
              const parityNow = new Date("2026-06-20T22:15:00Z");
              const parityTodayHijri = resolveCivilHijriDate(parityNow);
              const parityYesterdayKey = getHijriDateKey(addHijriDays(parityTodayHijri, -1));
              const parityHist = { [parityYesterdayKey]: makeDoneDayEntry() };
              const parityLedger = normalizeQadaLedger({ autoAccrualEnabled: true });
              for (const [showAsr, showIsha] of [[false, false], [true, true]]) {
                state.showAsrFadila = showAsr;
                state.showIshaOpt = showIsha;
                coreHooks.invalidateWorshipCache?.();
                const engineCtx = resolveCivilDayScheduleContext(parityNow);
                withPatched(coreHooks, { resolveCivilDayScheduleContext: null }, () => {
                  const standalonePending = getPendingQadaAccrual(parityHist, parityLedger, parityNow);
                  assert(standalonePending.totalMissed === 0 && standalonePending.yesterdayReconcilable === false, `Standalone tracker parity (asr=${showAsr}, isha=${showIsha}) must defer yesterday before legalMidnight`);
                  const standaloneBoundary = getNextFajrBoundary(parityNow);
                  assert(standaloneBoundary instanceof Date && standaloneBoundary.getTime() === engineCtx.legalMidnight.getTime(), `Standalone tracker parity (asr=${showAsr}, isha=${showIsha}) getNextFajrBoundary must match worship-engine legalMidnight`);
                  state.trackerSelectedDateKey = null;
                  renderTrackerChecklist(parityNow);
                  const gridChildren = lmById.get("trackerObligatoryGrid").children;
                  const asrHtml = gridChildren.find(b => b.dataset.stationId === "asr")?.innerHTML || "";
                  const ishaHtml = gridChildren.find(b => b.dataset.stationId === "isha")?.innerHTML || "";
                  assert(asrHtml.includes(fmtTime(engineCtx.civilObligatoryTimes.asr)) && ishaHtml.includes(fmtTime(engineCtx.civilObligatoryTimes.isha)), `Standalone tracker parity (asr=${showAsr}, isha=${showIsha}) checklist must match worship-engine civilObligatoryTimes`);
                });
              }
              state.showAsrFadila = false;
              state.showIshaOpt = false;

              // Full post-boot renderTrackerTab must resync fajrRefreshTimerId when visible and skip when hidden
              withPatched(state.renderedTabs, { tracker: true }, () =>
                withPatched(lmDoc, { visibilityState: "visible" }, () =>
                  withTestEnv({ doc: lmDoc, timers: true }, ({ timers: rolloverTimers }) => {
                    rolloverTimers.reset();
                    lazyHooks.renderTrackerTab();
                    assert(rolloverTimers.timers.size === 1, `Visible post-boot renderTrackerTab must reschedule fajrRefreshTimerId (got ${rolloverTimers.timers.size} timers)`);
                    lmDoc.visibilityState = "hidden";
                    rolloverTimers.reset();
                    lazyHooks.renderTrackerTab();
                    assert(rolloverTimers.timers.size === 0, `Hidden post-boot renderTrackerTab must not arm fajrRefreshTimerId (got ${rolloverTimers.timers.size} timers)`);
                  })
                )
              );

              // Reconciling offset >= 2 missed days before legal midnight must not mark yesterdayKey in reconciledDates or lastReconciledDate
              state.coords = { lat: 40.4168, lng: -3.7038 };
              state.location = { name: "Madrid", tz: "Europe/Madrid" };
              coreHooks.invalidateWorshipCache?.();
              const madridSummerNow = new Date("2026-06-20T22:15:00Z");
              const madridCtx = resolveCivilDayScheduleContext(madridSummerNow);
              const madridToday = resolveCivilHijriDate(madridSummerNow);
              const madridYesterday = getHijriDateKey(addHijriDays(madridToday, -1));
              const madridMinus2 = getHijriDateKey(addHijriDays(madridToday, -2));
              const multiDayHist = {
                [madridMinus2]: makeDoneDayEntry(["subh", "dhuhr", "asr", "maghrib"]),
                [madridYesterday]: makeDoneDayEntry()
              };
              for (const action of ["confirm", "dismiss"]) {
                lmStorage.setItem(QADA_LEDGER_KEY, JSON.stringify(normalizeQadaLedger({ autoAccrualEnabled: true })));
                loadQadaLedger();
                const rec = reconcilePendingQadaAccrual(action, multiDayHist, madridSummerNow);
                assert(rec.dates.length === 1 && rec.dates[0] === madridMinus2, `reconcilePendingQadaAccrual(${action}) before legal midnight must only reconcile offset>=2 (${JSON.stringify(rec)})`);
                assert(!state.qadaLedger.reconciledDates.includes(madridYesterday) && state.qadaLedger.lastReconciledDate === madridMinus2, `reconcilePendingQadaAccrual(${action}) before legal midnight must not add yesterdayKey to reconciledDates or lastReconciledDate`);
                const afterMadridMidnight = new Date(madridCtx.legalMidnight.getTime() + 60000);
                const pendingLater = getPendingQadaAccrual(multiDayHist, state.qadaLedger, afterMadridMidnight);
                assert(pendingLater.dateKeys.length === 1 && pendingLater.dateKeys[0] === madridYesterday && pendingLater.totalMissed === 2, `After legal midnight (${action}), yesterdayKey must remain eligible and report 2 missed evening prayers`);
              }

              // Madrid DST spring-forward (2026-03-29 00:15 CET): checklist must render today's civil Maghrib (~08:55 PM), not carried-over yesterday (~07:54 PM)
              const madridDstNow = new Date("2026-03-28T23:15:00Z");
              state.coords = { lat: 40.4168, lng: -3.7038 };
              state.location = { name: "Madrid", tz: "Europe/Madrid" };
              state.trackerSelectedDateKey = null;
              state.stations = [];
              coreHooks.invalidateWorshipCache?.();
              const dstCivilCtx = resolveCivilDayScheduleContext(madridDstNow);
              assert(dstCivilCtx.isOngoingEveningBeforeLegalMidnight === true, "Madrid DST 00:15 CET must be in ongoing evening before legal midnight");
              renderTrackerChecklist(madridDstNow);
              const maghribBtn = lmById.get("trackerObligatoryGrid").children.find(b => b.dataset.stationId === "maghrib");
              const renderedMaghribHtml = maghribBtn?.innerHTML || "";
              const expectedCivilMaghrib = fmtTime(dstCivilCtx.civilObligatoryTimes.maghrib);
              const carriedMaghribSt = state.stations.find(s => s.id === "maghrib");
              const carriedMaghribTime = carriedMaghribSt ? fmtTime(carriedMaghribSt.time) : "";
              assert(Boolean(expectedCivilMaghrib) && renderedMaghribHtml.includes(expectedCivilMaghrib) && !renderedMaghribHtml.includes(carriedMaghribTime), `Madrid DST checklist must show today's civil Maghrib (${expectedCivilMaghrib}) instead of carried-over (${carriedMaghribTime}); got "${renderedMaghribHtml}"`);
            }
          );
        }
      }
    );
  }

  return validatorResult(
    "tracker",
    errors,
    "Tracker past-day navigation, prayer-time freshness, Qada zero-state/projections/strict import, Qada reset/undo, and excused-day pause/streak/accrual verified"
  );
}

// --- Unified Backup Validator ---

export async function validateBackupUnified() {
  const { errors, assert } = createAssert();

  const ls = createMockStorage();
  const ss = createMockStorage();

  await withMockEnv(
    {
      storage: ls,
      globals: { sessionStorage: ss }
    },
    async () => {
    const readLsJson = (key, fallback = null) => {
      const raw = ls.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    };
    const makeBackupEnvelope = (data, extra = {}) =>
      validateAndNormalizeBackupEnvelope({ app: "amli", schemaVersion: 1, ...extra, data });
    const restoreValidated = (validated, mode = "replace", { rehydrate = true } = {}) => {
      applyBackupRestore(validated, mode);
      if (rehydrate) rehydrateAppStateAfterImport();
      return validated;
    };
    const restoreBackupData = (data, mode = "merge", { rehydrate = true, extra = {} } = {}) =>
      restoreValidated(makeBackupEnvelope(data, extra), mode, { rehydrate });
    const LONDON_LOC = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "catalog" };

    // 1. Allowlist & export check
    assert(BACKUP_ALLOWED_KEYS.includes(QADA_LEDGER_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_qada_ledger");
    assert(BACKUP_ALLOWED_KEYS.includes(TIMER_FILTERS_STORAGE_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_timer_filters_v1");
    assert(BACKUP_ALLOWED_KEYS.includes(RECENT_SEARCHES_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_recent_searches_v1");
    assert(!BACKUP_ALLOWED_KEYS.includes(BACKUP_ROLLBACK_SESSION_KEY), "Rollback session key must not be in BACKUP_ALLOWED_KEYS");
    assert(!BACKUP_ALLOWED_KEYS.includes(LINKED_BACKUP_UPDATED_AT_KEY), "Linked backup updatedAt key must not be in BACKUP_ALLOWED_KEYS");
    assert(!BACKUP_ALLOWED_KEYS.includes("mafatih_recent_reads"), "Obsolete mafatih_recent_reads must not be in BACKUP_ALLOWED_KEYS");
    assert(!BACKUP_ALLOWED_KEYS.includes("mafatih_daily_log"), "Obsolete mafatih_daily_log must not be in BACKUP_ALLOWED_KEYS");

    // Older backup envelopes containing obsolete mafatih_recent_reads / mafatih_daily_log import cleanly
    const legacyObsoleteValidated = makeBackupEnvelope({
      mafatih_recent_reads: [{ id: 10, updatedAt: 1700000000000 }],
      mafatih_daily_log: { "1448-07-01": { fajr: { done: 1, total: 1 } } },
      mafatih_theme: "dark"
    }, { exportedAt: "2026-12-13T12:00:00Z" });
    assert(legacyObsoleteValidated.data.mafatih_theme === "dark", "Valid keys must survive alongside obsolete keys");
    assert(!Object.hasOwn(legacyObsoleteValidated.data, "mafatih_recent_reads"), "Obsolete mafatih_recent_reads must be omitted during normalization");
    assert(!Object.hasOwn(legacyObsoleteValidated.data, "mafatih_daily_log"), "Obsolete mafatih_daily_log must be omitted during normalization");

    const sampleQada = {
      counts: { subh: 10, dhuhr: 8, asr: 6, maghrib: 4, isha: 2, ayat: 1, fasting: 5 },
      baselines: { subh: 20, dhuhr: 20, asr: 20, maghrib: 20, isha: 20, ayat: 2, fasting: 10 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "1448-07-01",
      reconciledDates: ["1448-06-29", "1448-07-01"]
    };
    const sampleTimers = {
      nightPrayer: false,
      nawafil: false,
      taqibat: true,
      adhkar: false,
      nightPrayerBeforeNawafil: false
    };
    const sampleSearches = ["دعاء كميل", "زيارة عاشوراء", "دعاء كميل", "مناجاة التائبين"];

    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(sampleQada));
    ls.setItem(TIMER_FILTERS_STORAGE_KEY, JSON.stringify(sampleTimers));
    ls.setItem(RECENT_SEARCHES_KEY, JSON.stringify(sampleSearches));
    ls.setItem("mafatih_theme", "dark");

    const exported = buildBackupEnvelope(new Date("2026-12-13T12:00:00Z"));
    assert(exported.schemaVersion === 1, `Expected schemaVersion 1, got ${exported.schemaVersion}`);
    assert(Boolean(exported.data[QADA_LEDGER_KEY]), "Exported envelope missing mafatih_qada_ledger");
    assert(Boolean(exported.data[TIMER_FILTERS_STORAGE_KEY]), "Exported envelope missing mafatih_timer_filters_v1");
    assert(Array.isArray(exported.data[RECENT_SEARCHES_KEY]), "Exported envelope missing mafatih_recent_searches_v1");
    assert(!Object.hasOwn(exported.data, BACKUP_ROLLBACK_SESSION_KEY), "Rollback key leaked into export");

    // 2. Normalization bounds check
    const oversizedDates = [];
    for (let i = 1; i <= 140; i++) {
      const m = String(Math.floor((i - 1) / 28) + 1).padStart(2, "0");
      const d = String(((i - 1) % 28) + 1).padStart(2, "0");
      oversizedDates.push(`1447-${m}-${d}`);
    }
    const oversizedLog = Array.from({ length: 28 }, (_, idx) => ({
      type: "step",
      at: `2026-12-01T00:${String(idx).padStart(2, "0")}:00.000Z`,
      prevCounts: { subh: idx },
      prevBaselines: { subh: idx },
      prevDailyPace: 1
    }));
    const rawNoisyEnvelope = {
      app: "amli",
      schemaVersion: 1,
      exportedAt: "2026-12-13T12:00:00Z",
      data: {
        [QADA_LEDGER_KEY]: {
          counts: { subh: -5, dhuhr: 3.9, asr: 2, maghrib: 0, isha: 0, ayat: 0, fasting: 4 },
          baselines: { subh: -1, dhuhr: 10, asr: 5, maghrib: 0, isha: 0, ayat: 0, fasting: 4 },
          dailyPace: 99,
          recentLog: oversizedLog,
          reconciledDates: oversizedDates
        },
        [TIMER_FILTERS_STORAGE_KEY]: {
          nawafil: false,
          nightPrayer: false,
          taqibat: "yes",
          adhkar: false
        },
        [RECENT_SEARCHES_KEY]: [
          "دعاء 1", "دعاء 2", "دعاء 3", "دعاء 4", "دعاء 5",
          "دعاء 6", "دعاء 7", "دعاء 8", "دعاء 9", "دعاء 10", "دعاء 1"
        ]
      }
    };
    const normValidated = validateAndNormalizeBackupEnvelope(rawNoisyEnvelope);
    const normQada = normValidated.data[QADA_LEDGER_KEY];
    assert(normQada.counts.subh === 0, `Negative Qada count should clamp to 0, got ${normQada.counts.subh}`);
    assert(normQada.counts.dhuhr === 3, `Float Qada count should floor to 3, got ${normQada.counts.dhuhr}`);
    assert(normQada.recentLog.length === 20, `recentLog should trim to 20, got ${normQada.recentLog.length}`);
    assert(normQada.reconciledDates.length === 120, `reconciledDates should trim to 120, got ${normQada.reconciledDates.length}`);
    assert(normValidated.counts.qadaRemainingTotal === 9, `Expected qadaRemainingTotal 9, got ${normValidated.counts.qadaRemainingTotal}`);
    assert(normValidated.data[TIMER_FILTERS_STORAGE_KEY].taqibat === true, "Invalid timer filter boolean should default to true");
    assert(normValidated.data[TIMER_FILTERS_STORAGE_KEY].adhkar === false, "Boolean false timer filter should persist");
    assert(normValidated.data[RECENT_SEARCHES_KEY].length === 8, `Recent searches should cap at 8, got ${normValidated.data[RECENT_SEARCHES_KEY].length}`);

    // 3. Replace mode clears omitted Qada, timer filters, and recent searches + rehydrates + rollback undo
    const minimalBackup = restoreBackupData({ mafatih_theme: "light" }, "replace", { extra: { exportedAt: "2026-12-13T12:00:00Z" } });
    assert(ls.getItem(QADA_LEDGER_KEY) === null, "Replace mode must clear mafatih_qada_ledger when omitted");
    assert(ls.getItem(TIMER_FILTERS_STORAGE_KEY) === null, "Replace mode must clear mafatih_timer_filters_v1 when omitted");
    assert(ls.getItem(RECENT_SEARCHES_KEY) === null, "Replace mode must clear mafatih_recent_searches_v1 when omitted");
    assert(getQadaTotalCount(state.qadaLedger) === 0, "rehydrateAppStateAfterImport must reset state.qadaLedger after replace clear");
    assert(state.recentSearches.length === 0, "rehydrateAppStateAfterImport must reset state.recentSearches after replace clear");
    assert(ss.getItem(BACKUP_ROLLBACK_SESSION_KEY) !== null, "Pre-restore rollback snapshot must be saved in sessionStorage");

    // Rollback undo must restore all pre-restore keys and state
    const rolledBack = restorePreRestoreSnapshot();
    assert(rolledBack === true, "restorePreRestoreSnapshot should return true");
    assert(getQadaTotalCount(state.qadaLedger) === 36, `Rollback undo should restore Qada total 36, got ${getQadaTotalCount(state.qadaLedger)}`);
    assert(state.timerFilters.adhkar === false, "Rollback undo should restore timerFilters.adhkar === false");
    assert(state.recentSearches.length === 3, `Rollback undo should restore 3 unique recent searches, got ${state.recentSearches.length}`);
    assert(ss.getItem(BACKUP_ROLLBACK_SESSION_KEY) === null, "Rollback snapshot should clear after undo");

    // 3b. Rollback undo must flush and discard pending debounced worship-history and tasbih writes
    {
      const testDayKey = getIslamicDayKey();
      const fastingTargetStatus = getFastingDayRuling(testDayKey) === "prohibited" ? "not_fasted" : "fasted";
      const seededHistory = {
        [testDayKey]: {
          stations: { subh: { done: true, steps: ["subh"] } },
          dhikrTotal: 0,
          tasbihSessions: 0,
          fasting: "",
          excused: false
        }
      };
      const seededTasbih = {
        presetId: "zahra",
        stage: 1,
        count: 12,
        completed: false,
        customTarget: 33,
        haptic: true,
        sound: false,
        fullAreaTap: false,
        presetProgress: { zahra: { stage: 1, count: 12, completed: false } },
        customPresets: []
      };

      ls.setItem(WORSHIP_HISTORY_KEY, JSON.stringify(seededHistory));
      ls.setItem(TASBIH_STATE_KEY, JSON.stringify(seededTasbih));
      loadWorshipHistory();
      loadTasbihState();

      const preRestoreHistoryRaw = ls.getItem(WORSHIP_HISTORY_KEY);
      const preRestoreTasbihRaw = ls.getItem(TASBIH_STATE_KEY);

      const timerScheduler = createFakeTimerScheduler();
      const pendingTimers = timerScheduler.timers;

      withMockEnv(
        {
          globals: {
            setTimeout: timerScheduler.setTimeout,
            clearTimeout: timerScheduler.clearTimeout
          },
          coreHooks: {
            scheduleNextSunsetRollover: () => {}
          },
          lazyHooks: {
            scheduleLinkedBackupAutoSync: () => {}
          }
        },
        () => {
          restoreValidated(minimalBackup, "replace");

          // Queue debounced post-restore mutations across all worship-history queues and tasbih state
          syncStationToWorshipHistory(testDayKey, "dhuhr", { done: true, steps: ["dhuhr"] });
          setWorshipDayFastingStatus(testDayKey, fastingTargetStatus);
          setWorshipDayExcused(testDayKey, true);
          recordWorshipDhikr(5, false);
          state.tasbih.presetId = "salawat";
          state.tasbih.stage = 0;
          state.tasbih.count = 27;
          markTasbihDirtyFields("presetId", "stage", "count");
          scheduleTasbihStateSave();

          assert(pendingTimers.size >= 2, `Expected pending debounce timers for worship-history and tasbih before rollback, got ${pendingTimers.size}`);

          const rollbackWithPending = restorePreRestoreSnapshot();
          assert(rollbackWithPending === true, "restorePreRestoreSnapshot with pending debounced writes should return true");
          assert(pendingTimers.size === 0, `Rollback must clear all pending debounce timers, still active: ${pendingTimers.size}`);

          const restoredHistoryRaw = ls.getItem(WORSHIP_HISTORY_KEY);
          const restoredTasbihRaw = ls.getItem(TASBIH_STATE_KEY);
          assert(restoredHistoryRaw === preRestoreHistoryRaw, `Rollback localStorage worshipHistory must match pre-restore snapshot (got ${restoredHistoryRaw})`);
          assert(restoredTasbihRaw === preRestoreTasbihRaw, `Rollback localStorage tasbihState must match pre-restore snapshot (got ${restoredTasbihRaw})`);

          const restoredDay = state.worshipHistory?.[testDayKey];
          assert(restoredDay?.stations?.subh?.done === true, "Rollback state.worshipHistory must preserve pre-restore subh completion");
          assert(!restoredDay?.stations?.dhuhr, "Rollback state.worshipHistory must not replay post-restore dhuhr edit");
          assert((restoredDay?.fasting || "") === "", `Rollback state.worshipHistory must not replay post-restore fasting edit (got "${restoredDay?.fasting}")`);
          assert(restoredDay?.excused !== true, "Rollback state.worshipHistory must not replay post-restore excused edit");
          assert((Number(restoredDay?.dhikrTotal) || 0) === 0, `Rollback state.worshipHistory must not replay post-restore dhikr edit (got ${restoredDay?.dhikrTotal})`);
          assert(state.tasbih?.presetId === "zahra" && state.tasbih?.stage === 1 && state.tasbih?.count === 12,
            `Rollback state.tasbih must match pre-restore snapshot (got ${state.tasbih?.presetId}/${state.tasbih?.stage}/${state.tasbih?.count})`);

          // Missing snapshot must return false without flushing pending debounced mutations
          syncStationToWorshipHistory(testDayKey, "asr", { done: true, steps: ["asr"] });
          assert(pendingTimers.size === 1, "Expected pending worship-history timer before missing-snapshot rollback");
          assert(restorePreRestoreSnapshot() === false, "restorePreRestoreSnapshot with no snapshot must return false");
          assert(pendingTimers.size === 1, "Missing-snapshot rollback must not flush pending debounce timer");
          assert(!JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}")?.[testDayKey]?.stations?.asr, "Missing-snapshot rollback must not flush queued edits to localStorage");
          flushPendingTasbihPersistence();

          // Fallback when coreHooks.flushPendingTasbihPersistence is unavailable still flushes tasbih timers
          ls.setItem(WORSHIP_HISTORY_KEY, preRestoreHistoryRaw);
          ls.setItem(TASBIH_STATE_KEY, preRestoreTasbihRaw);
          loadWorshipHistory();
          loadTasbihState();
          withMockEnv(
            { coreHooks: { flushPendingTasbihPersistence: undefined } },
            () => {
              restoreValidated(minimalBackup, "replace");
              state.tasbih.presetId = "salawat";
              state.tasbih.count = 19;
              markTasbihDirtyFields("presetId", "count");
              scheduleTasbihStateSave();
              assert(pendingTimers.size === 1, "Expected pending tasbih timer before fallback rollback");
              assert(restorePreRestoreSnapshot() === true, "Fallback rollback without flushPendingTasbihPersistence should return true");
              assert(pendingTimers.size === 0, "Fallback rollback must still clear pending tasbih timer via flushTasbihStateSave");
              assert(ls.getItem(TASBIH_STATE_KEY) === preRestoreTasbihRaw && state.tasbih?.presetId === "zahra" && state.tasbih?.count === 12,
                "Fallback rollback must restore exact pre-restore tasbih state");
            }
          );
        }
      );

      // Clean up seeded worship/tasbih keys so downstream assertions start from original state
      ls.removeItem(WORSHIP_HISTORY_KEY);
      ls.removeItem(TASBIH_STATE_KEY);
      loadWorshipHistory();
      loadTasbihState();
    }

    // 4. Merge mode safety: empty incoming Qada preserves local non-empty balances
    restoreBackupData({ [QADA_LEDGER_KEY]: createEmptyQadaLedger({ reconciledDates: ["1448-07-02"] }) }, "merge");
    assert(getQadaTotalCount(state.qadaLedger) === 36, "Merge with empty incoming Qada must preserve local non-empty Qada balances");
    assert(state.qadaLedger.reconciledDates.includes("1448-07-02") && state.qadaLedger.reconciledDates.includes("1448-07-01"), "Merge must union reconciledDates");

    // Merge with non-empty incoming Qada does NOT double-count and records pre-merge snapshot
    restoreBackupData({
      [QADA_LEDGER_KEY]: createEmptyQadaLedger({
        counts: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, fasting: 2 },
        baselines: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, fasting: 5 },
        dailyPace: 3,
        reconciledDates: ["1448-07-03"]
      }),
      [RECENT_SEARCHES_KEY]: ["دعاء الجوشن", "دعاء الندبة", "زيارة آل ياسين", "دعاء العهد", "دعاء الصباح", "دعاء التوسل", "دعاء كميل"]
    }, "merge");
    assert(state.qadaLedger.counts.subh === 5, `Merge must not double-count Qada (expected subh=5, got ${state.qadaLedger.counts.subh})`);
    assert(state.qadaLedger.recentLog.length >= 1 && state.qadaLedger.recentLog[state.qadaLedger.recentLog.length - 1].type === "backup_merge", "Merge must record pre-merge snapshot in recentLog");
    assert(state.recentSearches.length === 8, `Merged recent searches should deduplicate and cap at 8, got ${state.recentSearches.length}`);

    // 4b. Location & calculation settings merge reconciliation, rollback, and post-import invalidations
    const tehranCalcSettings = {
      method: "Tehran",
      customAngles: { fajr: 17.7, maghrib: 4.5, isha: 14 },
      highLatitudeRule: "recommended",
      madhab: "Shafi",
      adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 }
    };
    const existingUnifiedLocCalc = {
      version: 1,
      ...BAGHDAD_LOCATION,
      source: "catalog",
      onlineGeocodingEnabled: false,
      ...tehranCalcSettings
    };
    ls.setItem(LOCATION_SETTINGS_KEY, JSON.stringify(existingUnifiedLocCalc));
    ls.setItem(LOCATION_STORAGE_KEY, JSON.stringify({ ...BAGHDAD_LOCATION, source: "catalog" }));
    ls.setItem(CALC_SETTINGS_KEY, JSON.stringify({
      version: 1,
      ...tehranCalcSettings
    }));

    // 4b-i. Legacy location + calc merge over existing unified record (including unbounded adjustments)
    restoreBackupData({
      [LOCATION_STORAGE_KEY]: LONDON_LOC,
      [CALC_SETTINGS_KEY]: { method: "Jafari", highLatitudeRule: "TwilightAngle", madhab: "Shafi", adjustments: { fajr: 45, maghrib: -120 } }
    }, "merge");
    assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London",
      `Legacy-over-unified merge must update active location to London/Europe/London, got ${state.location.cityAr}/${state.location.tz}`);
    assert(state.calcSettings.method === "Jafari" && state.calcSettings.highLatitudeRule === "TwilightAngle",
      `Legacy-over-unified merge must update calcSettings to Jafari/TwilightAngle, got ${state.calcSettings.method}/${state.calcSettings.highLatitudeRule}`);
    assert(state.calcSettings.adjustments.fajr === 45 && state.calcSettings.adjustments.maghrib === -120,
      `Legacy-over-unified merge must preserve unbounded minute adjustments (got fajr=${state.calcSettings.adjustments.fajr}, maghrib=${state.calcSettings.adjustments.maghrib})`);
    assert(state.onlineGeocodingEnabled === false,
      "Legacy-over-unified merge must preserve existing onlineGeocodingEnabled=false");
    const syncedUnifiedAfterLegacy = readLsJson(LOCATION_SETTINGS_KEY);
    const syncedLegacyLocAfterLegacy = readLsJson(LOCATION_STORAGE_KEY);
    const syncedLegacyCalcAfterLegacy = readLsJson(CALC_SETTINGS_KEY);
    assert(syncedUnifiedAfterLegacy?.cityAr === "لندن" && syncedUnifiedAfterLegacy?.tz === "Europe/London" && syncedUnifiedAfterLegacy?.method === "Jafari" && syncedUnifiedAfterLegacy?.onlineGeocodingEnabled === false,
      "Legacy-over-unified merge must reconcile and write mafatih_location_settings");
    assert(syncedLegacyLocAfterLegacy?.cityAr === "لندن" && syncedLegacyLocAfterLegacy?.tz === "Europe/London",
      "Legacy-over-unified merge must keep mafatih_location synchronized");
    assert(syncedLegacyCalcAfterLegacy?.method === "Jafari" && syncedLegacyCalcAfterLegacy?.adjustments?.fajr === 45,
      "Legacy-over-unified merge must keep mafatih_calc_settings synchronized");
    // Simulated reload
    hydrateSavedLocationState();
    const reloadedCalc = readCalcSettings();
    assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London" && reloadedCalc.method === "Jafari" && reloadedCalc.adjustments.maghrib === -120,
      "Reconciled location and calc settings must persist after simulated reload");

    // 4b-ii. Rollback restores exact pre-restore unified and legacy keys
    const locRollbackOk = restorePreRestoreSnapshot();
    assert(locRollbackOk === true, "restorePreRestoreSnapshot after location/calc merge should return true");
    assert(state.location.cityAr === "بغداد" && state.location.tz === "Asia/Baghdad",
      `Rollback must restore Baghdad/Asia/Baghdad, got ${state.location.cityAr}/${state.location.tz}`);
    assert(state.calcSettings.method === "Tehran",
      `Rollback must restore calc method Tehran, got ${state.calcSettings.method}`);
    assert(readLsJson(LOCATION_SETTINGS_KEY, {}).cityAr === "بغداد" &&
      readLsJson(LOCATION_STORAGE_KEY, {}).cityAr === "بغداد" &&
      readLsJson(CALC_SETTINGS_KEY, {}).method === "Tehran",
      "Rollback must restore mafatih_location_settings, mafatih_location, and mafatih_calc_settings");

    // 4b-iii. Partial unified merge preserves untouched sibling location and calc fields
    restoreBackupData({ [LOCATION_SETTINGS_KEY]: { version: 1, onlineGeocodingEnabled: true } }, "merge");
    assert(state.onlineGeocodingEnabled === true,
      "Partial unified merge must update onlineGeocodingEnabled=true");
    assert(state.location.cityAr === "بغداد" && state.location.tz === "Asia/Baghdad",
      `Partial unified merge must preserve existing location Baghdad, got ${state.location.cityAr}/${state.location.tz}`);
    assert(state.calcSettings.method === "Tehran",
      `Partial unified merge must preserve existing calc method Tehran, got ${state.calcSettings.method}`);
    const unifiedAfterPartial = readLsJson(LOCATION_SETTINGS_KEY, {});
    assert(unifiedAfterPartial.cityAr === "بغداد" && unifiedAfterPartial.method === "Tehran" && unifiedAfterPartial.onlineGeocodingEnabled === true,
      "Partial unified merge must keep sibling location and calc fields in mafatih_location_settings");

    // 4b-iv. Incoming unified fields take precedence over incoming legacy keys for same field group while omitted group falls back to incoming legacy
    restoreBackupData({
      [LOCATION_SETTINGS_KEY]: { version: 1, method: "Karachi" },
      [LOCATION_STORAGE_KEY]: LONDON_LOC,
      [CALC_SETTINGS_KEY]: { method: "Jafari" }
    }, "merge");
    assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London",
      "Omitted location in incoming unified record must fall back to incoming legacy mafatih_location");
    assert(state.calcSettings.method === "Karachi",
      `Incoming unified method must take precedence over incoming legacy mafatih_calc_settings (got ${state.calcSettings.method})`);

    // 4b-iva. Replace-mode restore of unified-only backup mirrors LOCATION_SETTINGS_KEY, LOCATION_STORAGE_KEY, and CALC_SETTINGS_KEY
    restoreBackupData({
      [LOCATION_SETTINGS_KEY]: {
        version: 1, lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad",
        source: "catalog", onlineGeocodingEnabled: false, method: "Tehran",
        highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 12, maghrib: -5 }
      }
    }, "replace");
    const repUnified = readLsJson(LOCATION_SETTINGS_KEY);
    const repLegacyLoc = readLsJson(LOCATION_STORAGE_KEY);
    const repLegacyCalc = readLsJson(CALC_SETTINGS_KEY);
    assert(repUnified?.cityAr === "النجف" && repUnified?.method === "Tehran" && repUnified?.onlineGeocodingEnabled === false,
      "Replace-mode unified-only restore must write normalized mafatih_location_settings");
    assert(repLegacyLoc?.cityAr === "النجف" && repLegacyLoc?.tz === "Asia/Baghdad",
      "Replace-mode unified-only restore must mirror mafatih_location");
    assert(repLegacyCalc?.method === "Tehran" && repLegacyCalc?.adjustments?.fajr === 12 && repLegacyCalc?.adjustments?.maghrib === -5,
      "Replace-mode unified-only restore must mirror mafatih_calc_settings");
    assert(state.location.cityAr === "النجف" && state.calcSettings.method === "Tehran",
      `Replace-mode unified-only restore must rehydrate active location/calcSettings (got ${state.location?.cityAr}/${state.calcSettings?.method})`);

    // Replace-mode restore omitting all LOCATION_CALC_GROUP_KEYS leaves all three keys + legacy coord keys cleared (null)
    const seededLegacyCoords = JSON.stringify(BAGHDAD_LOCATION);
    ls.setItem(LEGACY_COORDS_KEY, seededLegacyCoords);
    ls.setItem(LEGACY_COORDS_SOURCE_KEY, "manual");
    restoreBackupData({ mafatih_theme: "dark" }, "replace");
    assert(ls.getItem(LOCATION_SETTINGS_KEY) === null && ls.getItem(LOCATION_STORAGE_KEY) === null && ls.getItem(CALC_SETTINGS_KEY) === null && ls.getItem(LEGACY_COORDS_KEY) === null && ls.getItem(LEGACY_COORDS_SOURCE_KEY) === null, "Replace-mode restore omitting location/calc keys must leave primary and legacy coordinate keys cleared (null)");
    assert(state.coords === null && state.locationStatus === "failed", `Replace-mode restore without location must leave coords=null and locationStatus='failed' (got coords=${JSON.stringify(state.coords)}, status=${state.locationStatus})`);
    // Restore previous Najaf/Tehran state + legacy coords via rollback
    assert(restorePreRestoreSnapshot() === true, "Rollback after omitted-group replace restore must succeed");
    assert(readLsJson(CALC_SETTINGS_KEY)?.method === "Tehran", "Rollback must restore mirrored mafatih_calc_settings");
    assert(ls.getItem(LEGACY_COORDS_KEY) === seededLegacyCoords && ls.getItem(LEGACY_COORDS_SOURCE_KEY) === "manual", "Rollback must restore pre-restore LEGACY_COORDS_KEY and LEGACY_COORDS_SOURCE_KEY");
    assert(state.locationStatus === "resolved", `Rollback of valid location must preserve locationStatus='resolved' (got ${state.locationStatus})`);

    // Standalone Qada replace restore must preserve legacy coordinate keys
    restoreValidated(validateAndNormalizeBackupEnvelope({
      version: 1,
      exportedAt: new Date().toISOString(),
      ...createEmptyQadaLedger({ counts: { subh: 2 }, sameBaselines: true })
    }), "replace", { rehydrate: false });
    assert(ls.getItem(LEGACY_COORDS_KEY) === seededLegacyCoords && ls.getItem(LEGACY_COORDS_SOURCE_KEY) === "manual", "Standalone Qada replace restore must preserve LEGACY_COORDS_KEY and LEGACY_COORDS_SOURCE_KEY");
    assert(restorePreRestoreSnapshot() === true, "Rollback after standalone Qada replace restore must succeed");

    // Legacy "default" location replace restore must set locationStatus="failed", clear dataset.locResolving, and remove data-sk
    {
      const { doc: locDoc, docEl: locDocEl, byId: locById } = createMockDocument({
        page: "settings",
        elements: ["settingsLocationSummary", "settingsCalcMethodSummary"]
      });
      const summaryEl = locById.get("settingsLocationSummary");
      locDocEl.dataset.locResolving = "1";
      summaryEl.setAttribute("data-sk", "");
      withMockEnv(
        {
          preset: "location",
          dom: { doc: locDoc },
          stateKeys: ["locationStatus"]
        },
        () => {
          restoreBackupData({
            mafatih_theme: "dark",
            [LOCATION_STORAGE_KEY]: { lat: 31.8359, lng: 47.1448, cityAr: "العمارة", countryAr: "العراق", tz: "Asia/Baghdad", source: "default" }
          }, "replace");
          assert(state.coords === null, "Legacy 'default' replace restore must not resurrect coordinates");
          assert(state.locationStatus === "failed", `Legacy 'default' replace restore must set locationStatus='failed' (got ${state.locationStatus})`);
          assert(locDocEl.dataset.locResolving === undefined, `Legacy 'default' replace restore must clear dataset.locResolving (got ${locDocEl.dataset.locResolving})`);
          assert(!summaryEl.hasAttribute("data-sk"), "Legacy 'default' replace restore must remove data-sk from #settingsLocationSummary");
          assert(restorePreRestoreSnapshot() === true, "Rollback after legacy default replace restore must succeed");
        }
      );
    }

    // 4b-v. Post-import rehydration invalidations: caches, sunset rollover, tracker date, dirty tabs, open monthly timetable modal
    let invalidateWorshipCalls = 0;
    let dayMatchClearCalls = 0;
    let clearMonthlyCacheCalls = 0;
    let sunsetRolloverCalls = 0;
    let monthlyRenderCalls = 0;
    const origDayMatchClear = coreHooks.dayMatchCache.clear.bind(coreHooks.dayMatchCache);
    withMockEnv(
      {
        stateKeys: ["activeTab", "activeModal", "trackerSelectedDateKey", "dirtyTabs"],
        coreHooks: {
          invalidateWorshipCache: () => { invalidateWorshipCalls += 1; },
          dayMatchCache: {
            clear: () => {
              dayMatchClearCalls += 1;
              origDayMatchClear();
            }
          },
          getNextSunsetBoundary: () => { sunsetRolloverCalls += 1; return null; }
        },
        lazyHooks: {
          clearMonthlyTimetableCache: () => { clearMonthlyCacheCalls += 1; },
          renderMonthlyTimetableBody: () => { monthlyRenderCalls += 1; }
        }
      },
      () => {
        state.activeTab = "settings";
        state.trackerSelectedDateKey = "1448-07-01";
        state.dirtyTabs.tracker = false;
        state.dirtyTabs.library = false;
        state.dirtyTabs.calendar = false;
        state.activeModal = { isMonthlyTimetable: true };

        rehydrateAppStateAfterImport();

        assert(invalidateWorshipCalls >= 1, `rehydrateAppStateAfterImport must invoke coreHooks.invalidateWorshipCache (got ${invalidateWorshipCalls})`);
        assert(dayMatchClearCalls >= 1, `rehydrateAppStateAfterImport must invoke coreHooks.dayMatchCache.clear (got ${dayMatchClearCalls})`);
        assert(clearMonthlyCacheCalls >= 1, `rehydrateAppStateAfterImport must invoke lazyHooks.clearMonthlyTimetableCache (got ${clearMonthlyCacheCalls})`);
        assert(sunsetRolloverCalls >= 1, `rehydrateAppStateAfterImport must invoke scheduleNextSunsetRollover (got ${sunsetRolloverCalls})`);
        assert(monthlyRenderCalls >= 1, `rehydrateAppStateAfterImport must refresh open monthly timetable modal (got ${monthlyRenderCalls})`);
        assert(state.trackerSelectedDateKey === null, `rehydrateAppStateAfterImport must reset state.trackerSelectedDateKey to null (got ${state.trackerSelectedDateKey})`);
        assert(state.dirtyTabs.tracker === true && state.dirtyTabs.library === true && state.dirtyTabs.calendar === true,
          `rehydrateAppStateAfterImport must mark inactive dirtyTabs (got ${JSON.stringify(state.dirtyTabs)})`);
      }
    );

    // 5. Standalone Qada JSON adaptation in Settings
    const standaloneJson = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      ...createEmptyQadaLedger({
        counts: { subh: 12, dhuhr: 12, asr: 12, maghrib: 12, isha: 12, ayat: 3, fasting: 7 },
        baselines: { subh: 15, dhuhr: 15, asr: 15, maghrib: 15, isha: 15, ayat: 3, fasting: 10 },
        dailyPace: 2
      })
    }, null, 2);
    const adapted = validateAndNormalizeBackupEnvelope(JSON.parse(standaloneJson));
    assert(adapted.isStandaloneQada === true, "Standalone Qada JSON must be detected");
    assert(adapted.counts.totalKeys === 1 && Boolean(adapted.data[QADA_LEDGER_KEY]), "Standalone Qada JSON must adapt to single-key mafatih_qada_ledger envelope");
    assert(adapted.counts.qadaRemainingTotal === 70, `Standalone Qada preview total should be 70, got ${adapted.counts.qadaRemainingTotal}`);

    // 6. Tracker standalone Qada import records undo snapshot
    loadQadaLedger();
    const beforeImportSubh = state.qadaLedger.counts.subh;
    const importRes = importQadaLedgerJson(standaloneJson);
    assert(importRes.ok === true, `importQadaLedgerJson should succeed: ${importRes.error || ""}`);
    assert(state.qadaLedger.counts.subh === 12, "importQadaLedgerJson should apply incoming subh=12");
    assert(state.qadaLedger.recentLog.length >= 1, "importQadaLedgerJson must record undo snapshot");
    const undone = undoQadaAction();
    assert(Boolean(undone), "undoQadaAction should revert importQadaLedgerJson");
    assert(state.qadaLedger.counts.subh === beforeImportSubh, `undoQadaAction should restore subh=${beforeImportSubh}, got ${state.qadaLedger.counts.subh}`);

    // 7. Encrypted backup v2 (600,000 PBKDF2 + AES-GCM AAD) & v1 backward-compatibility tests
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && cryptoApi.subtle) {
      const b64uDecode = s => {
        const norm = s.replace(/-/g, "+").replace(/_/g, "/");
        const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
        return Uint8Array.from(Buffer.from(norm + pad, "base64"));
      };
      const b64uEncode = bytes => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

      const testEnv = {
        app: "amli",
        schemaVersion: 1,
        data: { mafatih_hijri_offset: -1 }
      };
      const encPass = "amli-v2-strong-passphrase";
      const encodedV2 = await encodePortableBackupCode(testEnv, encPass);
      assert(encodedV2.encrypted === true && encodedV2.code.startsWith("AMLI1:ENC:"), "encodePortableBackupCode must emit AMLI1:ENC: code");
      const packedV2 = b64uDecode(encodedV2.code.slice("AMLI1:ENC:".length));
      assert(packedV2[0] === 2, `Newly encrypted backup must use envelope version 2 (got ${packedV2[0]})`);

      // v2 round-trip
      const decodedV2 = await decodePortableBackupCode(encodedV2.code, encPass);
      assert(decodedV2.needsPassphrase === false && decodedV2.envelope?.data?.mafatih_hijri_offset === -1, "v2 encrypted backup round-trip must succeed");

      // 100k-iteration PBKDF2 helper for v2 rejection and v1 backward-compatibility tests
      const derive100kKey = async (salt, usage) => {
        const km = await cryptoApi.subtle.importKey("raw", new TextEncoder().encode(encPass), "PBKDF2", false, ["deriveKey"]);
        return cryptoApi.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, km, { name: "AES-GCM", length: 256 }, false, [usage]);
      };
      let decryptedWith100k;
      try {
        const key100k = await derive100kKey(packedV2.subarray(2, 18), "decrypt");
        await cryptoApi.subtle.decrypt({ name: "AES-GCM", iv: packedV2.subarray(18, 30), additionalData: packedV2.subarray(0, 18) }, key100k, packedV2.subarray(30));
        decryptedWith100k = true;
      } catch {
        decryptedWith100k = false;
      }
      assert(decryptedWith100k === false, "100,000-iteration PBKDF2 key must NOT decrypt v2 backup ciphertext");

      // Tampered v2 header checks (reserved flag bit, compression flag bit, version downgrade, salt flip, truncation)
      const tamperCases = [
        ["reserved flag bit", b => { b[1] ^= 0x80; return b; }],
        ["compression flag bit", b => { b[1] ^= 0x01; return b; }],
        ["version downgrade to 1", b => { b[0] = 1; return b; }],
        ["unsupported version 99", b => { b[0] = 99; return b; }],
        ["salt byte flip", b => { b[2] ^= 0x01; return b; }],
        ["truncated payload", b => b.slice(0, 32)]
      ];
      for (const [label, mutate] of tamperCases) {
        const mutated = mutate(new Uint8Array(packedV2));
        let failed = false;
        try { await decodePortableBackupCode("AMLI1:ENC:" + b64uEncode(mutated), encPass); } catch { failed = true; }
        assert(failed === true, `Tampered v2 backup (${label}) must be rejected`);
      }

      // v1 backward-compatible decryption (100,000 iterations, no AAD)
      const v1PlainBytes = new TextEncoder().encode(JSON.stringify(testEnv));
      const v1Salt = cryptoApi.getRandomValues(new Uint8Array(16));
      const v1Iv = cryptoApi.getRandomValues(new Uint8Array(12));
      const v1Key = await derive100kKey(v1Salt, "encrypt");
      const v1Ct = new Uint8Array(await cryptoApi.subtle.encrypt({ name: "AES-GCM", iv: v1Iv }, v1Key, v1PlainBytes));
      const packedV1 = new Uint8Array(30 + v1Ct.length);
      packedV1[0] = 1; packedV1[1] = 0; // uncompressed
      packedV1.set(v1Salt, 2); packedV1.set(v1Iv, 18); packedV1.set(v1Ct, 30);
      const decodedV1 = await decodePortableBackupCode("AMLI1:ENC:" + b64uEncode(packedV1), encPass);
      assert(decodedV1.needsPassphrase === false && decodedV1.envelope?.data?.mafatih_hijri_offset === -1, "Legacy v1 encrypted backup must remain decryptable");
    }

    // 8. Prototype-key lookup guard regression tests (TASBIH_PRESETS, STATION_TASBIH_PRESETS, ADHAN_STATION_LABELS)
    for (const protoKey of ["toString", "constructor", "__proto__"]) {
      const protoEnv = {
        app: "amli",
        schemaVersion: 1,
        data: {
          mafatih_tasbih_state: { presetId: protoKey, stage: 0, count: 7, customTarget: 99, haptic: false }
        }
      };
      const validatedProto = validateAndNormalizeBackupEnvelope(protoEnv);
      assert(validatedProto.data.mafatih_tasbih_state.presetId === "custom", `Backup normalization must map prototype presetId "${protoKey}" to "custom", got "${validatedProto.data.mafatih_tasbih_state.presetId}"`);
      applyBackupRestore(validatedProto, "replace");
      const readBack = readTasbihStateFromStorage();
      assert(readBack !== null && readBack.presetId === "custom" && readBack.count === 7, `readTasbihStateFromStorage must preserve sanitized state for "${protoKey}"`);
      loadTasbihState();
      assert(state.tasbih.presetId === "custom" && state.tasbih.count === 7, `loadTasbihState must rehydrate sanitized state for "${protoKey}"`);
      const stageInfo = getTasbihStageInfo({ presetId: protoKey, stage: 0, count: 0 });
      assert(stageInfo && stageInfo.preset && stageInfo.preset.id === "custom", `getTasbihStageInfo must fall back to "custom" for "${protoKey}"`);
      assert(buildTasbihLaunchButtonsHtml(protoKey) === "", `buildTasbihLaunchButtonsHtml must return "" for prototype stationId "${protoKey}"`);
    }
    runSourceChecks(assert, [{
      file: "assets/js/adhan-audio.js",
      mustInclude: [["Object.hasOwn(ADHAN_STATION_LABELS", "assets/js/adhan-audio.js must guard ADHAN_STATION_LABELS lookup with Object.hasOwn"]]
    }]);

    // 9. v199 regression tests: strict .amli MIME & filenames, mandatory Qada in full backup, standalone Qada .amli export/import, descriptive Arabic share text, and linked file auto-sync
    const amliFilename = getBackupFilename(new Date("2026-12-16T12:00:00Z"));
    assert(amliFilename === "amli-backup-2026-12-16.amli", `Expected amli-backup-2026-12-16.amli, got ${amliFilename}`);
    const qadaFilename = formatBackupFilename(BACKUP_MODE_DESCRIPTORS.qada.filePrefix, new Date("2026-12-16T12:00:00Z"));
    assert(qadaFilename === "amli-qada-2026-12-16.amli", `Expected amli-qada-2026-12-16.amli, got ${qadaFilename}`);
    assert(BACKUP_FILE_MIME === "application/x-amli" && !BACKUP_FILE_MIME.includes("text/plain"), `Expected non-text/plain MIME application/x-amli, got ${BACKUP_FILE_MIME}`);

    // 9a. Full backup ALWAYS includes Qada (mandatory) and round-trips without password
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(sampleQada));
    ls.setItem("mafatih_theme", "dark");
    const envWithQada = buildBackupEnvelope(new Date("2026-12-16T12:00:00Z"));
    assert(Boolean(envWithQada.data[QADA_LEDGER_KEY]), "buildBackupEnvelope() must always include Qada ledger");
    const plainEncoded = await encodePortableBackupCode(envWithQada, "");
    assert(plainEncoded.encrypted === false && (plainEncoded.code.startsWith("AMLI1:GZ:") || plainEncoded.code.startsWith("AMLI1:RAW:")), "Unencrypted .amli backup must emit AMLI1:GZ: or AMLI1:RAW:");
    const plainDecoded = await decodePortableBackupCode(plainEncoded.code, "");
    assert(plainDecoded.needsPassphrase === false && plainDecoded.envelope?.data?.[QADA_LEDGER_KEY]?.counts?.subh === 10, "Unencrypted .amli backup must decode cleanly without password");

    // 9b. Standalone Qada .amli export & import (unencrypted and encrypted), and replace mode preserves non-Qada data
    const standaloneQadaEnv = BACKUP_MODE_DESCRIPTORS.qada.buildEnvelope(new Date("2026-12-16T12:00:00Z"));
    assert(standaloneQadaEnv.version === 1 && standaloneQadaEnv.counts.subh === 10, "BACKUP_MODE_DESCRIPTORS.qada.buildEnvelope must produce standalone Qada payload");
    const qadaEncodedPlain = await encodePortableBackupCode(standaloneQadaEnv, "");
    const qadaDecodedPlain = await decodePortableBackupCode(qadaEncodedPlain.code, "");
    const qadaValidated = validateAndNormalizeBackupEnvelope(qadaDecodedPlain.envelope);
    assert(qadaValidated.isStandaloneQada === true && qadaValidated.counts.totalKeys === 1 && qadaValidated.counts.qadaRemainingTotal === 36, "Standalone Qada .amli must validate as isStandaloneQada with total 36");
    ls.setItem("mafatih_theme", "dark");
    applyBackupRestore(qadaValidated, "replace");
    assert(ls.getItem("mafatih_theme") === "dark", "Standalone Qada replace restore must preserve non-Qada settings");

    // 9b-perf. Single-pass mergeAndPruneWorshipHistories, deduplicated rehydrateAppStateAfterImport, and lightweight openBackupModal day count
    {
      const refNow = new Date("2026-12-16T12:00:00Z");
      const mergedSinglePass = coreHooks.mergeAndPruneWorshipHistories(
        {
          "1448-07-05": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 10, tasbihSessions: 1 },
          "1440-01-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 1 }
        },
        {
          "1448-07-05": { stations: { dhuhr: { done: true, steps: [] } }, dhikrTotal: 25, tasbihSessions: 2 },
          "1448-07-03": { stations: { maghrib: { done: true, steps: [] } }, dhikrTotal: 7, tasbihSessions: 1 }
        },
        refNow
      );
      const mergedKeys = Object.keys(mergedSinglePass);
      assert(mergedKeys.length === 2 && mergedKeys[0] === "1448-07-03" && mergedKeys[1] === "1448-07-05", `mergeAndPruneWorshipHistories must prune expired keys and sort deterministically (got ${JSON.stringify(mergedKeys)})`);
      assert(mergedSinglePass["1448-07-05"].stations.subh?.done === true && mergedSinglePass["1448-07-05"].stations.dhuhr?.done === true && mergedSinglePass["1448-07-05"].dhikrTotal === 25, "mergeAndPruneWorshipHistories must merge colliding day entries accurately");

      let loadProgressCalls = 0;
      let loadHistoryCalls = 0;
      withPatched(coreHooks, {
        loadProgressStore: () => { loadProgressCalls += 1; },
        loadWorshipHistory: () => { loadHistoryCalls += 1; }
      }, () => {
        rehydrateAppStateAfterImport({ clearCache: false });
      });
      assert(loadProgressCalls === 0 && loadHistoryCalls === 1, `rehydrateAppStateAfterImport must reload worship history once without redundant loadProgressStore (progress=${loadProgressCalls}, history=${loadHistoryCalls})`);
      assert(!readText("assets/js/backup.js").includes("const currentEnv = buildBackupEnvelope();"), "openBackupModal must use lightweight day count instead of buildBackupEnvelope()");
    }
    if (globalThis.crypto && globalThis.crypto.subtle) {
      const qadaEncodedEnc = await encodePortableBackupCode(standaloneQadaEnv, "qada-secret");
      assert(qadaEncodedEnc.encrypted === true && qadaEncodedEnc.code.startsWith("AMLI1:ENC:"), "Encrypted standalone Qada .amli must emit AMLI1:ENC:");
      const qadaDecodedEnc = await decodePortableBackupCode(qadaEncodedEnc.code, "qada-secret");
      const qadaValidatedEnc = validateAndNormalizeBackupEnvelope(qadaDecodedEnc.envelope);
      assert(qadaValidatedEnc.isStandaloneQada === true && qadaValidatedEnc.counts.qadaRemainingTotal === 36, "Encrypted standalone Qada .amli must decrypt and validate cleanly");
    }

    // 9c & 9c-2. shareBackupText & shareBackupForMode("qada"): descriptive Arabic header + AMLI1 code, clipboard fallback, and round-trip decode
    const runShareScenario = async ({ label, header, invoke, onShared }) => {
      const sharedPayloads = [];
      await withTestEnv({ globals: { navigator: { share: async p => { sharedPayloads.push(p); } } } }, async () => {
        const res = await invoke();
        assert(res.method === "share", `Expected ${label} method 'share', got ${res.method}`);
        assert(sharedPayloads.length === 1, `${label} must invoke navigator.share once`);
        const text = sharedPayloads[0]?.text;
        assert(typeof text === "string" && text.includes(header) && text.includes("AMLI1:") && !text.startsWith("AMLI1:"), `${label} must include descriptive Arabic header before AMLI1 code`);
        assert(!Object.hasOwn(sharedPayloads[0], "files"), `${label} must share text rather than files`);
        await onShared(res, text);
      });
      const copiedTexts = [];
      await withTestEnv({ globals: { navigator: { clipboard: { writeText: async t => { copiedTexts.push(t); } } } } }, async () => {
        const res = await invoke();
        assert(res.method === "copy", `Expected ${label} fallback method 'copy', got ${res.method}`);
        assert(copiedTexts.length === 1 && copiedTexts[0].includes(header) && copiedTexts[0].includes("AMLI1:"), `${label} fallback must copy descriptive Arabic header + AMLI1 code`);
      });
    };

    await runShareScenario({
      label: "shareBackupText",
      header: BACKUP_SHARE_HEADER,
      invoke: () => shareBackupText(envWithQada),
      onShared: async (_res, text) => {
        const decodedFromShared = await decodePortableBackupCode(text, "");
        assert(decodedFromShared.needsPassphrase === false && decodedFromShared.envelope?.data?.[QADA_LEDGER_KEY]?.counts?.subh === 10, "decodePortableBackupCode must extract and decode AMLI1 code from full shared Arabic message");
      }
    });
    if (globalThis.crypto && globalThis.crypto.subtle) {
      const encCode = await encodePortableBackupCode(envWithQada, "share-pass");
      const wrappedEnc = `${BACKUP_SHARE_HEADER}\n\n${encCode.code}\n\nحفظ آمن`;
      assert(extractPortableBackupCode(wrappedEnc) === encCode.code, "extractPortableBackupCode must extract AMLI1:ENC token with Arabic text before and after");
      const decWrappedEnc = await decodePortableBackupCode(wrappedEnc, "share-pass");
      assert(decWrappedEnc.needsPassphrase === false && decWrappedEnc.envelope?.data?.mafatih_theme === "dark", "decodePortableBackupCode must decrypt AMLI1:ENC embedded in Arabic text");
    }

    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(sampleQada));
    ls.setItem("mafatih_theme", "dark");
    await runShareScenario({
      label: "shareBackupForMode(\"qada\")",
      header: QADA_BACKUP_SHARE_HEADER,
      invoke: () => shareBackupForMode("qada", new Date("2026-12-16T12:15:00Z")),
      onShared: async (qadaShareRes, text) => {
        assert(text.includes("سجل القضاء"), "shareBackupForMode(\"qada\") must include descriptive Arabic Qada header before AMLI1 code");
        const extractedQadaCode = extractPortableBackupCode(text);
        assert(extractedQadaCode === qadaShareRes.code && extractedQadaCode.startsWith("AMLI1:"), "extractPortableBackupCode must cleanly extract standalone Qada AMLI1 code from shared text");
        assert(`${QADA_BACKUP_SHARE_HEADER}\n\n${extractedQadaCode}` === text, "QADA_BACKUP_SHARE_HEADER format must match shared Qada payload text");
        const decodedQadaFromShared = await decodePortableBackupCode(text, "");
        assert(decodedQadaFromShared.needsPassphrase === false, "Shared Qada text must decode without password");
        const validatedSharedQada = validateAndNormalizeBackupEnvelope(decodedQadaFromShared.envelope);
        assert(validatedSharedQada.isStandaloneQada === true && validatedSharedQada.counts.totalKeys === 1 && validatedSharedQada.counts.qadaRemainingTotal === 36, "Shared Qada text must validate as isStandaloneQada with total 36");
        ls.setItem("mafatih_theme", "light");
        applyBackupRestore(validatedSharedQada, "replace");
        assert(ls.getItem("mafatih_theme") === "light", "Restoring shared Qada text must not wipe non-Qada data");
      }
    });

    // 9d. Silent linked backup file auto-sync checks queryPermission once without prompting, skips IDB puts, and reuses cached IDB connection
    const idbMock = createMockIndexedDB();
    const idb = idbMock.state;

    await withTestEnv({ globals: { indexedDB: idbMock.indexedDB } }, async () => {
        let autoSyncWritten = "";
        let requestPermCalled = false;
        let queryPermCount = 0;
        const grantedHandle = {
          name: "amli-auto.amli",
          queryPermission: async () => { queryPermCount += 1; return "granted"; },
          requestPermission: async () => { requestPermCalled = true; return "granted"; },
          createWritable: async () => ({
            write: async data => { autoSyncWritten = String(data); },
            close: async () => {}
          })
        };

        // Initial link stores handle once in IDB
        await storeBackupHandle(grantedHandle, "2026-12-16T12:00:00.000Z");
        assert(idb.openCount === 1, `Expected 1 indexedDB.open on initial storeBackupHandle, got ${idb.openCount}`);
        assert(idb.putCount === 1, `Expected 1 store.put on initial storeBackupHandle, got ${idb.putCount}`);

        // Multiple silent syncs must check queryPermission once per sync and perform 0 store.put / 0 extra indexedDB.open
        const syncTimestamps = [
          "2026-12-16T12:30:00.000Z",
          "2026-12-16T12:31:00.000Z",
          "2026-12-16T12:32:00.000Z"
        ];
        for (const ts of syncTimestamps) {
          const autoSyncRes = await syncLinkedBackupFileSilently(new Date(ts));
          assert(autoSyncRes.ok === true && autoSyncWritten.startsWith("AMLI1:"), "syncLinkedBackupFileSilently must write latest AMLI1 code when readwrite permission is granted");
        }
        assert(requestPermCalled === false, "syncLinkedBackupFileSilently must never prompt via requestPermission");
        assert(queryPermCount === syncTimestamps.length, `Expected exactly 1 queryPermission call per silent sync (${syncTimestamps.length}), got ${queryPermCount}`);
        assert(idb.putCount === 1, `Expected 0 store.put calls during silent syncs (total still 1), got ${idb.putCount}`);
        assert(idb.openCount === 1, `Expected cached indexedDB.open reuse during silent syncs (total still 1), got ${idb.openCount}`);
        assert(ls.getItem(LINKED_BACKUP_UPDATED_AT_KEY) === "2026-12-16T12:32:00.000Z", "Silent sync must persist latest updatedAt in LINKED_BACKUP_UPDATED_AT_KEY");

        // Reloading handle from IDB reuses cached connection and prefers newer LINKED_BACKUP_UPDATED_AT_KEY timestamp
        state.linkedBackupHandle = null;
        state.linkedBackupUpdatedAt = null;
        const reloadedHandle = await readStoredBackupHandle();
        assert(reloadedHandle === grantedHandle, "readStoredBackupHandle must return stored handle");
        assert(idb.openCount === 1, `readStoredBackupHandle must reuse cached IDB connection, got ${idb.openCount} opens`);
        assert(state.linkedBackupUpdatedAt === "2026-12-16T12:32:00.000Z", `readStoredBackupHandle must prefer newer LINKED_BACKUP_UPDATED_AT_KEY timestamp, got ${state.linkedBackupUpdatedAt}`);

        // Removing LINKED_BACKUP_UPDATED_AT_KEY falls back to rec.updatedAt from IDB
        ls.removeItem(LINKED_BACKUP_UPDATED_AT_KEY);
        state.linkedBackupHandle = null;
        state.linkedBackupUpdatedAt = null;
        await readStoredBackupHandle();
        assert(state.linkedBackupUpdatedAt === "2026-12-16T12:00:00.000Z", `readStoredBackupHandle must fall back to rec.updatedAt when localStorage timestamp is absent, got ${state.linkedBackupUpdatedAt}`);
        assert(idb.openCount === 1, `Fallback readStoredBackupHandle must reuse cached IDB connection, got ${idb.openCount} opens`);

        // db.onversionchange closes db and clears cached promise so next call reopens
        assert(typeof idb.lastDb.onversionchange === "function", "openBackupHandleDb must attach db.onversionchange handler");
        idb.lastDb.onversionchange();
        assert(idb.closeCount === 1, `db.onversionchange must close db, got ${idb.closeCount} closes`);
        state.linkedBackupHandle = null;
        await readStoredBackupHandle();
        assert(idb.openCount === 2, `Expected fresh indexedDB.open after onversionchange, got ${idb.openCount}`);

        // db.onclose clears cached promise so next call reopens
        assert(typeof idb.lastDb.onclose === "function", "openBackupHandleDb must attach db.onclose handler");
        idb.lastDb.onclose();
        state.linkedBackupHandle = null;
        await readStoredBackupHandle();
        assert(idb.openCount === 3, `Expected fresh indexedDB.open after onclose, got ${idb.openCount}`);

        // Throwing db.transaction on a closing handle resets cache so subsequent call recovers
        idb.throwOnNextTransaction = true;
        state.linkedBackupHandle = null;
        const failedRead = await readStoredBackupHandle();
        assert(failedRead === null, "readStoredBackupHandle must resolve null when db.transaction throws");
        const recoveredRead = await readStoredBackupHandle();
        assert(recoveredRead === grantedHandle && idb.openCount === 4, `Expected cache reset and fresh open after db.transaction throw, got ${idb.openCount} opens`);

        // clearStoredBackupHandle removes LINKED_BACKUP_UPDATED_AT_KEY and deletes record from IDB
        ls.setItem(LINKED_BACKUP_UPDATED_AT_KEY, "2026-12-16T12:32:00.000Z");
        await clearStoredBackupHandle();
        assert(ls.getItem(LINKED_BACKUP_UPDATED_AT_KEY) === null, "clearStoredBackupHandle must remove LINKED_BACKUP_UPDATED_AT_KEY");
        assert(idb.deleteCount === 1, `clearStoredBackupHandle must delete stored handle record, got ${idb.deleteCount}`);

        // Denied permission still skips without prompting
        state.linkedBackupHandle = {
          name: "amli-denied.amli",
          queryPermission: async () => "prompt",
          requestPermission: async () => { requestPermCalled = true; return "granted"; },
          createWritable: async () => { throw new Error("should not write when not granted"); }
        };
        const deniedSyncRes = await syncLinkedBackupFileSilently(new Date("2026-12-16T12:31:00Z"));
        assert(deniedSyncRes.ok === false && deniedSyncRes.reason === "permission-required" && requestPermCalled === false, "syncLinkedBackupFileSilently must silently skip when permission is not granted");

        // Reset cached IDB promise before exiting mock environment
        idbMock.closeLastDb();
        state.linkedBackupHandle = null;
        state.linkedBackupUpdatedAt = null;
        cancelLinkedBackupAutoSync();
      }
    );

    // 9b. Direct behavioral checks on shared createCachedIdbOpener helper
    await withTestEnv({ globals: { indexedDB: undefined } }, async () => {
      const noIdbOpener = createCachedIdbOpener({ name: "unit_no_idb", version: 1, stores: ["s1"] });
      assert(noIdbOpener.hasCached() === false, "createCachedIdbOpener.hasCached() must be false initially");
      assert(await noIdbOpener.open() === null, "createCachedIdbOpener.open() must resolve null when indexedDB is unavailable");
      assert(noIdbOpener.hasCached() === false, "createCachedIdbOpener must not cache when indexedDB is unavailable");
    });
    {
      const unitIdb = createMockIndexedDB({ openMode: "throw", trackStores: true });
      const u = unitIdb.state;
      await withTestEnv({ globals: { indexedDB: unitIdb.indexedDB } }, async () => {
          const opener = createCachedIdbOpener({ name: "unit_shared_idb", version: 2, stores: ["catalog", "details"] });

          // Sync throw must resolve null without caching failed promise
          assert(await opener.open() === null, "createCachedIdbOpener.open() must resolve null on synchronous indexedDB.open throw");
          assert(opener.hasCached() === false, "createCachedIdbOpener must not cache a promise after synchronous throw");

          // Async onerror and onblocked must resolve null and clear cache
          u.openMode = "error";
          assert(await opener.open() === null, "createCachedIdbOpener.open() must resolve null on req.onerror");
          assert(opener.hasCached() === false, "createCachedIdbOpener must clear cache on req.onerror");

          u.openMode = "blocked";
          assert(await opener.open() === null, "createCachedIdbOpener.open() must resolve null on req.onblocked");
          assert(opener.hasCached() === false, "createCachedIdbOpener must clear cache on req.onblocked");

          // Successful open creates missing stores, caches promise, and reuses connection
          u.openMode = "ok";
          const db1 = await opener.open();
          assert(db1 === u.lastDb, "createCachedIdbOpener.open() must resolve db on success");
          assert(opener.hasCached() === true, "createCachedIdbOpener.hasCached() must be true after successful open");
          assert(u.createdStores.includes("catalog") && u.createdStores.includes("details"), "createCachedIdbOpener must create all configured stores in onupgradeneeded");
          const callsBeforeReuse = u.openCount;
          const db2 = await opener.open();
          assert(db2 === db1 && u.openCount === callsBeforeReuse, "createCachedIdbOpener.open() must reuse cached connection");

          // Explicit reset() invalidates cache
          opener.reset();
          assert(opener.hasCached() === false, "createCachedIdbOpener.reset() must clear cached promise");
          const db3 = await opener.open();
          assert(db3 === u.lastDb && u.openCount === callsBeforeReuse + 1, "createCachedIdbOpener.open() must reopen after reset()");

          // onversionchange closes db and clears cache
          db3.onversionchange();
          assert(u.closeCount === 1 && opener.hasCached() === false, "createCachedIdbOpener db.onversionchange must close db and clear cache");

          // onclose clears cache
          const db4 = await opener.open();
          assert(opener.hasCached() === true, "createCachedIdbOpener must cache reopened db");
          db4.onclose();
          assert(opener.hasCached() === false, "createCachedIdbOpener db.onclose must clear cache");
        }
      );
    }

    // 10. Static checks on assets/js/backup.js and settings.html
    const backupSrc = readText("assets/js/backup.js");
    const settingsHtml = readText("settings.html");
    const modalIdx = backupSrc.indexOf("function openBackupModal(");
    const modalSrc = modalIdx >= 0 ? backupSrc.slice(modalIdx) : backupSrc;
    const idxPanelExport = modalSrc.indexOf('id="backupPanelExport"');
    const idxLinkedSec = modalSrc.indexOf('id="backupLinkedFileSection"');
    const idxFullSec = modalSrc.indexOf('id="backupFullExportSection"');
    const idxFullTitle = modalSrc.indexOf("مشاركة أو تنزيل ملف النسخة الاحتياطية");
    const idxQadaSec = modalSrc.indexOf('id="backupQadaSection"');
    const idxQadaBtn = modalSrc.indexOf('id="backupDownloadQadaBtn"');
    const idxPanelImport = modalSrc.indexOf('id="backupPanelImport"');
    assert(idxPanelExport >= 0 && idxLinkedSec > idxPanelExport && idxFullSec > idxLinkedSec && idxFullTitle > idxFullSec && idxQadaSec > idxFullTitle && idxQadaBtn > idxQadaSec && idxPanelImport > idxQadaBtn, "Backup modal must order sections: linked file auto-sync first -> full backup -> dedicated Qada section -> import/restore");
    const sourcesMap = {
      backup: backupSrc,
      modal: modalSrc,
      modalVisible: modalSrc.replace(/accept="\.amli"/g, ""),
      fullSec: idxFullSec >= 0 && idxQadaSec > idxFullSec ? modalSrc.slice(idxFullSec, idxQadaSec) : "",
      qadaSec: idxQadaSec >= 0 && idxPanelImport > idxQadaSec ? modalSrc.slice(idxQadaSec, idxPanelImport) : "",
      exportPanel: idxPanelExport >= 0 && idxPanelImport > idxPanelExport ? modalSrc.slice(idxPanelExport, idxPanelImport) : "",
      importPanel: idxPanelImport >= 0 ? modalSrc.slice(idxPanelImport) : "",
      settingsBody: settingsHtml.slice(settingsHtml.indexOf("<body"))
    };
    runSourceChecks(assert, sourcesMap, [
      {
        file: "backup",
        mustInclude: ['BACKUP_FILE_MIME = "application/x-amli"', "function canShareBackupText(", "async function shareBackupText("],
        mustExclude: ["pages/tracker.js", "text/plain", 'id="backupExportPassphrase"', "ملف JSON", "function canShareBackupFile("]
      },
      {
        file: "modal",
        mustInclude: [
          'for="backupImportFileInput"', 'ic("upload", "s16")', 'id="backupImportFileInput" accept=".amli"',
          'id="backupDownloadQadaBtn"', "سجل القضاء وخطة السداد", "تلقائياً",
          'id="backupShareBtn"', "<span>مشاركة</span>", 'id="backupDownloadBtn"', "<span>تصدير ملف</span>"
        ],
        mustExclude: [
          'id="backupIncludeQadaToggle"', 'id="backupUpdateLinkedBtn"', "AES-GCM", "AMLI1:...",
          "JSON", ".json", "رمز النسخ الاحتياطي المحمول", "backupGenerateCodeBtn",
          "backupCopyCodeBtn", "backupCodeOutput", "عنصران", "مشاركة / تنزيل النسخة الاحتياطية"
        ]
      },
      { file: "modalVisible", mustNotMatch: [[/\.amli/i, "Backup modal UI copy and toasts must not contain visible .amli text"]] },
      { file: "fullSec", mustExclude: [['id="backupDownloadQadaBtn"', "Full backup section must not contain #backupDownloadQadaBtn"]] },
      { file: "qadaSec", mustInclude: ["سجل القضاء وخطة السداد", 'id="backupDownloadQadaBtn"', 'id="backupShareQadaBtn"', "<span>مشاركة</span>", "<span>تصدير ملف</span>"] },
      { file: "exportPanel", mustExclude: ['type="password"'] },
      { file: "importPanel", mustInclude: ['id="backupImportPassphrase"', "<span>استيراد ملف</span>"] },
      { file: "settingsBody", mustExclude: ["JSON", ".json"], mustNotMatch: [[/\.amli/i, "settings.html must not contain visible .amli text"]] }
    ]);
    }
  );

  return validatorResult(
    "backup-unified",
    errors,
    "Unified v1 backup allowlist, normalization, Qada merge/replace, standalone Qada adapter, rollback undo, and modal polish verified"
  );
}

// --- Cross-Tab & Location Sync Validator ---

let coldBootHookRegistered = false;
let coldBootImportSeq = 0;

function ensureColdBootResolverHook() {
  if (coldBootHookRegistered) return;
  coldBootHookRegistered = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      if (context.parentURL && context.parentURL.includes("?cold=") && specifier === "./location-ip.js") {
        const query = context.parentURL.slice(context.parentURL.indexOf("?cold="));
        return { ...resolved, url: `${resolved.url}${query}` };
      }
      return resolved;
    }
  });
}

async function importColdLocationModules(scenario) {
  ensureColdBootResolverHook();
  const tag = `?cold=${encodeURIComponent(scenario)}-${++coldBootImportSeq}`;
  return withPatched(process, { versions: {} }, async () => {
    const coldLocIp = await import(`../../assets/js/location-ip.js${tag}`);
    const coldLocHub = await import(`../../assets/js/location-hub.js${tag}`);
    return { coldLocIp, coldLocHub };
  });
}

function withColdExcusedEnv({ page, hidden = false, excusedPauseActive, extraCoreHooks = {}, lazyHooks: extraLazyHooks }, fn) {
  const counts = { ui: 0, sched: 0, sw: 0, lastSwOpts: null };
  const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };
  return withTestEnv(
    {
      docOpts: { page, presets: ["notif"], hidden },
      storage: createMockStorage(),
      globals: {
        requestAnimationFrame: cb => { cb(); return 1; },
        Notification: { permission: "granted" },
        navigator: { serviceWorker: createMockServiceWorker() }
      },
      state: { activeTab: page, hijri: { year: 1448, month: 7, day: 1 }, alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true }, worshipHistory: {}, excusedPauseActive },
      coreHooks: {
        scheduleNextStationAlert: () => { counts.sched += 1; },
        isWorshipCacheValid: () => false,
        buildWorshipStations: () => [fakeStation],
        syncScheduleToServiceWorker: (_ref, _core, force) => { counts.sw += 1; counts.lastSwOpts = { force: Boolean(force) }; },
        renderWorshipTimes: () => {},
        ...extraCoreHooks
      },
      lazyHooks: { syncAlertPrefsUI: () => { counts.ui += 1; }, ...(extraLazyHooks || {}) }
    },
    ({ ls, doc, byId }) => fn({ ls, doc, byId, counts })
  );
}

async function runColdExcusedVisibilitySync(assert) {
  await withColdExcusedEnv(
    {
      page: "settings",
      excusedPauseActive: false,
      extraCoreHooks: { renderLibraryTab: () => {}, renderTrackerTab: () => {} },
      lazyHooks: { reconcileStorageChangesOnVisible: undefined }
    },
    async ({ ls, byId, counts }) => {
      assert(typeof lazyHooks.reconcileStorageChangesOnVisible !== "function", "Expected lazyHooks.reconcileStorageChangesOnVisible cleared for cold visibility test");
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "0");
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      captureObservedStorageSnapshot();
      ls.resetCounters();
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      const changed = coreReconcileStorageChangesOnVisible({ immediate: true });
      assert(changed.includes("worshipHistory"), "Expected cold reconcileStorageChangesOnVisible to detect worshipHistory change");
      for (let i = 0; i < 15; i++) {
        await flushMicrotasks(4);
        if (counts.ui > 0) break;
        await new Promise(r => setTimeout(r, 5));
      }
      assert(counts.ui === 1, `Expected syncAlertPrefsUI called once on cold visibility sync, got ${counts.ui}`);
      assert(Boolean(byId.get("notifBtn").getAttribute("aria-label")), "Expected syncNotifBtn to update #notifBtn on cold visibility sync");
      assert(counts.sched === 1, `Expected scheduleNextStationAlert called once, got ${counts.sched}`);
      assert(counts.sw === 1 && counts.lastSwOpts?.force === true, `Expected triggerBackgroundAlertSync({ force: true }) once, got ${counts.sw}`);
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Expected 0 storage writes/removes, got writes=${ls.getWriteCount()} removes=${ls.getRemoveCount()}`);

      const prev = { ...counts };
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 3, tasbihSessions: 0 } }));
      coreReconcileStorageChangesOnVisible({ immediate: true });
      await flushMicrotasks(8);
      assert(counts.ui === prev.ui, `Non-excused worshipHistory update must not re-trigger syncAlertPrefsUI (got +${counts.ui - prev.ui})`);
      assert(counts.sched === prev.sched && counts.sw === prev.sw, "Non-excused worshipHistory update must not re-trigger alert/SW resync");
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Subsequent sync must perform 0 storage writes");
    }
  );
}

async function runColdExcusedToggleSync(assert) {
  await withColdExcusedEnv(
    {
      page: "times",
      hidden: true,
      excusedPauseActive: undefined,
      extraCoreHooks: { refreshWorshipProgressUI: () => {}, rehydrateWorshipHistoryInPlace: undefined }
    },
    async ({ ls, byId, counts }) => {
      delete state.excusedPauseActive;
      assert(typeof coreHooks.rehydrateWorshipHistoryInPlace !== "function", "Expected worship-history.js hook cleared for cold cross-tab test");
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      captureObservedStorageSnapshot();
      ls.resetCounters();

      const waitForCounts = async (minUi, minSched, minSw) => {
        for (let i = 0; i < 30; i++) {
          if (counts.ui >= minUi && counts.sched >= minSched && counts.sw >= minSw) return;
          await new Promise(r => setTimeout(r, 2));
        }
      };

      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 1, tasbihSessions: 0 } }));
      handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
      await waitForCounts(1, 1, 1);
      assert(typeof coreHooks.rehydrateWorshipHistoryInPlace !== "function", "worship-history.js must remain unloaded during cold cross-tab sync");
      assert(state.excusedPauseActive === false, `Expected state.excusedPauseActive === false after initial WORSHIP_HISTORY_KEY sync, got ${String(state.excusedPauseActive)}`);
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Expected 0 storage writes/removes after initial sync");

      const transitions = [
        { label: "ON toggle", mutate: () => ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1"), key: EXCUSED_PAUSE_ACTIVE_KEY, expected: true, checkAria: true, exact: true },
        { label: "OFF toggle", mutate: () => ls.map.delete(EXCUSED_PAUSE_ACTIVE_KEY), key: EXCUSED_PAUSE_ACTIVE_KEY, expected: false, exact: true },
        { label: "re-ON before clear", mutate: () => ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1"), key: EXCUSED_PAUSE_ACTIVE_KEY, expected: true, exact: true },
        { label: "key===null clear", mutate: () => ls.map.clear(), key: null, expected: false, exact: false }
      ];
      for (const tr of transitions) {
        const prev = { ui: counts.ui, sched: counts.sched, sw: counts.sw };
        counts.lastSwOpts = null;
        tr.mutate();
        handleCrossTabStorageEvent({ key: tr.key, storageArea: ls });
        await waitForCounts(prev.ui + 1, prev.sched + 1, prev.sw + 1);
        assert(state.excusedPauseActive === tr.expected && isExcusedPauseActiveCached() === tr.expected, `Expected excused pause ${tr.expected} on ${tr.label}`);
        if (tr.exact) {
          assert(counts.ui === prev.ui + 1 && counts.sched === prev.sched + 1 && counts.sw === prev.sw + 1 && counts.lastSwOpts?.force === true, `Expected +1 UI/alert/SW resync on ${tr.label}`);
        } else {
          assert(counts.ui >= prev.ui + 1 && counts.sched >= prev.sched + 1 && counts.sw >= prev.sw + 1, `Expected ${tr.label} to resync alerts and UI`);
        }
        if (tr.checkAria) assert(Boolean(byId.get("notifBtn").getAttribute("aria-label")), `Expected #notifBtn aria-label updated on ${tr.label}`);
        assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Expected 0 storage write-backs on ${tr.label}`);
      }
    }
  );
}

async function runColdBootScenario(scenario, fallbackCitiesFixture, assert) {
  const { coldLocIp, coldLocHub } = await importColdLocationModules(scenario);
  const ls = createMockStorage();

  await withMockEnv(
    {
      storage: ls,
      globals: {
        setTimeout: (fn, delay) => {
          if (delay <= 1500 && typeof fn === "function") Promise.resolve().then(fn);
          return 1;
        },
        clearTimeout: () => {},
        requestAnimationFrame: cb => { Promise.resolve().then(() => cb(0)); return 1; },
        cancelAnimationFrame: () => {}
      },
      globalKeys: ["document", "navigator", "fetch"],
      state: {
        cities: [],
        citiesLoaded: false,
        citiesPromise: null,
        gpsLoading: false,
        onlineGeocodingEnabled: true,
        locationDialogOpen: false,
        location: { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" },
        coords: null
      },
      coreHooks: {
        syncLocationUI: () => {},
        renderWorshipTimes: () => {},
        triggerBackgroundAlertSync: () => {},
        toast: () => {},
        persistLocation: coreHooks.persistLocation,
        resetSharedModalState: coreHooks.resetSharedModalState,
        showModal: coreHooks.showModal,
        closeModal: coreHooks.closeModal
      }
    },
    async ({ setGlobal }) => {
      assert(coldLocIp.getLoadedCitiesCatalog().length === 0, `${scenario}: Cold boot precondition failed: getLoadedCitiesCatalog() must start empty`);

      const gpsColdCases = {
        "gps-offline-geocoding-disabled": { lat: 35.6892, lng: 51.3890, onLine: true, onlineGeo: false, deferred: true, expectedTz: "Asia/Tehran", checkPersisted: true },
        "gps-nominatim-fails": { lat: 48.8566, lng: 2.3522, onLine: true, onlineGeo: true, failNominatim: true, expectedTz: "Europe/Paris" },
        "gps-offline-fallback-fails": { lat: 35.6892, lng: 51.3890, onLine: false, onlineGeo: false, failFallback: true, expectedTzPrefix: "Etc/GMT" }
      };
      if (scenario in gpsColdCases) {
        const cfg = gpsColdCases[scenario];
        const { doc } = createMockDocument({ page: "settings", elements: [] });
        setGlobal("document", doc);
        state.onlineGeocodingEnabled = cfg.onlineGeo;
        let fallbackFetches = 0, nominatimFetches = 0, resolveFallback;
        const fallbackPromise = cfg.deferred ? new Promise(r => { resolveFallback = r; }) : null;
        setGlobal("navigator", {
          onLine: cfg.onLine,
          geolocation: { getCurrentPosition: ok => ok({ coords: { latitude: cfg.lat, longitude: cfg.lng } }) }
        });
        setGlobal("fetch", async url => {
          const u = String(url);
          if (u.includes("cities.json")) {
            fallbackFetches += 1;
            if (cfg.failFallback) throw new Error("Offline network failure");
            return cfg.deferred ? fallbackPromise : { ok: true, json: async () => fallbackCitiesFixture };
          }
          if (cfg.failNominatim && u.includes("nominatim")) {
            nominatimFetches += 1;
            throw new Error("Nominatim network failure");
          }
          return { ok: false, status: cfg.failFallback ? 503 : 404, json: async () => ({}) };
        });

        coldLocHub.requestGPS(true, { fromDialog: false });
        if (cfg.deferred) {
          await flushMicrotasks(4);
          assert(fallbackFetches === 1, `${scenario}: expected 1 fallback cities fetch, got ${fallbackFetches}`);
          assert(state.gpsLoading === true, `${scenario}: state.gpsLoading must remain true while awaiting fallback cities`);
          resolveFallback({ ok: true, json: async () => fallbackCitiesFixture });
        }
        await flushMicrotasks(cfg.failNominatim ? 16 : 12);

        assert(fallbackFetches === 1, `${scenario}: expected 1 fallback cities fetch, got ${fallbackFetches}`);
        if (cfg.failNominatim) assert(nominatimFetches >= 1, `${scenario}: expected Nominatim attempt, got ${nominatimFetches}`);
        assert(state.gpsLoading === false, `${scenario}: state.gpsLoading must reset to false`);
        if (cfg.expectedTz) assert(state.location.tz === cfg.expectedTz, `${scenario}: expected ${cfg.expectedTz}, got ${state.location.tz}`);
        if (cfg.expectedTzPrefix) assert(state.location.tz.startsWith(cfg.expectedTzPrefix), `${scenario}: expected graceful ${cfg.expectedTzPrefix} fallback, got ${state.location.tz}`);
        assert(state.location.source === "gps", `${scenario}: expected source=gps, got ${state.location.source}`);
        if (cfg.checkPersisted) {
          const persisted = JSON.parse(ls.getItem(LOCATION_STORAGE_KEY) || "null");
          assert(persisted && persisted.tz === cfg.expectedTz, `${scenario}: expected persisted ${cfg.expectedTz}`);
        }
      } else if (scenario === "manual-form-submit" || scenario === "manual-form-closed-mid-fetch") {
        const { doc, byId } = createMockDocument({
          page: "settings",
          presets: ["locationHub"],
          elements: ["modalRoot", "modalDialog", "dlgTitle", "dlgBody"],
          dynamicContainers: ["dlgBody"]
        });
        const modalRoot = byId.get("modalRoot");
        setGlobal("document", doc);
        setGlobal("navigator", { onLine: true });

        let persistCalls = 0, fallbackFetches = 0, resolveFallback;
        const origPersist = coreHooks.persistLocation;
        coreHooks.persistLocation = (...args) => { persistCalls += 1; return origPersist(...args); };
        const fallbackPromise = new Promise(resolve => { resolveFallback = resolve; });
        setGlobal("fetch", async url => String(url).includes("cities.json")
          ? (fallbackFetches += 1, fallbackPromise)
          : { ok: false, status: 503, json: async () => ([]) });

        coldLocHub.openLocationModal(null);
        modalRoot.hidden = false;
        const [manualForm, manualSaveBtn, latInput, lngInput, labelInput] = [
          "#locManualForm", "#locManualSaveBtn", "#locLatInput", "#locLngInput", "#locLabelInput"
        ].map(sel => doc.querySelector(sel));
        assert(Boolean(manualForm && manualSaveBtn && latInput && lngInput && labelInput), `${scenario}: manual form elements missing`);

        const isClosedMidFetch = scenario === "manual-form-closed-mid-fetch";
        latInput.value = isClosedMidFetch ? "40.7128" : "19.0760";
        lngInput.value = isClosedMidFetch ? "-74.0060" : "72.8777";
        labelInput.value = "";

        const firstSubmit = manualForm.onsubmit({ preventDefault() {} });
        assert(manualSaveBtn.disabled === true && manualSaveBtn.getAttribute("aria-busy") === "true", `${scenario}: #locManualSaveBtn must be disabled with aria-busy=true while awaiting fallback cities`);
        const duplicateSubmit = manualForm.onsubmit({ preventDefault() {} });
        if (isClosedMidFetch) state.locationDialogOpen = false;

        resolveFallback({ ok: true, json: async () => fallbackCitiesFixture });
        await Promise.all([firstSubmit, duplicateSubmit]);
        await flushMicrotasks(8);

        assert(fallbackFetches === 1, `${scenario}: expected 1 fallback cities fetch, got ${fallbackFetches}`);
        assert(persistCalls === 1, `${scenario}: duplicate submit must be ignored (expected 1 persistLocation call, got ${persistCalls})`);
        assert(manualSaveBtn.disabled === false && manualSaveBtn.getAttribute("aria-busy") === null, `${scenario}: #locManualSaveBtn must re-enable and clear aria-busy after submit completes`);
        assert(state.location.source === "manual", `${scenario}: expected source=manual, got ${state.location.source}`);
        const exp = isClosedMidFetch
          ? { tz: "America/New_York", cityAr: "نيويورك", hiddenAfter: false }
          : { tz: "Asia/Kolkata", cityAr: "مومباي", hiddenAfter: true };
        assert(state.location.tz === exp.tz, `${scenario}: expected ${exp.tz}, got ${state.location.tz}`);
        assert(state.location.cityAr === exp.cityAr, `${scenario}: expected nearest city ${exp.cityAr}, got ${state.location.cityAr}`);
        assert(modalRoot.hidden === exp.hiddenAfter, `${scenario}: expected modalRoot.hidden=${exp.hiddenAfter}, got ${modalRoot.hidden}`);
      }
    }
  );
}

async function runCrossTabSyncChecks(assert) {
  withTestEnv(
    {
      docOpts: {
        page: "tracker",
        presets: ["snack", "hijri"],
        elements: [
          "themeMeta",
          "settingsThemeToggle",
          "settingsContrastToggle",
          "tasbihFab",
          ["tasbihModalRoot", "div", { hidden: true }],
          "toggleShuruq",
          "settingsLocationSummary"
        ]
      },
      storage: createMockStorage(),
      frames: true,
      coreHooks: {
        renderWorshipTimes: () => {},
        renderLibraryTab: () => {},
        scheduleNextStationAlert: undefined
      },
      lazyHooks: {
        loadQadaLedger,
        renderTrackerQada: () => {},
        renderTasbihUI: () => {},
        scheduleNextStationAlert: undefined
      }
    },
    ({ doc, docEl, byId, ls, frames }) => {
    state.hijri = { year: 1448, month: 7, day: 1 };
    state.activeTab = "tracker";
    state.renderedTabs.tracker = true;
    state.renderedTabs.times = false;
    state.renderedTabs.library = false;
    state.renderedTabs.calendar = false;
    const todayKey = getHijriDateKey(state.hijri);

    resetWorshipHistory();
    loadQadaLedger();
    loadTasbihState();
    captureObservedStorageSnapshot();
    ls.resetCounters();
    const emitStorage = (...keys) => { for (const key of keys) handleCrossTabStorageEvent({ key, storageArea: ls }); };
    const NAJAF_LOCATION = Object.freeze({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" });

    // 1. Cross-tab theme & contrast sync with ZERO write-backs
    ls.map.set("mafatih_theme", "dark");
    ls.map.set("mafatih_contrast", "high");
    frames.resetScheduledCount();
    emitStorage("mafatih_theme", "mafatih_contrast");
    assert(frames.getScheduledCount() === 1, `Expected rapid theme+contrast events to coalesce into 1 rAF, got ${frames.getScheduledCount()}`);
    frames.flush();
    assert(docEl.getAttribute("data-theme") === "dark", `Expected data-theme=dark, got ${docEl.getAttribute("data-theme")}`);
    assert(docEl.getAttribute("data-contrast") === "high", `Expected data-contrast=high, got ${docEl.getAttribute("data-contrast")}`);
    assert(byId.get("settingsThemeToggle").checked === true, "Expected settingsThemeToggle.checked=true");
    assert(byId.get("settingsContrastToggle").checked === true, "Expected settingsContrastToggle.checked=true");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Theme/contrast storage sync must not write back (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

    // 2. Multi-key backup restore coalescing (worshipHistory, qadaLedger, tasbih, readerPrefs, collections, toggles)
    const multiEntries = [
      [WORSHIP_HISTORY_KEY, JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 12, tasbihSessions: 0 } })],
      [QADA_LEDGER_KEY, JSON.stringify(createEmptyQadaLedger({ counts: { subh: 7, dhuhr: 2, fasting: 1 }, sameBaselines: true, dailyPace: 2 }))],
      [TASBIH_STATE_KEY, JSON.stringify({ presetId: "zahra", stage: 0, count: 15, completed: false, customTarget: 50, haptic: false })],
      [READER_PREFS_KEY, JSON.stringify({ fontSize: 24, lineHeight: 2.1, sepia: true })],
      [COLLECTIONS_KEY, JSON.stringify([{ id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [10, 20] }, { id: "col-other", name: "أدعية الصباح", isDefault: false, items: [30] }])],
      [TIMER_FILTERS_STORAGE_KEY, JSON.stringify({ nightPrayer: false, nawafil: true, taqibat: true, adhkar: false })],
      ["mafatih_shuruq", "1"]
    ];
    for (const [k, v] of multiEntries) ls.map.set(k, v);

    frames.resetScheduledCount();
    emitStorage(...multiEntries.map(([k]) => k));
    assert(frames.getScheduledCount() === 1, `Expected 7 rapid storage events to coalesce into 1 rAF, got ${frames.getScheduledCount()}`);
    frames.flush();

    assert(state.worshipHistory[todayKey]?.stations?.subh?.done === true, "Expected worshipHistory.subh to rehydrate");
    assert(state.qadaLedger.counts.subh === 7 && state.qadaLedger.counts.dhuhr === 2, "Expected qadaLedger to rehydrate");
    assert(state.tasbih.count === 15 && state.tasbih.haptic === false, "Expected tasbih state to rehydrate");
    assert(state.readerFontSize === 24 && state.readerSepia === true, "Expected reader prefs to rehydrate");
    assert(state.collections.length === 2 && state.bookmarks.includes(20), "Expected collections & bookmarks to rehydrate");
    assert(state.showShuruq === true && byId.get("toggleShuruq").checked === true, "Expected worship toggle to rehydrate");
    assert(state.timerFilters.adhkar === false, "Expected timer filters to rehydrate");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Multi-key storage sync must not write back (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

    // 3. event.key === null (localStorage.clear()) resets all watched keys to defaults without write-back
    ls.clear();
    emitStorage(null);
    frames.flush();
    assert(docEl.getAttribute("data-theme") === "light", `Expected theme reset to light after clear, got ${docEl.getAttribute("data-theme")}`);
    assert(docEl.getAttribute("data-contrast") === null, "Expected contrast attribute removed after clear");
    assert(Object.keys(state.worshipHistory).length === 0, "Expected worshipHistory cleared after event.key===null");
    assert(state.qadaLedger.counts.subh === 0, "Expected qadaLedger reset to 0 after event.key===null");
    assert(state.tasbih.count === 0 && state.tasbih.haptic === true, "Expected tasbih reset to defaults after event.key===null");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Clear sync must not write back (writes=${ls.getWriteCount()})`);

    // 4. Malformed JSON & SecurityError resilience
    ls.map.set(WORSHIP_HISTORY_KEY, "{broken json");
    ls.map.set(QADA_LEDGER_KEY, "[not valid");
    ls.map.set(TASBIH_STATE_KEY, "<<<");
    emitStorage(WORSHIP_HISTORY_KEY, QADA_LEDGER_KEY, TASBIH_STATE_KEY);
    frames.flush();
    assert(typeof state.worshipHistory === "object" && state.worshipHistory !== null, "Malformed worshipHistory JSON should fallback cleanly");

    ls.setThrowOnGet(true);
    emitStorage("mafatih_theme");
    reconcileStorageChangesOnVisible();
    frames.flush();
    ls.setThrowOnGet(false);

    // 5. visibilitychange catch-up sync detects background changes
    ls.clear();
    captureObservedStorageSnapshot();
    ls.resetCounters();
    ls.map.set("mafatih_theme", "dark");
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify(createEmptyQadaLedger({ counts: { subh: 3 }, sameBaselines: true })));
    const changed = reconcileStorageChangesOnVisible();
    frames.flush();
    assert(changed.includes("theme") && changed.includes("qadaLedger"), `Expected visibility sync to detect theme & qadaLedger, got ${changed.join(",")}`);
    assert(docEl.getAttribute("data-theme") === "dark", "Expected visibility sync to apply dark theme");
    assert(state.qadaLedger.counts.subh === 3, "Expected visibility sync to rehydrate qadaLedger");
    assert(ls.getWriteCount() === 0, "Visibility catch-up sync must not write back");

    // 5b. Cross-tab FIRED_ALERTS_KEY rehydration and TIMER_FILTERS_STORAGE_KEY alert-resync trigger
    {
      let alertResyncCalls = 0;
      withPatched(coreHooks, { scheduleNextStationAlert: () => { alertResyncCalls += 1; } }, () => {
        const civilNow = TzDate.getCivilDate(new Date(), getActiveTimeZone());
        const todayCivilKey = TzDate.formatCivilDateKey(civilNow.year, civilNow.month, civilNow.day);
        const peerTag = `${todayCivilKey}-dhuhr`;
        state.firedToday = {};
        ls.resetCounters();
        ls.map.set(FIRED_ALERTS_KEY, JSON.stringify({ [peerTag]: true }));
        emitStorage(FIRED_ALERTS_KEY);
        frames.flush();
        assert(
          state.firedToday[peerTag] === true,
          `Cross-tab FIRED_ALERTS_KEY storage event must rehydrate state.firedToday (got ${JSON.stringify(state.firedToday)})`
        );
        assert(ls.getWriteCount() === 0, `Cross-tab firedAlerts sync must not write back (writes=${ls.getWriteCount()})`);

        // timerFilters cross-tab change must trigger alert resync (scheduleNextStationAlert + background sync)
        ls.map.set(TIMER_FILTERS_STORAGE_KEY, JSON.stringify({ nightPrayer: false, nawafil: false, taqibat: true, adhkar: true }));
        emitStorage(TIMER_FILTERS_STORAGE_KEY);
        frames.flush();
        assert(
          alertResyncCalls >= 1,
          `Cross-tab TIMER_FILTERS_STORAGE_KEY change must trigger alert resync (calls=${alertResyncCalls})`
        );
      });
    }

    // 6. Read-modify-write concurrent prayer completions (Tab A marks Fajr; stale Tab B marks Dhuhr; Tab B unchecks Fajr)
    ls.clear();
    resetWorshipHistory();
    loadWorshipHistory();
    // Simulate Tab A marking Fajr complete directly in localStorage while Tab B's memory is stale
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 0, tasbihSessions: 0 }
    }));
    // Stale Tab B marks Dhuhr complete (debounced until flush)
    ls.resetCounters();
    syncStationToWorshipHistory(todayKey, "dhuhr", { done: true, steps: [] });
    assert(ls.getWriteCount() === 0, `Debounced syncStationToWorshipHistory must do 0 sync writes before flush, got ${ls.getWriteCount()}`);
    flushWorshipHistorySave();
    const afterConcurrentPrayers = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(afterConcurrentPrayers[todayKey]?.stations?.subh?.done === true, "Concurrent Dhuhr write erased Tab A's Fajr completion");
    assert(afterConcurrentPrayers[todayKey]?.stations?.dhuhr?.done === true, "Concurrent Dhuhr write failed to save Dhuhr");

    // Unchecking Fajr in Tab B removes only Fajr and keeps Dhuhr intact
    syncStationToWorshipHistory(todayKey, "subh", null);
    flushWorshipHistorySave();
    const afterUncheckFajr = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(!afterUncheckFajr[todayKey]?.stations?.subh, "Unchecking Fajr did not remove Fajr");
    assert(afterUncheckFajr[todayKey]?.stations?.dhuhr?.done === true, "Unchecking Fajr erased Dhuhr");

    // 6b. 5-prayer toggle burst performs 0 sync localStorage writes/reads before flush, and 1 read + 1 write on flush
    ls.resetCounters();
    for (const pid of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
      syncStationToWorshipHistory(todayKey, pid, { done: true, steps: [] });
    }
    assert(ls.getWriteCount() === 0, `Expected 0 localStorage.setItem writes during 5-prayer burst before flush, got ${ls.getWriteCount()}`);
    assert(ls.getReadCount() === 0, `Expected 0 localStorage.getItem reads during 5-prayer burst before flush, got ${ls.getReadCount()}`);
    flushWorshipHistorySave();
    assert(ls.getReadCount(WORSHIP_HISTORY_KEY) === 1, `Expected 1 ${WORSHIP_HISTORY_KEY} read on flush after 5-prayer burst, got ${ls.getReadCount(WORSHIP_HISTORY_KEY)}`);
    assert(ls.getReadCount(LINKED_BACKUP_ACTIVE_KEY) === 0, `Expected 0 ${LINKED_BACKUP_ACTIVE_KEY} reads once cached, got ${ls.getReadCount(LINKED_BACKUP_ACTIVE_KEY)}`);
    assert(ls.getWriteCount(WORSHIP_HISTORY_KEY) === 1, `Expected 1 ${WORSHIP_HISTORY_KEY} write on flush after 5-prayer burst, got ${ls.getWriteCount(WORSHIP_HISTORY_KEY)}`);

    // 6b1. Immediate loadWorshipHistory / loadProgressStore flushes pending debounced toggles, merges cross-tab edits, and stays zero-write when clean
    {
      ls.clear();
      resetWorshipHistory();
      loadWorshipHistory();
      ls.resetCounters();

      // Debounced station, fasting, excused-day, and dhikr toggles survive immediate loadWorshipHistory & loadProgressStore
      const dhikrDayKey = getIslamicDayKey() || todayKey;
      const prevDayKey = addHijriDateKeyDays(todayKey, -1);
      const fastDayKey = getFastingDayRuling(prevDayKey) === "prohibited"
        ? addHijriDateKeyDays(todayKey, -2)
        : prevDayKey;
      syncStationToWorshipHistory(todayKey, "dhuhr", { done: true, steps: [] });
      setWorshipDayFastingStatus(fastDayKey, "fasted");
      setWorshipDayExcused(todayKey, true);
      recordWorshipDhikr(7, false);
      assert(ls.getWriteCount(WORSHIP_HISTORY_KEY) === 0, "Pending toggles must remain debounced before reload");

      loadWorshipHistory();
      const afterLoadHist = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      assert(state.worshipHistory[todayKey]?.stations?.dhuhr?.done === true && afterLoadHist[todayKey]?.stations?.dhuhr?.done === true && state.worshipHistory[fastDayKey]?.fasting === "fasted" && afterLoadHist[fastDayKey]?.fasting === "fasted" && state.worshipHistory[todayKey]?.excused === true && afterLoadHist[todayKey]?.excused === true && state.worshipHistory[dhikrDayKey]?.dhikrTotal === 7 && afterLoadHist[dhikrDayKey]?.dhikrTotal === 7, "loadWorshipHistory must flush pending station, fasting, excused-day, and dhikr toggles before reloading");

      // Clean reload with no pending mutations performs zero writes and zero JSON.stringify calls
      ls.resetCounters();
      const origJsonStringify = JSON.stringify;
      let stringifyCount = 0;
      withPatched(JSON, { stringify(...args) { stringifyCount++; return origJsonStringify.apply(this, args); } }, () => {
        loadWorshipHistory();
        loadProgressStore();
      });
      assert(ls.getWriteCount(WORSHIP_HISTORY_KEY) === 0, `Clean reload must perform 0 writes, got ${ls.getWriteCount(WORSHIP_HISTORY_KEY)}`);
      assert(stringifyCount === 0, `Clean reload must perform 0 JSON.stringify calls, got ${stringifyCount}`);

      // Single-pass normalizeAndPruneWorshipHistory: legacy Gregorian key collision, expired pruning, unsorted/dup steps, non-canonical field coercion
      {
        const expiredKey = addHijriDateKeyDays(todayKey, -120);
        const targetGregKey = (() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        })();
        const dirtyPayload = {
          [expiredKey]: { stations: { subh: { done: true, steps: [0, 1] } }, dhikrTotal: 5, tasbihSessions: 1 },
          [todayKey]: { stations: { subh: { done: true, steps: [2, 0, 2, 1] } }, dhikrTotal: 3, tasbihSessions: 0, fasting: true, extraField: "drop" },
          [targetGregKey]: { stations: { dhuhr: { done: 1, steps: [1, 0] } }, dhikrTotal: 9, tasbihSessions: 2 }
        };
        ls.clear();
        resetWorshipHistory();
        ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify(dirtyPayload));
        ls.resetCounters();
        loadWorshipHistory();
        assert(!state.worshipHistory[expiredKey], "Single-pass loader must prune expired days beyond 90-day cutoff");
        const loadedToday = state.worshipHistory[todayKey];
        assert(loadedToday && loadedToday.stations?.subh?.done === true, "Single-pass loader must preserve surviving Hijri day stations");
        assert(JSON.stringify(loadedToday.stations.subh.steps) === "[0,1,2]", `Unsorted/duplicate steps must be deduplicated and sorted (got ${JSON.stringify(loadedToday.stations.subh.steps)})`);
        assert(loadedToday.fasting === "fasted" && !Object.hasOwn(loadedToday, "extraField"), "Non-canonical fasting=true and extra fields must be coerced/dropped");
        assert(ls.getWriteCount(WORSHIP_HISTORY_KEY) === 1, `Dirty payload load must persist cleaned history once (got ${ls.getWriteCount(WORSHIP_HISTORY_KEY)})`);
      }

      // Debounced toggle + concurrent cross-tab write in localStorage merges cleanly on immediate loadProgressStore
      const remoteHistory = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      remoteHistory[todayKey].stations.asr = { done: true, steps: [] };
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify(remoteHistory));
      syncStationToWorshipHistory(todayKey, "maghrib", { done: true, steps: [] });
      loadProgressStore();
      const afterCrossTabReload = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      assert(state.worshipHistory[todayKey]?.stations?.asr?.done === true && state.worshipHistory[todayKey]?.stations?.maghrib?.done === true && afterCrossTabReload[todayKey]?.stations?.asr?.done === true && afterCrossTabReload[todayKey]?.stations?.maghrib?.done === true, "Immediate loadProgressStore must merge pending local toggle with concurrent cross-tab write");

      // applyBackupRestore('replace') flushes pending pre-restore mutations before wiping so they cannot replay on reload
      syncStationToWorshipHistory(todayKey, "isha", { done: true, steps: [] });
      applyBackupRestore({
        data: {
          [WORSHIP_HISTORY_KEY]: {
            [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 0, tasbihSessions: 0 }
          }
        }
      }, "replace");
      loadProgressStore();
      loadWorshipHistory();
      const afterReplace = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      assert(afterReplace[todayKey]?.stations?.subh?.done === true && !afterReplace[todayKey]?.stations?.isha && !state.worshipHistory[todayKey]?.stations?.isha, "applyBackupRestore('replace') must flush pending mutations before wiping so stale pre-restore toggles cannot replay");
    }

    // 6b2. Shared-shell popover reuse & native dialog transition ordering
    {
      let popOpen = false, hideCalls = 0, showCalls = 0;
      const bodyHost = {
        children: [],
        appendChild(node) { node.parentNode = this; if (!this.children.includes(node)) this.children.push(node); return node; }
      };
      withPatched(document, { body: bodyHost }, () => {
        const fakePop = {
          id: "snack",
          hidden: true,
          parentNode: bodyHost,
          matches(sel) { return sel === ":popover-open" && popOpen; },
          showPopover() { showCalls++; popOpen = true; },
          hidePopover() { hideCalls++; popOpen = false; }
        };
        showTopLayerPopover(fakePop);
        assert(showCalls === 1 && hideCalls === 0, `First showTopLayerPopover should call showPopover once (show=${showCalls}, hide=${hideCalls})`);
        showTopLayerPopover(fakePop);
        assert(showCalls === 1 && hideCalls === 0, `Repeated showTopLayerPopover in same host must reuse open popover without hide/show thrash (show=${showCalls}, hide=${hideCalls})`);
        showTopLayerPopover(fakePop, { forcePromote: true });
        assert(showCalls === 2 && hideCalls === 1, `forcePromote must re-promote open popover (show=${showCalls}, hide=${hideCalls})`);

        const dialogEvents = [];
        let dlgHidden = true, dlgOpen = false, dlgPopOpen = false;
        let showPopoverSawOpenAttr = null, showPopoverSawModalOpen = null;
        const dlgAttrs = new Map();
        const fakeDlg = {
          isConnected: true,
          get hidden() { return dlgHidden; },
          set hidden(v) { dlgHidden = v; dialogEvents.push(`hidden=${v}`); },
          get open() { return dlgOpen; },
          set open(v) { dlgOpen = v; },
          getAttribute(k) { return dlgAttrs.has(k) ? dlgAttrs.get(k) : null; },
          hasAttribute(k) { return dlgAttrs.has(k); },
          setAttribute(k, v) { dlgAttrs.set(k, String(v)); if (k === "open") { dlgOpen = true; dialogEvents.push("attr:open"); } },
          removeAttribute(k) { dlgAttrs.delete(k); if (k === "open") dlgOpen = false; },
          matches(sel) { return sel === ":popover-open" && dlgPopOpen; },
          dispatchEvent(ev) { dialogEvents.push(`event:${ev?.type}`); return true; },
          appendChild(node) { node.parentNode = this; dialogEvents.push(`append:${node.id}`); return node; },
          showPopover() {
            showPopoverSawOpenAttr = dlgAttrs.has("open");
            showPopoverSawModalOpen = document.documentElement?.dataset?.modalOpen === "true";
            dlgPopOpen = true;
            dialogEvents.push("showPopover");
          },
          hidePopover() { dlgPopOpen = false; dialogEvents.push("hidePopover"); },
          showModal() { dlgOpen = true; dialogEvents.push("showModal"); }
        };
        openNativeDialog(fakeDlg);
        const showIdx = dialogEvents.indexOf("showPopover");
        const openAttrIdx = dialogEvents.indexOf("attr:open");
        const firstAppendIdx = dialogEvents.findIndex(e => e.startsWith("append:"));
        assert(dialogEvents.indexOf("hidden=false") !== -1 && dialogEvents.indexOf("hidden=false") < showIdx && !dialogEvents.includes("showModal") && dlgAttrs.get("popover") === "manual" && dlgAttrs.get("aria-modal") === "true" && fakeDlg.open === true, `openNativeDialog must unhide and promote via popover="manual" + showPopover() without showModal() (${dialogEvents.join(",")})`);
        assert(showPopoverSawOpenAttr === false && showPopoverSawModalOpen === false && openAttrIdx > showIdx && (firstAppendIdx === -1 || firstAppendIdx > showIdx) && document.documentElement?.dataset?.modalOpen === "true", `openNativeDialog must defer open="", html[data-modal-open], and overlay reparenting until after showPopover() (${dialogEvents.join(",")})`);
        closeNativeDialog(fakeDlg);
        assert(dialogEvents.includes("hidePopover") && dialogEvents.includes("hidden=true") && dialogEvents.includes("event:close") && fakeDlg.open === false, `closeNativeDialog must hidePopover, clear open, hide dialog, and dispatch close event (${dialogEvents.join(",")})`);

        // Non-popover fallback must use non-modal show() and close()
        const fbEvents = [];
        let fbHidden = true, fbOpen = false;
        const fallbackDlg = {
          isConnected: true,
          get hidden() { return fbHidden; },
          set hidden(v) { fbHidden = v; fbEvents.push(`hidden=${v}`); },
          get open() { return fbOpen; },
          appendChild(node) { node.parentNode = this; return node; },
          show() { fbOpen = true; fbEvents.push("show"); },
          showModal() { fbOpen = true; fbEvents.push("showModal"); },
          close() { fbOpen = false; fbEvents.push(`close(hidden=${fbHidden})`); }
        };
        openNativeDialog(fallbackDlg);
        assert(fbEvents.indexOf("hidden=false") !== -1 && fbEvents.indexOf("hidden=false") < fbEvents.indexOf("show") && !fbEvents.includes("showModal"), `openNativeDialog fallback without showPopover must unhide before non-modal show() (${fbEvents.join(",")})`);
        closeNativeDialog(fallbackDlg);
        assert(fbEvents.includes("close(hidden=true)"), `closeNativeDialog fallback must set dlg.hidden = true before calling dlg.close() (${fbEvents.join(",")})`);
      });
    }

    // 6c. linkedBackupActiveCache invalidates on cross-tab storage event (key or null) and visibility sync
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();
    assert(isLinkedBackupActiveCached() === false, "Expected linkedBackupActiveCache to warm as false");
    ls.map.set(LINKED_BACKUP_ACTIVE_KEY, "1");
    assert(isLinkedBackupActiveCached() === false, "Expected cached linkedBackupActive flag to stay false before invalidation");
    handleCrossTabStorageEvent({ key: LINKED_BACKUP_ACTIVE_KEY, storageArea: ls });
    assert(isLinkedBackupActiveCached() === true, "Expected storage event for LINKED_BACKUP_ACTIVE_KEY to invalidate cache");
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();
    assert(isLinkedBackupActiveCached() === false, "Expected reconcileStorageChangesOnVisible() to invalidate linkedBackupActiveCache");
    ls.map.set(LINKED_BACKUP_ACTIVE_KEY, "1");
    handleCrossTabStorageEvent({ key: null, storageArea: ls });
    frames.flush();
    assert(isLinkedBackupActiveCached() === true, "Expected storage event with key===null to invalidate linkedBackupActiveCache");
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();

    // 6d. Unified owner-scoped read-through raw/JSON cache, defensive copy isolation, fresh:true, & syncSavedDeedMetaCache guard
    {
      const testKey = "mafatih_test_cache_v43";
      ls.clear();
      ls.map.set(testKey, JSON.stringify({ nested: { list: [1, 2], flag: true } }));
      ls.resetCounters();

      // Raw read-through cache hit (1 getItem across multiple reads)
      const r1 = safeGetStorageItem(testKey);
      const r2 = safeGetStorageItem(testKey);
      assert(r1 === r2 && ls.getReadCount(testKey) === 1, `Expected 1 localStorage.getItem for cached raw reads, got ${ls.getReadCount(testKey)}`);

      // JSON read-through cache hit (0 extra getItem, 1 JSON.parse across multiple reads) + defensive copy isolation
      const origParse = JSON.parse;
      let parseCount = 0;
      withPatched(JSON, { parse: (...args) => { parseCount++; return origParse(...args); } }, () => {
        const j1 = readLocalStorageJson(testKey, null, { plainObject: true });
        assert(j1 && j1.nested.list.length === 2, "Expected parsed nested JSON from readLocalStorageJson");
        j1.nested.list.push(999);
        j1.nested.flag = false;
        const j2 = readLocalStorageJson(testKey, null, { plainObject: true });
        assert(parseCount === 1, `Expected 1 JSON.parse for cached JSON reads, got ${parseCount}`);
        assert(ls.getReadCount(testKey) === 1, `Expected 0 extra getItem calls on cached JSON read, got ${ls.getReadCount(testKey)}`);
        assert(j2.nested.list.length === 2 && j2.nested.flag === true, "Mutating returned JSON object must not corrupt cached entry");
      });

      // fresh: true bypasses cache and refreshes cached entry
      ls.map.set(testKey, JSON.stringify({ nested: { list: [7], flag: false } }));
      assert(readLocalStorageJson(testKey, null).nested.list[0] === 1, "Expected stale cached JSON before fresh:true read");
      const jFresh = readLocalStorageJson(testKey, null, { fresh: true });
      assert(jFresh.nested.list.length === 1 && jFresh.nested.list[0] === 7, "Expected fresh:true read to bypass cache");
      const readsAfterFresh = ls.getReadCount(testKey);
      const jAfterFresh = readLocalStorageJson(testKey, null);
      assert(jAfterFresh.nested.list[0] === 7 && ls.getReadCount(testKey) === readsAfterFresh, "Expected fresh:true read to refresh cache");

      // invalidateStorageCacheKey & clearStorageCache perform zero writes
      ls.resetWriteCount();
      ls.map.set(testKey, JSON.stringify({ v: 2 }));
      invalidateStorageCacheKey(testKey);
      assert(readLocalStorageJson(testKey, null)?.v === 2, "invalidateStorageCacheKey must evict key");
      ls.map.set(testKey, JSON.stringify({ v: 3 }));
      clearStorageCache();
      assert(readLocalStorageJson(testKey, null)?.v === 3, "clearStorageCache must evict all keys");
      assert(ls.getWriteCount() === 0, `Cache invalidation must perform 0 writes, got ${ls.getWriteCount()}`);

      // Owner-swap auto-invalidation when globalThis.localStorage reference changes
      const altLs = createMockStorage({ initial: { [testKey]: JSON.stringify({ owner: "alt" }) } });
      withPatched(globalThis, { localStorage: altLs }, () => {
        assert(readLocalStorageJson(testKey, null)?.owner === "alt", "Swapping globalThis.localStorage owner must auto-invalidate cache");
        assert(altLs.getReadCount(testKey) === 1, `Expected 1 read on new owner, got ${altLs.getReadCount(testKey)}`);
      });
      assert(readLocalStorageJson(testKey, null)?.v === 3, "Restoring original localStorage owner must auto-invalidate cache");

      // Write/remove keep cache coherent
      safeSetStorageItem(testKey, JSON.stringify({ v: 4 }));
      const readsBeforePostWrite = ls.getReadCount(testKey);
      assert(readLocalStorageJson(testKey, null)?.v === 4 && ls.getReadCount(testKey) === readsBeforePostWrite, "safeSetStorageItem must update cache without extra getItem");
      safeRemoveStorageItem(testKey);
      assert(safeGetStorageItem(testKey) === null && ls.getReadCount(testKey) === readsBeforePostWrite, "safeRemoveStorageItem must cache null without extra getItem");

      // syncSavedDeedMetaCache partial-catalog degradation guard & zero-write no-op when unchanged
      withPatched(state, { dataById: state.dataById, catalogScope: state.catalogScope }, () => {
        try {
          const fullDeed = { id: 3, title: "التعقيبات المشتركة", type: "تعقيبات", book: "الباب الأول: الأدعية والتعقيبات", main: "في التعقيبات المشتركة", category: "التعقيبات والأذكار", about: "تعقيب وذكر مأثور بعد الصلاة.", temporal: "يومي / أوقات اليوم", tags: ["التعقيبات", "الأذكار", "أعمال يومية"], entry_kind: "practice", requires_wudu: false, canonical_id: 3 };
          const partialHomeDeed = { id: 3, title: "التعقيبات المشتركة", type: "تعقيبات", main: "في التعقيبات المشتركة", temporal: "يومي / أوقات اليوم" };
          state.catalogScope = "full";
          state.dataById = new Map([[3, fullDeed]]);
          syncSavedDeedMetaCache({ savedIds: [3] });
          ls.resetCounters();

          // Partial home catalog must NOT degrade richer cached metadata and must perform 0 writes
          state.catalogScope = "home";
          state.dataById = new Map([[3, partialHomeDeed]]);
          const partialWrite = syncSavedDeedMetaCache({ savedIds: [3] });
          assert(partialWrite === false, "Partial home syncSavedDeedMetaCache must return false when existing metadata is richer/unchanged");
          assert(ls.getWriteCount("mafatih_saved_deed_meta_v1") === 0, `Partial home syncSavedDeedMetaCache must perform 0 writes, got ${ls.getWriteCount("mafatih_saved_deed_meta_v1")}`);
          const preserved = readSavedDeedMetaCache()["3"];
          assert(preserved && preserved.book === fullDeed.book && preserved.category === fullDeed.category && preserved.about === fullDeed.about && Array.isArray(preserved.tags) && preserved.tags.length === 3 && preserved.entry_kind === "practice" && preserved.requires_wudu === false && preserved.canonical_id === 3, "Partial home catalog must preserve all richer cached metadata fields");

          // Full catalog re-sync when unchanged must also perform 0 writes
          state.catalogScope = "full";
          state.dataById = new Map([[3, fullDeed]]);
          const unchangedWrite = syncSavedDeedMetaCache({ savedIds: [3] });
          assert(unchangedWrite === false && ls.getWriteCount("mafatih_saved_deed_meta_v1") === 0, "Full catalog syncSavedDeedMetaCache must skip writing when metadata is unchanged");

          // Incremental changedIds/removedIds with defer:true updates in-memory cache immediately with 0 sync writes, then flushes cleanly after 250ms debounce
          const extraDeed = { id: 4, title: "دعاء الصباح", type: "أدعية", main: "أدعية الصباح" };
          state.dataById.set(4, extraDeed);
          const deedMetaTimers = createFakeTimerScheduler();
          withPatched(globalThis, { setTimeout: deedMetaTimers.setTimeout, clearTimeout: deedMetaTimers.clearTimeout }, () => {
            ls.resetCounters();
            const incAdd = syncSavedDeedMetaCache({ changedIds: [4], defer: true });
            assert(incAdd === true && ls.getWriteCount("mafatih_saved_deed_meta_v1") === 0, "Deferred incremental syncSavedDeedMetaCache add must perform 0 sync writes");
            assert(deedMetaTimers.timers.size === 1 && [...deedMetaTimers.timers.values()][0].delay === 250, "Deferred syncSavedDeedMetaCache must schedule a 250ms debounce timer");
            assert(readSavedDeedMetaCache()["4"]?.title === extraDeed.title && readSavedDeedMetaCache()["3"]?.title === fullDeed.title, "readSavedDeedMetaCache must reflect pending incremental add immediately");
            deedMetaTimers.flushAll();
            assert(ls.getWriteCount("mafatih_saved_deed_meta_v1") === 1 && JSON.parse(ls.getItem("mafatih_saved_deed_meta_v1") || "{}")["4"]?.title === extraDeed.title, "Debounced syncSavedDeedMetaCache flush must persist pending incremental metadata");

            ls.resetCounters();
            const incRem = syncSavedDeedMetaCache({ removedIds: [4], defer: true });
            assert(incRem === true && ls.getWriteCount("mafatih_saved_deed_meta_v1") === 0 && !readSavedDeedMetaCache()["4"], "Deferred incremental remove must evict key in memory with 0 sync writes");
            assert(deedMetaTimers.timers.size === 1, "Deferred incremental remove must schedule a pending debounce timer");
            // Storage cache reset cancels pending deferred metadata write so external updates are not overwritten
            ls.map.set("mafatih_saved_deed_meta_v1", JSON.stringify({ 3: fullDeed, 4: extraDeed }));
            invalidateStorageCacheKey("mafatih_saved_deed_meta_v1");
            assert(deedMetaTimers.timers.size === 0, "Storage cache reset must cancel pending deferred metadata timer");
            deedMetaTimers.flushAll();
            assert(ls.getWriteCount("mafatih_saved_deed_meta_v1") === 0 && readSavedDeedMetaCache()["4"]?.title === extraDeed.title, "Storage cache reset must cancel pending deferred metadata writes");
          });

          // Per-collection Set index: getItemCollectionIds matches raw & canonical IDs in O(1)
          const prevCols = state.collections;
          try {
            state.collections = [
              { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [3] },
              { id: "col-idx-test", name: "مختارات", isDefault: false, items: [4] }
            ];
            assert(getItemCollectionIds(3).includes(DEFAULT_COLLECTION_ID) && !getItemCollectionIds(3).includes("col-idx-test"), "getItemCollectionIds must return matching collection IDs via Set index");
            assert(getItemCollectionIds("4").includes("col-idx-test") && getItemCollectionIds(999999).length === 0, "getItemCollectionIds must handle string numeric IDs and absent IDs");
          } finally {
            state.collections = prevCols;
          }
        } finally {
          safeRemoveStorageItem("mafatih_saved_deed_meta_v1");
        }
      });
    }

    // 7. Read-modify-write debounced dhikr taps + concurrent prayer completion
    ls.clear();
    resetWorshipHistory();
    loadWorshipHistory();
    ls.resetCounters();
    const dhikrDayKey = getIslamicDayKey();
    for (let i = 0; i < 5; i++) {
      recordWorshipDhikr(1, false);
    }
    assert(ls.getWriteCount() === 0, `Debounced recordWorshipDhikr must do 0 sync writes, got ${ls.getWriteCount()}`);
    // Meanwhile Tab B marks Fajr complete and adds 3 dhikr
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [dhikrDayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 3, tasbihSessions: 0 }
    }));
    // Now Tab A flushes its 5 pending taps
    flushWorshipHistorySave();
    const afterDhikrFlush = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(afterDhikrFlush[dhikrDayKey]?.stations?.subh?.done === true, "Dhikr flush erased Tab B's Fajr completion");
    assert(afterDhikrFlush[dhikrDayKey]?.dhikrTotal === 8, `Expected merged dhikrTotal=8 (3+5), got ${afterDhikrFlush[dhikrDayKey]?.dhikrTotal}`);

    // 8. Read-modify-write concurrent Qada mutations
    ls.clear();
    loadQadaLedger();
    // Tab A writes subh: 4 in storage while Tab B has stale subh: 0
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify(createEmptyQadaLedger({ counts: { subh: 4 }, sameBaselines: true })));
    adjustQadaCategory("dhuhr", 3);
    const afterQadaMerge = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterQadaMerge.counts?.subh === 4 && afterQadaMerge.counts?.dhuhr === 3, `Concurrent Qada edit lost data: subh=${afterQadaMerge.counts?.subh}, dhuhr=${afterQadaMerge.counts?.dhuhr}`);

    // logQadaDay reads latest before decrementing
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify(createEmptyQadaLedger({
      counts: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, ayat: 2, fasting: 1 },
      sameBaselines: true
    })));
    logQadaDay();
    const afterLogDay = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterLogDay.counts?.subh === 4 && afterLogDay.counts?.ayat === 2, `logQadaDay did not read latest storage: subh=${afterLogDay.counts?.subh}, ayat=${afterLogDay.counts?.ayat}`);

    // resetQadaLedger reads latest before resetting
    resetQadaLedger();
    const afterQadaReset = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterQadaReset.counts?.subh === 0 && afterQadaReset.counts?.ayat === 0, "resetQadaLedger did not clear latest storage");

    // 9. Read-modify-write concurrent Tasbih state (haptic change in Tab A preserved when stale Tab B taps and flushes)
    ls.clear();
    loadTasbihState();
    assert(state.tasbih.haptic === true, "Expected default tasbih haptic=true");
    // Tab A disables haptic in storage while Tab B still has haptic=true in memory
    ls.map.set(TASBIH_STATE_KEY, JSON.stringify({
      presetId: "zahra",
      stage: 0,
      count: 0,
      completed: false,
      customTarget: 99,
      haptic: false
    }));
    tapTasbih();
    tapTasbih();
    flushPendingTasbihPersistence();
    const afterTasbihFlush = JSON.parse(ls.getItem(TASBIH_STATE_KEY) || "{}");
    assert(afterTasbihFlush.count === 2, `Expected tasbih count=2, got ${afterTasbihFlush.count}`);
    assert(afterTasbihFlush.haptic === false, "Stale Tab B tasbih flush overwrote Tab A's haptic=false");
    assert(afterTasbihFlush.customTarget === 99, "Stale Tab B tasbih flush overwrote Tab A's customTarget=99");
    setTasbihHaptic(true);
    const afterHapticToggle = JSON.parse(ls.getItem(TASBIH_STATE_KEY) || "{}");
    assert(afterHapticToggle.haptic === true && afterHapticToggle.count === 2, "setTasbihHaptic should preserve count");

    // 10. Read-modify-write concurrent Collections
    ls.clear();
    state.collections = [{ id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [] }];
    state.bookmarks = [];
    // Tab A creates a custom collection in storage
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [] },
      { id: "col-tab-a", name: "مجموعة أ", isDefault: false, items: [7] }
    ]));
    // Stale Tab B toggles item 42 in default favorites
    toggleItemInCollection(DEFAULT_COLLECTION_ID, 42);
    const afterColToggle = JSON.parse(ls.getItem(COLLECTIONS_KEY) || "[]");
    assert(afterColToggle.some(c => c.id === "col-tab-a"), "Stale Tab B toggleItemInCollection erased Tab A's collection");
    assert(afterColToggle[0]?.items?.includes(42), "toggleItemInCollection did not save item 42");
    const createdB = createCollection("مجموعة ب");
    assert(createdB.ok === true && state.collections.length === 3, "createCollection should preserve both existing collections");

    // 11. setHijriOffset(+1 / -1) shifts Qada reconciled dates in lockstep with worshipHistory (0 duplicate pending accrual)
    ls.clear();
    state.hijriOffset = 0;
    setHijriOffset(0);
    const todayKey0 = getHijriDateKey(state.hijri);
    const prevKey0 = addHijriDateKeyDays(todayKey0, -1);
    state.worshipHistory = {
      [prevKey0]: { completed: ["subh", "dhuhr", "asr"], done: {}, dhikr: {} }
    };
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify(state.worshipHistory));
    const initQada = createEmptyQadaLedger({
      counts: { maghrib: 1, isha: 1 },
      sameBaselines: true,
      autoAccrualEnabled: true,
      lastReconciledDate: prevKey0,
      reconciledDates: [prevKey0]
    });
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify(initQada));
    state.qadaLedger = initQada;
    setHijriOffset(1);
    const shiftedPlus = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    const expectedPlusKey = addHijriDateKeyDays(prevKey0, 1);
    assert(shiftedPlus.lastReconciledDate === expectedPlusKey, `setHijriOffset(+1) should shift lastReconciledDate to ${expectedPlusKey}, got ${shiftedPlus.lastReconciledDate}`);
    assert(Array.isArray(shiftedPlus.reconciledDates) && shiftedPlus.reconciledDates.includes(expectedPlusKey), "setHijriOffset(+1) should shift reconciledDates");
    const pendingPlus = getPendingQadaAccrual(state.worshipHistory, shiftedPlus);
    assert(pendingPlus.totalMissed === 0, `setHijriOffset(+1) should not re-flag reconciled prayers as missed (got ${pendingPlus.totalMissed})`);

    setHijriOffset(0);
    const shiftedBack = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(shiftedBack.lastReconciledDate === prevKey0, `setHijriOffset(-1 back to 0) should shift lastReconciledDate back to ${prevKey0}, got ${shiftedBack.lastReconciledDate}`);
    const pendingBack = getPendingQadaAccrual(state.worshipHistory, shiftedBack);
    assert(pendingBack.totalMissed === 0, `setHijriOffset(-1 back to 0) should report 0 duplicate missed prayers (got ${pendingBack.totalMissed})`);

    // 12. Cross-tab location & calcSettings events recompute state.hijri and reschedule sunset rollover with 0 write-backs while preserving non-today selectedDay
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const rolloverScheduledDelays = [];
    let mockTimerSeq = 1000;
    const setActivePageConfigForTest = cfg => withTestEnv({ globals: { document: undefined } }, () => bootPage(cfg));
    withMockEnv(
      {
        globals: {
          setTimeout: (fn, delay) => {
            if (typeof delay === "number" && delay >= 1000) {
              rolloverScheduledDelays.push(delay);
              return ++mockTimerSeq;
            }
            return origSetTimeout(fn, delay);
          },
          clearTimeout: id => {
            if (typeof id === "number" && id > 1000) return;
            return origClearTimeout(id);
          }
        },
        cleanup() {
          setActivePageConfigForTest(null);
        }
      },
      () => {
      setActivePageConfigForTest({ pageId: "tracker" });
      assert(hasActivePageConfig() === true, "Test setup must activate page config before rollover test");

      const customSelected = { year: 1448, month: 1, day: 10 };
      state.hijri = { year: 1440, month: 1, day: 1 };
      state.viewHijri = { ...customSelected };
      state.selectedDay = { ...customSelected };
      rolloverScheduledDelays.length = 0;
      const writesBeforeLoc = ls.getWriteCount();
      ls.map.set("mafatih_location", JSON.stringify(BAGHDAD_LOCATION));
      emitStorage("mafatih_location");
      frames.flush();
      assert(ls.getWriteCount() === writesBeforeLoc, `Cross-tab location sync must perform 0 storage write-backs (got ${ls.getWriteCount() - writesBeforeLoc})`);
      assert(state.hijri.year !== 1440, "Cross-tab location sync must recompute stale state.hijri");
      assert(state.selectedDay.year === 1448 && state.selectedDay.day === 10, "Cross-tab location sync must preserve user-selected non-today selectedDay");
      assert(rolloverScheduledDelays.length === 2, `Cross-tab location sync on active /tracker must reschedule sunset rollover and tracker boundary timers once each (got ${rolloverScheduledDelays.length})`);

      rolloverScheduledDelays.length = 0;
      const writesBeforeCalc = ls.getWriteCount();
      state.hijri = { year: 1440, month: 1, day: 1 };
      state.selectedDay = { year: 1440, month: 1, day: 1 };
      ls.map.set("mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi" }));
      emitStorage("mafatih_calc_settings");
      frames.flush();
      assert(ls.getWriteCount() === writesBeforeCalc, `Cross-tab calcSettings sync must perform 0 storage write-backs (got ${ls.getWriteCount() - writesBeforeCalc})`);
      assert(state.hijri.year !== 1440 && state.selectedDay.year === state.hijri.year, "Cross-tab calcSettings sync must update state.hijri and today-matched selectedDay");
      assert(rolloverScheduledDelays.length === 2, `Cross-tab calcSettings sync on active /tracker must reschedule sunset rollover and tracker boundary timers once each (got ${rolloverScheduledDelays.length})`);

      // When no page config is active, syncCrossTabRollover must safely skip timer scheduling without throwing
      setActivePageConfigForTest(null);
      assert(hasActivePageConfig() === false, "hasActivePageConfig() must be false when activePageConfig is null");
      rolloverScheduledDelays.length = 0;
      const writesNoConfig = ls.getWriteCount();
      ls.map.set("mafatih_location", JSON.stringify(NAJAF_LOCATION));
      emitStorage("mafatih_location");
      frames.flush();
      assert(ls.getWriteCount() === writesNoConfig, "Cross-tab location sync with no active page config must perform 0 write-backs");
      assert(rolloverScheduledDelays.length === 0, `Cross-tab location sync must skip sunset rollover timer when no page config is active (got ${rolloverScheduledDelays.length})`);

      // Cross-tab location clear must transition locationStatus to "failed", clear dataset.locResolving, and remove data-sk
      const summaryEl = byId.get("settingsLocationSummary");
      docEl.dataset.locResolving = "1";
      summaryEl.setAttribute("data-sk", "");
      state.locationStatus = "resolving";
      const writesBeforeClear = ls.getWriteCount();
      ls.clear();
      emitStorage(null);
      frames.flush();
      assert(state.coords === null && state.locationStatus === "failed", `Cross-tab storage clear must set locationStatus='failed' (got ${state.locationStatus})`);
      assert(docEl.dataset.locResolving === undefined, `Cross-tab storage clear must clear dataset.locResolving (got ${docEl.dataset.locResolving})`);
      assert(!summaryEl.hasAttribute("data-sk"), "Cross-tab storage clear must remove data-sk from #settingsLocationSummary");
      assert(ls.getWriteCount() === writesBeforeClear, "Cross-tab location clear must perform 0 write-backs");

      // Cross-tab valid coordinates must restore locationStatus="resolved"
      ls.map.set(LOCATION_STORAGE_KEY, JSON.stringify(NAJAF_LOCATION));
      emitStorage(LOCATION_STORAGE_KEY);
      frames.flush();
      assert(state.locationStatus === "resolved" && state.coords?.lat === 31.9996, `Cross-tab valid location sync must preserve locationStatus='resolved' (got ${state.locationStatus})`);
      }
    );

    // 13. Cross-tab worshipToggles refreshes active tracker, marks inactive tracker dirty, invalidates worship cache, and performs 0 write-backs
    {
      let trackerRenderCalls = 0;
      withMockEnv(
        {
          state: ["activeTab", "renderedTabs", "dirtyTabs", "stations", "showShuruq", "showAsrFadila", "showIshaOpt"],
          lazyHooks: { renderTrackerTab: () => { trackerRenderCalls += 1; } }
        },
        () => {
          for (const c of [
            { page: "tracker", rendered: true, key: "mafatih_asr_fadila", prop: "showAsrFadila", expRender: 1, expDirty: false, label: "active tracker" },
            { page: "settings", rendered: false, key: "mafatih_isha_opt", prop: "showIshaOpt", expRender: 0, expDirty: true, label: "inactive tracker" }
          ]) {
            trackerRenderCalls = 0;
            doc.body.dataset.page = c.page;
            state.activeTab = c.page;
            state.renderedTabs.tracker = c.rendered;
            state.renderedTabs.times = false;
            state.dirtyTabs.tracker = false;
            state.stations = [{ id: "subh", isCore: true }];
            state[c.prop] = false;
            const prevWrites = ls.getWriteCount();
            ls.map.set(c.key, "1");
            emitStorage(c.key);
            frames.flush();
            assert(state[c.prop] === true, `Cross-tab worshipToggles must update state.${c.prop}`);
            assert(state.stations.length === 0, `Cross-tab worshipToggles on ${c.label} must invalidate worship cache`);
            assert(trackerRenderCalls === c.expRender, `Cross-tab worshipToggles on ${c.label} expected ${c.expRender} renders (got ${trackerRenderCalls})`);
            assert(state.dirtyTabs.tracker === c.expDirty, `Cross-tab worshipToggles on ${c.label} expected dirtyTabs.tracker=${c.expDirty}`);
            assert(ls.getWriteCount() === prevWrites, `Cross-tab worshipToggles on ${c.label} must perform 0 write-backs`);
          }
        }
      );
      doc.body.dataset.page = "tracker";
    }

    // 14 & 15. Cross-tab alert rescheduling, SW sync, and unified LOCATION_SETTINGS_KEY reload with 0 write-backs
    const withCrossTabAlertEnv = (page, fn) => {
      const schedCalls = [], swCalls = [];
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };
      withTestEnv(
        {
          presets: ["worshipHistory", "alerts"],
          serviceWorker: createMockServiceWorker(),
          globals: { Notification: { permission: "granted" } },
          state: ["activeTab", "renderedTabs", "dirtyTabs", "viewHijri", "selectedDay", "showShuruq", "showAsrFadila", "showIshaOpt"],
          coreHooks: {
            isWorshipCacheValid: () => false,
            buildWorshipStations: () => [fakeStation],
            syncScheduleToServiceWorker: (_ref, core, force) => {
              swCalls.push({ force: Boolean(force), coreCount: core.length, method: state.calcSettings?.method });
              return { stations: core };
            }
          },
          lazyHooks: {
            scheduleNextStationAlert: (_now, stations) => {
              schedCalls.push({ count: Array.isArray(stations) ? stations.length : -1, method: state.calcSettings?.method });
            }
          },
          cleanup: () => { doc.body.dataset.page = "tracker"; }
        },
        () => {
          doc.body.dataset.page = page;
          state.activeTab = page;
          state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
          fn({ schedCalls, swCalls });
        }
      );
    };

    withCrossTabAlertEnv("settings", ({ schedCalls, swCalls }) => {
      state.renderedTabs.times = false;
      state.renderedTabs.tracker = false;
      state.excusedPauseActive = false;
      state.worshipHistory = {};
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      emitStorage(WORSHIP_HISTORY_KEY);
      frames.flush();
      schedCalls.length = 0;
      swCalls.length = 0;

      const checkDomainResync = (label, key, value) => {
        const prevSched = schedCalls.length;
        const prevSw = swCalls.length;
        const prevWrites = ls.getWriteCount();
        ls.map.set(key, value);
        emitStorage(key);
        frames.flush();
        assert(schedCalls.length === prevSched + 1, `Cross-tab ${label} on non-times page must reschedule in-page alert (got +${schedCalls.length - prevSched})`);
        assert(swCalls.length === prevSw + 1 && swCalls[swCalls.length - 1].force === true, `Cross-tab ${label} on non-times page must force-sync SW schedule (got +${swCalls.length - prevSw})`);
        assert(ls.getWriteCount() === prevWrites, `Cross-tab ${label} resync must perform 0 storage write-backs`);
      };

      for (const [label, key, value] of [
        ["location", "mafatih_location", JSON.stringify(NAJAF_LOCATION)],
        ["calcSettings", "mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 3 } })],
        ["hijriOffset", "mafatih_hijri_offset", "1"],
        ["worshipToggles", "mafatih_asr_fadila", "0"],
        ["worshipHistory per-day excused=true", WORSHIP_HISTORY_KEY, JSON.stringify({ [todayKey]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true } })]
      ]) checkDomainResync(label, key, value);

      const schedBeforeNonExcused = schedCalls.length;
      const swBeforeNonExcused = swCalls.length;
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 0, excused: true } }));
      emitStorage(WORSHIP_HISTORY_KEY);
      frames.flush();
      assert(schedCalls.length === schedBeforeNonExcused && swCalls.length === swBeforeNonExcused, "Cross-tab non-excused worshipHistory update must not trigger redundant alert/SW resync");

      checkDomainResync("worshipHistory per-day excused removed", WORSHIP_HISTORY_KEY, JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 0 } }));

      lazyHooks.scheduleNextStationAlert = undefined;
      coreHooks.scheduleNextStationAlert = undefined;
      const swBeforeFallback = swCalls.length;
      ls.map.set("mafatih_shuruq", "0");
      emitStorage("mafatih_shuruq");
      frames.flush();
      assert(swCalls.length === swBeforeFallback + 1 && swCalls[swCalls.length - 1].force === true, "Cross-tab resync without scheduleNextStationAlert must not throw and must still trigger SW sync");
    });

    withCrossTabAlertEnv("times", ({ schedCalls, swCalls }) => {
      state.renderedTabs.times = true;
      state.calcSettings = { method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 } };
      ls.map.delete(LOCATION_STORAGE_KEY);
      ls.map.delete(CALC_SETTINGS_KEY);
      ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({ version: 1, ...BAGHDAD_LOCATION, source: "catalog", method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi" }));
      captureObservedStorageSnapshot();
      ls.resetCounters();

      for (const c of [
        { mode: "storage", label: "storage event", payload: { version: 1, ...NAJAF_LOCATION, source: "catalog", method: "Tehran", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 2 } }, adjKey: "fajr", adjVal: 2 },
        { mode: "visibility", label: "visibility sync", payload: { version: 1, lat: 32.616, lng: 44.0249, cityAr: "كربلاء", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog", method: "Karachi", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { maghrib: -3 } }, adjKey: "maghrib", adjVal: -3 }
      ]) {
        ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify(c.payload));
        if (c.mode === "storage") {
          emitStorage(LOCATION_SETTINGS_KEY);
        } else {
          const visChanged = reconcileStorageChangesOnVisible();
          assert(visChanged.includes("location"), `Visibility sync must detect unified LOCATION_SETTINGS_KEY change (got ${visChanged.join(",")})`);
        }
        frames.flush();
        assert(state.location.cityAr === c.payload.cityAr, `Unified LOCATION_SETTINGS_KEY ${c.label} must update location (got ${state.location?.cityAr})`);
        assert(state.calcSettings.method === c.payload.method && state.calcSettings.adjustments?.[c.adjKey] === c.adjVal, `Unified LOCATION_SETTINGS_KEY ${c.label} must reload state.calcSettings`);
        assert(schedCalls[schedCalls.length - 1]?.method === c.payload.method, `${c.label} alert resync must see updated ${c.payload.method} calcSettings`);
        assert(swCalls[swCalls.length - 1]?.method === c.payload.method && swCalls[swCalls.length - 1]?.force === true, `${c.label} SW resync must see updated ${c.payload.method} calcSettings with force=true`);
        assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Unified LOCATION_SETTINGS_KEY ${c.label} must perform 0 write-backs (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);
      }
    });
    }
  );

  await runColdExcusedVisibilitySync(assert);
  await runColdExcusedToggleSync(assert);
}

async function runAsyncTzSyncChecks(assert) {
  const ls = createMockStorage();
  const { doc } = createMockDocument({ page: "settings", elements: [] });

  const gpsCases = [
    { name: "Zabol", lat: 31.0294, lng: 61.4974, cityAr: "زابل", countryAr: "إيران", expectedTz: "Asia/Tehran" },
    { name: "Dakhla", lat: 23.6848, lng: -15.9570, cityAr: "الداخلة", countryAr: "المغرب", expectedTz: "Africa/Casablanca" },
    { name: "Laayoune", lat: 27.1536, lng: -13.2033, cityAr: "العيون", countryAr: "المغرب", expectedTz: "Africa/Casablanca" }
  ];

  await withMockEnv(
    {
      stateKeys: [
        "location",
        "coords",
        "cities",
        "locationNeedsMigration",
        "onlineGeocodingEnabled",
        "activeTab",
        "dataLoaded",
        "renderedTabs",
        "dirtyTabs"
      ],
      cleanup() {
        bootPage(null);
      }
    },
    async () => {
    const withTzSyncEnv = ({ gpsCoords, fetchFn, trackRolloverByDelay = false, extraCoreHooks = {}, lazyHooks: extraLazyHooks }, fn) => {
      const m = { invalidate: 0, loadHijri: 0, dayMatchClear: 0, loadProgress: 0, alertSync: 0, lastAlertSyncOpts: null, rollover: 0, renderWorship: 0, syncEffects: 0 };
      const origLoadHijri = coreHooks.loadHijriDate;
      const origDayMatchClear = coreHooks.dayMatchCache.clear.bind(coreHooks.dayMatchCache);
      const globals = {
        setTimeout: (cb, delay) => {
          const src = typeof cb === "function" ? cb.toString() : "";
          if (trackRolloverByDelay ? delay >= 1000 : src.includes("syncHijriRollover")) {
            m.rollover += 1;
            return 1;
          }
          if (!trackRolloverByDelay && delay <= 1500 && typeof cb === "function") Promise.resolve().then(cb);
          return 1;
        },
        clearTimeout: () => {},
        ...(gpsCoords ? { navigator: { onLine: true, geolocation: { getCurrentPosition(ok) { ok({ coords: { latitude: gpsCoords.lat, longitude: gpsCoords.lng } }); } } } } : {}),
        ...(fetchFn ? { fetch: fetchFn } : {})
      };
      return withTestEnv(
        {
          doc,
          storage: ls,
          globals,
          coreHooks: {
            invalidateWorshipCache: () => { m.invalidate += 1; },
            loadHijriDate: (...args) => { m.loadHijri += 1; origLoadHijri(...args); },
            dayMatchCache: { clear: () => { m.dayMatchClear += 1; origDayMatchClear(); } },
            loadProgressStore: () => { m.loadProgress += 1; },
            renderWorshipTimes: () => { m.renderWorship += 1; },
            triggerBackgroundAlertSync: opts => { m.alertSync += 1; m.lastAlertSyncOpts = opts; },
            syncLocationUI: () => {},
            ...extraCoreHooks
          },
          lazyHooks: extraLazyHooks
        },
        () => fn(m)
      );
    };

    // 1. GPS Nominatim timezone refinement cases
    for (const c of gpsCases) {
      await withTzSyncEnv(
        {
          gpsCoords: c,
          fetchFn: async url => String(url).includes("nominatim")
            ? { ok: true, json: async () => ({ lat: String(c.lat), lon: String(c.lng), address: { city: c.cityAr, country: c.countryAr } }) }
            : { ok: false, status: 404, json: async () => ({}) }
        },
        async m => {
          bootPage({ pageId: "settings" });
          state.activeTab = "settings";
          state.onlineGeocodingEnabled = true;
          state.renderedTabs.tracker = false;
          state.dataLoaded = false;
          requestGPS(false, false);
          const initialTz = state.location.tz;
          assert(initialTz && initialTz !== c.expectedTz, `${c.name}: expected initial pre-refinement tz to differ from ${c.expectedTz}, got ${initialTz}`);
          Object.assign(m, { invalidate: 0, loadHijri: 0, dayMatchClear: 0, loadProgress: 0, alertSync: 0, lastAlertSyncOpts: null, rollover: 0, renderWorship: 0 });
          state.dirtyTabs.tracker = false;
          state.dirtyTabs.calendar = false;
          await flushMicrotasks();
          assert(state.location.tz === c.expectedTz, `${c.name}: expected refined tz ${c.expectedTz}, got ${state.location.tz}`);
          assert(m.invalidate === 1, `${c.name}: expected 1 invalidateWorshipCache after tz refinement, got ${m.invalidate}`);
          assert(m.loadHijri === 1, `${c.name}: expected 1 loadHijriDate after tz refinement, got ${m.loadHijri}`);
          assert(m.rollover >= 1, `${c.name}: expected sunset rollover scheduled via loadHijriDate, got ${m.rollover}`);
          assert(m.dayMatchClear === 1, `${c.name}: expected 1 dayMatchCache.clear after tz refinement, got ${m.dayMatchClear}`);
          assert(m.loadProgress === 1, `${c.name}: expected 1 loadProgressStore after tz refinement, got ${m.loadProgress}`);
          assert(m.alertSync === 1 && m.lastAlertSyncOpts?.force === true, `${c.name}: expected triggerBackgroundAlertSync({ force: true }), got calls=${m.alertSync}`);
          assert(state.dirtyTabs.tracker === true && state.dirtyTabs.calendar === true, `${c.name}: expected dirtyTabs.tracker & calendar=true`);
          assert(m.renderWorship === 1, `${c.name}: expected 1 renderWorshipTimes call, got ${m.renderWorship}`);
        }
      );
    }

    // 2. stillSameGps guard: stale Nominatim response must NOT overwrite newer location or sync
    {
      let syncEffectsCalls = 0;
      let resolveFetch;
      const fetchPromise = new Promise(resolve => { resolveFetch = resolve; });
      await withTzSyncEnv(
        { gpsCoords: { lat: 31.0294, lng: 61.4974 }, fetchFn: () => fetchPromise, extraCoreHooks: { syncLocationTimezoneEffects: () => { syncEffectsCalls += 1; } } },
        async () => {
          state.onlineGeocodingEnabled = true;
          requestGPS(false, false);
          syncEffectsCalls = 0;
          state.location = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "catalog" };
          resolveFetch({ ok: true, json: async () => ({ lat: "31.0294", lon: "61.4974", address: { city: "زابل", country: "إيران" } }) });
          await flushMicrotasks();
          assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London", "stillSameGps guard must prevent stale Nominatim response from overwriting newer location");
          assert(syncEffectsCalls === 0, `stillSameGps guard must skip syncLocationTimezoneEffects for stale response (got ${syncEffectsCalls})`);
        }
      );
    }

    // 3. Unchanged-timezone GPS Nominatim update is a no-op for syncLocationTimezoneEffects
    {
      let syncEffectsCalls = 0;
      await withTzSyncEnv(
        {
          gpsCoords: { lat: 32.0, lng: 44.336 },
          fetchFn: async () => ({ ok: true, json: async () => ({ lat: "32.0", lon: "44.336", address: { city: "النجف", country: "العراق" } }) }),
          extraCoreHooks: { syncLocationTimezoneEffects: () => { syncEffectsCalls += 1; } }
        },
        async () => {
          state.onlineGeocodingEnabled = true;
          requestGPS(false, false);
          assert(state.location.tz === "Asia/Baghdad", `Expected initial Najaf tz Asia/Baghdad, got ${state.location.tz}`);
          syncEffectsCalls = 0;
          await flushMicrotasks();
          assert(state.location.cityAr === "النجف", "Expected city label updated from Nominatim");
          assert(syncEffectsCalls === 0, `Unchanged-timezone GPS update must not call syncLocationTimezoneEffects (got ${syncEffectsCalls})`);
        }
      );
    }

    // 4 & 5. migrateLegacyLocationIfNeeded on non-times page & unchanged-timezone no-op
    withTzSyncEnv({ trackRolloverByDelay: true, lazyHooks: { findNearestCity } }, m => {
      bootPage({ pageId: "settings" });
      state.activeTab = "settings";
      state.renderedTabs.tracker = false;
      state.dirtyTabs.tracker = false;
      state.dirtyTabs.calendar = false;
      state.dataLoaded = false;
      state.cities = [{ id: "london", cityAr: "لندن", countryAr: "المملكة المتحدة", lat: 51.5074, lng: -0.1278, tz: "Europe/London" }];
      state.location = { lat: 51.51, lng: -0.13, cityAr: "", countryAr: "", tz: "", source: "gps" };
      state.coords = { lat: 51.51, lng: -0.13 };
      state.locationNeedsMigration = true;

      assert(coreHooks.migrateLegacyLocationIfNeeded() === true, "migrateLegacyLocationIfNeeded should return true");
      assert(state.location.tz === "Europe/London", `Expected migrated tz Europe/London, got ${state.location.tz}`);
      assert(m.invalidate === 1 && m.loadHijri === 1 && m.rollover >= 1 && m.dayMatchClear === 1 && m.loadProgress === 1, "Legacy migration must run full timezone sync effects once");
      assert(m.alertSync === 1 && m.lastAlertSyncOpts?.force === true, `Legacy migration on non-times page must call triggerBackgroundAlertSync({ force: true }), got ${m.alertSync}`);
      assert(state.dirtyTabs.tracker === true && state.dirtyTabs.calendar === true, "Legacy migration must mark tracker and calendar dirty");

      m.invalidate = 0; m.loadHijri = 0; m.alertSync = 0;
      state.location = { lat: 51.51, lng: -0.13, cityAr: "", countryAr: "", tz: "Europe/London", source: "gps" };
      state.locationNeedsMigration = true;
      assert(coreHooks.migrateLegacyLocationIfNeeded() === true && state.location.cityAr === "لندن", "migrateLegacyLocationIfNeeded with existing tz should still migrate city label");
      assert(m.invalidate === 0 && m.loadHijri === 0 && m.alertSync === 0, `Unchanged-timezone legacy migration must be a no-op for timezone sync (invalidate=${m.invalidate}, hijri=${m.loadHijri}, alert=${m.alertSync})`);
    });

    // 6. Subpage bootPage default IP geolocation (tracker, calendar, library enabled; aml & parallelIpGeo:false excluded) + post-Maghrib rollover & Fajr timer arming
    {
      runSourceChecks(assert, [{
        file: "assets/js/pages/tracker.js",
        mustMatch: [[/onLocationUpdated\s*\(\s*\)\s*\{[\s\S]*?scheduleNextFajrRefresh\s*\(/, "assets/js/pages/tracker.js must register onLocationUpdated() calling scheduleNextFajrRefresh()"]]
      }]);
      assert(typeof autoDetectLocationByIpIfUnset === "function", "autoDetectLocationByIpIfUnset must be exported from core-app.js");

      const fixedNowMs = Date.parse("2026-12-21T16:30:00Z");
      const FixedPostMaghribDate = createFakeDateClass(fixedNowMs, { hasInstance: true });

      const unsetLoc = () => ({ lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" });
      const baghdadIpPayload = { latitude: BAGHDAD_COORDS.lat, longitude: BAGHDAD_COORDS.lng, city: "Baghdad", country: "Iraq", timezone: BAGHDAD_TZ };

      const withIpGeoEnv = ({ page, elements, stateKeys, globals = {}, coreHooks: extraCore = {}, lazyHooks: extraLazy }, fn) => {
        let ipFetchCalls = 0;
        return withTestEnv(
          {
            docOpts: { page, ...(elements ? { elements } : {}) },
            storage: createMockStorage(),
            stateKeys,
            globals: {
              window: { location: { protocol: "https:", search: "", hash: "" }, addEventListener: () => {} },
              navigator: { onLine: true },
              fetch: async url => {
                if (String(url).includes("geojs.io")) {
                  ipFetchCalls += 1;
                  return { ok: true, json: async () => baghdadIpPayload };
                }
                return { ok: false, status: 404, json: async () => ({}) };
              },
              ...globals
            },
            coreHooks: {
              renderWorshipTimes: () => {},
              syncLocationUI: () => {},
              triggerBackgroundAlertSync: () => {},
              ...extraCore
            },
            lazyHooks: extraLazy
          },
          ({ ls: mockLs, doc, byId }) => fn({ ls: mockLs, doc, byId, getIpFetchCalls: () => ipFetchCalls })
        );
      };

      for (const pageId of ["tracker", "calendar", "library", "aml", "tracker-omitted", "tracker-optout"]) {
        const isOptOut = pageId === "tracker-optout";
        const isOmitted = pageId === "tracker-omitted";
        const effectivePageId = (isOptOut || isOmitted) ? "tracker" : pageId;
        const shouldGeo = pageId === "tracker";
        let onLocationUpdatedCalls = 0, fajrTimerArmed = false, rolloverTimerArmed = false;
        let clearMonthlyCalls = 0, capturedIpGeoTask = null;
        const deferredIdleTimers = [];

        await withIpGeoEnv(
          {
            page: effectivePageId,
            elements: ["trackerObligatoryGrid"],
            stateKeys: ["location", "coords", "locationStatus", "hijri", "hijriOffset", "viewHijri", "selectedDay", "activeTab", "renderedTabs", "dirtyTabs", "onlineGeocodingEnabled", "dataLoaded"],
            globals: {
              Date: FixedPostMaghribDate,
              process: undefined,
              setTimeout: (fn, delay) => {
                if (typeof fn === "function") {
                  if (fn.toString().includes("syncHijriRollover")) rolloverTimerArmed = true;
                  else if (!(Number(delay) > 5000)) deferredIdleTimers.push(fn);
                }
                return deferredIdleTimers.length + 1;
              },
              clearTimeout: () => {}
            },
            coreHooks: {
              renderTrackerTab: () => {},
              renderCalendarPage: () => {},
              renderLibraryTab: () => {}
            },
            lazyHooks: { clearMonthlyTimetableCache: () => { clearMonthlyCalls += 1; } }
          },
          async ({ ls: freshLs, byId: subById, getIpFetchCalls }) => {
            state.location = unsetLoc();
            state.coords = null;
            state.locationStatus = "resolving";
            state.onlineGeocodingEnabled = true;
            state.hijriOffset = 0;
            state.dataLoaded = true;
            state.renderedTabs = { times: false, calendar: false, library: false, tracker: false };
            state.dirtyTabs = { calendar: false, library: false, tracker: false };
            state.stations = [];
            state.trackerSelectedDateKey = null;

            const obGrid = subById.get("trackerObligatoryGrid");
            if (effectivePageId === "tracker" && shouldGeo) {
              renderTrackerChecklist(new Date());
              const beforeTimeCount = (obGrid.children || []).filter(c => String(c.innerHTML || "").includes("tracker-prayer-time")).length;
              assert(beforeTimeCount === 0, `Before IP geolocation resolves on tracker, obligatory prayer times must be empty (got ${beforeTimeCount})`);
            }

            let hijriBeforeGeo = null;
            bootPage({
              pageId: effectivePageId,
              ...(shouldGeo ? { parallelIpGeo: true } : isOptOut ? { parallelIpGeo: false } : {}),
              catalogNeeds: { index: false, schedule: false, buckets: false },
              onRender() {
                if (effectivePageId in state.renderedTabs) state.renderedTabs[effectivePageId] = true;
                if (state.hijri) hijriBeforeGeo = getHijriDateKey(state.hijri);
              },
              onAfterBoot(ctx) {
                capturedIpGeoTask = ctx?.ipGeoTask || null;
              },
              onLocationUpdated() {
                onLocationUpdatedCalls += 1;
                if (effectivePageId === "tracker") {
                  const b = getSunsetBoundaries(new Date(), state.coords, state.calcSettings || DEFAULT_CALC_SETTINGS, getActiveTimeZone());
                  if (b && (b.fajr || b.nextFajr)) fajrTimerArmed = true;
                }
              }
            });

            if (capturedIpGeoTask) await capturedIpGeoTask;
            await flushMicrotasks(12);
            while (deferredIdleTimers.length) deferredIdleTimers.shift()();
            const ipFetchCalls = getIpFetchCalls();

            if (shouldGeo) {
              assert(ipFetchCalls >= 1, `${pageId}: expected opt-in bootPage IP geolocation fetch (got ${ipFetchCalls})`);
              assert(state.coords && Math.abs(state.coords.lat - BAGHDAD_COORDS.lat) < 0.01, `${pageId}: expected Baghdad coords persisted after IP geo`);
              assert(Boolean(freshLs.getItem(LOCATION_STORAGE_KEY)), `${pageId}: expected resolved IP location persisted to localStorage`);
              assert(onLocationUpdatedCalls >= 1, `${pageId}: expected onLocationUpdated hook invoked (got ${onLocationUpdatedCalls})`);
              assert(clearMonthlyCalls >= 1, `${pageId}: expected clearMonthlyTimetableCache invoked (got ${clearMonthlyCalls})`);
              assert(hijriBeforeGeo === "1448-07-12", `${pageId}: expected pre-geo post-Maghrib Hijri 1448-07-12, got ${hijriBeforeGeo}`);
              assert(getHijriDateKey(state.hijri) === "1448-07-13", `${pageId}: expected post-geo post-Maghrib Hijri 1448-07-13, got ${getHijriDateKey(state.hijri)}`);
              assert(rolloverTimerArmed === true, `${pageId}: expected sunset rollover timer scheduled after IP geo`);
              state.stations = [];
              obGrid.children.length = 0;
              renderTrackerChecklist(new Date());
              const afterTimeCount = (obGrid.children || []).filter(c => String(c.innerHTML || "").includes("tracker-prayer-time")).length;
              assert(afterTimeCount === 5, `tracker: expected all 5 obligatory prayer times populated after IP geolocation (got ${afterTimeCount})`);
              assert(fajrTimerArmed === true, "tracker: expected Fajr refresh boundary available in onLocationUpdated");
            } else {
              assert(ipFetchCalls === 0, `${pageId}: expected 0 IP geolocation fetches (got ${ipFetchCalls})`);
              assert(capturedIpGeoTask === null, `${pageId}: expected ipGeoTask === null`);
              assert(state.coords === null, `${pageId}: expected state.coords to remain null`);
              assert(state.locationStatus === "failed", `${pageId}: expected state.locationStatus === 'failed' so data-loc-resolving does not stick (got ${state.locationStatus})`);
            }
          }
        );
      }

      // 6a-warm. Returning warm IP visits keep bootCtx.ipGeoTask === null and defer granted-GPS upgrade to post-paint idle work
      for (const warmCase of [
        { label: "prompt permission", permState: "prompt", expectGpsUpgrade: false, switchManualBeforeIdle: false },
        { label: "granted permission", permState: "granted", expectGpsUpgrade: true, switchManualBeforeIdle: false },
        { label: "granted permission + manual override before idle", permState: "granted", expectGpsUpgrade: false, switchManualBeforeIdle: true }
      ]) {
        let warmGpsCalls = 0, warmCapturedTask = "unset";
        const idle = createFakeIdleScheduler();
        await withIpGeoEnv(
          {
            page: "tracker",
            stateKeys: ["location", "coords", "locationStatus", "onlineGeocodingEnabled", "dataLoaded", "activeTab", "renderedTabs", "cities", "citiesLoaded"],
            globals: {
              process: undefined,
              window: {
                location: { protocol: "https:", search: "", hash: "" },
                addEventListener: () => {},
                requestIdleCallback: idle.requestIdleCallback,
                cancelIdleCallback: idle.cancelIdleCallback
              },
              requestAnimationFrame: cb => { cb(); return 1; },
              cancelAnimationFrame: () => {},
              navigator: {
                onLine: true,
                permissions: { query: async () => ({ state: warmCase.permState }) },
                geolocation: {
                  getCurrentPosition: ok => { warmGpsCalls += 1; ok({ coords: { latitude: 31.996, longitude: 44.314 } }); }
                }
              }
            },
            coreHooks: { syncTasbihFabVisibility: () => {}, scheduleNextSunsetRollover: () => {} }
          },
          async ({ getIpFetchCalls }) => {
            state.location = { cityAr: "بغداد", countryAr: "العراق", lat: BAGHDAD_COORDS.lat, lng: BAGHDAD_COORDS.lng, tz: "Asia/Baghdad", source: "ip" };
            state.coords = { lat: BAGHDAD_COORDS.lat, lng: BAGHDAD_COORDS.lng };
            state.locationStatus = "ready";
            state.onlineGeocodingEnabled = true;
            state.dataLoaded = true;
            state.cities = [{ cityAr: "النجف", countryAr: "العراق", lat: 31.996, lng: 44.314, tz: "Asia/Baghdad" }];
            state.citiesLoaded = true;

            bootPage({
              pageId: "tracker",
              parallelIpGeo: true,
              catalogNeeds: { index: false, schedule: false, buckets: false },
              onRender() {},
              onAfterBoot(ctx) { warmCapturedTask = ctx?.ipGeoTask ?? null; }
            });

            assert(warmCapturedTask === null, `warm IP (${warmCase.label}): bootCtx.ipGeoTask must be null`);
            assert(getIpFetchCalls() === 0, `warm IP (${warmCase.label}): must not fetch IP endpoint at boot (got ${getIpFetchCalls()})`);
            assert(warmGpsCalls === 0, `warm IP (${warmCase.label}): must not call geolocation before post-paint idle work (got ${warmGpsCalls})`);

            if (warmCase.switchManualBeforeIdle) {
              state.location = { cityAr: "كربلاء", countryAr: "العراق", lat: 32.616, lng: 44.024, tz: "Asia/Baghdad", source: "manual" };
              state.coords = { lat: 32.616, lng: 44.024 };
            }

            idle.flush();
            await flushMicrotasks(20);

            if (warmCase.expectGpsUpgrade) {
              assert(warmGpsCalls === 1, `warm IP (${warmCase.label}): expected 1 post-paint granted GPS call (got ${warmGpsCalls})`);
              assert(state.location?.source === "gps", `warm IP (${warmCase.label}): expected location upgraded to gps (got ${state.location?.source})`);
            } else {
              assert(warmGpsCalls === 0, `warm IP (${warmCase.label}): expected 0 GPS calls (got ${warmGpsCalls})`);
              const expectedSource = warmCase.switchManualBeforeIdle ? "manual" : "ip";
              assert(state.location?.source === expectedSource, `warm IP (${warmCase.label}): expected location source ${expectedSource} (got ${state.location?.source})`);
            }
          }
        );
      }

      // 6b. Opening the location modal with unset location triggers autoDetectLocationByIpIfUnset when online & enabled
      await withIpGeoEnv(
        {
          page: "calendar",
          elements: ["dlgTitle", "dlgBody", "modalRoot"],
          stateKeys: ["location", "coords", "locationStatus", "onlineGeocodingEnabled", "locationDialogOpen"],
          coreHooks: { resetSharedModalState: () => {}, showModal: () => {} }
        },
        async ({ getIpFetchCalls }) => {
          state.location = unsetLoc();
          state.coords = null;
          state.locationStatus = "failed";
          state.onlineGeocodingEnabled = true;
          const { openLocationModal } = await import("../../assets/js/location-hub.js");
          openLocationModal(null);
          await flushMicrotasks(12);
          assert(getIpFetchCalls() >= 1, `openLocationModal with unset location must trigger IP geolocation (got ${getIpFetchCalls()})`);
          assert(state.coords && Math.abs(state.coords.lat - BAGHDAD_COORDS.lat) < 0.01, "openLocationModal IP geolocation must resolve coordinates");
        }
      );
    }

    assert(typeof coreHooks.syncLocationTimezoneEffects === "function", "coreHooks.syncLocationTimezoneEffects must be registered");
    assert(typeof scheduleNextSunsetRollover === "function", "scheduleNextSunsetRollover must be exported from core-app.js");

    // 6c. Regression: browser syncLocationTimezoneEffects defers rollover & non-times Hijri work, and scopes tracker refresh to location
    withMockEnv(
      { state: ["activeTab", "renderedTabs", "dirtyTabs", "activeModal", "hijriOffset"] },
      () => {
        const loadHijriCalls = [];
        const trackerCalls = [];
        let alertSyncCalls = 0;
        let syncUiCalls = 0;
        const idle = createFakeIdleScheduler();
        withTestEnv(
          {
            storage: false,
            timers: true,
            globals: {
              process: undefined,
              window: {
                requestIdleCallback: idle.requestIdleCallback,
                cancelIdleCallback: idle.cancelIdleCallback
              },
              requestAnimationFrame: fn => { fn(0); return 1; },
              cancelAnimationFrame: () => {}
            },
            coreHooks: {
              loadHijriDate: (now, opts) => { loadHijriCalls.push(opts || {}); },
              syncLocationUI: () => { syncUiCalls += 1; },
              renderWorshipTimes: () => {},
              triggerBackgroundAlertSync: () => { alertSyncCalls += 1; },
              invalidateWorshipCache: () => {}
            },
            lazyHooks: {
              renderTrackerTab: opts => { trackerCalls.push(opts || null); }
            }
          },
          ({ timers }) => {
            // On /tracker: loadHijriDate receives { deferRollover: true }, tracker receives { scope: "location" }, alertSync is deferred
            state.activeTab = "tracker";
            state.activeModal = null;
            state.renderedTabs.tracker = true;
            coreHooks.syncLocationTimezoneEffects({ syncUI: true });
            assert(loadHijriCalls.length === 1 && loadHijriCalls[0].deferRollover === true, `Browser syncLocationTimezoneEffects on /tracker must pass { deferRollover: true } to loadHijriDate (got ${JSON.stringify(loadHijriCalls)})`);
            assert(trackerCalls.length === 1 && trackerCalls[0]?.scope === "location", `syncLocationTimezoneEffects must scope tracker refresh to { scope: "location" } (got ${JSON.stringify(trackerCalls)})`);
            assert(alertSyncCalls === 0, `Browser syncLocationTimezoneEffects on /tracker must defer triggerBackgroundAlertSync (got ${alertSyncCalls} sync calls)`);
            idle.flush({ didTimeout: false, timeRemaining: () => 20 });
            assert(alertSyncCalls === 1, `Deferred alert sync must run on idle flush (got ${alertSyncCalls})`);

            // On /settings: syncLocationUI runs synchronously, loadHijriDate is deferred off the hot path
            loadHijriCalls.length = 0;
            syncUiCalls = 0;
            alertSyncCalls = 0;
            state.activeTab = "settings";
            state.renderedTabs.tracker = false;
            coreHooks.syncLocationTimezoneEffects({ syncUI: true });
            assert(syncUiCalls === 1, `syncLocationTimezoneEffects on /settings must run syncLocationUI synchronously (got ${syncUiCalls})`);
            assert(loadHijriCalls.length === 0, `Browser syncLocationTimezoneEffects on /settings must defer loadHijriDate off the hot path (got ${loadHijriCalls.length})`);
            idle.flush({ didTimeout: false, timeRemaining: () => 20 });
            assert(loadHijriCalls.length === 1 && loadHijriCalls[0].deferRollover === true, `Deferred /settings loadHijriDate must run on idle flush with deferRollover:true (got ${JSON.stringify(loadHijriCalls)})`);
            assert(alertSyncCalls === 1, `Deferred /settings alert sync must run on idle flush (got ${alertSyncCalls})`);

            // On /times with deferPostPaint:true: syncLocationUI runs immediately, heavy schedule render yields post-paint, and rapid re-selection cancels stale commit
            timers.reset();
            idle.clear();
            loadHijriCalls.length = 0;
            syncUiCalls = 0;
            alertSyncCalls = 0;
            let worshipRenderCalls = 0;
            let lastWorshipRenderOpts = null;
            coreHooks.renderWorshipTimes = opts => { worshipRenderCalls += 1; lastWorshipRenderOpts = opts || null; };
            state.activeTab = "times";
            state.activeModal = null;
            withPatched(state, { hijri: { y: 1440, m: 1, d: 1 } }, () => {
              coreHooks.syncLocationTimezoneEffects({ syncUI: true, deferPostPaint: true });
              assert(syncUiCalls === 1 && worshipRenderCalls === 0 && loadHijriCalls.length === 0, `deferPostPaint on /times must update UI synchronously and defer schedule render (ui=${syncUiCalls}, worship=${worshipRenderCalls}, hijri=${loadHijriCalls.length})`);
              coreHooks.syncLocationTimezoneEffects({ syncUI: true, deferPostPaint: true });
              assert(syncUiCalls === 2 && worshipRenderCalls === 0, `Second rapid deferPostPaint commit must update UI immediately and supersede first pending render (ui=${syncUiCalls}, worship=${worshipRenderCalls})`);
              timers.flushImmediate();
              assert(worshipRenderCalls === 1 && lastWorshipRenderOpts?.skipAlertSync === true && loadHijriCalls.length === 1, `After post-paint flush, only the final rapid commit must run schedule reconciliation once with skipAlertSync:true (worship=${worshipRenderCalls}, opts=${JSON.stringify(lastWorshipRenderOpts)}, hijri=${loadHijriCalls.length})`);
            });
          }
        );

        // Location-scoped renderTrackerTab skips renderTrackerQada & renderTasbihUI, skips history when todayKey+hijriOffset unchanged, re-renders history when todayKey changes
        let tasbihCalls = 0;
        withTestEnv(
          {
            docOpts: { presets: ["tracker"], elements: ["trackerHistoryGrid", "trackerQadaTotalVal"] },
            storage: false,
            lazyHooks: { renderTasbihUI: () => { tasbihCalls += 1; } }
          },
          ({ byId: trackerById }) => {
            const historyGrid = trackerById.get("trackerHistoryGrid");
            const qadaTotalEl = trackerById.get("trackerQadaTotalVal");
            qadaTotalEl.textContent = "KEEP_QADA";
            state.hijriOffset = 0;
            const todayKey = getHijriDateKey(resolveCivilHijriDate(new Date()));
            historyGrid.dataset.renderedTodayKey = todayKey;
            historyGrid.dataset.renderedHijriOffset = "0";
            historyGrid.innerHTML = "UNCHANGED_HISTORY";
            lazyHooks.renderTrackerTab({ scope: "location" });
            assert(qadaTotalEl.textContent === "KEEP_QADA", "Location-scoped renderTrackerTab must skip renderTrackerQada");
            assert(tasbihCalls === 0, `Location-scoped renderTrackerTab must skip renderTasbihUI (got ${tasbihCalls})`);
            assert(historyGrid.innerHTML === "UNCHANGED_HISTORY", "Location-scoped renderTrackerTab must skip renderTrackerHistory when todayKey and hijriOffset are unchanged");

            // Changing renderedTodayKey simulates crossing a sunset boundary -> history must re-render
            historyGrid.dataset.renderedTodayKey = "1400-01-01";
            lazyHooks.renderTrackerTab({ scope: "location" });
            assert(historyGrid.innerHTML !== "UNCHANGED_HISTORY" && historyGrid.dataset.renderedTodayKey === todayKey, "Location-scoped renderTrackerTab must re-render renderTrackerHistory when todayKey changes");
            assert(qadaTotalEl.textContent === "KEEP_QADA" && tasbihCalls === 0, "Location-scoped renderTrackerTab must still skip Qada and Tasbih when history re-renders");
          }
        );

        runSourceChecks(assert, [
          {
            file: "assets/js/pages/tracker.js",
            mustMatch: [
              [/onLocationUpdated\(\)\s*\{[\s\S]*?schedulePostPaintIdleWork\(\(\)\s*=>\s*scheduleNextFajrRefresh\(\)/, "tracker.js onLocationUpdated must defer scheduleNextFajrRefresh via schedulePostPaintIdleWork"]
            ]
          },
          {
            file: "assets/js/core-app.js",
            mustMatch: [
              [/function ensureSunsetEngineForHijri[\s\S]*?_loadLazy\("astro-engine"\)[\s\S]*?syncHijriRollover[\s\S]*?syncHijriDisplay\(\)[\s\S]*?\.catch\(\(\)\s*=>\s*\{[\s\S]*?syncHijriDisplay\(\)/, "core-app.js ensureSunsetEngineForHijri must reconcile Hijri rollover, clear skeleton via syncHijriDisplay, and fall back to civil syncHijriDisplay on offline catch"]
            ]
          }
        ]);
      }
    );

    // 6d. R81A: Post-boot same-tab (syncLocationTimezoneEffects) and cross-tab (syncCrossTabRollover) location updates load astro-engine even when alerts are disabled
    await withMockEnv(
      {
        state: ["activeTab", "coords", "location", "locationStatus", "alertPrefs", "hijri", "viewHijri", "selectedDay", "hijriOffset", "stations", "stationsDayKey"],
        coreHooks: { getSunsetBoundaries: undefined, getNextSunsetBoundary: undefined },
        cleanup() {
          coreHooks.invalidateWorshipCache?.();
        }
      },
      async () => {
        const madridLoc = { cityAr: "مدريد", countryAr: "إسبانيا", lat: 40.4168, lng: -3.7038, tz: "Europe/Madrid", source: "catalog" };
        state.activeTab = "calendar";
        state.coords = { lat: 40.4168, lng: -3.7038 };
        state.location = madridLoc;
        state.locationStatus = "ready";
        state.alertPrefs = { enabled: false, soundMode: "off" };
        state.hijriOffset = 0;

        // Same-tab syncLocationTimezoneEffects loads astro-engine on demand with alerts disabled
        coreHooks.syncLocationTimezoneEffects({ syncUI: false });
        await new Promise(r => setTimeout(r, 20));
        await flushMicrotasks();
        assert(typeof coreHooks.getSunsetBoundaries === "function", "R81A: syncLocationTimezoneEffects must load astro-engine when resolved location lacks getSunsetBoundaries even with alerts disabled");

        // Cross-tab location update via handleCrossTabStorageEvent loads astro-engine on demand with alerts disabled
        coreHooks.getSunsetBoundaries = undefined;
        coreHooks.getNextSunsetBoundary = undefined;
        const storage = createMockStorage();
        storage.setItem("mafatih_location", JSON.stringify(madridLoc));
        await withPatched(globalThis, { localStorage: storage }, async () => {
          handleCrossTabStorageEvent({ key: "mafatih_location", newValue: storage.getItem("mafatih_location"), storageArea: storage });
          await new Promise(r => setTimeout(r, 20));
          await flushMicrotasks();
        });
        assert(typeof coreHooks.getSunsetBoundaries === "function", "R81A: cross-tab location update must load astro-engine via syncCrossTabRollover even with alerts disabled");
      }
    );

    // 7. Browser cold-boot regression tests (in-process via cache-busted ESM imports)
    const fallbackCitiesFixture = readJson("data/cities.json");
    for (const scenario of [
      "gps-offline-geocoding-disabled",
      "gps-nominatim-fails",
      "manual-form-submit",
      "manual-form-closed-mid-fetch",
      "gps-offline-fallback-fails"
    ]) {
      await runColdBootScenario(scenario, fallbackCitiesFixture, assert);
    }
    }
  );
}

export async function validateSync() {
  const { errors, assert } = createAssert();
  await runCrossTabSyncChecks(assert);
  await runAsyncTzSyncChecks(assert);
  return validatorResult(
    "sync",
    errors,
    "Cross-tab storage rehydration (0 write-backs), rAF coalescing, key===null clear, visibilitychange catch-up, RMW concurrent edits, async GPS/IP timezone sync, and in-process browser cold-boot fallbacks verified"
  );
}

await runCli(import.meta.url, [validateTracker, validateBackupUnified, validateSync], { exitOnPass: true });
