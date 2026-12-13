// Core startup ES module: Worship Times, Hijri Header, Calendar, Modal Detail Loader, IndexedDB & Lazy Loaders.
// @stitch-module-header-start
import AstroEngine from "./astro-engine.js";
import PrayerTiming from "./prayer-timing.js";
import WorshipSchedule from "./worship-schedule.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
  HIJRI_CONFIG,
  HIJRI_MONTHS,
  DOW_NAMES,
  WUDU_STEPS,
  PROGRESS_KEY,
  LEGACY_COMPLETIONS_KEY,
  PROGRESS_MAX_DAYS,
  DAILY_LOG_KEY,
  DAILY_LOG_MAX_DAYS,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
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
  FIRED_ALERTS_KEY,
  ALERT_PREFS_KEY,
  ADHAN_AUDIO_CACHE,
  ALERT_CATCHUP_MS,
  ADHAN_CLIPS,
  isAdhanClipMode,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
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
  parseSavedLocationRecord,
  readSavedLocation,
  WORSHIP_TOGGLES,
  TIMER_FILTER_DEFS,
  saveTimerFilters,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  normalizeTasbihState,
  loadTasbihState,
  buildTasbihLaunchButtonsHtml
} from "./state.js";
const GEOCODE_CACHE_KEY = "mafatih_geocode_cache_v1";
// @stitch-module-header-end

// @stitch-chunk:01
/* Auto-hiding Tasbih FAB on Downward Scroll & Input Focus */
const FAB_SCROLL_DELTA = 12;
let fabLastScrollY = typeof window !== "undefined" ? Math.max(0, window.scrollY || 0) : 0;
let fabScrollTicking = false;
let tasbihFabInputFocused = false;

function isTextInputElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = (el.type || "text").toLowerCase();
  return !["checkbox", "radio", "button", "submit", "reset", "range", "file", "color", "hidden"].includes(type);
}

function updateTasbihFabOnScroll() {
  fabScrollTicking = false;
  const y = Math.max(0, window.scrollY || 0);
  const fab = $("#tasbihFab");
  if (!fab || fab.hidden) {
    fabLastScrollY = y;
    return;
  }
  if (y <= FAB_SCROLL_DELTA) {
    fab.classList.remove("is-scroll-hidden");
    fabLastScrollY = y;
    return;
  }
  const delta = y - fabLastScrollY;
  if (delta > FAB_SCROLL_DELTA) {
    fab.classList.add("is-scroll-hidden");
    fabLastScrollY = y;
  } else if (delta < -FAB_SCROLL_DELTA) {
    fab.classList.remove("is-scroll-hidden");
    fabLastScrollY = y;
  }
}

if (typeof addEventListener === "function") addEventListener("scroll", () => {
  if (!fabScrollTicking) {
    fabScrollTicking = true;
    requestAnimationFrame(updateTasbihFabOnScroll);
  }
}, { passive: true });

if (typeof document !== "undefined") document.addEventListener("focusin", e => {
  if (isTextInputElement(e.target)) {
    tasbihFabInputFocused = true;
    if (typeof syncTasbihFabVisibility === "function") syncTasbihFabVisibility();
  }
});

if (typeof document !== "undefined") document.addEventListener("focusout", e => {
  if (isTextInputElement(e.target)) {
    tasbihFabInputFocused = isTextInputElement(e.relatedTarget);
    if (typeof syncTasbihFabVisibility === "function") {
      syncTasbihFabVisibility({ inputFocused: tasbihFabInputFocused });
    }
  }
});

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
  const opts = variantOrOptions && typeof variantOrOptions === "object"
    ? variantOrOptions
    : { variant: variantOrOptions };
  const variant = opts.variant || "success";
  const iconName = variant === "error" || variant === "warn"
    ? "error"
    : variant === "info"
      ? "info"
      : "check_circle";
  setSvgIcon($("#snackIcon"), iconName);
  $("#snackMsg").textContent = msg;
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
  $("#snack").hidden = false;
  clearTimeout(toast._t);
  const duration = Number.isFinite(opts.duration) ? opts.duration : (hasAction ? 6000 : 2600);
  toast._t = setTimeout(() => { dismissToast(); }, duration);
}

/* Theme & High-Contrast Mode */
function applyTheme(t) {
  const mode = t === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  if ($("#themeMeta")) $("#themeMeta").content = mode === "dark" ? "#0F1512" : "#F5FBF8";
  const settingsToggle = $("#settingsThemeToggle");
  if (settingsToggle) settingsToggle.checked = mode === "dark";
  try { localStorage.setItem("mafatih_theme", mode); } catch {}
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") applyTheme(localStorage.getItem("mafatih_theme") || "light");
if ($("#settingsThemeToggle")) {
  $("#settingsThemeToggle").onchange = e => {
    const next = e.target.checked ? "dark" : "light";
    applyTheme(next);
    announceStatus(next === "dark" ? "تم تفعيل المظهر الداكن" : "تم تفعيل المظهر الفاتح");
  };
}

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
if ($("#settingsContrastToggle")) {
  $("#settingsContrastToggle").onchange = e => {
    const next = e.target.checked ? "high" : "normal";
    applyContrast(next, true);
    announceStatus(next === "high" ? "تم تفعيل وضع التباين العالي" : "تم إيقاف وضع التباين العالي");
  };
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
  const pop = $("#notifPopover");
  if (pop && typeof pop.querySelectorAll === "function") {
    pop.querySelectorAll("input[data-alert-key]").forEach(input => {
      const key = input.getAttribute("data-alert-key");
      if (key && key in prefs) input.checked = Boolean(prefs[key]);
    });
  }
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

function syncNotifBtn() {
  const btn = $("#notifBtn");
  const icon = $("#notifIcon");
  const badge = $("#notifStateBadge");
  const status = $("#notifStatusText");
  const steps = $("#notifRecoverySteps");
  const defaultLocWarn = $("#notifDefaultLocWarn");
  const enableBtn = $("#notifEnableBtn");
  const isDefaultLoc = Boolean(typeof state !== "undefined" && state.location && state.location.source === "default");
  btn.hidden = false;
  if (typeof syncAlertPrefsUI === "function") syncAlertPrefsUI();

  if (!("Notification" in window)) {
    setSvgIcon(icon, "notifications_off");
    btn.setAttribute("aria-label", "الإشعارات غير مدعومة في هذا المتصفح");
    btn.title = "الإشعارات غير مدعومة";
    badge.textContent = "غير مدعومة";
    badge.className = "pop-badge warn";
    status.textContent = "هذا المتصفح لا يدعم إشعارات الويب لتنبيهات أوقات الصلاة.";
    if (enableBtn) enableBtn.hidden = true;
    if (defaultLocWarn) defaultLocWarn.hidden = true;
    steps.innerHTML = "";
    steps.hidden = true;
    return;
  }

  const perm = Notification.permission;
  if (perm === "granted") {
    setSvgIcon(icon, "notifications_active");
    btn.setAttribute("aria-label", "الإشعارات مفعّلة — عرض الحالة");
    btn.title = "الإشعارات مفعّلة";
    badge.textContent = "مفعّلة";
    badge.className = "pop-badge ok";
    status.textContent = "تنبيهات أوقات الصلاة والأعمال اليومية مفعّلة وستصلك عند دخول كل وقت أثناء بقاء التطبيق مفتوحاً.";
    if (enableBtn) enableBtn.hidden = true;
    if (defaultLocWarn) defaultLocWarn.hidden = !isDefaultLoc;
    steps.innerHTML = "";
    steps.hidden = true;
  } else if (perm === "denied") {
    setSvgIcon(icon, "notifications_off");
    btn.setAttribute("aria-label", "الإشعارات محظورة — عرض خطوات التفعيل");
    btn.title = "الإشعارات محظورة";
    badge.textContent = "محظورة";
    badge.className = "pop-badge warn";
    status.textContent = "تم حظر الإشعارات في المتصفح. لإعادة تفعيلها اتبع الخطوات التالية:";
    if (enableBtn) enableBtn.hidden = true;
    if (defaultLocWarn) defaultLocWarn.hidden = true;
    steps.innerHTML = [
      "اضغط على أيقونة القفل أو إعدادات الموقع بجانب عنوان الصفحة في شريط المتصفح.",
      "افتح قسم «الأذونات» أو «إعدادات الموقع» ثم غيّر خيار «الإشعارات» إلى «سماح».",
      "أعد تحميل الصفحة لتبدأ التنبيهات بالعمل تلقائياً."
    ].map(s => `<li>${s}</li>`).join("");
    steps.hidden = false;
  } else {
    setSvgIcon(icon, "notifications");
    btn.setAttribute("aria-label", "تفعيل الإشعارات");
    btn.title = "تفعيل الإشعارات";
    badge.textContent = "غير مفعّلة";
    badge.className = "pop-badge";
    status.textContent = "خصّص تنبيهات الصلوات وصوت الإشعار أدناه، ثم اضغط «تفعيل الإشعارات» للسماح بها أثناء بقاء التطبيق مفتوحاً.";
    if (enableBtn) enableBtn.hidden = false;
    if (defaultLocWarn) defaultLocWarn.hidden = true;
    steps.innerHTML = "";
    steps.hidden = true;
  }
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
const notifEnableBtnEl = $("#notifEnableBtn");
if (notifEnableBtnEl) {
  notifEnableBtnEl.onclick = async e => {
    e.stopPropagation();
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    if (!("Notification" in window)) {
      toast("هذا المتصفح لا يدعم إشعارات الويب.", "error");
      syncNotifBtn();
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
          : "تم تفعيل الإشعارات (تعمل التنبيهات أثناء بقاء التطبيق مفتوحاً)",
        isDefaultLoc ? "warn" : "success"
      );
      const now = new Date();
      const coreStations = worshipCache.coreStations || (state.stations || []).filter(s => s.isCore);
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
  };
}
const notifPopoverEl = $("#notifPopover");
if (notifPopoverEl) {
  notifPopoverEl.querySelectorAll("input[data-alert-key]").forEach(input => {
    input.onchange = () => {
      const key = input.getAttribute("data-alert-key");
      if (!key) return;
      state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), [key]: input.checked });
      const now = new Date();
      const coreStations = worshipCache.coreStations || (state.stations || []).filter(s => s.isCore);
      if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {
        scheduleNextStationAlert(now, coreStations);
        syncScheduleToServiceWorker(now, coreStations, true);
      }
    };
  });
}
const alertPreOffsetSelectEl = $("#alertPreOffsetSelect");
if (alertPreOffsetSelectEl) {
  alertPreOffsetSelectEl.onchange = () => {
    const mins = Number(alertPreOffsetSelectEl.value);
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), preAlertMinutes: mins });
    const now = new Date();
    const coreStations = worshipCache.coreStations || (state.stations || []).filter(s => s.isCore);
    if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {
      scheduleNextStationAlert(now, coreStations);
      syncScheduleToServiceWorker(now, coreStations, true);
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
    const clipId = adhanBannerPlayBtnEl.dataset.clipId || normalizeAlertPrefs(state.alertPrefs).soundMode;
    const label = adhanBannerPlayBtnEl.dataset.stationName || "";
    if (typeof playAdhanClip === "function") {
      playAdhanClip(clipId, { fromUserGesture: true, stationName: label });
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
if ($("#notifBtn")) $("#notifBtn").onclick = e => {
  e.stopPropagation();
  syncNotifBtn();
  toggleHeaderPopover("notifPopover", "notifBtn");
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

function getSunsetRollover(now = new Date()) {
  const baseTimes = typeof getCachedBaseTimes === "function"
    ? getCachedBaseTimes(now).baseTimes
    : (typeof getBaseTimes === "function" ? getBaseTimes(now) : null);
  const boundary = getSunsetBoundaryTime(baseTimes);
  return boundary && now >= boundary ? 1 : 0;
}

function getMaghribRollover(now = new Date()) {
  return getSunsetRollover(now);
}

function getIslamicDayContext(now = new Date(), timesOverride = null) {
  const ref = now instanceof Date ? now : new Date(now);
  let pt = timesOverride && timesOverride.pt ? timesOverride.pt : null;
  let prevPt = timesOverride && timesOverride.prevPt ? timesOverride.prevPt : null;
  let nextPt = timesOverride && timesOverride.nextPt ? timesOverride.nextPt : null;

  if (!pt) {
    if (typeof getCachedBaseTimes === "function") {
      const cached = getCachedBaseTimes(ref);
      pt = cached && cached.baseTimes ? cached.baseTimes.pt : null;
      if (!prevPt && cached && cached.prevBaseTimes) prevPt = cached.prevBaseTimes.pt;
      if (!nextPt && cached && cached.nextBaseTimes) nextPt = cached.nextBaseTimes.pt;
    } else if (typeof getBaseTimes === "function") {
      const base = getBaseTimes(ref);
      pt = base && base.pt ? base.pt : base;
    }
  }

  let phaseCtx;
  if (typeof WorshipSchedule !== "undefined" && WorshipSchedule && typeof WorshipSchedule.resolveIslamicDayContext === "function") {
    phaseCtx = WorshipSchedule.resolveIslamicDayContext({ now: ref, pt, prevPt, nextPt });
  } else {
    const boundary = getSunsetBoundaryTime(pt);
    const sunsetRolled = Boolean(boundary && ref >= boundary);
    const rollover = sunsetRolled ? 1 : 0;
    const hasFajr = Boolean(pt && pt.fajr && typeof pt.fajr.getTime === "function" && !Number.isNaN(pt.fajr.getTime()));
    const isPreFajr = !sunsetRolled && hasFajr && ref < pt.fajr;
    const solarPhase = (sunsetRolled || isPreFajr) ? "night" : "day";
    const shiftedGreg = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + rollover);
    const islamicDow = shiftedGreg.getDay();
    let nightStart = null;
    let nightEnd = null;
    if (isPreFajr) {
      nightStart = getSunsetBoundaryTime(prevPt) || (boundary ? new Date(boundary.getTime() - 86400000) : null);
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
      shiftedGreg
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
    shiftedGreg
  } = phaseCtx;

  const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
    ? state.hijriOffset
    : 0;
  const autoHijri = typeof computeAutoHijriDate === "function"
    ? computeAutoHijriDate(ref, rollover)
    : null;
  const hijriDate = autoHijri
    ? addHijriDays(autoHijri, offset)
    : ((typeof state !== "undefined" && state && state.hijri) ? state.hijri : null);
  const hijriKey = hijriDate ? getHijriDateKey(hijriDate) : "";
  const y = shiftedGreg.getFullYear();
  const m = String(shiftedGreg.getMonth() + 1).padStart(2, "0");
  const d = String(shiftedGreg.getDate()).padStart(2, "0");
  const gregKey = `${y}-${m}-${d}`;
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
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + afterSunset + dayOffset);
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

function getDateCompletedCount(dateKey) {
  const key = resolveCanonicalProgressDateKey(dateKey);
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

function getCompletionAriaLabel(name, done) {
  return done ? `إلغاء إكمال «${name}»` : `تحديد «${name}» كمكتمل`;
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
function getLocalDateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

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
  return getLocalDateKey(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + rollover));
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
  const out = {};
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  Object.keys(rawLog).forEach(rawKey => {
    const dayObj = rawLog[rawKey];
    if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
      if (!targetKey) return;
    }
    if (!out[targetKey]) out[targetKey] = {};
    Object.keys(dayObj).forEach(stId => {
      const merged = mergeStationRecord(out[targetKey][stId], dayObj[stId]);
      if (merged) out[targetKey][stId] = merged;
    });
  });
  return out;
}

function pruneDailyLog(log, now) {
  if (!log || typeof log !== "object") return {};
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const cutoffKey = todayHijri && typeof addHijriDays === "function"
    ? getHijriDateKey(addHijriDays(todayHijri, -DAILY_LOG_MAX_DAYS))
    : "";
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const cleaned = {};
  Object.keys(log)
    .filter(k => validKeyFn(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const dayObj = log[dateKey];
      if (!dayObj || typeof dayObj !== "object") return;
      const nextDay = {};
      Object.keys(dayObj).forEach(stId => {
        const norm = mergeStationRecord(null, dayObj[stId]);
        if (norm) nextDay[stId] = norm;
      });
      if (Object.keys(nextDay).length > 0) {
        cleaned[dateKey] = nextDay;
      }
    });
  return cleaned;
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

function getDailyStationProgress(dateKey, stationId) {
  return getProgressRecord(dateKey, stationId);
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
  if (!rawDay || typeof rawDay !== "object") return null;
  const stations = {};
  const srcStations = (rawDay.stations && typeof rawDay.stations === "object") ? rawDay.stations : rawDay;
  Object.keys(srcStations).forEach(stId => {
    if (stId === "stations" || stId === "dhikrTotal" || stId === "tasbihSessions" || stId === "prayers") return;
    const norm = mergeStationRecord(null, srcStations[stId]);
    if (norm) stations[stId] = norm;
  });
  if (rawDay.prayers && typeof rawDay.prayers === "object") {
    Object.keys(rawDay.prayers).forEach(pid => {
      if (rawDay.prayers[pid] && !stations[pid]) {
        stations[pid] = { done: true, steps: [] };
      }
    });
  }
  const dhikrTotal = Number.isInteger(rawDay.dhikrTotal) && rawDay.dhikrTotal > 0 ? rawDay.dhikrTotal : 0;
  const tasbihSessions = Number.isInteger(rawDay.tasbihSessions) && rawDay.tasbihSessions > 0 ? rawDay.tasbihSessions : 0;
  if (Object.keys(stations).length === 0 && dhikrTotal === 0 && tasbihSessions === 0) return null;
  return { stations, dhikrTotal, tasbihSessions };
}

function mergeWorshipDayEntries(existing, incoming) {
  const a = normalizeWorshipDayEntry(existing);
  const b = normalizeWorshipDayEntry(incoming);
  if (!a) return b;
  if (!b) return a;
  const stations = {};
  const allIds = new Set([...Object.keys(a.stations), ...Object.keys(b.stations)]);
  allIds.forEach(stId => {
    const merged = mergeStationRecord(a.stations[stId], b.stations[stId]);
    if (merged) stations[stId] = merged;
  });
  return {
    stations,
    dhikrTotal: Math.max(a.dhikrTotal, b.dhikrTotal),
    tasbihSessions: Math.max(a.tasbihSessions, b.tasbihSessions)
  };
}

function migrateLegacyWorshipHistoryKeys(rawHistory) {
  if (!rawHistory || typeof rawHistory !== "object" || Array.isArray(rawHistory)) return {};
  const out = {};
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  Object.keys(rawHistory).forEach(rawKey => {
    const norm = normalizeWorshipDayEntry(rawHistory[rawKey]);
    if (!norm) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
      if (!targetKey) return;
    }
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return out;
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

function pruneWorshipHistory(history, now) {
  if (!history || typeof history !== "object") return {};
  const maxDays = getWorshipHistoryMaxDays();
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const cutoffKey = todayHijri && typeof addHijriDays === "function"
    ? getHijriDateKey(addHijriDays(todayHijri, -(maxDays - 1)))
    : "";
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const cleaned = {};
  Object.keys(history)
    .filter(k => validKeyFn(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const norm = normalizeWorshipDayEntry(history[dateKey]);
      if (norm) cleaned[dateKey] = norm;
    });
  return cleaned;
}

function saveWorshipHistory(now) {
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  state.worshipHistory = pruneWorshipHistory(state.worshipHistory, now);
  try {
    localStorage.setItem(getWorshipHistoryKey(), JSON.stringify(state.worshipHistory));
  } catch {}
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
    const dayObj = rawStore[rawKey];
    if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
    }
    if (!targetKey || !validKeyFn(targetKey)) return;
    const srcStations = (dayObj.stations && typeof dayObj.stations === "object" && !Array.isArray(dayObj.stations))
      ? dayObj.stations
      : dayObj;
    Object.keys(srcStations).forEach(stId => {
      if (stId === "stations" || stId === "dhikrTotal" || stId === "tasbihSessions" || stId === "prayers") return;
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
  saveWorshipHistory(now);

  keysToRemove.forEach(storageKey => {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  });
}

function syncStationToWorshipHistory(dateKey, stationId, recordOrNull, now) {
  if (!dateKey || !stationId) return;
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  if (!recordOrNull) {
    if (state.worshipHistory[dateKey]?.stations) {
      delete state.worshipHistory[dateKey].stations[stationId];
      const day = state.worshipHistory[dateKey];
      if (Object.keys(day.stations).length === 0 && !day.dhikrTotal && !day.tasbihSessions) {
        delete state.worshipHistory[dateKey];
      }
    }
  } else {
    if (!state.worshipHistory[dateKey]) {
      state.worshipHistory[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
    }
    state.worshipHistory[dateKey].stations[stationId] = {
      done: Boolean(recordOrNull.done),
      steps: Array.isArray(recordOrNull.steps) ? recordOrNull.steps.slice() : []
    };
  }
  saveWorshipHistory(now);
}

function recordWorshipDhikr(delta = 1, completedSession = false, now) {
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
  saveWorshipHistory(now);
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
  state.worshipHistory = {};
  state.dailyLog = {};
  state.progress = {};
  try {
    localStorage.removeItem(getWorshipHistoryKey());
    localStorage.removeItem(getDailyLogKey());
    localStorage.removeItem(getProgressKey());
    localStorage.removeItem("mafatih_progress");
    localStorage.removeItem(getLegacyCompletionsKey());
  } catch {}
}

function toggleDailyStationCompleteAll(dateKey, stationId, totalSteps, now) {
  return toggleProgressCompleteAll(dateKey, stationId, totalSteps, now);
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

function computeAutoHijriDate(now = new Date(), rolloverOverride = null) {
  const afterSunset = rolloverOverride === 0 || rolloverOverride === 1
    ? rolloverOverride
    : getSunsetRollover(now);
  const adjGreg = new Date(now.getFullYear(), now.getMonth(), now.getDate() + afterSunset);
  if (HIJRI_INTL.supported) {
    const resolved = HIJRI_INTL.fromGregorian(adjGreg.getFullYear(), adjGreg.getMonth() + 1, adjGreg.getDate());
    if (resolved) return resolved;
  }
  const anchor = new Date(HIJRI_CONFIG.anchorGregorian + "T00:00:00");
  const diff = Math.round((adjGreg - anchor) / 86400000);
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
}

function syncHijriDisplay() {
  const label = $("#hijriDateLabel");
  const badge = $("#hijriOffsetBadge");
  const btn = $("#hijriOffsetBtn");
  const resetBtn = $("#hijriBarResetBtn");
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
  if (resetBtn) {
    if (state.hijriOffset !== 0) {
      resetBtn.hidden = false;
    } else if (typeof hideAndMoveFocus === "function") {
      hideAndMoveFocus(resetBtn, btn);
    } else {
      resetBtn.hidden = true;
    }
  }
  if (btn) {
    const offsetSuffix = state.hijriOffset !== 0
      ? ` — إزاحة ${formatHijriOffsetTag(state.hijriOffset)} يوم`
      : " — حساب تلقائي";
    btn.setAttribute("aria-label", `التاريخ الهجري: ${dateText}${offsetSuffix}`);
  }
}

function formatHijriDateAr(h) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year}`;
}

function openHijriAdjustModal(triggerEl = null) {
  resetSharedModalState("hijriDialogOpen");

  let draftOffset = state.hijriOffset;
  const presets = [
    { value: -1, tag: "-1", label: "تأخير يوم" },
    { value: 0, tag: "0", label: "تلقائي" },
    { value: 1, tag: "+1", label: "تقديم يوم" }
  ];

  $("#dlgTitle").textContent = "تعديل التاريخ الهجري (رؤية الهلال)";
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

      <div class="hijri-dlg-meta">
        <div class="hijri-dlg-row">
          <span class="hijri-dlg-row-label">التاريخ التلقائي (بدون إزاحة)</span>
          <span class="hijri-dlg-row-val" id="hijriDlgAutoDate"></span>
        </div>
        <div class="hijri-dlg-row">
          <span class="hijri-dlg-row-label">الإزاحة المفعّلة حالياً</span>
          <span class="hijri-dlg-row-val" id="hijriDlgCurrentOffset"></span>
        </div>
      </div>

      <div>
        <div class="hijri-dlg-sec-title">ضبط سريع لرؤية الهلال</div>
        <div class="hijri-preset-grid" role="group" aria-label="إزاحة رؤية الهلال">
          ${presets.map(p => `
            <button type="button" class="hijri-preset-btn sl" data-hijri-preset="${p.value}" aria-pressed="${String(draftOffset === p.value)}">
              <span class="hijri-preset-tag">${p.tag}</span>
              <span class="hijri-preset-lbl">${p.label}</span>
            </button>
          `).join("")}
        </div>
      </div>

      <div class="hijri-custom-box">
        <div class="hijri-custom-head">
          <label for="hijriCustomOffsetInput">إزاحة مخصصة بالأيام</label>
          <span class="hijri-custom-hint">(${HIJRI_OFFSET_MIN} .. +${HIJRI_OFFSET_MAX})</span>
        </div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" id="hijriCustomDecBtn" aria-label="تأخير يوم واحد">−</button>
          <input type="number" class="calc-input" id="hijriCustomOffsetInput" min="${HIJRI_OFFSET_MIN}" max="${HIJRI_OFFSET_MAX}" step="1" inputmode="numeric" value="${draftOffset}" aria-label="قيمة الإزاحة بالأيام">
          <button type="button" class="calc-step-btn sl" id="hijriCustomIncBtn" aria-label="تقديم يوم واحد">+</button>
        </div>
      </div>

      <p class="hijri-dlg-note">
        ${ic("info", "s16")}
        <span>يُحفظ التعديل كإزاحة نسبية فقط، ويتقدم التاريخ الهجري تلقائياً كل يوم بعد غروب الشمس دون تجميد.</span>
      </p>

      <div class="hijri-dlg-actions">
        <button type="button" class="btn outlined sl" id="hijriDlgResetBtn">
          ${ic("refresh", "s18")}
          <span>إعادة الضبط للتلقائي</span>
        </button>
        <button type="button" class="btn sl" id="hijriDlgApplyBtn">
          ${ic("check", "s18")}
          <span>تطبيق الإزاحة</span>
        </button>
      </div>
    </div>
  `;

  let gregFmt;
  try {
    gregFmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  } catch {
    gregFmt = new Intl.DateTimeFormat("ar-IQ", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }

  const renderPreview = () => {
    const now = new Date();
    const dayCtx = getIslamicDayContext(now);
    const autoDate = dayCtx.autoHijri || computeAutoHijriDate(now);
    const previewDate = addHijriDays(autoDate, draftOffset);
    const gregDate = dayCtx.shiftedGreg;

    const autoEl = $("#hijriDlgAutoDate");
    const curEl = $("#hijriDlgCurrentOffset");
    const prevDateEl = $("#hijriDlgPreviewDate");
    const prevGregEl = $("#hijriDlgPreviewGreg");
    const prevBadgeEl = $("#hijriDlgPreviewBadge");
    const inputEl = $("#hijriCustomOffsetInput");
    const decBtn = $("#hijriCustomDecBtn");
    const incBtn = $("#hijriCustomIncBtn");
    const resetBtn = $("#hijriDlgResetBtn");

    if (autoEl) autoEl.textContent = formatHijriDateAr(autoDate);
    if (curEl) {
      curEl.textContent = state.hijriOffset === 0
        ? "تلقائي (0)"
        : `${formatHijriOffsetTag(state.hijriOffset)} يوم`;
    }
    if (prevDateEl) prevDateEl.textContent = formatHijriDateAr(previewDate);
    if (prevGregEl) {
      const sunsetNote = dayCtx.isAfterSunset ? " (بعد الغروب)" : "";
      prevGregEl.textContent = `${gregFmt.format(gregDate)}${sunsetNote}`;
    }
    if (prevBadgeEl) {
      prevBadgeEl.textContent = draftOffset === 0 ? "تلقائي (0)" : `${formatHijriOffsetTag(draftOffset)} يوم`;
    }
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value = String(draftOffset);
    }
    if (decBtn) decBtn.disabled = draftOffset <= HIJRI_OFFSET_MIN;
    if (incBtn) incBtn.disabled = draftOffset >= HIJRI_OFFSET_MAX;
    if (resetBtn) resetBtn.disabled = state.hijriOffset === 0 && draftOffset === 0;

    $$("#hijriAdjustDialog [data-hijri-preset]").forEach(btn => {
      const val = Number.parseInt(btn.dataset.hijriPreset, 10);
      btn.setAttribute("aria-pressed", String(val === draftOffset));
    });
  };

  $$("#hijriAdjustDialog [data-hijri-preset]").forEach(btn => {
    btn.onclick = () => {
      const val = normalizeHijriOffset(btn.dataset.hijriPreset);
      draftOffset = val;
      setHijriOffset(val);
      renderPreview();
    };
  });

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
      setHijriOffset(0);
      closeModal();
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

if ($("#hijriBarResetBtn")) $("#hijriBarResetBtn").onclick = e => {
  e.stopPropagation();
  setHijriOffset(0);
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
  // Re-key canonical Hijri-keyed worshipHistory store by delta so historical streaks and today's completions remain aligned
  if (delta !== 0) {
    if (typeof shiftHijriWorshipHistoryKeys === "function" && state.worshipHistory) {
      state.worshipHistory = shiftHijriWorshipHistoryKeys(state.worshipHistory, delta);
      if (typeof saveWorshipHistory === "function") saveWorshipHistory();
    }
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
    ? "تمت إعادة التاريخ الهجري إلى الحساب التلقائي"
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
function syncUnconfirmedLocationBanner(loc = state.location) {
  const banner = $("#locUnconfirmedBanner");
  if (!banner) return;
  banner.hidden = !loc || loc.source !== "default";
}

function syncLocationUI() {
  const loc = state.location;
  const pillText = getLocationPillText(loc);
  const fullLabel = loc.countryAr ? `${loc.cityAr}، ${loc.countryAr}` : pillText;

  const settingsLocSummary = $("#settingsLocationSummary");
  if (settingsLocSummary) {
    settingsLocSummary.textContent = fullLabel;
  }

  const refs = worshipRenderState.heroRefs;
  if (refs && refs.locPill && refs.locPillText) {
    refs.locPillText.textContent = pillText;
    refs.locPill.classList.toggle("is-default", loc.source === "default");
    const aria = buildAccessibleButtonLabel([pillText], `الموقع الحالي: ${fullLabel} — اضغط لتغيير الموقع`);
    refs.locPill.setAttribute("aria-label", aria);
    refs.locPill.title = aria;
  }

  syncUnconfirmedLocationBanner(loc);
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
    const curTz = $("#locCurrentTz");
    if (curCity) curCity.textContent = loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText;
    if (curBadge) {
      curBadge.textContent = getLocationSourceLabel(loc.source);
      curBadge.className = "pop-badge" + (loc.source === "default" ? "" : " ok");
    }
    if (curCoords) {
      curCoords.textContent = `${Number(loc.lat).toFixed(4)}, ${Number(loc.lng).toFixed(4)}`;
    }
    if (curTz) {
      curTz.textContent = loc.tz || "";
      curTz.hidden = !loc.tz;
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

// @stitch-chunk:05
const locBannerBrandBtnEl = $("#locBannerBrandBtn");
if (locBannerBrandBtnEl) locBannerBrandBtnEl.onclick = () => openLocationCalcHub(locBannerBrandBtnEl, "location");
const locBannerPickBtnEl = $("#locBannerPickBtn");
if (locBannerPickBtnEl) locBannerPickBtnEl.onclick = () => openLocationCalcHub(locBannerPickBtnEl, "location");
const settingsOpenLocationBtnEl = $("#settingsOpenLocationBtn");
if (settingsOpenLocationBtnEl) settingsOpenLocationBtnEl.onclick = () => openLocationCalcHub(settingsOpenLocationBtnEl, "location");

/* Prayer Time Formatting, Memoization & Builders */
const TIME_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: true });
const TIME_FMT_CACHE = new Map();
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
function fmtTime(d, tzOverride) {
  if (!d || isNaN(d.getTime())) return "--:--";
  const tz = tzOverride !== undefined
    ? tzOverride
    : (typeof state !== "undefined" && state.location && state.location.tz ? state.location.tz : "");
  return getTimeFormatter(tz).format(d);
}
function fmtCountdown(ms) {
  const pos = ms > 0 ? ms : ms + 86400000;
  const hh = String(Math.floor(pos / 3600000)).padStart(2, "0");
  const mm = String(Math.floor((pos % 3600000) / 60000)).padStart(2, "0");
  const ss = String(Math.floor((pos % 60000) / 1000)).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
function addMins(d, m) { return WorshipSchedule.addMins(d, m); }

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

function shiftCalendarDateLocal(date, deltaDays) {
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.shiftCalendarDate === "function") {
    return PrayerTiming.shiftCalendarDate(date, deltaDays);
  }
  const base = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays, 12, 0, 0);
}

function buildCalcParameters(coords, settings) {
  const s = normalizeCalcSettings(settings);
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.buildCalcParameters === "function") {
    return PrayerTiming.buildCalcParameters(coords, s, typeof AstroEngine !== "undefined" ? AstroEngine : undefined);
  }
  return AstroEngine.buildParameters(coords, s);
}

function computeAstronomicalNight(nightStart, nightEnd) {
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.computeNightBoundaries === "function") {
    return PrayerTiming.computeNightBoundaries(nightStart, nightEnd);
  }
  return AstroEngine.computeNightBoundaries(nightStart, nightEnd);
}

function getBaseTimes(now, settingsOverride) {
  const coords = { lat: state.coords.lat, lng: state.coords.lng };
  const activeSettings = settingsOverride || (typeof state !== "undefined" && state.calcSettings) || DEFAULT_CALC_SETTINGS;
  const params = buildCalcParameters(coords, activeSettings);
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.computePrayerTimes === "function") {
    return PrayerTiming.computePrayerTimes(coords, now, activeSettings, {
      engine: typeof AstroEngine !== "undefined" ? AstroEngine : undefined,
      params
    });
  }
  const schedule = AstroEngine.computeDaySchedule(coords, now, params);
  return {
    ...schedule,
    prevSunnah: schedule.ongoingNight
  };
}

const worshipCache = {
  baseKey: null,
  baseTimes: null,
  nextBaseTimes: null,
  prevBaseTimes: null,
  key: null,
  stations: null,
  coreStations: null,
  alertSpecials: null,
  groupedMafatih: null,
  anytimeDeeds: null
};

function invalidateWorshipCache() {
  worshipCache.baseKey = null;
  worshipCache.baseTimes = null;
  worshipCache.nextBaseTimes = null;
  worshipCache.prevBaseTimes = null;
  worshipCache.key = null;
  worshipCache.stations = null;
  worshipCache.coreStations = null;
  worshipCache.alertSpecials = null;
  worshipCache.groupedMafatih = null;
  worshipCache.anytimeDeeds = null;
}

function getCachedBaseTimes(now) {
  const dateStr = now.toDateString();
  const coordsKey = `${state.coords.lat},${state.coords.lng}`;
  const calcKey = getCalcSettingsKey(typeof state !== "undefined" ? state.calcSettings : null);
  const baseKey = `${dateStr}|${coordsKey}|${calcKey}`;
  if (worshipCache.baseKey !== baseKey || !worshipCache.baseTimes) {
    worshipCache.baseKey = baseKey;
    worshipCache.baseTimes = getBaseTimes(now);
    worshipCache.nextBaseTimes = null;
    worshipCache.prevBaseTimes = null;
  }
  const baseTimes = worshipCache.baseTimes;
  const pt = baseTimes && baseTimes.pt;
  const boundary = pt && pt.sunset && typeof pt.sunset.getTime === "function" && !Number.isNaN(pt.sunset.getTime())
    ? pt.sunset
    : (pt && pt.maghrib && typeof pt.maghrib.getTime === "function" && !Number.isNaN(pt.maghrib.getTime()) ? pt.maghrib : null);
  const isAfterSunset = Boolean(boundary && now >= boundary);
  const isPreFajr = !isAfterSunset && Boolean(pt && pt.fajr && typeof pt.fajr.getTime === "function" && !Number.isNaN(pt.fajr.getTime()) && now < pt.fajr);
  if (isAfterSunset && !worshipCache.nextBaseTimes) {
    const nextDay = shiftCalendarDateLocal(now, 1);
    worshipCache.nextBaseTimes = getBaseTimes(nextDay);
  }
  if (isPreFajr && !worshipCache.prevBaseTimes) {
    const prevDay = shiftCalendarDateLocal(now, -1);
    worshipCache.prevBaseTimes = getBaseTimes(prevDay);
  }
  const ongoingSunnah = isPreFajr && worshipCache.prevBaseTimes && worshipCache.prevBaseTimes.pt && pt
    ? computeAstronomicalNight(worshipCache.prevBaseTimes.pt.sunset, pt.fajr)
    : null;
  const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset)) ? state.hijriOffset : 0;
  const autoHijri = typeof computeAutoHijriDate === "function"
    ? computeAutoHijriDate(now, isAfterSunset ? 1 : 0)
    : null;
  const hijriKey = autoHijri && typeof getHijriDateKey === "function"
    ? getHijriDateKey(addHijriDays(autoHijri, offset))
    : ((typeof state !== "undefined" && state && state.hijri && typeof getHijriDateKey === "function") ? getHijriDateKey(state.hijri) : "");
  const scheduleKey = `${hijriKey || baseKey}|${baseKey}|${isAfterSunset ? "post-sunset" : "pre-sunset"}`;
  return {
    baseKey: scheduleKey,
    hijriKey,
    baseTimes,
    nextBaseTimes: worshipCache.nextBaseTimes,
    prevBaseTimes: worshipCache.prevBaseTimes,
    ongoingSunnah,
    isAfterSunset,
    isPreFajr
  };
}

function getPrayerPeriodBucket(now, baseTimes, ongoingSunnah = null) {
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.getPrayerPeriodBucket === "function") {
    return PrayerTiming.getPrayerPeriodBucket(now, baseTimes, {
      showAsrFadila: state.showAsrFadila,
      showIshaOpt: state.showIshaOpt,
      ongoingSunnah: ongoingSunnah || (baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah)) || null
    });
  }
  const { pt, sunnah, ongoingNight, prevSunnah } = baseTimes;
  const effectiveOngoing = ongoingSunnah || ongoingNight || prevSunnah;
  const asrStart = state.showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = state.showIshaOpt ? pt.isha : pt.maghrib;
  if (now < pt.fajr) {
    if (effectiveOngoing && effectiveOngoing.lastThirdOfTheNight && !Number.isNaN(effectiveOngoing.lastThirdOfTheNight.getTime()) && now >= effectiveOngoing.lastThirdOfTheNight) return -1;
    if (effectiveOngoing && effectiveOngoing.middleOfTheNight && !Number.isNaN(effectiveOngoing.middleOfTheNight.getTime()) && now >= effectiveOngoing.middleOfTheNight) return -2;
    return 0;
  }
  if (now < pt.sunrise) return 1;
  if (now < pt.dhuhr) return 2;
  if (now < asrStart) return 3;
  if (now < pt.sunset) return 4;
  if (now < pt.maghrib) return 5;
  if (now < ishaStart) return 6;
  if (now < sunnah.middleOfTheNight) return 7;
  if (sunnah.lastThirdOfTheNight && now < sunnah.lastThirdOfTheNight) return 8;
  return 9;
}

function getWorshipCacheKey(now = new Date()) {
  const { baseKey, baseTimes, ongoingSunnah } = getCachedBaseTimes(now);
  const periodBucket = getPrayerPeriodBucket(now, baseTimes, ongoingSunnah);
  let hijriTag = "";
  if (typeof getIslamicDayContext === "function") {
    const dayCtx = getIslamicDayContext(now);
    hijriTag = (dayCtx && dayCtx.hijriKey) || "";
  } else if (state && state.hijri && state.hijri.year && state.hijri.month && state.hijri.day) {
    hijriTag = `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`;
  }
  const hijriKey = state && state.hijri && state.hijri.year && state.hijri.month && state.hijri.day
    ? `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`
    : "";
  const hijriOffset = state && Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const hasBuckets = state && state.hijriDayBuckets ? 1 : 0;
  return `${baseKey}|${hijriTag}|${hijriKey}|${hijriOffset}|${periodBucket}|${state.showShuruq ? 1 : 0}|${state.showAsrFadila ? 1 : 0}|${state.showIshaOpt ? 1 : 0}|${hasBuckets}|${state.data.length}`;
}

function isPublishablePractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "complete");
}

function isPendingTextPractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text");
}

function isDisplayablePractice(it) {
  return Boolean(
    it &&
    it.entry_kind === "practice" &&
    (it.content_status === "complete" || it.content_status === "pending_text")
  );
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
  if (!isDisplayablePractice(it)) return false;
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

function resolveAnchorTime(anchor, ctx, isEnd = false, lateNightMode = false, isEve = false) {
  const { pt, sunnah, prevSunnah, asrStart, ishaStart, endOfNight, nextFajr, now, isAfterSunset } = ctx;
  const isPreFajr = !isAfterSunset && now < pt.fajr;
  const resolveOngoingSunnah = () => {
    if (ctx.ongoingSunnah) return ctx.ongoingSunnah;
    if (ctx.ongoingNight) return ctx.ongoingNight;
    if (prevSunnah) return prevSunnah;
    if (ctx.prevSunset) return computeAstronomicalNight(ctx.prevSunset, pt.fajr);
    if (typeof getBaseTimes === "function") {
      const todayBase = getBaseTimes(now);
      if (todayBase && (todayBase.ongoingNight || todayBase.prevSunnah)) {
        return todayBase.ongoingNight || todayBase.prevSunnah;
      }
      const prevPt = getBaseTimes(shiftCalendarDateLocal(now, -1)).pt;
      return computeAstronomicalNight(prevPt.sunset, pt.fajr);
    }
    return sunnah;
  };
  switch (anchor) {
    case "fajr": return pt.fajr;
    case "sunrise": return pt.sunrise;
    case "dhuhr": return pt.dhuhr;
    case "asr": return asrStart;
    case "sunset": return (isEve && !isEnd && (ctx.eveSunset || ctx.eveningSunset)) ? (ctx.eveSunset || ctx.eveningSunset) : pt.sunset;
    case "maghrib": return pt.maghrib;
    case "isha": return ishaStart;
    case "midnight":
      if (lateNightMode && isPreFajr) return resolveOngoingSunnah().middleOfTheNight;
      return endOfNight;
    case "last_third":
      if (isPreFajr) return resolveOngoingSunnah().lastThirdOfTheNight;
      return sunnah.lastThirdOfTheNight;
    case "next_fajr":
      return (isPreFajr && isEnd) ? pt.fajr : nextFajr;
    default:
      return pt.fajr;
  }
}

function resolvePrayerTriggerWindow(ew, ctx) {
  const { pt, asrStart, ishaStart, endOfNight, now } = ctx;
  const triggers = ew.prayer_triggers;
  const pos = ew.trigger_position || "after";
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : (pos === "before" ? -5 : 10);
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;

  const dhuhrEnd = ctx.dhuhrEnd || pt.sunset;
  const maghribEnd = ctx.maghribEnd || endOfNight;
  const prayerWindows = {
    fajr: { start: pt.fajr, end: pt.sunrise },
    dhuhr: { start: pt.dhuhr, end: dhuhrEnd },
    asr: { start: asrStart, end: pt.sunset },
    maghrib: { start: pt.maghrib, end: maghribEnd },
    isha: { start: ishaStart, end: endOfNight }
  };

  const candidates = [];
  for (let i = 0; i < triggers.length; i++) {
    const base = prayerWindows[triggers[i]];
    if (!base) continue;
    if (pos === "before") {
      const s = addMins(base.start, startOff < 0 ? startOff : -5);
      const e = addMins(base.start, endOff > 0 ? endOff : 5);
      candidates.push({ start: s, end: e });
    } else {
      const s = addMins(base.start, startOff);
      const e = addMins(base.end, endOff);
      candidates.push({ start: s, end: e >= s ? e : addMins(s, 30) });
    }
  }
  if (!candidates.length) return null;

  for (let i = 0; i < candidates.length; i++) {
    if (now >= candidates[i].start && now <= candidates[i].end) return candidates[i];
  }
  for (let i = 0; i < candidates.length; i++) {
    if (now < candidates[i].start) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function resolveExecutionWindow(ew, ctx, isMatchedAsEve = false) {
  const { pt, nextFajr, hourStepMs, now } = ctx;
  const eveStart = ctx.eveSunset || ctx.eveningSunset || pt.sunset;
  const isPreFajr = !ctx.isAfterSunset && now < pt.fajr;
  const solarPhase = ctx.solarPhase || ((ctx.isAfterSunset || isPreFajr) ? "night" : "day");
  const resolveNightBounds = () => {
    if (ctx.nightStart && ctx.nightEnd) {
      return { start: ctx.nightStart, end: ctx.nightEnd };
    }
    if (isPreFajr) {
      const prevSunset = ctx.prevSunset || (
        typeof getBaseTimes === "function"
          ? getBaseTimes(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0)).pt.sunset
          : addMins(pt.sunset, -1440)
      );
      return { start: prevSunset, end: pt.fajr };
    }
    return { start: eveStart, end: nextFajr };
  };
  const resolveWindowSpec = (spec) => {
    const sOff = Number.isInteger(spec.start_offset_mins) ? spec.start_offset_mins : 0;
    const eOff = Number.isInteger(spec.end_offset_mins) ? spec.end_offset_mins : 0;
    if (spec.start_anchor === "sunset" && spec.end_anchor === "next_fajr") {
      const nb = resolveNightBounds();
      return { start: addMins(nb.start, sOff), end: addMins(nb.end, eOff) };
    }
    const wLateNight = (spec.start_anchor === "midnight" || spec.start_anchor === "last_third" || spec.start_anchor === "maghrib") && spec.end_anchor === "next_fajr";
    let s = addMins(resolveAnchorTime(spec.start_anchor, ctx, false, wLateNight), sOff);
    let e = addMins(resolveAnchorTime(spec.end_anchor, ctx, true, wLateNight), eOff);
    if (spec.start_anchor === "maghrib" && spec.end_anchor === "next_fajr" && isPreFajr) {
      s = addMins(pt.maghrib, -1440 + sOff);
      e = addMins(pt.fajr, eOff);
    }
    return { start: s, end: e >= s ? e : addMins(s, 30) };
  };

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
    const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const baseStart = new Date(pt.sunrise.getTime() + hrIdx * hourStepMs);
    const baseEnd = new Date(baseStart.getTime() + hourStepMs);
    return { start: addMins(baseStart, startOff), end: addMins(baseEnd, endOff) };
  }
  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const resolved = resolvePrayerTriggerWindow(ew, ctx);
    if (resolved) return resolved;
  }
  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    const hasPhaseTagged = ew.windows.some(w => w && (w.phase === "night" || w.phase === "day"));
    const targetPhase = isMatchedAsEve ? "night" : solarPhase;
    const pool = hasPhaseTagged
      ? ew.windows.filter(w => w && w.phase === targetPhase)
      : ew.windows;
    const effectivePool = pool.length > 0 ? pool : ew.windows;
    const candidates = [];
    for (let i = 0; i < effectivePool.length; i++) {
      const w = effectivePool[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      candidates.push(resolveWindowSpec(w));
    }
    if (candidates.length > 0) {
      for (let i = 0; i < candidates.length; i++) {
        if (now >= candidates[i].start && now <= candidates[i].end) return candidates[i];
      }
      for (let i = 0; i < candidates.length; i++) {
        if (now < candidates[i].start) return candidates[i];
      }
      return candidates[candidates.length - 1];
    }
  }
  const isEveWindow = isMatchedAsEve || ew.is_eve === true;
  const isSaharWindow = ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr";
  if (!isSaharWindow && (isEveWindow || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"))) {
    const applyOffsets = Boolean(ew.is_eve || ew.phase === "night" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"));
    const startOff = applyOffsets && Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = applyOffsets && Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const nb = resolveNightBounds();
    return { start: addMins(nb.start, startOff), end: addMins(nb.end, endOff) };
  }
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
  if (!isMatchedAsEve && ew.include_eve === true && ew.start_anchor === "sunset" && ew.end_anchor === "sunset") {
    const dayStart = addMins(pt.sunrise, startOff);
    const dayEnd = addMins(pt.sunset, endOff);
    return { start: dayStart, end: dayEnd >= dayStart ? dayEnd : addMins(dayStart, 30) };
  }
  if ((ew.start_anchor === "sunset" || ew.start_anchor === "maghrib") && ew.end_anchor === "next_fajr" && !ctx.isAfterSunset && now < pt.fajr) {
    const prevStart = addMins(ew.start_anchor === "sunset" ? eveStart : pt.maghrib, -1440 + startOff);
    const preFajrEnd = addMins(pt.fajr, endOff);
    return { start: prevStart, end: preFajrEnd >= prevStart ? preFajrEnd : addMins(prevStart, 30) };
  }
  const lateNightMode = (ew.start_anchor === "midnight" || ew.start_anchor === "last_third") && ew.end_anchor === "next_fajr";
  const start = addMins(resolveAnchorTime(ew.start_anchor, ctx, false, lateNightMode, isEveWindow), startOff);
  const end = addMins(resolveAnchorTime(ew.end_anchor, ctx, true, lateNightMode, isEveWindow), endOff);
  return { start, end: end >= start ? end : addMins(start, 30) };
}

function normArSafe(s) {
  return WorshipSchedule.normArSafe(s);
}

function hasArWord(text, stem) {
  return WorshipSchedule.hasArWord(text, stem);
}

function matchWorshipSlot(normText, allowSahar) {
  if (!normText) return null;
  // Evening / sunset
  if (
    hasArWord(normText, "مساء") ||
    hasArWord(normText, "غروب") ||
    normText.includes("اصفرار الشمس")
  ) {
    return "sunset";
  }
  // Pre-dawn / sahar (only when explicitly permitted)
  if (
    allowSahar &&
    (hasArWord(normText, "سحر") || hasArWord(normText, "اسحار"))
  ) {
    return "sahar";
  }
  // Night / witr / layl
  if (
    hasArWord(normText, "وتر") ||
    normText.includes("صلاه الليل") ||
    normText.includes("جوف الليل") ||
    normText.includes("منتصف الليل") ||
    normText.includes("نصف الليل") ||
    normText.includes("اخر الليل") ||
    hasArWord(normText, "تهجد") ||
    hasArWord(normText, "ليل")
  ) {
    return "layl";
  }
  // Morning / Fajr / Ahd
  if (
    hasArWord(normText, "عهد") ||
    hasArWord(normText, "صباح") ||
    hasArWord(normText, "فجر") ||
    hasArWord(normText, "صبح") ||
    normText.includes("بين الطلوعين") ||
    normText.includes("قبل طلوع الشمس")
  ) {
    return "fajr";
  }
  // Asr / afternoon
  if (hasArWord(normText, "عصر")) {
    return "asr";
  }
  // Dhuhr / noon
  if (hasArWord(normText, "ظهر") || hasArWord(normText, "زوال")) {
    return "dhuhr";
  }
  // Maghrib
  if (hasArWord(normText, "مغرب") || hasArWord(normText, "غفيله")) {
    return "maghrib";
  }
  // Isha / bedtime
  if (
    hasArWord(normText, "عشاء") ||
    hasArWord(normText, "وتيره") ||
    normText.includes("عند النوم") ||
    normText.includes("قبل النوم") ||
    hasArWord(normText, "نوم")
  ) {
    return "isha";
  }
  // Sunrise / Duha
  if (
    hasArWord(normText, "شروق") ||
    hasArWord(normText, "ضحي") ||
    normText.includes("طلوع الشمس")
  ) {
    return "sunrise";
  }
  return null;
}

function classifyWorshipItem(it) {
  const titleNorm = normArSafe(it && it.title);
  const mainNorm = normArSafe(it && it.main);
  const typeNorm = normArSafe(it && it.type);
  const isTalisman = typeNorm === "احراز وعوذات";
  const isAntiSihr =
    titleNorm.includes("بطلان السحر") ||
    titleNorm.includes("ابطال السحر") ||
    titleNorm.includes("لابطال السحر");

  if (isAntiSihr) {
    return {
      mode: "excluded",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  }

  const allowSahar = !isTalisman && !isAntiSihr;
  // Evaluate title rules before chapter (it.main) rules
  const anchor = matchWorshipSlot(titleNorm, allowSahar) || matchWorshipSlot(mainNorm, allowSahar);
  if (!anchor) {
    return {
      mode: "anytime",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  }

  return {
    mode: "timed",
    anchor,
    heroEligible: !isTalisman && !isAntiSihr,
    isTalisman,
    isAntiSihr
  };
}

function resolveClassifiedWindow(anchor, ctx, isMatchedAsEve = false) {
  return WorshipSchedule.resolveClassifiedWindow(anchor, ctx, isMatchedAsEve);
}

function classifyNocturnalPractice(it) {
  return WorshipSchedule.classifyNocturnalPractice(it);
}

function partitionNocturnalItems(items) {
  return WorshipSchedule.partitionNocturnalItems(items);
}

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false) {
  return WorshipSchedule.resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve);
}

function buildWorshipStations(now = new Date()) {
  const cacheKey = getWorshipCacheKey(now);
  if (worshipCache.key === cacheKey && worshipCache.stations) {
    return worshipCache.stations;
  }
  const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah, isAfterSunset, isPreFajr } = getCachedBaseTimes(now);
  const eveningPt = baseTimes.pt;
  const eveningSunnah = baseTimes.sunnah;
  const dayTimes = isAfterSunset && nextBaseTimes
    ? nextBaseTimes
    : baseTimes;
  const dayPt = dayTimes.pt;
  const nextFajr = isAfterSunset
    ? dayPt.fajr
    : (baseTimes.nextFajr || (nextBaseTimes ? nextBaseTimes.pt.fajr : getBaseTimes(shiftCalendarDateLocal(now, 1)).pt.fajr));
  const prevSunset = isPreFajr
    ? (baseTimes.prevSunset || (prevBaseTimes ? prevBaseTimes.pt.sunset : getBaseTimes(shiftCalendarDateLocal(now, -1)).pt.sunset))
    : null;
  const ongoingNight = isPreFajr
    ? (ongoingSunnah || baseTimes.ongoingNight || baseTimes.prevSunnah || (prevSunset ? computeAstronomicalNight(prevSunset, dayPt.fajr) : null))
    : (baseTimes.ongoingNight || baseTimes.prevSunnah || (prevBaseTimes ? prevBaseTimes.sunnah : null));
  const prevSunnah = ongoingNight;
  const asrStart = state.showAsrFadila ? dayPt.asr : dayPt.dhuhr;
  const ishaStart = state.showIshaOpt ? eveningPt.isha : eveningPt.maghrib;
  const endOfNight = eveningSunnah.middleOfTheNight;
  const base = WorshipSchedule.buildCoreWorshipStations({
    dayPt,
    eveningPt,
    eveningSunnah,
    ongoingSunnah: ongoingNight,
    ongoingNight,
    prevSunnah,
    prevSunset,
    nextFajr,
    now,
    isAfterSunset,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });

  const schedulePt = isAfterSunset ? {
    fajr: dayPt.fajr,
    sunrise: dayPt.sunrise,
    dhuhr: dayPt.dhuhr,
    asr: dayPt.asr,
    sunset: dayPt.sunset,
    maghrib: eveningPt.maghrib,
    isha: eveningPt.isha
  } : eveningPt;
  const dayCtxTimes = {
    pt: eveningPt,
    prevPt: prevBaseTimes ? prevBaseTimes.pt : (prevSunset ? { sunset: prevSunset } : null),
    nextPt: nextBaseTimes ? nextBaseTimes.pt : { fajr: nextFajr }
  };
  const dayCtx = typeof getIslamicDayContext === "function"
    ? getIslamicDayContext(now, dayCtxTimes)
    : WorshipSchedule.resolveIslamicDayContext({ now, ...dayCtxTimes });
  const islamicDow = dayCtx.islamicDow;
  const solarPhase = dayCtx.solarPhase;
  const isNocturnal = solarPhase === "night";
  const daySpanMs = Math.max(3600000, schedulePt.sunset - schedulePt.sunrise);
  const hourStepMs = daySpanMs / 12;
  const timingCtx = {
    pt: schedulePt,
    eveningSunset: eveningPt.sunset,
    sunnah: eveningSunnah,
    ongoingSunnah: ongoingNight,
    ongoingNight,
    prevSunnah,
    asrStart,
    ishaStart,
    dhuhrEnd: schedulePt.sunset,
    maghribEnd: endOfNight,
    endOfNight,
    nextFajr,
    eveSunset: eveningPt.sunset,
    prevSunset,
    nightStart: dayCtx.nightStart,
    nightEnd: dayCtx.nightEnd,
    solarPhase,
    islamicDow,
    sunsetRolled: dayCtx.sunsetRolled,
    now,
    hourStepMs,
    isAfterSunset
  };

  const coreIdSet = new Set(base.map(s => s.id));
  const groupedMafatih = new Map();
  const mafatihTimed = [];
  const mafatihUntimed = [];
  const seenMafatihIds = new Set();
  const ewAnchorToStationAnchor = {
    fajr: "fajr",
    sunrise: "sunrise",
    dhuhr: "dhuhr",
    asr: "asr",
    sunset: "sunset",
    maghrib: "maghrib",
    isha: "isha",
    midnight: "layl",
    last_third: "sahar",
    day_hour: "day_hour"
  };

  // Routes daily, weekly, and matched annual/monthly practices (via O(1) hijri_day_buckets.json
  // when loaded, or runtime occasion adapter fallback when in inline mode).
  const pushMafatihEntry = (it, matchedAsEve, isWeeklyMatch, isOccasionMatch = false) => {
    const ew = it.execution_window;
    const classified = classifyWorshipItem(it);
    if (it.schedule_mode === "excluded" || classified.mode === "excluded") return;

    const explicitMode = (it.schedule_mode === "timed" || it.schedule_mode === "anytime")
      ? it.schedule_mode
      : null;
    let effectiveMode = explicitMode || classified.mode;
    let effectiveAnchor = explicitMode
      ? (it.schedule_anchor || classified.anchor || null)
      : classified.anchor;

    if (isOccasionMatch) {
      const hasPrayerTriggers = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0);
      const isGenericFullDay = Boolean(ew && ew.start_anchor === "sunrise" && ew.end_anchor === "sunset" && !hasPrayerTriggers);
      if (matchedAsEve) {
        effectiveMode = "timed";
        effectiveAnchor = (ew && ew.start_anchor === "last_third") ? "sahar" : "layl";
      } else if (hasPrayerTriggers) {
        effectiveMode = "timed";
        effectiveAnchor = effectiveAnchor || (ew && ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) || "dhuhr";
      } else if (!explicitMode && ew && ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) {
        const isGenericAllDaySpan = ew.start_anchor === "sunrise" && ew.end_anchor === "sunset" && it.type !== "صلوات ركعتية";
        if (!isGenericAllDaySpan) {
          effectiveMode = "timed";
          effectiveAnchor = ewAnchorToStationAnchor[ew.start_anchor];
        }
      }
    } else if (matchedAsEve && explicitMode !== "anytime" && ew && ew.start_anchor && ew.end_anchor) {
      effectiveMode = "timed";
      effectiveAnchor = ew.start_anchor === "last_third" ? "sahar" : "layl";
    }

    const blockedSahar = (classified.isTalisman || classified.isAntiSihr) && effectiveAnchor === "sahar";
    if (effectiveMode !== "timed" || blockedSahar) {
      mafatihUntimed.push({
        id: "m-" + it.id,
        name: it.title,
        kind: it.type,
        category: "deed",
        isCore: false,
        parentStationId: "anytime_daily",
        isWeekly: isWeeklyMatch,
        isOccasion: isOccasionMatch,
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      return;
    }

    const useEwWindow = Boolean(
      ew && (explicitMode === "timed" || matchedAsEve || (isOccasionMatch && ew.start_anchor))
    );
    const resolvedWindow = useEwWindow
      ? resolveExecutionWindow(ew, timingCtx, matchedAsEve)
      : (resolveClassifiedWindow(effectiveAnchor, timingCtx, matchedAsEve) || (ew ? resolveExecutionWindow(ew, timingCtx, matchedAsEve) : null));

    if (!resolvedWindow) {
      mafatihUntimed.push({
        id: "m-" + it.id,
        name: it.title,
        kind: it.type,
        category: "deed",
        isCore: false,
        parentStationId: "anytime_daily",
        isWeekly: isWeeklyMatch,
        isOccasion: isOccasionMatch,
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      return;
    }

    const isSaharEve = Boolean(ew && ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr");
    let parentStationId = isSaharEve
      ? "sahar"
      : resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, state.showShuruq, matchedAsEve);
    if (parentStationId !== "anytime_daily" && !coreIdSet.has(parentStationId)) {
      parentStationId = "anytime_daily";
    }

    const timedEntry = {
      id: "m-" + it.id,
      name: it.title,
      kind: it.type,
      category: "deed",
      isCore: false,
      parentStationId,
      isWeekly: isWeeklyMatch,
      isOccasion: isOccasionMatch,
      scheduleMode: "timed",
      scheduleAnchor: effectiveAnchor,
      heroEligible: !classified.isTalisman && !classified.isAntiSihr && it.hero_eligible !== false && classified.heroEligible !== false,
      untimed: false,
      time: resolvedWindow.start,
      endTime: resolvedWindow.end,
      rawItem: it
    };
    mafatihTimed.push(timedEntry);
    if (parentStationId !== "anytime_daily") {
      if (!groupedMafatih.has(parentStationId)) groupedMafatih.set(parentStationId, []);
      groupedMafatih.get(parentStationId).push(timedEntry);
    }
  };

  let activeOccHijri = state && state.hijri && state.hijri.year ? state.hijri : null;
  if (!activeOccHijri && typeof getIslamicDayContext === "function") {
    activeOccHijri = getIslamicDayContext(now).hijriDate || null;
  }
  if (activeOccHijri && isAfterSunset && typeof addHijriDays === "function") {
    const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
    const rolledHijri = typeof computeAutoHijriDate === "function"
      ? addHijriDays(computeAutoHijriDate(now, 1), offset)
      : null;
    const alreadyRolledOver = Boolean(
      rolledHijri &&
      activeOccHijri.year === rolledHijri.year &&
      activeOccHijri.month === rolledHijri.month &&
      activeOccHijri.day === rolledHijri.day
    );
    if (!alreadyRolledOver) {
      activeOccHijri = addHijriDays(activeOccHijri, 1);
    }
  }
  const activeMLen = activeOccHijri && typeof monthLen === "function"
    ? monthLen(activeOccHijri.year, activeOccHijri.month)
    : 30;
  const useBuckets = Boolean(
    state.hijriDayBuckets &&
    typeof WorshipSchedule !== "undefined" &&
    typeof WorshipSchedule.lookupDayBucketIds === "function"
  );

  if (useBuckets) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const dailySource = (Array.isArray(state.dailyItems) && state.dailyItems.length > 0 && state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dailyItems
      : state.data.filter(item => {
        const itemEw = item && item.execution_window;
        return itemEw ? itemEw.recurrence === "daily" : (item && item.temporal === "يومي / أوقات اليوم");
      });
    for (let i = 0; i < dailySource.length; i++) {
      const it = dailySource[i];
      if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) continue;
      seenMafatihIds.add(it.id);
      pushMafatihEntry(it, false, false, false);
    }
    const { eveIds, dayIds } = WorshipSchedule.lookupDayBucketIds(
      state.hijriDayBuckets,
      activeOccHijri ? activeOccHijri.month : null,
      activeOccHijri ? activeOccHijri.day : null,
      activeMLen,
      islamicDow,
      now.getMonth() + 1,
      now.getDate(),
      { mode: "prayer_times", eveDow: islamicDow }
    );
    const activeIds = isNocturnal ? eveIds : dayIds;
    for (let i = 0; i < activeIds.length; i++) {
      const id = activeIds[i];
      if (seenMafatihIds.has(id)) continue;
      const it = byId.get(id);
      if (!isPublishablePractice(it)) continue;
      seenMafatihIds.add(id);
      const itemEw = it.execution_window;
      const isWeeklyMatch = Boolean((itemEw && itemEw.recurrence === "weekly") || it.temporal === "أسبوعي / أيام الأسبوع");
      pushMafatihEntry(it, isNocturnal, isWeeklyMatch, !isWeeklyMatch);
    }
  } else {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (!isPublishablePractice(it)) continue;
      const ew = it.execution_window;

      let include = false;
      let matchedAsEve = false;
      let isWeeklyMatch = false;
      if (ew) {
        if (ew.recurrence === "daily") {
          include = true;
        } else if (ew.recurrence === "weekly" && Array.isArray(ew.weekdays)) {
          const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
          if (ew.weekdays.includes(islamicDow)) {
            if (isNocturnal && (ewPhase === "night" || ewPhase === "both")) {
              include = true;
              matchedAsEve = true;
              isWeeklyMatch = true;
            } else if (!isNocturnal && (ewPhase === "day" || ewPhase === "both")) {
              include = true;
              isWeeklyMatch = true;
            }
          }
        }
      } else if (it.temporal === "يومي / أوقات اليوم") {
        include = true;
      } else if (it.temporal === "أسبوعي / أيام الأسبوع") {
        const titleMainNorm = `${normArSafe(it.title)} ${normArSafe(it.main)}`;
        const islamicDayName = normArSafe(DOW_NAMES[islamicDow]);
        const isEveOnlyTitle = titleMainNorm.includes(`ليله ${islamicDayName}`) && !titleMainNorm.includes(`يوم ${islamicDayName}`);
        if (isNocturnal) {
          if (
            titleMainNorm.includes(`ليله ${islamicDayName}`) ||
            (titleMainNorm.includes("ليله") && titleMainNorm.includes(islamicDayName))
          ) {
            include = true;
            matchedAsEve = true;
            isWeeklyMatch = true;
          }
        } else if (titleMainNorm.includes(islamicDayName) && !isEveOnlyTitle) {
          include = true;
          isWeeklyMatch = true;
        }
      }
      if (!include) continue;
      seenMafatihIds.add(it.id);
      pushMafatihEntry(it, matchedAsEve, isWeeklyMatch, false);
    }

    // Runtime occasion adapter fallback: surface annual and monthly Hijri occasions when hijri_day_buckets.json is not loaded
    if (activeOccHijri && typeof matchOccasionsForDate === "function") {
      const schedMap = state.calendarSchedule !== undefined ? state.calendarSchedule : null;
      const matched = matchOccasionsForDate(
        state.data,
        activeOccHijri.year,
        activeOccHijri.month,
        activeOccHijri.day,
        activeMLen,
        islamicDow,
        now.getMonth() + 1,
        now.getDate(),
        schedMap,
        { mode: "prayer_times", eveDow: islamicDow }
      );
      const activeItems = (isNocturnal ? matched.nightItems : matched.dayItems).filter(it => {
        if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) return false;
        const ew = it.execution_window;
        if (ew && (ew.recurrence === "daily" || ew.recurrence === "weekly")) return false;
        if (!ew && (it.temporal === "يومي / أوقات اليوم" || it.temporal === "أسبوعي / أيام الأسبوع")) return false;
        return true;
      });
      for (let i = 0; i < activeItems.length; i++) {
        const it = activeItems[i];
        seenMafatihIds.add(it.id);
        pushMafatihEntry(it, isNocturnal, false, true);
      }
    }
  }

  for (const deeds of groupedMafatih.values()) {
    deeds.sort((a, b) => b.time - a.time);
  }

  const stations = [...base, ...mafatihTimed, ...mafatihUntimed];
  worshipCache.key = cacheKey;
  worshipCache.stations = stations;
  worshipCache.coreStations = base;
  const activeMidnightSunnah = (isPreFajr && ongoingNight && now <= ongoingNight.middleOfTheNight)
    ? ongoingNight
    : null;
  worshipCache.alertSpecials = WorshipSchedule.buildAlertSpecialStations(dayPt, eveningSunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  worshipCache.groupedMafatih = groupedMafatih;
  worshipCache.anytimeDeeds = mafatihUntimed;
  return stations;
}

function getGroupedWorshipSchedule(now = new Date()) {
  buildWorshipStations(now);
  return {
    stations: worshipCache.stations || [],
    coreStations: worshipCache.coreStations || [],
    groupedMafatih: worshipCache.groupedMafatih || new Map(),
    anytimeDeeds: worshipCache.anytimeDeeds || []
  };
}

/* Persistent Hero Clock & In-Place Worship Rendering */
const worshipRenderState = {
  big: null,
  small: null,
  bigKey: null,
  smallKey: null,
  sectionsSignature: null,
  heroRefs: null,
  openDrawers: new Set(),
  anytimeShelfOpen: null
};

function mountHeroClock(heroWrap) {
  heroWrap.innerHTML = `
    <div class="hero-clock">
      <div class="hero-meta-row">
        <div class="hero-meta-pills">
          <button type="button" class="loc-pill sl" id="locationPillBtn" aria-haspopup="dialog" aria-controls="modalRoot">
            <svg class="ms s16" aria-hidden="true"><use href="#ic-location_on"/></svg>
            <span class="loc-pill-text" id="locationPillText"></span>
            <svg class="ms s16 loc-pill-chev" aria-hidden="true"><use href="#ic-keyboard_arrow_down"/></svg>
          </button>
        </div>
        <button type="button" class="icon-btn hero-qibla-btn sl" id="qiblaBtn" aria-label="بوصلة اتجاه القبلة" title="اتجاه القبلة" aria-haspopup="dialog" aria-controls="modalRoot">
          <svg class="ms s20" aria-hidden="true"><use href="#ic-explore"/></svg>
        </button>
      </div>
      <button type="button" class="hc-top sl" id="bigClockCard">
        <div>
          <div class="hc-label"><svg class="ms s16" aria-hidden="true" id="bigClockIcon"><use href="#ic-auto_awesome"/></svg><span id="bigClockLabel"></span></div>
          <div class="hc-name" id="bigClockName"></div>
        </div>
        <div class="hc-cd" id="bigClockCd"></div>
      </button>
      <button type="button" class="mini-clock sl" id="miniClockBtn">
        <span class="mc-l"><svg class="ms s16" aria-hidden="true" id="miniClockIcon"><use href="#ic-mosque"/></svg><span id="miniClockText"></span></span>
        <span class="mc-cd" id="miniClockCd"></span>
      </button>
    </div>
  `;
  const locPill = $("#locationPillBtn", heroWrap);
  const qiblaBtn = $("#qiblaBtn", heroWrap);
  const bigCard = $("#bigClockCard", heroWrap);
  const miniBtn = $("#miniClockBtn", heroWrap);
  const stickyMainBtn = $("#stickyClockMainBtn");

  const openHeroEntry = (entry, triggerEl) => {
    if (!entry || !entry.item) return;
    if (entry.item.rawItem) {
      openItemModal(entry.item.rawItem, { dateObj: state.hijri, triggerEl });
    } else {
      openStationModal(entry.item, { dateObj: state.hijri, triggerEl });
    }
  };

  locPill.onclick = () => openLocationCalcHub(locPill, "location");
  if (qiblaBtn) qiblaBtn.onclick = () => openQiblaDialog({ triggerEl: qiblaBtn });
  bigCard.onclick = () => openHeroEntry(worshipRenderState.big, bigCard);
  miniBtn.onclick = () => openHeroEntry(worshipRenderState.small, miniBtn);
  if (stickyMainBtn) {
    stickyMainBtn.onclick = () => openHeroEntry(worshipRenderState.big, stickyMainBtn);
  }

  worshipRenderState.heroRefs = {
    locPill,
    locPillText: $("#locationPillText", heroWrap),
    qiblaBtn,
    bigCard,
    miniBtn,
    bigIcon: $("#bigClockIcon", heroWrap),
    bigLabel: $("#bigClockLabel", heroWrap),
    bigName: $("#bigClockName", heroWrap),
    bigCd: $("#bigClockCd", heroWrap),
    smallIcon: $("#miniClockIcon", heroWrap),
    smallText: $("#miniClockText", heroWrap),
    smallCd: $("#miniClockCd", heroWrap),
    stickyMainBtn,
    stickyIcon: $("#stickyClockIcon"),
    stickyLabel: $("#stickyClockLabel"),
    stickyName: $("#stickyClockName"),
    stickyCd: $("#stickyClockCd")
  };
  worshipRenderState.bigKey = null;
  worshipRenderState.smallKey = null;
  syncLocationUI();
  if (typeof initStickyClockObserver === "function") initStickyClockObserver();
}

const stickyClockState = {
  initialized: false,
  heroOutOfView: false,
  observer: null,
  resizeObserver: null,
  mq: null
};

function syncAppBarHeight() {
  const appBar = $("#appBar");
  if (!appBar || typeof document === "undefined" || !document.documentElement) return 56;
  const h = Math.max(48, Math.round(appBar.getBoundingClientRect().height || appBar.offsetHeight || 56));
  document.documentElement.style.setProperty("--app-bar-h", `${h}px`);
  return h;
}

function syncStickyClockVisibility() {
  const bar = $("#stickyClockBar");
  if (!bar) return;
  const isCompactViewport = stickyClockState.mq ? stickyClockState.mq.matches : (typeof window !== "undefined" ? window.innerWidth < 1024 : true);
  const shouldShow = Boolean(isCompactViewport && stickyClockState.heroOutOfView);
  bar.classList.toggle("is-visible", shouldShow);
  bar.setAttribute("aria-hidden", shouldShow ? "false" : "true");
  if ("inert" in bar) bar.inert = !shouldShow;
  else if (shouldShow) bar.removeAttribute("inert");
  else bar.setAttribute("inert", "");
  const btn = $("#stickyClockMainBtn", bar);
  if (btn) btn.tabIndex = shouldShow ? 0 : -1;
}

function initStickyClockObserver() {
  const bar = $("#stickyClockBar");
  const heroWrap = $("#heroClockWrap");
  if (!bar || !heroWrap) return;

  const appBarH = syncAppBarHeight();

  if (stickyClockState.observer) {
    stickyClockState.observer.disconnect();
    stickyClockState.observer = null;
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function" && !stickyClockState.mq) {
    stickyClockState.mq = window.matchMedia("(max-width: 1023px)");
    const onMqChange = () => syncStickyClockVisibility();
    if (typeof stickyClockState.mq.addEventListener === "function") {
      stickyClockState.mq.addEventListener("change", onMqChange);
    }
  }

  if (!stickyClockState.initialized && typeof window !== "undefined") {
    stickyClockState.initialized = true;
    const onResize = () => {
      syncAppBarHeight();
      syncStickyClockVisibility();
    };
    window.addEventListener("resize", onResize, { passive: true });
    const appBar = $("#appBar");
    if (appBar && typeof ResizeObserver === "function") {
      stickyClockState.resizeObserver = new ResizeObserver(() => {
        syncAppBarHeight();
      });
      stickyClockState.resizeObserver.observe(appBar);
    }
  }

  if (typeof IntersectionObserver === "function") {
    stickyClockState.observer = new IntersectionObserver(
      entries => {
        const entry = entries && entries[0];
        if (!entry) return;
        const barHeight = syncAppBarHeight();
        stickyClockState.heroOutOfView = !entry.isIntersecting && entry.boundingClientRect.bottom <= barHeight + 4;
        syncStickyClockVisibility();
      },
      {
        root: null,
        rootMargin: `-${appBarH}px 0px 0px 0px`,
        threshold: 0
      }
    );
    stickyClockState.observer.observe(heroWrap);
  }
  syncStickyClockVisibility();
}

function renderTimerFilterBar() {
  const bar = $("#timerFilterBar");
  if (!bar) return;
  const f = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function"
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  state.timerFilters = f;

  if (!bar._chipRefs) {
    bar.innerHTML = "";
    const refs = {};
    TIMER_FILTER_DEFS.forEach(def => {
      const row = document.createElement("label");
      row.className = "sw-row";
      row.dataset.filterKey = def.key;

      const labelSpan = document.createElement("span");
      labelSpan.className = "sw-label";
      labelSpan.textContent = def.label;

      const swSpan = document.createElement("span");
      swSpan.className = "sw";

      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = `timerFilter_${def.key}`;
      input.dataset.filterKey = def.key;
      input.setAttribute("aria-label", def.label);

      const thumb = document.createElement("span");
      thumb.className = "thumb";

      input.onchange = () => {
        const cur = state.timerFilters;
        const locked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
          ? WorshipSchedule.isTimerFilterLocked(cur, def.key)
          : (def.key === "obligatory" || (def.key === "nightPrayer" && cur && cur.nawafil));
        if (locked) {
          input.checked = true;
          handleTimerFilterToggle(def.key);
          return;
        }
        handleTimerFilterToggle(def.key);
      };

      swSpan.appendChild(input);
      swSpan.appendChild(thumb);
      row.appendChild(labelSpan);
      row.appendChild(swSpan);
      bar.appendChild(row);
      refs[def.key] = { row, input, def };
    });
    bar._chipRefs = refs;
  }

  TIMER_FILTER_DEFS.forEach(def => {
    const entry = bar._chipRefs[def.key];
    if (!entry) return;
    const isEnabled = def.key === "obligatory" ? true : Boolean(f[def.key]);
    const isLocked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
      ? WorshipSchedule.isTimerFilterLocked(f, def.key)
      : (def.key === "obligatory" || (def.key === "nightPrayer" && f.nawafil));
    entry.input.checked = isEnabled;
    entry.row.classList.toggle("is-active", isEnabled);
    entry.row.classList.toggle("is-locked", isLocked);
    if (isLocked) {
      entry.input.setAttribute("aria-disabled", "true");
    } else {
      entry.input.removeAttribute("aria-disabled");
    }
  });
  if (typeof syncWorshipToggleSummary === "function") syncWorshipToggleSummary();
}

function handleTimerFilterToggle(key) {
  const prev = state.timerFilters;
  const isLocked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
    ? WorshipSchedule.isTimerFilterLocked(prev, key)
    : (key === "obligatory" || (key === "nightPrayer" && prev && prev.nawafil));
  if (isLocked) {
    const msg = key === "obligatory"
      ? "الأعمال الفريضة مفعّلة دائماً ولا يمكن تعطيلها"
      : "صلاة الليل مقفلة بالتفعيل أثناء تفعيل النوافل";
    announceStatus(msg);
    return;
  }
  const next = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.toggleTimerFilterState === "function"
    ? WorshipSchedule.toggleTimerFilterState(prev, key)
    : prev;
  state.timerFilters = next;
  saveTimerFilters(next);
  renderTimerFilterBar();
  const now = new Date();
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }
  renderTimerFilterBar();

  const filteredHeroStations = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function" && state.timerFilters)
    ? WorshipSchedule.filterWorshipSchedule(stations, null, [], state.timerFilters).coreStations
    : stations;

  let nextDeed = null, firstDeed = null;
  let nextPrayer = null, firstPrayer = null;
  const nowMs = now.getTime();
  const scanStations = list => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s.isCore || s.rawItem || s.untimed || s.scheduleMode === "anytime" || s.scheduleMode === "excluded" || s.heroEligible === false || !s.time) continue;
      const t = s.time.getTime();
      if (s.category === "deed") {
        if (!firstDeed) firstDeed = s;
        if (t > nowMs && (!nextDeed || t < nextDeed.time.getTime())) nextDeed = s;
      } else if (s.category === "prayer") {
        if (!firstPrayer) firstPrayer = s;
        if (t > nowMs && (!nextPrayer || t < nextPrayer.time.getTime())) nextPrayer = s;
      }
    }
  };
  scanStations(filteredHeroStations);
  if (!nextDeed && !firstDeed) scanStations(stations);
  nextDeed = nextDeed || firstDeed;
  nextPrayer = nextPrayer || firstPrayer;
  if (!nextDeed || !nextPrayer) return;

  const deedDiff = nextDeed.time > now ? (nextDeed.time - now) : (nextDeed.time - now + 86400000);
  const prayerDiff = nextPrayer.time > now ? (nextPrayer.time - now) : (nextPrayer.time - now + 86400000);

  const pair = [
    { label: "العمل القادم", item: nextDeed, diff: deedDiff, icon: "auto_awesome" },
    { label: "الصلاة القادمة", item: nextPrayer, diff: prayerDiff, icon: "mosque" }
  ].sort((a, b) => a.diff - b.diff);

  const big = pair[0];
  const small = pair[1];
  worshipRenderState.big = big;
  worshipRenderState.small = small;

  const refs = worshipRenderState.heroRefs;
  const bigKey = `${big.item.id}|${big.label}|${big.icon}|${big.item.name}`;
  if (worshipRenderState.bigKey !== bigKey) {
    setSvgIcon(refs.bigIcon, big.icon);
    refs.bigLabel.textContent = big.label;
    refs.bigName.textContent = big.item.name;
    if (refs.stickyIcon) setSvgIcon(refs.stickyIcon, big.icon);
    if (refs.stickyLabel) refs.stickyLabel.textContent = big.label;
    if (refs.stickyName) refs.stickyName.textContent = big.item.name;
    worshipRenderState.bigKey = bigKey;
  }

  const smallKey = `${small.item.id}|${small.label}|${small.icon}|${small.item.name}`;
  if (worshipRenderState.smallKey !== smallKey) {
    setSvgIcon(refs.smallIcon, small.icon);
    refs.smallText.textContent = `${small.label}: ${small.item.name}`;
    worshipRenderState.smallKey = smallKey;
  }

  const bigCdText = fmtCountdown(big.diff);
  if (refs.bigCd.firstChild && refs.bigCd.firstChild.nodeType === 3) {
    if (refs.bigCd.firstChild.nodeValue !== bigCdText) refs.bigCd.firstChild.nodeValue = bigCdText;
  } else if (refs.bigCd.textContent !== bigCdText) {
    refs.bigCd.textContent = bigCdText;
  }
  if (refs.stickyCd) {
    if (refs.stickyCd.firstChild && refs.stickyCd.firstChild.nodeType === 3) {
      if (refs.stickyCd.firstChild.nodeValue !== bigCdText) refs.stickyCd.firstChild.nodeValue = bigCdText;
    } else if (refs.stickyCd.textContent !== bigCdText) {
      refs.stickyCd.textContent = bigCdText;
    }
  }
  const smallCdText = fmtCountdown(small.diff);
  if (refs.smallCd.firstChild && refs.smallCd.firstChild.nodeType === 3) {
    if (refs.smallCd.firstChild.nodeValue !== smallCdText) refs.smallCd.firstChild.nodeValue = smallCdText;
  } else if (refs.smallCd.textContent !== smallCdText) {
    refs.smallCd.textContent = smallCdText;
  }
}

