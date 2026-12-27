import TzDate, { isValidDateObj, CALC_METHOD_IDS, DEFAULT_CALC_SETTINGS, cloneDefaultCalcSettings, normalizeCalcSettings, serializeCalcSettingsKey, pickValidSunset, resolveIslamicDayContext, ensureSharedShell, ensureModalRoot, bindDialogBackdropDismiss, focusElementSafely, scheduleElementFocus, syncDisclosureTrigger, openNativeDialog, closeNativeDialog, showTopLayerPopover, hideTopLayerPopover, $, coreHooks, lazyHooks, sharedRefs, HIJRI_CONFIG, HIJRI_MONTHS, HIJRI_INTL, isValidHijriYM, isValidHijriObj, monthLen, addHijriDays, normalizeHijriOffset, WUDU_STEPS, WORSHIP_HISTORY_KEY, EXCUSED_PAUSE_ACTIVE_KEY, FIRED_ALERTS_KEY, PUSH_STATE_STORAGE_KEY, getStoredWebPushState, readExcusedPauseActive, isLinkedBackupActiveCached, invalidateStorageCacheKey, clearStorageCache, MAFATIH_MANIFEST_HASHES_KEY, DETAIL_CACHE_NAME, MAFATIH_DETAIL_IDB_WARM_KEY, DETAIL_CHUNK_STEP, getRequiredDetailBuckets, isAdhanClipCached, notifyBackupDataChanged, readLocalStorageJson, writeLocalStorageJson, QADA_LEDGER_KEY, TASBIH_STATE_KEY, HIJRI_OFFSET_KEY, LEGACY_HIJRI_OVERRIDE_KEY, READER_FONT_SIZE_KEY, READER_PREFS_KEY, BOOKMARKS_KEY, COLLECTIONS_KEY, READING_PROGRESS_KEY, ALERT_PREFS_KEY, THEME_KEY, CONTRAST_KEY, CALC_SETTINGS_KEY, LEGACY_COORDS_KEY, LEGACY_COORDS_SOURCE_KEY, SHURUQ_TOGGLE_KEY, ASR_FADILA_TOGGLE_KEY, ISHA_OPT_TOGGLE_KEY, normalizeAlertPrefs, buildSwAlertScheduleBase, READER_FONT_MIN, READER_FONT_MAX, READER_FONT_DEFAULT, READER_LINE_HEIGHTS, READER_LINE_HEIGHT_DEFAULT, READER_KEEP_AWAKE_DEFAULT, READER_AUTO_SCROLL_SPEEDS, READER_AUTO_SCROLL_SPEED_DEFAULT, hasResolvedLocation, LOCATION_STORAGE_KEY, LOCATION_SETTINGS_KEY, IP_GEOLOCATION_ENDPOINT, IP_GEOLOCATION_TIMEOUT_MS, TIMER_FILTERS_STORAGE_KEY, state, ic, setSvgIcon, announceStatus, cancelRaf, clearTimer, DAY_MS, MAX_TIMEOUT_MS, AR_DAY_FORMS, isPlainRecord, safeGetStorageItem, safeSetStorageItem, safeRemoveStorageItem, formatArCount, normAr, isolateLtr, isIosDevice, isIosSafariBrowser } from "./state.js";

const _false = () => false;
const dayMatchCache = new Map();

const _bindCh = ks => Object.fromEntries(ks.split(" ").map(k => [k, (...a) => coreHooks[k]?.(...a)]));
const _bindChf = m => Object.fromEntries(Object.entries(m).map(([k, fb]) => [k, (...a) => (typeof coreHooks[k] === "function" ? coreHooks[k](...a) : fb(...a))]));
const _bindLh = ks => Object.fromEntries(ks.split(" ").map(k => [k, (...a) => lazyHooks[k]?.(...a)]));
const invalidateWorshipCache = (...a) => { coreHooks.invalidateSunsetBoundaryCache?.(); state.stations = []; state.stationsDayKey = null; return coreHooks.invalidateWorshipCache?.(...a); };
const { renderWorshipTimes, refreshWorshipProgressUI, renderLibraryTab, renderOfflineLibraryCard, refreshOfflinePackStatus, saveWorshipHistory, resetWorshipHistory, syncStationToWorshipHistory, recordWorshipDhikr, setWorshipDayExcused, precomputeSearchFields, syncDlgSourceButton } = _bindCh("renderWorshipTimes refreshWorshipProgressUI renderLibraryTab renderOfflineLibraryCard refreshOfflinePackStatus saveWorshipHistory resetWorshipHistory syncStationToWorshipHistory recordWorshipDhikr setWorshipDayExcused precomputeSearchFields syncDlgSourceButton");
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
function cancelPendingToastPopover() {
  cancelRaf(toast._raf);
  toast._raf = null;
}
function dismissToast() {
  cancelPendingToastPopover();
  toast._t = clearTimer(toast._t);
  const el = $("#snack"); if (el) hideTopLayerPopover(el);
  resetToastAction($("#snackActionBtn"));
}

function toast(msg, variantOrOptions = "success") {
  const snack = $("#snack"), snackMsg = $("#snackMsg");
  if (!snack || !snackMsg) return;
  const opts = variantOrOptions && typeof variantOrOptions === "object" ? variantOrOptions : { variant: variantOrOptions };
  const variant = opts.variant || "success";
  const snackIcon = $("#snackIcon");
  if (snackIcon) setSvgIcon(snackIcon, (variant === "error" || variant === "warn") ? "error" : variant === "info" ? "info" : "check_circle");
  snackMsg.textContent = msg;
  const actionBtn = $("#snackActionBtn"), hasAction = Boolean(opts.actionLabel && typeof opts.onAction === "function");
  if (actionBtn) {
    if (hasAction) { actionBtn.textContent = opts.actionLabel; actionBtn.hidden = false; actionBtn.onclick = () => { const cb = opts.onAction; dismissToast(); cb(); }; }
    else resetToastAction(actionBtn);
  }
  cancelPendingToastPopover();
  if ((typeof snack.matches === "function" && snack.matches(":popover-open")) || typeof requestAnimationFrame !== "function") showTopLayerPopover(snack);
  else { snack.hidden = false; toast._raf = requestAnimationFrame(() => { toast._raf = null; if (!snack.hidden) showTopLayerPopover(snack); }); }
  toast._t = clearTimer(toast._t);
  toast._t = setTimeout(dismissToast, Number.isFinite(opts.duration) ? opts.duration : (hasAction ? 6000 : 2600));
  if (opts.announce !== false) {
    const announceMsg = typeof opts.announceText === "string" ? opts.announceText : msg;
    if (announceMsg) announceStatus(announceMsg, { politeness: (variant === "error" || variant === "warn") ? "assertive" : "polite" });
  }
}

function applyTheme(t, persist = true) {
  const mode = t === "dark" ? "dark" : "light", root = document.documentElement;
  if (root.getAttribute("data-theme") !== mode) root.setAttribute("data-theme", mode);
  const themeMeta = $("#themeMeta");
  if (themeMeta) {
    const sepia = document.documentElement.getAttribute("data-reader-surface") === "sepia";
    const c = mode === "dark" ? (sepia ? "#211B14" : "#0F1512") : (sepia ? "#F6EFE0" : "#F5FBF8");
    if (themeMeta.content !== c) themeMeta.content = c;
  }
  const st = $("#settingsThemeToggle");
  if (st) st.checked = mode === "dark";
  if (persist) { safeSetStorageItem(THEME_KEY, mode); notifyBackupDataChanged(); }
}
const contrastMQ = typeof window !== "undefined" && window.matchMedia?.("(prefers-contrast: more)");
function isHighContrastActive() { const a = document.documentElement.getAttribute("data-contrast"); return a === "high" ? true : a === "normal" ? false : Boolean(contrastMQ?.matches); }
function syncContrastBtn() { const el = $("#settingsContrastToggle"); if (el) el.checked = isHighContrastActive(); }
function applyContrast(mode, persist = true) {
  const explicit = mode === "high" || mode === "normal", eff = explicit ? mode : contrastMQ?.matches ? "high" : "", root = document.documentElement;
  if (eff !== (root.getAttribute("data-contrast") || "")) eff ? root.setAttribute("data-contrast", eff) : root.removeAttribute("data-contrast");
  if (persist) { explicit ? safeSetStorageItem(CONTRAST_KEY, mode) : safeRemoveStorageItem(CONTRAST_KEY); notifyBackupDataChanged(); }
  syncContrastBtn();
}
if (typeof document !== "undefined" && typeof localStorage !== "undefined") {
  applyTheme(safeGetStorageItem(THEME_KEY) || "light", false);
  applyContrast(safeGetStorageItem(CONTRAST_KEY), false);
}
if (contrastMQ?.addEventListener) contrastMQ.addEventListener("change", () => { if (!safeGetStorageItem(CONTRAST_KEY)) applyContrast(null, false); });

const ISO_DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SIGNED_INT_RE = /^[+-]?\d+$/;

const OVERLAYS_CSS_HREF = "./assets/css/overlays.min.css?v=136";
const DEED_SHARED_CSS_HREF = "./assets/css/deed-shared.min.css?v=136";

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
const ensureDeedSharedCss = _mkCss(DEED_SHARED_CSS_HREF);
function ensureOverlaysCss() { return _overlaysCss(); }
function runWithOverlaysCss(fn) {
  if (_overlaysCss._ok || !canLoadStylesheets()) fn();
  else ensureOverlaysCss().then(fn);
}

const SW_REGISTER_FALLBACK_MS = 4000;
const SW_WARM_VER = (OVERLAYS_CSS_HREF.match(/\?v=(\d+)/) || [])[1] || "1";
const _hadSwCtrl = typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
let _swUpAt = 0, _swReload = false;
function reloadForSwVersion(v) {
  if (!_hadSwCtrl || _swReload || !v || v === SW_WARM_VER || !window?.location?.reload) return;
  try { if (sessionStorage.getItem("amli_sw_rv") === v) return; sessionStorage.setItem("amli_sw_rv", v); } catch { return; }
  _swReload = true; window.location.reload();
}
const isSwWarmed = () => { try { return typeof sessionStorage !== "undefined" && sessionStorage.getItem("amli_sw_warm") === SW_WARM_VER; } catch { return false; } };
function isConstrainedConnection() {
  const conn = typeof navigator !== "undefined" ? navigator.connection : null;
  return Boolean(conn && (conn.saveData || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g"));
}
function bindSwUpdateLifecycle(reg) {
  if (!reg) return;
  const skip = w => { try { w?.postMessage?.({ type: "SKIP_WAITING" }); } catch {} };
  if (reg.waiting) skip(reg.waiting);
  reg.addEventListener?.("updatefound", () => { const w = reg.installing; w?.addEventListener?.("statechange", () => { if (w.state === "installed" && navigator.serviceWorker?.controller) skip(w); }); });
  if (typeof document !== "undefined" && typeof reg.update === "function") document.addEventListener?.("visibilitychange", () => {
    const t = Date.now();
    if (document.visibilityState !== "visible" || navigator.onLine === false || t - _swUpAt < 60000) return;
    _swUpAt = t; Promise.resolve(reg.update()).catch(() => {});
  });
}
function scheduleSecondaryRouteWarmup(reg) {
  bindSwUpdateLifecycle(reg);
  if (typeof navigator === "undefined" || isConstrainedConnection() || isSwWarmed()) return;
  const postWarm = sw => {
    if (!sw || typeof sw.postMessage !== "function" || isConstrainedConnection() || isSwWarmed()) return;
    try {
      if (typeof MessageChannel === "function") {
        const ch = new MessageChannel();
        ch.port1.onmessage = e => {
          if (e?.data?.ok) { try { sessionStorage.setItem("amli_sw_warm", SW_WARM_VER); } catch {} }
          ch.port1.close?.();
        };
        sw.postMessage({ type: "WARM_SECONDARY_ROUTES" }, [ch.port2]);
      } else {
        sw.postMessage({ type: "WARM_SECONDARY_ROUTES" });
      }
    } catch {}
  };
  const runWarm = () => {
    if (isConstrainedConnection() || isSwWarmed()) return;
    const active = reg?.active || navigator.serviceWorker?.controller;
    if (active) { postWarm(active); return; }
    const pending = reg?.installing || reg?.waiting;
    if (pending && typeof pending.addEventListener === "function") {
      const onState = () => {
        if (pending.state === "activated") {
          pending.removeEventListener("statechange", onState);
          schedulePostPaintIdleWork(() => postWarm(reg.active || navigator.serviceWorker?.controller), 2500, 500);
        }
      };
      pending.addEventListener("statechange", onState);
    } else if (navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready.then(r => postWarm(r?.active || navigator.serviceWorker?.controller)).catch(() => {});
    }
  };
  schedulePostPaintIdleWork(runWarm, 2500, 500);
  navigator.serviceWorker?.addEventListener?.("controllerchange", () => {
    if (isConstrainedConnection()) return;
    try { sessionStorage.removeItem("amli_sw_warm"); } catch {}
    schedulePostPaintIdleWork(() => postWarm(navigator.serviceWorker?.controller), 2500, 500);
  });
}
if (typeof window !== "undefined" && typeof window.addEventListener === "function" && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    let registered = false, cancelPostPaint = null, fallbackTid = null;
    const registerSw = () => {
      if (registered) return;
      registered = true;
      fallbackTid = clearTimer(fallbackTid);
      cancelPostPaint?.();
      cancelPostPaint = null;
      _swUpAt = Date.now();
      navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(scheduleSecondaryRouteWarmup).catch(() => {});
    };
    cancelPostPaint = schedulePostPaintIdleWork(registerSw, 2000, 120);
    fallbackTid = setTimeout(registerSw, SW_REGISTER_FALLBACK_MS);
  }, { once: true });
}

