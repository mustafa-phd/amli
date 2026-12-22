import { execFileSync } from "node:child_process";
import { runCli, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_KEY,
  LINKED_BACKUP_ACTIVE_KEY,
  isLinkedBackupActiveCached,
  QADA_LEDGER_KEY,
  TASBIH_STATE_KEY,
  COLLECTIONS_KEY,
  READER_PREFS_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  LOCATION_STORAGE_KEY,
  CALC_SETTINGS_KEY,
  DEFAULT_COLLECTION_ID
} from "../../assets/js/state.js";
import { setTasbihHaptic, loadTasbihState } from "../../assets/js/tasbih-state.js";
import {
  bootPage,
  hasActivePageConfig,
  getHijriDateKey,
  getIslamicDayKey,
  addHijriDateKeyDays,
  setHijriOffset,
  loadWorshipHistory,
  resetWorshipHistory,
  syncStationToWorshipHistory,
  recordWorshipDhikr,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  captureObservedStorageSnapshot
} from "../../assets/js/core-app.js";
import {
  toggleItemInCollection,
  createCollection
} from "../../assets/js/collections-prefs.js";
import {
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
} from "../../assets/js/cross-tab-sync.js";
import {
  loadQadaLedger,
  adjustQadaCategory,
  logQadaDay,
  resetQadaLedger,
  getPendingQadaAccrual
} from "../../assets/js/tracker-tasbih.js";
import { tapTasbih } from "../../assets/js/tasbih-modal.js";

function createMockDom() {
  return createMockDocument({
    page: "tracker",
    elements: [
      "themeMeta",
      "settingsThemeToggle",
      "settingsContrastToggle",
      "tasbihFab",
      ["tasbihModalRoot", "div", { hidden: true }],
      "toggleShuruq",
      "hijriDateLabel",
      "hijriOffsetBadge",
      "hijriOffsetBtn",
      "settingsLocationSummary",
      "snackMsg",
      "snack"
    ]
  });
}

