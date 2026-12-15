// Lazy ES module: notif-ui
import {
  $,
  coreHooks,
  lazyHooks,
  ADHAN_CLIPS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds,
  normalizeAlertPrefs,
  saveAlertPrefs,
  state,
  setSvgIcon,
  announceStatus
} from "./state.js";
import {
  toast,
  closeHeaderPopovers,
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
  openLocationModal
} from "./core-app.js";

const scheduleNextStationAlert = (...args) => coreHooks.scheduleNextStationAlert?.(...args);
const checkStationNotifications = (...args) => coreHooks.checkStationNotifications?.(...args);

function updateAlertCacheStatusUI(text, visible = true) {
  const el = $("#alertCacheStatus");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !visible || !text;
}

function ensureNotifOffsetSection() {
  if (typeof document === "undefined") return null;
  let el = $("#alertPreOffsetSelect");
  if (el) return el;
  const soundSec = $("#notifSoundSection");
  if (!soundSec || !soundSec.parentNode) return null;
  const sec = document.createElement("div");
  sec.className = "notif-section";
  sec.id = "notifOffsetSection";
  sec.innerHTML =
    '<label class="notif-section-title" for="alertPreOffsetSelect">التذكير قبل دخول الوقت</label>' +
    '<div class="notif-select-wrap">' +
      '<select class="notif-sound-select" id="alertPreOffsetSelect">' +
        '<option value="0">عند دخول الوقت فقط</option>' +
        '<option value="5">قبل 5 دقائق</option>' +
        '<option value="10">قبل 10 دقائق</option>' +
        '<option value="15">قبل 15 دقيقة</option>' +
      '</select>' +
      '<svg class="ms s18 notif-select-chev" aria-hidden="true"><use href="#ic-expand_more"/></svg>' +
    '</div>';
  soundSec.parentNode.insertBefore(sec, soundSec);
  return $("#alertPreOffsetSelect");
}

function ensureAdhanOptgroup(selectEl) {
  if (!selectEl || typeof document === "undefined") return;
  if (selectEl.querySelector && selectEl.querySelector('optgroup[data-adhan-group="1"]')) return;
  const grp = document.createElement("optgroup");
  grp.label = "مقاطع الأذان (محفوظة دون إنترنت)";
  grp.setAttribute("data-adhan-group", "1");
  Object.values(ADHAN_CLIPS).forEach(clip => {
    const opt = document.createElement("option");
    opt.value = clip.id;
    opt.textContent = clip.label;
    grp.appendChild(opt);
  });
  selectEl.appendChild(grp);
}


