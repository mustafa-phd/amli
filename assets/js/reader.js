// Standalone Deed Reader module (aml.html)

import * as SharedShellMod from "./shared-shell.js";
import { preserveFocusAcrossRender } from "./shared-shell.js";

function focusElementSafely(el) {
  if (typeof SharedShellMod.focusElementSafely === "function") {
    return SharedShellMod.focusElementSafely(el);
  }
  if (!el || el.hidden || el.disabled || typeof el.focus !== "function") return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  return true;
}

function syncDisclosureTrigger(el, options = {}) {
  if (typeof SharedShellMod.syncDisclosureTrigger === "function") {
    return SharedShellMod.syncDisclosureTrigger(el, options);
  }
  if (!el) return false;
  const { targetId = "", expanded = false, canExpand = true, haspopup } = options || {};
  const targetExists = Boolean(targetId && typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById(targetId));
  const active = Boolean(canExpand && targetExists);
  if (active) {
    el.setAttribute("aria-controls", targetId);
    el.setAttribute("aria-expanded", String(Boolean(expanded)));
  } else {
    el.removeAttribute("aria-controls");
    el.removeAttribute("aria-expanded");
  }
  if (haspopup !== undefined) {
    if (haspopup) el.setAttribute("aria-haspopup", String(haspopup));
    else el.removeAttribute("aria-haspopup");
  }
  return active;
}
import {
  $,
  coreHooks,
  lazyHooks,
  sharedRefs,
  DEFAULT_COLLECTION_ID,
  FAVORITES_TAG,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_DEBOUNCE_MS,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  formatArCount,
  normalizeUiDigits,
  copyTextFallback,
  prefersReducedMotion
} from "./state.js";

