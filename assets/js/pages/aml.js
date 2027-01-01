// Page entry module: Standalone Deed Reader (aml.html).
import { isValidHijriDateKey } from "../tz-calc.js";
import { focusElementSafely, syncDisclosureTrigger, openNativeDialog, closeNativeDialog, bindDialogBackdropDismiss, readEntryBorderBoxHeight, escapeHtml } from "../shell-dom.js";
import { $, el, coreHooks, lazyHooks, sharedRefs, DEFAULT_COLLECTION_ID, FAVORITES_TAG, READING_PROGRESS_MIN_CHARS, READING_PROGRESS_DEBOUNCE_MS, state, ic, setSvgIcon, announceStatus, formatArCount, AR_DEED_FORMS, normalizeUiDigits, cancelRaf, clearTimer, createLazyModuleLoader, DETAIL_CHUNK_STEP } from "../state.js";
import { $$, bindHooks, bindClick, setFieldError, hideAndMoveFocus, setHiddenIfChanged, getDeedType, getCollectionErrorMessage, stripArabicTashkeel, copyTextFallback, prefersReducedMotion, preserveFocusAcrossRender, escapeAttrVal, escapeIdSelector, syncChecklistProgressUI, bindChecklistStepHandlers, syncSavedDeedMetaCache, isItemInCollectionsLight as isItemInAnyCollection, hasCustomCollectionsLight as hasCustomCollections, toggleFavoriteCollectionItem, getItemReadingTextLengthLight, getSavedReadingProgressLight as getSavedReadingProgress } from "../ui-helpers.js";
import {
  bootPage,
  ensureDeedSharedCss,
  getRequestedDeedIdFromUrl,
  resolveDeedByIdForUrl,
  itemDetailCache,
  toast,
  closeHeaderPopovers,
  getHijriDateKey,
  getCivilWorshipDayKey,
  syncProgressViews,
  isStructuralNote,
  isReferenceNote,
  resolveCanonicalItem,
  hasArabicText,
  getAccordionItems,
  renderProvenanceHtml,
  openTasbihModal,
  bindModalWarmup,
  loadDeedModalModule
} from "../core-app.js";

const TASBIH_ELIGIBLE_DEED_IDS = new Set([
  3, 4, 5, 6, 7, 8, 20, 23, 26, 27, 28, 30, 31, 34, 35, 96,
  106, 119, 145, 147, 159, 160, 173, 179, 184, 185, 186, 188, 209, 364, 413, 415,
  422, 426, 427, 429, 436, 439, 467, 471, 482, 484, 496, 498, 499, 502, 504, 703
]);
const tasbihStateLoader = createLazyModuleLoader(() => import("../tasbih-state.js"));
const READER_ARABIC_CHUNK_SIZE = 4;
let readerRenderToken = 0;
let pendingReaderArabicChunks = null;

const {
  getItemProgress,
  toggleItemCompleteAll,
  isPendingTextPractice,
  getCanonicalShelf,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  cancelModalRequest,
  fetchItemDetail,
  createCollection,
  toggleItemInCollection,
  normalizeReaderAutoScrollSpeed,
  isWakeLockSupported
} = bindHooks([
  "getItemProgress",
  "toggleItemCompleteAll",
  "isPendingTextPractice",
  "getCanonicalShelf",
  "buildAccordionHtml",
  "buildModalProgressBarHtml",
  "cancelModalRequest",
  "fetchItemDetail",
  "createCollection",
  "toggleItemInCollection",
  "normalizeReaderAutoScrollSpeed",
  "isWakeLockSupported"
]);
const getItemReadingTextLength = it => (
  typeof coreHooks.getItemReadingTextLength === "function"
    ? coreHooks.getItemReadingTextLength(it)
    : getItemReadingTextLengthLight(it)
);
const recordReadingProgress = (itemId, ratio, textLength, now) => (
  typeof coreHooks.recordReadingProgress === "function"
    ? coreHooks.recordReadingProgress(itemId, ratio, textLength, now)
    : coreHooks.loadCollectionsPrefsModule?.()
      .then(m => m?.recordReadingProgress?.(itemId, ratio, textLength, now))
      .catch(() => {})
);

function getNonGenericMain(it) {
  const main = typeof it?.main === "string" ? it.main.trim() : "";
  return main && main !== "عام" ? main : "";
}

function isNonActionable(it) {
  return isStructuralNote(it) || isReferenceNote(it);
}

function getItemDesc(it) {
  if (it && typeof it.about === "string" && it.about.trim()) return it.about.trim();
  const context = getNonGenericMain(it) || getCanonicalShelf(it);
  const itemType = getDeedType(it);
  const parts = [itemType, context].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
  return parts.length ? `${parts.join(" • ")}.` : "";
}

function buildNiyyahText(merged) {
  const safeTitle = escapeHtml(merged.title || "");
  const customNiyyah = merged.guide && typeof merged.guide.niyyah === "string"
    ? merged.guide.niyyah.trim()
    : "";
  if (customNiyyah) {
    return escapeHtml(customNiyyah).replace(/\{title\}/g, safeTitle);
  }
  if (merged.type === "تعقيبات") {
    return `البقاء في مصلاك متجهاً للقبلة بعد التسليم مباشرة بنية تعقيب الصلاة بـ «${safeTitle}».`;
  }
  return `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${safeTitle}» قربةً إلى الله تعالى.`;
}

const FADILA_HEADINGS = {
  "صلوات ركعتية": "فضيلة هذه الصلاة",
  "صلاة": "فضيلة هذه الصلاة",
  "أدعية": "فضيلة هذا الدعاء",
  "زيارات وإذن دخول ووداع": "فضيلة هذه الزيارة",
  "مناجاة": "فضيلة هذه المناجاة",
  "تعقيبات": "فضيلة هذا التعقيب",
  "تسبيحات وتهليلات واستغفار": "فضيلة هذا الذكر",
  "صلوات على المعصومين": "فضيلة هذه الصلوات",
  "أحراز وعوذات": "فضيلة هذا الحرز",
  "أعمال ومناسك": "فضيلة هذا العمل",
  "سور وآيات ومرويات ومقدمات": "فضيلة هذا النص",
  "آداب وأحكام": "فضيلة هذه الآداب",
  "استخارة وتفاؤل": "فضيلة هذه الاستخارة",
  "فضائل وثواب وخواص": "فضيلة هذا العمل"
};

const SALAT_DUA_SHELVES = new Set(["الأدعية المأثورة", "أدعية الحوائج والفرج", "أدعية الآلام والأسقام"]);
const OBLIGATORY_PRAYER_TRIGGER_SET = new Set(["fajr", "dhuhr", "asr", "maghrib", "isha"]);

export function getFadilaHeading(item) {
  const type = typeof item === "string"
    ? item.trim()
    : (typeof item?.type === "string" ? item.type.trim() : "");
  if (type !== "صلاة" || !item || typeof item !== "object") {
    return FADILA_HEADINGS[type] || "فضيلة هذا العمل";
  }
  const shelf = (typeof getCanonicalShelf === "function" ? getCanonicalShelf(item) : "")
    || (typeof item.category === "string" ? item.category.trim() : "");
  if (shelf === "الصلوات اليومية" || shelf === "الصلوات المستحبة") return "فضيلة هذه الصلاة";
  if (SALAT_DUA_SHELVES.has(shelf)) return "فضيلة هذا الدعاء";
  if (shelf === "تعلم") return "فضيلة هذه الآداب";
  const ew = item.execution_window && typeof item.execution_window === "object" ? item.execution_window : null;
  const isPostPrayerTaqibat = shelf === "التعقيبات والأذكار" || (
    ew && ew.trigger_position === "after" &&
    Array.isArray(ew.prayer_triggers) &&
    ew.prayer_triggers.some(p => OBLIGATORY_PRAYER_TRIGGER_SET.has(String(p || "").trim().toLowerCase()))
  ) || (
    Array.isArray(item.tags) && item.tags.includes("التعقيبات")
  ) || (
    typeof item.main === "string" && item.main.includes("التعقيبات")
  ) || (
    typeof item.title === "string" && /بعد\s+(?:كل\s+)?(?:صلاة|الفريضة)/.test(item.title)
  );
  if (isPostPrayerTaqibat) return "فضيلة هذا التعقيب";
  return "فضيلة هذا العمل";
}

const DEFAULT_GUIDE_WAKING = "النهوض بسكينة وطمأنينة، وتنظيف الفم (بالسواك أو المضمضة)، واستحضار الخشوع والتفرغ للعبادة.";
const DEFAULT_GUIDE_CLOSING = "الختام بالصلاة على محمد وآل محمد، ثم سجدة الشكر أو الدعاء بالقبول وقضاء الحوائج وتعجيل الفرج.";
const BOILERPLATE_GUIDE_PERFORMANCES = new Set([
  "قراءة النص الوارد بتدبر وخشوع وتأنٍ، مع استحضار المعاني والتوسل إلى الله تعالى بالقبول.",
  "البدء بقراءة إذن الدخول بأدب وخشوع، ثم التوجه نحو القبلة أو القبر الشريف وقراءة نص الزيارة كاملاً، ثم صلاة ركعتين هديةً للمزور، ثم قراءة دعاء ما بعد الزيارة والوداع.",
  "الركعة الأولى: تكبيرة الإحرام، ثم الفاتحة والسورة، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام. الركعة الثانية: الفاتحة والسورة، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم.",
  "الطهارة والوضوء، ثم قراءة نص الحرز أو العوذة بيقين وتوكل على الله تعالى للحفظ والتحصين.",
  "الجلوس في موضع هادئ أو بعد صلاة ركعتين، وقراءة فقرات المناجاة بتأمل وتضرع وانقطاع إلى الله تعالى.",
  "تكبير الله ثلاثاً، ثم تسبيح السيدة الزهراء عليها السلام (34 الله أكبر، 33 الحمد لله، 33 سبحان الله)، ثم قراءة نص التعقيب المأثور.",
  "استحضار عظمة الله تعالى وترديد التسبيحات والتهليلات بالعدد الوارد مع التدبر.",
  "الوضوء واستقبال القبلة، ثم قراءة الدعاء الوارد والتوسل قبل الأخذ بالاستخارة وفق الكيفية المذكورة في النص."
]);
const PENDING_GUIDE_PERFORMANCE_NOTICE =
  "كيفية الأداء التفصيلية لهذا العمل قيد التحقيق والمراجعة من كتاب مفاتيح الجنان، ويُرجى الرجوع إلى النص المأثور أعلاه والعمل بما ورد فيه.";

function isBoilerplateGuidePerformance(text) {
  if (typeof text !== "string") return false;
  if (BOILERPLATE_GUIDE_PERFORMANCES.has(normalizeUiDigits(text).trim())) return true;
  const normalized = normalizeUiDigits(text).trim();
  for (const bp of BOILERPLATE_GUIDE_PERFORMANCES) {
    if (normalized.endsWith(bp)) return true;
  }
  return false;
}

