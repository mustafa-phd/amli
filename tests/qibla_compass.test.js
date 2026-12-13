import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import AstroEngine from "../src/astro-engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SW_PATH = path.join(ROOT, "sw.js");

function loadQiblaHelpersFromIndexHtml(sandboxOverrides = {}) {
  const html = loadAppSources().combined;

  const startMarker = "/* Interactive Qibla Compass Helpers, Dialog & Orientation Lifecycle */";
  const endMarker = "const qiblaRuntime = {";
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate Qibla helper block in index.html");

  const sandbox = {
    window: {},
    self: {},
    globalThis: {},
    AstroEngine,
    moduleExports: null,
    ...sandboxOverrides,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const code = [
    html.slice(startIdx, endIdx),
    `moduleExports = {
      QIBLA_ALIGNMENT_THRESHOLD_DEG,
      ARABIC_CARDINAL_DIRECTIONS,
      normalizeAngle,
      shortestAngleDelta,
      computeQiblaBearing,
      getArabicCardinalDirection,
      formatQiblaDegreeText,
      getScreenOrientationAngle,
      extractCompassHeading,
      smoothHeadingAngle,
      isQiblaAligned,
      needsIosOrientationPermission
    };`,
  ].join("\n");

  vm.runInNewContext(code, sandbox);
  return { ...sandbox.moduleExports, html, sandbox };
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
  const { html } = loadQiblaHelpersFromIndexHtml();

  assert.ok(html.includes('id="ic-explore"'), "Missing #ic-explore SVG symbol");
  assert.ok(html.includes('id="qiblaBtn"'), "Missing #qiblaBtn in .bar-actions");
  assert.ok(html.includes("stopQiblaCompass()"), "Missing stopQiblaCompass() cleanup call");

  const closeModalIdx = html.indexOf("function closeModal()");
  assert.ok(closeModalIdx !== -1, "Could not locate closeModal()");
  const closeModalSlice = html.slice(closeModalIdx, closeModalIdx + 300);
  assert.ok(
    closeModalSlice.includes("resetSharedModalState()"),
    "closeModal() must call resetSharedModalState()"
  );

  const resetStateIdx = html.indexOf("function resetSharedModalState(");
  assert.ok(resetStateIdx !== -1, "Could not locate resetSharedModalState()");
  const resetStateSlice = html.slice(resetStateIdx, resetStateIdx + 600);
  assert.ok(
    resetStateSlice.includes("cancelModalRequest()"),
    "resetSharedModalState() must call cancelModalRequest()"
  );

  const cancelReqIdx = html.indexOf("function cancelModalRequest()");
  assert.ok(cancelReqIdx !== -1, "Could not locate cancelModalRequest()");
  const cancelReqSlice = html.slice(cancelReqIdx, cancelReqIdx + 300);
  assert.ok(
    cancelReqSlice.includes("stopQiblaCompass()"),
    "cancelModalRequest() must call stopQiblaCompass()"
  );
});

