// Page entry module: Worship Tracker & Qada Ledger (tracker.html).

import TzDate, {
  DEFAULT_CALC_SETTINGS,
  normalizeCalcSettings,
  serializeCalcSettingsKey
} from "../tz-date.js";
import AstroEngine, { getSunsetBoundaries } from "../astro-engine.js";
import { getFastingDayRuling } from "../worship-history.js";
import { preserveFocusAcrossRender, syncBoundStepperFocus } from "../shared-shell.js";
import * as StateMod from "../state.js";
import {
  $,
  el,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  notifyBackupDataChanged,
  isPlainRecord,
  isValidCoords,
  readLocalStorageJson,
  writeLocalStorageJson,
  state,
  ic,
  bindTablistKeyboard,
  announceStatus,
  setFieldError,
  clearFieldError,
  hideAndMoveFocus,
  formatArCount,
  formatGregorianDateAr,
  isolateLtr,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  isSafeQadaInt,
  clampQadaInt,
  cloneQadaMap,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotalCount
} from "../state.js";
import { bootPage, MAX_TIMEOUT_MS } from "../core-app.js";

const dismissToast = (...args) => coreHooks.dismissToast(...args);
const toast = (...args) => coreHooks.toast(...args);
const closeHeaderPopovers = (...args) => coreHooks.closeHeaderPopovers(...args);
const addHijriDays = (...args) => coreHooks.addHijriDays(...args);
const addHijriDateKeyDays = (...args) => coreHooks.addHijriDateKeyDays(...args);
const parseHijriDateKey = (...args) => coreHooks.parseHijriDateKey(...args);
const formatHijriDateAr = (...args) => coreHooks.formatHijriDateAr(...args);
const hijriToGregorian = (...args) => coreHooks.hijriToGregorian(...args);
const getHijriDateKey = (...args) => coreHooks.getHijriDateKey(...args);
const isValidHijriDateKey = (...args) => coreHooks.isValidHijriDateKey(...args);
const { isValidDateObj } = TzDate;
const resolveHijriDate = (...args) => coreHooks.resolveHijriDate(...args);
const getItemProgress = (...args) => coreHooks.getItemProgress(...args);
const toggleItemCompleteAll = (...args) => coreHooks.toggleItemCompleteAll(...args);
const buildAccessibleButtonLabel = (...args) => coreHooks.buildAccessibleButtonLabel(...args);
const getIslamicDayKey = (...args) => coreHooks.getIslamicDayKey(...args);
const getTodayWorshipDhikrStats = (...args) => coreHooks.getTodayWorshipDhikrStats(...args);
const getWorshipDayObligatoryCount = (...args) => coreHooks.getWorshipDayObligatoryCount(...args);
const isObligatoryFastingDayKey = (...args) => Boolean(coreHooks.isObligatoryFastingDayKey?.(...args));
const getWorshipDayFastingStatus = (...args) => (
  typeof coreHooks.getWorshipDayFastingStatus === "function" ? coreHooks.getWorshipDayFastingStatus(...args) : ""
);
const getWorshipDayObligatoryTarget = (...args) => (
  typeof coreHooks.getWorshipDayObligatoryTarget === "function" ? coreHooks.getWorshipDayObligatoryTarget(...args) : 5
);
const getWorshipDayObligatoryTotalDone = (...args) => (
  typeof coreHooks.getWorshipDayObligatoryTotalDone === "function"
    ? coreHooks.getWorshipDayObligatoryTotalDone(...args)
    : getWorshipDayObligatoryCount(...args)
);
const setWorshipDayFastingStatus = (...args) => (
  typeof coreHooks.setWorshipDayFastingStatus === "function" ? coreHooks.setWorshipDayFastingStatus(...args) : ""
);
const isWorshipDayExcused = (...args) => Boolean(coreHooks.isWorshipDayExcused?.(...args));
const setExcusedPauseActive = (...args) => Boolean(coreHooks.setExcusedPauseActive?.(...args));
const computeWorshipStreaks = (...args) => coreHooks.computeWorshipStreaks(...args);
const getWorshipHistoryStreakRevision = () => (
  typeof coreHooks.getWorshipHistoryStreakRevision === "function"
    ? coreHooks.getWorshipHistoryStreakRevision()
    : (typeof coreHooks.getWorshipHistoryRevision === "function" ? coreHooks.getWorshipHistoryRevision() : -1)
);
const trackerStreaksMemo = {
  historyRef: null,
  revision: -1,
  keyCount: -1,
  todayKey: "",
  hijriOffset: null,
  value: null
};
function computeWorshipStreaksMemoized(history = state.worshipHistory, now) {
  const rev = getWorshipHistoryStreakRevision();
  const keyCount = history && typeof history === "object" ? Object.keys(history).length : 0;
  const todayHijri = resolveHijriDate(now);
  const todayKey = todayHijri ? getHijriDateKey(todayHijri) : getIslamicDayKey(now);
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  if (
    rev >= 0 &&
    trackerStreaksMemo.value &&
    trackerStreaksMemo.historyRef === history &&
    trackerStreaksMemo.revision === rev &&
    trackerStreaksMemo.keyCount === keyCount &&
    trackerStreaksMemo.todayKey === todayKey &&
    trackerStreaksMemo.hijriOffset === hijriOffset
  ) {
    const todayEntry = history && typeof history === "object" ? history[todayKey] : null;
    const todayDhikrTotal = Number(todayEntry?.dhikrTotal) || 0;
    const todayTasbihSessions = Number(todayEntry?.tasbihSessions) || 0;
    if (
      trackerStreaksMemo.value.todayDhikrTotal !== todayDhikrTotal ||
      trackerStreaksMemo.value.todayTasbihSessions !== todayTasbihSessions
    ) {
      trackerStreaksMemo.value = {
        ...trackerStreaksMemo.value,
        todayDhikrTotal,
        todayTasbihSessions
      };
    }
    return trackerStreaksMemo.value;
  }
  const computed = computeWorshipStreaks(history, now);
  trackerStreaksMemo.historyRef = history;
  trackerStreaksMemo.revision = rev;
  trackerStreaksMemo.keyCount = keyCount;
  trackerStreaksMemo.todayKey = todayKey;
  trackerStreaksMemo.hijriOffset = hijriOffset;
  trackerStreaksMemo.value = computed;
  return computed;
}
const getActiveTimeZone = () => (typeof coreHooks.getActiveTimeZone === "function" ? coreHooks.getActiveTimeZone() : "");
const fmtTime = (...args) => coreHooks.fmtTime(...args);
const buildWorshipStations = (...args) => coreHooks.buildWorshipStations(...args);
const getStationTotalSteps = (...args) => coreHooks.getStationTotalSteps(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const closeModal = (...args) => coreHooks.closeModal?.(...args);

/* Qada Prayer & Fasting Ledger + Opt-in Auto-Accrual (#trackerQadaCard) */
const QADA_CATEGORIES = Object.freeze([
  Object.freeze({ id: "subh", plannerLabel: "صلاة الصبح" }),
  Object.freeze({ id: "dhuhr", plannerLabel: "صلاة الظهر" }),
  Object.freeze({ id: "asr", plannerLabel: "صلاة العصر" }),
  Object.freeze({ id: "maghrib", plannerLabel: "صلاة المغرب" }),
  Object.freeze({ id: "isha", plannerLabel: "صلاة العشاء" }),
  Object.freeze({ id: "ayat", plannerLabel: "صلاة الآيات" }),
  Object.freeze({ id: "fasting", plannerLabel: "ايام صيام" })
]);
const QADA_CATEGORY_BY_ID = Object.freeze(
  Object.fromEntries(QADA_CATEGORIES.map(cat => [cat.id, cat]))
);
const QADA_ALLOWED_BACKUP_KEYS = new Set([
  "version",
  "exportedAt",
  "counts",
  "baselines",
  "dailyPace",
  "recentLog",
  "autoAccrualEnabled",
  "lastReconciledDate",
  "reconciledDates"
]);

const QADA_DAY_FORMS = Object.freeze({ one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" });
const QADA_REMAINING_FORMS = Object.freeze({ one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" });
const QADA_PACE_DAY_FORMS = Object.freeze({ one: "يوم قضاء واحد", two: "يومي قضاء", few: "أيام قضاء", many: "يوم قضاء", other: "يوم قضاء" });
const QADA_PRAYER_FORMS = Object.freeze({ one: "صلاة واحدة", two: "صلاتان", few: "صلوات", many: "صلاة", other: "صلاة" });
const QADA_FASTING_DAY_FORMS = Object.freeze({ one: "يوم صيام واحد", two: "يومي صيام", few: "أيام صيام", many: "يوم صيام", other: "يوم صيام" });
const QADA_PACE_ERROR = "وتيرة السداد اليومية يجب أن تكون بين 1 و 5 أيام.";
const QADA_CALC_DURATION_SELS = Object.freeze([
  "#qadaCalcHijriYears",
  "#qadaCalcRamadan",
  "#qadaCalcDays",
  "#qadaCalcMonths",
  "#qadaCalcYears"
]);

function toastAndAnnounce(msg) {
  toast(msg);
}

function resolveDate(now) {
  return isValidDateObj(now) ? now : new Date();
}

const isValidQadaPace = val => (
  typeof StateMod.isValidQadaPace === "function"
    ? StateMod.isValidQadaPace(val)
    : Number.isInteger(val) && val >= 1 && val <= 5
);

function setQadaCountAndRaiseBaseline(ledger, id, nextVal) {
  ledger.counts[id] = nextVal;
  if (ledger.baselines && nextVal > (ledger.baselines[id] || 0)) {
    ledger.baselines[id] = nextVal;
  }
}

function ensureQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  return state.qadaLedger;
}

function reloadQadaLedgerFromStorage() {
  const parsed = readLocalStorageJson(QADA_LEDGER_KEY, undefined);
  if (parsed !== undefined) {
    state.qadaLedger = normalizeQadaLedger(parsed);
    return state.qadaLedger;
  }
  return ensureQadaLedger();
}

function pushQadaRecentLog(ledger, entry) {
  if (!Array.isArray(ledger.recentLog)) ledger.recentLog = [];
  ledger.recentLog.push(entry);
  if (ledger.recentLog.length > QADA_RECENT_LOG_MAX) {
    ledger.recentLog = ledger.recentLog.slice(-QADA_RECENT_LOG_MAX);
  }
}

function recordQadaUndoSnapshot(ledger, meta = {}, now = new Date()) {
  const refNow = resolveDate(now);
  pushQadaRecentLog(ledger, {
    ...meta,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });
}

function saveQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  writeLocalStorageJson(QADA_LEDGER_KEY, state.qadaLedger);
  notifyBackupDataChanged();
  return state.qadaLedger;
}

function loadQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(readLocalStorageJson(QADA_LEDGER_KEY, null));
  return state.qadaLedger;
}

const QADA_HIJRI_YEAR_DAYS = 354;
const QADA_RAMADAN_DAYS = 30;

function computeQadaDurationDays(years = 0, months = 0, days = 0) {
  return years * 365 + months * 30 + days;
}

function computeQadaHijriDurationDays(hijriYears = 0, ramadanCount = 0, { isFasting = false } = {}) {
  if (isFasting) {
    return (hijriYears + ramadanCount) * QADA_RAMADAN_DAYS;
  }
  return hijriYears * QADA_HIJRI_YEAR_DAYS + ramadanCount * QADA_RAMADAN_DAYS;
}

function applyQadaAmounts(ledger, { prayerDays = 0, fastingDays = 0, ayatCount = 0, mode = "add" } = {}) {
  const safePrayer = clampQadaInt(prayerDays);
  const safeFasting = clampQadaInt(fastingDays);
  const safeAyat = clampQadaInt(ayatCount);
  if (mode === "set") {
    for (const id of OBLIGATORY_PRAYER_IDS) {
      ledger.counts[id] = safePrayer;
      ledger.baselines[id] = safePrayer;
    }
    ledger.counts.fasting = safeFasting;
    ledger.baselines.fasting = safeFasting;
    ledger.counts.ayat = safeAyat;
    ledger.baselines.ayat = safeAyat;
    return;
  }
  if (safePrayer > 0) {
    for (const id of OBLIGATORY_PRAYER_IDS) {
      setQadaCountAndRaiseBaseline(ledger, id, clampQadaInt((ledger.counts[id] || 0) + safePrayer));
    }
  }
  if (safeFasting > 0) {
    setQadaCountAndRaiseBaseline(ledger, "fasting", clampQadaInt((ledger.counts.fasting || 0) + safeFasting));
  }
  if (safeAyat > 0) {
    setQadaCountAndRaiseBaseline(ledger, "ayat", clampQadaInt((ledger.counts.ayat || 0) + safeAyat));
  }
}

function setQadaCategoryCount(category, targetVal, now = new Date()) {
  if (!QADA_CATEGORY_SET.has(category)) return false;
  if (typeof targetVal === "boolean") return false;
  const rawNum = typeof targetVal === "string" ? Number(targetVal.trim()) : Number(targetVal);
  if (!Number.isFinite(rawNum) || !Number.isInteger(rawNum) || rawNum < 0) return false;
  const ledger = reloadQadaLedgerFromStorage();
  const prevVal = ledger.counts[category] || 0;
  const nextVal = clampQadaInt(rawNum);
  if (nextVal === prevVal) return false;

  recordQadaUndoSnapshot(ledger, {
    type: "direct",
    category,
    prevVal,
    nextVal
  }, now);

  const prevBase = ledger.baselines[category] || 0;
  if (nextVal < prevVal) {
    ledger.counts[category] = nextVal;
    if (prevBase > 0) {
      ledger.baselines[category] = nextVal === 0
        ? 0
        : Math.max(nextVal, Math.round(prevBase * (nextVal / prevVal)));
    }
  } else {
    setQadaCountAndRaiseBaseline(ledger, category, nextVal);
  }
  saveQadaLedger();
  return true;
}

function adjustQadaCategory(category, delta, now = new Date()) {
  if (!QADA_CATEGORY_SET.has(category)) return false;
  if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0) return false;
  const ledger = reloadQadaLedgerFromStorage();
  const prevVal = ledger.counts[category] || 0;
  const nextVal = clampQadaInt(prevVal + delta);
  if (nextVal === prevVal) return false;

  recordQadaUndoSnapshot(ledger, {
    type: "step",
    category,
    delta: nextVal - prevVal
  }, now);

  setQadaCountAndRaiseBaseline(ledger, category, nextVal);
  saveQadaLedger();
  return true;
}

function logQadaDay(now = new Date()) {
  const ledger = reloadQadaLedgerFromStorage();
  const anyRemaining = OBLIGATORY_PRAYER_IDS.some(id => (ledger.counts[id] || 0) > 0);
  if (!anyRemaining) return false;

  recordQadaUndoSnapshot(ledger, {
    type: "qada_day",
    delta: -1
  }, now);

  for (const id of OBLIGATORY_PRAYER_IDS) {
    ledger.counts[id] = Math.max(0, (ledger.counts[id] || 0) - 1);
  }
  saveQadaLedger();
  return true;
}

const QADA_CALC_LIMITS = Object.freeze({
  hijriYears: 100,
  ramadanCount: 100,
  years: 100,
  months: 1200,
  days: 36500,
  fastingDays: 100000,
  ayatCount: 100000
});

function parseQadaCalcField(rawVal, max) {
  if (rawVal === "" || rawVal === null || rawVal === undefined) return { ok: true, value: 0 };
  if (typeof rawVal === "boolean") return { ok: false, value: 0 };
  const str = typeof rawVal === "string" ? rawVal.trim() : String(rawVal);
  if (!str) return { ok: true, value: 0 };
  const num = Number(str);
  if (!Number.isInteger(num) || num < 0 || num > max) {
    return { ok: false, value: 0 };
  }
  return { ok: true, value: num };
}

function buildQadaCalcResult(fields, overrides = {}) {
  const prayerDays = fields.prayerDays ?? 0;
  return {
    ok: false,
    error: "",
    mode: fields.mode ?? "add",
    hijriYears: fields.hijriYears ?? 0,
    ramadanCount: fields.ramadanCount ?? 0,
    years: fields.years ?? 0,
    months: fields.months ?? 0,
    days: fields.days ?? 0,
    prayerDays,
    totalPrayers: fields.totalPrayers ?? (prayerDays * OBLIGATORY_PRAYER_IDS.length),
    fastingDays: fields.fastingDays ?? 0,
    ayatCount: fields.ayatCount ?? 0,
    ...overrides
  };
}

function parseQadaDurationFields(src, { includeHijri = true, isFasting = false } = {}) {
  const hyRes = includeHijri ? parseQadaCalcField(src.hijriYears, QADA_CALC_LIMITS.hijriYears) : { ok: true, value: 0 };
  const ramRes = includeHijri ? parseQadaCalcField(src.ramadanCount, QADA_CALC_LIMITS.ramadanCount) : { ok: true, value: 0 };
  const yRes = parseQadaCalcField(src.years, QADA_CALC_LIMITS.years);
  const mRes = parseQadaCalcField(src.months, QADA_CALC_LIMITS.months);
  const dRes = parseQadaCalcField(src.days, QADA_CALC_LIMITS.days);
  const fields = {
    hijriYears: hyRes.value,
    ramadanCount: ramRes.value,
    years: yRes.value,
    months: mRes.value,
    days: dRes.value
  };
  const ok = hyRes.ok && ramRes.ok && yRes.ok && mRes.ok && dRes.ok;
  const durationDays = ok
    ? computeQadaDurationDays(yRes.value, mRes.value, dRes.value) +
      (includeHijri ? computeQadaHijriDurationDays(hyRes.value, ramRes.value, { isFasting }) : 0)
    : 0;
  return { ok, fields, durationDays };
}

function formatLtrRange(min, max) {
  return isolateLtr(`${min}\u2060–\u2060${max}`);
}

function computeQadaDurationCalculation(input = {}) {
  const src = isPlainRecord(input) ? input : {};
  const mode = src.mode === "set" ? "set" : "add";
  const dur = parseQadaDurationFields(src, { includeHijri: true, isFasting: false });
  const fRes = parseQadaCalcField(src.fastingDays, QADA_CALC_LIMITS.fastingDays);
  const aRes = parseQadaCalcField(src.ayatCount, QADA_CALC_LIMITS.ayatCount);
  const parsedFields = { mode, ...dur.fields };

  if (!dur.ok || !fRes.ok || !aRes.ok) {
    return buildQadaCalcResult(parsedFields, {
      error: `يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (سنوات الفريضة ورمضان والسنوات ${formatLtrRange(0, 100)}، الأشهر ${formatLtrRange(0, 1200)}، الأيام ${formatLtrRange(0, 36500)}، الصيام والآيات ${formatLtrRange(0, 100000)}).`,
      fastingDays: fRes.value,
      ayatCount: aRes.value
    });
  }

  const prayerDays = dur.durationDays;
  const fastingDays = fRes.value;
  const ayatCount = aRes.value;
  if (prayerDays === 0 && fastingDays === 0 && ayatCount === 0) {
    return buildQadaCalcResult(parsedFields, {
      error: "يرجى إدخال مدة واحدة على الأقل (سنوات فريضة أو رمضان أو أيام أو أشهر أو سنوات أو صيام أو آيات) لحساب القضاء."
    });
  }
  const computedFields = { ...parsedFields, prayerDays, fastingDays, ayatCount };
  if (prayerDays > QADA_MAX_COUNT || fastingDays > QADA_MAX_COUNT || ayatCount > QADA_MAX_COUNT) {
    return buildQadaCalcResult(computedFields, {
      error: "القيمة المدخلة تتجاوز الحد المسموح به."
    });
  }

  return buildQadaCalcResult(computedFields, { ok: true });
}

function applyQadaDurationCalculation(input = {}, now = new Date()) {
  const calc = computeQadaDurationCalculation(input);
  if (!calc.ok) return { ok: false, error: calc.error, calc };

  const ledger = reloadQadaLedgerFromStorage();
  let nextPace = ledger.dailyPace;
  if (input && input.dailyPace !== undefined && input.dailyPace !== null) {
    const p = Number(input.dailyPace);
    if (!isValidQadaPace(p)) {
      return { ok: false, error: QADA_PACE_ERROR, calc };
    }
    nextPace = p;
  }

  recordQadaUndoSnapshot(ledger, {
    type: calc.mode === "set" ? "estimator" : "bulk",
    mode: calc.mode,
    prayerDays: calc.prayerDays,
    fastingDays: calc.fastingDays,
    ayatCount: calc.ayatCount
  }, now);

  applyQadaAmounts(ledger, {
    prayerDays: calc.prayerDays,
    fastingDays: calc.fastingDays,
    ayatCount: calc.ayatCount,
    mode: calc.mode
  });
  ledger.dailyPace = nextPace;
  saveQadaLedger();
  return { ok: true, calc, ledger: state.qadaLedger };
}

function isQadaZeroStateActive(proj, pending) {
  const hasPending = Boolean(pending && Array.isArray(pending.items) && pending.items.length > 0);
  const isEmptyLedger = proj.totalRemaining === 0 && proj.totalBaseline === 0 && !hasPending;
  return { isEmptyLedger, isZeroState: isEmptyLedger };
}

function resetQadaLedger(now = new Date()) {
  const current = reloadQadaLedgerFromStorage();
  const total = getQadaTotalCount(current);
  let baselineTotal = 0;
  for (const id of QADA_CATEGORY_IDS) {
    baselineTotal += current.baselines[id] || 0;
  }
  const hasData = total > 0 || baselineTotal > 0;
  if (hasData) {
    recordQadaUndoSnapshot(current, { type: "reset" }, now);
  }
  for (const id of QADA_CATEGORY_IDS) {
    current.counts[id] = 0;
    current.baselines[id] = 0;
  }
  saveQadaLedger();
  return { changed: hasData, ledger: state.qadaLedger };
}

function getPendingQadaAccrual(history = state.worshipHistory, ledger = state.qadaLedger, now) {
  const normLedger = normalizeQadaLedger(ledger);
  if (!normLedger.autoAccrualEnabled) {
    return { items: [], totalMissed: 0, dateKeys: [], yesterdayKey: "" };
  }
  const todayHijri = resolveHijriDate(now);
  if (!todayHijri) {
    return { items: [], totalMissed: 0, dateKeys: [], yesterdayKey: "" };
  }
  const safeHist = history && typeof history === "object" ? history : {};
  const reconciledSet = new Set(normLedger.reconciledDates);
  const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
  const items = [];
  let totalMissed = 0;

  for (let offset = QADA_AUTO_ACCRUAL_MAX_DAYS; offset >= 1; offset--) {
    const h = addHijriDays(todayHijri, -offset);
    const dateKey = getHijriDateKey(h);
    if (!isQadaValidHijriKey(dateKey)) continue;
    if (normLedger.lastReconciledDate && dateKey <= normLedger.lastReconciledDate) continue;
    if (reconciledSet.has(dateKey)) continue;

    const dayEntry = safeHist[dateKey];
    if (dayEntry && dayEntry.excused === true) continue;
    let missed = [];
    if (dayEntry && typeof dayEntry === "object") {
      missed = OBLIGATORY_PRAYER_IDS.filter(pid => !dayEntry.stations?.[pid]?.done);
    } else if (normLedger.lastReconciledDate || offset === 1) {
      missed = OBLIGATORY_PRAYER_IDS.slice();
    } else {
      continue;
    }

    if (missed.length > 0) {
      items.push({ dateKey, missed });
      totalMissed += missed.length;
    }
  }

  return {
    items,
    totalMissed,
    dateKeys: items.map(it => it.dateKey),
    yesterdayKey
  };
}

function reconcilePendingQadaAccrual(action, history = state.worshipHistory, now) {
  const current = reloadQadaLedgerFromStorage();
  const pending = getPendingQadaAccrual(history, current, now);
  if (!pending.items.length) {
    return { applied: 0, dates: [], action };
  }
  let applied = 0;
  if (action === "confirm") {
    const hasAccrual = pending.items.some(item => item.missed.some(pid => QADA_CATEGORY_SET.has(pid)));
    if (hasAccrual) {
      recordQadaUndoSnapshot(current, { type: "accrual" }, now);
    }
    pending.items.forEach(item => {
      item.missed.forEach(pid => {
        if (QADA_CATEGORY_SET.has(pid)) {
          setQadaCountAndRaiseBaseline(current, pid, clampQadaInt((current.counts[pid] || 0) + 1));
          applied++;
        }
      });
    });
  }
  const recSet = new Set(current.reconciledDates || []);
  pending.dateKeys.forEach(k => recSet.add(k));
  if (pending.yesterdayKey && isQadaValidHijriKey(pending.yesterdayKey)) {
    recSet.add(pending.yesterdayKey);
  }
  const sortedDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  current.reconciledDates = sortedDates;
  const latest = sortedDates.length ? sortedDates[sortedDates.length - 1] : current.lastReconciledDate;
  if (latest && (!current.lastReconciledDate || latest > current.lastReconciledDate)) {
    current.lastReconciledDate = latest;
  }
  saveQadaLedger();
  return { applied, dates: pending.dateKeys, action };
}

function formatQadaPendingSummary(pending) {
  if (!pending || !pending.items.length) return "";
  const parts = pending.items.map(item => {
    const names = item.missed.map(pid => OBLIGATORY_SHORT_LABELS[pid] || pid).join("، ");
    const dayTag = item.dateKey === pending.yesterdayKey ? `الأمس (${item.dateKey})` : item.dateKey;
    return `${dayTag}: ${names}`;
  });
  return `العدد المقترح: ${formatArCount(pending.totalMissed, QADA_PRAYER_FORMS)} — ${parts.join(" • ")}`;
}

function formatQadaCalcSummary({ prayerDays = 0, totalPrayers = 0, fastingDays = 0, ayatCount = 0, mode = "add" } = {}) {
  const verb = mode === "set" ? "تعيين" : "إضافة";
  const parts = [];
  if (prayerDays > 0) {
    parts.push(`${verb} ${prayerDays} لكل صلاة يومية (${formatArCount(totalPrayers, QADA_PRAYER_FORMS)} إجمالاً)`);
  }
  if (fastingDays > 0) {
    parts.push(`${verb} ${formatArCount(fastingDays, QADA_FASTING_DAY_FORMS)}`);
  }
  if (ayatCount > 0) {
    parts.push(`${verb} ${formatArCount(ayatCount, { one: "صلاة آيات واحدة", two: "صلاتي آيات", few: "صلوات آيات", many: "صلاة آيات", other: "صلاة آيات" })}`);
  }
  return parts.join(" و");
}

function openQadaModal() {
  closeHeaderPopovers();
  dismissToast();
  const card = $("#trackerQadaCard");
  if (!card) {
    if (typeof window !== "undefined") {
      window.location.href = "/tracker#trackerQadaCard";
    }
    return;
  }
  renderTrackerQada();
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const focusTarget =
    (qadaActiveTab === "custom"
      ? (qadaCustomType === "fasting"
          ? ($("#qadaCalcRamadan") || $("#qadaCalcHijriYears") || $("#qadaCalcDays") || $("#qadaCalcYears"))
          : ($("#qadaCalcDays") || $("#qadaCalcYears")))
      : null) ||
    getQadaFallbackFocusTarget(card);
  if (focusTarget && typeof focusTarget.focus === "function") {
    focusTarget.focus({ preventScroll: true });
  }
}

const qadaAccrualConfirmBtn = $("#qadaAccrualConfirmBtn");
if (qadaAccrualConfirmBtn) {
  qadaAccrualConfirmBtn.onclick = () => {
    const res = reconcilePendingQadaAccrual("confirm", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaLogDayBtn"));
    renderTrackerQada();
    const msg = res.applied > 0
      ? `تمت إضافة ${formatArCount(res.applied, { one: "صلاة فائتة واحدة", two: "صلاتين فائتتين", few: "صلوات فائتة", many: "صلاة فائتة", other: "صلاة فائتة" })} إلى سجل القضاء`
      : "تمت تسوية الأيام السابقة";
    toastAndAnnounce(msg);
  };
}
const qadaAccrualDismissBtn = $("#qadaAccrualDismissBtn");
if (qadaAccrualDismissBtn) {
  qadaAccrualDismissBtn.onclick = () => {
    reconcilePendingQadaAccrual("dismiss", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaLogDayBtn"));
    renderTrackerQada();
    toastAndAnnounce("تم تجاهل الفوائت السابقة وتسوية التاريخ");
  };
}
/* End Qada Prayer & Fasting Ledger */

/* Worship Tracker & Streak History Tab (#tab-tracker) */
const OBLIGATORY_SHORT_LABELS = {
  subh: "الصبح",
  dhuhr: "الظهر",
  asr: "العصر",
  maghrib: "المغرب",
  isha: "العشاء"
};
const ARABIC_SHORT_DOW = ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

function applyQadaAccrualBanner(pending) {
  const banner = $("#qadaAccrualBanner");
  const summaryEl = $("#qadaAccrualSummary");
  if (!banner) return;
  if (pending.items.length > 0) {
    if (summaryEl) summaryEl.textContent = formatQadaPendingSummary(pending);
    banner.hidden = false;
  } else {
    if (summaryEl) summaryEl.textContent = "";
    banner.hidden = true;
  }
}

function syncQadaAccrualBannerOnly(now = new Date()) {
  const ledger = ensureQadaLedger();
  const pending = getPendingQadaAccrual(state.worshipHistory, ledger, now);
  applyQadaAccrualBanner(pending);
}

function resolveTrackerDateContext(now) {
  const todayHijri = resolveHijriDate(now) || state.hijri;
  const todayKey = (todayHijri && getHijriDateKey(todayHijri)) || getIslamicDayKey(now) || "";
  const maxOffset = Math.max(0, WORSHIP_HISTORY_MAX_DAYS - 1);
  const minHijri = todayHijri
    ? addHijriDays(todayHijri, -maxOffset)
    : null;
  const minDateKey = (minHijri && getHijriDateKey(minHijri)) || todayKey;

  const rawKey = typeof state.trackerSelectedDateKey === "string" ? state.trackerSelectedDateKey.trim() : "";
  let activeDateKey = todayKey;
  if (rawKey && isValidHijriDateKey(rawKey)) {
    if (todayKey && rawKey > todayKey) {
      activeDateKey = todayKey;
    } else if (minDateKey && rawKey < minDateKey) {
      activeDateKey = minDateKey;
    } else {
      activeDateKey = rawKey;
    }
  }

  const isPastDay = Boolean(todayKey && activeDateKey && activeDateKey !== todayKey);
  state.trackerSelectedDateKey = isPastDay ? activeDateKey : null;
  const activeHijri = (activeDateKey && parseHijriDateKey(activeDateKey)) || todayHijri;
  const formattedDate = (activeHijri && formatHijriDateAr(activeHijri)) || activeDateKey;
  const isAtMin = Boolean(minDateKey && activeDateKey && activeDateKey <= minDateKey);
  const isAtToday = !isPastDay;

  return {
    todayHijri,
    todayKey,
    minDateKey,
    activeDateKey,
    activeHijri,
    formattedDate,
    isPastDay,
    isAtMin,
    isAtToday
  };
}

function canReuseTrackerHistoryGrid(grid, dateCtx, days) {
  return Boolean(
    grid &&
    grid.childElementCount === days &&
    grid.dataset &&
    grid.dataset.renderedTodayKey === (dateCtx.todayKey || "") &&
    grid.dataset.renderedDays === String(days)
  );
}

function setTextIfChanged(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}

function setHiddenIfChanged(node, hidden) {
  const next = Boolean(hidden);
  if (node && node.hidden !== next) node.hidden = next;
}

function toggleClassIfChanged(node, cls, force) {
  const next = Boolean(force);
  if (node && node.classList && node.classList.contains(cls) !== next) {
    node.classList.toggle(cls, next);
  }
}

function setAttrIfChanged(node, name, value) {
  if (!node) return;
  if (value === null || value === undefined) {
    if (node.getAttribute(name) !== null) node.removeAttribute(name);
    return;
  }
  const str = String(value);
  if (node.getAttribute(name) !== str) node.setAttribute(name, str);
}

function syncTrackerExcusedStateUI(card, dayExcused) {
  toggleClassIfChanged(card, "is-excused-day", dayExcused);
  setHiddenIfChanged($("#trackerExcusedBanner"), !dayExcused);
  setHiddenIfChanged($("#trackerExcusedGuidance"), !dayExcused);
}

function syncTrackerHistorySelectionInPlace(dateCtx) {
  const grid = $("#trackerHistoryGrid");
  if (!grid || typeof grid.querySelectorAll !== "function") return false;
  const days = state.historyRangeDays === 30 ? 30 : 7;
  if (!canReuseTrackerHistoryGrid(grid, dateCtx, days)) {
    return false;
  }
  const cells = grid.querySelectorAll(".history-cell[data-date-key]");
  if (!cells || cells.length !== days) return false;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const key = cell.dataset?.dateKey || cell.getAttribute?.("data-date-key");
    const isSelected = key === dateCtx.activeDateKey;
    toggleClassIfChanged(cell, "is-selected", isSelected);
    setAttrIfChanged(cell, "aria-pressed", String(isSelected));
  }
  return true;
}

function syncTrackerStreakStatsUI(stats, { includeDhikr = true } = {}) {
  setTextIfChanged($("#trackerCurrentStreakVal"), String(stats.commitmentDays));
  setTextIfChanged($("#trackerLongestStreakVal"), String(stats.longestStreak));
  setTextIfChanged($("#trackerFastingCountVal"), String(Number(stats.fastedDays) || 0));
  if (includeDhikr) {
    setTextIfChanged($("#trackerTodayDhikrVal"), String(stats.todayDhikrTotal));
  }
}

function formatTrackerDaySrContext(formattedDate, count, target, isExcused) {
  return isExcused
    ? `${formattedDate}، يوم عذر شرعي`
    : `${formattedDate}، ${count} من ${target} فرائض`;
}

function patchTrackerHistoryCellInPlace(dateKey, now, precomputedDateCtx = null) {
  const grid = $("#trackerHistoryGrid");
  if (!grid) return true;
  const days = state.historyRangeDays === 30 ? 30 : 7;
  const dateCtx = precomputedDateCtx || resolveTrackerDateContext(now);
  if (!canReuseTrackerHistoryGrid(grid, dateCtx, days) || typeof grid.querySelector !== "function") {
    return false;
  }

  syncTrackerStreakStatsUI(computeWorshipStreaksMemoized(state.worshipHistory, now));

  const cell = grid.querySelector(`.history-cell[data-date-key="${dateKey}"]`);
  if (cell) {
    const target = getWorshipDayObligatoryTarget(dateKey);
    const count = getWorshipDayObligatoryTotalDone(state.worshipHistory, dateKey);
    const isExcused = isWorshipDayExcused(state.worshipHistory, dateKey);
    const isComplete = !isExcused && count >= target;
    const isPartial = !isExcused && count > 0 && count < target;
    toggleClassIfChanged(cell, "is-excused", isExcused);
    toggleClassIfChanged(cell, "is-complete", isComplete);
    toggleClassIfChanged(cell, "is-partial", isPartial);

    const dots = typeof cell.querySelectorAll === "function" ? cell.querySelectorAll(".history-dot") : [];
    for (let k = 0; k < OBLIGATORY_PRAYER_IDS.length && k < dots.length; k++) {
      const on = Boolean(state.worshipHistory[dateKey]?.stations?.[OBLIGATORY_PRAYER_IDS[k]]?.done);
      toggleClassIfChanged(dots[k], "on", on);
    }
    if (target > OBLIGATORY_PRAYER_IDS.length && dots.length > OBLIGATORY_PRAYER_IDS.length) {
      const fastOn = getWorshipDayFastingStatus(state.worshipHistory, dateKey) === "fasted";
      toggleClassIfChanged(dots[OBLIGATORY_PRAYER_IDS.length], "on", fastOn);
    }

    setTextIfChanged(cell.querySelector?.(".history-count-lbl"), isExcused ? "عذر" : `${count}/${target}`);

    const srEl = cell.querySelector?.(".sr-only");
    if (srEl) {
      const h = parseHijriDateKey(dateKey);
      const formattedDate = (h && formatHijriDateAr(h)) || dateKey;
      setTextIfChanged(srEl, ` — ${formatTrackerDaySrContext(formattedDate, count, target, isExcused)}`);
    }
  }
  return true;
}

function selectTrackerDate(dateKey, { scrollToChecklist = false, announce = true, now } = {}) {
  state.trackerSelectedDateKey = typeof dateKey === "string" && dateKey.trim() ? dateKey.trim() : null;
  const ctx = resolveTrackerDateContext(now);
  renderTrackerChecklist(now);
  if (!syncTrackerHistorySelectionInPlace(ctx)) {
    renderTrackerHistory(now);
  }
  if (scrollToChecklist) {
    const card = $("#trackerChecklistCard");
    if (card && typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }
  if (announce) {
    const msg = ctx.isPastDay
      ? `تم تحديد يوم ${ctx.formattedDate} لتعديل الصلوات`
      : `عرض صلوات اليوم (${ctx.formattedDate})`;
    announceStatus(msg);
  }
  return ctx;
}

function stepTrackerDate(delta, now) {
  const step = Number.isInteger(delta) ? delta : 0;
  if (!step) return resolveTrackerDateContext(now);
  const current = resolveTrackerDateContext(now);
  if (!current.activeDateKey) return current;
  const nextKey = addHijriDateKeyDays(current.activeDateKey, step);
  if (!nextKey) return current;
  return selectTrackerDate(nextKey, { scrollToChecklist: false, announce: true, now });
}

function markElementBound(el, key = "bound") {
  if (!el || el.dataset?.[key] === "1") return false;
  if (el.dataset) el.dataset[key] = "1";
  return true;
}

function bindClickOnce(sel, handler) {
  const el = $(sel);
  if (!markElementBound(el)) return;
  el.onclick = handler;
}

function bindTrackerDateNavHandlers() {
  const grid = $("#trackerHistoryGrid");
  if (grid && typeof grid.addEventListener === "function" && markElementBound(grid, "pastDayClickBound")) {
    grid.addEventListener("click", e => {
      const target = e.target?.closest?.(".history-cell[data-date-key]") || null;
      if (!target || !grid.contains(target)) return;
      const dateKey = target.dataset?.dateKey || target.getAttribute?.("data-date-key");
      if (!dateKey) return;
      selectTrackerDate(dateKey, { scrollToChecklist: true, announce: true });
    });
  }
  bindClickOnce("#trackerPrevDayBtn", () => stepTrackerDate(-1));
  bindClickOnce("#trackerNextDayBtn", () => stepTrackerDate(1));
  bindClickOnce("#trackerReturnTodayBtn", () => selectTrackerDate(null, { scrollToChecklist: false, announce: true }));
  bindClickOnce("#trackerExcusedTasbihBtn", () => {
    coreHooks.openTasbihModal?.({ triggerEl: $("#trackerExcusedTasbihBtn") });
  });
}

function renderTrackerFastingBox(dateCtx, now) {
  const box = $("#trackerFastingBox");
  const row = $("#trackerFastingRow");
  if (!box && !row) return;
  const countValEl = $("#trackerFastingCountVal");
  const titleEl = $("#trackerFastingTitle");
  const subEl = $("#trackerFastingSub");
  const actionsEl = $("#trackerFastingActions");
  const toggleBtn = $("#trackerFastingToggleBtn");
  const missedBtn = $("#trackerFastingMissedBtn");
  const qadaBtn = $("#trackerFastingQadaBtn");

  const hijriKey = dateCtx.activeDateKey;
  const isPastDay = dateCtx.isPastDay;
  const fastingRuling = getFastingDayRuling(hijriKey);
  const isProhibited = fastingRuling === "prohibited";
  const isDiscouraged = fastingRuling === "discouraged";
  const isObligatory = isObligatoryFastingDayKey(hijriKey);
  const dayExcused = isWorshipDayExcused(state.worshipHistory, hijriKey);
  const status = getWorshipDayFastingStatus(state.worshipHistory, hijriKey);
  const isFasted = !isProhibited && status === "fasted";
  const isMissed = isObligatory && status === "missed";
  const fastedToastMsg = isObligatory || isDiscouraged
    ? "تم تسجيل صيام اليوم"
    : "تم تسجيل صيام يوم مستحب";
  const stats = computeWorshipStreaksMemoized(state.worshipHistory, now);
  const fastedCount = Number(stats.fastedDays) || 0;

  setTextIfChanged(countValEl, String(fastedCount));

  const handleAddFastingQada = () => {
    if (adjustQadaCategory("fasting", 1, now)) {
      renderTrackerQada(now);
      toastAndAnnounce("تمت إضافة يوم صيام واحد إلى سجل القضاء");
    }
  };

  const handleToggleFastingStatus = (targetStatus, enabledMsg, clearedMsg) => {
    const nextStatus = getWorshipDayFastingStatus(state.worshipHistory, hijriKey) === targetStatus ? "" : targetStatus;
    setWorshipDayFastingStatus(hijriKey, nextStatus, now);
    renderTrackerFastingBox(dateCtx, now);
    if (!patchTrackerHistoryCellInPlace(hijriKey, now)) {
      renderTrackerHistory(now);
    }
    toastAndAnnounce(nextStatus === targetStatus ? enabledMsg : clearedMsg);
  };

  if (box) {
    toggleClassIfChanged(box, "is-obligatory", isObligatory);
    toggleClassIfChanged(box, "is-fasted", !dayExcused && isFasted);
    toggleClassIfChanged(box, "is-excused", !isProhibited && dayExcused);
    setAttrIfChanged(box, "aria-pressed", String(!dayExcused && isFasted));
    if (isProhibited) {
      setAttrIfChanged(box, "aria-disabled", "true");
      setAttrIfChanged(box, "aria-label", `${fastedCount} صيام، يوم عيد يحرم صيامه شرعاً`);
      box.onclick = null;
    } else {
      setAttrIfChanged(box, "aria-disabled", null);
      setAttrIfChanged(box, "aria-label", dayExcused
        ? `${fastedCount} صيام، يوم عذر شرعي`
        : (isFasted ? `${fastedCount} صيام، تم تسجيل صيام هذا اليوم، اضغط للإلغاء` : `${fastedCount} صيام، اضغط لتسجيل صيام هذا اليوم`));
      box.onclick = () => {
        if (dayExcused) { toastAndAnnounce("يوم عذر شرعي — لا يُسجَّل الصيام في أيام العذر"); return; }
        handleToggleFastingStatus("fasted", fastedToastMsg, "تم إلغاء تسجيل الصيام");
      };
    }
  }
  if (row) {
    toggleClassIfChanged(row, "is-obligatory", isObligatory);
    toggleClassIfChanged(row, "is-fasted", !dayExcused && isFasted);
    toggleClassIfChanged(row, "is-excused", !isProhibited && dayExcused);
  }
  setTextIfChanged(titleEl, isObligatory
    ? (isPastDay ? "صيام رمضان (يوم سابق)" : "صيام رمضان (فريضة)")
    : (isPastDay ? "صيام يوم سابق" : "صيام اليوم"));
  if (isProhibited) {
    setTextIfChanged(subEl, "يوم عيد — يحرم صيامه شرعاً");
    setHiddenIfChanged(actionsEl, true);
    for (const b of [toggleBtn, missedBtn, qadaBtn]) { if (b) { setHiddenIfChanged(b, true); b.onclick = null; } }
    return;
  }
  if (dayExcused) {
    setTextIfChanged(subEl, isObligatory ? "يوم عذر شرعي — يُقضى صيامه لاحقاً" : "يوم عذر شرعي");
    setHiddenIfChanged(actionsEl, !isObligatory);
    setHiddenIfChanged(toggleBtn, true);
    setHiddenIfChanged(missedBtn, true);
    if (qadaBtn) { setHiddenIfChanged(qadaBtn, !isObligatory); qadaBtn.onclick = handleAddFastingQada; }
    return;
  }
  setHiddenIfChanged(actionsEl, false);
  setTextIfChanged(subEl, isFasted
    ? (isObligatory || isDiscouraged ? "تم تسجيل صيام هذا اليوم" : "تم تسجيل صيام مستحب لهذا اليوم")
    : isMissed ? "مسجّل كفائت — يمكنك إضافته لسجل القضاء"
      : isDiscouraged ? "يوم عاشوراء — صيامه غير مستحب"
        : (isObligatory ? "صيام واجب — اضغط لتسجيل إتمامه" : "صيام مستحب — اضغط لتسجيل صيامك"));
  if (toggleBtn) {
    setHiddenIfChanged(toggleBtn, false);
    setTextIfChanged(toggleBtn, isFasted ? "تم الصيام" : (isPastDay ? "صمت هذا اليوم" : "صمت اليوم"));
    setAttrIfChanged(toggleBtn, "aria-pressed", String(isFasted));
    toggleBtn.onclick = () => handleToggleFastingStatus("fasted", fastedToastMsg, "تم إلغاء تسجيل الصيام");
  }
  if (missedBtn) {
    setHiddenIfChanged(missedBtn, !isObligatory);
    setAttrIfChanged(missedBtn, "aria-pressed", String(isMissed));
    missedBtn.onclick = () => handleToggleFastingStatus("missed", "تم تسجيل عدم الصيام — يمكنك إضافته لسجل القضاء", "تم إلغاء تسجيل عدم الصيام");
  }
  if (qadaBtn) { setHiddenIfChanged(qadaBtn, !isMissed); qadaBtn.onclick = handleAddFastingQada; }
}

const trackerPrayerTimesCache = {
  key: "",
  times: null
};

function buildTrackerPrayerCacheKey(refNow) {
  const tz = getActiveTimeZone();
  const calcSettings = normalizeCalcSettings(state.calcSettings || DEFAULT_CALC_SETTINGS);
  const boundaries = getSunsetBoundaries(refNow, state.coords, calcSettings, tz);
  const sunset = boundaries && boundaries.sunset;
  const prevSunset = boundaries && boundaries.prevSunset;
  const fajr = boundaries && boundaries.fajr;
  const isAfterSunset = Boolean(TzDate.isValidDateObj(sunset) && refNow >= sunset);
  const isBeforePrevSunset = !isAfterSunset && Boolean(TzDate.isValidDateObj(prevSunset) && refNow < prevSunset);
  const isPreFajr = !isAfterSunset && !isBeforePrevSunset && Boolean(TzDate.isValidDateObj(fajr) && refNow < fajr);
  const phaseTag = isAfterSunset
    ? "after_sunset"
    : (isBeforePrevSunset ? "before_prev_sunset" : (isPreFajr ? "pre_fajr" : "day"));
  const civilKey = TzDate.getCivilDateKey(refNow, tz);
  const lat = Number(state.coords?.lat ?? 0).toFixed(4);
  const lng = Number(state.coords?.lng ?? 0).toFixed(4);
  const calcKey = serializeCalcSettingsKey(calcSettings);
  return {
    key: `${civilKey}|${phaseTag}|${lat}|${lng}|${tz}|${calcKey}|${state.showAsrFadila ? "1" : "0"}|${state.showIshaOpt ? "1" : "0"}`,
    tz,
    calcSettings,
    isAfterSunset,
    isBeforePrevSunset,
    isPreFajr,
    boundaries
  };
}

function isTrackerPrayerTimesFresh(now = new Date()) {
  const refNow = resolveDate(now);
  if (typeof coreHooks.isWorshipCacheValid === "function" && state.stations.length) {
    return coreHooks.isWorshipCacheValid(refNow);
  }
  if (!trackerPrayerTimesCache.times) return false;
  return buildTrackerPrayerCacheKey(refNow).key === trackerPrayerTimesCache.key;
}

function computeTrackerObligatoryTimes(now = new Date()) {
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) {
    return { subh: null, dhuhr: null, asr: null, maghrib: null, isha: null };
  }
  const refNow = resolveDate(now);
  const meta = buildTrackerPrayerCacheKey(refNow);
  if (trackerPrayerTimesCache.key === meta.key && trackerPrayerTimesCache.times) {
    return trackerPrayerTimesCache.times;
  }
  const params = AstroEngine.buildParameters(state.coords, meta.calcSettings);
  const tzOpt = meta.tz ? { timeZone: meta.tz } : undefined;
  const todayPt = (meta.boundaries && meta.boundaries.pt)
    ? meta.boundaries.pt
    : (AstroEngine.computeDaySchedule(state.coords, refNow, params, tzOpt)?.pt || {});
  let eveningPt = todayPt;
  let dayPt = todayPt;
  if (meta.isPreFajr || meta.isBeforePrevSunset) {
    const prevRef = TzDate.shiftCalendarDate(refNow, -1, meta.tz);
    const prevSched = AstroEngine.computeDaySchedule(state.coords, prevRef, params, tzOpt);
    if (prevSched && prevSched.pt) {
      eveningPt = prevSched.pt;
      if (meta.isBeforePrevSunset) dayPt = prevSched.pt;
    }
  } else if (meta.isAfterSunset) {
    const tomorrowRef = TzDate.shiftCalendarDate(refNow, 1, meta.tz);
    const tomorrowSched = AstroEngine.computeDaySchedule(state.coords, tomorrowRef, params, tzOpt);
    if (tomorrowSched && tomorrowSched.pt) dayPt = tomorrowSched.pt;
  }
  const times = {
    subh: dayPt.fajr || null,
    dhuhr: dayPt.dhuhr || null,
    asr: (state.showAsrFadila ? dayPt.asr : dayPt.dhuhr) || null,
    maghrib: eveningPt.maghrib || null,
    isha: (state.showIshaOpt ? eveningPt.isha : eveningPt.maghrib) || null
  };
  trackerPrayerTimesCache.key = meta.key;
  trackerPrayerTimesCache.times = times;
  return times;
}

function renderTrackerChecklist(now) {
  const obGrid = $("#trackerObligatoryGrid");
  const obBadge = $("#trackerTodayObligatoryBadge");
  if (!obGrid) return;

  const refNow = resolveDate(now);
  const dateCtx = resolveTrackerDateContext(now);
  const hijriKey = dateCtx.activeDateKey;
  const isPastDay = dateCtx.isPastDay;
  const hasWorshipEngine = typeof coreHooks.buildWorshipStations === "function";
  const stationsFresh = Boolean(
    state.stations.length &&
    typeof coreHooks.isWorshipCacheValid === "function" &&
    coreHooks.isWorshipCacheValid(refNow)
  );
  const builtStations = stationsFresh
    ? state.stations
    : (hasWorshipEngine ? buildWorshipStations(refNow) : state.stations);
  const stations = Array.isArray(builtStations) ? builtStations : [];
  if (!stationsFresh && stations.length) {
    state.stations = stations;
  }
  const stationMap = new Map(stations.map(s => [s.id, s]));
  const directTimes = (!isPastDay && stationMap.size === 0) ? computeTrackerObligatoryTimes(refNow) : null;

  const card = $("#trackerChecklistCard");
  toggleClassIfChanged(card, "is-past-day", isPastDay);
  setTextIfChanged($("#trackerChecklistTitleText"), isPastDay ? "متابعة صلوات يوم سابق" : "متابعة صلوات اليوم");
  setTextIfChanged($("#trackerSelectedDateLabel"), isPastDay
    ? dateCtx.formattedDate
    : (dateCtx.formattedDate ? `اليوم — ${dateCtx.formattedDate}` : "اليوم"));
  setHiddenIfChanged($("#trackerPastDayBadge"), !isPastDay);
  const prevBtn = $("#trackerPrevDayBtn");
  const nextBtn = $("#trackerNextDayBtn");
  const returnTodayBtn = $("#trackerReturnTodayBtn");
  const dateNav = $("#trackerDateNav");
  syncBoundStepperFocus(dateNav, {
    decBtn: prevBtn,
    incBtn: nextBtn,
    decDisabled: dateCtx.isAtMin,
    incDisabled: dateCtx.isAtToday,
    fallbackEl: returnTodayBtn,
    onUpdate: () => {
      setHiddenIfChanged(returnTodayBtn, !isPastDay);
    }
  });
  const dayExcused = isWorshipDayExcused(state.worshipHistory, hijriKey);
  syncTrackerExcusedStateUI(card, dayExcused);
  renderTrackerFastingBox(dateCtx, refNow);

  const syncObligatoryBadge = count => {
    if (!obBadge) return;
    setTextIfChanged(obBadge, `${count}/5 فرائض`);
    toggleClassIfChanged(obBadge, "complete", count >= 5);
  };

  let obDone = 0;
  const existingBtns = obGrid.children;
  const canReuseBtns = Boolean(
    existingBtns &&
    existingBtns.length === OBLIGATORY_PRAYER_IDS.length &&
    OBLIGATORY_PRAYER_IDS.every((pid, idx) => existingBtns[idx]?.dataset?.stationId === pid)
  );
  if (!canReuseBtns) {
    obGrid.innerHTML = "";
  }

  OBLIGATORY_PRAYER_IDS.forEach((pid, idx) => {
    const st = stationMap.get(pid);
    const totalSteps = st && typeof coreHooks.getStationTotalSteps === "function" ? getStationTotalSteps(st) : 0;
    const prog = getItemProgress(hijriKey, pid);
    if (prog.done) obDone++;
    const shortLabel = OBLIGATORY_SHORT_LABELS[pid] || (st ? st.name : pid);
    const prayerTime = st ? st.time : (directTimes ? directTimes[pid] : null);
    const timeStr = !isPastDay && prayerTime ? fmtTime(prayerTime) : "";

    let btn = canReuseBtns ? existingBtns[idx] : null;
    const isNewBtn = !btn;
    if (isNewBtn) btn = el("button", { type: "button", className: "tracker-prayer-btn sl", dataset: { stationId: pid } });
    if (btn.dataset.dateKey !== hijriKey) btn.dataset.dateKey = hijriKey;

    const syncPrayerBtnAria = done => {
      setAttrIfChanged(btn, "aria-pressed", String(done));
      const nextAriaLabel = buildAccessibleButtonLabel(timeStr ? [shortLabel, timeStr] : [shortLabel, dateCtx.formattedDate], done ? "إلغاء الإكمال" : "تحديد كمكتمل");
      setAttrIfChanged(btn, "aria-label", nextAriaLabel);
    };
    syncPrayerBtnAria(prog.done);

    const nextSig = `${prog.done ? 1 : 0}|${shortLabel}|${timeStr}`;
    const iconWrap = !isNewBtn ? btn.querySelector?.(".tracker-prayer-icon") : null;
    const renderFullPrayerBtn = () => {
      btn.innerHTML = `<span class="tracker-prayer-icon">${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20")}</span><span class="tracker-prayer-name">${shortLabel}</span>${timeStr ? ` <span class="tracker-prayer-time">${timeStr}</span>` : ""}`;
      btn.dataset.done = String(prog.done);
      btn.dataset.renderSig = nextSig;
    };
    if (isNewBtn) {
      renderFullPrayerBtn();
      obGrid.appendChild(btn);
    } else if (iconWrap) {
      const doneStr = String(prog.done);
      if (btn.dataset.done !== doneStr) {
        iconWrap.innerHTML = ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20");
        btn.dataset.done = doneStr;
      }
      setTextIfChanged(btn.querySelector?.(".tracker-prayer-name"), shortLabel);
      const timeEl = btn.querySelector?.(".tracker-prayer-time");
      if (timeStr) {
        if (timeEl) {
          setTextIfChanged(timeEl, timeStr);
          setHiddenIfChanged(timeEl, false);
        } else {
          const lastNode = btn.lastChild;
          if (!(lastNode && lastNode.nodeType === 3 && /^\s+$/.test(lastNode.nodeValue || "")) && typeof document.createTextNode === "function") btn.appendChild(document.createTextNode(" "));
          const span = document.createElement("span");
          span.className = "tracker-prayer-time";
          span.textContent = timeStr;
          btn.appendChild(span);
        }
      } else if (timeEl) {
        if ("hidden" in timeEl) {
          setHiddenIfChanged(timeEl, true);
        } else if (typeof timeEl.remove === "function") {
          const prevNode = timeEl.previousSibling;
          if (prevNode && prevNode.nodeType === 3 && /^\s+$/.test(prevNode.nodeValue || "")) {
            prevNode.remove ? prevNode.remove() : btn.removeChild?.(prevNode);
          }
          timeEl.remove();
        }
      }
      if (btn.dataset.renderSig !== nextSig) btn.dataset.renderSig = nextSig;
    } else if (btn.dataset.renderSig !== nextSig) {
      renderFullPrayerBtn();
    }

    btn.onclick = () => {
      const res = toggleItemCompleteAll(hijriKey, pid, totalSteps);
      const isDone = Boolean(res && res.done);
      syncPrayerBtnAria(isDone);
      const curIconWrap = btn.querySelector?.(".tracker-prayer-icon");
      if (curIconWrap) {
        curIconWrap.innerHTML = ic(isDone ? "check_circle-fill" : "radio_button_unchecked", "s20");
      }
      btn.dataset.done = String(isDone);
      btn.dataset.renderSig = `${isDone ? 1 : 0}|${shortLabel}|${timeStr}`;
      if (obBadge) {
        let doneCount = 0;
        for (let k = 0; k < OBLIGATORY_PRAYER_IDS.length; k++) {
          if (getItemProgress(hijriKey, OBLIGATORY_PRAYER_IDS[k]).done) doneCount++;
        }
        syncObligatoryBadge(doneCount);
      }
      if (!patchTrackerHistoryCellInPlace(hijriKey, refNow)) {
        renderTrackerHistory(refNow);
      }
      syncQadaAccrualBannerOnly(refNow);
      if (hijriKey === getHijriDateKey(state.hijri)) {
        coreHooks.refreshWorshipProgressUI?.();
      }
      const label = st ? st.name : OBLIGATORY_SHORT_LABELS[pid];
      toastAndAnnounce(isDone ? `تم إتمام «${label}»` : `تم إلغاء إتمام «${label}»`);
    };
  });

  syncObligatoryBadge(obDone);
}

const trackerHistoryDateMetaCache = new Map();
let trackerHistoryDateMetaScope = "";

function getTrackerHistoryDateMeta(h, key, todayKey, hijriOffsetKey, refNow) {
  const scope = `${todayKey}|${hijriOffsetKey}`;
  if (trackerHistoryDateMetaScope !== scope) {
    trackerHistoryDateMetaCache.clear();
    trackerHistoryDateMetaScope = scope;
  }
  const cached = trackerHistoryDateMetaCache.get(key);
  if (cached) return cached;
  const gregDate = hijriToGregorian(h.year, h.month, h.day, refNow);
  const meta = {
    dowLabel: key === todayKey ? "اليوم" : (ARABIC_SHORT_DOW[gregDate.getDay()] || ""),
    dayNum: `${h.day}/${h.month}`,
    formattedDate: formatHijriDateAr(h) || key
  };
  trackerHistoryDateMetaCache.set(key, meta);
  return meta;
}

function buildTrackerHistoryCellData(todayHijri, offsetDays, todayKey, activeDateKey, hijriOffsetKey, refNow) {
  const h = addHijriDays(todayHijri, -offsetDays);
  const key = getHijriDateKey(h);
  const { dowLabel, dayNum, formattedDate } = getTrackerHistoryDateMeta(h, key, todayKey, hijriOffsetKey, refNow);
  const target = getWorshipDayObligatoryTarget(key);
  const count = getWorshipDayObligatoryTotalDone(state.worshipHistory, key);
  const isExcused = isWorshipDayExcused(state.worshipHistory, key);
  const isComplete = !isExcused && count >= target;
  const isPartial = !isExcused && count > 0 && count < target;
  const isToday = key === todayKey;
  const isSelected = key === activeDateKey;
  const srContext = formatTrackerDaySrContext(formattedDate, count, target, isExcused);
  const prayerDotsHtml = OBLIGATORY_PRAYER_IDS.map(pid => {
    const on = Boolean(state.worshipHistory[key]?.stations?.[pid]?.done);
    return `<span class="history-dot${on ? " on" : ""}"></span>`;
  }).join("");
  const fastingDotHtml = target > OBLIGATORY_PRAYER_IDS.length
    ? `<span class="history-dot is-fasting${getWorshipDayFastingStatus(state.worshipHistory, key) === "fasted" ? " on" : ""}"></span>`
    : "";
  const dotsHtml = prayerDotsHtml + fastingDotHtml;
  const className = `history-cell sl${isToday ? " is-today" : ""}${isExcused ? " is-excused" : (isComplete ? " is-complete" : (isPartial ? " is-partial" : ""))}${isSelected ? " is-selected" : ""}`;
  return { key, dowLabel, dayNum, count, target, isExcused, isSelected, srContext, dotsHtml, className };
}

function buildTrackerHistoryCellInnerHtml(cell) {
  return `<span class="history-day-lbl">${cell.dowLabel}</span><span class="history-date-num">${cell.dayNum}</span><span class="history-dots" aria-hidden="true">${cell.dotsHtml}</span><span class="history-count-lbl">${cell.isExcused ? "عذر" : `${cell.count}/${cell.target}`}</span><span class="sr-only"> — ${escapeHtml(cell.srContext)}</span>`;
}

function buildTrackerHistoryCellHtml(cell) {
  return `<button type="button" class="${cell.className}" data-date-key="${cell.key}" aria-pressed="${String(cell.isSelected)}">${buildTrackerHistoryCellInnerHtml(cell)}</button>`;
}

function createTrackerHistoryCellElement(cell) {
  const btn = el("button", { type: "button", className: cell.className, "data-date-key": cell.key, "aria-pressed": String(cell.isSelected) });
  btn.innerHTML = buildTrackerHistoryCellInnerHtml(cell);
  return btn;
}

function renderTrackerHistory(now, options = {}) {
  const grid = $("#trackerHistoryGrid");
  const curVal = $("#trackerCurrentStreakVal");
  const rangeBtn = $("#trackerHistoryRangeBtn");
  if (!grid) return;

  const refNow = resolveDate(now);
  const dateCtx = resolveTrackerDateContext(now);
  const todayHijri = dateCtx.todayHijri;
  const todayKey = dateCtx.todayKey;
  const activeDateKey = dateCtx.activeDateKey;
  const hijriOffsetKey = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const prevTodayKey = grid.dataset ? (grid.dataset.renderedTodayKey || "") : "";
  const prevHijriOffset = grid.dataset ? (grid.dataset.renderedHijriOffset || "") : "";
  const prevDays = grid.dataset ? Number(grid.dataset.renderedDays || 0) : 0;
  const sameDayContext = Boolean(prevTodayKey) && prevTodayKey === todayKey && prevHijriOffset === String(hijriOffsetKey);

  const shouldSkipStreaks = Boolean(options && options.skipStreaks) && sameDayContext && Boolean(curVal && curVal.textContent !== "");
  if (!shouldSkipStreaks) {
    syncTrackerStreakStatsUI(computeWorshipStreaksMemoized(state.worshipHistory, now));
  }

  const days = state.historyRangeDays === 30 ? 30 : 7;
  grid.classList.toggle("is-30", days === 30);
  if (rangeBtn) {
    rangeBtn.textContent = days === 30 ? "عرض 7 أيام" : "عرض 30 يوماً";
    rangeBtn.setAttribute("aria-expanded", String(days === 30));
  }

  const canIncrementalToggle =
    sameDayContext &&
    prevDays !== days &&
    ((prevDays === 7 && days === 30) || (prevDays === 30 && days === 7)) &&
    grid.childElementCount === prevDays &&
    typeof document !== "undefined" &&
    typeof document.createDocumentFragment === "function" &&
    typeof grid.insertBefore === "function" &&
    typeof grid.removeChild === "function";

  const getHistoryFallbackTarget = root => (
    root?.querySelector?.('button.history-cell[aria-pressed="true"]') || rangeBtn
  );

  if (canIncrementalToggle) {
    if (prevDays === 7 && days === 30) {
      const frag = document.createDocumentFragment();
      for (let i = 29; i >= 7; i--) {
        const cell = buildTrackerHistoryCellData(todayHijri, i, todayKey, activeDateKey, hijriOffsetKey, refNow);
        frag.appendChild(createTrackerHistoryCellElement(cell));
      }
      grid.insertBefore(frag, grid.firstElementChild || null);
    } else {
      const activeEl = document.activeElement;
      let focusWillBeRemoved = false;
      const removeCount = Math.min(23, grid.childElementCount);
      for (let i = 0; i < removeCount; i++) {
        const child = grid.firstElementChild;
        if (!child) break;
        if (activeEl && (child === activeEl || (typeof child.contains === "function" && child.contains(activeEl)))) {
          focusWillBeRemoved = true;
        }
        grid.removeChild(child);
      }
      if (focusWillBeRemoved) {
        const fallback = getHistoryFallbackTarget(grid);
        if (fallback && typeof fallback.focus === "function") {
          try { fallback.focus({ preventScroll: true }); } catch { fallback.focus(); }
        }
      }
    }
  } else {
    const cells = [];
    for (let i = days - 1; i >= 0; i--) {
      const cell = buildTrackerHistoryCellData(todayHijri, i, todayKey, activeDateKey, hijriOffsetKey, refNow);
      cells.push(buildTrackerHistoryCellHtml(cell));
    }
    preserveFocusAcrossRender(
      grid,
      () => {
        grid.innerHTML = cells.join("");
      },
      {
        getFocusKey: node => (node ? (node.getAttribute?.("data-date-key") || node.dataset?.dateKey || node.id || null) : null),
        resolveTarget: (key, root) => (
          root?.querySelector?.(`button.history-cell[data-date-key="${key}"]`) || null
        ),
        getFallbackTarget: getHistoryFallbackTarget
      }
    );
  }
  if (grid.dataset) {
    grid.dataset.renderedTodayKey = todayKey || "";
    grid.dataset.renderedHijriOffset = String(hijriOffsetKey);
    grid.dataset.renderedDays = String(days);
  }
  const excusedPauseToggle = $("#trackerExcusedPauseToggle");
  if (excusedPauseToggle) {
    excusedPauseToggle.checked = Boolean(state.excusedPauseActive);
  }
  bindTrackerDateNavHandlers();
}

function updateTrackerHistoryDhikrInPlace({ recomputeStreaks = false, now } = {}) {
  if (!state.renderedTabs || !state.renderedTabs.tracker) return;
  const grid = $("#trackerHistoryGrid");
  const dhikrVal = $("#trackerTodayDhikrVal");
  if (!grid && !dhikrVal) return;

  const todayStats = getTodayWorshipDhikrStats(state.worshipHistory, now);

  if (
    grid &&
    (grid.childElementCount === 0 ||
      (grid.dataset?.renderedTodayKey && todayStats.todayKey && grid.dataset.renderedTodayKey !== todayStats.todayKey))
  ) {
    renderTrackerHistory(now);
    return;
  }

  if (dhikrVal) {
    dhikrVal.textContent = String(todayStats.todayDhikrTotal);
  }
  if (recomputeStreaks) {
    syncTrackerStreakStatsUI(computeWorshipStreaksMemoized(state.worshipHistory, now), { includeDhikr: false });
  }
}

function renderTrackerTab() {
  const now = new Date();
  bindTrackerDateNavHandlers();
  renderTrackerChecklist(now);
  renderTrackerHistory(now);
  renderTrackerQada(now);
  lazyHooks.renderTasbihUI?.();
}

bindTrackerDateNavHandlers();

const trackerHistoryRangeBtn = $("#trackerHistoryRangeBtn");
if (trackerHistoryRangeBtn) {
  trackerHistoryRangeBtn.onclick = () => {
    state.historyRangeDays = state.historyRangeDays === 30 ? 7 : 30;
    renderTrackerHistory(undefined, { skipStreaks: true });
    announceStatus(state.historyRangeDays === 30 ? "تم توسيع السجل إلى 30 يوماً" : "تم تقليص السجل إلى 7 أيام");
  };
}
let pendingExcusedAlertSyncRafId = null;
let pendingExcusedAlertSyncTaskId = null;
let pendingExcusedAlertSyncTaskIsIdle = false;

function runExcusedAlertSync() {
  const syncNow = new Date();
  coreHooks.scheduleNextStationAlert?.(syncNow, state.stations || []);
  coreHooks.triggerBackgroundAlertSync?.({ now: syncNow, force: true });
}

function cancelScheduledExcusedAlertSync() {
  if (pendingExcusedAlertSyncRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(pendingExcusedAlertSyncRafId);
  }
  pendingExcusedAlertSyncRafId = null;
  if (pendingExcusedAlertSyncTaskId !== null) {
    if (pendingExcusedAlertSyncTaskIsIdle && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(pendingExcusedAlertSyncTaskId);
    } else if (typeof clearTimeout === "function") {
      clearTimeout(pendingExcusedAlertSyncTaskId);
    }
  }
  pendingExcusedAlertSyncTaskId = null;
  pendingExcusedAlertSyncTaskIsIdle = false;
}

function flushScheduledExcusedAlertSync() {
  if (pendingExcusedAlertSyncRafId === null && pendingExcusedAlertSyncTaskId === null) return;
  cancelScheduledExcusedAlertSync();
  runExcusedAlertSync();
}

function schedulePostPaintExcusedAlertSync() {
  cancelScheduledExcusedAlertSync();
  const runDeferred = () => {
    pendingExcusedAlertSyncTaskId = null;
    pendingExcusedAlertSyncTaskIsIdle = false;
    runExcusedAlertSync();
  };
  const schedulePostPaintTask = () => {
    pendingExcusedAlertSyncRafId = null;
    if (typeof requestIdleCallback === "function") {
      pendingExcusedAlertSyncTaskIsIdle = true;
      pendingExcusedAlertSyncTaskId = requestIdleCallback(runDeferred, { timeout: 250 });
    } else if (typeof setTimeout === "function") {
      pendingExcusedAlertSyncTaskIsIdle = false;
      pendingExcusedAlertSyncTaskId = setTimeout(runDeferred, 0);
    } else {
      runDeferred();
    }
  };
  if (typeof requestAnimationFrame === "function") {
    pendingExcusedAlertSyncRafId = requestAnimationFrame(schedulePostPaintTask);
  } else {
    schedulePostPaintTask();
  }
}

function applyExcusedPauseToggleUI(syncNow) {
  const dateCtx = resolveTrackerDateContext(syncNow);
  const todayKey = dateCtx.todayKey || getHijriDateKey(state.hijri) || getIslamicDayKey(syncNow);
  if (dateCtx.isAtToday) {
    const dayExcused = isWorshipDayExcused(state.worshipHistory, dateCtx.activeDateKey);
    syncTrackerExcusedStateUI($("#trackerChecklistCard"), dayExcused);
    renderTrackerFastingBox(dateCtx, syncNow);
  }
  if (!patchTrackerHistoryCellInPlace(todayKey, syncNow, dateCtx)) {
    renderTrackerHistory(syncNow);
  }
  if (state.dirtyTabs) {
    if (!state.renderedTabs?.library) state.dirtyTabs.library = true;
    if (!state.renderedTabs?.calendar) state.dirtyTabs.calendar = true;
  }
  if (todayKey === getHijriDateKey(state.hijri)) {
    coreHooks.refreshWorshipProgressUI?.();
  }
}

const trackerExcusedPauseToggle = $("#trackerExcusedPauseToggle");
if (trackerExcusedPauseToggle) {
  trackerExcusedPauseToggle.onchange = e => {
    const syncNow = new Date();
    const active = setExcusedPauseActive(e.target.checked, syncNow);
    applyExcusedPauseToggleUI(syncNow);
    schedulePostPaintExcusedAlertSync();
    toastAndAnnounce(
      active
        ? "تم تفعيل الإيقاف المؤقت للعذر الشرعي وحفظ السلسلة وكتم تنبيهات الأذان"
        : "تم إيقاف وضع العذر الشرعي"
    );
  };
}

/* Qada Repayment Planner, Estimator, Undo, & Backup */
function computeQadaCategoryProgress(remaining, baseline) {
  const rem = Math.max(0, Number(remaining) || 0);
  const base = Math.max(0, Number(baseline) || 0);
  if (base <= 0) {
    return { remaining: rem, baseline: 0, cleared: 0, percent: 0 };
  }
  const cleared = Math.max(0, base - rem);
  const percent = Math.max(0, Math.min(100, Math.round((cleared / base) * 100)));
  return { remaining: rem, baseline: base, cleared, percent };
}

function computeQadaProjection(ledgerInput, now = new Date()) {
  const ledger = normalizeQadaLedger(ledgerInput || ensureQadaLedger());
  const refNow = resolveDate(now);
  const tz = getActiveTimeZone();
  let maxObligatoryRemaining = 0;
  for (const id of OBLIGATORY_PRAYER_IDS) {
    if (ledger.counts[id] > maxObligatoryRemaining) {
      maxObligatoryRemaining = ledger.counts[id];
    }
  }
  let totalRemaining = 0;
  let totalBaseline = 0;
  let totalCleared = 0;
  for (const cat of QADA_CATEGORY_IDS) {
    const rem = ledger.counts[cat] || 0;
    const base = ledger.baselines[cat] || 0;
    totalRemaining += rem;
    totalBaseline += base;
    if (base > 0) totalCleared += Math.max(0, base - rem);
  }
  const overallPercent = totalBaseline > 0
    ? Math.max(0, Math.min(100, Math.round((totalCleared / totalBaseline) * 100)))
    : 0;
  const fastingRemaining = ledger.counts.fasting || 0;
  const ayatRemaining = ledger.counts.ayat || 0;
  const pace = ledger.dailyPace;
  let projectionMode = "empty";
  let daysNeeded = 0;
  if (maxObligatoryRemaining > 0) {
    projectionMode = "prayer";
    daysNeeded = Math.ceil(maxObligatoryRemaining / pace);
  } else if (fastingRemaining > 0) {
    projectionMode = "fasting";
    daysNeeded = fastingRemaining;
  } else if (ayatRemaining > 0) {
    projectionMode = "ayat";
  } else if (totalBaseline > 0 && totalRemaining === 0) {
    projectionMode = "complete";
  }
  const projectedCivil = daysNeeded > 0
    ? TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, tz), daysNeeded)
    : null;
  const projectedDate = projectedCivil
    ? TzDate.civilDateToZonedNoon(projectedCivil, tz)
    : null;
  let projectedDateLabel = "—";
  if (projectedCivil) {
    projectedDateLabel = formatGregorianDateAr(projectedCivil) || "—";
  } else if (projectionMode === "ayat") {
    projectedDateLabel = formatArCount(ayatRemaining, {
      one: "صلاة آيات واحدة متبقية",
      two: "صلاتا آيات متبقيتان",
      few: "صلوات آيات متبقية",
      many: "صلاة آيات متبقية",
      other: "صلاة آيات متبقية"
    });
  } else if (projectionMode === "complete") {
    projectedDateLabel = "مكتمل";
  }
  return {
    maxObligatoryRemaining,
    fastingRemaining,
    ayatRemaining,
    totalRemaining,
    totalBaseline,
    totalCleared,
    overallPercent,
    dailyPace: pace,
    daysNeeded,
    projectionMode,
    projectedDate,
    projectedDateLabel
  };
}

