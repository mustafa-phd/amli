// Lazy ES module: reader
// @stitch-module-header-start

import { ensureReaderOverlay } from "./shared-shell.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
  READER_FONT_STEP,
  READER_AUTO_SCROLL_SPEEDS,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_DEBOUNCE_MS,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  formatArCount,
  copyTextFallback
} from "./state.js";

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
const renderTimingSummaryHtml = (...args) => coreHooks.renderTimingSummaryHtml(...args);
const renderOptionalWuduHtml = (...args) => coreHooks.renderOptionalWuduHtml(...args);
const bindOptionalWuduHandlers = (...args) => coreHooks.bindOptionalWuduHandlers(...args);
const syncTypographyControlsUI = (...args) => coreHooks.syncTypographyControlsUI(...args);
const applyReaderFontSize = (...args) => coreHooks.applyReaderFontSize(...args);
const applyReaderLineHeight = (...args) => coreHooks.applyReaderLineHeight(...args);
const applyReaderSepia = (...args) => coreHooks.applyReaderSepia(...args);
const applyReaderTashkeel = (...args) => coreHooks.applyReaderTashkeel(...args);
const stepReaderFontSize = (...args) => coreHooks.stepReaderFontSize(...args);
const isItemInAnyCollection = (...args) => coreHooks.isItemInAnyCollection(...args);
const createCollection = (...args) => coreHooks.createCollection(...args);
const toggleItemInCollection = (...args) => coreHooks.toggleItemInCollection(...args);
const getItemReadingTextLength = (...args) => coreHooks.getItemReadingTextLength(...args);
const recordReadingProgress = (...args) => coreHooks.recordReadingProgress(...args);
const getSavedReadingProgress = (...args) => coreHooks.getSavedReadingProgress(...args);
const recordRecentRead = (...args) => coreHooks.recordRecentRead(...args);
const ensureCitationsLoaded = (...args) => coreHooks.ensureCitationsLoaded(...args);
const syncReaderSourceButton = (...args) => coreHooks.syncReaderSourceButton(...args);
const closeReaderSourcePopover = (...args) => coreHooks.closeReaderSourcePopover(...args);
const toggleReaderSourcePopover = (...args) => coreHooks.toggleReaderSourcePopover(...args);
const normalizeReaderAutoScrollSpeed = (...args) => coreHooks.normalizeReaderAutoScrollSpeed(...args);
const getReaderAutoScrollSpeedIndex = (...args) => coreHooks.getReaderAutoScrollSpeedIndex(...args);
const getReaderAutoScrollSpeedLabel = (...args) => coreHooks.getReaderAutoScrollSpeedLabel(...args);
const isWakeLockSupported = (...args) => coreHooks.isWakeLockSupported(...args);
const applyReaderKeepAwake = (...args) => coreHooks.applyReaderKeepAwake(...args);
const applyReaderAutoScrollSpeed = (...args) => coreHooks.applyReaderAutoScrollSpeed(...args);
const stepReaderAutoScrollSpeed = (...args) => coreHooks.stepReaderAutoScrollSpeed(...args);
// @stitch-module-header-end

// @stitch-chunk:22
let readerTriggerEl = null;
let readerSheetTriggerEl = null;
let readerScrollSaveTimer = null;
let pendingReaderScrollState = null;
let readerProgressRafId = null;
let readerSearchTimer = null;
let readerSearchMatches = [];
let readerSearchIdx = -1;
const READER_SEARCH_MAX_MATCHES = 500;

function stripArabicTashkeel(text) {
  return String(text || "").replace(/[\u064B-\u065F\u0670]/g, "");
}

function normalizeCharForSearch(ch) {
  if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) return "";
  if (/[أإآٱ]/.test(ch)) return "ا";
  if (ch === "ى" || ch === "ئ") return "ي";
  if (ch === "ؤ") return "و";
  if (ch === "ة") return "ه";
  return ch.toLowerCase();
}

function normalizeSearchQuery(query) {
  let out = "";
  const str = String(query || "");
  for (let i = 0; i < str.length; i++) out += normalizeCharForSearch(str[i]);
  return out.trim();
}

