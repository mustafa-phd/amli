// Lazy ES module: tasbih-modal
import { insertBeforeAnchorOrBody, preserveFocusAcrossRender, escapeAttrVal, scheduleElementFocus } from "./shared-shell.js";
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
  formatArCount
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
        <button type="button" class="btn tonal sl tasbih-add-custom-btn" id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-expanded="false">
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
        <button type="button" class="tasbih-tap-btn" id="tasbihTapBtn" aria-label="عداد التسبيح">
          <svg class="tasbih-ring" viewBox="0 0 184 184" aria-hidden="true">
            <circle class="tasbih-ring-track" cx="92" cy="92" r="85"></circle>
            <circle class="tasbih-ring-fill" id="tasbihRingFill" cx="92" cy="92" r="85" stroke-dasharray="534.07" stroke-dashoffset="534.07"></circle>
          </svg>
          <span class="tasbih-count-main" id="tasbihCountMain">0</span>
          <span class="tasbih-count-sub" id="tasbihCountSub">من 34</span>
        </button>
        <div class="tasbih-total-line" id="tasbihTotalLine" hidden>المجموع الكلي: <bdi dir="ltr"></bdi></div>
      </div>
      <div class="tasbih-actions">
        <button type="button" class="btn tonal sl" id="tasbihUndoBtn" aria-label="تراجع عن آخر تسبيحة">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-undo"/></svg>
          <span>تراجع</span>
        </button>
        <button type="button" class="btn outlined sl" id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-expanded="false">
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
    <form class="dlg-body tasbih-submodal-body" id="tasbihCustomForm" novalidate>
      <div class="tasbih-custom-field-group">
        <label for="tasbihCustomLabelInput">اسم الذكر:</label>
        <input type="text" class="tasbih-custom-name-input" id="tasbihCustomLabelInput" maxlength="60" placeholder="مثلاً: اللهم صل على محمد وآل محمد" autocomplete="off">
      </div>
      <div class="tasbih-custom-target-group">
        <label for="tasbihCustomTargetInput">الهدف الاختياري:</label>
        <input type="number" class="tasbih-custom-target-input" id="tasbihCustomTargetInput" min="1" max="10000" inputmode="numeric" placeholder="مفتوح">
      </div>
      <p class="tasbih-custom-error" id="tasbihCustomError" role="alert" hidden></p>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihCustomCancelBtn">إلغاء</button>
        <button type="submit" class="btn btn-primary sl tasbih-custom-save-btn" id="tasbihCustomSaveBtn">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-add"/></svg>
          <span id="tasbihCustomSaveLabel">حفظ الذكر</span>
        </button>
      </div>
    </form>
  </div>
</div>
<div class="modal-root tasbih-submodal-root" id="tasbihDeleteModalRoot" hidden>
  <div class="m-scrim" id="tasbihDeleteModalScrim"></div>
  <div class="dialog tasbih-submodal-dialog" id="tasbihDeleteModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihDeleteDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihDeleteDlgTitle">تأكيد حذف الذكر</h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl" id="tasbihDeleteDlgCloseBtn" aria-label="إغلاق" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <div class="dlg-body tasbih-submodal-body">
      <p class="tasbih-reset-confirm-text" id="tasbihDeleteConfirmText">هل تريد حذف هذا الذكر المحفوظ؟</p>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihDeleteCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-danger sl" id="tasbihDeleteConfirmBtn">حذف الذكر</button>
      </div>
    </div>
  </div>
