// Lazy ES module: tasbih-modal
import { insertBeforeAnchorOrBody } from "./shared-shell.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  state,
  ic,
  announceStatus,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_CUSTOM_PRESETS_MAX,
  sanitizeTasbihCustomLabel,
  normalizeTasbihPresetEntry,
  normalizeTasbihPresetProgress,
  getTasbihStageInfo,
  readTasbihStateFromStorage,
  markTasbihDirtyFields,
  saveTasbihState,
  scheduleTasbihStateSave,
  flushTasbihStateSave,
  vibrateTasbih,
  playTasbihSound,
  setTasbihFullAreaTap,
  syncTasbihFabBadge,
  isSafeObjectKey,
  formatArCount,
  prefersReducedMotion
} from "./state.js";

const TASBIH_MODAL_HTML = `<div class="modal-root tasbih-modal-root" id="tasbihModalRoot" hidden>
  <div class="m-scrim" id="tasbihModalScrim"></div>
  <div class="dialog tasbih-dialog" id="tasbihModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihDlgTitle">مسبحة الذكر</h3>
      <div class="dlg-actions tasbih-dlg-actions">
        <span class="tracker-pill tasbih-header-daily" id="tasbihDailyTotal">تسبيح اليوم: 0</span>
        <button type="button" class="icon-btn sl" id="tasbihDlgCloseBtn" aria-label="إغلاق المسبحة" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <div class="dlg-body" id="tasbihDlgBody">
      <div class="tasbih-preset-bar">
        <div class="tasbih-select-wrap" id="tasbihSelectWrap">
          <button type="button" class="tasbih-dropdown-trigger sl" id="tasbihPresetSelect" aria-haspopup="listbox" aria-expanded="false" aria-controls="tasbihPresetMenu">
            <span class="tasbih-dropdown-label" id="tasbihPresetLabel">تسبيح الزهراء</span>
            <svg class="ms s18 tasbih-select-chev" aria-hidden="true"><use href="#ic-expand_more"/></svg>
          </button>
          <div class="tasbih-dropdown-menu" id="tasbihPresetMenu" role="listbox" aria-label="صيغ التسبيح" hidden></div>
        </div>
        <button type="button" class="btn tonal sl tasbih-add-custom-btn" id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-controls="tasbihCustomModalRoot">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-add"/></svg>
          <span>إضافة ذكر</span>
        </button>
      </div>
      <div class="tasbih-saved-list" id="tasbihSavedList" role="group" aria-label="الأذكار المحفوظة" hidden></div>
      <div class="tasbih-stages" id="tasbihStages" hidden></div>
      <div class="tasbih-complete-banner" id="tasbihCompleteBanner" role="status" aria-live="polite" hidden>
        <span class="tasbih-complete-text">
          <svg class="ms s20" aria-hidden="true"><use href="#ic-check_circle-fill"/></svg>
          <span id="tasbihCompleteMsg">تقبل الله! أتممت الذكر</span>
        </span>
        <button type="button" class="btn btn-primary btn-sm sl tasbih-new-round-btn" id="tasbihNewRoundBtn">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-refresh"/></svg>
          <span>جولة جديدة</span>
        </button>
      </div>
      <div class="tasbih-tap-wrap">
        <div class="tasbih-dhikr-label" id="tasbihDhikrLabel">الله أكبر</div>
        <button type="button" class="tasbih-tap-btn sl" id="tasbihTapBtn" aria-label="عداد التسبيح">
          <svg class="tasbih-ring" viewBox="0 0 184 184" aria-hidden="true">
            <circle class="tasbih-ring-track" cx="92" cy="92" r="85"></circle>
            <circle class="tasbih-ring-fill" id="tasbihRingFill" cx="92" cy="92" r="85" stroke-dasharray="534.07" stroke-dashoffset="534.07"></circle>
          </svg>
          <span class="tasbih-count-main" id="tasbihCountMain">0</span>
          <span class="tasbih-count-sub" id="tasbihCountSub">من 34</span>
        </button>
        <div class="tasbih-total-line" id="tasbihTotalLine" hidden></div>
      </div>
      <div class="tasbih-actions">
        <button type="button" class="btn tonal sl" id="tasbihUndoBtn" aria-label="تراجع عن آخر تسبيحة">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-undo"/></svg>
          <span>تراجع</span>
        </button>
        <button type="button" class="btn outlined sl" id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-controls="tasbihResetModalRoot">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-refresh"/></svg>
          <span>تصفير</span>
        </button>
      </div>
    </div>
  </div>
</div>`;

const TASBIH_SUBMODALS_HTML = `<div class="modal-root tasbih-submodal-root" id="tasbihResetModalRoot" hidden>
  <div class="m-scrim" id="tasbihResetModalScrim"></div>
  <div class="dialog tasbih-submodal-dialog" id="tasbihResetModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihResetDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihResetDlgTitle">تأكيد تصفير العداد</h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl" id="tasbihResetDlgCloseBtn" aria-label="إغلاق" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <div class="dlg-body tasbih-submodal-body">
      <p class="tasbih-reset-confirm-text" id="tasbihResetConfirmText">هل تريد تصفير عداد التسبيح الحالي؟</p>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihResetCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-danger sl" id="tasbihResetConfirmBtn">تأكيد تصفير</button>
      </div>
    </div>
  </div>
</div>
<div class="modal-root tasbih-submodal-root" id="tasbihCustomModalRoot" hidden>
  <div class="m-scrim" id="tasbihCustomModalScrim"></div>
  <div class="dialog tasbih-submodal-dialog" id="tasbihCustomModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihCustomDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihCustomDlgTitle">إضافة ذكر مخصص</h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl" id="tasbihCustomDlgCloseBtn" aria-label="إغلاق" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <form class="dlg-body tasbih-submodal-body" id="tasbihCustomForm">
      <div class="tasbih-custom-field-group">
        <label for="tasbihCustomLabelInput">اسم الذكر:</label>
        <input type="text" class="tasbih-custom-name-input" id="tasbihCustomLabelInput" maxlength="60" placeholder="مثلاً: اللهم صل على محمد وآل محمد" aria-label="اسم الذكر المخصص" autocomplete="off">
      </div>
      <div class="tasbih-custom-target-group">
        <label for="tasbihCustomTargetInput">الهدف الاختياري:</label>
        <input type="number" class="tasbih-custom-target-input" id="tasbihCustomTargetInput" min="1" max="10000" inputmode="numeric" placeholder="مفتوح" aria-label="العدد المستهدف للذكر المخصص">
      </div>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihCustomCancelBtn">إلغاء</button>
        <button type="submit" class="btn btn-primary sl tasbih-custom-save-btn" id="tasbihCustomSaveBtn">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-add"/></svg>
          <span id="tasbihCustomSaveLabel">حفظ الذكر</span>
        </button>
      </div>
    </form>
  </div>
</div>`;


