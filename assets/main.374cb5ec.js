// Core startup ES module: Worship Times, Hijri Header, Calendar, Other Deeds, Modal Detail Loader, IndexedDB & Lazy Loaders.
import WorshipSchedule from "../src/worship-schedule.js";
import {
  coreHooks,
  lazyHooks,
  dayMatchCache,
  itemDetailCache,
  modalRequestState,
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
  DEFAULT_ALERT_PREFS,
  VALID_PRE_ALERT_MINUTES,
  VALID_ALERT_SOUND_MODES,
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
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  READING_PROGRESS_DEBOUNCE_MS,
  RECENT_READS_MAX_ITEMS,
  FAVORITES_TAG,
  DEFAULT_LOCATION,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  VALID_LOCATION_SOURCES,
  readUnifiedLocationSettingsRaw,
  readOnlineGeocodingEnabled,
  isValidCoords,
  parseSavedLocationRecord,
  readSavedLocation,
  INITIAL_LOCATION,
  WORSHIP_TOGGLES,
  state,
  $,
  $$,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  dismissToast,
  toast,
  escapeHtml,
  buildAccessibleButtonLabel,
  worshipRenderState,
  CALC_SETTINGS_KEY,
  CALC_SETTINGS_VERSION,
  CALC_ANGLE_MIN,
  CALC_ANGLE_MAX,
  CALC_OFFSET_MIN,
  CALC_OFFSET_MAX,
  CALC_METHODS,
  VALID_CALC_METHOD_IDS,
  HIGH_LATITUDE_RULES,
  VALID_HIGH_LAT_RULES,
  ASR_MADHABS,
  VALID_ASR_MADHABS,
  PRAYER_ADJUSTMENT_FIELDS,
  DEFAULT_CALC_SETTINGS,
  cloneDefaultCalcSettings,
  parseCalcNumber,
  clampAngle,
  clampOffset,
  normalizeCalcSettings,
  readCalcSettings,
  persistCalcSettings,
  getCalcMethodMeta,
  getCalcSettingsKey,
  countNonZeroAdjustments,
  syncCalcMethodSummary,
  getLocationPillText,
  getLocationSourceLabel,
  syncUnconfirmedLocationBanner,
  syncLocationUI,
  QIBLA_ALIGNMENT_THRESHOLD_DEG,
  QIBLA_SENSOR_TIMEOUT_MS,
  ARABIC_CARDINAL_DIRECTIONS,
  normalizeAngle,
  shortestAngleDelta,
  computeQiblaBearing,
  getArabicCardinalDirection,
  formatQiblaDegreeText,
  formatQiblaBearingSummary,
  syncQiblaInlineUI,
  renderQiblaLaunchButtonHtml,
  TASBIH_PRESET_ORDER,
  STATION_TASBIH_PRESETS,
  normalizeTasbihState,
  saveTasbihState,
  loadTasbihState,
  syncTasbihFabBadge,
  buildTasbihLaunchButtonsHtml,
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
} from "./state.798089b3.js";

/* Guarded Lazy Native ES Module Loaders (Double-Click & Race Safe) */
const lazyModuleCache = new Map();
const inFlightLazyActions = new Set();
let lazyDialogToken = 0;

function loadLazyModule(key, importer) {
  if (!lazyModuleCache.has(key)) {
    const p = Promise.resolve()
      .then(importer)
      .catch(err => {
        lazyModuleCache.delete(key);
        toast("تعذر تحميل الأداة، يرجى المحاولة مجدداً");
        throw err;
      });
    lazyModuleCache.set(key, p);
  }
  return lazyModuleCache.get(key);
}

function loadLocationHub() {
  return loadLazyModule("location-hub", () => import("./location-hub.264ef4db.js"));
}

function loadReaderModule() {
  return loadLazyModule("reader", () => import("./reader.be5ac68f.js"));
}

function loadQiblaModule() {
  return loadLazyModule("qibla", () => import("./qibla.99dbcd45.js"));
}

function loadTrackerTasbihModule() {
  return loadLazyModule("tracker-tasbih", () => import("./tracker-tasbih.7acb8f48.js"));
}

function loadOtherDeedsModule() {
  return loadLazyModule("other-deeds", () => import("./other-deeds.65e75789.js"));
}

function openHijriAdjustModal(triggerEl = null) {
  return runGuardedLazyAction("hijri-modal", triggerEl, async token => {
    const mod = await loadLocationHub();
    if (token !== lazyDialogToken) return;
    return mod.openHijriAdjustModal(triggerEl);
  });
}

function openCatModal() {
  return loadOtherDeedsModule().then(mod => mod.openCatModal());
}

function closeCatModal(restoreFocus = true) {
  lazyHooks.closeCatModal?.(restoreFocus);
}

async function runGuardedLazyAction(actionKey, triggerEl, fn) {
  if (inFlightLazyActions.has(actionKey)) return;
  inFlightLazyActions.add(actionKey);
  const token = ++lazyDialogToken;
  if (triggerEl && typeof triggerEl.setAttribute === "function") {
    triggerEl.setAttribute("aria-busy", "true");
  }
  try {
    return await fn(token);
  } finally {
    inFlightLazyActions.delete(actionKey);
    if (triggerEl && typeof triggerEl.removeAttribute === "function") {
      triggerEl.removeAttribute("aria-busy");
    }
  }
}

function openLocationCalcHub(triggerEl = null, initialTab = "location", options = {}) {
  return runGuardedLazyAction("location-hub", triggerEl, async token => {
    const mod = await loadLocationHub();
    if (token !== lazyDialogToken) return;
    return mod.openLocationCalcHub(triggerEl, initialTab, options);
  });
}

function openLocationModal(triggerEl = null, options = {}) {
  return runGuardedLazyAction("location-modal", triggerEl, async token => {
    const mod = await loadLocationHub();
    if (token !== lazyDialogToken) return;
    return mod.openLocationModal(triggerEl, options);
  });
}

function openCalcSettingsModal(triggerEl = null, options = {}) {
  return runGuardedLazyAction("calc-modal", triggerEl, async token => {
    const mod = await loadLocationHub();
    if (token !== lazyDialogToken) return;
    return mod.openCalcSettingsModal(triggerEl, options);
  });
}

function ensureCitiesLoaded() {
  return loadLocationHub().then(mod => mod.ensureCitiesLoaded());
}

function requestGPS(userInitiated = false, options = {}) {
  return loadLocationHub().then(mod => mod.requestGPS(userInitiated, options));
}

function openQiblaDialog(options = {}) {
  const triggerEl = options && options.triggerEl ? options.triggerEl : null;
  return runGuardedLazyAction("qibla-dialog", triggerEl, async token => {
    const mod = await loadQiblaModule();
    if (token !== lazyDialogToken) return;
    return mod.openQiblaDialog(options);
  });
}

function openItemReader(item, options = {}) {
  const triggerEl = options && options.triggerEl ? options.triggerEl : null;
  return runGuardedLazyAction("item-reader", triggerEl, async token => {
    const mod = await loadReaderModule();
    if (token !== lazyDialogToken) return;
    return mod.openItemReader(item, options);
  });
}

/* Ripple feedback */
if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
addEventListener("pointerdown", e => {
  if (e.button > 0 || !e.target.closest) return;
  const h = e.target.closest(".sl");
  if (!h || h.disabled) return;
  const r = h.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const d = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
  const host = document.createElement("span");
  host.className = "rp-host";
  host.setAttribute("aria-hidden", "true");
  const w = document.createElement("span");
  w.className = "rp";
  w.style.cssText = `width:${d}px;height:${d}px;left:${x - d / 2}px;top:${y - d / 2}px`;
  host.appendChild(w);
  h.appendChild(host);
  const t0 = performance.now();
  const end = () => {
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    setTimeout(() => { w.classList.add("out"); setTimeout(() => host.remove(), 320); }, Math.max(0, 225 - (performance.now() - t0)));
  };
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}, { passive: true });

addEventListener("scroll", () => $("#appBar").classList.toggle("scrolled", scrollY > 4), { passive: true });
}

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

function resetTasbihFabScrollState() {
  fabLastScrollY = Math.max(0, window.scrollY || 0);
  const fab = $("#tasbihFab");
  if (fab) fab.classList.remove("is-scroll-hidden");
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

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
addEventListener("scroll", () => {
  if (!fabScrollTicking) {
    fabScrollTicking = true;
    requestAnimationFrame(updateTasbihFabOnScroll);
  }
}, { passive: true });

document.addEventListener("focusin", e => {
  if (isTextInputElement(e.target)) {
    tasbihFabInputFocused = true;
    if (typeof syncTasbihFabVisibility === "function") syncTasbihFabVisibility();
  }
});

document.addEventListener("focusout", e => {
  if (isTextInputElement(e.target)) {
    tasbihFabInputFocused = isTextInputElement(e.relatedTarget);
    if (typeof syncTasbihFabVisibility === "function") {
      syncTasbihFabVisibility({ inputFocused: tasbihFabInputFocused });
    }
  }
});
}



/* Theme & High-Contrast Mode */
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  setSvgIcon($("#themeIcon"), t === "dark" ? "light_mode" : "dark_mode");
  $("#themeMeta").content = t === "dark" ? "#0F1511" : "#F5FBF6";
  try { localStorage.setItem("mafatih_theme", t); } catch {}
}
if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
applyTheme(localStorage.getItem("mafatih_theme") || "light");
$("#themeBtn").onclick = () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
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
  const btn = $("#contrastBtn");
  if (btn) btn.setAttribute("aria-pressed", String(isHighContrastActive()));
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
if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
applyContrast(localStorage.getItem("mafatih_contrast"), false);
if (contrastMQ && contrastMQ.addEventListener) {
  contrastMQ.addEventListener("change", () => {
    if (!localStorage.getItem("mafatih_contrast")) syncContrastBtn();
  });
}
$("#contrastBtn").onclick = () => {
  const next = isHighContrastActive() ? "normal" : "high";
  applyContrast(next, true);
  announceStatus(next === "high" ? "تم تفعيل وضع التباين العالي" : "تم إيقاف وضع التباين العالي");
};

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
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

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
document.addEventListener("click", e => {
  const insideAny = HEADER_POPOVERS.some(p => e.target.closest(p.wrap));
  if (!insideAny) closeHeaderPopovers();
});
}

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
  if (!btn) return;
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
if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
syncNotifBtn();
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
$("#notifBtn").onclick = e => {
  e.stopPropagation();
  syncNotifBtn();
  toggleHeaderPopover("notifPopover", "notifBtn");
};
}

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
  const baseTimes = typeof coreHooks.getBaseTimesOverride === "function"
    ? coreHooks.getBaseTimesOverride(now)
    : (typeof getCachedBaseTimes === "function"
      ? getCachedBaseTimes(now).baseTimes
      : (typeof getBaseTimes === "function" ? getBaseTimes(now) : null));
  const boundary = getSunsetBoundaryTime(baseTimes);
  return boundary && now >= boundary ? 1 : 0;
}

function getMaghribRollover(now = new Date()) {
  return getSunsetRollover(now);
}

function getIslamicDayContext(now = new Date()) {
  const rollover = getSunsetRollover(now);
  const isAfterSunset = rollover === 1;
  const shiftedGreg = new Date(now.getFullYear(), now.getMonth(), now.getDate() + rollover);
  const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
    ? state.hijriOffset
    : 0;
  const autoHijri = typeof computeAutoHijriDate === "function"
    ? computeAutoHijriDate(now, rollover)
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
    isAfterSunset,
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
function pruneProgressStore(store) {
  if (!store || typeof store !== "object") return {};
  const cleaned = {};
  const cutoffKey = state.hijri ? getHijriDateKey(addHijriDays(state.hijri, -PROGRESS_MAX_DAYS)) : "";
  const validKeys = Object.keys(store)
    .filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .filter(k => !cutoffKey || k >= cutoffKey)
    .sort();
  const keptKeys = validKeys.length > PROGRESS_MAX_DAYS ? validKeys.slice(-PROGRESS_MAX_DAYS) : validKeys;
  keptKeys.forEach(dateKey => {
    const dayObj = store[dateKey];
    if (!dayObj || typeof dayObj !== "object") return;
    const nextDay = {};
    Object.keys(dayObj).forEach(itemId => {
      const rec = dayObj[itemId];
      if (rec === true) {
        nextDay[itemId] = { done: true, steps: [] };
        return;
      }
      if (!rec || typeof rec !== "object") return;
      const steps = Array.isArray(rec.steps)
        ? Array.from(new Set(rec.steps.filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
        : [];
      const done = Boolean(rec.done);
      if (done || steps.length > 0) {
        nextDay[itemId] = { done, steps };
      }
    });
    if (Object.keys(nextDay).length > 0) {
      cleaned[dateKey] = nextDay;
    }
  });
  return cleaned;
}

function saveProgressStore() {
  state.progress = pruneProgressStore(state.progress);
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(state.progress));
  } catch {}
}

function loadProgressStore() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const legacyRaw = localStorage.getItem(LEGACY_COMPLETIONS_KEY);
    if (legacyRaw) {
      try {
        const legacy = JSON.parse(legacyRaw);
        if (legacy && typeof legacy === "object") {
          Object.keys(legacy).forEach(dateKey => {
            const dayMap = legacy[dateKey];
            if (!dayMap || typeof dayMap !== "object") return;
            if (!parsed[dateKey] || typeof parsed[dateKey] !== "object") parsed[dateKey] = {};
            Object.keys(dayMap).forEach(itemId => {
              if (dayMap[itemId] && !parsed[dateKey][itemId]) {
                parsed[dateKey][itemId] = { done: true, steps: [] };
              }
            });
          });
        }
        localStorage.removeItem(LEGACY_COMPLETIONS_KEY);
      } catch {}
    }
    state.progress = pruneProgressStore(parsed);
    saveProgressStore();
  } catch {
    state.progress = {};
  }
}

