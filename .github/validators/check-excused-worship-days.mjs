#!/usr/bin/env node
/**
 * Batch 9 Deliverable 6 Validator: Excused-day worship pause, streak bridging,
 * Qada auto-accrual skipping, and v1 backup compatibility.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  OBLIGATORY_PRAYER_IDS,
  EXCUSED_PAUSE_ACTIVE_KEY,
  WORSHIP_HISTORY_KEY,
  normalizeQadaLedger
} from "../../assets/js/state.js";
import {
  addHijriDays,
  getHijriDateKey,
  computeWorshipStreaks,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive,
  loadWorshipHistory,
  syncStationToWorshipHistory,
  recordWorshipDhikr
} from "../../assets/js/core-app.js";
import { getPendingQadaAccrual, renderTrackerChecklist } from "../../assets/js/tracker-tasbih.js";

function fullDayEntry() {
  const stations = {};
  for (const pid of OBLIGATORY_PRAYER_IDS) {
    stations[pid] = { done: true, steps: {} };
  }
  return { stations, dhikrCount: 0, tasbihSessions: 0, fasting: "fasted" };
}

export async function validateExcusedWorshipDays() {
  const { errors, assert } = createAssert();

  const trackerHtml = readText("tracker.html");
  const trackerCss = readText("assets/css/tracker.css");
  const backupJs = readText("assets/js/backup.js");

  assert(trackerHtml.includes('id="trackerExcusedPauseToggle"'), "tracker.html must include #trackerExcusedPauseToggle");
  assert(
    !trackerHtml.includes('id="trackerDayExcusedBtn"') && !trackerHtml.includes('id="trackerDayExcusedBar"'),
    "tracker.html must not render duplicate #trackerDayExcusedBtn inside #trackerChecklistCard"
  );
  assert(
    !trackerHtml.includes('id="trackerNawafilDetails"') &&
    !trackerHtml.includes('id="trackerMafatihDetails"') &&
    !trackerHtml.includes("النوافل والأعمال اليومية") &&
    !trackerHtml.includes("أعمال مفاتيح الجنان"),
    "tracker.html #trackerChecklistCard must not render Nawafil or Mafatih subsections"
  );
  assert(trackerHtml.includes('id="trackerExcusedBanner"'), "tracker.html must include #trackerExcusedBanner");
  assert(trackerHtml.includes("صيام") && trackerHtml.includes("يدوياً"), "tracker.html excused banner must explain Ja'fari fasting Qada rule");
  assert(trackerCss.includes(".history-cell.is-excused"), "tracker.css must style .history-cell.is-excused");
  assert(backupJs.includes("BACKUP_SCHEMA_VERSION = 1"), "Backup schema version must remain 1");
  assert(backupJs.includes(`"${EXCUSED_PAUSE_ACTIVE_KEY}"`), "backup.js must allow mafatih_excused_pause_active");

  const storage = createMockStorage();

  withMockEnv({ globals: { localStorage: storage } }, () => {
    const now = new Date(2026, 2, 10, 12, 0, 0);
    const todayHijri = coreHooks.resolveHijriDate(now);
    const keyOf = offset => getHijriDateKey(addHijriDays(todayHijri, offset));

    // Scenario A: 2 complete days (-4, -3), 2 excused days (-2, -1), 1 complete day (0) -> currentStreak = 3, longestStreak = 3
    const hist = {
      [keyOf(-4)]: fullDayEntry(),
      [keyOf(-3)]: fullDayEntry(),
      [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(0)]: fullDayEntry()
    };
    const sA = computeWorshipStreaks(hist, now);
    assert(sA.currentStreak === 3, `Expected bridged currentStreak=3, got ${sA.currentStreak}`);
    assert(sA.longestStreak === 3, `Expected bridged longestStreak=3, got ${sA.longestStreak}`);

    // Scenario B: All days excused -> streaks stay 0 (excused days bridge but never inflate)
    const allExcused = {
      [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(0)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true }
    };
    const sB = computeWorshipStreaks(allExcused, now);
    assert(sB.currentStreak === 0 && sB.longestStreak === 0, `Excused-only days must not inflate streaks (got ${sB.currentStreak}/${sB.longestStreak})`);

    // Scenario C: Unexcused gap breaks streak
    const withGap = {
      [keyOf(-3)]: fullDayEntry(),
      [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0 }, // unexcused miss
      [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(0)]: fullDayEntry()
    };
    const sC = computeWorshipStreaks(withGap, now);
    assert(sC.currentStreak === 1, `Unexcused gap must break currentStreak to 1, got ${sC.currentStreak}`);

    // Scenario D: getPendingQadaAccrual skips excused days
    const ledger = normalizeQadaLedger({ autoAccrualEnabled: true });
    const pending = getPendingQadaAccrual(hist, ledger, now);
    assert(!pending.dateKeys.includes(keyOf(-1)) && !pending.dateKeys.includes(keyOf(-2)), "getPendingQadaAccrual must skip excused days");

    // Scenario E: setWorshipDayExcused & setExcusedPauseActive
    state.worshipHistory = {};
    state.hijri = todayHijri;
    const todayKey = keyOf(0);
    setWorshipDayExcused(todayKey, true);
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "setWorshipDayExcused(today, true) must mark day excused");
    setWorshipDayExcused(todayKey, false);
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "setWorshipDayExcused(today, false) must unmark day");

    setExcusedPauseActive(true, now);
    assert(state.excusedPauseActive === true && storage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === "1", "setExcusedPauseActive(true) must persist '1'");
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "Enabling excused pause must mark today excused");
    setExcusedPauseActive(false, now);
    assert(state.excusedPauseActive === false && storage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === null, "setExcusedPauseActive(false) must clear storage key");
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "Disabling excused pause must clear today's excused mark");

    // Scenario E2 (v200): Disabling excused pause hides #trackerExcusedBanner while preserving historical excused days & streak bridging
    state.worshipHistory = {
      [keyOf(-2)]: fullDayEntry(),
      [keyOf(-1)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true }
    };
    state.trackerSelectedDateKey = null;
    const { byId, doc } = createMockDocument({
      elements: [
        ["trackerChecklistCard", "section"],
        ["trackerChecklistTitleText", "span"],
        ["trackerSelectedDateLabel", "span"],
        ["trackerPastDayBadge", "span", { hidden: true }],
        ["trackerPrevDayBtn", "button"],
        ["trackerNextDayBtn", "button"],
        ["trackerReturnTodayBtn", "button", { hidden: true }],
        ["trackerExcusedBanner", "div", { hidden: true }],
        ["trackerObligatoryGrid", "div"],
        ["trackerTodayObligatoryBadge", "span"]
      ]
    });
    withMockEnv({ globals: { document: doc } }, () => {
      setExcusedPauseActive(true, now);
      renderTrackerChecklist(now);
      assert(byId.get("trackerExcusedBanner").hidden === false, "Enabling excused pause must show #trackerExcusedBanner");

      setExcusedPauseActive(false, now);
      renderTrackerChecklist(now);
      assert(byId.get("trackerExcusedBanner").hidden === true, "Disabling excused pause must immediately hide #trackerExcusedBanner");
      assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "Today must no longer be marked excused after disabling pause");
      assert(isWorshipDayExcused(state.worshipHistory, keyOf(-1)) === true, "Historical excused day must be preserved after disabling pause");
      const streakAfterOff = computeWorshipStreaks(state.worshipHistory, now);
      assert(streakAfterOff.currentStreak === 1, `Historical excused day must still bridge streak=1 after disabling pause, got ${streakAfterOff.currentStreak}`);
    });

    // Scenario F (v186): loadWorshipHistory backfills skipped days while excused pause is active
    storage.clear();
    const skippedHist = {
      [keyOf(-4)]: fullDayEntry(),
      [keyOf(-3)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true }
    };
    storage.setItem(WORSHIP_HISTORY_KEY, JSON.stringify(skippedHist));
    storage.setItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
    state.worshipHistory = {};
    loadWorshipHistory(now);
    for (const off of [-3, -2, -1, 0]) {
      assert(isWorshipDayExcused(state.worshipHistory, keyOf(off)) === true, `loadWorshipHistory must backfill skipped paused day offset ${off} as excused`);
    }
    const bridgedAfterSkip = computeWorshipStreaks(state.worshipHistory, now);
    assert(bridgedAfterSkip.currentStreak === 1, `Backfilled skipped excused days must preserve streak=1, got ${bridgedAfterSkip.currentStreak}`);
    const pendingAfterSkip = getPendingQadaAccrual(state.worshipHistory, ledger, now);
    assert(
      !pendingAfterSkip.dateKeys.includes(keyOf(-2)) && !pendingAfterSkip.dateKeys.includes(keyOf(-1)),
      "Backfilled skipped excused days must not accrue false Qada"
    );

    // Scenario G (v186): syncStationToWorshipHistory & recordWorshipDhikr must not delete excused day records
    syncStationToWorshipHistory(todayKey, "subh", { done: true, steps: [] }, now);
    syncStationToWorshipHistory(todayKey, "subh", null, now);
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "syncStationToWorshipHistory clearing last station must preserve excused flag");
    recordWorshipDhikr(0, false, now, { flush: true });
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "recordWorshipDhikr(0) cleanup must preserve excused flag");
  });

  return {
    name: "excused-worship-days",
    ok: errors.length === 0,
    summary: "Excused-day worship pause, streak bridging (0 inflation), Qada accrual skipping, and v1 backup compatibility verified",
    errors
  };
}

await runCli(import.meta.url, validateExcusedWorshipDays);
