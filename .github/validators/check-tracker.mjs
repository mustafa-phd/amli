import { runCli, readText, createAssert, runSourceChecks } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument, withMockEnv, createMockStorage } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/state.js";
import {
  coreHooks,
  state,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  EXCUSED_PAUSE_ACTIVE_KEY,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  normalizeQadaLedger,
  getQadaTotalCount
} from "../../assets/js/state.js";
import {
  addHijriDays,
  addHijriDateKeyDays,
  computeAutoHijriDate,
  computeWorshipStreaks,
  dismissToast,
  fmtTime,
  getHijriDateKey,
  formatHijriDateAr,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive,
  loadWorshipHistory,
  rehydrateWorshipHistoryInPlace,
  syncStationToWorshipHistory,
  recordWorshipDhikr,
  resetWorshipHistory,
  setHijriOffset,
  saveWorshipHistory,
  flushWorshipHistorySave
} from "../../assets/js/core-app.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import { isWorshipCacheValid, worshipCache } from "../../assets/js/worship-engine.js";
import {
  isTrackerPrayerTimesFresh,
  loadQadaLedger,
  renderTrackerChecklist,
  renderTrackerHistory,
  renderTrackerQada,
  getPendingQadaAccrual,
  selectTrackerDate,
  stepTrackerDate,
  bindTrackerDateNavHandlers,
  QADA_HIJRI_YEAR_DAYS,
  QADA_RAMADAN_DAYS,
  computeQadaCustomAddInput,
  computeQadaProjection,
  computeQadaCategoryProgress,
  openQadaModal,
  resetQadaLedger,
  undoQadaAction,
  adjustQadaCategory,
  applyQadaDurationCalculation,
  setQadaDailyPace,
  switchQadaTab,
  importQadaLedgerJson
} from "../../assets/js/pages/tracker.js";

const TRACKER_DOM_ELEMENTS = [
  ["trackerHistoryCard", "section"],
  ["trackerHistoryGrid", "div"],
  ["trackerHistoryRangeBtn", "button"],
  ["trackerCurrentStreakVal", "span"],
  ["trackerLongestStreakVal", "span"],
  ["trackerTodayDhikrVal", "span"],
  ["trackerChecklistCard", "section"],
  ["trackerChecklistTitle", "h2"],
  ["trackerChecklistTitleText", "span"],
  ["trackerTodayObligatoryBadge", "span"],
  ["trackerDateNav", "div"],
  ["trackerPrevDayBtn", "button"],
  ["trackerSelectedDateLabel", "span"],
  ["trackerPastDayBadge", "span", { hidden: true }],
  ["trackerNextDayBtn", "button", { disabled: true }],
  ["trackerReturnTodayBtn", "button", { hidden: true }],
  ["trackerObligatoryGrid", "div"],
  ["trackerQadaCard", "section"],
  ["qadaAccrualBanner", "div", { hidden: true }],
  ["qadaAccrualSummary", "p"],
  ["snack", "div"],
  ["snackIcon", "svg"],
  ["snackMsg", "span"],
  ["snackActionBtn", "button"],
  ["a11yStatus", "div"]
];

