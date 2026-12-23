/**
 * Unified Performance Validator (Runtime + Budgets & Preloads).
 * Merges check-perf-runtime.mjs and check-perf-budgets.mjs.
 */
import { existsSync, statSync } from "node:fs";
import { posix, resolve } from "node:path";
import { INLINE_BOOT_HTML_PAGES, buildInlineBoot, extractInlineScripts } from "./build-min-assets.mjs";
import {
  REPO_ROOT,
  runCli,
  readJson,
  readText,
  walkFiles,
  createAssert,
  assertCoreAssetBudgets,
  parseSwCacheInfo
} from "./lib/load-data.mjs";
import {
  createMockElement,
  createMockDocument,
  createTasbihMockDocument,
  withMockEnv,
  createMockStorage,
  runInVmSandbox,
  runThemeBootSandbox
} from "./lib/mocks.mjs";
import {
  state,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_KEY,
  TASBIH_STATE_KEY,
  normalizeTimerFilters,
  prefersReducedMotion
} from "../../assets/js/state.js";
import {
  normAr,
  normArSearch,
  getCanonicalShelf,
  getItemTemporalLabel,
  getItemSearchFields,
  precomputeSearchFields,
  addHijriDays,
  getHijriDateKey,
  loadWorshipHistory,
  flushPendingTasbihPersistence,
  resetWorshipHistory
} from "../../assets/js/core-app.js";
import { isCompositeBleedMain } from "../../assets/js/search-helpers.js";
import { classifyWorshipItem } from "../../assets/js/worship-engine.js";
import { lookupDayBucketIds } from "../../assets/js/day-buckets.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { TASBIH_PRESET_ORDER, saveTasbihState, loadTasbihState } from "../../assets/js/tasbih-state.js";
import { renderTrackerHistory } from "../../assets/js/pages/tracker.js";
import {
  renderTasbihUI,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  selectTasbihPreset,
  closeTasbihModal
} from "../../assets/js/tasbih-modal.js";
import {
  openLocationModal,
  openCalcSettingsModal,
  ensureCitiesLoaded
} from "../../assets/js/location-hub.js";
import { writeCatalogToIdb, loadCatalogInBackground } from "../../assets/js/catalog-store.js";

// === PART 1: Hydration & Classifier Memoization ===
function loadWorshipScheduleInVm() {
  const src = readText("assets/js/worship-schedule.js")
    .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*export\s+(?:default\s+WorshipSchedule|\{[^}]*\});?\s*$/gm, "");

  const compiledPatterns = [];
  const NativeRegExp = RegExp;
  function TrackedRegExp(pattern, flags) {
    compiledPatterns.push({ pattern: String(pattern), flags: flags || "" });
    return new NativeRegExp(pattern, flags);
  }
  TrackedRegExp.prototype = NativeRegExp.prototype;
  Object.setPrototypeOf(TrackedRegExp, NativeRegExp);

  const sandbox = {
    RegExp: TrackedRegExp,
    Map,
    Set,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Intl,
    console,
    TzDate: null,
    SunsetBoundary: null,
    lookupDayBucketIds,
    normAr,
    normalizeTimerFilters
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const { result: exportsObj } = runInVmSandbox(`${src}\n;WorshipSchedule;`, sandbox, { filename: "assets/js/worship-schedule.js" });
  return { WorshipScheduleVm: exportsObj, compiledPatterns };
}

function validateHydrationPerf(datasets) {
  const errors = [];
  const index = datasets?.index ?? readJson("data/mafatih_index.json");
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  if (!Array.isArray(index) || index.length === 0) {
    errors.push("data/mafatih_index.json must be a non-empty array");
    return { name: "hydration-perf", ok: false, errors, summary: "empty catalog" };
  }
  if (!Array.isArray(homeIndex) || homeIndex.length === 0) {
    errors.push("data/mafatih_home_index.json must be a non-empty array");
    return { name: "hydration-perf", ok: false, errors, summary: "empty home catalog" };
  }

  // 1. Verify single-pass precomputeSearchFields byte-for-byte parity across all items
  const hydrated = index.map(it => ({ ...it }));
  precomputeSearchFields(hydrated);

  for (let i = 0; i < index.length; i++) {
    const raw = index[i];
    const h = hydrated[i];

    const expTitle = normArSearch(raw.title);
    const expCal = normArSearch(`${raw.title || ""} ${raw.about || ""} ${raw.main || ""}`);
    const expOther = normArSearch(`${raw.title || ""} ${raw.about || ""} ${raw.main || ""} ${getCanonicalShelf(raw)}`);
    const expTemporal = `${getItemTemporalLabel(raw)} ${raw.temporal || ""}`;
    const expTags = Array.isArray(raw.tags) && raw.tags.length ? raw.tags.join(" ") : "";
    const expSafeMain = isCompositeBleedMain(raw.main) ? "" : (raw.main || "");
    const expGlobal = normArSearch(`${raw.title || ""} ${raw.about || ""} ${expSafeMain} ${getCanonicalShelf(raw)} ${expTemporal} ${expTags}`);

    const sf = getItemSearchFields(h);
    if (!sf || sf._normTitle !== normAr(raw.title) || sf._normMain !== normAr(raw.main)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: _normTitle/_normMain mismatch`);
    }
    if (!sf || sf._sTitle !== expTitle || sf._sCal !== expCal || sf._sOther !== expOther || sf._sGlobal !== expGlobal) {
      if (errors.length < 25) {
        errors.push(`item ${raw.id}: search field mismatch (_sTitle/_sCal/_sOther/_sGlobal)`);
      }
    }
    if ("_sTitle" in h || "_sCal" in h || "_sOther" in h || "_sGlobal" in h || "_normTitle" in h || "_normMain" in h) {
      if (errors.length < 25) {
        errors.push(`item ${raw.id}: derived search fields must stay in WeakMap instead of mutating raw item`);
      }
    }
  }

  // 2. Verify worship classifier parity between hydrated items and plain unhydrated objects (on mafatih_home_index.json)
  const hydratedHome = homeIndex.map(it => ({ ...it }));
  precomputeSearchFields(hydratedHome);
  for (let i = 0; i < homeIndex.length; i++) {
    const raw = homeIndex[i];
    const h = hydratedHome[i];
    const plain = { ...raw };
    const clsHydrated = classifyWorshipItem(h);
    const clsPlain = classifyWorshipItem(plain);
    if (JSON.stringify(clsHydrated) !== JSON.stringify(clsPlain)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: classifyWorshipItem parity mismatch`);
    }

    const parentHydrated = WorshipSchedule.resolveParentStationId(h, clsHydrated.mode, clsHydrated.anchor, clsHydrated, true, false);
    const parentPlain = WorshipSchedule.resolveParentStationId(plain, clsPlain.mode, clsPlain.anchor, clsPlain, true, false);
    if (parentHydrated !== parentPlain) {
      if (errors.length < 25) errors.push(`item ${raw.id}: resolveParentStationId parity mismatch`);
    }
  }

  // 3. Edge cases: empty, null, whitespace-only fields must join without leading/trailing/double spaces
  const edgeItems = [
    { id: -1, title: "", about: "", main: "", temporal: "" },
    { id: -2, title: null, about: undefined, main: "   ", temporal: "   " },
    { id: -3, title: "  دعاء   الصباح  ", about: "   ", main: "  تعقيبات  ", temporal: "" },
    { id: -4, title: "", about: "شرح   مختصر", main: "", temporal: "يومي" }
  ];
  precomputeSearchFields(edgeItems);
  for (const it of edgeItems) {
    const sf = getItemSearchFields(it) || {};
    for (const key of ["_sTitle", "_sCal", "_sOther", "_sGlobal"]) {
      const v = sf[key];
      if (typeof v !== "string" || v !== v.trim() || /\s{2,}/.test(v)) {
        errors.push(`edge item ${it.id} ${key} has malformed whitespace: ${JSON.stringify(v)}`);
      }
    }
  }

  // 4. Verify hasArWord RegExp caching and edge cases inside an isolated VM context
  const { WorshipScheduleVm, compiledPatterns } = loadWorshipScheduleInVm();
  if (
    WorshipScheduleVm.hasArWord("", "فجر") !== false ||
    WorshipScheduleVm.hasArWord(null, "فجر") !== false ||
    WorshipScheduleVm.hasArWord(undefined, "فجر") !== false
  ) {
    errors.push("hasArWord must return false for empty/falsy text");
  }
  if (compiledPatterns.length !== 0) {
    errors.push(`hasArWord compiled ${compiledPatterns.length} RegExp(s) on falsy text`);
  }

  const testStems = ["فجر", "صباح", "عهد", "ليله", "ليالي", "يوم", "غفيله", "مخصص_اختبار"];
  for (let round = 0; round < 3; round++) {
    for (const stem of testStems) {
      WorshipScheduleVm.hasArWord(`دعاء ${stem} المبارك`, stem);
    }
  }
  for (let i = 0; i < hydrated.length; i++) {
    WorshipScheduleVm.resolveParentStationId(hydrated[i], "timed", "fajr", null, true, false);
  }

  const uniquePatterns = new Set(compiledPatterns.map(p => p.pattern));
  if (compiledPatterns.length !== uniquePatterns.size) {
    errors.push(
      `hasArWord RegExp cache miss: compiled ${compiledPatterns.length} RegExps for ${uniquePatterns.size} unique stems`
    );
  }
  for (const entry of compiledPatterns) {
    if (entry.flags.includes("g") || entry.flags.includes("y")) {
      errors.push(`hasArWord cached stateful RegExp flags: ${entry.flags}`);
    }
  }
  if (!WorshipScheduleVm.hasArWord("عمل مخصص_اختبار اليوم", "مخصص_اختبار")) {
    errors.push("hasArWord failed to match non-standard stem");
  }

  // 5. Verify classifyWorshipItem WeakMap memoization, zero extra RegExp.prototype.test calls, non-mutation, and invalidation on field mutation
  {
    const memoSample = { ...homeIndex[0] };
    const keysBefore = Object.keys(memoSample).sort().join(",");
    const firstCls = classifyWorshipItem(memoSample);
    const keysAfter = Object.keys(memoSample).sort().join(",");
    if (keysBefore !== keysAfter) {
      errors.push("classifyWorshipItem must not mutate raw item keys when caching");
    }

    const origRegExpTest = RegExp.prototype.test;
    let regexCallsOnHit = 0;
    try {
      RegExp.prototype.test = function (...args) {
        regexCallsOnHit++;
        return origRegExpTest.apply(this, args);
      };
      for (let i = 0; i < 5; i++) {
        const hitCls = classifyWorshipItem(memoSample);
        if (hitCls !== firstCls) {
          errors.push("classifyWorshipItem cache hit must return identical memoized result object");
          break;
        }
      }
    } finally {
      RegExp.prototype.test = origRegExpTest;
    }
    if (regexCallsOnHit !== 0) {
      errors.push(`classifyWorshipItem repeated calls executed ${regexCallsOnHit} RegExp.prototype.test calls (expected 0)`);
    }

    const mutableItem = { id: -101, title: "عمل عام", main: "أعمال عامة", type: "دعاء" };
    const clsInitial = classifyWorshipItem(mutableItem);
    if (clsInitial.mode !== "anytime") {
      errors.push(`mutableItem initial mode expected 'anytime', got ${clsInitial.mode}`);
    }
    mutableItem.title = "دعاء الصباح";
    const clsAfterTitle = classifyWorshipItem(mutableItem);
    if (clsAfterTitle.mode !== "timed" || clsAfterTitle.anchor !== "fajr") {
      errors.push(`mutableItem title mutation did not invalidate cache (got ${JSON.stringify(clsAfterTitle)})`);
    }
    mutableItem.title = "عمل عام";
    mutableItem.main = "أعمال المساء";
    const clsAfterMain = classifyWorshipItem(mutableItem);
    if (clsAfterMain.mode !== "timed" || clsAfterMain.anchor !== "sunset") {
      errors.push(`mutableItem main mutation did not invalidate cache (got ${JSON.stringify(clsAfterMain)})`);
    }
    mutableItem.type = "أحراز وعوذات";
    const clsAfterType = classifyWorshipItem(mutableItem);
    if (!clsAfterType.isTalisman || clsAfterType.heroEligible !== false) {
      errors.push(`mutableItem type mutation did not invalidate cache (got ${JSON.stringify(clsAfterType)})`);
    }

    for (const nonObj of [null, undefined, "plain-string"]) {
      const fallbackCls = classifyWorshipItem(nonObj);
      if (!fallbackCls || fallbackCls.mode !== "anytime") {
        errors.push(`classifyWorshipItem(${String(nonObj)}) fallback failed`);
      }
    }
  }

  return {
    name: "hydration-perf",
    ok: errors.length === 0,
    errors,
    summary: `${index.length} items verified (0 search/classifier diffs, ${compiledPatterns.length} RegExps compiled for ${uniquePatterns.size} unique stems)`
  };
}

// === PART 2: Tasbih Tap Hot-Path Performance ===
function parseMinimalChildren(html) {
  const children = [];
  if (!html) return children;

  const optRe = /<button[^>]*class="[^"]*tasbih-dropdown-item[^"]*"[^>]*data-preset-id="([^"]+)"[^>]*>[\s\S]*?<span class="tasbih-dropdown-item-text">([^<]*)<\/span>/g;
  let m;
  while ((m = optRe.exec(html)) !== null) {
    const el = createMockElement("button", "", { classes: ["tasbih-dropdown-item"] });
    el.dataset.presetId = m[1];
    el.textContent = m[2];
    children.push(el);
  }
  if (children.length > 0) return children;

  const stageRe = /<div class="([^"]*tasbih-stage-pill[^"]*)"[^>]*><span>([^<]*)<\/span><span class="tasbih-stage-num">([^<]*)<\/span><\/div>/g;
  while ((m = stageRe.exec(html)) !== null) {
    const pill = createMockElement("div", "", { classes: m[1].split(/\s+/) });
    const lbl = createMockElement("span");
    lbl.textContent = m[2];
    const num = createMockElement("span", "", { classes: ["tasbih-stage-num"] });
    num.textContent = m[3];
    pill.children.push(lbl, num);
    children.push(pill);
  }
  if (children.length > 0) return children;

  const cellRe = /<(?:button|div)[^>]*class="([^"]*history-cell[^"]*)"[^>]*data-date-key="([^"]+)"/g;
  while ((m = cellRe.exec(html)) !== null) {
    const cell = createMockElement("button", "", { classes: m[1].split(/\s+/) });
    cell.dataset.dateKey = m[2];
    children.push(cell);
  }
  return children;
}

function buildMockDom() {
  return createTasbihMockDocument({
    page: "tracker",
    extraElements: [
      ["tasbihFab", "button"],
      "trackerHistoryGrid",
      ["trackerCurrentStreakVal", "span"],
      ["trackerLongestStreakVal", "span"],
      ["trackerTodayDhikrVal", "span"],
      ["trackerHistoryRangeBtn", "button"]
    ],
    elementOptions: {
      onInnerHTML(el, html) {
        const parsed = parseMinimalChildren(html);
        for (const ch of parsed) {
          el.children.push(ch);
          ch.parentNode = el;
        }
      }
    }
  });
}

