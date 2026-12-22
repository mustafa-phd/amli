import TzDate, { isValidDateObj } from "./tz-date.js";
import {
  CALC_SETTINGS_VERSION, CALC_ANGLE_MIN, CALC_ANGLE_MAX, CALC_METHOD_IDS, DEFAULT_CALC_SETTINGS,
  cloneDefaultCalcSettings, parseCalcNumber, clampAngle, clampOffset, normalizeCalcSettings,
  serializeCalcSettingsKey, pickValidSunset, resolveIslamicDayContext
} from "./calc-config.js";
import * as SS from "./shared-shell.js";
const { ensureSharedShell } = SS;
const focusElementSafely = e => (SS.focusElementSafely ? SS.focusElementSafely(e) : Boolean(e?.focus && !e.hidden && !e.disabled && (e.focus(), 1)));
const scheduleElementFocus = (g, c) => (SS.scheduleElementFocus ? SS.scheduleElementFocus(g, c) : (focusElementSafely(typeof g === "function" ? g() : g), () => {}));
const syncDisclosureTrigger = (e, o) => (SS.syncDisclosureTrigger ? SS.syncDisclosureTrigger(e, o) : false);
import {
  $, $$, coreHooks, lazyHooks, sharedRefs, HIJRI_CONFIG, HIJRI_MONTHS, WUDU_STEPS, WORSHIP_HISTORY_KEY,
  EXCUSED_PAUSE_ACTIVE_KEY, readExcusedPauseActive, invalidateExcusedPauseActiveCache as _invEP, LINKED_BACKUP_ACTIVE_KEY, isLinkedBackupActiveCached, invalidateLinkedBackupActiveCache, MAFATIH_MANIFEST_HASHES_KEY,
  notifyBackupDataChanged, readLocalStorageJson, writeLocalStorageJson,
  QADA_LEDGER_KEY, TASBIH_STATE_KEY, HIJRI_OFFSET_KEY, LEGACY_HIJRI_OVERRIDE_KEY,
  HIJRI_OFFSET_MIN, HIJRI_OFFSET_MAX, READER_FONT_SIZE_KEY, READER_PREFS_KEY, BOOKMARKS_KEY, COLLECTIONS_KEY,
  READING_PROGRESS_KEY, ALERT_PREFS_KEY, THEME_KEY, CONTRAST_KEY, CALC_SETTINGS_KEY,
  LEGACY_COORDS_KEY, LEGACY_COORDS_SOURCE_KEY, SHURUQ_TOGGLE_KEY, ASR_FADILA_TOGGLE_KEY, ISHA_OPT_TOGGLE_KEY,
  normalizeAlertPrefs, ALERT_CATCHUP_MS, READER_FONT_MIN, READER_FONT_MAX, READER_FONT_DEFAULT,
  READER_LINE_HEIGHTS, READER_LINE_HEIGHT_DEFAULT, READER_KEEP_AWAKE_DEFAULT, READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT, hasResolvedLocation, LOCATION_STORAGE_KEY, LOCATION_SETTINGS_KEY,
  IP_GEOLOCATION_ENDPOINT, IP_GEOLOCATION_TIMEOUT_MS,
  TIMER_FILTERS_STORAGE_KEY, state, ic, setSvgIcon, announceStatus,
  isPlainRecord, safeGetStorageItem, safeSetStorageItem, safeRemoveStorageItem, formatArCount, normAr, normalizeUiDigits,
  isolateLtr, isIosDevice, isIosSafariBrowser, getRequiredDetailBuckets
} from "./state.js";

const DAY_MS = 86400000;
const _false = () => false;
const dayMatchCache = new Map();

const _ch = k => (...a) => coreHooks[k]?.(...a);
const _chf = (k, fb) => (...a) => typeof coreHooks[k] === "function" ? coreHooks[k](...a) : fb(...a);
const _lh = k => (...a) => lazyHooks[k]?.(...a);
const invalidateWorshipCache = (...a) => { coreHooks.invalidateSunsetBoundaryCache?.(); state.stations = []; state.stationsDayKey = null; return coreHooks.invalidateWorshipCache?.(...a); };
const renderWorshipTimes = _ch("renderWorshipTimes");
const refreshWorshipProgressUI = _ch("refreshWorshipProgressUI");
const renderLibraryTab = _ch("renderLibraryTab");
const renderOfflineLibraryCard = _ch("renderOfflineLibraryCard");
const refreshOfflinePackStatus = _ch("refreshOfflinePackStatus");
function openGlobalSearchModal(triggerEl = null) {
  if (typeof coreHooks.openGlobalSearchModal === "function" && coreHooks.openGlobalSearchModal !== openGlobalSearchModal) return coreHooks.openGlobalSearchModal(triggerEl);
  closeHeaderPopovers(); dismissToast();
  if (typeof window !== "undefined" && window.location) window.location.href = "/calendar";
}
function getEffectiveAlertPrefs(override) { return normalizeAlertPrefs(override || state.alertPrefs); }

ensureSharedShell();

function resetToastAction(btn) {
  if (!btn) return;
  btn.hidden = true; btn.textContent = ""; btn.onclick = null;
}
function dismissToast() {
  clearTimeout(toast._t); toast._t = null;
  const el = $("#snack"); if (el) el.hidden = true;
  resetToastAction($("#snackActionBtn"));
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
      resetToastAction(actionBtn);
    }
  }
  snack.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(dismissToast, Number.isFinite(opts.duration) ? opts.duration : (hasAction ? 6000 : 2600));
  if (opts.announce !== false) {
    const announceMsg = typeof opts.announceText === "string" ? opts.announceText : msg;
    if (announceMsg) {
      announceStatus(announceMsg, {
        politeness: (variant === "error" || variant === "warn") ? "assertive" : "polite"
      });
    }
  }
}

/* Theme & High-Contrast Mode */
function applyTheme(t, persist = true) {
  const mode = t === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  const themeMeta = $("#themeMeta");
  if (themeMeta) {
    const sepia = document.documentElement.getAttribute("data-reader-surface") === "sepia";
    themeMeta.content = mode === "dark" ? (sepia ? "#211B14" : "#0F1512") : (sepia ? "#F6EFE0" : "#F5FBF8");
  }
  const settingsToggle = $("#settingsThemeToggle");
  if (settingsToggle) settingsToggle.checked = mode === "dark";
  if (persist) { safeSetStorageItem(THEME_KEY, mode); notifyBackupDataChanged(); }
}
const contrastMQ = typeof window !== "undefined" && window.matchMedia?.("(prefers-contrast: more)");
function isHighContrastActive() {
  const attr = document.documentElement.getAttribute("data-contrast");
  return attr === "high" ? true : attr === "normal" ? false : Boolean(contrastMQ?.matches);
}
function syncContrastBtn() {
  const el = $("#settingsContrastToggle");
  if (el) el.checked = isHighContrastActive();
}
function applyContrast(mode, persist = true) {
  const explicit = mode === "high" || mode === "normal", eff = explicit ? mode : contrastMQ?.matches ? "high" : "";
  eff ? document.documentElement.setAttribute("data-contrast", eff) : document.documentElement.removeAttribute("data-contrast");
  if (persist) {
    explicit ? safeSetStorageItem(CONTRAST_KEY, mode) : safeRemoveStorageItem(CONTRAST_KEY);
    notifyBackupDataChanged();
  }
  syncContrastBtn();
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") {
  applyTheme(safeGetStorageItem(THEME_KEY) || "light", false);
  applyContrast(safeGetStorageItem(CONTRAST_KEY), false);
}
if (contrastMQ?.addEventListener) contrastMQ.addEventListener("change", () => { if (!safeGetStorageItem(CONTRAST_KEY)) applyContrast(null, false); });

const ISO_DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SIGNED_INT_RE = /^[+-]?\d+$/;

