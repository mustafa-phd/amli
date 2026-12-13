import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import { readAppJs, readHtmlPage, readSwJs } from "./helpers/app_sources.js";

const APP_JS = readAppJs();
const TRACKER_HTML = readHtmlPage("tracker.html");
const SW_JS = readSwJs();

function createQadaHarness() {
  const storage = new Map();
  const localStorageMock = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); }
  };

  const configStart = APP_JS.indexOf("const HIJRI_CONFIG = {");
  const configEnd = APP_JS.indexOf("const DOW_NAMES =");
  const utilStart = APP_JS.indexOf("/* Hijri Date Utilities */");
  const utilEnd = APP_JS.indexOf("/* Unified Progress & Completion Store */");
  const startDaily = APP_JS.indexOf("/* Daily Worship Completion Log");
  const endDaily = APP_JS.indexOf("/* Hijri Offset Control");
  const offsetStart = APP_JS.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = APP_JS.indexOf("function openHijriAdjustModal(");
  const qadaStart = APP_JS.indexOf("/* Qada Prayer & Fasting Ledger + Opt-in Auto-Accrual (#qadaModalRoot) */");
  const qadaEnd = APP_JS.indexOf("/* End Qada Prayer & Fasting Ledger */");

  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri Date Utilities");
  assert.ok(startDaily !== -1 && endDaily > startDaily, "Could not locate Daily Worship Completion Log");
  assert.ok(offsetStart !== -1 && offsetEnd > offsetStart, "Could not locate Hijri Offset Control");
  assert.ok(qadaStart !== -1 && qadaEnd > qadaStart, "Could not locate Qada Ledger block");

  const src = [
    APP_JS.slice(configStart, configEnd),
    APP_JS.slice(utilStart, utilEnd),
    APP_JS.slice(startDaily, endDaily),
    APP_JS.slice(offsetStart, offsetEnd),
    APP_JS.slice(qadaStart, qadaEnd)
  ].join("\n");

  const sandbox = {
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
    WORSHIP_HISTORY_KEY: "mafatih_worship_history",
    WORSHIP_HISTORY_MAX_DAYS: 90,
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    QADA_LEDGER_KEY: "mafatih_qada_ledger",
    QADA_AUTO_ACCRUAL_MAX_DAYS: 7,
    OBLIGATORY_SHORT_LABELS: { subh: "الصبح", dhuhr: "الظهر", asr: "العصر", maghrib: "المغرب", isha: "العشاء" },
    localStorage: localStorageMock,
    state: {
      hijriOffset: 0,
      hijri: { year: 1448, month: 7, day: 10 },
      dailyLog: {},
      worshipHistory: {},
      qadaLedger: null
    },
    $: () => null,
    $$: () => [],
    announceStatus: () => {},
    toast: () => {},
    hideAndMoveFocus: () => {},
    closeHeaderPopovers: () => {},
    dismissToast: () => {},
    setBackgroundInert: () => {},
    isAnyOverlayOpen: () => false,
    getDialogFocusables: () => []
  };

  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { sandbox, storage };
}

const plain = v => JSON.parse(JSON.stringify(v));

function makeCompleteDay() {
  return {
    stations: {
      subh: { done: true, steps: [0] },
      dhuhr: { done: true, steps: [0] },
      asr: { done: true, steps: [0] },
      maghrib: { done: true, steps: [0] },
      isha: { done: true, steps: [0] }
    },
    dhikrTotal: 0,
    tasbihSessions: 0
  };
}

