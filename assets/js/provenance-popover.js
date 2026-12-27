// Lazy ES module: provenance-popover
// Provenance, citations, source popover, and deed modal helpers (consolidated)

import { $, state, ic, setSvgIcon, isolateLtr, WUDU_STEPS, coreHooks, lazyHooks, DETAIL_CHUNK_STEP, normalizeUiDigits, indexSourcesCatalog, isAbortErr, getKnownDetailBuckets } from "./state.js";
import { $$, buildTasbihLaunchButtonsHtml, syncChecklistAccordionSteps, bindChecklistAccordionToggles } from "./ui-helpers.js";
import {
  toast,
  escapeHtml,
  setStepChecked,
  toggleItemCompleteAll,
  getAccordionItems,
  syncProgressViews,
  openTasbihInTracker,
  itemDetailCache,
  loadCatalogManifest
} from "./core-app.js";

function formatCitationVolumePage(citation) {
  if (!citation || typeof citation !== "object") return "";
  const parts = [];
  if (Number.isInteger(citation.volume) && citation.volume >= 1) {
    parts.push(`ج ${citation.volume}`);
  }
  if (Number.isInteger(citation.page) && citation.page >= 1) {
    parts.push(`ص ${citation.page}`);
  }
  return parts.join("، ");
}

function resolveCitationSourceTier(citation, sourcesMap = null) {
  return getCitationSourceTier(citation, sourcesMap);
}

const SOURCE_TIER_PILLS = {
  secondary: '<span class="prov-tier-pill is-secondary" data-source-tier="secondary">مصدر ثانوي</span>',
  compiler: '<span class="prov-tier-pill is-compiler" data-source-tier="compiler">جمع مفاتيح الجنان</span>',
  primary: '<span class="prov-tier-pill is-primary" data-source-tier="primary">مصدر أولي</span>'
};

function renderSourceTierPillHtml(sourceTier) {
  return SOURCE_TIER_PILLS[sourceTier] || SOURCE_TIER_PILLS.primary;
}

function getCitationPendingNoticeText(citations, tierOrOptions = null) {
  if (!Array.isArray(citations) || citations.length === 0) return "";
  let tier = "";
  let status = "";
  let isStructuralIntro = false;
  if (typeof tierOrOptions === "string") {
    tier = tierOrOptions;
  } else if (tierOrOptions && typeof tierOrOptions === "object") {
    tier = tierOrOptions.verification_tier || tierOrOptions.tier || "";
    status = tierOrOptions.verification_status || tierOrOptions.status || "";
    isStructuralIntro = Boolean(tierOrOptions.is_structural_note || tierOrOptions.isStructuralIntro);
  }
  if (tier === "mafatih_only" || tier === "structural_note" || status === "mafatih_only" || isStructuralIntro) {
    return "";
  }
  const sourcesMap = tierOrOptions && typeof tierOrOptions === "object" && tierOrOptions.sourcesById
    ? tierOrOptions.sourcesById
    : null;
  let allCompilerOnly = true;
  let hasPaginatedCitation = false;
  let hasPaginatedSecondary = false;
  let hasUnpaginatedPrimary = false;
  let hasMissingVolumePage = false;
  let hasGenericNarrator = false;
  for (const c of citations) {
    if (!c || typeof c !== "object") {
      allCompilerOnly = false;
      hasMissingVolumePage = true;
      continue;
    }
    if (c.narrator_specificity !== "compiler") allCompilerOnly = false;
    if (c.narrator_specificity === "generic_umbrella") hasGenericNarrator = true;
    const hasPage = Number.isInteger(c.page) && c.page >= 1;
    const srcTier = resolveCitationSourceTier(c, sourcesMap);
    if (srcTier === "primary") {
      if (hasPage) hasPaginatedCitation = true;
      else hasUnpaginatedPrimary = true;
    } else if (srcTier === "secondary" && hasPage) {
      hasPaginatedSecondary = true;
    }
    if (!hasPage || !formatCitationVolumePage(c)) hasMissingVolumePage = true;
  }
  if (allCompilerOnly && !hasPaginatedSecondary && !hasUnpaginatedPrimary) return "";
  if (hasPaginatedCitation && hasMissingVolumePage) {
    if (hasGenericNarrator) {
      return "تم توثيق المرجع الأساسي برقم الصفحة، ويجري استكمال أرقام الصفحات والرواة لبعض المصادر الإضافية.";
    }
    return "تم توثيق المرجع الأساسي برقم الصفحة، ويجري استكمال أرقام الصفحات لبعض المصادر الإضافية.";
  }
  if (!hasPaginatedCitation && hasPaginatedSecondary && hasUnpaginatedPrimary) {
    if (hasGenericNarrator) {
      return "تم توثيق المرجع الثانوي برقم الصفحة، ويجري استكمال أرقام الصفحات والرواة للمصدر الأولي.";
    }
    return "تم توثيق المرجع الثانوي برقم الصفحة، ويجري استكمال أرقام الصفحات للمصدر الأولي.";
  }
  if (hasMissingVolumePage && hasGenericNarrator) {
    return "توثيق رقم الصفحة الدقيقة والراوي المحدّد من الطبعة المعتمدة قيد الاستكمال.";
  }
  if (hasMissingVolumePage) {
    return "توثيق رقم الجزء والصفحة الدقيقة من الطبعة المعتمدة قيد الاستكمال.";
  }
  if (hasGenericNarrator) {
    return "توثيق اسم الراوي المحدّد في السند قيد الاستكمال.";
  }
  return "";
}

