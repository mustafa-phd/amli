import { statSync } from "node:fs";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  DEED_TASBIH_PRESETS,
  normalizeTasbihState,
  getTasbihStageInfo
} from "../../assets/js/state.js";
import {
  openTasbihModal,
  closeTasbihModal,
  openTasbihResetConfirm,
  renderTasbihUI,
  tapTasbih,
  resetTasbih,
  selectTasbihPreset,
  saveTasbihCustomPreset,
  deleteTasbihCustomPreset
} from "../../assets/js/tasbih-modal.js";

export function validateV280Ux() {
  const { errors, assert } = createAssert();

  // 1. Saved Items (library.html & library.js)
  const libraryHtml = readText("library.html");
  const libraryJs = readText("assets/js/pages/library.js");
  assert(
    !libraryHtml.includes("تصفح الأعمال") && !libraryHtml.includes("تصفح أعمال"),
    "library.html must not contain 'تصفح الأعمال' / 'تصفح أعمال'"
  );
  assert(
    !libraryJs.includes("تصفح الأعمال") && !libraryJs.includes("تصفح أعمال"),
    "assets/js/pages/library.js must not contain 'تصفح الأعمال' / 'تصفح أعمال'"
  );
  assert(
    /<button[^>]*id="libraryQuickAddBtn"(?![^>]*\bhidden\b)[^>]*>[\s\S]*?إضافة أعمال/.test(libraryHtml),
    "library.html must display #libraryQuickAddBtn ('إضافة أعمال') visibly without hidden attribute"
  );

  // 2. Tracker (tracker.html)
  const trackerHtml = readText("tracker.html");
  assert(
    !trackerHtml.includes("tracker-page-head") && !trackerHtml.includes("tracker-page-title"),
    "tracker.html must remove the visible 'عملي' heading and icon block"
  );
  assert(
    /<h1[^>]*class="sr-only"[^>]*>[\s\S]*?عملي/.test(trackerHtml),
    "tracker.html must preserve accessible sr-only <h1> for screen readers"
  );

  // 3. Search Categories Dropdown (calendar.html & calendar.css)
  const calendarHtml = readText("calendar.html");
  const calendarCss = readText("assets/css/calendar.css");
  assert(
    calendarHtml.includes('class="gs-search-row"') &&
    calendarHtml.includes('class="search-cats-dropdown"') &&
    calendarHtml.includes('id="searchCatsToggle"') &&
    calendarHtml.includes('aria-controls="searchCatsPanel"'),
    "calendar.html must render Categories ('تصنيفات') as a dropdown beside #globalSearchInput"
  );
  assert(
    calendarCss.includes(".gs-search-row") && calendarCss.includes(".search-cats-menu"),
    "assets/css/calendar.css must style .gs-search-row and .search-cats-menu"
  );

  // 4. Desktop top-bar labels & full-width header across all 6 pages
  const pages = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html", "aml.html"];
  for (const page of pages) {
    const html = readText(page);
    assert(
      html.includes('class="icon-btn-label"'),
      `${page} must include .icon-btn-label text labels on top-bar icon buttons for desktop screens`
    );
  }
  const baseCss = readText("assets/css/base.css");
  const amlCss = readText("assets/css/aml.css");
  assert(
    /\.app-bar\{[^}]*max-width:none/.test(baseCss),
    "assets/css/base.css .app-bar must span full available width (max-width:none)"
  );
  assert(
    /@media \(min-width:840px\)\{[\s\S]*?\.icon-btn-label\{[^}]*display:inline/.test(baseCss),
    "assets/css/base.css must reveal .icon-btn-label on desktop (>=840px)"
  );
  assert(
    /\.reader-header\{[^}]*max-width:none/.test(amlCss),
    "assets/css/aml.css .reader-header must span full available width (max-width:none)"
  );

  // 5. Tasbih default, deed-required presets, reset-at-0, current-preset-only reset, multi-section custom dhikr, and deed auto-close
  assert(
    normalizeTasbihState({}).presetId === "custom" && TASBIH_PRESET_ORDER[0] === "custom",
    "Tasbih must default to 'custom' (الذكر الحر) and list it first"
  );
  assert(
    Object.keys(DEED_TASBIH_PRESETS).length >= 25,
    `DEED_TASBIH_PRESETS must map deed-required tasbihs, got ${Object.keys(DEED_TASBIH_PRESETS).length}`
  );
  for (const pid of TASBIH_PRESET_ORDER) {
    const p = TASBIH_PRESETS[pid];
    assert(Boolean(p && p.name), `TASBIH_PRESETS must contain "${pid}"`);
    assert(
      !p.name.includes("(") && !p.name.includes(")"),
      `Built-in preset "${pid}" label must not contain parenthesized counts: "${p.name}"`
    );
  }
  for (const [deedId, presetIds] of Object.entries(DEED_TASBIH_PRESETS)) {
    assert(Array.isArray(presetIds) && presetIds.length > 0, `DEED_TASBIH_PRESETS[${deedId}] must be a non-empty array`);
    for (const pid of presetIds) {
      assert(Object.hasOwn(TASBIH_PRESETS, pid), `DEED_TASBIH_PRESETS[${deedId}] references unknown preset "${pid}"`);
    }
  }

  // Runtime Tasbih checks
  const mockStorage = createMockStorage();
  const { doc, byId } = createMockDocument({
    page: "aml",
    elements: [
      ["tasbihModalRoot", "div", { hidden: true }],
      ["tasbihModalDialog", "div"],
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
      ["tasbihCustomTargetGroup", "div"],
      ["tasbihCustomStagesList", "div", { hidden: true }],
      ["tasbihCustomAddStageBtn", "button"],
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

  withMockEnv(
    {
      globals: { document: doc, localStorage: mockStorage }
    },
    () => {
      state.tasbih = normalizeTasbihState({});
      renderTasbihUI({ forceRebuild: true });

      // Reset disabled at 0 & openTasbihResetConfirm returns false
      const resetBtn = byId.get("tasbihResetBtn");
      assert(
        resetBtn.disabled === true && resetBtn.getAttribute("aria-disabled") === "true",
        "#tasbihResetBtn must be disabled with aria-disabled='true' when count is 0"
      );
      assert(
        openTasbihResetConfirm("tasbih", resetBtn) === false,
        "openTasbihResetConfirm must return false when count is 0"
      );

      // Tap custom 3 times, switch to zahra and tap 2 times, reset zahra -> custom must retain 3!
      tapTasbih();
      tapTasbih();
      tapTasbih();
      assert(resetBtn.disabled === false && resetBtn.getAttribute("aria-disabled") === "false", "#tasbihResetBtn must enable when count > 0");
      selectTasbihPreset("zahra");
      tapTasbih();
      tapTasbih();
      resetTasbih();
      assert(state.tasbih.presetId === "zahra" && state.tasbih.count === 0, "Resetting zahra must zero zahra count");
      assert(resetBtn.disabled === true, "#tasbihResetBtn must re-disable after resetting to 0");
      selectTasbihPreset("custom");
      assert(state.tasbih.count === 3, `Resetting zahra must NOT clear custom preset progress (expected 3, got ${state.tasbih.count})`);

      // Multi-section custom dhikr creation, progression, completion, and backward-compatible normalization
      const multi = saveTasbihCustomPreset({
        label: "تسبيح تجريبي",
        stages: [
          { label: "سبحان الله", target: 2 },
          { label: "الحمد لله", target: 2 }
        ]
      });
      assert(multi.ok && Array.isArray(multi.preset.stages) && multi.preset.stages.length === 2, "saveTasbihCustomPreset must persist multi-section stages");
      assert(getTasbihStageInfo(state.tasbih).stage.label === "سبحان الله", "Multi-section preset must start at stage 0");
      tapTasbih();
      const stageEv = tapTasbih();
      assert(stageEv.event === "stage" && state.tasbih.stage === 1 && state.tasbih.count === 0, "Multi-section preset must advance to stage 1");
      tapTasbih();
      const completeEv = tapTasbih();
      assert(completeEv.event === "complete" && state.tasbih.completed === true, "Multi-section preset must complete after final stage");

      // Legacy single-section + multi-section normalization round-trip
      const norm = normalizeTasbihState({
        presetId: multi.preset.id,
        stage: 1,
        count: 1,
        customPresets: [
          { id: "custom:legacy1", label: "ذكر قديم", target: 33 },
          multi.preset
        ]
      });
      assert(
        norm.customPresets.length === 2 &&
        norm.customPresets[0].target === 33 &&
        !norm.customPresets[0].stages &&
        Array.isArray(norm.customPresets[1].stages) &&
        norm.customPresets[1].stages.length === 2,
        "normalizeTasbihState must preserve both legacy single-section and new multi-section custom presets"
      );

      // Deed-launched auto-close on completion
      openTasbihModal({ presetId: multi.preset.id, autoCloseOnComplete: true, forceReset: true });
      assert(byId.get("tasbihModalRoot").hidden === false, "openTasbihModal must show #tasbihModalRoot");
      tapTasbih();
      tapTasbih();
      tapTasbih();
      tapTasbih();
      assert(byId.get("tasbihModalRoot").hidden === true, "Deed-launched Tasbih modal must auto-hide on completion");

      deleteTasbihCustomPreset(multi.preset.id);
      closeTasbihModal();
    }
  );

  // 6. Asset size budgets
  const coreAppBytes = statSync(repoPath("assets/js/core-app.js")).size;
  const baseCssBytes = statSync(repoPath("assets/css/base.css")).size;
  assert(coreAppBytes < 115000, `assets/js/core-app.js exceeds 115,000 B budget: ${coreAppBytes}`);
  assert(baseCssBytes < 45000, `assets/css/base.css exceeds 45,000 B budget: ${baseCssBytes}`);

  return {
    name: "v280-ux",
    ok: errors.length === 0,
    summary: `v280 UX & Tasbih updates verified (${TASBIH_PRESET_ORDER.length} presets, ${Object.keys(DEED_TASBIH_PRESETS).length} deeds linked, multi-section custom dhikr, disabled reset-at-0, full-width labeled desktop top-bar, Categories dropdown)`,
    errors
  };
}

await runCli(import.meta.url, validateV280Ux);