function getStationTotalSteps(st) {
  if (st.rawItem) return getItemAccordionCount(st.rawItem);
  return getAccordionItems(st.steps || [], { includeWudu: shouldIncludeWuduForStation(st) }).length;
}

function getActiveFilteredCoreStations() {
  const rawCoreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = worshipCache.anytimeDeeds || state.stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));
  const filters = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function")
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  const filtered = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function")
    ? WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters)
    : { coreStations: rawCoreStations };
  return filtered.coreStations || rawCoreStations;
}

function renderDailySummary(stations, now = new Date()) {
  const bar = $("#dailySummaryBar");
  if (!bar) return;
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const list = Array.isArray(stations) ? stations : [];
  const total = list.length;
  let completed = 0;
  list.forEach(st => {
    if (getItemProgress(dateKey, st.id).done) completed++;
  });
  const pct = total ? Math.round((completed / total) * 100) : 0;
  bar.innerHTML = `${ic("task_alt", "s16")}<span class="hp-label">إنجاز</span><span class="hp-count" id="dailyProgressCount">${completed}/${total}</span>`;
  bar.setAttribute("aria-label", `إنجاز أعمال اليوم: ${completed} من ${total} (${pct}%)`);
  bar.title = `إنجاز اليوم: ${completed}/${total} (${pct}%)`;
}

function partitionStations(now, stations) {
  return WorshipSchedule.partitionStations(now, stations);
}

function reconcileChildOrder(parent, desiredChildren) {
  for (let i = 0; i < desiredChildren.length; i++) {
    const child = desiredChildren[i];
    const current = parent.children[i] || null;
    if (current !== child) {
      if (typeof parent.moveBefore === "function" && child.isConnected && parent.isConnected) {
        try {
          parent.moveBefore(child, current);
          continue;
        } catch {}
      }
      parent.insertBefore(child, current);
    }
  }
  while (parent.children.length > desiredChildren.length) {
    parent.lastElementChild.remove();
  }
}

function formatDeedDrawerMeta(deed) {
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(label);
  else if (deed.isWeekly) parts.push("عمل أسبوعي");
  return parts.join(" • ");
}

function syncWorshipCardWrap(existingWrap, st, mode, dateKey, attachedDeeds = []) {
  const totalSteps = getStationTotalSteps(st);
  const prog = getItemProgress(dateKey, st.id);
  const isActive = mode === "active";
  const isEnded = mode === "ended";
  const showTime = mode !== "anytime" && Boolean(st.time);
  const timeStr = showTime ? fmtTime(st.time) : "";
  const footHtml = `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, st.id, totalSteps, prog)}`;
  const chkIconName = prog.done ? "check_circle-fill" : "radio_button_unchecked";
  const chkAriaLabel = getCompletionAriaLabel(st.name, prog.done);

  let wrap = existingWrap;
  if (!wrap || !wrap._refs) {
    wrap = document.createElement("div");
    wrap.dataset.stationId = st.id;
    wrap.dataset.itemId = st.id;
    wrap.className = "w-card-wrap";

    const mainRow = document.createElement("div");
    mainRow.className = "w-card-main";

    const card = document.createElement("button");
    card.type = "button";
    card.dataset.stationId = st.id;
    card.dataset.itemId = st.id;
    card.className = "w-card sl";

    const topEl = document.createElement("div");
    topEl.className = "w-card-top";
    const textCol = document.createElement("div");
    textCol.style.minWidth = "0";
    const nameEl = document.createElement("div");
    nameEl.className = "w-name";
    const kindEl = document.createElement("div");
    kindEl.className = "w-kind";
    textCol.appendChild(nameEl);
    textCol.appendChild(kindEl);
    topEl.appendChild(textCol);

    const footEl = document.createElement("div");
    footEl.className = "card-prog-foot";

    card.appendChild(topEl);
    card.appendChild(footEl);
    card.onclick = () => {
      const meta = wrap._meta;
      if (!meta || !meta.st) return;
      if (meta.st.rawItem) openItemModal(meta.st.rawItem, { dateObj: state.hijri, triggerEl: card });
      else openStationModal(meta.st, { dateObj: state.hijri, triggerEl: card });
    };

    const chkBtn = document.createElement("button");
    chkBtn.type = "button";
    chkBtn.className = "card-check-btn sl";
    chkBtn.dataset.itemId = st.id;
    chkBtn.innerHTML = `${ic(chkIconName, "s18")}<span class="card-check-label">اكتمل</span>`;
    chkBtn.onclick = e => {
      if (e) e.stopPropagation();
      const meta = wrap._meta;
      if (!meta || !meta.st) return;
      const res = toggleItemCompleteAll(meta.dateKey, meta.st.id, meta.totalSteps);
      syncProgressViews(meta.dateKey);
      const msg = res.done ? `تم إتمام «${meta.st.name}»` : `تم إلغاء إتمام «${meta.st.name}»`;
      toast(msg);
      announceStatus(msg);
    };

    mainRow.appendChild(card);
    mainRow.appendChild(chkBtn);
    wrap.appendChild(mainRow);
    wrap._refs = {
      mainRow,
      card,
      topEl,
      nameEl,
      kindEl,
      timeBadgeEl: null,
      timeTextNode: null,
      footEl,
      chkBtn,
      chkIcon: $(".ms", chkBtn),
      drawerToggleBtn: null,
      drawerCountEl: null,
      drawerPanelEl: null,
      drawerListEl: null,
      drawerSig: null
    };
  }

  wrap._meta = { st, dateKey, totalSteps, attachedDeeds };
  const refs = wrap._refs;

  wrap.classList.toggle("active-now", isActive);
  wrap.classList.toggle("ended-fixed", isEnded);
  wrap.classList.toggle("is-done", prog.done);

  refs.card.classList.toggle("active-now", isActive);
  refs.card.classList.toggle("ended-fixed", isEnded);
  refs.card.classList.toggle("is-done", prog.done);
  refs.card.dataset.totalSteps = String(totalSteps);

  if (refs.nameEl.textContent !== st.name) refs.nameEl.textContent = st.name;
  const kindStr = st.kind || "";
  if (refs.kindEl.textContent !== kindStr) refs.kindEl.textContent = kindStr;

  if (showTime) {
    if (!refs.timeBadgeEl) {
      const badge = document.createElement("span");
      badge.className = "w-time-badge";
      badge.innerHTML = ic("schedule", "s16");
      const textNode = document.createTextNode(timeStr);
      badge.appendChild(textNode);
      refs.topEl.appendChild(badge);
      refs.timeBadgeEl = badge;
      refs.timeTextNode = textNode;
    } else if (refs.timeTextNode && refs.timeTextNode.nodeValue !== timeStr) {
      refs.timeTextNode.nodeValue = timeStr;
    }
  } else if (refs.timeBadgeEl) {
    refs.timeBadgeEl.remove();
    refs.timeBadgeEl = null;
    refs.timeTextNode = null;
  }

  if (refs.footEl.innerHTML !== footHtml) refs.footEl.innerHTML = footHtml;

  const pressedStr = String(prog.done);
  if (refs.chkBtn.getAttribute("aria-pressed") !== pressedStr) {
    refs.chkBtn.setAttribute("aria-pressed", pressedStr);
  }
  if (refs.chkBtn.getAttribute("aria-label") !== chkAriaLabel) {
    refs.chkBtn.setAttribute("aria-label", chkAriaLabel);
  }
  if (refs.chkIcon) setSvgIcon(refs.chkIcon, chkIconName);

  // Contextual Mafatih deed drawer for this core station
  if (attachedDeeds.length > 0) {
    const panelId = `drawer-${st.id}`;
    if (!refs.drawerToggleBtn) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "w-drawer-toggle sl";
      toggleBtn.dataset.drawerStation = st.id;
      toggleBtn.setAttribute("aria-controls", panelId);
      toggleBtn.innerHTML = `
        <span class="w-drawer-toggle-main">
          ${ic("menu_book", "s16")}
          <span class="w-drawer-toggle-label">أعمال مفاتيح</span>
          <span class="w-drawer-count"></span>
        </span>
        ${ic("keyboard_arrow_down", "s18 w-drawer-chev")}
      `;
      toggleBtn.onclick = e => {
        if (e) e.stopPropagation();
        const isOpen = worshipRenderState.openDrawers.has(st.id);
        if (isOpen) worshipRenderState.openDrawers.delete(st.id);
        else worshipRenderState.openDrawers.add(st.id);
        const nowOpen = !isOpen;
        toggleBtn.setAttribute("aria-expanded", String(nowOpen));
        wrap.classList.toggle("drawer-open", nowOpen);
        if (refs.drawerPanelEl) refs.drawerPanelEl.hidden = !nowOpen;
      };

      const panel = document.createElement("div");
      panel.className = "w-drawer-panel";
      panel.id = panelId;
      panel.hidden = true;
      const list = document.createElement("div");
      list.className = "w-drawer-list";
      list.setAttribute("role", "list");
      panel.appendChild(list);

      wrap.appendChild(toggleBtn);
      wrap.appendChild(panel);
      refs.drawerToggleBtn = toggleBtn;
      refs.drawerCountEl = $(".w-drawer-count", toggleBtn);
      refs.drawerPanelEl = panel;
      refs.drawerListEl = list;
    }

    const isOpen = worshipRenderState.openDrawers.has(st.id);
    const expandedStr = String(isOpen);
    if (refs.drawerToggleBtn.getAttribute("aria-expanded") !== expandedStr) {
      refs.drawerToggleBtn.setAttribute("aria-expanded", expandedStr);
    }
    wrap.classList.toggle("drawer-open", isOpen);
    if (refs.drawerPanelEl.hidden !== !isOpen) {
      refs.drawerPanelEl.hidden = !isOpen;
    }
    const countStr = String(attachedDeeds.length);
    if (refs.drawerCountEl.textContent !== countStr) {
      refs.drawerCountEl.textContent = countStr;
    }
    const toggleAriaLabel = buildAccessibleButtonLabel(
      ["أعمال مفاتيح", countStr],
      st && st.name ? `لوقت ${st.name}` : ""
    );
    if (refs.drawerToggleBtn.getAttribute("aria-label") !== toggleAriaLabel) {
      refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel);
    }

    const drawerSig = attachedDeeds.map(d => d.id).join(",");
    if (refs.drawerSig !== drawerSig) {
      refs.drawerListEl.innerHTML = "";
      attachedDeeds.forEach(deed => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "w-drawer-item sl";
        btn.setAttribute("role", "listitem");
        btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
        const body = document.createElement("span");
        body.className = "w-drawer-item-body";
        const titleEl = document.createElement("span");
        titleEl.className = "w-drawer-item-title";
        titleEl.textContent = deed.name || "";
        const metaEl = document.createElement("span");
        metaEl.className = "w-drawer-item-meta";
        metaEl.textContent = formatDeedDrawerMeta(deed);
        body.appendChild(titleEl);
        body.appendChild(metaEl);
        btn.appendChild(body);
        btn.insertAdjacentHTML("beforeend", ic("chevron_left", "s18 w-drawer-item-chev"));
        btn.onclick = e => {
          if (e) e.stopPropagation();
          if (deed.rawItem) openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: btn });
        };
        refs.drawerListEl.appendChild(btn);
      });
      refs.drawerSig = drawerSig;
    }
  } else if (refs.drawerToggleBtn) {
    refs.drawerToggleBtn.remove();
    if (refs.drawerPanelEl) refs.drawerPanelEl.remove();
    refs.drawerToggleBtn = null;
    refs.drawerCountEl = null;
    refs.drawerPanelEl = null;
    refs.drawerListEl = null;
    refs.drawerSig = null;
    wrap.classList.remove("drawer-open");
  }

  return wrap;
}

function getStrictUntimedDailyDeeds(anytimeDeeds, groupedMafatih) {
  const timedIds = new Set();
  if (groupedMafatih && typeof groupedMafatih.values === "function") {
    for (const list of groupedMafatih.values()) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (!entry) continue;
        if (entry.id != null) timedIds.add(String(entry.id));
        if (entry.rawItem && entry.rawItem.id != null) {
          timedIds.add(String(entry.rawItem.id));
          timedIds.add("m-" + entry.rawItem.id);
        }
      }
    }
  }
  const seen = new Set();
  const result = [];
  const src = Array.isArray(anytimeDeeds) ? anytimeDeeds : [];
  for (let i = 0; i < src.length; i++) {
    const deed = src[i];
    if (!deed) continue;
    if (deed.untimed !== true || deed.scheduleMode === "timed" || deed.time != null) continue;
    if (deed.rawItem && deed.rawItem.schedule_mode === "timed") continue;
    const rawId = deed.rawItem && deed.rawItem.id != null ? String(deed.rawItem.id) : null;
    const deedId = deed.id != null ? String(deed.id) : null;
    if ((rawId && timedIds.has(rawId)) || (deedId && timedIds.has(deedId))) continue;
    const dedupeKey = rawId || deedId;
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push(deed);
  }
  return result;
}

function isDesktopViewport() {
  return typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth >= 1024;
}

function syncAnytimeShelf(existingShelf, anytimeDeeds) {
  let shelf = existingShelf;
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf daily-untimed-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl";
    toggleBtn.id = "anytimeShelfToggle";
    toggleBtn.setAttribute("aria-controls", "anytimeShelfPanel");
    toggleBtn.innerHTML = `
      <span class="anytime-shelf-toggle-main">
        ${ic("auto_awesome", "s20")}
        <span style="min-width:0">
          <div class="anytime-shelf-title">أعمال ومناسبات اليوم</div>
          <div class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</div>
        </span>
      </span>
      <span class="anytime-shelf-right">
        <span class="anytime-shelf-badge" id="anytimeShelfCount"></span>
        ${ic("keyboard_arrow_down", "s20 anytime-shelf-chev")}
      </span>
    `;

    const panel = document.createElement("div");
    panel.className = "anytime-shelf-panel";
    panel.id = "anytimeShelfPanel";
    panel.hidden = true;

    const grid = document.createElement("div");
    grid.className = "anytime-shelf-grid";
    panel.appendChild(grid);

    toggleBtn.onclick = () => {
      const currentOpen = worshipRenderState.anytimeShelfOpen === null
        ? isDesktopViewport()
        : Boolean(worshipRenderState.anytimeShelfOpen);
      const nextOpen = !currentOpen;
      worshipRenderState.anytimeShelfOpen = nextOpen;
      toggleBtn.setAttribute("aria-expanded", String(nextOpen));
      panel.hidden = !nextOpen;
      shelf.classList.toggle("is-open", nextOpen);
    };

    shelf.appendChild(toggleBtn);
    shelf.appendChild(panel);
    shelf._refs = {
      toggleBtn,
      countEl: $("#anytimeShelfCount", toggleBtn),
      panel,
      grid,
      deedSig: null
    };
  }

  const refs = shelf._refs;
  const isOpen = worshipRenderState.anytimeShelfOpen === null
    ? isDesktopViewport()
    : Boolean(worshipRenderState.anytimeShelfOpen);
  if (refs.toggleBtn.getAttribute("aria-expanded") !== String(isOpen)) {
    refs.toggleBtn.setAttribute("aria-expanded", String(isOpen));
  }
  if (refs.panel.hidden !== !isOpen) {
    refs.panel.hidden = !isOpen;
  }
  shelf.classList.toggle("is-open", isOpen);
  const badgeText = `${anytimeDeeds.length} عمل`;
  if (refs.countEl.textContent !== badgeText) {
    refs.countEl.textContent = badgeText;
  }

  const deedSig = anytimeDeeds.map(d => d.id).join(",");
  if (refs.deedSig !== deedSig) {
    refs.grid.innerHTML = "";
    anytimeDeeds.forEach(deed => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shelf-deed-btn sl";
      btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
      const titleEl = document.createElement("span");
      titleEl.className = "shelf-deed-title";
      titleEl.textContent = deed.name || "";
      const metaEl = document.createElement("span");
      metaEl.className = "shelf-deed-meta";
      const pillEl = document.createElement("span");
      pillEl.className = "shelf-deed-pill";
      pillEl.textContent = deed.isOccasion ? "مناسبة اليوم" : (deed.isWeekly ? "أسبوعي" : "يومي");
      metaEl.appendChild(pillEl);
      if (deed.kind) {
        const kindEl = document.createElement("span");
        kindEl.textContent = deed.kind;
        metaEl.appendChild(kindEl);
      }
      btn.appendChild(titleEl);
      btn.appendChild(metaEl);
      btn.onclick = () => {
        if (deed.rawItem) openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: btn });
      };
      refs.grid.appendChild(btn);
    });
    refs.deedSig = deedSig;
  }

  return shelf;
}