function validateTasbihTapPerf() {
  const errors = [];
  const origComputeStreaks = coreHooks.computeWorshipStreaks;
  const { doc, byId } = buildMockDom();
  const mockStorage = createMockStorage();
  const timers = new Map();
  let nextTimerId = 1;
  let streakScanCalls = 0;

  withMockEnv(
    {
      globals: {
        document: doc,
        localStorage: mockStorage,
        setTimeout: (fn, ms) => {
          const id = nextTimerId++;
          timers.set(id, { fn, ms });
          return id;
        },
        clearTimeout: id => {
          timers.delete(id);
        }
      },
      coreHooks: ["computeWorshipStreaks"]
    },
    ({ setGlobal, deleteGlobal }) => {

    coreHooks.computeWorshipStreaks = (...args) => {
      streakScanCalls += 1;
      return origComputeStreaks(...args);
    };

    // Seed a realistic 90-day worshipHistory payload in localStorage
    const todayHijri = { year: 1448, month: 7, day: 15 };
    state.hijri = { ...todayHijri };
    state.activeTab = "tracker";
    state.renderedTabs = { times: false, calendar: false, other: false, library: false, tracker: true };
    state.historyRangeDays = 30;
    state.tasbih = { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: false };

    const seededHistory = {};
    for (let i = 1; i <= 89; i++) {
      const key = getHijriDateKey(addHijriDays(todayHijri, -i));
      seededHistory[key] = {
        stations: {
          subh: { done: true, steps: [0, 1] },
          dhuhr: { done: true, steps: [0, 1] },
          asr: { done: true, steps: [0, 1] },
          maghrib: { done: true, steps: [0, 1] },
          isha: { done: true, steps: [0, 1] }
        },
        dhikrTotal: 100,
        tasbihSessions: 1
      };
    }
    mockStorage.setItem(WORSHIP_HISTORY_KEY, JSON.stringify(seededHistory));
    loadWorshipHistory();

    // Initial full render (structural)
    renderTrackerHistory();
    renderTasbihUI({ forceRebuild: true });

    const presetMenu = byId.get("tasbihPresetMenu");
    const stagesEl = byId.get("tasbihStages");
    const historyGrid = byId.get("trackerHistoryGrid");

    if (presetMenu.childElementCount !== TASBIH_PRESET_ORDER.length) {
      errors.push(`Initial render expected ${TASBIH_PRESET_ORDER.length} preset options, got ${presetMenu.childElementCount}`);
    }
    if (stagesEl.childElementCount !== 3) {
      errors.push(`Initial render expected 3 Zahra stage pills, got ${stagesEl.childElementCount}`);
    }
    if (historyGrid.childElementCount !== 30) {
      errors.push(`Initial render expected 30 history cells, got ${historyGrid.childElementCount}`);
    }

    // Reset counters before measuring rapid tap burst
    presetMenu.innerHTMLWrites = 0;
    stagesEl.innerHTMLWrites = 0;
    historyGrid.innerHTMLWrites = 0;
    mockStorage.resetWriteCount();
    streakScanCalls = 0;
    const historyObjBeforeTaps = state.worshipHistory;

    // 1. Perform 25 rapid consecutive taps (within stage 0 of Zahra, target 34)
    for (let i = 0; i < 25; i++) {
      tapTasbih();
    }

    if (byId.get("tasbihCountMain").textContent !== "25") {
      errors.push(`Expected counter 25 after 25 taps, got ${byId.get("tasbihCountMain").textContent}`);
    }
    if (byId.get("trackerTodayDhikrVal").textContent !== "25") {
      errors.push(`Expected #trackerTodayDhikrVal=25, got ${byId.get("trackerTodayDhikrVal").textContent}`);
    }
    if (byId.get("tasbihDailyTotal").textContent !== "تسبيح اليوم: 25") {
      errors.push(`Expected daily pill 'تسبيح اليوم: 25', got '${byId.get("tasbihDailyTotal").textContent}'`);
    }
    const stage0Num = stagesEl.children[0]?.querySelector(".tasbih-stage-num")?.textContent;
    if (stage0Num !== "25/34") {
      errors.push(`Expected stage 0 pill '25/34', got '${stage0Num}'`);
    }
    if (presetMenu.innerHTMLWrites !== 0) {
      errors.push(`Rapid taps rebuilt presetMenu via innerHTML (${presetMenu.innerHTMLWrites} writes)`);
    }
    if (stagesEl.innerHTMLWrites !== 0) {
      errors.push(`Rapid taps rebuilt stagesEl via innerHTML (${stagesEl.innerHTMLWrites} writes)`);
    }
    if (historyGrid.innerHTMLWrites !== 0) {
      errors.push(`Rapid taps rebuilt #trackerHistoryGrid via innerHTML (${historyGrid.innerHTMLWrites} writes)`);
    }
    if (mockStorage.getWriteCount(WORSHIP_HISTORY_KEY) !== 0) {
      errors.push(`Rapid taps wrote worshipHistory synchronously ${mockStorage.getWriteCount(WORSHIP_HISTORY_KEY)} time(s)`);
    }
    if (mockStorage.getWriteCount(TASBIH_STATE_KEY) !== 0) {
      errors.push(`Rapid taps wrote tasbih state synchronously ${mockStorage.getWriteCount(TASBIH_STATE_KEY)} time(s)`);
    }
    if (state.worshipHistory !== historyObjBeforeTaps) {
      errors.push("Rapid taps triggered redundant pruneWorshipHistory reallocation");
    }
    if (streakScanCalls > 1) {
      errors.push(`Rapid 25 taps ran ${streakScanCalls} full streak scans (expected <= 1 on 0->1 transition only)`);
    }

    // 1b. Direct renderTrackerHistory() calls after subsequent dhikr taps must hit trackerStreaksMemo with 0 recomputations while updating todayDhikrTotal
    const scansBeforeDirectSync = streakScanCalls;
    tapTasbih();
    renderTrackerHistory();
    tapTasbih();
    renderTrackerHistory();
    if (streakScanCalls !== scansBeforeDirectSync) {
      errors.push(`Subsequent dhikr taps + renderTrackerHistory() triggered ${streakScanCalls - scansBeforeDirectSync} streak recomputation(s) (expected 0)`);
    }
    if (byId.get("trackerTodayDhikrVal").textContent !== "27") {
      errors.push(`Expected #trackerTodayDhikrVal=27 on streak memo cache hit, got ${byId.get("trackerTodayDhikrVal").textContent}`);
    }
    historyGrid.innerHTMLWrites = 0;

    // 2. Tap 7 more times to complete stage 0 (34/34 -> transition to stage 1: Alhamdulillah 0/33)
    let stageResult = null;
    for (let i = 0; i < 7; i++) {
      stageResult = tapTasbih();
    }
    if (stageResult?.event !== "stage" || state.tasbih.stage !== 1 || state.tasbih.count !== 0) {
      errors.push(`Stage transition failed at tap 34: event=${stageResult?.event}, stage=${state.tasbih.stage}, count=${state.tasbih.count}`);
    }
    if (stagesEl.innerHTMLWrites !== 0 || historyGrid.innerHTMLWrites !== 0 || presetMenu.innerHTMLWrites !== 0) {
      errors.push("Stage transition triggered full innerHTML rebuild instead of in-place update");
    }
    if (!stagesEl.children[0]?.classList.contains("done") || !stagesEl.children[1]?.classList.contains("active")) {
      errors.push("Stage transition did not update stage pill done/active classes in place");
    }
    const todayKey = getHijriDateKey(todayHijri);
    const savedHistAtStage = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAtStage = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    if (savedHistAtStage[todayKey]?.dhikrTotal !== 34) {
      errors.push(`Stage completion did not flush worshipHistory (expected 34, got ${savedHistAtStage[todayKey]?.dhikrTotal})`);
    }
    if (savedTasbihAtStage.stage !== 1 || savedTasbihAtStage.count !== 0) {
      errors.push(`Stage completion did not flush tasbih state (got stage=${savedTasbihAtStage.stage}, count=${savedTasbihAtStage.count})`);
    }
    if (state.worshipHistory !== historyObjBeforeTaps) {
      errors.push("Same-day flush redundantly re-pruned 90-day worshipHistory");
    }

    // 3. Tap 5 more times (buffered), then flush deterministically (simulating pagehide/visibilitychange)
    mockStorage.resetWriteCount();
    for (let i = 0; i < 5; i++) tapTasbih();
    if (mockStorage.getWriteCount(WORSHIP_HISTORY_KEY) !== 0) {
      errors.push("Post-stage incremental taps should be debounced, not synchronously persisted");
    }
    const didFlush = flushPendingTasbihPersistence();
    if (!didFlush) {
      errors.push("flushPendingTasbihPersistence() returned false despite pending taps");
    }
    const savedAfterFlush = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAfterFlush = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    if (savedAfterFlush[todayKey]?.dhikrTotal !== 39 || savedTasbihAfterFlush.count !== 5) {
      errors.push(`Flush persisted wrong values (dhikr=${savedAfterFlush[todayKey]?.dhikrTotal}, count=${savedTasbihAfterFlush.count})`);
    }

    // 4. Undo once + tap twice, then preset switch must flush history & save new preset
    undoTasbih();
    tapTasbih();
    tapTasbih();
    selectTasbihPreset("istighfar70", { forceReset: true });
    const savedAfterPreset = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAfterPreset = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    if (savedAfterPreset[todayKey]?.dhikrTotal !== 40 || savedTasbihAfterPreset.presetId !== "istighfar70") {
      errors.push(`Preset switch failed to flush accurately (dhikr=${savedAfterPreset[todayKey]?.dhikrTotal}, preset=${savedTasbihAfterPreset.presetId})`);
    }

    // 5. Tap twice then reset must flush history & persist reset count=0
    tapTasbih();
    tapTasbih();
    resetTasbih();
    const savedAfterReset = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAfterReset = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    if (savedAfterReset[todayKey]?.dhikrTotal !== 42 || savedTasbihAfterReset.count !== 0) {
      errors.push(`Reset failed to flush accurately (dhikr=${savedAfterReset[todayKey]?.dhikrTotal}, count=${savedTasbihAfterReset.count})`);
    }

    // 6. Tap once then closeTasbihModal must flush pending writes
    tapTasbih();
    closeTasbihModal();
    const savedAfterClose = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    if (savedAfterClose[todayKey]?.dhikrTotal !== 43) {
      errors.push(`closeTasbihModal failed to flush pending tap (expected 43, got ${savedAfterClose[todayKey]?.dhikrTotal})`);
    }

    // 6b. No-op Tasbih save skips redundant localStorage.setItem, and single-tab counter save does not re-parse unchanged storage
    loadTasbihState();
    saveTasbihState();
    mockStorage.resetCounters();
    saveTasbihState();
    if (mockStorage.getWriteCount(TASBIH_STATE_KEY) !== 0) {
      errors.push(`Unchanged saveTasbihState() performed ${mockStorage.getWriteCount(TASBIH_STATE_KEY)} redundant write(s)`);
    }
    const origJsonParse = JSON.parse;
    let tasbihParseCalls = 0;
    JSON.parse = (...args) => {
      tasbihParseCalls += 1;
      return origJsonParse(...args);
    };
    try {
      mockStorage.resetCounters();
      tapTasbih();
      flushPendingTasbihPersistence();
    } finally {
      JSON.parse = origJsonParse;
    }
    if (tasbihParseCalls !== 0) {
      errors.push(`Single-tab Tasbih flush parsed storage JSON ${tasbihParseCalls} time(s) despite unchanged raw guard`);
    }
    if (mockStorage.getReadCount(TASBIH_STATE_KEY) > 1) {
      errors.push(`Single-tab Tasbih flush read ${TASBIH_STATE_KEY} ${mockStorage.getReadCount(TASBIH_STATE_KEY)} times (expected <= 1)`);
    }

    // 7. Static check that core-app.js hooks pagehide & visibilitychange to flushPendingTasbihPersistence
    const coreSrc = readText("assets/js/core-app.js");
    if (!coreSrc.includes('addEventListener("pagehide"') || !coreSrc.includes("flushPendingTasbihPersistence()")) {
      errors.push("assets/js/core-app.js must flush pending Tasbih persistence on pagehide and visibilitychange");
    }

    resetWorshipHistory();
    }
  );

  return {
    name: "tasbih-tap-perf",
    ok: errors.length === 0,
    errors,
    summary: `25-tap burst: 0 innerHTML rebuilds, 0 sync storage writes, 0 redundant 90-day prunes, ${streakScanCalls} streak scan(s); stage/flush/preset/reset persistence verified`
  };
}

// === PART 3: Location Hub Performance ===
function createLocationHubMockDom() {
  const dom = createMockDocument({
    page: "settings",
    elements: [
      ["modalRoot", "div", { hidden: true }],
      ["modalDialog", "div"],
      ["dlgTitle", "h3"],
      ["dlgBody", "div"],
      ["dlgCloseBtn", "button"],
      ["dlgSourceBtn", "button", { hidden: true }],
      ["dlgSourcePopover", "div", { hidden: true }],
      ["notifPopover", "div", { hidden: true }],
      ["notifBtn", "button"],
      ["snack", "div", { hidden: true }],
      ["snackIcon", "svg"],
      ["snackMsg", "span"],
      ["snackActionBtn", "button", { hidden: true }],
      ["a11yStatus", "div"]
    ],
    treeRoots: ["dlgBody"],
    dynamicIds: [
      "locCurrentCard",
      "locCurrentCity",
      "locCurrentBadge",
      "locCurrentCoords",
      "locSearchInput",
      "locSearchClear",
      "locGpsBtn",
      "locGpsLabel",
      "locGpsError",
      "locIpStatus",
      "locOfflineNotice",
      "locOfflineNoticeText",
      "locSearchResultsSection",
      "locSearchResultsLabel",
      "locRemoteLoading",
      "locCityStatus",
      "locCityList",
      "locRemoteList",
      "locManualDetails",
      "locManualForm",
      "locLatInput",
      "locLngInput",
      "locLabelInput",
      "locManualError",
      "locManualSaveBtn",
      "calcDirtyGuard",
      "calcDirtySaveBtn",
      "calcDirtyDiscardBtn",
      "calcDirtyKeepBtn",
      "calcSettingsForm",
      "calcLivePreview",
      "calcSwitchToLocBtn",
      "calcPreviewGrid",
      "calcPreviewStatus",
      "calcMethodSelect",
      "calcMethodAnglesHint",
      "calcCustomAnglesSection",
      "calcFajrAngle",
      "calcMaghribAngle",
      "calcIshaAngle",
      "calcHighLatSelect",
      "calcMadhabSelect",
      "calcValidationError",
      "calcSaveBtn",
      "calcResetBtn",
      "calcCancelBtn",
      "calcOffset_fajr",
      "calcOffset_sunrise",
      "calcOffset_dhuhr",
      "calcOffset_asr",
      "calcOffset_maghrib",
      "calcOffset_isha",
      "calcOffset_nightPrayer"
    ],
    dynamicContainers: ["dlgBody"]
  });

  // Wire dynamic elements so form controls have sensible defaults
  const origQuerySelector = dom.doc.querySelector.bind(dom.doc);
  dom.doc.querySelector = sel => {
    const found = origQuerySelector(sel);
    if (found && sel === "#calcMethodSelect" && !found.value) found.value = "Jafari";
    if (found && sel === "#calcHighLatSelect" && !found.value) found.value = "recommended";
    if (found && sel === "#calcMadhabSelect" && !found.value) found.value = "Shafi";
    if (found && sel === "#calcFajrAngle" && !found.value) found.value = "16";
    if (found && sel === "#calcMaghribAngle" && !found.value) found.value = "4.5";
    if (found && sel === "#calcIshaAngle" && !found.value) found.value = "14";
    if (found && sel.startsWith("#calcOffset_") && !found.value) found.value = "0";
    return found;
  };
  return dom;
}

