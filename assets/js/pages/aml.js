// Page entry module: Standalone Deed Reader (aml.html).
import * as TasbihStateMod from "../tasbih-state.js";
import {
  $,
  $$,
  el,
  bindHooks,
  coreHooks,
  lazyHooks,
  sharedRefs,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  DEFAULT_COLLECTION_ID,
  FAVORITES_TAG,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_DEBOUNCE_MS,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  setFieldError,
  hideAndMoveFocus,
  formatArCount,
  stripArabicTashkeel,
  normalizeUiDigits,
  copyTextFallback,
  prefersReducedMotion,
  readLocalStorageJson,
  writeLocalStorageJson,
  notifyBackupDataChanged,
  syncSavedDeedMetaCache,
  DETAIL_CHUNK_STEP,
  focusElementSafely,
  syncDisclosureTrigger,
  preserveFocusAcrossRender,
  escapeAttrVal,
  escapeIdSelector,
  syncChecklistAccordionSteps,
  bindChecklistAccordionToggles,
  openNativeDialog,
  closeNativeDialog,
  bindDialogBackdropDismiss
} from "../state.js";
import { bootPage, getRequestedDeedIdFromUrl, resolveDeedByIdForUrl } from "../core-app.js";

const DEED_TASBIH_PRESETS = TasbihStateMod.DEED_TASBIH_PRESETS || {};
const TASBIH_PRESETS = TasbihStateMod.TASBIH_PRESETS || {};

const { itemDetailCache } = coreHooks;
const {
  toast,
  closeHeaderPopovers,
  getHijriDateKey,
  getItemProgress,
  toggleItemCompleteAll,
  syncProgressViews,
  isStructuralNote,
  isReferenceNote,
  isPendingTextPractice,
  getCanonicalShelf,
  hasArabicText,
  escapeHtml,
  getAccordionItems,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  cancelModalRequest,
  fetchItemDetail,
  renderProvenanceHtml,
  createCollection,
  toggleItemInCollection,
  normalizeReaderAutoScrollSpeed,
  isWakeLockSupported,
  openTasbihModal
} = bindHooks([
  "toast",
  "closeHeaderPopovers",
  "getHijriDateKey",
  "getItemProgress",
  "toggleItemCompleteAll",
  "syncProgressViews",
  "isStructuralNote",
  "isReferenceNote",
  "isPendingTextPractice",
  "getCanonicalShelf",
  "hasArabicText",
  "escapeHtml",
  "getAccordionItems",
  "buildAccordionHtml",
  "buildModalProgressBarHtml",
  "cancelModalRequest",
  "fetchItemDetail",
  "renderProvenanceHtml",
  "createCollection",
  "toggleItemInCollection",
  "normalizeReaderAutoScrollSpeed",
  "isWakeLockSupported"
], ["openTasbihModal"]);
const isItemInAnyCollection = itemId => {
  if (typeof coreHooks.isItemInAnyCollection === "function") return coreHooks.isItemInAnyCollection(itemId);
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  return ensureLightCollectionsLoaded().some(c => Array.isArray(c.items) && c.items.includes(num));
};
const hasCustomCollections = () => (typeof coreHooks.hasCustomCollections === "function"
  ? coreHooks.hasCustomCollections()
  : ensureLightCollectionsLoaded().some(c => c && !c.isDefault && c.id !== DEFAULT_COLLECTION_ID));
const getItemReadingTextLength = it => {
  if (typeof coreHooks.getItemReadingTextLength === "function") return coreHooks.getItemReadingTextLength(it);
  if (!it) return 0;
  const arabicLen = hasArabicText(it) ? it.arabic_text.trim().length : 0;
  const afterLen = typeof it.after_ziyarah === "string" ? it.after_ziyarah.trim().length : 0;
  return arabicLen + afterLen;
};
const recordReadingProgress = (itemId, ratio, textLength, now) => {
  if (typeof coreHooks.recordReadingProgress === "function") {
    return coreHooks.recordReadingProgress(itemId, ratio, textLength, now);
  }
  return coreHooks.loadCollectionsPrefsModule?.()
    .then(m => m?.recordReadingProgress?.(itemId, ratio, textLength, now))
    .catch(() => {});
};
const getSavedReadingProgress = itemId => {
  if (typeof coreHooks.getSavedReadingProgress === "function") return coreHooks.getSavedReadingProgress(itemId);
  const idStr = String(Number(itemId));
  if (!idStr || idStr === "NaN") return null;
  const raw = readLocalStorageJson(READING_PROGRESS_KEY, null, { plainObject: true });
  const entry = raw && raw[idStr];
  if (!entry || typeof entry !== "object") return null;
  const ratio = Number(entry.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.03 || ratio > 0.97) return null;
  return { ratio, updatedAt: Number(entry.updatedAt) || 0 };
};

