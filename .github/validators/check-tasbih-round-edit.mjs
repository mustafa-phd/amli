#!/usr/bin/env node
/**
 * Batch 9 Deliverable 1 Validator: Tasbih one-tap new round, custom dhikr inline edit,
 * Space-key shortcut, and optional full-area tap mode.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state, TASBIH_STATE_KEY, normalizeTasbihState } from "../../assets/js/state.js";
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
  const coreJs = readText("assets/js/core-app.js");
  const tasbihJs = readText("assets/js/tracker-tasbih.js");

  assert(shellJs.includes('id="tasbihNewRoundBtn"'), "shared-shell.js must render #tasbihNewRoundBtn");
  assert(shellJs.includes('id="tasbihFullTapToggle"'), "shared-shell.js must render #tasbihFullTapToggle");
  assert(trackerHtml.includes('id="trackerTasbihNewRoundBtn"'), "tracker.html must render #trackerTasbihNewRoundBtn");
  assert(coreJs.includes('e.code === "Space"') && coreJs.includes("lazyHooks.tapTasbih"), "core-app.js must bind guarded Space-key to lazyHooks.tapTasbih");
  assert(tasbihJs.includes("tasbih-saved-edit") && tasbihJs.includes("updateTasbihCustomPreset"), "tracker-tasbih.js must render .tasbih-saved-edit and implement updateTasbihCustomPreset");
  assert(!tasbihJs.includes('$("#tasbihModalScrim").onclick'), "Tasbih scrim click must remain locked");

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

    // 5. tapTasbih increments after new round
    const res = tapTasbih();
    assert(res && state.tasbih.count === 1, "tapTasbih must increment count after startNewTasbihRound");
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