test("resetSharedModalState resets activeModal, dialog flags, and pending requests", () => {
  const { html } = loadQiblaHelpersFromIndexHtml();

  const startMarker = "function cancelModalRequest(";
  const endMarker = "function getRequiredDetailBuckets(";
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate resetSharedModalState block");

  let aborted = 0;
  let compassStopped = 0;
  let nominatimCancelled = 0;

  const runSandbox = (overrides = {}) => {
    const ctx = {
      sharedRefs: { activeCalcHubGuard: null, modalRequestToken: 0, modalAbortController: null },
      state: {
        activeModal: { itemId: 42 },
        locationDialogOpen: true,
        calcDialogOpen: true,
        qiblaDialogOpen: true,
        hijriDialogOpen: true,
      },
      stopQiblaCompass() {
        compassStopped += 1;
      },
      cancelPendingNominatimSearch() {
        nominatimCancelled += 1;
      },
      ...overrides,
    };
    vm.runInNewContext(
      `${html.slice(startIdx, endIdx)}
      this.__api = {
        resetSharedModalState,
        setAbortController(ctrl) { sharedRefs.modalAbortController = ctrl; },
        getAbortController() { return sharedRefs.modalAbortController; },
        getToken() { return sharedRefs.modalRequestToken; },
      };`,
      ctx
    );
    return ctx;
  };

  aborted = 0;
  compassStopped = 0;
  nominatimCancelled = 0;

  const ctx = runSandbox();
  ctx.__api.setAbortController({ abort() { aborted += 1; } });

  ctx.__api.resetSharedModalState("qiblaDialogOpen");
  assert.equal(ctx.state.activeModal, null);
  assert.equal(ctx.state.locationDialogOpen, false);
  assert.equal(ctx.state.calcDialogOpen, false);
  assert.equal(ctx.state.qiblaDialogOpen, true);
  assert.equal(ctx.state.hijriDialogOpen, false);
  assert.equal(aborted, 1);
  assert.equal(ctx.__api.getAbortController(), null);
  assert.equal(ctx.__api.getToken(), 1);
  assert.equal(compassStopped, 1);
  assert.equal(nominatimCancelled, 1);

  // Calling with no argument clears all four dialog flags
  ctx.state.activeModal = { itemId: 99 };
  ctx.__api.resetSharedModalState();
  assert.equal(ctx.state.activeModal, null);
  assert.equal(ctx.state.locationDialogOpen, false);
  assert.equal(ctx.state.calcDialogOpen, false);
  assert.equal(ctx.state.qiblaDialogOpen, false);
  assert.equal(ctx.state.hijriDialogOpen, false);

  // Isolated harness safety when optional helpers are absent
  const minimalCtx = runSandbox({
    cancelPendingNominatimSearch: undefined,
  });
  minimalCtx.__api.resetSharedModalState("hijriDialogOpen");
  assert.equal(minimalCtx.state.activeModal, null);
  assert.equal(minimalCtx.state.hijriDialogOpen, true);
  assert.equal(minimalCtx.state.locationDialogOpen, false);
  assert.equal(minimalCtx.state.calcDialogOpen, false);
  assert.equal(minimalCtx.state.qiblaDialogOpen, false);
});

test("openQiblaDialog renders #qiblaNoticeBox before #qiblaEnableSensorBtn and omits manual rotation and location card", () => {
  const { html } = loadQiblaHelpersFromIndexHtml();

  const dialogIdx = html.indexOf("function openQiblaDialog(");
  assert.ok(dialogIdx !== -1, "Could not locate openQiblaDialog()");
  const dialogSlice = html.slice(dialogIdx, dialogIdx + 5500);
  const noticeIdx = dialogSlice.indexOf('id="qiblaNoticeBox"');
  const sensorBtnIdx = dialogSlice.indexOf('id="qiblaEnableSensorBtn"');
  assert.ok(noticeIdx !== -1 && sensorBtnIdx !== -1, "Missing #qiblaNoticeBox or #qiblaEnableSensorBtn in openQiblaDialog");
  assert.ok(noticeIdx < sensorBtnIdx, "#qiblaNoticeBox must render above #qiblaEnableSensorBtn");

  // Phase 5: manual rotation and coordinates/location section must be removed from Qibla modal
  for (const removedId of [
    "qiblaManualCtrl",
    "qiblaManualSlider",
    "qiblaManualResetBtn",
    "qiblaLocCard",
    "qiblaLocName",
    "qiblaLocSourceBadge",
    "qiblaLocCoords",
    "qiblaGpsBtn",
  ]) {
    assert.equal(
      dialogSlice.includes(`id="${removedId}"`),
      false,
      `openQiblaDialog must not render removed #${removedId}`
    );
  }

  const fallbackIdx = html.indexOf("function handleGpsUnavailableWithIpFallback(");
  assert.ok(fallbackIdx !== -1, "Could not locate handleGpsUnavailableWithIpFallback()");
  const fallbackSlice = html.slice(fallbackIdx, fallbackIdx + 2000);
  assert.ok(
    fallbackSlice.includes("else if (manual && !fromDialog)") &&
      fallbackSlice.includes("openLocationModal(options.triggerEl || null)") &&
      fallbackSlice.includes("showLocationDialogGpsError(gpsErrorMsg)"),
    "Manual non-dialog GPS failures (when IP fallback also fails) must open the location modal and display #locGpsError"
  );
});

