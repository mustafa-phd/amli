// Lazy ES module: notif-ui
import { ALERT_PREFS_DEFAULTS_VERSION, LOCKED_OBLIGATORY_ALERT_KEYS, AUTO_SYNC_ALERT_KEYS, normalizeAlertPrefs, ADHAN_CLIPS, resolveAdhanClipUrl, getStoredWebPushState } from "./alert-prefs.js";
import { ensureNotifPopover, syncDisclosureTrigger } from "./shell-dom.js";
import { $, el, coreHooks, lazyHooks, ALERT_PREFS_KEY, isPlainRecord, writeLocalStorageJson, notifyBackupDataChanged, state, setSvgIcon, announceStatus } from "./state.js";
import { isAdhanClipMode, resolveStationSoundMode, getReferencedAdhanClipIds, PUSH_SYNC_SIG_PREFIX } from "./alert-rules.js";
import { bindHooks, getFreshCoreStations } from "./ui-helpers.js";
import {
  toast,
  closeHeaderPopovers,
  syncNotifBtnVisibility,
  toggleHeaderPopover,
  showPrayerNotification,
  triggerBackgroundAlertSync,
  isIosSafariBrowser,
  unlockAlertAudio,
  playAlertChime,
  playAdhanClip,
  isAdhanClipCached,
  cacheAdhanClip,
  pruneUnusedAdhanCache,
  stopAdhanPlayback,
  getNotifPermission,
  setNotifPermissionCache,
  loadAlertSyncModule,
  armGestureAudioUnlock,
  scheduleDeferredAlertPrefSync,
  cancelDeferredAlertPrefSync
} from "./core-app.js";

const BLOCKED_NOTIF_MSG = "الإشعارات محظورة من إعدادات المتصفح. اتبع خطوات إعادة التفعيل أدناه.";
const LOCKED_OBLIGATORY_ALERT_SET = new Set(LOCKED_OBLIGATORY_ALERT_KEYS);
const AUTO_SYNC_ALERT_SET = new Set(AUTO_SYNC_ALERT_KEYS);
function saveAlertPrefs(prefs) {
  const normalized = normalizeAlertPrefs({
    ...(isPlainRecord(prefs) ? prefs : {}),
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION
  });
  writeLocalStorageJson(ALERT_PREFS_KEY, normalized);
  notifyBackupDataChanged();
  return normalized;
}
const hasNotificationApi = () => typeof window !== "undefined" && ("Notification" in window);
const hasPushManager = () => typeof window !== "undefined" && ("PushManager" in window);
const buildStepListHtml = items => items.map(s => `<li>${s}</li>`).join("");
const bindClick = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
const { scheduleNextStationAlert, checkStationNotifications } = bindHooks([], ["scheduleNextStationAlert", "checkStationNotifications"]);

const PUSH_ERROR_REASONS = new Set([
  "subscribe-failed",
  "no-subscription",
  "api-error",
  "network-error",
  "token-invalid",
  "invalid-response"
]);
let settingsPushAutoSynced = false;
let lastPushSyncReason = "";
let pushSyncUiSeq = 0;

function resetSettingsPushAutoSync() {
  settingsPushAutoSynced = false;
  lastPushSyncReason = "";
}

function hasCurrentStoredWebPush(stored = getStoredWebPushState()) {
  return Boolean(
    stored?.fcmToken &&
    typeof stored.sig === "string" &&
    stored.sig.startsWith(PUSH_SYNC_SIG_PREFIX)
  );
}