const { itemDetailCache } = coreHooks;
const toast = (...args) => coreHooks.toast(...args);
const closeHeaderPopovers = (...args) => coreHooks.closeHeaderPopovers(...args);
const getHijriDateKey = (...args) => coreHooks.getHijriDateKey(...args);
const getItemProgress = (...args) => coreHooks.getItemProgress(...args);
const toggleItemCompleteAll = (...args) => coreHooks.toggleItemCompleteAll(...args);
const syncProgressViews = (...args) => coreHooks.syncProgressViews(...args);
const syncModalProgressUI = (...args) => coreHooks.syncModalProgressUI(...args);
const isStructuralNote = (...args) => coreHooks.isStructuralNote(...args);
const isReferenceNote = (...args) => coreHooks.isReferenceNote(...args);
const isPendingTextPractice = (...args) => coreHooks.isPendingTextPractice(...args);
const getCanonicalShelf = (...args) => coreHooks.getCanonicalShelf(...args);
const hasArabicText = (...args) => coreHooks.hasArabicText(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const shouldIncludeWuduForItem = (...args) => coreHooks.shouldIncludeWuduForItem(...args);
const getAccordionItems = (...args) => coreHooks.getAccordionItems(...args);
const buildAccordionHtml = (...args) => coreHooks.buildAccordionHtml(...args);
const buildModalProgressBarHtml = (...args) => coreHooks.buildModalProgressBarHtml(...args);
const bindModalChecklistHandlers = (...args) => coreHooks.bindModalChecklistHandlers(...args);
const setBackgroundInert = (...args) => coreHooks.setBackgroundInert(...args);
const isAnyOverlayOpen = (...args) => coreHooks.isAnyOverlayOpen(...args);
const cancelModalRequest = (...args) => coreHooks.cancelModalRequest(...args);
const fetchItemDetail = (...args) => coreHooks.fetchItemDetail(...args);
const renderProvenanceHtml = (...args) => coreHooks.renderProvenanceHtml(...args);
const renderOptionalWuduHtml = (...args) => coreHooks.renderOptionalWuduHtml(...args);
const bindOptionalWuduHandlers = (...args) => coreHooks.bindOptionalWuduHandlers(...args);
const isItemInAnyCollection = (...args) => coreHooks.isItemInAnyCollection(...args);
const hasCustomCollections = () => (typeof coreHooks.hasCustomCollections === "function"
  ? coreHooks.hasCustomCollections()
  : (state.collections || []).some(c => c && !c.isDefault && c.id !== DEFAULT_COLLECTION_ID));
const createCollection = (...args) => coreHooks.createCollection(...args);
const toggleItemInCollection = (...args) => coreHooks.toggleItemInCollection(...args);
const getItemReadingTextLength = (...args) => coreHooks.getItemReadingTextLength(...args);
const recordReadingProgress = (...args) => coreHooks.recordReadingProgress(...args);
const getSavedReadingProgress = (...args) => coreHooks.getSavedReadingProgress(...args);
const recordRecentRead = (...args) => coreHooks.recordRecentRead(...args);
const normalizeReaderAutoScrollSpeed = (...args) => coreHooks.normalizeReaderAutoScrollSpeed(...args);
const isWakeLockSupported = (...args) => coreHooks.isWakeLockSupported(...args);
const openTasbihModal = (...args) => coreHooks.openTasbihModal?.(...args);

const RECURRENCE_LABELS_AR = {
  daily: "يومي",
  weekly: "أسبوعي",
  monthly: "شهري",
  annual: "سنوي",
  anytime: "في كل وقت"
};

function getMergedItem(it) {
  const cached = itemDetailCache.get(it.id);
  return cached ? { ...it, ...cached } : it;
}

function getItemDesc(it) {
  if (it && typeof it.about === "string" && it.about.trim()) return it.about.trim();
  const mainText = it && typeof it.main === "string" && it.main.trim() && it.main.trim() !== "عام"
    ? it.main.trim()
    : "";
  const context = mainText || getCanonicalShelf(it);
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
  if (isStructuralNote(merged) || isReferenceNote(merged)) return [];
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
  const rel = idStr ? `aml.html?id=${encodeURIComponent(idStr)}` : "aml.html";
  if (typeof window !== "undefined" && window.location && typeof URL === "function") {
    try {
      return new URL(rel, window.location.href).toString();
    } catch {}
  }
  return rel;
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

function scrollReaderTo(top, behavior = "auto") {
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

function renderTimingSummaryHtml(item, { nonActionable = true, progress = { done: false, steps: [] } } = {}) {
  const sidecarEw = (state.timingWindows && item && item.id != null)
    ? state.timingWindows[String(item.id)]
    : null;
  const ew = (item && item.execution_window) || sidecarEw || null;
  const recLabel = (ew && RECURRENCE_LABELS_AR[ew.recurrence]) || (item.temporal || "توقيت العمل");
  const mainLabel = normalizeUiDigits(
    (ew && ew.label_ar && ew.label_ar.trim())
      || [item.temporal, item.subtemporal].filter(Boolean).join(" • ")
      || "في أي وقت"
  );
  const scopeParts = [];
  if (item.temporal && item.temporal.trim()) scopeParts.push(item.temporal.trim());
  if (item.subtemporal && item.subtemporal.trim() && item.subtemporal.trim() !== item.temporal) {
    scopeParts.push(item.subtemporal.trim());
  }
  if (!nonActionable && recLabel && !scopeParts.includes(recLabel)) {
    scopeParts.unshift(recLabel);
  }
  const shelfLabel = getCanonicalShelf(item);
  const mainText = item && typeof item.main === "string" && item.main.trim() && item.main.trim() !== "عام"
    ? item.main.trim()
    : "";
  const facetLabel = mainText && mainText !== shelfLabel
    ? `${shelfLabel} — ${mainText}`
    : shelfLabel;
  const done = Boolean(progress && progress.done);
  const headEndHtml = nonActionable
    ? `<span class="timing-pill">${escapeHtml(recLabel)}</span>`
    : `<button type="button" class="reader-complete-btn sl${done ? " is-done" : ""}" id="readerCompleteBtn" aria-pressed="${String(done)}">
        ${ic(done ? "check_circle-fill" : "check_circle", "s18")}
        <span class="reader-complete-label">${done ? "اكتمل" : "إكمال العمل"}</span>
      </button>`;

  return `
    <section class="timing-box" aria-label="وقت العمل وتكراره">
      <div class="timing-head">
        <h2 class="timing-title">${ic("schedule", "s16")}وقت العمل وتكراره</h2>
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

let readerSheetTriggerEl = null;
let readerScrollSaveTimer = null;
let lastManualScrollTs = 0;
let pendingReaderScrollState = null;
let readerProgressRafId = null;
let readerScrollRafId = null;
let readerHeaderHeightRafId = null;
let lastReaderProgressHidden = null;
let lastReaderProgressPct = -1;
let lastReaderProgressTextTs = 0;
let lastReaderProgressTransform = "";
let lastReaderScrollTopBtnHidden = null;
const readerUiEls = {
  bar: null,
  fill: null,
  pctEl: null,
  scrollTopBtn: null,
  resumeChip: null
};
const READER_AUTOSCROLL_TEXT_THROTTLE_MS = 250;

function getReaderUiEls(refresh = false) {
  if (refresh || !readerUiEls.bar) readerUiEls.bar = $("#readerProgressBar");
  if (refresh || !readerUiEls.fill) readerUiEls.fill = $("#readerProgressFill");
  if (refresh || !readerUiEls.pctEl) readerUiEls.pctEl = $("#readerProgressPct");
  if (refresh || !readerUiEls.scrollTopBtn) readerUiEls.scrollTopBtn = $("#readerScrollTopBtn");
  if (refresh || !readerUiEls.resumeChip) readerUiEls.resumeChip = $("#readerResumeChip");
  return readerUiEls;
}

function stripArabicTashkeel(text) {
  return String(text || "").replace(/[\u064B-\u065F\u0670]/g, "");
}

let cachedStrippedRaw = "";
let cachedStrippedText = "";
let cachedSegmentsSource = "";
let cachedSegmentsList = [];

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

function splitReaderArabicSegments(text) {
  if (!text) return [];
  if (cachedSegmentsSource === text) return cachedSegmentsList;
  const paragraphs = text.split(/\n{2,}/);
  const segs = [];
  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    if (!para) continue;
    if (para.length <= READER_SEG_MAX_CHARS) {
      segs.push(para);
      continue;
    }
    const lines = para.split("\n");
    let buf = "";
    for (let l = 0; l < lines.length; l++) {
      const line = lines[l];
      if (!buf) {
        buf = line;
      } else if (buf.length + 1 + line.length <= READER_SEG_MAX_CHARS) {
        buf += "\n" + line;
      } else {
        segs.push(buf);
        buf = line;
      }
    }
    if (buf) segs.push(buf);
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
    html += `<p class="arabic-seg" data-seg-idx="${i}">${escapeHtml(segs[i])}</p>`;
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
  readerProgressRafId = requestAnimationFrame(updateReaderProgressUI);
}

function refreshReaderTextDisplay() {
  const item = state.activeReader && state.activeReader.item;
  const box = $("#readerArabicBox");
  if (!item || !box) return;
  let savedRatio = 0;
  const currentTop = getReaderScrollTop();
  if (currentTop > 0) {
    const maxBefore = getReaderMaxScroll();
    if (maxBefore > 0) savedRatio = currentTop / maxBefore;
  }
  const displayed = getDisplayedReaderArabic(item);
  box.innerHTML = renderReaderArabicSegmentsHtml(displayed);
  invalidateReaderScrollMetrics();
  if (savedRatio > 0) {
    const restoreScroll = () => {
      const maxAfter = getReaderMaxScroll({ forceRefresh: true });
      scrollReaderTo(savedRatio * maxAfter, "auto");
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(restoreScroll);
    } else {
      restoreScroll();
    }
  }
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
}

function handleReaderSaveClick() {
  const item = state.activeReader && state.activeReader.item;
  if (!item) return;
  if (!hasCustomCollections()) {
    const res = toggleItemInCollection(DEFAULT_COLLECTION_ID, Number(item.id));
    if (res && res.ok) {
      const colName = (res.collection && res.collection.name) || FAVORITES_TAG;
      const msg = res.saved
        ? `تم الحفظ في «${colName}»`
        : `تمت الإزالة من «${colName}»`;
      toast(msg);
      announceStatus(msg);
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
      announceStatus("تمت مشاركة رابط العمل بنجاح");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  await copyUrlWithFeedback(url);
}

async function copyUrlWithFeedback(url) {
  try {
    const copied = await copyTextFallback(url);
    if (copied) {
      toast("تم نسخ رابط العمل إلى الحافظة");
      announceStatus("تم نسخ رابط العمل إلى الحافظة");
    } else {
      toast("تعذر نسخ رابط العمل");
    }
  } catch {
    toast("تعذر نسخ رابط العمل");
  }
}

async function copyTextWithFeedback(text) {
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

let readerWakeLockSentinel = null;
let readerWakeLockRequestId = 0;
let readerAutoScrollRunning = false;
let readerAutoScrollRafId = null;
let readerAutoScrollLastTs = 0;
let readerAutoScrollCarry = 0;

async function acquireReaderWakeLock() {
  if (!state.readerKeepAwake) {
    await releaseReaderWakeLock();
    return false;
  }
  const rv = $("#readerView");
  if (rv && rv.hidden) return false;
  if (typeof document !== "undefined" && document.hidden) return false;
  if (!isWakeLockSupported()) return false;
  if (readerWakeLockSentinel && !readerWakeLockSentinel.released) return true;
  const reqId = ++readerWakeLockRequestId;
  try {
    const sentinel = await navigator.wakeLock.request("screen");
    if (!sentinel) return false;
    const rvNow = $("#readerView");
    const stillOpen = !(rvNow && rvNow.hidden) && !(typeof document !== "undefined" && document.hidden);
    if (reqId !== readerWakeLockRequestId || !state.readerKeepAwake || !stillOpen) {
      if (typeof sentinel.release === "function") {
        try { await sentinel.release(); } catch {}
      }
      return false;
    }
    readerWakeLockSentinel = sentinel;
    if (typeof sentinel.addEventListener === "function") {
      sentinel.addEventListener("release", () => {
        if (readerWakeLockSentinel === sentinel) {
          readerWakeLockSentinel = null;
        }
      }, { once: true });
    }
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
  if (sentinel && typeof sentinel.release === "function") {
    try {
      await sentinel.release();
    } catch {}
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
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  if (reason === "user") {
    announceStatus("تم إيقاف التمرير التلقائي مؤقتاً");
  }
  return true;
}

function stepReaderAutoScroll(ts) {
  if (!readerAutoScrollRunning) return;
  const rv = $("#readerView");
  if (prefersReducedMotion() || (rv && rv.hidden)) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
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
    scrollReaderTo(reachedBottom ? maxScroll : nextTop, "auto");
    if (reachedBottom) {
      stopReaderAutoScroll({ reachedEnd: true, reason: "bottom" });
      return;
    }
  }
  readerAutoScrollRafId = requestAnimationFrame(stepReaderAutoScroll);
}

function startReaderAutoScroll() {
  if (prefersReducedMotion()) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
    toast("التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
    announceStatus("التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
    return false;
  }
  const rv = $("#readerView");
  if (rv && rv.hidden) return false;
  const maxScroll = getReaderMaxScroll({ forceRefresh: true });
  if (maxScroll <= 1 || getReaderScrollTop() >= maxScroll - 1) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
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

function syncReaderHeaderHeight() {
  readerHeaderHeightRafId = null;
  const rv = $("#readerView");
  const hdr = $("#readerHeader");
  if (!rv || !hdr || rv.hidden) return;
  const h = Math.ceil(hdr.getBoundingClientRect().height);
  if (h > 0) rv.style.setProperty("--reader-header-h", `${h}px`);
}

function scheduleReaderHeaderHeightSync() {
  if (typeof requestAnimationFrame !== "function") {
    syncReaderHeaderHeight();
    return;
  }
  if (readerHeaderHeightRafId !== null) return;
  readerHeaderHeightRafId = requestAnimationFrame(syncReaderHeaderHeight);
}

function setReaderSiblingsInert(isInert) {
  ["#readerHeader", "#readerScroll", "#readerTasbihFab", "#readerScrollTopBtn"].forEach(sel => {
    const el = $(sel);
    if (el) el.inert = Boolean(isInert);
  });
}

function isAnyReaderSheetOpen() {
  const guide = $("#readerGuideSheet");
  const col = $("#readerCollectionSheet");
  return Boolean((guide && !guide.hidden) || (col && !col.hidden));
}

function openReaderGuideSheet() {
  const sheet = $("#readerGuideSheet");
  if (!sheet) return;
  closeReaderCollectionSheet(false);
  pauseReaderAutoScroll();
  readerSheetTriggerEl = $("#readerGuideBtn");
  setReaderSiblingsInert(true);
  sheet.hidden = false;
  const closeBtn = $("#readerGuideCloseBtn") || $("#readerGuideDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderSheet(sheetSel, fallbackBtnSel, restoreFocus = true, beforeHide = null) {
  const sheet = $(sheetSel);
  if (!sheet || sheet.hidden) return;
  if (beforeHide) beforeHide();
  sheet.hidden = true;
  if (!isAnyReaderSheetOpen()) {
    setReaderSiblingsInert(false);
  }
  const target = readerSheetTriggerEl || $(fallbackBtnSel);
  readerSheetTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus();
}

function closeReaderGuideSheet(restoreFocus = true) {
  closeReaderSheet("#readerGuideSheet", "#readerGuideBtn", restoreFocus);
}

function renderReaderCollectionSheetList() {
  const list = $("#readerCollectionList");
  const item = state.activeReader && state.activeReader.item;
  if (!list || !item) return;
  const itemId = Number(item.id);
  const escapeAttrVal = val => (typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(String(val))
    : String(val).replace(/["\\]/g, "\\$&"));
  preserveFocusAcrossRender(
    list,
    () => {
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
            announceStatus(msg);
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
  const errEl = $("#readerNewColError");
  const input = $("#readerNewColInput");
  if (errEl) {
    errEl.textContent = msg;
    errEl.hidden = !msg;
  }
  if (input) {
    if (msg) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", "readerNewColError");
    } else {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
  }
}

function openReaderCollectionSheet() {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || !state.activeReader || !state.activeReader.item) return;
  closeReaderGuideSheet(false);
  pauseReaderAutoScroll();
  setReaderNewColError("");
  readerSheetTriggerEl = $("#readerSaveBtn");
  renderReaderCollectionSheetList();
  setReaderSiblingsInert(true);
  sheet.hidden = false;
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
  const targets = fallbackTargets || [$("#readerCopyBtn"), $("#readerBackBtn"), $("#readerView")];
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
    scrollReaderTo(saved.ratio * maxScroll, prefersReducedMotion() ? "auto" : "smooth");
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

function renderSourcesAccordionHtml(merged) {
  const provenanceHtml = renderProvenanceHtml(merged);
  const bodyHtml = provenanceHtml || `<div class="prov-box"></div>`;
  return `
    <details class="reader-sources-accordion" id="readerSourcesAccordion">
      <summary class="reader-sources-summary">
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
  const merged = detail
    ? { ...it, ...detail, execution_window: it.execution_window || detail.execution_window }
    : it;
  const itemId = "m-" + it.id;
  const desc = normalizeUiDigits(getItemDesc(merged));
  const nonActionable = isStructuralNote(merged) || isReferenceNote(merged);
  const steps = nonActionable ? [] : getItemSteps(merged);
  const includeWudu = !nonActionable && shouldIncludeWuduForItem(merged);
  const rawPrepItems = nonActionable ? [] : getAccordionItems(steps, { includeWudu });
  const totalSteps = rawPrepItems.length;
  const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const timingHtml = renderTimingSummaryHtml(merged, { nonActionable, progress });
  const arabicText = hasArabicText(merged) ? merged.arabic_text.trim() : "";
  const displayedArabic = getDisplayedReaderArabic(merged);
  const afterZiyarahText = typeof merged.after_ziyarah === "string" ? normalizeUiDigits(merged.after_ziyarah.trim()) : "";
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h3 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h3><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";

  const textBlock = arabicText
    ? `<div class="reader-arabic-wrap">
        <div class="reader-arabic-actions">
          <button type="button" class="btn tonal sl reader-copy-btn" id="readerCopyBtn" aria-label="نسخ النص العربي">
            ${ic("content_copy", "s18")}<span>نسخ النص</span>
          </button>
        </div>
        <div class="arabic-box" id="readerArabicBox">${renderReaderArabicSegmentsHtml(displayedArabic)}</div>
      </div>`
    : (nonActionable
      ? ""
      : `<div class="pending-text-notice" role="status">${ic("menu_book", "s18")}<span>النص العربي الكامل لهذا العمل قيد التحقيق والإضافة من المصادر المعتمدة، ولم يُدرج بعد.</span></div>`);

  const textLength = getItemReadingTextLength(merged);

  const readerCtx = { dateKey, itemId, title: it.title, item: merged, totalSteps, textLength };
  state.activeReader = readerCtx;

  const bodyEl = $("#readerBody");
  if (bodyEl) {
    const descHtml = desc ? `<p class="dlg-desc">${desc}</p>` : "";
    const sourcesAccordionHtml = renderSourcesAccordionHtml(merged);
    bodyEl.innerHTML = `
      ${descHtml}
      ${timingHtml}
      ${textBlock}
      ${afterZiyarahHtml}
      ${sourcesAccordionHtml}
    `;
    const copyBtn = bodyEl.querySelector("#readerCopyBtn");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const activeItem = state.activeReader && state.activeReader.item;
        const textToCopy = getDisplayedReaderArabic(activeItem || merged);
        if (!textToCopy) return;
        await copyTextWithFeedback(textToCopy);
      };
    }
    const sourcesAcc = bodyEl.querySelector("#readerSourcesAccordion");
    if (sourcesAcc && typeof sourcesAcc.addEventListener === "function") {
      const loadDeferredSources = ({ fromRetry = false } = {}) => {
        if (!sourcesAcc.isConnected || !state.activeReader || state.activeReader.itemId !== itemId) return;
        const provBox = sourcesAcc.querySelector(".prov-box");
        if (!provBox || typeof coreHooks.loadProvenancePopoverModule !== "function") return;
        const startActive = typeof document !== "undefined" ? document.activeElement : null;
        const startedInProv = fromRetry || Boolean(startActive && typeof provBox.contains === "function" && provBox.contains(startActive));
        provBox.setAttribute("aria-busy", "true");
        provBox.innerHTML = renderSourcesLoadingHtml();
        invalidateReaderScrollMetrics();
        scheduleReaderProgressUI();
        coreHooks.loadProvenancePopoverModule()
          .then(mod => {
            if (!sourcesAcc.isConnected || !state.activeReader || state.activeReader.itemId !== itemId) return;
            const activeEl = typeof document !== "undefined" ? document.activeElement : null;
            const currentProv = sourcesAcc.querySelector(".prov-box");
            const activeInProv = Boolean(activeEl && currentProv && typeof currentProv.contains === "function" && currentProv.contains(activeEl));
            const focusDropped = !activeEl || activeEl === document.body || activeEl === document.documentElement;
            if (mod && typeof mod.refreshActiveProvenanceSection === "function") {
              mod.refreshActiveProvenanceSection();
            }
            announceStatus("تم تحميل المصادر والتخريج");
            invalidateReaderScrollMetrics();
            scheduleReaderProgressUI();
            if (activeInProv || (startedInProv && focusDropped)) {
              focusElementSafely(sourcesAcc.querySelector("summary"));
            }
          })
          .catch(() => {
            if (!sourcesAcc.isConnected || !state.activeReader || state.activeReader.itemId !== itemId) return;
            const currentProv = sourcesAcc.querySelector(".prov-box");
            if (!currentProv) return;
            currentProv.removeAttribute("aria-busy");
            currentProv.innerHTML = renderSourcesErrorHtml();
            announceStatus("تعذر تحميل المصادر والتخريج");
            const retryBtn = currentProv.querySelector("#readerSourcesRetryBtn");
            if (retryBtn) {
              retryBtn.onclick = () => loadDeferredSources({ fromRetry: true });
            }
            invalidateReaderScrollMetrics();
            scheduleReaderProgressUI();
          });
      };
      sourcesAcc.addEventListener("toggle", () => {
        if (sourcesAcc.open && typeof lazyHooks.renderProvenanceHtml !== "function" && typeof coreHooks.loadProvenancePopoverModule === "function") {
          loadDeferredSources();
          return;
        }
        invalidateReaderScrollMetrics();
        scheduleReaderProgressUI();
      });
      if (preserveSourcesOpen) {
        sourcesAcc.open = true;
        if (typeof lazyHooks.renderProvenanceHtml !== "function" && typeof coreHooks.loadProvenancePopoverModule === "function") {
          loadDeferredSources();
        }
      }
    }
    const completeBtn = bodyEl.querySelector("#readerCompleteBtn");
    if (completeBtn) {
      completeBtn.onclick = () => {
        const res = toggleItemCompleteAll(dateKey, itemId, totalSteps);
        syncReaderCompleteButton(res);
        syncModalProgressUI(res, totalSteps, $("#readerGuideBody"));
        syncProgressViews(dateKey);
        const msg = res.done ? `تم إتمام «${it.title}»` : `تم إلغاء إتمام «${it.title}»`;
        toast(msg);
        announceStatus(msg);
      };
    }
  }

  const guideBtn = $("#readerGuideBtn");
  const guideTitle = $("#readerGuideTitle");
  const guideBody = $("#readerGuideBody");
  const guideIcon = includeWudu ? "water_drop" : "menu_book";
  const guideLabel = "إرشادات التحضير والأداء";
  if (guideBtn) {
    guideBtn.hidden = nonActionable;
    guideBtn.setAttribute("aria-label", guideLabel);
    guideBtn.setAttribute("title", guideLabel);
    setSvgIcon($(".ms", guideBtn), guideIcon);
  }
  if (guideTitle) {
    guideTitle.innerHTML = `${ic(guideIcon, "s18")}${guideLabel}`;
  }
  if (guideBody) {
    if (nonActionable) {
      guideBody.innerHTML = "";
    } else {
      const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("readerOptWuduPanel");
      guideBody.innerHTML = `
        ${buildModalProgressBarHtml(progress, totalSteps)}
        ${buildAccordionHtml(steps, progress, { includeWudu, defaultOpenFirst: true })}
        ${optionalWuduHtml}
      `;
      bindModalChecklistHandlers(guideBody, readerCtx);
      bindOptionalWuduHandlers(guideBody);
    }
  }

  syncReaderSaveButton(merged);
  syncReaderAutoScrollUI();

  if (preservePosition) {
    invalidateReaderScrollMetrics();
    scheduleReaderProgressUI();
    return;
  }

  scrollReaderTo(0, "auto");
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
  const nonActionable = isStructuralNote(item) || isReferenceNote(item);

  if (nextDateKey === active.dateKey) {
    const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(active.dateKey, active.itemId);
    syncReaderCompleteButton(progress);
    syncReaderSaveButton(item);
    if (!nonActionable) {
      const guideBody = $("#readerGuideBody");
      if (guideBody) syncModalProgressUI(progress, active.totalSteps, guideBody);
    }
    const colSheet = $("#readerCollectionSheet");
    if (colSheet && !colSheet.hidden) renderReaderCollectionSheetList();
    return true;
  }

  let savedRatio = 0;
  const currentTop = getReaderScrollTop();
  if (currentTop > 0) {
    const maxBefore = getReaderMaxScroll();
    if (maxBefore > 0) savedRatio = currentTop / maxBefore;
  }
  const sourcesAcc = $("#readerSourcesAccordion");
  const sourcesWasOpen = Boolean(sourcesAcc && sourcesAcc.open);
  const bodyEl = $("#readerBody");

  const getFocusKey = el => {
    if (!el) return null;
    if (el.id) return `id:${el.id}`;
    if (typeof el.matches === "function" && el.matches(".reader-sources-summary")) return "sources-summary";
    if (typeof el.closest === "function" && el.closest("#readerSourcesAccordion")) return "sources-summary";
    return null;
  };
  const resolveTarget = (key, container) => {
    if (!key || !container || typeof container.querySelector !== "function") return null;
    if (key === "sources-summary") return container.querySelector("#readerSourcesAccordion > summary");
    if (key.startsWith("id:")) {
      const rawId = key.slice(3);
      const esc = typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(rawId)
        : rawId.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
      return container.querySelector(`#${esc}`);
    }
    return null;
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
        container?.querySelector?.("#readerCopyBtn") ||
        container?.querySelector?.("#readerCompleteBtn") ||
        container?.querySelector?.("#readerSourcesAccordion > summary") ||
        null
      )
    }
  );

  if (savedRatio > 0) {
    const restoreScroll = () => {
      const maxAfter = getReaderMaxScroll({ forceRefresh: true });
      scrollReaderTo(savedRatio * maxAfter, "auto");
      scheduleReaderProgressUI();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(restoreScroll);
    } else {
      restoreScroll();
    }
  }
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
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  flushPendingReadingProgress();

  const rv = $("#readerView");
  if (!rv) {
    if (canAdoptPrefetch) prefetchedDetailController.abort();
    return;
  }

  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const titleEl = $("#readerTitle");
  if (titleEl) titleEl.textContent = normalizeUiDigits(it.title);
  if (typeof document !== "undefined" && it.title) {
    document.title = `${normalizeUiDigits(it.title)} — مفاتيح الجنان`;
  }
  state.activeReader = { dateKey, itemId: "m-" + it.id, title: normalizeUiDigits(it.title), item: it, totalSteps: 0, textLength: getItemReadingTextLength(it) };
  syncReaderSaveButton(it);
  hideResumeChip();
  recordRecentRead(it.id);

  rv.inert = false;
  rv.hidden = false;
  scheduleReaderHeaderHeightSync();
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
  const nonActionable = isStructuralNote(it) || isReferenceNote(it);
  const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, "m-" + it.id);
  const timingHtml = renderTimingSummaryHtml(it, { nonActionable, progress });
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
    renderReaderItemContent(it, detail, dateKey);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (token !== sharedRefs.modalRequestToken || rv.hidden) return;
    $("#readerBody").innerHTML = `
      ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
      ${timingHtml}
      <div class="dlg-state" role="alert">
        ${ic("cloud_off", "s20")}
        <p class="dlg-state-text">تعذر تحميل تفاصيل هذا العمل. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.</p>
        <p class="dlg-state-hint">تلميح: عند عودة الاتصال، يمكنك تحميل حزمة القراءة دون إنترنت من صفحة <a href="settings.html#offlineLibraryCard">«الإعدادات»</a> لقراءة جميع الأعمال في أي وقت.</p>
        <button type="button" class="btn tonal sl" id="readerRetryBtn">${ic("refresh", "s18")}إعادة المحاولة</button>
      </div>
    `;
    const retryBtn = $("#readerRetryBtn");
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj, fromUrl: true });
  } finally {
    if (sharedRefs.modalAbortController === controller) sharedRefs.modalAbortController = null;
  }
}