function ensureTasbihSubModals() {
  if (typeof document === "undefined" || document.getElementById("tasbihResetModalRoot")) return;
  insertBeforeAnchorOrBody(TASBIH_SUBMODALS_HTML);
}

function ensureTasbihOverlay() {
  if (typeof document === "undefined" || document.getElementById("tasbihModalRoot")) return;
  if (document.body?.dataset?.page === "tracker" || document.getElementById("trackerTasbihTapBtn")) return;
  insertBeforeAnchorOrBody(TASBIH_MODAL_HTML);
}

ensureTasbihOverlay();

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
const recordWorshipDhikr = (...args) => coreHooks.recordWorshipDhikr(...args);
const flushWorshipHistorySave = (...args) => coreHooks.flushWorshipHistorySave?.(...args);
const flushPendingTasbihPersistence = (...args) => coreHooks.flushPendingTasbihPersistence?.(...args);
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
const setBackgroundInert = (...args) => coreHooks.setBackgroundInert(...args);
const isAnyOverlayOpen = (...args) => coreHooks.isAnyOverlayOpen(...args);
const closeModal = (...args) => coreHooks.closeModal(...args);
const exportBackupToFile = (...args) => coreHooks.exportBackupToFile(...args);
const openBackupModal = (...args) => coreHooks.openBackupModal(...args);


let editingCustomPresetId = null;
let tasbihResetTriggerEl = null;
let tasbihCustomTriggerEl = null;
let openTasbihDropdownPrefix = null;

function ensureTasbihPresetProgressMap(tasbih = state.tasbih) {
  if (!tasbih.presetProgress || typeof tasbih.presetProgress !== "object" || Array.isArray(tasbih.presetProgress)) {
    tasbih.presetProgress = {};
  }
  return tasbih.presetProgress;
}

function syncActivePresetProgressToMap(tasbih = state.tasbih) {
  const map = ensureTasbihPresetProgressMap(tasbih);
  if (typeof tasbih.presetId === "string" && isSafeObjectKey(tasbih.presetId)) {
    map[tasbih.presetId] = {
      stage: Number.isInteger(tasbih.stage) && tasbih.stage >= 0 ? tasbih.stage : 0,
      count: Number.isInteger(tasbih.count) && tasbih.count >= 0 ? tasbih.count : 0,
      completed: Boolean(tasbih.completed)
    };
  }
  return map;
}

function closeTasbihDropdown(prefix = null, { restoreFocus = false } = {}) {
  const prefixes = prefix ? [prefix] : ["tasbih", "trackerTasbih"];
  for (const p of prefixes) {
    const menu = $(`#${p}PresetMenu`);
    const trigger = $(`#${p}PresetSelect`);
    const wasOpen = Boolean(menu && !menu.hidden);
    if (menu) menu.hidden = true;
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    if (openTasbihDropdownPrefix === p) openTasbihDropdownPrefix = null;
    if (wasOpen && restoreFocus && trigger && typeof trigger.focus === "function") {
      trigger.focus({ preventScroll: true });
    }
  }
}

function openTasbihDropdown(prefix) {
  const menu = $(`#${prefix}PresetMenu`);
  const trigger = $(`#${prefix}PresetSelect`);
  if (!menu || !trigger) return false;
  const other = prefix === "tasbih" ? "trackerTasbih" : "tasbih";
  closeTasbihDropdown(other);
  menu.hidden = false;
  trigger.setAttribute("aria-expanded", "true");
  openTasbihDropdownPrefix = prefix;
  const activeOpt = menu.querySelector?.('[aria-selected="true"]') || menu.querySelector?.(".tasbih-dropdown-item");
  if (activeOpt && typeof activeOpt.focus === "function") {
    activeOpt.focus({ preventScroll: true });
  }
  return true;
}

function toggleTasbihDropdown(prefix) {
  const menu = $(`#${prefix}PresetMenu`);
  if (!menu) return false;
  if (!menu.hidden) {
    closeTasbihDropdown(prefix, { restoreFocus: true });
    return false;
  }
  return openTasbihDropdown(prefix);
}

function hideTasbihResetConfirm({ restoreFocus = false } = {}) {
  const root = $("#tasbihResetModalRoot");
  if (root && !root.hidden) {
    root.hidden = true;
    const tasbihRoot = $("#tasbihModalRoot");
    if (tasbihRoot && !tasbihRoot.hidden) {
      tasbihRoot.inert = false;
    }
    if (!isAnyOverlayOpen()) {
      setBackgroundInert(false);
    }
  }
  const target = tasbihResetTriggerEl;
  tasbihResetTriggerEl = null;
  if (restoreFocus && target && target.isConnected && typeof target.focus === "function") {
    target.focus({ preventScroll: true });
  }
}

function openTasbihResetConfirm(prefix = "tasbih", triggerEl = null) {
  closeTasbihDropdown();
  ensureTasbihSubModals();
  coreHooks.ensureOverlaysCss?.();
  const root = $("#tasbihResetModalRoot");
  if (!root) {
    resetTasbih();
    return false;
  }
  tasbihResetTriggerEl = triggerEl || $(`#${prefix}ResetBtn`) || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const info = getTasbihStageInfo(state.tasbih);
  const msgEl = $("#tasbihResetConfirmText");
  if (msgEl) {
    msgEl.textContent = `هل تريد تصفير عداد «${info.preset.name}»؟`;
  }
  const tasbihRoot = $("#tasbihModalRoot");
  if (tasbihRoot && !tasbihRoot.hidden) {
    tasbihRoot.inert = true;
  } else {
    setBackgroundInert(true);
  }
  root.hidden = false;
  const focusEl = $("#tasbihResetCancelBtn") || $("#tasbihResetConfirmBtn") || $("#tasbihResetModalDialog");
  if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
  return true;
}