function updatePushStatusUI(status) {
  const statusEl = $("#settingsPushStatus");
  if (!statusEl) return;
  let msg = "";
  if (status === "syncing" || status?.syncing === true) {
    msg = "جارٍ تفعيل إشعارات الخلفية السحابية...";
  } else {
    const reason = typeof status === "string"
      ? status
      : (typeof status?.reason === "string" ? status.reason : "");
    const isActive = status === true || status === "active" || status?.active === true;
    if (reason === "no-coords") {
      msg = "حدد موقعك الجغرافي لتفعيل إشعارات الخلفية السحابية.";
    } else if (reason === "offline") {
      msg = isActive
        ? "إشعارات الخلفية السحابية مفعّلة (تعمل حتى عند إغلاق التطبيق)."
        : "لا يوجد اتصال بالإنترنت — ستتم مزامنة إشعارات الخلفية تلقائياً عند عودة الاتصال.";
    } else if (PUSH_ERROR_REASONS.has(reason)) {
      msg = "تعذر تفعيل إشعارات الخلفية السحابية حالياً — اضغط «تفعيل الإشعارات» لإعادة المحاولة.";
    } else if (isActive) {
      msg = "إشعارات الخلفية السحابية مفعّلة (تعمل حتى عند إغلاق التطبيق).";
    }
  }
  statusEl.textContent = msg;
  statusEl.hidden = !msg;
}

function triggerWebPushSync({ force = false } = {}) {
  if (!hasPushManager()) return Promise.resolve(null);
  const reqSeq = ++pushSyncUiSeq;
  if ($("#settingsPushStatus") && (force || !hasCurrentStoredWebPush())) {
    updatePushStatusUI("syncing");
  }
  return loadAlertSyncModule()
    .then(m => m.syncWebPushSubscription({ force }))
    .then(res => {
      if (reqSeq !== pushSyncUiSeq) return res;
      lastPushSyncReason = res?.active ? "" : (typeof res?.reason === "string" ? res.reason : "");
      updatePushStatusUI(res);
      return res;
    })
    .catch(() => {
      if (reqSeq !== pushSyncUiSeq) return null;
      lastPushSyncReason = "network-error";
      updatePushStatusUI("network-error");
      return null;
    });
}

function retryWebPushSyncOnOnline() {
  if (!hasPushManager()) return null;
  const alertsEnabled = normalizeAlertPrefs(state.alertPrefs).enabled !== false;
  const isEnabledActive = alertsEnabled && hasNotificationApi() && getNotifPermission(true) === "granted";
  if (!isEnabledActive || hasCurrentStoredWebPush()) return null;
  settingsPushAutoSynced = true;
  return triggerWebPushSync({ force: false });
}

function triggerWebPushUnsubscribe() {
  pushSyncUiSeq++;
  resetSettingsPushAutoSync();
  updatePushStatusUI(false);
  if (!hasPushManager()) return;
  loadAlertSyncModule()
    .then(m => m.unsubscribeWebPush())
    .catch(() => {});
}

function updateAlertCacheStatusUI(text, visible = true) {
  const el = $("#alertCacheStatus");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !visible || !text;
}

function ensureAdhanOptgroup(selectEl) {
  if (!selectEl || typeof document === "undefined") return;
  if (selectEl.querySelector?.('optgroup[data-adhan-group="1"]')) return;
  const grp = el(
    "optgroup",
    { label: "مقاطع الأذان (محفوظة دون إنترنت)", "data-adhan-group": "1" },
    Object.values(ADHAN_CLIPS).map(clip => el("option", { value: clip.id }, clip.label))
  );
  selectEl.appendChild(grp);
}

function syncAlertPrefsUI() {
  const prefs = normalizeAlertPrefs(state.alertPrefs);
  const container = $("#settingsAlertsCard");
  if (container && typeof container.querySelectorAll === "function") {
    container.querySelectorAll("input[data-alert-key]").forEach(input => {
      const key = input.getAttribute("data-alert-key");
      if (!key) return;
      if (LOCKED_OBLIGATORY_ALERT_SET.has(key)) {
        input.checked = true;
        input.disabled = true;
      } else if (key in prefs) {
        input.checked = Boolean(prefs[key]);
        input.disabled = false;
      }
    });
  }
  const offsetSelect = typeof document !== "undefined" ? $("#alertPreOffsetSelect") : null;
  if (offsetSelect) offsetSelect.value = String(prefs.preAlertMinutes);
  const soundSelect = $("#alertSoundSelect");
  if (soundSelect) {
    ensureAdhanOptgroup(soundSelect);
    soundSelect.value = prefs.soundMode;
  }
  const activeClips = Array.from(getReferencedAdhanClipIds(prefs));
  if (activeClips.length) {
    Promise.all(activeClips.map(isAdhanClipCached)).then(results => {
      updateAlertCacheStatusUI(
        results.every(Boolean)
          ? "مقاطع الأذان المختارة محفوظة للتشغيل دون إنترنت."
          : "سيُحفظ مقطع الأذان عند المعاينة أو الاختيار.",
        true
      );
    }).catch(() => {});
  } else {
    updateAlertCacheStatusUI("", false);
  }
}

