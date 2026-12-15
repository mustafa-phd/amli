// Core shared ES module: Shell, Theme/Font Prefs, Hijri Header, Progress/History, IDB Catalog Store & Lazy Overlay Loaders.
import TzDate from "./tz-date.js";
import {
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache
} from "./sunset-boundary.js";
import { ensureSharedShell } from "./shared-shell.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
  HIJRI_CONFIG,
  HIJRI_MONTHS,
  formatGregorianDateAr,
  WUDU_STEPS,
  PROGRESS_KEY,
  LEGACY_COMPLETIONS_KEY,
  DAILY_LOG_KEY,
  DAILY_LOG_MAX_DAYS,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  normalizeQadaLedger,
  TASBIH_STATE_KEY,
  HIJRI_OFFSET_KEY,
  LEGACY_HIJRI_OVERRIDE_KEY,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  RECENT_READS_KEY,
  ADHAN_AUDIO_CACHE,
  ADHAN_CLIPS,
  isAdhanClipMode,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_LINE_HEIGHTS,
  READER_LINE_HEIGHT_DEFAULT,
  READER_KEEP_AWAKE_DEFAULT,
  READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  RECENT_READS_MAX_ITEMS,
  FAVORITES_TAG,
  DEFAULT_LOCATION,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  readOnlineGeocodingEnabled,
  isValidCoords,
  readSavedLocation,
  WORSHIP_TOGGLES,
  TIMER_FILTERS_STORAGE_KEY,
  loadTimerFilters,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  flushTasbihStateSave,
  loadTasbihState,
  buildTasbihLaunchButtonsHtml,
  isSafeObjectKey,
  toPlainObject,
  normalizeUiDigits
} from "./state.js";

const dayMatchCache = new Map();
let alertAudioCtx = null;
let activeAdhanAudio = null;
let activeAdhanBlobUrl = null;
let activeAdhanClipId = null;

// Page-scoped hook dispatchers (overridden by owning page modules)
const getBaseTimes = (...args) => coreHooks.getBaseTimes?.(...args);
const getCachedBaseTimes = (...args) => coreHooks.getCachedBaseTimes?.(...args);
const invalidateWorshipCache = (...args) => {
  invalidateSunsetBoundaryCache();
  return coreHooks.invalidateWorshipCache?.(...args);
};
const renderWorshipTimes = (...args) => coreHooks.renderWorshipTimes?.(...args);
const refreshWorshipProgressUI = (...args) => coreHooks.refreshWorshipProgressUI?.(...args);
const checkStationNotifications = (...args) => coreHooks.checkStationNotifications?.(...args);
const scheduleNextStationAlert = (...args) => coreHooks.scheduleNextStationAlert?.(...args);
const syncScheduleToServiceWorker = (...args) => coreHooks.syncScheduleToServiceWorker?.(...args);
const renderCalendar = (...args) => coreHooks.renderCalendar?.(...args);
const renderDayOccasions = (...args) => coreHooks.renderDayOccasions?.(...args);
const renderLibraryTab = (...args) => coreHooks.renderLibraryTab?.(...args);
const renderOfflineLibraryCard = (...args) => coreHooks.renderOfflineLibraryCard?.(...args);
const refreshOfflinePackStatus = (...args) => coreHooks.refreshOfflinePackStatus?.(...args);
const closeCatModal = (...args) => coreHooks.closeCatModal?.(...args);
const debouncedRenderDayOccasions = {
  cancel: () => coreHooks.debouncedRenderDayOccasions?.cancel?.()
};
function openGlobalSearchModal(triggerEl = null) {
  if (typeof coreHooks.openGlobalSearchModal === "function" && coreHooks.openGlobalSearchModal !== openGlobalSearchModal) {
    return coreHooks.openGlobalSearchModal(triggerEl);
  }
  closeHeaderPopovers();
  dismissToast();
  if (typeof window !== "undefined" && window.location) {
    window.location.href = "calendar.html";
  }
}

function getEffectiveAlertPrefs(override) {
  return normalizeAlertPrefs(override || state.alertPrefs);
}

ensureSharedShell();


function dismissToast() {
  clearTimeout(toast._t);
  toast._t = null;
  const el = $("#snack");
  if (el) el.hidden = true;
  const actionBtn = $("#snackActionBtn");
  if (actionBtn) {
    actionBtn.hidden = true;
    actionBtn.textContent = "";
    actionBtn.onclick = null;
  }
}

function toast(msg, variantOrOptions = "success") {
  const snack = $("#snack");
  const snackMsg = $("#snackMsg");
  if (!snack || !snackMsg) return;
  const opts = variantOrOptions && typeof variantOrOptions === "object"
    ? variantOrOptions
    : { variant: variantOrOptions };
  const variant = opts.variant || "success";
  const iconName = variant === "error" || variant === "warn"
    ? "error"
    : variant === "info"
      ? "info"
      : "check_circle";
  const snackIcon = $("#snackIcon");
  if (snackIcon) setSvgIcon(snackIcon, iconName);
  snackMsg.textContent = msg;
  const actionBtn = $("#snackActionBtn");
  const hasAction = Boolean(opts.actionLabel && typeof opts.onAction === "function");
  if (actionBtn) {
    if (hasAction) {
      actionBtn.textContent = opts.actionLabel;
      actionBtn.hidden = false;
      actionBtn.onclick = () => {
        const cb = opts.onAction;
        dismissToast();
        cb();
      };
    } else {
      actionBtn.hidden = true;
      actionBtn.textContent = "";
      actionBtn.onclick = null;
    }
  }
  snack.hidden = false;
  clearTimeout(toast._t);
  const duration = Number.isFinite(opts.duration) ? opts.duration : (hasAction ? 6000 : 2600);
  toast._t = setTimeout(() => { dismissToast(); }, duration);
}

/* Theme & High-Contrast Mode */
function applyTheme(t, persist = true) {
  const mode = t === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  if ($("#themeMeta")) $("#themeMeta").content = mode === "dark" ? "#0F1512" : "#F5FBF8";
  const settingsToggle = $("#settingsThemeToggle");
  if (settingsToggle) settingsToggle.checked = mode === "dark";
  if (persist) {
    try { localStorage.setItem("mafatih_theme", mode); } catch {}
  }
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") applyTheme(localStorage.getItem("mafatih_theme") || "light", false);

const contrastMQ = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-contrast: more)");
function isHighContrastActive() {
  const attr = document.documentElement.getAttribute("data-contrast");
  if (attr === "high") return true;
  if (attr === "normal") return false;
  return Boolean(contrastMQ && contrastMQ.matches);
}
function syncContrastBtn() {
  const active = isHighContrastActive();
  const settingsToggle = $("#settingsContrastToggle");
  if (settingsToggle) settingsToggle.checked = active;
}
function applyContrast(mode, persist = true) {
  if (mode === "high" || mode === "normal") {
    document.documentElement.setAttribute("data-contrast", mode);
    if (persist) { try { localStorage.setItem("mafatih_contrast", mode); } catch {} }
  } else {
    document.documentElement.removeAttribute("data-contrast");
    if (persist) { try { localStorage.removeItem("mafatih_contrast"); } catch {} }
  }
  syncContrastBtn();
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") applyContrast(localStorage.getItem("mafatih_contrast"), false);
if (contrastMQ && contrastMQ.addEventListener) {
  contrastMQ.addEventListener("change", () => {
    if (!localStorage.getItem("mafatih_contrast")) syncContrastBtn();
  });
}

if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

/* Header Popovers */
const HEADER_POPOVERS = [
  { wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }
];

function closeHeaderPopovers(exceptPanelId = null) {
  let closedTrigger = null;
  HEADER_POPOVERS.forEach(p => {
    const panel = $(p.panel);
    const trigger = $(p.trigger);
    if (!panel || !trigger) return;
    if (exceptPanelId && panel.id === exceptPanelId) return;
    if (!panel.hidden) {
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      closedTrigger = trigger;
    }
  });
  return closedTrigger;
}

function toggleHeaderPopover(panelId, triggerId, onOpen) {
  const panel = $(`#${panelId}`);
  const trigger = $(`#${triggerId}`);
  if (!panel || !trigger) return false;
  const willOpen = panel.hidden;
  closeHeaderPopovers(willOpen ? panelId : null);
  if (willOpen && onOpen) onOpen();
  panel.hidden = !willOpen;
  trigger.setAttribute("aria-expanded", String(willOpen));
  return willOpen;
}

if (typeof document !== "undefined") document.addEventListener("click", e => {
  const insideAny = HEADER_POPOVERS.some(p => e.target.closest(p.wrap));
  if (!insideAny) closeHeaderPopovers();
});

/* Notifications Popover */
function updateAlertCacheStatusUI(text, visible = true) {
  const el = $("#alertCacheStatus");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !visible || !text;
}

function ensureNotifOffsetSection() {
  if (typeof document === "undefined" || typeof $ !== "function") return null;
  let el = $("#alertPreOffsetSelect");
  if (el) return el;
  const soundSec = $("#notifSoundSection");
  if (!soundSec || !soundSec.parentNode) return null;
  const sec = document.createElement("div");
  sec.className = "notif-section";
  sec.id = "notifOffsetSection";
  sec.innerHTML =
    '<label class="notif-section-title" for="alertPreOffsetSelect">التذكير قبل دخول الوقت</label>' +
    '<select class="notif-sound-select" id="alertPreOffsetSelect">' +
      '<option value="0">عند دخول الوقت فقط</option>' +
      '<option value="5">قبل 5 دقائق</option>' +
      '<option value="10">قبل 10 دقائق</option>' +
      '<option value="15">قبل 15 دقيقة</option>' +
    '</select>';
  soundSec.parentNode.insertBefore(sec, soundSec);
  return $("#alertPreOffsetSelect");
}

function syncAlertPrefsUI() {
  const prefs = normalizeAlertPrefs(typeof state !== "undefined" ? state.alertPrefs : null);
  const containers = [$("#settingsAlertsCard")].filter(Boolean);
  containers.forEach(container => {
    if (typeof container.querySelectorAll === "function") {
      container.querySelectorAll("input[data-alert-key]").forEach(input => {
        const key = input.getAttribute("data-alert-key");
        if (key && key in prefs) input.checked = Boolean(prefs[key]);
      });
    }
  });
  const offsetSelect = ensureNotifOffsetSection();
  if (offsetSelect) offsetSelect.value = String(prefs.preAlertMinutes);
  const soundSelect = $("#alertSoundSelect");
  if (soundSelect) {
    if (typeof document !== "undefined" && !soundSelect.querySelector('optgroup[data-adhan-group="1"]')) {
      const grp = document.createElement("optgroup");
      grp.label = "مقاطع الأذان (محفوظة دون إنترنت)";
      grp.setAttribute("data-adhan-group", "1");
      Object.values(ADHAN_CLIPS).forEach(clip => {
        const opt = document.createElement("option");
        opt.value = clip.id;
        opt.textContent = clip.label;
        grp.appendChild(opt);
      });
      soundSelect.appendChild(grp);
    }
    soundSelect.value = prefs.soundMode;
  }
  if (isAdhanClipMode(prefs.soundMode) && typeof isAdhanClipCached === "function") {
    isAdhanClipCached(prefs.soundMode).then(cached => {
      if (normalizeAlertPrefs(state.alertPrefs).soundMode !== prefs.soundMode) return;
      updateAlertCacheStatusUI(cached ? "مقطع الأذان محفوظ للتشغيل دون إنترنت." : "سيُحفظ مقطع الأذان عند المعاينة أو الاختيار.", true);
    }).catch(() => {});
  } else {
    updateAlertCacheStatusUI("", false);
  }
}

function isIosSafariBrowser(uaOverride) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const ua = typeof uaOverride === "string"
    ? uaOverride
    : (nav && typeof nav.userAgent === "string" ? nav.userAgent : "");
  if (!ua) return false;
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua)
    || (/Macintosh/i.test(ua) && nav && Number(nav.maxTouchPoints) > 1);
  return Boolean(isIosDevice && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua));
}

function applyNotifStatusToTarget(target, info) {
  if (!target) return;
  if (target.badge) {
    target.badge.textContent = info.badgeText;
    target.badge.className = info.badgeClass;
  }
  if (target.status) {
    target.status.textContent = info.statusText;
    target.status.hidden = !info.statusText;
  }
  if (target.enableBtn) {
    target.enableBtn.hidden = false;
    target.enableBtn.setAttribute("aria-pressed", String(Boolean(info.isEnabledActive)));
  }
  if (target.disableBtn) {
    target.disableBtn.setAttribute("aria-pressed", String(Boolean(info.isDisabled)));
    target.disableBtn.title = info.isDisabled ? "الإشعارات معطّلة" : "تعطيل الإشعارات";
    target.disableBtn.setAttribute("aria-label", info.isDisabled ? "الإشعارات معطّلة" : "تعطيل الإشعارات");
  }
  if (target.defaultLocWarn) {
    target.defaultLocWarn.hidden = !info.defaultLocWarnVisible;
  }
  if (target.steps) {
    target.steps.innerHTML = info.stepsHtml;
    target.steps.hidden = !info.stepsVisible;
  }
}

function isNotificationsEnabledForPopover() {
  const alertPrefs = normalizeAlertPrefs(typeof state !== "undefined" ? state.alertPrefs : null);
  if (alertPrefs.enabled === false) return false;
  const hasNotificationApi = typeof window !== "undefined" && ("Notification" in window);
  if (hasNotificationApi && Notification.permission === "default") return false;
  return true;
}

function syncNotifBtn() {
  const btn = $("#notifBtn");
  const icon = $("#notifIcon");
  const popoverTarget = {
    badge: $("#notifStateBadge"),
    status: $("#notifStatusText"),
    steps: $("#notifRecoverySteps"),
    defaultLocWarn: $("#notifDefaultLocWarn"),
    disableBtn: $("#notifDisableBtn")
  };
  const settingsTarget = {
    badge: $("#settingsNotifStateBadge"),
    steps: $("#settingsNotifRecoverySteps"),
    defaultLocWarn: $("#settingsNotifDefaultLocWarn"),
    enableBtn: $("#settingsNotifEnableBtn"),
    disableBtn: $("#settingsNotifDisableBtn")
  };
  const hasPopoverTarget = Boolean(popoverTarget.badge || popoverTarget.status || popoverTarget.steps || popoverTarget.disableBtn);
  const hasSettingsTarget = Boolean(settingsTarget.badge || settingsTarget.steps || settingsTarget.disableBtn);
  const isDefaultLoc = Boolean(typeof state !== "undefined" && state.location && state.location.source === "default");
  if (!btn && !hasPopoverTarget && !hasSettingsTarget) return;
  if (btn) btn.hidden = false;
  if (typeof syncAlertPrefsUI === "function") syncAlertPrefsUI();

  const alertPrefs = normalizeAlertPrefs(typeof state !== "undefined" ? state.alertPrefs : null);
  const alertsEnabled = alertPrefs.enabled !== false;
  const hasNotificationApi = typeof window !== "undefined" && ("Notification" in window);
  let iconName = "notifications";
  let btnAriaLabel = "تفعيل الإشعارات";
  let btnTitle = "تفعيل الإشعارات";
  let badgeText = "غير مفعّلة";
  let badgeClass = "pop-badge";
  const statusText = "";
  let enableVisible = false;
  let popoverDefaultLocWarnVisible = false;
  let stepsHtml = "";
  let stepsVisible = false;

  if (!alertsEnabled) {
    iconName = "notifications";
    btnAriaLabel = "تفعيل الإشعارات";
    btnTitle = "تفعيل الإشعارات";
    badgeText = "معطّلة";
    badgeClass = "pop-badge warn";
    enableVisible = true;
  } else if (!hasNotificationApi) {
    const iosSafari = isIosSafariBrowser();
    iconName = "notifications";
    btnAriaLabel = iosSafari
      ? "أضف التطبيق للشاشة الرئيسية لإشعارات iOS"
      : "إشعارات النظام غير مدعومة";
    btnTitle = iosSafari ? "أضف للشاشة الرئيسية لإشعارات iOS" : "إشعارات النظام غير مدعومة";
    badgeText = iosSafari ? "أضف للشاشة" : "غير مدعومة";
    badgeClass = "pop-badge warn";
    if (iosSafari) {
      stepsHtml = [
        "اضغط على زر «مشاركة» (Share) في شريط متصفح سفاري.",
        "اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen) ثم اضغط «إضافة».",
        "افتح التطبيق من أيقونته على الشاشة الرئيسية لتفعيل إشعارات الويب."
      ].map(s => `<li>${s}</li>`).join("");
      stepsVisible = true;
    }
  } else {
    const perm = Notification.permission;
    if (perm === "granted") {
      iconName = "notifications_active";
      btnAriaLabel = "الإشعارات مفعّلة";
      btnTitle = "الإشعارات مفعّلة";
      badgeText = "مفعّلة";
      badgeClass = "pop-badge ok";
      popoverDefaultLocWarnVisible = isDefaultLoc;
    } else if (perm === "denied") {
      iconName = "notifications";
      btnAriaLabel = "الإشعارات محظورة — عرض خطوات التفعيل";
      btnTitle = "الإشعارات محظورة";
      badgeText = "محظورة";
      badgeClass = "pop-badge warn";
      stepsHtml = [
        "اضغط على أيقونة القفل أو إعدادات الموقع بجانب عنوان الصفحة في شريط المتصفح.",
        "افتح قسم «الأذونات» أو «إعدادات الموقع» ثم غيّر خيار «الإشعارات» إلى «سماح».",
        "أعد تحميل الصفحة لتبدأ إشعارات النظام بالعمل تلقائياً."
      ].map(s => `<li>${s}</li>`).join("");
      stepsVisible = true;
    } else {
      iconName = "notifications";
      btnAriaLabel = "تفعيل الإشعارات";
      btnTitle = "تفعيل الإشعارات";
      badgeText = "غير مفعّلة";
      badgeClass = "pop-badge";
      enableVisible = true;
    }
  }

  const isEnabledActive = alertsEnabled && hasNotificationApi && Notification.permission === "granted";
  if (btn) {
    setSvgIcon(icon, iconName);
    btn.setAttribute("aria-label", btnAriaLabel);
    btn.title = btnTitle;
    if (btn.classList) btn.classList.toggle("is-active", isEnabledActive);
    if (!isNotificationsEnabledForPopover()) {
      btn.setAttribute("aria-expanded", "false");
    }
  }
  const baseInfo = {
    badgeText,
    badgeClass,
    statusText,
    enableVisible,
    isEnabledActive,
    isDisabled: !alertsEnabled,
    stepsHtml,
    stepsVisible
  };
  applyNotifStatusToTarget(popoverTarget, {
    ...baseInfo,
    defaultLocWarnVisible: popoverDefaultLocWarnVisible
  });
  applyNotifStatusToTarget(settingsTarget, {
    ...baseInfo,
    defaultLocWarnVisible: isDefaultLoc
  });
}
if (typeof document !== "undefined") syncNotifBtn();
const notifPickCityBtnEl = $("#notifPickCityBtn");
if (notifPickCityBtnEl) {
  notifPickCityBtnEl.onclick = e => {
    e.stopPropagation();
    closeHeaderPopovers();
    openLocationModal($("#notifBtn"));
  };
}
const settingsNotifPickCityBtnEl = $("#settingsNotifPickCityBtn");
if (settingsNotifPickCityBtnEl) {
  settingsNotifPickCityBtnEl.onclick = e => {
    e.stopPropagation();
    openLocationModal(settingsNotifPickCityBtnEl);
  };
}
const notifManageSettingsLinkEl = $("#notifManageSettingsLink");
if (notifManageSettingsLinkEl) {
  notifManageSettingsLinkEl.onclick = e => {
    closeHeaderPopovers();
    if (typeof document !== "undefined" && document.body?.dataset?.page === "settings" && $("#settingsAlertsCard")) {
      e.preventDefault();
      if (typeof coreHooks.focusSettingsAlertsCard === "function") {
        coreHooks.focusSettingsAlertsCard({ updateHash: true });
      }
    }
  };
}
function handleNotifDisableClick(e) {
  if (e && typeof e.stopPropagation === "function") e.stopPropagation();
  const prev = normalizeAlertPrefs(state.alertPrefs);
  if (prev.enabled === false) {
    closeHeaderPopovers();
    syncNotifBtn();
    toast("الإشعارات معطّلة بالفعل.", "info");
    return;
  }
  state.alertPrefs = saveAlertPrefs({ ...prev, enabled: false });
  if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
  const now = new Date();
  const coreStations = (state.stations || []).filter(s => s.isCore);
  if (typeof scheduleNextStationAlert === "function") scheduleNextStationAlert(now, coreStations);
  if (typeof syncScheduleToServiceWorker === "function") syncScheduleToServiceWorker(now, coreStations, true);
  closeHeaderPopovers();
  syncNotifBtn();
  toast("تم تعطيل الإشعارات.", "info");
  announceStatus("تم تعطيل الإشعارات");
}
async function handleNotifEnableClick(e) {
  if (e && typeof e.stopPropagation === "function") e.stopPropagation();
  if (typeof unlockAlertAudio === "function") unlockAlertAudio();
  const prevPrefs = normalizeAlertPrefs(state.alertPrefs);
  const wasDisabled = prevPrefs.enabled === false;
  if (wasDisabled) {
    state.alertPrefs = saveAlertPrefs({ ...prevPrefs, enabled: true });
  }
  if (!("Notification" in window)) {
    if (wasDisabled) {
      const now = new Date();
      const coreStations = (state.stations || []).filter(s => s.isCore);
      if (coreStations.length && typeof scheduleNextStationAlert === "function") {
        scheduleNextStationAlert(now, coreStations);
      }
      toast("تم تفعيل الإشعارات.", "success");
    } else {
      toast("هذا المتصفح لا يدعم إشعارات الويب.", "error");
    }
    syncNotifBtn();
    return;
  }
  if (Notification.permission === "granted") {
    syncNotifBtn();
    const now = new Date();
    const coreStations = (state.stations || []).filter(s => s.isCore);
    if (coreStations.length) {
      checkStationNotifications(now, coreStations);
      scheduleNextStationAlert(now, coreStations);
      syncScheduleToServiceWorker(now, coreStations, true);
    }
    toast("تم تفعيل الإشعارات.", "success");
    announceStatus("تم تفعيل الإشعارات");
    return;
  }
  if (Notification.permission === "denied") {
    syncNotifBtn();
    return;
  }
  const p = await Notification.requestPermission();
  syncNotifBtn();
  if (p === "granted") {
    const isDefaultLoc = Boolean(state.location && state.location.source === "default");
    toast(
      isDefaultLoc
        ? "تم تفعيل الإشعارات، لكنها تستخدم الموقع الافتراضي (العمارة). اختر مدينتك لضبط الأوقات."
        : "تم تفعيل الإشعارات.",
      isDefaultLoc ? "warn" : "success"
    );
    const now = new Date();
    const coreStations = (state.stations || []).filter(s => s.isCore);
    if (coreStations.length) {
      checkStationNotifications(now, coreStations);
      scheduleNextStationAlert(now, coreStations);
      syncScheduleToServiceWorker(now, coreStations, true);
    }
  } else if (p === "denied") {
    toast("تم حظر الإشعارات. يمكنك إعادة تفعيلها من إعدادات الموقع في المتصفح.", "error");
  } else {
    toast("لم يتم تفعيل الإشعارات. يمكنك تفعيلها لاحقاً من زر الجرس.", "warn");
  }
}
const settingsNotifEnableBtnEl = $("#settingsNotifEnableBtn");
if (settingsNotifEnableBtnEl) {
  settingsNotifEnableBtnEl.onclick = handleNotifEnableClick;
}
const notifDisableBtnEl = $("#notifDisableBtn");
if (notifDisableBtnEl) {
  notifDisableBtnEl.onclick = handleNotifDisableClick;
}
const settingsNotifDisableBtnEl = $("#settingsNotifDisableBtn");
if (settingsNotifDisableBtnEl) {
  settingsNotifDisableBtnEl.onclick = handleNotifDisableClick;
}
function bindAlertToggleContainer(container) {
  if (!container || typeof container.querySelectorAll !== "function") return;
  container.querySelectorAll("input[data-alert-key]").forEach(input => {
    input.onchange = () => {
      const key = input.getAttribute("data-alert-key");
      if (!key) return;
      state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), [key]: input.checked });
      const labelText = input.parentElement?.textContent?.trim() || "";
      if (labelText) {
        announceStatus(input.checked ? `تم تفعيل تنبيه ${labelText}` : `تم إيقاف تنبيه ${labelText}`);
      }
      const now = new Date();
      const coreStations = (state.stations || []).filter(s => s.isCore);
      if (coreStations.length) {
        scheduleNextStationAlert(now, coreStations);
        if (typeof window !== "undefined" && ("Notification" in window) && Notification.permission === "granted") {
          syncScheduleToServiceWorker(now, coreStations, true);
        }
      }
    };
  });
}
bindAlertToggleContainer($("#settingsAlertsCard"));
const alertPreOffsetSelectEl = $("#alertPreOffsetSelect");
if (alertPreOffsetSelectEl) {
  alertPreOffsetSelectEl.onchange = () => {
    const mins = Number(alertPreOffsetSelectEl.value);
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), preAlertMinutes: mins });
    const optLabel = alertPreOffsetSelectEl.selectedOptions?.[0]?.textContent?.trim() || "";
    if (optLabel) announceStatus(`تم ضبط التذكير المسبق: ${optLabel}`);
    const now = new Date();
    const coreStations = (state.stations || []).filter(s => s.isCore);
    if (coreStations.length) {
      scheduleNextStationAlert(now, coreStations);
      if (typeof window !== "undefined" && ("Notification" in window) && Notification.permission === "granted") {
        syncScheduleToServiceWorker(now, coreStations, true);
      }
    }
  };
}
const alertSoundSelectEl = $("#alertSoundSelect");
if (alertSoundSelectEl) {
  alertSoundSelectEl.onchange = () => {
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
    const nextMode = alertSoundSelectEl.value;
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), soundMode: nextMode });
    if (isAdhanClipMode(nextMode)) {
      updateAlertCacheStatusUI("جارٍ حفظ مقطع الأذان للتشغيل دون إنترنت...", true);
      if (typeof cacheAdhanClip === "function") {
        cacheAdhanClip(nextMode).then(ok => {
          if (normalizeAlertPrefs(state.alertPrefs).soundMode !== nextMode) return;
          updateAlertCacheStatusUI(
            ok ? "تم حفظ مقطع الأذان للتشغيل دون إنترنت." : "تعذر حفظ المقطع حالياً (تحقق من الاتصال).",
            true
          );
        }).catch(() => {
          updateAlertCacheStatusUI("تعذر حفظ المقطع حالياً.", true);
        });
      }
    } else {
      updateAlertCacheStatusUI("", false);
      if (typeof pruneUnusedAdhanCache === "function") {
        pruneUnusedAdhanCache(null).catch(() => {});
      }
    }
  };
}
const alertSoundPreviewBtnEl = $("#alertSoundPreviewBtn");
if (alertSoundPreviewBtnEl) {
  alertSoundPreviewBtnEl.onclick = async e => {
    e.stopPropagation();
    const prefs = normalizeAlertPrefs(state.alertPrefs);
    if (prefs.soundMode === "off") {
      toast("صوت التنبيه مضبوط على «صامت». اختر نغمة أو مقطع أذان لمعاينته.", "info");
      return;
    }
    if (isAdhanClipMode(prefs.soundMode)) {
      const clip = ADHAN_CLIPS[prefs.soundMode];
      updateAlertCacheStatusUI("جارٍ تجهيز مقطع الأذان...", true);
      const res = typeof playAdhanClip === "function"
        ? await playAdhanClip(prefs.soundMode, { fromUserGesture: true, stationName: clip.label })
        : { played: false };
      if (res && res.cached) {
        updateAlertCacheStatusUI("تم حفظ مقطع الأذان للتشغيل دون إنترنت.", true);
      } else if (res && res.reason === "unavailable") {
        updateAlertCacheStatusUI("المقطع غير محفوظ حالياً دون إنترنت.", true);
        toast("تعذر تحميل مقطع الأذان. تأكد من الاتصال لحفظه أولاً.", "error");
      }
      return;
    }
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    const played = typeof playAlertChime === "function" ? playAlertChime(prefs.soundMode, { fromUserGesture: true }) : false;
    if (!played) {
      toast("تعذر تشغيل معاينة الصوت في هذا المتصفح.", "error");
    }
  };
}
const adhanStopBtnEl = $("#adhanStopBtn");
if (adhanStopBtnEl) {
  adhanStopBtnEl.onclick = () => {
    if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
  };
}
const adhanBannerCloseBtnEl = $("#adhanBannerCloseBtn");
if (adhanBannerCloseBtnEl) {
  adhanBannerCloseBtnEl.onclick = () => {
    if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
  };
}
const adhanBannerPlayBtnEl = $("#adhanBannerPlayBtn");
if (adhanBannerPlayBtnEl) {
  adhanBannerPlayBtnEl.onclick = () => {
    if (typeof handleAdhanBannerPlayClick === "function") {
      handleAdhanBannerPlayClick(adhanBannerPlayBtnEl);
    }
  };
}
if ("serviceWorker" in navigator && typeof navigator.serviceWorker.addEventListener === "function") {
  navigator.serviceWorker.addEventListener("message", e => {
    const data = e && e.data;
    if (data && data.type === "PLAY_ADHAN" && typeof handlePlayAdhanTrigger === "function") {
      handlePlayAdhanTrigger(data.prayerId || "", data.stationName || "");
    }
  });
}
(() => {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const prayerId = params.get("playAdhan");
    if (!prayerId) return;
    params.delete("playAdhan");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash || ""}`;
    if (window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", cleanUrl);
    }
    setTimeout(() => {
      if (typeof handlePlayAdhanTrigger === "function") {
        handlePlayAdhanTrigger(prayerId, "");
      }
    }, 0);
  } catch {}
})();
async function handleNotifBtnClick(e) {
  if (e && typeof e.stopPropagation === "function") e.stopPropagation();
  if (!isNotificationsEnabledForPopover()) {
    closeHeaderPopovers();
    await handleNotifEnableClick(e);
    return;
  }
  syncNotifBtn();
  toggleHeaderPopover("notifPopover", "notifBtn");
}
if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;
if ($("#notifCloseBtn")) $("#notifCloseBtn").onclick = e => {
  e.stopPropagation();
  closeHeaderPopovers();
  if ($("#notifBtn")) $("#notifBtn").focus();
};


/* Hijri Date Utilities */
function applyHijriMonthsTable(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { applied: false, count: 0, changed: false, version: HIJRI_CONFIG.tableVersion || 0 };
  }
  let count = 0;
  let changed = false;
  const assignLen = (y, m, len) => {
    if ((len !== 29 && len !== 30) || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return;
    const key = `${y}-${m}`;
    if (HIJRI_CONFIG.monthLengths[key] !== len) changed = true;
    HIJRI_CONFIG.monthLengths[key] = len;
    count++;
  };
  if (payload.years && typeof payload.years === "object" && !Array.isArray(payload.years)) {
    for (const [yearKey, arr] of Object.entries(payload.years)) {
      if (!/^\d{3,4}$/.test(yearKey) || !Array.isArray(arr) || arr.length !== 12) continue;
      if (!arr.every(v => v === 29 || v === 30)) continue;
      const y = Number.parseInt(yearKey, 10);
      for (let i = 0; i < 12; i++) assignLen(y, i + 1, arr[i]);
    }
  }
  if (payload.monthLengths && typeof payload.monthLengths === "object" && !Array.isArray(payload.monthLengths)) {
    for (const [key, len] of Object.entries(payload.monthLengths)) {
      const m = /^(\d{3,4})-(1[0-2]|[1-9])$/.exec(key);
      if (!m) continue;
      assignLen(Number.parseInt(m[1], 10), Number.parseInt(m[2], 10), len);
    }
  }
  if (typeof payload.anchorGregorian === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.anchorGregorian)) {
    if (HIJRI_CONFIG.anchorGregorian !== payload.anchorGregorian) changed = true;
    HIJRI_CONFIG.anchorGregorian = payload.anchorGregorian;
  }
  if (
    payload.anchorHijri &&
    typeof payload.anchorHijri === "object" &&
    Number.isInteger(payload.anchorHijri.year) &&
    Number.isInteger(payload.anchorHijri.month) &&
    payload.anchorHijri.month >= 1 && payload.anchorHijri.month <= 12 &&
    Number.isInteger(payload.anchorHijri.day) &&
    payload.anchorHijri.day >= 1 && payload.anchorHijri.day <= 30
  ) {
    const a = HIJRI_CONFIG.anchorHijri;
    if (a.year !== payload.anchorHijri.year || a.month !== payload.anchorHijri.month || a.day !== payload.anchorHijri.day) {
      changed = true;
    }
    HIJRI_CONFIG.anchorHijri = {
      year: payload.anchorHijri.year,
      month: payload.anchorHijri.month,
      day: payload.anchorHijri.day
    };
  }
  if (count > 0) {
    const ver = Number.isInteger(payload.version) && payload.version > 0 ? payload.version : 1;
    HIJRI_CONFIG.tableVersion = ver;
    HIJRI_CONFIG.tableSource = "external";
  }
  return { applied: count > 0, count, changed, version: HIJRI_CONFIG.tableVersion || 0 };
}

function parseIntlDigits(raw) {
  const ascii = String(raw ?? "")
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[^\d]/g, "");
  if (!ascii) return NaN;
  return Number.parseInt(ascii, 10);
}

function createIntlUmmAlQuraEngine() {
  const MEAN_LUNAR_MONTH = 29.530588853;
  const REF_YEAR = 1448;
  const REF_UTC_DAY = Math.floor(Date.UTC(2026, 5, 16) / 86400000);
  const MAX_SEARCH_STEPS = 40;
  const monthStartCache = new Map();
  const monthLenCache = new Map();

  let formatter = null;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
      const candidate = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        timeZone: "UTC"
      });
      const resolved = typeof candidate.resolvedOptions === "function" ? candidate.resolvedOptions() : null;
      if (resolved && resolved.calendar === "islamic-umalqura" && typeof candidate.formatToParts === "function") {
        formatter = candidate;
      }
    }
  } catch {
    formatter = null;
  }

  function formatUtcDay(utcDay) {
    if (!formatter) return null;
    try {
      const parts = formatter.formatToParts(new Date(utcDay * 86400000 + 43200000));
      let year = NaN;
      let month = NaN;
      let day = NaN;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.type === "year") year = parseIntlDigits(p.value);
        else if (p.type === "month") month = parseIntlDigits(p.value);
        else if (p.type === "day") day = parseIntlDigits(p.value);
      }
      if (
        Number.isInteger(year) && year >= 1300 && year <= 1600 &&
        Number.isInteger(month) && month >= 1 && month <= 12 &&
        Number.isInteger(day) && day >= 1 && day <= 30
      ) {
        return { year, month, day };
      }
      return null;
    } catch {
      return null;
    }
  }

  const probe = formatter ? formatUtcDay(Math.floor(Date.UTC(2026, 11, 10) / 86400000)) : null;
  const supported = Boolean(probe);

  function fromGregorian(gy, gm, gd) {
    if (!supported) return null;
    const utcDay = Math.floor(Date.UTC(gy, gm - 1, gd) / 86400000);
    return formatUtcDay(utcDay);
  }

  function getMonthStartUtcDay(y, m) {
    if (!supported || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
    const key = `${y}-${m}`;
    if (monthStartCache.has(key)) return monthStartCache.get(key);

    const monthsFromRef = (y - REF_YEAR) * 12 + (m - 1);
    let cur = Math.round(REF_UTC_DAY + monthsFromRef * MEAN_LUNAR_MONTH);
    for (let step = 0; step < MAX_SEARCH_STEPS; step++) {
      const h = formatUtcDay(cur);
      if (!h) {
        monthStartCache.set(key, null);
        return null;
      }
      if (h.year === y && h.month === m) {
        if (h.day === 1) {
          monthStartCache.set(key, cur);
          return cur;
        }
        cur -= (h.day - 1);
        continue;
      }
      const approxDelta = (y - h.year) * 354.367 + (m - h.month) * MEAN_LUNAR_MONTH + (1 - h.day);
      let jump = Math.round(approxDelta);
      if (jump === 0) {
        jump = (h.year < y || (h.year === y && h.month < m)) ? 1 : -1;
      }
      cur += jump;
    }
    monthStartCache.set(key, null);
    return null;
  }

  function getMonthLength(y, m) {
    if (!supported || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
    const key = `${y}-${m}`;
    if (monthLenCache.has(key)) return monthLenCache.get(key);

    const startUtcDay = getMonthStartUtcDay(y, m);
    if (startUtcDay === null) return null;

    const day30 = formatUtcDay(startUtcDay + 29);
    if (!day30) return null;

    const len = (day30.year === y && day30.month === m && day30.day === 30) ? 30 : 29;
    monthLenCache.set(key, len);

    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    const nextKey = `${nextY}-${nextM}`;
    if (!monthStartCache.has(nextKey)) {
      monthStartCache.set(nextKey, startUtcDay + len);
    }
    return len;
  }

  return {
    supported,
    engine: supported ? "islamic-umalqura" : "tabular",
    fromGregorian,
    getMonthStartUtcDay,
    getMonthLength,
    clearCaches() {
      monthStartCache.clear();
      monthLenCache.clear();
    }
  };
}

const HIJRI_INTL = createIntlUmmAlQuraEngine();
HIJRI_CONFIG.calendarEngine = HIJRI_INTL.engine;

function utcDayToLocalDate(utcDay) {
  const d = new Date(utcDay * 86400000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function isHijriLeapYear(y) {
  return ((((11 * y + 14) % 30) + 30) % 30) < 11;
}

function tabularMonthLen(y, m) {
  const override = HIJRI_CONFIG.monthLengths[`${y}-${m}`];
  if (override) return override;
  if (m === 12 && isHijriLeapYear(y)) return 30;
  return m % 2 === 1 ? 30 : 29;
}

function monthLen(y, m) {
  if (HIJRI_INTL.supported) {
    const intlLen = HIJRI_INTL.getMonthLength(y, m);
    if (intlLen === 29 || intlLen === 30) return intlLen;
  }
  return tabularMonthLen(y, m);
}

function compareHijriDates(a, b) {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function diffHijriDays(from, to) {
  const cmp = compareHijriDates(from, to);
  if (cmp === 0) return 0;
  const sign = cmp < 0 ? 1 : -1;
  const start = cmp < 0 ? from : to;
  const end = cmp < 0 ? to : from;
  if (start.year === end.year && start.month === end.month) {
    return sign * (end.day - start.day);
  }
  let days = monthLen(start.year, start.month) - start.day;
  let y = start.year;
  let m = start.month + 1;
  if (m > 12) { m = 1; y++; }
  while (y < end.year || (y === end.year && m < end.month)) {
    days += monthLen(y, m);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  days += end.day;
  return sign * days;
}

function addHijriDays(h, delta) {
  let { year, month, day } = h;
  day += delta;
  while (day > monthLen(year, month)) {
    day -= monthLen(year, month);
    month++;
    if (month > 12) { month = 1; year++; }
  }
  while (day < 1) {
    month--;
    if (month < 1) { month = 12; year--; }
    day += monthLen(year, month);
  }
  return { year, month, day };
}

function getSunsetBoundaryTime(baseTimes) {
  const pt = baseTimes && baseTimes.pt ? baseTimes.pt : baseTimes;
  if (!pt || typeof pt !== "object") return null;
  if (pt.sunset && typeof pt.sunset.getTime === "function" && !Number.isNaN(pt.sunset.getTime())) return pt.sunset;
  if (pt.maghrib && typeof pt.maghrib.getTime === "function" && !Number.isNaN(pt.maghrib.getTime())) return pt.maghrib;
  return null;
}

function getActiveTimeZone() {
  return (typeof state !== "undefined" && state && state.location && typeof state.location.tz === "string")
    ? state.location.tz.trim()
    : "";
}

function getSharedSunsetBoundaries(now = new Date()) {
  const coords = typeof state !== "undefined" && state ? state.coords : null;
  const calcSettings = (typeof state !== "undefined" && state && state.calcSettings) || DEFAULT_CALC_SETTINGS;
  return getSunsetBoundaries(now, coords, calcSettings, getActiveTimeZone());
}

function getSunsetRollover(now = new Date()) {
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date(now);
  const baseTimes = typeof coreHooks.getCachedBaseTimes === "function"
    ? coreHooks.getCachedBaseTimes(ref)?.baseTimes
    : (typeof coreHooks.getBaseTimes === "function"
      ? coreHooks.getBaseTimes(ref)
      : getSharedSunsetBoundaries(ref));
  const boundary = getSunsetBoundaryTime(baseTimes);
  return boundary && ref >= boundary ? 1 : 0;
}

function getIslamicDayContext(now = new Date(), timesOverride = null) {
  const ref = now instanceof Date ? now : new Date(now);
  let pt = timesOverride && timesOverride.pt ? timesOverride.pt : null;
  let prevPt = timesOverride && timesOverride.prevPt ? timesOverride.prevPt : null;
  let nextPt = timesOverride && timesOverride.nextPt ? timesOverride.nextPt : null;

  if (!pt) {
    if (typeof coreHooks.getCachedBaseTimes === "function") {
      const cached = coreHooks.getCachedBaseTimes(ref);
      pt = cached && cached.baseTimes ? cached.baseTimes.pt : null;
      if (!prevPt && cached && cached.prevBaseTimes) prevPt = cached.prevBaseTimes.pt;
      if (!nextPt && cached && cached.nextBaseTimes) nextPt = cached.nextBaseTimes.pt;
      if (!prevPt && cached && cached.baseTimes && cached.baseTimes.prevSunset) {
        prevPt = { sunset: cached.baseTimes.prevSunset };
      }
      if (!nextPt && cached && cached.baseTimes && cached.baseTimes.nextFajr) {
        nextPt = { fajr: cached.baseTimes.nextFajr };
      }
    } else if (typeof coreHooks.getBaseTimes === "function") {
      const base = coreHooks.getBaseTimes(ref);
      pt = base && base.pt ? base.pt : base;
      if (!prevPt && base && base.prevSunset) prevPt = { sunset: base.prevSunset };
      if (!nextPt && base && base.nextFajr) nextPt = { fajr: base.nextFajr };
    } else {
      const boundaries = getSharedSunsetBoundaries(ref);
      if (boundaries) {
        pt = boundaries.pt || { sunset: boundaries.sunset, fajr: boundaries.fajr };
        if (!prevPt && boundaries.prevSunset) prevPt = { sunset: boundaries.prevSunset };
        if (!nextPt && boundaries.nextFajr) nextPt = { fajr: boundaries.nextFajr };
      }
    }
  }

  const activeTz = getActiveTimeZone();
  let phaseCtx;
  if (typeof coreHooks.resolveIslamicDayContext === "function") {
    phaseCtx = coreHooks.resolveIslamicDayContext({ now: ref, pt, prevPt, nextPt, timeZone: activeTz });
  } else {
    const boundary = getSunsetBoundaryTime(pt);
    const sunsetRolled = Boolean(boundary && ref >= boundary);
    const prevBoundary = getSunsetBoundaryTime(prevPt);
    const isBeforePrevSunset = !sunsetRolled && Boolean(prevBoundary && ref < prevBoundary);
    const rollover = sunsetRolled ? 1 : (isBeforePrevSunset ? -1 : 0);
    const hasFajr = Boolean(pt && pt.fajr && typeof pt.fajr.getTime === "function" && !Number.isNaN(pt.fajr.getTime()));
    const isPreFajr = !sunsetRolled && !isBeforePrevSunset && hasFajr && ref < pt.fajr;
    const solarPhase = (sunsetRolled || isPreFajr) ? "night" : "day";
    const civilDate = TzDate.getCivilDate(ref, activeTz);
    const shiftedCivilDate = TzDate.shiftCivilDate(civilDate, rollover);
    const shiftedGreg = TzDate.civilDateToUtcNoon(shiftedCivilDate);
    const islamicDow = shiftedCivilDate.dow;
    let nightStart = null;
    let nightEnd = null;
    if (isPreFajr) {
      nightStart = prevBoundary || (boundary ? new Date(boundary.getTime() - 86400000) : null);
      nightEnd = hasFajr ? pt.fajr : null;
    } else if (isBeforePrevSunset) {
      nightStart = prevBoundary;
      nightEnd = hasFajr ? pt.fajr : null;
    } else {
      nightStart = boundary;
      nightEnd = (nextPt && nextPt.fajr && typeof nextPt.fajr.getTime === "function" && !Number.isNaN(nextPt.fajr.getTime()))
        ? nextPt.fajr
        : (hasFajr ? new Date(pt.fajr.getTime() + 86400000) : null);
    }
    phaseCtx = {
      islamicDow,
      solarPhase,
      nightStart,
      nightEnd,
      sunsetRolled,
      isAfterSunset: sunsetRolled,
      isPreFajr,
      rollover,
      shiftedGreg,
      civilDate,
      shiftedCivilDate
    };
  }

  const {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset,
    isPreFajr,
    rollover,
    shiftedGreg,
    shiftedCivilDate
  } = phaseCtx;

  const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
    ? state.hijriOffset
    : 0;
  const autoHijri = typeof computeAutoHijriDate === "function"
    ? computeAutoHijriDate(ref, rollover, activeTz)
    : null;
  const hijriDate = autoHijri
    ? addHijriDays(autoHijri, offset)
    : ((typeof state !== "undefined" && state && state.hijri) ? state.hijri : null);
  const hijriKey = hijriDate ? getHijriDateKey(hijriDate) : "";
  const gregKey = shiftedCivilDate && shiftedCivilDate.key
    ? shiftedCivilDate.key
    : TzDate.formatCivilDateKey(shiftedGreg.getUTCFullYear(), shiftedGreg.getUTCMonth() + 1, shiftedGreg.getUTCDate());
  const islamicDayKey = hijriKey || gregKey;
  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset,
    isPreFajr,
    rollover,
    shiftedGreg,
    islamicDayKey,
    hijriKey,
    autoHijri,
    hijriDate
  };
}

function hijriToGregorian(y, m, d, now = new Date()) {
  if (HIJRI_INTL.supported) {
    const startUtcDay = HIJRI_INTL.getMonthStartUtcDay(y, m);
    if (startUtcDay !== null) {
      const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
      return utcDayToLocalDate(startUtcDay + (d - 1) - offset);
    }
  }
  const dayOffset = diffHijriDays(state.hijri, { year: y, month: m, day: d });
  const afterSunset = getSunsetRollover(now);
  const shifted = TzDate.shiftCivilDate(TzDate.getCivilDate(now, getActiveTimeZone()), afterSunset + dayOffset);
  return new Date(shifted.year, shifted.month - 1, shifted.day);
}

function getHijriDateKey(h = state.hijri) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${String(h.year).padStart(4, "0")}-${String(h.month).padStart(2, "0")}-${String(h.day).padStart(2, "0")}`;
}

function parseHijriDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 30) return null;
  return { year, month, day };
}

function isLegacyGregorianDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return year >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function isValidHijriDateKey(dateKey) {
  const h = parseHijriDateKey(dateKey);
  if (!h || h.year < 1300 || h.year >= 1900) return false;
  const maxDay = typeof monthLen === "function" ? monthLen(h.year, h.month) : 30;
  return h.day >= 1 && h.day <= maxDay;
}

function addHijriDateKeyDays(hijriOrKey, delta) {
  const h = typeof hijriOrKey === "string" ? parseHijriDateKey(hijriOrKey) : hijriOrKey;
  if (!h) return "";
  return getHijriDateKey(addHijriDays(h, delta));
}

function gregorianKeyToHijriKey(gregKey, offset = null) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(gregKey || ""));
  if (!m) return "";
  const gy = Number(m[1]);
  const gm = Number(m[2]);
  const gd = Number(m[3]);
  if (gy < 1900 || gm < 1 || gm > 12 || gd < 1 || gd > 31) return "";
  let baseHijri = null;
  if (typeof HIJRI_INTL !== "undefined" && HIJRI_INTL && HIJRI_INTL.supported) {
    baseHijri = HIJRI_INTL.fromGregorian(gy, gm, gd);
  }
  if (!baseHijri && typeof HIJRI_CONFIG !== "undefined" && HIJRI_CONFIG && HIJRI_CONFIG.anchorGregorian && HIJRI_CONFIG.anchorHijri) {
    const am = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(HIJRI_CONFIG.anchorGregorian));
    if (am) {
      const diff = Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(Number(am[1]), Number(am[2]) - 1, Number(am[3]))) / 86400000);
      baseHijri = addHijriDays(HIJRI_CONFIG.anchorHijri, diff);
    }
  }
  if (!baseHijri) return "";
  const effOffset = Number.isInteger(offset)
    ? offset
    : ((typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset)) ? state.hijriOffset : 0);
  return getHijriDateKey(effOffset ? addHijriDays(baseHijri, effOffset) : baseHijri);
}

function isValidDateObj(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function resolveHijriDate(now) {
  if (isValidDateObj(now) && typeof computeAutoHijriDate === "function") {
    const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
      ? state.hijriOffset
      : 0;
    return addHijriDays(computeAutoHijriDate(now), offset);
  }
  if (typeof state !== "undefined" && state && state.hijri && state.hijri.year) {
    return state.hijri;
  }
  if (typeof computeAutoHijriDate === "function") {
    const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
      ? state.hijriOffset
      : 0;
    return addHijriDays(computeAutoHijriDate(new Date()), offset);
  }
  return null;
}

/* Unified Progress & Completion Store */
function loadProgressStore(now) {
  if (typeof loadWorshipHistory === "function") loadWorshipHistory(now);
}

function getItemProgress(dateKey, itemId) {
  return getProgressRecord(dateKey, itemId);
}

function setStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  return setProgressStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now);
}

function toggleItemCompleteAll(dateKey, itemId, totalSteps, now) {
  return toggleProgressCompleteAll(dateKey, itemId, totalSteps, now);
}

function getDateCompletedCount(dateKey, isCanonical = false) {
  const key = isCanonical ? dateKey : resolveCanonicalProgressDateKey(dateKey);
  const stations = key && state.worshipHistory?.[key]?.stations;
  if (!stations || typeof stations !== "object") return 0;
  let count = 0;
  Object.keys(stations).forEach(k => {
    if (stations[k] && stations[k].done) count++;
  });
  return count;
}

function renderProgressBadgeHtml(dateKey, itemId, totalSteps, progOverride = null) {
  const prog = progOverride || getItemProgress(dateKey, itemId);
  if (prog.done) {
    return `<span class="prog-badge done taqabbal-badge">${ic("check_circle-fill", "s16")}<span>تقبل الله</span></span>`;
  }
  if (prog.steps.length > 0) {
    return `<span class="prog-badge partial">${prog.steps.length}/${totalSteps}</span>`;
  }
  return "";
}

function getCompletionAriaLabel(name, done, visibleLabel = "") {
  const action = done ? `إلغاء إكمال «${name}»` : `تحديد «${name}» كمكتمل`;
  return buildAccessibleButtonLabel(visibleLabel, action);
}

function buildAccessibleButtonLabel(visibleParts, contextSuffix = "") {
  const list = Array.isArray(visibleParts)
    ? visibleParts
    : (visibleParts == null ? [] : [visibleParts]);
  const visible = list
    .filter(p => p !== null && p !== undefined)
    .map(p => String(p).replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
  const suffix = contextSuffix == null
    ? ""
    : String(contextSuffix).replace(/\s+/g, " ").trim();
  if (visible && suffix) return `${visible} — ${suffix}`;
  return visible || suffix;
}

/* Daily Worship Completion Log (sunset-anchored Hijri YYYY-MM-DD, 7-day pruning) */
function getIslamicDayKey(now) {
  if (typeof resolveHijriDate === "function") {
    const h = resolveHijriDate(now);
    const hk = h ? getHijriDateKey(h) : "";
    if (hk) return hk;
  }
  const ref = isValidDateObj(now) ? now : new Date();
  if (typeof getIslamicDayContext === "function") {
    return getIslamicDayContext(ref).islamicDayKey;
  }
  if (typeof state !== "undefined" && state && state.hijri) {
    const hk = getHijriDateKey(state.hijri);
    if (hk) return hk;
  }
  let rollover = 0;
  if (typeof getSunsetRollover === "function") {
    rollover = getSunsetRollover(ref);
  }
  return TzDate.shiftCivilDate(TzDate.getCivilDate(ref, getActiveTimeZone()), rollover).key;
}

function mergeStationRecord(existing, incoming) {
  const normOne = rec => {
    if (rec === true) return { done: true, steps: [] };
    if (!rec || typeof rec !== "object") return null;
    const steps = Array.isArray(rec.steps)
      ? Array.from(new Set(rec.steps.filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
      : [];
    const done = Boolean(rec.done);
    return (done || steps.length > 0) ? { done, steps } : null;
  };
  const a = normOne(existing);
  const b = normOne(incoming);
  if (!a) return b;
  if (!b) return a;
  const steps = Array.from(new Set([...a.steps, ...b.steps])).sort((x, y) => x - y);
  return { done: Boolean(a.done || b.done), steps };
}

function migrateLegacyDailyLogKeys(rawLog) {
  if (!rawLog || typeof rawLog !== "object" || Array.isArray(rawLog)) return {};
  const out = Object.create(null);
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  Object.keys(rawLog).forEach(rawKey => {
    if (!isSafeObjectKey(rawKey)) return;
    const dayObj = rawLog[rawKey];
    if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
    }
    if (!targetKey || !isSafeObjectKey(targetKey) || !validKeyFn(targetKey)) return;
    Object.keys(dayObj).forEach(stId => {
      if (!isSafeObjectKey(stId)) return;
      const existingDay = out[targetKey];
      const merged = mergeStationRecord(existingDay ? existingDay[stId] : undefined, dayObj[stId]);
      if (merged) {
        if (!out[targetKey]) out[targetKey] = Object.create(null);
        out[targetKey][stId] = merged;
      }
    });
  });
  const plain = {};
  for (const dateKey of Object.keys(out)) {
    if (!isSafeObjectKey(dateKey)) continue;
    plain[dateKey] = toPlainObject(out[dateKey]);
  }
  return plain;
}

function pruneDailyLog(log, now) {
  if (!log || typeof log !== "object" || Array.isArray(log)) return {};
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const cutoffKey = todayHijri && typeof addHijriDays === "function"
    ? getHijriDateKey(addHijriDays(todayHijri, -DAILY_LOG_MAX_DAYS))
    : "";
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const cleaned = Object.create(null);
  Object.keys(log)
    .filter(k => isSafeObjectKey(k) && validKeyFn(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const dayObj = log[dateKey];
      if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
      const nextDay = Object.create(null);
      Object.keys(dayObj).forEach(stId => {
        if (!isSafeObjectKey(stId)) return;
        const norm = mergeStationRecord(null, dayObj[stId]);
        if (norm) nextDay[stId] = norm;
      });
      if (Object.keys(nextDay).length > 0) {
        cleaned[dateKey] = toPlainObject(nextDay);
      }
    });
  return toPlainObject(cleaned);
}

function saveDailyLog(now) {
  state.dailyLog = pruneDailyLog(state.dailyLog, now);
  try {
    localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(state.dailyLog));
  } catch {}
}

function loadDailyLog(now) {
  try {
    const raw = localStorage.getItem(DAILY_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const migrated = migrateLegacyDailyLogKeys(parsed);
    state.dailyLog = pruneDailyLog(migrated, now);
    saveDailyLog(now);
  } catch {
    state.dailyLog = {};
  }
}

function getProgressKey() {
  return typeof PROGRESS_KEY === "string" ? PROGRESS_KEY : "mafatih_progress_v1";
}

function getLegacyCompletionsKey() {
  return typeof LEGACY_COMPLETIONS_KEY === "string" ? LEGACY_COMPLETIONS_KEY : "mafatih_completions_v1";
}

function getDailyLogKey() {
  return typeof DAILY_LOG_KEY === "string" ? DAILY_LOG_KEY : "mafatih_daily_log";
}

function resolveCanonicalProgressDateKey(dateKeyOrObj, now) {
  if (typeof dateKeyOrObj === "string" && dateKeyOrObj.trim()) {
    const trimmed = dateKeyOrObj.trim();
    const isValidHijri = typeof isValidHijriDateKey === "function"
      ? isValidHijriDateKey(trimmed)
      : (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && Number(trimmed.slice(0, 4)) < 1900);
    if (isValidHijri) return trimmed;
    const isGreg = typeof isLegacyGregorianDateKey === "function"
      ? isLegacyGregorianDateKey(trimmed)
      : (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && Number(trimmed.slice(0, 4)) >= 1900);
    if (isGreg && typeof gregorianKeyToHijriKey === "function") {
      return gregorianKeyToHijriKey(trimmed) || "";
    }
    return "";
  }
  if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    if (dateKeyOrObj instanceof Date) {
      return getIslamicDayKey(dateKeyOrObj);
    }
    if (typeof getHijriDateKey === "function" && dateKeyOrObj.year && dateKeyOrObj.month && dateKeyOrObj.day) {
      return getHijriDateKey(dateKeyOrObj);
    }
  }
  return getIslamicDayKey(now);
}

function getProgressRecord(dateKey, itemId) {
  const key = resolveCanonicalProgressDateKey(dateKey);
  if (!key || !itemId) return { done: false, steps: [] };
  const rec = state.worshipHistory && state.worshipHistory[key]?.stations?.[itemId];
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

function setProgressStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  if (!key || !itemId) return { done: false, steps: [], justCompleted: false };
  const prev = getProgressRecord(key, itemId);
  const initialSteps = prev.done && prev.steps.length === 0
    ? Array.from({ length: totalSteps }, (_, i) => i)
    : prev.steps;
  const stepSet = new Set(initialSteps);
  if (checked) stepSet.add(stepIndex);
  else stepSet.delete(stepIndex);
  const steps = Array.from(stepSet).filter(n => n >= 0 && n < totalSteps).sort((a, b) => a - b);
  const done = totalSteps > 0 && steps.length >= totalSteps;
  const justCompleted = !prev.done && done;

  if (!done && steps.length === 0) {
    syncStationToWorshipHistory(key, itemId, null, now);
  } else {
    syncStationToWorshipHistory(key, itemId, { done, steps }, now);
  }
  return { done, steps, justCompleted };
}

function toggleProgressCompleteAll(dateKey, itemId, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  if (!key || !itemId) return { done: false, steps: [] };
  const prev = getProgressRecord(key, itemId);
  if (prev.done) {
    syncStationToWorshipHistory(key, itemId, null, now);
    return { done: false, steps: [] };
  }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  syncStationToWorshipHistory(key, itemId, { done: true, steps }, now);
  return { done: true, steps };
}

function getWorshipHistoryKey() {
  return typeof WORSHIP_HISTORY_KEY === "string" ? WORSHIP_HISTORY_KEY : "mafatih_worship_history";
}

function getWorshipHistoryMaxDays() {
  return typeof WORSHIP_HISTORY_MAX_DAYS === "number" ? WORSHIP_HISTORY_MAX_DAYS : 90;
}

function getObligatoryPrayerIds() {
  return typeof OBLIGATORY_PRAYER_IDS !== "undefined" && Array.isArray(OBLIGATORY_PRAYER_IDS)
    ? OBLIGATORY_PRAYER_IDS
    : ["subh", "dhuhr", "asr", "maghrib", "isha"];
}

function normalizeWorshipDayEntry(rawDay) {
  if (!rawDay || typeof rawDay !== "object" || Array.isArray(rawDay)) return null;
  const stations = Object.create(null);
  const srcStations = (rawDay.stations && typeof rawDay.stations === "object" && !Array.isArray(rawDay.stations)) ? rawDay.stations : rawDay;
  Object.keys(srcStations).forEach(stId => {
    if (!isSafeObjectKey(stId) || stId === "stations" || stId === "dhikrTotal" || stId === "tasbihSessions" || stId === "prayers") return;
    const norm = mergeStationRecord(null, srcStations[stId]);
    if (norm) stations[stId] = norm;
  });
  if (rawDay.prayers && typeof rawDay.prayers === "object" && !Array.isArray(rawDay.prayers)) {
    Object.keys(rawDay.prayers).forEach(pid => {
      if (!isSafeObjectKey(pid)) return;
      if (rawDay.prayers[pid] && !stations[pid]) {
        stations[pid] = { done: true, steps: [] };
      }
    });
  }
  const dhikrTotal = Number.isInteger(rawDay.dhikrTotal) && rawDay.dhikrTotal > 0 ? rawDay.dhikrTotal : 0;
  const tasbihSessions = Number.isInteger(rawDay.tasbihSessions) && rawDay.tasbihSessions > 0 ? rawDay.tasbihSessions : 0;
  if (Object.keys(stations).length === 0 && dhikrTotal === 0 && tasbihSessions === 0) return null;
  return { stations: toPlainObject(stations), dhikrTotal, tasbihSessions };
}

function mergeWorshipDayEntries(existing, incoming) {
  const a = normalizeWorshipDayEntry(existing);
  const b = normalizeWorshipDayEntry(incoming);
  if (!a) return b;
  if (!b) return a;
  const stations = Object.create(null);
  const allIds = new Set([...Object.keys(a.stations), ...Object.keys(b.stations)]);
  allIds.forEach(stId => {
    if (!isSafeObjectKey(stId)) return;
    const prevRec = Object.hasOwn(a.stations, stId) ? a.stations[stId] : undefined;
    const nextRec = Object.hasOwn(b.stations, stId) ? b.stations[stId] : undefined;
    const merged = mergeStationRecord(prevRec, nextRec);
    if (merged) stations[stId] = merged;
  });
  return {
    stations: toPlainObject(stations),
    dhikrTotal: Math.max(a.dhikrTotal, b.dhikrTotal),
    tasbihSessions: Math.max(a.tasbihSessions, b.tasbihSessions)
  };
}

function migrateLegacyWorshipHistoryKeys(rawHistory) {
  if (!rawHistory || typeof rawHistory !== "object" || Array.isArray(rawHistory)) return {};
  const out = Object.create(null);
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  Object.keys(rawHistory).forEach(rawKey => {
    if (!isSafeObjectKey(rawKey)) return;
    const norm = normalizeWorshipDayEntry(rawHistory[rawKey]);
    if (!norm) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
    }
    if (!targetKey || !isSafeObjectKey(targetKey) || !validKeyFn(targetKey)) return;
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return toPlainObject(out);
}

function shiftHijriWorshipHistoryKeys(history, delta) {
  if (!delta || !history || typeof history !== "object") return history || {};
  const out = {};
  Object.keys(history).forEach(key => {
    const norm = normalizeWorshipDayEntry(history[key]);
    if (!norm) return;
    const targetKey = (typeof isValidHijriDateKey === "function" ? isValidHijriDateKey(key) : /^\d{4}-\d{2}-\d{2}$/.test(key))
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return out;
}

function shiftQadaLedgerDates(ledger, delta) {
  const norm = normalizeQadaLedger(ledger);
  if (!delta) return norm;
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(String(k || "")) && Number(String(k).slice(0, 4)) < 1900);
  const shiftKey = key => {
    if (!key || !validKeyFn(key)) return "";
    return addHijriDateKeyDays(key, delta) || "";
  };
  const shiftedLast = shiftKey(norm.lastReconciledDate);
  const shiftedDates = (Array.isArray(norm.reconciledDates) ? norm.reconciledDates : [])
    .map(shiftKey)
    .filter(Boolean);
  return normalizeQadaLedger({
    ...norm,
    lastReconciledDate: shiftedLast,
    reconciledDates: shiftedDates
  });
}

function pruneWorshipHistory(history, now) {
  if (!history || typeof history !== "object" || Array.isArray(history)) return {};
  const maxDays = getWorshipHistoryMaxDays();
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const cutoffKey = todayHijri && typeof addHijriDays === "function"
    ? getHijriDateKey(addHijriDays(todayHijri, -(maxDays - 1)))
    : "";
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const cleaned = Object.create(null);
  Object.keys(history)
    .filter(k => isSafeObjectKey(k) && validKeyFn(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const norm = normalizeWorshipDayEntry(history[dateKey]);
      if (norm) cleaned[dateKey] = norm;
    });
  return toPlainObject(cleaned);
}

const WORSHIP_HISTORY_SAVE_DEBOUNCE_MS = 1200;
let worshipHistorySaveTimerId = null;
let worshipHistoryDirty = false;
let worshipHistoryPendingNow = undefined;
let lastWorshipHistoryPruneDayKey = "";
let lastWrittenWorshipHistoryRaw = null;
const pendingWorshipDhikrDeltas = new Map();

function syncObjectInPlace(target, source) {
  for (const key of Object.keys(target)) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) {
      delete target[key];
    }
  }
  for (const key of Object.keys(source)) {
    if (isSafeObjectKey(key)) {
      target[key] = source[key];
    }
  }
  return target;
}

function readWorshipHistoryFromStorage() {
  let parsed = {};
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(getWorshipHistoryKey());
    parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) parsed = {};
  } catch {
    parsed = {};
  }
  return migrateLegacyWorshipHistoryKeys(parsed);
}

function applyPendingWorshipDhikrDeltas(targetHistory, { consume = false } = {}) {
  if (!pendingWorshipDhikrDeltas.size) return false;
  let applied = false;
  for (const [dateKey, pending] of pendingWorshipDhikrDeltas.entries()) {
    if (!dateKey || !pending) continue;
    const dhikrDelta = Number(pending.dhikrDelta) || 0;
    const sessionDelta = Number(pending.sessionDelta) || 0;
    if (dhikrDelta === 0 && sessionDelta === 0) continue;
    if (!targetHistory[dateKey]) {
      targetHistory[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
    }
    const day = targetHistory[dateKey];
    day.dhikrTotal = Math.max(0, (Number(day.dhikrTotal) || 0) + dhikrDelta);
    day.tasbihSessions = Math.max(0, (Number(day.tasbihSessions) || 0) + sessionDelta);
    if (Object.keys(day.stations).length === 0 && day.dhikrTotal === 0 && day.tasbihSessions === 0) {
      delete targetHistory[dateKey];
    }
    applied = true;
  }
  if (consume) pendingWorshipDhikrDeltas.clear();
  return applied;
}

function writeWorshipHistoryNow() {
  try {
    const serialized = JSON.stringify(state.worshipHistory);
    localStorage.setItem(getWorshipHistoryKey(), serialized);
    lastWrittenWorshipHistoryRaw = serialized;
  } catch {}
}

function saveWorshipHistory(now, { forcePrune = false } = {}) {
  if (worshipHistorySaveTimerId !== null) {
    clearTimeout(worshipHistorySaveTimerId);
    worshipHistorySaveTimerId = null;
  }
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  const todayKey = getIslamicDayKey(now);
  if (forcePrune || !lastWorshipHistoryPruneDayKey || (todayKey && todayKey !== lastWorshipHistoryPruneDayKey)) {
    state.worshipHistory = pruneWorshipHistory(state.worshipHistory, now);
    if (todayKey) lastWorshipHistoryPruneDayKey = todayKey;
  }
  writeWorshipHistoryNow();
}

function scheduleWorshipHistorySave(now) {
  worshipHistoryDirty = true;
  worshipHistoryPendingNow = now;
  if (worshipHistorySaveTimerId !== null) {
    clearTimeout(worshipHistorySaveTimerId);
  }
  worshipHistorySaveTimerId = setTimeout(() => {
    worshipHistorySaveTimerId = null;
    flushWorshipHistorySave();
  }, WORSHIP_HISTORY_SAVE_DEBOUNCE_MS);
}

function flushWorshipHistorySave(now) {
  if (worshipHistorySaveTimerId !== null) {
    clearTimeout(worshipHistorySaveTimerId);
    worshipHistorySaveTimerId = null;
  }
  if (!worshipHistoryDirty && pendingWorshipDhikrDeltas.size === 0) return false;
  const targetNow = now !== undefined ? now : worshipHistoryPendingNow;
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  if (pendingWorshipDhikrDeltas.size > 0) {
    const currentRaw = safeGetStorageItem(getWorshipHistoryKey());
    if (currentRaw !== lastWrittenWorshipHistoryRaw) {
      const latest = readWorshipHistoryFromStorage();
      applyPendingWorshipDhikrDeltas(latest, { consume: true });
      if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
      syncObjectInPlace(state.worshipHistory, latest);
    } else {
      pendingWorshipDhikrDeltas.clear();
    }
  }
  saveWorshipHistory(targetNow);
  return true;
}

function flushPendingTasbihPersistence(now) {
  const flushedTasbih = typeof flushTasbihStateSave === "function" ? flushTasbihStateSave() : false;
  const flushedHistory = flushWorshipHistorySave(now);
  return flushedTasbih || flushedHistory;
}

function importLegacyCompletionMapIntoHistory(targetHistory, rawStore) {
  if (!rawStore || typeof rawStore !== "object" || Array.isArray(rawStore)) return;
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  Object.keys(rawStore).forEach(rawKey => {
    if (!isSafeObjectKey(rawKey)) return;
    const dayObj = rawStore[rawKey];
    if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
    }
    if (!targetKey || !isSafeObjectKey(targetKey) || !validKeyFn(targetKey)) return;
    const srcStations = (dayObj.stations && typeof dayObj.stations === "object" && !Array.isArray(dayObj.stations))
      ? dayObj.stations
      : dayObj;
    Object.keys(srcStations).forEach(stId => {
      if (!isSafeObjectKey(stId) || stId === "stations" || stId === "dhikrTotal" || stId === "tasbihSessions" || stId === "prayers") return;
      const norm = mergeStationRecord(null, srcStations[stId]);
      if (!norm) return;
      if (!targetHistory[targetKey]) {
        targetHistory[targetKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
      }
      // Never overwrite an existing canonical completion entry in worshipHistory
      if (!Object.prototype.hasOwnProperty.call(targetHistory[targetKey].stations, stId)) {
        targetHistory[targetKey].stations[stId] = norm;
      }
    });
  });
}

function loadWorshipHistory(now) {
  let parsed = {};
  try {
    const raw = localStorage.getItem(getWorshipHistoryKey());
    parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) parsed = {};
  } catch {
    parsed = {};
  }
  const migrated = migrateLegacyWorshipHistoryKeys(parsed);
  const merged = pruneWorshipHistory(migrated, now);

  // Idempotent migration from legacy localStorage stores (mafatih_daily_log, mafatih_progress_v1, mafatih_progress, mafatih_completions_v1)
  const legacyKeys = Array.from(new Set([
    getDailyLogKey(),
    getProgressKey(),
    "mafatih_progress",
    getLegacyCompletionsKey()
  ]));
  const keysToRemove = [];
  legacyKeys.forEach(storageKey => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw == null) return;
      keysToRemove.push(storageKey);
      const legacyParsed = JSON.parse(raw);
      importLegacyCompletionMapIntoHistory(merged, legacyParsed);
    } catch {
      // Corrupted or partial legacy payload: skip safely without throwing
    }
  });

  state.worshipHistory = pruneWorshipHistory(merged, now);
  const loadedDayKey = getIslamicDayKey(now);
  if (loadedDayKey) lastWorshipHistoryPruneDayKey = loadedDayKey;
  saveWorshipHistory(now);

  keysToRemove.forEach(storageKey => {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  });
}