function getItemSteps(it) {
  const cached = itemDetailCache.get(it.id);
  const merged = cached ? { ...it, ...cached } : it;
  if (isNonActionable(merged)) return [];
  const g = merged.guide || {};
  const steps = [];
  if (typeof merged.fadila === "string" && merged.fadila.trim()) {
    steps.push({ title: getFadilaHeading(merged), text: merged.fadila.trim() });
  }
  const hasDetailPayload = Object.hasOwn(merged, "arabic_text");
  const missingText = (hasDetailPayload || isPendingTextPractice(merged)) && !hasArabicText(merged);
  const rawPerf = typeof g.performance === "string" ? g.performance.trim() : "";
  let perfText = rawPerf || PENDING_GUIDE_PERFORMANCE_NOTICE;
  if (missingText && (perfText.includes("قراءة النص الوارد") || isBoilerplateGuidePerformance(perfText))) {
    perfText = "النص العربي الكامل لهذا العمل قيد التحقيق والإضافة، ويمكن مراجعته في كتاب مفاتيح الجنان إلى حين اكتماله.";
  } else if (isBoilerplateGuidePerformance(perfText)) {
    perfText = PENDING_GUIDE_PERFORMANCE_NOTICE;
  }
  const wakingText = typeof g.waking === "string" ? g.waking.trim() : "";
  if (wakingText && wakingText !== DEFAULT_GUIDE_WAKING) {
    steps.push({ title: "النهوض والاستعداد", text: wakingText });
  }
  steps.push(
    { title: "النية واستقبال القبلة", text: buildNiyyahText(merged) },
    { title: "كيفية الأداء", text: perfText }
  );
  const closingText = typeof g.closing === "string" ? g.closing.trim() : "";
  if (closingText && closingText !== DEFAULT_GUIDE_CLOSING) {
    steps.push({ title: "التعقيب والختام", text: closingText });
  }
  if (merged.after_ziyarah) {
    steps.push({ title: "دعاء ما بعد الزيارة والوداع", text: merged.after_ziyarah });
  }
  return steps;
}

function buildDeedUrl(itemId) {
  const idStr = String(itemId ?? "").trim();
  const rel = idStr ? `/aml?id=${encodeURIComponent(idStr)}` : "/aml";
  if (typeof window !== "undefined" && window.location && typeof URL === "function") {
    try {
      return new URL(rel, window.location.href).toString();
    } catch {}
  }
  return rel;
}

function isOpenedFromTimesPage() {
  if (typeof window === "undefined" || !window.location) return false;
  try {
    const params = new URLSearchParams(window.location.search || "");
    return params.get("from") === "times";
  } catch {
    return false;
  }
}

function getReaderScrollTop() {
  if (typeof window !== "undefined") {
    if (typeof window.scrollY === "number") return window.scrollY;
    if (typeof document !== "undefined" && document.documentElement) {
      return document.documentElement.scrollTop || 0;
    }
  }
  const scroller = $("#readerScroll");
  return scroller ? scroller.scrollTop || 0 : 0;
}

let cachedReaderMaxScroll = -1;
let observedReaderContentHeight = -1;
let readerResizeObserver = null;

function invalidateReaderScrollMetrics() {
  cachedReaderMaxScroll = -1;
}

function computeReaderMaxScrollFromHeight(contentHeight) {
  if (!Number.isFinite(contentHeight) || contentHeight < 0) return -1;
  const vh = (typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0)
    ? window.innerHeight
    : (typeof document !== "undefined" && document.documentElement ? (document.documentElement.clientHeight || 0) : 0);
  return Math.max(0, Math.round(contentHeight) - vh);
}

function syncReaderProgressFromObservedHeight() {
  if (observedReaderContentHeight < 0) return false;
  const nextMax = computeReaderMaxScrollFromHeight(observedReaderContentHeight);
  if (nextMax < 0) return false;
  cachedReaderMaxScroll = nextMax;
  if (state.activeReader && state.activeReader.item) {
    updateReaderProgressUI(null, nextMax);
  }
  return true;
}

function ensureReaderResizeObserver() {
  if (readerResizeObserver) return true;
  if (typeof ResizeObserver !== "function" || typeof document === "undefined") return false;
  const target = document.documentElement || $("#readerView");
  if (!target) return false;
  readerResizeObserver = new ResizeObserver(entries => {
    if (!entries || !entries.length) return;
    const blockH = readEntryBorderBoxHeight(entries[entries.length - 1], -1);
    if (blockH < 0) return;
    observedReaderContentHeight = blockH;
    syncReaderProgressFromObservedHeight();
  });
  readerResizeObserver.observe(target);
  return true;
}

function getReaderMaxScroll({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedReaderMaxScroll >= 0) {
    return cachedReaderMaxScroll;
  }
  let maxScroll = 0;
  if (typeof window !== "undefined" && typeof document !== "undefined" && document.documentElement) {
    const docEl = document.documentElement;
    maxScroll = Math.max(0, (docEl.scrollHeight || 0) - (window.innerHeight || docEl.clientHeight || 0));
  } else {
    const scroller = $("#readerScroll");
    maxScroll = scroller ? Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0)) : 0;
  }
  cachedReaderMaxScroll = maxScroll;
  return maxScroll;
}

function scrollReaderTo(top, behavior = "instant") {
  const safeTop = Math.max(0, Math.round(top));
  if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
    window.scrollTo({ top: safeTop, behavior });
    return;
  }
  const scroller = $("#readerScroll");
  if (scroller) {
    if (typeof scroller.scrollTo === "function") scroller.scrollTo({ top: safeTop, behavior });
    else scroller.scrollTop = safeTop;
  }
}

function renderTimingSummaryHtml(item, { nonActionable = true, progress = { done: false, steps: [] }, allowComplete = false } = {}) {
  const sidecarEw = (state.timingWindows && item && item.id != null)
    ? state.timingWindows[String(item.id)]
    : null;
  const ew = (item && item.execution_window) || sidecarEw || null;
  const mainLabel = normalizeUiDigits(
    (typeof item?.timing_label === "string" && item.timing_label.trim())
      || (ew && ew.label_ar && ew.label_ar.trim())
      || [item.temporal, item.subtemporal].filter(Boolean).join(" • ")
      || "في أي وقت"
  );
  const scopeParts = [];
  if (item.subtemporal && item.subtemporal.trim() && item.subtemporal.trim() !== mainLabel) {
    scopeParts.push(item.subtemporal.trim());
  }
  const shelfLabel = getCanonicalShelf(item);
  const mainText = getNonGenericMain(item);
  const facetLabel = mainText && mainText !== shelfLabel ? `${shelfLabel} — ${mainText}` : shelfLabel;
  const done = Boolean(progress && progress.done);
  const headEndHtml = (nonActionable || !allowComplete)
    ? ""
    : `<button type="button" class="reader-complete-btn sl${done ? " is-done" : ""}" id="readerCompleteBtn" aria-pressed="${String(done)}">
        ${ic(done ? "check_circle-fill" : "check_circle", "s18")}
        <span class="reader-complete-label">${done ? "اكتمل" : "إكمال العمل"}</span>
      </button>`;

  return `
    <section class="timing-box" aria-label="وقت العمل">
      <div class="timing-head">
        <h2 class="timing-title">${ic("schedule", "s16")}وقت العمل</h2>
        ${headEndHtml}
      </div>
      <p class="timing-label">${escapeHtml(mainLabel)}</p>
      ${(scopeParts.length || facetLabel) ? `
        <div class="timing-meta">
          ${scopeParts.length ? `<span>${escapeHtml(scopeParts.join(" — "))}</span>` : ""}
          ${facetLabel ? `<span class="timing-when">${ic("menu_book", "s14")}القسم: ${escapeHtml(facetLabel)}</span>` : ""}
        </div>
      ` : ""}
    </section>
  `;
}

const readerPrepCheckedSteps = new Set();

function syncReaderGuideChecklistUI(container, totalSteps) {
  syncChecklistProgressUI(container, {
    checkedCount: readerPrepCheckedSteps.size,
    totalSteps,
    isStepChecked: idx => readerPrepCheckedSteps.has(idx)
  });
}

function bindReaderGuideChecklistHandlers(container, totalSteps) {
  bindChecklistStepHandlers(container, {
    isPreview: false,
    onToggleStep: stepIndex => {
      if (readerPrepCheckedSteps.has(stepIndex)) readerPrepCheckedSteps.delete(stepIndex);
      else readerPrepCheckedSteps.add(stepIndex);
      syncReaderGuideChecklistUI(container, totalSteps);
    }
  });
}

let readerSheetTriggerEl = null;
let readerScrollSaveTimer = null;
let lastManualScrollTs = 0;
let pendingReaderScrollState = null;
let readerProgressRafId = null;
let readerScrollRafId = null;
let lastReaderProgressHidden = null;
let lastReaderProgressPct = -1;
let lastReaderProgressTextTs = 0;
let lastReaderProgressTransform = "";
let lastReaderScrollTopBtnHidden = null;
const readerUiEls = {
  readerView: null,
  bar: null,
  fill: null,
  pctEl: null,
  scrollTopBtn: null,
  resumeChip: null
};
const READER_AUTOSCROLL_TEXT_THROTTLE_MS = 250;

function getReaderUiEls(refresh = false) {
  if (refresh || !readerUiEls.readerView) readerUiEls.readerView = $("#readerView");
  if (refresh || !readerUiEls.bar) readerUiEls.bar = $("#readerProgressBar");
  if (refresh || !readerUiEls.fill) readerUiEls.fill = $("#readerProgressFill");
  if (refresh || !readerUiEls.pctEl) readerUiEls.pctEl = $("#readerProgressPct");
  if (refresh || !readerUiEls.scrollTopBtn) readerUiEls.scrollTopBtn = $("#readerScrollTopBtn");
  if (refresh || !readerUiEls.resumeChip) readerUiEls.resumeChip = $("#readerResumeChip");
  return readerUiEls;
}

let cachedStrippedRaw = "";
let cachedStrippedText = "";
let cachedSegmentsSource = "";
let cachedSegmentsList = [];

function getDisplayedAfterZiyarah(item) {
  const raw = item && typeof item.after_ziyarah === "string" ? normalizeUiDigits(item.after_ziyarah.trim()) : "";
  if (!raw) return "";
  return state.readerShowTashkeel === false ? stripArabicTashkeel(raw) : raw;
}

function getDisplayedReaderArabic(item) {
  const raw = item && hasArabicText(item) ? item.arabic_text.trim() : "";
  if (!raw) return "";
  if (state.readerShowTashkeel === false) {
    if (cachedStrippedRaw !== raw) {
      cachedStrippedRaw = raw;
      cachedStrippedText = stripArabicTashkeel(raw);
    }
    return cachedStrippedText;
  }
  return raw;
}

const READER_SEG_MAX_CHARS = 700;
const READER_SEG_MIN_BREAK_RATIO = 0.45;
const READER_SEG_STRONG_PUNCT = "﴾.؟!؛:";

function isArabicCombiningMark(code) {
  return (code >= 0x064B && code <= 0x065F) || code === 0x0670;
}

function isWhitespaceAt(str, idx) {
  const code = str.charCodeAt(idx);
  if (code <= 32) return code === 32 || code === 9 || code === 10 || code === 13;
  return code === 160 || /\s/.test(str[idx]);
}

function isSafeArabicPunctEnd(line, idx, len) {
  const end = idx + 1;
  return end >= len || (!isArabicCombiningMark(line.charCodeAt(end)) && (line[idx] === "﴾" || isWhitespaceAt(line, end)));
}