function closeTasbihCustomModal({ restoreFocus = true } = {}) {
  editingCustomPresetId = null;
  const root = $("#tasbihCustomModalRoot");
  if (root && !root.hidden) {
    root.hidden = true;
    const tasbihRoot = $("#tasbihModalRoot");
    if (tasbihRoot && !tasbihRoot.hidden) {
      tasbihRoot.inert = false;
    }
    if (!isAnyOverlayOpen()) {
      setBackgroundInert(false);
    }
  }
  const target = tasbihCustomTriggerEl;
  tasbihCustomTriggerEl = null;
  if (restoreFocus && target && target.isConnected && typeof target.focus === "function") {
    target.focus({ preventScroll: true });
  }
}

function openTasbihCustomModal({ editPresetId = null, triggerEl = null } = {}) {
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  ensureTasbihSubModals();
  coreHooks.ensureOverlaysCss?.();
  const root = $("#tasbihCustomModalRoot");
  if (!root) return false;

  const list = Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : [];
  const found = editPresetId ? list.find(p => p && p.id === editPresetId) : null;
  editingCustomPresetId = found ? found.id : null;

  const titleEl = $("#tasbihCustomDlgTitle");
  const saveLabelEl = $("#tasbihCustomSaveLabel");
  const labelInput = $("#tasbihCustomLabelInput");
  const targetInput = $("#tasbihCustomTargetInput");
  if (titleEl) titleEl.textContent = found ? "تعديل الذكر" : "إضافة ذكر مخصص";
  if (saveLabelEl) saveLabelEl.textContent = found ? "حفظ التعديل" : "حفظ الذكر";
  if (labelInput) labelInput.value = found ? found.label : "";
  if (targetInput) targetInput.value = found && found.target ? String(found.target) : "";

  tasbihCustomTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const tasbihRoot = $("#tasbihModalRoot");
  if (tasbihRoot && !tasbihRoot.hidden) {
    tasbihRoot.inert = true;
  } else {
    setBackgroundInert(true);
  }
  root.hidden = false;
  if (labelInput && typeof labelInput.focus === "function") {
    labelInput.focus();
  } else {
    const dlg = $("#tasbihCustomModalDialog");
    if (dlg && typeof dlg.focus === "function") dlg.focus();
  }
  if (found) announceStatus(`تعديل الذكر ${found.label}`);
  return true;
}

function isValidActiveTasbihPresetId(presetId, tasbih = state.tasbih) {
  if (typeof presetId !== "string" || !presetId) return false;
  if (Object.hasOwn(TASBIH_PRESETS, presetId)) return true;
  const saved = tasbih && Array.isArray(tasbih.customPresets) ? tasbih.customPresets : [];
  return saved.some(p => p && p.id === presetId);
}

function restoreTasbihSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return;
  const latest = readTasbihStateFromStorage();
  const baseCustomPresets = latest ? latest.customPresets : (state.tasbih.customPresets || []);
  if (!isValidActiveTasbihPresetId(snapshot.presetId, { customPresets: baseCustomPresets })) return;
  const nextCustomTarget = latest ? latest.customTarget : state.tasbih.customTarget;
  const baseProgress = {
    ...(latest && latest.presetProgress ? latest.presetProgress : {}),
    ...(state.tasbih.presetProgress || {})
  };
  const restoredEntry = normalizeTasbihPresetEntry(snapshot, snapshot.presetId, nextCustomTarget, baseCustomPresets);
  baseProgress[snapshot.presetId] = { ...restoredEntry };
  state.tasbih = {
    presetId: snapshot.presetId,
    stage: restoredEntry.stage,
    count: restoredEntry.count,
    completed: restoredEntry.completed,
    customTarget: nextCustomTarget,
    haptic: latest ? latest.haptic !== false : state.tasbih.haptic !== false,
    sound: latest ? latest.sound === true : state.tasbih.sound === true,
    fullAreaTap: latest ? latest.fullAreaTap === true : state.tasbih.fullAreaTap === true,
    customLabel: latest ? latest.customLabel : (state.tasbih.customLabel || ""),
    customPresets: baseCustomPresets,
    presetProgress: normalizeTasbihPresetProgress(baseProgress, nextCustomTarget, baseCustomPresets)
  };
  markTasbihDirtyFields("counter");
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  announceStatus("تمت استعادة عداد التسبيح");
}

function selectTasbihPreset(presetId, { forceReset = false } = {}) {
  const latest = readTasbihStateFromStorage();
  const mergedCustomPresets = latest && Array.isArray(latest.customPresets)
    ? latest.customPresets
    : (Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : []);
  if (!isValidActiveTasbihPresetId(presetId, { customPresets: mergedCustomPresets })) return;
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  const samePreset = state.tasbih.presetId === presetId;
  if (!samePreset || forceReset) {
    const nextCustomTarget = latest ? latest.customTarget : state.tasbih.customTarget;
    const mergedProgress = {
      ...(latest && latest.presetProgress ? latest.presetProgress : {}),
      ...(state.tasbih.presetProgress || {})
    };
    if (typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)) {
      mergedProgress[state.tasbih.presetId] = {
        stage: Number.isInteger(state.tasbih.stage) && state.tasbih.stage >= 0 ? state.tasbih.stage : 0,
        count: Number.isInteger(state.tasbih.count) && state.tasbih.count >= 0 ? state.tasbih.count : 0,
        completed: Boolean(state.tasbih.completed)
      };
    }
    const nextEntry = forceReset
      ? { stage: 0, count: 0, completed: false }
      : normalizeTasbihPresetEntry(mergedProgress[presetId], presetId, nextCustomTarget, mergedCustomPresets);
    mergedProgress[presetId] = { ...nextEntry };
    state.tasbih = {
      presetId,
      stage: nextEntry.stage,
      count: nextEntry.count,
      completed: nextEntry.completed,
      customTarget: nextCustomTarget,
      haptic: latest ? latest.haptic !== false : state.tasbih.haptic !== false,
      sound: latest ? latest.sound === true : state.tasbih.sound === true,
      fullAreaTap: latest ? latest.fullAreaTap === true : state.tasbih.fullAreaTap === true,
      customLabel: latest ? latest.customLabel : (state.tasbih.customLabel || ""),
      customPresets: mergedCustomPresets,
      presetProgress: normalizeTasbihPresetProgress(mergedProgress, nextCustomTarget, mergedCustomPresets)
    };
    markTasbihDirtyFields("counter");
    saveTasbihState();
  } else {
    flushTasbihStateSave();
  }
  flushWorshipHistorySave();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: !samePreset });
}