const QADA_DOM_ELEMENTS = [
  ["trackerQadaCard", "section"],
  ["qadaSummaryPill", "span"],
  ["qadaOverviewRow", "div"],
  ["qadaTotalRemainingVal", "span"],
  ["qadaOverallPercentVal", "span"],
  ["qadaAccrualBanner", "div", { hidden: true }],
  ["qadaAccrualSummary", "p"],
  ["qadaTabs", "div"],
  ["qadaTabManual", "button"],
  ["qadaTabCustom", "button"],
  ["qadaPanelManual", "div"],
  ["qadaPanelCustom", "div", { hidden: true }],
  ["qadaActionsRow", "div"],
  ["qadaLogDayBtn", "button"],
  ["qadaUndoBtn", "button"],
  ["qadaLedgerCategoryList", "div"],
  ["qadaCustomTypeGroup", "div"],
  ["qadaCustomTypePrayer", "button"],
  ["qadaCustomTypeFasting", "button"],
  ["qadaHijriWrap", "div", { hidden: true }],
  ["qadaHijriGrid", "div"],
  ["qadaCalcHijriYears", "input", { value: "0" }],
  ["qadaCalcRamadan", "input", { value: "0" }],
  ["qadaHijriHint", "p"],
  ["qadaCalcDays", "input", { value: "0" }],
  ["qadaCalcMonths", "input", { value: "0" }],
  ["qadaCalcYears", "input", { value: "0" }],
  ["qadaPaceWrap", "div"],
  ["qadaPaceInput", "input", { value: "1" }],
  ["qadaCalcError", "div", { hidden: true }],
  ["qadaCalcSubmitBtn", "button"],
  ["qadaCalcSubmitLabel", "span"],
  ["qadaProjectionBox", "div"],
  ["qadaProjectedDateVal", "span"],
  ["qadaProjectedDaysSub", "span"],
  ["qadaBackupRow", "div"],
  ["qadaImportBtn", "button"],
  ["qadaImportInput", "input"],
  ["qadaImportConfirmBox", "div", { hidden: true }],
  ["qadaImportError", "div", { hidden: true }],
  ["trackerQadaResetAskBtn", "button"],
  ["snack", "div", { hidden: true }],
  ["snackIcon", "svg"],
  ["snackMsg", "span"],
  ["snackActionBtn", "button", { hidden: true }],
  ["a11yStatus", "div"]
];

function makeValidBackup(overrides = {}) {
  return {
    version: 1,
    exportedAt: "2026-12-14T00:00:00.000Z",
    counts: { subh: 2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2, ayat: 0, fasting: 1 },
    baselines: { subh: 2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2, ayat: 0, fasting: 1 },
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: [],
    ...overrides
  };
}

function sumMap(obj) {
  return QADA_CATEGORY_IDS.reduce((acc, id) => acc + (obj?.[id] || 0), 0);
}