const HEADER_POPOVERS = [{ wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }];
let _npRef = null, _npVal = "";
const _getNotifCtor = () => (typeof window !== "undefined" && "Notification" in window ? window.Notification : (typeof Notification !== "undefined" ? Notification : null));
function getNotifPermission(force = false) {
  const N = _getNotifCtor();
  if (!N) { _npRef = null; return (_npVal = ""); }
  if (force || _npRef !== N) {
    const isNew = _npRef !== N;
    _npRef = N; _npVal = N.permission || "";
    if (isNew && typeof navigator !== "undefined" && typeof navigator.permissions?.query === "function") {
      navigator.permissions.query({ name: "notifications" }).then(s => {
        if (!s || _npRef !== N) return;
        s.onchange = () => {
          if (_npRef !== N) return;
          const prev = _npVal;
          _npVal = (s.state === "prompt" ? "default" : s.state) || N.permission || "";
          if (_npVal !== prev) { syncNotifBtn(); if (_npVal === "granted") triggerBackgroundAlertSync({ force: true }); }
        };
      }).catch(() => {});
    }
  }
  return _npVal;
}
function setNotifPermissionCache(perm) { const N = _getNotifCtor(); _npRef = N; return (_npVal = N ? (perm || N.permission || "") : ""); }
const canExpandNotifPopover = () => getNotifPermission() === "denied";
const canExpandPopover = id => id !== "notifPopover" || canExpandNotifPopover();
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
  });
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
function showPrayerNotification(title, opts) {
  if (getNotifPermission() !== "granted") return false;
  let fb = opts;
  if (opts && ("actions" in opts || "vibrate" in opts || "renotify" in opts)) {
    const { actions: _a, vibrate: _v, renotify: _r, ...rest } = opts;
    fb = rest;
  }
  if ("serviceWorker" in navigator && typeof navigator.serviceWorker.getRegistration === "function") {
    navigator.serviceWorker.getRegistration().then(r => (r?.active && typeof r.showNotification === "function" ? r.showNotification(title, opts) : new Notification(title, fb)))
      .catch(() => { try { new Notification(title, fb); } catch {} });
    return true;
  }
  try { new Notification(title, fb); return true; } catch { return false; }
}
const syncAlertPrefsUI = () => lazyHooks.syncAlertPrefsUI?.();
function syncNotifBtnVisibility(btn, isHidden) {
  if (!btn) return;
  const wrap = $("#notifMenuWrap");
  if (btn.hidden === isHidden && (!wrap || wrap.hidden === isHidden)) return;
  if (isHidden) {
    closeHeaderPopovers();
    const ae = typeof document !== "undefined" ? document.activeElement : null;
    if (ae && (ae === btn || wrap?.contains?.(ae))) {
      const target = $("#settingsBtn") || $("#monthlyTimetableBtn") || $("#hijriOffsetBtn") || $("main");
      target ? focusElementSafely(target) : ae.blur?.();
    }
  }
  btn.hidden = isHidden;
  if (wrap) wrap.hidden = isHidden;
}
function syncNotifBtn() {
  if (typeof lazyHooks.syncNotifBtnFull === "function") return lazyHooks.syncNotifBtnFull();
  const btn = $("#notifBtn"), icon = $("#notifIcon");
  if (!btn) return;
  const alertsEnabled = normalizeAlertPrefs(state.alertPrefs).enabled !== false, perm = getNotifPermission(), active = alertsEnabled && perm === "granted";
  syncNotifBtnVisibility(btn, active);
  let label = "تفعيل الإشعارات", title = label;
  if (perm === "denied") { label = "الإشعارات محظورة — عرض خطوات التفعيل"; title = "الإشعارات محظورة"; }
  else if (active) label = title = "الإشعارات مفعّلة";
  else if (alertsEnabled && !perm) label = title = "إشعارات النظام غير مدعومة";
  if (icon) setSvgIcon(icon, active ? "notifications_active" : "notifications");
  const canExpand = perm === "denied", panel = $("#notifPopover");
  btn.classList.toggle("is-active", active); btn.setAttribute("aria-label", label); btn.title = title;
  syncPopBtn(btn, "notifPopover", Boolean(canExpand && panel && !panel.hidden), canExpand);
}
async function handleNotifBtnClick(e) { return (await _loadLazy("notif-ui")).handleNotifBtnClick(e); }

function mergeSwFiredAlertTagsFallback(tags) {
  if (!Array.isArray(tags) || !tags.length) return;
  invalidateStorageCacheKey(FIRED_ALERTS_KEY);
  const existing = readLocalStorageJson(FIRED_ALERTS_KEY, {});
  const next = (existing && typeof existing === "object" && !Array.isArray(existing)) ? { ...existing } : {};
  if (!state.firedToday || typeof state.firedToday !== "object") state.firedToday = {};
  let changed = false;
  for (let i = 0; i < tags.length; i++) {
    const tag = typeof tags[i] === "string" ? tags[i].trim() : "";
    if (!tag) continue;
    if (!state.firedToday[tag]) { state.firedToday[tag] = true; changed = true; }
    if (!next[tag]) { next[tag] = true; changed = true; }
  }
  if (changed) writeLocalStorageJson(FIRED_ALERTS_KEY, next);
}

function reconcileRotatedPushFallback(d) {
  if (!d || typeof d.fcmToken !== "string" || !d.fcmToken) return;
  const stored = getStoredWebPushState();
  const msgUpdatedAt = Number(d.updatedAt) || Date.now();
  if (stored?.updatedAt && stored.updatedAt > msgUpdatedAt) return;
  writeLocalStorageJson(PUSH_STATE_STORAGE_KEY, {
    fcmToken: d.fcmToken,
    bucketId: typeof d.bucketId === "string" ? d.bucketId : (stored?.bucketId || ""),
    ...(typeof d.bucketProof === "string" && d.bucketProof ? { bucketProof: d.bucketProof } : (stored?.bucketProof ? { bucketProof: stored.bucketProof } : {})),
    topics: Array.isArray(d.topics) ? d.topics.filter(t => typeof t === "string" && t) : [],
    sig: "",
    ...(typeof d.endpoint === "string" && d.endpoint ? { endpoint: d.endpoint } : (stored?.endpoint ? { endpoint: stored.endpoint } : {})),
    ...(typeof d.vapidPublicKey === "string" && d.vapidPublicKey ? { vapidPublicKey: d.vapidPublicKey } : (stored?.vapidPublicKey ? { vapidPublicKey: stored.vapidPublicKey } : {})),
    updatedAt: msgUpdatedAt
  });
}