function buildNormalizedSearchMap(text) {
  let norm = "";
  const map = [];
  for (let i = 0; i < text.length; i++) {
    const mapped = normalizeCharForSearch(text[i]);
    for (let j = 0; j < mapped.length; j++) {
      norm += mapped[j];
      map.push(i);
    }
  }
  return { norm, map };
}

function getDisplayedReaderArabic(item) {
  const raw = item && hasArabicText(item) ? item.arabic_text.trim() : "";
  if (!raw) return "";
  return state.readerShowTashkeel === false ? stripArabicTashkeel(raw) : raw;
}

function resetReaderProgressUI() {
  if (readerProgressRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(readerProgressRafId);
  }
  readerProgressRafId = null;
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

function syncReaderSearchControls() {
  const countEl = $("#readerSearchCount");
  const prevBtn = $("#readerSearchPrevBtn");
  const nextBtn = $("#readerSearchNextBtn");
  const total = readerSearchMatches.length;
  const hasMatches = total > 0;
  if (prevBtn) prevBtn.disabled = !hasMatches;
  if (nextBtn) nextBtn.disabled = !hasMatches;
  if (countEl) {
    const input = $("#readerSearchInput");
    const hasQuery = Boolean(input && input.value.trim());
    if (!hasQuery) {
      countEl.textContent = "";
    } else if (!hasMatches) {
      countEl.textContent = "0 / 0";
    } else {
      const capSuffix = total >= READER_SEARCH_MAX_MATCHES ? "+" : "";
      countEl.textContent = `${readerSearchIdx + 1} / ${total}${capSuffix}`;
    }
  }
}

function jumpToReaderSearchMatch(idx, { scroll = true } = {}) {
  const box = $("#readerArabicBox");
  if (!box || !readerSearchMatches.length) {
    readerSearchIdx = -1;
    syncReaderSearchControls();
    return;
  }
  const total = readerSearchMatches.length;
  const nextIdx = ((idx % total) + total) % total;
  const prevMark = box.querySelector("mark.reader-match.is-current");
  if (prevMark) prevMark.classList.remove("is-current");
  readerSearchIdx = nextIdx;
  const targetMark = box.querySelector(`mark.reader-match[data-match-idx="${nextIdx}"]`);
  if (targetMark) {
    targetMark.classList.add("is-current");
    if (scroll && typeof targetMark.scrollIntoView === "function") {
      targetMark.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
  }
  syncReaderSearchControls();
}

function applyReaderSearchHighlight(rawQuery, { scroll = true } = {}) {
  const box = $("#readerArabicBox");
  const item = state.activeReader && state.activeReader.item;
  const displayed = getDisplayedReaderArabic(item);
  readerSearchMatches = [];
  readerSearchIdx = -1;
  if (!box) {
    syncReaderSearchControls();
    return;
  }
  const normQ = normalizeSearchQuery(rawQuery);
  if (!normQ || !displayed) {
    box.innerHTML = escapeHtml(displayed);
    syncReaderSearchControls();
    return;
  }
  const { norm, map } = buildNormalizedSearchMap(displayed);
  const ranges = [];
  let pos = 0;
  while (pos <= norm.length - normQ.length && ranges.length < READER_SEARCH_MAX_MATCHES) {
    const found = norm.indexOf(normQ, pos);
    if (found === -1) break;
    const startIdx = map[found];
    let endIdx = map[found + normQ.length - 1] + 1;
    while (endIdx < displayed.length && /[\u064B-\u065F\u0670\u0640]/.test(displayed[endIdx])) {
      endIdx++;
    }
    ranges.push([startIdx, endIdx]);
    pos = found + normQ.length;
  }
  if (!ranges.length) {
    box.innerHTML = escapeHtml(displayed);
    syncReaderSearchControls();
    return;
  }
  let html = "";
  let cursor = 0;
  for (let i = 0; i < ranges.length; i++) {
    const [start, end] = ranges[i];
    if (start > cursor) html += escapeHtml(displayed.slice(cursor, start));
    html += `<mark class="reader-match" data-match-idx="${i}">${escapeHtml(displayed.slice(start, end))}</mark>`;
    cursor = end;
  }
  if (cursor < displayed.length) html += escapeHtml(displayed.slice(cursor));
  box.innerHTML = html;
  readerSearchMatches = ranges;
  jumpToReaderSearchMatch(0, { scroll });
}

function openReaderSearchBar() {
  const bar = $("#readerSearchBar");
  const btn = $("#readerSearchBtn");
  if (!bar) return;
  closeReaderTypoPopover(false);
  if (typeof closeReaderSourcePopover === "function") closeReaderSourcePopover(false);
  closeReaderReciteDock(false);
  pauseReaderAutoScroll();
  bar.hidden = false;
  if (btn) btn.setAttribute("aria-expanded", "true");
  syncReaderHeaderHeight();
  const input = $("#readerSearchInput");
  if (input) {
    input.focus();
    if (typeof input.select === "function") input.select();
  }
}

function closeReaderSearchBar(restoreFocus = false) {
  if (readerSearchTimer) {
    clearTimeout(readerSearchTimer);
    readerSearchTimer = null;
  }
  const bar = $("#readerSearchBar");
  const btn = $("#readerSearchBtn");
  const input = $("#readerSearchInput");
  const wasOpen = Boolean(bar && !bar.hidden);
  if (input) input.value = "";
  applyReaderSearchHighlight("", { scroll: false });
  if (bar) bar.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
  if (wasOpen) syncReaderHeaderHeight();
  if (restoreFocus && btn && btn.isConnected) btn.focus();
}

function refreshReaderTextDisplay() {
  const item = state.activeReader && state.activeReader.item;
  const box = $("#readerArabicBox");
  if (!item || !box) return;
  const scroller = $("#readerScroll");
  let savedRatio = 0;
  if (scroller) {
    const maxBefore = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (maxBefore > 0) savedRatio = scroller.scrollTop / maxBefore;
  }
  const input = $("#readerSearchInput");
  const activeQuery = input && !$("#readerSearchBar")?.hidden ? input.value : "";
  applyReaderSearchHighlight(activeQuery, { scroll: false });
  if (scroller && savedRatio > 0) {
    const maxAfter = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = Math.round(savedRatio * maxAfter);
  }
  scheduleReaderProgressUI();
}
// @stitch-chunk-end

// @stitch-chunk:24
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
  const title = item && typeof item.title === "string" ? item.title.trim() : "";
  const arabic = hasArabicText(item) ? item.arabic_text.trim() : "";
  const about = item && typeof item.about === "string" ? item.about.trim() : "";
  const body = arabic || about || getItemDesc(item);
  const text = body ? (title ? `${title}\n\n${body}` : body) : title;
  return { title, text };
}

// @stitch-chunk-end

// @stitch-chunk:26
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

let readerWakeLockSentinel = null;
let readerWakeLockRequestId = 0;
let readerWakeLockUnavailable = false;
let readerAutoScrollRunning = false;
let readerAutoScrollRafId = null;
let readerAutoScrollLastTs = 0;
let readerAutoScrollCarry = 0;

const isReaderWakeLockSupported = isWakeLockSupported;

async function acquireReaderWakeLock() {
  if (!state.readerKeepAwake) {
    await releaseReaderWakeLock();
    return false;
  }
  const rv = $("#readerView");
  if (rv && rv.hidden) return false;
  if (typeof document !== "undefined" && document.hidden) return false;
  if (!isWakeLockSupported()) {
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return false;
  }
  if (readerWakeLockSentinel && !readerWakeLockSentinel.released) {
    readerWakeLockUnavailable = false;
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return true;
  }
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
      if (typeof syncReciteDockUI === "function") syncReciteDockUI();
      return false;
    }
    readerWakeLockSentinel = sentinel;
    readerWakeLockUnavailable = false;
    if (typeof sentinel.addEventListener === "function") {
      sentinel.addEventListener("release", () => {
        if (readerWakeLockSentinel === sentinel) {
          readerWakeLockSentinel = null;
        }
        if (typeof syncReciteDockUI === "function") syncReciteDockUI();
      }, { once: true });
    }
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return true;
  } catch {
    readerWakeLockSentinel = null;
    readerWakeLockUnavailable = true;
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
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
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
}