function setQadaDailyPace(pace) {
  const num = Number(pace);
  if (!isValidQadaPace(num)) return false;
  const ledger = reloadQadaLedgerFromStorage();
  ledger.dailyPace = num;
  saveQadaLedger();
  return true;
}

function undoQadaAction() {
  const ledger = reloadQadaLedgerFromStorage();
  if (!Array.isArray(ledger.recentLog) || ledger.recentLog.length === 0) return null;
  const last = ledger.recentLog.pop();
  ledger.counts = cloneQadaMap(last.prevCounts);
  ledger.baselines = cloneQadaMap(last.prevBaselines);
  if (isValidQadaPace(last.prevDailyPace)) {
    ledger.dailyPace = last.prevDailyPace;
  }
  saveQadaLedger();
  return last;
}

function validateQadaCategoryMapStrict(mapObj, fieldLabelAr) {
  if (!isPlainRecord(mapObj)) {
    return { ok: false, error: `تنسيق قسم ${fieldLabelAr} غير صالح في ملف النسخة الاحتياطية.` };
  }
  const keys = Object.keys(mapObj);
  for (const k of keys) {
    if (!QADA_CATEGORY_SET.has(k)) {
      return { ok: false, error: `يحتوي ملف النسخة الاحتياطية على فئة غير معروفة في ${fieldLabelAr}؛ يرجى التأكد من اختيار ملف صادر من التطبيق.` };
    }
  }
  for (const cat of QADA_CATEGORY_IDS) {
    const catLabel = QADA_CATEGORY_BY_ID[cat]?.plannerLabel || "إحدى فئات القضاء";
    if (!Object.hasOwn(mapObj, cat)) {
      return { ok: false, error: `ينقص ملف النسخة الاحتياطية فئة مطلوبة (${catLabel}) في ${fieldLabelAr}.` };
    }
    if (!isSafeQadaInt(mapObj[cat])) {
      return { ok: false, error: `يجب أن تكون قيمة ${catLabel} في ${fieldLabelAr} عدداً صحيحاً غير سالب.` };
    }
  }
  return { ok: true, map: cloneQadaMap(mapObj) };
}