function findArabicSplitIndex(line, start, limit, maxChars) {
  const len = line.length;
  const minPunct = start + Math.floor(maxChars * READER_SEG_MIN_BREAK_RATIO);

  for (let i = limit - 1; i >= minPunct; i--) {
    if (READER_SEG_STRONG_PUNCT.includes(line[i]) && isSafeArabicPunctEnd(line, i, len)) {
      return i + 1;
    }
  }

  for (let i = limit - 1; i >= minPunct; i--) {
    if (line[i] === "،" && isSafeArabicPunctEnd(line, i, len)) {
      return i + 1;
    }
  }

  for (let i = limit; i < len; i++) {
    const ch = line[i];
    if ((ch === "،" || READER_SEG_STRONG_PUNCT.includes(ch)) && isSafeArabicPunctEnd(line, i, len)) {
      return i + 1;
    }
  }

  return len;
}

function splitLongArabicLine(line, maxChars) {
  const parts = [];
  const len = line.length;
  let start = 0;
  while (start < len && isWhitespaceAt(line, start)) start++;
  while (start < len) {
    if (len - start <= maxChars) {
      const tail = line.slice(start).trimEnd();
      if (tail) parts.push(tail);
      break;
    }
    const end = findArabicSplitIndex(line, start, start + maxChars, maxChars);
    const chunk = line.slice(start, end).trimEnd();
    if (chunk) parts.push(chunk);
    start = end;
    while (start < len && isWhitespaceAt(line, start)) start++;
  }
  return parts;
}

function splitReaderArabicSegments(text) {
  if (!text) return [];
  if (cachedSegmentsSource === text) return cachedSegmentsList;
  const paragraphs = text.split(/\n{2,}/);
  const segs = [];
  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    if (!para) continue;
    let paraHasSeg = false;
    const pushSeg = chunk => {
      segs.push({ text: chunk, cont: paraHasSeg });
      paraHasSeg = true;
    };
    if (para.length <= READER_SEG_MAX_CHARS) {
      pushSeg(para);
      continue;
    }
    const lines = para.split("\n");
    let buf = "";
    for (let l = 0; l < lines.length; l++) {
      const line = lines[l];
      if (line.length > READER_SEG_MAX_CHARS) {
        if (buf) {
          pushSeg(buf);
          buf = "";
        }
        const parts = splitLongArabicLine(line, READER_SEG_MAX_CHARS);
        for (let k = 0; k < parts.length; k++) pushSeg(parts[k]);
      } else if (!buf) {
        buf = line;
      } else if (buf.length + 1 + line.length <= READER_SEG_MAX_CHARS) {
        buf += "\n" + line;
      } else {
        pushSeg(buf);
        buf = line;
      }
    }
    if (buf) pushSeg(buf);
  }
  cachedSegmentsSource = text;
  cachedSegmentsList = segs;
  return segs;
}

function renderReaderArabicSegmentRangeHtml(segs, startIdx, endIdx) {
  let html = "";
  const limit = Math.min(endIdx, segs.length);
  for (let i = startIdx; i < limit; i++) {
    const seg = segs[i];
    const cls = seg.cont ? "arabic-seg arabic-seg--cont" : "arabic-seg";
    html += `<p class="${cls}">${escapeHtml(seg.text)}</p>`;
  }
  return html;
}

function renderReaderArabicSegmentsHtml(text) {
  const segs = splitReaderArabicSegments(text);
  if (segs.length <= 1) return escapeHtml(text);
  return renderReaderArabicSegmentRangeHtml(segs, 0, segs.length);
}

function appendReaderArabicHtml(box, html) {
  if (!box || !html) return;
  if (typeof box.insertAdjacentHTML === "function") {
    box.insertAdjacentHTML("beforeend", html);
  } else {
    box.innerHTML += html;
  }
}

function cancelPendingReaderArabicChunks() {
  if (!pendingReaderArabicChunks) return;
  cancelRaf(pendingReaderArabicChunks.rafId);
  clearTimer(pendingReaderArabicChunks.timerId);
  pendingReaderArabicChunks = null;
}

function flushPendingReaderArabicChunks() {
  const pending = pendingReaderArabicChunks;
  if (!pending) return false;
  cancelPendingReaderArabicChunks();
  if (pending.token !== readerRenderToken) return false;
  if (pending.box && pending.box.isConnected !== false) {
    if (pending.nextIdx < pending.segs.length) {
      appendReaderArabicHtml(pending.box, renderReaderArabicSegmentRangeHtml(pending.segs, pending.nextIdx, pending.segs.length));
    }
    pending.onComplete?.();
    refreshReaderScrollMetrics();
    return true;
  }
  return false;
}

function scheduleReaderArabicChunks(box, segs, startIdx, renderToken, onComplete = null) {
  cancelPendingReaderArabicChunks();
  if (!box || !Array.isArray(segs) || startIdx >= segs.length) {
    onComplete?.();
    return;
  }
  if (typeof requestAnimationFrame !== "function" && typeof setTimeout !== "function") {
    appendReaderArabicHtml(box, renderReaderArabicSegmentRangeHtml(segs, startIdx, segs.length));
    onComplete?.();
    refreshReaderScrollMetrics();
    return;
  }
  const job = { token: renderToken, box, segs, nextIdx: startIdx, rafId: null, timerId: null, onComplete };
  pendingReaderArabicChunks = job;
  const runBatch = () => {
    if (pendingReaderArabicChunks !== job || job.token !== readerRenderToken || job.box.isConnected === false) {
      if (pendingReaderArabicChunks === job) cancelPendingReaderArabicChunks();
      return;
    }
    const endIdx = Math.min(job.nextIdx + READER_ARABIC_CHUNK_SIZE, job.segs.length);
    appendReaderArabicHtml(job.box, renderReaderArabicSegmentRangeHtml(job.segs, job.nextIdx, endIdx));
    job.nextIdx = endIdx;
    if (job.nextIdx >= job.segs.length) {
      pendingReaderArabicChunks = null;
      job.onComplete?.();
      refreshReaderScrollMetrics();
      return;
    }
    scheduleNext();
  };
  const scheduleNext = () => {
    if (typeof requestAnimationFrame === "function") {
      job.rafId = requestAnimationFrame(() => {
        job.rafId = null;
        if (pendingReaderArabicChunks !== job || job.token !== readerRenderToken) return;
        job.timerId = setTimeout(() => {
          job.timerId = null;
          runBatch();
        }, 0);
      });
    } else {
      job.timerId = setTimeout(() => {
        job.timerId = null;
        runBatch();
      }, 0);
    }
  };
  scheduleNext();
}

function resetReaderProgressUI() {
  readerProgressRafId = cancelRaf(readerProgressRafId);
  readerScrollRafId = cancelRaf(readerScrollRafId);
  invalidateReaderScrollMetrics();
  lastReaderProgressHidden = true;
  lastReaderProgressPct = 0;
  lastReaderProgressTextTs = 0;
  lastReaderProgressTransform = "scaleX(0)";
  lastReaderScrollTopBtnHidden = true;
  const { bar, fill, pctEl } = getReaderUiEls(true);
  if (bar) {
    bar.hidden = true;
    bar.setAttribute("aria-valuenow", "0");
  }
  if (fill) fill.style.transform = "scaleX(0)";
  if (pctEl) {
    pctEl.hidden = true;
    pctEl.textContent = "0%";
  }
}

function updateReaderProgressUI(knownScrollTop = null, knownMaxScroll = null, { forceSync = false } = {}) {
  readerProgressRafId = null;
  const ctx = state.activeReader;
  const { bar, fill, pctEl } = getReaderUiEls();
  const maxScroll = knownMaxScroll !== null ? knownMaxScroll : getReaderMaxScroll();
  const shouldHide = !ctx || !ctx.item || ctx.textLength <= READING_PROGRESS_MIN_CHARS || maxScroll <= 20;
  if (shouldHide) {
    if (lastReaderProgressHidden !== true) {
      lastReaderProgressHidden = true;
      if (bar) bar.hidden = true;
      if (pctEl) pctEl.hidden = true;
    }
    return;
  }
  const scrollTop = knownScrollTop !== null ? knownScrollTop : getReaderScrollTop();
  const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
  const pct = Math.round(ratio * 100);
  const quantized = Math.round(ratio * 200) / 200;
  const transformVal = `scaleX(${quantized})`;
  if (lastReaderProgressHidden !== false) {
    lastReaderProgressHidden = false;
    if (bar) bar.hidden = false;
    if (pctEl) pctEl.hidden = false;
  }
  if (lastReaderProgressPct !== pct) {
    const nowTs = Date.now();
    const canSyncText = !readerAutoScrollRunning || forceSync || (nowTs - lastReaderProgressTextTs >= READER_AUTOSCROLL_TEXT_THROTTLE_MS);
    if (canSyncText) {
      lastReaderProgressPct = pct;
      lastReaderProgressTextTs = nowTs;
      if (bar) bar.setAttribute("aria-valuenow", String(pct));
      if (pctEl) pctEl.textContent = `${pct}%`;
    }
  }
  if (lastReaderProgressTransform !== transformVal) {
    lastReaderProgressTransform = transformVal;
    if (fill) fill.style.transform = transformVal;
  }
}

function scheduleReaderProgressUI() {
  if (typeof requestAnimationFrame !== "function") {
    updateReaderProgressUI();
    return;
  }
  if (readerProgressRafId !== null) return;
  readerProgressRafId = requestAnimationFrame(() => updateReaderProgressUI());
}

function refreshReaderScrollMetrics() {
  if (ensureReaderResizeObserver()) {
    syncReaderProgressFromObservedHeight();
    return;
  }
  invalidateReaderScrollMetrics();
  scheduleReaderProgressUI();
}

function captureReaderScrollRatio() {
  const currentTop = getReaderScrollTop();
  if (currentTop <= 0) return 0;
  const maxBefore = getReaderMaxScroll();
  return maxBefore > 0 ? currentTop / maxBefore : 0;
}