function syncStationToWorshipHistory(dateKey, stationId, recordOrNull, now) {
  if (!dateKey || !stationId) return;
  const latest = readWorshipHistoryFromStorage();
  applyPendingWorshipDhikrDeltas(latest, { consume: true });
  if (!recordOrNull) {
    if (latest[dateKey]?.stations) {
      delete latest[dateKey].stations[stationId];
      const day = latest[dateKey];
      if (Object.keys(day.stations).length === 0 && !day.dhikrTotal && !day.tasbihSessions) {
        delete latest[dateKey];
      }
    }
  } else {
    if (!latest[dateKey]) {
      latest[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
    }
    latest[dateKey].stations[stationId] = {
      done: Boolean(recordOrNull.done),
      steps: Array.isArray(recordOrNull.steps) ? recordOrNull.steps.slice() : []
    };
  }
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  syncObjectInPlace(state.worshipHistory, latest);
  saveWorshipHistory(now);
}

function getTodayWorshipDhikrStats(history = state.worshipHistory, now) {
  const safeHist = history && typeof history === "object" ? history : {};
  const todayKey = getIslamicDayKey(now);
  const todayEntry = (todayKey && safeHist[todayKey]) || null;
  return {
    todayKey,
    todayDhikrTotal: Number(todayEntry?.dhikrTotal) || 0,
    todayTasbihSessions: Number(todayEntry?.tasbihSessions) || 0
  };
}

function recordWorshipDhikr(delta = 1, completedSession = false, now, { flush = false } = {}) {
  const dateKey = getIslamicDayKey(now);
  if (!dateKey) return { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  if (!state.worshipHistory[dateKey]) {
    state.worshipHistory[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
  }
  const day = state.worshipHistory[dateKey];
  day.dhikrTotal = Math.max(0, (Number(day.dhikrTotal) || 0) + delta);
  if (completedSession) {
    day.tasbihSessions = (Number(day.tasbihSessions) || 0) + 1;
  }
  if (Object.keys(day.stations).length === 0 && day.dhikrTotal === 0 && day.tasbihSessions === 0) {
    delete state.worshipHistory[dateKey];
  }
  const pending = pendingWorshipDhikrDeltas.get(dateKey) || { dhikrDelta: 0, sessionDelta: 0 };
  pending.dhikrDelta += delta;
  if (completedSession) pending.sessionDelta += 1;
  pendingWorshipDhikrDeltas.set(dateKey, pending);

  if (completedSession || flush) {
    worshipHistoryDirty = true;
    flushWorshipHistorySave(now);
    return state.worshipHistory[dateKey] || { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
  }
  scheduleWorshipHistorySave(now);
  return day;
}

function getWorshipDayObligatoryCount(history, dateKey) {
  const day = history && history[dateKey];
  if (!day || !day.stations) return 0;
  return getObligatoryPrayerIds().reduce((acc, pid) => acc + (day.stations[pid]?.done ? 1 : 0), 0);
}

function computeWorshipStreaks(history = state.worshipHistory, now) {
  const safeHist = history && typeof history === "object" ? history : {};
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const todayKey = todayHijri ? getHijriDateKey(todayHijri) : getIslamicDayKey(now);
  const reqCount = getObligatoryPrayerIds().length;
  const todayCompletedPrayers = getWorshipDayObligatoryCount(safeHist, todayKey);
  const todayAllObligatory = todayCompletedPrayers >= reqCount;

  // Current streak: if today is complete, count back from today; otherwise count back from yesterday
  let currentStreak = 0;
  let offset = todayAllObligatory ? 0 : 1;
  while (todayHijri && offset <= getWorshipHistoryMaxDays()) {
    const key = getHijriDateKey(addHijriDays(todayHijri, -offset));
    if (getWorshipDayObligatoryCount(safeHist, key) >= reqCount) {
      currentStreak++;
      offset++;
    } else {
      break;
    }
  }

  // Longest streak across all stored Hijri history
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const completeKeys = Object.keys(safeHist)
    .filter(k => validKeyFn(k) && getWorshipDayObligatoryCount(safeHist, k) >= reqCount)
    .sort();
  let longestStreak = currentStreak;
  let run = 0;
  let prevKey = "";
  for (const key of completeKeys) {
    if (prevKey && addHijriDateKeyDays(prevKey, 1) === key) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = key;
  }

  const todayEntry = safeHist[todayKey] || { dhikrTotal: 0, tasbihSessions: 0 };
  return {
    currentStreak,
    longestStreak,
    todayCompletedPrayers,
    todayAllObligatory,
    todayDhikrTotal: Number(todayEntry.dhikrTotal) || 0,
    todayTasbihSessions: Number(todayEntry.tasbihSessions) || 0
  };
}

function resetWorshipHistory() {
  if (worshipHistorySaveTimerId !== null) {
    clearTimeout(worshipHistorySaveTimerId);
    worshipHistorySaveTimerId = null;
  }
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  lastWorshipHistoryPruneDayKey = "";
  lastWrittenWorshipHistoryRaw = null;
  pendingWorshipDhikrDeltas.clear();
  state.worshipHistory = {};
  state.dailyLog = {};
  state.progress = {};
  state.trackerSelectedDateKey = null;
  try {
    localStorage.removeItem(getWorshipHistoryKey());
    localStorage.removeItem(getDailyLogKey());
    localStorage.removeItem(getProgressKey());
    localStorage.removeItem("mafatih_progress");
    localStorage.removeItem(getLegacyCompletionsKey());
  } catch {}
}

/* Hijri Offset Control & Relative Date Calculation */
function formatHijriOffsetTag(offset) {
  return offset > 0 ? `+${offset}` : String(offset);
}

function normalizeHijriOffset(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= HIJRI_OFFSET_MIN && val <= HIJRI_OFFSET_MAX ? val : 0;
  }
  const str = String(val ?? "").trim();
  if (!/^[+-]?\d+$/.test(str)) return 0;
  const parsed = Number.parseInt(str, 10);
  if (!Number.isInteger(parsed) || parsed < HIJRI_OFFSET_MIN || parsed > HIJRI_OFFSET_MAX) return 0;
  return parsed;
}

function readHijriOffset() {
  try {
    const raw = localStorage.getItem(HIJRI_OFFSET_KEY);
    if (raw === null) return 0;
    const normalized = normalizeHijriOffset(raw);
    if (String(normalized) !== raw.trim() && !(normalized > 0 && raw.trim() === `+${normalized}`)) {
      localStorage.setItem(HIJRI_OFFSET_KEY, String(normalized));
    }
    return normalized;
  } catch {
    return 0;
  }
}

function computeAutoHijriDate(now = new Date(), rolloverOverride = null, timeZoneOverride) {
  const afterSunset = rolloverOverride === 0 || rolloverOverride === 1
    ? rolloverOverride
    : getSunsetRollover(now);
  const tz = timeZoneOverride !== undefined ? timeZoneOverride : getActiveTimeZone();
  const civil = TzDate.shiftCivilDate(TzDate.getCivilDate(now, tz), afterSunset);
  if (HIJRI_INTL.supported) {
    const resolved = HIJRI_INTL.fromGregorian(civil.year, civil.month, civil.day);
    if (resolved) return resolved;
  }
  const anchorParts = String(HIJRI_CONFIG.anchorGregorian || "").split("-").map(Number);
  const anchorUtcMs = Date.UTC(anchorParts[0], (anchorParts[1] || 1) - 1, anchorParts[2] || 1);
  const targetUtcMs = Date.UTC(civil.year, civil.month - 1, civil.day);
  const diff = Math.round((targetUtcMs - anchorUtcMs) / 86400000);
  return addHijriDays(HIJRI_CONFIG.anchorHijri, diff);
}

function migrateLegacyHijriOverride(now = new Date()) {
  try {
    const rawLegacy = localStorage.getItem(LEGACY_HIJRI_OVERRIDE_KEY);
    if (rawLegacy === null) return null;
    const hasModern = localStorage.getItem(HIJRI_OFFSET_KEY) !== null;
    localStorage.removeItem(LEGACY_HIJRI_OVERRIDE_KEY);
    if (hasModern) return null;

    let migrated = 0;
    const trimmed = String(rawLegacy).trim();
    if (/^[+-]?\d+$/.test(trimmed)) {
      migrated = normalizeHijriOffset(trimmed);
    } else {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === "number") {
          migrated = normalizeHijriOffset(parsed);
        } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          if (parsed.offset !== undefined) {
            migrated = normalizeHijriOffset(parsed.offset);
          } else if (
            Number.isInteger(parsed.year) &&
            Number.isInteger(parsed.month) && parsed.month >= 1 && parsed.month <= 12 &&
            Number.isInteger(parsed.day) && parsed.day >= 1 && parsed.day <= 30
          ) {
            const autoDate = computeAutoHijriDate(now);
            const delta = diffHijriDays(autoDate, { year: parsed.year, month: parsed.month, day: parsed.day });
            migrated = normalizeHijriOffset(delta);
          }
        }
      } catch {}
    }
    localStorage.setItem(HIJRI_OFFSET_KEY, String(migrated));
    return migrated;
  } catch {
    return null;
  }
}

function loadHijriDate(now = new Date()) {
  migrateLegacyHijriOverride(now);
  state.hijriOffset = readHijriOffset();
  state.hijri = addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  syncHijriDisplay();
  if (activePageConfig) {
    scheduleNextSunsetRollover(now);
  }
}

function syncHijriDisplay() {
  const label = $("#hijriDateLabel");
  const badge = $("#hijriOffsetBadge");
  const btn = $("#hijriOffsetBtn");
  const dateText = `${state.hijri.day} ${HIJRI_MONTHS[state.hijri.month - 1]} ${state.hijri.year}`;
  if (label) label.textContent = dateText;
  if (badge) {
    if (state.hijriOffset !== 0) {
      badge.textContent = formatHijriOffsetTag(state.hijriOffset);
      badge.hidden = false;
    } else {
      badge.textContent = "";
      badge.hidden = true;
    }
  }
  if (btn) {
    const visibleParts = state.hijriOffset !== 0
      ? [dateText, formatHijriOffsetTag(state.hijriOffset)]
      : [dateText];
    const contextSuffix = state.hijriOffset !== 0
      ? `التاريخ الهجري — إزاحة ${formatHijriOffsetTag(state.hijriOffset)} يوم`
      : "التاريخ الهجري — افتراضي";
    btn.setAttribute("aria-label", buildAccessibleButtonLabel(visibleParts, contextSuffix));
  }
}

