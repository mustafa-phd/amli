// Lazy ES module: Full-Screen Reader, Typography Controls, Collections Mutators & Reading Progress.
import {
  coreHooks,
  lazyHooks,
  state,
  $,
  $$,
  ic,
  setSvgIcon,
  escapeHtml,
  announceStatus,
  toast,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  RECENT_READS_KEY,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
  READER_LINE_HEIGHTS,
  READER_LINE_HEIGHT_DEFAULT,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  READING_PROGRESS_DEBOUNCE_MS,
  RECENT_READS_MAX_ITEMS,
  FAVORITES_TAG,
  itemDetailCache,
  modalRequestState,
  clampReaderFontSize,
  normalizeReaderLineHeight,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderPrefs,
  normalizeBookmarksList,
  normalizeCollectionsStore,
  syncBookmarksFromCollections,
  saveCollectionsStore,
  getDefaultCollection,
  getItemCollectionIds,
  isItemInAnyCollection,
  pruneReadingProgressMap,
  getSavedReadingProgress,
  recordRecentRead,
  loadReaderPrefs,
  saveBookmarks,
  isBookmarked,
  setModalItemActionsVisible,
  syncModalReaderActions,
  renderQiblaLaunchButtonHtml
} from "./state.a5ddca69.js";

const closeHeaderPopovers = (...a) => coreHooks.closeHeaderPopovers?.(...a);
const getHijriDateKey = (...a) => coreHooks.getHijriDateKey?.(...a);
const getItemProgress = (...a) => coreHooks.getItemProgress?.(...a);
const isStructuralNote = (...a) => coreHooks.isStructuralNote?.(...a);
const renderDayOccasions = (...a) => coreHooks.renderDayOccasions?.(...a);
const renderOtherCategories = (...a) => coreHooks.renderOtherCategories?.(...a);
const renderOtherDeeds = (...a) => coreHooks.renderOtherDeeds?.(...a);
const getItemDesc = (...a) => coreHooks.getItemDesc?.(...a);
const getItemSteps = (...a) => coreHooks.getItemSteps?.(...a);
const shouldIncludeWuduForItem = (...a) => coreHooks.shouldIncludeWuduForItem?.(...a);
const getAccordionItems = (...a) => coreHooks.getAccordionItems?.(...a);
const setBackgroundInert = (...a) => coreHooks.setBackgroundInert?.(...a);
const isAnyOverlayOpen = (...a) => coreHooks.isAnyOverlayOpen?.(...a);
const cancelModalRequest = (...a) => coreHooks.cancelModalRequest?.(...a);
const fetchItemDetail = (...a) => coreHooks.fetchItemDetail?.(...a);
const renderProvenanceHtml = (...a) => coreHooks.renderProvenanceHtml?.(...a);
const renderTimingSummaryHtml = (...a) => coreHooks.renderTimingSummaryHtml?.(...a);
const renderOptionalWuduHtml = (...a) => coreHooks.renderOptionalWuduHtml?.(...a);
const bindOptionalWuduHandlers = (...a) => coreHooks.bindOptionalWuduHandlers?.(...a);
const getLineHeightLabel = (...a) => coreHooks.getLineHeightLabel?.(...a);
const setModalTabsVisible = (...a) => coreHooks.setModalTabsVisible?.(...a);
const ensureCitationsLoaded = (...a) => coreHooks.ensureCitationsLoaded?.(...a);
const buildAccordionHtml = (...a) => coreHooks.buildAccordionHtml?.(...a);
const buildModalProgressBarHtml = (...a) => coreHooks.buildModalProgressBarHtml?.(...a);
const bindModalChecklistHandlers = (...a) => coreHooks.bindModalChecklistHandlers?.(...a);
const bindModalQiblaLauncher = (...a) => coreHooks.bindModalQiblaLauncher?.(...a);
const renderLibraryRecent = (...a) => lazyHooks.renderLibraryRecent?.(...a);
const renderLibraryTab = (...a) => lazyHooks.renderLibraryTab?.(...a);

/* Full-Screen Reader, Typography Prefs, Collections Store & Reading Progress */
let readerTriggerEl = null;
let readerSheetTriggerEl = null;
let readerScrollSaveTimer = null;
let pendingReaderScrollState = null;


function saveReaderPrefsToStorage() {
  try {
    localStorage.setItem(READER_PREFS_KEY, JSON.stringify({
      fontSize: state.readerFontSize,
      lineHeight: state.readerLineHeight,
      sepia: Boolean(state.readerSepia)
    }));
    localStorage.setItem(READER_FONT_SIZE_KEY, String(state.readerFontSize));
  } catch {}
}