if ("serviceWorker" in navigator && typeof navigator.serviceWorker.addEventListener === "function") {
  navigator.serviceWorker.addEventListener("message", e => {
    const d = e?.data;
    if (d?.type === "PLAY_ADHAN") handlePlayAdhanTrigger(d.prayerId || "", d.stationName || "", d);
    else if (d?.type === "STOP_ADHAN") stopAdhanPlayback({ broadcast: false });
    else if (d?.type === "ALERT_FIRED" || d?.type === "SW_ALERT_FIRED") {
      const incoming = Array.isArray(d.tags) ? d.tags : (typeof d.tag === "string" && d.tag ? [d.tag] : []);
      if (incoming.length) {
        if (typeof lazyHooks.mergeFiredAlertTags === "function") lazyHooks.mergeFiredAlertTags(incoming, new Date());
        else mergeSwFiredAlertTagsFallback(incoming);
      }
    } else if (d?.type === "PUSH_SUBSCRIPTION_ROTATED") {
      if (typeof lazyHooks.reconcileRotatedPushSubscription === "function") lazyHooks.reconcileRotatedPushSubscription(d);
      else reconcileRotatedPushFallback(d);
    } else if (d?.type === "SW_ACTIVATED") {
      reloadForSwVersion(String(d.version || ""));
    }
  });
}
(() => {
  try {
    const p = new URLSearchParams(window.location.search || ""), stop = p.has("stopAdhan"), id = p.get("playAdhan");
    if (!id && !stop) return;
    const opts = { fastingType: p.get("fastingType") || "", alertKind: p.get("alertKind") || "", fromUserGesture: true };
    for (const k of ["playAdhan", "stopAdhan", "fastingType", "alertKind"]) p.delete(k);
    const s = p.toString();
    window.history?.replaceState?.(null, "", `${window.location.pathname}${s ? `?${s}` : ""}${window.location.hash || ""}`);
    setTimeout(() => (stop ? stopAdhanPlayback() : handlePlayAdhanTrigger(id, "", opts)), 0);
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

function applyHijriMonthsTable(payload) {
  if (!isPlainRecord(payload)) return { applied: false, count: 0, changed: false, version: HIJRI_CONFIG.tableVersion || 0 };
  let count = 0, changed = false;
  const assignLen = (y, m, len) => {
    if ((len !== 29 && len !== 30) || !isValidHijriYM(y, m)) return;
    const key = `${y}-${m}`;
    if (HIJRI_CONFIG.monthLengths[key] !== len) changed = true;
    HIJRI_CONFIG.monthLengths[key] = len; count++;
  };
  if (isPlainRecord(payload.years)) {
    for (const [yk, arr] of Object.entries(payload.years)) {
      if (!/^\d{3,4}$/.test(yk) || !Array.isArray(arr) || arr.length !== 12 || !arr.every(v => v === 29 || v === 30)) continue;
      const y = Number.parseInt(yk, 10);
      for (let i = 0; i < 12; i++) assignLen(y, i + 1, arr[i]);
    }
  }
  if (isPlainRecord(payload.monthLengths)) {
    for (const [k, len] of Object.entries(payload.monthLengths)) {
      const m = /^(\d{3,4})-(1[0-2]|[1-9])$/.exec(k);
      if (m) assignLen(Number.parseInt(m[1], 10), Number.parseInt(m[2], 10), len);
    }
  }
  if (typeof payload.anchorGregorian === "string" && ISO_DATE_KEY_RE.test(payload.anchorGregorian)) {
    if (HIJRI_CONFIG.anchorGregorian !== payload.anchorGregorian) changed = true;
    HIJRI_CONFIG.anchorGregorian = payload.anchorGregorian;
  }
  if (isValidHijriObj(payload.anchorHijri)) {
    const { year, month, day } = payload.anchorHijri, a = HIJRI_CONFIG.anchorHijri;
    if (a.year !== year || a.month !== month || a.day !== day) changed = true;
    HIJRI_CONFIG.anchorHijri = { year, month, day };
  }
  if (count > 0) {
    HIJRI_CONFIG.tableVersion = Number.isInteger(payload.version) && payload.version > 0 ? payload.version : 1;
    HIJRI_CONFIG.tableSource = "external";
  }
  return { applied: count > 0, count, changed, version: HIJRI_CONFIG.tableVersion || 0 };
}

function utcDayToLocalDate(utcDay) {
  const d = new Date(utcDay * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function compareHijriDates(a, b) {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function diffHijriDays(from, to) {
  const cmp = compareHijriDates(from, to);
  if (cmp === 0) return 0;
  const sign = cmp < 0 ? 1 : -1, start = cmp < 0 ? from : to, end = cmp < 0 ? to : from;
  if (start.year === end.year && start.month === end.month) return sign * (end.day - start.day);
  let days = monthLen(start.year, start.month) - start.day, y = start.year, m = start.month + 1;
  if (m > 12) { m = 1; y++; }
  while (y < end.year || (y === end.year && m < end.month)) { days += monthLen(y, m); if (++m > 12) { m = 1; y++; } }
  return sign * (days + end.day);
}

function getActiveTimeZone() {
  return typeof state.location?.tz === "string" ? state.location.tz.trim() : "";
}

function getSharedSunsetBoundaries(now = new Date()) {
  return coreHooks.getSunsetBoundaries?.(now, state.coords, state.calcSettings || DEFAULT_CALC_SETTINGS, getActiveTimeZone()) ?? null;
}

function getHijriOffset() {
  return Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
}

function getSunsetRollover(now = new Date()) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const baseTimes = coreHooks.getCachedBaseTimes
    ? coreHooks.getCachedBaseTimes(ref)?.baseTimes
    : (coreHooks.getBaseTimes ? coreHooks.getBaseTimes(ref) : getSharedSunsetBoundaries(ref));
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

function getHijriDateKey(h = state.hijri) { return h && h.year && h.month && h.day ? TzDate.formatCivilDateKey(h.year, h.month, h.day) : ""; }
function parseIsoDateKeyParts(dateKey) { const m = ISO_DATE_KEY_RE.exec(String(dateKey || "")); return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null; }
function parseHijriDateKey(dateKey) { const p = parseIsoDateKeyParts(dateKey); return p && p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= 30 ? p : null; }
function isLegacyGregorianDateKey(dateKey) { const p = parseIsoDateKeyParts(dateKey); return Boolean(p && p.year >= 1900 && p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= 31); }
function isValidHijriDateKey(dateKey) { const h = parseHijriDateKey(dateKey); return Boolean(h && h.year >= 1300 && h.year < 1900 && h.day >= 1 && h.day <= monthLen(h.year, h.month)); }
function addHijriDateKeyDays(hijriOrKey, delta) { const h = typeof hijriOrKey === "string" ? parseHijriDateKey(hijriOrKey) : hijriOrKey; return h ? getHijriDateKey(addHijriDays(h, delta)) : ""; }
function gregorianToAnchorHijri(gy, gm, gd) {
  const a = parseIsoDateKeyParts(HIJRI_CONFIG.anchorGregorian);
  if (!a || !HIJRI_CONFIG.anchorHijri) return null;
  return addHijriDays(HIJRI_CONFIG.anchorHijri, Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS));
}
function gregorianKeyToHijriKey(gregKey, offset = null) {
  const p = parseIsoDateKeyParts(gregKey);
  if (!p || p.year < 1900 || p.month < 1 || p.month > 12 || p.day < 1 || p.day > 31) return "";
  const base = (HIJRI_INTL.supported && HIJRI_INTL.fromGregorian(p.year, p.month, p.day)) || gregorianToAnchorHijri(p.year, p.month, p.day);
  if (!base) return "";
  const eff = Number.isInteger(offset) ? offset : getHijriOffset();
  return getHijriDateKey(eff ? addHijriDays(base, eff) : base);
}
function resolveHijriDate(now) {
  const offset = getHijriOffset();
  if (isValidDateObj(now)) return addHijriDays(computeAutoHijriDate(now), offset);
  return state.hijri && state.hijri.year ? state.hijri : addHijriDays(computeAutoHijriDate(new Date()), offset);
}
function resolveCivilHijriDate(now) {
  const ref = isValidDateObj(now) ? now : new Date();
  const base = computeAutoHijriDate(ref, 0);
  if (base) return addHijriDays(base, getHijriOffset());
  return resolveHijriDate(ref);
}
function getCivilWorshipDayKey(now) {
  const ref = isValidDateObj(now) ? now : new Date();
  const h = resolveCivilHijriDate(ref);
  const hk = h ? getHijriDateKey(h) : "";
  if (hk) return hk;
  return TzDate.getCivilDateKey(ref, getActiveTimeZone());
}

function _fallbackReadWorshipHistory() {
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") {
    state.worshipHistory = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true });
  }
  return state.worshipHistory;
}
function _fallbackGetItemProgress(dateKey, itemId) {
  const key = (typeof dateKey === "string" && dateKey) || getCivilWorshipDayKey();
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
  _loadLazy("worship-history").then(m => m.syncStationToWorshipHistory(key, canonId, val, now)).catch(() => {});
}
function _fallbackSetStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const key = (typeof dateKey === "string" && dateKey) || getCivilWorshipDayKey(now), canonId = resolveCanonicalItemId(itemId);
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
  const key = (typeof dateKey === "string" && dateKey) || getCivilWorshipDayKey(now), canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return { done: false, steps: [] };
  if (_fallbackGetItemProgress(key, canonId).done) { _fallbackWriteStation(key, canonId, null, now); return { done: false, steps: [] }; }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  _fallbackWriteStation(key, canonId, { done: true, steps }, now);
  return { done: true, steps };
}
const { loadProgressStore, getItemProgress, setStepChecked, toggleItemCompleteAll } = _bindChf({ loadProgressStore: _fallbackReadWorshipHistory, getItemProgress: _fallbackGetItemProgress, setStepChecked: _fallbackSetStepChecked, toggleItemCompleteAll: _fallbackToggleItemCompleteAll });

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
  const list = Array.isArray(visibleParts) ? visibleParts : (visibleParts == null ? [] : [visibleParts]);
  const visible = list.filter(p => p != null).map(p => String(p).replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  const suffix = contextSuffix == null ? "" : String(contextSuffix).replace(/\s+/g, " ").trim();
  return visible && suffix ? `${visible} — ${suffix}` : (visible || suffix);
}

function getIslamicDayKey(now) {
  const h = resolveHijriDate(now);
  const hk = h ? getHijriDateKey(h) : "";
  if (hk) return hk;
  const ref = isValidDateObj(now) ? now : new Date();
  return getIslamicDayContext(ref).islamicDayKey;
}

const _readWorshipHistoryFallback = () => (state.excusedPauseActive = readExcusedPauseActive(), state.worshipHistory = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true, fresh: true }));
const { loadWorshipHistory, flushWorshipHistorySave, flushPendingTasbihPersistence, computeWorshipStreaks, isWorshipDayExcused, setExcusedPauseActive, rehydrateWorshipHistoryInPlace } = _bindChf({
  loadWorshipHistory: _readWorshipHistoryFallback, flushWorshipHistorySave: _false,
  flushPendingTasbihPersistence: () => Boolean(coreHooks.flushTasbihStateSave?.()),
  computeWorshipStreaks: () => ({ currentStreak: 0, commitmentDays: 0, longestStreak: 0, fastedDays: 0, todayCompletedPrayers: 0, todayAllObligatory: false, todayExcused: false, todayDhikrTotal: 0, todayTasbihSessions: 0 }),
  isWorshipDayExcused: _false, setExcusedPauseActive: _false, rehydrateWorshipHistoryInPlace: _readWorshipHistoryFallback
});

function formatHijriOffsetTag(offset) {
  return offset > 0 ? `+${offset}` : String(offset);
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
  if (SIGNED_INT_RE.test(trimmed)) migrated = normalizeHijriOffset(trimmed);
  else {
    try {
      const p = JSON.parse(trimmed);
      if (typeof p === "number") migrated = normalizeHijriOffset(p);
      else if (isPlainRecord(p)) {
        if (p.offset !== undefined) migrated = normalizeHijriOffset(p.offset);
        else if (isValidHijriObj(p)) migrated = normalizeHijriOffset(diffHijriDays(computeAutoHijriDate(now), { year: p.year, month: p.month, day: p.day }));
      }
    } catch {}
  }
  safeSetStorageItem(HIJRI_OFFSET_KEY, String(migrated));
  return migrated;
}
function loadHijriDate(now = new Date(), { deferRollover = false } = {}) {
  migrateLegacyHijriOverride(now);
  state.hijriOffset = readHijriOffset();
  state.hijri = addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  syncHijriDisplay();
  if (activePageConfig && !deferRollover) scheduleNextSunsetRollover(now);
}
function syncHijriDisplay() {
  const label = $("#hijriDateLabel"), btn = $("#hijriOffsetBtn"), dateText = formatHijriDateAr(state.hijri);
  if (label) {
    label.textContent = dateText;
    if (dateText) { label.removeAttribute("data-sk"); label.removeAttribute("aria-hidden"); }
  }
  if (btn) {
    const suffix = state.hijriOffset !== 0 ? `التاريخ الهجري — إزاحة ${state.hijriOffset > 0 ? "+" : "−"}${formatArCount(Math.abs(state.hijriOffset), AR_DAY_FORMS.oblique)}` : "التاريخ الهجري — افتراضي";
    btn.setAttribute("aria-label", buildAccessibleButtonLabel([dateText], suffix));
  }
}
function formatHijriDateAr(h) { return h && h.year && h.month && h.day ? `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year}` : ""; }
function applyHijriDateUpdatePreservingSelection(nextHijri) {
  const p = state.hijri, vt = Boolean(state.viewHijri && state.viewHijri.year === p.year && state.viewHijri.month === p.month), st = Boolean(state.selectedDay && compareHijriDates(state.selectedDay, p) === 0);
  state.hijri = nextHijri;
  if (vt) state.viewHijri = { ...nextHijri };
  if (st) state.selectedDay = { ...nextHijri };
}
function applyHijriMonthsFromSchedule(payload) {
  if (HIJRI_INTL.supported || !isPlainRecord(payload)) return false;
  const r = applyHijriMonthsTable(payload);
  if (r.changed && state.hijri) {
    applyHijriDateUpdatePreservingSelection(addHijriDays(computeAutoHijriDate(), state.hijriOffset));
    dayMatchCache.clear(); syncHijriDisplay(); lazyHooks.refreshActiveReaderOnVisible?.({ dateObj: state.hijri });
  }
  return r.applied;
}
const hijriOffsetBtnEl = $("#hijriOffsetBtn");
if (hijriOffsetBtnEl) { hijriOffsetBtnEl.onclick = e => { e.stopPropagation(); openHijriAdjustModal(hijriOffsetBtnEl); }; bindModalWarmup(hijriOffsetBtnEl, "hijri"); }