function formatHijriDateAr(h) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year}`;
}

function openHijriAdjustModal(triggerEl = null) {
  resetSharedModalState("hijriDialogOpen");

  let draftOffset = state.hijriOffset;

  $("#dlgTitle").textContent = "التاريخ الهجري";
  $("#dlgBody").innerHTML = `
    <div class="hijri-dlg-stack" id="hijriAdjustDialog">
      <div class="hijri-dlg-preview" id="hijriDlgPreview" aria-live="polite">
        <div class="hijri-dlg-preview-head">
          <span>المعاينة الحية للتاريخ الهجري</span>
          <span id="hijriDlgPreviewBadge"></span>
        </div>
        <div class="hijri-dlg-preview-date" id="hijriDlgPreviewDate"></div>
        <div class="hijri-dlg-preview-sub" id="hijriDlgPreviewGreg"></div>
      </div>

      <div class="hijri-custom-box">
        <div class="hijri-custom-head">
          <label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>
        </div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" id="hijriCustomDecBtn" aria-label="تأخير يوم واحد">−</button>
          <input type="number" class="calc-input" id="hijriCustomOffsetInput" step="1" inputmode="numeric" value="${draftOffset}" aria-label="تعديل التاريخ بالأيام">
          <button type="button" class="calc-step-btn sl" id="hijriCustomIncBtn" aria-label="تقديم يوم واحد">+</button>
        </div>
      </div>

      <div class="hijri-dlg-actions">
        <button type="button" class="btn outlined sl" id="hijriDlgResetBtn">
          ${ic("refresh", "s18")}
          <span>إعادة ضبط</span>
        </button>
        <button type="button" class="btn sl" id="hijriDlgApplyBtn">
          ${ic("check", "s18")}
          <span>تطبيق الإزاحة</span>
        </button>
      </div>
    </div>
  `;

  const renderPreview = () => {
    const now = new Date();
    const dayCtx = getIslamicDayContext(now);
    const autoDate = dayCtx.autoHijri || computeAutoHijriDate(now);
    const previewDate = addHijriDays(autoDate, draftOffset);
    const gregDate = dayCtx.shiftedGreg;

    const prevDateEl = $("#hijriDlgPreviewDate");
    const prevGregEl = $("#hijriDlgPreviewGreg");
    const prevBadgeEl = $("#hijriDlgPreviewBadge");
    const inputEl = $("#hijriCustomOffsetInput");
    const decBtn = $("#hijriCustomDecBtn");
    const incBtn = $("#hijriCustomIncBtn");
    const resetBtn = $("#hijriDlgResetBtn");

    if (prevDateEl) prevDateEl.textContent = formatHijriDateAr(previewDate);
    if (prevGregEl) {
      const sunsetNote = dayCtx.isAfterSunset ? " (بعد الغروب)" : "";
      prevGregEl.textContent = `${formatGregorianDateAr(gregDate, { weekday: true, utc: true })}${sunsetNote}`;
    }
    if (prevBadgeEl) {
      prevBadgeEl.textContent = draftOffset === 0 ? "افتراضي" : `${formatHijriOffsetTag(draftOffset)} يوم`;
    }
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value = String(draftOffset);
    }
    if (decBtn) decBtn.disabled = draftOffset <= HIJRI_OFFSET_MIN;
    if (incBtn) incBtn.disabled = draftOffset >= HIJRI_OFFSET_MAX;
    if (resetBtn) resetBtn.disabled = state.hijriOffset === 0 && draftOffset === 0;
  };

  const decBtn = $("#hijriCustomDecBtn");
  const incBtn = $("#hijriCustomIncBtn");
  const inputEl = $("#hijriCustomOffsetInput");
  const resetBtn = $("#hijriDlgResetBtn");
  const applyBtn = $("#hijriDlgApplyBtn");

  if (decBtn) {
    decBtn.onclick = () => {
      draftOffset = Math.max(HIJRI_OFFSET_MIN, draftOffset - 1);
      if (inputEl) inputEl.value = String(draftOffset);
      renderPreview();
    };
  }
  if (incBtn) {
    incBtn.onclick = () => {
      draftOffset = Math.min(HIJRI_OFFSET_MAX, draftOffset + 1);
      if (inputEl) inputEl.value = String(draftOffset);
      renderPreview();
    };
  }
  if (inputEl) {
    inputEl.oninput = () => {
      const raw = inputEl.value.trim();
      if (!/^[+-]?\d+$/.test(raw)) return;
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed)) {
        draftOffset = Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, parsed));
        renderPreview();
      }
    };
    inputEl.onblur = () => {
      inputEl.value = String(draftOffset);
    };
  }
  if (resetBtn) {
    resetBtn.onclick = () => {
      draftOffset = 0;
      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      const dlgEl = $("#hijriAdjustDialog");
      if (inputEl && activeEl === inputEl && typeof inputEl.blur === "function") {
        inputEl.blur();
      } else if (
        activeEl &&
        dlgEl &&
        typeof dlgEl.contains === "function" &&
        dlgEl.contains(activeEl) &&
        /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName || "") &&
        typeof activeEl.blur === "function"
      ) {
        activeEl.blur();
      }
      if (inputEl) inputEl.value = "0";
      setHijriOffset(0);
      renderPreview();
    };
  }
  if (applyBtn) {
    applyBtn.onclick = () => {
      if (draftOffset !== state.hijriOffset) {
        setHijriOffset(draftOffset);
      }
      closeModal();
    };
  }

  renderPreview();
  showModal(triggerEl || $("#hijriOffsetBtn"));
}

async function loadHijriMonthsTable() {
  try {
    const forceRefresh = typeof isManifestFileStale === "function" && isManifestFileStale("hijri_months.json");
    const res = forceRefresh
      ? await fetch("./data/hijri_months.json", { cache: "reload" })
      : await fetch("./data/hijri_months.json");
    if (!res.ok) return false;
    const payload = await res.json();
    const result = applyHijriMonthsTable(payload);
    if (typeof recordManifestFileHash === "function") recordManifestFileHash("hijri_months.json");
    if (result.changed && !HIJRI_INTL.supported && state.hijri) {
      const prevHijri = state.hijri;
      const nextHijri = addHijriDays(computeAutoHijriDate(), state.hijriOffset);
      const wasViewingToday = Boolean(
        state.viewHijri &&
        state.viewHijri.year === prevHijri.year &&
        state.viewHijri.month === prevHijri.month
      );
      const wasSelectingToday = Boolean(
        state.selectedDay &&
        state.selectedDay.year === prevHijri.year &&
        state.selectedDay.month === prevHijri.month &&
        state.selectedDay.day === prevHijri.day
      );
      state.hijri = nextHijri;
      if (wasViewingToday) state.viewHijri = { ...nextHijri };
      if (wasSelectingToday) state.selectedDay = { ...nextHijri };
      dayMatchCache.clear();
      syncHijriDisplay();
      renderCalendar();
      renderDayOccasions();
    }
    return result.applied;
  } catch {
    return false;
  }
}

if ($("#hijriOffsetBtn")) $("#hijriOffsetBtn").onclick = e => {
  e.stopPropagation();
  openHijriAdjustModal($("#hijriOffsetBtn"));
};

function setHijriOffset(offset) {
  const prevOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const nextOffset = normalizeHijriOffset(offset);
  const delta = nextOffset - prevOffset;
  state.hijriOffset = nextOffset;
  try {
    localStorage.setItem(HIJRI_OFFSET_KEY, String(nextOffset));
    localStorage.removeItem(LEGACY_HIJRI_OVERRIDE_KEY);
  } catch {}
  state.hijri = addHijriDays(computeAutoHijriDate(), nextOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  state.trackerSelectedDateKey = null;
  // Re-key canonical Hijri-keyed worshipHistory store by delta so historical streaks and today's completions remain aligned
  flushWorshipHistorySave();
  if (delta !== 0) {
    if (typeof shiftHijriWorshipHistoryKeys === "function" && state.worshipHistory) {
      state.worshipHistory = shiftHijriWorshipHistoryKeys(state.worshipHistory, delta);
      if (typeof saveWorshipHistory === "function") saveWorshipHistory(undefined, { forcePrune: true });
    }
    try {
      const rawQadaStr = safeGetStorageItem(QADA_LEDGER_KEY);
      const parsedQada = rawQadaStr ? JSON.parse(rawQadaStr) : null;
      const sourceLedger = parsedQada && typeof parsedQada === "object"
        ? normalizeQadaLedger(parsedQada)
        : (state.qadaLedger ? normalizeQadaLedger(state.qadaLedger) : null);
      if (sourceLedger && (sourceLedger.lastReconciledDate || (Array.isArray(sourceLedger.reconciledDates) && sourceLedger.reconciledDates.length > 0))) {
        const shiftedLedger = shiftQadaLedgerDates(sourceLedger, delta);
        state.qadaLedger = shiftedLedger;
        localStorage.setItem(QADA_LEDGER_KEY, JSON.stringify(shiftedLedger));
      }
    } catch {}
  } else if (typeof loadWorshipHistory === "function") {
    loadWorshipHistory();
  }
  if (typeof invalidateWorshipCache === "function") invalidateWorshipCache();
  if (typeof dayMatchCache !== "undefined" && dayMatchCache) dayMatchCache.clear();
  if (typeof debouncedRenderDayOccasions !== "undefined" && debouncedRenderDayOccasions) debouncedRenderDayOccasions.cancel();
  syncHijriDisplay();
  if (typeof renderWorshipTimes === "function") renderWorshipTimes();
  if (!state.dirtyTabs || typeof state.dirtyTabs !== "object") state.dirtyTabs = {};
  if (!state.renderedTabs || typeof state.renderedTabs !== "object") state.renderedTabs = {};
  if (state.activeTab === "calendar") {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.activeTab === "tracker") {
    if (typeof renderTrackerTab === "function") renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }
  if (state.activeTab === "library") {
    if (typeof renderLibraryTab === "function") renderLibraryTab();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  } else {
    state.dirtyTabs.library = true;
  }
  const msg = nextOffset === 0
    ? "تمت إعادة التاريخ الهجري إلى الوضع الافتراضي"
    : `تم تعديل التاريخ الهجري (${formatHijriOffsetTag(nextOffset)})`;
  if (typeof toast === "function") toast(msg);
  if (typeof announceStatus === "function") announceStatus(msg);
}

function syncHijriRollover(now = new Date()) {
  if (!state.hijri) return false;
  const dayCtx = getIslamicDayContext(now);
  const nextHijri = dayCtx.hijriDate || addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  if (
    nextHijri.year === state.hijri.year &&
    nextHijri.month === state.hijri.month &&
    nextHijri.day === state.hijri.day
  ) {
    return false;
  }
  flushPendingTasbihPersistence();
  const prevHijri = state.hijri;
  const wasViewingTodayMonth = Boolean(
    state.viewHijri &&
    state.viewHijri.year === prevHijri.year &&
    state.viewHijri.month === prevHijri.month
  );
  const wasSelectingToday = Boolean(
    state.selectedDay &&
    state.selectedDay.year === prevHijri.year &&
    state.selectedDay.month === prevHijri.month &&
    state.selectedDay.day === prevHijri.day
  );
  state.hijri = nextHijri;
  if (wasViewingTodayMonth) state.viewHijri = { ...nextHijri };
  if (wasSelectingToday) state.selectedDay = { ...nextHijri };
  if (typeof invalidateWorshipCache === "function") invalidateWorshipCache();
  dayMatchCache.clear();
  debouncedRenderDayOccasions.cancel();
  syncHijriDisplay();
  loadProgressStore();

  const activeTab = state.activeTab;
  if (!state.dirtyTabs || typeof state.dirtyTabs !== "object") state.dirtyTabs = {};
  if (!state.renderedTabs || typeof state.renderedTabs !== "object") state.renderedTabs = {};

  if (activeTab === "calendar" || activeTab === undefined) {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  } else {
    state.dirtyTabs.calendar = true;
  }

  if (activeTab === "tracker" && typeof renderTrackerTab === "function") {
    renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }

  if (activeTab === "times" && typeof renderWorshipTimes === "function") {
    renderWorshipTimes();
  }

  if (activeTab === "library" && typeof renderLibraryTab === "function") {
    renderLibraryTab();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  } else {
    state.dirtyTabs.library = true;
  }

  return true;
}

/* Offline City Catalog, Geolocation & Location Picker Dialog */
function parseCoordinateInput(raw) {
  const str = String(raw ?? "")
    .trim()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/،/g, ".");
  if (!str) return NaN;
  const num = Number(str);
  return Number.isFinite(num) ? num : NaN;
}

function validateManualCoords(latRaw, lngRaw) {
  const lat = parseCoordinateInput(latRaw);
  const lng = parseCoordinateInput(lngRaw);
  if (!Number.isFinite(lat)) {
    return { ok: false, field: "lat", error: "يرجى إدخال قيمة رقمية صحيحة لخط العرض (بين -90 و 90)." };
  }
  if (lat < -90 || lat > 90) {
    return { ok: false, field: "lat", error: "خط العرض خارج النطاق المسموح به (يجب أن يكون بين -90 و 90)." };
  }
  if (!Number.isFinite(lng)) {
    return { ok: false, field: "lng", error: "يرجى إدخال قيمة رقمية صحيحة لخط الطول (بين -180 و 180)." };
  }
  if (lng < -180 || lng > 180) {
    return { ok: false, field: "lng", error: "خط الطول خارج النطاق المسموح به (يجب أن يكون بين -180 و 180)." };
  }
  return { ok: true, lat, lng, field: null, error: "" };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findNearestCity(lat, lng, cities = state.cities) {
  if (!Array.isArray(cities) || !cities.length || !isValidCoords(lat, lng)) return null;
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    if (!c || !isValidCoords(c.lat, c.lng)) continue;
    const d = haversineKm(lat, lng, c.lat, c.lng);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best ? { city: best, distanceKm: bestDist } : null;
}

function indexCitiesCatalog(rawCities) {
  if (!Array.isArray(rawCities)) return [];
  const out = [];
  for (let i = 0; i < rawCities.length; i++) {
    const c = rawCities[i];
    if (!c || typeof c.cityAr !== "string" || !isValidCoords(c.lat, c.lng)) continue;
    const aliases = Array.isArray(c.aliases) ? c.aliases.filter(a => typeof a === "string") : [];
    const countryAr = typeof c.countryAr === "string" ? c.countryAr : "";
    out.push({
      id: typeof c.id === "string" && c.id ? c.id : `city_${i}`,
      cityAr: c.cityAr.trim(),
      countryAr: countryAr.trim(),
      aliases,
      lat: c.lat,
      lng: c.lng,
      tz: typeof c.tz === "string" ? c.tz.trim() : "",
      featured: Boolean(c.featured),
      _cityNorm: normArSearch(c.cityAr),
      _aliasesNorm: aliases.map(a => normArSearch(a)),
      _search: normArSearch([c.cityAr, countryAr, ...aliases].join(" "))
    });
  }
  return out;
}

function filterCities(cities, query) {
  if (!Array.isArray(cities)) return [];
  const q = normArSearch(query);
  if (!q) return cities;
  const tokens = q.split(" ").filter(Boolean);
  const scored = [];
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    const searchHay = c._search !== undefined
      ? c._search
      : normArSearch([c.cityAr, c.countryAr, ...(c.aliases || [])].join(" "));
    if (!matchesAllTokens(searchHay, tokens)) continue;
    const cityNorm = c._cityNorm !== undefined ? c._cityNorm : normArSearch(c.cityAr);
    const aliasesNorm = c._aliasesNorm !== undefined
      ? c._aliasesNorm
      : (c.aliases || []).map(a => normArSearch(a));
    let rank = 2;
    if (cityNorm === q || aliasesNorm.includes(q)) rank = 0;
    else if (cityNorm.startsWith(q) || aliasesNorm.some(a => a.startsWith(q))) rank = 1;
    scored.push({ city: c, rank, idx: i });
  }
  scored.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
  return scored.map(s => s.city);
}

function getLocationPillText(loc = state.location) {
  if (!loc || loc.source === "default") {
    return `${(loc && loc.cityAr) || DEFAULT_LOCATION.cityAr} (افتراضي)`;
  }
  if (loc.cityAr) return loc.cityAr;
  return "موقع محفوظ";
}

function getLocationSourceLabel(source) {
  if (source === "gps") return "GPS";
  if (source === "ip") return "موقع تقريبي (IP)";
  if (source === "nominatim") return "بحث عبر الإنترنت";
  if (source === "catalog") return "من القائمة";
  if (source === "manual") return "إحداثيات يدوية";
  return "افتراضي";
}

function formatApproxCoords(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return "";
  return `${la.toFixed(2)}°, ${ln.toFixed(2)}°`;
}

function writeUnifiedLocationSettings(partial) {
  if (typeof localStorage === "undefined") return null;
  const key = typeof LOCATION_SETTINGS_KEY === "string" ? LOCATION_SETTINGS_KEY : "mafatih_location_settings";
  let existing = {};
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) existing = parsed;
    }
  } catch {}
  const next = {
    version: 1,
    ...existing,
    ...partial
  };
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {}
  return next;
}

function persistLocation(loc) {
  const payload = {
    lat: Number(loc.lat),
    lng: Number(loc.lng),
    cityAr: loc.cityAr || "",
    countryAr: loc.countryAr || "",
    tz: typeof loc.tz === "string" ? loc.tz.trim() : "",
    source: loc.source || "default"
  };
  try {
    const serialized = JSON.stringify(payload);
    localStorage.setItem(LOCATION_STORAGE_KEY, serialized);
    localStorage.setItem("mafatih_coords", serialized);
    localStorage.setItem("mafatih_coords_source", payload.source);
  } catch {}
  const unifiedPatch = {
    ...payload,
    onlineGeocodingEnabled: typeof state !== "undefined" && typeof state.onlineGeocodingEnabled === "boolean"
      ? state.onlineGeocodingEnabled
      : true
  };
  if (typeof state !== "undefined" && state && state.calcSettings && typeof state.calcSettings === "object") {
    unifiedPatch.method = state.calcSettings.method || "Jafari";
    unifiedPatch.customAngles = state.calcSettings.customAngles || { fajr: 16, maghrib: 4.5, isha: 14 };
    unifiedPatch.highLatitudeRule = state.calcSettings.highLatitudeRule || "recommended";
    unifiedPatch.madhab = state.calcSettings.madhab || "Shafi";
    if (state.calcSettings.adjustments) unifiedPatch.adjustments = state.calcSettings.adjustments;
  }
  writeUnifiedLocationSettings(unifiedPatch);
}

/* Embedded 50-City Offline Fallback & Nominatim Geocoding (Forward + Reverse + Bounded Cache) */
// @stitch-chunk-end

// @stitch-chunk:03
function syncSettingsCalcSummary() {
  const el = $("#settingsCalcMethodSummary");
  if (!el) return;
  const meta = getCalcMethodMeta(state.calcSettings && state.calcSettings.method);
  el.textContent = meta ? meta.labelAr : "";
}

function syncLocationUI() {
  const loc = state.location;
  const pillText = getLocationPillText(loc);
  const fullLabel = loc.countryAr ? `${loc.cityAr}، ${loc.countryAr}` : pillText;

  const settingsLocSummary = $("#settingsLocationSummary");
  if (settingsLocSummary) {
    settingsLocSummary.textContent = fullLabel;
  }
  syncSettingsCalcSummary();

  const refs = typeof coreHooks.getHeroRefs === "function" ? coreHooks.getHeroRefs() : null;
  if (refs && refs.locPill && refs.locPillText) {
    refs.locPillText.textContent = pillText;
    refs.locPill.classList.toggle("is-default", loc.source === "default");
    const aria = buildAccessibleButtonLabel([pillText], `الموقع الحالي: ${fullLabel} — اضغط لتغيير الموقع`);
    refs.locPill.setAttribute("aria-label", aria);
    refs.locPill.title = aria;
  }

  if (typeof syncNotifBtn === "function") {
    syncNotifBtn();
  }

  if (state.locationDialogOpen && !$("#modalRoot").hidden) {
    const dlgGpsBtn = $("#locGpsBtn");
    const dlgGpsLabel = $("#locGpsLabel");
    if (dlgGpsBtn) {
      dlgGpsBtn.disabled = state.gpsLoading;
      dlgGpsBtn.classList.toggle("loading", state.gpsLoading);
      dlgGpsBtn.setAttribute("aria-busy", String(state.gpsLoading));
    }
    if (dlgGpsLabel) {
      dlgGpsLabel.textContent = state.gpsLoading ? "جارٍ تحديد الموقع..." : "تحديد موقعي عبر GPS";
    }
    const curCity = $("#locCurrentCity");
    const curBadge = $("#locCurrentBadge");
    const curCoords = $("#locCurrentCoords");
    if (curCity) curCity.textContent = loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText;
    if (curBadge) {
      curBadge.textContent = getLocationSourceLabel(loc.source);
      curBadge.className = "pop-badge" + (loc.source === "default" ? "" : " ok");
    }
    if (curCoords) {
      curCoords.textContent = formatApproxCoords(loc.lat, loc.lng);
    }
  }

  if (state.qiblaDialogOpen && !$("#modalRoot").hidden) {
    refreshQiblaLocationUI();
  }
}

function migrateLegacyLocationIfNeeded() {
  if (!state.locationNeedsMigration || !state.cities.length) return false;
  const prevTz = state.location.tz || "";
  const nearest = findNearestCity(state.location.lat, state.location.lng, state.cities);
  if (nearest && nearest.city) {
    state.location.cityAr = nearest.city.cityAr;
    state.location.countryAr = nearest.city.countryAr || "";
    if (!state.location.tz && nearest.city.tz) {
      state.location.tz = nearest.city.tz;
    }
  } else {
    state.location.cityAr = "موقع محفوظ";
    state.location.countryAr = "";
  }
  state.locationNeedsMigration = false;
  persistLocation(state.location);
  syncLocationUI();
  if (state.location.tz && state.location.tz !== prevTz && typeof renderWorshipTimes === "function") {
    if (typeof invalidateWorshipCache === "function") invalidateWorshipCache();
    renderWorshipTimes();
  }
  return true;
}

// @stitch-chunk-end

const TIME_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: true });
const TIME_FMT_CACHE = new Map();
const TIME_SEC_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
const TIME_SEC_FMT_CACHE = new Map();
function getTimeFormatter(timeZone) {
  const tz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (!tz) return TIME_FMT;
  if (TIME_FMT_CACHE.has(tz)) return TIME_FMT_CACHE.get(tz);
  try {
    const fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: tz
    });
    TIME_FMT_CACHE.set(tz, fmt);
    return fmt;
  } catch {
    TIME_FMT_CACHE.set(tz, TIME_FMT);
    return TIME_FMT;
  }
}
function getTimeWithSecondsFormatter(timeZone) {
  const tz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (!tz) return TIME_SEC_FMT;
  if (TIME_SEC_FMT_CACHE.has(tz)) return TIME_SEC_FMT_CACHE.get(tz);
  try {
    const fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      timeZone: tz
    });
    TIME_SEC_FMT_CACHE.set(tz, fmt);
    return fmt;
  } catch {
    TIME_SEC_FMT_CACHE.set(tz, TIME_SEC_FMT);
    return TIME_SEC_FMT;
  }
}
function fmtTime(d, tzOverride) {
  if (!d || isNaN(d.getTime())) return "--:--";
  const tz = tzOverride !== undefined
    ? tzOverride
    : (typeof state !== "undefined" && state.location && state.location.tz ? state.location.tz : "");
  return getTimeFormatter(tz).format(d);
}
function fmtTimeWithSeconds(d, tzOverride) {
  if (!d || isNaN(d.getTime())) return "--:--:--";
  const tz = tzOverride !== undefined
    ? tzOverride
    : (typeof state !== "undefined" && state.location && state.location.tz ? state.location.tz : "");
  return getTimeWithSecondsFormatter(tz).format(d);
}
function fmtCountdown(ms) {
  const pos = ms > 0 ? ms : ms + 86400000;
  const hh = String(Math.floor(pos / 3600000)).padStart(2, "0");
  const mm = String(Math.floor((pos % 3600000) / 60000)).padStart(2, "0");
  const ss = String(Math.floor((pos % 60000) / 1000)).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

const CALC_SETTINGS_KEY = "mafatih_calc_settings";
const CALC_SETTINGS_VERSION = 1;
const CALC_ANGLE_MIN = 0;
const CALC_ANGLE_MAX = 30;
const CALC_OFFSET_MIN = -60;
const CALC_OFFSET_MAX = 60;

const CALC_METHODS = [
  { id: "Jafari", labelAr: "الجعفري (الافتراضي)", shortAr: "الجعفري", anglesHint: "الفجر 16° · المغرب 4.5° · العشاء 14°" },
  { id: "Tehran", labelAr: "معهد الجيوفيزياء بطهران", shortAr: "طهران", anglesHint: "الفجر 17.7° · المغرب 4.5° · العشاء 14°" },
  { id: "MuslimWorldLeague", labelAr: "رابطة العالم الإسلامي", shortAr: "رابطة العالم الإسلامي", anglesHint: "الفجر 18° · العشاء 17°" },
  { id: "Egyptian", labelAr: "الهيئة المصرية العامة للمساحة", shortAr: "الهيئة المصرية", anglesHint: "الفجر 19.5° · العشاء 17.5°" },
  { id: "Karachi", labelAr: "جامعة العلوم الإسلامية بكراتشي", shortAr: "كراتشي", anglesHint: "الفجر 18° · العشاء 18°" },
  { id: "UmmAlQura", labelAr: "أم القرى (مكة المكرمة)", shortAr: "أم القرى", anglesHint: "الفجر 18.5° · العشاء 90 د" },
  { id: "Dubai", labelAr: "دبي", shortAr: "دبي", anglesHint: "الفجر 18.2° · العشاء 18.2°" },
  { id: "MoonsightingCommittee", labelAr: "لجنة رؤية الهلال", shortAr: "لجنة رؤية الهلال", anglesHint: "الفجر 18° · العشاء 18°" },
  { id: "NorthAmerica", labelAr: "أمريكا الشمالية (ISNA)", shortAr: "أمريكا الشمالية (ISNA)", anglesHint: "الفجر 15° · العشاء 15°" },
  { id: "Kuwait", labelAr: "الكويت", shortAr: "الكويت", anglesHint: "الفجر 18° · العشاء 17.5°" },
  { id: "Qatar", labelAr: "قطر", shortAr: "قطر", anglesHint: "الفجر 18° · العشاء 90 د" },
  { id: "Singapore", labelAr: "سنغافورة", shortAr: "سنغافورة", anglesHint: "الفجر 20° · العشاء 18°" },
  { id: "Turkey", labelAr: "رئاسة الشؤون الدينية التركية", shortAr: "تركيا", anglesHint: "الفجر 18° · العشاء 17°" },
  { id: "Other", labelAr: "مخصص (زوايا مخصصة)", shortAr: "مخصص", anglesHint: "تحديد زوايا الفجر والمغرب والعشاء يدوياً" }
];
const VALID_CALC_METHOD_IDS = new Set(CALC_METHODS.map(m => m.id));

const HIGH_LATITUDE_RULES = [
  { id: "recommended", labelAr: "تلقائي حسب خط العرض (موصى به)" },
  { id: "MiddleOfTheNight", labelAr: "منتصف الليل" },
  { id: "SeventhOfTheNight", labelAr: "سُبع الليل" },
  { id: "TwilightAngle", labelAr: "زاوية الشفق" }
];
const VALID_HIGH_LAT_RULES = new Set(HIGH_LATITUDE_RULES.map(r => r.id));

const ASR_MADHABS = [
  { id: "Shafi", labelAr: "الجمهور / الشافعي (ظل المثل)" },
  { id: "Hanafi", labelAr: "الحنفي (ظل المثلين)" }
];
const VALID_ASR_MADHABS = new Set(ASR_MADHABS.map(m => m.id));

const PRAYER_ADJUSTMENT_FIELDS = [
  { key: "fajr", labelAr: "الفجر" },
  { key: "sunrise", labelAr: "الشروق" },
  { key: "dhuhr", labelAr: "الظهر" },
  { key: "asr", labelAr: "العصر" },
  { key: "maghrib", labelAr: "المغرب" },
  { key: "isha", labelAr: "العشاء" }
];

const DEFAULT_CALC_SETTINGS = {
  version: CALC_SETTINGS_VERSION,
  method: "Jafari",
  customAngles: { fajr: 16, maghrib: 4.5, isha: 14 },
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }
};

function cloneDefaultCalcSettings() {
  return {
    version: CALC_SETTINGS_VERSION,
    method: DEFAULT_CALC_SETTINGS.method,
    customAngles: { ...DEFAULT_CALC_SETTINGS.customAngles },
    highLatitudeRule: DEFAULT_CALC_SETTINGS.highLatitudeRule,
    madhab: DEFAULT_CALC_SETTINGS.madhab,
    adjustments: { ...DEFAULT_CALC_SETTINGS.adjustments }
  };
}

function parseCalcNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== "string") return NaN;
  const cleaned = raw
    .trim()
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06F0))
    .replace(/[−–—]/g, "-")
    .replace(/[٫،,]/g, ".");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function clampAngle(raw, fallback) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(CALC_ANGLE_MAX, Math.max(CALC_ANGLE_MIN, num));
  return Math.round(clamped * 100) / 100;
}

function clampOffset(raw) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  return Math.min(CALC_OFFSET_MAX, Math.max(CALC_OFFSET_MIN, rounded));
}

function normalizeCalcSettings(raw) {
  const def = cloneDefaultCalcSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;

  const method = typeof raw.method === "string" && VALID_CALC_METHOD_IDS.has(raw.method)
    ? raw.method
    : def.method;
  const highLatitudeRule = typeof raw.highLatitudeRule === "string" && VALID_HIGH_LAT_RULES.has(raw.highLatitudeRule)
    ? raw.highLatitudeRule
    : def.highLatitudeRule;
  const madhab = typeof raw.madhab === "string" && VALID_ASR_MADHABS.has(raw.madhab)
    ? raw.madhab
    : def.madhab;

  const rawAngles = raw.customAngles && typeof raw.customAngles === "object" ? raw.customAngles : {};
  const customAngles = {
    fajr: clampAngle(rawAngles.fajr, def.customAngles.fajr),
    maghrib: clampAngle(rawAngles.maghrib, def.customAngles.maghrib),
    isha: clampAngle(rawAngles.isha, def.customAngles.isha)
  };

  const rawAdj = raw.adjustments && typeof raw.adjustments === "object" ? raw.adjustments : {};
  const adjustments = {
    fajr: clampOffset(rawAdj.fajr),
    sunrise: clampOffset(rawAdj.sunrise),
    dhuhr: clampOffset(rawAdj.dhuhr),
    asr: clampOffset(rawAdj.asr),
    maghrib: clampOffset(rawAdj.maghrib),
    isha: clampOffset(rawAdj.isha)
  };

  return {
    version: CALC_SETTINGS_VERSION,
    method,
    customAngles,
    highLatitudeRule,
    madhab,
    adjustments
  };
}

function readCalcSettings() {
  if (typeof localStorage === "undefined") return cloneDefaultCalcSettings();
  try {
    const unifiedKey = typeof LOCATION_SETTINGS_KEY === "string" ? LOCATION_SETTINGS_KEY : "mafatih_location_settings";
    const unifiedStr = localStorage.getItem(unifiedKey);
    if (unifiedStr) {
      const parsedUnified = JSON.parse(unifiedStr);
      if (parsedUnified && typeof parsedUnified === "object" && !Array.isArray(parsedUnified) && typeof parsedUnified.method === "string") {
        return normalizeCalcSettings(parsedUnified);
      }
    }
  } catch {}
  try {
    const rawStr = localStorage.getItem(CALC_SETTINGS_KEY);
    if (!rawStr) return cloneDefaultCalcSettings();
    const parsed = JSON.parse(rawStr);
    return normalizeCalcSettings(parsed);
  } catch {
    return cloneDefaultCalcSettings();
  }
}

function persistCalcSettings(settings) {
  const normalized = normalizeCalcSettings(settings);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CALC_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {}
    try {
      const unifiedKey = typeof LOCATION_SETTINGS_KEY === "string" ? LOCATION_SETTINGS_KEY : "mafatih_location_settings";
      let existing = {};
      const prevRaw = localStorage.getItem(unifiedKey);
      if (prevRaw) {
        const parsedPrev = JSON.parse(prevRaw);
        if (parsedPrev && typeof parsedPrev === "object" && !Array.isArray(parsedPrev)) existing = parsedPrev;
      }
      const locPatch = typeof state !== "undefined" && state && state.location && typeof state.location === "object"
        ? {
            lat: Number(state.location.lat),
            lng: Number(state.location.lng),
            cityAr: state.location.cityAr || "",
            countryAr: state.location.countryAr || "",
            tz: typeof state.location.tz === "string" ? state.location.tz.trim() : "",
            source: state.location.source || "default"
          }
        : {};
      const merged = {
        version: 1,
        ...existing,
        ...locPatch,
        method: normalized.method,
        customAngles: normalized.customAngles,
        highLatitudeRule: normalized.highLatitudeRule,
        madhab: normalized.madhab,
        adjustments: normalized.adjustments
      };
      if (typeof state !== "undefined" && state && typeof state.onlineGeocodingEnabled === "boolean") {
        merged.onlineGeocodingEnabled = state.onlineGeocodingEnabled;
      }
      localStorage.setItem(unifiedKey, JSON.stringify(merged));
    } catch {}
  }
  return normalized;
}

function getCalcMethodMeta(methodId) {
  return CALC_METHODS.find(m => m.id === methodId) || CALC_METHODS[0];
}

function getCalcSettingsKey(settings) {
  const s = normalizeCalcSettings(settings);
  const a = s.adjustments;
  const c = s.customAngles;
  return `${s.method}|${c.fajr},${c.maghrib},${c.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha}`;
}

function isCalcDraftDirty(draft, saved) {
  return getCalcSettingsKey(normalizeCalcSettings(draft)) !== getCalcSettingsKey(normalizeCalcSettings(saved));
}


function isPublishablePractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "complete");
}

function isPendingTextPractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text");
}

function comparePendingOrder(a, b) {
  return (isPendingTextPractice(a) ? 1 : 0) - (isPendingTextPractice(b) ? 1 : 0);
}

function isStructuralNote(it) {
  return Boolean(it && it.entry_kind === "structural_note");
}

const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;

function hasValidArabicString(text) {
  return typeof text === "string" && ARABIC_LETTER_RE.test(text.trim());
}

function hasArabicText(it) {
  return Boolean(it && hasValidArabicString(it.arabic_text));
}

const CANONICAL_SHELF_ORDER = [
  "الزيارات",
  "أدعية الآلام والأسقام",
  "الأحراز والعوذات",
  "أدعية الحوائج والفرج",
  "الصلوات المستحبة",
  "المناجاة",
  "خواص السور والآيات",
  "الصلوات على المعصومين",
  "آداب وأدعية الموت",
  "الأدعية المأثورة"
];

function getCanonicalShelf(it) {
  const book = it && typeof it.book === "string" ? it.book.trim() : "";
  const main = it && typeof it.main === "string" ? it.main.trim() : "";
  const type = it && typeof it.type === "string" ? it.type.trim() : "";

  if (main === "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها") {
    return "أدعية الآلام والأسقام";
  }
  if (main === "في بعض آداب وأدعية الموت") {
    return "آداب وأدعية الموت";
  }
  if (type === "مناجاة" || main.includes("المناجاة") || main.includes("مناجاة")) {
    return "المناجاة";
  }
  if (
    type === "صلوات على المعصومين" ||
    main === "المقام الثالث: الصلوات على الحجج الطاهرة عليهم السلام"
  ) {
    return "الصلوات على المعصومين";
  }
  if (
    book === "الباب الثالث: الزيارات" ||
    book === "الخاتمة ١: زيارة الأنبياء والمؤمنين" ||
    type === "زيارات وإذن دخول ووداع"
  ) {
    return "الزيارات";
  }
  if (
    main === "الصلوات المستحبة التي لم تُذكر في مفاتيح الجنان" ||
    type === "صلوات ركعتية"
  ) {
    return "الصلوات المستحبة";
  }
  if (
    type === "أحراز وعوذات" ||
    main === "بعض الأحراز والأدعية الموجزة" ||
    main === "الفصل التاسع: في بعض الأحراز والعوذات" ||
    main === "بعض الأدعية الموجزة والعوذات المختصرة"
  ) {
    return "الأحراز والعوذات";
  }
  if (
    main === "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات" ||
    main === "فضائل بعض السور" ||
    main === "سور العنكبوت والروم والدخان وحديث الكساء" ||
    main === "آيات الاسم الأعظم" ||
    type === "سور وآيات ومرويات ومقدمات" ||
    type === "فضائل وثواب وخواص"
  ) {
    return "خواص السور والآيات";
  }
  if (
    main === "الفصل العاشر: أدعية لحوائج الدنيا والآخرة" ||
    main === "الفصل السابع: أدعية للهم والغم والخوف وغيرها" ||
    main === "الفصل الثالث: أدعية عند الخروج من المنزل" ||
    main === "الفصل الخامس: أدعية للرزق" ||
    main === "الفصل الثامن: أدعية للعلل والأمراض" ||
    main === "الفصل السادس: الدعاء لقضاء الدين" ||
    main === "أدعية الوسائل إلى المسائل"
  ) {
    return "أدعية الحوائج والفرج";
  }
  return "الأدعية المأثورة";
}

function isOtherDeedsItem(it) {
  if (!isPublishablePractice(it)) return false;
  if (it.schedule_mode === "excluded") return true;
  if (it.execution_window && it.execution_window.recurrence && it.execution_window.recurrence !== "anytime") {
    return false;
  }
  return it.temporal === "بدون تاريخ أو وقت محدد";
}

function getTemporalBadgeLabel(it) {
  if (!it || isOtherDeedsItem(it)) return "";
  const rec = it.execution_window && it.execution_window.recurrence;
  if (rec === "daily") return "يومي";
  if (rec === "weekly") return "أسبوعي";
  if (rec === "monthly") return "شهري";
  if (rec === "annual") return "سنوي";
  const t = typeof it.temporal === "string" ? it.temporal.trim() : "";
  if (t.startsWith("يومي")) return "يومي";
  if (t.startsWith("أسبوعي")) return "أسبوعي";
  if (t.startsWith("شهري")) return "شهري";
  if (t.startsWith("سنوي")) return "سنوي";
  return "";
}


function getOrCreateAlertAudioContext() {
  try {
    const AudioCtx = (typeof window !== "undefined" && window.AudioContext)
      || (typeof globalThis !== "undefined" && globalThis.AudioContext);
    if (!AudioCtx) return null;
    if (!alertAudioCtx || alertAudioCtx.state === "closed") {
      alertAudioCtx = new AudioCtx();
    }
    return alertAudioCtx;
  } catch {
    return null;
  }
}

function unlockAlertAudio() {
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      Promise.resolve(ctx.resume()).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

function playAlertChime(modeOverride, opts = {}) {
  const prefs = getEffectiveAlertPrefs();
  const mode = modeOverride || prefs.soundMode;
  if (mode === "off") return false;
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") return false;
    if (ctx.state === "suspended") {
      if (opts && opts.fromUserGesture && typeof ctx.resume === "function") {
        Promise.resolve(ctx.resume()).catch(() => {});
      } else {
        if (typeof showAdhanBanner === "function") {
          const label = opts && opts.stationName ? `تنبيه ${opts.stationName}` : "تنبيه وقت الصلاة";
          showAdhanBanner(`اضغط لتشغيل ${label}`, {
            needsGesture: true,
            clipId: mode,
            stationName: (opts && opts.stationName) || ""
          });
        }
        return false;
      }
    }
    const baseTime = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
    const notes = mode === "tonal"
      ? [
          { freq: 587.33, start: 0.0, dur: 0.34, gain: 0.14, type: "triangle" },
          { freq: 622.25, start: 0.28, dur: 0.34, gain: 0.13, type: "sine" },
          { freq: 739.99, start: 0.58, dur: 0.44, gain: 0.14, type: "triangle" },
          { freq: 783.99, start: 0.96, dur: 0.42, gain: 0.13, type: "sine" },
          { freq: 587.33, start: 1.32, dur: 0.55, gain: 0.12, type: "sine" }
        ]
      : [
          { freq: 523.25, start: 0.0, dur: 0.42, gain: 0.12, type: "sine" },
          { freq: 659.25, start: 0.22, dur: 0.46, gain: 0.11, type: "sine" },
          { freq: 783.99, start: 0.46, dur: 0.62, gain: 0.10, type: "triangle" }
        ];
    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      if (osc.frequency && typeof osc.frequency.setValueAtTime === "function") {
        osc.frequency.setValueAtTime(n.freq, baseTime + n.start);
      }
      if (gain.gain && typeof gain.gain.setValueAtTime === "function") {
        gain.gain.setValueAtTime(0.0001, baseTime + n.start);
        if (typeof gain.gain.linearRampToValueAtTime === "function") {
          gain.gain.linearRampToValueAtTime(n.gain, baseTime + n.start + 0.03);
        }
        if (typeof gain.gain.exponentialRampToValueAtTime === "function") {
          gain.gain.exponentialRampToValueAtTime(0.0001, baseTime + n.start + n.dur);
        }
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(baseTime + n.start);
      osc.stop(baseTime + n.start + n.dur + 0.02);
    });
    return true;
  } catch {
    return false;
  }
}


function resolveAdhanClipUrl(clipId) {
  const clip = typeof ADHAN_CLIPS !== "undefined" && ADHAN_CLIPS ? ADHAN_CLIPS[clipId] : null;
  if (!clip || !clip.url) return null;
  try {
    const base = (typeof window !== "undefined" && window.location && window.location.href)
      ? window.location.href
      : "https://amli.local/";
    return new URL(clip.url, base).href;
  } catch {
    return clip.url;
  }
}

async function isAdhanClipCached(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved || typeof caches === "undefined" || typeof caches.open !== "function") return false;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    const match = await cache.match(resolved);
    return Boolean(match);
  } catch {
    return false;
  }
}

async function pruneUnusedAdhanCache(keepClipId) {
  if (typeof caches === "undefined" || typeof caches.open !== "function") return 0;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    if (!cache || typeof cache.keys !== "function" || typeof cache.delete !== "function") return 0;
    const keepUrl = keepClipId ? resolveAdhanClipUrl(keepClipId) : null;
    const keys = await cache.keys();
    let deleted = 0;
    for (const req of keys) {
      const reqUrl = typeof req === "string" ? req : (req && req.url ? req.url : "");
      if (!keepUrl || reqUrl !== keepUrl) {
        const ok = await cache.delete(req);
        if (ok) deleted++;
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}

async function cacheAdhanClip(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved || typeof caches === "undefined" || typeof caches.open !== "function") return false;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    const existing = await cache.match(resolved);
    if (existing) {
      await pruneUnusedAdhanCache(clipId);
      return true;
    }
    if (typeof fetch !== "function") return false;
    const res = await fetch(resolved);
    if (!res || !res.ok || res.status !== 200) return false;
    await cache.put(resolved, typeof res.clone === "function" ? res.clone() : res);
    await pruneUnusedAdhanCache(clipId);
    return true;
  } catch {
    return false;
  }
}

async function getCachedAdhanBlobUrl(clipId, opts = {}) {
  const allowNetwork = opts.allowNetwork !== false;
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved) return { url: null, cached: false };
  if (typeof caches !== "undefined" && typeof caches.open === "function") {
    try {
      const cache = await caches.open(ADHAN_AUDIO_CACHE);
      let res = await cache.match(resolved);
      if (!res && allowNetwork) {
        const ok = await cacheAdhanClip(clipId);
        if (ok) res = await cache.match(resolved);
      }
      if (res && typeof res.blob === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = await res.blob();
        return { url: URL.createObjectURL(blob), cached: true, isBlob: true };
      }
      if (res) {
        return { url: resolved, cached: true, isBlob: false };
      }
    } catch {}
  }
  return { url: null, cached: false };
}

function handleAdhanBannerPlayClick(playBtn) {
  if (!playBtn) return;
  const soundMode = playBtn.dataset.clipId || getEffectiveAlertPrefs().soundMode;
  const label = playBtn.dataset.stationName || "";
  if (isAdhanClipMode(soundMode)) {
    playAdhanClip(soundMode, { fromUserGesture: true, stationName: label });
  } else if (soundMode && soundMode !== "off") {
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    playAlertChime(soundMode, { fromUserGesture: true, stationName: label });
    hideAdhanBanner();
  } else {
    hideAdhanBanner();
  }
}

function ensureAdhanBanner() {
  if (typeof $ !== "function") return null;
  let banner = $("#adhanBanner");
  if (banner || typeof document === "undefined" || !document.body) return banner;
  banner = document.createElement("div");
  banner.className = "adhan-banner";
  banner.id = "adhanBanner";
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  banner.hidden = true;
  banner.innerHTML =
    '<div class="adhan-banner-info">' +
      '<svg class="ms s18" aria-hidden="true"><use href="#ic-mosque"/></svg>' +
      '<span class="adhan-banner-text" id="adhanBannerText">الأذان</span>' +
    '</div>' +
    '<div class="adhan-banner-actions">' +
      '<button type="button" class="btn sl adhan-banner-btn" id="adhanBannerPlayBtn" hidden><svg class="ms s16" aria-hidden="true"><use href="#ic-play_circle"/></svg><span>تشغيل</span></button>' +
      '<button type="button" class="btn tonal sl adhan-banner-btn" id="adhanStopBtn"><svg class="ms s16" aria-hidden="true"><use href="#ic-notifications_off"/></svg><span>إيقاف</span></button>' +
      '<button type="button" class="icon-btn sl adhan-banner-close" id="adhanBannerCloseBtn" aria-label="إغلاق شريط الأذان"><svg class="ms s16" aria-hidden="true"><use href="#ic-close"/></svg></button>' +
    '</div>';
  document.body.appendChild(banner);
  const stopBtn = $("#adhanStopBtn");
  if (stopBtn) stopBtn.onclick = () => stopAdhanPlayback();
  const closeBtn = $("#adhanBannerCloseBtn");
  if (closeBtn) closeBtn.onclick = () => stopAdhanPlayback();
  const playBtn = $("#adhanBannerPlayBtn");
  if (playBtn) {
    playBtn.onclick = () => handleAdhanBannerPlayClick(playBtn);
  }
  return banner;
}

function showAdhanBanner(text, opts = {}) {
  const banner = ensureAdhanBanner();
  if (!banner || typeof $ !== "function") return;
  const textEl = $("#adhanBannerText");
  const playBtn = $("#adhanBannerPlayBtn");
  const stopBtn = $("#adhanStopBtn");
  if (textEl) textEl.textContent = text || "الأذان";
  if (playBtn) {
    playBtn.hidden = !opts.needsGesture;
    playBtn.dataset.clipId = opts.clipId || "";
    playBtn.dataset.stationName = opts.stationName || "";
  }
  if (stopBtn) stopBtn.hidden = Boolean(opts.needsGesture);
  banner.hidden = false;
}

function hideAdhanBanner() {
  if (typeof $ !== "function") return;
  const banner = $("#adhanBanner");
  if (banner) banner.hidden = true;
}

function stopAdhanPlayback() {
  try {
    if (activeAdhanAudio) {
      if (typeof activeAdhanAudio.pause === "function") activeAdhanAudio.pause();
      try { activeAdhanAudio.currentTime = 0; } catch {}
      activeAdhanAudio.onended = null;
      activeAdhanAudio.onerror = null;
      activeAdhanAudio = null;
    }
    if (activeAdhanBlobUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(activeAdhanBlobUrl);
    }
  } catch {}
  activeAdhanBlobUrl = null;
  activeAdhanClipId = null;
  hideAdhanBanner();
}

async function playAdhanClip(clipIdOverride, opts = {}) {
  const prefs = getEffectiveAlertPrefs();
  const clipId = clipIdOverride || prefs.soundMode;
  if (!isAdhanClipMode(clipId)) return { played: false, cached: false, reason: "invalid" };
  const clip = ADHAN_CLIPS[clipId];
  const label = opts.stationName ? `الأذان — ${opts.stationName}` : clip.label;

  stopAdhanPlayback();

  const allowNetwork = opts.allowNetwork !== false;
  const { url, cached, isBlob } = await getCachedAdhanBlobUrl(clipId, { allowNetwork });
  if (!url) {
    hideAdhanBanner();
    return { played: false, cached: false, reason: "unavailable" };
  }

  const AudioCtor = (typeof window !== "undefined" && window.Audio) || (typeof globalThis !== "undefined" && globalThis.Audio);
  if (typeof AudioCtor !== "function") {
    if (isBlob && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
    return { played: false, cached, reason: "no-audio-api" };
  }

  try {
    const audio = new AudioCtor(url);
    activeAdhanAudio = audio;
    activeAdhanBlobUrl = isBlob ? url : null;
    activeAdhanClipId = clipId;
    audio.onended = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    audio.onerror = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    showAdhanBanner(label, { needsGesture: false, clipId, stationName: opts.stationName || clip.label });
    const playResult = typeof audio.play === "function" ? audio.play() : null;
    await Promise.resolve(playResult);
    return { played: true, cached };
  } catch {
    showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, clipId, stationName: opts.stationName || clip.label });
    return { played: false, cached, reason: "autoplay-blocked" };
  }
}

const ADHAN_STATION_LABELS = Object.freeze({
  subh: "صلاة الصبح",
  shuruq: "صلاة الشروق",
  dhuhr: "صلاة الظهر",
  asr: "صلاة العصر",
  maghrib: "صلاة المغرب",
  isha: "صلاة العشاء",
  imsak: "الإمساك",
  midnight: "منتصف الليل الشرعي"
});

async function handlePlayAdhanTrigger(prayerId, stationNameOverride) {
  const prefs = getEffectiveAlertPrefs();
  if (prefs.soundMode === "off") return { played: false, reason: "muted" };
  const stationName = stationNameOverride || (typeof prayerId === "string" && Object.hasOwn(ADHAN_STATION_LABELS, prayerId) ? ADHAN_STATION_LABELS[prayerId] : "");
  if (isAdhanClipMode(prefs.soundMode)) {
    return playAdhanClip(prefs.soundMode, { fromUserGesture: true, stationId: prayerId, stationName });
  }
  const played = playAlertChime(prefs.soundMode, { fromUserGesture: true });
  return { played, reason: played ? "chime" : "blocked" };
}


/* Prayer Calculation Settings Summary & Material 3 Dialog */
function resetCalcHubGuard() {
  sharedRefs.activeCalcHubGuard = null;
}

function handleCalcDirtyNavigationAttempt(target, triggerEl = null) {
  if (!state.calcDialogOpen || !sharedRefs.activeCalcHubGuard) return false;
  if (!sharedRefs.activeCalcHubGuard.isDirty()) return false;
  sharedRefs.activeCalcHubGuard.showBanner(target, triggerEl);
  return true;
}

function handleCalcDirtyCloseAttempt(options = {}) {
  if (!state.calcDialogOpen || !sharedRefs.activeCalcHubGuard) return false;
  if (sharedRefs.activeCalcHubGuard.isBannerVisible()) {
    if (options && options.fromEscape) {
      sharedRefs.activeCalcHubGuard.dismissBanner(true);
    } else {
      sharedRefs.activeCalcHubGuard.focusBanner();
    }
    return true;
  }
  if (!sharedRefs.activeCalcHubGuard.isDirty()) return false;
  sharedRefs.activeCalcHubGuard.showBanner("close", (options && options.triggerEl) || document.activeElement);
  return true;
}

function applyCalcSettingsUpdate(nextSettings, options = {}) {
  const normalized = persistCalcSettings(nextSettings);
  state.calcSettings = normalized;
  syncSettingsCalcSummary();

  invalidateWorshipCache();
  dayMatchCache.clear();
  debouncedRenderDayOccasions.cancel();

  let hasLegacyHijriOverride = false;
  try {
    hasLegacyHijriOverride = Boolean(localStorage.getItem(LEGACY_HIJRI_OVERRIDE_KEY));
  } catch {}
  if (!hasLegacyHijriOverride) {
    loadHijriDate();
  }

  loadProgressStore();
  renderWorshipTimes();
  renderCalendar();
  renderDayOccasions();
  state.renderedTabs.calendar = true;
  state.dirtyTabs.calendar = !state.dataLoaded;

  if (options.message) {
    if (options.undoSnapshot) {
      const undoSnapshot = normalizeCalcSettings(options.undoSnapshot);
      toast(options.message, {
        variant: "success",
        actionLabel: "تراجع",
        onAction: () => {
          applyCalcSettingsUpdate(undoSnapshot, {
            message: "تم التراجع عن تعديل إعدادات الحساب"
          });
          if (state.calcDialogOpen && sharedRefs.activeCalcHubGuard && typeof sharedRefs.activeCalcHubGuard.syncForm === "function") {
            sharedRefs.activeCalcHubGuard.syncForm(undoSnapshot);
          }
        }
      });
    } else {
      toast(options.message);
    }
    announceStatus(options.message);
  }
  return normalized;
}

// @stitch-chunk-end

// @stitch-chunk:07
function normAr(s) {
  return (s || "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ىی]/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ة/g, "ه")
    .replace(/ذو القعده/g, "ذي القعده")
    .replace(/ذو الحجه/g, "ذي الحجه");
}

function normArSearch(s) {
  return normAr(s).toLowerCase().replace(/\s+/g, " ").trim();
}

function finalizeArSearch(normText) {
  return normText ? normText.toLowerCase().replace(/\s+/g, " ").trim() : "";
}

const normalizedShelfCache = new Map();

function getNormalizedShelf(shelf) {
  let cached = normalizedShelfCache.get(shelf);
  if (cached === undefined) {
    cached = normArSearch(shelf);
    normalizedShelfCache.set(shelf, cached);
  }
  return cached;
}

function getItemTemporalCategory(it) {
  const rec = it && it.execution_window && typeof it.execution_window.recurrence === "string"
    ? it.execution_window.recurrence.trim().toLowerCase()
    : "";
  if (rec === "daily") return "daily";
  if (rec === "weekly") return "weekly";
  if (rec === "annual" || rec === "monthly") return "annual";
  if (rec === "anytime") return "anytime";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (t.includes("يومي")) return "daily";
  if (t.includes("أسبوعي") || t.includes("اسبوعي")) return "weekly";
  if (t.includes("سنوي") || t.includes("شهري")) return "annual";
  return "anytime";
}

function getItemTemporalLabel(it) {
  const rec = it && it.execution_window && typeof it.execution_window.recurrence === "string"
    ? it.execution_window.recurrence.trim().toLowerCase()
    : "";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (rec === "monthly" || t.includes("شهري")) return "شهري";
  const cat = getItemTemporalCategory(it);
  if (cat === "daily") return "يومي";
  if (cat === "weekly") return "أسبوعي";
  if (cat === "annual") return "سنوي";
  return "مطلق";
}

function joinNonEmptySearchParts(a, b, c) {
  let out = a || "";
  if (b) out = out ? `${out} ${b}` : b;
  if (c) out = out ? `${out} ${c}` : c;
  return out;
}

function precomputeNormFields(items) {
  if (!Array.isArray(items)) return;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== "object") continue;
    if (typeof it._normTitle !== "string") it._normTitle = normAr(it.title);
    if (typeof it._normMain !== "string") it._normMain = normAr(it.main);
  }
}

function precomputeSearchFields(items) {
  if (!Array.isArray(items)) return;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== "object") continue;
    const normTitle = typeof it._normTitle === "string" ? it._normTitle : normAr(it.title);
    const normMain = typeof it._normMain === "string" ? it._normMain : normAr(it.main);
    it._normTitle = normTitle;
    it._normMain = normMain;

    const sTitle = finalizeArSearch(normTitle);
    const sAbout = it.about ? normArSearch(it.about) : "";
    const sMain = finalizeArSearch(normMain);
    const sShelf = getNormalizedShelf(getCanonicalShelf(it));
    const sTemporal = normArSearch(`${getItemTemporalLabel(it)} ${it.temporal || ""}`);

    const sCal = joinNonEmptySearchParts(sTitle, sAbout, sMain);
    const sOther = sShelf ? (sCal ? `${sCal} ${sShelf}` : sShelf) : sCal;
    const sGlobal = sTemporal ? (sOther ? `${sOther} ${sTemporal}` : sTemporal) : sOther;

    it._sTitle = sTitle;
    it._sCal = sCal;
    it._sOther = sOther;
    it._sGlobal = sGlobal;
  }
}

function matchesAllTokens(text, tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!text.includes(tokens[i])) return false;
  }
  return true;
}

function titleMatchRank(titleNorm, tokens) {
  let hits = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (titleNorm.includes(tokens[i])) hits++;
  }
  if (hits === tokens.length) return 2;
  if (hits > 0) return 1;
  return 0;
}


function debounce(fn, ms) {
  let timer = null;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, ms);
  };
  debounced.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  return debounced;
}


function renderDataPending(box) {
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
    btn.onclick = retryLoadCatalog;
    wrap.appendChild(btn);
  } else {
    p.innerHTML = `${ic("schedule", "s18")}<span>جارٍ تحميل الأعمال والمناسبات...</span>`;
    wrap.appendChild(p);
  }
  box.appendChild(wrap);
}


function createLibCard(it, halfFocus = false, showShelf = false, dateObj = null, showTemporalBadge = false, options = null) {
  const itemId = "m-" + it.id;
  const resolveDateObj = () => dateObj || state.hijri;
  const dateKey = getHijriDateKey(resolveDateObj());
  const totalSteps = getItemAccordionCount(it);
  const prog = getItemProgress(dateKey, itemId);

  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap" + (halfFocus ? " half-focus" : "") + (prog.done ? " is-done" : "");

  const el = document.createElement("button");
  el.type = "button";
  el.className = "lib-card sl" + (halfFocus ? " half-focus" : "") + (prog.done ? " is-done" : "");
  const statusPill = halfFocus ? '<span class="state-pill">غير اليوم</span>' : "";
  const temporalLabel = showTemporalBadge && typeof getTemporalBadgeLabel === "function"
    ? getTemporalBadgeLabel(it)
    : "";
  const temporalPill = temporalLabel
    ? `<span class="state-pill temporal-pill">${temporalLabel}</span>`
    : "";
  const pendingPill = isPendingTextPractice(it)
    ? '<span class="verify-badge is-pending pending-text-badge" title="النص العربي الكامل لهذا العمل قيد التحقيق والإضافة">النص قيد التحقيق</span>'
    : "";
  const resolvedCitations = typeof resolveItemCitations === "function"
    ? resolveItemCitations(it)
    : {
      verification_status: it.verification_status,
      verification_tier: getVerificationTier(it.verification_status, it.citations, it && it.entry_kind === "structural_note"),
      citations: Array.isArray(it.citations) ? it.citations : []
    };
  const verifyPill = renderVerificationBadgeHtml(resolvedCitations, { variant: "compact", itemId: it.id });
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = showShelf && shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : (itemType || shelf || "");
  const bookmarked = typeof isItemInAnyCollection === "function"
    ? isItemInAnyCollection(it.id)
    : (Array.isArray(state.bookmarks) && state.bookmarks.includes(Number(it.id)));
  const bmIconHtml = bookmarked
    ? `<span class="card-bm-icon" aria-label="محفوظ في محفوظاتي" title="محفوظ في محفوظاتي">${ic("bookmark-fill", "s14")}</span>`
    : "";
  el.innerHTML = `
    <div class="lib-card-body">
      <div class="lib-title">${it.title}</div>
      <div class="lib-card-foot">
        <div class="lib-meta">${metaText}</div>
        ${bmIconHtml}
      </div>
    </div>
    <div class="card-prog-foot">${pendingPill}${verifyPill}${temporalPill}${statusPill}${renderProgressBadgeHtml(dateKey, itemId, totalSteps)}</div>
  `;
  el.onclick = () => openItemModal(it, { dateObj: resolveDateObj(), triggerEl: el });

  const chkBtn = document.createElement("button");
  chkBtn.type = "button";
  chkBtn.className = "card-check-btn sl";
  chkBtn.setAttribute("aria-pressed", String(prog.done));
  chkBtn.setAttribute("aria-label", getCompletionAriaLabel(it.title, prog.done, "اكتمل"));
  chkBtn.innerHTML = `${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}<span class="card-check-label">اكتمل</span>`;
  chkBtn.onclick = () => {
    const activeDateKey = getHijriDateKey(resolveDateObj());
    const res = toggleItemCompleteAll(activeDateKey, itemId, totalSteps);
    syncProgressViews(activeDateKey);
    const msg = res.done ? `تم إتمام «${it.title}»` : `تم إلغاء إتمام «${it.title}»`;
    toast(msg);
    announceStatus(msg);
  };

  wrap.appendChild(el);
  if (options && typeof options.onRemove === "function") {
    const actionsWrap = document.createElement("div");
    actionsWrap.className = "lib-card-actions";
    actionsWrap.appendChild(chkBtn);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "card-remove-btn sl";
    const removeLabel = typeof options.removeLabel === "string" && options.removeLabel.trim()
      ? options.removeLabel.trim()
      : `إزالة «${it.title}» من المحفوظات`;
    removeBtn.setAttribute("aria-label", removeLabel);
    removeBtn.title = removeLabel;
    removeBtn.innerHTML = ic("close", "s18");
    removeBtn.onclick = e => {
      if (e && typeof e.stopPropagation === "function") e.stopPropagation();
      options.onRemove(it, removeBtn);
    };
    actionsWrap.appendChild(removeBtn);
    wrap.appendChild(actionsWrap);
  } else {
    wrap.appendChild(chkBtn);
  }
  return wrap;
}

/* Accordion & Modal Checklist Builders */
const itemDetailCache = new Map();
const bodySearchIndexCache = new Map();
const detailChunkCache = new Map();
const detailChunkInflight = new Map();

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

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  "تكبير الله ثلاثاً، ثم تسبيح السيدة الزهراء عليها السلام (٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)، ثم قراءة نص التعقيب المأثور.",
  "استحضار عظمة الله تعالى وترديد التسبيحات والتهليلات بالعدد الوارد مع التدبر.",
  "الوضوء واستقبال القبلة، ثم قراءة الدعاء الوارد والتوسل قبل الأخذ بالاستخارة وفق الكيفية المذكورة في النص."
]);
const PENDING_GUIDE_PERFORMANCE_NOTICE =
  "كيفية الأداء التفصيلية لهذا العمل قيد التحقيق والمراجعة من كتاب مفاتيح الجنان، ويُرجى الرجوع إلى النص المأثور أعلاه والعمل بما ورد فيه.";

function isDefaultGuideWaking(text) {
  return typeof text === "string" && text.trim() === DEFAULT_GUIDE_WAKING;
}

function isDefaultGuideClosing(text) {
  return typeof text === "string" && text.trim() === DEFAULT_GUIDE_CLOSING;
}

function isBoilerplateGuidePerformance(text) {
  return typeof text === "string" && BOILERPLATE_GUIDE_PERFORMANCES.has(text.trim());
}

function getItemSteps(it) {
  const merged = getMergedItem(it);
  if (isStructuralNote(merged)) return [];
  const g = merged.guide || {};
  const isPrayer = shouldIncludeWuduForItem(merged);
  const steps = [];
  if (typeof merged.fadila === "string" && merged.fadila.trim()) {
    steps.push({ title: getFadilaHeading(merged.type), text: merged.fadila.trim() });
  }
  const hasDetailPayload = Object.prototype.hasOwnProperty.call(merged, "arabic_text");
  const missingText = (hasDetailPayload || isPendingTextPractice(merged)) && !hasArabicText(merged);
  const rawPerf = typeof g.performance === "string" ? g.performance.trim() : "";
  let perfText = rawPerf || PENDING_GUIDE_PERFORMANCE_NOTICE;
  if (missingText && (perfText.includes("قراءة النص الوارد") || isBoilerplateGuidePerformance(perfText))) {
    perfText = "النص العربي الكامل لهذا العمل قيد التحقيق والإضافة، ويمكن مراجعته في كتاب مفاتيح الجنان إلى حين اكتماله.";
  } else if (isBoilerplateGuidePerformance(perfText)) {
    perfText = PENDING_GUIDE_PERFORMANCE_NOTICE;
  }
  const wakingText = typeof g.waking === "string" ? g.waking.trim() : "";
  if (isPrayer || (wakingText && !isDefaultGuideWaking(wakingText))) {
    steps.push({ title: "النهوض والاستعداد", text: wakingText || "الاستعداد والتهيؤ بسكينة وطمأنينة." });
  }
  steps.push(
    { title: "النية واستقبال القبلة", text: buildNiyyahText(merged) },
    { title: "كيفية الأداء", text: perfText }
  );
  const closingText = typeof g.closing === "string" ? g.closing.trim() : "";
  if (isPrayer || (closingText && !isDefaultGuideClosing(closingText))) {
    steps.push({ title: "التعقيب والختام", text: closingText || "الصلاة على محمد وآل محمد والدعاء بالقبول." });
  }
  if (merged.after_ziyarah) {
    steps.push({ title: "دعاء ما بعد الزيارة والوداع", text: merged.after_ziyarah });
  }
  return steps;
}

const PRAYER_STATION_IDS = new Set([
  "nafila_fajr", "shuruq", "nafila_dhuhr", "nafila_asr",
  "nafila_maghrib", "ghufayla", "watira", "layl"
]);

function shouldIncludeWuduForItem(it) {
  if (!it) return false;
  if (typeof it.requires_wudu === "boolean") return it.requires_wudu;
  const t = typeof it.type === "string" ? it.type.trim() : "";
  return t === "صلوات ركعتية";
}

function shouldIncludeWuduForStation(st) {
  if (!st) return false;
  if (st.rawItem) return shouldIncludeWuduForItem(st.rawItem);
  return st.category === "prayer" || PRAYER_STATION_IDS.has(st.id);
}

function getAccordionItems(steps, opts = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const includeWudu = opts.includeWudu !== false;
  const mapped = steps.map((st, idx) => ({
    title: st.title,
    icon: idx === 0 ? "accessibility_new" : (idx === steps.length - 1 ? "task_alt" : "menu_book"),
    body: `<p>${st.text}</p>`
  }));
  if (!includeWudu) return mapped;
  const wuduItem = {
    title: "الوضوء الكامل خطوة بخطوة",
    icon: "water_drop",
    body: `<ol>${WUDU_STEPS.map(s => `<li>${s}</li>`).join("")}</ol>`
  };
  const wakingIdx = steps.findIndex(st => typeof st?.title === "string" && st.title.includes("النهوض والاستعداد"));
  let insertIdx;
  if (wakingIdx !== -1) {
    insertIdx = wakingIdx + 1;
  } else {
    const niyyahIdx = steps.findIndex(st => typeof st?.title === "string" && st.title.includes("النية"));
    insertIdx = niyyahIdx !== -1 ? niyyahIdx : Math.min(1, mapped.length);
  }
  mapped.splice(insertIdx, 0, wuduItem);
  return mapped;
}

function getItemAccordionCount(it) {
  if (isStructuralNote(it)) return 0;
  return getAccordionItems(getItemSteps(it), { includeWudu: shouldIncludeWuduForItem(it) }).length;
}

/* Contextual Tasbih Presets & Counter Engine */
// @stitch-chunk-end

// @stitch-chunk:13
function buildAccordionHtml(steps, progress = { done: false, steps: [] }, opts = {}) {
  const all = getAccordionItems(steps, opts);
  if (!all.length) return "";
  const doneSet = new Set(progress.steps || []);
  const launchHtml = opts.stationId ? buildTasbihLaunchButtonsHtml(opts.stationId) : "";
  const isPreview = Boolean(opts.previewMode);
  const openFirst = opts.defaultOpenFirst !== undefined ? Boolean(opts.defaultOpenFirst) : !opts.collapseByDefault;
  return `<div class="acc-list">` + all.map((a, i) => {
    const checked = !isPreview && (progress.done || doneSet.has(i));
    const isLastWithTasbih = Boolean(launchHtml && i === all.length - 1);
    const expanded = (openFirst && i === 0) || isLastWithTasbih;
    const disabledAttrs = isPreview ? ` disabled aria-disabled="true"` : "";
    return `
    <div class="acc-item${expanded ? " open" : ""}${checked ? " step-done" : ""}" data-step-index="${i}">
      <div class="acc-head">
        <button type="button" class="acc-check sl" role="checkbox" aria-checked="${checked}" aria-label="تحديد الخطوة ${i + 1}: ${a.title}" data-step-index="${i}"${disabledAttrs}>
          <span class="step-box">${checked ? ic("check", "s16") : ""}</span>
        </button>
        <button type="button" class="acc-toggle sl" id="accToggle-${i}" aria-expanded="${expanded}" aria-controls="accPanel-${i}">
          <span class="acc-head-l">${ic(a.icon, "s18")}<span class="acc-step-title">${i + 1}. ${a.title}</span></span>
          ${ic("expand_more", "s18 acc-chevron")}
        </button>
      </div>
      <div class="acc-panel" id="accPanel-${i}" role="region" aria-labelledby="accToggle-${i}">${a.body}${isLastWithTasbih ? launchHtml : ""}</div>
    </div>
  `;
  }).join("") + `</div>`;
}

function buildModalProgressBarHtml(progress, totalSteps) {
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  return `
    <div class="dlg-prog-bar">
      <div class="dlg-prog-meta">
        <span>تقدم الخطوات:</span>
        <strong id="dlgProgText" class="dlg-prog-text">${checkedCount}/${totalSteps}</strong>
      </div>
      <button type="button" class="btn dlg-complete-btn sl" id="dlgCompleteAllBtn" aria-pressed="${progress.done}">
        ${ic(progress.done ? "check_circle-fill" : "check_circle", "s16")}
        <span id="dlgCompleteAllLabel" class="dlg-complete-label">${progress.done ? "تم الإكمال" : "إكمال العمل"}</span>
      </button>
    </div>
  `;
}

function syncModalProgressUI(progress, totalSteps, container = $("#dlgBody")) {
  if (!container) return;
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  const doneSet = new Set(progress.steps || []);
  const progText = $(".dlg-prog-text", container) || $("#dlgProgText");
  if (progText) progText.textContent = `${checkedCount}/${totalSteps}`;

  const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
  if (completeBtn) {
    completeBtn.setAttribute("aria-pressed", String(progress.done));
    setSvgIcon($(".ms", completeBtn), progress.done ? "check_circle-fill" : "check_circle");
    const lbl = $(".dlg-complete-label", completeBtn) || $("#dlgCompleteAllLabel");
    if (lbl) lbl.textContent = progress.done ? "تم الإكمال" : "إكمال العمل";
  }

  const readerCompleteBtn = $("#readerCompleteBtn");
  if (readerCompleteBtn && container && container.id === "readerGuideBody") {
    const done = Boolean(progress && progress.done);
    readerCompleteBtn.setAttribute("aria-pressed", String(done));
    readerCompleteBtn.classList.toggle("is-done", done);
    setSvgIcon($(".ms", readerCompleteBtn), done ? "check_circle-fill" : "check_circle");
    const rLbl = $(".reader-complete-label", readerCompleteBtn);
    if (rLbl) rLbl.textContent = done ? "تم الإكمال" : "إكمال العمل";
  }

  $$(".acc-item[data-step-index]", container).forEach(item => {
    const idx = parseInt(item.dataset.stepIndex, 10);
    const checked = progress.done || doneSet.has(idx);
    item.classList.toggle("step-done", checked);
    const chk = $(".acc-check", item);
    if (chk) {
      chk.setAttribute("aria-checked", String(checked));
      const box = $(".step-box", chk);
      if (box) box.innerHTML = checked ? ic("check", "s16") : "";
    }
  });
}

function syncProgressViews(dateKey) {
  const todayKey = getHijriDateKey(state.hijri);
  if (dateKey === todayKey) {
    refreshWorshipProgressUI();
    if (state.renderedTabs.library) renderLibraryTab();
    else state.dirtyTabs.library = true;
  }
  if (state.renderedTabs.tracker) renderTrackerTab();
  else state.dirtyTabs.tracker = true;
  if (state.renderedTabs.calendar) {
    renderCalendar();
    if (state.selectedDay && dateKey === getHijriDateKey(state.selectedDay)) {
      renderDayOccasions();
    }
  } else {
    state.dirtyTabs.calendar = true;
  }
}

function bindModalChecklistHandlers(container = $("#dlgBody"), ctx = state.activeModal) {
  if (!ctx || !container) return;
  const isPreview = Boolean(ctx.previewMode);

  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });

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
        const msg = res.done ? `تم إتمام «${ctx.title}»` : `تم إلغاء إتمام «${ctx.title}»`;
        toast(msg);
        announceStatus(msg);
      };
    }
  }

  $$(".tasbih-launch-btn", container).forEach(btn => {
    btn.onclick = () => {
      openTasbihInTracker(btn.dataset.tasbihPreset);
    };
  });
}

/* Interactive Qibla Compass Helpers, Dialog & Orientation Lifecycle */
// @stitch-chunk-end

// @stitch-chunk:17
const FOCUSABLE_SEL = 'button:not([disabled]):not([hidden]), a[href], area[href], input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]):not([hidden]), summary:not([hidden]), [tabindex]:not([tabindex="-1"]):not([hidden])';

let modalTriggerEl = null;

function syncTasbihFabVisibility() {
  const fab = $("#tasbihFab");
  if (!fab) return;
  fab.hidden = false;
}

function setBackgroundInert(isInert) {
  const header = $("header");
  const main = $("main");
  const bottomNav = $("#bottomNav");
  const fab = $("#tasbihFab");
  if (header) header.inert = isInert;
  if (main) main.inert = isInert;
  if (bottomNav) bottomNav.inert = isInert;
  if (fab && (!bottomNav || !bottomNav.contains(fab))) fab.inert = isInert;
  if (typeof document !== "undefined" && document.body) {
    document.body.style.overflow = isInert ? "hidden" : "";
  }
  syncTasbihFabVisibility();
}

// @stitch-chunk-end

// @stitch-chunk:21
function getDialogFocusables(dlg) {
  if (!dlg) return [];
  return $$(FOCUSABLE_SEL, dlg).filter(el => {
    if (el.getClientRects().length === 0 || el.closest("[hidden]")) return false;
    const parentDetails = el.closest("details");
    if (parentDetails && !parentDetails.open) {
      return el.tagName === "SUMMARY" && el.parentElement === parentDetails;
    }
    return true;
  });
}

function isAnyOverlayOpen() {
  const rv = $("#readerView");
  const mr = $("#modalRoot");
  const cr = $("#catModalRoot");
  const tr = $("#tasbihModalRoot");
  return Boolean(
    (rv && !rv.hidden) ||
    (mr && !mr.hidden) ||
    (cr && !cr.hidden) ||
    (tr && !tr.hidden)
  );
}

function showModal(triggerEl, options = {}) {
  closeHeaderPopovers();
  if (!options.preserveToast) dismissToast();
  const root = $("#modalRoot");
  if (root) {
    root.classList.toggle("modal-root--sheet", Boolean(options.sheet));
  }
  if (root.hidden) {
    modalTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }
  const rv = $("#readerView");
  if (rv && !rv.hidden) rv.inert = true;
  setBackgroundInert(true);
  root.hidden = false;
  const focusTarget = $("#dlgCloseBtn") || getDialogFocusables($("#modalDialog"))[0] || $("#modalDialog");
  if (focusTarget) focusTarget.focus();
}


/* On-Demand Detail Loading (Cloudflare Worker API + Static Chunk Fallback) */

function cancelModalRequest() {
  sharedRefs.modalRequestToken += 1;
  if (sharedRefs.modalAbortController) {
    sharedRefs.modalAbortController.abort();
    sharedRefs.modalAbortController = null;
  }
  stopQiblaCompass();
  return sharedRefs.modalRequestToken;
}

function resetSharedModalState(activeDialogFlag = null) {
  cancelModalRequest();
  if (typeof cancelPendingNominatimSearch === "function") cancelPendingNominatimSearch();
  if (typeof resetCalcHubGuard === "function") resetCalcHubGuard();
  state.activeModal = null;
  if (activeDialogFlag !== "calcDialogOpen" && typeof clearActiveCalcDraftReader === "function") {
    clearActiveCalcDraftReader();
  }
  if (activeDialogFlag !== "locationDialogOpen" && activeDialogFlag !== "calcDialogOpen" && typeof clearCalcSettingsDraft === "function") {
    clearCalcSettingsDraft();
  }
  state.locationDialogOpen = activeDialogFlag === "locationDialogOpen";
  state.calcDialogOpen = activeDialogFlag === "calcDialogOpen";
  state.qiblaDialogOpen = activeDialogFlag === "qiblaDialogOpen";
  state.hijriDialogOpen = activeDialogFlag === "hijriDialogOpen";
  state.backupDialogOpen = activeDialogFlag === "backupDialogOpen";
  if (typeof closeDlgSourcePopover === "function") closeDlgSourcePopover(false);
  const dlgSourceBtn = typeof $ === "function" ? $("#dlgSourceBtn") : null;
  if (dlgSourceBtn) dlgSourceBtn.hidden = true;
  const modalRoot = typeof $ === "function" ? $("#modalRoot") : null;
  if (modalRoot) {
    modalRoot.classList.remove("modal-root--sheet", "modal-root--timetable");
  }
}

function getRequiredDetailBuckets(items = state.data) {
  if (!Array.isArray(items) || !items.length) return [];
  const buckets = new Set();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const id = Number(it.id);
    if (Number.isFinite(id) && id >= 0) {
      buckets.add(Math.floor(id / 50));
    }
  }
  return Array.from(buckets).sort((a, b) => a - b);
}

function getDetailChunkManifestKey(bucket) {
  return `details/chunk_${bucket}.json`;
}

function loadDetailChunk(bucket, options = {}) {
  const chunkFile = getDetailChunkManifestKey(bucket);
  const stale = typeof isManifestFileStale === "function" && isManifestFileStale(chunkFile);
  const forceRefresh = Boolean((options && options.forceRefresh) || stale);
  if (!forceRefresh && detailChunkCache.has(bucket)) {
    return Promise.resolve(detailChunkCache.get(bucket));
  }
  const existing = detailChunkInflight.get(bucket);
  if (existing && (!forceRefresh || existing.forceRefresh)) {
    return existing.promise;
  }
  const fetchOpts = forceRefresh ? { cache: "reload" } : undefined;
  const req = (fetchOpts
    ? fetch(`./data/details/chunk_${bucket}.json`, fetchOpts)
    : fetch(`./data/details/chunk_${bucket}.json`))
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(async chunk => {
      detailChunkCache.set(bucket, chunk);
      if (typeof writeChunkToIdb === "function") {
        const written = await writeChunkToIdb(chunk).catch(() => false);
        if (written && typeof recordManifestFileHash === "function") {
          recordManifestFileHash(chunkFile);
        }
      }
      if (detailChunkInflight.get(bucket)?.promise === req) {
        detailChunkInflight.delete(bucket);
      }
      return chunk;
    })
    .catch(err => {
      if (detailChunkInflight.get(bucket)?.promise === req) {
        detailChunkInflight.delete(bucket);
      }
      throw err;
    });
  detailChunkInflight.set(bucket, { promise: req, forceRefresh });
  return req;
}

async function getCachedDetailBuckets(buckets = getRequiredDetailBuckets()) {
  const cached = new Set();
  if (!Array.isArray(buckets) || !buckets.length) return cached;

  const bucketItems = new Map();
  if (Array.isArray(state.data)) {
    for (const it of state.data) {
      if (!it || typeof it !== "object") continue;
      const id = Number(it.id);
      if (!Number.isFinite(id) || id < 0) continue;
      const b = Math.floor(id / 50);
      if (!bucketItems.has(b)) bucketItems.set(b, []);
      bucketItems.get(b).push(String(id));
    }
  }

  let idbKeySet = null;
  let idbBucketCounts = null;
  if (typeof readCachedDetailKeysFromIdb === "function") {
    try {
      const keys = await readCachedDetailKeysFromIdb();
      if (Array.isArray(keys) && keys.length) {
        idbKeySet = new Set(keys.map(String));
        if (bucketItems.size === 0) {
          idbBucketCounts = new Map();
          for (const k of idbKeySet) {
            const num = Number(k);
            if (!Number.isFinite(num) || num < 0) continue;
            const b = Math.floor(num / 50);
            idbBucketCounts.set(b, (idbBucketCounts.get(b) || 0) + 1);
          }
        }
      }
    } catch {}
  }

  const hasCachesApi = typeof caches !== "undefined" && caches && typeof caches.match === "function";

  await Promise.all(buckets.map(async bucket => {
    if (typeof isManifestFileStale === "function" && isManifestFileStale(getDetailChunkManifestKey(bucket))) {
      return;
    }
    if (detailChunkCache.has(bucket)) {
      cached.add(bucket);
      return;
    }
    if (idbKeySet) {
      const expectedIds = bucketItems.get(bucket);
      if (expectedIds && expectedIds.length > 0 && expectedIds.every(id => idbKeySet.has(id))) {
        cached.add(bucket);
        return;
      }
      if (idbBucketCounts && (idbBucketCounts.get(bucket) || 0) > 0) {
        cached.add(bucket);
        return;
      }
    }
    if (hasCachesApi) {
      try {
        const rel = `./data/details/chunk_${bucket}.json`;
        const match = await caches.match(rel);
        if (match && match.ok) {
          cached.add(bucket);
        }
      } catch {}
    }
  }));

  return cached;
}

async function downloadOfflineLibraryPack({ onProgress, signal } = {}) {
  const buckets = getRequiredDetailBuckets();
  const total = buckets.length;
  const cachedSet = await getCachedDetailBuckets(buckets);

  if (state.offlinePack) {
    state.offlinePack.totalBuckets = total;
    state.offlinePack.cachedBuckets = new Set(cachedSet);
    state.offlinePack.probed = true;
  }

  if (!total) {
    if (typeof onProgress === "function") {
      onProgress({ completed: 0, total: 0, downloaded: 0, failed: 0, bucket: null });
    }
    return { total: 0, completed: 0, downloaded: 0, failed: [], aborted: false, complete: true };
  }

  const missing = buckets.filter(b => !cachedSet.has(b));
  let downloaded = 0;
  const failed = [];
  let aborted = false;

  if (typeof onProgress === "function") {
    onProgress({ completed: cachedSet.size, total, downloaded, failed: 0, bucket: null });
  }

  if (!missing.length) {
    if (typeof ensureCitationsLoaded === "function") {
      await ensureCitationsLoaded().catch(() => null);
    }
    return { total, completed: cachedSet.size, downloaded: 0, failed: [], aborted: false, complete: true };
  }

  const CONCURRENCY = 3;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < missing.length) {
      if (signal && signal.aborted) {
        aborted = true;
        return;
      }
      const bucket = missing[nextIdx++];
      try {
        await loadDetailChunk(bucket);
        cachedSet.add(bucket);
        downloaded++;
        if (state.offlinePack) {
          state.offlinePack.cachedBuckets.add(bucket);
        }
      } catch {
        failed.push(bucket);
      }
      if (typeof onProgress === "function") {
        onProgress({ completed: cachedSet.size, total, downloaded, failed: failed.length, bucket });
      }
    }
  }

  const citationsPromise = typeof ensureCitationsLoaded === "function"
    ? ensureCitationsLoaded().catch(() => null)
    : Promise.resolve(null);
  const workerCount = Math.min(CONCURRENCY, missing.length);
  await Promise.all([
    ...Array.from({ length: workerCount }, () => worker()),
    citationsPromise
  ]);

  const complete = !aborted && failed.length === 0 && cachedSet.size === total;
  return { total, completed: cachedSet.size, downloaded, failed, aborted, complete };
}

function refreshActiveReaderWithDetail(itemId, detail) {
  if (!detail || !state.activeReader || !state.activeReader.item) return;
  const numId = Number(itemId);
  if (Number(state.activeReader.item.id) !== numId) return;
  const rv = typeof $ === "function" ? $("#readerView") : null;
  if (!rv || rv.hidden) return;
  const baseItem = (state.dataById && state.dataById.get(numId)) || state.activeReader.item;
  const dateKey = state.activeReader.dateKey || getHijriDateKey(state.hijri);
  if (typeof loadReaderModule === "function") {
    loadReaderModule()
      .then(mod => {
        if (!mod || typeof mod.renderReaderItemContent !== "function") return;
        if (!state.activeReader || !state.activeReader.item || Number(state.activeReader.item.id) !== numId) return;
        const currentRv = typeof $ === "function" ? $("#readerView") : null;
        if (!currentRv || currentRv.hidden) return;
        mod.renderReaderItemContent(baseItem, detail, dateKey);
      })
      .catch(() => {});
  }
}

async function fetchItemDetailFromNetwork(itemId, signal, options = {}) {
  if (signal && signal.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
  const bucket = Math.floor(itemId / 50);
  const chunk = await loadDetailChunk(bucket, options);
  const detail = chunk && chunk[String(itemId)];
  if (!detail) throw new Error("Detail not found");
  return detail;
}

async function fetchItemDetail(itemId, signal) {
  if (signal && signal.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
  const bucket = Math.floor(itemId / 50);
  const chunkStale = typeof isManifestFileStale === "function" && isManifestFileStale(getDetailChunkManifestKey(bucket));
  const netOpts = chunkStale ? { forceRefresh: true } : undefined;
  const cached = await readDetailFromIdb(itemId);
  if (cached) {
    if (chunkStale) {
      fetchItemDetailFromNetwork(itemId, undefined, { forceRefresh: true })
        .then(fresh => {
          if (!fresh) return;
          itemDetailCache.set(itemId, fresh);
          if (JSON.stringify(fresh) !== JSON.stringify(cached)) {
            refreshActiveReaderWithDetail(itemId, fresh);
          }
        })
        .catch(() => {});
    }
    return cached;
  }
  const detail = await fetchItemDetailFromNetwork(itemId, signal, netOpts);
  return detail;
}

function hasPageVerifiedCitation(citations) {
  if (!Array.isArray(citations) || citations.length === 0) return false;
  return citations.some(c => (
    c
    && typeof c === "object"
    && c.narrator_specificity === "specific"
    && Number.isInteger(c.page)
    && c.page >= 1
  ));
}

function getVerificationTier(status, citations, isStructuralIntro = false) {
  if (isStructuralIntro) return "structural_note";
  if (status === "verified") {
    return hasPageVerifiedCitation(citations) ? "page_verified" : "source_linked";
  }
  if (status === "mafatih_only") return "mafatih_only";
  return "pending_review";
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
  const allCompilerOnly = citations.every(c => (
    c && typeof c === "object" && c.narrator_specificity === "compiler"
  ));
  if (allCompilerOnly) return "";
  const hasMissingVolumePage = citations.some(c => (
    !c
    || typeof c !== "object"
    || !formatCitationVolumePage(c)
    || !(Number.isInteger(c.page) && c.page >= 1)
  ));
  const hasGenericNarrator = citations.some(c => (
    c
    && typeof c === "object"
    && c.narrator_specificity === "generic_umbrella"
  ));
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

function renderVerificationBadgeHtml(statusOrResolved, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const variant = opts.variant === "full" ? "full" : "compact";
  const showPending = Boolean(opts.showPending);
  const itemIdAttr = opts.itemId !== undefined && opts.itemId !== null
    ? ` data-verify-item-id="${escapeHtml(String(opts.itemId))}"`
    : "";

  let tier = "pending_review";
  if (statusOrResolved && typeof statusOrResolved === "object") {
    if (typeof statusOrResolved.verification_tier === "string" && statusOrResolved.verification_tier) {
      tier = statusOrResolved.verification_tier;
    } else {
      tier = getVerificationTier(
        statusOrResolved.verification_status,
        statusOrResolved.citations,
        Boolean(statusOrResolved.is_structural_note)
      );
    }
  } else if (typeof statusOrResolved === "string") {
    if (statusOrResolved === "page_verified" || statusOrResolved === "source_linked" || statusOrResolved === "mafatih_only" || statusOrResolved === "structural_note" || statusOrResolved === "pending_review") {
      tier = statusOrResolved;
    } else if (statusOrResolved === "verified") {
      tier = "source_linked";
    }
  }

  if (tier === "page_verified") {
    return `<span class="verify-badge is-verified" data-verify-tier="page_verified"${itemIdAttr} title="موثّق من المصادر الأولية برقم الصفحة والراوي المحدّد">${ic("task_alt", "s14")}موثّق بالصفحة</span>`;
  }
  if (tier === "source_linked") {
    const label = variant === "full" ? "مرتبط بمصدر أولي" : "مرتبط بمصدر";
    return `<span class="verify-badge is-source-linked" data-verify-tier="source_linked"${itemIdAttr} title="مرتبط بمصدر أولي — توثيق رقم الصفحة أو الراوي المحدّد قيد الاستكمال">${ic("menu_book", "s14")}${label}</span>`;
  }
  if (tier === "mafatih_only") {
    const label = variant === "full" ? "من متن مفاتيح الجنان" : "متن المفاتيح";
    return `<span class="verify-badge is-mafatih" data-verify-tier="mafatih_only"${itemIdAttr} title="من متن مفاتيح الجنان">${label}</span>`;
  }
  if (tier === "structural_note") {
    return `<span class="verify-badge is-structural" data-verify-tier="structural_note"${itemIdAttr} title="مقدمة تحريرية من متن مفاتيح الجنان">مقدمة تحريرية</span>`;
  }
  if (showPending) {
    return `<span class="verify-badge is-pending" data-verify-tier="pending_review"${itemIdAttr} title="قيد المراجعة والتوثيق">قيد المراجعة والتوثيق</span>`;
  }
  return "";
}

function indexSourcesCatalog(catalog) {
  const map = new Map();
  if (Array.isArray(catalog)) {
    for (const src of catalog) {
      if (src && typeof src === "object" && typeof src.source_id === "string" && src.source_id.trim()) {
        map.set(src.source_id.trim(), src);
      }
    }
  } else if (catalog && typeof catalog === "object") {
    for (const [key, src] of Object.entries(catalog)) {
      if (src && typeof src === "object") {
        const sid = typeof src.source_id === "string" && src.source_id.trim() ? src.source_id.trim() : key;
        if (sid) map.set(sid, { source_id: sid, ...src });
      }
    }
  }
  return map;
}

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

function resolveItemCitations(itemOrId, options = {}) {
  const item = itemOrId && typeof itemOrId === "object" ? itemOrId : null;
  const id = item ? item.id : itemOrId;
  const hasState = typeof state !== "undefined" && state;
  const citationsMap = options.citationsById !== undefined
    ? options.citationsById
    : (hasState ? state.citationsById : null);
  const rawSources = options.sourcesById !== undefined
    ? options.sourcesById
    : (hasState ? state.sourcesById : null);
  const sourcesMap = rawSources && typeof rawSources.get === "function"
    ? rawSources
    : (rawSources && typeof rawSources === "object" ? indexSourcesCatalog(rawSources) : null);

  const entry = citationsMap && typeof citationsMap === "object" && id !== undefined && id !== null
    ? citationsMap[String(id)]
    : null;

  const catalogItem = !item && hasState && state.dataById instanceof Map && Number.isInteger(Number(id))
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
      resolved.push({
        source_id: src.source_id,
        book_title: src.book_title || "",
        primary_book: src.book_title || "",
        author: src.author || "",
        edition: src.edition || "",
        narrator: ref.narrator || "",
        narrator_specificity: ref.narrator_specificity || "",
        section: typeof ref.section === "string" ? ref.section : "",
        volume: Number.isInteger(ref.volume) ? ref.volume : null,
        page: Number.isInteger(ref.page) ? ref.page : null,
        volume_page: ref.volume_page || "",
        note: ref.note || ""
      });
    }
    return {
      verification_status: status,
      verification_tier: getVerificationTier(status, resolved, isStructuralIntro),
      citations: resolved,
      fromCatalog: true
    };
  }

  const fallbackCitations = resolvedItem && Array.isArray(resolvedItem.citations)
    ? resolvedItem.citations.map(c => ({
      source_id: c.source_id || "",
      book_title: c.book_title || c.primary_book || "",
      primary_book: c.primary_book || c.book_title || "",
      author: c.author || "",
      edition: c.edition || "",
      narrator: c.narrator || "",
      narrator_specificity: c.narrator_specificity || "",
      section: typeof c.section === "string" ? c.section : "",
      volume: Number.isInteger(c.volume) ? c.volume : null,
      page: Number.isInteger(c.page) ? c.page : null,
      volume_page: c.volume_page || "",
      note: c.note || ""
    }))
    : [];

  return {
    verification_status: status,
    verification_tier: getVerificationTier(status, fallbackCitations, isStructuralIntro),
    citations: fallbackCitations,
    fromCatalog: false
  };
}

function renderProvenanceHtml(item, options = {}) {
  const resolved = resolveItemCitations(item, options);
  const status = resolved.verification_status || "pending_review";
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const isStructuralIntro = item && item.entry_kind === "structural_note";
  const primarySourceNote = typeof item.primary_source_note === "string" ? item.primary_source_note.trim() : "";
  const pathParts = [];
  for (const seg of [item.book, item.part, item.main]) {
    const clean = typeof seg === "string" ? seg.trim() : "";
    if (clean && !pathParts.includes(clean)) {
      pathParts.push(clean);
    }
  }

  const tier = resolved.verification_tier || getVerificationTier(status, citations, isStructuralIntro);
  const badgeHtml = renderVerificationBadgeHtml(resolved, { variant: "full", showPending: true });
  const pendingNoticeText = citations.length > 0 ? getCitationPendingNoticeText(citations, tier) : "";
  const pendingNoticeHtml = pendingNoticeText
    ? `<p class="prov-pending-notice" role="note">${ic("info", "s14")}<span>${escapeHtml(pendingNoticeText)}</span></p>`
    : "";

  const tierContextNoticeHtml = tier === "structural_note"
    ? `<p class="prov-notice">مقدمة تحريرية من متن كتاب مفاتيح الجنان للشيخ عباس القمي لبيان ترتيب الأبواب والفصول.</p>`
    : (tier === "mafatih_only"
      ? `<p class="prov-notice">هذا النص من متن كتاب مفاتيح الجنان للشيخ عباس القمي دون تخريج حديثي منفصل.</p>`
      : "");

  const primaryNoteHtml = primarySourceNote
    ? `<p class="prov-source-note"><span class="prov-source-note-label">ملاحظة المصدر الأولي:</span>${escapeHtml(primarySourceNote)}</p>`
    : "";

  let bodyHtml = "";
  if (citations.length > 0) {
    bodyHtml = `<ul class="prov-list">${citations.map(c => {
      const sectionText = typeof c.section === "string" ? c.section.trim() : "";
      const vpNum = formatCitationVolumePage(c);
      const hasStructuredLoc = Boolean(sectionText || vpNum);
      const vpLabel = Number.isInteger(c.volume) ? "الجزء والصفحة:" : "الصفحة:";
      return `
      <li class="prov-item">
        <div class="prov-book">${escapeHtml(c.book_title || c.primary_book || "")}</div>
        <dl class="prov-meta">
          <div class="prov-row"><dt>المؤلف:</dt><dd>${escapeHtml(c.author || "")}</dd></div>
          ${c.edition ? `<div class="prov-row"><dt>الطبعة:</dt><dd>${escapeHtml(c.edition)}</dd></div>` : ""}
          ${c.narrator ? `<div class="prov-row"><dt>الراوي:</dt><dd>${escapeHtml(c.narrator)}</dd></div>` : ""}
          ${sectionText ? `<div class="prov-row"><dt>الباب / الفصل:</dt><dd>${escapeHtml(sectionText)}</dd></div>` : ""}
          ${vpNum ? `<div class="prov-row"><dt>${vpLabel}</dt><dd>${escapeHtml(vpNum)}</dd></div>` : ""}
          ${!hasStructuredLoc && c.volume_page ? `<div class="prov-row"><dt>الموضع:</dt><dd>${escapeHtml(c.volume_page)}</dd></div>` : ""}
        </dl>
        ${c.note ? `<p class="prov-note">${escapeHtml(c.note)}</p>` : ""}
      </li>
    `;
    }).join("")}</ul>${tierContextNoticeHtml}${pendingNoticeHtml}${primaryNoteHtml}`;
  } else if (isStructuralIntro) {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">مقدمة تحريرية من متن كتاب مفاتيح الجنان للشيخ عباس القمي لبيان ترتيب الأبواب والفصول.</p>`;
  } else if (status === "mafatih_only") {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">هذا النص من متن كتاب مفاتيح الجنان للشيخ عباس القمي دون تخريج حديثي منفصل.</p>`;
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
  const resolved = typeof resolveItemCitations === "function"
    ? resolveItemCitations(item, options)
    : { verification_status: "pending_review", citations: [] };
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  if (citations.length > 0) return true;
  if (typeof item.source === "string" && item.source.trim()) return true;
  if (typeof item.reference === "string" && item.reference.trim()) return true;
  if (typeof item.primary_source_note === "string" && item.primary_source_note.trim()) return true;
  for (const seg of [item.book, item.part, item.main]) {
    if (typeof seg === "string" && seg.trim()) return true;
  }
  return false;
}

