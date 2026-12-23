// Shared shell ES module: overlay injector.
// Single source of truth for #notifPopover and #modalRoot (reader & tasbih overlays are lazy-injected).
import { $, $$, state, ic, coreHooks, prefersReducedMotion, announceStatus, isViewportMinWidth } from "./state.js";

const NOTIF_POPOVER_HTML = `<div class="menu status-popover notif-popover" id="notifPopover" role="region" aria-label="حالة الإشعارات" hidden><div class="pop-head"><div class="pop-head-main"><span class="pop-title">إشعارات الأوقات</span><span class="pop-badge" id="notifStateBadge">غير مفعّلة</span></div><button type="button" class="icon-btn sl pop-close-btn focus-inset" id="notifCloseBtn" aria-label="إغلاق نافذة الإشعارات" title="إغلاق">${ic("close", "s20")}</button></div><p class="pop-note" id="notifStatusText" hidden></p><div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">${ic("tune", "s16")}<span>إدارة الإشعارات</span></a><button type="button" class="btn outlined sl pop-action" id="notifDisableBtn" aria-pressed="false">${ic("notifications_off", "s16")}<span>تعطيل الإشعار</span></button></div><ol class="pop-steps" id="notifRecoverySteps" hidden></ol></div>`;

const MODAL_ROOT_HTML = `<dialog class="modal-root" id="modalRoot" aria-labelledby="dlgTitle" hidden>
  <div class="dialog" id="modalDialog" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="dlgTitle"></h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl source-info-btn" id="dlgSourceBtn" aria-expanded="false" aria-controls="dlgSourcePopover" aria-label="مصدر العمل" title="مصدر العمل" hidden>${ic("info", "s20")}</button>
        <button type="button" class="icon-btn sl" id="dlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button>
      </div>
    </div>
    <div class="source-popover dlg-source-popover" id="dlgSourcePopover" role="region" aria-label="مصدر العمل" tabindex="0" hidden></div>
    <div class="dlg-body" id="dlgBody"></div>
  </div>
</dialog>`;

export function renderDataPending(box) {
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
    btn.onclick = () => coreHooks.retryLoadCatalog?.();
    wrap.appendChild(btn);
  } else {
    p.innerHTML = `${ic("schedule", "s18")}<span>جارٍ تحميل الأعمال والمناسبات...</span>`;
    wrap.appendChild(p);
  }
  box.appendChild(wrap);
}

export function insertBeforeAnchorOrBody(html, anchorIds = []) {
  if (typeof document === "undefined" || !document.body) return;
  for (const id of anchorIds) {
    const anchor = document.getElementById(id);
    if (anchor && anchor.parentNode === document.body) {
      anchor.insertAdjacentHTML("beforebegin", html);
      return;
    }
  }
  document.body.insertAdjacentHTML("beforeend", html);
}

function ensureNotifPopover() {
  if (typeof document === "undefined") return null;
  const existing = document.getElementById("notifPopover");
  if (existing) return existing;
  const wrap = document.getElementById("notifMenuWrap");
  if (!wrap) return null;
  wrap.insertAdjacentHTML("beforeend", NOTIF_POPOVER_HTML);
  return document.getElementById("notifPopover");
}

export function ensureModalRoot() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("modalRoot");
  if (existing) return existing;
  insertBeforeAnchorOrBody(MODAL_ROOT_HTML, ["bottomNav"]);
  return document.getElementById("modalRoot");
}

const HOSTED_LIVE_REGION_IDS = ["a11yStatus", "a11yAlert"];
const HOSTED_POPOVER_IDS = ["adhanBanner", "snack"];
const openModalDialogStack = [];
const boundDialogCloseSafeguard = new WeakSet();

function pruneModalDialogStack() {
  for (let i = openModalDialogStack.length - 1; i >= 0; i--) {
    const dlg = openModalDialogStack[i];
    if (!dlg || dlg.isConnected === false || dlg.open === false || dlg.hidden) {
      openModalDialogStack.splice(i, 1);
    }
  }
}

function getTopModalDialog() {
  pruneModalDialogStack();
  return openModalDialogStack.length ? openModalDialogStack[openModalDialogStack.length - 1] : null;
}

function getOverlayHost() {
  return getTopModalDialog() || (typeof document !== "undefined" ? document.body : null);
}

function removeDialogFromStack(dlg) {
  const idx = openModalDialogStack.lastIndexOf(dlg);
  if (idx === -1) return false;
  openModalDialogStack.splice(idx, 1);
  return true;
}

function syncHostedOverlays(targetHost = getOverlayHost()) {
  if (typeof document === "undefined" || !targetHost || typeof targetHost.appendChild !== "function") return;
  for (const id of HOSTED_LIVE_REGION_IDS) {
    const el = document.getElementById(id);
    if (el && el.parentNode !== targetHost) targetHost.appendChild(el);
  }
  for (const id of HOSTED_POPOVER_IDS) {
    const pop = document.getElementById(id);
    if (!pop) continue;
    if (pop.parentNode !== targetHost) targetHost.appendChild(pop);
    if (!pop.hidden) showTopLayerPopover(pop, { forcePromote: true });
  }
}

