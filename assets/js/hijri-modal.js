// Lazy ES module: hijri-modal
// On-demand Hijri Date Adjustment Modal (extracted from core-app.js)

import * as SharedShellMod from "./shared-shell.js";

function syncBoundStepperFocus(container, options = {}) {
  if (typeof SharedShellMod.syncBoundStepperFocus === "function") {
    return SharedShellMod.syncBoundStepperFocus(container, options);
  }
  const { decBtn = null, incBtn = null, decDisabled = false, incDisabled = false, onUpdate = null } = options || {};
  if (decBtn) decBtn.disabled = Boolean(decDisabled);
  if (incBtn) incBtn.disabled = Boolean(incDisabled);
  if (typeof onUpdate === "function") onUpdate();
}
import {
  $,
  state,
  ic,
  coreHooks,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  formatGregorianDateAr,
  formatArCount
} from "./state.js";

function openHijriAdjustModal(triggerEl = null) {
  coreHooks.resetSharedModalState("hijriDialogOpen");

  let draftOffset = state.hijriOffset;

  $("#dlgTitle").textContent = "التاريخ الهجري";
  $("#dlgBody").innerHTML = `
    <div class="hijri-dlg-stack" id="hijriAdjustDialog">
      <div class="hijri-dlg-preview" id="hijriDlgPreview" aria-live="polite">
        <div class="hijri-dlg-preview-head">
          <span>المعاينة الحية للتاريخ الهجري</span>
          <span id="hijriDlgPreviewBadge"></span>
        </div>
        <div class="hijri-dlg-preview-date" id="hijriDlgPreviewDate"></div>
        <div class="hijri-dlg-preview-sub" id="hijriDlgPreviewGreg"></div>
      </div>

      <div class="hijri-custom-box">
        <div class="hijri-custom-head">
          <label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>
        </div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" id="hijriCustomDecBtn" aria-label="تأخير يوم واحد">−</button>
          <input type="number" class="calc-input" id="hijriCustomOffsetInput" step="1" inputmode="numeric" value="${draftOffset}" aria-label="تعديل التاريخ بالأيام">
          <button type="button" class="calc-step-btn sl" id="hijriCustomIncBtn" aria-label="تقديم يوم واحد">+</button>
        </div>
      </div>

      <div class="hijri-dlg-actions">
        <button type="button" class="btn outlined sl" id="hijriDlgResetBtn">
          ${ic("refresh", "s18")}
          <span>إعادة ضبط</span>
        </button>
        <button type="button" class="btn sl" id="hijriDlgApplyBtn">
          ${ic("check", "s18")}
          <span>تطبيق الإزاحة</span>
        </button>
      </div>
    </div>
  `;

  const prevDateEl = $("#hijriDlgPreviewDate");
  const prevGregEl = $("#hijriDlgPreviewGreg");
  const prevBadgeEl = $("#hijriDlgPreviewBadge");
  const decBtn = $("#hijriCustomDecBtn");
  const incBtn = $("#hijriCustomIncBtn");
  const inputEl = $("#hijriCustomOffsetInput");
  const resetBtn = $("#hijriDlgResetBtn");
  const applyBtn = $("#hijriDlgApplyBtn");

  const renderPreview = () => {
    const now = new Date();
    const dayCtx = coreHooks.getIslamicDayContext(now);
    const autoDate = dayCtx.autoHijri || coreHooks.computeAutoHijriDate(now);
    const previewDate = coreHooks.addHijriDays(autoDate, draftOffset);
    const gregDate = dayCtx.shiftedGreg;

    if (prevDateEl) prevDateEl.textContent = coreHooks.formatHijriDateAr(previewDate);
    if (prevGregEl) {
      const sunsetNote = dayCtx.isAfterSunset ? " (بعد الغروب)" : "";
      prevGregEl.textContent = `${formatGregorianDateAr(gregDate, { weekday: true, utc: true })}${sunsetNote}`;
    }
    if (prevBadgeEl) {
      if (draftOffset === 0) {
        prevBadgeEl.textContent = "افتراضي";
      } else {
        const sign = draftOffset > 0 ? "+" : "−";
        const daysLabel = formatArCount(Math.abs(draftOffset), {
          one: "يوم واحد",
          two: "يومين",
          few: "أيام",
          many: "يوماً",
          other: "يوم"
        });
        prevBadgeEl.textContent = `${sign}${daysLabel}`;
      }
    }
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value = String(draftOffset);
    }
    const stepperWrap = decBtn?.closest?.(".hijri-custom-stepper") || decBtn?.parentElement || incBtn?.parentElement || $("#hijriAdjustDialog");
    syncBoundStepperFocus(stepperWrap, {
      decBtn,
      incBtn,
      decDisabled: draftOffset <= HIJRI_OFFSET_MIN,
      incDisabled: draftOffset >= HIJRI_OFFSET_MAX,
      fallbackEl: inputEl
    });
    if (resetBtn) resetBtn.disabled = state.hijriOffset === 0 && draftOffset === 0;
  };

  const stepOffset = delta => {
    draftOffset = Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, draftOffset + delta));
    if (inputEl) inputEl.value = String(draftOffset);
    renderPreview();
  };

  if (decBtn) decBtn.onclick = () => stepOffset(-1);
  if (incBtn) incBtn.onclick = () => stepOffset(1);
  if (inputEl) {
    inputEl.oninput = () => {
      const raw = inputEl.value.trim();
      if (!/^[+-]?\d+$/.test(raw)) return;
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed)) {
        draftOffset = Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, parsed));
        renderPreview();
      }
    };
    inputEl.onblur = () => {
      inputEl.value = String(draftOffset);
    };
  }
  if (resetBtn) {
    resetBtn.onclick = () => {
      draftOffset = 0;
      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      const dlgEl = $("#hijriAdjustDialog");
      if (activeEl && typeof activeEl.blur === "function" && (
        activeEl === inputEl ||
        (dlgEl?.contains?.(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName || ""))
      )) {
        activeEl.blur();
      }
      if (inputEl) inputEl.value = "0";
      coreHooks.setHijriOffset(0);
      renderPreview();
    };
  }
  if (applyBtn) {
    applyBtn.onclick = () => {
      if (draftOffset !== state.hijriOffset) {
        coreHooks.setHijriOffset(draftOffset);
      }
      coreHooks.closeModal();
    };
  }

  renderPreview();
  coreHooks.showModal(triggerEl || $("#hijriOffsetBtn"));
}

export { openHijriAdjustModal };
