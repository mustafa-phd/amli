// Lazy/secondary ES module: deed-modal
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  WUDU_STEPS,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  normalizeUiDigits
} from "./state.js";
import {
  toast,
  escapeHtml,
  getHijriDateKey,
  getItemProgress,
  toggleItemCompleteAll,
  renderProgressBadgeHtml,
  getCompletionAriaLabel,
  getCanonicalShelf,
  isStructuralNote,
  isReferenceNote,
  isPendingTextPractice,
  getAccordionItems,
  getItemAccordionCount,
  buildTasbihLaunchButtonsHtml,
  syncProgressViews,
  openTasbihInTracker,
  openItemReader,
  closeDlgSourcePopover,
  closeReaderSourcePopover
} from "./core-app.js";

function renderDataPending(box) {
  if (!box) return;
  box.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "data-status-card" + (state.dataError ? " is-error" : "");
  wrap.setAttribute("role", state.dataError ? "alert" : "status");
  const p = document.createElement("p");
  p.className = "data-status-text";
  if (state.dataError) {
    p.innerHTML = `${ic("refresh", "s18")}<span>تعذر تحميل بيانات مفاتيح الجنان. تحقق من الاتصال ثم أعد المحاولة.</span>`;
    wrap.appendChild(p);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn tonal sl";
    btn.textContent = "إعادة المحاولة";
    btn.onclick = retryLoadCatalog;
    wrap.appendChild(btn);
  } else {
    p.innerHTML = `${ic("schedule", "s18")}<span>جارٍ تحميل الأعمال والمناسبات...</span>`;
    wrap.appendChild(p);
  }
  box.appendChild(wrap);
}


