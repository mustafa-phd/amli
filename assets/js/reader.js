// Lazy ES module: reader

import { insertBeforeAnchorOrBody } from "./shared-shell.js";
import {
  $,
  coreHooks,
  lazyHooks,
  sharedRefs,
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

const READER_VIEW_HTML = `<div class="reader-view" id="readerView" role="dialog" aria-modal="true" aria-labelledby="readerTitle" tabindex="-1" hidden>
  <header class="reader-header" id="readerHeader">
    <div class="reader-head-main">
      <button type="button" class="icon-btn sl" id="readerBackBtn" aria-label="رجوع" title="رجوع">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-arrow_forward"/></svg>
      </button>
      <h2 class="reader-title" id="readerTitle"></h2>
      <span class="reader-progress-pct" id="readerProgressPct" aria-live="off" hidden>0%</span>
    </div>
    <div class="reader-toolbar" role="toolbar" aria-label="أدوات القراءة">
      <button type="button" class="icon-btn sl" id="readerSaveBtn" aria-pressed="false" aria-haspopup="dialog" aria-controls="readerCollectionSheet" aria-label="حفظ في المجموعات" title="حفظ في المجموعات">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-bookmark"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerShareBtn" aria-label="مشاركة رابط العمل" title="مشاركة الرابط">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-share"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerGuideBtn" aria-haspopup="dialog" aria-controls="readerGuideSheet" aria-label="إرشادات التحضير والأداء" title="إرشادات التحضير والأداء">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-water_drop"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerAutoScrollBtn" aria-pressed="false" aria-label="تمرير، تشغيل التمرير التلقائي" title="التمرير التلقائي">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-play_arrow"/></svg>
      </button>
    </div>
    <div class="reader-progress-track" id="readerProgressBar" role="progressbar" aria-label="تقدم القراءة" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden>
      <div class="reader-progress-fill" id="readerProgressFill"></div>
    </div>
  </header>

  <div class="reader-scroll" id="readerScroll">
    <div class="reader-canvas">
      <div class="reader-resume-chip" id="readerResumeChip" role="status" hidden>
        <button type="button" class="reader-resume-btn sl" id="readerResumeBtn">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-history"/></svg>
          <span id="readerResumeLabel">متابعة القراءة من آخر موضع</span>
        </button>
        <button type="button" class="reader-resume-dismiss sl" id="readerResumeDismissBtn" aria-label="إخفاء إشعار المتابعة">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-close"/></svg>
        </button>
      </div>
      <div id="readerBody" class="reader-body"></div>
    </div>
  </div>

  <button type="button" class="reader-scroll-top sl" id="readerScrollTopBtn" aria-label="العودة إلى أعلى النص" title="العودة إلى أعلى النص" hidden>
    <svg class="ms s20" aria-hidden="true"><use href="#ic-arrow_upward"/></svg>
  </button>

  <button type="button" class="reader-tasbih-fab sl" id="readerTasbihFab" aria-label="فتح مسبحة الذكر والتسبيح" title="مسبحة الذكر" aria-haspopup="dialog" aria-controls="tasbihModalRoot">
    <svg class="ms s20" aria-hidden="true"><use href="#ic-tasbih"/></svg>
    <span class="reader-tasbih-fab-label">مسبحة</span>
  </button>

  <div class="reader-sheet-root" id="readerGuideSheet" hidden>
    <div class="reader-sheet-scrim" id="readerGuideScrim"></div>
    <div class="reader-sheet" id="readerGuideDialog" role="dialog" aria-modal="true" aria-labelledby="readerGuideTitle" tabindex="-1">
      <div class="reader-sheet-handle" aria-hidden="true"></div>
      <div class="reader-sheet-head">
        <h3 class="reader-sheet-title" id="readerGuideTitle"><svg class="ms s18" aria-hidden="true"><use href="#ic-water_drop"/></svg>إرشادات التحضير والأداء</h3>
        <button type="button" class="icon-btn sl" id="readerGuideCloseBtn" aria-label="إغلاق إرشادات التحضير والأداء"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
      <div class="reader-sheet-body" id="readerGuideBody"></div>
    </div>
  </div>

  <div class="reader-sheet-root" id="readerCollectionSheet" hidden>
    <div class="reader-sheet-scrim" id="readerCollectionScrim"></div>
    <div class="reader-sheet" id="readerCollectionDialog" role="dialog" aria-modal="true" aria-labelledby="readerCollectionTitle" tabindex="-1">
      <div class="reader-sheet-handle" aria-hidden="true"></div>
      <div class="reader-sheet-head">
        <h3 class="reader-sheet-title" id="readerCollectionTitle"><svg class="ms s18" aria-hidden="true"><use href="#ic-collections_bookmark"/></svg>حفظ في مجموعة</h3>
        <button type="button" class="icon-btn sl" id="readerCollectionCloseBtn" aria-label="إغلاق نافذة المجموعات"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
      <div class="reader-sheet-body">
        <div class="col-pick-list" id="readerCollectionList"></div>
        <form class="col-new-form" id="readerNewColForm">
          <label class="col-new-label" for="readerNewColInput">إنشاء مجموعة جديدة</label>
          <div class="col-new-row">
            <input type="text" class="col-new-input" id="readerNewColInput" placeholder="اسم المجموعة الجديدة..." maxlength="40">
            <button type="submit" class="btn sl lib-btn-sm" id="readerNewColSubmitBtn">إضافة</button>
          </div>
          <p class="col-new-error" id="readerNewColError" role="alert" hidden></p>
        </form>
      </div>
    </div>
  </div>
</div>`;

function ensureReaderOverlay() {
  if (typeof document === "undefined" || document.getElementById("readerView")) return;
  insertBeforeAnchorOrBody(READER_VIEW_HTML);
}

ensureReaderOverlay();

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
const getCanonicalShelf = (...args) => coreHooks.getCanonicalShelf(...args);
const hasArabicText = (...args) => coreHooks.hasArabicText(...args);
const getItemDesc = (...args) => coreHooks.getItemDesc(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const getItemSteps = (...args) => coreHooks.getItemSteps(...args);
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

function buildDeedUrl(itemId) {
  const idStr = String(itemId ?? "").trim();
  if (typeof window !== "undefined" && window.location && typeof URL === "function") {
    try {
      const url = new URL(window.location.href);
      if (idStr) url.searchParams.set("deed", idStr);
      url.hash = "";
      return url.toString();
    } catch {}
  }
  return idStr ? `?deed=${encodeURIComponent(idStr)}` : "";
}

function buildDeedHistoryPath(itemId) {
  const idStr = String(itemId ?? "").trim();
  if (typeof window !== "undefined" && window.location && typeof URL === "function") {
    try {
      const url = new URL(window.location.href);
      if (idStr) url.searchParams.set("deed", idStr);
      return `${url.pathname}${url.search}${url.hash}`;
    } catch {}
  }
  return idStr ? `?deed=${encodeURIComponent(idStr)}` : "";
}

function buildCleanDeedHistoryPath() {
  if (typeof window !== "undefined" && window.location && typeof URL === "function") {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("deed");
      return `${url.pathname}${url.search}${url.hash}`;
    } catch {}
  }
  return "";
}

function hasDeedUrlParam() {
  if (typeof window === "undefined" || !window.location || typeof URLSearchParams !== "function") return false;
  try {
    return new URLSearchParams(window.location.search).has("deed");
  } catch {
    return false;
  }
}

function renderTimingSummaryHtml(item) {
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
  const shelfLabel = getCanonicalShelf(item);
  const mainText = item && typeof item.main === "string" && item.main.trim() && item.main.trim() !== "عام"
    ? item.main.trim()
    : "";
  const facetLabel = mainText && mainText !== shelfLabel
    ? `${shelfLabel} — ${mainText}`
    : shelfLabel;

  return `
    <section class="timing-box" aria-label="وقت العمل وتكراره">
      <div class="timing-head">
        <h3 class="timing-title">${ic("schedule", "s16")}وقت العمل وتكراره</h3>
        <span class="timing-pill">${escapeHtml(recLabel)}</span>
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

let readerTriggerEl = null;
let readerSheetTriggerEl = null;
let readerScrollSaveTimer = null;
let pendingReaderScrollState = null;
let readerProgressRafId = null;
let readerHeaderHeightRafId = null;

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
  const bar = $("#readerProgressBar");
  const fill = $("#readerProgressFill");
  const pctEl = $("#readerProgressPct");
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

function updateReaderProgressUI() {
  readerProgressRafId = null;
  const ctx = state.activeReader;
  const scroller = $("#readerScroll");
  const bar = $("#readerProgressBar");
  const fill = $("#readerProgressFill");
  const pctEl = $("#readerProgressPct");
  if (!ctx || !ctx.item || ctx.textLength <= READING_PROGRESS_MIN_CHARS || !scroller) {
    if (bar) bar.hidden = true;
    if (pctEl) pctEl.hidden = true;
    return;
  }
  const maxScroll = scroller.scrollHeight - scroller.clientHeight;
  if (maxScroll <= 20) {
    if (bar) bar.hidden = true;
    if (pctEl) pctEl.hidden = true;
    return;
  }
  const ratio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
  const pct = Math.round(ratio * 100);
  if (bar) {
    bar.hidden = false;
    bar.setAttribute("aria-valuenow", String(pct));
  }
  if (fill) fill.style.transform = `scaleX(${ratio.toFixed(4)})`;
  if (pctEl) {
    pctEl.hidden = false;
    pctEl.textContent = `${pct}%`;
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
  const scroller = $("#readerScroll");
  let savedRatio = 0;
  if (scroller && scroller.scrollTop > 0) {
    const maxBefore = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (maxBefore > 0) savedRatio = scroller.scrollTop / maxBefore;
  }
  const displayed = getDisplayedReaderArabic(item);
  box.innerHTML = renderReaderArabicSegmentsHtml(displayed);
  if (scroller && savedRatio > 0) {
    const restoreScroll = () => {
      const maxAfter = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.round(savedRatio * maxAfter);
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
  if (lbl) lbl.textContent = done ? "تم الإكمال" : "إكمال العمل";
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
  const scroller = $("#readerScroll");
  if (!scroller) {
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
    const scrollHeight = scroller.scrollHeight;
    const clientHeight = scroller.clientHeight;
    const currentTop = scroller.scrollTop;
    const maxScroll = Math.max(0, scrollHeight - clientHeight);
    const nextTop = Math.min(maxScroll, currentTop + wholePx);
    const reachedBottom = nextTop >= maxScroll - 1;
    scroller.scrollTop = reachedBottom ? maxScroll : nextTop;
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
  const scroller = $("#readerScroll");
  if ((rv && rv.hidden) || !scroller) return false;
  const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  if (maxScroll <= 1 || scroller.scrollTop >= maxScroll - 1) {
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

function openReaderGuideSheet() {
  const sheet = $("#readerGuideSheet");
  if (!sheet) return;
  closeReaderCollectionSheet(false);
  pauseReaderAutoScroll();
  readerSheetTriggerEl = $("#readerGuideBtn");
  sheet.hidden = false;
  const closeBtn = $("#readerGuideCloseBtn") || $("#readerGuideDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderSheet(sheetSel, fallbackBtnSel, restoreFocus = true, beforeHide = null) {
  const sheet = $(sheetSel);
  if (!sheet || sheet.hidden) return;
  if (beforeHide) beforeHide();
  sheet.hidden = true;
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
  sheet.hidden = false;
  const closeBtn = $("#readerCollectionCloseBtn") || $("#readerCollectionDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderCollectionSheet(restoreFocus = true) {
  closeReaderSheet("#readerCollectionSheet", "#readerSaveBtn", restoreFocus, () => setReaderNewColError(""));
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
  const chip = $("#readerResumeChip");
  if (!chip) return;
  const targets = fallbackTargets || [$("#readerCopyBtn"), $("#readerBackBtn"), $("#readerView")];
  hideAndMoveFocus(chip, targets, { preventScroll: true });
}

function showResumeChipIfEligible(merged) {
  const chip = $("#readerResumeChip");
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
    const scroller = $("#readerScroll");
    if (scroller) {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTo({ top: Math.round(saved.ratio * maxScroll), behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
    const bodyEl = $("#readerBody");
    if (bodyEl && typeof bodyEl.hasAttribute === "function" && !bodyEl.hasAttribute("tabindex")) {
      bodyEl.setAttribute("tabindex", "-1");
    }
    hideResumeChip([bodyEl, $("#readerView")]);
    announceStatus(`تم الانتقال إلى ${pct}% من النص`);
  };
  chip.hidden = false;
}

function renderSourcesAccordionHtml(merged) {
  const provenanceHtml = renderProvenanceHtml(merged);
  if (!provenanceHtml) return "";
  return `
    <details class="reader-sources-accordion" id="readerSourcesAccordion">
      <summary class="reader-sources-summary">
        <span class="reader-sources-title">${ic("menu_book-fill", "s18")}المصادر</span>
        ${ic("expand_more", "s20 reader-sources-chev")}
      </summary>
      <div class="reader-sources-body">
        ${provenanceHtml}
      </div>
    </details>
  `;
}

function renderReaderItemContent(it, detail, dateKey) {
  const merged = detail
    ? { ...it, ...detail, execution_window: it.execution_window || detail.execution_window }
    : it;
  const itemId = "m-" + it.id;
  const desc = normalizeUiDigits(getItemDesc(merged));
  const timingHtml = renderTimingSummaryHtml(merged);
  const arabicText = hasArabicText(merged) ? merged.arabic_text.trim() : "";
  const displayedArabic = getDisplayedReaderArabic(merged);
  const afterZiyarahText = typeof merged.after_ziyarah === "string" ? normalizeUiDigits(merged.after_ziyarah.trim()) : "";
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h4 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h4><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";
  const nonActionable = isStructuralNote(merged) || isReferenceNote(merged);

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

  const steps = nonActionable ? [] : getItemSteps(merged);
  const includeWudu = !nonActionable && shouldIncludeWuduForItem(merged);
  const rawPrepItems = nonActionable ? [] : getAccordionItems(steps, { includeWudu });
  const totalSteps = rawPrepItems.length;
  const progress = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const textLength = getItemReadingTextLength(merged);

  const readerCtx = { dateKey, itemId, title: it.title, item: merged, totalSteps, textLength };
  state.activeReader = readerCtx;

  const bodyEl = $("#readerBody");
  if (bodyEl) {
    const completeBarHtml = nonActionable
      ? ""
      : `<div class="reader-complete-bar" id="readerCompleteBar">
          <div class="reader-complete-meta">
            ${ic("task_alt", "s18")}
            <span>إنجاز العمل اليوم</span>
          </div>
          <button type="button" class="reader-complete-btn sl${progress.done ? " is-done" : ""}" id="readerCompleteBtn" aria-pressed="${String(progress.done)}">
            ${ic(progress.done ? "check_circle-fill" : "check_circle", "s20")}
            <span class="reader-complete-label">${progress.done ? "تم الإكمال" : "إكمال العمل"}</span>
          </button>
        </div>`;
    const descHtml = desc ? `<p class="dlg-desc">${desc}</p>` : "";
    const sourcesAccordionHtml = renderSourcesAccordionHtml(merged);
    bodyEl.innerHTML = `
      ${descHtml}
      ${timingHtml}
      ${completeBarHtml}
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

  const scroller = $("#readerScroll");
  if (scroller) scroller.scrollTop = 0;
  const scrollTopBtn = $("#readerScrollTopBtn");
  if (scrollTopBtn) scrollTopBtn.hidden = true;
  resetReaderProgressUI();
  scheduleReaderProgressUI();
  showResumeChipIfEligible(merged);
}

async function openItemReader(
  it,
  {
    dateObj = state.hijri,
    triggerEl = null,
    prefetchedDetailPromise = null,
    prefetchedDetailController = null,
    prefetchedItemId = null,
    fromUrl = false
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
  const wasHidden = rv.hidden;
  if (wasHidden) {
    readerTriggerEl = triggerEl || (typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }

  const dateKey = getHijriDateKey(dateObj || state.hijri);
  $("#readerTitle").textContent = normalizeUiDigits(it.title);
  state.activeReader = { dateKey, itemId: "m-" + it.id, title: normalizeUiDigits(it.title), item: it, totalSteps: 0, textLength: getItemReadingTextLength(it) };
  syncReaderSaveButton(it);
  hideResumeChip();
  recordRecentRead(it.id);

  setBackgroundInert(true);
  rv.inert = false;
  rv.hidden = false;
  scheduleReaderHeaderHeightSync();
  syncReaderAutoScrollUI();
  if (state.readerKeepAwake) {
    acquireReaderWakeLock();
  }

  if (!fromUrl) {
    const deedPath = buildDeedHistoryPath(it.id);
    try {
      if (wasHidden) {
        state.readerHistoryPushed = false;
        if (typeof history !== "undefined" && typeof history.pushState === "function") {
          history.pushState({ mafatihReader: true, itemId: it.id }, "", deedPath || undefined);
          state.readerHistoryPushed = true;
        }
      } else if (typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState({ mafatihReader: true, itemId: it.id }, "", deedPath || undefined);
      }
    } catch {
      state.readerHistoryPushed = false;
    }
  } else {
    state.readerHistoryPushed = false;
  }

  const backBtn = $("#readerBackBtn") || rv;
  if (backBtn) backBtn.focus();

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
  const timingHtml = renderTimingSummaryHtml(it);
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
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj, triggerEl: readerTriggerEl, fromUrl: true });
  } finally {
    if (sharedRefs.modalAbortController === controller) sharedRefs.modalAbortController = null;
  }
}