function applyNotifStatusToTarget(target, info) {
  if (target.badge) {
    target.badge.textContent = info.badgeText;
    target.badge.className = info.badgeClass;
  }
  if (target.status) {
    target.status.textContent = "";
    target.status.hidden = true;
  }
  if (target.enableBtn) {
    target.enableBtn.hidden = false;
    target.enableBtn.setAttribute("aria-pressed", String(Boolean(info.isEnabledActive)));
  }
  if (target.disableBtn) {
    if ("hideDisableBtn" in info) target.disableBtn.hidden = Boolean(info.hideDisableBtn);
    target.disableBtn.setAttribute("aria-pressed", String(Boolean(info.isDisabled)));
    target.disableBtn.title = info.isDisabled ? "الإشعارات معطّلة" : "تعطيل الإشعارات";
    target.disableBtn.removeAttribute("aria-label");
  }
  if (target.steps) {
    target.steps.innerHTML = info.stepsHtml;
    target.steps.hidden = !info.stepsVisible;
  }
}

function syncNotifBtn({ skipAutoPushSync = false } = {}) {
  const btn = $("#notifBtn");
  const icon = $("#notifIcon");
  const popoverTarget = {
    badge: $("#notifStateBadge"),
    status: $("#notifStatusText"),
    steps: $("#notifRecoverySteps"),
    disableBtn: $("#notifDisableBtn")
  };
  const settingsTarget = {
    badge: $("#settingsNotifStateBadge"),
    steps: $("#settingsNotifRecoverySteps"),
    enableBtn: $("#settingsNotifEnableBtn"),
    disableBtn: $("#settingsNotifDisableBtn")
  };
  const hasPopoverTarget = Boolean(popoverTarget.badge || popoverTarget.status || popoverTarget.steps || popoverTarget.disableBtn);
  const hasSettingsTarget = Boolean(settingsTarget.badge || settingsTarget.steps || settingsTarget.disableBtn);
  if (!btn && !hasPopoverTarget && !hasSettingsTarget) return;
  syncAlertPrefsUI();

  const alertsEnabled = normalizeAlertPrefs(state.alertPrefs).enabled !== false;
  const notifApiAvailable = hasNotificationApi();
  const notifPerm = notifApiAvailable ? getNotifPermission(true) : "";
  const isPermissionDenied = notifApiAvailable && notifPerm === "denied";
  let iconName = "notifications";
  let btnAriaLabel = "تفعيل الإشعارات";
  let btnTitle = "تفعيل الإشعارات";
  let badgeText = "غير مفعّلة";
  let badgeClass = "pop-badge";
  let stepsHtml = "";
  let stepsVisible = false;

  if (isPermissionDenied) {
    btnAriaLabel = "الإشعارات محظورة — عرض خطوات التفعيل";
    btnTitle = "الإشعارات محظورة";
    badgeText = "محظورة";
    badgeClass = "pop-badge warn";
    stepsHtml = buildStepListHtml([
      "اضغط على أيقونة القفل أو إعدادات الموقع بجانب عنوان الصفحة في شريط المتصفح.",
      "افتح قسم «الأذونات» أو «إعدادات الموقع» ثم غيّر خيار «الإشعارات» إلى «سماح».",
      "أعد تحميل الصفحة لتبدأ إشعارات النظام بالعمل تلقائياً."
    ]);
    stepsVisible = true;
  } else if (!alertsEnabled) {
    badgeText = "معطّلة";
    badgeClass = "pop-badge warn";
  } else if (!notifApiAvailable) {
    const iosSafari = isIosSafariBrowser();
    btnAriaLabel = iosSafari ? "أضف التطبيق للشاشة الرئيسية لإشعارات iOS" : "إشعارات النظام غير مدعومة";
    btnTitle = iosSafari ? "أضف للشاشة الرئيسية لإشعارات iOS" : "إشعارات النظام غير مدعومة";
    badgeText = iosSafari ? "أضف للشاشة" : "غير مدعومة";
    badgeClass = "pop-badge warn";
    if (iosSafari) {
      stepsHtml = buildStepListHtml([
        "اضغط على زر «مشاركة» (Share) في شريط متصفح سفاري.",
        "اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen) ثم اضغط «إضافة».",
        "افتح التطبيق من أيقونته على الشاشة الرئيسية لتفعيل إشعارات الويب."
      ]);
      stepsVisible = true;
    }
  } else if (notifPerm === "granted") {
    iconName = "notifications_active";
    btnAriaLabel = "الإشعارات مفعّلة";
    btnTitle = "الإشعارات مفعّلة";
    badgeText = "مفعّلة";
    badgeClass = "pop-badge ok";
  }

  const isEnabledActive = alertsEnabled && notifApiAvailable && notifPerm === "granted";
  if (btn) {
    syncNotifBtnVisibility(btn, isEnabledActive);
    setSvgIcon(icon, iconName);
    btn.setAttribute("aria-label", btnAriaLabel);
    btn.title = btnTitle;
    btn.classList?.toggle("is-active", isEnabledActive);
    const canExpand = isPermissionDenied;
    const popover = $("#notifPopover");
    syncDisclosureTrigger(btn, {
      targetId: "notifPopover",
      canExpand,
      expanded: Boolean(canExpand && popover && !popover.hidden)
    });
  }
  const baseInfo = {
    badgeText,
    badgeClass,
    isEnabledActive,
    isDisabled: !alertsEnabled,
    stepsHtml,
    stepsVisible
  };
  applyNotifStatusToTarget(popoverTarget, { ...baseInfo, hideDisableBtn: isPermissionDenied });
  applyNotifStatusToTarget(settingsTarget, baseInfo);
  if (!isEnabledActive) {
    resetSettingsPushAutoSync();
    updatePushStatusUI(false);
  } else if ($("#settingsPushStatus") && hasPushManager()) {
    const hasCurrentPush = hasCurrentStoredWebPush();
    if (hasCurrentPush) {
      updatePushStatusUI("active");
    }
    const hasCoordsNow = Boolean(
      state.coords &&
      Number.isFinite(Number(state.coords.lat)) &&
      Number.isFinite(Number(state.coords.lng))
    );
    const shouldRetryNoCoords = lastPushSyncReason === "no-coords" && hasCoordsNow;
    if (!skipAutoPushSync && (!settingsPushAutoSynced || shouldRetryNoCoords)) {
      settingsPushAutoSynced = true;
      triggerWebPushSync({ force: false });
    }
  }
}
if (typeof document !== "undefined") syncNotifBtn({ skipAutoPushSync: true });
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", retryWebPushSyncOnOnline);
}

