// Lazy ES module: tracker-tasbih

import TzDate from "./tz-date.js";
import { preserveFocusAcrossRender } from "./shared-shell.js";
import {
  $,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  notifyBackupDataChanged,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_DAILY_PACE_MIN,
  QADA_DAILY_PACE_MAX,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  isPlainQadaObject,
  isSafeQadaInt,
  clampQadaInt,
  cloneQadaMap,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotalCount,
  state,
  ic,
  bindTablistKeyboard,
  announceStatus,
  hideAndMoveFocus,
  setTasbihFullAreaTap,
  formatArCount,
  formatGregorianDateAr
} from "./state.js";

import {
  openTasbihModal,
  closeTasbihModal,
  openTasbihResetConfirm,
  hideTasbihResetConfirm,
  openTasbihCustomModal,
  closeTasbihCustomModal,
  openTasbihInTracker,
  renderTasbihUI,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  startNewTasbihRound,
  selectTasbihPreset,
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset
} from "./tasbih-modal.js";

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
const isValidDateObj = (...args) => coreHooks.isValidDateObj(...args);
const resolveHijriDate = (...args) => coreHooks.resolveHijriDate(...args);
const getItemProgress = (...args) => coreHooks.getItemProgress(...args);
const toggleItemCompleteAll = (...args) => coreHooks.toggleItemCompleteAll(...args);
const buildAccessibleButtonLabel = (...args) => coreHooks.buildAccessibleButtonLabel(...args);
const getIslamicDayKey = (...args) => coreHooks.getIslamicDayKey(...args);
const getTodayWorshipDhikrStats = (...args) => coreHooks.getTodayWorshipDhikrStats(...args);
const getWorshipDayObligatoryCount = (...args) => coreHooks.getWorshipDayObligatoryCount(...args);
const isWorshipDayExcused = (...args) => Boolean(coreHooks.isWorshipDayExcused?.(...args));
const setExcusedPauseActive = (...args) => Boolean(coreHooks.setExcusedPauseActive?.(...args));
const computeWorshipStreaks = (...args) => coreHooks.computeWorshipStreaks(...args);
const getActiveTimeZone = () => (typeof coreHooks.getActiveTimeZone === "function" ? coreHooks.getActiveTimeZone() : "");
const fmtTime = (...args) => coreHooks.fmtTime(...args);
const buildWorshipStations = (...args) => coreHooks.buildWorshipStations(...args);
const getStationTotalSteps = (...args) => coreHooks.getStationTotalSteps(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const syncProgressViews = (...args) => coreHooks.syncProgressViews(...args);


/* Qada Prayer & Fasting Ledger + Opt-in Auto-Accrual (#trackerQadaCard) */
const QADA_CATEGORIES = Object.freeze([
  Object.freeze({ id: "subh", shortLabel: "الصبح", modalLabel: "صلاة الصبح", plannerLabel: "صلاة الصبح", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "dhuhr", shortLabel: "الظهر", modalLabel: "صلاة الظهر", plannerLabel: "صلاة الظهر", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "asr", shortLabel: "العصر", modalLabel: "صلاة العصر", plannerLabel: "صلاة العصر", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "maghrib", shortLabel: "المغرب", modalLabel: "صلاة المغرب", plannerLabel: "صلاة المغرب", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "isha", shortLabel: "العشاء", modalLabel: "صلاة العشاء", plannerLabel: "صلاة العشاء", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "ayat", shortLabel: "صلاة الآيات", modalLabel: "صلاة الآيات", plannerLabel: "صلاة الآيات", unit: "صلاة", isPrayer: true, isObligatory: false }),
  Object.freeze({ id: "fasting", shortLabel: "الصيام", modalLabel: "قضاء الصيام", plannerLabel: "ايام صيام", unit: "يوم", isPrayer: false, isObligatory: false })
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

function ensureQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  return state.qadaLedger;
}

function reloadQadaLedgerFromStorage() {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(QADA_LEDGER_KEY);
      if (raw !== null) {
        state.qadaLedger = normalizeQadaLedger(JSON.parse(raw));
        return state.qadaLedger;
      }
    }
  } catch {}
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
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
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
  try {
    localStorage.setItem(QADA_LEDGER_KEY, JSON.stringify(state.qadaLedger));
  } catch {}
  notifyBackupDataChanged();
  return state.qadaLedger;
}