function syncTypographyControlsUI() {
  const size = state.readerFontSize || READER_FONT_DEFAULT;
  const lh = state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT;
  const sepia = Boolean(state.readerSepia);

  const decBtn = $("#dlgFontDecBtn");
  const incBtn = $("#dlgFontIncBtn");
  if (decBtn) decBtn.disabled = size <= READER_FONT_MIN;
  if (incBtn) incBtn.disabled = size >= READER_FONT_MAX;

  const tbDec = $("#dlgToolbarFontDec");
  const tbInc = $("#dlgToolbarFontInc");
  const tbVal = $("#dlgToolbarFontVal");
  const tbLhLbl = $("#dlgToolbarLineHeightLabel");
  if (tbDec) tbDec.disabled = size <= READER_FONT_MIN;
  if (tbInc) tbInc.disabled = size >= READER_FONT_MAX;
  if (tbVal) tbVal.textContent = `${size}px`;
  if (tbLhLbl) tbLhLbl.textContent = typeof getLineHeightLabel === "function" ? getLineHeightLabel(lh) : String(lh);

  const rDec = $("#readerFontDecBtn");
  const rInc = $("#readerFontIncBtn");
  const rRange = $("#readerFontRange");
  const rVal = $("#readerFontSizeVal");
  if (rDec) rDec.disabled = size <= READER_FONT_MIN;
  if (rInc) rInc.disabled = size >= READER_FONT_MAX;
  if (rRange) rRange.value = String(size);
  if (rVal) rVal.textContent = `${size}px`;

  const lhVal = $("#readerLineHeightVal");
  if (lhVal) lhVal.textContent = String(lh);
  $$("#readerLineHeightGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Math.abs(Number(btn.dataset.lh) - lh) < 0.01;
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  const sepiaToggle = $("#readerSepiaToggle");
  if (sepiaToggle) sepiaToggle.checked = sepia;
  const rv = $("#readerView");
  if (rv) {
    if (sepia) rv.setAttribute("data-reader-surface", "sepia");
    else rv.removeAttribute("data-reader-surface");
  }
}


function stepReaderFontSize(delta) {
  const next = applyReaderFontSize((state.readerFontSize || READER_FONT_DEFAULT) + delta, true);
  announceStatus(`حجم الخط ${next}`);
  return next;
}

function cycleReaderLineHeight() {
  const cur = normalizeReaderLineHeight(state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT);
  const idx = READER_LINE_HEIGHTS.findIndex(v => Math.abs(v - cur) < 0.01);
  const next = READER_LINE_HEIGHTS[(idx + 1) % READER_LINE_HEIGHTS.length];
  applyReaderLineHeight(next, true);
  const label = typeof getLineHeightLabel === "function" ? getLineHeightLabel(next) : String(next);
  announceStatus(`تباعد الأسطر ${label}`);
  return next;
}


function createCollection(rawName) {
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  const exists = state.collections.some(c => c.name.trim() === name);
  if (exists) return { ok: false, reason: "duplicate" };
  const col = {
    id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    isDefault: false,
    items: []
  };
  state.collections.push(col);
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function renameCollection(colId, rawName) {
  const col = state.collections.find(c => c.id === colId);
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "protected" };
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  const duplicate = state.collections.some(c => c.id !== colId && c.name.trim() === name);
  if (duplicate) return { ok: false, reason: "duplicate" };
  col.name = name;
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function deleteCollection(colId) {
  const idx = state.collections.findIndex(c => c.id === colId);
  if (idx === -1) return { ok: false, reason: "not_found" };
  const col = state.collections[idx];
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "protected" };
  state.collections.splice(idx, 1);
  if (state.activeLibraryCollectionId === colId) {
    state.activeLibraryCollectionId = DEFAULT_COLLECTION_ID;
  }
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, deleted: col };
}

function toggleItemInCollection(colId, itemId) {
  const col = state.collections.find(c => c.id === colId);
  const num = Number(itemId);
  if (!col || !Number.isInteger(num) || num <= 0) return { ok: false, saved: false };
  const idx = col.items.indexOf(num);
  let saved;
  if (idx === -1) {
    col.items.push(num);
    saved = true;
  } else {
    col.items.splice(idx, 1);
    saved = false;
  }
  saveCollectionsStore();
  markCollectionsViewsDirty();
  if (state.activeReader && state.activeReader.item && Number(state.activeReader.item.id) === num) {
    syncReaderSaveButton(state.activeReader.item);
  }
  return { ok: true, saved, collection: col };
}