export function showTopLayerPopover(el, { forcePromote = false } = {}) {
  if (!el) return;
  const host = getOverlayHost();
  let hostChanged = false;
  if (host && el.parentNode !== host && typeof host.appendChild === "function") {
    host.appendChild(el);
    hostChanged = true;
  }
  if (el.id === "adhanBanner" && chromeSyncState.lastBottomNavH !== null && el.style) {
    const defaults = getCssDefaultChromeHeights();
    if (chromeSyncState.lastBottomNavH !== defaults.bottomNavH || el.style.getPropertyValue("--bottom-nav-h")) {
      el.style.setProperty("--bottom-nav-h", `${chromeSyncState.lastBottomNavH}px`);
    }
  }
  el.hidden = false;
  if (typeof el.showPopover === "function") {
    try {
      const isOpen = typeof el.matches === "function" && el.matches(":popover-open");
      if (isOpen && !hostChanged && !forcePromote) return;
      if (isOpen) el.hidePopover?.();
      el.showPopover();
    } catch {}
  }
}

export function hideTopLayerPopover(el) {
  if (!el) return;
  if (typeof el.hidePopover === "function") {
    try { el.hidePopover(); } catch {}
  }
  el.hidden = true;
  if (typeof document !== "undefined" && document.body && el.parentNode !== document.body && typeof document.body.appendChild === "function") {
    document.body.appendChild(el);
  }
}

export function openNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  openModalDialogStack.push(dlg);
  if (typeof dlg.addEventListener === "function" && !boundDialogCloseSafeguard.has(dlg)) {
    boundDialogCloseSafeguard.add(dlg);
    dlg.addEventListener("close", () => {
      if (removeDialogFromStack(dlg)) syncHostedOverlays();
    });
  }
  dlg.hidden = false;
  syncHostedOverlays(dlg);
  if (typeof dlg.showModal === "function" && !dlg.open) {
    try { dlg.showModal(); } catch {}
  }
}

export function closeNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  dlg.hidden = true;
  if (typeof dlg.close === "function" && dlg.open) {
    try { dlg.close(); } catch {}
  }
  syncHostedOverlays();
}

export function bindDialogBackdropDismiss(dialog, onClose) {
  if (!dialog || typeof dialog.addEventListener !== "function" || typeof onClose !== "function") return;
  let pointerDownOnBackdrop = false;
  dialog.addEventListener("pointerdown", e => {
    pointerDownOnBackdrop = e.target === dialog;
  });
  dialog.addEventListener("pointercancel", () => {
    pointerDownOnBackdrop = false;
  });
  dialog.addEventListener("close", () => {
    pointerDownOnBackdrop = false;
  });
  dialog.addEventListener("click", e => {
    const shouldClose = pointerDownOnBackdrop && e.target === dialog && e.detail !== 0;
    pointerDownOnBackdrop = false;
    if (shouldClose) onClose(e);
  });
}

const BOTTOM_NAV_DOCK_MAX_WIDTH = 839;
const RAPID_KEYBOARD_NAV_MS = 250;
const POINTER_SUPPRESS_MS = 500;
const FLOATING_OBSTACLE_IDS = ["tasbihFab", "readerTasbihFab", "readerScrollTopBtn", "adhanBanner"];
const FOCUS_NAV_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);
const IGNORED_FOCUS_CONTAINERS = "#appBar, #bottomNav, #stickyClockBar, #modalRoot, #readerHeader, #readerGuideSheet, #readerCollectionSheet, #tasbihModalRoot, #tasbihResetModalRoot, #tasbihCustomModalRoot, #tasbihDeleteModalRoot, #adhanBanner";

const chromeSyncState = {
  initialized: false,
  resizeObserver: null,
  mutationObserver: null,
  rafId: null,
  resizeRafId: null,
  pendingResize: null,
  lastAppBarH: null,
  lastStickyClockH: null,
  lastBottomNavH: null
};

const focusGuardState = {
  initialized: false,
  lastInputWasKeyboard: false,
  lastKeyboardEventAt: 0,
  lastPointerEventAt: 0,
  isRapidKeyboardNav: false
};

function getNowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function getComputedStyleSafe(el) {
  return el && typeof window !== "undefined" && typeof window.getComputedStyle === "function"
    ? window.getComputedStyle(el)
    : null;
}

function isElementRendered(el) {
  const style = getComputedStyleSafe(el);
  return Boolean(style && style.display !== "none" && style.visibility !== "hidden");
}

function isBottomNavDocked(bottomNav) {
  if (!bottomNav || typeof window === "undefined") return false;
  if (window.innerWidth > BOTTOM_NAV_DOCK_MAX_WIDTH) return false;
  return isElementRendered(bottomNav);
}

function measureRenderedHeight(el, fallback) {
  if (!el) return 0;
  const rectH = typeof el.getBoundingClientRect === "function" ? (el.getBoundingClientRect().height || 0) : 0;
  const h = Math.round(rectH || el.offsetHeight || 0);
  if (h > 0) return h;
  return isElementRendered(el) ? fallback : 0;
}