function getItemProgress(dateKey, itemId) {
  const rec = state.progress[dateKey]?.[itemId];
  if (!rec) return { done: false, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

function setStepChecked(dateKey, itemId, stepIndex, checked, totalSteps) {
  if (!dateKey || !itemId) return { done: false, steps: [], justCompleted: false };
  const prev = getItemProgress(dateKey, itemId);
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
    if (state.progress[dateKey]) {
      delete state.progress[dateKey][itemId];
      if (Object.keys(state.progress[dateKey]).length === 0) delete state.progress[dateKey];
    }
  } else {
    if (!state.progress[dateKey]) state.progress[dateKey] = {};
    state.progress[dateKey][itemId] = { done, steps };
  }
  saveProgressStore();
  return { done, steps, justCompleted };
}

function toggleItemCompleteAll(dateKey, itemId, totalSteps) {
  if (!dateKey || !itemId) return { done: false, steps: [] };
  const prev = getItemProgress(dateKey, itemId);
  if (prev.done) {
    if (state.progress[dateKey]) {
      delete state.progress[dateKey][itemId];
      if (Object.keys(state.progress[dateKey]).length === 0) delete state.progress[dateKey];
    }
    saveProgressStore();
    return { done: false, steps: [] };
  }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  if (!state.progress[dateKey]) state.progress[dateKey] = {};
  state.progress[dateKey][itemId] = { done: true, steps };
  saveProgressStore();
  return { done: true, steps };
}

function getDateCompletedCount(dateKey) {
  const dayObj = state.progress[dateKey];
  if (!dayObj) return 0;
  let count = 0;
  Object.keys(dayObj).forEach(k => {
    if (dayObj[k] && dayObj[k].done) count++;
  });
  return count;
}

function renderProgressBadgeHtml(dateKey, itemId, totalSteps, progOverride = null) {
  const prog = progOverride || getItemProgress(dateKey, itemId);
  if (prog.done) {
    return `<span class="prog-badge done">${ic("check_circle-fill", "s16")}مكتمل</span>`;
  }
  if (prog.steps.length > 0) {
    return `<span class="prog-badge partial">${prog.steps.length}/${totalSteps}</span>`;
  }
  return "";
}

function getCompletionAriaLabel(name, done) {
  return done ? `إلغاء إكمال «${name}»` : `تحديد «${name}» كمكتمل`;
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

function shiftHijriDailyLogKeys(log, delta) {
  if (!delta || !log || typeof log !== "object") return log || {};
  const out = {};
  Object.keys(log).forEach(key => {
    const dayObj = log[key];
    if (!dayObj || typeof dayObj !== "object") return;
    const targetKey = (typeof isValidHijriDateKey === "function" ? isValidHijriDateKey(key) : /^\d{4}-\d{2}-\d{2}$/.test(key))
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    if (!out[targetKey]) out[targetKey] = {};
    Object.keys(dayObj).forEach(stId => {
      const merged = mergeStationRecord(out[targetKey][stId], dayObj[stId]);
      if (merged) out[targetKey][stId] = merged;
    });
  });
  return out;
}

function shiftHijriProgressKeys(store, delta) {
  if (!delta || !store || typeof store !== "object") return store || {};
  const out = {};
  Object.keys(store).forEach(key => {
    const dayObj = store[key];
    if (!dayObj || typeof dayObj !== "object") return;
    const targetKey = (typeof isValidHijriDateKey === "function" ? isValidHijriDateKey(key) : /^\d{4}-\d{2}-\d{2}$/.test(key))
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    if (!out[targetKey]) out[targetKey] = {};
    Object.keys(dayObj).forEach(itemId => {
      const merged = mergeStationRecord(out[targetKey][itemId], dayObj[itemId]);
      if (merged) out[targetKey][itemId] = merged;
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

function getDailyStationProgress(dateKey, stationId) {
  const rec = state.dailyLog[dateKey]?.[stationId]
    || (state.worshipHistory && state.worshipHistory[dateKey]?.stations?.[stationId]);
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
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

function parseLocalDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addLocalDateDays(dateOrKey, delta) {
  const base = typeof dateOrKey === "string" ? parseLocalDateKey(dateOrKey) : dateOrKey;
  if (!base) return "";
  return getLocalDateKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta));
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
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  // Merge any existing dailyLog entries so there is zero data drift
  if (state.dailyLog && typeof state.dailyLog === "object") {
    Object.keys(state.dailyLog).forEach(dateKey => {
      if (!validKeyFn(dateKey)) return;
      const dayLog = state.dailyLog[dateKey];
      if (!dayLog || typeof dayLog !== "object") return;
      if (!merged[dateKey]) merged[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
      Object.keys(dayLog).forEach(stId => {
        const nextRec = mergeStationRecord(merged[dateKey].stations[stId], dayLog[stId]);
        if (nextRec) merged[dateKey].stations[stId] = nextRec;
      });
    });
  }
  state.worshipHistory = pruneWorshipHistory(merged, now);
  // Also hydrate today's dailyLog from worshipHistory if missing
  const todayKey = getIslamicDayKey(now);
  if (todayKey && state.worshipHistory[todayKey]?.stations && state.dailyLog) {
    if (!state.dailyLog[todayKey]) state.dailyLog[todayKey] = {};
    Object.keys(state.worshipHistory[todayKey].stations).forEach(stId => {
      if (!state.dailyLog[todayKey][stId]) {
        const rec = state.worshipHistory[todayKey].stations[stId];
        state.dailyLog[todayKey][stId] = { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
      }
    });
  }
  saveWorshipHistory(now);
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
  try {
    localStorage.removeItem(getWorshipHistoryKey());
    localStorage.removeItem(DAILY_LOG_KEY);
  } catch {}
}

function setDailyStationStepChecked(dateKey, stationId, stepIndex, checked, totalSteps) {
  if (!dateKey || !stationId) return { done: false, steps: [], justCompleted: false };
  const prev = getDailyStationProgress(dateKey, stationId);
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
    if (state.dailyLog[dateKey]) {
      delete state.dailyLog[dateKey][stationId];
      if (Object.keys(state.dailyLog[dateKey]).length === 0) delete state.dailyLog[dateKey];
    }
    syncStationToWorshipHistory(dateKey, stationId, null);
  } else {
    if (!state.dailyLog[dateKey]) state.dailyLog[dateKey] = {};
    state.dailyLog[dateKey][stationId] = { done, steps };
    syncStationToWorshipHistory(dateKey, stationId, { done, steps });
  }
  saveDailyLog();
  const hijriKey = dateKey || getHijriDateKey(state.hijri);
  if (hijriKey) {
    setStepChecked(hijriKey, stationId, stepIndex, checked, totalSteps);
  }
  return { done, steps, justCompleted };
}

function toggleDailyStationCompleteAll(dateKey, stationId, totalSteps) {
  if (!dateKey || !stationId) return { done: false, steps: [] };
  const prev = getDailyStationProgress(dateKey, stationId);
  const hijriKey = dateKey || getHijriDateKey(state.hijri);
  if (prev.done) {
    if (state.dailyLog[dateKey]) {
      delete state.dailyLog[dateKey][stationId];
      if (Object.keys(state.dailyLog[dateKey]).length === 0) delete state.dailyLog[dateKey];
    }
    syncStationToWorshipHistory(dateKey, stationId, null);
    saveDailyLog();
    if (hijriKey && getItemProgress(hijriKey, stationId).done) {
      toggleItemCompleteAll(hijriKey, stationId, totalSteps);
    }
    return { done: false, steps: [] };
  }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  if (!state.dailyLog[dateKey]) state.dailyLog[dateKey] = {};
  state.dailyLog[dateKey][stationId] = { done: true, steps };
  syncStationToWorshipHistory(dateKey, stationId, { done: true, steps });
  saveDailyLog();
  if (hijriKey && !getItemProgress(hijriKey, stationId).done) {
    toggleItemCompleteAll(hijriKey, stationId, totalSteps);
  }
  return { done: true, steps };
}

/* Hijri Offset Control & Relative Date Calculation */
const HIJRI_OFFSET_OPTIONS = [
  { value: -2, label: "تأخير يومين", tag: "-2" },
  { value: -1, label: "تأخير يوم", tag: "-1" },
  { value: 0, label: "تلقائي", tag: "0" },
  { value: 1, label: "تقديم يوم", tag: "+1" },
  { value: 2, label: "تقديم يومين", tag: "+2" }
];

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

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
$("#hijriOffsetBtn").onclick = e => {
  e.stopPropagation();
  openHijriAdjustModal($("#hijriOffsetBtn"));
};

$("#hijriBarResetBtn").onclick = e => {
  e.stopPropagation();
  setHijriOffset(0);
};
}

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
  // Re-key Hijri-keyed completion stores by delta so historical streaks and today's completions remain aligned
  if (delta !== 0) {
    if (typeof shiftHijriDailyLogKeys === "function" && state.dailyLog) {
      state.dailyLog = shiftHijriDailyLogKeys(state.dailyLog, delta);
      if (typeof saveDailyLog === "function") saveDailyLog();
    }
    if (typeof shiftHijriWorshipHistoryKeys === "function" && state.worshipHistory) {
      state.worshipHistory = shiftHijriWorshipHistoryKeys(state.worshipHistory, delta);
      if (typeof saveWorshipHistory === "function") saveWorshipHistory();
    }
    if (typeof shiftHijriProgressKeys === "function" && state.progress) {
      state.progress = shiftHijriProgressKeys(state.progress, delta);
      if (typeof saveProgressStore === "function") saveProgressStore();
    }
  } else if (typeof loadProgressStore === "function") {
    loadProgressStore();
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
  if (state.activeTab === "other") {
    if (typeof renderOtherDeeds === "function") lazyHooks.renderOtherDeeds?.();
    state.renderedTabs.other = true;
    state.dirtyTabs.other = false;
  } else {
    state.dirtyTabs.other = true;
  }
  if (state.activeTab === "tracker") {
    lazyHooks.renderTrackerTab?.();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }
  if (state.activeTab === "library") {
    lazyHooks.renderLibraryTab?.();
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

  if (activeTab === "other") {
    lazyHooks.renderOtherDeeds?.();
    state.renderedTabs.other = true;
    state.dirtyTabs.other = false;
  } else {
    state.dirtyTabs.other = true;
  }

  if (activeTab === "tracker") {
    lazyHooks.renderTrackerTab?.();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }

  if (activeTab === "library") {
    lazyHooks.renderLibraryTab?.();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  } else {
    state.dirtyTabs.library = true;
  }

  return true;
}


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
function buildPrayerSteps2Rak(qiraah1, qiraah2, hasQunut = true) {
  return WorshipSchedule.buildPrayerSteps2Rak(qiraah1, qiraah2, hasQunut);
}
function buildPrayerSteps4Rak(loudFirstTwo) {
  return WorshipSchedule.buildPrayerSteps4Rak(loudFirstTwo);
}



function buildAdhanParameters(coords, settings) {
  const s = normalizeCalcSettings(settings);
  let params;
  if (s.method === "Jafari") {
    params = adhan.CalculationMethod.Tehran();
    params.fajrAngle = 16;
    params.maghribAngle = 4.5;
    params.ishaAngle = 14;
  } else if (s.method === "Other") {
    params = adhan.CalculationMethod.Other();
    params.fajrAngle = s.customAngles.fajr;
    params.maghribAngle = s.customAngles.maghrib;
    params.ishaAngle = s.customAngles.isha;
  } else if (typeof adhan.CalculationMethod[s.method] === "function") {
    params = adhan.CalculationMethod[s.method]();
  } else {
    params = adhan.CalculationMethod.Tehran();
    params.fajrAngle = 16;
    params.maghribAngle = 4.5;
    params.ishaAngle = 14;
  }

  if (s.highLatitudeRule === "recommended") {
    params.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  } else if (adhan.HighLatitudeRule[s.highLatitudeRule]) {
    params.highLatitudeRule = adhan.HighLatitudeRule[s.highLatitudeRule];
  } else {
    params.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  }

  params.madhab = s.madhab === "Hanafi" ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  params.rounding = adhan.Rounding.None;
  params.adjustments = {
    fajr: s.adjustments.fajr,
    sunrise: s.adjustments.sunrise,
    dhuhr: s.adjustments.dhuhr,
    asr: s.adjustments.asr,
    maghrib: s.adjustments.maghrib,
    isha: s.adjustments.isha
  };
  return params;
}

function getBaseTimes(now, settingsOverride) {
  const coords = new adhan.Coordinates(state.coords.lat, state.coords.lng);
  const activeSettings = settingsOverride || (typeof state !== "undefined" && state.calcSettings) || DEFAULT_CALC_SETTINGS;
  const params = buildAdhanParameters(coords, activeSettings);
  const pt = new adhan.PrayerTimes(coords, now, params);
  const sunnah = new adhan.SunnahTimes(pt);
  return { pt, sunnah };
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
    const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0);
    worshipCache.nextBaseTimes = getBaseTimes(nextDay);
  }
  if (isPreFajr && !worshipCache.prevBaseTimes) {
    const prevDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0);
    worshipCache.prevBaseTimes = getBaseTimes(prevDay);
  }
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
    isAfterSunset,
    isPreFajr
  };
}

function getPrayerPeriodBucket(now, baseTimes) {
  const { pt, sunnah } = baseTimes;
  const asrStart = state.showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = state.showIshaOpt ? pt.isha : pt.maghrib;
  if (now < pt.fajr) return 0;
  if (now < pt.sunrise) return 1;
  if (now < pt.dhuhr) return 2;
  if (now < asrStart) return 3;
  if (now < pt.sunset) return 4;
  if (now < pt.maghrib) return 5;
  if (now < ishaStart) return 6;
  if (now < sunnah.middleOfTheNight) return 7;
  return 8;
}

function getWorshipCacheKey(now = new Date()) {
  const { baseKey, baseTimes } = getCachedBaseTimes(now);
  const periodBucket = getPrayerPeriodBucket(now, baseTimes);
  return `${baseKey}|${periodBucket}|${state.showShuruq ? 1 : 0}|${state.showAsrFadila ? 1 : 0}|${state.showIshaOpt ? 1 : 0}|${state.data.length}`;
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

function hasArabicText(it) {
  return Boolean(it && typeof it.arabic_text === "string" && it.arabic_text.trim().length > 0);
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

function resolveAnchorTime(anchor, ctx, isEnd = false, lateNightMode = false) {
  const { pt, sunnah, asrStart, ishaStart, endOfNight, nextFajr, now, isAfterSunset } = ctx;
  const isPreFajr = !isAfterSunset && now < pt.fajr;
  switch (anchor) {
    case "fajr": return pt.fajr;
    case "sunrise": return pt.sunrise;
    case "dhuhr": return pt.dhuhr;
    case "asr": return asrStart;
    case "sunset": return pt.sunset;
    case "maghrib": return pt.maghrib;
    case "isha": return ishaStart;
    case "midnight":
      if (lateNightMode && isPreFajr) return addMins(pt.fajr, -180);
      return endOfNight;
    case "last_third":
      if (isPreFajr) return addMins(pt.fajr, -60);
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

  const dhuhrEnd = ctx.dhuhrEnd || (asrStart > pt.dhuhr ? asrStart : pt.sunset);
  const maghribEnd = ctx.maghribEnd || (ishaStart > pt.maghrib ? ishaStart : endOfNight);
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
  const isPreFajr = !ctx.isAfterSunset && now < pt.fajr;
  if (isMatchedAsEve || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr")) {
    const applyOffsets = Boolean(ew.is_eve || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"));
    const startOff = applyOffsets && Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = applyOffsets && Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    if (isPreFajr) {
      const prevSunset = ctx.prevSunset || (
        typeof getBaseTimes === "function"
          ? getBaseTimes(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0)).pt.sunset
          : addMins(pt.sunset, -1440)
      );
      return { start: addMins(prevSunset, startOff), end: addMins(pt.fajr, endOff) };
    }
    const eveSunset = ctx.eveSunset || pt.sunset;
    return { start: addMins(eveSunset, startOff), end: addMins(nextFajr, endOff) };
  }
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
    const candidates = [];
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      const wLateNight = (w.start_anchor === "midnight" || w.start_anchor === "last_third" || w.start_anchor === "maghrib") && w.end_anchor === "next_fajr";
      const wStartOff = Number.isInteger(w.start_offset_mins) ? w.start_offset_mins : 0;
      const wEndOff = Number.isInteger(w.end_offset_mins) ? w.end_offset_mins : 0;
      let s = addMins(resolveAnchorTime(w.start_anchor, ctx, false, wLateNight), wStartOff);
      let e = addMins(resolveAnchorTime(w.end_anchor, ctx, true, wLateNight), wEndOff);
      if (w.start_anchor === "maghrib" && w.end_anchor === "next_fajr" && !ctx.isAfterSunset && now < pt.fajr) {
        s = addMins(pt.maghrib, -1440 + wStartOff);
        e = addMins(pt.fajr, wEndOff);
      }
      candidates.push({ start: s, end: e >= s ? e : addMins(s, 30) });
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
  const lateNightMode = (ew.start_anchor === "midnight" || ew.start_anchor === "last_third") && ew.end_anchor === "next_fajr";
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
  const start = addMins(resolveAnchorTime(ew.start_anchor, ctx, false, lateNightMode), startOff);
  const end = addMins(resolveAnchorTime(ew.end_anchor, ctx, true, lateNightMode), endOff);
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

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false) {
  return WorshipSchedule.resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve);
}

function buildWorshipStations(now = new Date()) {
  const cacheKey = getWorshipCacheKey(now);
  if (worshipCache.key === cacheKey && worshipCache.stations) {
    return worshipCache.stations;
  }
  const { baseTimes, nextBaseTimes, prevBaseTimes, isAfterSunset, isPreFajr } = getCachedBaseTimes(now);
  const eveningPt = baseTimes.pt;
  const eveningSunnah = baseTimes.sunnah;
  const dayTimes = isAfterSunset && nextBaseTimes
    ? nextBaseTimes
    : baseTimes;
  const dayPt = dayTimes.pt;
  const nextFajr = isAfterSunset
    ? dayPt.fajr
    : (nextBaseTimes ? nextBaseTimes.pt.fajr : getBaseTimes(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0)).pt.fajr);
  const prevSunset = isPreFajr
    ? (prevBaseTimes ? prevBaseTimes.pt.sunset : getBaseTimes(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0)).pt.sunset)
    : null;
  const asrStart = state.showAsrFadila ? dayPt.asr : dayPt.dhuhr;
  const ishaStart = state.showIshaOpt ? eveningPt.isha : eveningPt.maghrib;
  const endOfNight = eveningSunnah.middleOfTheNight;

  const base = WorshipSchedule.buildCoreWorshipStations({
    dayPt,
    eveningPt,
    eveningSunnah,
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
  const isNocturnal = isAfterSunset || isPreFajr;
  const dayDow = now.getDay();
  const eveDow = isAfterSunset ? (dayDow + 1) % 7 : dayDow;
  const daySpanMs = Math.max(3600000, schedulePt.sunset - schedulePt.sunrise);
  const hourStepMs = daySpanMs / 12;
  const timingCtx = {
    pt: schedulePt,
    sunnah: eveningSunnah,
    asrStart,
    ishaStart,
    dhuhrEnd: state.showAsrFadila ? schedulePt.asr : schedulePt.sunset,
    maghribEnd: state.showIshaOpt ? schedulePt.isha : endOfNight,
    endOfNight,
    nextFajr,
    eveSunset: eveningPt.sunset,
    prevSunset,
    now,
    hourStepMs,
    isAfterSunset
  };

  const coreIdSet = new Set(base.map(s => s.id));
  const groupedMafatih = new Map();
  const mafatihTimed = [];
  const mafatihUntimed = [];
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
        if (isNocturnal) {
          if ((ew.is_eve || ew.include_eve) && ew.weekdays.includes(eveDow)) {
            include = true;
            matchedAsEve = true;
            isWeeklyMatch = true;
          }
        } else if (!ew.is_eve && ew.weekdays.includes(dayDow)) {
          include = true;
          isWeeklyMatch = true;
        }
      }
    } else if (it.temporal === "يومي / أوقات اليوم") {
      include = true;
    } else if (it.temporal === "أسبوعي / أيام الأسبوع") {
      const titleMainNorm = `${normArSafe(it.title)} ${normArSafe(it.main)}`;
      const dayName = normArSafe(DOW_NAMES[dayDow]);
      const eveName = normArSafe(DOW_NAMES[eveDow]);
      const isEveOnlyTitle = titleMainNorm.includes(`ليله ${dayName}`) && !titleMainNorm.includes(`يوم ${dayName}`);
      if (isNocturnal) {
        if (
          titleMainNorm.includes(`ليله ${eveName}`) ||
          (titleMainNorm.includes("ليله") && titleMainNorm.includes(eveName))
        ) {
          include = true;
          matchedAsEve = true;
          isWeeklyMatch = true;
        }
      } else if (titleMainNorm.includes(dayName) && !isEveOnlyTitle) {
        include = true;
        isWeeklyMatch = true;
      }
    }
    if (!include) continue;

    const classified = classifyWorshipItem(it);
    if (it.schedule_mode === "excluded" || classified.mode === "excluded") continue;

    const explicitMode = (it.schedule_mode === "timed" || it.schedule_mode === "anytime")
      ? it.schedule_mode
      : null;
    const effectiveMode = explicitMode || classified.mode;
    const effectiveAnchor = explicitMode
      ? (it.schedule_anchor || classified.anchor || null)
      : classified.anchor;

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
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      continue;
    }

    const resolvedWindow = (ew && explicitMode === "timed")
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
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      continue;
    }

    let parentStationId = resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, state.showShuruq, matchedAsEve);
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
      scheduleMode: "timed",
      scheduleAnchor: effectiveAnchor,
      heroEligible: !classified.isTalisman && !classified.isAntiSihr && it.hero_eligible !== false && classified.heroEligible !== false,
      untimed: false,
      time: resolvedWindow.start,
      endTime: resolvedWindow.end,
      rawItem: it
    };
    mafatihTimed.push(timedEntry);
    if (parentStationId === "anytime_daily") {
      mafatihUntimed.push(timedEntry);
    } else {
      if (!groupedMafatih.has(parentStationId)) groupedMafatih.set(parentStationId, []);
      groupedMafatih.get(parentStationId).push(timedEntry);
    }
  }

  for (const deeds of groupedMafatih.values()) {
    deeds.sort((a, b) => b.time - a.time);
  }

  const stations = [...base, ...mafatihTimed, ...mafatihUntimed];
  worshipCache.key = cacheKey;
  worshipCache.stations = stations;
  worshipCache.coreStations = base;
  worshipCache.alertSpecials = WorshipSchedule.buildAlertSpecialStations(dayPt, eveningSunnah);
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