function normalizeResolvedCitation(ref, src, sourcesMap) {
  const bookTitle = src ? (src.book_title || "") : (ref.book_title || ref.primary_book || "");
  const sourceTier = src
    ? resolveCitationSourceTier(
        { source_id: src.source_id, source_tier: src.source_tier || ref.source_tier, narrator_specificity: ref.narrator_specificity },
        sourcesMap
      )
    : resolveCitationSourceTier(ref, sourcesMap);
  return {
    source_id: src ? src.source_id : (ref.source_id || ""),
    source_tier: sourceTier,
    book_title: bookTitle,
    primary_book: src ? bookTitle : (ref.primary_book || ref.book_title || ""),
    author: (src ? src.author : ref.author) || "",
    edition: (src ? src.edition : ref.edition) || "",
    narrator: ref.narrator || "",
    narrator_specificity: ref.narrator_specificity || "",
    section: typeof ref.section === "string" ? ref.section : "",
    volume: Number.isInteger(ref.volume) ? ref.volume : null,
    page: Number.isInteger(ref.page) ? ref.page : null,
    volume_page: ref.volume_page || "",
    note: ref.note || ""
  };
}

function collectMafatihPathParts(item) {
  const pathParts = [];
  if (!item) return pathParts;
  for (const seg of [item.book, item.part, item.main]) {
    const clean = typeof seg === "string" ? normalizeUiDigits(seg.trim()) : "";
    if (clean && !pathParts.includes(clean)) pathParts.push(clean);
  }
  return pathParts;
}

function getTierContextNoticeText(tier, status = "") {
  if (tier === "structural_note") {
    return "مقدمة تحريرية من متن كتاب مفاتيح الجنان للشيخ عباس القمي لبيان ترتيب الأبواب والفصول.";
  }
  if (tier === "mafatih_only" || status === "mafatih_only") {
    return "هذا النص من متن كتاب مفاتيح الجنان للشيخ عباس القمي دون تخريج حديثي منفصل.";
  }
  return "";
}

function resolveItemCitations(itemOrId, options = {}) {
  const item = itemOrId && typeof itemOrId === "object" ? itemOrId : null;
  const id = item ? item.id : itemOrId;
  const citationsMap = options.citationsById !== undefined
    ? options.citationsById
    : state.citationsById;
  const rawSources = options.sourcesById !== undefined
    ? options.sourcesById
    : state.sourcesById;
  const sourcesMap = rawSources && typeof rawSources.get === "function"
    ? rawSources
    : (rawSources && typeof rawSources === "object" ? indexSourcesCatalog(rawSources) : null);

  const entry = citationsMap && typeof citationsMap === "object" && id !== undefined && id !== null
    ? citationsMap[String(id)]
    : null;

  const catalogItem = !item && state.dataById instanceof Map && Number.isInteger(Number(id))
    ? state.dataById.get(Number(id))
    : null;
  const resolvedItem = item || catalogItem;
  const isStructuralIntro = Boolean(resolvedItem && resolvedItem.entry_kind === "structural_note");

  const hasDetailStatus = Boolean(
    entry ||
    (resolvedItem && (Array.isArray(resolvedItem.citations) || typeof resolvedItem.arabic_text === "string"))
  );
  const status = (entry && typeof entry.verification_status === "string" && entry.verification_status)
    || (resolvedItem && typeof resolvedItem.verification_status === "string" && resolvedItem.verification_status)
    || (hasDetailStatus ? "verified" : "pending_review");

  if (entry && Array.isArray(entry.citations) && sourcesMap && sourcesMap.size > 0) {
    const resolved = [];
    for (const ref of entry.citations) {
      if (!ref || typeof ref !== "object") continue;
      const src = typeof ref.source_id === "string" ? sourcesMap.get(ref.source_id) : null;
      if (!src) continue;
      resolved.push(normalizeResolvedCitation(ref, src, sourcesMap));
    }
    return {
      verification_status: status,
      verification_tier: getVerificationTier(status, resolved, isStructuralIntro, sourcesMap),
      citations: resolved,
      fromCatalog: true
    };
  }

  const fallbackCitations = [];
  if (resolvedItem && Array.isArray(resolvedItem.citations)) {
    for (const c of resolvedItem.citations) {
      if (!c || typeof c !== "object") continue;
      const src = sourcesMap && typeof c.source_id === "string" ? sourcesMap.get(c.source_id) : null;
      const normalized = normalizeResolvedCitation(c, src, sourcesMap);
      if (!src && !normalized.book_title.trim() && !normalized.primary_book.trim()) continue;
      fallbackCitations.push(normalized);
    }
  }

  const precomputedTier = resolvedItem && typeof resolvedItem.verification_tier === "string" && resolvedItem.verification_tier
    ? resolvedItem.verification_tier
    : "";
  const usePrecomputedTier = Boolean(precomputedTier && fallbackCitations.length === 0);

  return {
    verification_status: status,
    verification_tier: usePrecomputedTier
      ? precomputedTier
      : getVerificationTier(status, fallbackCitations, isStructuralIntro, sourcesMap),
    citations: fallbackCitations,
    fromCatalog: false
  };
}