function renderDailyUntimedSidebar(anytimeDeeds) {
  const wrap = $("#dailyUntimedWrap");
  if (!wrap) return;
  if (!Array.isArray(anytimeDeeds) || anytimeDeeds.length === 0) {
    wrap.hidden = true;
    wrap.innerHTML = "";
    return;
  }
  const existingShelf = wrap.querySelector(".anytime-shelf");
  const shelf = syncAnytimeShelf(existingShelf, anytimeDeeds);
  if (shelf.parentNode !== wrap) {
    wrap.innerHTML = "";
    wrap.appendChild(shelf);
  }
  wrap.hidden = false;
}

function renderWorshipSections(now, stations) {
  const rawCoreStations = worshipCache.coreStations || stations.filter(s => s.isCore);
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));

  const filters = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function")
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  const filtered = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function")
    ? WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters)
    : { coreStations: rawCoreStations, groupedMafatih: rawGroupedMafatih, anytimeDeeds: rawAnytimeDeeds };

  const coreStations = filtered.coreStations;
  const groupedMafatih = filtered.groupedMafatih;
  const anytimeDeeds = getStrictUntimedDailyDeeds(filtered.anytimeDeeds, groupedMafatih);

  const { activeNow, upcoming, endedFixed } = partitionStations(now, coreStations);
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const container = $("#worshipSections");
  if (!container) return;
  const filterSig = filters
    ? `${filters.nightPrayer ? 1 : 0}${filters.nawafil ? 1 : 0}${filters.taqibat ? 1 : 0}${filters.adhkar ? 1 : 0}`
    : "1111";
  const groupSig = list => list.map(st => `${st.id}@${st.time ? fmtTime(st.time) : "anytime"}|${st.name}|${(groupedMafatih.get(st.id) || []).length}`).join(",");
  const anytimeSig = anytimeDeeds.map(d => d.id).join(",");
  const nextSignature = `${dateKey}|f:${filterSig}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${anytimeSig}`;

  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0) {
    return;
  }

  const activeEl = document.activeElement;
  const focusInsideSections = Boolean(activeEl && container.contains(activeEl));

  renderDailySummary(coreStations, now);

  const existingWraps = new Map();
  container.querySelectorAll(".w-card-wrap[data-station-id]").forEach(el => {
    const id = el.dataset.stationId;
    if (!existingWraps.has(id)) {
      existingWraps.set(id, el);
    } else {
      el.remove();
    }
  });

  const existingPrayerGroups = new Map();
  container.querySelectorAll(".prayer-group[data-prayer-group]").forEach(el => {
    const id = el.dataset.prayerGroup;
    if (!existingPrayerGroups.has(id)) {
      existingPrayerGroups.set(id, el);
    } else {
      el.remove();
    }
  });

  const existingHeads = new Map();
  const existingGrids = new Map();
  let existingShelf = null;
  for (let i = 0; i < container.children.length; i++) {
    const ch = container.children[i];
    if (ch.classList.contains("sec-title") && ch.dataset && ch.dataset.sectionHead) {
      existingHeads.set(ch.dataset.sectionHead, ch);
    } else if (ch.classList.contains("two-col-grid") && ch.dataset && ch.dataset.sectionMode) {
      existingGrids.set(ch.dataset.sectionMode, ch);
    } else if (ch.classList.contains("anytime-shelf")) {
      existingShelf = ch;
    }
  }

  const groups = [
    { title: "النشطة الآن", icon: "play_circle", items: activeNow, mode: "active" },
    { title: "الأوقات القادمة", icon: "upcoming", items: upcoming, mode: "upcoming" },
    { title: "المنتهية اليوم", icon: "history", items: endedFixed, mode: "ended" }
  ];

  const desiredTopLevel = [];
  const activeGroupEntries = [];
  const firstHeadMode = groups.find(g => g.items.length)?.mode || null;
  const targetFilterHeadMode = activeNow.length ? "active" : firstHeadMode;
  const isDesktop = isWorshipOptionsDesktop();
  const toggleBtn = worshipOptionsDisclosureEl ? ensureWorshipOptionsToggleBtn() : null;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g.items.length) continue;

    let head = existingHeads.get(g.mode);
    if (!head) {
      head = document.createElement("div");
      head.className = "sec-title";
      head.dataset.sectionHead = g.mode;
      head.innerHTML = `<span class="sec-title-main">${ic(g.icon, "s18")}${g.title}</span>`;
    }

    const isFilterHead = Boolean(toggleBtn && g.mode === targetFilterHeadMode);
    head.classList.toggle("sec-title-has-filter", isFilterHead);
    if (isFilterHead) {
      if (toggleBtn.parentNode !== head) {
        head.appendChild(toggleBtn);
      }
    } else if (toggleBtn && toggleBtn.parentNode === head) {
      toggleBtn.remove();
    }

    let grid = existingGrids.get(g.mode);
    if (!grid) {
      grid = document.createElement("div");
      grid.className = "two-col-grid";
      grid.dataset.sectionMode = g.mode;
    }

    desiredTopLevel.push(head);
    if (isFilterHead && !isDesktop && worshipOptionsDisclosureEl) {
      desiredTopLevel.push(worshipOptionsDisclosureEl);
    }
    desiredTopLevel.push(grid);
    activeGroupEntries.push({ g, grid });
  }

  renderDailyUntimedSidebar(anytimeDeeds);

  // Ensure headings and grids are connected in canonical order before moving cards
  reconcileChildOrder(container, desiredTopLevel);
  syncWorshipOptionsState();

  const createDivider = () => {
    const hr = document.createElement("hr");
    hr.className = "worship-group-divider";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  };

  for (let i = 0; i < activeGroupEntries.length; i++) {
    const { g, grid } = activeGroupEntries[i];
    const blocks = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.groupSectionStations === "function")
      ? WorshipSchedule.groupSectionStations(g.items, { mode: g.mode })
      : [{ type: "standalone", items: g.items }];

    const desiredGridChildren = [];
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[b];
      if (b > 0) {
        desiredGridChildren.push(createDivider());
      }
      if (block.type === "prayer-group") {
        const prayerSt = block.prayer;
        let groupEl = existingPrayerGroups.get(prayerSt.id);
        if (groupEl) {
          existingPrayerGroups.delete(prayerSt.id);
        } else {
          groupEl = document.createElement("div");
          groupEl.className = "prayer-group";
          groupEl.dataset.prayerGroup = prayerSt.id;
        }
        groupEl.dataset.sectionMode = g.mode;

        const existingPrayerWrap = existingWraps.get(prayerSt.id) || null;
        if (existingPrayerWrap) existingWraps.delete(prayerSt.id);
        const prayerAttached = groupedMafatih.get(prayerSt.id) || [];
        const prayerWrap = syncWorshipCardWrap(existingPrayerWrap, prayerSt, g.mode, dateKey, prayerAttached);
        prayerWrap.classList.add("is-obligatory-prayer");

        const preList = Array.isArray(block.preAssociated) ? block.preAssociated : [];
        const postList = Array.isArray(block.postAssociated)
          ? block.postAssociated
          : (Array.isArray(block.associated) && !Array.isArray(block.preAssociated) ? block.associated : []);

        const desiredGroupChildren = [];
        const buildAssocSlot = (slotName, list) => {
          let actsGrid = groupEl.querySelector(`:scope > .prayer-group-acts[data-slot="${slotName}"]`);
          if (!actsGrid) {
            actsGrid = document.createElement("div");
            actsGrid.className = `prayer-group-acts prayer-group-${slotName}`;
            actsGrid.dataset.slot = slotName;
          }
          const assocWraps = list.map(assocSt => {
            const existingAssoc = existingWraps.get(assocSt.id) || null;
            if (existingAssoc) existingWraps.delete(assocSt.id);
            const assocAttached = groupedMafatih.get(assocSt.id) || [];
            const assocWrap = syncWorshipCardWrap(existingAssoc, assocSt, g.mode, dateKey, assocAttached);
            assocWrap.classList.remove("is-obligatory-prayer");
            return assocWrap;
          });
          reconcileChildOrder(actsGrid, assocWraps);
          return actsGrid;
        };

        if (preList.length > 0) {
          desiredGroupChildren.push(buildAssocSlot("pre", preList));
        }
        desiredGroupChildren.push(prayerWrap);
        if (postList.length > 0) {
          desiredGroupChildren.push(buildAssocSlot("post", postList));
        }

        groupEl.classList.toggle("has-pre", preList.length > 0);
        groupEl.classList.toggle("has-post", postList.length > 0);
        reconcileChildOrder(groupEl, desiredGroupChildren);
        desiredGridChildren.push(groupEl);
      } else {
        for (let k = 0; k < block.items.length; k++) {
          const st = block.items[k];
          const existing = existingWraps.get(st.id) || null;
          if (existing) existingWraps.delete(st.id);
          const attachedDeeds = groupedMafatih.get(st.id) || [];
          const wrap = syncWorshipCardWrap(existing, st, g.mode, dateKey, attachedDeeds);
          const isObligatory = Boolean(st && (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)));
          wrap.classList.toggle("is-obligatory-prayer", isObligatory);
          desiredGridChildren.push(wrap);
        }
      }
    }
    reconcileChildOrder(grid, desiredGridChildren);
  }

  // Remove any stale wraps and prayer groups no longer present
  existingWraps.forEach(el => el.remove());
  existingPrayerGroups.forEach(el => el.remove());

  worshipRenderState.sectionsSignature = nextSignature;

  if (focusInsideSections) {
    if (activeEl && container.contains(activeEl)) {
      if (document.activeElement !== activeEl) {
        activeEl.focus({ preventScroll: true });
      }
    } else {
      const fallbackCard = container.querySelector(".w-card");
      if (fallbackCard) fallbackCard.focus({ preventScroll: true });
    }
  }
}

function refreshWorshipProgressUI() {
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey();
  const activeCoreStations = getActiveFilteredCoreStations();
  if (activeCoreStations.length) {
    renderDailySummary(activeCoreStations);
  }
  const stationMap = new Map(state.stations.map(s => [s.id, s]));
  $$("#worshipSections .w-card-wrap[data-item-id]").forEach(wrap => {
    const itemId = wrap.dataset.itemId;
    const st = stationMap.get(itemId);
    const card = $(".w-card", wrap);
    const chkBtn = $(".card-check-btn", wrap);
    const totalSteps = st ? getStationTotalSteps(st) : parseInt(card?.dataset.totalSteps || "0", 10);
    if (card) card.dataset.totalSteps = String(totalSteps);
    const prog = getItemProgress(dateKey, itemId);
    wrap.classList.toggle("is-done", prog.done);
    if (card) {
      card.classList.toggle("is-done", prog.done);
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const isEnded = wrap.classList.contains("ended-fixed");
        foot.innerHTML = `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)}`;
      }
    }
    if (chkBtn) {
      chkBtn.setAttribute("aria-pressed", String(prog.done));
      chkBtn.setAttribute("aria-label", getCompletionAriaLabel(st ? st.name : "", prog.done));
      setSvgIcon($(".ms", chkBtn), prog.done ? "check_circle-fill" : "radio_button_unchecked");
    }
  });
}

function loadFiredAlerts(todayKey) {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const prefix = `${todayKey}-`;
      Object.keys(raw).forEach(k => {
        if (k.startsWith(prefix) && raw[k]) out[k] = true;
      });
    }
  } catch {}
  return out;
}

function saveFiredAlerts(firedMap, todayKey) {
  const pruned = {};
  const prefix = `${todayKey}-`;
  Object.keys(firedMap || {}).forEach(k => {
    if (k.startsWith(prefix) && firedMap[k]) pruned[k] = true;
  });
  try {
    localStorage.setItem(FIRED_ALERTS_KEY, JSON.stringify(pruned));
  } catch {}
}

function showPrayerNotification(title, options) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if ("serviceWorker" in navigator && typeof navigator.serviceWorker.getRegistration === "function") {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (reg && reg.active && typeof reg.showNotification === "function") {
        return reg.showNotification(title, options);
      }
      new Notification(title, options);
    }).catch(() => {
      try { new Notification(title, options); } catch {}
    });
    return;
  }
  try { new Notification(title, options); } catch {}
}

const MAX_STATION_TIMEOUT_MS = 2147483647;
const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;
let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let lastSwScheduleSig = null;
let alertAudioCtx = null;

function getEffectiveAlertPrefs(override) {
  const src = override || (typeof state !== "undefined" && state ? state.alertPrefs : null);
  if (typeof normalizeAlertPrefs === "function") return normalizeAlertPrefs(src);
  const raw = src && typeof src === "object" && !Array.isArray(src) ? src : {};
  const validModes = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);
  const soundMode = validModes.has(raw.soundMode) ? raw.soundMode : "soft";
  const rawPreMins = Number(raw.preAlertMinutes);
  const preAlertMinutes = [0, 5, 10, 15].includes(rawPreMins) ? rawPreMins : 0;
  return {
    fajr: typeof raw.fajr === "boolean" ? raw.fajr : true,
    shuruq: typeof raw.shuruq === "boolean" ? raw.shuruq : true,
    dhuhr: typeof raw.dhuhr === "boolean" ? raw.dhuhr : true,
    asr: typeof raw.asr === "boolean" ? raw.asr : true,
    maghrib: typeof raw.maghrib === "boolean" ? raw.maghrib : true,
    isha: typeof raw.isha === "boolean" ? raw.isha : true,
    imsak: typeof raw.imsak === "boolean" ? raw.imsak : false,
    midnight: typeof raw.midnight === "boolean" ? raw.midnight : false,
    extraStations: typeof raw.extraStations === "boolean" ? raw.extraStations : false,
    preAlertMinutes,
    soundMode
  };
}

const EXTRA_ALERT_STATION_IDS = new Set([
  "fajr", "nafila_fajr", "bayn", "morning_deeds", "nafila_dhuhr", "nafila_asr",
  "ghuroob", "nafila_maghrib", "ghufayla", "watira", "layl", "sahar"
]);

function getStationAlertPrefKey(stationId) {
  if (stationId === "subh") return "fajr";
  if (stationId === "shuruq") return "shuruq";
  if (stationId === "dhuhr") return "dhuhr";
  if (stationId === "asr") return "asr";
  if (stationId === "maghrib") return "maghrib";
  if (stationId === "isha") return "isha";
  if (stationId === "imsak") return "imsak";
  if (stationId === "midnight") return "midnight";
  if (EXTRA_ALERT_STATION_IDS.has(stationId)) return "extraStations";
  return null;
}

function getAlertSpecialStations(now) {
  if (typeof worshipCache !== "undefined" && worshipCache && worshipCache.alertSpecials) {
    return worshipCache.alertSpecials;
  }
  if (typeof getCachedBaseTimes === "function") {
    const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah, isAfterSunset, isPreFajr } = getCachedBaseTimes(now);
    const dayPt = isAfterSunset && nextBaseTimes ? nextBaseTimes.pt : baseTimes.pt;
    const eveningSunnah = baseTimes.sunnah;
    const resolvedOngoing = ongoingSunnah || baseTimes.prevSunnah || (prevBaseTimes ? prevBaseTimes.sunnah : null);
    const activeMidnightSunnah = (isPreFajr && resolvedOngoing && now <= resolvedOngoing.middleOfTheNight)
      ? resolvedOngoing
      : null;
    return WorshipSchedule.buildAlertSpecialStations(dayPt, eveningSunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  }
  return {};
}

function buildAlertStations(now, stations, alertPrefsOverride) {
  const prefs = getEffectiveAlertPrefs(alertPrefsOverride);
  const byId = new Map();
  (stations || []).forEach(st => {
    if (!st || !st.id || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (prefKey && !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });

  const specials = getAlertSpecialStations(now);
  if (prefs.shuruq && !byId.has("shuruq") && specials.shuruq && specials.shuruq.time) {
    byId.set("shuruq", specials.shuruq);
  }
  if (prefs.imsak && !byId.has("imsak") && specials.imsak && specials.imsak.time) {
    byId.set("imsak", specials.imsak);
  }
  if (prefs.midnight && !byId.has("midnight") && specials.midnight && specials.midnight.time) {
    byId.set("midnight", specials.midnight);
  }

  const baseStations = [...byId.values()];
  const result = [...baseStations];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    baseStations.forEach(st => {
      if (!st || !st.id || EXTRA_ALERT_STATION_IDS.has(st.id)) return;
      if (!st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * 60 * 1000),
        targetTime: st.time
      });
    });
  }

  return result.sort((a, b) => a.time.getTime() - b.time.getTime());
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

let activeAdhanAudio = null;
let activeAdhanBlobUrl = null;
let activeAdhanClipId = null;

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
    playBtn.onclick = () => {
      const clipId = playBtn.dataset.clipId || getEffectiveAlertPrefs().soundMode;
      const label = playBtn.dataset.stationName || "";
      playAdhanClip(clipId, { fromUserGesture: true, stationName: label });
    };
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
    if (opts.clipId) playBtn.dataset.clipId = opts.clipId;
    if (opts.stationName) playBtn.dataset.stationName = opts.stationName;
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
  const stationName = stationNameOverride || ADHAN_STATION_LABELS[prayerId] || "";
  if (isAdhanClipMode(prefs.soundMode)) {
    return playAdhanClip(prefs.soundMode, { fromUserGesture: true, stationId: prayerId, stationName });
  }
  const played = playAlertChime(prefs.soundMode, { fromUserGesture: true });
  return { played, reason: played ? "chime" : "blocked" };
}

function buildSwSchedulePayload(now, stations) {
  const dayKey = now.toDateString();
  const timezone = (typeof state !== "undefined" && state.location && state.location.tz) ? state.location.tz : "";
  const prefs = getEffectiveAlertPrefs();
  const alertStations = buildAlertStations(now, stations);
  const items = [];
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    if (st.isPreAlert) {
      const targetFmt = fmtTime(st.targetTime || st.time);
      items.push({
        id: st.id,
        baseStationId: st.baseStationId || st.id,
        isPreAlert: true,
        preAlertMinutes: st.preAlertMinutes,
        name: st.name,
        title: `مفاتيح الجنان — تذكير قبل ${st.name}`,
        body: `بعد ${st.preAlertMinutes} دقائق يحين وقت ${st.name} (${targetFmt})`,
        timeMs: st.time.getTime(),
        formattedTime: targetFmt,
        tag: `${dayKey}-${st.id}`
      });
    } else {
      items.push({
        id: st.id,
        name: st.name,
        timeMs: st.time.getTime(),
        formattedTime: fmtTime(st.time),
        tag: `${dayKey}-${st.id}`
      });
    }
  });
  return {
    dayKey,
    timezone,
    preAlertMinutes: prefs.preAlertMinutes,
    catchupMs: ALERT_CATCHUP_MS,
    updatedAt: now.getTime(),
    stations: items
  };
}

function notifyServiceWorkerAlertFired(tag, dayKey) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const msg = { type: "MARK_PRAYER_FIRED", tag, dayKey };
  try {
    if (navigator.serviceWorker.controller && typeof navigator.serviceWorker.controller.postMessage === "function") {
      navigator.serviceWorker.controller.postMessage(msg);
      return;
    }
    if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(reg => {
        if (reg && reg.active && typeof reg.active.postMessage === "function") {
          reg.active.postMessage(msg);
        }
      }).catch(() => {});
    }
  } catch {}
}

function syncScheduleToServiceWorker(now, stations, force = false) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (!("Notification" in window) || Notification.permission !== "granted") return null;
  const payload = buildSwSchedulePayload(now, stations);
  const sig = `${payload.dayKey}|${payload.timezone}|${payload.preAlertMinutes || 0}|${payload.stations.map(s => `${s.id}:${s.timeMs}:${s.formattedTime}:${s.name}:${s.isPreAlert ? 1 : 0}`).join(",")}`;
  if (!force && sig === lastSwScheduleSig) return payload;
  lastSwScheduleSig = sig;

  const postToReg = reg => {
    if (!reg) return;
    const target = reg.active || navigator.serviceWorker.controller;
    if (target && typeof target.postMessage === "function") {
      try { target.postMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule: payload }); } catch {}
    }
    if (reg.periodicSync && typeof reg.periodicSync.register === "function") {
      const registerPeriodic = () => {
        try {
          reg.periodicSync.register(SW_PERIODIC_SYNC_TAG, { minInterval: SW_PERIODIC_SYNC_MIN_INTERVAL_MS }).catch(() => {});
        } catch {}
      };
      if (navigator.permissions && typeof navigator.permissions.query === "function") {
        navigator.permissions.query({ name: "periodic-background-sync" }).then(status => {
          if (status && status.state === "granted") registerPeriodic();
        }).catch(() => {});
      } else {
        registerPeriodic();
      }
    }
  };

  try {
    if (navigator.serviceWorker.ready && typeof navigator.serviceWorker.ready.then === "function") {
      navigator.serviceWorker.ready.then(postToReg).catch(() => {});
    } else if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(postToReg).catch(() => {});
    }
  } catch {}
  return payload;
}

function scheduleNextStationAlert(now, stations) {
  if (!("Notification" in window) || Notification.permission !== "granted") {
    if (nextStationAlertTimer !== null) {
      clearTimeout(nextStationAlertTimer);
      nextStationAlertTimer = null;
      nextStationAlertTargetMs = null;
    }
    return null;
  }
  const nowMs = now.getTime();
  const alertStations = buildAlertStations(now, stations);
  let nextStation = null;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const t = st.time.getTime();
    if (t > nowMs && (!nextStation || t < nextStation.time.getTime())) {
      nextStation = st;
    }
  });

  if (!nextStation) {
    if (nextStationAlertTimer !== null) {
      clearTimeout(nextStationAlertTimer);
      nextStationAlertTimer = null;
      nextStationAlertTargetMs = null;
    }
    return null;
  }

  const targetMs = nextStation.time.getTime();
  const delay = Math.min(Math.max(0, targetMs - nowMs), MAX_STATION_TIMEOUT_MS);
  if (nextStationAlertTimer !== null && nextStationAlertTargetMs === targetMs) {
    return { id: nextStation.id, time: targetMs, delay };
  }
  if (nextStationAlertTimer !== null) {
    clearTimeout(nextStationAlertTimer);
  }
  nextStationAlertTargetMs = targetMs;
  nextStationAlertTimer = setTimeout(() => {
    nextStationAlertTimer = null;
    nextStationAlertTargetMs = null;
    if (typeof tickWorshipClock === "function") tickWorshipClock();
  }, delay);
  return { id: nextStation.id, time: targetMs, delay };
}

function checkStationNotifications(now, stations) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const keyPrefix = now.toDateString();
  const alertStations = typeof buildAlertStations === "function" ? buildAlertStations(now, stations) : (stations || []);
  let changed = false;
  let firedMainStation = null;
  let firedPreAlert = false;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const elapsed = now.getTime() - st.time.getTime();
    const fk = `${keyPrefix}-${st.id}`;
    if (elapsed >= 0 && elapsed <= ALERT_CATCHUP_MS && !state.firedToday[fk]) {
      state.firedToday[fk] = true;
      changed = true;
      if (st.isPreAlert) {
        firedPreAlert = true;
        const targetFmt = fmtTime(st.targetTime || st.time);
        showPrayerNotification(`مفاتيح الجنان — تذكير قبل ${st.name}`, {
          body: `بعد ${st.preAlertMinutes} دقائق يحين وقت ${st.name} (${targetFmt})`,
          icon: "./assets/icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: "./index.html", stationId: st.id, baseStationId: st.baseStationId || st.id, stationName: st.name, isPreAlert: true }
        });
      } else {
        firedMainStation = st;
        showPrayerNotification(`مفاتيح الجنان — ${st.name}`, {
          body: `حان الآن وقت ${st.name} (${fmtTime(st.time)})`,
          icon: "./assets/icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: `./index.html?playAdhan=${encodeURIComponent(st.id)}`, stationId: st.id, stationName: st.name, isPreAlert: false }
        });
      }
      if (typeof notifyServiceWorkerAlertFired === "function") {
        notifyServiceWorkerAlertFired(fk, keyPrefix);
      }
    }
  });
  if (changed) {
    const prefs = typeof getEffectiveAlertPrefs === "function" ? getEffectiveAlertPrefs() : null;
    const isAdhan = Boolean(prefs && typeof isAdhanClipMode === "function" && isAdhanClipMode(prefs.soundMode));
    if (firedMainStation && isAdhan && typeof playAdhanClip === "function") {
      Promise.resolve(
        playAdhanClip(prefs.soundMode, {
          fromUserGesture: false,
          stationId: firedMainStation.id,
          stationName: firedMainStation.name
        })
      ).catch(() => {});
    } else if (firedPreAlert && isAdhan && typeof playAlertChime === "function") {
      playAlertChime("soft");
    } else if (typeof playAlertChime === "function") {
      playAlertChime();
    }
    saveFiredAlerts(state.firedToday, keyPrefix);
  }
}

function renderWorshipTimes() {
  const now = new Date();
  state.stationsDayKey = getIslamicDayKey(now);
  state.stations = buildWorshipStations(now);
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
  checkStationNotifications(now, coreStations);
  scheduleNextStationAlert(now, coreStations);
  syncScheduleToServiceWorker(now, coreStations);
  if (state.renderedTabs.tracker) {
    renderTrackerChecklist(now);
  } else {
    state.dirtyTabs.tracker = true;
  }
}

function tickWorshipClock() {
  const now = new Date();
  const hijriRolled = syncHijriRollover(now);
  const dayKey = getIslamicDayKey(now);
  if (hijriRolled || !state.stations.length || state.stationsDayKey !== dayKey || worshipCache.key !== getWorshipCacheKey(now)) {
    renderWorshipTimes();
    return;
  }
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
  checkStationNotifications(now, coreStations);
  scheduleNextStationAlert(now, coreStations);
}

const worshipOptionsDesktopMQ = typeof window !== "undefined" && typeof window.matchMedia === "function"
  ? window.matchMedia("(min-width: 840px)")
  : null;
const worshipOptionsDisclosureEl = $("#worshipOptionsDisclosure");
const worshipOptionsPanelEl = $("#worshipOptionsPanel");
let worshipOptionsToggleEl = $("#worshipOptionsToggle");
let mobileWorshipOptionsOpen = false;

function isWorshipOptionsDesktop() {
  return worshipOptionsDesktopMQ ? worshipOptionsDesktopMQ.matches : window.innerWidth >= 840;
}

function getMobileFilterAnchorHead(container) {
  if (!container) return null;
  return container.querySelector(':scope > .sec-title[data-section-head="active"]')
    || container.querySelector(':scope > .sec-title[data-section-head]');
}

function ensureWorshipOptionsToggleBtn() {
  if (worshipOptionsToggleEl) return worshipOptionsToggleEl;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "worship-filter-icon-btn sl";
  btn.id = "worshipOptionsToggle";
  btn.setAttribute("aria-label", "تصفية الأعمال الاختيارية والفضيلة");
  btn.title = "أعمال اختيارية وفضيلة";
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "worshipOptionsDisclosure");
  btn.innerHTML = `${ic("tune", "s20")}<span class="wo-filter-btn-badge" id="worshipFilterBtnBadge" aria-hidden="true" hidden>0</span>`;
  btn.onclick = () => {
    if (isWorshipOptionsDesktop()) return;
    mobileWorshipOptionsOpen = !mobileWorshipOptionsOpen;
    syncWorshipOptionsState();
  };
  worshipOptionsToggleEl = btn;
  syncWorshipToggleSummary();
  return btn;
}

function syncWorshipOptionsState() {
  const isDesktop = isWorshipOptionsDesktop();
  const tabTimes = $("#tab-times");
  const container = $("#worshipSections");
  const toggleBtn = worshipOptionsToggleEl;

  if (worshipOptionsDisclosureEl) {
    if (isDesktop) {
      if (tabTimes && container && worshipOptionsDisclosureEl.parentNode !== tabTimes) {
        tabTimes.insertBefore(worshipOptionsDisclosureEl, container);
      }
      worshipOptionsDisclosureEl.hidden = false;
      worshipOptionsDisclosureEl.classList.add("is-open");
      if (worshipOptionsPanelEl) worshipOptionsPanelEl.hidden = false;
    } else {
      const anchorHead = getMobileFilterAnchorHead(container);
      if (anchorHead && anchorHead.parentNode === container) {
        if (
          worshipOptionsDisclosureEl.parentNode !== container ||
          worshipOptionsDisclosureEl.previousElementSibling !== anchorHead
        ) {
          anchorHead.insertAdjacentElement("afterend", worshipOptionsDisclosureEl);
        }
      }
      worshipOptionsDisclosureEl.hidden = !mobileWorshipOptionsOpen;
      worshipOptionsDisclosureEl.classList.toggle("is-open", mobileWorshipOptionsOpen);
      if (worshipOptionsPanelEl) worshipOptionsPanelEl.hidden = !mobileWorshipOptionsOpen;
    }
  }

  if (toggleBtn) {
    const expanded = !isDesktop && mobileWorshipOptionsOpen;
    toggleBtn.setAttribute("aria-expanded", String(expanded));
    toggleBtn.classList.toggle("is-open", expanded);
  }
}

function syncWorshipToggleSummary() {
  const f = state.timerFilters || {};
  const filterCount = ["nightPrayer", "nawafil", "taqibat", "adhkar"].reduce((acc, k) => acc + (f[k] ? 1 : 0), 0);
  const toggleCount = WORSHIP_TOGGLES.reduce((acc, { stateKey }) => acc + (state[stateKey] ? 1 : 0), 0);
  const activeCount = filterCount + toggleCount;

  const badge = $("#worshipToggleCountBadge");
  if (badge) {
    badge.textContent = `مفعّل (${activeCount})`;
    badge.dataset.activeCount = String(activeCount);
  }

  const btnBadge = $("#worshipFilterBtnBadge");
  if (btnBadge) {
    btnBadge.textContent = String(activeCount);
    btnBadge.hidden = activeCount === 0;
  }

  if (worshipOptionsToggleEl) {
    worshipOptionsToggleEl.classList.toggle("has-active-filters", activeCount > 0);
    const label = activeCount > 0
      ? `تصفية الأعمال الاختيارية والفضيلة (${activeCount} مفعّل)`
      : "تصفية الأعمال الاختيارية والفضيلة";
    worshipOptionsToggleEl.setAttribute("aria-label", label);
    worshipOptionsToggleEl.title = label;
  }
}

WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
  const el = $(selector);
  if (!el) return;
  el.checked = state[stateKey];
  el.onchange = e => {
    state[stateKey] = e.target.checked;
    try { localStorage.setItem(storageKey, state[stateKey] ? "1" : "0"); } catch {}
    syncWorshipToggleSummary();
    renderWorshipTimes();
  };
});
syncWorshipToggleSummary();
syncWorshipOptionsState();

if (worshipOptionsDesktopMQ) {
  const onWorshipOptionsViewportChange = () => syncWorshipOptionsState();
  if (typeof worshipOptionsDesktopMQ.addEventListener === "function") {
    worshipOptionsDesktopMQ.addEventListener("change", onWorshipOptionsViewportChange);
  }
}

if (worshipOptionsDisclosureEl) {
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || isWorshipOptionsDesktop() || !mobileWorshipOptionsOpen) return;
    const active = document.activeElement;
    if (
      (active && worshipOptionsDisclosureEl.contains(active)) ||
      (worshipOptionsToggleEl && active === worshipOptionsToggleEl)
    ) {
      mobileWorshipOptionsOpen = false;
      syncWorshipOptionsState();
      if (worshipOptionsToggleEl) worshipOptionsToggleEl.focus();
    }
  });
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

let CAL_GREG_FMT;
try {
  CAL_GREG_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
} catch {
  CAL_GREG_FMT = new Intl.DateTimeFormat("ar-IQ", { day: "numeric", month: "long", year: "numeric" });
}
let CAL_GREG_MONTH_YEAR_FMT;
let CAL_GREG_MONTH_FMT;
try {
  CAL_GREG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long", year: "numeric" });
  CAL_GREG_MONTH_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long" });
} catch {
  CAL_GREG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("ar-IQ", { month: "long", year: "numeric" });
  CAL_GREG_MONTH_FMT = new Intl.DateTimeFormat("ar-IQ", { month: "long" });
}
const dayMatchCache = new Map();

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

const GLOBAL_SEARCH_PAGE_SIZE = 25;
const CAL_SEARCH_PAGE_SIZE = 20;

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

function precomputeSearchFields(items) {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    it._sTitle = normArSearch(it.title);
    it._sCal = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""}`);
    it._sOther = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)}`);
    const temporalLabel = `${getItemTemporalLabel(it)} ${it.temporal || ""}`;
    it._sGlobal = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${temporalLabel}`);
  }
}

function getGlobalSearchMatches(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const q = normArSearch(query);
  const tokens = q ? q.split(" ") : [];
  const tf = temporalFilter || "all";
  const typeF = typeFilter || "all";
  const catF = categoryFilter || "all";
  const matches = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!isPublishablePractice(it)) continue;
    if (tf === "saved") {
      if (!isItemInAnyCollection(it.id)) continue;
    } else if (tf !== "all" && getItemTemporalCategory(it) !== tf) {
      continue;
    }
    if (typeF !== "all") {
      const itemType = typeof it.type === "string" ? it.type.trim() : "";
      if (itemType !== typeF) continue;
    }
    if (catF !== "all" && catF !== "الكل") {
      if (getCanonicalShelf(it) !== catF) continue;
    }
    if (tokens.length) {
      const hay = typeof it._sGlobal === "string"
        ? it._sGlobal
        : normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""}`);
      if (!matchesAllTokens(hay, tokens)) continue;
    }
    matches.push(it);
  }
  if (tokens.length) {
    matches.sort((a, b) => {
      const aTitle = typeof a._sTitle === "string" ? a._sTitle : normArSearch(a.title);
      const bTitle = typeof b._sTitle === "string" ? b._sTitle : normArSearch(b.title);
      return titleMatchRank(bTitle, tokens) - titleMatchRank(aTitle, tokens);
    });
  }
  return matches;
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