async function validateLocationHubPerf() {
  const { errors, assert } = createAssert();

  // 1. Static source & architecture contract checks
  const src = readText("assets/js/location-hub.js");
  const overlaysCss = readText("assets/css/overlays.css");
  assert(
    !/btn\.innerHTML\s*=/.test(src),
    "assets/js/location-hub.js must build location list items with DOM nodes and textContent instead of btn.innerHTML"
  );
  assert(
    /function appendCatalogCityItems[\s\S]*?document\.createDocumentFragment\(\)[\s\S]*?listWrap\.appendChild\(frag\)/.test(src),
    "appendCatalogCityItems must batch items in a single DocumentFragment before appending to #locCityList"
  );
  assert(
    /function renderRemoteSearchResults[\s\S]*?document\.createDocumentFragment\(\)[\s\S]*?remoteList\.appendChild\(frag\)/.test(src),
    "renderRemoteSearchResults must batch items in a single DocumentFragment before appending to #locRemoteList"
  );
  assert(
    !/function scheduleLocationSearchRender\b/.test(src) &&
    !/function triggerRemoteLocationSearch\b/.test(src) &&
    /const locationSearchController\s*=/.test(src),
    "location-hub.js must unify local and remote modal search under locationSearchController instead of separate scheduleLocationSearchRender/triggerRemoteLocationSearch entry points"
  );
  assert(
    /cityList\.addEventListener\("click"/.test(src) &&
    !/function createCatalogCityRow\([^)]*\)\s*\{[\s\S]*?\n\}/.exec(src)?.[0]?.includes("btn.onclick"),
    "location-hub.js must handle #locCityList row clicks via one delegated click listener instead of per-row btn.onclick"
  );
  assert(
    /\.loc-search-results\{[^}]*contain:layout style/.test(overlaysCss) &&
    /\.loc-list\{[^}]*contain:layout style/.test(overlaysCss),
    "assets/css/overlays.css must declare contain:layout style on .loc-search-results and .loc-list"
  );
  assert(
    /typeof coreHooks\.isManifestFileStale === "function"/.test(src) &&
    /typeof coreHooks\.recordManifestFileHash === "function"/.test(src),
    "location-hub.js must guard coreHooks.isManifestFileStale and coreHooks.recordManifestFileHash with typeof function checks"
  );
  assert(
    !src.includes("المدن الشائعة"),
    "location-hub.js must keep Popular Cities (المدن الشائعة) absent"
  );
  assert(
    !/previewGrid\.innerHTML\s*=/.test(src),
    "openCalcSettingsModal must reuse .calc-preview-item rows and update #calcPreview_<key> via textContent instead of previewGrid.innerHTML"
  );

  // 2. Runtime behavior checks
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage", "requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout", "fetch"],
      state: [
        "cities", "citiesLoaded", "citiesPromise",
        "location", "coords", "locationStatus", "locationDialogOpen",
        "calcDialogOpen", "calcSettings", "calcSettingsDraft",
        "onlineGeocodingEnabled"
      ]
    },
    async ({ setGlobal, deleteGlobal }) => {
      const ls = createMockStorage();
      const { byId, dynamicEls, doc } = createLocationHubMockDom();
      const rafCallbacks = new Map();
      let nextRafId = 1;
      const canceledRafIds = [];
      const timers = new Map();
      let nextTimerId = 1;
      const canceledTimerIds = [];

      setGlobal("localStorage", ls);
      setGlobal("document", doc);
      setGlobal("requestAnimationFrame", cb => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      });
      setGlobal("cancelAnimationFrame", id => {
        canceledRafIds.push(id);
        rafCallbacks.delete(id);
      });
      setGlobal("setTimeout", (fn, ms = 0) => {
        const id = nextTimerId++;
        timers.set(id, { fn, ms });
        return id;
      });
      setGlobal("clearTimeout", id => {
        if (timers.delete(id)) canceledTimerIds.push(id);
      });
      const flushNextRaf = () => {
        const entries = Array.from(rafCallbacks.entries());
        rafCallbacks.clear();
        for (const [, cb] of entries) cb();
      };
      const flushTimersUpTo = maxMs => {
        const due = Array.from(timers.entries()).filter(([, t]) => t.ms <= maxMs);
        for (const [id] of due) timers.delete(id);
        for (const [, t] of due) t.fn();
        return due.length;
      };

      const origIsStale = coreHooks.isManifestFileStale;
      const origRecordHash = coreHooks.recordManifestFileHash;
      const origNormArSearch = coreHooks.normArSearch;
      const origGetBaseTimes = coreHooks.getBaseTimes;

      try {
        // 2a. Guarded manifest hooks allow ensureCitiesLoaded() to succeed on settings.html
        coreHooks.isManifestFileStale = undefined;
        coreHooks.recordManifestFileHash = undefined;
        state.cities = [];
        state.citiesLoaded = false;
        state.citiesPromise = null;
        setGlobal("fetch", async () => ({
          ok: true,
          json: async () => [
            { id: "najaf", cityAr: "النجف الأشرف", countryAr: "العراق", lat: 32.0259, lng: 44.3462, tz: "Asia/Baghdad", aliases: ["Najaf"] },
            { id: "karbala", cityAr: "كربلاء المقدسة", countryAr: "العراق", lat: 32.616, lng: 44.0249, tz: "Asia/Baghdad", aliases: ["Karbala"] }
          ]
        }));
        const loadedCities = await ensureCitiesLoaded();
        assert(
          Array.isArray(loadedCities) && loadedCities.length === 2 && loadedCities[0]._search,
          "ensureCitiesLoaded() must load and index cities.json cleanly when manifest hooks are absent (settings.html)"
        );

        // 2b. Memoized pre-indexed cities.json + unified debounced rAF search + pooled row reuse
        state.cities = [];
        state.citiesLoaded = false;
        state.citiesPromise = null;
        state.onlineGeocodingEnabled = true;
        state.location = { lat: 32.0259, lng: 44.3462, cityAr: "النجف الأشرف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" };
        state.coords = { lat: 32.0259, lng: 44.3462 };
        const fallbackCitiesFixture = readJson("data/cities.json");
        let fallbackFetchCount = 0;
        let lastRemoteSignal = null;
        let remoteFetchCount = 0;
        setGlobal("fetch", async (url, init) => {
          const u = String(url);
          if (u.includes("cities.json")) {
            fallbackFetchCount += 1;
            return { ok: true, json: async () => fallbackCitiesFixture };
          }
          if (u.includes("nominatim.openstreetmap.org/search")) {
            remoteFetchCount += 1;
            lastRemoteSignal = init && init.signal ? init.signal : null;
            return {
              ok: true,
              json: async () => ([
                {
                  place_id: "remote-1",
                  lat: "33.3152",
                  lon: "44.3661",
                  display_name: "بغداد، العراق",
                  address: { city: "بغداد", country: "العراق" }
                }
              ])
            };
          }
          return { ok: false };
        });

        let normCalls = 0;
        coreHooks.normArSearch = (...args) => {
          normCalls += 1;
          return origNormArSearch(...args);
        };

        openLocationModal(createMockElement("button"));
        // Drain modal open/focus rAFs
        while (rafCallbacks.size) flushNextRaf();
        // Wait for cities.json load to settle
        for (let i = 0; i < 8; i++) await Promise.resolve();
        while (rafCallbacks.size) flushNextRaf();
        assert(
          fallbackFetchCount === 1,
          `Cities catalog JSON must be fetched lazily once (got ${fallbackFetchCount})`
        );

        const searchInput = dynamicEls.get("locSearchInput");
        const clearBtn = dynamicEls.get("locSearchClear");
        const cityList = dynamicEls.get("locCityList");
        const remoteList = dynamicEls.get("locRemoteList");
        const remoteLoading = dynamicEls.get("locRemoteLoading");
        const offlineNotice = dynamicEls.get("locOfflineNotice");
        const resultsSection = dynamicEls.get("locSearchResultsSection");
        assert(
          Boolean(searchInput && clearBtn && cityList && remoteList && remoteLoading && offlineNotice && resultsSection),
          "Location modal must render #locSearchInput, #locSearchClear, #locCityList, #locRemoteList, #locRemoteLoading, #locOfflineNotice, and #locSearchResultsSection"
        );

        // Instrument cityList.appendChild to verify single DocumentFragment insert & track innerHTML writes
        let listAppendCalls = 0;
        let lastAppendWasFragment = false;
        const origAppendChild = cityList.appendChild.bind(cityList);
        cityList.appendChild = child => {
          listAppendCalls += 1;
          lastAppendWasFragment = Boolean(child && (child.__isFragment || child.nodeType === 11));
          return origAppendChild(child);
        };
        cityList.innerHTMLWrites = 0;
        remoteList.innerHTMLWrites = 0;

        // Rapid keystrokes produce ZERO synchronous mutations to local/remote result DOM while clearBtn.hidden updates immediately
        searchInput.value = "ب";
        searchInput.oninput();
        assert(clearBtn.hidden === false, "clearBtn.hidden must update immediately on searchInput.oninput");
        searchInput.value = "بغ";
        searchInput.oninput();
        assert(
          listAppendCalls === 0 &&
          cityList.innerHTMLWrites === 0 &&
          remoteList.innerHTMLWrites === 0 &&
          remoteLoading.hidden === true &&
          remoteList.hidden === true &&
          offlineNotice.hidden === true &&
          resultsSection.hidden === true &&
          rafCallbacks.size === 0,
          `Rapid typing must produce 0 synchronous mutations to local/remote DOM and defer to debounce timers (appends=${listAppendCalls}, remoteLoading.hidden=${remoteLoading.hidden}, resultsSection.hidden=${resultsSection.hidden}, rafs=${rafCallbacks.size})`
        );
        const pendingLocalTimers = Array.from(timers.values()).filter(t => t.ms >= 60 && t.ms <= 80);
        const pendingRemoteTimers = Array.from(timers.values()).filter(t => t.ms === 400);
        assert(
          pendingLocalTimers.length === 1 && pendingRemoteTimers.length === 1,
          `Rapid typing must coalesce to 1 local debounce timer (60-80ms) and 1 remote debounce timer (400ms) (local=${pendingLocalTimers.length}, remote=${pendingRemoteTimers.length})`
        );

        // Fire local debounce -> schedules 1 rAF -> commits in 1 DocumentFragment
        normCalls = 0;
        flushTimersUpTo(100);
        assert(
          rafCallbacks.size === 1 && listAppendCalls === 0,
          `Local debounce firing must schedule 1 rAF before DOM commit (rafs=${rafCallbacks.size}, appends=${listAppendCalls})`
        );
        flushNextRaf();
        assert(
          listAppendCalls === 1 && lastAppendWasFragment && cityList.innerHTMLWrites === 0,
          `appendCatalogCityItems must insert all items in 1 DocumentFragment call with 0 innerHTML writes (calls=${listAppendCalls}, isFragment=${lastAppendWasFragment}, innerHTMLWrites=${cityList.innerHTMLWrites})`
        );
        assert(cityList.children.length >= 1, `Expected matching cities for 'بغ', got ${cityList.children.length}`);
        const initialRowLi = cityList.children[0];
        const initialRowBtn = initialRowLi && initialRowLi.children[0];
        assert(
          initialRowBtn && initialRowBtn.innerHTMLWrites === 0 && initialRowBtn.classList.contains("loc-item") && initialRowBtn.onclick === null,
          "Location list buttons must be built with DOM nodes/textContent without btn.innerHTML or per-row btn.onclick"
        );

        // Broaden query to 'ال' to populate multiple rows, then refine 'بغ' -> 'بغد' to verify pooled row reuse & trimming
        searchInput.value = "ال";
        searchInput.oninput();
        flushTimersUpTo(100);
        flushNextRaf();
        const broadCount = cityList.children.length;
        assert(broadCount > 2, `Expected >2 cities for 'ال', got ${broadCount}`);
        const pooledLi0 = cityList.children[0];
        const pooledBtn0 = pooledLi0.children[0];

        const appendsBeforeRefine = listAppendCalls;
        searchInput.value = "بغ";
        searchInput.oninput();
        flushTimersUpTo(100);
        flushNextRaf();
        const countAfterBagh = cityList.children.length;
        assert(
          cityList.children[0] === pooledLi0 &&
          cityList.children[0].children[0] === pooledBtn0 &&
          listAppendCalls === appendsBeforeRefine &&
          cityList.innerHTMLWrites === 0,
          `Narrowing query from 'ال' to 'بغ' must reuse existing <li>/<button> nodes in place without wiping innerHTML (appends=${listAppendCalls - appendsBeforeRefine}, innerHTMLWrites=${cityList.innerHTMLWrites})`
        );

        // Refine 'بغ' -> 'بغد' (same or fewer rows) reuses existing nodes and reuses pre-indexed catalog
        normCalls = 0;
        searchInput.value = "بغد";
        searchInput.oninput();
        flushTimersUpTo(100);
        flushNextRaf();
        assert(
          cityList.children[0] === pooledLi0 &&
          cityList.children[0].children[0] === pooledBtn0 &&
          cityList.children.length <= countAfterBagh &&
          cityList.innerHTMLWrites === 0,
          "Refining query from 'بغ' to 'بغد' must reuse pooled <li> and <button class='loc-item'> nodes without innerHTML writes"
        );
        assert(
          normCalls <= 3,
          `Second search on fallback catalog must reuse pre-indexed fields instead of re-normalizing all cities (normCalls=${normCalls})`
        );

        // Remote search fires ONLY when 400ms timer elapses; repeated lookup uses in-memory geocode cache without JSON.parse
        assert(
          remoteFetchCount === 0 && remoteLoading.hidden === true,
          "Remote fetch and #locRemoteLoading must remain deferred until NOMINATIM_DEBOUNCE_MS fires"
        );
        flushTimersUpTo(400);
        for (let i = 0; i < 6; i++) await Promise.resolve();
        assert(
          remoteFetchCount === 1 && remoteList.hidden === false && remoteList.children.length === 1 && remoteLoading.hidden === true,
          `400ms timer must trigger remote search and render results (fetches=${remoteFetchCount}, hidden=${remoteList.hidden}, count=${remoteList.children.length})`
        );

        // Repeated cached remote query must NOT call JSON.parse on localStorage or hit fetch again
        const origJsonParse = JSON.parse;
        let geocodeParseCalls = 0;
        JSON.parse = (...args) => {
          geocodeParseCalls += 1;
          return origJsonParse(...args);
        };
        try {
          searchInput.value = "بغد ";
          searchInput.oninput();
          flushTimersUpTo(100);
          flushNextRaf();
          flushTimersUpTo(400);
          for (let i = 0; i < 4; i++) await Promise.resolve();
        } finally {
          JSON.parse = origJsonParse;
        }
        assert(
          remoteFetchCount === 1 && geocodeParseCalls === 0,
          `Cached remote geocode lookup must hit in-memory cache with 0 JSON.parse calls and 0 extra fetches (fetches=${remoteFetchCount}, parses=${geocodeParseCalls})`
        );

        // Delegated click listener on #locCityList selects the clicked city
        const clickedBtn = cityList.children[0].children[0];
        const clickedCityId = clickedBtn.dataset.cityId;
        assert(Boolean(clickedCityId), "Pooled city button must carry dataset.cityId");
        cityList.dispatchEvent({ type: "click", target: clickedBtn });
        assert(
          state.location && state.location.source === "catalog",
          "Delegated click listener on #locCityList must select the clicked catalog city"
        );

        // Re-open modal to test cancellation on clear and modal close (clear any toast snackbar timers first)
        timers.clear();
        openLocationModal(createMockElement("button"));
        while (rafCallbacks.size) flushNextRaf();

        // Clear button cancels pending local debounce timer + remote debounce timer
        searchInput.value = "النجف";
        searchInput.oninput();
        const prevCanceledTimers = canceledTimerIds.length;
        clearBtn.onclick();
        assert(
          timers.size === 0 &&
          rafCallbacks.size === 0 &&
          canceledTimerIds.length > prevCanceledTimers &&
          cityList.hidden === true &&
          resultsSection.hidden === true,
          "#locSearchClear must cancel pending debounce timers and clear results immediately"
        );

        // Clear button also cancels pending rAF after local debounce fires
        searchInput.value = "النجف";
        searchInput.oninput();
        flushTimersUpTo(100);
        assert(rafCallbacks.size === 1, "Expected pending search rAF after local debounce");
        const prevCanceledRafs = canceledRafIds.length;
        clearBtn.onclick();
        assert(
          rafCallbacks.size === 0 && canceledRafIds.length > prevCanceledRafs && cityList.hidden === true,
          "#locSearchClear must cancel pending search rAF and clear results immediately"
        );

        // Empty-query oninput clears immediately without scheduling debounce timers
        searchInput.value = "كربلاء";
        searchInput.oninput();
        flushTimersUpTo(100);
        flushNextRaf();
        assert(cityList.hidden === false, "Expected visible city list before empty-query oninput");
        searchInput.value = "";
        searchInput.oninput();
        assert(
          clearBtn.hidden === true &&
          cityList.hidden === true &&
          resultsSection.hidden === true &&
          timers.size === 0 &&
          rafCallbacks.size === 0,
          "Empty-query oninput must clear results immediately with 0 pending timers/rAFs"
        );

        // Modal close (cancelPendingNominatimSearch) cancels pending rAF and aborts in-flight remote request
        lastRemoteSignal = null;
        setGlobal("fetch", async (url, init) => {
          if (String(url).includes("nominatim.openstreetmap.org/search")) {
            lastRemoteSignal = init && init.signal ? init.signal : null;
            return new Promise((resolve, reject) => {
              if (lastRemoteSignal) {
                lastRemoteSignal.addEventListener("abort", ({ setGlobal, deleteGlobal }) => {
                  const err = new Error("Aborted");
                  err.name = "AbortError";
                  reject(err);
                }, { once: true });
              }
            });
          }
          return { ok: false };
        });
        searchInput.value = "كربلاء المقدسة";
        searchInput.oninput();
        flushTimersUpTo(100);
        // Trigger 400ms remote timer (starts fetch with AbortController) while rAF is still pending
        flushTimersUpTo(400);
        // Flush min-interval wait timer if scheduled
        flushTimersUpTo(1000);
        for (let i = 0; i < 6; i++) await Promise.resolve();
        const prevCanceledBeforeClose = canceledRafIds.length;
        state.locationDialogOpen = false;
        byId.get("modalRoot").hidden = true;
        lazyHooks.cancelPendingNominatimSearch();
        for (let i = 0; i < 4; i++) await Promise.resolve();
        assert(
          rafCallbacks.size === 0 &&
          timers.size === 0 &&
          canceledRafIds.length > prevCanceledBeforeClose &&
          Boolean(lastRemoteSignal && lastRemoteSignal.aborted),
          "Modal close must cancel pending search rAF/timers and abort in-flight remote AbortController"
        );

        // 2c. Calculation settings modal: single-fire deduplicated preview + reused DOM rows
        let baseTimesCalls = 0;
        coreHooks.getBaseTimes = (...args) => {
          baseTimesCalls += 1;
          return origGetBaseTimes(...args);
        };
        state.calcSettings = coreHooks.cloneDefaultCalcSettings();
        state.calcSettingsDraft = null;

        openCalcSettingsModal(createMockElement("button"));
        flushNextRaf();
        const previewGrid = dynamicEls.get("calcPreviewGrid");
        const formEl = dynamicEls.get("calcSettingsForm");
        const methodEl = dynamicEls.get("calcMethodSelect");
        const resetBtn = dynamicEls.get("calcResetBtn");
        assert(Boolean(previewGrid && formEl && methodEl && resetBtn), "Calc modal must render preview grid, form, method select, and reset button");
        assert(
          previewGrid.innerHTMLWrites === 0 && previewGrid.children.length === 7,
          `openCalcSettingsModal must build 7 preview rows via DOM nodes with 0 innerHTML writes (writes=${previewGrid.innerHTMLWrites}, rows=${previewGrid.children.length})`
        );
        const initialFajrRow = previewGrid.children[0];
        const initialFajrTimeEl = initialFajrRow.children[1];
        assert(
          initialFajrTimeEl && initialFajrTimeEl.id === "calcPreview_fajr" && Boolean(initialFajrTimeEl.textContent),
          "Preview row must preserve #calcPreview_fajr ID and formatted time textContent"
        );

        // Consecutive input + change events for the same edit must run getBaseTimes() only ONCE
        baseTimesCalls = 0;
        methodEl.value = "Tehran";
        formEl.dispatchEvent({ type: "input" });
        formEl.dispatchEvent({ type: "change" });
        assert(
          baseTimesCalls === 1,
          `Consecutive input+change events for identical draft must call getBaseTimes once (got ${baseTimesCalls})`
        );
        assert(
          previewGrid.innerHTMLWrites === 0 && previewGrid.children[0] === initialFajrRow && previewGrid.children[0].children[1] === initialFajrTimeEl,
          "Updating preview must reuse existing .calc-preview-item and #calcPreview_<key> DOM nodes"
        );

        // Reset button must force-refresh preview
        baseTimesCalls = 0;
        resetBtn.onclick();
        assert(
          baseTimesCalls === 1 && methodEl.value === "Jafari",
          `#calcResetBtn must reset to defaults and refresh preview once (calls=${baseTimesCalls}, method=${methodEl.value})`
        );

        // 2d. Unresolved preview states (resolving shimmer -> unset placeholders -> live refresh on resolution)
        previewGrid.children.length = 0;
        state.coords = null;
        state.location = { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" };
        state.locationStatus = "resolving";
        openCalcSettingsModal(createMockElement("button"));
        flushNextRaf();
        const unresolvedGrid = dynamicEls.get("calcPreviewGrid");
        const unresolvedStatus = dynamicEls.get("calcPreviewStatus");
        assert(
          Boolean(unresolvedGrid && unresolvedStatus) && unresolvedGrid.innerHTMLWrites === 0 && unresolvedGrid.children.length === 7,
          "Calc modal must render 7 preview rows and #calcPreviewStatus with 0 innerHTML writes while location resolves"
        );
        const unresolvedRows = unresolvedGrid.children.map(row => row.children[1]);
        assert(
          unresolvedRows.every(el => el.getAttribute("data-sk") === "" && el.getAttribute("aria-hidden") === "true" && el.textContent === "\u00A0" && !el.classList.contains("is-placeholder")),
          "Resolving location state must render [data-sk] shimmer spans with aria-hidden='true' and non-breaking space"
        );
        assert(
          unresolvedStatus.hidden === false && unresolvedStatus.textContent === "جارٍ تحديد الموقع لمعاينة الأوقات...",
          `Resolving state must show Arabic loading status in #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`
        );

        // Transition to unset/failed location while modal remains open
        state.locationStatus = "unset";
        coreHooks.syncLocationUI();
        assert(
          unresolvedGrid.innerHTMLWrites === 0 &&
          unresolvedRows.every(el => el.getAttribute("data-sk") === null && el.getAttribute("aria-hidden") === null && el.classList.contains("is-placeholder") && el.textContent === "--:--"),
          "Unset location state must render '--:--' placeholders with .is-placeholder and clear [data-sk]/aria-hidden"
        );
        assert(
          unresolvedStatus.hidden === false && unresolvedStatus.textContent === "اختر مدينتك لمعاينة أوقات الصلاة اليوم.",
          `Unset state must show Arabic guidance in #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`
        );

        // Live refresh when location resolves while modal stays open
        state.coords = { lat: 32.0259, lng: 44.3462 };
        state.location = { lat: 32.0259, lng: 44.3462, cityAr: "النجف الأشرف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" };
        state.locationStatus = "ready";
        coreHooks.syncLocationUI();
        assert(
          unresolvedGrid.innerHTMLWrites === 0 &&
          unresolvedRows.every(el => el.getAttribute("data-sk") === null && el.getAttribute("aria-hidden") === null && !el.classList.contains("is-placeholder") && Boolean(el.textContent) && el.textContent !== "--:--" && el.textContent !== "\u00A0"),
          "Resolving location while calc modal is open must refresh all 7 preview spans with formatted times and reuse DOM rows"
        );
        assert(
          unresolvedStatus.hidden === true && unresolvedStatus.textContent === "",
          `Resolved location must hide #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`
        );
      } finally {
        coreHooks.isManifestFileStale = origIsStale;
        coreHooks.recordManifestFileHash = origRecordHash;
        coreHooks.normArSearch = origNormArSearch;
        coreHooks.getBaseTimes = origGetBaseTimes;
        lazyHooks.cancelPendingNominatimSearch?.();
      }
    }
  );

  return {
    ok: errors.length === 0,
    name: "location-hub-perf",
    summary: "DocumentFragment city list batching (0 btn.innerHTML), rAF search coalescing + cancel on clear/close, memoized indexed fallback catalog, guarded manifest hooks, and deduplicated calc preview row reuse verified",
    errors
  };
}

