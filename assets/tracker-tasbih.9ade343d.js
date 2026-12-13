// Lazy ES module: tracker-tasbih
// @stitch-module-header-start

import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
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
} from "./state.7423916f.js";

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
const getObligatoryPrayerIds = (...args) => coreHooks.getObligatoryPrayerIds(...args);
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
const getDefaultCollection = (...args) => coreHooks.getDefaultCollection(...args);
const createCollection = (...args) => coreHooks.createCollection(...args);
const renameCollection = (...args) => coreHooks.renameCollection(...args);
const deleteCollection = (...args) => coreHooks.deleteCollection(...args);
const getSavedReadingProgress = (...args) => coreHooks.getSavedReadingProgress(...args);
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
let qadaTriggerEl = null;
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
  const focusTarget = $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog");
  if (focusTarget) focusTarget.focus();
}

function closeTasbihModal() {
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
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
/* Qada Prayer & Fasting Ledger + Opt-in Auto-Accrual (#qadaModalRoot) */
const QADA_CATEGORIES = [
  { id: "subh", label: "الصبح", name: "صلاة الصبح", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "dhuhr", label: "الظهر", name: "صلاة الظهر", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "asr", label: "العصر", name: "صلاة العصر", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "maghrib", label: "المغرب", name: "صلاة المغرب", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "isha", label: "العشاء", name: "صلاة العشاء", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "ayat", label: "صلاة الآيات", name: "صلاة الآيات", unit: "صلاة", isPrayer: true, isObligatory: false },
  { id: "fasting", label: "الصيام", name: "قضاء الصيام", unit: "يوم", isPrayer: false, isObligatory: false }
];
const QADA_MAX_RECONCILED_DATES = 120;

function getQadaCategories() {
  return QADA_CATEGORIES;
}

function getQadaLedgerKey() {
  return typeof QADA_LEDGER_KEY === "string" ? QADA_LEDGER_KEY : "mafatih_qada_ledger";
}

function getQadaAutoAccrualMaxDays() {
  return typeof QADA_AUTO_ACCRUAL_MAX_DAYS === "number" && QADA_AUTO_ACCRUAL_MAX_DAYS > 0
    ? QADA_AUTO_ACCRUAL_MAX_DAYS
    : 7;
}

function getQadaCategoryIds() {
  return typeof QADA_CATEGORY_IDS !== "undefined" && Array.isArray(QADA_CATEGORY_IDS)
    ? QADA_CATEGORY_IDS
    : QADA_CATEGORIES.map(c => c.id);
}

function getQadaMaxCount() {
  return typeof QADA_MAX_COUNT === "number" && QADA_MAX_COUNT > 0 ? QADA_MAX_COUNT : 1000000;
}

function getQadaDailyPaceMin() {
  return typeof QADA_DAILY_PACE_MIN === "number" ? QADA_DAILY_PACE_MIN : 1;
}

function getQadaDailyPaceMax() {
  return typeof QADA_DAILY_PACE_MAX === "number" ? QADA_DAILY_PACE_MAX : 5;
}

function getQadaRecentLogMax() {
  return typeof QADA_RECENT_LOG_MAX === "number" && QADA_RECENT_LOG_MAX > 0 ? QADA_RECENT_LOG_MAX : 20;
}

function createDefaultQadaLedger() {
  const counts = {};
  const baselines = {};
  getQadaCategoryIds().forEach(id => {
    counts[id] = 0;
    baselines[id] = 0;
  });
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

function clampQadaInt(val, max = getQadaMaxCount()) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function normalizeQadaCount(val) {
  return clampQadaInt(val);
}

function ensureQadaLedgerState() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  return state.qadaLedger;
}

function cloneQadaLedger(ledger) {
  return normalizeQadaLedger(ledger);
}

function getQadaTotalCount(ledger = state.qadaLedger) {
  return getQadaTotals(ledger).grandTotal;
}

function isQadaValidHijriKey(key) {
  if (typeof isValidHijriDateKey === "function") return isValidHijriDateKey(key);
  return /^\d{4}-\d{2}-\d{2}$/.test(String(key || "")) && Number(String(key).slice(0, 4)) < 1900;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const srcCounts = raw.counts && typeof raw.counts === "object" && !Array.isArray(raw.counts) ? raw.counts : raw;
  const srcBaselines = raw.baselines && typeof raw.baselines === "object" && !Array.isArray(raw.baselines) ? raw.baselines : null;
  getQadaCategoryIds().forEach(id => {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  });
  if (typeof raw.dailyPace === "number" && Number.isInteger(raw.dailyPace) && raw.dailyPace >= getQadaDailyPaceMin() && raw.dailyPace <= getQadaDailyPaceMax()) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    const sanitize = typeof sanitizeQadaLogEntry === "function" ? sanitizeQadaLogEntry : (e => e);
    const cleaned = raw.recentLog.map(sanitize).filter(Boolean);
    base.recentLog = cleaned.slice(-getQadaRecentLogMax());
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

function saveQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  try {
    localStorage.setItem(getQadaLedgerKey(), JSON.stringify(state.qadaLedger));
  } catch {}
  return state.qadaLedger;
}

function loadQadaLedger() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(getQadaLedgerKey());
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  state.qadaLedger = normalizeQadaLedger(parsed);
  return state.qadaLedger;
}

