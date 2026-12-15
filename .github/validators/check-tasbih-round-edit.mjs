#!/usr/bin/env node
/**
 * Batch 9 Deliverable 1 Validator: Tasbih one-tap new round, custom dhikr inline edit,
 * Space-key shortcut, and optional full-area tap mode.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state, TASBIH_STATE_KEY, TASBIH_PRESETS, normalizeTasbihState, getTasbihStageInfo } from "../../assets/js/state.js";
import { normalizeCalcSettings } from "../../assets/js/sunset-boundary.js";
import AstroEngine from "../../assets/js/astro-engine.js";
import "../../assets/js/core-app.js";
import {
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  startNewTasbihRound,
  setTasbihFullAreaTap,
  tapTasbih,
  selectTasbihPreset
} from "../../assets/js/tracker-tasbih.js";

export async function validateTasbihRoundEdit() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const shellJs = readText("assets/js/shared-shell.js");
  const trackerHtml = readText("tracker.html");
  const settingsHtml = readText("settings.html");
  const settingsJs = readText("assets/js/pages/settings.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const coreJs = readText("assets/js/core-app.js");
  const tasbihJs = readText("assets/js/tracker-tasbih.js");

  assert(shellJs.includes('id="tasbihNewRoundBtn"'), "shared-shell.js must render #tasbihNewRoundBtn");
  assert(shellJs.includes('id="tasbihPresetSelect"') && shellJs.includes('id="tasbihResetConfirmBtn"'), "shared-shell.js must render #tasbihPresetSelect dropdown and #tasbihResetConfirmBtn");
  assert(!shellJs.includes("اضغط للتسبيح") && !trackerHtml.includes("اضغط للتسبيح"), "Tasbih UI must not contain 'اضغط للتسبيح'");
  assert(
    settingsHtml.includes('id="settingsTasbihCard"') &&
    settingsHtml.includes('id="settingsTasbihHapticToggle"') &&
    settingsHtml.includes('id="settingsTasbihSoundToggle"') &&
    settingsHtml.includes('id="settingsTasbihFullTapToggle"') &&
    settingsJs.includes("setTasbihFullAreaTap"),
    "settings.html & settings.js must host Tasbih haptic, sound, and full-area tap toggles"
  );
  assert(!shellJs.includes('id="tasbihFullTapToggle"') && !shellJs.includes('id="tasbihHapticToggle"') && !shellJs.includes('id="tasbihSoundToggle"'), "Tasbih modal must not render toggles moved to settings.html");
  assert(trackerHtml.includes('id="trackerTasbihNewRoundBtn"') && trackerHtml.includes('id="trackerTasbihPresetSelect"') && trackerHtml.includes('id="trackerTasbihResetConfirmBtn"'), "tracker.html must render new round, dropdown, and reset confirmation");
  assert(coreJs.includes('e.code === "Space"') && coreJs.includes("lazyHooks.tapTasbih"), "core-app.js must bind guarded Space-key to lazyHooks.tapTasbih");
  assert(tasbihJs.includes("tasbih-saved-edit") && tasbihJs.includes("updateTasbihCustomPreset"), "tracker-tasbih.js must render .tasbih-saved-edit and implement updateTasbihCustomPreset");
  assert(!tasbihJs.includes('$("#tasbihModalScrim").onclick'), "Tasbih scrim click must remain locked");
  assert(!locationHubJs.includes("من −60 إلى +60 دقيقة") && coreJs.includes('key: "nightPrayer"'), "Manual offsets must remove ±60 hint and include nightPrayer");
  assert(TASBIH_PRESETS.custom?.name === "الذكر الحر", "TASBIH_PRESETS.custom must be named الذكر الحر");

  const prevStorage = globalThis.localStorage;
  const storage = createMockStorage();
  globalThis.localStorage = storage;

  try {
    // 1. Default fullAreaTap is false
    const normDefault = normalizeTasbihState({});
    assert(normDefault.fullAreaTap === false, "fullAreaTap must default to false");

    // 2. Save and inline-edit custom preset preserving ID
    state.tasbih = normalizeTasbihState({ presetId: "custom", customPresets: [] });
    const created = saveTasbihCustomPreset({ label: "سبحان الله وبحمده", target: 33 });
    assert(created.ok && created.preset && created.preset.id.startsWith("custom:"), "saveTasbihCustomPreset must succeed");
    const origId = created.preset.id;

    const updated = updateTasbihCustomPreset(origId, { label: "أستغفر الله العظيم", target: 70 });
    assert(updated.ok && updated.preset.id === origId, "updateTasbihCustomPreset must preserve preset id");
    assert(updated.preset.label === "أستغفر الله العظيم" && updated.preset.target === 70, "updateTasbihCustomPreset must update label and target");
    assert(state.tasbih.customPresets.length === 1, "updateTasbihCustomPreset must update in place without duplicating");

    // Reject empty label
    const emptyRes = updateTasbihCustomPreset(origId, { label: "   ", target: 10 });
    assert(!emptyRes.ok && emptyRes.reason === "empty_label", "updateTasbihCustomPreset must reject blank label");

    // 3. One-tap new round resets stage/count/completed while preserving preset
    selectTasbihPreset("istighfar70", { forceReset: true });
    state.tasbih.count = 70;
    state.tasbih.completed = true;
    startNewTasbihRound();
    assert(state.tasbih.presetId === "istighfar70", "startNewTasbihRound must keep active presetId");
    assert(state.tasbih.count === 0 && state.tasbih.stage === 0 && state.tasbih.completed === false, "startNewTasbihRound must reset count, stage, completed");

    // 4. Full-area tap toggle persists in storage
    setTasbihFullAreaTap(true);
    assert(state.tasbih.fullAreaTap === true, "setTasbihFullAreaTap(true) must enable fullAreaTap");
    const persisted = JSON.parse(storage.getItem(TASBIH_STATE_KEY) || "{}");
    assert(persisted.fullAreaTap === true, "fullAreaTap must persist to localStorage");
    setTasbihFullAreaTap(false);
    assert(state.tasbih.fullAreaTap === false, "setTasbihFullAreaTap(false) must disable fullAreaTap");

    // 5. tapTasbih increments after new round and count persists across dhikr switches
    const res = tapTasbih();
    assert(res && state.tasbih.count === 1, "tapTasbih must increment count after startNewTasbihRound");
    for (let i = 0; i < 4; i++) tapTasbih();
    assert(state.tasbih.count === 5, "Expected count 5 before switching preset");
    selectTasbihPreset("afw300");
    assert(state.tasbih.presetId === "afw300" && getTasbihStageInfo(state.tasbih).totalCount === 5, "Switching dhikr must preserve tasbih count");
    selectTasbihPreset("custom");
    assert(state.tasbih.presetId === "custom" && getTasbihStageInfo(state.tasbih).totalCount === 5, "Switching to free dhikr must preserve tasbih count");

    // 6. Unbounded manual minute offsets and Salat al-Layl offset
    const calcNorm = normalizeCalcSettings({ adjustments: { fajr: 95, maghrib: -85, nightPrayer: 25 } });
    assert(
      calcNorm.adjustments.fajr === 95 &&
      calcNorm.adjustments.maghrib === -85 &&
      calcNorm.adjustments.nightPrayer === 25,
      "normalizeCalcSettings must allow offsets beyond ±60 and preserve nightPrayer"
    );
    const loc = { lat: 31.9996, lng: 44.3267, tz: "Asia/Baghdad" };
    const baseSched = AstroEngine.computeDaySchedule(loc, new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), normalizeCalcSettings({}), "Asia/Baghdad");
    const shiftedSched = AstroEngine.computeDaySchedule(loc, new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), normalizeCalcSettings({ adjustments: { nightPrayer: 25 } }), "Asia/Baghdad");
    const diffMin = Math.round((shiftedSched.sunnah.nightPrayer.getTime() - baseSched.sunnah.nightPrayer.getTime()) / 60000);
    assert(diffMin === 25, `nightPrayer adjustment must shift Salat al-Layl by +25 min, got ${diffMin}`);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }

  return {
    name: "tasbih-round-edit",
    ok: errors.length === 0,
    summary: "Tasbih new round, inline custom preset edit, guarded Space-key, and full-area tap mode verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateTasbihRoundEdit();
  if (!res.ok) {
    console.error("[FAIL] tasbih-round-edit:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`[PASS] tasbih-round-edit: ${res.summary}`);
}