function bindNotifPopoverControls() {
  const manageLink = $("#notifManageSettingsLink");
  if (manageLink && !manageLink.onclick) {
    manageLink.onclick = e => {
      closeHeaderPopovers();
      if (typeof document !== "undefined" && document.body?.dataset?.page === "settings" && $("#settingsAlertsCard")) {
        e.preventDefault();
        coreHooks.focusSettingsAlertsCard?.({ updateHash: true });
      }
    };
  }
  const disableBtn = $("#notifDisableBtn");
  if (disableBtn && !disableBtn.onclick) {
    disableBtn.onclick = handleNotifDisableClick;
  }
}

function syncStationAlertsNow({ checkNow = false, forceWebPush = false } = {}) {
  const now = new Date();
  const coreStations = getFreshCoreStations(now);
  if (coreStations.length) {
    if (checkNow) checkStationNotifications(now, coreStations);
    scheduleNextStationAlert(now, coreStations);
  } else {
    coreHooks.runForegroundAlertCycleFromState?.({ now, syncSw: false });
  }
  triggerBackgroundAlertSync({ now, force: true, skipWebPush: true });
  triggerWebPushSync({ force: forceWebPush });
}

function activateGrantedNotifications({ announce = false } = {}) {
  cancelDeferredAlertPrefSync();
  syncNotifBtn({ skipAutoPushSync: true });
  syncStationAlertsNow({ checkNow: true, forceWebPush: true });
  syncAdhanCacheForSelectedMode(normalizeAlertPrefs(state.alertPrefs).soundMode);
  toast("تم تفعيل الإشعارات.", "success");
  if (announce) announceStatus("تم تفعيل الإشعارات");
}