const OVERLAYS_CSS_HREF = "./assets/css/overlays.min.css?v=20";
const TASBIH_SHARED_CSS_HREF = "./assets/css/tasbih-shared.min.css?v=20";
const VERIFY_BADGE_CSS_HREF = "./assets/css/verify-badge.min.css?v=20";
const ALERT_CARD_SHARED_CSS_HREF = "./assets/css/alert-card-shared.min.css?v=20";
const DEED_SHARED_CSS_HREF = "./assets/css/deed-shared.min.css?v=20";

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
function _mkCss(href, sel = `link[href^="${href.split("?")[0]}"]`, key = "") {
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
const ensureTasbihCss = _mkCss(TASBIH_SHARED_CSS_HREF);
const ensureVerifyBadgeCss = _mkCss(VERIFY_BADGE_CSS_HREF);
const ensureAlertCardCss = _mkCss(ALERT_CARD_SHARED_CSS_HREF);
const ensureDeedSharedCss = _mkCss(DEED_SHARED_CSS_HREF);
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
const getNotifPermission = () => (typeof window !== "undefined" && ("Notification" in window) ? Notification.permission : "");
const canExpandNotifPopover = () => {
  const perm = getNotifPermission();
  return perm === "denied" || (normalizeAlertPrefs(state.alertPrefs).enabled !== false && perm === "granted");
};
const canExpandPopover = id => id !== "notifPopover" || (normalizeAlertPrefs(state.alertPrefs).enabled !== false && getNotifPermission() === "granted");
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
if (typeof document !== "undefined") {
  document.addEventListener("click", e => {
    if (!HEADER_POPOVERS.some(p => e.target?.closest?.(p.wrap))) closeHeaderPopovers();
  });
  document.addEventListener("focusin", e => {
    if (!HEADER_POPOVERS.some(p => e.target?.closest?.(p.wrap))) closeHeaderPopovers();
  });
}
function showPrayerNotification(title, options) {
  if (getNotifPermission() !== "granted") return false;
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
  const perm = getNotifPermission();
  const active = alertsEnabled && perm === "granted";
  let label = "تفعيل الإشعارات", title = label;
  if (perm === "denied") { label = "الإشعارات محظورة — عرض خطوات التفعيل"; title = "الإشعارات محظورة"; }
  else if (active) { label = title = "الإشعارات مفعّلة"; }
  else if (alertsEnabled && !perm) { label = title = "إشعارات النظام غير مدعومة"; }
  if (icon) setSvgIcon(icon, active ? "notifications_active" : "notifications");
  const canExpand = active || perm === "denied", panel = $("#notifPopover");
  btn.classList.toggle("is-active", active);
  btn.setAttribute("aria-label", label);
  btn.title = title;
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
    window.history?.replaceState?.(null, "", cleanUrl);
    setTimeout(() => handlePlayAdhanTrigger(prayerId, ""), 0);
  } catch {}
})();
if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;
bindModalWarmup($("#notifBtn"), "notif");
const notifCloseBtnEl = $("#notifCloseBtn");
if (notifCloseBtnEl) notifCloseBtnEl.onclick = e => {
  e.stopPropagation();
  closeHeaderPopovers();
  $("#notifBtn")?.focus();
};

const isValidHijriYM = (y, m) => Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12;
const isValidHijriObj = o => Boolean(o && typeof o === "object" && isValidHijriYM(o.year, o.month) && Number.isInteger(o.day) && o.day >= 1 && o.day <= 30);

function applyHijriMonthsTable(payload) {
  if (!isPlainRecord(payload)) {
    return { applied: false, count: 0, changed: false, version: HIJRI_CONFIG.tableVersion || 0 };
  }
  let count = 0;
  let changed = false;
  const assignLen = (y, m, len) => {
    if ((len !== 29 && len !== 30) || !isValidHijriYM(y, m)) return;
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
  if (typeof payload.anchorGregorian === "string" && ISO_DATE_KEY_RE.test(payload.anchorGregorian)) {
    if (HIJRI_CONFIG.anchorGregorian !== payload.anchorGregorian) changed = true;
    HIJRI_CONFIG.anchorGregorian = payload.anchorGregorian;
  }
  if (isValidHijriObj(payload.anchorHijri)) {
    const { year, month, day } = payload.anchorHijri;
    const a = HIJRI_CONFIG.anchorHijri;
    if (a.year !== year || a.month !== month || a.day !== day) changed = true;
    HIJRI_CONFIG.anchorHijri = { year, month, day };
  }
  if (count > 0) {
    HIJRI_CONFIG.tableVersion = Number.isInteger(payload.version) && payload.version > 0 ? payload.version : 1;
    HIJRI_CONFIG.tableSource = "external";
  }
  return { applied: count > 0, count, changed, version: HIJRI_CONFIG.tableVersion || 0 };
}

function parseIntlDigits(raw) {
  const ascii = normalizeUiDigits(raw ?? "").replace(/[^\d]/g, "");
  return ascii ? Number.parseInt(ascii, 10) : NaN;
}

function createIntlUmmAlQuraEngine() {
  const MEAN_LUNAR_MONTH = 29.530588853, REF_YEAR = 1448, REF_UTC_DAY = Math.floor(Date.UTC(2026, 5, 16) / DAY_MS);
  const monthStartCache = new Map(), monthLenCache = new Map(), utcDayCache = new Map();
  let initialized = false, formatter = null, supportedFlag = false;
  function formatUtcDayRaw(utcDay) {
    if (!formatter) return null;
    try {
      const parts = formatter.formatToParts(new Date(utcDay * DAY_MS + 43200000));
      let year = NaN, month = NaN, day = NaN;
      for (const p of parts) {
        if (p.type === "year") year = parseIntlDigits(p.value);
        else if (p.type === "month") month = parseIntlDigits(p.value);
        else if (p.type === "day") day = parseIntlDigits(p.value);
      }
      const res = { year, month, day };
      return isValidHijriObj(res) && year >= 1300 && year <= 1600 ? res : null;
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
    const probeUtcDay = Math.floor(Date.UTC(2026, 11, 10) / DAY_MS);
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
    return supportedFlag ? formatUtcDay(Math.floor(Date.UTC(gy, gm - 1, gd) / DAY_MS)) : null;
  }
  function getMonthStartUtcDay(y, m) {
    ensureInitialized();
    if (!supportedFlag || !isValidHijriYM(y, m)) return null;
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
    if (!supportedFlag || !isValidHijriYM(y, m)) return null;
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
    fromGregorian, getMonthStartUtcDay, getMonthLength
  };
}

const HIJRI_INTL = createIntlUmmAlQuraEngine();
Object.defineProperty(HIJRI_CONFIG, "calendarEngine", {
  get() { return HIJRI_INTL.engine; },
  enumerable: true,
  configurable: true
});

function utcDayToLocalDate(utcDay) {
  const d = new Date(utcDay * DAY_MS);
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
  const intlLen = HIJRI_INTL.getMonthLength(y, m);
  return (intlLen === 29 || intlLen === 30) ? intlLen : tabularMonthLen(y, m);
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
    if (++m > 12) { m = 1; y++; }
  }
  days += end.day;
  return sign * days;
}

function addHijriDays(h, delta) {
  let { year, month, day } = h;
  day += delta;
  let len;
  while (day > (len = monthLen(year, month))) {
    day -= len;
    if (++month > 12) { month = 1; year++; }
  }
  while (day < 1) {
    if (--month < 1) { month = 12; year--; }
    day += monthLen(year, month);
  }
  return { year, month, day };
}

function getActiveTimeZone() {
  return typeof state.location?.tz === "string" ? state.location.tz.trim() : "";
}

function getSharedSunsetBoundaries(now = new Date()) {
  return typeof coreHooks.getSunsetBoundaries === "function"
    ? coreHooks.getSunsetBoundaries(now, state.coords, state.calcSettings || DEFAULT_CALC_SETTINGS, getActiveTimeZone())
    : null;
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
  return prevBoundary && ref < prevBoundary ? -1 : 0;
}

function getIslamicDayContext(now = new Date(), timesOverride = null) {
  const ref = now instanceof Date ? now : new Date(now);
  let pt = timesOverride?.pt || null;
  let prevPt = timesOverride?.prevPt || null;
  let nextPt = timesOverride?.nextPt || null;

  if (!pt) {
    let base = null;
    if (typeof coreHooks.getCachedBaseTimes === "function") {
      const cached = coreHooks.getCachedBaseTimes(ref);
      base = cached?.baseTimes || null;
      pt = base?.pt || null;
      if (!prevPt && cached?.prevBaseTimes) prevPt = cached.prevBaseTimes.pt;
      if (!nextPt && cached?.nextBaseTimes) nextPt = cached.nextBaseTimes.pt;
    } else if (typeof coreHooks.getBaseTimes === "function") {
      base = coreHooks.getBaseTimes(ref);
      pt = base?.pt || base;
    } else {
      base = getSharedSunsetBoundaries(ref);
      if (base) pt = base.pt || { sunset: base.sunset, fajr: base.fajr };
    }
    if (!prevPt && base?.prevSunset) prevPt = { sunset: base.prevSunset };
    if (!nextPt && base?.nextFajr) nextPt = { fajr: base.nextFajr };
  }

  const activeTz = getActiveTimeZone();
  const { civilDate: _cd, shiftedCivilDate, ...phaseRest } = resolveIslamicDayContext({ now: ref, pt, prevPt, nextPt, timeZone: activeTz });
  const { rollover, shiftedGreg } = phaseRest;

  const autoHijri = computeAutoHijriDate(ref, rollover, activeTz);
  const hijriDate = autoHijri ? addHijriDays(autoHijri, getHijriOffset()) : (state.hijri || null);
  const hijriKey = hijriDate ? getHijriDateKey(hijriDate) : "";
  const gregKey = shiftedCivilDate?.key || TzDate.formatCivilDateKey(shiftedGreg.getUTCFullYear(), shiftedGreg.getUTCMonth() + 1, shiftedGreg.getUTCDate());
  return {
    ...phaseRest,
    islamicDayKey: hijriKey || gregKey,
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
  return TzDate.formatCivilDateKey(h.year, h.month, h.day);
}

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

function gregorianToAnchorHijri(gy, gm, gd) {
  const anchor = parseIsoDateKeyParts(HIJRI_CONFIG.anchorGregorian);
  if (!anchor || !HIJRI_CONFIG.anchorHijri) return null;
  const diff = Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(anchor.year, anchor.month - 1, anchor.day)) / DAY_MS);
  return addHijriDays(HIJRI_CONFIG.anchorHijri, diff);
}