function syncAlertPrefsUI() {
  const prefs = normalizeAlertPrefs(state.alertPrefs);
  const containers = [$("#settingsAlertsCard")].filter(Boolean);
  containers.forEach(container => {
    if (typeof container.querySelectorAll === "function") {
      container.querySelectorAll("input[data-alert-key]").forEach(input => {
        const key = input.getAttribute("data-alert-key");
        if (key && key in prefs) input.checked = Boolean(prefs[key]);
      });
      container.querySelectorAll("select[data-station-sound]").forEach(sel => {
        ensureAdhanOptgroup(sel);
        const key = sel.getAttribute("data-station-sound");
        sel.value = (key && prefs.stationSoundModes && prefs.stationSoundModes[key]) || "";
      });
    }
  });
  const offsetSelect = ensureNotifOffsetSection();
  if (offsetSelect) offsetSelect.value = String(prefs.preAlertMinutes);
  const soundSelect = $("#alertSoundSelect");
  if (soundSelect) {
    ensureAdhanOptgroup(soundSelect);
    soundSelect.value = prefs.soundMode;
  }
  const activeClips = Array.from(getReferencedAdhanClipIds(prefs));
  if (activeClips.length) {
    Promise.all(activeClips.map(id => isAdhanClipCached(id))).then(results => {
      const allCached = results.every(Boolean);
      updateAlertCacheStatusUI(
        allCached ? "مقاطع الأذان المختارة محفوظة للتشغيل دون إنترنت." : "سيُحفظ مقطع الأذان عند المعاينة أو الاختيار.",
        true
      );
    }).catch(() => {});
  } else {
    updateAlertCacheStatusUI("", false);
  }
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
    target.disableBtn.removeAttribute("aria-label");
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
  const alertPrefs = normalizeAlertPrefs(state.alertPrefs);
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
  const isDefaultLoc = Boolean(state.location && state.location.source === "default");
  if (!btn && !hasPopoverTarget && !hasSettingsTarget) return;
  if (btn) btn.hidden = false;
  syncAlertPrefsUI();

  const alertPrefs = normalizeAlertPrefs(state.alertPrefs);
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

  const isPermissionDenied = hasNotificationApi && Notification.permission === "denied";
  const deniedStepsHtml = isPermissionDenied
    ? [
        "اضغط على أيقونة القفل أو إعدادات الموقع بجانب عنوان الصفحة في شريط المتصفح.",
        "افتح قسم «الأذونات» أو «إعدادات الموقع» ثم غيّر خيار «الإشعارات» إلى «سماح».",
        "أعد تحميل الصفحة لتبدأ إشعارات النظام بالعمل تلقائياً."
      ].map(s => `<li>${s}</li>`).join("")
    : "";

  if (!alertsEnabled) {
    iconName = "notifications";
    btnAriaLabel = isPermissionDenied ? "الإشعارات محظورة — عرض خطوات التفعيل" : "تفعيل الإشعارات";
    btnTitle = isPermissionDenied ? "الإشعارات محظورة" : "تفعيل الإشعارات";
    badgeText = isPermissionDenied ? "محظورة" : "معطّلة";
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
      stepsHtml = deniedStepsHtml;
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
    stepsHtml: isPermissionDenied ? deniedStepsHtml : stepsHtml,
    stepsVisible: isPermissionDenied ? true : stepsVisible,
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
  stopAdhanPlayback();
  const now = new Date();
  const coreStations = (state.stations || []).filter(s => s.isCore);
  scheduleNextStationAlert(now, coreStations);
  triggerBackgroundAlertSync({ now, force: true });
  closeHeaderPopovers();
  syncNotifBtn();
  toast("تم تعطيل الإشعارات.", "info");
  announceStatus("تم تعطيل الإشعارات");
}
async function handleNotifEnableClick(e) {
  if (e && typeof e.stopPropagation === "function") e.stopPropagation();
  unlockAlertAudio();
  const prevPrefs = normalizeAlertPrefs(state.alertPrefs);
  const wasDisabled = prevPrefs.enabled === false;
  if (wasDisabled) {
    state.alertPrefs = saveAlertPrefs({ ...prevPrefs, enabled: true });
  }
  if (!("Notification" in window)) {
    if (wasDisabled) {
      const now = new Date();
      const coreStations = (state.stations || []).filter(s => s.isCore);
      if (coreStations.length) {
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
    }
    triggerBackgroundAlertSync({ now, force: true });
    toast("تم تفعيل الإشعارات.", "success");
    announceStatus("تم تفعيل الإشعارات");
    return;
  }
  if (Notification.permission === "denied") {
    syncNotifBtn();
    const blockedMsg = "الإشعارات محظورة من إعدادات المتصفح. اتبع خطوات إعادة التفعيل أدناه.";
    toast(blockedMsg, "warn");
    announceStatus(blockedMsg);
    const stepsEl = $("#settingsNotifRecoverySteps") || $("#notifRecoverySteps");
    if (stepsEl && !stepsEl.hidden) {
      if (typeof stepsEl.setAttribute === "function" && !(typeof stepsEl.hasAttribute === "function" && stepsEl.hasAttribute("tabindex"))) {
        stepsEl.setAttribute("tabindex", "-1");
      }
      if (typeof stepsEl.scrollIntoView === "function") {
        try { stepsEl.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch {}
      }
      if (typeof stepsEl.focus === "function") {
        try { stepsEl.focus({ preventScroll: true }); } catch {}
      }
    }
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
    }
    triggerBackgroundAlertSync({ now, force: true });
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
      const labelText = (input.closest?.("label") || input.parentElement)?.textContent?.trim() || "";
      if (labelText) {
        announceStatus(input.checked ? `تم تفعيل تنبيه ${labelText}` : `تم إيقاف تنبيه ${labelText}`);
      }
      const now = new Date();
      const coreStations = (state.stations || []).filter(s => s.isCore);
      if (coreStations.length) scheduleNextStationAlert(now, coreStations);
      triggerBackgroundAlertSync({ now, force: true });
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
    if (coreStations.length) scheduleNextStationAlert(now, coreStations);
    triggerBackgroundAlertSync({ now, force: true });
  };
}
const alertSoundSelectEl = $("#alertSoundSelect");
if (alertSoundSelectEl) {
  alertSoundSelectEl.onchange = () => {
    unlockAlertAudio();
    stopAdhanPlayback();
    const nextMode = alertSoundSelectEl.value;
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), soundMode: nextMode });
    if (isAdhanClipMode(nextMode)) {
      updateAlertCacheStatusUI("جارٍ حفظ مقطع الأذان للتشغيل دون إنترنت...", true);
      cacheAdhanClip(nextMode).then(ok => {
        if (normalizeAlertPrefs(state.alertPrefs).soundMode !== nextMode) return;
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
  };
}
const alertPerPrayerWrap = $("#alertPerPrayerSounds");
if (alertPerPrayerWrap && typeof alertPerPrayerWrap.querySelectorAll === "function") {
  alertPerPrayerWrap.querySelectorAll("select[data-station-sound]").forEach(sel => {
    sel.onchange = () => {
      const key = sel.getAttribute("data-station-sound");
      if (!key || !OBLIGATORY_ALERT_SOUND_KEYS.includes(key)) return;
      unlockAlertAudio();
      stopAdhanPlayback();
      const cur = normalizeAlertPrefs(state.alertPrefs);
      const nextMap = { ...(cur.stationSoundModes || {}) };
      if (sel.value) nextMap[key] = sel.value;
      else delete nextMap[key];
      state.alertPrefs = saveAlertPrefs({ ...cur, stationSoundModes: nextMap });
      if (isAdhanClipMode(sel.value)) {
        updateAlertCacheStatusUI("جارٍ حفظ مقطع الأذان للتشغيل دون إنترنت...", true);
        cacheAdhanClip(sel.value).then(ok => {
          updateAlertCacheStatusUI(
            ok ? "تم حفظ مقطع الأذان للتشغيل دون إنترنت." : "تعذر حفظ المقطع حالياً (تحقق من الاتصال).",
            true
          );
        }).catch(() => {});
      } else {
        pruneUnusedAdhanCache(getReferencedAdhanClipIds(state.alertPrefs)).catch(() => {});
      }
      announceStatus("تم تحديث صوت تنبيه الصلاة");
    };
  });
}
const alertTestNotifBtnEl = $("#alertTestNotifBtn");
if (alertTestNotifBtnEl) {
  alertTestNotifBtnEl.onclick = async e => {
    if (e && typeof e.stopPropagation === "function") e.stopPropagation();
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast("هذا المتصفح لا يدعم إشعارات النظام.", "info");
      announceStatus("هذا المتصفح لا يدعم إشعارات النظام");
      return;
    }
    let perm = Notification.permission;
    if (perm === "default" && typeof Notification.requestPermission === "function") {
      try { perm = await Notification.requestPermission(); } catch { perm = Notification.permission; }
      syncNotifBtn();
    }
    if (perm === "denied") {
      toast("الإشعارات محظورة في المتصفح. راجع خطوات التفعيل أدناه.", "error");
      announceStatus("الإشعارات محظورة في المتصفح");
      const steps = $("#settingsNotifRecoverySteps");
      if (steps && !steps.hidden && typeof steps.focus === "function") steps.focus();
      return;
    }
    if (perm !== "granted") {
      toast("يرجى السماح بالإشعارات لتجربة إشعار النظام.", "info");
      return;
    }
    const prefs = normalizeAlertPrefs(state.alertPrefs);
    const mode = resolveStationSoundMode("fajr", prefs);
    showPrayerNotification("مفاتيح الجنان — إشعار تجريبي", {
      body: "تعمل تنبيهات أوقات الصلاة بنجاح على هذا الجهاز.",
      icon: "./assets/icons/icon-192.png",
      tag: "amli-test-notif",
      dir: "rtl",
      lang: "ar",
      data: { url: "./settings.html#settingsAlertsCard", isPreAlert: true }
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
    announceStatus("تم إرسال إشعار تجريبي بنجاح");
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
      const res = await playAdhanClip(prefs.soundMode, { fromUserGesture: true, stationName: clip.label });
      if (res && res.cached) {
        updateAlertCacheStatusUI("تم حفظ مقطع الأذان للتشغيل دون إنترنت.", true);
      } else if (res && res.reason === "unavailable") {
        updateAlertCacheStatusUI("المقطع غير محفوظ حالياً دون إنترنت.", true);
        toast("تعذر تحميل مقطع الأذان. تأكد من الاتصال لحفظه أولاً.", "error");
      }
      return;
    }
    unlockAlertAudio();
    const played = playAlertChime(prefs.soundMode, { fromUserGesture: true });
    if (!played) {
      toast("تعذر تشغيل معاينة الصوت في هذا المتصفح.", "error");
    }
  };
}
const adhanStopBtnEl = $("#adhanStopBtn");
if (adhanStopBtnEl) {
  adhanStopBtnEl.onclick = () => {
    stopAdhanPlayback();
  };
}

async function handleNotifBtnClick(e) {
  if (e && typeof e.stopPropagation === "function") e.stopPropagation();
  const isDenied = typeof window !== "undefined" && ("Notification" in window) && Notification.permission === "denied";
  if (isDenied) {
    closeHeaderPopovers();
    syncNotifBtn();
    const curPage = (typeof document !== "undefined" && document.body?.dataset?.page) || "times";
    if (curPage === "settings" && $("#settingsAlertsCard")) {
      if (typeof coreHooks.focusSettingsAlertsCard === "function") {
        coreHooks.focusSettingsAlertsCard({ updateHash: true });
      }
      await handleNotifEnableClick(e);
      return;
    }
    const targetUrl = `settings.html?from=${encodeURIComponent(curPage)}#settingsAlertsCard`;
    if (typeof window !== "undefined" && window.location) {
      window.location.href = targetUrl;
    }
    return;
  }
  if (!isNotificationsEnabledForPopover()) {
    closeHeaderPopovers();
    await handleNotifEnableClick(e);
    return;
  }
  syncNotifBtn();
  toggleHeaderPopover("notifPopover", "notifBtn");
}

Object.assign(lazyHooks, {
  syncNotifBtnFull: syncNotifBtn,
  syncAlertPrefsUI,
  handleNotifEnableClick,
  handleNotifBtnClick
});

export {
  updateAlertCacheStatusUI,
  ensureNotifOffsetSection,
  ensureAdhanOptgroup,
  syncAlertPrefsUI,
  syncNotifBtn,
  handleNotifDisableClick,
  handleNotifEnableClick,
  bindAlertToggleContainer,
  handleNotifBtnClick
};