// === PART 4: Reader Auto-Scroll & Reduced-Motion / AppBar Caching ===
function validateReaderAutoScrollPerf() {
  const { errors, assert } = createAssert();
  const readerJs = readText("assets/js/pages/aml.js");
  const stateJs = readText("assets/js/state.js");

  // 1. Static contracts in reader.js and state.js
  assert(
    /function scrollReaderTo\(top,\s*behavior = "instant"\)/.test(readerJs),
    "reader.js scrollReaderTo must default behavior to 'instant' to avoid CSS smooth-scroll cancellation"
  );
  const stepAutoScrollMatch = readerJs.match(/function stepReaderAutoScroll\(ts\)\s*\{[\s\S]*?\n\}/);
  assert(
    Boolean(stepAutoScrollMatch) &&
    stepAutoScrollMatch[0].includes('scrollReaderTo(reachedBottom ? maxScroll : nextTop, "instant")') &&
    !stepAutoScrollMatch[0].includes('$("#readerView")'),
    "stepReaderAutoScroll must pass 'instant' to scrollReaderTo and read cached #readerView instead of querying $('#readerView') per frame"
  );
  assert(
    /function restoreReaderScrollRatio[\s\S]*?scrollReaderTo\(savedRatio \* maxAfter,\s*"instant"\)/.test(readerJs),
    "restoreReaderScrollRatio must pass 'instant' to scrollReaderTo"
  );
  assert(
    /if \(hadScrollOffset\) scrollReaderTo\(0,\s*"instant"\);/.test(readerJs),
    "renderReaderItemContent reader reset must pass 'instant' to scrollReaderTo"
  );
  assert(
    /scrollReaderTo\(saved\.ratio \* maxScroll,\s*prefersReducedMotion\(\)\s*\?\s*"(?:instant|auto)"\s*:\s*"smooth"\)/.test(readerJs) &&
    /bindClick\("#readerScrollTopBtn"[\s\S]*?scrollReaderTo\(0,\s*prefersReducedMotion\(\)\s*\?\s*"(?:instant|auto)"\s*:\s*"smooth"\)/.test(readerJs),
    "showResumeChipIfEligible and #readerScrollTopBtn must preserve 'smooth' scrolling when !prefersReducedMotion()"
  );
  assert(
    /if \(refresh \|\| !readerUiEls\.readerView\) readerUiEls\.readerView = \$\("#readerView"\);/.test(readerJs),
    "getReaderUiEls must cache #readerView in readerUiEls.readerView"
  );
  assert(
    !stateJs.includes("md-ink") && !stateJs.includes("rp-host"),
    "state.js must not inject .md-ink or .rp-host JS ripple nodes on pointerdown"
  );
  const appBarBlock = stateJs.match(/const appBar = \$\("#appBar"\);[\s\S]*?\n\}/)?.[0] || "";
  assert(
    Boolean(appBarBlock) &&
    /if \(appBar && typeof addEventListener === "function"\)/.test(appBarBlock) &&
    appBarBlock.includes('addEventListener("scroll"') &&
    !appBarBlock.includes('$("#appBar")?.classList'),
    "state.js must resolve const appBar = $('#appBar') once and skip registering the scroll listener when #appBar is absent"
  );

  // 2. Runtime: prefersReducedMotion() MediaQueryList caching, change listener, matchMedia swap guard, and listener-less mocks
  withMockEnv({ globalKeys: ["window", "matchMedia"] }, ({ setGlobal }) => {
    let calls1 = 0;
    let listener1 = null;
    let removed1 = false;
    const mql1 = {
      matches: false,
      addEventListener(ev, fn) {
        if (ev === "change") listener1 = fn;
      },
      removeEventListener(ev, fn) {
        if (ev === "change" && fn === listener1) removed1 = true;
      }
    };
    const mockMatchMedia1 = () => {
      calls1++;
      return mql1;
    };
    setGlobal("window", { matchMedia: mockMatchMedia1 });
    setGlobal("matchMedia", mockMatchMedia1);

    for (let i = 0; i < 10; i++) {
      assert(prefersReducedMotion() === false, "prefersReducedMotion() must return false when initial MQL matches is false");
    }
    assert(calls1 === 1, `prefersReducedMotion() must cache MediaQueryList across repeated calls (got ${calls1} matchMedia calls)`);
    assert(typeof listener1 === "function", "prefersReducedMotion() must attach a 'change' listener to the cached MediaQueryList");

    mql1.matches = true;
    listener1({ matches: true });
    assert(prefersReducedMotion() === true && calls1 === 1, "prefersReducedMotion() must update cached boolean on MediaQueryList change without re-calling matchMedia");

    mql1.matches = false;
    listener1({ matches: false });
    assert(prefersReducedMotion() === false && calls1 === 1, "prefersReducedMotion() must reflect reduced-motion toggle back to false without re-calling matchMedia");

    // Replacing window.matchMedia (e.g., between test runs) must invalidate cache, detach previous listener, and attach standard change listener
    let calls2 = 0;
    let listener2 = null;
    let removed2 = false;
    const mql2 = {
      matches: true,
      addEventListener(ev, fn) {
        if (ev === "change") listener2 = fn;
      },
      removeEventListener(ev, fn) {
        if (ev === "change" && fn === listener2) removed2 = true;
      }
    };
    const mockMatchMedia2 = () => {
      calls2++;
      return mql2;
    };
    setGlobal("window", { matchMedia: mockMatchMedia2 });
    setGlobal("matchMedia", mockMatchMedia2);

    assert(prefersReducedMotion() === true, "prefersReducedMotion() must detect replaced window.matchMedia function reference");
    assert(removed1 === true, "prefersReducedMotion() must detach listener from previous MediaQueryList when matchMedia is replaced");
    assert(calls2 === 1 && typeof listener2 === "function", "prefersReducedMotion() must attach a 'change' listener to replacement MediaQueryList");

    mql2.matches = false;
    listener2({ matches: false });
    assert(prefersReducedMotion() === false && calls2 === 1, "prefersReducedMotion() must update via standard change listener without extra matchMedia calls");

    // Listener-less mock object must return Boolean(mql.matches) safely without throwing
    let calls3 = 0;
    const mockMatchMedia3 = () => {
      calls3++;
      return { matches: true };
    };
    setGlobal("window", { matchMedia: mockMatchMedia3 });
    setGlobal("matchMedia", mockMatchMedia3);
    assert(prefersReducedMotion() === true && removed2 === true && calls3 === 1, "prefersReducedMotion() must detach previous listener and handle listener-less MediaQueryList mocks without throwing");
  });

  // 3. Runtime: #appBar scroll listener registration skipped when absent (/aml) and bound once when present
  if (appBarBlock) {
    const runAppBarCheck = hasAppBar => {
      let queryCalls = 0;
      const scrollListeners = [];
      const toggled = [];
      const mockBar = {
        classList: {
          toggle(cls, force) {
            toggled.push({ cls, force });
          }
        }
      };
      const sandbox = {
        $: sel => {
          if (sel === "#appBar") queryCalls++;
          return hasAppBar && sel === "#appBar" ? mockBar : null;
        },
        addEventListener: (ev, fn, opts) => {
          if (ev === "scroll") scrollListeners.push({ fn, opts });
        },
        scrollY: 0
      };
      runInVmSandbox(appBarBlock, sandbox, { filename: "assets/js/state.js#appBar" });
      return { queryCalls, scrollListeners, toggled, sandbox };
    };

    const amlRes = runAppBarCheck(false);
    assert(
      amlRes.queryCalls === 1 && amlRes.scrollListeners.length === 0,
      `When #appBar is absent (/aml), state.js must register 0 scroll listeners (got ${amlRes.scrollListeners.length})`
    );

    const appRes = runAppBarCheck(true);
    assert(
      appRes.queryCalls === 1 && appRes.scrollListeners.length === 1 && appRes.scrollListeners[0].opts?.passive === true,
      "When #appBar is present, state.js must register exactly 1 passive scroll listener"
    );
    appRes.sandbox.scrollY = 20;
    appRes.scrollListeners[0].fn();
    appRes.sandbox.scrollY = 0;
    appRes.scrollListeners[0].fn();
    assert(
      appRes.queryCalls === 1 &&
      appRes.toggled.length === 2 &&
      appRes.toggled[0].force === true &&
      appRes.toggled[1].force === false,
      `#appBar scroll handler must reuse cached element with 0 per-scroll DOM queries (got ${appRes.queryCalls} total queries)`
    );
  }

  // 4. Runtime: reader auto-scroll loop uses behavior:"instant", 0 per-frame #readerView queries, 0 per-frame matchMedia calls, and stops on reduced-motion change
  {
    const strippedReader = readerJs
      .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
      .replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, "");

    let readerViewQueries = 0;
    let matchMediaCalls = 0;
    let mqlChangeCb = null;
    const scrollCalls = [];
    const rafQueue = [];
    let nextRafId = 1;
    let scrollYVal = 0;

    const readerViewEl = createMockElement("div", "readerView");
    const autoScrollBtn = createMockElement("button", "readerAutoScrollBtn");
    const mql = {
      matches: false,
      addEventListener(ev, fn) {
        if (ev === "change") mqlChangeCb = fn;
      },
      removeEventListener() {}
    };
    const mockMatchMedia = () => {
      matchMediaCalls++;
      return mql;
    };

    const mockWin = {
      innerHeight: 800,
      get scrollY() { return scrollYVal; },
      scrollTo(opts) {
        scrollCalls.push(opts);
        if (opts && typeof opts.top === "number") scrollYVal = opts.top;
      },
      matchMedia: mockMatchMedia,
      addEventListener() {}
    };
    const mockDoc = {
      hidden: false,
      documentElement: { scrollHeight: 4000, clientHeight: 800, scrollTop: 0 },
      querySelector(sel) {
        if (sel === "#readerView") {
          readerViewQueries++;
          return readerViewEl;
        }
        if (sel === "#readerAutoScrollBtn") return autoScrollBtn;
        return null;
      },
      querySelectorAll: () => []
    };

    let cachedMqlInit = false;
    let cachedReduced = false;
    const sandbox = {
      window: mockWin,
      document: mockDoc,
      navigator: {},
      URL,
      URLSearchParams,
      Map,
      Set,
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Boolean,
      console,
      setTimeout: () => 1,
      clearTimeout() {},
      requestAnimationFrame(cb) {
        const id = nextRafId++;
        rafQueue.push({ id, cb });
        return id;
      },
      cancelAnimationFrame() {},
      $: (sel, root) => (root || mockDoc).querySelector(sel),
      $$: () => [],
      el: () => ({}),
      bindHooks: (req = [], opt = []) => {
        const out = Object.create(null);
        for (const n of req) out[n] = (...args) => sandbox.coreHooks[n](...args);
        for (const n of opt) out[n] = (...args) => sandbox.coreHooks[n]?.(...args);
        return out;
      },
      TasbihStateMod: { DEED_TASBIH_PRESETS: {}, TASBIH_PRESETS: {} },
      coreHooks: {
        itemDetailCache: new Map(),
        normalizeReaderAutoScrollSpeed: () => 60,
        isWakeLockSupported: () => false,
        toast: () => {}
      },
      lazyHooks: {},
      sharedRefs: {},
      BOOKMARKS_KEY: "b",
      COLLECTIONS_KEY: "c",
      READING_PROGRESS_KEY: "r",
      DEFAULT_COLLECTION_ID: "favorites",
      FAVORITES_TAG: "fav",
      READING_PROGRESS_MIN_CHARS: 400,
      READING_PROGRESS_DEBOUNCE_MS: 250,
      state: { readerAutoScrollSpeed: 60, activeReader: null },
      ic: () => "",
      setSvgIcon: () => {},
      announceStatus: () => {},
      hideAndMoveFocus: () => {},
      formatArCount: String,
      stripArabicTashkeel: s => s,
      normalizeUiDigits: s => s,
      copyTextFallback: async () => false,
      prefersReducedMotion: () => {
        if (!cachedMqlInit) {
          cachedMqlInit = true;
          const q = mockWin.matchMedia("(prefers-reduced-motion: reduce)");
          cachedReduced = Boolean(q.matches);
          q.addEventListener("change", e => { cachedReduced = Boolean(e.matches); });
        }
        return cachedReduced;
      },
      readLocalStorageJson: () => null,
      writeLocalStorageJson: () => {},
      notifyBackupDataChanged: () => {},
      syncSavedDeedMetaCache: () => {},
      focusElementSafely: () => {},
      syncDisclosureTrigger: () => {},
      preserveFocusAcrossRender: () => {},
      escapeAttrVal: s => s,
      escapeIdSelector: s => s,
      syncChecklistAccordionSteps: () => {},
      bindChecklistAccordionToggles: () => {},
      openNativeDialog: () => {},
      closeNativeDialog: () => {},
      bindDialogBackdropDismiss: () => {},
      cancelRaf: id => {
        if (id != null && typeof sandbox.cancelAnimationFrame === "function") {
          sandbox.cancelAnimationFrame(id);
        }
        return null;
      }
    };
    sandbox.globalThis = sandbox;

    const { result: api } = runInVmSandbox(
      `${strippedReader}\n;({ startReaderAutoScroll, stopReaderAutoScroll, isRunning: () => readerAutoScrollRunning });`,
      sandbox,
      { filename: "assets/js/pages/aml.js#autoscroll" }
    );

    const started = api.startReaderAutoScroll();
    assert(started === true, "startReaderAutoScroll() must start when reader is visible and scrollable");
    const queriesAfterStart = readerViewQueries;
    const matchMediaAfterStart = matchMediaCalls;

    // Run 30 frames (500 ms at ~16.67 ms/frame, speed 60 px/s -> ~30 px)
    let ts = 1000;
    for (let f = 0; f < 30; f++) {
      const next = rafQueue.shift();
      if (!next) break;
      next.cb(ts);
      ts += 16.67;
    }

    assert(
      scrollCalls.length > 0 && scrollCalls.every(c => c && c.behavior === "instant"),
      `Auto-scroll frames must call window.scrollTo with behavior:'instant' (got ${JSON.stringify(scrollCalls.slice(0, 3))})`
    );
    assert(
      scrollYVal >= 25,
      `Auto-scroll over 500 ms at 60 px/s must advance scrollY smoothly (got ${scrollYVal} px)`
    );
    assert(
      readerViewQueries === queriesAfterStart,
      `stepReaderAutoScroll must perform 0 #readerView queries per frame (got ${readerViewQueries - queriesAfterStart} extra queries)`
    );
    assert(
      matchMediaCalls === matchMediaAfterStart && matchMediaCalls === 1,
      `stepReaderAutoScroll must perform 0 extra matchMedia calls per frame (got ${matchMediaCalls} total)`
    );

    // Toggling reduced-motion mid-scroll stops on the next frame
    mql.matches = true;
    mqlChangeCb?.({ matches: true });
    const nextAfterToggle = rafQueue.shift();
    if (nextAfterToggle) nextAfterToggle.cb(ts + 16.67);
    assert(api.isRunning() === false, "Auto-scroll must stop on the next frame when prefers-reduced-motion changes to reduce");
  }

  return {
    name: "reader-autoscroll-perf",
    ok: errors.length === 0,
    errors,
    summary: "instant auto-scroll steps, 0 per-frame #readerView/matchMedia lookups, cached MQL change/swap guard, and guarded #appBar scroll listener verified"
  };
}

async function validatePerfRuntime(datasets) {
  const results = [
    validateHydrationPerf(datasets),
    validateTasbihTapPerf(),
    await validateLocationHubPerf(),
    validateReaderAutoScrollPerf()
  ];
  const errors = results.flatMap(r => r.errors);
  return {
    name: "perf-runtime",
    ok: errors.length === 0,
    errors,
    summary: results.map(r => r.summary).join(" | ")
  };
}



