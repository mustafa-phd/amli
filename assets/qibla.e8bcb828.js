// Lazy ES module: qibla
// @stitch-module-header-start
import AstroEngine from "../src/astro-engine.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
  state,
  ic,
  announceStatus
} from "./state.d4ce9df8.js";

const getLocationPillText = (...args) => coreHooks.getLocationPillText(...args);
const getLocationSourceLabel = (...args) => coreHooks.getLocationSourceLabel(...args);
const showModal = (...args) => coreHooks.showModal(...args);
const resetSharedModalState = (...args) => coreHooks.resetSharedModalState(...args);
const requestGPS = (...args) => coreHooks.requestGPS(...args);
// @stitch-module-header-end

// @stitch-chunk:14
const QIBLA_ALIGNMENT_THRESHOLD_DEG = 5;
const QIBLA_SENSOR_TIMEOUT_MS = 1500;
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

function computeQiblaBearing(lat, lng) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return 0;
  return normalizeAngle(AstroEngine.computeQibla(latNum, lngNum));
}

function getArabicCardinalDirection(deg) {
  const norm = normalizeAngle(deg);
  const idx = Math.floor(((norm + 22.5) % 360) / 45);
  return ARABIC_CARDINAL_DIRECTIONS[idx] || ARABIC_CARDINAL_DIRECTIONS[0];
}

function formatQiblaDegreeText(deg) {
  return `${normalizeAngle(deg).toFixed(1)}°`;
}

