// Lazy ES module: Interactive Qibla Compass sensor, orientation lifecycle & dialog.
import {
  coreHooks,
  lazyHooks,
  state,
  $,
  ic,
  announceStatus,
  buildAccessibleButtonLabel,
  getLocationPillText,
  getLocationSourceLabel,
  setModalItemActionsVisible,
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
  renderQiblaLaunchButtonHtml
} from "./state.a5ddca69.js";

const showModal = (...a) => coreHooks.showModal?.(...a);
const cancelModalRequest = (...a) => coreHooks.cancelModalRequest?.(...a);
const requestGPS = (...a) => coreHooks.requestGPS?.(...a);
const cancelPendingNominatimSearch = (...a) => lazyHooks.cancelPendingNominatimSearch?.(...a);

function getScreenOrientationAngle() {
  if (typeof screen !== "undefined" && screen.orientation && typeof screen.orientation.angle === "number") {
    return screen.orientation.angle;
  }
  if (typeof window !== "undefined" && typeof window.orientation === "number") {
    return window.orientation;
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

function needsIosOrientationPermission() {
  return (
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof DeviceOrientationEvent.requestPermission === "function"
  );
}

const qiblaRuntime = {
  active: false,
  mode: "static",
  bearing: 0,
  targetHeading: null,
  smoothedHeading: null,
  hasAbsolute: false,
  rafId: null,
  sensorTimeoutId: null,
  onAbsolute: null,
  onRelative: null,
  onScreenChange: null,
  screenAngle: 0
};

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
    window.removeEventListener("orientationchange", qiblaRuntime.onScreenChange);
    qiblaRuntime.onScreenChange = null;
  }
  qiblaRuntime.targetHeading = null;
  qiblaRuntime.smoothedHeading = null;
  qiblaRuntime.hasAbsolute = false;
}

function buildQiblaDialTicksSvg() {
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 15) {
    const isMajor = deg % 90 === 0;
    const isMedium = deg % 45 === 0;
    const rOuter = 110;
    const rInner = isMajor ? 96 : (isMedium ? 100 : 104);
    ticks.push(
      `<line class="qibla-tick${isMajor ? " qibla-tick-major" : ""}" x1="130" y1="${130 - rOuter}" x2="130" y2="${130 - rInner}" transform="rotate(${deg} 130 130)"/>`
    );
  }
  return ticks.join("");
}