const QADA_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
const QADA_IMPORT_SIZE_LIMIT_ERROR = "حجم ملف النسخة الاحتياطية يتجاوز الحد الأقصى المسموح به (2 ميجابايت). لم يتم تعديل بياناتك.";

function exceedsQadaImportLimit(rawInput) {
  if (typeof rawInput !== "string") return false;
  if (rawInput.length > QADA_IMPORT_MAX_BYTES) return true;
  if (rawInput.length * 4 > QADA_IMPORT_MAX_BYTES) {
    return new TextEncoder().encode(rawInput).byteLength > QADA_IMPORT_MAX_BYTES;
  }
  return false;
}

function validateQadaLedgerImport(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    if (exceedsQadaImportLimit(rawInput)) {
      return { ok: false, error: QADA_IMPORT_SIZE_LIMIT_ERROR };
    }
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return { ok: false, error: "تعذر قراءة ملف النسخة الاحتياطية؛ تأكد من سلامة تنسيق الملف وأعد المحاولة." };
    }
  }
  if (!isPlainRecord(parsed)) {
    return { ok: false, error: "بنية ملف النسخة الاحتياطية غير صالحة؛ يرجى اختيار ملف نسخة احتياطية صادر من التطبيق." };
  }
  for (const key of Object.keys(parsed)) {
    if (!QADA_ALLOWED_BACKUP_KEYS.has(key)) {
      return { ok: false, error: "يحتوي ملف النسخة الاحتياطية على بيانات غير مدعومة؛ يرجى التأكد من أن الملف صادر من سجل القضاء في التطبيق." };
    }
  }
  if (parsed.version !== undefined && parsed.version !== 1) {
    return { ok: false, error: "إصدار ملف النسخة الاحتياطية غير مدعوم." };
  }
  if (parsed.exportedAt !== undefined && typeof parsed.exportedAt !== "string") {
    return { ok: false, error: "تاريخ التصدير في ملف النسخة الاحتياطية غير صالح." };
  }

  const countsCheck = validateQadaCategoryMapStrict(parsed.counts, "الأعداد المتبقية");
  if (!countsCheck.ok) return countsCheck;

  const baselinesCheck = validateQadaCategoryMapStrict(parsed.baselines, "الأعداد الأساسية");
  if (!baselinesCheck.ok) return baselinesCheck;

  if (!isValidQadaPace(parsed.dailyPace)) {
    return { ok: false, error: "قيمة وتيرة السداد اليومية يجب أن تكون عدداً صحيحاً بين 1 و 5." };
  }

  let recentLog = [];
  if (parsed.recentLog !== undefined) {
    if (!Array.isArray(parsed.recentLog)) {
      return { ok: false, error: "بيانات السجل الأخير في ملف النسخة الاحتياطية غير صالحة؛ يجب أن تكون قائمة صحيحة." };
    }
    for (const item of parsed.recentLog) {
      if (!isPlainRecord(item)) {
        return { ok: false, error: "يحتوي السجل الأخير في ملف النسخة الاحتياطية على عناصر غير صالحة." };
      }
    }
    recentLog = parsed.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }

  let autoAccrualEnabled = false;
  if (parsed.autoAccrualEnabled !== undefined) {
    if (typeof parsed.autoAccrualEnabled !== "boolean") {
      return { ok: false, error: "إعداد الترحيل التلقائي للفوائت في ملف النسخة الاحتياطية غير صالح." };
    }
    autoAccrualEnabled = parsed.autoAccrualEnabled;
  }

  let lastReconciledDate = "";
  if (parsed.lastReconciledDate !== undefined) {
    if (typeof parsed.lastReconciledDate !== "string" || (parsed.lastReconciledDate !== "" && !isQadaValidHijriKey(parsed.lastReconciledDate))) {
      return { ok: false, error: "آخر تاريخ تسوية للفوائت في ملف النسخة الاحتياطية غير صالح." };
    }
    lastReconciledDate = parsed.lastReconciledDate;
  }

  let reconciledDates = [];
  if (parsed.reconciledDates !== undefined) {
    if (!Array.isArray(parsed.reconciledDates)) {
      return { ok: false, error: "قائمة التواريخ المسوّاة في ملف النسخة الاحتياطية غير صالحة." };
    }
    for (const key of parsed.reconciledDates) {
      if (typeof key !== "string" || !isQadaValidHijriKey(key)) {
        return { ok: false, error: "تحتوي قائمة التواريخ المسوّاة في ملف النسخة الاحتياطية على تاريخ غير صالح." };
      }
    }
    reconciledDates = parsed.reconciledDates;
  }

  return {
    ok: true,
    ledger: normalizeQadaLedger({
      counts: countsCheck.map,
      baselines: baselinesCheck.map,
      dailyPace: parsed.dailyPace,
      recentLog,
      autoAccrualEnabled,
      lastReconciledDate,
      reconciledDates
    })
  };
}

