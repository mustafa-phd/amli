#!/usr/bin/env node
/**
 * Qibla Kaaba-Only & Compass Heading Accuracy Validator.
 * Verifies:
 *  1. Kaaba-only Qibla compass (no shrine/sacred-site target selector UI, CSS, or state)
 *  2. Preserved user preferences (no live prefix, no manual rotation, no coords box)
 *  3. Absolute vs relative orientation gating (never hijack compass with relative alpha)
 *  4. 3D tilt-compensated compass heading across portrait, landscape, roll, upright & past-vertical
 *  5. iOS webkitCompassHeading non-double-compensation and negative sentinel rejection
 *  6. Shortest-path angle smoothing across 0°/360° boundary
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import { state, coreHooks, lazyHooks } from "../../assets/js/state.js";
import "../../assets/js/core-app.js";
import {
  computeQiblaBearing,
  extractCompassHeading,
  isAbsoluteOrientationEvent,
  smoothHeadingAngle,
  isQiblaAligned,
  openQiblaDialog
} from "../../assets/js/qibla.js";

function angleError(a, b) {
  const diff = (((b - a) % 360) + 540) % 360 - 180;
  return Math.abs(diff);
}

export async function validateQiblaTargets() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const qiblaJs = readText("assets/js/qibla.js");
  const overlaysCss = readText("assets/css/overlays.css");

  // 1. Kaaba-only guards (no shrine/sacred-site target selector)
  assert(!qiblaJs.includes("QIBLA_TARGETS"), "qibla.js must NOT define QIBLA_TARGETS shrine selector");
  assert(!qiblaJs.includes("qiblaTargetBar"), "qibla.js must NOT render #qiblaTargetBar");
  assert(!qiblaJs.includes("selectQiblaTarget"), "qibla.js must NOT define selectQiblaTarget");
  assert(!qiblaJs.includes("qiblaDistanceVal"), "qibla.js must NOT render #qiblaDistanceVal");
  assert(!overlaysCss.includes(".qibla-target-bar") && !overlaysCss.includes(".qibla-target-chip"), "overlays.css must NOT contain shrine target selector styles");
  assert(overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"])'), "overlays.css must keep non-live compass rules intact");
  assert(qiblaJs.includes('"وجّه السهم نحو الكعبة"'), "qibla.js must preserve exact Kaaba live prompt copy");
  assert(qiblaJs.includes('"أنت متجه نحو القبلة"'), "qibla.js must preserve exact Kaaba aligned copy");
  assert(!qiblaJs.includes("بوصلة حية"), "qibla.js must NOT include 'بوصلة حية' prefix");

  // 2. Bearing parity: computeQiblaBearing === AstroEngine.computeQibla
  const amaraLat = 31.8359;
  const amaraLng = 47.1448;
  const qiblaDeg = AstroEngine.computeQibla(amaraLat, amaraLng);
  const bearingDeg = computeQiblaBearing(amaraLat, amaraLng);
  assert(Math.abs(qiblaDeg - bearingDeg) < 0.001, `Kaaba bearing (${bearingDeg}) must match computeQibla (${qiblaDeg})`);

  // 3. iOS webkitCompassHeading: no screenAngle double-application, reject negative sentinel
  assert(
    angleError(extractCompassHeading({ webkitCompassHeading: 214.5 }, 90), 214.5) < 0.01,
    "webkitCompassHeading must NOT double-apply screenAngle"
  );
  assert(
    extractCompassHeading({ webkitCompassHeading: -1 }, 0) === null,
    "Negative webkitCompassHeading (-1 uncalibrated sentinel) must return null"
  );

  // 4. Absolute vs relative orientation gating
  assert(isAbsoluteOrientationEvent({ webkitCompassHeading: 120 }, false) === true, "Valid webkitCompassHeading must be treated as absolute");
  assert(isAbsoluteOrientationEvent({ webkitCompassHeading: -1 }, false) === false, "Negative webkitCompassHeading must NOT be treated as absolute");
  assert(isAbsoluteOrientationEvent({ absolute: true, alpha: 146 }, false) === true, "deviceorientation with absolute===true must be accepted");
  assert(isAbsoluteOrientationEvent({ absolute: true, alpha: 146 }, true) === true, "deviceorientationabsolute with absolute===true must be accepted");
  assert(isAbsoluteOrientationEvent({ absolute: false, alpha: 146 }, true) === false, "deviceorientationabsolute with absolute===false must be rejected");
  assert(isAbsoluteOrientationEvent({ absolute: false, alpha: 146 }, false) === false, "Relative deviceorientation (absolute===false) must be rejected");
  assert(isAbsoluteOrientationEvent({ alpha: 146 }, false) === false, "Relative deviceorientation without absolute===true must be rejected");

  // 5. 3D tilt-compensated compass heading across orientations
  const headingCases = [
    { name: "flat portrait North", ev: { alpha: 0, beta: 0, gamma: 0 }, s: 0, exp: 0 },
    { name: "flat portrait East", ev: { alpha: 270, beta: 0, gamma: 0 }, s: 0, exp: 90 },
    { name: "flat portrait South", ev: { alpha: 180, beta: 0, gamma: 0 }, s: 0, exp: 180 },
    { name: "flat portrait West", ev: { alpha: 90, beta: 0, gamma: 0 }, s: 0, exp: 270 },
    { name: "tilted 45° + rolled 25° portrait (Qibla 214°)", ev: { alpha: 146, beta: 45, gamma: 25 }, s: 0, exp: 214 },
    { name: "upright 90° portrait (Qibla 214°)", ev: { alpha: 146, beta: 90, gamma: 0 }, s: 0, exp: 214 },
    { name: "tilted past vertical 100° portrait (Qibla 214°)", ev: { alpha: 146, beta: 100, gamma: 0 }, s: 0, exp: 214 },
    { name: "flat landscape-primary (90°) North", ev: { alpha: 90, beta: 0, gamma: 0 }, s: 90, exp: 0 },
    { name: "flat landscape-secondary (270°) North", ev: { alpha: 270, beta: 0, gamma: 0 }, s: 270, exp: 0 },
    { name: "tilted 45° landscape-primary (90°) North", ev: { alpha: 90, beta: 0, gamma: -45 }, s: 90, exp: 0 },
    { name: "upright 90° landscape-primary (90°) North", ev: { alpha: 90, beta: 0, gamma: -90 }, s: 90, exp: 0 }
  ];
  for (const c of headingCases) {
    const got = extractCompassHeading(c.ev, c.s);
    assert(
      got !== null && angleError(got, c.exp) < 0.05,
      `extractCompassHeading(${c.name}) expected ${c.exp}°, got ${got}`
    );
  }

  // 6. Shortest-path smoothing across 0°/360° boundary
  const wrapUp = smoothHeadingAngle(358, 2, 0.5);
  const wrapDown = smoothHeadingAngle(2, 358, 0.5);
  assert(angleError(wrapUp, 0) < 0.01, `smoothHeadingAngle(358 -> 2, 0.5) must cross 0° (got ${wrapUp})`);
  assert(angleError(wrapDown, 0) < 0.01, `smoothHeadingAngle(2 -> 358, 0.5) must cross 0° (got ${wrapDown})`);
  assert(isQiblaAligned(359, 1, 5) === true, "isQiblaAligned must wrap across 0°/360°");
  assert(isQiblaAligned(180, 0, 5) === false, "isQiblaAligned must reject opposite direction");

  // 7. Runtime check: relative deviceorientation must NOT hijack live compass; absolute event aligns accurately
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origDOE = globalThis.DeviceOrientationEvent;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origCoords = state.coords ? { ...state.coords } : null;
  const origQiblaOpen = state.qiblaDialogOpen;
  const origShowModal = coreHooks.showModal;
  const origResetModal = coreHooks.resetSharedModalState;

  try {
    globalThis.setTimeout = () => 1;
    globalThis.clearTimeout = () => {};
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.DeviceOrientationEvent = function DeviceOrientationEvent() {};

    const { doc, byId } = createMockDocument({
      page: "times",
      elements: [
        "modalRoot", "dlgTitle", "dlgBody", "qiblaCompassWrap", "qiblaDialGroup",
        "qiblaPointerGroup", "qiblaKaabaMarker", "qiblaKaabaDegLabel", "qiblaHeadingCard",
        "qiblaHeadingVal", "qiblaHeadingCardinal", "qiblaModePill", "qiblaNoticeBox",
        "qiblaNoticeText", "qiblaCtaBar", "qiblaDegreeVal", "qiblaCardinalVal",
        "qiblaCompassSvg", "a11yStatus"
      ]
    });
    byId.get("modalRoot").hidden = false;
    const listeners = new Map();
    globalThis.window = {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      }
    };
    globalThis.document = doc;
    coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
    coreHooks.showModal = () => { byId.get("modalRoot").hidden = false; };
    state.coords = { lat: amaraLat, lng: amaraLng };

    openQiblaDialog();
    assert(!byId.get("dlgBody").innerHTML.includes("qiblaTargetBar"), "Rendered Qibla dialog must NOT include #qiblaTargetBar");

    // Fire relative event first — must be ignored (stay waiting, NOT live!)
    const onRel = Array.from(listeners.get("deviceorientation"))[0];
    onRel({ absolute: false, alpha: 30, beta: 0, gamma: 0 });
    assert(
      byId.get("qiblaCompassWrap").dataset.mode === "waiting",
      `Relative deviceorientation must NOT hijack compass into live mode (got ${byId.get("qiblaCompassWrap").dataset.mode})`
    );

    // Fire absolute tilted event facing Kaaba (214°) — must enter live mode and align
    const onAbs = Array.from(listeners.get("deviceorientationabsolute"))[0];
    onAbs({ absolute: true, alpha: 146, beta: 45, gamma: 20 });
    assert(
      byId.get("qiblaCompassWrap").dataset.mode === "live",
      `Absolute orientation event must enter live mode (got ${byId.get("qiblaCompassWrap").dataset.mode})`
    );
    assert(
      byId.get("qiblaModePill").textContent === "أنت متجه نحو القبلة",
      `Tilted absolute heading facing Kaaba must align (got '${byId.get("qiblaModePill").textContent}')`
    );

    // Subsequent relative event pointing 180° off must NOT overwrite heading
    onRel({ absolute: false, alpha: 326, beta: 0, gamma: 0 });
    assert(
      byId.get("qiblaHeadingVal").textContent === "214.0°",
      `Subsequent relative event must NOT alter heading (got '${byId.get("qiblaHeadingVal").textContent}')`
    );
    lazyHooks.stopQiblaCompass?.();
  } finally {
    lazyHooks.stopQiblaCompass?.();
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.DeviceOrientationEvent = origDOE;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    state.coords = origCoords;
    state.qiblaDialogOpen = origQiblaOpen;
    coreHooks.showModal = origShowModal;
    coreHooks.resetSharedModalState = origResetModal;
  }

  return {
    name: "qibla-targets",
    ok: errors.length === 0,
    summary: `Kaaba-only Qibla compass verified (Amarah->Kaaba ${bearingDeg.toFixed(1)}°, 11 tilt/orientation heading cases, absolute-only gating, 0°/360° smoothing)`,
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateQiblaTargets();
  if (!res.ok) {
    console.error("[FAIL] qibla-targets:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`[PASS] qibla-targets: ${res.summary}`);
}
