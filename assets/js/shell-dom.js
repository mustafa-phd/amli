// Shared shell overlay, dialog, popover, chrome-height, focus, batching & deed-filter DOM helpers.
import {
  $,
  setTextIfChanged,
  ic,
  setSvgIcon,
  state,
  coreHooks,
  announceStatus,
  formatArCount,
  AR_DEED_FORMS,
  isDesktopViewport,
  cancelRaf,
  clearTimer,
  lazyHooks,
  notifyBackupDataChanged,
  readLocalStorageJson,
  writeLocalStorageJson,
  safeGetStorageItem,
  safeSetStorageItem,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_LINE_HEIGHTS,
  READER_LINE_HEIGHT_DEFAULT,
  READER_KEEP_AWAKE_DEFAULT,
  READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT,
  itemDetailCache
} from "./state.js";

function formatFilteredDeedsStatus(count, { query = "", remainingOnly = false, scopeLabel = "" } = {}) {
  const countLabel = formatArCount(count, AR_DEED_FORMS.nominative);
  if (query) return `تم العثور على ${countLabel} مطابقة للبحث`;
  const suffix = scopeLabel ? ` ${scopeLabel}` : "";
  return remainingOnly ? `يُعرض ${countLabel} متبقٍ${suffix}` : `يُعرض ${countLabel}${suffix}`;
}

const FIRST_INTERACT_EVENTS = ["pointerdown", "keydown", "click"];
const interactedDocuments = new WeakSet();

function hasUserActivated() {
  if (typeof document !== "undefined" && document !== null && interactedDocuments.has(document)) {
    return true;
  }
  try {
    return Boolean(
      typeof navigator !== "undefined" &&
      navigator &&
      navigator.userActivation &&
      navigator.userActivation.hasBeenActive
    );
  } catch {
    return false;
  }
}

function onFirstUserInteraction(callback, options = {}) {
  if (typeof callback !== "function") return () => {};
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return () => {};
  }
  const doc = document;
  const includeVisibilityHidden = Boolean(options && options.includeVisibilityHidden);
  const quiet = Boolean(options && options.quiet);
  let fired = false;
  let pendingQuiet = false;
  let quietRafId = null;
  let quietTimerId = null;
  let cancelled = false;

  const clearQuietSchedule = () => {
    if (quietRafId !== null) {
      cancelRaf(quietRafId);
      quietRafId = null;
    }
    quietTimerId = clearTimer(quietTimerId);
    pendingQuiet = false;
  };

  const removeListeners = () => {
    for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
      try { doc.removeEventListener(FIRST_INTERACT_EVENTS[i], onInteract, true); } catch {}
    }
    if (includeVisibilityHidden) {
      try { doc.removeEventListener("visibilitychange", onVisChange, true); } catch {}
    }
  };

  const cleanup = () => {
    cancelled = true;
    clearQuietSchedule();
    removeListeners();
  };

  const invoke = ev => {
    if (fired || cancelled) return;
    fired = true;
    clearQuietSchedule();
    removeListeners();
    callback(ev);
  };

  const trigger = (ev, immediate = false) => {
    if (fired || cancelled) return;
    if (!quiet || immediate) {
      invoke(ev);
      return;
    }
    if (pendingQuiet) return;
    pendingQuiet = true;
    for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
      try { doc.removeEventListener(FIRST_INTERACT_EVENTS[i], onInteract, true); } catch {}
    }
    const scheduleTick = () => {
      quietRafId = null;
      if (fired || cancelled) return;
      if (typeof setTimeout === "function") {
        quietTimerId = setTimeout(() => {
          quietTimerId = null;
          invoke(ev);
        }, 0);
      } else {
        invoke(ev);
      }
    };
    if (typeof requestAnimationFrame === "function" && !doc.hidden) {
      quietRafId = requestAnimationFrame(scheduleTick);
    } else {
      scheduleTick();
    }
  };

  const onInteract = ev => {
    try { interactedDocuments.add(doc); } catch {}
    trigger(ev, false);
  };

  const onVisChange = ev => {
    if (doc.visibilityState === "hidden") {
      trigger(ev, true);
    }
  };

  for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
    try { doc.addEventListener(FIRST_INTERACT_EVENTS[i], onInteract, { capture: true, passive: true, once: true }); } catch {}
  }
  if (includeVisibilityHidden) {
    try { doc.addEventListener("visibilitychange", onVisChange, { capture: true, passive: true }); } catch {}
  }
  return cleanup;
}

// --- Shared shell overlay, dialog, chrome & focus helpers ---
const NOTIF_POPOVER_HTML = `<div class="menu status-popover notif-popover" id="notifPopover" role="region" aria-label="حالة الإشعارات" hidden><div class="pop-head"><div class="pop-head-main"><span class="pop-title">إشعارات الأوقات</span><span class="pop-badge" id="notifStateBadge">غير مفعّلة</span></div><button type="button" class="icon-btn sl pop-close-btn focus-inset" id="notifCloseBtn" aria-label="إغلاق نافذة الإشعارات" title="إغلاق">${ic("close", "s20")}</button></div><div class="notif-popover-body"><p class="pop-note" id="notifStatusText" hidden></p><div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">${ic("tune", "s16")}<span>إدارة الإشعارات</span></a><button type="button" class="btn outlined sl pop-action" id="notifDisableBtn" aria-pressed="false">${ic("notifications_off", "s16")}<span>تعطيل الإشعار</span></button></div><ol class="pop-steps" id="notifRecoverySteps" hidden></ol></div></div>`;

const MODAL_ROOT_HTML = `<dialog class="modal-root" id="modalRoot" popover="manual" aria-modal="true" aria-labelledby="dlgTitle" hidden>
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
    <div class="dlg-foot" id="dlgFoot" hidden></div>
  </div>
</dialog>`;

export function ensureNotifPopover() {
  if (typeof document === "undefined") return null;
  const existing = document.getElementById("notifPopover");
  if (existing) return existing;
  const wrap = document.getElementById("notifMenuWrap");
  if (!wrap) return null;
  wrap.insertAdjacentHTML("beforeend", NOTIF_POPOVER_HTML);
  return document.getElementById("notifPopover");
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

export function ensureModalRoot() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("modalRoot");
  if (existing) return existing;
  insertBeforeAnchorOrBody(MODAL_ROOT_HTML, ["bottomNav"]);
  return document.getElementById("modalRoot");
}