function importQadaLedgerJson(rawInput, now = new Date()) {
  const result = validateQadaLedgerImport(rawInput);
  if (!result.ok) return result;
  const prevLedger = reloadQadaLedgerFromStorage();
  recordQadaUndoSnapshot(prevLedger, { type: "import" }, now);
  const snapshotEntry = prevLedger.recentLog[prevLedger.recentLog.length - 1];
  const nextLedger = normalizeQadaLedger(result.ledger);
  if (snapshotEntry) {
    pushQadaRecentLog(nextLedger, snapshotEntry);
  }
  state.qadaLedger = nextLedger;
  saveQadaLedger();
  return { ok: true, ledger: state.qadaLedger };
}

let qadaActiveTab = "manual";
let qadaCustomType = "prayer";

function syncQadaTabsUI() {
  const isManual = qadaActiveTab !== "custom";
  const tabManual = $("#qadaTabManual");
  const tabCustom = $("#qadaTabCustom");
  const panelManual = $("#qadaPanelManual");
  const panelCustom = $("#qadaPanelCustom");
  if (tabManual) {
    tabManual.setAttribute("aria-selected", String(isManual));
    tabManual.tabIndex = isManual ? 0 : -1;
  }
  if (tabCustom) {
    tabCustom.setAttribute("aria-selected", String(!isManual));
    tabCustom.tabIndex = !isManual ? 0 : -1;
  }
  if (panelManual) panelManual.hidden = !isManual;
  if (panelCustom) panelCustom.hidden = isManual;
}