function createLibCard(it, halfFocus = false, showShelf = false, dateObj = null, showTemporalBadge = false, options = null) {
  const itemId = "m-" + it.id;
  const resolveDateObj = () => dateObj || state.hijri;
  const dateKey = getHijriDateKey(resolveDateObj());
  const nonActionable = isStructuralNote(it) || isReferenceNote(it);
  const totalSteps = nonActionable ? 0 : getItemAccordionCount(it);
  const prog = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);

  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap" + (halfFocus ? " half-focus" : "") + (prog.done ? " is-done" : "");

  const el = document.createElement("button");
  el.type = "button";
  el.className = "lib-card sl" + (halfFocus ? " half-focus" : "") + (prog.done ? " is-done" : "");
  const statusPill = halfFocus ? '<span class="state-pill">غير اليوم</span>' : "";
  const temporalLabel = showTemporalBadge
    ? getTemporalBadgeLabel(it)
    : "";
  const temporalPill = temporalLabel
    ? `<span class="state-pill temporal-pill">${temporalLabel}</span>`
    : "";
  const pendingPill = isPendingTextPractice(it)
    ? '<span class="verify-badge is-pending pending-text-badge" title="النص العربي الكامل لهذا العمل قيد التحقيق والإضافة">النص قيد التحقيق</span>'
    : "";
  const resolvedCitations = (state.citationsLoaded && typeof lazyHooks.resolveItemCitations === "function")
    ? lazyHooks.resolveItemCitations(it)
    : {
      verification_status: it.verification_status,
      verification_tier: (typeof it.verification_tier === "string" && it.verification_tier) || getVerificationTier(it.verification_status, it.citations, it && it.entry_kind === "structural_note"),
      citations: Array.isArray(it.citations) ? it.citations : []
    };
  const verifyPill = renderVerificationBadgeHtml(resolvedCitations, { variant: "compact", itemId: it.id });
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = showShelf && shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : (itemType || shelf || "");
  const bookmarked = Boolean(lazyHooks.isItemInAnyCollection?.(it.id));
  const bmIconHtml = bookmarked
    ? `<span class="card-bm-icon" aria-label="محفوظ في محفوظاتي" title="محفوظ في محفوظاتي">${ic("bookmark-fill", "s14")}</span>`
    : "";
  const progBadgeHtml = nonActionable ? "" : renderProgressBadgeHtml(dateKey, itemId, totalSteps);
  el.innerHTML = `
    <div class="lib-card-body">
      <div class="lib-title">${normalizeUiDigits(it.title)}</div>
      <div class="lib-card-foot">
        <div class="lib-meta">${normalizeUiDigits(metaText)}</div>
        ${bmIconHtml}
      </div>
    </div>
    <div class="card-prog-foot">${pendingPill}${verifyPill}${temporalPill}${statusPill}${progBadgeHtml}</div>
  `;
  el.onclick = () => openItemModal(it, { dateObj: resolveDateObj(), triggerEl: el });

  wrap.appendChild(el);
  if (nonActionable) {
    if (options && typeof options.onRemove === "function") {
      const actionsWrap = document.createElement("div");
      actionsWrap.className = "lib-card-actions";
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "card-remove-btn sl";
      const removeLabel = typeof options.removeLabel === "string" && options.removeLabel.trim()
        ? options.removeLabel.trim()
        : `إزالة «${it.title}» من المحفوظات`;
      removeBtn.setAttribute("aria-label", removeLabel);
      removeBtn.title = removeLabel;
      removeBtn.innerHTML = ic("close", "s18");
      removeBtn.onclick = e => {
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
        options.onRemove(it, removeBtn);
      };
      actionsWrap.appendChild(removeBtn);
      wrap.appendChild(actionsWrap);
    }
    return wrap;
  }

  const chkBtn = document.createElement("button");
  chkBtn.type = "button";
  chkBtn.className = "card-check-btn sl";
  chkBtn.setAttribute("aria-pressed", String(prog.done));
  chkBtn.setAttribute("aria-label", getCompletionAriaLabel(it.title, prog.done, "اكتمل"));
  chkBtn.innerHTML = `${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}<span class="card-check-label">اكتمل</span>`;
  chkBtn.onclick = () => {
    const activeDateKey = getHijriDateKey(resolveDateObj());
    const res = toggleItemCompleteAll(activeDateKey, itemId, totalSteps);
    syncProgressViews(activeDateKey);
    const msg = res.done ? `تم إتمام «${it.title}»` : `تم إلغاء إتمام «${it.title}»`;
    toast(msg);
    announceStatus(msg);
  };

  if (options && typeof options.onRemove === "function") {
    const actionsWrap = document.createElement("div");
    actionsWrap.className = "lib-card-actions";
    actionsWrap.appendChild(chkBtn);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "card-remove-btn sl";
    const removeLabel = typeof options.removeLabel === "string" && options.removeLabel.trim()
      ? options.removeLabel.trim()
      : `إزالة «${it.title}» من المحفوظات`;
    removeBtn.setAttribute("aria-label", removeLabel);
    removeBtn.title = removeLabel;
    removeBtn.innerHTML = ic("close", "s18");
    removeBtn.onclick = e => {
      if (e && typeof e.stopPropagation === "function") e.stopPropagation();
      options.onRemove(it, removeBtn);
    };
    actionsWrap.appendChild(removeBtn);
    wrap.appendChild(actionsWrap);
  } else {
    wrap.appendChild(chkBtn);
  }
  return wrap;
}

function buildAccordionHtml(steps, progress = { done: false, steps: [] }, opts = {}) {
  const all = getAccordionItems(steps, opts);
  if (!all.length) return "";
  const doneSet = new Set(progress.steps || []);
  const launchHtml = opts.stationId ? buildTasbihLaunchButtonsHtml(opts.stationId) : "";
  const isPreview = Boolean(opts.previewMode);
  const openFirst = opts.defaultOpenFirst !== undefined ? Boolean(opts.defaultOpenFirst) : !opts.collapseByDefault;
  return `<div class="acc-list">` + all.map((a, i) => {
    const checked = !isPreview && (progress.done || doneSet.has(i));
    const isLastWithTasbih = Boolean(launchHtml && i === all.length - 1);
    const expanded = (openFirst && i === 0) || isLastWithTasbih;
    const disabledAttrs = isPreview ? ` disabled aria-disabled="true"` : "";
    return `
    <div class="acc-item${expanded ? " open" : ""}${checked ? " step-done" : ""}" data-step-index="${i}">
      <div class="acc-head">
        <button type="button" class="acc-check sl" role="checkbox" aria-checked="${checked}" aria-label="تحديد الخطوة ${i + 1}: ${a.title}" data-step-index="${i}"${disabledAttrs}>
          <span class="step-box">${checked ? ic("check", "s16") : ""}</span>
        </button>
        <button type="button" class="acc-toggle sl" id="accToggle-${i}" aria-expanded="${expanded}" aria-controls="accPanel-${i}">
          <span class="acc-head-l">${ic(a.icon, "s18")}<span class="acc-step-title">${i + 1}. ${a.title}</span></span>
          ${ic("expand_more", "s18 acc-chevron")}
        </button>
      </div>
      <div class="acc-panel" id="accPanel-${i}" role="region" aria-labelledby="accToggle-${i}">${a.body}${isLastWithTasbih ? launchHtml : ""}</div>
    </div>
  `;
  }).join("") + `</div>`;
}