function setHijriOffset(offset) {
  const prevOffset = getHijriOffset(), nextOffset = normalizeHijriOffset(offset), delta = nextOffset - prevOffset;
  state.hijriOffset = nextOffset;
  safeSetStorageItem(HIJRI_OFFSET_KEY, String(nextOffset)); safeRemoveStorageItem(LEGACY_HIJRI_OVERRIDE_KEY); notifyBackupDataChanged();
  state.hijri = addHijriDays(computeAutoHijriDate(), nextOffset);
  state.viewHijri = { ...state.hijri }; state.selectedDay = { ...state.hijri }; state.trackerSelectedDateKey = null;
  flushWorshipHistorySave();
  if (delta !== 0) {
    if (state.worshipHistory) {
      state.worshipHistory = coreHooks.shiftHijriWorshipHistoryKeys ? coreHooks.shiftHijriWorshipHistoryKeys(state.worshipHistory, delta) : state.worshipHistory;
      saveWorshipHistory(undefined, { forcePrune: true });
    }
    try {
      const parsedQada = readLocalStorageJson(QADA_LEDGER_KEY, null, { plainObject: true, fresh: true }), normQada = coreHooks.normalizeQadaLedger;
      const src = typeof normQada === "function" ? (parsedQada ? normQada(parsedQada) : (state.qadaLedger ? normQada(state.qadaLedger) : null)) : (parsedQada || state.qadaLedger || null);
      if (src && (src.lastReconciledDate || src.reconciledDates?.length > 0)) {
        const shifted = coreHooks.shiftQadaLedgerDates ? coreHooks.shiftQadaLedgerDates(src, delta) : src;
        state.qadaLedger = shifted; writeLocalStorageJson(QADA_LEDGER_KEY, shifted);
      }
    } catch {}
  } else loadWorshipHistory();
  invalidateWorshipCache(); dayMatchCache.clear(); lazyHooks.clearMonthlyTimetableCache?.();
  syncHijriDisplay(); renderWorshipTimes(); triggerBackgroundAlertSync({ force: true });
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
  const dayCtx = getIslamicDayContext(now), nextHijri = dayCtx.hijriDate || addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  if (compareHijriDates(nextHijri, state.hijri) === 0) return false;
  flushPendingTasbihPersistence(); applyHijriDateUpdatePreservingSelection(nextHijri);
  invalidateWorshipCache(); dayMatchCache.clear(); lazyHooks.clearMonthlyTimetableCache?.();
  syncHijriDisplay(); loadProgressStore();
  syncTabsAfterHijriChange({ includeTimes: true, allowUndefinedCalendar: true });
  lazyHooks.refreshActiveReaderOnVisible?.({ dateObj: state.hijri });
  if (state.activeModal?.isMonthlyTimetable) lazyHooks.renderMonthlyTimetableBody?.();
  if (state.activeTab !== "times") triggerBackgroundAlertSync({ now, force: true });
  return true;
}

function getLocationPillText(loc = state.location) {
  if (!hasResolvedLocation(loc, loc === state.location ? state.coords : null)) {
    return state.locationStatus === "resolving" ? "" : "اختر مدينتك";
  }
  if (loc.source === "ip") return `${loc.cityAr || "موقع تقريبي"} (تقريبي)`;
  return loc.cityAr || "موقع محفوظ";
}