function startNewTasbihRound() {
  hideTasbihResetConfirm();
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  syncActivePresetProgressToMap(state.tasbih);
  markTasbihDirtyFields("counter");
  saveTasbihState();
  flushWorshipHistorySave();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: false });
  announceStatus("بدء جولة تسبيح جديدة");
  return true;
}

function updateTasbihCustomPreset(presetId, { label, target } = {}) {
  if (typeof presetId !== "string" || !presetId) return { ok: false, reason: "invalid_id" };
  const latest = readTasbihStateFromStorage();
  const list = latest && Array.isArray(latest.customPresets)
    ? latest.customPresets.slice()
    : (Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets.slice() : []);
  const idx = list.findIndex(p => p && p.id === presetId);
  if (idx < 0) return { ok: false, reason: "not_found" };
  const cleanLabel = sanitizeTasbihCustomLabel(label !== undefined ? String(label) : list[idx].label);
  if (!cleanLabel) {
    toast("يرجى كتابة اسم الذكر قبل الحفظ", { variant: "warn" });
    return { ok: false, reason: "empty_label" };
  }
  const rawTarget = target !== undefined ? target : list[idx].target;
  const parsedTarget = Number.isInteger(rawTarget) && rawTarget >= 1 && rawTarget <= 10000
    ? rawTarget
    : null;
  const updated = { id: presetId, label: cleanLabel, target: parsedTarget };
  list[idx] = updated;
  state.tasbih.customPresets = list;
  const progressMap = ensureTasbihPresetProgressMap(state.tasbih);
  if (state.tasbih.presetId === presetId) {
    if (parsedTarget && state.tasbih.count > parsedTarget) {
      state.tasbih.count = parsedTarget;
    }
    state.tasbih.completed = Boolean(parsedTarget && state.tasbih.count >= parsedTarget);
    syncActivePresetProgressToMap(state.tasbih);
    markTasbihDirtyFields("counter");
  } else if (progressMap[presetId]) {
    progressMap[presetId] = normalizeTasbihPresetEntry(progressMap[presetId], presetId, state.tasbih.customTarget, list);
    markTasbihDirtyFields("counter");
  }
  editingCustomPresetId = null;
  markTasbihDirtyFields("customPresets");
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  toast(`تم تحديث الذكر: ${cleanLabel}`);
  announceStatus(`تم تحديث الذكر ${cleanLabel}`);
  return { ok: true, preset: updated };
}

function beginEditTasbihCustomPreset(presetId, triggerEl = null) {
  const list = Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : [];
  const found = list.find(p => p && p.id === presetId);
  if (!found) return false;
  return openTasbihCustomModal({ editPresetId: found.id, triggerEl });
}

