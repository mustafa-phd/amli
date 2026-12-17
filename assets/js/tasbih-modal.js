// Lazy ES module: tasbih-modal
import { insertBeforeAnchorOrBody, preserveFocusAcrossRender, escapeAttrVal, scheduleElementFocus } from "./shared-shell.js";
import * as StateMod from "./state.js";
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

const TASBIH_CUSTOM_STAGES_MAX = typeof StateMod.TASBIH_CUSTOM_STAGES_MAX === "number"
  ? StateMod.TASBIH_CUSTOM_STAGES_MAX
  : 10;

const TASBIH_MODAL_HTML = `<div class="modal-root tasbih-modal-root" id="tasbihModalRoot" hidden>
  <div class="m-scrim" id="tasbihModalScrim"></div>
  <div class="dialog tasbih-dialog" id="tasbihModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihDlgTitle">مسبحة الذكر</h3>
      <div class="dlg-actions tasbih-dlg-actions">
        <span class="tracker-pill tasbih-header-daily" id="tasbihDailyTotal">تسبيح اليوم: 0</span>
        <button type="button" class="icon-btn sl" id="tasbihDlgCloseBtn" aria-label="إغلاق المسبحة" title="إغلاق">${ic("close", "s20")}</button>
      </div>
    </div>
    <div class="dlg-body" id="tasbihDlgBody">
      <div class="tasbih-preset-bar">
        <div class="tasbih-select-wrap" id="tasbihSelectWrap">
          <button type="button" class="tasbih-dropdown-trigger sl" id="tasbihPresetSelect" aria-haspopup="listbox" aria-expanded="false" aria-controls="tasbihPresetMenu">
            <span class="tasbih-dropdown-label" id="tasbihPresetLabel">الذكر الحر</span>
            ${ic("expand_more", "s18 tasbih-select-chev")}
          </button>
          <div class="tasbih-dropdown-menu" id="tasbihPresetMenu" role="listbox" aria-label="صيغ التسبيح" hidden></div>
        </div>
        <button type="button" class="btn tonal sl tasbih-add-custom-btn" id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-expanded="false">
          ${ic("add", "s16")}
          <span>إضافة ذكر</span>
        </button>
      </div>
      <div class="tasbih-saved-list" id="tasbihSavedList" role="group" aria-label="الأذكار المحفوظة" hidden></div>
      <div class="tasbih-stages" id="tasbihStages" hidden></div>
      <div class="tasbih-complete-banner" id="tasbihCompleteBanner" role="status" aria-live="polite" hidden>
        <span class="tasbih-complete-text">
          ${ic("check_circle-fill", "s20")}
          <span id="tasbihCompleteMsg">تقبل الله! أتممت الذكر</span>
        </span>
        <button type="button" class="btn btn-primary btn-sm sl tasbih-new-round-btn" id="tasbihNewRoundBtn">
          ${ic("refresh", "s16")}
          <span>جولة جديدة</span>
        </button>
      </div>
      <div class="tasbih-tap-wrap">
        <div class="tasbih-dhikr-label" id="tasbihDhikrLabel">الذكر الحر</div>
        <button type="button" class="tasbih-tap-btn" id="tasbihTapBtn" aria-label="عداد التسبيح">
          <svg class="tasbih-ring" viewBox="0 0 184 184" aria-hidden="true">
            <circle class="tasbih-ring-track" cx="92" cy="92" r="85"></circle>
            <circle class="tasbih-ring-fill" id="tasbihRingFill" cx="92" cy="92" r="85" stroke-dasharray="534.07" stroke-dashoffset="534.07"></circle>
          </svg>
          <span class="tasbih-count-main" id="tasbihCountMain">0</span>
          <span class="tasbih-count-sub" id="tasbihCountSub">عدّ حر</span>
        </button>
        <div class="tasbih-total-line" id="tasbihTotalLine" hidden>المجموع الكلي: <bdi dir="ltr"></bdi></div>
      </div>
      <div class="tasbih-actions">
        <button type="button" class="btn tonal sl" id="tasbihUndoBtn" aria-label="تراجع عن آخر تسبيحة">
          ${ic("undo", "s18")}
          <span>تراجع</span>
        </button>
        <button type="button" class="btn outlined sl" id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-expanded="false" disabled aria-disabled="true">
          ${ic("refresh", "s18")}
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
        <button type="button" class="icon-btn sl" id="tasbihResetDlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button>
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
        <button type="button" class="icon-btn sl" id="tasbihCustomDlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button>
      </div>
    </div>
    <form class="dlg-body tasbih-submodal-body" id="tasbihCustomForm" novalidate>
      <div class="tasbih-custom-field-group">
        <label for="tasbihCustomLabelInput">اسم الذكر:</label>
        <input type="text" class="tasbih-custom-name-input" id="tasbihCustomLabelInput" maxlength="60" placeholder="مثلاً: اللهم صل على محمد وآل محمد" autocomplete="off">
      </div>
      <div class="tasbih-custom-target-group" id="tasbihCustomTargetGroup">
        <label for="tasbihCustomTargetInput">الهدف الاختياري:</label>
        <input type="number" class="tasbih-custom-target-input" id="tasbihCustomTargetInput" min="1" max="10000" inputmode="numeric" placeholder="مفتوح">
      </div>
      <div class="tasbih-custom-stages-wrap" id="tasbihCustomStagesWrap">
        <div class="tasbih-custom-stages-head">
          <span class="tasbih-custom-stages-title">أقسام الذكر (اختياري)</span>
          <button type="button" class="btn tonal btn-sm sl tasbih-add-stage-btn" id="tasbihCustomAddStageBtn">
            ${ic("add", "s16")}
            <span>إضافة قسم</span>
          </button>
        </div>
        <div class="tasbih-custom-stages-list" id="tasbihCustomStagesList" hidden></div>
      </div>
      <p class="tasbih-custom-error" id="tasbihCustomError" role="alert" hidden></p>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihCustomCancelBtn">إلغاء</button>
        <button type="submit" class="btn btn-primary sl tasbih-custom-save-btn" id="tasbihCustomSaveBtn">
          ${ic("add", "s16")}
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
        <button type="button" class="icon-btn sl" id="tasbihDeleteDlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button>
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
let tasbihAutoCloseOnComplete = false;
let tasbihAutoCloseTimerId = null;

function clearTasbihAutoClose() {
  tasbihAutoCloseOnComplete = false;
  if (tasbihAutoCloseTimerId !== null) {
    clearTimeout(tasbihAutoCloseTimerId);
    tasbihAutoCloseTimerId = null;
  }
}

function hasActiveTasbihProgress(tasbih = state.tasbih) {
  if (!tasbih) return false;
  const info = getTasbihStageInfo(tasbih);
  return info.totalCount > 0 || tasbih.stage > 0 || tasbih.count > 0 || Boolean(tasbih.completed);
}

function focusEl(el, opts) {
  if (el && typeof el.focus === "function") el.focus(opts);
}

function getActiveHtmlEl() {
  return typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
}

function getCustomPresets(tasbih = state.tasbih) {
  return tasbih && Array.isArray(tasbih.customPresets) ? tasbih.customPresets : [];
}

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
  } else if (open && typeof document !== "undefined" && document.getElementById?.(targetId)) {
    btn.setAttribute("aria-controls", targetId);
    btn.setAttribute("aria-expanded", "true");
  } else {
    btn.removeAttribute("aria-controls");
  }
  if (!open) btn.setAttribute("aria-expanded", "false");
}

function syncSubModalTriggersClosed(defaultBtnSel, target, targetId) {
  const defaultBtn = $(defaultBtnSel);
  syncTasbihSubModalTrigger(defaultBtn, targetId, false);
  if (target && target !== defaultBtn) syncTasbihSubModalTrigger(target, targetId, false);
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
  if (wasOpen && restoreFocus) focusEl(trigger, { preventScroll: true });
}

function openTasbihDropdown(prefix) {
  const menu = $(`#${prefix}PresetMenu`);
  const trigger = $(`#${prefix}PresetSelect`);
  if (!menu || !trigger) return false;
  menu.hidden = false;
  trigger.setAttribute("aria-expanded", "true");
  openTasbihDropdownPrefix = prefix;
  focusEl(menu.querySelector?.('[aria-selected="true"]') || menu.querySelector?.(".tasbih-dropdown-item"), { preventScroll: true });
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
    if (tasbihRoot && !tasbihRoot.hidden) tasbihRoot.inert = false;
    if (!isAnyOverlayOpen()) setBackgroundInert(false);
  }
  if (restoreFocus && triggerEl?.isConnected) focusEl(triggerEl, { preventScroll: true });
}

