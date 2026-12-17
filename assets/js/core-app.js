// Core shared ES module: Shell, Prefs, Hijri, Progress, Catalog & Lazy Loaders.
import TzDate, { isValidDateObj } from "./tz-date.js";
import {
  CALC_SETTINGS_VERSION, CALC_ANGLE_MIN, CALC_ANGLE_MAX, CALC_METHOD_IDS, DEFAULT_CALC_SETTINGS,
  cloneDefaultCalcSettings, parseCalcNumber, clampAngle, clampOffset, normalizeCalcSettings,
  serializeCalcSettingsKey, pickValidSunset, resolveIslamicDayContext, getSunsetBoundaries,
  getNextSunsetBoundary, invalidateSunsetBoundaryCache
} from "./sunset-boundary.js";
import * as SS from "./shared-shell.js";
const { ensureSharedShell } = SS;
const focusElementSafely = e => (SS.focusElementSafely ? SS.focusElementSafely(e) : Boolean(e?.focus && !e.hidden && !e.disabled && (e.focus(), 1)));
const syncDisclosureTrigger = (e, o) => (SS.syncDisclosureTrigger ? SS.syncDisclosureTrigger(e, o) : false);
import {
  $, $$, coreHooks, lazyHooks, sharedRefs, HIJRI_CONFIG, HIJRI_MONTHS, WUDU_STEPS, WORSHIP_HISTORY_KEY,
  EXCUSED_PAUSE_ACTIVE_KEY, LINKED_BACKUP_ACTIVE_KEY, notifyBackupDataChanged, readLocalStorageJson,
  QADA_LEDGER_KEY, normalizeQadaLedger, TASBIH_STATE_KEY, HIJRI_OFFSET_KEY, LEGACY_HIJRI_OVERRIDE_KEY,
  HIJRI_OFFSET_MIN, HIJRI_OFFSET_MAX, READER_FONT_SIZE_KEY, READER_PREFS_KEY, BOOKMARKS_KEY, COLLECTIONS_KEY,
  READING_PROGRESS_KEY, RECENT_READS_KEY, ALERT_PREFS_KEY, THEME_KEY, CONTRAST_KEY, CALC_SETTINGS_KEY,
  LEGACY_COORDS_KEY, LEGACY_COORDS_SOURCE_KEY, SHURUQ_TOGGLE_KEY, ASR_FADILA_TOGGLE_KEY, ISHA_OPT_TOGGLE_KEY,
  normalizeAlertPrefs, ALERT_CATCHUP_MS, READER_FONT_MIN, READER_FONT_MAX, READER_FONT_DEFAULT,
  READER_LINE_HEIGHTS, READER_LINE_HEIGHT_DEFAULT, READER_KEEP_AWAKE_DEFAULT, READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT, DEFAULT_LOCATION, LOCATION_STORAGE_KEY, LOCATION_SETTINGS_KEY,
  IP_GEOLOCATION_ENDPOINT, IP_GEOLOCATION_TIMEOUT_MS,
  TIMER_FILTERS_STORAGE_KEY, state, ic, setSvgIcon, announceStatus, loadTasbihState,
  buildTasbihLaunchButtonsHtml, formatArCount, normAr, normalizeUiDigits, isIosDevice, isIosSafariBrowser,
  getRequiredDetailBuckets
} from "./state.js";

const dayMatchCache = new Map();

function isPlainRecord(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

const _ch = k => (...a) => coreHooks[k]?.(...a);
const _lh = k => (...a) => lazyHooks[k]?.(...a);
const invalidateWorshipCache = (...a) => { invalidateSunsetBoundaryCache(); state.stations = []; state.stationsDayKey = null; return coreHooks.invalidateWorshipCache?.(...a); };
const renderWorshipTimes = _ch("renderWorshipTimes");
const refreshWorshipProgressUI = _ch("refreshWorshipProgressUI");
const renderCalendar = _ch("renderCalendar");
const renderDayOccasions = _ch("renderDayOccasions");
const refreshCalendarTools = _ch("refreshCalendarTools");
const renderLibraryTab = _ch("renderLibraryTab");
const renderOfflineLibraryCard = _ch("renderOfflineLibraryCard");
const refreshOfflinePackStatus = _ch("refreshOfflinePackStatus");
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
  const opts = variantOrOptions && typeof variantOrOptions === "object" ? variantOrOptions : { variant: variantOrOptions };
  const variant = opts.variant || "success";
  const iconName = (variant === "error" || variant === "warn") ? "error" : variant === "info" ? "info" : "check_circle";
  const snackIcon = $("#snackIcon");
  if (snackIcon) setSvgIcon(snackIcon, iconName);
  snackMsg.textContent = msg;
  const actionBtn = $("#snackActionBtn");
  const hasAction = Boolean(opts.actionLabel && typeof opts.onAction === "function");
  if (actionBtn) {
    if (hasAction) {
      actionBtn.textContent = opts.actionLabel;
      actionBtn.hidden = false;
      actionBtn.onclick = () => { const cb = opts.onAction; dismissToast(); cb(); };
    } else {
      actionBtn.hidden = true;
      actionBtn.textContent = "";
      actionBtn.onclick = null;
    }
  }
  snack.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(dismissToast, Number.isFinite(opts.duration) ? opts.duration : (hasAction ? 6000 : 2600));
}

/* Theme & High-Contrast Mode */
function applyTheme(t, persist = true) {
  const mode = t === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  const themeMeta = $("#themeMeta");
  if (themeMeta) themeMeta.content = mode === "dark" ? "#0F1512" : "#F5FBF8";
  const settingsToggle = $("#settingsThemeToggle");
  if (settingsToggle) settingsToggle.checked = mode === "dark";
  if (persist) { try { localStorage.setItem(THEME_KEY, mode); } catch {} notifyBackupDataChanged(); }
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") applyTheme(localStorage.getItem(THEME_KEY) || "light", false);
const contrastMQ = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-contrast: more)");
function isHighContrastActive() {
  const attr = document.documentElement.getAttribute("data-contrast");
  return attr === "high" ? true : attr === "normal" ? false : Boolean(contrastMQ && contrastMQ.matches);
}
function syncContrastBtn() {
  const el = $("#settingsContrastToggle");
  if (el) el.checked = isHighContrastActive();
}
function applyContrast(mode, persist = true) {
  const explicit = mode === "high" || mode === "normal";
  explicit ? document.documentElement.setAttribute("data-contrast", mode) : document.documentElement.removeAttribute("data-contrast");
  if (persist) {
    try { explicit ? localStorage.setItem(CONTRAST_KEY, mode) : localStorage.removeItem(CONTRAST_KEY); } catch {}
    notifyBackupDataChanged();
  }
  syncContrastBtn();
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") applyContrast(localStorage.getItem(CONTRAST_KEY), false);
if (contrastMQ?.addEventListener) contrastMQ.addEventListener("change", () => { if (!localStorage.getItem(CONTRAST_KEY)) syncContrastBtn(); });

const OVERLAYS_CSS_HREF = "./assets/css/overlays.css?v=247";
const TASBIH_SHARED_CSS_HREF = "./assets/css/tasbih-shared.css?v=247";
const TYPOGRAPHY_CONTROLS_CSS_HREF = "./assets/css/typography-controls.css?v=247";
const VERIFY_BADGE_CSS_HREF = "./assets/css/verify-badge.css?v=247";
const ALERT_CARD_SHARED_CSS_HREF = "./assets/css/alert-card-shared.css?v=247";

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
function _mkCss(href, sel, key = "") {
  let p = null;
  const fn = () => {
    if (fn._ok) return Promise.resolve(true);
    if (!canLoadStylesheets()) { fn._ok = true; return Promise.resolve(true); }
    return p || (p = loadStylesheetOnce(href, sel, key).then(ok => (ok ? (fn._ok = true) : (p = null), ok)));
  };
  fn._ok = false;
  return fn;
}
const _overlaysCss = _mkCss(OVERLAYS_CSS_HREF, 'link[data-overlays-css="1"]', "overlaysCss");
const ensureTasbihCss = _mkCss(TASBIH_SHARED_CSS_HREF, 'link[href^="./assets/css/tasbih-shared.css"]');
const ensureVerifyBadgeCss = _mkCss(VERIFY_BADGE_CSS_HREF, 'link[href^="./assets/css/verify-badge.css"]');
const ensureAlertCardCss = _mkCss(ALERT_CARD_SHARED_CSS_HREF, 'link[href^="./assets/css/alert-card-shared.css"]');
const ensureTypographyControlsCss = _mkCss(TYPOGRAPHY_CONTROLS_CSS_HREF, 'link[href^="./assets/css/typography-controls.css"]');
function ensureOverlaysCss() { return _overlaysCss(); }
function runWithOverlaysCss(fn, extra) {
  if ((_overlaysCss._ok && (!extra || extra._ok)) || !canLoadStylesheets()) fn();
  else Promise.all(extra ? [ensureOverlaysCss(), extra()] : [ensureOverlaysCss()]).then(fn);
}

if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const registerSw = () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    };
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(registerSw, { timeout: 2000 });
    } else {
      setTimeout(registerSw, 2000);
    }
  });
}

const HEADER_POPOVERS = [{ wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }];
const canExpandPopover = id => id !== "notifPopover" || (normalizeAlertPrefs(state.alertPrefs).enabled !== false && typeof window !== "undefined" && ("Notification" in window) && Notification.permission === "granted");
const syncPopBtn = (t, targetId, expanded, canExpand = canExpandPopover(targetId)) => syncDisclosureTrigger(t, { targetId, expanded, canExpand });
function closeHeaderPopovers(exceptPanelId = null) {
  let closedTrigger = null;
  HEADER_POPOVERS.forEach(p => {
    const panel = $(p.panel), trigger = $(p.trigger);
    if (!panel || !trigger || (exceptPanelId && panel.id === exceptPanelId) || panel.hidden) return;
    panel.hidden = true;
    syncPopBtn(trigger, panel.id, false);
    closedTrigger = trigger;
  });
  return closedTrigger;
}
function toggleHeaderPopover(panelId, triggerId, onOpen) {
  const panel = $(`#${panelId}`), trigger = $(`#${triggerId}`);
  if (!panel || !trigger) return false;
  const willOpen = panel.hidden;
  closeHeaderPopovers(willOpen ? panelId : null);
  if (!willOpen) {
    panel.hidden = true;
    syncPopBtn(trigger, panelId, false);
    return false;
  }
  runWithOverlaysCss(() => {
    if (onOpen) onOpen();
    panel.hidden = false;
    syncPopBtn(trigger, panelId, true, true);
  }, ensureAlertCardCss);
  return true;
}
if (typeof document !== "undefined") document.addEventListener("click", e => {
  if (!HEADER_POPOVERS.some(p => e.target.closest(p.wrap))) closeHeaderPopovers();
});
function showPrayerNotification(title, options) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return false;
  if ("serviceWorker" in navigator && typeof navigator.serviceWorker.getRegistration === "function") {
    navigator.serviceWorker.getRegistration().then(reg => (reg?.active && typeof reg.showNotification === "function" ? reg.showNotification(title, options) : new Notification(title, options)))
      .catch(() => { try { new Notification(title, options); } catch {} });
    return true;
  }
  try { new Notification(title, options); return true; } catch { return false; }
}
const syncAlertPrefsUI = () => lazyHooks.syncAlertPrefsUI?.();
function syncNotifBtn() {
  if (typeof lazyHooks.syncNotifBtnFull === "function") return lazyHooks.syncNotifBtnFull();
  const btn = $("#notifBtn"), icon = $("#notifIcon");
  if (!btn) return;
  btn.hidden = false;
  const alertsEnabled = normalizeAlertPrefs(state.alertPrefs).enabled !== false;
  const perm = (typeof window !== "undefined" && ("Notification" in window)) ? Notification.permission : "";
  let iconName = "notifications", label = "تفعيل الإشعارات";
  if (perm === "denied") { iconName = "notifications_off"; label = "الإشعارات محظورة — افتح إعدادات الإشعارات"; }
  else if (!alertsEnabled) { iconName = "notifications_off"; label = "الإشعارات معطّلة — اضغط للتفعيل"; }
  else if (perm === "granted") { iconName = "notifications_active"; label = "إدارة الإشعارات"; }
  if (icon) setSvgIcon(icon, iconName);
  const canExpand = alertsEnabled && perm === "granted", panel = $("#notifPopover");
  btn.classList.toggle("active", canExpand);
  btn.setAttribute("aria-label", label);
  btn.title = label;
  syncPopBtn(btn, "notifPopover", Boolean(canExpand && panel && !panel.hidden), canExpand);
}
async function handleNotifBtnClick(e) { return (await loadNotifUiModule()).handleNotifBtnClick(e); }