function saveTasbihCustomPreset({ label, target } = {}) {
  const latest = readTasbihStateFromStorage();
  const baseProgress = {
    ...(latest && latest.presetProgress ? latest.presetProgress : {}),
    ...(state.tasbih.presetProgress || {})
  };
  if (typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)) {
    baseProgress[state.tasbih.presetId] = {
      stage: Number.isInteger(state.tasbih.stage) && state.tasbih.stage >= 0 ? state.tasbih.stage : 0,
      count: Number.isInteger(state.tasbih.count) && state.tasbih.count >= 0 ? state.tasbih.count : 0,
      completed: Boolean(state.tasbih.completed)
    };
  }
  if (latest) {
    state.tasbih = {
      ...latest,
      ...state.tasbih,
      haptic: latest.haptic,
      sound: latest.sound,
      customPresets: Array.isArray(latest.customPresets) ? latest.customPresets : (state.tasbih.customPresets || []),
      presetProgress: baseProgress
    };
  }
  const cleanLabel = sanitizeTasbihCustomLabel(label !== undefined ? String(label) : state.tasbih.customLabel);
  if (!cleanLabel) {
    toast("يرجى كتابة اسم الذكر قبل الحفظ", { variant: "warn" });
    return { ok: false, reason: "empty_label" };
  }
  const list = Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets.slice() : [];
  if (list.length >= TASBIH_CUSTOM_PRESETS_MAX) {
    toast(`وصلت للحد الأقصى للأذكار المحفوظة (${TASBIH_CUSTOM_PRESETS_MAX})`, { variant: "warn" });
    return { ok: false, reason: "limit_reached" };
  }
  const rawTarget = target !== undefined ? target : state.tasbih.customTarget;
  const parsedTarget = Number.isInteger(rawTarget) && rawTarget >= 1 && rawTarget <= 10000
    ? rawTarget
    : null;
  let id = `custom:dhikr_${Date.now().toString(36)}`;
  while (list.some(p => p.id === id)) {
    id = `custom:dhikr_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  }
  const entry = { id, label: cleanLabel, target: parsedTarget };
  list.push(entry);
  baseProgress[id] = { stage: 0, count: 0, completed: false };
  state.tasbih.customPresets = list;
  state.tasbih.presetId = id;
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  state.tasbih.presetProgress = normalizeTasbihPresetProgress(baseProgress, state.tasbih.customTarget, list);
  markTasbihDirtyFields("customPresets", "counter");
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  toast(`تم حفظ الذكر: ${cleanLabel}`);
  announceStatus(`تم حفظ الذكر ${cleanLabel}`);
  return { ok: true, preset: entry };
}

function deleteTasbihCustomPreset(presetId) {
  if (typeof presetId !== "string" || !presetId) return false;
  const latest = readTasbihStateFromStorage();
  const baseList = latest && Array.isArray(latest.customPresets)
    ? latest.customPresets
    : (Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : []);
  const nextList = baseList.filter(p => p && p.id !== presetId);
  if (nextList.length === baseList.length) return false;
  const mergedProgress = {
    ...(latest && latest.presetProgress ? latest.presetProgress : {}),
    ...(state.tasbih.presetProgress || {})
  };
  delete mergedProgress[presetId];
  state.tasbih.customPresets = nextList;
  if (editingCustomPresetId === presetId) {
    closeTasbihCustomModal({ restoreFocus: false });
  }
  if (state.tasbih.presetId === presetId) {
    const customEntry = normalizeTasbihPresetEntry(mergedProgress.custom, "custom", state.tasbih.customTarget, nextList);
    mergedProgress.custom = { ...customEntry };
    state.tasbih.presetId = "custom";
    state.tasbih.stage = customEntry.stage;
    state.tasbih.count = customEntry.count;
    state.tasbih.completed = customEntry.completed;
  }
  state.tasbih.presetProgress = normalizeTasbihPresetProgress(mergedProgress, state.tasbih.customTarget, nextList);
  markTasbihDirtyFields("customPresets", "counter");
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  toast("تم حذف الذكر المحفوظ");
  announceStatus("تم حذف الذكر المحفوظ");
  return true;
}

function tapTasbih() {
  closeTasbihDropdown();
  hideTasbihResetConfirm();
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
      playTasbihSound("stage");
      const nextStage = info.preset.stages[state.tasbih.stage];
      const targetLabel = formatArCount(nextStage.target, {
        one: "مرة واحدة",
        two: "مرتين",
        few: "مرات",
        many: "مرة",
        other: "مرة"
      });
      announceStatus(`الانتقال إلى ${nextStage.label} (${targetLabel})`);
    } else {
      state.tasbih.count = info.target;
      state.tasbih.completed = true;
      event = "complete";
      vibrateTasbih("complete");
      playTasbihSound("complete");
      announceStatus(info.preset.completeMsg);
    }
  } else {
    vibrateTasbih("tap");
    playTasbihSound("tap");
  }

  syncActivePresetProgressToMap(state.tasbih);
  const prevDhikrTotal = getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
  const shouldFlush = event === "stage" || event === "complete";
  recordWorshipDhikr(1, event === "complete", undefined, { flush: shouldFlush });
  markTasbihDirtyFields("counter");
  if (shouldFlush) {
    saveTasbihState();
  } else {
    scheduleTasbihStateSave();
  }
  syncTasbihFabBadge();
  renderTasbihUI();
  lazyHooks.updateTrackerHistoryDhikrInPlace?.({
    recomputeStreaks: prevDhikrTotal === 0 || event === "complete"
  });
  return { event, ...getTasbihStageInfo(state.tasbih) };
}

function undoTasbih() {
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  const info = getTasbihStageInfo(state.tasbih);
  const wasCompleted = Boolean(state.tasbih.completed);
  let crossedStage = false;
  if (state.tasbih.completed) {
    state.tasbih.completed = false;
    state.tasbih.count = Math.max(0, state.tasbih.count - 1);
  } else if (state.tasbih.count > 0) {
    state.tasbih.count -= 1;
  } else if (state.tasbih.stage > 0) {
    state.tasbih.stage -= 1;
    crossedStage = true;
    const prevTarget = info.preset.stages[state.tasbih.stage].target || 1;
    state.tasbih.count = Math.max(0, prevTarget - 1);
  } else {
    return;
  }
  syncActivePresetProgressToMap(state.tasbih);
  const prevDhikrTotal = getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
  const shouldFlush = wasCompleted || crossedStage;
  recordWorshipDhikr(-1, false, undefined, { flush: shouldFlush });
  markTasbihDirtyFields("counter");
  if (shouldFlush) {
    saveTasbihState();
  } else {
    scheduleTasbihStateSave();
  }
  syncTasbihFabBadge();
  renderTasbihUI();
  const nextDhikrTotal = getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
  lazyHooks.updateTrackerHistoryDhikrInPlace?.({
    recomputeStreaks: (prevDhikrTotal > 0 && nextDhikrTotal === 0) || wasCompleted
  });
}

function resetTasbih() {
  hideTasbihResetConfirm({ restoreFocus: true });
  const hadProgress = state.tasbih.stage > 0 || state.tasbih.count > 0 || state.tasbih.completed;
  const prevSnapshot = hadProgress
    ? {
        presetId: state.tasbih.presetId,
        stage: state.tasbih.stage,
        count: state.tasbih.count,
        completed: Boolean(state.tasbih.completed)
      }
    : null;
  const latest = readTasbihStateFromStorage();
  if (latest) {
    state.tasbih.haptic = latest.haptic;
    state.tasbih.customTarget = latest.customTarget;
  }
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  syncActivePresetProgressToMap(state.tasbih);
  markTasbihDirtyFields("counter");
  saveTasbihState();
  flushWorshipHistorySave();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  announceStatus("تم تصفير عداد التسبيح");
  if (prevSnapshot) {
    toast("تم تصفير عداد التسبيح", {
      variant: "info",
      actionLabel: "تراجع",
      onAction: () => restoreTasbihSnapshot(prevSnapshot)
    });
  }
}

function renderTasbihSurface(prefix, { forceRebuild = false } = {}) {
  const id = name => $(`#${prefix}${name}`);
  const presetSelect = id("PresetSelect");
  const presetLabel = id("PresetLabel");
  const presetMenu = id("PresetMenu");
  const savedList = id("SavedList");
  const stagesEl = id("Stages");
  const completeBanner = id("CompleteBanner");
  const completeMsg = id("CompleteMsg");
  const dhikrLabel = id("DhikrLabel");
  const tapBtn = id("TapBtn");
  const countMain = id("CountMain");
  const countSub = id("CountSub");
  const totalLine = id("TotalLine");
  const ringFill = id("RingFill");
  const undoBtn = id("UndoBtn");
  const dailyTotalPill = id("DailyTotal");
  if (!presetSelect || !tapBtn) return;

  const info = getTasbihStageInfo(state.tasbih);
  const { preset, stageIndex, stage, target, totalTarget, totalCount } = info;
  const customPresets = Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : [];

  if (presetLabel && presetLabel.textContent !== preset.name) {
    presetLabel.textContent = preset.name;
  }
  presetSelect.setAttribute("aria-label", `${preset.name}، اختيار صيغة التسبيح`);
  if (presetSelect.dataset) {
    presetSelect.dataset.value = preset.id;
  }

  if (presetMenu) {
    const optionsSig = customPresets.map(p => `${p.id}:${p.label}`).join(";");
    const needsPresetRebuild =
      forceRebuild ||
      presetMenu.dataset?.tasbihPresetsReady !== "1" ||
      presetMenu.dataset?.optionsSig !== optionsSig;

    if (needsPresetRebuild) {
      const builtInOpts = TASBIH_PRESET_ORDER.map(pid => {
        if (typeof pid !== "string" || !Object.hasOwn(TASBIH_PRESETS, pid)) return "";
        const p = TASBIH_PRESETS[pid];
        const isSel = p.id === preset.id;
        return `<button type="button" class="tasbih-dropdown-item sl" role="option" data-preset-id="${escapeHtml(p.id)}" aria-selected="${isSel}">` +
          `<span class="tasbih-dropdown-item-text">${escapeHtml(p.name)}</span>` +
          `<svg class="ms s18 tasbih-dropdown-check" aria-hidden="true"><use href="#ic-check"/></svg>` +
          `</button>`;
      }).join("");
      const customOpts = customPresets.map(cp => {
        const isSel = cp.id === preset.id;
        return `<button type="button" class="tasbih-dropdown-item sl" role="option" data-preset-id="${escapeHtml(cp.id)}" aria-selected="${isSel}">` +
          `<span class="tasbih-dropdown-item-text">${escapeHtml(cp.label)}</span>` +
          `<svg class="ms s18 tasbih-dropdown-check" aria-hidden="true"><use href="#ic-check"/></svg>` +
          `</button>`;
      }).join("");
      presetMenu.innerHTML = builtInOpts + customOpts;
      $$(".tasbih-dropdown-item", presetMenu).forEach(optBtn => {
        optBtn.onclick = () => {
          const pid = optBtn.dataset.presetId;
          closeTasbihDropdown(prefix, { restoreFocus: true });
          selectTasbihPreset(pid, { forceReset: false });
        };
      });
      if (presetMenu.dataset) {
        presetMenu.dataset.tasbihPresetsReady = "1";
        presetMenu.dataset.optionsSig = optionsSig;
        presetMenu.dataset.activePresetId = preset.id;
      }
    } else if (presetMenu.dataset?.activePresetId !== preset.id) {
      const opts = presetMenu.children || [];
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i];
        if (!opt || typeof opt.setAttribute !== "function") continue;
        opt.setAttribute("aria-selected", String(opt.dataset?.presetId === preset.id));
      }
      if (presetMenu.dataset) presetMenu.dataset.activePresetId = preset.id;
    }
  }

  if (savedList) {
    const savedSig = customPresets.length > 0
      ? `${preset.id}|${customPresets.map(p => `${p.id}:${p.label}:${p.target ?? ""}`).join(";")}`
      : "";
    if (!customPresets.length) {
      savedList.hidden = true;
      if (savedList.dataset?.savedSig) {
        savedList.innerHTML = "";
        savedList.dataset.savedSig = "";
      }
    } else {
      savedList.hidden = false;
      if (forceRebuild || savedList.dataset?.savedSig !== savedSig) {
        savedList.innerHTML = customPresets.map(cp => {
          const active = cp.id === preset.id;
          const safeLabel = escapeHtml(cp.label);
          return `<div class="tasbih-saved-chip${active ? " is-active" : ""}">` +
            `<button type="button" class="tasbih-saved-select sl" data-tasbih-custom-id="${escapeHtml(cp.id)}" aria-pressed="${active}">` +
            `<span>${safeLabel}</span></button>` +
            `<button type="button" class="tasbih-saved-edit sl" data-tasbih-custom-edit="${escapeHtml(cp.id)}" aria-label="تعديل ${safeLabel}" title="تعديل">${ic("edit", "s16")}</button>` +
            `<button type="button" class="tasbih-saved-del sl" data-tasbih-custom-del="${escapeHtml(cp.id)}" aria-label="حذف ${safeLabel}" title="حذف">${ic("close", "s16")}</button>` +
            `</div>`;
        }).join("");
        $$(".tasbih-saved-select", savedList).forEach(btn => {
          btn.onclick = () => selectTasbihPreset(btn.dataset.tasbihCustomId, { forceReset: false });
        });
        $$(".tasbih-saved-edit", savedList).forEach(btn => {
          btn.onclick = () => beginEditTasbihCustomPreset(btn.dataset.tasbihCustomEdit, btn);
        });
        $$(".tasbih-saved-del", savedList).forEach(btn => {
          btn.onclick = () => deleteTasbihCustomPreset(btn.dataset.tasbihCustomDel);
        });
        if (savedList.dataset) savedList.dataset.savedSig = savedSig;
      }
    }
  }

  if (preset.stages.length > 1) {
    stagesEl.hidden = false;
    const needsStagesRebuild =
      forceRebuild ||
      stagesEl.dataset?.presetId !== preset.id ||
      stagesEl.childElementCount !== preset.stages.length;

    if (needsStagesRebuild) {
      stagesEl.innerHTML = preset.stages.map((s, idx) => {
        const isDone = state.tasbih.completed || idx < stageIndex;
        const isActive = !state.tasbih.completed && idx === stageIndex;
        const stageDoneCount = isDone ? s.target : (isActive ? state.tasbih.count : 0);
        return `<div class="tasbih-stage-pill${isDone ? " done" : (isActive ? " active" : "")}"><span>${s.label}</span><span class="tasbih-stage-num">${stageDoneCount}/${s.target}</span></div>`;
      }).join("");
      if (stagesEl.dataset) stagesEl.dataset.presetId = preset.id;
    } else {
      const pills = stagesEl.children;
      for (let idx = 0; idx < preset.stages.length; idx++) {
        const s = preset.stages[idx];
        const pill = pills[idx];
        if (!pill) continue;
        const isDone = state.tasbih.completed || idx < stageIndex;
        const isActive = !state.tasbih.completed && idx === stageIndex;
        const stageDoneCount = isDone ? s.target : (isActive ? state.tasbih.count : 0);
        pill.classList.toggle("done", isDone);
        pill.classList.toggle("active", isActive);
        const numEl = pill.querySelector ? pill.querySelector(".tasbih-stage-num") : null;
        const nextText = `${stageDoneCount}/${s.target}`;
        if (numEl && numEl.textContent !== nextText) {
          numEl.textContent = nextText;
        }
      }
    }
  } else {
    stagesEl.hidden = true;
    if (forceRebuild || stagesEl.childElementCount > 0 || stagesEl.dataset?.presetId) {
      stagesEl.innerHTML = "";
      if (stagesEl.dataset) stagesEl.dataset.presetId = "";
    }
  }

  completeBanner.hidden = !state.tasbih.completed;
  if (completeMsg) completeMsg.textContent = preset.completeMsg;

  const countStr = String(state.tasbih.count);
  const subStr = target ? `من ${target}` : "عدّ حر";
  dhikrLabel.textContent = stage.label;
  countMain.textContent = countStr;
  countSub.textContent = subStr;
  tapBtn.classList.toggle("is-complete", state.tasbih.completed);
  tapBtn.setAttribute("aria-label", buildAccessibleButtonLabel(
    [countStr, subStr],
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

  if (prefix === "tasbih") {
    const dlgBody = $("#tasbihDlgBody");
    if (dlgBody) dlgBody.classList.toggle("is-full-tap", state.tasbih.fullAreaTap === true);
  } else if (prefix === "trackerTasbih") {
    const trackerCard = $("#trackerTasbihCard");
    if (trackerCard) trackerCard.classList.toggle("is-full-tap", state.tasbih.fullAreaTap === true);
  }

  if (dailyTotalPill) {
    const stats = getTodayWorshipDhikrStats(state.worshipHistory);
    dailyTotalPill.textContent = stats.todayTasbihSessions > 0
      ? `تسبيح اليوم: ${stats.todayDhikrTotal} (${formatArCount(stats.todayTasbihSessions, { one: "جلسة مكتملة واحدة", two: "جلستان مكتملتان", few: "جلسات مكتملة", many: "جلسة مكتملة", other: "جلسة مكتملة" })})`
      : `تسبيح اليوم: ${stats.todayDhikrTotal}`;
  }
}

function renderTasbihUI(options = {}) {
  renderTasbihSurface("tasbih", options);
  renderTasbihSurface("trackerTasbih", options);
}


let tasbihTriggerEl = null;

function openTasbihModal({ presetId = null, triggerEl = null } = {}) {
  closeHeaderPopovers();
  dismissToast();
  if (typeof presetId === "string" && Object.hasOwn(TASBIH_PRESETS, presetId)) {
    selectTasbihPreset(presetId, { forceReset: false });
  } else {
    renderTasbihUI();
  }
  const root = $("#tasbihModalRoot");
  if (!root) {
    openTasbihInTracker(presetId);
    return;
  }
  if (root.hidden) {
    tasbihTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : $("#tasbihFab"));
  }
  setBackgroundInert(true);
  const detailRoot = $("#modalRoot");
  if (detailRoot && !detailRoot.hidden) detailRoot.inert = true;
  const readerView = $("#readerView");
  if (readerView && !readerView.hidden) {
    lazyHooks.pauseReaderAutoScroll?.();
    readerView.inert = true;
  }
  root.hidden = false;
  const fab = $("#tasbihFab");
  if (fab) fab.setAttribute("aria-expanded", "true");
  const focusTarget = $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog");
  if (focusTarget) focusTarget.focus();
}

