/**
 * Consolidated Tasbih & v280-v284 UX Validator:
 * 1. Tasbih presets, DEED_TASBIH_PRESETS stage-target alignment, dedicated Home deeds, and Arafah split.
 * 2. Runtime Tasbih modal: custom dhikr CRUD, inline edit, newest-on-top ordering below 'الذكر الحر',
 *    per-preset independent progress, reset-at-0 guard, multi-section stages, full-area tap, popup modal stacking,
 *    deed-launched auto-close & previous-preset restore, and regular-only 'تقبل الله' toast.
 * 3. v280-v284 UI rules: Saved Items (#libraryQuickAddBtn), Tracker sr-only h1, Search Categories dropdown ('أصناف' & z-index layering),
 *    Home 'فلترة' label, responsive Imsakiyah button, desktop full-width top-bar labels, unbounded manual minute offsets + nightPrayer,
 *    clean Tasbih FAB (no badge/completed-sessions), and dead CSS/SVG/JS cleanup guards.
 */
import { HTML_PAGES, runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createTasbihMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage } from "./lib/mocks.mjs";
import { state, TASBIH_STATE_KEY } from "../../assets/js/state.js";
import { normalizeCalcSettings } from "../../assets/js/tz-date.js";
import AstroEngine from "../../assets/js/astro-engine.js";
import "../../assets/js/core-app.js";
import "../../assets/js/worship-history.js";
import {
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  DEED_TASBIH_PRESETS,
  DEDICATED_TASBIH_DEED_IDS,
  getDedicatedTasbihPresetId,
  normalizeTasbihState,
  getTasbihStageInfo,
  setTasbihFullAreaTap,
  readTasbihStateFromStorage
} from "../../assets/js/tasbih-state.js";
import {
  openTasbihModal,
  closeTasbihModal,
  openTasbihResetConfirm,
  hideTasbihResetConfirm,
  openTasbihCustomModal,
  closeTasbihCustomModal,
  renderTasbihUI,
  tapTasbih,
  resetTasbih,
  startNewTasbihRound,
  selectTasbihPreset,
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset
} from "../../assets/js/tasbih-modal.js";