function hideTasbihResetConfirm({ restoreFocus = false } = {}) {
  const target = tasbihResetTriggerEl;
  tasbihResetTriggerEl = null;
  closeTasbihSubModal("#tasbihResetModalRoot", target, restoreFocus);
  syncSubModalTriggersClosed("#tasbihResetBtn", target, "tasbihResetModalRoot");
}

function openTasbihResetConfirm(prefix = "tasbih", triggerEl = null) {
  if (!hasActiveTasbihProgress(state.tasbih)) return false;
  closeTasbihDropdown();
  ensureTasbihSubModals();
  coreHooks.ensureOverlaysCss?.();
  const root = $("#tasbihResetModalRoot");
  if (!root) {
    resetTasbih();
    return false;
  }
  tasbihResetTriggerEl = triggerEl || $(`#${prefix}ResetBtn`) || getActiveHtmlEl();
  const info = getTasbihStageInfo(state.tasbih);
  const msgEl = $("#tasbihResetConfirmText");
  if (msgEl) msgEl.textContent = `هل تريد تصفير عداد «${info.preset.name}»؟`;
  showTasbihSubModal(root);
  syncTasbihSubModalTrigger(tasbihResetTriggerEl || $("#tasbihResetBtn"), "tasbihResetModalRoot", true);
  focusEl($("#tasbihResetCancelBtn") || $("#tasbihResetConfirmBtn") || $("#tasbihResetModalDialog"));
  return true;
}