function closeAllReaderPanels() {
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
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
    window.location.href = "index.html";
  }
}

function closeReader() {
  flushPendingReadingProgress();
  cancelModalRequest();
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  releaseReaderWakeLock();
  closeAllReaderPanels();
  readerHeaderHeightRafId = cancelRaf(readerHeaderHeightRafId);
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
        hideAndMoveFocus(scrollTopBtn, [$("#readerCopyBtn"), $("#readerBackBtn"), $("#readerView")], { preventScroll: true });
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
    if (e && e.target && typeof e.target.closest === "function" && e.target.closest("#readerHeader")) return;
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  };
  ["touchstart", "wheel", "pointerdown"].forEach(ev => {
    window.addEventListener(ev, pauseOnUserScroll, { passive: true });
  });
}

const bindClick = (sel, fn) => {
  const el = $(sel);
  if (el) el.onclick = fn;
};

bindClick("#readerScrollTopBtn", () => {
  pauseReaderAutoScroll("user");
  scrollReaderTo(0, prefersReducedMotion() ? "auto" : "smooth");
  announceStatus("العودة إلى أعلى النص");
});
bindClick("#readerTasbihFab", () => {
  pauseReaderAutoScroll();
  openTasbihModal({ triggerEl: $("#readerTasbihFab") });
});
bindClick("#readerBackBtn", () => closeReader({ fromPopstate: false }));
bindClick("#readerSaveBtn", () => handleReaderSaveClick());
bindClick("#readerShareBtn", () => shareActiveItem());
bindClick("#readerGuideBtn", () => openReaderGuideSheet());
bindClick("#readerAutoScrollBtn", () => toggleReaderAutoScroll());
bindClick("#readerResumeDismissBtn", () => hideResumeChip([$("#readerCopyBtn"), $("#readerBackBtn"), $("#readerView")]));
bindClick("#readerGuideCloseBtn", () => closeReaderGuideSheet(true));
bindClick("#readerGuideScrim", () => closeReaderGuideSheet(true));
bindClick("#readerCollectionCloseBtn", () => closeReaderCollectionSheet(true));
bindClick("#readerCollectionScrim", () => closeReaderCollectionSheet(true));