function ensureLightCollectionsLoaded() {
  if (Array.isArray(state.collections) && state.collections.length > 0) return state.collections;
  const rawCols = readLocalStorageJson(COLLECTIONS_KEY, null);
  const rawBm = readLocalStorageJson(BOOKMARKS_KEY, []);
  const normList = arr => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const v of arr) {
      const n = Number(v);
      if (Number.isInteger(n) && n > 0 && !seen.has(n)) { seen.add(n); out.push(n); }
    }
    return out;
  };
  const bm = normList(rawBm);
  let fav = { id: DEFAULT_COLLECTION_ID, name: FAVORITES_TAG, isDefault: true, items: bm };
  const extras = [];
  if (Array.isArray(rawCols) && rawCols.length) {
    let foundFav = false;
    for (const entry of rawCols) {
      if (!entry || typeof entry !== "object") continue;
      const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
      if (isDef && !foundFav) {
        foundFav = true;
        fav = { id: DEFAULT_COLLECTION_ID, name: FAVORITES_TAG, isDefault: true, items: normList([...(entry.items || []), ...bm]) };
      } else if (!isDef && typeof entry.name === "string" && entry.name.trim()) {
        extras.push({ id: String(entry.id || `col-${extras.length + 1}`), name: entry.name.trim().slice(0, 40), isDefault: false, items: normList(entry.items) });
      }
    }
  }
  state.collections = [fav, ...extras];
  state.bookmarks = [...fav.items];
  return state.collections;
}

function toggleFavoriteDirectly(item) {
  const cols = ensureLightCollectionsLoaded();
  const fav = cols.find(c => c.id === DEFAULT_COLLECTION_ID) || cols[0];
  const num = Number(item.id);
  if (!fav || !Number.isInteger(num) || num <= 0) return { ok: false, saved: false };
  const idx = fav.items.indexOf(num);
  let saved = false;
  if (idx >= 0) {
    fav.items.splice(idx, 1);
  } else {
    fav.items.push(num);
    saved = true;
  }
  state.bookmarks = [...fav.items];
  writeLocalStorageJson(COLLECTIONS_KEY, cols);
  writeLocalStorageJson(BOOKMARKS_KEY, state.bookmarks);
  syncSavedDeedMetaCache({ items: [item] });
  notifyBackupDataChanged();
  syncReaderSaveButton(item);
  return { ok: true, saved, collection: fav };
}

function getNonGenericMain(it) {
  const main = typeof it?.main === "string" ? it.main.trim() : "";
  return main && main !== "عام" ? main : "";
}

function isNonActionable(it) {
  return isStructuralNote(it) || isReferenceNote(it);
}

function getMergedItem(it) {
  const cached = itemDetailCache.get(it.id);
  return cached ? { ...it, ...cached } : it;
}

