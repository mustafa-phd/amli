// Lazy ES module: tasbih-modal
import { insertBeforeAnchorOrBody, scheduleElementFocus, syncDisclosureTrigger, openNativeDialog, closeNativeDialog } from "./shell-dom.js";
import { $, el, lazyHooks, state, ic, announceStatus, formatArCount, clearTimer } from "./state.js";
import { $$, bindHooks, setFieldError, clearFieldError, isSafeObjectKey } from "./ui-helpers.js";
import {
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_CUSTOM_PRESETS_MAX,
  TASBIH_CUSTOM_STAGES_MAX,
  sanitizeTasbihCustomLabel,
  normalizeTasbihPresetEntry,
  normalizeTasbihPresetProgress,
  getTasbihStageInfo,
  readTasbihStateFromStorage,
  ensureTasbihStateLoaded,
  markTasbihDirtyFields,
  saveTasbihState,
  scheduleTasbihStateSave,
  flushTasbihStateSave,
  vibrateTasbih,
  playTasbihSound,
  TASBIH_GROUP_DEFS,
  TASBIH_PRESET_GROUPS,
  DEED_TASBIH_PRESETS,
  getTasbihPresetGuide
} from "./tasbih-state.js";
import { lookupDayBucketIds } from "./tz-calc.js";
import {
  getIslamicDayContext,
  getCivilWorshipDayKey,
  monthLen,
  dismissToast,
  closeHeaderPopovers,
  buildAccessibleButtonLabel,
  escapeHtml,
  closeModal,
  ensureOverlaysCss,
  runWithOverlaysCss
} from "./core-app.js";

const TASBIH_MODAL_HTML = `<dialog class="modal-root tasbih-modal-root" id="tasbihModalRoot" aria-labelledby="tasbihDlgTitle" hidden>
  <div class="dialog tasbih-dialog" id="tasbihModalDialog" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihDlgTitle">مسبحة الذكر</h3>
      <div class="dlg-actions tasbih-dlg-actions">
        <span class="tracker-pill tasbih-header-daily" id="tasbihDailyTotal">تسبيح اليوم: <bdi dir="ltr">0</bdi></span>
        <button type="button" class="icon-btn sl" id="tasbihDlgCloseBtn" aria-label="إغلاق المسبحة" title="إغلاق">${ic("close", "s20")}</button>
      </div>
    </div>
    <div class="dlg-body" id="tasbihDlgBody">
      <div class="tasbih-preset-bar">
        <div class="tasbih-select-wrap" id="tasbihSelectWrap">
          <button type="button" class="tasbih-dropdown-trigger sl" id="tasbihPresetSelect" aria-expanded="false" aria-controls="tasbihPresetMenu">
            <span class="tasbih-dropdown-label" id="tasbihPresetLabel">الذكر الحر</span>
            ${ic("expand_more", "s18 tasbih-select-chev")}
          </button>
          <div class="tasbih-dropdown-menu" id="tasbihPresetMenu" role="region" aria-label="صيغ التسبيح" hidden></div>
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
</dialog>`;

const buildTasbihSubModalHtml = ({ name, rootAttr, title, bodyTag = "div", bodyAttrs = "", bodyHtml }) =>
  `<dialog class="modal-root tasbih-submodal-root" ${rootAttr} aria-labelledby="tasbih${name}DlgTitle" hidden>` +
  `<div class="dialog tasbih-submodal-dialog" id="tasbih${name}ModalDialog" tabindex="-1">` +
  `<div class="dlg-head"><h3 class="dlg-title" id="tasbih${name}DlgTitle">${title}</h3>` +
  `<div class="dlg-actions"><button type="button" class="icon-btn sl" id="tasbih${name}DlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button></div></div>` +
  `<${bodyTag} class="dlg-body tasbih-submodal-body"${bodyAttrs}>${bodyHtml}</${bodyTag}></div></dialog>`;

const buildTasbihConfirmBodyHtml = (name, confirmAttr, defaultText, confirmLabel) =>
  `<p class="tasbih-reset-confirm-text" id="tasbih${name}ConfirmText">${defaultText}</p>` +
  `<div class="tasbih-submodal-actions">` +
  `<button type="button" class="btn outlined sl" id="tasbih${name}CancelBtn">إلغاء</button>` +
  `<button type="button" class="btn btn-danger sl" ${confirmAttr}>${confirmLabel}</button></div>`;

const TASBIH_SUBMODALS_HTML = [
  {
    name: "Reset",
    rootAttr: 'id="tasbihResetModalRoot"',
    title: "تأكيد تصفير العداد",
    bodyHtml: buildTasbihConfirmBodyHtml("Reset", 'id="tasbihResetConfirmBtn"', "هل تريد تصفير عداد التسبيح الحالي؟", "تأكيد تصفير")
  },
  {
    name: "Custom",
    rootAttr: 'id="tasbihCustomModalRoot"',
    title: "إضافة ذكر مخصص",
    bodyTag: "form",
    bodyAttrs: ' id="tasbihCustomForm" novalidate',
    bodyHtml:
      `<div class="tasbih-custom-field-group"><label for="tasbihCustomLabelInput">اسم الذكر:</label>` +
      `<input type="text" class="tasbih-custom-name-input" id="tasbihCustomLabelInput" maxlength="60" placeholder="مثلاً: اللهم صل على محمد وآل محمد" autocomplete="off"></div>` +
      `<div class="tasbih-custom-target-group" id="tasbihCustomTargetGroup"><label for="tasbihCustomTargetInput">الهدف الاختياري:</label>` +
      `<input type="number" class="tasbih-custom-target-input" id="tasbihCustomTargetInput" min="1" max="10000" inputmode="numeric" placeholder="مفتوح"></div>` +
      `<div class="tasbih-custom-stages-wrap" id="tasbihCustomStagesWrap"><div class="tasbih-custom-stages-head">` +
      `<span class="tasbih-custom-stages-title">أقسام الذكر (اختياري)</span>` +
      `<button type="button" class="btn tonal btn-sm sl tasbih-add-stage-btn" id="tasbihCustomAddStageBtn">${ic("add", "s16")}<span>إضافة قسم</span></button></div>` +
      `<div class="tasbih-custom-stages-list" id="tasbihCustomStagesList" hidden></div></div>` +
      `<p class="inline-error-box" id="tasbihCustomError" role="alert" hidden></p>` +
      `<div class="tasbih-submodal-actions"><button type="button" class="btn outlined sl" id="tasbihCustomCancelBtn">إلغاء</button>` +
      `<button type="submit" class="btn btn-primary sl tasbih-custom-save-btn" id="tasbihCustomSaveBtn">${ic("add", "s16")}<span id="tasbihCustomSaveLabel">حفظ الذكر</span></button></div>`
  },
  {
    name: "Delete",
    rootAttr: 'id="tasbihDeleteModalRoot"',
    title: "تأكيد حذف الذكر",
    bodyHtml: buildTasbihConfirmBodyHtml("Delete", 'id="tasbihDeleteConfirmBtn"', "هل تريد حذف هذا الذكر المحفوظ؟", "حذف الذكر")
  }
].map(buildTasbihSubModalHtml).join("\n");

const {
  toast,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence
} = bindHooks([
  "toast",
  "getTodayWorshipDhikrStats",
  "recordWorshipDhikr"
], ["flushWorshipHistorySave", "flushPendingTasbihPersistence"]);

let editingCustomPresetId = null;
let pendingDeletePresetId = null;
let isTasbihDropdownOpen = false;
let tasbihAutoCloseOnComplete = false;
let tasbihOnCompleteCallback = null;
let tasbihRestorePresetId = null;