</div>`;


function ensureTasbihSubModals() {
  if (typeof document === "undefined" || document.getElementById("tasbihResetModalRoot")) return;
  insertBeforeAnchorOrBody(TASBIH_SUBMODALS_HTML);
  bindTasbihSubModalControls();
}

function syncTasbihSubModalTrigger(btn, targetId, expanded) {
  if (!btn) return;
  const sync = coreHooks.syncDisclosureTrigger;
  const open = Boolean(expanded);
  if (typeof sync === "function") {
    sync(btn, { targetId, canExpand: open, expanded: open });
  } else if (open && typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById(targetId)) {
    btn.setAttribute("aria-controls", targetId);
    btn.setAttribute("aria-expanded", "true");
  } else {
    btn.removeAttribute("aria-controls");
  }
  if (!open) btn.setAttribute("aria-expanded", "false");
}

function syncTasbihTriggers(expanded) {
  const sync = coreHooks.syncDisclosureTrigger;
  if (typeof sync !== "function") return;
  for (const sel of ["#tasbihFab", "#readerTasbihFab"]) {
    const el = $(sel);
    if (el) sync(el, { targetId: "tasbihModalRoot", canExpand: true, expanded });
  }
}

function ensureTasbihOverlay() {
  if (typeof document === "undefined") return;
  if (!document.getElementById("tasbihModalRoot")) {
    insertBeforeAnchorOrBody(TASBIH_MODAL_HTML);
    bindTasbihModalControls();
  }
  const root = document.getElementById("tasbihModalRoot");
  syncTasbihTriggers(Boolean(root && !root.hidden));
  const customRoot = document.getElementById("tasbihCustomModalRoot");
  syncTasbihSubModalTrigger($("#tasbihAddCustomBtn"), "tasbihCustomModalRoot", Boolean(customRoot && !customRoot.hidden && !editingCustomPresetId));
  const resetRoot = document.getElementById("tasbihResetModalRoot");
  syncTasbihSubModalTrigger($("#tasbihResetBtn"), "tasbihResetModalRoot", Boolean(resetRoot && !resetRoot.hidden));
}

ensureTasbihOverlay();

const dismissToast = (...args) => coreHooks.dismissToast(...args);
const toast = (...args) => coreHooks.toast(...args);
const closeHeaderPopovers = (...args) => coreHooks.closeHeaderPopovers(...args);
const buildAccessibleButtonLabel = (...args) => coreHooks.buildAccessibleButtonLabel(...args);
const getTodayWorshipDhikrStats = (...args) => coreHooks.getTodayWorshipDhikrStats(...args);
const recordWorshipDhikr = (...args) => coreHooks.recordWorshipDhikr(...args);
const flushWorshipHistorySave = (...args) => coreHooks.flushWorshipHistorySave?.(...args);
const flushPendingTasbihPersistence = (...args) => coreHooks.flushPendingTasbihPersistence?.(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const setBackgroundInert = (...args) => coreHooks.setBackgroundInert(...args);
const isAnyOverlayOpen = (...args) => coreHooks.isAnyOverlayOpen(...args);
const closeModal = (...args) => coreHooks.closeModal(...args);


let editingCustomPresetId = null;
let pendingDeletePresetId = null;
let pendingDeletePresetIndex = -1;
let tasbihResetTriggerEl = null;
let tasbihCustomTriggerEl = null;
let tasbihDeleteTriggerEl = null;
let openTasbihDropdownPrefix = null;

function ensureTasbihPresetProgressMap(tasbih = state.tasbih) {
  if (!tasbih.presetProgress || typeof tasbih.presetProgress !== "object" || Array.isArray(tasbih.presetProgress)) {
    tasbih.presetProgress = {};
  }
  return tasbih.presetProgress;
}

function buildActiveTasbihProgressSnapshot(tasbih = state.tasbih) {
  return {
    stage: Number.isInteger(tasbih.stage) && tasbih.stage >= 0 ? tasbih.stage : 0,
    count: Number.isInteger(tasbih.count) && tasbih.count >= 0 ? tasbih.count : 0,
    completed: Boolean(tasbih.completed)
  };
}

function syncActivePresetProgressToMap(tasbih = state.tasbih) {
  const map = ensureTasbihPresetProgressMap(tasbih);
  if (typeof tasbih.presetId === "string" && isSafeObjectKey(tasbih.presetId)) {
    map[tasbih.presetId] = buildActiveTasbihProgressSnapshot(tasbih);
  }
  return map;
}

function closeTasbihDropdown(prefix = null, { restoreFocus = false } = {}) {
  const p = prefix || "tasbih";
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

function openTasbihDropdown(prefix) {
  const menu = $(`#${prefix}PresetMenu`);
  const trigger = $(`#${prefix}PresetSelect`);
  if (!menu || !trigger) return false;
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

function showTasbihSubModal(root) {
  const tasbihRoot = $("#tasbihModalRoot");
  if (tasbihRoot && !tasbihRoot.hidden) {
    tasbihRoot.inert = true;
  } else {
    setBackgroundInert(true);
  }
  root.hidden = false;
}

function closeTasbihSubModal(rootSelector, triggerEl, restoreFocus) {
  const root = $(rootSelector);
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
  if (restoreFocus && triggerEl && triggerEl.isConnected && typeof triggerEl.focus === "function") {
    triggerEl.focus({ preventScroll: true });
  }
}

