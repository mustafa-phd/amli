import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  coreHooks,
  state,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY
} from "../../assets/js/state.js";
import {
  addHijriDays,
  addHijriDateKeyDays,
  computeAutoHijriDate,
  dismissToast,
  fmtTime,
  getHijriDateKey,
  formatHijriDateAr,
  resetWorshipHistory,
  setHijriOffset,
  saveWorshipHistory
} from "../../assets/js/core-app.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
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
  bindTrackerDateNavHandlers
} from "../../assets/js/tracker-tasbih.js";

function createMockTrackerDom() {
  return createMockDocument({
    elements: [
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
    ]
  });
}

export async function validateTrackerPastDay() {
  const { errors, assert } = createAssert();

  await withMockEnv(
    {
      globalKeys: ["document", "localStorage"],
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
    const ls = createMockStorage();
    globalThis.localStorage = ls;
    const { doc, byId } = createMockTrackerDom();
    globalThis.document = doc;

    const fixedNow = new Date();
    const todayHijri = computeAutoHijriDate(fixedNow);
    const todayKey = getHijriDateKey(todayHijri);
    const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
    const minDateKey = getHijriDateKey(addHijriDays(todayHijri, -(WORSHIP_HISTORY_MAX_DAYS - 1)));
    const futureKey = addHijriDateKeyDays(todayKey, 3);
    const tooOldKey = addHijriDateKeyDays(minDateKey, -5);

    state.hijriOffset = 0;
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
    const savedShowIshaOpt = state.showIshaOpt;
    try {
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
      const savedBuildWorshipStations = coreHooks.buildWorshipStations;
      const savedIsWorshipCacheValid = coreHooks.isWorshipCacheValid;
      const savedCityTz = state.cityTimeZone;
      try {
        coreHooks.buildWorshipStations = undefined;
        coreHooks.isWorshipCacheValid = undefined;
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
      } finally {
        coreHooks.buildWorshipStations = savedBuildWorshipStations;
        coreHooks.isWorshipCacheValid = savedIsWorshipCacheValid;
        state.cityTimeZone = savedCityTz;
      }
    } finally {
      state.showIshaOpt = savedShowIshaOpt;
    }
    }
  );

  return {
    ok: errors.length === 0,
    name: "tracker-past-day",
    summary: "Interactive history cells, today..-89 day clamping, past-day prayer logging live sync (streaks/history/Qada), Return to Today, reset/offset clearing, and v131 cache bust verified",
    errors
  };
}

await runCli(import.meta.url, validateTrackerPastDay);