const HOSTED_LIVE_REGION_IDS = ["a11yStatus", "a11yAlert"];
const HOSTED_POPOVER_IDS = ["adhanBanner", "snack"];
const HOSTED_OVERLAY_ID_SET = new Set([...HOSTED_LIVE_REGION_IDS, ...HOSTED_POPOVER_IDS]);
const MODAL_FOCUSABLE_SELECTOR = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), details > summary:first-of-type, [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';
const openModalDialogStack = [];
const boundDialogCloseSafeguard = new WeakSet();
const popoverRestoreFocusMap = new WeakMap();
const modalHiddenSiblings = new Map();
let modalGuardsBoundDoc = null;

function pruneModalDialogStack(keepDlg = null) {
  for (let i = openModalDialogStack.length - 1; i >= 0; i--) {
    const dlg = openModalDialogStack[i];
    if (dlg && dlg === keepDlg && dlg.isConnected !== false) continue;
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

function syncModalScrollLock(openingDlg = null) {
  if (typeof document === "undefined" || !document.documentElement) return;
  pruneModalDialogStack(openingDlg);
  if (openModalDialogStack.length > 0) {
    document.documentElement.dataset.modalOpen = "true";
  } else {
    delete document.documentElement.dataset.modalOpen;
  }
}

function syncHostedOverlays(targetHost = getOverlayHost(), { promoteVisible = true } = {}) {
  if (typeof document === "undefined" || !targetHost || typeof targetHost.appendChild !== "function") return null;
  for (const id of HOSTED_LIVE_REGION_IDS) {
    const el = document.getElementById(id);
    if (el && el.parentNode !== targetHost) targetHost.appendChild(el);
  }
  let visiblePopovers = null;
  for (const id of HOSTED_POPOVER_IDS) {
    const pop = document.getElementById(id);
    if (!pop) continue;
    if (pop.parentNode !== targetHost) targetHost.appendChild(pop);
    if (!pop.hidden) {
      if (promoteVisible) showTopLayerPopover(pop, { forcePromote: true });
      else (visiblePopovers || (visiblePopovers = [])).push(pop);
    }
  }
  return visiblePopovers;
}

export function showTopLayerPopover(el, { forcePromote = false } = {}) {
  if (!el) return;
  const isOpen = typeof el.matches === "function" && el.matches(":popover-open");
  const isOpening = Boolean(el.hidden) || (!isOpen && !popoverRestoreFocusMap.has(el));
  if (isOpening && !forcePromote) {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (
      active &&
      active !== document.body &&
      active !== document.documentElement &&
      !isNodeInsideContainer(el, active)
    ) {
      popoverRestoreFocusMap.set(el, active);
    } else if (!active || active === document.body || active === document.documentElement) {
      popoverRestoreFocusMap.delete(el);
    }
  }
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
      if (isOpen && !hostChanged && !forcePromote) return;
      if (isOpen) el.hidePopover?.();
      el.showPopover();
    } catch {}
  }
}

function getModalFallbackFocusTarget(dlg) {
  if (!dlg) return null;
  const firstFocusable = getModalFocusableElements(dlg)[0];
  if (firstFocusable) return firstFocusable;
  if (typeof dlg.querySelector === "function") {
    try {
      const fallback = dlg.querySelector('[tabindex="-1"]:not([hidden])');
      if (fallback && !isElementHiddenOrDisabled(fallback)) return fallback;
    } catch {}
  }
  return dlg;
}

export function hideTopLayerPopover(el, { fallbackTarget = null } = {}) {
  if (!el) return;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const hadFocus = Boolean(active && isNodeInsideContainer(el, active));
  const savedTarget = popoverRestoreFocusMap.get(el) || null;
  popoverRestoreFocusMap.delete(el);
  if (typeof el.hidePopover === "function") {
    try { el.hidePopover(); } catch {}
  }
  el.hidden = true;
  if (typeof document !== "undefined" && document.body && el.parentNode !== document.body && typeof document.body.appendChild === "function") {
    document.body.appendChild(el);
  }
  if (!hadFocus) return;
  const explicitTarget = resolveFocusCandidate(fallbackTarget);
  if (explicitTarget && focusElementSafely(explicitTarget)) return;
  const host = getOverlayHost();
  const savedConnected = Boolean(savedTarget) && savedTarget.isConnected !== false
    && !(typeof Node !== "undefined" && savedTarget instanceof Node && !savedTarget.isConnected);
  if (savedConnected && (!host || isNodeInsideContainer(host, savedTarget)) && focusElementSafely(savedTarget)) return;
  const topModal = getTopModalDialog();
  if (topModal && focusElementSafely(getModalFallbackFocusTarget(topModal))) return;
  const mainEl = (typeof document !== "undefined" && (document.querySelector?.('main[tabindex="-1"]') || $("#mainContent") || $("#readerScroll"))) || null;
  if (mainEl) focusElementSafely(mainEl);
}

function restoreHiddenModalSibling(el, prev) {
  if (!el) return;
  try {
    if (prev === null || prev === undefined) el.removeAttribute?.("aria-hidden");
    else el.setAttribute?.("aria-hidden", prev);
  } catch {}
}

function syncModalBackgroundIsolation() {
  if (typeof document === "undefined" || !document.body) return;
  const topModal = getTopModalDialog();
  if (!topModal) {
    if (modalHiddenSiblings.size) {
      for (const [el, prev] of modalHiddenSiblings) restoreHiddenModalSibling(el, prev);
      modalHiddenSiblings.clear();
    }
    return;
  }
  const desiredHidden = new Set();
  let cur = topModal;
  while (cur && cur !== document.body) {
    const parent = cur.parentNode;
    if (!parent) break;
    const kids = parent.children;
    if (kids && kids.length) {
      for (let i = 0; i < kids.length; i++) {
        const sib = kids[i];
        if (!sib || sib === cur || HOSTED_OVERLAY_ID_SET.has(sib.id)) continue;
        desiredHidden.add(sib);
      }
    }
    cur = parent;
  }
  for (const [el, prev] of modalHiddenSiblings) {
    if (!desiredHidden.has(el)) {
      restoreHiddenModalSibling(el, prev);
      modalHiddenSiblings.delete(el);
    }
  }
  for (const el of desiredHidden) {
    if (!modalHiddenSiblings.has(el)) {
      const prev = typeof el.getAttribute === "function" ? el.getAttribute("aria-hidden") : null;
      modalHiddenSiblings.set(el, prev);
    }
    if (typeof el.getAttribute !== "function" || el.getAttribute("aria-hidden") !== "true") {
      try { el.setAttribute?.("aria-hidden", "true"); } catch {}
    }
  }
}

function getModalFocusableElements(dlg) {
  if (!dlg || typeof dlg.querySelectorAll !== "function") return [];
  let raw = [];
  try { raw = dlg.querySelectorAll(MODAL_FOCUSABLE_SELECTOR); } catch { return []; }
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const el = raw[i];
    if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") continue;
    const cs = getComputedStyleSafe(el);
    if (cs && (cs.display === "none" || cs.visibility === "hidden")) continue;
    out.push(el);
  }
  return out;
}

function onModalDocumentKeydown(e) {
  const topModal = getTopModalDialog();
  if (!topModal || !e) return;
  if (e.key === "Escape") {
    if (e.defaultPrevented) return;
    e.preventDefault();
    let notCanceled = true;
    if (typeof topModal.dispatchEvent === "function") {
      try {
        const ev = typeof Event === "function" ? new Event("cancel", { cancelable: true }) : { type: "cancel", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
        notCanceled = topModal.dispatchEvent(ev) !== false && !ev.defaultPrevented;
      } catch {}
    }
    if (notCanceled) closeNativeDialog(topModal);
    return;
  }
  if (e.key !== "Tab") return;
  const focusables = getModalFocusableElements(topModal);
  if (!focusables.length) {
    e.preventDefault();
    focusElementSafely(getModalFallbackFocusTarget(topModal));
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (e.shiftKey) {
    if (!isNodeInsideContainer(topModal, active) || active === first || active === topModal) {
      e.preventDefault();
      focusElementSafely(last);
    }
  } else if (!isNodeInsideContainer(topModal, active) || active === last) {
    e.preventDefault();
    focusElementSafely(first);
  }
}

function onModalDocumentFocusin(e) {
  const topModal = getTopModalDialog();
  if (!topModal) return;
  const target = e?.target || (typeof document !== "undefined" ? document.activeElement : null);
  if (!target || isNodeInsideContainer(topModal, target)) return;
  focusElementSafely(getModalFallbackFocusTarget(topModal));
}

function detachModalInteractionGuards() {
  if (modalGuardsBoundDoc && typeof modalGuardsBoundDoc.removeEventListener === "function") {
    modalGuardsBoundDoc.removeEventListener("keydown", onModalDocumentKeydown);
    modalGuardsBoundDoc.removeEventListener("focusin", onModalDocumentFocusin, true);
  }
  modalGuardsBoundDoc = null;
}

function syncModalInteractionGuards() {
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  if (openModalDialogStack.length > 0) {
    if (modalGuardsBoundDoc !== document) {
      detachModalInteractionGuards();
      modalGuardsBoundDoc = document;
      document.addEventListener("keydown", onModalDocumentKeydown);
      document.addEventListener("focusin", onModalDocumentFocusin, true);
    }
  } else if (modalGuardsBoundDoc) {
    detachModalInteractionGuards();
  }
}

function syncModalLayerState() {
  syncModalBackgroundIsolation();
  syncModalInteractionGuards();
  syncModalScrollLock();
}

function setDialogOpenFallback(dlg, isOpen) {
  try {
    if (isOpen) dlg.setAttribute?.("open", "");
    else dlg.removeAttribute?.("open");
  } catch {}
  if (Boolean(dlg.open) !== isOpen) {
    try { dlg.open = isOpen; } catch {}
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
      syncModalLayerState();
    });
  }
  dlg.hidden = false;
  try { dlg.setAttribute?.("aria-modal", "true"); } catch {}
  if (typeof dlg.showPopover === "function") {
    try {
      if (typeof dlg.getAttribute !== "function" || dlg.getAttribute("popover") !== "manual") {
        dlg.setAttribute?.("popover", "manual");
      }
    } catch {}
    try {
      const isPopOpen = typeof dlg.matches === "function" && dlg.matches(":popover-open");
      if (!isPopOpen) dlg.showPopover();
    } catch {}
    setDialogOpenFallback(dlg, true);
  } else if (typeof dlg.show === "function" && !dlg.open) {
    try { dlg.show(); } catch {}
  } else {
    setDialogOpenFallback(dlg, true);
  }
  syncModalScrollLock(dlg);
  const visiblePopovers = syncHostedOverlays(dlg, { promoteVisible: false });
  syncModalBackgroundIsolation();
  syncModalInteractionGuards();
  if (visiblePopovers) {
    for (let i = 0; i < visiblePopovers.length; i++) {
      showTopLayerPopover(visiblePopovers[i], { forcePromote: true });
    }
  }
}

