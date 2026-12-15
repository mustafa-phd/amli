// Lazy ES module: qibla
// @stitch-module-header-start
import AstroEngine from "./astro-engine.js";
import {
  $,
  coreHooks,
  lazyHooks,
  state,
  ic,
  announceStatus
} from "./state.js";

const showModal = (...args) => coreHooks.showModal(...args);
const resetSharedModalState = (...args) => coreHooks.resetSharedModalState(...args);
// @stitch-module-header-end

// @stitch-chunk:14
const QIBLA_ALIGNMENT_THRESHOLD_DEG = 5;
const QIBLA_SENSOR_TIMEOUT_MS = 1500;
const QIBLA_HAPTIC_COOLDOWN_MS = 2500;
const QIBLA_ACCURACY_WARN_DEG = 25;
const QIBLA_CALIBRATION_MAGNETIC_MSG = "دقة البوصلة منخفضة بسبب التداخل المغناطيسي — حرّك الجهاز على شكل الرقم 8 لمعايرة المستشعر.";
const QIBLA_CALIBRATION_RELATIVE_MSG = "المستشعر يقرأ اتجاهاً نسبياً فقط — حرّك الجهاز على شكل الرقم 8 أو ابتعد عن المعادن لمعايرة البوصلة.";
const QIBLA_IOS_DENIED_RECOVERY_MSG = "تم رفض إذن مستشعر الاتجاه. لإعادة التفعيل: افتح الإعدادات > سفاري > الوصول إلى الحركة والاتجاه، أو أعد تحميل الصفحة واضغط «إعادة محاولة تفعيل المستشعر».";
const QIBLA_IOS_BROWSER_DENIED_MSG = "تم رفض إذن مستشعر الاتجاه في هذا المتصفح. اسمح بالوصول إلى الحركة والاتجاه من إعدادات المتصفح أو أعد تحميل الصفحة واضغط «إعادة محاولة تفعيل المستشعر».";
const ARABIC_CARDINAL_DIRECTIONS = [
  "الشمال",
  "الشمال الشرقي",
  "الشرق",
  "الجنوب الشرقي",
  "الجنوب",
  "الجنوب الغربي",
  "الغرب",
  "الشمال الغربي"
];

function normalizeAngle(deg) {
  const num = Number(deg);
  if (!Number.isFinite(num)) return 0;
  return ((num % 360) + 360) % 360;
}

function shortestAngleDelta(fromDeg, toDeg) {
  const from = normalizeAngle(fromDeg);
  const to = normalizeAngle(toDeg);
  return ((to - from + 540) % 360) - 180;
}

const QIBLA_TARGETS = Object.freeze([
  Object.freeze({ id: "kaaba", shortAr: "الكعبة", labelAr: "الكعبة المشرفة", directionLabelAr: "اتجاه القبلة", lat: 21.4225241, lng: 39.8261818 }),
  Object.freeze({ id: "karbala", shortAr: "كربلاء", labelAr: "كربلاء المقدسة", directionLabelAr: "اتجاه كربلاء المقدسة", lat: 32.61603, lng: 44.03239 }),
  Object.freeze({ id: "najaf", shortAr: "النجف", labelAr: "النجف الأشرف", directionLabelAr: "اتجاه النجف الأشرف", lat: 31.99596, lng: 44.31454 }),
  Object.freeze({ id: "kadhimiyya", shortAr: "الكاظمية", labelAr: "الكاظمية المقدسة", directionLabelAr: "اتجاه الكاظمية المقدسة", lat: 33.37995, lng: 44.33790 }),
  Object.freeze({ id: "madinah", shortAr: "المدينة", labelAr: "المدينة المنورة", directionLabelAr: "اتجاه المدينة المنورة", lat: 24.46721, lng: 39.61115 }),
  Object.freeze({ id: "zainab", shortAr: "السيدة زينب", labelAr: "مقام السيدة زينب", directionLabelAr: "اتجاه مقام السيدة زينب", lat: 33.44432, lng: 36.34139 }),
  Object.freeze({ id: "mashhad", shortAr: "مشهد", labelAr: "مشهد المقدسة", directionLabelAr: "اتجاه مشهد المقدسة", lat: 36.28804, lng: 59.61574 })
]);
const QIBLA_TARGET_MAP = new Map(QIBLA_TARGETS.map(t => [t.id, t]));

