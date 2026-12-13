import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import { readAppJs, readHtmlPage, readSwJs, readStylesCss } from "./helpers/app_sources.js";

const APP_JS = readAppJs();
const TRACKER_HTML = readHtmlPage("tracker.html");
const SW_JS = readSwJs();
const STYLES_CSS = readStylesCss();

function createQadaHarness() {
  const storage = new Map();
  const announcements = [];
  const toasts = [];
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
  const dailyStart = APP_JS.indexOf("/* Daily Worship Completion Log");
  const dailyEnd = APP_JS.indexOf("/* Hijri Offset Control");
  const qadaStart = APP_JS.indexOf("/* Qada Ledger & Daily Repayment Planner */");
  const qadaEnd = APP_JS.indexOf("/* My Library Tab (#tab-library) */");

  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri Date Utilities");
  assert.ok(dailyStart !== -1 && dailyEnd > dailyStart, "Could not locate Daily Worship Completion Log");
  assert.ok(qadaStart !== -1 && qadaEnd > qadaStart, "Could not locate Qada Ledger block");

  const configBlock = APP_JS.slice(configStart, configEnd);
  const utilBlock = APP_JS.slice(utilStart, utilEnd);
  const dailyBlock = APP_JS.slice(dailyStart, dailyEnd);
  const qadaBlock = APP_JS.slice(qadaStart, qadaEnd);

  const sandbox = {
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
    WORSHIP_HISTORY_KEY: "mafatih_worship_history",
    WORSHIP_HISTORY_MAX_DAYS: 90,
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    QADA_LEDGER_KEY: "mafatih_qada_ledger",
    QADA_CATEGORIES: ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"],
    QADA_RECENT_LOG_MAX: 20,
    QADA_DAILY_PACE_MIN: 1,
    QADA_DAILY_PACE_MAX: 5,
    QADA_MAX_COUNT: 1000000,
    localStorage: localStorageMock,
    state: {
      hijriOffset: 0,
      hijri: { year: 1448, month: 7, day: 3 },
      dailyLog: {},
      worshipHistory: {},
      qadaLedger: null
    },
    $: () => null,
    $$: () => [],
    announceStatus: msg => announcements.push(msg),
    toast: msg => toasts.push(msg)
  };

  vm.createContext(sandbox);
  vm.runInContext(`${configBlock}\n${utilBlock}\n${dailyBlock}\n${qadaBlock}`, sandbox);
  return { sandbox, storage, announcements, toasts };
}

const plain = v => JSON.parse(JSON.stringify(v));

test("sw.js bumps CACHE_NAME to v53+ and tracker.html renders #trackerQadaCard with planner and backup controls", () => {
  const m = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 53, `Expected CACHE_NAME >= v53, got v${m[1]}`);

  assert.match(TRACKER_HTML, /id="trackerQadaCard"/);
  assert.match(TRACKER_HTML, /id="qadaCategoryList"/);
  assert.match(TRACKER_HTML, /id="qadaLogDayBtn"/);
  assert.match(TRACKER_HTML, /id="qadaUndoBtn"/);
  assert.match(TRACKER_HTML, /id="qadaPlannerDetails"/);
  assert.match(TRACKER_HTML, /id="qadaEstYears"/);
  assert.match(TRACKER_HTML, /id="qadaEstMonths"/);
  assert.match(TRACKER_HTML, /id="qadaEstDays"/);
  assert.match(TRACKER_HTML, /id="qadaEstFastingMonths"/);
  assert.match(TRACKER_HTML, /id="qadaPaceGroup"/);
  assert.match(TRACKER_HTML, /id="qadaExportBtn"/);
  assert.match(TRACKER_HTML, /id="qadaImportBtn"/);
  assert.match(TRACKER_HTML, /id="qadaImportInput"/);
  assert.match(TRACKER_HTML, /id="qadaImportError"[^>]*role="alert"/);
  assert.match(STYLES_CSS, /\.qada-progress-fill\b/);
});

