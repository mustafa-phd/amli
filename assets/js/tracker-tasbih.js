// Lazy ES module: tracker-tasbih
// @stitch-module-header-start

import { ensureTasbihOverlay } from "./shared-shell.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_RECENT_LOG_MAX,
  QADA_DAILY_PACE_MIN,
  QADA_DAILY_PACE_MAX,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  DEFAULT_COLLECTION_ID,
  state,
  ic,
  announceStatus,
  hideAndMoveFocus,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  getTasbihStageInfo,
  saveTasbihState,
  vibrateTasbih,
  setTasbihHaptic,
  syncTasbihFabBadge
} from "./state.js";

ensureTasbihOverlay();

const dismissToast = (...args) => coreHooks.dismissToast(...args);
const toast = (...args) => coreHooks.toast(...args);
const closeHeaderPopovers = (...args) => coreHooks.closeHeaderPopovers(...args);
const addHijriDays = (...args) => coreHooks.addHijriDays(...args);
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
const recordWorshipDhikr = (...args) => coreHooks.recordWorshipDhikr(...args);
const getWorshipDayObligatoryCount = (...args) => coreHooks.getWorshipDayObligatoryCount(...args);
const computeWorshipStreaks = (...args) => coreHooks.computeWorshipStreaks(...args);
const resetWorshipHistory = (...args) => coreHooks.resetWorshipHistory(...args);
const fmtTime = (...args) => coreHooks.fmtTime(...args);
const buildWorshipStations = (...args) => coreHooks.buildWorshipStations(...args);
const getStationTotalSteps = (...args) => coreHooks.getStationTotalSteps(...args);
const normArSearch = (...args) => coreHooks.normArSearch(...args);
const matchesAllTokens = (...args) => coreHooks.matchesAllTokens(...args);
const renderDataPending = (...args) => coreHooks.renderDataPending(...args);
const createLibCard = (...args) => coreHooks.createLibCard(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const syncProgressViews = (...args) => coreHooks.syncProgressViews(...args);
const setBackgroundInert = (...args) => coreHooks.setBackgroundInert(...args);
const getDialogFocusables = (...args) => coreHooks.getDialogFocusables(...args);
const isAnyOverlayOpen = (...args) => coreHooks.isAnyOverlayOpen(...args);
const getRequiredDetailBuckets = (...args) => coreHooks.getRequiredDetailBuckets(...args);
const getCachedDetailBuckets = (...args) => coreHooks.getCachedDetailBuckets(...args);
const downloadOfflineLibraryPack = (...args) => coreHooks.downloadOfflineLibraryPack(...args);
const scheduleIdleChunkWarming = (...args) => coreHooks.scheduleIdleChunkWarming(...args);
const closeModal = (...args) => coreHooks.closeModal(...args);
const showModal = (...args) => coreHooks.showModal(...args);
const resetSharedModalState = (...args) => coreHooks.resetSharedModalState(...args);
const isItemInAnyCollection = (...args) => coreHooks.isItemInAnyCollection(...args);
const getItemCollectionIds = (...args) => coreHooks.getItemCollectionIds(...args);
const createCollection = (...args) => coreHooks.createCollection(...args);
const renameCollection = (...args) => coreHooks.renameCollection(...args);
const deleteCollection = (...args) => coreHooks.deleteCollection(...args);
const toggleItemInCollection = (...args) => coreHooks.toggleItemInCollection(...args);
const exportBackupToFile = (...args) => coreHooks.exportBackupToFile(...args);
const openBackupModal = (...args) => coreHooks.openBackupModal(...args);

// @stitch-module-header-end

// @stitch-chunk:11
function selectTasbihPreset(presetId, { forceReset = true } = {}) {
  if (!TASBIH_PRESETS[presetId]) return;
  const samePreset = state.tasbih.presetId === presetId;
  if (!samePreset || forceReset || state.tasbih.completed) {
    state.tasbih = {
      presetId,
      stage: 0,
      count: 0,
      completed: false,
      customTarget: state.tasbih.customTarget,
      haptic: state.tasbih.haptic !== false
    };
    saveTasbihState();
  }
  syncTasbihFabBadge();
  renderTasbihUI();
}

function setTasbihCustomTarget(rawVal) {
  const str = String(rawVal ?? "").trim();
  if (!str) {
    state.tasbih.customTarget = null;
    state.tasbih.completed = false;
  } else {
    const num = Number.parseInt(str, 10);
    if (Number.isInteger(num) && num > 0) {
      const clamped = Math.min(10000, num);
      state.tasbih.customTarget = clamped;
      state.tasbih.completed = state.tasbih.presetId === "custom" && state.tasbih.count >= clamped;
    }
  }
  saveTasbihState();
  renderTasbihUI();
}

function tapTasbih() {
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    return { event: "already_complete", ...info };
  }
  state.tasbih.count += 1;
  let event = "tap";

  if (info.target && state.tasbih.count >= info.target) {
    if (info.stageIndex < info.preset.stages.length - 1) {
      state.tasbih.stage = info.stageIndex + 1;
      state.tasbih.count = 0;
      event = "stage";
      vibrateTasbih("stage");
      const nextStage = info.preset.stages[state.tasbih.stage];
      announceStatus(`الانتقال إلى ${nextStage.label} (${nextStage.target} مرة)`);
    } else {
      state.tasbih.count = info.target;
      state.tasbih.completed = true;
      event = "complete";
      vibrateTasbih("complete");
      announceStatus(info.preset.completeMsg);
    }
  } else {
    vibrateTasbih("tap");
  }

  if (typeof recordWorshipDhikr === "function") {
    recordWorshipDhikr(1, event === "complete");
  }
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  if (typeof renderTrackerHistory === "function" && state.renderedTabs && state.renderedTabs.tracker) {
    renderTrackerHistory();
  }
  return { event, ...getTasbihStageInfo(state.tasbih) };
}

function undoTasbih() {
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    state.tasbih.completed = false;
    state.tasbih.count = Math.max(0, state.tasbih.count - 1);
  } else if (state.tasbih.count > 0) {
    state.tasbih.count -= 1;
  } else if (state.tasbih.stage > 0) {
    state.tasbih.stage -= 1;
    const prevTarget = info.preset.stages[state.tasbih.stage].target || 1;
    state.tasbih.count = Math.max(0, prevTarget - 1);
  } else {
    return;
  }
  if (typeof recordWorshipDhikr === "function") {
    recordWorshipDhikr(-1, false);
  }
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  if (typeof renderTrackerHistory === "function" && state.renderedTabs && state.renderedTabs.tracker) {
    renderTrackerHistory();
  }
}

function resetTasbih() {
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  announceStatus("تم تصفير عداد التسبيح");
}