function renderPendingNoticeHtml(text) {
  return text
    ? `<p class="prov-pending-notice" role="note">${ic("info", "s14")}<span>${escapeHtml(text)}</span></p>`
    : "";
}

function renderCitationListHtml(citations, { variant = "panel" } = {}) {
  const esc = escapeHtml;
  const isPopover = variant === "popover";
  return `<ul class="prov-list seg-list seg-list--md">${citations.map(c => {
    const f = extractCitationDisplayFields(c);
    const bookHeadHtml = f.bookTitle
      ? `<div class="prov-book"><span>${esc(f.bookTitle)}</span>${f.tierPillHtml}</div>`
      : "";
    if (isPopover) {
      const details = [
        f.authorText ? `المؤلف: ${esc(f.authorText)}` : "",
        f.editionText ? `الطبعة: ${esc(f.editionText)}` : "",
        f.narratorText ? `الراوي: ${esc(f.narratorText)}` : "",
        f.sectionText ? `الباب: ${esc(f.sectionText)}` : "",
        f.vpNum ? `الموضع: ${esc(f.vpNum)}` : "",
        !f.hasStructuredLoc && f.volumePageText ? `الموضع: ${esc(f.volumePageText)}` : ""
      ].filter(Boolean).join(" • ");
      return `<li class="prov-item">${bookHeadHtml}${details ? `<div class="source-pop-meta">${details}</div>` : ""}${f.noteText ? `<div class="source-pop-note">${esc(f.noteText)}</div>` : ""}</li>`;
    }
    const vpLabel = Number.isInteger(c.volume) ? "الجزء والصفحة:" : "الصفحة:";
    const metaRows = [
      f.authorText ? `<div class="prov-row"><dt>المؤلف:</dt><dd>${esc(f.authorText)}</dd></div>` : "",
      f.editionText ? `<div class="prov-row"><dt>الطبعة:</dt><dd>${esc(f.editionText)}</dd></div>` : "",
      f.narratorText ? `<div class="prov-row"><dt>الراوي:</dt><dd>${esc(f.narratorText)}</dd></div>` : "",
      f.sectionText ? `<div class="prov-row"><dt>الباب / الفصل:</dt><dd>${esc(f.sectionText)}</dd></div>` : "",
      f.vpNum ? `<div class="prov-row"><dt>${vpLabel}</dt><dd>${esc(f.vpNum)}</dd></div>` : "",
      !f.hasStructuredLoc && f.volumePageText ? `<div class="prov-row"><dt>الموضع:</dt><dd>${esc(f.volumePageText)}</dd></div>` : ""
    ].filter(Boolean).join("");
    const metaHtml = metaRows ? `<dl class="prov-meta">${metaRows}</dl>` : "";
    return `
      <li class="prov-item">
        ${bookHeadHtml}
        ${metaHtml}
        ${f.noteText ? `<p class="prov-note">${esc(f.noteText)}</p>` : ""}
      </li>
    `;
  }).join("")}</ul>`;
}