const adhanBannerCloseBtnEl = $("#adhanBannerCloseBtn");
if (adhanBannerCloseBtnEl) adhanBannerCloseBtnEl.onclick = () => stopAdhanPlayback();
const adhanBannerPlayBtnEl = $("#adhanBannerPlayBtn");
if (adhanBannerPlayBtnEl) adhanBannerPlayBtnEl.onclick = () => handleAdhanBannerPlayClick(adhanBannerPlayBtnEl);
if ("serviceWorker" in navigator && typeof navigator.serviceWorker.addEventListener === "function") {
  navigator.serviceWorker.addEventListener("message", e => {
    const d = e?.data;
    if (d?.type === "PLAY_ADHAN") handlePlayAdhanTrigger(d.prayerId || "", d.stationName || "");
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
      handlePlayAdhanTrigger(prayerId, "");
    }, 0);
  } catch {}
})();
if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;
if ($("#notifCloseBtn")) $("#notifCloseBtn").onclick = e => {
  e.stopPropagation();
  closeHeaderPopovers();
  if ($("#notifBtn")) $("#notifBtn").focus();
};

/* Hijri Date Utilities */
function applyHijriMonthsTable(payload) {
  if (!isPlainRecord(payload)) {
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
  if (isPlainRecord(payload.years)) {
    for (const [yearKey, arr] of Object.entries(payload.years)) {
      if (!/^\d{3,4}$/.test(yearKey) || !Array.isArray(arr) || arr.length !== 12) continue;
      if (!arr.every(v => v === 29 || v === 30)) continue;
      const y = Number.parseInt(yearKey, 10);
      for (let i = 0; i < 12; i++) assignLen(y, i + 1, arr[i]);
    }
  }
  if (isPlainRecord(payload.monthLengths)) {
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
  const ascii = normalizeUiDigits(raw ?? "").replace(/[^\d]/g, "");
  if (!ascii) return NaN;
  return Number.parseInt(ascii, 10);
}

function createIntlUmmAlQuraEngine() {
  const MEAN_LUNAR_MONTH = 29.530588853, REF_YEAR = 1448, REF_UTC_DAY = Math.floor(Date.UTC(2026, 5, 16) / 86400000);
  const monthStartCache = new Map(), monthLenCache = new Map(), utcDayCache = new Map();
  let initialized = false, formatter = null, supportedFlag = false;
  function formatUtcDayRaw(utcDay) {
    if (!formatter) return null;
    try {
      const parts = formatter.formatToParts(new Date(utcDay * 86400000 + 43200000));
      let year = NaN, month = NaN, day = NaN;
      for (const p of parts) {
        if (p.type === "year") year = parseIntlDigits(p.value);
        else if (p.type === "month") month = parseIntlDigits(p.value);
        else if (p.type === "day") day = parseIntlDigits(p.value);
      }
      return (Number.isInteger(year) && year >= 1300 && year <= 1600 && Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(day) && day >= 1 && day <= 30) ? { year, month, day } : null;
    } catch { return null; }
  }
  function ensureInitialized() {
    if (initialized) return;
    initialized = true;
    try {
      if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
        const c = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
        if (c.resolvedOptions?.().calendar === "islamic-umalqura" && typeof c.formatToParts === "function") formatter = c;
      }
    } catch { formatter = null; }
    const probeUtcDay = Math.floor(Date.UTC(2026, 11, 10) / 86400000);
    const probe = formatUtcDayRaw(probeUtcDay);
    if (probe) utcDayCache.set(probeUtcDay, probe);
    supportedFlag = Boolean(probe);
  }
  function formatUtcDay(utcDay) {
    ensureInitialized();
    if (!supportedFlag) return null;
    if (utcDayCache.has(utcDay)) return utcDayCache.get(utcDay);
    const res = formatUtcDayRaw(utcDay);
    if (utcDayCache.size >= 256) utcDayCache.clear();
    utcDayCache.set(utcDay, res);
    return res;
  }
  function fromGregorian(gy, gm, gd) {
    ensureInitialized();
    return supportedFlag ? formatUtcDay(Math.floor(Date.UTC(gy, gm - 1, gd) / 86400000)) : null;
  }
  function getMonthStartUtcDay(y, m) {
    ensureInitialized();
    if (!supportedFlag || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
    const key = `${y}-${m}`;
    if (monthStartCache.has(key)) return monthStartCache.get(key);
    let cur = Math.round(REF_UTC_DAY + ((y - REF_YEAR) * 12 + (m - 1)) * MEAN_LUNAR_MONTH);
    for (let step = 0; step < 40; step++) {
      const h = formatUtcDay(cur);
      if (!h) { monthStartCache.set(key, null); return null; }
      if (h.year === y && h.month === m) {
        if (h.day === 1) { monthStartCache.set(key, cur); return cur; }
        cur -= (h.day - 1);
        continue;
      }
      let jump = Math.round((y - h.year) * 354.367 + (m - h.month) * MEAN_LUNAR_MONTH + (1 - h.day));
      if (jump === 0) jump = (h.year < y || (h.year === y && h.month < m)) ? 1 : -1;
      cur += jump;
    }
    monthStartCache.set(key, null);
    return null;
  }
  function getMonthLength(y, m) {
    ensureInitialized();
    if (!supportedFlag || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
    const key = `${y}-${m}`;
    if (monthLenCache.has(key)) return monthLenCache.get(key);
    const startUtcDay = getMonthStartUtcDay(y, m);
    if (startUtcDay === null) return null;
    const day30 = formatUtcDay(startUtcDay + 29);
    if (!day30) return null;
    const len = (day30.year === y && day30.month === m && day30.day === 30) ? 30 : 29;
    monthLenCache.set(key, len);
    const nextKey = `${m === 12 ? y + 1 : y}-${m === 12 ? 1 : m + 1}`;
    if (!monthStartCache.has(nextKey)) monthStartCache.set(nextKey, startUtcDay + len);
    return len;
  }
  return {
    get supported() { ensureInitialized(); return supportedFlag; },
    get engine() { ensureInitialized(); return supportedFlag ? "islamic-umalqura" : "tabular"; },
    fromGregorian, getMonthStartUtcDay, getMonthLength,
    clearCaches() { monthStartCache.clear(); monthLenCache.clear(); utcDayCache.clear(); }
  };
}

const HIJRI_INTL = createIntlUmmAlQuraEngine();
Object.defineProperty(HIJRI_CONFIG, "calendarEngine", {
  get() {
    return HIJRI_INTL.engine;
  },
  enumerable: true,
  configurable: true
});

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

function getActiveTimeZone() {
  return (state.location && typeof state.location.tz === "string")
    ? state.location.tz.trim()
    : "";
}

function getSharedSunsetBoundaries(now = new Date()) {
  const calcSettings = state.calcSettings || DEFAULT_CALC_SETTINGS;
  return getSunsetBoundaries(now, state.coords, calcSettings, getActiveTimeZone());
}

function getHijriOffset() {
  return Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
}

function getSunsetRollover(now = new Date()) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const baseTimes = typeof coreHooks.getCachedBaseTimes === "function"
    ? coreHooks.getCachedBaseTimes(ref)?.baseTimes
    : (typeof coreHooks.getBaseTimes === "function"
      ? coreHooks.getBaseTimes(ref)
      : getSharedSunsetBoundaries(ref));
  const boundary = pickValidSunset(baseTimes);
  if (boundary && ref >= boundary) return 1;
  const prevBoundary = baseTimes && isValidDateObj(baseTimes.prevSunset) ? baseTimes.prevSunset : null;
  if (prevBoundary && ref < prevBoundary) return -1;
  return 0;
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
  const phaseCtx = resolveIslamicDayContext({ now: ref, pt, prevPt, nextPt, timeZone: activeTz });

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

  const offset = getHijriOffset();
  const autoHijri = computeAutoHijriDate(ref, rollover, activeTz);
  const hijriDate = autoHijri
    ? addHijriDays(autoHijri, offset)
    : (state.hijri || null);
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

function hijriToGregorian(y, m, d, now = new Date(), hijriOffsetOverride = null) {
  const effectiveOffset = Number.isInteger(hijriOffsetOverride) ? hijriOffsetOverride : getHijriOffset();
  if (HIJRI_INTL.supported) {
    const startUtcDay = HIJRI_INTL.getMonthStartUtcDay(y, m);
    if (startUtcDay !== null) {
      return utcDayToLocalDate(startUtcDay + (d - 1) - effectiveOffset);
    }
  }
  const dayOffset = diffHijriDays(state.hijri, { year: y, month: m, day: d });
  const afterSunset = getSunsetRollover(now);
  const offsetDelta = Number.isInteger(hijriOffsetOverride) ? (getHijriOffset() - effectiveOffset) : 0;
  const shifted = TzDate.shiftCivilDate(TzDate.getCivilDate(now, getActiveTimeZone()), afterSunset + dayOffset + offsetDelta);
  return new Date(shifted.year, shifted.month - 1, shifted.day);
}

function getHijriDateKey(h = state.hijri) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${String(h.year).padStart(4, "0")}-${String(h.month).padStart(2, "0")}-${String(h.day).padStart(2, "0")}`;
}

const ISO_DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDateKeyParts(dateKey) {
  const m = ISO_DATE_KEY_RE.exec(String(dateKey || ""));
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function parseHijriDateKey(dateKey) {
  const parts = parseIsoDateKeyParts(dateKey);
  if (!parts || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 30) return null;
  return parts;
}

function isLegacyGregorianDateKey(dateKey) {
  const parts = parseIsoDateKeyParts(dateKey);
  return Boolean(parts && parts.year >= 1900 && parts.month >= 1 && parts.month <= 12 && parts.day >= 1 && parts.day <= 31);
}

function isValidHijriDateKey(dateKey) {
  const h = parseHijriDateKey(dateKey);
  if (!h || h.year < 1300 || h.year >= 1900) return false;
  const maxDay = monthLen(h.year, h.month);
  return h.day >= 1 && h.day <= maxDay;
}

function addHijriDateKeyDays(hijriOrKey, delta) {
  const h = typeof hijriOrKey === "string" ? parseHijriDateKey(hijriOrKey) : hijriOrKey;
  if (!h) return "";
  return getHijriDateKey(addHijriDays(h, delta));
}

function gregorianKeyToHijriKey(gregKey, offset = null) {
  const parts = parseIsoDateKeyParts(gregKey);
  if (!parts || parts.year < 1900 || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) return "";
  const { year: gy, month: gm, day: gd } = parts;
  let baseHijri = null;
  if (HIJRI_INTL.supported) {
    baseHijri = HIJRI_INTL.fromGregorian(gy, gm, gd);
  }
  if (!baseHijri && HIJRI_CONFIG.anchorGregorian && HIJRI_CONFIG.anchorHijri) {
    const anchor = parseIsoDateKeyParts(HIJRI_CONFIG.anchorGregorian);
    if (anchor) {
      const diff = Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(anchor.year, anchor.month - 1, anchor.day)) / 86400000);
      baseHijri = addHijriDays(HIJRI_CONFIG.anchorHijri, diff);
    }
  }
  if (!baseHijri) return "";
  const effOffset = Number.isInteger(offset) ? offset : getHijriOffset();
  return getHijriDateKey(effOffset ? addHijriDays(baseHijri, effOffset) : baseHijri);
}

function resolveHijriDate(now) {
  const offset = getHijriOffset();
  if (isValidDateObj(now)) {
    return addHijriDays(computeAutoHijriDate(now), offset);
  }
  if (state.hijri && state.hijri.year) {
    return state.hijri;
  }
  return addHijriDays(computeAutoHijriDate(new Date()), offset);
}

/* Progress Store */
function _fallbackReadWorshipHistory() {
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") {
    state.worshipHistory = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true });
  }
  return state.worshipHistory;
}
function _fallbackGetItemProgress(dateKey, itemId) {
  const key = (typeof dateKey === "string" && dateKey) || getIslamicDayKey();
  const canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return { done: false, steps: [] };
  const st = _fallbackReadWorshipHistory()[key]?.stations;
  const rec = st?.[canonId] || (canonId !== itemId ? st?.[itemId] : null);
  return !rec ? { done: false, steps: [] } : rec === true ? { done: true, steps: [] } : { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}
function _fallbackWriteStation(key, canonId, val, now) {
  const h = _fallbackReadWorshipHistory();
  if (!val) { if (h[key]?.stations) delete h[key].stations[canonId]; }
  else { ((h[key] ||= { stations: {}, dhikrTotal: 0, tasbihSessions: 0 }).stations ||= {})[canonId] = val; }
  loadWorshipHistoryModule().then(m => m.syncStationToWorshipHistory(key, canonId, val, now)).catch(() => {});
}
function _fallbackSetStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const key = (typeof dateKey === "string" && dateKey) || getIslamicDayKey(now), canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return { done: false, steps: [], justCompleted: false };
  const prev = _fallbackGetItemProgress(key, canonId);
  const s = new Set(prev.done && !prev.steps.length ? Array.from({ length: totalSteps }, (_, i) => i) : prev.steps);
  checked ? s.add(stepIndex) : s.delete(stepIndex);
  const steps = Array.from(s).filter(n => n >= 0 && n < totalSteps).sort((a, b) => a - b);
  const done = totalSteps > 0 && steps.length >= totalSteps;
  _fallbackWriteStation(key, canonId, (!done && !steps.length) ? null : { done, steps }, now);
  return { done, steps, justCompleted: !prev.done && done };
}
function _fallbackToggleItemCompleteAll(dateKey, itemId, totalSteps, now) {
  const key = (typeof dateKey === "string" && dateKey) || getIslamicDayKey(now), canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return { done: false, steps: [] };
  if (_fallbackGetItemProgress(key, canonId).done) { _fallbackWriteStation(key, canonId, null, now); return { done: false, steps: [] }; }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  _fallbackWriteStation(key, canonId, { done: true, steps }, now);
  return { done: true, steps };
}
const loadProgressStore = now => typeof coreHooks.loadProgressStore === "function" ? coreHooks.loadProgressStore(now) : _fallbackReadWorshipHistory();
const getItemProgress = (d, id) => typeof coreHooks.getItemProgress === "function" ? coreHooks.getItemProgress(d, id) : _fallbackGetItemProgress(d, id);
const setStepChecked = (...a) => typeof coreHooks.setStepChecked === "function" ? coreHooks.setStepChecked(...a) : _fallbackSetStepChecked(...a);
const toggleItemCompleteAll = (...a) => typeof coreHooks.toggleItemCompleteAll === "function" ? coreHooks.toggleItemCompleteAll(...a) : _fallbackToggleItemCompleteAll(...a);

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

/* Worship Log */
function getIslamicDayKey(now) {
  const h = resolveHijriDate(now);
  const hk = h ? getHijriDateKey(h) : "";
  if (hk) return hk;
  const ref = isValidDateObj(now) ? now : new Date();
  return getIslamicDayContext(ref).islamicDayKey;
}

const loadWorshipHistory = now => typeof coreHooks.loadWorshipHistory === "function" ? coreHooks.loadWorshipHistory(now) : (state.worshipHistory = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true }));
const saveWorshipHistory = (...a) => coreHooks.saveWorshipHistory?.(...a);
const flushWorshipHistorySave = (...a) => coreHooks.flushWorshipHistorySave ? coreHooks.flushWorshipHistorySave(...a) : false;
const flushPendingTasbihPersistence = (...a) => coreHooks.flushPendingTasbihPersistence ? coreHooks.flushPendingTasbihPersistence(...a) : false;
const pruneWorshipHistory = (...a) => coreHooks.pruneWorshipHistory ? coreHooks.pruneWorshipHistory(...a) : {};
const computeWorshipStreaks = (...a) => coreHooks.computeWorshipStreaks ? coreHooks.computeWorshipStreaks(...a) : { currentStreak: 0, commitmentDays: 0, longestStreak: 0, todayCompletedPrayers: 0, todayAllObligatory: false, todayExcused: false, todayDhikrTotal: 0, todayTasbihSessions: 0 };
const resetWorshipHistory = (...a) => coreHooks.resetWorshipHistory?.(...a);
const syncStationToWorshipHistory = (...a) => coreHooks.syncStationToWorshipHistory?.(...a);
const recordWorshipDhikr = (...a) => coreHooks.recordWorshipDhikr?.(...a);
const isWorshipDayExcused = (...a) => coreHooks.isWorshipDayExcused ? coreHooks.isWorshipDayExcused(...a) : false;
const setWorshipDayExcused = (...a) => coreHooks.setWorshipDayExcused?.(...a);
const setExcusedPauseActive = (...a) => coreHooks.setExcusedPauseActive ? coreHooks.setExcusedPauseActive(...a) : false;
const shiftHijriWorshipHistoryKeys = (h, d) => coreHooks.shiftHijriWorshipHistoryKeys ? coreHooks.shiftHijriWorshipHistoryKeys(h, d) : h;
const shiftQadaLedgerDates = (l, d) => coreHooks.shiftQadaLedgerDates ? coreHooks.shiftQadaLedgerDates(l, d) : l;
const rehydrateWorshipHistoryInPlace = () => typeof coreHooks.rehydrateWorshipHistoryInPlace === "function" ? coreHooks.rehydrateWorshipHistoryInPlace() : (state.worshipHistory = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true }));

/* Hijri Offset */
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
  const afterSunset = rolloverOverride === -1 || rolloverOverride === 0 || rolloverOverride === 1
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
        } else if (isPlainRecord(parsed)) {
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
  const dateText = formatHijriDateAr(state.hijri);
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
      ? `التاريخ الهجري — إزاحة ${state.hijriOffset > 0 ? "+" : "−"}${formatArCount(Math.abs(state.hijriOffset), { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })}`
      : "التاريخ الهجري — افتراضي";
    btn.setAttribute("aria-label", buildAccessibleButtonLabel(visibleParts, contextSuffix));
  }
}

function formatHijriDateAr(h) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year}`;
}

function applyHijriDateUpdatePreservingSelection(nextHijri) {
  const prevHijri = state.hijri;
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
}

async function loadHijriMonthsTable() {
  try {
    const forceRefresh = Boolean(coreHooks.isManifestFileStale?.("hijri_months.json"));
    const res = forceRefresh
      ? await fetch("./data/hijri_months.json", { cache: "reload" })
      : await fetch("./data/hijri_months.json");
    if (!res.ok) return false;
    const payload = await res.json();
    const result = applyHijriMonthsTable(payload);
    coreHooks.recordManifestFileHash?.("hijri_months.json");
    if (result.changed && !HIJRI_INTL.supported && state.hijri) {
      const nextHijri = addHijriDays(computeAutoHijriDate(), state.hijriOffset);
      applyHijriDateUpdatePreservingSelection(nextHijri);
      dayMatchCache.clear();
      syncHijriDisplay();
      renderCalendar();
      renderDayOccasions();
      refreshCalendarTools();
    }
    return result.applied;
  } catch {
    return false;
  }
}

const hijriOffsetBtnEl = $("#hijriOffsetBtn");
if (hijriOffsetBtnEl) {
  hijriOffsetBtnEl.onclick = e => {
    e.stopPropagation();
    openHijriAdjustModal(hijriOffsetBtnEl);
  };
  bindModalWarmup(hijriOffsetBtnEl, "hijri");
}

function setHijriOffset(offset) {
  const prevOffset = getHijriOffset();
  const nextOffset = normalizeHijriOffset(offset);
  const delta = nextOffset - prevOffset;
  state.hijriOffset = nextOffset;
  try {
    localStorage.setItem(HIJRI_OFFSET_KEY, String(nextOffset));
    localStorage.removeItem(LEGACY_HIJRI_OVERRIDE_KEY);
  } catch {}
  notifyBackupDataChanged();
  state.hijri = addHijriDays(computeAutoHijriDate(), nextOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  state.trackerSelectedDateKey = null;
  // Re-key canonical Hijri-keyed worshipHistory store by delta so historical streaks and today's completions remain aligned
  flushWorshipHistorySave();
  if (delta !== 0) {
    if (state.worshipHistory) {
      state.worshipHistory = shiftHijriWorshipHistoryKeys(state.worshipHistory, delta);
      saveWorshipHistory(undefined, { forcePrune: true });
    }
    try {
      const parsedQada = readLocalStorageJson(QADA_LEDGER_KEY, null, { plainObject: true });
      const sourceLedger = parsedQada
        ? normalizeQadaLedger(parsedQada)
        : (state.qadaLedger ? normalizeQadaLedger(state.qadaLedger) : null);
      if (sourceLedger && (sourceLedger.lastReconciledDate || (Array.isArray(sourceLedger.reconciledDates) && sourceLedger.reconciledDates.length > 0))) {
        const shiftedLedger = shiftQadaLedgerDates(sourceLedger, delta);
        state.qadaLedger = shiftedLedger;
        localStorage.setItem(QADA_LEDGER_KEY, JSON.stringify(shiftedLedger));
      }
    } catch {}
  } else {
    loadWorshipHistory();
  }
  invalidateWorshipCache();
  dayMatchCache.clear();
  lazyHooks.clearMonthlyTimetableCache?.();
  syncHijriDisplay();
  renderWorshipTimes();
  triggerBackgroundAlertSync({ force: true });
  syncTabsAfterHijriChange({ includeTimes: false, allowUndefinedCalendar: false });
  if (state.activeModal?.isMonthlyTimetable) {
    lazyHooks.renderMonthlyTimetableBody?.();
  }
  const msg = nextOffset === 0
    ? "تمت إعادة التاريخ الهجري إلى الوضع الافتراضي"
    : `تم تعديل التاريخ الهجري (${formatHijriOffsetTag(nextOffset)})`;
  toast(msg);
  announceStatus(msg);
}

function syncTabsAfterHijriChange({ includeTimes = false, allowUndefinedCalendar = false } = {}) {
  if (!state.dirtyTabs || typeof state.dirtyTabs !== "object") state.dirtyTabs = {};
  if (!state.renderedTabs || typeof state.renderedTabs !== "object") state.renderedTabs = {};
  const activeTab = state.activeTab;
  if (activeTab === "calendar" || (allowUndefinedCalendar && activeTab === undefined)) {
    renderCalendar();
    renderDayOccasions();
    refreshCalendarTools();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (activeTab === "tracker") {
    renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }
  if (includeTimes && activeTab === "times") {
    renderWorshipTimes();
  }
  if (activeTab === "library") {
    renderLibraryTab();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  } else {
    state.dirtyTabs.library = true;
  }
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
  applyHijriDateUpdatePreservingSelection(nextHijri);
  invalidateWorshipCache();
  dayMatchCache.clear();
  lazyHooks.clearMonthlyTimetableCache?.();
  syncHijriDisplay();
  loadProgressStore();

  syncTabsAfterHijriChange({ includeTimes: true, allowUndefinedCalendar: true });
  if (state.activeModal?.isMonthlyTimetable) {
    lazyHooks.renderMonthlyTimetableBody?.();
  }
  if (state.activeTab !== "times") {
    triggerBackgroundAlertSync({ now, force: true });
  }

  return true;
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

function buildLocationPayload(loc) {
  return {
    lat: Number(loc.lat),
    lng: Number(loc.lng),
    cityAr: loc.cityAr || "",
    countryAr: loc.countryAr || "",
    tz: typeof loc.tz === "string" ? loc.tz.trim() : "",
    source: loc.source || "default"
  };
}

function writeUnifiedLocationSettings(partial) {
  if (typeof localStorage === "undefined") return null;
  const existing = readLocalStorageJson(LOCATION_SETTINGS_KEY, {}, { plainObject: true });
  const next = {
    version: 1,
    ...existing,
    ...partial
  };
  try {
    localStorage.setItem(LOCATION_SETTINGS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

function persistLocation(loc) {
  const payload = buildLocationPayload(loc);
  try {
    const serialized = JSON.stringify(payload);
    localStorage.setItem(LOCATION_STORAGE_KEY, serialized);
    localStorage.setItem(LEGACY_COORDS_KEY, serialized);
    localStorage.setItem(LEGACY_COORDS_SOURCE_KEY, payload.source);
  } catch {}
  const unifiedPatch = {
    ...payload,
    onlineGeocodingEnabled: typeof state.onlineGeocodingEnabled === "boolean"
      ? state.onlineGeocodingEnabled
      : true
  };
  if (state.calcSettings && typeof state.calcSettings === "object") {
    unifiedPatch.method = state.calcSettings.method || "Jafari";
    unifiedPatch.customAngles = state.calcSettings.customAngles || { fajr: 16, maghrib: 4.5, isha: 14 };
    unifiedPatch.highLatitudeRule = state.calcSettings.highLatitudeRule || "recommended";
    unifiedPatch.madhab = state.calcSettings.madhab || "Shafi";
    if (state.calcSettings.adjustments) unifiedPatch.adjustments = state.calcSettings.adjustments;
  }
  writeUnifiedLocationSettings(unifiedPatch);
  notifyBackupDataChanged();
}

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

  syncNotifBtn();

  if (state.locationDialogOpen && !$("#modalRoot").hidden) {
    lazyHooks.syncLocationDialogUI?.(loc, pillText);
  }

  if (state.qiblaDialogOpen && !$("#modalRoot").hidden) {
    refreshQiblaLocationUI();
  }
}

function migrateLegacyLocationIfNeeded() {
  if (!state.locationNeedsMigration || !state.cities.length) return false;
  const prevTz = state.location.tz || "";
  const nearest = typeof lazyHooks.findNearestCity === "function"
    ? lazyHooks.findNearestCity(state.location.lat, state.location.lng, state.cities)
    : null;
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
  if (state.location.tz && state.location.tz !== prevTz) {
    invalidateWorshipCache();
    renderWorshipTimes();
  }
  return true;
}

const TIME_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: true });
const TIME_FMT_CACHE = new Map();
const TIME_SEC_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
const TIME_SEC_FMT_CACHE = new Map();
function getClockFormatter(timeZone, withSeconds = false) {
  const fallback = withSeconds ? TIME_SEC_FMT : TIME_FMT;
  const cache = withSeconds ? TIME_SEC_FMT_CACHE : TIME_FMT_CACHE;
  const tz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (!tz) return fallback;
  if (cache.has(tz)) return cache.get(tz);
  try {
    const opts = { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: tz };
    if (withSeconds) opts.second = "2-digit";
    const fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", opts);
    cache.set(tz, fmt);
    return fmt;
  } catch {
    cache.set(tz, fallback);
    return fallback;
  }
}
function formatClockTime(d, tzOverride, withSeconds = false) {
  if (!d || isNaN(d.getTime())) return withSeconds ? "--:--:--" : "--:--";
  const tz = tzOverride !== undefined ? tzOverride : getActiveTimeZone();
  return getClockFormatter(tz, withSeconds).format(d);
}
function fmtTime(d, tzOverride) {
  return formatClockTime(d, tzOverride, false);
}
function fmtTimeWithSeconds(d, tzOverride) {
  return formatClockTime(d, tzOverride, true);
}
function fmtCountdown(ms) {
  const pos = ms > 0 ? ms : ms + 86400000;
  const hh = String(Math.floor(pos / 3600000)).padStart(2, "0");
  const mm = String(Math.floor((pos % 3600000) / 60000)).padStart(2, "0");
  const ss = String(Math.floor((pos % 60000) / 1000)).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

const CALC_METHOD_LABELS = Object.freeze({
  Jafari: { labelAr: "الجعفري (الافتراضي)", shortAr: "الجعفري" },
  Tehran: { labelAr: "معهد الجيوفيزياء بطهران", shortAr: "طهران" },
  MuslimWorldLeague: { labelAr: "رابطة العالم الإسلامي", shortAr: "رابطة العالم الإسلامي" },
  Egyptian: { labelAr: "الهيئة المصرية العامة للمساحة", shortAr: "الهيئة المصرية" },
  Karachi: { labelAr: "جامعة العلوم الإسلامية بكراتشي", shortAr: "كراتشي" },
  UmmAlQura: { labelAr: "أم القرى (مكة المكرمة)", shortAr: "أم القرى" },
  Dubai: { labelAr: "دبي", shortAr: "دبي" },
  MoonsightingCommittee: { labelAr: "لجنة رؤية الهلال", shortAr: "لجنة رؤية الهلال" },
  NorthAmerica: { labelAr: "أمريكا الشمالية (ISNA)", shortAr: "أمريكا الشمالية (ISNA)" },
  Kuwait: { labelAr: "الكويت", shortAr: "الكويت" },
  Qatar: { labelAr: "قطر", shortAr: "قطر" },
  Singapore: { labelAr: "سنغافورة", shortAr: "سنغافورة" },
  Turkey: { labelAr: "رئاسة الشؤون الدينية التركية", shortAr: "تركيا" },
  Other: { labelAr: "مخصص (زوايا مخصصة)", shortAr: "مخصص" }
});
const CALC_METHODS = CALC_METHOD_IDS.map(id => ({ id, ...CALC_METHOD_LABELS[id] }));

function readCalcSettings() {
  if (typeof localStorage === "undefined") return cloneDefaultCalcSettings();
  const parsedUnified = readLocalStorageJson(LOCATION_SETTINGS_KEY, null, { plainObject: true });
  if (parsedUnified && typeof parsedUnified.method === "string") {
    return normalizeCalcSettings(parsedUnified);
  }
  const parsed = readLocalStorageJson(CALC_SETTINGS_KEY, null);
  return parsed ? normalizeCalcSettings(parsed) : cloneDefaultCalcSettings();
}

function persistCalcSettings(settings) {
  const normalized = normalizeCalcSettings(settings);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CALC_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {}
    const locPatch = state.location && typeof state.location === "object"
      ? buildLocationPayload(state.location)
      : {};
    const unifiedPatch = {
      ...locPatch,
      method: normalized.method,
      customAngles: normalized.customAngles,
      highLatitudeRule: normalized.highLatitudeRule,
      madhab: normalized.madhab,
      adjustments: normalized.adjustments
    };
    if (typeof state.onlineGeocodingEnabled === "boolean") {
      unifiedPatch.onlineGeocodingEnabled = state.onlineGeocodingEnabled;
    }
    writeUnifiedLocationSettings(unifiedPatch);
  }
  notifyBackupDataChanged();
  return normalized;
}

function getCalcMethodMeta(methodId) {
  return CALC_METHODS.find(m => m.id === methodId) || CALC_METHODS[0];
}

const getCalcSettingsKey = serializeCalcSettingsKey;

const isPublishablePractice = it => typeof coreHooks.isPublishablePractice === "function" ? coreHooks.isPublishablePractice(it) : Boolean(it && it.entry_kind === "practice" && it.content_status === "complete" && it.schedule_mode !== "excluded" && it.canonical_id == null);
function resolveCanonicalItem(itemOrId) {
  if (itemOrId == null) return null;
  let current = typeof itemOrId === "object" ? itemOrId : (state.dataById instanceof Map ? state.dataById.get(Number(itemOrId)) : null);
  if (!current) return typeof itemOrId === "object" ? itemOrId : null;
  const visited = new Set();
  while (current && current.canonical_id != null) {
    const cid = Number(current.canonical_id);
    if (!Number.isInteger(cid) || visited.has(cid)) break;
    visited.add(cid);
    const target = state.dataById instanceof Map ? state.dataById.get(cid) : (Array.isArray(state.data) ? state.data.find(x => x && Number(x.id) === cid) : null);
    if (!target) break;
    current = target;
  }
  return current;
}
function resolveCanonicalItemId(itemId) {
  if (typeof itemId === "string") {
    const m = /^m-(\d+)$/.exec(itemId);
    if (m) {
      const r = resolveCanonicalItem(Number(m[1]));
      if (r && Number.isInteger(Number(r.id))) return "m-" + Number(r.id);
    }
    return itemId;
  }
  const num = Number(itemId);
  if (Number.isInteger(num) && num > 0) {
    const r = resolveCanonicalItem(num);
    if (r && Number.isInteger(Number(r.id))) return Number(r.id);
  }
  return itemId;
}
const isPendingTextPractice = it => typeof coreHooks.isPendingTextPractice === "function" ? coreHooks.isPendingTextPractice(it) : Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text");
const comparePendingOrder = (a, b) => (isPendingTextPractice(a) ? 1 : 0) - (isPendingTextPractice(b) ? 1 : 0);
const isStructuralNote = it => Boolean(it && it.entry_kind === "structural_note");
const isReferenceNote = it => Boolean(it && it.entry_kind === "reference_note");
const isDiscoverableEntry = it => typeof coreHooks.isDiscoverableEntry === "function" ? coreHooks.isDiscoverableEntry(it) : Boolean(isPublishablePractice(it) || (isReferenceNote(it) && it.content_status === "complete" && it.canonical_id == null));
const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;
const hasValidArabicString = text => typeof text === "string" && ARABIC_LETTER_RE.test(text.trim());
const hasArabicText = it => Boolean(it && hasValidArabicString(it.arabic_text));
const CANONICAL_SHELF_ORDER = ["الزيارات", "أدعية الآلام والأسقام", "الأحراز والعوذات", "أدعية الحوائج والفرج", "الصلوات المستحبة", "المناجاة", "خواص السور والآيات", "الصلوات على المعصومين", "آداب وأدعية الموت", "الأدعية المأثورة"];
const getCanonicalShelf = it => typeof coreHooks.getCanonicalShelf === "function" ? coreHooks.getCanonicalShelf(it) : (it?.main?.trim() || it?.type?.trim() || "الأدعية المأثورة");
const isOtherDeedsItem = it => typeof coreHooks.isOtherDeedsItem === "function" ? coreHooks.isOtherDeedsItem(it) : false;
const getTemporalBadgeLabel = it => typeof coreHooks.getTemporalBadgeLabel === "function" ? coreHooks.getTemporalBadgeLabel(it) : "";

/* Calc Settings */
function resetCalcHubGuard() {
  sharedRefs.activeCalcHubGuard = null;
}

function applyCalcSettingsUpdate(nextSettings, options = {}) {
  const normalized = persistCalcSettings(nextSettings);
  state.calcSettings = normalized;
  syncSettingsCalcSummary();

  invalidateWorshipCache();
  dayMatchCache.clear();

  if (!safeGetStorageItem(LEGACY_HIJRI_OVERRIDE_KEY)) {
    loadHijriDate();
  }

  loadProgressStore();
  renderWorshipTimes();
  if (state.renderedTabs.tracker) {
    renderTrackerTab();
  } else {
    state.dirtyTabs.tracker = true;
  }
  triggerBackgroundAlertSync({ force: true });
  renderCalendar();
  renderDayOccasions();
  refreshCalendarTools();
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

/* Search Bridges */
function scheduleIdleWork(fn, timeoutMs = 1500) {
  if (typeof fn !== "function") return null;
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(deadline => fn(deadline), { timeout: timeoutMs });
    return () => {
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(id);
    };
  }
  const timerId = setTimeout(() => fn({ didTimeout: true, timeRemaining: () => 0 }), 32);
  return () => clearTimeout(timerId);
}

const normArSearch = s => typeof coreHooks.normArSearch === "function" ? coreHooks.normArSearch(s) : (normAr(s) ? normAr(s).toLowerCase().replace(/\s+/g, " ").trim() : "");
const getItemTemporalCategory = (...a) => coreHooks.getItemTemporalCategory ? coreHooks.getItemTemporalCategory(...a) : "anytime";
const getItemTemporalLabel = (...a) => coreHooks.getItemTemporalLabel ? coreHooks.getItemTemporalLabel(...a) : "مطلق";
const getItemSearchFields = (...a) => coreHooks.getItemSearchFields ? coreHooks.getItemSearchFields(...a) : null;
const computeItemSearchFields = (...a) => coreHooks.computeItemSearchFields ? coreHooks.computeItemSearchFields(...a) : null;
const precomputeNormFields = (...a) => coreHooks.precomputeNormFields?.(...a);
const precomputeSearchFields = (...a) => coreHooks.precomputeSearchFields?.(...a);
const matchesAllTokens = (t, toks) => typeof coreHooks.matchesAllTokens === "function" ? coreHooks.matchesAllTokens(t, toks) : toks.every(x => t.includes(x));
const titleMatchRank = (...a) => coreHooks.titleMatchRank ? coreHooks.titleMatchRank(...a) : 0;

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

/* Accordion & Modal Checklist Builders */
const itemDetailCache = new Map();
const bodySearchIndexCache = new Map();

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  if (!it || isStructuralNote(it) || isReferenceNote(it)) return 0;
  const cached = itemDetailCache.get(it.id);
  const merged = cached ? { ...it, ...cached } : it;
  const g = merged.guide || {};
  let count = 2;
  if (typeof merged.fadila === "string" && merged.fadila.trim()) count += 1;
  const wakingText = typeof g.waking === "string" ? g.waking.trim() : "";
  if (wakingText && wakingText !== "النهوض بسكينة وطمأنينة، وتنظيف الفم (بالسواك أو المضمضة)، واستحضار الخشوع والتفرغ للعبادة.") count += 1;
  const closingText = typeof g.closing === "string" ? g.closing.trim() : "";
  if (closingText && closingText !== "الختام بالصلاة على محمد وآل محمد، ثم سجدة الشكر أو الدعاء بالقبول وقضاء الحوائج وتعجيل الفرج.") count += 1;
  if (merged.after_ziyarah) count += 1;
  if (shouldIncludeWuduForItem(it)) count += 1;
  return count;
}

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
  const stickyBar = $("#stickyClockBar");
  const readerFab = $("#readerTasbihFab");
  const readerTopBtn = $("#readerScrollTopBtn");
  if (header) header.inert = isInert;
  if (main) main.inert = isInert;
  if (bottomNav) bottomNav.inert = isInert;
  if (fab && (!bottomNav || !bottomNav.contains(fab))) fab.inert = isInert;
  if (stickyBar) {
    stickyBar.inert = isInert ? true : !stickyBar.classList.contains("is-visible");
  }
  if (readerFab) readerFab.inert = isInert;
  if (readerTopBtn) readerTopBtn.inert = isInert;
  if (typeof document !== "undefined" && document.body) {
    document.body.style.overflow = isInert ? "hidden" : "";
  }
  syncTasbihFabVisibility();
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

function isElVisible(sel) {
  const el = $(sel);
  return Boolean(el && !el.hidden);
}

function isAnyOverlayOpen() {
  return ["#modalRoot", "#tasbihModalRoot", "#tasbihResetModalRoot", "#tasbihCustomModalRoot", "#readerGuideSheet", "#readerCollectionSheet"]
    .some(isElVisible);
}

let modalOnClose = null;
let pendingReaderPrefetchController = null;

function showModal(triggerEl, options = {}) {
  closeHeaderPopovers();
  if (!options.preserveToast) dismissToast();
  modalOnClose = typeof options.onClose === "function" ? options.onClose : null;
  const root = $("#modalRoot");
  if (root) {
    root.classList.toggle("modal-root--sheet", Boolean(options.sheet));
  }
  if (root && root.hidden) {
    modalTriggerEl = triggerEl || (typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }
  runWithOverlaysCss(() => {
    const rv = $("#readerView");
    if (rv && !rv.hidden) rv.inert = true;
    setBackgroundInert(true);
    if (root) root.hidden = false;
    const focusTarget = $("#dlgCloseBtn") || getDialogFocusables($("#modalDialog"))[0] || $("#modalDialog");
    if (focusTarget) focusTarget.focus();
  });
}

function cancelModalRequest() {
  sharedRefs.modalRequestToken += 1;
  if (pendingReaderPrefetchController) { pendingReaderPrefetchController.abort(); pendingReaderPrefetchController = null; }
  if (sharedRefs.modalAbortController) { sharedRefs.modalAbortController.abort(); sharedRefs.modalAbortController = null; }
  stopQiblaCompass();
  return sharedRefs.modalRequestToken;
}
function resetSharedModalState(flag = null) {
  const prevOnClose = modalOnClose;
  modalOnClose = null;
  cancelModalRequest(); cancelPendingNominatimSearch(); resetCalcHubGuard();
  state.activeModal = null;
  if (flag !== "locationDialogOpen" && flag !== "calcDialogOpen") clearCalcSettingsDraft();
  for (const k of ["locationDialogOpen", "calcDialogOpen", "qiblaDialogOpen", "hijriDialogOpen", "backupDialogOpen"]) state[k] = flag === k;
  closeDlgSourcePopover(false);
  const srcBtn = $("#dlgSourceBtn");
  if (srcBtn) srcBtn.hidden = true;
  const root = $("#modalRoot");
  if (root) root.classList.remove("modal-root--sheet", "modal-root--timetable");
  if (typeof prevOnClose === "function") { try { prevOnClose(); } catch {} }
}
function syncProgressViews(dateKey) {
  if (dateKey === getHijriDateKey(state.hijri)) {
    refreshWorshipProgressUI();
    state.renderedTabs.library ? renderLibraryTab() : (state.dirtyTabs.library = true);
  }
  state.renderedTabs.tracker ? renderTrackerTab() : (state.dirtyTabs.tracker = true);
  if (state.renderedTabs.calendar) {
    renderCalendar();
    if (state.selectedDay && dateKey === getHijriDateKey(state.selectedDay)) renderDayOccasions();
  } else state.dirtyTabs.calendar = true;
}
function openItemModal(it, opts = {}) { return openItemReader(it, opts); }
const syncDlgSourceButton = _ch("syncDlgSourceButton");
function closeModal(o) {
  if (!(o && o.force === true) && state.calcDialogOpen && lazyHooks.handleCalcDirtyCloseAttempt?.(o)) return;
  resetSharedModalState();
  const root = $("#modalRoot");
  if (root.hidden) return;
  root.hidden = true;
  const rv = $("#readerView");
  if (rv) rv.inert = false;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = modalTriggerEl;
  modalTriggerEl = null;
  if (!(o && o.restoreFocus === false) && !focusElementSafely(target) && o?.fallbackFocusTarget) {
    focusElementSafely(typeof o.fallbackFocusTarget === "function" ? o.fallbackFocusTarget() : o.fallbackFocusTarget);
  }
}
if ($("#dlgCloseBtn")) $("#dlgCloseBtn").onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });
if ($("#dlgSourceBtn")) $("#dlgSourceBtn").onclick = () => toggleDlgSourcePopover();
if ($("#modalScrim")) $("#modalScrim").onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });

function clampReaderFontSize(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_FONT_DEFAULT;
  return Math.max(READER_FONT_MIN, Math.min(READER_FONT_MAX, Math.round(num)));
}

function computeAppFontSizePx(readerSize) {
  const delta = clampReaderFontSize(readerSize) - READER_FONT_DEFAULT;
  return Math.max(12, Math.min(16, Math.round((13 + delta * 0.25) * 10) / 10));
}

function computeUiFontScale(readerSize) {
  return Math.round((computeAppFontSizePx(readerSize) / 13) * 10000) / 10000;
}

function pickNearestOption(val, options, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  let best = fallback;
  let bestDiff = Infinity;
  for (const opt of options) {
    const diff = Math.abs(opt - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = opt;
    }
  }
  return best;
}

function normalizeReaderLineHeight(val) {
  return pickNearestOption(val, READER_LINE_HEIGHTS, READER_LINE_HEIGHT_DEFAULT);
}

function normalizeReaderAutoScrollSpeed(val) {
  return pickNearestOption(val, READER_AUTO_SCROLL_SPEEDS, READER_AUTO_SCROLL_SPEED_DEFAULT);
}

function isWakeLockSupported() {
  return typeof navigator !== "undefined" &&
    Boolean(navigator.wakeLock && typeof navigator.wakeLock.request === "function");
}

function saveReaderPrefsToStorage() {
  try {
    localStorage.setItem(READER_PREFS_KEY, JSON.stringify({
      fontSize: state.readerFontSize,
      lineHeight: state.readerLineHeight,
      sepia: Boolean(state.readerSepia),
      showTashkeel: state.readerShowTashkeel !== false,
      keepAwake: typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT,
      autoScrollSpeed: normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed)
    }));
    localStorage.setItem(READER_FONT_SIZE_KEY, String(state.readerFontSize));
  } catch {}
  notifyBackupDataChanged();
}

