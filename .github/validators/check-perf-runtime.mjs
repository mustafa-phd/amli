/**
 * Consolidated Runtime Performance Validator:
 * 1. Hydration & classifier memoization (WeakMap search fields, RegExp caching, classifyWorshipItem).
 * 2. Tasbih tap hot-path performance (0 extra writes, minimal DOM mutations, undo/reset/preset switch).
 * 3. Location Hub performance (DocumentFragment batching, rAF search coalescing, indexed fallback catalog).
 */
import { runCli, readJson, readText, createAssert } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument, createTasbihMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage, runInVmSandbox } from "./lib/mocks.mjs";
import {
  state,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_KEY,
  TASBIH_STATE_KEY,
  normalizeTimerFilters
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
import { renderTrackerHistory } from "../../assets/js/tracker-tasbih.js";
import {
  renderTasbihUI,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  selectTasbihPreset,
  closeTasbihModal
} from "../../assets/js/tasbih-modal.js";
import {
  ensureCitiesLoaded,
  openLocationModal,
  openCalcSettingsModal
} from "../../assets/js/location-hub.js";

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

  const stageRe = /<div class="([^"]*tasbih-stage-pill[^"]*)"><span>([^<]*)<\/span><span class="tasbih-stage-num">([^<]*)<\/span><\/div>/g;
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
    () => {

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
      globalKeys: ["document", "localStorage", "requestAnimationFrame", "cancelAnimationFrame", "fetch"],
      state: [
        "cities", "citiesLoaded", "citiesPromise",
        "location", "coords", "locationStatus", "locationDialogOpen",
        "calcDialogOpen", "calcSettings", "calcSettingsDraft",
        "onlineGeocodingEnabled"
      ]
    },
    async () => {
      const ls = createMockStorage();
      const { byId, dynamicEls, doc } = createLocationHubMockDom();
      const rafCallbacks = new Map();
      let nextRafId = 1;
      const canceledRafIds = [];

      globalThis.localStorage = ls;
      globalThis.document = doc;
      globalThis.requestAnimationFrame = cb => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      };
      globalThis.cancelAnimationFrame = id => {
        canceledRafIds.push(id);
        rafCallbacks.delete(id);
      };
      const flushNextRaf = () => {
        const entries = Array.from(rafCallbacks.entries());
        rafCallbacks.clear();
        for (const [, cb] of entries) cb();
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
        globalThis.fetch = async () => ({
          ok: true,
          json: async () => [
            { id: "najaf", cityAr: "النجف الأشرف", countryAr: "العراق", lat: 32.0259, lng: 44.3462, tz: "Asia/Baghdad", aliases: ["Najaf"] },
            { id: "karbala", cityAr: "كربلاء المقدسة", countryAr: "العراق", lat: 32.616, lng: 44.0249, tz: "Asia/Baghdad", aliases: ["Karbala"] }
          ]
        });
        const loadedCities = await ensureCitiesLoaded();
        assert(
          Array.isArray(loadedCities) && loadedCities.length === 2 && loadedCities[0]._search,
          "ensureCitiesLoaded() must load and index cities.json cleanly when manifest hooks are absent (settings.html)"
        );

        // 2b. Memoized pre-indexed offline_fallback_cities.json + rAF coalesced search + DocumentFragment batching
        state.cities = [];
        state.citiesLoaded = false;
        state.citiesPromise = null;
        state.onlineGeocodingEnabled = false;
        state.location = { lat: 32.0259, lng: 44.3462, cityAr: "النجف الأشرف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" };
        state.coords = { lat: 32.0259, lng: 44.3462 };
        const fallbackCitiesFixture = readJson("data/offline_fallback_cities.json");
        let fallbackFetchCount = 0;
        // Fail cities.json while serving SW-cached offline_fallback_cities.json so fallback catalog stays active
        globalThis.fetch = async url => {
          if (String(url).includes("offline_fallback_cities.json")) {
            fallbackFetchCount += 1;
            return { ok: true, json: async () => fallbackCitiesFixture };
          }
          return { ok: false };
        };

        let normCalls = 0;
        coreHooks.normArSearch = (...args) => {
          normCalls += 1;
          return origNormArSearch(...args);
        };

        openLocationModal(createMockElement("button"));
        // Drain modal open/focus rAFs
        while (rafCallbacks.size) flushNextRaf();
        // Wait for failed cities.json + lazy offline_fallback_cities.json load to settle
        for (let i = 0; i < 8; i++) await Promise.resolve();
        while (rafCallbacks.size) flushNextRaf();
        assert(
          fallbackFetchCount === 1,
          `Fallback cities JSON must be fetched lazily once when cities.json fails (got ${fallbackFetchCount})`
        );

        const searchInput = dynamicEls.get("locSearchInput");
        const clearBtn = dynamicEls.get("locSearchClear");
        const cityList = dynamicEls.get("locCityList");
        assert(Boolean(searchInput && clearBtn && cityList), "Location modal must render #locSearchInput, #locSearchClear, and #locCityList");

        // Instrument cityList.appendChild to verify single DocumentFragment insert
        let listAppendCalls = 0;
        let lastAppendWasFragment = false;
        const origAppendChild = cityList.appendChild.bind(cityList);
        cityList.appendChild = child => {
          listAppendCalls += 1;
          lastAppendWasFragment = Boolean(child && (child.__isFragment || child.nodeType === 11));
          return origAppendChild(child);
        };

        // Rapid keystrokes coalesce into a single rAF render while clearBtn.hidden updates immediately
        searchInput.value = "ب";
        searchInput.oninput();
        assert(clearBtn.hidden === false, "clearBtn.hidden must update immediately on searchInput.oninput");
        searchInput.value = "بغ";
        searchInput.oninput();
        searchInput.value = "ال";
        searchInput.oninput();
        assert(
          listAppendCalls === 0 && rafCallbacks.size === 1,
          `Rapid typing must coalesce to 1 pending rAF with 0 synchronous list inserts (appends=${listAppendCalls}, rafs=${rafCallbacks.size})`
        );

        normCalls = 0;
        flushNextRaf();
        assert(
          listAppendCalls === 1 && lastAppendWasFragment,
          `appendCatalogCityItems must insert all items in 1 DocumentFragment call (calls=${listAppendCalls}, isFragment=${lastAppendWasFragment})`
        );
        assert(cityList.children.length > 1, `Expected multiple matching cities for 'ال', got ${cityList.children.length}`);
        const firstLi = cityList.children[0];
        const firstBtn = firstLi && firstLi.children[0];
        assert(
          firstBtn && firstBtn.innerHTMLWrites === 0 && firstBtn.classList.contains("loc-item"),
          "Location list buttons must be built with DOM nodes/textContent without btn.innerHTML"
        );
        // Second search must reuse memoized indexed fallback cities (only 1 normArSearch for query, not 50+ per city)
        const normCallsFirstSearch = normCalls;
        searchInput.value = "بغداد";
        searchInput.oninput();
        normCalls = 0;
        flushNextRaf();
        assert(
          normCalls <= 2,
          `Second search on fallback catalog must reuse pre-indexed fields instead of re-normalizing all cities (first=${normCallsFirstSearch}, second=${normCalls})`
        );

        // Clear button cancels pending rAF
        searchInput.value = "النجف";
        searchInput.oninput();
        assert(rafCallbacks.size === 1, "Expected pending search rAF before clear");
        clearBtn.onclick();
        assert(
          rafCallbacks.size === 0 && canceledRafIds.length > 0 && cityList.hidden === true,
          "#locSearchClear must cancel pending search rAF and clear results immediately"
        );

        // Modal close (cancelPendingNominatimSearch) cancels pending rAF
        searchInput.value = "كربلاء";
        searchInput.oninput();
        const prevCanceled = canceledRafIds.length;
        state.locationDialogOpen = false;
        byId.get("modalRoot").hidden = true;
        lazyHooks.cancelPendingNominatimSearch();
        assert(
          rafCallbacks.size === 0 && canceledRafIds.length > prevCanceled,
          "Modal close must cancel pending search rAF so stale results never render after close"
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

export async function validatePerfRuntime(datasets) {
  const results = [
    validateHydrationPerf(datasets),
    validateTasbihTapPerf(),
    await validateLocationHubPerf()
  ];
  const errors = results.flatMap(r => r.errors);
  return {
    name: "perf-runtime",
    ok: errors.length === 0,
    errors,
    summary: results.map(r => r.summary).join(" | ")
  };
}

await runCli(import.meta.url, validatePerfRuntime);