function syncDlgSourceButton(entry, options = {}) {
  const btn = $("#dlgSourceBtn");
  const hasSource = hasActSourceMetadata(entry, options);
  if (btn) btn.hidden = !hasSource;
  if (!hasSource) closeDlgSourcePopover(false);
  return hasSource;
}

function syncReaderSourceButton(entry, options = {}) {
  const btn = $("#readerSourceBtn");
  const hasSource = hasActSourceMetadata(entry, options);
  if (btn) btn.hidden = !hasSource;
  if (!hasSource) closeReaderSourcePopover(false);
  return hasSource;
}

function renderActSourcePopoverHtml(entry, options = {}) {
  const item = entry && typeof entry === "object" ? entry : null;
  const resolved = item && typeof resolveItemCitations === "function"
    ? resolveItemCitations(item, options)
    : { verification_status: "pending_review", citations: [] };
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const directSource = item && typeof item.source === "string" ? item.source.trim() : "";
  const directRef = item && typeof item.reference === "string" ? item.reference.trim() : "";
  const primaryNote = item && typeof item.primary_source_note === "string" ? item.primary_source_note.trim() : "";

  const pathParts = [];
  if (item) {
    for (const seg of [item.book, item.part, item.main]) {
      const clean = typeof seg === "string" ? seg.trim() : "";
      if (clean && !pathParts.includes(clean)) pathParts.push(clean);
    }
  }

  const parts = [];
  if (citations.length > 0) {
    parts.push(`<ul class="source-pop-list">${citations.map(c => {
      const sectionText = typeof c.section === "string" ? c.section.trim() : "";
      const vpNum = formatCitationVolumePage(c);
      const hasStructuredLoc = Boolean(sectionText || vpNum);
      const details = [
        c.author ? `المؤلف: ${escapeHtml(c.author)}` : "",
        c.edition ? `الطبعة: ${escapeHtml(c.edition)}` : "",
        c.narrator ? `الراوي: ${escapeHtml(c.narrator)}` : "",
        sectionText ? `الباب: ${escapeHtml(sectionText)}` : "",
        vpNum ? `الموضع: ${escapeHtml(vpNum)}` : "",
        !hasStructuredLoc && c.volume_page ? `الموضع: ${escapeHtml(c.volume_page)}` : ""
      ].filter(Boolean).join(" • ");
      return `<li class="source-pop-item"><div class="source-pop-book">${escapeHtml(c.book_title || c.primary_book || "")}</div>${details ? `<div class="source-pop-meta">${details}</div>` : ""}${c.note ? `<div class="source-pop-note">${escapeHtml(c.note)}</div>` : ""}</li>`;
    }).join("")}</ul>`);
    const popoverTier = resolved.verification_tier || getVerificationTier(
      resolved.verification_status,
      citations,
      Boolean(item && item.entry_kind === "structural_note")
    );
    const pendingNoticeText = getCitationPendingNoticeText(citations, popoverTier);
    if (pendingNoticeText) {
      parts.push(`<p class="source-pop-pending-notice" role="note">${ic("info", "s14")}<span>${escapeHtml(pendingNoticeText)}</span></p>`);
    }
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

  const badgeHtml = renderVerificationBadgeHtml(resolved, { variant: "full", showPending: false });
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

function closeDlgSourcePopover(restoreFocus = false) {
  const pop = $("#dlgSourcePopover");
  const btn = $("#dlgSourceBtn");
  if (pop) pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && !btn.hidden) btn.focus();
  }
}