function prefersReducedMotion() {
  try {
    return Boolean(
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}
const isReducedMotionPreferred = prefersReducedMotion;

function syncReaderAutoScrollUI() {
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
}

function stopReaderAutoScroll({ silent = false, reachedEnd = false, reason = "" } = {}) {
  if (readerAutoScrollRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(readerAutoScrollRafId);
  }
  readerAutoScrollRafId = null;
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
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextTop = Math.min(maxScroll, scroller.scrollTop + wholePx);
    scroller.scrollTop = nextTop;
    if (nextTop >= maxScroll - 1) {
      scroller.scrollTop = maxScroll;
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

/* Full-Screen Reader UI Lifecycle */
function syncReciteDockUI() {
  const dock = $("#readerReciteDock");
  const dockBtn = $("#readerReciteDockBtn");
  const rv = $("#readerView");
  const isOpen = Boolean(dock && !dock.hidden);
  if (dockBtn) dockBtn.setAttribute("aria-expanded", String(isOpen));
  if (rv) {
    if (isOpen) rv.setAttribute("data-recite-dock", "open");
    else rv.removeAttribute("data-recite-dock");
  }

  const reducedMotion = isReducedMotionPreferred();
  const playBtn = $("#readerAutoScrollToggleBtn");
  const playLabel = $("#readerAutoScrollLabel");
  if (playBtn) {
    if (reducedMotion) {
      playBtn.disabled = true;
      playBtn.setAttribute("aria-pressed", "false");
      playBtn.setAttribute("aria-label", "التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
      playBtn.setAttribute("title", "التمرير التلقائي معطّل (تقليل الحركة)");
      setSvgIcon($(".ms", playBtn), "play_arrow");
      if (playLabel) playLabel.textContent = "معطّل";
    } else {
      playBtn.disabled = false;
      playBtn.setAttribute("aria-pressed", String(readerAutoScrollRunning));
      const label = readerAutoScrollRunning ? "إيقاف التمرير التلقائي مؤقتاً" : "تشغيل التمرير التلقائي";
      playBtn.setAttribute("aria-label", label);
      playBtn.setAttribute("title", label);
      setSvgIcon($(".ms", playBtn), readerAutoScrollRunning ? "pause" : "play_arrow");
      if (playLabel) playLabel.textContent = readerAutoScrollRunning ? "إيقاف" : "تمرير";
    }
  }

  const idx = getReaderAutoScrollSpeedIndex(state.readerAutoScrollSpeed);
  const speedVal = $("#readerSpeedVal");
  const decBtn = $("#readerSpeedDecBtn");
  const incBtn = $("#readerSpeedIncBtn");
  if (speedVal) speedVal.textContent = `${idx + 1}×`;
  if (decBtn) decBtn.disabled = reducedMotion || idx <= 0;
  if (incBtn) incBtn.disabled = reducedMotion || idx >= READER_AUTO_SCROLL_SPEEDS.length - 1;

  const awakeBtn = $("#readerKeepAwakeBtn");
  if (awakeBtn) {
    const supported = isReaderWakeLockSupported();
    awakeBtn.hidden = !supported;
    if (!supported || readerWakeLockUnavailable) {
      awakeBtn.disabled = true;
      awakeBtn.setAttribute("aria-pressed", "false");
      const msg = !supported
        ? "إبقاء الشاشة مضاءة غير مدعوم في هذا المتصفح"
        : "تعذر تفعيل إبقاء الشاشة مضاءة حالياً";
      awakeBtn.setAttribute("aria-label", msg);
      awakeBtn.setAttribute("title", msg);
    } else {
      const on = Boolean(state.readerKeepAwake);
      awakeBtn.disabled = false;
      awakeBtn.setAttribute("aria-pressed", String(on));
      const msg = on ? "إيقاف إبقاء الشاشة مضاءة" : "تفعيل إبقاء الشاشة مضاءة";
      awakeBtn.setAttribute("aria-label", msg);
      awakeBtn.setAttribute("title", msg);
    }
  }
}

function openReaderReciteDock() {
  const dock = $("#readerReciteDock");
  if (!dock) return;
  closeReaderTypoPopover(false);
  if (typeof closeReaderSourcePopover === "function") closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  dock.hidden = false;
  syncReciteDockUI();
}

function closeReaderReciteDock(restoreFocus = false) {
  pauseReaderAutoScroll();
  const dock = $("#readerReciteDock");
  const btn = $("#readerReciteDockBtn");
  if (!dock || dock.hidden) {
    syncReciteDockUI();
    return;
  }
  dock.hidden = true;
  syncReciteDockUI();
  if (restoreFocus && btn && btn.isConnected) btn.focus();
}

function toggleReaderReciteDock() {
  const dock = $("#readerReciteDock");
  if (!dock) return;
  if (dock.hidden) openReaderReciteDock();
  else closeReaderReciteDock(false);
}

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

function syncReaderHeaderHeight() {
  const rv = $("#readerView");
  const hdr = $("#readerHeader");
  if (!rv || !hdr || rv.hidden) return;
  const h = Math.ceil(hdr.getBoundingClientRect().height);
  if (h > 0) rv.style.setProperty("--reader-header-h", `${h}px`);
}

function toggleReaderTypoPopover() {
  const pop = $("#readerTypoPopover");
  const btn = $("#readerTypoBtn");
  if (!pop || !btn) return;
  const willOpen = pop.hidden;
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  if (willOpen) syncReaderHeaderHeight();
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
  closeReaderSourcePopover(false);
  closeReaderCollectionSheet(false);
  closeReaderReciteDock(false);
  pauseReaderAutoScroll();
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

function openReaderCollectionSheet() {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || !state.activeReader || !state.activeReader.item) return;
  closeReaderTypoPopover(false);
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderReciteDock(false);
  pauseReaderAutoScroll();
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
      scroller.scrollTo({ top: Math.round(saved.ratio * maxScroll), behavior: prefersReducedMotion() ? "auto" : "smooth" });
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
  const arabicText = hasArabicText(merged) ? merged.arabic_text.trim() : "";
  const displayedArabic = getDisplayedReaderArabic(merged);
  const afterZiyarahText = typeof merged.after_ziyarah === "string" ? merged.after_ziyarah.trim() : "";
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h4 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h4><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";
  const structural = isStructuralNote(merged);

  const textBlock = arabicText
    ? `<div class="reader-arabic-wrap">
        <div class="reader-arabic-actions">
          <button type="button" class="btn tonal sl reader-copy-btn" id="readerCopyBtn" aria-label="نسخ النص العربي">
            ${ic("content_copy", "s18")}<span>نسخ النص</span>
          </button>
        </div>
        <div class="arabic-box" id="readerArabicBox">${escapeHtml(displayedArabic)}</div>
      </div>`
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
    const completeBarHtml = structural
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
    bodyEl.innerHTML = arabicText
      ? `
        ${completeBarHtml}
        ${textBlock}
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${afterZiyarahHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
        ${prepDisclosureHtml}
      `
      : `
        ${completeBarHtml}
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${textBlock}
        ${afterZiyarahHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
        ${prepDisclosureHtml}
      `;
    const openChecklistBtn = bodyEl.querySelector("#readerOpenChecklistBtn");
    if (openChecklistBtn) openChecklistBtn.onclick = () => openReaderGuideSheet();
    const copyBtn = bodyEl.querySelector("#readerCopyBtn");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const activeItem = state.activeReader && state.activeReader.item;
        const textToCopy = getDisplayedReaderArabic(activeItem || merged);
        if (!textToCopy) return;
        try {
          const copied = await copyTextFallback(textToCopy);
          if (copied) {
            toast("تم نسخ النص إلى الحافظة");
            announceStatus("تم نسخ النص إلى الحافظة");
          } else {
            toast("تعذر نسخ النص");
          }
        } catch {
          toast("تعذر نسخ النص");
        }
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
  if (typeof syncReaderSourceButton === "function") syncReaderSourceButton(merged);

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
  closeReaderSearchBar(false);
  const searchBtn = $("#readerSearchBtn");
  if (searchBtn) searchBtn.hidden = !arabicText;
  resetReaderProgressUI();
  scheduleReaderProgressUI();
  showResumeChipIfEligible(merged);
}

async function openItemReader(it, { dateObj = state.hijri, triggerEl = null } = {}) {
  const token = cancelModalRequest();
  closeHeaderPopovers();
  closeReaderTypoPopover(false);
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  closeReaderSearchBar(false);
  resetReaderProgressUI();
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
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
  if (typeof syncReaderSourceButton === "function") syncReaderSourceButton(it);
  syncReaderSaveButton(it);
  syncTypographyControlsUI();
  hideResumeChip();
  recordRecentRead(it.id);

  setBackgroundInert(true);
  rv.inert = false;
  rv.hidden = false;
  syncReaderHeaderHeight();
  readerWakeLockUnavailable = false;
  syncReciteDockUI();
  if (state.readerKeepAwake) {
    acquireReaderWakeLock();
  }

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
    Promise.resolve(ensureCitationsLoaded()).then(() => {
      if (state.activeReader && state.activeReader.item && typeof syncReaderSourceButton === "function") {
        syncReaderSourceButton(state.activeReader.item);
      }
    }).catch(() => {});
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
  sharedRefs.modalAbortController = controller;

  try {
    const detail = await fetchItemDetail(it.id, controller.signal);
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
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj, triggerEl: readerTriggerEl });
  } finally {
    if (sharedRefs.modalAbortController === controller) sharedRefs.modalAbortController = null;
  }
}

function closeReader({ fromPopstate = false } = {}) {
  flushPendingReadingProgress();
  cancelModalRequest();
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  closeReaderReciteDock(false);
  releaseReaderWakeLock();
  closeReaderTypoPopover(false);
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  closeReaderSearchBar(false);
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
  }

  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = readerTriggerEl;
  readerTriggerEl = null;
  if (target && target.isConnected) target.focus();
}

if (typeof window !== "undefined") window.addEventListener("popstate", () => {
  const rv = $("#readerView");
  if (rv && !rv.hidden) {
    closeReader({ fromPopstate: true });
  }
});

if ($("#readerScroll")) {
  $("#readerScroll").addEventListener("scroll", () => {
    const scroller = $("#readerScroll");
    if (scroller.scrollTop > 24) hideResumeChip();
    const scrollTopBtn = $("#readerScrollTopBtn");
    if (scrollTopBtn) scrollTopBtn.hidden = scroller.scrollTop <= 300;
    scheduleReaderProgressUI();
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
  $("#readerScroll").addEventListener("touchstart", () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  }, { passive: true });
  $("#readerScroll").addEventListener("wheel", () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  }, { passive: true });
  $("#readerScroll").addEventListener("pointerdown", () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  }, { passive: true });
}
if ($("#readerScrollTopBtn")) {
  $("#readerScrollTopBtn").onclick = () => {
    pauseReaderAutoScroll("user");
    const scroller = $("#readerScroll");
    if (scroller) scroller.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    announceStatus("العودة إلى أعلى النص");
  };
}

if ($("#readerBackBtn")) $("#readerBackBtn").onclick = () => closeReader({ fromPopstate: false });
if ($("#readerSaveBtn")) $("#readerSaveBtn").onclick = () => openReaderCollectionSheet();
if ($("#readerShareBtn")) $("#readerShareBtn").onclick = () => shareActiveItem();
if ($("#readerGuideBtn")) $("#readerGuideBtn").onclick = () => openReaderGuideSheet();
if ($("#readerReciteDockBtn")) $("#readerReciteDockBtn").onclick = () => toggleReaderReciteDock();
if ($("#readerReciteDockCloseBtn")) $("#readerReciteDockCloseBtn").onclick = () => closeReaderReciteDock(true);
if ($("#readerAutoScrollToggleBtn")) $("#readerAutoScrollToggleBtn").onclick = () => toggleReaderAutoScroll();
if ($("#readerSpeedDecBtn")) $("#readerSpeedDecBtn").onclick = () => stepReaderAutoScrollSpeed(-1);
if ($("#readerSpeedIncBtn")) $("#readerSpeedIncBtn").onclick = () => stepReaderAutoScrollSpeed(1);
if ($("#readerKeepAwakeBtn")) {
  $("#readerKeepAwakeBtn").onclick = () => {
    const on = applyReaderKeepAwake(!state.readerKeepAwake, true);
    announceStatus(on ? "تم تفعيل إبقاء الشاشة مضاءة" : "تم إيقاف إبقاء الشاشة مضاءة");
  };
}
if ($("#readerTypoBtn")) $("#readerTypoBtn").onclick = () => toggleReaderTypoPopover();
if ($("#readerSourceBtn")) $("#readerSourceBtn").onclick = () => toggleReaderSourcePopover();
if ($("#readerSearchBtn")) {
  $("#readerSearchBtn").onclick = () => {
    const bar = $("#readerSearchBar");
    if (bar && !bar.hidden) closeReaderSearchBar(false);
    else openReaderSearchBar();
  };
}
if ($("#readerSearchInput")) {
  $("#readerSearchInput").oninput = e => {
    pauseReaderAutoScroll();
    const val = e.target.value;
    if (readerSearchTimer) clearTimeout(readerSearchTimer);
    readerSearchTimer = setTimeout(() => {
      readerSearchTimer = null;
      applyReaderSearchHighlight(val, { scroll: true });
    }, 120);
  };
  $("#readerSearchInput").onkeydown = e => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (readerSearchTimer) {
        clearTimeout(readerSearchTimer);
        readerSearchTimer = null;
        applyReaderSearchHighlight(e.target.value, { scroll: true });
      } else if (readerSearchMatches.length) {
        jumpToReaderSearchMatch(readerSearchIdx + (e.shiftKey ? -1 : 1));
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeReaderSearchBar(true);
    }
  };
}
if ($("#readerSearchPrevBtn")) {
  $("#readerSearchPrevBtn").onclick = () => jumpToReaderSearchMatch(readerSearchIdx - 1);
}
if ($("#readerSearchNextBtn")) {
  $("#readerSearchNextBtn").onclick = () => jumpToReaderSearchMatch(readerSearchIdx + 1);
}
if ($("#readerSearchCloseBtn")) {
  $("#readerSearchCloseBtn").onclick = () => closeReaderSearchBar(true);
}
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
if ($("#readerTashkeelToggle")) {
  $("#readerTashkeelToggle").onchange = e => {
    const on = applyReaderTashkeel(e.target.checked, true);
    announceStatus(on ? "تم إظهار التشكيل في النص العربي" : "تم إخفاء التشكيل في النص العربي");
  };
}
$$("#readerAutoScrollSpeedGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const spd = applyReaderAutoScrollSpeed(Number(btn.dataset.speed), true);
    announceStatus(`سرعة التمرير التلقائي ${getReaderAutoScrollSpeedLabel(spd)}`);
  };
});
if ($("#readerKeepAwakeToggle")) {
  $("#readerKeepAwakeToggle").onchange = e => {
    const on = applyReaderKeepAwake(e.target.checked, true);
    announceStatus(on ? "تم تفعيل إبقاء الشاشة مضاءة أثناء القراءة" : "تم إيقاف إبقاء الشاشة مضاءة أثناء القراءة");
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
  window.addEventListener("resize", syncReaderHeaderHeight, { passive: true });
  $("#readerView").addEventListener("click", e => {
    const pop = $("#readerTypoPopover");
    const btn = $("#readerTypoBtn");
    if (pop && !pop.hidden && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
      closeReaderTypoPopover(false);
    }
    const srcPop = $("#readerSourcePopover");
    const srcBtn = $("#readerSourceBtn");
    if (srcPop && !srcPop.hidden && !srcPop.contains(e.target) && (!srcBtn || !srcBtn.contains(e.target))) {
      closeReaderSourcePopover(false);
    }
  });
}

// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  syncReaderSaveButton,
  closeReaderTypoPopover,
  closeReaderGuideSheet,
  closeReaderCollectionSheet,
  closeReader,
  syncReciteDockUI,
  acquireReaderWakeLock,
  releaseReaderWakeLock,
  pauseReaderAutoScroll,
  openReaderSearchBar,
  closeReaderSearchBar,
  refreshReaderTextDisplay,
});

export {
  renderReaderItemContent,
  openItemReader
};
// @stitch-module-footer-end
