import { statSync } from "node:fs";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  TASBIH_PRESET_ORDER,
  DEED_TASBIH_PRESETS,
  getDedicatedTasbihPresetId,
  normalizeTasbihState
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

export function validateV281Ux(datasets) {
  const { errors, assert } = createAssert();

  const calendarHtml = readText("calendar.html");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarCss = readText("assets/css/calendar.css");
  const timesJs = readText("assets/js/pages/times.js");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");

  // 1. Search (calendar.html) — Deeds accordion badge shows total deed count (not act-type count '13 نوع')
  assert(
    !calendarJs.includes('one: "نوع واحد"'),
    "assets/js/pages/calendar.js must not format #searchActsTotal as act-type count ('نوع')"
  );
  assert(
    /syncSearchActTypesSelection[\s\S]*?typesList\[0\]\?\.count|typesList\[0\]\s*&&\s*typeof\s+typesList\[0\]\.count/.test(calendarJs) &&
    /syncSearchActTypesSelection[\s\S]*?one:\s*"عمل واحد"/.test(calendarJs),
    "assets/js/pages/calendar.js syncSearchActTypesSelection must format #searchActsTotal using total deed count ('عمل')"
  );

  // 2. Search (calendar.html) — Categories dropdown label 'أصناف' visible on all screen sizes (v282)
  assert(
    /<button[^>]*id="searchCatsToggle"[^>]*>[\s\S]*?<span[^>]*id="desktopCatsTotal"[^>]*>أصناف<\/span>/.test(calendarHtml),
    "calendar.html #searchCatsToggle must display visible label 'أصناف' inside #desktopCatsTotal"
  );
  assert(
    /syncSearchCategoriesSelection[\s\S]*?summary\s*=\s*"أصناف"/.test(calendarJs),
    "assets/js/pages/calendar.js must default #desktopCatsTotal label to 'أصناف'"
  );
  assert(
    !/\.search-cats-trigger-label\{[^}]*display:\s*none/.test(calendarCss),
    "assets/css/calendar.css must never hide .search-cats-trigger-label on any screen size"
  );

  // 3. Home (index.html) — Tasbih-dedicated deed detection & direct Tasbih modal launch
  const fullData = Array.isArray(datasets?.full) ? datasets.full : [];
  const zahraItem = fullData.find(it => Number(it.id) === 413);
  const istighfar400Item = fullData.find(it => Number(it.id) === 467);
  const dhuhrTaqibItem = fullData.find(it => Number(it.id) === 4);
  const jafarPrayerItem = fullData.find(it => Number(it.id) === 35);

  assert(
    Boolean(zahraItem) && getDedicatedTasbihPresetId(zahraItem) === "zahra",
    "getDedicatedTasbihPresetId must return 'zahra' for deed #413 (تسبيح السيدة الزهراء)"
  );
  assert(
    Boolean(istighfar400Item) && getDedicatedTasbihPresetId(istighfar400Item) === "istighfar400",
    "getDedicatedTasbihPresetId must return 'istighfar400' for deed #467 (الاستغفار لزيادة العلم والمال)"
  );
  assert(
    Boolean(dhuhrTaqibItem) && getDedicatedTasbihPresetId(dhuhrTaqibItem) === null,
    "getDedicatedTasbihPresetId must return null for non-tasbih-dedicated deed #4 (تعقيب صلاة الظهر)"
  );
  assert(
    Boolean(jafarPrayerItem) && getDedicatedTasbihPresetId(jafarPrayerItem) === null,
    "getDedicatedTasbihPresetId must return null for prayer deed #35 (صلاة جعفر الطيار)"
  );

  let dedicatedCount = 0;
  for (const [idStr] of Object.entries(DEED_TASBIH_PRESETS)) {
    const item = fullData.find(it => Number(it.id) === Number(idStr));
    if (item && getDedicatedTasbihPresetId(item)) dedicatedCount++;
  }
  assert(
    dedicatedCount >= 6,
    `Expected at least 6 tasbih-dedicated deeds mapped to direct Tasbih launch, got ${dedicatedCount}`
  );

  assert(
    timesJs.includes("function openTimesDeed(") &&
    timesJs.includes("getDedicatedTasbihPresetId(") &&
    timesJs.includes("autoCloseOnComplete: true") &&
    timesJs.includes("onComplete:"),
    "assets/js/pages/times.js must route tasbih-dedicated deeds directly to openTasbihModal with autoCloseOnComplete and onComplete sync"
  );
  assert(
    !/import\s*\{[^}]*\bgetDedicatedTasbihPresetId\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/.test(timesJs),
    "assets/js/pages/times.js must access getDedicatedTasbihPresetId via StateMod namespace import (SW mid-upgrade safety)"
  );

  // 4 & 5. Tasbih custom dhikr placement right below 'الذكر الحر' & auto-hide/toast behavior
  assert(
    tasbihSharedCss.includes(".tasbih-dropdown-custom-row{"),
    "assets/css/tasbih-shared.css must style .tasbih-dropdown-custom-row inside #tasbihPresetMenu"
  );
  assert(
    !tasbihModalJs.includes("setTimeout(() => {\n        tasbihAutoCloseTimerId") &&
    !tasbihModalJs.includes("tasbihAutoCloseTimerId"),
    "assets/js/tasbih-modal.js must close deed-launched Tasbih modal immediately without setTimeout delay"
  );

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

  const toasts = [];
  const origToast = coreHooks.toast;
  coreHooks.toast = (msg, opts) => {
    toasts.push({ msg: String(msg || ""), opts });
  };

  try {
    withMockEnv(
      {
        globals: { document: doc, localStorage: mockStorage }
      },
      () => {
        state.tasbih = normalizeTasbihState({});
        renderTasbihUI({ forceRebuild: true });

        // Req 3: Add custom dhikr -> must appear inside #tasbihPresetMenu right below 'الذكر الحر' and before built-in presets, NOT outside in #tasbihSavedList
        const saved = saveTasbihCustomPreset({ label: "ذكر مخصص تجريبي", target: 2 });
        assert(saved.ok && saved.preset?.id, "saveTasbihCustomPreset must succeed");
        const menuHtml = byId.get("tasbihPresetMenu").innerHTML || "";
        const freeIdx = menuHtml.indexOf('data-preset-id="custom"');
        const customIdx = menuHtml.indexOf(`data-preset-id="${saved.preset.id}"`);
        const firstBuiltInId = TASBIH_PRESET_ORDER.find(pid => pid !== "custom");
        const builtInIdx = menuHtml.indexOf(`data-preset-id="${firstBuiltInId}"`);
        assert(
          freeIdx >= 0 && customIdx > freeIdx && builtInIdx > customIdx,
          `Custom dhikr must appear inside #tasbihPresetMenu right below 'الذكر الحر' (custom=${freeIdx}, added=${customIdx}, firstBuiltIn=${builtInIdx})`
        );
        assert(
          menuHtml.includes(`data-tasbih-custom-edit="${saved.preset.id}"`) &&
          menuHtml.includes(`data-tasbih-custom-del="${saved.preset.id}"`),
          "Custom dhikr row inside #tasbihPresetMenu must include inline edit and delete buttons"
        );
        assert(
          byId.get("tasbihSavedList").hidden === true && (byId.get("tasbihSavedList").innerHTML || "") === "",
          "#tasbihSavedList must remain hidden and empty (custom dhikrs must not duplicate outside the dropdown menu)"
        );

        // Req 5a: Selecting/switching presets in the dropdown must NOT trigger a 'تقبل الله' toast
        toasts.length = 0;
        selectTasbihPreset("zahra");
        selectTasbihPreset(saved.preset.id);
        assert(
          !toasts.some(t => t.msg.includes("تقبل الله")),
          "Selecting/switching presets in #tasbihPresetMenu must NOT emit a 'تقبل الله' toast"
        );

        // Req 5b: Deed-launched Tasbih closes immediately on completion with NO 'تقبل الله' toast and invokes onComplete
        toasts.length = 0;
        let onCompleteCalled = 0;
        openTasbihModal({
          presetId: saved.preset.id,
          autoCloseOnComplete: true,
          forceReset: true,
          onComplete: () => { onCompleteCalled++; }
        });
        assert(byId.get("tasbihModalRoot").hidden === false, "Deed-launched openTasbihModal must show #tasbihModalRoot");
        tapTasbih();
        tapTasbih();
        assert(
          byId.get("tasbihModalRoot").hidden === true,
          "Deed-launched Tasbih modal must close immediately upon completion"
        );
        assert(
          onCompleteCalled === 1,
          `Deed-launched Tasbih completion must invoke onComplete callback once (got ${onCompleteCalled})`
        );
        assert(
          !toasts.some(t => t.msg.includes("تقبل الله")),
          "Deed-launched Tasbih completion must suppress the 'تقبل الله' toast notification"
        );

        // Req 5c: Normal/regular Tasbih use (opened without autoCloseOnComplete) MUST show 'تقبل الله' toast on completion
        toasts.length = 0;
        openTasbihModal({ presetId: saved.preset.id, autoCloseOnComplete: false, forceReset: true });
        tapTasbih();
        tapTasbih();
        assert(
          byId.get("tasbihModalRoot").hidden === false,
          "Normal Tasbih modal must stay open on completion"
        );
        assert(
          toasts.some(t => t.msg.includes("تقبل الله")),
          "Normal Tasbih completion must show the 'تقبل الله' toast notification"
        );

        deleteTasbihCustomPreset(saved.preset.id);
        closeTasbihModal();
      }
    );
  } finally {
    coreHooks.toast = origToast;
  }

  // Size budgets
  const coreAppBytes = statSync(repoPath("assets/js/core-app.js")).size;
  const baseCssBytes = statSync(repoPath("assets/css/base.css")).size;
  assert(coreAppBytes < 115000, `assets/js/core-app.js exceeds 115,000 B budget: ${coreAppBytes}`);
  assert(baseCssBytes < 45000, `assets/css/base.css exceeds 45,000 B budget: ${baseCssBytes}`);

  return {
    name: "v281-ux",
    ok: errors.length === 0,
    summary: `v281 UX & Tasbih updates verified (total deed count badge, visible 'فلترة' label, in-dropdown custom dhikrs below 'الذكر الحر', ${dedicatedCount} direct-Tasbih Home deeds, immediate deed auto-hide & regular-only 'تقبل الله' toast)`,
    errors
  };
}

await runCli(import.meta.url, validateV281Ux);