function getQiblaTarget(targetId) {
  return QIBLA_TARGET_MAP.get(targetId) || QIBLA_TARGETS[0];
}

function computeTargetBearing(lat, lng, targetId = "kaaba") {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return 0;
  const target = getQiblaTarget(targetId);
  if (target.id === "kaaba") return normalizeAngle(AstroEngine.computeQibla(latNum, lngNum));
  return normalizeAngle(AstroEngine.computeBearing(latNum, lngNum, target.lat, target.lng));
}

function computeTargetDistanceKm(lat, lng, targetId = "kaaba") {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return 0;
  const target = getQiblaTarget(targetId);
  return Math.max(0, AstroEngine.computeDistanceKm(latNum, lngNum, target.lat, target.lng));
}

function formatDistanceKmText(km) {
  const val = Number(km);
  if (!Number.isFinite(val) || val < 0) return "";
  const rounded = val < 10 ? Number(val.toFixed(1)) : Math.round(val);
  return `${rounded.toLocaleString("en-US")} كم`;
}

function computeQiblaBearing(lat, lng) {
  return computeTargetBearing(lat, lng, "kaaba");
}

function getArabicCardinalDirection(deg) {
  const norm = normalizeAngle(deg);
  const idx = Math.floor(((norm + 22.5) % 360) / 45);
  return ARABIC_CARDINAL_DIRECTIONS[idx] || ARABIC_CARDINAL_DIRECTIONS[0];
}

function formatQiblaDegreeText(deg) {
  return `${normalizeAngle(deg).toFixed(1)}°`;
}

function getScreenOrientationAngle() {
  if (
    typeof screen !== "undefined" &&
    screen &&
    screen.orientation &&
    typeof screen.orientation.angle === "number" &&
    Number.isFinite(screen.orientation.angle)
  ) {
    return screen.orientation.angle;
  }
  return 0;
}

function extractCompassHeading(event, screenAngle = 0) {
  if (!event || typeof event !== "object") return null;
  if (typeof event.webkitCompassHeading === "number" && Number.isFinite(event.webkitCompassHeading)) {
    return normalizeAngle(event.webkitCompassHeading);
  }
  if (typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
    const offset = Number.isFinite(Number(screenAngle)) ? Number(screenAngle) : 0;
    return normalizeAngle(360 - event.alpha + offset);
  }
  return null;
}

function smoothHeadingAngle(prevDeg, targetDeg, alpha = 0.22) {
  const target = normalizeAngle(targetDeg);
  if (prevDeg === null || prevDeg === undefined || !Number.isFinite(Number(prevDeg))) {
    return target;
  }
  const factor = Math.max(0.05, Math.min(1, Number(alpha) || 0.22));
  return normalizeAngle(Number(prevDeg) + shortestAngleDelta(prevDeg, target) * factor);
}

function isQiblaAligned(headingDeg, qiblaBearing, thresholdDeg = QIBLA_ALIGNMENT_THRESHOLD_DEG) {
  if (headingDeg === null || headingDeg === undefined || !Number.isFinite(Number(headingDeg))) {
    return false;
  }
  return Math.abs(shortestAngleDelta(headingDeg, qiblaBearing)) <= thresholdDeg;
}

function isIosDevice(uaOverride) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const ua = typeof uaOverride === "string"
    ? uaOverride
    : (nav && typeof nav.userAgent === "string" ? nav.userAgent : "");
  if (!ua) return false;
  return /iPhone|iPad|iPod/i.test(ua)
    || Boolean(/Macintosh/i.test(ua) && nav && Number(nav.maxTouchPoints) > 1);
}

function isIosSafariBrowser(uaOverride) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const ua = typeof uaOverride === "string"
    ? uaOverride
    : (nav && typeof nav.userAgent === "string" ? nav.userAgent : "");
  if (!ua) return false;
  return Boolean(isIosDevice(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua));
}

function needsIosOrientationPermission() {
  return (
    isIosDevice() &&
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof DeviceOrientationEvent.requestPermission === "function"
  );
}