function renderProvenanceHtml(item, options = {}) {
  const resolved = resolveItemCitations(item, options);
  const status = resolved.verification_status || "pending_review";
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const isStructuralIntro = item && item.entry_kind === "structural_note";
  const primarySourceNote = typeof item.primary_source_note === "string"
    ? normalizeUiDigits(item.primary_source_note.trim())
    : "";
  const pathParts = collectMafatihPathParts(item);

  const tier = resolved.verification_tier || getVerificationTier(status, citations, isStructuralIntro);
  const badgeHtml = renderVerificationBadgeHtml(resolved, { variant: "full", showPending: true });
  const pendingNoticeText = citations.length > 0 ? getCitationPendingNoticeText(citations, tier) : "";
  const pendingNoticeHtml = renderPendingNoticeHtml(pendingNoticeText);

  const tierNoticeText = getTierContextNoticeText(tier);
  const tierContextNoticeHtml = tierNoticeText ? `<p class="prov-notice">${tierNoticeText}</p>` : "";

  const primaryNoteHtml = primarySourceNote
    ? `<p class="prov-source-note"><span class="prov-source-note-label">ملاحظة المصدر الأولي:</span>${escapeHtml(primarySourceNote)}</p>`
    : "";

  let bodyHtml = "";
  if (citations.length > 0) {
    bodyHtml = `${renderCitationListHtml(citations, { variant: "panel" })}${tierContextNoticeHtml}${pendingNoticeHtml}${primaryNoteHtml}`;
  } else if (isStructuralIntro || status === "mafatih_only") {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">${getTierContextNoticeText(isStructuralIntro ? "structural_note" : "mafatih_only")}</p>`;
  } else if (primaryNoteHtml) {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">التخريج الحديثي التفصيلي قيد المراجعة والتوثيق؛ ويُعرض أدناه موضعه في كتاب مفاتيح الجنان.</p>`;
  } else {
    bodyHtml = `<p class="prov-notice">جارٍ العمل على توثيق التخريج الأولي لهذا العمل من أمهات كتب الحديث؛ ويُعرض أدناه موضعه في كتاب مفاتيح الجنان.</p>`;
  }

  const pathHtml = pathParts.length
    ? `<div class="prov-path"><span class="prov-path-label">موضعه في مفاتيح الجنان:</span><span class="prov-path-val">${pathParts.map(p => escapeHtml(p)).join(" › ")}</span></div>`
    : "";

  return `
    <section class="prov-box" aria-label="المصدر والتخريج">
      <div class="prov-head">
        <h3 class="prov-title">${ic("menu_book-fill", "s16")}المصدر والتخريج</h3>
        ${badgeHtml}
      </div>
      ${bodyHtml}
      ${pathHtml}
    </section>
  `;
}

function hasActSourceMetadata(entry, options = {}) {
  const item = entry && typeof entry === "object" ? entry : null;
  if (!item) return false;
  const resolved = resolveItemCitations(item, options);
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  if (citations.length > 0) return true;
  for (const seg of [item.source, item.reference, item.primary_source_note, item.book, item.part, item.main]) {
    if (typeof seg === "string" && seg.trim()) return true;
  }
  return false;
}

function extractCitationDisplayFields(c) {
  const bookTitle = normalizeUiDigits(c.book_title || c.primary_book || "").trim();
  const authorText = normalizeUiDigits(c.author || "").trim();
  const editionText = normalizeUiDigits(c.edition || "");
  const narratorText = normalizeUiDigits(c.narrator || "");
  const sectionText = typeof c.section === "string" ? normalizeUiDigits(c.section.trim()) : "";
  const vpNum = formatCitationVolumePage(c);
  const volumePageText = normalizeUiDigits(c.volume_page || "");
  const noteText = normalizeUiDigits(c.note || "");
  const hasStructuredLoc = Boolean(sectionText || vpNum);
  const tierPillHtml = renderSourceTierPillHtml(resolveCitationSourceTier(c));
  return {
    bookTitle,
    authorText,
    editionText,
    narratorText,
    sectionText,
    vpNum,
    volumePageText,
    noteText,
    hasStructuredLoc,
    tierPillHtml
  };
}

function renderActSourcePopoverHtml(entry, options = {}) {
  const item = entry && typeof entry === "object" ? entry : null;
  const resolved = item
    ? resolveItemCitations(item, options)
    : { verification_status: "pending_review", citations: [] };
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const directSource = item && typeof item.source === "string" ? normalizeUiDigits(item.source.trim()) : "";
  const directRef = item && typeof item.reference === "string" ? normalizeUiDigits(item.reference.trim()) : "";
  const primaryNote = item && typeof item.primary_source_note === "string" ? normalizeUiDigits(item.primary_source_note.trim()) : "";

  const pathParts = collectMafatihPathParts(item);

  const popoverTier = resolved.verification_tier || getVerificationTier(
    resolved.verification_status,
    citations,
    Boolean(item && item.entry_kind === "structural_note")
  );
  const popoverTierNotice = getTierContextNoticeText(popoverTier, resolved.verification_status);
  const tierContextNoticeHtml = popoverTierNotice ? `<p class="source-pop-notice">${popoverTierNotice}</p>` : "";

  const parts = [];
  if (citations.length > 0) {
    parts.push(renderCitationListHtml(citations, { variant: "popover" }));
    if (tierContextNoticeHtml) {
      parts.push(tierContextNoticeHtml);
    }
    const pendingNoticeHtml = renderPendingNoticeHtml(getCitationPendingNoticeText(citations, popoverTier));
    if (pendingNoticeHtml) {
      parts.push(pendingNoticeHtml);
    }
  } else if (tierContextNoticeHtml) {
    parts.push(tierContextNoticeHtml);
  } else if (item && (popoverTier === "pending_review" || resolved.verification_status !== "verified")) {
    parts.push(renderPendingNoticeHtml("التخريج الحديثي التفصيلي قيد المراجعة والتوثيق."));
  }
  if (directSource) {
    parts.push(`<p class="source-pop-line">${escapeHtml(directSource)}</p>`);
  }
  if (directRef && directRef !== directSource) {
    parts.push(`<p class="source-pop-line">${escapeHtml(directRef)}</p>`);
  }
  if (primaryNote) {
    parts.push(`<p class="source-pop-note">${escapeHtml(primaryNote)}</p>`);
  }
  if (pathParts.length > 0) {
    parts.push(`<p class="source-pop-path"><span>الموضع في مفاتيح الجنان:</span> ${pathParts.map(p => escapeHtml(p)).join(" › ")}</p>`);
  }

  const badgeHtml = renderVerificationBadgeHtml(resolved, { variant: "full", showPending: Boolean(item) });
  const hasVerifiedMeta = parts.length > 0;
  const contentHtml = hasVerifiedMeta
    ? parts.join("")
    : `<p class="source-pop-empty">المصدر غير محدد</p>`;

  return `
    <div class="source-pop-head">
      <span class="source-pop-title">${ic("menu_book-fill", "s16")}مصدر العمل</span>
      ${badgeHtml}
    </div>
    <div class="source-pop-body">${contentHtml}</div>
  `;
}