function buildModalProgressBarHtml(progress, totalSteps) {
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  return `
    <div class="dlg-prog-bar">
      <div class="dlg-prog-meta">
        <span>تقدم الخطوات:</span>
        <strong id="dlgProgText" class="dlg-prog-text">${checkedCount}/${totalSteps}</strong>
      </div>
      <button type="button" class="btn dlg-complete-btn sl" id="dlgCompleteAllBtn" aria-pressed="${progress.done}">
        ${ic(progress.done ? "check_circle-fill" : "check_circle", "s16")}
        <span id="dlgCompleteAllLabel" class="dlg-complete-label">${progress.done ? "تم الإكمال" : "إكمال العمل"}</span>
      </button>
    </div>
  `;
}

function syncModalProgressUI(progress, totalSteps, container = $("#dlgBody")) {
  if (!container) return;
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  const doneSet = new Set(progress.steps || []);
  const progText = $(".dlg-prog-text", container) || $("#dlgProgText");
  if (progText) progText.textContent = `${checkedCount}/${totalSteps}`;

  const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
  if (completeBtn) {
    completeBtn.setAttribute("aria-pressed", String(progress.done));
    setSvgIcon($(".ms", completeBtn), progress.done ? "check_circle-fill" : "check_circle");
    const lbl = $(".dlg-complete-label", completeBtn) || $("#dlgCompleteAllLabel");
    if (lbl) lbl.textContent = progress.done ? "تم الإكمال" : "إكمال العمل";
  }

  const readerCompleteBtn = $("#readerCompleteBtn");
  if (readerCompleteBtn && container && container.id === "readerGuideBody") {
    const done = Boolean(progress && progress.done);
    readerCompleteBtn.setAttribute("aria-pressed", String(done));
    readerCompleteBtn.classList.toggle("is-done", done);
    setSvgIcon($(".ms", readerCompleteBtn), done ? "check_circle-fill" : "check_circle");
    const rLbl = $(".reader-complete-label", readerCompleteBtn);
    if (rLbl) rLbl.textContent = done ? "تم الإكمال" : "إكمال العمل";
  }

  $$(".acc-item[data-step-index]", container).forEach(item => {
    const idx = parseInt(item.dataset.stepIndex, 10);
    const checked = progress.done || doneSet.has(idx);
    item.classList.toggle("step-done", checked);
    const chk = $(".acc-check", item);
    if (chk) {
      chk.setAttribute("aria-checked", String(checked));
      const box = $(".step-box", chk);
      if (box) box.innerHTML = checked ? ic("check", "s16") : "";
    }
  });
}