function mountHeroClock(heroWrap) {
  if (!heroWrap) return;
  heroWrap.innerHTML = `
    <div class="hero-clock">
      <div class="hero-meta-row">
        <button type="button" class="loc-pill sl" id="locationPillBtn" aria-haspopup="dialog" aria-controls="modalRoot">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-location_on"/></svg>
          <span class="loc-pill-text" id="locationPillText"></span>
          <svg class="ms s16 loc-pill-chev" aria-hidden="true"><use href="#ic-keyboard_arrow_down"/></svg>
        </button>
        <button type="button" class="hero-method-pill sl" id="heroMethodBtn" aria-haspopup="dialog" aria-controls="modalRoot" aria-label="طريقة حساب أوقات الصلاة">
          <svg class="ms s14" aria-hidden="true"><use href="#ic-tune"/></svg>
          <span class="hero-method-text" id="heroMethodText"></span>
        </button>
        <button type="button" class="hero-qibla-pill sl" id="heroQiblaBtn" aria-haspopup="dialog" aria-controls="modalRoot" aria-label="القبلة — فتح بوصلة اتجاه القبلة">
          <span class="hero-qibla-arrow" aria-hidden="true">
            <svg class="qibla-arrow-svg" id="qiblaInlineArrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5L18.5 19.5L12 15.8L5.5 19.5Z"/></svg>
          </span>
          <span class="hero-qibla-label">القبلة</span>
          <span class="hero-qibla-deg" id="qiblaInlineDeg">213.9°</span>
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
  const heroMethodBtn = $("#heroMethodBtn", heroWrap);
  const heroQiblaBtn = $("#heroQiblaBtn", heroWrap);
  const bigCard = $("#bigClockCard", heroWrap);
  const miniBtn = $("#miniClockBtn", heroWrap);

  const openHeroEntry = (entry, triggerEl) => {
    if (!entry || !entry.item) return;
    if (entry.item.rawItem) {
      openItemModal(entry.item.rawItem, { dateObj: state.hijri, triggerEl });
    } else {
      openStationModal(entry.item, { dateObj: state.hijri, triggerEl });
    }
  };

  locPill.onclick = () => openLocationCalcHub(locPill, "location");
  heroMethodBtn.onclick = () => openLocationCalcHub(heroMethodBtn, "calc");
  heroQiblaBtn.onclick = () => openQiblaDialog({ triggerEl: heroQiblaBtn });
  bigCard.onclick = () => openHeroEntry(worshipRenderState.big, bigCard);
  miniBtn.onclick = () => openHeroEntry(worshipRenderState.small, miniBtn);

  worshipRenderState.heroRefs = {
    locPill,
    locPillText: $("#locationPillText", heroWrap),
    heroMethodBtn,
    heroMethodText: $("#heroMethodText", heroWrap),
    heroQiblaBtn,
    qiblaArrow: $("#qiblaInlineArrow", heroWrap),
    qiblaDeg: $("#qiblaInlineDeg", heroWrap),
    bigCard,
    miniBtn,
    bigIcon: $("#bigClockIcon", heroWrap),
    bigLabel: $("#bigClockLabel", heroWrap),
    bigName: $("#bigClockName", heroWrap),
    bigCd: $("#bigClockCd", heroWrap),
    smallIcon: $("#miniClockIcon", heroWrap),
    smallText: $("#miniClockText", heroWrap),
    smallCd: $("#miniClockCd", heroWrap)
  };
  worshipRenderState.bigKey = null;
  worshipRenderState.smallKey = null;
  syncLocationUI();
  if (typeof syncCalcMethodSummary === "function") syncCalcMethodSummary();
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }

  let nextDeed = null, firstDeed = null;
  let nextPrayer = null, firstPrayer = null;
  const nowMs = now.getTime();
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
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

function renderDailySummary(stations, now = new Date()) {
  const bar = $("#dailySummaryBar");
  if (!bar) return;
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const total = stations.length;
  let completed = 0;
  let prayersDone = 0;
  let prayersTotal = 0;
  stations.forEach(st => {
    const isDone = getDailyStationProgress(dateKey, st.id).done;
    if (isDone) completed++;
    if (st.category === "prayer") {
      prayersTotal++;
      if (isDone) prayersDone++;
    }
  });
  const pct = total ? Math.round((completed / total) * 100) : 0;
  bar.innerHTML = `
    <span class="ds-title">${ic("task_alt", "s16")}<span>${prayersDone}/${prayersTotal} فرائض</span></span>
    <div class="ds-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${completed}" aria-label="نسبة إنجاز أعمال اليوم">
      <div class="ds-fill" style="width:${pct}%"></div>
    </div>
    <span class="ds-count">${completed}/${total} (${pct}%)</span>
  `;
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
  const prog = getDailyStationProgress(dateKey, st.id);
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
    chkBtn.innerHTML = ic(chkIconName, "s20");
    chkBtn.onclick = e => {
      if (e) e.stopPropagation();
      const meta = wrap._meta;
      if (!meta || !meta.st) return;
      const res = toggleDailyStationCompleteAll(meta.dateKey, meta.st.id, meta.totalSteps);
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

function syncAnytimeShelf(existingShelf, anytimeDeeds) {
  let shelf = existingShelf;
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال يومية وأسبوعية في أي وقت");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl";
    toggleBtn.id = "anytimeShelfToggle";
    toggleBtn.setAttribute("aria-controls", "anytimeShelfPanel");
    toggleBtn.innerHTML = `
      <span class="anytime-shelf-toggle-main">
        ${ic("auto_awesome", "s20")}
        <span style="min-width:0">
          <div class="anytime-shelf-title">أعمال يومية وأسبوعية (في أي وقت)</div>
          <div class="anytime-shelf-sub">أدعية عامة وزيارات اليوم بدون أوقات محددة</div>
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
      worshipRenderState.anytimeShelfOpen = !worshipRenderState.anytimeShelfOpen;
      toggleBtn.setAttribute("aria-expanded", String(worshipRenderState.anytimeShelfOpen));
      panel.hidden = !worshipRenderState.anytimeShelfOpen;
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
  const isOpen = Boolean(worshipRenderState.anytimeShelfOpen);
  if (refs.toggleBtn.getAttribute("aria-expanded") !== String(isOpen)) {
    refs.toggleBtn.setAttribute("aria-expanded", String(isOpen));
  }
  if (refs.panel.hidden !== !isOpen) {
    refs.panel.hidden = !isOpen;
  }
  const badgeText = `${anytimeDeeds.length} عملاً`;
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
      pillEl.textContent = deed.isWeekly ? "أسبوعي" : "يومي";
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

function renderWorshipSections(now, stations) {
  const coreStations = worshipCache.coreStations || stations.filter(s => s.isCore);
  const groupedMafatih = worshipCache.groupedMafatih || new Map();
  const anytimeDeeds = worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));

  const { activeNow, upcoming, endedFixed } = partitionStations(now, coreStations);
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const container = $("#worshipSections");
  if (!container) return;
  const groupSig = list => list.map(st => `${st.id}@${st.time ? fmtTime(st.time) : "anytime"}|${st.name}|${(groupedMafatih.get(st.id) || []).length}`).join(",");
  const anytimeSig = anytimeDeeds.map(d => d.id).join(",");
  const nextSignature = `${dateKey}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${anytimeSig}`;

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

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g.items.length) continue;

    let head = existingHeads.get(g.mode);
    if (!head) {
      head = document.createElement("div");
      head.className = "sec-title";
      head.dataset.sectionHead = g.mode;
      head.innerHTML = `${ic(g.icon, "s18")}${g.title}`;
    }

    let grid = existingGrids.get(g.mode);
    if (!grid) {
      grid = document.createElement("div");
      grid.className = "two-col-grid";
      grid.dataset.sectionMode = g.mode;
    }

    desiredTopLevel.push(head, grid);
    activeGroupEntries.push({ g, grid });
  }

  if (anytimeDeeds.length > 0) {
    const shelf = syncAnytimeShelf(existingShelf, anytimeDeeds);
    desiredTopLevel.push(shelf);
  }

  // Ensure headings, grids, and shelf are connected in canonical order before moving cards
  reconcileChildOrder(container, desiredTopLevel);

  for (let i = 0; i < activeGroupEntries.length; i++) {
    const { g, grid } = activeGroupEntries[i];
    const desiredWraps = g.items.map(st => {
      const existing = existingWraps.get(st.id) || null;
      if (existing) existingWraps.delete(st.id);
      const attachedDeeds = groupedMafatih.get(st.id) || [];
      return syncWorshipCardWrap(existing, st, g.mode, dateKey, attachedDeeds);
    });
    reconcileChildOrder(grid, desiredWraps);
  }

  // Remove any stale wraps no longer present in core stations (e.g. toggled-off shuruq)
  existingWraps.forEach(el => el.remove());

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
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  if (coreStations.length) {
    renderDailySummary(coreStations);
  }
  const stationMap = new Map(state.stations.map(s => [s.id, s]));
  $$("#worshipSections .w-card-wrap[data-item-id]").forEach(wrap => {
    const itemId = wrap.dataset.itemId;
    const st = stationMap.get(itemId);
    const card = $(".w-card", wrap);
    const chkBtn = $(".card-check-btn", wrap);
    const totalSteps = st ? getStationTotalSteps(st) : parseInt(card?.dataset.totalSteps || "0", 10);
    if (card) card.dataset.totalSteps = String(totalSteps);
    const prog = getDailyStationProgress(dateKey, itemId);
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
  "fajr", "nafila_fajr", "bayn", "nafila_dhuhr", "nafila_asr",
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
    const { baseTimes, nextBaseTimes, isAfterSunset } = getCachedBaseTimes(now);
    const dayPt = isAfterSunset && nextBaseTimes ? nextBaseTimes.pt : baseTimes.pt;
    const eveningSunnah = baseTimes.sunnah;
    return WorshipSchedule.buildAlertSpecialStations(dayPt, eveningSunnah);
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
    const AudioCtx = (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext))
      || (typeof globalThis !== "undefined" && (globalThis.AudioContext || globalThis.webkitAudioContext));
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
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") {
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
    if (typeof coreHooks.onStationAlertTick === "function") coreHooks.onStationAlertTick();
    else if (typeof tickWorshipClock === "function") tickWorshipClock();
  }, delay);
  return { id: nextStation.id, time: targetMs, delay };
}