function handleNotifDisableClick(e) {
  e?.stopPropagation?.();
  cancelDeferredAlertPrefSync();
  const prev = normalizeAlertPrefs(state.alertPrefs);
  if (prev.enabled === false) {
    closeHeaderPopovers();
    syncNotifBtn();
    toast("الإشعارات معطّلة بالفعل.", "info");
    return;
  }
  state.alertPrefs = saveAlertPrefs({ ...prev, enabled: false });
  stopAdhanPlayback();
  const now = new Date();
  scheduleNextStationAlert(now, []);
  triggerBackgroundAlertSync({ now, force: true, skipWebPush: true });
  triggerWebPushUnsubscribe();
  closeHeaderPopovers();
  syncNotifBtn();
  toast("تم تعطيل الإشعارات.", "info");
  announceStatus("تم تعطيل الإشعارات");
}

async function handleNotifEnableClick(e) {
  e?.stopPropagation?.();
  unlockAlertAudio();
  const prevPrefs = normalizeAlertPrefs(state.alertPrefs);
  const wasDisabled = prevPrefs.enabled === false;
  if (wasDisabled) {
    state.alertPrefs = saveAlertPrefs({ ...prevPrefs, enabled: true });
    armGestureAudioUnlock();
  }
  if (!hasNotificationApi()) {
    if (wasDisabled) {
      const now = new Date();
      const coreStations = getFreshCoreStations(now);
      if (coreStations.length) scheduleNextStationAlert(now, coreStations);
      else coreHooks.runForegroundAlertCycleFromState?.({ now, syncSw: false });
      syncAdhanCacheForSelectedMode(normalizeAlertPrefs(state.alertPrefs).soundMode);
      toast("تم تفعيل الإشعارات.", "success");
    } else {
      toast("هذا المتصفح لا يدعم إشعارات الويب.", "error");
    }
    syncNotifBtn();
    return;
  }
  const curPerm = getNotifPermission(true);
  if (curPerm === "granted") {
    activateGrantedNotifications({ announce: true });
    return;
  }
  if (curPerm === "denied") {
    syncNotifBtn();
    toast(BLOCKED_NOTIF_MSG, "warn");
    const stepsEl = $("#settingsNotifRecoverySteps") || $("#notifRecoverySteps");
    if (stepsEl && !stepsEl.hidden) {
      if (typeof stepsEl.setAttribute === "function" && !stepsEl.hasAttribute?.("tabindex")) {
        stepsEl.setAttribute("tabindex", "-1");
      }
      try { stepsEl.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); } catch {}
      try { stepsEl.focus?.({ preventScroll: true }); } catch {}
    }
    return;
  }
  const p = await Notification.requestPermission();
  setNotifPermissionCache(p);
  if (p === "granted") {
    activateGrantedNotifications();
  } else {
    syncNotifBtn();
    if (p === "denied") {
      toast("تم حظر الإشعارات. يمكنك إعادة تفعيلها من إعدادات الموقع في المتصفح.", "error");
    } else {
      toast("لم يتم تفعيل الإشعارات. يمكنك تفعيلها لاحقاً من زر الجرس.", "warn");
    }
  }
}

bindClick("#settingsNotifEnableBtn", handleNotifEnableClick);
bindNotifPopoverControls();
bindClick("#settingsNotifDisableBtn", handleNotifDisableClick);