function gregorianKeyToHijriKey(gregKey, offset = null) {
  const parts = parseIsoDateKeyParts(gregKey);
  if (!parts || parts.year < 1900 || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) return "";
  const { year: gy, month: gm, day: gd } = parts;
  const baseHijri = (HIJRI_INTL.supported && HIJRI_INTL.fromGregorian(gy, gm, gd)) || gregorianToAnchorHijri(gy, gm, gd);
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
const loadProgressStore = _chf("loadProgressStore", _fallbackReadWorshipHistory);
const getItemProgress = _chf("getItemProgress", _fallbackGetItemProgress);
const setStepChecked = _chf("setStepChecked", _fallbackSetStepChecked);
const toggleItemCompleteAll = _chf("toggleItemCompleteAll", _fallbackToggleItemCompleteAll);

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

function getIslamicDayKey(now) {
  const h = resolveHijriDate(now);
  const hk = h ? getHijriDateKey(h) : "";
  if (hk) return hk;
  const ref = isValidDateObj(now) ? now : new Date();
  return getIslamicDayContext(ref).islamicDayKey;
}

const _readWorshipHistoryFallback = () => (state.excusedPauseActive = readExcusedPauseActive(), state.worshipHistory = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true }));
const loadWorshipHistory = _chf("loadWorshipHistory", _readWorshipHistoryFallback);
const saveWorshipHistory = _ch("saveWorshipHistory");
const flushWorshipHistorySave = _chf("flushWorshipHistorySave", _false);
const flushPendingTasbihPersistence = _chf("flushPendingTasbihPersistence", () => Boolean(coreHooks.flushTasbihStateSave?.()));
const computeWorshipStreaks = _chf("computeWorshipStreaks", () => ({ currentStreak: 0, commitmentDays: 0, longestStreak: 0, fastedDays: 0, todayCompletedPrayers: 0, todayAllObligatory: false, todayExcused: false, todayDhikrTotal: 0, todayTasbihSessions: 0 }));
const resetWorshipHistory = _ch("resetWorshipHistory");
const syncStationToWorshipHistory = _ch("syncStationToWorshipHistory");
const recordWorshipDhikr = _ch("recordWorshipDhikr");
const isWorshipDayExcused = _chf("isWorshipDayExcused", _false);
const setWorshipDayExcused = _ch("setWorshipDayExcused");
const setExcusedPauseActive = _chf("setExcusedPauseActive", _false);
const rehydrateWorshipHistoryInPlace = _chf("rehydrateWorshipHistoryInPlace", _readWorshipHistoryFallback);

function formatHijriOffsetTag(offset) {
  return offset > 0 ? `+${offset}` : String(offset);
}

function normalizeHijriOffset(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= HIJRI_OFFSET_MIN && val <= HIJRI_OFFSET_MAX ? val : 0;
  }
  const str = String(val ?? "").trim();
  if (!SIGNED_INT_RE.test(str)) return 0;
  const parsed = Number.parseInt(str, 10);
  if (!Number.isInteger(parsed) || parsed < HIJRI_OFFSET_MIN || parsed > HIJRI_OFFSET_MAX) return 0;
  return parsed;
}

function readHijriOffset() {
  const raw = safeGetStorageItem(HIJRI_OFFSET_KEY);
  if (raw === null) return 0;
  const normalized = normalizeHijriOffset(raw);
  if (String(normalized) !== raw.trim() && !(normalized > 0 && raw.trim() === `+${normalized}`)) {
    safeSetStorageItem(HIJRI_OFFSET_KEY, String(normalized));
  }
  return normalized;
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
  return gregorianToAnchorHijri(civil.year, civil.month, civil.day);
}