test("getScreenOrientationAngle reads finite screen.orientation.angle and falls back to 0", () => {
  const { getScreenOrientationAngle, sandbox } = loadQiblaHelpersFromIndexHtml({
    screen: { orientation: { angle: 90 } },
  });

  assert.equal(getScreenOrientationAngle(), 90);

  sandbox.screen = { orientation: { angle: 0 } };
  assert.equal(getScreenOrientationAngle(), 0);

  sandbox.screen = { orientation: { angle: 270 } };
  assert.equal(getScreenOrientationAngle(), 270);

  // Reject non-finite values so NaN/Infinity cannot corrupt qiblaRuntime.screenAngle
  sandbox.screen = { orientation: { angle: Number.NaN } };
  assert.equal(getScreenOrientationAngle(), 0);

  sandbox.screen = { orientation: { angle: Number.POSITIVE_INFINITY } };
  assert.equal(getScreenOrientationAngle(), 0);

  sandbox.screen = { orientation: { angle: Number.NEGATIVE_INFINITY } };
  assert.equal(getScreenOrientationAngle(), 0);

  // Missing screen.orientation or screen should return 0 without using deprecated window.orientation
  sandbox.orientation = 180;
  sandbox.screen = {};
  assert.equal(getScreenOrientationAngle(), 0);

  sandbox.screen = undefined;
  assert.equal(getScreenOrientationAngle(), 0);
});