function closeSourcePopover(popSelector, btnSelector, restoreFocus = false) {
  const pop = $(popSelector);
  const btn = $(btnSelector);
  if (pop) pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && !btn.hidden) btn.focus();
  }
}

function bindSourcePopoverKeydown(pop, closeFn) {
  if (!pop || pop.dataset?.sourcePopKeyBound === "1") return;
  if (typeof pop.setAttribute === "function" && !pop.hasAttribute("tabindex")) {
    pop.setAttribute("tabindex", "0");
  }
  if (typeof pop.addEventListener === "function") {
    pop.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeFn(true);
      }
    });
  }
  if (pop.dataset) pop.dataset.sourcePopKeyBound = "1";
}

function toggleSourcePopover(popSelector, btnSelector, closeFn, getEntry, onBeforeToggle = null) {
  const pop = $(popSelector);
  const btn = $(btnSelector);
  if (!pop || !btn || btn.hidden) return;
  const willOpen = pop.hidden;
  onBeforeToggle?.(willOpen);
  if (willOpen) {
    bindSourcePopoverKeydown(pop, closeFn);
    populateSourcePopover(pop, getEntry());
  }
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
}

function closeDlgSourcePopover(restoreFocus = false) {
  closeSourcePopover("#dlgSourcePopover", "#dlgSourceBtn", restoreFocus);
}

function toggleDlgSourcePopover() {
  toggleSourcePopover(
    "#dlgSourcePopover",
    "#dlgSourceBtn",
    closeDlgSourcePopover,
    () => (state.activeModal ? (state.activeModal.item || state.activeModal.station || null) : null)
  );
}

let catalogSyncModulePromise = null;

function loadCatalogSyncModule() {
  if (!catalogSyncModulePromise) {
    catalogSyncModulePromise = import("./catalog-sync.js").catch(err => {
      catalogSyncModulePromise = null;
      throw err;
    });
  }
  return catalogSyncModulePromise;
}

function isDetailChunkStale(bucket) {
  return Number.isInteger(bucket) &&
    typeof coreHooks.isManifestFileStale === "function" &&
    Boolean(coreHooks.isManifestFileStale(`details/chunk_${bucket}.json`));
}

function findInMemoryItemCitations(itemId, candidateItem = null) {
  const idStr = itemId != null ? String(itemId) : "";
  const numId = Number(itemId);
  if (idStr && state.citationsById && typeof state.citationsById === "object" && Object.hasOwn(state.citationsById, idStr)) {
    const rec = state.citationsById[idStr];
    if (rec && Array.isArray(rec.citations)) {
      return {
        verification_status: rec.verification_status || "verified",
        citations: rec.citations
      };
    }
  }
  const candidates = [];
  if (candidateItem && typeof candidateItem === "object") candidates.push(candidateItem);
  if (Number.isFinite(numId)) {
    const cachedDetail = itemDetailCache.get(numId);
    if (cachedDetail) candidates.push(cachedDetail);
  }
  if (idStr && itemDetailCache.has(idStr)) {
    candidates.push(itemDetailCache.get(idStr));
  }
  if (state.activeReader?.item && String(state.activeReader.item.id) === idStr) {
    candidates.push(state.activeReader.item);
  }
  if (state.activeModal?.item && String(state.activeModal.item.id) === idStr) {
    candidates.push(state.activeModal.item);
  }
  if (Number.isInteger(numId) && state.dataById instanceof Map) {
    const byIdItem = state.dataById.get(numId);
    if (byIdItem) candidates.push(byIdItem);
  }
  for (const rec of candidates) {
    if (rec && typeof rec === "object" && Array.isArray(rec.citations)) {
      return {
        verification_status: rec.verification_status || "verified",
        citations: rec.citations
      };
    }
  }
  return null;
}

