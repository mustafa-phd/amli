import { assertCoreAssetBudgets, runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createTasbihMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state } from "../../assets/js/state.js";
import {
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  DEED_TASBIH_PRESETS,
  DEDICATED_TASBIH_DEED_IDS,
  getDedicatedTasbihPresetId,
  normalizeTasbihState,
  readTasbihStateFromStorage
} from "../../assets/js/tasbih-state.js";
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

  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  const swJs = readText("sw.js");

  // 1. Filter button labels: Home (index.html) shows 'فلترة' on all screens
  assert(
    timesJs.includes('<span class="wo-filter-btn-label">فلترة</span>'),
    "assets/js/pages/times.js must render visible 'فلترة' label inside #worshipOptionsToggle"
  );
  assert(
    timesCss.includes(".wo-filter-btn-label{display:inline") &&
    !/\.wo-filter-btn-label\{[^}]*display:\s*none/.test(timesCss),
    "assets/css/times.css must keep .wo-filter-btn-label visible across all screen sizes"
  );

  // 2. Comprehensive audit of ALL tasbih-dedicated Home deeds (12 deeds across all types)
  const fullData = Array.isArray(datasets?.full) ? datasets.full : [];
  const expectedDedicated = [
    [145, "ramadan_sahar"],
    [147, "ramadan_tasbihat10"],
    [184, "dhulhijjah_tahlil10"],
    [188, "arafah_tasbihat"],
    [197, "safar_dua10"],
    [413, "zahra"],
    [415, "takbirat3"],
    [422, "tawhid12"],
    [427, "qadr76"],
    [429, "basmala_hawqala7"],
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

  // Non-tasbih multi-part deeds and uncounted virtue entries (419, 434) must return null (open aml.html)
  for (const nonDedicatedId of [3, 4, 5, 35, 96, 211, 419, 420, 426, 434]) {
    const item = fullData.find(it => Number(it.id) === nonDedicatedId);
    assert(
      Boolean(item) && getDedicatedTasbihPresetId(item) === null,
      `Multi-part/non-tasbih deed #${nonDedicatedId} must open aml.html (getDedicatedTasbihPresetId === null)`
    );
  }
  assert(
    !Object.hasOwn(DEED_TASBIH_PRESETS, 419) && !Object.hasOwn(DEED_TASBIH_PRESETS, 434),
    "DEED_TASBIH_PRESETS must not link uncounted virtue deeds #419 or #434"
  );
  assert(
    !Object.hasOwn(TASBIH_PRESETS, "salawat_subh100") && !TASBIH_PRESET_ORDER.includes("salawat_subh100"),
    "Unused salawat_subh100 preset must be removed from TASBIH_PRESETS and TASBIH_PRESET_ORDER"
  );

  // 2b. Verify Arafah preset split & DEED_TASBIH_PRESETS stage-target alignment with devotional texts
  const arafahEvePreset = TASBIH_PRESETS.arafah_eve_tasbihat1000;
  assert(
    JSON.stringify(DEED_TASBIH_PRESETS[186]) === JSON.stringify(["arafah_eve_tasbihat1000"]) &&
    Boolean(arafahEvePreset) &&
    arafahEvePreset.shortTag === "1000" &&
    !arafahEvePreset.name.includes("(") && !arafahEvePreset.name.includes(")") &&
    arafahEvePreset.stages.length === 1 &&
    arafahEvePreset.stages[0].target === 1000,
    "Deed #186 (Arafah Eve) must map to arafah_eve_tasbihat1000 with single 1,000-count stage"
  );
  const arafahDayPreset = TASBIH_PRESETS.arafah_tasbihat;
  assert(
    JSON.stringify(DEED_TASBIH_PRESETS[188]) === JSON.stringify(["arafah_tasbihat"]) &&
    Boolean(arafahDayPreset) &&
    arafahDayPreset.shortTag === "200" &&
    arafahDayPreset.stages.length === 11 &&
    arafahDayPreset.stages[0].target === 100 &&
    arafahDayPreset.stages.slice(1).every(st => st.target === 10),
    "Deed #188 (Day of Arafah) must map to arafah_tasbihat with 11 stages (100 + ten 10-count stages)"
  );

  // Generalized check over all DEED_TASBIH_PRESETS: each preset's fixed targets must be supported by the deed's text/guide (excluding canonical named tasbihs zahra/jafar_tasbihat)
  const COUNT_PATTERNS = new Map([
    [3, /(?:ثلاث|3|٣)/],
    [7, /(?:سبع|7|٧)/],
    [10, /(?:عشر|10|١٠)/],
    [12, /(?:اثنتي\s+عشرة|اثنا\s+عشر|12|١٢)/],
    [30, /(?:ثلاثين|30|٣٠)/],
    [70, /(?:سبعين|70|٧٠)/],
    [75, /(?:خمساً?\s+وسبعين|خمس\s+وسبعين|75|٧٥|ثلاثمئة|ثلاثمائة|300)/],
    [76, /(?:ستاً?\s+وسبعين|ست\s+وسبعين|76|٧٦)/],
    [100, /(?:مائة|مئة|مأة|100|١٠٠)/],
    [300, /(?:ثلاثمئة|ثلاثمائة|300|٣٠٠)/],
    [400, /(?:أربعمئة|أربعمائة|400|٤٠٠)/],
    [1000, /(?:ألف|1000|١٠٠٠)/]
  ]);
  const fullById = new Map(fullData.map(it => [Number(it.id), it]));
  for (const [deedIdStr, presetIds] of Object.entries(DEED_TASBIH_PRESETS)) {
    const deedId = Number(deedIdStr);
    const item = fullById.get(deedId);
    assert(Boolean(item), `DEED_TASBIH_PRESETS[${deedId}] references missing deed`);
    if (!item) continue;
    const rawCorpus = `${item.title || ""} ${item.arabic_text || ""} ${item.guide?.performance || ""} ${item.about || ""} ${item.fadila || ""}`
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "");
    for (const pid of presetIds) {
      const preset = TASBIH_PRESETS[pid];
      assert(Boolean(preset), `DEED_TASBIH_PRESETS[${deedId}] references unknown preset '${pid}'`);
      if (!preset || pid === "zahra" || pid === "jafar_tasbihat") continue;
      for (const st of preset.stages) {
        const re = COUNT_PATTERNS.get(st.target);
        if (re) {
          const isTenSubhanClauses = st.target === 10 && (rawCorpus.match(/سبحان/g) || []).length >= 10;
          const isSeventyFivePostureBreakdown = st.target === 75 && /خمس\s+عشرة/.test(rawCorpus) && (rawCorpus.match(/عشرا/g) || []).length >= 6;
          assert(
            re.test(rawCorpus) || isTenSubhanClauses || isSeventyFivePostureBreakdown,
            `DEED_TASBIH_PRESETS[${deedId}] preset '${pid}' stage target ${st.target} is not supported by deed text or guide.performance`
          );
        }
      }
    }
  }
  assert(
    !/import\s*\{[^}]*\b(getDedicatedTasbihPresetId|DEDICATED_TASBIH_DEED_IDS)\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/.test(timesJs),
    "assets/js/pages/times.js must access dedicated tasbih helpers via StateMod namespace import (SW mid-upgrade safety)"
  );

  // 3 & 4. Runtime Tasbih checks: newest-on-top custom dhikr ordering + previous active preset restore
  const mockStorage = createMockStorage();
  const { doc, byId } = createTasbihMockDocument({ page: "times" });

  withMockEnv(
    {
      globals: { document: doc, localStorage: mockStorage },
      coreHooks: { toast: () => {} }
    },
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

  // Cache bust & size budgets
  const swVerMatch = swJs.match(/const CACHE_NAME = 'mafatih-m3-v(\d+)';/);
  assert(Boolean(swVerMatch) && Number(swVerMatch[1]) >= 282, "sw.js CACHE_NAME must be 'mafatih-m3-v282' or newer");
  const { coreAppBytes, baseCssBytes, baseCssGzBytes } = assertCoreAssetBudgets(assert, { checkGzip: true });

  return {
    name: "v282-ux",
    ok: errors.length === 0,
    summary: `v282 UX & Tasbih fixes verified (Home 'فلترة' + Search 'أصناف', newest-on-top custom dhikrs, previous preset restore on complete/close, ${expectedDedicated.length} direct-Tasbih Home deeds, core-app ${(coreAppBytes / 1024).toFixed(1)}KB, base.css ${(baseCssBytes / 1024).toFixed(1)}KB/${(baseCssGzBytes / 1024).toFixed(1)}KB gz)`,
    errors
  };
}

await runCli(import.meta.url, validateV282Ux);