function updateQiblaCompassVisuals() {
  if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  const wrap = $("#qiblaCompassWrap");
  const dialGroup = $("#qiblaDialGroup");
  const pointerGroup = $("#qiblaPointerGroup");
  const modePill = $("#qiblaModePill");
  const bearing = qiblaRuntime.bearing;

  if (pointerGroup) {
    pointerGroup.setAttribute("transform", `rotate(${bearing.toFixed(2)} 130 130)`);
  }

  if (qiblaRuntime.mode === "live" && qiblaRuntime.smoothedHeading !== null) {
    const dialAngle = -qiblaRuntime.smoothedHeading;
    if (dialGroup) {
      dialGroup.setAttribute("transform", `rotate(${dialAngle.toFixed(2)} 130 130)`);
    }
    const aligned = isQiblaAligned(qiblaRuntime.smoothedHeading, bearing, QIBLA_ALIGNMENT_THRESHOLD_DEG);
    if (wrap) wrap.classList.toggle("is-aligned", aligned);
    if (modePill) {
      modePill.textContent = aligned ? "أنت متجه نحو القبلة" : "بوصلة حية — وجّه الجهاز نحو الرمز";
      modePill.className = "qibla-align-pill " + (aligned ? "is-aligned" : "is-live");
    }
  } else {
    if (dialGroup) {
      dialGroup.setAttribute("transform", "rotate(0 130 130)");
    }
    if (wrap) wrap.classList.remove("is-aligned");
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

function setQiblaSensorMode(mode, noticeText = "") {
  qiblaRuntime.mode = mode;
  const modePill = $("#qiblaModePill");
  const noticeBox = $("#qiblaNoticeBox");
  const noticeEl = $("#qiblaNoticeText");
  const enableBtn = $("#qiblaEnableSensorBtn");
  const compassWrap = $("#qiblaCompassWrap");

  if (compassWrap) {
    compassWrap.dataset.mode = mode;
    if (mode !== "live") compassWrap.classList.remove("is-aligned");
  }
  if (enableBtn) {
    enableBtn.hidden = mode !== "ios-permission";
  }
  if (modePill) {
    if (mode === "live") {
      modePill.textContent = "بوصلة حية — وجّه الجهاز نحو الرمز";
      modePill.className = "qibla-align-pill is-live";
    } else if (mode === "ios-permission") {
      modePill.textContent = "زاوية ثابتة — بانتظار إذن المستشعر";
      modePill.className = "qibla-align-pill";
    } else if (mode === "waiting") {
      modePill.textContent = "جارٍ قراءة مستشعر الاتجاه...";
      modePill.className = "qibla-align-pill";
    } else {
      modePill.textContent = "اتجاه ثابت بالنسبة للشمال";
      modePill.className = "qibla-align-pill";
    }
  }
  if (noticeBox && noticeEl) {
    if (noticeText) {
      noticeEl.textContent = noticeText;
      noticeBox.hidden = false;
    } else {
      noticeBox.hidden = true;
    }
  }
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

  if (qiblaRuntime.sensorTimeoutId !== null) {
    clearTimeout(qiblaRuntime.sensorTimeoutId);
    qiblaRuntime.sensorTimeoutId = null;
  }
  qiblaRuntime.targetHeading = heading;
  if (qiblaRuntime.mode !== "live") {
    setQiblaSensorMode("live", "");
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
  window.addEventListener("orientationchange", qiblaRuntime.onScreenChange);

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

function startQiblaSensor() {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
    setQiblaSensorMode(
      "static",
      "هذا المتصفح لا يدعم مستشعر البوصلة — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
    return;
  }
  if (needsIosOrientationPermission()) {
    setQiblaSensorMode(
      "ios-permission",
      "لتفعيل الدوران الحي للبوصلة على جهازك، اضغط على زر «تفعيل البوصلة الحية» أدناه."
    );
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
      .then(result => {
        if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
        if (result === "granted") {
          attachQiblaOrientationListeners();
          announceStatus("تم تفعيل مستشعر البوصلة الحية");
        } else {
          setQiblaSensorMode(
            "static",
            "تم رفض إذن مستشعر الاتجاه — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
          );
          announceStatus("تم التبديل إلى عرض اتجاه القبلة الثابت");
        }
      })
      .catch(() => {
        if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
        setQiblaSensorMode(
          "static",
          "تعذر تفعيل مستشعر الاتجاه — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
        );
      });
  } catch {
    setQiblaSensorMode(
      "static",
      "تعذر تفعيل مستشعر الاتجاه — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
  }
}

function refreshQiblaLocationUI() {
  const loc = state.location;
  const bearing = computeQiblaBearing(state.coords.lat, state.coords.lng);
  const cardinal = getArabicCardinalDirection(bearing);
  const pillText = getLocationPillText(loc);
  const fullLabel = loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText;
  qiblaRuntime.bearing = bearing;

  const degEl = $("#qiblaDegreeVal");
  const cardEl = $("#qiblaCardinalVal");
  const locNameEl = $("#qiblaLocName");
  const locBadgeEl = $("#qiblaLocSourceBadge");
  const locCoordsEl = $("#qiblaLocCoords");
  const gpsBtn = $("#qiblaGpsBtn");
  const gpsLabel = $("#qiblaGpsLabel");

  if (degEl) {
    degEl.textContent = formatQiblaDegreeText(bearing);
    degEl.dataset.bearingExact = bearing.toFixed(2);
  }
  if (cardEl) cardEl.textContent = cardinal;
  if (locNameEl) locNameEl.textContent = fullLabel;
  if (locBadgeEl) {
    locBadgeEl.textContent = loc.source === "gps"
      ? "موقع GPS"
      : (loc.source === "default" ? "موقع افتراضي" : getLocationSourceLabel(loc.source));
    locBadgeEl.className = "pop-badge" + (loc.source === "default" ? " warn" : " ok");
  }
  if (locCoordsEl) {
    locCoordsEl.textContent = `${Number(state.coords.lat).toFixed(4)}, ${Number(state.coords.lng).toFixed(4)}`;
  }
  if (gpsBtn) {
    gpsBtn.disabled = state.gpsLoading;
    gpsBtn.classList.toggle("loading", state.gpsLoading);
    gpsBtn.setAttribute("aria-busy", String(state.gpsLoading));
  }
  if (gpsLabel) {
    gpsLabel.textContent = state.gpsLoading ? "جارٍ تحديث الموقع عبر GPS..." : "تحديث الموقع عبر GPS";
  }

  updateQiblaCompassVisuals();
}


function openQiblaDialog({ triggerEl = null } = {}) {
  cancelModalRequest();
  cancelPendingNominatimSearch();
  stopQiblaCompass();
  state.activeModal = null;
  state.locationDialogOpen = false;
  state.calcDialogOpen = false;
  state.hijriDialogOpen = false;
  state.qiblaDialogOpen = true;
  if (typeof setModalItemActionsVisible === "function") setModalItemActionsVisible(false);

  const bearing = computeQiblaBearing(state.coords.lat, state.coords.lng);
  const cardinal = getArabicCardinalDirection(bearing);
  qiblaRuntime.bearing = bearing;

  $("#dlgTitle").textContent = "بوصلة اتجاه القبلة";
  $("#dlgBody").innerHTML = `
    <div class="qibla-shell" id="qiblaDialogShell">
      <div class="qibla-compass-wrap" id="qiblaCompassWrap" data-mode="static">
        <div class="qibla-svg-stage">
          <svg class="qibla-compass-svg" id="qiblaCompassSvg" viewBox="0 0 260 260" role="img" aria-label="بوصلة اتجاه القبلة بزاوية ${formatQiblaDegreeText(bearing)} ${cardinal}">
            <polygon class="qibla-top-marker" points="130,4 123,16 137,16"/>
            <circle class="qibla-ring-outer" cx="130" cy="130" r="112"/>
            <circle class="qibla-ring-inner" cx="130" cy="130" r="72"/>
            <g class="qibla-dial-group" id="qiblaDialGroup" transform="rotate(0 130 130)">
              ${buildQiblaDialTicksSvg()}
              <text class="qibla-cardinal qibla-cardinal-n" x="130" y="48">ش</text>
              <text class="qibla-cardinal" x="210" y="130">شر</text>
              <text class="qibla-cardinal" x="130" y="212">ج</text>
              <text class="qibla-cardinal" x="50" y="130">غ</text>
              <g class="qibla-pointer-group" id="qiblaPointerGroup" transform="rotate(${bearing.toFixed(2)} 130 130)">
                <line class="qibla-needle-tail" x1="130" y1="130" x2="130" y2="188"/>
                <line class="qibla-needle-line" x1="130" y1="130" x2="130" y2="54"/>
                <polygon class="qibla-needle-head" points="130,36 122,56 138,56"/>
                <rect class="qibla-kaaba-badge" x="121" y="58" width="18" height="18" rx="3"/>
                <rect class="qibla-kaaba-band" x="122" y="63" width="16" height="3"/>
              </g>
            </g>
            <circle class="qibla-hub" cx="130" cy="130" r="7"/>
          </svg>
        </div>

        <div class="qibla-readout">
          <span class="qibla-degree-val" id="qiblaDegreeVal" data-bearing-exact="${bearing.toFixed(2)}">${formatQiblaDegreeText(bearing)}</span>
          <span class="qibla-cardinal-val" id="qiblaCardinalVal">${cardinal}</span>
        </div>

        <div class="qibla-status-row">
          <span class="qibla-align-pill" id="qiblaModePill" role="status" aria-live="polite">اتجاه ثابت بالنسبة للشمال</span>
        </div>
      </div>

      <div class="qibla-notice" id="qiblaNoticeBox" role="status" hidden>
        ${ic("info", "s18")}
        <span id="qiblaNoticeText"></span>
      </div>

      <button type="button" class="btn sl qibla-sensor-btn" id="qiblaEnableSensorBtn" hidden>
        ${ic("explore", "s18")}
        <span>تفعيل البوصلة الحية</span>
      </button>

      <div class="qibla-loc-card" id="qiblaLocCard">
        <div class="qibla-loc-top">
          <div class="qibla-loc-info">
            <span class="qibla-loc-name" id="qiblaLocName"></span>
            <div class="qibla-loc-meta">
              <span class="pop-badge" id="qiblaLocSourceBadge"></span>
              <span class="loc-coords-ltr" id="qiblaLocCoords" dir="ltr"></span>
            </div>
          </div>
          ${ic("location_on", "s20")}
        </div>
        <button type="button" class="btn tonal sl qibla-gps-btn" id="qiblaGpsBtn">
          ${ic("my_location", "s18")}
          <span id="qiblaGpsLabel">تحديث الموقع عبر GPS</span>
        </button>
      </div>
    </div>
  `;

  refreshQiblaLocationUI();

  const enableBtn = $("#qiblaEnableSensorBtn");
  if (enableBtn) {
    enableBtn.onclick = () => requestIosQiblaPermission();
  }
  const gpsBtn = $("#qiblaGpsBtn");
  if (gpsBtn) {
    gpsBtn.onclick = () => requestGPS(true, { triggerEl: gpsBtn });
  }

  showModal(triggerEl);
  startQiblaSensor();
}

lazyHooks.stopQiblaCompass = stopQiblaCompass;
lazyHooks.refreshQiblaLocationUI = refreshQiblaLocationUI;

export {
  getScreenOrientationAngle,
  extractCompassHeading,
  smoothHeadingAngle,
  isQiblaAligned,
  needsIosOrientationPermission,
  qiblaRuntime,
  stopQiblaCompass,
  buildQiblaDialTicksSvg,
  updateQiblaCompassVisuals,
  scheduleQiblaFrame,
  setQiblaSensorMode,
  handleQiblaOrientationEvent,
  attachQiblaOrientationListeners,
  startQiblaSensor,
  requestIosQiblaPermission,
  refreshQiblaLocationUI,
  openQiblaDialog,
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
  renderQiblaLaunchButtonHtml
};