function populateSourcePopover(pop, entry) {
  pop.innerHTML = renderActSourcePopoverHtml(entry);
  const entryId = entry && entry.id != null ? entry.id : null;
  const entryBucket = entryId != null ? getCitationChunkBucket(entryId) : null;
  const hasInMemory = entryId != null &&
    (entryBucket === null || !isDetailChunkStale(entryBucket)) &&
    Boolean(findInMemoryItemCitations(entryId, entry));
  const needsCitations = !state.sourcesById || state.sourcesById.size === 0 ||
    (entryBucket !== null && !citationChunkCache.has(entryBucket) && !hasInMemory);
  if (needsCitations) {
    ensureCitationsLoaded().catch(() => null);
  }
}

const citationChunkCache = new Map();
const citationChunkInflight = new Map();
let sourcesCatalogPromise = null;

function getCitationChunkBucket(itemId) {
  const num = Number(itemId);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.floor(num / DETAIL_CHUNK_STEP);
}

function resolveActiveProvenanceItemId(options = null) {
  if (options && typeof options === "object" && options.itemId !== undefined && options.itemId !== null) {
    return options.itemId;
  }
  if (typeof options === "number" || typeof options === "string") {
    return options;
  }
  if (state.activeReader && state.activeReader.item && state.activeReader.item.id != null) {
    return state.activeReader.item.id;
  }
  if (state.activeModal && state.activeModal.item && state.activeModal.item.id != null) {
    return state.activeModal.item.id;
  }
  return null;
}

function isCitationBucketCached(bucket) {
  return Number.isInteger(bucket) && citationChunkCache.has(bucket);
}

function invalidateCitationChunks() {
  citationChunkCache.clear();
  citationChunkInflight.clear();
  state.citationsLoaded = false;
  state.citationsById = null;
}

function buildCitationsLoadResult({ complete, sourcesLoaded, failedBuckets, aborted }) {
  return {
    sourcesCatalog: state.sourcesCatalog,
    sourcesById: state.sourcesById,
    citationsById: state.citationsById,
    complete,
    sourcesLoaded,
    failedBuckets,
    aborted
  };
}

function fetchProvJson(url, { forceRefresh = false, signal = null } = {}) {
  const fetchOpts = {};
  if (forceRefresh) fetchOpts.cache = "reload";
  if (signal) fetchOpts.signal = signal;
  return Object.keys(fetchOpts).length > 0 ? fetch(url, fetchOpts) : fetch(url);
}

async function loadSourcesCatalog(options = {}) {
  try {
    const res = await fetchProvJson("./data/sources_catalog.json", {
      forceRefresh: Boolean(options && options.forceRefresh),
      signal: options && options.signal
    });
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    if (isAbortErr(err, options?.signal)) {
      throw err;
    }
  }
  return null;
}

async function ensureSourcesCatalogLoaded(options = {}) {
  const sourcesStale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale("sources_catalog.json");
  if (Array.isArray(state.sourcesCatalog) && state.sourcesCatalog.length > 0 && state.sourcesById && state.sourcesById.size > 0 && !sourcesStale) {
    return state.sourcesCatalog;
  }
  const signal = options && options.signal;
  if (sourcesCatalogPromise && !signal) return sourcesCatalogPromise;
  const req = loadSourcesCatalog({ forceRefresh: sourcesStale, signal })
    .then(parsed => {
      if (Array.isArray(parsed) && parsed.length > 0) {
        state.sourcesCatalog = parsed;
        state.sourcesById = indexSourcesCatalog(parsed);
        if (typeof coreHooks.recordManifestFileHash === "function") {
          coreHooks.recordManifestFileHash("sources_catalog.json");
        }
      }
      return state.sourcesCatalog;
    })
    .finally(() => {
      if (sourcesCatalogPromise === req) sourcesCatalogPromise = null;
    });
  if (!signal) sourcesCatalogPromise = req;
  return req;
}

function storeParsedCitationChunk(bucket, parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const extracted = {};
  for (const [idStr, rec] of Object.entries(parsed)) {
    if (!rec || typeof rec !== "object") continue;
    extracted[idStr] = {
      verification_status: rec.verification_status || "verified",
      citations: Array.isArray(rec.citations) ? rec.citations : []
    };
  }
  citationChunkCache.set(bucket, extracted);
  if (!state.citationsById || typeof state.citationsById !== "object") {
    state.citationsById = {};
  }
  Object.assign(state.citationsById, extracted);
  return extracted;
}