function switchQadaTab(tab, { focusTab = false, now = new Date() } = {}) {
  qadaActiveTab = tab === "custom" ? "custom" : "manual";
  syncQadaTabsUI();
  renderQadaProjectionBox(now);
  if (focusTab) {
    const target = qadaActiveTab === "custom" ? $("#qadaTabCustom") : $("#qadaTabManual");
    if (target && typeof target.focus === "function") target.focus();
  }
  return qadaActiveTab;
}

function syncQadaCustomTypeUI() {
  const isFasting = qadaCustomType === "fasting";
  const typeGroup = $("#qadaCustomTypeGroup");
  if (typeGroup && typeof typeGroup.querySelectorAll === "function") {
    typeGroup.querySelectorAll("[data-qada-custom-type]").forEach(btn => {
      const t = btn.getAttribute("data-qada-custom-type") === "fasting" ? "fasting" : "prayer";
      btn.setAttribute("aria-pressed", String(t === qadaCustomType));
    });
  }
  const paceWrap = $("#qadaPaceWrap");
  if (paceWrap) {
    paceWrap.hidden = isFasting;
  }
  const hijriWrap = $("#qadaHijriWrap");
  if (hijriWrap) {
    hijriWrap.hidden = !isFasting;
  }
  const hijriHint = $("#qadaHijriHint");
  if (hijriHint) {
    hijriHint.textContent = "رمضان 30 يوم، وسنة تحسب رمضان + ايام فريضة";
  }
  const submitLabel = $("#qadaCalcSubmitLabel");
  if (submitLabel) {
    submitLabel.textContent = "إضافة إلى السجل";
  }
}