function closeTasbihModal() {
  flushPendingTasbihPersistence();
  closeTasbihDropdown();
  closeTasbihCustomModal({ restoreFocus: false });
  hideTasbihResetConfirm({ restoreFocus: false });
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  const fab = $("#tasbihFab");
  if (fab) fab.setAttribute("aria-expanded", "false");
  const detailRoot = $("#modalRoot");
  if (detailRoot) detailRoot.inert = false;
  const readerView = $("#readerView");
  if (readerView) readerView.inert = false;
  if (!isAnyOverlayOpen()) {
    setBackgroundInert(false);
  }
  const target = tasbihTriggerEl;
  tasbihTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#tasbihFab")) {
  $("#tasbihFab").onclick = () => {
    if (document.body?.dataset?.page === "tracker" || state.activeTab === "tracker") {
      openTasbihInTracker();
    } else {
      openTasbihModal({ triggerEl: $("#tasbihFab") });
    }
  };
}
function bindTasbihSurfaceControls(prefix) {
  const presetSelect = $(`#${prefix}PresetSelect`);
  const presetMenu = $(`#${prefix}PresetMenu`);
  if (presetSelect) {
    presetSelect.onclick = () => toggleTasbihDropdown(prefix);
    presetSelect.onkeydown = e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openTasbihDropdown(prefix);
      } else if (e.key === "Escape" && presetMenu && !presetMenu.hidden) {
        e.preventDefault();
        e.stopPropagation();
        closeTasbihDropdown(prefix, { restoreFocus: true });
      }
    };
  }
  if (presetMenu) {
    presetMenu.onkeydown = e => {
      const items = $$(".tasbih-dropdown-item", presetMenu);
      if (!items.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const cur = items.indexOf(document.activeElement);
        let next = 0;
        if (e.key === "Home") next = 0;
        else if (e.key === "End") next = items.length - 1;
        else if (e.key === "ArrowDown") next = (cur + 1 + items.length) % items.length;
        else next = (cur - 1 + items.length) % items.length;
        items[next]?.focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeTasbihDropdown(prefix, { restoreFocus: true });
      } else if (e.key === "Tab") {
        closeTasbihDropdown(prefix, { restoreFocus: false });
      }
    };
  }
  const addCustomBtn = $(`#${prefix}AddCustomBtn`);
  if (addCustomBtn) {
    addCustomBtn.onclick = () => openTasbihCustomModal({ editPresetId: null, triggerEl: addCustomBtn });
  }
  const tapBtn = $(`#${prefix}TapBtn`);
  if (tapBtn) tapBtn.onclick = () => tapTasbih();
  const undoBtn = $(`#${prefix}UndoBtn`);
  if (undoBtn) undoBtn.onclick = () => undoTasbih();
  const resetBtn = $(`#${prefix}ResetBtn`);
  if (resetBtn) resetBtn.onclick = () => openTasbihResetConfirm(prefix, resetBtn);
  const newRoundBtn = $(`#${prefix}NewRoundBtn`);
  if (newRoundBtn) newRoundBtn.onclick = () => startNewTasbihRound();
}