function applyReaderPrefs(prefs = {}, persist = false) {
  const fontSize = clampReaderFontSize(prefs.fontSize ?? state.readerFontSize);
  const lineHeight = normalizeReaderLineHeight(prefs.lineHeight ?? state.readerLineHeight);
  const sepia = typeof prefs.sepia === "boolean" ? prefs.sepia : Boolean(state.readerSepia);
  const showTashkeel = typeof prefs.showTashkeel === "boolean" ? prefs.showTashkeel : state.readerShowTashkeel !== false;
  const tashkeelChanged = state.readerShowTashkeel !== showTashkeel;
  const keepAwake = typeof prefs.keepAwake === "boolean" ? prefs.keepAwake : (typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT);
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(prefs.autoScrollSpeed ?? state.readerAutoScrollSpeed);
  Object.assign(state, { readerFontSize: fontSize, readerLineHeight: lineHeight, readerSepia: sepia, readerShowTashkeel: showTashkeel, readerKeepAwake: keepAwake, readerAutoScrollSpeed: autoScrollSpeed });
  const rootStyle = typeof document !== "undefined" ? document.documentElement?.style : null;
  if (rootStyle) {
    rootStyle.setProperty("--reader-font-size", `${fontSize}px`);
    rootStyle.setProperty("--app-font-size", `${computeAppFontSizePx(fontSize)}px`);
    rootStyle.setProperty("--ui-font-scale", String(computeUiFontScale(fontSize)));
    rootStyle.setProperty("--reader-line-height", String(lineHeight));
  }
  if (persist) saveReaderPrefsToStorage();
  lazyHooks.syncTypographyControlsUI?.();
  if (tashkeelChanged) lazyHooks.refreshReaderTextDisplay?.();
  syncReciteDockUI();
  return { fontSize, lineHeight, sepia, showTashkeel, keepAwake, autoScrollSpeed };
}