const LOCATION_SOURCE_LABELS = Object.freeze({ gps: "GPS", ip: "موقع تقريبي (IP)", nominatim: "بحث عبر الإنترنت", catalog: "من القائمة", manual: "إحداثيات يدوية", unset: "غير محدد" });
const getLocationSourceLabel = source => LOCATION_SOURCE_LABELS[source] || "غير محدد";
function formatApproxCoords(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) ? `${la.toFixed(2)}°, ${ln.toFixed(2)}°` : "";
}
const buildLocationPayload = loc => ({ lat: Number(loc.lat), lng: Number(loc.lng), cityAr: loc.cityAr || "", countryAr: loc.countryAr || "", tz: typeof loc.tz === "string" ? loc.tz.trim() : "", source: loc.source || "manual" });
function writeUnifiedLocationSettings(partial) {
  if (typeof localStorage === "undefined") return null;
  const next = { version: 1, ...readLocalStorageJson(LOCATION_SETTINGS_KEY, {}, { plainObject: true }), ...partial };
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
  const unifiedPatch = { ...payload, onlineGeocodingEnabled: typeof state.onlineGeocodingEnabled === "boolean" ? state.onlineGeocodingEnabled : true };
  if (state.calcSettings && typeof state.calcSettings === "object") {
    const cs = state.calcSettings;
    Object.assign(unifiedPatch, { method: cs.method || "Jafari", customAngles: cs.customAngles || { fajr: 16, maghrib: 4.5, isha: 14 }, highLatitudeRule: cs.highLatitudeRule || "recommended", madhab: cs.madhab || "Shafi" });
    if (cs.adjustments) unifiedPatch.adjustments = cs.adjustments;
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
  state.renderedTabs.tracker ? renderTrackerTab() : (state.dirtyTabs.tracker = true);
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

function formatClockTime(d, tzOverride, withSeconds = false) {
  if (!d || isNaN(d.getTime())) return withSeconds ? "--:--:--" : "--:--";
  const tz = tzOverride !== undefined ? tzOverride : getActiveTimeZone();
  return TzDate.formatArabicClockTime(d, tz, withSeconds);
}
const fmtTime = (d, tz) => formatClockTime(d, tz, false);
const fmtTimeWithSeconds = (d, tz) => formatClockTime(d, tz, true);
function fmtCountdown(ms) {
  const p = ms > 0 ? ms : ms + DAY_MS;
  return `${String(Math.floor(p / 3600000)).padStart(2, "0")}:${String(Math.floor((p % 3600000) / 60000)).padStart(2, "0")}:${String(Math.floor((p % 60000) / 1000)).padStart(2, "0")}`;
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
  const u = readLocalStorageJson(LOCATION_SETTINGS_KEY, null, { plainObject: true });
  if (u && typeof u.method === "string") return normalizeCalcSettings(u);
  const p = readLocalStorageJson(CALC_SETTINGS_KEY, null);
  return p ? normalizeCalcSettings(p) : cloneDefaultCalcSettings();
}
function persistCalcSettings(settings) {
  const n = normalizeCalcSettings(settings);
  if (typeof localStorage !== "undefined") {
    writeLocalStorageJson(CALC_SETTINGS_KEY, n);
    const patch = { ...(state.location && typeof state.location === "object" ? buildLocationPayload(state.location) : {}), method: n.method, customAngles: n.customAngles, highLatitudeRule: n.highLatitudeRule, madhab: n.madhab, adjustments: n.adjustments };
    if (typeof state.onlineGeocodingEnabled === "boolean") patch.onlineGeocodingEnabled = state.onlineGeocodingEnabled;
    writeUnifiedLocationSettings(patch);
  }
  notifyBackupDataChanged();
  return n;
}
const getCalcMethodMeta = id => CALC_METHODS.find(m => m.id === id) || CALC_METHODS[0];
const getCalcSettingsKey = serializeCalcSettingsKey;
const _fbPendingPractice = it => Boolean(it && (!it.entry_kind || it.entry_kind === "practice") && it.content_status === "pending_text");
const _fbCanonicalShelf = it => it?.main?.trim() || it?.type?.trim() || "الأدعية المأثورة";
const isStructuralNote = it => Boolean(it && it.entry_kind === "structural_note");
const isReferenceNote = it => Boolean(it && it.entry_kind === "reference_note");
const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;
const hasArabicText = it => typeof it?.arabic_text === "string" && ARABIC_LETTER_RE.test(it.arabic_text.trim());
function resolveCanonicalItem(itemOrId) {
  if (itemOrId == null) return null;
  let cur = typeof itemOrId === "object" ? itemOrId : (state.dataById instanceof Map ? state.dataById.get(Number(itemOrId)) : null);
  if (!cur) return typeof itemOrId === "object" ? itemOrId : null;
  const seen = new Set();
  while (cur && cur.canonical_id != null) {
    const cid = Number(cur.canonical_id);
    if (!Number.isInteger(cid) || seen.has(cid)) break;
    seen.add(cid);
    const t = state.dataById instanceof Map ? state.dataById.get(cid) : (Array.isArray(state.data) ? state.data.find(x => x && Number(x.id) === cid) : null);
    if (!t) break;
    cur = t;
  }
  return cur;
}
function resolveCanonicalItemId(itemId) {
  if (typeof itemId === "string") {
    const m = /^m-(\d+)$/.exec(itemId), r = m ? resolveCanonicalItem(Number(m[1])) : null;
    return r && Number.isInteger(Number(r.id)) ? "m-" + Number(r.id) : itemId;
  }
  const num = Number(itemId), r = Number.isInteger(num) && num > 0 ? resolveCanonicalItem(num) : null;
  return r && Number.isInteger(Number(r.id)) ? Number(r.id) : itemId;
}

function resetCalcHubGuard() {
  sharedRefs.activeCalcHubGuard = null;
}

function applyCalcSettingsUpdate(nextSettings, options = {}) {
  const normalized = persistCalcSettings(nextSettings);
  state.calcSettings = normalized;
  syncSettingsCalcSummary(); invalidateWorshipCache(); dayMatchCache.clear();
  if (!safeGetStorageItem(LEGACY_HIJRI_OVERRIDE_KEY)) loadHijriDate();
  loadProgressStore(); renderWorshipTimes();
  state.renderedTabs.tracker ? renderTrackerTab() : (state.dirtyTabs.tracker = true);
  triggerBackgroundAlertSync({ force: true });
  state.renderedTabs.calendar = true; state.dirtyTabs.calendar = !state.dataLoaded;
  if (options.message) {
    if (options.undoSnapshot) {
      const undo = normalizeCalcSettings(options.undoSnapshot);
      toast(options.message, { variant: "success", actionLabel: "تراجع", onAction: () => { applyCalcSettingsUpdate(undo, { message: "تم التراجع عن تعديل إعدادات الحساب" }); if (state.calcDialogOpen) sharedRefs.activeCalcHubGuard?.syncForm?.(undo); } });
    } else toast(options.message);
  }
  return normalized;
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
let _paintReady = false, _paintQ = [];
function markFirstPaintReady() { if (_paintReady) return; _paintReady = true; for (const f of _paintQ.splice(0)) f(); }
function schedulePostPaintIdleWork(fn, timeoutMs = 1500, fallbackDelayMs = 32) {
  if (typeof fn !== "function") return null;
  let off = false, stop = null;
  const go = () => { if (!off) stop = scheduleAfterFrameIdleWork(fn, timeoutMs, fallbackDelayMs); };
  _paintReady || !activePageConfig ? go() : _paintQ.push(go);
  return () => { off = true; stop?.(); };
}

const _fbNormArSearch = s => { const t = normAr(s); return t ? t.toLowerCase().replace(/\s+/g, " ").trim() : ""; };
const _fbMatchesAllTokens = (t, toks) => toks.every(x => t.includes(x));
const { isPublishablePractice, getCanonicalShelf, normArSearch, getItemTemporalLabel, getItemSearchFields } = _bindChf({
  isPublishablePractice: it => Boolean(it && (!it.entry_kind || it.entry_kind === "practice") && (!it.content_status || it.content_status === "complete") && it.schedule_mode !== "excluded" && it.canonical_id == null),
  getCanonicalShelf: _fbCanonicalShelf,
  normArSearch: _fbNormArSearch, getItemTemporalLabel: () => "مطلق", getItemSearchFields: () => null
});

function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { t = clearTimer(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.cancel = () => { t = clearTimer(t); };
  return d;
}
const itemDetailCache = new Map();
const HTML_ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = str => String(str ?? "").replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch]);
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
function getItemAccordionCount(it) {
  if (!it || isStructuralNote(it) || isReferenceNote(it)) return 0;
  const c = itemDetailCache.get(it.id), m = c ? { ...it, ...c } : it, g = m.guide || {};
  let n = 2;
  if (typeof m.fadila === "string" && m.fadila.trim()) n++;
  const wt = typeof g.waking === "string" ? g.waking.trim() : "";
  if (wt && wt !== "النهوض بسكينة وطمأنينة، وتنظيف الفم (بالسواك أو المضمضة)، واستحضار الخشوع والتفرغ للعبادة.") n++;
  const ct = typeof g.closing === "string" ? g.closing.trim() : "";
  if (ct && ct !== "الختام بالصلاة على محمد وآل محمد، ثم سجدة الشكر أو الدعاء بالقبول وقضاء الحوائج وتعجيل الفرج.") n++;
  if (m.after_ziyarah) n++;
  if (shouldIncludeWuduForItem(it)) n++;
  return n;
}
let modalTriggerEl = null;
let modalTriggerId = "";
let modalFallbackFocusTarget = null;
function syncTasbihFabVisibility() { const fab = $("#tasbihFab"); if (fab) fab.hidden = false; }

function isElVisible(sel) {
  const el = $(sel);
  return Boolean(el && !el.hidden);
}

function isAnyOverlayOpen() {
  return ["#modalRoot", "#tasbihModalRoot", "#tasbihResetModalRoot", "#tasbihCustomModalRoot", "#tasbihDeleteModalRoot", "#readerGuideSheet", "#readerCollectionSheet"]
    .some(isElVisible);
}

let modalOnClose = null;
let cancelModalFocus = null;
let pendingReaderPrefetchController = null;

let _modalEventsBound = false;
function ensureModalDomReady() {
  const root = ensureModalRoot() || $("#modalRoot");
  if (root && !_modalEventsBound) {
    _modalEventsBound = true;
    const c = $("#dlgCloseBtn"); if (c) c.onclick = () => closeModal({ triggerEl: c });
    const s = $("#dlgSourceBtn"); if (s) s.onclick = () => toggleDlgSourcePopover();
    bindDialogBackdropDismiss(root, () => closeModal({ triggerEl: $("#dlgCloseBtn") }));
    root.addEventListener("cancel", e => {
      e.preventDefault();
      if (isElVisible("#dlgSourcePopover")) closeDlgSourcePopover(true);
      else closeModal({ fromEscape: true });
    });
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
  modalFallbackFocusTarget = options.fallbackFocusTarget || null;
  const root = ensureModalDomReady();
  if (root) root.classList.toggle("modal-root--sheet", Boolean(options.sheet));
  if (root && root.hidden) {
    modalTriggerEl = triggerEl || (typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
    modalTriggerId = modalTriggerEl && typeof modalTriggerEl.id === "string" && modalTriggerEl.id.trim() ? modalTriggerEl.id.trim() : "";
  }
  runWithOverlaysCss(() => {
    openNativeDialog(root);
    cancelModalFocus?.();
    cancelModalFocus = scheduleElementFocus(() => {
      const init = typeof options.initialFocusEl === "function" ? options.initialFocusEl() : options.initialFocusEl;
      if (init && typeof init.focus === "function" && !(typeof Node !== "undefined" && init instanceof Node && !init.isConnected) && !init.hidden && !init.disabled && !init.inert && !init.closest?.("[hidden], [inert]")) return init;
      return $("#dlgCloseBtn") || $("#modalDialog");
    }, () => Boolean(root && !root.hidden));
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
  const prevModal = state.activeModal;
  if (prevModal) {
    prevModal._imsakiyahRenderToken = (prevModal._imsakiyahRenderToken || 0) + 1;
    if (prevModal._imsakiyahRowsRafId != null) { cancelRaf(prevModal._imsakiyahRowsRafId); prevModal._imsakiyahRowsRafId = null; }
    if (prevModal._imsakiyahRafId != null) { cancelRaf(prevModal._imsakiyahRafId); prevModal._imsakiyahRafId = null; }
    if (prevModal._imsakiyahRo) { try { prevModal._imsakiyahRo.disconnect(); } catch {} prevModal._imsakiyahRo = null; }
    if (prevModal._imsakiyahBeforePrintHandler && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("beforeprint", prevModal._imsakiyahBeforePrintHandler);
      prevModal._imsakiyahBeforePrintHandler = null;
    }
    prevModal._flushImsakiyahRows = null;
  }
  state.activeModal = null;
  if (flag !== "locationDialogOpen" && flag !== "calcDialogOpen") clearCalcSettingsDraft();
  for (const k of ["locationDialogOpen", "calcDialogOpen", "qiblaDialogOpen", "backupDialogOpen"]) state[k] = flag === k;
  closeDlgSourcePopover(false);
  const root = flag === "__close__" ? $("#modalRoot") : ensureModalDomReady();
  const body = $("#dlgBody");
  const srcBtn = $("#dlgSourceBtn");
  if (srcBtn) srcBtn.hidden = true;
  if (body) body.classList.remove("dlg-body--flush-bottom");
  if (root) root.classList.remove("modal-root--sheet", "modal-root--timetable");
  if (typeof prevOnClose === "function") { try { prevOnClose(); } catch {} }
}
function syncProgressViews(dateKey) {
  if (dateKey === getCivilWorshipDayKey() || dateKey === getHijriDateKey(state.hijri)) {
    refreshWorshipProgressUI();
    state.renderedTabs.library ? renderLibraryTab() : (state.dirtyTabs.library = true);
  }
  state.renderedTabs.tracker ? renderTrackerTab() : (state.dirtyTabs.tracker = true);
  if (!state.renderedTabs.calendar) state.dirtyTabs.calendar = true;
}
function closeModal(o) {
  if (!(o && o.force === true) && state.calcDialogOpen && lazyHooks.handleCalcDirtyCloseAttempt?.(o)) return;
  cancelModalFocus?.(); cancelModalFocus = null;
  const root = $("#modalRoot"), wasOpen = Boolean(root && !root.hidden);
  if (wasOpen) closeNativeDialog(root);
  const triggerEl = modalTriggerEl, triggerId = modalTriggerId, openFallback = modalFallbackFocusTarget;
  modalTriggerEl = null; modalTriggerId = ""; modalFallbackFocusTarget = null;
  resetSharedModalState("__close__");
  if (!wasOpen || (o && o.restoreFocus === false)) return;
  const resolveTarget = t => (typeof t === "function" ? t() : t);
  if (focusElementSafely(triggerEl)) return;
  if (triggerId && typeof document !== "undefined" && typeof document.getElementById === "function" && focusElementSafely(document.getElementById(triggerId))) return;
  if (o?.fallbackFocusTarget && focusElementSafely(resolveTarget(o.fallbackFocusTarget))) return;
  if (openFallback && focusElementSafely(resolveTarget(openFallback))) return;
  focusElementSafely($("#mainContent") || $("main[tabindex='-1']"));
}
function openConfirmModal(o = {}) {
  resetSharedModalState();
  const dt = $("#dlgTitle"), db = $("#dlgBody");
  if (!dt || !db) { if (typeof o.onMissingDialog === "function") o.onMissingDialog(); return false; }
  const cId = o.cancelId || "confirmCancelBtn", okId = o.confirmId || "confirmOkBtn";
  const rem = o.reminderText ? `<p class="${escapeHtml(o.reminderClass || "history-reset-reminder")}">${escapeHtml(o.reminderText)}</p>` : "";
  dt.textContent = o.title || "";
  db.innerHTML = `<div class="${escapeHtml(o.bodyClass || "tasbih-submodal-body")}"><p class="${escapeHtml(o.messageClass || "tasbih-reset-confirm-text")}"${o.messageId ? ` id="${escapeHtml(o.messageId)}"` : ""}>${o.messageHtml !== undefined ? o.messageHtml : ""}</p>${rem}<div class="${escapeHtml(o.actionsClass || "tasbih-submodal-actions")}"><button type="button" class="btn outlined sl" id="${escapeHtml(cId)}">${escapeHtml(o.cancelLabel || "إلغاء")}</button><button type="button" class="btn btn-danger sl" id="${escapeHtml(okId)}">${o.confirmHtml !== undefined ? o.confirmHtml : escapeHtml(o.confirmLabel || "تأكيد")}</button></div></div>`;
  if (o.messageHtml === undefined && o.messageText !== undefined) {
    const el = o.messageId ? $(`#${o.messageId}`) : db.querySelector("p");
    if (el) el.textContent = o.messageText;
  }
  const cBtn = $(`#${cId}`), okBtn = $(`#${okId}`);
  if (cBtn) cBtn.onclick = () => closeModal();
  if (okBtn && typeof o.onConfirm === "function") okBtn.onclick = o.onConfirm;
  const shouldFocusCancel = o.focusCancel !== false;
  const modalOpts = { initialFocusEl: o.initialFocusEl || (shouldFocusCancel ? cBtn : null) };
  if (o.onClose) modalOpts.onClose = o.onClose;
  if (o.fallbackFocusTarget) modalOpts.fallbackFocusTarget = o.fallbackFocusTarget;
  showModal(o.triggerEl || null, modalOpts);
  if (o.announceText) announceStatus(o.announceText);
  return true;
}
if ($("#modalRoot")) ensureModalDomReady();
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

function applyReaderPrefs(prefs = {}, persist = false) {
  const fontSize = clampReaderFontSize(prefs.fontSize ?? state.readerFontSize);
  const lineHeight = normalizeReaderLineHeight(prefs.lineHeight ?? state.readerLineHeight);
  const sepia = typeof prefs.sepia === "boolean" ? prefs.sepia : Boolean(state.readerSepia);
  const showTashkeel = typeof prefs.showTashkeel === "boolean" ? prefs.showTashkeel : state.readerShowTashkeel !== false;
  const tashkeelChanged = state.readerShowTashkeel !== showTashkeel;
  const keepAwake = typeof prefs.keepAwake === "boolean" ? prefs.keepAwake : (typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT);
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(prefs.autoScrollSpeed ?? state.readerAutoScrollSpeed);
  const next = { fontSize, lineHeight, sepia, showTashkeel, keepAwake, autoScrollSpeed };
  Object.assign(state, { readerFontSize: fontSize, readerLineHeight: lineHeight, readerSepia: sepia, readerShowTashkeel: showTashkeel, readerKeepAwake: keepAwake, readerAutoScrollSpeed: autoScrollSpeed });
  const rootStyle = typeof document !== "undefined" ? document.documentElement?.style : null;
  if (rootStyle) {
    rootStyle.setProperty("--reader-font-size", `${fontSize}px`);
    rootStyle.setProperty("--ui-font-scale", String(computeUiFontScale(fontSize)));
    rootStyle.setProperty("--reader-line-height", String(lineHeight));
  }
  if (persist) saveReaderPrefsToStorage();
  lazyHooks.syncTypographyControlsUI?.();
  if (tashkeelChanged) lazyHooks.refreshReaderTextDisplay?.();
  syncReciteDockUI();
  return next;
}

let _hydratedReaderStorage = null, _hydratedReaderPrefsRaw, _hydratedReaderFontRaw;
function rehydrateReaderPrefsFromStorage({ skipIfUnchanged = false } = {}) {
  const curStorage = typeof localStorage !== "undefined" ? localStorage : null, rawPrefs = safeGetStorageItem(READER_PREFS_KEY), rawFont = rawPrefs ? null : safeGetStorageItem(READER_FONT_SIZE_KEY);
  if (skipIfUnchanged && _hydratedReaderStorage === curStorage && _hydratedReaderPrefsRaw === rawPrefs && _hydratedReaderFontRaw === rawFont) return;
  const next = { fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false, showTashkeel: true, keepAwake: READER_KEEP_AWAKE_DEFAULT, autoScrollSpeed: READER_AUTO_SCROLL_SPEED_DEFAULT };
  try {
    if (rawPrefs) {
      const p = readLocalStorageJson(READER_PREFS_KEY, null, { plainObject: true });
      if (p) {
        if (p.fontSize != null) next.fontSize = clampReaderFontSize(p.fontSize);
        if (p.lineHeight != null) next.lineHeight = normalizeReaderLineHeight(p.lineHeight);
        if (typeof p.sepia === "boolean") next.sepia = p.sepia;
        if (typeof p.showTashkeel === "boolean") next.showTashkeel = p.showTashkeel;
        if (typeof p.keepAwake === "boolean") next.keepAwake = p.keepAwake;
        if (p.autoScrollSpeed != null) next.autoScrollSpeed = normalizeReaderAutoScrollSpeed(p.autoScrollSpeed);
      }
    } else if (rawFont !== null && rawFont !== "") next.fontSize = clampReaderFontSize(Number(rawFont));
  } catch {}
  applyReaderPrefs(next, false);
  _hydratedReaderStorage = curStorage; _hydratedReaderPrefsRaw = rawPrefs; _hydratedReaderFontRaw = rawFont;
}
function loadReaderPrefs({ force = false } = {}) { rehydrateReaderPrefsFromStorage({ skipIfUnchanged: !force }); lazyHooks.reloadCollectionsFromStorage?.({ force }); }

function matchesSearchShortcut(e, letter, code) {
  const key = String(e.key || "").toLowerCase();
  return key === letter || (e.code === code && !/^[a-z]$/i.test(key));
}

const INTERACTIVE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]);
if (typeof document !== "undefined") document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && matchesSearchShortcut(e, "k", "KeyK") && !isAnyOverlayOpen()) {
    e.preventDefault();
    openGlobalSearchModal(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    return;
  }
  if (
    isElVisible("#tasbihModalRoot") &&
    !isElVisible("#tasbihResetModalRoot") &&
    !isElVisible("#tasbihDeleteModalRoot") &&
    !isElVisible("#tasbihCustomModalRoot") &&
    (e.code === "Space" || e.key === " ") && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey
  ) {
    const ae = document.activeElement, tag = ae?.tagName ? String(ae.tagName).toUpperCase() : "";
    if (!INTERACTIVE_TAGS.has(tag) && !(ae && (ae.isContentEditable || ae.getAttribute?.("contenteditable") != null))) {
      e.preventDefault(); lazyHooks.tapTasbih?.(); return;
    }
  }
  if (e.key === "Escape" && !isAnyOverlayOpen()) {
    if (isElVisible("#adhanBanner")) { e.preventDefault(); lazyHooks.stopAdhanPlayback?.(); return; }
    const trigger = closeHeaderPopovers();
    if (trigger) { e.preventDefault(); trigger.focus(); }
  }
});

const SETTINGS_RETURN_KEYS = new Set(["times", "calendar", "library", "tracker"]);
const SETTINGS_RETURN_STORAGE_KEY = "mafatih_settings_return_from";

function recordSettingsReturnOrigin(pageId) {
  if (typeof pageId !== "string") return;
  const key = pageId.trim().toLowerCase();
  if (!SETTINGS_RETURN_KEYS.has(key)) return;
  try { if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SETTINGS_RETURN_STORAGE_KEY, key); } catch {}
}
function getCurrentPageId() { return (typeof document !== "undefined" && document.body?.dataset?.page) || "times"; }
const TAB_RENDERERS = { calendar: () => coreHooks.renderCalendarPage?.(), library: () => renderLibraryTab(), tracker: () => renderTrackerTab() };
function ensureTabRendered(name) {
  if (TAB_RENDERERS[name]) {
    if (!state.renderedTabs[name] || state.dirtyTabs[name]) { TAB_RENDERERS[name](); state.renderedTabs[name] = true; state.dirtyTabs[name] = false; }
  } else if (name === "settings") {
    coreHooks.syncSettingsReturnLinks?.(); renderOfflineLibraryCard();
    if (state.dataLoaded && !state.offlinePack.downloading) refreshOfflinePackStatus();
  }
}
let initialDeedUrlHandled = false, deedPopstateListenerBound = false;
function getRequestedDeedIdFromUrl() {
  if (typeof window === "undefined" || !window.location || typeof URLSearchParams !== "function") return null;
  try {
    const params = new URLSearchParams(window.location.search), raw = getCurrentPageId() === "aml" ? (params.get("id") ?? params.get("deed")) : params.get("deed");
    if (raw == null || !raw.trim()) return null;
    const num = Number(raw.trim());
    return Number.isInteger(num) && num >= 0 ? num : null;
  } catch { return null; }
}

const _catCall = fn => (...a) => typeof coreHooks[fn] === "function" ? coreHooks[fn](...a) : _loadLazy("catalog-store").then(m => m[fn](...a));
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

function clearSunsetRolloverTimer() { sunsetRolloverTimerId = clearTimer(sunsetRolloverTimerId); }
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
  [ALERT_PREFS_KEY]: "alertPrefs", [FIRED_ALERTS_KEY]: "firedAlerts", [TIMER_FILTERS_STORAGE_KEY]: "timerFilters", [SHURUQ_TOGGLE_KEY]: "worshipToggles",
  [ASR_FADILA_TOGGLE_KEY]: "worshipToggles", [ISHA_OPT_TOGGLE_KEY]: "worshipToggles", [MAFATIH_MANIFEST_HASHES_KEY]: "manifestHashes"
});
const SYNCED_STORAGE_KEYS = Object.freeze(Object.keys(SYNCED_STORAGE_KEY_DOMAINS));
const ALL_SYNC_DOMAINS = Object.freeze(Array.from(new Set(Object.values(SYNCED_STORAGE_KEY_DOMAINS))));
const observedStorageRaw = new Map();
let observedStorageCaptured = false;
let crossTabStorageListenerBound = false;
function captureObservedStorageSnapshot(keys = SYNCED_STORAGE_KEYS) {
  for (const k of keys) observedStorageRaw.set(k, safeGetStorageItem(k));
  if (keys === SYNCED_STORAGE_KEYS) observedStorageCaptured = true;
}
function hasActivePageConfig() { return Boolean(activePageConfig); }
function getActivePageConfig() { return activePageConfig; }
function handleCrossTabStorageEvent(event) {
  if (!event) return false;
  if (typeof lazyHooks.handleCrossTabStorageEvent === "function") return lazyHooks.handleCrossTabStorageEvent(event);
  try { if (event.storageArea && typeof localStorage !== "undefined" && event.storageArea !== localStorage) return false; } catch {}
  const k = event.key;
  if (k === null) clearStorageCache();
  else invalidateStorageCacheKey(k);
  if (k !== null && !Object.hasOwn(SYNCED_STORAGE_KEY_DOMAINS, k)) return false;
  _loadLazy("cross-tab-sync").then(m => m.handleCrossTabStorageEvent(event)).catch(() => {});
  return true;
}
function reconcileStorageChangesOnVisible(opts = null) {
  clearStorageCache();
  if (!observedStorageCaptured && observedStorageRaw.size === 0) {
    captureObservedStorageSnapshot();
    return [];
  }
  if (typeof lazyHooks.reconcileStorageChangesOnVisible === "function") return lazyHooks.reconcileStorageChangesOnVisible(opts);
  const changed = [];
  for (const k of SYNCED_STORAGE_KEYS) {
    if (safeGetStorageItem(k, { fresh: true }) !== (observedStorageRaw.get(k) ?? null)) {
      const d = SYNCED_STORAGE_KEY_DOMAINS[k];
      if (d && !changed.includes(d)) changed.push(d);
    }
  }
  if (changed.includes("worshipHistory")) rehydrateWorshipHistoryInPlace();
  if (changed.length) _loadLazy("cross-tab-sync").then(m => m.reconcileStorageChangesOnVisible(opts)).catch(() => {});
  return changed;
}