function resetAlertSchedulerForTests() {
  if (nextStationAlertTimer !== null) {
    clearTimeout(nextStationAlertTimer);
    nextStationAlertTimer = null;
  }
  nextStationAlertTargetMs = null;
  lastSwScheduleSig = null;
  alertAudioCtx = null;
  activeAdhanAudio = null;
  activeAdhanBlobUrl = null;
}

function checkStationNotifications(now, stations) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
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
          icon: "./icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: "./index.html", stationId: st.id, baseStationId: st.baseStationId || st.id, stationName: st.name, isPreAlert: true }
        });
      } else {
        firedMainStation = st;
        showPrayerNotification(`مفاتيح الجنان — ${st.name}`, {
          body: `حان الآن وقت ${st.name} (${fmtTime(st.time)})`,
          icon: "./icons/icon-192.png",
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
    lazyHooks.renderTrackerChecklist?.(now);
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

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
  const el = $(selector);
  if (!el) return;
  el.checked = state[stateKey];
  el.onchange = e => {
    state[stateKey] = e.target.checked;
    try { localStorage.setItem(storageKey, state[stateKey] ? "1" : "0"); } catch {}
    renderWorshipTimes();
  };
});
}


/* Search Indexing & Calendar Caching */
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
// dayMatchCache imported from ./state.js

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

function precomputeSearchFields(items) {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    it._sTitle = normArSearch(it.title);
    it._sCal = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""}`);
    it._sOther = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)}`);
  }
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

function matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay) {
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
    case "weekday": {
      if (!Array.isArray(rule.days_of_week)) return false;
      const tonightDow = (dow + 1) % 7;
      if (rule.is_eve === true) return rule.days_of_week.includes(tonightDow);
      if (rule.include_eve === true) {
        return rule.days_of_week.includes(dow) || rule.days_of_week.includes(tonightDow);
      }
      return rule.days_of_week.includes(dow);
    }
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

function matchesExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") {
    if (!Array.isArray(ew.weekdays)) return false;
    const tonightDow = (dow + 1) % 7;
    if (ew.is_eve === true) return ew.weekdays.includes(tonightDow);
    if (ew.include_eve === true) {
      return ew.weekdays.includes(dow) || ew.weekdays.includes(tonightDow);
    }
    return ew.weekdays.includes(dow);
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

function matchDayItems(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        if (matchesCalendarRule(schedRules[j], m, d, mLen, dow, gMonth, gDay)) {
          out.push(it);
          break;
        }
      }
      continue;
    }
    if (it.execution_window) {
      if (matchesExecutionWindow(it.execution_window, m, d, mLen, dow, gMonth, gDay)) {
        out.push(it);
      }
      continue;
    }
    const rules = it.calendar_rules;
    if (!Array.isArray(rules) || rules.length === 0) continue;
    for (let j = 0; j < rules.length; j++) {
      if (matchesCalendarRule(rules[j], m, d, mLen, dow, gMonth, gDay)) {
        out.push(it);
        break;
      }
    }
  }
  return out;
}

function matchesDateSpecificCalendarRule(rule, m, d, mLen, dow, gMonth, gDay) {
  switch (rule.type) {
    case "hijri_date":
    case "hijri_last_day":
      return matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay);
    case "hijri_month_weekday":
      return rule.occurrence != null && matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay);
    case "solar_date":
      return rule.day != null && matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay);
    case "hijri_monthly":
      return d === 1 && Array.isArray(rule.days) && rule.days.includes(1);
    default:
      return false;
  }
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

function matchesDateSpecificExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") return false;
  if (ew.recurrence === "monthly") {
    if (d !== 1) return false;
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  if (ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function hasDateSpecificOccasion(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.temporal === "أسبوعي / أيام الأسبوع") continue;
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        if (matchesDateSpecificCalendarRule(schedRules[j], m, d, mLen, dow, gMonth, gDay)) return true;
      }
      continue;
    }
    if (it.execution_window) {
      if (matchesDateSpecificExecutionWindow(it.execution_window, m, d, mLen, dow, gMonth, gDay)) return true;
      continue;
    }
    const rules = it.calendar_rules;
    if (!Array.isArray(rules) || rules.length === 0) continue;
    for (let j = 0; j < rules.length; j++) {
      if (matchesDateSpecificCalendarRule(rules[j], m, d, mLen, dow, gMonth, gDay)) return true;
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

  const cacheKey = `${y}-${m}-${d}-${mLen}-${dow}-${gMonth}-${gDay}`;
  const cached = dayMatchCache.get(cacheKey);
  if (cached) return cached;

  const displayable = state.data.filter(isDisplayablePractice);
  const items = matchDayItems(displayable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule)
    .sort(comparePendingOrder);
  const entry = { items, occIds: new Set(items.map(x => x.id)) };
  dayMatchCache.set(cacheKey, entry);
  return entry;
}