function migrateLegacyHijriOverride(now = new Date()) {
  const rawLegacy = safeGetStorageItem(LEGACY_HIJRI_OVERRIDE_KEY);
  if (rawLegacy === null) return null;
  const hasModern = safeGetStorageItem(HIJRI_OFFSET_KEY) !== null;
  safeRemoveStorageItem(LEGACY_HIJRI_OVERRIDE_KEY);
  if (hasModern) return null;

  let migrated = 0;
  const trimmed = String(rawLegacy).trim();
  if (SIGNED_INT_RE.test(trimmed)) {
    migrated = normalizeHijriOffset(trimmed);
  } else {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === "number") {
        migrated = normalizeHijriOffset(parsed);
      } else if (isPlainRecord(parsed)) {
        if (parsed.offset !== undefined) {
          migrated = normalizeHijriOffset(parsed.offset);
        } else if (isValidHijriObj(parsed)) {
          const delta = diffHijriDays(computeAutoHijriDate(now), { year: parsed.year, month: parsed.month, day: parsed.day });
          migrated = normalizeHijriOffset(delta);
        }
      }
    } catch {}
  }
  safeSetStorageItem(HIJRI_OFFSET_KEY, String(migrated));
  return migrated;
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
  const btn = $("#hijriOffsetBtn");
  const dateText = formatHijriDateAr(state.hijri);
  if (label) {
    label.textContent = dateText;
    if (dateText) {
      label.removeAttribute("data-sk");
      label.removeAttribute("aria-hidden");
    }
  }
  if (btn) {
    const visibleParts = [dateText];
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
  const wasViewingToday = Boolean(state.viewHijri && state.viewHijri.year === prevHijri.year && state.viewHijri.month === prevHijri.month);
  const wasSelectingToday = Boolean(state.selectedDay && compareHijriDates(state.selectedDay, prevHijri) === 0);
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
      lazyHooks.refreshActiveReaderOnVisible?.({ dateObj: state.hijri });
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
  safeSetStorageItem(HIJRI_OFFSET_KEY, String(nextOffset));
  safeRemoveStorageItem(LEGACY_HIJRI_OVERRIDE_KEY);
  notifyBackupDataChanged();
  state.hijri = addHijriDays(computeAutoHijriDate(), nextOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  state.trackerSelectedDateKey = null;
  flushWorshipHistorySave();
  if (delta !== 0) {
    if (state.worshipHistory) {
      state.worshipHistory = coreHooks.shiftHijriWorshipHistoryKeys ? coreHooks.shiftHijriWorshipHistoryKeys(state.worshipHistory, delta) : state.worshipHistory;
      saveWorshipHistory(undefined, { forcePrune: true });
    }
    try {
      const parsedQada = readLocalStorageJson(QADA_LEDGER_KEY, null, { plainObject: true });
      const normQada = coreHooks.normalizeQadaLedger;
      const sourceLedger = typeof normQada === "function"
        ? (parsedQada ? normQada(parsedQada) : (state.qadaLedger ? normQada(state.qadaLedger) : null))
        : (parsedQada || state.qadaLedger || null);
      if (sourceLedger && (sourceLedger.lastReconciledDate || sourceLedger.reconciledDates?.length > 0)) {
        const shiftedLedger = coreHooks.shiftQadaLedgerDates ? coreHooks.shiftQadaLedgerDates(sourceLedger, delta) : sourceLedger;
        state.qadaLedger = shiftedLedger;
        writeLocalStorageJson(QADA_LEDGER_KEY, shiftedLedger);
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
  lazyHooks.refreshActiveReaderOnVisible?.({ dateObj: state.hijri });
  if (state.activeModal?.isMonthlyTimetable) lazyHooks.renderMonthlyTimetableBody?.();
  toast(nextOffset === 0 ? "تمت إعادة التاريخ الهجري إلى الوضع الافتراضي" : `تم تعديل التاريخ الهجري (${isolateLtr(formatHijriOffsetTag(nextOffset))})`);
}

function syncTabsAfterHijriChange({ includeTimes = false, allowUndefinedCalendar = false } = {}) {
  if (!state.dirtyTabs || typeof state.dirtyTabs !== "object") state.dirtyTabs = {};
  if (!state.renderedTabs || typeof state.renderedTabs !== "object") state.renderedTabs = {};
  const activeTab = state.activeTab;
  const syncTab = (tab, renderFn, isActive = activeTab === tab) => {
    if (isActive) { renderFn?.(); state.renderedTabs[tab] = true; state.dirtyTabs[tab] = false; }
    else state.dirtyTabs[tab] = true;
  };
  syncTab("calendar", null, activeTab === "calendar" || (allowUndefinedCalendar && activeTab === undefined));
  syncTab("tracker", renderTrackerTab);
  if (includeTimes && activeTab === "times") renderWorshipTimes();
  syncTab("library", renderLibraryTab);
}

function syncHijriRollover(now = new Date()) {
  if (!state.hijri) return false;
  const dayCtx = getIslamicDayContext(now);
  const nextHijri = dayCtx.hijriDate || addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  if (compareHijriDates(nextHijri, state.hijri) === 0) return false;
  flushPendingTasbihPersistence();
  applyHijriDateUpdatePreservingSelection(nextHijri);
  invalidateWorshipCache();
  dayMatchCache.clear();
  lazyHooks.clearMonthlyTimetableCache?.();
  syncHijriDisplay();
  loadProgressStore();

  syncTabsAfterHijriChange({ includeTimes: true, allowUndefinedCalendar: true });
  lazyHooks.refreshActiveReaderOnVisible?.({ dateObj: state.hijri });
  if (state.activeModal?.isMonthlyTimetable) {
    lazyHooks.renderMonthlyTimetableBody?.();
  }
  if (state.activeTab !== "times") {
    triggerBackgroundAlertSync({ now, force: true });
  }

  return true;
}

function getLocationPillText(loc = state.location) {
  if (!hasResolvedLocation(loc, loc === state.location ? state.coords : null)) {
    return state.locationStatus === "resolving" ? "" : "اختر مدينتك";
  }
  if (loc.source === "ip") return `${loc.cityAr || "موقع تقريبي"} (تقريبي)`;
  return loc.cityAr || "موقع محفوظ";
}

const LOCATION_SOURCE_LABELS = Object.freeze({
  gps: "GPS",
  ip: "موقع تقريبي (IP)",
  nominatim: "بحث عبر الإنترنت",
  catalog: "من القائمة",
  manual: "إحداثيات يدوية",
  unset: "غير محدد"
});
function getLocationSourceLabel(source) {
  return LOCATION_SOURCE_LABELS[source] || "غير محدد";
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
    source: loc.source || "manual"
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
  writeLocalStorageJson(LOCATION_SETTINGS_KEY, next);
  return next;
}

function persistLocation(loc) {
  const payload = buildLocationPayload(loc);
  try {
    const serialized = JSON.stringify(payload);
    safeSetStorageItem(LOCATION_STORAGE_KEY, serialized);
    safeSetStorageItem(LEGACY_COORDS_KEY, serialized);
    safeSetStorageItem(LEGACY_COORDS_SOURCE_KEY, payload.source);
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
  const loc = state.location, resolved = hasResolvedLocation(loc, state.coords), resolving = !resolved && state.locationStatus === "resolving";
  const ds = typeof document !== "undefined" && document.documentElement?.dataset;
  if (ds) resolving ? (ds.locResolving = "1") : delete ds.locResolving;
  const pillText = getLocationPillText(loc);
  const fullLabel = resolved ? (loc.countryAr ? `${loc.cityAr}، ${loc.countryAr}` : pillText) : (resolving ? "" : "لم يُحدّد الموقع بعد");
  const setSk = (el, txt) => {
    if (!el) return;
    if (resolving) { el.setAttribute("data-sk", ""); el.setAttribute("aria-hidden", "true"); el.textContent = "\u00A0"; }
    else { el.removeAttribute("data-sk"); el.removeAttribute("aria-hidden"); el.textContent = txt; }
  };
  setSk($("#settingsLocationSummary"), fullLabel);
  syncSettingsCalcSummary();

  const refs = typeof coreHooks.getHeroRefs === "function" ? coreHooks.getHeroRefs() : null;
  if (refs && refs.locPill && refs.locPillText) {
    refs.locPill.classList.toggle("is-loc-loading", resolving);
    refs.locPill.classList.toggle("is-loc-unset", !resolved && !resolving);
    setSk(refs.locPillText, pillText);
    const aria = resolving
      ? "جارٍ تحديد الموقع — اضغط لاختيار المدينة يدوياً"
      : buildAccessibleButtonLabel([pillText], resolved ? `الموقع الحالي: ${fullLabel} — اضغط لتغيير الموقع` : "اختر مدينتك لتحديد أوقات الصلاة");
    refs.locPill.setAttribute("aria-label", aria);
    refs.locPill.title = aria;
  }

  syncNotifBtn();

  const modalOpen = !$("#modalRoot")?.hidden;
  if (state.locationDialogOpen && modalOpen) lazyHooks.syncLocationDialogUI?.(loc, pillText);
  if (state.qiblaDialogOpen && modalOpen) refreshQiblaLocationUI();
  if (state.calcDialogOpen && modalOpen) sharedRefs.activeCalcHubGuard?.syncLocation?.(loc, pillText);
}

function syncLocationTimezoneEffects(options = {}) {
  const { syncUI = false, deferWorshipReflow = false } = options || {};
  coreHooks.invalidateWorshipCache(); coreHooks.loadHijriDate(); coreHooks.dayMatchCache?.clear?.();
  lazyHooks.clearMonthlyTimetableCache?.(); loadProgressStore();
  if (syncUI) coreHooks.syncLocationUI();
  deferWorshipReflow && typeof coreHooks.scheduleDeferredLocationReflow === "function" ? coreHooks.scheduleDeferredLocationReflow() : coreHooks.renderWorshipTimes();
  if (state.activeModal?.isMonthlyTimetable) lazyHooks.renderMonthlyTimetableBody?.();
  state.renderedTabs.tracker ? coreHooks.renderTrackerTab?.() : (state.dirtyTabs.tracker = true);
  if (state.activeTab === "calendar" && state.renderedTabs.calendar) { coreHooks.renderCalendarPage?.(); state.dirtyTabs.calendar = !state.dataLoaded; } else state.dirtyTabs.calendar = true;
  if (state.activeTab === "library" && state.renderedTabs.library) { coreHooks.renderLibraryTab?.(); state.dirtyTabs.library = false; } else state.dirtyTabs.library = true;
  coreHooks.triggerBackgroundAlertSync?.({ force: true });
  activePageConfig?.onLocationUpdated?.();
}

function migrateLegacyLocationIfNeeded() {
  if (!state.locationNeedsMigration || !state.cities.length) return false;
  const prevTz = state.location.tz || "";
  const nearest = typeof lazyHooks.findNearestCity === "function" ? lazyHooks.findNearestCity(state.location.lat, state.location.lng, state.cities) : null;
  if (nearest && nearest.city) {
    state.location.cityAr = nearest.city.cityAr; state.location.countryAr = nearest.city.countryAr || "";
    if (!state.location.tz && nearest.city.tz) state.location.tz = nearest.city.tz;
  } else { state.location.cityAr = "موقع محفوظ"; state.location.countryAr = ""; }
  state.locationNeedsMigration = false;
  persistLocation(state.location); syncLocationUI();
  if (state.location.tz && state.location.tz !== prevTz) coreHooks.syncLocationTimezoneEffects();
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
  const pos = ms > 0 ? ms : ms + DAY_MS;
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
    writeLocalStorageJson(CALC_SETTINGS_KEY, normalized);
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

const _fbPendingPractice = it => Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text");
const _fbCanonicalShelf = it => it?.main?.trim() || it?.type?.trim() || "الأدعية المأثورة";
const isPublishablePractice = _chf("isPublishablePractice", it => Boolean(it && it.entry_kind === "practice" && it.content_status === "complete" && it.schedule_mode !== "excluded" && it.canonical_id == null));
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
const isPendingTextPractice = _chf("isPendingTextPractice", _fbPendingPractice);
const isStructuralNote = it => Boolean(it && it.entry_kind === "structural_note");
const isReferenceNote = it => Boolean(it && it.entry_kind === "reference_note");
const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;
const hasValidArabicString = text => typeof text === "string" && ARABIC_LETTER_RE.test(text.trim());
const hasArabicText = it => Boolean(it && hasValidArabicString(it.arabic_text));
const getCanonicalShelf = _chf("getCanonicalShelf", _fbCanonicalShelf);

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
          if (state.calcDialogOpen) sharedRefs.activeCalcHubGuard?.syncForm?.(undoSnapshot);
        }
      });
    } else {
      toast(options.message);
    }
  }
  return normalized;
}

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

