import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./helpers/test_env.js";
import {
  QIBLA_ALIGNMENT_THRESHOLD_DEG,
  ARABIC_CARDINAL_DIRECTIONS,
  normalizeAngle,
  shortestAngleDelta,
  computeQiblaBearing,
  getArabicCardinalDirection,
  formatQiblaDegreeText,
  extractCompassHeading,
  smoothHeadingAngle,
  isQiblaAligned,
  needsIosOrientationPermission,
} from "../js/qibla.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const MAIN_JS_PATH = path.join(ROOT, "js", "main.js");
const QIBLA_JS_PATH = path.join(ROOT, "js", "qibla.js");
const LOCATION_HUB_JS_PATH = path.join(ROOT, "js", "location-hub.js");
const SW_PATH = path.join(ROOT, "sw.js");

function loadQiblaHelpersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const mainJs = fs.readFileSync(MAIN_JS_PATH, "utf8");
  const qiblaJs = fs.readFileSync(QIBLA_JS_PATH, "utf8");
  const locHubJs = fs.readFileSync(LOCATION_HUB_JS_PATH, "utf8");
  return {
    QIBLA_ALIGNMENT_THRESHOLD_DEG,
    ARABIC_CARDINAL_DIRECTIONS,
    normalizeAngle,
    shortestAngleDelta,
    computeQiblaBearing,
    getArabicCardinalDirection,
    formatQiblaDegreeText,
    extractCompassHeading,
    smoothHeadingAngle,
    isQiblaAligned,
    needsIosOrientationPermission,
    html,
    mainJs,
    qiblaJs,
    locHubJs,
  };
}

test("computeQiblaBearing matches standard geodesic reference bearings within 1 degree", () => {
  const { computeQiblaBearing } = loadQiblaHelpersFromIndexHtml();

  const cases = [
    { name: "Amarah, Iraq", lat: 31.8358, lng: 47.1449, expected: 213.86 },
    { name: "Baghdad, Iraq", lat: 33.3152, lng: 44.3661, expected: 199.78 },
    { name: "London, UK", lat: 51.5074, lng: -0.1278, expected: 118.99 },
    { name: "New York, USA", lat: 40.7128, lng: -74.006, expected: 58.48 },
    { name: "Jakarta, Indonesia", lat: -6.2088, lng: 106.8456, expected: 295.15 },
    { name: "Sydney, Australia", lat: -33.8688, lng: 151.2093, expected: 277.5 },
  ];

  for (const c of cases) {
    const actual = computeQiblaBearing(c.lat, c.lng);
    assert.ok(
      Math.abs(actual - c.expected) <= 1.0,
      `${c.name}: expected ~${c.expected}°, got ${actual.toFixed(2)}°`
    );
  }
});

test("getArabicCardinalDirection maps all 8 compass sectors including 0/360 wraparound", () => {
  const { getArabicCardinalDirection } = loadQiblaHelpersFromIndexHtml();

  assert.equal(getArabicCardinalDirection(0), "الشمال");
  assert.equal(getArabicCardinalDirection(359.9), "الشمال");
  assert.equal(getArabicCardinalDirection(22.4), "الشمال");
  assert.equal(getArabicCardinalDirection(45), "الشمال الشرقي");
  assert.equal(getArabicCardinalDirection(90), "الشرق");
  assert.equal(getArabicCardinalDirection(135), "الجنوب الشرقي");
  assert.equal(getArabicCardinalDirection(180), "الجنوب");
  assert.equal(getArabicCardinalDirection(213.86), "الجنوب الغربي");
  assert.equal(getArabicCardinalDirection(270), "الغرب");
  assert.equal(getArabicCardinalDirection(315), "الشمال الغربي");
});