function rehydrateReaderPrefsFromStorage() {
  const next = { fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false, showTashkeel: true, keepAwake: READER_KEEP_AWAKE_DEFAULT, autoScrollSpeed: READER_AUTO_SCROLL_SPEED_DEFAULT };
  try {
    const rawPrefs = safeGetStorageItem(READER_PREFS_KEY);
    if (rawPrefs) {
      const p = JSON.parse(rawPrefs);
      if (p && typeof p === "object") {
        if (p.fontSize != null) next.fontSize = clampReaderFontSize(p.fontSize);
        if (p.lineHeight != null) next.lineHeight = normalizeReaderLineHeight(p.lineHeight);
        if (typeof p.sepia === "boolean") next.sepia = p.sepia;
        if (typeof p.showTashkeel === "boolean") next.showTashkeel = p.showTashkeel;
        if (typeof p.keepAwake === "boolean") next.keepAwake = p.keepAwake;
        if (p.autoScrollSpeed != null) next.autoScrollSpeed = normalizeReaderAutoScrollSpeed(p.autoScrollSpeed);
      }
    } else {
      const rawFont = safeGetStorageItem(READER_FONT_SIZE_KEY);
      if (rawFont !== null && rawFont !== "") next.fontSize = clampReaderFontSize(Number(rawFont));
    }
  } catch {}
  applyReaderPrefs(next, false);
}