const qiblaRuntime = {
  active: false,
  mode: "static",
  targetId: "kaaba",
  bearing: 0,
  distanceKm: 0,
  targetHeading: null,
  smoothedHeading: null,
  wasAligned: false,
  hasAbsolute: false,
  accuracy: null,
  calibrationWarning: "",
  lastHapticAt: 0,
  rafId: null,
  sensorTimeoutId: null,
  onAbsolute: null,
  onRelative: null,
  onScreenChange: null,
  screenAngle: 0
};

function vibrateQiblaAligned() {
  const now = Date.now();
  if (now - qiblaRuntime.lastHapticAt < QIBLA_HAPTIC_COOLDOWN_MS) return false;
  if (typeof navigator === "undefined" || !navigator || typeof navigator.vibrate !== "function") {
    return false;
  }
  try {
    const ok = navigator.vibrate(25);
    qiblaRuntime.lastHapticAt = now;
    return ok !== false;
  } catch {
    return false;
  }
}

function getQiblaCalibrationWarning(event, isAbs) {
  if (event && typeof event.webkitCompassAccuracy === "number" && Number.isFinite(event.webkitCompassAccuracy)) {
    if (event.webkitCompassAccuracy < 0 || event.webkitCompassAccuracy > QIBLA_ACCURACY_WARN_DEG) {
      return QIBLA_CALIBRATION_MAGNETIC_MSG;
    }
  }
  if (!isAbs && !qiblaRuntime.hasAbsolute) {
    return QIBLA_CALIBRATION_RELATIVE_MSG;
  }
  return "";
}

function stopQiblaCompass() {
  qiblaRuntime.active = false;
  if (qiblaRuntime.rafId !== null) {
    cancelAnimationFrame(qiblaRuntime.rafId);
    qiblaRuntime.rafId = null;
  }
  if (qiblaRuntime.sensorTimeoutId !== null) {
    clearTimeout(qiblaRuntime.sensorTimeoutId);
    qiblaRuntime.sensorTimeoutId = null;
  }
  if (qiblaRuntime.onAbsolute) {
    window.removeEventListener("deviceorientationabsolute", qiblaRuntime.onAbsolute);
    qiblaRuntime.onAbsolute = null;
  }
  if (qiblaRuntime.onRelative) {
    window.removeEventListener("deviceorientation", qiblaRuntime.onRelative);
    qiblaRuntime.onRelative = null;
  }
  if (qiblaRuntime.onScreenChange) {
    if (
      typeof screen !== "undefined" &&
      screen &&
      typeof screen.orientation?.removeEventListener === "function"
    ) {
      screen.orientation.removeEventListener("change", qiblaRuntime.onScreenChange);
    }
    qiblaRuntime.onScreenChange = null;
  }
  qiblaRuntime.targetHeading = null;
  qiblaRuntime.smoothedHeading = null;
  qiblaRuntime.wasAligned = false;
  qiblaRuntime.hasAbsolute = false;
  qiblaRuntime.accuracy = null;
  qiblaRuntime.calibrationWarning = "";
  qiblaRuntime.lastHapticAt = 0;
}

function buildQiblaDialTicksSvg() {
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const isMajor = deg % 90 === 0;
    const isMedium = deg % 30 === 0;
    const rOuter = 103;
    const rInner = isMajor ? 91 : (isMedium ? 95 : 99);
    const cls = isMajor ? "qibla-tick qibla-tick-major" : (isMedium ? "qibla-tick qibla-tick-med" : "qibla-tick");
    ticks.push(
      `<line class="${cls}" x1="150" y1="${150 - rOuter}" x2="150" y2="${150 - rInner}" transform="rotate(${deg} 150 150)"/>`
    );
  }
  return ticks.join("");
}