const _fbNormArSearch = s => { const t = normAr(s); return t ? t.toLowerCase().replace(/\s+/g, " ").trim() : ""; };
const _fbMatchesAllTokens = (t, toks) => toks.every(x => t.includes(x));
const normArSearch = _chf("normArSearch", _fbNormArSearch);
const getItemTemporalLabel = _chf("getItemTemporalLabel", () => "مطلق");
const getItemSearchFields = _chf("getItemSearchFields", () => null);
const precomputeSearchFields = _ch("precomputeSearchFields");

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

const itemDetailCache = new Map();

const HTML_ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch]);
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
  if (opts.wuduFirst) {
    mapped.unshift(wuduItem);
    return mapped;
  }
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
  const bottomNav = $("#bottomNav");
  const fab = $("#tasbihFab");
  const stickyBar = $("#stickyClockBar");
  for (const el of [$("header"), $("main"), bottomNav, $("#readerTasbihFab"), $("#readerScrollTopBtn")]) {
    if (el) el.inert = isInert;
  }
  if (fab && (!bottomNav || !bottomNav.contains(fab))) fab.inert = isInert;
  if (stickyBar) stickyBar.inert = isInert ? true : !stickyBar.classList.contains("is-visible");
  if (typeof document !== "undefined" && document.body) document.body.style.overflow = isInert ? "hidden" : "";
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
let cancelModalFocus = null;
let pendingReaderPrefetchController = null;

let _modalEventsBound = false;
function ensureModalDomReady() {
  const root = SS.ensureModalRoot?.() || $("#modalRoot");
  if (root && !_modalEventsBound) {
    _modalEventsBound = true;
    const c = $("#dlgCloseBtn"); if (c) c.onclick = () => closeModal({ triggerEl: c });
    const s = $("#dlgSourceBtn"); if (s) s.onclick = () => toggleDlgSourcePopover();
    const sc = $("#modalScrim"); if (sc) sc.onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });
    const dlg = $("#modalDialog");
    if (dlg) dlg.addEventListener("click", e => {
      const sp = $("#dlgSourcePopover"), sb = $("#dlgSourceBtn");
      if (sp && !sp.hidden && !sp.contains(e.target) && (!sb || !sb.contains(e.target))) closeDlgSourcePopover(false);
    });
  }
  return root;
}

function showModal(triggerEl, options = {}) {
  closeHeaderPopovers();
  if (!options.preserveToast) dismissToast();
  modalOnClose = typeof options.onClose === "function" ? options.onClose : null;
  const root = ensureModalDomReady();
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
    cancelModalFocus?.();
    cancelModalFocus = scheduleElementFocus(
      () => {
        const initial = typeof options.initialFocusEl === "function"
          ? options.initialFocusEl()
          : options.initialFocusEl;
        if (
          initial &&
          typeof initial.focus === "function" &&
          !(typeof Node !== "undefined" && initial instanceof Node && !initial.isConnected) &&
          !initial.hidden &&
          !initial.disabled &&
          !initial.inert &&
          !initial.closest?.("[hidden], [inert]")
        ) {
          return initial;
        }
        return $("#dlgCloseBtn") || getDialogFocusables($("#modalDialog"))[0] || $("#modalDialog");
      },
      () => Boolean(root && !root.hidden)
    );
  }, options.extraCss);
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
  for (const k of ["locationDialogOpen", "calcDialogOpen", "qiblaDialogOpen", "backupDialogOpen"]) state[k] = flag === k;
  closeDlgSourcePopover(false);
  const root = flag === "__close__" ? $("#modalRoot") : ensureModalDomReady();
  const srcBtn = $("#dlgSourceBtn");
  if (srcBtn) srcBtn.hidden = true;
  if (root) root.classList.remove("modal-root--sheet", "modal-root--timetable");
  if (typeof prevOnClose === "function") { try { prevOnClose(); } catch {} }
}
function syncProgressViews(dateKey) {
  if (dateKey === getHijriDateKey(state.hijri)) {
    refreshWorshipProgressUI();
    state.renderedTabs.library ? renderLibraryTab() : (state.dirtyTabs.library = true);
  }
  state.renderedTabs.tracker ? renderTrackerTab() : (state.dirtyTabs.tracker = true);
  if (!state.renderedTabs.calendar) state.dirtyTabs.calendar = true;
}
function openItemModal(it, opts = {}) { return openItemReader(it, opts); }
const syncDlgSourceButton = _ch("syncDlgSourceButton");
function closeModal(o) {
  if (!(o && o.force === true) && state.calcDialogOpen && lazyHooks.handleCalcDirtyCloseAttempt?.(o)) return;
  cancelModalFocus?.();
  cancelModalFocus = null;
  resetSharedModalState("__close__");
  const root = $("#modalRoot");
  if (!root || root.hidden) return;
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
function openConfirmModal(options = {}) {
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) {
    if (typeof options.onMissingDialog === "function") options.onMissingDialog();
    return false;
  }
  const bodyClass = options.bodyClass || "tasbih-submodal-body";
  const actionsClass = options.actionsClass || "tasbih-submodal-actions";
  const messageClass = options.messageClass || "tasbih-reset-confirm-text";
  const messageIdAttr = options.messageId ? ` id="${escapeHtml(options.messageId)}"` : "";
  const messageBody = options.messageHtml !== undefined ? options.messageHtml : "";
  const reminderHtml = options.reminderText
    ? `<p class="${escapeHtml(options.reminderClass || "history-reset-reminder")}">${escapeHtml(options.reminderText)}</p>`
    : "";
  const cancelId = options.cancelId || "confirmCancelBtn";
  const confirmId = options.confirmId || "confirmOkBtn";
  const confirmContent = options.confirmHtml !== undefined
    ? options.confirmHtml
    : escapeHtml(options.confirmLabel || "تأكيد");
  dlgTitle.textContent = options.title || "";
  dlgBody.innerHTML = `<div class="${escapeHtml(bodyClass)}"><p class="${escapeHtml(messageClass)}"${messageIdAttr}>${messageBody}</p>${reminderHtml}<div class="${escapeHtml(actionsClass)}"><button type="button" class="btn outlined sl" id="${escapeHtml(cancelId)}">${escapeHtml(options.cancelLabel || "إلغاء")}</button><button type="button" class="btn btn-danger sl" id="${escapeHtml(confirmId)}">${confirmContent}</button></div></div>`;
  if (options.messageHtml === undefined && options.messageText !== undefined) {
    const msgEl = options.messageId ? $(`#${options.messageId}`) : dlgBody.querySelector("p");
    if (msgEl) msgEl.textContent = options.messageText;
  }
  const cancelBtn = $(`#${cancelId}`);
  const confirmBtn = $(`#${confirmId}`);
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (confirmBtn && typeof options.onConfirm === "function") confirmBtn.onclick = options.onConfirm;
  showModal(options.triggerEl || null, options.onClose ? { onClose: options.onClose } : undefined);
  if (options.focusCancel && cancelBtn && typeof cancelBtn.focus === "function") cancelBtn.focus();
  if (options.announceText) announceStatus(options.announceText);
  return true;
}
if ($("#modalRoot")) ensureModalDomReady();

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
  writeLocalStorageJson(READER_PREFS_KEY, {
    fontSize: state.readerFontSize,
    lineHeight: state.readerLineHeight,
    sepia: Boolean(state.readerSepia),
    showTashkeel: state.readerShowTashkeel !== false,
    keepAwake: typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT,
    autoScrollSpeed: normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed)
  });
  safeSetStorageItem(READER_FONT_SIZE_KEY, String(state.readerFontSize));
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