function getQadaTotals(ledger = state.qadaLedger) {
  const norm = normalizeQadaLedger(ledger);
  const dailyPrayersTotal = getObligatoryPrayerIds().reduce((sum, id) => sum + (norm.counts[id] || 0), 0);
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

function adjustQadaCount(categoryId, delta) {
  if (!getQadaCategoryIds().includes(categoryId)) return 0;
  if (!state.qadaLedger) loadQadaLedger();
  const current = ensureQadaLedgerState();
  const prev = clampQadaInt(current.counts[categoryId]);
  const next = clampQadaInt(prev + (Number(delta) || 0));
  if (next !== prev) {
    state.qadaUndoSnapshot = cloneQadaLedger(current);
    current.counts[categoryId] = next;
    if (current.baselines && next > (current.baselines[categoryId] || 0)) {
      current.baselines[categoryId] = next;
    }
    saveQadaLedger();
  }
  return next;
}

function setQadaCount(categoryId, value) {
  if (!getQadaCategoryIds().includes(categoryId)) return { changed: false, ledger: ensureQadaLedgerState() };
  const current = ensureQadaLedgerState();
  const prevVal = clampQadaInt(current.counts[categoryId]);
  const nextVal = clampQadaInt(value);
  if (nextVal === prevVal) return { changed: false, value: prevVal, ledger: current };
  state.qadaUndoSnapshot = cloneQadaLedger(current);
  current.counts[categoryId] = nextVal;
  saveQadaLedger();
  return { changed: true, value: nextVal, ledger: state.qadaLedger };
}

function logQadaDay() {
  const current = ensureQadaLedgerState();
  const dailyIds = getObligatoryPrayerIds();
  const hasAny = dailyIds.some(id => clampQadaInt(current.counts[id]) > 0);
  if (!hasAny) return { changed: false, decremented: 0, ledger: current };
  state.qadaUndoSnapshot = cloneQadaLedger(current);
  let decremented = 0;
  dailyIds.forEach(id => {
    if (current.counts[id] > 0) {
      current.counts[id] = clampQadaInt(current.counts[id] - 1);
      decremented++;
    }
  });
  saveQadaLedger();
  return { changed: true, decremented, ledger: state.qadaLedger };
}

function calculateBulkQada(years, months, days, fastingDays = 0) {
  const y = clampQadaInt(years);
  const m = clampQadaInt(months);
  const d = clampQadaInt(days);
  const f = clampQadaInt(fastingDays);
  const prayerDays = clampQadaInt(y * 365 + m * 30 + d);
  return {
    years: y,
    months: m,
    days: d,
    prayerDays,
    totalPrayers: prayerDays * getObligatoryPrayerIds().length,
    fastingDays: f
  };
}

function applyBulkQada(years, months, days, fastingDays = 0) {
  const calc = calculateBulkQada(years, months, days, fastingDays);
  const current = ensureQadaLedgerState();
  if (calc.prayerDays === 0 && calc.fastingDays === 0) {
    return { changed: false, calc, ledger: current };
  }
  state.qadaUndoSnapshot = cloneQadaLedger(current);
  if (calc.prayerDays > 0) {
    getObligatoryPrayerIds().forEach(id => {
      const nextVal = clampQadaInt((current.counts[id] || 0) + calc.prayerDays);
      current.counts[id] = nextVal;
      if (current.baselines && nextVal > (current.baselines[id] || 0)) {
        current.baselines[id] = nextVal;
      }
    });
  }
  if (calc.fastingDays > 0) {
    const nextFast = clampQadaInt((current.counts.fasting || 0) + calc.fastingDays);
    current.counts.fasting = nextFast;
    if (current.baselines && nextFast > (current.baselines.fasting || 0)) {
      current.baselines.fasting = nextFast;
    }
  }
  saveQadaLedger();
  return { changed: true, calc, ledger: state.qadaLedger };
}

function undoQadaChange() {
  if (!state.qadaUndoSnapshot) return { changed: false, ledger: ensureQadaLedgerState() };
  state.qadaLedger = normalizeQadaLedger(state.qadaUndoSnapshot);
  state.qadaUndoSnapshot = null;
  saveQadaLedger();
  return { changed: true, ledger: state.qadaLedger };
}

function resetQadaLedger() {
  const current = ensureQadaLedgerState();
  const total = getQadaTotalCount(current);
  if (total > 0) {
    state.qadaUndoSnapshot = cloneQadaLedger(current);
  }
  getQadaCategoryIds().forEach(id => { current.counts[id] = 0; });
  saveQadaLedger();
  return { changed: total > 0, ledger: state.qadaLedger };
}

function computeQadaBulkDelta({ years = 0, months = 0, days = 0, includePrayers = true, includeFasting = false } = {}) {
  const y = clampQadaInt(years, 100);
  const m = clampQadaInt(months, 1200);
  const d = clampQadaInt(days, 36500);
  const totalPrayerDays = y * 365 + m * 30 + d;
  const perDailyPrayer = includePrayers ? totalPrayerDays : 0;
  const totalPrayersAdded = perDailyPrayer * getObligatoryPrayerIds().length;
  const fastingDaysAdded = includeFasting ? (y * 30 + m * 30 + d) : 0;
  return {
    years: y,
    months: m,
    days: d,
    totalPrayerDays,
    perDailyPrayer,
    totalPrayersAdded,
    fastingDaysAdded
  };
}

function applyQadaBulkCalculation(opts = {}) {
  const delta = computeQadaBulkDelta(opts);
  if (delta.totalPrayersAdded <= 0 && delta.fastingDaysAdded <= 0) {
    return { applied: false, delta };
  }
  if (!state.qadaLedger) loadQadaLedger();
  state.qadaUndoSnapshot = cloneQadaLedger(state.qadaLedger);
  if (delta.perDailyPrayer > 0) {
    getObligatoryPrayerIds().forEach(pid => {
      const nextVal = clampQadaInt((state.qadaLedger.counts[pid] || 0) + delta.perDailyPrayer);
      state.qadaLedger.counts[pid] = nextVal;
      if (state.qadaLedger.baselines && nextVal > (state.qadaLedger.baselines[pid] || 0)) {
        state.qadaLedger.baselines[pid] = nextVal;
      }
    });
  }
  if (delta.fastingDaysAdded > 0) {
    const nextFast = clampQadaInt((state.qadaLedger.counts.fasting || 0) + delta.fastingDaysAdded);
    state.qadaLedger.counts.fasting = nextFast;
    if (state.qadaLedger.baselines && nextFast > (state.qadaLedger.baselines.fasting || 0)) {
      state.qadaLedger.baselines.fasting = nextFast;
    }
  }
  saveQadaLedger();
  return { applied: true, delta };
}

function setQadaAutoAccrualEnabled(enabled) {
  if (!state.qadaLedger) loadQadaLedger();
  state.qadaLedger.autoAccrualEnabled = Boolean(enabled);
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
  const obligatoryIds = getObligatoryPrayerIds();
  const maxDays = getQadaAutoAccrualMaxDays();
  const reconciledSet = new Set(normLedger.reconciledDates);
  const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
  const items = [];
  let totalMissed = 0;

  for (let offset = maxDays; offset >= 1; offset--) {
    const h = addHijriDays(todayHijri, -offset);
    const dateKey = getHijriDateKey(h);
    if (!isQadaValidHijriKey(dateKey)) continue;
    if (normLedger.lastReconciledDate && dateKey <= normLedger.lastReconciledDate) continue;
    if (reconciledSet.has(dateKey)) continue;

    const dayEntry = safeHist[dateKey];
    let missed = [];
    if (dayEntry && typeof dayEntry === "object") {
      missed = obligatoryIds.filter(pid => !dayEntry.stations?.[pid]?.done);
    } else if (normLedger.lastReconciledDate || offset === 1) {
      missed = obligatoryIds.slice();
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
  if (!state.qadaLedger) loadQadaLedger();
  const pending = getPendingQadaAccrual(history, state.qadaLedger, now);
  if (!pending.items.length) {
    return { applied: 0, dates: [], action };
  }
  let applied = 0;
  if (action === "confirm") {
    pending.items.forEach(item => {
      item.missed.forEach(pid => {
        if (getQadaCategoryIds().includes(pid)) {
          const nextVal = clampQadaInt((state.qadaLedger.counts[pid] || 0) + 1);
          state.qadaLedger.counts[pid] = nextVal;
          if (state.qadaLedger.baselines && nextVal > (state.qadaLedger.baselines[pid] || 0)) {
            state.qadaLedger.baselines[pid] = nextVal;
          }
          applied++;
        }
      });
    });
  }
  const recSet = new Set(state.qadaLedger.reconciledDates || []);
  pending.dateKeys.forEach(k => recSet.add(k));
  if (pending.yesterdayKey && isQadaValidHijriKey(pending.yesterdayKey)) {
    recSet.add(pending.yesterdayKey);
  }
  const sortedDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  state.qadaLedger.reconciledDates = sortedDates;
  const latest = sortedDates.length ? sortedDates[sortedDates.length - 1] : state.qadaLedger.lastReconciledDate;
  if (latest && (!state.qadaLedger.lastReconciledDate || latest > state.qadaLedger.lastReconciledDate)) {
    state.qadaLedger.lastReconciledDate = latest;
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

function renderTrackerQadaSummary(now = new Date()) {
  const prayersEl = $("#qadaSummaryPrayersVal");
  const fastingEl = $("#qadaSummaryFastingVal");
  const banner = $("#qadaAccrualBanner");
  const summaryEl = $("#qadaAccrualSummary");
  if (!prayersEl && !banner) return;

  if (!state.qadaLedger) loadQadaLedger();
  const totals = getQadaTotals(state.qadaLedger);
  if (prayersEl) prayersEl.textContent = `الصلوات: ${totals.prayersTotal}`;
  if (fastingEl) fastingEl.textContent = `الصيام: ${totals.fastingTotal} يوم`;

  if (banner) {
    const pending = getPendingQadaAccrual(state.worshipHistory, state.qadaLedger, now);
    if (pending.items.length > 0) {
      if (summaryEl) summaryEl.textContent = formatQadaPendingSummary(pending);
      banner.hidden = false;
    } else {
      if (summaryEl) summaryEl.textContent = "";
      banner.hidden = true;
    }
  }
}

function readQadaCalcInputs() {
  return {
    years: Number($("#qadaCalcYears")?.value || 0),
    months: Number($("#qadaCalcMonths")?.value || 0),
    days: Number($("#qadaCalcDays")?.value || 0),
    includePrayers: Boolean($("#qadaCalcIncludePrayers")?.checked),
    includeFasting: Boolean($("#qadaCalcIncludeFasting")?.checked)
  };
}

function renderQadaCalcPreview() {
  const previewEl = $("#qadaCalcPreview");
  const applyBtn = $("#qadaCalcApplyBtn");
  if (!previewEl) return;
  const delta = computeQadaBulkDelta(readQadaCalcInputs());
  const parts = [];
  if (delta.perDailyPrayer > 0) {
    parts.push(`+${delta.perDailyPrayer} لكل صلاة يومية (الإجمالي ${delta.totalPrayersAdded} صلاة)`);
  }
  if (delta.fastingDaysAdded > 0) {
    parts.push(`+${delta.fastingDaysAdded} يوم صيام`);
  }
  if (parts.length > 0) {
    previewEl.textContent = `سيُضاف: ${parts.join(" و ")}`;
    if (applyBtn) applyBtn.disabled = false;
  } else {
    previewEl.textContent = "أدخل مدة لحساب العدد المضاف.";
    if (applyBtn) applyBtn.disabled = true;
  }
}

function renderQadaModal() {
  if (!state.qadaLedger) loadQadaLedger();
  const totals = getQadaTotals(state.qadaLedger);
  const prayersVal = $("#qadaModalPrayersTotal");
  const fastingVal = $("#qadaModalFastingTotal");
  const listEl = $("#qadaCategoryList");
  const accrualToggle = $("#qadaAutoAccrualToggle");

  if (prayersVal) prayersVal.textContent = String(totals.prayersTotal);
  if (fastingVal) fastingVal.textContent = String(totals.fastingTotal);
  if (accrualToggle) accrualToggle.checked = Boolean(state.qadaLedger.autoAccrualEnabled);

  if (listEl) {
    listEl.innerHTML = "";
    QADA_CATEGORIES.forEach(cat => {
      const count = clampQadaInt(state.qadaLedger.counts[cat.id]);
      const row = document.createElement("div");
      row.className = "qada-row";
      row.setAttribute("role", "listitem");
      row.dataset.qadaCategory = cat.id;

      const info = document.createElement("div");
      info.className = "qada-row-info";
      info.innerHTML = `<span class="qada-row-name">${cat.name}</span><span class="qada-row-unit">${cat.unit}</span>`;

      const stepper = document.createElement("div");
      stepper.className = "qada-stepper";

      const decBtn = document.createElement("button");
      decBtn.type = "button";
      decBtn.className = "qada-step-btn sl";
      decBtn.dataset.qadaAction = "dec";
      decBtn.dataset.qadaCategory = cat.id;
      decBtn.disabled = count <= 0;
      decBtn.setAttribute("aria-label", `إنقاص ${cat.name} بمقدار 1`);
      decBtn.innerHTML = `<span aria-hidden="true">−</span>`;
      decBtn.onclick = () => {
        const next = adjustQadaCount(cat.id, -1);
        renderQadaModal();
        renderTrackerQadaSummary();
        if (typeof renderTrackerQada === "function") renderTrackerQada();
        announceStatus(`تم تحديث ${cat.name} إلى ${next}`);
        const sameBtn = $(`#qadaCategoryList [data-qada-category="${cat.id}"][data-qada-action="dec"]`);
        if (sameBtn && !sameBtn.disabled) sameBtn.focus();
        else {
          const incSibling = $(`#qadaCategoryList [data-qada-category="${cat.id}"][data-qada-action="inc"]`);
          if (incSibling) incSibling.focus();
        }
      };

      const valEl = document.createElement("span");
      valEl.className = "qada-step-val";
      valEl.id = `qadaCount-${cat.id}`;
      valEl.textContent = String(count);

      const incBtn = document.createElement("button");
      incBtn.type = "button";
      incBtn.className = "qada-step-btn sl";
      incBtn.dataset.qadaAction = "inc";
      incBtn.dataset.qadaCategory = cat.id;
      incBtn.setAttribute("aria-label", `زيادة ${cat.name} بمقدار 1`);
      incBtn.innerHTML = `<span aria-hidden="true">+</span>`;
      incBtn.onclick = () => {
        const next = adjustQadaCount(cat.id, 1);
        renderQadaModal();
        renderTrackerQadaSummary();
        if (typeof renderTrackerQada === "function") renderTrackerQada();
        announceStatus(`تم تحديث ${cat.name} إلى ${next}`);
        const sameBtn = $(`#qadaCategoryList [data-qada-category="${cat.id}"][data-qada-action="inc"]`);
        if (sameBtn) sameBtn.focus();
      };

      stepper.appendChild(decBtn);
      stepper.appendChild(valEl);
      stepper.appendChild(incBtn);
      row.appendChild(info);
      row.appendChild(stepper);
      listEl.appendChild(row);
    });
  }
  renderQadaCalcPreview();
}

function openQadaModal({ triggerEl = null } = {}) {
  const root = $("#qadaModalRoot");
  if (!root) return;
  closeHeaderPopovers();
  dismissToast();
  if (root.hidden) {
    qadaTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : $("#openQadaModalBtn"));
  }
  renderQadaModal();
  setBackgroundInert(true);
  const detailRoot = $("#modalRoot");
  if (detailRoot && !detailRoot.hidden) detailRoot.inert = true;
  root.hidden = false;
  const focusTarget = $("#qadaDlgCloseBtn") || getDialogFocusables($("#qadaModalDialog"))[0] || $("#qadaModalDialog");
  if (focusTarget) focusTarget.focus();
}

function closeQadaModal() {
  const root = $("#qadaModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  const detailRoot = $("#modalRoot");
  if (detailRoot) detailRoot.inert = false;
  if (!isAnyOverlayOpen()) {
    setBackgroundInert(false);
  }
  renderTrackerQadaSummary();
  const target = qadaTriggerEl || $("#openQadaModalBtn");
  qadaTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#openQadaModalBtn")) {
  $("#openQadaModalBtn").onclick = () => openQadaModal({ triggerEl: $("#openQadaModalBtn") });
}
if ($("#qadaDlgCloseBtn")) $("#qadaDlgCloseBtn").onclick = closeQadaModal;
if ($("#qadaModalScrim")) $("#qadaModalScrim").onclick = closeQadaModal;
["#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays"].forEach(sel => {
  if ($(sel)) $(sel).oninput = renderQadaCalcPreview;
});
["#qadaCalcIncludePrayers", "#qadaCalcIncludeFasting"].forEach(sel => {
  if ($(sel)) $(sel).onchange = renderQadaCalcPreview;
});
if ($("#qadaCalcApplyBtn")) {
  $("#qadaCalcApplyBtn").onclick = () => {
    const res = applyQadaBulkCalculation(readQadaCalcInputs());
    if (!res.applied) {
      toast("أدخل مدة صالحة لحساب القضاء");
      return;
    }
    if ($("#qadaCalcYears")) $("#qadaCalcYears").value = "0";
    if ($("#qadaCalcMonths")) $("#qadaCalcMonths").value = "0";
    if ($("#qadaCalcDays")) $("#qadaCalcDays").value = "0";
    renderQadaModal();
    renderTrackerQadaSummary();
    if (typeof renderTrackerQada === "function") renderTrackerQada();
    const msg = "تمت إضافة القضاء المحسوب إلى الدفتر";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAutoAccrualToggle")) {
  $("#qadaAutoAccrualToggle").onchange = e => {
    const enabled = setQadaAutoAccrualEnabled(e.target.checked);
    renderTrackerQadaSummary();
    const msg = enabled ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت" : "تم إيقاف الترحيل التلقائي للفوائت";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualConfirmBtn")) {
  $("#qadaAccrualConfirmBtn").onclick = () => {
    const res = reconcilePendingQadaAccrual("confirm", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#openQadaModalBtn"));
    renderTrackerQadaSummary();
    if (typeof renderTrackerQada === "function") renderTrackerQada();
    const msg = res.applied > 0 ? `تمت إضافة ${res.applied} صلاة فائتة إلى دفتر القضاء` : "تمت تسوية الأيام السابقة";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualDismissBtn")) {
  $("#qadaAccrualDismissBtn").onclick = () => {
    reconcilePendingQadaAccrual("dismiss", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#openQadaModalBtn"));
    renderTrackerQadaSummary();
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
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));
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
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));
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

function readTrackerQadaCalcInputs() {
  return calculateBulkQada(
    $("#trackerQadaCalcYears") ? $("#trackerQadaCalcYears").value : 0,
    $("#trackerQadaCalcMonths") ? $("#trackerQadaCalcMonths").value : 0,
    $("#trackerQadaCalcDays") ? $("#trackerQadaCalcDays").value : 0,
    $("#trackerQadaCalcFasting") ? $("#trackerQadaCalcFasting").value : 0
  );
}

function formatQadaCalcSummary(calc) {
  const parts = [];
  if (calc.prayerDays > 0) {
    parts.push(`إضافة ${calc.prayerDays} لكل صلاة يومية (${calc.totalPrayers} صلاة إجمالاً)`);
  }
  if (calc.fastingDays > 0) {
    parts.push(`إضافة ${calc.fastingDays} يوم صيام`);
  }
  return parts.join(" و");
}

function updateQadaCalcPreview() {
  const preview = $("#trackerQadaCalcPreview");
  if (!preview) return;
  const calc = readTrackerQadaCalcInputs();
  const summary = formatQadaCalcSummary(calc);
  preview.textContent = summary
    ? `المعاينة: ${summary}.`
    : "أدخل المدة الفائتة لمعاينة العدد المضاف إلى السجل.";
}

function renderTrackerTab() {
  const now = new Date();
  renderTrackerChecklist(now);
  if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary(now);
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
  $("#trackerResetExportBtn").onclick = () => {
    if (typeof exportBackupToFile === "function") {
      exportBackupToFile();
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

/* Qada Ledger & Daily Repayment Planner */
const QADA_CATEGORY_META = Object.freeze({
  subh: Object.freeze({ id: "subh", label: "صلاة الصبح", unit: "صلاة", obligatory: true }),
  dhuhr: Object.freeze({ id: "dhuhr", label: "صلاة الظهر", unit: "صلاة", obligatory: true }),
  asr: Object.freeze({ id: "asr", label: "صلاة العصر", unit: "صلاة", obligatory: true }),
  maghrib: Object.freeze({ id: "maghrib", label: "صلاة المغرب", unit: "صلاة", obligatory: true }),
  isha: Object.freeze({ id: "isha", label: "صلاة العشاء", unit: "صلاة", obligatory: true }),
  ayat: Object.freeze({ id: "ayat", label: "صلاة الآيات", unit: "صلاة", obligatory: false }),
  fasting: Object.freeze({ id: "fasting", label: "صيام شهر رمضان", unit: "يوم", obligatory: false })
});

const QADA_GREGORIAN_MONTHS_AR = Object.freeze([
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
]);

const QADA_ALLOWED_BACKUP_KEYS = new Set(["version", "exportedAt", "counts", "baselines", "dailyPace", "recentLog"]);
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);

function isPlainQadaObject(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function isSafeQadaInt(val) {
  return typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
}

function createZeroQadaMap() {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) out[cat] = 0;
  return out;
}

function cloneQadaMap(src) {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) {
    const n = src && typeof src[cat] === "number" && Number.isInteger(src[cat]) && src[cat] >= 0 ? src[cat] : 0;
    out[cat] = Math.min(QADA_MAX_COUNT, n);
  }
  return out;
}

function createEmptyQadaLedger() {
  return createDefaultQadaLedger();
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

function ensureQadaLedger() {
  if (!state.qadaLedger || !isPlainQadaObject(state.qadaLedger)) {
    state.qadaLedger = createEmptyQadaLedger();
  }
  return state.qadaLedger;
}

function pushQadaRecentLog(ledger, entry) {
  if (!Array.isArray(ledger.recentLog)) ledger.recentLog = [];
  ledger.recentLog.push(entry);
  if (ledger.recentLog.length > QADA_RECENT_LOG_MAX) {
    ledger.recentLog = ledger.recentLog.slice(-QADA_RECENT_LOG_MAX);
  }
}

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

function adjustQadaCategory(category, delta, now = new Date()) {
  if (!QADA_CATEGORY_SET.has(category)) return false;
  if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0) return false;
  const ledger = ensureQadaLedger();
  const prevVal = ledger.counts[category] || 0;
  const nextVal = Math.max(0, Math.min(QADA_MAX_COUNT, prevVal + delta));
  if (nextVal === prevVal) return false;

  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  pushQadaRecentLog(ledger, {
    type: "step",
    category,
    delta: nextVal - prevVal,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });

  ledger.counts[category] = nextVal;
  if (nextVal > (ledger.baselines[category] || 0)) {
    ledger.baselines[category] = nextVal;
  }
  saveQadaLedger();
  return true;
}

logQadaDay = function logQadaPlannerDay(now = new Date()) {
  const ledger = ensureQadaLedger();
  const anyRemaining = OBLIGATORY_PRAYER_IDS.some(id => (ledger.counts[id] || 0) > 0);
  if (!anyRemaining) return false;

  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  pushQadaRecentLog(ledger, {
    type: "qada_day",
    delta: -1,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });

  for (const id of OBLIGATORY_PRAYER_IDS) {
    ledger.counts[id] = Math.max(0, (ledger.counts[id] || 0) - 1);
  }
  saveQadaLedger();
  return true;
}

function setQadaDailyPace(pace) {
  const num = Number(pace);
  if (!Number.isInteger(num) || num < QADA_DAILY_PACE_MIN || num > QADA_DAILY_PACE_MAX) return false;
  const ledger = ensureQadaLedger();
  ledger.dailyPace = num;
  saveQadaLedger();
  return true;
}

function applyQadaEstimator(input, now = new Date()) {
  const src = isPlainQadaObject(input) ? input : {};
  const years = Number(src.years ?? 0);
  const months = Number(src.months ?? 0);
  const days = Number(src.days ?? 0);
  const fastingMonths = Number(src.fastingMonths ?? 0);

  if (![years, months, days, fastingMonths].every(v => Number.isInteger(v) && v >= 0 && v <= 100000)) {
    return { ok: false, error: "يرجى إدخال أعداد صحيحة غير سالبة في حاسبة القضاء." };
  }

  const prayerDays = years * 365 + months * 30 + days;
  const fastingDays = fastingMonths * 30;
  if (prayerDays === 0 && fastingDays === 0) {
    return { ok: false, error: "يرجى إدخال مدة واحدة على الأقل (سنوات أو أشهر أو أيام أو صيام) لحساب الرصيد." };
  }
  if (prayerDays > QADA_MAX_COUNT || fastingDays > QADA_MAX_COUNT) {
    return { ok: false, error: "القيمة المدخلة تتجاوز الحد المسموح به." };
  }

  let nextPace = ensureQadaLedger().dailyPace;
  if (src.dailyPace !== undefined && src.dailyPace !== null) {
    const p = Number(src.dailyPace);
    if (!Number.isInteger(p) || p < QADA_DAILY_PACE_MIN || p > QADA_DAILY_PACE_MAX) {
      return { ok: false, error: "وتيرة السداد اليومية يجب أن تكون بين 1 و 5 أيام." };
    }
    nextPace = p;
  }

  const ledger = ensureQadaLedger();
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  pushQadaRecentLog(ledger, {
    type: "estimator",
    prayerDays,
    fastingDays,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });

  if (prayerDays > 0) {
    for (const id of OBLIGATORY_PRAYER_IDS) {
      ledger.counts[id] = prayerDays;
      ledger.baselines[id] = prayerDays;
    }
  }
  if (fastingDays > 0) {
    ledger.counts.fasting = fastingDays;
    ledger.baselines.fasting = fastingDays;
  }
  ledger.dailyPace = nextPace;
  saveQadaLedger();
  return { ok: true, prayerDays, fastingDays, ledger };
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
    recentLog: ledger.recentLog.slice(-QADA_RECENT_LOG_MAX)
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

  return {
    ok: true,
    ledger: {
      counts: countsCheck.map,
      baselines: baselinesCheck.map,
      dailyPace: parsed.dailyPace,
      recentLog
    }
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

function updateQadaEstimatorPreview() {
  const previewEl = $("#qadaEstimatorPreview");
  if (!previewEl) return;
  const years = Math.max(0, Number($("#qadaEstYears")?.value || 0) || 0);
  const months = Math.max(0, Number($("#qadaEstMonths")?.value || 0) || 0);
  const days = Math.max(0, Number($("#qadaEstDays")?.value || 0) || 0);
  const fastingMonths = Math.max(0, Number($("#qadaEstFastingMonths")?.value || 0) || 0);
  const prayerDays = Math.floor(years) * 365 + Math.floor(months) * 30 + Math.floor(days);
  const fastingDays = Math.floor(fastingMonths) * 30;
  const pace = ensureQadaLedger().dailyPace || 1;
  if (prayerDays === 0 && fastingDays === 0) {
    previewEl.textContent = "أدخل المدة التقديرية لتعيين الرصيد الأساسي وحساب تاريخ الإتمام.";
    return;
  }
  const parts = [];
  if (prayerDays > 0) {
    const daysNeeded = Math.ceil(prayerDays / pace);
    const finish = new Date();
    finish.setDate(finish.getDate() + daysNeeded);
    parts.push(`${prayerDays} يوماً لكل فريضة (الإتمام المتوقع: ${formatArabicGregorianDate(finish)} خلال ${daysNeeded} يوماً بوتيرة ${pace}/يوم)`);
  }
  if (fastingDays > 0) {
    parts.push(`${fastingDays} يوم صيام`);
  }
  previewEl.textContent = `التقدير المحسوب: ${parts.join(" • ")}.`;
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
    list.innerHTML = QADA_CATEGORY_IDS.map(cat => {
      const meta = QADA_CATEGORY_META[cat];
      const rem = ledger.counts[cat] || 0;
      const base = ledger.baselines[cat] || 0;
      const prog = computeQadaCategoryProgress(rem, base);
      const metaText = base > 0
        ? `تم قضاء ${prog.cleared} من ${base} (${prog.percent}%)`
        : "لا يوجد رصيد مسجل بعد";
      return `
        <div class="qada-row" role="listitem" data-qada-cat="${cat}">
          <div class="qada-row-top">
            <div class="qada-row-info">
              <span class="qada-row-name">${meta.label}</span>
              <span class="qada-row-meta">${metaText}</span>
            </div>
            <div class="qada-stepper" role="group" aria-label="تعديل عدد ${meta.label}">
              <button type="button" class="qada-step-btn is-dec sl" data-qada-action="dec" data-qada-cat="${cat}" aria-label="إنقاص ${meta.label} بمقدار 1"${rem <= 0 ? " disabled" : ""}>−1</button>
              <span class="qada-count-val" aria-live="polite">${rem}</span>
              <button type="button" class="qada-step-btn is-inc sl" data-qada-action="inc" data-qada-cat="${cat}" aria-label="زيادة ${meta.label} بمقدار 1">+1</button>
            </div>
          </div>
          <div class="qada-progress-wrap" aria-label="نسبة إنجاز ${meta.label}: ${prog.percent}%">
            <div class="qada-progress-track" role="progressbar" aria-valuenow="${prog.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="تقدم ${meta.label}">
              <div class="qada-progress-fill" style="width:${prog.percent}%"></div>
            </div>
            <span class="qada-progress-pct">${prog.percent}%</span>
          </div>
        </div>
      `;
    }).join("");
  }

  updateQadaEstimatorPreview();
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
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
      const label = QADA_CATEGORY_META[cat]?.label || "";
      announceStatus(delta < 0 ? `تم تسجيل قضاء ${label}` : `تمت إضافة 1 إلى ${label}`);
    }
  });
}

if ($("#qadaLogDayBtn")) {
  $("#qadaLogDayBtn").onclick = () => {
    if (logQadaDay()) {
      renderTrackerQada();
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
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
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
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

for (const inputId of ["#qadaEstYears", "#qadaEstMonths", "#qadaEstDays", "#qadaEstFastingMonths"]) {
  const inp = $(inputId);
  if (inp) {
    inp.addEventListener("input", () => {
      const errBox = $("#qadaEstimatorError");
      if (errBox) errBox.hidden = true;
      updateQadaEstimatorPreview();
    });
  }
}

if ($("#qadaApplyEstimatorBtn")) {
  $("#qadaApplyEstimatorBtn").onclick = () => {
    const errBox = $("#qadaEstimatorError");
    const years = Number($("#qadaEstYears")?.value || 0);
    const months = Number($("#qadaEstMonths")?.value || 0);
    const days = Number($("#qadaEstDays")?.value || 0);
    const fastingMonths = Number($("#qadaEstFastingMonths")?.value || 0);
    const res = applyQadaEstimator({
      years,
      months,
      days,
      fastingMonths,
      dailyPace: ensureQadaLedger().dailyPace
    });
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
    if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
    toast("تم تحديث رصيد القضاء وخطة السداد");
    announceStatus("تم اعتماد رصيد القضاء وحساب تاريخ الإتمام المتوقع");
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
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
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

["#trackerQadaCalcYears", "#trackerQadaCalcMonths", "#trackerQadaCalcDays", "#trackerQadaCalcFasting"].forEach(sel => {
  const el = $(sel);
  if (el) {
    el.addEventListener("input", () => {
      updateQadaCalcPreview();
      const box = $("#trackerQadaCalcConfirmBox");
      if (box && !box.hidden) box.hidden = true;
    });
  }
});

if ($("#trackerQadaCalcApplyBtn")) {
  $("#trackerQadaCalcApplyBtn").onclick = () => {
    const calc = readTrackerQadaCalcInputs();
    if (calc.prayerDays === 0 && calc.fastingDays === 0) {
      const msg = "أدخل عدد السنوات أو الأشهر أو الأيام أولاً";
      toast(msg);
      announceStatus(msg);
      return;
    }
    const box = $("#trackerQadaCalcConfirmBox");
    const txt = $("#trackerQadaCalcConfirmText");
    if (txt) txt.textContent = `هل تريد تأكيد ${formatQadaCalcSummary(calc)}؟`;
    if (box) {
      box.hidden = false;
      const confirmBtn = $("#trackerQadaCalcConfirmBtn");
      if (confirmBtn) confirmBtn.focus();
    }
  };
}

if ($("#trackerQadaCalcCancelBtn")) {
  $("#trackerQadaCalcCancelBtn").onclick = () => {
    hideAndMoveFocus($("#trackerQadaCalcConfirmBox"), $("#trackerQadaCalcApplyBtn"));
  };
}

if ($("#trackerQadaCalcConfirmBtn")) {
  $("#trackerQadaCalcConfirmBtn").onclick = () => {
    const years = $("#trackerQadaCalcYears") ? $("#trackerQadaCalcYears").value : 0;
    const months = $("#trackerQadaCalcMonths") ? $("#trackerQadaCalcMonths").value : 0;
    const days = $("#trackerQadaCalcDays") ? $("#trackerQadaCalcDays").value : 0;
    const fasting = $("#trackerQadaCalcFasting") ? $("#trackerQadaCalcFasting").value : 0;
    const res = applyBulkQada(years, months, days, fasting);
    ["#trackerQadaCalcYears", "#trackerQadaCalcMonths", "#trackerQadaCalcDays", "#trackerQadaCalcFasting"].forEach(sel => {
      const el = $(sel);
      if (el) el.value = "0";
    });
    hideAndMoveFocus($("#trackerQadaCalcConfirmBox"), $("#trackerQadaCalcApplyBtn"));
    renderTrackerQada();
    if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
    if (res.changed) {
      const msg = `تمت ${formatQadaCalcSummary(res.calc)}`;
      toast(msg);
      announceStatus(msg);
    }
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
    hideAndMoveFocus($("#trackerQadaResetConfirmBox"), $("#trackerQadaResetAskBtn"));
    renderTrackerQada();
    if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
    toast("تم تصفير سجل القضاء");
    announceStatus("تم تصفير سجل قضاء الصلوات والصيام");
  };
}
/* My Library Tab (#tab-library) */
function hideLibraryCollectionForms() {
  const f1 = $("#libNewColForm");
  const f2 = $("#libRenameColForm");
  const f3 = $("#libDeleteColConfirm");
  if (f1) f1.hidden = true;
  if (f2) f2.hidden = true;
  if (f3) f3.hidden = true;
}

function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || !Array.isArray(state.data)) return null;
  return state.data.find(it => it && Number(it.id) === num) || null;
}

function renderLibraryRecent() {
  const grid = $("#libraryRecentGrid");
  if (!grid) return;
  if (!state.dataLoaded) {
    renderDataPending(grid);
    return;
  }
  const mergedMap = new Map();
  (state.recentReads || []).forEach(r => {
    if (r && Number.isInteger(Number(r.id))) {
      mergedMap.set(Number(r.id), Number(r.updatedAt) || 0);
    }
  });
  Object.entries(state.readingProgress || {}).forEach(([k, v]) => {
    const id = Number(k);
    const ts = v && Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    if (Number.isInteger(id) && (!mergedMap.has(id) || ts > mergedMap.get(id))) {
      mergedMap.set(id, ts);
    }
  });
  const sortedIds = Array.from(mergedMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  const items = sortedIds.map(id => getCatalogItemById(id)).filter(Boolean).slice(0, 12);

  grid.innerHTML = "";
  if (!items.length) {
    grid.innerHTML = `<div class="fav-empty" role="status">${ic("history", "s20")}<p>لم تقرأ أي عمل بعد. ستظهر هنا آخر الأدعية والزيارات التي فتحتها للعودة إليها بسرعة.</p></div>`;
    return;
  }
  items.forEach(it => {
    const card = createLibCard(it, false, true, null);
    const savedProg = getSavedReadingProgress(it.id);
    if (savedProg) {
      const pct = Math.max(1, Math.min(99, Math.round(savedProg.ratio * 100)));
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const pill = document.createElement("span");
        pill.className = "lib-progress-pill";
        pill.textContent = `قراءة ${pct}%`;
        foot.appendChild(pill);
      }
    }
    grid.appendChild(card);
  });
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

function renderLibraryTab() {
  renderOfflineLibraryCard();
  if (state.dataLoaded && !state.offlinePack.downloading) {
    refreshOfflinePackStatus();
  }
  const grid = $("#libraryCollectionGrid");
  const totalCountEl = $("#libraryTotalCount");
  const favCountEl = $("#libraryFavCount");
  if (!grid) return;

  const seenIds = new Set();
  const savedIds = [];
  const cols = Array.isArray(state.collections) ? state.collections : [];
  for (let i = 0; i < cols.length; i++) {
    const colItems = Array.isArray(cols[i]?.items) ? cols[i].items : [];
    for (let j = 0; j < colItems.length; j++) {
      const id = colItems[j];
      const key = String(id);
      if (!seenIds.has(key)) {
        seenIds.add(key);
        savedIds.push(id);
      }
    }
  }

  if (totalCountEl) totalCountEl.textContent = String(savedIds.length);
  if (favCountEl) favCountEl.textContent = String(savedIds.length);

  if (!state.dataLoaded) {
    renderDataPending(grid);
    return;
  }

  const items = savedIds.map(id => getCatalogItemById(id)).filter(Boolean);
  if (totalCountEl) totalCountEl.textContent = String(items.length);
  if (favCountEl) favCountEl.textContent = String(items.length);

  grid.innerHTML = "";
  if (!items.length) {
    grid.innerHTML = `<div class="fav-empty" role="status">${ic("collections_bookmark", "s20")}<p>لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي.</p></div>`;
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
    groupItems.forEach(it => groupGrid.appendChild(createLibCard(it, false, true, null)));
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

if ($("#libNewColToggleBtn")) {
  $("#libNewColToggleBtn").onclick = () => {
    const form = $("#libNewColForm");
    if (!form) return;
    const willShow = form.hidden;
    hideLibraryCollectionForms();
    form.hidden = !willShow;
    if (willShow) {
      const inp = $("#libNewColInput");
      if (inp) { inp.value = ""; inp.focus(); }
    }
  };
}
if ($("#libNewColCancelBtn")) {
  $("#libNewColCancelBtn").onclick = () => {
    hideAndMoveFocus($("#libNewColForm"), $("#libNewColToggleBtn"));
  };
}
if ($("#libNewColForm")) {
  $("#libNewColForm").onsubmit = e => {
    e.preventDefault();
    const inp = $("#libNewColInput");
    const res = createCollection(inp ? inp.value : "");
    if (!res.ok) {
      toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة");
      return;
    }
    state.activeLibraryCollectionId = res.collection.id;
    hideLibraryCollectionForms();
    renderLibraryTab();
    toast(`تم إنشاء مجموعة «${res.collection.name}»`);
    announceStatus(`تم إنشاء مجموعة ${res.collection.name}`);
  };
}
if ($("#libRenameColBtn")) {
  $("#libRenameColBtn").onclick = () => {
    const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId);
    if (!activeCol || activeCol.isDefault) return;
    hideLibraryCollectionForms();
    const form = $("#libRenameColForm");
    const inp = $("#libRenameColInput");
    if (form && inp) {
      inp.value = activeCol.name;
      form.hidden = false;
      inp.focus();
      inp.select();
    }
  };
}
if ($("#libRenameColCancelBtn")) {
  $("#libRenameColCancelBtn").onclick = () => {
    hideAndMoveFocus($("#libRenameColForm"), $("#libRenameColBtn"));
  };
}
if ($("#libRenameColForm")) {
  $("#libRenameColForm").onsubmit = e => {
    e.preventDefault();
    const inp = $("#libRenameColInput");
    const res = renameCollection(state.activeLibraryCollectionId, inp ? inp.value : "");
    if (!res.ok) {
      toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً صالحاً للمجموعة");
      return;
    }
    hideLibraryCollectionForms();
    renderLibraryTab();
    toast(`تم تغيير الاسم إلى «${res.collection.name}»`);
    announceStatus(`تمت إعادة تسمية المجموعة إلى ${res.collection.name}`);
  };
}
if ($("#libDeleteColBtn")) {
  $("#libDeleteColBtn").onclick = () => {
    const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId);
    if (!activeCol || activeCol.isDefault) return;
    hideLibraryCollectionForms();
    const box = $("#libDeleteColConfirm");
    const msg = $("#libDeleteColConfirmMsg");
    if (msg) msg.textContent = `هل تريد حذف مجموعة «${activeCol.name}»؟`;
    if (box) {
      box.hidden = false;
      const cancelBtn = $("#libDeleteColCancelBtn");
      if (cancelBtn) cancelBtn.focus();
    }
  };
}
if ($("#libDeleteColCancelBtn")) {
  $("#libDeleteColCancelBtn").onclick = () => {
    hideAndMoveFocus($("#libDeleteColConfirm"), $("#libDeleteColBtn"));
  };
}
if ($("#libDeleteColConfirmBtn")) {
  $("#libDeleteColConfirmBtn").onclick = () => {
    const res = deleteCollection(state.activeLibraryCollectionId);
    hideLibraryCollectionForms();
    if (res.ok) {
      renderLibraryTab();
      toast(`تم حذف مجموعة «${res.deleted.name}»`);
      announceStatus(`تم حذف مجموعة ${res.deleted.name}`);
    }
  };
}

// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  selectTasbihPreset,
  setTasbihCustomTarget,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  renderTasbihSurface,
  renderTasbihUI,
  openTasbihModal,
  closeTasbihModal,
  openTasbihInTracker,
  getQadaCategories,
  getQadaLedgerKey,
  getQadaAutoAccrualMaxDays,
  getQadaCategoryIds,
  getQadaMaxCount,
  getQadaDailyPaceMin,
  getQadaDailyPaceMax,
  getQadaRecentLogMax,
  createDefaultQadaLedger,
  clampQadaInt,
  normalizeQadaCount,
  ensureQadaLedgerState,
  cloneQadaLedger,
  getQadaTotalCount,
  isQadaValidHijriKey,
  normalizeQadaLedger,
  saveQadaLedger,
  loadQadaLedger,
  getQadaTotals,
  adjustQadaCount,
  setQadaCount,
  logQadaDay,
  calculateBulkQada,
  applyBulkQada,
  undoQadaChange,
  resetQadaLedger,
  computeQadaBulkDelta,
  applyQadaBulkCalculation,
  setQadaAutoAccrualEnabled,
  getPendingQadaAccrual,
  reconcilePendingQadaAccrual,
  formatQadaPendingSummary,
  renderTrackerQadaSummary,
  readQadaCalcInputs,
  renderQadaCalcPreview,
  renderQadaModal,
  openQadaModal,
  closeQadaModal,
  ensureTrackerMafatihShell,
  renderTrackerMafatihList,
  renderTrackerChecklist,
  renderTrackerHistory,
  readTrackerQadaCalcInputs,
  formatQadaCalcSummary,
  updateQadaCalcPreview,
  renderTrackerTab,
  isPlainQadaObject,
  isSafeQadaInt,
  createZeroQadaMap,
  cloneQadaMap,
  createEmptyQadaLedger,
  sanitizeQadaLogEntry,
  ensureQadaLedger,
  pushQadaRecentLog,
  computeQadaCategoryProgress,
  formatArabicGregorianDate,
  computeQadaProjection,
  adjustQadaCategory,
  setQadaDailyPace,
  applyQadaEstimator,
  undoQadaAction,
  serializeQadaLedgerBackup,
  validateQadaCategoryMapStrict,
  validateQadaLedgerImport,
  importQadaLedgerJson,
  exportQadaLedgerJson,
  updateQadaEstimatorPreview,
  renderTrackerQada,
  hideLibraryCollectionForms,
  getCatalogItemById,
  renderLibraryRecent,
  renderOfflineLibraryCard,
  refreshOfflinePackStatus,
  renderLibraryTab,
});

export {
  selectTasbihPreset,
  setTasbihCustomTarget,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  renderTasbihSurface,
  renderTasbihUI,
  tasbihTriggerEl,
  qadaTriggerEl,
  openTasbihModal,
  closeTasbihModal,
  openTasbihInTracker,
  QADA_CATEGORIES,
  QADA_MAX_RECONCILED_DATES,
  getQadaCategories,
  getQadaLedgerKey,
  getQadaAutoAccrualMaxDays,
  getQadaCategoryIds,
  getQadaMaxCount,
  getQadaDailyPaceMin,
  getQadaDailyPaceMax,
  getQadaRecentLogMax,
  createDefaultQadaLedger,
  clampQadaInt,
  normalizeQadaCount,
  ensureQadaLedgerState,
  cloneQadaLedger,
  getQadaTotalCount,
  isQadaValidHijriKey,
  normalizeQadaLedger,
  saveQadaLedger,
  loadQadaLedger,
  getQadaTotals,
  adjustQadaCount,
  setQadaCount,
  logQadaDay,
  calculateBulkQada,
  applyBulkQada,
  undoQadaChange,
  resetQadaLedger,
  computeQadaBulkDelta,
  applyQadaBulkCalculation,
  setQadaAutoAccrualEnabled,
  getPendingQadaAccrual,
  reconcilePendingQadaAccrual,
  formatQadaPendingSummary,
  renderTrackerQadaSummary,
  readQadaCalcInputs,
  renderQadaCalcPreview,
  renderQadaModal,
  openQadaModal,
  closeQadaModal,
  OBLIGATORY_SHORT_LABELS,
  ARABIC_SHORT_DOW,
  TRACKER_MAFATIH_PAGE_SIZE,
  ensureTrackerMafatihShell,
  renderTrackerMafatihList,
  renderTrackerChecklist,
  renderTrackerHistory,
  readTrackerQadaCalcInputs,
  formatQadaCalcSummary,
  updateQadaCalcPreview,
  renderTrackerTab,
  QADA_CATEGORY_META,
  QADA_GREGORIAN_MONTHS_AR,
  QADA_ALLOWED_BACKUP_KEYS,
  QADA_CATEGORY_SET,
  isPlainQadaObject,
  isSafeQadaInt,
  createZeroQadaMap,
  cloneQadaMap,
  createEmptyQadaLedger,
  sanitizeQadaLogEntry,
  ensureQadaLedger,
  pushQadaRecentLog,
  computeQadaCategoryProgress,
  formatArabicGregorianDate,
  computeQadaProjection,
  adjustQadaCategory,
  setQadaDailyPace,
  applyQadaEstimator,
  undoQadaAction,
  serializeQadaLedgerBackup,
  validateQadaCategoryMapStrict,
  validateQadaLedgerImport,
  importQadaLedgerJson,
  exportQadaLedgerJson,
  updateQadaEstimatorPreview,
  renderTrackerQada,
  hideLibraryCollectionForms,
  getCatalogItemById,
  renderLibraryRecent,
  renderOfflineLibraryCard,
  refreshOfflinePackStatus,
  renderLibraryTab
};
// @stitch-module-footer-end