const TASBIH_SUBMODAL_REGISTRY = {
  reset: {
    rootId: "tasbihResetModalRoot",
    defaultTriggerSel: "#tasbihResetBtn",
    closeBtnSels: ["#tasbihResetCancelBtn", "#tasbihResetDlgCloseBtn"],
    focusSels: ["#tasbihResetCancelBtn", "#tasbihResetConfirmBtn", "#tasbihResetModalDialog"],
    triggerEl: null
  },
  delete: {
    rootId: "tasbihDeleteModalRoot",
    defaultTriggerSel: null,
    closeBtnSels: ["#tasbihDeleteCancelBtn", "#tasbihDeleteDlgCloseBtn"],
    focusSels: ["#tasbihDeleteCancelBtn", "#tasbihDeleteConfirmBtn", "#tasbihDeleteModalDialog"],
    triggerEl: null,
    onBeforeClose() {
      pendingDeletePresetId = null;
    }
  },
  custom: {
    rootId: "tasbihCustomModalRoot",
    defaultTriggerSel: "#tasbihAddCustomBtn",
    closeBtnSels: ["#tasbihCustomDlgCloseBtn", "#tasbihCustomCancelBtn"],
    focusSels: ["#tasbihCustomLabelInput", "#tasbihCustomModalDialog"],
    triggerEl: null,
    onBeforeClose() {
      editingCustomPresetId = null;
      setTasbihCustomFormError("");
      renderTasbihCustomStageRows([]);
    }
  }
};

function clearTasbihAutoClose() {
  tasbihAutoCloseOnComplete = false;
  tasbihOnCompleteCallback = null;
  tasbihRestorePresetId = null;
}

function restorePreviousTasbihPreset(targetPresetId) {
  if (!targetPresetId) return;
  const { latest, customPresets, customTarget, presetProgress } = getMergedTasbihStorageBase({ includeActiveProgress: true });
  const nextId = isValidActiveTasbihPresetId(targetPresetId, { customPresets }) ? targetPresetId : "custom";
  if (state.tasbih.presetId === nextId) return;
  const nextEntry = normalizeTasbihPresetEntry(presetProgress[nextId], nextId, customTarget, customPresets);
  applyTasbihStateWithEntry({
    latest,
    presetId: nextId,
    entry: nextEntry,
    customTarget,
    customPresets,
    presetProgress
  });
  markTasbihDirtyFields("counter");
  saveTasbihState();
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
  const open = Boolean(expanded);
  syncDisclosureTrigger(btn, { targetId, canExpand: open, expanded: open });
  if (!open) btn.setAttribute("aria-expanded", "false");
}

function syncSubModalTriggersClosed(defaultBtnSel, target, targetId) {
  const defaultBtn = $(defaultBtnSel);
  syncTasbihSubModalTrigger(defaultBtn, targetId, false);
  if (target && target !== defaultBtn) syncTasbihSubModalTrigger(target, targetId, false);
}