function bindModalChecklistHandlers(container = $("#dlgBody"), ctx = state.activeModal) {
  if (!ctx || !container) return;
  const isPreview = Boolean(ctx.previewMode);

  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });

  $$(".acc-check", container).forEach(btn => {
    if (isPreview) {
      btn.disabled = true;
      btn.setAttribute("aria-disabled", "true");
      btn.onclick = null;
    } else {
      btn.disabled = false;
      btn.removeAttribute("aria-disabled");
      btn.onclick = () => {
        const stepIndex = parseInt(btn.dataset.stepIndex, 10);
        const nextChecked = btn.getAttribute("aria-checked") !== "true";
        const res = setStepChecked(ctx.dateKey, ctx.itemId, stepIndex, nextChecked, ctx.totalSteps);
        syncModalProgressUI(res, ctx.totalSteps, container);
        syncProgressViews(ctx.dateKey);
        if (res.justCompleted) toast(`تم إتمام «${ctx.title}»`);
      };
    }
  });

  if (!isPreview) {
    const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
    if (completeBtn) {
      completeBtn.onclick = () => {
        const res = toggleItemCompleteAll(ctx.dateKey, ctx.itemId, ctx.totalSteps);
        syncModalProgressUI(res, ctx.totalSteps, container);
        syncProgressViews(ctx.dateKey);
        const msg = res.done ? `تم إتمام «${ctx.title}»` : `تم إلغاء إتمام «${ctx.title}»`;
        toast(msg);
        announceStatus(msg);
      };
    }
  }

  $$(".tasbih-launch-btn", container).forEach(btn => {
    btn.onclick = () => {
      openTasbihInTracker(btn.dataset.tasbihPreset);
    };
  });
}

const SECONDARY_SOURCE_IDS = new Set([
  "bihar_al_anwar",
  "wasail_al_shia",
  "tuhfat_al_zair",
  "zad_al_maad",
  "al_sahifa_al_alawiyya",
  "awalim_al_ulum"
]);
const COMPILER_SOURCE_IDS = new Set(["mafatih_al_jinan", "baqiyat_al_salihat", "mafatih"]);

function getCitationSourceTier(citation, sourcesById = null) {
  if (!citation || typeof citation !== "object") return "primary";
  if (citation.source_tier === "primary" || citation.source_tier === "secondary" || citation.source_tier === "compiler") {
    return citation.source_tier;
  }
  const sid = typeof citation.source_id === "string" ? citation.source_id.trim() : "";
  const map = sourcesById || (state && state.sourcesById) || null;
  if (sid && map && typeof map.get === "function") {
    const src = map.get(sid);
    if (src && (src.source_tier === "primary" || src.source_tier === "secondary" || src.source_tier === "compiler")) {
      return src.source_tier;
    }
  }
  if (SECONDARY_SOURCE_IDS.has(sid)) return "secondary";
  if (COMPILER_SOURCE_IDS.has(sid) || citation.narrator_specificity === "compiler") return "compiler";
  return "primary";
}

function isSpecificPaginatedCitation(c) {
  return Boolean(c && typeof c === "object" && c.narrator_specificity === "specific" && Number.isInteger(c.page) && c.page >= 1);
}

function getVerificationTier(status, citations, isStructuralIntro = false, sourcesById = null) {
  if (isStructuralIntro) return "structural_note";
  if (status === "mafatih_only") return "mafatih_only";
  if (status !== "verified") return "pending_review";
  const list = Array.isArray(citations) ? citations.filter(c => c && typeof c === "object") : [];
  if (list.length === 0) return "source_linked";
  const primary = [];
  const secondary = [];
  for (let i = 0; i < list.length; i++) {
    const t = getCitationSourceTier(list[i], sourcesById);
    if (t === "primary") primary.push(list[i]);
    else if (t === "secondary") secondary.push(list[i]);
  }
  if (primary.length > 0) {
    if (primary.some(isSpecificPaginatedCitation)) return "page_verified";
    if (primary.some(c => c.narrator_specificity !== "generic_umbrella")) return "source_linked";
    return "umbrella_linked";
  }
  if (secondary.length > 0) {
    return secondary.some(isSpecificPaginatedCitation) ? "secondary_verified" : "secondary_linked";
  }
  return "mafatih_only";
}

// getCitationPendingNoticeText extracted to lazy module assets/js/provenance-popover.js

const VALID_VERIFY_TIERS = new Set([
  "page_verified", "source_linked", "secondary_verified", "secondary_linked",
  "umbrella_linked", "mafatih_only", "structural_note", "pending_review"
]);