function restoreReaderScrollRatio(savedRatio, onRestored = null) {
  if (savedRatio <= 0) return;
  const restoreScroll = () => {
    const maxAfter = getReaderMaxScroll({ forceRefresh: true });
    scrollReaderTo(savedRatio * maxAfter, "instant");
    onRestored?.();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(restoreScroll);
  else restoreScroll();
}

function refreshReaderTextDisplay() {
  const item = state.activeReader && state.activeReader.item;
  if (!item) return;
  if (pendingReaderArabicChunks && pendingReaderArabicChunks.token === readerRenderToken) {
    pendingReaderArabicChunks.onComplete?.();
  }
  readerRenderToken += 1;
  cancelPendingReaderArabicChunks();
  const box = $("#readerArabicBox");
  const afterBox = $(".after-ziyarah-text");
  if (!box && !afterBox) return;
  const savedRatio = captureReaderScrollRatio();
  if (box) box.innerHTML = renderReaderArabicSegmentsHtml(getDisplayedReaderArabic(item));
  if (afterBox) afterBox.textContent = getDisplayedAfterZiyarah(item);
  if (ensureReaderResizeObserver()) {
    if (savedRatio > 0) restoreReaderScrollRatio(savedRatio);
    syncReaderProgressFromObservedHeight();
    return;
  }
  invalidateReaderScrollMetrics();
  restoreReaderScrollRatio(savedRatio);
  scheduleReaderProgressUI();
}

function syncReaderCompleteButton(progress) {
  const btn = $("#readerCompleteBtn");
  if (!btn) return;
  const done = Boolean(progress && progress.done);
  btn.setAttribute("aria-pressed", String(done));
  btn.classList.toggle("is-done", done);
  setSvgIcon($(".ms", btn), done ? "check_circle-fill" : "check_circle");
  const lbl = $(".reader-complete-label", btn);
  if (lbl) lbl.textContent = done ? "اكتمل" : "إكمال العمل";
}

function syncReaderSaveButton(item) {
  const saveBtn = $("#readerSaveBtn");
  if (!saveBtn || !item) return;
  const saved = isItemInAnyCollection(item.id);
  const hasCustom = hasCustomCollections();
  saveBtn.removeAttribute("aria-pressed");
  saveBtn.classList.toggle("is-saved", saved);
  const label = hasCustom
    ? (saved ? "محفوظ في المجموعات — تعديل" : "حفظ في المجموعات")
    : (saved ? "محفوظ في المفضلة — إزالة" : "حفظ في المفضلة");
  saveBtn.setAttribute("aria-label", label);
  saveBtn.setAttribute("title", label);
  const sheet = $("#readerCollectionSheet");
  syncDisclosureTrigger(saveBtn, {
    targetId: "readerCollectionSheet",
    canExpand: hasCustom,
    expanded: Boolean(hasCustom && sheet && !sheet.hidden),
    haspopup: hasCustom ? "dialog" : false
  });
  setSvgIcon($(".ms", saveBtn), saved ? "bookmark-fill" : "bookmark");
  const saveLabelEl = $("#readerSaveLabel", saveBtn) || $(".icon-btn-label", saveBtn);
  if (saveLabelEl) saveLabelEl.textContent = saved ? "محفوظ" : "حفظ";
}

function handleReaderSaveClick() {
  const item = state.activeReader && state.activeReader.item;
  if (!item) return;
  if (!hasCustomCollections()) {
    let res;
    if (typeof coreHooks.toggleItemInCollection === "function") {
      res = toggleItemInCollection(DEFAULT_COLLECTION_ID, Number(item.id));
    } else {
      res = toggleFavoriteCollectionItem(item.id);
      if (res && res.ok) {
        syncSavedDeedMetaCache({ items: [item] });
        syncReaderSaveButton(item);
      }
    }
    if (res && res.ok) {
      const colName = (res.collection && res.collection.name) || FAVORITES_TAG;
      const msg = res.saved
        ? `تم الحفظ في «${colName}»`
        : `تمت الإزالة من «${colName}»`;
      toast(msg);
    }
    return;
  }
  openReaderCollectionSheet();
}

function buildSharePayload(item) {
  const title = item && typeof item.title === "string" ? normalizeUiDigits(item.title.trim()) : "";
  const url = item && item.id != null ? buildDeedUrl(item.id) : "";
  return { title, url };
}

async function shareActiveItem() {
  const item = (state.activeReader && state.activeReader.item) || (state.activeModal && state.activeModal.item);
  if (!item) return;
  const { title, url } = buildSharePayload(item);
  if (!url) return;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
      toast("تمت مشاركة رابط العمل بنجاح");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  await copyWithFeedback(url, "تم نسخ رابط العمل إلى الحافظة", "تعذر نسخ رابط العمل");
}

async function copyWithFeedback(value, okMsg, failMsg) {
  try {
    const copied = await copyTextFallback(value);
    if (copied) {
      toast(okMsg);
    } else {
      toast(failMsg);
    }
  } catch {
    toast(failMsg);
  }
}

let readerWakeLockSentinel = null;
let readerWakeLockRequestId = 0;
let readerAutoScrollRunning = false;
let readerAutoScrollRafId = null;
let readerAutoScrollLastTs = 0;
let readerAutoScrollCarry = 0;

function isReaderHidden() {
  return Boolean($("#readerView")?.hidden || (typeof document !== "undefined" && document.hidden));
}

async function acquireReaderWakeLock() {
  if (!state.readerKeepAwake) {
    await releaseReaderWakeLock();
    return false;
  }
  if (isReaderHidden() || !isWakeLockSupported()) return false;
  if (readerWakeLockSentinel && !readerWakeLockSentinel.released) return true;
  const reqId = ++readerWakeLockRequestId;
  try {
    const sentinel = await navigator.wakeLock.request("screen");
    if (!sentinel) return false;
    if (reqId !== readerWakeLockRequestId || !state.readerKeepAwake || isReaderHidden()) {
      try { await sentinel.release?.(); } catch {}
      return false;
    }
    readerWakeLockSentinel = sentinel;
    sentinel.addEventListener?.("release", () => {
      if (readerWakeLockSentinel === sentinel) readerWakeLockSentinel = null;
    }, { once: true });
    return true;
  } catch {
    readerWakeLockSentinel = null;
    return false;
  }
}

async function releaseReaderWakeLock() {
  readerWakeLockRequestId++;
  const sentinel = readerWakeLockSentinel;
  readerWakeLockSentinel = null;
  if (sentinel) {
    try { await sentinel.release?.(); } catch {}
  }
}

function syncReaderAutoScrollUI() {
  const btn = $("#readerAutoScrollBtn");
  if (!btn) return;
  const reducedMotion = prefersReducedMotion();
  if (reducedMotion) {
    btn.disabled = true;
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-label", "التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
    btn.setAttribute("title", "التمرير التلقائي معطّل (تقليل الحركة)");
    setSvgIcon($(".ms", btn), "play_arrow");
  } else {
    btn.disabled = false;
    btn.setAttribute("aria-pressed", String(readerAutoScrollRunning));
    const label = readerAutoScrollRunning ? "إيقاف التمرير التلقائي" : "تمرير، تشغيل التمرير التلقائي";
    const title = readerAutoScrollRunning ? "إيقاف التمرير التلقائي" : "تشغيل التمرير التلقائي";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", title);
    setSvgIcon($(".ms", btn), readerAutoScrollRunning ? "pause" : "play_arrow");
  }
  const labelEl = $("#readerAutoScrollLabel", btn) || $(".icon-btn-label", btn);
  if (labelEl) labelEl.textContent = (!reducedMotion && readerAutoScrollRunning) ? "إيقاف" : "تمرير";
}

function stopReaderAutoScroll({ silent = false, reachedEnd = false, reason = "" } = {}) {
  readerAutoScrollRafId = cancelRaf(readerAutoScrollRafId);
  const wasRunning = readerAutoScrollRunning;
  readerAutoScrollRunning = false;
  readerAutoScrollLastTs = 0;
  readerAutoScrollCarry = 0;
  syncReaderAutoScrollUI();
  if (wasRunning) {
    updateReaderProgressUI(null, null, { forceSync: true });
    flushPendingReadingProgress();
  }
  if (wasRunning && !silent) {
    if (reachedEnd || reason === "bottom") {
      announceStatus("وصل التمرير التلقائي إلى نهاية النص");
    } else {
      announceStatus("تم إيقاف التمرير التلقائي");
    }
  }
}

function pauseReaderAutoScroll(reason = "") {
  if (!readerAutoScrollRunning) return false;
  stopReaderAutoScroll({ silent: true });
  if (reason === "user") announceStatus("تم إيقاف التمرير التلقائي مؤقتاً");
  return true;
}

function stepReaderAutoScroll(ts) {
  if (!readerAutoScrollRunning) return;
  const rv = readerUiEls.readerView;
  if (prefersReducedMotion() || (rv && rv.hidden)) {
    stopReaderAutoScroll({ silent: true });
    return;
  }
  const dt = readerAutoScrollLastTs
    ? Math.min(0.1, Math.max(0, (ts - readerAutoScrollLastTs) / 1000))
    : 0;
  readerAutoScrollLastTs = ts;
  const pxPerSec = normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed);
  readerAutoScrollCarry += pxPerSec * dt;
  const wholePx = Math.floor(readerAutoScrollCarry);
  if (wholePx >= 1) {
    readerAutoScrollCarry -= wholePx;
    const currentTop = getReaderScrollTop();
    const maxScroll = getReaderMaxScroll();
    const nextTop = Math.min(maxScroll, currentTop + wholePx);
    const reachedBottom = nextTop >= maxScroll - 1;
    scrollReaderTo(reachedBottom ? maxScroll : nextTop, "instant");
    if (reachedBottom) {
      stopReaderAutoScroll({ reachedEnd: true, reason: "bottom" });
      return;
    }
  }
  readerAutoScrollRafId = requestAnimationFrame(stepReaderAutoScroll);
}