function formatQiblaBearingSummary(lat, lng, source = "default") {
  const bearing = computeQiblaBearing(lat, lng);
  const degreeText = formatQiblaDegreeText(bearing);
  const cardinal = getArabicCardinalDirection(bearing);
  const isGps = source === "gps";
  const isDefault = source === "default";
  const sourceLabel = isGps
    ? "موقع GPS"
    : (isDefault ? "موقع افتراضي" : (typeof getLocationSourceLabel === "function" ? getLocationSourceLabel(source) : "موقع محفوظ"));
  return { bearing, degreeText, cardinal, isGps, isDefault, sourceLabel };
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
  manualHeading: 0,
  manualInteracted: false,
  wasAligned: false,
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
  qiblaRuntime.manualHeading = 0;
  qiblaRuntime.manualInteracted = false;
  qiblaRuntime.wasAligned = false;
  qiblaRuntime.hasAbsolute = false;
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
  const headingValEl = $("#qiblaHeadingVal");
  const headingCardEl = $("#qiblaHeadingCardinal");
  const modePill = $("#qiblaModePill");
  const manualCtrl = $("#qiblaManualCtrl");
  const manualSlider = $("#qiblaManualSlider");
  const bearing = qiblaRuntime.bearing;
  const isLive = qiblaRuntime.mode === "live" && qiblaRuntime.smoothedHeading !== null;
  const activeHeading = isLive ? normalizeAngle(qiblaRuntime.smoothedHeading) : normalizeAngle(qiblaRuntime.manualHeading);
  const dialAngle = -activeHeading;

  if (pointerGroup) {
    pointerGroup.setAttribute("transform", `rotate(${bearing.toFixed(2)} 150 150)`);
    pointerGroup.dataset.bearing = bearing.toFixed(1);
  }
  if (dialGroup) {
    dialGroup.setAttribute("transform", `rotate(${dialAngle.toFixed(2)} 150 150)`);
    dialGroup.dataset.heading = activeHeading.toFixed(1);
  }
  if (kaabaMarker) {
    const counterAngle = -(bearing + dialAngle);
    kaabaMarker.setAttribute("transform", `translate(150 36) rotate(${counterAngle.toFixed(2)})`);
  }
  if (kaabaDegLabel) {
    kaabaDegLabel.textContent = formatQiblaDegreeText(bearing);
  }
  if (headingValEl) {
    headingValEl.textContent = formatQiblaDegreeText(activeHeading);
    headingValEl.dataset.headingExact = activeHeading.toFixed(2);
  }
  if (headingCardEl) {
    headingCardEl.textContent = getArabicCardinalDirection(activeHeading);
  }
  if (manualCtrl) {
    manualCtrl.hidden = isLive;
  }
  if (manualSlider && (typeof document === "undefined" || document.activeElement !== manualSlider)) {
    manualSlider.value = String(Math.round(activeHeading) % 360);
  }

  const canCheckAlignment = isLive || qiblaRuntime.manualInteracted;
  const aligned = canCheckAlignment && isQiblaAligned(activeHeading, bearing, QIBLA_ALIGNMENT_THRESHOLD_DEG);
  if (wrap) wrap.classList.toggle("is-aligned", aligned);

  if (aligned && !qiblaRuntime.wasAligned && typeof announceStatus === "function") {
    announceStatus("أنت متجه نحو القبلة");
  }
  qiblaRuntime.wasAligned = aligned;

  if (modePill) {
    if (isLive) {
      modePill.textContent = aligned ? "أنت متجه نحو القبلة" : "بوصلة حية — وجّه السهم نحو الكعبة";
      modePill.className = "qibla-align-pill " + (aligned ? "is-aligned" : "is-live");
    } else if (qiblaRuntime.manualInteracted) {
      modePill.textContent = aligned ? "أنت متجه نحو القبلة (معايرة يدوية)" : "معايرة يدوية — حرّك المؤشر لمطابقة الكعبة";
      modePill.className = "qibla-align-pill " + (aligned ? "is-aligned" : "is-live");
    }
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
  const svgEl = $("#qiblaCompassSvg");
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
  if (svgEl) {
    svgEl.setAttribute("aria-label", `بوصلة اتجاه القبلة بزاوية ${formatQiblaDegreeText(bearing)} ${cardinal}`);
  }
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

function syncQiblaInlineUI() {
  const dlgBtn = $("#dlgQiblaBtn");
  if (!dlgBtn || $("#modalRoot").hidden) return;
  const summary = formatQiblaBearingSummary(
    state.coords.lat,
    state.coords.lng,
    state.location && state.location.source ? state.location.source : "default"
  );
  const dlgArrow = $("#dlgQiblaArrow");
  const dlgCard = $("#dlgQiblaCardinal");
  if (dlgArrow) {
    dlgArrow.style.transform = `rotate(${summary.bearing.toFixed(1)}deg)`;
    dlgArrow.dataset.bearing = summary.bearing.toFixed(1);
  }
  if (dlgCard) {
    dlgCard.textContent = summary.cardinal;
  }
  dlgBtn.setAttribute("aria-label", `بوصلة اتجاه القبلة (${summary.cardinal}) — فتح البوصلة`);
}

// @stitch-chunk-end

// @stitch-chunk:16
function bindModalQiblaLauncher(container = $("#dlgBody")) {
  const btn = (container && $(".qibla-launch-btn", container)) || $("#dlgQiblaBtn");
  if (btn) {
    btn.onclick = () => openQiblaDialog({ triggerEl: btn });
  }
}

function openQiblaDialog({ triggerEl = null } = {}) {
  resetSharedModalState("qiblaDialogOpen");

  const bearing = computeQiblaBearing(state.coords.lat, state.coords.lng);
  const cardinal = getArabicCardinalDirection(bearing);
  const degText = formatQiblaDegreeText(bearing);
  qiblaRuntime.bearing = bearing;
  qiblaRuntime.manualHeading = 0;
  qiblaRuntime.manualInteracted = false;
  qiblaRuntime.wasAligned = false;

  $("#dlgTitle").textContent = "بوصلة اتجاه القبلة";
  $("#dlgBody").innerHTML = `<div class="qibla-shell" id="qiblaDialogShell">
<div class="qibla-compass-wrap" id="qiblaCompassWrap" data-mode="static">
<div class="qibla-svg-stage">
<svg class="qibla-compass-svg" id="qiblaCompassSvg" viewBox="0 0 300 300" role="img" aria-label="بوصلة اتجاه القبلة بزاوية ${degText} ${cardinal}">
<circle class="qibla-ring-outer" cx="150" cy="150" r="104"/>
<circle class="qibla-ring-inner" cx="150" cy="150" r="66"/>
<g class="qibla-dial-group" id="qiblaDialGroup" data-heading="0.0" transform="rotate(0 150 150)">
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
<span class="qibla-metric-label">اتجاه القبلة</span>
<span class="qibla-degree-val" id="qiblaDegreeVal" data-bearing-exact="${bearing.toFixed(2)}">${degText}</span>
<span class="qibla-cardinal-val" id="qiblaCardinalVal">${cardinal}</span>
</div>
<div class="qibla-metric-card is-heading">
<span class="qibla-metric-label">اتجاهك الحالي</span>
<span class="qibla-heading-val" id="qiblaHeadingVal" data-heading-exact="0.00">0.0°</span>
<span class="qibla-heading-cardinal" id="qiblaHeadingCardinal">الشمال</span>
</div>
</div>
<div class="qibla-status-row">
<span class="qibla-align-pill" id="qiblaModePill" role="status" aria-live="polite">اتجاه ثابت بالنسبة للشمال</span>
</div>
<div class="qibla-manual-ctrl" id="qiblaManualCtrl">
<div class="qibla-manual-head">
<label class="qibla-manual-label" for="qiblaManualSlider">تدوير يدوي للبوصلة</label>
<button type="button" class="qibla-manual-reset sl" id="qiblaManualResetBtn">الشمال 0°</button>
</div>
<input type="range" class="qibla-manual-slider" id="qiblaManualSlider" min="0" max="359" step="1" value="0" aria-label="تدوير زاوية الاتجاه الحالي يدوياً">
</div>
</div>
<div class="qibla-notice" id="qiblaNoticeBox" role="status" hidden>${ic("info", "s18")}<span id="qiblaNoticeText"></span></div>
<button type="button" class="btn sl qibla-sensor-btn" id="qiblaEnableSensorBtn" hidden>${ic("explore", "s18")}<span>تفعيل البوصلة الحية</span></button>
<div class="qibla-loc-card" id="qiblaLocCard">
<div class="qibla-loc-top">
<div class="qibla-loc-info">
<span class="qibla-loc-name" id="qiblaLocName"></span>
<div class="qibla-loc-meta"><span class="pop-badge" id="qiblaLocSourceBadge"></span><span class="loc-coords-ltr" id="qiblaLocCoords" dir="ltr"></span></div>
</div>
${ic("location_on", "s20")}
</div>
<button type="button" class="btn tonal sl qibla-gps-btn" id="qiblaGpsBtn">${ic("my_location", "s18")}<span id="qiblaGpsLabel">تحديث الموقع عبر GPS</span></button>
</div>
</div>`;

  refreshQiblaLocationUI();

  const enableBtn = $("#qiblaEnableSensorBtn");
  if (enableBtn) enableBtn.onclick = () => requestIosQiblaPermission();
  const gpsBtn = $("#qiblaGpsBtn");
  if (gpsBtn) gpsBtn.onclick = () => requestGPS(true, { triggerEl: gpsBtn });
  const manualSlider = $("#qiblaManualSlider");
  if (manualSlider) {
    manualSlider.oninput = () => {
      qiblaRuntime.manualHeading = normalizeAngle(Number(manualSlider.value));
      qiblaRuntime.manualInteracted = true;
      updateQiblaCompassVisuals();
    };
  }
  const manualReset = $("#qiblaManualResetBtn");
  if (manualReset) {
    manualReset.onclick = () => {
      qiblaRuntime.manualHeading = 0;
      qiblaRuntime.manualInteracted = false;
      if (manualSlider) manualSlider.value = "0";
      setQiblaSensorMode(qiblaRuntime.mode, $("#qiblaNoticeText")?.textContent || "");
    };
  }

  showModal(triggerEl);
  startQiblaSensor();
}

if ($("#qiblaBtn")) {
  $("#qiblaBtn").onclick = () => openQiblaDialog({ triggerEl: $("#qiblaBtn") });
}

/* ARIA Dialog Controller (shared by #modalRoot, #catModalRoot, and #tasbihModalRoot) */
// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  normalizeAngle,
  shortestAngleDelta,
  computeQiblaBearing,
  getArabicCardinalDirection,
  formatQiblaDegreeText,
  formatQiblaBearingSummary,
  getScreenOrientationAngle,
  extractCompassHeading,
  smoothHeadingAngle,
  isQiblaAligned,
  needsIosOrientationPermission,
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
  syncQiblaInlineUI,
  bindModalQiblaLauncher,
  openQiblaDialog,
});

export {
  QIBLA_ALIGNMENT_THRESHOLD_DEG,
  QIBLA_SENSOR_TIMEOUT_MS,
  ARABIC_CARDINAL_DIRECTIONS,
  normalizeAngle,
  shortestAngleDelta,
  computeQiblaBearing,
  getArabicCardinalDirection,
  formatQiblaDegreeText,
  formatQiblaBearingSummary,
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
  syncQiblaInlineUI,
  bindModalQiblaLauncher,
  openQiblaDialog
};
// @stitch-module-footer-end