function renderTasbihSurface(prefix) {
  const id = name => $(`#${prefix}${name}`);
  const presetList = id("PresetList");
  const stagesEl = id("Stages");
  const customRow = id("CustomRow");
  const customInput = id("CustomTargetInput");
  const completeBanner = id("CompleteBanner");
  const completeMsg = id("CompleteMsg");
  const dhikrLabel = id("DhikrLabel");
  const tapBtn = id("TapBtn");
  const countMain = id("CountMain");
  const countSub = id("CountSub");
  const tapHint = id("TapHint");
  const totalLine = id("TotalLine");
  const ringFill = id("RingFill");
  const undoBtn = id("UndoBtn");
  const hapticToggle = id("HapticToggle");
  const dailyTotalPill = id("DailyTotal");
  if (!presetList || !tapBtn) return;

  const info = getTasbihStageInfo(state.tasbih);
  const { preset, stageIndex, stage, target, totalTarget, totalCount } = info;

  presetList.innerHTML = TASBIH_PRESET_ORDER.map(pid => {
    const p = TASBIH_PRESETS[pid];
    const active = p.id === preset.id;
    const presetAria = buildAccessibleButtonLabel([p.name, p.shortTag], "اختيار صيغة التسبيح");
    return `<button type="button" class="tasbih-preset-btn sl" data-tasbih-preset="${p.id}" aria-pressed="${active}" aria-label="${presetAria}"><span>${p.name}</span> <span class="tasbih-preset-tag">${p.shortTag}</span></button>`;
  }).join("");
  $$(".tasbih-preset-btn", presetList).forEach(btn => {
    btn.onclick = () => selectTasbihPreset(btn.dataset.tasbihPreset, { forceReset: true });
  });

  if (preset.stages.length > 1) {
    stagesEl.hidden = false;
    stagesEl.innerHTML = preset.stages.map((s, idx) => {
      const isDone = state.tasbih.completed || idx < stageIndex;
      const isActive = !state.tasbih.completed && idx === stageIndex;
      const stageDoneCount = isDone ? s.target : (isActive ? state.tasbih.count : 0);
      return `<div class="tasbih-stage-pill${isDone ? " done" : (isActive ? " active" : "")}"><span>${s.label}</span><span class="tasbih-stage-num">${stageDoneCount}/${s.target}</span></div>`;
    }).join("");
  } else {
    stagesEl.hidden = true;
    stagesEl.innerHTML = "";
  }

  customRow.hidden = preset.id !== "custom";
  if (preset.id === "custom" && customInput && document.activeElement !== customInput) {
    customInput.value = state.tasbih.customTarget ? String(state.tasbih.customTarget) : "";
  }

  completeBanner.hidden = !state.tasbih.completed;
  if (completeMsg) completeMsg.textContent = preset.completeMsg;

  const countStr = String(state.tasbih.count);
  const subStr = target ? `من ${target}` : "عدّ حر";
  const hintStr = state.tasbih.completed ? "اكتمل الذكر" : "اضغط للتسبيح";
  dhikrLabel.textContent = stage.label;
  countMain.textContent = countStr;
  countSub.textContent = subStr;
  tapHint.textContent = hintStr;
  tapBtn.classList.toggle("is-complete", state.tasbih.completed);
  tapBtn.setAttribute("aria-label", buildAccessibleButtonLabel(
    [countStr, subStr, hintStr],
    state.tasbih.completed ? `اكتمل ${stage.label}` : `تسبيح ${stage.label}`
  ));

  if (preset.stages.length > 1 && totalTarget) {
    totalLine.hidden = false;
    totalLine.textContent = `المجموع الكلي: ${totalCount} / ${totalTarget}`;
  } else {
    totalLine.hidden = true;
    totalLine.textContent = "";
  }

  if (ringFill) {
    const circumference = 534.07;
    const ratio = target ? Math.min(1, state.tasbih.count / target) : 0;
    ringFill.setAttribute("stroke-dashoffset", String((circumference * (1 - ratio)).toFixed(2)));
  }

  if (undoBtn) {
    undoBtn.disabled = totalCount === 0 && !state.tasbih.completed;
  }

  if (hapticToggle) {
    hapticToggle.checked = state.tasbih.haptic !== false;
  }

  if (dailyTotalPill && typeof computeWorshipStreaks === "function") {
    const stats = computeWorshipStreaks(state.worshipHistory);
    dailyTotalPill.textContent = stats.todayTasbihSessions > 0
      ? `تسبيح اليوم: ${stats.todayDhikrTotal} (${stats.todayTasbihSessions} مكتمل)`
      : `تسبيح اليوم: ${stats.todayDhikrTotal}`;
  }
}

function renderTasbihUI() {
  renderTasbihSurface("tasbih");
  renderTasbihSurface("trackerTasbih");
}

// @stitch-chunk-end

// @stitch-chunk:18
let tasbihTriggerEl = null;
// @stitch-chunk-end

// @stitch-chunk:20
function openTasbihModal({ presetId = null, triggerEl = null } = {}) {
  closeHeaderPopovers();
  dismissToast();
  if (presetId && TASBIH_PRESETS[presetId]) {
    const shouldReset = state.tasbih.presetId !== presetId || state.tasbih.completed;
    selectTasbihPreset(presetId, { forceReset: shouldReset });
  } else {
    renderTasbihUI();
  }
  const root = $("#tasbihModalRoot");
  if (root.hidden) {
    tasbihTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : $("#tasbihFab"));
  }
  setBackgroundInert(true);
  const detailRoot = $("#modalRoot");
  if (detailRoot && !detailRoot.hidden) detailRoot.inert = true;
  root.hidden = false;
  const fab = $("#tasbihFab");
  if (fab) fab.setAttribute("aria-expanded", "true");
  const focusTarget = $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog");
  if (focusTarget) focusTarget.focus();
}

function closeTasbihModal() {
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  const fab = $("#tasbihFab");
  if (fab) fab.setAttribute("aria-expanded", "false");
  const detailRoot = $("#modalRoot");
  if (detailRoot) detailRoot.inert = false;
  if (!isAnyOverlayOpen()) {
    setBackgroundInert(false);
  }
  const target = tasbihTriggerEl;
  tasbihTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#tasbihFab")) $("#tasbihFab").onclick = () => openTasbihModal({ triggerEl: $("#tasbihFab") });
if ($("#tasbihDlgCloseBtn")) $("#tasbihDlgCloseBtn").onclick = closeTasbihModal;
if ($("#tasbihModalScrim")) $("#tasbihModalScrim").onclick = closeTasbihModal;
if ($("#tasbihTapBtn")) $("#tasbihTapBtn").onclick = () => tapTasbih();
if ($("#tasbihUndoBtn")) $("#tasbihUndoBtn").onclick = () => undoTasbih();
if ($("#tasbihResetBtn")) $("#tasbihResetBtn").onclick = () => resetTasbih();
if ($("#tasbihCustomTargetInput")) {
  $("#tasbihCustomTargetInput").oninput = e => setTasbihCustomTarget(e.target.value);
}

if ($("#trackerTasbihTapBtn")) $("#trackerTasbihTapBtn").onclick = () => tapTasbih();
if ($("#trackerTasbihUndoBtn")) $("#trackerTasbihUndoBtn").onclick = () => undoTasbih();
if ($("#trackerTasbihResetBtn")) $("#trackerTasbihResetBtn").onclick = () => resetTasbih();
if ($("#trackerTasbihCustomTargetInput")) {
  $("#trackerTasbihCustomTargetInput").oninput = e => setTasbihCustomTarget(e.target.value);
}
if ($("#trackerTasbihHapticToggle")) {
  $("#trackerTasbihHapticToggle").onchange = e => setTasbihHaptic(e.target.checked);
}

function openTasbihInTracker(presetId) {
  closeModal();
  if (presetId && TASBIH_PRESETS[presetId]) {
    const shouldReset = state.tasbih.presetId !== presetId || state.tasbih.completed;
    selectTasbihPreset(presetId, { forceReset: shouldReset });
  }
  if (!$("#tab-tracker")) {
    window.location.href = "tracker.html#trackerTasbihCard";
    return;
  }
  renderTasbihUI();
  const card = $("#trackerTasbihCard");
  if (card && typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  const tapBtn = $("#trackerTasbihTapBtn");
  if (tapBtn) tapBtn.focus();
}

// @stitch-chunk-end

// @stitch-chunk:28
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
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);
const QADA_MAX_RECONCILED_DATES = 120;
const QADA_GREGORIAN_MONTHS_AR = Object.freeze([
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
]);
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

function isPlainQadaObject(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function isSafeQadaInt(val) {
  return typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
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
    const n = src && typeof src[cat] === "number" && Number.isInteger(src[cat]) && src[cat] >= 0 ? src[cat] : 0;
    out[cat] = Math.min(QADA_MAX_COUNT, n);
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
  if (typeof isValidHijriDateKey === "function") return isValidHijriDateKey(key);
  return /^\d{4}-\d{2}-\d{2}$/.test(String(key || "")) && Number(String(key).slice(0, 4)) < 1900;
}

function sanitizeQadaLogEntry(entry) {
  if (!isPlainQadaObject(entry)) return null;
  const type = typeof entry.type === "string" ? entry.type : "step";
  const out = {
    type,
    at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
    prevCounts: cloneQadaMap(entry.prevCounts),
    prevBaselines: cloneQadaMap(entry.prevBaselines),
    prevDailyPace: (typeof entry.prevDailyPace === "number" && Number.isInteger(entry.prevDailyPace) && entry.prevDailyPace >= QADA_DAILY_PACE_MIN && entry.prevDailyPace <= QADA_DAILY_PACE_MAX)
      ? entry.prevDailyPace
      : 1
  };
  if (typeof entry.category === "string" && QADA_CATEGORY_SET.has(entry.category)) {
    out.category = entry.category;
  }
  if (typeof entry.delta === "number" && Number.isInteger(entry.delta)) {
    out.delta = entry.delta;
  }
  if (typeof entry.prayerDays === "number" && Number.isInteger(entry.prayerDays) && entry.prayerDays >= 0) {
    out.prayerDays = entry.prayerDays;
  }
  if (typeof entry.fastingDays === "number" && Number.isInteger(entry.fastingDays) && entry.fastingDays >= 0) {
    out.fastingDays = entry.fastingDays;
  }
  return out;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!isPlainQadaObject(raw)) return base;
  const srcCounts = isPlainQadaObject(raw.counts) ? raw.counts : raw;
  const srcBaselines = isPlainQadaObject(raw.baselines) ? raw.baselines : null;
  for (const id of QADA_CATEGORY_IDS) {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  }
  if (typeof raw.dailyPace === "number" && Number.isInteger(raw.dailyPace) && raw.dailyPace >= QADA_DAILY_PACE_MIN && raw.dailyPace <= QADA_DAILY_PACE_MAX) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    base.recentLog = raw.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }
  base.autoAccrualEnabled = raw.autoAccrualEnabled === true;
  base.lastReconciledDate = isQadaValidHijriKey(raw.lastReconciledDate) ? String(raw.lastReconciledDate) : "";
  const recSet = new Set();
  if (Array.isArray(raw.reconciledDates)) {
    raw.reconciledDates.forEach(k => {
      if (isQadaValidHijriKey(k)) recSet.add(String(k));
    });
  }
  if (base.lastReconciledDate) recSet.add(base.lastReconciledDate);
  base.reconciledDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  if (base.reconciledDates.length && (!base.lastReconciledDate || base.reconciledDates[base.reconciledDates.length - 1] > base.lastReconciledDate)) {
    base.lastReconciledDate = base.reconciledDates[base.reconciledDates.length - 1];
  }
  return base;
}

function ensureQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  return state.qadaLedger;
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

function computeQadaDurationDays(years = 0, months = 0, days = 0) {
  return years * 365 + months * 30 + days;
}

function applyQadaAmounts(ledger, { prayerDays = 0, fastingDays = 0, mode = "add" } = {}) {
  if (prayerDays > 0) {
    for (const id of OBLIGATORY_PRAYER_IDS) {
      if (mode === "set") {
        ledger.counts[id] = prayerDays;
        ledger.baselines[id] = prayerDays;
      } else {
        const nextVal = clampQadaInt((ledger.counts[id] || 0) + prayerDays);
        ledger.counts[id] = nextVal;
        if (ledger.baselines && nextVal > (ledger.baselines[id] || 0)) {
          ledger.baselines[id] = nextVal;
        }
      }
    }
  }
  if (fastingDays > 0) {
    if (mode === "set") {
      ledger.counts.fasting = fastingDays;
      ledger.baselines.fasting = fastingDays;
    } else {
      const nextFast = clampQadaInt((ledger.counts.fasting || 0) + fastingDays);
      ledger.counts.fasting = nextFast;
      if (ledger.baselines && nextFast > (ledger.baselines.fasting || 0)) {
        ledger.baselines.fasting = nextFast;
      }
    }
  }
}

function adjustQadaCategory(category, delta, now = new Date()) {
  if (!QADA_CATEGORY_SET.has(category)) return false;
  if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0) return false;
  const ledger = ensureQadaLedger();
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
  const ledger = ensureQadaLedger();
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
  fastingDays: 100000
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

  if (!yRes.ok || !mRes.ok || !dRes.ok || !fRes.ok) {
    return {
      ok: false,
      error: "يرجى إدخال أعداد صحيحة غير سالبة ضمن الحدود المسموحة (السنوات 0–100، الأشهر 0–1200، الأيام 0–36500، الصيام 0–100000).",
      mode,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: fRes.value
    };
  }

  const prayerDays = computeQadaDurationDays(yRes.value, mRes.value, dRes.value);
  const fastingDays = fRes.value;
  if (prayerDays === 0 && fastingDays === 0) {
    return {
      ok: false,
      error: "يرجى إدخال مدة واحدة على الأقل (سنوات أو أشهر أو أيام أو صيام) لحساب القضاء.",
      mode,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays: 0,
      totalPrayers: 0,
      fastingDays: 0
    };
  }
  if (prayerDays > QADA_MAX_COUNT || fastingDays > QADA_MAX_COUNT) {
    return {
      ok: false,
      error: "القيمة المدخلة تتجاوز الحد المسموح به.",
      mode,
      years: yRes.value,
      months: mRes.value,
      days: dRes.value,
      prayerDays,
      totalPrayers: prayerDays * OBLIGATORY_PRAYER_IDS.length,
      fastingDays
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
    fastingDays
  };
}

function applyQadaDurationCalculation(input = {}, now = new Date()) {
  const calc = computeQadaDurationCalculation(input);
  if (!calc.ok) return { ok: false, error: calc.error, calc };

  const ledger = ensureQadaLedger();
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
    fastingDays: calc.fastingDays
  }, now);

  applyQadaAmounts(ledger, {
    prayerDays: calc.prayerDays,
    fastingDays: calc.fastingDays,
    mode: calc.mode
  });
  ledger.dailyPace = nextPace;
  saveQadaLedger();
  return { ok: true, calc, ledger: state.qadaLedger };
}

function resetQadaLedger(now = new Date()) {
  const current = ensureQadaLedger();
  const total = getQadaTotalCount(current);
  if (total > 0) {
    recordQadaUndoSnapshot(current, { type: "reset" }, now);
  }
  for (const id of QADA_CATEGORY_IDS) {
    current.counts[id] = 0;
  }
  saveQadaLedger();
  return { changed: total > 0, ledger: state.qadaLedger };
}

function setQadaAutoAccrualEnabled(enabled) {
  const current = ensureQadaLedger();
  current.autoAccrualEnabled = Boolean(enabled);
  saveQadaLedger();
  return state.qadaLedger.autoAccrualEnabled;
}