function markCollectionsViewsDirty() {
  if (state.renderedTabs.other) {
    renderOtherCategories();
    renderOtherDeeds();
  } else {
    state.dirtyTabs.other = true;
  }
  if (state.renderedTabs.calendar) {
    renderDayOccasions();
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.renderedTabs.library) {
    renderLibraryTab();
  } else {
    state.dirtyTabs.library = true;
  }
}

/* Reading Progress (mafatih_reading_progress) & Recent Reads */
function getItemReadingTextLength(item) {
  if (!item || typeof item !== "object") return 0;
  const arabic = typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";
  const after = typeof item.after_ziyarah === "string" ? item.after_ziyarah.trim() : "";
  return arabic.length + after.length;
}

function saveReadingProgressStore() {
  state.readingProgress = pruneReadingProgressMap(state.readingProgress, READING_PROGRESS_MAX_ITEMS);
  try {
    localStorage.setItem(READING_PROGRESS_KEY, JSON.stringify(state.readingProgress));
  } catch {}
}

function recordReadingProgress(itemId, ratio, textLength, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  if (Number(textLength) <= READING_PROGRESS_MIN_CHARS) return false;
  const clamped = Math.max(0, Math.min(1, Number(ratio)));
  if (!Number.isFinite(clamped)) return false;
  if (clamped < 0.02) {
    if (state.readingProgress[String(num)]) {
      delete state.readingProgress[String(num)];
      saveReadingProgressStore();
    }
    return false;
  }
  state.readingProgress[String(num)] = {
    ratio: Math.round(clamped * 1000) / 1000,
    updatedAt: nowMs
  };
  saveReadingProgressStore();
  if (state.renderedTabs.library) renderLibraryRecent();
  else state.dirtyTabs.library = true;
  return true;
}


function syncReaderSaveButton(item) {
  const saveBtn = $("#readerSaveBtn");
  if (!saveBtn || !item) return;
  const saved = isItemInAnyCollection(item.id);
  saveBtn.setAttribute("aria-pressed", String(saved));
  const label = saved ? "محفوظ في المجموعات — تعديل" : "حفظ في المجموعات";
  saveBtn.setAttribute("aria-label", label);
  saveBtn.setAttribute("title", label);
  setSvgIcon($(".ms", saveBtn), saved ? "bookmark-fill" : "bookmark");
}

function toggleBookmark(item) {
  if (!item || item.id == null) return false;
  const res = toggleItemInCollection(DEFAULT_COLLECTION_ID, item.id);
  if (!res.ok) return false;
  syncModalReaderActions(item);
  const msg = res.saved ? `تم حفظ «${item.title}» في المفضلة` : `تمت إزالة «${item.title}» من المفضلة`;
  toast(msg);
  announceStatus(msg);
  return res.saved;
}

function buildSharePayload(item) {
  const title = item && typeof item.title === "string" ? item.title.trim() : "";
  const arabic = item && typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";
  const about = item && typeof item.about === "string" ? item.about.trim() : "";
  const body = arabic || about || getItemDesc(item);
  const text = body ? (title ? `${title}\n\n${body}` : body) : title;
  return { title, text };
}

async function copyTextFallback(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return true;
  }
  if (typeof document !== "undefined" && document.body) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-9999px;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      return true;
    } finally {
      ta.remove();
    }
  }
  return false;
}

async function copyActiveArabicText() {
  const modalRoot = $("#modalRoot");
  const modalOpen = Boolean(modalRoot && !modalRoot.hidden && state.activeModal && state.activeModal.item);
  const item = modalOpen
    ? state.activeModal.item
    : ((state.activeReader && state.activeReader.item) || (state.activeModal && state.activeModal.item));
  const text = item && typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";
  if (!text) return false;
  try {
    const copied = await copyTextFallback(text);
    if (copied) {
      toast("تم نسخ النص إلى الحافظة");
      announceStatus("تم نسخ النص إلى الحافظة");
      return true;
    }
    toast("تعذر نسخ النص — يمكنك تحديده ونسخه يدوياً");
    announceStatus("تعذر نسخ النص");
    return false;
  } catch {
    toast("تعذر نسخ النص — يمكنك تحديده ونسخه يدوياً");
    announceStatus("تعذر نسخ النص");
    return false;
  }
}