const chromeHeightSubscribers = new Set();

export function onChromeHeightChange(cb) {
  if (typeof cb !== "function") return () => {};
  chromeHeightSubscribers.add(cb);
  return () => chromeHeightSubscribers.delete(cb);
}

function notifyChromeHeightSubscribers() {
  if (!chromeHeightSubscribers.size) return;
  const payload = {
    appBarH: chromeSyncState.lastAppBarH ?? getCssDefaultChromeHeights().appBarH,
    stickyClockH: chromeSyncState.lastStickyClockH || 0,
    bottomNavH: chromeSyncState.lastBottomNavH || 0
  };
  for (const cb of chromeHeightSubscribers) {
    try { cb(payload); } catch {}
  }
}

const DESKTOP_LAYOUT_MQ = "(min-width: 1024px)";

export function isDesktopViewport() {
  return isViewportMinWidth(1024);
}

export function subscribeDesktopViewport(onChange) {
  if (typeof onChange !== "function" || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  const mq = window.matchMedia(DESKTOP_LAYOUT_MQ);
  if (!mq || typeof mq.addEventListener !== "function") return null;
  const handler = e => onChange(Boolean(e.matches));
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener?.("change", handler);
}

function getCssDefaultChromeHeights() {
  const isDesktop = isDesktopViewport();
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const isTiny = !isDesktop && window.matchMedia("(max-width: 400px)").matches;
    const isCompact = !isDesktop && !isTiny && window.matchMedia("(max-width: 639px)").matches;
    const appBarH = isDesktop ? 67 : (isTiny ? 59 : (isCompact ? 58 : 60));
    const hasBottomNav = window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches;
    const bottomNavH = hasBottomNav ? (isTiny ? 57 : 64) : 0;
    return { appBarH, stickyClockH: 0, bottomNavH };
  }
  const w = typeof window !== "undefined" ? (window.innerWidth || 0) : 0;
  let appBarH = 60;
  if (isDesktop) {
    appBarH = 67;
  } else if (w > 0 && w <= 400) {
    appBarH = 59;
  } else if (w > 0 && w <= 639) {
    appBarH = 58;
  }
  const bottomNavH = w > BOTTOM_NAV_DOCK_MAX_WIDTH ? 0 : (w > 0 && w <= 400 ? 57 : 64);
  return { appBarH, stickyClockH: 0, bottomNavH };
}

function setScopedChromeVar(targets, varName, pxValue, isDefault) {
  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    if (!el || !el.style) continue;
    if (isDefault && !el.style.getPropertyValue(varName)) continue;
    el.style.setProperty(varName, pxValue);
  }
}

function getAppBarConsumers() {
  if (typeof document === "undefined") return [];
  const list = [];
  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar) list.push(stickyClockBar);
  if (typeof document.querySelectorAll === "function") {
    const cards = document.querySelectorAll(".offline-pack-card, .settings-alerts-card, .search-page-section");
    for (let i = 0; i < cards.length; i++) list.push(cards[i]);
  }
  return list;
}

function getBottomNavConsumers() {
  if (typeof document === "undefined") return [];
  const list = [];
  const wrap = typeof document.querySelector === "function" ? document.querySelector(".wrap") : null;
  if (wrap) list.push(wrap);
  const snack = document.getElementById("snack");
  if (snack) list.push(snack);
  const adhanBanner = document.getElementById("adhanBanner");
  if (adhanBanner) list.push(adhanBanner);
  return list;
}

function applyRootScrollPadding(root, appBarH, stickyClockH, bottomNavH, defaults, topChanged, bottomChanged) {
  if (!root || !root.style) return;
  if (topChanged) {
    const isTopDefault = appBarH === defaults.appBarH && stickyClockH === defaults.stickyClockH;
    if (!isTopDefault || root.style.scrollPaddingTop) {
      root.style.scrollPaddingTop = `calc(${appBarH}px + ${stickyClockH}px + var(--focus-safe-gap))`;
    }
  }
  if (bottomChanged) {
    const isBottomDefault = bottomNavH === defaults.bottomNavH;
    if (!isBottomDefault || root.style.scrollPaddingBottom) {
      root.style.scrollPaddingBottom = `calc(${bottomNavH}px + var(--fab-clearance) + var(--adhan-banner-clearance) + var(--focus-safe-gap) + env(safe-area-inset-bottom, 0px))`;
    }
  }
}

function commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults) {
  const appBarChanged = appBarH !== undefined && chromeSyncState.lastAppBarH !== appBarH;
  const stickyChanged = stickyClockH !== undefined && chromeSyncState.lastStickyClockH !== stickyClockH;
  const bottomChanged = bottomNavH !== undefined && chromeSyncState.lastBottomNavH !== bottomNavH;

  if (appBarChanged) {
    chromeSyncState.lastAppBarH = appBarH;
    setScopedChromeVar(getAppBarConsumers(), "--app-bar-h", `${appBarH}px`, appBarH === defaults.appBarH);
  }
  if (stickyChanged) {
    chromeSyncState.lastStickyClockH = stickyClockH;
    const searchSection = typeof document !== "undefined" && typeof document.querySelector === "function"
      ? document.querySelector(".search-page-section")
      : null;
    if (searchSection) {
      setScopedChromeVar([searchSection], "--sticky-clock-h", `${stickyClockH}px`, stickyClockH === defaults.stickyClockH);
    }
  }
  if (bottomChanged) {
    chromeSyncState.lastBottomNavH = bottomNavH;
    setScopedChromeVar(getBottomNavConsumers(), "--bottom-nav-h", `${bottomNavH}px`, bottomNavH === defaults.bottomNavH);
  }

  if (appBarChanged || stickyChanged || bottomChanged) {
    applyRootScrollPadding(
      root,
      chromeSyncState.lastAppBarH ?? defaults.appBarH,
      chromeSyncState.lastStickyClockH ?? defaults.stickyClockH,
      chromeSyncState.lastBottomNavH ?? defaults.bottomNavH,
      defaults,
      appBarChanged || stickyChanged,
      bottomChanged
    );
  }
  if (appBarChanged) notifyChromeHeightSubscribers();
  return appBarChanged;
}

function readEntryBorderBoxHeight(entry) {
  if (!entry) return 0;
  if (entry.borderBoxSize) {
    const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
    if (box && typeof box.blockSize === "number" && box.blockSize > 0) {
      return Math.round(box.blockSize);
    }
  }
  if (entry.contentRect && typeof entry.contentRect.height === "number" && entry.contentRect.height > 0) {
    return Math.round(entry.contentRect.height);
  }
  return 0;
}

export function getCachedChromeHeights() {
  if (chromeSyncState.lastAppBarH !== null) {
    return {
      appBarH: chromeSyncState.lastAppBarH,
      stickyClockH: chromeSyncState.lastStickyClockH || 0,
      bottomNavH: chromeSyncState.lastBottomNavH || 0
    };
  }
  return getCssDefaultChromeHeights();
}

export function syncChromeHeights() {
  if (typeof document === "undefined" || !document.documentElement) {
    return { appBarH: 56, stickyClockH: 0, bottomNavH: 0 };
  }
  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");
  const defaults = getCssDefaultChromeHeights();

  // Batch all DOM geometry reads before style writes to prevent forced reflow thrashing.
  let appBarH = defaults.appBarH;
  if (appBar) {
    const measuredAppBarH = measureRenderedHeight(appBar, defaults.appBarH);
    if (measuredAppBarH > 0) appBarH = Math.max(48, measuredAppBarH);
  }

  let stickyClockH = 0;
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible")) {
    stickyClockH = Math.max(0, measureRenderedHeight(stickyClockBar, 0));
  }

  let bottomNavH = 0;
  if (bottomNav && typeof window !== "undefined" && window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH) {
    bottomNavH = Math.max(0, measureRenderedHeight(bottomNav, defaults.bottomNavH));
  }

  commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults);

  return { appBarH, stickyClockH, bottomNavH };
}

export function scheduleChromeHeightSync() {
  if (typeof requestAnimationFrame !== "function") {
    syncChromeHeights();
    return;
  }
  if (chromeSyncState.rafId !== null) return;
  chromeSyncState.rafId = requestAnimationFrame(() => {
    chromeSyncState.rafId = null;
    syncChromeHeights();
  });
}

function initChromeHeightSync() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (chromeSyncState.initialized) return;
  chromeSyncState.initialized = true;

  window.addEventListener("resize", scheduleChromeHeightSync, { passive: true });

  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");

  if (typeof ResizeObserver === "function") {
    const flushPendingResize = () => {
      chromeSyncState.resizeRafId = null;
      const pending = chromeSyncState.pendingResize;
      chromeSyncState.pendingResize = null;
      if (!pending || !root) return;
      const defaults = getCssDefaultChromeHeights();
      if (!appBar) chromeSyncState.lastAppBarH ??= defaults.appBarH;
      if (!stickyClockBar) chromeSyncState.lastStickyClockH ??= 0;
      if (!bottomNav) chromeSyncState.lastBottomNavH ??= 0;
      commitChromeHeightValues(root, pending, defaults);
    };
    chromeSyncState.resizeObserver = new ResizeObserver(entries => {
      if (!root) return;
      const defaults = getCssDefaultChromeHeights();
      const isNarrow = typeof window.matchMedia === "function"
        ? window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches
        : window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH;
      const pending = chromeSyncState.pendingResize || (chromeSyncState.pendingResize = {});
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const target = entry && entry.target;
        if (!target) continue;
        const h = readEntryBorderBoxHeight(entry);
        if (target === appBar) {
          pending.appBarH = h > 0 ? Math.max(48, h) : defaults.appBarH;
        } else if (target === stickyClockBar) {
          pending.stickyClockH = stickyClockBar.classList.contains("is-visible") ? Math.max(0, h) : 0;
        } else if (target === bottomNav) {
          pending.bottomNavH = isNarrow ? Math.max(0, h) : 0;
        }
      }
      if (typeof requestAnimationFrame === "function") {
        if (chromeSyncState.resizeRafId === null) {
          chromeSyncState.resizeRafId = requestAnimationFrame(flushPendingResize);
        }
      } else {
        flushPendingResize();
      }
    });
    const observeTarget = el => {
      if (!el) return;
      try {
        chromeSyncState.resizeObserver.observe(el, { box: "border-box" });
      } catch {
        chromeSyncState.resizeObserver.observe(el);
      }
    };
    observeTarget(appBar);
    observeTarget(stickyClockBar);
    observeTarget(bottomNav);
  } else {
    scheduleChromeHeightSync();
  }

  if (stickyClockBar && typeof MutationObserver === "function") {
    chromeSyncState.mutationObserver = new MutationObserver(() => {
      scheduleChromeHeightSync();
    });
    chromeSyncState.mutationObserver.observe(stickyClockBar, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }

  const bindFontsReady = () => {
    document.fonts?.ready?.then?.(() => scheduleChromeHeightSync()).catch(() => {});
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(bindFontsReady);
  } else {
    bindFontsReady();
  }
}