function readQadaCustomFormInputs() {
  const isFasting = qadaCustomType === "fasting";
  return {
    customType: isFasting ? "fasting" : "prayer",
    hijriYears: isFasting ? ($("#qadaCalcHijriYears")?.value ?? "0") : "0",
    ramadanCount: isFasting ? ($("#qadaCalcRamadan")?.value ?? "0") : "0",
    years: $("#qadaCalcYears")?.value ?? "0",
    months: $("#qadaCalcMonths")?.value ?? "0",
    days: $("#qadaCalcDays")?.value ?? "0",
    pace: $("#qadaPaceInput")?.value ?? ""
  };
}

function parseLiveQadaPace(rawPace, fallbackPace) {
  const str = typeof rawPace === "string" ? rawPace.trim() : String(rawPace ?? "").trim();
  if (!str) return { ok: true, value: fallbackPace, empty: true };
  const num = Number(str);
  if (!isValidQadaPace(num)) {
    return { ok: false, value: fallbackPace, empty: false };
  }
  return { ok: true, value: num, empty: false };
}

function computeQadaCustomAddInput(raw = {}) {
  const customType = raw.customType === "fasting" ? "fasting" : "prayer";
  const isFasting = customType === "fasting";
  const dur = parseQadaDurationFields(raw, { includeHijri: isFasting, isFasting });
  const parsedFields = dur.fields;
  const customBase = { allZero: false, customType, durationDays: 0 };
  if (!dur.ok) {
    return buildQadaCalcResult(parsedFields, {
      ...customBase,
      error: isFasting
        ? `يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (رمضان وسنوات الفريضة والسنوات ${formatLtrRange(0, 100)}، الأشهر ${formatLtrRange(0, 1200)}، الأيام ${formatLtrRange(0, 36500)}).`
        : `يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (السنوات ${formatLtrRange(0, 100)}، الأشهر ${formatLtrRange(0, 1200)}، الأيام ${formatLtrRange(0, 36500)}).`
    });
  }
  const durationDays = dur.durationDays;
  if (durationDays === 0) {
    return buildQadaCalcResult(parsedFields, {
      ...customBase,
      allZero: true,
      error: isFasting
        ? "يرجى إدخال مدة واحدة على الأقل (رمضان أو سنوات فريضة أو أيام أو أشهر أو سنوات) للإضافة إلى السجل."
        : "يرجى إدخال مدة واحدة على الأقل (أيام أو أشهر أو سنوات) للإضافة إلى السجل."
    });
  }
  const prayerDays = isFasting ? 0 : durationDays;
  const fastingDays = isFasting ? durationDays : 0;
  const computedFields = { ...parsedFields, prayerDays, fastingDays };
  if (durationDays > QADA_MAX_COUNT) {
    return buildQadaCalcResult(computedFields, {
      ...customBase,
      durationDays,
      error: "القيمة المدخلة تتجاوز الحد المسموح به."
    });
  }
  return buildQadaCalcResult(computedFields, {
    ...customBase,
    ok: true,
    durationDays
  });
}