test("extractCompassHeading supports webkitCompassHeading, alpha with screen orientation, and null fallback", () => {
  const { extractCompassHeading } = loadQiblaHelpersFromIndexHtml();

  // iOS Safari webkitCompassHeading
  assert.equal(extractCompassHeading({ webkitCompassHeading: 142.5 }, 0), 142.5);
  assert.equal(extractCompassHeading({ webkitCompassHeading: 365 }, 90), 5);

  // Android / W3C deviceorientation alpha with screen angle
  assert.equal(extractCompassHeading({ alpha: 90, absolute: true }, 0), 270);
  assert.equal(extractCompassHeading({ alpha: 90, absolute: true }, 90), 0);
  assert.equal(extractCompassHeading({ alpha: 0, absolute: true }, 0), 0);

  // Missing / non-numeric sensor payload
  assert.equal(extractCompassHeading({ alpha: null }, 0), null);
  assert.equal(extractCompassHeading({}, 0), null);
});

test("smoothHeadingAngle and isQiblaAligned handle 0/360 wraparound smoothly", () => {
  const { smoothHeadingAngle, isQiblaAligned } = loadQiblaHelpersFromIndexHtml();

  // Crossing 358 -> 2 should move forward across 0, not backward through 180
  const next = smoothHeadingAngle(358, 2, 0.5);
  assert.equal(next, 0);

  // Crossing 2 -> 358 should move backward across 0
  const prev = smoothHeadingAngle(2, 358, 0.5);
  assert.equal(prev, 0);

  // Alignment within 5 degrees including wraparound
  assert.equal(isQiblaAligned(214, 213.86, 5), true);
  assert.equal(isQiblaAligned(218.86, 213.86, 5), true);
  assert.equal(isQiblaAligned(219.5, 213.86, 5), false);
  assert.equal(isQiblaAligned(358, 2, 5), true);
  assert.equal(isQiblaAligned(350, 2, 5), false);
});

test("index.html wires #qiblaBtn, #ic-explore, and closeModal cleanup hook", () => {
  const { html, mainJs } = loadQiblaHelpersFromIndexHtml();

  assert.ok(html.includes('id="ic-explore"'), "Missing #ic-explore SVG symbol");
  assert.ok(html.includes('id="qiblaBtn"'), "Missing #qiblaBtn in .bar-actions");
  assert.ok(mainJs.includes("stopQiblaCompass"), "Missing stopQiblaCompass cleanup call");

  const closeModalIdx = mainJs.indexOf("function closeModal()");
  assert.ok(closeModalIdx !== -1, "Could not locate closeModal()");
  const closeModalSlice = mainJs.slice(closeModalIdx, closeModalIdx + 350);
  assert.ok(closeModalSlice.includes("resetSharedModalState()"), "closeModal() must call resetSharedModalState()");

  const resetStateIdx = mainJs.indexOf("function resetSharedModalState(");
  assert.ok(resetStateIdx !== -1, "Could not locate resetSharedModalState()");
  const resetStateSlice = mainJs.slice(resetStateIdx, resetStateIdx + 600);
  assert.ok(resetStateSlice.includes("cancelModalRequest()"), "resetSharedModalState() must call cancelModalRequest()");

  const cancelReqIdx = mainJs.indexOf("function cancelModalRequest()");
  assert.ok(cancelReqIdx !== -1, "Could not locate cancelModalRequest()");
  const cancelReqSlice = mainJs.slice(cancelReqIdx, cancelReqIdx + 300);
  assert.ok(cancelReqSlice.includes("stopQiblaCompass"), "cancelModalRequest() must call stopQiblaCompass()");
});