function renderCalendar() {
  if (!state.viewHijri || !$("#calMonthTitle") || !$("#calGrid")) return;
  const { year, month } = state.viewHijri;
  $("#calMonthTitle").textContent = `${HIJRI_MONTHS[month - 1]} ${year}`;
  const grid = $("#calGrid");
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
  const displayable = state.dataLoaded ? state.data.filter(isDisplayablePractice) : [];
  for (let d = 1; d <= len; d++) {
    const gDate = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
    const gNum = `${gDate.getDate()}/${gDate.getMonth() + 1}`;
    const gLabel = CAL_GREG_FMT.format(gDate);
    const isToday = year === state.hijri.year && month === state.hijri.month && d === state.hijri.day;
    const isSel = Boolean(state.selectedDay && year === state.selectedDay.year && month === state.selectedDay.month && d === state.selectedDay.day);
    const dateKey = getHijriDateKey({ year, month, day: d });
    const completedCount = getDateCompletedCount(dateKey);
    const hasOccasion = displayable.length > 0 && hasDateSpecificOccasion(
      displayable, year, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), state.calendarSchedule
    );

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
  if (!state.selectedDay || !$("#dayOccTitle") || !$("#dayOccList")) return;
  const { year, month, day } = state.selectedDay;
  const isToday = year === state.hijri.year && month === state.hijri.month && day === state.hijri.day;
  $("#dayOccTitle").textContent = `أعمال ومناسبات ${day} ${HIJRI_MONTHS[month - 1]} ${year}`;
  const box = $("#dayOccList");
  if (!state.dataLoaded) {
    renderDataPending(box);
    return;
  }
  const { items: occs, occIds } = getDayMatches(year, month, day);
  const q = normArSearch(state.calSearch);
  box.innerHTML = "";

  if (!q) {
    if (!occs.length) {
      box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد مناسبة سنوية مقيدة لهذا اليوم.</p>`;
      return;
    }
    occs.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
    return;
  }

  const tokens = q.split(" ");
  const matches = state.data
    .filter(it => isDisplayablePractice(it) && matchesAllTokens(it._sCal, tokens))
    .sort((a, b) => comparePendingOrder(a, b) || (titleMatchRank(b._sTitle, tokens) - titleMatchRank(a._sTitle, tokens)));
  const inDay = matches.filter(it => occIds.has(it.id));
  const notInDay = matches.filter(it => !occIds.has(it.id)).slice(0, 20);

  if (!inDay.length && !notInDay.length) {
    box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد نتائج مطابقة.</p>`;
    announceStatus("لا توجد نتائج مطابقة في التقويم");
    return;
  }
  inDay.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
  notInDay.forEach(it => box.appendChild(createLibCard(it, true, false, state.selectedDay)));
  announceStatus(`تم العثور على ${inDay.length + notInDay.length} نتيجة في التقويم`);
}

const debouncedRenderDayOccasions = debounce(renderDayOccasions, 150);

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
$("#calSearchInput").oninput = e => {
  state.calSearch = e.target.value;
  if (state.calSearch) $("#clearCalSearch").hidden = false;
  else hideAndMoveFocus($("#clearCalSearch"), $("#calSearchInput"));
  debouncedRenderDayOccasions();
};
$("#clearCalSearch").onclick = () => {
  debouncedRenderDayOccasions.cancel();
  $("#calSearchInput").value = "";
  state.calSearch = "";
  hideAndMoveFocus($("#clearCalSearch"), $("#calSearchInput"), true);
  renderDayOccasions();
  announceStatus("تم مسح بحث التقويم");
};
$("#calPrev").onclick = () => {
  let { year, month } = state.viewHijri;
  month--; if (month < 1) { month = 12; year--; }
  state.viewHijri = { year, month, day: 1 };
  renderCalendar();
};
$("#calNext").onclick = () => {
  let { year, month } = state.viewHijri;
  month++; if (month > 12) { month = 1; year++; }
  state.viewHijri = { year, month, day: 1 };
  renderCalendar();
};
$("#calTodayBtn").onclick = () => {
  debouncedRenderDayOccasions.cancel();
  syncHijriRollover();
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  renderCalendar();
  renderDayOccasions();
};
}