function getItemDesc(it) {
  if (it && typeof it.about === "string" && it.about.trim()) return it.about.trim();
  const context = getNonGenericMain(it) || getCanonicalShelf(it);
  const itemType = it && typeof it.type === "string" ? it.type.trim() : "";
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

function getFadilaHeading(type) {
  return FADILA_HEADINGS[type] || "فضيلة هذا العمل";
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
  const merged = getMergedItem(it);
  if (isNonActionable(merged)) return [];
  const g = merged.guide || {};
  const steps = [];
  if (typeof merged.fadila === "string" && merged.fadila.trim()) {
    steps.push({ title: getFadilaHeading(merged.type), text: merged.fadila.trim() });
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

function invalidateReaderScrollMetrics() {
  cachedReaderMaxScroll = -1;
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
    (ew && ew.label_ar && ew.label_ar.trim())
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
  if (!container) return;
  const progText = $(".dlg-prog-text", container);
  if (progText) progText.textContent = `${readerPrepCheckedSteps.size}/${totalSteps}`;
  syncChecklistAccordionSteps(container, idx => readerPrepCheckedSteps.has(idx));
}

function bindReaderGuideChecklistHandlers(container, totalSteps) {
  if (!container) return;
  bindChecklistAccordionToggles(container);
  $$(".acc-check", container).forEach(btn => {
    btn.disabled = false;
    btn.removeAttribute("aria-disabled");
    btn.onclick = () => {
      const stepIndex = parseInt(btn.dataset.stepIndex, 10);
      if (Number.isNaN(stepIndex)) return;
      if (readerPrepCheckedSteps.has(stepIndex)) readerPrepCheckedSteps.delete(stepIndex);
      else readerPrepCheckedSteps.add(stepIndex);
      syncReaderGuideChecklistUI(container, totalSteps);
    };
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

function renderReaderArabicSegmentsHtml(text) {
  const segs = splitReaderArabicSegments(text);
  if (segs.length <= 1) return escapeHtml(text);
  let html = "";
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const cls = seg.cont ? "arabic-seg arabic-seg--cont" : "arabic-seg";
    html += `<p class="${cls}">${escapeHtml(seg.text)}</p>`;
  }
  return html;
}

function cancelRaf(id) {
  if (id !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(id);
  }
  return null;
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
  const box = $("#readerArabicBox");
  const afterBox = $(".after-ziyarah-text");
  if (!box && !afterBox) return;
  const savedRatio = captureReaderScrollRatio();
  if (box) box.innerHTML = renderReaderArabicSegmentsHtml(getDisplayedReaderArabic(item));
  if (afterBox) afterBox.textContent = getDisplayedAfterZiyarah(item);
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
    const res = typeof coreHooks.toggleItemInCollection === "function"
      ? toggleItemInCollection(DEFAULT_COLLECTION_ID, Number(item.id))
      : toggleFavoriteDirectly(item);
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
  await copyUrlWithFeedback(url);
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

function copyUrlWithFeedback(url) {
  return copyWithFeedback(url, "تم نسخ رابط العمل إلى الحافظة", "تعذر نسخ رابط العمل");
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
    await coreHooks.loadDeedModalModule?.();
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
    if (readerGuideRenderRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(readerGuideRenderRafId);
    }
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
  if (readerGuideRenderRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(readerGuideRenderRafId);
  }
  readerGuideRenderRafId = null;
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
      <span class="col-pick-count">${formatArCount(col.items.length, { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" })}</span>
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

function renderSourcesLoadingHtml() {
  return `
    <div class="dlg-state" role="status" aria-live="polite">
      ${ic("hourglass_top", "s20")}
      <p class="dlg-state-text">جارٍ تحميل المصادر والتخريج...</p>
    </div>
  `;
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

function renderDeedTasbihLaunchHtml(item) {
  if (!item || item.id == null) return "";
  const presetIds = DEED_TASBIH_PRESETS[Number(item.id)];
  if (!Array.isArray(presetIds) || !presetIds.length) return "";
  const valid = presetIds
    .filter(pid => typeof pid === "string" && Object.hasOwn(TASBIH_PRESETS, pid))
    .map(pid => TASBIH_PRESETS[pid]);
  if (!valid.length) return "";
  const btnsHtml = valid.map(preset => `
    <button type="button" class="btn tonal sl reader-tasbih-launch-btn" data-reader-tasbih-preset="${escapeHtml(preset.id)}">
      ${ic("tasbih", "s18")}
      <span>فتح في السبحة: ${escapeHtml(preset.name)}</span>
    </button>
  `).join("");
  return `<div class="reader-tasbih-launch-bar" id="readerTasbihLaunchBar" role="region" aria-label="تسبيح العمل">${btnsHtml}</div>`;
}

const SAJDA_SHUKR_EDUCATIONAL_IDS = new Set([435, 436, 437]);
const SAJDA_SHUKR_DUAS_ID = 438;

function renderSajdaDuasLinkHtml(item) {
  if (!item || !SAJDA_SHUKR_EDUCATIONAL_IDS.has(Number(item.id))) return "";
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

function renderReaderItemContent(it, detail, dateKey, { preservePosition = false, preserveSourcesOpen = false } = {}) {
  const hadScrollOffset = !preservePosition && getReaderScrollTop() > 0;
  if (!preservePosition) readerPrepCheckedSteps.clear();
  const merged = detail
    ? { ...it, ...detail, execution_window: it.execution_window || detail.execution_window }
    : it;
  const itemId = "m-" + it.id;
  const desc = normalizeUiDigits(getItemDesc(merged));
  const nonActionable = isNonActionable(merged);
  const steps = nonActionable ? [] : getItemSteps(merged);
  const rawPrepItems = nonActionable ? [] : getAccordionItems(steps, { includeWudu: true, wuduFirst: true });
  const totalSteps = rawPrepItems.length;
  const isEducationalProstration = SAJDA_SHUKR_EDUCATIONAL_IDS.has(Number(it.id));
  const allowComplete = isOpenedFromTimesPage() && !isEducationalProstration;
  const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const timingHtml = renderTimingSummaryHtml(merged, { nonActionable, progress, allowComplete });
  const arabicText = hasArabicText(merged) ? merged.arabic_text.trim() : "";
  const displayedArabic = getDisplayedReaderArabic(merged);
  const afterZiyarahText = getDisplayedAfterZiyarah(merged);
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h3 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h3><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";

  const textBlock = arabicText
    ? `<div class="arabic-box" id="readerArabicBox">${renderReaderArabicSegmentsHtml(displayedArabic)}</div>`
    : (nonActionable
      ? ""
      : `<div class="pending-text-notice" role="status">${ic("menu_book", "s18")}<span>النص العربي الكامل لهذا العمل قيد التحقيق والإضافة من المصادر المعتمدة، ولم يُدرج بعد.</span></div>`);

  const textLength = getItemReadingTextLength(merged);

  const readerCtx = {
    dateKey,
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
    const deedTasbihHtml = nonActionable ? "" : renderDeedTasbihLaunchHtml(merged);
    const sajdaDuasLinkHtml = renderSajdaDuasLinkHtml(merged);
    const sourcesAccordionHtml = renderSourcesAccordionHtml(merged);
    bodyEl.innerHTML = `
      ${descHtml}
      ${timingHtml}
      ${deedTasbihHtml}
      ${textBlock}
      ${afterZiyarahHtml}
      ${sajdaDuasLinkHtml}
      ${sourcesAccordionHtml}
    `;
    $$("[data-reader-tasbih-preset]", bodyEl).forEach(btn => {
      btn.onclick = () => {
        const pid = btn.dataset.readerTasbihPreset;
        if (pid) openTasbihModal({ presetId: pid, triggerEl: btn, autoCloseOnComplete: true });
      };
    });
    const sourcesAcc = bodyEl.querySelector("#readerSourcesAccordion");
    if (sourcesAcc && typeof sourcesAcc.addEventListener === "function") {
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
        provBox.innerHTML = renderSourcesLoadingHtml();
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
    const completeBtn = bodyEl.querySelector("#readerCompleteBtn");
    if (completeBtn) {
      completeBtn.onclick = () => {
        const liveDateKey = (state.hijri ? getHijriDateKey(state.hijri) : "") || state.activeReader?.dateKey || dateKey || coreHooks.getIslamicDayKey?.() || "";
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
    refreshReaderScrollMetrics();
    return;
  }

  if (hadScrollOffset) scrollReaderTo(0, "instant");
  const scrollTopBtn = getReaderUiEls().scrollTopBtn;
  if (scrollTopBtn) scrollTopBtn.hidden = true;
  resetReaderProgressUI();
  scheduleReaderProgressUI();
  showResumeChipIfEligible(merged);
}

function refreshActiveReaderOnVisible({ dateObj = state.hijri } = {}) {
  const active = state.activeReader;
  const rv = $("#readerView");
  if (!active || !active.item || !rv || rv.hidden) return false;
  const nextDateKey = getHijriDateKey(dateObj || state.hijri);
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
        preserveSourcesOpen: sourcesWasOpen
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
    prefetchedDetailPromise = null,
    prefetchedDetailController = null,
    prefetchedItemId = null
  } = {}
) {
  const resolved = typeof coreHooks.resolveCanonicalItem === "function" ? coreHooks.resolveCanonicalItem(it) : it;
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

  const dateKey = getHijriDateKey(dateObj || state.hijri) || (isOpenedFromTimesPage() ? coreHooks.getIslamicDayKey?.() || "" : "");
  if (state.readerSepia) rv.setAttribute("data-reader-surface", "sepia");
  else rv.removeAttribute("data-reader-surface");
  const titleEl = $("#readerTitle");
  if (titleEl) titleEl.textContent = normalizeUiDigits(it.title);
  if (typeof document !== "undefined" && it.title) {
    document.title = `${normalizeUiDigits(it.title)} — مفاتيح الجنان`;
  }
  state.activeReader = { dateKey, itemId: "m-" + it.id, title: normalizeUiDigits(it.title), item: it, totalSteps: 0, textLength: getItemReadingTextLength(it) };
  syncReaderSaveButton(it);
  hideResumeChip();

  rv.hidden = false;
  syncReaderAutoScrollUI();
  if (state.readerKeepAwake) {
    acquireReaderWakeLock();
  }

  if ("guide" in it || "arabic_text" in it) {
    if (canAdoptPrefetch) prefetchedDetailController.abort();
    renderReaderItemContent(it, null, dateKey);
    return;
  }

  const cached = itemDetailCache.get(it.id);
  if (cached) {
    if (canAdoptPrefetch) prefetchedDetailController.abort();
    renderReaderItemContent(it, cached, dateKey);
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
  const initialHijriKey = state.hijri ? getHijriDateKey(state.hijri) : "";

  try {
    const detail = await (canAdoptPrefetch ? prefetchedDetailPromise : fetchItemDetail(it.id, controller.signal));
    itemDetailCache.set(it.id, detail);
    if (token !== sharedRefs.modalRequestToken || rv.hidden) return;
    const currentHijriKey = state.hijri ? getHijriDateKey(state.hijri) : "";
    const renderDateKey = (currentHijriKey && currentHijriKey !== initialHijriKey) ? currentHijriKey : dateKey;
    renderReaderItemContent(it, detail, renderDateKey);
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
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj });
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
    if (scrollTopBtn && scrollTopBtn.hidden !== shouldHideTopBtn) {
      if (shouldHideTopBtn) {
        hideAndMoveFocus(scrollTopBtn, [$("#readerCompleteBtn"), $("#readerBackBtn"), $("#readerView")], { preventScroll: true });
      } else {
        scrollTopBtn.hidden = false;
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
}

const bindClick = (sel, fn) => {
  const el = $(sel);
  if (el) el.onclick = fn;
};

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
coreHooks.bindModalWarmup?.($("#readerGuideBtn"), "guide");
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
      const msg = res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة";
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
  buildDeedUrl,
  splitReaderArabicSegments,
  renderReaderArabicSegmentsHtml,
  renderReaderItemContent,
  openItemReader,
  refreshActiveReaderOnVisible,
  resetTransientReaderUiOnLeave
};

// --- Page entry (aml.html) ---
function setPageTitle(title) {
  if (typeof document !== "undefined") document.title = title;
}

function setDeedDocumentTitle(item) {
  if (item?.title) setPageTitle(`${normalizeUiDigits(item.title)} — مفاتيح الجنان`);
}

function renderMissingDeedState(notFound = false) {
  const titleEl = $("#readerTitle");
  const bodyEl = $("#readerBody");
  if (titleEl) {
    titleEl.textContent = notFound ? "العمل غير موجود" : "اختر عملاً للقراءة";
  }
  setPageTitle(notFound ? "مفاتيح الجنان — العمل غير موجود" : "مفاتيح الجنان — قراءة العمل");
  for (const id of ["#readerSaveBtn", "#readerShareBtn", "#readerGuideBtn", "#readerAutoScrollBtn"]) {
    const btn = $(id);
    if (btn) btn.hidden = true;
  }
  if (bodyEl) {
    bodyEl.innerHTML = `
      <div class="dlg-state" role="status" aria-live="polite">
        ${ic("menu_book", "s20")}
        <p class="dlg-state-text">${notFound ? "تعذر العثور على هذا العمل في فهرس مفاتيح الجنان." : "لم يُحدَّد رقم عمل لعرضه في هذه الصفحة."}</p>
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

async function loadRequestedDeed() {
  const deedId = getRequestedDeedIdFromUrl();
  if (deedId === null) {
    renderMissingDeedState(false);
    return;
  }
  syncDeedUrlId(deedId, false);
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
    coreHooks.itemDetailCache?.set(resolvedId, resolvedBundle);
    setDeedDocumentTitle(resolvedBundle);
    await openItemReader(resolvedBundle, { dateObj: state.hijri, fromUrl: true });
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
      coreHooks.itemDetailCache?.set(resolvedId, resolvedItem);
    }
  }
  setDeedDocumentTitle(resolvedItem);
  await openItemReader(resolvedItem, {
    dateObj: state.hijri,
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