function bindTasbihSubModalControls() {
  const resetConfirmBtn = $("#tasbihResetConfirmBtn");
  if (resetConfirmBtn) resetConfirmBtn.onclick = () => resetTasbih();
  const resetCancelBtn = $("#tasbihResetCancelBtn");
  if (resetCancelBtn) resetCancelBtn.onclick = () => hideTasbihResetConfirm({ restoreFocus: true });
  const resetCloseBtn = $("#tasbihResetDlgCloseBtn");
  if (resetCloseBtn) resetCloseBtn.onclick = () => hideTasbihResetConfirm({ restoreFocus: true });
  const resetScrim = $("#tasbihResetModalScrim");
  if (resetScrim) resetScrim.onclick = () => hideTasbihResetConfirm({ restoreFocus: true });

  const customCloseBtn = $("#tasbihCustomDlgCloseBtn");
  if (customCloseBtn) customCloseBtn.onclick = () => closeTasbihCustomModal({ restoreFocus: true });
  const customCancelBtn = $("#tasbihCustomCancelBtn");
  if (customCancelBtn) customCancelBtn.onclick = () => closeTasbihCustomModal({ restoreFocus: true });
  const customScrim = $("#tasbihCustomModalScrim");
  if (customScrim) customScrim.onclick = () => closeTasbihCustomModal({ restoreFocus: true });
  const customForm = $("#tasbihCustomForm");
  if (customForm) {
    customForm.onsubmit = e => {
      e.preventDefault();
      const labelEl = $("#tasbihCustomLabelInput");
      const targetEl = $("#tasbihCustomTargetInput");
      const rawTarget = targetEl ? Number.parseInt(String(targetEl.value || "").trim(), 10) : NaN;
      const payload = {
        label: labelEl ? labelEl.value : "",
        target: Number.isInteger(rawTarget) && rawTarget > 0 ? Math.min(10000, rawTarget) : null
      };
      const res = editingCustomPresetId
        ? updateTasbihCustomPreset(editingCustomPresetId, payload)
        : saveTasbihCustomPreset(payload);
      if (res && res.ok) {
        closeTasbihCustomModal({ restoreFocus: true });
      } else if (labelEl && typeof labelEl.focus === "function") {
        labelEl.focus();
      }
    };
  }
}

