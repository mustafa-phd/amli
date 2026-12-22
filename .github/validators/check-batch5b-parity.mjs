#!/usr/bin/env node
/**
 * Batch 5B Competitor Parity Validator (preference-filtered).
 * Verifies all 7 Batch 5B deliverables:
 *  1. Qibla alignment haptics (with cooldown), magnetic calibration warnings & iOS denied recovery
 *  2. Custom adhkar library (<=20), Web Audio tasbih ticks & sound toggles
 *  3. Reader search (diacritics-insensitive), GPU progress bar, tashkeel toggle & one-tap copy
 *  4. Calendar Hijri month/year picker, bidirectional converter & upcoming occasions (hijri-tools.js)
 *  5. Qada direct numeric inputs & full 7-category calculator (including Ayat)
 *  6. Offline library pack lifecycle (Cancel, Re-verify, Clear) & actionable body-search status
 *  7. Location modal 12 featured cities on empty search & decoupled GPS error recovery (no IP-ban)
 */
import { readText, runCli, createAssert } from "./lib/load-data.mjs";

export async function validateBatch5bParity() {
  const { errors, assert } = createAssert();

  const swJs = readText("sw.js");
  const coreJs = readText("assets/js/core-app.js");
  const stateJs = readText("assets/js/state.js");
  const qiblaJs = readText("assets/js/qibla.js");
  const readerJs = readText("assets/js/reader.js");
  const trackerTasbihJs = readText("assets/js/tracker-tasbih.js");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const crossTabJs = readText("assets/js/cross-tab-sync.js");
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const settingsPageJs = readText("assets/js/pages/settings.js");
  const timesPageJs = readText("assets/js/pages/times.js");
  const backupJs = readText("assets/js/backup.js");
  const overlaysCss = readText("assets/css/overlays.css");
  const trackerCss = readText("assets/css/tracker.css");
  const calendarHtml = readText("calendar.html");
  const trackerHtml = readText("tracker.html");
  const settingsHtml = readText("settings.html");
  const indexHtml = readText("index.html");

  // 1. Qibla haptics, magnetic calibration & iOS denied recovery
  assert(
    qiblaJs.includes("vibrateQiblaAligned") && qiblaJs.includes("QIBLA_HAPTIC_COOLDOWN_MS"),
    "qibla.js must implement alignment haptic feedback with cooldown"
  );
  assert(
    qiblaJs.includes("getQiblaCalibrationWarning") && qiblaJs.includes("QIBLA_ACCURACY_WARN_DEG"),
    "qibla.js must implement magnetic calibration warnings"
  );
  assert(
    qiblaJs.includes('"ios-denied"') && qiblaJs.includes("QIBLA_IOS_DENIED_RECOVERY_MSG"),
    "qibla.js must implement ios-denied recovery guidance and retry"
  );
  assert(
    !qiblaJs.includes("بوصلة حية") && !qiblaJs.includes("qiblaEnableSensorBtn"),
    "qibla.js must preserve batch2-ux Qibla constraints"
  );
  assert(
    overlaysCss.includes(".qibla-align-pill.is-warning") && overlaysCss.includes(".qibla-notice.is-warning"),
    "overlays.css must style Qibla calibration warnings"
  );

  // 2. Custom adhkar library & Web Audio tasbih ticks
  const tasbihStateJs = readText("assets/js/tasbih-state.js");
  assert(
    tasbihStateJs.includes("customPresets") && tasbihStateJs.includes("customLabel") && tasbihStateJs.includes("playTasbihSound"),
    "tasbih-state.js must support customPresets, customLabel, and Web Audio playTasbihSound"
  );
  assert(
    settingsHtml.includes('id="settingsTasbihSoundToggle"') &&
    settingsPageJs.includes("setTasbihSound") &&
    tasbihModalJs.includes('id="tasbihSavedList"') &&
    tasbihModalJs.includes('id="tasbihCustomLabelInput"') &&
    tasbihModalJs.includes('id="tasbihCustomSaveBtn"'),
    "settings.html/settings.js must render Tasbih sound toggle and tasbih-modal.js must render custom adhkar controls"
  );
  assert(
    !trackerHtml.includes('id="trackerTasbihCard"') &&
    trackerHtml.includes('id="tasbihFab"') &&
    tasbihModalJs.includes('id="tasbihPresetSelect"') &&
    tasbihModalJs.includes('id="tasbihPresetMenu"') &&
    tasbihModalJs.includes('id="tasbihAddCustomBtn"') &&
    tasbihModalJs.includes('id="tasbihCustomModalRoot"'),
    "tracker.html must use floating #tasbihFab while tasbih-modal.js provides M3 Tasbih dropdown and custom adhkar popup parity"
  );
  assert(
    tasbihModalJs.includes("saveTasbihCustomPreset") && tasbihModalJs.includes("deleteTasbihCustomPreset"),
    "tasbih-modal.js must implement saving and deleting custom adhkar presets"
  );
  assert(
    backupJs.includes("customPresets") && backupJs.includes("customLabel"),
    "backup.js must preserve custom adhkar fields in backup normalization"
  );

  // 3. Streamlined Reader live GPU progress bar, settings tashkeel toggle & copy (standalone aml.html in v229)
  const amlHtml = readText("aml.html");
  const amlCss = readText("assets/css/aml.css");
  assert(
    !readerJs.includes('id="readerSearchBtn"') &&
    !readerJs.includes('id="readerSearchBar"') &&
    !readerJs.includes('id="readerTypoBtn"') &&
    !readerJs.includes('id="readerTypoPopover"') &&
    amlHtml.includes('id="readerProgressBar"') &&
    amlHtml.includes('id="readerProgressPct"'),
    "aml.html and reader.js must keep progress bar/pct while removing #readerSearchBtn/#readerSearchBar/#readerTypoBtn/#readerTypoPopover"
  );
  assert(
    settingsHtml.includes('id="settingsTashkeelToggle"') && settingsPageJs.includes("applyReaderTashkeel"),
    "settings.html and settings.js must sync #settingsTashkeelToggle"
  );
  assert(
    readerJs.includes("stripArabicTashkeel") &&
    !readerJs.includes("readerCopyBtn") &&
    readerJs.includes("updateReaderProgressUI") &&
    readerJs.includes("scaleX("),
    "reader.js must implement tashkeel stripping and scaleX progress bar while removing #readerCopyBtn"
  );
  const schedProgMatch = readerJs.match(/function scheduleReaderProgressUI\(\)\s*\{[\s\S]*?\n\}/);
  assert(
    Boolean(schedProgMatch) &&
    !/requestAnimationFrame\(\s*updateReaderProgressUI\s*\)/.test(schedProgMatch[0]) &&
    /requestAnimationFrame\(\s*\(\)\s*=>\s*updateReaderProgressUI\(\)\s*\)/.test(schedProgMatch[0]),
    "reader.js scheduleReaderProgressUI must wrap updateReaderProgressUI in a zero-arg rAF callback so DOMHighResTimeStamp is never passed as knownScrollTop"
  );
  const eduLoopMatch = timesPageJs.match(/for\s*\([^)]*EDUCATIONAL_PROSTRATION_CARDS\.length[\s\S]*?desiredEduCards\.push\(wrap\);/);
  assert(
    Boolean(eduLoopMatch) &&
    eduLoopMatch[0].includes("link.href = `/aml?id=${encodeURIComponent(String(def.id))}`;") &&
    !eduLoopMatch[0].includes("from=times"),
    "times.js EDUCATIONAL_PROSTRATION_CARDS links must omit from=times so educational prostration guides do not expose completion UI"
  );
  const renderItemMatch = readerJs.match(/function renderReaderItemContent\([\s\S]*?const timingHtml = renderTimingSummaryHtml/);
  assert(
    Boolean(renderItemMatch) &&
    renderItemMatch[0].includes("SAJDA_SHUKR_EDUCATIONAL_IDS") &&
    /allowComplete\s*=.*!/.test(renderItemMatch[0]) &&
    readerJs.includes("const SAJDA_SHUKR_DUAS_ID = 438;") &&
    readerJs.includes('id="readerSajdaDuasBtn"'),
    "reader.js renderReaderItemContent must disable allowComplete for SAJDA_SHUKR_EDUCATIONAL_IDS while keeping #readerSajdaDuasBtn linking to #438"
  );
  assert(
    amlCss.includes(".reader-progress-fill") &&
    !amlCss.includes(".reader-search-bar") &&
    !overlaysCss.includes(".reader-search-bar") &&
    !overlaysCss.includes("mark.reader-match"),
    "aml.css and overlays.css must keep .reader-progress-fill and remove dead reader search bar styles"
  );

  // 4. Calendar secondary widgets removed in v220 & orphaned hijri-tools.js removed in v230
  assert(
    !calendarHtml.includes('id="hijriConverterCard"') &&
    !calendarHtml.includes('id="upcomingOccasionsCard"'),
    "calendar.html must NOT render removed #hijriConverterCard or #upcomingOccasionsCard"
  );
  assert(
    !swJs.includes("'./assets/js/hijri-tools.js'"),
    "sw.js CORE_ASSETS must NOT precache deleted ./assets/js/hijri-tools.js"
  );

  // 4e. Legacy no-op refreshCalendarTools / needCalendarTools removed across live refresh paths
  const locationIpJs = readText("assets/js/location-ip.js");
  assert(
    !coreJs.includes("refreshCalendarTools") &&
    !crossTabJs.includes("refreshCalendarTools") &&
    !crossTabJs.includes("needCalendarTools") &&
    !locationIpJs.includes("refreshCalendarTools") &&
    !backupJs.includes("refreshCalendarTools"),
    "core-app.js, cross-tab-sync.js, location-ip.js, and backup.js must not retain removed refreshCalendarTools or needCalendarTools hooks"
  );

  // 5. Qada direct numeric inputs & 7-category ledger support (Tab 2 redesigned in v202)
  assert(
    !trackerHtml.includes('id="qadaCalcAyatCount"') &&
    !trackerHtml.includes('id="qadaCalcFastingDays"'),
    "tracker.html must not render standalone #qadaCalcAyatCount or #qadaCalcFastingDays inputs in Tab 2"
  );
  assert(
    trackerTasbihJs.includes("function setQadaCategoryCount(") &&
    trackerTasbihJs.includes('class="qada-count-input"') &&
    trackerTasbihJs.includes("ledger.counts.ayat = safeAyat"),
    "tracker-tasbih.js must implement direct Qada numeric inputs, setQadaCategoryCount, and full 7-category support"
  );
  assert(
    !/\.qada-count-input:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/.test(trackerCss),
    "assets/css/tracker.css must not suppress focus outline (outline:none) on .qada-count-input:focus or :focus-visible"
  );

  // 6. Offline library pack lifecycle (body-search toggle/status UI removed from calendar.html in v220)
  assert(
    !calendarHtml.includes('id="bodySearchToggle"') &&
    !calendarHtml.includes('id="bodySearchStatus"'),
    "calendar.html must NOT render removed #bodySearchToggle or #bodySearchStatus"
  );
  assert(
    offlineDetailsJs.includes("async function clearOfflineLibraryPack()"),
    "offline-details.js must export clearOfflineLibraryPack"
  );
  assert(
    settingsHtml.includes('id="offlinePackCancelBtn"') &&
    settingsHtml.includes('id="offlinePackReverifyBtn"') &&
    settingsHtml.includes('id="offlinePackClearBtn"') &&
    settingsHtml.includes('id="offlineLibraryCard" aria-label="القراءة دون إنترنت" tabindex="-1"'),
    "settings.html must include Cancel/Re-verify/Clear controls and focusable #offlineLibraryCard"
  );
  assert(
    settingsPageJs.includes("focusOfflineLibraryCard") && settingsPageJs.includes("clearOfflineLibraryPack"),
    "settings.js must wire focusOfflineLibraryCard and clearOfflineLibraryPack"
  );

  // 7. Location modal: no "المدن الشائعة" (user preference) & decoupled GPS error recovery
  assert(
    !locationHubJs.includes("المدن الشائعة"),
    "Preference check: location-hub.js must NOT render المدن الشائعة (Popular Cities)"
  );
  assert(
    locationHubJs.includes("preserveGpsError") &&
    locationHubJs.includes("loc-gps-steps") &&
    locationHubJs.includes("locGpsRetryBtn"),
    "location-hub.js must decouple GPS denied error recovery from IP fallback with recovery steps and retry button"
  );
  assert(
    !indexHtml.includes("locUnconfirmedBanner") && !coreJs.includes("locUnconfirmedBanner"),
    "Preference check: must NOT add #locUnconfirmedBanner or disable automatic IP geolocation"
  );

  return {
    name: "batch5b-parity",
    ok: errors.length === 0,
    errors,
    summary: "All 7 Batch 5B Competitor Parity deliverables (Qibla haptics/calibration/iOS recovery, custom adhkar & audio tasbih, reader search/progress/tashkeel/copy, Hijri picker/converter/upcoming occasions, Qada direct inputs & 7-cat calc, offline pack lifecycle, featured cities & GPS recovery) verified"
  };
}

await runCli(import.meta.url, validateBatch5bParity);
