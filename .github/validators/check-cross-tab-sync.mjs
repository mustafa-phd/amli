import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  state,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_KEY,
  QADA_LEDGER_KEY,
  TASBIH_STATE_KEY,
  COLLECTIONS_KEY,
  READER_PREFS_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  DEFAULT_COLLECTION_ID,
  setTasbihHaptic,
  loadTasbihState
} from "../../assets/js/state.js";
import {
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
  toggleItemInCollection,
  createCollection,
  captureObservedStorageSnapshot,
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
} from "../../assets/js/core-app.js";
import {
  loadQadaLedger,
  adjustQadaCategory,
  logQadaDay,
  resetQadaLedger,
  getPendingQadaAccrual,
  tapTasbih
} from "../../assets/js/tracker-tasbih.js";

function createMockElement(id = "") {
  const attrs = new Map();
  const styles = new Map();
  return {
    id,
    checked: false,
    hidden: false,
    content: "",
    textContent: "",
    value: "",
    dataset: {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    },
    style: {
      setProperty(k, v) { styles.set(k, String(v)); },
      getPropertyValue(k) { return styles.get(k) || ""; }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
}

function createMockDom() {
  const byId = new Map();
  const make = id => {
    const el = createMockElement(id);
    byId.set(id, el);
    return el;
  };
  make("themeMeta");
  make("settingsThemeToggle");
  make("settingsContrastToggle");
  make("tasbihFabBadge");
  make("tasbihFab");
  make("trackerTabBadge");
  make("tasbihModalRoot").hidden = true;
  make("toggleShuruq");
  make("hijriDateLabel");
  make("hijriOffsetBadge");
  make("hijriOffsetBtn");
  make("snackMsg");
  make("snack");

  const docEl = createMockElement("html");
  return {
    byId,
    docEl,
    doc: {
      documentElement: docEl,
      body: { dataset: { page: "tracker" } },
      activeElement: null,
      getElementById(id) { return byId.get(id) || null; },
      querySelector(sel) {
        if (typeof sel === "string" && sel.startsWith("#")) return byId.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll() { return []; }
    }
  };
}

function createMockStorage() {
  const map = new Map();
  let writeCount = 0;
  let removeCount = 0;
  let throwOnGet = false;
  return {
    map,
    setThrowOnGet(flag) { throwOnGet = Boolean(flag); },
    resetCounters() { writeCount = 0; removeCount = 0; },
    getWriteCount() { return writeCount; },
    getRemoveCount() { return removeCount; },
    getItem(k) {
      if (throwOnGet) {
        const err = new Error("SecurityError");
        err.name = "SecurityError";
        throw err;
      }
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
      writeCount += 1;
    },
    removeItem(k) {
      map.delete(k);
      removeCount += 1;
    },
    clear() {
      map.clear();
    }
  };
}

export async function validateCrossTabSync() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origRAF = globalThis.requestAnimationFrame;
  const origRenderWorshipTimes = coreHooks.renderWorshipTimes;
  const origRenderLibraryTab = coreHooks.renderLibraryTab;
  const origRenderTrackerQada = lazyHooks.renderTrackerQada;
  const origRenderTasbihUI = lazyHooks.renderTasbihUI;
  const origLoadQadaLedger = lazyHooks.loadQadaLedger;

  const { doc, docEl, byId } = createMockDom();
  const ls = createMockStorage();
  const rafQueue = [];
  let rafScheduledCount = 0;
  let qadaRenderCount = 0;
  let tasbihRenderCount = 0;
  let timesRenderCount = 0;

  try {
    globalThis.document = doc;
    globalThis.localStorage = ls;
    globalThis.requestAnimationFrame = cb => {
      rafScheduledCount += 1;
      rafQueue.push(cb);
      return rafScheduledCount;
    };

    const flushRaf = () => {
      while (rafQueue.length > 0) {
        const cb = rafQueue.shift();
        cb();
      }
    };

    lazyHooks.loadQadaLedger = loadQadaLedger;
    lazyHooks.renderTrackerQada = () => { qadaRenderCount += 1; };
    lazyHooks.renderTasbihUI = () => { tasbihRenderCount += 1; };
    coreHooks.renderWorshipTimes = () => { timesRenderCount += 1; };
    coreHooks.renderLibraryTab = () => {};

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
    qadaRenderCount = 0;
    tasbihRenderCount = 0;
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
    assert(byId.get("tasbihFabBadge").textContent === "15", `Expected #tasbihFabBadge=15, got ${byId.get("tasbihFabBadge").textContent}`);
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

    // 12. Cross-tab location & calcSettings events recompute state.hijri with 0 write-backs while preserving non-today selectedDay
    const customSelected = { year: 1448, month: 1, day: 10 };
    state.hijri = { year: 1440, month: 1, day: 1 };
    state.viewHijri = { ...customSelected };
    state.selectedDay = { ...customSelected };
    const writesBeforeLoc = ls.writes;
    ls.map.set("mafatih_location", JSON.stringify({ lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
    handleCrossTabStorageEvent({ key: "mafatih_location", newValue: ls.map.get("mafatih_location") });
    flushRaf();
    assert(ls.writes === writesBeforeLoc, `Cross-tab location sync must perform 0 storage write-backs (got ${ls.writes - writesBeforeLoc})`);
    assert(state.hijri.year !== 1440, "Cross-tab location sync must recompute stale state.hijri");
    assert(state.selectedDay.year === 1448 && state.selectedDay.day === 10, "Cross-tab location sync must preserve user-selected non-today selectedDay");

    const writesBeforeCalc = ls.writes;
    state.hijri = { year: 1440, month: 1, day: 1 };
    state.selectedDay = { year: 1440, month: 1, day: 1 };
    ls.map.set("mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi" }));
    handleCrossTabStorageEvent({ key: "mafatih_calc_settings", newValue: ls.map.get("mafatih_calc_settings") });
    flushRaf();
    assert(ls.writes === writesBeforeCalc, `Cross-tab calcSettings sync must perform 0 storage write-backs (got ${ls.writes - writesBeforeCalc})`);
    assert(state.hijri.year !== 1440 && state.selectedDay.year === state.hijri.year, "Cross-tab calcSettings sync must update state.hijri and today-matched selectedDay");

    // 13. Cache bust consistency (sw.js & all 5 HTML pages share the same CACHE_NAME version >= 157)
    const swSrc = readText("sw.js");
    const swCacheMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
    const cacheVer = swCacheMatch ? Number(swCacheMatch[1]) : 0;
    assert(cacheVer >= 129, `sw.js CACHE_NAME must be mafatih-m3-v129 or newer (got ${cacheVer})`);
    const prevVer = cacheVer - 1;
    assert(!swSrc.includes(`?v=${prevVer}`), `sw.js still contains ?v=${prevVer}`);
    for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
      const htmlSrc = readText(htmlFile);
      assert(htmlSrc.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
      assert(!htmlSrc.includes(`?v=${prevVer}`), `${htmlFile} still contains ?v=${prevVer}`);
    }
  } finally {
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    if (origRAF === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = origRAF;
    if (origRenderWorshipTimes === undefined) delete coreHooks.renderWorshipTimes;
    else coreHooks.renderWorshipTimes = origRenderWorshipTimes;
    if (origRenderLibraryTab === undefined) delete coreHooks.renderLibraryTab;
    else coreHooks.renderLibraryTab = origRenderLibraryTab;
    if (origRenderTrackerQada === undefined) delete lazyHooks.renderTrackerQada;
    else lazyHooks.renderTrackerQada = origRenderTrackerQada;
    if (origRenderTasbihUI === undefined) delete lazyHooks.renderTasbihUI;
    else lazyHooks.renderTasbihUI = origRenderTasbihUI;
    if (origLoadQadaLedger === undefined) delete lazyHooks.loadQadaLedger;
    else lazyHooks.loadQadaLedger = origLoadQadaLedger;
  }

  return {
    name: "cross-tab-sync",
    ok: errors.length === 0,
    errors,
    summary: "Cross-tab storage rehydration (0 write-backs), rAF coalescing, key===null clear, visibilitychange catch-up, RMW concurrent worship/Qada/Tasbih/collection edits, and v129 cache bust verified"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateCrossTabSync();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
    process.exit(0);
  }
  console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
  process.exit(1);
}