function toggleDlgSourcePopover() {
  const pop = $("#dlgSourcePopover");
  const btn = $("#dlgSourceBtn");
  if (!pop || !btn || btn.hidden) return;
  const willOpen = pop.hidden;
  if (willOpen) {
    const entry = state.activeModal ? (state.activeModal.item || state.activeModal.station || null) : null;
    pop.innerHTML = renderActSourcePopoverHtml(entry);
    if (!state.citationsLoaded && typeof ensureCitationsLoaded === "function") {
      ensureCitationsLoaded().catch(() => null);
    }
  }
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
}

function closeReaderSourcePopover(restoreFocus = false) {
  const pop = $("#readerSourcePopover");
  const btn = $("#readerSourceBtn");
  if (pop) pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && !btn.hidden) btn.focus();
  }
}

function toggleReaderSourcePopover() {
  const pop = $("#readerSourcePopover");
  const btn = $("#readerSourceBtn");
  if (!pop || !btn || btn.hidden) return;
  const willOpen = pop.hidden;
  closeReaderTypoPopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  if (willOpen) {
    const rv = $("#readerView");
    const hdr = $("#readerHeader");
    if (rv && hdr) {
      const h = Math.ceil(hdr.getBoundingClientRect().height);
      if (h > 0) rv.style.setProperty("--reader-header-h", `${h}px`);
    }
    const entry = state.activeReader ? state.activeReader.item : null;
    pop.innerHTML = renderActSourcePopoverHtml(entry);
    if (!state.citationsLoaded && typeof ensureCitationsLoaded === "function") {
      ensureCitationsLoaded().catch(() => null);
    }
  }
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
}

const RECURRENCE_LABELS_AR = {
  daily: "يومي",
  weekly: "أسبوعي",
  monthly: "شهري",
  annual: "سنوي",
  anytime: "في كل وقت"
};

function renderTimingSummaryHtml(item) {
  const sidecarEw = (typeof state !== "undefined" && state && state.timingWindows && item && item.id != null)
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

function renderOptionalWuduHtml(panelId = "dlgOptWuduPanel") {
  return `
    <div class="wudu-opt-box">
      <button type="button" class="wudu-opt-btn sl" aria-expanded="false" aria-controls="${panelId}">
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
  if (!container || typeof $$ !== "function") return;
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


async function openItemModal(it, { dateObj = state.hijri, triggerEl = null } = {}) {
  return openItemReader(it, { dateObj, triggerEl });
}

function closeModal() {
  const o = arguments[0];
  if (!(o && o.force === true) && state.calcDialogOpen && typeof handleCalcDirtyCloseAttempt === "function" && handleCalcDirtyCloseAttempt(o)) return;
  resetSharedModalState();
  if (typeof clearCalcSettingsDraft === "function") clearCalcSettingsDraft();
  const root = $("#modalRoot");
  if (root.hidden) return;
  root.hidden = true;
  const rv = $("#readerView");
  if (rv) rv.inert = false;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = modalTriggerEl;
  modalTriggerEl = null;
  if (!(o && o.restoreFocus === false) && target && target.isConnected) target.focus();
}
if ($("#dlgCloseBtn")) $("#dlgCloseBtn").onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });
if ($("#dlgSourceBtn")) $("#dlgSourceBtn").onclick = () => toggleDlgSourcePopover();
if ($("#modalScrim")) $("#modalScrim").onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });

/* Full-Screen Reader, Typography Prefs, Collections Store & Reading Progress */
// @stitch-chunk-end

// @stitch-chunk:23

function clampReaderFontSize(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_FONT_DEFAULT;
  return Math.max(READER_FONT_MIN, Math.min(READER_FONT_MAX, Math.round(num)));
}

function normalizeReaderLineHeight(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_LINE_HEIGHT_DEFAULT;
  let best = READER_LINE_HEIGHT_DEFAULT;
  let bestDiff = Infinity;
  for (const lh of READER_LINE_HEIGHTS) {
    const diff = Math.abs(lh - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = lh;
    }
  }
  return best;
}

function normalizeReaderAutoScrollSpeed(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_AUTO_SCROLL_SPEED_DEFAULT;
  let best = READER_AUTO_SCROLL_SPEED_DEFAULT;
  let bestDiff = Infinity;
  for (const spd of READER_AUTO_SCROLL_SPEEDS) {
    const diff = Math.abs(spd - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = spd;
    }
  }
  return best;
}

function getReaderAutoScrollSpeedIndex(val) {
  const normalized = normalizeReaderAutoScrollSpeed(val);
  const idx = READER_AUTO_SCROLL_SPEEDS.indexOf(normalized);
  return idx >= 0 ? idx : READER_AUTO_SCROLL_SPEEDS.indexOf(READER_AUTO_SCROLL_SPEED_DEFAULT);
}

function getReaderAutoScrollSpeedLabel(speed) {
  const spd = normalizeReaderAutoScrollSpeed(speed);
  if (spd <= READER_AUTO_SCROLL_SPEEDS[0]) return "بطيء";
  if (spd <= READER_AUTO_SCROLL_SPEED_DEFAULT) return "متوسط";
  return "سريع";
}

function isWakeLockSupported() {
  return typeof navigator !== "undefined" &&
    Boolean(navigator && navigator.wakeLock && typeof navigator.wakeLock.request === "function");
}

function saveReaderPrefsToStorage() {
  try {
    localStorage.setItem(READER_PREFS_KEY, JSON.stringify({
      fontSize: state.readerFontSize,
      lineHeight: state.readerLineHeight,
      sepia: Boolean(state.readerSepia),
      keepAwake: typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT,
      autoScrollSpeed: normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed)
    }));
    localStorage.setItem(READER_FONT_SIZE_KEY, String(state.readerFontSize));
  } catch {}
}

function syncTypographyControlsUI() {
  const size = state.readerFontSize || READER_FONT_DEFAULT;
  const lh = state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT;
  const sepia = Boolean(state.readerSepia);
  const keepAwake = typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT;
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed);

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

  const speedVal = $("#readerAutoScrollSpeedVal");
  if (speedVal) speedVal.textContent = getReaderAutoScrollSpeedLabel(autoScrollSpeed);
  $$("#readerAutoScrollSpeedGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Number(btn.dataset.speed) === autoScrollSpeed;
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  const wakeSupported = isWakeLockSupported();
  const keepAwakeRow = $("#readerKeepAwakeRow");
  const keepAwakeToggle = $("#readerKeepAwakeToggle");
  if (keepAwakeRow) keepAwakeRow.hidden = !wakeSupported;
  if (keepAwakeToggle) {
    keepAwakeToggle.disabled = !wakeSupported;
    keepAwakeToggle.checked = keepAwake;
  }

  const sDec = $("#settingsFontDecBtn");
  const sInc = $("#settingsFontIncBtn");
  const sRange = $("#settingsFontRange");
  const sVal = $("#settingsFontSizeVal");
  if (sDec) sDec.disabled = size <= READER_FONT_MIN;
  if (sInc) sInc.disabled = size >= READER_FONT_MAX;
  if (sRange) sRange.value = String(size);
  if (sVal) sVal.textContent = `${size}px`;
  $$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
    const isMatch = Number(btn.dataset.fontSize) === size;
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  const sLhVal = $("#settingsLineHeightVal");
  if (sLhVal) sLhVal.textContent = String(lh);
  $$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Math.abs(Number(btn.dataset.lh) - lh) < 0.01;
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  const sSepia = $("#settingsSepiaToggle");
  if (sSepia) sSepia.checked = sepia;
}

function computeAppFontSizePx(readerSize) {
  const delta = clampReaderFontSize(readerSize) - READER_FONT_DEFAULT;
  return Math.max(12, Math.min(16, Math.round((13 + delta * 0.25) * 10) / 10));
}

function computeUiFontScale(readerSize) {
  return Math.round((computeAppFontSizePx(readerSize) / 13) * 10000) / 10000;
}

function applyReaderFontSize(size, persist = false) {
  const clamped = clampReaderFontSize(size);
  state.readerFontSize = clamped;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${clamped}px`);
    document.documentElement.style.setProperty("--app-font-size", `${computeAppFontSizePx(clamped)}px`);
    document.documentElement.style.setProperty("--ui-font-scale", String(computeUiFontScale(clamped)));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return clamped;
}

function applyReaderLineHeight(lh, persist = false) {
  const normalized = normalizeReaderLineHeight(lh);
  state.readerLineHeight = normalized;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-line-height", String(normalized));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return normalized;
}

function applyReaderSepia(enabled, persist = false) {
  state.readerSepia = Boolean(enabled);
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return state.readerSepia;
}

function applyReaderKeepAwake(enabled, persist = false) {
  state.readerKeepAwake = Boolean(enabled);
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (state.readerKeepAwake) {
    const rv = $("#readerView");
    if (rv && !rv.hidden && typeof acquireReaderWakeLock === "function") {
      acquireReaderWakeLock();
    }
  } else if (typeof releaseReaderWakeLock === "function") {
    releaseReaderWakeLock();
  }
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
  return state.readerKeepAwake;
}

function applyReaderAutoScrollSpeed(speed, persist = false) {
  const normalized = normalizeReaderAutoScrollSpeed(speed);
  state.readerAutoScrollSpeed = normalized;
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
  return normalized;
}

function stepReaderAutoScrollSpeed(delta) {
  const curIdx = getReaderAutoScrollSpeedIndex(state.readerAutoScrollSpeed);
  const nextIdx = Math.max(0, Math.min(READER_AUTO_SCROLL_SPEEDS.length - 1, curIdx + delta));
  const next = applyReaderAutoScrollSpeed(READER_AUTO_SCROLL_SPEEDS[nextIdx], true);
  announceStatus(`سرعة التمرير التلقائي ${nextIdx + 1} من ${READER_AUTO_SCROLL_SPEEDS.length}`);
  return next;
}