function renderQadaProjectionBox(now = new Date()) {
  const projDateEl = $("#qadaProjectedDateVal");
  const projSubEl = $("#qadaProjectedDaysSub");
  if (!projDateEl && !projSubEl) return;

  const ledger = ensureQadaLedger();
  const refNow = resolveDate(now);
  const raw = readQadaCustomFormInputs();
  const livePaceRes = parseLiveQadaPace(raw.pace, ledger.dailyPace || 1);
  const pace = livePaceRes.ok ? livePaceRes.value : (ledger.dailyPace || 1);
  const proj = computeQadaProjection({ ...ledger, dailyPace: pace }, refNow);

  const formatShiftedFinishDate = (daysDelta) => (
    formatGregorianDateAr(TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, getActiveTimeZone()), daysDelta)) || "—"
  );

  if (qadaActiveTab === "custom") {
    const customCalc = computeQadaCustomAddInput(raw);
    if (customCalc.ok) {
      if (customCalc.customType === "prayer") {
        const projectedPrayerDays = Math.max(
          ...OBLIGATORY_PRAYER_IDS.map(id => (ledger.counts[id] || 0) + customCalc.prayerDays)
        );
        const daysNeeded = Math.ceil(projectedPrayerDays / pace);
        if (projDateEl) projDateEl.textContent = formatShiftedFinishDate(daysNeeded);
        if (projSubEl) {
          projSubEl.textContent = `بعد إضافة ${formatArCount(customCalc.totalPrayers, { one: "صلاة واحدة", two: "صلاتين", few: "صلوات", many: "صلاة", other: "صلاة" })}: الإتمام بعد ${formatArCount(daysNeeded, QADA_DAY_FORMS)} (وتيرة ${pace}/يوم)`;
        }
        return;
      }
      const nextFasting = (ledger.counts.fasting || 0) + customCalc.fastingDays;
      if (projDateEl) projDateEl.textContent = formatShiftedFinishDate(nextFasting);
      if (projSubEl) {
        projSubEl.textContent = `بعد إضافة ${formatArCount(customCalc.fastingDays, QADA_FASTING_DAY_FORMS)}: الإتمام بعد ${formatArCount(nextFasting, QADA_DAY_FORMS)} (يوم صيام/يوم)`;
      }
      return;
    }
  }

  if (projDateEl) {
    projDateEl.textContent = proj.projectedDateLabel;
  }
  if (projSubEl) {
    if (proj.projectionMode === "prayer") {
      projSubEl.textContent = `بعد ${formatArCount(proj.daysNeeded, QADA_DAY_FORMS)} (وتيرة ${proj.dailyPace}/يوم)`;
    } else if (proj.projectionMode === "fasting") {
      projSubEl.textContent = `قضاء الصيام بعد ${formatArCount(proj.daysNeeded, QADA_DAY_FORMS)} (يوم صيام/يوم)`;
    } else if (proj.projectionMode === "ayat") {
      projSubEl.textContent = "تُقضى صلاة الآيات حسب استطاعتك دون حد يومي";
    } else if (proj.projectionMode === "complete") {
      projSubEl.textContent = "أتممت جميع الفوائت المسجلة";
    } else {
      projSubEl.textContent = `وتيرة ${formatArCount(proj.dailyPace, QADA_PACE_DAY_FORMS)}/يوم`;
    }
  }
}

function getQadaFallbackFocusTarget(card) {
  if (!card) return null;
  const logBtn = $("#qadaLogDayBtn");
  const target =
    (qadaActiveTab === "custom" ? $("#qadaTabCustom") : null) ||
    (logBtn && !logBtn.disabled ? logBtn : null) ||
    $("#qadaTabManual") ||
    $("#qadaLedgerCategoryList [data-qada-action=\"inc\"]") ||
    card;
  if (target === card && typeof card.hasAttribute === "function" && !card.hasAttribute("tabindex")) {
    card.setAttribute("tabindex", "-1");
  }
  return target;
}

function clearQadaLedgerInputError() {
  const errEl = $("#qadaLedgerError");
  const list = $("#qadaLedgerCategoryList");
  const inputs = list && typeof list.querySelectorAll === "function"
    ? Array.from(list.querySelectorAll('.qada-count-input[aria-invalid="true"]'))
    : [];
  clearFieldError(inputs, errEl);
}

function setQadaLedgerInputError(input, cat) {
  clearQadaLedgerInputError();
  const label = QADA_CATEGORY_BY_ID[cat]?.plannerLabel || "القضاء";
  const msg = `قيمة ${label} غير صالحة. يرجى إدخال عدد صحيح بين 0 و${QADA_MAX_COUNT}.`;
  setFieldError(input, $("#qadaLedgerError"), msg);
  return msg;
}

function getQadaCustomAllInputs() {
  return [...QADA_CALC_DURATION_SELS, "#qadaPaceInput"].map(sel => $(sel)).filter(Boolean);
}

function getQadaCustomActiveDurationInputs(customType = qadaCustomType) {
  const sels = customType === "fasting"
    ? ["#qadaCalcRamadan", "#qadaCalcDays"]
    : ["#qadaCalcHijriYears", "#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays"];
  return sels.map(sel => $(sel)).filter(el => el && !el.hidden && !(typeof el.closest === "function" && el.closest("[hidden]")));
}

function clearQadaCalcError() {
  clearFieldError(getQadaCustomAllInputs(), $("#qadaCalcError"));
}

function setQadaCalcError(inputs, msg, options = { focus: true, announce: true }) {
  clearQadaCalcError();
  setFieldError(inputs, $("#qadaCalcError"), msg, options);
}

function formatQadaCategoryMeta(base, prog) {
  return base > 0 ? `تم قضاء ${prog.cleared} من ${base} (${prog.percent}%)` : "لا يوجد قضاء مسجل بعد";
}

function showQadaBoxError(boxSel, msg) {
  const errBox = $(boxSel);
  if (errBox) {
    errBox.textContent = msg;
    errBox.hidden = false;
  }
  announceStatus(msg);
}

function setQadaProgressFill(fill, pct) {
  if (fill?.style) {
    fill.style.transform = `scaleX(${Math.max(0, Math.min(1, pct / 100))})`;
  }
}

function renderTrackerQada(now = new Date()) {
  const card = $("#trackerQadaCard");
  if (!card) return;
  const ledger = ensureQadaLedger();
  const proj = computeQadaProjection(ledger, now);

  const pill = $("#qadaSummaryPill");
  if (pill) {
    pill.textContent = proj.totalRemaining > 0
      ? formatArCount(proj.totalRemaining, QADA_REMAINING_FORMS)
      : (proj.totalBaseline > 0 ? "مكتمل 100%" : "0 متبقٍ");
    pill.classList.toggle("complete", proj.totalBaseline > 0 && proj.totalRemaining === 0);
  }
  const totalRemEl = $("#qadaTotalRemainingVal");
  if (totalRemEl) totalRemEl.textContent = String(proj.totalRemaining);
  const pctEl = $("#qadaOverallPercentVal");
  if (pctEl) pctEl.textContent = `${proj.overallPercent}%`;

  const pending = getPendingQadaAccrual(state.worshipHistory, ledger, now);
  applyQadaAccrualBanner(pending);

  const { isEmptyLedger, isZeroState } = isQadaZeroStateActive(proj, pending);
  const hasUndoLog = Array.isArray(ledger.recentLog) && ledger.recentLog.length > 0;
  preserveFocusAcrossRender(card, () => {
    card.classList.toggle("is-qada-zero-state", isZeroState);

    const overviewRow = $("#qadaOverviewRow");
    if (overviewRow) overviewRow.hidden = false;
    const actionsRow = $("#qadaActionsRow") || card.querySelector?.(".qada-actions-row");
    if (actionsRow) actionsRow.hidden = false;
    const paceWrap = $("#qadaPaceWrap") || card.querySelector?.(".qada-pace-wrap");
    if (paceWrap) paceWrap.hidden = qadaCustomType === "fasting";
    const hijriWrap = $("#qadaHijriWrap") || card.querySelector?.(".qada-hijri-wrap");
    if (hijriWrap) hijriWrap.hidden = qadaCustomType !== "fasting";
    const backupRow = $("#qadaBackupRow") || card.querySelector?.(".qada-backup-row");
    if (backupRow) backupRow.hidden = false;
    const resetAskBtn = $("#trackerQadaResetAskBtn");
    if (resetAskBtn) resetAskBtn.hidden = isEmptyLedger;
    const logDayBtn = $("#qadaLogDayBtn");
    if (logDayBtn) logDayBtn.disabled = proj.maxObligatoryRemaining <= 0;
    const undoBtn = $("#qadaUndoBtn");
    if (undoBtn) undoBtn.disabled = !hasUndoLog;
    const paceInput = $("#qadaPaceInput");
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    if (paceInput && paceInput !== activeEl) paceInput.value = String(ledger.dailyPace || 1);

    const list = $("#qadaLedgerCategoryList");
    if (list) {
      list.hidden = false;
      const existingRows = typeof list.querySelectorAll === "function" ? list.querySelectorAll(":scope > .qada-row[data-qada-cat]") : null;
      if (existingRows && existingRows.length === QADA_CATEGORIES.length) {
        for (let i = 0; i < QADA_CATEGORIES.length; i++) {
          const cat = QADA_CATEGORIES[i], row = existingRows[i];
          if (!row || row.getAttribute("data-qada-cat") !== cat.id) continue;
          const rem = ledger.counts[cat.id] || 0, base = ledger.baselines[cat.id] || 0, prog = computeQadaCategoryProgress(rem, base);
          const metaEl = row.querySelector(".qada-row-meta");
          if (metaEl) metaEl.textContent = formatQadaCategoryMeta(base, prog);
          const decBtn = row.querySelector(".qada-step-btn.is-dec");
          if (decBtn) decBtn.disabled = rem <= 0;
          const inp = row.querySelector(".qada-count-input");
          if (inp && inp !== activeEl) inp.value = String(rem);
          const track = row.querySelector(".qada-progress-track");
          if (track) { track.setAttribute("aria-valuenow", String(prog.percent)); track.setAttribute("aria-valuetext", `${prog.percent}%`); }
          const fill = row.querySelector(".qada-progress-fill");
          if (fill) { fill.setAttribute("data-qada-pct", String(prog.percent)); setQadaProgressFill(fill, prog.percent); }
          const pctSpan = row.querySelector(".qada-progress-pct");
          if (pctSpan) pctSpan.textContent = `${prog.percent}%`;
        }
      } else {
        list.innerHTML = QADA_CATEGORIES.map(cat => {
          const rem = ledger.counts[cat.id] || 0, base = ledger.baselines[cat.id] || 0, prog = computeQadaCategoryProgress(rem, base);
          return `<div class="qada-row" role="listitem" data-qada-cat="${cat.id}">
          <div class="qada-row-top">
            <div class="qada-row-info"><span class="qada-row-name">${cat.plannerLabel}</span><span class="qada-row-meta">${escapeHtml(formatQadaCategoryMeta(base, prog))}</span></div>
            <div class="qada-stepper" role="group" aria-label="تعديل عدد ${cat.plannerLabel}">
              <button type="button" class="qada-step-btn is-dec sl" data-qada-action="dec" data-qada-cat="${cat.id}" aria-label="${escapeHtml(buildAccessibleButtonLabel(["−1"], `إنقاص ${cat.plannerLabel} بمقدار 1`))}"${rem <= 0 ? " disabled" : ""}>−1</button>
              <input type="number" class="qada-count-input" data-qada-input="${cat.id}" min="0" max="${QADA_MAX_COUNT}" step="1" inputmode="numeric" value="${rem}" aria-label="عدد ${cat.plannerLabel} المتبقي">
              <button type="button" class="qada-step-btn is-inc sl" data-qada-action="inc" data-qada-cat="${cat.id}" aria-label="${escapeHtml(buildAccessibleButtonLabel(["+1"], `زيادة ${cat.plannerLabel} بمقدار 1`))}">+1</button>
            </div>
          </div>
          <div class="qada-progress-wrap">
            <div class="qada-progress-track" role="progressbar" aria-valuenow="${prog.percent}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${prog.percent}%" aria-label="تقدم ${cat.plannerLabel}"><div class="qada-progress-fill" data-qada-pct="${prog.percent}"></div></div>
            <span class="qada-progress-pct">${prog.percent}%</span>
          </div>
        </div>`;
        }).join("");
        if (typeof list.querySelectorAll === "function") {
          for (const fill of list.querySelectorAll(".qada-progress-fill[data-qada-pct]")) {
            setQadaProgressFill(fill, fill.getAttribute("data-qada-pct"));
          }
        }
      }
    }
  }, { getFallbackTarget: getQadaFallbackFocusTarget });

  bindQadaTabAndFormHandlers();
  syncQadaTabsUI();
  syncQadaCustomTypeUI();
  renderQadaProjectionBox(now);
}

function triggerQadaImportPicker() {
  const errBox = $("#qadaImportError");
  if (errBox) errBox.hidden = true;
  pendingQadaImportPayload = null;
  const input = $("#qadaImportInput");
  if (input) {
    input.value = "";
    input.click();
  }
}

function resetQadaCalcInputs() {
  for (const sel of QADA_CALC_DURATION_SELS) {
    const el = $(sel);
    if (el) el.value = "0";
  }
}

function commitUnifiedQadaCalc() {
  const raw = readQadaCustomFormInputs();
  const customCalc = computeQadaCustomAddInput(raw);
  if (!customCalc.ok) {
    setQadaCalcError(getQadaCustomActiveDurationInputs(raw.customType), customCalc.error);
    return false;
  }
  const currentPace = ensureQadaLedger().dailyPace || 1;
  let nextPace = currentPace;
  if (customCalc.customType !== "fasting") {
    const paceRes = parseLiveQadaPace(raw.pace, currentPace);
    if (!paceRes.ok) {
      setQadaCalcError($("#qadaPaceInput"), QADA_PACE_ERROR);
      return false;
    }
    nextPace = paceRes.value;
  }
  const payload = customCalc.customType === "fasting"
    ? { hijriYears: 0, ramadanCount: 0, years: 0, months: 0, days: 0, fastingDays: customCalc.fastingDays, ayatCount: 0, mode: "add" }
    : { hijriYears: 0, ramadanCount: 0, years: customCalc.years, months: customCalc.months, days: customCalc.days, fastingDays: 0, ayatCount: 0, mode: "add", dailyPace: nextPace };
  const res = applyQadaDurationCalculation(payload);
  if (!res.ok) {
    setQadaCalcError(getQadaCustomActiveDurationInputs(customCalc.customType), res.error);
    return false;
  }
  clearQadaCalcError();
  resetQadaCalcInputs();
  renderTrackerQada();
  toastAndAnnounce(`تمت ${formatQadaCalcSummary(res.calc)}`);
  return true;
}