function updateQiblaCompassVisuals() {
  if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  const wrap = $("#qiblaCompassWrap");
  const dialGroup = $("#qiblaDialGroup");
  const pointerGroup = $("#qiblaPointerGroup");
  const kaabaMarker = $("#qiblaKaabaMarker");
  const kaabaDegLabel = $("#qiblaKaabaDegLabel");
  const headingCard = $("#qiblaHeadingCard");
  const headingValEl = $("#qiblaHeadingVal");
  const headingCardEl = $("#qiblaHeadingCardinal");
  const modePill = $("#qiblaModePill");
  const bearing = qiblaRuntime.bearing;
  const isLive = qiblaRuntime.mode === "live" && qiblaRuntime.smoothedHeading !== null;
  const activeHeading = isLive ? normalizeAngle(qiblaRuntime.smoothedHeading) : 0;
  const dialAngle = -activeHeading;

  if (pointerGroup) {
    pointerGroup.setAttribute("transform", `rotate(${bearing.toFixed(2)} 150 150)`);
    pointerGroup.dataset.bearing = bearing.toFixed(1);
  }
  if (dialGroup) {
    dialGroup.setAttribute("transform", `rotate(${dialAngle.toFixed(2)} 150 150)`);
    dialGroup.dataset.heading = isLive ? activeHeading.toFixed(1) : "";
  }
  if (kaabaMarker) {
    const counterAngle = -(bearing + dialAngle);
    kaabaMarker.setAttribute("transform", `translate(150 36) rotate(${counterAngle.toFixed(2)})`);
  }
  if (kaabaDegLabel) {
    kaabaDegLabel.textContent = formatQiblaDegreeText(bearing);
  }
  if (headingCard) {
    headingCard.hidden = !isLive;
  }
  if (headingValEl) {
    headingValEl.textContent = isLive ? formatQiblaDegreeText(activeHeading) : "--";
    headingValEl.dataset.headingExact = isLive ? activeHeading.toFixed(2) : "";
  }
  if (headingCardEl) {
    headingCardEl.textContent = isLive ? getArabicCardinalDirection(activeHeading) : "";
  }

  const aligned = isLive && isQiblaAligned(activeHeading, bearing, QIBLA_ALIGNMENT_THRESHOLD_DEG);
  if (wrap) wrap.classList.toggle("is-aligned", aligned);

  const activeTarget = getQiblaTarget(qiblaRuntime.targetId);
  const isKaaba = activeTarget.id === "kaaba";
  const alignedText = isKaaba ? "أنت متجه نحو القبلة" : `أنت متجه نحو ${activeTarget.labelAr}`;
  const guideText = isKaaba ? "وجّه السهم نحو الكعبة" : `وجّه السهم نحو ${activeTarget.labelAr}`;

  if (aligned && !qiblaRuntime.wasAligned) {
    vibrateQiblaAligned();
    if (typeof announceStatus === "function") {
      announceStatus(alignedText);
    }
  }
  qiblaRuntime.wasAligned = aligned;

  if (modePill && isLive) {
    const hasCalWarn = Boolean(qiblaRuntime.calibrationWarning);
    modePill.textContent = aligned
      ? alignedText
      : (hasCalWarn ? "يُفضّل معايرة البوصلة (حركة 8)" : guideText);
    modePill.className = "qibla-align-pill " + (aligned ? "is-aligned" : (hasCalWarn ? "is-warning" : "is-live"));
  }
}

function scheduleQiblaFrame() {
  if (!qiblaRuntime.active || qiblaRuntime.rafId !== null) return;
  qiblaRuntime.rafId = requestAnimationFrame(() => {
    qiblaRuntime.rafId = null;
    if (!qiblaRuntime.active || !state.qiblaDialogOpen || $("#modalRoot").hidden) return;
    if (qiblaRuntime.targetHeading !== null) {
      qiblaRuntime.smoothedHeading = smoothHeadingAngle(
        qiblaRuntime.smoothedHeading,
        qiblaRuntime.targetHeading,
        0.24
      );
      updateQiblaCompassVisuals();
      if (Math.abs(shortestAngleDelta(qiblaRuntime.smoothedHeading, qiblaRuntime.targetHeading)) > 0.25) {
        scheduleQiblaFrame();
      }
    }
  });
}

function renderQiblaPermissionFallback(ctaBar, isRetry = false) {
  if (!ctaBar) return;
  const label = isRetry ? "إعادة محاولة تفعيل المستشعر" : "السماح بمستشعر البوصلة";
  ctaBar.innerHTML = `<button type="button" class="btn sl qibla-sensor-btn" id="qiblaPermissionBtn">${ic("explore", "s18")}<span>${label}</span></button>`;
  ctaBar.hidden = false;
  const permBtn = $("#qiblaPermissionBtn", ctaBar);
  if (permBtn) permBtn.onclick = () => requestIosQiblaPermission();
}

