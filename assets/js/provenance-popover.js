// Lazy ES module: provenance-popover
// Provenance, citations, and source popover builders (extracted from core-app.js)

import {
  $,
  state,
  ic,
  coreHooks,
  lazyHooks,
  isAbortErr,
  runAbortablePool,
  getCitationChunkManifestKey,
  normalizeUiDigits,
  indexSourcesCatalog,
  hasDetailCachesApi,
  isSwControlledPage,
  getDetailCacheHandle
} from "./state.js";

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
  if (typeof coreHooks.getCitationSourceTier === "function") {
    return coreHooks.getCitationSourceTier(citation, sourcesMap);
  }
  return "primary";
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

  const status = (entry && typeof entry.verification_status === "string" && entry.verification_status)
    || (resolvedItem && typeof resolvedItem.verification_status === "string" && resolvedItem.verification_status)
    || "pending_review";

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
      verification_tier: coreHooks.getVerificationTier(status, resolved, isStructuralIntro, sourcesMap),
      citations: resolved,
      fromCatalog: true
    };
  }

  const fallbackCitations = resolvedItem && Array.isArray(resolvedItem.citations)
    ? resolvedItem.citations.map(c => normalizeResolvedCitation(c, null, sourcesMap))
    : [];

  const precomputedTier = resolvedItem && typeof resolvedItem.verification_tier === "string" && resolvedItem.verification_tier
    ? resolvedItem.verification_tier
    : "";
  const usePrecomputedTier = Boolean(precomputedTier && fallbackCitations.length === 0);

  return {
    verification_status: status,
    verification_tier: usePrecomputedTier
      ? precomputedTier
      : coreHooks.getVerificationTier(status, fallbackCitations, isStructuralIntro, sourcesMap),
    citations: fallbackCitations,
    fromCatalog: false
  };
}