function bootPage(pageConfig = {}) {
  activePageConfig = pageConfig;
  _paintReady = false; _paintQ = [];
  const earlyCatalogTask = typeof document !== "undefined" ? loadCatalogInBackground(pageConfig?.catalogNeeds) : null;
  const isBrowserOrigin = Boolean(typeof process === "undefined" && typeof window !== "undefined" && window.location && /^https?:$/.test(window.location.protocol || ""));
  const isUnsetLoc = () => !hasResolvedLocation(state.location, state.coords);
  const allowIpGeo = Boolean(pageConfig?.parallelIpGeo === true);
  const canIpGeo = () => Boolean(allowIpGeo && isBrowserOrigin && isUnsetLoc() && state.onlineGeocodingEnabled !== false && (typeof navigator === "undefined" || navigator.onLine !== false));
  const deferReflow = () => Boolean(coreHooks.isWorshipFirstPaintDone?.());
  let earlyIpGeoTask = null;
  if (typeof document !== "undefined" && canIpGeo()) {
    let prefetchedResponsePromise = null;
    const headPrefetch = typeof window !== "undefined" ? window.__ipGeoPrefetch : null;
    if (headPrefetch && headPrefetch.promise) {
      prefetchedResponsePromise = headPrefetch.promise;
      try { delete window.__ipGeoPrefetch; } catch { window.__ipGeoPrefetch = null; }
    } else if (typeof fetch === "function") {
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, IP_GEOLOCATION_TIMEOUT_MS) : null;
      prefetchedResponsePromise = fetch(IP_GEOLOCATION_ENDPOINT, ctrl ? { mode: "cors", credentials: "omit", headers: { Accept: "application/json" }, signal: ctrl.signal } : { mode: "cors", credentials: "omit", headers: { Accept: "application/json" } })
        .finally(() => { clearTimer(tid); });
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
    if (page !== "aml") loadHijriDate(undefined, { deferRollover: isBrowserOrigin });
    const catalogTask = earlyCatalogTask || loadCatalogInBackground(pageConfig.catalogNeeds);
    const ipGeoTask = earlyIpGeoTask || (canIpGeo() ? autoDetectLocationByIpIfUnset({ shouldDeferWorshipReflow: deferReflow }) : null)
      || (isBrowserOrigin && allowIpGeo && isUnsetLoc() ? autoDetectLocationByIpIfUnset({ shouldDeferWorshipReflow: deferReflow }) : null);
    const bootCtx = { catalogTask, ipGeoTask };
    loadWorshipHistory(); loadQadaLedger();
    if (isBrowserOrigin && !ipGeoTask && isUnsetLoc() && state.locationStatus === "resolving") {
      state.locationStatus = "failed";
    }
    pageConfig?.onBeforeRender?.(bootCtx);
    typeof pageConfig?.onRender === "function" ? pageConfig.onRender() : ensureTabRendered(page);
    if (page !== "times" && (!pageConfig.catalogNeeds?.index || state.dataLoaded)) markFirstPaintReady();
    syncLocationUI();
    syncTasbihFabVisibility();
    if (state.locationNeedsMigration) ensureCitiesLoaded();
    pageConfig.onAfterBoot?.(bootCtx);
    if (isBrowserOrigin && allowIpGeo && !isUnsetLoc() && state.location?.source === "ip") {
      schedulePostPaintIdleWork(() => {
        if (state.location?.source !== "ip" || typeof navigator === "undefined" || !navigator.geolocation || typeof navigator.permissions?.query !== "function") return;
        navigator.permissions.query({ name: "geolocation" }).then(perm => {
          if (perm?.state === "granted" && state.location?.source === "ip") {
            autoDetectLocationByIpIfUnset({ shouldDeferWorshipReflow: deferReflow });
          }
        }).catch(() => {});
      }, 2000, 120);
    }
    const runPostBootDeferred = () => {
      captureObservedStorageSnapshot();
      if (page !== "aml") scheduleNextSunsetRollover();
    };
    if (isBrowserOrigin) schedulePostPaintIdleWork(runPostBootDeferred, 1500, 80);
    else runPostBootDeferred();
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
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        const hadNp = _npRef !== null, prevNp = _npVal;
        if (getNotifPermission(true) !== prevNp && hadNp) { syncNotifBtn(); if (_npVal === "granted") triggerBackgroundAlertSync({ force: true }); }
        reconcileStorageChangesOnVisible({ immediate: true });
        if (page !== "aml") { syncHijriRollover(); scheduleNextSunsetRollover(); }
        pageConfig?.onVisible?.({ persisted: false });
        const rv = $("#readerView");
        if (rv && !rv.hidden && state.readerKeepAwake) acquireReaderWakeLock();
      } else {
        flushPendingTasbihPersistence(); captureObservedStorageSnapshot();
        pageConfig?.onHidden?.(); pauseReaderAutoScroll("hidden"); releaseReaderWakeLock();
      }
    });
    if (hasWinEvents) {
      window.addEventListener("pagehide", () => { flushPendingTasbihPersistence(); captureObservedStorageSnapshot(); pageConfig?.onPageHide?.(); });
      window.addEventListener("pageshow", event => {
        const persisted = Boolean(event?.persisted);
        if (persisted) reconcileStorageChangesOnVisible({ immediate: true });
        if (page !== "aml") { syncHijriRollover(); if (persisted || sunsetRolloverTimerId === null) scheduleNextSunsetRollover(); }
        if (persisted) pageConfig?.onVisible?.({ persisted: true });
      });
    }
  };
  if (typeof document !== "undefined") {
    const qBtn = $("#qiblaBtn"), tFab = $("#tasbihFab");
    if (qBtn) { qBtn.onclick = () => openQiblaDialog({ triggerEl: qBtn }); bindModalWarmup(qBtn, "qibla"); }
    if (tFab) { tFab.onclick = () => openTasbihModal({ triggerEl: tFab }); bindModalWarmup(tFab, "tasbih"); }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", runInit, { once: true });
    else runInit();
  }
}