async function shareActiveItem() {
  const item = (state.activeReader && state.activeReader.item) || (state.activeModal && state.activeModal.item);
  if (!item) return;
  const { title, text } = buildSharePayload(item);
  if (!text) return;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text });
      toast("تمت المشاركة بنجاح");
      announceStatus("تمت المشاركة بنجاح");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  try {
    const copied = await copyTextFallback(text);
    if (copied) {
      toast("تم نسخ النص إلى الحافظة");
      announceStatus("تم نسخ النص إلى الحافظة");
    } else {
      toast("تعذر نسخ النص");
    }
  } catch {
    toast("تعذر نسخ النص");
  }
}

/* Full-Screen Reader UI Lifecycle */
function closeReaderTypoPopover(restoreFocus = false) {
  const pop = $("#readerTypoPopover");
  const btn = $("#readerTypoBtn");
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus) btn.focus();
  }
}

function toggleReaderTypoPopover() {
  const pop = $("#readerTypoPopover");
  const btn = $("#readerTypoBtn");
  if (!pop || !btn) return;
  const willOpen = pop.hidden;
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
  if (willOpen) {
    syncTypographyControlsUI();
    const range = $("#readerFontRange");
    if (range) range.focus();
  }
}

function openReaderGuideSheet() {
  const sheet = $("#readerGuideSheet");
  if (!sheet) return;
  closeReaderTypoPopover(false);
  closeReaderCollectionSheet(false);
  readerSheetTriggerEl = $("#readerGuideBtn");
  sheet.hidden = false;
  const closeBtn = $("#readerGuideCloseBtn") || $("#readerGuideDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderGuideSheet(restoreFocus = true) {
  const sheet = $("#readerGuideSheet");
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  const target = readerSheetTriggerEl || $("#readerGuideBtn");
  readerSheetTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus();
}

function renderReaderCollectionSheetList() {
  const list = $("#readerCollectionList");
  const item = state.activeReader && state.activeReader.item;
  if (!list || !item) return;
  const itemId = Number(item.id);
  list.innerHTML = "";
  state.collections.forEach(col => {
    const inCol = col.items.includes(itemId);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "col-pick-row sl";
    btn.dataset.colId = col.id;
    btn.setAttribute("aria-pressed", String(inCol));
    btn.innerHTML = `
      <span class="col-pick-main">
        ${ic(inCol ? "check_circle-fill" : "radio_button_unchecked", "s18")}
        <span>${escapeHtml(col.name)}</span>
      </span>
      <span class="col-pick-count">${col.items.length} عمل</span>
    `;
    btn.onclick = () => {
      const res = toggleItemInCollection(col.id, itemId);
      if (res.ok) {
        renderReaderCollectionSheetList();
        const msg = res.saved
          ? `تم الحفظ في «${col.name}»`
          : `تمت الإزالة من «${col.name}»`;
        toast(msg);
        announceStatus(msg);
      }
    };
    list.appendChild(btn);
  });
}

function openReaderCollectionSheet() {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || !state.activeReader || !state.activeReader.item) return;
  closeReaderTypoPopover(false);
  closeReaderGuideSheet(false);
  readerSheetTriggerEl = $("#readerSaveBtn");
  renderReaderCollectionSheetList();
  sheet.hidden = false;
  const closeBtn = $("#readerCollectionCloseBtn") || $("#readerCollectionDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderCollectionSheet(restoreFocus = true) {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  const target = readerSheetTriggerEl || $("#readerSaveBtn");
  readerSheetTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus();
}

function flushPendingReadingProgress() {
  if (readerScrollSaveTimer) {
    clearTimeout(readerScrollSaveTimer);
    readerScrollSaveTimer = null;
  }
  if (pendingReaderScrollState) {
    const { itemId, ratio, textLength } = pendingReaderScrollState;
    pendingReaderScrollState = null;
    recordReadingProgress(itemId, ratio, textLength, Date.now());
  }
}

function hideResumeChip() {
  const chip = $("#readerResumeChip");
  if (chip) chip.hidden = true;
}

function showResumeChipIfEligible(merged) {
  const chip = $("#readerResumeChip");
  const label = $("#readerResumeLabel");
  const btn = $("#readerResumeBtn");
  if (!chip || !label || !btn) return;
  const textLength = getItemReadingTextLength(merged);
  if (textLength <= READING_PROGRESS_MIN_CHARS) {
    chip.hidden = true;
    return;
  }
  const saved = getSavedReadingProgress(merged.id);
  if (!saved) {
    chip.hidden = true;
    return;
  }
  const pct = Math.max(1, Math.min(99, Math.round(saved.ratio * 100)));
  label.textContent = `متابعة القراءة من ${pct}%`;
  btn.onclick = () => {
    const scroller = $("#readerScroll");
    if (scroller) {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTo({ top: Math.round(saved.ratio * maxScroll), behavior: "smooth" });
    }
    chip.hidden = true;
    announceStatus(`تم الانتقال إلى ${pct}% من النص`);
  };
  chip.hidden = false;
}

function renderReaderItemContent(it, detail, dateKey) {
  const merged = detail
    ? { ...it, ...detail, execution_window: it.execution_window || detail.execution_window }
    : it;
  const itemId = "m-" + it.id;
  const desc = getItemDesc(merged);
  const timingHtml = renderTimingSummaryHtml(merged);
  const arabicText = typeof merged.arabic_text === "string" ? merged.arabic_text.trim() : "";
  const afterZiyarahText = typeof merged.after_ziyarah === "string" ? merged.after_ziyarah.trim() : "";
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h4 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h4><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";
  const qiblaBtnHtml = typeof renderQiblaLaunchButtonHtml === "function" ? renderQiblaLaunchButtonHtml() : "";
  const structural = isStructuralNote(merged);

  const textBlock = arabicText
    ? `<div class="arabic-box">${arabicText}</div>`
    : (structural
      ? ""
      : `<div class="pending-text-notice" role="status">${ic("menu_book", "s18")}<span>النص العربي الكامل لهذا العمل قيد التحقيق والإضافة من المصادر المعتمدة، ولم يُدرج بعد.</span></div>`);

  const steps = structural ? [] : getItemSteps(merged);
  const includeWudu = !structural && shouldIncludeWuduForItem(merged);
  const totalSteps = structural ? 0 : getAccordionItems(steps, { includeWudu }).length;
  const progress = structural ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const textLength = getItemReadingTextLength(merged);

  const readerCtx = { dateKey, itemId, title: it.title, item: merged, totalSteps, textLength };
  state.activeReader = readerCtx;

  const copyBtn = $("#readerCopyBtn");
  if (copyBtn) copyBtn.hidden = !arabicText;

  const bodyEl = $("#readerBody");
  if (bodyEl) {
    const prepItems = structural ? [] : getAccordionItems(steps, { includeWudu });
    const prepDisclosureHtml = (!structural && prepItems.length > 0)
      ? `<details class="prep-disclosure" id="readerPrepDisclosure"${arabicText ? "" : " open"}>
          <summary>
            <span class="prep-disclosure-title">${ic(includeWudu ? "water_drop" : "menu_book", "s18")}آداب وكيفية الأداء</span>
            ${ic("expand_more", "s20 prep-disclosure-chev")}
          </summary>
          <div class="prep-disclosure-body">
            ${prepItems.map(p => `<div class="prep-step"><h4 class="prep-step-title">${ic(p.icon || "menu_book", "s16")}${p.title}</h4><div class="prep-step-body">${p.body}</div></div>`).join("")}
            <button type="button" class="btn tonal sl" id="readerOpenChecklistBtn">${ic("task_alt", "s18")}فتح قائمة المتابعة التفاعلية</button>
          </div>
        </details>`
      : "";
    bodyEl.innerHTML = arabicText
      ? `
        ${textBlock}
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${afterZiyarahHtml}
        ${qiblaBtnHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
        ${prepDisclosureHtml}
      `
      : `
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${textBlock}
        ${afterZiyarahHtml}
        ${qiblaBtnHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
        ${prepDisclosureHtml}
      `;
    bindModalQiblaLauncher(bodyEl);
    const openChecklistBtn = bodyEl.querySelector("#readerOpenChecklistBtn");
    if (openChecklistBtn) openChecklistBtn.onclick = () => openReaderGuideSheet();
  }

  const guideBtn = $("#readerGuideBtn");
  const guideTitle = $("#readerGuideTitle");
  const guideBody = $("#readerGuideBody");
  const guideIcon = includeWudu ? "water_drop" : "menu_book";
  const guideLabel = includeWudu ? "إرشادات التحضير والوضوء" : "إرشادات التحضير والأداء";
  if (guideBtn) {
    guideBtn.hidden = structural;
    guideBtn.setAttribute("aria-label", guideLabel);
    guideBtn.setAttribute("title", includeWudu ? "التحضير والوضوء" : "التحضير والأداء");
    setSvgIcon($(".ms", guideBtn), guideIcon);
  }
  if (guideTitle) {
    guideTitle.innerHTML = `${ic(guideIcon, "s18")}${guideLabel}`;
  }
  if (guideBody) {
    if (structural) {
      guideBody.innerHTML = "";
    } else {
      const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("readerOptWuduPanel");
      guideBody.innerHTML = `
        ${buildModalProgressBarHtml(progress, totalSteps)}
        ${buildAccordionHtml(steps, progress, { includeWudu, defaultOpenFirst: !arabicText })}
        ${optionalWuduHtml}
      `;
      bindModalChecklistHandlers(guideBody, readerCtx);
      bindOptionalWuduHandlers(guideBody);
    }
  }

  syncReaderSaveButton(merged);
  syncTypographyControlsUI();

  const scroller = $("#readerScroll");
  if (scroller) scroller.scrollTop = 0;
  const scrollTopBtn = $("#readerScrollTopBtn");
  if (scrollTopBtn) scrollTopBtn.hidden = true;
  showResumeChipIfEligible(merged);
}

async function openItemReader(it, { dateObj = state.hijri, triggerEl = null } = {}) {
  const token = cancelModalRequest();
  closeHeaderPopovers();
  closeReaderTypoPopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  flushPendingReadingProgress();

  const rv = $("#readerView");
  if (!rv) return;
  const wasHidden = rv.hidden;
  if (wasHidden) {
    readerTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }

  const dateKey = getHijriDateKey(dateObj || state.hijri);
  $("#readerTitle").textContent = it.title;
  state.activeReader = { dateKey, itemId: "m-" + it.id, title: it.title, item: it, totalSteps: 0, textLength: getItemReadingTextLength(it) };
  syncReaderSaveButton(it);
  syncTypographyControlsUI();
  hideResumeChip();
  recordRecentRead(it.id);

  setBackgroundInert(true);
  rv.inert = false;
  rv.hidden = false;

  if (wasHidden) {
    state.readerHistoryPushed = false;
    try {
      if (typeof history !== "undefined" && typeof history.pushState === "function") {
        if (!(history.state && history.state.mafatihReader)) {
          history.pushState({ mafatihReader: true, itemId: it.id }, "");
          state.readerHistoryPushed = true;
        }
      }
    } catch {
      state.readerHistoryPushed = false;
    }
  }

  const backBtn = $("#readerBackBtn") || rv;
  if (backBtn) backBtn.focus();

  if (typeof ensureCitationsLoaded === "function") {
    ensureCitationsLoaded();
  }

  if ("guide" in it || "arabic_text" in it) {
    renderReaderItemContent(it, null, dateKey);
    return;
  }

  const cached = itemDetailCache.get(it.id);
  if (cached) {
    renderReaderItemContent(it, cached, dateKey);
    return;
  }

  const desc = getItemDesc(it);
  const timingHtml = renderTimingSummaryHtml(it);
  $("#readerBody").innerHTML = `
    ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
    ${timingHtml}
    <div class="dlg-state" role="status" aria-live="polite">
      ${ic("hourglass_top", "s20")}
      <p class="dlg-state-text">جارٍ تحميل تفاصيل العمل...</p>
    </div>
  `;

  const controller = new AbortController();
  modalRequestState.abortController = controller;

  try {
    const detail = await fetchItemDetail(it.id, controller.signal);
    itemDetailCache.set(it.id, detail);
    if (token !== modalRequestState.token || rv.hidden) return;
    renderReaderItemContent(it, detail, dateKey);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (token !== modalRequestState.token || rv.hidden) return;
    $("#readerBody").innerHTML = `
      ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
      ${timingHtml}
      <div class="dlg-state" role="alert">
        ${ic("cloud_off", "s20")}
        <p class="dlg-state-text">تعذر تحميل تفاصيل هذا العمل. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.</p>
        <p class="dlg-state-hint">تلميح: عند عودة الاتصال، يمكنك تحميل حزمة القراءة دون إنترنت من تبويب «مكتبتي» لقراءة جميع الأعمال في أي وقت.</p>
        <button type="button" class="btn tonal sl" id="readerRetryBtn">${ic("refresh", "s18")}إعادة المحاولة</button>
      </div>
    `;
    const retryBtn = $("#readerRetryBtn");
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj, triggerEl: readerTriggerEl });
  } finally {
    if (modalRequestState.abortController === controller) modalRequestState.abortController = null;
  }
}

