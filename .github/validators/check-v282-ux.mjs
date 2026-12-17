import { statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  DEED_TASBIH_PRESETS,
  DEDICATED_TASBIH_DEED_IDS,
  getDedicatedTasbihPresetId,
  normalizeTasbihState,
  readTasbihStateFromStorage
} from "../../assets/js/state.js";
import {
  openTasbihModal,
  closeTasbihModal,
  renderTasbihUI,
  tapTasbih,
  selectTasbihPreset,
  saveTasbihCustomPreset,
  deleteTasbihCustomPreset
} from "../../assets/js/tasbih-modal.js";

export function validateV282Ux(datasets) {
  const { errors, assert } = createAssert();

  const calendarHtml = readText("calendar.html");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  const swJs = readText("sw.js");

  // 1. Filter button labels: Home (index.html) shows 'فلترة' on all screens; Search (calendar.html) reverted to 'أصناف'
  assert(
    timesJs.includes('<span class="wo-filter-btn-label">فلترة</span>'),
    "assets/js/pages/times.js must render visible 'فلترة' label inside #worshipOptionsToggle"
  );
  assert(
    timesCss.includes(".wo-filter-btn-label{display:inline") &&
    !/\.wo-filter-btn-label\{[^}]*display:\s*none/.test(timesCss),
    "assets/css/times.css must keep .wo-filter-btn-label visible across all screen sizes"
  );
  assert(
    /<button[^>]*id="searchCatsToggle"[^>]*>[\s\S]*?<span[^>]*id="desktopCatsTotal"[^>]*>أصناف<\/span>/.test(calendarHtml),
    "calendar.html #searchCatsToggle must default to visible label 'أصناف'"
  );
  assert(
    /syncSearchCategoriesSelection[\s\S]*?summary\s*=\s*"أصناف"/.test(calendarJs),
    "assets/js/pages/calendar.js must default #desktopCatsTotal to 'أصناف'"
  );

  // 2. Comprehensive audit of ALL tasbih-dedicated Home deeds (14 deeds across all types)
  const fullData = Array.isArray(datasets?.full) ? datasets.full : [];
  const expectedDedicated = [
    [145, "ramadan_sahar"],
    [147, "ramadan_tasbihat10"],
    [184, "dhulhijjah_tahlil10"],
    [188, "arafah_tasbihat"],
    [197, "safar_dua10"],
    [413, "zahra"],
    [415, "takbirat3"],
    [419, "tasbihat4"],
    [422, "tawhid12"],
    [427, "qadr76"],
    [429, "basmala_hawqala7"],
    [434, "salawat_subh100"],
    [436, "shukr100"],
    [467, "istighfar400"]
  ];
  for (const [id, expectedPreset] of expectedDedicated) {
    const item = fullData.find(it => Number(it.id) === id);
    assert(Boolean(item), `Expected deed #${id} to exist in mafatih_full.json`);
    const pid = item ? getDedicatedTasbihPresetId(item) : null;
    assert(
      pid === expectedPreset,
      `getDedicatedTasbihPresetId(#${id}) must return '${expectedPreset}', got '${pid}'`
    );
    const preset = TASBIH_PRESETS[expectedPreset];
    assert(
      Boolean(preset && preset.name && !preset.name.includes("(") && !preset.name.includes(")")),
      `Preset '${expectedPreset}' must exist and have no parentheses in name: '${preset?.name}'`
    );
    assert(
      TASBIH_PRESET_ORDER.includes(expectedPreset),
      `TASBIH_PRESET_ORDER must include '${expectedPreset}'`
    );
  }
  assert(
    DEDICATED_TASBIH_DEED_IDS.size >= expectedDedicated.length,
    `DEDICATED_TASBIH_DEED_IDS must include all ${expectedDedicated.length} dedicated deeds`
  );

  // Non-tasbih multi-part deeds must still return null (open aml.html)
  for (const nonDedicatedId of [3, 4, 5, 35, 96, 211, 420, 426]) {
    const item = fullData.find(it => Number(it.id) === nonDedicatedId);
    assert(
      Boolean(item) && getDedicatedTasbihPresetId(item) === null,
      `Multi-part/non-tasbih deed #${nonDedicatedId} must open aml.html (getDedicatedTasbihPresetId === null)`
    );
  }
  assert(
    !/import\s*\{[^}]*\b(getDedicatedTasbihPresetId|DEDICATED_TASBIH_DEED_IDS)\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/.test(timesJs),
    "assets/js/pages/times.js must access dedicated tasbih helpers via StateMod namespace import (SW mid-upgrade safety)"
  );

  // 3 & 4. Runtime Tasbih checks: newest-on-top custom dhikr ordering + previous active preset restore
  const mockStorage = createMockStorage();
  const { doc, byId } = createMockDocument({
    page: "times",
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

  const origToast = coreHooks.toast;
  coreHooks.toast = () => {};

  try {
    withMockEnv(
      { globals: { document: doc, localStorage: mockStorage } },
      () => {
        state.tasbih = normalizeTasbihState({});
        renderTasbihUI({ forceRebuild: true });

        // Req 2: Adding first then second custom dhikr -> newest appears ABOVE previous custom dhikr
        const first = saveTasbihCustomPreset({ label: "ذكر أول", target: 10 });
        const second = saveTasbihCustomPreset({ label: "ذكر ثانٍ أحدث", target: 20 });
        assert(first.ok && second.ok, "Both custom dhikr saves must succeed");
        assert(
          state.tasbih.customPresets[0]?.id === second.preset.id &&
          state.tasbih.customPresets[1]?.id === first.preset.id,
          "Newest custom dhikr must be prepended to index 0 above previously added custom dhikrs"
        );
        const menuHtml = byId.get("tasbihPresetMenu").innerHTML || "";
        const freeIdx = menuHtml.indexOf('data-preset-id="custom"');
        const secondIdx = menuHtml.indexOf(`data-preset-id="${second.preset.id}"`);
        const firstIdx = menuHtml.indexOf(`data-preset-id="${first.preset.id}"`);
        const builtInIdx = menuHtml.indexOf('data-preset-id="zahra"');
        assert(
          freeIdx >= 0 && secondIdx > freeIdx && firstIdx > secondIdx && builtInIdx > firstIdx,
          `Dropdown order must be: الذكر الحر (${freeIdx}) -> newest custom (${secondIdx}) -> older custom (${firstIdx}) -> built-in (${builtInIdx})`
        );

        // Req 3a: Completing a deed-launched Tasbih restores previous active preset (and its count)
        selectTasbihPreset("salawat100", { forceReset: true });
        tapTasbih();
        tapTasbih();
        assert(state.tasbih.presetId === "salawat100" && state.tasbih.count === 2, "User active preset should be salawat100 at count 2");

        openTasbihModal({ presetId: "takbirat3", autoCloseOnComplete: true, forceReset: true });
        assert(state.tasbih.presetId === "takbirat3", "Deed-launched Tasbih must switch to takbirat3 while open");
        tapTasbih();
        tapTasbih();
        tapTasbih();
        assert(byId.get("tasbihModalRoot").hidden === true, "Deed-launched Tasbih must auto-hide upon completion");
        assert(
          state.tasbih.presetId === "salawat100" && state.tasbih.count === 2,
          `Completing deed-launched Tasbih must restore previous preset 'salawat100' (count 2), got '${state.tasbih.presetId}' (count ${state.tasbih.count})`
        );
        const persistedAfterComplete = readTasbihStateFromStorage();
        assert(
          persistedAfterComplete?.presetId === "salawat100",
          `Persisted tasbih presetId after completion must be 'salawat100', got '${persistedAfterComplete?.presetId}'`
        );

        // Req 3b: Closing a deed-launched Tasbih early without completing ALSO restores previous active preset
        openTasbihModal({ presetId: "basmala_hawqala7", autoCloseOnComplete: true, forceReset: true });
        assert(state.tasbih.presetId === "basmala_hawqala7", "Deed-launched Tasbih must switch to basmala_hawqala7");
        tapTasbih();
        closeTasbihModal();
        assert(
          state.tasbih.presetId === "salawat100" && state.tasbih.count === 2,
          `Closing deed-launched Tasbih early must restore previous preset 'salawat100', got '${state.tasbih.presetId}'`
        );
        const persistedAfterClose = readTasbihStateFromStorage();
        assert(
          persistedAfterClose?.presetId === "salawat100",
          `Persisted tasbih presetId after manual close must be 'salawat100', got '${persistedAfterClose?.presetId}'`
        );

        // Req 3c: Opening via FAB (no presetId) now shows the restored previous preset
        openTasbihModal({});
        assert(
          state.tasbih.presetId === "salawat100",
          `Re-opening Tasbih via FAB must display restored preset 'salawat100', got '${state.tasbih.presetId}'`
        );
        closeTasbihModal();

        deleteTasbihCustomPreset(second.preset.id);
        deleteTasbihCustomPreset(first.preset.id);
      }
    );
  } finally {
    coreHooks.toast = origToast;
  }

  // Cache bust & size budgets
  const swVerMatch = swJs.match(/const CACHE_NAME = 'mafatih-m3-v(\d+)';/);
  assert(Boolean(swVerMatch) && Number(swVerMatch[1]) >= 282, "sw.js CACHE_NAME must be 'mafatih-m3-v282' or newer");
  const coreAppBytes = statSync(repoPath("assets/js/core-app.js")).size;
  const baseCssBuf = readText("assets/css/base.css");
  const baseCssBytes = statSync(repoPath("assets/css/base.css")).size;
  const baseCssGzBytes = gzipSync(Buffer.from(baseCssBuf, "utf8"), { level: 9 }).length;
  assert(coreAppBytes < 115000, `assets/js/core-app.js exceeds 115,000 B budget: ${coreAppBytes}`);
  assert(baseCssBytes < 45000, `assets/css/base.css exceeds 45,000 B raw budget: ${baseCssBytes}`);
  assert(baseCssGzBytes < 8500, `assets/css/base.css exceeds 8,500 B gz9 budget: ${baseCssGzBytes}`);

  return {
    name: "v282-ux",
    ok: errors.length === 0,
    summary: `v282 UX & Tasbih fixes verified (Home 'فلترة' + Search 'أصناف', newest-on-top custom dhikrs, previous preset restore on complete/close, ${expectedDedicated.length} direct-Tasbih Home deeds, core-app ${(coreAppBytes / 1024).toFixed(1)}KB, base.css ${(baseCssBytes / 1024).toFixed(1)}KB/${(baseCssGzBytes / 1024).toFixed(1)}KB gz)`,
    errors
  };
}

await runCli(import.meta.url, validateV282Ux);
