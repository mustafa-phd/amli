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
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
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
  const { errors, assert } = createAssert();

  const qiblaJs = readText("assets/js/qibla.js");
  const overlaysCss = readText("assets/css/overlays.css");

  // 1. Kaaba-only guards (no shrine/sacred-site target selector)
  assert(!qiblaJs.includes("QIBLA_TARGETS"), "qibla.js must NOT define QIBLA_TARGETS shrine selector");
  assert(!qiblaJs.includes("qiblaTargetBar"), "qibla.js must NOT render #qiblaTargetBar");
  assert(!qiblaJs.includes("selectQiblaTarget"), "qibla.js must NOT define selectQiblaTarget");
  assert(!qiblaJs.includes("qiblaDistanceVal"), "qibla.js must NOT render #qiblaDistanceVal");
  assert(!qiblaJs.includes("qiblaLocPill") && !qiblaJs.includes("qibla-loc-pill"), "qibla.js must NOT render bottom-left #qiblaLocPill badge");
  assert(!qiblaJs.includes("describeQiblaPosition"), "qibla.js must NOT define dead describeQiblaPosition helper");
  assert(!overlaysCss.includes(".qibla-loc-pill"), "overlays.css must NOT contain dead .qibla-loc-pill styles");
  assert(!overlaysCss.includes(".qibla-target-bar") && !overlaysCss.includes(".qibla-target-chip"), "overlays.css must NOT contain shrine target selector styles");
  assert(overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"])'), "overlays.css must keep non-live compass rules intact");
  assert(overlaysCss.includes('.qibla-compass-wrap[data-has-bearing="false"] .qibla-pointer-group{display:none}'), "overlays.css must hide .qibla-pointer-group when data-has-bearing is false");
  assert(qiblaJs.includes('"وجّه السهم نحو الكعبة"'), "qibla.js must preserve exact Kaaba live prompt copy");
  assert(qiblaJs.includes('"أنت متجه نحو القبلة"'), "qibla.js must preserve exact Kaaba aligned copy");
  assert(!qiblaJs.includes("بوصلة حية"), "qibla.js must NOT include 'بوصلة حية' prefix");
  assert(!qiblaJs.includes("window.orientation"), "qibla.js must NOT use deprecated window.orientation");
  assert(!qiblaJs.includes("orientationchange"), "qibla.js must NOT attach deprecated window orientationchange listener");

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
  assert(isQiblaAligned(0, null, 5) === false, "isQiblaAligned(0, null, 5) must return false (must not coerce null to 0)");
  assert(isQiblaAligned(0, undefined, 5) === false, "isQiblaAligned(0, undefined, 5) must return false");
  assert(isQiblaAligned(0, Number.NaN, 5) === false, "isQiblaAligned(0, NaN, 5) must return false");

  // 7. Runtime check: relative deviceorientation must NOT hijack live compass; absolute event aligns accurately
  withMockEnv(
    {
      globalKeys: [
        "document", "window", "screen", "DeviceOrientationEvent",
        "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"
      ],
      state: ["coords", "locationStatus", "qiblaDialogOpen"],
      coreHooks: ["showModal", "resetSharedModalState", "openLocationModal"],
      cleanup() {
        lazyHooks.stopQiblaCompass?.();
      }
    },
    () => {
    let rafCb = null;
    globalThis.setTimeout = () => 1;
    globalThis.clearTimeout = () => {};
    globalThis.requestAnimationFrame = fn => { rafCb = fn; return 1; };
    globalThis.cancelAnimationFrame = () => { rafCb = null; };
    globalThis.DeviceOrientationEvent = function DeviceOrientationEvent() {};

    const { doc, byId } = createMockDocument({
      page: "times",
      elements: [
        "modalRoot", "dlgTitle", "dlgBody", "qiblaCompassWrap", "qiblaDialGroup",
        "qiblaPointerGroup", "qiblaKaabaMarker", "qiblaKaabaDegLabel", "qiblaHeadingCard",
        "qiblaHeadingVal", "qiblaHeadingCardinal", "qiblaModePill", "qiblaNoticeBox",
        "qiblaNoticeText", "qiblaCtaBar", "qiblaDegreeVal", "qiblaCardinalVal",
        "qiblaCompassSvg", "qiblaPickLocBtn", "a11yStatus"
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
    const screenListeners = new Set();
    let mockScreenAngle = 0;
    let screenAngleReads = 0;
    globalThis.screen = {
      orientation: {
        get angle() {
          screenAngleReads++;
          return mockScreenAngle;
        },
        addEventListener(type, fn) {
          if (type === "change") screenListeners.add(fn);
        },
        removeEventListener(type, fn) {
          if (type === "change") screenListeners.delete(fn);
        }
      }
    };
    globalThis.document = doc;
    coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
    coreHooks.showModal = () => { byId.get("modalRoot").hidden = false; };
    state.coords = { lat: amaraLat, lng: amaraLng };

    openQiblaDialog();
    assert(!byId.get("dlgBody").innerHTML.includes("qiblaTargetBar"), "Rendered Qibla dialog must NOT include #qiblaTargetBar");
    assert(!byId.get("dlgBody").innerHTML.includes("qiblaLocPill") && !byId.get("dlgBody").innerHTML.includes("qibla-loc-pill"), "Rendered Qibla dialog must NOT include bottom-left #qiblaLocPill badge");
    assert(!listeners.has("orientationchange"), "openQiblaDialog must NOT register deprecated window orientationchange listener");
    assert(screenListeners.size === 1, "openQiblaDialog must register exactly one screen.orientation change listener");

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

    // Screen orientation change updates screenAngle once per event via standard screen.orientation API
    const readsBeforeChange = screenAngleReads;
    mockScreenAngle = 90;
    for (const fn of screenListeners) fn();
    assert(
      screenAngleReads > readsBeforeChange,
      "screen.orientation change event must read updated screen.orientation.angle"
    );
    onAbs({ absolute: true, alpha: 90, beta: 0, gamma: 0 });
    if (typeof rafCb === "function") rafCb();
    assert(
      byId.get("qiblaHeadingVal").textContent !== "214.0°",
      `screen.orientation change event must update compass heading (still '${byId.get("qiblaHeadingVal").textContent}')`
    );

    lazyHooks.stopQiblaCompass?.();
    assert(screenListeners.size === 0, "stopQiblaCompass must remove screen.orientation change listener");

    // 8. Unresolved location states: resolving & unset must hide pointer, suppress 0° North alignment,
    // show #qiblaPickLocBtn ONLY in unset state, and restore pointer once coordinates resolve.
    let openedLocationWith = null;
    coreHooks.openLocationModal = trigger => { openedLocationWith = trigger; };
    state.coords = null;
    state.locationStatus = "resolving";
    byId.get("a11yStatus").textContent = "";
    openQiblaDialog();
    assert(
      byId.get("qiblaCompassWrap").dataset.hasBearing === "false",
      `Resolving state must set data-has-bearing='false' (got '${byId.get("qiblaCompassWrap").dataset.hasBearing}')`
    );
    assert(byId.get("qiblaPointerGroup").hidden === true, "Resolving state must hide #qiblaPointerGroup");
    assert(byId.get("qiblaPointerGroup").dataset.bearing === "", "Resolving state must clear #qiblaPointerGroup data-bearing");
    assert(byId.get("qiblaKaabaDegLabel").textContent === "", "Resolving state must clear #qiblaKaabaDegLabel");
    assert(byId.get("qiblaPickLocBtn").hidden === true, "Resolving state must keep #qiblaPickLocBtn hidden");
    assert(
      byId.get("qiblaModePill").textContent === "جارٍ تحديد الموقع...",
      `Resolving state mode pill mismatch (got '${byId.get("qiblaModePill").textContent}')`
    );
    const onAbsResolving = Array.from(listeners.get("deviceorientationabsolute"))[0];
    onAbsResolving({ absolute: true, alpha: 0, beta: 0, gamma: 0 });
    assert(!byId.get("qiblaCompassWrap").classList.contains("is-aligned"), "Resolving state must NOT trigger .is-aligned on 0° heading");
    assert(byId.get("a11yStatus").textContent !== "أنت متجه نحو القبلة", "Resolving state must NOT announce Qibla alignment on 0° heading");
    assert(
      byId.get("qiblaModePill").textContent === "جارٍ تحديد الموقع...",
      `Resolving state live 0° heading must keep resolving pill copy (got '${byId.get("qiblaModePill").textContent}')`
    );
    lazyHooks.stopQiblaCompass?.();

    state.coords = null;
    state.locationStatus = "unset";
    byId.get("a11yStatus").textContent = "";
    openQiblaDialog();
    assert(byId.get("qiblaCompassWrap").dataset.hasBearing === "false", "Unset state must set data-has-bearing='false'");
    assert(byId.get("qiblaPointerGroup").hidden === true, "Unset state must hide #qiblaPointerGroup");
    assert(byId.get("qiblaPickLocBtn").hidden === false, "Unset state must show #qiblaPickLocBtn");
    assert(
      byId.get("qiblaModePill").textContent === "بانتظار تحديد الموقع لحساب القبلة",
      `Unset state mode pill mismatch (got '${byId.get("qiblaModePill").textContent}')`
    );
    const onAbsUnset = Array.from(listeners.get("deviceorientationabsolute"))[0];
    onAbsUnset({ absolute: true, alpha: 0, beta: 0, gamma: 0 });
    assert(!byId.get("qiblaCompassWrap").classList.contains("is-aligned"), "Unset state must NOT trigger .is-aligned on 0° heading");
    assert(byId.get("a11yStatus").textContent !== "أنت متجه نحو القبلة", "Unset state must NOT announce Qibla alignment on 0° heading");

    byId.get("qiblaPickLocBtn").onclick?.();
    assert(openedLocationWith === byId.get("qiblaPickLocBtn"), "#qiblaPickLocBtn click must delegate to coreHooks.openLocationModal(btn)");

    // Resolve coordinates while dialog is open -> pointer, degree label, mode pill, and hidden picker restore
    state.coords = { lat: amaraLat, lng: amaraLng };
    state.locationStatus = "resolved";
    lazyHooks.refreshQiblaLocationUI?.();
    assert(byId.get("qiblaCompassWrap").dataset.hasBearing === "true", "Resolved coordinates must restore data-has-bearing='true'");
    assert(byId.get("qiblaPointerGroup").hidden === false, "Resolved coordinates must reveal #qiblaPointerGroup");
    assert(byId.get("qiblaPointerGroup").dataset.bearing === bearingDeg.toFixed(1), "Resolved coordinates must restore #qiblaPointerGroup data-bearing");
    assert(byId.get("qiblaKaabaDegLabel").textContent === `${bearingDeg.toFixed(1)}°`, "Resolved coordinates must restore #qiblaKaabaDegLabel");
    assert(byId.get("qiblaPickLocBtn").hidden === true, "Resolved coordinates must hide #qiblaPickLocBtn");
    assert(
      byId.get("qiblaModePill").textContent !== "بانتظار تحديد الموقع لحساب القبلة" &&
      byId.get("qiblaModePill").textContent !== "جارٍ تحديد الموقع...",
      `Resolved coordinates must restore normal mode pill copy (got '${byId.get("qiblaModePill").textContent}')`
    );
    lazyHooks.stopQiblaCompass?.();
    }
  );

  return {
    name: "qibla-targets",
    ok: errors.length === 0,
    summary: `Kaaba-only Qibla compass verified (Amarah->Kaaba ${bearingDeg.toFixed(1)}°, 11 tilt/orientation heading cases, absolute-only gating, 0°/360° smoothing)`,
    errors
  };
}

await runCli(import.meta.url, validateQiblaTargets);
