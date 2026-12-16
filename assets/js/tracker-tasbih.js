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
const getCompletionAriaLabel = (...args) => coreHooks.getCompletionAriaLabel(...args);
const buildAccessibleButtonLabel = (...args) => coreHooks.buildAccessibleButtonLabel(...args);
const getIslamicDayKey = (...args) => coreHooks.getIslamicDayKey(...args);
const getTodayWorshipDhikrStats = (...args) => coreHooks.getTodayWorshipDhikrStats(...args);
const getWorshipDayObligatoryCount = (...args) => coreHooks.getWorshipDayObligatoryCount(...args);
const isWorshipDayExcused = (...args) => Boolean(coreHooks.isWorshipDayExcused?.(...args));
const setWorshipDayExcused = (...args) => Boolean(coreHooks.setWorshipDayExcused?.(...args));
const setExcusedPauseActive = (...args) => Boolean(coreHooks.setExcusedPauseActive?.(...args));
const computeWorshipStreaks = (...args) => coreHooks.computeWorshipStreaks(...args);
const resetWorshipHistory = (...args) => coreHooks.resetWorshipHistory(...args);
const getActiveTimeZone = () => (typeof coreHooks.getActiveTimeZone === "function" ? coreHooks.getActiveTimeZone() : "");
const fmtTime = (...args) => coreHooks.fmtTime(...args);
const buildWorshipStations = (...args) => coreHooks.buildWorshipStations(...args);
const getStationTotalSteps = (...args) => coreHooks.getStationTotalSteps(...args);
const normArSearch = (...args) => coreHooks.normArSearch(...args);
const matchesAllTokens = (...args) => coreHooks.matchesAllTokens(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const syncProgressViews = (...args) => coreHooks.syncProgressViews(...args);
const exportBackupToFile = (...args) => coreHooks.exportBackupToFile(...args);
const openBackupModal = (...args) => coreHooks.openBackupModal(...args);


/* Qada Prayer & Fasting Ledger + Opt-in Auto-Accrual (#trackerQadaCard) */
const QADA_CATEGORIES = Object.freeze([
  Object.freeze({ id: "subh", shortLabel: "الصبح", modalLabel: "صلاة الصبح", plannerLabel: "صلاة الصبح", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "dhuhr", shortLabel: "الظهر", modalLabel: "صلاة الظهر", plannerLabel: "صلاة الظهر", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "asr", shortLabel: "العصر", modalLabel: "صلاة العصر", plannerLabel: "صلاة العصر", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "maghrib", shortLabel: "المغرب", modalLabel: "صلاة المغرب", plannerLabel: "صلاة المغرب", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "isha", shortLabel: "العشاء", modalLabel: "صلاة العشاء", plannerLabel: "صلاة العشاء", unit: "صلاة", isPrayer: true, isObligatory: true }),
  Object.freeze({ id: "ayat", shortLabel: "صلاة الآيات", modalLabel: "صلاة الآيات", plannerLabel: "صلاة الآيات", unit: "صلاة", isPrayer: true, isObligatory: false }),
  Object.freeze({ id: "fasting", shortLabel: "الصيام", modalLabel: "قضاء الصيام", plannerLabel: "صيام شهر رمضان", unit: "يوم", isPrayer: false, isObligatory: false })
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

function computeQadaDurationDays(years = 0, months = 0, days = 0) {
  return years * 365 + months * 30 + days;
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
  const yRes = parseQadaCalcField(src.years, QADA_CALC_LIMITS.years);
  const mRes = parseQadaCalcField(src.months, QADA_CALC_LIMITS.months);
  const dRes = parseQadaCalcField(src.days, QADA_CALC_LIMITS.days);
  const fRes = parseQadaCalcField(src.fastingDays, QADA_CALC_LIMITS.fastingDays);
  const aRes = parseQadaCalcField(src.ayatCount, QADA_CALC_LIMITS.ayatCount);

  if (!yRes.ok || !mRes.ok || !dRes.ok || !fRes.ok || !aRes.ok) {
    return {
      ok: false,
      error: "يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (السنوات 0–100، الأشهر 0–1200، الأيام 0–36500، الصيام والآيات 0–100000).",
      mode,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: fRes.value,
      ayatCount: aRes.value
    };
  }

  const prayerDays = computeQadaDurationDays(yRes.value, mRes.value, dRes.value);
  const fastingDays = fRes.value;
  const ayatCount = aRes.value;
  if (prayerDays === 0 && fastingDays === 0 && ayatCount === 0) {
    return {
      ok: false,
      error: "يرجى إدخال مدة واحدة على الأقل (سنوات أو أشهر أو أيام أو صيام أو آيات) لحساب القضاء.",
      mode,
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

let qadaManualExpanded = false;

function isQadaZeroStateActive(proj, pending) {
  const hasPending = Boolean(pending && Array.isArray(pending.items) && pending.items.length > 0);
  const isEmptyLedger = proj.totalRemaining === 0 && proj.totalBaseline === 0 && !hasPending;
  return { isEmptyLedger, isZeroState: isEmptyLedger && !qadaManualExpanded };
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
  qadaManualExpanded = false;
  saveQadaLedger();
  return { changed: hasData, ledger: state.qadaLedger };
}

function setQadaAutoAccrualEnabled(enabled) {
  const current = reloadQadaLedgerFromStorage();
  current.autoAccrualEnabled = Boolean(enabled);
  saveQadaLedger();
  return state.qadaLedger.autoAccrualEnabled;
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
  const zeroState = $("#qadaZeroState");
  const isZero = Boolean((zeroState && !zeroState.hidden) || card.classList?.contains("is-qada-zero-state"));
  const logBtn = $("#qadaLogDayBtn");
  const focusTarget = isZero
    ? ($("#qadaZeroCalcBtn") || $("#qadaZeroManualBtn") || $("#qadaZeroImportBtn") || card)
    : ((logBtn && !logBtn.disabled ? logBtn : null) ||
       $("#qadaLedgerCategoryList [data-qada-action=\"inc\"]") ||
       $("#qadaCalculatorDetails summary") ||
       card);
  if (focusTarget && typeof focusTarget.focus === "function") {
    if (focusTarget === card && !card.hasAttribute("tabindex")) {
      card.setAttribute("tabindex", "-1");
    }
    focusTarget.focus({ preventScroll: true });
  }
}

if ($("#qadaAutoAccrualToggle")) {
  $("#qadaAutoAccrualToggle").onchange = e => {
    const enabled = setQadaAutoAccrualEnabled(e.target.checked);
    renderTrackerQada();
    const msg = enabled ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت" : "تم إيقاف الترحيل التلقائي للفوائت";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualConfirmBtn")) {
  $("#qadaAccrualConfirmBtn").onclick = () => {
    const res = reconcilePendingQadaAccrual("confirm", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaAutoAccrualToggle") || $("#qadaLogDayBtn"));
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
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaAutoAccrualToggle") || $("#qadaLogDayBtn"));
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

const TRACKER_MAFATIH_PAGE_SIZE = 15;

let lastTrackerMafatihContext = null;

function refreshTrackerMafatihOnly() {
  if (lastTrackerMafatihContext) {
    renderTrackerMafatihList(lastTrackerMafatihContext.hijriKey, lastTrackerMafatihContext.deeds);
  } else {
    renderTrackerChecklist();
  }
}

function syncQadaAccrualBannerOnly(now = new Date()) {
  const ledger = ensureQadaLedger();
  const pending = getPendingQadaAccrual(state.worshipHistory, ledger, now);
  const banner = $("#qadaAccrualBanner");
  const summaryEl = $("#qadaAccrualSummary");
  if (banner) {
    if (pending.items.length > 0) {
      if (summaryEl) summaryEl.textContent = formatQadaPendingSummary(pending);
      banner.hidden = false;
    } else {
      if (summaryEl) summaryEl.textContent = "";
      banner.hidden = true;
    }
  }
}

function ensureTrackerMafatihShell() {
  const details = $("#trackerMafatihDetails");
  if (!details || details.dataset.hydrated === "1") return;
  details.dataset.hydrated = "1";
  details.innerHTML = `
    <summary>
      <span id="trackerMafatihSummaryLabel">أعمال مفاتيح الجنان</span>
      ${ic("expand_more", "s18 nawafil-chev")}
    </summary>
    <div class="tracker-mafatih-body">
      <div class="tracker-mafatih-search-wrap">
        <label class="sr-only" for="trackerMafatihSearch">ابحث في أعمال مفاتيح الجنان</label>
        <input type="search" id="trackerMafatihSearch" class="tracker-mafatih-search" placeholder="ابحث في أعمال مفاتيح الجنان..." autocomplete="off" aria-label="ابحث في أعمال مفاتيح الجنان">
        <button type="button" class="icon-btn sl tracker-mafatih-clear" id="trackerMafatihClearBtn" aria-label="مسح البحث" hidden>
          ${ic("close", "s18")}
        </button>
      </div>
      <div class="tracker-nawafil-list tracker-mafatih-list" id="trackerMafatihList" role="group" aria-label="قائمة أعمال مفاتيح الجنان"></div>
      <div class="tracker-mafatih-footer" id="trackerMafatihFooter" hidden>
        <span class="tracker-mafatih-count" id="trackerMafatihCount"></span>
        <button type="button" class="btn tonal sl tracker-mafatih-more-btn" id="trackerMafatihMoreBtn">عرض المزيد</button>
      </div>
    </div>
  `;
  const searchInput = $("#trackerMafatihSearch");
  if (searchInput) {
    searchInput.oninput = e => {
      state.trackerMafatihQuery = e.target.value || "";
      state.trackerMafatihLimit = TRACKER_MAFATIH_PAGE_SIZE;
      refreshTrackerMafatihOnly();
    };
  }
  const clearBtn = $("#trackerMafatihClearBtn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      state.trackerMafatihQuery = "";
      state.trackerMafatihLimit = TRACKER_MAFATIH_PAGE_SIZE;
      const input = $("#trackerMafatihSearch");
      if (input) {
        input.value = "";
        input.focus();
      }
      refreshTrackerMafatihOnly();
      announceStatus("تم مسح بحث أعمال مفاتيح الجنان");
    };
  }
  const moreBtn = $("#trackerMafatihMoreBtn");
  if (moreBtn) {
    moreBtn.onclick = () => {
      state.trackerMafatihLimit = (Number(state.trackerMafatihLimit) || TRACKER_MAFATIH_PAGE_SIZE) + TRACKER_MAFATIH_PAGE_SIZE;
      refreshTrackerMafatihOnly();
    };
  }
  details.addEventListener("toggle", () => {
    if (!details.open) return;
    if (!state.dataLoaded || !state.calendarSchedule || !state.hijriDayBuckets) {
      const listEl = $("#trackerMafatihList");
      if (listEl && !listEl.children.length) {
        listEl.innerHTML = '<p class="tracker-mafatih-empty">جارٍ تحميل أعمال مفاتيح الجنان...</p>';
      }
      if (typeof coreHooks.loadCatalogInBackground === "function") {
        coreHooks.loadCatalogInBackground({ index: true, schedule: true, buckets: true })
          .then(() => renderTrackerChecklist())
          .catch(() => renderTrackerChecklist());
      }
    }
  });
}

function renderTrackerMafatihList(hijriKey, mafatihDeeds) {
  ensureTrackerMafatihShell();
  const listEl = $("#trackerMafatihList");
  const summaryEl = $("#trackerMafatihSummaryLabel");
  const footerEl = $("#trackerMafatihFooter");
  const countEl = $("#trackerMafatihCount");
  const moreBtn = $("#trackerMafatihMoreBtn");
  const clearBtn = $("#trackerMafatihClearBtn");
  const searchInput = $("#trackerMafatihSearch");

  let mafDone = 0;
  mafatihDeeds.forEach(st => {
    if (getItemProgress(hijriKey, st.id).done) mafDone++;
  });
  const catalogPending = !state.dataLoaded && mafatihDeeds.length === 0;
  if (summaryEl) {
    summaryEl.textContent = catalogPending
      ? "أعمال مفاتيح الجنان"
      : `أعمال مفاتيح الجنان (${mafDone}/${mafatihDeeds.length})`;
  }

  const rawQuery = typeof state.trackerMafatihQuery === "string" ? state.trackerMafatihQuery : "";
  if (searchInput && document.activeElement !== searchInput && searchInput.value !== rawQuery) {
    searchInput.value = rawQuery;
  }
  if (clearBtn) {
    clearBtn.hidden = !rawQuery.trim();
  }

  if (!listEl) return;

  const normQuery = normArSearch(rawQuery).toLowerCase();
  const tokens = normQuery ? normQuery.split(" ").filter(Boolean) : [];
  const filtered = tokens.length
    ? mafatihDeeds.filter(st => {
        const hay = normArSearch(`${st.name || ""} ${st.kind || ""}`);
        return matchesAllTokens(hay, tokens);
      })
    : mafatihDeeds;

  const limit = Math.max(TRACKER_MAFATIH_PAGE_SIZE, Number(state.trackerMafatihLimit) || TRACKER_MAFATIH_PAGE_SIZE);
  const shown = filtered.slice(0, limit);

  listEl.innerHTML = "";
  if (shown.length === 0) {
    const empty = document.createElement("p");
    empty.className = "tracker-mafatih-empty";
    empty.textContent = catalogPending
      ? "جارٍ تحميل أعمال مفاتيح الجنان..."
      : (tokens.length ? "لا توجد أعمال مطابقة للبحث." : "لا توجد أعمال متاحة حالياً.");
    listEl.appendChild(empty);
  } else {
    shown.forEach(st => {
      const totalSteps = getStationTotalSteps(st);
      const prog = getItemProgress(hijriKey, st.id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tracker-nafila-btn sl";
      btn.dataset.stationId = st.id;
      btn.setAttribute("aria-pressed", String(prog.done));
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done, st.name));
      btn.innerHTML = `<span>${st.name}</span>${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
      btn.onclick = () => {
        const res = toggleItemCompleteAll(hijriKey, st.id, totalSteps);
        const isDone = Boolean(res && res.done);
        btn.setAttribute("aria-pressed", String(isDone));
        btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, isDone, st.name));
        btn.innerHTML = `<span>${st.name}</span>${ic(isDone ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
        if (summaryEl) {
          let doneCount = 0;
          for (let k = 0; k < mafatihDeeds.length; k++) {
            if (getItemProgress(hijriKey, mafatihDeeds[k].id).done) doneCount++;
          }
          summaryEl.textContent = `أعمال مفاتيح الجنان (${doneCount}/${mafatihDeeds.length})`;
        }
        const todayKey = getHijriDateKey(state.hijri);
        if (hijriKey === todayKey) {
          coreHooks.refreshWorshipProgressUI?.();
          if (state.renderedTabs.library) coreHooks.renderLibraryTab?.();
          else state.dirtyTabs.library = true;
        }
        if (state.renderedTabs.calendar) {
          coreHooks.renderCalendar?.();
          if (state.selectedDay && hijriKey === getHijriDateKey(state.selectedDay)) {
            coreHooks.renderDayOccasions?.();
          }
        } else {
          state.dirtyTabs.calendar = true;
        }
        const msg = isDone ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
        toast(msg);
        announceStatus(msg);
      };
      listEl.appendChild(btn);
    });
  }

  if (footerEl) {
    const remaining = filtered.length - shown.length;
    if (remaining > 0) {
      footerEl.hidden = false;
      if (countEl) countEl.textContent = `عرض ${shown.length} من ${filtered.length}`;
      if (moreBtn) {
        const nextBatch = Math.min(TRACKER_MAFATIH_PAGE_SIZE, remaining);
        moreBtn.textContent = `عرض المزيد (+${nextBatch})`;
      }
    } else if (tokens.length && filtered.length > 0) {
      footerEl.hidden = false;
      if (countEl) countEl.textContent = `النتائج: ${filtered.length} من ${mafatihDeeds.length}`;
      if (moreBtn) moreBtn.hidden = true;
    } else {
      footerEl.hidden = true;
    }
    if (moreBtn && remaining > 0) moreBtn.hidden = false;
  }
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
  if (curVal) curVal.textContent = String(stats.currentStreak);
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
  const nafList = $("#trackerNawafilList");
  const obBadge = $("#trackerTodayObligatoryBadge");
  const nafSummary = $("#trackerNawafilSummaryLabel");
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
  const excusedBtn = $("#trackerDayExcusedBtn");
  if (excusedBtn) excusedBtn.setAttribute("aria-pressed", String(dayExcused));
  const excusedLabel = $("#trackerDayExcusedLabel");
  if (excusedLabel) excusedLabel.textContent = dayExcused ? "إلغاء تحديد يوم العذر" : "تحديد هذا اليوم كيوم عذر";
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

  const obligatorySet = new Set(OBLIGATORY_PRAYER_IDS);
  if (nafList) {
    const nawafil = stations.filter(st => st && st.isCore && !obligatorySet.has(st.id));
    let nafDone = 0;
    nafList.innerHTML = "";
    nawafil.forEach(st => {
      const totalSteps = getStationTotalSteps(st);
      const prog = getItemProgress(hijriKey, st.id);
      if (prog.done) nafDone++;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tracker-nafila-btn sl";
      btn.dataset.stationId = st.id;
      btn.setAttribute("aria-pressed", String(prog.done));
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done, st.name));
      btn.innerHTML = `<span>${st.name}</span>${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
      btn.onclick = () => {
        const res = toggleItemCompleteAll(hijriKey, st.id, totalSteps);
        const isDone = Boolean(res && res.done);
        btn.setAttribute("aria-pressed", String(isDone));
        btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, isDone, st.name));
        btn.innerHTML = `<span>${st.name}</span>${ic(isDone ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
        if (nafSummary) {
          let doneCount = 0;
          for (let k = 0; k < nawafil.length; k++) {
            if (getItemProgress(hijriKey, nawafil[k].id).done) doneCount++;
          }
          nafSummary.textContent = `النوافل والأعمال اليومية (${doneCount}/${nawafil.length})`;
        }
        const todayKey = getHijriDateKey(state.hijri);
        if (hijriKey === todayKey) {
          coreHooks.refreshWorshipProgressUI?.();
        }
        const msg = isDone ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
        toast(msg);
        announceStatus(msg);
      };
      nafList.appendChild(btn);
    });
    if (nafSummary) {
      nafSummary.textContent = `النوافل والأعمال اليومية (${nafDone}/${nawafil.length})`;
    }
  }

  const seenMafatihIds = new Set();
  const rawMafatihDeeds = stations.filter(st => {
    if (st.isCore || obligatorySet.has(st.id) || seenMafatihIds.has(st.id)) return false;
    seenMafatihIds.add(st.id);
    return true;
  });
  const mafatihDeeds = typeof coreHooks.sortDrawerDeeds === "function"
    ? coreHooks.sortDrawerDeeds(refNow, rawMafatihDeeds)
    : rawMafatihDeeds;
  lastTrackerMafatihContext = { hijriKey, deeds: mafatihDeeds };
  renderTrackerMafatihList(hijriKey, mafatihDeeds);
}

function renderTrackerHistory(now) {
  const grid = $("#trackerHistoryGrid");
  const curVal = $("#trackerCurrentStreakVal");
  const longVal = $("#trackerLongestStreakVal");
  const dhikrVal = $("#trackerTodayDhikrVal");
  const rangeBtn = $("#trackerHistoryRangeBtn");
  if (!grid) return;

  const refNow = isValidDateObj(now) ? now : new Date();
  const stats = computeWorshipStreaks(state.worshipHistory, now);
  if (curVal) curVal.textContent = String(stats.currentStreak);
  if (longVal) longVal.textContent = String(stats.longestStreak);
  if (dhikrVal) dhikrVal.textContent = String(stats.todayDhikrTotal);

  const days = state.historyRangeDays === 30 ? 30 : 7;
  grid.classList.toggle("is-30", days === 30);
  if (rangeBtn) {
    rangeBtn.textContent = days === 30 ? "عرض 7 أيام" : "عرض 30 يوماً";
    rangeBtn.setAttribute("aria-expanded", String(days === 30));
  }

  const dateCtx = resolveTrackerDateContext(now);
  const todayHijri = dateCtx.todayHijri;
  const todayKey = dateCtx.todayKey;
  const activeDateKey = dateCtx.activeDateKey;
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
    const h = addHijriDays(todayHijri, -i);
    const key = getHijriDateKey(h);
    const gregDate = hijriToGregorian(h.year, h.month, h.day, refNow);
    const count = getWorshipDayObligatoryCount(state.worshipHistory, key);
    const isExcused = isWorshipDayExcused(state.worshipHistory, key);
    const isComplete = !isExcused && count >= 5;
    const isPartial = !isExcused && count > 0 && count < 5;
    const isToday = key === todayKey;
    const isSelected = key === activeDateKey;
    const dowLabel = isToday ? "اليوم" : (ARABIC_SHORT_DOW[gregDate.getDay()] || "");
    const dayNum = `${h.day}/${h.month}`;
    const formattedDate = formatHijriDateAr(h) || key;
    const srContext = isExcused
      ? `${formattedDate}، يوم عذر شرعي`
      : `${formattedDate}، ${count} من 5 فرائض`;
    const dotsHtml = OBLIGATORY_PRAYER_IDS.map(pid => {
      const on = Boolean(state.worshipHistory[key]?.stations?.[pid]?.done);
      return `<span class="history-dot${on ? " on" : ""}"></span>`;
    }).join("");
    cells.push(`
      <button type="button" class="history-cell sl${isToday ? " is-today" : ""}${isExcused ? " is-excused" : (isComplete ? " is-complete" : (isPartial ? " is-partial" : ""))}${isSelected ? " is-selected" : ""}" data-date-key="${key}" aria-pressed="${String(isSelected)}">
        <span class="history-day-lbl">${dowLabel}</span>
        <span class="history-date-num">${dayNum}</span>
        <span class="history-dots" aria-hidden="true">${dotsHtml}</span>
        <span class="history-count-lbl">${isExcused ? "عذر" : `${count}/5`}</span>
        <span class="sr-only"> — ${escapeHtml(srContext)}</span>
      </button>
    `);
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
  if (grid.dataset) {
    grid.dataset.renderedTodayKey = todayKey || "";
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
    if (curVal) curVal.textContent = String(stats.currentStreak);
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
    renderTrackerHistory();
    announceStatus(state.historyRangeDays === 30 ? "تم توسيع السجل إلى 30 يوماً" : "تم تقليص السجل إلى 7 أيام");
  };
}
if ($("#trackerExcusedPauseToggle")) {
  $("#trackerExcusedPauseToggle").onchange = e => {
    const active = setExcusedPauseActive(e.target.checked);
    syncProgressViews(getHijriDateKey(state.hijri));
    if (!state.renderedTabs.tracker) renderTrackerQada();
    const msg = active
      ? "تم تفعيل الإيقاف المؤقت للعذر الشرعي وحفظ السلسلة"
      : "تم إيقاف وضع العذر الشرعي";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#trackerDayExcusedBtn")) {
  $("#trackerDayExcusedBtn").onclick = () => {
    const ctx = resolveTrackerDateContext();
    const next = !isWorshipDayExcused(state.worshipHistory, ctx.activeDateKey);
    setWorshipDayExcused(ctx.activeDateKey, next);
    syncProgressViews(ctx.activeDateKey);
    if (!state.renderedTabs.tracker) renderTrackerQada();
    const msg = next
      ? `تم تحديد يوم ${ctx.formattedDate} كيوم عذر شرعي`
      : `تم إلغاء تحديد يوم ${ctx.formattedDate} كيوم عذر شرعي`;
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#trackerResetAskBtn")) {
  $("#trackerResetAskBtn").onclick = () => {
    const box = $("#trackerResetConfirmBox");
    if (box) {
      box.hidden = false;
      const cancelBtn = $("#trackerResetCancelBtn");
      if (cancelBtn) cancelBtn.focus();
    }
  };
}
if ($("#trackerResetCancelBtn")) {
  $("#trackerResetCancelBtn").onclick = () => {
    hideAndMoveFocus($("#trackerResetConfirmBox"), $("#trackerResetAskBtn"));
  };
}
if ($("#trackerResetExportBtn")) {
  $("#trackerResetExportBtn").onclick = async () => {
    if (typeof exportBackupToFile === "function") {
      try {
        await exportBackupToFile();
      } catch {
        toast("تعذر تصدير النسخة الاحتياطية");
      }
    }
  };
}
if ($("#trackerResetBackupBtn")) {
  $("#trackerResetBackupBtn").onclick = () => {
    openBackupModal($("#trackerResetBackupBtn"), { initialTab: "export" });
  };
}
if ($("#trackerResetConfirmBtn")) {
  $("#trackerResetConfirmBtn").onclick = () => {
    state.trackerSelectedDateKey = null;
    resetWorshipHistory();
    hideAndMoveFocus($("#trackerResetConfirmBox"), $("#trackerResetAskBtn"));
    syncProgressViews(getHijriDateKey(state.hijri));
    renderTrackerTab();
    toast("تم تصفير سجل المتابعة");
    announceStatus("تم تصفير سجل المتابعة والأذكار");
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

  const baselinesCheck = validateQadaCategoryMapStrict(parsed.baselines, "الأرصدة الأساسية");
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

function exportQadaLedgerJson(now = new Date()) {
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  const json = serializeQadaLedgerBackup(ensureQadaLedger(), refNow);
  const stamp = TzDate.getCivilDateKey(refNow, getActiveTimeZone());
  const filename = `mafatih-qada-ledger-${stamp}.json`;
  if (typeof Blob !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && typeof document !== "undefined") {
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      try { URL.revokeObjectURL(url); } catch {}
    }, 1000);
  }
  return { filename, json };
}

let qadaCalcMode = "add";

function readQadaCalcFormInputs() {
  return {
    years: $("#qadaCalcYears")?.value ?? "0",
    months: $("#qadaCalcMonths")?.value ?? "0",
    days: $("#qadaCalcDays")?.value ?? "0",
    fastingDays: $("#qadaCalcFastingDays")?.value ?? "0",
    ayatCount: $("#qadaCalcAyatCount")?.value ?? "0",
    mode: qadaCalcMode
  };
}

function syncQadaCalcModeUI() {
  const modeGroup = $("#qadaCalcModeGroup");
  if (modeGroup) {
    modeGroup.querySelectorAll("[data-qada-calc-mode]").forEach(btn => {
      const m = btn.getAttribute("data-qada-calc-mode") === "set" ? "set" : "add";
      btn.setAttribute("aria-pressed", String(m === qadaCalcMode));
    });
  }
  const submitLabel = $("#qadaCalcSubmitLabel");
  if (submitLabel) {
    submitLabel.textContent = qadaCalcMode === "set" ? "استبدال الرصيد الحالي" : "إضافة إلى الرصيد";
  }
}

function renderQadaCalculatorPreview(now = new Date()) {
  const previewEl = $("#qadaCalcPreview");
  if (!previewEl) return;
  const raw = readQadaCalcFormInputs();
  const calc = computeQadaDurationCalculation(raw);
  const ledger = ensureQadaLedger();
  const pace = ledger.dailyPace || 1;
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();

  if (!calc.ok) {
    const allZero = calc.prayerDays === 0 && calc.fastingDays === 0 && calc.ayatCount === 0 &&
      parseQadaCalcField(raw.years, QADA_CALC_LIMITS.years).ok &&
      parseQadaCalcField(raw.months, QADA_CALC_LIMITS.months).ok &&
      parseQadaCalcField(raw.days, QADA_CALC_LIMITS.days).ok &&
      parseQadaCalcField(raw.fastingDays, QADA_CALC_LIMITS.fastingDays).ok &&
      parseQadaCalcField(raw.ayatCount, QADA_CALC_LIMITS.ayatCount).ok;
    previewEl.textContent = allZero
      ? (qadaCalcMode === "set"
          ? "أدخل المدة الفائتة لمعاينة الرصيد الجديد وتاريخ الإتمام المتوقع."
          : "أدخل المدة الفائتة لمعاينة التعديل على سجل القضاء.")
      : calc.error;
    return;
  }

  const summary = formatQadaCalcSummary(calc);
  const modeLabel = calc.mode === "set" ? "استبدال" : "إضافة";
  let extra = "";
  if (calc.prayerDays > 0) {
    const projectedPrayerDays = calc.mode === "set"
      ? calc.prayerDays
      : Math.max(...OBLIGATORY_PRAYER_IDS.map(id => (ledger.counts[id] || 0) + calc.prayerDays));
    const daysNeeded = Math.ceil(projectedPrayerDays / pace);
    const finishCivil = TzDate.shiftCivilDate(TzDate.getCivilDate(refNow, getActiveTimeZone()), daysNeeded);
    extra = ` — الإتمام المتوقع: ${formatArabicGregorianDate(finishCivil)} خلال ${formatArCount(daysNeeded, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })} بوتيرة ${pace}/يوم`;
  }
  if (calc.mode === "set" && getQadaTotalCount(ledger) > 0) {
    extra += " (سيُطلب تأكيد قبل استبدال الرصيد الحالي).";
  } else {
    extra += ".";
  }
  previewEl.textContent = `المعاينة (${modeLabel}): ${summary}${extra}`;
}

function getQadaFallbackFocusTarget(card) {
  if (!card) return null;
  const zeroState = $("#qadaZeroState");
  const isZero = Boolean((zeroState && !zeroState.hidden) || card.classList?.contains("is-qada-zero-state"));
  const logBtn = $("#qadaLogDayBtn");
  const target = isZero
    ? ($("#qadaZeroCalcBtn") || $("#qadaZeroManualBtn") || $("#qadaZeroImportBtn") || card)
    : ((logBtn && !logBtn.disabled ? logBtn : null) ||
       $("#qadaLedgerCategoryList [data-qada-action=\"inc\"]") ||
       $("#qadaCalculatorDetails summary") ||
       card);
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
  const projDateEl = $("#qadaProjectedDateVal");
  if (projDateEl) projDateEl.textContent = proj.projectedDateLabel;
  const projSubEl = $("#qadaProjectedDaysSub");
  if (projSubEl) {
    projSubEl.textContent = proj.daysNeeded > 0
      ? `بعد ${formatArCount(proj.daysNeeded, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })} (وتيرة ${proj.dailyPace}/يوم)`
      : (proj.totalBaseline > 0 && proj.totalRemaining === 0 ? "أتممت جميع الفوائت المسجلة" : `وتيرة ${formatArCount(proj.dailyPace, { one: "يوم قضاء واحد", two: "يومي قضاء", few: "أيام قضاء", many: "يوم قضاء", other: "يوم قضاء" })}/يوم`);
  }

  const accrualToggle = $("#qadaAutoAccrualToggle");
  if (accrualToggle) {
    accrualToggle.checked = Boolean(ledger.autoAccrualEnabled);
  }
  const pending = getPendingQadaAccrual(state.worshipHistory, ledger, now);
  const banner = $("#qadaAccrualBanner");
  const summaryEl = $("#qadaAccrualSummary");
  if (banner) {
    if (pending.items.length > 0) {
      if (summaryEl) summaryEl.textContent = formatQadaPendingSummary(pending);
      banner.hidden = false;
    } else {
      if (summaryEl) summaryEl.textContent = "";
      banner.hidden = true;
    }
  }

  const { isEmptyLedger, isZeroState } = isQadaZeroStateActive(proj, pending);
  if (!isEmptyLedger && qadaManualExpanded) {
    qadaManualExpanded = false;
  }
  preserveFocusAcrossRender(card, () => {
    card.classList.toggle("is-qada-zero-state", isZeroState);
    const zeroStateEl = $("#qadaZeroState");
    if (zeroStateEl) zeroStateEl.hidden = !isZeroState;
    const zeroUndoBtn = $("#qadaZeroUndoBtn");
    const hasUndoLog = Array.isArray(ledger.recentLog) && ledger.recentLog.length > 0;
    if (zeroUndoBtn) zeroUndoBtn.hidden = !isZeroState || !hasUndoLog;

    const overviewRow = $("#qadaOverviewRow");
    if (overviewRow) overviewRow.hidden = isZeroState;
    const actionsRow = $("#qadaActionsRow") || (card.querySelector ? card.querySelector(".qada-actions-row") : null);
    if (actionsRow) actionsRow.hidden = isZeroState;
    const paceWrap = $("#qadaPaceWrap") || (card.querySelector ? card.querySelector(".qada-pace-wrap") : null);
    if (paceWrap) paceWrap.hidden = isZeroState;
    const backupRow = $("#qadaBackupRow") || (card.querySelector ? card.querySelector(".qada-backup-row") : null);
    if (backupRow) backupRow.hidden = isZeroState;
    const resetAskBtn = $("#trackerQadaResetAskBtn");
    if (resetAskBtn) resetAskBtn.hidden = isZeroState;
    const calcDetails = $("#qadaCalculatorDetails");
    if (calcDetails) {
      if (isZeroState) {
        if (!calcDetails.open) calcDetails.hidden = true;
      } else {
        calcDetails.hidden = false;
      }
    }

    const logDayBtn = $("#qadaLogDayBtn");
    if (logDayBtn) {
      logDayBtn.disabled = proj.maxObligatoryRemaining <= 0;
    }
    const undoBtn = $("#qadaUndoBtn");
    if (undoBtn) {
      undoBtn.disabled = !hasUndoLog;
    }

    const paceGroup = $("#qadaPaceGroup");
    if (paceGroup) {
      paceGroup.querySelectorAll("[data-qada-pace]").forEach(btn => {
        const p = Number(btn.getAttribute("data-qada-pace"));
        btn.setAttribute("aria-pressed", String(p === ledger.dailyPace));
      });
    }

    const list = $("#qadaLedgerCategoryList");
    if (list) {
      list.hidden = isZeroState;
      if (isZeroState) {
        clearQadaLedgerInputError();
        list.innerHTML = "";
      } else {
        const existingRows = typeof list.querySelectorAll === "function"
          ? list.querySelectorAll(":scope > .qada-row[data-qada-cat]")
          : null;
        if (existingRows && existingRows.length === QADA_CATEGORIES.length) {
          const activeEl = typeof document !== "undefined" ? document.activeElement : null;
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
              : "لا يوجد رصيد مسجل بعد";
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
            : "لا يوجد رصيد مسجل بعد";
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
  }
  }, { getFallbackTarget: getQadaFallbackFocusTarget });

  bindQadaZeroStateHandlers();
  syncQadaCalcModeUI();
  renderQadaCalculatorPreview(now);
}

function triggerQadaImportPicker() {
  const errBox = $("#qadaImportError");
  if (errBox) errBox.hidden = true;
  pendingQadaImportRaw = null;
  const confirmBox = $("#qadaImportConfirmBox");
  if (confirmBox) confirmBox.hidden = true;
  const input = $("#qadaImportInput");
  if (input) {
    input.value = "";
    input.click();
  }
}

function bindQadaZeroStateHandlers() {
  const calcBtn = $("#qadaZeroCalcBtn");
  if (calcBtn && calcBtn.dataset?.bound !== "1") {
    if (calcBtn.dataset) calcBtn.dataset.bound = "1";
    calcBtn.onclick = () => {
      const calcDetails = $("#qadaCalculatorDetails");
      if (calcDetails) {
        calcDetails.hidden = false;
        calcDetails.open = true;
      }
      const focusTarget = $("#qadaCalcYears") || $("#qadaCalculatorDetails summary");
      if (focusTarget && typeof focusTarget.focus === "function") {
        focusTarget.focus();
      }
    };
  }
  const manualBtn = $("#qadaZeroManualBtn");
  if (manualBtn && manualBtn.dataset?.bound !== "1") {
    if (manualBtn.dataset) manualBtn.dataset.bound = "1";
    manualBtn.onclick = () => {
      qadaManualExpanded = true;
      renderTrackerQada();
      const firstStepper = $("#qadaLedgerCategoryList [data-qada-action=\"inc\"]") || $("#qadaCalculatorDetails summary");
      if (firstStepper && typeof firstStepper.focus === "function") {
        firstStepper.focus();
      }
      announceStatus("تم فتح الإدخال اليدوي لسجل القضاء");
    };
  }
  const importBtn = $("#qadaZeroImportBtn");
  if (importBtn && importBtn.dataset?.bound !== "1") {
    if (importBtn.dataset) importBtn.dataset.bound = "1";
    importBtn.onclick = () => {
      triggerQadaImportPicker();
    };
  }
  const zeroUndoBtn = $("#qadaZeroUndoBtn");
  if (zeroUndoBtn && zeroUndoBtn.dataset?.bound !== "1") {
    if (zeroUndoBtn.dataset) zeroUndoBtn.dataset.bound = "1";
    zeroUndoBtn.onclick = () => {
      const undone = undoQadaAction();
      if (undone) {
        renderTrackerQada();
        toast("تم التراجع عن آخر تعديل في سجل القضاء");
        announceStatus("تم التراجع عن آخر تعديل في سجل القضاء");
      }
    };
  }
  const calcDetails = $("#qadaCalculatorDetails");
  if (calcDetails && typeof calcDetails.addEventListener === "function" && calcDetails.dataset?.zeroToggleBound !== "1") {
    if (calcDetails.dataset) calcDetails.dataset.zeroToggleBound = "1";
    calcDetails.addEventListener("toggle", () => {
      const card = $("#trackerQadaCard");
      if (!calcDetails.open && card && card.classList?.contains("is-qada-zero-state")) {
        calcDetails.hidden = true;
      }
    });
  }
}

bindQadaZeroStateHandlers();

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

if ($("#qadaLogDayBtn")) {
  $("#qadaLogDayBtn").onclick = () => {
    if (logQadaDay()) {
      renderTrackerQada();
      toast("تم تسجيل قضاء يوم كامل للفرائض الخمس");
      announceStatus("تم إنقاص الفرائض الخمس بمقدار 1 وتسجيل قضاء يوم كامل");
    } else {
      toast("لا توجد فرائض متبقية للتسجيل");
    }
  };
}

if ($("#qadaUndoBtn")) {
  $("#qadaUndoBtn").onclick = () => {
    const undone = undoQadaAction();
    if (undone) {
      renderTrackerQada();
      toast("تم التراجع عن آخر تعديل في سجل القضاء");
      announceStatus("تم التراجع عن آخر تعديل في سجل القضاء");
    }
  };
}

if ($("#qadaPaceGroup")) {
  $("#qadaPaceGroup").addEventListener("click", e => {
    const btn = e.target.closest("[data-qada-pace]");
    if (!btn) return;
    const pace = Number(btn.getAttribute("data-qada-pace"));
    if (setQadaDailyPace(pace)) {
      renderTrackerQada();
      announceStatus(`تم ضبط وتيرة السداد اليومية على ${formatArCount(pace, { one: "يوم قضاء واحد", two: "يومي قضاء", few: "أيام قضاء", many: "يوم قضاء", other: "يوم قضاء" })} في اليوم`);
    }
  });
}

function resetQadaCalcInputs() {
  ["#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays", "#qadaCalcFastingDays", "#qadaCalcAyatCount"].forEach(sel => {
    const el = $(sel);
    if (el) el.value = "0";
  });
}

function commitUnifiedQadaCalc() {
  const errBox = $("#qadaCalcError");
  const raw = readQadaCalcFormInputs();
  const res = applyQadaDurationCalculation({
    ...raw,
    dailyPace: ensureQadaLedger().dailyPace
  });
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
  hideAndMoveFocus($("#qadaCalcConfirmBox"), $("#qadaCalcSubmitBtn"));
  renderTrackerQada();
  const summary = formatQadaCalcSummary(res.calc);
  const msg = res.calc.mode === "set"
    ? `تم استبدال رصيد القضاء: ${summary}`
    : `تمت ${summary}`;
  toast(msg);
  announceStatus(msg);
  return true;
}

if ($("#qadaCalcModeGroup")) {
  $("#qadaCalcModeGroup").addEventListener("click", e => {
    const btn = e.target.closest("[data-qada-calc-mode]");
    if (!btn) return;
    qadaCalcMode = btn.getAttribute("data-qada-calc-mode") === "set" ? "set" : "add";
    const errBox = $("#qadaCalcError");
    if (errBox) errBox.hidden = true;
    const confirmBox = $("#qadaCalcConfirmBox");
    if (confirmBox && !confirmBox.hidden) confirmBox.hidden = true;
    syncQadaCalcModeUI();
    renderQadaCalculatorPreview();
    announceStatus(qadaCalcMode === "set" ? "تم اختيار وضع استبدال الرصيد الحالي" : "تم اختيار وضع الإضافة إلى الرصيد الحالي");
  });
}

for (const inputId of ["#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays", "#qadaCalcFastingDays", "#qadaCalcAyatCount"]) {
  const inp = $(inputId);
  if (inp) {
    inp.addEventListener("input", () => {
      const errBox = $("#qadaCalcError");
      if (errBox) errBox.hidden = true;
      const confirmBox = $("#qadaCalcConfirmBox");
      if (confirmBox && !confirmBox.hidden) confirmBox.hidden = true;
      renderQadaCalculatorPreview();
    });
  }
}

if ($("#qadaCalcSubmitBtn")) {
  $("#qadaCalcSubmitBtn").onclick = () => {
    const errBox = $("#qadaCalcError");
    const calc = computeQadaDurationCalculation(readQadaCalcFormInputs());
    if (!calc.ok) {
      if (errBox) {
        errBox.textContent = calc.error;
        errBox.hidden = false;
      }
      announceStatus(calc.error);
      return;
    }
    if (errBox) errBox.hidden = true;

    const ledger = ensureQadaLedger();
    if (calc.mode === "set" && getQadaTotalCount(ledger) > 0) {
      const box = $("#qadaCalcConfirmBox");
      const txt = $("#qadaCalcConfirmText");
      if (txt) {
        const remText = formatArCount(getQadaTotalCount(ledger), { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" });
        txt.textContent = `تحذير: سيؤدي الاستبدال إلى الكتابة فوق الرصيد الحالي (${remText}) و${formatQadaCalcSummary(calc)}. هل تريد المتابعة؟`;
      }
      if (box) {
        box.hidden = false;
        const cancelBtn = $("#qadaCalcCancelBtn");
        if (cancelBtn) cancelBtn.focus();
      }
      return;
    }
    commitUnifiedQadaCalc();
  };
}

if ($("#qadaCalcCancelBtn")) {
  $("#qadaCalcCancelBtn").onclick = () => {
    hideAndMoveFocus($("#qadaCalcConfirmBox"), $("#qadaCalcSubmitBtn"));
  };
}

if ($("#qadaCalcConfirmBtn")) {
  $("#qadaCalcConfirmBtn").onclick = () => {
    commitUnifiedQadaCalc();
  };
}

if ($("#qadaExportBtn")) {
  $("#qadaExportBtn").onclick = () => {
    const errBox = $("#qadaImportError");
    if (errBox) errBox.hidden = true;
    exportQadaLedgerJson();
    toast("تم تصدير نسخة احتياطية من سجل القضاء (JSON)");
    announceStatus("تم تصدير ملف النسخة الاحتياطية لسجل القضاء");
  };
}

let pendingQadaImportRaw = null;

function commitQadaImportRaw(rawText) {
  const errBox = $("#qadaImportError");
  const res = importQadaLedgerJson(rawText);
  if (!res.ok) {
    if (errBox) {
      errBox.textContent = res.error;
      errBox.hidden = false;
    }
    announceStatus(res.error);
    return false;
  }
  if (errBox) errBox.hidden = true;
  pendingQadaImportRaw = null;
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
      pendingQadaImportRaw = null;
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
      const validation = validateQadaLedgerImport(text);
      if (!validation.ok) {
        pendingQadaImportRaw = null;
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
        pendingQadaImportRaw = text;
        const incomingTotal = getQadaTotalCount(validation.ledger);
        const confirmText = $("#qadaImportConfirmText");
        if (confirmText) {
          const remForms = { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" };
          confirmText.textContent = `تحذير: سيؤدي الاستيراد إلى استبدال رصيدك الحالي (${formatArCount(currentTotal, remForms)}) بالرصيد الوارد (${formatArCount(incomingTotal, remForms)}). يمكنك التراجع لاحقاً من زر التراجع. هل تريد المتابعة؟`;
        }
        confirmBox.hidden = false;
        const cancelBtn = $("#qadaImportCancelBtn");
        if (cancelBtn) cancelBtn.focus();
        announceStatus("يرجى تأكيد استيراد سجل القضاء قبل استبدال الرصيد الحالي");
        return;
      }
      commitQadaImportRaw(text);
    } catch {
      pendingQadaImportRaw = null;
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
    pendingQadaImportRaw = null;
    hideAndMoveFocus($("#qadaImportConfirmBox"), $("#qadaImportBtn"));
  };
}

if ($("#qadaImportConfirmBtn")) {
  $("#qadaImportConfirmBtn").onclick = () => {
    if (!pendingQadaImportRaw) return;
    commitQadaImportRaw(pendingQadaImportRaw);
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
    const zeroState = $("#qadaZeroState");
    const isZero = Boolean(zeroState && !zeroState.hidden);
    const focusAfterReset = isZero
      ? ($("#qadaZeroUndoBtn") && !$("#qadaZeroUndoBtn").hidden ? $("#qadaZeroUndoBtn") : $("#qadaZeroCalcBtn"))
      : $("#trackerQadaResetAskBtn");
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