export function closeNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  const wasOpen = Boolean(
    dlg.open ||
    (typeof dlg.hasAttribute === "function" && dlg.hasAttribute("open")) ||
    (typeof dlg.matches === "function" && dlg.matches(":popover-open"))
  );
  const usesPopover = typeof dlg.showPopover === "function" && typeof dlg.hidePopover === "function";
  if (usesPopover) {
    try {
      if (typeof dlg.matches !== "function" || dlg.matches(":popover-open")) dlg.hidePopover();
    } catch {}
    setDialogOpenFallback(dlg, false);
    dlg.hidden = true;
    if (wasOpen && typeof dlg.dispatchEvent === "function") {
      try { dlg.dispatchEvent(typeof Event === "function" ? new Event("close") : { type: "close" }); } catch {}
    }
  } else {
    dlg.hidden = true;
    if (typeof dlg.close === "function" && dlg.open) {
      try { dlg.close(); } catch {}
    } else {
      setDialogOpenFallback(dlg, false);
    }
  }
  syncHostedOverlays();
  syncModalLayerState();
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

const chromeSyncState = {
  initialized: false,
  resizeObserver: null,
  mutationObserver: null,
  rafId: null,
  resizeRafId: null,
  pendingResize: null,
  lastAppBarH: null,
  lastStickyClockH: null,
  observedStickyClockH: 0,
  lastBottomNavH: null
};

let focusGuardArmed = false;
function armLazyFocusScrollGuard() {
  if (focusGuardArmed || typeof document === "undefined" || typeof window === "undefined") return;
  focusGuardArmed = true;
  const navKeys = new Set([
    "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"
  ]);
  const onFirstNavKey = e => {
    if (!e || !navKeys.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    document.removeEventListener("keydown", onFirstNavKey, true);
    import("./ui-helpers.js").then(mod => mod.initFocusScrollGuard(e)).catch(() => {});
  };
  document.addEventListener("keydown", onFirstNavKey, true);
}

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
  const hasMm = typeof window !== "undefined" && typeof window.matchMedia === "function";
  const w = typeof window !== "undefined" ? (window.innerWidth || 0) : 0;
  const isTiny = !isDesktop && (hasMm ? window.matchMedia("(max-width: 400px)").matches : (w > 0 && w <= 400));
  const isCompact = !isDesktop && !isTiny && (hasMm ? window.matchMedia("(max-width: 639px)").matches : (w > 0 && w <= 639));
  const hasBottomNav = hasMm
    ? window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches
    : !(w > BOTTOM_NAV_DOCK_MAX_WIDTH);
  const appBarH = isDesktop ? 67 : (isTiny ? 59 : (isCompact ? 56 : 60));
  const bottomNavH = hasBottomNav ? (isTiny ? 57 : 69) : 0;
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
  const prevAppBarH = chromeSyncState.lastAppBarH;
  const appBarChanged = appBarH !== undefined && prevAppBarH !== appBarH;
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
    const isBottomDefault = bottomNavH === defaults.bottomNavH;
    setScopedChromeVar(getBottomNavConsumers(), "--bottom-nav-h", `${bottomNavH}px`, isBottomDefault);
    const wrap = typeof document !== "undefined" && typeof document.querySelector === "function"
      ? document.querySelector(".wrap")
      : null;
    if (wrap && wrap.style) {
      if (isBottomDefault) {
        if (wrap.style.paddingBottom) wrap.style.paddingBottom = "";
      } else {
        wrap.style.paddingBottom = isNarrowBottomNavViewport()
          ? `calc(${bottomNavH}px + var(--fab-clearance) + var(--adhan-banner-clearance) + var(--focus-safe-gap) + env(safe-area-inset-bottom, 0px))`
          : `calc(max(36px, ${bottomNavH}px + var(--fab-clearance) + var(--adhan-banner-clearance) + var(--focus-safe-gap)) + env(safe-area-inset-bottom, 0px))`;
      }
    }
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
  const shouldNotifyAppBar = appBarChanged && !(prevAppBarH === null && appBarH === defaults.appBarH);
  if (shouldNotifyAppBar) notifyChromeHeightSubscribers();
  return shouldNotifyAppBar;
}

export function readEntryBorderBoxHeight(entry, fallback = 0) {
  if (!entry) return fallback;
  if (entry.borderBoxSize) {
    const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
    if (box && Number.isFinite(box.blockSize) && (box.blockSize > 0 || fallback < 0)) {
      return Math.round(box.blockSize);
    }
  }
  if (entry.contentRect && Number.isFinite(entry.contentRect.height) && (entry.contentRect.height > 0 || fallback < 0)) {
    return Math.round(entry.contentRect.height);
  }
  return fallback;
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

function isNarrowBottomNavViewport() {
  return typeof window !== "undefined" && (typeof window.matchMedia === "function"
    ? window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches
    : window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH);
}

function syncChromeHeightsFromCache() {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  const defaults = getCssDefaultChromeHeights();
  const stickyClockBar = document.getElementById("stickyClockBar");
  const isNarrow = isNarrowBottomNavViewport();
  const appBarH = chromeSyncState.lastAppBarH != null ? chromeSyncState.lastAppBarH : defaults.appBarH;
  let stickyClockH = 0;
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible")) {
    if (chromeSyncState.observedStickyClockH > 0) {
      stickyClockH = chromeSyncState.observedStickyClockH;
    } else {
      stickyClockH = Math.max(0, measureRenderedHeight(stickyClockBar, 0));
      if (stickyClockH > 0) chromeSyncState.observedStickyClockH = stickyClockH;
    }
  }
  const bottomNavH = isNarrow
    ? (chromeSyncState.lastBottomNavH != null ? chromeSyncState.lastBottomNavH : defaults.bottomNavH)
    : 0;
  commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults);
}

export function scheduleChromeHeightSync() {
  if (!chromeSyncState.initialized) initChromeHeightSync();
  if (typeof requestAnimationFrame !== "function") {
    if (chromeSyncState.resizeObserver) syncChromeHeightsFromCache();
    else syncChromeHeights();
    return;
  }
  if (chromeSyncState.rafId !== null) return;
  chromeSyncState.rafId = requestAnimationFrame(() => {
    chromeSyncState.rafId = null;
    if (chromeSyncState.resizeObserver) syncChromeHeightsFromCache();
    else syncChromeHeights();
  });
}

export function initChromeHeightSync() {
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
      const isNarrow = isNarrowBottomNavViewport();
      const pending = chromeSyncState.pendingResize || (chromeSyncState.pendingResize = {});
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const target = entry && entry.target;
        if (!target) continue;
        const h = readEntryBorderBoxHeight(entry);
        if (target === appBar) {
          pending.appBarH = h > 0 ? Math.max(48, h) : defaults.appBarH;
        } else if (target === stickyClockBar) {
          const nextStickyH = Math.max(0, h);
          chromeSyncState.observedStickyClockH = nextStickyH;
          pending.stickyClockH = stickyClockBar.classList.contains("is-visible") ? nextStickyH : 0;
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
    const bindFontsReady = () => {
      document.fonts?.ready?.then?.(() => scheduleChromeHeightSync()).catch(() => {});
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(bindFontsReady);
    } else {
      bindFontsReady();
    }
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

export function focusElementSafely(el, { preventScroll = true } = {}) {
  if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") return false;
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
  return true;
}

export function schedulePostPaintFrame(fn) {
  if (typeof fn !== "function") return () => {};
  const isBrowser = typeof process === "undefined";
  if (!isBrowser || typeof setTimeout !== "function") {
    fn();
    return () => {};
  }
  let cancelled = false;
  let rafId = null;
  let timerId = null;
  const run = () => {
    rafId = null;
    timerId = null;
    if (!cancelled) fn();
  };
  const isVisible = typeof document === "undefined" || (!document.hidden && document.visibilityState !== "hidden");
  if (isVisible && typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (cancelled) return;
      timerId = setTimeout(run, 0);
    });
  } else {
    timerId = setTimeout(run, 0);
  }
  return () => {
    cancelled = true;
    cancelRaf(rafId);
    rafId = null;
    timerId = clearTimer(timerId);
  };
}

function scheduleGuardedRafFocus(resolveTarget, isStillValid = null, frames = 1) {
  const run = () => {
    if (typeof isStillValid === "function" && !isStillValid()) return false;
    const el = resolveTarget();
    return el ? focusElementSafely(el) : false;
  };
  if (typeof requestAnimationFrame !== "function") {
    run();
    return () => {};
  }
  let cancelled = false;
  let rafId = null;
  const step = remaining => {
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (cancelled) return;
      if (remaining > 1) step(remaining - 1);
      else run();
    });
  };
  step(frames);
  return () => {
    cancelled = true;
    cancelRaf(rafId);
    rafId = null;
  };
}