function syncQiblaNoticeBox(noticeText, isWarning = false) {
  const noticeBox = $("#qiblaNoticeBox");
  const noticeEl = $("#qiblaNoticeText");
  if (!noticeBox || !noticeEl) return;
  if (noticeText) {
    noticeEl.textContent = noticeText;
    noticeBox.classList.toggle("is-warning", Boolean(isWarning));
    noticeBox.hidden = false;
  } else {
    noticeEl.textContent = "";
    noticeBox.classList.remove("is-warning");
    noticeBox.hidden = true;
  }
}

function setQiblaSensorMode(mode, noticeText = "", { warning = false } = {}) {
  qiblaRuntime.mode = mode;
  const modePill = $("#qiblaModePill");
  const compassWrap = $("#qiblaCompassWrap");

  if (compassWrap) {
    compassWrap.dataset.mode = mode;
    if (mode !== "live") compassWrap.classList.remove("is-aligned");
  }
  const ctaBar = $("#qiblaCtaBar");
  if (ctaBar) {
    if (mode === "ios-permission" || mode === "ios-denied") {
      renderQiblaPermissionFallback(ctaBar, mode === "ios-denied");
    } else {
      ctaBar.innerHTML = "";
      ctaBar.hidden = true;
    }
  }
  if (modePill) {
    if (mode === "live") {
      modePill.textContent = warning ? "يُفضّل معايرة البوصلة (حركة 8)" : "وجّه الجهاز نحو الرمز";
      modePill.className = "qibla-align-pill " + (warning ? "is-warning" : "is-live");
    } else if (mode === "ios-permission") {
      modePill.textContent = "زاوية ثابتة — بانتظار إذن المستشعر";
      modePill.className = "qibla-align-pill";
    } else if (mode === "ios-denied") {
      modePill.textContent = "زاوية ثابتة — تم رفض إذن المستشعر";
      modePill.className = "qibla-align-pill is-warning";
    } else if (mode === "waiting") {
      modePill.textContent = "جارٍ قراءة مستشعر الاتجاه...";
      modePill.className = "qibla-align-pill";
    } else {
      modePill.textContent = "اتجاه ثابت بالنسبة للشمال";
      modePill.className = "qibla-align-pill";
    }
  }
  syncQiblaNoticeBox(noticeText, warning || mode === "ios-denied");
  updateQiblaCompassVisuals();
}