function closeReader({ fromPopstate = false } = {}) {
  flushPendingReadingProgress();
  cancelModalRequest();
  closeReaderTypoPopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  hideResumeChip();
  const scrollTopBtn = $("#readerScrollTopBtn");
  if (scrollTopBtn) scrollTopBtn.hidden = true;

  const rv = $("#readerView");
  if (!rv || rv.hidden) return;
  rv.hidden = true;
  rv.inert = false;
  state.activeReader = null;

  const shouldPopHistory = !fromPopstate && state.readerHistoryPushed;
  state.readerHistoryPushed = false;
  if (shouldPopHistory) {
    try {
      if (typeof history !== "undefined" && typeof history.back === "function") {
        history.back();
      }
    } catch {}
  }

  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = readerTriggerEl;
  readerTriggerEl = null;
  if (target && target.isConnected) target.focus();
}


let readerUIInitialized = false;
function initReaderUI() {
  if (readerUIInitialized || typeof document === "undefined") return;
  readerUIInitialized = true;
  window.addEventListener("popstate", () => {
    const rv = $("#readerView");
    if (rv && !rv.hidden) {
      closeReader({ fromPopstate: true });
    }
  });
  
  if ($("#readerScroll")) {
    $("#readerScroll").addEventListener("scroll", () => {
      const scroller = $("#readerScroll");
      const scrollTopBtn = $("#readerScrollTopBtn");
      if (scrollTopBtn) scrollTopBtn.hidden = scroller.scrollTop <= 300;
      const ctx = state.activeReader;
      if (!ctx || !ctx.item || ctx.textLength <= READING_PROGRESS_MIN_CHARS) return;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll <= 20) return;
      const ratio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
      pendingReaderScrollState = {
        itemId: ctx.item.id,
        ratio,
        textLength: ctx.textLength
      };
      if (readerScrollSaveTimer) clearTimeout(readerScrollSaveTimer);
      readerScrollSaveTimer = setTimeout(() => {
        flushPendingReadingProgress();
      }, READING_PROGRESS_DEBOUNCE_MS);
    }, { passive: true });
  }
  if ($("#readerScrollTopBtn")) {
    $("#readerScrollTopBtn").onclick = () => {
      const scroller = $("#readerScroll");
      if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
      announceStatus("العودة إلى أعلى النص");
    };
  }
  
  if ($("#readerBackBtn")) $("#readerBackBtn").onclick = () => closeReader({ fromPopstate: false });
  if ($("#readerSaveBtn")) $("#readerSaveBtn").onclick = () => openReaderCollectionSheet();
  if ($("#readerCopyBtn")) $("#readerCopyBtn").onclick = () => copyActiveArabicText();
  if ($("#readerShareBtn")) $("#readerShareBtn").onclick = () => shareActiveItem();
  if ($("#readerGuideBtn")) $("#readerGuideBtn").onclick = () => openReaderGuideSheet();
  if ($("#readerTypoBtn")) $("#readerTypoBtn").onclick = () => toggleReaderTypoPopover();
  if ($("#readerResumeDismissBtn")) $("#readerResumeDismissBtn").onclick = () => hideResumeChip();
  
  if ($("#readerFontDecBtn")) $("#readerFontDecBtn").onclick = () => stepReaderFontSize(-READER_FONT_STEP);
  if ($("#readerFontIncBtn")) $("#readerFontIncBtn").onclick = () => stepReaderFontSize(READER_FONT_STEP);
  if ($("#readerFontRange")) {
    $("#readerFontRange").oninput = e => {
      applyReaderFontSize(Number(e.target.value), true);
    };
  }
  $$("#readerLineHeightGroup .typo-seg-btn").forEach(btn => {
    btn.onclick = () => {
      const lh = applyReaderLineHeight(Number(btn.dataset.lh), true);
      announceStatus(`تباعد الأسطر ${lh}`);
    };
  });
  if ($("#readerSepiaToggle")) {
    $("#readerSepiaToggle").onchange = e => {
      const on = applyReaderSepia(e.target.checked, true);
      announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
    };
  }
  
  if ($("#readerGuideCloseBtn")) $("#readerGuideCloseBtn").onclick = () => closeReaderGuideSheet(true);
  if ($("#readerGuideScrim")) $("#readerGuideScrim").onclick = () => closeReaderGuideSheet(true);
  if ($("#readerCollectionCloseBtn")) $("#readerCollectionCloseBtn").onclick = () => closeReaderCollectionSheet(true);
  if ($("#readerCollectionScrim")) $("#readerCollectionScrim").onclick = () => closeReaderCollectionSheet(true);
  
  if ($("#readerNewColForm")) {
    $("#readerNewColForm").onsubmit = e => {
      e.preventDefault();
      const input = $("#readerNewColInput");
      const name = input ? input.value : "";
      const res = createCollection(name);
      if (!res.ok) {
        toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة");
        return;
      }
      if (input) input.value = "";
      const activeItem = state.activeReader && state.activeReader.item;
      if (activeItem) {
        toggleItemInCollection(res.collection.id, activeItem.id);
      }
      renderReaderCollectionSheetList();
      toast(`تم إنشاء «${res.collection.name}» وحفظ العمل فيها`);
      announceStatus(`تم إنشاء مجموعة ${res.collection.name}`);
    };
  }
  
  if ($("#readerView")) {
    $("#readerView").addEventListener("click", e => {
      const pop = $("#readerTypoPopover");
      const btn = $("#readerTypoBtn");
      if (pop && !pop.hidden && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
        closeReaderTypoPopover(false);
      }
    });
  }
  
  if ($("#dlgFontDecBtn")) {
    $("#dlgFontDecBtn").onclick = () => stepReaderFontSize(-READER_FONT_STEP);
  }
  if ($("#dlgFontIncBtn")) {
    $("#dlgFontIncBtn").onclick = () => stepReaderFontSize(READER_FONT_STEP);
  }
  if ($("#dlgBookmarkBtn")) {
    $("#dlgBookmarkBtn").onclick = () => {
      if (state.activeModal && state.activeModal.item) {
        toggleBookmark(state.activeModal.item);
      }
    };
  }
  if ($("#dlgCopyBtn")) {
    $("#dlgCopyBtn").onclick = () => copyActiveArabicText();
  }
  if ($("#dlgShareBtn")) {
    $("#dlgShareBtn").onclick = () => shareActiveItem();
  }
  
}