function applyReaderPrefs(prefs = {}, persist = false) {
  const fontSize = clampReaderFontSize(prefs.fontSize != null ? prefs.fontSize : state.readerFontSize);
  const lineHeight = normalizeReaderLineHeight(prefs.lineHeight != null ? prefs.lineHeight : state.readerLineHeight);
  const sepia = typeof prefs.sepia === "boolean" ? prefs.sepia : Boolean(state.readerSepia);
  const keepAwake = typeof prefs.keepAwake === "boolean"
    ? prefs.keepAwake
    : (typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT);
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(
    prefs.autoScrollSpeed != null ? prefs.autoScrollSpeed : state.readerAutoScrollSpeed
  );
  state.readerFontSize = fontSize;
  state.readerLineHeight = lineHeight;
  state.readerSepia = sepia;
  state.readerKeepAwake = keepAwake;
  state.readerAutoScrollSpeed = autoScrollSpeed;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${fontSize}px`);
    document.documentElement.style.setProperty("--app-font-size", `${computeAppFontSizePx(fontSize)}px`);
    document.documentElement.style.setProperty("--ui-font-scale", String(computeUiFontScale(fontSize)));
    document.documentElement.style.setProperty("--reader-line-height", String(lineHeight));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
  return { fontSize, lineHeight, sepia, keepAwake, autoScrollSpeed };
}

function stepReaderFontSize(delta) {
  const next = applyReaderFontSize((state.readerFontSize || READER_FONT_DEFAULT) + delta, true);
  announceStatus(`حجم الخط ${next}`);
  return next;
}

function normalizeBookmarksList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const v of raw) {
    const num = Number(v);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

function normalizeCollectionsStore(raw, legacyBookmarks = []) {
  const fallbackFav = {
    id: DEFAULT_COLLECTION_ID,
    name: FAVORITES_TAG,
    isDefault: true,
    items: normalizeBookmarksList(legacyBookmarks)
  };
  if (!Array.isArray(raw) || !raw.length) {
    return [fallbackFav];
  }
  const seenIds = new Set();
  const out = [];
  let favCol = null;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
    const id = isDef ? DEFAULT_COLLECTION_ID : (typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `col-${out.length + 1}`);
    if (seenIds.has(id)) continue;
    const name = isDef
      ? FAVORITES_TAG
      : (typeof entry.name === "string" ? entry.name.trim().slice(0, 40) : "");
    if (!name) continue;
    seenIds.add(id);
    const col = {
      id,
      name,
      isDefault: isDef,
      items: normalizeBookmarksList(entry.items)
    };
    if (isDef) favCol = col;
    else out.push(col);
  }
  if (!favCol) {
    favCol = fallbackFav;
  } else if (legacyBookmarks.length) {
    favCol.items = normalizeBookmarksList([...favCol.items, ...legacyBookmarks]);
  }
  return [favCol, ...out];
}

function syncBookmarksFromCollections(persist = true) {
  const fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  state.bookmarks = fav ? [...fav.items] : [];
  if (persist) {
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(state.bookmarks));
    } catch {}
  }
}

function readCollectionsFromStorage() {
  let legacyBookmarks = [];
  let savedCollections = null;
  let hasStored = false;
  try {
    if (typeof localStorage !== "undefined") {
      const rawBm = localStorage.getItem(BOOKMARKS_KEY);
      if (rawBm !== null) {
        hasStored = true;
        if (rawBm) legacyBookmarks = normalizeBookmarksList(JSON.parse(rawBm));
      }
    }
  } catch {
    legacyBookmarks = [];
  }
  try {
    if (typeof localStorage !== "undefined") {
      const rawCols = localStorage.getItem(COLLECTIONS_KEY);
      if (rawCols !== null) {
        hasStored = true;
        if (rawCols) savedCollections = JSON.parse(rawCols);
      }
    }
  } catch {
    savedCollections = null;
  }
  return {
    hasStored,
    collections: normalizeCollectionsStore(savedCollections, legacyBookmarks)
  };
}

function reloadCollectionsFromStorage({ force = false } = {}) {
  const { hasStored, collections } = readCollectionsFromStorage();
  if (hasStored || force || !Array.isArray(state.collections) || !state.collections.length) {
    state.collections = collections;
    syncBookmarksFromCollections(false);
  }
  return state.collections;
}

function saveCollectionsStore() {
  syncBookmarksFromCollections(true);
  try {
    localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(state.collections));
  } catch {}
}

function getItemCollectionIds(itemId) {
  const num = Number(itemId);
  if (!Number.isInteger(num)) return [];
  return (state.collections || []).filter(c => c.items.includes(num)).map(c => c.id);
}

function isItemInAnyCollection(itemId) {
  return getItemCollectionIds(itemId).length > 0;
}

function createCollection(rawName) {
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  reloadCollectionsFromStorage();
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
  reloadCollectionsFromStorage();
  const col = state.collections.find(c => c.id === colId);
  if (!col) return { ok: false, reason: "not_found" };
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "default" };
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  const exists = state.collections.some(c => c.id !== col.id && c.name.trim() === name);
  if (exists) return { ok: false, reason: "duplicate" };
  col.name = name;
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function deleteCollection(colId) {
  reloadCollectionsFromStorage();
  const idx = state.collections.findIndex(c => c.id === colId);
  if (idx === -1) return { ok: false, reason: "not_found" };
  const col = state.collections[idx];
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "default" };
  state.collections.splice(idx, 1);
  if (state.activeLibraryCollectionId === col.id) {
    state.activeLibraryCollectionId = "all";
  }
  saveCollectionsStore();
  markCollectionsViewsDirty();
  if (state.activeReader && state.activeReader.item) {
    syncReaderSaveButton(state.activeReader.item);
  }
  return { ok: true, collection: col };
}

function toggleItemInCollection(colId, itemId) {
  reloadCollectionsFromStorage();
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
  if (state.renderedTabs.calendar) {
    renderDayOccasions();
    if (typeof coreHooks.renderSearchCategories === "function") coreHooks.renderSearchCategories();
    if ($("#globalSearchGrid") && typeof coreHooks.renderGlobalSearchResults === "function") {
      coreHooks.renderGlobalSearchResults({ announce: false });
    }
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
  const arabic = hasArabicText(item) ? item.arabic_text.trim() : "";
  const after = typeof item.after_ziyarah === "string" ? item.after_ziyarah.trim() : "";
  return arabic.length + after.length;
}

function pruneReadingProgressMap(map, maxItems = READING_PROGRESS_MAX_ITEMS) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return {};
  const entries = [];
  for (const [k, v] of Object.entries(map)) {
    if (!isSafeObjectKey(k)) continue;
    const id = Number(k);
    if (!Number.isInteger(id) || id <= 0 || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const ratio = Number(v.ratio);
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) continue;
    const updatedAt = Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    entries.push([String(id), { ratio: Math.round(ratio * 1000) / 1000, updatedAt }]);
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const pruned = Object.create(null);
  for (const [k, v] of entries.slice(0, maxItems)) {
    if (!isSafeObjectKey(k)) continue;
    pruned[k] = v;
  }
  return toPlainObject(pruned);
}

function readReadingProgressFromStorage() {
  try {
    if (typeof localStorage === "undefined") return {};
    const rawProg = localStorage.getItem(READING_PROGRESS_KEY);
    return rawProg ? pruneReadingProgressMap(JSON.parse(rawProg)) : {};
  } catch {
    return {};
  }
}

function readRecentReadsFromStorage() {
  try {
    if (typeof localStorage === "undefined") return [];
    const rawRec = localStorage.getItem(RECENT_READS_KEY);
    const parsedRec = rawRec ? JSON.parse(rawRec) : [];
    return Array.isArray(parsedRec)
      ? parsedRec.filter(r => r && Number.isInteger(Number(r.id)) && Number(r.id) > 0).slice(0, RECENT_READS_MAX_ITEMS)
      : [];
  } catch {
    return [];
  }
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
  state.readingProgress = readReadingProgressFromStorage();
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
  state.dirtyTabs.library = true;
  return true;
}

function getSavedReadingProgress(itemId) {
  const rec = state.readingProgress && state.readingProgress[String(itemId)];
  if (!rec || typeof rec !== "object") return null;
  const ratio = Number(rec.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.03 || ratio >= 0.98) return null;
  return rec;
}

function recordRecentRead(itemId, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return;
  const latest = readRecentReadsFromStorage();
  const filtered = latest.filter(r => r && Number(r.id) !== num);
  filtered.unshift({ id: num, updatedAt: nowMs });
  state.recentReads = filtered.slice(0, RECENT_READS_MAX_ITEMS);
  try {
    localStorage.setItem(RECENT_READS_KEY, JSON.stringify(state.recentReads));
  } catch {}
  state.dirtyTabs.library = true;
}

function loadReaderPrefs() {
  let savedFont = READER_FONT_DEFAULT;
  let savedLh = READER_LINE_HEIGHT_DEFAULT;
  let savedSepia = false;
  let savedKeepAwake = READER_KEEP_AWAKE_DEFAULT;
  let savedAutoScrollSpeed = READER_AUTO_SCROLL_SPEED_DEFAULT;
  try {
    const rawPrefs = localStorage.getItem(READER_PREFS_KEY);
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed && typeof parsed === "object") {
        if (parsed.fontSize != null) savedFont = clampReaderFontSize(parsed.fontSize);
        if (parsed.lineHeight != null) savedLh = normalizeReaderLineHeight(parsed.lineHeight);
        if (typeof parsed.sepia === "boolean") savedSepia = parsed.sepia;
        if (typeof parsed.keepAwake === "boolean") savedKeepAwake = parsed.keepAwake;
        if (parsed.autoScrollSpeed != null) savedAutoScrollSpeed = normalizeReaderAutoScrollSpeed(parsed.autoScrollSpeed);
      }
    } else {
      const rawFont = localStorage.getItem(READER_FONT_SIZE_KEY);
      if (rawFont !== null && rawFont !== "") {
        savedFont = clampReaderFontSize(Number(rawFont));
      }
    }
  } catch {}
  applyReaderPrefs({
    fontSize: savedFont,
    lineHeight: savedLh,
    sepia: savedSepia,
    keepAwake: savedKeepAwake,
    autoScrollSpeed: savedAutoScrollSpeed
  }, false);

  let legacyBookmarks = [];
  try {
    const rawBm = localStorage.getItem(BOOKMARKS_KEY);
    if (rawBm) legacyBookmarks = normalizeBookmarksList(JSON.parse(rawBm));
  } catch {
    legacyBookmarks = [];
  }

  let savedCollections = null;
  try {
    const rawCols = localStorage.getItem(COLLECTIONS_KEY);
    if (rawCols) savedCollections = JSON.parse(rawCols);
  } catch {
    savedCollections = null;
  }
  state.collections = normalizeCollectionsStore(savedCollections, legacyBookmarks);
  syncBookmarksFromCollections();

  try {
    const rawProg = localStorage.getItem(READING_PROGRESS_KEY);
    state.readingProgress = rawProg ? pruneReadingProgressMap(JSON.parse(rawProg)) : {};
  } catch {
    state.readingProgress = {};
  }

  try {
    const rawRec = localStorage.getItem(RECENT_READS_KEY);
    const parsedRec = rawRec ? JSON.parse(rawRec) : [];
    state.recentReads = Array.isArray(parsedRec)
      ? parsedRec.filter(r => r && Number.isInteger(Number(r.id)) && Number(r.id) > 0).slice(0, RECENT_READS_MAX_ITEMS)
      : [];
  } catch {
    state.recentReads = [];
  }
}

// @stitch-chunk-end

// @stitch-chunk:27
if ($("#modalDialog")) {
  $("#modalDialog").addEventListener("click", e => {
    const srcPop = $("#dlgSourcePopover");
    const srcBtn = $("#dlgSourceBtn");
    if (srcPop && !srcPop.hidden && !srcPop.contains(e.target) && (!srcBtn || !srcBtn.contains(e.target))) {
      closeDlgSourcePopover(false);
    }
  });
}

/* Global Keyboard Handler for Dialog Focus Traps & Popover Escape */
function handleDialogKeydown(e, dlg, onClose) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    onClose();
    return;
  }
  if (e.key === "Tab") {
    const focusables = getDialogFocusables(dlg);
    if (!focusables.length) {
      e.preventDefault();
      dlg.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !dlg.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !dlg.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }
}

if (typeof document !== "undefined") document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || "").toLowerCase() === "k") {
    if (!isAnyOverlayOpen()) {
      e.preventDefault();
      openGlobalSearchModal(document.activeElement instanceof HTMLElement ? document.activeElement : null);
      return;
    }
  }
  if ($("#tasbihModalRoot") && !$("#tasbihModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihModalDialog"), closeTasbihModal);
    return;
  }
  if ($("#catModalRoot") && !$("#catModalRoot").hidden) {
    handleDialogKeydown(e, $("#catModalDialog"), () => closeCatModal(true));
    return;
  }
  if ($("#modalRoot") && !$("#modalRoot").hidden) {
    handleDialogKeydown(e, $("#modalDialog"), () => {
      if ($("#dlgSourcePopover") && !$("#dlgSourcePopover").hidden) {
        closeDlgSourcePopover(true);
      } else {
        closeModal({ fromEscape: true });
      }
    });
    return;
  }
  if ($("#readerCollectionSheet") && !$("#readerCollectionSheet").hidden) {
    handleDialogKeydown(e, $("#readerCollectionDialog"), () => closeReaderCollectionSheet(true));
    return;
  }
  if ($("#readerGuideSheet") && !$("#readerGuideSheet").hidden) {
    handleDialogKeydown(e, $("#readerGuideDialog"), () => closeReaderGuideSheet(true));
    return;
  }
  if ($("#readerView") && !$("#readerView").hidden) {
    handleDialogKeydown(e, $("#readerView"), () => {
      if ($("#readerSourcePopover") && !$("#readerSourcePopover").hidden) {
        closeReaderSourcePopover(true);
      } else if ($("#readerTypoPopover") && !$("#readerTypoPopover").hidden) {
        closeReaderTypoPopover(true);
      } else {
        closeReader({ fromPopstate: false });
      }
    });
    return;
  }
  if (e.key === "Escape") {
    const trigger = closeHeaderPopovers();
    if (trigger) {
      e.preventDefault();
      trigger.focus();
    }
  }
});

// @stitch-chunk-end

// @stitch-chunk:29
/* Multi-Page Initialization & Lazy Rendering */
const SETTINGS_RETURN_SECTIONS = Object.freeze({
  times: Object.freeze({ key: "times", href: "index.html", label: "أوقات" }),
  calendar: Object.freeze({ key: "calendar", href: "calendar.html", label: "بحث" }),
  library: Object.freeze({ key: "library", href: "library.html", label: "محفوظاتي" }),
  tracker: Object.freeze({ key: "tracker", href: "tracker.html", label: "عملي" })
});
const SETTINGS_RETURN_STORAGE_KEY = "mafatih_settings_return_from";

function normalizeSettingsReturnKey(raw) {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SETTINGS_RETURN_SECTIONS, key) ? key : null;
}

function resolveSectionKeyFromPathname(pathname) {
  if (typeof pathname !== "string") return null;
  const trimmed = pathname.replace(/\/+$/, "");
  if (trimmed === "" || trimmed === "/index" || trimmed === "/index.html") return "times";
  const lastSegment = trimmed.slice(trimmed.lastIndexOf("/") + 1).replace(/\.html$/i, "").toLowerCase();
  if (lastSegment === "index") return "times";
  return normalizeSettingsReturnKey(lastSegment);
}

function recordSettingsReturnOrigin(pageId) {
  const key = normalizeSettingsReturnKey(pageId);
  if (!key) return;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(SETTINGS_RETURN_STORAGE_KEY, key);
    }
  } catch {}
}

function resolveSettingsReturnTarget() {
  if (typeof window !== "undefined" && window.location) {
    try {
      const fromParam = new URLSearchParams(window.location.search || "").get("from");
      const fromKey = normalizeSettingsReturnKey(fromParam);
      if (fromKey) return SETTINGS_RETURN_SECTIONS[fromKey];
    } catch {}

    try {
      if (typeof document !== "undefined" && document.referrer) {
        const refUrl = new URL(document.referrer);
        if (refUrl.origin === window.location.origin) {
          const refKey = resolveSectionKeyFromPathname(refUrl.pathname);
          if (refKey) return SETTINGS_RETURN_SECTIONS[refKey];
        }
      }
    } catch {}
  }

  try {
    if (typeof sessionStorage !== "undefined") {
      const storedKey = normalizeSettingsReturnKey(sessionStorage.getItem(SETTINGS_RETURN_STORAGE_KEY));
      if (storedKey) return SETTINGS_RETURN_SECTIONS[storedKey];
    }
  } catch {}

  return SETTINGS_RETURN_SECTIONS.times;
}

function syncSettingsReturnLinks() {
  if (typeof document === "undefined") return null;
  const target = resolveSettingsReturnTarget();
  const returnLabel = `العودة إلى ${target.label}`;
  const headerBtn = $("#settingsBtn");
  if (headerBtn) {
    headerBtn.setAttribute("href", target.href);
    headerBtn.setAttribute("title", returnLabel);
    headerBtn.setAttribute("aria-label", returnLabel);
  }
  const pageReturnBtn = $("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]");
  if (pageReturnBtn) {
    pageReturnBtn.setAttribute("href", target.href);
    pageReturnBtn.textContent = returnLabel;
    pageReturnBtn.setAttribute("title", returnLabel);
    pageReturnBtn.setAttribute("aria-label", returnLabel);
  }
  return target;
}

function getCurrentPageId() {
  return (typeof document !== "undefined" && document.body && document.body.dataset && document.body.dataset.page) || "times";
}


function ensureTabRendered(name) {
  if (name === "calendar") {
    if (!state.renderedTabs.calendar || state.dirtyTabs.calendar) {
      if (typeof coreHooks.renderCalendarPage === "function") coreHooks.renderCalendarPage();
      state.renderedTabs.calendar = true;
      state.dirtyTabs.calendar = false;
    }
  } else if (name === "library") {
    if (!state.renderedTabs.library || state.dirtyTabs.library) {
      renderLibraryTab();
      state.renderedTabs.library = true;
      state.dirtyTabs.library = false;
    }
  } else if (name === "tracker") {
    if (!state.renderedTabs.tracker || state.dirtyTabs.tracker) {
      renderTrackerTab();
      state.renderedTabs.tracker = true;
      state.dirtyTabs.tracker = false;
    }
  } else if (name === "settings") {
    syncSettingsReturnLinks();
    renderOfflineLibraryCard();
    if (state.dataLoaded && !state.offlinePack.downloading) {
      refreshOfflinePackStatus();
    }
  }
}

/* Versioned IndexedDB Store (Stale-While-Revalidate with Clean Degradation) */
const MAFATIH_IDB_NAME = "mafatih_library_db";
const MAFATIH_IDB_VERSION = 1;
const MAFATIH_IDB_CATALOG_STORE = "catalog";
const MAFATIH_IDB_DETAILS_STORE = "details";
const MAFATIH_IDB_CATALOG_KEY = "bundle_v1";
const MAFATIH_IDB_SCHEMA_VERSION = 1;
let libraryDbPromise = null;

function openLibraryDb() {
  if (libraryDbPromise) return libraryDbPromise;
  if (typeof indexedDB === "undefined" || !indexedDB || typeof indexedDB.open !== "function") {
    return Promise.resolve(null);
  }
  libraryDbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(MAFATIH_IDB_NAME, MAFATIH_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MAFATIH_IDB_CATALOG_STORE)) {
          db.createObjectStore(MAFATIH_IDB_CATALOG_STORE);
        }
        if (!db.objectStoreNames.contains(MAFATIH_IDB_DETAILS_STORE)) {
          db.createObjectStore(MAFATIH_IDB_DETAILS_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch {}
          libraryDbPromise = null;
        };
        db.onclose = () => { libraryDbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        libraryDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        libraryDbPromise = null;
        resolve(null);
      };
    } catch {
      libraryDbPromise = null;
      resolve(null);
    }
  });
  return libraryDbPromise;
}

async function readCatalogFromIdb() {
  const IDB_READ_TIMEOUT_MS = 1500;
  let timerId = null;
  const timeoutPromise = new Promise(resolve => {
    timerId = setTimeout(() => resolve(null), IDB_READ_TIMEOUT_MS);
  });
  const readPromise = (async () => {
    const db = await openLibraryDb();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readonly");
        const req = tx.objectStore(MAFATIH_IDB_CATALOG_STORE).get(MAFATIH_IDB_CATALOG_KEY);
        req.onsuccess = () => {
          const rec = req.result;
          if (rec && rec.schemaVersion === MAFATIH_IDB_SCHEMA_VERSION && Array.isArray(rec.data) && rec.data.length > 0) {
            resolve(rec);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  })();
  try {
    return await Promise.race([readPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

async function writeCatalogToIdb(bundle) {
  if (!bundle || !Array.isArray(bundle.data) || !bundle.data.length) return false;
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readwrite");
      const store = tx.objectStore(MAFATIH_IDB_CATALOG_STORE);
      const putMerged = existing => {
        const prev = existing && typeof existing === "object" && !Array.isArray(existing) ? existing : null;
        const nextManifestHashes = {
          ...(prev && prev.manifestHashes && typeof prev.manifestHashes === "object" && !Array.isArray(prev.manifestHashes) ? prev.manifestHashes : {}),
          ...(bundle.manifestHashes && typeof bundle.manifestHashes === "object" && !Array.isArray(bundle.manifestHashes) ? bundle.manifestHashes : {})
        };
        const payload = {
          schemaVersion: MAFATIH_IDB_SCHEMA_VERSION,
          updatedAt: Date.now(),
          data: bundle.data,
          calendarSchedule: bundle.calendarSchedule || (prev && prev.calendarSchedule) || null,
          hijriDayBuckets: bundle.hijriDayBuckets || (prev && prev.hijriDayBuckets) || null,
          timingWindows: bundle.timingWindows || (prev && prev.timingWindows) || null,
          sourcesCatalog: Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length
            ? bundle.sourcesCatalog
            : (prev && Array.isArray(prev.sourcesCatalog) ? prev.sourcesCatalog : []),
          citationsById: bundle.citationsById || (prev && prev.citationsById) || null,
          dataMode: bundle.dataMode || (prev && prev.dataMode) || "static",
          etag: (typeof bundle.etag === "string" && bundle.etag) || (prev && prev.etag) || null,
          lastModified: (typeof bundle.lastModified === "string" && bundle.lastModified) || (prev && prev.lastModified) || null,
          scheduleEtag: (typeof bundle.scheduleEtag === "string" && bundle.scheduleEtag) || (prev && prev.scheduleEtag) || null,
          scheduleLastModified: (typeof bundle.scheduleLastModified === "string" && bundle.scheduleLastModified) || (prev && prev.scheduleLastModified) || null,
          bucketsEtag: (typeof bundle.bucketsEtag === "string" && bundle.bucketsEtag) || (prev && prev.bucketsEtag) || null,
          bucketsLastModified: (typeof bundle.bucketsLastModified === "string" && bundle.bucketsLastModified) || (prev && prev.bucketsLastModified) || null,
          manifestHashes: Object.keys(nextManifestHashes).length ? nextManifestHashes : null
        };
        store.put(payload, MAFATIH_IDB_CATALOG_KEY);
      };
      const isPartial = !bundle.calendarSchedule || !bundle.hijriDayBuckets;
      if (isPartial && typeof store.get === "function") {
        const req = store.get(MAFATIH_IDB_CATALOG_KEY);
        req.onsuccess = () => putMerged(req.result);
        req.onerror = () => putMerged(null);
      } else {
        putMerged(null);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function readDetailFromIdb(itemId) {
  const db = await openLibraryDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const req = tx.objectStore(MAFATIH_IDB_DETAILS_STORE).get(String(itemId));
      req.onsuccess = () => {
        const rec = req.result;
        resolve(rec && rec.detail ? rec.detail : null);
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readDetailsBatchFromIdb(itemIds) {
  const results = new Map();
  if (!itemIds) return results;
  const keys = [];
  const seen = new Set();
  for (const id of itemIds) {
    const key = String(id);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  if (!keys.length) return results;
  const db = await openLibraryDb();
  if (!db) return results;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(results);
      };
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const req = store.get(key);
        req.onsuccess = () => {
          const rec = req.result;
          if (rec && rec.detail) results.set(key, rec.detail);
        };
        req.onerror = () => {};
      }
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      resolve(results);
    }
  });
}

async function writeDetailToIdb(itemId, detail) {
  if (!detail) return false;
  bodySearchIndexCache.delete(String(itemId));
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readwrite");
      tx.objectStore(MAFATIH_IDB_DETAILS_STORE).put({ detail, updatedAt: Date.now() }, String(itemId));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function writeChunkToIdb(chunkObj) {
  if (!chunkObj || typeof chunkObj !== "object" || Array.isArray(chunkObj)) return false;
  const entries = Object.entries(chunkObj).filter(([, detail]) => Boolean(detail));
  if (!entries.length) return false;
  for (let i = 0; i < entries.length; i++) {
    bodySearchIndexCache.delete(String(entries[i][0]));
  }
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readwrite");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      const updatedAt = Date.now();
      for (const [itemId, detail] of entries) {
        store.put({ detail, updatedAt }, String(itemId));
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function deleteDetailKeysFromIdb(itemIds) {
  if (!itemIds) return false;
  const keys = Array.from(itemIds, id => String(id)).filter(Boolean);
  if (!keys.length) return true;
  for (let i = 0; i < keys.length; i++) {
    bodySearchIndexCache.delete(keys[i]);
  }
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readwrite");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      for (const key of keys) {
        store.delete(key);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function readCachedDetailKeysFromIdb() {
  const db = await openLibraryDb();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      if (typeof store.getAllKeys !== "function") {
        resolve([]);
        return;
      }
      const req = store.getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}


function hydrateCatalogState(bundle) {
  const validTiming = bundle.timingWindows && typeof bundle.timingWindows === "object" && !Array.isArray(bundle.timingWindows)
    ? bundle.timingWindows
    : null;
  state.timingWindows = validTiming;
  state.timingWindowsLoaded = Boolean(validTiming);
  state.data = mergeTimingWindows(Array.isArray(bundle.data) ? bundle.data : [], validTiming);
  precomputeNormFields(state.data);
  state.dataById = new Map(state.data.map(it => [it.id, it]));
  state.dailyItems = state.data.filter(it => {
    const ew = it && it.execution_window;
    return ew ? ew.recurrence === "daily" : (it && it.temporal === "يومي / أوقات اليوم");
  });
  if (bundle.calendarSchedule && typeof bundle.calendarSchedule === "object" && !Array.isArray(bundle.calendarSchedule)) {
    state.calendarSchedule = bundle.calendarSchedule;
  } else if (!state.calendarSchedule) {
    state.calendarSchedule = null;
  }
  if (bundle.hijriDayBuckets && typeof bundle.hijriDayBuckets === "object" && !Array.isArray(bundle.hijriDayBuckets)) {
    state.hijriDayBuckets = bundle.hijriDayBuckets;
  } else if (!state.hijriDayBuckets) {
    state.hijriDayBuckets = null;
  }
  if (Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length > 0) {
    state.sourcesCatalog = bundle.sourcesCatalog;
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
  } else if (!state.citationsLoaded) {
    state.sourcesCatalog = Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog : [];
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
  }
  if (bundle.citationsById && typeof bundle.citationsById === "object" && !Array.isArray(bundle.citationsById)) {
    state.citationsById = bundle.citationsById;
  } else if (!state.citationsLoaded) {
    state.citationsById = null;
  }
  state.citationsLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0 && state.citationsById);
  if (bundle.dataMode) state.dataMode = bundle.dataMode;
  state.dataLoaded = true;
  state.dataError = null;
  dayMatchCache.clear();
  invalidateWorshipCache();
  if (activePageConfig && typeof activePageConfig.onCatalogHydrated === "function") {
    activePageConfig.onCatalogHydrated(state.data);
  } else if (state.activeTab === "times" && typeof renderWorshipTimes === "function") {
    renderWorshipTimes();
  }
  state.dirtyTabs.calendar = true;
  state.dirtyTabs.library = true;
  state.dirtyTabs.tracker = true;
  if (state.activeTab === "calendar" || state.activeTab === "library" || state.activeTab === "tracker" || state.activeTab === "settings") {
    ensureTabRendered(state.activeTab);
  }
  return state.data;
}

/* Data Loading, Immediate Core Render & Background Hydration */
const CATALOG_MANIFEST_URL = "./data/catalog_manifest.json";
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";

function getManifestFileHash(manifest, filename) {
  if (!manifest || typeof manifest !== "object" || !manifest.files || typeof manifest.files !== "object") {
    return null;
  }
  const hash = manifest.files[filename];
  return typeof hash === "string" && hash.length > 0 ? hash : null;
}

function readStoredManifestHashes() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return {};
    const raw = localStorage.getItem(MAFATIH_MANIFEST_HASHES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredManifestHashes(hashes) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return;
    localStorage.setItem(MAFATIH_MANIFEST_HASHES_KEY, JSON.stringify(hashes));
  } catch {}
}

let manifestHashesHydratedFromStorage = false;

function ensureManifestHashesHydrated() {
  if (manifestHashesHydratedFromStorage) return;
  manifestHashesHydratedFromStorage = true;
  const stored = readStoredManifestHashes();
  if (!state.manifestHashes || typeof state.manifestHashes !== "object") {
    state.manifestHashes = { ...stored };
  } else {
    state.manifestHashes = { ...stored, ...state.manifestHashes };
  }
}

function isManifestFileStale(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return false;
  let localHash = state.manifestHashes && typeof state.manifestHashes === "object"
    ? (state.manifestHashes[filename] || null)
    : null;
  if (!localHash && !manifestHashesHydratedFromStorage) {
    ensureManifestHashesHydrated();
    localHash = state.manifestHashes[filename] || null;
  }
  return Boolean(localHash && localHash !== remoteHash);
}

function recordManifestFileHash(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return;
  if (!state.manifestHashes || typeof state.manifestHashes !== "object") state.manifestHashes = {};
  if (manifestHashesHydratedFromStorage && state.manifestHashes[filename] === remoteHash) {
    return;
  }
  state.manifestHashes[filename] = remoteHash;
  const stored = readStoredManifestHashes();
  manifestHashesHydratedFromStorage = true;
  if (stored[filename] === remoteHash) {
    return;
  }
  stored[filename] = remoteHash;
  saveStoredManifestHashes(stored);
}

async function loadCatalogManifest() {
  try {
    const res = await fetch(CATALOG_MANIFEST_URL, { cache: "no-cache" });
    if (!res.ok) return null;
    const parsed = await res.json();
    if (parsed && typeof parsed === "object" && parsed.files && typeof parsed.files === "object" && !Array.isArray(parsed.files)) {
      return parsed;
    }
  } catch {}
  return null;
}

function buildConditionalHeaders(validators) {
  const headers = {};
  if (validators && typeof validators.etag === "string" && validators.etag) {
    headers["If-None-Match"] = validators.etag;
  }
  if (validators && typeof validators.lastModified === "string" && validators.lastModified) {
    headers["If-Modified-Since"] = validators.lastModified;
  }
  return Object.keys(headers).length ? headers : undefined;
}

async function loadCatalogIndex(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  const forceRefresh = Boolean(options && options.forceRefresh);
  const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
  const fetchOpts = {};
  if (headers) fetchOpts.headers = headers;
  if (forceRefresh) fetchOpts.cache = "reload";
  const resolvedFetchOpts = Object.keys(fetchOpts).length ? fetchOpts : undefined;

  const staticRes = await fetch("./data/mafatih_index.json", resolvedFetchOpts);
  if (staticRes.status === 304) {
    state.dataMode = "static";
    return withMeta
      ? {
        notModified: true,
        data: null,
        etag: (staticRes.headers && staticRes.headers.get("etag")) || options.etag || null,
        lastModified: (staticRes.headers && staticRes.headers.get("last-modified")) || options.lastModified || null,
        dataMode: "static"
      }
      : null;
  }
  if (!staticRes.ok) throw new Error(`HTTP ${staticRes.status}`);
  state.dataMode = "static";
  const data = await staticRes.json();
  return withMeta
    ? {
      notModified: false,
      data,
      etag: (staticRes.headers && staticRes.headers.get("etag")) || null,
      lastModified: (staticRes.headers && staticRes.headers.get("last-modified")) || null,
      dataMode: "static"
    }
    : data;
}

async function loadCalendarSchedule(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
    const fetchOpts = {};
    if (headers) fetchOpts.headers = headers;
    if (forceRefresh) fetchOpts.cache = "reload";
    const res = Object.keys(fetchOpts).length
      ? await fetch("./data/calendar_schedule.json", fetchOpts)
      : await fetch("./data/calendar_schedule.json");
    if (res.status === 304) {
      return withMeta
        ? {
          notModified: true,
          data: null,
          etag: (res.headers && res.headers.get("etag")) || options.etag || null,
          lastModified: (res.headers && res.headers.get("last-modified")) || options.lastModified || null
        }
        : null;
    }
    if (res.ok) {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return withMeta
          ? {
            notModified: false,
            data: parsed,
            etag: (res.headers && res.headers.get("etag")) || null,
            lastModified: (res.headers && res.headers.get("last-modified")) || null
          }
          : parsed;
      }
    }
  } catch {}
  return withMeta ? { notModified: false, data: null, etag: null, lastModified: null } : null;
}

async function loadHijriDayBuckets(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
    const fetchOpts = {};
    if (headers) fetchOpts.headers = headers;
    if (forceRefresh) fetchOpts.cache = "reload";
    const res = Object.keys(fetchOpts).length
      ? await fetch("./data/hijri_day_buckets.json", fetchOpts)
      : await fetch("./data/hijri_day_buckets.json");
    if (res.status === 304) {
      return withMeta
        ? {
          notModified: true,
          data: null,
          etag: (res.headers && res.headers.get("etag")) || options.etag || null,
          lastModified: (res.headers && res.headers.get("last-modified")) || options.lastModified || null
        }
        : null;
    }
    if (res.ok) {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.hijri) {
        return withMeta
          ? {
            notModified: false,
            data: parsed,
            etag: (res.headers && res.headers.get("etag")) || null,
            lastModified: (res.headers && res.headers.get("last-modified")) || null
          }
          : parsed;
      }
    }
  } catch {}
  return withMeta ? { notModified: false, data: null, etag: null, lastModified: null } : null;
}

async function loadSourcesCatalog(options = {}) {
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const res = forceRefresh
      ? await fetch("./data/sources_catalog.json", { cache: "reload" })
      : await fetch("./data/sources_catalog.json");
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return null;
}

async function loadCitationsById(options = {}) {
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const res = forceRefresh
      ? await fetch("./data/citations_by_id.json", { cache: "reload" })
      : await fetch("./data/citations_by_id.json");
    if (res.ok) {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return null;
}

function refreshActiveProvenanceSection() {
  if (state.activeReader && state.activeReader.item) {
    const rv = $("#readerView");
    const bodyEl = $("#readerBody");
    if (rv && !rv.hidden && bodyEl && typeof bodyEl.querySelector === "function") {
      const provEl = bodyEl.querySelector(".prov-box");
      if (provEl) provEl.outerHTML = renderProvenanceHtml(state.activeReader.item);
    }
    const readerSourcePop = $("#readerSourcePopover");
    if (readerSourcePop && !readerSourcePop.hidden) {
      readerSourcePop.innerHTML = renderActSourcePopoverHtml(state.activeReader.item);
    }
  }
  if (state.activeModal && (state.activeModal.item || state.activeModal.station)) {
    const modalEntry = state.activeModal.item || state.activeModal.station;
    if (state.activeModal.item) {
      const modalRoot = $("#modalRoot");
      const dlgBody = $("#dlgBody");
      if (modalRoot && !modalRoot.hidden && dlgBody && typeof dlgBody.querySelector === "function") {
        const provEl = dlgBody.querySelector(".prov-box");
        if (provEl) provEl.outerHTML = renderProvenanceHtml(state.activeModal.item);
      }
    }
    const dlgSourcePop = $("#dlgSourcePopover");
    if (dlgSourcePop && !dlgSourcePop.hidden) {
      dlgSourcePop.innerHTML = renderActSourcePopoverHtml(modalEntry);
    }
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

function ensureCitationsLoaded() {
  const sourcesStale = typeof isManifestFileStale === "function" && isManifestFileStale("sources_catalog.json");
  const citationsStale = typeof isManifestFileStale === "function" && isManifestFileStale("citations_by_id.json");
  if (state.citationsLoaded && !sourcesStale && !citationsStale) {
    return Promise.resolve({
      sourcesCatalog: state.sourcesCatalog,
      sourcesById: state.sourcesById,
      citationsById: state.citationsById
    });
  }
  if (state.citationsPromise) return state.citationsPromise;
  state.citationsPromise = Promise.all([
    sourcesStale ? loadSourcesCatalog({ forceRefresh: true }) : loadSourcesCatalog(),
    citationsStale ? loadCitationsById({ forceRefresh: true }) : loadCitationsById()
  ]).then(([sourcesCatalog, citationsById]) => {
    const validSources = Array.isArray(sourcesCatalog) ? sourcesCatalog : [];
    const validCitations = citationsById && typeof citationsById === "object" && !Array.isArray(citationsById)
      ? citationsById
      : null;
    if (validSources.length > 0 && validCitations) {
      state.sourcesCatalog = validSources;
      state.sourcesById = indexSourcesCatalog(validSources);
      state.citationsById = validCitations;
      state.citationsLoaded = true;
      if (typeof recordManifestFileHash === "function") {
        recordManifestFileHash("sources_catalog.json");
        recordManifestFileHash("citations_by_id.json");
      }
      refreshActiveProvenanceSection();
    }
    state.citationsPromise = null;
    return {
      sourcesCatalog: state.sourcesCatalog,
      sourcesById: state.sourcesById,
      citationsById: state.citationsById
    };
  }).catch(() => {
    state.citationsPromise = null;
    return {
      sourcesCatalog: state.sourcesCatalog,
      sourcesById: state.sourcesById,
      citationsById: state.citationsById
    };
  });
  return state.citationsPromise;
}

function mergeTimingWindows(items, timingMap) {
  if (!Array.isArray(items)) return [];
  const hasMap = Boolean(timingMap && typeof timingMap === "object" && !Array.isArray(timingMap));
  if (!hasMap) return items;
  return items.map(it => {
    if (!it || typeof it !== "object") return it;
    const key = String(it.id);
    const sidecar = Object.prototype.hasOwnProperty.call(timingMap, key) ? timingMap[key] : null;
    if (sidecar && typeof sidecar === "object" && !Array.isArray(sidecar)) {
      return { ...it, execution_window: sidecar };
    }
    return it;
  });
}

function normalizeCatalogNeeds(catalogNeeds) {
  if (catalogNeeds === false) {
    return { index: false, schedule: false, buckets: false };
  }
  if (!catalogNeeds || typeof catalogNeeds !== "object") {
    return { index: true, schedule: true, buckets: true };
  }
  return {
    index: catalogNeeds.index !== false,
    schedule: Boolean(catalogNeeds.schedule),
    buckets: Boolean(catalogNeeds.buckets)
  };
}

function loadCatalogInBackground(catalogNeeds) {
  const needs = normalizeCatalogNeeds(catalogNeeds);
  if (!needs.index && !needs.schedule && !needs.buckets) {
    return Promise.resolve(state.data || []);
  }
  const hasNeededIndex = !needs.index || state.dataLoaded;
  const hasNeededSchedule = !needs.schedule || Boolean(state.calendarSchedule);
  const hasNeededBuckets = !needs.buckets || Boolean(state.hijriDayBuckets);
  if (hasNeededIndex && hasNeededSchedule && hasNeededBuckets) {
    return Promise.resolve(state.data);
  }
  if (state.dataPromise) return state.dataPromise;

  state.dataError = null;
  const hashOf = (manifest, filename) => (
    manifest && manifest.files && typeof manifest.files[filename] === "string" && manifest.files[filename]
      ? manifest.files[filename]
      : null
  );
  const normalizeIndexMeta = (indexRes, fallbackMode) => (
    Array.isArray(indexRes)
      ? { notModified: false, data: indexRes, etag: null, lastModified: null, dataMode: fallbackMode }
      : (indexRes && typeof indexRes === "object"
        ? indexRes
        : { notModified: false, data: [], etag: null, lastModified: null, dataMode: fallbackMode })
  );
  const normalizeScheduleMeta = scheduleRes => (
    scheduleRes && typeof scheduleRes === "object" && !Array.isArray(scheduleRes) && ("notModified" in scheduleRes)
      ? scheduleRes
      : { notModified: false, data: scheduleRes && typeof scheduleRes === "object" && !Array.isArray(scheduleRes) ? scheduleRes : null, etag: null, lastModified: null }
  );

  const fetchColdBundle = () => {
    const manifestPromise = typeof loadCatalogManifest === "function"
      ? loadCatalogManifest().catch(() => null)
      : Promise.resolve(null);
    return Promise.all([
      needs.index
        ? loadCatalogIndex({ withMeta: true })
        : Promise.resolve({ notModified: true, data: state.data || [], etag: null, lastModified: null, dataMode: state.dataMode || "static" }),
      needs.schedule
        ? loadCalendarSchedule({ withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: null, lastModified: null }),
      needs.buckets && typeof loadHijriDayBuckets === "function"
        ? loadHijriDayBuckets({ withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: null, lastModified: null })
    ]).then(([indexRes, scheduleRes, bucketsRes]) => {
      const indexMeta = normalizeIndexMeta(indexRes, state.dataMode || "static");
      const scheduleMeta = normalizeScheduleMeta(scheduleRes);
      const bucketsMeta = normalizeScheduleMeta(bucketsRes);
      const data = Array.isArray(indexMeta.data) ? indexMeta.data : [];
      const calendarSchedule = scheduleMeta.data && typeof scheduleMeta.data === "object" && !Array.isArray(scheduleMeta.data)
        ? scheduleMeta.data
        : null;
      const hijriDayBuckets = bucketsMeta.data && typeof bucketsMeta.data === "object" && !Array.isArray(bucketsMeta.data)
        ? bucketsMeta.data
        : null;
      const bundle = {
        notModified: false,
        data,
        calendarSchedule,
        hijriDayBuckets,
        timingWindows: null,
        sourcesCatalog: [],
        citationsById: null,
        dataMode: indexMeta.dataMode || state.dataMode || "static",
        etag: indexMeta.etag || null,
        lastModified: indexMeta.lastModified || null,
        scheduleEtag: scheduleMeta.etag || null,
        scheduleLastModified: scheduleMeta.lastModified || null,
        bucketsEtag: bucketsMeta.etag || null,
        bucketsLastModified: bucketsMeta.lastModified || null,
        manifestHashes: null
      };
      // Do not block initial UI hydration on the uncached catalog_manifest.json fetch.
      manifestPromise.then(manifest => {
        if (!manifest) return;
        state.catalogManifest = manifest;
        const manifestHashes = {};
        const idxHash = hashOf(manifest, "mafatih_index.json");
        const calHash = hashOf(manifest, "calendar_schedule.json");
        const bucketsHash = hashOf(manifest, "hijri_day_buckets.json");
        if (idxHash && data.length > 0) manifestHashes["mafatih_index.json"] = idxHash;
        if (calHash && calendarSchedule) manifestHashes["calendar_schedule.json"] = calHash;
        if (bucketsHash && hijriDayBuckets) manifestHashes["hijri_day_buckets.json"] = bucketsHash;
        if (Object.keys(manifestHashes).length) {
          state.manifestHashes = { ...(state.manifestHashes || {}), ...manifestHashes };
          writeCatalogToIdb({ ...bundle, manifestHashes });
        }
      }).catch(() => {});
      return bundle;
    });
  };

  const revalidateCachedBundle = async cached => {
    const manifest = typeof loadCatalogManifest === "function"
      ? await loadCatalogManifest().catch(() => null)
      : null;
    if (!manifest) {
      return { notModified: true };
    }
    state.catalogManifest = manifest;

    const storedHashes = cached.manifestHashes && typeof cached.manifestHashes === "object" && !Array.isArray(cached.manifestHashes)
      ? cached.manifestHashes
      : {};
    const storedLsHashes = typeof readStoredManifestHashes === "function"
      ? readStoredManifestHashes()
      : {};

    const staleBuckets = [];
    const seededChunkHashes = {};
    const preservedChunkHashes = {};
    const chunkKeyRe = /^details\/chunk_(\d+)\.json$/;
    for (const [fname, remoteHash] of Object.entries(manifest.files || {})) {
      const m = chunkKeyRe.exec(fname);
      if (!m || typeof remoteHash !== "string" || !remoteHash) continue;
      const bucket = Number(m[1]);
      const localHash = storedLsHashes[fname] || storedHashes[fname] || null;
      if (!localHash) {
        seededChunkHashes[fname] = remoteHash;
      } else if (localHash !== remoteHash) {
        staleBuckets.push(bucket);
        preservedChunkHashes[fname] = localHash;
      } else {
        preservedChunkHashes[fname] = localHash;
      }
    }

    if (Object.keys(seededChunkHashes).length > 0) {
      if (!state.manifestHashes || typeof state.manifestHashes !== "object") state.manifestHashes = {};
      Object.assign(state.manifestHashes, seededChunkHashes);
      const nextLs = { ...storedLsHashes, ...seededChunkHashes };
      if (typeof saveStoredManifestHashes === "function") {
        saveStoredManifestHashes(nextLs);
      }
    }

    if (staleBuckets.length > 0) {
      const staleBucketSet = new Set(staleBuckets);
      const idsToDelete = new Set();
      const catalogItems = Array.isArray(state.data) && state.data.length
        ? state.data
        : (Array.isArray(cached.data) ? cached.data : []);
      for (const it of catalogItems) {
        if (!it || typeof it !== "object") continue;
        const id = Number(it.id);
        if (Number.isFinite(id) && id >= 0 && staleBucketSet.has(Math.floor(id / 50))) {
          idsToDelete.add(String(id));
        }
      }
      if (typeof readCachedDetailKeysFromIdb === "function") {
        try {
          const existingKeys = await readCachedDetailKeysFromIdb();
          for (const k of existingKeys) {
            const id = Number(k);
            if (Number.isFinite(id) && id >= 0 && staleBucketSet.has(Math.floor(id / 50))) {
              idsToDelete.add(String(k));
            }
          }
        } catch {}
      }

      for (const bucket of staleBuckets) {
        detailChunkCache.delete(bucket);
        detailChunkInflight.delete(bucket);
        if (state.offlinePack && state.offlinePack.cachedBuckets) {
          state.offlinePack.cachedBuckets.delete(bucket);
        }
      }
      for (const idStr of idsToDelete) {
        itemDetailCache.delete(Number(idStr));
        itemDetailCache.delete(idStr);
        bodySearchIndexCache.delete(String(idStr));
      }
      if (typeof deleteDetailKeysFromIdb === "function" && idsToDelete.size > 0) {
        await deleteDetailKeysFromIdb(idsToDelete);
      }
      if (typeof renderOfflineLibraryCard === "function") {
        renderOfflineLibraryCard();
      }
      if (state.activeReader && state.activeReader.item) {
        const activeId = Number(state.activeReader.item.id);
        if (Number.isFinite(activeId) && staleBucketSet.has(Math.floor(activeId / 50))) {
          fetchItemDetailFromNetwork(activeId, undefined, { forceRefresh: true })
            .then(fresh => {
              if (!fresh) return;
              itemDetailCache.set(activeId, fresh);
              refreshActiveReaderWithDetail(activeId, fresh);
            })
            .catch(() => {});
        }
      }
    }

    const remoteIndexHash = hashOf(manifest, "mafatih_index.json");
    const remoteScheduleHash = hashOf(manifest, "calendar_schedule.json");
    const remoteBucketsHash = hashOf(manifest, "hijri_day_buckets.json");
    const needIndex = needs.index && (!remoteIndexHash || storedHashes["mafatih_index.json"] !== remoteIndexHash);
    const needSchedule = needs.schedule && (!remoteScheduleHash || storedHashes["calendar_schedule.json"] !== remoteScheduleHash || !cached.calendarSchedule);
    const needBuckets = needs.buckets && typeof loadHijriDayBuckets === "function" &&
      Boolean(remoteBucketsHash) &&
      (storedHashes["hijri_day_buckets.json"] !== remoteBucketsHash || !cached.hijriDayBuckets);

    if (!needIndex && !needSchedule && !needBuckets) {
      return { notModified: true };
    }

    const [indexRes, scheduleRes, bucketsRes] = await Promise.all([
      needIndex
        ? loadCatalogIndex({ dataMode: cached.dataMode, forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.etag, lastModified: cached.lastModified, dataMode: cached.dataMode }),
      needSchedule
        ? loadCalendarSchedule({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.scheduleEtag, lastModified: cached.scheduleLastModified }),
      needBuckets
        ? loadHijriDayBuckets({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.bucketsEtag, lastModified: cached.bucketsLastModified })
    ]);

    const indexMeta = normalizeIndexMeta(indexRes, cached.dataMode || state.dataMode || "static");
    const scheduleMeta = normalizeScheduleMeta(scheduleRes);
    const bucketsMeta = normalizeScheduleMeta(bucketsRes);

    const hasFreshIndex = needIndex && !indexMeta.notModified && Array.isArray(indexMeta.data) && indexMeta.data.length > 0;
    const hasFreshSchedule = needSchedule && !scheduleMeta.notModified && Boolean(scheduleMeta.data && typeof scheduleMeta.data === "object" && !Array.isArray(scheduleMeta.data));
    const hasFreshBuckets = needBuckets && !bucketsMeta.notModified && Boolean(bucketsMeta.data && typeof bucketsMeta.data === "object" && !Array.isArray(bucketsMeta.data));

    const data = hasFreshIndex ? indexMeta.data : cached.data;
    const calendarSchedule = hasFreshSchedule ? scheduleMeta.data : cached.calendarSchedule;
    const hijriDayBuckets = hasFreshBuckets ? bucketsMeta.data : cached.hijriDayBuckets;
    const latestLsHashes = typeof readStoredManifestHashes === "function" ? readStoredManifestHashes() : {};
    const nextHashes = {
      ...storedHashes,
      ...preservedChunkHashes,
      ...seededChunkHashes,
      ...latestLsHashes
    };
    if (remoteIndexHash && ((!needIndex && cached.data && cached.data.length > 0) || hasFreshIndex)) {
      nextHashes["mafatih_index.json"] = remoteIndexHash;
    }
    if (remoteScheduleHash && ((needs.schedule && !needSchedule && cached.calendarSchedule) || hasFreshSchedule)) {
      nextHashes["calendar_schedule.json"] = remoteScheduleHash;
    }
    if (remoteBucketsHash && ((needs.buckets && !needBuckets && cached.hijriDayBuckets) || hasFreshBuckets)) {
      nextHashes["hijri_day_buckets.json"] = remoteBucketsHash;
    }
    state.manifestHashes = { ...(state.manifestHashes || {}), ...nextHashes };

    return {
      notModified: false,
      data,
      calendarSchedule,
      hijriDayBuckets,
      timingWindows: null,
      sourcesCatalog: [],
      citationsById: null,
      dataMode: indexMeta.dataMode || cached.dataMode || state.dataMode || "static",
      etag: indexMeta.etag || cached.etag || null,
      lastModified: indexMeta.lastModified || cached.lastModified || null,
      scheduleEtag: scheduleMeta.etag || cached.scheduleEtag || null,
      scheduleLastModified: scheduleMeta.lastModified || cached.scheduleLastModified || null,
      bucketsEtag: bucketsMeta.etag || cached.bucketsEtag || null,
      bucketsLastModified: bucketsMeta.lastModified || cached.bucketsLastModified || null,
      manifestHashes: Object.keys(nextHashes).length ? nextHashes : null
    };
  };

  state.dataPromise = readCatalogFromIdb()
    .then(cached => {
      if (cached) {
        hydrateCatalogState(cached);
        state.dataSource = "idb";
        const storedLsOnHydrate = typeof readStoredManifestHashes === "function" ? readStoredManifestHashes() : {};
        manifestHashesHydratedFromStorage = true;
        state.manifestHashes = {
          ...(cached.manifestHashes && typeof cached.manifestHashes === "object" && !Array.isArray(cached.manifestHashes)
            ? cached.manifestHashes
            : {}),
          ...storedLsOnHydrate
        };
        revalidateCachedBundle(cached)
          .then(fresh => {
            if (!fresh || fresh.notModified || !Array.isArray(fresh.data) || !fresh.data.length) return;
            writeCatalogToIdb(fresh);
            hydrateCatalogState(fresh);
          })
          .catch(() => {});
        state.dataPromise = null;
        return state.data;
      }
      return fetchColdBundle().then(fresh => {
        hydrateCatalogState(fresh);
        state.dataSource = "network";
        writeCatalogToIdb(fresh);
        state.dataPromise = null;
        return state.data;
      });
    })
    .catch(err => {
      state.dataError = err || new Error("Failed to load catalog");
      state.dataLoaded = false;
      state.dataPromise = null;
      toast("تعذر تحميل قائمة الأعمال");
      renderDayOccasions();
      return [];
    });
  return state.dataPromise;
}

function retryLoadCatalog() {
  state.dataError = null;
  renderDayOccasions();
  return loadCatalogInBackground();
}

// @stitch-chunk-end


let activePageConfig = null;
let sunsetRolloverTimerId = null;
const MAX_TIMEOUT_MS = 2147483647;

function clearSunsetRolloverTimer() {
  if (sunsetRolloverTimerId !== null) {
    clearTimeout(sunsetRolloverTimerId);
    sunsetRolloverTimerId = null;
  }
}

function scheduleNextSunsetRollover(now = new Date()) {
  clearSunsetRolloverTimer();
  if (typeof setTimeout !== "function") return null;
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const nextSunset = getNextSunsetBoundary(
    ref,
    state.coords,
    state.calcSettings || DEFAULT_CALC_SETTINGS,
    getActiveTimeZone()
  );
  if (!nextSunset || typeof nextSunset.getTime !== "function" || Number.isNaN(nextSunset.getTime())) {
    return null;
  }
  const delayMs = Math.max(1000, Math.min(nextSunset.getTime() - ref.getTime() + 1000, MAX_TIMEOUT_MS));
  sunsetRolloverTimerId = setTimeout(() => {
    sunsetRolloverTimerId = null;
    syncHijriRollover(new Date());
    scheduleNextSunsetRollover(new Date());
  }, delayMs);
  return sunsetRolloverTimerId;
}

/* ─── Cross-Tab Storage Sync & Visibility Catch-Up ─── */
const SYNCED_STORAGE_KEY_DOMAINS = Object.freeze({
  mafatih_theme: "theme",
  mafatih_contrast: "contrast",
  [WORSHIP_HISTORY_KEY]: "worshipHistory",
  [QADA_LEDGER_KEY]: "qadaLedger",
  [TASBIH_STATE_KEY]: "tasbih",
  [BOOKMARKS_KEY]: "collections",
  [COLLECTIONS_KEY]: "collections",
  [READING_PROGRESS_KEY]: "readingProgress",
  [RECENT_READS_KEY]: "recentReads",
  [READER_PREFS_KEY]: "readerPrefs",
  [READER_FONT_SIZE_KEY]: "readerPrefs",
  [LOCATION_STORAGE_KEY]: "location",
  [LOCATION_SETTINGS_KEY]: "location",
  [CALC_SETTINGS_KEY]: "calcSettings",
  [HIJRI_OFFSET_KEY]: "hijriOffset",
  mafatih_alert_prefs_v1: "alertPrefs",
  [TIMER_FILTERS_STORAGE_KEY]: "timerFilters",
  mafatih_shuruq: "worshipToggles",
  mafatih_asr_fadila: "worshipToggles",
  mafatih_isha_opt: "worshipToggles",
  [MAFATIH_MANIFEST_HASHES_KEY]: "manifestHashes"
});
const SYNCED_STORAGE_KEYS = Object.freeze(Object.keys(SYNCED_STORAGE_KEY_DOMAINS));
const ALL_SYNC_DOMAINS = Object.freeze(Array.from(new Set(Object.values(SYNCED_STORAGE_KEY_DOMAINS))));

const observedStorageRaw = new Map();
const pendingSyncDomains = new Set();
let crossTabSyncRafId = null;
let crossTabSyncTimerId = null;
let crossTabStorageListenerBound = false;

function safeGetStorageItem(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function captureObservedStorageSnapshot(keys = SYNCED_STORAGE_KEYS) {
  for (const key of keys) {
    observedStorageRaw.set(key, safeGetStorageItem(key));
  }
}

function rehydrateReaderPrefsFromStorage() {
  let savedFont = READER_FONT_DEFAULT;
  let savedLh = READER_LINE_HEIGHT_DEFAULT;
  let savedSepia = false;
  let savedKeepAwake = READER_KEEP_AWAKE_DEFAULT;
  let savedAutoScrollSpeed = READER_AUTO_SCROLL_SPEED_DEFAULT;
  try {
    const rawPrefs = safeGetStorageItem(READER_PREFS_KEY);
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed && typeof parsed === "object") {
        if (parsed.fontSize != null) savedFont = clampReaderFontSize(parsed.fontSize);
        if (parsed.lineHeight != null) savedLh = normalizeReaderLineHeight(parsed.lineHeight);
        if (typeof parsed.sepia === "boolean") savedSepia = parsed.sepia;
        if (typeof parsed.keepAwake === "boolean") savedKeepAwake = parsed.keepAwake;
        if (parsed.autoScrollSpeed != null) savedAutoScrollSpeed = normalizeReaderAutoScrollSpeed(parsed.autoScrollSpeed);
      }
    } else {
      const rawFont = safeGetStorageItem(READER_FONT_SIZE_KEY);
      if (rawFont !== null && rawFont !== "") {
        savedFont = clampReaderFontSize(Number(rawFont));
      }
    }
  } catch {}
  applyReaderPrefs({
    fontSize: savedFont,
    lineHeight: savedLh,
    sepia: savedSepia,
    keepAwake: savedKeepAwake,
    autoScrollSpeed: savedAutoScrollSpeed
  }, false);
}

function flushCrossTabSyncDomains() {
  if (crossTabSyncRafId !== null) {
    if (typeof cancelAnimationFrame === "function") {
      try { cancelAnimationFrame(crossTabSyncRafId); } catch {}
    }
    crossTabSyncRafId = null;
  }
  if (crossTabSyncTimerId !== null) {
    clearTimeout(crossTabSyncTimerId);
    crossTabSyncTimerId = null;
  }
  if (!pendingSyncDomains.size) return [];
  const domains = Array.from(pendingSyncDomains);
  pendingSyncDomains.clear();

  const activePage = (typeof document !== "undefined" && document.body?.dataset?.page) || state.activeTab || "";
  const isTimesPage = activePage === "times" || state.renderedTabs.times;
  const isTrackerPage = activePage === "tracker" || state.renderedTabs.tracker;
  const isLibraryPage = activePage === "library" || state.renderedTabs.library;
  const isCalendarPage = activePage === "calendar" || state.renderedTabs.calendar;

  let needWorshipTimes = false;
  let needWorshipProgress = false;
  let needTrackerTab = false;
  let needTrackerQada = false;
  let needTasbihUI = false;
  let needLibraryTab = false;
  let needCalendar = false;
  let needDayOccasions = false;
  let needLocationUI = false;
  let needQiblaUI = false;
  let needAlertPrefsUI = false;
  let needReaderSaveBtn = false;

  const syncCrossTabRollover = () => {
    const now = new Date();
    const prevHijriKey = state.hijri ? getHijriDateKey(state.hijri) : "";
    const prevViewKey = state.viewHijri ? getHijriDateKey(state.viewHijri) : "";
    const prevSelectedKey = state.selectedDay ? getHijriDateKey(state.selectedDay) : "";
    const dayCtx = getIslamicDayContext(now);
    const nextHijri = (dayCtx && dayCtx.hijriDate)
      ? dayCtx.hijriDate
      : addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
    const nextHijriKey = nextHijri ? getHijriDateKey(nextHijri) : "";
    if (nextHijri && nextHijriKey && nextHijriKey !== prevHijriKey) {
      state.hijri = { ...nextHijri };
      if (!prevViewKey || prevViewKey === prevHijriKey) {
        state.viewHijri = { ...nextHijri };
      }
      if (!prevSelectedKey || prevSelectedKey === prevHijriKey) {
        state.selectedDay = { ...nextHijri };
      }
      if (!state.trackerSelectedDateKey || state.trackerSelectedDateKey === prevHijriKey) {
        state.trackerSelectedDateKey = null;
      }
      if (typeof dayMatchCache !== "undefined" && dayMatchCache) dayMatchCache.clear();
      syncHijriDisplay();
      if (isTimesPage) needWorshipTimes = true;
      if (isTrackerPage) needTrackerTab = true;
      else state.dirtyTabs.tracker = true;
      if (isLibraryPage) needLibraryTab = true;
      else state.dirtyTabs.library = true;
      if (isCalendarPage) {
        needCalendar = true;
        needDayOccasions = true;
      } else {
        state.dirtyTabs.calendar = true;
      }
    }
    if (activePageConfig) scheduleNextSunsetRollover(now);
  };

  for (const domain of domains) {
    try {
      switch (domain) {
        case "theme": {
          applyTheme(safeGetStorageItem("mafatih_theme") || "light", false);
          break;
        }
        case "contrast": {
          applyContrast(safeGetStorageItem("mafatih_contrast"), false);
          break;
        }
        case "worshipHistory": {
          const fresh = readWorshipHistoryFromStorage();
          lastWrittenWorshipHistoryRaw = safeGetStorageItem(getWorshipHistoryKey());
          applyPendingWorshipDhikrDeltas(fresh, { consume: false });
          if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
          syncObjectInPlace(state.worshipHistory, fresh);
          needWorshipProgress = true;
          if (isTimesPage) needWorshipTimes = true;
          if (isTrackerPage) needTrackerTab = true;
          else state.dirtyTabs.tracker = true;
          if (isLibraryPage) needLibraryTab = true;
          else state.dirtyTabs.library = true;
          if (isCalendarPage) {
            needCalendar = true;
            needDayOccasions = true;
          } else {
            state.dirtyTabs.calendar = true;
          }
          break;
        }
        case "qadaLedger": {
          if (typeof lazyHooks.loadQadaLedger === "function") {
            lazyHooks.loadQadaLedger();
          } else {
            try {
              const rawQada = safeGetStorageItem(QADA_LEDGER_KEY);
              state.qadaLedger = normalizeQadaLedger(rawQada ? JSON.parse(rawQada) : null);
            } catch {
              state.qadaLedger = normalizeQadaLedger(null);
            }
          }
          if (isTrackerPage) needTrackerQada = true;
          else state.dirtyTabs.tracker = true;
          break;
        }
        case "tasbih": {
          loadTasbihState();
          const modalRoot = $("#tasbihModalRoot");
          if (isTrackerPage || (modalRoot && !modalRoot.hidden)) {
            needTasbihUI = true;
          }
          break;
        }
        case "collections": {
          reloadCollectionsFromStorage({ force: true });
          if (isLibraryPage) needLibraryTab = true;
          else state.dirtyTabs.library = true;
          if (isCalendarPage) needDayOccasions = true;
          else state.dirtyTabs.calendar = true;
          if (state.activeReader && state.activeReader.item) needReaderSaveBtn = true;
          break;
        }
        case "readingProgress": {
          state.readingProgress = readReadingProgressFromStorage();
          if (isLibraryPage) needLibraryTab = true;
          else state.dirtyTabs.library = true;
          break;
        }
        case "recentReads": {
          state.recentReads = readRecentReadsFromStorage();
          if (isLibraryPage) needLibraryTab = true;
          else state.dirtyTabs.library = true;
          break;
        }
        case "readerPrefs": {
          rehydrateReaderPrefsFromStorage();
          break;
        }
        case "location": {
          const loc = readSavedLocation();
          state.location = {
            lat: loc.lat,
            lng: loc.lng,
            cityAr: loc.cityAr,
            countryAr: loc.countryAr,
            tz: loc.tz || "",
            source: loc.source
          };
          state.coords = { lat: loc.lat, lng: loc.lng };
          state.coordsSource = loc.source;
          state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
          invalidateWorshipCache();
          needLocationUI = true;
          needQiblaUI = true;
          if (isTimesPage) needWorshipTimes = true;
          if (isTrackerPage) needTrackerTab = true;
          if (isCalendarPage) {
            needCalendar = true;
            needDayOccasions = true;
          }
          syncCrossTabRollover();
          break;
        }
        case "calcSettings": {
          state.calcSettings = readCalcSettings();
          invalidateWorshipCache();
          needLocationUI = true;
          if (isTimesPage) needWorshipTimes = true;
          if (isTrackerPage) needTrackerTab = true;
          syncCrossTabRollover();
          break;
        }
        case "hijriOffset": {
          const now = new Date();
          state.hijriOffset = readHijriOffset();
          state.hijri = addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
          state.viewHijri = { ...state.hijri };
          state.selectedDay = { ...state.hijri };
          state.trackerSelectedDateKey = null;
          syncHijriDisplay();
          if (activePageConfig) scheduleNextSunsetRollover(now);
          if (isTimesPage) needWorshipTimes = true;
          if (isTrackerPage) needTrackerTab = true;
          if (isLibraryPage) needLibraryTab = true;
          if (isCalendarPage) {
            needCalendar = true;
            needDayOccasions = true;
          }
          break;
        }
        case "alertPrefs": {
          state.alertPrefs = loadAlertPrefs();
          needAlertPrefsUI = true;
          break;
        }
        case "timerFilters": {
          state.timerFilters = loadTimerFilters();
          if (isTimesPage) needWorshipTimes = true;
          break;
        }
        case "worshipToggles": {
          WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
            const val = safeGetStorageItem(storageKey) === "1";
            state[stateKey] = val;
            const el = $(selector);
            if (el) el.checked = val;
          });
          if (isTimesPage) needWorshipTimes = true;
          break;
        }
        case "manifestHashes": {
          const stored = readStoredManifestHashes();
          manifestHashesHydratedFromStorage = true;
          state.manifestHashes = { ...stored };
          break;
        }
      }
    } catch {}
  }

  // Coalesced UI refresh pass (each active view renders at most once per animation frame)
  if (needLocationUI) {
    try { syncLocationUI(); } catch {}
  }
  if (needQiblaUI) {
    try { refreshQiblaLocationUI(); } catch {}
  }
  if (needAlertPrefsUI) {
    try { if (typeof coreHooks.syncAlertPrefsUI === "function") coreHooks.syncAlertPrefsUI(); } catch {}
    try { if (typeof syncNotifBtn === "function") syncNotifBtn(); } catch {}
  }
  if (needWorshipTimes) {
    try { renderWorshipTimes(); } catch {}
  } else if (needWorshipProgress) {
    try { refreshWorshipProgressUI(); } catch {}
  }
  if (needTrackerTab) {
    try { renderTrackerTab(); } catch {}
  } else {
    if (needTrackerQada) {
      try {
        if (typeof lazyHooks.renderTrackerQada === "function") lazyHooks.renderTrackerQada();
        else renderTrackerTab();
      } catch {}
    }
    if (needTasbihUI) {
      try { renderTasbihUI(); } catch {}
    }
  }
  if (needLibraryTab) {
    try { renderLibraryTab(); } catch {}
  }
  if (needCalendar) {
    try { renderCalendar(); } catch {}
  }
  if (needDayOccasions) {
    try { renderDayOccasions(); } catch {}
    try {
      if (domains.includes("collections")) {
        if (typeof coreHooks.renderSearchCategories === "function") coreHooks.renderSearchCategories();
        if ($("#globalSearchGrid") && typeof coreHooks.renderGlobalSearchResults === "function") {
          coreHooks.renderGlobalSearchResults({ announce: false });
        }
      }
    } catch {}
  }
  if (needReaderSaveBtn && state.activeReader && state.activeReader.item) {
    try { syncReaderSaveButton(state.activeReader.item); } catch {}
  }

  return domains;
}

function scheduleCrossTabSyncFlush() {
  if (crossTabSyncRafId !== null || crossTabSyncTimerId !== null) return;
  const run = () => {
    flushCrossTabSyncDomains();
  };
  const isHidden = typeof document !== "undefined" && Boolean(document.hidden);
  if (!isHidden && typeof requestAnimationFrame === "function") {
    crossTabSyncRafId = requestAnimationFrame(run);
    // Safety net for background/occluded windows where browsers throttle rAF
    crossTabSyncTimerId = setTimeout(run, 100);
  } else {
    crossTabSyncTimerId = setTimeout(run, 0);
  }
}

function handleCrossTabStorageEvent(event) {
  if (!event) return false;
  try {
    if (event.storageArea && typeof localStorage !== "undefined" && event.storageArea !== localStorage) {
      return false;
    }
  } catch {}
  if (event.key === null) {
    captureObservedStorageSnapshot();
    for (const domain of ALL_SYNC_DOMAINS) {
      pendingSyncDomains.add(domain);
    }
    scheduleCrossTabSyncFlush();
    return true;
  }
  const domain = Object.prototype.hasOwnProperty.call(SYNCED_STORAGE_KEY_DOMAINS, event.key)
    ? SYNCED_STORAGE_KEY_DOMAINS[event.key]
    : null;
  if (!domain) return false;
  observedStorageRaw.set(event.key, safeGetStorageItem(event.key));
  pendingSyncDomains.add(domain);
  scheduleCrossTabSyncFlush();
  return true;
}

function reconcileStorageChangesOnVisible() {
  const changedDomains = [];
  for (const key of SYNCED_STORAGE_KEYS) {
    const prevRaw = observedStorageRaw.has(key) ? observedStorageRaw.get(key) : null;
    const nextRaw = safeGetStorageItem(key);
    if (nextRaw !== prevRaw) {
      observedStorageRaw.set(key, nextRaw);
      const domain = SYNCED_STORAGE_KEY_DOMAINS[key];
      if (domain) {
        pendingSyncDomains.add(domain);
        if (!changedDomains.includes(domain)) changedDomains.push(domain);
      }
    }
  }
  if (pendingSyncDomains.size > 0) {
    scheduleCrossTabSyncFlush();
  }
  return changedDomains;
}

function bootPage(pageConfig = {}) {
  activePageConfig = pageConfig;
  const runInit = () => {
    const page = pageConfig.pageId || getCurrentPageId();
    state.activeTab = page;
    if (page === "settings") {
      syncSettingsReturnLinks();
    } else {
      recordSettingsReturnOrigin(page);
    }
    state.calcSettings = readCalcSettings();
    loadReaderPrefs();
    loadHijriDate();
    loadCatalogInBackground(pageConfig.catalogNeeds);
    loadWorshipHistory();
    if (typeof loadQadaLedger === "function") loadQadaLedger();
    loadTasbihState();
    if (typeof pageConfig.onBeforeRender === "function") {
      pageConfig.onBeforeRender();
    }
    if (typeof pageConfig.onRender === "function") {
      pageConfig.onRender();
    } else {
      ensureTabRendered(page);
    }
    syncLocationUI();
    if (typeof syncTasbihFabVisibility === "function") syncTasbihFabVisibility();
    if (!HIJRI_INTL.supported) loadHijriMonthsTable();
    if (state.locationNeedsMigration) ensureCitiesLoaded();
    if (typeof pageConfig.onAfterBoot === "function") {
      pageConfig.onAfterBoot();
    }
    captureObservedStorageSnapshot();
    if (typeof window !== "undefined" && typeof window.addEventListener === "function" && !crossTabStorageListenerBound) {
      crossTabStorageListenerBound = true;
      window.addEventListener("storage", handleCrossTabStorageEvent);
    }
    scheduleNextSunsetRollover();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        reconcileStorageChangesOnVisible();
        syncHijriRollover();
        scheduleNextSunsetRollover();
        if (typeof pageConfig.onVisible === "function") pageConfig.onVisible();
        const rv = $("#readerView");
        if (rv && !rv.hidden && state.readerKeepAwake) {
          acquireReaderWakeLock();
        }
      } else {
        flushPendingTasbihPersistence();
        captureObservedStorageSnapshot();
        if (typeof pageConfig.onHidden === "function") pageConfig.onHidden();
        pauseReaderAutoScroll("hidden");
        releaseReaderWakeLock();
      }
    });
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pagehide", () => {
        flushPendingTasbihPersistence();
      });
      window.addEventListener("pageshow", event => {
        if (event && event.persisted) {
          reconcileStorageChangesOnVisible();
        }
        syncHijriRollover();
        if ((event && event.persisted) || sunsetRolloverTimerId === null) {
          scheduleNextSunsetRollover();
        }
        if (event && event.persisted && typeof pageConfig.onVisible === "function") {
          pageConfig.onVisible();
        }
      });
    }
  };

  if (typeof document !== "undefined") {
    if ($("#qiblaBtn")) {
      $("#qiblaBtn").onclick = () => openQiblaDialog({ triggerEl: $("#qiblaBtn") });
    }
    if ($("#tasbihFab")) {
      $("#tasbihFab").onclick = () => {
        if (pageConfig.pageId === "tracker" || document.body?.dataset?.page === "tracker" || state.activeTab === "tracker") {
          openTasbihInTracker();
        } else {
          openTasbihModal({ triggerEl: $("#tasbihFab") });
        }
      };
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", runInit, { once: true });
    } else {
      runInit();
    }
  }
}

/* ─── Guarded Lazy ES Module Loaders ─── */
const _lazyModulePromises = Object.create(null);

function _loadLazyModule(key, importer) {
  if (!_lazyModulePromises[key]) {
    _lazyModulePromises[key] = Promise.resolve().then(importer).catch(err => {
      delete _lazyModulePromises[key];
      throw err;
    });
  }
  return _lazyModulePromises[key];
}

function loadLocationHubModule() { return _loadLazyModule("location-hub", () => import("./location-hub.js")); }
function loadLocationIpModule() { return _loadLazyModule("location-ip", () => import("./location-ip.js")); }
function loadQiblaModule() { return _loadLazyModule("qibla", () => import("./qibla.js")); }
function loadReaderModule() { return _loadLazyModule("reader", () => import("./reader.js")); }
function loadTrackerTasbihModule() { return _loadLazyModule("tracker-tasbih", () => import("./tracker-tasbih.js")); }
function loadBackupModule() { return _loadLazyModule("backup", () => import("./backup.js")); }

async function openLocationCalcHub(triggerEl, initialTab = "location") {
  const mod = await loadLocationHubModule();
  return mod.openLocationCalcHub(triggerEl, initialTab);
}
async function openLocationModal(triggerEl, options = {}) {
  const mod = await loadLocationHubModule();
  return mod.openLocationModal(triggerEl, options);
}
async function openCalcSettingsModal(triggerEl, options = {}) {
  const mod = await loadLocationHubModule();
  return mod.openCalcSettingsModal(triggerEl, options);
}
async function ensureCitiesLoaded() {
  const mod = await loadLocationHubModule();
  return mod.ensureCitiesLoaded();
}
async function requestGPS(manual = false, options = {}) {
  const mod = await loadLocationHubModule();
  return mod.requestGPS(manual, options);
}
function autoDetectLocationByIpIfUnset(options = {}) {
  if (!state.location || state.location.source !== "default") return Promise.resolve(null);
  if (state.onlineGeocodingEnabled === false) return Promise.resolve(null);
  return loadLocationIpModule().then(mod => mod.autoDetectLocationByIpIfUnset(options));
}
function cancelPendingNominatimSearch() { return lazyHooks.cancelPendingNominatimSearch?.(); }
function clearActiveCalcDraftReader() { return lazyHooks.clearActiveCalcDraftReader?.(); }
function clearCalcSettingsDraft() { return lazyHooks.clearCalcSettingsDraft?.(); }

function openQiblaDialog(opts = {}) {
  let permissionPromise = opts && opts.permissionPromise ? opts.permissionPromise : null;
  if (
    !permissionPromise &&
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof DeviceOrientationEvent.requestPermission === "function"
  ) {
    try {
      permissionPromise = Promise.resolve(DeviceOrientationEvent.requestPermission()).then(
        result => ({ ok: true, result }),
        error => ({ ok: false, error })
      );
    } catch (error) {
      permissionPromise = Promise.resolve({ ok: false, error });
    }
  }
  const nextOpts = permissionPromise ? { ...opts, permissionPromise } : opts;
  return loadQiblaModule().then(mod => mod.openQiblaDialog(nextOpts));
}
function stopQiblaCompass() { return lazyHooks.stopQiblaCompass?.(); }
function refreshQiblaLocationUI() { return lazyHooks.refreshQiblaLocationUI?.(); }

async function openItemReader(it, opts = {}) {
  const mod = await loadReaderModule();
  return mod.openItemReader(it, opts);
}
function syncReaderSaveButton(item) { return lazyHooks.syncReaderSaveButton?.(item); }
function closeReaderTypoPopover(restoreFocus = false) { return lazyHooks.closeReaderTypoPopover?.(restoreFocus); }
function closeReaderGuideSheet(restoreFocus = true) { return lazyHooks.closeReaderGuideSheet?.(restoreFocus); }
function closeReaderCollectionSheet(restoreFocus = true) { return lazyHooks.closeReaderCollectionSheet?.(restoreFocus); }
function closeReader(opts = {}) { return lazyHooks.closeReader?.(opts); }
function syncReciteDockUI() { return lazyHooks.syncReciteDockUI?.(); }
function acquireReaderWakeLock() { return lazyHooks.acquireReaderWakeLock?.(); }
function releaseReaderWakeLock() { return lazyHooks.releaseReaderWakeLock?.(); }
function pauseReaderAutoScroll(reason) { return lazyHooks.pauseReaderAutoScroll?.(reason); }

async function openTasbihModal(opts = {}) {
  const mod = await loadTrackerTasbihModule();
  return mod.openTasbihModal(opts);
}
function closeTasbihModal() { return lazyHooks.closeTasbihModal?.(); }
async function openTasbihInTracker(presetId) {
  const mod = await loadTrackerTasbihModule();
  return mod.openTasbihInTracker(presetId);
}
async function openQadaModal(opts = {}) {
  const mod = await loadTrackerTasbihModule();
  return mod.openQadaModal(opts);
}
function loadQadaLedger() { return lazyHooks.loadQadaLedger?.(); }
function renderTasbihUI() { return lazyHooks.renderTasbihUI?.(); }
function renderTrackerChecklist(now) { return lazyHooks.renderTrackerChecklist?.(now); }
function renderTrackerTab() {
  if (typeof lazyHooks.renderTrackerTab === "function") {
    return lazyHooks.renderTrackerTab();
  }
  return loadTrackerTasbihModule().then(mod => {
    if (typeof mod.loadQadaLedger === "function") mod.loadQadaLedger();
    return mod.renderTrackerTab();
  });
}

async function openBackupModal(triggerEl = null, options = {}) {
  const mod = await loadBackupModule();
  return mod.openBackupModal(triggerEl, options);
}
async function exportBackupToFile(now = new Date()) {
  const mod = await loadBackupModule();
  return mod.exportBackupToFile(now);
}

Object.assign(coreHooks, {
  toast,
  loadProgressStore,
  loadHijriDate,
  validateManualCoords,
  findNearestCity,
  indexCitiesCatalog,
  filterCities,
  getLocationPillText,
  getLocationSourceLabel,
  formatApproxCoords,
  writeUnifiedLocationSettings,
  persistLocation,
  syncLocationUI,
  migrateLegacyLocationIfNeeded,
  fmtTime,
  cloneDefaultCalcSettings,
  parseCalcNumber,
  clampAngle,
  clampOffset,
  normalizeCalcSettings,
  getCalcMethodMeta,
  getCalcSettingsKey,
  isCalcDraftDirty,
  handleCalcDirtyNavigationAttempt,
  applyCalcSettingsUpdate,
  normArSearch,
  escapeHtml,
  showModal,
  resetSharedModalState,
  closeModal,
  isManifestFileStale,
  recordManifestFileHash,
  matchesAllTokens,
  closeHeaderPopovers,
  getHijriDateKey,
  getItemProgress,
  isStructuralNote,
  hasArabicText,
  getItemDesc,
  getItemSteps,
  shouldIncludeWuduForItem,
  getAccordionItems,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncModalProgressUI,
  bindModalChecklistHandlers,
  setBackgroundInert,
  isAnyOverlayOpen,
  cancelModalRequest,
  fetchItemDetail,
  renderProvenanceHtml,
  renderTimingSummaryHtml,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  syncTypographyControlsUI,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  stepReaderFontSize,
  isItemInAnyCollection,
  createCollection,
  toggleItemInCollection,
  getItemReadingTextLength,
  recordReadingProgress,
  getSavedReadingProgress,
  recordRecentRead,
  ensureCitationsLoaded,
  dismissToast,
  addHijriDays,
  addHijriDateKeyDays,
  parseHijriDateKey,
  formatHijriDateAr,
  hijriToGregorian,
  isLegacyGregorianDateKey,
  isValidHijriDateKey,
  isValidDateObj,
  resolveHijriDate,
  toggleItemCompleteAll,
  getCompletionAriaLabel,
  buildAccessibleButtonLabel,
  getIslamicDayKey,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  getWorshipDayObligatoryCount,
  computeWorshipStreaks,
  resetWorshipHistory,
  syncProgressViews,
  applyTheme,
  applyContrast,
  syncAlertPrefsUI,
  mergeStationRecord,
  migrateLegacyDailyLogKeys,
  pruneDailyLog,
  loadDailyLog,
  mergeWorshipDayEntries,
  migrateLegacyWorshipHistoryKeys,
  pruneWorshipHistory,
  loadWorshipHistory,
  readCalcSettings,
  clampReaderFontSize,
  normalizeReaderLineHeight,
  normalizeBookmarksList,
  normalizeCollectionsStore,
  pruneReadingProgressMap,
  loadReaderPrefs,
  CALC_SETTINGS_VERSION,
  CALC_ANGLE_MIN,
  CALC_ANGLE_MAX,
  CALC_OFFSET_MIN,
  CALC_OFFSET_MAX,
  CALC_METHODS,
  HIGH_LATITUDE_RULES,
  ASR_MADHABS,
  PRAYER_ADJUSTMENT_FIELDS,
  DEFAULT_CALC_SETTINGS,
  dayMatchCache,
  itemDetailCache,
  renderTasbihUI,
  renderTrackerTab,
  openBackupModal,
  syncReaderSourceButton,
  closeReaderSourcePopover,
  toggleReaderSourcePopover,
  normalizeReaderAutoScrollSpeed,
  getReaderAutoScrollSpeedIndex,
  getReaderAutoScrollSpeedLabel,
  isWakeLockSupported,
  applyReaderKeepAwake,
  applyReaderAutoScrollSpeed,
  stepReaderAutoScrollSpeed,
  exportBackupToFile
});

// Safe no-op defaults for page-scoped hooks (overridden by owning page modules)
const _noop = () => {};
if (typeof coreHooks.invalidateWorshipCache !== "function") {
  coreHooks.invalidateWorshipCache = () => {
    invalidateSunsetBoundaryCache();
  };
}
for (const k of [
  "renderWorshipTimes",
  "renderCalendar",
  "renderDayOccasions",
  "renderLibraryTab",
  "renderOfflineLibraryCard",
  "refreshOfflinePackStatus",
  "closeCatModal"
]) {
  if (typeof coreHooks[k] !== "function") coreHooks[k] = _noop;
}
if (!coreHooks.debouncedRenderDayOccasions) {
  coreHooks.debouncedRenderDayOccasions = { cancel: _noop };
}
if (typeof coreHooks.openGlobalSearchModal !== "function") {
  coreHooks.openGlobalSearchModal = openGlobalSearchModal;
}

if (typeof globalThis !== "undefined") {
  globalThis.state = state;
  globalThis.openItemModal = openItemModal;
  globalThis.openItemReader = openItemReader;
  globalThis.requestGPS = requestGPS;
  globalThis.openQiblaDialog = openQiblaDialog;
  globalThis.openLocationModal = openLocationModal;
  globalThis.openCalcSettingsModal = openCalcSettingsModal;
  globalThis.openBackupModal = openBackupModal;
  globalThis.openTasbihModal = openTasbihModal;
  globalThis.openQadaModal = openQadaModal;
  globalThis.openGlobalSearchModal = openGlobalSearchModal;
}

export {
  bootPage,
  dayMatchCache,
  itemDetailCache,
  bodySearchIndexCache,
  toast,
  dismissToast,
  applyTheme,
  applyContrast,
  closeHeaderPopovers,
  syncNotifBtn,
  handleNotifBtnClick,
  handleNotifDisableClick,
  handleNotifEnableClick,
  formatApproxCoords,
  syncAlertPrefsUI,
  monthLen,
  addHijriDays,
  addHijriDateKeyDays,
  parseHijriDateKey,
  formatHijriDateAr,
  hijriToGregorian,
  getHijriDateKey,
  normalizeHijriOffset,
  openHijriAdjustModal,
  setHijriOffset,
  computeAutoHijriDate,
  getIslamicDayContext,
  getIslamicDayKey,
  getActiveTimeZone,
  syncHijriRollover,
  getItemProgress,
  getDateCompletedCount,
  toggleItemCompleteAll,
  renderProgressBadgeHtml,
  getCompletionAriaLabel,
  buildAccessibleButtonLabel,
  fmtTime,
  fmtCountdown,
  normAr,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  precomputeNormFields,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  escapeHtml,
  isPublishablePractice,
  comparePendingOrder,
  hasValidArabicString,
  hasArabicText,
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  isOtherDeedsItem,
  createLibCard,
  renderDataPending,
  getItemSteps,
  shouldIncludeWuduForStation,
  getAccordionItems,
  getItemAccordionCount,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncModalProgressUI,
  syncProgressViews,
  fmtTimeWithSeconds,
  bindModalChecklistHandlers,
  setBackgroundInert,
  isAnyOverlayOpen,
  showModal,
  closeModal,
  resetSharedModalState,
  openItemModal,
  openItemReader,
  openLocationCalcHub,
  openLocationModal,
  openCalcSettingsModal,
  openQiblaDialog,
  openBackupModal,
  autoDetectLocationByIpIfUnset,
  syncLocationUI,
  syncSettingsCalcSummary,
  getCalcMethodMeta,
  applyCalcSettingsUpdate,
  getEffectiveAlertPrefs,
  isIosSafariBrowser,
  playAlertChime,
  playAdhanClip,
  showAdhanBanner,
  hideAdhanBanner,
  stopAdhanPlayback,
  handleAdhanBannerPlayClick,
  getRequiredDetailBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  loadCatalogInBackground,
  loadCatalogManifest,
  readCachedDetailKeysFromIdb,
  readDetailFromIdb,
  readDetailsBatchFromIdb,
  syncDlgSourceButton,
  closeDlgSourcePopover,
  getCitationPendingNoticeText,
  renderProvenanceHtml,
  renderActSourcePopoverHtml,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderPrefs,
  stepReaderFontSize,
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  getItemCollectionIds,
  isItemInAnyCollection,
  syncSettingsReturnLinks,
  normalizeCalcSettings,
  getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS,
  CALC_METHODS,
  renderTrackerChecklist,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  pruneWorshipHistory,
  saveWorshipHistory,
  loadWorshipHistory,
  computeWorshipStreaks,
  resetWorshipHistory,
  syncStationToWorshipHistory,
  captureObservedStorageSnapshot,
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
};

