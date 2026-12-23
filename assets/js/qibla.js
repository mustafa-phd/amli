// Lazy ES module: qibla
import AstroEngine from "./astro-engine.js";
import {
  $,
  coreHooks,
  lazyHooks,
  state,
  isValidCoords,
  ic,
  announceStatus,
  isIosDevice,
  isIosSafariBrowser
} from "./state.js";

/* World Magnetic Model WMM2025 (NOAA/NCEI + BGS), epoch 2025.0, valid 2025–2030. */
const WMM_EPOCH = 2025.0;
// [n, m, g, h, gDot, hDot]  (nT, nT/yr)
const WMM = [[1,0,-29351.8,0,12,0],[1,1,-1410.8,4545.4,9.7,-21.5],[2,0,-2556.6,0,-11.6,0],[2,1,2951.1,-3133.6,-5.2,-27.7],[2,2,1649.3,-815.1,-8,-12.1],[3,0,1361,0,-1.3,0],[3,1,-2404.1,-56.6,-4.2,4],[3,2,1243.8,237.5,0.4,-0.3],[3,3,453.6,-549.5,-15.6,-4.1],[4,0,895,0,-1.6,0],[4,1,799.5,278.6,-2.4,-1.1],[4,2,55.7,-133.9,-6,4.1],[4,3,-281.1,212,5.6,1.6],[4,4,12.1,-375.6,-7,-4.4],[5,0,-233.2,0,0.6,0],[5,1,368.9,45.4,1.4,-0.5],[5,2,187.2,220.2,0,2.2],[5,3,-138.7,-122.9,0.6,0.4],[5,4,-142,43,2.2,1.7],[5,5,20.9,106.1,0.9,1.9],[6,0,64.4,0,-0.2,0],[6,1,63.8,-18.4,-0.4,0.3],[6,2,76.9,16.8,0.9,-1.6],[6,3,-115.7,48.8,1.2,-0.4],[6,4,-40.9,-59.8,-0.9,0.9],[6,5,14.9,10.9,0.3,0.7],[6,6,-60.7,72.7,0.9,0.9],[7,0,79.5,0,-0,0],[7,1,-77,-48.9,-0.1,0.6],[7,2,-8.8,-14.4,-0.1,0.5],[7,3,59.3,-1,0.5,-0.8],[7,4,15.8,23.4,-0.1,0],[7,5,2.5,-7.4,-0.8,-1],[7,6,-11.1,-25.1,-0.8,0.6],[7,7,14.2,-2.3,0.8,-0.2],[8,0,23.2,0,-0.1,0],[8,1,10.8,7.1,0.2,-0.2],[8,2,-17.5,-12.6,0,0.5],[8,3,2,11.4,0.5,-0.4],[8,4,-21.7,-9.7,-0.1,0.4],[8,5,16.9,12.7,0.3,-0.5],[8,6,15,0.7,0.2,-0.6],[8,7,-16.8,-5.2,-0,0.3],[8,8,0.9,3.9,0.2,0.2],[9,0,4.6,0,-0,0],[9,1,7.8,-24.8,-0.1,-0.3],[9,2,3,12.2,0.1,0.3],[9,3,-0.2,8.3,0.3,-0.3],[9,4,-2.5,-3.3,-0.3,0.3],[9,5,-13.1,-5.2,0,0.2],[9,6,2.4,7.2,0.3,-0.1],[9,7,8.6,-0.6,-0.1,-0.2],[9,8,-8.7,0.8,0.1,0.4],[9,9,-12.9,10,-0.1,0.1],[10,0,-1.3,0,0.1,0],[10,1,-6.4,3.3,0,0],[10,2,0.2,0,0.1,-0],[10,3,2,2.4,0.1,-0.2],[10,4,-1,5.3,-0,0.1],[10,5,-0.6,-9.1,-0.3,-0.1],[10,6,-0.9,0.4,0,0.1],[10,7,1.5,-4.2,-0.1,0],[10,8,0.9,-3.8,-0.1,-0.1],[10,9,-2.7,0.9,-0,0.2],[10,10,-3.9,-9.1,-0,-0],[11,0,2.9,0,0,0],[11,1,-1.5,0,-0,-0],[11,2,-2.5,2.9,0,0.1],[11,3,2.4,-0.6,0,-0],[11,4,-0.6,0.2,0,0.1],[11,5,-0.1,0.5,-0.1,-0],[11,6,-0.6,-0.3,0,-0],[11,7,-0.1,-1.2,-0,0.1],[11,8,1.1,-1.7,-0.1,-0],[11,9,-1,-2.9,-0.1,0],[11,10,-0.2,-1.8,-0.1,0],[11,11,2.6,-2.3,-0.1,0],[12,0,-2,0,0,0],[12,1,-0.2,-1.3,0,-0],[12,2,0.3,0.7,-0,0],[12,3,1.2,1,-0,-0.1],[12,4,-1.3,-1.4,-0,0.1],[12,5,0.6,-0,-0,-0],[12,6,0.6,0.6,0.1,-0],[12,7,0.5,-0.1,-0,-0],[12,8,-0.1,0.8,0,0],[12,9,-0.4,0.1,0,-0],[12,10,-0.2,-1,-0.1,-0],[12,11,-1.3,0.1,-0,0],[12,12,-0.7,0.2,-0.1,-0.1]];
const WMM_A_KM = 6378.137, WMM_F_INV = 298.257223563, WMM_RE_KM = 6371.2, WMM_RAD = Math.PI / 180;
const WMM_E2 = (2 - 1 / WMM_F_INV) / WMM_F_INV, WMM_N_MAX = 12;