const _lazyCache = Object.create(null);
const LAZY_REGISTRY = {
  "location-hub": { fns: [() => import("./location-hub.js"), () => import("./astro-engine.js"), () => import("./location-ip.js")], overlay: 1 },
  "location-ip": { fns: [() => import("./location-ip.js")] },
  "qibla": { fns: [() => import("./qibla.js")], overlay: 1 },
  "reader": { fns: [() => import("./tasbih-state.js")], overlay: 1 },
  "tasbih-modal": { fns: [() => import("./tasbih-modal.js"), () => import("./tasbih-state.js"), () => _loadLazy("worship-history")], overlay: 1 },
  "backup": { fns: [() => import("./backup.js"), () => import("./tasbih-state.js")], overlay: 1 },
  "adhan-audio": { fns: [() => import("./adhan-audio.js")] },
  "catalog-sync": { fns: [() => import("./catalog-sync.js"), () => _loadLazy("catalog-store")] },
  "provenance-popover": { fns: [() => import("./provenance-popover.js")] },
  "imsakiyah-modal": { fns: [() => import("./imsakiyah-modal.js"), () => import("./astro-engine.js"), () => _loadLazy("worship-history")], overlay: 1 },
  "alert-sync": { fns: [() => import("./alert-sync.js"), () => import("./worship-engine.js"), () => import("./astro-engine.js")] },
  "cross-tab-sync": { fns: [() => import("./cross-tab-sync.js"), () => import("./tasbih-state.js"), () => _loadLazy("worship-history")] },
  "notif-ui": { fns: [() => import("./notif-ui.js")], overlayIf: canExpandNotifPopover },
  "collections-prefs": { fns: [() => import("./collections-prefs.js")] },
  "catalog-store": { fns: [() => import("./catalog-store.js")] },
  "worship-history": { fns: [() => import("./worship-history.js")] }
};
function _loadLazy(key) {
  const cfg = LAZY_REGISTRY[key];
  if (cfg.overlayIf) {
    if (!_lazyCache[key]) _lazyCache[key] = Promise.resolve().then(cfg.fns[0]).catch(err => { delete _lazyCache[key]; throw err; });
    return cfg.overlayIf() ? Promise.all([_lazyCache[key], ensureOverlaysCss()]).then(([m]) => m) : _lazyCache[key];
  }
  if (!_lazyCache[key]) {
    const tasks = () => {
      const ps = cfg.fns.map(f => f());
      if (cfg.overlay) ps.push(ensureOverlaysCss());
      return ps.length === 1 ? ps[0] : Promise.all(ps).then(([m]) => m);
    };
    _lazyCache[key] = Promise.resolve().then(tasks).catch(err => { delete _lazyCache[key]; throw err; });
  }
  return _lazyCache[key];
}
const loadAlertSyncModule = () => _loadLazy("alert-sync");
const loadDeedModalModule = () => _loadLazy("provenance-popover");
const loadCollectionsPrefsModule = () => _loadLazy("collections-prefs");
const loadReaderModule = () => _loadLazy("reader").then(() => ({
  openItemReader: lazyHooks.openItemReader,
  renderReaderItemContent: lazyHooks.renderReaderItemContent
}));
const loadProvenancePopoverModule = () => { ensureDeedSharedCss(); return _loadLazy("provenance-popover"); };

function triggerBackgroundAlertSync({ now = new Date(), force = false, skipWebPush = false } = {}) {
  const sw = typeof navigator !== "undefined" && navigator.serviceWorker;
  if (!sw || getNotifPermission(force) !== "granted") return null;
  const ref = now instanceof Date ? now : new Date(now);
  const prefs = getEffectiveAlertPrefs();
  if (prefs.enabled === false) {
    const tz = getActiveTimeZone(), dayKey = TzDate.getCivilDateKey(ref, tz), schedule = buildSwAlertScheduleBase(prefs, { dayKey, timezone: tz, updatedAt: ref.getTime() }), post = r => { try { (r?.active || sw.controller)?.postMessage?.({ type: "SYNC_PRAYER_SCHEDULE", schedule }); } catch {} };
    try { (sw.ready?.then ? sw.ready : sw.getRegistration?.())?.then(post, () => {}) || post(null); } catch {}
    if (!skipWebPush && globalThis.window?.PushManager) _loadLazy("alert-sync").then(m => m.unsubscribeWebPush(), () => {});
    return schedule;
  }
  const cacheFresh = Boolean(coreHooks.isWorshipCacheValid?.(ref));
  let st = cacheFresh ? (state.stations || []) : [];
  if (!st.length && coreHooks.buildWorshipStations) st = coreHooks.buildWorshipStations(ref) || [];
  if (st.length && coreHooks.syncScheduleToServiceWorker) return coreHooks.syncScheduleToServiceWorker(ref, st, force, null, { skipWebPush });
  return _loadLazy("alert-sync").then(m => m.syncAlertScheduleFromState({ now: ref, force, skipWebPush })).catch(() => null);
}