function matchesFocusVisible(el) {
  if (!el || typeof el.matches !== "function") return false;
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function readFocusSafeGap() {
  const style = typeof document !== "undefined" ? getComputedStyleSafe(document.documentElement) : null;
  if (!style) return 16;
  const parsed = Number.parseFloat(style.getPropertyValue("--focus-safe-gap"));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 16;
}

function getFocusedTargetBounds(target) {
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  let top = rect.top;
  let bottom = rect.bottom;
  let left = rect.left;
  let right = rect.right;
  const swWrap = typeof target.closest === "function" ? target.closest(".sw") : null;
  if (swWrap) {
    const swRect = swWrap.getBoundingClientRect();
    if (swRect.width > 0 || swRect.height > 0) {
      top = Math.min(top, swRect.top);
      bottom = Math.max(bottom, swRect.bottom);
      left = Math.min(left, swRect.left);
      right = Math.max(right, swRect.right);
    }
  }
  return { top, bottom, left, right, height: bottom - top };
}

function isFloatingObstacleVisible(el) {
  if (!el || el.hidden) return false;
  const style = getComputedStyleSafe(el);
  if (!style || style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") return false;
  const opacity = Number.parseFloat(style.opacity);
  return !(Number.isFinite(opacity) && opacity <= 0.01);
}

function getObstacleBounds(targetBounds = null, targetEl = null) {
  const viewportHeight = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
  let topBound = 0;

  const appBar = document.getElementById("appBar") || document.getElementById("readerHeader");
  let appBarBottom = 0;
  if (appBar && isElementRendered(appBar)) {
    const r = appBar.getBoundingClientRect();
    if (r.height > 0) {
      appBarBottom = Math.max(0, r.bottom);
      topBound = Math.max(topBound, appBarBottom);
    }
  }

  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible") && isElementRendered(stickyClockBar)) {
    const r = stickyClockBar.getBoundingClientRect();
    const h = stickyClockBar.offsetHeight || r.height || 0;
    if (h > 0) {
      topBound = Math.max(topBound, r.bottom, appBarBottom + h);
    }
  }

  let bottomBound = viewportHeight;
  const bottomNav = document.getElementById("bottomNav");
  if (isBottomNavDocked(bottomNav)) {
    const r = bottomNav.getBoundingClientRect();
    if (r.height > 0 && r.top > 0 && r.top < viewportHeight) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  const isNarrowViewport = typeof window !== "undefined" && window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH;
  for (const id of FLOATING_OBSTACLE_IDS) {
    const fab = document.getElementById(id);
    if (!fab || fab === targetEl || (targetEl && isNodeInsideContainer(fab, targetEl))) continue;
    if (!isFloatingObstacleVisible(fab)) continue;
    const r = fab.getBoundingClientRect();
    if (r.height <= 0 || r.width <= 0 || r.top <= 0 || r.top >= viewportHeight) continue;
    const overlapsHorizontally = !targetBounds || (targetBounds.left < r.right + 8 && targetBounds.right > r.left - 8);
    if (isNarrowViewport || overlapsHorizontally) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  return { topBound, bottomBound };
}

function scrollWindowVertical(deltaY, useInstant) {
  if (typeof window === "undefined" || typeof window.scrollBy !== "function") return;
  if (useInstant) {
    const root = document.documentElement;
    const prevScrollBehavior = root ? root.style.scrollBehavior : "";
    if (root) root.style.scrollBehavior = "auto";
    try {
      window.scrollBy({ top: deltaY, behavior: "auto" });
    } finally {
      if (root) root.style.scrollBehavior = prevScrollBehavior;
    }
    return;
  }
  window.scrollBy({ top: deltaY, behavior: "smooth" });
}

function ensureFocusedElementClear(target) {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
  if (target.closest(IGNORED_FOCUS_CONTAINERS)) return;
  if (!target.closest("main.wrap, main.reader-scroll")) return;

  const bounds = getFocusedTargetBounds(target);
  if (!bounds) return;

  const { topBound, bottomBound } = getObstacleBounds(bounds, target);
  const safeGap = readFocusSafeGap();
  const safeTop = topBound + safeGap;
  const safeBottom = bottomBound - safeGap;
  if (safeBottom <= safeTop) return;

  let deltaY = 0;
  if (bounds.top < safeTop) {
    deltaY = bounds.top - safeTop;
  } else if (bounds.bottom > safeBottom) {
    deltaY = bounds.bottom - safeBottom;
  }

  if (Math.abs(deltaY) <= 1) return;

  const useInstant = prefersReducedMotion() || focusGuardState.isRapidKeyboardNav;
  scrollWindowVertical(deltaY, useInstant);
}

function initFocusScrollGuard() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (focusGuardState.initialized) return;
  focusGuardState.initialized = true;

  const markPointerInput = () => {
    focusGuardState.lastInputWasKeyboard = false;
    focusGuardState.isRapidKeyboardNav = false;
    focusGuardState.lastPointerEventAt = getNowMs();
  };

  for (const evt of ["pointerdown", "mousedown", "touchstart"]) {
    document.addEventListener(evt, markPointerInput, { capture: true, passive: true });
  }

  document.addEventListener("keydown", e => {
    if (!e || !FOCUS_NAV_KEYS.has(e.key)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const now = getNowMs();
    focusGuardState.isRapidKeyboardNav =
      focusGuardState.lastKeyboardEventAt > 0 && now - focusGuardState.lastKeyboardEventAt < RAPID_KEYBOARD_NAV_MS;
    focusGuardState.lastKeyboardEventAt = now;
    focusGuardState.lastInputWasKeyboard = true;
  }, true);

  document.addEventListener("focusin", e => {
    const target = e && e.target;
    if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
    const now = getNowMs();
    const isRecentPointer =
      !focusGuardState.lastInputWasKeyboard &&
      focusGuardState.lastPointerEventAt > 0 &&
      now - focusGuardState.lastPointerEventAt < POINTER_SUPPRESS_MS;
    if (isRecentPointer) return;
    if (!focusGuardState.lastInputWasKeyboard && !matchesFocusVisible(target)) return;
    ensureFocusedElementClear(target);
  }, true);
}

function isNodeInsideContainer(container, node) {
  if (!container || !node) return false;
  if (container === node) return true;
  if (typeof container.contains === "function") {
    try {
      return Boolean(container.contains(node));
    } catch {}
  }
  let cur = node.parentNode;
  while (cur) {
    if (cur === container) return true;
    cur = cur.parentNode;
  }
  return false;
}

function isElementHiddenOrDisabled(el) {
  if (!el) return true;
  if (typeof Node !== "undefined" && el instanceof Node && !el.isConnected) return true;
  if (el.hidden === true || el.disabled === true || el.inert === true) return true;
  if (typeof el.hasAttribute === "function" && el.hasAttribute("inert")) return true;
  if (typeof el.closest === "function") {
    try {
      if (el.closest("[hidden], [inert]")) return true;
    } catch {
      if (el.closest("[hidden]")) return true;
    }
  }
  return false;
}

export function focusElementSafely(el) {
  if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  return true;
}

export function scheduleElementFocus(getTarget, isStillOpen = null) {
  const run = () => {
    if (typeof isStillOpen === "function" && !isStillOpen()) return false;
    const el = typeof getTarget === "function" ? getTarget() : getTarget;
    return focusElementSafely(el);
  };
  if (typeof requestAnimationFrame !== "function") {
    run();
    return () => {};
  }
  let cancelled = false;
  let rafId2 = null;
  const rafId1 = requestAnimationFrame(() => {
    if (cancelled) return;
    rafId2 = requestAnimationFrame(() => {
      rafId2 = null;
      if (!cancelled) run();
    });
  });
  return () => {
    cancelled = true;
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId1);
      if (rafId2 !== null) cancelAnimationFrame(rafId2);
    }
  };
}

export function preserveFocusAcrossRender(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  if (!container || typeof document === "undefined") {
    renderFn();
    return;
  }

  const prevActive = document.activeElement;
  const wasInside =
    Boolean(prevActive) &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive);

  if (!wasInside) {
    renderFn();
    return;
  }

  const { getFocusKey, resolveTarget, getFallbackTarget } = options || {};
  const focusKey = typeof getFocusKey === "function"
    ? getFocusKey(prevActive)
    : (prevActive.id || null);

  renderFn();

  const curActive = document.activeElement;
  const isDisconnected = prevActive.isConnected === false;
  const prevUnusable = isElementHiddenOrDisabled(prevActive);
  const focusDropped =
    !curActive ||
    curActive === document.body ||
    curActive === document.documentElement ||
    !isNodeInsideContainer(container, curActive) ||
    isElementHiddenOrDisabled(curActive);

  if (!isDisconnected && !prevUnusable && !focusDropped) return;

  let nextTarget = null;
  if (focusKey != null && focusKey !== "") {
    if (typeof resolveTarget === "function") {
      nextTarget = resolveTarget(focusKey, container);
    } else if (typeof document.getElementById === "function") {
      const byId = document.getElementById(focusKey);
      if (byId && isNodeInsideContainer(container, byId)) {
        nextTarget = byId;
      }
    }
    if (!nextTarget && typeof container.querySelector === "function") {
      try {
        nextTarget = container.querySelector(`#${escapeIdSelector(focusKey)}`);
      } catch {}
    }
  }

  if (nextTarget && isElementHiddenOrDisabled(nextTarget)) {
    nextTarget = null;
  }

  if (!nextTarget && typeof getFallbackTarget === "function") {
    const fallback = getFallbackTarget(container, { focusKey, prevActive });
    if (fallback && !isElementHiddenOrDisabled(fallback)) {
      nextTarget = fallback;
    }
  }

  focusElementSafely(nextTarget);
}