function handleQiblaOrientationEvent(event, isAbsoluteStream) {
  if (!qiblaRuntime.active || !state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  const isAbs = isAbsoluteStream || event.absolute === true || typeof event.webkitCompassHeading === "number";
  if (isAbs) {
    qiblaRuntime.hasAbsolute = true;
  } else if (qiblaRuntime.hasAbsolute) {
    return;
  }

  const heading = extractCompassHeading(event, qiblaRuntime.screenAngle);
  if (heading === null) return;

  if (typeof event.webkitCompassAccuracy === "number" && Number.isFinite(event.webkitCompassAccuracy)) {
    qiblaRuntime.accuracy = event.webkitCompassAccuracy;
  }
  const calWarning = getQiblaCalibrationWarning(event, isAbs);
  const calChanged = calWarning !== qiblaRuntime.calibrationWarning;
  qiblaRuntime.calibrationWarning = calWarning;

  if (qiblaRuntime.sensorTimeoutId !== null) {
    clearTimeout(qiblaRuntime.sensorTimeoutId);
    qiblaRuntime.sensorTimeoutId = null;
  }
  qiblaRuntime.targetHeading = heading;
  if (qiblaRuntime.mode !== "live") {
    setQiblaSensorMode("live", calWarning, { warning: Boolean(calWarning) });
  } else if (calChanged) {
    syncQiblaNoticeBox(calWarning, Boolean(calWarning));
    updateQiblaCompassVisuals();
  }
  if (qiblaRuntime.smoothedHeading === null) {
    qiblaRuntime.smoothedHeading = heading;
    updateQiblaCompassVisuals();
  } else {
    scheduleQiblaFrame();
  }
}

function attachQiblaOrientationListeners() {
  stopQiblaCompass();
  qiblaRuntime.active = true;
  qiblaRuntime.screenAngle = getScreenOrientationAngle();
  qiblaRuntime.onAbsolute = e => handleQiblaOrientationEvent(e, true);
  qiblaRuntime.onRelative = e => handleQiblaOrientationEvent(e, false);
  qiblaRuntime.onScreenChange = () => {
    qiblaRuntime.screenAngle = getScreenOrientationAngle();
  };

  window.addEventListener("deviceorientationabsolute", qiblaRuntime.onAbsolute);
  window.addEventListener("deviceorientation", qiblaRuntime.onRelative);
  if (
    typeof screen !== "undefined" &&
    screen &&
    typeof screen.orientation?.addEventListener === "function"
  ) {
    screen.orientation.addEventListener("change", qiblaRuntime.onScreenChange);
  }

  setQiblaSensorMode("waiting", "");
  qiblaRuntime.sensorTimeoutId = setTimeout(() => {
    qiblaRuntime.sensorTimeoutId = null;
    if (!qiblaRuntime.active || qiblaRuntime.mode === "live") return;
    setQiblaSensorMode(
      "static",
      "الدوران المباشر غير متاح على هذا الجهاز — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
  }, QIBLA_SENSOR_TIMEOUT_MS);
}

function resolveIosPermissionOutcome(outcome, { fromPromptButton = false } = {}) {
  if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  if (outcome && outcome.ok && (outcome.result === "granted" || outcome.result === "prompt")) {
    attachQiblaOrientationListeners();
    if (fromPromptButton) {
      announceStatus("تم تفعيل مستشعر البوصلة");
    }
    return;
  }
  const deniedRecoveryMsg = isIosSafariBrowser()
    ? QIBLA_IOS_DENIED_RECOVERY_MSG
    : QIBLA_IOS_BROWSER_DENIED_MSG;
  if (outcome && outcome.ok && outcome.result === "denied") {
    setQiblaSensorMode("ios-denied", deniedRecoveryMsg, { warning: true });
    if (fromPromptButton) {
      announceStatus("تم رفض إذن مستشعر الاتجاه. راجع خطوات إعادة التفعيل أو استخدم الاتجاه الثابت");
    }
    return;
  }
  if (fromPromptButton) {
    setQiblaSensorMode("ios-denied", deniedRecoveryMsg, { warning: true });
    return;
  }
  setQiblaSensorMode(
    "ios-permission",
    "يتطلب جهازك السماح بالوصول إلى مستشعر الاتجاه لتشغيل البوصلة."
  );
}

function startQiblaSensor(permissionPromise = null) {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
    setQiblaSensorMode(
      "static",
      "هذا المتصفح لا يدعم مستشعر البوصلة — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
    return;
  }
  if (needsIosOrientationPermission()) {
    setQiblaSensorMode("waiting", "");
    let pending = permissionPromise;
    if (!pending) {
      try {
        pending = Promise.resolve(DeviceOrientationEvent.requestPermission()).then(
          result => ({ ok: true, result }),
          error => ({ ok: false, error })
        );
      } catch (error) {
        pending = Promise.resolve({ ok: false, error });
      }
    }
    Promise.resolve(pending).then(raw => {
      const outcome = raw && typeof raw === "object" && "ok" in raw
        ? raw
        : { ok: true, result: raw };
      resolveIosPermissionOutcome(outcome, { fromPromptButton: false });
    });
    return;
  }
  attachQiblaOrientationListeners();
}

function requestIosQiblaPermission() {
  if (!needsIosOrientationPermission()) {
    attachQiblaOrientationListeners();
    return;
  }
  try {
    Promise.resolve(DeviceOrientationEvent.requestPermission())
      .then(result => resolveIosPermissionOutcome({ ok: true, result }, { fromPromptButton: true }))
      .catch(error => resolveIosPermissionOutcome({ ok: false, error }, { fromPromptButton: true }));
  } catch (error) {
    resolveIosPermissionOutcome({ ok: false, error }, { fromPromptButton: true });
  }
}

function selectQiblaTarget(targetId) {
  const target = getQiblaTarget(targetId);
  qiblaRuntime.targetId = target.id;
  qiblaRuntime.wasAligned = false;
  refreshQiblaLocationUI();
  const degText = formatQiblaDegreeText(qiblaRuntime.bearing);
  const distText = formatDistanceKmText(qiblaRuntime.distanceKm);
  if (typeof announceStatus === "function") {
    announceStatus(`${target.directionLabelAr} بزاوية ${degText}، المسافة ${distText}`);
  }
  return target;
}

function refreshQiblaLocationUI() {
  const target = getQiblaTarget(qiblaRuntime.targetId);
  const bearing = computeTargetBearing(state.coords.lat, state.coords.lng, target.id);
  const distanceKm = computeTargetDistanceKm(state.coords.lat, state.coords.lng, target.id);
  const cardinal = getArabicCardinalDirection(bearing);
  const distText = formatDistanceKmText(distanceKm);
  qiblaRuntime.bearing = bearing;
  qiblaRuntime.distanceKm = distanceKm;

  const degEl = $("#qiblaDegreeVal");
  const cardEl = $("#qiblaCardinalVal");
  const distEl = $("#qiblaDistanceVal");
  const metricLabelEl = $("#qiblaTargetMetricLabel");
  const svgEl = $("#qiblaCompassSvg");
  const targetBar = $("#qiblaTargetBar");

  if (metricLabelEl) metricLabelEl.textContent = target.directionLabelAr;
  if (degEl) {
    degEl.textContent = formatQiblaDegreeText(bearing);
    degEl.dataset.bearingExact = bearing.toFixed(2);
  }
  if (cardEl) cardEl.textContent = cardinal;
  if (distEl) {
    distEl.textContent = distText;
    distEl.dataset.distanceKm = String(Math.round(distanceKm));
  }
  if (svgEl) {
    svgEl.setAttribute("aria-label", `بوصلة ${target.directionLabelAr} بزاوية ${formatQiblaDegreeText(bearing)} ${cardinal}، المسافة ${distText}`);
  }
  if (targetBar && typeof targetBar.querySelectorAll === "function") {
    targetBar.querySelectorAll(".qibla-target-chip").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.qiblaTarget === target.id));
    });
  }

  updateQiblaCompassVisuals();
}