function buildCalendarEveContext(y, m, d, mLen, dow, gMonth, gDay, targetGreg = null) {
  let nextH = null;
  let eveMLen = mLen;
  if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && typeof addHijriDays === "function") {
    const resolvedMLen = Number.isInteger(mLen) ? mLen : (typeof monthLen === "function" ? monthLen(y, m) : 30);
    if (d < resolvedMLen) {
      nextH = { year: y, month: m, day: d + 1 };
      eveMLen = resolvedMLen;
    } else {
      nextH = addHijriDays({ year: y, month: m, day: d }, 1);
      if (nextH.month === m && nextH.day > resolvedMLen) {
        nextH = { year: m === 12 ? y + 1 : y, month: m === 12 ? 1 : m + 1, day: 1 };
      }
      eveMLen = typeof monthLen === "function" ? monthLen(nextH.year, nextH.month) : 30;
    }
  } else if (Number.isInteger(m) && Number.isInteger(d)) {
    if (Number.isInteger(mLen) && d >= mLen) {
      const nextY = Number.isInteger(y) ? (m === 12 ? y + 1 : y) : null;
      const nextM = m === 12 ? 1 : m + 1;
      nextH = { year: nextY, month: nextM, day: 1 };
      eveMLen = (Number.isInteger(nextY) && typeof monthLen === "function") ? monthLen(nextY, nextM) : 30;
    } else {
      nextH = { year: Number.isInteger(y) ? y : null, month: m, day: d + 1 };
      eveMLen = mLen;
    }
  }

  const eveDow = Number.isInteger(dow) ? (dow + 1) % 7 : dow;
  let eveGMonth = gMonth;
  let eveGDay = gDay;
  let baseGreg = targetGreg && typeof targetGreg.getTime === "function" && !Number.isNaN(targetGreg.getTime())
    ? targetGreg
    : null;
  if (!baseGreg && Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && typeof hijriToGregorian === "function") {
    const candidate = hijriToGregorian(y, m, d);
    if (
      candidate &&
      typeof candidate.getTime === "function" &&
      !Number.isNaN(candidate.getTime()) &&
      (!Number.isInteger(gMonth) || candidate.getMonth() + 1 === gMonth) &&
      (!Number.isInteger(gDay) || candidate.getDate() === gDay)
    ) {
      baseGreg = candidate;
    }
  }
  if (baseGreg) {
    const nextGreg = new Date(baseGreg.getFullYear(), baseGreg.getMonth(), baseGreg.getDate() + 1);
    eveGMonth = nextGreg.getMonth() + 1;
    eveGDay = nextGreg.getDate();
  } else if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    const nextGreg = new Date(2001, gMonth - 1, gDay + 1);
    eveGMonth = nextGreg.getMonth() + 1;
    eveGDay = nextGreg.getDate();
  }

  return {
    year: nextH ? nextH.year : null,
    month: nextH ? nextH.month : m,
    day: nextH ? nextH.day : d,
    mLen: eveMLen,
    dow: eveDow,
    gMonth: eveGMonth,
    gDay: eveGDay
  };
}

function resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const mode = options && options.mode === "prayer_times" ? "prayer_times" : "calendar";
  const dayCtx = { year: y, month: m, day: d, mLen, dow, gMonth, gDay };
  if (mode === "prayer_times") {
    const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;
    return {
      mode,
      dayCtx,
      eveCtx: { year: y, month: m, day: d, mLen, dow: eveDow, gMonth, gDay }
    };
  }
  const eveOpt = options && (options.eveDate || options.eveContext);
  if (eveOpt && typeof eveOpt === "object") {
    const fallbackEve = buildCalendarEveContext(y, m, d, mLen, dow, gMonth, gDay, options && options.targetGreg);
    return {
      mode,
      dayCtx,
      eveCtx: {
        year: Number.isInteger(eveOpt.year) ? eveOpt.year : fallbackEve.year,
        month: Number.isInteger(eveOpt.month) ? eveOpt.month : fallbackEve.month,
        day: Number.isInteger(eveOpt.day) ? eveOpt.day : fallbackEve.day,
        mLen: Number.isInteger(eveOpt.mLen) ? eveOpt.mLen : fallbackEve.mLen,
        dow: Number.isInteger(eveOpt.dow) ? eveOpt.dow : (Number.isInteger(options && options.eveDow) ? options.eveDow : fallbackEve.dow),
        gMonth: Number.isInteger(eveOpt.gMonth) ? eveOpt.gMonth : fallbackEve.gMonth,
        gDay: Number.isInteger(eveOpt.gDay) ? eveOpt.gDay : fallbackEve.gDay
      }
    };
  }
  const eveCtx = buildCalendarEveContext(y, m, d, mLen, dow, gMonth, gDay, options && options.targetGreg);
  if (Number.isInteger(options && options.eveDow)) {
    eveCtx.dow = options.eveDow;
  }
  return { mode, dayCtx, eveCtx };
}

function matchesCalendarRuleOnDate(rule, m, d, mLen, dow, gMonth, gDay) {
  switch (rule.type) {
    case "hijri_date":
      if (m !== rule.month) return false;
      if (Array.isArray(rule.days)) return rule.days.includes(d);
      if (typeof rule.start_day === "number" && typeof rule.end_day === "number") {
        return d >= rule.start_day && d <= rule.end_day;
      }
      return false;
    case "hijri_month":
      return m === rule.month;
    case "hijri_last_day":
      return m === rule.month && d === mLen;
    case "hijri_monthly":
      if (Array.isArray(rule.days) && rule.days.includes(d)) return true;
      if (rule.last_day === true && d === mLen) return true;
      return false;
    case "weekday":
      return Array.isArray(rule.days_of_week) && rule.days_of_week.includes(dow);
    case "hijri_month_weekday":
      if (m !== rule.month || dow !== rule.day_of_week) return false;
      if (rule.occurrence != null) {
        return Math.floor((d - 1) / 7) + 1 === rule.occurrence;
      }
      return true;
    case "solar_date":
      if (gMonth !== rule.month) return false;
      return rule.day == null || gDay === rule.day;
    default:
      return false;
  }
}

function getCalendarRulePhaseFlags(rule, ew) {
  const ruleHasEveFlag = typeof rule.is_eve === "boolean" || typeof rule.include_eve === "boolean";
  const ewHasEveFlag = Boolean(ew && (typeof ew.is_eve === "boolean" || typeof ew.include_eve === "boolean"));
  let isEve = false;
  let includeEve = false;
  if (ruleHasEveFlag) {
    isEve = rule.is_eve === true;
    includeEve = rule.include_eve === true;
  } else if (ewHasEveFlag) {
    isEve = ew.is_eve === true;
    includeEve = ew.include_eve === true;
  } else if (ew && isNocturnalAnchor(ew.start_anchor)) {
    isEve = true;
  }
  return { isEve, includeEve };
}

function matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay, options = {}) {
  return resolveCalendarRuleBuckets(rule, null, m, d, mLen, dow, gMonth, gDay, options).matched;
}

function matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (typeof spec.solar_month === "number") {
    if (gMonth !== spec.solar_month) return false;
    return spec.solar_day == null || gDay === spec.solar_day;
  }
  if (typeof spec.hijri_month === "number" && m !== spec.hijri_month) {
    return false;
  }
  if (Array.isArray(spec.weekdays)) {
    if (!spec.weekdays.includes(dow)) return false;
    if (typeof spec.weekday_occurrence === "number") {
      return Math.floor((d - 1) / 7) + 1 === spec.weekday_occurrence;
    }
    return true;
  }
  if (spec.all_month === true) return typeof spec.hijri_month === "number" && m === spec.hijri_month;
  if (spec.hijri_last_day === true) return d === mLen;
  if (typeof spec.hijri_day === "number") return d === spec.hijri_day;
  if (Array.isArray(spec.hijri_days)) return spec.hijri_days.includes(d);
  if (spec.hijri_day_range && typeof spec.hijri_day_range.start === "number" && typeof spec.hijri_day_range.end === "number") {
    return d >= spec.hijri_day_range.start && d <= spec.hijri_day_range.end;
  }
  return false;
}

function matchesExecutionWindowOnDate(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") {
    return Array.isArray(ew.weekdays) && ew.weekdays.includes(dow);
  }
  if (ew.recurrence === "monthly" || ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      for (let i = 0; i < ew.dates.length; i++) {
        if (matchesExecutionDateSpec(ew.dates[i], m, d, mLen, dow, gMonth, gDay)) return true;
      }
      return false;
    }
    return matchesExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function getExecutionWindowPhaseFlags(ew) {
  if (ew.recurrence === "weekly") {
    const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
    return { isEve: ewPhase === "night", includeEve: ewPhase === "both" };
  }
  if (ew.is_eve === true) return { isEve: true, includeEve: false };
  if (ew.include_eve === true) return { isEve: false, includeEve: true };
  if (ew.is_eve !== false && isNocturnalAnchor(ew.start_anchor)) {
    return { isEve: true, includeEve: false };
  }
  return { isEve: false, includeEve: false };
}

function matchesExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  return resolveExecutionWindowBuckets(ew, m, d, mLen, dow, gMonth, gDay, options).matched;
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
}

function resolveCalendarRuleBuckets(rule, ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!rule || typeof rule !== "object") return { matched: false, night: false, day: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(null, m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getCalendarRulePhaseFlags(rule, ew);

  if (isEve) {
    const mEve = matchesCalendarRuleOnDate(rule, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mEve, night: mEve, day: false };
  }
  if (includeEve) {
    const mDay = matchesCalendarRuleOnDate(rule, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
    const mEve = matchesCalendarRuleOnDate(rule, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mDay || mEve, night: mEve, day: mDay };
  }
  const mDay = matchesCalendarRuleOnDate(rule, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
  return { matched: mDay, night: false, day: mDay };
}

function resolveExecutionWindowBuckets(ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!ew || typeof ew !== "object") return { matched: false, night: false, day: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(null, m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);

  if (isEve) {
    const mEve = matchesExecutionWindowOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mEve, night: mEve, day: false };
  }
  if (includeEve) {
    const mDay = matchesExecutionWindowOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
    const mEve = matchesExecutionWindowOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mDay || mEve, night: mEve, day: mDay };
  }
  const mDay = matchesExecutionWindowOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
  return { matched: mDay, night: false, day: mDay };
}

function matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options = {}) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  const { mode, eveCtx } = resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options);
  const matchOpts = { mode, eveDate: eveCtx };
  const nightItems = [];
  const dayItems = [];
  const nightSeen = new Set();
  const daySeen = new Set();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;

    let isNight = false;
    let isDay = false;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        const res = resolveCalendarRuleBuckets(schedRules[j], it.execution_window, m, d, mLen, dow, gMonth, gDay, matchOpts);
        if (res.matched) {
          if (res.night) isNight = true;
          if (res.day) isDay = true;
        }
      }
    } else if (it.execution_window) {
      const res = resolveExecutionWindowBuckets(it.execution_window, m, d, mLen, dow, gMonth, gDay, matchOpts);
      if (res.matched) {
        if (res.night) isNight = true;
        if (res.day) isDay = true;
      }
    } else if (Array.isArray(it.calendar_rules) && it.calendar_rules.length > 0) {
      for (let j = 0; j < it.calendar_rules.length; j++) {
        const res = resolveCalendarRuleBuckets(it.calendar_rules[j], null, m, d, mLen, dow, gMonth, gDay, matchOpts);
        if (res.matched) {
          if (res.night) isNight = true;
          if (res.day) isDay = true;
        }
      }
    }

    if (isNight && !nightSeen.has(it.id)) {
      nightSeen.add(it.id);
      nightItems.push(it);
    }
    if (isDay && !daySeen.has(it.id)) {
      daySeen.add(it.id);
      dayItems.push(it);
    }
  }

  const itemsUnion = [...nightItems];
  const occIds = new Set(nightSeen);
  for (let i = 0; i < dayItems.length; i++) {
    const it = dayItems[i];
    if (!occIds.has(it.id)) {
      occIds.add(it.id);
      itemsUnion.push(it);
    }
  }
  return { nightItems, dayItems, items: itemsUnion, occIds };
}

function matchDayItems(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options = {}) {
  return matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options).items;
}

function matchesDateSpecificCalendarRule(rule, ew, dayCtx, eveCtx) {
  let isDateSpecific = false;
  switch (rule.type) {
    case "hijri_date":
    case "hijri_last_day":
      isDateSpecific = true;
      break;
    case "hijri_month_weekday":
      isDateSpecific = rule.occurrence != null;
      break;
    case "solar_date":
      isDateSpecific = rule.day != null;
      break;
    case "hijri_monthly":
      isDateSpecific = Array.isArray(rule.days) && rule.days.includes(1);
      break;
    default:
      isDateSpecific = false;
  }
  if (!isDateSpecific) return false;
  const { isEve, includeEve } = getCalendarRulePhaseFlags(rule, ew);
  const checkCtx = (ctx) => {
    if (rule.type === "hijri_monthly") return ctx.day === 1 && Array.isArray(rule.days) && rule.days.includes(1);
    return matchesCalendarRuleOnDate(rule, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay);
  };
  if (isEve) return checkCtx(eveCtx);
  if (includeEve) return checkCtx(dayCtx) || checkCtx(eveCtx);
  return checkCtx(dayCtx);
}

function matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (!spec || typeof spec !== "object") return false;
  if (spec.all_month === true) return false;
  if (typeof spec.solar_month === "number") {
    return typeof spec.solar_day === "number" && gMonth === spec.solar_month && gDay === spec.solar_day;
  }
  if (Array.isArray(spec.weekdays) && typeof spec.weekday_occurrence !== "number") {
    return false;
  }
  return matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay);
}

function matchesDateSpecificExecutionWindowOnDate(ew, ctx) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") return false;
  if (ew.recurrence === "monthly") {
    if (ctx.day !== 1) return false;
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay);
  }
  if (ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay);
  }
  return false;
}

function matchesDateSpecificExecutionWindow(ew, dayCtx, eveCtx) {
  if (!ew || typeof ew !== "object" || ew.recurrence === "weekly") return false;
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);
  if (isEve) return matchesDateSpecificExecutionWindowOnDate(ew, eveCtx);
  if (includeEve) {
    return matchesDateSpecificExecutionWindowOnDate(ew, dayCtx) || matchesDateSpecificExecutionWindowOnDate(ew, eveCtx);
  }
  return matchesDateSpecificExecutionWindowOnDate(ew, dayCtx);
}

function hasDateSpecificOccasion(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options = {}) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  const { dayCtx, eveCtx } = resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.temporal === "أسبوعي / أيام الأسبوع") continue;
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        if (matchesDateSpecificCalendarRule(schedRules[j], it.execution_window, dayCtx, eveCtx)) return true;
      }
      continue;
    }
    if (it.execution_window) {
      if (matchesDateSpecificExecutionWindow(it.execution_window, dayCtx, eveCtx)) return true;
      continue;
    }
    const rules = it.calendar_rules;
    if (!Array.isArray(rules) || rules.length === 0) continue;
    for (let j = 0; j < rules.length; j++) {
      if (matchesDateSpecificCalendarRule(rules[j], null, dayCtx, eveCtx)) return true;
    }
  }
  return false;
}

function getDayMatches(y, m, d) {
  const targetGreg = hijriToGregorian(y, m, d);
  const dow = targetGreg.getDay();
  const gMonth = targetGreg.getMonth() + 1;
  const gDay = targetGreg.getDate();
  const mLen = monthLen(y, m);
  const eveCtx = buildCalendarEveContext(y, m, d, mLen, dow, gMonth, gDay, targetGreg);
  const hijriOffsetKey = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;

  const cacheKey = `${y}-${m}-${d}-${mLen}-${dow}-${gMonth}-${gDay}|${eveCtx.year}-${eveCtx.month}-${eveCtx.day}-${eveCtx.mLen}-${eveCtx.dow}-${eveCtx.gMonth}-${eveCtx.gDay}|${hijriOffsetKey}|${state.hijriDayBuckets ? 1 : 0}`;
  const cached = dayMatchCache.get(cacheKey);
  if (cached) return cached;

  let eveItems = [];
  let dayItems = [];
  let items = [];

  if (
    state.hijriDayBuckets &&
    typeof WorshipSchedule !== "undefined" &&
    typeof WorshipSchedule.lookupDayBucketIds === "function"
  ) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const { eveIds, dayIds } = WorshipSchedule.lookupDayBucketIds(
      state.hijriDayBuckets, m, d, mLen, dow, gMonth, gDay, { mode: "calendar", eveDate: eveCtx }
    );
    const resolveIds = ids => {
      const out = [];
      for (let i = 0; i < ids.length; i++) {
        const it = byId.get(ids[i]);
        if (isDisplayablePractice(it)) out.push(it);
      }
      return out.sort(comparePendingOrder);
    };
    eveItems = resolveIds(eveIds);
    dayItems = resolveIds(dayIds);
    const seen = new Set();
    for (const it of eveItems) {
      seen.add(it.id);
      items.push(it);
    }
    for (const it of dayItems) {
      if (!seen.has(it.id)) {
        seen.add(it.id);
        items.push(it);
      }
    }
    items.sort(comparePendingOrder);
  } else if (typeof matchOccasionsForDate === "function") {
    const displayable = state.data.filter(isDisplayablePractice);
    const matched = matchOccasionsForDate(displayable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule, { mode: "calendar", eveDate: eveCtx });
    eveItems = matched.nightItems.slice().sort(comparePendingOrder);
    dayItems = matched.dayItems.slice().sort(comparePendingOrder);
    items = matched.items.slice().sort(comparePendingOrder);
  } else {
    const displayable = state.data.filter(isDisplayablePractice);
    items = matchDayItems(displayable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule, { mode: "calendar", eveDate: eveCtx })
      .sort(comparePendingOrder);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ew = it.execution_window;
      const isEve = Boolean(ew && ew.is_eve === true);
      const includeEve = Boolean(ew && ew.include_eve === true);
      if (isEve) {
        eveItems.push(it);
      } else if (includeEve) {
        if (ew && ew.recurrence === "weekly" && Array.isArray(ew.weekdays)) {
          const tonightDow = (dow + 1) % 7;
          if (ew.weekdays.includes(tonightDow)) eveItems.push(it);
          if (ew.weekdays.includes(dow)) dayItems.push(it);
        } else {
          eveItems.push(it);
          dayItems.push(it);
        }
      } else {
        dayItems.push(it);
      }
    }
  }

  const entry = { items, eveItems, nightItems: eveItems, dayItems, occIds: new Set(items.map(x => x.id)) };
  dayMatchCache.set(cacheKey, entry);
  return entry;
}

function renderCalendar() {
  const grid = $("#calGrid");
  if (!grid) return;
  const { year, month } = state.viewHijri;
  const monthTitle = $("#calMonthTitle");
  if (monthTitle) monthTitle.textContent = `${HIJRI_MONTHS[month - 1]} ${year}`;
  grid.innerHTML = "";
  DOW_NAMES.forEach(dn => {
    const el = document.createElement("div");
    el.className = "cal-dow";
    el.textContent = dn;
    grid.appendChild(el);
  });

  const firstGreg = hijriToGregorian(year, month, 1);
  const startDow = firstGreg.getDay();

  for (let i = 0; i < startDow; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-cell empty";
    empty.setAttribute("aria-hidden", "true");
    grid.appendChild(empty);
  }

  const len = monthLen(year, month);
  const gregSpanEl = $("#calGregSpan");
  if (gregSpanEl) {
    const lastGreg = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (len - 1));
    let myFmt = typeof CAL_GREG_MONTH_YEAR_FMT !== "undefined" ? CAL_GREG_MONTH_YEAR_FMT : null;
    let mFmt = typeof CAL_GREG_MONTH_FMT !== "undefined" ? CAL_GREG_MONTH_FMT : null;
    if (!myFmt || !mFmt) {
      try {
        myFmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long", year: "numeric" });
        mFmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long" });
      } catch {
        myFmt = new Intl.DateTimeFormat("ar-IQ", { month: "long", year: "numeric" });
        mFmt = new Intl.DateTimeFormat("ar-IQ", { month: "long" });
      }
    }
    const sameYear = firstGreg.getFullYear() === lastGreg.getFullYear();
    const sameMonth = sameYear && firstGreg.getMonth() === lastGreg.getMonth();
    gregSpanEl.textContent = sameMonth
      ? myFmt.format(firstGreg)
      : (sameYear
        ? `${mFmt.format(firstGreg)} / ${myFmt.format(lastGreg)}`
        : `${myFmt.format(firstGreg)} / ${myFmt.format(lastGreg)}`);
  }
  const useBucketsForDots = Boolean(
    state.hijriDayBuckets &&
    typeof WorshipSchedule !== "undefined" &&
    typeof WorshipSchedule.hasDateSpecificOccasionFromBuckets === "function"
  );
  const displayable = (state.dataLoaded && !useBucketsForDots) ? state.data.filter(isDisplayablePractice) : [];
  for (let d = 1; d <= len; d++) {
    const gDate = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
    const gNum = `${gDate.getDate()}/${gDate.getMonth() + 1}`;
    const gLabel = CAL_GREG_FMT.format(gDate);
    const isToday = year === state.hijri.year && month === state.hijri.month && d === state.hijri.day;
    const isSel = Boolean(state.selectedDay && year === state.selectedDay.year && month === state.selectedDay.month && d === state.selectedDay.day);
    const dateKey = getHijriDateKey({ year, month, day: d });
    const completedCount = getDateCompletedCount(dateKey);
    const eveCtx = buildCalendarEveContext(year, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), gDate);
    const hasOccasion = state.dataLoaded && (useBucketsForDots
      ? WorshipSchedule.hasDateSpecificOccasionFromBuckets(
        state.hijriDayBuckets, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), { mode: "calendar", eveDate: eveCtx }
      )
      : (displayable.length > 0 && hasDateSpecificOccasion(
        displayable, year, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), state.calendarSchedule, { mode: "calendar", eveDate: eveCtx }
      )));

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cal-cell sl" + (isToday ? " today" : "") + (isSel ? " selected" : "") + (hasOccasion ? " has-occasion" : "") + (completedCount > 0 ? " has-progress" : "");
    cell.setAttribute("aria-pressed", String(isSel));
    if (isToday) cell.setAttribute("aria-current", "date");
    cell.dataset.dateKey = dateKey;

    const labelParts = [`${DOW_NAMES[gDate.getDay()]} ${d} ${HIJRI_MONTHS[month - 1]} ${year}`, gLabel];
    if (isToday) labelParts.push("اليوم");
    if (hasOccasion) labelParts.push("مناسبة خاصة");
    if (completedCount > 0) labelParts.push(`${completedCount} عمل مكتمل`);
    cell.setAttribute("aria-label", labelParts.join("، "));

    cell.innerHTML = `${hasOccasion ? `<span class="occ-dot" aria-hidden="true"></span>` : ""}<span class="h-num">${d}</span><span class="g-num">${gNum}</span>${completedCount > 0 ? `<span class="cal-prog" title="أعمال مكتملة: ${completedCount}"><span class="cal-dot" aria-hidden="true"></span><span class="cal-cnt">${completedCount}</span></span>` : ""}`;
    cell.onclick = () => {
      debouncedRenderDayOccasions.cancel();
      state.selectedDay = { year, month, day: d };
      state.calSearchLimit = 20;
      const prev = grid.querySelector(".cal-cell.selected");
      if (prev && prev !== cell) {
        prev.classList.remove("selected");
        prev.setAttribute("aria-pressed", "false");
      }
      cell.classList.add("selected");
      cell.setAttribute("aria-pressed", "true");
      renderDayOccasions();
    };
    grid.appendChild(cell);
  }
}

function renderDayOccasions() {
  const box = $("#dayOccList");
  if (!box) return;
  const { year, month, day } = state.selectedDay;
  const isToday = year === state.hijri.year && month === state.hijri.month && day === state.hijri.day;
  const titleEl = $("#dayOccTitle");
  const metaEl = $("#calSearchMeta");
  const baseTitle = `أعمال ومناسبات ${day} ${HIJRI_MONTHS[month - 1]} ${year}`;
  if (titleEl) titleEl.textContent = baseTitle;
  const loadMoreBtn = $("#loadMoreCalBtn");
  if (!state.dataLoaded) {
    if (metaEl) metaEl.hidden = true;
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(box);
    return;
  }
  const { items: occs, eveItems = [], dayItems = [], occIds } = getDayMatches(year, month, day);
  const q = normArSearch(state.calSearch);
  box.innerHTML = "";

  if (!q) {
    if (metaEl) metaEl.hidden = true;
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    if (!occs.length) {
      box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد مناسبة سنوية مقيدة لهذا اليوم.</p>`;
      return;
    }
    let nightItems;
    let groupedDayItems;
    if (state.hijriDayBuckets || eveItems.length || dayItems.length) {
      nightItems = eveItems;
      groupedDayItems = dayItems;
    } else {
      const partitioned = typeof partitionNocturnalItems === "function"
        ? partitionNocturnalItems(occs)
        : (typeof WorshipSchedule !== "undefined" && WorshipSchedule && typeof WorshipSchedule.partitionNocturnalItems === "function"
          ? WorshipSchedule.partitionNocturnalItems(occs)
          : { nightItems: eveItems, dayItems });
      nightItems = partitioned.nightItems;
      groupedDayItems = partitioned.dayItems;
    }
    if (!nightItems.length) {
      groupedDayItems.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
      return;
    }
    const appendGroup = (groupKey, iconId, label, items) => {
      if (!items.length) return;
      const head = document.createElement("div");
      head.className = `cal-occ-group-head cal-occ-group-${groupKey}`;
      head.dataset.occGroup = groupKey;
      head.dataset.occSection = groupKey;
      head.setAttribute("role", "heading");
      head.setAttribute("aria-level", "4");
      head.innerHTML = `<span class="cal-occ-group-label"><svg class="ms s16" aria-hidden="true"><use href="#${iconId}"/></svg><span>${label}</span></span><span class="cal-occ-group-count">${items.length}</span>`;
      box.appendChild(head);
      items.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
    };
    appendGroup("night", "ic-nights_stay", "أعمال الليلة (تبدأ من الغروب)", nightItems);
    appendGroup("day", "ic-wb_sunny", "أعمال النهار", groupedDayItems);
    return;
  }

  const tokens = q.split(" ");
  const matches = state.data
    .filter(it => isDisplayablePractice(it) && matchesAllTokens(it._sCal, tokens))
    .sort((a, b) => comparePendingOrder(a, b) || (titleMatchRank(b._sTitle, tokens) - titleMatchRank(a._sTitle, tokens)));
  const inDay = matches.filter(it => occIds.has(it.id));
  const allNotInDay = matches.filter(it => !occIds.has(it.id));
  const limit = Number.isFinite(state.calSearchLimit) && state.calSearchLimit > 0 ? state.calSearchLimit : CAL_SEARCH_PAGE_SIZE;
  const notInDay = allNotInDay.slice(0, limit);
  const totalMatches = inDay.length + allNotInDay.length;
  const shownCount = inDay.length + notInDay.length;
  if (titleEl) titleEl.textContent = `نتائج البحث (${totalMatches})`;

  if (!totalMatches) {
    if (metaEl) {
      metaEl.textContent = "0 نتيجة";
      metaEl.hidden = false;
    }
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد نتائج مطابقة.</p>`;
    announceStatus("لا توجد نتائج مطابقة في التقويم");
    return;
  }
  inDay.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
  notInDay.forEach(it => box.appendChild(createLibCard(it, true, false, state.selectedDay)));
  if (metaEl) {
    metaEl.textContent = shownCount < totalMatches
      ? `عرض ${shownCount} من ${totalMatches} نتيجة`
      : `${totalMatches} نتيجة`;
    metaEl.hidden = false;
  }
  if (loadMoreBtn) {
    const remaining = allNotInDay.length - notInDay.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${remaining})`;
      loadMoreBtn.hidden = false;
    } else {
      loadMoreBtn.hidden = true;
    }
  }
  announceStatus(`تم العثور على ${totalMatches} نتيجة في التقويم`);
}

const debouncedRenderDayOccasions = debounce(renderDayOccasions, 150);

if ($("#loadMoreCalBtn")) {
  $("#loadMoreCalBtn").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    const current = Number.isFinite(state.calSearchLimit) && state.calSearchLimit > 0 ? state.calSearchLimit : CAL_SEARCH_PAGE_SIZE;
    state.calSearchLimit = current + CAL_SEARCH_PAGE_SIZE;
    renderDayOccasions();
  };
}

if ($("#calPrev")) {
  $("#calPrev").onclick = () => {
    let { year, month } = state.viewHijri;
    month--; if (month < 1) { month = 12; year--; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calNext")) {
  $("#calNext").onclick = () => {
    let { year, month } = state.viewHijri;
    month++; if (month > 12) { month = 1; year++; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calTodayBtn")) {
  $("#calTodayBtn").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    syncHijriRollover();
    state.viewHijri = { ...state.hijri };
    state.selectedDay = { ...state.hijri };
    state.calSearchLimit = 20;
    renderCalendar();
    renderDayOccasions();
  };
}

/* Search Categories (Sidebar + Multi-Facet Filter Sheet) */
function getSearchCategories() {
  const counts = new Map();
  let total = 0;
  let savedCount = 0;
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isPublishablePractice(it)) continue;
    total++;
    if (isItemInAnyCollection(it.id)) savedCount++;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  }
  const sorted = Array.from(counts.entries())
    .sort((a, b) => {
      const pa = CANONICAL_SHELF_ORDER.indexOf(a[0]);
      const pb = CANONICAL_SHELF_ORDER.indexOf(b[0]);
      if (pa !== -1 && pb !== -1) return pa - pb;
      if (pa !== -1) return -1;
      if (pb !== -1) return 1;
      return b[1] - a[1] || a[0].localeCompare(b[0], "ar");
    })
    .map(([tag, count]) => ({ tag, count }));
  return [
    { tag: "الكل", value: "all", count: total },
    { tag: "محفوظاتي", value: "saved", count: savedCount, isSaved: true },
    ...sorted.map(({ tag, count }) => ({ tag, value: tag, count }))
  ];
}

function getSearchTypesWithLiveCounts(selectedCategory = state.globalSearchCategory || "all") {
  const baseTotals = new Map();
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isPublishablePractice(it)) continue;
    const t = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    baseTotals.set(t, (baseTotals.get(t) || 0) + 1);
  }
  const effectiveTemporal = selectedCategory === "saved" ? "saved" : (state.globalSearchTemporal || "all");
  const effectiveCat = selectedCategory === "saved" ? "all" : selectedCategory;
  const matching = getGlobalSearchMatches(state.globalSearch, effectiveTemporal, "all", effectiveCat);
  const liveCounts = new Map();
  for (let i = 0; i < matching.length; i++) {
    const it = matching[i];
    const t = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    liveCounts.set(t, (liveCounts.get(t) || 0) + 1);
  }
  const orderedTypes = Array.from(baseTotals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type]) => ({ type, count: liveCounts.get(type) || 0 }));
  return [{ type: "all", label: "الكل", count: matching.length }, ...orderedTypes.map(x => ({ type: x.type, label: x.type, count: x.count }))];
}

function getSearchCategoriesWithLiveCounts(selectedType = state.globalSearchType || "all") {
  const baseCats = getSearchCategories();
  const baseTemporal = state.globalSearchTemporal === "saved" ? "all" : (state.globalSearchTemporal || "all");
  const matching = getGlobalSearchMatches(state.globalSearch, baseTemporal, selectedType, "all");
  const liveCounts = new Map();
  for (let i = 0; i < matching.length; i++) {
    const shelf = getCanonicalShelf(matching[i]);
    liveCounts.set(shelf, (liveCounts.get(shelf) || 0) + 1);
  }
  const savedMatching = getGlobalSearchMatches(state.globalSearch, "saved", selectedType, "all");
  return baseCats.map(entry => {
    if (entry.value === "all") return { ...entry, count: matching.length };
    if (entry.isSaved) return { ...entry, count: savedMatching.length };
    return { ...entry, count: liveCounts.get(entry.value) || 0 };
  });
}

function selectSearchCategory(value, fromMobileModal = false) {
  debouncedRenderGlobalSearch.cancel();
  if (value === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else if (value === "all" || value === "الكل") {
    state.globalSearchCategory = "all";
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  } else {
    state.globalSearchCategory = value;
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  renderSearchCategories();
  renderGlobalSearchResults({ announce: true });
  if (fromMobileModal) closeCatModal(true);
}

let filterSheetDraft = { type: "all", category: "all" };

function buildCategoryButton({ tag, value, count, isSaved }, fromMobileModal) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  const isSavedActive = state.globalSearchTemporal === "saved";
  const activeCat = state.globalSearchCategory || "all";
  const active = isSaved
    ? isSavedActive
    : (value === "all" ? (!isSavedActive && activeCat === "all") : (!isSavedActive && activeCat === value));
  b.setAttribute("aria-pressed", String(active));
  const iconHtml = isSaved
    ? ic(active ? "bookmark-fill" : "bookmark", "s16")
    : ic("check", "s16 cat-item-check");
  b.innerHTML = `
    <span class="cat-item-label">
      ${iconHtml}
      <span class="cat-item-text">${tag}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectSearchCategory(value, fromMobileModal);
  return b;
}

function renderSearchFilterToolbar() {
  const activeType = state.globalSearchType || "all";
  const activeCat = state.globalSearchCategory || "all";
  const activeTemporal = state.globalSearchTemporal || "all";
  const activeFilters = [];
  if (activeTemporal === "saved") {
    activeFilters.push({ facet: "temporal", label: "محفوظاتي", ariaLabel: "إزالة تصفية محفوظاتي" });
  }
  if (activeType !== "all") {
    activeFilters.push({ facet: "type", label: activeType, ariaLabel: `إزالة تصفية النوع: ${activeType}` });
  }
  if (activeCat !== "all" && activeCat !== "الكل") {
    activeFilters.push({ facet: "category", label: activeCat, ariaLabel: `إزالة تصفية التصنيف: ${activeCat}` });
  }

  const badgeEl = $("#searchFilterCountBadge");
  if (badgeEl) {
    badgeEl.textContent = String(activeFilters.length);
    badgeEl.hidden = activeFilters.length === 0;
  }

  const pillsEl = $("#searchActivePills");
  if (pillsEl) {
    pillsEl.innerHTML = "";
    if (!activeFilters.length) {
      const summary = document.createElement("span");
      summary.className = "ofb-empty-label";
      summary.textContent = "جميع الأعمال";
      pillsEl.appendChild(summary);
    } else {
      activeFilters.forEach(({ facet, label, ariaLabel }) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ofb-pill sl";
        pill.dataset.facet = facet;
        pill.dataset.value = label;
        pill.setAttribute("aria-label", ariaLabel);
        pill.innerHTML = `<span>${label}</span>${ic("close", "s14")}`;
        pill.onclick = () => {
          if (facet === "type") state.globalSearchType = "all";
          else if (facet === "category") state.globalSearchCategory = "all";
          else if (facet === "temporal") state.globalSearchTemporal = "all";
          state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
          renderSearchCategories();
          renderGlobalSearchResults({ announce: true });
          const nextPill = pillsEl.querySelector && pillsEl.querySelector(".ofb-pill");
          const focusTarget = nextPill || $("#openCatsBtn");
          if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
          announceStatus(ariaLabel);
        };
        pillsEl.appendChild(pill);
      });
    }
  }
}