test("tracker.html exposes compact Qada summary strip, accrual banner, and #qadaModalRoot dialog; sw.js bumps CACHE_NAME to v53+", () => {
  assert.match(TRACKER_HTML, /id="trackerQadaSummaryCard"/);
  assert.match(TRACKER_HTML, /id="openQadaModalBtn"[^>]*aria-haspopup="dialog"[^>]*aria-controls="qadaModalRoot"/);
  assert.match(TRACKER_HTML, /id="qadaAccrualBanner"[^>]*hidden/);
  assert.match(TRACKER_HTML, /id="qadaModalRoot"[^>]*hidden/);
  assert.match(TRACKER_HTML, /id="qadaModalDialog"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(TRACKER_HTML, /id="qadaAutoAccrualToggle"/);
  const swMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(swMatch && Number(swMatch[1]) >= 53, `Expected sw.js CACHE_NAME >= v53, got ${swMatch && swMatch[0]}`);
});

test("all 7 Twelver Shia Qada categories persist in mafatih_qada_ledger and survive reload, 90-day history pruning, and resetWorshipHistory", () => {
  const { sandbox, storage } = createQadaHarness();
  const now = new Date(2026, 11, 19, 10, 0, 0);

  // Corrupted storage falls back cleanly with autoAccrualEnabled=false
  storage.set("mafatih_qada_ledger", "{broken-json");
  const initial = plain(sandbox.loadQadaLedger());
  assert.equal(initial.autoAccrualEnabled, false);
  assert.equal(initial.lastReconciledDate, "");
  assert.deepEqual(initial.counts, {
    subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0
  });

  // Update all 7 categories and clamp at 0 on decrement
  sandbox.adjustQadaCount("subh", 3);
  sandbox.adjustQadaCount("subh", -1);
  sandbox.adjustQadaCount("dhuhr", 2);
  sandbox.adjustQadaCount("asr", 4);
  sandbox.adjustQadaCount("maghrib", 1);
  sandbox.adjustQadaCount("isha", 5);
  sandbox.adjustQadaCount("ayat", 2);
  sandbox.adjustQadaCount("fasting", 7);
  sandbox.adjustQadaCount("maghrib", -99); // clamps to 0

  const persisted = JSON.parse(storage.get("mafatih_qada_ledger"));
  assert.deepEqual(persisted.counts, {
    subh: 2, dhuhr: 2, asr: 4, maghrib: 0, isha: 5, ayat: 2, fasting: 7
  });

  const totals = plain(sandbox.getQadaTotals(persisted));
  assert.equal(totals.prayersTotal, 15);
  assert.equal(totals.fastingTotal, 7);

  // 90-day worship history pruning and resetWorshipHistory never touch mafatih_qada_ledger
  const todayHijri = sandbox.resolveHijriDate(now);
  const oldKey = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -95));
  storage.set("mafatih_worship_history", JSON.stringify({ [oldKey]: makeCompleteDay() }));
  sandbox.loadWorshipHistory(now);
  assert.deepEqual(plain(sandbox.state.worshipHistory), {});
  sandbox.resetWorshipHistory();

  sandbox.state.qadaLedger = null;
  const reloaded = plain(sandbox.loadQadaLedger());
  assert.deepEqual(reloaded.counts, persisted.counts);
});

test("bulk years/months/days calculator adds expected counts to 5 daily prayers and optional fasting", () => {
  const { sandbox, storage } = createQadaHarness();
  sandbox.loadQadaLedger();

  const preview = plain(sandbox.computeQadaBulkDelta({
    years: 1, months: 2, days: 5, includePrayers: true, includeFasting: true
  }));
  assert.equal(preview.perDailyPrayer, 365 + 60 + 5);
  assert.equal(preview.totalPrayersAdded, 430 * 5);
  assert.equal(preview.fastingDaysAdded, 30 + 60 + 5);

  const res = plain(sandbox.applyQadaBulkCalculation({
    years: 1, months: 2, days: 5, includePrayers: true, includeFasting: true
  }));
  assert.equal(res.applied, true);

  const saved = JSON.parse(storage.get("mafatih_qada_ledger"));
  assert.equal(saved.counts.subh, 430);
  assert.equal(saved.counts.dhuhr, 430);
  assert.equal(saved.counts.asr, 430);
  assert.equal(saved.counts.maghrib, 430);
  assert.equal(saved.counts.isha, 430);
  assert.equal(saved.counts.ayat, 0);
  assert.equal(saved.counts.fasting, 95);
});