function decimalYear(date) {
  const y = date.getUTCFullYear(), start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
  return y + (date.getTime() - start) / (end - start);
}

function estimateDeclination(lat, lng, date = new Date(), heightKm = 0) {
  const la = Number(lat), lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 89.9) return null;
  const dt = Math.min(Math.max(decimalYear(date) - WMM_EPOCH, 0), 5.5);
  const phi = la * WMM_RAD, lam = lo * WMM_RAD, sp = Math.sin(phi), cp = Math.cos(phi);
  const rc = WMM_A_KM / Math.sqrt(1 - WMM_E2 * sp * sp);
  const p = (rc + heightKm) * cp, z = (rc * (1 - WMM_E2) + heightKm) * sp, r = Math.hypot(p, z);
  const phiG = Math.asin(z / r), theta = Math.PI / 2 - phiG, c = Math.cos(theta), s = Math.sin(theta);

  const P = [], dP = [];
  for (let n = 0; n <= WMM_N_MAX; n++) { P.push(new Float64Array(WMM_N_MAX + 1)); dP.push(new Float64Array(WMM_N_MAX + 1)); }
  P[0][0] = 1;
  for (let n = 1; n <= WMM_N_MAX; n++) {
    for (let m = 0; m <= n; m++) {
      if (n === m) {
        const k = n === 1 ? 1 : Math.sqrt(1 - 0.5 / n);
        P[n][n] = k * s * P[n - 1][n - 1];
        dP[n][n] = k * (s * dP[n - 1][n - 1] + c * P[n - 1][n - 1]);
      } else {
        const a = Math.sqrt(n * n - m * m), b = Math.sqrt((n - 1) * (n - 1) - m * m);
        const p2 = n - 2 >= m ? P[n - 2][m] : 0, d2 = n - 2 >= m ? dP[n - 2][m] : 0;
        P[n][m] = ((2 * n - 1) * c * P[n - 1][m] - b * p2) / a;
        dP[n][m] = ((2 * n - 1) * (c * dP[n - 1][m] - s * P[n - 1][m]) - b * d2) / a;
      }
    }
  }
  let xN = 0, yE = 0, zD = 0;
  const ratio = WMM_RE_KM / r;
  for (const [n, m, g0, h0, gd, hd] of WMM) {
    const rn = Math.pow(ratio, n + 2), g = g0 + dt * gd, h = h0 + dt * hd;
    const cm = Math.cos(m * lam), sm = Math.sin(m * lam), A = g * cm + h * sm;
    xN += rn * A * dP[n][m];
    yE += rn * (m / s) * (g * sm - h * cm) * P[n][m];
    zD -= (n + 1) * rn * A * P[n][m];
  }
  const psi = phiG - phi;
  const x = xN * Math.cos(psi) - zD * Math.sin(psi);
  return Math.atan2(yE, x) / WMM_RAD;
}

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

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const QIBLA_TOP_HORIZ_SQ_MIN = 0.12;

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