function renderVerificationBadgeHtml(statusOrResolved, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const full = opts.variant === "full";
  const showPending = Boolean(opts.showPending);
  const itemIdAttr = opts.itemId !== undefined && opts.itemId !== null
    ? ` data-verify-item-id="${escapeHtml(String(opts.itemId))}"`
    : "";

  let tier = "pending_review";
  if (statusOrResolved && typeof statusOrResolved === "object") {
    if (typeof statusOrResolved.verification_tier === "string" && VALID_VERIFY_TIERS.has(statusOrResolved.verification_tier)) {
      tier = statusOrResolved.verification_tier;
    } else {
      tier = getVerificationTier(
        statusOrResolved.verification_status,
        statusOrResolved.citations,
        Boolean(statusOrResolved.is_structural_note)
      );
    }
  } else if (typeof statusOrResolved === "string") {
    if (VALID_VERIFY_TIERS.has(statusOrResolved)) tier = statusOrResolved;
    else if (statusOrResolved === "verified") tier = "source_linked";
  }

  const citations = statusOrResolved && typeof statusOrResolved === "object" && Array.isArray(statusOrResolved.citations)
    ? statusOrResolved.citations.filter(c => c && typeof c === "object")
    : [];
  const hasNamedPrimaryNarrator = citations.some(c => (
    getCitationSourceTier(c) === "primary"
    && c.narrator_specificity === "specific"
    && typeof c.narrator === "string"
    && c.narrator.trim().length > 0
  ));
  const secondaryCitations = citations.filter(c => getCitationSourceTier(c) === "secondary");
  const isGenericSecondaryOnly = Boolean(
    tier === "secondary_linked"
    && secondaryCitations.length > 0
    && secondaryCitations.every(c => c.narrator_specificity === "generic_umbrella")
  );

  const badge = (cls, t, title, icon, label) =>
    `<span class="verify-badge ${cls}" data-verify-tier="${t}"${itemIdAttr} title="${title}">${icon ? ic(icon, "s14") : ""}${label}</span>`;

  if (tier === "page_verified") return badge("is-verified", tier, "موثّق من المصادر الأولية برقم الصفحة والراوي المحدّد", "task_alt", "موثّق بالصفحة");
  if (tier === "source_linked") {
    const srcTitle = hasNamedPrimaryNarrator
      ? "مرتبط بمصدر أولي براوٍ محدّد — توثيق رقم الصفحة قيد الاستكمال"
      : "مرتبط بمصدر أولي — توثيق رقم الصفحة قيد الاستكمال";
    return badge("is-source-linked", tier, srcTitle, "menu_book", full ? "مرتبط بمصدر أولي" : "مرتبط بمصدر");
  }
  if (tier === "secondary_verified") return badge("is-secondary-verified", tier, "موثّق برقم الصفحة من موسوعة أو مصدر ثانوي متأخر", "task_alt", full ? "موثّق من مصدر ثانوي" : "مصدر ثانوي موثّق");
  if (isGenericSecondaryOnly) {
    return badge("is-umbrella-linked", "umbrella_linked", "إحالة عامة إلى مصدر ثانوي متأخر — توثيق الراوي المحدّد ورقم الصفحة أو المصدر الأولي قيد الاستكمال", "menu_book", full ? "إحالة عامة لمصدر ثانوي" : "إحالة عامة");
  }
  if (tier === "secondary_linked") return badge("is-secondary-linked", tier, "مرتبط بمصدر ثانوي متأخر — توثيق رقم الصفحة أو المصدر الأولي قيد الاستكمال", "menu_book", full ? "مرتبط بمصدر ثانوي" : "مصدر ثانوي");
  if (tier === "umbrella_linked") return badge("is-umbrella-linked", tier, "إحالة عامة إلى كتاب حديثي أولي — توثيق الراوي المحدّد ورقم الصفحة قيد الاستكمال", "menu_book", full ? "إحالة عامة لكتاب أولي" : "إحالة عامة");
  if (tier === "mafatih_only") return badge("is-mafatih", tier, "من متن مفاتيح الجنان", "", full ? "من متن مفاتيح الجنان" : "متن المفاتيح");
  if (tier === "structural_note") return badge("is-structural", tier, "مقدمة تحريرية من متن مفاتيح الجنان", "", "مقدمة تحريرية");
  if (showPending) return badge("is-pending", "pending_review", "قيد المراجعة والتوثيق", "", "قيد المراجعة والتوثيق");
  return "";
}