function startReaderAutoScroll() {
  flushPendingReaderArabicChunks();
  if (prefersReducedMotion()) {
    stopReaderAutoScroll({ silent: true });
    toast("التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
    return false;
  }
  const rv = getReaderUiEls(true).readerView;
  if (rv && rv.hidden) return false;
  const maxScroll = getReaderMaxScroll({ forceRefresh: true });
  if (maxScroll <= 1 || getReaderScrollTop() >= maxScroll - 1) {
    stopReaderAutoScroll({ silent: true });
    toast("وصلت إلى نهاية النص");
    return false;
  }
  if (typeof requestAnimationFrame !== "function") return false;
  if (readerAutoScrollRunning) return true;
  readerAutoScrollRunning = true;
  readerAutoScrollLastTs = 0;
  readerAutoScrollCarry = 0;
  readerAutoScrollRafId = requestAnimationFrame(stepReaderAutoScroll);
  syncReaderAutoScrollUI();
  announceStatus("تم تشغيل التمرير التلقائي");
  return true;
}

function toggleReaderAutoScroll() {
  if (readerAutoScrollRunning) {
    pauseReaderAutoScroll("user");
    return false;
  }
  return startReaderAutoScroll();
}

async function ensureReaderGuideBodyRendered() {
  const ctx = state.activeReader;
  const guideBody = $("#readerGuideBody");
  if (!ctx || !guideBody || ctx.guideRendered) return;
  if (ctx.guideNonActionable) {
    guideBody.innerHTML = "";
    ctx.guideRendered = true;
    return;
  }
  if (typeof coreHooks.buildAccordionHtml !== "function" || typeof coreHooks.buildModalProgressBarHtml !== "function") {
    await loadDeedModalModule();
  }
  if (state.activeReader !== ctx) return;
  const guideProgress = { done: false, steps: Array.from(readerPrepCheckedSteps).sort((a, b) => a - b) };
  guideBody.innerHTML = `
    ${buildModalProgressBarHtml(guideProgress, ctx.totalSteps, { showCompleteBtn: false })}
    ${buildAccordionHtml(ctx.guideSteps || [], guideProgress, { includeWudu: true, wuduFirst: true, defaultOpenFirst: false })}
  `;
  bindReaderGuideChecklistHandlers(guideBody, ctx.totalSteps);
  ctx.guideRendered = true;
}

let readerGuideRenderRafId = null;

async function openReaderGuideSheet() {
  const sheet = $("#readerGuideSheet");
  if (!sheet) return;
  closeReaderCollectionSheet(false);
  pauseReaderAutoScroll();
  readerSheetTriggerEl = $("#readerGuideBtn");
  const ctx = state.activeReader;
  openNativeDialog(sheet);
  const closeBtn = $("#readerGuideCloseBtn") || $("#readerGuideDialog");
  if (closeBtn) closeBtn.focus();
  if (!ctx || ctx.guideRendered) return;
  const renderBody = () => {
    readerGuideRenderRafId = null;
    if (sheet.hidden || state.activeReader !== ctx) return;
    ensureReaderGuideBodyRendered().catch(() => {});
  };
  if (typeof requestAnimationFrame === "function") {
    readerGuideRenderRafId = cancelRaf(readerGuideRenderRafId);
    readerGuideRenderRafId = requestAnimationFrame(renderBody);
  } else {
    await ensureReaderGuideBodyRendered();
  }
}

function closeReaderSheet(sheetSel, fallbackBtnSel, restoreFocus = true, beforeHide = null) {
  const sheet = $(sheetSel);
  if (!sheet || sheet.hidden) return;
  if (beforeHide) beforeHide();
  closeNativeDialog(sheet);
  const target = readerSheetTriggerEl || $(fallbackBtnSel);
  readerSheetTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus();
}

function closeReaderGuideSheet(restoreFocus = true) {
  readerGuideRenderRafId = cancelRaf(readerGuideRenderRafId);
  closeReaderSheet("#readerGuideSheet", "#readerGuideBtn", restoreFocus);
}

function renderReaderCollectionSheetList() {
  const list = $("#readerCollectionList");
  const item = state.activeReader && state.activeReader.item;
  if (!list || !item) return;
  const itemId = Number(item.id);
  preserveFocusAcrossRender(
    list,
    () => {
      list.innerHTML = "";
      state.collections.forEach(col => {
        const inCol = col.items.includes(itemId);
        const btn = el("button", {
          type: "button",
          class: "col-pick-row sl",
          dataset: { colId: col.id },
          "aria-pressed": inCol
        });
        btn.innerHTML = `
      <span class="col-pick-main">
        ${ic(inCol ? "check_circle-fill" : "radio_button_unchecked", "s18")}
        <span>${escapeHtml(col.name)}</span>
      </span>
      <span class="col-pick-count">${formatArCount(col.items.length, AR_DEED_FORMS.nominative)}</span>
    `;
        btn.onclick = () => {
          const res = toggleItemInCollection(col.id, itemId);
          if (res.ok) {
            renderReaderCollectionSheetList();
            const msg = res.saved
              ? `تم الحفظ في «${col.name}»`
              : `تمت الإزالة من «${col.name}»`;
            toast(msg);
          }
        };
        list.appendChild(btn);
      });
    },
    {
      getFocusKey: el => (el && el.dataset && el.dataset.colId ? el.dataset.colId : null),
      resolveTarget: (colId, container) => (
        typeof container.querySelector === "function"
          ? container.querySelector(`.col-pick-row[data-col-id="${escapeAttrVal(colId)}"]`)
          : null
      ),
      getFallbackTarget: () => $("#readerCollectionCloseBtn")
    }
  );
}

function setReaderNewColError(msg = "") {
  setFieldError($("#readerNewColInput"), $("#readerNewColError"), msg);
}

async function openReaderCollectionSheet() {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || !state.activeReader || !state.activeReader.item) return;
  closeReaderGuideSheet(false);
  pauseReaderAutoScroll();
  setReaderNewColError("");
  readerSheetTriggerEl = $("#readerSaveBtn");
  if (typeof coreHooks.toggleItemInCollection !== "function") {
    await coreHooks.loadCollectionsPrefsModule?.();
  }
  if (!state.activeReader || !state.activeReader.item) return;
  renderReaderCollectionSheetList();
  openNativeDialog(sheet);
  syncReaderSaveButton(state.activeReader.item);
  const closeBtn = $("#readerCollectionCloseBtn") || $("#readerCollectionDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderCollectionSheet(restoreFocus = true) {
  closeReaderSheet("#readerCollectionSheet", "#readerSaveBtn", restoreFocus, () => setReaderNewColError(""));
  if (state.activeReader && state.activeReader.item) {
    syncReaderSaveButton(state.activeReader.item);
  }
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

function hideResumeChip(fallbackTargets = null) {
  const chip = getReaderUiEls().resumeChip;
  if (!chip || chip.hidden) return;
  const targets = fallbackTargets || [$("#readerCompleteBtn"), $("#readerBackBtn"), $("#readerView")];
  hideAndMoveFocus(chip, targets, { preventScroll: true });
}

function showResumeChipIfEligible(merged) {
  const chip = getReaderUiEls().resumeChip;
  const label = $("#readerResumeLabel");
  const btn = $("#readerResumeBtn");
  if (!chip || !label || !btn) return;
  const textLength = getItemReadingTextLength(merged);
  if (textLength <= READING_PROGRESS_MIN_CHARS) {
    hideResumeChip();
    return;
  }
  const saved = getSavedReadingProgress(merged.id);
  if (!saved) {
    hideResumeChip();
    return;
  }
  const pct = Math.max(1, Math.min(99, Math.round(saved.ratio * 100)));
  label.textContent = `متابعة القراءة من ${pct}%`;
  btn.onclick = () => {
    flushPendingReaderArabicChunks();
    const maxScroll = getReaderMaxScroll();
    scrollReaderTo(saved.ratio * maxScroll, prefersReducedMotion() ? "instant" : "smooth");
    const bodyEl = $("#readerBody");
    if (bodyEl && typeof bodyEl.hasAttribute === "function" && !bodyEl.hasAttribute("tabindex")) {
      bodyEl.setAttribute("tabindex", "-1");
    }
    hideResumeChip([bodyEl, $("#readerView")]);
    announceStatus(`تم الانتقال إلى ${pct}% من النص`);
  };
  chip.hidden = false;
}

function renderSourcesErrorHtml() {
  return `
    <div class="dlg-state" role="alert">
      ${ic("cloud_off", "s20")}
      <p class="dlg-state-text">تعذر تحميل المصادر والتخريج. تحقق من الاتصال ثم أعد المحاولة.</p>
      <button type="button" class="btn tonal sl" id="readerSourcesRetryBtn">${ic("refresh", "s18")}إعادة المحاولة</button>
    </div>
  `;
}

function renderDeedTasbihLaunchHtml(item, tasbihMod) {
  if (!item || item.id == null || !tasbihMod) return "";
  const deedPresets = tasbihMod.DEED_TASBIH_PRESETS || {};
  const presets = tasbihMod.TASBIH_PRESETS || {};
  const presetIds = deedPresets[Number(item.id)];
  if (!Array.isArray(presetIds) || !presetIds.length) return "";
  const valid = presetIds
    .filter(pid => typeof pid === "string" && Object.hasOwn(presets, pid))
    .map(pid => presets[pid]);
  if (!valid.length) return "";
  const btnsHtml = valid.map(preset => `
    <button type="button" class="btn tonal sl reader-tasbih-launch-btn" data-reader-tasbih-preset="${escapeHtml(preset.id)}">
      ${ic("tasbih", "s18")}
      <span>فتح في السبحة: ${escapeHtml(preset.name)}</span>
    </button>
  `).join("");
  return `<div class="reader-tasbih-launch-bar" id="readerTasbihLaunchBar" role="region" aria-label="تسبيح العمل">${btnsHtml}</div>`;
}

function bindReaderTasbihLaunchButtons(rootEl) {
  if (!rootEl) return;
  $$("[data-reader-tasbih-preset]", rootEl).forEach(btn => {
    btn.onclick = () => {
      const pid = btn.dataset.readerTasbihPreset;
      if (pid) openTasbihModal({ presetId: pid, triggerEl: btn, autoCloseOnComplete: true });
    };
  });
}

function mountDeedTasbihLaunchSlot(merged, slotEl, renderToken) {
  if (!slotEl || !merged) return;
  const apply = mod => {
    if (!mod || renderToken !== readerRenderToken || slotEl.isConnected === false) return;
    const html = renderDeedTasbihLaunchHtml(merged, mod);
    if (!html) return;
    slotEl.innerHTML = html;
    bindReaderTasbihLaunchButtons(slotEl);
  };
  const loaded = tasbihStateLoader.get();
  if (loaded) {
    apply(loaded);
    return;
  }
  tasbihStateLoader.load().then(apply).catch(() => {});
}

const SAJDA_SHUKR_JUMP_IDS = new Set([435, 436, 437]);
const SAJDA_SHUKR_DUAS_ID = 438;

function renderSajdaDuasLinkHtml(item) {
  if (!item || !SAJDA_SHUKR_JUMP_IDS.has(Number(item.id))) return "";
  const fromParam = isOpenedFromTimesPage() ? "&from=times" : "";
  const href = `/aml?id=${SAJDA_SHUKR_DUAS_ID}${fromParam}`;
  return `
    <div class="reader-next-deed-bar" id="readerSajdaDuasBar" role="region" aria-label="الانتقال إلى أدعية سجدة الشكر">
      <a class="btn filled sl reader-next-deed-btn" id="readerSajdaDuasBtn" href="${href}">
        ${ic("menu_book", "s18")}
        <span>أدعية سجدة الشكر</span>
        ${ic("chevron_left", "s18")}
      </a>
    </div>
  `;
}

function renderSourcesAccordionHtml(merged) {
  const provenanceHtml = renderProvenanceHtml(merged);
  const bodyHtml = provenanceHtml || `<div class="prov-box"></div>`;
  return `
    <details class="reader-sources-accordion" id="readerSourcesAccordion">
      <summary class="reader-sources-summary focus-inset">
        <span class="reader-sources-title">${ic("menu_book-fill", "s18")}المصادر</span>
        ${ic("expand_more", "s20 reader-sources-chev")}
      </summary>
      <div class="reader-sources-body">
        ${bodyHtml}
      </div>
    </details>
  `;
}

function resolveReaderDateKey({ explicitDayKey = "", dateObj = null } = {}) {
  if (typeof explicitDayKey === "string" && isValidHijriDateKey(explicitDayKey)) {
    return explicitDayKey;
  }
  if (isOpenedFromTimesPage()) {
    return getCivilWorshipDayKey();
  }
  return getHijriDateKey(dateObj || state.hijri) || "";
}

function bindReaderSourcesAccordion(bodyEl, { it, merged, itemId, preserveSourcesOpen = false } = {}) {
  const sourcesAcc = bodyEl?.querySelector ? bodyEl.querySelector("#readerSourcesAccordion") : $("#readerSourcesAccordion");
  if (!sourcesAcc || typeof sourcesAcc.addEventListener !== "function") return;
  const isStale = () => !sourcesAcc.isConnected || !state.activeReader || state.activeReader.itemId !== itemId;
  const itemBucket = Math.floor(Number(it.id) / DETAIL_CHUNK_STEP);
  const hasEmbeddedCitations = () => Boolean(
    Array.isArray(merged.citations) &&
    merged.citations.length > 0 &&
    merged.citations.every(c => c && typeof c === "object" && (
      Boolean(String(c.primary_book || c.book_title || "").trim()) ||
      Boolean(state.sourcesById && state.sourcesById.size > 0 && typeof c.source_id === "string" && state.sourcesById.has(c.source_id))
    ))
  );
  const hasLoadedCatalogCitations = () => Boolean(
    state.sourcesById && state.sourcesById.size > 0 &&
    lazyHooks.isCitationBucketCached?.(itemBucket)
  );
  const needsDeferredSources = () => (
    (typeof lazyHooks.renderProvenanceHtml !== "function" || (!hasEmbeddedCitations() && !hasLoadedCatalogCitations())) &&
    typeof coreHooks.loadProvenancePopoverModule === "function"
  );
  const loadDeferredSources = ({ fromRetry = false } = {}) => {
    if (isStale()) return;
    const provBox = sourcesAcc.querySelector(".prov-box");
    if (!provBox || typeof coreHooks.loadProvenancePopoverModule !== "function") return;
    const startActive = typeof document !== "undefined" ? document.activeElement : null;
    const startedInProv = fromRetry || Boolean(startActive && provBox.contains?.(startActive));
    provBox.setAttribute("aria-busy", "true");
    provBox.innerHTML = `<div class="dlg-state" role="status" aria-live="polite">${ic("hourglass_top", "s20")}<p class="dlg-state-text">جارٍ تحميل المصادر والتخريج...</p></div>`;
    refreshReaderScrollMetrics();
    coreHooks.loadProvenancePopoverModule()
      .then(async mod => {
        if (isStale()) return;
        if (!hasEmbeddedCitations() && !hasLoadedCatalogCitations() && typeof mod?.ensureCitationsLoaded === "function") {
          const citRes = await mod.ensureCitationsLoaded({ itemId: it.id, refresh: false });
          if (isStale()) return;
          if (citRes && !citRes.complete && !hasEmbeddedCitations()) {
            throw new Error("Citations load failed");
          }
        }
        const activeEl = typeof document !== "undefined" ? document.activeElement : null;
        const currentProv = sourcesAcc.querySelector(".prov-box");
        const activeInProv = Boolean(activeEl && currentProv?.contains?.(activeEl));
        const focusDropped = !activeEl || activeEl === document.body || activeEl === document.documentElement;
        mod?.refreshActiveProvenanceSection?.();
        announceStatus("تم تحميل المصادر والتخريج");
        refreshReaderScrollMetrics();
        if (activeInProv || (startedInProv && focusDropped)) {
          focusElementSafely(sourcesAcc.querySelector("summary"));
        }
      })
      .catch(() => {
        if (isStale()) return;
        const currentProv = sourcesAcc.querySelector(".prov-box");
        if (!currentProv) return;
        currentProv.removeAttribute("aria-busy");
        currentProv.innerHTML = renderSourcesErrorHtml();
        announceStatus("تعذر تحميل المصادر والتخريج");
        const retryBtn = currentProv.querySelector("#readerSourcesRetryBtn");
        if (retryBtn) retryBtn.onclick = () => loadDeferredSources({ fromRetry: true });
        refreshReaderScrollMetrics();
      });
  };
  sourcesAcc.addEventListener("toggle", () => {
    if (sourcesAcc.open && needsDeferredSources()) {
      loadDeferredSources();
      return;
    }
    refreshReaderScrollMetrics();
  });
  if (preserveSourcesOpen) {
    sourcesAcc.open = true;
    if (needsDeferredSources()) loadDeferredSources();
  }
}

function renderReaderItemContent(it, detail, dateKey, { preservePosition = false, preserveSourcesOpen = false, explicitDayKey = "" } = {}) {
  const renderToken = ++readerRenderToken;
  cancelPendingReaderArabicChunks();
  const hadScrollOffset = !preservePosition && getReaderScrollTop() > 0;
  if (!preservePosition) readerPrepCheckedSteps.clear();
  const merged = detail
    ? {
        ...it,
        ...detail,
        timing_label: detail.timing_label || it.timing_label,
        execution_window: it.execution_window || detail.execution_window
      }
    : it;
  const itemId = "m-" + it.id;
  const desc = normalizeUiDigits(getItemDesc(merged));
  const nonActionable = isNonActionable(merged);
  const steps = nonActionable ? [] : getItemSteps(merged);
  const rawPrepItems = nonActionable ? [] : getAccordionItems(steps, { includeWudu: true, wuduFirst: true });
  const totalSteps = rawPrepItems.length;
  const allowComplete = isOpenedFromTimesPage();
  const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const timingHtml = renderTimingSummaryHtml(merged, { nonActionable, progress, allowComplete });
  const arabicText = hasArabicText(merged) ? merged.arabic_text.trim() : "";
  const displayedArabic = getDisplayedReaderArabic(merged);
  const afterZiyarahText = getDisplayedAfterZiyarah(merged);
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h3 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h3><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";

  const arabicSegs = arabicText ? splitReaderArabicSegments(displayedArabic) : [];
  const shouldChunkArabic = arabicSegs.length > READER_ARABIC_CHUNK_SIZE;
  const initialArabicHtml = arabicText
    ? (shouldChunkArabic
      ? renderReaderArabicSegmentRangeHtml(arabicSegs, 0, READER_ARABIC_CHUNK_SIZE)
      : renderReaderArabicSegmentsHtml(displayedArabic))
    : "";
  const textBlock = arabicText
    ? `<div class="arabic-box" id="readerArabicBox">${initialArabicHtml}</div>`
    : (nonActionable
      ? ""
      : `<div class="pending-text-notice" role="status">${ic("menu_book", "s18")}<span>النص العربي الكامل لهذا العمل قيد التحقيق والإضافة من المصادر المعتمدة، ولم يُدرج بعد.</span></div>`);

  const textLength = getItemReadingTextLength(merged);

  const validExplicitDayKey = typeof explicitDayKey === "string" && isValidHijriDateKey(explicitDayKey) ? explicitDayKey : "";
  const readerCtx = {
    dateKey,
    explicitDayKey: validExplicitDayKey,
    itemId,
    title: it.title,
    item: merged,
    totalSteps,
    textLength,
    guideSteps: steps,
    guideNonActionable: nonActionable,
    guideRendered: false
  };
  state.activeReader = readerCtx;

  const bodyEl = $("#readerBody");
  if (bodyEl) {
    const descHtml = desc ? `<p class="dlg-desc">${desc}</p>` : "";
    const hasTasbihPresets = !nonActionable && TASBIH_ELIGIBLE_DEED_IDS.has(Number(merged.id));
    const deedTasbihHtml = hasTasbihPresets ? `<div id="readerTasbihLaunchSlot"></div>` : "";
    const sajdaDuasLinkHtml = renderSajdaDuasLinkHtml(merged);
    const sourcesAccordionHtml = renderSourcesAccordionHtml(merged);
    bodyEl.innerHTML = `
      ${descHtml}
      ${timingHtml}
      ${deedTasbihHtml}
      ${textBlock}
      ${shouldChunkArabic ? "" : `${afterZiyarahHtml}${sajdaDuasLinkHtml}${sourcesAccordionHtml}`}
    `;
    if (hasTasbihPresets) {
      const slotEl = bodyEl.querySelector ? bodyEl.querySelector("#readerTasbihLaunchSlot") : $("#readerTasbihLaunchSlot");
      mountDeedTasbihLaunchSlot(merged, slotEl, renderToken);
    }
    if (shouldChunkArabic) {
      const arabicBoxEl = bodyEl.querySelector ? bodyEl.querySelector("#readerArabicBox") : $("#readerArabicBox");
      const deferredTailHtml = `${afterZiyarahHtml}${sajdaDuasLinkHtml}${sourcesAccordionHtml}`;
      let deferredTailMounted = false;
      const mountDeferredTail = () => {
        if (deferredTailMounted || renderToken !== readerRenderToken || bodyEl.isConnected === false) return false;
        deferredTailMounted = true;
        if (deferredTailHtml) appendReaderArabicHtml(bodyEl, deferredTailHtml);
        bindReaderSourcesAccordion(bodyEl, { it, merged, itemId, preserveSourcesOpen });
        return true;
      };
      scheduleReaderArabicChunks(arabicBoxEl, arabicSegs, READER_ARABIC_CHUNK_SIZE, renderToken, mountDeferredTail);
    } else {
      bindReaderSourcesAccordion(bodyEl, { it, merged, itemId, preserveSourcesOpen });
    }
    const completeBtn = bodyEl.querySelector("#readerCompleteBtn");
    if (completeBtn) {
      completeBtn.onclick = () => {
        const liveDateKey = resolveReaderDateKey({
          explicitDayKey: state.activeReader?.explicitDayKey || validExplicitDayKey,
          dateObj: state.hijri
        }) || state.activeReader?.dateKey || dateKey || getCivilWorshipDayKey();
        if (state.activeReader && state.activeReader.dateKey !== liveDateKey) {
          state.activeReader.dateKey = liveDateKey;
        }
        const res = toggleItemCompleteAll(liveDateKey, itemId, totalSteps);
        syncReaderCompleteButton(res);
        syncProgressViews(liveDateKey);
        const msg = res.done ? `تم إتمام «${it.title}»` : `تم إلغاء إتمام «${it.title}»`;
        toast(msg);
      };
    }
  }

  const guideBtn = $("#readerGuideBtn");
  const guideTitle = $("#readerGuideTitle");
  const guideBody = $("#readerGuideBody");
  const guideIcon = "menu_book";
  const guideLabel = "إرشادات التحضير والأداء";
  const guideBtnAriaLabel = "الإرشادات، التحضير والأداء";
  if (guideBtn) {
    guideBtn.hidden = nonActionable;
    guideBtn.setAttribute("aria-label", guideBtnAriaLabel);
    guideBtn.setAttribute("title", guideLabel);
    setSvgIcon($(".ms", guideBtn), guideIcon);
  }
  if (guideTitle) {
    guideTitle.innerHTML = `${ic(guideIcon, "s18")}${guideLabel}`;
  }
  if (guideBody) {
    guideBody.innerHTML = "";
    const guideSheet = $("#readerGuideSheet");
    if (!nonActionable && guideSheet && !guideSheet.hidden) {
      ensureReaderGuideBodyRendered().catch(() => {});
    }
  }

  syncReaderSaveButton(merged);
  syncReaderAutoScrollUI();

  if (preservePosition) {
    flushPendingReaderArabicChunks();
    refreshReaderScrollMetrics();
    return;
  }

  if (hadScrollOffset) scrollReaderTo(0, "instant");
  const scrollTopBtn = getReaderUiEls().scrollTopBtn;
  if (scrollTopBtn) scrollTopBtn.hidden = true;
  resetReaderProgressUI();
  if (ensureReaderResizeObserver()) {
    syncReaderProgressFromObservedHeight();
  } else {
    scheduleReaderProgressUI();
  }
  showResumeChipIfEligible(merged);
}

function refreshActiveReaderOnVisible({ dateObj = state.hijri } = {}) {
  const active = state.activeReader;
  const rv = $("#readerView");
  if (!active || !active.item || !rv || rv.hidden) return false;
  const explicitDayKey = active.explicitDayKey || "";
  const nextDateKey = resolveReaderDateKey({ explicitDayKey, dateObj }) || active.dateKey;
  const item = active.item;
  const nonActionable = isNonActionable(item);

  if (nextDateKey === active.dateKey) {
    const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(active.dateKey, active.itemId);
    syncReaderCompleteButton(progress);
    syncReaderSaveButton(item);
    const colSheet = $("#readerCollectionSheet");
    if (colSheet && !colSheet.hidden) renderReaderCollectionSheetList();
    return true;
  }

  const savedRatio = captureReaderScrollRatio();
  const sourcesAcc = $("#readerSourcesAccordion");
  const sourcesWasOpen = Boolean(sourcesAcc && sourcesAcc.open);
  const bodyEl = $("#readerBody");

  const getFocusKey = el => {
    if (!el) return null;
    if (el.id) return `id:${el.id}`;
    if (el.matches?.(".reader-sources-summary") || el.closest?.("#readerSourcesAccordion")) return "sources-summary";
    return null;
  };
  const resolveTarget = (key, container) => {
    if (!key || !container?.querySelector) return null;
    if (key === "sources-summary") return container.querySelector("#readerSourcesAccordion > summary");
    return key.startsWith("id:") ? container.querySelector(`#${escapeIdSelector(key.slice(3))}`) : null;
  };

  preserveFocusAcrossRender(
    bodyEl,
    () => {
      renderReaderItemContent(item, null, nextDateKey, {
        preservePosition: true,
        preserveSourcesOpen: sourcesWasOpen,
        explicitDayKey
      });
    },
    {
      getFocusKey,
      resolveTarget,
      getFallbackTarget: container => (
        container?.querySelector?.("#readerCompleteBtn") ||
        container?.querySelector?.("#readerSourcesAccordion > summary") ||
        null
      )
    }
  );

  restoreReaderScrollRatio(savedRatio, scheduleReaderProgressUI);
  return true;
}

async function openItemReader(
  it,
  {
    dateObj = state.hijri,
    dayKey = "",
    prefetchedDetailPromise = null,
    prefetchedDetailController = null,
    prefetchedItemId = null
  } = {}
) {
  const resolved = resolveCanonicalItem(it);
  if (resolved) it = resolved;
  const canAdoptPrefetch = Boolean(
    prefetchedDetailPromise &&
    prefetchedDetailController &&
    prefetchedItemId === it.id &&
    !prefetchedDetailController.signal?.aborted
  );
  if (prefetchedDetailController && !canAdoptPrefetch) {
    prefetchedDetailController.abort();
  }
  const token = cancelModalRequest();
  closeHeaderPopovers();
  closeAllReaderPanels();
  resetReaderProgressUI();
  stopReaderAutoScroll({ silent: true });
  flushPendingReadingProgress();

  const rv = $("#readerView");
  if (!rv) {
    if (canAdoptPrefetch) prefetchedDetailController.abort();
    return;
  }

  const validDayKey = typeof dayKey === "string" && isValidHijriDateKey(dayKey) ? dayKey : "";
  const dateKey = resolveReaderDateKey({ explicitDayKey: validDayKey, dateObj });
  if (state.readerSepia) rv.setAttribute("data-reader-surface", "sepia");
  else rv.removeAttribute("data-reader-surface");
  const titleEl = $("#readerTitle");
  if (titleEl) titleEl.textContent = normalizeUiDigits(it.title);
  if (typeof document !== "undefined" && it.title) {
    document.title = `${normalizeUiDigits(it.title)} — إعمالي`;
  }
  state.activeReader = { dateKey, explicitDayKey: validDayKey, itemId: "m-" + it.id, title: normalizeUiDigits(it.title), item: it, totalSteps: 0, textLength: getItemReadingTextLength(it) };
  syncReaderSaveButton(it);
  hideResumeChip();

  rv.hidden = false;
  syncReaderAutoScrollUI();
  if (state.readerKeepAwake) {
    acquireReaderWakeLock();
  }

  if ("guide" in it || "arabic_text" in it) {
    if (canAdoptPrefetch) prefetchedDetailController.abort();
    renderReaderItemContent(it, null, dateKey, { explicitDayKey: validDayKey });
    return;
  }

  const cached = itemDetailCache.get(it.id);
  if (cached) {
    if (canAdoptPrefetch) prefetchedDetailController.abort();
    renderReaderItemContent(it, cached, dateKey, { explicitDayKey: validDayKey });
    return;
  }

  const desc = normalizeUiDigits(getItemDesc(it));
  const nonActionable = isNonActionable(it);
  const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, "m-" + it.id);
  const timingHtml = renderTimingSummaryHtml(it, { nonActionable, progress, allowComplete: isOpenedFromTimesPage() });
  $("#readerBody").innerHTML = `
    ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
    ${timingHtml}
    <div class="dlg-state" role="status" aria-live="polite">
      ${ic("hourglass_top", "s20")}
      <p class="dlg-state-text">جارٍ تحميل تفاصيل العمل...</p>
    </div>
  `;

  const controller = canAdoptPrefetch ? prefetchedDetailController : new AbortController();
  sharedRefs.modalAbortController = controller;

  try {
    const detail = await (canAdoptPrefetch ? prefetchedDetailPromise : fetchItemDetail(it.id, controller.signal));
    itemDetailCache.set(it.id, detail);
    if (token !== sharedRefs.modalRequestToken || rv.hidden) return;
    const renderDateKey = resolveReaderDateKey({
      explicitDayKey: validDayKey,
      dateObj: state.hijri || dateObj
    }) || dateKey;
    renderReaderItemContent(it, detail, renderDateKey, { explicitDayKey: validDayKey });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (token !== sharedRefs.modalRequestToken || rv.hidden) return;
    $("#readerBody").innerHTML = `
      ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
      ${timingHtml}
      <div class="dlg-state" role="alert">
        ${ic("cloud_off", "s20")}
        <p class="dlg-state-text">تعذر تحميل تفاصيل هذا العمل. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.</p>
        <p class="dlg-state-hint">تلميح: عند عودة الاتصال، يمكنك تحميل حزمة القراءة دون إنترنت من صفحة <a href="/settings#offlineLibraryCard">«الإعدادات»</a> لقراءة جميع الأعمال في أي وقت.</p>
        <button type="button" class="btn tonal sl" id="readerRetryBtn">${ic("refresh", "s18")}إعادة المحاولة</button>
      </div>
    `;
    const retryBtn = $("#readerRetryBtn");
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj, dayKey: validDayKey });
  } finally {
    if (sharedRefs.modalAbortController === controller) sharedRefs.modalAbortController = null;
  }
}