function getScreenOrientationAngle() {
  if (
    typeof screen !== "undefined" &&
    screen.orientation &&
    typeof screen.orientation.angle === "number" &&
    Number.isFinite(screen.orientation.angle)
  ) {
    return normalizeAngle(screen.orientation.angle);
  }
  return 0;
}

function isAbsoluteOrientationEvent(event, isAbsoluteStream = false) {
  if (!event || typeof event !== "object") return false;
  if (typeof event.webkitCompassHeading === "number" && Number.isFinite(event.webkitCompassHeading)) {
    return event.webkitCompassHeading >= 0;
  }
  if (event.absolute === true) return true;
  if (isAbsoluteStream && event.absolute !== false) return true;
  return false;
}

function computeTiltCompensatedHeading(alphaDeg, betaDeg, gammaDeg, screenAngle = 0) {
  const alpha = Number(alphaDeg);
  const offset = Number.isFinite(Number(screenAngle)) ? Number(screenAngle) : 0;
  if (!Number.isFinite(alpha)) return null;
  const beta = Number.isFinite(Number(betaDeg)) ? Number(betaDeg) : 0;
  const gamma = Number.isFinite(Number(gammaDeg)) ? Number(gammaDeg) : 0;

  // Intrinsic Z-X'-Y'' rotation matrix R = Rz(alpha) * Rx(beta) * Ry(gamma)
  // transforming device vectors into Earth (East, North, Up) coordinates.
  const a = alpha * DEG_TO_RAD;
  const b = beta * DEG_TO_RAD;
  const g = gamma * DEG_TO_RAD;
  const cA = Math.cos(a), sA = Math.sin(a);
  const cB = Math.cos(b), sB = Math.sin(b);
  const cG = Math.cos(g), sG = Math.sin(g);

  const r11 = cA * cG - sA * sB * sG;
  const r12 = -sA * cB;
  const r13 = cA * sG + sA * sB * cG;

  const r21 = sA * cG + cA * sB * sG;
  const r22 = cA * cB;
  const r23 = sA * sG - cA * sB * cG;

  const screenNormalZ = cB * cG;

  // Screen-top unit vector in device coordinates: (sin(screenAngle), cos(screenAngle), 0)
  const theta = offset * DEG_TO_RAD;
  const sT = Math.sin(theta), cT = Math.cos(theta);
  const topEast = r11 * sT + r12 * cT;
  const topNorth = r21 * sT + r22 * cT;
  const topHorizSq = topEast * topEast + topNorth * topNorth;

  // Back-of-phone unit vector in device coordinates: (0, 0, -1)
  const backEast = -r13;
  const backNorth = -r23;
  const backHorizSq = backEast * backEast + backNorth * backNorth;

  // Use screen-top horizontal projection when screen faces upward and is not near-vertical
  // (immune to sideways roll). Switch to back-of-phone projection when upright or tilted past
  // vertical to avoid 90°/180° gimbal-lock flips near beta = 90°.
  const useTop = screenNormalZ >= 0 && topHorizSq >= QIBLA_TOP_HORIZ_SQ_MIN;
  const east = useTop ? topEast : (backHorizSq >= 1e-6 ? backEast : topEast);
  const north = useTop ? topNorth : (backHorizSq >= 1e-6 ? backNorth : topNorth);
  if (east * east + north * north < 1e-6) {
    return normalizeAngle(360 - alpha + offset);
  }
  return normalizeAngle(Math.atan2(east, north) * RAD_TO_DEG);
}