// @stitch-chunk-end

// @stitch-chunk:16
function openQiblaDialog({ triggerEl = null, permissionPromise = null } = {}) {
  resetSharedModalState("qiblaDialogOpen");
  qiblaRuntime.targetId = "kaaba";

  const target = getQiblaTarget("kaaba");
  const bearing = computeTargetBearing(state.coords.lat, state.coords.lng, target.id);
  const distanceKm = computeTargetDistanceKm(state.coords.lat, state.coords.lng, target.id);
  const cardinal = getArabicCardinalDirection(bearing);
  const degText = formatQiblaDegreeText(bearing);
  const distText = formatDistanceKmText(distanceKm);
  qiblaRuntime.bearing = bearing;
  qiblaRuntime.distanceKm = distanceKm;
  qiblaRuntime.wasAligned = false;

  const targetChipsHtml = QIBLA_TARGETS.map(t =>
    `<button type="button" class="qibla-target-chip sl" data-qibla-target="${t.id}" aria-pressed="${String(t.id === target.id)}">${t.shortAr}</button>`
  ).join("");

  $("#dlgTitle").textContent = "بوصلة اتجاه القبلة";
  $("#dlgBody").innerHTML = `<div class="qibla-shell" id="qiblaDialogShell">
<div class="qibla-target-bar" id="qiblaTargetBar" role="group" aria-label="اختيار وجهة البوصلة">${targetChipsHtml}</div>
<div class="qibla-compass-wrap" id="qiblaCompassWrap" data-mode="static">
<div class="qibla-svg-stage">
<svg class="qibla-compass-svg" id="qiblaCompassSvg" viewBox="0 0 300 300" role="img" aria-label="بوصلة ${target.directionLabelAr} بزاوية ${degText} ${cardinal}، المسافة ${distText}">
<circle class="qibla-ring-outer" cx="150" cy="150" r="104"/>
<circle class="qibla-ring-inner" cx="150" cy="150" r="66"/>
<g class="qibla-dial-group" id="qiblaDialGroup" data-heading="" transform="rotate(0 150 150)">
${buildQiblaDialTicksSvg()}
<text class="qibla-cardinal qibla-cardinal-n" x="150" y="78">شمال</text>
<text class="qibla-cardinal" x="222" y="150">شرق</text>
<text class="qibla-cardinal" x="150" y="222">جنوب</text>
<text class="qibla-cardinal" x="78" y="150">غرب</text>
<g class="qibla-pointer-group" id="qiblaPointerGroup" data-bearing="${bearing.toFixed(1)}" transform="rotate(${bearing.toFixed(2)} 150 150)">
<line class="qibla-bearing-ray" x1="150" y1="150" x2="150" y2="52"/>
<g class="qibla-kaaba-marker" id="qiblaKaabaMarker" transform="translate(150 36) rotate(${(-bearing).toFixed(2)})">
<rect class="qibla-kaaba-pill" x="-23" y="-28" width="46" height="15" rx="7.5"/>
<text class="qibla-kaaba-deg" id="qiblaKaabaDegLabel" x="0" y="-20">${degText}</text>
<circle class="qibla-kaaba-halo" cx="0" cy="0" r="14"/>
<rect class="qibla-kaaba-badge" x="-8" y="-8" width="16" height="16" rx="2.5"/>
<rect class="qibla-kaaba-band" x="-7.5" y="-4" width="15" height="2.6"/>
<rect class="qibla-kaaba-door" x="1.5" y="1" width="3.5" height="5.5" rx="0.6"/>
</g>
</g>
</g>
<g class="qibla-heading-arrow" id="qiblaHeadingArrow">
<polygon class="qibla-top-marker" points="150,42 145,51 155,51"/>
<line class="qibla-heading-tail" x1="150" y1="150" x2="150" y2="178"/>
<line class="qibla-heading-shaft" x1="150" y1="150" x2="150" y2="96"/>
<polygon class="qibla-heading-head" points="150,82 142,100 150,95 158,100"/>
<circle class="qibla-hub" cx="150" cy="150" r="7.5"/>
<circle class="qibla-hub-core" cx="150" cy="150" r="3"/>
</g>
</svg>
</div>
<div class="qibla-metrics-grid">
<div class="qibla-metric-card is-qibla">
<span class="qibla-metric-label" id="qiblaTargetMetricLabel">${target.directionLabelAr}</span>
<span class="qibla-degree-val" id="qiblaDegreeVal" data-bearing-exact="${bearing.toFixed(2)}">${degText}</span>
<span class="qibla-cardinal-val" id="qiblaCardinalVal">${cardinal}</span>
<span class="qibla-distance-val" id="qiblaDistanceVal" data-distance-km="${Math.round(distanceKm)}">${distText}</span>
</div>
<div class="qibla-metric-card is-heading" id="qiblaHeadingCard" hidden>
<span class="qibla-metric-label">اتجاهك الحالي</span>
<span class="qibla-heading-val" id="qiblaHeadingVal" data-heading-exact="">--</span>
<span class="qibla-heading-cardinal" id="qiblaHeadingCardinal"></span>
</div>
</div>
<div class="qibla-status-row">
<span class="qibla-align-pill" id="qiblaModePill" role="status" aria-live="polite">اتجاه ثابت بالنسبة للشمال</span>
</div>
</div>
<div class="qibla-notice" id="qiblaNoticeBox" role="status" hidden>${ic("info", "s18")}<span id="qiblaNoticeText"></span></div>
<div class="qibla-cta-bar" id="qiblaCtaBar" hidden></div>
</div>`;

  const targetBar = $("#qiblaTargetBar");
  if (targetBar) {
    targetBar.onclick = e => {
      const btn = e && e.target && typeof e.target.closest === "function"
        ? e.target.closest(".qibla-target-chip")
        : null;
      if (!btn || !btn.dataset.qiblaTarget) return;
      selectQiblaTarget(btn.dataset.qiblaTarget);
    };
  }

  refreshQiblaLocationUI();

  showModal(triggerEl);
  startQiblaSensor(permissionPromise);
}

if ($("#qiblaBtn")) {
  $("#qiblaBtn").onclick = () => openQiblaDialog({ triggerEl: $("#qiblaBtn") });
}

/* ARIA Dialog Controller (shared by #modalRoot, #catModalRoot, and #tasbihModalRoot) */
// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  stopQiblaCompass,
  refreshQiblaLocationUI,
});

export {
  QIBLA_TARGETS,
  getQiblaTarget,
  computeTargetBearing,
  computeTargetDistanceKm,
  selectQiblaTarget,
  qiblaRuntime,
  openQiblaDialog
};
// @stitch-module-footer-end