function loadReaderPrefs() {
  rehydrateReaderPrefsFromStorage();
  if (typeof lazyHooks.reloadCollectionsFromStorage === "function") {
    lazyHooks.reloadCollectionsFromStorage({ force: true });
  }
}

if ($("#modalDialog")) {
  $("#modalDialog").addEventListener("click", e => {
    const srcPop = $("#dlgSourcePopover");
    const srcBtn = $("#dlgSourceBtn");
    if (srcPop && !srcPop.hidden && !srcPop.contains(e.target) && (!srcBtn || !srcBtn.contains(e.target))) {
      closeDlgSourcePopover(false);
    }
  });
}

/* Keyboard Focus Trap */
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

function matchesSearchShortcut(e, letter, code) {
  const key = String(e.key || "").toLowerCase();
  return key === letter || (e.code === code && !/^[a-z]$/i.test(key));
}

if (typeof document !== "undefined") document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && matchesSearchShortcut(e, "k", "KeyK")) {
    if (!isAnyOverlayOpen()) {
      e.preventDefault();
      openGlobalSearchModal(document.activeElement instanceof HTMLElement ? document.activeElement : null);
      return;
    }
  }
  if (lazyHooks.handleTasbihSubOverlayKeydown?.(e, handleDialogKeydown)) return;
  if (isElVisible("#tasbihModalRoot")) {
    if ((e.code === "Space" || e.key === " ") && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ae = document.activeElement;
      const tag = ae && ae.tagName ? String(ae.tagName).toUpperCase() : "";
      const isInteractive = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A"
        || Boolean(ae && (ae.isContentEditable || (typeof ae.getAttribute === "function" && ae.getAttribute("contenteditable") != null)));
      if (!isInteractive) {
        e.preventDefault();
        lazyHooks.tapTasbih?.();
        return;
      }
    }
    handleDialogKeydown(e, $("#tasbihModalDialog"), closeTasbihModal);
    return;
  }
  if (isElVisible("#modalRoot")) {
    handleDialogKeydown(e, $("#modalDialog"), () => {
      if (isElVisible("#dlgSourcePopover")) {
        closeDlgSourcePopover(true);
      } else {
        closeModal({ fromEscape: true });
      }
    });
    return;
  }
  if (isElVisible("#readerCollectionSheet")) {
    handleDialogKeydown(e, $("#readerCollectionDialog"), () => closeReaderCollectionSheet(true));
    return;
  }
  if (isElVisible("#readerGuideSheet")) {
    handleDialogKeydown(e, $("#readerGuideDialog"), () => closeReaderGuideSheet(true));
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

/* Multi-Page Initialization & Lazy Rendering */
const SETTINGS_RETURN_KEYS = new Set(["times", "calendar", "library", "tracker"]);
const SETTINGS_RETURN_STORAGE_KEY = "mafatih_settings_return_from";

function recordSettingsReturnOrigin(pageId) {
  if (typeof pageId !== "string") return;
  const key = pageId.trim().toLowerCase();
  if (!SETTINGS_RETURN_KEYS.has(key)) return;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(SETTINGS_RETURN_STORAGE_KEY, key);
    }
  } catch {}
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
    coreHooks.syncSettingsReturnLinks?.();
    renderOfflineLibraryCard();
    if (state.dataLoaded && !state.offlinePack.downloading) {
      refreshOfflinePackStatus();
    }
  }
}