function extractCompassHeading(event, screenAngle = 0) {
  if (!event || typeof event !== "object") return null;
  if (typeof event.webkitCompassHeading === "number" && Number.isFinite(event.webkitCompassHeading)) {
    if (event.webkitCompassHeading < 0) return null;
    // iOS Safari webkitCompassHeading already compensates for interface orientation;
    // do not double-apply screenAngle.
    return normalizeAngle(event.webkitCompassHeading);
  }
  if (typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
    const beta = typeof event.beta === "number" && Number.isFinite(event.beta) ? event.beta : 0;
    const gamma = typeof event.gamma === "number" && Number.isFinite(event.gamma) ? event.gamma : 0;
    return computeTiltCompensatedHeading(event.alpha, beta, gamma, screenAngle);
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
  if (
    headingDeg === null || headingDeg === undefined || !Number.isFinite(Number(headingDeg)) ||
    qiblaBearing === null || qiblaBearing === undefined || !Number.isFinite(Number(qiblaBearing))
  ) {
    return false;
  }
  return Math.abs(shortestAngleDelta(headingDeg, qiblaBearing)) <= thresholdDeg;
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
  bearing: null,
  declination: 0,
  position: null,
  targetHeading: null,
  smoothedHeading: null,
  wasAligned: false,
  hasAbsolute: false,
  sawRelativeOnly: false,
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
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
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

function getQiblaCalibrationWarning(event) {
  if (event && typeof event.webkitCompassAccuracy === "number" && Number.isFinite(event.webkitCompassAccuracy)) {
    if (event.webkitCompassAccuracy < 0 || event.webkitCompassAccuracy > QIBLA_ACCURACY_WARN_DEG) {
      return QIBLA_CALIBRATION_MAGNETIC_MSG;
    }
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
  qiblaRuntime.sawRelativeOnly = false;
  qiblaRuntime.calibrationWarning = "";
  qiblaRuntime.lastHapticAt = 0;
}

let cachedDialTicksSvg = "";
function buildQiblaDialTicksSvg() {
  if (cachedDialTicksSvg) return cachedDialTicksSvg;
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
  cachedDialTicksSvg = ticks.join("");
  return cachedDialTicksSvg;
}

function hasValidQiblaBearing(bearing = qiblaRuntime.bearing) {
  return typeof bearing === "number" && Number.isFinite(bearing);
}

function getUnresolvedQiblaModeText() {
  return currentQiblaPosition().kind === "resolving"
    ? "جارٍ تحديد الموقع..."
    : "بانتظار تحديد الموقع لحساب القبلة";
}

function syncQiblaModePill(modePill, { mode = qiblaRuntime.mode, warning = Boolean(qiblaRuntime.calibrationWarning), aligned = false } = {}) {
  if (!modePill) return;
  if (!hasValidQiblaBearing()) {
    modePill.textContent = getUnresolvedQiblaModeText();
    modePill.className = "qibla-align-pill";
    return;
  }
  if (mode === "live") {
    modePill.textContent = aligned
      ? "أنت متجه نحو القبلة"
      : (warning ? "يُفضّل معايرة البوصلة (حركة 8)" : "وجّه السهم نحو الكعبة");
    modePill.className = "qibla-align-pill " + (aligned ? "is-aligned" : (warning ? "is-warning" : "is-live"));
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
  const hasBearing = hasValidQiblaBearing(bearing);
  const isLive = qiblaRuntime.mode === "live" && qiblaRuntime.smoothedHeading !== null;
  const activeHeading = isLive ? normalizeAngle(qiblaRuntime.smoothedHeading) : 0;
  const dialAngle = -activeHeading;

  if (wrap) {
    wrap.dataset.hasBearing = hasBearing ? "true" : "false";
  }
  if (pointerGroup) {
    pointerGroup.hidden = !hasBearing;
    if (hasBearing) {
      pointerGroup.setAttribute("transform", `rotate(${bearing.toFixed(2)} 150 150)`);
      pointerGroup.dataset.bearing = bearing.toFixed(1);
    } else {
      pointerGroup.removeAttribute("transform");
      pointerGroup.dataset.bearing = "";
    }
  }
  if (dialGroup) {
    dialGroup.setAttribute("transform", `rotate(${dialAngle.toFixed(2)} 150 150)`);
    dialGroup.dataset.heading = isLive ? activeHeading.toFixed(1) : "";
  }
  if (kaabaMarker && hasBearing) {
    const counterAngle = -(bearing + dialAngle);
    kaabaMarker.setAttribute("transform", `translate(150 36) rotate(${counterAngle.toFixed(2)})`);
  }
  if (kaabaDegLabel) {
    kaabaDegLabel.textContent = hasBearing ? formatQiblaDegreeText(bearing) : "";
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

  const aligned = hasBearing && isLive && isQiblaAligned(activeHeading, bearing, QIBLA_ALIGNMENT_THRESHOLD_DEG);
  if (wrap) wrap.classList.toggle("is-aligned", aligned);

  if (aligned && !qiblaRuntime.wasAligned) {
    vibrateQiblaAligned();
    announceStatus("أنت متجه نحو القبلة");
  }
  qiblaRuntime.wasAligned = aligned;

  syncQiblaModePill(modePill, {
    mode: qiblaRuntime.mode,
    warning: Boolean(qiblaRuntime.calibrationWarning),
    aligned
  });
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
  const dlgBody = $("#dlgBody");
  const showPermissionCta = Boolean(ctaBar && (mode === "ios-permission" || mode === "ios-denied"));
  if (ctaBar) {
    if (showPermissionCta) {
      renderQiblaPermissionFallback(ctaBar, mode === "ios-denied");
    } else {
      ctaBar.innerHTML = "";
      ctaBar.hidden = true;
    }
  }
  if (dlgBody) dlgBody.classList.toggle("dlg-body--flush-bottom", showPermissionCta);
  syncQiblaModePill(modePill, { mode, warning, aligned: false });
  syncQiblaNoticeBox(noticeText, warning || mode === "ios-denied");
  updateQiblaCompassVisuals();
}

function handleQiblaOrientationEvent(event, isAbsoluteStream) {
  if (!qiblaRuntime.active || !state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  const isAbs = isAbsoluteOrientationEvent(event, isAbsoluteStream);
  if (!isAbs) {
    // Never rotate the Qibla compass using relative (non-compass) orientation events,
    // because alpha=0 is an arbitrary startup direction and points the Kaaba behind/left/right.
    if (!qiblaRuntime.hasAbsolute && event && typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
      qiblaRuntime.sawRelativeOnly = true;
    }
    return;
  }
  qiblaRuntime.hasAbsolute = true;
  qiblaRuntime.sawRelativeOnly = false;

  const heading = extractCompassHeading(event, qiblaRuntime.screenAngle);
  if (heading === null) return;

  const calWarning = getQiblaCalibrationWarning(event);
  const calChanged = calWarning !== qiblaRuntime.calibrationWarning;
  qiblaRuntime.calibrationWarning = calWarning;

  if (qiblaRuntime.sensorTimeoutId !== null) {
    clearTimeout(qiblaRuntime.sensorTimeoutId);
    qiblaRuntime.sensorTimeoutId = null;
  }
  // Phones report MAGNETIC heading; qibla bearing is relative to TRUE north.
  qiblaRuntime.targetHeading = normalizeAngle(heading + (qiblaRuntime.declination || 0));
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
    typeof screen.orientation?.addEventListener === "function"
  ) {
    screen.orientation.addEventListener("change", qiblaRuntime.onScreenChange);
  }

  setQiblaSensorMode("waiting", "");
  qiblaRuntime.sensorTimeoutId = setTimeout(() => {
    qiblaRuntime.sensorTimeoutId = null;
    if (!qiblaRuntime.active || qiblaRuntime.mode === "live") return;
    if (qiblaRuntime.sawRelativeOnly) {
      setQiblaSensorMode("static", QIBLA_CALIBRATION_RELATIVE_MSG, { warning: true });
      return;
    }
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
  const isDenied = Boolean(outcome && outcome.ok && outcome.result === "denied");
  if (isDenied || fromPromptButton) {
    setQiblaSensorMode("ios-denied", deniedRecoveryMsg, { warning: true });
    if (isDenied && fromPromptButton) {
      announceStatus("تم رفض إذن مستشعر الاتجاه. راجع خطوات إعادة التفعيل أو استخدم الاتجاه الثابت");
    }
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

/* ── Position used by the compass ───────────────────────────────────────────────
 * The saved location can come from IP geolocation (often hundreds of km off in Iraq, which moves the
 * qibla by ~12°: Baghdad 199.8° vs Al-Amarah 213.9°). The compass therefore prefers a fresh GPS fix.
 * The saved location is never modified from here. */
function currentQiblaPosition() {
  if (qiblaRuntime.position) return qiblaRuntime.position;
  const hasCoords = Boolean(state.coords && isValidCoords(state.coords.lat, state.coords.lng));
  if (!hasCoords) {
    return { lat: null, lng: null, kind: state.locationStatus === "resolving" ? "resolving" : "unset" };
  }
  return { lat: state.coords.lat, lng: state.coords.lng, kind: "saved" };
}

function acquireGpsForQibla() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(fix => {
    if (!document.getElementById("qiblaDialogShell")) return; // dialog closed meanwhile
    const lat = fix.coords.latitude, lng = fix.coords.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    qiblaRuntime.position = { lat, lng, kind: "gps" };
    refreshQiblaLocationUI();
  }, () => { /* denied/unavailable: keep the saved location */ },
  { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}

function refreshQiblaLocationUI() {
  const pos = currentQiblaPosition();
  const hasCoords = isValidCoords(pos.lat, pos.lng);
  const bearing = hasCoords ? computeQiblaBearing(pos.lat, pos.lng) : null;
  const cardinal = hasCoords ? getArabicCardinalDirection(bearing) : "";
  qiblaRuntime.bearing = bearing;
  qiblaRuntime.declination = hasCoords ? (estimateDeclination(pos.lat, pos.lng) ?? 0) : 0;

  const degEl = $("#qiblaDegreeVal");
  const cardEl = $("#qiblaCardinalVal");
  const svgEl = $("#qiblaCompassSvg");
  const pickLocBtn = $("#qiblaPickLocBtn");

  if (degEl) {
    if (pos.kind === "resolving") {
      degEl.setAttribute("data-sk", "");
      degEl.setAttribute("aria-hidden", "true");
      degEl.textContent = "\u00A0";
      degEl.dataset.bearingExact = "";
    } else {
      degEl.removeAttribute("data-sk");
      degEl.removeAttribute("aria-hidden");
      degEl.textContent = hasCoords ? formatQiblaDegreeText(bearing) : "--°";
      degEl.dataset.bearingExact = hasCoords ? bearing.toFixed(2) : "";
    }
  }
  if (cardEl) {
    if (pos.kind === "resolving") {
      cardEl.setAttribute("data-sk", "");
      cardEl.setAttribute("aria-hidden", "true");
      cardEl.textContent = "\u00A0";
    } else {
      cardEl.removeAttribute("data-sk");
      cardEl.removeAttribute("aria-hidden");
      cardEl.textContent = hasCoords ? cardinal : "غير محدد";
    }
  }
  if (svgEl) {
    svgEl.setAttribute(
      "aria-label",
      hasCoords
        ? `بوصلة اتجاه القبلة بزاوية ${formatQiblaDegreeText(bearing)} ${cardinal}`
        : "بوصلة اتجاه القبلة — بانتظار تحديد الموقع"
    );
  }
  if (pickLocBtn) {
    pickLocBtn.hidden = pos.kind !== "unset";
  }

  updateQiblaCompassVisuals();
}

function openQiblaDialog({ triggerEl = null, permissionPromise = null } = {}) {
  coreHooks.resetSharedModalState("qiblaDialogOpen");

  qiblaRuntime.position = null;
  const startPos = currentQiblaPosition();
  const hasCoords = isValidCoords(startPos.lat, startPos.lng);
  const resolving = startPos.kind === "resolving";
  const bearing = hasCoords ? computeQiblaBearing(startPos.lat, startPos.lng) : null;
  const cardinal = hasCoords ? getArabicCardinalDirection(bearing) : "غير محدد";
  const degText = hasCoords ? formatQiblaDegreeText(bearing) : "--°";
  const initialModePill = hasCoords ? "اتجاه ثابت بالنسبة للشمال" : getUnresolvedQiblaModeText();
  const initialSvgLabel = hasCoords
    ? `بوصلة اتجاه القبلة بزاوية ${degText} ${cardinal}`
    : "بوصلة اتجاه القبلة — بانتظار تحديد الموقع";
  qiblaRuntime.bearing = bearing;
  qiblaRuntime.declination = hasCoords ? (estimateDeclination(startPos.lat, startPos.lng) ?? 0) : 0;
  qiblaRuntime.wasAligned = false;

  $("#dlgTitle").textContent = "بوصلة اتجاه القبلة";
  $("#dlgBody").innerHTML = `<div class="qibla-shell" id="qiblaDialogShell">
<div class="qibla-compass-wrap" id="qiblaCompassWrap" data-mode="static" data-has-bearing="${hasCoords ? "true" : "false"}">
<div class="qibla-svg-stage">
<svg class="qibla-compass-svg" id="qiblaCompassSvg" viewBox="0 0 300 300" role="img" aria-label="${initialSvgLabel}">
<circle class="qibla-ring-outer" cx="150" cy="150" r="104"/>
<circle class="qibla-ring-inner" cx="150" cy="150" r="66"/>
<g class="qibla-dial-group" id="qiblaDialGroup" data-heading="" transform="rotate(0 150 150)">
${buildQiblaDialTicksSvg()}
<text class="qibla-cardinal qibla-cardinal-n" x="150" y="78">شمال</text>
<text class="qibla-cardinal" x="222" y="150">شرق</text>
<text class="qibla-cardinal" x="150" y="222">جنوب</text>
<text class="qibla-cardinal" x="78" y="150">غرب</text>
<g class="qibla-pointer-group" id="qiblaPointerGroup" data-bearing="${hasCoords ? bearing.toFixed(1) : ""}"${hasCoords ? ` transform="rotate(${bearing.toFixed(2)} 150 150)"` : " hidden"}>
<line class="qibla-bearing-ray" x1="150" y1="150" x2="150" y2="52"/>
<g class="qibla-kaaba-marker" id="qiblaKaabaMarker" transform="translate(150 36) rotate(${hasCoords ? (-bearing).toFixed(2) : "0.00"})">
<rect class="qibla-kaaba-pill" x="-23" y="-28" width="46" height="15" rx="7.5"/>
<text class="qibla-kaaba-deg" id="qiblaKaabaDegLabel" x="0" y="-20">${hasCoords ? degText : ""}</text>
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
<span class="qibla-degree-val${resolving ? " sk-w1" : ""}" id="qiblaDegreeVal" data-bearing-exact="${hasCoords ? bearing.toFixed(2) : ""}"${resolving ? ' data-sk aria-hidden="true"' : ""}>${resolving ? "&nbsp;" : degText}</span>
<span class="qibla-cardinal-val${resolving ? " sk-w2" : ""}" id="qiblaCardinalVal"${resolving ? ' data-sk aria-hidden="true"' : ""}>${resolving ? "&nbsp;" : cardinal}</span>
</div>
<div class="qibla-metric-card is-heading" id="qiblaHeadingCard" hidden>
<span class="qibla-metric-label">اتجاهك الحالي</span>
<span class="qibla-heading-val" id="qiblaHeadingVal" data-heading-exact="">--</span>
<span class="qibla-heading-cardinal" id="qiblaHeadingCardinal"></span>
</div>
</div>
<div class="qibla-status-row">
<span class="qibla-align-pill" id="qiblaModePill" role="status" aria-live="polite">${initialModePill}</span>
</div>
<button type="button" class="btn tonal sl qibla-pick-loc-btn" id="qiblaPickLocBtn"${startPos.kind === "unset" ? "" : " hidden"}>${ic("location_on", "s18")}<span>اختيار المدينة</span></button>
</div>
<div class="qibla-notice" id="qiblaNoticeBox" role="status" hidden>${ic("info", "s18")}<span id="qiblaNoticeText"></span></div>
<div class="qibla-cta-bar" id="qiblaCtaBar" hidden></div>
</div>`;

  const pickLocBtn = $("#qiblaPickLocBtn");
  if (pickLocBtn) {
    pickLocBtn.onclick = () => coreHooks.openLocationModal?.(pickLocBtn);
  }

  refreshQiblaLocationUI();

  coreHooks.showModal(triggerEl);
  startQiblaSensor(permissionPromise);
  acquireGpsForQibla();
}

const qiblaBtn = $("#qiblaBtn");
if (qiblaBtn) {
  qiblaBtn.onclick = () => openQiblaDialog({ triggerEl: qiblaBtn });
}

Object.assign(lazyHooks, {
  stopQiblaCompass,
  refreshQiblaLocationUI
});

export {
  computeQiblaBearing,
  extractCompassHeading,
  isAbsoluteOrientationEvent,
  smoothHeadingAngle,
  isQiblaAligned,
  openQiblaDialog
};