function renderSearchCategories() {
  renderSearchFilterToolbar();
  const desktopList = $("#desktopCatList");
  const desktopTotal = $("#desktopCatsTotal");
  if (!state.dataLoaded) return;
  const cats = getSearchCategories();
  if (desktopList) {
    desktopList.innerHTML = "";
    cats.forEach(entry => desktopList.appendChild(buildCategoryButton(entry, false)));
  }
  if (desktopTotal) {
    const shelfCount = Math.max(0, cats.length - 2);
    desktopTotal.textContent = `${shelfCount} تصنيف`;
  }
  const catRoot = $("#catModalRoot");
  if (catRoot && !catRoot.hidden) {
    renderFilterSheetOptions();
  }
}

function buildFilterSheetOption({ label, count, active, disabled, iconName, facet, value, onSelect }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "filter-opt sl";
  b.dataset.facet = facet;
  b.dataset.value = value;
  b.setAttribute("aria-pressed", String(active));
  if (disabled) {
    b.disabled = true;
    b.setAttribute("aria-disabled", "true");
  }
  const iconHtml = iconName ? ic(iconName, "s16") : "";
  b.innerHTML = `${iconHtml}<span class="filter-opt-text">${label}</span><span class="filter-opt-count">${count}</span>`;
  b.onclick = onSelect;
  return b;
}