test("opt-in auto-accrual stays silent when disabled, prompts for yesterday when enabled, increments once on Confirm, and marks reconciled on Dismiss", () => {
  const { sandbox, storage } = createQadaHarness();
  const now = new Date(2026, 11, 19, 10, 0, 0);
  const todayHijri = sandbox.resolveHijriDate(now);
  const yesterdayKey = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -1));
  const twoDaysAgoKey = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -2));

  const history = {
    [twoDaysAgoKey]: makeCompleteDay(),
    [yesterdayKey]: {
      stations: {
        subh: { done: true, steps: [0] },
        dhuhr: { done: true, steps: [0] },
        asr: { done: true, steps: [0] },
        maghrib: { done: true, steps: [0] }
        // isha unchecked
      },
      dhikrTotal: 34,
      tasbihSessions: 0
    }
  };
  sandbox.state.worshipHistory = history;
  storage.set("mafatih_worship_history", JSON.stringify(history));
  const beforeHistoryJson = storage.get("mafatih_worship_history");

  // Default autoAccrualEnabled=false -> no prompt
  sandbox.loadQadaLedger();
  const offPending = plain(sandbox.getPendingQadaAccrual(history, sandbox.state.qadaLedger, now));
  assert.equal(offPending.items.length, 0);

  // Enable autoAccrualEnabled -> detects yesterday's unchecked isha
  sandbox.setQadaAutoAccrualEnabled(true);
  const onPending = plain(sandbox.getPendingQadaAccrual(history, sandbox.state.qadaLedger, now));
  assert.equal(onPending.items.length, 1);
  assert.equal(onPending.items[0].dateKey, yesterdayKey);
  assert.deepEqual(onPending.items[0].missed, ["isha"]);

  // Confirm adds 1 isha and marks yesterday reconciled
  const confirmRes = plain(sandbox.reconcilePendingQadaAccrual("confirm", history, now));
  assert.equal(confirmRes.applied, 1);
  assert.equal(sandbox.state.qadaLedger.counts.isha, 1);
  assert.equal(sandbox.state.qadaLedger.lastReconciledDate, yesterdayKey);
  assert.ok(sandbox.state.qadaLedger.reconciledDates.includes(yesterdayKey));

  // Reloading never double-counts the same day
  sandbox.state.qadaLedger = null;
  sandbox.loadQadaLedger();
  const afterReloadPending = plain(sandbox.getPendingQadaAccrual(history, sandbox.state.qadaLedger, now));
  assert.equal(afterReloadPending.items.length, 0);

  // Next day: missed subh & asr, Dismiss marks reconciled without adding debt
  const tomorrowNow = new Date(2026, 11, 20, 10, 0, 0);
  const tomorrowHijri = sandbox.resolveHijriDate(tomorrowNow);
  const nextYesterdayKey = sandbox.getHijriDateKey(sandbox.addHijriDays(tomorrowHijri, -1));
  history[nextYesterdayKey] = {
    stations: {
      dhuhr: { done: true, steps: [0] },
      maghrib: { done: true, steps: [0] },
      isha: { done: true, steps: [0] }
    },
    dhikrTotal: 0,
    tasbihSessions: 0
  };
  const nextPending = plain(sandbox.getPendingQadaAccrual(history, sandbox.state.qadaLedger, tomorrowNow));
  assert.equal(nextPending.items.length, 1);
  assert.deepEqual(nextPending.items[0].missed, ["subh", "asr"]);

  const dismissRes = plain(sandbox.reconcilePendingQadaAccrual("dismiss", history, tomorrowNow));
  assert.equal(dismissRes.applied, 0);
  assert.equal(sandbox.state.qadaLedger.counts.subh, 0);
  assert.equal(sandbox.state.qadaLedger.counts.asr, 0);
  assert.equal(sandbox.state.qadaLedger.counts.isha, 1);
  assert.equal(sandbox.state.qadaLedger.lastReconciledDate, nextYesterdayKey);
  assert.equal(plain(sandbox.getPendingQadaAccrual(history, sandbox.state.qadaLedger, tomorrowNow)).items.length, 0);

  // Verify mafatih_worship_history and computeWorshipStreaks are completely unaffected
  assert.equal(storage.get("mafatih_worship_history"), beforeHistoryJson);
  const streaks = plain(sandbox.computeWorshipStreaks({ [twoDaysAgoKey]: makeCompleteDay(), [yesterdayKey]: makeCompleteDay() }, now));
  assert.equal(streaks.currentStreak, 2);
});

test("auto-accrual backfill scan is capped at 7 days when lastReconciledDate is older than a week", () => {
  const { sandbox } = createQadaHarness();
  const now = new Date(2026, 11, 19, 10, 0, 0);
  const todayHijri = sandbox.resolveHijriDate(now);
  const twentyDaysAgo = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -20));

  sandbox.loadQadaLedger();
  sandbox.state.qadaLedger.autoAccrualEnabled = true;
  sandbox.state.qadaLedger.lastReconciledDate = twentyDaysAgo;
  sandbox.state.qadaLedger.reconciledDates = [twentyDaysAgo];

  const pending = plain(sandbox.getPendingQadaAccrual({}, sandbox.state.qadaLedger, now));
  assert.equal(pending.items.length, 7, "Backfill scan must be capped to at most 7 past days");
  const expectedOldest = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -7));
  const expectedNewest = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -1));
  assert.equal(pending.items[0].dateKey, expectedOldest);
  assert.equal(pending.items[6].dateKey, expectedNewest);
});