lazyHooks.saveReaderPrefsToStorage = saveReaderPrefsToStorage;
lazyHooks.syncTypographyControlsUI = syncTypographyControlsUI;
lazyHooks.syncReaderSaveButton = syncReaderSaveButton;
lazyHooks.closeReader = closeReader;
lazyHooks.closeReaderTypoPopover = closeReaderTypoPopover;
lazyHooks.closeReaderGuideSheet = closeReaderGuideSheet;
lazyHooks.closeReaderCollectionSheet = closeReaderCollectionSheet;
lazyHooks.createCollection = createCollection;
lazyHooks.renameCollection = renameCollection;
lazyHooks.deleteCollection = deleteCollection;
lazyHooks.toggleItemInCollection = toggleItemInCollection;
lazyHooks.toggleBookmark = toggleBookmark;
lazyHooks.stepReaderFontSize = stepReaderFontSize;
lazyHooks.cycleReaderLineHeight = cycleReaderLineHeight;
lazyHooks.copyActiveArabicText = copyActiveArabicText;
lazyHooks.shareActiveItem = shareActiveItem;

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
  initReaderUI();
}

export {
  readerTriggerEl,
  readerSheetTriggerEl,
  readerScrollSaveTimer,
  pendingReaderScrollState,
  saveReaderPrefsToStorage,
  syncTypographyControlsUI,
  applyReaderPrefs,
  stepReaderFontSize,
  cycleReaderLineHeight,
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  markCollectionsViewsDirty,
  getItemReadingTextLength,
  pruneReadingProgressMap,
  saveReadingProgressStore,
  recordReadingProgress,
  syncReaderSaveButton,
  toggleBookmark,
  buildSharePayload,
  copyTextFallback,
  copyActiveArabicText,
  shareActiveItem,
  closeReaderTypoPopover,
  toggleReaderTypoPopover,
  openReaderGuideSheet,
  closeReaderGuideSheet,
  renderReaderCollectionSheetList,
  openReaderCollectionSheet,
  closeReaderCollectionSheet,
  flushPendingReadingProgress,
  hideResumeChip,
  showResumeChipIfEligible,
  renderReaderItemContent,
  openItemReader,
  closeReader,
  initReaderUI,
  clampReaderFontSize,
  normalizeReaderLineHeight,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  normalizeBookmarksList,
  normalizeCollectionsStore,
  syncBookmarksFromCollections,
  saveCollectionsStore,
  getDefaultCollection,
  getItemCollectionIds,
  isItemInAnyCollection,
  getSavedReadingProgress,
  recordRecentRead,
  loadReaderPrefs,
  saveBookmarks,
  isBookmarked,
  setModalItemActionsVisible,
  syncModalReaderActions
};