function closeAllReaderPanels() {
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
}

function resetTransientReaderUiOnLeave() {
  closeAllReaderPanels();
  readerPrepCheckedSteps.clear();
  const guideBody = $("#readerGuideBody");
  if (guideBody) {
    $$(".acc-item.open", guideBody).forEach(item => {
      item.classList.remove("open");
      const toggle = $(".acc-toggle", item);
      if (toggle) toggle.setAttribute("aria-expanded", "false");
    });
    const totalSteps = state.activeReader?.totalSteps || $$(".acc-item[data-step-index]", guideBody).length;
    if (totalSteps > 0) {
      syncReaderGuideChecklistUI(guideBody, totalSteps);
    }
  }
}

function navigateBackFromStandaloneReader() {
  if (typeof window === "undefined") return;
  let fromInApp = false;
  try {
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("mafatih_aml_from_app") === "1") {
      fromInApp = true;
      sessionStorage.removeItem("mafatih_aml_from_app");
    }
  } catch {}
  if (!fromInApp && typeof document !== "undefined" && document.referrer && window.location) {
    try {
      const refUrl = new URL(document.referrer);
      if (refUrl.origin === window.location.origin && !refUrl.pathname.endsWith("/aml.html") && !refUrl.pathname.endsWith("/aml")) {
        fromInApp = true;
      }
    } catch {}
  }
  if (fromInApp && typeof history !== "undefined" && history.length > 1 && typeof history.back === "function") {
    history.back();
    return;
  }
  if (window.location) {
    window.location.href = "/";
  }
}