function closeAllReaderPanels() {
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
}

function closeReader({ fromPopstate = false } = {}) {
  flushPendingReadingProgress();
  cancelModalRequest();
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  releaseReaderWakeLock();
  closeAllReaderPanels();
  readerHeaderHeightRafId = cancelRaf(readerHeaderHeightRafId);
  resetReaderProgressUI();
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
  } else if (!fromPopstate && hasDeedUrlParam()) {
    try {
      if (typeof history !== "undefined" && typeof history.replaceState === "function") {
        const cleanPath = buildCleanDeedHistoryPath();
        if (cleanPath) history.replaceState(null, "", cleanPath);
      }
    } catch {}
  }

  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = readerTriggerEl;
  readerTriggerEl = null;
  if (target && target.isConnected) target.focus();
}

const readerScroll = $("#readerScroll");
if (readerScroll) {
  readerScroll.addEventListener("scroll", () => {
    const scrollTop = readerScroll.scrollTop;
    const ctx = state.activeReader;
    const trackProgress = Boolean(ctx && ctx.item && ctx.textLength > READING_PROGRESS_MIN_CHARS);
    const maxScroll = trackProgress ? (readerScroll.scrollHeight - readerScroll.clientHeight) : 0;

    if (scrollTop > 24) hideResumeChip();
    const scrollTopBtn = $("#readerScrollTopBtn");
    const shouldHideTopBtn = scrollTop <= 300;
    if (scrollTopBtn && scrollTopBtn.hidden !== shouldHideTopBtn) {
      if (shouldHideTopBtn) {
        hideAndMoveFocus(scrollTopBtn, [$("#readerCopyBtn"), $("#readerBackBtn"), $("#readerView")], { preventScroll: true });
      } else {
        scrollTopBtn.hidden = false;
      }
    }
    scheduleReaderProgressUI();
    if (!trackProgress || maxScroll <= 20) return;
    const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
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
  const pauseOnUserScroll = () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  };
  ["touchstart", "wheel", "pointerdown"].forEach(ev => {
    readerScroll.addEventListener(ev, pauseOnUserScroll, { passive: true });
  });
}

const bindClick = (sel, fn) => {
  const el = $(sel);
  if (el) el.onclick = fn;
};

bindClick("#readerScrollTopBtn", () => {
  pauseReaderAutoScroll("user");
  const scroller = $("#readerScroll");
  if (scroller) scroller.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  announceStatus("العودة إلى أعلى النص");
});
bindClick("#readerTasbihFab", () => {
  pauseReaderAutoScroll();
  openTasbihModal({ triggerEl: $("#readerTasbihFab") });
});
bindClick("#readerBackBtn", () => closeReader({ fromPopstate: false }));
bindClick("#readerSaveBtn", () => openReaderCollectionSheet());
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
  window.addEventListener("resize", scheduleReaderHeaderHeightSync, { passive: true });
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
  refreshReaderTextDisplay
});

export {
  buildDeedUrl,
  renderReaderItemContent,
  openItemReader
};