const INTERACTIVE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]);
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
      const tag = ae?.tagName ? String(ae.tagName).toUpperCase() : "";
      const isInteractive = INTERACTIVE_TAGS.has(tag) || Boolean(ae && (ae.isContentEditable || ae.getAttribute?.("contenteditable") != null));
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

const TAB_RENDERERS = { calendar: () => coreHooks.renderCalendarPage?.(), library: () => renderLibraryTab(), tracker: () => renderTrackerTab() };
function ensureTabRendered(name) {
  if (TAB_RENDERERS[name]) {
    if (!state.renderedTabs[name] || state.dirtyTabs[name]) {
      TAB_RENDERERS[name]();
      state.renderedTabs[name] = true;
      state.dirtyTabs[name] = false;
    }
  } else if (name === "settings") {
    coreHooks.syncSettingsReturnLinks?.();
    renderOfflineLibraryCard();
    if (state.dataLoaded && !state.offlinePack.downloading) refreshOfflinePackStatus();
  }
}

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
function redirectLegacyDeedUrlIfNeeded(deedId = getRequestedDeedIdFromUrl()) {
  if (deedId === null || getCurrentPageId() === "aml") return false;
  if (typeof window !== "undefined" && window.location && typeof window.location.replace === "function") {
    window.location.replace(`/aml?id=${encodeURIComponent(String(deedId))}`);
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
  if ((activePageConfig?.pageId || getCurrentPageId()) === "aml") return null;
  if (typeof coreHooks.getNextSunsetBoundary !== "function") return null;
  const ref = isValidDateObj(now) ? now : new Date();
  const nextSunset = coreHooks.getNextSunsetBoundary(ref, state.coords, state.calcSettings || DEFAULT_CALC_SETTINGS, getActiveTimeZone());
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
  [READING_PROGRESS_KEY]: "readingProgress", [READER_PREFS_KEY]: "readerPrefs", [READER_FONT_SIZE_KEY]: "readerPrefs",
  [LOCATION_STORAGE_KEY]: "location", [LOCATION_SETTINGS_KEY]: "location", [CALC_SETTINGS_KEY]: "calcSettings", [HIJRI_OFFSET_KEY]: "hijriOffset",
  [ALERT_PREFS_KEY]: "alertPrefs", [TIMER_FILTERS_STORAGE_KEY]: "timerFilters", [SHURUQ_TOGGLE_KEY]: "worshipToggles",
  [ASR_FADILA_TOGGLE_KEY]: "worshipToggles", [ISHA_OPT_TOGGLE_KEY]: "worshipToggles", [MAFATIH_MANIFEST_HASHES_KEY]: "manifestHashes"
});
const SYNCED_STORAGE_KEYS = Object.freeze(Object.keys(SYNCED_STORAGE_KEY_DOMAINS));
const ALL_SYNC_DOMAINS = Object.freeze(Array.from(new Set(Object.values(SYNCED_STORAGE_KEY_DOMAINS))));
const observedStorageRaw = new Map();
let crossTabStorageListenerBound = false;
function captureObservedStorageSnapshot(keys = SYNCED_STORAGE_KEYS) { for (const k of keys) observedStorageRaw.set(k, safeGetStorageItem(k)); }
function hasActivePageConfig() { return Boolean(activePageConfig); }
function getActivePageConfig() { return activePageConfig; }
function handleCrossTabStorageEvent(event) {
  if (!event) return false;
  if (typeof lazyHooks.handleCrossTabStorageEvent === "function") return lazyHooks.handleCrossTabStorageEvent(event);
  try { if (event.storageArea && typeof localStorage !== "undefined" && event.storageArea !== localStorage) return false; } catch {}
  const k = event.key;
  if (k === null || k === LINKED_BACKUP_ACTIVE_KEY) invalidateLinkedBackupActiveCache();
  if (k === null || k === EXCUSED_PAUSE_ACTIVE_KEY) _invEP();
  if (k !== null && !Object.hasOwn(SYNCED_STORAGE_KEY_DOMAINS, k)) return false;
  loadCrossTabSyncModule().then(m => m.handleCrossTabStorageEvent(event)).catch(() => {});
  return true;
}
function reconcileStorageChangesOnVisible(opts = null) {
  invalidateLinkedBackupActiveCache(); _invEP();
  if (typeof lazyHooks.reconcileStorageChangesOnVisible === "function") return lazyHooks.reconcileStorageChangesOnVisible(opts);
  const changed = [];
  for (const k of SYNCED_STORAGE_KEYS) {
    if (safeGetStorageItem(k) !== (observedStorageRaw.get(k) ?? null)) {
      const d = SYNCED_STORAGE_KEY_DOMAINS[k];
      if (d && !changed.includes(d)) changed.push(d);
    }
  }
  if (changed.includes("worshipHistory")) rehydrateWorshipHistoryInPlace();
  if (changed.length) loadCrossTabSyncModule().then(m => m.reconcileStorageChangesOnVisible(opts)).catch(() => {});
  return changed;
}

function bootPage(pageConfig = {}) {
  activePageConfig = pageConfig;
  const earlyCatalogTask = typeof document !== "undefined" ? loadCatalogInBackground(pageConfig?.catalogNeeds) : null;
  const isBrowserOrigin = Boolean(typeof process === "undefined" && typeof window !== "undefined" && window.location && /^https?:$/.test(window.location.protocol || ""));
  const isUnsetLoc = () => !hasResolvedLocation(state.location, state.coords);
  const allowIpGeo = p => Boolean(pageConfig && p !== "aml" && pageConfig?.parallelIpGeo !== false);
  const canIpGeo = (p = pageConfig?.pageId || getCurrentPageId()) => Boolean(allowIpGeo(p) && isBrowserOrigin && isUnsetLoc() && state.onlineGeocodingEnabled !== false && (typeof navigator === "undefined" || navigator.onLine !== false));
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
    if (page !== "aml") loadHijriDate();
    const catalogTask = earlyCatalogTask || loadCatalogInBackground(pageConfig.catalogNeeds);
    const ipGeoTask = earlyIpGeoTask || (canIpGeo(page) ? autoDetectLocationByIpIfUnset({ shouldDeferWorshipReflow: deferReflow }) : null)
      || (isBrowserOrigin && allowIpGeo(page) && (isUnsetLoc() || state.location?.source === "ip") ? autoDetectLocationByIpIfUnset({ shouldDeferWorshipReflow: deferReflow }) : null);
    const bootCtx = { catalogTask, ipGeoTask };
    loadWorshipHistory(); loadQadaLedger();
    if (isBrowserOrigin && !ipGeoTask && isUnsetLoc() && state.locationStatus === "resolving") {
      state.locationStatus = "failed";
    }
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
    if (page !== "aml") scheduleNextSunsetRollover();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        reconcileStorageChangesOnVisible({ immediate: true });
        if (page !== "aml") {
          syncHijriRollover();
          scheduleNextSunsetRollover();
        }
        pageConfig?.onVisible?.({ persisted: false });
        const rv = $("#readerView");
        if (rv && !rv.hidden && state.readerKeepAwake) acquireReaderWakeLock();
      } else {
        flushPendingTasbihPersistence();
        captureObservedStorageSnapshot();
        pageConfig?.onHidden?.();
        pauseReaderAutoScroll("hidden");
        releaseReaderWakeLock();
      }
    });
    if (hasWinEvents) {
      window.addEventListener("pagehide", () => {
        flushPendingTasbihPersistence();
        captureObservedStorageSnapshot();
        pageConfig?.onPageHide?.();
      });
      window.addEventListener("pageshow", event => {
        const persisted = Boolean(event?.persisted);
        reconcileStorageChangesOnVisible(persisted ? { immediate: true } : undefined);
        if (page !== "aml") {
          syncHijriRollover();
          if (persisted || sunsetRolloverTimerId === null) scheduleNextSunsetRollover();
        }
        if (persisted) pageConfig?.onVisible?.({ persisted: true });
      });
    }
  };

  if (typeof document !== "undefined") {
    const qBtn = $("#qiblaBtn");
    if (qBtn) { qBtn.onclick = () => openQiblaDialog({ triggerEl: qBtn }); bindModalWarmup(qBtn, "qibla"); }
    const tFab = $("#tasbihFab");
    if (tFab) { tFab.onclick = () => openTasbihModal({ triggerEl: tFab }); bindModalWarmup(tFab, "tasbih"); }
    document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", runInit, { once: true }) : runInit();
  }
}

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