function syncTasbihTriggers(expanded) {
  for (const sel of ["#tasbihFab", "#readerTasbihFab"]) {
    const el = $(sel);
    if (el) syncDisclosureTrigger(el, { targetId: "tasbihModalRoot", canExpand: true, expanded });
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

function createZeroTasbihProgressEntry() {
  return { stage: 0, count: 0, completed: false, todayDateKey: "", todayCount: 0, todayCompleted: false };
}

function assignActiveTasbihEntry(tasbih, entry) {
  tasbih.stage = entry.stage;
  tasbih.count = entry.count;
  tasbih.completed = entry.completed;
  tasbih.todayDateKey = typeof entry.todayDateKey === "string" ? entry.todayDateKey : "";
  tasbih.todayCount = Number.isInteger(entry.todayCount) && entry.todayCount >= 0 ? entry.todayCount : 0;
  tasbih.todayCompleted = Boolean(entry.todayCompleted);
}

function buildActiveTasbihProgressSnapshot(tasbih = state.tasbih) {
  return {
    stage: Number.isInteger(tasbih.stage) && tasbih.stage >= 0 ? tasbih.stage : 0,
    count: Number.isInteger(tasbih.count) && tasbih.count >= 0 ? tasbih.count : 0,
    completed: Boolean(tasbih.completed),
    todayDateKey: typeof tasbih.todayDateKey === "string" ? tasbih.todayDateKey : "",
    todayCount: Number.isInteger(tasbih.todayCount) && tasbih.todayCount >= 0 ? tasbih.todayCount : 0,
    todayCompleted: Boolean(tasbih.todayCompleted)
  };
}

function getActiveTasbihTodayContribution(tasbih = state.tasbih, todayKey = getCivilWorshipDayKey()) {
  const info = getTasbihStageInfo(tasbih);
  const totalCount = info.totalCount;
  if (totalCount <= 0) {
    return { info, removableCount: 0, removableSessions: 0 };
  }
  const attrKey = typeof tasbih.todayDateKey === "string" ? tasbih.todayDateKey : "";
  if (attrKey) {
    if (todayKey && attrKey !== todayKey) {
      return { info, removableCount: 0, removableSessions: 0 };
    }
    const trackedCount = Number.isInteger(tasbih.todayCount) && tasbih.todayCount >= 0
      ? Math.min(tasbih.todayCount, totalCount)
      : 0;
    const removableSessions = Boolean(tasbih.completed && tasbih.todayCompleted && trackedCount > 0) ? 1 : 0;
    return { info, removableCount: trackedCount, removableSessions };
  }
  return { info, removableCount: totalCount, removableSessions: tasbih.completed ? 1 : 0 };
}

function syncActivePresetProgressToMap(tasbih = state.tasbih) {
  const map = ensureTasbihPresetProgressMap(tasbih);
  if (typeof tasbih.presetId === "string" && isSafeObjectKey(tasbih.presetId)) {
    map[tasbih.presetId] = buildActiveTasbihProgressSnapshot(tasbih);
  }
  return map;
}

function closeTasbihDropdown({ restoreFocus = false } = {}) {
  const menu = $("#tasbihPresetMenu");
  const trigger = $("#tasbihPresetSelect");
  const wasOpen = Boolean(menu && !menu.hidden);
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
  isTasbihDropdownOpen = false;
  if (wasOpen && restoreFocus) focusEl(trigger, { preventScroll: true });
}

function openTasbihDropdown() {
  const refs = getTasbihSurfaceRefs();
  const menu = refs?.presetMenu || $("#tasbihPresetMenu");
  const trigger = refs?.presetSelect || $("#tasbihPresetSelect");
  if (!menu || !trigger) return false;
  syncTasbihPresetMenu(refs);
  menu.hidden = false;
  trigger.setAttribute("aria-expanded", "true");
  isTasbihDropdownOpen = true;
  focusEl(menu.querySelector?.('[aria-current="true"]') || menu.querySelector?.(".tasbih-dropdown-item"), { preventScroll: true });
  return true;
}

function toggleTasbihDropdown() {
  const menu = $("#tasbihPresetMenu");
  if (!menu) return false;
  if (!menu.hidden) {
    closeTasbihDropdown({ restoreFocus: true });
    return false;
  }
  return openTasbihDropdown();
}

function closeTasbihSubModalByKey(key, { restoreFocus = false, fallbackFocus = null } = {}) {
  const entry = TASBIH_SUBMODAL_REGISTRY[key];
  entry.onBeforeClose?.();
  const target = entry.triggerEl;
  entry.triggerEl = null;
  const effectiveTarget = restoreFocus && target?.isConnected ? target : fallbackFocus;
  const root = $(`#${entry.rootId}`);
  if (root && !root.hidden) closeNativeDialog(root);
  if ((restoreFocus || fallbackFocus) && effectiveTarget?.isConnected) focusEl(effectiveTarget, { preventScroll: true });
  if (entry.defaultTriggerSel) syncSubModalTriggersClosed(entry.defaultTriggerSel, target, entry.rootId);
}

function prepareTasbihSubModalRoot(key) {
  closeTasbihDropdown();
  if (key !== "reset") hideTasbihResetConfirm();
  ensureTasbihSubModals();
  ensureOverlaysCss();
  return $(`#${TASBIH_SUBMODAL_REGISTRY[key].rootId}`);
}

function presentTasbihSubModal(key, root, triggerEl, { preferDefaultTrigger = false } = {}) {
  const entry = TASBIH_SUBMODAL_REGISTRY[key];
  entry.triggerEl = triggerEl || getActiveHtmlEl();
  openNativeDialog(root);
  if (entry.defaultTriggerSel) {
    const defaultBtn = $(entry.defaultTriggerSel);
    if (preferDefaultTrigger) {
      syncTasbihSubModalTrigger(defaultBtn, entry.rootId, true);
    } else if (entry.triggerEl && entry.triggerEl !== defaultBtn) {
      syncTasbihSubModalTrigger(defaultBtn, entry.rootId, false);
      syncTasbihSubModalTrigger(entry.triggerEl, entry.rootId, true);
    } else {
      syncTasbihSubModalTrigger(entry.triggerEl || defaultBtn, entry.rootId, true);
    }
  }
  const focusTarget = entry.focusSels.map(sel => $(sel)).find(Boolean);
  focusEl(focusTarget);
  return true;
}

const hideTasbihResetConfirm = (opts = {}) => closeTasbihSubModalByKey("reset", { restoreFocus: false, ...opts });

function openTasbihResetConfirm(prefixOrTrigger = null, triggerEl = null) {
  if (!hasActiveTasbihProgress(state.tasbih)) return false;
  const resolvedTrigger = typeof prefixOrTrigger === "string" ? triggerEl : prefixOrTrigger;
  cancelPendingTasbihTapAnnouncement();
  const root = prepareTasbihSubModalRoot("reset");
  if (!root) {
    resetTasbih();
    return false;
  }
  const info = getTasbihStageInfo(state.tasbih);
  const msgEl = $("#tasbihResetConfirmText");
  if (msgEl) msgEl.textContent = `هل تريد تصفير عداد «${info.preset.name}»؟`;
  return presentTasbihSubModal("reset", root, resolvedTrigger || $("#tasbihResetBtn"));
}

const hideTasbihDeleteConfirm = (opts = {}) => closeTasbihSubModalByKey("delete", { restoreFocus: false, fallbackFocus: null, ...opts });

function openTasbihDeleteConfirm(presetId, triggerEl = null) {
  const list = getCustomPresets();
  const idx = list.findIndex(p => p && p.id === presetId);
  if (idx < 0) return false;
  const found = list[idx];
  const root = prepareTasbihSubModalRoot("delete");
  if (!root) return deleteTasbihCustomPreset(presetId);
  pendingDeletePresetId = found.id;
  const msgEl = $("#tasbihDeleteConfirmText");
  if (msgEl) msgEl.textContent = `هل تريد حذف الذكر المحفوظ «${found.label}»؟ لا يمكن التراجع عن هذا الإجراء.`;
  return presentTasbihSubModal("delete", root, triggerEl);
}

function setTasbihCustomFormError(msg = "", invalidEl = null) {
  const errEl = $("#tasbihCustomError");
  const labelEl = $("#tasbihCustomLabelInput");
  const targetEl = $("#tasbihCustomTargetInput");
  const stageInputs = $$("#tasbihCustomStagesList input");
  clearFieldError([labelEl, targetEl, ...stageInputs], errEl);
  if (msg) {
    setFieldError(invalidEl || labelEl, errEl, msg);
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
  if ($$(".tasbih-stage-row", listEl).length >= TASBIH_CUSTOM_STAGES_MAX) return null;
  const clearErr = () => setTasbihCustomFormError("");
  const labelInput = el("input", {
    type: "text", class: "tasbih-stage-label-input", maxLength: 60,
    placeholder: "نص القسم (مثلاً: الله أكبر)", autocomplete: "off", "aria-label": "نص القسم",
    value: typeof stage?.label === "string" ? stage.label : "", oninput: clearErr
  });
  const targetInput = el("input", {
    type: "number", class: "tasbih-stage-target-input", min: "1", max: "10000",
    inputmode: "numeric", placeholder: "العدد", "aria-label": "عدد القسم",
    value: stage?.target ? String(stage.target) : "", oninput: clearErr
  });
  let row;
  const removeBtn = el("button", {
    type: "button", class: "icon-btn sl tasbih-stage-remove-btn", "aria-label": "حذف القسم", title: "حذف القسم",
    onclick: () => {
      row.remove();
      syncTasbihCustomStagesVisibility();
      setTasbihCustomFormError("");
      const remaining = $$(".tasbih-stage-label-input", listEl);
      focusEl(remaining[remaining.length - 1] || $("#tasbihCustomAddStageBtn"));
    }
  });
  removeBtn.innerHTML = ic("close", "s16");
  row = el("div", { class: "tasbih-stage-row" }, labelInput, targetInput, removeBtn);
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

const closeTasbihCustomModal = (opts = {}) => closeTasbihSubModalByKey("custom", { restoreFocus: true, ...opts });

function openTasbihCustomModal({ editPresetId = null, triggerEl = null } = {}) {
  const root = prepareTasbihSubModalRoot("custom");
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

  presentTasbihSubModal("custom", root, triggerEl, { preferDefaultTrigger: !found });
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
    todayDateKey: typeof entry.todayDateKey === "string" ? entry.todayDateKey : "",
    todayCount: Number.isInteger(entry.todayCount) && entry.todayCount >= 0 ? entry.todayCount : 0,
    todayCompleted: Boolean(entry.todayCompleted),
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
  cancelPendingTasbihTapAnnouncement();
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
  const restoreDhikrCount = Number.isInteger(snapshot.removedDhikrCount) && snapshot.removedDhikrCount > 0 ? snapshot.removedDhikrCount : 0;
  const restoreSessions = Number.isInteger(snapshot.removedSessions) && snapshot.removedSessions > 0 ? snapshot.removedSessions : 0;
  const todayKey = getCivilWorshipDayKey();
  if ((restoreDhikrCount > 0 || restoreSessions > 0) && (!snapshot.removedDateKey || snapshot.removedDateKey === todayKey)) {
    const prevDhikrTotal = getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
    const updatedDay = recordWorshipDhikr(restoreDhikrCount, restoreSessions, undefined, { flush: true });
    const nextDhikrTotal = Number(updatedDay?.dhikrTotal) || 0;
    lazyHooks.updateTrackerHistoryDhikrInPlace?.({
      recomputeStreaks: (prevDhikrTotal === 0 && nextDhikrTotal > 0) || restoreSessions > 0
    });
  }
  markTasbihDirtyFields("counter");
  saveTasbihState();
  renderTasbihUI({ forceRebuild: true });
  announceStatus("تمت استعادة عداد التسبيح");
}

function selectTasbihPreset(presetId, { forceReset = false, preserveAutoClose = false } = {}) {
  cancelPendingTasbihTapAnnouncement();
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
      ? createZeroTasbihProgressEntry()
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
  renderTasbihUI({ forceRebuild: !samePreset });
}

function resetTasbihCounterAndPersist({ forceRebuild = false } = {}) {
  cancelPendingTasbihTapAnnouncement();
  assignActiveTasbihEntry(state.tasbih, createZeroTasbihProgressEntry());
  syncActivePresetProgressToMap(state.tasbih);
  markTasbihDirtyFields("counter");
  saveTasbihState();
  flushWorshipHistorySave();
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
  renderTasbihUI({ forceRebuild: true });
  toast(toastMsg, announceMsg !== toastMsg ? { announceText: announceMsg } : undefined);
}

function buildCustomPresetEntry(id, { label, target, stages }, fallback = {}) {
  const cleanLabel = sanitizeTasbihCustomLabel(label !== undefined ? String(label) : fallback.label);
  if (!cleanLabel) {
    toast("يرجى كتابة اسم الذكر قبل الحفظ", { variant: "warn" });
    return null;
  }
  const cleanStages = normalizeCustomPresetStagesInput(stages !== undefined ? stages : fallback.stages);
  const parsedTarget = cleanStages
    ? null
    : parseOptionalTasbihTarget(target !== undefined ? target : fallback.target);
  return cleanStages
    ? { id, label: cleanLabel, target: null, stages: cleanStages }
    : { id, label: cleanLabel, target: parsedTarget };
}

function updateTasbihCustomPreset(presetId, { label, target, stages } = {}) {
  if (typeof presetId !== "string" || !presetId) return { ok: false, reason: "invalid_id" };
  const { customPresets } = getMergedTasbihStorageBase();
  const list = customPresets.slice();
  const idx = list.findIndex(p => p && p.id === presetId);
  if (idx < 0) return { ok: false, reason: "not_found" };
  const updated = buildCustomPresetEntry(presetId, { label, target, stages }, list[idx]);
  if (!updated) return { ok: false, reason: "empty_label" };
  list[idx] = updated;
  state.tasbih.customPresets = list;
  const progressMap = ensureTasbihPresetProgressMap(state.tasbih);
  if (state.tasbih.presetId === presetId) {
    const normalizedEntry = normalizeTasbihPresetEntry(state.tasbih, presetId, state.tasbih.customTarget, list);
    assignActiveTasbihEntry(state.tasbih, normalizedEntry);
    syncActivePresetProgressToMap(state.tasbih);
    markTasbihDirtyFields("counter");
  } else if (progressMap[presetId]) {
    progressMap[presetId] = normalizeTasbihPresetEntry(progressMap[presetId], presetId, state.tasbih.customTarget, list);
    markTasbihDirtyFields("counter");
  }
  editingCustomPresetId = null;
  markTasbihDirtyFields("customPresets");
  commitCustomPresetChange(`تم تحديث الذكر: ${updated.label}`, `تم تحديث الذكر ${updated.label}`);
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
  const list = customPresets.slice();
  if (list.length >= TASBIH_CUSTOM_PRESETS_MAX) {
    const cleanLabel = sanitizeTasbihCustomLabel(label !== undefined ? String(label) : state.tasbih.customLabel);
    if (!cleanLabel) {
      toast("يرجى كتابة اسم الذكر قبل الحفظ", { variant: "warn" });
      return { ok: false, reason: "empty_label" };
    }
    toast(`وصلت للحد الأقصى للأذكار المحفوظة (${TASBIH_CUSTOM_PRESETS_MAX})`, { variant: "warn" });
    return { ok: false, reason: "limit_reached" };
  }
  let id = `custom:dhikr_${Date.now().toString(36)}`;
  while (list.some(p => p.id === id)) {
    id = `custom:dhikr_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  }
  const entry = buildCustomPresetEntry(id, { label, target, stages }, {
    label: state.tasbih.customLabel,
    target: state.tasbih.customTarget
  });
  if (!entry) return { ok: false, reason: "empty_label" };
  list.unshift(entry);
  const zeroEntry = createZeroTasbihProgressEntry();
  baseProgress[id] = zeroEntry;
  state.tasbih.customPresets = list;
  state.tasbih.presetId = id;
  assignActiveTasbihEntry(state.tasbih, zeroEntry);
  state.tasbih.presetProgress = normalizeTasbihPresetProgress(baseProgress, state.tasbih.customTarget, list);
  markTasbihDirtyFields("customPresets", "counter");
  commitCustomPresetChange(`تم حفظ الذكر: ${entry.label}`, `تم حفظ الذكر ${entry.label}`);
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
    assignActiveTasbihEntry(state.tasbih, customEntry);
  }
  state.tasbih.presetProgress = normalizeTasbihPresetProgress(mergedProgress, state.tasbih.customTarget, nextList);
  markTasbihDirtyFields("customPresets", "counter");
  commitCustomPresetChange("تم حذف الذكر المحفوظ");
  return true;
}

const TASBIH_TAP_ANNOUNCE_DEBOUNCE_MS = 150;
let tasbihTapAnnounceTimer = null;

function cancelPendingTasbihTapAnnouncement() {
  tasbihTapAnnounceTimer = clearTimer(tasbihTapAnnounceTimer);
}

function formatTasbihCountAnnouncement(info = getTasbihStageInfo(state.tasbih)) {
  const count = Number(state.tasbih.count) || 0;
  return info && Number.isFinite(info.target) && info.target > 0
    ? `${count} من ${info.target}`
    : String(count);
}

function scheduleTasbihTapAnnouncement() {
  cancelPendingTasbihTapAnnouncement();
  tasbihTapAnnounceTimer = setTimeout(() => {
    tasbihTapAnnounceTimer = null;
    announceStatus(formatTasbihCountAnnouncement());
  }, TASBIH_TAP_ANNOUNCE_DEBOUNCE_MS);
  tasbihTapAnnounceTimer?.unref?.();
}

function tapTasbih() {
  if (isTasbihDropdownOpen) closeTasbihDropdown();
  if (TASBIH_SUBMODAL_REGISTRY.reset.triggerEl) hideTasbihResetConfirm();
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    return { event: "already_complete", ...info };
  }
  state.tasbih.count += 1;
  let event = "tap";

  if (info.target && state.tasbih.count >= info.target) {
    cancelPendingTasbihTapAnnouncement();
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
    scheduleTasbihTapAnnouncement();
  }

  const todayKey = getCivilWorshipDayKey();
  if (todayKey) {
    if (state.tasbih.todayDateKey === todayKey) {
      state.tasbih.todayCount = (Number(state.tasbih.todayCount) || 0) + 1;
    } else {
      state.tasbih.todayDateKey = todayKey;
      state.tasbih.todayCount = 1;
      state.tasbih.todayCompleted = false;
    }
    if (event === "complete") {
      state.tasbih.todayCompleted = true;
    }
  }
  syncActivePresetProgressToMap(state.tasbih);
  const shouldFlush = event === "stage" || event === "complete";
  const updatedDay = recordWorshipDhikr(1, event === "complete", undefined, { flush: shouldFlush });
  const todayDhikrTotal = Number(updatedDay?.dhikrTotal) || 0;
  lazyHooks.updateTrackerHistoryDhikrInPlace?.({
    recomputeStreaks: todayDhikrTotal === 1 || event === "complete"
  });
  if (event === "complete" && tasbihAutoCloseOnComplete) {
    const onCompleteCb = tasbihOnCompleteCallback;
    const restorePresetId = tasbihRestorePresetId;
    clearTasbihAutoClose();
    markTasbihDirtyFields("counter");
    saveTasbihState();
    restorePreviousTasbihPreset(restorePresetId);
    closeTasbihModal();
    if (typeof onCompleteCb === "function") {
      try {
        onCompleteCb();
      } catch {}
    }
    return { event, ...getTasbihStageInfo(state.tasbih) };
  }
  const nextInfo = event === "tap"
    ? { ...info, totalCount: info.totalCount + 1 }
    : getTasbihStageInfo(state.tasbih);
  commitTasbihCounterChange(shouldFlush, { info: nextInfo, todayDhikrTotal });
  if (event === "complete") {
    toast(info.preset.completeMsg, { variant: "success" });
  }
  return { event, ...nextInfo };
}

function commitTasbihCounterChange(shouldFlush, opts = null) {
  markTasbihDirtyFields("counter");
  if (shouldFlush) {
    saveTasbihState();
    renderTasbihUI();
  } else {
    scheduleTasbihStateSave();
    renderTasbihCounterFastPath(opts);
  }
}

function undoTasbih() {
  cancelPendingTasbihTapAnnouncement();
  if (isTasbihDropdownOpen) closeTasbihDropdown();
  if (TASBIH_SUBMODAL_REGISTRY.reset.triggerEl) hideTasbihResetConfirm();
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
  const todayKey = getCivilWorshipDayKey();
  const attrKey = typeof state.tasbih.todayDateKey === "string" ? state.tasbih.todayDateKey : "";
  const isAttributedOtherDay = Boolean(attrKey && todayKey && attrKey !== todayKey);
  const hadTodayCount = Number.isInteger(state.tasbih.todayCount) && state.tasbih.todayCount > 0;
  let dhikrDelta = 0;
  let sessionDelta = 0;
  if (!attrKey) {
    dhikrDelta = -1;
  } else if (!isAttributedOtherDay && hadTodayCount) {
    state.tasbih.todayCount -= 1;
    dhikrDelta = -1;
    if (wasCompleted && state.tasbih.todayCompleted) {
      state.tasbih.todayCompleted = false;
      sessionDelta = -1;
    }
    if (state.tasbih.todayCount === 0) {
      state.tasbih.todayCompleted = false;
    }
  }
  if (!hasActiveTasbihProgress(state.tasbih)) {
    state.tasbih.todayDateKey = "";
    state.tasbih.todayCount = 0;
    state.tasbih.todayCompleted = false;
  }
  syncActivePresetProgressToMap(state.tasbih);
  const prevDhikrTotal = getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
  const shouldFlush = wasCompleted || crossedStage;
  if (dhikrDelta !== 0 || sessionDelta !== 0) {
    recordWorshipDhikr(dhikrDelta, sessionDelta, undefined, { flush: shouldFlush });
  }
  commitTasbihCounterChange(shouldFlush);
  const nextInfo = getTasbihStageInfo(state.tasbih);
  const countText = formatTasbihCountAnnouncement(nextInfo);
  announceStatus(crossedStage ? `العودة إلى ${nextInfo.stage.label}، ${countText}` : `تراجع، ${countText}`);
  const nextDhikrTotal = getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
  lazyHooks.updateTrackerHistoryDhikrInPlace?.({
    recomputeStreaks: (prevDhikrTotal > 0 && nextDhikrTotal === 0) || wasCompleted
  });
}

function resetTasbih() {
  cancelPendingTasbihTapAnnouncement();
  hideTasbihResetConfirm({ restoreFocus: true });
  const hadProgress = hasActiveTasbihProgress(state.tasbih);
  if (!hadProgress) return;
  const todayKey = getCivilWorshipDayKey();
  const prevStats = getTodayWorshipDhikrStats(state.worshipHistory);
  const { removableCount, removableSessions } = getActiveTasbihTodayContribution(state.tasbih, todayKey);
  const actualRemovedCount = Math.min(prevStats.todayDhikrTotal, removableCount);
  const actualRemovedSessions = Math.min(prevStats.todayTasbihSessions, removableSessions);
  const prevSnapshot = {
    presetId: state.tasbih.presetId,
    ...buildActiveTasbihProgressSnapshot(state.tasbih),
    removedDhikrCount: actualRemovedCount,
    removedSessions: actualRemovedSessions,
    removedDateKey: todayKey
  };
  const { latest, customPresets, customTarget, presetProgress } = getMergedTasbihStorageBase();
  if (latest) {
    state.tasbih.haptic = latest.haptic;
    state.tasbih.customTarget = customTarget;
    state.tasbih.customPresets = customPresets;
  }
  state.tasbih.presetProgress = presetProgress;
  if (actualRemovedCount > 0 || actualRemovedSessions > 0) {
    const updatedDay = recordWorshipDhikr(-actualRemovedCount, -actualRemovedSessions, undefined, { flush: true });
    const nextDhikrTotal = Number(updatedDay?.dhikrTotal) || 0;
    lazyHooks.updateTrackerHistoryDhikrInPlace?.({
      recomputeStreaks: (prevStats.todayDhikrTotal > 0 && nextDhikrTotal === 0) || actualRemovedSessions > 0
    });
  }
  resetTasbihCounterAndPersist({ forceRebuild: true });
  let restored = false;
  toast("تم تصفير عداد التسبيح", {
    variant: "info",
    actionLabel: "تراجع",
    onAction: () => {
      if (restored) return;
      restored = true;
      restoreTasbihSnapshot(prevSnapshot);
    }
  });
}

const TASBIH_RING_CIRCUMFERENCE = 534.07;
let tasbihSurfaceRefs = null;

function getTasbihSurfaceRefs() {
  const currentDoc = typeof document !== "undefined" ? document : null;
  const cached = tasbihSurfaceRefs;
  if (cached && cached.doc === currentDoc && cached.tapBtn && cached.presetSelect) {
    if (
      (cached.tapBtn.isConnected !== false && cached.presetSelect.isConnected !== false) ||
      ($("#tasbihTapBtn") === cached.tapBtn && $("#tasbihPresetSelect") === cached.presetSelect)
    ) {
      return cached;
    }
  }
  const id = name => $(`#tasbih${name}`);
  const tapBtn = id("TapBtn");
  const presetSelect = id("PresetSelect");
  if (!presetSelect || !tapBtn) return null;
  const totalLine = id("TotalLine");
  const dailyTotalPill = id("DailyTotal");
  tasbihSurfaceRefs = {
    doc: currentDoc,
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
    lastRingDashOffset: null,
    lastProgressActionsDisabled: null,
    renderedPresetId: null,
    renderedStageIndex: -1,
    renderedCompleted: null,
    undoBtn: id("UndoBtn"),
    resetBtn: id("ResetBtn"),
    addCustomBtn: id("AddCustomBtn"),
    dailyTotalPill,
    dailyTotalBdi: dailyTotalPill && typeof dailyTotalPill.querySelector === "function" ? dailyTotalPill.querySelector("bdi") : null,
    dlgBody: $("#tasbihDlgBody")
  };
  return tasbihSurfaceRefs;
}

function syncTasbihRingFill(refs, count, target, force = false) {
  const ringFill = refs.ringFill;
  if (!ringFill) return;
  const ratio = target ? Math.min(1, count / target) : 0;
  const nextDashOffset = (TASBIH_RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2);
  if (force || refs.lastRingDashOffset !== nextDashOffset) {
    ringFill.setAttribute("stroke-dashoffset", nextDashOffset);
    refs.lastRingDashOffset = nextDashOffset;
  }
}

function syncTasbihProgressActionButtons(refs, shouldDisable, force = false) {
  if (!force && refs.lastProgressActionsDisabled === shouldDisable) return;
  refs.lastProgressActionsDisabled = shouldDisable;
  const { undoBtn, resetBtn, tapBtn } = refs;
  const activeEl = typeof document !== "undefined" ? document.activeElement : null;
  for (const btn of [undoBtn, resetBtn]) {
    if (!btn) continue;
    if (shouldDisable && activeEl === btn) focusEl(tapBtn, { preventScroll: true });
    btn.disabled = shouldDisable;
  }
  if (resetBtn) resetBtn.setAttribute("aria-disabled", String(shouldDisable));
}

function setSingleTextNodeValue(node, value) {
  if (!node) return;
  const str = String(value);
  if (node.childNodes && node.childNodes.length === 1 && node.firstChild && node.firstChild.nodeType === 3) {
    if (node.firstChild.nodeValue !== str) node.firstChild.nodeValue = str;
    return;
  }
  if (node.textContent !== str) node.textContent = str;
}

function syncTasbihDailyTotal(refs, total) {
  const dailyTotalPill = refs.dailyTotalPill;
  if (!dailyTotalPill) return;
  const dailyBdi = refs.dailyTotalBdi && refs.dailyTotalBdi.isConnected !== false ? refs.dailyTotalBdi : null;
  if (dailyBdi) {
    setSingleTextNodeValue(dailyBdi, total);
  } else {
    dailyTotalPill.textContent = `تسبيح اليوم: ${total}`;
  }
}

function renderTasbihCounterFastPath(opts = null) {
  const refs = getTasbihSurfaceRefs();
  if (!refs) return;
  const info = opts && opts.info ? opts.info : getTasbihStageInfo(state.tasbih);
  const { preset, stageIndex, stage, target, totalTarget, totalCount } = info;
  const completed = Boolean(state.tasbih.completed);
  if (
    refs.renderedPresetId !== preset.id ||
    refs.renderedStageIndex !== stageIndex ||
    refs.renderedCompleted !== completed
  ) {
    renderTasbihSurface();
    return;
  }

  const countStr = String(state.tasbih.count);
  const subStr = target ? `من ${target}` : "عدّ حر";
  setSingleTextNodeValue(refs.countMain, countStr);
  refs.tapBtn.setAttribute("aria-label", buildAccessibleButtonLabel(
    [countStr, subStr],
    completed ? `اكتمل ${stage.label}` : `تسبيح ${stage.label}`
  ));

  if (preset.stages.length > 1) {
    const activeNumEl = refs.stageNumEls?.[stageIndex];
    if (activeNumEl) {
      setSingleTextNodeValue(activeNumEl, `${state.tasbih.count}/${stage.target}`);
    }
    if (totalTarget) {
      const bdi = refs.totalBdi && refs.totalBdi.isConnected !== false ? refs.totalBdi : null;
      if (bdi) {
        setSingleTextNodeValue(bdi, `${totalCount} / ${totalTarget}`);
      } else if (refs.totalLine) {
        setSingleTextNodeValue(refs.totalLine, `المجموع الكلي: ${totalCount} / ${totalTarget}`);
      }
    }
  }

  syncTasbihRingFill(refs, state.tasbih.count, target);

  const shouldDisableProgressActions = totalCount === 0 && state.tasbih.stage === 0 && state.tasbih.count === 0 && !completed;
  syncTasbihProgressActionButtons(refs, shouldDisableProgressActions);

  if (refs.dailyTotalPill) {
    const todayDhikrTotal = opts && Number.isFinite(opts.todayDhikrTotal)
      ? opts.todayDhikrTotal
      : getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal;
    syncTasbihDailyTotal(refs, todayDhikrTotal);
  }
}

let tasbihBucketsData = null;
let tasbihBucketsPromise = null;
let tasbihContextCache = { ts: 0, ids: [] };

// بيانات أيام المناسبات (calendar_schedule.buckets) لتحديد «تسبيحات هذا الوقت»؛ تُحمَّل مرة واحدة إن لم تكن محمّلة في الصفحة
function ensureTasbihBuckets() {
  if (state.hijriDayBuckets) {
    tasbihBucketsData = state.hijriDayBuckets;
    return Promise.resolve(tasbihBucketsData);
  }
  if (tasbihBucketsData) return Promise.resolve(tasbihBucketsData);
  if (!tasbihBucketsPromise) {
    tasbihBucketsPromise = Promise.resolve()
      .then(() => (typeof fetch === "function" ? fetch("./data/calendar_schedule.json") : null))
      .then(res => (res && res.ok ? res.json() : null))
      .then(data => {
        const buckets = data && data.buckets && data.buckets.hijri ? data.buckets : (data && data.hijri ? data : null);
        if (buckets) tasbihBucketsData = buckets;
        return tasbihBucketsData;
      })
      .catch(() => {
        tasbihBucketsPromise = null;
        return null;
      });
  }
  return tasbihBucketsPromise;
}

/**
 * تسبيحات هذا الوقت: المسبحات المرتبطة بأعمال اليوم أو الليلة الحالية (ليلة عرفة، يوم عرفة، أيام رمضان…)
 * ctx = ناتج getIslamicDayContext (hijriDate, shiftedGreg, islamicDow, solarPhase)
 */
function getContextualTasbihPresetIds(buckets, ctx, monthLength = 30) {
  if (!buckets || !ctx || !ctx.hijriDate) return [];
  const h = ctx.hijriDate;
  const g = ctx.shiftedGreg instanceof Date ? ctx.shiftedGreg : null;
  const dow = Number.isInteger(ctx.islamicDow) ? ctx.islamicDow : null;
  const looked = lookupDayBucketIds(
    buckets,
    h.month,
    h.day,
    monthLength,
    dow,
    g ? g.getUTCMonth() + 1 : null,
    g ? g.getUTCDate() : null,
    { eveDow: dow }
  );
  const ids = ctx.solarPhase === "night" ? looked.eveIds : looked.dayIds;
  const out = [];
  const seen = new Set();
  for (const id of ids || []) {
    const list = DEED_TASBIH_PRESETS[id];
    if (!Array.isArray(list)) continue;
    for (const pid of list) {
      if (!seen.has(pid) && Object.hasOwn(TASBIH_PRESETS, pid)) {
        seen.add(pid);
        out.push(pid);
      }
    }
  }
  return out;
}

function getContextualPresetIds() {
  const nowMs = Date.now();
  if (nowMs - tasbihContextCache.ts < 60000) return tasbihContextCache.ids;
  let ids = [];
  try {
    const buckets = state.hijriDayBuckets || tasbihBucketsData;
    if (buckets) {
      const ctx = getIslamicDayContext(new Date(nowMs));
      const h = ctx && ctx.hijriDate;
      if (h) ids = getContextualTasbihPresetIds(buckets, ctx, monthLen(h.year, h.month));
    }
  } catch {
    ids = [];
  }
  tasbihContextCache = { ts: nowMs, ids };
  return ids;
}

function isViewingGuideDeed(deedId) {
  if (!deedId || typeof window === "undefined" || !window.location) return false;
  const pathname = String(window.location.pathname || "");
  if (!/(?:^|\/)aml(?:\.html)?$/i.test(pathname)) return false;
  try {
    const params = new URLSearchParams(window.location.search || "");
    const raw = params.get("id") ?? params.get("deed");
    return raw !== null && Number(raw) === Number(deedId);
  } catch {
    return false;
  }
}

// إشعار تعليمي أسفل أزرار المسبحة لما يحتاج بياناً، مع رابط صفحة العمل
function syncTasbihPresetNote(refs, preset) {
  if (!refs || !refs.stagesEl || !preset || typeof document === "undefined" || typeof document.createElement !== "function") return;
  const parent = refs.stagesEl.parentNode;
  if (!parent || typeof parent.appendChild !== "function") return;
  const guide = getTasbihPresetGuide(preset.id);
  let noteEl = typeof parent.querySelector === "function" ? parent.querySelector(".tasbih-preset-note") : null;
  if (!guide) {
    if (noteEl) noteEl.hidden = true;
    return;
  }
  if (!noteEl) {
    noteEl = el("div", { class: "tasbih-preset-note", role: "note" });
    const actionsEl = typeof parent.querySelector === "function" ? parent.querySelector(".tasbih-actions") : null;
    if (actionsEl && actionsEl.nextSibling && typeof parent.insertBefore === "function") {
      parent.insertBefore(noteEl, actionsEl.nextSibling);
    } else {
      parent.appendChild(noteEl);
    }
  }
  const showLink = Boolean(guide.deedId && !isViewingGuideDeed(guide.deedId));
  const showLinkFlag = showLink ? "1" : "0";
  if (noteEl.dataset && noteEl.dataset.presetId === preset.id && noteEl.dataset.showLink === showLinkFlag) {
    noteEl.hidden = false;
    return;
  }
  noteEl.textContent = "";
  noteEl.appendChild(el("span", { class: "tasbih-preset-note-text" }, guide.note));
  if (showLink) noteEl.appendChild(el("a", { class: "tasbih-preset-note-link", href: `aml.html?id=${guide.deedId}` }, "افتح صفحة العمل أولاً"));
  if (noteEl.dataset) {
    noteEl.dataset.presetId = preset.id;
    noteEl.dataset.showLink = showLinkFlag;
  }
  noteEl.hidden = false;
}

function syncTasbihPresetMenu(refs, { forceRebuild = false, preset = null, customPresets = null } = {}) {
  const presetMenu = refs?.presetMenu || $("#tasbihPresetMenu");
  if (!presetMenu) return;
  const activePreset = preset || getTasbihStageInfo(state.tasbih).preset;
  const customList = Array.isArray(customPresets) ? customPresets : getCustomPresets();
  const contextualIds = getContextualPresetIds();
  const optionsSig = customList.map(p => `${p.id}:${p.label}`).join(";") + "|" + contextualIds.join(",");
  const needsPresetRebuild =
    forceRebuild ||
    presetMenu.dataset?.tasbihPresetsReady !== "1" ||
    presetMenu.dataset?.optionsSig !== optionsSig;

  if (needsPresetRebuild) {
    const renderPresetOptionHtml = (optId, optLabel) =>
      `<button type="button" class="tasbih-dropdown-item sl" data-preset-id="${escapeHtml(optId)}"${optId === activePreset.id ? ' aria-current="true"' : ""}>` +
      `<span class="tasbih-dropdown-item-text">${escapeHtml(optLabel)}</span>` +
      ic("check", "s18 tasbih-dropdown-check") +
      `</button>`;
    const renderCustomOptionRowHtml = cp => {
      const safeId = escapeHtml(cp.id);
      const safeLabel = escapeHtml(cp.label);
      return `<div class="tasbih-dropdown-custom-row">` +
        `<button type="button" class="tasbih-dropdown-item tasbih-dropdown-custom-select sl" data-preset-id="${safeId}"${cp.id === activePreset.id ? ' aria-current="true"' : ""}>` +
        `<span class="tasbih-dropdown-item-text">${safeLabel}</span>` +
        ic("check", "s18 tasbih-dropdown-check") +
        `</button>` +
        `<span class="tasbih-dropdown-custom-actions">` +
        `<button type="button" class="tasbih-saved-edit sl focus-inset" data-tasbih-custom-edit="${safeId}" aria-label="تعديل ${safeLabel}" title="تعديل">${ic("edit", "s16")}</button>` +
        `<button type="button" class="tasbih-saved-del sl focus-inset" data-tasbih-custom-del="${safeId}" aria-label="حذف ${safeLabel}" title="حذف">${ic("close", "s16")}</button>` +
        `</span>` +
        `</div>`;
    };
    const freePreset = Object.hasOwn(TASBIH_PRESETS, "custom") ? TASBIH_PRESETS.custom : null;
    const freeOptHtml = freePreset ? renderPresetOptionHtml(freePreset.id, freePreset.name) : "";
    const customOpts = customList.map(renderCustomOptionRowHtml).join("");
    const groupHeadingHtml = label => `<div class="tasbih-dropdown-group" role="presentation">${label}</div>`;
    const renderBuiltInOpt = pid => {
      if (pid === "custom" || typeof pid !== "string" || !Object.hasOwn(TASBIH_PRESETS, pid)) return "";
      const p = TASBIH_PRESETS[pid];
      return renderPresetOptionHtml(p.id, p.name);
    };
    let builtInOpts = "";
    if (contextualIds.length) {
      builtInOpts += groupHeadingHtml("تسبيحات هذا الوقت") + contextualIds.map(renderBuiltInOpt).join("");
    }
    for (const groupDef of TASBIH_GROUP_DEFS) {
      const itemsHtml = TASBIH_PRESET_ORDER
        .filter(pid => TASBIH_PRESET_GROUPS[pid] === groupDef.key && !contextualIds.includes(pid))
        .map(renderBuiltInOpt)
        .join("");
      if (itemsHtml) builtInOpts += groupHeadingHtml(groupDef.label) + itemsHtml;
    }
    presetMenu.innerHTML = freeOptHtml + customOpts + builtInOpts;
    if (presetMenu.dataset) {
      presetMenu.dataset.tasbihPresetsReady = "1";
      presetMenu.dataset.optionsSig = optionsSig;
      presetMenu.dataset.activePresetId = activePreset.id;
    }
  } else if (presetMenu.dataset?.activePresetId !== activePreset.id) {
    const opts = $$(".tasbih-dropdown-item", presetMenu);
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i];
      if (!opt || typeof opt.setAttribute !== "function") continue;
      if (opt.dataset?.presetId === activePreset.id) {
        opt.setAttribute("aria-current", "true");
      } else if (typeof opt.removeAttribute === "function") {
        opt.removeAttribute("aria-current");
      }
    }
    if (presetMenu.dataset) presetMenu.dataset.activePresetId = activePreset.id;
  }
}

function renderTasbihSurface({ forceRebuild = false } = {}) {
  const refs = getTasbihSurfaceRefs();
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
    if (!presetMenu.hidden) {
      syncTasbihPresetMenu(refs, { forceRebuild, preset, customPresets });
    } else if (forceRebuild && presetMenu.dataset) {
      presetMenu.dataset.tasbihPresetsReady = "0";
    }
  }

  if (savedList) {
    savedList.hidden = true;
    if (savedList.innerHTML) savedList.innerHTML = "";
    if (savedList.dataset) savedList.dataset.savedSig = "";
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
      const frag = document.createDocumentFragment();
      refs.stageNumEls = preset.stages.map((s, idx) => {
        const { isDone, isActive, stageDoneCount } = getStageState(idx, s.target);
        const numEl = el("span", { class: "tasbih-stage-num" }, `${stageDoneCount}/${s.target}`);
        frag.appendChild(el("div", { class: ["tasbih-stage-pill", isDone ? "done" : (isActive ? "active" : "")], "aria-current": isActive ? "step" : null }, el("span", s.label), numEl));
        return numEl;
      });
      stagesEl.textContent = "";
      stagesEl.appendChild(frag);
      if (stagesEl.dataset) stagesEl.dataset.presetId = preset.id;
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
        if (isActive) pill.setAttribute("aria-current", "step");
        else pill.removeAttribute("aria-current");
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
  syncTasbihPresetNote(refs, preset);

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
      bdi = el("bdi", { dir: "ltr" });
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

  syncTasbihRingFill(refs, state.tasbih.count, target, forceRebuild);

  const shouldDisableProgressActions = totalCount === 0 && state.tasbih.stage === 0 && state.tasbih.count === 0 && !state.tasbih.completed;
  syncTasbihProgressActionButtons(refs, shouldDisableProgressActions, forceRebuild);

  if (dlgBody) {
    dlgBody.classList.toggle("is-full-tap", state.tasbih.fullAreaTap === true);
  }

  if (dailyTotalPill) {
    syncTasbihDailyTotal(refs, getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal);
  }

  refs.renderedPresetId = preset.id;
  refs.renderedStageIndex = stageIndex;
  refs.renderedCompleted = Boolean(state.tasbih.completed);
}

function renderTasbihUI(options = {}) {
  renderTasbihSurface(options);
}

let tasbihTriggerEl = null;
let cancelTasbihModalFocus = null;
let tasbihOpenToken = 0;

function openTasbihModal({ presetId = null, triggerEl = null, autoCloseOnComplete = false, forceReset = false, onComplete = null } = {}) {
  ensureTasbihStateLoaded();
  closeHeaderPopovers();
  dismissToast();
  clearTasbihAutoClose();
  tasbihAutoCloseOnComplete = Boolean(autoCloseOnComplete);
  tasbihOnCompleteCallback = typeof onComplete === "function" ? onComplete : null;
  ensureTasbihOverlay();
  if (!state.hijriDayBuckets && !tasbihBucketsData) {
    ensureTasbihBuckets().then(data => {
      if (!data) return;
      tasbihContextCache.ts = 0;
      const rootEl = $("#tasbihModalRoot");
      if (rootEl && !rootEl.hidden) renderTasbihUI();
    });
  }
  if (typeof presetId === "string" && isValidActiveTasbihPresetId(presetId)) {
    if (autoCloseOnComplete) {
      const prevPresetId = typeof state.tasbih.presetId === "string" && isValidActiveTasbihPresetId(state.tasbih.presetId)
        ? state.tasbih.presetId
        : "custom";
      tasbihRestorePresetId = prevPresetId;
    }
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
  const readerView = $("#readerView");
  if (readerView && !readerView.hidden) {
    lazyHooks.pauseReaderAutoScroll?.();
  }
  const openToken = ++tasbihOpenToken;
  runWithOverlaysCss(() => {
    if (openToken !== tasbihOpenToken) return;
    openNativeDialog(root);
    syncTasbihTriggers(true);
    cancelTasbihModalFocus?.();
    cancelTasbihModalFocus = scheduleElementFocus(
      () => $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog"),
      () => Boolean(root && !root.hidden)
    );
  });
}

function closeTasbihModal() {
  tasbihOpenToken += 1;
  cancelPendingTasbihTapAnnouncement();
  const restorePresetId = tasbihRestorePresetId;
  clearTasbihAutoClose();
  cancelTasbihModalFocus?.();
  cancelTasbihModalFocus = null;
  if (restorePresetId) {
    restorePreviousTasbihPreset(restorePresetId);
  }
  flushPendingTasbihPersistence();
  closeTasbihDropdown();
  closeTasbihCustomModal({ restoreFocus: false });
  hideTasbihDeleteConfirm({ restoreFocus: false });
  hideTasbihResetConfirm({ restoreFocus: false });
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  closeNativeDialog(root);
  syncTasbihTriggers(false);
  const target = tasbihTriggerEl;
  tasbihTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

const tasbihFabEl = $("#tasbihFab");
if (tasbihFabEl) {
  tasbihFabEl.onclick = () => openTasbihModal({ triggerEl: tasbihFabEl });
}

function bindTasbihSurfaceControls() {
  const presetSelect = $("#tasbihPresetSelect");
  const presetMenu = $("#tasbihPresetMenu");
  if (presetSelect) {
    presetSelect.onclick = () => toggleTasbihDropdown();
    presetSelect.onkeydown = e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openTasbihDropdown();
      } else if (e.key === "Escape" && presetMenu && !presetMenu.hidden) {
        e.preventDefault();
        e.stopPropagation();
        closeTasbihDropdown({ restoreFocus: true });
      }
    };
  }
  if (presetMenu) {
    presetMenu.onclick = e => {
      const target = e?.target;
      if (!target || typeof target.closest !== "function") return;
      const editBtn = target.closest(".tasbih-saved-edit");
      if (editBtn && presetMenu.contains(editBtn)) {
        if (typeof e.stopPropagation === "function") e.stopPropagation();
        closeTasbihDropdown({ restoreFocus: false });
        beginEditTasbihCustomPreset(editBtn.dataset.tasbihCustomEdit, $("#tasbihPresetSelect"));
        return;
      }
      const delBtn = target.closest(".tasbih-saved-del");
      if (delBtn && presetMenu.contains(delBtn)) {
        if (typeof e.stopPropagation === "function") e.stopPropagation();
        closeTasbihDropdown({ restoreFocus: false });
        openTasbihDeleteConfirm(delBtn.dataset.tasbihCustomDel, $("#tasbihPresetSelect"));
        return;
      }
      const optBtn = target.closest(".tasbih-dropdown-item");
      if (optBtn && presetMenu.contains(optBtn)) {
        const pid = optBtn.dataset.presetId;
        closeTasbihDropdown({ restoreFocus: true });
        selectTasbihPreset(pid, { forceReset: false });
      }
    };
    presetMenu.onkeydown = e => {
      const items = $$(".tasbih-dropdown-item", presetMenu);
      if (!items.length) return;
      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const customRow = activeEl?.closest?.(".tasbih-dropdown-custom-row");
        const anchorItem = customRow?.querySelector?.(".tasbih-dropdown-item") || activeEl;
        const cur = items.indexOf(anchorItem);
        const next = e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : cur < 0
              ? (e.key === "ArrowDown" ? 0 : items.length - 1)
              : (cur + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const customRow = activeEl?.closest?.(".tasbih-dropdown-custom-row");
        if (!customRow) return;
        const rowControls = $$(".tasbih-dropdown-item, .tasbih-saved-edit, .tasbih-saved-del", customRow);
        const curIdx = rowControls.indexOf(activeEl);
        if (rowControls.length > 1 && curIdx >= 0) {
          e.preventDefault();
          const isRtl =
            (typeof document !== "undefined" && document.documentElement?.dir === "rtl") ||
            presetMenu.dir === "rtl";
          const step = e.key === "ArrowLeft" ? (isRtl ? 1 : -1) : (isRtl ? -1 : 1);
          const nextIdx = (curIdx + step + rowControls.length) % rowControls.length;
          rowControls[nextIdx]?.focus();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeTasbihDropdown({ restoreFocus: true });
      }
    };
  }
  for (const [suffix, handler] of [
    ["AddCustomBtn", btn => openTasbihCustomModal({ editPresetId: null, triggerEl: btn })],
    ["TapBtn", () => tapTasbih()],
    ["UndoBtn", () => undoTasbih()],
    ["ResetBtn", btn => openTasbihResetConfirm(btn)],
    ["NewRoundBtn", () => startNewTasbihRound()]
  ]) {
    const btn = $(`#tasbih${suffix}`);
    if (btn) btn.onclick = () => handler(btn);
  }
}

function bindTasbihSubModalControls() {
  const bind = (sel, fn) => { const node = $(sel); if (node) node.onclick = fn; };
  for (const [key, entry] of Object.entries(TASBIH_SUBMODAL_REGISTRY)) {
    const closeSelf = () => closeTasbihSubModalByKey(key, { restoreFocus: true });
    entry.closeBtnSels.forEach(sel => bind(sel, closeSelf));
    const dlg = $(`#${entry.rootId}`);
    if (dlg) dlg.addEventListener("cancel", e => { e.preventDefault(); closeSelf(); });
  }
  bind("#tasbihResetConfirmBtn", () => resetTasbih());
  bind("#tasbihDeleteConfirmBtn", () => {
    const targetId = pendingDeletePresetId;
    if (targetId) deleteTasbihCustomPreset(targetId);
    const fallback = $("#tasbihPresetSelect") || $("#tasbihAddCustomBtn") || $("#tasbihTapBtn");
    hideTasbihDeleteConfirm({ restoreFocus: false, fallbackFocus: fallback });
  });
  bind("#tasbihCustomAddStageBtn", () => appendTasbihCustomStageRow({ label: "", target: "" }, { focusInput: true }));

  const clearErr = () => setTasbihCustomFormError("");
  for (const sel of ["#tasbihCustomLabelInput", "#tasbihCustomTargetInput"]) {
    const inp = $(sel);
    if (inp) inp.oninput = clearErr;
  }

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
      const parseStrictTarget = raw => {
        const str = String(raw || "").trim();
        const num = Number(str);
        return /^\d+$/.test(str) && Number.isInteger(num) && num >= 1 && num <= 10000 ? num : null;
      };
      const stageRows = $$("#tasbihCustomStagesList .tasbih-stage-row");
      let parsedTarget = null;
      let parsedStages = null;
      if (stageRows.length > 0) {
        const collected = [];
        for (const row of stageRows) {
          const sLabelEl = $(".tasbih-stage-label-input", row);
          const sTargetEl = $(".tasbih-stage-target-input", row);
          const sLabel = sanitizeTasbihCustomLabel(sLabelEl ? sLabelEl.value : "");
          if (!sLabel) return fail("يرجى كتابة نص كل قسم قبل الحفظ", sLabelEl);
          const stageNum = parseStrictTarget(sTargetEl?.value);
          if (!stageNum) return fail("يرجى إدخال عدد صحيح بين 1 و 10000 لكل قسم", sTargetEl);
          collected.push({ label: sLabel, target: stageNum });
        }
        if (collected.length === 1) parsedTarget = collected[0].target;
        else parsedStages = collected;
      } else {
        const rawTargetStr = targetEl ? String(targetEl.value || "").trim() : "";
        if (rawTargetStr !== "") {
          parsedTarget = parseStrictTarget(rawTargetStr);
          if (!parsedTarget) return fail("يرجى إدخال هدف صحيح بين 1 و 10000 أو ترك الحقل فارغاً للعدّ الحر", targetEl);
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
  const root = $("#tasbihModalRoot");
  if (root) {
    root.addEventListener("cancel", e => {
      e.preventDefault();
      const menu = $("#tasbihPresetMenu");
      if (menu && !menu.hidden) {
        closeTasbihDropdown({ restoreFocus: true });
      } else {
        closeTasbihModal();
      }
    });
  }
  bindTasbihSurfaceControls();
  const dlgBody = $("#tasbihDlgBody");
  if (dlgBody && dlgBody.dataset?.fullTapBound !== "1") {
    if (dlgBody.dataset) dlgBody.dataset.fullTapBound = "1";
    dlgBody.addEventListener("click", e => {
      if (!state.tasbih.fullAreaTap) return;
      if (e.target?.closest?.("button, a, input, label, select, textarea, .tasbih-preset-bar, .tasbih-dropdown-menu, .tasbih-saved-list, .tasbih-actions, .tasbih-complete-banner, .tasbih-preset-note")) {
        return;
      }
      tapTasbih();
    });
  }
}

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  const onOutsideDropdownInteraction = e => {
    if (!isTasbihDropdownOpen) return;
    const wrap = $("#tasbihSelectWrap");
    if (wrap && e.target && wrap.contains?.(e.target)) return;
    closeTasbihDropdown({ restoreFocus: false });
  };
  document.addEventListener("click", onOutsideDropdownInteraction);
  document.addEventListener("focusin", onOutsideDropdownInteraction);
}

function openTasbihInTracker(presetId) {
  closeHeaderPopovers();
  closeModal();
  openTasbihModal({ presetId });
}

Object.assign(lazyHooks, {
  renderTasbihUI,
  tapTasbih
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
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset,
  getContextualTasbihPresetIds
};
