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
  normalizeUiDigits,
  isolateLtr
} from "./state.js";
import { renderDataPending, syncChecklistAccordionSteps, bindChecklistAccordionToggles } from "./shared-shell.js";
import {
  toast,
  escapeHtml,
  getHijriDateKey,
  getItemProgress,
  setStepChecked,
  toggleItemCompleteAll,
  renderProgressBadgeHtml,
  getCanonicalShelf,
  isStructuralNote,
  isReferenceNote,
  getAccordionItems,
  getItemAccordionCount,
  syncProgressViews,
  openTasbihInTracker,
  openItemReader,
  closeDlgSourcePopover
} from "./core-app.js";

const STATION_TASBIH_LAUNCH_PRESETS = Object.freeze({
  subh: ["zahra"],
  dhuhr: ["zahra"],
  asr: ["zahra"],
  maghrib: ["zahra"],
  isha: ["zahra"],
  nafila_asr: ["istighfar70"],
  layl: ["istighfar70", "afw300", "zahra"]
});

const STATION_TASBIH_LAUNCH_LABELS = Object.freeze({
  zahra: "بدء تسبيح الزهراء",
  istighfar70: "بدء الاستغفار 70 مرة",
  afw300: "بدء «العفو» 300 مرة"
});

function buildTasbihLaunchButtonsHtml(stationId) {
  const presetIds = typeof stationId === "string" && Object.hasOwn(STATION_TASBIH_LAUNCH_PRESETS, stationId)
    ? STATION_TASBIH_LAUNCH_PRESETS[stationId]
    : null;
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const label = STATION_TASBIH_LAUNCH_LABELS[pid];
    if (!label) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${pid}" aria-label="${label}">${ic("tasbih", "s16")}<span>${label}</span></button>`;
  }).join("") + `</div>`;
}

function announceCompletionToggle(title, done) {
  const msg = done ? `تم إتمام «${title}»` : `تم إلغاء إتمام «${title}»`;
  toast(msg);
  announceStatus(msg);
}

function createLibCard(it, _halfFocus = false, showShelf = false, dateObj = null, _showTemporalBadge = false, options = null) {
  const itemId = "m-" + it.id;
  const resolveDateObj = () => dateObj || state.hijri;
  const dateKey = getHijriDateKey(resolveDateObj());
  const nonActionable = isStructuralNote(it) || isReferenceNote(it);
  const totalSteps = nonActionable ? 0 : getItemAccordionCount(it);
  const prog = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const cardMods = prog.done ? " is-done" : "";

  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap" + cardMods;

  const el = document.createElement("button");
  el.type = "button";
  el.className = "lib-card sl" + cardMods;
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = showShelf && shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : (itemType || shelf || "");
  const progBadgeHtml = nonActionable ? "" : renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog);
  const progFootHtml = progBadgeHtml ? `<div class="card-prog-foot">${progBadgeHtml}</div>` : "";
  el.innerHTML = `
    <div class="lib-card-body">
      <div class="lib-title">${normalizeUiDigits(it.title)}</div>
      <div class="lib-card-foot">
        <div class="lib-meta">${normalizeUiDigits(metaText)}</div>
      </div>
    </div>
    ${progFootHtml}
  `;
  el.onclick = () => openItemModal(it, { dateObj: resolveDateObj(), triggerEl: el });

  wrap.appendChild(el);
  if (options && typeof options.onRemove === "function") {
    const actionsWrap = document.createElement("div");
    actionsWrap.className = "lib-card-actions";
    actionsWrap.appendChild(createCardRemoveButton(it, options));
    wrap.appendChild(actionsWrap);
  }
  return wrap;
}