// Provenance, citations, and source popover builders extracted to lazy module assets/js/provenance-popover.js

function hasActSourceMetadataLight(entry) {
  const item = entry && typeof entry === "object" ? entry : null;
  if (!item) return false;
  if (typeof lazyHooks.hasActSourceMetadata === "function") return lazyHooks.hasActSourceMetadata(item);
  if (Array.isArray(item.citations) && item.citations.length > 0) return true;
  if (state.citationsById && item.id != null) {
    const rec = state.citationsById[String(item.id)];
    if (rec && Array.isArray(rec.citations) && rec.citations.length > 0) return true;
  }
  if (typeof item.source === "string" && item.source.trim()) return true;
  if (typeof item.reference === "string" && item.reference.trim()) return true;
  if (typeof item.primary_source_note === "string" && item.primary_source_note.trim()) return true;
  for (const seg of [item.book, item.part, item.main]) {
    if (typeof seg === "string" && seg.trim()) return true;
  }
  return false;
}

function syncSourceButtonLight(hookName, btnSelector, closeFn, entry, options = {}) {
  if (typeof lazyHooks[hookName] === "function") {
    return lazyHooks[hookName](entry, options);
  }
  const btn = $(btnSelector);
  const hasSource = hasActSourceMetadataLight(entry);
  if (btn) btn.hidden = !hasSource;
  if (!hasSource) closeFn(false);
  return hasSource;
}

function syncDlgSourceButton(entry, options = {}) {
  return syncSourceButtonLight("syncDlgSourceButton", "#dlgSourceBtn", closeDlgSourcePopover, entry, options);
}

function syncReaderSourceButton(entry, options = {}) {
  return syncSourceButtonLight("syncReaderSourceButton", "#readerSourceBtn", closeReaderSourcePopover, entry, options);
}

function renderOptionalWuduHtml(panelId = "dlgOptWuduPanel") {
  return `
    <div class="wudu-opt-box">
      <button type="button" class="wudu-opt-btn sl" aria-expanded="false" aria-controls="${panelId}">
        <span class="wudu-opt-btn-main">${ic("water_drop", "s16")}<span>مراجعة خطوات الوضوء (اختياري)</span></span>
        ${ic("expand_more", "s18 wudu-opt-chev")}
      </button>
      <div class="wudu-opt-panel" id="${panelId}" hidden>
        <ol>${WUDU_STEPS.map(s => `<li>${s}</li>`).join("")}</ol>
      </div>
    </div>
  `;
}

function bindOptionalWuduHandlers(container = $("#dlgBody")) {
  if (!container) return;
  $$(".wudu-opt-btn", container).forEach(btn => {
    btn.onclick = () => {
      const panelId = btn.getAttribute("aria-controls");
      const panel = panelId ? container.querySelector(`#${panelId}`) : btn.nextElementSibling;
      const expanded = btn.getAttribute("aria-expanded") === "true";
      const next = !expanded;
      btn.setAttribute("aria-expanded", String(next));
      if (panel) panel.hidden = !next;
    };
  });
}


async function openItemModal(it, { dateObj = state.hijri, triggerEl = null } = {}) {
  return openItemReader(it, { dateObj, triggerEl });
}

Object.assign(lazyHooks, {
  renderDataPending,
  createLibCard,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncModalProgressUI,
  bindModalChecklistHandlers,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  renderVerificationBadgeHtml,
  openItemModal
});

Object.assign(coreHooks, {
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncModalProgressUI,
  bindModalChecklistHandlers,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  getCitationSourceTier,
  getVerificationTier,
  renderVerificationBadgeHtml,
  syncDlgSourceButton,
  syncReaderSourceButton,
  openItemModal
});

export {
  renderDataPending,
  createLibCard,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncModalProgressUI,
  bindModalChecklistHandlers,
  getCitationSourceTier,
  isSpecificPaginatedCitation,
  getVerificationTier,
  renderVerificationBadgeHtml,
  hasActSourceMetadataLight,
  syncSourceButtonLight,
  syncDlgSourceButton,
  syncReaderSourceButton,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  openItemModal
};