export async function validateCrossTabSync() {
  const { errors, assert } = createAssert();

  const { doc, docEl, byId } = createMockDom();
  const ls = createMockStorage();
  const rafQueue = [];
  let rafScheduledCount = 0;

  withMockEnv(
    {
      globals: {
        document: doc,
        localStorage: ls,
        requestAnimationFrame: cb => {
          rafScheduledCount += 1;
          rafQueue.push(cb);
          return rafScheduledCount;
        }
      },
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
    () => {
      const flushRaf = () => {
        while (rafQueue.length > 0) {
          const cb = rafQueue.shift();
          cb();
        }
      };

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

    // 1. Cross-tab theme & contrast sync with ZERO write-backs
    ls.map.set("mafatih_theme", "dark");
    ls.map.set("mafatih_contrast", "high");
    rafScheduledCount = 0;
    handleCrossTabStorageEvent({ key: "mafatih_theme", storageArea: ls });
    handleCrossTabStorageEvent({ key: "mafatih_contrast", storageArea: ls });
    assert(rafScheduledCount === 1, `Expected rapid theme+contrast events to coalesce into 1 rAF, got ${rafScheduledCount}`);
    flushRaf();
    assert(docEl.getAttribute("data-theme") === "dark", `Expected data-theme=dark, got ${docEl.getAttribute("data-theme")}`);
    assert(docEl.getAttribute("data-contrast") === "high", `Expected data-contrast=high, got ${docEl.getAttribute("data-contrast")}`);
    assert(byId.get("settingsThemeToggle").checked === true, "Expected settingsThemeToggle.checked=true");
    assert(byId.get("settingsContrastToggle").checked === true, "Expected settingsContrastToggle.checked=true");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Theme/contrast storage sync must not write back (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

    // 2. Multi-key backup restore coalescing (worshipHistory, qadaLedger, tasbih, readerPrefs, collections, toggles)
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 12, tasbihSessions: 0 }
    }));
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 7, dhuhr: 2, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 1 },
      baselines: { subh: 7, dhuhr: 2, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 1 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    ls.map.set(TASBIH_STATE_KEY, JSON.stringify({
      presetId: "zahra",
      stage: 0,
      count: 15,
      completed: false,
      customTarget: 50,
      haptic: false
    }));
    ls.map.set(READER_PREFS_KEY, JSON.stringify({ fontSize: 24, lineHeight: 2.1, sepia: true }));
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [10, 20] },
      { id: "col-other", name: "أدعية الصباح", isDefault: false, items: [30] }
    ]));
    ls.map.set(TIMER_FILTERS_STORAGE_KEY, JSON.stringify({ nightPrayer: false, nawafil: true, taqibat: true, adhkar: false }));
    ls.map.set("mafatih_shuruq", "1");

    rafScheduledCount = 0;
    handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: QADA_LEDGER_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: TASBIH_STATE_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: READER_PREFS_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: TIMER_FILTERS_STORAGE_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: "mafatih_shuruq", storageArea: ls });
    assert(rafScheduledCount === 1, `Expected 7 rapid storage events to coalesce into 1 rAF, got ${rafScheduledCount}`);
    flushRaf();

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
    handleCrossTabStorageEvent({ key: null, storageArea: ls });
    flushRaf();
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
    handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: QADA_LEDGER_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: TASBIH_STATE_KEY, storageArea: ls });
    flushRaf();
    assert(typeof state.worshipHistory === "object" && state.worshipHistory !== null, "Malformed worshipHistory JSON should fallback cleanly");

    ls.setThrowOnGet(true);
    handleCrossTabStorageEvent({ key: "mafatih_theme", storageArea: ls });
    reconcileStorageChangesOnVisible();
    flushRaf();
    ls.setThrowOnGet(false);

    // 5. visibilitychange catch-up sync detects background changes
    ls.clear();
    captureObservedStorageSnapshot();
    ls.resetCounters();
    ls.map.set("mafatih_theme", "dark");
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 3, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 3, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    const changed = reconcileStorageChangesOnVisible();
    flushRaf();
    assert(changed.includes("theme") && changed.includes("qadaLedger"), `Expected visibility sync to detect theme & qadaLedger, got ${changed.join(",")}`);
    assert(docEl.getAttribute("data-theme") === "dark", "Expected visibility sync to apply dark theme");
    assert(state.qadaLedger.counts.subh === 3, "Expected visibility sync to rehydrate qadaLedger");
    assert(ls.getWriteCount() === 0, "Visibility catch-up sync must not write back");

    // 6. Read-modify-write concurrent prayer completions (Tab A marks Fajr; stale Tab B marks Dhuhr; Tab B unchecks Fajr)
    ls.clear();
    resetWorshipHistory();
    loadWorshipHistory();
    // Simulate Tab A marking Fajr complete directly in localStorage while Tab B's memory is stale
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 0, tasbihSessions: 0 }
    }));
    // Stale Tab B marks Dhuhr complete
    syncStationToWorshipHistory(todayKey, "dhuhr", { done: true, steps: [] });
    const afterConcurrentPrayers = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(afterConcurrentPrayers[todayKey]?.stations?.subh?.done === true, "Concurrent Dhuhr write erased Tab A's Fajr completion");
    assert(afterConcurrentPrayers[todayKey]?.stations?.dhuhr?.done === true, "Concurrent Dhuhr write failed to save Dhuhr");

    // Unchecking Fajr in Tab B removes only Fajr and keeps Dhuhr intact
    syncStationToWorshipHistory(todayKey, "subh", null);
    const afterUncheckFajr = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(!afterUncheckFajr[todayKey]?.stations?.subh, "Unchecking Fajr did not remove Fajr");
    assert(afterUncheckFajr[todayKey]?.stations?.dhuhr?.done === true, "Unchecking Fajr erased Dhuhr");

    // 6b. Single-tab prayer toggle performs at most 1 localStorage.getItem read total (no duplicate history or linkedBackup reads)
    ls.resetCounters();
    syncStationToWorshipHistory(todayKey, "asr", { done: true, steps: [] });
    assert(
      ls.getReadCount(WORSHIP_HISTORY_KEY) === 1,
      `Expected 1 ${WORSHIP_HISTORY_KEY} read on single-tab prayer toggle, got ${ls.getReadCount(WORSHIP_HISTORY_KEY)}`
    );
    assert(
      ls.getReadCount(LINKED_BACKUP_ACTIVE_KEY) === 0,
      `Expected 0 ${LINKED_BACKUP_ACTIVE_KEY} reads once cached, got ${ls.getReadCount(LINKED_BACKUP_ACTIVE_KEY)}`
    );
    assert(
      ls.getReadCount() === 1,
      `Expected 1 total localStorage.getItem read on single-tab prayer toggle, got ${ls.getReadCount()}`
    );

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
    flushRaf();
    assert(isLinkedBackupActiveCached() === true, "Expected storage event with key===null to invalidate linkedBackupActiveCache");
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();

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
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 4, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 4, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    adjustQadaCategory("dhuhr", 3);
    const afterQadaMerge = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterQadaMerge.counts?.subh === 4 && afterQadaMerge.counts?.dhuhr === 3, `Concurrent Qada edit lost data: subh=${afterQadaMerge.counts?.subh}, dhuhr=${afterQadaMerge.counts?.dhuhr}`);

    // logQadaDay reads latest before decrementing
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, ayat: 2, fasting: 1 },
      baselines: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, ayat: 2, fasting: 1 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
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
    const initQada = {
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: prevKey0,
      reconciledDates: [prevKey0]
    };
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
    const setActivePageConfigForTest = cfg => withMockEnv({ globals: { document: undefined } }, () => bootPage(cfg));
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
      ls.map.set("mafatih_location", JSON.stringify({ lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
      handleCrossTabStorageEvent({ key: "mafatih_location", newValue: ls.map.get("mafatih_location") });
      flushRaf();
      assert(ls.getWriteCount() === writesBeforeLoc, `Cross-tab location sync must perform 0 storage write-backs (got ${ls.getWriteCount() - writesBeforeLoc})`);
      assert(state.hijri.year !== 1440, "Cross-tab location sync must recompute stale state.hijri");
      assert(state.selectedDay.year === 1448 && state.selectedDay.day === 10, "Cross-tab location sync must preserve user-selected non-today selectedDay");
      assert(rolloverScheduledDelays.length === 1, `Cross-tab location sync must reschedule sunset rollover timer once when page config is active (got ${rolloverScheduledDelays.length})`);

      rolloverScheduledDelays.length = 0;
      const writesBeforeCalc = ls.getWriteCount();
      state.hijri = { year: 1440, month: 1, day: 1 };
      state.selectedDay = { year: 1440, month: 1, day: 1 };
      ls.map.set("mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi" }));
      handleCrossTabStorageEvent({ key: "mafatih_calc_settings", newValue: ls.map.get("mafatih_calc_settings") });
      flushRaf();
      assert(ls.getWriteCount() === writesBeforeCalc, `Cross-tab calcSettings sync must perform 0 storage write-backs (got ${ls.getWriteCount() - writesBeforeCalc})`);
      assert(state.hijri.year !== 1440 && state.selectedDay.year === state.hijri.year, "Cross-tab calcSettings sync must update state.hijri and today-matched selectedDay");
      assert(rolloverScheduledDelays.length === 1, `Cross-tab calcSettings sync must reschedule sunset rollover timer once when page config is active (got ${rolloverScheduledDelays.length})`);

      // When no page config is active, syncCrossTabRollover must safely skip timer scheduling without throwing
      setActivePageConfigForTest(null);
      assert(hasActivePageConfig() === false, "hasActivePageConfig() must be false when activePageConfig is null");
      rolloverScheduledDelays.length = 0;
      const writesNoConfig = ls.getWriteCount();
      ls.map.set("mafatih_location", JSON.stringify({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
      handleCrossTabStorageEvent({ key: "mafatih_location", newValue: ls.map.get("mafatih_location") });
      flushRaf();
      assert(ls.getWriteCount() === writesNoConfig, "Cross-tab location sync with no active page config must perform 0 write-backs");
      assert(rolloverScheduledDelays.length === 0, `Cross-tab location sync must skip sunset rollover timer when no page config is active (got ${rolloverScheduledDelays.length})`);

      // Cross-tab location clear must transition locationStatus to "failed", clear dataset.locResolving, and remove data-sk
      const summaryEl = byId.get("settingsLocationSummary");
      docEl.dataset.locResolving = "1";
      summaryEl.setAttribute("data-sk", "");
      state.locationStatus = "resolving";
      const writesBeforeClear = ls.getWriteCount();
      ls.clear();
      handleCrossTabStorageEvent({ key: null, storageArea: ls });
      flushRaf();
      assert(state.coords === null && state.locationStatus === "failed", `Cross-tab storage clear must set locationStatus='failed' (got ${state.locationStatus})`);
      assert(docEl.dataset.locResolving === undefined, `Cross-tab storage clear must clear dataset.locResolving (got ${docEl.dataset.locResolving})`);
      assert(!summaryEl.hasAttribute("data-sk"), "Cross-tab storage clear must remove data-sk from #settingsLocationSummary");
      assert(ls.getWriteCount() === writesBeforeClear, "Cross-tab location clear must perform 0 write-backs");

      // Cross-tab valid coordinates must restore locationStatus="resolved"
      ls.map.set(LOCATION_STORAGE_KEY, JSON.stringify({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
      handleCrossTabStorageEvent({ key: LOCATION_STORAGE_KEY, storageArea: ls });
      flushRaf();
      assert(state.locationStatus === "resolved" && state.coords?.lat === 31.9996, `Cross-tab valid location sync must preserve locationStatus='resolved' (got ${state.locationStatus})`);
      }
    );

    // 13. Cross-tab worshipToggles refreshes active tracker, marks inactive tracker dirty, invalidates worship cache, and performs 0 write-backs
    {
      let trackerRenderCalls = 0;
      withMockEnv(
        {
          state: ["activeTab", "renderedTabs", "dirtyTabs", "stations", "showShuruq", "showAsrFadila", "showIshaOpt"],
          lazyHooks: {
            renderTrackerTab: () => { trackerRenderCalls += 1; }
          }
        },
        () => {
          // Active tracker tab
          doc.body.dataset.page = "tracker";
          state.activeTab = "tracker";
          state.renderedTabs.tracker = true;
          state.renderedTabs.times = false;
          state.dirtyTabs.tracker = false;
          state.stations = [{ id: "subh", isCore: true }];
          state.showAsrFadila = false;
          state.showIshaOpt = false;
          const writesBeforeActive = ls.getWriteCount();

          ls.map.set("mafatih_asr_fadila", "1");
          handleCrossTabStorageEvent({ key: "mafatih_asr_fadila", storageArea: ls });
          flushRaf();

          assert(state.showAsrFadila === true, "Cross-tab worshipToggles must update state.showAsrFadila");
          assert(state.stations.length === 0, "Cross-tab worshipToggles must invalidate worship cache (state.stations cleared)");
          assert(trackerRenderCalls === 1, `Cross-tab worshipToggles on active tracker must render tracker once (got ${trackerRenderCalls})`);
          assert(ls.getWriteCount() === writesBeforeActive, `Cross-tab worshipToggles on active tracker must perform 0 write-backs (got ${ls.getWriteCount() - writesBeforeActive})`);

          // Inactive tracker tab (e.g. settings page)
          trackerRenderCalls = 0;
          doc.body.dataset.page = "settings";
          state.activeTab = "settings";
          state.renderedTabs.tracker = false;
          state.renderedTabs.times = false;
          state.dirtyTabs.tracker = false;
          state.stations = [{ id: "subh", isCore: true }];
          const writesBeforeInactive = ls.getWriteCount();

          ls.map.set("mafatih_isha_opt", "1");
          handleCrossTabStorageEvent({ key: "mafatih_isha_opt", storageArea: ls });
          flushRaf();

          assert(state.showIshaOpt === true, "Cross-tab worshipToggles must update state.showIshaOpt");
          assert(state.stations.length === 0, "Cross-tab worshipToggles on inactive tracker must still invalidate worship cache");
          assert(trackerRenderCalls === 0, `Cross-tab worshipToggles on inactive tracker must not render tracker immediately (got ${trackerRenderCalls})`);
          assert(state.dirtyTabs.tracker === true, "Cross-tab worshipToggles on inactive tracker must mark state.dirtyTabs.tracker = true");
          assert(ls.getWriteCount() === writesBeforeInactive, `Cross-tab worshipToggles on inactive tracker must perform 0 write-backs (got ${ls.getWriteCount() - writesBeforeInactive})`);
        }
      );
      doc.body.dataset.page = "tracker";
    }

    // 14. Cross-tab alert rescheduling & SW sync on non-times pages across location, calcSettings, hijriOffset, worshipToggles, and per-day excused changes
    {
      const alertScheduleCalls = [];
      const swSyncCalls = [];
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };
      withMockEnv(
        {
          globals: {
            Notification: { permission: "granted" },
            navigator: {
              serviceWorker: {
                controller: { postMessage() {} },
                ready: Promise.resolve({ active: { postMessage() {} } })
              }
            }
          },
          state: ["activeTab", "renderedTabs", "dirtyTabs", "alertPrefs", "excusedPauseActive", "worshipHistory", "hijriOffset", "hijri", "viewHijri", "selectedDay", "coords", "location", "cityTimeZone", "calcSettings", "stations", "showShuruq", "showAsrFadila", "showIshaOpt"],
          coreHooks: {
            isWorshipCacheValid: () => false,
            buildWorshipStations: () => [fakeStation],
            syncScheduleToServiceWorker: (_ref, core, force) => {
              swSyncCalls.push({ force: Boolean(force), coreCount: core.length });
              return { stations: core };
            }
          },
          lazyHooks: {
            scheduleNextStationAlert: (_now, stations) => {
              alertScheduleCalls.push({ count: Array.isArray(stations) ? stations.length : -1 });
            }
          }
        },
        () => {
          doc.body.dataset.page = "settings";
          state.activeTab = "settings";
          state.renderedTabs.times = false;
          state.renderedTabs.tracker = false;
          state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
          state.excusedPauseActive = false;
          state.worshipHistory = {};
          ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
          // Establish baseline excused signature in cross-tab-sync
          handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
          flushRaf();
          alertScheduleCalls.length = 0;
          swSyncCalls.length = 0;

          const checkDomainResync = (label, key, value) => {
            const prevSched = alertScheduleCalls.length;
            const prevSw = swSyncCalls.length;
            const prevWrites = ls.getWriteCount();
            ls.map.set(key, value);
            handleCrossTabStorageEvent({ key, storageArea: ls });
            flushRaf();
            assert(alertScheduleCalls.length === prevSched + 1, `Cross-tab ${label} on non-times page must reschedule in-page alert (got +${alertScheduleCalls.length - prevSched})`);
            assert(swSyncCalls.length === prevSw + 1 && swSyncCalls[swSyncCalls.length - 1].force === true, `Cross-tab ${label} on non-times page must force-sync SW schedule (got +${swSyncCalls.length - prevSw})`);
            assert(ls.getWriteCount() === prevWrites, `Cross-tab ${label} resync must perform 0 storage write-backs`);
          };

          checkDomainResync("location", "mafatih_location", JSON.stringify({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
          checkDomainResync("calcSettings", "mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 3 } }));
          checkDomainResync("hijriOffset", "mafatih_hijri_offset", "1");
          checkDomainResync("worshipToggles", "mafatih_asr_fadila", "0");

          // Per-day excused flag added while excusedPauseActive stays false
          checkDomainResync(
            "worshipHistory per-day excused=true",
            WORSHIP_HISTORY_KEY,
            JSON.stringify({ [todayKey]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true } })
          );

          // Non-excused worshipHistory edit must NOT trigger redundant alert resync
          const schedBeforeNonExcused = alertScheduleCalls.length;
          const swBeforeNonExcused = swSyncCalls.length;
          ls.map.set(
            WORSHIP_HISTORY_KEY,
            JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 0, excused: true } })
          );
          handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
          flushRaf();
          assert(alertScheduleCalls.length === schedBeforeNonExcused && swSyncCalls.length === swBeforeNonExcused,
            "Cross-tab non-excused worshipHistory update must not trigger redundant alert/SW resync");

          // Per-day excused flag removed while excusedPauseActive stays false
          checkDomainResync(
            "worshipHistory per-day excused removed",
            WORSHIP_HISTORY_KEY,
            JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 0 } })
          );

          // Graceful fallback when scheduleNextStationAlert is absent on non-times page
          lazyHooks.scheduleNextStationAlert = undefined;
          coreHooks.scheduleNextStationAlert = undefined;
          const swBeforeFallback = swSyncCalls.length;
          ls.map.set("mafatih_shuruq", "0");
          handleCrossTabStorageEvent({ key: "mafatih_shuruq", storageArea: ls });
          flushRaf();
          assert(swSyncCalls.length === swBeforeFallback + 1 && swSyncCalls[swSyncCalls.length - 1].force === true,
            "Cross-tab resync without scheduleNextStationAlert must not throw and must still trigger SW sync");
        }
      );
      doc.body.dataset.page = "tracker";
    }

    // 15. Cross-tab unified-only LOCATION_SETTINGS_KEY update reloads state.calcSettings with 0 write-backs (storage event + visibility reconciliation)
    {
      const schedMethods = [];
      const swMethods = [];
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };
      withMockEnv(
        {
          globals: {
            Notification: { permission: "granted" },
            navigator: {
              serviceWorker: {
                controller: { postMessage() {} },
                ready: Promise.resolve({ active: { postMessage() {} } })
              }
            }
          },
          state: ["activeTab", "renderedTabs", "dirtyTabs", "alertPrefs", "coords", "location", "cityTimeZone", "calcSettings", "stations"],
          coreHooks: {
            isWorshipCacheValid: () => false,
            buildWorshipStations: () => [fakeStation],
            syncScheduleToServiceWorker: (_ref, _core, force) => {
              swMethods.push({ method: state.calcSettings?.method, force: Boolean(force) });
              return { stations: [fakeStation] };
            }
          },
          lazyHooks: {
            scheduleNextStationAlert: () => {
              schedMethods.push(state.calcSettings?.method);
            }
          }
        },
        () => {
          doc.body.dataset.page = "times";
          state.activeTab = "times";
          state.renderedTabs.times = true;
          state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
          state.calcSettings = { method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 } };
          ls.map.delete(LOCATION_STORAGE_KEY);
          ls.map.delete(CALC_SETTINGS_KEY);
          ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({
            version: 1,
            lat: 33.3152,
            lng: 44.3661,
            cityAr: "بغداد",
            countryAr: "العراق",
            tz: "Asia/Baghdad",
            source: "catalog",
            method: "Jafari",
            highLatitudeRule: "recommended",
            madhab: "Shafi"
          }));
          captureObservedStorageSnapshot();
          ls.resetCounters();

          // 15a. handleCrossTabStorageEvent on unified LOCATION_SETTINGS_KEY updates state.calcSettings before alert resync
          ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({
            version: 1,
            lat: 31.9996,
            lng: 44.3148,
            cityAr: "النجف",
            countryAr: "العراق",
            tz: "Asia/Baghdad",
            source: "catalog",
            method: "Tehran",
            highLatitudeRule: "recommended",
            madhab: "Shafi",
            adjustments: { fajr: 2 }
          }));
          handleCrossTabStorageEvent({ key: LOCATION_SETTINGS_KEY, storageArea: ls });
          flushRaf();
          assert(state.location.cityAr === "النجف", `Unified LOCATION_SETTINGS_KEY storage event must update location (got ${state.location?.cityAr})`);
          assert(state.calcSettings.method === "Tehran" && state.calcSettings.adjustments?.fajr === 2, `Unified LOCATION_SETTINGS_KEY storage event must reload state.calcSettings (got ${state.calcSettings?.method}, fajr=${state.calcSettings?.adjustments?.fajr})`);
          assert(schedMethods[schedMethods.length - 1] === "Tehran", `Foreground alert resync must see updated Tehran calcSettings (got ${schedMethods[schedMethods.length - 1]})`);
          assert(swMethods[swMethods.length - 1]?.method === "Tehran" && swMethods[swMethods.length - 1]?.force === true, `SW alert resync must see updated Tehran calcSettings with force=true (got ${JSON.stringify(swMethods[swMethods.length - 1])})`);
          assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Unified LOCATION_SETTINGS_KEY storage event must perform 0 write-backs (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

          // 15b. reconcileStorageChangesOnVisible on unified LOCATION_SETTINGS_KEY updates state.calcSettings with 0 write-backs
          ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({
            version: 1,
            lat: 32.616,
            lng: 44.0249,
            cityAr: "كربلاء",
            countryAr: "العراق",
            tz: "Asia/Baghdad",
            source: "catalog",
            method: "Karachi",
            highLatitudeRule: "recommended",
            madhab: "Shafi",
            adjustments: { maghrib: -3 }
          }));
          const visChanged = reconcileStorageChangesOnVisible();
          flushRaf();
          assert(visChanged.includes("location"), `Visibility sync must detect unified LOCATION_SETTINGS_KEY change (got ${visChanged.join(",")})`);
          assert(state.location.cityAr === "كربلاء", `Unified LOCATION_SETTINGS_KEY visibility sync must update location (got ${state.location?.cityAr})`);
          assert(state.calcSettings.method === "Karachi" && state.calcSettings.adjustments?.maghrib === -3, `Unified LOCATION_SETTINGS_KEY visibility sync must reload state.calcSettings (got ${state.calcSettings?.method}, maghrib=${state.calcSettings?.adjustments?.maghrib})`);
          assert(schedMethods[schedMethods.length - 1] === "Karachi", `Visibility alert resync must see updated Karachi calcSettings (got ${schedMethods[schedMethods.length - 1]})`);
          assert(swMethods[swMethods.length - 1]?.method === "Karachi" && swMethods[swMethods.length - 1]?.force === true, `Visibility SW alert resync must see updated Karachi calcSettings with force=true`);
          assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Unified LOCATION_SETTINGS_KEY visibility sync must perform 0 write-backs (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);
        }
      );
      doc.body.dataset.page = "tracker";
    }
    }
  );

  // 10. Isolated cold lazy-load regression: first foreground visibility sync when cross-tab-sync.js is not yet loaded
  {
    const coldScript = `
      import { createMockDocument } from "./.github/validators/lib/mock-dom.mjs";
      import { createMockStorage } from "./.github/validators/lib/mock-storage.mjs";
      import {
        state,
        coreHooks,
        lazyHooks,
        EXCUSED_PAUSE_ACTIVE_KEY,
        WORSHIP_HISTORY_KEY
      } from "./assets/js/state.js";
      import {
        captureObservedStorageSnapshot,
        reconcileStorageChangesOnVisible
      } from "./assets/js/core-app.js";

      if (typeof lazyHooks.reconcileStorageChangesOnVisible === "function") {
        throw new Error("Expected cross-tab-sync.js NOT to be loaded yet");
      }

      const ls = createMockStorage();
      const { doc, byId } = createMockDocument({
        page: "settings",
        elements: [
          ["notifBtn", "button"],
          ["notifBtnLabel", "span"],
          ["notifBtnDot", "span"]
        ]
      });
      globalThis.localStorage = ls;
      globalThis.document = doc;
      globalThis.requestAnimationFrame = cb => { cb(); return 1; };
      globalThis.Notification = { permission: "granted" };
      Object.defineProperty(globalThis, "navigator", {
        value: {
          serviceWorker: {
            controller: { postMessage() {} },
            ready: Promise.resolve({ active: { postMessage() {} } })
          }
        },
        configurable: true
      });

      let alertPrefsUiCalls = 0;
      let scheduleCalls = 0;
      let swSyncCalls = 0;
      let lastSwOpts = null;
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };

      coreHooks.syncAlertPrefsUI = () => { alertPrefsUiCalls += 1; };
      coreHooks.scheduleNextStationAlert = () => { scheduleCalls += 1; };
      coreHooks.isWorshipCacheValid = () => false;
      coreHooks.buildWorshipStations = () => [fakeStation];
      coreHooks.syncScheduleToServiceWorker = (_ref, _core, force) => {
        swSyncCalls += 1;
        lastSwOpts = { force: Boolean(force) };
      };
      coreHooks.renderWorshipTimes = () => {};
      coreHooks.renderLibraryTab = () => {};
      coreHooks.renderTrackerTab = () => {};

      state.activeTab = "settings";
      state.hijri = { year: 1448, month: 7, day: 1 };
      state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
      state.excusedPauseActive = false;
      state.worshipHistory = {};

      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "0");
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      captureObservedStorageSnapshot();
      ls.resetCounters();

      // Another tab enables excused pause while this tab is hidden (cross-tab-sync.js still cold)
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      const changed = reconcileStorageChangesOnVisible({ immediate: true });
      if (!changed.includes("worshipHistory")) {
        throw new Error("Expected cold reconcileStorageChangesOnVisible to detect worshipHistory change");
      }

      // Wait for dynamic import of cross-tab-sync.js to settle
      for (let i = 0; i < 15; i++) {
        await new Promise(r => setTimeout(r, 10));
        if (typeof lazyHooks.reconcileStorageChangesOnVisible === "function" && alertPrefsUiCalls > 0) break;
      }

      if (alertPrefsUiCalls !== 1) throw new Error("Expected syncAlertPrefsUI called once on cold visibility sync, got " + alertPrefsUiCalls);
      const notifBtn = byId.get("notifBtn");
      if (!notifBtn.getAttribute("aria-label")) throw new Error("Expected syncNotifBtn to update #notifBtn on cold visibility sync");
      if (scheduleCalls !== 1) throw new Error("Expected scheduleNextStationAlert called once, got " + scheduleCalls);
      if (swSyncCalls !== 1 || lastSwOpts?.force !== true) throw new Error("Expected triggerBackgroundAlertSync({ force: true }) once, got " + swSyncCalls);
      if (ls.getWriteCount() !== 0 || ls.getRemoveCount() !== 0) throw new Error("Expected 0 storage writes/removes, got writes=" + ls.getWriteCount() + " removes=" + ls.getRemoveCount());

      // Subsequent non-excused worshipHistory edit must NOT trigger redundant syncAlertPrefsUI or alert resync
      const prevUi = alertPrefsUiCalls;
      const prevSched = scheduleCalls;
      const prevSw = swSyncCalls;
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
        "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 3, tasbihSessions: 0 }
      }));
      reconcileStorageChangesOnVisible({ immediate: true });
      await new Promise(r => setTimeout(r, 20));

      if (alertPrefsUiCalls !== prevUi) throw new Error("Non-excused worshipHistory update must not re-trigger syncAlertPrefsUI (got +" + (alertPrefsUiCalls - prevUi) + ")");
      if (scheduleCalls !== prevSched || swSyncCalls !== prevSw) throw new Error("Non-excused worshipHistory update must not re-trigger alert/SW resync");
      if (ls.getWriteCount() !== 0 || ls.getRemoveCount() !== 0) throw new Error("Subsequent sync must perform 0 storage writes");
      process.exit(0);
    `;
    try {
      execFileSync(process.execPath, ["--input-type=module", "-e", coldScript], {
        cwd: process.cwd(),
        stdio: "pipe",
        timeout: 15000
      });
    } catch (err) {
      const detail = (err.stderr && err.stderr.toString()) || err.message;
      errors.push(`Cold lazy-load excused pause visibility sync failed: ${detail.trim()}`);
    }
  }

  // 11. Isolated cold-tab regression (without worship-history.js loaded): cross-tab EXCUSED_PAUSE_ACTIVE_KEY ON/OFF and key===null clear after prior WORSHIP_HISTORY_KEY sync
  {
    const coldExcusedToggleScript = `
      import { createMockDocument } from "./.github/validators/lib/mock-dom.mjs";
      import { createMockStorage } from "./.github/validators/lib/mock-storage.mjs";
      import {
        state,
        coreHooks,
        EXCUSED_PAUSE_ACTIVE_KEY,
        WORSHIP_HISTORY_KEY,
        isExcusedPauseActiveCached
      } from "./assets/js/state.js";
      import {
        captureObservedStorageSnapshot
      } from "./assets/js/core-app.js";
      import {
        handleCrossTabStorageEvent
      } from "./assets/js/cross-tab-sync.js";

      if (typeof coreHooks.rehydrateWorshipHistoryInPlace === "function") {
        throw new Error("Expected worship-history.js NOT to be loaded");
      }

      const ls = createMockStorage();
      const { doc, byId } = createMockDocument({
        page: "times",
        elements: [
          ["notifBtn", "button"],
          ["notifBtnLabel", "span"],
          ["notifBtnDot", "span"]
        ]
      });
      doc.hidden = true;
      globalThis.localStorage = ls;
      globalThis.document = doc;
      globalThis.Notification = { permission: "granted" };
      Object.defineProperty(globalThis, "navigator", {
        value: {
          serviceWorker: {
            controller: { postMessage() {} },
            ready: Promise.resolve({ active: { postMessage() {} } })
          }
        },
        configurable: true
      });

      let alertPrefsUiCalls = 0;
      let scheduleCalls = 0;
      let swSyncCalls = 0;
      let lastSwOpts = null;
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };

      coreHooks.syncAlertPrefsUI = () => { alertPrefsUiCalls += 1; };
      coreHooks.scheduleNextStationAlert = () => { scheduleCalls += 1; };
      coreHooks.isWorshipCacheValid = () => false;
      coreHooks.buildWorshipStations = () => [fakeStation];
      coreHooks.syncScheduleToServiceWorker = (_ref, _core, force) => {
        swSyncCalls += 1;
        lastSwOpts = { force: Boolean(force) };
      };
      coreHooks.renderWorshipTimes = () => {};
      coreHooks.refreshWorshipProgressUI = () => {};

      state.activeTab = "times";
      state.hijri = { year: 1448, month: 7, day: 1 };
      state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
      state.worshipHistory = {};
      delete state.excusedPauseActive;

      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      captureObservedStorageSnapshot();
      ls.resetCounters();

      const waitForCounts = async (minUi, minSched, minSw) => {
        for (let i = 0; i < 30; i++) {
          if (alertPrefsUiCalls >= minUi && scheduleCalls >= minSched && swSyncCalls >= minSw) return;
          await new Promise(r => setTimeout(r, 10));
        }
      };

      // Step 1: Prior WORSHIP_HISTORY_KEY sync initializes cross-tab-sync.js while worship-history.js stays unloaded
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
        "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 1, tasbihSessions: 0 }
      }));
      handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
      await waitForCounts(1, 1, 1);

      if (typeof coreHooks.rehydrateWorshipHistoryInPlace === "function") {
        throw new Error("worship-history.js must remain unloaded during cold cross-tab sync");
      }
      if (state.excusedPauseActive !== false) {
        throw new Error("Expected state.excusedPauseActive === false after initial WORSHIP_HISTORY_KEY sync, got " + String(state.excusedPauseActive));
      }
      if (ls.getWriteCount() !== 0 || ls.getRemoveCount() !== 0) {
        throw new Error("Expected 0 storage writes/removes after initial sync");
      }

      // Step 2: Another tab toggles EXCUSED_PAUSE_ACTIVE_KEY ON ("1")
      const uiBeforeOn = alertPrefsUiCalls;
      const schedBeforeOn = scheduleCalls;
      const swBeforeOn = swSyncCalls;
      lastSwOpts = null;
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: ls });
      await waitForCounts(uiBeforeOn + 1, schedBeforeOn + 1, swBeforeOn + 1);

      if (state.excusedPauseActive !== true || isExcusedPauseActiveCached() !== true) {
        throw new Error("Expected excused pause ON in state and cache, got state=" + String(state.excusedPauseActive) + " cache=" + String(isExcusedPauseActiveCached()));
      }
      if (alertPrefsUiCalls !== uiBeforeOn + 1) throw new Error("Expected syncAlertPrefsUI +1 on ON toggle, got " + (alertPrefsUiCalls - uiBeforeOn));
      if (scheduleCalls !== schedBeforeOn + 1) throw new Error("Expected scheduleNextStationAlert +1 on ON toggle, got " + (scheduleCalls - schedBeforeOn));
      if (swSyncCalls !== swBeforeOn + 1 || lastSwOpts?.force !== true) throw new Error("Expected triggerBackgroundAlertSync({ force: true }) +1 on ON toggle");
      if (!byId.get("notifBtn").getAttribute("aria-label")) throw new Error("Expected #notifBtn aria-label updated on ON toggle");
      if (ls.getWriteCount() !== 0 || ls.getRemoveCount() !== 0) throw new Error("Expected 0 storage write-backs on ON toggle");

      // Step 3: Another tab toggles EXCUSED_PAUSE_ACTIVE_KEY OFF (removes key)
      const uiBeforeOff = alertPrefsUiCalls;
      const schedBeforeOff = scheduleCalls;
      const swBeforeOff = swSyncCalls;
      lastSwOpts = null;
      ls.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
      handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: ls });
      await waitForCounts(uiBeforeOff + 1, schedBeforeOff + 1, swBeforeOff + 1);

      if (state.excusedPauseActive !== false || isExcusedPauseActiveCached() !== false) {
        throw new Error("Expected excused pause OFF in state and cache, got state=" + String(state.excusedPauseActive) + " cache=" + String(isExcusedPauseActiveCached()));
      }
      if (alertPrefsUiCalls !== uiBeforeOff + 1) throw new Error("Expected syncAlertPrefsUI +1 on OFF toggle, got " + (alertPrefsUiCalls - uiBeforeOff));
      if (scheduleCalls !== schedBeforeOff + 1) throw new Error("Expected scheduleNextStationAlert +1 on OFF toggle, got " + (scheduleCalls - schedBeforeOff));
      if (swSyncCalls !== swBeforeOff + 1 || lastSwOpts?.force !== true) throw new Error("Expected triggerBackgroundAlertSync({ force: true }) +1 on OFF toggle");
      if (ls.getWriteCount() !== 0 || ls.getRemoveCount() !== 0) throw new Error("Expected 0 storage write-backs on OFF toggle");

      // Step 4: Re-enable ON then clear localStorage (event.key === null) -> must reset state.excusedPauseActive to false
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: ls });
      await waitForCounts(uiBeforeOff + 2, schedBeforeOff + 2, swBeforeOff + 2);
      if (state.excusedPauseActive !== true) throw new Error("Expected state.excusedPauseActive === true before clear");

      const uiBeforeClear = alertPrefsUiCalls;
      const schedBeforeClear = scheduleCalls;
      const swBeforeClear = swSyncCalls;
      ls.map.clear();
      handleCrossTabStorageEvent({ key: null, storageArea: ls });
      await waitForCounts(uiBeforeClear + 1, schedBeforeClear + 1, swBeforeClear + 1);

      if (state.excusedPauseActive !== false || isExcusedPauseActiveCached() !== false) {
        throw new Error("Expected key===null clear to reset excused pause to false, got state=" + String(state.excusedPauseActive) + " cache=" + String(isExcusedPauseActiveCached()));
      }
      if (alertPrefsUiCalls < uiBeforeClear + 1 || scheduleCalls < schedBeforeClear + 1 || swSyncCalls < swBeforeClear + 1) {
        throw new Error("Expected key===null clear to resync alerts and UI");
      }
      if (ls.getWriteCount() !== 0 || ls.getRemoveCount() !== 0) throw new Error("Expected 0 storage write-backs on key===null clear");
      process.exit(0);
    `;
    try {
      execFileSync(process.execPath, ["--input-type=module", "-e", coldExcusedToggleScript], {
        cwd: process.cwd(),
        stdio: "pipe",
        timeout: 15000
      });
    } catch (err) {
      const detail = (err.stderr && err.stderr.toString()) || err.message;
      errors.push(`Cold cross-tab excused pause ON/OFF toggle regression failed: ${detail.trim()}`);
    }
  }

  return {
    name: "cross-tab-sync",
    ok: errors.length === 0,
    errors,
    summary: "Cross-tab storage rehydration (0 write-backs), rAF coalescing, key===null clear, visibilitychange catch-up, RMW concurrent worship/Qada/Tasbih/collection edits, and cache-bust lockstep verified"
  };
}

await runCli(import.meta.url, validateCrossTabSync, { exitOnPass: true });