test("Qada ledger tracks all seven Twelver Shia categories and handles corrupted localStorage cleanly", () => {
  const { sandbox, storage } = createQadaHarness();
  storage.set("mafatih_qada_ledger", "{invalid-json");
  const loaded = plain(sandbox.loadQadaLedger());
  assert.deepEqual(Object.keys(loaded.counts), ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"]);
  assert.deepEqual(Object.keys(loaded.baselines), ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"]);
  assert.equal(loaded.dailyPace, 1);
  assert.deepEqual(loaded.recentLog, []);
});

test("Bulk estimator updates counts and baselines, calculates projected completion date from max obligatory prayer / dailyPace", () => {
  const { sandbox, storage } = createQadaHarness();
  sandbox.loadQadaLedger();
  const now = new Date(2026, 11, 13, 10, 0, 0); // 2026-12-13

  // 2 years (730) + 1 month (30) + 5 days = 765 prayer days, 2 Ramadan months = 60 fasting days, pace = 2
  const res = plain(sandbox.applyQadaEstimator({
    years: 2,
    months: 1,
    days: 5,
    fastingMonths: 2,
    dailyPace: 2
  }, now));
  assert.equal(res.ok, true);
  assert.equal(res.prayerDays, 765);
  assert.equal(res.fastingDays, 60);

  const saved = JSON.parse(storage.get("mafatih_qada_ledger"));
  for (const id of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.equal(saved.counts[id], 765);
    assert.equal(saved.baselines[id], 765);
  }
  assert.equal(saved.counts.fasting, 60);
  assert.equal(saved.baselines.fasting, 60);
  assert.equal(saved.counts.ayat, 0);
  assert.equal(saved.dailyPace, 2);

  // Max obligatory = 765, pace = 2 -> ceil(765 / 2) = 383 days
  const proj = sandbox.computeQadaProjection(saved, now);
  assert.equal(proj.maxObligatoryRemaining, 765);
  assert.equal(proj.daysNeeded, 383);
  assert.equal(proj.overallPercent, 0);
  const expectedFinish = new Date(2026, 11, 13 + 383);
  assert.equal(proj.projectedDate.getFullYear(), expectedFinish.getFullYear());
  assert.equal(proj.projectedDate.getMonth(), expectedFinish.getMonth());
  assert.equal(proj.projectedDate.getDate(), expectedFinish.getDate());

  // Increasing ayat/fasting above obligatory count does NOT change obligatory projection formula
  sandbox.adjustQadaCategory("ayat", 1, now);
  const projAfterAyat = sandbox.computeQadaProjection(sandbox.state.qadaLedger, now);
  assert.equal(projAfterAyat.maxObligatoryRemaining, 765);
  assert.equal(projAfterAyat.daysNeeded, 383);
});

test("Log 1 Qada Day decrements all five obligatory prayers by 1, appends 1 recentLog entry, and Undo restores exact state", () => {
  const { sandbox, storage } = createQadaHarness();
  sandbox.loadQadaLedger();
  const now = new Date(2026, 11, 13, 10, 0, 0);

  sandbox.applyQadaEstimator({ years: 0, months: 0, days: 10, fastingMonths: 1, dailyPace: 1 }, now);
  sandbox.adjustQadaCategory("ayat", 1, now);
  assert.equal(sandbox.state.qadaLedger.recentLog.length, 2);

  const ok = sandbox.logQadaDay(now);
  assert.equal(ok, true);
  assert.equal(sandbox.state.qadaLedger.recentLog.length, 3);
  assert.equal(sandbox.state.qadaLedger.recentLog[2].type, "qada_day");

  const afterLog = JSON.parse(storage.get("mafatih_qada_ledger"));
  for (const id of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.equal(afterLog.counts[id], 9);
    assert.equal(afterLog.baselines[id], 10);
    assert.equal(sandbox.computeQadaCategoryProgress(afterLog.counts[id], afterLog.baselines[id]).percent, 10);
  }
  assert.equal(afterLog.counts.ayat, 1);
  assert.equal(afterLog.counts.fasting, 30);

  // Undo restores all 5 obligatory prayers to 10
  const undone = plain(sandbox.undoQadaAction());
  assert.equal(undone.type, "qada_day");
  const afterUndo = JSON.parse(storage.get("mafatih_qada_ledger"));
  for (const id of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.equal(afterUndo.counts[id], 10);
  }
  assert.equal(afterUndo.recentLog.length, 2);
});

test("recentLog is strictly capped at 20 entries and steppers clamp at 0", () => {
  const { sandbox } = createQadaHarness();
  sandbox.loadQadaLedger();

  // Decrementing from 0 is a no-op
  assert.equal(sandbox.adjustQadaCategory("subh", -1), false);
  assert.equal(sandbox.state.qadaLedger.recentLog.length, 0);

  // Perform 30 increments -> recentLog stays capped at 20
  for (let i = 0; i < 30; i++) {
    assert.equal(sandbox.adjustQadaCategory("subh", 1), true);
  }
  assert.equal(sandbox.state.qadaLedger.counts.subh, 30);
  assert.equal(sandbox.state.qadaLedger.baselines.subh, 30);
  assert.equal(sandbox.state.qadaLedger.recentLog.length, 20);
});

test("JSON export and import round-trip restores exact counts, baselines, and dailyPace", () => {
  const { sandbox, storage } = createQadaHarness();
  sandbox.loadQadaLedger();
  const now = new Date(2026, 11, 13, 12, 0, 0);

  sandbox.applyQadaEstimator({ years: 1, months: 2, days: 3, fastingMonths: 1, dailyPace: 3 }, now);
  sandbox.adjustQadaCategory("ayat", 1, now);
  sandbox.logQadaDay(now);

  const expectedCounts = plain(sandbox.state.qadaLedger.counts);
  const expectedBaselines = plain(sandbox.state.qadaLedger.baselines);
  const expectedPace = sandbox.state.qadaLedger.dailyPace;

  const { filename, json } = sandbox.exportQadaLedgerJson(now);
  assert.equal(filename, "mafatih-qada-ledger-2026-12-13.json");

  // Clear ledger and re-import
  storage.delete("mafatih_qada_ledger");
  sandbox.loadQadaLedger();
  assert.equal(sandbox.state.qadaLedger.counts.subh, 0);

  const imported = plain(sandbox.importQadaLedgerJson(json));
  assert.equal(imported.ok, true);
  assert.deepEqual(plain(sandbox.state.qadaLedger.counts), expectedCounts);
  assert.deepEqual(plain(sandbox.state.qadaLedger.baselines), expectedBaselines);
  assert.equal(sandbox.state.qadaLedger.dailyPace, expectedPace);
});

test("Strict JSON import validation rejects malformed, negative, unknown-key, and wrong-type payloads without mutating existing data", () => {
  const { sandbox, storage } = createQadaHarness();
  sandbox.loadQadaLedger();
  sandbox.applyQadaEstimator({ years: 0, months: 0, days: 25, fastingMonths: 1, dailyPace: 2 });
  const beforeSnapshot = storage.get("mafatih_qada_ledger");

  const validBase = JSON.parse(sandbox.serializeQadaLedgerBackup());
  const badPayloads = [
    "{broken-json",
    "[]",
    JSON.stringify({ ...validBase, unknownField: 123 }),
    JSON.stringify({ ...validBase, counts: { ...validBase.counts, subh: -1 } }),
    JSON.stringify({ ...validBase, counts: { ...validBase.counts, subh: 1.5 } }),
    JSON.stringify({ ...validBase, counts: { ...validBase.counts, subh: "10" } }),
    JSON.stringify({ ...validBase, counts: { ...validBase.counts, extraCat: 5 } }),
    JSON.stringify({ ...validBase, baselines: { ...validBase.baselines, fasting: -3 } }),
    JSON.stringify({ ...validBase, dailyPace: 0 }),
    JSON.stringify({ ...validBase, dailyPace: 6 }),
    JSON.stringify({ ...validBase, recentLog: "not-an-array" })
  ];

  for (const payload of badPayloads) {
    const res = plain(sandbox.importQadaLedgerJson(payload));
    assert.equal(res.ok, false, `Expected payload to be rejected: ${payload}`);
    assert.ok(typeof res.error === "string" && /[\u0600-\u06FF]/.test(res.error), `Expected Arabic error message, got: ${res.error}`);
    assert.equal(storage.get("mafatih_qada_ledger"), beforeSnapshot, "Existing ledger must remain unchanged on failed import");
  }
});

test("pruneWorshipHistory and resetWorshipHistory leave mafatih_qada_ledger completely untouched", () => {
  const { sandbox, storage } = createQadaHarness();
  sandbox.loadQadaLedger();
  const now = new Date(2026, 11, 13, 10, 0, 0);

  sandbox.applyQadaEstimator({ years: 2, months: 0, days: 0, fastingMonths: 1, dailyPace: 2 }, now);
  const qadaBefore = storage.get("mafatih_qada_ledger");

  // Seed worship history and run prune + reset
  storage.set("mafatih_worship_history", JSON.stringify({
    "1448-07-03": { stations: { subh: { done: true, steps: [0] } }, dhikrTotal: 100, tasbihSessions: 1 }
  }));
  sandbox.loadWorshipHistory(now);
  sandbox.pruneWorshipHistory(sandbox.state.worshipHistory, now);
  sandbox.resetWorshipHistory();

  assert.equal(storage.get("mafatih_worship_history"), undefined);
  assert.equal(storage.get("mafatih_qada_ledger"), qadaBefore);
  assert.equal(sandbox.state.qadaLedger.counts.subh, 730);
  assert.equal(sandbox.state.qadaLedger.counts.fasting, 30);
});