function closeReader() {
  readerRenderToken += 1;
  cancelPendingReaderArabicChunks();
  flushPendingReadingProgress();
  cancelModalRequest();
  stopReaderAutoScroll({ silent: true });
  releaseReaderWakeLock();
  closeAllReaderPanels();
  navigateBackFromStandaloneReader();
}

function scheduleTrailingReadingProgressSave() {
  lastManualScrollTs = Date.now();
  if (readerScrollSaveTimer) return;
  const onTick = () => {
    const elapsed = Date.now() - lastManualScrollTs;
    if (elapsed >= READING_PROGRESS_DEBOUNCE_MS) {
      readerScrollSaveTimer = null;
      flushPendingReadingProgress();
    } else {
      readerScrollSaveTimer = setTimeout(onTick, READING_PROGRESS_DEBOUNCE_MS - elapsed);
    }
  };
  readerScrollSaveTimer = setTimeout(onTick, READING_PROGRESS_DEBOUNCE_MS);
}

function flushReaderScrollFrame() {
  readerScrollRafId = null;
  const scrollTop = getReaderScrollTop();
  const ctx = state.activeReader;
  const trackProgress = Boolean(ctx && ctx.item && ctx.textLength > READING_PROGRESS_MIN_CHARS);
  const maxScroll = trackProgress ? getReaderMaxScroll() : 0;

  if (scrollTop > 24) hideResumeChip();
  const shouldHideTopBtn = scrollTop <= 300;
  if (lastReaderScrollTopBtnHidden !== shouldHideTopBtn) {
    lastReaderScrollTopBtnHidden = shouldHideTopBtn;
    const scrollTopBtn = getReaderUiEls().scrollTopBtn;
    if (scrollTopBtn) {
      if (shouldHideTopBtn) {
        if (!scrollTopBtn.hidden) hideAndMoveFocus(scrollTopBtn, [$("#readerCompleteBtn"), $("#readerBackBtn"), $("#readerView")], { preventScroll: true });
      } else {
        setHiddenIfChanged(scrollTopBtn, false);
      }
    }
  }
  updateReaderProgressUI(scrollTop, maxScroll);
  if (!trackProgress || maxScroll <= 20) return;
  const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
  pendingReaderScrollState = {
    itemId: ctx.item.id,
    ratio,
    textLength: ctx.textLength
  };
  if (readerAutoScrollRunning) return;
  scheduleTrailingReadingProgressSave();
}

function handleReaderScroll() {
  if (typeof requestAnimationFrame !== "function") {
    flushReaderScrollFrame();
    return;
  }
  if (readerScrollRafId !== null) return;
  readerScrollRafId = requestAnimationFrame(flushReaderScrollFrame);
}

if (typeof window !== "undefined" && $("#readerView")) {
  window.addEventListener("scroll", handleReaderScroll, { passive: true });
  const pauseOnUserScroll = e => {
    if (e?.target?.closest?.("#readerHeader")) return;
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  };
  ["touchstart", "wheel", "pointerdown"].forEach(ev => {
    window.addEventListener(ev, pauseOnUserScroll, { passive: true });
  });
  window.addEventListener("resize", refreshReaderScrollMetrics, { passive: true });
  window.addEventListener("beforeprint", flushPendingReaderArabicChunks);
}