export function scheduleCloseFocusRestore(candidates, isStillClosed = null) {
  return scheduleGuardedRafFocus(() => pickFirstFocusableCandidate(candidates), isStillClosed, 1);
}

export function scheduleElementFocus(getTarget, isStillOpen = null) {
  return scheduleGuardedRafFocus(() => (typeof getTarget === "function" ? getTarget() : getTarget), isStillOpen, 2);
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

export function syncDisclosureTrigger(el, options = {}) {
  if (!el) return false;
  const { targetId = "", expanded = false, canExpand = true, haspopup } = options || {};
  const active = Boolean(canExpand);
  const targetExists = Boolean(targetId && typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById(targetId));
  if (active) {
    el.setAttribute("aria-expanded", String(Boolean(expanded)));
    if (targetExists) el.setAttribute("aria-controls", targetId);
    else el.removeAttribute("aria-controls");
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
    } else {
      setTextIfChanged(sr, " — مكتمل");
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
    frameBudgetMs = 0,
    sync = false,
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
  const budgetMs = Number.isFinite(frameBudgetMs) && frameBudgetMs > 0 ? frameBudgetMs : 0;
  const appendSlice = (start, maxEnd, useBudget = false) => {
    const canFrag = typeof document !== "undefined" && typeof document.createDocumentFragment === "function";
    const target = canFrag ? document.createDocumentFragment() : container;
    const mounted = [];
    const startMs = useBudget && budgetMs > 0 ? getNowMs() : 0;
    let end = start;
    for (let i = start; i < maxEnd; i++) {
      const node = typeof renderNode === "function" ? renderNode(list[i], i) : list[i];
      end = i + 1;
      if (node) {
        target.appendChild(node);
        mounted.push(node);
      }
      if (useBudget && budgetMs > 0 && end < maxEnd && (getNowMs() - startMs) >= budgetMs) {
        break;
      }
    }
    if (canFrag && mounted.length) {
      container.appendChild(target);
    }
    if (typeof onChunk === "function") {
      onChunk(mounted, start, end);
    }
    return end;
  };

  if (sync || typeof requestAnimationFrame !== "function") {
    appendSlice(0, total);
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let nextIdx = 0;
  if (syncCount > 0) {
    nextIdx = appendSlice(0, syncCount, false);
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
    const maxEnd = Math.min(nextIdx + stepSize, total);
    nextIdx = appendSlice(nextIdx, maxEnd, true);
    if (nextIdx < total) {
      rafId = requestAnimationFrame(runNextChunk);
    } else if (typeof onComplete === "function") {
      onComplete();
    }
  };

  rafId = requestAnimationFrame(runNextChunk);

  return () => {
    cancelled = true;
    cancelRaf(rafId);
    rafId = null;
  };
}

export function cancelNodeBatch(target, prop = "_cancelBatch") {
  if (!target || typeof target[prop] !== "function") return false;
  const cancel = target[prop];
  target[prop] = null;
  cancel();
  return true;
}

export function reconcileChildOrder(parent, desiredChildren) {
  if (!parent) return;
  const list = Array.isArray(desiredChildren) ? desiredChildren : [];
  if (list.length === 0) {
    while (parent.children.length > 0) {
      const last = parent.lastElementChild || parent.children[parent.children.length - 1];
      if (typeof last.remove === "function") last.remove();
      else parent.removeChild(last);
    }
    return;
  }
  const desiredSet = new Set(list);
  for (let i = parent.children.length - 1; i >= 0; i--) {
    const ch = parent.children[i];
    if (!desiredSet.has(ch)) {
      if (typeof ch.remove === "function") ch.remove();
      else parent.removeChild(ch);
    }
  }
  for (let i = 0; i < list.length; i++) {
    const child = list[i];
    const current = parent.children[i] || null;
    if (current !== child) {
      if (typeof parent.moveBefore === "function" && child.isConnected && parent.isConnected) {
        try {
          parent.moveBefore(child, current);
          continue;
        } catch {}
      }
      if (current) parent.insertBefore(child, current);
      else parent.appendChild(child);
    }
  }
}

export function reconcileNodesInFrames(container, specs, options = {}) {
  const {
    initialCount = 10,
    chunkSize = 10,
    frameBudgetMs = 0,
    renderNode = null,
    reconcile = reconcileChildOrder,
    cancelTarget = container,
    cancelProp = "_cancelBatch",
    useFragmentWhenEmpty = false,
    onCancel = null,
    onComplete = null
  } = options || {};
  const list = Array.isArray(specs) ? specs : [];
  const materialize = typeof renderNode === "function" ? renderNode : (node => node);
  if (!container) return;

  if (list.length > initialCount) {
    let batchDone = false;
    let stopFrames = null;
    const clearHandle = () => {
      if (cancelTarget && cancelTarget[cancelProp] === cancelCurrentBatch) {
        cancelTarget[cancelProp] = null;
      }
    };
    const handleComplete = () => {
      batchDone = true;
      clearHandle();
      if (typeof onComplete === "function") onComplete();
    };
    const cancelCurrentBatch = () => {
      if (stopFrames) stopFrames();
      if (!batchDone && typeof onCancel === "function") onCancel();
    };
    if (cancelTarget) cancelTarget[cancelProp] = cancelCurrentBatch;
    const frameOptions = {
      chunkSize,
      frameBudgetMs,
      renderNode: materialize,
      onComplete: handleComplete
    };
    if (container.children.length === 0) {
      stopFrames = appendNodesInFrames(container, list, { initialCount, ...frameOptions });
    } else {
      const initialNodes = list.slice(0, initialCount).map(materialize);
      if (typeof reconcile === "function") reconcile(container, initialNodes);
      stopFrames = appendNodesInFrames(container, list.slice(initialCount), { initialCount: 0, ...frameOptions });
    }
    if (batchDone) clearHandle();
    return;
  }

  if (
    useFragmentWhenEmpty &&
    container.children.length === 0 &&
    typeof document !== "undefined" &&
    typeof document.createDocumentFragment === "function"
  ) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < list.length; i++) {
      const node = materialize(list[i], i);
      if (node) frag.appendChild(node);
    }
    container.appendChild(frag);
    if (typeof onComplete === "function") onComplete();
    return;
  }

  if (typeof reconcile === "function") {
    reconcile(container, list.map(materialize));
  }
  if (typeof onComplete === "function") onComplete();
}

export function reconcileDeedRowList(container, items, options = {}) {
  if (!container) return;
  const {
    getExistingHeaderKey = null,
    getExistingItemKey = null,
    buildSpecs = null,
    renderHeader = null,
    renderItem = null,
    ...frameOptions
  } = options || {};

  const existingItems = new Map();
  const existingHeaders = new Map();
  const kids = container.children || [];
  for (let i = 0; i < kids.length; i++) {
    const child = kids[i];
    const itemKey = typeof getExistingItemKey === "function" ? getExistingItemKey(child) : "";
    if (itemKey) {
      existingItems.set(itemKey, child);
      continue;
    }
    const headerKey = typeof getExistingHeaderKey === "function" ? getExistingHeaderKey(child) : "";
    if (headerKey) {
      existingHeaders.set(headerKey, child);
    }
  }

  const takeFrom = (map, key) => {
    if (!key) return null;
    const node = map.get(key) || null;
    if (node) map.delete(key);
    return node;
  };
  const takeExistingHeader = key => takeFrom(existingHeaders, key);
  const takeExistingItem = key => takeFrom(existingItems, key);

  const list = Array.isArray(items) ? items : [];
  const desiredSpecs = typeof buildSpecs === "function"
    ? (buildSpecs(list, { existingHeaders, existingItems, takeExistingHeader, takeExistingItem }) || [])
    : list.map(item => ({ type: "item", item, existing: null }));

  const materialize = (spec, idx) => {
    if (spec && spec.type === "header") {
      return typeof renderHeader === "function" ? renderHeader(spec, idx) : spec.existing || null;
    }
    return typeof renderItem === "function" ? renderItem(spec, idx) : spec?.existing || null;
  };

  reconcileNodesInFrames(container, desiredSpecs, {
    ...frameOptions,
    renderNode: materialize
  });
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

export function syncDeedFilterToolbarDom(containerEl, beforeEl, show, filterState, {
  toolbar = null,
  selector = ".w-drawer-toolbar",
  extraClass = "",
  placeholder = "",
  ariaLabel = "",
  resetOnHide = false,
  adoptEarlyInput = false,
  showRemChip = false,
  createShell = createDeedFilterToolbarShell
} = {}) {
  if (!containerEl) return { bar: null, searchInput: null, clearBtn: null, remChip: null, adoptedEarlyInput: false };
  let bar = toolbar || containerEl.querySelector?.(selector) || null;
  if (!show) {
    if (bar) {
      bar._debouncedNotify?.cancel?.();
      bar.remove();
    }
    if (resetOnHide && filterState) {
      filterState.query = "";
      filterState.remainingOnly = false;
    }
    return { bar: null, searchInput: null, clearBtn: null, remChip: null, adoptedEarlyInput: false };
  }
  if (!bar && typeof createShell === "function") {
    bar = createShell({ extraClass, placeholder, ariaLabel });
    if (bar) containerEl.insertBefore(bar, beforeEl);
  }
  if (!bar) return { bar: null, searchInput: null, clearBtn: null, remChip: null, adoptedEarlyInput: false };
  const searchInput = bar.querySelector?.(".w-drawer-search-input") || null;
  const clearBtn = bar.querySelector?.(".w-drawer-clear-btn") || null;
  const remChip = bar.querySelector?.(".w-drawer-filter-chip") || null;
  let adoptedEarlyInput = false;
  if (adoptEarlyInput && !bar._hydrated && searchInput && searchInput.value && filterState && !filterState.query) {
    filterState.query = searchInput.value;
    adoptedEarlyInput = true;
  }
  const query = filterState?.query || "";
  if (searchInput && searchInput.value !== query) {
    searchInput.value = query;
  }
  if (clearBtn) clearBtn.hidden = !query;
  if (remChip) {
    if (showRemChip) remChip.hidden = false;
    const isRem = Boolean(filterState?.remainingOnly);
    remChip.setAttribute("aria-pressed", String(isRem));
    remChip.classList.toggle("active", isRem);
  }
  return { bar, searchInput, clearBtn, remChip, adoptedEarlyInput };
}

function filterDeedsAndFormatStatus(deeds, {
  dateKey = "",
  getDeedId = deed => deed.id || (deed.rawItem ? "m-" + deed.rawItem.id : ""),
  getItemProgress = null,
  remainingOnly = false,
  query = "",
  matchesDeed = null,
  sortDeeds = null,
  scopeLabel = "",
  emptyQueryMsg = "لا توجد أعمال مطابقة للبحث.",
  emptyRemainingMsg = ""
} = {}) {
  const list = Array.isArray(deeds) ? deeds : [];
  let visibleDeeds = list.filter(deed => {
    if (remainingOnly && typeof getItemProgress === "function") {
      const dId = getDeedId(deed);
      if (dId && getItemProgress(deed?.completionDayKey || dateKey, dId).done) return false;
    }
    if (typeof matchesDeed === "function" && !matchesDeed(deed)) return false;
    return true;
  });
  if (typeof sortDeeds === "function" && visibleDeeds.length > 1) {
    visibleDeeds = sortDeeds(visibleDeeds) || visibleDeeds;
  }
  const emptyMode = visibleDeeds.length === 0 && list.length > 0
    ? (query ? "search" : (remainingOnly ? "rem" : "empty"))
    : "";
  const emptyMsg = query ? emptyQueryMsg : emptyRemainingMsg;
  const statusMsg = formatFilteredDeedsStatus(visibleDeeds.length, { query, remainingOnly, scopeLabel });
  return { visibleDeeds, emptyMode, emptyMsg, statusMsg };
}

export function filterHomeDeedsWithQuery(deeds, {
  rawQuery = "",
  remainingOnly = false,
  dateKey,
  scopeLabel,
  emptyRemainingMsg,
  getDeedId = null,
  getItemProgress = null,
  normSearch = null,
  formatDeedMeta = null,
  queryScope = "shelf",
  compileQuery = null,
  matchDeed = null,
  sortDeeds = null,
  onUpgrade = null
} = {}) {
  let compiled = null;
  if (rawQuery && typeof compileQuery === "function") {
    compiled = compileQuery(rawQuery, () => onUpgrade?.(compiled));
  }
  const normQuery = compiled
    ? compiled.normQuery
    : (rawQuery && typeof normSearch === "function" ? normSearch(rawQuery) : "");
  const fallbackTokens = !compiled && normQuery ? normQuery.split(" ").filter(Boolean) : null;
  const result = filterDeedsAndFormatStatus(deeds, {
    dateKey,
    ...(getDeedId ? { getDeedId } : {}),
    getItemProgress,
    remainingOnly,
    query: normQuery,
    scopeLabel,
    emptyRemainingMsg,
    matchesDeed: compiled && typeof matchDeed === "function"
      ? (deed => matchDeed(deed, compiled, queryScope))
      : (fallbackTokens && fallbackTokens.length
        ? (deed => {
          const meta = typeof formatDeedMeta === "function" ? formatDeedMeta(deed) : "";
          const hay = normSearch(`${deed.name || ""} ${meta}`);
          for (let i = 0; i < fallbackTokens.length; i++) {
            if (!hay.includes(fallbackTokens[i])) return false;
          }
          return true;
        })
        : null),
    sortDeeds: compiled && typeof sortDeeds === "function"
      ? (matched => sortDeeds(matched, compiled))
      : null
  });
  return { normQuery, ...result };
}

export function ensureSharedShell() {
  armLazyFocusScrollGuard();
}

Object.assign(coreHooks, {
  isDesktopViewport,
  subscribeDesktopViewport
});

const SILENT_WAV_DATA_URI = "data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA";

function isWebKitGestureAudioEngine() {
  const ua = typeof navigator !== "undefined" && typeof navigator.userAgent === "string" ? navigator.userAgent : "";
  if (!ua) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /AppleWebKit/i.test(ua) && !/Chrome|Chromium|Android|Firefox|Edg\//i.test(ua);
}

function resolveGestureUnlockPlan(res) {
  if (!res) return null;
  if (typeof res === "object") {
    const primeAudio = Boolean(res.primeAudio);
    const primeContext = Boolean(res.primeContext);
    return (primeAudio || primeContext) ? { primeAudio, primeContext } : null;
  }
  return { primeAudio: true, primeContext: true };
}

const GESTURE_AUDIO_UNLOCK_EVENTS = Object.freeze(["touchend", "click", "keydown"]);
const NON_ACTIVATING_KEYS = new Set([
  "Tab", "Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock",
  "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Home", "End", "PageUp", "PageDown", "Insert", "ContextMenu",
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"
]);

function isNonActivatingGestureEvent(e) {
  if (!e || e.type !== "keydown") return false;
  const ua = typeof navigator !== "undefined" ? navigator.userActivation : null;
  if (ua && ua.isActive === false) return true;
  if (typeof e.key === "string" && NON_ACTIVATING_KEYS.has(e.key) && ua?.isActive !== true) return true;
  return false;
}

let pendingGestureAudioUnlock = null;

function unlockGestureAudio({ primeAudio = true, primeContext = true, onAudioSettled = null, onContextSettled = null } = {}) {
  const ctxRes = primeContext ? getSharedAudioContext({ resume: true, returnResumePromise: true }) : null;
  const ctx = ctxRes?.ctx || null;
  const ctxResumePromise = ctxRes?.resumePromise || null;
  if (primeContext && typeof onContextSettled === "function") {
    if (ctxResumePromise) {
      ctxResumePromise.then(
        () => onContextSettled(ctx?.state === "running"),
        () => onContextSettled(false)
      );
    } else {
      onContextSettled(Boolean(ctx && ctx.state === "running"));
    }
  }
  let audioPrimed = false;
  let audioPending = false;
  if (primeAudio) {
    try {
      const currentWin = typeof window !== "undefined" ? window : null;
      const AudioCtor = (currentWin && currentWin.Audio)
        || (typeof globalThis !== "undefined" && globalThis.Audio);
      if (typeof AudioCtor === "function") {
        const existing = lazyHooks._unlockedAudioEl;
        if (existing && existing instanceof AudioCtor) {
          audioPrimed = true;
          onAudioSettled?.(true);
        } else if (
          pendingGestureAudioUnlock
          && pendingGestureAudioUnlock.ctor === AudioCtor
          && pendingGestureAudioUnlock.win === currentWin
        ) {
          audioPending = true;
          if (typeof onAudioSettled === "function") pendingGestureAudioUnlock.callbacks.push(onAudioSettled);
        } else {
          const audio = new AudioCtor(SILENT_WAV_DATA_URI);
          audio.muted = false;
          audio.preload = "auto";
          const resetSilentAudio = () => {
            if (audio.src === SILENT_WAV_DATA_URI) {
              try { audio.pause?.(); } catch {}
              try { audio.currentTime = 0; } catch {}
              try { audio.muted = false; } catch {}
            }
          };
          const playRes = typeof audio.play === "function" ? audio.play() : null;
          if (playRes && typeof playRes.then === "function") {
            const pending = {
              ctor: AudioCtor,
              win: currentWin,
              audio,
              callbacks: typeof onAudioSettled === "function" ? [onAudioSettled] : []
            };
            pendingGestureAudioUnlock = pending;
            audioPending = true;
            const settlePending = ok => {
              if (pendingGestureAudioUnlock === pending) pendingGestureAudioUnlock = null;
              resetSilentAudio();
              const activeWin = typeof window !== "undefined" ? window : null;
              if (activeWin === currentWin) {
                if (ok) {
                  if (!lazyHooks._unlockedAudioEl || !(lazyHooks._unlockedAudioEl instanceof AudioCtor)) {
                    lazyHooks._unlockedAudioEl = audio;
                  }
                } else if (lazyHooks._unlockedAudioEl === audio) {
                  lazyHooks._unlockedAudioEl = null;
                }
              }
              for (const cb of pending.callbacks.splice(0)) {
                try { cb(ok); } catch {}
              }
            };
            playRes.then(() => settlePending(true), () => settlePending(false));
          } else {
            resetSilentAudio();
            if (!lazyHooks._unlockedAudioEl || !(lazyHooks._unlockedAudioEl instanceof AudioCtor)) {
              lazyHooks._unlockedAudioEl = audio;
            }
            audioPrimed = true;
            onAudioSettled?.(true);
          }
        }
      } else {
        onAudioSettled?.(false);
      }
    } catch {
      onAudioSettled?.(false);
    }
  }
  return Boolean(ctx || audioPrimed || audioPending);
}

let gestureAudioUnlockWin = null;
let gestureAudioUnlockPending = false;
function bindGestureAudioUnlock(shouldUnlock) {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  if (gestureAudioUnlockWin === window) return;
  gestureAudioUnlockWin = window;
  const win = window;
  const detachListeners = () => {
    for (const ev of GESTURE_AUDIO_UNLOCK_EVENTS) {
      try { win.removeEventListener(ev, onGesture, false); } catch {}
    }
    if (gestureAudioUnlockWin === win) gestureAudioUnlockWin = null;
  };
  const rearmIfNeeded = (ok = false) => {
    if (typeof window === "undefined" || window !== win) return;
    const remaining = typeof shouldUnlock === "function"
      ? resolveGestureUnlockPlan(shouldUnlock())
      : (ok ? null : { primeAudio: true, primeContext: true });
    if (remaining) bindGestureAudioUnlock(shouldUnlock);
  };
  const executeUnlock = plan => {
    let pendingCount = (plan.primeAudio ? 1 : 0) + (plan.primeContext ? 1 : 0);
    let allOk = true;
    let dispatched = false;
    let settled = false;
    const finalize = ok => {
      if (settled) return;
      settled = true;
      rearmIfNeeded(ok);
    };
    const handlePartSettled = ok => {
      if (!ok) allOk = false;
      pendingCount--;
      if (dispatched && pendingCount <= 0) finalize(allOk);
    };
    const started = unlockGestureAudio({
      ...plan,
      ...(plan.primeAudio ? { onAudioSettled: handlePartSettled } : {}),
      ...(plan.primeContext ? { onContextSettled: handlePartSettled } : {})
    });
    dispatched = true;
    if (pendingCount <= 0) finalize(Boolean(started && allOk));
  };
  const onGesture = e => {
    if (isNonActivatingGestureEvent(e)) return;
    detachListeners();
    const plan = typeof shouldUnlock === "function"
      ? resolveGestureUnlockPlan(shouldUnlock())
      : { primeAudio: true, primeContext: true };
    if (!plan) return;
    const canDefer = !isWebKitGestureAudioEngine()
      && typeof navigator !== "undefined"
      && navigator.userActivation?.isActive === true
      && typeof requestAnimationFrame === "function"
      && typeof setTimeout === "function";
    if (!canDefer) {
      executeUnlock(plan);
      return;
    }
    if (gestureAudioUnlockPending) return;
    gestureAudioUnlockPending = true;
    const runUnlock = () => {
      gestureAudioUnlockPending = false;
      const latestPlan = typeof shouldUnlock === "function"
        ? resolveGestureUnlockPlan(shouldUnlock())
        : plan;
      if (!latestPlan) return;
      if (typeof navigator !== "undefined" && navigator.userActivation?.isActive !== true) {
        bindGestureAudioUnlock(shouldUnlock);
        return;
      }
      executeUnlock(latestPlan);
    };
    requestAnimationFrame(() => {
      setTimeout(runUnlock, 0);
    });
  };
  for (const ev of GESTURE_AUDIO_UNLOCK_EVENTS) {
    win.addEventListener(ev, onGesture, { passive: true });
  }
}

const WUDU_STEPS = [
  "النية: استحضار نية الوضوء قربةً إلى الله تعالى.",
  "غسل الوجه: غسل ما بين قصاص الشعر إلى الذقن طولاً، وما دارت عليه الإبهام والوسطى عرضاً من الأعلى إلى الأسفل.",
  "غسل اليد اليمنى: من المرفق إلى أطراف الأصابع مع إدخال المرفق.",
  "غسل اليد اليسرى: من المرفق إلى أطراف الأصابع كذلك.",
  "مسح الرأس: مسح مقدم الرأس ببلل الوضوء الباقي في اليد اليمنى من الأعلى إلى الأسفل.",
  "مسح القدم اليمنى: مسح ظاهر القدم اليمنى من أطراف الأصابع إلى الكعبين ببلل اليد.",
  "مسح القدم اليسرى: مسح ظاهر القدم اليسرى من أطراف الأصابع إلى الكعبين ببلل اليد."
];

function getSharedAudioContext({ resume = false, returnResumePromise = false } = {}) {
  try {
    const AudioCtx = (typeof window !== "undefined" && window.AudioContext)
      || (typeof globalThis !== "undefined" && globalThis.AudioContext);
    if (typeof AudioCtx !== "function") return returnResumePromise ? { ctx: null, resumePromise: null } : null;
    let ctx = lazyHooks._sharedAudioCtx;
    if (!ctx || ctx.state === "closed" || !(ctx instanceof AudioCtx)) {
      ctx = new AudioCtx();
      lazyHooks._sharedAudioCtx = ctx;
    }
    let resumePromise = null;
    if (resume && ctx.state === "suspended" && typeof ctx.resume === "function") {
      resumePromise = Promise.resolve(ctx.resume()).catch(() => {});
    }
    return returnResumePromise ? { ctx, resumePromise } : ctx;
  } catch {
    return returnResumePromise ? { ctx: null, resumePromise: null } : null;
  }
}

function playAudioToneNotes(ctx, notes, baseTime = typeof ctx?.currentTime === "number" ? ctx.currentTime : 0) {
  if (!ctx || !Array.isArray(notes) || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") {
    return false;
  }
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startAt = baseTime + (n.start || 0);
    const endAt = startAt + n.dur;
    osc.type = n.type || "sine";
    if (osc.frequency && typeof osc.frequency.setValueAtTime === "function") {
      osc.frequency.setValueAtTime(n.freq, startAt);
      if (n.endFreq != null && typeof osc.frequency.exponentialRampToValueAtTime === "function") {
        osc.frequency.exponentialRampToValueAtTime(n.endFreq, endAt);
      }
    }
    if (gain.gain && typeof gain.gain.setValueAtTime === "function") {
      gain.gain.setValueAtTime(0.0001, startAt);
      if (typeof gain.gain.linearRampToValueAtTime === "function") {
        gain.gain.linearRampToValueAtTime(n.gain, startAt + (n.attack ?? 0.03));
      }
      if (typeof gain.gain.exponentialRampToValueAtTime === "function") {
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
      }
    }
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(endAt + (n.stopTail ?? 0.02));
  }
  return true;
}

let toastEscapeBoundDoc = null;
function onToastDocumentKeydown(e) {
  if (!e || e.key !== "Escape" || e.defaultPrevented || getTopModalDialog()) return;
  const snack = $("#snack");
  if (!snack || snack.hidden) return;
  e.preventDefault();
  dismissToast();
}
function detachToastEscapeGuard() {
  if (toastEscapeBoundDoc && typeof toastEscapeBoundDoc.removeEventListener === "function") {
    toastEscapeBoundDoc.removeEventListener("keydown", onToastDocumentKeydown);
  }
  toastEscapeBoundDoc = null;
}
function syncToastEscapeGuard(active) {
  if (!active || typeof document === "undefined" || typeof document.addEventListener !== "function") {
    detachToastEscapeGuard();
    return;
  }
  if (toastEscapeBoundDoc !== document) {
    detachToastEscapeGuard();
    toastEscapeBoundDoc = document;
    document.addEventListener("keydown", onToastDocumentKeydown);
  }
}
function resetToastAction(btn) {
  if (!btn) return;
  btn.hidden = true; btn.textContent = ""; btn.onclick = null;
}
function resetToastClose(btn) {
  if (!btn) return;
  btn.hidden = true; btn.onclick = null;
}
function cancelPendingToastPopover() {
  cancelRaf(toast._raf);
  toast._raf = null;
}
function dismissToast() {
  detachToastEscapeGuard();
  cancelPendingToastPopover();
  toast._t = clearTimer(toast._t);
  const el = $("#snack"); if (el) hideTopLayerPopover(el);
  resetToastAction($("#snackActionBtn"));
  resetToastClose($("#snackCloseBtn"));
}
function toast(msg, variantOrOptions = "success") {
  const snack = $("#snack"), snackMsg = $("#snackMsg");
  if (!snack || !snackMsg) return;
  const opts = variantOrOptions && typeof variantOrOptions === "object" ? variantOrOptions : { variant: variantOrOptions };
  const variant = opts.variant || "success";
  const snackIcon = $("#snackIcon");
  if (snackIcon) setSvgIcon(snackIcon, (variant === "error" || variant === "warn") ? "error" : variant === "info" ? "info" : "check_circle");
  snackMsg.textContent = msg;
  const actionBtn = $("#snackActionBtn"), closeBtn = $("#snackCloseBtn");
  const hasAction = Boolean(opts.actionLabel && typeof opts.onAction === "function");
  if (actionBtn) {
    if (hasAction) { actionBtn.textContent = opts.actionLabel; actionBtn.hidden = false; actionBtn.onclick = () => { const cb = opts.onAction; dismissToast(); cb(); }; }
    else resetToastAction(actionBtn);
  }
  if (closeBtn) {
    if (hasAction) { closeBtn.hidden = false; closeBtn.onclick = dismissToast; }
    else resetToastClose(closeBtn);
  }
  cancelPendingToastPopover();
  if ((typeof snack.matches === "function" && snack.matches(":popover-open")) || typeof requestAnimationFrame !== "function") showTopLayerPopover(snack);
  else { snack.hidden = false; toast._raf = requestAnimationFrame(() => { toast._raf = null; if (!snack.hidden) showTopLayerPopover(snack); }); }
  syncToastEscapeGuard(hasAction);
  toast._t = clearTimer(toast._t);
  if (!hasAction) {
    toast._t = setTimeout(dismissToast, Number.isFinite(opts.duration) ? opts.duration : 2600);
  }
  if (opts.announce !== false) {
    const baseMsg = typeof opts.announceText === "string" ? opts.announceText : msg;
    const announceMsg = baseMsg && hasAction && typeof opts.announceText !== "string"
      ? `${baseMsg} — يتوفر زر «${opts.actionLabel}»`
      : baseMsg;
    if (announceMsg) announceStatus(announceMsg, { politeness: (variant === "error" || variant === "warn") ? "assertive" : "polite" });
  }
}

function canLoadStylesheets() { return typeof document !== "undefined" && Boolean(document.head) && typeof document.createElement === "function"; }
function loadStylesheetOnce(href, sel, key) {
  const ex = typeof document.querySelector === "function" ? document.querySelector(sel) : null;
  if (ex && (ex.sheet || !key)) return Promise.resolve(true);
  return new Promise(res => {
    const lk = ex || document.createElement("link");
    lk.rel = "stylesheet"; lk.href = href;
    if (key && lk.dataset) lk.dataset[key] = "1";
    if (typeof lk.addEventListener !== "function") { if (!ex) document.head.appendChild(lk); res(true); return; }
    lk.addEventListener("load", () => res(true), { once: true });
    lk.addEventListener("error", () => res(false), { once: true });
    if (!ex) document.head.appendChild(lk);
  });
}
function createStylesheetLoader(href, sel = `link[href^="${href.split("?")[0]}"]`, key = "") {
  let p = null;
  const fn = () => {
    if (fn._ok) return Promise.resolve(true);
    if (!canLoadStylesheets()) { fn._ok = true; return Promise.resolve(true); }
    return p || (p = loadStylesheetOnce(href, sel, key).then(ok => (ok ? (fn._ok = true) : (p = null), ok)));
  };
  fn._ok = false;
  return fn;
}

function buildAccessibleButtonLabel(visibleParts, contextSuffix = "") {
  const list = Array.isArray(visibleParts) ? visibleParts : (visibleParts == null ? [] : [visibleParts]);
  const visible = list.filter(p => p != null).map(p => String(p).replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  const suffix = contextSuffix == null ? "" : String(contextSuffix).replace(/\s+/g, " ").trim();
  return visible && suffix ? `${visible} — ${suffix}` : (visible || suffix);
}

function scheduleIdleWork(fn, timeoutMs = 1500, fallbackDelayMs = 32) {
  if (typeof fn !== "function") return null;
  const useWin = typeof window !== "undefined" && typeof window.requestIdleCallback === "function";
  if (useWin || typeof requestIdleCallback === "function") {
    const id = (useWin ? window.requestIdleCallback : requestIdleCallback)(d => fn(d), { timeout: timeoutMs });
    return () => { if (useWin && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(id); else if (typeof cancelIdleCallback === "function") cancelIdleCallback(id); };
  }
  const tid = setTimeout(() => fn({ didTimeout: true, timeRemaining: () => 0 }), fallbackDelayMs);
  return () => clearTimer(tid);
}
function scheduleAfterFrameIdleWork(fn, timeoutMs = 1500, fallbackDelayMs = 32) {
  if (typeof fn !== "function") return null;
  let off = false, raf = null, stop = null;
  const run = () => { if (!off) stop = scheduleIdleWork(fn, timeoutMs, fallbackDelayMs); };
  if (typeof requestAnimationFrame === "function" && (typeof document === "undefined" || !document.hidden)) raf = requestAnimationFrame(() => { raf = null; run(); });
  else run();
  return () => { off = true; cancelRaf(raf); stop?.(); };
}
function scheduleCooperativeIdleTasks(tasks, { timeoutMs = 1500, fallbackDelayMs = 32, minRemainingMs = 8, turnBudgetMs = 12, afterFrame = true } = {}) {
  const queue = Array.isArray(tasks) ? tasks.filter(fn => typeof fn === "function") : [];
  if (!queue.length) return () => {};
  let off = false, idx = 0, stop = null;
  const scheduleNext = first => {
    if (off || idx >= queue.length) return;
    const scheduler = first && afterFrame ? scheduleAfterFrameIdleWork : scheduleIdleWork;
    stop = scheduler(deadline => {
      stop = null;
      if (off) return;
      const startMs = getNowMs();
      do {
        const fn = queue[idx++];
        if (fn) fn();
      } while (
        !off &&
        idx < queue.length &&
        !deadline?.didTimeout &&
        typeof deadline?.timeRemaining === "function" &&
        deadline.timeRemaining() > minRemainingMs &&
        (getNowMs() - startMs) < turnBudgetMs
      );
      if (!off && idx < queue.length) {
        const tid = setTimeout(() => { stop = null; scheduleNext(false); }, 0);
        stop = () => clearTimer(tid);
      }
    }, timeoutMs, first ? fallbackDelayMs : 0);
  };
  scheduleNext(true);
  return () => { off = true; stop?.(); stop = null; };
}

function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { t = clearTimer(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.cancel = () => { t = clearTimer(t); };
  return d;
}
const HTML_ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = str => String(str ?? "").replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch]);
function setSkeletonState(el, loading, text) {
  if (!el) return;
  if (loading) {
    el.setAttribute("data-sk", "");
    el.setAttribute("aria-hidden", "true");
    if (text !== undefined) el.textContent = "\u00A0";
  } else {
    el.removeAttribute("data-sk");
    el.removeAttribute("aria-hidden");
    if (text !== undefined) el.textContent = text;
  }
}

const PRAYER_STATION_IDS = new Set(["nafila_fajr", "shuruq", "nafila_dhuhr", "nafila_asr", "nafila_maghrib", "ghufayla", "watira", "layl"]);
function shouldIncludeWuduForItem(it) {
  return Boolean(it && it.requires_wudu === true);
}
const shouldIncludeWuduForStation = st => Boolean(st && (st.rawItem ? shouldIncludeWuduForItem(st.rawItem) : (st.category === "prayer" || PRAYER_STATION_IDS.has(st.id))));
function getAccordionItems(steps, opts = {}) {
  if (!Array.isArray(steps) || !steps.length) return [];
  const mapped = steps.map((st, i) => ({ title: st.title, icon: i === 0 ? "accessibility_new" : (i === steps.length - 1 ? "task_alt" : "menu_book"), body: `<p>${st.text}</p>` }));
  if (opts.includeWudu === false) return mapped;
  const wuduItem = { title: "الوضوء الكامل خطوة بخطوة", icon: "water_drop", body: `<ol>${WUDU_STEPS.map(s => `<li>${s}</li>`).join("")}</ol>` };
  if (opts.wuduFirst) { mapped.unshift(wuduItem); return mapped; }
  const wIdx = steps.findIndex(st => typeof st?.title === "string" && st.title.includes("النهوض والاستعداد"));
  const nIdx = wIdx !== -1 ? wIdx + 1 : steps.findIndex(st => typeof st?.title === "string" && st.title.includes("النية"));
  mapped.splice(wIdx !== -1 ? wIdx + 1 : (nIdx !== -1 ? nIdx : Math.min(1, mapped.length)), 0, wuduItem);
  return mapped;
}

const DEFAULT_GUIDE_WAKING = "النهوض بسكينة وطمأنينة، وتنظيف الفم (بالسواك أو المضمضة)، واستحضار الخشوع والتفرغ للعبادة.";
const DEFAULT_GUIDE_CLOSING = "الختام بالصلاة على محمد وآل محمد، ثم سجدة الشكر أو الدعاء بالقبول وقضاء الحوائج وتعجيل الفرج.";
function renderProgressBadgeHtml(dateKey, itemId, totalSteps, progOverride = null) {
  const prog = progOverride || coreHooks.getItemProgress?.(dateKey, itemId) || { done: false, steps: [] };
  if (prog.done) {
    return `<span class="prog-badge done taqabbal-badge">${ic("check_circle-fill", "s16")}<span>تقبل الله</span></span>`;
  }
  if (prog.steps.length > 0) {
    return `<span class="prog-badge partial">${prog.steps.length}/${totalSteps}</span>`;
  }
  return "";
}
function getItemAccordionCount(it) {
  if (!it || it.entry_kind === "structural_note" || it.entry_kind === "reference_note") return 0;
  const c = itemDetailCache.get(it.id), m = c ? { ...it, ...c } : it, g = m.guide || {};
  let n = 2;
  if (typeof m.fadila === "string" && m.fadila.trim()) n++;
  const wt = typeof g.waking === "string" ? g.waking.trim() : "";
  if (wt && wt !== DEFAULT_GUIDE_WAKING) n++;
  const ct = typeof g.closing === "string" ? g.closing.trim() : "";
  if (ct && ct !== DEFAULT_GUIDE_CLOSING) n++;
  if (m.after_ziyarah) n++;
  if (shouldIncludeWuduForItem(it)) n++;
  return n;
}

const clampReaderFontSize = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(READER_FONT_MIN, Math.min(READER_FONT_MAX, Math.round(n))) : READER_FONT_DEFAULT; };
const computeAppFontSizePx = s => Math.max(12, Math.min(16, Math.round((13 + (clampReaderFontSize(s) - READER_FONT_DEFAULT) * 0.25) * 10) / 10));
const computeUiFontScale = s => Math.round((computeAppFontSizePx(s) / 13) * 10000) / 10000;
function pickNearestOption(v, opts, fb) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fb;
  let best = fb, bd = Infinity;
  for (const o of opts) { const d = Math.abs(o - n); if (d < bd) { bd = d; best = o; } }
  return best;
}
const normalizeReaderLineHeight = v => pickNearestOption(v, READER_LINE_HEIGHTS, READER_LINE_HEIGHT_DEFAULT);
const normalizeReaderAutoScrollSpeed = v => pickNearestOption(v, READER_AUTO_SCROLL_SPEEDS, READER_AUTO_SCROLL_SPEED_DEFAULT);
const isWakeLockSupported = () => typeof navigator !== "undefined" && Boolean(navigator.wakeLock && typeof navigator.wakeLock.request === "function");