function getPendingQadaAccrual(history = state.worshipHistory, ledger = state.qadaLedger, now) {
  const normLedger = normalizeQadaLedger(ledger);
  if (!normLedger.autoAccrualEnabled) {
    return { items: [], totalMissed: 0, dateKeys: [], yesterdayKey: "" };
  }
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  if (!todayHijri || typeof addHijriDays !== "function" || typeof getHijriDateKey !== "function") {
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
  const current = ensureQadaLedger();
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
  return `العدد المقترح: ${pending.totalMissed} صلاة — ${parts.join(" • ")}`;
}

function formatQadaCalcSummary({ prayerDays = 0, totalPrayers = 0, fastingDays = 0, mode = "add" } = {}) {
  const verb = mode === "set" ? "تعيين" : "إضافة";
  const parts = [];
  if (prayerDays > 0) {
    parts.push(`${verb} ${prayerDays} لكل صلاة يومية (${totalPrayers} صلاة إجمالاً)`);
  }
  if (fastingDays > 0) {
    parts.push(`${verb} ${fastingDays} يوم صيام`);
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
  if (typeof renderTrackerQada === "function") renderTrackerQada();
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const logBtn = $("#qadaLogDayBtn");
  const focusTarget =
    (logBtn && !logBtn.disabled ? logBtn : null) ||
    $("#qadaLedgerCategoryList [data-qada-action=\"inc\"]") ||
    $("#qadaCalculatorDetails summary") ||
    card;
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
    if (typeof renderTrackerQada === "function") renderTrackerQada();
    const msg = enabled ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت" : "تم إيقاف الترحيل التلقائي للفوائت";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualConfirmBtn")) {
  $("#qadaAccrualConfirmBtn").onclick = () => {
    const res = reconcilePendingQadaAccrual("confirm", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaAutoAccrualToggle") || $("#qadaLogDayBtn"));
    if (typeof renderTrackerQada === "function") renderTrackerQada();
    const msg = res.applied > 0 ? `تمت إضافة ${res.applied} صلاة فائتة إلى سجل القضاء` : "تمت تسوية الأيام السابقة";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualDismissBtn")) {
  $("#qadaAccrualDismissBtn").onclick = () => {
    reconcilePendingQadaAccrual("dismiss", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#qadaAutoAccrualToggle") || $("#qadaLogDayBtn"));
    if (typeof renderTrackerQada === "function") renderTrackerQada();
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
      renderTrackerChecklist();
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
      renderTrackerChecklist();
      announceStatus("تم مسح بحث أعمال مفاتيح الجنان");
    };
  }
  const moreBtn = $("#trackerMafatihMoreBtn");
  if (moreBtn) {
    moreBtn.onclick = () => {
      state.trackerMafatihLimit = (Number(state.trackerMafatihLimit) || TRACKER_MAFATIH_PAGE_SIZE) + TRACKER_MAFATIH_PAGE_SIZE;
      renderTrackerChecklist();
    };
  }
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
  if (summaryEl) {
    summaryEl.textContent = `أعمال مفاتيح الجنان (${mafDone}/${mafatihDeeds.length})`;
  }

  const rawQuery = typeof state.trackerMafatihQuery === "string" ? state.trackerMafatihQuery : "";
  if (searchInput && document.activeElement !== searchInput && searchInput.value !== rawQuery) {
    searchInput.value = rawQuery;
  }
  if (clearBtn) {
    clearBtn.hidden = !rawQuery.trim();
  }

  if (!listEl) return;

  const normQuery = typeof normArSearch === "function" ? normArSearch(rawQuery) : rawQuery.trim().toLowerCase();
  const tokens = normQuery ? normQuery.split(" ").filter(Boolean) : [];
  const filtered = tokens.length
    ? mafatihDeeds.filter(st => {
        const hay = typeof normArSearch === "function"
          ? normArSearch(`${st.name || ""} ${st.kind || ""}`)
          : `${st.name || ""} ${st.kind || ""}`.toLowerCase();
        return matchesAllTokens(hay, tokens);
      })
    : mafatihDeeds;

  const limit = Math.max(TRACKER_MAFATIH_PAGE_SIZE, Number(state.trackerMafatihLimit) || TRACKER_MAFATIH_PAGE_SIZE);
  const shown = filtered.slice(0, limit);

  listEl.innerHTML = "";
  if (shown.length === 0) {
    const empty = document.createElement("p");
    empty.className = "tracker-mafatih-empty";
    empty.textContent = tokens.length ? "لا توجد أعمال مطابقة للبحث." : "لا توجد أعمال متاحة حالياً.";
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
        syncProgressViews(hijriKey);
        const msg = res.done ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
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

function renderTrackerChecklist(now = new Date()) {
  const obGrid = $("#trackerObligatoryGrid");
  const nafList = $("#trackerNawafilList");
  const obBadge = $("#trackerTodayObligatoryBadge");
  const nafSummary = $("#trackerNawafilSummaryLabel");
  if (!obGrid) return;

  const hijriKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const stations = state.stations.length ? state.stations : buildWorshipStations(now);
  const stationMap = new Map(stations.map(s => [s.id, s]));

  let obDone = 0;
  obGrid.innerHTML = "";
  OBLIGATORY_PRAYER_IDS.forEach(pid => {
    const st = stationMap.get(pid);
    const totalSteps = st ? getStationTotalSteps(st) : 0;
    const prog = getItemProgress(hijriKey, pid);
    if (prog.done) obDone++;
    const shortLabel = OBLIGATORY_SHORT_LABELS[pid] || (st ? st.name : pid);
    const timeStr = st ? fmtTime(st.time) : "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tracker-prayer-btn sl";
    btn.dataset.stationId = pid;
    btn.setAttribute("aria-pressed", String(prog.done));
    btn.setAttribute(
      "aria-label",
      buildAccessibleButtonLabel([shortLabel, timeStr], prog.done ? "إلغاء الإكمال" : "تحديد كمكتمل")
    );
    btn.innerHTML = `
      <span class="tracker-prayer-icon">${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20")}</span>
      <span class="tracker-prayer-name">${shortLabel}</span>
      <span class="tracker-prayer-time">${timeStr}</span>
    `;
    btn.onclick = () => {
      const res = toggleItemCompleteAll(hijriKey, pid, totalSteps);
      syncProgressViews(hijriKey);
      const label = st ? st.name : OBLIGATORY_SHORT_LABELS[pid];
      const msg = res.done ? `تم إتمام «${label}»` : `تم إلغاء إتمام «${label}»`;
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
        syncProgressViews(hijriKey);
        const msg = res.done ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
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
  const mafatihDeeds = stations.filter(st => {
    if (st.isCore || obligatorySet.has(st.id) || seenMafatihIds.has(st.id)) return false;
    seenMafatihIds.add(st.id);
    return true;
  });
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

  const todayHijri = resolveHijriDate(now) || state.hijri;
  const todayKey = getHijriDateKey(todayHijri);
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
    const h = addHijriDays(todayHijri, -i);
    const key = getHijriDateKey(h);
    const gregDate = typeof hijriToGregorian === "function"
      ? hijriToGregorian(h.year, h.month, h.day, refNow)
      : new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() - i);
    const count = getWorshipDayObligatoryCount(state.worshipHistory, key);
    const isComplete = count >= 5;
    const isPartial = count > 0 && count < 5;
    const isToday = key === todayKey;
    const dowLabel = isToday ? "اليوم" : (ARABIC_SHORT_DOW[gregDate.getDay()] || "");
    const dayNum = `${h.day}/${h.month}`;
    const dotsHtml = OBLIGATORY_PRAYER_IDS.map(pid => {
      const on = Boolean(state.worshipHistory[key]?.stations?.[pid]?.done);
      return `<span class="history-dot${on ? " on" : ""}"></span>`;
    }).join("");
    cells.push(`
      <div class="history-cell${isToday ? " is-today" : ""}${isComplete ? " is-complete" : (isPartial ? " is-partial" : "")}" data-date-key="${key}" aria-label="${key}: ${count} من 5 فرائض">
        <span class="history-day-lbl">${dowLabel}</span>
        <span class="history-date-num">${dayNum}</span>
        <span class="history-dots" aria-hidden="true">${dotsHtml}</span>
        <span class="history-count-lbl">${count}/5</span>
      </div>
    `);
  }
  grid.innerHTML = cells.join("");
}

function renderTrackerTab() {
  const now = new Date();
  renderTrackerChecklist(now);
  renderTrackerHistory(now);
  if (typeof renderTrackerQada === "function") renderTrackerQada(now);
  renderTasbihUI();
}

if ($("#trackerHistoryRangeBtn")) {
  $("#trackerHistoryRangeBtn").onclick = () => {
    state.historyRangeDays = state.historyRangeDays === 30 ? 7 : 30;
    renderTrackerHistory();
    announceStatus(state.historyRangeDays === 30 ? "تم توسيع السجل إلى 30 يوماً" : "تم تقليص السجل إلى 7 أيام");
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
        if (typeof toast === "function") {
          toast("تعذر تصدير النسخة الاحتياطية");
        }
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

function formatArabicGregorianDate(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "—";
  const monthName = QADA_GREGORIAN_MONTHS_AR[dateObj.getMonth()] || "";
  return `${dateObj.getDate()} ${monthName} ${dateObj.getFullYear()}`;
}

function computeQadaProjection(ledgerInput, now = new Date()) {
  const ledger = normalizeQadaLedger(ledgerInput || ensureQadaLedger());
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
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
  const projectedDate = daysNeeded > 0
    ? new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() + daysNeeded)
    : null;
  let projectedDateLabel = "—";
  if (projectedDate) {
    projectedDateLabel = formatArabicGregorianDate(projectedDate);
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
  const ledger = ensureQadaLedger();
  ledger.dailyPace = num;
  saveQadaLedger();
  return true;
}

function undoQadaAction() {
  const ledger = ensureQadaLedger();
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
    return { ok: false, error: `تنسيق حقل ${fieldLabelAr} غير صالح في ملف النسخة الاحتياطية.` };
  }
  const keys = Object.keys(mapObj);
  for (const k of keys) {
    if (!QADA_CATEGORY_SET.has(k)) {
      return { ok: false, error: `يحتوي ملف النسخة الاحتياطية على فئة غير معروفة (${k}) في ${fieldLabelAr}.` };
    }
  }
  for (const cat of QADA_CATEGORY_IDS) {
    if (!Object.prototype.hasOwnProperty.call(mapObj, cat)) {
      return { ok: false, error: `ينقص ملف النسخة الاحتياطية فئة مطلوبة (${cat}) في ${fieldLabelAr}.` };
    }
    if (!isSafeQadaInt(mapObj[cat])) {
      return { ok: false, error: `يجب أن تكون جميع القيم في ${fieldLabelAr} أعداداً صحيحة غير سالبة.` };
    }
  }
  return { ok: true, map: cloneQadaMap(mapObj) };
}

function validateQadaLedgerImport(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return { ok: false, error: "تعذر قراءة ملف JSON؛ تأكد من سلامة بنية الملف." };
    }
  }
  if (!isPlainQadaObject(parsed)) {
    return { ok: false, error: "بنية ملف النسخة الاحتياطية غير صالحة؛ يجب أن يكون كائن JSON." };
  }
  for (const key of Object.keys(parsed)) {
    if (!QADA_ALLOWED_BACKUP_KEYS.has(key)) {
      return { ok: false, error: `يحتوي الملف على حقل غير مدعوم (${key}).` };
    }
  }
  if (parsed.version !== undefined && parsed.version !== 1) {
    return { ok: false, error: "إصدار ملف النسخة الاحتياطية غير مدعوم." };
  }
  if (parsed.exportedAt !== undefined && typeof parsed.exportedAt !== "string") {
    return { ok: false, error: "حقل تاريخ التصدير غير صالح في الملف." };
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
      return { ok: false, error: "حقل السجل الأخير (recentLog) يجب أن يكون مصفوفة صالحة." };
    }
    for (const item of parsed.recentLog) {
      if (!isPlainQadaObject(item)) {
        return { ok: false, error: "يحتوي السجل الأخير على عناصر غير صالحة." };
      }
    }
    recentLog = parsed.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }

  let autoAccrualEnabled = false;
  if (parsed.autoAccrualEnabled !== undefined) {
    if (typeof parsed.autoAccrualEnabled !== "boolean") {
      return { ok: false, error: "حقل الترحيل التلقائي (autoAccrualEnabled) غير صالح في الملف." };
    }
    autoAccrualEnabled = parsed.autoAccrualEnabled;
  }

  let lastReconciledDate = "";
  if (parsed.lastReconciledDate !== undefined) {
    if (typeof parsed.lastReconciledDate !== "string" || (parsed.lastReconciledDate !== "" && !isQadaValidHijriKey(parsed.lastReconciledDate))) {
      return { ok: false, error: "حقل آخر تاريخ تسوية (lastReconciledDate) غير صالح في الملف." };
    }
    lastReconciledDate = parsed.lastReconciledDate;
  }

  let reconciledDates = [];
  if (parsed.reconciledDates !== undefined) {
    if (!Array.isArray(parsed.reconciledDates)) {
      return { ok: false, error: "حقل التواريخ المسوّاة (reconciledDates) يجب أن يكون مصفوفة صالحة." };
    }
    for (const key of parsed.reconciledDates) {
      if (typeof key !== "string" || !isQadaValidHijriKey(key)) {
        return { ok: false, error: "يحتوي حقل التواريخ المسوّاة (reconciledDates) على تاريخ غير صالح." };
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

function importQadaLedgerJson(rawInput) {
  const result = validateQadaLedgerImport(rawInput);
  if (!result.ok) return result;
  state.qadaLedger = result.ledger;
  saveQadaLedger();
  return { ok: true, ledger: state.qadaLedger };
}

function exportQadaLedgerJson(now = new Date()) {
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  const json = serializeQadaLedgerBackup(ensureQadaLedger(), refNow);
  const pad = n => String(n).padStart(2, "0");
  const stamp = `${refNow.getFullYear()}-${pad(refNow.getMonth() + 1)}-${pad(refNow.getDate())}`;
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
    const allZero = calc.prayerDays === 0 && calc.fastingDays === 0 &&
      parseQadaCalcField(raw.years, QADA_CALC_LIMITS.years).ok &&
      parseQadaCalcField(raw.months, QADA_CALC_LIMITS.months).ok &&
      parseQadaCalcField(raw.days, QADA_CALC_LIMITS.days).ok &&
      parseQadaCalcField(raw.fastingDays, QADA_CALC_LIMITS.fastingDays).ok;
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
    const finish = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() + daysNeeded);
    extra = ` — الإتمام المتوقع: ${formatArabicGregorianDate(finish)} خلال ${daysNeeded} يوماً بوتيرة ${pace}/يوم`;
  }
  if (calc.mode === "set" && getQadaTotalCount(ledger) > 0) {
    extra += " (سيُطلب تأكيد قبل استبدال الرصيد الحالي).";
  } else {
    extra += ".";
  }
  previewEl.textContent = `المعاينة (${modeLabel}): ${summary}${extra}`;
}

function renderTrackerQada(now = new Date()) {
  const card = $("#trackerQadaCard");
  if (!card) return;
  const ledger = ensureQadaLedger();
  const proj = computeQadaProjection(ledger, now);

  const pill = $("#qadaSummaryPill");
  if (pill) {
    pill.textContent = proj.totalRemaining > 0 ? `${proj.totalRemaining} متبقٍ` : (proj.totalBaseline > 0 ? "مكتمل 100%" : "0 متبقٍ");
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
      ? `بعد ${proj.daysNeeded} يوماً (وتيرة ${proj.dailyPace}/يوم)`
      : (proj.totalBaseline > 0 && proj.totalRemaining === 0 ? "أتممت جميع الفوائت المسجلة" : `وتيرة ${proj.dailyPace} يوم قضاء/يوم`);
  }

  const accrualToggle = $("#qadaAutoAccrualToggle");
  if (accrualToggle) {
    accrualToggle.checked = Boolean(ledger.autoAccrualEnabled);
  }
  const banner = $("#qadaAccrualBanner");
  const summaryEl = $("#qadaAccrualSummary");
  if (banner) {
    const pending = getPendingQadaAccrual(state.worshipHistory, ledger, now);
    if (pending.items.length > 0) {
      if (summaryEl) summaryEl.textContent = formatQadaPendingSummary(pending);
      banner.hidden = false;
    } else {
      if (summaryEl) summaryEl.textContent = "";
      banner.hidden = true;
    }
  }

  const logDayBtn = $("#qadaLogDayBtn");
  if (logDayBtn) {
    logDayBtn.disabled = proj.maxObligatoryRemaining <= 0;
  }
  const undoBtn = $("#qadaUndoBtn");
  if (undoBtn) {
    undoBtn.disabled = !Array.isArray(ledger.recentLog) || ledger.recentLog.length === 0;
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
              <span class="qada-count-val" aria-live="polite">${rem}</span>
              <button type="button" class="qada-step-btn is-inc sl" data-qada-action="inc" data-qada-cat="${cat.id}" aria-label="${incAria}">+1</button>
            </div>
          </div>
          <div class="qada-progress-wrap" aria-label="نسبة إنجاز ${cat.plannerLabel}: ${prog.percent}%">
            <div class="qada-progress-track" role="progressbar" aria-valuenow="${prog.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="تقدم ${cat.plannerLabel}">
              <div class="qada-progress-fill" style="width:${prog.percent}%"></div>
            </div>
            <span class="qada-progress-pct">${prog.percent}%</span>
          </div>
        </div>
      `;
    }).join("");
  }

  syncQadaCalcModeUI();
  renderQadaCalculatorPreview(now);
}

if ($("#qadaLedgerCategoryList")) {
  $("#qadaLedgerCategoryList").addEventListener("click", e => {
    const btn = e.target.closest("[data-qada-action][data-qada-cat]");
    if (!btn) return;
    const cat = btn.getAttribute("data-qada-cat");
    const action = btn.getAttribute("data-qada-action");
    const delta = action === "dec" ? -1 : 1;
    if (adjustQadaCategory(cat, delta)) {
      renderTrackerQada();
      const label = QADA_CATEGORY_BY_ID[cat]?.plannerLabel || "";
      announceStatus(delta < 0 ? `تم تسجيل قضاء ${label}` : `تمت إضافة 1 إلى ${label}`);
    }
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
      announceStatus(`تم ضبط وتيرة السداد اليومية على ${pace} يوم قضاء في اليوم`);
    }
  });
}

function resetQadaCalcInputs() {
  ["#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays", "#qadaCalcFastingDays"].forEach(sel => {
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

for (const inputId of ["#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays", "#qadaCalcFastingDays"]) {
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
        txt.textContent = `تحذير: سيؤدي الاستبدال إلى الكتابة فوق الرصيد الحالي (${getQadaTotalCount(ledger)} متبقٍ) و${formatQadaCalcSummary(calc)}. هل تريد المتابعة؟`;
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

if ($("#qadaImportBtn") && $("#qadaImportInput")) {
  $("#qadaImportBtn").onclick = () => {
    const errBox = $("#qadaImportError");
    if (errBox) errBox.hidden = true;
    $("#qadaImportInput").value = "";
    $("#qadaImportInput").click();
  };
  $("#qadaImportInput").addEventListener("change", async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const errBox = $("#qadaImportError");
    try {
      const text = typeof file.text === "function"
        ? await file.text()
        : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("read_error"));
            reader.readAsText(file);
          });
      const res = importQadaLedgerJson(text);
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.error;
          errBox.hidden = false;
        }
        announceStatus(res.error);
        return;
      }
      if (errBox) errBox.hidden = true;
      renderTrackerQada();
      toast("تم استيراد سجل القضاء بنجاح");
      announceStatus("تم استعادة سجل القضاء من النسخة الاحتياطية بنجاح");
    } catch {
      const msg = "تعذر قراءة الملف المختار؛ يرجى اختيار ملف JSON صالح.";
      if (errBox) {
        errBox.textContent = msg;
        errBox.hidden = false;
      }
      announceStatus(msg);
    }
  });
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
    hideAndMoveFocus($("#trackerQadaResetConfirmBox"), $("#trackerQadaResetAskBtn"));
    renderTrackerQada();
    toast("تم تصفير سجل القضاء");
    announceStatus("تم تصفير سجل قضاء الصلوات والصيام");
  };
}
/* My Library Tab (#tab-library) */
function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || !Array.isArray(state.data)) return null;
  return state.data.find(it => it && Number(it.id) === num) || null;
}

function renderOfflineLibraryCard() {
  const card = $("#offlineLibraryCard");
  if (!card) return;
  const btn = $("#offlinePackDownloadBtn");
  const btnLabel = $("#offlinePackBtnLabel");
  const badge = $("#offlinePackReadyBadge");
  const statusEl = $("#offlinePackStatusText");
  const progWrap = $("#offlinePackProgressWrap");
  const progBar = $("#offlinePackProgressBar");

  const pack = state.offlinePack;
  const buckets = getRequiredDetailBuckets();
  const total = buckets.length || pack.totalBuckets || 15;
  const cachedCount = Math.min(total, pack.cachedBuckets ? pack.cachedBuckets.size : 0);
  const pct = total > 0 ? Math.round((cachedCount / total) * 100) : 0;
  const isReady = state.dataLoaded && total > 0 && cachedCount >= total;

  if (progWrap) {
    progWrap.setAttribute("aria-valuemax", String(total));
    progWrap.setAttribute("aria-valuenow", String(cachedCount));
  }
  if (progBar) {
    progBar.style.width = `${pct}%`;
  }
  if (badge) {
    badge.hidden = !isReady;
  }
  if (btn) {
    btn.hidden = isReady;
    btn.disabled = !state.dataLoaded || pack.downloading;
  }
  if (btnLabel) {
    if (pack.downloading) {
      btnLabel.textContent = `جارٍ التحميل (${cachedCount}/${total})...`;
    } else if (pack.error && cachedCount > 0) {
      btnLabel.textContent = `استئناف التحميل (${cachedCount}/${total})`;
    } else {
      btnLabel.textContent = "تحميل المكتبة (~1.3 م.ب)";
    }
  }
  if (statusEl) {
    if (!state.dataLoaded) {
      statusEl.textContent = "جارٍ تحضير قائمة الأعمال...";
    } else if (isReady) {
      const totalItems = Array.isArray(state.data) ? state.data.length : 696;
      statusEl.textContent = `تم حفظ جميع الحزم (${cachedCount} من ${total} • ${totalItems} عملاً) للقراءة دون إنترنت.`;
    } else if (pack.downloading) {
      statusEl.textContent = `جارٍ تنزيل حزم القراءة دون إنترنت: ${cachedCount} من ${total} حزمة (~1.3 م.ب)...`;
    } else if (pack.error) {
      statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${total} حزمة. أعد المحاولة للاستئناف عند توفر الاتصال.`;
    } else {
      statusEl.textContent = `تم حفظ ${cachedCount} من ${total} حزمة (~1.3 م.ب) لقراءة جميع الأعمال دون إنترنت.`;
    }
  }
}

async function refreshOfflinePackStatus() {
  if (!state.dataLoaded) {
    renderOfflineLibraryCard();
    return;
  }
  const buckets = getRequiredDetailBuckets();
  const cachedSet = await getCachedDetailBuckets(buckets);
  state.offlinePack.totalBuckets = buckets.length;
  state.offlinePack.cachedBuckets = new Set(cachedSet);
  state.offlinePack.probed = true;
  renderOfflineLibraryCard();
}

function openCreateCollectionModal(triggerEl = null) {
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = "إنشاء مجموعة جديدة";
  dlgBody.innerHTML = `
    <form class="lib-col-dlg-form" id="libCreateColForm" novalidate>
      <label class="lib-col-dlg-label" for="libColNameInput">اسم المجموعة</label>
      <input class="col-new-input" id="libColNameInput" type="text" maxlength="40" autocomplete="off" placeholder="مثال: أدعية ليلة الجمعة" required>
      <p class="lib-col-dlg-hint">الحد الأقصى 40 حرفاً.</p>
      <div class="lib-col-dlg-error" id="libColFormError" role="alert" hidden></div>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="submit" class="btn sl" id="libColSubmitBtn">${ic("add", "s16")}<span>إنشاء</span></button>
      </div>
    </form>
  `;
  const form = $("#libCreateColForm");
  const input = $("#libColNameInput");
  const errBox = $("#libColFormError");
  const cancelBtn = $("#libColCancelBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (input) {
    input.oninput = () => {
      if (errBox && !errBox.hidden) {
        errBox.hidden = true;
        errBox.textContent = "";
      }
    };
  }
  if (form) {
    form.onsubmit = e => {
      e.preventDefault();
      const res = createCollection(input ? input.value : "");
      if (!res.ok) {
        const errMsg = res.reason === "duplicate"
          ? "يوجد مجموعة بهذا الاسم بالفعل"
          : "أدخل اسماً للمجموعة";
        if (errBox) {
          errBox.textContent = errMsg;
          errBox.hidden = false;
        }
        announceStatus(errMsg);
        if (input) input.focus();
        return;
      }
      state.activeLibraryCollectionId = res.collection.id;
      closeModal();
      renderLibraryTab();
      const okMsg = `تم إنشاء مجموعة «${res.collection.name}»`;
      toast(okMsg);
      announceStatus(okMsg);
    };
  }
  showModal(triggerEl);
  if (input) input.focus();
}

function openRenameCollectionModal(col, triggerEl = null) {
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = "إعادة تسمية المجموعة";
  dlgBody.innerHTML = `
    <form class="lib-col-dlg-form" id="libRenameColForm" novalidate>
      <label class="lib-col-dlg-label" for="libColNameInput">الاسم الجديد للمجموعة</label>
      <input class="col-new-input" id="libColNameInput" type="text" maxlength="40" autocomplete="off" value="${escapeHtml(col.name)}" required>
      <p class="lib-col-dlg-hint">الحد الأقصى 40 حرفاً.</p>
      <div class="lib-col-dlg-error" id="libColFormError" role="alert" hidden></div>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="submit" class="btn sl" id="libColSubmitBtn">${ic("check", "s16")}<span>حفظ الاسم</span></button>
      </div>
    </form>
  `;
  const form = $("#libRenameColForm");
  const input = $("#libColNameInput");
  const errBox = $("#libColFormError");
  const cancelBtn = $("#libColCancelBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (input) {
    input.oninput = () => {
      if (errBox && !errBox.hidden) {
        errBox.hidden = true;
        errBox.textContent = "";
      }
    };
  }
  if (form) {
    form.onsubmit = e => {
      e.preventDefault();
      const res = renameCollection(col.id, input ? input.value : "");
      if (!res.ok) {
        const errMsg = res.reason === "duplicate"
          ? "يوجد مجموعة بهذا الاسم بالفعل"
          : "أدخل اسماً للمجموعة";
        if (errBox) {
          errBox.textContent = errMsg;
          errBox.hidden = false;
        }
        announceStatus(errMsg);
        if (input) input.focus();
        return;
      }
      closeModal();
      renderLibraryTab();
      const okMsg = `تمت إعادة تسمية المجموعة إلى «${res.collection.name}»`;
      toast(okMsg);
      announceStatus(okMsg);
    };
  }
  showModal(triggerEl);
  if (input) {
    input.focus();
    input.select();
  }
}

function openDeleteCollectionModal(col, triggerEl = null) {
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = "حذف المجموعة";
  dlgBody.innerHTML = `
    <div class="lib-col-dlg-form">
      <p class="lib-col-dlg-confirm">هل تريد حذف مجموعة «<strong>${escapeHtml(col.name)}</strong>»؟</p>
      <p class="lib-col-dlg-hint">سيتم حذف هذه المجموعة فقط، وتبقى الأعمال المحفوظة في المفضلة أو في المجموعات الأخرى دون تغيير.</p>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-danger sl" id="libColDeleteConfirmBtn">${ic("delete", "s16")}<span>حذف المجموعة</span></button>
      </div>
    </div>
  `;
  const cancelBtn = $("#libColCancelBtn");
  const confirmBtn = $("#libColDeleteConfirmBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (confirmBtn) {
    confirmBtn.onclick = () => {
      const colName = col.name;
      const res = deleteCollection(col.id);
      closeModal();
      if (res.ok) {
        renderLibraryTab();
        const okMsg = `تم حذف مجموعة «${colName}»`;
        toast(okMsg);
        announceStatus(okMsg);
      }
    };
  }
  showModal(triggerEl);
}

function removeLibraryItemWithUndo(it, selectedCol) {
  if (!it) return;
  const itemId = Number(it.id);
  if (selectedCol) {
    const colId = selectedCol.id;
    const colName = selectedCol.name;
    const res = toggleItemInCollection(colId, itemId);
    if (!res.ok) return;
    const msg = `تمت إزالة «${it.title}» من «${colName}»`;
    announceStatus(msg);
    toast(msg, {
      variant: "info",
      actionLabel: "تراجع",
      onAction: () => {
        const targetCol = (state.collections || []).find(c => c.id === colId);
        if (targetCol && !targetCol.items.includes(itemId)) {
          toggleItemInCollection(colId, itemId);
          const restoredMsg = `تمت استعادة «${it.title}» إلى «${targetCol.name}»`;
          toast(restoredMsg);
          announceStatus(restoredMsg);
        }
      }
    });
    return;
  }

  const prevColIds = getItemCollectionIds(itemId);
  if (!prevColIds.length) return;
  prevColIds.forEach(cid => {
    const targetCol = (state.collections || []).find(c => c.id === cid);
    if (targetCol && targetCol.items.includes(itemId)) {
      toggleItemInCollection(cid, itemId);
    }
  });
  const msg = `تمت إزالة «${it.title}» من المحفوظات`;
  announceStatus(msg);
  toast(msg, {
    variant: "info",
    actionLabel: "تراجع",
    onAction: () => {
      let restored = false;
      prevColIds.forEach(cid => {
        const targetCol = (state.collections || []).find(c => c.id === cid);
        if (targetCol && !targetCol.items.includes(itemId)) {
          toggleItemInCollection(cid, itemId);
          restored = true;
        }
      });
      if (restored) {
        const restoredMsg = `تمت استعادة «${it.title}»`;
        toast(restoredMsg);
        announceStatus(restoredMsg);
      }
    }
  });
}

function renderLibraryTab() {
  renderOfflineLibraryCard();
  if (state.dataLoaded && !state.offlinePack.downloading) {
    refreshOfflinePackStatus();
  }
  const grid = $("#libraryCollectionGrid");
  const totalCountEl = $("#libraryTotalCount");
  const colBar = $("#libraryCollectionBar");
  const colManage = $("#libraryCollectionManage");
  if (!grid) return;

  const cols = Array.isArray(state.collections) ? state.collections : [];
  let activeId = state.activeLibraryCollectionId || "all";
  if (activeId !== "all" && !cols.some(c => c.id === activeId)) {
    activeId = "all";
    state.activeLibraryCollectionId = "all";
  }
  const selectedCol = activeId === "all" ? null : cols.find(c => c.id === activeId) || null;

  const countIdsForDisplay = rawIds => {
    if (!Array.isArray(rawIds) || !rawIds.length) return [];
    if (!state.dataLoaded) return rawIds;
    return rawIds.filter(id => Boolean(getCatalogItemById(id)));
  };

  const allUniqueIds = [];
  const seenAll = new Set();
  for (let i = 0; i < cols.length; i++) {
    const colItems = Array.isArray(cols[i]?.items) ? cols[i].items : [];
    for (let j = 0; j < colItems.length; j++) {
      const id = colItems[j];
      const key = String(id);
      if (!seenAll.has(key)) {
        seenAll.add(key);
        allUniqueIds.push(id);
      }
    }
  }
  const allValidIds = countIdsForDisplay(allUniqueIds);

  if (colBar) {
    colBar.innerHTML = "";
    const barFrag = document.createDocumentFragment();

    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className = "chip sl" + (activeId === "all" ? " active" : "");
    allChip.dataset.colId = "all";
    allChip.setAttribute("aria-pressed", String(activeId === "all"));
    allChip.innerHTML = `<span>الكل</span><span class="lib-col-chip-count">${allValidIds.length}</span>`;
    allChip.onclick = () => {
      if (state.activeLibraryCollectionId === "all") return;
      state.activeLibraryCollectionId = "all";
      renderLibraryTab();
      announceStatus(`عرض كل المحفوظات (${allValidIds.length})`);
    };
    barFrag.appendChild(allChip);

    cols.forEach(col => {
      const colCount = countIdsForDisplay(col.items).length;
      const isSelected = activeId === col.id;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip sl" + (isSelected ? " active" : "");
      chip.dataset.colId = col.id;
      chip.setAttribute("aria-pressed", String(isSelected));
      chip.innerHTML = `<span>${escapeHtml(col.name)}</span><span class="lib-col-chip-count">${colCount}</span>`;
      chip.onclick = () => {
        if (state.activeLibraryCollectionId === col.id) return;
        state.activeLibraryCollectionId = col.id;
        renderLibraryTab();
        announceStatus(`عرض مجموعة ${col.name} (${colCount})`);
      };
      barFrag.appendChild(chip);
    });

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.id = "libraryNewColBtn";
    addBtn.className = "chip lib-col-add-btn sl";
    addBtn.innerHTML = `${ic("add", "s16")}<span>مجموعة جديدة</span>`;
    addBtn.onclick = () => openCreateCollectionModal(addBtn);
    barFrag.appendChild(addBtn);

    colBar.appendChild(barFrag);
  }

  if (colManage) {
    const isCustomSelected = Boolean(selectedCol && !selectedCol.isDefault && selectedCol.id !== DEFAULT_COLLECTION_ID);
    if (isCustomSelected) {
      colManage.hidden = false;
      colManage.innerHTML = `
        <span class="lib-col-manage-name">${escapeHtml(selectedCol.name)}</span>
        <div class="lib-col-manage-actions">
          <button type="button" class="btn tonal lib-btn-sm sl" id="libraryRenameColBtn" aria-label="إعادة تسمية مجموعة ${escapeHtml(selectedCol.name)}">${ic("edit", "s16")}<span>إعادة تسمية</span></button>
          <button type="button" class="btn lib-btn-sm btn-danger sl" id="libraryDeleteColBtn" aria-label="حذف مجموعة ${escapeHtml(selectedCol.name)}">${ic("delete", "s16")}<span>حذف</span></button>
        </div>
      `;
      const renameBtn = $("#libraryRenameColBtn");
      const deleteBtn = $("#libraryDeleteColBtn");
      if (renameBtn) renameBtn.onclick = () => openRenameCollectionModal(selectedCol, renameBtn);
      if (deleteBtn) deleteBtn.onclick = () => openDeleteCollectionModal(selectedCol, deleteBtn);
    } else {
      colManage.hidden = true;
      colManage.innerHTML = "";
    }
  }

  const activeIds = selectedCol ? (Array.isArray(selectedCol.items) ? selectedCol.items : []) : allUniqueIds;
  if (totalCountEl) totalCountEl.textContent = String(countIdsForDisplay(activeIds).length);

  if (!state.dataLoaded) {
    renderDataPending(grid);
    return;
  }

  const items = activeIds.map(id => getCatalogItemById(id)).filter(Boolean);
  if (totalCountEl) totalCountEl.textContent = String(items.length);

  grid.innerHTML = "";
  if (!items.length) {
    if (selectedCol) {
      const showAllBtnHtml = allValidIds.length > 0
        ? `<button type="button" class="btn outlined sl" id="libraryEmptyShowAllBtn">عرض كل المحفوظات</button>`
        : "";
      grid.innerHTML = `
        <div class="fav-empty" role="status">
          ${ic("collections_bookmark", "s20")}
          <p>لا توجد أعمال محفوظة في مجموعة «${escapeHtml(selectedCol.name)}» بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى هذه المجموعة.</p>
          <div class="fav-empty-actions">
            <a class="btn sl" href="calendar.html">${ic("search", "s16")}<span>تصفح الأعمال</span></a>
            ${showAllBtnHtml}
          </div>
        </div>
      `;
      const showAllBtn = $("#libraryEmptyShowAllBtn");
      if (showAllBtn) {
        showAllBtn.onclick = () => {
          state.activeLibraryCollectionId = "all";
          renderLibraryTab();
          announceStatus("عرض كل المحفوظات");
        };
      }
    } else {
      grid.innerHTML = `
        <div class="fav-empty" role="status">
          ${ic("collections_bookmark", "s20")}
          <p>لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي، أو أنشئ مجموعة لتنظيم أعمالك.</p>
          <div class="fav-empty-actions">
            <a class="btn sl" href="calendar.html">${ic("search", "s16")}<span>تصفح الأعمال</span></a>
            <button type="button" class="btn outlined sl" id="libraryEmptyNewColBtn">${ic("add", "s16")}<span>إنشاء مجموعة</span></button>
          </div>
        </div>
      `;
      const emptyNewBtn = $("#libraryEmptyNewColBtn");
      if (emptyNewBtn) {
        emptyNewBtn.onclick = () => openCreateCollectionModal(emptyNewBtn);
      }
    }
    return;
  }

  const groups = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const typeName = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "أعمال أخرى";
    if (!groups.has(typeName)) groups.set(typeName, []);
    groups.get(typeName).push(it);
  }

  const sortedGroups = Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ar"));
  const frag = document.createDocumentFragment();
  sortedGroups.forEach(([typeName, groupItems]) => {
    const groupEl = document.createElement("div");
    groupEl.className = "lib-type-group";

    const headEl = document.createElement("div");
    headEl.className = "lib-type-group-head";
    headEl.innerHTML = `<h3 class="lib-type-group-title">${escapeHtml(typeName)}</h3><span class="lib-type-group-count">${groupItems.length}</span>`;
    groupEl.appendChild(headEl);

    const groupGrid = document.createElement("div");
    groupGrid.className = "two-col-grid";
    groupItems.forEach(it => {
      const removeLabel = selectedCol
        ? `إزالة «${it.title}» من «${selectedCol.name}»`
        : `إزالة «${it.title}» من المحفوظات`;
      groupGrid.appendChild(createLibCard(it, false, true, null, false, {
        removeLabel,
        onRemove: () => removeLibraryItemWithUndo(it, selectedCol)
      }));
    });
    groupEl.appendChild(groupGrid);

    frag.appendChild(groupEl);
  });
  grid.appendChild(frag);
}

if ($("#offlinePackDownloadBtn")) {
  $("#offlinePackDownloadBtn").onclick = async () => {
    if (!state.dataLoaded || state.offlinePack.downloading) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      state.offlinePack.error = true;
      renderOfflineLibraryCard();
      toast("تعذر التحميل: لا يوجد اتصال بالإنترنت");
      return;
    }
    state.offlinePack.downloading = true;
    state.offlinePack.error = false;
    const controller = new AbortController();
    state.offlinePack.abortController = controller;
    renderOfflineLibraryCard();
    try {
      const res = await downloadOfflineLibraryPack({
        signal: controller.signal,
        onProgress: () => renderOfflineLibraryCard()
      });
      state.offlinePack.downloading = false;
      state.offlinePack.abortController = null;
      if (res.complete) {
        state.offlinePack.error = false;
        renderOfflineLibraryCard();
        toast("أصبحت المكتبة كاملة جاهزة للقراءة دون إنترنت");
        announceStatus("تم تحميل جميع حزم المكتبة للقراءة دون إنترنت");
      } else {
        state.offlinePack.error = res.failed.length > 0;
        renderOfflineLibraryCard();
        if (res.failed.length > 0) {
          toast("تعذر إكمال بعض الحزم. يمكنك الاستئناف لاحقاً");
        }
      }
    } catch {
      state.offlinePack.downloading = false;
      state.offlinePack.abortController = null;
      state.offlinePack.error = true;
      renderOfflineLibraryCard();
      toast("تعذر إكمال تحميل المكتبة دون إنترنت");
    }
  };
}
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => {
    if (state.dataLoaded && !state.offlinePack.downloading) {
      scheduleIdleChunkWarming();
      renderOfflineLibraryCard();
    }
  });
}
// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  renderTasbihUI,
  closeTasbihModal,
  loadQadaLedger,
  renderTrackerChecklist,
});

export {
  openTasbihModal,
  openTasbihInTracker,
  loadQadaLedger,
  openQadaModal,
  renderTrackerTab,
  renderOfflineLibraryCard,
  renderLibraryTab
};
// @stitch-module-footer-end