function renderProvenanceHtml(item, options = {}) {
  const escapeHtml = coreHooks.escapeHtml;
  const resolved = resolveItemCitations(item, options);
  const status = resolved.verification_status || "pending_review";
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const isStructuralIntro = item && item.entry_kind === "structural_note";
  const primarySourceNote = typeof item.primary_source_note === "string"
    ? normalizeUiDigits(item.primary_source_note.trim())
    : "";
  const pathParts = collectMafatihPathParts(item);

  const tier = resolved.verification_tier || coreHooks.getVerificationTier(status, citations, isStructuralIntro);
  const badgeHtml = coreHooks.renderVerificationBadgeHtml(resolved, { variant: "full", showPending: true });
  const pendingNoticeText = citations.length > 0 ? getCitationPendingNoticeText(citations, tier) : "";
  const pendingNoticeHtml = pendingNoticeText
    ? `<p class="prov-pending-notice" role="note">${ic("info", "s14")}<span>${escapeHtml(pendingNoticeText)}</span></p>`
    : "";

  const tierNoticeText = getTierContextNoticeText(tier);
  const tierContextNoticeHtml = tierNoticeText ? `<p class="prov-notice">${tierNoticeText}</p>` : "";

  const primaryNoteHtml = primarySourceNote
    ? `<p class="prov-source-note"><span class="prov-source-note-label">ملاحظة المصدر الأولي:</span>${escapeHtml(primarySourceNote)}</p>`
    : "";

  let bodyHtml = "";
  if (citations.length > 0) {
    bodyHtml = `<ul class="prov-list">${citations.map(c => {
      const f = extractCitationDisplayFields(c);
      const vpLabel = Number.isInteger(c.volume) ? "الجزء والصفحة:" : "الصفحة:";
      return `
      <li class="prov-item">
        <div class="prov-book"><span>${escapeHtml(f.bookTitle)}</span>${f.tierPillHtml}</div>
        <dl class="prov-meta">
          <div class="prov-row"><dt>المؤلف:</dt><dd>${escapeHtml(f.authorText)}</dd></div>
          ${f.editionText ? `<div class="prov-row"><dt>الطبعة:</dt><dd>${escapeHtml(f.editionText)}</dd></div>` : ""}
          ${f.narratorText ? `<div class="prov-row"><dt>الراوي:</dt><dd>${escapeHtml(f.narratorText)}</dd></div>` : ""}
          ${f.sectionText ? `<div class="prov-row"><dt>الباب / الفصل:</dt><dd>${escapeHtml(f.sectionText)}</dd></div>` : ""}
          ${f.vpNum ? `<div class="prov-row"><dt>${vpLabel}</dt><dd>${escapeHtml(f.vpNum)}</dd></div>` : ""}
          ${!f.hasStructuredLoc && f.volumePageText ? `<div class="prov-row"><dt>الموضع:</dt><dd>${escapeHtml(f.volumePageText)}</dd></div>` : ""}
        </dl>
        ${f.noteText ? `<p class="prov-note">${escapeHtml(f.noteText)}</p>` : ""}
      </li>
    `;
    }).join("")}</ul>${tierContextNoticeHtml}${pendingNoticeHtml}${primaryNoteHtml}`;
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
  const bookTitle = normalizeUiDigits(c.book_title || c.primary_book || "");
  const authorText = normalizeUiDigits(c.author || "");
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
  const escapeHtml = coreHooks.escapeHtml;
  const item = entry && typeof entry === "object" ? entry : null;
  const resolved = item
    ? resolveItemCitations(item, options)
    : { verification_status: "pending_review", citations: [] };
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const directSource = item && typeof item.source === "string" ? normalizeUiDigits(item.source.trim()) : "";
  const directRef = item && typeof item.reference === "string" ? normalizeUiDigits(item.reference.trim()) : "";
  const primaryNote = item && typeof item.primary_source_note === "string" ? normalizeUiDigits(item.primary_source_note.trim()) : "";

  const pathParts = collectMafatihPathParts(item);

  const popoverTier = resolved.verification_tier || coreHooks.getVerificationTier(
    resolved.verification_status,
    citations,
    Boolean(item && item.entry_kind === "structural_note")
  );
  const popoverTierNotice = getTierContextNoticeText(popoverTier, resolved.verification_status);
  const tierContextNoticeHtml = popoverTierNotice ? `<p class="source-pop-notice">${popoverTierNotice}</p>` : "";

  const parts = [];
  if (citations.length > 0) {
    parts.push(`<ul class="source-pop-list">${citations.map(c => {
      const f = extractCitationDisplayFields(c);
      const details = [
        f.authorText ? `المؤلف: ${escapeHtml(f.authorText)}` : "",
        f.editionText ? `الطبعة: ${escapeHtml(f.editionText)}` : "",
        f.narratorText ? `الراوي: ${escapeHtml(f.narratorText)}` : "",
        f.sectionText ? `الباب: ${escapeHtml(f.sectionText)}` : "",
        f.vpNum ? `الموضع: ${escapeHtml(f.vpNum)}` : "",
        !f.hasStructuredLoc && f.volumePageText ? `الموضع: ${escapeHtml(f.volumePageText)}` : ""
      ].filter(Boolean).join(" • ");
      return `<li class="source-pop-item"><div class="source-pop-book"><span>${escapeHtml(f.bookTitle)}</span>${f.tierPillHtml}</div>${details ? `<div class="source-pop-meta">${details}</div>` : ""}${f.noteText ? `<div class="source-pop-note">${escapeHtml(f.noteText)}</div>` : ""}</li>`;
    }).join("")}</ul>`);
    if (tierContextNoticeHtml) {
      parts.push(tierContextNoticeHtml);
    }
    const pendingNoticeText = getCitationPendingNoticeText(citations, popoverTier);
    if (pendingNoticeText) {
      parts.push(`<p class="source-pop-pending-notice" role="note">${ic("info", "s14")}<span>${escapeHtml(pendingNoticeText)}</span></p>`);
    }
  } else if (tierContextNoticeHtml) {
    parts.push(tierContextNoticeHtml);
  } else if (item && (popoverTier === "pending_review" || resolved.verification_status !== "verified")) {
    parts.push(`<p class="source-pop-pending-notice" role="note">${ic("info", "s14")}<span>التخريج الحديثي التفصيلي قيد المراجعة والتوثيق.</span></p>`);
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

  const badgeHtml = coreHooks.renderVerificationBadgeHtml(resolved, { variant: "full", showPending: Boolean(item) });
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

function populateSourcePopover(pop, entry) {
  pop.innerHTML = renderActSourcePopoverHtml(entry);
  const entryBucket = entry && entry.id != null ? getCitationChunkBucket(entry.id) : null;
  const needsCitations = !state.sourcesById || state.sourcesById.size === 0 || (entryBucket !== null && !citationChunkCache.has(entryBucket));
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
  return Math.floor(num / 50);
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

async function matchCitationInDetailCache(relUrl) {
  if (!hasDetailCachesApi()) return null;
  try {
    const cache = await getDetailCacheHandle();
    if (!cache) return null;
    const res = await cache.match(relUrl);
    return res && res.ok ? res : null;
  } catch {
    return null;
  }
}

async function putCitationInDetailCache(relUrl, res) {
  if (!res || !res.ok || !hasDetailCachesApi()) return false;
  try {
    const cache = await getDetailCacheHandle();
    if (!cache) return false;
    await cache.put(relUrl, res.clone());
    return true;
  } catch {
    return false;
  }
}

function storeParsedCitationChunk(bucket, chunkKey, parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  citationChunkCache.set(bucket, parsed);
  if (!state.citationsById || typeof state.citationsById !== "object") {
    state.citationsById = {};
  }
  Object.assign(state.citationsById, parsed);
  if (typeof coreHooks.recordManifestFileHash === "function") {
    coreHooks.recordManifestFileHash(chunkKey);
  }
  return parsed;
}

async function loadCitationChunk(bucket, options = {}) {
  if (!Number.isInteger(bucket) || bucket < 0) return null;
  const chunkKey = getCitationChunkManifestKey(bucket);
  const stale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(chunkKey);
  const forceRefresh = Boolean((options && options.forceRefresh) || stale);
  const cacheOnly = Boolean(options && options.cacheOnly);
  const skipCacheMatch = Boolean(options && options.skipCacheMatch);
  const swControlled = isSwControlledPage();
  if (!forceRefresh && !cacheOnly && citationChunkCache.has(bucket)) {
    return citationChunkCache.get(bucket);
  }
  const signal = options && options.signal;
  const existing = !cacheOnly ? citationChunkInflight.get(bucket) : null;
  if (existing && !signal && (!forceRefresh || existing.forceRefresh)) {
    return existing.promise;
  }
  const relUrl = `./data/citations/chunk_${bucket}.json`;
  const promise = (async () => {
    if (!forceRefresh && !swControlled && !skipCacheMatch) {
      const cachedRes = await matchCitationInDetailCache(relUrl);
      if (cachedRes) {
        if (cacheOnly) {
          if (typeof coreHooks.recordManifestFileHash === "function") {
            coreHooks.recordManifestFileHash(chunkKey);
          }
          return true;
        }
        try {
          const parsedCached = await cachedRes.json();
          const stored = storeParsedCitationChunk(bucket, chunkKey, parsedCached);
          if (stored) return stored;
        } catch {}
      }
    }
    try {
      const res = await fetchProvJson(relUrl, { forceRefresh, signal });
      if (!res || !res.ok) {
        if (forceRefresh && !cacheOnly && !swControlled) {
          const fallbackRes = await matchCitationInDetailCache(relUrl);
          if (fallbackRes) {
            try {
              const parsedFallback = await fallbackRes.json();
              const stored = storeParsedCitationChunk(bucket, chunkKey, parsedFallback);
              if (stored) return stored;
            } catch {}
          }
        }
        return null;
      }
      if (swControlled) {
        if (cacheOnly) {
          try {
            if (res.body && typeof res.body.cancel === "function") {
              await res.body.cancel().catch(() => {});
            }
          } catch {}
          if (typeof coreHooks.recordManifestFileHash === "function") {
            coreHooks.recordManifestFileHash(chunkKey);
          }
          return true;
        }
        const parsed = await res.json();
        return storeParsedCitationChunk(bucket, chunkKey, parsed);
      }
      const cachePutPromise = putCitationInDetailCache(relUrl, res);
      if (cacheOnly) {
        const storedInCache = await cachePutPromise;
        if (storedInCache) {
          if (typeof coreHooks.recordManifestFileHash === "function") {
            coreHooks.recordManifestFileHash(chunkKey);
          }
          return true;
        }
      }
      const parsed = await res.json();
      return storeParsedCitationChunk(bucket, chunkKey, parsed);
    } catch (err) {
      if (isAbortErr(err, signal)) {
        throw err;
      }
      if (forceRefresh && !cacheOnly && !swControlled) {
        const fallbackRes = await matchCitationInDetailCache(relUrl);
        if (fallbackRes) {
          try {
            const parsedFallback = await fallbackRes.json();
            const stored = storeParsedCitationChunk(bucket, chunkKey, parsedFallback);
            if (stored) return stored;
          } catch {}
        }
      }
      return null;
    }
  })().finally(() => {
    if (!cacheOnly && citationChunkInflight.get(bucket)?.promise === promise) {
      citationChunkInflight.delete(bucket);
    }
  });
  if (!signal && !cacheOnly) citationChunkInflight.set(bucket, { promise, forceRefresh });
  return promise;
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
      const nextHtml = coreHooks.renderVerificationBadgeHtml(resolveItemCitations(item), { variant: "compact", itemId: item.id });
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
    const rawBuckets = options && Array.isArray(options.buckets)
      ? options.buckets
      : Array.from({ length: 15 }, (_, i) => i);
    const buckets = Array.from(new Set(rawBuckets.filter(b => Number.isInteger(b) && b >= 0)));
    const failedBuckets = [];
    let aborted = Boolean(signal && signal.aborted);
    const sourcesPromise = aborted
      ? Promise.resolve(null)
      : ensureSourcesCatalogLoaded({ signal }).catch(err => {
        if (isAbortErr(err, signal)) aborted = true;
        return null;
      });
    const [, poolRes] = await Promise.all([
      sourcesPromise,
      runAbortablePool(buckets, async b => {
        try {
          const parsed = await loadCitationChunk(b, { signal, cacheOnly, skipCacheMatch });
          if (!parsed) failedBuckets.push(b);
        } catch (err) {
          if (isAbortErr(err, signal)) throw err;
          failedBuckets.push(b);
        }
      }, { concurrency: 3, signal, isAborted: () => aborted })
    ]);
    if (poolRes.aborted) aborted = true;
    const sourcesLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0);
    const complete = !aborted && sourcesLoaded && failedBuckets.length === 0;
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
  let aborted = false;
  let chunk = null;
  try {
    const tasks = [ensureSourcesCatalogLoaded({ signal })];
    if (bucket !== null) {
      tasks.push(loadCitationChunk(bucket, { signal }));
    }
    const [, loadedChunk] = await Promise.all(tasks);
    chunk = loadedChunk || null;
  } catch (err) {
    if (isAbortErr(err, signal)) aborted = true;
  }
  const sourcesLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0);
  const failedBuckets = bucket !== null && !chunk && !aborted ? [bucket] : [];
  const complete = !aborted && sourcesLoaded && failedBuckets.length === 0;
  if (shouldRefresh && sourcesLoaded && (chunk || state.citationsById)) {
    refreshActiveProvenanceSection();
  }
  return buildCitationsLoadResult({ complete, sourcesLoaded, failedBuckets, aborted });
}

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
  ensureCitationsLoaded
};