async function loadCitationChunk(bucket, options = {}) {
  if (!Number.isInteger(bucket) || bucket < 0) return null;
  const { fetchCachedDetailChunk } = await loadCatalogSyncModule();
  return fetchCachedDetailChunk(bucket, {
    cache: citationChunkCache,
    inflight: citationChunkInflight,
    forceRefresh: Boolean(options && options.forceRefresh),
    cacheOnly: Boolean(options && options.cacheOnly),
    skipCacheMatch: Boolean(options && options.skipCacheMatch),
    signal: options && options.signal,
    dedupeWithSignal: false,
    throwOnError: false,
    parseChunk: parsed => storeParsedCitationChunk(bucket, parsed)
  });
}

function refreshProvenanceBoxAndPopover(rootSel, bodySel, popSel, boxItem, popItem) {
  if (boxItem) {
    const rootEl = $(rootSel);
    const bodyEl = $(bodySel);
    if (rootEl && !rootEl.hidden && bodyEl && typeof bodyEl.querySelector === "function") {
      const provEl = bodyEl.querySelector(".prov-box");
      if (provEl) provEl.outerHTML = renderProvenanceHtml(boxItem);
    }
  }
  const popEl = popSel ? $(popSel) : null;
  if (popEl && !popEl.hidden && popItem) {
    popEl.innerHTML = renderActSourcePopoverHtml(popItem);
  }
}

function refreshActiveProvenanceSection() {
  if (state.activeReader && state.activeReader.item) {
    refreshProvenanceBoxAndPopover("#readerView", "#readerBody", null, state.activeReader.item, null);
  }
  if (state.activeModal && (state.activeModal.item || state.activeModal.station)) {
    const modalEntry = state.activeModal.item || state.activeModal.station;
    refreshProvenanceBoxAndPopover("#modalRoot", "#dlgBody", "#dlgSourcePopover", state.activeModal.item || null, modalEntry);
  }
  if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
    document.querySelectorAll(".verify-badge[data-verify-item-id]").forEach(el => {
      const numId = Number(el.getAttribute("data-verify-item-id"));
      const item = Number.isInteger(numId)
        ? (state.dataById instanceof Map ? state.dataById.get(numId) : state.data.find(x => x && Number(x.id) === numId))
        : null;
      if (!item) return;
      const nextHtml = renderVerificationBadgeHtml(resolveItemCitations(item), { variant: "compact", itemId: item.id });
      if (nextHtml) {
        el.outerHTML = nextHtml;
      } else {
        el.remove();
      }
    });
  }
}

async function ensureCitationsLoaded(options = {}) {
  const loadAll = Boolean(options && typeof options === "object" && options.all === true);
  const cacheOnly = Boolean(options && typeof options === "object" && options.cacheOnly === true);
  const skipCacheMatch = Boolean(options && typeof options === "object" && options.skipCacheMatch === true);
  const shouldRefresh = !(options && typeof options === "object" && options.refresh === false);
  const signal = options && typeof options === "object" ? options.signal : undefined;
  if (loadAll) {
    const explicitBuckets = Boolean(options && Array.isArray(options.buckets));
    let rawBuckets;
    if (explicitBuckets) {
      rawBuckets = options.buckets;
    } else {
      rawBuckets = getKnownDetailBuckets();
      if (rawBuckets.length === 0 && !state.dataLoaded && !state.catalogManifest) {
        const manifest = await loadCatalogManifest().catch(() => null);
        if (manifest) state.catalogManifest = manifest;
        rawBuckets = getKnownDetailBuckets();
      }
    }
    const buckets = Array.from(new Set(rawBuckets.filter(b => Number.isInteger(b) && b >= 0)));
    const failedBuckets = [];
    let aborted = Boolean(signal && signal.aborted);
    const sourcesPromise = aborted
      ? Promise.resolve(null)
      : ensureSourcesCatalogLoaded({ signal }).catch(err => {
        if (isAbortErr(err, signal)) aborted = true;
        return null;
      });
    let poolRes = { aborted };
    if (buckets.length > 0 && !aborted) {
      const { runAbortablePool, OFFLINE_CHUNK_CONCURRENCY } = await loadCatalogSyncModule();
      [, poolRes] = await Promise.all([
        sourcesPromise,
        runAbortablePool(buckets, async b => {
          try {
            const parsed = await loadCitationChunk(b, { signal, cacheOnly, skipCacheMatch });
            if (!parsed) failedBuckets.push(b);
          } catch (err) {
            if (isAbortErr(err, signal)) throw err;
            failedBuckets.push(b);
          }
        }, { concurrency: OFFLINE_CHUNK_CONCURRENCY, signal, isAborted: () => aborted })
      ]);
    } else {
      await sourcesPromise;
    }
    if (poolRes.aborted) aborted = true;
    const sourcesLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0);
    const resolvedAllBuckets = explicitBuckets || buckets.length > 0;
    const complete = !aborted && sourcesLoaded && resolvedAllBuckets && failedBuckets.length === 0;
    if (!cacheOnly) {
      state.citationsLoaded = complete;
      if (shouldRefresh && sourcesLoaded && (state.citationsById || complete)) {
        refreshActiveProvenanceSection();
      }
    }
    return buildCitationsLoadResult({ complete, sourcesLoaded, failedBuckets, aborted });
  }

  const targetItemId = resolveActiveProvenanceItemId(options);
  const bucket = targetItemId != null ? getCitationChunkBucket(targetItemId) : null;
  const inMemoryCitations = targetItemId != null && (bucket === null || !isDetailChunkStale(bucket))
    ? findInMemoryItemCitations(targetItemId)
    : null;
  if (inMemoryCitations && targetItemId != null) {
    if (!state.citationsById || typeof state.citationsById !== "object") {
      state.citationsById = {};
    }
    const idStr = String(targetItemId);
    if (!Object.hasOwn(state.citationsById, idStr)) {
      state.citationsById[idStr] = {
        verification_status: inMemoryCitations.verification_status,
        citations: inMemoryCitations.citations
      };
    }
  }
  const needBucketFetch = bucket !== null && !inMemoryCitations;
  let aborted = false;
  let chunk = null;
  try {
    const tasks = [ensureSourcesCatalogLoaded({ signal })];
    if (needBucketFetch) {
      tasks.push(loadCitationChunk(bucket, { signal }));
    }
    const [, loadedChunk] = await Promise.all(tasks);
    chunk = loadedChunk || null;
  } catch (err) {
    if (isAbortErr(err, signal)) aborted = true;
  }
  const sourcesLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0);
  const failedBuckets = needBucketFetch && !chunk && !aborted ? [bucket] : [];
  const complete = !aborted && sourcesLoaded && failedBuckets.length === 0;
  if (shouldRefresh && sourcesLoaded && (inMemoryCitations || chunk || state.citationsById)) {
    refreshActiveProvenanceSection();
  }
  return buildCitationsLoadResult({ complete, sourcesLoaded, failedBuckets, aborted });
}