function resolveFocusCandidate(candidate) {
  if (!candidate) return null;
  if (typeof candidate === "function") {
    try { return candidate() || null; } catch { return null; }
  }
  if (typeof candidate === "string") {
    return typeof document !== "undefined" ? document.querySelector(candidate) : null;
  }
  return candidate;
}

function pickFirstFocusableCandidate(candidates, { excludeContainer = null } = {}) {
  const list = Array.isArray(candidates) ? candidates : (candidates ? [candidates] : []);
  for (const item of list) {
    const el = resolveFocusCandidate(item);
    if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") continue;
    if (excludeContainer && isNodeInsideContainer(excludeContainer, el)) continue;
    return el;
  }
  return null;
}

export function transitionContainerSafely(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  const {
    fallbackTargets = [],
    getFallbackTarget = null,
    preferPostRenderFallback = false,
    statusMessage = "",
    statusOptions = null
  } = options || {};

  const candidates = [
    ...(Array.isArray(fallbackTargets) ? fallbackTargets : (fallbackTargets ? [fallbackTargets] : [])),
    ...(typeof getFallbackTarget === "function" ? [() => getFallbackTarget(container)] : [])
  ];

  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const wasInside = Boolean(
    container &&
    prevActive &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive)
  );

  let relocatedBefore = false;
  if (wasInside) {
    const preTarget = pickFirstFocusableCandidate(candidates, { excludeContainer: container });
    if (preTarget) {
      relocatedBefore = focusElementSafely(preTarget);
    }
  }

  renderFn();

  if (wasInside && (preferPostRenderFallback || !relocatedBefore)) {
    const postTarget = pickFirstFocusableCandidate(candidates);
    if (postTarget) {
      focusElementSafely(postTarget);
    }
  } else if (wasInside && typeof document !== "undefined") {
    const curActive = document.activeElement;
    const dropped =
      !curActive ||
      curActive === document.body ||
      curActive === document.documentElement ||
      isElementHiddenOrDisabled(curActive);
    if (dropped) {
      const recoveryTarget = pickFirstFocusableCandidate(candidates);
      if (recoveryTarget) focusElementSafely(recoveryTarget);
    }
  }

  if (statusMessage) {
    announceStatus(statusMessage, statusOptions || {});
  }
}