function hideTasbihDeleteConfirm({ restoreFocus = false, fallbackFocus = null } = {}) {
  const target = tasbihDeleteTriggerEl;
  pendingDeletePresetId = null;
  pendingDeletePresetIndex = -1;
  tasbihDeleteTriggerEl = null;
  const effectiveTarget = restoreFocus && target?.isConnected ? target : fallbackFocus;
  closeTasbihSubModal("#tasbihDeleteModalRoot", effectiveTarget, Boolean(restoreFocus || fallbackFocus));
}

function openTasbihDeleteConfirm(presetId, triggerEl = null) {
  const list = getCustomPresets();
  const idx = list.findIndex(p => p && p.id === presetId);
  if (idx < 0) return false;
  const found = list[idx];
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  ensureTasbihSubModals();
  coreHooks.ensureOverlaysCss?.();
  const root = $("#tasbihDeleteModalRoot");
  if (!root) return deleteTasbihCustomPreset(presetId);
  pendingDeletePresetId = found.id;
  pendingDeletePresetIndex = idx;
  tasbihDeleteTriggerEl = triggerEl || getActiveHtmlEl();
  const msgEl = $("#tasbihDeleteConfirmText");
  if (msgEl) msgEl.textContent = `هل تريد حذف الذكر المحفوظ «${found.label}»؟ لا يمكن التراجع عن هذا الإجراء.`;
  showTasbihSubModal(root);
  focusEl($("#tasbihDeleteCancelBtn") || $("#tasbihDeleteConfirmBtn") || $("#tasbihDeleteModalDialog"));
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
  const stageInputs = $$("#tasbihCustomStagesList input");
  for (const el of [labelEl, targetEl, ...stageInputs]) {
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

function syncTasbihCustomStagesVisibility() {
  const listEl = $("#tasbihCustomStagesList");
  const targetGroup = $("#tasbihCustomTargetGroup");
  const addBtn = $("#tasbihCustomAddStageBtn");
  const rows = listEl ? $$(".tasbih-stage-row", listEl) : [];
  const hasStages = rows.length > 0;
  if (listEl) listEl.hidden = !hasStages;
  if (targetGroup) targetGroup.hidden = hasStages;
  if (addBtn) addBtn.disabled = rows.length >= TASBIH_CUSTOM_STAGES_MAX;
}

function appendTasbihCustomStageRow(stage = { label: "", target: "" }, { focusInput = false } = {}) {
  const listEl = $("#tasbihCustomStagesList");
  if (!listEl || typeof document === "undefined" || typeof document.createElement !== "function") return null;
  const existingRows = $$(".tasbih-stage-row", listEl);
  if (existingRows.length >= TASBIH_CUSTOM_STAGES_MAX) return null;
  const row = document.createElement("div");
  row.className = "tasbih-stage-row";

  const labelInput = document.createElement("input");
  labelInput.type = "text";
  labelInput.className = "tasbih-stage-label-input";
  labelInput.maxLength = 60;
  labelInput.placeholder = "نص القسم (مثلاً: الله أكبر)";
  labelInput.autocomplete = "off";
  labelInput.setAttribute("aria-label", "نص القسم");
  labelInput.value = typeof stage?.label === "string" ? stage.label : "";
  labelInput.oninput = () => setTasbihCustomFormError("");

  const targetInput = document.createElement("input");
  targetInput.type = "number";
  targetInput.className = "tasbih-stage-target-input";
  targetInput.min = "1";
  targetInput.max = "10000";
  targetInput.inputMode = "numeric";
  targetInput.placeholder = "العدد";
  targetInput.setAttribute("aria-label", "عدد القسم");
  targetInput.value = stage?.target ? String(stage.target) : "";
  targetInput.oninput = () => setTasbihCustomFormError("");

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "icon-btn sl tasbih-stage-remove-btn";
  removeBtn.setAttribute("aria-label", "حذف القسم");
  removeBtn.title = "حذف القسم";
  removeBtn.innerHTML = ic("close", "s16");
  removeBtn.onclick = () => {
    row.remove();
    syncTasbihCustomStagesVisibility();
    setTasbihCustomFormError("");
    const remaining = $$(".tasbih-stage-label-input", listEl);
    focusEl(remaining[remaining.length - 1] || $("#tasbihCustomAddStageBtn"));
  };

  row.appendChild(labelInput);
  row.appendChild(targetInput);
  row.appendChild(removeBtn);
  listEl.appendChild(row);
  syncTasbihCustomStagesVisibility();
  if (focusInput) focusEl(labelInput);
  return row;
}

function renderTasbihCustomStageRows(stages = []) {
  const listEl = $("#tasbihCustomStagesList");
  if (!listEl) return;
  listEl.innerHTML = "";
  if (Array.isArray(stages) && stages.length > 1) {
    for (const s of stages.slice(0, TASBIH_CUSTOM_STAGES_MAX)) {
      appendTasbihCustomStageRow(s);
    }
  }
  syncTasbihCustomStagesVisibility();
}

function normalizeCustomPresetStagesInput(rawStages) {
  if (!Array.isArray(rawStages) || rawStages.length === 0) return null;
  const cleaned = [];
  for (const s of rawStages) {
    if (!s || typeof s !== "object") continue;
    const sLabel = sanitizeTasbihCustomLabel(s.label);
    const sTarget = parseOptionalTasbihTarget(Number(s.target));
    if (!sLabel || !sTarget) continue;
    cleaned.push({ label: sLabel, target: sTarget });
    if (cleaned.length >= TASBIH_CUSTOM_STAGES_MAX) break;
  }
  return cleaned.length > 1 ? cleaned : null;
}

function closeTasbihCustomModal({ restoreFocus = true } = {}) {
  editingCustomPresetId = null;
  setTasbihCustomFormError("");
  renderTasbihCustomStageRows([]);
  const target = tasbihCustomTriggerEl;
  tasbihCustomTriggerEl = null;
  closeTasbihSubModal("#tasbihCustomModalRoot", target, restoreFocus);
  syncSubModalTriggersClosed("#tasbihAddCustomBtn", target, "tasbihCustomModalRoot");
}

function openTasbihCustomModal({ editPresetId = null, triggerEl = null } = {}) {
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  ensureTasbihSubModals();
  coreHooks.ensureOverlaysCss?.();
  const root = $("#tasbihCustomModalRoot");
  if (!root) return false;

  const found = editPresetId ? getCustomPresets().find(p => p && p.id === editPresetId) : null;
  editingCustomPresetId = found ? found.id : null;

  const titleEl = $("#tasbihCustomDlgTitle");
  const saveLabelEl = $("#tasbihCustomSaveLabel");
  const labelInput = $("#tasbihCustomLabelInput");
  const targetInput = $("#tasbihCustomTargetInput");
  if (titleEl) titleEl.textContent = found ? "تعديل الذكر" : "إضافة ذكر مخصص";
  if (saveLabelEl) saveLabelEl.textContent = found ? "حفظ التعديل" : "حفظ الذكر";
  if (labelInput) labelInput.value = found ? found.label : "";
  if (targetInput) targetInput.value = found && found.target ? String(found.target) : "";
  renderTasbihCustomStageRows(found && Array.isArray(found.stages) ? found.stages : []);
  setTasbihCustomFormError("");

  tasbihCustomTriggerEl = triggerEl || getActiveHtmlEl();
  showTasbihSubModal(root);
  const addCustomBtn = $("#tasbihAddCustomBtn");
  if (found && tasbihCustomTriggerEl && tasbihCustomTriggerEl !== addCustomBtn) {
    syncTasbihSubModalTrigger(addCustomBtn, "tasbihCustomModalRoot", false);
    syncTasbihSubModalTrigger(tasbihCustomTriggerEl, "tasbihCustomModalRoot", true);
  } else {
    syncTasbihSubModalTrigger(addCustomBtn, "tasbihCustomModalRoot", true);
  }
  focusEl(labelInput || $("#tasbihCustomModalDialog"));
  if (found) announceStatus(`تعديل الذكر ${found.label}`);
  return true;
}

function isValidActiveTasbihPresetId(presetId, tasbih = state.tasbih) {
  if (typeof presetId !== "string" || !presetId) return false;
  if (Object.hasOwn(TASBIH_PRESETS, presetId)) return true;
  return getCustomPresets(tasbih).some(p => p && p.id === presetId);
}

function parseOptionalTasbihTarget(rawTarget) {
  return Number.isInteger(rawTarget) && rawTarget >= 1 && rawTarget <= 10000 ? rawTarget : null;
}

function getMergedTasbihStorageBase({ includeActiveProgress = false } = {}) {
  const latest = readTasbihStateFromStorage();
  const customPresets = latest && Array.isArray(latest.customPresets) ? latest.customPresets : getCustomPresets();
  const customTarget = latest ? latest.customTarget : state.tasbih.customTarget;
  const presetProgress = {
    ...(latest?.presetProgress || {}),
    ...(state.tasbih.presetProgress || {})
  };
  if (includeActiveProgress && typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)) {
    presetProgress[state.tasbih.presetId] = buildActiveTasbihProgressSnapshot(state.tasbih);
  }
  return { latest, customPresets, customTarget, presetProgress };
}

function applyTasbihStateWithEntry({ latest, presetId, entry, customTarget, customPresets, presetProgress }) {
  presetProgress[presetId] = { ...entry };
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

function selectTasbihPreset(presetId, { forceReset = false, preserveAutoClose = false } = {}) {
  const { latest, customPresets, customTarget, presetProgress } = getMergedTasbihStorageBase({ includeActiveProgress: true });
  if (!isValidActiveTasbihPresetId(presetId, { customPresets })) return;
  const samePreset = state.tasbih.presetId === presetId;
  if (!preserveAutoClose && !samePreset) {
    clearTasbihAutoClose();
  }
  closeTasbihDropdown();
  hideTasbihResetConfirm();
  if (!samePreset || forceReset) {
    const nextEntry = forceReset
      ? { stage: 0, count: 0, completed: false }
      : normalizeTasbihPresetEntry(presetProgress[presetId], presetId, customTarget, customPresets);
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

function updateTasbihCustomPreset(presetId, { label, target, stages } = {}) {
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
  const cleanStages = stages !== undefined
    ? normalizeCustomPresetStagesInput(stages)
    : normalizeCustomPresetStagesInput(list[idx].stages);
  const parsedTarget = cleanStages
    ? null
    : parseOptionalTasbihTarget(target !== undefined ? target : list[idx].target);
  const updated = cleanStages
    ? { id: presetId, label: cleanLabel, target: null, stages: cleanStages }
    : { id: presetId, label: cleanLabel, target: parsedTarget };
  list[idx] = updated;
  state.tasbih.customPresets = list;
  const progressMap = ensureTasbihPresetProgressMap(state.tasbih);
  if (state.tasbih.presetId === presetId) {
    const normalizedEntry = normalizeTasbihPresetEntry(state.tasbih, presetId, state.tasbih.customTarget, list);
    state.tasbih.stage = normalizedEntry.stage;
    state.tasbih.count = normalizedEntry.count;
    state.tasbih.completed = normalizedEntry.completed;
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
  const found = getCustomPresets().find(p => p && p.id === presetId);
  return found ? openTasbihCustomModal({ editPresetId: found.id, triggerEl }) : false;
}

function saveTasbihCustomPreset({ label, target, stages } = {}) {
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
  const list = customPresets.slice();
  if (list.length >= TASBIH_CUSTOM_PRESETS_MAX) {
    toast(`وصلت للحد الأقصى للأذكار المحفوظة (${TASBIH_CUSTOM_PRESETS_MAX})`, { variant: "warn" });
    return { ok: false, reason: "limit_reached" };
  }
  const cleanStages = normalizeCustomPresetStagesInput(stages);
  const parsedTarget = cleanStages
    ? null
    : parseOptionalTasbihTarget(target !== undefined ? target : state.tasbih.customTarget);
  let id = `custom:dhikr_${Date.now().toString(36)}`;
  while (list.some(p => p.id === id)) {
    id = `custom:dhikr_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  }
  const entry = cleanStages
    ? { id, label: cleanLabel, target: null, stages: cleanStages }
    : { id, label: cleanLabel, target: parsedTarget };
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
  if (event === "complete" && tasbihAutoCloseOnComplete) {
    clearTasbihAutoClose();
    toast(info.preset.completeMsg, { variant: "success" });
    if (typeof window !== "undefined" && typeof setTimeout === "function") {
      tasbihAutoCloseTimerId = setTimeout(() => {
        tasbihAutoCloseTimerId = null;
        closeTasbihModal();
      }, 320);
    } else {
      closeTasbihModal();
    }
  }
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
  const hadProgress = hasActiveTasbihProgress(state.tasbih);
  if (!hadProgress) return;
  const prevSnapshot = {
    presetId: state.tasbih.presetId,
    stage: state.tasbih.stage,
    count: state.tasbih.count,
    completed: Boolean(state.tasbih.completed)
  };
  const { latest, customPresets, customTarget, presetProgress } = getMergedTasbihStorageBase();
  if (latest) {
    state.tasbih.haptic = latest.haptic;
    state.tasbih.customTarget = customTarget;
    state.tasbih.customPresets = customPresets;
  }
  state.tasbih.presetProgress = presetProgress;
  resetTasbihCounterAndPersist({ forceRebuild: true });
  announceStatus("تم تصفير عداد التسبيح");
  toast("تم تصفير عداد التسبيح", {
    variant: "info",
    actionLabel: "تراجع",
    onAction: () => restoreTasbihSnapshot(prevSnapshot)
  });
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
    resetBtn: id("ResetBtn"),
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
    resetBtn,
    dailyTotalPill,
    dlgBody
  } = refs;

  const info = getTasbihStageInfo(state.tasbih);
  const { preset, stageIndex, stage, target, totalTarget, totalCount } = info;
  const customPresets = getCustomPresets();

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
        ic("check", "s18 tasbih-dropdown-check") +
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
      ? `${preset.id}|${customPresets.map(p => `${p.id}:${p.label}:${p.target ?? ""}:${Array.isArray(p.stages) ? p.stages.map(s => `${s.label}=${s.target}`).join(",") : ""}`).join(";")}`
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
        return `<div class="tasbih-stage-pill${isDone ? " done" : (isActive ? " active" : "")}"><span>${escapeHtml(s.label)}</span><span class="tasbih-stage-num">${stageDoneCount}/${s.target}</span></div>`;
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

  let bdi = refs.totalBdi && refs.totalBdi.isConnected !== false ? refs.totalBdi : (totalLine.querySelector?.("bdi") || null);
  if (preset.stages.length > 1 && totalTarget) {
    totalLine.hidden = false;
    if (!bdi && typeof document !== "undefined" && typeof document.createElement === "function" && typeof totalLine.appendChild === "function") {
      totalLine.textContent = "المجموع الكلي: ";
      bdi = document.createElement("bdi");
      bdi.dir = "ltr";
      bdi.setAttribute?.("dir", "ltr");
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
    if (bdi) bdi.textContent = "";
    else totalLine.textContent = "";
  }

  if (ringFill) {
    const circumference = 534.07;
    const ratio = target ? Math.min(1, state.tasbih.count / target) : 0;
    ringFill.setAttribute("stroke-dashoffset", String((circumference * (1 - ratio)).toFixed(2)));
  }

  const shouldDisableProgressActions = totalCount === 0 && state.tasbih.stage === 0 && state.tasbih.count === 0 && !state.tasbih.completed;
  if (undoBtn) {
    if (shouldDisableProgressActions && typeof document !== "undefined" && document.activeElement === undoBtn) {
      focusEl(tapBtn, { preventScroll: true });
    }
    undoBtn.disabled = shouldDisableProgressActions;
  }
  if (resetBtn) {
    if (shouldDisableProgressActions && typeof document !== "undefined" && document.activeElement === resetBtn) {
      focusEl(tapBtn, { preventScroll: true });
    }
    resetBtn.disabled = shouldDisableProgressActions;
    resetBtn.setAttribute("aria-disabled", String(shouldDisableProgressActions));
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

function openTasbihModal({ presetId = null, triggerEl = null, autoCloseOnComplete = false, forceReset = false } = {}) {
  closeHeaderPopovers();
  dismissToast();
  clearTasbihAutoClose();
  tasbihAutoCloseOnComplete = Boolean(autoCloseOnComplete);
  ensureTasbihOverlay();
  coreHooks.ensureOverlaysCss?.();
  coreHooks.ensureTasbihCss?.();
  if (typeof presetId === "string" && isValidActiveTasbihPresetId(presetId)) {
    const existingProgress = state.tasbih.presetProgress?.[presetId];
    const shouldResetCompleted = Boolean(autoCloseOnComplete && (
      (state.tasbih.presetId === presetId && state.tasbih.completed) ||
      Boolean(existingProgress && existingProgress.completed)
    ));
    selectTasbihPreset(presetId, { forceReset: Boolean(forceReset || shouldResetCompleted), preserveAutoClose: true });
  } else {
    renderTasbihUI();
  }
  const root = $("#tasbihModalRoot");
  if (!root) return;
  if (root.hidden) {
    tasbihTriggerEl = triggerEl || getActiveHtmlEl() || $("#tasbihFab");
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
  clearTasbihAutoClose();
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

const tasbihFabEl = $("#tasbihFab");
if (tasbihFabEl) {
  tasbihFabEl.onclick = () => openTasbihModal({ triggerEl: tasbihFabEl });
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
        const next = e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : (cur + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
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
  if (addCustomBtn) addCustomBtn.onclick = () => openTasbihCustomModal({ editPresetId: null, triggerEl: addCustomBtn });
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
  const bind = (sel, fn) => {
    const el = $(sel);
    if (el) el.onclick = fn;
  };
  bind("#tasbihResetConfirmBtn", () => resetTasbih());
  bind("#tasbihResetCancelBtn", () => hideTasbihResetConfirm({ restoreFocus: true }));
  bind("#tasbihResetDlgCloseBtn", () => hideTasbihResetConfirm({ restoreFocus: true }));
  bind("#tasbihDeleteCancelBtn", () => hideTasbihDeleteConfirm({ restoreFocus: true }));
  bind("#tasbihDeleteDlgCloseBtn", () => hideTasbihDeleteConfirm({ restoreFocus: true }));
  bind("#tasbihDeleteConfirmBtn", () => {
    const targetId = pendingDeletePresetId;
    const deletedIdx = pendingDeletePresetIndex;
    if (targetId) deleteTasbihCustomPreset(targetId);
    const savedList = $("#tasbihSavedList");
    const remaining = savedList ? $$(".tasbih-saved-select", savedList) : [];
    const fallback = remaining.length
      ? remaining[Math.min(Math.max(0, deletedIdx), remaining.length - 1)]
      : ($("#tasbihAddCustomBtn") || $("#tasbihTapBtn"));
    hideTasbihDeleteConfirm({ restoreFocus: false, fallbackFocus: fallback });
  });
  bind("#tasbihCustomDlgCloseBtn", () => closeTasbihCustomModal({ restoreFocus: true }));
  bind("#tasbihCustomCancelBtn", () => closeTasbihCustomModal({ restoreFocus: true }));
  bind("#tasbihCustomAddStageBtn", () => appendTasbihCustomStageRow({ label: "", target: "" }, { focusInput: true }));

  const clearErr = () => setTasbihCustomFormError("");
  const customLabelInput = $("#tasbihCustomLabelInput");
  const customTargetInput = $("#tasbihCustomTargetInput");
  if (customLabelInput) customLabelInput.oninput = clearErr;
  if (customTargetInput) customTargetInput.oninput = clearErr;

  const customForm = $("#tasbihCustomForm");
  if (customForm) {
    customForm.onsubmit = e => {
      e.preventDefault();
      const labelEl = $("#tasbihCustomLabelInput");
      const targetEl = $("#tasbihCustomTargetInput");
      const fail = (msg, el) => {
        setTasbihCustomFormError(msg, el);
        announceStatus(msg);
        focusEl(el);
      };
      if (!sanitizeTasbihCustomLabel(labelEl ? labelEl.value : "")) {
        return fail("يرجى كتابة اسم الذكر قبل الحفظ", labelEl);
      }
      const stageRows = $$("#tasbihCustomStagesList .tasbih-stage-row");
      let parsedTarget = null;
      let parsedStages = null;
      if (stageRows.length > 0) {
        const collected = [];
        for (const row of stageRows) {
          const sLabelEl = $(".tasbih-stage-label-input", row);
          const sTargetEl = $(".tasbih-stage-target-input", row);
          const sLabel = sanitizeTasbihCustomLabel(sLabelEl ? sLabelEl.value : "");
          if (!sLabel) {
            return fail("يرجى كتابة نص كل قسم قبل الحفظ", sLabelEl);
          }
          const rawStageTarget = sTargetEl ? String(sTargetEl.value || "").trim() : "";
          const stageNum = Number(rawStageTarget);
          if (!/^\d+$/.test(rawStageTarget) || !Number.isInteger(stageNum) || stageNum < 1 || stageNum > 10000) {
            return fail("يرجى إدخال عدد صحيح بين 1 و 10000 لكل قسم", sTargetEl);
          }
          collected.push({ label: sLabel, target: stageNum });
        }
        if (collected.length === 1) {
          parsedTarget = collected[0].target;
        } else {
          parsedStages = collected;
        }
      } else {
        const rawTargetStr = targetEl ? String(targetEl.value || "").trim() : "";
        if (rawTargetStr !== "") {
          const num = Number(rawTargetStr);
          if (!/^\d+$/.test(rawTargetStr) || !Number.isInteger(num) || num < 1 || num > 10000) {
            return fail("يرجى إدخال هدف صحيح بين 1 و 10000 أو ترك الحقل فارغاً للعدّ الحر", targetEl);
          }
          parsedTarget = num;
        }
      }
      const payload = {
        label: labelEl ? labelEl.value : "",
        target: parsedTarget,
        stages: parsedStages
      };
      const res = editingCustomPresetId
        ? updateTasbihCustomPreset(editingCustomPresetId, payload)
        : saveTasbihCustomPreset(payload);
      if (res && res.ok) {
        setTasbihCustomFormError("");
        closeTasbihCustomModal({ restoreFocus: true });
      } else {
        fail(
          res && res.reason === "limit_reached"
            ? `وصلت للحد الأقصى للأذكار المحفوظة (${TASBIH_CUSTOM_PRESETS_MAX})`
            : "يرجى كتابة اسم الذكر قبل الحفظ",
          labelEl
        );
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
      if (e.target?.closest?.("button, a, input, label, select, textarea, .tasbih-preset-bar, .tasbih-dropdown-menu, .tasbih-saved-list, .tasbih-actions, .tasbih-complete-banner")) {
        return;
      }
      tapTasbih();
    });
  }
}

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("click", e => {
    if (!openTasbihDropdownPrefix) return;
    const wrap = $(`#${openTasbihDropdownPrefix}SelectWrap`);
    if (wrap && e.target && wrap.contains?.(e.target)) return;
    closeTasbihDropdown(openTasbihDropdownPrefix, { restoreFocus: false });
  });
}

function openTasbihInTracker(presetId) {
  closeHeaderPopovers();
  closeModal();
  openTasbihModal({ presetId });
}

function handleTasbihSubOverlayKeydown(e, handleDialogKeydown) {
  const subModals = [
    ["#tasbihResetModalRoot", "#tasbihResetModalDialog", () => hideTasbihResetConfirm({ restoreFocus: true })],
    ["#tasbihDeleteModalRoot", "#tasbihDeleteModalDialog", () => hideTasbihDeleteConfirm({ restoreFocus: true })],
    ["#tasbihCustomModalRoot", "#tasbihCustomModalDialog", () => closeTasbihCustomModal({ restoreFocus: true })]
  ];
  for (const [rootSel, dlgSel, onClose] of subModals) {
    const root = $(rootSel);
    if (root && !root.hidden) {
      handleDialogKeydown(e, $(dlgSel), onClose);
      return true;
    }
  }
  const menu = $("#tasbihPresetMenu");
  if (e.key === "Escape" && menu && !menu.hidden) {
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