function bindQadaTabAndFormHandlers() {
  bindClickOnce("#qadaTabManual", () => switchQadaTab("manual"));
  bindClickOnce("#qadaTabCustom", () => switchQadaTab("custom"));
  const tabsBar = $("#qadaTabs");
  if (markElementBound(tabsBar)) {
    bindTablistKeyboard(
      tabsBar,
      () => [$("#qadaTabManual"), $("#qadaTabCustom")],
      (_nextTab, idx) => {
        switchQadaTab(idx === 1 ? "custom" : "manual", { focusTab: true });
      }
    );
  }
  const typeGroup = $("#qadaCustomTypeGroup");
  if (typeGroup && typeof typeGroup.addEventListener === "function" && markElementBound(typeGroup)) {
    typeGroup.addEventListener("click", e => {
      const btn = e.target?.closest?.("[data-qada-custom-type]") || null;
      if (!btn) return;
      qadaCustomType = btn.getAttribute("data-qada-custom-type") === "fasting" ? "fasting" : "prayer";
      clearQadaCalcError();
      syncQadaCustomTypeUI();
      renderQadaProjectionBox();
      announceStatus(qadaCustomType === "fasting" ? "تم اختيار إضافة أيام الصيام" : "تم اختيار إضافة الصلوات اليومية");
    });
  }
  for (const inputId of QADA_CALC_DURATION_SELS) {
    const inp = $(inputId);
    if (inp && typeof inp.addEventListener === "function" && markElementBound(inp)) {
      inp.addEventListener("input", () => {
        clearQadaCalcError();
        renderQadaProjectionBox();
      });
    }
  }
  const paceInput = $("#qadaPaceInput");
  if (paceInput && typeof paceInput.addEventListener === "function" && markElementBound(paceInput)) {
    paceInput.addEventListener("input", () => {
      const paceRes = parseLiveQadaPace(paceInput.value, ensureQadaLedger().dailyPace || 1);
      if (paceRes.ok && !paceRes.empty) {
        clearQadaCalcError();
        setQadaDailyPace(paceRes.value);
      }
      renderQadaProjectionBox();
    });
    paceInput.addEventListener("change", () => {
      const paceRes = parseLiveQadaPace(paceInput.value, ensureQadaLedger().dailyPace || 1);
      if (!paceRes.ok || paceRes.empty) {
        paceInput.value = String(ensureQadaLedger().dailyPace || 1);
        if (!paceRes.ok) setQadaCalcError(paceInput, QADA_PACE_ERROR, { focus: false, announce: true });
        renderQadaProjectionBox();
        return;
      }
      clearQadaCalcError();
      if (setQadaDailyPace(paceRes.value)) {
        renderQadaProjectionBox();
        announceStatus(`تم ضبط وتيرة السداد اليومية على ${formatArCount(paceRes.value, QADA_PACE_DAY_FORMS)} في اليوم`);
      }
    });
  }
  bindClickOnce("#qadaCalcSubmitBtn", () => commitUnifiedQadaCalc());
  bindClickOnce("#qadaLogDayBtn", () => {
    if (logQadaDay()) {
      renderTrackerQada();
      toast("تم تسجيل قضاء يوم كامل للفرائض الخمس");
      announceStatus("تم إنقاص الفرائض الخمس بمقدار 1 وتسجيل قضاء يوم كامل");
    } else {
      toast("لا توجد فرائض متبقية للتسجيل");
    }
  });
  bindClickOnce("#qadaUndoBtn", () => {
    if (undoQadaAction()) {
      renderTrackerQada();
      toastAndAnnounce("تم التراجع عن آخر تعديل في سجل القضاء");
    }
  });
}

bindQadaTabAndFormHandlers();

const qadaCategoryList = $("#qadaLedgerCategoryList");
if (qadaCategoryList) {
  qadaCategoryList.addEventListener("click", e => {
    const btn = e.target.closest("[data-qada-action][data-qada-cat]");
    if (!btn) return;
    clearQadaLedgerInputError();
    const cat = btn.getAttribute("data-qada-cat");
    const action = btn.getAttribute("data-qada-action");
    const delta = action === "dec" ? -1 : 1;
    if (adjustQadaCategory(cat, delta)) {
      renderTrackerQada();
      const label = QADA_CATEGORY_BY_ID[cat]?.plannerLabel || "";
      announceStatus(delta < 0 ? `تم تسجيل قضاء ${label}` : `تمت إضافة 1 إلى ${label}`);
    }
  });
  qadaCategoryList.addEventListener("input", e => {
    const input = e.target.closest(".qada-count-input[data-qada-input]");
    if (!input) return;
    clearQadaLedgerInputError();
  });
  qadaCategoryList.addEventListener("change", e => {
    const input = e.target.closest(".qada-count-input[data-qada-input]");
    if (!input) return;
    const cat = input.getAttribute("data-qada-input");
    const rawStr = String(input.value ?? "").trim();
    const parsed = rawStr === "" ? 0 : Number(rawStr);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > QADA_MAX_COUNT) {
      const ledger = ensureQadaLedger();
      input.value = String(ledger.counts[cat] || 0);
      setQadaLedgerInputError(input, cat);
      toast("يرجى إدخال عدد صحيح غير سالب");
      return;
    }
    clearQadaLedgerInputError();
    if (setQadaCategoryCount(cat, parsed)) {
      renderTrackerQada();
      const label = QADA_CATEGORY_BY_ID[cat]?.plannerLabel || "";
      announceStatus(`تم تحديث عدد ${label} إلى ${parsed}`);
    } else {
      input.value = String(ensureQadaLedger().counts[cat] || 0);
    }
  });
  qadaCategoryList.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const input = e.target.closest(".qada-count-input[data-qada-input]");
    if (!input) return;
    e.preventDefault();
    input.blur();
  });
}

async function parseQadaImportFileText(rawText) {
  const trimmed = typeof rawText === "string" ? rawText.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "ملف النسخة الاحتياطية فارغ؛ يرجى اختيار ملف صالح." };
  }
  if (typeof coreHooks.decodeBackupCode === "function" && /AMLI1:(?:GZ|RAW|ENC):/i.test(trimmed)) {
    try {
      const decoded = await coreHooks.decodeBackupCode(trimmed, "");
      if (decoded && decoded.needsPassphrase) {
        return {
          ok: false,
          error: "هذا الملف محمي بكلمة مرور؛ يرجى استيراده من الإعدادات ثم النسخ الاحتياطي والاستعادة."
        };
      }
      const env = decoded && decoded.envelope;
      if (env && typeof env === "object" && !Array.isArray(env)) {
        if (env.schemaVersion === 1 && env.data && typeof env.data === "object") {
          if (!Object.hasOwn(env.data, QADA_LEDGER_KEY)) {
            return { ok: false, error: "لا يحتوي ملف النسخة الاحتياطية على بيانات سجل القضاء." };
          }
          return validateQadaLedgerImport(env.data[QADA_LEDGER_KEY]);
        }
        return validateQadaLedgerImport(env);
      }
    } catch {
      return { ok: false, error: "تعذر قراءة ملف النسخة الاحتياطية؛ تأكد من سلامة الملف وأعد المحاولة." };
    }
  }
  return validateQadaLedgerImport(trimmed);
}

let pendingQadaImportPayload = null;

function commitQadaImportPayload(rawOrLedger) {
  const errBox = $("#qadaImportError");
  const res = importQadaLedgerJson(rawOrLedger);
  if (!res.ok) {
    showQadaBoxError("#qadaImportError", res.error);
    return false;
  }
  if (errBox) errBox.hidden = true;
  pendingQadaImportPayload = null;
  closeModal({ fallbackFocusTarget: () => $("#qadaImportBtn") });
  renderTrackerQada();
  toast("تم استيراد سجل القضاء بنجاح");
  announceStatus("تم استعادة سجل القضاء من النسخة الاحتياطية بنجاح");
  return true;
}

function openQadaImportConfirmModal(incomingLedger, currentTotal, triggerEl = null) {
  pendingQadaImportPayload = incomingLedger;
  const incomingTotal = getQadaTotalCount(incomingLedger);
  const confirmMsg = `تحذير: سيؤدي الاستيراد إلى استبدال السجل الحالي (${formatArCount(currentTotal, QADA_REMAINING_FORMS)}) بالسجل الوارد (${formatArCount(incomingTotal, QADA_REMAINING_FORMS)}). يمكنك التراجع لاحقاً من زر التراجع. هل تريد المتابعة؟`;
  coreHooks.openConfirmModal({
    title: "تأكيد استيراد سجل القضاء",
    messageText: confirmMsg,
    messageId: "qadaImportConfirmText",
    cancelId: "qadaImportCancelBtn",
    cancelLabel: "إلغاء",
    confirmId: "qadaImportConfirmBtn",
    confirmLabel: "تأكيد الاستيراد",
    triggerEl: triggerEl || $("#qadaImportBtn"),
    announceText: "يرجى تأكيد استيراد سجل القضاء قبل استبدال السجل الحالي",
    onMissingDialog: () => commitQadaImportPayload(incomingLedger),
    onClose: () => {
      pendingQadaImportPayload = null;
    },
    onConfirm: () => {
      if (!pendingQadaImportPayload) return;
      commitQadaImportPayload(pendingQadaImportPayload);
    }
  });
}

function openQadaResetConfirmModal(triggerEl = null) {
  coreHooks.openConfirmModal({
    title: "تأكيد تصفير سجل القضاء",
    messageText: "هل تريد تصفير جميع عدادات قضاء الصلوات والصيام؟",
    reminderText: "تأكد من نسخ اعمالك احتياطيا",
    cancelId: "trackerQadaResetCancelBtn",
    cancelLabel: "إلغاء",
    confirmId: "trackerQadaResetConfirmBtn",
    confirmLabel: "تأكيد التصفير",
    triggerEl: triggerEl || $("#trackerQadaResetAskBtn"),
    onConfirm: () => {
      resetQadaLedger();
      renderTrackerQada();
      closeModal({
        fallbackFocusTarget: () => {
          const undoBtn = $("#qadaUndoBtn");
          return (undoBtn && !undoBtn.disabled ? undoBtn : null) || $("#qadaTabManual") || $("#trackerQadaResetAskBtn");
        }
      });
      toast("تم تصفير سجل القضاء");
      announceStatus("تم تصفير سجل قضاء الصلوات والصيام");
    }
  });
}

const qadaImportBtn = $("#qadaImportBtn");
const qadaImportInput = $("#qadaImportInput");
if (qadaImportBtn && qadaImportInput) {
  qadaImportBtn.onclick = () => {
    triggerQadaImportPicker();
  };
  qadaImportInput.addEventListener("change", async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const errBox = $("#qadaImportError");
    const failImport = msg => {
      pendingQadaImportPayload = null;
      showQadaBoxError("#qadaImportError", msg);
    };
    if (typeof file.size === "number" && file.size > QADA_IMPORT_MAX_BYTES) {
      failImport(QADA_IMPORT_SIZE_LIMIT_ERROR);
      return;
    }
    try {
      const text = await file.text();
      const validation = await parseQadaImportFileText(text);
      if (!validation.ok) {
        failImport(validation.error);
        return;
      }
      if (errBox) errBox.hidden = true;
      const currentTotal = getQadaTotalCount(ensureQadaLedger());
      if (currentTotal > 0) {
        openQadaImportConfirmModal(validation.ledger, currentTotal, qadaImportBtn);
        return;
      }
      commitQadaImportPayload(validation.ledger);
    } catch {
      failImport("تعذر قراءة الملف المختار؛ يرجى اختيار ملف نسخة احتياطية صالح.");
    }
  });
}

const trackerQadaResetAskBtn = $("#trackerQadaResetAskBtn");
if (trackerQadaResetAskBtn) {
  trackerQadaResetAskBtn.onclick = () => {
    openQadaResetConfirmModal(trackerQadaResetAskBtn);
  };
}

Object.assign(lazyHooks, {
  loadQadaLedger,
  renderTrackerTab,
  renderTrackerChecklist,
  renderTrackerQada,
  updateTrackerHistoryDhikrInPlace
});


let fajrRefreshTimerId = null;

function clearFajrRefreshTimer() {
  if (fajrRefreshTimerId !== null) {
    clearTimeout(fajrRefreshTimerId);
    fajrRefreshTimerId = null;
  }
}

function toValidDate(now) {
  return isValidDateObj(now) ? now : new Date();
}

function getNextFajrBoundary(now = new Date()) {
  const ref = toValidDate(now);
  const today = getSunsetBoundaries(
    ref,
    state.coords,
    state.calcSettings || DEFAULT_CALC_SETTINGS,
    getActiveTimeZone()
  );
  if (!today) return null;
  const refMs = ref.getTime();
  for (const candidate of [today.fajr, today.nextFajr]) {
    if (isValidDateObj(candidate) && candidate.getTime() > refMs) return candidate;
  }
  return null;
}

function refreshTrackerPrayerTimesIfStale(now = new Date()) {
  if (state.trackerSelectedDateKey !== null) return false;
  const ref = toValidDate(now);
  if (isTrackerPrayerTimesFresh(ref)) return false;
  renderTrackerChecklist(ref);
  return true;
}

function scheduleNextFajrRefresh(now = new Date()) {
  clearFajrRefreshTimer();
  if (typeof setTimeout !== "function") return null;
  const ref = toValidDate(now);
  const nextFajr = getNextFajrBoundary(ref);
  if (!nextFajr) return null;
  const delayMs = Math.max(1000, Math.min(nextFajr.getTime() - ref.getTime() + 1000, MAX_TIMEOUT_MS));
  fajrRefreshTimerId = setTimeout(() => {
    fajrRefreshTimerId = null;
    const tickNow = new Date();
    refreshTrackerPrayerTimesIfStale(tickNow);
    scheduleNextFajrRefresh(tickNow);
  }, delayMs);
  return fajrRefreshTimerId;
}

function handleTrackerHash() {
  if (typeof window !== "undefined" && window.location?.hash === "#trackerQadaCard") {
    openQadaModal();
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("hashchange", handleTrackerHash);
  window.addEventListener("pagehide", () => {
    clearFajrRefreshTimer();
    flushScheduledExcusedAlertSync();
  });
}

bootPage({
  pageId: "tracker",
  parallelIpGeo: true,
  catalogNeeds: { index: false, schedule: false, buckets: false },
  onBeforeRender() {
    loadQadaLedger();
  },
  onRender() {
    renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  },
  onAfterBoot() {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(handleTrackerHash);
    } else {
      handleTrackerHash();
    }
    scheduleNextFajrRefresh();
  },
  onLocationUpdated() {
    scheduleNextFajrRefresh();
  },
  onVisible() {
    const persisted = Boolean(arguments[0]?.persisted);
    const now = new Date();
    if (persisted) {
      loadQadaLedger();
      renderTrackerTab();
    } else {
      refreshTrackerPrayerTimesIfStale(now);
    }
    scheduleNextFajrRefresh(now);
  },
  onHidden() {
    clearFajrRefreshTimer();
    flushScheduledExcusedAlertSync();
  }
});

export {
  QADA_IMPORT_MAX_BYTES,
  QADA_HIJRI_YEAR_DAYS,
  QADA_RAMADAN_DAYS,
  computeQadaCustomAddInput,
  isTrackerPrayerTimesFresh,
  loadQadaLedger,
  validateQadaCategoryMapStrict,
  validateQadaLedgerImport,
  importQadaLedgerJson,
  undoQadaAction,
  resetQadaLedger,
  adjustQadaCategory,
  logQadaDay,
  applyQadaDurationCalculation,
  setQadaDailyPace,
  switchQadaTab,
  computeQadaProjection,
  computeQadaCategoryProgress,
  openQadaModal,
  getPendingQadaAccrual,
  renderTrackerTab,
  renderTrackerChecklist,
  renderTrackerHistory,
  renderTrackerQada,
  selectTrackerDate,
  stepTrackerDate,
  bindTrackerDateNavHandlers
};