function hideTasbihResetConfirm({ restoreFocus = false } = {}) {
  const target = tasbihResetTriggerEl;
  tasbihResetTriggerEl = null;
  closeTasbihSubModal("#tasbihResetModalRoot", target, restoreFocus);
  syncTasbihSubModalTrigger($("#tasbihResetBtn"), "tasbihResetModalRoot", false);
  if (target && target !== $("#tasbihResetBtn")) {
    syncTasbihSubModalTrigger(target, "tasbihResetModalRoot", false);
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
  showTasbihSubModal(root);
  syncTasbihSubModalTrigger(tasbihResetTriggerEl || $("#tasbihResetBtn"), "tasbihResetModalRoot", true);
  const focusEl = $("#tasbihResetCancelBtn") || $("#tasbihResetConfirmBtn") || $("#tasbihResetModalDialog");
  if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
  return true;
}

function hideTasbihDeleteConfirm({ restoreFocus = false, fallbackFocus = null } = {}) {
  const target = tasbihDeleteTriggerEl;
  pendingDeletePresetId = null;
  pendingDeletePresetIndex = -1;
  tasbihDeleteTriggerEl = null;
  const effectiveTarget = restoreFocus && target && target.isConnected ? target : fallbackFocus;
  closeTasbihSubModal("#tasbihDeleteModalRoot", effectiveTarget, Boolean(restoreFocus || fallbackFocus));
}

function openTasbihDeleteConfirm(presetId, triggerEl = null) {
  const list = Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : [];
  const idx = list.findIndex(p => p && p.id === presetId);
  if (idx < 0) return false;
  const found = list[idx];
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  ensureTasbihSubModals();
  coreHooks.ensureOverlaysCss?.();
  const root = $("#tasbihDeleteModalRoot");
  if (!root) {
    return deleteTasbihCustomPreset(presetId);
  }
  pendingDeletePresetId = found.id;
  pendingDeletePresetIndex = idx;
  tasbihDeleteTriggerEl = triggerEl || (typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const msgEl = $("#tasbihDeleteConfirmText");
  if (msgEl) {
    msgEl.textContent = `هل تريد حذف الذكر المحفوظ «${found.label}»؟ لا يمكن التراجع عن هذا الإجراء.`;
  }
  showTasbihSubModal(root);
  const focusEl = $("#tasbihDeleteCancelBtn") || $("#tasbihDeleteConfirmBtn") || $("#tasbihDeleteModalDialog");
  if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
  return true;
}

function setTasbihCustomFormError(msg = "", invalidEl = null) {
  const errEl = $("#tasbihCustomError");
  const labelEl = $("#tasbihCustomLabelInput");
  const targetEl = $("#tasbihCustomTargetInput");
  if (errEl) {
    errEl.textContent = msg;
    errEl.hidden = !msg;
  }
  for (const el of [labelEl, targetEl]) {
    if (!el) continue;
    el.removeAttribute("aria-invalid");
    el.removeAttribute("aria-describedby");
  }
  if (msg) {
    const field = invalidEl || labelEl;
    if (field) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", "tasbihCustomError");
    }
  }
}

function closeTasbihCustomModal({ restoreFocus = true } = {}) {
  editingCustomPresetId = null;
  setTasbihCustomFormError("");
  const target = tasbihCustomTriggerEl;
  tasbihCustomTriggerEl = null;
  closeTasbihSubModal("#tasbihCustomModalRoot", target, restoreFocus);
  syncTasbihSubModalTrigger($("#tasbihAddCustomBtn"), "tasbihCustomModalRoot", false);
  if (target && target !== $("#tasbihAddCustomBtn")) {
    syncTasbihSubModalTrigger(target, "tasbihCustomModalRoot", false);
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
  setTasbihCustomFormError("");

  tasbihCustomTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  showTasbihSubModal(root);
  const addCustomBtn = $("#tasbihAddCustomBtn");
  if (found && tasbihCustomTriggerEl && tasbihCustomTriggerEl !== addCustomBtn) {
    syncTasbihSubModalTrigger(addCustomBtn, "tasbihCustomModalRoot", false);
    syncTasbihSubModalTrigger(tasbihCustomTriggerEl, "tasbihCustomModalRoot", true);
  } else {
    syncTasbihSubModalTrigger(addCustomBtn, "tasbihCustomModalRoot", true);
  }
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

function parseOptionalTasbihTarget(rawTarget) {
  return Number.isInteger(rawTarget) && rawTarget >= 1 && rawTarget <= 10000 ? rawTarget : null;
}

function getMergedTasbihStorageBase({ includeActiveProgress = false } = {}) {
  const latest = readTasbihStateFromStorage();
  const customPresets = latest && Array.isArray(latest.customPresets)
    ? latest.customPresets
    : (Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : []);
  const customTarget = latest ? latest.customTarget : state.tasbih.customTarget;
  const presetProgress = {
    ...(latest && latest.presetProgress ? latest.presetProgress : {}),
    ...(state.tasbih.presetProgress || {})
  };
  if (includeActiveProgress && typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)) {
    presetProgress[state.tasbih.presetId] = buildActiveTasbihProgressSnapshot(state.tasbih);
  }
  return { latest, customPresets, customTarget, presetProgress };
}

function applyTasbihStateWithEntry({ latest, presetId, entry, customTarget, customPresets, presetProgress }) {
  state.tasbih = {
    presetId,
    stage: entry.stage,
    count: entry.count,
    completed: entry.completed,
    customTarget,
    haptic: latest ? latest.haptic !== false : state.tasbih.haptic !== false,
    sound: latest ? latest.sound === true : state.tasbih.sound === true,
    fullAreaTap: latest ? latest.fullAreaTap === true : state.tasbih.fullAreaTap === true,
    customLabel: latest ? latest.customLabel : (state.tasbih.customLabel || ""),
    customPresets,
    presetProgress: normalizeTasbihPresetProgress(presetProgress, customTarget, customPresets)
  };
}

function restoreTasbihSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return;
  const { latest, customPresets, customTarget, presetProgress } = getMergedTasbihStorageBase();
  if (!isValidActiveTasbihPresetId(snapshot.presetId, { customPresets })) return;
  const restoredEntry = normalizeTasbihPresetEntry(snapshot, snapshot.presetId, customTarget, customPresets);
  presetProgress[snapshot.presetId] = { ...restoredEntry };
  applyTasbihStateWithEntry({
    latest,
    presetId: snapshot.presetId,
    entry: restoredEntry,
    customTarget,
    customPresets,
    presetProgress
  });
  markTasbihDirtyFields("counter");
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  announceStatus("تمت استعادة عداد التسبيح");
}

function selectTasbihPreset(presetId, { forceReset = false } = {}) {
  const { latest, customPresets, customTarget, presetProgress } = getMergedTasbihStorageBase({ includeActiveProgress: true });
  if (!isValidActiveTasbihPresetId(presetId, { customPresets })) return;
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  const samePreset = state.tasbih.presetId === presetId;
  if (!samePreset || forceReset) {
    const nextEntry = forceReset
      ? { stage: 0, count: 0, completed: false }
      : normalizeTasbihPresetEntry(presetProgress[presetId], presetId, customTarget, customPresets);
    presetProgress[presetId] = { ...nextEntry };
    applyTasbihStateWithEntry({
      latest,
      presetId,
      entry: nextEntry,
      customTarget,
      customPresets,
      presetProgress
    });
    markTasbihDirtyFields("counter");
    saveTasbihState();
  } else {
    flushTasbihStateSave();
  }
  flushWorshipHistorySave();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: !samePreset });
}