function syncAdhanCacheForSelectedMode(mode) {
  if (isAdhanClipMode(mode)) {
    updateAlertCacheStatusUI("جارٍ حفظ مقطع الأذان للتشغيل دون إنترنت...", true);
    cacheAdhanClip(mode).then(ok => {
      if (normalizeAlertPrefs(state.alertPrefs).soundMode !== mode) return;
      updateAlertCacheStatusUI(
        ok ? "تم حفظ مقطع الأذان للتشغيل دون إنترنت." : "تعذر حفظ المقطع حالياً (تحقق من الاتصال).",
        true
      );
    }).catch(() => {
      updateAlertCacheStatusUI("تعذر حفظ المقطع حالياً.", true);
    });
  } else {
    updateAlertCacheStatusUI("", false);
    pruneUnusedAdhanCache(getReferencedAdhanClipIds(state.alertPrefs)).catch(() => {});
  }
}

function bindAlertToggleContainer(container) {
  if (!container || typeof container.querySelectorAll !== "function") return;
  container.querySelectorAll("input[data-alert-key]").forEach(input => {
    input.onchange = () => {
      const key = input.getAttribute("data-alert-key");
      if (!key) return;
      if (LOCKED_OBLIGATORY_ALERT_SET.has(key)) {
        input.checked = true;
        input.disabled = true;
        return;
      }
      const prev = normalizeAlertPrefs(state.alertPrefs);
      const nextMuted = { ...(prev.userMutedAlerts || {}) };
      if (AUTO_SYNC_ALERT_SET.has(key)) {
        if (input.checked) delete nextMuted[key];
        else nextMuted[key] = true;
      }
      state.alertPrefs = saveAlertPrefs({ ...prev, [key]: input.checked, userMutedAlerts: nextMuted });
      armGestureAudioUnlock();
      const labelText = (input.closest?.("label") || input.parentElement)?.textContent?.trim() || "";
      if (labelText) {
        announceStatus(input.checked ? `تم تفعيل تنبيه ${labelText}` : `تم إيقاف تنبيه ${labelText}`);
      }
      scheduleDeferredAlertPrefSync();
    };
  });
}
bindAlertToggleContainer($("#settingsAlertsCard"));

const alertPreOffsetSelectEl = $("#alertPreOffsetSelect");
if (alertPreOffsetSelectEl) {
  alertPreOffsetSelectEl.onchange = () => {
    const mins = Number(alertPreOffsetSelectEl.value);
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), preAlertMinutes: mins });
    armGestureAudioUnlock();
    const optLabel = alertPreOffsetSelectEl.selectedOptions?.[0]?.textContent?.trim() || "";
    if (optLabel) announceStatus(`تم ضبط التذكير المسبق: ${optLabel}`);
    scheduleDeferredAlertPrefSync();
  };
}

const alertSoundSelectEl = $("#alertSoundSelect");
if (alertSoundSelectEl) {
  alertSoundSelectEl.onchange = () => {
    unlockAlertAudio();
    stopAdhanPlayback();
    const nextMode = alertSoundSelectEl.value;
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), soundMode: nextMode });
    armGestureAudioUnlock();
    syncAdhanCacheForSelectedMode(nextMode);
  };
}