function loadQadaLedger() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(QADA_LEDGER_KEY);
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  state.qadaLedger = normalizeQadaLedger(parsed);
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
      const nextVal = clampQadaInt((ledger.counts[id] || 0) + safePrayer);
      ledger.counts[id] = nextVal;
      if (ledger.baselines && nextVal > (ledger.baselines[id] || 0)) {
        ledger.baselines[id] = nextVal;
      }
    }
  }
  if (safeFasting > 0) {
    const nextFast = clampQadaInt((ledger.counts.fasting || 0) + safeFasting);
    ledger.counts.fasting = nextFast;
    if (ledger.baselines && nextFast > (ledger.baselines.fasting || 0)) {
      ledger.baselines.fasting = nextFast;
    }
  }
  if (safeAyat > 0) {
    const nextAyat = clampQadaInt((ledger.counts.ayat || 0) + safeAyat);
    ledger.counts.ayat = nextAyat;
    if (ledger.baselines && nextAyat > (ledger.baselines.ayat || 0)) {
      ledger.baselines.ayat = nextAyat;
    }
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

  ledger.counts[category] = nextVal;
  if (nextVal > (ledger.baselines[category] || 0)) {
    ledger.baselines[category] = nextVal;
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

  ledger.counts[category] = nextVal;
  if (nextVal > (ledger.baselines[category] || 0)) {
    ledger.baselines[category] = nextVal;
  }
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

function computeQadaDurationCalculation(input = {}) {
  const src = isPlainQadaObject(input) ? input : {};
  const mode = src.mode === "set" ? "set" : "add";
  const hyRes = parseQadaCalcField(src.hijriYears, QADA_CALC_LIMITS.hijriYears);
  const ramRes = parseQadaCalcField(src.ramadanCount, QADA_CALC_LIMITS.ramadanCount);
  const yRes = parseQadaCalcField(src.years, QADA_CALC_LIMITS.years);
  const mRes = parseQadaCalcField(src.months, QADA_CALC_LIMITS.months);
  const dRes = parseQadaCalcField(src.days, QADA_CALC_LIMITS.days);
  const fRes = parseQadaCalcField(src.fastingDays, QADA_CALC_LIMITS.fastingDays);
  const aRes = parseQadaCalcField(src.ayatCount, QADA_CALC_LIMITS.ayatCount);

  if (!hyRes.ok || !ramRes.ok || !yRes.ok || !mRes.ok || !dRes.ok || !fRes.ok || !aRes.ok) {
    return {
      ok: false,
      error: "يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (سنوات الفريضة ورمضان والسنوات 0–100، الأشهر 0–1200، الأيام 0–36500، الصيام والآيات 0–100000).",
      mode,
      hijriYears: hyRes.value,
      ramadanCount: ramRes.value,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: fRes.value,
      ayatCount: aRes.value
    };
  }

  const prayerDays =
    computeQadaDurationDays(yRes.value, mRes.value, dRes.value) +
    computeQadaHijriDurationDays(hyRes.value, ramRes.value, { isFasting: false });
  const fastingDays = fRes.value;
  const ayatCount = aRes.value;
  if (prayerDays === 0 && fastingDays === 0 && ayatCount === 0) {
    return {
      ok: false,
      error: "يرجى إدخال مدة واحدة على الأقل (سنوات فريضة أو رمضان أو أيام أو أشهر أو سنوات أو صيام أو آيات) لحساب القضاء.",
      mode,
      hijriYears: hyRes.value,
      ramadanCount: ramRes.value,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: 0,
      ayatCount: 0
    };
  }
  if (prayerDays > QADA_MAX_COUNT || fastingDays > QADA_MAX_COUNT || ayatCount > QADA_MAX_COUNT) {
    return {
      ok: false,
      error: "القيمة المدخلة تتجاوز الحد المسموح به.",
      mode,
      hijriYears: hyRes.value,
      ramadanCount: ramRes.value,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays,
      totalPrayers: prayerDays * OBLIGATORY_PRAYER_IDS.length,
      fastingDays,
      ayatCount
    };
  }

  return {
    ok: true,
    error: "",
    mode,
    hijriYears: hyRes.value,
    ramadanCount: ramRes.value,
    years: yRes.value,
    months: mRes.value,
    days: dRes.value,
    prayerDays,
    totalPrayers: prayerDays * OBLIGATORY_PRAYER_IDS.length,
    fastingDays,
    ayatCount
  };
}

function applyQadaDurationCalculation(input = {}, now = new Date()) {
  const calc = computeQadaDurationCalculation(input);
  if (!calc.ok) return { ok: false, error: calc.error, calc };

  const ledger = reloadQadaLedgerFromStorage();
  let nextPace = ledger.dailyPace;
  if (input && input.dailyPace !== undefined && input.dailyPace !== null) {
    const p = Number(input.dailyPace);
    if (!Number.isInteger(p) || p < QADA_DAILY_PACE_MIN || p > QADA_DAILY_PACE_MAX) {
      return { ok: false, error: "وتيرة السداد اليومية يجب أن تكون بين 1 و 5 أيام.", calc };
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
          const nextVal = clampQadaInt((current.counts[pid] || 0) + 1);
          current.counts[pid] = nextVal;
          if (current.baselines && nextVal > (current.baselines[pid] || 0)) {
            current.baselines[pid] = nextVal;
          }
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
  return `العدد المقترح: ${formatArCount(pending.totalMissed, { one: "صلاة واحدة", two: "صلاتان", few: "صلوات", many: "صلاة", other: "صلاة" })} — ${parts.join(" • ")}`;
}

function formatQadaCalcSummary({ prayerDays = 0, totalPrayers = 0, fastingDays = 0, ayatCount = 0, mode = "add" } = {}) {
  const verb = mode === "set" ? "تعيين" : "إضافة";
  const parts = [];
  if (prayerDays > 0) {
    parts.push(`${verb} ${prayerDays} لكل صلاة يومية (${formatArCount(totalPrayers, { one: "صلاة واحدة", two: "صلاتان", few: "صلوات", many: "صلاة", other: "صلاة" })} إجمالاً)`);
  }
  if (fastingDays > 0) {
    parts.push(`${verb} ${formatArCount(fastingDays, { one: "يوم صيام واحد", two: "يومي صيام", few: "أيام صيام", many: "يوم صيام", other: "يوم صيام" })}`);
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
      window.location.href = "tracker.html#trackerQadaCard";
    }
    return;
  }
  renderTrackerQada();
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const logBtn = $("#qadaLogDayBtn");
  const focusTarget =
    (qadaActiveTab === "custom"
      ? (qadaCustomType === "fasting"
          ? ($("#qadaCalcRamadan") || $("#qadaCalcHijriYears") || $("#qadaCalcDays") || $("#qadaCalcYears"))
          : ($("#qadaCalcDays") || $("#qadaCalcYears")))
      : null) ||
    (logBtn && !logBtn.disabled ? logBtn : null) ||
    $("#qadaTabManual") ||
    $("#qadaLedgerCategoryList [data-qada-action=\"inc\"]") ||
    card;
  if (focusTarget && typeof focusTarget.focus === "function") {
    if (focusTarget === card && !card.hasAttribute("tabindex")) {
      card.setAttribute("tabindex", "-1");
    }
    focusTarget.focus({ preventScroll: true });
  }
}

if ($("#qadaAccrualConfirmBtn")) {
  $("#qadaAccrualConfirmBtn").onclick = () => {
    const res = reconcilePendingQadaAccrual("confirm", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaLogDayBtn"));
    renderTrackerQada();
    const msg = res.applied > 0
      ? `تمت إضافة ${formatArCount(res.applied, { one: "صلاة فائتة واحدة", two: "صلاتين فائتتين", few: "صلوات فائتة", many: "صلاة فائتة", other: "صلاة فائتة" })} إلى سجل القضاء`
      : "تمت تسوية الأيام السابقة";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualDismissBtn")) {
  $("#qadaAccrualDismissBtn").onclick = () => {
    reconcilePendingQadaAccrual("dismiss", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaLogDayBtn"));
    renderTrackerQada();
    const msg = "تم تجاهل الفوائت السابقة وتسوية التاريخ";
    toast(msg);
    announceStatus(msg);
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
const ARABIC_SHORT_DOW = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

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
  const todayHijri = (resolveHijriDate(now)) || state.hijri;
  const todayKey = (todayHijri && getHijriDateKey(todayHijri)) || getIslamicDayKey(now) || "";
  const maxOffset = Math.max(0, (typeof WORSHIP_HISTORY_MAX_DAYS === "number" ? WORSHIP_HISTORY_MAX_DAYS : 90) - 1);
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

function syncTrackerHistorySelectionInPlace(dateCtx) {
  const grid = $("#trackerHistoryGrid");
  if (!grid || typeof grid.querySelectorAll !== "function") return false;
  const days = state.historyRangeDays === 30 ? 30 : 7;
  if (
    grid.childElementCount !== days ||
    !grid.dataset ||
    grid.dataset.renderedTodayKey !== (dateCtx.todayKey || "") ||
    grid.dataset.renderedDays !== String(days)
  ) {
    return false;
  }
  const cells = grid.querySelectorAll(".history-cell[data-date-key]");
  if (!cells || cells.length !== days) return false;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const key = cell.dataset?.dateKey || cell.getAttribute?.("data-date-key");
    const isSelected = key === dateCtx.activeDateKey;
    cell.classList.toggle("is-selected", isSelected);
    cell.setAttribute("aria-pressed", String(isSelected));
  }
  return true;
}

function patchTrackerHistoryCellInPlace(dateKey, now) {
  const grid = $("#trackerHistoryGrid");
  if (!grid) return true;
  const days = state.historyRangeDays === 30 ? 30 : 7;
  const dateCtx = resolveTrackerDateContext(now);
  if (
    grid.childElementCount !== days ||
    !grid.dataset ||
    grid.dataset.renderedTodayKey !== (dateCtx.todayKey || "") ||
    grid.dataset.renderedDays !== String(days) ||
    typeof grid.querySelector !== "function"
  ) {
    return false;
  }

  const stats = computeWorshipStreaks(state.worshipHistory, now);
  const curVal = $("#trackerCurrentStreakVal");
  const longVal = $("#trackerLongestStreakVal");
  const dhikrVal = $("#trackerTodayDhikrVal");
  if (curVal) curVal.textContent = String(stats.commitmentDays);
  if (longVal) longVal.textContent = String(stats.longestStreak);
  if (dhikrVal) dhikrVal.textContent = String(stats.todayDhikrTotal);

  const cell = grid.querySelector(`.history-cell[data-date-key="${dateKey}"]`);
  if (cell) {
    const count = getWorshipDayObligatoryCount(state.worshipHistory, dateKey);
    const isExcused = isWorshipDayExcused(state.worshipHistory, dateKey);
    const isComplete = !isExcused && count >= 5;
    const isPartial = !isExcused && count > 0 && count < 5;
    cell.classList.toggle("is-excused", isExcused);
    cell.classList.toggle("is-complete", isComplete);
    cell.classList.toggle("is-partial", isPartial);

    const dots = typeof cell.querySelectorAll === "function" ? cell.querySelectorAll(".history-dot") : [];
    for (let k = 0; k < OBLIGATORY_PRAYER_IDS.length && k < dots.length; k++) {
      const on = Boolean(state.worshipHistory[dateKey]?.stations?.[OBLIGATORY_PRAYER_IDS[k]]?.done);
      dots[k].classList.toggle("on", on);
    }

    const countLbl = typeof cell.querySelector === "function" ? cell.querySelector(".history-count-lbl") : null;
    if (countLbl) {
      countLbl.textContent = isExcused ? "عذر" : `${count}/5`;
    }

    const srEl = typeof cell.querySelector === "function" ? cell.querySelector(".sr-only") : null;
    if (srEl) {
      const h = parseHijriDateKey(dateKey);
      const formattedDate = (h && formatHijriDateAr(h)) || dateKey;
      const srContext = isExcused
        ? `${formattedDate}، يوم عذر شرعي`
        : `${formattedDate}، ${count} من 5 فرائض`;
      srEl.textContent = ` — ${srContext}`;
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

function bindTrackerDateNavHandlers() {
  const grid = $("#trackerHistoryGrid");
  if (grid && typeof grid.addEventListener === "function" && grid.dataset?.pastDayClickBound !== "1") {
    if (grid.dataset) grid.dataset.pastDayClickBound = "1";
    grid.addEventListener("click", e => {
      const target = e.target && typeof e.target.closest === "function"
        ? e.target.closest(".history-cell[data-date-key]")
        : null;
      if (!target || !grid.contains(target)) return;
      const dateKey = target.dataset?.dateKey || target.getAttribute?.("data-date-key");
      if (!dateKey) return;
      selectTrackerDate(dateKey, { scrollToChecklist: true, announce: true });
    });
  }
  const prevBtn = $("#trackerPrevDayBtn");
  if (prevBtn && prevBtn.dataset?.bound !== "1") {
    if (prevBtn.dataset) prevBtn.dataset.bound = "1";
    prevBtn.onclick = () => {
      stepTrackerDate(-1);
    };
  }
  const nextBtn = $("#trackerNextDayBtn");
  if (nextBtn && nextBtn.dataset?.bound !== "1") {
    if (nextBtn.dataset) nextBtn.dataset.bound = "1";
    nextBtn.onclick = () => {
      stepTrackerDate(1);
    };
  }
  const returnTodayBtn = $("#trackerReturnTodayBtn");
  if (returnTodayBtn && returnTodayBtn.dataset?.bound !== "1") {
    if (returnTodayBtn.dataset) returnTodayBtn.dataset.bound = "1";
    returnTodayBtn.onclick = () => {
      selectTrackerDate(null, { scrollToChecklist: false, announce: true });
    };
  }
}

function renderTrackerChecklist(now) {
  const obGrid = $("#trackerObligatoryGrid");
  const obBadge = $("#trackerTodayObligatoryBadge");
  if (!obGrid) return;

  const refNow = isValidDateObj(now) ? now : new Date();
  const dateCtx = resolveTrackerDateContext(now);
  const hijriKey = dateCtx.activeDateKey;
  const isPastDay = dateCtx.isPastDay;
  const stations = state.stations.length ? state.stations : buildWorshipStations(refNow);
  const stationMap = new Map(stations.map(s => [s.id, s]));

  const card = $("#trackerChecklistCard");
  if (card) card.classList.toggle("is-past-day", isPastDay);
  const titleText = $("#trackerChecklistTitleText");
  if (titleText) {
    titleText.textContent = isPastDay ? "متابعة صلوات يوم سابق" : "متابعة صلوات اليوم";
  }
  const dateLabel = $("#trackerSelectedDateLabel");
  if (dateLabel) {
    dateLabel.textContent = isPastDay
      ? dateCtx.formattedDate
      : (dateCtx.formattedDate ? `اليوم — ${dateCtx.formattedDate}` : "اليوم");
  }
  const pastDayBadge = $("#trackerPastDayBadge");
  if (pastDayBadge) pastDayBadge.hidden = !isPastDay;
  const prevBtn = $("#trackerPrevDayBtn");
  if (prevBtn) prevBtn.disabled = dateCtx.isAtMin;
  const nextBtn = $("#trackerNextDayBtn");
  if (nextBtn) nextBtn.disabled = dateCtx.isAtToday;
  const returnTodayBtn = $("#trackerReturnTodayBtn");
  if (returnTodayBtn) returnTodayBtn.hidden = !isPastDay;
  const dayExcused = isWorshipDayExcused(state.worshipHistory, hijriKey);
  if (card) card.classList.toggle("is-excused-day", dayExcused);
  const excusedBanner = $("#trackerExcusedBanner");
  if (excusedBanner) excusedBanner.hidden = !dayExcused;

  let obDone = 0;
  obGrid.innerHTML = "";
  OBLIGATORY_PRAYER_IDS.forEach(pid => {
    const st = stationMap.get(pid);
    const totalSteps = st ? getStationTotalSteps(st) : 0;
    const prog = getItemProgress(hijriKey, pid);
    if (prog.done) obDone++;
    const shortLabel = OBLIGATORY_SHORT_LABELS[pid] || (st ? st.name : pid);
    const timeStr = !isPastDay && st ? fmtTime(st.time) : "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tracker-prayer-btn sl";
    btn.dataset.stationId = pid;
    btn.dataset.dateKey = hijriKey;
    btn.setAttribute("aria-pressed", String(prog.done));
    btn.setAttribute(
      "aria-label",
      buildAccessibleButtonLabel(
        timeStr ? [shortLabel, timeStr] : [shortLabel, dateCtx.formattedDate],
        prog.done ? "إلغاء الإكمال" : "تحديد كمكتمل"
      )
    );
    btn.innerHTML = `
      <span class="tracker-prayer-icon">${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20")}</span>
      <span class="tracker-prayer-name">${shortLabel}</span>
      ${timeStr ? `<span class="tracker-prayer-time">${timeStr}</span>` : ""}
    `;
    btn.onclick = () => {
      const res = toggleItemCompleteAll(hijriKey, pid, totalSteps);
      const isDone = Boolean(res && res.done);
      btn.setAttribute("aria-pressed", String(isDone));
      btn.setAttribute(
        "aria-label",
        buildAccessibleButtonLabel(
          timeStr ? [shortLabel, timeStr] : [shortLabel, dateCtx.formattedDate],
          isDone ? "إلغاء الإكمال" : "تحديد كمكتمل"
        )
      );
      const iconWrap = btn.querySelector ? btn.querySelector(".tracker-prayer-icon") : null;
      if (iconWrap) {
        iconWrap.innerHTML = ic(isDone ? "check_circle-fill" : "radio_button_unchecked", "s20");
      }
      if (obBadge) {
        let doneCount = 0;
        for (let k = 0; k < OBLIGATORY_PRAYER_IDS.length; k++) {
          if (getItemProgress(hijriKey, OBLIGATORY_PRAYER_IDS[k]).done) doneCount++;
        }
        obBadge.textContent = `${doneCount}/5 فرائض`;
        obBadge.classList.toggle("complete", doneCount >= 5);
      }
      if (!patchTrackerHistoryCellInPlace(hijriKey, refNow)) {
        renderTrackerHistory(refNow);
      }
      syncQadaAccrualBannerOnly(refNow);
      const todayKey = getHijriDateKey(state.hijri);
      if (hijriKey === todayKey) {
        coreHooks.refreshWorshipProgressUI?.();
      }
      const label = st ? st.name : OBLIGATORY_SHORT_LABELS[pid];
      const msg = isDone ? `تم إتمام «${label}»` : `تم إلغاء إتمام «${label}»`;
      toast(msg);
      announceStatus(msg);
    };
    obGrid.appendChild(btn);
  });

  if (obBadge) {
    obBadge.textContent = `${obDone}/5 فرائض`;
    obBadge.classList.toggle("complete", obDone >= 5);
  }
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
  const count = getWorshipDayObligatoryCount(state.worshipHistory, key);
  const isExcused = isWorshipDayExcused(state.worshipHistory, key);
  const isComplete = !isExcused && count >= 5;
  const isPartial = !isExcused && count > 0 && count < 5;
  const isToday = key === todayKey;
  const isSelected = key === activeDateKey;
  const srContext = isExcused
    ? `${formattedDate}، يوم عذر شرعي`
    : `${formattedDate}، ${count} من 5 فرائض`;
  const dotsHtml = OBLIGATORY_PRAYER_IDS.map(pid => {
    const on = Boolean(state.worshipHistory[key]?.stations?.[pid]?.done);
    return `<span class="history-dot${on ? " on" : ""}"></span>`;
  }).join("");
  const className = `history-cell sl${isToday ? " is-today" : ""}${isExcused ? " is-excused" : (isComplete ? " is-complete" : (isPartial ? " is-partial" : ""))}${isSelected ? " is-selected" : ""}`;
  return { key, dowLabel, dayNum, count, isExcused, isSelected, srContext, dotsHtml, className };
}

function buildTrackerHistoryCellHtml(cell) {
  return `
      <button type="button" class="${cell.className}" data-date-key="${cell.key}" aria-pressed="${String(cell.isSelected)}">
        <span class="history-day-lbl">${cell.dowLabel}</span>
        <span class="history-date-num">${cell.dayNum}</span>
        <span class="history-dots" aria-hidden="true">${cell.dotsHtml}</span>
        <span class="history-count-lbl">${cell.isExcused ? "عذر" : `${cell.count}/5`}</span>
        <span class="sr-only"> — ${escapeHtml(cell.srContext)}</span>
      </button>
    `;
}

function createTrackerHistoryCellElement(cell) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = cell.className;
  btn.setAttribute("data-date-key", cell.key);
  btn.setAttribute("aria-pressed", String(cell.isSelected));
  btn.innerHTML = `<span class="history-day-lbl">${cell.dowLabel}</span><span class="history-date-num">${cell.dayNum}</span><span class="history-dots" aria-hidden="true">${cell.dotsHtml}</span><span class="history-count-lbl">${cell.isExcused ? "عذر" : `${cell.count}/5`}</span><span class="sr-only"> — ${escapeHtml(cell.srContext)}</span>`;
  return btn;
}

function renderTrackerHistory(now, options = {}) {
  const grid = $("#trackerHistoryGrid");
  const curVal = $("#trackerCurrentStreakVal");
  const longVal = $("#trackerLongestStreakVal");
  const dhikrVal = $("#trackerTodayDhikrVal");
  const rangeBtn = $("#trackerHistoryRangeBtn");
  if (!grid) return;

  const refNow = isValidDateObj(now) ? now : new Date();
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
    const stats = computeWorshipStreaks(state.worshipHistory, now);
    if (curVal) curVal.textContent = String(stats.commitmentDays);
    if (longVal) longVal.textContent = String(stats.longestStreak);
    if (dhikrVal) dhikrVal.textContent = String(stats.todayDhikrTotal);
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
        const fallback =
          (typeof grid.querySelector === "function" ? grid.querySelector('button.history-cell[aria-pressed="true"]') : null) ||
          rangeBtn;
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
        getFocusKey: el => {
          if (!el) return null;
          if (typeof el.getAttribute === "function") {
            const dk = el.getAttribute("data-date-key");
            if (dk) return dk;
          }
          return (el.dataset && el.dataset.dateKey) || el.id || null;
        },
        resolveTarget: (key, root) => (
          root && typeof root.querySelector === "function"
            ? root.querySelector(`button.history-cell[data-date-key="${key}"]`)
            : null
        ),
        getFallbackTarget: root => (
          (root && typeof root.querySelector === "function"
            ? root.querySelector('button.history-cell[aria-pressed="true"]')
            : null) || $("#trackerHistoryRangeBtn")
        )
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
    const stats = computeWorshipStreaks(state.worshipHistory, now);
    const curVal = $("#trackerCurrentStreakVal");
    const longVal = $("#trackerLongestStreakVal");
    if (curVal) curVal.textContent = String(stats.commitmentDays);
    if (longVal) longVal.textContent = String(stats.longestStreak);
  }
}

function renderTrackerTab() {
  const now = new Date();
  bindTrackerDateNavHandlers();
  renderTrackerChecklist(now);
  renderTrackerHistory(now);
  renderTrackerQada(now);
  renderTasbihUI();
}

bindTrackerDateNavHandlers();

if ($("#trackerHistoryRangeBtn")) {
  $("#trackerHistoryRangeBtn").onclick = () => {
    state.historyRangeDays = state.historyRangeDays === 30 ? 7 : 30;
    renderTrackerHistory(undefined, { skipStreaks: true });
    announceStatus(state.historyRangeDays === 30 ? "تم توسيع السجل إلى 30 يوماً" : "تم تقليص السجل إلى 7 أيام");
  };
}
if ($("#trackerExcusedPauseToggle")) {
  $("#trackerExcusedPauseToggle").onchange = e => {
    const active = setExcusedPauseActive(e.target.checked);
    syncProgressViews(getHijriDateKey(state.hijri));
    if (!state.renderedTabs.tracker) {
      renderTrackerChecklist();
      renderTrackerHistory();
      renderTrackerQada();
    }
    const msg = active
      ? "تم تفعيل الإيقاف المؤقت للعذر الشرعي وحفظ السلسلة"
      : "تم إيقاف وضع العذر الشرعي";
    toast(msg);
    announceStatus(msg);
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

function formatArabicGregorianDate(dateOrCivil) {
  if (!dateOrCivil) return "—";
  if (dateOrCivil instanceof Date && Number.isNaN(dateOrCivil.getTime())) return "—";
  return formatGregorianDateAr(dateOrCivil) || "—";
}

function computeQadaProjection(ledgerInput, now = new Date()) {
  const ledger = normalizeQadaLedger(ledgerInput || ensureQadaLedger());
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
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
  const pace = Math.max(QADA_DAILY_PACE_MIN, Math.min(QADA_DAILY_PACE_MAX, ledger.dailyPace || 1));
  const daysNeeded = maxObligatoryRemaining > 0 ? Math.ceil(maxObligatoryRemaining / pace) : 0;
  const projectedCivil = daysNeeded > 0
    ? TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, tz), daysNeeded)
    : null;
  const projectedDate = projectedCivil
    ? TzDate.civilDateToZonedNoon(projectedCivil, tz)
    : null;
  let projectedDateLabel = "—";
  if (projectedCivil) {
    projectedDateLabel = formatArabicGregorianDate(projectedCivil);
  } else if (totalBaseline > 0 && totalRemaining === 0) {
    projectedDateLabel = "مكتمل";
  }
  return {
    maxObligatoryRemaining,
    totalRemaining,
    totalBaseline,
    totalCleared,
    overallPercent,
    dailyPace: pace,
    daysNeeded,
    projectedDate,
    projectedDateLabel
  };
}

function setQadaDailyPace(pace) {
  const num = Number(pace);
  if (!Number.isInteger(num) || num < QADA_DAILY_PACE_MIN || num > QADA_DAILY_PACE_MAX) return false;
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
  if (typeof last.prevDailyPace === "number" && Number.isInteger(last.prevDailyPace) && last.prevDailyPace >= QADA_DAILY_PACE_MIN && last.prevDailyPace <= QADA_DAILY_PACE_MAX) {
    ledger.dailyPace = last.prevDailyPace;
  }
  saveQadaLedger();
  return last;
}

function serializeQadaLedgerBackup(ledgerInput, now = new Date()) {
  const ledger = normalizeQadaLedger(ledgerInput || ensureQadaLedger());
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  return JSON.stringify({
    version: 1,
    exportedAt: refNow.toISOString(),
    counts: cloneQadaMap(ledger.counts),
    baselines: cloneQadaMap(ledger.baselines),
    dailyPace: ledger.dailyPace,
    recentLog: ledger.recentLog.slice(-QADA_RECENT_LOG_MAX),
    autoAccrualEnabled: Boolean(ledger.autoAccrualEnabled),
    lastReconciledDate: ledger.lastReconciledDate || "",
    reconciledDates: Array.isArray(ledger.reconciledDates) ? ledger.reconciledDates.slice(-QADA_MAX_RECONCILED_DATES) : []
  }, null, 2);
}

function validateQadaCategoryMapStrict(mapObj, fieldLabelAr) {
  if (!isPlainQadaObject(mapObj)) {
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
  if (!isPlainQadaObject(parsed)) {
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

  if (typeof parsed.dailyPace !== "number" || !Number.isInteger(parsed.dailyPace) || parsed.dailyPace < QADA_DAILY_PACE_MIN || parsed.dailyPace > QADA_DAILY_PACE_MAX) {
    return { ok: false, error: "قيمة وتيرة السداد اليومية يجب أن تكون عدداً صحيحاً بين 1 و 5." };
  }

  let recentLog = [];
  if (parsed.recentLog !== undefined) {
    if (!Array.isArray(parsed.recentLog)) {
      return { ok: false, error: "بيانات السجل الأخير في ملف النسخة الاحتياطية غير صالحة؛ يجب أن تكون قائمة صحيحة." };
    }
    for (const item of parsed.recentLog) {
      if (!isPlainQadaObject(item)) {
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
  if (!Number.isInteger(num) || num < QADA_DAILY_PACE_MIN || num > QADA_DAILY_PACE_MAX) {
    return { ok: false, value: fallbackPace, empty: false };
  }
  return { ok: true, value: num, empty: false };
}

function computeQadaCustomAddInput(raw = {}) {
  const customType = raw.customType === "fasting" ? "fasting" : "prayer";
  const isFasting = customType === "fasting";
  const hyRes = isFasting ? parseQadaCalcField(raw.hijriYears, QADA_CALC_LIMITS.hijriYears) : { ok: true, value: 0 };
  const ramRes = isFasting ? parseQadaCalcField(raw.ramadanCount, QADA_CALC_LIMITS.ramadanCount) : { ok: true, value: 0 };
  const yRes = parseQadaCalcField(raw.years, QADA_CALC_LIMITS.years);
  const mRes = parseQadaCalcField(raw.months, QADA_CALC_LIMITS.months);
  const dRes = parseQadaCalcField(raw.days, QADA_CALC_LIMITS.days);
  if (!hyRes.ok || !ramRes.ok || !yRes.ok || !mRes.ok || !dRes.ok) {
    return {
      ok: false,
      allZero: false,
      error: isFasting
        ? "يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (رمضان وسنوات الفريضة والسنوات 0–100، الأشهر 0–1200، الأيام 0–36500)."
        : "يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (السنوات 0–100، الأشهر 0–1200، الأيام 0–36500).",
      customType,
      hijriYears: hyRes.value,
      ramadanCount: ramRes.value,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      durationDays: 0,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: 0,
      ayatCount: 0,
      mode: "add"
    };
  }
  const durationDays =
    (isFasting ? computeQadaHijriDurationDays(hyRes.value, ramRes.value, { isFasting: true }) : 0) +
    computeQadaDurationDays(yRes.value, mRes.value, dRes.value);
  if (durationDays === 0) {
    return {
      ok: false,
      allZero: true,
      error: isFasting
        ? "يرجى إدخال مدة واحدة على الأقل (رمضان أو سنوات فريضة أو أيام أو أشهر أو سنوات) للإضافة إلى السجل."
        : "يرجى إدخال مدة واحدة على الأقل (أيام أو أشهر أو سنوات) للإضافة إلى السجل.",
      customType,
      hijriYears: hyRes.value,
      ramadanCount: ramRes.value,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      durationDays: 0,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: 0,
      ayatCount: 0,
      mode: "add"
    };
  }
  if (durationDays > QADA_MAX_COUNT) {
    return {
      ok: false,
      allZero: false,
      error: "القيمة المدخلة تتجاوز الحد المسموح به.",
      customType,
      hijriYears: hyRes.value,
      ramadanCount: ramRes.value,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      durationDays,
      prayerDays: isFasting ? 0 : durationDays,
      totalPrayers: isFasting ? 0 : durationDays * OBLIGATORY_PRAYER_IDS.length,
      fastingDays: isFasting ? durationDays : 0,
      ayatCount: 0,
      mode: "add"
    };
  }
  const prayerDays = isFasting ? 0 : durationDays;
  const fastingDays = isFasting ? durationDays : 0;
  return {
    ok: true,
    allZero: false,
    error: "",
    customType,
    hijriYears: hyRes.value,
    ramadanCount: ramRes.value,
    years: yRes.value,
    months: mRes.value,
    days: dRes.value,
    durationDays,
    prayerDays,
    totalPrayers: prayerDays * OBLIGATORY_PRAYER_IDS.length,
    fastingDays,
    ayatCount: 0,
    mode: "add"
  };
}

function renderQadaProjectionBox(now = new Date()) {
  const projDateEl = $("#qadaProjectedDateVal");
  const projSubEl = $("#qadaProjectedDaysSub");
  if (!projDateEl && !projSubEl) return;

  const ledger = ensureQadaLedger();
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  const raw = readQadaCustomFormInputs();
  const livePaceRes = parseLiveQadaPace(raw.pace, ledger.dailyPace || 1);
  const pace = livePaceRes.ok ? livePaceRes.value : (ledger.dailyPace || 1);
  const proj = computeQadaProjection({ ...ledger, dailyPace: pace }, refNow);

  if (qadaActiveTab === "custom") {
    const customCalc = computeQadaCustomAddInput(raw);
    if (customCalc.ok) {
      if (customCalc.customType === "prayer") {
        const projectedPrayerDays = Math.max(
          ...OBLIGATORY_PRAYER_IDS.map(id => (ledger.counts[id] || 0) + customCalc.prayerDays)
        );
        const daysNeeded = Math.ceil(projectedPrayerDays / pace);
        const finishCivil = TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, getActiveTimeZone()), daysNeeded);
        if (projDateEl) projDateEl.textContent = formatArabicGregorianDate(finishCivil);
        if (projSubEl) {
          projSubEl.textContent = `بعد إضافة ${formatArCount(customCalc.totalPrayers, { one: "صلاة واحدة", two: "صلاتين", few: "صلوات", many: "صلاة", other: "صلاة" })}: الإتمام بعد ${formatArCount(daysNeeded, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })} (وتيرة ${pace}/يوم)`;
        }
        return;
      }
      const nextFasting = (ledger.counts.fasting || 0) + customCalc.fastingDays;
      const finishCivil = TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, getActiveTimeZone()), nextFasting);
      if (projDateEl) projDateEl.textContent = formatArabicGregorianDate(finishCivil);
      if (projSubEl) {
        projSubEl.textContent = `بعد إضافة ${formatArCount(customCalc.fastingDays, { one: "يوم صيام واحد", two: "يومي صيام", few: "أيام صيام", many: "يوم صيام", other: "يوم صيام" })}: الإتمام بعد ${formatArCount(nextFasting, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })} (يوم صيام/يوم)`;
      }
      return;
    }
  }

  if (projDateEl) {
    if (proj.daysNeeded > 0) {
      projDateEl.textContent = proj.projectedDateLabel;
    } else if ((ledger.counts.fasting || 0) > 0) {
      const fastDaysNeeded = Math.ceil((ledger.counts.fasting || 0) / pace);
      const finishCivil = TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, getActiveTimeZone()), fastDaysNeeded);
      projDateEl.textContent = formatArabicGregorianDate(finishCivil);
    } else {
      projDateEl.textContent = proj.projectedDateLabel;
    }
  }
  if (projSubEl) {
    if (proj.daysNeeded > 0) {
      projSubEl.textContent = `بعد ${formatArCount(proj.daysNeeded, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })} (وتيرة ${proj.dailyPace}/يوم)`;
    } else if ((ledger.counts.fasting || 0) > 0) {
      const fastDaysNeeded = Math.ceil((ledger.counts.fasting || 0) / pace);
      projSubEl.textContent = `قضاء الصيام بعد ${formatArCount(fastDaysNeeded, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })} (وتيرة ${proj.dailyPace}/يوم)`;
    } else if (proj.totalBaseline > 0 && proj.totalRemaining === 0) {
      projSubEl.textContent = "أتممت جميع الفوائت المسجلة";
    } else {
      projSubEl.textContent = `وتيرة ${formatArCount(proj.dailyPace, { one: "يوم قضاء واحد", two: "يومي قضاء", few: "أيام قضاء", many: "يوم قضاء", other: "يوم قضاء" })}/يوم`;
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
  if (errEl) {
    errEl.textContent = "";
    errEl.hidden = true;
  }
  const list = $("#qadaLedgerCategoryList");
  if (list && typeof list.querySelectorAll === "function") {
    list.querySelectorAll('.qada-count-input[aria-invalid="true"]').forEach(el => {
      el.removeAttribute("aria-invalid");
      if (el.getAttribute("aria-describedby") === "qadaLedgerError") {
        el.removeAttribute("aria-describedby");
      }
    });
  }
}

function setQadaLedgerInputError(input, cat) {
  clearQadaLedgerInputError();
  const label = QADA_CATEGORY_BY_ID[cat]?.plannerLabel || "القضاء";
  const msg = `قيمة ${label} غير صالحة. يرجى إدخال عدد صحيح بين 0 و${QADA_MAX_COUNT}.`;
  const errEl = $("#qadaLedgerError");
  if (errEl) {
    errEl.textContent = msg;
    errEl.hidden = false;
  }
  if (input && typeof input.setAttribute === "function") {
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", "qadaLedgerError");
  }
  return msg;
}

function renderTrackerQada(now = new Date()) {
  const card = $("#trackerQadaCard");
  if (!card) return;
  const ledger = ensureQadaLedger();
  const proj = computeQadaProjection(ledger, now);

  const pill = $("#qadaSummaryPill");
  if (pill) {
    pill.textContent = proj.totalRemaining > 0
      ? formatArCount(proj.totalRemaining, { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" })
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
    const actionsRow = $("#qadaActionsRow") || (card.querySelector ? card.querySelector(".qada-actions-row") : null);
    if (actionsRow) actionsRow.hidden = false;
    const paceWrap = $("#qadaPaceWrap") || (card.querySelector ? card.querySelector(".qada-pace-wrap") : null);
    if (paceWrap) paceWrap.hidden = qadaCustomType === "fasting";
    const hijriWrap = $("#qadaHijriWrap") || (card.querySelector ? card.querySelector(".qada-hijri-wrap") : null);
    if (hijriWrap) hijriWrap.hidden = qadaCustomType !== "fasting";
    const backupRow = $("#qadaBackupRow") || (card.querySelector ? card.querySelector(".qada-backup-row") : null);
    if (backupRow) backupRow.hidden = false;
    const resetAskBtn = $("#trackerQadaResetAskBtn");
    if (resetAskBtn) resetAskBtn.hidden = isEmptyLedger;

    const logDayBtn = $("#qadaLogDayBtn");
    if (logDayBtn) {
      logDayBtn.disabled = proj.maxObligatoryRemaining <= 0;
    }
    const undoBtn = $("#qadaUndoBtn");
    if (undoBtn) {
      undoBtn.disabled = !hasUndoLog;
    }

    const paceInput = $("#qadaPaceInput");
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    if (paceInput && paceInput !== activeEl) {
      paceInput.value = String(ledger.dailyPace || 1);
    }

    const list = $("#qadaLedgerCategoryList");
    if (list) {
      list.hidden = false;
      const existingRows = typeof list.querySelectorAll === "function"
        ? list.querySelectorAll(":scope > .qada-row[data-qada-cat]")
        : null;
      if (existingRows && existingRows.length === QADA_CATEGORIES.length) {
        for (let i = 0; i < QADA_CATEGORIES.length; i++) {
          const cat = QADA_CATEGORIES[i];
          const row = existingRows[i];
          if (!row || row.getAttribute("data-qada-cat") !== cat.id) continue;
          const rem = ledger.counts[cat.id] || 0;
          const base = ledger.baselines[cat.id] || 0;
          const prog = computeQadaCategoryProgress(rem, base);
          const metaEl = row.querySelector(".qada-row-meta");
          if (metaEl) {
            metaEl.textContent = base > 0
              ? `تم قضاء ${prog.cleared} من ${base} (${prog.percent}%)`
              : "لا يوجد قضاء مسجل بعد";
          }
          const decBtn = row.querySelector(".qada-step-btn.is-dec");
          if (decBtn) decBtn.disabled = rem <= 0;
          const inp = row.querySelector(".qada-count-input");
          if (inp && inp !== activeEl) inp.value = String(rem);
          const wrap = row.querySelector(".qada-progress-wrap");
          if (wrap) wrap.setAttribute("aria-label", `نسبة إنجاز ${cat.plannerLabel}: ${prog.percent}%`);
          const track = row.querySelector(".qada-progress-track");
          if (track) track.setAttribute("aria-valuenow", String(prog.percent));
          const fill = row.querySelector(".qada-progress-fill");
          if (fill) {
            fill.setAttribute("data-qada-pct", String(prog.percent));
            if (fill.style) fill.style.width = `${Math.max(0, Math.min(100, prog.percent))}%`;
          }
          const pctSpan = row.querySelector(".qada-progress-pct");
          if (pctSpan) pctSpan.textContent = `${prog.percent}%`;
        }
      } else {
        list.innerHTML = QADA_CATEGORIES.map(cat => {
          const rem = ledger.counts[cat.id] || 0;
          const base = ledger.baselines[cat.id] || 0;
          const prog = computeQadaCategoryProgress(rem, base);
          const metaText = base > 0
            ? `تم قضاء ${prog.cleared} من ${base} (${prog.percent}%)`
            : "لا يوجد قضاء مسجل بعد";
          const decAria = escapeHtml(buildAccessibleButtonLabel(["−1"], `إنقاص ${cat.plannerLabel} بمقدار 1`));
          const incAria = escapeHtml(buildAccessibleButtonLabel(["+1"], `زيادة ${cat.plannerLabel} بمقدار 1`));
          return `
            <div class="qada-row" role="listitem" data-qada-cat="${cat.id}">
              <div class="qada-row-top">
                <div class="qada-row-info">
                  <span class="qada-row-name">${cat.plannerLabel}</span>
                  <span class="qada-row-meta">${metaText}</span>
                </div>
                <div class="qada-stepper" role="group" aria-label="تعديل عدد ${cat.plannerLabel}">
                  <button type="button" class="qada-step-btn is-dec sl" data-qada-action="dec" data-qada-cat="${cat.id}" aria-label="${decAria}"${rem <= 0 ? " disabled" : ""}>−1</button>
                  <input type="number" class="qada-count-input" data-qada-input="${cat.id}" min="0" max="${QADA_MAX_COUNT}" step="1" inputmode="numeric" value="${rem}" aria-label="عدد ${escapeHtml(cat.plannerLabel)} المتبقي">
                  <button type="button" class="qada-step-btn is-inc sl" data-qada-action="inc" data-qada-cat="${cat.id}" aria-label="${incAria}">+1</button>
                </div>
              </div>
              <div class="qada-progress-wrap" aria-label="نسبة إنجاز ${cat.plannerLabel}: ${prog.percent}%">
                <div class="qada-progress-track" role="progressbar" aria-valuenow="${prog.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="تقدم ${cat.plannerLabel}">
                  <div class="qada-progress-fill" data-qada-pct="${prog.percent}"></div>
                </div>
                <span class="qada-progress-pct">${prog.percent}%</span>
              </div>
            </div>
          `;
        }).join("");
        if (typeof list.querySelectorAll === "function") {
          list.querySelectorAll(".qada-progress-fill[data-qada-pct]").forEach(fill => {
            const pct = Number(fill.getAttribute("data-qada-pct"));
            if (Number.isFinite(pct) && fill.style) {
              fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
            }
          });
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
  const confirmBox = $("#qadaImportConfirmBox");
  if (confirmBox) confirmBox.hidden = true;
  const input = $("#qadaImportInput");
  if (input) {
    input.value = "";
    input.click();
  }
}

function resetQadaCalcInputs() {
  ["#qadaCalcHijriYears", "#qadaCalcRamadan", "#qadaCalcDays", "#qadaCalcMonths", "#qadaCalcYears"].forEach(sel => {
    const el = $(sel);
    if (el) el.value = "0";
  });
}

function commitUnifiedQadaCalc() {
  const errBox = $("#qadaCalcError");
  const raw = readQadaCustomFormInputs();
  const customCalc = computeQadaCustomAddInput(raw);
  if (!customCalc.ok) {
    if (errBox) {
      errBox.textContent = customCalc.error;
      errBox.hidden = false;
    }
    announceStatus(customCalc.error);
    return false;
  }
  const currentPace = ensureQadaLedger().dailyPace || 1;
  let nextPace = currentPace;
  if (customCalc.customType !== "fasting") {
    const paceRes = parseLiveQadaPace(raw.pace, currentPace);
    if (!paceRes.ok) {
      const paceErr = "وتيرة السداد اليومية يجب أن تكون بين 1 و 5 أيام.";
      if (errBox) {
        errBox.textContent = paceErr;
        errBox.hidden = false;
      }
      announceStatus(paceErr);
      return false;
    }
    nextPace = paceRes.value;
  }
  const payload = customCalc.customType === "fasting"
    ? { hijriYears: 0, ramadanCount: 0, years: 0, months: 0, days: 0, fastingDays: customCalc.fastingDays, ayatCount: 0, mode: "add" }
    : { hijriYears: 0, ramadanCount: 0, years: customCalc.years, months: customCalc.months, days: customCalc.days, fastingDays: 0, ayatCount: 0, mode: "add", dailyPace: nextPace };
  const res = applyQadaDurationCalculation(payload);
  if (!res.ok) {
    if (errBox) {
      errBox.textContent = res.error;
      errBox.hidden = false;
    }
    announceStatus(res.error);
    return false;
  }
  if (errBox) errBox.hidden = true;
  resetQadaCalcInputs();
  renderTrackerQada();
  const summary = formatQadaCalcSummary(res.calc);
  const msg = `تمت ${summary}`;
  toast(msg);
  announceStatus(msg);
  return true;
}

function bindQadaTabAndFormHandlers() {
  const tabManual = $("#qadaTabManual");
  if (tabManual && tabManual.dataset?.bound !== "1") {
    if (tabManual.dataset) tabManual.dataset.bound = "1";
    tabManual.onclick = () => {
      switchQadaTab("manual");
    };
  }
  const tabCustom = $("#qadaTabCustom");
  if (tabCustom && tabCustom.dataset?.bound !== "1") {
    if (tabCustom.dataset) tabCustom.dataset.bound = "1";
    tabCustom.onclick = () => {
      switchQadaTab("custom");
    };
  }
  const tabsBar = $("#qadaTabs");
  if (tabsBar && tabsBar.dataset?.bound !== "1") {
    if (tabsBar.dataset) tabsBar.dataset.bound = "1";
    bindTablistKeyboard(
      tabsBar,
      () => [$("#qadaTabManual"), $("#qadaTabCustom")],
      (_nextTab, idx) => {
        switchQadaTab(idx === 1 ? "custom" : "manual", { focusTab: true });
      }
    );
  }
  const typeGroup = $("#qadaCustomTypeGroup");
  if (typeGroup && typeof typeGroup.addEventListener === "function" && typeGroup.dataset?.bound !== "1") {
    if (typeGroup.dataset) typeGroup.dataset.bound = "1";
    typeGroup.addEventListener("click", e => {
      const btn = e.target && typeof e.target.closest === "function"
        ? e.target.closest("[data-qada-custom-type]")
        : null;
      if (!btn) return;
      qadaCustomType = btn.getAttribute("data-qada-custom-type") === "fasting" ? "fasting" : "prayer";
      const errBox = $("#qadaCalcError");
      if (errBox) errBox.hidden = true;
      syncQadaCustomTypeUI();
      renderQadaProjectionBox();
      announceStatus(qadaCustomType === "fasting" ? "تم اختيار إضافة أيام الصيام" : "تم اختيار إضافة الصلوات اليومية");
    });
  }
  for (const inputId of ["#qadaCalcHijriYears", "#qadaCalcRamadan", "#qadaCalcDays", "#qadaCalcMonths", "#qadaCalcYears"]) {
    const inp = $(inputId);
    if (inp && typeof inp.addEventListener === "function" && inp.dataset?.bound !== "1") {
      if (inp.dataset) inp.dataset.bound = "1";
      inp.addEventListener("input", () => {
        const errBox = $("#qadaCalcError");
        if (errBox) errBox.hidden = true;
        renderQadaProjectionBox();
      });
    }
  }
  const paceInput = $("#qadaPaceInput");
  if (paceInput && typeof paceInput.addEventListener === "function" && paceInput.dataset?.bound !== "1") {
    if (paceInput.dataset) paceInput.dataset.bound = "1";
    paceInput.addEventListener("input", () => {
      const errBox = $("#qadaCalcError");
      const paceRes = parseLiveQadaPace(paceInput.value, ensureQadaLedger().dailyPace || 1);
      if (paceRes.ok && !paceRes.empty) {
        if (errBox) errBox.hidden = true;
        setQadaDailyPace(paceRes.value);
      }
      renderQadaProjectionBox();
    });
    paceInput.addEventListener("change", () => {
      const errBox = $("#qadaCalcError");
      const paceRes = parseLiveQadaPace(paceInput.value, ensureQadaLedger().dailyPace || 1);
      if (!paceRes.ok || paceRes.empty) {
        const fallback = ensureQadaLedger().dailyPace || 1;
        paceInput.value = String(fallback);
        if (!paceRes.ok) {
          const msg = "وتيرة السداد اليومية يجب أن تكون بين 1 و 5 أيام.";
          if (errBox) {
            errBox.textContent = msg;
            errBox.hidden = false;
          }
          announceStatus(msg);
        }
        renderQadaProjectionBox();
        return;
      }
      if (errBox) errBox.hidden = true;
      if (setQadaDailyPace(paceRes.value)) {
        renderQadaProjectionBox();
        announceStatus(`تم ضبط وتيرة السداد اليومية على ${formatArCount(paceRes.value, { one: "يوم قضاء واحد", two: "يومي قضاء", few: "أيام قضاء", many: "يوم قضاء", other: "يوم قضاء" })} في اليوم`);
      }
    });
  }
  const submitBtn = $("#qadaCalcSubmitBtn");
  if (submitBtn && submitBtn.dataset?.bound !== "1") {
    if (submitBtn.dataset) submitBtn.dataset.bound = "1";
    submitBtn.onclick = () => {
      commitUnifiedQadaCalc();
    };
  }
  const logDayBtn = $("#qadaLogDayBtn");
  if (logDayBtn && logDayBtn.dataset?.bound !== "1") {
    if (logDayBtn.dataset) logDayBtn.dataset.bound = "1";
    logDayBtn.onclick = () => {
      if (logQadaDay()) {
        renderTrackerQada();
        toast("تم تسجيل قضاء يوم كامل للفرائض الخمس");
        announceStatus("تم إنقاص الفرائض الخمس بمقدار 1 وتسجيل قضاء يوم كامل");
      } else {
        toast("لا توجد فرائض متبقية للتسجيل");
      }
    };
  }
  const undoBtn = $("#qadaUndoBtn");
  if (undoBtn && undoBtn.dataset?.bound !== "1") {
    if (undoBtn.dataset) undoBtn.dataset.bound = "1";
    undoBtn.onclick = () => {
      const undone = undoQadaAction();
      if (undone) {
        renderTrackerQada();
        toast("تم التراجع عن آخر تعديل في سجل القضاء");
        announceStatus("تم التراجع عن آخر تعديل في سجل القضاء");
      }
    };
  }
}

bindQadaTabAndFormHandlers();

if ($("#qadaLedgerCategoryList")) {
  $("#qadaLedgerCategoryList").addEventListener("click", e => {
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
  $("#qadaLedgerCategoryList").addEventListener("input", e => {
    const input = e.target.closest(".qada-count-input[data-qada-input]");
    if (!input) return;
    clearQadaLedgerInputError();
  });
  $("#qadaLedgerCategoryList").addEventListener("change", e => {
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
  $("#qadaLedgerCategoryList").addEventListener("keydown", e => {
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
    if (errBox) {
      errBox.textContent = res.error;
      errBox.hidden = false;
    }
    announceStatus(res.error);
    return false;
  }
  if (errBox) errBox.hidden = true;
  pendingQadaImportPayload = null;
  hideAndMoveFocus($("#qadaImportConfirmBox"), $("#qadaImportBtn"));
  renderTrackerQada();
  toast("تم استيراد سجل القضاء بنجاح");
  announceStatus("تم استعادة سجل القضاء من النسخة الاحتياطية بنجاح");
  return true;
}

if ($("#qadaImportBtn") && $("#qadaImportInput")) {
  $("#qadaImportBtn").onclick = () => {
    triggerQadaImportPicker();
  };
  $("#qadaImportInput").addEventListener("change", async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const errBox = $("#qadaImportError");
    const confirmBox = $("#qadaImportConfirmBox");
    if (typeof file.size === "number" && file.size > QADA_IMPORT_MAX_BYTES) {
      pendingQadaImportPayload = null;
      if (confirmBox) confirmBox.hidden = true;
      if (errBox) {
        errBox.textContent = QADA_IMPORT_SIZE_LIMIT_ERROR;
        errBox.hidden = false;
      }
      announceStatus(QADA_IMPORT_SIZE_LIMIT_ERROR);
      return;
    }
    try {
      const text = await file.text();
      const validation = await parseQadaImportFileText(text);
      if (!validation.ok) {
        pendingQadaImportPayload = null;
        if (confirmBox) confirmBox.hidden = true;
        if (errBox) {
          errBox.textContent = validation.error;
          errBox.hidden = false;
        }
        announceStatus(validation.error);
        return;
      }
      if (errBox) errBox.hidden = true;
      const currentTotal = getQadaTotalCount(ensureQadaLedger());
      if (currentTotal > 0 && confirmBox) {
        pendingQadaImportPayload = validation.ledger;
        const incomingTotal = getQadaTotalCount(validation.ledger);
        const confirmText = $("#qadaImportConfirmText");
        if (confirmText) {
          const remForms = { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" };
          confirmText.textContent = `تحذير: سيؤدي الاستيراد إلى استبدال السجل الحالي (${formatArCount(currentTotal, remForms)}) بالسجل الوارد (${formatArCount(incomingTotal, remForms)}). يمكنك التراجع لاحقاً من زر التراجع. هل تريد المتابعة؟`;
        }
        confirmBox.hidden = false;
        const cancelBtn = $("#qadaImportCancelBtn");
        if (cancelBtn) cancelBtn.focus();
        announceStatus("يرجى تأكيد استيراد سجل القضاء قبل استبدال السجل الحالي");
        return;
      }
      commitQadaImportPayload(validation.ledger);
    } catch {
      pendingQadaImportPayload = null;
      const msg = "تعذر قراءة الملف المختار؛ يرجى اختيار ملف نسخة احتياطية صالح.";
      if (errBox) {
        errBox.textContent = msg;
        errBox.hidden = false;
      }
      announceStatus(msg);
    }
  });
}

if ($("#qadaImportCancelBtn")) {
  $("#qadaImportCancelBtn").onclick = () => {
    pendingQadaImportPayload = null;
    hideAndMoveFocus($("#qadaImportConfirmBox"), $("#qadaImportBtn"));
  };
}

if ($("#qadaImportConfirmBtn")) {
  $("#qadaImportConfirmBtn").onclick = () => {
    if (!pendingQadaImportPayload) return;
    commitQadaImportPayload(pendingQadaImportPayload);
  };
}

if ($("#trackerQadaResetAskBtn")) {
  $("#trackerQadaResetAskBtn").onclick = () => {
    const box = $("#trackerQadaResetConfirmBox");
    if (box) {
      box.hidden = false;
      const cancelBtn = $("#trackerQadaResetCancelBtn");
      if (cancelBtn) cancelBtn.focus();
    }
  };
}

if ($("#trackerQadaResetCancelBtn")) {
  $("#trackerQadaResetCancelBtn").onclick = () => {
    hideAndMoveFocus($("#trackerQadaResetConfirmBox"), $("#trackerQadaResetAskBtn"));
  };
}

if ($("#trackerQadaResetConfirmBtn")) {
  $("#trackerQadaResetConfirmBtn").onclick = () => {
    resetQadaLedger();
    renderTrackerQada();
    const undoBtn = $("#qadaUndoBtn");
    const focusAfterReset =
      (undoBtn && !undoBtn.disabled ? undoBtn : null) ||
      $("#qadaTabManual") ||
      $("#trackerQadaResetAskBtn");
    hideAndMoveFocus($("#trackerQadaResetConfirmBox"), focusAfterReset);
    toast("تم تصفير سجل القضاء");
    announceStatus("تم تصفير سجل قضاء الصلوات والصيام");
  };
}


Object.assign(lazyHooks, {
  loadQadaLedger,
  renderTrackerTab,
  renderTrackerChecklist,
  renderTrackerQada,
  updateTrackerHistoryDhikrInPlace
});

export {
  QADA_IMPORT_MAX_BYTES,
  QADA_HIJRI_YEAR_DAYS,
  QADA_RAMADAN_DAYS,
  computeQadaCustomAddInput,
  openTasbihModal,
  closeTasbihModal,
  openTasbihResetConfirm,
  hideTasbihResetConfirm,
  openTasbihCustomModal,
  closeTasbihCustomModal,
  openTasbihInTracker,
  loadQadaLedger,
  validateQadaCategoryMapStrict,
  validateQadaLedgerImport,
  importQadaLedgerJson,
  serializeQadaLedgerBackup,
  undoQadaAction,
  resetQadaLedger,
  adjustQadaCategory,
  setQadaCategoryCount,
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
  bindTrackerDateNavHandlers,
  renderTasbihUI,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  startNewTasbihRound,
  selectTasbihPreset,
  setTasbihFullAreaTap,
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset
};