function renderFilterSheetOptions() {
  const typeList = $("#filterTypeList");
  const occList = $("#mobileCatList");
  const types = getSearchTypesWithLiveCounts(filterSheetDraft.category);
  const cats = getSearchCategoriesWithLiveCounts(filterSheetDraft.type);

  if (typeList) {
    typeList.innerHTML = "";
    types.forEach(({ type, label, count }) => {
      const active = filterSheetDraft.type === type;
      const disabled = type !== "all" && !active && count === 0;
      typeList.appendChild(buildFilterSheetOption({
        label,
        count,
        active,
        disabled,
        iconName: active ? "check" : "",
        facet: "type",
        value: type,
        onSelect: () => {
          filterSheetDraft.type = type;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  if (occList) {
    occList.innerHTML = "";
    cats.forEach(({ tag, value, count, isSaved }) => {
      const active = filterSheetDraft.category === value;
      const disabled = value !== "all" && !isSaved && !active && count === 0;
      const iconName = isSaved
        ? (active ? "bookmark-fill" : "bookmark")
        : (active ? "check" : "");
      occList.appendChild(buildFilterSheetOption({
        label: tag,
        count,
        active,
        disabled,
        iconName,
        facet: "category",
        value,
        onSelect: () => {
          filterSheetDraft.category = value;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  const draftTemporal = filterSheetDraft.category === "saved"
    ? "saved"
    : (state.globalSearchTemporal === "saved" ? "all" : (state.globalSearchTemporal || "all"));
  const draftCat = filterSheetDraft.category === "saved" ? "all" : filterSheetDraft.category;
  const combinedCount = getGlobalSearchMatches(
    state.globalSearch,
    draftTemporal,
    filterSheetDraft.type,
    draftCat
  ).length;
  const applyBtn = $("#filterApplyBtn");
  if (applyBtn) {
    applyBtn.textContent = `عرض النتائج (${combinedCount})`;
  }
  const resetBtn = $("#filterResetBtn");
  if (resetBtn) {
    resetBtn.disabled = filterSheetDraft.type === "all" && filterSheetDraft.category === "all";
  }
}

function applyFilterSheet() {
  debouncedRenderGlobalSearch.cancel();
  state.globalSearchType = filterSheetDraft.type || "all";
  if (filterSheetDraft.category === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else {
    state.globalSearchCategory = filterSheetDraft.category || "all";
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  renderSearchCategories();
  renderGlobalSearchResults({ announce: true });
  closeCatModal(true);
  announceStatus("تم تطبيق فلاتر البحث");
}

// @stitch-chunk-end

// @stitch-chunk:09
function createLibCard(it, halfFocus = false, showShelf = false, dateObj = null, showTemporalBadge = false) {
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
  const resolvedStatus = typeof resolveItemCitations === "function"
    ? resolveItemCitations(it).verification_status
    : it.verification_status;
  const verifyPill = renderVerificationBadgeHtml(resolvedStatus);
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = showShelf && shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : (itemType || shelf || "");
  const bookmarked = Array.isArray(state.bookmarks) && state.bookmarks.includes(Number(it.id));
  const bmIconHtml = bookmarked
    ? `<span class="card-bm-icon" aria-label="محفوظ في المفضلة" title="محفوظ في المفضلة">${ic("bookmark-fill", "s14")}</span>`
    : "";
  el.innerHTML = `
    <div style="min-width:0;width:100%">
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
  chkBtn.setAttribute("aria-label", getCompletionAriaLabel(it.title, prog.done));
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
  wrap.appendChild(chkBtn);
  return wrap;
}

/* Accordion & Modal Checklist Builders */
const itemDetailCache = new Map();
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
  return t === "صلوات ركعتية" || t === "صلوات ركعتية (نماز)";
}

function shouldIncludeWuduForStation(st) {
  if (!st) return false;
  if (st.rawItem) return shouldIncludeWuduForItem(st.rawItem);
  return st.category === "prayer" || PRAYER_STATION_IDS.has(st.id);
}

function getAccordionItems(steps, opts = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const includeWudu = opts.includeWudu !== false;
  if (!includeWudu) {
    return steps.map((st, idx) => ({
      title: st.title,
      icon: idx === 0 ? "accessibility_new" : (idx === steps.length - 1 ? "task_alt" : "menu_book"),
      body: `<p>${st.text}</p>`
    }));
  }
  const wuduItem = {
    title: "الوضوء الكامل خطوة بخطوة",
    icon: "water_drop",
    body: `<ol>${WUDU_STEPS.map(s => `<li>${s}</li>`).join("")}</ol>`
  };
  return [
    { title: steps[0]?.title || "النهوض والاستعداد", icon: "accessibility_new", body: `<p>${steps[0]?.text || ""}</p>` },
    wuduItem,
    ...steps.slice(1).map((st, idx) => ({
      title: st.title,
      icon: idx === steps.length - 2 ? "task_alt" : "menu_book",
      body: `<p>${st.text}</p>`
    }))
  ];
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
  const openFirst = opts.defaultOpenFirst !== undefined ? Boolean(opts.defaultOpenFirst) : !opts.collapseByDefault;
  return `<div class="acc-list">` + all.map((a, i) => {
    const checked = progress.done || doneSet.has(i);
    const isLastWithTasbih = Boolean(launchHtml && i === all.length - 1);
    const expanded = (openFirst && i === 0) || isLastWithTasbih;
    return `
    <div class="acc-item${expanded ? " open" : ""}${checked ? " step-done" : ""}" data-step-index="${i}">
      <div class="acc-head">
        <button type="button" class="acc-check sl" role="checkbox" aria-checked="${checked}" aria-label="تحديد الخطوة ${i + 1}: ${a.title}" data-step-index="${i}">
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
        <span id="dlgCompleteAllLabel" class="dlg-complete-label">${progress.done ? "تم الإتمام" : "إتمام الكل"}</span>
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
    if (lbl) lbl.textContent = progress.done ? "تم الإتمام" : "إتمام الكل";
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
    if (state.renderedTabs.tracker) renderTrackerTab();
    else state.dirtyTabs.tracker = true;
    if (state.renderedTabs.library) renderLibraryTab();
    else state.dirtyTabs.library = true;
  }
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

  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });

  $$(".acc-check", container).forEach(btn => {
    btn.onclick = () => {
      const stepIndex = parseInt(btn.dataset.stepIndex, 10);
      const nextChecked = btn.getAttribute("aria-checked") !== "true";
      const res = setStepChecked(ctx.dateKey, ctx.itemId, stepIndex, nextChecked, ctx.totalSteps);
      syncModalProgressUI(res, ctx.totalSteps, container);
      syncProgressViews(ctx.dateKey);
      if (res.justCompleted) toast(`تم إتمام «${ctx.title}»`);
    };
  });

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
let catModalTriggerEl = null;
// @stitch-chunk-end

// @stitch-chunk:19

function syncTasbihFabVisibility({ overlayOpen = null, inputFocused = null } = {}) {
  const fab = $("#tasbihFab");
  if (!fab) return;
  const hasOverlay = overlayOpen !== null ? Boolean(overlayOpen) : isAnyOverlayOpen();
  const hasFocusedInput = inputFocused !== null
    ? Boolean(inputFocused)
    : (tasbihFabInputFocused || isTextInputElement(document.activeElement));
  const shouldHide = state.activeTab === "tracker" || hasOverlay || hasFocusedInput;
  fab.hidden = shouldHide;
  if (shouldHide) {
    fab.classList.remove("is-scroll-hidden");
  }
}

function setBackgroundInert(isInert) {
  const header = $("header");
  const main = $("main");
  const fab = $("#tasbihFab");
  const bottomNav = $("#bottomNav");
  if (header) header.inert = isInert;
  if (main) main.inert = isInert;
  if (fab) fab.inert = isInert;
  if (bottomNav) bottomNav.inert = isInert;
  if (typeof document !== "undefined" && document.body) {
    document.body.style.overflow = isInert ? "hidden" : "";
  }
  syncTasbihFabVisibility({ overlayOpen: isInert || isAnyOverlayOpen() });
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
  const qr = $("#qadaModalRoot");
  return Boolean(
    (rv && !rv.hidden) ||
    (mr && !mr.hidden) ||
    (cr && !cr.hidden) ||
    (tr && !tr.hidden) ||
    (qr && !qr.hidden)
  );
}

function showModal(triggerEl, options = {}) {
  closeHeaderPopovers();
  if (!options.preserveToast) dismissToast();
  const root = $("#modalRoot");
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

function openCatModal() {
  closeHeaderPopovers();
  dismissToast();
  filterSheetDraft = {
    type: state.globalSearchType || "all",
    category: state.globalSearchTemporal === "saved" ? "saved" : (state.globalSearchCategory || "all")
  };
  renderFilterSheetOptions();
  const root = $("#catModalRoot");
  if (!root) return;
  if (root.hidden) {
    catModalTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : $("#openCatsBtn");
  }
  setBackgroundInert(true);
  root.hidden = false;
  const activeBtn = $("#filterTypeList .filter-opt[aria-pressed='true']") || $("#mobileCatList .filter-opt[aria-pressed='true']") || $("#catDlgCloseBtn") || $("#catModalDialog");
  if (activeBtn) activeBtn.focus();
}

function closeCatModal(restoreFocus = true) {
  const root = $("#catModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = catModalTriggerEl || $("#openCatsBtn");
  catModalTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#openCatsBtn")) $("#openCatsBtn").onclick = openCatModal;
if ($("#catDlgCloseBtn")) $("#catDlgCloseBtn").onclick = () => closeCatModal(true);
if ($("#catModalScrim")) $("#catModalScrim").onclick = () => closeCatModal(true);
if ($("#filterResetBtn")) {
  $("#filterResetBtn").onclick = () => {
    filterSheetDraft = { type: "all", category: "all" };
    renderFilterSheetOptions();
  };
}
if ($("#filterApplyBtn")) {
  $("#filterApplyBtn").onclick = () => applyFilterSheet();
}

const MAFATIH_RECENT_SEARCHES_KEY = "mafatih_recent_searches_v1";
const MAX_RECENT_SEARCHES = 8;
const BODY_SEARCH_CHUNK_SIZE = 20;
let bodySearchScanToken = 0;
let activeBodyMatchesById = new Map();
let activeBodyScanQueryNorm = "";

function loadRecentSearches() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return [];
    const raw = localStorage.getItem(MAFATIH_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < parsed.length; i++) {
      const q = typeof parsed[i] === "string" ? parsed[i].trim() : "";
      const norm = normArSearch(q);
      if (!q || !norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(q);
      if (out.length >= MAX_RECENT_SEARCHES) break;
    }
    return out;
  } catch {
    return [];
  }
}

function saveRecentSearches(list) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return false;
    localStorage.setItem(MAFATIH_RECENT_SEARCHES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function addRecentSearch(query) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  const norm = normArSearch(trimmed);
  if (!trimmed || !norm) return state.recentSearches || [];
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = [trimmed, ...prev.filter(item => normArSearch(item) !== norm)].slice(0, MAX_RECENT_SEARCHES);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  return next;
}

function removeRecentSearch(query) {
  const norm = normArSearch(query);
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = prev.filter(item => normArSearch(item) !== norm);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  if (!next.length) hideRecentQueriesTray();
  if (typeof announceStatus === "function") {
    announceStatus(`تمت إزالة «${String(query || "").trim()}» من عمليات البحث الأخيرة`);
  }
  return next;
}

function clearAllRecentSearches() {
  state.recentSearches = [];
  saveRecentSearches([]);
  renderRecentQueriesTray();
  hideRecentQueriesTray();
  const inp = $("#globalSearchInput");
  if (inp && typeof inp.focus === "function") inp.focus();
  if (typeof announceStatus === "function") {
    announceStatus("تم مسح جميع عمليات البحث الأخيرة");
  }
}

function runRecentGlobalSearch(query) {
  const value = String(query || "").trim();
  if (!value) return;
  debouncedRenderGlobalSearch.cancel();
  state.globalSearch = value;
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  const inp = $("#globalSearchInput");
  if (inp) inp.value = value;
  if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
  addRecentSearch(value);
  hideRecentQueriesTray();
  renderGlobalSearchResults({ announce: true });
}

function renderRecentQueriesTray() {
  const listEl = $("#recentQueriesList");
  const tray = $("#recentQueriesTray");
  if (!listEl || !tray) return;
  const items = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  listEl.innerHTML = "";
  if (!items.length) {
    tray.hidden = true;
    return;
  }
  items.forEach(q => {
    const row = document.createElement("div");
    row.className = "recent-query-item";
    row.setAttribute("role", "listitem");

    const chipBtn = document.createElement("button");
    chipBtn.type = "button";
    chipBtn.className = "recent-query-chip sl";
    chipBtn.dataset.query = q;
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;
    chipBtn.onclick = () => runRecentGlobalSearch(q);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-query-remove sl";
    removeBtn.setAttribute("aria-label", `إزالة ${q} من البحث الأخير`);
    removeBtn.innerHTML = ic("close", "s14");
    removeBtn.onclick = e => {
      e.stopPropagation();
      removeRecentSearch(q);
    };

    row.appendChild(chipBtn);
    row.appendChild(removeBtn);
    listEl.appendChild(row);
  });
}

function showRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (!tray) return;
  const hasRecents = Array.isArray(state.recentSearches) && state.recentSearches.length > 0;
  const hasQuery = Boolean(normArSearch(state.globalSearch));
  if (hasRecents && !hasQuery) {
    renderRecentQueriesTray();
    tray.hidden = false;
  } else {
    tray.hidden = true;
  }
}

function hideRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (tray) tray.hidden = true;
}

function extractDetailBodyText(detail) {
  if (!detail || typeof detail !== "object") return "";
  const parts = [];
  if (hasArabicText(detail)) {
    parts.push(detail.arabic_text.trim());
  } else if (Array.isArray(detail.arabic_text)) {
    detail.arabic_text.forEach(seg => {
      if (hasValidArabicString(seg)) parts.push(seg.trim());
    });
  }
  if (typeof detail.guide === "string" && detail.guide.trim()) {
    parts.push(detail.guide.trim());
  }
  if (Array.isArray(detail.steps)) {
    detail.steps.forEach(st => {
      if (typeof st === "string" && st.trim()) parts.push(st.trim());
      else if (st && typeof st === "object") {
        if (typeof st.title === "string" && st.title.trim()) parts.push(st.title.trim());
        if (typeof st.text === "string" && st.text.trim()) parts.push(st.text.trim());
        if (hasValidArabicString(st.arabic_text)) parts.push(st.arabic_text.trim());
      }
    });
  }
  return parts.join(" ");
}

function extractHighlightedSnippet(rawText, tokens, maxLen = 140) {
  const src = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!src) return "";
  const normChars = [];
  const normToRaw = [];
  let prevSpace = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    let mapped = ch;
    if (/[أإآٱ]/.test(ch)) mapped = "ا";
    else if (/[ىی]/.test(ch)) mapped = "ي";
    else if (ch === "ک") mapped = "ك";
    else if (ch === "ة") mapped = "ه";
    else mapped = ch.toLowerCase();
    if (/\s/.test(mapped)) {
      if (prevSpace || normChars.length === 0) continue;
      prevSpace = true;
      normChars.push(" ");
      normToRaw.push(i);
    } else {
      prevSpace = false;
      normChars.push(mapped);
      normToRaw.push(i);
    }
  }
  const normStr = normChars.join("");
  const fullPhrase = Array.isArray(tokens) ? tokens.join(" ").trim() : "";
  let matchIdx = fullPhrase ? normStr.indexOf(fullPhrase) : -1;
  let matchLen = fullPhrase.length;
  if (matchIdx === -1 && Array.isArray(tokens)) {
    for (let i = 0; i < tokens.length; i++) {
      const idx = normStr.indexOf(tokens[i]);
      if (idx !== -1) {
        matchIdx = idx;
        matchLen = tokens[i].length;
        break;
      }
    }
  }
  if (matchIdx === -1) {
    const fallback = src.length > maxLen ? `${src.slice(0, maxLen).trim()}…` : src;
    return escapeHtml(fallback);
  }
  const rawMatchStart = normToRaw[matchIdx];
  const lastNormIdx = Math.min(normToRaw.length - 1, matchIdx + Math.max(1, matchLen) - 1);
  let rawMatchEnd = normToRaw[lastNormIdx] + 1;
  while (rawMatchEnd < src.length && /[\u064B-\u065F\u0670\u0640]/.test(src[rawMatchEnd])) {
    rawMatchEnd++;
  }
  const contextPad = Math.max(24, Math.floor((maxLen - (rawMatchEnd - rawMatchStart)) / 2));
  let winStart = Math.max(0, rawMatchStart - contextPad);
  let winEnd = Math.min(src.length, rawMatchEnd + contextPad);
  if (winStart > 0) {
    const sp = src.indexOf(" ", winStart);
    if (sp !== -1 && sp < rawMatchStart) winStart = sp + 1;
  }
  if (winEnd < src.length) {
    const sp = src.lastIndexOf(" ", winEnd);
    if (sp > rawMatchEnd) winEnd = sp;
  }
  const prefix = winStart > 0 ? "…" : "";
  const suffix = winEnd < src.length ? "…" : "";
  const before = escapeHtml(src.slice(winStart, rawMatchStart));
  const hit = escapeHtml(src.slice(rawMatchStart, rawMatchEnd));
  const after = escapeHtml(src.slice(rawMatchEnd, winEnd));
  return `${prefix}${before}<mark class="search-hl">${hit}</mark>${after}${suffix}`;
}

function scheduleIdleSlice(cb) {
  if (typeof requestIdleCallback === "function") {
    return requestIdleCallback(() => cb(), { timeout: 60 });
  }
  return setTimeout(cb, 0);
}

async function scanCachedDetailsForBodyMatches(tokens, metaMatchedIds, scanToken, onProgress) {
  const byId = new Map();
  if (Array.isArray(state.data)) {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (isPublishablePractice(it)) byId.set(String(it.id), it);
    }
  }
  const candidateKeySet = new Set();
  if (typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.keys === "function") {
    for (const k of itemDetailCache.keys()) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  }
  const idbKeys = typeof readCachedDetailKeysFromIdb === "function"
    ? await readCachedDetailKeysFromIdb()
    : [];
  if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
  for (let i = 0; i < idbKeys.length; i++) {
    const sk = String(idbKeys[i]);
    if (byId.has(sk)) candidateKeySet.add(sk);
  }
  const candidateKeys = Array.from(candidateKeySet);
  const totalCached = candidateKeys.length;
  const matches = new Map();
  if (!totalCached) {
    if (typeof onProgress === "function") onProgress({ done: true, scanned: 0, total: 0, matches });
    return { cancelled: false, totalScanned: 0, matches };
  }

  let cursor = 0;
  while (cursor < totalCached) {
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    const batch = candidateKeys.slice(cursor, cursor + BODY_SEARCH_CHUNK_SIZE);
    const details = await Promise.all(batch.map(async key => {
      const it = byId.get(key);
      if (!it) return null;
      let detail = null;
      if (typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.get === "function") {
        detail = itemDetailCache.get(it.id) || itemDetailCache.get(Number(key)) || itemDetailCache.get(key) || null;
      }
      if (!detail && typeof readDetailFromIdb === "function") {
        detail = await readDetailFromIdb(key);
      }
      return detail ? { it, detail } : null;
    }));
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    let foundNew = false;
    for (let i = 0; i < details.length; i++) {
      const entry = details[i];
      if (!entry) continue;
      const rawBody = extractDetailBodyText(entry.detail);
      if (!rawBody) continue;
      const normBody = normArSearch(rawBody);
      if (!matchesAllTokens(normBody, tokens)) continue;
      const snippetHtml = extractHighlightedSnippet(rawBody, tokens);
      matches.set(entry.it.id, { item: entry.it, snippetHtml, bodyOnly: !metaMatchedIds.has(entry.it.id) });
      foundNew = true;
    }
    cursor += batch.length;
    if (typeof onProgress === "function" && (foundNew || cursor >= totalCached)) {
      onProgress({ done: cursor >= totalCached, scanned: cursor, total: totalCached, matches });
    }
    if (cursor < totalCached) {
      await new Promise(resolve => scheduleIdleSlice(resolve));
    }
  }
  return { cancelled: false, totalScanned: totalCached, matches };
}

function updateBodySearchStatusUi(text) {
  const statusEl = $("#bodySearchStatus");
  if (!statusEl) return;
  if (text) {
    statusEl.textContent = text;
    statusEl.hidden = false;
  } else {
    statusEl.textContent = "";
    statusEl.hidden = true;
  }
}

function toggleBodyTextSearch(forceState = null) {
  const next = typeof forceState === "boolean" ? forceState : !state.bodyTextSearchEnabled;
  state.bodyTextSearchEnabled = next;
  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(next));
  if (typeof announceStatus === "function") {
    announceStatus(next ? "تم تفعيل البحث في النصوص المحفوظة" : "تم إيقاف البحث في النصوص المحفوظة");
  }
  activeBodyMatchesById = new Map();
  activeBodyScanQueryNorm = "";
  renderGlobalSearchResults({ announce: true });
}

function createGlobalSearchCard(it, snippetHtml = "") {
  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap gs-card-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-card gs-card sl";
  btn.dataset.itemId = String(it.id);

  const cat = getItemTemporalCategory(it);
  const temporalLabel = getItemTemporalLabel(it);
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : itemType;

  btn.innerHTML = `
    <div class="gs-card-head">
      <div class="lib-title">${escapeHtml(it.title || "")}</div>
      <span class="gs-temporal-badge is-${cat}">${escapeHtml(temporalLabel)}</span>
    </div>
    ${snippetHtml ? `<p class="gs-snippet">${snippetHtml}</p>` : ""}
    <div class="lib-card-foot">
      <div class="lib-meta">${escapeHtml(metaText)}</div>
    </div>
  `;
  btn.onclick = () => {
    if (normArSearch(state.globalSearch)) addRecentSearch(state.globalSearch);
    openItemReader(it, { dateObj: state.hijri, triggerEl: btn });
  };
  wrap.appendChild(btn);
  return wrap;
}

function renderGlobalSearchTypeChips() {
  const typeWrap = $("#globalSearchTypeChips");
  if (!typeWrap) return;
  if (!state.dataLoaded || !Array.isArray(state.data) || !state.data.length) {
    typeWrap.innerHTML = "";
    typeWrap.hidden = true;
    return;
  }
  const counts = new Map();
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!isPublishablePractice(it)) continue;
    const t = typeof it.type === "string" ? it.type.trim() : "";
    if (!t) continue;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  const types = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([name]) => name);
  if (!types.length) {
    typeWrap.innerHTML = "";
    typeWrap.hidden = true;
    return;
  }
  typeWrap.hidden = false;
  const activeType = state.globalSearchType || "all";
  const frag = document.createDocumentFragment();
  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "gs-chip gs-type-chip sl";
  allBtn.dataset.type = "all";
  allBtn.setAttribute("aria-pressed", String(activeType === "all"));
  allBtn.textContent = "كل الأنواع";
  frag.appendChild(allBtn);

  types.forEach(typeName => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gs-chip gs-type-chip sl";
    btn.dataset.type = typeName;
    btn.setAttribute("aria-pressed", String(activeType === typeName));
    btn.textContent = typeName;
    frag.appendChild(btn);
  });
  typeWrap.innerHTML = "";
  typeWrap.appendChild(frag);
}

function syncGlobalSearchChipStates() {
  const chipsWrap = $("#globalSearchChips");
  if (chipsWrap) {
    const active = state.globalSearchTemporal || "all";
    $$(".gs-chip", chipsWrap).forEach(chip => {
      chip.setAttribute("aria-pressed", String(chip.dataset.temporal === active));
    });
  }
  const typeWrap = $("#globalSearchTypeChips");
  if (typeWrap) {
    const activeType = state.globalSearchType || "all";
    $$(".gs-type-chip", typeWrap).forEach(chip => {
      chip.setAttribute("aria-pressed", String(chip.dataset.type === activeType));
    });
  }
}

function renderGlobalSearchResultsDom(metaMatches, { announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const qNorm = normArSearch(state.globalSearch);
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const allActsLabel = $("#searchAllActsLabel");
  if (allActsLabel) {
    if (qNorm) {
      allActsLabel.textContent = `نتائج البحث`;
    } else if (tf === "saved") {
      allActsLabel.textContent = "محفوظاتي";
    } else if (catF !== "all" && catF !== "الكل") {
      allActsLabel.textContent = catF;
    } else if (typeF !== "all") {
      allActsLabel.textContent = typeF;
    } else {
      allActsLabel.textContent = "جميع الأعمال";
    }
  }
  const useBodyMatches = Boolean(state.bodyTextSearchEnabled && qNorm && activeBodyMatchesById && activeBodyMatchesById.size > 0);
  const metaIds = new Set(metaMatches.map(it => it.id));
  const combined = metaMatches.map(it => {
    const bodyHit = useBodyMatches ? activeBodyMatchesById.get(it.id) : null;
    return { item: it, snippetHtml: bodyHit ? bodyHit.snippetHtml : "" };
  });

  if (useBodyMatches) {
    activeBodyMatchesById.forEach((hit, id) => {
      if (metaIds.has(id) || !hit || !hit.item || !isPublishablePractice(hit.item)) return;
      if (tf === "saved") {
        if (!isItemInAnyCollection(hit.item.id)) return;
      } else if (tf !== "all" && getItemTemporalCategory(hit.item) !== tf) {
        return;
      }
      if (typeF !== "all") {
        const itemType = typeof hit.item.type === "string" ? hit.item.type.trim() : "";
        if (itemType !== typeF) return;
      }
      if (catF !== "all" && catF !== "الكل") {
        if (getCanonicalShelf(hit.item) !== catF) return;
      }
      combined.push({ item: hit.item, snippetHtml: hit.snippetHtml || "" });
    });
  }

  const limit = Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : GLOBAL_SEARCH_PAGE_SIZE;
  const visible = combined.slice(0, limit);

  grid.innerHTML = "";
  if (!combined.length) {
    const emptyWrap = document.createElement("div");
    emptyWrap.className = "gs-empty-wrap";
    const emptyMsg = tf === "saved" && !qNorm
      ? "لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي."
      : (state.bodyTextSearchEnabled && qNorm
        ? "لا توجد نتائج مطابقة في العناوين أو النصوص المحفوظة محلياً."
        : "لا توجد نتائج مطابقة لبحثك.");
    emptyWrap.innerHTML = `<p class="gs-empty">${emptyMsg}</p>`;
    if (!state.bodyTextSearchEnabled && qNorm) {
      const enableBtn = document.createElement("button");
      enableBtn.type = "button";
      enableBtn.className = "btn tonal sl";
      enableBtn.textContent = "تفعيل البحث في النصوص المحفوظة";
      enableBtn.onclick = () => toggleBodyTextSearch(true);
      emptyWrap.appendChild(enableBtn);
    }
    grid.appendChild(emptyWrap);
    if (countEl) countEl.textContent = "0 عمل";
    if (loadMoreBtn) hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    frag.appendChild(createGlobalSearchCard(visible[i].item, visible[i].snippetHtml));
  }
  grid.appendChild(frag);

  if (countEl) {
    countEl.textContent = visible.length < combined.length
      ? `عرض ${visible.length} من ${combined.length} عمل`
      : `${combined.length} عمل`;
  }

  if (loadMoreBtn) {
    const remaining = combined.length - visible.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${remaining} متبقٍ)`;
      loadMoreBtn.hidden = false;
    } else {
      hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    }
  }

  if (announce) {
    announceStatus(`تم العثور على ${combined.length} نتيجة في البحث الشامل، يُعرض منها ${visible.length}`);
  }
}

function renderGlobalSearchResults({ announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  if (state.dataLoaded && $("#globalSearchTypeChips") && !$("#globalSearchTypeChips").children.length) {
    renderGlobalSearchTypeChips();
  }
  syncGlobalSearchChipStates();
  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(Boolean(state.bodyTextSearchEnabled)));

  if (!state.dataLoaded) {
    if (countEl) countEl.textContent = "جارٍ التحميل...";
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(grid);
    return;
  }

  const qNorm = normArSearch(state.globalSearch);
  if (!qNorm) {
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    updateBodySearchStatusUi("");
    showRecentQueriesTray();
  } else {
    hideRecentQueriesTray();
    if (qNorm !== activeBodyScanQueryNorm) {
      activeBodyMatchesById = new Map();
      activeBodyScanQueryNorm = qNorm;
    }
  }

  const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType);
  renderGlobalSearchResultsDom(metaMatches, { announce });

  if (!state.bodyTextSearchEnabled || !qNorm) {
    bodySearchScanToken++;
    updateBodySearchStatusUi("");
    return;
  }

  const tokens = qNorm.split(" ");
  const metaIds = new Set(metaMatches.map(it => it.id));
  const scanToken = ++bodySearchScanToken;
  updateBodySearchStatusUi("جارٍ البحث في النصوص المحفوظة محلياً...");
  scanCachedDetailsForBodyMatches(tokens, metaIds, scanToken, progress => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyMatchesById = progress.matches;
    if (progress.total === 0) {
      updateBodySearchStatusUi("لا توجد نصوص محفوظة محلياً بعد — افتح أي عمل أو حمّل مكتبة القراءة دون إنترنت.");
      return;
    }
    const latestMeta = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType);
    renderGlobalSearchResultsDom(latestMeta, { announce: progress.done });
    if (progress.done) {
      updateBodySearchStatusUi(`تم فحص ${progress.total} نصاً محفوظاً محلياً`);
    } else {
      updateBodySearchStatusUi(`جارٍ فحص النصوص المحفوظة (${progress.scanned}/${progress.total})...`);
    }
  });
}

const debouncedRenderGlobalSearch = debounce(() => renderGlobalSearchResults({ announce: true }), 100);

function openGlobalSearchModal(triggerEl = null) {
  closeHeaderPopovers();
  dismissToast();
  const input = $("#globalSearchInput");
  if (input) {
    state.recentSearches = loadRecentSearches();
    input.value = state.globalSearch || "";
    if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = !state.globalSearch;
    renderGlobalSearchResults({ announce: false });
    input.focus();
    return;
  }
  if (typeof window !== "undefined" && window.location) {
    window.location.href = "calendar.html";
  }
}

if ($("#globalSearchInput")) {
  $("#globalSearchInput").oninput = e => {
    state.globalSearch = e.target.value;
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    if (state.globalSearch) {
      if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
      hideRecentQueriesTray();
    } else {
      if ($("#clearGlobalSearch")) hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"));
      showRecentQueriesTray();
    }
    debouncedRenderGlobalSearch();
  };
  $("#globalSearchInput").addEventListener("focus", e => {
    if (!normArSearch(e.target.value)) showRecentQueriesTray();
  });
  $("#globalSearchInput").addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      debouncedRenderGlobalSearch.cancel();
      if (normArSearch(e.target.value)) {
        addRecentSearch(e.target.value);
        hideRecentQueriesTray();
      }
      renderGlobalSearchResults({ announce: true });
    }
  });
}
if ($("#clearGlobalSearch")) {
  $("#clearGlobalSearch").onclick = () => {
    debouncedRenderGlobalSearch.cancel();
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    if ($("#globalSearchInput")) $("#globalSearchInput").value = "";
    state.globalSearch = "";
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"), true);
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#clearAllRecentQueriesBtn")) {
  $("#clearAllRecentQueriesBtn").onclick = () => clearAllRecentSearches();
}
if ($("#bodySearchToggle")) {
  $("#bodySearchToggle").onclick = () => toggleBodyTextSearch();
}
if ($("#globalSearchChips")) {
  $("#globalSearchChips").onclick = e => {
    const chip = e.target.closest(".gs-chip");
    if (!chip || !chip.dataset.temporal) return;
    debouncedRenderGlobalSearch.cancel();
    state.globalSearchTemporal = chip.dataset.temporal;
    if (state.globalSearchTemporal === "saved") {
      state.globalSearchCategory = "all";
    }
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    renderSearchCategories();
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#globalSearchTypeChips")) {
  $("#globalSearchTypeChips").onclick = e => {
    const chip = e.target.closest(".gs-type-chip");
    if (!chip || !chip.dataset.type) return;
    debouncedRenderGlobalSearch.cancel();
    state.globalSearchType = chip.dataset.type;
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    renderSearchFilterToolbar();
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#globalSearchLoadMoreBtn")) {
  $("#globalSearchLoadMoreBtn").onclick = () => {
    state.globalSearchLimit = (state.globalSearchLimit || GLOBAL_SEARCH_PAGE_SIZE) + GLOBAL_SEARCH_PAGE_SIZE;
    renderGlobalSearchResults({ announce: true });
  };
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
  if (typeof readCachedDetailKeysFromIdb === "function") {
    try {
      const keys = await readCachedDetailKeysFromIdb();
      if (Array.isArray(keys) && keys.length) {
        idbKeySet = new Set(keys.map(String));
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

function shouldWarmOfflineChunks() {
  if (typeof navigator !== "undefined") {
    if (navigator.onLine === false) return false;
    const conn = navigator.connection;
    if (conn && conn.saveData === true) return false;
  }
  return true;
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
        const chunk = await loadDetailChunk(bucket);
        if (typeof writeChunkToIdb === "function") {
          await writeChunkToIdb(chunk);
        }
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

  const workerCount = Math.min(CONCURRENCY, missing.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const complete = !aborted && failed.length === 0 && cachedSet.size === total;
  return { total, completed: cachedSet.size, downloaded, failed, aborted, complete };
}

let idleWarmingHandle = null;
let pendingIdleRewarm = false;
function scheduleIdleChunkWarming() {
  if (!shouldWarmOfflineChunks()) {
    pendingIdleRewarm = false;
    return false;
  }
  if (state.offlinePack && (state.offlinePack.warming || state.offlinePack.downloading)) return false;
  const buckets = getRequiredDetailBuckets();
  if (!buckets.length) return false;

  if (state.offlinePack) {
    state.offlinePack.warming = true;
    state.offlinePack.totalBuckets = buckets.length;
  }

  const finishWarming = (allowRewarm = true) => {
    if (state.offlinePack) state.offlinePack.warming = false;
    if (allowRewarm && pendingIdleRewarm) {
      pendingIdleRewarm = false;
      scheduleIdleChunkWarming();
    } else if (!allowRewarm) {
      pendingIdleRewarm = false;
    }
  };

  const scheduleIdle = cb => {
    if (typeof requestIdleCallback === "function") {
      return requestIdleCallback(cb, { timeout: 4000 });
    }
    return setTimeout(() => cb({ didTimeout: true, timeRemaining: () => 16 }), 1500);
  };

  let remaining = [];

  const warmNext = () => {
    idleWarmingHandle = null;
    if (!shouldWarmOfflineChunks() || (state.offlinePack && state.offlinePack.downloading)) {
      finishWarming(false);
      return;
    }
    while (remaining.length && state.offlinePack && state.offlinePack.cachedBuckets.has(remaining[0])) {
      remaining.shift();
    }
    if (!remaining.length) {
      if (typeof renderOfflineLibraryCard === "function") renderOfflineLibraryCard();
      finishWarming(true);
      return;
    }
    const bucket = remaining.shift();
    loadDetailChunk(bucket)
      .then(async chunk => {
        if (typeof writeChunkToIdb === "function") {
          await writeChunkToIdb(chunk);
        }
        if (state.offlinePack) {
          state.offlinePack.cachedBuckets.add(bucket);
        }
        if (typeof renderOfflineLibraryCard === "function") renderOfflineLibraryCard();
        if (remaining.length && shouldWarmOfflineChunks() && !(state.offlinePack && state.offlinePack.downloading)) {
          idleWarmingHandle = scheduleIdle(warmNext);
        } else {
          finishWarming(true);
        }
      })
      .catch(() => {
        finishWarming(false);
      });
  };

  getCachedDetailBuckets(buckets)
    .then(cachedSet => {
      if (state.offlinePack) {
        state.offlinePack.cachedBuckets = new Set(cachedSet);
        state.offlinePack.totalBuckets = buckets.length;
        state.offlinePack.probed = true;
      }
      if (typeof renderOfflineLibraryCard === "function") renderOfflineLibraryCard();
      remaining = buckets.filter(b => !cachedSet.has(b));
      if (!remaining.length || !shouldWarmOfflineChunks() || (state.offlinePack && state.offlinePack.downloading)) {
        finishWarming(Boolean(shouldWarmOfflineChunks() && !(state.offlinePack && state.offlinePack.downloading)));
        return;
      }
      idleWarmingHandle = scheduleIdle(warmNext);
    })
    .catch(() => {
      finishWarming(false);
    });

  return true;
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
    fetchItemDetailFromNetwork(itemId, undefined, netOpts)
      .then(fresh => {
        if (!fresh) return;
        writeDetailToIdb(itemId, fresh);
        itemDetailCache.set(itemId, fresh);
        if (JSON.stringify(fresh) !== JSON.stringify(cached)) {
          refreshActiveReaderWithDetail(itemId, fresh);
        }
      })
      .catch(() => {});
    return cached;
  }
  const detail = await fetchItemDetailFromNetwork(itemId, signal, netOpts);
  writeDetailToIdb(itemId, detail);
  return detail;
}

function renderVerificationBadgeHtml(status) {
  if (status === "verified") {
    return `<span class="verify-badge is-verified" title="موثّق من المصادر الأولية">${ic("task_alt", "s14")}موثّق</span>`;
  }
  if (status === "mafatih_only") {
    return `<span class="verify-badge is-mafatih" title="من متن مفاتيح الجنان">متن المفاتيح</span>`;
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

  const status = (entry && typeof entry.verification_status === "string" && entry.verification_status)
    || (item && typeof item.verification_status === "string" && item.verification_status)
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
    return { verification_status: status, citations: resolved, fromCatalog: true };
  }

  const fallbackCitations = item && Array.isArray(item.citations)
    ? item.citations.map(c => ({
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

  return { verification_status: status, citations: fallbackCitations, fromCatalog: false };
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

  let statusLabel = "قيد المراجعة والتوثيق";
  let statusClass = "is-pending";
  if (isStructuralIntro) {
    statusLabel = "مقدمة تحريرية";
    statusClass = "is-mafatih";
  } else if (status === "verified") {
    statusLabel = "موثّق من المصادر الأولية";
    statusClass = "is-verified";
  } else if (status === "mafatih_only") {
    statusLabel = "من متن مفاتيح الجنان";
    statusClass = "is-mafatih";
  }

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
    }).join("")}</ul>${primaryNoteHtml}`;
  } else if (isStructuralIntro) {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">مقدمة تحريرية من متن كتاب مفاتيح الجنان للشيخ عباس القمي لبيان ترتيب الأبواب والفصول.</p>`;
  } else if (status === "mafatih_only") {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">هذا النص من متن كتاب مفاتيح الجنان للشيخ عباس القمي دون تخريج حديثي منفصل.</p>`;
  } else if (primaryNoteHtml) {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">التخريج الحديثي التفصيلي قيد المراجعة والتوثيق؛ ويُعرض أدناه موضعه في كتاب مفاتيح الجنان.</p>`;
  } else {
    bodyHtml = `<p class="prov-notice">جاري العمل على توثيق التخريج الأولي لهذا العمل من أمهات كتب الحديث؛ ويُعرض أدناه موضعه في كتاب مفاتيح الجنان.</p>`;
  }

  const pathHtml = pathParts.length
    ? `<div class="prov-path"><span class="prov-path-label">موضعه في مفاتيح الجنان:</span><span class="prov-path-val">${pathParts.map(p => escapeHtml(p)).join(" › ")}</span></div>`
    : "";

  return `
    <section class="prov-box" aria-label="المصدر والتخريج">
      <div class="prov-head">
        <h3 class="prov-title">${ic("menu_book-fill", "s16")}المصدر والتخريج</h3>
        <span class="verify-badge ${statusClass}">${!isStructuralIntro && status === "verified" ? ic("task_alt", "s14") : ""}${statusLabel}</span>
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

  const hasVerifiedMeta = parts.length > 0;
  const contentHtml = hasVerifiedMeta
    ? parts.join("")
    : `<p class="source-pop-empty">المصدر غير محدد</p>`;

  return `
    <div class="source-pop-head">
      <span class="source-pop-title">${ic("menu_book-fill", "s16")}مصدر العمل</span>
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
    const entry = state.activeReader ? state.activeReader.item : null;
    pop.innerHTML = renderActSourcePopoverHtml(entry);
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
  const mainLabel = (ew && ew.label_ar && ew.label_ar.trim())
    || [item.temporal, item.subtemporal].filter(Boolean).join(" • ")
    || "في أي وقت";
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

function openStationModal(st, { dateObj = state.hijri, triggerEl = null } = {}) {
  resetSharedModalState();
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const totalSteps = getAccordionItems(st.steps, { includeWudu }).length;
  const progress = getItemProgress(dateKey, st.id);
  state.activeModal = { dateKey, isDailyStation: true, itemId: st.id, title: st.name, station: st, totalSteps };
  syncDlgSourceButton(st);
  closeDlgSourcePopover(false);

  $("#dlgTitle").textContent = `${st.name} — ${fmtTime(st.time)}`;
  const desc = st.desc || `${st.name} (${st.kind}).`;
  const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("dlgStationOptWuduPanel");
  $("#dlgBody").innerHTML = `
    <p class="dlg-desc">${desc}</p>
    ${buildModalProgressBarHtml(progress, totalSteps)}
    ${buildAccordionHtml(st.steps, progress, { stationId: st.id, includeWudu, defaultOpenFirst: true })}
    ${optionalWuduHtml}
  `;
  bindModalChecklistHandlers();
  bindOptionalWuduHandlers();
  showModal(triggerEl);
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
  if (target && target.isConnected) target.focus();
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

function applyReaderFontSize(size, persist = false) {
  const clamped = clampReaderFontSize(size);
  state.readerFontSize = clamped;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${clamped}px`);
    document.documentElement.style.setProperty("--app-font-size", `${computeAppFontSizePx(clamped)}px`);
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

function syncBookmarksFromCollections() {
  const fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  state.bookmarks = fav ? [...fav.items] : [];
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(state.bookmarks));
  } catch {}
}

function saveCollectionsStore() {
  syncBookmarksFromCollections();
  try {
    localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(state.collections));
  } catch {}
}

function getDefaultCollection() {
  let fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  if (!fav) {
    fav = { id: DEFAULT_COLLECTION_ID, name: FAVORITES_TAG, isDefault: true, items: [] };
    state.collections.unshift(fav);
  }
  return fav;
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
  if (state.renderedTabs.calendar) {
    renderDayOccasions();
    renderSearchCategories();
    if ($("#globalSearchGrid")) renderGlobalSearchResults({ announce: false });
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
    const id = Number(k);
    if (!Number.isInteger(id) || id <= 0 || !v || typeof v !== "object") continue;
    const ratio = Number(v.ratio);
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) continue;
    const updatedAt = Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    entries.push([String(id), { ratio: Math.round(ratio * 1000) / 1000, updatedAt }]);
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const pruned = {};
  for (const [k, v] of entries.slice(0, maxItems)) {
    pruned[k] = v;
  }
  return pruned;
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
  const filtered = (state.recentReads || []).filter(r => r && Number(r.id) !== num);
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

if ($("#settingsFontDecBtn")) $("#settingsFontDecBtn").onclick = () => stepReaderFontSize(-READER_FONT_STEP);
if ($("#settingsFontIncBtn")) $("#settingsFontIncBtn").onclick = () => stepReaderFontSize(READER_FONT_STEP);
if ($("#settingsFontRange")) {
  $("#settingsFontRange").oninput = e => {
    applyReaderFontSize(Number(e.target.value), true);
  };
}
$$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const size = applyReaderFontSize(Number(btn.dataset.fontSize), true);
    announceStatus(`حجم الخط ${size}`);
  };
});
$$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const lh = applyReaderLineHeight(Number(btn.dataset.lh), true);
    announceStatus(`تباعد الأسطر ${lh}`);
  };
});
if ($("#settingsSepiaToggle")) {
  $("#settingsSepiaToggle").onchange = e => {
    const on = applyReaderSepia(e.target.checked, true);
    announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
  };
}
if ($("#settingsResetDisplayBtn")) {
  $("#settingsResetDisplayBtn").onclick = () => {
    applyTheme("light");
    applyContrast("normal", true);
    applyReaderPrefs({ fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false }, true);
    toast("تمت إعادة ضبط إعدادات المظهر والخط");
    announceStatus("تمت إعادة ضبط إعدادات المظهر والخط");
  };
}
if ($("#settingsOpenBackupBtn")) {
  $("#settingsOpenBackupBtn").onclick = () => openBackupModal($("#settingsOpenBackupBtn"), { initialTab: "export" });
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
  if ($("#qadaModalRoot") && !$("#qadaModalRoot").hidden) {
    handleDialogKeydown(e, $("#qadaModalDialog"), closeQadaModal);
    return;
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
function getCurrentPageId() {
  return (typeof document !== "undefined" && document.body && document.body.dataset && document.body.dataset.page) || "times";
}

function ensureTabRendered(name) {
  if (name === "calendar") {
    if (!state.renderedTabs.calendar || state.dirtyTabs.calendar) {
      state.recentSearches = loadRecentSearches();
      renderCalendar();
      renderDayOccasions();
      renderGlobalSearchTypeChips();
      renderSearchCategories();
      renderGlobalSearchResults({ announce: false });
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
    if (typeof syncOfflinePackUI === "function") syncOfflinePackUI();
    if (typeof probeOfflinePackCache === "function" && !state.offlinePack.probed) {
      probeOfflinePackCache();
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
}

async function writeCatalogToIdb(bundle) {
  if (!bundle || !Array.isArray(bundle.data) || !bundle.data.length) return false;
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readwrite");
      const payload = {
        schemaVersion: MAFATIH_IDB_SCHEMA_VERSION,
        updatedAt: Date.now(),
        data: bundle.data,
        calendarSchedule: bundle.calendarSchedule || null,
        hijriDayBuckets: bundle.hijriDayBuckets || null,
        timingWindows: bundle.timingWindows || null,
        sourcesCatalog: Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog : [],
        citationsById: bundle.citationsById || null,
        dataMode: bundle.dataMode || "static",
        etag: typeof bundle.etag === "string" && bundle.etag ? bundle.etag : null,
        lastModified: typeof bundle.lastModified === "string" && bundle.lastModified ? bundle.lastModified : null,
        scheduleEtag: typeof bundle.scheduleEtag === "string" && bundle.scheduleEtag ? bundle.scheduleEtag : null,
        scheduleLastModified: typeof bundle.scheduleLastModified === "string" && bundle.scheduleLastModified ? bundle.scheduleLastModified : null,
        bucketsEtag: typeof bundle.bucketsEtag === "string" && bundle.bucketsEtag ? bundle.bucketsEtag : null,
        bucketsLastModified: typeof bundle.bucketsLastModified === "string" && bundle.bucketsLastModified ? bundle.bucketsLastModified : null,
        manifestHashes: bundle.manifestHashes && typeof bundle.manifestHashes === "object" && !Array.isArray(bundle.manifestHashes)
          ? { ...bundle.manifestHashes }
          : null
      };
      tx.objectStore(MAFATIH_IDB_CATALOG_STORE).put(payload, MAFATIH_IDB_CATALOG_KEY);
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

async function writeDetailToIdb(itemId, detail) {
  if (!detail) return false;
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
  state.dataById = new Map(state.data.map(it => [it.id, it]));
  state.dailyItems = state.data.filter(it => {
    const ew = it && it.execution_window;
    return ew ? ew.recurrence === "daily" : (it && it.temporal === "يومي / أوقات اليوم");
  });
  state.calendarSchedule = bundle.calendarSchedule && typeof bundle.calendarSchedule === "object" && !Array.isArray(bundle.calendarSchedule)
    ? bundle.calendarSchedule
    : null;
  state.hijriDayBuckets = bundle.hijriDayBuckets && typeof bundle.hijriDayBuckets === "object" && !Array.isArray(bundle.hijriDayBuckets)
    ? bundle.hijriDayBuckets
    : null;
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
  precomputeSearchFields(state.data);
  dayMatchCache.clear();
  invalidateWorshipCache();
  renderWorshipTimes();
  state.dirtyTabs.calendar = true;
  state.dirtyTabs.library = true;
  state.dirtyTabs.tracker = true;
  if (state.activeTab === "calendar" || state.activeTab === "library" || state.activeTab === "tracker") {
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

function isManifestFileStale(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return false;
  const stored = readStoredManifestHashes();
  const localHash = (state.manifestHashes && state.manifestHashes[filename]) || stored[filename] || null;
  return Boolean(localHash && localHash !== remoteHash);
}

function recordManifestFileHash(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return;
  if (!state.manifestHashes || typeof state.manifestHashes !== "object") state.manifestHashes = {};
  state.manifestHashes[filename] = remoteHash;
  const stored = readStoredManifestHashes();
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
  if (state.activeModal && state.activeModal.item) {
    const modalRoot = $("#modalRoot");
    const dlgBody = $("#dlgBody");
    if (modalRoot && !modalRoot.hidden && dlgBody && typeof dlgBody.querySelector === "function") {
      const provEl = dlgBody.querySelector(".prov-box");
      if (provEl) provEl.outerHTML = renderProvenanceHtml(state.activeModal.item);
    }
    const dlgSourcePop = $("#dlgSourcePopover");
    if (dlgSourcePop && !dlgSourcePop.hidden) {
      dlgSourcePop.innerHTML = renderActSourcePopoverHtml(state.activeModal.item);
    }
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

function loadCatalogInBackground() {
  if (state.dataLoaded) return Promise.resolve(state.data);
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
      loadCatalogIndex({ withMeta: true }),
      loadCalendarSchedule({ withMeta: true }),
      typeof loadHijriDayBuckets === "function"
        ? loadHijriDayBuckets({ withMeta: true })
        : Promise.resolve({ notModified: false, data: null, etag: null, lastModified: null })
    ]).then(async ([indexRes, scheduleRes, bucketsRes]) => {
      const manifest = await manifestPromise;
      if (manifest) state.catalogManifest = manifest;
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
      const manifestHashes = {};
      const idxHash = hashOf(manifest, "mafatih_index.json");
      const calHash = hashOf(manifest, "calendar_schedule.json");
      const bucketsHash = hashOf(manifest, "hijri_day_buckets.json");
      if (idxHash && data.length > 0) manifestHashes["mafatih_index.json"] = idxHash;
      if (calHash && calendarSchedule) manifestHashes["calendar_schedule.json"] = calHash;
      if (bucketsHash && hijriDayBuckets) manifestHashes["hijri_day_buckets.json"] = bucketsHash;
      state.manifestHashes = { ...manifestHashes };
      return {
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
        manifestHashes: Object.keys(manifestHashes).length ? manifestHashes : null
      };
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
      if (state.offlinePack && state.offlinePack.warming) {
        pendingIdleRewarm = true;
      } else if (typeof scheduleIdleChunkWarming === "function") {
        scheduleIdleChunkWarming();
      }
    }

    const remoteIndexHash = hashOf(manifest, "mafatih_index.json");
    const remoteScheduleHash = hashOf(manifest, "calendar_schedule.json");
    const remoteBucketsHash = hashOf(manifest, "hijri_day_buckets.json");
    const needIndex = !remoteIndexHash || storedHashes["mafatih_index.json"] !== remoteIndexHash;
    const needSchedule = !remoteScheduleHash || storedHashes["calendar_schedule.json"] !== remoteScheduleHash || !cached.calendarSchedule;
    const needBuckets = typeof loadHijriDayBuckets === "function" &&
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
    if (remoteIndexHash && (!needIndex || hasFreshIndex)) {
      nextHashes["mafatih_index.json"] = remoteIndexHash;
    }
    if (remoteScheduleHash && (!needSchedule || hasFreshSchedule)) {
      nextHashes["calendar_schedule.json"] = remoteScheduleHash;
    }
    if (remoteBucketsHash && (!needBuckets || hasFreshBuckets)) {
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
        if (Array.isArray(state.data) && state.data.length > 0 && typeof scheduleIdleChunkWarming === "function") {
          scheduleIdleChunkWarming();
        }
        return state.data;
      }
      return fetchColdBundle().then(fresh => {
        hydrateCatalogState(fresh);
        state.dataSource = "network";
        writeCatalogToIdb(fresh);
        if (Array.isArray(state.data) && state.data.length > 0 && typeof scheduleIdleChunkWarming === "function") {
          scheduleIdleChunkWarming();
        }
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

// @stitch-chunk:31

/* Versioned Local JSON Backup & Restore Dialog */
var BACKUP_SCHEMA_VERSION = 1;
const BACKUP_APP_ID = "amli";
const BACKUP_MAX_FILE_BYTES = 2 * 1024 * 1024;
const BACKUP_JSON_OBJECT_KEYS = Object.freeze([
  PROGRESS_KEY,
  DAILY_LOG_KEY,
  WORSHIP_HISTORY_KEY,
  TASBIH_STATE_KEY,
  READER_PREFS_KEY,
  READING_PROGRESS_KEY,
  ALERT_PREFS_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  CALC_SETTINGS_KEY
]);
const BACKUP_JSON_ARRAY_KEYS = Object.freeze([
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  RECENT_READS_KEY
]);
const BACKUP_STRING_KEYS = Object.freeze([
  HIJRI_OFFSET_KEY,
  READER_FONT_SIZE_KEY,
  "mafatih_theme",
  "mafatih_contrast",
  "mafatih_shuruq",
  "mafatih_asr_fadila",
  "mafatih_isha_opt"
]);
const BACKUP_USER_DATA_KEYS = Object.freeze([
  ...BACKUP_JSON_OBJECT_KEYS,
  ...BACKUP_JSON_ARRAY_KEYS,
  ...BACKUP_STRING_KEYS
]);
const BACKUP_USER_DATA_KEY_SET = new Set(BACKUP_USER_DATA_KEYS);
const BACKUP_JSON_OBJECT_KEY_SET = new Set(BACKUP_JSON_OBJECT_KEYS);
const BACKUP_JSON_ARRAY_KEY_SET = new Set(BACKUP_JSON_ARRAY_KEYS);
const BACKUP_EXCLUDED_KEYS = Object.freeze([
  FIRED_ALERTS_KEY,
  GEOCODE_CACHE_KEY,
  MAFATIH_MANIFEST_HASHES_KEY,
  LEGACY_COMPLETIONS_KEY,
  LEGACY_HIJRI_OVERRIDE_KEY,
  "mafatih_coords",
  "mafatih_coords_source"
]);

const BACKUP_KEY_LABELS_AR = Object.freeze({
  [PROGRESS_KEY]: "سجل إتمام الأعمال",
  [DAILY_LOG_KEY]: "سجل الصلوات اليومي",
  [WORSHIP_HISTORY_KEY]: "سجل متابعة العبادات",
  [TASBIH_STATE_KEY]: "حالة المسبحة",
  [HIJRI_OFFSET_KEY]: "تعديل التاريخ الهجري",
  [READER_FONT_SIZE_KEY]: "حجم خط القراءة",
  [READER_PREFS_KEY]: "تفضيلات القراءة",
  [BOOKMARKS_KEY]: "المفضلة",
  [COLLECTIONS_KEY]: "المجموعات",
  [READING_PROGRESS_KEY]: "تقدم القراءة",
  [RECENT_READS_KEY]: "المقروء مؤخراً",
  [ALERT_PREFS_KEY]: "إعدادات التنبيهات",
  [LOCATION_STORAGE_KEY]: "الموقع الجغرافي",
  [LOCATION_SETTINGS_KEY]: "إعدادات الموقع والحساب",
  [CALC_SETTINGS_KEY]: "إعدادات حساب المواقيت",
  mafatih_theme: "المظهر",
  mafatih_contrast: "التباين العالي",
  mafatih_shuruq: "خيار عرض الشروق",
  mafatih_asr_fadila: "خيار فضيلة العصر",
  mafatih_isha_opt: "خيار وقت العشاء"
});

function isPlainObject(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function buildBackupFilename(now = new Date()) {
  const d = (now && typeof now.getFullYear === "function" && !Number.isNaN(now.getTime())) ? now : new Date();
  const y = String(d.getFullYear());
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `amli-backup-${y}-${m}-${day}.json`;
}

function readStoredBackupValue(key) {
  if (typeof localStorage === "undefined") return { present: false, value: null };
  let raw = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { present: false, value: null };
  }
  if (raw === null) return { present: false, value: null };
  if (BACKUP_JSON_OBJECT_KEY_SET.has(key) || BACKUP_JSON_ARRAY_KEY_SET.has(key)) {
    try {
      const parsed = JSON.parse(raw);
      if (BACKUP_JSON_OBJECT_KEY_SET.has(key) && isPlainObject(parsed)) {
        return { present: true, value: parsed };
      }
      if (BACKUP_JSON_ARRAY_KEY_SET.has(key) && Array.isArray(parsed)) {
        return { present: true, value: parsed };
      }
    } catch {}
    return { present: false, value: null };
  }
  return { present: true, value: String(raw) };
}

function buildBackupPayload(now = new Date()) {
  const d = (now && typeof now.getTime === "function" && !Number.isNaN(now.getTime())) ? now : new Date();
  const keys = {};
  for (const key of BACKUP_USER_DATA_KEYS) {
    const rec = readStoredBackupValue(key);
    if (rec.present) {
      keys[key] = rec.value;
    }
  }
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_ID,
    exportedAt: d.toISOString(),
    keys
  };
}

function normalizeRecentReadsList(raw, maxItems = RECENT_READS_MAX_ITEMS) {
  if (!Array.isArray(raw)) return [];
  const byId = new Map();
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const id = Number(entry.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const updatedAt = Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : 0;
    const prev = byId.get(id);
    if (!prev || updatedAt > prev.updatedAt) {
      byId.set(id, { id, updatedAt });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, maxItems);
}

function enforceMaxDateKeys(map, maxDays) {
  if (!isPlainObject(map)) return {};
  const sortedKeys = Object.keys(map).sort();
  const kept = sortedKeys.length > maxDays ? sortedKeys.slice(-maxDays) : sortedKeys;
  const out = {};
  for (const k of kept) out[k] = map[k];
  return out;
}

function normalizeValidatedBackupKey(key, value, now = new Date()) {
  const label = BACKUP_KEY_LABELS_AR[key] || key;
  if (key === PROGRESS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const pruned = typeof pruneProgressStore === "function" ? pruneProgressStore(value) : value;
    return { ok: true, value: enforceMaxDateKeys(pruned, PROGRESS_MAX_DAYS) };
  }
  if (key === DAILY_LOG_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const migrated = typeof migrateLegacyDailyLogKeys === "function" ? migrateLegacyDailyLogKeys(value) : value;
    const pruned = typeof pruneDailyLog === "function" ? pruneDailyLog(migrated, now) : migrated;
    return { ok: true, value: enforceMaxDateKeys(pruned, DAILY_LOG_MAX_DAYS) };
  }
  if (key === WORSHIP_HISTORY_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const migrated = typeof migrateLegacyWorshipHistoryKeys === "function" ? migrateLegacyWorshipHistoryKeys(value) : value;
    const pruned = typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(migrated, now) : migrated;
    return { ok: true, value: enforceMaxDateKeys(pruned, WORSHIP_HISTORY_MAX_DAYS) };
  }
  if (key === TASBIH_STATE_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeTasbihState === "function" ? normalizeTasbihState(value) : value;
    return { ok: true, value: norm };
  }
  if (key === READER_PREFS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    if (value.fontSize !== undefined && !Number.isFinite(Number(value.fontSize))) {
      return { ok: false, error: `حجم الخط غير صالح في حقل ${label}.` };
    }
    if (value.lineHeight !== undefined && !Number.isFinite(Number(value.lineHeight))) {
      return { ok: false, error: `تباعد الأسطر غير صالح في حقل ${label}.` };
    }
    if (value.sepia !== undefined && typeof value.sepia !== "boolean") {
      return { ok: false, error: `قيمة خلفية القراءة غير صالحة في حقل ${label}.` };
    }
    const out = {};
    if (value.fontSize !== undefined) out.fontSize = clampReaderFontSize(value.fontSize);
    if (value.lineHeight !== undefined) out.lineHeight = normalizeReaderLineHeight(value.lineHeight);
    if (value.sepia !== undefined) out.sepia = value.sepia;
    return { ok: true, value: out };
  }
  if (key === BOOKMARKS_KEY) {
    if (!Array.isArray(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeBookmarksList === "function" ? normalizeBookmarksList(value) : value;
    return { ok: true, value: norm };
  }
  if (key === COLLECTIONS_KEY) {
    if (!Array.isArray(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeCollectionsStore === "function" ? normalizeCollectionsStore(value, []) : value;
    return { ok: true, value: norm };
  }
  if (key === READING_PROGRESS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const pruned = typeof pruneReadingProgressMap === "function"
      ? pruneReadingProgressMap(value, READING_PROGRESS_MAX_ITEMS)
      : value;
    return { ok: true, value: pruned };
  }
  if (key === RECENT_READS_KEY) {
    if (!Array.isArray(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    return { ok: true, value: normalizeRecentReadsList(value, RECENT_READS_MAX_ITEMS) };
  }
  if (key === ALERT_PREFS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeAlertPrefs === "function" ? normalizeAlertPrefs(value) : value;
    return { ok: true, value: norm };
  }
  if (key === LOCATION_STORAGE_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const rec = typeof parseSavedLocationRecord === "function" ? parseSavedLocationRecord(value, value.source) : null;
    if (!rec) return { ok: false, error: `إحداثيات الموقع غير صالحة في حقل ${label}.` };
    return {
      ok: true,
      value: {
        lat: rec.lat,
        lng: rec.lng,
        cityAr: rec.cityAr,
        countryAr: rec.countryAr,
        tz: rec.tz,
        source: rec.source
      }
    };
  }
  if (key === LOCATION_SETTINGS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    if (value.onlineGeocodingEnabled !== undefined && typeof value.onlineGeocodingEnabled !== "boolean") {
      return { ok: false, error: `قيمة البحث الجغرافي غير صالحة في حقل ${label}.` };
    }
    return { ok: true, value: { ...value } };
  }
  if (key === CALC_SETTINGS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeCalcSettings === "function" ? normalizeCalcSettings(value) : value;
    return { ok: true, value: norm };
  }
  if (key === HIJRI_OFFSET_KEY) {
    const num = typeof value === "number" ? value : (typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : NaN);
    if (!Number.isInteger(num) || num < HIJRI_OFFSET_MIN || num > HIJRI_OFFSET_MAX) {
      return { ok: false, error: `قيمة ${label} يجب أن تكون عدداً صحيحاً بين ${HIJRI_OFFSET_MIN} و ${HIJRI_OFFSET_MAX}.` };
    }
    return { ok: true, value: String(num) };
  }
  if (key === READER_FONT_SIZE_KEY) {
    const num = typeof value === "number" ? value : (typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : NaN);
    if (!Number.isFinite(num) || num < READER_FONT_MIN || num > READER_FONT_MAX) {
      return { ok: false, error: `قيمة ${label} غير صالحة.` };
    }
    return { ok: true, value: String(Math.round(num)) };
  }
  if (key === "mafatih_theme") {
    if (value !== "light" && value !== "dark") {
      return { ok: false, error: `قيمة ${label} يجب أن تكون light أو dark.` };
    }
    return { ok: true, value };
  }
  if (key === "mafatih_contrast") {
    if (value !== "high" && value !== "normal") {
      return { ok: false, error: `قيمة ${label} غير صالحة.` };
    }
    return { ok: true, value };
  }
  if (key === "mafatih_shuruq" || key === "mafatih_asr_fadila" || key === "mafatih_isha_opt") {
    if (value !== "0" && value !== "1") {
      return { ok: false, error: `قيمة ${label} غير صالحة.` };
    }
    return { ok: true, value };
  }
  return { ok: false, error: `حقل غير معروف: ${key}` };
}

function summarizeBackupKeys(keys) {
  const src = isPlainObject(keys) ? keys : {};
  const worshipDays = isPlainObject(src[WORSHIP_HISTORY_KEY]) ? Object.keys(src[WORSHIP_HISTORY_KEY]).length : 0;
  const progressDays = isPlainObject(src[PROGRESS_KEY]) ? Object.keys(src[PROGRESS_KEY]).length : 0;
  let collectionsCount = 0;
  let favItemsCount = 0;
  if (Array.isArray(src[COLLECTIONS_KEY])) {
    collectionsCount = src[COLLECTIONS_KEY].length;
    const fav = src[COLLECTIONS_KEY].find(c => c && c.id === DEFAULT_COLLECTION_ID);
    if (fav && Array.isArray(fav.items)) favItemsCount = fav.items.length;
  }
  const bookmarksCount = Array.isArray(src[BOOKMARKS_KEY])
    ? Math.max(src[BOOKMARKS_KEY].length, favItemsCount)
    : favItemsCount;
  const recentReadsCount = Array.isArray(src[RECENT_READS_KEY]) ? src[RECENT_READS_KEY].length : 0;
  const readingProgressCount = isPlainObject(src[READING_PROGRESS_KEY]) ? Object.keys(src[READING_PROGRESS_KEY]).length : 0;
  const settingKeys = [
    HIJRI_OFFSET_KEY,
    READER_FONT_SIZE_KEY,
    READER_PREFS_KEY,
    ALERT_PREFS_KEY,
    LOCATION_STORAGE_KEY,
    LOCATION_SETTINGS_KEY,
    CALC_SETTINGS_KEY,
    TASBIH_STATE_KEY,
    "mafatih_theme",
    "mafatih_contrast",
    "mafatih_shuruq",
    "mafatih_asr_fadila",
    "mafatih_isha_opt"
  ];
  const settingsCount = settingKeys.filter(k => Object.prototype.hasOwnProperty.call(src, k)).length;
  return {
    worshipDays,
    progressDays,
    bookmarksCount,
    collectionsCount,
    recentReadsCount,
    readingProgressCount,
    settingsCount,
    totalKeys: Object.keys(src).length
  };
}

function validateBackupPayload(rawInput, now = new Date()) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    const byteLen = typeof Blob !== "undefined" ? new Blob([rawInput]).size : rawInput.length;
    if (byteLen > BACKUP_MAX_FILE_BYTES) {
      return { ok: false, error: "حجم الملف يتجاوز الحد الأقصى المسموح به (2 ميجابايت)." };
    }
    if (!rawInput.trim()) {
      return { ok: false, error: "ملف النسخة الاحتياطية فارغ." };
    }
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return { ok: false, error: "تعذر قراءة الملف: صيغة JSON غير صالحة أو تالفة." };
    }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: "بنية ملف النسخة الاحتياطية غير صالحة." };
  }
  if (parsed.app !== BACKUP_APP_ID) {
    return { ok: false, error: "هذا الملف لا يخص تطبيق مفاتيح الجنان (amli)." };
  }
  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `إصدار النسخة الاحتياطية (${String(parsed.schemaVersion ?? "غير محدد")}) غير مدعوم في هذا الإصدار.`
    };
  }
  if (!isPlainObject(parsed.keys)) {
    return { ok: false, error: "حقل البيانات (keys) مفقود أو غير صالح في الملف." };
  }

  const validatedKeys = {};
  const ignoredKeys = [];
  for (const [k, v] of Object.entries(parsed.keys)) {
    if (!BACKUP_USER_DATA_KEY_SET.has(k)) {
      ignoredKeys.push(k);
      continue;
    }
    const res = normalizeValidatedBackupKey(k, v, now);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    validatedKeys[k] = res.value;
  }

  return {
    ok: true,
    schemaVersion: parsed.schemaVersion,
    app: parsed.app,
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : "",
    keys: validatedKeys,
    ignoredKeys,
    summary: summarizeBackupKeys(validatedKeys)
  };
}

function mergeProgressMaps(existing, incoming) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [dateKey, dayObj] of Object.entries(src)) {
      if (!isPlainObject(dayObj)) continue;
      if (!merged[dateKey]) merged[dateKey] = {};
      for (const [itemId, rec] of Object.entries(dayObj)) {
        const prev = merged[dateKey][itemId];
        const nextRec = typeof mergeStationRecord === "function" ? mergeStationRecord(prev, rec) : rec;
        if (nextRec) merged[dateKey][itemId] = nextRec;
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  const pruned = typeof pruneProgressStore === "function" ? pruneProgressStore(merged) : merged;
  return enforceMaxDateKeys(pruned, PROGRESS_MAX_DAYS);
}

function mergeDailyLogMaps(existing, incoming, now = new Date()) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [dateKey, dayObj] of Object.entries(src)) {
      if (!isPlainObject(dayObj)) continue;
      if (!merged[dateKey]) merged[dateKey] = {};
      for (const [stId, rec] of Object.entries(dayObj)) {
        const prev = merged[dateKey][stId];
        const nextRec = typeof mergeStationRecord === "function" ? mergeStationRecord(prev, rec) : rec;
        if (nextRec) merged[dateKey][stId] = nextRec;
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  const pruned = typeof pruneDailyLog === "function" ? pruneDailyLog(merged, now) : merged;
  return enforceMaxDateKeys(pruned, DAILY_LOG_MAX_DAYS);
}

function mergeWorshipHistoryMaps(existing, incoming, now = new Date()) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [dateKey, entry] of Object.entries(src)) {
      const norm = typeof normalizeWorshipDayEntry === "function" ? normalizeWorshipDayEntry(entry) : entry;
      if (!norm) continue;
      if (!merged[dateKey]) {
        merged[dateKey] = {
          stations: { ...norm.stations },
          dhikrTotal: Number(norm.dhikrTotal) || 0,
          tasbihSessions: Number(norm.tasbihSessions) || 0
        };
      } else {
        const cur = merged[dateKey];
        for (const [stId, rec] of Object.entries(norm.stations || {})) {
          const nextRec = typeof mergeStationRecord === "function" ? mergeStationRecord(cur.stations[stId], rec) : rec;
          if (nextRec) cur.stations[stId] = nextRec;
        }
        cur.dhikrTotal = Math.max(Number(cur.dhikrTotal) || 0, Number(norm.dhikrTotal) || 0);
        cur.tasbihSessions = Math.max(Number(cur.tasbihSessions) || 0, Number(norm.tasbihSessions) || 0);
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  const pruned = typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(merged, now) : merged;
  return enforceMaxDateKeys(pruned, WORSHIP_HISTORY_MAX_DAYS);
}

function mergeBackupCollectionsLists(existing, incoming) {
  const existingNorm = typeof normalizeCollectionsStore === "function" ? normalizeCollectionsStore(existing, []) : (Array.isArray(existing) ? existing : []);
  const incomingNorm = typeof normalizeCollectionsStore === "function" ? normalizeCollectionsStore(incoming, []) : (Array.isArray(incoming) ? incoming : []);
  const byId = new Map();
  const order = [];
  for (const col of existingNorm) {
    byId.set(col.id, { ...col, items: Array.isArray(col.items) ? col.items.slice() : [] });
    order.push(col.id);
  }
  for (const col of incomingNorm) {
    if (byId.has(col.id)) {
      const cur = byId.get(col.id);
      cur.items = typeof normalizeBookmarksList === "function"
        ? normalizeBookmarksList([...cur.items, ...(col.items || [])])
        : Array.from(new Set([...cur.items, ...(col.items || [])]));
    } else {
      byId.set(col.id, { ...col, items: Array.isArray(col.items) ? col.items.slice() : [] });
      order.push(col.id);
    }
  }
  return typeof normalizeCollectionsStore === "function"
    ? normalizeCollectionsStore(order.map(id => byId.get(id)), [])
    : order.map(id => byId.get(id));
}

function mergeBackupReadingProgressMaps(existing, incoming) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [k, v] of Object.entries(src)) {
      if (!isPlainObject(v)) continue;
      const prev = merged[k];
      const nextTs = Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
      const prevTs = prev && Number.isFinite(Number(prev.updatedAt)) ? Number(prev.updatedAt) : -1;
      if (!prev || nextTs >= prevTs) {
        merged[k] = { ratio: v.ratio, updatedAt: nextTs };
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  return typeof pruneReadingProgressMap === "function"
    ? pruneReadingProgressMap(merged, READING_PROGRESS_MAX_ITEMS)
    : merged;
}

function writeStorageKey(key, value) {
  if (typeof localStorage === "undefined") return;
  if (BACKUP_JSON_OBJECT_KEY_SET.has(key) || BACKUP_JSON_ARRAY_KEY_SET.has(key)) {
    localStorage.setItem(key, JSON.stringify(value));
  } else {
    localStorage.setItem(key, String(value));
  }
}

function rehydrateStateFromStorage(now = new Date()) {
  if (typeof applyTheme === "function") {
    applyTheme(localStorage.getItem("mafatih_theme") || "light");
  }
  if (typeof applyContrast === "function") {
    applyContrast(localStorage.getItem("mafatih_contrast"), false);
  }
  if (typeof readSavedLocation === "function") {
    const savedLoc = readSavedLocation();
    state.location = {
      lat: savedLoc.lat,
      lng: savedLoc.lng,
      cityAr: savedLoc.cityAr,
      countryAr: savedLoc.countryAr,
      tz: savedLoc.tz || "",
      source: savedLoc.source
    };
    state.coords = { lat: savedLoc.lat, lng: savedLoc.lng };
    state.coordsSource = savedLoc.source;
    state.locationNeedsMigration = Boolean(savedLoc.needsMigration);
  }
  if (typeof readOnlineGeocodingEnabled === "function") {
    state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
  }
  if (typeof readCalcSettings === "function") {
    state.calcSettings = readCalcSettings();
  }
  if (Array.isArray(WORSHIP_TOGGLES)) {
    WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
      const on = localStorage.getItem(storageKey) === "1";
      state[stateKey] = on;
      const el = $(selector);
      if (el) el.checked = on;
    });
  }
  if (typeof loadAlertPrefs === "function") {
    state.alertPrefs = loadAlertPrefs();
  }
  if (typeof syncAlertPrefsUI === "function") {
    syncAlertPrefsUI();
  }
  if (typeof loadReaderPrefs === "function") {
    loadReaderPrefs();
  }
  if (typeof loadHijriDate === "function") {
    loadHijriDate(now);
  }
  if (typeof loadProgressStore === "function") {
    loadProgressStore();
  }
  if (typeof loadDailyLog === "function") {
    loadDailyLog(now);
  }
  if (typeof loadWorshipHistory === "function") {
    loadWorshipHistory(now);
  }
  if (typeof loadTasbihState === "function") {
    loadTasbihState();
  }
  if (typeof invalidateWorshipCache === "function") {
    invalidateWorshipCache();
  }
  if (typeof dayMatchCache !== "undefined" && dayMatchCache && typeof dayMatchCache.clear === "function") {
    dayMatchCache.clear();
  }
  if (typeof syncHijriDisplay === "function") {
    syncHijriDisplay();
  }
  if (typeof syncLocationUI === "function") {
    syncLocationUI();
  }
  if (typeof renderWorshipTimes === "function") {
    renderWorshipTimes();
  }
  if (typeof syncProgressViews === "function" && state.hijri && typeof getHijriDateKey === "function") {
    syncProgressViews(getHijriDateKey(state.hijri));
  }
  if (state.activeTab === "calendar" || state.renderedTabs.calendar) {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.activeTab === "library" || state.renderedTabs.library) {
    if (typeof renderLibraryTab === "function") renderLibraryTab();
  } else {
    state.dirtyTabs.library = true;
  }
  if (state.activeTab === "tracker" || state.renderedTabs.tracker) {
    if (typeof renderTrackerTab === "function") renderTrackerTab();
  } else {
    state.dirtyTabs.tracker = true;
  }
  if (state.activeReader && state.activeReader.item && typeof syncReaderSaveButton === "function") {
    syncReaderSaveButton(state.activeReader.item);
  }
}

function applyBackupImport(validatedKeys, { mode = "merge", now = new Date(), rehydrate = true } = {}) {
  if (!isPlainObject(validatedKeys)) {
    return { ok: false, error: "بيانات الاستيراد غير صالحة." };
  }
  const importMode = mode === "replace" ? "replace" : "merge";
  const appliedKeys = [];

  if (importMode === "replace") {
    for (const key of BACKUP_USER_DATA_KEYS) {
      if (Object.prototype.hasOwnProperty.call(validatedKeys, key)) {
        writeStorageKey(key, validatedKeys[key]);
        appliedKeys.push(key);
      } else if (typeof localStorage !== "undefined") {
        localStorage.removeItem(key);
      }
    }
  } else {
    for (const key of BACKUP_USER_DATA_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(validatedKeys, key)) continue;
      const incoming = validatedKeys[key];
      const existingRec = readStoredBackupValue(key);
      const existing = existingRec.present ? existingRec.value : null;

      if (key === PROGRESS_KEY) {
        writeStorageKey(key, mergeProgressMaps(existing, incoming));
      } else if (key === DAILY_LOG_KEY) {
        writeStorageKey(key, mergeDailyLogMaps(existing, incoming, now));
      } else if (key === WORSHIP_HISTORY_KEY) {
        writeStorageKey(key, mergeWorshipHistoryMaps(existing, incoming, now));
      } else if (key === BOOKMARKS_KEY) {
        const mergedBm = typeof normalizeBookmarksList === "function"
          ? normalizeBookmarksList([...(Array.isArray(existing) ? existing : []), ...incoming])
          : Array.from(new Set([...(Array.isArray(existing) ? existing : []), ...incoming]));
        writeStorageKey(key, mergedBm);
      } else if (key === COLLECTIONS_KEY) {
        writeStorageKey(key, mergeBackupCollectionsLists(existing, incoming));
      } else if (key === READING_PROGRESS_KEY) {
        writeStorageKey(key, mergeBackupReadingProgressMaps(existing, incoming));
      } else if (key === RECENT_READS_KEY) {
        const combined = [...(Array.isArray(existing) ? existing : []), ...incoming];
        writeStorageKey(key, normalizeRecentReadsList(combined, RECENT_READS_MAX_ITEMS));
      } else if (key === READER_PREFS_KEY) {
        const mergedPrefs = isPlainObject(existing) ? { ...existing, ...incoming } : { ...incoming };
        writeStorageKey(key, mergedPrefs);
        if (mergedPrefs.fontSize !== undefined && !Object.prototype.hasOwnProperty.call(validatedKeys, READER_FONT_SIZE_KEY)) {
          writeStorageKey(READER_FONT_SIZE_KEY, String(clampReaderFontSize(mergedPrefs.fontSize)));
        }
      } else if (key === READER_FONT_SIZE_KEY) {
        writeStorageKey(key, incoming);
        if (!Object.prototype.hasOwnProperty.call(validatedKeys, READER_PREFS_KEY)) {
          const prevPrefsRec = readStoredBackupValue(READER_PREFS_KEY);
          if (prevPrefsRec.present && isPlainObject(prevPrefsRec.value)) {
            writeStorageKey(READER_PREFS_KEY, { ...prevPrefsRec.value, fontSize: clampReaderFontSize(incoming) });
          }
        }
      } else if (key === LOCATION_SETTINGS_KEY) {
        const mergedLocSettings = isPlainObject(existing) ? { ...existing, ...incoming } : { ...incoming };
        writeStorageKey(key, mergedLocSettings);
      } else if (key === ALERT_PREFS_KEY) {
        const mergedAlerts = isPlainObject(existing) ? normalizeAlertPrefs({ ...existing, ...incoming }) : incoming;
        writeStorageKey(key, mergedAlerts);
      } else {
        writeStorageKey(key, incoming);
      }
      appliedKeys.push(key);
    }
  }

  if (rehydrate) {
    rehydrateStateFromStorage(now);
  }
  return { ok: true, mode: importMode, appliedKeys };
}

function exportBackupToFile(now = new Date()) {
  const payload = buildBackupPayload(now);
  const filename = buildBackupFilename(now);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch {}
  }, 1000);
  const msg = `تم تصدير النسخة الاحتياطية (${filename})`;
  if (typeof toast === "function") toast(msg);
  if (typeof announceStatus === "function") announceStatus(msg);
  return { ok: true, filename, payload, keyCount: Object.keys(payload.keys).length };
}

function formatBackupExportDate(isoStr) {
  if (!isoStr || typeof isoStr !== "string") return "غير محدد";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  try {
    return new Intl.DateTimeFormat("ar", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(d);
  } catch {
    return isoStr.slice(0, 10);
  }
}

function openBackupDialog({ triggerEl = null } = {}) {
  resetSharedModalState("backupDialogOpen");
  const currentPayload = buildBackupPayload();
  const currentSummary = summarizeBackupKeys(currentPayload.keys);
  let pendingValidation = null;

  $("#dlgTitle").textContent = "النسخ الاحتياطي والاستعادة";
  $("#dlgBody").innerHTML = `
    <div class="backup-shell" id="backupDialogShell" dir="rtl">
      <section class="backup-section" aria-labelledby="backupExportHeading">
        <div class="backup-section-head">
          <h4 class="backup-section-title" id="backupExportHeading">${ic("download", "s18")}<span>تصدير نسخة احتياطية</span></h4>
        </div>
        <p class="backup-section-desc">احفظ سجل الصلوات والسلاسل والمفضلة والمجموعات وإعدادات التطبيق في ملف JSON محلي لاستعادتها على أي جهاز دون حساب.</p>
        <div class="backup-stats-grid" id="backupCurrentStats" aria-label="ملخص البيانات المحفوظة حالياً">
          <div class="backup-stat-card">
            <span class="backup-stat-val" id="backupCurDaysVal">${currentSummary.worshipDays}</span>
            <span class="backup-stat-lbl">أيام المتابعة</span>
          </div>
          <div class="backup-stat-card">
            <span class="backup-stat-val" id="backupCurColsVal">${currentSummary.collectionsCount}</span>
            <span class="backup-stat-lbl">المجموعات</span>
          </div>
          <div class="backup-stat-card">
            <span class="backup-stat-val" id="backupCurBmVal">${currentSummary.bookmarksCount}</span>
            <span class="backup-stat-lbl">المفضلة</span>
          </div>
        </div>
        <button type="button" class="btn btn-primary sl backup-action-btn" id="backupExportBtn">
          ${ic("download", "s18")}
          <span>تصدير نسخة احتياطية (JSON)</span>
        </button>
      </section>

      <section class="backup-section" aria-labelledby="backupImportHeading">
        <div class="backup-section-head">
          <h4 class="backup-section-title" id="backupImportHeading">${ic("upload", "s18")}<span>استعادة من ملف</span></h4>
        </div>
        <p class="backup-section-desc">اختر ملف نسخة احتياطية بصيغة .json (بحد أقصى 2 ميجابايت) لمراجعة محتواه قبل الدمج أو الاستبدال.</p>
        <div class="backup-file-wrap">
          <input type="file" class="backup-file-input" id="backupFileInput" accept=".json,application/json">
          <label class="backup-file-label sl" for="backupFileInput" id="backupFileLabel">
            ${ic("upload", "s18")}
            <span>اختيار ملف نسخة احتياطية (.json)</span>
          </label>
        </div>

        <div class="backup-error-box" id="backupErrorBox" role="alert" hidden>
          ${ic("error", "s18")}
          <span id="backupErrorText"></span>
        </div>

        <div class="backup-summary-card" id="backupImportSummary" hidden>
          <div class="backup-summary-head">
            <span class="backup-summary-title">ملخص النسخة المختارة</span>
            <span class="backup-summary-meta" id="backupImportDate"></span>
          </div>
          <div class="backup-stats-grid" aria-label="إحصائيات ملف النسخة الاحتياطية">
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpDaysVal">0</span>
              <span class="backup-stat-lbl">أيام المتابعة</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpColsVal">0</span>
              <span class="backup-stat-lbl">المجموعات</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpBmVal">0</span>
              <span class="backup-stat-lbl">المفضلة</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpSettingsVal">0</span>
              <span class="backup-stat-lbl">الإعدادات</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpProgressVal">0</span>
              <span class="backup-stat-lbl">سجل الأعمال</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpKeysVal">0</span>
              <span class="backup-stat-lbl">إجمالي الحقول</span>
            </div>
          </div>

          <fieldset class="backup-mode-group">
            <legend class="backup-mode-legend">اختر طريقة الاستعادة:</legend>
            <label class="backup-mode-opt" for="backupModeMerge">
              <input type="radio" name="backupImportMode" id="backupModeMerge" value="merge" checked>
              <span class="backup-mode-text">
                <span class="backup-mode-title">دمج مع البيانات الحالية (موصى به)</span>
                <span class="backup-mode-sub">يحفظ أيام المتابعة الحالية ويضيف السجلات والمجموعات الجديدة دون تكرار.</span>
              </span>
            </label>
            <label class="backup-mode-opt" for="backupModeReplace">
              <input type="radio" name="backupImportMode" id="backupModeReplace" value="replace">
              <span class="backup-mode-text">
                <span class="backup-mode-title">استبدال كامل</span>
                <span class="backup-mode-sub">يستبدل جميع البيانات والإعدادات الحالية بمحتوى ملف النسخة الاحتياطية.</span>
              </span>
            </label>
          </fieldset>

          <div class="backup-actions-row">
            <button type="button" class="btn btn-primary sl" id="backupConfirmImportBtn">تأكيد الاستعادة</button>
            <button type="button" class="btn outlined sl" id="backupCancelImportBtn">إلغاء</button>
          </div>
        </div>
      </section>
    </div>
  `;

  const showError = msg => {
    pendingValidation = null;
    const errBox = $("#backupErrorBox");
    const errTxt = $("#backupErrorText");
    const sumBox = $("#backupImportSummary");
    if (sumBox) sumBox.hidden = true;
    if (errTxt) errTxt.textContent = msg;
    if (errBox) errBox.hidden = false;
    if (typeof announceStatus === "function") announceStatus(msg);
  };

  const clearImportPreview = () => {
    pendingValidation = null;
    const errBox = $("#backupErrorBox");
    const sumBox = $("#backupImportSummary");
    const input = $("#backupFileInput");
    if (errBox) errBox.hidden = true;
    if (sumBox) sumBox.hidden = true;
    if (input) input.value = "";
  };

  if ($("#backupExportBtn")) {
    $("#backupExportBtn").onclick = () => {
      exportBackupToFile();
    };
  }

  if ($("#backupFileInput")) {
    $("#backupFileInput").onchange = e => {
      const file = e.target && e.target.files ? e.target.files[0] : null;
      if (!file) return;
      if (file.size > BACKUP_MAX_FILE_BYTES) {
        showError("حجم الملف يتجاوز الحد الأقصى المسموح به (2 ميجابايت).");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === "string" ? reader.result : "";
        const result = validateBackupPayload(text);
        if (!result.ok) {
          showError(result.error);
          return;
        }
        pendingValidation = result;
        const errBox = $("#backupErrorBox");
        if (errBox) errBox.hidden = true;
        const sum = result.summary;
        if ($("#backupImportDate")) $("#backupImportDate").textContent = `تاريخ التصدير: ${formatBackupExportDate(result.exportedAt)}`;
        if ($("#backupImpDaysVal")) $("#backupImpDaysVal").textContent = String(sum.worshipDays);
        if ($("#backupImpColsVal")) $("#backupImpColsVal").textContent = String(sum.collectionsCount);
        if ($("#backupImpBmVal")) $("#backupImpBmVal").textContent = String(sum.bookmarksCount);
        if ($("#backupImpSettingsVal")) $("#backupImpSettingsVal").textContent = String(sum.settingsCount);
        if ($("#backupImpProgressVal")) $("#backupImpProgressVal").textContent = String(sum.progressDays);
        if ($("#backupImpKeysVal")) $("#backupImpKeysVal").textContent = String(sum.totalKeys);
        const sumBox = $("#backupImportSummary");
        if (sumBox) sumBox.hidden = false;
        if (typeof announceStatus === "function") {
          announceStatus("تم التحقق من ملف النسخة الاحتياطية بنجاح. اختر الدمج أو الاستبدال ثم اضغط تأكيد الاستعادة.");
        }
      };
      reader.onerror = () => {
        showError("تعذر قراءة الملف المختار. يرجى المحاولة مرة أخرى.");
      };
      reader.readAsText(file, "UTF-8");
    };
  }

  if ($("#backupCancelImportBtn")) {
    $("#backupCancelImportBtn").onclick = () => {
      clearImportPreview();
      const label = $("#backupFileLabel");
      if (label) label.focus();
    };
  }

  if ($("#backupConfirmImportBtn")) {
    $("#backupConfirmImportBtn").onclick = () => {
      if (!pendingValidation || !pendingValidation.ok) return;
      const modeInput = document.querySelector('input[name="backupImportMode"]:checked');
      const mode = modeInput && modeInput.value === "replace" ? "replace" : "merge";
      const res = applyBackupImport(pendingValidation.keys, { mode });
      if (!res.ok) {
        showError(res.error || "تعذر إتمام عملية الاستعادة.");
        return;
      }
      closeModal();
      const msg = mode === "replace"
        ? "تم استبدال البيانات واستعادة النسخة الاحتياطية بنجاح"
        : "تم دمج النسخة الاحتياطية مع بياناتك الحالية بنجاح";
      if (typeof toast === "function") toast(msg);
      if (typeof announceStatus === "function") announceStatus(msg);
    };
  }

  showModal(triggerEl);
}

function init() {
  const page = typeof getCurrentPageId === "function" ? getCurrentPageId() : "times";
  state.activeTab = page;
  state.calcSettings = readCalcSettings();
  loadReaderPrefs();
  loadHijriDate();
  loadWorshipHistory();
  if (typeof loadQadaLedger === "function") loadQadaLedger();
  loadTasbihState();
  state.firedToday = loadFiredAlerts(new Date().toDateString());
  if (typeof loadRecentSearches === "function") state.recentSearches = loadRecentSearches();
  renderWorshipTimes();
  if (page === "calendar") {
    renderCalendar();
    renderDayOccasions();
    renderSearchCategories();
    renderGlobalSearchResults({ announce: false });
    state.renderedTabs.calendar = true;
  } else if (page === "library") {
    if (typeof ensureTabRendered === "function") ensureTabRendered("library");
  } else if (page === "tracker") {
    if (typeof ensureTabRendered === "function") ensureTabRendered("tracker");
  } else if (page === "settings") {
    if (typeof ensureTabRendered === "function") ensureTabRendered("settings");
  } else {
    state.renderedTabs.times = true;
  }
  syncLocationUI();
  if (typeof syncTasbihFabVisibility === "function") syncTasbihFabVisibility();
  if (!HIJRI_INTL.supported) loadHijriMonthsTable();
  if (state.locationNeedsMigration) ensureCitiesLoaded();
  if (typeof autoDetectLocationByIpIfUnset === "function") autoDetectLocationByIpIfUnset();
  loadCatalogInBackground();
  setInterval(tickWorshipClock, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      tickWorshipClock();
      const rv = $("#readerView");
      if (rv && !rv.hidden && state.readerKeepAwake) {
        acquireReaderWakeLock();
      }
    } else {
      pauseReaderAutoScroll("hidden");
      releaseReaderWakeLock();
    }
  });
}
// @stitch-chunk-end

// @stitch-module-footer-start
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
  return loadLocationHubModule().then(mod => mod.autoDetectLocationByIpIfUnset(options));
}
function cancelPendingNominatimSearch() { return lazyHooks.cancelPendingNominatimSearch?.(); }
function clearActiveCalcDraftReader() { return lazyHooks.clearActiveCalcDraftReader?.(); }
function clearCalcSettingsDraft() { return lazyHooks.clearCalcSettingsDraft?.(); }

async function openQiblaDialog(opts = {}) {
  const mod = await loadQiblaModule();
  return mod.openQiblaDialog(opts);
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
function closeQadaModal() { return lazyHooks.closeQadaModal?.(); }
function loadQadaLedger() { return lazyHooks.loadQadaLedger?.(); }
function renderTasbihUI() { return lazyHooks.renderTasbihUI?.(); }
function renderTrackerChecklist(now) { return lazyHooks.renderTrackerChecklist?.(now); }
async function renderTrackerTab() {
  const mod = await loadTrackerTasbihModule();
  if (typeof mod.loadQadaLedger === "function") mod.loadQadaLedger();
  return mod.renderTrackerTab();
}
async function renderOfflineLibraryCard() {
  if (!$("#offlineLibraryCard")) return;
  const mod = await loadTrackerTasbihModule();
  return mod.renderOfflineLibraryCard();
}
async function renderLibraryTab() {
  const mod = await loadTrackerTasbihModule();
  return mod.renderLibraryTab();
}

async function openBackupModal(triggerEl = null, options = {}) {
  const mod = await loadBackupModule();
  return mod.openBackupModal(triggerEl, options);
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
  getBaseTimes,
  invalidateWorshipCache,
  renderWorshipTimes,
  handleCalcDirtyNavigationAttempt,
  applyCalcSettingsUpdate,
  normArSearch,
  renderCalendar,
  renderDayOccasions,
  escapeHtml,
  showModal,
  resetSharedModalState,
  closeModal,
  isManifestFileStale,
  recordManifestFileHash,
  isDisplayablePractice,
  comparePendingOrder,
  getCanonicalShelf,
  isOtherDeedsItem,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  renderDataPending,
  buildCategoryButton,
  renderFilterSheetOptions,
  createLibCard,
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
  hijriToGregorian,
  isValidHijriDateKey,
  isValidDateObj,
  resolveHijriDate,
  toggleItemCompleteAll,
  getCompletionAriaLabel,
  buildAccessibleButtonLabel,
  getIslamicDayKey,
  getObligatoryPrayerIds,
  recordWorshipDhikr,
  getWorshipDayObligatoryCount,
  computeWorshipStreaks,
  resetWorshipHistory,
  buildWorshipStations,
  getStationTotalSteps,
  syncProgressViews,
  getDialogFocusables,
  getRequiredDetailBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  scheduleIdleChunkWarming,
  getDefaultCollection,
  renameCollection,
  deleteCollection,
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
  debouncedRenderDayOccasions,
  itemDetailCache,
  requestGPS,
  renderTasbihUI,
  renderTrackerTab,
  renderLibraryTab,
  renderOfflineLibraryCard,
  openLocationCalcHub,
  openLocationModal,
  openCalcSettingsModal,
  openQiblaDialog,
  openItemReader,
  openTasbihModal,
  openQadaModal,
  openBackupModal,
  hasActSourceMetadata,
  syncDlgSourceButton,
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

if (typeof document !== "undefined") {
  if ($("#qiblaBtn")) {
    $("#qiblaBtn").onclick = () => openQiblaDialog({ triggerEl: $("#qiblaBtn") });
  }
  if ($("#tasbihFab")) {
    $("#tasbihFab").onclick = () => openTasbihModal({ triggerEl: $("#tasbihFab") });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
}

export {
  loadLocationHubModule,
  loadQiblaModule,
  loadReaderModule,
  loadTrackerTasbihModule,
  loadBackupModule,
  openLocationCalcHub,
  openLocationModal,
  openCalcSettingsModal,
  openQiblaDialog,
  openItemReader,
  openTasbihModal,
  openQadaModal,
  openBackupModal,
  renderTrackerTab,
  renderLibraryTab,
  init
};
// @stitch-module-footer-end