export function buildEmptyStateNode(options = {}) {
  const {
    tag = "div",
    className = "",
    message = "",
    messageTag = "span",
    actionLabel = "",
    actionClassName = "btn tonal sl btn-sm w-drawer-reset-btn",
    onAction = null
  } = options || {};

  const wrap = document.createElement(tag);
  if (className) wrap.className = className;

  const msgEl = document.createElement(messageTag);
  msgEl.textContent = message;
  wrap.appendChild(msgEl);

  if (actionLabel && typeof onAction === "function") {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    if (actionClassName) actionBtn.className = actionClassName;
    actionBtn.textContent = actionLabel;
    actionBtn.onclick = onAction;
    wrap.appendChild(actionBtn);
  }

  return wrap;
}

export function escapeAttrVal(val) {
  const s = String(val);
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(s)
    : s.replace(/["\\]/g, "\\$&");
}

export function escapeIdSelector(val) {
  const s = String(val);
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(s)
    : s.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

export function syncBoundStepperFocus(container, options = {}) {
  const { decBtn = null, incBtn = null, decDisabled = false, incDisabled = false, fallbackEl = null, onUpdate = null } = options || {};
  const apply = () => {
    if (decBtn) decBtn.disabled = Boolean(decDisabled);
    if (incBtn) incBtn.disabled = Boolean(incDisabled);
    if (typeof onUpdate === "function") onUpdate();
  };
  const pickFallback = () => {
    if (decBtn && !isElementHiddenOrDisabled(decBtn)) return decBtn;
    if (incBtn && !isElementHiddenOrDisabled(incBtn)) return incBtn;
    if (fallbackEl && !isElementHiddenOrDisabled(fallbackEl)) return fallbackEl;
    return null;
  };
  if (container && typeof document !== "undefined") {
    preserveFocusAcrossRender(container, apply, { getFallbackTarget: pickFallback });
    return;
  }
  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const wasOnStepper = Boolean(prevActive && (prevActive === decBtn || prevActive === incBtn));
  apply();
  if (wasOnStepper && isElementHiddenOrDisabled(prevActive)) {
    focusElementSafely(pickFallback());
  }
}

export function syncDisclosureTrigger(el, options = {}) {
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

export function syncChecklistAccordionSteps(container, isStepChecked) {
  if (!container || typeof isStepChecked !== "function") return;
  $$(".acc-item[data-step-index]", container).forEach(item => {
    const idx = parseInt(item.dataset.stepIndex, 10);
    const checked = Boolean(isStepChecked(idx));
    item.classList.toggle("step-done", checked);
    const chk = $(".acc-check", item);
    if (chk) {
      chk.setAttribute("aria-checked", String(checked));
      const box = $(".step-box", chk);
      if (box) box.innerHTML = checked ? ic("check", "s16") : "";
    }
  });
}

export function bindChecklistAccordionToggles(container) {
  if (!container) return;
  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      if (!item) return;
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });
}

export function syncDeedCompletionStatus(btn, isDone) {
  if (!btn) return;
  btn.removeAttribute("aria-label");
  let sr = btn.querySelector?.(".deed-done-sr") || null;
  if (isDone) {
    if (!sr) {
      sr = document.createElement("span");
      sr.className = "sr-only deed-done-sr";
      sr.textContent = " — مكتمل";
      btn.appendChild(sr);
    } else if (sr.textContent !== " — مكتمل") {
      sr.textContent = " — مكتمل";
    }
  } else if (sr) {
    sr.remove();
  }
}

export function syncShelfDeedButtonsCompletion(root, dateKey, getProgressFn) {
  if (!root || typeof getProgressFn !== "function") return;
  root.querySelectorAll(".shelf-deed-btn[data-item-id]").forEach(btn => {
    const dId = btn.dataset.itemId;
    const dDone = Boolean(dId && getProgressFn(dateKey, dId).done);
    btn.classList.toggle("is-done", dDone);
    syncDeedCompletionStatus(btn, dDone);
  });
}

export function appendNodesInFrames(container, items, options = {}) {
  const {
    initialCount = 10,
    chunkSize = 10,
    renderNode = null,
    onChunk = null,
    onComplete = null
  } = options || {};
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  if (!container || !total) {
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  const syncCount = Math.max(0, Math.min(total, Number.isFinite(initialCount) ? Math.floor(initialCount) : 10));
  const stepSize = Math.max(1, Number.isFinite(chunkSize) ? Math.floor(chunkSize) : 10);
  const appendSlice = (start, end) => {
    const canFrag = typeof document !== "undefined" && typeof document.createDocumentFragment === "function";
    const target = canFrag ? document.createDocumentFragment() : container;
    const mounted = [];
    for (let i = start; i < end; i++) {
      const node = typeof renderNode === "function" ? renderNode(list[i], i) : list[i];
      if (!node) continue;
      target.appendChild(node);
      mounted.push(node);
    }
    if (canFrag && mounted.length) {
      container.appendChild(target);
    }
    if (typeof onChunk === "function") {
      onChunk(mounted, start, end);
    }
  };

  if (typeof requestAnimationFrame !== "function") {
    appendSlice(0, total);
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let nextIdx = 0;
  if (syncCount > 0) {
    appendSlice(0, syncCount);
    nextIdx = syncCount;
  }
  if (nextIdx >= total) {
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let cancelled = false;
  let rafId = null;
  const runNextChunk = () => {
    rafId = null;
    if (cancelled || container.isConnected === false) return;
    const end = Math.min(nextIdx + stepSize, total);
    appendSlice(nextIdx, end);
    nextIdx = end;
    if (nextIdx < total) {
      rafId = requestAnimationFrame(runNextChunk);
    } else if (typeof onComplete === "function") {
      onComplete();
    }
  };

  rafId = requestAnimationFrame(runNextChunk);

  return () => {
    cancelled = true;
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
}

export function createDeedFilterToolbarShell({ extraClass = "", placeholder = "", ariaLabel = "" } = {}) {
  const bar = document.createElement("div");
  bar.className = extraClass ? `w-drawer-toolbar ${extraClass}` : "w-drawer-toolbar";
  bar.innerHTML = `
      <div class="sbar w-drawer-search">
        ${ic("search", "s16")}
        <input type="search" class="w-drawer-search-input" placeholder="${placeholder}" aria-label="${ariaLabel}">
        <button type="button" class="icon-btn sl w-drawer-clear-btn" aria-label="مسح البحث" title="مسح" hidden>${ic("close", "s16")}</button>
      </div>
      <button type="button" class="chip sl w-drawer-filter-chip" aria-pressed="false">المتبقي فقط</button>
    `;
  return bar;
}

export function ensureSharedShell() {
  ensureNotifPopover();
  if (typeof document === "undefined" || document.body?.dataset?.page !== "aml") {
    ensureModalRoot();
  }
  initChromeHeightSync();
  initFocusScrollGuard();
}

Object.assign(coreHooks, {
  isDesktopViewport,
  subscribeDesktopViewport,
  ensureModalRoot
});