export async function validateTracker() {
  const { errors, assert } = createAssert();

  const ls1 = createMockStorage();
  const { doc: trackerDoc, byId } = createMockDocument({ elements: TRACKER_DOM_ELEMENTS });
  await withMockEnv(
    {
      globals: { document: trackerDoc, localStorage: ls1 },
      state: [
        "hijri", "hijriOffset", "worshipHistory", "stations",
        "coords", "location", "calcSettings",
        "historyRangeDays", "trackerSelectedDateKey", "renderedTabs",
        "dirtyTabs", "qadaLedger", "tasbih"
      ],
      cleanup() {
        worshipCache.key = "";
        try { dismissToast(); } catch {}
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
      }
    },
    async () => {
    const ls = ls1;
    const doc = trackerDoc;

    state.coords = { lat: 31.8356, lng: 47.1449 };
    state.location = { lat: 31.8356, lng: 47.1449, tz: "Asia/Baghdad", cityAr: "العمارة", source: "default" };
    state.hijriOffset = 0;

    const fixedNow = new Date();
    const todayHijri = computeAutoHijriDate(fixedNow);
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
    state.worshipHistory = {
      [todayKey]: {
        stations: Object.fromEntries(OBLIGATORY_PRAYER_IDS.map(id => [id, { done: true, steps: [] }])),
        dhikrTotal: 33,
        tasbihSessions: 1
      },
      [yesterdayKey]: {
        stations: {
          subh: { done: true, steps: [] },
          dhuhr: { done: true, steps: [] },
          asr: { done: true, steps: [] },
          maghrib: { done: true, steps: [] }
        },
        dhikrTotal: 0,
        tasbihSessions: 0
      }
    };
    saveWorshipHistory(fixedNow);

    // Enable Qada auto-accrual so yesterday's missing Isha triggers #qadaAccrualBanner
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    loadQadaLedger();

    // 1. Initial render on today
    bindTrackerDateNavHandlers();
    renderTrackerChecklist(fixedNow);
    renderTrackerHistory(fixedNow);
    renderTrackerQada(fixedNow);

    const gridHtml = byId.get("trackerHistoryGrid").innerHTML;
    const buttonMatches = gridHtml.match(/<button\s+type="button"\s+class="history-cell\s+sl[^"]*"/g) || [];
    assert(buttonMatches.length === 7, `Expected 7 interactive <button class="history-cell sl"> elements, got ${buttonMatches.length}`);
    assert(!gridHtml.includes('<div class="history-cell'), "History cells must be <button>, not <div>");
    assert(gridHtml.includes(`data-date-key="${todayKey}" aria-pressed="true"`), "Today cell must have aria-pressed=\"true\" by default");
    assert(gridHtml.includes(`data-date-key="${yesterdayKey}" aria-pressed="false"`), "Yesterday cell must have aria-pressed=\"false\" by default");
    assert(!/<button[^>]*class="history-cell[^"]*"[^>]*aria-label=/.test(gridHtml), "button.history-cell must NOT use overriding aria-label (WCAG 2.5.3 Label in Name)");
    assert(
      gridHtml.includes('class="history-day-lbl"') &&
      gridHtml.includes('class="history-date-num"') &&
      gridHtml.includes('class="history-dots" aria-hidden="true"') &&
      gridHtml.includes('class="history-count-lbl"') &&
      gridHtml.includes('<span class="sr-only">'),
      "button.history-cell must keep visible text, aria-hidden dots, and trailing .sr-only context span"
    );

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
    assert(
      byId.get("trackerHistoryGrid").innerHTML.includes(`data-date-key="${yesterdayKey}" aria-pressed="true"`),
      "Yesterday's history cell must stay highlighted after toggling prayer"
    );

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

    // 7. Static checks: tracker.html card order and v131 cache bust consistency
    const trackerHtml = readText("tracker.html");
    const idxHistory = trackerHtml.indexOf('id="trackerHistoryCard"');
    const idxChecklist = trackerHtml.indexOf('id="trackerChecklistCard"');
    const idxQada = trackerHtml.indexOf('id="trackerQadaCard"');
    assert(!trackerHtml.includes('id="trackerTasbihCard"'), "tracker.html must not render inline #trackerTasbihCard");
    assert(idxHistory > 0 && idxHistory < idxChecklist && idxChecklist < idxQada, "tracker.html must preserve card order with #trackerHistoryCard first");

    // 8. Fajr boundary refresh wiring in pages/tracker.js and post-Fajr Maghrib/Isha update in #trackerObligatoryGrid (v215)
    const trackerPageJs = readText("assets/js/pages/tracker.js");
    assert(
      trackerPageJs.includes("onVisible()") &&
      trackerPageJs.includes("onHidden()") &&
      trackerPageJs.includes('addEventListener("pagehide"') &&
      trackerPageJs.includes("isTrackerPrayerTimesFresh") &&
      trackerPageJs.includes("getSunsetBoundaries") &&
      trackerPageJs.includes("renderTrackerChecklist"),
      "assets/js/pages/tracker.js must register onVisible, onHidden, and pagehide hooks with Fajr boundary refresh"
    );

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
      assert(
        prevMaghribFmt !== currMaghribFmt && prevIshaFmt !== currIshaFmt,
        `London 2026-03-21 test requires Maghrib (${prevMaghribFmt} -> ${currMaghribFmt}) and Isha (${prevIshaFmt} -> ${currIshaFmt}) to differ across Fajr`
      );

      renderTrackerChecklist(preFajrNow);
      const getPrayerBtnHtml = id => byId.get("trackerObligatoryGrid").children.find(b => b.dataset.stationId === id)?.innerHTML || "";
      assert(getPrayerBtnHtml("maghrib").includes(prevMaghribFmt), `Pre-Fajr #trackerObligatoryGrid must show previous evening Maghrib (${prevMaghribFmt})`);
      assert(getPrayerBtnHtml("isha").includes(prevIshaFmt), `Pre-Fajr #trackerObligatoryGrid must show previous evening Isha (${prevIshaFmt})`);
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
        assert(getPrayerBtnHtml("maghrib").includes(laPrevMag), `Standalone LA DST pre-Fajr must show previous PST Maghrib (${laPrevMag})`);
        assert(getPrayerBtnHtml("isha").includes(laPrevIsha), `Standalone LA DST pre-Fajr must show previous PST Isha (${laPrevIsha})`);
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
        assert(getPrayerBtnHtml("maghrib").includes(prevMaghribFmt), `Standalone London pre-Fajr must show previous evening Maghrib (${prevMaghribFmt})`);
        assert(getPrayerBtnHtml("isha").includes(prevIshaFmt), `Standalone London pre-Fajr must show previous evening Isha (${prevIshaFmt})`);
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
  const { byId, doc } = createMockDocument({ elements: QADA_DOM_ELEMENTS });
  await withMockEnv(
    {
      globals: { document: doc, localStorage: ls2 },
      state: ["hijri", "worshipHistory", "qadaLedger", "location"],
      cleanup() {
        try { dismissToast(); } catch {}
      }
    },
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
    assert(
      byId.get("qadaHijriHint").textContent === "رمضان 30 يوم، وسنة تحسب رمضان + ايام فريضة",
      `Expected updated Fasting helper text in #qadaHijriHint, got: ${byId.get("qadaHijriHint").textContent}`
    );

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
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "",
      reconciledDates: []
    }));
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

    // 4g. coreHooks.getActiveTimeZone is registered and computeQadaProjection honors state.location.tz (v215)
    assert(typeof coreHooks.getActiveTimeZone === "function", "coreHooks.getActiveTimeZone must be registered as a function");
    state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
    const baghdadLedger = {
      counts: { subh: 1, dhuhr: 1, asr: 1, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      baselines: { subh: 1, dhuhr: 1, asr: 1, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    };
    const baghdadNow = new Date("2026-12-16T22:00:00Z"); // 2026-12-17 01:00 in Asia/Baghdad (+03:00)
    const baghdadProj = computeQadaProjection(baghdadLedger, baghdadNow);
    const projectedKey = baghdadProj.projectedDate
      ? TzDate.getCivilDateKey(baghdadProj.projectedDate, "Asia/Baghdad")
      : "";
    assert(
      projectedKey === "2026-12-18",
      `computeQadaProjection for Asia/Baghdad at 2026-12-16T22:00:00Z must project 2026-12-18, got ${projectedKey}`
    );
    }
  );

  }

  // Part 3: Qada ledger reset & undo
  {
  const ls = createMockStorage();
  withMockEnv({ globals: { localStorage: ls } }, () => {

    // 1. Resetting a populated ledger clears both counts and baselines, records undo snapshot, and preserves settings
    const populated = {
      counts: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, ayat: 0, fasting: 5 },
      baselines: { subh: 12, dhuhr: 12, asr: 12, maghrib: 12, isha: 12, ayat: 0, fasting: 5 },
      dailyPace: 3,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "1448-07-01",
      reconciledDates: ["1448-06-29", "1448-07-01"]
    };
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
    const completed = {
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, ayat: 0, fasting: 5 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    };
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
    const empty = {
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    };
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
        globals: { localStorage: excStorage, setTimeout: () => 1, clearTimeout: () => {} },
        state: ["coords", "location", "cityTimeZone", "calcSettings", "hijriOffset", "excusedPauseActive", "worshipHistory", "hijri", "trackerSelectedDateKey"],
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
        const { byId: excById, doc: excDoc } = createMockDocument({
          elements: [
            ["trackerChecklistCard", "section"], ["trackerChecklistTitleText", "span"],
            ["trackerSelectedDateLabel", "span"], ["trackerPastDayBadge", "span", { hidden: true }],
            ["trackerPrevDayBtn", "button"], ["trackerNextDayBtn", "button"],
            ["trackerReturnTodayBtn", "button", { hidden: true }], ["trackerExcusedBanner", "div", { hidden: true }],
            ["trackerObligatoryGrid", "div"], ["trackerTodayObligatoryBadge", "span"]
          ]
        });
        withMockEnv({ globals: { document: excDoc } }, () => {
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
        state.coords = { lat: 33.3152, lng: 44.3661 };
        state.cityTimeZone = "Asia/Baghdad";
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
      }
    );
  }

  return {
    name: "tracker",
    ok: errors.length === 0,
    errors,
    summary: "Tracker past-day navigation, prayer-time freshness, Qada zero-state/projections/strict import, Qada reset/undo, and excused-day pause/streak/accrual verified"
  };
}

await runCli(import.meta.url, validateTracker);