function loadLocationHubModule() {
  return _loadLazyOverlayModule(
    "location-hub",
    () => Promise.all([import("./location-hub.js"), import("./prayer-timing.js"), import("./location-ip.js")]).then(([mod]) => mod),
    [ensureAlertCardCss]
  );
}
function loadLocationIpModule() { return _loadLazyModule("location-ip", () => import("./location-ip.js")); }
function loadQiblaModule() { return _loadLazyOverlayModule("qibla", () => import("./qibla.js")); }
function loadReaderModule() {
  return _loadLazyOverlayModule("reader", () => Promise.all([import("./reader.js"), import("./tasbih-state.js")]).then(([mod]) => mod));
}
function loadTasbihModalModule() {
  return _loadLazyOverlayModule(
    "tasbih-modal",
    () => Promise.all([import("./tasbih-modal.js"), import("./tasbih-state.js"), loadWorshipHistoryModule()]).then(([mod]) => mod),
    [ensureTasbihCss]
  );
}
function loadTrackerTasbihModule() {
  return _loadLazyOverlayModule(
    "tracker-tasbih",
    () => Promise.all([import("./tracker-tasbih.js"), import("./qada-state.js"), loadWorshipHistoryModule()]).then(([mod]) => mod),
    [ensureTasbihCss]
  );
}
function loadBackupModule() {
  return _loadLazyOverlayModule(
    "backup",
    () => Promise.all([import("./backup.js"), import("./tasbih-state.js"), import("./qada-state.js")]).then(([mod]) => mod),
    [ensureAlertCardCss]
  );
}
function loadHijriModalModule() { return _loadLazyOverlayModule("hijri-modal", () => Promise.all([import("./hijri-modal.js"), loadWorshipHistoryModule()]).then(([mod]) => mod)); }
function loadAdhanAudioModule() { return _loadLazyOverlayModule("adhan-audio", () => import("./adhan-audio.js")); }
function loadOfflineDetailsModule() { return _loadLazyModule("offline-details", () => Promise.all([import("./offline-details.js"), loadCatalogStoreModule()]).then(([mod]) => mod)); }
function _loadProvenancePopoverCore() { return _loadLazyModule("provenance-popover", () => import("./provenance-popover.js")); }
function loadProvenancePopoverModule() {
  ensureVerifyBadgeCss();
  return Promise.all([_loadProvenancePopoverCore(), loadDeedModalModule()]).then(([m]) => m);
}
function loadImsakiyahModule() {
  return _loadLazyOverlayModule("imsakiyah-modal", () => Promise.all([import("./imsakiyah-modal.js"), import("./prayer-timing.js")]).then(([mod]) => mod));
}
function loadAlertSyncModule() {
  return _loadLazyModule(
    "alert-sync",
    () => Promise.all([
      import("./alert-sync.js"),
      import("./worship-schedule.js"),
      import("./worship-engine.js"),
      import("./prayer-timing.js"),
      import("./day-buckets.js")
    ]).then(([mod]) => mod)
  );
}
function loadCrossTabSyncModule() {
  return _loadLazyModule(
    "cross-tab-sync",
    () => Promise.all([import("./cross-tab-sync.js"), import("./tasbih-state.js"), import("./qada-state.js"), loadWorshipHistoryModule()]).then(([mod]) => mod)
  );
}
function loadNotifUiModule() {
  const modPromise = _loadLazyModule("notif-ui", () => import("./notif-ui.js"));
  if (!canExpandNotifPopover()) return modPromise;
  return Promise.all([modPromise, ensureOverlaysCss(), ensureAlertCardCss()]).then(([mod]) => mod);
}
function loadDeedModalModule() { return _loadLazyModule("deed-modal", () => import("./deed-modal.js")); }
function loadCollectionsPrefsModule() { return _loadLazyModule("collections-prefs", () => import("./collections-prefs.js")); }
function loadSunsetBoundaryModule() { return _loadLazyModule("sunset-boundary", () => import("./sunset-boundary.js")); }
function loadCatalogStoreModule() { return _loadLazyModule("catalog-store", () => import("./catalog-store.js")); }
function loadWorshipHistoryModule() {
  return _loadLazyModule("worship-history", () => Promise.all([import("./worship-history.js"), import("./qada-state.js")]).then(([mod]) => mod));
}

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
const stopAdhanPlayback = _lh("stopAdhanPlayback");
const handleAdhanBannerPlayClick = btn => typeof lazyHooks.handleAdhanBannerPlayClick === "function" ? lazyHooks.handleAdhanBannerPlayClick(btn) : void loadAdhanAudioModule().then(m => m.handleAdhanBannerPlayClick(btn)).catch(() => {});
const inspectCachedBuckets = _lazyCall(loadOfflineDetailsModule, "inspectCachedBuckets");
const getCachedDetailBuckets = _lazyCall(loadOfflineDetailsModule, "getCachedDetailBuckets");
const downloadOfflineLibraryPack = _lazyCall(loadOfflineDetailsModule, "downloadOfflineLibraryPack");
const clearOfflineLibraryPack = _lazyCall(loadOfflineDetailsModule, "clearOfflineLibraryPack");
const fetchItemDetailFromNetwork = _lazyCall(loadOfflineDetailsModule, "fetchItemDetailFromNetwork");
const fetchItemDetail = _lazyCall(loadOfflineDetailsModule, "fetchItemDetail");
const renderProvenanceHtml = (it, opts = {}) => lazyHooks.renderProvenanceHtml ? lazyHooks.renderProvenanceHtml(it, opts) : "";
const closeDlgSourcePopover = (r = false) => lazyHooks.closeDlgSourcePopover?.(r);
const toggleDlgSourcePopover = () => Promise.all([loadProvenancePopoverModule(), loadDeedModalModule(), ensureOverlaysCss(), ensureVerifyBadgeCss(), ensureDeedSharedCss()]).then(([m]) => m.toggleDlgSourcePopover());
const ensureCitationsLoaded = (opts = {}) => (opts?.cacheOnly === true ? _loadProvenancePopoverCore() : loadProvenancePopoverModule()).then(m => m.ensureCitationsLoaded(opts));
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
    else if (kind === "calc") loadLocationHubModule().catch(() => {});
    else if (kind === "tasbih") loadTasbihModalModule().catch(() => {});
    else if (kind === "timetable") loadImsakiyahModule().catch(() => {});
    else if (kind === "qibla") loadQiblaModule().catch(() => {});
    else if (kind === "hijri") loadHijriModalModule().catch(() => {});
    else if (kind === "notif") loadNotifUiModule().catch(() => {});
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
  const unset = !hasResolvedLocation(state.location, state.coords);
  if (!unset && state.location?.source !== "ip") return Promise.resolve(null);
  const run = () => { return loadLocationIpModule().then(mod => mod.autoDetectLocationByIpIfUnset(options)); };
  return run().catch(() => {
    if (!hasResolvedLocation(state.location, state.coords)) { state.locationStatus = "failed"; syncLocationUI(); renderWorshipTimes(); }
    return null;
  });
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
      const fromSource = typeof opts?.from === "string" && opts.from.trim()
        ? opts.from.trim()
        : (getCurrentPageId() === "times" ? "times" : "");
      const fromParam = fromSource ? `&from=${encodeURIComponent(fromSource)}` : "";
      const url = `/aml?id=${encodeURIComponent(String(deedId))}${fromParam}`;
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
  const mod = await loadReaderModule();
  if (prefetchedDetailController) {
    if (pendingReaderPrefetchController === prefetchedDetailController) pendingReaderPrefetchController = null;
    if (prefetchedDetailController.signal.aborted) return;
  }
  return mod.openItemReader(resolved, prefetchedDetailPromise ? { ...opts, prefetchedDetailPromise, prefetchedDetailController, prefetchedItemId: resolved.id } : opts);
}
const syncReaderSaveButton = _lh("syncReaderSaveButton");
const closeReaderGuideSheet = (r = true) => lazyHooks.closeReaderGuideSheet?.(r);
const closeReaderCollectionSheet = (r = true) => lazyHooks.closeReaderCollectionSheet?.(r);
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
  if (state.linkedBackupHandle || isLinkedBackupActiveCached()) loadBackupModule().then(m => m.scheduleLinkedBackupAutoSync?.()).catch(() => {});
};
const decodeBackupCodeBridge = _lazyCall(loadBackupModule, "decodePortableBackupCode");