bindClick("#readerScrollTopBtn", () => {
  pauseReaderAutoScroll("user");
  scrollReaderTo(0, prefersReducedMotion() ? "instant" : "smooth");
  announceStatus("العودة إلى أعلى النص");
});
const readerTasbihFab = $("#readerTasbihFab");
if (readerTasbihFab) {
  readerTasbihFab.onclick = () => {
    pauseReaderAutoScroll();
    openTasbihModal({ triggerEl: readerTasbihFab });
  };
}
bindClick("#readerBackBtn", () => closeReader());
bindClick("#readerSaveBtn", () => handleReaderSaveClick());
bindClick("#readerShareBtn", () => shareActiveItem());
bindClick("#readerGuideBtn", () => openReaderGuideSheet());
bindModalWarmup($("#readerGuideBtn"), "guide");
bindClick("#readerAutoScrollBtn", () => toggleReaderAutoScroll());
bindClick("#readerResumeDismissBtn", () => hideResumeChip([$("#readerCompleteBtn"), $("#readerBackBtn"), $("#readerView")]));
bindClick("#readerGuideCloseBtn", () => closeReaderGuideSheet(true));
bindClick("#readerCollectionCloseBtn", () => closeReaderCollectionSheet(true));
{
  const bindReaderSheetDialog = (sel, onClose) => {
    const sheet = $(sel);
    if (!sheet) return;
    bindDialogBackdropDismiss(sheet, onClose);
    sheet.addEventListener("cancel", e => {
      e.preventDefault();
      onClose();
    });
  };
  bindReaderSheetDialog("#readerGuideSheet", () => closeReaderGuideSheet(true));
  bindReaderSheetDialog("#readerCollectionSheet", () => closeReaderCollectionSheet(true));
}

const newColInput = $("#readerNewColInput");
if (newColInput) newColInput.oninput = () => setReaderNewColError("");
const newColForm = $("#readerNewColForm");
if (newColForm) {
  newColForm.onsubmit = async e => {
    e.preventDefault();
    if (typeof coreHooks.createCollection !== "function") {
      await coreHooks.loadCollectionsPrefsModule?.();
    }
    const input = $("#readerNewColInput");
    const res = createCollection(input ? input.value : "");
    if (!res.ok) {
      const msg = getCollectionErrorMessage(res.reason);
      setReaderNewColError(msg);
      toast(msg);
      input?.focus?.();
      return;
    }
    setReaderNewColError("");
    if (input) input.value = "";
    const activeItem = state.activeReader && state.activeReader.item;
    if (activeItem) toggleItemInCollection(res.collection.id, activeItem.id);
    renderReaderCollectionSheetList();
    toast(`تم إنشاء «${res.collection.name}» وحفظ العمل فيها`);
    announceStatus(`تم إنشاء مجموعة ${res.collection.name}`);
  };
}

Object.assign(lazyHooks, {
  openItemReader,
  renderReaderItemContent,
  syncReaderSaveButton,
  syncReciteDockUI: syncReaderAutoScrollUI,
  acquireReaderWakeLock,
  releaseReaderWakeLock,
  pauseReaderAutoScroll,
  refreshReaderTextDisplay,
  refreshActiveReaderOnVisible
});

export {
  TASBIH_ELIGIBLE_DEED_IDS,
  buildDeedUrl,
  splitReaderArabicSegments,
  renderReaderArabicSegmentsHtml,
  flushPendingReaderArabicChunks,
  refreshReaderTextDisplay,
  closeReader,
  renderReaderItemContent,
  openItemReader,
  refreshActiveReaderOnVisible
};

// --- Page entry (aml.html) ---
function setPageTitle(title) {
  if (typeof document !== "undefined") document.title = title;
}

function setDeedDocumentTitle(item) {
  if (item?.title) setPageTitle(`${normalizeUiDigits(item.title)} — إعمالي`);
}

function renderMissingDeedState(notFound = false) {
  const titleEl = $("#readerTitle");
  const bodyEl = $("#readerBody");
  if (titleEl) {
    titleEl.textContent = notFound ? "العمل غير موجود" : "اختر عملاً للقراءة";
  }
  setPageTitle(notFound ? "إعمالي — العمل غير موجود" : "إعمالي — قراءة العمل");
  for (const id of ["#readerSaveBtn", "#readerShareBtn", "#readerGuideBtn", "#readerAutoScrollBtn"]) {
    const btn = $(id);
    if (btn) btn.hidden = true;
  }
  if (bodyEl) {
    bodyEl.innerHTML = `
      <div class="dlg-state" role="status" aria-live="polite">
        ${ic("menu_book", "s20")}
        <p class="dlg-state-text">${notFound ? "تعذر العثور على هذا العمل في فهرس إعمالي." : "لم يُحدَّد رقم عمل لعرضه في هذه الصفحة."}</p>
        <div class="aml-empty-actions">
          <a class="btn tonal sl" href="/calendar">تصفح جميع الأعمال</a>
          <a class="btn outlined sl" href="/">العودة إلى أوقات</a>
        </div>
      </div>
    `;
  }
}

const combinedChunkCache = new Map();

async function fetchCombinedChunk(bucket) {
  if (combinedChunkCache.has(bucket)) return combinedChunkCache.get(bucket);
  let prefetched = null;
  if (typeof window !== "undefined" && window.__amlChunkPrefetch) {
    const slot = window.__amlChunkPrefetch;
    window.__amlChunkPrefetch = null;
    if (Number(slot.bucket) === bucket && slot.promise) {
      prefetched = slot.promise;
    } else {
      try { slot.controller?.abort?.(); } catch {}
    }
  }
  try {
    const chunk = prefetched
      ? await prefetched
      : (typeof fetch === "function"
        ? await fetch(`./data/details/chunk_${bucket}.json`).then(r => (r?.ok ? r.json() : null))
        : null);
    if (chunk && typeof chunk === "object" && !Array.isArray(chunk)) {
      combinedChunkCache.set(bucket, chunk);
      return chunk;
    }
  } catch {}
  return null;
}

async function fetchCombinedDeedRecord(deedId) {
  const bucket = Math.floor(deedId / DETAIL_CHUNK_STEP);
  const chunk = await fetchCombinedChunk(bucket);
  const record = chunk && chunk[String(deedId)];
  if (record && typeof record === "object" && Number(record.id) === deedId) {
    return record;
  }
  return null;
}

function syncDeedUrlId(targetId, forceUpdate = false) {
  if (typeof window === "undefined" || !window.location || typeof URL !== "function" || typeof history?.replaceState !== "function") return;
  try {
    const url = new URL(window.location.href);
    const nextId = String(targetId);
    const hadLegacyDeed = url.searchParams.has("deed");
    const currentId = url.searchParams.get("id");
    if (forceUpdate ? (hadLegacyDeed || currentId !== nextId) : (hadLegacyDeed && !url.searchParams.has("id"))) {
      url.searchParams.delete("deed");
      url.searchParams.set("id", nextId);
      history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {}
}

async function resolveCanonicalDeed(initialItem, fetchNext = fetchCombinedDeedRecord) {
  let current = initialItem;
  if (!current || typeof current !== "object") return current;
  const visited = new Set();
  const startId = Number(current.id);
  if (Number.isInteger(startId) && startId > 0) visited.add(startId);
  while (current && typeof current === "object") {
    const canonicalId = Number(current.canonical_id);
    const currentId = Number(current.id);
    if (!Number.isInteger(canonicalId) || canonicalId <= 0 || canonicalId === currentId || visited.has(canonicalId)) {
      break;
    }
    visited.add(canonicalId);
    const nextBundle = await fetchNext(canonicalId);
    if (!nextBundle || typeof nextBundle !== "object") break;
    current = nextBundle;
  }
  return current;
}

function getRequestedDayKeyFromUrl() {
  if (typeof window === "undefined" || !window.location) return "";
  const params = new URLSearchParams(window.location.search || "");
  const raw = (params.get("dayKey") || "").trim();
  return isValidHijriDateKey(raw) ? raw : "";
}

async function loadRequestedDeed() {
  const deedId = getRequestedDeedIdFromUrl();
  if (deedId === null) {
    renderMissingDeedState(false);
    return;
  }
  const requestedDayKey = getRequestedDayKeyFromUrl();
  syncDeedUrlId(deedId, false);
  const deedCssReady = ensureDeedSharedCss();
  const bundle = await fetchCombinedDeedRecord(deedId);
  if (bundle) {
    const resolvedBundle = await resolveCanonicalDeed(bundle, fetchCombinedDeedRecord);
    const resolvedId = Number(resolvedBundle?.id) || deedId;
    if (resolvedId !== deedId) {
      syncDeedUrlId(resolvedId, true);
    }
    if (state.dataById instanceof Map) {
      state.dataById.set(resolvedId, resolvedBundle);
    }
    itemDetailCache.set(resolvedId, resolvedBundle);
    setDeedDocumentTitle(resolvedBundle);
    await deedCssReady;
    await openItemReader(resolvedBundle, { dateObj: state.hijri, dayKey: requestedDayKey, fromUrl: true });
    return;
  }
  let prefetchedDetailController = null;
  let prefetchedDetailPromise = null;
  if (typeof coreHooks.fetchItemDetail === "function") {
    prefetchedDetailController = new AbortController();
    prefetchedDetailPromise = coreHooks.fetchItemDetail(deedId, prefetchedDetailController.signal);
    prefetchedDetailPromise.catch(() => {});
  }
  const item = await resolveDeedByIdForUrl(deedId);
  if (!item) {
    prefetchedDetailController?.abort();
    renderMissingDeedState(true);
    return;
  }
  const resolvedItem = await resolveCanonicalDeed(item, async nextId => (
    (await fetchCombinedDeedRecord(nextId)) || (await resolveDeedByIdForUrl(nextId))
  ));
  const resolvedId = Number(resolvedItem?.id) || deedId;
  if (resolvedId !== deedId) {
    prefetchedDetailController?.abort();
    prefetchedDetailController = null;
    prefetchedDetailPromise = null;
    syncDeedUrlId(resolvedId, true);
    if (state.dataById instanceof Map) {
      state.dataById.set(resolvedId, resolvedItem);
    }
    if (typeof resolvedItem?.arabic_text === "string") {
      itemDetailCache.set(resolvedId, resolvedItem);
    }
  }
  setDeedDocumentTitle(resolvedItem);
  await deedCssReady;
  await openItemReader(resolvedItem, {
    dateObj: state.hijri,
    dayKey: requestedDayKey,
    fromUrl: true,
    prefetchedDetailPromise,
    prefetchedDetailController,
    prefetchedItemId: resolvedId
  });
}

if (typeof document !== "undefined" && document.body?.dataset?.page === "aml") {
  bootPage({
    pageId: "aml",
    catalogNeeds: { index: false, schedule: false, buckets: false, sources: true, timing: true },
    onRender() {
      loadRequestedDeed().catch(() => {
        renderMissingDeedState(true);
      });
    },
    onPageHide() {
      resetTransientReaderUiOnLeave();
    },
    onVisible({ persisted } = {}) {
      if (persisted) {
        resetTransientReaderUiOnLeave();
      }
      refreshActiveReaderOnVisible({ dateObj: state.hijri });
    }
  });
}