function resetTasbihCounterAndPersist({ forceRebuild = false } = {}) {
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  syncActivePresetProgressToMap(state.tasbih);
  markTasbihDirtyFields("counter");
  saveTasbihState();
  flushWorshipHistorySave();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild });
}

function startNewTasbihRound() {
  hideTasbihResetConfirm();
  resetTasbihCounterAndPersist({ forceRebuild: false });
  announceStatus("بدء جولة تسبيح جديدة");
  return true;
}

function commitCustomPresetChange(toastMsg, announceMsg = toastMsg) {
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI({ forceRebuild: true });
  toast(toastMsg);
  announceStatus(announceMsg);
}

function updateTasbihCustomPreset(presetId, { label, target } = {}) {
  if (typeof presetId !== "string" || !presetId) return { ok: false, reason: "invalid_id" };
  const { customPresets } = getMergedTasbihStorageBase();
  const list = customPresets.slice();
  const idx = list.findIndex(p => p && p.id === presetId);
  if (idx < 0) return { ok: false, reason: "not_found" };
  const cleanLabel = sanitizeTasbihCustomLabel(label !== undefined ? String(label) : list[idx].label);
  if (!cleanLabel) {
    toast("يرجى كتابة اسم الذكر قبل الحفظ", { variant: "warn" });
    return { ok: false, reason: "empty_label" };
  }
  const parsedTarget = parseOptionalTasbihTarget(target !== undefined ? target : list[idx].target);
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
  commitCustomPresetChange(`تم تحديث الذكر: ${cleanLabel}`, `تم تحديث الذكر ${cleanLabel}`);
  return { ok: true, preset: updated };
}

function beginEditTasbihCustomPreset(presetId, triggerEl = null) {
  const list = Array.isArray(state.tasbih.customPresets) ? state.tasbih.customPresets : [];
  const found = list.find(p => p && p.id === presetId);
  if (!found) return false;
  return openTasbihCustomModal({ editPresetId: found.id, triggerEl });
}

