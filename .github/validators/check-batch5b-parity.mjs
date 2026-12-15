#!/usr/bin/env node
/**
 * Batch 5B Competitor Parity Validator (preference-filtered).
 * Verifies all 7 Batch 5B deliverables + v163 cache lockstep:
 *  1. Qibla alignment haptics (with cooldown), magnetic calibration warnings & iOS denied recovery
 *  2. Custom adhkar library (<=20), Web Audio tasbih ticks & sound toggles
 *  3. Reader search (diacritics-insensitive), GPU progress bar, tashkeel toggle & one-tap copy
 *  4. Calendar Hijri month/year picker, bidirectional converter & upcoming occasions (hijri-tools.js)
 *  5. Qada direct numeric inputs & full 7-category calculator (including Ayat)
 *  6. Offline library pack lifecycle (Cancel, Re-verify, Clear) & actionable body-search status
 *  7. Location modal 12 featured cities on empty search & decoupled GPS error recovery (no IP-ban)
 *  8. Lockstep v163 cache version & DETAIL_CACHE_NAME preservation
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_ROOT } from "./lib/load-data.mjs";

function readText(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

export async function validateBatch5bParity() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const swJs = readText("sw.js");
  const coreJs = readText("assets/js/core-app.js");
  const stateJs = readText("assets/js/state.js");
  const shellJs = readText("assets/js/shared-shell.js");
  const qiblaJs = readText("assets/js/qibla.js");
  const readerJs = readText("assets/js/reader.js");
  const trackerTasbihJs = readText("assets/js/tracker-tasbih.js");
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const hijriToolsJs = readText("assets/js/hijri-tools.js");
  const calendarPageJs = readText("assets/js/pages/calendar.js");
  const settingsPageJs = readText("assets/js/pages/settings.js");
  const backupJs = readText("assets/js/backup.js");
  const overlaysCss = readText("assets/css/overlays.css");
  const calendarHtml = readText("calendar.html");
  const trackerHtml = readText("tracker.html");
  const settingsHtml = readText("settings.html");
  const indexHtml = readText("index.html");
  const libraryHtml = readText("library.html");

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
  assert(
    stateJs.includes("customPresets") && stateJs.includes("customLabel") && stateJs.includes("playTasbihSound"),
    "state.js must support customPresets, customLabel, and Web Audio playTasbihSound"
  );
  assert(
    shellJs.includes('id="tasbihSoundToggle"') &&
    shellJs.includes('id="tasbihSavedList"') &&
    shellJs.includes('id="tasbihCustomLabelInput"') &&
    shellJs.includes('id="tasbihCustomSaveBtn"'),
    "shared-shell.js must render Tasbih sound toggle and custom adhkar controls"
  );
  assert(
    trackerHtml.includes('id="trackerTasbihSoundToggle"') &&
    trackerHtml.includes('id="trackerTasbihSavedList"') &&
    trackerHtml.includes('id="trackerTasbihCustomLabelInput"') &&
    trackerHtml.includes('id="trackerTasbihCustomSaveBtn"'),
    "tracker.html must provide inline Tasbih sound toggle and custom adhkar parity"
  );
  assert(
    trackerTasbihJs.includes("saveTasbihCustomPreset") && trackerTasbihJs.includes("deleteTasbihCustomPreset"),
    "tracker-tasbih.js must implement saving and deleting custom adhkar presets"
  );
  assert(
    backupJs.includes("customPresets") && backupJs.includes("customLabel"),
    "backup.js must preserve custom adhkar fields in backup normalization"
  );

  // 3. Reader search, live GPU progress bar, tashkeel toggle & copy
  assert(
    shellJs.includes('id="readerSearchBtn"') &&
    shellJs.includes('id="readerSearchBar"') &&
    shellJs.includes('id="readerProgressBar"') &&
    shellJs.includes('id="readerProgressPct"') &&
    shellJs.includes('id="readerTashkeelToggle"'),
    "shared-shell.js must render reader search bar, progress bar/pct, and tashkeel toggle"
  );
  assert(
    settingsHtml.includes('id="settingsTashkeelToggle"') && settingsPageJs.includes("applyReaderTashkeel"),
    "settings.html and settings.js must sync #settingsTashkeelToggle"
  );
  assert(
    readerJs.includes("stripArabicTashkeel") &&
    readerJs.includes("applyReaderSearchHighlight") &&
    readerJs.includes("readerCopyBtn") &&
    readerJs.includes("updateReaderProgressUI") &&
    readerJs.includes("scaleX("),
    "reader.js must implement diacritics-insensitive search, tashkeel toggle, copy button, and scaleX progress bar"
  );
  assert(
    overlaysCss.includes(".reader-progress-fill") &&
    overlaysCss.includes(".reader-search-bar") &&
    overlaysCss.includes("mark.reader-match"),
    "overlays.css must contain reader progress and search highlight styles"
  );

  // 4. Calendar Hijri picker, bidirectional converter & upcoming occasions
  assert(
    calendarHtml.includes('<link rel="modulepreload" href="./assets/js/hijri-tools.js">') &&
    calendarHtml.includes('id="calMonthSelect"') &&
    calendarHtml.includes('id="calYearSelect"') &&
    calendarHtml.includes('id="hijriConverterCard"') &&
    calendarHtml.includes('id="upcomingOccasionsCard"'),
    "calendar.html must include hijri-tools.js modulepreload, Hijri picker, converter, and upcoming occasions card"
  );
  assert(
    calendarPageJs.includes("../hijri-tools.js") &&
    calendarPageJs.includes("renderUpcomingOccasionsCard") &&
    calendarPageJs.includes("runHijriToGregorianConversion") &&
    calendarPageJs.includes("runGregorianToHijriConversion"),
    "calendar.js must wire hijri-tools.js picker, bidirectional converter, and upcoming occasions"
  );
  assert(
    swJs.includes("'./assets/js/hijri-tools.js'"),
    "sw.js CORE_ASSETS must precache ./assets/js/hijri-tools.js"
  );
  assert(
    hijriToolsJs.includes("HIJRI_PICKER_MIN_YEAR = 1300") && hijriToolsJs.includes("HIJRI_PICKER_MAX_YEAR = 1600"),
    "hijri-tools.js must define 1300..1600 Hijri picker bounds"
  );

  // Runtime unit check on hijri-tools.js
  const hijriTools = await import(path.join(REPO_ROOT, "assets/js/hijri-tools.js"));
  assert(hijriTools.clampHijriYear(1200) === 1300, "clampHijriYear lower bound failed");
  assert(hijriTools.clampHijriYear(1700) === 1600, "clampHijriYear upper bound failed");
  assert(hijriTools.clampHijriDay(1448, 7, 30, () => 29) === 29, "clampHijriDay monthLen clamp failed");
  const mockOcc = hijriTools.getUpcomingAnnualOccasions(
    { year: 1448, month: 7, day: 10 },
    { hijri: { "7-13": { daytime: [101], eve_after_sunset: [] }, "7-1": { daytime: [102], eve_after_sunset: [] } } },
    new Map([[101, { id: 101, title: "ولادة أمير المؤمنين" }], [102, { id: 102, title: "أول رجب" }]]),
    {
      limit: 5,
      monthLenFn: () => 30,
      diffHijriDaysFn: (a, b) => (b.year - a.year) * 354 + (b.month - a.month) * 30 + (b.day - a.day),
      isPublishableFn: () => true,
      hijriMonths: ["محرم", "صفر", "ربيع الأول", "ربيع الثاني", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"]
    }
  );
  assert(
    mockOcc.length === 2 && mockOcc[0].day === 13 && mockOcc[0].daysUntil === 3 && mockOcc[1].year === 1449,
    "getUpcomingAnnualOccasions must sort chronologically and wrap past dates to next Hijri year"
  );

  // 5. Qada direct numeric inputs & full 7-category calculator
  assert(
    trackerHtml.includes('id="qadaCalcAyatCount"'),
    "tracker.html must include #qadaCalcAyatCount in Qada duration calculator"
  );
  assert(
    trackerTasbihJs.includes("function setQadaCategoryCount(") &&
    trackerTasbihJs.includes('class="qada-count-input"') &&
    trackerTasbihJs.includes("ledger.counts.ayat = safeAyat"),
    "tracker-tasbih.js must implement direct Qada numeric inputs, setQadaCategoryCount, and full 7-category set overwrite"
  );

  // 6. Offline library pack lifecycle & actionable body-search status
  assert(
    calendarPageJs.includes("settings.html?from=calendar#offlineLibraryCard") &&
    calendarPageJs.includes("gs-body-status-link"),
    "calendar.js must provide actionable body-search status link to settings.html?from=calendar#offlineLibraryCard"
  );
  assert(
    offlineDetailsJs.includes("async function clearOfflineLibraryPack()") &&
    offlineDetailsJs.includes('DETAIL_CACHE_NAME = "mafatih-details-v6"'),
    "offline-details.js must export clearOfflineLibraryPack and preserve mafatih-details-v6"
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

  // 7. Location modal featured cities & decoupled GPS error recovery (preference-adapted)
  assert(
    locationHubJs.includes("المدن الشائعة") && locationHubJs.includes("c.featured === true"),
    "location-hub.js must render featured cities under المدن الشائعة on empty search"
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

  // 8. Lockstep v163 cache version
  assert(swJs.includes("const CACHE_NAME = 'mafatih-m3-v163';"), "sw.js CACHE_NAME must be mafatih-m3-v163");
  assert(swJs.includes("const DETAIL_CACHE_NAME = 'mafatih-details-v6';"), "sw.js DETAIL_CACHE_NAME must remain mafatih-details-v6");
  assert(coreJs.includes('OVERLAYS_CSS_HREF = "./assets/css/overlays.css?v=163"'), "core-app.js OVERLAYS_CSS_HREF must be ?v=163");
  for (const [name, html] of [
    ["index.html", indexHtml],
    ["calendar.html", calendarHtml],
    ["library.html", libraryHtml],
    ["tracker.html", trackerHtml],
    ["settings.html", settingsHtml]
  ]) {
    assert(html.includes("?v=163") && !html.includes("?v=162"), `${name} must use lockstep ?v=163`);
  }

  return {
    name: "batch5b-parity",
    ok: errors.length === 0,
    errors,
    summary: "All 7 Batch 5B Competitor Parity deliverables (Qibla haptics/calibration/iOS recovery, custom adhkar & audio tasbih, reader search/progress/tashkeel/copy, Hijri picker/converter/upcoming occasions, Qada direct inputs & 7-cat calc, offline pack lifecycle, featured cities & GPS recovery) and v163 lockstep verified"
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await validateBatch5bParity();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}: ${res.errors.length} error(s)`);
    for (const e of res.errors) console.error(" - " + e);
    process.exit(1);
  }
}