test("attachQiblaOrientationListeners and stopQiblaCompass manage screen.orientation change listeners safely", () => {
  const html = loadAppSources().combined;

  const startMarker = "/* Interactive Qibla Compass Helpers, Dialog & Orientation Lifecycle */";
  const endMarker = "function startQiblaSensor(";
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate Qibla lifecycle block");

  const runLifecycleSandbox = (screenValue) => {
    const windowAdded = [];
    const windowRemoved = [];
    const timers = new Set();
    let nextTimerId = 1;

    const sandbox = {
      AstroEngine,
      state: { qiblaDialogOpen: true },
      $: () => ({ hidden: false, classList: { toggle() {}, remove() {} }, dataset: {}, setAttribute() {} }),
      screen: screenValue,
      addEventListener(type, fn) {
        windowAdded.push({ type, fn });
      },
      removeEventListener(type, fn) {
        windowRemoved.push({ type, fn });
      },
      setTimeout(fn) {
        const id = nextTimerId++;
        timers.add(id);
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
      requestAnimationFrame() {
        return 1;
      },
      cancelAnimationFrame() {},
      moduleExports: null,
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.globalThis = sandbox;

    const code = [
      html.slice(startIdx, endIdx),
      `moduleExports = {
        qiblaRuntime,
        attachQiblaOrientationListeners,
        stopQiblaCompass
      };`,
    ].join("\n");

    vm.runInNewContext(code, sandbox);
    return { ...sandbox.moduleExports, windowAdded, windowRemoved, sandbox };
  };

  // Standard Screen Orientation API path
  const orientationListeners = new Map();
  const orientationAdded = [];
  const orientationRemoved = [];
  const mockOrientation = {
    angle: 90,
    addEventListener(type, fn) {
      orientationAdded.push({ type, fn });
      if (!orientationListeners.has(type)) orientationListeners.set(type, new Set());
      orientationListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      orientationRemoved.push({ type, fn });
      orientationListeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of orientationListeners.get(type) || []) fn();
    },
  };

  const ctx = runLifecycleSandbox({ orientation: mockOrientation });
  ctx.attachQiblaOrientationListeners();

  assert.equal(ctx.qiblaRuntime.screenAngle, 90);
  assert.equal(orientationAdded.length, 1);
  assert.equal(orientationAdded[0].type, "change");
  assert.equal(orientationAdded[0].fn, ctx.qiblaRuntime.onScreenChange);
  assert.equal(
    ctx.windowAdded.some(entry => entry.type === "orientationchange"),
    false,
    "Should not attach deprecated window orientationchange listener"
  );

  mockOrientation.angle = 270;
  mockOrientation.dispatch("change");
  assert.equal(ctx.qiblaRuntime.screenAngle, 270);

  mockOrientation.angle = Number.NaN;
  mockOrientation.dispatch("change");
  assert.equal(ctx.qiblaRuntime.screenAngle, 0);

  const registeredHandler = ctx.qiblaRuntime.onScreenChange;
  ctx.stopQiblaCompass();

  assert.equal(ctx.qiblaRuntime.onScreenChange, null);
  assert.equal(orientationRemoved.length, 1);
  assert.equal(orientationRemoved[0].type, "change");
  assert.equal(orientationRemoved[0].fn, registeredHandler);
  assert.equal(orientationListeners.get("change").size, 0);
  assert.equal(
    ctx.windowRemoved.some(entry => entry.type === "orientationchange"),
    false,
    "Should not remove deprecated window orientationchange listener"
  );

  // Repeated stopQiblaCompass calls remain idempotent
  ctx.stopQiblaCompass();
  assert.equal(orientationRemoved.length, 1);

  // Graceful no-op when screen or screen.orientation lacks listener methods
  const noScreenCtx = runLifecycleSandbox(undefined);
  assert.doesNotThrow(() => noScreenCtx.attachQiblaOrientationListeners());
  assert.equal(noScreenCtx.qiblaRuntime.screenAngle, 0);
  assert.doesNotThrow(() => noScreenCtx.stopQiblaCompass());
  assert.equal(noScreenCtx.qiblaRuntime.onScreenChange, null);

  const partialOrientationCtx = runLifecycleSandbox({ orientation: { angle: 180 } });
  assert.doesNotThrow(() => partialOrientationCtx.attachQiblaOrientationListeners());
  assert.equal(partialOrientationCtx.qiblaRuntime.screenAngle, 180);
  assert.doesNotThrow(() => partialOrientationCtx.stopQiblaCompass());
  assert.equal(partialOrientationCtx.qiblaRuntime.onScreenChange, null);
});

test("Phase 5 circular Qibla compass keeps dial, Kaaba marker with bearing, heading arrow, and heading number without manual rotation or location card", () => {
  const { html } = loadQiblaHelpersFromIndexHtml();

  const dialogIdx = html.indexOf("function openQiblaDialog(");
  assert.ok(dialogIdx !== -1, "Could not locate openQiblaDialog()");
  const dialogSlice = html.slice(dialogIdx, dialogIdx + 5500);

  assert.ok(dialogSlice.includes('id="qiblaCompassSvg"'), "Missing circular SVG compass");
  assert.ok(dialogSlice.includes('id="qiblaDialGroup"'), "Missing rotating compass dial group");
  assert.ok(dialogSlice.includes(">شمال<"), "Missing Arabic North cardinal label");
  assert.ok(dialogSlice.includes(">شرق<"), "Missing Arabic East cardinal label");
  assert.ok(dialogSlice.includes(">جنوب<"), "Missing Arabic South cardinal label");
  assert.ok(dialogSlice.includes(">غرب<"), "Missing Arabic West cardinal label");
  assert.ok(dialogSlice.includes('id="qiblaKaabaMarker"'), "Missing Kaaba marker on compass circle");
  assert.ok(dialogSlice.includes('id="qiblaKaabaDegLabel"'), "Missing Qibla bearing label on Kaaba marker");
  assert.ok(dialogSlice.includes('id="qiblaDegreeVal"'), "Missing Qibla bearing degree readout inside compass");
  assert.ok(dialogSlice.includes('id="qiblaCardinalVal"'), "Missing Qibla cardinal label inside compass");
  assert.ok(dialogSlice.includes('id="qiblaHeadingArrow"'), "Missing current heading arrow");
  assert.ok(dialogSlice.includes('id="qiblaHeadingVal"'), "Missing current heading numeric readout inside compass");
  assert.ok(dialogSlice.includes('id="qiblaHeadingCardinal"'), "Missing current heading cardinal label inside compass");
  assert.equal(dialogSlice.includes('id="qiblaManualCtrl"'), false, "Manual rotation control must be removed");
  assert.equal(dialogSlice.includes('id="qiblaManualSlider"'), false, "Manual rotation slider must be removed");
  assert.equal(dialogSlice.includes('id="qiblaManualResetBtn"'), false, "Manual rotation reset button must be removed");
  assert.equal(dialogSlice.includes('id="qiblaLocCard"'), false, "Coordinates/location card must be removed");
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v55 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 55, `Expected CACHE_NAME >= v55, got v${m[1]}`);
});