Object.assign(coreHooks, {
  scheduleLinkedBackupAutoSync: scheduleLinkedBackupAutoSyncBridge, decodeBackupCode: decodeBackupCodeBridge,
  toast, ensureOverlaysCss, loadHijriDate, getLocationPillText, getLocationSourceLabel, getActiveTimeZone,
  formatApproxCoords, persistLocation, syncLocationUI, syncLocationTimezoneEffects, migrateLegacyLocationIfNeeded, autoDetectLocationByIpIfUnset, fmtTime,
  cloneDefaultCalcSettings, parseCalcNumber, clampAngle, clampOffset, normalizeCalcSettings, getCalcMethodMeta,
  applyCalcSettingsUpdate, escapeHtml, showModal, resetSharedModalState, closeModal, openConfirmModal, closeHeaderPopovers,
  getHijriDateKey, gregorianKeyToHijriKey, resolveCanonicalItemId, getCurrentPageId,
  getActivePageConfig, ensureTabRendered, maybeOpenDeedFromUrl, scheduleIdleWork, fetchItemDetailFromNetwork,
  isStructuralNote, isReferenceNote, resolveCanonicalItem, hasArabicText,
  getAccordionItems, setBackgroundInert, isAnyOverlayOpen, cancelModalRequest, fetchItemDetail, renderProvenanceHtml,
  ensureTasbihCss, openTasbihModal, openLocationModal, ensureCitationsLoaded, dismissToast, addHijriDays,
  addHijriDateKeyDays, parseHijriDateKey, formatHijriDateAr, hijriToGregorian, isLegacyGregorianDateKey,
  isValidHijriDateKey, resolveHijriDate, buildAccessibleButtonLabel, getIslamicDayKey,
  syncProgressViews, applyTheme, applyContrast, syncAlertPrefsUI, readCalcSettings, clampReaderFontSize,
  normalizeReaderLineHeight, loadReaderPrefs, dayMatchCache, itemDetailCache, renderTasbihUI, renderTrackerTab,
  normalizeReaderAutoScrollSpeed, isWakeLockSupported, getIslamicDayContext, computeAutoHijriDate, setHijriOffset,
  getEffectiveAlertPrefs, loadReaderModule, loadProvenancePopoverModule, syncDisclosureTrigger,
  scheduleNextSunsetRollover, loadDeedModalModule, loadCollectionsPrefsModule, loadSunsetBoundaryModule,
  CALC_SETTINGS_VERSION, CALC_ANGLE_MIN, CALC_ANGLE_MAX, CALC_METHODS, DEFAULT_CALC_SETTINGS
});

const _extractedCoreDefaults = { getItemProgress: _fallbackGetItemProgress, setStepChecked: _fallbackSetStepChecked, toggleItemCompleteAll: _fallbackToggleItemCompleteAll, getCanonicalShelf: _fbCanonicalShelf, isPendingTextPractice: _fbPendingPractice, normArSearch: _fbNormArSearch, matchesAllTokens: _fbMatchesAllTokens };
for (const [k, fn] of Object.entries(_extractedCoreDefaults)) { if (typeof coreHooks[k] !== "function") coreHooks[k] = fn; }

const _noop = () => {};
if (typeof coreHooks.invalidateWorshipCache !== "function") coreHooks.invalidateWorshipCache = () => { coreHooks.invalidateSunsetBoundaryCache?.(); state.stations = []; state.stationsDayKey = null; };
for (const k of ["renderWorshipTimes", "renderLibraryTab", "renderOfflineLibraryCard", "refreshOfflinePackStatus"]) {
  if (typeof coreHooks[k] !== "function") coreHooks[k] = _noop;
}
coreHooks.triggerBackgroundAlertSync = triggerBackgroundAlertSync;
if (typeof coreHooks.openGlobalSearchModal !== "function") coreHooks.openGlobalSearchModal = openGlobalSearchModal;

export {
  bootPage, dayMatchCache, itemDetailCache, toast, dismissToast, applyTheme, applyContrast,
  closeHeaderPopovers, syncNotifBtn, handleNotifBtnClick, formatApproxCoords, syncAlertPrefsUI, monthLen,
  addHijriDays, addHijriDateKeyDays, formatHijriDateAr, hijriToGregorian, getHijriDateKey, normalizeHijriOffset,
  openHijriAdjustModal, setHijriOffset, computeAutoHijriDate, getIslamicDayContext, getIslamicDayKey,
  getActiveTimeZone, syncHijriRollover, getItemProgress, toggleItemCompleteAll, renderProgressBadgeHtml,
  buildAccessibleButtonLabel, fmtTime, fmtCountdown, normAr, normArSearch,
  getItemTemporalLabel, getItemSearchFields, scheduleIdleWork,
  precomputeSearchFields, debounce, escapeHtml,
  isPublishablePractice, isReferenceNote, isPendingTextPractice, resolveCanonicalItem,
  setStepChecked, hasValidArabicString, hasArabicText,
  getCanonicalShelf, shouldIncludeWuduForStation, getAccordionItems,
  getItemAccordionCount, syncProgressViews, fmtTimeWithSeconds, isAnyOverlayOpen, showModal,
  closeModal, resetSharedModalState, openItemModal, openItemReader, getRequestedDeedIdFromUrl,
  resolveDeedByIdForUrl, openLocationModal, openCalcSettingsModal, openQiblaDialog, openBackupModal,
  showPrayerNotification, isWorshipDayExcused, setWorshipDayExcused, setExcusedPauseActive,
  autoDetectLocationByIpIfUnset, syncLocationUI, syncSettingsCalcSummary, getCalcMethodMeta, applyCalcSettingsUpdate,
  getEffectiveAlertPrefs, triggerBackgroundAlertSync, openMonthlyTimetableModal, loadAlertSyncModule,
  loadDeedModalModule, toggleHeaderPopover, unlockAlertAudio, isAdhanClipCached, cacheAdhanClip,
  pruneUnusedAdhanCache, clampReaderFontSize, computeAppFontSizePx, computeUiFontScale, normalizeReaderLineHeight,
  saveReaderPrefsToStorage, isStructuralNote,
  openTasbihInTracker, ensureCitationsLoaded, SYNCED_STORAGE_KEY_DOMAINS,
  SYNCED_STORAGE_KEYS, ALL_SYNC_DOMAINS, observedStorageRaw, safeGetStorageItem, rehydrateReaderPrefsFromStorage,
  hasActivePageConfig, rehydrateWorshipHistoryInPlace, rehydrateManifestHashesFromStorage, invalidateWorshipCache,
  readCalcSettings, readHijriOffset, renderWorshipTimes, refreshWorshipProgressUI, syncHijriDisplay,
  syncReaderSaveButton, refreshQiblaLocationUI, SETTINGS_RETURN_STORAGE_KEY, MAX_TIMEOUT_MS, renderTrackerTab, renderTasbihUI,
  loadQadaLedger, scheduleNextSunsetRollover, isIosSafariBrowser, playAlertChime, playAdhanClip, stopAdhanPlayback,
  handleAdhanBannerPlayClick, getRequiredDetailBuckets, inspectCachedBuckets, getCachedDetailBuckets, downloadOfflineLibraryPack,
  clearOfflineLibraryPack, loadCatalogInBackground, loadCatalogManifest, syncDlgSourceButton, closeDlgSourcePopover,
  toggleDlgSourcePopover, renderProvenanceHtml, applyReaderPrefs, normalizeCalcSettings, getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS, CALC_METHODS, renderTrackerChecklist, recordWorshipDhikr, flushWorshipHistorySave,
  flushPendingTasbihPersistence, saveWorshipHistory, loadWorshipHistory, computeWorshipStreaks,
  resetWorshipHistory, syncStationToWorshipHistory, captureObservedStorageSnapshot, handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible, ensureOverlaysCss, ensureVerifyBadgeCss, ensureAlertCardCss,
  ensureDeedSharedCss, bindModalWarmup
};
