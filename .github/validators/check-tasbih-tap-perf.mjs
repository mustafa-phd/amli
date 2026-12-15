import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument } from "./lib/mock-dom.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  WORSHIP_HISTORY_KEY,
  TASBIH_STATE_KEY
} from "../../assets/js/state.js";
import {
  addHijriDays,
  getHijriDateKey,
  loadWorshipHistory,
  flushPendingTasbihPersistence,
  resetWorshipHistory
} from "../../assets/js/core-app.js";
import {
  renderTasbihUI,
  renderTrackerHistory,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  selectTasbihPreset,
  closeTasbihModal
} from "../../assets/js/tracker-tasbih.js";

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
  const elements = [];
  for (const prefix of ["tasbih", "trackerTasbih"]) {
    elements.push(
      [`${prefix}PresetSelect`, "button"],
      [`${prefix}PresetLabel`, "span"],
      [`${prefix}PresetMenu`, "div", { hidden: true }],
      [`${prefix}AddCustomBtn`, "button"],
      `${prefix}Stages`,
      `${prefix}CompleteBanner`,
      [`${prefix}CompleteMsg`, "span"],
      `${prefix}DhikrLabel`,
      [`${prefix}TapBtn`, "button"],
      [`${prefix}CountMain`, "span"],
      [`${prefix}CountSub`, "span"],
      `${prefix}TotalLine`,
      [`${prefix}RingFill`, "circle"],
      [`${prefix}UndoBtn`, "button"],
      [`${prefix}ResetBtn`, "button"],
      [`${prefix}DailyTotal`, "span"]
    );
  }

  elements.push(
    ["tasbihFab", "button"],
    ["tasbihFabBadge", "span"],
    ["tasbihModalRoot", "div", { hidden: true }],
    "trackerHistoryGrid",
    ["trackerCurrentStreakVal", "span"],
    ["trackerLongestStreakVal", "span"],
    ["trackerTodayDhikrVal", "span"],
    ["trackerHistoryRangeBtn", "button"],
    "a11yStatus"
  );

  return createMockDocument({
    page: "tracker",
    elements,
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

export function validateTasbihTapPerf() {
  const errors = [];
  const origDocument = globalThis.document;
  const origLocalStorage = globalThis.localStorage;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origComputeStreaks = coreHooks.computeWorshipStreaks;

  const { doc, byId } = buildMockDom();
  const mockStorage = createMockStorage();
  const timers = new Map();
  let nextTimerId = 1;
  let streakScanCalls = 0;

  try {
    globalThis.document = doc;
    globalThis.localStorage = mockStorage;
    globalThis.setTimeout = (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    };
    globalThis.clearTimeout = id => {
      timers.delete(id);
    };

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

    const presetMenu = byId.get("trackerTasbihPresetMenu");
    const stagesEl = byId.get("trackerTasbihStages");
    const historyGrid = byId.get("trackerHistoryGrid");

    if (presetMenu.childElementCount !== 4) {
      errors.push(`Initial render expected 4 preset options, got ${presetMenu.childElementCount}`);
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
    byId.get("tasbihPresetMenu").innerHTMLWrites = 0;
    byId.get("tasbihStages").innerHTMLWrites = 0;
    mockStorage.resetWriteCounts();
    streakScanCalls = 0;
    const historyObjBeforeTaps = state.worshipHistory;

    // 1. Perform 25 rapid consecutive taps (within stage 0 of Zahra, target 34)
    for (let i = 0; i < 25; i++) {
      tapTasbih();
    }

    if (byId.get("trackerTasbihCountMain").textContent !== "25") {
      errors.push(`Expected counter 25 after 25 taps, got ${byId.get("trackerTasbihCountMain").textContent}`);
    }
    if (byId.get("trackerTodayDhikrVal").textContent !== "25") {
      errors.push(`Expected #trackerTodayDhikrVal=25, got ${byId.get("trackerTodayDhikrVal").textContent}`);
    }
    if (byId.get("trackerTasbihDailyTotal").textContent !== "تسبيح اليوم: 25") {
      errors.push(`Expected daily pill 'تسبيح اليوم: 25', got '${byId.get("trackerTasbihDailyTotal").textContent}'`);
    }
    if (byId.get("tasbihFabBadge").textContent !== "25") {
      errors.push(`Expected FAB badge 25, got ${byId.get("tasbihFabBadge").textContent}`);
    }
    const stage0Num = stagesEl.children[0]?.querySelector(".tasbih-stage-num")?.textContent;
    if (stage0Num !== "25/34") {
      errors.push(`Expected stage 0 pill '25/34', got '${stage0Num}'`);
    }
    if (presetMenu.innerHTMLWrites !== 0 || byId.get("tasbihPresetMenu").innerHTMLWrites !== 0) {
      errors.push(`Rapid taps rebuilt presetMenu via innerHTML (${presetMenu.innerHTMLWrites}/${byId.get("tasbihPresetMenu").innerHTMLWrites} writes)`);
    }
    if (stagesEl.innerHTMLWrites !== 0 || byId.get("tasbihStages").innerHTMLWrites !== 0) {
      errors.push(`Rapid taps rebuilt stagesEl via innerHTML (${stagesEl.innerHTMLWrites}/${byId.get("tasbihStages").innerHTMLWrites} writes)`);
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

    // 2. Tap 9 more times to complete stage 0 (34/34 -> transition to stage 1: Alhamdulillah 0/33)
    let stageResult = null;
    for (let i = 0; i < 9; i++) {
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
    mockStorage.resetWriteCounts();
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

    // 7. Static check that core-app.js hooks pagehide & visibilitychange to flushPendingTasbihPersistence
    const coreSrc = readText("assets/js/core-app.js");
    if (!coreSrc.includes('addEventListener("pagehide"') || !coreSrc.includes("flushPendingTasbihPersistence()")) {
      errors.push("assets/js/core-app.js must flush pending Tasbih persistence on pagehide and visibilitychange");
    }

    resetWorshipHistory();
  } finally {
    coreHooks.computeWorshipStreaks = origComputeStreaks;
    globalThis.document = origDocument;
    globalThis.localStorage = origLocalStorage;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }

  return {
    name: "tasbih-tap-perf",
    ok: errors.length === 0,
    errors,
    summary: `25-tap burst: 0 innerHTML rebuilds, 0 sync storage writes, 0 redundant 90-day prunes, ${streakScanCalls} streak scan(s); stage/flush/preset/reset persistence verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateTasbihTapPerf();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