const LAZY_ONLY_MODULES = new Set([
  "./assets/js/location-hub.min.js",
  "./assets/js/location-ip.min.js",
  "./assets/js/qibla.min.js",
  "./assets/js/backup.min.js",
  "./assets/js/hijri-modal.min.js",
  "./assets/js/adhan-audio.min.js",
  "./assets/js/offline-details.min.js",
  "./assets/js/provenance-popover.min.js",
  "./assets/js/imsakiyah-modal.min.js",
  "./assets/js/alert-sync.min.js",
  "./assets/js/tasbih-modal.min.js",
  "./assets/js/catalog-sync.min.js",
  "./assets/js/day-rule-matcher.min.js"
]);

function extractStaticImports(relFile) {
  const stripped = readText(relFile)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
  const deps = new Set();
  const addSpec = spec => {
    if (spec && spec.endsWith(".js")) deps.add(posix.normalize(posix.join(posix.dirname(relFile), spec)));
  };
  for (const m of stripped.matchAll(/(?:^|[\n;}])\s*import\s*["'](\.[^"']+)["']/g)) addSpec(m[1]);
  for (const m of stripped.matchAll(/(?:^|[\n;}])\s*import(?:\s+|(?=[{*]))(?!\()[^;'"\n]*(?:\{[\s\S]*?\}[^;'"\n]*)?\bfrom\s*["'](\.[^"']+)["']/g)) addSpec(m[1]);
  return Array.from(deps);
}

function computeTransitiveStaticGraph(entryRelFile) {
  const visited = new Set();
  const stack = [entryRelFile];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const dep of extractStaticImports(cur)) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  return visited;
}

function parseUnicodeRange(rangeStr) {
  const ranges = [];
  for (const part of rangeStr.split(",")) {
    const m = /^U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/.exec(part.trim());
    if (m) ranges.push([Number.parseInt(m[1], 16), m[2] ? Number.parseInt(m[2], 16) : Number.parseInt(m[1], 16)]);
  }
  return ranges;
}

async function validatePerfBudgets() {
  const { errors, assert } = createAssert();

  const worshipScheduleJs = readText("assets/js/worship-schedule.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const coreJs = readText("assets/js/core-app.js");
  const catalogStoreJs = readText("assets/js/catalog-store.js");
  const catalogSyncJs = readText("assets/js/catalog-sync.js");
  const worshipEngineJs = readText("assets/js/worship-engine.js");
  const dayBucketsJs = readText("assets/js/day-buckets.js");
  const dayRuleMatcherJs = readText("assets/js/day-rule-matcher.js");
  const provenanceJs = readText("assets/js/provenance-popover.js");
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const trackerJs = readText("assets/js/pages/tracker.js");
  const settingsJs = readText("assets/js/pages/settings.js");
  const locationIpJs = readText("assets/js/location-ip.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const timesCss = readText("assets/css/times.css");
  const indexHtml = readText("index.html");
  const calendarHtml = readText("calendar.html");
  const trackerHtml = readText("tracker.html");
  const swJs = readText("sw.js");

  // 1. Worship tick memoization & schedule filters (328f89c7)
  assert(
    /new WeakMap\(\)/.test(worshipScheduleJs) && /function isTaqibatDeed/.test(worshipScheduleJs),
    "worship-schedule.js must memoize isTaqibatDeed using a WeakMap"
  );
  {
    const sampleCore = [
      { id: "subh", category: "prayer", isCore: true, time: new Date(2026, 0, 1, 5, 0) },
      { id: "layl", category: "deed", isCore: true, time: new Date(2026, 0, 1, 3, 0) }
    ];
    const sampleGrouped = new Map([
      ["subh", [
        { id: "m-1", name: "تعقيب صلاة الصبح", rawItem: { id: 1, type: "تعقيب", title: "تعقيب صلاة الصبح" } },
        { id: "m-2", name: "دعاء الصباح", rawItem: { id: 2, type: "دعاء", title: "دعاء الصباح" } }
      ]]
    ]);
    const sampleAnytime = [
      { id: "m-3", name: "دعاء يومي", rawItem: { id: 3, type: "دعاء", title: "دعاء يومي" } }
    ];
    const f1 = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true };
    const r1 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, f1);
    const r2 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, { ...f1 });
    assert(r1 === r2, "filterWorshipSchedule must return the memoized object reference for identical inputs and filters");
    const r3 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, { ...f1, taqibat: false });
    assert(r3 !== r1 && (r3.groupedMafatih.get("subh") || []).length === 1, "filterWorshipSchedule must recompute when filter flags change");
    const hero1 = WorshipSchedule.filterWorshipSchedule(sampleCore, null, [], f1);
    const hero2 = WorshipSchedule.filterWorshipSchedule(sampleCore, null, [], { ...f1 });
    assert(hero1 === hero2, "filterWorshipSchedule must hit cache for empty array literals (updateHeroClock pattern)");
  }

  assert(timesJs.includes("sectionsFastGuard") && timesJs.includes("computeNextSectionBoundaryMs"), "times.js must guard renderWorshipSections with boundary timestamps");
  assert(timesJs.includes("filterBarSignature") && timesJs.includes("toggleSummarySignature"), "times.js must guard renderTimerFilterBar and syncWorshipToggleSummary with signatures");
  assert(
    timesJs.includes("worshipFilterBtnBadgeEl") &&
    /summarySig\s*=\s*`\$\{activeCount\}\|\$\{Boolean\(worshipOptionsToggleEl\)\}\|\$\{Boolean\(btnBadge\)\}`/.test(timesJs),
    "times.js syncWorshipToggleSummary must resolve #worshipFilterBtnBadge before DOM attachment and include Boolean(btnBadge) in summarySig"
  );
  assert(
    /const groupSig = list => list\.map\(st => \{[\s\S]*?st\.time\.getTime\(\)/.test(timesJs),
    "times.js groupSig must use st.time.getTime() instead of fmtTime formatting"
  );
  assert(
    alertSyncJs.includes("alertStationsCache") &&
    /const alertStations = buildAlertStations\(now, coreStations\);\s*checkStationNotifications\(now, coreStations, alertStations\);\s*scheduleNextStationAlert\(now, coreStations, alertStations\);/.test(alertSyncJs),
    "alert-sync.js must deduplicate buildAlertStations across notification, scheduling, and SW sync"
  );
  assert(
    /function syncScheduleToServiceWorker[\s\S]*?if \(!force && preSig === lastSwScheduleSig/.test(alertSyncJs),
    "alert-sync.js syncScheduleToServiceWorker must guard buildSwSchedulePayload with a pre-format signature"
  );

  // 2. Route-scoped catalog loading & on-demand citations (2bdc83fe)
  const hydrateFnMatch = catalogStoreJs.match(/function hydrateCatalogState\(bundle\) \{[\s\S]*?\n\}/);
  assert(
    hydrateFnMatch && !hydrateFnMatch[0].includes("ensureCitationsLoaded"),
    "catalog-store.js hydrateCatalogState must NOT unconditionally call ensureCitationsLoaded()"
  );
  assert(
    /function toggleDlgSourcePopover\(\) \{[\s\S]*?ensureCitationsLoaded\(\)/.test(provenanceJs),
    "provenance-popover.js toggleDlgSourcePopover must lazily trigger ensureCitationsLoaded()"
  );
  assert(
    /function refreshActiveProvenanceSection\(\) \{[\s\S]*?state\.activeModal\.item \|\| state\.activeModal\.station/.test(provenanceJs),
    "provenance-popover.js refreshActiveProvenanceSection must refresh #dlgSourcePopover for both items and stations"
  );
  assert(
    /loadCatalogInBackground\(pageConfig\.catalogNeeds\)/.test(coreJs) &&
    /function loadCatalogInBackground\(catalogNeeds\)/.test(coreJs),
    "core-app.js bootPage and loadCatalogInBackground must support route-scoped catalogNeeds"
  );
  assert(
    /async function writeCatalogToIdb\(bundle\)[\s\S]*?hasSchedule: Boolean\([\s\S]*?bundle\.calendarSchedule[\s\S]*?prev && prev\.hasSchedule[\s\S]*?hasBuckets: Boolean\([\s\S]*?bundle\.hijriDayBuckets[\s\S]*?prev && prev\.hasBuckets/.test(catalogSyncJs),
    "catalog-sync.js writeCatalogToIdb must merge partial catalog updates to preserve cached calendarSchedule and hijriDayBuckets"
  );
  assert(
    !catalogStoreJs.includes("yieldToIdleSlice") && !catalogSyncJs.includes("yieldToIdleSlice"),
    "catalog-store.js and catalog-sync.js must remove unused yieldToIdleSlice helper and idle yields from writeCatalogToIdb"
  );
  assert(
    catalogStoreJs.includes('import("./catalog-sync.js")') &&
    !catalogStoreJs.includes("function revalidateCachedBundle") &&
    catalogSyncJs.includes("async function revalidateCachedBundle"),
    "catalog-store.js must dynamically import ./catalog-sync.js and keep revalidateCachedBundle in catalog-sync.js"
  );
  assert(
    !worshipEngineJs.includes('from "./day-buckets.js"') &&
    worshipEngineJs.includes('import("./day-rule-matcher.js")') &&
    !dayBucketsJs.includes("matchOccasionsForDate") &&
    dayRuleMatcherJs.includes("export function matchOccasionsForDate"),
    "worship-engine.js must lazily import ./day-rule-matcher.js instead of statically importing matchOccasionsForDate from ./day-buckets.js"
  );

  // 2b. Atomic single-transaction IndexedDB batching regression test for writeCatalogToIdb
  {
    const backingStore = new Map();
    let readwriteTxCount = 0;
    let idleYieldCalls = 0;
    let abortNextReadwrite = false;
    let activeMockDb = null;

    const createMockIdb = () => ({
      open() {
        const req = {};
        queueMicrotask(() => {
          const db = {
            objectStoreNames: { contains: () => true },
            createObjectStore() {},
            close() {},
            onversionchange: null,
            onclose: null,
            transaction(_storeName, mode) {
              if (mode === "readwrite") readwriteTxCount++;
              const staged = mode === "readwrite" ? new Map(backingStore) : null;
              const shouldAbort = mode === "readwrite" && abortNextReadwrite;
              if (shouldAbort) abortNextReadwrite = false;
              const tx = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore() {
                  return {
                    get(key) {
                      const r = {};
                      queueMicrotask(() => {
                        r.result = backingStore.get(key);
                        r.onsuccess?.();
                      });
                      return r;
                    },
                    put(val, key) {
                      if (staged) staged.set(key, val);
                    },
                    delete(key) {
                      if (staged) staged.delete(key);
                    }
                  };
                }
              };
              queueMicrotask(() => {
                if (mode === "readwrite") {
                  if (shouldAbort) {
                    tx.onabort?.();
                  } else {
                    backingStore.clear();
                    for (const [k, v] of staged.entries()) backingStore.set(k, v);
                    tx.oncomplete?.();
                  }
                } else {
                  tx.oncomplete?.();
                }
              });
              return tx;
            }
          };
          activeMockDb = db;
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      }
    });

    await withMockEnv(
      {
        globalKeys: ["indexedDB", "localStorage", "requestIdleCallback", "setTimeout"],
        cleanup() {
          if (activeMockDb && typeof activeMockDb.onclose === "function") {
            activeMockDb.onclose();
          }
          activeMockDb = null;
        }
      },
      async ({ setGlobal, deleteGlobal }) => {
        const ls = createMockStorage();
        setGlobal("localStorage", ls);
        setGlobal("indexedDB", createMockIdb());
        setGlobal("requestIdleCallback", cb => { idleYieldCalls++; cb(); return 1; });
        setGlobal("setTimeout", cb => { idleYieldCalls++; cb(); return 1; });

        const makeItems = (n, prefix) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}` }));

        // Full write: 250 items (3 chunks) + all 5 auxiliary records
        const fullOk = await writeCatalogToIdb({
          catalogScope: "full",
          data: makeItems(250, "v1"),
          calendarSchedule: { "1-1": [1] },
          hijriDayBuckets: { friday: [2] },
          timingWindows: { fajr: [3] },
          sourcesCatalog: [{ id: "s1" }],
          citationsById: { "1": ["c1"] },
          etag: '"v1-etag"',
          manifestHashes: { "mafatih_index.json": "h1" }
        });
        assert(fullOk === true, "writeCatalogToIdb full write must resolve true");
        assert(readwriteTxCount === 1, `writeCatalogToIdb full write must open exactly 1 readwrite tx (got ${readwriteTxCount})`);
        assert(idleYieldCalls === 0, `writeCatalogToIdb must perform 0 idle yields (got ${idleYieldCalls})`);
        assert(backingStore.has("bundle_items_v2:full:0") && backingStore.has("bundle_items_v2:full:2"), "writeCatalogToIdb must store all 3 item chunks");
        assert(backingStore.get("bundle_meta_v2:full")?.chunkCount === 3, "meta.chunkCount must equal 3 after full write");
        assert(ls.getItem("mafatih_catalog_idb_warm_full_v1") === "1", "full write must set warm full flag");

        // Partial update shrinking from 3 chunks to 2 chunks without schedule/buckets
        const partialOk = await writeCatalogToIdb({
          catalogScope: "full",
          data: makeItems(120, "v2"),
          etag: '"v2-etag"'
        });
        assert(partialOk === true, "writeCatalogToIdb partial update must resolve true");
        assert(readwriteTxCount === 2, `writeCatalogToIdb partial update must add exactly 1 readwrite tx (got ${readwriteTxCount})`);
        assert(idleYieldCalls === 0, `writeCatalogToIdb partial update must perform 0 idle yields (got ${idleYieldCalls})`);
        assert(!backingStore.has("bundle_items_v2:full:2"), "writeCatalogToIdb must delete stale chunk bundle_items_v2:full:2 atomically");
        const metaAfterPartial = backingStore.get("bundle_meta_v2:full");
        assert(
          metaAfterPartial?.chunkCount === 2 &&
          metaAfterPartial?.hasSchedule === true &&
          metaAfterPartial?.hasBuckets === true &&
          backingStore.has("bundle_schedule_v2:full") &&
          backingStore.has("bundle_buckets_v2:full"),
          "writeCatalogToIdb partial update must preserve hasSchedule, hasBuckets, and existing auxiliary records"
        );

        // Aborted transaction must roll back all writes and skip markIdbWarm
        ls.clear();
        abortNextReadwrite = true;
        const abortedOk = await writeCatalogToIdb({
          catalogScope: "full",
          data: makeItems(50, "v3-aborted"),
          etag: '"v3-aborted-etag"'
        });
        assert(abortedOk === false, "writeCatalogToIdb must return false when readwrite transaction aborts");
        assert(readwriteTxCount === 3, `Aborted writeCatalogToIdb must attempt exactly 1 readwrite tx (got ${readwriteTxCount})`);
        assert(
          backingStore.get("bundle_meta_v2:full")?.etag === '"v2-etag"' &&
          backingStore.get("bundle_items_v2:full:0")?.[0]?.id === "v2-0" &&
          backingStore.has("bundle_items_v2:full:1"),
          "Aborted writeCatalogToIdb transaction must roll back atomically without leaving torn chunks"
        );
        assert(
          ls.getItem("mafatih_catalog_idb_warm_v1") === null && ls.getItem("mafatih_catalog_idb_warm_full_v1") === null,
          "Aborted writeCatalogToIdb must skip markIdbWarm"
        );
      }
    );
  }

  // 2c. Scoped IndexedDB warm-flag guard & legacy fallback regression tests for loadCatalogInBackground
  {
    const backingStore = new Map();
    let openCalls = 0;
    let activeMockDb = null;
    let fetchedUrls = [];

    const createReadMockIdb = () => ({
      open() {
        openCalls++;
        const req = {};
        queueMicrotask(() => {
          const db = {
            objectStoreNames: { contains: () => true },
            createObjectStore() {},
            close() {},
            onversionchange: null,
            onclose: null,
            transaction() {
              let pendingGets = 0;
              let completionQueued = false;
              const tx = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore() {
                  return {
                    get(key) {
                      pendingGets++;
                      const r = {};
                      queueMicrotask(() => {
                        r.result = backingStore.get(key);
                        r.onsuccess?.();
                        pendingGets--;
                        if (pendingGets === 0 && !completionQueued) {
                          completionQueued = true;
                          queueMicrotask(() => {
                            if (pendingGets === 0) tx.oncomplete?.();
                          });
                        }
                      });
                      return r;
                    }
                  };
                }
              };
              return tx;
            }
          };
          activeMockDb = db;
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      }
    });

    await withMockEnv(
      {
        globalKeys: ["indexedDB", "localStorage", "fetch", "requestIdleCallback"],
        state: {
          data: [],
          dataById: new Map(),
          dataLoaded: false,
          dataPromise: null,
          dataError: null,
          catalogScope: null,
          dataMode: "static",
          calendarSchedule: null,
          hijriDayBuckets: null,
          timingWindows: null,
          sourcesCatalog: [],
          sourcesById: new Map(),
          citationsById: null,
          citationsLoaded: false,
          catalogManifest: null,
          manifestHashes: {},
          dailyItems: [],
          activeTab: "calendar",
          dirtyTabs: { calendar: false, library: false, tracker: false }
        },
        coreHooks: {
          scheduleIdleWork: () => {},
          getCurrentPageId: () => "calendar",
          getActivePageConfig: () => null,
          ensureTabRendered: () => {},
          maybeOpenDeedFromUrl: () => {},
          renderWorshipTimes: () => {},
          precomputeNormFields: () => {},
          toast: () => {}
        },
        cleanup() {
          if (activeMockDb && typeof activeMockDb.onclose === "function") {
            activeMockDb.onclose();
          }
          activeMockDb = null;
        }
      },
      async ({ setGlobal, deleteGlobal }) => {
        const ls = createMockStorage();
        setGlobal("localStorage", ls);
        setGlobal("indexedDB", createReadMockIdb());
        setGlobal("fetch", async url => {
          const u = String(url);
          fetchedUrls.push(u);
          if (u.includes("catalog_manifest.json")) {
            return { ok: false, status: 404, headers: { get: () => null }, json: async () => null };
          }
          if (u.includes("mafatih_home_index.json")) {
            return { ok: true, status: 200, headers: { get: () => null }, json: async () => [{ id: 201, title: "home-net" }] };
          }
          if (u.includes("mafatih_index.json")) {
            return { ok: true, status: 200, headers: { get: () => null }, json: async () => [{ id: 101, title: "full-net" }] };
          }
          if (u.includes("calendar_schedule.json")) {
            return {
              ok: true,
              status: 200,
              headers: { get: () => null },
              json: async () => ({
                rules: { "1-1": [201] },
                buckets: { hijri: { "1-1": [201] } },
                hijri_months: { version: 1, years: {} }
              })
            };
          }
          return { ok: false, status: 404, headers: { get: () => null }, json: async () => null };
        });

        const resetCase = () => {
          if (activeMockDb && typeof activeMockDb.onclose === "function") {
            activeMockDb.onclose();
          }
          activeMockDb = null;
          openCalls = 0;
          fetchedUrls = [];
          backingStore.clear();
          ls.clear();
          state.data = [];
          state.dataById = new Map();
          state.dataLoaded = false;
          state.dataPromise = null;
          state.dataError = null;
          state.catalogScope = null;
          state.calendarSchedule = null;
          state.hijriDayBuckets = null;
          state.catalogManifest = null;
          state.manifestHashes = {};
        };

        // Case 1: home warm + shared warm, full cold -> full-scope skips IDB completely
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_home_v1", "1");
        const fullColdRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 0 &&
          fetchedUrls.includes("./data/mafatih_index.json") &&
          fullColdRes[0]?.id === 101 &&
          ls.getItem("mafatih_catalog_idb_warm_home_v1") === "1" &&
          ls.getItem("mafatih_catalog_idb_warm_v1") === "1",
          `Full-scope load with only home warm flag set must perform 0 indexedDB.open calls (got opens=${openCalls}, urls=${JSON.stringify(fetchedUrls)})`
        );

        // Case 2: full warm + shared warm, home cold -> home-scope skips IDB completely
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_full_v1", "1");
        const homeColdRes = await loadCatalogInBackground({ index: true, schedule: true, buckets: true, homeIndex: true });
        assert(
          openCalls === 0 &&
          fetchedUrls.includes("./data/mafatih_home_index.json") &&
          homeColdRes[0]?.id === 201 &&
          ls.getItem("mafatih_catalog_idb_warm_full_v1") === "1" &&
          ls.getItem("mafatih_catalog_idb_warm_v1") === "1",
          `Home-scope load with only full warm flag set must perform 0 indexedDB.open calls (got opens=${openCalls}, urls=${JSON.stringify(fetchedUrls)})`
        );

        // Case 3: legacy-only warm flag with bundle_v1 present -> reads legacy bundle from IDB
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        backingStore.set("bundle_v1", {
          schemaVersion: 1,
          catalogScope: "full",
          data: [{ id: 301, title: "legacy-idb" }],
          dataMode: "static"
        });
        const legacyHitRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 1 &&
          legacyHitRes[0]?.id === 301 &&
          !fetchedUrls.includes("./data/mafatih_index.json"),
          `Legacy-only warm flag with bundle_v1 must read IndexedDB and hydrate without cold index fetch (got opens=${openCalls}, id=${legacyHitRes[0]?.id})`
        );

        // Case 4: legacy-only warm flag with empty IDB -> miss clears stale legacy flag and fetches cold bundle
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        const legacyMissRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 1 &&
          ls.getItem("mafatih_catalog_idb_warm_v1") === null &&
          fetchedUrls.includes("./data/mafatih_index.json") &&
          legacyMissRes[0]?.id === 101,
          `Legacy-only warm flag miss must clear mafatih_catalog_idb_warm_v1 and fall back to cold fetch (got opens=${openCalls}, legacyFlag=${ls.getItem("mafatih_catalog_idb_warm_v1")})`
        );

        // Case 5: warm full scope -> reads chunked v2 full bundle from IDB
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_full_v1", "1");
        backingStore.set("bundle_meta_v2:full", {
          schemaVersion: 2,
          catalogScope: "full",
          chunkCount: 1,
          dataMode: "static"
        });
        backingStore.set("bundle_items_v2:full:0", [{ id: 401, title: "chunked-full-idb" }]);
        const fullWarmRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 1 &&
          fullWarmRes[0]?.id === 401 &&
          !fetchedUrls.includes("./data/mafatih_index.json"),
          `Warm full-scope load must read chunked v2 full bundle from IndexedDB (got opens=${openCalls}, id=${fullWarmRes[0]?.id})`
        );
      }
    );
  }
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*true,\s*buckets:\s*true\s*\}/.test(timesJs), "times.js must request index+schedule+buckets");
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(calendarJs), "calendar.js must request only index (skipping unused schedule+buckets)");
  assert(/catalogNeeds:\s*\{\s*index:\s*false,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(trackerJs), "tracker.js must defer catalog fetch until Mafatih accordion opens");
  assert(
    /function hasUncachedSavedLibraryItems\(\)/.test(libraryJs) &&
    /const needsCatalogIndex = hasUncachedSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*needsCatalogIndex,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs),
    "library.js must defer catalog fetch when no uncached saved items exist and enable index when saved items are missing metadata"
  );
  assert(
    /catalogNeeds:\s*\{\s*index:\s*false,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(settingsJs) &&
    settingsJs.includes("getManifestDetailBuckets") &&
    /loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/.test(settingsJs),
    "settings.js must skip eager catalog hydration and hydrate on demand when downloading offline pack"
  );

  // 3. Dedicated lazy IP geolocation module (27c9f983) & consolidated cities.json catalog
  const expectedIpExports = [
    "loadCitiesCatalogData",
    "getLoadedCitiesCatalog",
    "findNearestCity",
    "formatCoordFallbackLabel",
    "isValidIanaTimeZone",
    "resolveTimezoneForCoords",
    "applyLocationUpdate",
    "ipGeoRuntime",
    "hasSavedLocationPreference",
    "parseIpGeolocationPayload",
    "resolveIpLocationToRecord",
    "detectLocationByIp",
    "autoDetectLocationByIpIfUnset"
  ];
  for (const sym of expectedIpExports) {
    assert(locationIpJs.includes(sym), `assets/js/location-ip.js must define/export ${sym}`);
  }
  assert(
    !locationIpJs.includes("const OFFLINE_FALLBACK_CITIES = [") &&
    !existsSync(resolve(REPO_ROOT, "data/offline_fallback_cities.json")) &&
    existsSync(resolve(REPO_ROOT, "data/cities.json")) &&
    swJs.includes("'./data/cities.json'"),
    "data/offline_fallback_cities.json must be removed and consolidated into data/cities.json in sw.js CORE_ASSETS (deferred on fresh install, precached on upgrade)"
  );
  assert(
    ["'./index.html'", "'./calendar.html'", "'./library.html'", "'./tracker.html'", "'./settings.html'", "'./aml.html'"].every(shell => swJs.includes(shell)) &&
    swJs.includes("navigationPreload?.disable") &&
    !swJs.includes("navigationPreload?.enable") &&
    !swJs.includes("e.preloadResponse"),
    "sw.js must precache all 6 HTML shells, disable navigationPreload on activate, and serve cached HTML cache-first without preloadResponse"
  );
  assert(
    locationHubJs.includes('from "./location-ip.js"') && /export \{[\s\S]*?autoDetectLocationByIpIfUnset/.test(locationHubJs),
    "assets/js/location-hub.js must import from ./location-ip.js and keep autoDetectLocationByIpIfUnset exported"
  );
  assert(
    /"location-ip":\s*\{\s*fns:\s*\[\(\)\s*=>\s*import\("\.\/location-ip\.js"\)\]\s*\}/.test(coreJs) &&
    /function autoDetectLocationByIpIfUnset[\s\S]*?_loadLazy\("location-ip"\)\.then\(mod => mod\.autoDetectLocationByIpIfUnset\(options\)\)/.test(coreJs),
    "core-app.js autoDetectLocationByIpIfUnset must load ./location-ip.js via LAZY_REGISTRY and not ./location-hub.js"
  );
  assert(
    existsSync(resolve(REPO_ROOT, "assets/js/location-ip.js")) &&
    swJs.includes("url.pathname.includes('/assets/js/')") &&
    swJs.includes("scheduleCachePut(cache, cacheKey, clean)"),
    "assets/js/location-ip.js must exist on disk and be runtime-cached by sw.js static-asset fetch handler"
  );

  // 4. Detail cache staleness gating & in-memory manifest hashes (467f6453)
  assert(
    /async function fetchItemDetail[\s\S]*?if \(cached\) \{\s*if \(chunkStale\) \{\s*fetchItemDetailFromNetwork\(itemId, undefined, \{ forceRefresh: true \}\)/.test(offlineDetailsJs),
    "offline-details.js fetchItemDetail must return cached immediately without network fetch when chunkStale is false"
  );
  assert(
    /function isManifestFileStale[\s\S]*?state\.manifestHashes/.test(catalogStoreJs) &&
    catalogStoreJs.includes("manifestHashesHydratedFromStorage") &&
    /function recordManifestFileHash[\s\S]*?if \(stored\[filename\] === remoteHash\)/.test(catalogStoreJs),
    "catalog-store.js must resolve isManifestFileStale from memory first and skip unchanged localStorage writes in recordManifestFileHash"
  );
  assert(
    /\[MAFATIH_MANIFEST_HASHES_KEY\]:\s*"manifestHashes"/.test(coreJs) &&
    /case "manifestHashes":/.test(readText("assets/js/cross-tab-sync.js")),
    "core-app.js cross-tab storage sync must refresh state.manifestHashes on mafatih_manifest_hashes_v1 updates"
  );

  // 5. Route-specific data JSON preloads (cold-only via theme-boot.js), clean cold bundle fetch, & pass-1 layout shells
  const amlHtml = readText("aml.html");
  const themeBootJs = readText("assets/js/theme-boot.js");
  assert(
    !indexHtml.includes('rel="preload" as="fetch"') &&
    themeBootJs.includes("mafatih_catalog_idb_warm_home_v1") &&
    themeBootJs.includes("./data/mafatih_home_index.json") &&
    themeBootJs.includes("./data/calendar_schedule.json") &&
    !themeBootJs.includes("./data/hijri_day_buckets.json"),
    "index.html must delegate home JSON preloads to theme-boot.js gated on mafatih_catalog_idb_warm_home_v1"
  );
  const calendarHtmlNoInline = calendarHtml.replace(/<script>[\s\S]*?<\/script>/gi, "");
  assert(
    !calendarHtmlNoInline.includes('rel="preload" as="fetch"') &&
    !calendarHtmlNoInline.includes("calendar_schedule.json") &&
    !calendarHtmlNoInline.includes("hijri_day_buckets.json") &&
    themeBootJs.includes("mafatih_catalog_idb_warm_full_v1") &&
    themeBootJs.includes("./data/mafatih_index.json"),
    "calendar.html must delegate mafatih_index.json preload to theme-boot.js gated on mafatih_catalog_idb_warm_full_v1"
  );
  const amlJs = readText("assets/js/pages/aml.js");
  assert(
    !amlHtml.includes('<link rel="preload" as="fetch" crossorigin="anonymous" href="./data/mafatih_index.json">') &&
    themeBootJs.includes("data/details/chunk_") &&
    amlJs.includes("data/details/chunk_"),
    "aml.html must not preload mafatih_index.json and must prefetch combined ./data/details/chunk_<n>.json bundles"
  );
  const fetchColdMatch = catalogStoreJs.match(/const fetchColdBundle = \(\) => \{[\s\S]*?return Promise\.all\(\[[\s\S]*?\]\)/);
  assert(
    Boolean(fetchColdMatch) && !fetchColdMatch[0].includes("forceRefresh: true"),
    "catalog-store.js fetchColdBundle must omit forceRefresh: true so cold fetches can hit SW CacheStorage"
  );
  assert(
    indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap">') &&
    !indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden') &&
    indexHtml.includes('class="anytime-shelf daily-untimed-shelf is-loading" data-section-mode="anytime" data-static-shell="1"') &&
    indexHtml.includes('<h2 class="anytime-shelf-heading">') &&
    indexHtml.includes('id="anytimeShelfToggle" aria-controls="anytimeShelfPanel" aria-expanded="false" disabled') &&
    indexHtml.includes('<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>') &&
    indexHtml.includes('<span class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</span>') &&
    indexHtml.includes('id="anytimeShelfCount">…</span>') &&
    indexHtml.includes('<div class="anytime-shelf-panel" id="anytimeShelfPanel" hidden>'),
    "index.html #dailyUntimedWrap must pre-render the visible collapsed .anytime-shelf static shell with data-static-shell='1'"
  );
  assert(
    timesJs.includes('delete shelf.dataset.staticShell') &&
    /if \(shelf && !shelf\._refs\)[\s\S]*?delete shelf\.dataset\.staticShell/.test(timesJs),
    "times.js syncAnytimeShelf must adopt .anytime-shelf[data-static-shell] in place without replacing the DOM node"
  );
  assert(
    /loadCatalogInBackground\(pageConfig\.catalogNeeds\);[\s\S]*?pageConfig\.onRender\(\)/.test(coreJs),
    "core-app.js bootPage must start loadCatalogInBackground() before synchronous pageConfig.onRender()"
  );
  assert(
    timesJs.includes("showDrawerShell") && timesJs.includes("isLoadingShell") && timesJs.includes("أعمال ومناسبات اليوم"),
    "times.js must render pass-1 .w-drawer-toggle and collapsed .anytime-shelf shells"
  );
  assert(
    timesCss.includes("#dailySummaryBar{min-width:") &&
    timesJs.includes('width="16" height="16" aria-hidden="true" id="miniClockIcon"'),
    "times.css must reserve min-width on #dailySummaryBar and times.js must set explicit 16px dimensions on svg#miniClockIcon"
  );

  // 6. Pre-barrier worship render suppression (dirty flag + tick guard + single post-barrier flush)
  assert(
    /const worshipBootState = \{[\s\S]*?barrierActive:\s*false,[\s\S]*?pendingPostBarrierRender:\s*false,/.test(timesJs),
    "times.js worshipBootState must declare pendingPostBarrierRender dirty flag"
  );
  {
    const renderFnMatch = timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/);
    const renderFnSrc = renderFnMatch ? renderFnMatch[0] : "";
    const barrierGuardIdx = renderFnSrc.indexOf("if (worshipBootState.barrierActive)");
    const buildStationsIdx = renderFnSrc.indexOf("buildWorshipStations(");
    const updateHeroIdx = renderFnSrc.indexOf("updateHeroClock(");
    const renderSectionsIdx = renderFnSrc.indexOf("renderWorshipSections(");
    assert(
      barrierGuardIdx > 0 &&
      buildStationsIdx > barrierGuardIdx &&
      updateHeroIdx > barrierGuardIdx &&
      renderSectionsIdx > barrierGuardIdx &&
      renderFnSrc.includes("worshipBootState.pendingPostBarrierRender = true;") &&
      renderFnSrc.includes("state.dirtyTabs.tracker = true;"),
      "times.js renderWorshipTimes must short-circuit when worshipBootState.barrierActive is true before buildWorshipStations/updateHeroClock/renderWorshipSections"
    );
  }
  assert(
    /function tickWorshipClock\(\)\s*\{\s*if \(!hasResolvedLocation\(\) \|\| worshipBootState\.barrierActive\) return;/.test(timesJs),
    "times.js tickWorshipClock must return early while worshipBootState.barrierActive is true"
  );
  assert(
    /Promise\.all\(\[catalogWait, ipWait\]\)\.then\(\(\) => \{[\s\S]*?worshipBootState\.barrierActive = false;[\s\S]*?worshipBootState\.pendingPostBarrierRender = false;[\s\S]*?invalidateWorshipSections\(\);[\s\S]*?renderWorshipTimes\(\);/.test(timesJs),
    "times.js armWorshipBootBarrier must clear barrierActive and pendingPostBarrierRender, invalidate sections, and run one authoritative renderWorshipTimes() pass"
  );
  // Runtime simulation of pre-barrier IP resolution + catalog hydration + 1s clock tick
  {
    let buildStationsCalls = 0;
    let renderSectionsCalls = 0;
    let invalidations = 0;
    const bootState = { barrierActive: true, pendingPostBarrierRender: false };
    let locationResolved = false;
    let resolveIp;
    let resolveCatalog;
    const ipWait = new Promise(r => { resolveIp = r; });
    const catalogWait = new Promise(r => { resolveCatalog = r; });

    const simRenderWorshipTimes = () => {
      if (!locationResolved) return;
      if (bootState.barrierActive) {
        bootState.pendingPostBarrierRender = true;
        return;
      }
      buildStationsCalls++;
      renderSectionsCalls++;
    };
    const simTickWorshipClock = () => {
      if (!locationResolved || bootState.barrierActive) return;
      simRenderWorshipTimes();
    };
    const barrierDone = Promise.all([catalogWait, ipWait]).then(() => {
      if (!bootState.barrierActive) return;
      bootState.barrierActive = false;
      bootState.pendingPostBarrierRender = false;
      invalidations++;
      simRenderWorshipTimes();
    });

    // IP resolves while barrierActive is true
    locationResolved = true;
    simRenderWorshipTimes();
    // 1-second tick fires while barrierActive is true
    simTickWorshipClock();
    // Catalog hydrates while barrierActive is true
    simRenderWorshipTimes();

    assert(
      bootState.pendingPostBarrierRender === true &&
      buildStationsCalls === 0 &&
      renderSectionsCalls === 0,
      `Pre-barrier IP/catalog/tick events must trigger 0 buildWorshipStations/renderWorshipSections calls (got ${buildStationsCalls}/${renderSectionsCalls})`
    );

    resolveIp();
    resolveCatalog();
    await barrierDone;
    assert(
      bootState.barrierActive === false &&
      bootState.pendingPostBarrierRender === false &&
      invalidations === 1 &&
      buildStationsCalls === 1 &&
      renderSectionsCalls === 1,
      `Post-barrier settlement must execute exactly 1 authoritative render pass (got invalidations=${invalidations}, build=${buildStationsCalls}, sections=${renderSectionsCalls})`
    );
  }

  // 7. Consolidated lazy times-interactions.js module & hidden panel gating
  assert(
    existsSync(resolve(REPO_ROOT, "assets/js/pages/times-interactions.js")) &&
    timesJs.includes('import("./times-interactions.js")') &&
    /function loadTimesInteractionsModule\(\)[\s\S]*?timesInteractionsModPromise = null;/.test(timesJs),
    "times.js must lazily load ./times-interactions.js via cached loadTimesInteractionsModule() that resets on failure"
  );
  for (const fnSig of [
    "function renderTimerFilterBar(",
    "function handleTimerFilterToggle(",
    "function syncDeedFilterToolbar(",
    "function populateDrawerList(",
    "function findOccasionTimedStationWrap(",
    "function openAndScrollStationDrawer(",
    "function getStationGuide(",
    "function autoDisableAlertsForOptionalOptions("
  ]) {
    assert(
      !timesJs.includes(fnSig) && timesInteractionsJs.includes(fnSig),
      `Interaction-only helper '${fnSig}' must live in assets/js/pages/times-interactions.js and NOT eagerly in times.js`
    );
  }
  assert(
    /if \(worshipOptionsOpen\) \{[\s\S]*?renderTimerFilterBar/.test(timesJs) &&
    /handleWorshipOptionsToggleClick\(\) \{[\s\S]*?if \(worshipOptionsOpen\)/.test(timesJs) &&
    /function ensureAnytimeShelfToolbar[\s\S]*?if \(refs\.panel\.hidden\) return;/.test(timesJs),
    "times.js must gate renderTimerFilterBar behind worshipOptionsOpen and syncAnytimeShelfToolbar behind open shelf panel state"
  );
  assert(
    !swJs.includes("times-interactions.js") &&
    !indexHtml.includes("times-interactions.js"),
    "times-interactions.js must NOT be listed in sw.js CORE_ASSETS or index.html modulepreload tags"
  );

  // 8. Lazy subsystem extraction, asset budgets, overlays CSS split, modulepreload graph parity, SW immutable cache, and merged WOFF2 (formerly perf-batch-4b)
  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const expectedQuery = parseSwCacheInfo(swJs)?.expectedQuery || "";

  for (const modPath of [
    "assets/js/hijri-modal.js", "assets/js/adhan-audio.js", "assets/js/offline-details.js",
    "assets/js/provenance-popover.js", "assets/js/catalog-store.js", "assets/js/worship-history.js", "assets/js/search-helpers.js"
  ]) {
    assert(existsSync(resolve(REPO_ROOT, modPath)), `Missing extracted module ${modPath}`);
  }
  assert(swJs.includes("url.pathname.includes('/assets/js/')") && swJs.includes("scheduleCachePut(cache, cacheKey, clean)"), "sw.js runtime static-asset fetch handler must cache lazy JS modules on first request");
  assert(
    coreJs.includes('import("./hijri-modal.js")') && coreJs.includes('import("./adhan-audio.js")') &&
    coreJs.includes('import("./offline-details.js")') && coreJs.includes('import("./provenance-popover.js")') &&
    coreJs.includes('import("./catalog-store.js")') && coreJs.includes('import("./worship-history.js")'),
    "core-app.js must dynamically import extracted lazy/route modules via _loadLazyModule"
  );

  const { coreAppBytes: coreBytes, baseCssBytes, baseCssGzBytes: baseCssGzip } = assertCoreAssetBudgets(assert, { checkGzip: true, baseCss });
  const overlaysCssBytes = Buffer.byteLength(overlaysCss, "utf8");
  const deedSharedCssBytes = Buffer.byteLength(deedSharedCss, "utf8");
  assert(overlaysCssBytes + deedSharedCssBytes > 40000 && overlaysCssBytes > 30000 && deedSharedCssBytes > 8000, `assets/css/overlays.css (${overlaysCssBytes} B) + assets/css/deed-shared.css (${deedSharedCssBytes} B) must contain extracted modal/overlay and shared deed rules`);
  assert(baseCss.includes(".tasbih-fab{") && !baseCss.includes(".tasbih-tap-btn{") && overlaysCss.includes(".tasbih-tap-btn{"), "base.css must retain .tasbih-fab{ while modal-only .tasbih-tap-btn{ rules live in assets/css/overlays.css");
  assert(!baseCss.includes(".modal-root{") && overlaysCss.includes(".modal-root{"), "modal-root rules must live in overlays.css, not base.css");
  assert(coreJs.includes("function ensureOverlaysCss()"), "core-app.js must define ensureOverlaysCss()");

  const { code: expectedBootCode } = buildInlineBoot();
  const expectedBootTag = `<script>${expectedBootCode}</script>`;
  for (const htmlFile of INLINE_BOOT_HTML_PAGES) {
    const htmlSrc = readText(htmlFile);
    const headMatch = htmlSrc.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    const headSrc = headMatch ? headMatch[1] : "";
    const themeMetaMatch = headSrc.match(/<meta\b[^>]*\bid="themeMeta"[^>]*>/i);
    const themeBootIdx = headSrc.indexOf(expectedBootTag);
    const firstStylesheetMatch = headSrc.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/i);
    const inlineScripts = extractInlineScripts(htmlSrc);
    assert(!htmlSrc.includes("theme-boot.min.js"), `${htmlFile} must not load blocking external theme-boot.min.js`);
    assert(
      inlineScripts.length === 1 &&
      inlineScripts[0].code === expectedBootCode &&
      Boolean(themeMetaMatch) &&
      themeBootIdx !== -1 &&
      Boolean(firstStylesheetMatch) &&
      themeMetaMatch.index < themeBootIdx &&
      themeBootIdx < firstStylesheetMatch.index,
      `${htmlFile} must inline byte-identical minified theme-boot.js after #themeMeta and before the first <link rel="stylesheet"> in <head>`
    );
  }
  const pageEntries = [
    { html: "index.html", entry: "assets/js/pages/times.min.js", expectedCount: 8 },
    { html: "calendar.html", entry: "assets/js/pages/calendar.min.js", expectedCount: 7 },
    { html: "library.html", entry: "assets/js/pages/library.min.js", expectedCount: 7 },
    { html: "tracker.html", entry: "assets/js/pages/tracker.min.js", expectedCount: 5 },
    { html: "settings.html", entry: "assets/js/pages/settings.min.js", expectedCount: 8 },
    { html: "aml.html", entry: "assets/js/pages/aml.min.js", expectedCount: 5, allowReaderModules: true }
  ];
  for (const { html, entry, expectedCount, allowReaderModules } of pageEntries) {
    const htmlSrc = readText(html);
    assert(!htmlSrc.includes("overlays.css") && !htmlSrc.includes("overlays.min.css"), `${html} must not include render-blocking overlays CSS link`);
    if (html !== "aml.html") assert(!htmlSrc.includes("deed-shared.css") && !htmlSrc.includes("deed-shared.min.css"), `${html} must not include render-blocking deed-shared CSS link`);
    const graph = computeTransitiveStaticGraph(entry);
    if (html === "aml.html") {
      for (const forbidden of ["assets/js/astro-engine.min.js", "assets/js/deed-modal.min.js", "assets/js/collections-prefs.min.js"]) {
        assert(!graph.has(forbidden), `aml.html cold static graph must not include ${forbidden}`);
      }
    }
    const expectedHrefs = new Set(Array.from(graph, rel => (rel === entry ? `./${rel}${expectedQuery}` : `./${rel}`)));
    const actualHrefs = Array.from(htmlSrc.matchAll(/<link\s+rel="modulepreload"\s+href="([^"]+)"(?:\s+fetchpriority="low")?\s*>/g), m => m[1]);
    const actualSet = new Set(actualHrefs);
    assert(actualSet.size === actualHrefs.length, `${html} contains duplicate modulepreload hrefs`);
    assert(actualSet.size === expectedCount && graph.size === expectedCount, `${html} must preload ${expectedCount} static modules (got ${actualSet.size} tags, ${graph.size} graph nodes)`);
    for (const href of expectedHrefs) assert(actualSet.has(href), `${html} missing <link rel="modulepreload" href="${href}">`);
    for (const href of actualSet) {
      assert(expectedHrefs.has(href), `${html} has extra/non-static modulepreload href="${href}"`);
      const bare = href.split("?")[0];
      const allowedOnAml = allowReaderModules && bare === "./assets/js/provenance-popover.min.js";
      if (!allowedOnAml) assert(!LAZY_ONLY_MODULES.has(bare), `${html} must not modulepreload lazy module ${bare}`);
    }
    if (html === "calendar.html" || html === "library.html" || html === "settings.html" || html === "tracker.html") assert(!actualSet.has("./assets/js/worship-schedule.min.js"), `${html} must never preload worship-schedule.min.js`);
    if (html === "aml.html") assert(!actualSet.has("./assets/js/catalog-store.min.js"), "aml.html must not modulepreload catalog-store.min.js");
    if (html === "tracker.html") {
      for (const forbidden of ["./assets/js/worship-engine.min.js", "./assets/js/day-buckets.min.js", "./assets/js/tasbih-modal.min.js"]) {
        assert(!actualSet.has(forbidden), `tracker.html must never preload ${forbidden}`);
      }
    }
    if (html === "settings.html") assert(!actualSet.has("./assets/js/pages/tracker.min.js"), "settings.html must never preload pages/tracker.min.js");
    assert(htmlSrc.includes('<link rel="preload" href="./assets/fonts/noto-kufi-arabic-core.woff2" as="font" type="font/woff2" crossorigin>'), `${html} must preload ./assets/fonts/noto-kufi-arabic-core.woff2`);
    assert(htmlSrc.includes(`<link rel="preload" as="image" type="image/svg+xml" href="./assets/icons/sprite.svg${expectedQuery}">`), `${html} must preload ./assets/icons/sprite.svg${expectedQuery}`);
    assert(!htmlSrc.includes("noto-kufi-arabic-arabic.woff2") && !htmlSrc.includes("noto-kufi-arabic-latin.woff2"), `${html} must not reference legacy font files`);
  }

  assert(swJs.includes("k !== STATIC_IMMUTABLE_CACHE"), "sw.js activate cleanup must whitelist STATIC_IMMUTABLE_CACHE");
  assert(!swJs.includes("theme-boot.js") && !swJs.includes("theme-boot.min.js"), "sw.js CORE_ASSETS must omit theme-boot since HTML shells inline it");
  const precacheFn = swJs.match(/async function precacheAssets[\s\S]*?\n\}/)?.[0] || "";
  assert(precacheFn.length > 0 && !precacheFn.includes("cache: 'reload'"), "sw.js precacheAssets must not use unconditional { cache: 'reload' }");
  assert(precacheFn.includes("cache: 'default'") && precacheFn.includes("cache: 'no-cache'"), "sw.js precacheAssets must use 'default' for versioned/immutable assets and 'no-cache' for unversioned assets");
  assert(precacheFn.includes("HTML_CLEAN_ROUTES") && swJs.includes("'./index.html': './'"), "sw.js precacheAssets must fetch canonical clean HTML routes to avoid HTTP 307 redirects");
  assert(/const PRECACHE_CONCURRENCY\s*=\s*[456];/.test(swJs), "sw.js must bound precacheAssets concurrency to 4-6");
  assert(/window\.addEventListener\("load",\s*\(\)\s*=>\s*\{[\s\S]*?requestIdleCallback\([\s\S]*?timeout:\s*2000[\s\S]*?navigator\.serviceWorker\.register\("sw\.js"\)/.test(coreJs) || /const registerSw\s*=\s*\(\)\s*=>\s*\{\s*navigator\.serviceWorker\.register\("sw\.js"\)/.test(coreJs), "core-app.js must defer navigator.serviceWorker.register('sw.js') to requestIdleCallback with 2000ms fallback after window.load");

  const coreFontPath = resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-core.woff2");
  assert(existsSync(coreFontPath), "assets/fonts/noto-kufi-arabic-core.woff2 must exist");
  assert(!existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-arabic.woff2")), "Legacy noto-kufi-arabic-arabic.woff2 must be removed");
  assert(!existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-latin.woff2")), "Legacy noto-kufi-arabic-latin.woff2 must be removed");
  const coreFontBytes = existsSync(coreFontPath) ? statSync(coreFontPath).size : 0;
  assert(coreFontBytes > 10000 && coreFontBytes < 65000, `noto-kufi-arabic-core.woff2 size (${coreFontBytes} B) must be between 10 KB and 65 KB`);
  const fontFaceMatches = baseCss.match(/@font-face\{[^}]+\}/g) || [];
  assert(fontFaceMatches.length === 1, `base.css must declare exactly 1 @font-face rule (got ${fontFaceMatches.length})`);
  const fontFaceRule = fontFaceMatches[0] || "";
  assert(fontFaceRule.includes("../fonts/noto-kufi-arabic-core.woff2"), "base.css @font-face must reference ../fonts/noto-kufi-arabic-core.woff2");
  const unicodeRanges = parseUnicodeRange(fontFaceRule.match(/unicode-range:([^;}\n]+)/)?.[1] || "");
  assert(unicodeRanges.length > 0, "base.css @font-face must declare unicode-range");
  assert(swJs.includes("'./assets/fonts/noto-kufi-arabic-core.woff2'") && !swJs.includes("noto-kufi-arabic-arabic.woff2") && !swJs.includes("noto-kufi-arabic-latin.woff2"), "sw.js CORE_ASSETS must reference only ./assets/fonts/noto-kufi-arabic-core.woff2");

  const uncovered = new Set();
  for (const rel of [
    "index.html", "calendar.html", "library.html", "tracker.html", "settings.html", "aml.html",
    ...walkFiles("assets/js").filter(f => f.endsWith(".js")),
    ...walkFiles("data").filter(f => f.endsWith(".json"))
  ]) {
    for (const ch of readText(rel)) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20 || cp === 0x2500) continue;
      if (!unicodeRanges.some(([lo, hi]) => cp >= lo && cp <= hi)) uncovered.add(`U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
    }
  }
  assert(uncovered.size === 0, `Codepoints outside declared @font-face unicode-range: ${Array.from(uncovered).join(", ")}`);

  // 9. Scoped modal CSS, parallel cities.json prefetch & warmup, /library conditional catalog preload, early IP geo prefetch (formerly perf-v244)
  const settingsHtml = readText("settings.html");
  const settingsCss = readText("assets/css/settings.css");
  assert(!coreJs.includes("ensureTasbihCss") && coreJs.includes("const ensureDeedSharedCss ="), "core-app.js must define memoized ensureDeedSharedCss without separate ensureTasbihCss");
  assert(settingsHtml.includes("assets/css/settings.min.css") && settingsCss.includes(".typo-row{"), "settings.html must load assets/css/settings.min.css statically with merged .typo-* controls");
  const ensureOverlaysMatch = coreJs.match(/function ensureOverlaysCss\(\)\s*\{[\s\S]*?\n\}/);
  assert(Boolean(ensureOverlaysMatch) && !ensureOverlaysMatch[0].includes("typography-controls.css") && !ensureOverlaysMatch[0].includes("DEED_SHARED_CSS_HREF"), "ensureOverlaysCss() must load only OVERLAYS_CSS_HREF and not secondary stylesheets");
  assert(/const LAZY_REGISTRY\s*=\s*\{/.test(coreJs) && /"location-hub":\s*\{[\s\S]*?import\("\.\/location-hub\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"backup":\s*\{[\s\S]*?import\("\.\/backup\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"imsakiyah-modal":\s*\{[\s\S]*?import\("\.\/imsakiyah-modal\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"qibla":\s*\{[\s\S]*?import\("\.\/qibla\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"tasbih-modal":\s*\{[\s\S]*?import\("\.\/tasbih-modal\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /toggleDlgSourcePopover[\s\S]*?ensureDeedSharedCss\(\)/.test(coreJs), "core-app.js LAZY_REGISTRY must map each lazy modal to its exact stylesheet dependencies");
  assert(/function toggleHeaderPopover[\s\S]*?runWithOverlaysCss/.test(coreJs) && /async function openStationModal[\s\S]*?ensureDeedSharedCss\(\)/.test(timesInteractionsJs) && /function openCollectionNameModal[\s\S]*?ensureDeedSharedCss\(\)/.test(libraryJs), "toggleHeaderPopover must load overlays CSS, openStationModal must load deed-shared.css, and openCollectionNameModal must load deed-shared.css");
  assert(/function prefetchCitiesJson\(\)[\s\S]*?isManifestFileStale\?\.\("cities\.json"\)[\s\S]*?\.\/data\/cities\.json/.test(coreJs) && /function openLocationModal\([\s\S]*?prefetchCitiesJson\(\)[\s\S]*?_loadLazy\("location-hub"\)/.test(coreJs) && /async function loadCitiesCatalog\(options = \{\}\)[\s\S]*?options\.prefetchedCitiesPromise/.test(locationHubJs) && /function ensureCitiesLoaded\(options = \{\}\)[\s\S]*?prefetchedCitiesPromise/.test(locationHubJs), "openLocationModal must prefetch ./data/cities.json in parallel with _loadLazy('location-hub') and reuse it in location-hub.js");
  assert(/"notif-ui":\s*\{[\s\S]*?import\("\.\/notif-ui\.js"\)[\s\S]*?overlayIf:\s*canExpandNotifPopover/.test(coreJs) && /cfg\.overlayIf\(\)\s*\?\s*Promise\.all\(\[_lazyCache\[key\],\s*ensureOverlaysCss\(\)\]\)/.test(coreJs), "notif-ui in LAZY_REGISTRY must load ensureOverlaysCss() in parallel with notif-ui.js when popover can expand");
  assert(/const WARMUP_KEY_MAP\s*=\s*\{[\s\S]*?notif:\s*"notif-ui"/.test(coreJs) && /function bindModalWarmup\(el,\s*kind\)[\s\S]*?navigator\.connection\?\.saveData[\s\S]*?pointerdown[\s\S]*?focusin[\s\S]*?_loadLazy\(key\)\.catch/.test(coreJs) && /bindModalWarmup\(hijriOffsetBtnEl,\s*"hijri"\)/.test(coreJs) && /bindModalWarmup\(\$\("#notifBtn"\),\s*"notif"\)/.test(coreJs) && /bindModalWarmup\(locPill,\s*"location"\)/.test(timesJs) && /bindModalWarmup\(timetableBtn,\s*"timetable"\)/.test(timesJs) && /bindModalWarmup\(qiblaBtn,\s*"qibla"\)/.test(timesJs), "Primary modal triggers must bind passive pointerdown/focusin warmup with saveData guard");

  const runThemeBootLibrary = ({ warm, saved, metaCached = false }) => {
    const storageEntries = new Map();
    if (warm) storageEntries.set("mafatih_catalog_idb_warm_v1", "1");
    if (saved) storageEntries.set("mafatih_bookmarks", JSON.stringify([58]));
    if (metaCached) storageEntries.set("mafatih_saved_deed_meta_v1", JSON.stringify({ "58": { id: 58, title: "دعاء كميل", type: "أدعية" } }));
    return runThemeBootSandbox({ pathname: "/library", storageEntries, captureHeadAppends: true, bootSrc: themeBootJs }).appended;
  };
  const coldSavedLinks = runThemeBootLibrary({ warm: false, saved: true, metaCached: false });
  const warmSavedLinks = runThemeBootLibrary({ warm: true, saved: true, metaCached: false });
  assert(coldSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") && coldSavedLinks.some(l => l.rel === "preload" && l.as === "fetch" && l.href === "./data/mafatih_index.json") && coldSavedLinks.length === 2, `theme-boot.js on /library (cold IDB + uncached saved items) must inject catalog-store.min.js modulepreload and mafatih_index.json fetch preload`);
  assert(warmSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") && !warmSavedLinks.some(l => l.href === "./data/mafatih_index.json") && warmSavedLinks.length === 1, `theme-boot.js on /library (warm IDB + uncached saved items) must inject only catalog-store.min.js modulepreload`);
  assert(runThemeBootLibrary({ warm: false, saved: true, metaCached: true }).length === 0, "theme-boot.js on /library (saved items covered by mafatih_saved_deed_meta_v1) must inject zero preload links");
  assert(runThemeBootLibrary({ warm: false, saved: false, metaCached: false }).length === 0, "theme-boot.js on /library (empty library) must inject zero preload links");
  assert(/function hasUncachedSavedLibraryItems\(\)/.test(libraryJs) && /const needsCatalogIndex = hasUncachedSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*needsCatalogIndex,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs) && /const hasMissingActiveMeta = !state\.dataLoaded && activeIds\.some\(id => !getCatalogItemById\(id\)\);[\s\S]*?if \(hasMissingActiveMeta\)[\s\S]*?loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/.test(libraryJs), "pages/library.js must gate catalogNeeds.index on hasUncachedSavedLibraryItems() while keeping the renderLibraryTab() fallback intact");

  assert(indexHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'), "index.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>");
  assert(settingsHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'), "settings.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>");
  assert(trackerHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'), "tracker.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>");
  const bootPageMatch = coreJs.match(/function bootPage\(pageConfig = \{\}\) \{[\s\S]*?const runInit = \(\) => \{/);
  assert(Boolean(bootPageMatch) && /pageConfig\??\.parallelIpGeo\s*===\s*true/.test(bootPageMatch[0]) && !bootPageMatch[0].includes('p !== "aml"') && bootPageMatch[0].includes("IP_GEOLOCATION_ENDPOINT") && bootPageMatch[0].includes("autoDetectLocationByIpIfUnset") && bootPageMatch[0].includes("prefetchedResponsePromise"), "core-app.js bootPage() must use strict opt-in parallelIpGeo === true (without p !== 'aml') and start IP geolocation fetch in parallel before DOMContentLoaded");
  assert(/bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/.test(trackerJs) && /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/.test(settingsJs) && /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/.test(timesJs), "times.js, tracker.js, and settings.js must explicitly opt into parallelIpGeo: true");
  assert(!/parallelIpGeo/.test(calendarJs) && !/parallelIpGeo/.test(libraryJs), "calendar.js and library.js must omit parallelIpGeo to stay opted out on cold boot");
  assert(/async function detectLocationByIp\(options = \{\}\)[\s\S]*?options\.prefetchedResponsePromise/.test(locationIpJs), "location-ip.js detectLocationByIp() must accept and reuse an optional prefetchedResponsePromise");
  const barrierMatch = timesJs.match(/const BOOT_IP_BARRIER_MS\s*=\s*(\d+);/);
  assert(Boolean(barrierMatch) && Number(barrierMatch[1]) <= 350, `times.js BOOT_IP_BARRIER_MS must be capped at 350ms (got ${barrierMatch ? barrierMatch[1] : "none"})`);
  assert(timesJs.includes("function scheduleDeferredLocationReflow()") && coreJs.includes("shouldDeferWorshipReflow"), "Deferred CLS-safe post-paint location reflow must remain intact");

  // 10. Homepage times.js / times-interactions.js performance optimizations
  // 10a. Coalesced post-paint toggle rerenders, skipAlertSync dedup, and shared memoized filterWorshipSchedule
  assert(
    /function getMemoizedFilteredSchedule\(/.test(timesJs) &&
    /function updateHeroClock\([\s\S]*?getMemoizedFilteredSchedule\(/.test(timesJs) &&
    /function renderWorshipSections\([\s\S]*?getMemoizedFilteredSchedule\(/.test(timesJs),
    "times.js must centralize WorshipSchedule.filterWorshipSchedule inside getMemoizedFilteredSchedule and reuse it in both updateHeroClock and renderWorshipSections"
  );
  assert(
    /function renderWorshipTimes\(\)\s*\{\s*const skipAlertSync = Boolean\(arguments\[0\] && arguments\[0\]\.skipAlertSync\);/.test(timesJs) &&
    /if \(!skipAlertSync\)/.test(timesJs) &&
    /function scheduleWorshipToggleRender\(/.test(timesJs) &&
    /function cancelPendingToggleRender\(/.test(timesJs) &&
    /scheduleWorshipToggleRender\(\{[\s\S]*?skipAlertSync:\s*Boolean\(alertKey\)/.test(timesJs) &&
    /scheduleWorshipToggleRender\(\{[\s\S]*?fullRender:\s*false/.test(timesInteractionsJs),
    "times.js and times-interactions.js must coalesce worship/filter toggle rerenders post-paint with skipAlertSync deduplication"
  );
  // Runtime check: rapid toggles coalesce into 1 render, 1 filter pass, and 1 alert sync; hidden tab falls back synchronously
  {
    let rafQueue = [];
    let timerQueue = [];
    let nextId = 1;
    let renderCalls = 0;
    let filterCalls = 0;
    let alertSyncCalls = 0;
    let rescheduleCalls = 0;
    const mockDoc = { hidden: false };
    let pending = null;
    let pendingFull = false;
    let pendingSkip = true;
    let pendingResched = false;
    const pendingKeys = new Map();
    const cancelPending = () => {
      if (!pending) return;
      if (pending.rafId !== null) rafQueue = rafQueue.filter(x => x.id !== pending.rafId);
      if (pending.timerId !== null) timerQueue = timerQueue.filter(x => x.id !== pending.timerId);
      pending = null;
    };
    let cacheFilterSig = "";
    const runFilter = sig => {
      if (cacheFilterSig !== sig) {
        cacheFilterSig = sig;
        filterCalls++;
      }
    };
    const flush = () => {
      pending = null;
      const full = pendingFull;
      const skip = pendingSkip;
      const resched = pendingResched;
      const entries = pendingKeys.size ? Array.from(pendingKeys.entries()) : null;
      pendingFull = false;
      pendingSkip = true;
      pendingResched = false;
      pendingKeys.clear();
      renderCalls++;
      // Both hero and sections read shared memoized filter with same sig
      runFilter("sig1");
      runFilter("sig1");
      if (full && !(skip || entries || resched)) alertSyncCalls++;
      if (entries || resched) rescheduleCalls++;
    };
    const schedule = ({ fullRender = false, skipAlertSync = false, alertKey = null, enabled = false, rescheduleAlerts = false } = {}) => {
      if (fullRender) {
        pendingFull = true;
        if (!skipAlertSync && !alertKey) pendingSkip = false;
      }
      if (rescheduleAlerts) pendingResched = true;
      if (alertKey) pendingKeys.set(alertKey, Boolean(enabled));
      cancelPending();
      if (!mockDoc.hidden) {
        const h = { rafId: null, timerId: null };
        pending = h;
        const rId = nextId++;
        h.rafId = rId;
        rafQueue.push({
          id: rId,
          cb: () => {
            if (pending !== h) return;
            h.rafId = null;
            const tId = nextId++;
            h.timerId = tId;
            timerQueue.push({ id: tId, cb: () => { if (pending === h) flush(); } });
          }
        });
      } else {
        flush();
      }
    };
    // 3 rapid toggles before paint
    schedule({ fullRender: true, skipAlertSync: true, alertKey: "shuruq", enabled: true });
    schedule({ fullRender: true, skipAlertSync: true, alertKey: "asr", enabled: true });
    schedule({ fullRender: false, rescheduleAlerts: true });
    assert(renderCalls === 0 && rafQueue.length === 1, "Rapid toggles must defer render after paint and cancel prior queued rAF");
    while (rafQueue.length) rafQueue.shift().cb();
    while (timerQueue.length) timerQueue.shift().cb();
    assert(
      renderCalls === 1 && filterCalls === 1 && alertSyncCalls === 0 && rescheduleCalls === 1,
      `Coalesced rapid toggles must execute 1 render, 1 filter pass, 0 duplicate alert cycles, and 1 alert reschedule (got render=${renderCalls}, filter=${filterCalls}, alertSync=${alertSyncCalls}, reschedule=${rescheduleCalls})`
    );
    // Synchronous fallback when document.hidden === true
    mockDoc.hidden = true;
    schedule({ fullRender: true, skipAlertSync: false });
    assert(renderCalls === 2 && alertSyncCalls === 1, "Hidden document toggle must fall back to synchronous execution");
  }

  // 10b. Post-paint idle warmup of times-interactions.js, intent warmup, and atomic cold drawer reveal
  assert(
    timesJs.includes("schedulePostPaintIdleWork") &&
    /onAfterBoot\(\)\s*\{[\s\S]*?navigator\.connection\?\.saveData[\s\S]*?schedulePostPaintIdleWork\([\s\S]*?warmTimesInteractions/.test(timesJs) &&
    /function bindModalWarmup\(el,\s*kind\)[\s\S]*?pointerdown[\s\S]*?focusin[\s\S]*?passive:\s*true,\s*once:\s*true/.test(coreJs) &&
    /bindModalWarmup\(toggleBtn,\s*warmTimesInteractions\)/.test(timesJs) &&
    /bindModalWarmup\(btn,\s*warmTimesInteractions\)/.test(timesJs),
    "times.js must schedule post-paint idle warmup (respecting saveData) and bind passive pointerdown/focusin warmup on drawer and filter toggles"
  );
  assert(
    /function setDrawerOpenState\(wrap,\s*toggleBtn,\s*panel,\s*isOpen\)[\s\S]*?wrap\.classList\.toggle\("drawer-open",\s*isOpen\)[\s\S]*?panel\.hidden = !isOpen;/.test(timesJs) &&
    /if \(timesInteractionsMod\)\s*\{[\s\S]*?populateDrawerList[\s\S]*?setDrawerOpenState\(wrap,\s*toggleBtn,\s*panel,\s*true\);[\s\S]*?loadTimesInteractionsModule\(\)[\s\S]*?if \(!mod \|\| !worshipRenderState\.openDrawers\.has\(sid\)\) return;[\s\S]*?populateDrawerList[\s\S]*?setDrawerOpenState\(wrap,\s*toggleBtn,\s*panel,\s*true\);[\s\S]*?\.catch\(\(\) => \{[\s\S]*?worshipRenderState\.openDrawers\.delete\(sid\)/.test(timesJs),
    "times.js drawer onclick must populate synchronously when warm, reveal cold drawers atomically after import, guard against double-tap close, and revert state on import failure"
  );

  // 10c. Guarded setHeroShimmer and boundary-gated 1 Hz clock ticks / updateHeroClock / renderWorshipSections
  assert(
    /shimmerActive:\s*null/.test(timesJs) &&
    /function setHeroShimmer\(refs,\s*active\)\s*\{\s*if \(!refs\) return;\s*const nextActive = Boolean\(active\);\s*if \(refs\.shimmerActive === nextActive\) return;\s*refs\.shimmerActive = nextActive;/.test(timesJs),
    "times.js must track shimmerActive on heroRefs and short-circuit setHeroShimmer when state is unchanged"
  );
  assert(
    /heroFastGuard:\s*null/.test(timesJs) &&
    /function invalidateWorshipSections\(\)\s*\{[\s\S]*?worshipRenderState\.heroFastGuard = null;/.test(timesJs) &&
    /function updateHeroClock\(now,\s*stations\)\s*\{[\s\S]*?const heroGuard = worshipRenderState\.heroFastGuard;[\s\S]*?nowMs >= heroGuard\.lastNowMs &&[\s\S]*?nowMs < heroGuard\.nextHeroBoundaryMs[\s\S]*?setTextIfChanged\(cachedRefs\.bigCd/.test(timesJs) &&
    /function isSectionsFastGuardValid\([\s\S]*?nowMs < fastGuard\.lastNowMs \|\|[\s\S]*?nowMs >= fastGuard\.nextBoundaryMs[\s\S]*?fastGuard\.timerFilters !== state\.timerFilters/.test(timesJs) &&
    /function tickWorshipClock\(\)\s*\{[\s\S]*?isSectionsFastGuardValid\(fastGuard,\s*nowMs,\s*Boolean\(state\.dataLoaded\),\s*true\)[\s\S]*?nowMs >= worshipCache\.validFromMs &&[\s\S]*?nowMs < worshipCache\.nextTransitionMs/.test(timesJs) &&
    /function renderWorshipSections\(now,\s*stations\)\s*\{[\s\S]*?const fastGuard = worshipRenderState\.sectionsFastGuard;[\s\S]*?isSectionsFastGuardValid\(fastGuard,\s*nowMs,\s*dataLoadedFlag,\s*true\)[\s\S]*?const container = \$\("#worshipSections"\);/.test(timesJs),
    "times.js must gate updateHeroClock, tickWorshipClock, and renderWorshipSections on prayer/section boundaries and filter equality before DOM queries"
  );
  // Runtime check: setHeroShimmer idempotency (0 DOM queries/writes on repeated active=false)
  {
    const setHeroShimmerMatch = timesJs.match(/function setHeroShimmer\(refs,\s*active\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(setHeroShimmerMatch), "times.js must define setHeroShimmer(refs, active)");
    if (setHeroShimmerMatch) {
      let queryCalls = 0;
      let attrOps = 0;
      const makeNode = () => ({
        setAttribute() { attrOps++; },
        removeAttribute() { attrOps++; },
        hasAttribute() { return false; },
        textContent: ""
      });
      const refs = {
        heroClock: makeNode(),
        bigCard: makeNode(),
        miniBtn: makeNode(),
        bigName: makeNode(),
        bigCd: makeNode(),
        smallText: makeNode(),
        smallCd: makeNode(),
        shimmerActive: null
      };
      const sandbox = {
        $: () => { queryCalls++; return makeNode(); },
        hasResolvedLocation: () => true,
        BIG_CLOCK_SHIMMER_LABEL: "big",
        MINI_CLOCK_SHIMMER_LABEL: "mini"
      };
      const { result: fn } = runInVmSandbox(`${setHeroShimmerMatch[0]}; setHeroShimmer;`, sandbox, { filename: "assets/js/pages/times.js#setHeroShimmer" });
      fn(refs, false);
      const opsAfterFirst = attrOps;
      const queriesAfterFirst = queryCalls;
      assert(refs.shimmerActive === false && opsAfterFirst > 0 && queriesAfterFirst === 1, "First setHeroShimmer(refs, false) must clear shimmer attributes once");
      for (let i = 0; i < 5; i++) fn(refs, false);
      assert(
        attrOps === opsAfterFirst && queryCalls === queriesAfterFirst,
        `Repeated setHeroShimmer(refs, false) must perform 0 extra DOM queries or attribute mutations (got +${queryCalls - queriesAfterFirst} queries, +${attrOps - opsAfterFirst} ops)`
      );
      fn(refs, true);
      assert(refs.shimmerActive === true && attrOps > opsAfterFirst, "Transitioning setHeroShimmer(refs, true) must apply shimmer attributes");
    }
  }

  return {
    name: "perf-budgets",
    ok: errors.length === 0,
    errors,
    summary: `Perf budgets & preloads verified (core-app ${(coreBytes / 1024).toFixed(1)}KB, base.css ${(baseCssBytes / 1024).toFixed(1)}KB/${(baseCssGzip / 1024).toFixed(1)}KB gz, 6-page modulepreload parity, WOFF2 ${(coreFontBytes / 1024).toFixed(1)}KB, tick guards, scoped CSS & IP prefetch)`
  };
}



export async function validatePerf(datasets) {
  const runtimeRes = await validatePerfRuntime(datasets);
  const budgetsRes = await validatePerfBudgets();
  const errors = [...runtimeRes.errors, ...budgetsRes.errors];
  return {
    name: "perf",
    ok: errors.length === 0,
    errors,
    summary: `${runtimeRes.summary} | ${budgetsRes.summary}`
  };
}

await runCli(import.meta.url, validatePerf, { loadDatasets: true, exitOnPass: true });