/* Catalog Bridges */
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";
let initialDeedUrlHandled = false;
let deedPopstateListenerBound = false;

function getRequestedDeedIdFromUrl() {
  if (typeof window === "undefined" || !window.location || typeof URLSearchParams !== "function") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const isAmlPage = getCurrentPageId() === "aml";
    const raw = isAmlPage ? (params.get("id") ?? params.get("deed")) : params.get("deed");
    if (raw == null || !raw.trim()) return null;
    const num = Number(raw.trim());
    return Number.isInteger(num) && num >= 0 ? num : null;
  } catch {
    return null;
  }
}

const _catCall = fn => (...a) => typeof coreHooks[fn] === "function" ? coreHooks[fn](...a) : loadCatalogStoreModule().then(m => m[fn](...a));
const resolveDeedByIdForUrl = _catCall("resolveDeedByIdForUrl");
const loadCatalogManifest = _catCall("loadCatalogManifest");
const retryLoadCatalog = _catCall("retryLoadCatalog");
const readDetailFromIdb = _catCall("readDetailFromIdb");
const readDetailsBatchFromIdb = _catCall("readDetailsBatchFromIdb");
const readCachedDetailKeysFromIdb = _catCall("readCachedDetailKeysFromIdb");
function redirectLegacyDeedUrlIfNeeded(deedId = getRequestedDeedIdFromUrl()) {
  if (deedId === null || getCurrentPageId() === "aml") return false;
  if (typeof window !== "undefined" && window.location && typeof window.location.replace === "function") {
    window.location.replace(`aml.html?id=${encodeURIComponent(String(deedId))}`);
    return true;
  }
  return false;
}
function maybeOpenDeedFromUrl({ fromPopstate = false } = {}) {
  const deedId = getRequestedDeedIdFromUrl();
  if (deedId === null) return;
  if (getCurrentPageId() !== "aml") { redirectLegacyDeedUrlIfNeeded(deedId); return; }
  if ((!fromPopstate && initialDeedUrlHandled) || Number(state.activeReader?.item?.id) === deedId) { initialDeedUrlHandled = true; return; }
  if (!fromPopstate) initialDeedUrlHandled = true;
  resolveDeedByIdForUrl(deedId).then(item => { if (item && getRequestedDeedIdFromUrl() === deedId) openItemReader(item, { dateObj: state.hijri, fromUrl: true }); }).catch(() => {});
}
function loadCatalogInBackground(catalogNeeds) {
  if (catalogNeeds === false || (catalogNeeds && typeof catalogNeeds === "object" && catalogNeeds.index === false && !catalogNeeds.schedule && !catalogNeeds.buckets)) {
    return Promise.resolve(state.data || []);
  }
  return _catCall("loadCatalogInBackground")(catalogNeeds);
}
const rehydrateManifestHashesFromStorage = () => typeof coreHooks.rehydrateManifestHashesFromStorage === "function"
  ? coreHooks.rehydrateManifestHashesFromStorage()
  : (state.manifestHashes = readLocalStorageJson(MAFATIH_MANIFEST_HASHES_KEY, {}, { plainObject: true }));

let activePageConfig = null;
let sunsetRolloverTimerId = null;
const MAX_TIMEOUT_MS = 2147483647;

function clearSunsetRolloverTimer() { if (sunsetRolloverTimerId !== null) { clearTimeout(sunsetRolloverTimerId); sunsetRolloverTimerId = null; } }
function scheduleNextSunsetRollover(now = new Date()) {
  clearSunsetRolloverTimer();
  if (typeof setTimeout !== "function") return null;
  const ref = isValidDateObj(now) ? now : new Date();
  const nextSunset = getNextSunsetBoundary(ref, state.coords, state.calcSettings || DEFAULT_CALC_SETTINGS, getActiveTimeZone());
  if (!isValidDateObj(nextSunset)) return null;
  const delayMs = Math.max(1000, Math.min(nextSunset.getTime() - ref.getTime() + 1000, MAX_TIMEOUT_MS));
  sunsetRolloverTimerId = setTimeout(() => {
    sunsetRolloverTimerId = null;
    const rollNow = new Date();
    if (!syncHijriRollover(rollNow) && state.activeTab !== "times") triggerBackgroundAlertSync({ now: rollNow, force: true });
    scheduleNextSunsetRollover(rollNow);
  }, delayMs);
  return sunsetRolloverTimerId;
}

const SYNCED_STORAGE_KEY_DOMAINS = Object.freeze({
  [THEME_KEY]: "theme", [CONTRAST_KEY]: "contrast", [WORSHIP_HISTORY_KEY]: "worshipHistory", [EXCUSED_PAUSE_ACTIVE_KEY]: "worshipHistory",
  [QADA_LEDGER_KEY]: "qadaLedger", [TASBIH_STATE_KEY]: "tasbih", [BOOKMARKS_KEY]: "collections", [COLLECTIONS_KEY]: "collections",
  [READING_PROGRESS_KEY]: "readingProgress", [RECENT_READS_KEY]: "recentReads", [READER_PREFS_KEY]: "readerPrefs", [READER_FONT_SIZE_KEY]: "readerPrefs",
  [LOCATION_STORAGE_KEY]: "location", [LOCATION_SETTINGS_KEY]: "location", [CALC_SETTINGS_KEY]: "calcSettings", [HIJRI_OFFSET_KEY]: "hijriOffset",
  [ALERT_PREFS_KEY]: "alertPrefs", [TIMER_FILTERS_STORAGE_KEY]: "timerFilters", [SHURUQ_TOGGLE_KEY]: "worshipToggles",
  [ASR_FADILA_TOGGLE_KEY]: "worshipToggles", [ISHA_OPT_TOGGLE_KEY]: "worshipToggles", [MAFATIH_MANIFEST_HASHES_KEY]: "manifestHashes"
});
const SYNCED_STORAGE_KEYS = Object.freeze(Object.keys(SYNCED_STORAGE_KEY_DOMAINS));
const ALL_SYNC_DOMAINS = Object.freeze(Array.from(new Set(Object.values(SYNCED_STORAGE_KEY_DOMAINS))));
const observedStorageRaw = new Map();
let crossTabStorageListenerBound = false;
function safeGetStorageItem(k) { try { return typeof localStorage === "undefined" ? null : localStorage.getItem(k); } catch { return null; } }
function captureObservedStorageSnapshot(keys = SYNCED_STORAGE_KEYS) { for (const k of keys) observedStorageRaw.set(k, safeGetStorageItem(k)); }
function hasActivePageConfig() { return Boolean(activePageConfig); }
function getActivePageConfig() { return activePageConfig; }
function handleCrossTabStorageEvent(event) {
  if (!event) return false;
  if (typeof lazyHooks.handleCrossTabStorageEvent === "function") return lazyHooks.handleCrossTabStorageEvent(event);
  try { if (event.storageArea && typeof localStorage !== "undefined" && event.storageArea !== localStorage) return false; } catch {}
  if (event.key !== null && !Object.hasOwn(SYNCED_STORAGE_KEY_DOMAINS, event.key)) return false;
  loadCrossTabSyncModule().then(m => m.handleCrossTabStorageEvent(event)).catch(() => {});
  return true;
}
function reconcileStorageChangesOnVisible() {
  if (typeof lazyHooks.reconcileStorageChangesOnVisible === "function") return lazyHooks.reconcileStorageChangesOnVisible();
  const changed = [];
  for (const k of SYNCED_STORAGE_KEYS) {
    const prev = observedStorageRaw.has(k) ? observedStorageRaw.get(k) : null;
    if (safeGetStorageItem(k) !== prev) {
      const d = SYNCED_STORAGE_KEY_DOMAINS[k];
      if (d && !changed.includes(d)) changed.push(d);
    }
  }
  if (changed.length > 0) loadCrossTabSyncModule().then(m => m.reconcileStorageChangesOnVisible()).catch(() => {});
  return changed;
}