bindClick("#alertTestNotifBtn", async e => {
  e?.stopPropagation?.();
  if (!hasNotificationApi()) {
    toast("هذا المتصفح لا يدعم إشعارات النظام.", "info");
    announceStatus("هذا المتصفح لا يدعم إشعارات النظام");
    return;
  }
  let perm = getNotifPermission(true);
  if (perm === "default" && typeof Notification.requestPermission === "function") {
    try { perm = await Notification.requestPermission(); } catch { perm = getNotifPermission(true); }
    setNotifPermissionCache(perm);
    syncNotifBtn();
  }
  if (perm === "denied") {
    toast("الإشعارات محظورة في المتصفح. راجع خطوات التفعيل أدناه.", "error");
    announceStatus("الإشعارات محظورة في المتصفح");
    const steps = $("#settingsNotifRecoverySteps");
    if (steps && !steps.hidden) steps.focus?.();
    return;
  }
  if (perm !== "granted") {
    toast("يرجى السماح بالإشعارات لتجربة إشعار النظام.", "info");
    return;
  }
  const mode = resolveStationSoundMode("fajr", normalizeAlertPrefs(state.alertPrefs));
  showPrayerNotification("إشعار تجريبي — إعمالي", {
    body: "تعمل تنبيهات أوقات الصلاة بنجاح على هذا الجهاز.",
    icon: "./assets/icons/icon-192.png",
    tag: "amli-test-notif",
    dir: "rtl",
    lang: "ar",
    data: { url: "/settings#settingsAlertsCard", isPreAlert: true }
  });
  if (mode !== "off") {
    if (isAdhanClipMode(mode)) {
      playAdhanClip(mode, { fromUserGesture: true, stationName: "إشعار تجريبي" }).catch(() => {});
    } else {
      unlockAlertAudio();
      playAlertChime(mode, { fromUserGesture: true });
    }
  }
  toast("تم إرسال إشعار تجريبي بنجاح", "check_circle");
});

function requireActiveSoundMode() {
  const { soundMode } = normalizeAlertPrefs(state.alertPrefs);
  if (soundMode === "off") {
    toast("صوت التنبيه مضبوط على «صامت». اختر نغمة أو مقطع أذان لمعاينته.", "info");
    return null;
  }
  return soundMode;
}

function playPreviewChime(mode, chimeOpts = {}) {
  unlockAlertAudio();
  if (!playAlertChime(mode, { fromUserGesture: true, ...chimeOpts })) {
    toast("تعذر تشغيل معاينة الصوت في هذا المتصفح.", "error");
    return false;
  }
  return true;
}

let pendingPreviewCacheUrl = "";
const recentSwAdhanCacheResults = new Map();

function applyAdhanCacheSettledUI(ok) {
  updateAlertCacheStatusUI(
    ok ? "تم حفظ مقطع الأذان للتشغيل دون إنترنت." : "تعذر حفظ المقطع حالياً (تحقق من الاتصال).",
    true
  );
}

function handleAdhanAudioCached(msg) {
  if (!msg || typeof msg.url !== "string" || !msg.url) return false;
  const ok = Boolean(msg.ok);
  recentSwAdhanCacheResults.set(msg.url, ok);
  const soundMode = normalizeAlertPrefs(state.alertPrefs).soundMode;
  if (!isAdhanClipMode(soundMode)) return false;
  const expectedUrl = resolveAdhanClipUrl(soundMode);
  const matchesPending = Boolean(pendingPreviewCacheUrl && msg.url === pendingPreviewCacheUrl);
  const matchesSelected = Boolean(expectedUrl && msg.url === expectedUrl);
  if (!matchesPending && !matchesSelected) return false;
  pendingPreviewCacheUrl = "";
  applyAdhanCacheSettledUI(ok);
  return true;
}