function createLibCard(it, halfFocus = false, showShelf = false, dateObj = null) {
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
    <div class="card-prog-foot">${pendingPill}${verifyPill}${statusPill}${renderProgressBadgeHtml(dateKey, itemId, totalSteps)}</div>
  `;
  el.onclick = () => openItemModal(it, { dateObj: resolveDateObj(), triggerEl: el });

  const chkBtn = document.createElement("button");
  chkBtn.type = "button";
  chkBtn.className = "card-check-btn sl";
  chkBtn.setAttribute("aria-pressed", String(prog.done));
  chkBtn.setAttribute("aria-label", getCompletionAriaLabel(it.title, prog.done));
  chkBtn.innerHTML = ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20");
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
// itemDetailCache imported from ./state.js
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
    if (state.renderedTabs.tracker) lazyHooks.renderTrackerTab?.();
    else state.dirtyTabs.tracker = true;
    if (state.renderedTabs.other) lazyHooks.renderOtherDeeds?.();
    else state.dirtyTabs.other = true;
    if (state.renderedTabs.library) lazyHooks.renderLibraryTab?.();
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
      const res = ctx.isDailyStation
        ? setDailyStationStepChecked(ctx.dateKey, ctx.itemId, stepIndex, nextChecked, ctx.totalSteps)
        : setStepChecked(ctx.dateKey, ctx.itemId, stepIndex, nextChecked, ctx.totalSteps);
      syncModalProgressUI(res, ctx.totalSteps, container);
      syncProgressViews(ctx.dateKey);
      if (res.justCompleted) toast(`تم إتمام «${ctx.title}»`);
    };
  });

  const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
  if (completeBtn) {
    completeBtn.onclick = () => {
      const res = ctx.isDailyStation
        ? toggleDailyStationCompleteAll(ctx.dateKey, ctx.itemId, ctx.totalSteps)
        : toggleItemCompleteAll(ctx.dateKey, ctx.itemId, ctx.totalSteps);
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

  bindModalQiblaLauncher(container);
}


function bindModalQiblaLauncher(container = $("#dlgBody")) {
  const btn = (container && $(".qibla-launch-btn", container)) || $("#dlgQiblaBtn");
  if (btn) {
    btn.onclick = () => openQiblaDialog({ triggerEl: btn });
  }
}

/* ARIA Dialog Controller (shared by #modalRoot, #catModalRoot, and #tasbihModalRoot) */
const FOCUSABLE_SEL = 'button:not([disabled]):not([hidden]), a[href], area[href], input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]):not([hidden]), summary:not([hidden]), [tabindex]:not([tabindex="-1"]):not([hidden])';
let modalTriggerEl = null;
let catModalTriggerEl = null;
let tasbihTriggerEl = null;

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
  if (header) header.inert = isInert;
  if (main) main.inert = isInert;
  if (fab) fab.inert = isInert;
  if (typeof document !== "undefined" && document.body) {
    document.body.style.overflow = isInert ? "hidden" : "";
  }
  syncTasbihFabVisibility({ overlayOpen: isInert || isAnyOverlayOpen() });
}

function openTasbihModal({ presetId = null, triggerEl = null } = {}) {
  const trigger = triggerEl || (typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : $("#tasbihFab"));
  return runGuardedLazyAction("tasbih-modal", trigger, async token => {
    const mod = await loadTrackerTasbihModule();
    if (token !== lazyDialogToken) return;
    closeHeaderPopovers();
    dismissToast();
    if (presetId && mod.TASBIH_PRESETS[presetId]) {
      const shouldReset = state.tasbih.presetId !== presetId || state.tasbih.completed;
      mod.selectTasbihPreset(presetId, { forceReset: shouldReset });
    } else {
      mod.renderTasbihUI();
    }
    const root = $("#tasbihModalRoot");
    if (!root) return;
    if (root.hidden) {
      tasbihTriggerEl = trigger;
    }
    setBackgroundInert(true);
    const detailRoot = $("#modalRoot");
    if (detailRoot && !detailRoot.hidden) detailRoot.inert = true;
    root.hidden = false;
    const focusTarget = $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog");
    if (focusTarget) focusTarget.focus();
  });
}

function closeTasbihModal() {
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  const detailRoot = $("#modalRoot");
  if (detailRoot) detailRoot.inert = false;
  if (!isAnyOverlayOpen()) {
    setBackgroundInert(false);
  }
  const target = tasbihTriggerEl;
  tasbihTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
  if ($("#tasbihFab")) $("#tasbihFab").onclick = () => openTasbihModal({ triggerEl: $("#tasbihFab") });
  if ($("#tasbihDlgCloseBtn")) $("#tasbihDlgCloseBtn").onclick = closeTasbihModal;
  if ($("#tasbihModalScrim")) $("#tasbihModalScrim").onclick = closeTasbihModal;
}

function openTasbihInTracker(presetId) {
  closeModal();
  switchTab("tracker");
  return runGuardedLazyAction("tasbih-tracker", null, async token => {
    const mod = await loadTrackerTasbihModule();
    if (token !== lazyDialogToken) return;
    if (presetId && mod.TASBIH_PRESETS[presetId]) {
      const shouldReset = state.tasbih.presetId !== presetId || state.tasbih.completed;
      mod.selectTasbihPreset(presetId, { forceReset: shouldReset });
    }
    mod.renderTasbihUI();
    const card = $("#trackerTasbihCard");
    if (card && typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    const tapBtn = $("#trackerTasbihTapBtn");
    if (tapBtn) tapBtn.focus();
  });
}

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

function showModal(triggerEl) {
  closeHeaderPopovers();
  dismissToast();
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

/* On-Demand Detail Loading (Cloudflare Worker API + Static Chunk Fallback) */

function cancelModalRequest() {
  modalRequestState.token += 1;
  if (modalRequestState.abortController) {
    modalRequestState.abortController.abort();
    modalRequestState.abortController = null;
  }
  lazyHooks.stopQiblaCompass?.();
  return modalRequestState.token;
}

function resetSharedModalState(activeDialogFlag = null) {
  cancelModalRequest();
  lazyHooks.cancelPendingNominatimSearch?.();
  state.activeModal = null;
  if (activeDialogFlag !== "calcDialogOpen") {
    lazyHooks.clearActiveCalcDraftReader?.();
  }
  if (activeDialogFlag !== "locationDialogOpen" && activeDialogFlag !== "calcDialogOpen") {
    lazyHooks.clearCalcSettingsDraft?.();
  }
  state.locationDialogOpen = activeDialogFlag === "locationDialogOpen";
  state.calcDialogOpen = activeDialogFlag === "calcDialogOpen";
  state.qiblaDialogOpen = activeDialogFlag === "qiblaDialogOpen";
  state.hijriDialogOpen = activeDialogFlag === "hijriDialogOpen";
  if (typeof setModalItemActionsVisible === "function") setModalItemActionsVisible(false);
  const modalRoot = $("#modalRoot");
  if (modalRoot && modalRoot.classList) modalRoot.classList.remove("is-reader-sheet");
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

function loadDetailChunk(bucket) {
  if (detailChunkCache.has(bucket)) {
    return Promise.resolve(detailChunkCache.get(bucket));
  }
  if (detailChunkInflight.has(bucket)) {
    return detailChunkInflight.get(bucket);
  }
  const req = fetch(`./data/details/chunk_${bucket}.json`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(chunk => {
      detailChunkCache.set(bucket, chunk);
      detailChunkInflight.delete(bucket);
      if (typeof writeChunkToIdb === "function") {
        writeChunkToIdb(chunk).catch(() => {});
      }
      return chunk;
    })
    .catch(err => {
      detailChunkInflight.delete(bucket);
      throw err;
    });
  detailChunkInflight.set(bucket, req);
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
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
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
function scheduleIdleChunkWarming() {
  if (!shouldWarmOfflineChunks()) return false;
  if (state.offlinePack && (state.offlinePack.warming || state.offlinePack.downloading)) return false;
  const buckets = getRequiredDetailBuckets();
  if (!buckets.length) return false;

  if (state.offlinePack) {
    state.offlinePack.warming = true;
    state.offlinePack.totalBuckets = buckets.length;
  }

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
      if (state.offlinePack) state.offlinePack.warming = false;
      return;
    }
    while (remaining.length && state.offlinePack && state.offlinePack.cachedBuckets.has(remaining[0])) {
      remaining.shift();
    }
    if (!remaining.length) {
      if (state.offlinePack) state.offlinePack.warming = false;
      lazyHooks.renderOfflineLibraryCard?.();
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
        lazyHooks.renderOfflineLibraryCard?.();
        if (remaining.length && shouldWarmOfflineChunks() && !(state.offlinePack && state.offlinePack.downloading)) {
          idleWarmingHandle = scheduleIdle(warmNext);
        } else if (state.offlinePack) {
          state.offlinePack.warming = false;
        }
      })
      .catch(() => {
        if (state.offlinePack) state.offlinePack.warming = false;
      });
  };

  getCachedDetailBuckets(buckets)
    .then(cachedSet => {
      if (state.offlinePack) {
        state.offlinePack.cachedBuckets = new Set(cachedSet);
        state.offlinePack.totalBuckets = buckets.length;
        state.offlinePack.probed = true;
      }
      lazyHooks.renderOfflineLibraryCard?.();
      remaining = buckets.filter(b => !cachedSet.has(b));
      if (!remaining.length || !shouldWarmOfflineChunks() || (state.offlinePack && state.offlinePack.downloading)) {
        if (state.offlinePack) state.offlinePack.warming = false;
        return;
      }
      idleWarmingHandle = scheduleIdle(warmNext);
    })
    .catch(() => {
      if (state.offlinePack) state.offlinePack.warming = false;
    });

  return true;
}

async function fetchItemDetailFromNetwork(itemId, signal) {
  if (signal && signal.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
  const bucket = Math.floor(itemId / 50);
  const chunk = await loadDetailChunk(bucket);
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
  const cached = await readDetailFromIdb(itemId);
  if (cached) {
    fetchItemDetailFromNetwork(itemId)
      .then(fresh => {
        if (fresh) writeDetailToIdb(itemId, fresh);
      })
      .catch(() => {});
    return cached;
  }
  const detail = await fetchItemDetailFromNetwork(itemId, signal);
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
  if (status === "verified") {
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
    bodyHtml = `<ul class="prov-list">${citations.map(c => `
      <li class="prov-item">
        <div class="prov-book">${escapeHtml(c.book_title || c.primary_book || "")}</div>
        <dl class="prov-meta">
          <div class="prov-row"><dt>المؤلف:</dt><dd>${escapeHtml(c.author || "")}</dd></div>
          ${c.edition ? `<div class="prov-row"><dt>الطبعة:</dt><dd>${escapeHtml(c.edition)}</dd></div>` : ""}
          <div class="prov-row"><dt>الراوي:</dt><dd>${escapeHtml(c.narrator || "")}</dd></div>
          <div class="prov-row"><dt>الموضع:</dt><dd>${escapeHtml(c.volume_page || "")}</dd></div>
        </dl>
        ${c.note ? `<p class="prov-note">${escapeHtml(c.note)}</p>` : ""}
      </li>
    `).join("")}</ul>${primaryNoteHtml}`;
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
        <span class="verify-badge ${statusClass}">${status === "verified" ? ic("task_alt", "s14") : ""}${statusLabel}</span>
      </div>
      ${bodyHtml}
      ${pathHtml}
    </section>
  `;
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

function getLineHeightLabel(lh) {
  const n = Number(lh);
  if (!Number.isFinite(n)) return "عادي";
  if (n <= 1.9) return "مضغوط";
  if (n >= 2.4) return "مريح";
  return "عادي";
}

function renderModalReadingToolbarHtml() {
  const fontSize = (typeof state !== "undefined" && typeof state.readerFontSize === "number") ? state.readerFontSize : 17;
  const lineHeight = (typeof state !== "undefined" && typeof state.readerLineHeight === "number") ? state.readerLineHeight : 2.15;
  const lhLabel = getLineHeightLabel(lineHeight);
  return `
    <div class="dlg-reading-toolbar" id="dlgReadingToolbar" role="toolbar" aria-label="أدوات القراءة">
      <div class="dlg-rt-group">
        <button type="button" class="dlg-rt-btn sl" id="dlgToolbarFontDec" aria-label="تصغير الخط" title="تصغير الخط">${ic("text_decrease", "s18")}</button>
        <span class="dlg-rt-size" id="dlgToolbarFontVal" aria-live="polite">${fontSize}px</span>
        <button type="button" class="dlg-rt-btn sl" id="dlgToolbarFontInc" aria-label="تكبير الخط" title="تكبير الخط">${ic("text_increase", "s18")}</button>
      </div>
      <div class="dlg-rt-group">
        <button type="button" class="dlg-rt-btn sl" id="dlgToolbarLineHeight" aria-label="تبديل تباعد الأسطر" title="تباعد الأسطر">
          ${ic("text_fields", "s16")}
          <span id="dlgToolbarLineHeightLabel">${lhLabel}</span>
        </button>
        <button type="button" class="dlg-rt-btn sl" id="dlgToolbarCopy" aria-label="نسخ النص" title="نسخ النص">
          ${ic("content_copy", "s16")}
          <span>نسخ</span>
        </button>
      </div>
    </div>
  `;
}

function bindModalReadingToolbarHandlers(container = $("#dlgBody")) {
  if (!container || typeof container.querySelector !== "function") return;
  const decBtn = container.querySelector("#dlgToolbarFontDec");
  const incBtn = container.querySelector("#dlgToolbarFontInc");
  const lhBtn = container.querySelector("#dlgToolbarLineHeight");
  const copyBtn = container.querySelector("#dlgToolbarCopy");
  if (decBtn) decBtn.onclick = () => { loadReaderModule().then(m => m.stepReaderFontSize(-READER_FONT_STEP)); };
  if (incBtn) incBtn.onclick = () => { loadReaderModule().then(m => m.stepReaderFontSize(READER_FONT_STEP)); };
  if (lhBtn) lhBtn.onclick = () => { loadReaderModule().then(m => m.cycleReaderLineHeight()); };
  if (copyBtn) copyBtn.onclick = () => { loadReaderModule().then(m => m.copyActiveArabicText()); };
}

function setModalTabsVisible(visible) {
  const tabs = $("#dlgTabs");
  if (tabs) tabs.hidden = !visible;
}

function switchModalTab(tabKey, { focusTab = false } = {}) {
  const isGuide = tabKey === "guide";
  const tabText = $("#dlgTabText");
  const tabGuide = $("#dlgTabGuide");
  const panelText = $("#dlgPanelText");
  const panelGuide = $("#dlgPanelGuide");
  if (tabText && typeof tabText.setAttribute === "function") {
    tabText.setAttribute("aria-selected", String(!isGuide));
    tabText.setAttribute("tabindex", !isGuide ? "0" : "-1");
  }
  if (tabGuide && typeof tabGuide.setAttribute === "function") {
    tabGuide.setAttribute("aria-selected", String(isGuide));
    tabGuide.setAttribute("tabindex", isGuide ? "0" : "-1");
  }
  if (panelText) panelText.hidden = isGuide;
  if (panelGuide) panelGuide.hidden = !isGuide;
  const body = $("#dlgBody");
  if (body && typeof body.scrollTop === "number") body.scrollTop = 0;
  if (focusTab) {
    const target = isGuide ? tabGuide : tabText;
    if (target && typeof target.focus === "function") target.focus();
  }
}

function renderItemModalContent(it, detail, dateKey) {
  const modalRoot = $("#modalRoot");
  if (modalRoot && modalRoot.classList) modalRoot.classList.add("is-reader-sheet");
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

  if (isStructuralNote(merged)) {
    state.activeModal = { dateKey, itemId, title: it.title, item: merged, totalSteps: 0 };
    setModalTabsVisible(false);
    $("#dlgBody").innerHTML = `
      ${arabicText ? renderModalReadingToolbarHtml() : ""}
      <p class="dlg-desc">${desc}</p>
      ${arabicText ? `<div class="arabic-box">${arabicText}</div>` : ""}
      ${afterZiyarahHtml}
      ${qiblaBtnHtml}
      ${timingHtml}
      ${renderProvenanceHtml(merged)}
    `;
    bindModalReadingToolbarHandlers();
    if (typeof syncModalReaderActions === "function") syncModalReaderActions(merged);
    if (typeof bindModalQiblaLauncher === "function") bindModalQiblaLauncher();
    return;
  }

  const steps = getItemSteps(merged);
  const includeWudu = shouldIncludeWuduForItem(merged);
  const totalSteps = getAccordionItems(steps, { includeWudu }).length;
  const progress = getItemProgress(dateKey, itemId);
  state.activeModal = { dateKey, itemId, title: it.title, item: merged, totalSteps };
  const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("dlgOptWuduPanel");

  if (arabicText) {
    setModalTabsVisible(true);
    $("#dlgBody").innerHTML = `
      <div class="dlg-tabpanel" id="dlgPanelText" role="tabpanel" aria-labelledby="dlgTabText">
        ${renderModalReadingToolbarHtml()}
        <p class="dlg-desc">${desc}</p>
        <div class="arabic-box">${arabicText}</div>
        ${afterZiyarahHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
      </div>
      <div class="dlg-tabpanel" id="dlgPanelGuide" role="tabpanel" aria-labelledby="dlgTabGuide" hidden>
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${buildModalProgressBarHtml(progress, totalSteps)}
        ${buildAccordionHtml(steps, progress, { includeWudu, defaultOpenFirst: false })}
        ${optionalWuduHtml}
        ${qiblaBtnHtml}
      </div>
    `;
    switchModalTab("text", { focusTab: false });
  } else {
    setModalTabsVisible(false);
    const pendingNotice = `<div class="pending-text-notice" role="status">${ic("menu_book", "s18")}<span>النص العربي الكامل لهذا العمل قيد التحقيق والإضافة من المصادر المعتمدة، ولم يُدرج بعد.</span></div>`;
    $("#dlgBody").innerHTML = `
      <p class="dlg-desc">${desc}</p>
      ${pendingNotice}
      ${buildModalProgressBarHtml(progress, totalSteps)}
      ${buildAccordionHtml(steps, progress, { includeWudu, defaultOpenFirst: true })}
      ${optionalWuduHtml}
      ${afterZiyarahHtml}
      ${qiblaBtnHtml}
      ${timingHtml}
      ${renderProvenanceHtml(merged)}
    `;
  }

  bindModalReadingToolbarHandlers();
  bindOptionalWuduHandlers();
  if (typeof syncModalReaderActions === "function") syncModalReaderActions(merged);
  bindModalChecklistHandlers();
  if (typeof bindModalQiblaLauncher === "function") bindModalQiblaLauncher();
}

function openStationModal(st, { dateObj = state.hijri, triggerEl = null } = {}) {
  resetSharedModalState();
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const totalSteps = getAccordionItems(st.steps, { includeWudu }).length;
  const progress = getDailyStationProgress(dateKey, st.id);
  state.activeModal = { dateKey, isDailyStation: true, itemId: st.id, title: st.name, totalSteps };

  $("#dlgTitle").textContent = `${st.name} — ${fmtTime(st.time)}`;
  const desc = st.desc || `${st.name} (${st.kind}).`;
  const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("dlgStationOptWuduPanel");
  $("#dlgBody").innerHTML = `
    <p class="dlg-desc">${desc}</p>
    ${renderQiblaLaunchButtonHtml()}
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
  lazyHooks.clearCalcSettingsDraft?.();
  resetSharedModalState();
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
if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
$("#dlgCloseBtn").onclick = closeModal;
$("#modalScrim").onclick = closeModal;
if ($("#dlgTabText")) $("#dlgTabText").onclick = () => switchModalTab("text");
if ($("#dlgTabGuide")) $("#dlgTabGuide").onclick = () => switchModalTab("guide");
if ($("#dlgTabs")) {
  $("#dlgTabs").addEventListener("keydown", e => {
    const order = ["text", "guide"];
    const cur = $("#dlgTabGuide") && $("#dlgTabGuide").getAttribute("aria-selected") === "true" ? 1 : 0;
    const isRtl = document.documentElement.dir !== "ltr";
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const delta = (e.key === "ArrowLeft") ? (isRtl ? 1 : -1) : (isRtl ? -1 : 1);
      const next = (cur + delta + order.length) % order.length;
      switchModalTab(order[next], { focusTab: true });
    } else if (e.key === "Home") {
      e.preventDefault();
      switchModalTab("text", { focusTab: true });
    } else if (e.key === "End") {
      e.preventDefault();
      switchModalTab("guide", { focusTab: true });
    }
  });
}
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

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
document.addEventListener("keydown", e => {
  if ($("#tasbihModalRoot") && !$("#tasbihModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihModalDialog"), closeTasbihModal);
    return;
  }
  if (!$("#catModalRoot").hidden) {
    handleDialogKeydown(e, $("#catModalDialog"), () => closeCatModal(true));
    return;
  }
  if (!$("#modalRoot").hidden) {
    handleDialogKeydown(e, $("#modalDialog"), closeModal);
    return;
  }
  if ($("#readerCollectionSheet") && !$("#readerCollectionSheet").hidden) {
    handleDialogKeydown(e, $("#readerCollectionDialog"), () => lazyHooks.closeReaderCollectionSheet?.(true));
    return;
  }
  if ($("#readerGuideSheet") && !$("#readerGuideSheet").hidden) {
    handleDialogKeydown(e, $("#readerGuideDialog"), () => lazyHooks.closeReaderGuideSheet?.(true));
    return;
  }
  if ($("#readerView") && !$("#readerView").hidden) {
    handleDialogKeydown(e, $("#readerView"), () => {
      if ($("#readerTypoPopover") && !$("#readerTypoPopover").hidden) {
        lazyHooks.closeReaderTypoPopover?.(true);
      } else {
        lazyHooks.closeReader?.({ fromPopstate: false });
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
}


/* Tabs & Lazy Rendering */
function ensureTabRendered(name) {
  if (name === "calendar") {
    if (!state.renderedTabs.calendar || state.dirtyTabs.calendar) {
      renderCalendar();
      renderDayOccasions();
      state.renderedTabs.calendar = true;
      state.dirtyTabs.calendar = false;
    }
  } else if (name === "other") {
    if (!state.renderedTabs.other || state.dirtyTabs.other) {
      loadOtherDeedsModule().then(mod => {
        mod.renderOtherCategories();
        mod.renderOtherDeeds();
        state.renderedTabs.other = true;
        state.dirtyTabs.other = false;
      });
    }
  } else if (name === "library") {
    if (!state.renderedTabs.library || state.dirtyTabs.library) {
      loadTrackerTasbihModule().then(mod => {
        mod.renderLibraryTab();
        state.renderedTabs.library = true;
        state.dirtyTabs.library = false;
      });
    }
  } else if (name === "tracker") {
    if (!state.renderedTabs.tracker || state.dirtyTabs.tracker) {
      loadTrackerTasbihModule().then(mod => {
        mod.renderTrackerTab();
        state.renderedTabs.tracker = true;
        state.dirtyTabs.tracker = false;
      });
    }
  }
}

function switchTab(name, opts = {}) {
  state.activeTab = name;
  const tabs = $$(".tab-btn");
  let activeBtn = null;
  tabs.forEach(b => {
    const isActive = b.dataset.tab === name;
    b.classList.toggle("active", isActive);
    b.setAttribute("aria-selected", String(isActive));
    b.setAttribute("tabindex", isActive ? "0" : "-1");
    if (isActive) activeBtn = b;
  });
  $("#tab-times").hidden = name !== "times";
  $("#tab-calendar").hidden = name !== "calendar";
  $("#tab-other").hidden = name !== "other";
  $("#tab-library").hidden = name !== "library";
  $("#tab-tracker").hidden = name !== "tracker";
  $("#desktopOtherCats").hidden = name !== "other";
  resetTasbihFabScrollState();
  syncTasbihFabVisibility();
  ensureTabRendered(name);
  if (opts.focus && activeBtn) activeBtn.focus();
  if (activeBtn) {
    const label = activeBtn.querySelector(".tab-label");
    announceStatus(`تم الانتقال إلى قسم ${(label ? label.textContent : activeBtn.textContent).trim()}`);
  }
}

const tabButtons = typeof document !== "undefined" ? $$(".tab-btn") : [];
if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
tabButtons.forEach((b, idx) => {
  b.onclick = () => switchTab(b.dataset.tab);
  b.addEventListener("keydown", e => {
    let nextIdx = -1;
    if (e.key === "ArrowLeft") nextIdx = (idx + 1) % tabButtons.length;
    else if (e.key === "ArrowRight") nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabButtons.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      switchTab(tabButtons[nextIdx].dataset.tab, { focus: true });
    }
  });
});
}

/* Versioned IndexedDB Store (Stale-While-Revalidate with Clean Degradation) */
const MAFATIH_IDB_NAME = "mafatih_library_db";
const MAFATIH_IDB_VERSION = 1;
const MAFATIH_IDB_CATALOG_STORE = "catalog";
const MAFATIH_IDB_DETAILS_STORE = "details";
const MAFATIH_IDB_CATALOG_KEY = "bundle_v1";
const MAFATIH_IDB_SCHEMA_VERSION = 1;
let libraryDbPromise = null;

export function resetIdbStateForTests() {
  libraryDbPromise = null;
  if (typeof detailChunkCache !== "undefined") detailChunkCache.clear();
  if (typeof detailChunkInflight !== "undefined") detailChunkInflight.clear();
}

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
        timingWindows: bundle.timingWindows || null,
        sourcesCatalog: Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog : [],
        citationsById: bundle.citationsById || null,
        dataMode: bundle.dataMode || "static",
        etag: typeof bundle.etag === "string" && bundle.etag ? bundle.etag : null,
        lastModified: typeof bundle.lastModified === "string" && bundle.lastModified ? bundle.lastModified : null,
        scheduleEtag: typeof bundle.scheduleEtag === "string" && bundle.scheduleEtag ? bundle.scheduleEtag : null,
        scheduleLastModified: typeof bundle.scheduleLastModified === "string" && bundle.scheduleLastModified ? bundle.scheduleLastModified : null,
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

function computeCatalogSignature(bundle) {
  if (!bundle || !Array.isArray(bundle.data)) return "";
  const items = bundle.data;
  const firstId = items.length ? items[0].id : "";
  const lastId = items.length ? items[items.length - 1].id : "";
  const firstTitle = items.length ? items[0].title || "" : "";
  const lastTitle = items.length ? items[items.length - 1].title || "" : "";
  const twLen = bundle.timingWindows && typeof bundle.timingWindows === "object" ? Object.keys(bundle.timingWindows).length : 0;
  const calLen = bundle.calendarSchedule && typeof bundle.calendarSchedule === "object" ? Object.keys(bundle.calendarSchedule).length : 0;
  const srcLen = Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog.length : 0;
  const citLen = bundle.citationsById && typeof bundle.citationsById === "object" ? Object.keys(bundle.citationsById).length : 0;
  return `${items.length}|${firstId}:${firstTitle}|${lastId}:${lastTitle}|${twLen}|${calLen}|${srcLen}|${citLen}`;
}

function hydrateCatalogState(bundle) {
  const validTiming = bundle.timingWindows && typeof bundle.timingWindows === "object" && !Array.isArray(bundle.timingWindows)
    ? bundle.timingWindows
    : null;
  state.timingWindows = validTiming;
  state.timingWindowsLoaded = Boolean(validTiming);
  state.data = mergeTimingWindows(Array.isArray(bundle.data) ? bundle.data : [], validTiming);
  state.calendarSchedule = bundle.calendarSchedule && typeof bundle.calendarSchedule === "object" && !Array.isArray(bundle.calendarSchedule)
    ? bundle.calendarSchedule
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
  state.dirtyTabs.other = true;
  state.dirtyTabs.library = true;
  if (state.activeTab === "calendar" || state.activeTab === "other" || state.activeTab === "library") {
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
  const emb = document.getElementById("calendar-schedule-data");
  if (emb && emb.textContent.trim().length > 2) {
    try {
      const parsed = JSON.parse(emb.textContent);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return withMeta ? { notModified: false, data: parsed, etag: null, lastModified: null } : parsed;
      }
    } catch {}
  }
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

async function loadSourcesCatalog(options = {}) {
  const emb = document.getElementById("sources-catalog-data");
  if (emb && emb.textContent.trim().length > 2) {
    try {
      const parsed = JSON.parse(emb.textContent);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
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
  const emb = document.getElementById("citations-by-id-data");
  if (emb && emb.textContent.trim().length > 2) {
    try {
      const parsed = JSON.parse(emb.textContent);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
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
  }
  if (state.activeModal && state.activeModal.item) {
    const modalRoot = $("#modalRoot");
    const dlgBody = $("#dlgBody");
    if (modalRoot && !modalRoot.hidden && dlgBody && typeof dlgBody.querySelector === "function") {
      const provEl = dlgBody.querySelector(".prov-box");
      if (provEl) provEl.outerHTML = renderProvenanceHtml(state.activeModal.item);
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
      loadCalendarSchedule({ withMeta: true })
    ]).then(async ([indexRes, scheduleRes]) => {
      const manifest = await manifestPromise;
      if (manifest) state.catalogManifest = manifest;
      const indexMeta = normalizeIndexMeta(indexRes, state.dataMode || "static");
      const scheduleMeta = normalizeScheduleMeta(scheduleRes);
      const data = Array.isArray(indexMeta.data) ? indexMeta.data : [];
      const calendarSchedule = scheduleMeta.data && typeof scheduleMeta.data === "object" && !Array.isArray(scheduleMeta.data)
        ? scheduleMeta.data
        : null;
      const manifestHashes = {};
      const idxHash = hashOf(manifest, "mafatih_index.json");
      const calHash = hashOf(manifest, "calendar_schedule.json");
      if (idxHash && data.length > 0) manifestHashes["mafatih_index.json"] = idxHash;
      if (calHash && calendarSchedule) manifestHashes["calendar_schedule.json"] = calHash;
      state.manifestHashes = { ...manifestHashes };
      return {
        notModified: false,
        data,
        calendarSchedule,
        timingWindows: null,
        sourcesCatalog: [],
        citationsById: null,
        dataMode: indexMeta.dataMode || state.dataMode || "static",
        etag: indexMeta.etag || null,
        lastModified: indexMeta.lastModified || null,
        scheduleEtag: scheduleMeta.etag || null,
        scheduleLastModified: scheduleMeta.lastModified || null,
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
    const remoteIndexHash = hashOf(manifest, "mafatih_index.json");
    const remoteScheduleHash = hashOf(manifest, "calendar_schedule.json");
    const needIndex = !remoteIndexHash || storedHashes["mafatih_index.json"] !== remoteIndexHash;
    const needSchedule = !remoteScheduleHash || storedHashes["calendar_schedule.json"] !== remoteScheduleHash || !cached.calendarSchedule;

    if (!needIndex && !needSchedule) {
      return { notModified: true };
    }

    const [indexRes, scheduleRes] = await Promise.all([
      needIndex
        ? loadCatalogIndex({ dataMode: cached.dataMode, forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.etag, lastModified: cached.lastModified, dataMode: cached.dataMode }),
      needSchedule
        ? loadCalendarSchedule({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.scheduleEtag, lastModified: cached.scheduleLastModified })
    ]);

    const indexMeta = normalizeIndexMeta(indexRes, cached.dataMode || state.dataMode || "static");
    const scheduleMeta = normalizeScheduleMeta(scheduleRes);

    const hasFreshIndex = needIndex && !indexMeta.notModified && Array.isArray(indexMeta.data) && indexMeta.data.length > 0;
    const hasFreshSchedule = needSchedule && !scheduleMeta.notModified && Boolean(scheduleMeta.data && typeof scheduleMeta.data === "object" && !Array.isArray(scheduleMeta.data));

    const data = hasFreshIndex ? indexMeta.data : cached.data;
    const calendarSchedule = hasFreshSchedule ? scheduleMeta.data : cached.calendarSchedule;
    const nextHashes = { ...storedHashes };
    if (remoteIndexHash && (!needIndex || hasFreshIndex)) {
      nextHashes["mafatih_index.json"] = remoteIndexHash;
    }
    if (remoteScheduleHash && (!needSchedule || hasFreshSchedule)) {
      nextHashes["calendar_schedule.json"] = remoteScheduleHash;
    }
    state.manifestHashes = { ...nextHashes };

    return {
      notModified: false,
      data,
      calendarSchedule,
      timingWindows: null,
      sourcesCatalog: [],
      citationsById: null,
      dataMode: indexMeta.dataMode || cached.dataMode || state.dataMode || "static",
      etag: indexMeta.etag || cached.etag || null,
      lastModified: indexMeta.lastModified || cached.lastModified || null,
      scheduleEtag: scheduleMeta.etag || cached.scheduleEtag || null,
      scheduleLastModified: scheduleMeta.lastModified || cached.scheduleLastModified || null,
      manifestHashes: Object.keys(nextHashes).length ? nextHashes : null
    };
  };

  state.dataPromise = readCatalogFromIdb()
    .then(cached => {
      if (cached) {
        hydrateCatalogState(cached);
        state.dataSource = "idb";
        state.manifestHashes = cached.manifestHashes && typeof cached.manifestHashes === "object" && !Array.isArray(cached.manifestHashes)
          ? { ...cached.manifestHashes }
          : {};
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
      renderDataPending($("#otherGrid"));
      return [];
    });
  return state.dataPromise;
}

function retryLoadCatalog() {
  state.dataError = null;
  renderDayOccasions();
  renderDataPending($("#otherGrid"));
  return loadCatalogInBackground();
}

function init() {
  state.calcSettings = readCalcSettings();
  loadReaderPrefs();
  loadHijriDate();
  loadProgressStore();
  loadDailyLog();
  loadWorshipHistory();
  loadTasbihState();
  state.firedToday = loadFiredAlerts(new Date().toDateString());
  renderWorshipTimes();
  renderCalendar();
  renderDayOccasions();
  renderDataPending($("#otherGrid"));
  syncLocationUI();
  syncCalcMethodSummary();
  state.renderedTabs.times = true;
  if (!HIJRI_INTL.supported) loadHijriMonthsTable();
  if (state.locationNeedsMigration) ensureCitiesLoaded();
  loadCatalogInBackground();
  setInterval(tickWorshipClock, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tickWorshipClock();
  });
}

/* Register Core Hooks for Lazy Modules (Zero Circular Imports) */
Object.assign(coreHooks, {
  syncNotifBtn,
  loadProgressStore,
  loadHijriDate,
  fmtTime,
  getBaseTimes,
  invalidateWorshipCache,
  renderWorshipTimes,
  normArSearch,
  matchesAllTokens,
  renderCalendar,
  renderDayOccasions,
  debouncedRenderDayOccasions,
  showModal,
  cancelModalRequest,
  resetSharedModalState,
  closeModal,
  isManifestFileStale,
  recordManifestFileHash,
  closeHeaderPopovers,
  getHijriDateKey,
  getItemProgress,
  isStructuralNote,
  comparePendingOrder,
  renderOtherCategories: (...a) => lazyHooks.renderOtherCategories?.(...a),
  renderOtherDeeds: (...a) => lazyHooks.renderOtherDeeds?.(...a),
  debounce,
  isOtherDeedsItem,
  getCanonicalShelf,
  CANONICAL_SHELF_ORDER,
  computeAutoHijriDate,
  normalizeHijriOffset,
  formatHijriDateAr,
  formatHijriOffsetTag,
  setHijriOffset,
  HIJRI_OFFSET_OPTIONS,
  getItemDesc,
  getItemSteps,
  shouldIncludeWuduForItem,
  getAccordionItems,
  setBackgroundInert,
  isAnyOverlayOpen,
  fetchItemDetail,
  renderProvenanceHtml,
  renderTimingSummaryHtml,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  getLineHeightLabel,
  setModalTabsVisible,
  ensureCitationsLoaded,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  bindModalChecklistHandlers,
  bindModalQiblaLauncher,
  addHijriDays,
  hijriToGregorian,
  isValidDateObj,
  resolveHijriDate,
  setStepChecked,
  toggleItemCompleteAll,
  getCompletionAriaLabel,
  getIslamicDayKey,
  getIslamicDayContext,
  syncProgressViews,
  titleMatchRank,
  getDailyStationProgress,
  recordWorshipDhikr,
  getWorshipDayObligatoryCount,
  computeWorshipStreaks,
  resetWorshipHistory,
  setDailyStationStepChecked,
  toggleDailyStationCompleteAll,
  buildWorshipStations,
  getStationTotalSteps,
  refreshWorshipProgressUI,
  renderDataPending,
  createLibCard,
  openTasbihInTracker,
  getRequiredDetailBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  scheduleIdleChunkWarming,
  openItemReader,
  loadOtherDeedsModule,
  openHijriAdjustModal,
  openCatModal,
  closeCatModal,
  requestGPS,
  createCollection: name => loadReaderModule().then(m => m.createCollection(name)),
  renameCollection: (id, name) => loadReaderModule().then(m => m.renameCollection(id, name)),
  deleteCollection: id => loadReaderModule().then(m => m.deleteCollection(id))
});

function bindLazyTriggers() {
  if (typeof window !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
    Object.assign(window, {
      state,
      HIJRI_CONFIG,
      HIJRI_INTL,
      WUDU_STEPS,
      worshipCache,
      worshipRenderState,
      itemDetailCache,
      buildAdhanParameters,
      buildSwSchedulePayload,
      buildWorshipStations,
      checkStationNotifications,
      cloneDefaultCalcSettings,
      computeAutoHijriDate,
      debounce,
      fetchItemDetail,
      fmtTime,
      getBaseTimes,
      getHijriDateKey,
      invalidateWorshipCache,
      monthLen,
      openItemModal,
      openItemReader,
      openStationModal,
      renderCalendar,
      renderItemModalContent,
      renderWorshipTimes,
      requestGPS,
      showModal,
      toast
    });
  }
  if (typeof document === "undefined") return;
  const gpsBtn = $("#gpsBtn");
  if (gpsBtn) gpsBtn.onclick = () => openLocationModal(gpsBtn);
  const locBannerPickBtnEl = $("#locBannerPickBtn");
  if (locBannerPickBtnEl) locBannerPickBtnEl.onclick = () => openLocationModal(locBannerPickBtnEl);
  const locBannerGpsBtnEl = $("#locBannerGpsBtn");
  if (locBannerGpsBtnEl) locBannerGpsBtnEl.onclick = () => requestGPS(true, { triggerEl: locBannerGpsBtnEl });
  const calcSettingsHeaderBtn = $("#calcSettingsBtn");
  if (calcSettingsHeaderBtn) calcSettingsHeaderBtn.onclick = () => openCalcSettingsModal(calcSettingsHeaderBtn);
  const qiblaBtn = $("#qiblaBtn");
  if (qiblaBtn) qiblaBtn.onclick = () => openQiblaDialog({ triggerEl: qiblaBtn });
  const dlgFontDecBtn = $("#dlgFontDecBtn");
  if (dlgFontDecBtn) dlgFontDecBtn.onclick = () => loadReaderModule().then(m => m.stepReaderFontSize(-READER_FONT_STEP));
  const dlgFontIncBtn = $("#dlgFontIncBtn");
  if (dlgFontIncBtn) dlgFontIncBtn.onclick = () => loadReaderModule().then(m => m.stepReaderFontSize(READER_FONT_STEP));
  const dlgBookmarkBtn = $("#dlgBookmarkBtn");
  if (dlgBookmarkBtn) {
    dlgBookmarkBtn.onclick = () => {
      if (!state.activeItem) return;
      loadReaderModule().then(m => m.toggleBookmark(state.activeItem));
    };
  }
  const dlgCopyBtn = $("#dlgCopyBtn");
  if (dlgCopyBtn) dlgCopyBtn.onclick = () => loadReaderModule().then(m => m.copyActiveArabicText());
  const dlgShareBtn = $("#dlgShareBtn");
  if (dlgShareBtn) dlgShareBtn.onclick = () => loadReaderModule().then(m => m.shareActiveItem());
}

if (typeof window !== "undefined" && typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
  Object.assign(globalThis, {
    state,
    HIJRI_CONFIG,
    HIJRI_MONTHS,
    DOW_NAMES,
    renderCalendar,
    renderWorshipTimes,
    openItemModal,
    openStationModal,
    openItemReader,
    renderItemModalContent,
    showModal,
    itemDetailCache,
    openLocationCalcHub,
    openLocationModal,
    openCalcSettingsModal,
    openQiblaDialog,
    openTasbihModal,
    switchTab
  });
  bindLazyTriggers();
  init();
}

export {
  FAB_SCROLL_DELTA,
  fabLastScrollY,
  fabScrollTicking,
  tasbihFabInputFocused,
  isTextInputElement,
  resetTasbihFabScrollState,
  updateTasbihFabOnScroll,
  applyTheme,
  contrastMQ,
  isHighContrastActive,
  syncContrastBtn,
  applyContrast,
  HEADER_POPOVERS,
  closeHeaderPopovers,
  toggleHeaderPopover,
  syncNotifBtn,
  applyHijriMonthsTable,
  parseIntlDigits,
  createIntlUmmAlQuraEngine,
  HIJRI_INTL,
  utcDayToLocalDate,
  isHijriLeapYear,
  tabularMonthLen,
  monthLen,
  compareHijriDates,
  diffHijriDays,
  addHijriDays,
  getSunsetBoundaryTime,
  getSunsetRollover,
  getMaghribRollover,
  getIslamicDayContext,
  hijriToGregorian,
  getHijriDateKey,
  parseHijriDateKey,
  isLegacyGregorianDateKey,
  isValidHijriDateKey,
  addHijriDateKeyDays,
  gregorianKeyToHijriKey,
  isValidDateObj,
  resolveHijriDate,
  pruneProgressStore,
  saveProgressStore,
  loadProgressStore,
  getItemProgress,
  setStepChecked,
  toggleItemCompleteAll,
  getDateCompletedCount,
  renderProgressBadgeHtml,
  getCompletionAriaLabel,
  getLocalDateKey,
  getIslamicDayKey,
  mergeStationRecord,
  migrateLegacyDailyLogKeys,
  shiftHijriDailyLogKeys,
  shiftHijriProgressKeys,
  pruneDailyLog,
  saveDailyLog,
  loadDailyLog,
  getDailyStationProgress,
  getWorshipHistoryKey,
  getWorshipHistoryMaxDays,
  getObligatoryPrayerIds,
  parseLocalDateKey,
  addLocalDateDays,
  normalizeWorshipDayEntry,
  mergeWorshipDayEntries,
  migrateLegacyWorshipHistoryKeys,
  shiftHijriWorshipHistoryKeys,
  pruneWorshipHistory,
  saveWorshipHistory,
  loadWorshipHistory,
  syncStationToWorshipHistory,
  recordWorshipDhikr,
  getWorshipDayObligatoryCount,
  computeWorshipStreaks,
  resetWorshipHistory,
  setDailyStationStepChecked,
  toggleDailyStationCompleteAll,
  HIJRI_OFFSET_OPTIONS,
  formatHijriOffsetTag,
  normalizeHijriOffset,
  readHijriOffset,
  computeAutoHijriDate,
  migrateLegacyHijriOverride,
  loadHijriDate,
  syncHijriDisplay,
  formatHijriDateAr,
  loadHijriMonthsTable,
  setHijriOffset,
  syncHijriRollover,
  TIME_FMT,
  TIME_FMT_CACHE,
  getTimeFormatter,
  fmtTime,
  fmtCountdown,
  addMins,
  buildPrayerSteps2Rak,
  buildPrayerSteps4Rak,
  buildAdhanParameters,
  getBaseTimes,
  worshipCache,
  invalidateWorshipCache,
  getCachedBaseTimes,
  getPrayerPeriodBucket,
  getWorshipCacheKey,
  isPublishablePractice,
  isPendingTextPractice,
  isDisplayablePractice,
  comparePendingOrder,
  isStructuralNote,
  hasArabicText,
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  isOtherDeedsItem,
  resolveAnchorTime,
  resolvePrayerTriggerWindow,
  resolveExecutionWindow,
  normArSafe,
  hasArWord,
  matchWorshipSlot,
  classifyWorshipItem,
  resolveClassifiedWindow,
  resolveParentStationId,
  buildWorshipStations,
  getGroupedWorshipSchedule,
  mountHeroClock,
  updateHeroClock,
  getStationTotalSteps,
  renderDailySummary,
  partitionStations,
  reconcileChildOrder,
  formatDeedDrawerMeta,
  syncWorshipCardWrap,
  syncAnytimeShelf,
  renderWorshipSections,
  refreshWorshipProgressUI,
  loadFiredAlerts,
  saveFiredAlerts,
  showPrayerNotification,
  MAX_STATION_TIMEOUT_MS,
  SW_PERIODIC_SYNC_TAG,
  SW_PERIODIC_SYNC_MIN_INTERVAL_MS,
  nextStationAlertTimer,
  nextStationAlertTargetMs,
  lastSwScheduleSig,
  buildSwSchedulePayload,
  notifyServiceWorkerAlertFired,
  syncScheduleToServiceWorker,
  scheduleNextStationAlert,
  checkStationNotifications,
  renderWorshipTimes,
  tickWorshipClock,
  normAr,
  normArSearch,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  precomputeSearchFields,
  renderDataPending,
  matchesCalendarRule,
  matchesExecutionDateSpec,
  matchesExecutionWindow,
  matchDayItems,
  matchesDateSpecificCalendarRule,
  matchesDateSpecificExecutionDateSpec,
  matchesDateSpecificExecutionWindow,
  hasDateSpecificOccasion,
  getDayMatches,
  renderCalendar,
  renderDayOccasions,
  debouncedRenderDayOccasions,
  createLibCard,
  detailChunkCache,
  detailChunkInflight,
  getMergedItem,
  getItemDesc,
  buildNiyyahText,
  FADILA_HEADINGS,
  getFadilaHeading,
  DEFAULT_GUIDE_WAKING,
  DEFAULT_GUIDE_CLOSING,
  isDefaultGuideWaking,
  isDefaultGuideClosing,
  getItemSteps,
  PRAYER_STATION_IDS,
  shouldIncludeWuduForItem,
  shouldIncludeWuduForStation,
  getAccordionItems,
  getItemAccordionCount,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  syncModalProgressUI,
  syncProgressViews,
  bindModalChecklistHandlers,
  bindModalQiblaLauncher,
  FOCUSABLE_SEL,
  modalTriggerEl,
  catModalTriggerEl,
  tasbihTriggerEl,
  syncTasbihFabVisibility,
  setBackgroundInert,
  openTasbihModal,
  closeTasbihModal,
  openTasbihInTracker,
  getDialogFocusables,
  isAnyOverlayOpen,
  showModal,
  cancelModalRequest,
  getRequiredDetailBuckets,
  loadDetailChunk,
  getCachedDetailBuckets,
  shouldWarmOfflineChunks,
  downloadOfflineLibraryPack,
  idleWarmingHandle,
  scheduleIdleChunkWarming,
  fetchItemDetailFromNetwork,
  fetchItemDetail,
  renderVerificationBadgeHtml,
  indexSourcesCatalog,
  resolveItemCitations,
  renderProvenanceHtml,
  RECURRENCE_LABELS_AR,
  renderTimingSummaryHtml,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  getLineHeightLabel,
  renderModalReadingToolbarHtml,
  bindModalReadingToolbarHandlers,
  setModalTabsVisible,
  switchModalTab,
  renderItemModalContent,
  openStationModal,
  openItemModal,
  closeModal,
  handleDialogKeydown,
  ensureTabRendered,
  switchTab,
  tabButtons,
  MAFATIH_IDB_NAME,
  MAFATIH_IDB_VERSION,
  MAFATIH_IDB_CATALOG_STORE,
  MAFATIH_IDB_DETAILS_STORE,
  MAFATIH_IDB_CATALOG_KEY,
  MAFATIH_IDB_SCHEMA_VERSION,
  libraryDbPromise,
  openLibraryDb,
  readCatalogFromIdb,
  writeCatalogToIdb,
  readDetailFromIdb,
  writeDetailToIdb,
  writeChunkToIdb,
  readCachedDetailKeysFromIdb,
  computeCatalogSignature,
  hydrateCatalogState,
  CATALOG_MANIFEST_URL,
  MAFATIH_MANIFEST_HASHES_KEY,
  getManifestFileHash,
  readStoredManifestHashes,
  saveStoredManifestHashes,
  isManifestFileStale,
  recordManifestFileHash,
  loadCatalogManifest,
  buildConditionalHeaders,
  loadCatalogIndex,
  loadCalendarSchedule,
  loadSourcesCatalog,
  loadCitationsById,
  refreshActiveProvenanceSection,
  ensureCitationsLoaded,
  mergeTimingWindows,
  loadCatalogInBackground,
  retryLoadCatalog,
  init,
  loadLocationHub,
  loadReaderModule,
  loadQiblaModule,
  loadTrackerTasbihModule,
  openLocationCalcHub,
  openLocationModal,
  openCalcSettingsModal,
  ensureCitiesLoaded,
  requestGPS,
  openQiblaDialog,
  openItemReader,
  bindLazyTriggers,
  resetAlertSchedulerForTests,
  resetSharedModalState,
  updateAlertCacheStatusUI,
  ensureNotifOffsetSection,
  syncAlertPrefsUI,
  getEffectiveAlertPrefs,
  EXTRA_ALERT_STATION_IDS,
  getStationAlertPrefKey,
  getAlertSpecialStations,
  buildAlertStations,
  getOrCreateAlertAudioContext,
  unlockAlertAudio,
  playAlertChime,
  resolveAdhanClipUrl,
  isAdhanClipCached,
  pruneUnusedAdhanCache,
  cacheAdhanClip,
  getCachedAdhanBlobUrl,
  ensureAdhanBanner,
  showAdhanBanner,
  hideAdhanBanner,
  stopAdhanPlayback,
  playAdhanClip,
  ADHAN_STATION_LABELS,
  handlePlayAdhanTrigger,
  BOILERPLATE_GUIDE_PERFORMANCES,
  PENDING_GUIDE_PERFORMANCE_NOTICE,
  isBoilerplateGuidePerformance
};
