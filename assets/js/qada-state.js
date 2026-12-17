// On-demand ES module: Qada ledger constants, normalizers, and totals (split from state.js).
import {
  coreHooks,
  state,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  isPlainRecord
} from "./state.js";

const ISO_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const QADA_CATEGORY_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"];
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);
const QADA_RECENT_LOG_MAX = 20;
const QADA_MAX_RECONCILED_DATES = 120;
const QADA_DAILY_PACE_MIN = 1;
const QADA_DAILY_PACE_MAX = 5;
const QADA_MAX_COUNT = 1000000;
const QADA_AUTO_ACCRUAL_MAX_DAYS = 7;

function isSafeQadaInt(val) {
  return Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
}

function isValidQadaPace(val) {
  return Number.isInteger(val) && val >= QADA_DAILY_PACE_MIN && val <= QADA_DAILY_PACE_MAX;
}

function clampQadaInt(val, max = QADA_MAX_COUNT) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function cloneQadaMap(src) {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) {
    const v = src?.[cat];
    out[cat] = Number.isInteger(v) && v >= 0 ? Math.min(QADA_MAX_COUNT, v) : 0;
  }
  return out;
}

function createDefaultQadaLedger() {
  const counts = {};
  const baselines = {};
  for (const id of QADA_CATEGORY_IDS) {
    counts[id] = 0;
    baselines[id] = 0;
  }
  return {
    counts,
    baselines,
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  };
}

function isQadaValidHijriKey(key) {
  if (typeof coreHooks.isValidHijriDateKey === "function") return coreHooks.isValidHijriDateKey(key);
  const str = String(key || "");
  return ISO_DATE_KEY_RE.test(str) && Number(str.slice(0, 4)) < 1900;
}

function sanitizeQadaLogEntry(entry) {
  if (!isPlainRecord(entry)) return null;
  const out = {
    type: typeof entry.type === "string" ? entry.type : "step",
    at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
    prevCounts: cloneQadaMap(entry.prevCounts),
    prevBaselines: cloneQadaMap(entry.prevBaselines),
    prevDailyPace: isValidQadaPace(entry.prevDailyPace) ? entry.prevDailyPace : 1
  };
  if (typeof entry.category === "string" && QADA_CATEGORY_SET.has(entry.category)) {
    out.category = entry.category;
  }
  if (Number.isInteger(entry.delta)) {
    out.delta = entry.delta;
  }
  if (Number.isInteger(entry.prayerDays) && entry.prayerDays >= 0) {
    out.prayerDays = entry.prayerDays;
  }
  if (Number.isInteger(entry.fastingDays) && entry.fastingDays >= 0) {
    out.fastingDays = entry.fastingDays;
  }
  return out;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!isPlainRecord(raw)) return base;
  const srcCounts = isPlainRecord(raw.counts) ? raw.counts : raw;
  const srcBaselines = isPlainRecord(raw.baselines) ? raw.baselines : null;
  for (const id of QADA_CATEGORY_IDS) {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  }
  if (isValidQadaPace(raw.dailyPace)) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    base.recentLog = raw.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }
  base.autoAccrualEnabled = raw.autoAccrualEnabled === true;
  base.lastReconciledDate = isQadaValidHijriKey(raw.lastReconciledDate) ? String(raw.lastReconciledDate) : "";
  const recSet = new Set();
  if (Array.isArray(raw.reconciledDates)) {
    for (const k of raw.reconciledDates) {
      if (isQadaValidHijriKey(k)) recSet.add(String(k));
    }
  }
  if (base.lastReconciledDate) recSet.add(base.lastReconciledDate);
  base.reconciledDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  if (base.reconciledDates.length) {
    const latestRec = base.reconciledDates[base.reconciledDates.length - 1];
    if (!base.lastReconciledDate || latestRec > base.lastReconciledDate) {
      base.lastReconciledDate = latestRec;
    }
  }
  return base;
}

function getQadaTotals(ledger = state.qadaLedger) {
  const norm = normalizeQadaLedger(ledger);
  const dailyPrayersTotal = OBLIGATORY_PRAYER_IDS.reduce((sum, id) => sum + (norm.counts[id] || 0), 0);
  const ayatTotal = norm.counts.ayat || 0;
  const prayersTotal = dailyPrayersTotal + ayatTotal;
  const fastingTotal = norm.counts.fasting || 0;
  return {
    dailyPrayersTotal,
    ayatTotal,
    prayersTotal,
    fastingTotal,
    grandTotal: prayersTotal + fastingTotal
  };
}

function getQadaTotalCount(ledger = state.qadaLedger) {
  return getQadaTotals(ledger).grandTotal;
}

coreHooks.normalizeQadaLedger = normalizeQadaLedger;

export {
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_DAILY_PACE_MIN,
  QADA_DAILY_PACE_MAX,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  isSafeQadaInt,
  isValidQadaPace,
  clampQadaInt,
  cloneQadaMap,
  createDefaultQadaLedger,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotals,
  getQadaTotalCount
};