if ($("#tasbihDlgCloseBtn")) $("#tasbihDlgCloseBtn").onclick = closeTasbihModal;
bindTasbihSurfaceControls("tasbih");
bindTasbihSurfaceControls("trackerTasbih");
bindTasbihSubModalControls();

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("click", e => {
    if (!openTasbihDropdownPrefix) return;
    const wrap = $(`#${openTasbihDropdownPrefix}SelectWrap`);
    if (wrap && e.target && typeof wrap.contains === "function" && wrap.contains(e.target)) return;
    closeTasbihDropdown(openTasbihDropdownPrefix, { restoreFocus: false });
  });
}

if ($("#tasbihDlgBody")) {
  $("#tasbihDlgBody").addEventListener("click", e => {
    if (!state.tasbih.fullAreaTap) return;
    const target = e.target;
    if (target && typeof target.closest === "function") {
      if (target.closest("button, a, input, label, select, textarea, .tasbih-preset-bar, .tasbih-dropdown-menu, .tasbih-saved-list, .tasbih-actions, .tasbih-complete-banner")) {
        return;
      }
    }
    tapTasbih();
  });
}

if ($("#trackerTasbihCard")) {
  $("#trackerTasbihCard").addEventListener("click", e => {
    if (!state.tasbih.fullAreaTap) return;
    const target = e.target;
    if (target && typeof target.closest === "function") {
      if (target.closest("button, a, input, label, select, textarea, .tracker-card-head, .tasbih-preset-bar, .tasbih-dropdown-menu, .tasbih-saved-list, .tasbih-actions, .tasbih-complete-banner")) {
        return;
      }
    }
    tapTasbih();
  });
}

function openTasbihInTracker(presetId) {
  closeHeaderPopovers();
  closeModal();
  if (typeof presetId === "string" && Object.hasOwn(TASBIH_PRESETS, presetId)) {
    selectTasbihPreset(presetId, { forceReset: false });
  }
  if (!$("#tab-tracker")) {
    window.location.href = "tracker.html#trackerTasbihCard";
    return;
  }
  renderTasbihUI();
  const card = $("#trackerTasbihCard");
  if (card && typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }
  const tapBtn = $("#trackerTasbihTapBtn");
  if (tapBtn) {
    try {
      tapBtn.focus({ preventScroll: true });
    } catch {
      tapBtn.focus();
    }
  }
}



function handleTasbihSubOverlayKeydown(e, handleDialogKeydown) {
  if ($("#tasbihResetModalRoot") && !$("#tasbihResetModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihResetModalDialog"), () => hideTasbihResetConfirm({ restoreFocus: true }));
    return true;
  }
  if ($("#tasbihCustomModalRoot") && !$("#tasbihCustomModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihCustomModalDialog"), () => closeTasbihCustomModal({ restoreFocus: true }));
    return true;
  }
  if (e.key === "Escape" && (
    ($("#tasbihPresetMenu") && !$("#tasbihPresetMenu").hidden) ||
    ($("#trackerTasbihPresetMenu") && !$("#trackerTasbihPresetMenu").hidden)
  )) {
    e.preventDefault();
    e.stopPropagation();
    closeTasbihDropdown(null, { restoreFocus: true });
    return true;
  }
  return false;
}


Object.assign(lazyHooks, {
  renderTasbihUI,
  tapTasbih,
  closeTasbihModal,
  handleTasbihSubOverlayKeydown
});

export {
  ensureTasbihOverlay,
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
  setTasbihFullAreaTap,
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset,
  handleTasbihSubOverlayKeydown
};
