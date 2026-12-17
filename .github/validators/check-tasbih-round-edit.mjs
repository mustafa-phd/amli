#!/usr/bin/env node
/**
 * Batch 9 Deliverable 1 Validator: Tasbih one-tap new round, custom dhikr inline edit,
 * Space-key shortcut, and optional full-area tap mode.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state, TASBIH_STATE_KEY, TASBIH_PRESETS, normalizeTasbihState, getTasbihStageInfo } from "../../assets/js/state.js";
import { normalizeCalcSettings } from "../../assets/js/sunset-boundary.js";
import AstroEngine from "../../assets/js/astro-engine.js";
import "../../assets/js/core-app.js";
import { setTasbihFullAreaTap } from "../../assets/js/tracker-tasbih.js";
import {
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset,
  startNewTasbihRound,
  tapTasbih,
  resetTasbih,
  selectTasbihPreset,
  renderTasbihUI,
  openTasbihResetConfirm,
  hideTasbihResetConfirm,
  openTasbihCustomModal,
  closeTasbihCustomModal
} from "../../assets/js/tasbih-modal.js";

export async function validateTasbihRoundEdit() {
  const { errors, assert } = createAssert();

  const shellJs = readText("assets/js/shared-shell.js");
  const trackerHtml = readText("tracker.html");
  const settingsHtml = readText("settings.html");
  const settingsJs = readText("assets/js/pages/settings.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const coreJs = readText("assets/js/core-app.js");
  const tasbihJs = readText("assets/js/tasbih-modal.js");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const trackerCss = readText("assets/css/tracker.css");

  assert(
    tasbihSharedCss.includes(".tasbih-dropdown-trigger{") &&
    tasbihSharedCss.includes(".tasbih-saved-select{") &&
    !overlaysCss.includes(".tasbih-dropdown-trigger") &&
    !overlaysCss.includes(".tasbih-saved-select") &&
    !trackerCss.includes(".tasbih-dropdown-trigger") &&
    !trackerCss.includes(".tasbih-saved-select"),
    "assets/css/tasbih-shared.css must be the single source of truth for .tasbih-dropdown-trigger and .tasbih-saved-select (removed from overlays.css and tracker.css)"
  );

  assert(tasbihJs.includes('id="tasbihNewRoundBtn"'), "tracker-tasbih.js must render #tasbihNewRoundBtn");
  assert(
    tasbihJs.includes('id="tasbihPresetSelect"') &&
    tasbihJs.includes('id="tasbihPresetMenu"') &&
    tasbihJs.includes('id="tasbihResetModalRoot"') &&
    tasbihJs.includes('id="tasbihResetConfirmBtn"') &&
    tasbihJs.includes('id="tasbihCustomModalRoot"') &&
    tasbihJs.includes('id="tasbihCustomForm"'),
    "tracker-tasbih.js must render M3 dropdown (#tasbihPresetSelect/#tasbihPresetMenu) and popup modals (#tasbihResetModalRoot, #tasbihCustomModalRoot)"
  );
  assert(
    !shellJs.includes('id="tasbihResetConfirmBox"') &&
    !shellJs.includes('id="tasbihCustomRow"') &&
    !trackerHtml.includes('id="trackerTasbihResetConfirmBox"') &&
    !trackerHtml.includes('id="trackerTasbihCustomRow"'),
    "Inline reset confirmation bar and inline custom dhikr row must be removed in favor of popup modals"
  );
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
  assert(
    !trackerHtml.includes('id="trackerTasbihCard"') &&
    !trackerHtml.includes(">مسبحة الذكر والتسبيح<") &&
    !trackerHtml.includes("tracker-tasbih-workspace") &&
    !trackerHtml.includes("tasbih-shared.css") &&
    trackerHtml.includes('id="tasbihFab"') &&
    trackerHtml.includes('aria-controls="tasbihModalRoot"'),
    "tracker.html must omit inline #trackerTasbihCard/tasbih-shared.css and render floating #tasbihFab for #tasbihModalRoot"
  );
  assert(
    !tasbihJs.includes('document.body?.dataset?.page === "tracker"'),
    "tasbih-modal.js must inject and open #tasbihModalRoot on tracker.html as well"
  );
  assert(coreJs.includes('e.code === "Space"') && coreJs.includes("lazyHooks.tapTasbih"), "core-app.js must bind guarded Space-key to lazyHooks.tapTasbih");
  assert(tasbihJs.includes("tasbih-saved-edit") && tasbihJs.includes("updateTasbihCustomPreset"), "tracker-tasbih.js must render .tasbih-saved-edit and implement updateTasbihCustomPreset");
  assert(!tasbihJs.includes('$("#tasbihModalScrim").onclick'), "Tasbih scrim click must remain locked");
  assert(!locationHubJs.includes("من −60 إلى +60 دقيقة") && locationHubJs.includes('key: "nightPrayer"'), "Manual offsets must remove ±60 hint and include nightPrayer");
  assert(TASBIH_PRESETS.custom?.name === "الذكر الحر", "TASBIH_PRESETS.custom must be named الذكر الحر");

  const storage = createMockStorage();

  withMockEnv({ globals: { localStorage: storage } }, () => {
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

    // 5. Per-dhikr count persistence: each dhikr keeps its own count independently
    const res = tapTasbih();
    assert(res && state.tasbih.count === 1, "tapTasbih must increment count after startNewTasbihRound");
    for (let i = 0; i < 4; i++) tapTasbih();
    assert(state.tasbih.presetId === "istighfar70" && state.tasbih.count === 5, "Expected istighfar70 count 5 before switching preset");

    // Switching to afw300 starts fresh at 0 (does not carry over istighfar70's 5)
    selectTasbihPreset("afw300");
    assert(state.tasbih.presetId === "afw300" && getTasbihStageInfo(state.tasbih).totalCount === 0, "Switching to afw300 must load afw300's own count (0), not carry over previous dhikr");
    for (let i = 0; i < 3; i++) tapTasbih();
    assert(state.tasbih.count === 3, "Expected afw300 count 3 after 3 taps");

    // Switching to free dhikr (custom) starts at 0 and saves its own count
    selectTasbihPreset("custom");
    assert(state.tasbih.presetId === "custom" && getTasbihStageInfo(state.tasbih).totalCount === 0, "Switching to custom must load custom's own count (0)");
    tapTasbih();
    tapTasbih();
    assert(state.tasbih.count === 2, "Expected custom count 2 after 2 taps");

    // Switching back restores each dhikr's saved count
    selectTasbihPreset("istighfar70");
    assert(state.tasbih.presetId === "istighfar70" && state.tasbih.count === 5, "Switching back to istighfar70 must restore saved count 5");
    selectTasbihPreset("afw300");
    assert(state.tasbih.presetId === "afw300" && state.tasbih.count === 3, "Switching back to afw300 must restore saved count 3");
    selectTasbihPreset("custom");
    assert(state.tasbih.presetId === "custom" && state.tasbih.count === 2, "Switching back to custom must restore saved count 2");

    // Resetting afw300 zeroes only afw300, leaving istighfar70 and custom untouched
    selectTasbihPreset("afw300");
    resetTasbih();
    assert(state.tasbih.count === 0, "resetTasbih must zero active dhikr");
    selectTasbihPreset("istighfar70");
    assert(state.tasbih.count === 5, "Resetting afw300 must not affect istighfar70's saved count");

    // Saved custom dhikr has independent count and cleans up presetProgress on delete
    const custom2 = saveTasbihCustomPreset({ label: "يا الله", target: 33 });
    assert(custom2.ok && state.tasbih.count === 0, "New custom dhikr must start at count 0");
    tapTasbih();
    tapTasbih();
    selectTasbihPreset("istighfar70");
    assert(state.tasbih.count === 5, "istighfar70 count must remain 5 after creating/tapping custom dhikr");
    selectTasbihPreset(custom2.preset.id);
    assert(state.tasbih.count === 2, "Custom dhikr must restore its own count 2");
    deleteTasbihCustomPreset(custom2.preset.id);
    assert(!Object.hasOwn(state.tasbih.presetProgress || {}, custom2.preset.id), "Deleting custom dhikr must clean up its presetProgress entry");

    // 5b. Runtime DOM verification: popup modals stack above #tasbihModalRoot, and dropdown options have no parenthesized counts
    const prevDoc = globalThis.document;
    try {
      const { doc, byId } = createMockDocument({
        page: "times",
        elements: [
          ["tasbihModalRoot", "div", { hidden: false }],
          ["tasbihResetModalRoot", "div", { hidden: true }],
          ["tasbihResetModalDialog", "div"],
          ["tasbihResetConfirmText", "p"],
          ["tasbihResetCancelBtn", "button"],
          ["tasbihResetConfirmBtn", "button"],
          ["tasbihCustomModalRoot", "div", { hidden: true }],
          ["tasbihCustomModalDialog", "div"],
          ["tasbihCustomDlgTitle", "h3"],
          ["tasbihCustomSaveLabel", "span"],
          ["tasbihCustomLabelInput", "input"],
          ["tasbihCustomTargetInput", "input"],
          ["tasbihPresetSelect", "button"],
          ["tasbihPresetLabel", "span"],
          ["tasbihPresetMenu", "div", { hidden: true }],
          ["tasbihSavedList", "div", { hidden: true }],
          ["tasbihStages", "div", { hidden: true }],
          ["tasbihCompleteBanner", "div", { hidden: true }],
          ["tasbihCompleteMsg", "span"],
          ["tasbihDhikrLabel", "div"],
          ["tasbihTapBtn", "button"],
          ["tasbihCountMain", "span"],
          ["tasbihCountSub", "span"],
          ["tasbihTotalLine", "div", { hidden: true }],
          ["tasbihRingFill", "circle"],
          ["tasbihUndoBtn", "button"],
          ["tasbihResetBtn", "button"],
          ["tasbihAddCustomBtn", "button"],
          ["tasbihDailyTotal", "span"],
          ["a11yStatus", "div"]
        ]
      });
      globalThis.document = doc;
      renderTasbihUI({ forceRebuild: true });
      const menuHtml = byId.get("tasbihPresetMenu").innerHTML || "";
      assert(menuHtml.includes("تسبيح الزهراء") && menuHtml.includes("الذكر الحر"), "Dropdown menu must render preset labels");
      assert(!menuHtml.includes("(") && !menuHtml.includes(")"), `Dropdown options must not contain parenthesized target counts, got: ${menuHtml}`);

      // Opening reset popup keeps #tasbihModalRoot open and sets it inert
      openTasbihResetConfirm("tasbih", byId.get("tasbihResetBtn"));
      assert(byId.get("tasbihResetModalRoot").hidden === false, "openTasbihResetConfirm must open #tasbihResetModalRoot");
      assert(byId.get("tasbihModalRoot").hidden === false && byId.get("tasbihModalRoot").inert === true, "Reset popup must stack above #tasbihModalRoot without closing it");
      hideTasbihResetConfirm({ restoreFocus: true });
      assert(byId.get("tasbihResetModalRoot").hidden === true && byId.get("tasbihModalRoot").inert === false, "Closing reset popup must restore #tasbihModalRoot interactivity");

      // Opening add/edit custom dhikr popup stacks above #tasbihModalRoot and pre-fills on edit
      openTasbihCustomModal({ editPresetId: origId, triggerEl: byId.get("tasbihAddCustomBtn") });
      assert(byId.get("tasbihCustomModalRoot").hidden === false && byId.get("tasbihModalRoot").inert === true, "Custom dhikr popup must open above #tasbihModalRoot");
      assert(byId.get("tasbihCustomLabelInput").value === "أستغفر الله العظيم" && byId.get("tasbihCustomTargetInput").value === "70", "Edit popup must pre-fill label and target");
      closeTasbihCustomModal({ restoreFocus: true });
      assert(byId.get("tasbihCustomModalRoot").hidden === true && byId.get("tasbihModalRoot").inert === false, "Closing custom popup must restore #tasbihModalRoot interactivity");
    } finally {
      globalThis.document = prevDoc;
    }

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
  });

  return {
    name: "tasbih-round-edit",
    ok: errors.length === 0,
    summary: "Tasbih new round, inline custom preset edit, guarded Space-key, and full-area tap mode verified",
    errors
  };
}

await runCli(import.meta.url, validateTasbihRoundEdit);