function saveReaderPrefsToStorage() {
  writeLocalStorageJson(READER_PREFS_KEY, {
    fontSize: state.readerFontSize, lineHeight: state.readerLineHeight, sepia: Boolean(state.readerSepia),
    showTashkeel: state.readerShowTashkeel !== false,
    keepAwake: typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT,
    autoScrollSpeed: normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed)
  });
  safeSetStorageItem(READER_FONT_SIZE_KEY, String(state.readerFontSize));
  notifyBackupDataChanged();
}

function applyReaderPrefs(p = {}, persist = false) {
  const fontSize = clampReaderFontSize(p.fontSize ?? state.readerFontSize), lineHeight = normalizeReaderLineHeight(p.lineHeight ?? state.readerLineHeight);
  const sepia = typeof p.sepia === "boolean" ? p.sepia : Boolean(state.readerSepia), showTashkeel = typeof p.showTashkeel === "boolean" ? p.showTashkeel : state.readerShowTashkeel !== false;
  const tashkeelChanged = state.readerShowTashkeel !== showTashkeel;
  const keepAwake = typeof p.keepAwake === "boolean" ? p.keepAwake : (typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT);
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(p.autoScrollSpeed ?? state.readerAutoScrollSpeed);
  const next = { fontSize, lineHeight, sepia, showTashkeel, keepAwake, autoScrollSpeed };
  Object.assign(state, { readerFontSize: fontSize, readerLineHeight: lineHeight, readerSepia: sepia, readerShowTashkeel: showTashkeel, readerKeepAwake: keepAwake, readerAutoScrollSpeed: autoScrollSpeed });
  const rs = typeof document !== "undefined" ? document.documentElement?.style : null;
  if (rs) { rs.setProperty("--reader-font-size", `${fontSize}px`); rs.setProperty("--ui-font-scale", String(computeUiFontScale(fontSize))); rs.setProperty("--reader-line-height", String(lineHeight)); }
  if (persist) saveReaderPrefsToStorage();
  lazyHooks.syncTypographyControlsUI?.();
  if (tashkeelChanged) lazyHooks.refreshReaderTextDisplay?.();
  lazyHooks.syncReciteDockUI?.();
  return next;
}

