#!/usr/bin/env node
/**
 * Batch 9 Deliverable 5 Validator: Qibla 7-target shrine bearing selector.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import "../../assets/js/core-app.js";
import {
  QIBLA_TARGETS,
  getQiblaTarget,
  computeTargetBearing,
  computeTargetDistanceKm
} from "../../assets/js/qibla.js";

export async function validateQiblaTargets() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const qiblaJs = readText("assets/js/qibla.js");
  const overlaysCss = readText("assets/css/overlays.css");

  assert(Array.isArray(QIBLA_TARGETS) && QIBLA_TARGETS.length === 7, `QIBLA_TARGETS must contain 7 targets (found ${QIBLA_TARGETS?.length})`);
  const expectedIds = ["kaaba", "karbala", "najaf", "kadhimiyya", "madinah", "zainab", "mashhad"];
  for (const id of expectedIds) {
    assert(QIBLA_TARGETS.some(t => t.id === id), `QIBLA_TARGETS must include '${id}'`);
  }
  assert(QIBLA_TARGETS[0].id === "kaaba", "Kaaba must be the first/default target");
  assert(getQiblaTarget("nonexistent").id === "kaaba", "Unknown target ID must fall back to Kaaba");

  // Bearing parity: computeBearing to Kaaba === computeQibla
  const amaraLat = 31.8359;
  const amaraLng = 47.1448;
  const qiblaDeg = AstroEngine.computeQibla(amaraLat, amaraLng);
  const kaabaDeg = computeTargetBearing(amaraLat, amaraLng, "kaaba");
  assert(Math.abs(qiblaDeg - kaabaDeg) < 0.001, `Kaaba bearing (${kaabaDeg}) must match computeQibla (${qiblaDeg})`);

  // Distance sanity: Amarah to Karbala ~ 300-400 km; Amarah to Kaaba ~ 1300-1450 km
  const distKaaba = computeTargetDistanceKm(amaraLat, amaraLng, "kaaba");
  const distKarbala = computeTargetDistanceKm(amaraLat, amaraLng, "karbala");
  assert(distKaaba > 1200 && distKaaba < 1500, `Expected Amarah->Kaaba distance ~1350km, got ${distKaaba}`);
  assert(distKarbala > 250 && distKarbala < 450, `Expected Amarah->Karbala distance ~320km, got ${distKarbala}`);

  // Preference guards: Kaaba reset on modal open, exact Arabic Kaaba live copy, no manual rotation
  assert(/openQiblaDialog[\s\S]*?"kaaba"/.test(qiblaJs), "openQiblaDialog must reset targetId to 'kaaba'");
  assert(qiblaJs.includes('"وجّه السهم نحو الكعبة"'), "qibla.js must preserve exact Kaaba live prompt copy");
  assert(qiblaJs.includes('id="qiblaTargetBar"') && qiblaJs.includes('id="qiblaDistanceVal"'), "qibla.js must render #qiblaTargetBar and #qiblaDistanceVal");
  assert(overlaysCss.includes(".qibla-target-bar") && overlaysCss.includes(".qibla-target-chip"), "overlays.css must style .qibla-target-bar and .qibla-target-chip");
  assert(overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"])'), "overlays.css must keep non-live compass rules intact");

  return {
    name: "qibla-targets",
    ok: errors.length === 0,
    summary: `7 Qibla targets verified (Amarah->Kaaba ${kaabaDeg.toFixed(1)} deg / ${Math.round(distKaaba)} km, Karbala ${Math.round(distKarbala)} km)`,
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
