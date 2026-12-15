#!/usr/bin/env node
/**
 * Batch 9 Deliverable 6 Validator: Excused-day worship pause, streak bridging,
 * Qada auto-accrual skipping, and v1 backup compatibility.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  OBLIGATORY_PRAYER_IDS,
  EXCUSED_PAUSE_ACTIVE_KEY,
  normalizeQadaLedger
} from "../../assets/js/state.js";
import {
  addHijriDays,
  getHijriDateKey,
  computeWorshipStreaks,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive
} from "../../assets/js/core-app.js";
import { getPendingQadaAccrual } from "../../assets/js/tracker-tasbih.js";

function fullDayEntry() {
  const stations = {};
  for (const pid of OBLIGATORY_PRAYER_IDS) {
    stations[pid] = { done: true, steps: {} };
  }
  return { stations, dhikrCount: 0, tasbihSessions: 0 };
}

export async function validateExcusedWorshipDays() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const trackerHtml = readText("tracker.html");
  const trackerCss = readText("assets/css/tracker.css");
  const backupJs = readText("assets/js/backup.js");

  assert(trackerHtml.includes('id="trackerExcusedPauseToggle"'), "tracker.html must include #trackerExcusedPauseToggle");
  assert(trackerHtml.includes('id="trackerDayExcusedBtn"'), "tracker.html must include #trackerDayExcusedBtn");
  assert(trackerHtml.includes('id="trackerExcusedBanner"'), "tracker.html must include #trackerExcusedBanner");
  assert(trackerHtml.includes("صيام") && trackerHtml.includes("يدوياً"), "tracker.html excused banner must explain Ja'fari fasting Qada rule");
  assert(trackerCss.includes(".history-cell.is-excused"), "tracker.css must style .history-cell.is-excused");
  assert(backupJs.includes("BACKUP_SCHEMA_VERSION = 1"), "Backup schema version must remain 1");
  assert(backupJs.includes(`"${EXCUSED_PAUSE_ACTIVE_KEY}"`), "backup.js must allow mafatih_excused_pause_active");

  const prevStorage = globalThis.localStorage;
  const storage = createMockStorage();
  globalThis.localStorage = storage;

  try {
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

    setExcusedPauseActive(true);
    assert(state.excusedPauseActive === true && storage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === "1", "setExcusedPauseActive(true) must persist '1'");
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "Enabling excused pause must mark today excused");
    setExcusedPauseActive(false);
    assert(state.excusedPauseActive === false && storage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === null, "setExcusedPauseActive(false) must clear storage key");
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }

  return {
    name: "excused-worship-days",
    ok: errors.length === 0,
    summary: "Excused-day worship pause, streak bridging (0 inflation), Qada accrual skipping, and v1 backup compatibility verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateExcusedWorshipDays();
  if (!res.ok) {
    console.error("[FAIL] excused-worship-days:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`[PASS] excused-worship-days: ${res.summary}`);
}