let _hRdrSt = null, _hRdrRaw, _hRdrFont;
function rehydrateReaderPrefsFromStorage({ skipIfUnchanged = false } = {}) {
  const st = typeof localStorage !== "undefined" ? localStorage : null, raw = safeGetStorageItem(READER_PREFS_KEY), rf = raw ? null : safeGetStorageItem(READER_FONT_SIZE_KEY);
  if (skipIfUnchanged && _hRdrSt === st && _hRdrRaw === raw && _hRdrFont === rf) return;
  const next = { fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false, showTashkeel: true, keepAwake: READER_KEEP_AWAKE_DEFAULT, autoScrollSpeed: READER_AUTO_SCROLL_SPEED_DEFAULT };
  try {
    if (raw) {
      const p = readLocalStorageJson(READER_PREFS_KEY, null, { plainObject: true });
      if (p) {
        if (p.fontSize != null) next.fontSize = clampReaderFontSize(p.fontSize);
        if (p.lineHeight != null) next.lineHeight = normalizeReaderLineHeight(p.lineHeight);
        for (const k of ["sepia", "showTashkeel", "keepAwake"]) if (typeof p[k] === "boolean") next[k] = p[k];
        if (p.autoScrollSpeed != null) next.autoScrollSpeed = normalizeReaderAutoScrollSpeed(p.autoScrollSpeed);
      }
    } else if (rf !== null && rf !== "") next.fontSize = clampReaderFontSize(Number(rf));
  } catch {}
  applyReaderPrefs(next, false);
  _hRdrSt = st; _hRdrRaw = raw; _hRdrFont = rf;
}
function loadReaderPrefs({ force = false } = {}) { rehydrateReaderPrefsFromStorage({ skipIfUnchanged: !force }); lazyHooks.reloadCollectionsFromStorage?.({ force }); }