if ($("#readerNewColInput")) {
  $("#readerNewColInput").oninput = () => setReaderNewColError("");
}
if ($("#readerNewColForm")) {
  $("#readerNewColForm").onsubmit = e => {
    e.preventDefault();
    const input = $("#readerNewColInput");
    const name = input ? input.value : "";
    const res = createCollection(name);
    if (!res.ok) {
      const msg = res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة";
      setReaderNewColError(msg);
      toast(msg);
      if (input && typeof input.focus === "function") input.focus();
      return;
    }
    setReaderNewColError("");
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

if ($("#readerView") && typeof window !== "undefined") {
  window.addEventListener("resize", () => {
    invalidateReaderScrollMetrics();
    scheduleReaderHeaderHeightSync();
    scheduleReaderProgressUI();
  }, { passive: true });
}

Object.assign(lazyHooks, {
  syncReaderSaveButton,
  closeReaderGuideSheet,
  closeReaderCollectionSheet,
  closeReader,
  syncReciteDockUI: syncReaderAutoScrollUI,
  acquireReaderWakeLock,
  releaseReaderWakeLock,
  pauseReaderAutoScroll,
  refreshReaderTextDisplay,
  refreshActiveReaderOnVisible
});

export {
  buildDeedUrl,
  renderReaderItemContent,
  openItemReader,
  refreshActiveReaderOnVisible
};