bindClick("#alertSoundPreviewBtn", async e => {
  e.stopPropagation();
  const soundMode = requireActiveSoundMode();
  if (!soundMode) return;
  if (isAdhanClipMode(soundMode)) {
    const clipUrl = resolveAdhanClipUrl(soundMode) || "";
    if (clipUrl) recentSwAdhanCacheResults.delete(clipUrl);
    pendingPreviewCacheUrl = clipUrl;
    updateAlertCacheStatusUI("جارٍ تجهيز مقطع الأذان...", true);
    const res = await playAdhanClip(soundMode, { fromUserGesture: true });
    if (normalizeAlertPrefs(state.alertPrefs).soundMode !== soundMode) {
      pendingPreviewCacheUrl = "";
      return;
    }
    const targetUrl = (typeof res?.clipUrl === "string" && res.clipUrl) || clipUrl;
    if (res?.cached) {
      pendingPreviewCacheUrl = "";
      applyAdhanCacheSettledUI(true);
    } else if (res?.played && res?.cachingPending) {
      if (targetUrl && recentSwAdhanCacheResults.has(targetUrl)) {
        pendingPreviewCacheUrl = "";
        applyAdhanCacheSettledUI(recentSwAdhanCacheResults.get(targetUrl));
      } else {
        pendingPreviewCacheUrl = targetUrl;
      }
    } else if (res?.played) {
      pendingPreviewCacheUrl = "";
      applyAdhanCacheSettledUI(false);
    } else if (res?.reason === "unavailable") {
      pendingPreviewCacheUrl = "";
      updateAlertCacheStatusUI("المقطع غير محفوظ حالياً دون إنترنت.", true);
      toast("تعذر تحميل مقطع الأذان. تأكد من الاتصال لحفظه أولاً.", "error");
    } else if (res?.reason === "autoplay-blocked") {
      pendingPreviewCacheUrl = "";
      updateAlertCacheStatusUI("اضغط على زر التشغيل في شريط الأذان لتشغيل المقطع.", true);
    } else if (res?.reason === "cancelled") {
      pendingPreviewCacheUrl = "";
      const stillCached = await isAdhanClipCached(soundMode).catch(() => false);
      if (normalizeAlertPrefs(state.alertPrefs).soundMode === soundMode) {
        updateAlertCacheStatusUI(
          stillCached ? "تم حفظ مقطع الأذان للتشغيل دون إنترنت." : "سيُحفظ مقطع الأذان عند المعاينة أو الاختيار.",
          true
        );
      }
    } else {
      pendingPreviewCacheUrl = "";
      updateAlertCacheStatusUI("تعذر تشغيل مقطع الأذان حالياً.", true);
    }
    return;
  }
  if (playPreviewChime(soundMode)) {
    announceStatus("تم تشغيل معاينة صوت التنبيه");
  }
});

function previewDistinctAlertTone(toneMode, label) {
  if (!requireActiveSoundMode()) return;
  stopAdhanPlayback({ silent: true });
  if (playPreviewChime(toneMode, { stationName: label, alertKind: toneMode })) {
    announceStatus(`تم تشغيل معاينة ${label}`);
  }
}

bindClick("#alertPrayerTonePreviewBtn", e => {
  e?.stopPropagation?.();
  previewDistinctAlertTone("prayer", "تنبيه الصلاة");
});

bindClick("#alertDuaTonePreviewBtn", e => {
  e?.stopPropagation?.();
  previewDistinctAlertTone("dua", "تنبيه الدعاء");
});

async function handleNotifBtnClick(e) {
  e?.stopPropagation?.();
  if (hasNotificationApi() && getNotifPermission(true) === "denied") {
    const curPage = (typeof document !== "undefined" && document.body?.dataset?.page) || "times";
    if (curPage === "settings" && $("#settingsAlertsCard")) {
      syncNotifBtn();
      closeHeaderPopovers();
      coreHooks.focusSettingsAlertsCard?.({ updateHash: true });
      await handleNotifEnableClick(e);
      return;
    }
    ensureNotifPopover();
    bindNotifPopoverControls();
    syncNotifBtn();
    $("#notifManageSettingsLink")?.setAttribute?.("href", `/settings?from=${encodeURIComponent(curPage)}#settingsAlertsCard`);
    const popover = $("#notifPopover");
    const wasOpen = Boolean(popover && !popover.hidden);
    toggleHeaderPopover("notifPopover", "notifBtn");
    if (!wasOpen) {
      toast(BLOCKED_NOTIF_MSG, "warn");
    }
    return;
  }
  closeHeaderPopovers();
  await handleNotifEnableClick(e);
}

Object.assign(lazyHooks, {
  syncNotifBtnFull: syncNotifBtn,
  syncAlertPrefsUI,
  handleAdhanAudioCached
});

export {
  saveAlertPrefs,
  syncAlertPrefsUI,
  handleAdhanAudioCached,
  syncNotifBtn,
  updatePushStatusUI,
  retryWebPushSyncOnOnline,
  resetSettingsPushAutoSync,
  handleNotifDisableClick,
  handleNotifEnableClick,
  bindAlertToggleContainer,
  handleNotifBtnClick
};