test("resetSharedModalState resets activeModal, dialog flags, pending requests, actions, and reader-sheet class", async () => {
  const { state, lazyHooks } = await import("../js/state.js");
  const { resetSharedModalState } = await import("../js/main.js");

  let compassStopped = 0;
  let nominatimCancelled = 0;
  const modalRootClasses = new Set(["is-reader-sheet", "other-class"]);
  const prevStop = lazyHooks.stopQiblaCompass;
  const prevCancelNom = lazyHooks.cancelPendingNominatimSearch;
  const prevDoc = globalThis.document;

  lazyHooks.stopQiblaCompass = () => { compassStopped += 1; };
  lazyHooks.cancelPendingNominatimSearch = () => { nominatimCancelled += 1; };
  globalThis.document = {
    querySelector(sel) {
      if (sel === "#modalRoot") {
        return { classList: { remove(cls) { modalRootClasses.delete(cls); } } };
      }
      return null;
    },
    querySelectorAll: () => [],
  };

  try {
    Object.assign(state, {
      activeModal: { itemId: 42 },
      locationDialogOpen: true,
      calcDialogOpen: true,
      qiblaDialogOpen: true,
      hijriDialogOpen: true,
    });

    resetSharedModalState("qiblaDialogOpen");
    assert.equal(state.activeModal, null);
    assert.equal(state.locationDialogOpen, false);
    assert.equal(state.calcDialogOpen, false);
    assert.equal(state.qiblaDialogOpen, true);
    assert.equal(state.hijriDialogOpen, false);
    assert.equal(compassStopped, 1);
    assert.equal(nominatimCancelled, 1);
    assert.equal(modalRootClasses.has("is-reader-sheet"), false);
    assert.equal(modalRootClasses.has("other-class"), true);

    // Calling with no argument clears all four dialog flags
    state.activeModal = { itemId: 99 };
    resetSharedModalState();
    assert.equal(state.activeModal, null);
    assert.equal(state.locationDialogOpen, false);
    assert.equal(state.calcDialogOpen, false);
    assert.equal(state.qiblaDialogOpen, false);
    assert.equal(state.hijriDialogOpen, false);
  } finally {
    lazyHooks.stopQiblaCompass = prevStop;
    lazyHooks.cancelPendingNominatimSearch = prevCancelNom;
    globalThis.document = prevDoc;
  }
});

test("openQiblaDialog renders #qiblaNoticeBox before #qiblaEnableSensorBtn and routes manual GPS failures to location modal", () => {
  const { mainJs, qiblaJs, locHubJs } = loadQiblaHelpersFromIndexHtml();

  const dialogIdx = qiblaJs.indexOf("function openQiblaDialog(");
  assert.ok(dialogIdx !== -1, "Could not locate openQiblaDialog()");
  const dialogSlice = qiblaJs.slice(dialogIdx, dialogIdx + 5500);
  const noticeIdx = dialogSlice.indexOf('id="qiblaNoticeBox"');
  const sensorBtnIdx = dialogSlice.indexOf('id="qiblaEnableSensorBtn"');
  assert.ok(noticeIdx !== -1 && sensorBtnIdx !== -1, "Missing #qiblaNoticeBox or #qiblaEnableSensorBtn in openQiblaDialog");
  assert.ok(noticeIdx < sensorBtnIdx, "#qiblaNoticeBox must render above #qiblaEnableSensorBtn");
  assert.ok(
    dialogSlice.includes("gpsBtn.onclick = () => requestGPS(true, { triggerEl: gpsBtn });"),
    "#qiblaGpsBtn must pass triggerEl to requestGPS(true)"
  );

  const reqGpsIdx = locHubJs.indexOf("function requestGPS(");
  assert.ok(reqGpsIdx !== -1, "Could not locate requestGPS()");
  const reqGpsSlice = locHubJs.slice(reqGpsIdx, reqGpsIdx + 3500);
  assert.ok(
    reqGpsSlice.includes("else if (manual && !fromDialog)") &&
      reqGpsSlice.includes("openLocationModal(options.triggerEl || null)") &&
      reqGpsSlice.includes("showLocationDialogGpsError(msg)"),
    "Manual non-dialog GPS failures must open the location modal and display #locGpsError"
  );
  assert.ok(
    mainJs.includes("locBannerGpsBtnEl.onclick = () =>") && mainJs.includes("requestGPS(true, { triggerEl: locBannerGpsBtnEl })"),
    "#locBannerGpsBtn must pass triggerEl to requestGPS(true)"
  );
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v21 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 21, `Expected CACHE_NAME >= v21, got v${m[1]}`);
});
