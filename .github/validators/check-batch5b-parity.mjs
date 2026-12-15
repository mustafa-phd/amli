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
import { readJson, readText, repoPath, runCli, createAssert } from "./lib/load-data.mjs";

export async function validateBatch5bParity() {
  const { errors, assert } = createAssert();

  const swJs = readText("sw.js");
  const coreJs = readText("assets/js/core-app.js");
  const stateJs = readText("assets/js/state.js");
  const shellJs = readText("assets/js/shared-shell.js");
  const qiblaJs = readText("assets/js/qibla.js");
  const readerJs = readText("assets/js/reader.js");
  const trackerTasbihJs = readText("assets/js/tracker-tasbih.js");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const crossTabJs = readText("assets/js/cross-tab-sync.js");
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const hijriToolsJs = readText("assets/js/hijri-tools.js");
  const calendarPageJs = readText("assets/js/pages/calendar.js");
  const settingsPageJs = readText("assets/js/pages/settings.js");
  const backupJs = readText("assets/js/backup.js");
  const overlaysCss = readText("assets/css/overlays.css");
  const trackerCss = readText("assets/css/tracker.css");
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
    settingsHtml.includes('id="settingsTasbihSoundToggle"') &&
    settingsPageJs.includes("setTasbihSound") &&
    tasbihModalJs.includes('id="tasbihSavedList"') &&
    tasbihModalJs.includes('id="tasbihCustomLabelInput"') &&
    tasbihModalJs.includes('id="tasbihCustomSaveBtn"'),
    "settings.html/settings.js must render Tasbih sound toggle and tasbih-modal.js must render custom adhkar controls"
  );
  assert(
    trackerHtml.includes('id="trackerTasbihPresetSelect"') &&
    trackerHtml.includes('id="trackerTasbihPresetMenu"') &&
    trackerHtml.includes('id="trackerTasbihSavedList"') &&
    trackerHtml.includes('id="trackerTasbihAddCustomBtn"') &&
    trackerHtml.includes('aria-controls="tasbihCustomModalRoot"'),
    "tracker.html must provide M3 Tasbih dropdown and custom adhkar popup parity"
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
    readerJs.includes('id="readerSearchBtn"') &&
    readerJs.includes('id="readerSearchBar"') &&
    readerJs.includes('id="readerProgressBar"') &&
    readerJs.includes('id="readerProgressPct"') &&
    readerJs.includes('id="readerTashkeelToggle"'),
    "reader.js must render reader search bar, progress bar/pct, and tashkeel toggle"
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
  const hijriTools = await import(repoPath("assets/js/hijri-tools.js"));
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

  // Real-data regression checks for upcoming occasions: Laylat al-Ragha'ib, Nowruz, canonical titles, and Dhu al-Hijjah dedup
  const realBuckets = readJson("data/hijri_day_buckets.json");
  const realIndex = readJson("data/mafatih_index.json");
  const realById = new Map(realIndex.map(it => [it.id, it]));
  const HIJRI_MONTHS_AR = ["محرم", "صفر", "ربيع الأول", "ربيع الثاني", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"];
  const { hijriToGregorian, gregorianKeyToHijriKey, monthLen, diffHijriDays, isPublishablePractice } = await import(repoPath("assets/js/core-app.js"));
  const realOccOpts = (limit = 10) => ({
    limit,
    monthLenFn: monthLen,
    diffHijriDaysFn: diffHijriDays,
    isPublishableFn: isPublishablePractice,
    hijriMonths: HIJRI_MONTHS_AR,
    hijriToGregorianFn: hijriToGregorian,
    gregorianKeyToHijriKeyFn: gregorianKeyToHijriKey,
    hijriOffset: 0
  });

  // 4a. Laylat al-Ragha'ib (ID 106, 1st Thursday eve of Rajab) must appear when starting in late Jumada II
  const raghaibOcc = hijriTools.getUpcomingAnnualOccasions({ year: 1448, month: 6, day: 28 }, realBuckets, realById, realOccOpts(8));
  assert(
    raghaibOcc.some(o => o.itemIds.includes(106)),
    "getUpcomingAnnualOccasions must include Laylat al-Ragha'ib (ID 106) from hijri_month_weekday_occ"
  );

  // 4b. Nowruz (ID 210, March 21) must appear when starting shortly before March 21
  const preNowruzHijri = hijriTools.convertGregorianIsoToHijri("2027-03-19", {
    gregorianKeyToHijriKeyFn: gregorianKeyToHijriKey,
    hijriOffset: 0,
    hijriMonths: HIJRI_MONTHS_AR
  });
  const nowruzOcc = preNowruzHijri
    ? hijriTools.getUpcomingAnnualOccasions({ year: preNowruzHijri.year, month: preNowruzHijri.month, day: preNowruzHijri.day }, realBuckets, realById, realOccOpts(8))
    : [];
  const nowruzMatches = nowruzOcc.filter(o => o.itemIds.includes(210));
  assert(
    nowruzMatches.length === 1,
    `getUpcomingAnnualOccasions must include Nowruz (ID 210) exactly once from solar_date (got ${nowruzMatches.length})`
  );

  // 4b2. Nisan water (ID 211, solar_range 4-14..5-13) must not emit duplicate or standalone upcoming occasion entries
  const preNisanHijri = hijriTools.convertGregorianIsoToHijri("2026-04-10", {
    gregorianKeyToHijriKeyFn: gregorianKeyToHijriKey,
    hijriOffset: 0,
    hijriMonths: HIJRI_MONTHS_AR
  });
  const nisanWindowOcc = preNisanHijri
    ? hijriTools.getUpcomingAnnualOccasions({ year: preNisanHijri.year, month: preNisanHijri.month, day: preNisanHijri.day }, realBuckets, realById, realOccOpts(15))
    : [];
  const nisanEntries = nisanWindowOcc.filter(o => o.itemIds.includes(211));
  assert(
    nisanEntries.length === 0,
    `getUpcomingAnnualOccasions must not emit Nisan solar_range (ID 211) as upcoming occasion entries (got ${nisanEntries.length})`
  );

  // 4c. Canonical titles for 15 Shaban, 19/21/23 Ramadan, Arafah (12-9), and Eid al-Adha (12-10)
  const shabanOcc = hijriTools.getUpcomingAnnualOccasions({ year: 1448, month: 8, day: 15 }, realBuckets, realById, realOccOpts(3));
  assert(
    shabanOcc[0] && shabanOcc[0].month === 8 && shabanOcc[0].day === 15 && shabanOcc[0].primaryTitle.includes("النصف من شعبان"),
    `15 Shaban primaryTitle must be canonical observance title (got: ${shabanOcc[0]?.primaryTitle})`
  );

  const ramadanOcc = hijriTools.getUpcomingAnnualOccasions({ year: 1448, month: 9, day: 19 }, realBuckets, realById, realOccOpts(10));
  const r19 = ramadanOcc.find(o => o.month === 9 && o.day === 19);
  const r21 = ramadanOcc.find(o => o.month === 9 && o.day === 21);
  const r23 = ramadanOcc.find(o => o.month === 9 && o.day === 23);
  assert(r19 && r19.primaryTitle.includes("التاسع عشر"), `19 Ramadan primaryTitle must be canonical (got: ${r19?.primaryTitle})`);
  assert(r21 && r21.primaryTitle.includes("الحادي والعشرين"), `21 Ramadan primaryTitle must be canonical (got: ${r21?.primaryTitle})`);
  assert(r23 && r23.primaryTitle.includes("الثالثة والعشرين"), `23 Ramadan primaryTitle must be canonical (got: ${r23?.primaryTitle})`);

  // 4d. Deduplicated Dhu al-Hijjah slots: starting before Dhu al-Hijjah must not flood 6 slots with duplicate 1-10 Dhu al-Hijjah titles
  const dhulHijjahOcc = hijriTools.getUpcomingAnnualOccasions({ year: 1448, month: 11, day: 29 }, realBuckets, realById, realOccOpts(6));
  const arafahEntry = dhulHijjahOcc.find(o => o.month === 12 && o.day === 9);
  const adhaEntry = dhulHijjahOcc.find(o => o.month === 12 && o.day === 10);
  const ghadirEntry = dhulHijjahOcc.find(o => o.month === 12 && o.day === 18);
  assert(
    arafahEntry && arafahEntry.primaryTitle.includes("عرفة"),
    `Dhu al-Hijjah upcoming 6 slots must include Arafah with canonical title (got: ${JSON.stringify(dhulHijjahOcc.map(o => `${o.month}-${o.day}:${o.primaryTitle}`))})`
  );
  assert(
    adhaEntry && adhaEntry.primaryTitle.includes("عيد الأضحى"),
    `Dhu al-Hijjah upcoming 6 slots must include Eid al-Adha with canonical title (got: ${adhaEntry?.primaryTitle})`
  );
  assert(
    Boolean(ghadirEntry),
    `Dhu al-Hijjah upcoming 6 slots must collapse 1-10 range duplicates so Eid al-Ghadir (12-18) is visible`
  );

  // 4e. Calendar refreshCalendarTools wiring & city-timezone converter defaults
  const locationIpJs = readText("assets/js/location-ip.js");
  assert(
    calendarPageJs.includes("TzDate.getCivilDateKey(new Date(), getActiveTimeZone())") &&
    calendarPageJs.includes("gInput.dataset.userEdited") &&
    calendarPageJs.includes("function refreshCalendarTools()") &&
    calendarPageJs.includes("refreshCalendarTools,"),
    "pages/calendar.js must seed #convGregInput via TzDate.getCivilDateKey, track userEdited, and export refreshCalendarTools"
  );
  assert(
    coreJs.includes("const refreshCalendarTools =") &&
    coreJs.includes('"refreshCalendarTools"') &&
    crossTabJs.includes("needCalendarTools") &&
    locationIpJs.includes("refreshCalendarTools()") &&
    backupJs.includes("refreshCalendarTools()"),
    "core-app.js, location-ip.js, and backup.js must wire refreshCalendarTools across all live refresh paths"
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
  assert(
    !/\.qada-count-input:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/.test(trackerCss),
    "assets/css/tracker.css must not suppress focus outline (outline:none) on .qada-count-input:focus or :focus-visible"
  );

  // 6. Offline library pack lifecycle & actionable body-search status
  assert(
    calendarPageJs.includes("settings.html?from=calendar#offlineLibraryCard") &&
    calendarPageJs.includes("gs-body-status-link"),
    "calendar.js must provide actionable body-search status link to settings.html?from=calendar#offlineLibraryCard"
  );
  assert(
    offlineDetailsJs.includes("async function clearOfflineLibraryPack()") &&
    offlineDetailsJs.includes('DETAIL_CACHE_NAME = "mafatih-details-v10"'),
    "offline-details.js must export clearOfflineLibraryPack and preserve mafatih-details-v10"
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

  // 8. DETAIL_CACHE_NAME preservation (lockstep ?v= checks live in check-cache-bust.mjs)
  assert(swJs.includes("const DETAIL_CACHE_NAME = 'mafatih-details-v10';"), "sw.js DETAIL_CACHE_NAME must remain mafatih-details-v10");

  return {
    name: "batch5b-parity",
    ok: errors.length === 0,
    errors,
    summary: "All 7 Batch 5B Competitor Parity deliverables (Qibla haptics/calibration/iOS recovery, custom adhkar & audio tasbih, reader search/progress/tashkeel/copy, Hijri picker/converter/upcoming occasions, Qada direct inputs & 7-cat calc, offline pack lifecycle, featured cities & GPS recovery) verified"
  };
}

await runCli(import.meta.url, validateBatch5bParity);