export function validateUxTasbih(datasets) {
  const { errors, assert } = createAssert();

  const indexHtml = readText("index.html");
  const libraryHtml = readText("library.html");
  const libraryJs = readText("assets/js/pages/library.js");
  const trackerHtml = readText("tracker.html");
  const trackerCss = readText("assets/css/tracker.css");
  const settingsHtml = readText("settings.html");
  const settingsJs = readText("assets/js/pages/settings.js");
  const calendarHtml = readText("calendar.html");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarCss = readText("assets/css/calendar.css");
  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  const amlCss = readText("assets/css/aml.css");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const shellJs = readText("assets/js/shared-shell.js");
  const coreJs = readText("assets/js/core-app.js");
  const deedModalJs = readText("assets/js/deed-modal.js");
  const searchHelpersJs = readText("assets/js/search-helpers.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const stateJs = readText("assets/js/state.js");

  // === PART 1: Static UI & Cleanup Guards (v280-v284 + Tasbih UI) ===
  assert(!libraryHtml.includes("تصفح الأعمال") && !libraryHtml.includes("تصفح أعمال") && !libraryJs.includes("تصفح الأعمال") && !libraryJs.includes("تصفح أعمال"), "library.html & library.js must not contain 'تصفح الأعمال' / 'تصفح أعمال'");
  assert(/<button[^>]*id="libraryQuickAddBtn"(?![^>]*\bhidden\b)[^>]*>[\s\S]*?إضافة أعمال/.test(libraryHtml), "library.html must display #libraryQuickAddBtn ('إضافة أعمال') visibly");
  assert(!trackerHtml.includes("tracker-page-head") && !trackerHtml.includes("tracker-page-title") && /<h1[^>]*class="sr-only"[^>]*>[\s\S]*?عملي/.test(trackerHtml), "tracker.html must hide visual 'عملي' heading while preserving sr-only <h1>");

  // Search Categories dropdown, deed type count badge, z-index layering & mobile wrapping
  assert(calendarHtml.includes('class="gs-search-row"') && calendarHtml.includes('class="search-cats-dropdown"') && calendarHtml.includes('id="searchCatsToggle"') && calendarHtml.includes('aria-controls="searchCatsPanel"') && /<button[^>]*id="searchCatsToggle"[^>]*>[\s\S]*?<span[^>]*id="desktopCatsTotal"[^>]*>أصناف<\/span>/.test(calendarHtml), "calendar.html must render Categories ('أصناف') dropdown beside #globalSearchInput");
  assert(calendarCss.includes(".gs-search-row") && calendarCss.includes(".search-cats-menu") && !/\.search-cats-trigger-label\{[^}]*display:\s*none/.test(calendarCss), "calendar.css must style .gs-search-row/.search-cats-menu and never hide .search-cats-trigger-label");
  const parseZ = (css, sel) => Number(css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\{[^}]*z-index:\\s*(-?\\d+)`))?.[1]);
  const [searchCatsZ, appBarZ, bottomNavZ, tasbihFabZ, modalRootZ] = [parseZ(calendarCss, ".search-cats-menu"), parseZ(baseCss, ".app-bar"), parseZ(baseCss, ".bottom-nav"), parseZ(baseCss, ".tasbih-fab"), parseZ(overlaysCss, ".modal-root")];
  assert([searchCatsZ, appBarZ, bottomNavZ, tasbihFabZ, modalRootZ].every(Number.isFinite) && searchCatsZ > appBarZ && searchCatsZ > bottomNavZ && searchCatsZ > tasbihFabZ && searchCatsZ < modalRootZ, `.search-cats-menu z-index (${searchCatsZ}) must layer above app-bar/bottom-nav/tasbih-fab and below modal-root (${modalRootZ})`);

  const getActsSrc = calendarJs.match(/function\s+getSearchActTypes[\s\S]*?\n\}/)?.[0] || "";
  const syncActsSrc = calendarJs.match(/function\s+syncSearchActTypesSelection[\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(getActsSrc) && getActsSrc.includes("it.type") && !getActsSrc.includes("TIME_TAG_DEFS") && !getActsSrc.includes("getItemTimeTag"), "calendar.js getSearchActTypes must group by original item.type");
  assert(Boolean(syncActsSrc) && !syncActsSrc.includes('one: "عمل واحد"') && /typesList\.length\s*-\s*1/.test(syncActsSrc) && /one:\s*"نوع واحد"/.test(syncActsSrc), "calendar.js syncSearchActTypesSelection must format #searchActsTotal using deed type count ('نوع')");
  assert(/syncSearchCategoriesSelection[\s\S]*?summary\s*=\s*"أصناف"/.test(calendarJs), "calendar.js must default #desktopCatsTotal label to 'أصناف'");
  const searchWrapMediaSrc = calendarCss.match(/@media\s*\(max-width:\s*480px\)\s*,\s*\(min-width:\s*1024px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(Boolean(searchWrapMediaSrc) && /\.gs-search-row\{[^}]*flex-wrap:\s*wrap/.test(searchWrapMediaSrc) && /\.gs-sbar\{[^}]*flex:\s*1\s+1\s+216px/.test(searchWrapMediaSrc) && /\.search-cats-dropdown\{[^}]*position:\s*static[^}]*flex:\s*0\s+1\s+auto/.test(searchWrapMediaSrc) && /\.search-cats-trigger\{[^}]*max-width:\s*100%/.test(searchWrapMediaSrc) && /\.search-cats-menu\{[^}]*width:\s*min\(320px,\s*100%\)/.test(searchWrapMediaSrc), "calendar.css @media (max-width:480px), (min-width:1024px) must wrap .gs-search-row and anchor .search-cats-menu within 100%");

  // Desktop top-bar labels, Home 'فلترة' & responsive Imsakiyah button, clean Tasbih FAB across all 6 pages
  for (const page of HTML_PAGES) {
    const html = readText(page);
    assert(html.includes('class="icon-btn-label"'), `${page} must include .icon-btn-label on top-bar icon buttons`);
    assert(!html.includes("tasbihFabBadge") && !html.includes("tasbihFabCount") && !html.includes("readerTasbihFabCount") && !html.includes("tasbih-fab-badge"), `${page} must not render a count badge inside the floating Tasbih button`);
  }
  assert(/\.app-bar\{[^}]*max-width:none/.test(baseCss) && baseCss.includes(".icon-btn-label{display:none}") && /@media \(min-width:840px\)\{[\s\S]*?\.icon-btn-label\{[^}]*display:inline/.test(baseCss) && /\.reader-header\{[^}]*max-width:none/.test(amlCss), "base.css & aml.css must span full-width headers and reveal .icon-btn-label on >=840px");
  assert(timesJs.includes('<span class="wo-filter-btn-label">فلترة</span>') && timesCss.includes(".wo-filter-btn-label{display:inline") && !/\.wo-filter-btn-label\{[^}]*display:\s*none/.test(timesCss), "Home #worshipOptionsToggle must display visible 'فلترة' label across all screen sizes");
  const timetableBtnHtml = indexHtml.match(/<button\b[^>]*id="monthlyTimetableBtn"[^>]*>[\s\S]*?<\/button>/)?.[0] || "";
  assert(Boolean(timetableBtnHtml) && timetableBtnHtml.includes('aria-label="إمساكية"') && timetableBtnHtml.includes('title="إمساكية"') && timetableBtnHtml.includes('<span class="icon-btn-label">إمساكية</span>'), "index.html #monthlyTimetableBtn must have aria-label/title='إمساكية' and .icon-btn-label");
  assert(/\.header-timetable-btn\{[^}]*width:44px[^}]*min-width:44px[^}]*height:44px[^}]*padding:0/.test(timesCss) && /@media \(min-width:840px\)\{[\s\S]*?\.header-timetable-btn\{[^}]*width:auto[^}]*padding:0 12px/.test(timesCss) && !/@media \(max-width:420px\)\{[\s\S]*?\.header-timetable-btn/.test(timesCss), "times.css .header-timetable-btn must be 44x44 icon-only on <840px and labeled pill on >=840px");

  // Tasbih UI & settings & dead CSS/JS cleanup guards
  assert(tasbihSharedCss.includes(".tasbih-dropdown-trigger{") && tasbihSharedCss.includes(".tasbih-dropdown-custom-row{") && !tasbihSharedCss.includes(".tasbih-saved-select") && !tasbihSharedCss.includes(".tasbih-saved-list") && !overlaysCss.includes(".tasbih-dropdown-trigger") && !overlaysCss.includes(".tasbih-saved-select") && !trackerCss.includes(".tasbih-dropdown-trigger") && !trackerCss.includes(".tasbih-saved-select"), "tasbih-shared.css must be single source of truth for Tasbih dropdown rules");
  for (const id of ["tasbihNewRoundBtn", "tasbihPresetSelect", "tasbihPresetMenu", "tasbihResetModalRoot", "tasbihResetConfirmBtn", "tasbihCustomModalRoot", "tasbihCustomForm"]) {
    assert(tasbihModalJs.includes(`id="${id}"`), `tasbih-modal.js must render #${id}`);
  }
  assert(!shellJs.includes('id="tasbihResetConfirmBox"') && !shellJs.includes('id="tasbihCustomRow"') && !trackerHtml.includes('id="trackerTasbihResetConfirmBox"') && !trackerHtml.includes('id="trackerTasbihCustomRow"') && !shellJs.includes("اضغط للتسبيح") && !trackerHtml.includes("اضغط للتسبيح"), "Inline reset/custom rows and 'اضغط للتسبيح' must remain removed");
  assert(settingsHtml.includes('id="settingsTasbihCard"') && settingsHtml.includes('id="settingsTasbihHapticToggle"') && settingsHtml.includes('id="settingsTasbihSoundToggle"') && settingsHtml.includes('id="settingsTasbihFullTapToggle"') && settingsJs.includes("setTasbihFullAreaTap") && !shellJs.includes('id="tasbihFullTapToggle"') && !shellJs.includes('id="tasbihHapticToggle"') && !shellJs.includes('id="tasbihSoundToggle"'), "Tasbih haptic/sound/full-tap toggles must live in settings.html, not Tasbih modal");
  assert(!trackerHtml.includes('id="trackerTasbihCard"') && !trackerHtml.includes(">مسبحة الذكر والتسبيح<") && !trackerHtml.includes("tracker-tasbih-workspace") && !trackerHtml.includes("tasbih-shared.css") && trackerHtml.includes('id="tasbihFab"') && trackerHtml.includes('aria-haspopup="dialog"') && !tasbihModalJs.includes('document.body?.dataset?.page === "tracker"'), "tracker.html must use floating #tasbihFab instead of inline #trackerTasbihCard");
  assert(coreJs.includes('e.code === "Space"') && coreJs.includes("lazyHooks.tapTasbih") && tasbihModalJs.includes("tasbih-saved-edit") && tasbihModalJs.includes("updateTasbihCustomPreset") && !tasbihModalJs.includes('$("#tasbihModalScrim").onclick') && !tasbihModalJs.includes("tasbihAutoCloseTimerId"), "Tasbih modal Space-key, inline edit, locked scrim, and immediate auto-close must be intact");
  assert(!tasbihModalJs.includes("جلسات مكتملة") && !tasbihModalJs.includes("جلسة مكتملة") && !tasbihModalJs.includes("جلستان مكتملتان") && tasbihModalJs.includes("dailyTotalPill.textContent = `تسبيح اليوم: ${stats.todayDhikrTotal}`;") && !tasbihModalJs.includes("syncTasbihFabBadge") && !tasbihModalJs.includes("tasbihFabBadgeDirty") && !stateJs.includes("syncTasbihFabBadge") && !stateJs.includes("tasbihFabBadge") && !baseCss.includes(".tasbih-fab-badge"), "Tasbih completed-sessions label and FAB badge must stay removed");
  assert(!baseCss.includes("--md-sys-typescale-title-medium") && !baseCss.includes(".card-check-btn") && !baseCss.includes(".card-bm-icon") && !baseCss.includes(".lib-card-wrap.half-focus") && !timesCss.includes(".prayer-group-pre") && !timesCss.includes(".prayer-group-post") && !amlCss.includes(".reader-tasbih-launch-head") && !amlCss.includes(".reader-tasbih-launch-actions") && !tasbihSharedCss.includes(".tasbih-saved-chip") && !deedSharedCss.includes(".card-prog-foot .verify-badge") && !shellJs.includes('id="ic-content_copy"') && !coreJs.includes("getTemporalBadgeLabel") && !searchHelpersJs.includes("getTemporalBadgeLabel") && !deedModalJs.includes("getTemporalBadgeLabel") && !coreJs.includes("getCompletionAriaLabel"), "Dead CSS, SVG, and JS leftovers must stay removed");
  assert(!locationHubJs.includes("من −60 إلى +60 دقيقة") && locationHubJs.includes('key: "nightPrayer"'), "Manual offsets must remove ±60 hint and include nightPrayer");
  assert(timesJs.includes("function openTimesDeed(") && timesJs.includes("getDedicatedTasbihPresetId(") && timesJs.includes("autoCloseOnComplete: true") && timesJs.includes("onComplete:") && !/import\s*\{[^}]*\b(getDedicatedTasbihPresetId|DEDICATED_TASBIH_DEED_IDS)\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/.test(timesJs), "times.js must route dedicated tasbih deeds via StateMod namespace import");

  // === PART 2: Preset Catalog, Dedicated Deeds & Stage-Target Alignment ===
  assert(normalizeTasbihState({}).presetId === "custom" && TASBIH_PRESET_ORDER[0] === "custom" && TASBIH_PRESETS.custom?.name === "الذكر الحر", "Tasbih must default to 'custom' (الذكر الحر) first");
  assert(Object.keys(DEED_TASBIH_PRESETS).length >= 25, `DEED_TASBIH_PRESETS must map >= 25 deeds, got ${Object.keys(DEED_TASBIH_PRESETS).length}`);
  for (const pid of TASBIH_PRESET_ORDER) {
    const p = TASBIH_PRESETS[pid];
    assert(Boolean(p && p.name) && !p.name.includes("(") && !p.name.includes(")"), `Built-in preset "${pid}" must have a clean label without parentheses: "${p?.name}"`);
  }
  const fullData = Array.isArray(datasets?.full) ? datasets.full : [];
  const fullById = new Map(fullData.map(it => [Number(it.id), it]));
  const expectedDedicated = [
    [145, "ramadan_sahar"], [147, "ramadan_tasbihat10"], [184, "dhulhijjah_tahlil10"],
    [188, "arafah_tasbihat"], [413, "zahra"], [415, "takbirat3"],
    [422, "tawhid12"], [429, "basmala_hawqala7"], [467, "istighfar400"]
  ];
  for (const [id, expectedPreset] of expectedDedicated) {
    const item = fullById.get(id);
    assert(Boolean(item) && getDedicatedTasbihPresetId(item) === expectedPreset, `getDedicatedTasbihPresetId(#${id}) must return '${expectedPreset}'`);
    assert(TASBIH_PRESET_ORDER.includes(expectedPreset), `TASBIH_PRESET_ORDER must include '${expectedPreset}'`);
  }
  assert(DEDICATED_TASBIH_DEED_IDS.size >= expectedDedicated.length, "DEDICATED_TASBIH_DEED_IDS must include all dedicated deeds");
  for (const nonDedicatedId of [3, 4, 5, 35, 96, 211, 419, 420, 426, 434]) {
    const item = fullById.get(nonDedicatedId);
    assert(Boolean(item) && getDedicatedTasbihPresetId(item) === null, `Non-tasbih deed #${nonDedicatedId} must open aml.html (getDedicatedTasbihPresetId === null)`);
  }
  assert(!Object.hasOwn(DEED_TASBIH_PRESETS, 419) && !Object.hasOwn(DEED_TASBIH_PRESETS, 434) && !Object.hasOwn(TASBIH_PRESETS, "salawat_subh100") && !TASBIH_PRESET_ORDER.includes("salawat_subh100"), "Uncounted deeds #419/#434 and unused salawat_subh100 must remain unlinked/removed");

  const arafahEvePreset = TASBIH_PRESETS.arafah_eve_tasbihat1000;
  const arafahDayPreset = TASBIH_PRESETS.arafah_tasbihat;
  assert(JSON.stringify(DEED_TASBIH_PRESETS[186]) === JSON.stringify(["arafah_eve_tasbihat1000"]) && arafahEvePreset?.shortTag === "1000" && arafahEvePreset.stages.length === 1 && arafahEvePreset.stages[0].target === 1000, "Deed #186 must map to 1000-count arafah_eve_tasbihat1000");
  assert(JSON.stringify(DEED_TASBIH_PRESETS[188]) === JSON.stringify(["arafah_tasbihat"]) && arafahDayPreset?.shortTag === "200" && arafahDayPreset.stages.length === 11 && arafahDayPreset.stages[0].target === 100 && arafahDayPreset.stages.slice(1).every(st => st.target === 10), "Deed #188 must map to 11-stage arafah_tasbihat");

  const COUNT_PATTERNS = new Map([
    [3, /(?:ثلاث|3|٣)/], [7, /(?:سبع|7|٧)/], [10, /(?:عشر|10|١٠)/], [12, /(?:اثنتي\s+عشرة|اثنا\s+عشر|12|١٢)/],
    [30, /(?:ثلاثين|30|٣٠)/], [70, /(?:سبعين|70|٧٠)/], [75, /(?:خمساً?\s+وسبعين|خمس\s+وسبعين|75|٧٥|ثلاثمئة|ثلاثمائة|300)/],
    [76, /(?:ستاً?\s+وسبعين|ست\s+وسبعين|76|٧٦)/], [100, /(?:مائة|مئة|مأة|100|١٠٠)/], [300, /(?:ثلاثمئة|ثلاثمائة|300|٣٠٠)/],
    [400, /(?:أربعمئة|أربعمائة|400|٤٠٠)/], [1000, /(?:ألف|1000|١٠٠٠)/]
  ]);
  for (const [deedIdStr, presetIds] of Object.entries(DEED_TASBIH_PRESETS)) {
    const deedId = Number(deedIdStr);
    const item = fullById.get(deedId);
    assert(Boolean(item) && Array.isArray(presetIds) && presetIds.length > 0, `DEED_TASBIH_PRESETS[${deedId}] must reference existing deed with non-empty presets`);
    if (!item) continue;
    const rawCorpus = `${item.title || ""} ${item.arabic_text || ""} ${item.guide?.performance || ""} ${item.about || ""} ${item.fadila || ""}`.replace(/[\u064B-\u065F\u0670\u0640]/g, "");
    for (const pid of presetIds) {
      const preset = TASBIH_PRESETS[pid];
      assert(Boolean(preset), `DEED_TASBIH_PRESETS[${deedId}] references unknown preset '${pid}'`);
      if (!preset || pid === "zahra" || pid === "jafar_tasbihat") continue;
      for (const st of preset.stages) {
        const re = COUNT_PATTERNS.get(st.target);
        if (re) {
          const isTenSubhan = st.target === 10 && (rawCorpus.match(/سبحان/g) || []).length >= 10;
          const is75Posture = st.target === 75 && /خمس\s+عشرة/.test(rawCorpus) && (rawCorpus.match(/عشرا/g) || []).length >= 6;
          assert(re.test(rawCorpus) || isTenSubhan || is75Posture, `DEED_TASBIH_PRESETS[${deedId}] preset '${pid}' stage target ${st.target} unsupported by deed text/guide`);
        }
      }
    }
  }

  // === PART 3: Unified Runtime Tasbih & Manual Offset Checks ===
  const mockStorage = createMockStorage();
  const { doc, byId } = createTasbihMockDocument({ page: "times", modalHidden: true });
  const toasts = [];
  withMockEnv(
    {
      globals: { document: doc, localStorage: mockStorage },
      coreHooks: { toast: (msg, opts) => { toasts.push({ msg: String(msg || ""), opts }); } }
    },
    () => {
      // Reset disabled at 0 & per-preset reset isolation
      state.tasbih = normalizeTasbihState({});
      assert(state.tasbih.fullAreaTap === false, "fullAreaTap must default to false");
      renderTasbihUI({ forceRebuild: true });
      const resetBtn = byId.get("tasbihResetBtn");
      assert(resetBtn.disabled === true && resetBtn.getAttribute("aria-disabled") === "true" && openTasbihResetConfirm("tasbih", resetBtn) === false, "#tasbihResetBtn must be disabled at count 0");
      tapTasbih(); tapTasbih(); tapTasbih();
      assert(resetBtn.disabled === false && resetBtn.getAttribute("aria-disabled") === "false", "#tasbihResetBtn must enable when count > 0");
      selectTasbihPreset("zahra");
      tapTasbih(); tapTasbih();
      resetTasbih();
      assert(state.tasbih.presetId === "zahra" && state.tasbih.count === 0 && resetBtn.disabled === true, "Resetting zahra must zero zahra and re-disable reset button");
      selectTasbihPreset("custom");
      assert(state.tasbih.count === 3, "Resetting zahra must NOT clear custom preset progress");

      // Multi-section custom dhikr creation, progression, completion & backward-compatible normalization
      const multi = saveTasbihCustomPreset({ label: "تسبيح تجريبي", stages: [{ label: "سبحان الله", target: 2 }, { label: "الحمد لله", target: 2 }] });
      assert(multi.ok && multi.preset.stages?.length === 2 && getTasbihStageInfo(state.tasbih).stage.label === "سبحان الله", "saveTasbihCustomPreset must persist multi-section stages");
      tapTasbih();
      assert(tapTasbih().event === "stage" && state.tasbih.stage === 1 && state.tasbih.count === 0, "Multi-section preset must advance to stage 1");
      tapTasbih();
      assert(tapTasbih().event === "complete" && state.tasbih.completed === true, "Multi-section preset must complete after final stage");
      const norm = normalizeTasbihState({ presetId: multi.preset.id, stage: 1, count: 1, customPresets: [{ id: "custom:legacy1", label: "ذكر قديم", target: 33 }, multi.preset] });
      assert(norm.customPresets.length === 2 && norm.customPresets[0].target === 33 && !norm.customPresets[0].stages && norm.customPresets[1].stages?.length === 2, "normalizeTasbihState must preserve both legacy single-section and multi-section custom presets");

      // Inline edit preserving ID, blank label rejection, newest-on-top ordering right below 'الذكر الحر'
      const first = saveTasbihCustomPreset({ label: "سبحان الله وبحمده", target: 33 });
      assert(first.ok && first.preset.id.startsWith("custom:"), "saveTasbihCustomPreset must succeed");
      const updated = updateTasbihCustomPreset(first.preset.id, { label: "أستغفر الله العظيم", target: 70 });
      assert(updated.ok && updated.preset.id === first.preset.id && updated.preset.label === "أستغفر الله العظيم" && updated.preset.target === 70, "updateTasbihCustomPreset must update in place preserving ID");
      assert(!updateTasbihCustomPreset(first.preset.id, { label: "   ", target: 10 }).ok, "updateTasbihCustomPreset must reject blank label");
      const second = saveTasbihCustomPreset({ label: "ذكر ثانٍ أحدث", target: 2 });
      assert(second.ok && state.tasbih.customPresets[0]?.id === second.preset.id && state.tasbih.customPresets[1]?.id === first.preset.id, "Newest custom dhikr must prepend to index 0");

      const menuHtml = byId.get("tasbihPresetMenu").innerHTML || "";
      const freeIdx = menuHtml.indexOf('data-preset-id="custom"');
      const secondIdx = menuHtml.indexOf(`data-preset-id="${second.preset.id}"`);
      const firstIdx = menuHtml.indexOf(`data-preset-id="${first.preset.id}"`);
      const builtInIdx = menuHtml.indexOf('data-preset-id="zahra"');
      assert(freeIdx >= 0 && secondIdx > freeIdx && firstIdx > secondIdx && builtInIdx > firstIdx, "Dropdown order must be: الذكر الحر -> newest custom -> older custom -> built-in");
      assert(menuHtml.includes(`data-tasbih-custom-edit="${second.preset.id}"`) && menuHtml.includes(`data-tasbih-custom-del="${second.preset.id}"`) && !menuHtml.includes("(") && !menuHtml.includes(")"), "Dropdown menu must include inline edit/delete buttons and omit parenthesized counts");
      assert(byId.get("tasbihSavedList").hidden === true && (byId.get("tasbihSavedList").innerHTML || "") === "", "#tasbihSavedList must remain hidden and empty");

      // Preset switching emits no 'تقبل الله' toast; deed-launched auto-closes & restores previous preset; normal stays open with toast
      toasts.length = 0;
      selectTasbihPreset("salawat100", { forceReset: true });
      tapTasbih(); tapTasbih();
      assert(!toasts.some(t => t.msg.includes("تقبل الله")), "Switching presets must not emit 'تقبل الله' toast");

      let onCompleteCalled = 0;
      openTasbihModal({ presetId: second.preset.id, autoCloseOnComplete: true, forceReset: true, onComplete: () => { onCompleteCalled++; } });
      assert(byId.get("tasbihModalRoot").hidden === false && state.tasbih.presetId === second.preset.id, "Deed-launched openTasbihModal must open with target preset");
      tapTasbih(); tapTasbih();
      assert(byId.get("tasbihModalRoot").hidden === true && onCompleteCalled === 1 && !toasts.some(t => t.msg.includes("تقبل الله")), "Deed-launched completion must close immediately, fire onComplete once, and suppress toast");
      assert(state.tasbih.presetId === "salawat100" && state.tasbih.count === 2 && readTasbihStateFromStorage()?.presetId === "salawat100", "Deed-launched completion must restore previous active preset and count");

      openTasbihModal({ presetId: "basmala_hawqala7", autoCloseOnComplete: true, forceReset: true });
      tapTasbih();
      closeTasbihModal();
      assert(state.tasbih.presetId === "salawat100" && state.tasbih.count === 2 && readTasbihStateFromStorage()?.presetId === "salawat100", "Closing deed-launched Tasbih early must restore previous active preset");
      openTasbihModal({});
      assert(state.tasbih.presetId === "salawat100", "Re-opening via FAB must show restored previous preset");

      // Normal Tasbih completion stays open and shows 'تقبل الله' toast
      toasts.length = 0;
      openTasbihModal({ presetId: second.preset.id, autoCloseOnComplete: false, forceReset: true });
      tapTasbih(); tapTasbih();
      assert(byId.get("tasbihModalRoot").hidden === false && toasts.some(t => t.msg.includes("تقبل الله")), "Normal Tasbih completion must stay open and show 'تقبل الله' toast");

      // Popup modal stacking (reset & custom edit popups stack in top layer via native <dialog> without mutating inert)
      openTasbihResetConfirm("tasbih", byId.get("tasbihResetBtn"));
      assert(byId.get("tasbihResetModalRoot").hidden === false && byId.get("tasbihResetModalRoot").open === true && byId.get("tasbihModalRoot").hidden === false && byId.get("tasbihModalRoot").inert === false, "Reset popup must stack above #tasbihModalRoot via native dialog without mutating inert");
      hideTasbihResetConfirm({ restoreFocus: true });
      assert(byId.get("tasbihResetModalRoot").hidden === true && byId.get("tasbihResetModalRoot").open === false && byId.get("tasbihModalRoot").inert === false, "Closing reset popup must close native dialog cleanly");

      openTasbihCustomModal({ editPresetId: first.preset.id, triggerEl: byId.get("tasbihAddCustomBtn") });
      assert(byId.get("tasbihCustomModalRoot").hidden === false && byId.get("tasbihCustomModalRoot").open === true && byId.get("tasbihModalRoot").inert === false && byId.get("tasbihCustomLabelInput").value === "أستغفر الله العظيم" && byId.get("tasbihCustomTargetInput").value === "70", "Edit popup must stack above #tasbihModalRoot via native dialog and pre-fill label/target");
      closeTasbihCustomModal({ restoreFocus: true });
      assert(byId.get("tasbihCustomModalRoot").hidden === true && byId.get("tasbihCustomModalRoot").open === false && byId.get("tasbihModalRoot").inert === false, "Closing custom popup must close native dialog cleanly");

      // New round, full-area tap persistence & per-dhikr count isolation
      selectTasbihPreset("istighfar70", { forceReset: true });
      state.tasbih.count = 70; state.tasbih.completed = true;
      startNewTasbihRound();
      assert(state.tasbih.presetId === "istighfar70" && state.tasbih.count === 0 && state.tasbih.stage === 0 && state.tasbih.completed === false, "startNewTasbihRound must reset count/stage/completed while keeping preset");
      setTasbihFullAreaTap(true);
      assert(state.tasbih.fullAreaTap === true && JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}").fullAreaTap === true, "fullAreaTap must persist");
      setTasbihFullAreaTap(false);
      for (let i = 0; i < 5; i++) tapTasbih();
      selectTasbihPreset("afw300");
      assert(getTasbihStageInfo(state.tasbih).totalCount === 0, "Switching to afw300 must start at its own count 0");
      tapTasbih(); tapTasbih(); tapTasbih();
      selectTasbihPreset("istighfar70");
      assert(state.tasbih.count === 5, "Switching back to istighfar70 must restore saved count 5");

      deleteTasbihCustomPreset(second.preset.id);
      assert(!Object.hasOwn(state.tasbih.presetProgress || {}, second.preset.id), "Deleting custom dhikr must clean up presetProgress");
      deleteTasbihCustomPreset(first.preset.id);
      deleteTasbihCustomPreset(multi.preset.id);
      closeTasbihModal();

      // Unbounded manual minute offsets & Salat al-Layl offset
      const calcNorm = normalizeCalcSettings({ adjustments: { fajr: 95, maghrib: -85, nightPrayer: 25 } });
      assert(calcNorm.adjustments.fajr === 95 && calcNorm.adjustments.maghrib === -85 && calcNorm.adjustments.nightPrayer === 25, "normalizeCalcSettings must allow offsets beyond ±60 and preserve nightPrayer");
      const loc = { lat: 31.9996, lng: 44.3267, tz: "Asia/Baghdad" };
      const baseSched = AstroEngine.computeDaySchedule(loc, new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), normalizeCalcSettings({}), "Asia/Baghdad");
      const shiftedSched = AstroEngine.computeDaySchedule(loc, new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), normalizeCalcSettings({ adjustments: { nightPrayer: 25 } }), "Asia/Baghdad");
      assert(Math.round((shiftedSched.sunnah.nightPrayer.getTime() - baseSched.sunnah.nightPrayer.getTime()) / 60000) === 25, "nightPrayer adjustment must shift Salat al-Layl by +25 min");
    }
  );

  return {
    name: "ux-tasbih",
    ok: errors.length === 0,
    errors,
    summary: `Tasbih & v280-v284 UX verified (${TASBIH_PRESET_ORDER.length} presets, ${Object.keys(DEED_TASBIH_PRESETS).length} deeds linked, ${expectedDedicated.length} dedicated Home deeds, full runtime CRUD/restore/stacking, Search dropdown & cleanup guards)`
  };
}

await runCli(import.meta.url, validateUxTasbih, { loadDatasets: true });