function saveTasbihCustomPreset({ label, target } = {}) {
  const { latest, customPresets, presetProgress: baseProgress } = getMergedTasbihStorageBase({ includeActiveProgress: true });
  if (latest) {
    state.tasbih = {
      ...latest,
      ...state.tasbih,
      haptic: latest.haptic,
      sound: latest.sound,
      customPresets,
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
  const parsedTarget = parseOptionalTasbihTarget(target !== undefined ? target : state.tasbih.customTarget);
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
  commitCustomPresetChange(`تم حفظ الذكر: ${cleanLabel}`, `تم حفظ الذكر ${cleanLabel}`);
  return { ok: true, preset: entry };
}

function deleteTasbihCustomPreset(presetId) {
  if (typeof presetId !== "string" || !presetId) return false;
  const { customPresets: baseList, presetProgress: mergedProgress } = getMergedTasbihStorageBase();
  const nextList = baseList.filter(p => p && p.id !== presetId);
  if (nextList.length === baseList.length) return false;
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
  commitCustomPresetChange("تم حذف الذكر المحفوظ");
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
  commitTasbihCounterChange(shouldFlush);
  lazyHooks.updateTrackerHistoryDhikrInPlace?.({
    recomputeStreaks: prevDhikrTotal === 0 || event === "complete"
  });
  return { event, ...getTasbihStageInfo(state.tasbih) };
}

function commitTasbihCounterChange(shouldFlush) {
  markTasbihDirtyFields("counter");
  if (shouldFlush) {
    saveTasbihState();
  } else {
    scheduleTasbihStateSave();
  }
  const modalRoot = $("#tasbihModalRoot");
  if (modalRoot && !modalRoot.hidden) {
    tasbihFabBadgeDirty = true;
  } else {
    syncTasbihFabBadge();
  }
  renderTasbihUI();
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
  commitTasbihCounterChange(shouldFlush);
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
  resetTasbihCounterAndPersist({ forceRebuild: true });
  announceStatus("تم تصفير عداد التسبيح");
  if (prevSnapshot) {
    toast("تم تصفير عداد التسبيح", {
      variant: "info",
      actionLabel: "تراجع",
      onAction: () => restoreTasbihSnapshot(prevSnapshot)
    });
  }
}

const tasbihSurfaceRefsCache = new Map();

function getTasbihSurfaceRefs(prefix) {
  const cached = tasbihSurfaceRefsCache.get(prefix);
  if (cached && cached.tapBtn && cached.tapBtn.isConnected !== false && cached.presetSelect && cached.presetSelect.isConnected !== false) {
    return cached;
  }
  const id = name => $(`#${prefix}${name}`);
  const tapBtn = id("TapBtn");
  const presetSelect = id("PresetSelect");
  if (!presetSelect || !tapBtn) return null;
  const totalLine = id("TotalLine");
  const refs = {
    presetSelect,
    presetLabel: id("PresetLabel"),
    presetMenu: id("PresetMenu"),
    savedList: id("SavedList"),
    stagesEl: id("Stages"),
    stageNumEls: null,
    completeBanner: id("CompleteBanner"),
    completeMsg: id("CompleteMsg"),
    dhikrLabel: id("DhikrLabel"),
    tapBtn,
    countMain: id("CountMain"),
    countSub: id("CountSub"),
    totalLine,
    totalBdi: totalLine && typeof totalLine.querySelector === "function" ? totalLine.querySelector("bdi") : null,
    ringFill: id("RingFill"),
    undoBtn: id("UndoBtn"),
    addCustomBtn: id("AddCustomBtn"),
    dailyTotalPill: id("DailyTotal"),
    dlgBody: prefix === "tasbih" ? $("#tasbihDlgBody") : null
  };
  tasbihSurfaceRefsCache.set(prefix, refs);
  return refs;
}

function renderTasbihSurface(prefix, { forceRebuild = false } = {}) {
  const refs = getTasbihSurfaceRefs(prefix);
  if (!refs) return;
  const {
    presetSelect,
    presetLabel,
    presetMenu,
    savedList,
    stagesEl,
    completeBanner,
    completeMsg,
    dhikrLabel,
    tapBtn,
    countMain,
    countSub,
    totalLine,
    ringFill,
    undoBtn,
    dailyTotalPill,
    dlgBody
  } = refs;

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
      const renderPresetOptionHtml = (optId, optLabel) =>
        `<button type="button" class="tasbih-dropdown-item sl" role="option" data-preset-id="${escapeHtml(optId)}" aria-selected="${optId === preset.id}">` +
        `<span class="tasbih-dropdown-item-text">${escapeHtml(optLabel)}</span>` +
        `<svg class="ms s18 tasbih-dropdown-check" aria-hidden="true"><use href="#ic-check"/></svg>` +
        `</button>`;
      const builtInOpts = TASBIH_PRESET_ORDER.map(pid => {
        if (typeof pid !== "string" || !Object.hasOwn(TASBIH_PRESETS, pid)) return "";
        const p = TASBIH_PRESETS[pid];
        return renderPresetOptionHtml(p.id, p.name);
      }).join("");
      const customOpts = customPresets.map(cp => renderPresetOptionHtml(cp.id, cp.label)).join("");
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
    const needsClear = !customPresets.length && Boolean(savedList.dataset?.savedSig || !savedList.hidden);
    const needsRebuild = customPresets.length > 0 && (forceRebuild || savedList.dataset?.savedSig !== savedSig);
    if (needsClear || needsRebuild) {
      preserveFocusAcrossRender(
        savedList,
        () => {
          if (!customPresets.length) {
            savedList.hidden = true;
            if (savedList.dataset?.savedSig) {
              savedList.innerHTML = "";
              savedList.dataset.savedSig = "";
            }
          } else {
            savedList.hidden = false;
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
              btn.onclick = () => openTasbihDeleteConfirm(btn.dataset.tasbihCustomDel, btn);
            });
            if (savedList.dataset) savedList.dataset.savedSig = savedSig;
          }
        },
        {
          getFocusKey: el => {
            if (!el || !el.dataset) return null;
            const chips = $$(".tasbih-saved-chip", savedList);
            const chip = typeof el.closest === "function" ? el.closest(".tasbih-saved-chip") : null;
            const index = chip ? chips.indexOf(chip) : -1;
            if (el.dataset.tasbihCustomId) return { attr: "data-tasbih-custom-id", id: el.dataset.tasbihCustomId, index };
            if (el.dataset.tasbihCustomEdit) return { attr: "data-tasbih-custom-edit", id: el.dataset.tasbihCustomEdit, index };
            if (el.dataset.tasbihCustomDel) return { attr: "data-tasbih-custom-del", id: el.dataset.tasbihCustomDel, index };
            return null;
          },
          resolveTarget: (key, container) => {
            if (!key || !key.attr || !key.id || typeof container.querySelector !== "function") return null;
            return container.querySelector(`button[${key.attr}="${escapeAttrVal(key.id)}"]`);
          },
          getFallbackTarget: (container, info) => {
            const selects = $$(".tasbih-saved-select", container);
            if (selects.length) {
              const idx = info && info.focusKey && typeof info.focusKey.index === "number" && info.focusKey.index >= 0
                ? Math.min(info.focusKey.index, selects.length - 1)
                : 0;
              return selects[idx];
            }
            return refs.addCustomBtn || $("#tasbihAddCustomBtn") || tapBtn || $("#tasbihTapBtn");
          }
        }
      );
    } else if (customPresets.length > 0) {
      savedList.hidden = false;
    }
  }

  if (preset.stages.length > 1) {
    stagesEl.hidden = false;
    const needsStagesRebuild =
      forceRebuild ||
      stagesEl.dataset?.presetId !== preset.id ||
      stagesEl.childElementCount !== preset.stages.length;

    const getStageState = (idx, stageTarget) => {
      const isDone = state.tasbih.completed || idx < stageIndex;
      const isActive = !state.tasbih.completed && idx === stageIndex;
      return { isDone, isActive, stageDoneCount: isDone ? stageTarget : (isActive ? state.tasbih.count : 0) };
    };

    if (needsStagesRebuild) {
      stagesEl.innerHTML = preset.stages.map((s, idx) => {
        const { isDone, isActive, stageDoneCount } = getStageState(idx, s.target);
        return `<div class="tasbih-stage-pill${isDone ? " done" : (isActive ? " active" : "")}"><span>${s.label}</span><span class="tasbih-stage-num">${stageDoneCount}/${s.target}</span></div>`;
      }).join("");
      if (stagesEl.dataset) stagesEl.dataset.presetId = preset.id;
      refs.stageNumEls = Array.from(stagesEl.children || [], pill => (pill && pill.querySelector ? pill.querySelector(".tasbih-stage-num") : null));
    } else {
      const pills = stagesEl.children;
      if (!refs.stageNumEls || refs.stageNumEls.length !== preset.stages.length) {
        refs.stageNumEls = Array.from(pills || [], pill => (pill && pill.querySelector ? pill.querySelector(".tasbih-stage-num") : null));
      }
      for (let idx = 0; idx < preset.stages.length; idx++) {
        const s = preset.stages[idx];
        const pill = pills[idx];
        if (!pill) continue;
        const { isDone, isActive, stageDoneCount } = getStageState(idx, s.target);
        pill.classList.toggle("done", isDone);
        pill.classList.toggle("active", isActive);
        const numEl = refs.stageNumEls[idx] || (pill.querySelector ? pill.querySelector(".tasbih-stage-num") : null);
        const nextText = `${stageDoneCount}/${s.target}`;
        if (numEl && numEl.textContent !== nextText) {
          numEl.textContent = nextText;
        }
      }
    }
  } else {
    stagesEl.hidden = true;
    refs.stageNumEls = null;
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
    let bdi = refs.totalBdi && refs.totalBdi.isConnected !== false ? refs.totalBdi : (typeof totalLine.querySelector === "function" ? totalLine.querySelector("bdi") : null);
    if (!bdi && typeof document !== "undefined" && typeof document.createElement === "function" && typeof totalLine.appendChild === "function") {
      totalLine.textContent = "المجموع الكلي: ";
      bdi = document.createElement("bdi");
      bdi.dir = "ltr";
      if (typeof bdi.setAttribute === "function") bdi.setAttribute("dir", "ltr");
      totalLine.appendChild(bdi);
    }
    refs.totalBdi = bdi;
    if (bdi) {
      bdi.textContent = `${totalCount} / ${totalTarget}`;
    } else {
      totalLine.textContent = `المجموع الكلي: ${totalCount} / ${totalTarget}`;
    }
  } else {
    totalLine.hidden = true;
    const bdi = refs.totalBdi && refs.totalBdi.isConnected !== false ? refs.totalBdi : (typeof totalLine.querySelector === "function" ? totalLine.querySelector("bdi") : null);
    if (bdi) {
      bdi.textContent = "";
    } else {
      totalLine.textContent = "";
    }
  }

  if (ringFill) {
    const circumference = 534.07;
    const ratio = target ? Math.min(1, state.tasbih.count / target) : 0;
    ringFill.setAttribute("stroke-dashoffset", String((circumference * (1 - ratio)).toFixed(2)));
  }

  if (undoBtn) {
    const shouldDisable = totalCount === 0 && !state.tasbih.completed;
    if (shouldDisable && typeof document !== "undefined" && document.activeElement === undoBtn && tapBtn && typeof tapBtn.focus === "function") {
      tapBtn.focus({ preventScroll: true });
    }
    undoBtn.disabled = shouldDisable;
  }

  if (prefix === "tasbih" && dlgBody) {
    dlgBody.classList.toggle("is-full-tap", state.tasbih.fullAreaTap === true);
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
}