export {
  BOTTOM_NAV_DOCK_MAX_WIDTH,
  getNowMs,
  getComputedStyleSafe,
  isElementRendered,
  isBottomNavDocked,
  isNodeInsideContainer,
  isElementHiddenOrDisabled,
  hasUserActivated,
  onFirstUserInteraction,
  unlockGestureAudio,
  bindGestureAudioUnlock,
  WUDU_STEPS,
  getSharedAudioContext,
  playAudioToneNotes,
  toast,
  dismissToast,
  canLoadStylesheets,
  createStylesheetLoader,
  buildAccessibleButtonLabel,
  scheduleIdleWork,
  scheduleAfterFrameIdleWork,
  scheduleCooperativeIdleTasks,
  debounce,
  escapeHtml,
  setSkeletonState,
  shouldIncludeWuduForStation,
  getAccordionItems,
  DEFAULT_GUIDE_WAKING,
  DEFAULT_GUIDE_CLOSING,
  renderProgressBadgeHtml,
  getItemAccordionCount,
  clampReaderFontSize,
  computeUiFontScale,
  normalizeReaderLineHeight,
  normalizeReaderAutoScrollSpeed,
  isWakeLockSupported,
  saveReaderPrefsToStorage,
  applyReaderPrefs,
  rehydrateReaderPrefsFromStorage,
  loadReaderPrefs
};
