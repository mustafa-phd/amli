import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const SW_PATH = path.join(ROOT, "sw.js");

function loadQiblaHelpersFromIndexHtml() {
  const html = loadAppSources().combined;
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const startMarker = "/* Interactive Qibla Compass Helpers, Dialog & Orientation Lifecycle */";
  const endMarker = "const qiblaRuntime = {";
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate Qibla helper block in index.html");

  const sandbox = {
    window: {},
    self: {},
    globalThis: {},
    moduleExports: null,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const code = [
    adhanSrc,
    html.slice(startIdx, endIdx),
    `moduleExports = {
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
      needsIosOrientationPermission
    };`,
  ].join("\n");

  vm.runInNewContext(code, sandbox);
  return { ...sandbox.moduleExports, html };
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

test("resetSharedModalState resets activeModal, dialog flags, pending requests, actions, and reader-sheet class", () => {
  const { html } = loadQiblaHelpersFromIndexHtml();

  const startMarker = "let modalRequestToken = 0;";
  const endMarker = "function getRequiredDetailBuckets(";
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate resetSharedModalState block");

  let aborted = 0;
  let compassStopped = 0;
  let nominatimCancelled = 0;
  const dlgItemActions = { hidden: false };
  const dlgTabs = { hidden: false };
  const modalRootClasses = new Set(["is-reader-sheet", "other-class"]);

  const runSandbox = (overrides = {}) => {
    const ctx = {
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
      $(selector) {
        if (selector === "#dlgItemActions") return dlgItemActions;
        if (selector === "#dlgTabs") return dlgTabs;
        if (selector === "#modalRoot") {
          return {
            classList: {
              remove(cls) {
                modalRootClasses.delete(cls);
              },
            },
          };
        }
        return null;
      },
      ...overrides,
    };
    vm.runInNewContext(
      `${html.slice(startIdx, endIdx)}
      this.__api = {
        resetSharedModalState,
        setAbortController(ctrl) { modalAbortController = ctrl; },
        getAbortController() { return modalAbortController; },
        getToken() { return modalRequestToken; },
      };`,
      ctx
    );
    return ctx;
  };

  aborted = 0;
  compassStopped = 0;
  nominatimCancelled = 0;
  dlgItemActions.hidden = false;
  dlgTabs.hidden = false;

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
  assert.equal(dlgItemActions.hidden, true);
  assert.equal(dlgTabs.hidden, true);
  assert.equal(modalRootClasses.has("is-reader-sheet"), false);
  assert.equal(modalRootClasses.has("other-class"), true);

  // Calling with no argument clears all four dialog flags
  ctx.state.activeModal = { itemId: 99 };
  ctx.__api.resetSharedModalState();
  assert.equal(ctx.state.activeModal, null);
  assert.equal(ctx.state.locationDialogOpen, false);
  assert.equal(ctx.state.calcDialogOpen, false);
  assert.equal(ctx.state.qiblaDialogOpen, false);
  assert.equal(ctx.state.hijriDialogOpen, false);

  // Isolated harness safety when optional helpers and #modalRoot are absent
  const minimalCtx = runSandbox({
    cancelPendingNominatimSearch: undefined,
    $: () => null,
  });
  minimalCtx.__api.resetSharedModalState("hijriDialogOpen");
  assert.equal(minimalCtx.state.activeModal, null);
  assert.equal(minimalCtx.state.hijriDialogOpen, true);
  assert.equal(minimalCtx.state.locationDialogOpen, false);
  assert.equal(minimalCtx.state.calcDialogOpen, false);
  assert.equal(minimalCtx.state.qiblaDialogOpen, false);
});

test("openQiblaDialog renders #qiblaNoticeBox before #qiblaEnableSensorBtn and routes manual GPS failures to location modal", () => {
  const { html } = loadQiblaHelpersFromIndexHtml();

  const dialogIdx = html.indexOf("function openQiblaDialog(");
  assert.ok(dialogIdx !== -1, "Could not locate openQiblaDialog()");
  const dialogSlice = html.slice(dialogIdx, dialogIdx + 5500);
  const noticeIdx = dialogSlice.indexOf('id="qiblaNoticeBox"');
  const sensorBtnIdx = dialogSlice.indexOf('id="qiblaEnableSensorBtn"');
  assert.ok(noticeIdx !== -1 && sensorBtnIdx !== -1, "Missing #qiblaNoticeBox or #qiblaEnableSensorBtn in openQiblaDialog");
  assert.ok(noticeIdx < sensorBtnIdx, "#qiblaNoticeBox must render above #qiblaEnableSensorBtn");
  assert.ok(
    dialogSlice.includes("gpsBtn.onclick = () => requestGPS(true, { triggerEl: gpsBtn });"),
    "#qiblaGpsBtn must pass triggerEl to requestGPS(true)"
  );

  const reqGpsIdx = html.indexOf("function requestGPS(");
  assert.ok(reqGpsIdx !== -1, "Could not locate requestGPS()");
  const reqGpsSlice = html.slice(reqGpsIdx, reqGpsIdx + 3500);
  assert.ok(
    reqGpsSlice.includes("else if (manual && !fromDialog)") &&
      reqGpsSlice.includes("openLocationModal(options.triggerEl || null)") &&
      reqGpsSlice.includes("showLocationDialogGpsError(msg)"),
    "Manual non-dialog GPS failures must open the location modal and display #locGpsError"
  );
  assert.ok(
    html.includes("locBannerGpsBtnEl.onclick = () => requestGPS(true, { triggerEl: locBannerGpsBtnEl });"),
    "#locBannerGpsBtn must pass triggerEl to requestGPS(true)"
  );
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v21 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 21, `Expected CACHE_NAME >= v21, got v${m[1]}`);
});