let tasbihTriggerEl = null;
let cancelTasbihModalFocus = null;
let tasbihFabBadgeDirty = false;

function openTasbihModal({ presetId = null, triggerEl = null } = {}) {
  closeHeaderPopovers();
  dismissToast();
  ensureTasbihOverlay();
  coreHooks.ensureOverlaysCss?.();
  coreHooks.ensureTasbihCss?.();
  if (typeof presetId === "string" && Object.hasOwn(TASBIH_PRESETS, presetId)) {
    selectTasbihPreset(presetId, { forceReset: false });
  } else {
    renderTasbihUI();
  }
  const root = $("#tasbihModalRoot");
  if (!root) return;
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
  syncTasbihTriggers(true);
  cancelTasbihModalFocus?.();
  cancelTasbihModalFocus = scheduleElementFocus(
    () => $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog"),
    () => Boolean(root && !root.hidden)
  );
}

function closeTasbihModal() {
  cancelTasbihModalFocus?.();
  cancelTasbihModalFocus = null;
  flushPendingTasbihPersistence();
  if (tasbihFabBadgeDirty) {
    tasbihFabBadgeDirty = false;
    syncTasbihFabBadge();
  }
  closeTasbihDropdown();
  closeTasbihCustomModal({ restoreFocus: false });
  hideTasbihDeleteConfirm({ restoreFocus: false });
  hideTasbihResetConfirm({ restoreFocus: false });
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  syncTasbihTriggers(false);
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
    openTasbihModal({ triggerEl: $("#tasbihFab") });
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

  const deleteCancelBtn = $("#tasbihDeleteCancelBtn");
  if (deleteCancelBtn) deleteCancelBtn.onclick = () => hideTasbihDeleteConfirm({ restoreFocus: true });
  const deleteCloseBtn = $("#tasbihDeleteDlgCloseBtn");
  if (deleteCloseBtn) deleteCloseBtn.onclick = () => hideTasbihDeleteConfirm({ restoreFocus: true });
  const deleteConfirmBtn = $("#tasbihDeleteConfirmBtn");
  if (deleteConfirmBtn) {
    deleteConfirmBtn.onclick = () => {
      const targetId = pendingDeletePresetId;
      const deletedIdx = pendingDeletePresetIndex;
      if (targetId) deleteTasbihCustomPreset(targetId);
      const savedList = $("#tasbihSavedList");
      const remaining = savedList ? $$(".tasbih-saved-select", savedList) : [];
      const fallback = remaining.length
        ? remaining[Math.min(Math.max(0, deletedIdx), remaining.length - 1)]
        : ($("#tasbihAddCustomBtn") || $("#tasbihTapBtn"));
      hideTasbihDeleteConfirm({ restoreFocus: false, fallbackFocus: fallback });
    };
  }

  const customCloseBtn = $("#tasbihCustomDlgCloseBtn");
  if (customCloseBtn) customCloseBtn.onclick = () => closeTasbihCustomModal({ restoreFocus: true });
  const customCancelBtn = $("#tasbihCustomCancelBtn");
  if (customCancelBtn) customCancelBtn.onclick = () => closeTasbihCustomModal({ restoreFocus: true });
  const customForm = $("#tasbihCustomForm");
  const customLabelInput = $("#tasbihCustomLabelInput");
  const customTargetInput = $("#tasbihCustomTargetInput");
  if (customLabelInput) {
    customLabelInput.oninput = () => setTasbihCustomFormError("");
  }
  if (customTargetInput) {
    customTargetInput.oninput = () => setTasbihCustomFormError("");
  }
  if (customForm) {
    customForm.onsubmit = e => {
      e.preventDefault();
      const labelEl = $("#tasbihCustomLabelInput");
      const targetEl = $("#tasbihCustomTargetInput");
      const cleanLabel = sanitizeTasbihCustomLabel(labelEl ? labelEl.value : "");
      if (!cleanLabel) {
        const msg = "يرجى كتابة اسم الذكر قبل الحفظ";
        setTasbihCustomFormError(msg, labelEl);
        announceStatus(msg);
        if (labelEl && typeof labelEl.focus === "function") labelEl.focus();
        return;
      }
      const rawTargetStr = targetEl ? String(targetEl.value || "").trim() : "";
      let parsedTarget = null;
      if (rawTargetStr !== "") {
        const num = Number(rawTargetStr);
        if (!/^\d+$/.test(rawTargetStr) || !Number.isInteger(num) || num < 1 || num > 10000) {
          const msg = "يرجى إدخال هدف صحيح بين 1 و 10000 أو ترك الحقل فارغاً للعدّ الحر";
          setTasbihCustomFormError(msg, targetEl);
          announceStatus(msg);
          if (targetEl && typeof targetEl.focus === "function") targetEl.focus();
          return;
        }
        parsedTarget = num;
      }
      const payload = {
        label: labelEl ? labelEl.value : "",
        target: parsedTarget
      };
      const res = editingCustomPresetId
        ? updateTasbihCustomPreset(editingCustomPresetId, payload)
        : saveTasbihCustomPreset(payload);
      if (res && res.ok) {
        setTasbihCustomFormError("");
        closeTasbihCustomModal({ restoreFocus: true });
      } else {
        const msg = res && res.reason === "limit_reached"
          ? `وصلت للحد الأقصى للأذكار المحفوظة (${TASBIH_CUSTOM_PRESETS_MAX})`
          : "يرجى كتابة اسم الذكر قبل الحفظ";
        setTasbihCustomFormError(msg, labelEl);
        announceStatus(msg);
        if (labelEl && typeof labelEl.focus === "function") {
          labelEl.focus();
        }
      }
    };
  }
}