function createCardRemoveButton(it, options) {
  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "card-remove-btn sl";
  const removeLabel = typeof options.removeLabel === "string" && options.removeLabel.trim()
    ? options.removeLabel.trim()
    : `إزالة «${it.title}» من المحفوظات`;
  removeBtn.setAttribute("aria-label", removeLabel);
  removeBtn.title = removeLabel;
  removeBtn.innerHTML = ic("close", options.compactRemove ? "s16" : "s18");
  removeBtn.onclick = e => {
    e?.stopPropagation?.();
    options.onRemove(it, removeBtn);
  };
  return removeBtn;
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
          <span class="acc-head-l">${ic(a.icon, "s18")}<span class="acc-step-title">${isolateLtr(`${i + 1}.`)} ${a.title}</span></span>
          ${ic("expand_more", "s18 acc-chevron")}
        </button>
      </div>
      <div class="acc-panel" id="accPanel-${i}" role="region" aria-labelledby="accToggle-${i}">${a.body}${isLastWithTasbih ? launchHtml : ""}</div>
    </div>
  `;
  }).join("") + `</div>`;
}

function buildModalProgressBarHtml(progress, totalSteps, opts = {}) {
  const showCompleteBtn = opts.showCompleteBtn !== false;
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  const completeBtnHtml = showCompleteBtn
    ? `<button type="button" class="btn dlg-complete-btn sl" id="dlgCompleteAllBtn" aria-pressed="${progress.done}">
        ${ic(progress.done ? "check_circle-fill" : "check_circle", "s16")}
        <span id="dlgCompleteAllLabel" class="dlg-complete-label">${progress.done ? "تم الإكمال" : "إكمال العمل"}</span>
      </button>`
    : "";
  return `
    <div class="dlg-prog-bar">
      <div class="dlg-prog-meta">
        <span>تقدم الخطوات:</span>
        <strong id="dlgProgText" class="dlg-prog-text">${checkedCount}/${totalSteps}</strong>
      </div>
      ${completeBtnHtml}
    </div>
  `;
}

function syncModalProgressUI(progress, totalSteps, container = $("#dlgBody")) {
  if (!container) return;
  const done = Boolean(progress.done);
  const checkedCount = done ? totalSteps : progress.steps.length;
  const doneSet = new Set(progress.steps || []);
  const progText = $(".dlg-prog-text", container) || $("#dlgProgText");
  if (progText) progText.textContent = `${checkedCount}/${totalSteps}`;

  const syncCompleteButton = (btn, labelEl, toggleDoneClass = false, doneText = "تم الإكمال") => {
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(done));
    if (toggleDoneClass) btn.classList.toggle("is-done", done);
    setSvgIcon($(".ms", btn), done ? "check_circle-fill" : "check_circle");
    if (labelEl) labelEl.textContent = done ? doneText : "إكمال العمل";
  };

  const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
  syncCompleteButton(completeBtn, completeBtn && ($(".dlg-complete-label", completeBtn) || $("#dlgCompleteAllLabel")));

  const readerCompleteBtn = $("#readerCompleteBtn");
  if (readerCompleteBtn && container.id === "readerGuideBody") {
    syncCompleteButton(readerCompleteBtn, $(".reader-complete-label", readerCompleteBtn), true, "اكتمل");
  }

  syncChecklistAccordionSteps(container, idx => done || doneSet.has(idx));
}

function bindModalChecklistHandlers(container = $("#dlgBody"), ctx = state.activeModal) {
  if (!ctx || !container) return;
  const isPreview = Boolean(ctx.previewMode);

  bindChecklistAccordionToggles(container);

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
        announceCompletionToggle(ctx.title, res.done);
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

const VALID_SOURCE_TIERS = new Set(["primary", "secondary", "compiler"]);

function getCitationSourceTier(citation, sourcesById = null) {
  if (!citation || typeof citation !== "object") return "primary";
  if (VALID_SOURCE_TIERS.has(citation.source_tier)) return citation.source_tier;
  const sid = typeof citation.source_id === "string" ? citation.source_id.trim() : "";
  const map = sourcesById || state.sourcesById || null;
  if (sid && map && typeof map.get === "function") {
    const src = map.get(sid);
    if (src && VALID_SOURCE_TIERS.has(src.source_tier)) return src.source_tier;
  }
  if (SECONDARY_SOURCE_IDS.has(sid)) return "secondary";
  if (COMPILER_SOURCE_IDS.has(sid) || (!sid && citation.narrator_specificity === "compiler")) return "compiler";
  return "primary";
}

function isSpecificPaginatedCitation(c) {
  return Boolean(c && typeof c === "object" && c.narrator_specificity === "specific" && Number.isInteger(c.page) && c.page >= 1);
}

function getVerificationTier(status, citations, isStructuralIntro = false, sourcesById = null) {
  if (isStructuralIntro) return "structural_note";
  if (status === "mafatih_only") return "mafatih_only";
  if (status !== "verified") return "pending_review";
  if (!Array.isArray(citations)) return "source_linked";
  let flags = 0; // 1:valid 2:pri 4:priPage 8:priNonUmb 16:sec 32:secPage
  for (let i = 0; i < citations.length; i++) {
    const c = citations[i];
    if (!c || typeof c !== "object") continue;
    flags |= 1;
    const t = getCitationSourceTier(c, sourcesById);
    if (t === "primary") {
      flags |= 2 | (isSpecificPaginatedCitation(c) ? 4 : 0) | (c.narrator_specificity !== "generic_umbrella" ? 8 : 0);
    } else if (t === "secondary") {
      flags |= 16 | (isSpecificPaginatedCitation(c) ? 32 : 0);
    }
  }
  if (!(flags & 1)) return "source_linked";
  if (flags & 2) return (flags & 4) ? "page_verified" : ((flags & 8) ? "source_linked" : "umbrella_linked");
  if (flags & 16) return (flags & 32) ? "secondary_verified" : "secondary_linked";
  return "mafatih_only";
}

const VALID_VERIFY_TIERS = new Set([
  "page_verified", "source_linked", "secondary_verified", "secondary_linked",
  "umbrella_linked", "mafatih_only", "structural_note", "pending_review"
]);

function renderVerificationBadgeHtml(statusOrResolved, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const full = opts.variant === "full";
  const showPending = Boolean(opts.showPending);
  const itemIdAttr = opts.itemId != null ? ` data-verify-item-id="${escapeHtml(String(opts.itemId))}"` : "";

  let tier = "pending_review";
  const isObj = Boolean(statusOrResolved && typeof statusOrResolved === "object");
  if (isObj) {
    tier = VALID_VERIFY_TIERS.has(statusOrResolved.verification_tier)
      ? statusOrResolved.verification_tier
      : getVerificationTier(statusOrResolved.verification_status, statusOrResolved.citations, Boolean(statusOrResolved.is_structural_note));
  } else if (typeof statusOrResolved === "string") {
    if (VALID_VERIFY_TIERS.has(statusOrResolved)) tier = statusOrResolved;
    else if (statusOrResolved === "verified") tier = "source_linked";
  }

  const getValidCitations = () => (
    isObj && Array.isArray(statusOrResolved.citations)
      ? statusOrResolved.citations.filter(c => c && typeof c === "object")
      : []
  );

  const badge = (cls, t, title, icon, label) =>
    `<span class="verify-badge ${cls}" data-verify-tier="${t}"${itemIdAttr} title="${title}">${icon ? ic(icon, "s14") : ""}${label}</span>`;

  if (tier === "page_verified") return badge("is-verified", tier, "موثّق من المصادر الأولية برقم الصفحة والراوي المحدّد", "task_alt", "موثّق بالصفحة");
  if (tier === "source_linked") {
    const hasNamedPrimaryNarrator = getValidCitations().some(c =>
      getCitationSourceTier(c) === "primary"
      && c.narrator_specificity === "specific"
      && typeof c.narrator === "string"
      && c.narrator.trim().length > 0
    );
    const srcTitle = hasNamedPrimaryNarrator
      ? "مرتبط بمصدر أولي براوٍ محدّد — توثيق رقم الصفحة قيد الاستكمال"
      : "مرتبط بمصدر أولي — توثيق رقم الصفحة قيد الاستكمال";
    return badge("is-source-linked", tier, srcTitle, "menu_book", full ? "مرتبط بمصدر أولي" : "مرتبط بمصدر");
  }
  if (tier === "secondary_verified") return badge("is-secondary-verified", tier, "موثّق برقم الصفحة من موسوعة أو مصدر ثانوي متأخر", "task_alt", full ? "موثّق من مصدر ثانوي" : "مصدر ثانوي موثّق");
  if (tier === "secondary_linked") {
    const secondaryCitations = getValidCitations().filter(c => getCitationSourceTier(c) === "secondary");
    const isGenericSecondaryOnly = secondaryCitations.length > 0 && secondaryCitations.every(c => c.narrator_specificity === "generic_umbrella");
    const secondaryTitle = isGenericSecondaryOnly
      ? "إحالة عامة إلى مصدر ثانوي متأخر — توثيق الراوي المحدّد ورقم الصفحة أو المصدر الأولي قيد الاستكمال"
      : "مرتبط بمصدر ثانوي متأخر — توثيق رقم الصفحة أو المصدر الأولي قيد الاستكمال";
    return badge("is-secondary-linked", tier, secondaryTitle, "menu_book", full ? "مرتبط بمصدر ثانوي" : "مصدر ثانوي");
  }
  if (tier === "umbrella_linked") return badge("is-umbrella-linked", tier, "إحالة عامة إلى كتاب حديثي أولي — توثيق الراوي المحدّد ورقم الصفحة قيد الاستكمال", "menu_book", full ? "إحالة عامة لكتاب أولي" : "إحالة عامة");
  if (tier === "mafatih_only") return badge("is-mafatih", tier, "من متن مفاتيح الجنان", "", full ? "من متن مفاتيح الجنان" : "متن المفاتيح");
  if (tier === "structural_note") return badge("is-structural", tier, "مقدمة تحريرية من متن مفاتيح الجنان", "", "مقدمة تحريرية");
  if (showPending) return badge("is-pending", "pending_review", "قيد المراجعة والتوثيق", "", "قيد المراجعة والتوثيق");
  return "";
}

function hasActSourceMetadataLight(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (typeof lazyHooks.hasActSourceMetadata === "function") return lazyHooks.hasActSourceMetadata(entry);
  if (Array.isArray(entry.citations) && entry.citations.length > 0) return true;
  if (state.citationsById && entry.id != null) {
    const rec = state.citationsById[String(entry.id)];
    if (rec && Array.isArray(rec.citations) && rec.citations.length > 0) return true;
  }
  for (const seg of [entry.source, entry.reference, entry.primary_source_note, entry.book, entry.part, entry.main]) {
    if (typeof seg === "string" && seg.trim()) return true;
  }
  return false;
}

function syncDlgSourceButton(entry) {
  const btn = $("#dlgSourceBtn");
  const hasSource = hasActSourceMetadataLight(entry);
  if (btn) btn.hidden = !hasSource;
  if (!hasSource) closeDlgSourcePopover(false);
  return hasSource;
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

Object.assign(coreHooks, {
  buildAccordionHtml,
  buildModalProgressBarHtml,
  bindModalChecklistHandlers,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  getCitationSourceTier,
  getVerificationTier,
  renderVerificationBadgeHtml,
  syncDlgSourceButton
});

export {
  renderDataPending,
  createLibCard,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  bindModalChecklistHandlers,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  getVerificationTier,
  syncDlgSourceButton,
  openItemModal
};