const _lazyCall = (k, fn) => (...a) => _loadLazy(k).then(m => m[fn](...a));
const _bindLazy = (k, ks) => Object.fromEntries(ks.split(" ").map(fn => [fn, _lazyCall(k, fn)]));
const openHijriAdjustModal = _lazyCall("imsakiyah-modal", "openHijriAdjustModal");
const openMonthlyTimetableModal = _lazyCall("imsakiyah-modal", "openMonthlyTimetableModal");
const decodeBackupCode = _lazyCall("backup", "decodePortableBackupCode");
const _bumpAdhanGen = () => (lazyHooks._adhanGen = (lazyHooks._adhanGen || 0) + 1);
const _withAdhanGen = (fn, i) => (...a) => { const g = _bumpAdhanGen(), o = a[i]; a[i] = o && typeof o === "object" ? { ...o, generation: g } : { generation: g }; return _loadLazy("adhan-audio").then(m => m[fn](...a)); };
const playAdhanClip = _withAdhanGen("playAdhanClip", 1), handlePlayAdhanTrigger = _withAdhanGen("handlePlayAdhanTrigger", 2);
const { cacheAdhanClip, pruneUnusedAdhanCache } = _bindLazy("adhan-audio", "cacheAdhanClip pruneUnusedAdhanCache");
const { downloadOfflineLibraryPack, clearOfflineLibraryPack, fetchItemDetailFromNetwork, fetchItemDetail } = _bindLazy("catalog-sync", "downloadOfflineLibraryPack clearOfflineLibraryPack fetchItemDetailFromNetwork fetchItemDetail");
async function probeDetailCachePathnames() {
  if (typeof caches === "undefined" || !caches || typeof caches.open !== "function") return null;
  try {
    if (typeof caches.has === "function" && !(await caches.has(DETAIL_CACHE_NAME))) return null;
    const cache = await caches.open(DETAIL_CACHE_NAME);
    const reqs = cache && typeof cache.keys === "function" ? await cache.keys() : [];
    const out = new Set();
    const baseHref = typeof location !== "undefined" && location?.href ? location.href : "https://example.invalid/";
    for (let i = 0; i < reqs.length; i++) {
      const u = reqs[i]?.url;
      if (typeof u !== "string" || !u) continue;
      try { const p = new URL(u, baseHref).pathname; if (p) out.add(p); } catch { out.add(u.split("?")[0]); }
    }
    return out;
  } catch { return null; }
}
async function inspectCachedBuckets(buckets = getRequiredDetailBuckets()) {
  const cachedBuckets = new Set(), missingDetailBuckets = [];
  if (!Array.isArray(buckets) || !buckets.length) return { buckets: [], cachedBuckets, missingDetailBuckets, indexCached: false };
  const bucketItems = new Map();
  if (Array.isArray(state.data)) {
    for (const it of state.data) {
      if (!it || typeof it !== "object") continue;
      const id = Number(it.id);
      if (!Number.isFinite(id) || id < 0) continue;
      const b = Math.floor(id / DETAIL_CHUNK_STEP);
      (bucketItems.get(b) || bucketItems.set(b, []).get(b)).push(String(id));
    }
  }
  const probeIdbKeys = async () => {
    try {
      let keys = null;
      if (typeof coreHooks.readCachedDetailKeysFromIdb === "function") keys = await coreHooks.readCachedDetailKeysFromIdb();
      else if (safeGetStorageItem(MAFATIH_DETAIL_IDB_WARM_KEY) === "1") keys = await _loadLazy("catalog-sync").then(m => m.readCachedDetailKeysFromIdb());
      return Array.isArray(keys) && keys.length ? keys : null;
    } catch { return null; }
  };
  const [rawIdbKeys, cachedPathnames] = await Promise.all([probeIdbKeys(), probeDetailCachePathnames()]);
  let idbKeySet = null, idbBucketCounts = null;
  if (rawIdbKeys) {
    idbKeySet = new Set(rawIdbKeys.map(String));
    if (!bucketItems.size) {
      idbBucketCounts = new Map();
      for (const k of idbKeySet) {
        const n = Number(k);
        if (Number.isFinite(n) && n >= 0) { const b = Math.floor(n / DETAIL_CHUNK_STEP); idbBucketCounts.set(b, (idbBucketCounts.get(b) || 0) + 1); }
      }
    }
  }
  const hasPath = suffix => {
    if (!cachedPathnames || !cachedPathnames.size) return false;
    if (cachedPathnames.has(suffix)) return true;
    for (const p of cachedPathnames) if (p.endsWith(suffix)) return true;
    return false;
  };
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    const stale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(`details/chunk_${b}.json`);
    let ok = !stale && Boolean(lazyHooks.hasCachedDetailChunk?.(b));
    if (!stale && !ok && idbKeySet) {
      const ids = bucketItems.get(b);
      if ((ids && ids.length > 0 && ids.every(id => idbKeySet.has(id))) || (idbBucketCounts && (idbBucketCounts.get(b) || 0) > 0)) ok = true;
    }
    if (!stale && !ok) ok = hasPath(`/data/details/chunk_${b}.json`);
    if (ok) cachedBuckets.add(b);
    else missingDetailBuckets.push(b);
  }
  const indexStale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale("mafatih_index.json");
  return { buckets: Array.from(buckets), cachedBuckets, missingDetailBuckets, indexCached: !indexStale && hasPath("/data/mafatih_index.json") };
}
const { openCalcSettingsModal, ensureCitiesLoaded } = _bindLazy("location-hub", "openCalcSettingsModal ensureCitiesLoaded");
const { openTasbihModal, openTasbihInTracker } = _bindLazy("tasbih-modal", "openTasbihModal openTasbihInTracker");
function stopAdhanPlayback(opts = {}) {
  _bumpAdhanGen();
  if (typeof lazyHooks.stopAdhanPlayback === "function") return lazyHooks.stopAdhanPlayback(opts);
  if (opts?.broadcast !== false) { try { navigator.serviceWorker?.controller?.postMessage?.({ type: "STOP_ADHAN" }); } catch {} }
}
const { cancelPendingNominatimSearch, clearCalcSettingsDraft, stopQiblaCompass, refreshQiblaLocationUI, syncReaderSaveButton, syncReciteDockUI, acquireReaderWakeLock, releaseReaderWakeLock, pauseReaderAutoScroll, loadQadaLedger, renderTasbihUI, renderTrackerChecklist, renderTrackerTab } = _bindLh("cancelPendingNominatimSearch clearCalcSettingsDraft stopQiblaCompass refreshQiblaLocationUI syncReaderSaveButton syncReciteDockUI acquireReaderWakeLock releaseReaderWakeLock pauseReaderAutoScroll loadQadaLedger renderTasbihUI renderTrackerChecklist renderTrackerTab");
function _ensureGestureAudioContext() {
  try {
    const AudioCtx = (typeof window !== "undefined" && window.AudioContext) || (typeof globalThis !== "undefined" && globalThis.AudioContext);
    if (!AudioCtx) return null;
    let ctx = lazyHooks._sharedAudioCtx;
    if (!ctx || ctx.state === "closed" || !(ctx instanceof AudioCtx)) ctx = lazyHooks._sharedAudioCtx = new AudioCtx();
    if (ctx.state === "suspended" && typeof ctx.resume === "function") Promise.resolve(ctx.resume()).catch(() => {});
    return ctx;
  } catch { return null; }
}
const unlockAlertAudio = () => {
  if (typeof lazyHooks.unlockAlertAudio === "function") return lazyHooks.unlockAlertAudio();
  const ok = Boolean(_ensureGestureAudioContext());
  _loadLazy("adhan-audio").then(m => m.unlockAlertAudio()).catch(() => {});
  return ok;
};
const playAlertChime = (modeOverride, opts = {}) => {
  if (typeof lazyHooks.playAlertChime === "function") return lazyHooks.playAlertChime(modeOverride, opts);
  if ((modeOverride || getEffectiveAlertPrefs().soundMode) === "off") return false;
  if (opts && opts.fromUserGesture) _ensureGestureAudioContext();
  _loadLazy("adhan-audio").then(m => m.playAlertChime(modeOverride, opts)).catch(() => {});
  return true;
};
const handleAdhanBannerPlayClick = btn => typeof lazyHooks.handleAdhanBannerPlayClick === "function" ? lazyHooks.handleAdhanBannerPlayClick(btn) : void _loadLazy("adhan-audio").then(m => m.handleAdhanBannerPlayClick(btn)).catch(() => {});
const renderProvenanceHtml = (it, opts = {}) => lazyHooks.renderProvenanceHtml ? lazyHooks.renderProvenanceHtml(it, opts) : "";
const closeDlgSourcePopover = (r = false) => lazyHooks.closeDlgSourcePopover?.(r);
const toggleDlgSourcePopover = () => Promise.all([loadProvenancePopoverModule(), ensureOverlaysCss(), ensureDeedSharedCss()]).then(([m]) => m.toggleDlgSourcePopover());
const ensureCitationsLoaded = (opts = {}) => (opts?.cacheOnly === true ? _loadLazy("provenance-popover") : loadProvenancePopoverModule()).then(m => m.ensureCitationsLoaded(opts));
let _citiesPrefetch = null;
function prefetchCitiesJson() {
  const stale = Boolean(coreHooks.isManifestFileStale?.("cities.json"));
  if ((state.citiesLoaded && !stale) || state.citiesPromise || typeof fetch !== "function") return null;
  if (_citiesPrefetch) return _citiesPrefetch;
  return (_citiesPrefetch = (stale ? fetch("./data/cities.json", { cache: "reload" }) : fetch("./data/cities.json")).then(r => (r && r.ok ? r.json() : null)).catch(() => null));
}
const WARMUP_KEY_MAP = { notif: "notif-ui", location: "location-hub", calc: "location-hub", tasbih: "tasbih-modal", timetable: "imsakiyah-modal", qibla: "qibla", hijri: "imsakiyah-modal", guide: "provenance-popover" };
function bindModalWarmup(el, kind) {
  const boundKey = typeof kind === "function" ? "interactionsWarmupBound" : "warmupBound";
  if (!el || typeof el.addEventListener !== "function" || el.dataset?.[boundKey]) return;
  if (el.dataset) el.dataset[boundKey] = "1";
  let done = false;
  const run = () => {
    if (done || (typeof navigator !== "undefined" && navigator.connection?.saveData)) return;
    done = true;
    el.removeEventListener("pointerdown", run);
    el.removeEventListener("focusin", run);
    if (typeof kind === "function") {
      kind();
      return;
    }
    ensureOverlaysCss();
    if (kind === "location") prefetchCitiesJson();
    const key = WARMUP_KEY_MAP[kind];
    if (key) _loadLazy(key).catch(_noop);
  };
  el.addEventListener("pointerdown", run, { passive: true, once: true });
  el.addEventListener("focusin", run, { passive: true, once: true });
}
function openLocationModal(triggerEl, options = {}) {
  const prefetchedCitiesPromise = prefetchCitiesJson();
  return _loadLazy("location-hub").then(mod => {
    if (prefetchedCitiesPromise && _citiesPrefetch === prefetchedCitiesPromise) _citiesPrefetch = null;
    return mod.openLocationModal(triggerEl, prefetchedCitiesPromise ? { ...options, prefetchedCitiesPromise } : options);
  });
}
function autoDetectLocationByIpIfUnset(options = {}) {
  const unset = !hasResolvedLocation(state.location, state.coords);
  if (!unset && state.location?.source !== "ip") return Promise.resolve(null);
  return _loadLazy("location-ip").then(mod => mod.autoDetectLocationByIpIfUnset(options)).catch(() => {
    if (!hasResolvedLocation(state.location, state.coords)) { state.locationStatus = "failed"; syncLocationUI(); renderWorshipTimes(); }
    return null;
  });
}
function openQiblaDialog(opts = {}) {
  let perm = opts?.permissionPromise || null;
  if (!perm && isIosDevice() && typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
    try { perm = Promise.resolve(DeviceOrientationEvent.requestPermission()).then(result => ({ ok: true, result }), error => ({ ok: false, error })); }
    catch (error) { perm = Promise.resolve({ ok: false, error }); }
  }
  return _loadLazy("qibla").then(mod => mod.openQiblaDialog(perm ? { ...opts, permissionPromise: perm } : opts));
}
async function openItemReader(it, opts = {}) {
  const resolved = resolveCanonicalItem(it) || it;
  const deedId = resolved && typeof resolved === "object" ? resolved.id : it;
  if (getCurrentPageId() !== "aml") {
    if (deedId != null && typeof window !== "undefined" && window.location) {
      try { if (typeof sessionStorage !== "undefined") sessionStorage.setItem("mafatih_aml_from_app", "1"); } catch {}
      const fromSource = typeof opts?.from === "string" && opts.from.trim() ? opts.from.trim() : (getCurrentPageId() === "times" ? "times" : "");
      const url = `/aml?id=${encodeURIComponent(String(deedId))}${fromSource ? `&from=${encodeURIComponent(fromSource)}` : ""}`;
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
const openBackupModal = (t = null, o = {}) => Promise.all([_loadLazy("backup"), _loadLazy("collections-prefs"), _loadLazy("worship-history")]).then(([m]) => m.openBackupModal(t, o));
const scheduleLinkedBackupAutoSync = () => {
  if (lazyHooks.scheduleLinkedBackupAutoSync) return lazyHooks.scheduleLinkedBackupAutoSync();
  if (state.linkedBackupHandle || isLinkedBackupActiveCached()) _loadLazy("backup").then(m => m.scheduleLinkedBackupAutoSync?.()).catch(() => {});
};

Object.assign(coreHooks, {
  scheduleLinkedBackupAutoSync, decodeBackupCode,
  toast, loadHijriDate, applyHijriMonthsFromSchedule, getLocationPillText, getLocationSourceLabel,
  persistLocation, syncLocationUI, syncLocationTimezoneEffects, migrateLegacyLocationIfNeeded,
  showModal, resetSharedModalState, openConfirmModal,
  getHijriDateKey, gregorianKeyToHijriKey, resolveCanonicalItemId, getCurrentPageId,
  getActivePageConfig, ensureTabRendered, maybeOpenDeedFromUrl, scheduleIdleWork, schedulePostPaintIdleWork, markFirstPaintReady, fetchItemDetailFromNetwork,
  isAnyOverlayOpen, cancelModalRequest, fetchItemDetail,
  openLocationModal, addHijriDateKeyDays, parseHijriDateKey, isLegacyGregorianDateKey,
  isValidHijriDateKey, resolveHijriDate, resolveCivilHijriDate, getIslamicDayKey, getCivilWorshipDayKey,
  dayMatchCache, normalizeReaderAutoScrollSpeed, isWakeLockSupported,
  getEffectiveAlertPrefs, loadReaderModule, loadProvenancePopoverModule, loadCollectionsPrefsModule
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
  closeHeaderPopovers, syncNotifBtnVisibility, syncNotifBtn, handleNotifBtnClick, formatApproxCoords, syncAlertPrefsUI, monthLen,
  addHijriDays, addHijriDateKeyDays, formatHijriDateAr, hijriToGregorian, getHijriDateKey, normalizeHijriOffset,
  openHijriAdjustModal, setHijriOffset, computeAutoHijriDate, getIslamicDayContext, getIslamicDayKey, resolveCivilHijriDate, getCivilWorshipDayKey,
  getActiveTimeZone, syncHijriRollover, getItemProgress, toggleItemCompleteAll, renderProgressBadgeHtml,
  buildAccessibleButtonLabel, fmtTime, fmtCountdown, normAr, normArSearch,
  getItemTemporalLabel, getItemSearchFields, scheduleIdleWork, scheduleAfterFrameIdleWork, schedulePostPaintIdleWork, markFirstPaintReady, getNotifPermission, setNotifPermissionCache,
  precomputeSearchFields, debounce, escapeHtml,
  isPublishablePractice, isReferenceNote, resolveCanonicalItem,
  setStepChecked, hasArabicText,
  getCanonicalShelf, shouldIncludeWuduForStation, getAccordionItems,
  getItemAccordionCount, syncProgressViews, fmtTimeWithSeconds, showModal,
  closeModal, resetSharedModalState, openItemReader, getRequestedDeedIdFromUrl,
  resolveDeedByIdForUrl, openLocationModal, openCalcSettingsModal, openQiblaDialog, openBackupModal,
  showPrayerNotification, isWorshipDayExcused, setWorshipDayExcused, setExcusedPauseActive,
  autoDetectLocationByIpIfUnset, syncLocationUI, syncSettingsCalcSummary, getCalcMethodMeta, applyCalcSettingsUpdate,
  getEffectiveAlertPrefs, triggerBackgroundAlertSync, openMonthlyTimetableModal, loadAlertSyncModule,
  loadDeedModalModule, toggleHeaderPopover, unlockAlertAudio, isAdhanClipCached, cacheAdhanClip,
  pruneUnusedAdhanCache, clampReaderFontSize, computeUiFontScale, normalizeReaderLineHeight,
  saveReaderPrefsToStorage, loadReaderPrefs, isStructuralNote,
  openTasbihModal, openTasbihInTracker, ensureCitationsLoaded, SYNCED_STORAGE_KEY_DOMAINS,
  SYNCED_STORAGE_KEYS, ALL_SYNC_DOMAINS, observedStorageRaw, safeGetStorageItem, rehydrateReaderPrefsFromStorage,
  hasActivePageConfig, rehydrateWorshipHistoryInPlace, rehydrateManifestHashesFromStorage, invalidateWorshipCache,
  readCalcSettings, readHijriOffset, renderWorshipTimes, refreshWorshipProgressUI, syncHijriDisplay,
  syncReaderSaveButton, refreshQiblaLocationUI, SETTINGS_RETURN_STORAGE_KEY, renderTrackerTab, renderTasbihUI,
  loadQadaLedger, scheduleNextSunsetRollover, isIosSafariBrowser, playAlertChime, playAdhanClip, stopAdhanPlayback,
  handleAdhanBannerPlayClick, inspectCachedBuckets, downloadOfflineLibraryPack,
  clearOfflineLibraryPack, loadCatalogInBackground, loadCatalogManifest, syncDlgSourceButton, closeDlgSourcePopover,
  toggleDlgSourcePopover, renderProvenanceHtml, applyReaderPrefs, normalizeCalcSettings, getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS, CALC_METHODS, renderTrackerChecklist, recordWorshipDhikr, flushWorshipHistorySave,
  flushPendingTasbihPersistence, saveWorshipHistory, loadWorshipHistory, computeWorshipStreaks,
  resetWorshipHistory, syncStationToWorshipHistory, captureObservedStorageSnapshot, handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible, ensureOverlaysCss,
  ensureDeedSharedCss, bindModalWarmup
};