function bindTasbihModalControls() {
  if ($("#tasbihDlgCloseBtn")) $("#tasbihDlgCloseBtn").onclick = closeTasbihModal;
  bindTasbihSurfaceControls("tasbih");
  const dlgBody = $("#tasbihDlgBody");
  if (dlgBody && dlgBody.dataset?.fullTapBound !== "1") {
    if (dlgBody.dataset) dlgBody.dataset.fullTapBound = "1";
    dlgBody.addEventListener("click", e => {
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
}

bindTasbihModalControls();
bindTasbihSubModalControls();

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("click", e => {
    if (!openTasbihDropdownPrefix) return;
    const wrap = $(`#${openTasbihDropdownPrefix}SelectWrap`);
    if (wrap && e.target && typeof wrap.contains === "function" && wrap.contains(e.target)) return;
    closeTasbihDropdown(openTasbihDropdownPrefix, { restoreFocus: false });
  });
}

function openTasbihInTracker(presetId) {
  closeHeaderPopovers();
  closeModal();
  openTasbihModal({ presetId });
}



function handleTasbihSubOverlayKeydown(e, handleDialogKeydown) {
  if ($("#tasbihResetModalRoot") && !$("#tasbihResetModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihResetModalDialog"), () => hideTasbihResetConfirm({ restoreFocus: true }));
    return true;
  }
  if ($("#tasbihDeleteModalRoot") && !$("#tasbihDeleteModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihDeleteModalDialog"), () => hideTasbihDeleteConfirm({ restoreFocus: true }));
    return true;
  }
  if ($("#tasbihCustomModalRoot") && !$("#tasbihCustomModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihCustomModalDialog"), () => closeTasbihCustomModal({ restoreFocus: true }));
    return true;
  }
  if (e.key === "Escape" && $("#tasbihPresetMenu") && !$("#tasbihPresetMenu").hidden) {
    e.preventDefault();
    e.stopPropagation();
    closeTasbihDropdown("tasbih", { restoreFocus: true });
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