function bootPage(pageConfig = {}) {
  activePageConfig = pageConfig;
  const earlyCatalogTask = typeof document !== "undefined" ? loadCatalogInBackground(pageConfig?.catalogNeeds) : null;
  const isBrowserOrigin = Boolean(typeof process === "undefined" && typeof window !== "undefined" && window.location && /^https?:$/.test(window.location.protocol || ""));
  const canIpGeo = () => Boolean(pageConfig?.parallelIpGeo && isBrowserOrigin && state.location?.source === "default" && state.onlineGeocodingEnabled !== false && (typeof navigator === "undefined" || navigator.onLine !== false));
  const deferReflow = () => Boolean(coreHooks.isWorshipFirstPaintDone?.());
  let earlyIpGeoTask = null;
  if (typeof document !== "undefined" && canIpGeo()) {
    let prefetchedResponsePromise = null;
    if (typeof fetch === "function") {
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, IP_GEOLOCATION_TIMEOUT_MS) : null;
      prefetchedResponsePromise = fetch(IP_GEOLOCATION_ENDPOINT, ctrl ? { headers: { Accept: "application/json" }, signal: ctrl.signal } : { headers: { Accept: "application/json" } })
        .finally(() => { if (tid !== null) clearTimeout(tid); });
      prefetchedResponsePromise.catch(() => {});
    }
    earlyIpGeoTask = autoDetectLocationByIpIfUnset({ prefetchedResponsePromise, shouldDeferWorshipReflow: deferReflow });
  }
  const runInit = () => {
    const page = pageConfig?.pageId || getCurrentPageId();
    state.activeTab = page;
    if (page !== "aml" && redirectLegacyDeedUrlIfNeeded()) return;
    if (page === "settings") coreHooks.syncSettingsReturnLinks?.();
    else if (page !== "aml") recordSettingsReturnOrigin(page);
    state.calcSettings = readCalcSettings();
    loadReaderPrefs();
    loadHijriDate();
    const catalogTask = earlyCatalogTask || loadCatalogInBackground(pageConfig.catalogNeeds);
    const ipGeoTask = earlyIpGeoTask || (canIpGeo() ? autoDetectLocationByIpIfUnset({ shouldDeferWorshipReflow: deferReflow }) : null);
    const bootCtx = { catalogTask, ipGeoTask };
    loadWorshipHistory(); loadQadaLedger(); loadTasbihState();
    pageConfig?.onBeforeRender?.(bootCtx);
    typeof pageConfig?.onRender === "function" ? pageConfig.onRender() : ensureTabRendered(page);
    syncLocationUI();
    syncTasbihFabVisibility();
    if (!HIJRI_INTL.supported) loadHijriMonthsTable();
    if (state.locationNeedsMigration) ensureCitiesLoaded();
    pageConfig.onAfterBoot?.(bootCtx);
    captureObservedStorageSnapshot();
    const hasWinEvents = typeof window !== "undefined" && typeof window.addEventListener === "function";
    if (hasWinEvents && !deedPopstateListenerBound) {
      deedPopstateListenerBound = true;
      window.addEventListener("popstate", () => maybeOpenDeedFromUrl({ fromPopstate: true }));
    }
    if (page !== "aml" && getRequestedDeedIdFromUrl() !== null && (!pageConfig.catalogNeeds || !pageConfig.catalogNeeds.index)) maybeOpenDeedFromUrl();
    if (typeof document !== "undefined" && document.documentElement?.hasAttribute("data-booting")) {
      const clearBooting = () => document.documentElement.removeAttribute("data-booting");
      typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => requestAnimationFrame(clearBooting)) : clearBooting();
    }
    if (hasWinEvents && !crossTabStorageListenerBound) {
      crossTabStorageListenerBound = true;
      window.addEventListener("storage", handleCrossTabStorageEvent);
    }
    scheduleNextSunsetRollover();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        reconcileStorageChangesOnVisible();
        syncHijriRollover();
        scheduleNextSunsetRollover();
        pageConfig.onVisible?.();
        const rv = $("#readerView");
        if (rv && !rv.hidden && state.readerKeepAwake) acquireReaderWakeLock();
      } else {
        flushPendingTasbihPersistence();
        captureObservedStorageSnapshot();
        pageConfig.onHidden?.();
        pauseReaderAutoScroll("hidden");
        releaseReaderWakeLock();
      }
    });
    if (hasWinEvents) {
      window.addEventListener("pagehide", () => flushPendingTasbihPersistence());
      window.addEventListener("pageshow", event => {
        if (event?.persisted) reconcileStorageChangesOnVisible();
        syncHijriRollover();
        if (event?.persisted || sunsetRolloverTimerId === null) scheduleNextSunsetRollover();
        if (event?.persisted) pageConfig.onVisible?.();
      });
    }
  };

  if (typeof document !== "undefined") {
    const qBtn = $("#qiblaBtn");
    if (qBtn) { qBtn.onclick = () => openQiblaDialog({ triggerEl: qBtn }); bindModalWarmup(qBtn, "qibla"); }
    const tFab = $("#tasbihFab");
    if (tFab) tFab.onclick = () => openTasbihModal({ triggerEl: tFab });
    document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", runInit, { once: true }) : runInit();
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

function _loadLazyOverlayModule(key, importer, extraCss = []) {
  return _loadLazyModule(key, () => Promise.all([importer(), ensureOverlaysCss(), ...extraCss.map(fn => fn())]).then(([mod]) => mod));
}

function loadLocationHubModule() { return _loadLazyOverlayModule("location-hub", () => import("./location-hub.js"), [ensureAlertCardCss]); }
function loadLocationIpModule() { return _loadLazyModule("location-ip", () => import("./location-ip.js")); }
function loadQiblaModule() { return _loadLazyOverlayModule("qibla", () => import("./qibla.js")); }
function loadReaderModule() { return _loadLazyOverlayModule("reader", () => import("./reader.js")); }
function loadTasbihModalModule() {
  return _loadLazyModule("tasbih-modal", () => Promise.all([import("./tasbih-modal.js"), loadWorshipHistoryModule(), ensureOverlaysCss(), ensureTasbihCss()]).then(([mod]) => mod));
}
function loadTrackerTasbihModule() {
  return _loadLazyModule("tracker-tasbih", () => Promise.all([import("./tracker-tasbih.js"), ensureOverlaysCss(), ensureTasbihCss()]).then(([mod]) => mod));
}
function loadBackupModule() { return _loadLazyOverlayModule("backup", () => import("./backup.js"), [ensureAlertCardCss]); }
function loadHijriModalModule() { return _loadLazyOverlayModule("hijri-modal", () => Promise.all([import("./hijri-modal.js"), loadWorshipHistoryModule()]).then(([mod]) => mod)); }
function loadAdhanAudioModule() { return _loadLazyOverlayModule("adhan-audio", () => import("./adhan-audio.js")); }
function loadOfflineDetailsModule() { return _loadLazyModule("offline-details", () => Promise.all([import("./offline-details.js"), loadCatalogStoreModule()]).then(([mod]) => mod)); }
function loadProvenancePopoverModule() { return _loadLazyModule("provenance-popover", () => import("./provenance-popover.js")); }
function loadImsakiyahModule() { return _loadLazyOverlayModule("imsakiyah-modal", () => import("./imsakiyah-modal.js")); }
function loadAlertSyncModule() { return _loadLazyModule("alert-sync", () => import("./alert-sync.js")); }
function loadCrossTabSyncModule() { return _loadLazyModule("cross-tab-sync", () => Promise.all([import("./cross-tab-sync.js"), loadWorshipHistoryModule()]).then(([mod]) => mod)); }
function loadNotifUiModule() { return _loadLazyModule("notif-ui", () => import("./notif-ui.js")); }
function loadDeedModalModule() { return _loadLazyModule("deed-modal", () => import("./deed-modal.js")); }
function loadCollectionsPrefsModule() { return _loadLazyModule("collections-prefs", () => import("./collections-prefs.js")); }
function loadCatalogStoreModule() { return _loadLazyModule("catalog-store", () => import("./catalog-store.js")); }
function loadWorshipHistoryModule() { return _loadLazyModule("worship-history", () => import("./worship-history.js")); }

function triggerBackgroundAlertSync({ now = new Date(), force = false } = {}) {
  const sw = typeof navigator !== "undefined" && navigator.serviceWorker;
  if (!sw || typeof Notification === "undefined" || Notification.permission !== "granted") return null;
  const ref = now instanceof Date ? now : new Date(now);
  if (getEffectiveAlertPrefs().enabled === false) {
    const tz = getActiveTimeZone(), dayKey = TzDate.getCivilDateKey(ref, tz);
    const schedule = { dayKey, validDayKeys: [dayKey], timezone: tz, preAlertMinutes: 0, catchupMs: ALERT_CATCHUP_MS, updatedAt: ref.getTime(), stations: [] };
    const post = r => { try { (r?.active || sw.controller)?.postMessage?.({ type: "SYNC_PRAYER_SCHEDULE", schedule }); } catch {} };
    try { (sw.ready?.then ? sw.ready : sw.getRegistration?.())?.then(post).catch(() => {}) || post(null); } catch {}
    return schedule;
  }
  const cacheFresh = typeof coreHooks.isWorshipCacheValid === "function" ? coreHooks.isWorshipCacheValid(ref) : false;
  let core = cacheFresh ? (state.stations || []).filter(s => s && s.isCore) : [];
  if (!core.length && typeof coreHooks.buildWorshipStations === "function") {
    core = (coreHooks.buildWorshipStations(ref) || []).filter(s => s && s.isCore);
  }
  if (core.length && typeof coreHooks.syncScheduleToServiceWorker === "function") return coreHooks.syncScheduleToServiceWorker(ref, core, force);
  return loadAlertSyncModule().then(m => m.syncAlertScheduleFromState({ now: ref, force })).catch(() => null);
}

const _lazyCall = (loader, fn) => (...a) => loader().then(m => m[fn](...a));
const openHijriAdjustModal = _lazyCall(loadHijriModalModule, "openHijriAdjustModal");
const openMonthlyTimetableModal = _lazyCall(loadImsakiyahModule, "openMonthlyTimetableModal");
const unlockAlertAudio = () => typeof lazyHooks.unlockAlertAudio === "function" ? lazyHooks.unlockAlertAudio() : (loadAdhanAudioModule().then(m => m.unlockAlertAudio()).catch(() => {}), true);
const playAlertChime = (modeOverride, opts = {}) => {
  if (typeof lazyHooks.playAlertChime === "function") return lazyHooks.playAlertChime(modeOverride, opts);
  if ((modeOverride || getEffectiveAlertPrefs().soundMode) === "off") return false;
  loadAdhanAudioModule().then(m => m.playAlertChime(modeOverride, opts)).catch(() => {});
  return true;
};
const playAdhanClip = _lazyCall(loadAdhanAudioModule, "playAdhanClip");
const isAdhanClipCached = _lazyCall(loadAdhanAudioModule, "isAdhanClipCached");
const cacheAdhanClip = _lazyCall(loadAdhanAudioModule, "cacheAdhanClip");
const pruneUnusedAdhanCache = _lazyCall(loadAdhanAudioModule, "pruneUnusedAdhanCache");
const handlePlayAdhanTrigger = _lazyCall(loadAdhanAudioModule, "handlePlayAdhanTrigger");
const stopAdhanPlayback = () => lazyHooks.stopAdhanPlayback?.();
const handleAdhanBannerPlayClick = btn => typeof lazyHooks.handleAdhanBannerPlayClick === "function" ? lazyHooks.handleAdhanBannerPlayClick(btn) : void loadAdhanAudioModule().then(m => m.handleAdhanBannerPlayClick(btn)).catch(() => {});
const getCachedDetailBuckets = (buckets = getRequiredDetailBuckets()) => loadOfflineDetailsModule().then(m => m.getCachedDetailBuckets(buckets));
const downloadOfflineLibraryPack = _lazyCall(loadOfflineDetailsModule, "downloadOfflineLibraryPack");
const clearOfflineLibraryPack = _lazyCall(loadOfflineDetailsModule, "clearOfflineLibraryPack");
const fetchItemDetailFromNetwork = _lazyCall(loadOfflineDetailsModule, "fetchItemDetailFromNetwork");
const fetchItemDetail = _lazyCall(loadOfflineDetailsModule, "fetchItemDetail");
const renderProvenanceHtml = (it, opts = {}) => lazyHooks.renderProvenanceHtml ? lazyHooks.renderProvenanceHtml(it, opts) : "";
const renderActSourcePopoverHtml = (e, opts = {}) => lazyHooks.renderActSourcePopoverHtml ? lazyHooks.renderActSourcePopoverHtml(e, opts) : "";
const closeDlgSourcePopover = (r = false) => lazyHooks.closeDlgSourcePopover?.(r);
const toggleDlgSourcePopover = () => Promise.all([loadProvenancePopoverModule(), loadDeedModalModule(), ensureOverlaysCss(), ensureVerifyBadgeCss()]).then(([m]) => m.toggleDlgSourcePopover());
const ensureCitationsLoaded = (opts = {}) => Promise.all([loadProvenancePopoverModule(), loadDeedModalModule()]).then(([m]) => m.ensureCitationsLoaded(opts));
let _citiesPrefetch = null;
function prefetchCitiesJson() {
  const stale = Boolean(coreHooks.isManifestFileStale?.("cities.json"));
  if ((state.citiesLoaded && !stale) || state.citiesPromise || typeof fetch !== "function") return null;
  if (_citiesPrefetch) return _citiesPrefetch;
  return (_citiesPrefetch = (stale ? fetch("./data/cities.json", { cache: "reload" }) : fetch("./data/cities.json")).then(r => (r && r.ok ? r.json() : null)).catch(() => null));
}
function bindModalWarmup(el, kind) {
  if (!el || typeof el.addEventListener !== "function" || el.dataset?.warmupBound) return;
  if (el.dataset) el.dataset.warmupBound = "1";
  let done = false;
  const run = () => {
    if (done || (typeof navigator !== "undefined" && navigator.connection?.saveData)) return;
    done = true;
    el.removeEventListener("pointerdown", run);
    el.removeEventListener("focusin", run);
    if (kind === "location") { prefetchCitiesJson(); loadLocationHubModule().catch(() => {}); }
    else if (kind === "timetable") loadImsakiyahModule().catch(() => {});
    else if (kind === "qibla") loadQiblaModule().catch(() => {});
    else if (kind === "hijri") loadHijriModalModule().catch(() => {});
  };
  el.addEventListener("pointerdown", run, { passive: true, once: true });
  el.addEventListener("focusin", run, { passive: true, once: true });
}
function openLocationModal(triggerEl, options = {}) {
  const prefetchedCitiesPromise = prefetchCitiesJson();
  return loadLocationHubModule().then(mod => {
    if (prefetchedCitiesPromise && _citiesPrefetch === prefetchedCitiesPromise) _citiesPrefetch = null;
    return mod.openLocationModal(triggerEl, prefetchedCitiesPromise ? { ...options, prefetchedCitiesPromise } : options);
  });
}
const openCalcSettingsModal = _lazyCall(loadLocationHubModule, "openCalcSettingsModal");
const ensureCitiesLoaded = _lazyCall(loadLocationHubModule, "ensureCitiesLoaded");
function autoDetectLocationByIpIfUnset(options = {}) {
  if (!state.location || state.location.source !== "default" || state.onlineGeocodingEnabled === false) return Promise.resolve(null);
  return loadLocationIpModule().then(mod => mod.autoDetectLocationByIpIfUnset(options));
}
const cancelPendingNominatimSearch = _lh("cancelPendingNominatimSearch");
const clearCalcSettingsDraft = _lh("clearCalcSettingsDraft");

function openQiblaDialog(opts = {}) {
  let perm = opts?.permissionPromise || null;
  if (!perm && isIosDevice() && typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
    try { perm = Promise.resolve(DeviceOrientationEvent.requestPermission()).then(result => ({ ok: true, result }), error => ({ ok: false, error })); }
    catch (error) { perm = Promise.resolve({ ok: false, error }); }
  }
  return loadQiblaModule().then(mod => mod.openQiblaDialog(perm ? { ...opts, permissionPromise: perm } : opts));
}
const stopQiblaCompass = _lh("stopQiblaCompass");
const refreshQiblaLocationUI = _lh("refreshQiblaLocationUI");

async function openItemReader(it, opts = {}) {
  const resolved = resolveCanonicalItem(it) || it;
  const deedId = resolved && typeof resolved === "object" ? resolved.id : it;
  if (getCurrentPageId() !== "aml") {
    if (deedId != null && typeof window !== "undefined" && window.location) {
      try { if (typeof sessionStorage !== "undefined") sessionStorage.setItem("mafatih_aml_from_app", "1"); } catch {}
      const url = `aml.html?id=${encodeURIComponent(String(deedId))}`;
      typeof window.location.assign === "function" ? window.location.assign(url) : (window.location.href = url);
    }
    return;
  }
  if (pendingReaderPrefetchController) { pendingReaderPrefetchController.abort(); pendingReaderPrefetchController = null; }
  let prefetchedDetailPromise = null, prefetchedDetailController = null;
  if (resolved && typeof resolved === "object" && resolved.id != null && !("guide" in resolved) && !("arabic_text" in resolved) && !itemDetailCache.has(resolved.id)) {
    prefetchedDetailController = new AbortController();
    pendingReaderPrefetchController = prefetchedDetailController;
    prefetchedDetailPromise = fetchItemDetail(resolved.id, prefetchedDetailController.signal);
    prefetchedDetailPromise.catch(() => {});
  }
  const [mod] = await Promise.all([loadReaderModule(), loadDeedModalModule(), loadCollectionsPrefsModule()]);
  if (prefetchedDetailController) {
    if (pendingReaderPrefetchController === prefetchedDetailController) pendingReaderPrefetchController = null;
    if (prefetchedDetailController.signal.aborted) return;
  }
  return mod.openItemReader(resolved, prefetchedDetailPromise ? { ...opts, prefetchedDetailPromise, prefetchedDetailController, prefetchedItemId: resolved.id } : opts);
}
const syncReaderSaveButton = _lh("syncReaderSaveButton");
const closeReaderGuideSheet = (r = true) => lazyHooks.closeReaderGuideSheet?.(r);
const closeReaderCollectionSheet = (r = true) => lazyHooks.closeReaderCollectionSheet?.(r);
const closeReader = (o = {}) => lazyHooks.closeReader?.(o);
const syncReciteDockUI = _lh("syncReciteDockUI");
const acquireReaderWakeLock = _lh("acquireReaderWakeLock");
const releaseReaderWakeLock = _lh("releaseReaderWakeLock");
const pauseReaderAutoScroll = _lh("pauseReaderAutoScroll");
const openTasbihModal = _lazyCall(loadTasbihModalModule, "openTasbihModal");
const closeTasbihModal = _lh("closeTasbihModal");
const openTasbihInTracker = _lazyCall(loadTasbihModalModule, "openTasbihInTracker");
const loadQadaLedger = _lh("loadQadaLedger");
const renderTasbihUI = _lh("renderTasbihUI");
const renderTrackerChecklist = _lh("renderTrackerChecklist");
const renderTrackerTab = () => typeof lazyHooks.renderTrackerTab === "function" ? lazyHooks.renderTrackerTab() : loadTrackerTasbihModule().then(m => { m.loadQadaLedger?.(); return m.renderTrackerTab(); });
const openBackupModal = (t = null, o = {}) => Promise.all([loadBackupModule(), loadCollectionsPrefsModule(), loadWorshipHistoryModule()]).then(([m]) => m.openBackupModal(t, o));
const scheduleLinkedBackupAutoSyncBridge = () => {
  if (typeof lazyHooks.scheduleLinkedBackupAutoSync === "function") return lazyHooks.scheduleLinkedBackupAutoSync();
  if (state.linkedBackupHandle || safeGetStorageItem(LINKED_BACKUP_ACTIVE_KEY) === "1") loadBackupModule().then(m => m.scheduleLinkedBackupAutoSync?.()).catch(() => {});
};
const decodeBackupCodeBridge = _lazyCall(loadBackupModule, "decodePortableBackupCode");

Object.assign(coreHooks, {
  scheduleLinkedBackupAutoSync: scheduleLinkedBackupAutoSyncBridge, decodeBackupCode: decodeBackupCodeBridge,
  toast, ensureOverlaysCss, loadHijriDate, getLocationPillText, getLocationSourceLabel, getActiveTimeZone,
  formatApproxCoords, persistLocation, syncLocationUI, migrateLegacyLocationIfNeeded, fmtTime,
  CALC_SETTINGS_VERSION, CALC_ANGLE_MIN, CALC_ANGLE_MAX, CALC_METHODS, DEFAULT_CALC_SETTINGS,
  cloneDefaultCalcSettings, parseCalcNumber, clampAngle, clampOffset, normalizeCalcSettings, getCalcMethodMeta,
  applyCalcSettingsUpdate, escapeHtml, showModal, resetSharedModalState, closeModal, closeHeaderPopovers,
  getHijriDateKey, gregorianKeyToHijriKey, resolveCanonicalItemId, safeGetStorageItem, getCurrentPageId,
  getActivePageConfig, ensureTabRendered, maybeOpenDeedFromUrl, scheduleIdleWork, fetchItemDetailFromNetwork,
  isStructuralNote, isReferenceNote, resolveCanonicalItem, hasArabicText, shouldIncludeWuduForItem,
  getAccordionItems, setBackgroundInert, isAnyOverlayOpen, cancelModalRequest, fetchItemDetail, renderProvenanceHtml,
  ensureTasbihCss, openTasbihModal, loadTasbihModalModule, ensureCitationsLoaded, dismissToast, addHijriDays,
  addHijriDateKeyDays, parseHijriDateKey, formatHijriDateAr, hijriToGregorian, isLegacyGregorianDateKey,
  isValidHijriDateKey, isValidDateObj, resolveHijriDate, buildAccessibleButtonLabel, getIslamicDayKey,
  syncProgressViews, applyTheme, applyContrast, syncAlertPrefsUI, readCalcSettings, clampReaderFontSize,
  normalizeReaderLineHeight, loadReaderPrefs, dayMatchCache, itemDetailCache, renderTasbihUI, renderTrackerTab,
  normalizeReaderAutoScrollSpeed, isWakeLockSupported, getIslamicDayContext, computeAutoHijriDate, setHijriOffset,
  getEffectiveAlertPrefs, bodySearchIndexCache, loadReaderModule, loadProvenancePopoverModule, syncDisclosureTrigger
});

// Safe default fallbacks for extracted route-scoped hooks (overridden when route modules load)
const _extractedCoreDefaults = {
  getItemProgress: _fallbackGetItemProgress,
  setStepChecked: _fallbackSetStepChecked,
  toggleItemCompleteAll: _fallbackToggleItemCompleteAll,
  getCanonicalShelf: it => it?.main?.trim() || it?.type?.trim() || "الأدعية المأثورة",
  isPendingTextPractice: it => Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text"),
  normArSearch: s => { const t = normAr(s); return t ? t.toLowerCase().replace(/\s+/g, " ").trim() : ""; },
  matchesAllTokens: (text, tokens) => { for (let i = 0; i < tokens.length; i++) { if (!text.includes(tokens[i])) return false; } return true; }
};
for (const [k, fn] of Object.entries(_extractedCoreDefaults)) {
  if (typeof coreHooks[k] !== "function") coreHooks[k] = fn;
}

const _noop = () => {};
if (typeof coreHooks.invalidateWorshipCache !== "function") coreHooks.invalidateWorshipCache = () => { invalidateSunsetBoundaryCache(); state.stations = []; state.stationsDayKey = null; };
for (const k of ["renderWorshipTimes", "renderCalendar", "renderDayOccasions", "refreshCalendarTools", "renderLibraryTab", "renderOfflineLibraryCard", "refreshOfflinePackStatus"]) {
  if (typeof coreHooks[k] !== "function") coreHooks[k] = _noop;
}
coreHooks.triggerBackgroundAlertSync = triggerBackgroundAlertSync;
if (typeof coreHooks.openGlobalSearchModal !== "function") coreHooks.openGlobalSearchModal = openGlobalSearchModal;

export {
  bootPage, dayMatchCache, itemDetailCache, bodySearchIndexCache, toast, dismissToast, applyTheme, applyContrast,
  closeHeaderPopovers, syncNotifBtn, handleNotifBtnClick, formatApproxCoords, syncAlertPrefsUI, monthLen,
  addHijriDays, addHijriDateKeyDays, formatHijriDateAr, hijriToGregorian, getHijriDateKey, normalizeHijriOffset,
  openHijriAdjustModal, setHijriOffset, computeAutoHijriDate, getIslamicDayContext, getIslamicDayKey,
  getActiveTimeZone, syncHijriRollover, getItemProgress, toggleItemCompleteAll, renderProgressBadgeHtml,
  getCompletionAriaLabel, buildAccessibleButtonLabel, fmtTime, fmtCountdown, normAr, normArSearch,
  getItemTemporalCategory, getItemTemporalLabel, getItemSearchFields, computeItemSearchFields, scheduleIdleWork,
  precomputeNormFields, precomputeSearchFields, matchesAllTokens, titleMatchRank, debounce, escapeHtml,
  isPublishablePractice, isReferenceNote, isPendingTextPractice, isDiscoverableEntry, resolveCanonicalItem,
  setStepChecked, getTemporalBadgeLabel, retryLoadCatalog, comparePendingOrder, hasValidArabicString, hasArabicText,
  CANONICAL_SHELF_ORDER, getCanonicalShelf, isOtherDeedsItem, shouldIncludeWuduForStation, getAccordionItems,
  getItemAccordionCount, syncProgressViews, fmtTimeWithSeconds, setBackgroundInert, isAnyOverlayOpen, showModal,
  closeModal, resetSharedModalState, openItemModal, openItemReader, getRequestedDeedIdFromUrl,
  resolveDeedByIdForUrl, openLocationModal, openCalcSettingsModal, openQiblaDialog, openBackupModal,
  showPrayerNotification, isWorshipDayExcused, setWorshipDayExcused, setExcusedPauseActive,
  autoDetectLocationByIpIfUnset, syncLocationUI, syncSettingsCalcSummary, getCalcMethodMeta, applyCalcSettingsUpdate,
  getEffectiveAlertPrefs, triggerBackgroundAlertSync, openMonthlyTimetableModal, loadAlertSyncModule,
  loadDeedModalModule, toggleHeaderPopover, unlockAlertAudio, isAdhanClipCached, cacheAdhanClip,
  pruneUnusedAdhanCache, clampReaderFontSize, computeAppFontSizePx, computeUiFontScale, normalizeReaderLineHeight,
  normalizeReaderAutoScrollSpeed, isWakeLockSupported, saveReaderPrefsToStorage, isStructuralNote,
  buildTasbihLaunchButtonsHtml, openTasbihInTracker, ensureCitationsLoaded, SYNCED_STORAGE_KEY_DOMAINS,
  SYNCED_STORAGE_KEYS, ALL_SYNC_DOMAINS, observedStorageRaw, safeGetStorageItem, rehydrateReaderPrefsFromStorage,
  hasActivePageConfig, rehydrateWorshipHistoryInPlace, rehydrateManifestHashesFromStorage, invalidateWorshipCache,
  readCalcSettings, readHijriOffset, renderWorshipTimes, refreshWorshipProgressUI, syncHijriDisplay,
  syncReaderSaveButton, refreshQiblaLocationUI, refreshCalendarTools, renderTrackerTab, renderTasbihUI,
  loadQadaLedger, scheduleNextSunsetRollover, isIosSafariBrowser, playAlertChime, playAdhanClip, stopAdhanPlayback,
  handleAdhanBannerPlayClick, getRequiredDetailBuckets, getCachedDetailBuckets, downloadOfflineLibraryPack,
  clearOfflineLibraryPack, loadCatalogInBackground, loadCatalogManifest, readCachedDetailKeysFromIdb,
  readDetailFromIdb, readDetailsBatchFromIdb, syncDlgSourceButton, closeDlgSourcePopover, toggleDlgSourcePopover,
  renderProvenanceHtml, renderActSourcePopoverHtml, applyReaderPrefs, normalizeCalcSettings, getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS, CALC_METHODS, renderTrackerChecklist, recordWorshipDhikr, flushWorshipHistorySave,
  flushPendingTasbihPersistence, pruneWorshipHistory, saveWorshipHistory, loadWorshipHistory, computeWorshipStreaks,
  resetWorshipHistory, syncStationToWorshipHistory, captureObservedStorageSnapshot, handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible, ensureOverlaysCss, ensureVerifyBadgeCss, ensureAlertCardCss,
  ensureTypographyControlsCss, bindModalWarmup
};