function announceCompletionToggle(title, done) {
  const msg = done ? `تم إتمام «${title}»` : `تم إلغاء إتمام «${title}»`;
  toast(msg);
}

function buildAccordionHtml(steps, progress = { done: false, steps: [] }, opts = {}) {
  const all = getAccordionItems(steps, opts);
  if (!all.length) return "";
  const doneSet = new Set(progress.steps || []);
  const launchHtml = opts.stationId ? buildTasbihLaunchButtonsHtml(opts.stationId) : "";
  const isPreview = Boolean(opts.previewMode);
  const openFirst = opts.defaultOpenFirst !== undefined ? Boolean(opts.defaultOpenFirst) : !opts.collapseByDefault;
  return `<div class="acc-list seg-list">` + all.map((a, i) => {
    const checked = !isPreview && (progress.done || doneSet.has(i));
    const isLastWithTasbih = Boolean(launchHtml && i === all.length - 1);
    const expanded = (openFirst && i === 0) || isLastWithTasbih;
    const disabledAttrs = isPreview ? ` disabled aria-disabled="true"` : "";
    return `
    <div class="acc-item${expanded ? " open" : ""}${checked ? " step-done" : ""}" data-step-index="${i}">
      <div class="acc-head">
        <button type="button" class="acc-check sl focus-inset" role="checkbox" aria-checked="${checked}" aria-label="تحديد الخطوة ${i + 1}: ${a.title}" data-step-index="${i}"${disabledAttrs}>
          <span class="step-box">${checked ? ic("check", "s16") : ""}</span>
        </button>
        <button type="button" class="acc-toggle sl focus-inset" id="accToggle-${i}" aria-expanded="${expanded}" aria-controls="accPanel-${i}">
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
    const resolvedStatus = statusOrResolved.verification_status
      || (Array.isArray(statusOrResolved.citations) ? "verified" : undefined);
    tier = VALID_VERIFY_TIERS.has(statusOrResolved.verification_tier)
      ? statusOrResolved.verification_tier
      : getVerificationTier(resolvedStatus, statusOrResolved.citations, Boolean(statusOrResolved.is_structural_note));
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
      <button type="button" class="wudu-opt-btn sl focus-inset" aria-expanded="false" aria-controls="${panelId}">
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

Object.assign(coreHooks, {
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncDlgSourceButton
});

Object.assign(lazyHooks, {
  renderProvenanceHtml,
  hasActSourceMetadata,
  closeDlgSourcePopover,
  invalidateCitationChunks,
  isCitationBucketCached
});

export {
  getCitationPendingNoticeText,
  renderProvenanceHtml,
  renderActSourcePopoverHtml,
  closeDlgSourcePopover,
  toggleDlgSourcePopover,
  refreshActiveProvenanceSection,
  ensureCitationsLoaded,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  bindModalChecklistHandlers,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  getVerificationTier,
  syncDlgSourceButton
};
