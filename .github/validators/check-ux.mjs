/**
 * Consolidated UX, Accessibility, Reader, Tasbih & Page-Level UX Validator.
 */
import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { HTML_PAGES, runCli, readJson, readText, repoPath, walkFiles, createAssert, runSourceChecks, withPatched, validatorResult,
  createMockElement, createMockTextNode, createMockDocument, createNotificationMockDocument, createTasbihMockDocument, withMockEnv, createMockStorage, installMockNotification, createFakeFrameScheduler, createFakeIdleScheduler, createFakeTimerScheduler, createMockResizeObserver, runInVmSandbox, runThemeBootSandbox, stripEsmSyntax, createMockEventTarget, createMockMatchMedia, createNullQueryDoc, CITY_PRESETS, applyCityState
} from "./lib/harness.mjs";

function wireQuerySelector(el, mapOrEntries, fallback = null) {
  const map = mapOrEntries instanceof Map ? mapOrEntries : new Map(Object.entries(mapOrEntries));
  const orig = fallback === true && typeof el.querySelector === "function" ? el.querySelector.bind(el) : fallback;
  el.querySelector = sel => (map.has(sel) ? map.get(sel) : (typeof orig === "function" ? orig(sel) : null));
  return map;
}
import { showTopLayerPopover, hideTopLayerPopover, openNativeDialog, closeNativeDialog } from "../../assets/js/shell-dom.js";
import { getFastingDayInfo } from "../../assets/js/tz-calc.js";
import { computeMonthlyTimetable } from "../../assets/js/imsakiyah-modal.js";
import { openStationModal } from "../../assets/js/pages/times-interactions.js";
import { relocateFocusBeforeStateChange } from "../../assets/js/ui-helpers.js";
import { toggleItemInCollection } from "../../assets/js/collections-prefs.js";
import { buildCalendarPrerenderData } from "./build-min-assets.mjs";

function extractCssRules(css, { skipMedia } = {}) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let i = 0;
  const len = clean.length;

  function scanBlock(endIdx) {
    while (i < endIdx) {
      while (i < endIdx && /\s/.test(clean[i])) i++;
      if (i >= endIdx) break;
      const start = i;
      while (i < endIdx && clean[i] !== "{" && clean[i] !== "}") i++;
      if (i >= endIdx || clean[i] === "}") {
        i++;
        continue;
      }
      const selector = clean.slice(start, i).trim();
      i++;
      let depth = 1;
      const bodyStart = i;
      while (i < endIdx && depth > 0) {
        if (clean[i] === "{") depth++;
        else if (clean[i] === "}") depth--;
        i++;
      }
      const bodyEnd = i - 1;
      if (/^@media\b/i.test(selector)) {
        if (typeof skipMedia === "function" && skipMedia(selector)) continue;
        const saved = i;
        i = bodyStart;
        scanBlock(bodyEnd);
        i = saved;
      } else if (/^@supports\b/i.test(selector)) {
        const saved = i;
        i = bodyStart;
        scanBlock(bodyEnd);
        i = saved;
      } else if (!selector.startsWith("@")) {
        rules.push({ selector, body: clean.slice(bodyStart, bodyEnd) });
      }
    }
  }

  scanBlock(len);
  return rules;
}

function* iterCssDeclarations(body) {
  for (const raw of body.split(";")) {
    const idx = raw.indexOf(":");
    if (idx === -1) continue;
    yield [raw.slice(0, idx).trim().toLowerCase(), raw.slice(idx + 1).trim()];
  }
}
import AstroEngine from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import TzDate, { normalizeCalcSettings } from "../../assets/js/tz-calc.js";
import { appendNodesInFrames, cancelNodeBatch, reconcileNodesInFrames, reconcileDeedRowList, createDeedFilterToolbarShell } from "../../assets/js/shell-dom.js";
import { state, coreHooks, lazyHooks, normalizeAlertPrefs, HIJRI_OFFSET_KEY, TASBIH_STATE_KEY, WORSHIP_HISTORY_KEY, DEFAULT_COLLECTION_ID, COLLECTIONS_KEY, formatArCount, normalizeUiDigits, isolateLtr, parseSavedLocationRecord, readSavedLocation, normalizeTimerFilters as normalizeStateTimerFilters } from "../../assets/js/state.js";
import { GREGORIAN_MONTHS_AR, formatGregorianDateAr, formatGregorianTimestampAr, stripArabicTashkeel, bindTablistKeyboard, preserveFocusAcrossRender, createDismissibleDropdown } from "../../assets/js/ui-helpers.js";
import {
  fmtTimeWithSeconds, formatApproxCoords, syncLocationUI, normalizeHijriOffset,
  openHijriAdjustModal, getAccordionItems, toast, dismissToast, closeModal,
  computeAutoHijriDate, DEFAULT_CALC_SETTINGS, precomputeSearchFields, handleCrossTabStorageEvent
} from "../../assets/js/core-app.js";
import { getTodayWorshipDhikrStats } from "../../assets/js/worship-history.js";
import "../../assets/js/cross-tab-sync.js";
import { saveAlertPrefs, syncNotifBtn, handleNotifBtnClick, handleNotifEnableClick, handleNotifDisableClick } from "../../assets/js/notif-ui.js";
import { formatCoordFallbackLabel } from "../../assets/js/location-ip.js";
import { TASBIH_ELIGIBLE_DEED_IDS, buildDeedUrl, splitReaderArabicSegments, renderReaderArabicSegmentsHtml, flushPendingReaderArabicChunks, renderReaderItemContent, refreshReaderTextDisplay, closeReader } from "../../assets/js/pages/aml.js";
import { getCitationPendingNoticeText, renderProvenanceHtml, renderActSourcePopoverHtml } from "../../assets/js/provenance-popover.js";
import {
  TASBIH_PRESETS, TASBIH_PRESET_ORDER, DEED_TASBIH_PRESETS,
  getDedicatedTasbihPresetId, normalizeTasbihState, getTasbihStageInfo, setTasbihFullAreaTap, readTasbihStateFromStorage
} from "../../assets/js/tasbih-state.js";
import {
  openTasbihModal, closeTasbihModal, openTasbihResetConfirm, hideTasbihResetConfirm,
  openTasbihCustomModal, closeTasbihCustomModal, renderTasbihUI, tapTasbih, undoTasbih,
  resetTasbih, startNewTasbihRound, selectTasbihPreset, saveTasbihCustomPreset,
  updateTasbihCustomPreset, deleteTasbihCustomPreset
} from "../../assets/js/tasbih-modal.js";
import { DEED_PICKER_PAGE_SIZE, LIBRARY_GRID_PAGE_SIZE, renderLibraryTab, openCollectionDeedPickerModal, setLibrarySearchQuery, filterLibraryItems } from "../../assets/js/pages/library.js";
import { computeItemSearchFields, createFacetOrderCache, getCanonicalShelf, getSafeMainSearchText, getSearchQuerySpec, matchesItemSearchQuery, normArSearch, sortSearchMatches } from "../../assets/js/search-helpers.js";
import { compileHomeDeedQuery, getShelfDeedSearchHay, loadSearchHelpersModule, matchesHomeDeedQuery, populateDrawerList, sortHomeDeedMatches, syncDeedFilterToolbar } from "../../assets/js/pages/times-interactions.js";

const PrayerTiming = AstroEngine;

// --- Core UX, Reader, Tasbih & Accessibility Validator ---

function runThemeBoot({ pathname, theme = "light", sepia = false }) {
  const storageEntries = new Map();
  if (theme) storageEntries.set("mafatih_theme", theme);
  storageEntries.set("mafatih_reader_prefs", JSON.stringify({ fontSize: 17, lineHeight: 2.15, sepia }));
  const { theme: appliedTheme, readerSurface, themeMeta } = runThemeBootSandbox({ pathname, storageEntries });
  return { theme: appliedTheme, readerSurface, themeMeta };
}

export async function validateUxCore(datasets) {
  const { errors, assert, jsonEq } = createAssert();

  const sources = Object.fromEntries([
    ["swJs", "sw.js"], ["coreJs", "assets/js/core-app.js"], ["stateJs", "assets/js/state.js"], ["shellDomJs", "assets/js/shell-dom.js"],
    ["notifUiJs", "assets/js/notif-ui.js"], ["hijriModalJs", "assets/js/imsakiyah-modal.js"], ["qiblaJs", "assets/js/qibla.js"],
    ["locationHubJs", "assets/js/location-hub.js"], ["locationIpJs", "assets/js/location-ip.js"], ["timesJs", "assets/js/pages/times.js"],
    ["timesSectionsJs", "assets/js/pages/times-sections.js"], ["timesInteractionsJs", "assets/js/pages/times-interactions.js"], ["worshipScheduleJs", "assets/js/worship-engine.js"],
    ["worshipHistoryJs", "assets/js/worship-history.js"], ["catalogStoreJs", "assets/js/catalog-store.js"], ["calendarJs", "assets/js/pages/calendar.js"],
    ["libraryJs", "assets/js/pages/library.js"], ["settingsJs", "assets/js/pages/settings.js"], ["trackerJs", "assets/js/pages/tracker.js"],
    ["amlJs", "assets/js/pages/aml.js"], ["tasbihModalJs", "assets/js/tasbih-modal.js"], ["tasbihStateJs", "assets/js/tasbih-state.js"],
    ["deedModalJs", "assets/js/provenance-popover.js"], ["backupJs", "assets/js/backup.js"], ["crossTabJs", "assets/js/cross-tab-sync.js"],
    ["offlineDetailsJs", "assets/js/catalog-sync.js"], ["prefsJs", "assets/js/collections-prefs.js"], ["searchHelpersJs", "assets/js/search-helpers.js"],
    ["baseCss", "assets/css/base.css"], ["overlaysCss", "assets/css/overlays.css"], ["deedSharedCss", "assets/css/deed-shared.css"],
    ["timesCss", "assets/css/times.css"], ["trackerCss", "assets/css/tracker.css"], ["calendarCss", "assets/css/calendar.css"],
    ["settingsCss", "assets/css/settings.css"], ["amlCss", "assets/css/aml.css"], ["indexHtml", "index.html"], ["calendarHtml", "calendar.html"],
    ["libraryHtml", "library.html"], ["trackerHtml", "tracker.html"], ["settingsHtml", "settings.html"], ["amlHtml", "aml.html"],
    ["spriteSvg", "assets/icons/sprite.svg"]
  ].map(([k, rel]) => [k, readText(rel)]));
  sources.timesAllJs = `${sources.timesJs}\n${sources.timesSectionsJs}\n${sources.timesInteractionsJs}`;
  sources.timesCssNoPrint = sources.timesCss.replace(/@media print\{[\s\S]*$/m, "");

  const {
    coreJs, stateJs, locationHubJs,
    timesCss, calendarJs, calendarCss, settingsJs,
    trackerHtml, amlCss, baseCss, overlaysCss,
    amlJs
  } = sources;

  // =========================================================================
  // 1. Declarative Static Source Contract Table
  // =========================================================================
  runSourceChecks(assert, sources, [
    // Arabic UI formatting & tanwin
    { file: "libraryJs", mustInclude: ["normalizeUiDigits(", "formatArCount("], mustNotMatch: [/\bمتبقي\b|\(\$\{remaining\}\s+متبقي\)/] },
    { file: "deedModalJs", mustInclude: ["جارٍ العمل على توثيق", "normalizeUiDigits(", "options.refresh === false"], mustExclude: ["جاري العمل على توثيق"] },
    { file: "coreJs", mustInclude: ["formatArCount(", "isolateLtr", "isolateLtr(formatHijriOffsetTag(nextOffset))", '{ wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }', "async function handleNotifBtnClick(e)", 'if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;', "getRequestedDeedIdFromUrl", "redirectLegacyDeedUrlIfNeeded", "window.location.replace(`/aml?id=", "&from=", 'document.documentElement.getAttribute("data-reader-surface") === "sepia"', '"#211B14"', '"#F6EFE0"', "captureObservedStorageSnapshot()", "onPageHide?.()", 'e.code === "Space"', "lazyHooks.tapTasbih"], mustExclude: ["جاري العمل على توثيق", "${formatHijriOffsetTag(state.hijriOffset)} يوم", "إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", "إشعارات النظام غير مدعومة في هذا المتصفح", "صوت الأذان والنغمات يعمل أثناء بقاء التبويب مفتوحاً", "فعّل إشعارات النظام للتنبيه عند دخول وقت الصلاة", "إذن الإشعارات محظور في المتصفح", "locUnconfirmedBanner", "syncUnconfirmedLocationBanner", "تفعيل GPS", "تعديل التاريخ الهجري (رؤية الهلال)", "التاريخ الافتراضي", "ضبط سريع لرؤية الهلال", "إزاحة مخصصة بالأيام", "hijri-dlg-note", "hijri-custom-hint", "hijriBarResetBtn", "refreshCalendarTools", "صلوات ركعتية (نماز)", "getTemporalBadgeLabel", "getCompletionAriaLabel"], mustMatch: [/function openConfirmModal\([\s\S]*?class="btn btn-danger sl"/] },
    { file: "amlJs", mustInclude: ["normalizeUiDigits(", "BOILERPLATE_GUIDE_PERFORMANCES.has(normalizeUiDigits(text).trim())", "formatArCount(", 'id="readerCompleteBtn"', '"اكتمل"', '"إكمال العمل"', "stripArabicTashkeel", "updateReaderProgressUI", "scaleX(", "const SAJDA_SHUKR_JUMP_IDS = new Set([435, 436, 437]);", "const SAJDA_SHUKR_DUAS_ID = 438;", 'id="readerSajdaDuasBtn"', "buildDeedUrl(", "navigator.share({ title, url })", "تم نسخ رابط العمل إلى الحافظة", 'params.get("from") === "times"', "const allowComplete = isOpenedFromTimesPage()", "(nonActionable || !allowComplete)", "إرشادات التحضير والأداء", "{ showCompleteBtn: false }", "{ includeWudu: true, wuduFirst: true, defaultOpenFirst: false }", "const readerPrepCheckedSteps = new Set()", "readerPrepCheckedSteps.clear()", 'const guideIcon = "menu_book"', '<details class="reader-sources-accordion" id="readerSourcesAccordion">', "المصادر", "hasEmbeddedCitations", "merged.citations", "c.primary_book || c.book_title", "mod.ensureCitationsLoaded({ itemId: it.id, refresh: false })", 'bindClick("#readerAutoScrollBtn", () => toggleReaderAutoScroll())', "function resetTransientReaderUiOnLeave()"], mustExclude: ["(٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)", 'id="readerCompleteBar"', 'id="readerSearchBtn"', 'id="readerSearchBar"', 'id="readerTypoBtn"', 'id="readerTypoPopover"', 'id="readerSourceBtn"', 'id="readerSourcePopover"', 'id="readerReciteDock"', 'id="readerReciteDockBtn"', 'id="readerCounterBtn"', 'id="readerCounterStrip"', 'id="readerPrepDisclosure"', "hasFallbackCits", "READER_VIEW_HTML", "ensureReaderOverlay", "readerCopyBtn", "copyTextWithFeedback", "نسخ النص", "آداب وكيفية الأداء", "renderOptionalWuduHtml", "bindOptionalWuduHandlers", "اختياري", "RECURRENCE_LABELS_AR", "timing-pill", "bindModalChecklistHandlers", "setStepChecked"], mustMatch: [/const mainLabel = normalizeUiDigits\(/, /function\s+openReaderCollectionSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/, /function\s+openReaderGuideSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/, /if\s*\(\s*(?:scroller\.)?scrollTop\s*>\s*24\s*\)\s*hideResumeChip\(\)/] },
    { file: "timesInteractionsJs", mustInclude: ["normalizeUiDigits", "normalizeUiDigits(label)", "aria-disabled", "obligatory", "w-drawer-search", "w-drawer-filter-chip", "function syncDeedFilterToolbar(", 'ic("check_circle-fill"', "bar._debouncedNotify", "cloneDrawerDoneIcon", "cloneNode(true)", "reconcileChildOrder(listEl,"] },
    { file: "timesAllJs", mustInclude: ["refreshWorshipProgressUI"], mustExclude: ["card-check-btn", "timerFilterHint", "input.disabled = isLocked", 'ic("lock"', "function syncShelfToolbar(", "|${shelfQuery}|"] },
    { file: "timesJs", mustInclude: ["formatArCount(", "worshipRenderState.sectionsSignature = null;", 'from: "times"', '<span class="wo-filter-btn-label">فلترة</span>', "function openTimesDeed(", "getDedicatedTasbihPresetId(", "autoCloseOnComplete: true", "onComplete:"], mustExclude: ["heroLiveClock", "إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", "locBannerBrandBtn", "locBannerPickBtn", "تفعيل GPS", ".step-chk", "getEducationalProstrationCards", "EDUCATIONAL_PROSTRATION_KIND", "سجدة الشكر (تعليمية)", "is-educational-card"], mustMatch: [/const\s+openHeroEntry[\s\S]{0,300}dateKey:\s*entry\.item\.completionDayKey[\s\S]{0,120}openStationModal\(entry\.item,\s*\{\s*triggerEl\s*\}\)/], mustNotMatch: [/import\s*\{[^}]*\bgetDedicatedTasbihPresetId\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/] },
    { file: "timesSectionsJs", mustInclude: ["fmtTimeWithSeconds(st.time)", "reconcileChildOrder(refs.grid,", '<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>', 'shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد")', "untimedNeedsSync"] },
    { file: "hijriModalJs", mustInclude: ["formatArCount(", 'title: "التاريخ الهجري"', '<label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>', 'id="hijriCustomOffsetInput"', 'id="hijriDlgResetBtn"'], mustExclude: ["${coreHooks.formatHijriOffsetTag(draftOffset)} يوم", "تعديل التاريخ الهجري (رؤية الهلال)", "التاريخ الافتراضي", "بدون إزاحة", "الإزاحة المفعّلة حالياً", "hijriDlgAutoDate", "hijriDlgCurrentOffset", "hijri-dlg-meta", "ضبط سريع لرؤية الهلال", "hijri-preset-grid", "hijri-preset-btn", "data-hijri-preset", "إزاحة مخصصة بالأيام", "hijri-dlg-note", "hijri-custom-hint", "إعادة ضبط سريع", "إعادة الضبط للافتراضي"], mustMatch: [/id="hijriDlgResetBtn"[\s\S]{0,160}<span>إعادة ضبط<\/span>/], mustNotMatch: [/id="hijriCustomOffsetInput"[^>]*\b(?:min|max)=/] },
    { file: "calendarJs", mustInclude: ["normalizeUiDigits(", "formatArCount(", "#searchActsList", "#desktopCatList", "function removeRecentSearch("], mustExclude: ["${publishableCount} نصاً", "${progress.total} نصاً", "gs-temporal-badge"], mustMatch: [/syncSearchCategoriesSelection[\s\S]*?summary\s*=\s*"أصناف"/] },
    { file: "settingsJs", mustInclude: ["formatArCount(", "#prayerAlerts", "setTasbihSound", "setTasbihFullAreaTap", "applyReaderTashkeel", "focusOfflineLibraryCard", "clearOfflineLibraryPack"], mustExclude: ["إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "الموقع التقريبي", "التاريخ الافتراضي", "ضبط سريع لرؤية الهلال", "إزاحة مخصصة بالأيام", "إعادة ضبط سريع", "focusCancel: true"] },
    { file: "trackerJs", mustInclude: ["formatArCount(", "function setQadaCategoryCount(", 'class="qada-count-input"', "ledger.counts.ayat = safeAyat"], mustExclude: ["(${nextStage.target} مرة)", "focusCancel: true"], mustMatch: [/from\s*["']\.\.\/ui-helpers\.js["']/] },
    { file: "backupJs", mustInclude: ["formatArCount(", "async function shareBackupForMode(", 'id="backupShareBtn"', 'id="backupDownloadBtn"', 'id="backupDownloadQadaBtn"', 'id="backupShareQadaBtn"', 'class="backup-mode-copy"', "customPresets", "customLabel"], mustExclude: ['id="backupExportPassphrase"', 'id="backupIncludeQadaToggle"', 'id="backupUpdateLinkedBtn"', "refreshCalendarTools"] },
    { file: "locationIpJs", mustInclude: ["isolateLtr"], mustExclude: ["refreshCalendarTools"], mustMatch: [/formatCoordFallbackLabel[\s\S]*isolateLtr\(/] },
    { file: "locationHubJs", mustInclude: ["isolateLtr", 'isolateLtr("-90")', 'isolateLtr("-180")', "enableHighAccuracy: true", "const hasExactSavedCoords = Boolean(", '(state.location.source === "gps" || state.location.source === "manual")', "preserveGpsError", "loc-gps-steps", "locGpsRetryBtn", 'id="locGpsBtn"', "detectLocationByIp", "handleGpsUnavailableWithIpFallback", "formatApproxCoords(loc.lat, loc.lng)", "requestHubLocationSwitch", 'key: "nightPrayer"'], mustExclude: ["lat: nearest.city.lat", "renderHubTabsHtml", "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "من −60 إلى +60 دقيقة"] },
    { file: "deedModalJs", mustInclude: ["isolateLtr", "isolateLtr(`${i + 1}.`)", 'id="dlgCompleteAllBtn"', '"تم الإكمال"', '"إكمال العمل"'], mustExclude: ["getTemporalBadgeLabel"], mustMatch: [/function\s+bindModalChecklistHandlers\(container\s*=\s*\$\("#dlgBody"\),\s*ctx\s*=\s*state\.activeModal\)[\s\S]{0,160}Boolean\(ctx\.previewMode\)/] },
    { file: "worshipScheduleJs", mustInclude: ["deedPrayerPhaseCache = new WeakMap()"] },
    { file: "worshipHistoryJs", mustInclude: ["function countFastedDays(", "fastedDays: countFastedDays("] },
    { file: "catalogStoreJs", mustExclude: ["const manifest = await manifestPromise;", "IDB_READ_TIMEOUT_MS", "readCatalogFromIdb", "writeCatalogToIdb"] },
    { file: "hijriModalJs", mustInclude: ['ic("print", "s18")', "IntersectionObserver", "overflowEnd", 'ic("dark_mode", "s14")', "يوم صيام", "imsakiyah-today-badge", "legendItemsHtml", "imsakiyahMinaNote", "منى"], mustExclude: ['"واجب"', '"مستحب"', "imsakiyahRamadanBtn", "imsakiyahMeta", "imsakiyahScrollHint", "مرّر أفقياً"] },
    { file: "stateJs", mustInclude: ["AR_REMAINING_FORMS", "متبقٍ"], mustExclude: ["إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", 'id="notifAudioNote"', 'id="tasbihResetConfirmBox"', 'id="tasbihCustomRow"', "اضغط للتسبيح", 'id="tasbihFullTapToggle"', 'id="tasbihHapticToggle"', 'id="tasbihSoundToggle"', 'id="ic-content_copy"'] },
    { file: "shellDomJs", mustInclude: ["ensureNotifPopover()"], mustExclude: ['id="notifAudioNote"'] },
    { file: "notifUiJs", mustInclude: ['toggleHeaderPopover("notifPopover", "notifBtn")', "/settings?from=", "الإشعارات محظورة"], mustMatch: [/function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/, /#settingsAlertsCard/] },
    { file: "qiblaJs", mustInclude: ['id="qiblaHeadingCard"', "headingCard.hidden = !isLive", "vibrateQiblaAligned", "QIBLA_HAPTIC_COOLDOWN_MS", "getQiblaCalibrationWarning", "QIBLA_ACCURACY_WARN_DEG", '"ios-denied"', "QIBLA_IOS_DENIED_RECOVERY_MSG", '"وجّه السهم نحو الكعبة"', '"أنت متجه نحو القبلة"'], mustExclude: ["qiblaEnableSensorBtn", "تفعيل البوصلة الحية", 'type="range"', "manualRotation", "qiblaCoords", "qiblaLocationBox", "QIBLA_TARGETS", "qiblaTargetBar", "selectQiblaTarget", "qiblaDistanceVal", "qiblaLocPill", "qibla-loc-pill", "describeQiblaPosition", "بوصلة حية", "window.orientation", "orientationchange"] },
    { file: "tasbihModalJs", mustInclude: ['id="tasbihDailyTotal"', "function restoreTasbihSnapshot(", 'actionLabel: "تراجع"', 'id="tasbihSavedList"', 'id="tasbihCustomLabelInput"', 'id="tasbihCustomSaveBtn"', 'id="tasbihPresetSelect"', 'id="tasbihPresetMenu"', 'id="tasbihAddCustomBtn"', 'id="tasbihCustomModalRoot"', "saveTasbihCustomPreset", "deleteTasbihCustomPreset", ".tasbih-actions", "isViewingGuideDeed", ".tasbih-complete-banner, .tasbih-preset-note", 'const readerView = $("#readerView")', "pauseReaderAutoScroll", "openNativeDialog(root)", "closeNativeDialog(root)", 'id="tasbihNewRoundBtn"', 'id="tasbihResetModalRoot"', 'id="tasbihResetConfirmBtn"', 'id="tasbihCustomForm"', "tasbih-saved-edit", "updateTasbihCustomPreset", "dailyTotalPill.textContent = `تسبيح اليوم: ${total}`;"], mustExclude: ["readerView.inert", 'document.body?.dataset?.page === "tracker"', '$("#tasbihModalScrim").onclick', "tasbihAutoCloseTimerId", "جلسات مكتملة", "جلسة مكتملة", "جلستان مكتملتان", "syncTasbihFabBadge", "tasbihFabBadgeDirty"], mustMatch: [/tasbihDlgCloseBtn["']?\)\.onclick\s*=\s*closeTasbihModal/, /selectTasbihPreset\([^,]+,\s*\{\s*forceReset:\s*false\s*\}\)/], mustNotMatch: [/tasbihModalScrim["']?\)\s*\.onclick\s*=\s*closeTasbihModal/] },
    { file: "tasbihStateJs", mustInclude: ["customPresets", "customLabel", "playTasbihSound"] },
    { file: "stateJs", mustExclude: ["syncTasbihFabBadge", "tasbihFabBadge"] },
    { file: "crossTabJs", mustInclude: ["if (flags.needWorshipProgress)"], mustExclude: ["refreshCalendarTools", "needCalendarTools", "} else if (flags.needWorshipProgress)"] },
    { file: "offlineDetailsJs", mustInclude: ["async function clearOfflineLibraryPack()"] },
    { file: "prefsJs", mustInclude: ['document.documentElement.setAttribute("data-reader-surface", "sepia")', 'document.documentElement.removeAttribute("data-reader-surface")', '"#211B14"', '"#F6EFE0"'] },
    { file: "amlJs", mustInclude: ["openItemReader(", "resetTransientReaderUiOnLeave()"] },
    { file: "searchHelpersJs", mustExclude: ["getTemporalBadgeLabel"] },
    { file: "swJs", mustExclude: ["'./assets/js/hijri-tools.js'"] },

    // CSS contracts
    { file: "timesCss", mustInclude: [".sw-row.is-locked,.sw-row.is-disabled{cursor:not-allowed;opacity:.62}", '.two-col-grid[data-section-mode="active"]{grid-template-columns:minmax(0,1fr)}', ".two-col-grid>.w-card-wrap.is-obligatory-prayer{grid-column:1 / -1;width:100%}", "max-height:min(320px,45dvh)", ".w-drawer-toolbar", ".w-drawer-search", ".w-drawer-filter-chip", ".w-drawer-item.is-done", ":where(.w-drawer-empty,.shelf-empty){outline:2px dashed var(--hc-border-c);outline-offset:-2px}", ".wo-filter-btn-label{display:inline"], mustExclude: [".hero-live-clock", ".card-check-btn", ".loc-unconfirmed-banner", "@supports selector(:has(*))", ".hijri-bar:has(:focus-visible)", ".prayer-group-pre", ".prayer-group-post", ".imsakiyah-", "modal-root--timetable", ".w-card-link-cue"], mustMatch: [/\.w-drawer-group-title,\s*\.shelf-group-title\{[^}]*grid-column:1 \/ -1/, /\.w-drawer-empty,\s*\.shelf-empty\{[^}]*grid-column:1 \/ -1/, /\.w-time-badge\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.header-timetable-btn\{[^}]*width:44px[^}]*min-width:44px[^}]*height:44px[^}]*padding:0/, /@media \(min-width:840px\)\{[\s\S]*?\.header-timetable-btn\{[^}]*width:auto[^}]*padding:0 12px/], mustNotMatch: [/\.wo-filter-btn-label\{[^}]*display:\s*none/, /@media \(max-width:420px\)\{[\s\S]*?\.header-timetable-btn/] },
    { file: "timesCssNoPrint", mustExclude: [".snack", ".adhan-banner"] },
    { file: "baseCss", mustInclude: [".notif-actions-row{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;width:100%}", "--fab-clearance:", "var(--fab-clearance)", ".sbar input:focus-visible{outline:none;box-shadow:none}", ".sbar input::-webkit-search-cancel-button", ".adhan-banner{bottom:calc(24px", ".hijri-bar:has(:focus-visible),.sbar:has(:focus-visible),.sw:has(input:focus-visible){outline:var(--focus-ring-width) solid var(--focus-ring-color)", ".icon-btn-label{display:none}"], mustExclude: [".sw-row.is-locked .sw,.sw-row.is-disabled .sw{cursor:not-allowed;background:var(--c-surface-variant)!important", ".sw-row.is-locked .sw .thumb,.sw-row.is-disabled .sw .thumb{background:var(--c-outline)!important", "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", ".loc-privacy-notice", ".loc-details-body", ".loc-unconfirmed-banner", ".loc-banner-head", ".loc-banner-btn", ".loc-banner-text", ".hijri-dlg-meta", ".hijri-dlg-row", ".hijri-dlg-sec-title", ".hijri-preset-grid", ".hijri-preset-btn", ".hijri-preset-tag", ".hijri-preset-lbl", ".hijri-dlg-note", ".hijri-custom-hint", "hijriBarResetBtn", ".hijri-reset-inline", ".tasbih-fab-badge", "--md-sys-typescale-title-medium", "--md-sys-color-", ".card-check-btn", ".card-bm-icon", ".lib-card-wrap.half-focus"], mustMatch: [/\.btn:disabled,\.btn\[aria-disabled="true"\]\{[^}]*opacity:\.45[^}]*cursor:not-allowed/, /\.sl:disabled,\.sl\[aria-disabled="true"\]\{[^}]*cursor:not-allowed/, /\.btn\.pop-action:disabled\{[^}]*cursor:wait/, /\.btn\.btn-danger\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/, /:is\(input,select,textarea\)\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/, /forced-colors:active[\s\S]*?\.sbar input:focus-visible\{outline:none/, /\.sbar input::-webkit-search-cancel-button[^{]*\{[^}]*-webkit-appearance:none;appearance:none/, /\.app-bar\{[^}]*max-width:none/, /@media \(min-width:840px\)\{[\s\S]*?\.icon-btn-label\{[^}]*display:inline/] },
    { file: "overlaysCss", mustInclude: ['.qibla-compass-wrap:not([data-mode="live"])', '.qibla-compass-wrap:not([data-mode="live"]) .qibla-metric-card.is-heading', '.qibla-compass-wrap:not([data-mode="live"]) .qibla-heading-shaft', '.qibla-compass-wrap:not([data-mode="live"]) .qibla-metrics-grid{grid-template-columns:1fr}', '.qibla-compass-wrap[data-has-bearing="false"] .qibla-pointer-group{display:none}', ".qibla-align-pill.is-warning", ".qibla-notice.is-warning", ".backup-mode-copy{", ".tasbih-dropdown-trigger{", ".tasbih-dropdown-custom-row{", ".imsakiyah-fast-legend", ".imsakiyah-table tbody tr.is-fasting-obligatory{--fast-bg:color-mix(", ".imsakiyah-table tbody tr.is-fasting-recommended{--fast-bg:color-mix(", ".imsakiyah-legend-swatch.is-obligatory{", ".imsakiyah-legend-swatch.is-recommended{", "box-shadow:inset -4px 0 0 #b45309", "box-shadow:inset -4px 0 0 #0f766e", ".imsakiyah-scroll-shell", '[data-overflow-end="true"]::after', ".imsakiyah-action-btn", "white-space:nowrap", ".imsakiyah-table tbody tr.is-today{background:var(--c-primary-container);", ".imsakiyah-today-badge", ".imsakiyah-date-sub", ".imsakiyah-table thead th{position:sticky;top:0", ".imsakiyah-table tbody :is(th,td)"], mustExclude: ["تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", ".loc-privacy-notice", ".loc-details-body", ".hijri-dlg-meta", ".hijri-dlg-row", ".hijri-dlg-sec-title", ".hijri-preset-grid", ".hijri-preset-btn", ".hijri-preset-tag", ".hijri-preset-lbl", ".hijri-dlg-note", ".hijri-custom-hint", ".reader-search-bar", "mark.reader-match", ".reader-complete-bar", ".reader-recite-dock", ".tasbih-saved-select", ".tasbih-saved-list", ".tasbih-saved-chip", ".qibla-loc-pill", ".qibla-target-bar", ".qibla-target-chip", ".imsakiyah-meta", ".imsakiyah-scroll-hint"], mustMatch: [/\.calc-preview-time\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.loc-alert\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/, /\.tasbih-count-sub\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.tasbih-preset-note-link\{[^}]*min-height:44px/, /\.tasbih-tap-btn\{[^}]*contain:\s*layout\s+style\s+paint/, /\.tasbih-count-main\{[^}]*font-variant-numeric:\s*tabular-nums/, /@media print\{[\s\S]*position:static/, /\.imsakiyah-time-cell\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.tasbih-dialog\s+\.dlg-head\{[^}]*contain:\s*layout style\b/, /\.tasbih-stages\{[^}]*contain:\s*layout style\b/, /\.tasbih-stage-pill\{[^}]*contain:\s*layout style\b/, /\.tasbih-total-line\{[^}]*width:\s*100%[^}]*contain:\s*layout style\b/, /\.tasbih-stage-num\{[^}]*font-variant-numeric:\s*tabular-nums\b/, /\.tasbih-dialog\s+\.tasbih-header-daily\{[^}]*font-variant-numeric:\s*tabular-nums\b/, /\.imsakiyah-scroll-shell\{[^}]*contain:\s*layout style\b/, /\.imsakiyah-table\s+tbody\{[^}]*contain:\s*layout style\b/, /@media print\{[\s\S]*?\.imsakiyah-table\s+tbody\{[^}]*contain:\s*none!important/], mustNotMatch: [/\.tasbih-ring-fill\{[^}]*transition\s*:[^;}]*stroke-dashoffset/, /td\.imsakiyah-date-cell/] },
    { file: "deedSharedCss", mustInclude: [".arabic-seg--cont"], mustExclude: [".timing-pill", ".card-prog-foot .verify-badge"], mustMatch: [/\.acc-check:disabled,\s*\.acc-check\[aria-disabled="true"\]\{/] },
    { file: "trackerCss", mustExclude: [".tasbih-dropdown-trigger", ".tasbih-saved-select"], mustMatch: [/\.tracker-prayer-time\{[^}]*direction:rtl;unicode-bidi:isolate/, /@media\s*\(max-width:416px\)\{\s*\.history-grid:not\(\.is-30\)\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/, /\.tracker-summary-grid\{[^}]*display:grid[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)[^}]*gap:0[^}]*border-radius:14px[^}]*overflow:hidden/, /\.tracker-summary-grid\s+\.tracker-summary-cell\s*\+\s*\.tracker-summary-cell\{[^}]*border-inline-start:/], mustNotMatch: [/\.qada-count-input:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/, /\.tracker-summary-grid\s+\.tracker-summary-cell:nth-child\(n\+3\)/] },
    { file: "calendarCss", mustInclude: [".gs-search-row", ".search-cats-menu"], mustExclude: [".gs-temporal-badge"], mustMatch: [/@media\s*\(forced-colors:active\)[\s\S]*\.cat-item\[aria-pressed="true"\]/, /body\[data-page="calendar"\]\s+\.wrap\{[^}]*grid-template-columns:384px minmax\(0,1fr\)/], mustNotMatch: [/\.search-cats-trigger-label\{[^}]*display:\s*none/] },
    { file: "settingsCss", mustExclude: [".hijri-dlg-meta", ".hijri-dlg-note"] },
    { file: "amlCss", mustInclude: [".reader-progress-fill", ".reader-sources-accordion", 'html[data-reader-surface="sepia"] body[data-page="aml"],html[data-reader-surface="sepia"] .reader-view', 'html[data-theme="dark"][data-reader-surface="sepia"] body[data-page="aml"],html[data-theme="dark"][data-reader-surface="sepia"] .reader-view', 'html[data-contrast="high"][data-reader-surface="sepia"] body[data-page="aml"]'], mustExclude: [".reader-search-bar", ".reader-complete-bar", ".reader-copy-btn", ".reader-arabic-actions", ".reader-recite-dock", ".reader-tasbih-launch-head", ".reader-tasbih-launch-actions"], mustMatch: [/\.reader-header\{[^}]*flex-wrap:nowrap/, /\.reader-title\{[^}]*white-space:nowrap[^}]*text-overflow:ellipsis/, /\.reader-tasbih-fab\{[^}]*inset-inline-end:16px/, /\.reader-scroll-top\{[^}]*inset-inline-start:16px/, /@media\s*\(min-width:840px\)\s*\{[\s\S]*?body\[data-page="aml"\]\{padding-inline-start:0\}/, /\.reader-header\{[^}]*max-width:none/] },

    // HTML & SVG contracts
    { file: "spriteSvg", mustInclude: ['id="ic-print"'] },
    { file: "indexHtml", mustInclude: ['<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>'], mustExclude: ['id="timerFilterHint"', "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "locUnconfirmedBanner", "locBannerBrandBtn", "locBannerPickBtn", "تفعيل GPS", "موقع تقريبي", "الموقع التقريبي"] },
    { file: "settingsHtml", mustInclude: ['id="settingsNotifDisableBtn"', "تعطيل الإشعارات", 'id="settingsTasbihHapticToggle"', 'id="settingsTasbihSoundToggle"', 'id="settingsTasbihFullTapToggle"', 'id="settingsTasbihCard"', 'id="settingsTashkeelToggle"', 'id="offlinePackCancelBtn"', 'id="offlinePackReverifyBtn"', 'id="offlinePackClearBtn"', 'id="offlineLibraryCard" aria-label="القراءة دون إنترنت" tabindex="-1"'], mustExclude: ['id="settingsNotifStatusText"', 'id="settingsNotifAudioNote"', "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "الموقع التقريبي", "التاريخ الافتراضي", "ضبط سريع لرؤية الهلال", "إزاحة مخصصة بالأيام", "إعادة ضبط سريع"] },
    { file: "calendarHtml", mustInclude: ['class="gs-search-row"'], mustExclude: ['id="hijriConverterCard"', 'id="upcomingOccasionsCard"', 'id="bodySearchToggle"', 'id="bodySearchStatus"'], mustMatch: [/<button[^>]*id="searchCatsToggle"[^>]*>[\s\S]*?<span[^>]*id="desktopCatsTotal"[^>]*>أصناف<\/span>/] },
    { file: "libraryHtml", mustExclude: ["تصفح الأعمال", "تصفح أعمال"], mustMatch: [/<button[^>]*id="libraryQuickAddBtn"(?![^>]*\bhidden\b)[^>]*>[\s\S]*?إضافة أعمال/] },
    { file: "trackerHtml", mustInclude: ['id="tasbihFab"', 'aria-haspopup="dialog"', 'id="trackerFastingRow"', 'id="trackerFastingToggleBtn"'], mustExclude: ['class="tracker-checklist-head-start"', 'id="qadaCalcAyatCount"', 'id="qadaCalcFastingDays"', "tracker-page-head", "tracker-page-title", 'id="trackerTasbihResetConfirmBox"', 'id="trackerTasbihCustomRow"', "اضغط للتسبيح", ">مسبحة الذكر والتسبيح<", "tracker-tasbih-workspace", "tasbih-shared.css"], mustMatch: [/<h1[^>]*class="sr-only"[^>]*>[\s\S]*?عملي/] },
    { file: "amlHtml", mustInclude: ['id="readerProgressBar"', 'id="readerProgressPct"', 'id="readerBackBtn"', 'id="readerTitle"', 'id="readerSaveBtn"', 'id="readerShareBtn"', 'id="readerGuideBtn"', 'id="readerAutoScrollBtn"', 'id="readerTasbihFab"', 'id="readerScrollTopBtn"', "إرشادات التحضير والأداء", "#ic-menu_book"], mustExclude: ["readerCopyBtn", "#ic-water_drop", 'id="readerSearchBtn"', 'id="readerSearchBar"', 'id="readerTypoBtn"', 'id="readerTypoPopover"', 'id="readerSourceBtn"', 'id="readerSourcePopover"', 'id="readerReciteDock"', 'id="readerReciteDockBtn"', 'id="readerCounterBtn"', 'id="readerCounterStrip"', 'id="readerPrepDisclosure"', 'id="readerCompleteBar"'] }
  ]);

  // Additional structural / regex / multi-page static checks
  assert((sources.timesInteractionsJs.match(/w-drawer-reset-btn/g) || []).length >= 2, "times-interactions.js must render reset buttons in both drawer and shelf empty states");
  assert(settingsJs.includes('$("#settingsTasbihHapticToggle")') || settingsJs.includes('getElementById("settingsTasbihHapticToggle")'), "settings.js must bind #settingsTasbihHapticToggle");
  assert((/prefers-reduced-motion:\s*reduce/.test(amlJs) || (/prefers-reduced-motion:\s*reduce/.test(readText("assets/js/ui-helpers.js")) && /prefersReducedMotion\(\)/.test(amlJs))), "reader.js must honor prefers-reduced-motion for smooth scrolling");

  const anglesHintMatch = locationHubJs.match(/const\s+CALC_METHOD_ANGLES_HINT\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert(Boolean(anglesHintMatch), "assets/js/location-hub.js must define CALC_METHOD_ANGLES_HINT");
  if (anglesHintMatch) {
    const anglesHintBody = anglesHintMatch[1];
    const isolatedDegrees = anglesHintBody.match(/isolateLtr\(["']\d+(?:\.\d+)?°["']\)/g) || [];
    const allDegrees = anglesHintBody.match(/\d+(?:\.\d+)?°/g) || [];
    assert(allDegrees.length === 26 && isolatedDegrees.length === allDegrees.length, `CALC_METHOD_ANGLES_HINT must wrap all 26 degree tokens with isolateLtr (found ${isolatedDegrees.length}/${allDegrees.length})`);
    const otherLineMatch = anglesHintBody.match(/Other:\s*([^\n,]+)/);
    assert(Boolean(otherLineMatch) && !otherLineMatch[1].includes("isolateLtr") && !otherLineMatch[1].includes("\u2066"), "CALC_METHOD_ANGLES_HINT.Other must remain plain Arabic text without isolateLtr");
  }

  const timesCssLines = timesCss.split(/\r?\n/);
  const badgeLine = timesCssLines.find(l => l.startsWith(".w-time-badge{")) || "";
  const activeBadgeLine = timesCssLines.find(l => l.startsWith(".w-card-wrap.active-now .w-time-badge{")) || "";
  const endedBadgeLine = timesCssLines.find(l => l.startsWith(".w-card-wrap.ended-fixed .w-time-badge{")) || "";
  runSourceChecks(assert, { badgeLine, activeBadgeLine, endedBadgeLine }, [
    { file: "badgeLine", mustInclude: ["background:transparent", "border:none", "box-shadow:none", "font-variant-numeric:tabular-nums"].map(t => [t, ".w-time-badge must have transparent background, no border, no box-shadow, and tabular-nums"]) },
    { file: "activeBadgeLine", mustInclude: ["background:transparent", "border:none"].map(t => [t, ".w-card-wrap.active-now .w-time-badge must have transparent background and no border"]) },
    { file: "endedBadgeLine", mustInclude: ["background:transparent", "border:none"].map(t => [t, ".w-card-wrap.ended-fixed .w-time-badge must have transparent background and no border"]) }
  ]);

  const overlaysCssLines = overlaysCss.split(/\r?\n/);
  const obRowLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory{")) || "";
  const recRowLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended{")) || "";
  const obDarkRowLine = overlaysCssLines.find(l => l.startsWith(':where(html[data-theme="dark"]) .imsakiyah-table tbody tr.is-fasting-obligatory{')) || "";
  const recDarkRowLine = overlaysCssLines.find(l => l.startsWith(':where(html[data-theme="dark"]) .imsakiyah-table tbody tr.is-fasting-recommended{')) || "";
  const fastDateCellLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr:is(.is-fasting-obligatory,.is-fasting-recommended) .imsakiyah-date-cell{")) || "";
  assert(obRowLine && recRowLine && obRowLine !== recRowLine && obRowLine.includes("--fast-accent:#b45309") && recRowLine.includes("--fast-accent:#0f766e") && obDarkRowLine.includes("--fast-accent:#fbbf24") && recDarkRowLine.includes("--fast-accent:#2dd4bf") && fastDateCellLine.includes("inset -4px 0 0 var(--fast-accent)"), "overlays.css must style obligatory (amber) and recommended (teal) Imsakiyah rows with distinct colors and 4px inline-start accent lines in both light and dark modes");

  runSourceChecks(assert, [
    ...HTML_PAGES.map(rel => ({
      file: rel,
      mustInclude: [
        ["assets/icons/sprite.svg?v=", `${rel} must reference external sprite without inlining #sharedSvgSprite`],
        ['class="icon-btn-label"', `${rel} must include .icon-btn-label on top-bar icon buttons`],
        ...(rel !== "aml.html" ? [['id="notifMenuWrap" hidden', `${rel} must keep #notifMenuWrap hidden by default`], ['id="notifBtn" aria-label="تفعيل الإشعارات" title="تفعيل الإشعارات" hidden', `${rel} must keep #notifBtn hidden by default`]] : [])
      ],
      mustExclude: [
        ['id="sharedSvgSprite"', `${rel} must not inline #sharedSvgSprite`],
        ["إشعارات النظام مفعّلة", `${rel} must NOT contain removed notification status text`],
        ["وصوت الأذان والنغمات", `${rel} must NOT contain removed notification status text`],
        ["hijriBarResetBtn", `${rel} must not include removed top-bar #hijriBarResetBtn`],
        ["hijri-reset-inline", `${rel} must not include removed .hijri-reset-inline`],
        ["tasbihFabBadge", `${rel} must not render a count badge inside the floating Tasbih button`],
        ["tasbihFabCount", `${rel} must not render a count badge inside the floating Tasbih button`],
        ["readerTasbihFabCount", `${rel} must not render a count badge inside the floating Tasbih button`],
        ["tasbih-fab-badge", `${rel} must not render a count badge inside the floating Tasbih button`],
        ...(rel !== "aml.html" ? [['id="notifDisableBtn"', `${rel} must not include #notifDisableBtn in header`]] : [])
      ]
    })),
    ...[
      ["times.js", "assets/js/pages/times.js"],
      ["calendar.js", "assets/js/pages/calendar.js"],
      ["pages/tracker.js", "assets/js/pages/tracker.js"],
      ["core-app.js", "assets/js/core-app.js"],
      ["backup.js", "assets/js/backup.js"]
    ].map(([label, file]) => ({
      file,
      mustExclude: [["QADA_GREGORIAN_MONTHS_AR", `${label} must not define duplicate QADA_GREGORIAN_MONTHS_AR`]],
      mustNotMatch: [
        [/const\s+GREGORIAN_MONTHS_AR\s*=/, `${label} must not redefine GREGORIAN_MONTHS_AR locally`],
        [/toLocaleDateString\(["']ar-IQ["']/, `${label} must use shared Gregorian helper instead of toLocaleDateString("ar-IQ")`],
        [/Intl\.DateTimeFormat\(["']ar-IQ["']/, `${label} must use shared Gregorian helper instead of Intl.DateTimeFormat("ar-IQ")`]
      ]
    })),
    {
      file: "assets/js/pages/tracker.js",
      mustMatch: ["trackerQadaResetConfirmBtn", "qadaImportConfirmBtn"].map(id => [
        new RegExp(`openConfirmModal\\(\\{[\\s\\S]*?confirmId:\\s*["']${id}["']`),
        `pages/tracker.js #${id} must wire through openConfirmModal (btn-danger)`
      ])
    }
  ]);

  const popoverLine = readText("assets/js/shell-dom.js").split(/\r?\n/).find(l => l.includes("const NOTIF_POPOVER_HTML")) || "";
  const locMetaBlock = locationHubJs.match(/<div class="loc-current-meta">[\s\S]*?<\/div>/)?.[0] || "";
  const schedProgSrc = amlJs.match(/function scheduleReaderProgressUI\(\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
  runSourceChecks(assert, { popoverLine, locMetaBlock, schedProgSrc }, [
    {
      file: "popoverLine",
      mustInclude: ['id="notifPopover"', '<div class="notif-popover-body">', '<div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">', "<span>إدارة الإشعارات</span>", 'id="notifDisableBtn"', "<span>تعطيل الإشعار</span>"].map(t => [t, "shared-shell.js #notifPopover must remove #notifEnableBtn, wrap body in .notif-popover-body, and display 'إدارة الإشعارات' and 'تعطيل الإشعار' side by side inside .notif-actions-row"]),
      mustExclude: ['id="notifEnableBtn"', "تفعيل الإشعار"].map(t => [t, "shared-shell.js #notifPopover must remove #notifEnableBtn and display 'إدارة الإشعارات' and 'تعطيل الإشعار' side by side inside .notif-actions-row"])
    },
    {
      file: "locMetaBlock",
      mustInclude: ['id="locCurrentBadge"', 'id="locCurrentCoords"', "formatApproxCoords(loc.lat, loc.lng)"].map(t => [t, "location-hub.js must render approximate coordinates (#locCurrentCoords via formatApproxCoords) beside #locCurrentBadge inside .loc-current-meta"])
    },
    {
      file: "schedProgSrc",
      mustMatch: [[/requestAnimationFrame\(\s*\(\)\s*=>\s*updateReaderProgressUI\(\)\s*\)/, "reader.js scheduleReaderProgressUI must wrap updateReaderProgressUI in a zero-arg rAF callback"]],
      mustNotMatch: [[/requestAnimationFrame\(\s*updateReaderProgressUI\s*\)/, "reader.js scheduleReaderProgressUI must wrap updateReaderProgressUI in a zero-arg rAF callback"]]
    }
  ]);

  const descIdx = amlJs.indexOf("${descHtml}");
  const timingIdx = amlJs.indexOf("${timingHtml}");
  const textIdx = amlJs.indexOf("${textBlock}");
  const sourcesIdx = amlJs.indexOf("${sourcesAccordionHtml}");
  assert(descIdx !== -1 && timingIdx !== -1 && textIdx !== -1 && sourcesIdx !== -1 && descIdx < timingIdx && timingIdx < textIdx && textIdx < sourcesIdx, "reader.js #readerBody order must be: description -> timing metadata (with complete button) -> text -> bottom Sources accordion");

  // Print layout & Tracker 4-cell grid & Search dropdown layering
  const basePrint = baseCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(basePrint), "assets/css/base.css must define a shared @media print block");
  const timesPrint = timesCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(timesPrint), "assets/css/times.css must keep @media print at the end of the file");
  const overlaysPrint = overlaysCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(overlaysPrint), "assets/css/overlays.css must keep @media print at the end of the file");
  const printColorAdjustRule = overlaysPrint.split(/\r?\n/).find(l => l.includes("print-color-adjust:exact")) || "";
  const amlPrint = amlCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(amlPrint), "assets/css/aml.css must define a @media print block");
  const getActsSrc = calendarJs.match(/function\s+getSearchActTypes[\s\S]*?\n\}/)?.[0] || "";
  const syncActsSrc = calendarJs.match(/function\s+syncSearchActTypesSelection[\s\S]*?\n\}/)?.[0] || "";
  const searchWrapMediaSrc = calendarCss.match(/@media\s*\(max-width:\s*480px\)\s*,\s*\(min-width:\s*1024px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  const timetableBtnHtml = sources.indexHtml.match(/<button\b[^>]*id="monthlyTimetableBtn"[^>]*>[\s\S]*?<\/button>/)?.[0] || "";
  runSourceChecks(assert, { basePrint, timesPrint, overlaysPrint, printColorAdjustRule, amlPrint, getActsSrc, syncActsSrc, searchWrapMediaSrc, timetableBtnHtml }, [
    {
      file: "basePrint",
      mustInclude: [
        ...["#appBar", "#bottomNav", "#tasbihFab", ".snack", ".adhan-banner", "#tasbihModalRoot", "dialog::backdrop", ".dlg-actions"].map(sel => [sel, `assets/css/base.css @media print must hide ${sel}`]),
        ...['html[data-theme="dark"]', "main.wrap", ".shell-sidebar", "break-inside:avoid"].map(t => [t, "assets/css/base.css @media print must reset dark theme tokens, collapse main.wrap/.shell-sidebar, and set break-inside:avoid on cards"])
      ],
      mustMatch: [[/html,body\{[^}]*background:#fff!important[^}]*color:#000!important[^}]*padding:0!important/, "assets/css/base.css @media print must reset html/body to white background, black text, and zero padding"]]
    },
    {
      file: "timesPrint",
      mustMatch: [[/#stickyClockBar\b/, "assets/css/times.css @media print must hide #stickyClockBar without hiding main.wrap unconditionally"]],
      mustNotMatch: [[/#stickyClockBar\s*,\s*main\.wrap/, "assets/css/times.css @media print must hide #stickyClockBar without hiding main.wrap unconditionally"]]
    },
    {
      file: "overlaysPrint",
      mustInclude: [
        ["body:has(#modalRoot.modal-root--timetable:not([hidden])) main.wrap{display:none!important}", "assets/css/overlays.css @media print must scope main.wrap hiding to body:has(#modalRoot.modal-root--timetable:not([hidden]))"],
        ...["print-color-adjust:exact", "-webkit-print-color-adjust:exact", "position:static!important"].map(t => [t, "assets/css/overlays.css @media print must declare print-color-adjust:exact and reset sticky positions to static"])
      ]
    },
    {
      file: "printColorAdjustRule",
      mustInclude: [".imsakiyah-legend-swatch:is(.is-obligatory,.is-recommended)", ".imsakiyah-table tbody tr:is(.is-fasting-obligatory,.is-fasting-recommended,.is-today)"].map(token => [token, `assets/css/overlays.css @media print must apply print-color-adjust:exact to ${token}`])
    },
    {
      file: "amlPrint",
      mustInclude: [
        ...["#readerBackBtn", ".reader-toolbar", "#readerProgressPct", "#readerProgressBar", "#readerResumeChip", "#readerScrollTopBtn", "#readerTasbihFab", ".reader-complete-btn", ".reader-sheet-root"].map(sel => [sel, `assets/css/aml.css @media print must hide ${sel}`]),
        ...['data-reader-surface="sepia"', 'data-theme="dark"', "background:#fff!important", "color:#000!important"].map(t => [t, "assets/css/aml.css @media print must force #fff background and #000 ink across all themes/surfaces"])
      ],
      mustMatch: [
        [/\.reader-header\{[^}]*position:static!important/, "assets/css/aml.css @media print must keep .reader-header static and set .arabic-seg content-visibility:visible"],
        [/\.arabic-seg\{[^}]*content-visibility:visible!important/, "assets/css/aml.css @media print must keep .reader-header static and set .arabic-seg content-visibility:visible"]
      ]
    },
    {
      file: "getActsSrc",
      mustInclude: [["it.type", "calendar.js getSearchActTypes must group by original item.type"]],
      mustExclude: ["TIME_TAG_DEFS", "getItemTimeTag"].map(t => [t, "calendar.js getSearchActTypes must group by original item.type"])
    },
    {
      file: "syncActsSrc",
      mustExclude: [['one: "عمل واحد"', "calendar.js syncSearchActTypesSelection must format #searchActsTotal using deed type count ('نوع')"]],
      mustMatch: [/typesList\.length\s*-\s*1/, /one:\s*"نوع واحد"/].map(re => [re, "calendar.js syncSearchActTypesSelection must format #searchActsTotal using deed type count ('نوع')"])
    },
    {
      file: "searchWrapMediaSrc",
      mustMatch: [
        /\.gs-search-row\{[^}]*flex-wrap:\s*wrap/,
        /\.gs-sbar\{[^}]*flex:\s*1\s+1\s+216px/,
        /\.search-cats-dropdown\{[^}]*position:\s*static[^}]*flex:\s*0\s+1\s+auto/,
        /\.search-cats-trigger\{[^}]*max-width:\s*100%/,
        /\.search-cats-menu\{[^}]*width:\s*min\(320px,\s*100%\)/
      ].map(re => [re, "calendar.css @media (max-width:480px), (min-width:1024px) must wrap .gs-search-row and anchor .search-cats-menu within 100%"])
    },
    {
      file: "timetableBtnHtml",
      mustInclude: ['aria-label="إمساكية"', 'title="إمساكية"', '<span class="icon-btn-label">إمساكية</span>'].map(t => [t, "index.html #monthlyTimetableBtn must have aria-label/title='إمساكية' and .icon-btn-label"])
    }
  ]);
  {
    const darkBlock = baseCss.match(/html\[data-theme="dark"\]\{([^}]*)\}/)?.[1] || "";
    const darkHcBlock = baseCss.match(/html\[data-theme="dark"\]\[data-contrast="high"\]\{([^}]*)\}/)?.[1] || "";
    const printTokenBlock = basePrint.match(/:root,html,html\[data-theme="dark"\][^{]*\{([^}]*)\}/)?.[1] || "";
    const parseColorTokens = src => {
      const map = new Map();
      for (const m of src.matchAll(/(--(?:c|hero-clock)-[a-z0-9-]+)\s*:\s*([^;}\s]+)/gi)) {
        map.set(m[1], m[2]);
      }
      return map;
    };
    const darkTokens = new Map([...parseColorTokens(darkBlock), ...parseColorTokens(darkHcBlock)]);
    const printTokens = parseColorTokens(printTokenBlock);
    assert(darkTokens.size >= 25, `Expected >=25 dark-mode color tokens in base.css (got ${darkTokens.size})`);
    const missingPrintTokens = [...darkTokens.keys()].filter(tok => !printTokens.has(tok));
    assert(missingPrintTokens.length === 0, `assets/css/base.css @media print must reset 100% of dark-mode --c-* and --hero-clock-* tokens (missing: ${missingPrintTokens.join(", ")})`);
    const printPairs = [
      ["--c-on-surface", "--c-surface"],
      ["--c-on-surface-variant", "--c-surface-variant"],
      ["--c-on-surface", "--c-sc-highest"],
      ["--c-secondary", "--c-surface"],
      ["--c-on-primary-container", "--c-primary-container"],
      ["--c-on-secondary-container", "--c-secondary-container"],
      ["--c-on-tertiary-container", "--c-tertiary-container"],
      ["--c-error", "--c-surface"],
      ["--c-on-error-container", "--c-error-container"],
      ["--c-inverse-on-surface", "--c-inverse-surface"],
      ["--c-inverse-primary", "--c-inverse-surface"],
      ["--hero-clock-fg", "--hero-clock-bg"],
      ["--hero-clock-accent", "--hero-clock-bg"]
    ];
    for (const [fgTok, bgTok] of printPairs) {
      const fg = printTokens.get(fgTok), bg = printTokens.get(bgTok);
      const ratio = fg && bg ? contrastRatio(fg, bg) : 0;
      assert(ratio >= 4.5, `assets/css/base.css @media print token pair ${fgTok} (${fg}) on ${bgTok} (${bg}) must meet >=4.5:1 contrast (got ${ratio.toFixed(2)}:1)`);
    }
  }

  const historyMatch = trackerHtml.match(/<section[^>]*id="trackerHistoryCard"[\s\S]*?<\/section>/);
  assert(Boolean(historyMatch), "tracker.html must contain #trackerHistoryCard");
  if (historyMatch) {
    const historyHtml = historyMatch[0];
    const fastingCellHtml = historyHtml.match(/<button[^>]*id="trackerFastingBox"[\s\S]*?<\/button>/)?.[0] || "";
    assert((historyHtml.match(/class="tracker-summary-cell\b/g) || []).length === 4, "tracker.html #trackerHistoryCard must contain exactly 4 .tracker-summary-cell items");
    runSourceChecks(assert, { historyHtml, fastingCellHtml }, [
      {
        file: "historyHtml",
        mustInclude: [
          ['class="tracker-summary-grid"', "tracker.html #trackerHistoryCard must use single .tracker-summary-grid"],
          ...["trackerCurrentStreakVal", "trackerLongestStreakVal", "trackerFastingBox", "trackerFastingCountVal", "trackerTodayDhikrVal"].map(id => [`id="${id}"`, `tracker.html #trackerSummaryGrid must preserve #${id}`])
        ],
        mustExclude: ['class="tracker-stats-row"', 'class="tracker-daily-boxes"'].map(t => [t, "tracker.html #trackerHistoryCard must use single .tracker-summary-grid"])
      },
      {
        file: "fastingCellHtml",
        mustInclude: ['id="trackerFastingCountVal"', '<span class="tracker-stat-lbl">صيام</span>'].map(t => [t, "tracker.html #trackerFastingBox must use uniform single-number + صيام label layout"]),
        mustExclude: ["tracker-outlined-title", "tracker-outlined-sub", "trackerFastingActions"].map(t => [t, "tracker.html #trackerFastingBox must use uniform single-number + صيام label layout"])
      }
    ]);
  }

  const parseZ = (css, sel) => Number(css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\{[^}]*z-index:\\s*(-?\\d+)`))?.[1]);
  const [searchCatsZ, appBarZ, bottomNavZ, tasbihFabZ, modalRootZ] = [parseZ(calendarCss, ".search-cats-menu"), parseZ(baseCss, ".app-bar"), parseZ(baseCss, ".bottom-nav"), parseZ(baseCss, ".tasbih-fab"), parseZ(overlaysCss, ".modal-root")];
  assert([searchCatsZ, appBarZ, bottomNavZ, tasbihFabZ, modalRootZ].every(Number.isFinite) && searchCatsZ > appBarZ && searchCatsZ > bottomNavZ && searchCatsZ > tasbihFabZ && searchCatsZ < modalRootZ, `.search-cats-menu z-index (${searchCatsZ}) must layer above app-bar/bottom-nav/tasbih-fab and below modal-root (${modalRootZ})`);

  // =========================================================================
  // 2. Pure Function & Unit Assertions (Arabic Formatting, Filters, Gregorian, Reader URL, Sepia Boot)
  // =========================================================================
  const deedForms = { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" };
  for (const [input, expected] of [
    [0, "0 عمل"], [1, "عمل واحد"], [2, "عملان"], [3, "3 أعمال"], [10, "10 أعمال"],
    [11, "11 عملاً"], [15, "15 عملاً"], [99, "99 عملاً"], [100, "100 عمل"],
    [101, "101 عمل"], [102, "102 عمل"], [103, "103 أعمال"], [110, "110 أعمال"],
    [111, "111 عملاً"], [199, "199 عملاً"], [-5, "0 عمل"],
    [Number.NaN, "0 عمل"], [Number.POSITIVE_INFINITY, "0 عمل"]
  ]) {
    const actual = formatArCount(input, deedForms);
    assert(actual === expected, `formatArCount(${input}) expected "${expected}", got "${actual}"`);
  }
  assert(normalizeUiDigits("١٢٣٤٥٦٧٨٩٠") === "1234567890", "normalizeUiDigits must map Eastern Arabic digits ٠-٩ to 0-9");
  assert(normalizeUiDigits("ليلة ٢٣ رمضان — الساعة ١٢:٣٠") === "ليلة 23 رمضان — الساعة 12:30", "normalizeUiDigits must preserve Arabic letters while converting digits");
  assert(normalizeUiDigits("۰۱۲۳۴۵۶۷۸۹") === "0123456789", "normalizeUiDigits must map extended Arabic-Indic digits ۰-۹ to 0-9");
  assert(normalizeUiDigits(null) === "" && normalizeUiDigits(undefined) === "", "normalizeUiDigits must safely return empty string for nullish inputs");
  assert(isolateLtr(null) === "" && isolateLtr(undefined) === "" && isolateLtr("") === "", "isolateLtr must return empty string for nullish or empty inputs");
  assert(isolateLtr("-74.01") === "\u2066-74.01\u2069" && isolateLtr("+1") === "\u2066+1\u2069" && isolateLtr("\u2066-90\u2069") === "\u2066-90\u2069", "isolateLtr must wrap signed strings idempotently");
  assert(formatCoordFallbackLabel(40.7128, -74.0060) === "إحداثيات (\u206640.71، -74.01\u2069)", `formatCoordFallbackLabel must isolate signed lat/lng pair with LRI/PDI`);
  assert(formatCoordFallbackLabel(Number.NaN, 0) === "موقعك الحالي", "formatCoordFallbackLabel must preserve 'موقعك الحالي' for invalid coordinates");

  const formattedSec = fmtTimeWithSeconds(new Date("2026-06-15T14:05:09Z"), "UTC");
  assert(/\d{2}:\d{2}:\d{2}/.test(formattedSec), `fmtTimeWithSeconds must include HH:MM:SS seconds (got "${formattedSec}")`);
  const parsedExact = parseSavedLocationRecord({ name: "العمارة (GPS)", lat: 31.874219, lng: 47.191643, tz: "Asia/Baghdad", source: "gps" });
  assert(parsedExact && parsedExact.lat === 31.874219 && parsedExact.lng === 47.191643 && parsedExact.source === "gps", "parseSavedLocationRecord must preserve exact full-precision GPS lat/lng without rounding");

  const baseStateFilters = normalizeStateTimerFilters(null);
  const baseSchedFilters = WorshipSchedule.normalizeTimerFilters(null);
  for (const [label, f] of [["state.js", baseStateFilters], ["worship-engine.js", baseSchedFilters], ["DEFAULT_TIMER_FILTERS", WorshipSchedule.DEFAULT_TIMER_FILTERS]]) {
    assert(f.obligatory === true && f.nawafil === false && f.nightPrayer === false && f.taqibat === true && f.adhkar === true && f.nightPrayerBeforeNawafil === false, `${label} base timer filters must have nawafil=false, nightPrayer=false, obligatory=true, taqibat=true, adhkar=true`);
  }
  const toggledLaylOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nightPrayer");
  assert(toggledLaylOn.nightPrayer === true && toggledLaylOn.nawafil === false, "Users must still be able to toggle صلاة الليل on independently when Nawafil is off");
  const toggledNawafilOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nawafil");
  assert(toggledNawafilOn.nawafil === true && toggledNawafilOn.nightPrayer === true && toggledNawafilOn.nightPrayerBeforeNawafil === false, "Toggling نوافل on must enable both نوافل and صلاة الليل and remember prior صلاة الليل=false");
  const toggledNawafilOff = WorshipSchedule.toggleTimerFilterState(toggledNawafilOn, "nawafil");
  assert(toggledNawafilOff.nawafil === false && toggledNawafilOff.nightPrayer === false, "Toggling نوافل back off must restore صلاة الليل=false");

  assert(Array.isArray(GREGORIAN_MONTHS_AR) && GREGORIAN_MONTHS_AR.length === 12 && GREGORIAN_MONTHS_AR[0] === "كانون الثاني" && GREGORIAN_MONTHS_AR[11] === "كانون الأول", "GREGORIAN_MONTHS_AR must export 12 Iraqi/Levantine Arabic month names");
  assert(formatGregorianDateAr(new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), { timeZone: "UTC" }) === "15 آذار 2026", "formatGregorianDateAr mismatch");
  assert(formatGregorianTimestampAr("2026-03-15T12:30:00Z").includes("آذار 2026"), "formatGregorianTimestampAr mismatch");

  const canonicalUrl = buildDeedUrl(42);
  assert(canonicalUrl.includes("/aml?id=42") && !canonicalUrl.includes("from=times"), `buildDeedUrl(42) must remain a clean canonical /aml?id=42 URL without from=times (got ${canonicalUrl})`);
  const amlLightSepia = runThemeBoot({ pathname: "/aml.html", theme: "light", sepia: true });
  assert(amlLightSepia.readerSurface === "sepia" && amlLightSepia.themeMeta === "#F6EFE0", "theme-boot.js on /aml.html (light+sepia) must set data-reader-surface='sepia' and #themeMeta='#F6EFE0'");
  const amlDarkSepia = runThemeBoot({ pathname: "/aml", theme: "dark", sepia: true });
  assert(amlDarkSepia.readerSurface === "sepia" && amlDarkSepia.themeMeta === "#211B14", "theme-boot.js on /aml (dark+sepia) must set data-reader-surface='sepia' and #themeMeta='#211B14'");
  const amlLightStd = runThemeBoot({ pathname: "/aml", theme: "light", sepia: false });
  assert(amlLightStd.readerSurface === null && amlLightStd.themeMeta === "#F5FBF8", "theme-boot.js on /aml (light, sepia off) must omit data-reader-surface and set #themeMeta='#F5FBF8'");
  for (const nonReaderPath of ["/", "/index.html", "/settings", "/calendar", "/library", "/tracker"]) {
    const res = runThemeBoot({ pathname: nonReaderPath, theme: "light", sepia: true });
    assert(res.readerSurface === null && res.themeMeta === "#F5FBF8", `theme-boot.js on non-reader route ${nonReaderPath} must not apply sepia surface or sepia #themeMeta`);
  }

  // =========================================================================
  // 3. openConfirmModal Deferred Focus, Toast & bindTablistKeyboard
  // =========================================================================
  {
    const confirmFnMatch = coreJs.match(/function openConfirmModal\([\s\S]*?\n\}/);
    const confirmFnSrc = confirmFnMatch ? confirmFnMatch[0] : "";
    assert(confirmFnSrc.includes("o.focusCancel !== false") && confirmFnSrc.includes("initialFocusEl:") && !confirmFnSrc.includes("cBtn.focus(") && !confirmFnSrc.includes("cBtn?.focus("), "openConfirmModal must default safe cancel focus, pass initialFocusEl to showModal, and omit synchronous cBtn.focus()");

    const { doc: confirmDoc, byId: confirmById } = createMockDocument({
      page: "tracker",
      presets: ["modal", "snack"],
      elements: [["testCancelBtn", "button"], ["testConfirmBtn", "button"]]
    });
    withMockEnv(
      {
        dom: { doc: confirmDoc },
        frames: { maxIterations: 10 }
      },
      ({ frames }) => {
        const cancelBtn = confirmById.get("testCancelBtn");
        const closeBtn = confirmById.get("dlgCloseBtn");
        confirmById.get("modalDialog").appendChild(closeBtn);
        confirmById.get("dlgBody").appendChild(cancelBtn);
        confirmById.get("modalRoot").appendChild(confirmById.get("modalDialog"));
        confirmById.get("modalDialog").appendChild(confirmById.get("dlgBody"));

        coreHooks.openConfirmModal({ title: "تأكيد اختباري", messageText: "رسالة اختبارية", cancelId: "testCancelBtn", confirmId: "testConfirmBtn" });
        assert(cancelBtn.focusCalls === 0, "openConfirmModal must not synchronously call cBtn.focus() before rAF");
        frames.flush();
        assert(cancelBtn.focusCalls === 1 && closeBtn.focusCalls === 0, `openConfirmModal must land deferred focus on cancel button by default (cancel=${cancelBtn.focusCalls}, close=${closeBtn.focusCalls})`);
        closeModal({ restoreFocus: false });

        cancelBtn.focusCalls = 0;
        closeBtn.focusCalls = 0;
        coreHooks.openConfirmModal({ title: "تأكيد اختباري 2", messageText: "رسالة اختبارية", cancelId: "testCancelBtn", confirmId: "testConfirmBtn", focusCancel: false });
        frames.flush();
        assert(cancelBtn.focusCalls === 0 && closeBtn.focusCalls === 1, `openConfirmModal with focusCancel: false must fall back to #dlgCloseBtn (cancel=${cancelBtn.focusCalls}, close=${closeBtn.focusCalls})`);
        closeModal({ restoreFocus: false });
      }
    );
  }

  withMockEnv({ globals: { document: createNullQueryDoc() } }, () => {
    let threw = false;
    try { toast("test", { actionLabel: "تراجع", onAction: () => {} }); } catch { threw = true; }
    assert(!threw, "toast() must safely no-op when #snack or #snackMsg is missing");
  });
  assert(typeof bindTablistKeyboard === "function", "state.js must export bindTablistKeyboard");
  {
    const tabs = [
      { id: "t0", getAttribute: k => (k === "aria-selected" ? "true" : null) },
      { id: "t1", getAttribute: k => (k === "aria-selected" ? "false" : null) }
    ];
    withMockEnv({ globals: { document: { documentElement: { dir: "rtl" }, activeElement: tabs[0] } } }, () => {
      const activated = [];
      const tablist = createMockEventTarget({ dir: "rtl" });
      bindTablistKeyboard(tablist, tabs, tab => activated.push(tab.id));
      assert(tablist.listenerCount("keydown") === 1, "bindTablistKeyboard must attach keydown listener");
      let prevented = false;
      tablist.dispatch("keydown", { key: "ArrowLeft", preventDefault() { prevented = true; } });
      assert(prevented && activated[0] === "t1", "RTL ArrowLeft must advance to next tab and call onActivate");
    });
  }

  // =========================================================================
  // 4. Tier-Aware Provenance & Wudu Accordion Ordering
  // =========================================================================
  assert(typeof getCitationPendingNoticeText === "function", "provenance-popover.js must export getCitationPendingNoticeText");
  let mafatihOnlyCount = 0;
  let structuralNoteCount = 0;
  let sourceLinkedPendingCount = 0;
  for (const rec of datasets.full) {
    const citEntry = datasets.citations[String(rec.id)];
    const mergedRec = citEntry ? { ...rec, citations: citEntry.citations, source_tier: citEntry.source_tier || rec.source_tier } : rec;
    const provHtml = renderProvenanceHtml(mergedRec);
    const popHtml = renderActSourcePopoverHtml(mergedRec);
    const citations = Array.isArray(mergedRec.citations) ? mergedRec.citations : [];
    const tier = mergedRec.source_tier || (citations[0] && citations[0].source_tier) || "";
    if (tier === "mafatih_only") {
      mafatihOnlyCount++;
      assert(!provHtml.includes("prov-pending-notice") && !popHtml.includes("prov-pending-notice"), `mafatih_only record #${rec.id} must not render pending notice`);
    } else if (tier === "structural_note") {
      structuralNoteCount++;
      assert(!provHtml.includes("prov-pending-notice") && !popHtml.includes("prov-pending-notice"), `structural_note record #${rec.id} must not render pending notice`);
    } else if (tier === "source_linked") {
      const hasNumericPage = citations.some(c => typeof c.page === "number" && Number.isFinite(c.page) && c.page >= 1);
      if (!hasNumericPage) {
        sourceLinkedPendingCount++;
        assert(provHtml.includes("prov-pending-notice"), `source_linked record #${rec.id} without numeric page must keep prov-pending-notice`);
      }
    }
  }
  const synthMafatih = { id: 99901, title: "اختبار مفاتيح", verification_status: "mafatih_only", citations: [{ source_id: "mafatih", book_title: "مفاتيح الجنان", author: "الشيخ عباس القمي", narrator_specificity: "compiler" }] };
  assert(!renderProvenanceHtml(synthMafatih).includes("prov-pending-notice") && renderProvenanceHtml(synthMafatih).includes("دون تخريج حديثي منفصل") && !renderActSourcePopoverHtml(synthMafatih).includes("prov-pending-notice"), "Synthetic mafatih_only record must show compiler context without pending notice");
  const synthStructural = { id: 99902, title: "اختبار ملاحظة", entry_kind: "structural_note", citations: [{ source_id: "mafatih", book_title: "مفاتيح الجنان", author: "الشيخ عباس القمي", attribution_type: "structural_note" }] };
  assert(!renderProvenanceHtml(synthStructural).includes("prov-pending-notice") && renderProvenanceHtml(synthStructural).includes("مقدمة تحريرية") && !renderActSourcePopoverHtml(synthStructural).includes("prov-pending-notice"), "Synthetic structural_note record must show editorial context without pending notice");

  const emptySourcesOpts = { sourcesById: new Map(), citationsById: {} };
  const emptyProvBookRe = /<div class="prov-book">\s*<span>\s*<\/span>/;
  const emptyAuthorRowRe = /<dt>المؤلف:<\/dt>\s*<dd>\s*<\/dd>/;
  let blankBookCount = 0;
  let emptyAuthorCount = 0;
  for (const rec of datasets.full) {
    const citEntry = datasets.citations[String(rec.id)];
    const mergedRec = citEntry ? { ...rec, citations: citEntry.citations } : rec;
    const provEmptyHtml = renderProvenanceHtml(mergedRec, emptySourcesOpts);
    const popEmptyHtml = renderActSourcePopoverHtml(mergedRec, emptySourcesOpts);
    if (emptyProvBookRe.test(provEmptyHtml) || emptyProvBookRe.test(popEmptyHtml)) blankBookCount++;
    if (emptyAuthorRowRe.test(provEmptyHtml)) emptyAuthorCount++;
  }
  assert(blankBookCount === 0 && emptyAuthorCount === 0, `Unresolved compact citations with empty sourcesById must emit 0 blank book titles and 0 empty author rows (got blankBooks=${blankBookCount}, emptyAuthors=${emptyAuthorCount})`);
  const synthNoAuthorProv = renderProvenanceHtml({ id: 99903, title: "اختبار بدون مؤلف", citations: [{ book_title: "كتاب اختبار", author: "" }] }, emptySourcesOpts);
  assert(synthNoAuthorProv.includes("<span>كتاب اختبار</span>") && !emptyAuthorRowRe.test(synthNoAuthorProv), "renderProvenanceHtml must render book title and omit empty author <dl> row when author is blank");
  const synthResolvedMap = new Map([["misbah_al_mutahajjid", { source_id: "misbah_al_mutahajjid", book_title: "مصباح المتهجد", author: "الشيخ الطوسي", edition: "مؤسسة فقه الشيعة" }]]);
  const synthCompactProv = renderProvenanceHtml({ id: 99904, title: "اختبار مضغوط", citations: [{ source_id: "misbah_al_mutahajjid", page: 12 }] }, { sourcesById: synthResolvedMap, citationsById: {} });
  assert(synthCompactProv.includes("<span>مصباح المتهجد</span>") && synthCompactProv.includes("<dd>الشيخ الطوسي</dd>"), "renderProvenanceHtml must expand compact source_id citations when sourcesById is populated");

  const rec305 = datasets.full.find(r => r.id === 305);
  const cit305 = datasets.citations["305"];
  const citations305 = (cit305 && Array.isArray(cit305.citations) ? cit305.citations : (rec305 && rec305.citations)) || [];
  const notice305 = getCitationPendingNoticeText(citations305, { verification_tier: rec305?.verification_tier || "source_linked" });
  assert(notice305.includes("المرجع الثانوي") && notice305.includes("للمصدر الأولي"), `ID 305 must emit mixed-pagination notice (got: "${notice305}")`);
  const noticeMixedGeneric = getCitationPendingNoticeText([
    { source_id: "bihar_al_anwar", source_tier: "secondary", volume: 99, page: 114, narrator_specificity: "specific" },
    { source_id: "misbah_al_zair", source_tier: "primary", narrator_specificity: "generic_umbrella" }
  ], { verification_tier: "umbrella_linked" });
  assert(noticeMixedGeneric.includes("المرجع الثانوي") && noticeMixedGeneric.includes("والرواة") && noticeMixedGeneric.includes("للمصدر الأولي"), `Synthetic mixed-pagination record with generic_umbrella mismatch`);

  const accItems = getAccordionItems([
    { title: "النهوض والاستعداد", body: "النهوض والاستعداد للعبادة." },
    { title: "النية", body: "أصلي هذه الصلاة قربة إلى الله تعالى." },
    { title: "الركعة الأولى", body: "قراءة الفاتحة." }
  ], { includeWudu: true, fadila: "فضل عظيم لهذه الصلاة." });
  const titles = accItems.map(x => x.title);
  const prepIdx = titles.indexOf("النهوض والاستعداد");
  const wuduIdx = titles.findIndex(t => t.includes("الوضوء"));
  const niyyahIdx = titles.indexOf("النية");
  assert(prepIdx >= 0 && wuduIdx === prepIdx + 1 && niyyahIdx === wuduIdx + 1, `Wudu step must appear right after النهوض والاستعداد and before النية (got: ${titles.join(" -> ")})`);

  const wuduFirstItems = getAccordionItems([
    { title: "فضيلة هذا العمل", text: "فضل عظيم." },
    { title: "النية واستقبال القبلة", text: "استقبال القبلة." },
    { title: "كيفية الأداء", text: "قراءة النص." }
  ], { includeWudu: true, wuduFirst: true });
  assert(wuduFirstItems.length === 4 && wuduFirstItems[0].title.includes("الوضوء") && !wuduFirstItems[0].title.includes("اختياري"), "getAccordionItems(..., { includeWudu: true, wuduFirst: true }) must put Wudu first without اختياري");
  const guideBarHtml = coreHooks.buildModalProgressBarHtml({ done: false, steps: [0] }, 4, { showCompleteBtn: false });
  assert(guideBarHtml.includes("1/4") && !guideBarHtml.includes("dlgCompleteAllBtn") && !guideBarHtml.includes("إكمال العمل"), "buildModalProgressBarHtml(..., { showCompleteBtn: false }) must omit Complete Deed button");

  // =========================================================================
  // 5. Runtime Tests: Qibla Auto-Live + iOS Fallback, Exact GPS, Imsakiyah Fasting
  // =========================================================================
  await withMockEnv(
    {
      presets: ["browserTimers", "location"],
      globalKeys: ["DeviceOrientationEvent"],
      frames: true,
      timers: true,
      storage: true,
      state: ["coordsSource", "cities", "gpsLoading", "onlineGeocodingEnabled", "qiblaDialogOpen", "locationNeedsMigration"],
      coreHooks: ["showModal", "resetSharedModalState"],
      cleanup() { lazyHooks.stopQiblaCompass?.(); }
    },
    async ({ setGlobal }) => {
      await import("../../assets/js/pages/times.js");
      await import("../../assets/js/imsakiyah-modal.js");

      const QIBLA_EL_IDS = [
        "qiblaCompassWrap", "qiblaDialGroup", "qiblaPointerGroup", "qiblaKaabaMarker",
        "qiblaKaabaDegLabel", "qiblaHeadingCard", "qiblaHeadingVal", "qiblaHeadingCardinal",
        "qiblaModePill", "qiblaNoticeBox", "qiblaNoticeText", "qiblaCtaBar",
        "qiblaDegreeVal", "qiblaCardinalVal", "qiblaCompassSvg"
      ];
      const { doc, byId } = createMockDocument({
        page: "times",
        presets: ["modal", "snack"],
        elements: QIBLA_EL_IDS,
        elementOptions: {
          onInnerHTML(el, html) { if (!html.includes('id="qiblaPermissionBtn"')) el._permBtn = null; },
          querySelector(el, sel) {
            if (sel === "#qiblaPermissionBtn" && el.innerHTML.includes('id="qiblaPermissionBtn"')) {
              if (!el._permBtn) el._permBtn = createMockElement("button", "qiblaPermissionBtn");
              return el._permBtn;
            }
            return undefined;
          }
        }
      });
      byId.get("modalRoot").hidden = false;

      const mockWin = createMockEventTarget();
      setGlobal("window", mockWin);
      setGlobal("document", doc);
      coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
      coreHooks.showModal = () => { byId.get("modalRoot").hidden = false; };

      // 5a. Qibla auto-live (non-iOS)
      state.coords = { lat: 31.891234, lng: 47.213456 };
      setGlobal("DeviceOrientationEvent", function DeviceOrientationEvent() {});
      const qiblaMod = await import("../../assets/js/qibla.js");
      qiblaMod.openQiblaDialog();
      assert(mockWin.listenerCount("deviceorientationabsolute") === 1 && mockWin.listenerCount("deviceorientation") === 1, "Qibla modal must automatically attach orientation listeners on open");
      assert(byId.get("qiblaCtaBar").hidden === true && byId.get("dlgFoot").hidden === true && byId.get("qiblaHeadingCard").hidden === true, "Qibla CTA bar, #dlgFoot, and heading card must stay hidden before live sensor heading arrives");

      mockWin.dispatch("deviceorientationabsolute", { absolute: true, alpha: 180 });
      assert(byId.get("qiblaCompassWrap").dataset.mode === "live", `Qibla compass must enter live mode automatically on sensor event (got ${byId.get("qiblaCompassWrap").dataset.mode})`);
      assert(byId.get("qiblaHeadingCard").hidden === false && byId.get("qiblaHeadingVal").textContent !== "—", "Qibla heading card must become visible with live heading in live mode");
      assert(byId.get("qiblaModePill").textContent === "وجّه السهم نحو الكعبة", `Live Qibla mode pill mismatch (got '${byId.get("qiblaModePill").textContent}')`);
      lazyHooks.stopQiblaCompass?.();

      // 5b. Qibla iOS permission granted
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1", maxTouchPoints: 5 });
      let iosReqCalls = 0;
      setGlobal("DeviceOrientationEvent", { requestPermission() { iosReqCalls++; return Promise.resolve("granted"); } });
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(iosReqCalls === 1 && mockWin.listenerCount("deviceorientation") === 1 && byId.get("qiblaCtaBar").hidden === true && byId.get("dlgFoot").hidden === true, "iOS Qibla open must requestPermission and start live compass with no button shown");
      lazyHooks.stopQiblaCompass?.();

      // 5c. Qibla iOS permission rejected
      setGlobal("DeviceOrientationEvent", { requestPermission() { return Promise.reject(new Error("NotAllowedError: user gesture required")); } });
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(byId.get("qiblaCompassWrap").dataset.mode === "ios-permission" && byId.get("qiblaCtaBar").hidden === false && byId.get("dlgFoot").hidden === false && byId.get("qiblaCtaBar").innerHTML.includes('id="qiblaPermissionBtn"'), "Rejected iOS requestPermission must show minimal #qiblaPermissionBtn fallback inside #dlgFoot");
      lazyHooks.stopQiblaCompass?.();

      // 5d. Non-iOS Chromium with requestPermission returning "denied"
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", maxTouchPoints: 0 });
      let nonIosReqCalls = 0;
      setGlobal("DeviceOrientationEvent", { requestPermission() { nonIosReqCalls++; return Promise.resolve("denied"); } });
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(nonIosReqCalls === 0 && byId.get("qiblaCompassWrap").dataset.mode !== "ios-denied" && byId.get("qiblaCtaBar").hidden === true && byId.get("dlgFoot").hidden === true, "Non-iOS Chromium must skip iOS permission flow and keep #qiblaCtaBar and #dlgFoot hidden");
      lazyHooks.stopQiblaCompass?.();

      // 5d2. Kaaba-only Qibla bearing parity, 3D tilt-compensated compass heading,
      // absolute-only gating, 0°/360° smoothing, and unresolved location states
      const angleError = (a, b) => Math.abs((((b - a) % 360) + 540) % 360 - 180);
      const amaraLat = 31.8359;
      const amaraLng = 47.1448;
      const qiblaDeg = AstroEngine.computeQibla(amaraLat, amaraLng);
      const bearingDeg = qiblaMod.computeQiblaBearing(amaraLat, amaraLng);
      assert(Math.abs(qiblaDeg - bearingDeg) < 0.001, `Kaaba bearing (${bearingDeg}) must match computeQibla (${qiblaDeg})`);
      assert(angleError(qiblaMod.extractCompassHeading({ webkitCompassHeading: 214.5 }, 90), 214.5) < 0.01, "webkitCompassHeading must NOT double-apply screenAngle");
      assert(qiblaMod.extractCompassHeading({ webkitCompassHeading: -1 }, 0) === null, "Negative webkitCompassHeading (-1 uncalibrated sentinel) must return null");
      for (const [ev, isAbs, exp, msg] of [
        [{ webkitCompassHeading: 120 }, false, true, "Valid webkitCompassHeading must be treated as absolute"],
        [{ webkitCompassHeading: -1 }, false, false, "Negative webkitCompassHeading must NOT be treated as absolute"],
        [{ absolute: true, alpha: 146 }, false, true, "deviceorientation with absolute===true must be accepted"],
        [{ absolute: true, alpha: 146 }, true, true, "deviceorientationabsolute with absolute===true must be accepted"],
        [{ absolute: false, alpha: 146 }, true, false, "deviceorientationabsolute with absolute===false must be rejected"],
        [{ absolute: false, alpha: 146 }, false, false, "Relative deviceorientation (absolute===false) must be rejected"],
        [{ alpha: 146 }, false, false, "Relative deviceorientation without absolute===true must be rejected"]
      ]) {
        assert(qiblaMod.isAbsoluteOrientationEvent(ev, isAbs) === exp, msg);
      }
      for (const [name, ev, s, exp] of [
        ["flat portrait North", { alpha: 0, beta: 0, gamma: 0 }, 0, 0],
        ["flat portrait East", { alpha: 270, beta: 0, gamma: 0 }, 0, 90],
        ["flat portrait South", { alpha: 180, beta: 0, gamma: 0 }, 0, 180],
        ["flat portrait West", { alpha: 90, beta: 0, gamma: 0 }, 0, 270],
        ["tilted 45° + rolled 25° portrait (Qibla 214°)", { alpha: 146, beta: 45, gamma: 25 }, 0, 214],
        ["upright 90° portrait (Qibla 214°)", { alpha: 146, beta: 90, gamma: 0 }, 0, 214],
        ["tilted past vertical 100° portrait (Qibla 214°)", { alpha: 146, beta: 100, gamma: 0 }, 0, 214],
        ["flat landscape-primary (90°) North", { alpha: 90, beta: 0, gamma: 0 }, 90, 0],
        ["flat landscape-secondary (270°) North", { alpha: 270, beta: 0, gamma: 0 }, 270, 0],
        ["tilted 45° landscape-primary (90°) North", { alpha: 90, beta: 0, gamma: -45 }, 90, 0],
        ["upright 90° landscape-primary (90°) North", { alpha: 90, beta: 0, gamma: -90 }, 90, 0]
      ]) {
        const got = qiblaMod.extractCompassHeading(ev, s);
        assert(got !== null && angleError(got, exp) < 0.05, `extractCompassHeading(${name}) expected ${exp}°, got ${got}`);
      }
      const wrapUp = qiblaMod.smoothHeadingAngle(358, 2, 0.5);
      const wrapDown = qiblaMod.smoothHeadingAngle(2, 358, 0.5);
      assert(angleError(wrapUp, 0) < 0.01, `smoothHeadingAngle(358 -> 2, 0.5) must cross 0° (got ${wrapUp})`);
      assert(angleError(wrapDown, 0) < 0.01, `smoothHeadingAngle(2 -> 358, 0.5) must cross 0° (got ${wrapDown})`);
      assert(qiblaMod.isQiblaAligned(359, 1, 5) === true, "isQiblaAligned must wrap across 0°/360°");
      assert(qiblaMod.isQiblaAligned(180, 0, 5) === false, "isQiblaAligned must reject opposite direction");
      assert(qiblaMod.isQiblaAligned(0, null, 5) === false, "isQiblaAligned(0, null, 5) must return false (must not coerce null to 0)");
      assert(qiblaMod.isQiblaAligned(0, undefined, 5) === false, "isQiblaAligned(0, undefined, 5) must return false");
      assert(qiblaMod.isQiblaAligned(0, Number.NaN, 5) === false, "isQiblaAligned(0, NaN, 5) must return false");

      // Runtime Qibla relative-vs-absolute gating, screen.orientation API, and unresolved location states
      {
        const { doc: qDoc, byId: qById } = createMockDocument({
          page: "times",
          presets: ["modal", "snack"],
          elements: [...QIBLA_EL_IDS, "qiblaPickLocBtn"]
        });
        qById.get("modalRoot").hidden = false;
        const qWin = createMockEventTarget();
        const screenOrientation = createMockEventTarget();
        let mockScreenAngle = 0;
        let screenAngleReads = 0;
        Object.defineProperty(screenOrientation, "angle", {
          get() { screenAngleReads++; return mockScreenAngle; }
        });
        withMockEnv(
          {
            dom: { doc: qDoc },
            frames: true,
            timers: true,
            globals: {
              DeviceOrientationEvent: function DeviceOrientationEvent() {},
              window: qWin,
              screen: { orientation: screenOrientation }
            },
            state: ["coords", "locationStatus", "qiblaDialogOpen"],
            coreHooks: ["showModal", "resetSharedModalState", "openLocationModal"],
            cleanup() { lazyHooks.stopQiblaCompass?.(); }
          },
          ({ frames: qFrames }) => {
            coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
            coreHooks.showModal = () => { qById.get("modalRoot").hidden = false; };
            state.coords = { lat: amaraLat, lng: amaraLng };
            qiblaMod.openQiblaDialog();
            assert(!qById.get("dlgBody").innerHTML.includes("qiblaTargetBar"), "Rendered Qibla dialog must NOT include #qiblaTargetBar");
            assert(!qById.get("dlgBody").innerHTML.includes("qiblaLocPill") && !qById.get("dlgBody").innerHTML.includes("qibla-loc-pill"), "Rendered Qibla dialog must NOT include bottom-left #qiblaLocPill badge");
            assert(!qWin.listeners.has("orientationchange"), "openQiblaDialog must NOT register deprecated window orientationchange listener");
            assert(screenOrientation.listenerCount("change") === 1, "openQiblaDialog must register exactly one screen.orientation change listener");

            qWin.dispatch("deviceorientation", { absolute: false, alpha: 30, beta: 0, gamma: 0 });
            assert(qById.get("qiblaCompassWrap").dataset.mode === "waiting", `Relative deviceorientation must NOT hijack compass into live mode (got ${qById.get("qiblaCompassWrap").dataset.mode})`);

            qWin.dispatch("deviceorientationabsolute", { absolute: true, alpha: 146, beta: 45, gamma: 20 });
            assert(qById.get("qiblaCompassWrap").dataset.mode === "live", `Absolute orientation event must enter live mode (got ${qById.get("qiblaCompassWrap").dataset.mode})`);
            assert(qById.get("qiblaModePill").textContent === "أنت متجه نحو القبلة", `Tilted absolute heading facing Kaaba must align (got '${qById.get("qiblaModePill").textContent}')`);

            qWin.dispatch("deviceorientation", { absolute: false, alpha: 326, beta: 0, gamma: 0 });
            assert(qById.get("qiblaHeadingVal").textContent === "214.0°", `Subsequent relative event must NOT alter heading (got '${qById.get("qiblaHeadingVal").textContent}')`);

            const readsBeforeChange = screenAngleReads;
            mockScreenAngle = 90;
            screenOrientation.dispatch("change");
            assert(screenAngleReads > readsBeforeChange, "screen.orientation change event must read updated screen.orientation.angle");
            qWin.dispatch("deviceorientationabsolute", { absolute: true, alpha: 90, beta: 0, gamma: 0 });
            qFrames.flush();
            assert(qById.get("qiblaHeadingVal").textContent !== "214.0°", `screen.orientation change event must update compass heading (still '${qById.get("qiblaHeadingVal").textContent}')`);
            lazyHooks.stopQiblaCompass?.();
            assert(screenOrientation.listenerCount("change") === 0, "stopQiblaCompass must remove screen.orientation change listener");

            let openedLocationWith = null;
            coreHooks.openLocationModal = trigger => { openedLocationWith = trigger; };
            state.coords = null;
            state.locationStatus = "resolving";
            qById.get("a11yStatus").textContent = "";
            qiblaMod.openQiblaDialog();
            assert(qById.get("qiblaCompassWrap").dataset.hasBearing === "false", `Resolving state must set data-has-bearing='false' (got '${qById.get("qiblaCompassWrap").dataset.hasBearing}')`);
            assert(qById.get("qiblaPointerGroup").hidden === true && qById.get("qiblaPointerGroup").dataset.bearing === "" && qById.get("qiblaKaabaDegLabel").textContent === "" && qById.get("qiblaPickLocBtn").hidden === true, "Resolving state must hide pointer/picker and clear bearing labels");
            assert(qById.get("qiblaModePill").textContent === "جارٍ تحديد الموقع...", `Resolving state mode pill mismatch (got '${qById.get("qiblaModePill").textContent}')`);
            qWin.dispatch("deviceorientationabsolute", { absolute: true, alpha: 0, beta: 0, gamma: 0 });
            assert(!qById.get("qiblaCompassWrap").classList.contains("is-aligned") && qById.get("a11yStatus").textContent !== "أنت متجه نحو القبلة" && qById.get("qiblaModePill").textContent === "جارٍ تحديد الموقع...", "Resolving state must NOT trigger alignment on 0° heading");
            lazyHooks.stopQiblaCompass?.();

            state.coords = null;
            state.locationStatus = "unset";
            qById.get("a11yStatus").textContent = "";
            qiblaMod.openQiblaDialog();
            assert(qById.get("qiblaCompassWrap").dataset.hasBearing === "false" && qById.get("qiblaPointerGroup").hidden === true && qById.get("qiblaPickLocBtn").hidden === false, "Unset state must hide pointer and show #qiblaPickLocBtn");
            assert(qById.get("qiblaModePill").textContent === "بانتظار تحديد الموقع لحساب القبلة", `Unset state mode pill mismatch (got '${qById.get("qiblaModePill").textContent}')`);
            qWin.dispatch("deviceorientationabsolute", { absolute: true, alpha: 0, beta: 0, gamma: 0 });
            assert(!qById.get("qiblaCompassWrap").classList.contains("is-aligned") && qById.get("a11yStatus").textContent !== "أنت متجه نحو القبلة", "Unset state must NOT trigger alignment on 0° heading");
            qById.get("qiblaPickLocBtn").onclick?.();
            assert(openedLocationWith === qById.get("qiblaPickLocBtn"), "#qiblaPickLocBtn click must delegate to coreHooks.openLocationModal(btn)");

            state.coords = { lat: amaraLat, lng: amaraLng };
            state.locationStatus = "resolved";
            lazyHooks.refreshQiblaLocationUI?.();
            assert(qById.get("qiblaCompassWrap").dataset.hasBearing === "true" && qById.get("qiblaPointerGroup").hidden === false && qById.get("qiblaPointerGroup").dataset.bearing === bearingDeg.toFixed(1) && qById.get("qiblaKaabaDegLabel").textContent === `${bearingDeg.toFixed(1)}°` && qById.get("qiblaPickLocBtn").hidden === true && qById.get("qiblaModePill").textContent !== "بانتظار تحديد الموقع لحساب القبلة" && qById.get("qiblaModePill").textContent !== "جارٍ تحديد الموقع...", "Resolved coordinates must restore pointer, bearing label, mode pill, and hide #qiblaPickLocBtn");
            lazyHooks.stopQiblaCompass?.();
          }
        );
      }

      // 5e. Exact GPS coordinates preserved end-to-end
      const EXACT_LAT = 31.891234;
      const EXACT_LNG = 47.213456;
      const AMARAH_CENTER = { lat: 31.8356, lng: 47.1449 };
      let geoOpts = null;
      setGlobal("navigator", {
        onLine: true,
        geolocation: { getCurrentPosition(success, _error, opts) { geoOpts = opts; success({ coords: { latitude: EXACT_LAT, longitude: EXACT_LNG } }); } }
      });
      state.gpsLoading = false;
      state.onlineGeocodingEnabled = false;
      state.cities = [{ id: "amarah", cityAr: "العمارة", countryAr: "العراق", lat: AMARAH_CENTER.lat, lng: AMARAH_CENTER.lng, tz: "Asia/Baghdad" }];
      const locMod = await import("../../assets/js/location-hub.js");
      locMod.requestGPS(true, { fromDialog: false });
      assert(geoOpts && geoOpts.enableHighAccuracy === true && geoOpts.maximumAge === 0, "GPS request must enableHighAccuracy: true and maximumAge: 0");
      assert(state.location.source === "gps" && state.location.lat === EXACT_LAT && state.location.lng === EXACT_LNG && state.coords.lat === EXACT_LAT && state.coords.lng === EXACT_LNG, "GPS must store exact coordinates");
      assert(state.location.lat !== AMARAH_CENTER.lat && state.location.lng !== AMARAH_CENTER.lng, "GPS coordinates must NEVER snap to nearest city center");
      const hydrated = readSavedLocation();
      assert(hydrated.source === "gps" && hydrated.lat === EXACT_LAT && hydrated.lng === EXACT_LNG, "Reload hydration must preserve exact GPS coords");
      state.locationNeedsMigration = true;
      coreHooks.migrateLegacyLocationIfNeeded();
      assert(state.location.lat === EXACT_LAT && state.location.lng === EXACT_LNG, "Legacy location migration must NEVER overwrite exact GPS lat/lng");
      assert(Math.abs(AstroEngine.computeQibla(EXACT_LAT, EXACT_LNG) - AstroEngine.computeQibla(AMARAH_CENTER.lat, AMARAH_CENTER.lng)) > 0.01, "Exact GPS Qibla bearing must differ from city center bearing");

      // 5f. Monthly Imsakiyah fasting classification (Shia Ja'fari fiqh)
      assert(typeof getFastingDayInfo === "function", "getFastingDayInfo must be exported from tz-calc.js");
      const getFast = getFastingDayInfo;
      for (let d = 1; d <= 30; d++) {
        const info = getFast({ month: 9, day: d, dow: d % 7, daysInMonth: 30 });
        assert(info && info.type === "obligatory" && !info.badge && !info.occasion, `Ramadan day ${d} must be obligatory fasting without a 'واجب' badge`);
      }
      for (const dow of [0, 1, 4]) {
        assert(getFast({ month: 10, day: 1, dow }) === null, `1 Shawwal (dow=${dow}) must NOT be marked as fasting`);
        assert(getFast({ month: 12, day: 10, dow }) === null, `10 Dhu al-Hijjah (dow=${dow}) must NOT be marked as fasting`);
        assert(getFast({ month: 1, day: 10, dow }) === null, `10 Muharram (dow=${dow}) must NOT be marked as fasting`);
      }
      const dh13 = getFast({ month: 12, day: 13, dow: 2 });
      assert(dh13 && dh13.type === "recommended" && dh13.reasons.includes("الأيام البيض"), "13 Dhu al-Hijjah must be restored as recommended Ayyam al-Bid outside Mina");
      assert(getFast({ month: 12, day: 11, dow: 1 })?.type === "recommended", "11 Dhu al-Hijjah on Monday must be recommended outside Mina");
      assert(getFast({ month: 12, day: 12, dow: 4 })?.type === "recommended", "12 Dhu al-Hijjah on Thursday must be recommended outside Mina");
      assert(getFast({ month: 12, day: 11, dow: 2 }) === null, "11 Dhu al-Hijjah on ordinary Tuesday must not be marked");
      for (const d of [13, 14, 15]) {
        const r = getFast({ month: 7, day: d, dow: 2 });
        assert(r && r.type === "recommended" && r.reasons.includes("الأيام البيض"), `Rajab ${d} must be recommended Ayyam al-Bid`);
      }
      assert(getFast({ month: 12, day: 14, dow: 2 })?.type === "recommended" && getFast({ month: 12, day: 15, dow: 3 })?.type === "recommended", "14-15 Dhu al-Hijjah must be recommended");

      const safarMon = getFast({ month: 2, day: 5, dow: 1, daysInMonth: 29 });
      assert(safarMon && safarMon.type === "recommended" && safarMon.isWeekly === true && safarMon.occasion === "" && safarMon.reasons.length === 0, "Weekly-only Monday must have empty occasion");
      const safarThu = getFast({ month: 2, day: 8, dow: 4, daysInMonth: 29 });
      assert(safarThu && safarThu.type === "recommended" && safarThu.isWeekly === true && safarThu.occasion === "" && safarThu.reasons.length === 0, "Weekly-only Thursday must have empty occasion");
      assert(getFast({ month: 2, day: 6, dow: 2 }) === null, "Ordinary Tuesday in Safar must not be marked");

      const rajab1Mon = getFast({ month: 7, day: 1, dow: 1, daysInMonth: 30 });
      assert(rajab1Mon && rajab1Mon.type === "recommended" && rajab1Mon.occasion === "أول رجب" && !rajab1Mon.reasons.includes("الاثنين"), "1 Rajab on Monday must show only 'أول رجب'");
      const ghadirThu = getFast({ month: 12, day: 18, dow: 4, daysInMonth: 30 });
      assert(ghadirThu && ghadirThu.type === "recommended" && ghadirThu.occasion === "عيد الغدير" && !ghadirThu.reasons.includes("الخميس"), "18 Dhu al-Hijjah on Thursday must show only 'عيد الغدير'");

      for (const [args, expectedReason] of [
        [{ month: 1, day: 9, dow: 2 }, "أول تسعة من محرم"],
        [{ month: 3, day: 1, dow: 2 }, "أول ربيع الأول"],
        [{ month: 3, day: 17, dow: 2 }, "المولد النبوي"],
        [{ month: 7, day: 1, dow: 2 }, "أول رجب"],
        [{ month: 7, day: 27, dow: 2 }, "يوم المبعث"],
        [{ month: 7, day: 29, dow: 2, daysInMonth: 29 }, "آخر يوم من رجب"],
        [{ month: 7, day: 30, dow: 2, daysInMonth: 30 }, "آخر يوم من رجب"],
        [{ month: 8, day: 1, dow: 2 }, "أول شعبان"],
        [{ month: 8, day: 28, dow: 2, daysInMonth: 29 }, "أواخر شعبان"],
        [{ month: 11, day: 25, dow: 2 }, "دحو الأرض"],
        [{ month: 12, day: 9, dow: 2 }, "يوم عرفة"],
        [{ month: 12, day: 18, dow: 2 }, "عيد الغدير"],
        [{ month: 12, day: 24, dow: 2 }, "يوم المباهلة"]
      ]) {
        const res = getFast(args);
        assert(res && res.type === "recommended" && res.reason === expectedReason, `Expected recommended fasting '${expectedReason}' for ${args.month}/${args.day}, got ${JSON.stringify(res)}`);
      }
      assert(getFast({ month: 7, day: 29, dow: 2, daysInMonth: 30 }) === null, "29 Rajab in a 30-day Rajab month (non-Mon/Thu) must not be marked");
    }
  );

  // =========================================================================
  // 6. Runtime Tests: Notification Direct-Enable, Popover Toggle, Disable & Blocked Recovery
  // =========================================================================
  await withMockEnv(
    {
      preset: "alerts",
      globalKeys: ["requestAnimationFrame"],
      state: ["coords", "locationDialogOpen"],
      cleanup() {
        try { dismissToast(); } catch {}
      }
    },
    async ({ setGlobal }) => {
      await import("../../assets/js/alert-sync.js");
      let fakeTimer = 1;
      const queuedTimers = [];
      const mockStorage = createMockStorage();
      setGlobal("setTimeout", (fn, ms) => {
        if (typeof fn === "function" && (ms === undefined || ms <= 50)) queuedTimers.push(fn);
        return fakeTimer++;
      });
      setGlobal("clearTimeout", () => {});
      setGlobal("requestAnimationFrame", fn => { if (typeof fn === "function") fn(); return fakeTimer++; });
      setGlobal("localStorage", mockStorage);

      const dom = createNotificationMockDocument({
        page: "settings",
        extraElements: [
          ["notifMenuWrap", "div", { hidden: true }],
          ["notifPopover", "div", { hidden: true }],
          ["settingsBtn", "a"],
          ["modalRoot", "div", { hidden: false }],
          "locCurrentCity", "locCurrentBadge", "locCurrentCoords",
          ["settingsAlertsCard", "section"],
          ["settingsNotifStateBadge", "span"],
          ["settingsNotifRecoverySteps", "ol", { hidden: true }],
          ["settingsNotifDefaultLocWarn", "div", { hidden: true }],
          ["settingsNotifEnableBtn", "button", { hidden: true }],
          ["settingsNotifDisableBtn", "button", { hidden: true }],
          ["snack", "div"], ["snackIcon", "svg"], ["snackMsg", "span"],
          ["snackActionBtn", "button", { hidden: true }], ["a11yStatus", "div"]
        ]
      });
      const byId = dom.byId;
      let recoveryFocused = false;
      byId.get("settingsNotifRecoverySteps").focus = () => { recoveryFocused = true; };
      byId.get("settingsNotifRecoverySteps").scrollIntoView = () => {};
      setGlobal("document", dom.doc);
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 });

      let permRequestCount = 0;
      installMockNotification({
        permission: "default",
        href: "https://amli.local/index.html",
        requestPermission: async MockNotif => { permRequestCount++; MockNotif.permission = "granted"; return "granted"; }
      });
      state.coords = { lat: 31.8356, lng: 47.1449 };
      state.stations = [];
      state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: true, dhuhr: true, maghrib: true });

      let settingsFocused = false;
      byId.get("settingsBtn").focus = () => { settingsFocused = true; dom.doc.activeElement = byId.get("settingsBtn"); };
      byId.get("notifBtn").hidden = true;
      syncNotifBtn();
      assert(byId.get("notifBtn").hidden === false && byId.get("notifMenuWrap").hidden === false, "Default permission must unhide #notifBtn and #notifMenuWrap");
      dom.doc.activeElement = byId.get("notifBtn");
      await handleNotifBtnClick({ stopPropagation() {} });
      assert(permRequestCount === 1 && byId.get("notifPopover").hidden === true, "Clicking #notifBtn while permission==='default' must enable directly without opening popover");
      assert(byId.get("notifBtn").hidden === true && byId.get("notifMenuWrap").hidden === true && settingsFocused === true, "Enabling notifications must hide #notifBtn and #notifMenuWrap and safely transfer focus away from #notifBtn");
      assert(byId.get("notifBtn").getAttribute("aria-label") === "الإشعارات مفعّلة" && byId.get("notifBtn").classList.contains("is-active"), "Enabled #notifBtn must retain active label and class");

      handleNotifDisableClick({ preventDefault() {}, stopPropagation() {} });
      assert(state.alertPrefs.enabled === false && byId.get("notifPopover").hidden === true, "handleNotifDisableClick must disable and immediately close #notifPopover");
      assert(byId.get("notifBtn").hidden === false && byId.get("notifMenuWrap").hidden === false, "Disabling notifications must restore #notifBtn and #notifMenuWrap");
      assert(byId.get("notifBtn").getAttribute("aria-expanded") === null && byId.get("notifBtn").getAttribute("aria-controls") === null && byId.get("notifBtn").getAttribute("aria-label") === "تفعيل الإشعارات" && !byId.get("notifBtn").classList.contains("is-active"), "Disabled #notifBtn must revert ARIA and active class");
      assert(byId.get("notifDisableBtn").getAttribute("aria-pressed") === "true" && byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "true", "Disable buttons must reflect aria-pressed='true'");
      assert(JSON.parse(mockStorage.getItem("mafatih_alert_prefs_v1")).enabled === false, "handleNotifDisableClick must persist enabled: false");
      assert(coreHooks.scheduleNextStationAlert(new Date("2026-06-15T09:00:00Z"), [{ id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-06-15T10:00:00Z"), isCore: true }]) === null, "scheduleNextStationAlert must schedule nothing when alertPrefs.enabled === false");

      await handleNotifBtnClick({ stopPropagation() {} });
      assert(state.alertPrefs.enabled === true && byId.get("notifPopover").hidden === true && byId.get("notifBtn").hidden === true && byId.get("notifMenuWrap").hidden === true && byId.get("notifBtn").classList.contains("is-active"), "Clicking #notifBtn while disabled must directly re-enable and hide #notifBtn without opening popover");

      assert(formatApproxCoords(24.7136, 46.6753) === "24.71°, 46.68°" && formatApproxCoords(31.891234, 47.213456) === "31.89°, 47.21°", "formatApproxCoords must round to 2 decimals");
      state.location = { lat: 24.713649, lng: 46.675296, cityAr: "الرياض", countryAr: "السعودية", tz: "Asia/Riyadh", source: "gps" };
      state.locationDialogOpen = true;
      syncLocationUI();
      assert(byId.get("locCurrentCity").textContent === "الرياض — السعودية" && byId.get("locCurrentBadge").textContent === "GPS" && byId.get("locCurrentCoords").textContent === "24.71°, 46.68°" && state.location.lat === 24.713649 && state.location.lng === 46.675296, "syncLocationUI must display city, GPS badge, approx coords while preserving full precision");

      installMockNotification({ permission: "denied", href: "https://amli.local/settings.html" });
      state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: false };
      syncNotifBtn();
      assert(byId.get("settingsNotifRecoverySteps").hidden === false && byId.get("settingsNotifStateBadge").textContent === "محظورة", "syncNotifBtn must keep #settingsNotifRecoverySteps visible and show 'محظورة' when denied even if enabled=false");
      await handleNotifEnableClick();
      while (queuedTimers.length) queuedTimers.shift()();
      assert(byId.get("snackMsg").textContent.includes("الإشعارات محظورة") && byId.get("a11yStatus").textContent.includes("الإشعارات محظورة") && recoveryFocused === true, "handleNotifEnableClick while denied must toast, announce, and focus #settingsNotifRecoverySteps");
    }
  );

  // =========================================================================
  // 7. Runtime Tests: Hijri Offset Normalization & Modal In-Place Reset
  // =========================================================================
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage"],
      state: ["hijriOffset", "hijri", "viewHijri", "selectedDay"],
      coreHooks: { renderWorshipTimes: undefined, renderTrackerTab: undefined, renderLibraryTab: undefined },
      cleanup() { dismissToast(); }
    },
    async ({ setGlobal }) => {
      for (const val of [-365, -30, -5, -2, -1, 0, 1, 2, 5, 14, 365]) {
        assert(normalizeHijriOffset(val) === val && normalizeHijriOffset(String(val)) === val, `normalizeHijriOffset must accept integer ${val}`);
      }
      assert(normalizeHijriOffset("abc") === 0 && normalizeHijriOffset(1.5) === 0, "normalizeHijriOffset must reject non-integers");

      const mockLS = createMockStorage();
      const { doc, byId, bySelector: elMap } = createMockDocument({
        presets: ["modal", "snack", "hijri"]
      });
      setGlobal("localStorage", mockLS);
      setGlobal("document", doc);

      const [dlgTitle, dlgBody, modalRoot, previewDateEl, previewBadgeEl, dlgCloseBtn, decBtn, incBtn, inputEl, resetBtn, applyBtn] = [
        "dlgTitle", "dlgBody", "modalRoot", "hijriDlgPreviewDate", "hijriDlgPreviewBadge",
        "dlgCloseBtn", "hijriCustomDecBtn", "hijriCustomIncBtn", "hijriCustomOffsetInput",
        "hijriDlgResetBtn", "hijriDlgApplyBtn"
      ].map(id => byId.get(id));

      state.hijriOffset = 0;
      await openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));
      assert(dlgTitle.textContent === "التاريخ الهجري" && !dlgBody.innerHTML.includes("التاريخ الافتراضي") && !dlgBody.innerHTML.includes("بدون إزاحة") && !dlgBody.innerHTML.includes("الإزاحة المفعّلة حالياً") && !dlgBody.innerHTML.includes("hijriDlgAutoDate") && !dlgBody.innerHTML.includes("hijriDlgCurrentOffset") && !dlgBody.innerHTML.includes("hijri-dlg-meta") && !dlgBody.innerHTML.includes("ضبط سريع لرؤية الهلال") && !dlgBody.innerHTML.includes("hijri-preset-grid") && !dlgBody.innerHTML.includes("data-hijri-preset") && !dlgBody.innerHTML.includes("hijri-dlg-note") && dlgBody.innerHTML.includes("تعديل التاريخ بالأيام") && dlgBody.innerHTML.includes("<span>إعادة ضبط</span>") && !dlgBody.innerHTML.includes("إعادة ضبط سريع") && !dlgBody.innerHTML.includes("إعادة الضبط للافتراضي") && previewBadgeEl.textContent === "افتراضي", "Rendered Hijri modal structure and default badge must match v150 spec");

      for (let i = 0; i < 5; i++) decBtn.onclick();
      assert(inputEl.value === "-5" && !decBtn.disabled, "Stepping down 5 times from 0 must reach -5 with decBtn still enabled");
      inputEl.value = "14";
      inputEl.oninput();
      assert(previewBadgeEl.textContent === "+14 يوماً", `Preview badge must reflect +14 يوماً (got '${previewBadgeEl.textContent}')`);
      applyBtn.onclick();
      assert(state.hijriOffset === 14 && mockLS.getItem(HIJRI_OFFSET_KEY) === "14" && previewDateEl.textContent.length > 0, "Applying +14 must persist state and localStorage");

      let inputFocusCalls = 0;
      let inputSelectCalls = 0;
      let inputBlurCalls = 0;
      inputEl.focus = () => { inputFocusCalls += 1; doc.activeElement = inputEl; };
      inputEl.select = () => { inputSelectCalls += 1; };
      inputEl.blur = () => {
        inputBlurCalls += 1;
        if (doc.activeElement === inputEl) doc.activeElement = null;
        if (typeof inputEl.onblur === "function") inputEl.onblur();
      };
      for (const btn of [applyBtn, incBtn, decBtn, resetBtn, dlgCloseBtn]) {
        btn.focus = () => { doc.activeElement = btn; };
      }
      await openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));
      assert(modalRoot.hidden === false && dlgBody.innerHTML.includes('id="hijriAdjustDialog"') && inputEl.value === "14" && previewBadgeEl.textContent === "+14 يوماً", "Re-opened Hijri modal must reflect +14");
      doc.activeElement = resetBtn;
      resetBtn.onclick();
      assert(state.hijriOffset === 0 && mockLS.getItem(HIJRI_OFFSET_KEY) === "0" && inputEl.value === "0" && previewBadgeEl.textContent === "افتراضي" && resetBtn.disabled === true && modalRoot.hidden === false && doc.activeElement === applyBtn && inputFocusCalls === 0 && inputSelectCalls === 0, "Resetting Hijri offset must move focus to #hijriDlgApplyBtn in place without closing modal or focusing input");

      // Fallback focus handoff: applyBtn disabled -> incBtn; applyBtn & incBtn disabled -> #dlgCloseBtn
      incBtn.onclick();
      assert(inputEl.value === "1" && resetBtn.disabled === false, "Stepping to +1 must re-enable resetBtn");
      applyBtn.disabled = true;
      doc.activeElement = resetBtn;
      resetBtn.onclick();
      assert(resetBtn.disabled === true && doc.activeElement === incBtn && modalRoot.hidden === false && inputFocusCalls === 0, "Resetting with #hijriDlgApplyBtn disabled must fall back focus to #hijriCustomIncBtn");

      decBtn.onclick();
      assert(inputEl.value === "-1" && resetBtn.disabled === false, "Stepping to -1 must re-enable resetBtn");
      incBtn.hidden = true;
      doc.activeElement = resetBtn;
      resetBtn.onclick();
      assert(resetBtn.disabled === true && doc.activeElement === dlgCloseBtn && modalRoot.hidden === false && inputFocusCalls === 0, "Resetting with #hijriDlgApplyBtn disabled and #hijriCustomIncBtn hidden must fall back focus to #dlgCloseBtn");
      applyBtn.disabled = false;
      incBtn.hidden = false;

      for (let i = 0; i < 3; i++) decBtn.onclick();
      assert(inputEl.value === "-3" && previewBadgeEl.textContent === "−3 أيام", "Stepping draft to -3 must update input and preview");
      doc.activeElement = inputEl;
      resetBtn.onclick();
      assert(inputBlurCalls === 1 && inputFocusCalls === 0 && inputSelectCalls === 0 && doc.activeElement !== inputEl && inputEl.value === "0" && previewBadgeEl.textContent === "افتراضي" && modalRoot.hidden === false, "Resetting uncommitted draft while input focused must blur input and keep modal open");
    }
  );

  // =========================================================================
  // 8. Runtime Test: Reader Compact Citation Load Failure & Retry Recovery
  // =========================================================================
  await withMockEnv(
    {
      globalKeys: ["document", "window"],
      state: ["activeReader", "sourcesById", "citationsById", "progress"],
      coreHooks: ["loadProvenancePopoverModule"],
      lazyHooks: ["isCitationBucketCached", "renderProvenanceHtml"]
    },
    async ({ setGlobal }) => {
      const { renderReaderItemContent } = await import("../../assets/js/pages/aml.js");
      const provBox = createMockElement("div", "");
      provBox.className = "prov-box";
      let retryBtn = null;
      provBox.querySelector = sel => {
        if (sel === "#readerSourcesRetryBtn" && provBox.innerHTML.includes('id="readerSourcesRetryBtn"')) {
          if (!retryBtn) retryBtn = createMockElement("button", "readerSourcesRetryBtn");
          return retryBtn;
        }
        return null;
      };
      const summaryEl = createMockElement("summary", "");
      const sourcesAcc = createMockElement("details", "readerSourcesAccordion");
      sourcesAcc.open = false;
      wireQuerySelector(sourcesAcc, { ".prov-box": provBox, summary: summaryEl });
      const { doc, byId } = createMockDocument({
        page: "aml",
        elements: [["readerView", "main", { hidden: false }], ["readerBody", "div"], ["a11yStatus", "div"]]
      });
      const readerBody = byId.get("readerBody");
      sourcesAcc.parentNode = readerBody;
      wireQuerySelector(readerBody, { "#readerSourcesAccordion": sourcesAcc, ".prov-box": provBox });
      readerBody.querySelectorAll = () => [];
      setGlobal("document", doc);
      setGlobal("window", { location: { search: "" } });

      state.sourcesById = new Map();
      state.citationsById = {};
      state.progress = {};
      lazyHooks.isCitationBucketCached = () => false;
      lazyHooks.renderProvenanceHtml = renderProvenanceHtml;

      let shouldSucceed = false;
      let ensureCalls = 0;
      let refreshCalls = 0;
      coreHooks.loadProvenancePopoverModule = async () => ({
        async ensureCitationsLoaded() {
          ensureCalls++;
          if (!shouldSucceed) return { complete: false, sourcesLoaded: false, failedBuckets: [0], aborted: false };
          state.sourcesById = new Map([["misbah_al_mutahajjid", { source_id: "misbah_al_mutahajjid", book_title: "مصباح المتهجد", author: "الشيخ الطوسي", edition: "مؤسسة فقه الشيعة" }]]);
          return { complete: true, sourcesLoaded: true, failedBuckets: [], aborted: false };
        },
        refreshActiveProvenanceSection() {
          refreshCalls++;
          provBox.innerHTML = renderProvenanceHtml(state.activeReader.item);
        }
      });

      renderReaderItemContent({ id: 1, title: "دعاء اختباري", arabic_text: "اللهم صل على محمد وآل محمد", citations: [{ source_id: "misbah_al_mutahajjid", page: 5 }] }, null, "1447-09-01");
      sourcesAcc.open = true;
      sourcesAcc.dispatchEvent({ type: "toggle" });
      await new Promise(resolve => setTimeout(resolve, 20));
      assert(ensureCalls === 1 && refreshCalls === 0 && provBox.innerHTML.includes("تعذر تحميل المصادر والتخريج") && provBox.innerHTML.includes('id="readerSourcesRetryBtn"') && retryBtn && typeof retryBtn.onclick === "function", "Expanding #readerSourcesAccordion with failed ensureCitationsLoaded must render error state with #readerSourcesRetryBtn");

      shouldSucceed = true;
      retryBtn.onclick();
      await new Promise(resolve => setTimeout(resolve, 20));
      assert(ensureCalls === 2 && refreshCalls === 1 && provBox.innerHTML.includes("<span>مصباح المتهجد</span>") && provBox.innerHTML.includes("<dd>الشيخ الطوسي</dd>"), "Clicking #readerSourcesRetryBtn after connectivity returns must render full book title and author");
    }
  );

  // =========================================================================
  // 9. Tasbih Preset Catalog, Dedicated Deeds & Runtime CRUD/Stacking/Restore
  // =========================================================================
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
  const dedicatedDeedCount = fullData.filter(item => getDedicatedTasbihPresetId(item) !== null).length;
  assert(dedicatedDeedCount >= expectedDedicated.length, "getDedicatedTasbihPresetId must match all dedicated deeds in fullData");
  for (const nonDedicatedId of [3, 4, 5, 35, 96, 211, 419, 420, 426, 434]) {
    const item = fullById.get(nonDedicatedId);
    assert(Boolean(item) && getDedicatedTasbihPresetId(item) === null, `Non-tasbih deed #${nonDedicatedId} must open aml.html (getDedicatedTasbihPresetId === null)`);
  }
  assert(!Object.hasOwn(DEED_TASBIH_PRESETS, 419) && !Object.hasOwn(DEED_TASBIH_PRESETS, 434) && !Object.hasOwn(TASBIH_PRESETS, "salawat_subh100") && !TASBIH_PRESET_ORDER.includes("salawat_subh100"), "Uncounted deeds #419/#434 and unused salawat_subh100 must remain unlinked/removed");

  const arafahEvePreset = TASBIH_PRESETS.arafah_eve_tasbihat1000;
  const arafahDayPreset = TASBIH_PRESETS.arafah_tasbihat;
  jsonEq(DEED_TASBIH_PRESETS[186], ["arafah_eve_tasbihat1000"], "Deed #186 must map to arafah_eve_tasbihat1000");
  assert(arafahEvePreset?.shortTag === "1000" && arafahEvePreset.stages.length === 1 && arafahEvePreset.stages[0].target === 1000, "Deed #186 must map to 1000-count arafah_eve_tasbihat1000");
  jsonEq(DEED_TASBIH_PRESETS[188], ["arafah_tasbihat"], "Deed #188 must map to arafah_tasbihat");
  assert(arafahDayPreset?.shortTag === "200" && arafahDayPreset.stages.length === 11 && arafahDayPreset.stages[0].target === 100 && arafahDayPreset.stages.slice(1).every(st => st.target === 10), "Deed #188 must map to 11-stage arafah_tasbihat");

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

  const tasbihStorage = createMockStorage();
  const { doc: tasbihDoc, byId: tasbihById } = createTasbihMockDocument({ page: "times", modalHidden: true });
  const toasts = [];
  withMockEnv(
    {
      storage: tasbihStorage,
      dom: { doc: tasbihDoc },
      coreHooks: { toast: (msg, opts) => { toasts.push({ msg: String(msg || ""), opts }); } }
    },
    () => {
      state.tasbih = normalizeTasbihState({});
      assert(state.tasbih.fullAreaTap === false, "fullAreaTap must default to false");
      renderTasbihUI({ forceRebuild: true });
      const resetBtn = tasbihById.get("tasbihResetBtn");
      assert(resetBtn.disabled === true && resetBtn.getAttribute("aria-disabled") === "true" && openTasbihResetConfirm("tasbih", resetBtn) === false, "#tasbihResetBtn must be disabled at count 0");
      tapTasbih(); tapTasbih(); tapTasbih();
      assert(resetBtn.disabled === false && resetBtn.getAttribute("aria-disabled") === "false", "#tasbihResetBtn must enable when count > 0");
      selectTasbihPreset("zahra");
      tapTasbih(); tapTasbih();
      resetTasbih();
      assert(state.tasbih.presetId === "zahra" && state.tasbih.count === 0 && resetBtn.disabled === true, "Resetting zahra must zero zahra and re-disable reset button");
      selectTasbihPreset("custom");
      assert(state.tasbih.count === 3, "Resetting zahra must NOT clear custom preset progress");

      // Regression: resetting Tasbih must subtract exact cleared daily count across free, single-section,
      // multi-section (completed + active stages), completed rounds vs new round, day-rollover, legacy state, and reset-undo toast.
      {
        const readDailyPill = () => tasbihById.get("tasbihDailyTotal").textContent;
        const getTodayKey = () => getTodayWorshipDhikrStats(state.worshipHistory).todayKey;
        state.worshipHistory = {};
        tasbihStorage.removeItem(WORSHIP_HISTORY_KEY);
        state.tasbih = normalizeTasbihState({});
        renderTasbihUI({ forceRebuild: true });

        // 1. Free Dhikr ("custom"): tap 4 -> reset -> daily total returns to 0
        for (let i = 0; i < 4; i++) tapTasbih();
        assert(getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 4 && readDailyPill() === "تسبيح اليوم: 4", "Free dhikr 4 taps must update daily total to 4");
        toasts.length = 0;
        resetTasbih();
        assert(state.tasbih.count === 0 && resetBtn.disabled === true && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 0 && readDailyPill() === "تسبيح اليوم: 0", "Resetting free dhikr must remove exact 4 taps from today's total");
        // Undo toast restores both counter and today's total (one-shot)
        const resetUndoToast = toasts.find(t => t.opts?.actionLabel === "تراجع" && typeof t.opts?.onAction === "function");
        assert(Boolean(resetUndoToast), "Reset must provide undo toast action");
        resetUndoToast?.opts?.onAction?.();
        assert(state.tasbih.count === 4 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 4 && readDailyPill() === "تسبيح اليوم: 4", "Reset undo toast must restore counter and today's total");
        resetUndoToast?.opts?.onAction?.();
        assert(getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 4, "Reset undo toast action must be idempotent/one-shot");

        // 2. Multi-section (Tasbih al-Zahra): tap across stage 0 (34) + 6 in stage 1 = 40 -> reset removes all 40, preserving custom's 4
        selectTasbihPreset("zahra", { forceReset: true });
        for (let i = 0; i < 40; i++) tapTasbih();
        assert(state.tasbih.stage === 1 && state.tasbih.count === 6 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 44, "Zahra 40 taps across stages must accumulate 44 total today");
        resetTasbih();
        assert(state.tasbih.stage === 0 && state.tasbih.count === 0 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 4 && readDailyPill() === "تسبيح اليوم: 4", "Resetting multi-section zahra must remove full 40 taps (not just active stage's 6) while keeping custom's 4");

        // 3. Completed round vs startNewTasbihRound ("جولة جديدة")
        const shortMulti = saveTasbihCustomPreset({ label: "اختبار تصفير", stages: [{ label: "أ", target: 2 }, { label: "ب", target: 2 }] });
        for (let i = 0; i < 4; i++) tapTasbih();
        assert(state.tasbih.completed === true && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 8 && getTodayWorshipDhikrStats(state.worshipHistory).todayTasbihSessions === 1, "Completing 4-tap custom multi-section must reach 8 total and 1 session");
        startNewTasbihRound();
        assert(state.tasbih.count === 0 && state.tasbih.stage === 0 && state.tasbih.completed === false && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 8 && getTodayWorshipDhikrStats(state.worshipHistory).todayTasbihSessions === 1, "startNewTasbihRound must preserve completed round in today's total and sessions");
        tapTasbih(); tapTasbih(); tapTasbih();
        resetTasbih();
        assert(getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 8 && getTodayWorshipDhikrStats(state.worshipHistory).todayTasbihSessions === 1, "Resetting during round 2 must remove only round 2's 3 taps, preserving completed round 1");
        // Completing and then pressing Reset directly removes that round's count and session
        for (let i = 0; i < 4; i++) tapTasbih();
        assert(state.tasbih.completed === true && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 12 && getTodayWorshipDhikrStats(state.worshipHistory).todayTasbihSessions === 2, "Completing round 2 must reach 12 total and 2 sessions");
        resetTasbih();
        assert(getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 8 && getTodayWorshipDhikrStats(state.worshipHistory).todayTasbihSessions === 1, "Resetting a completed round must remove its 4 taps and 1 session");
        deleteTasbihCustomPreset(shortMulti.preset.id);

        // 4. Day-rollover: counter holding prior-day taps must not corrupt today's total
        const priorDayKey = "1440-01-01";
        selectTasbihPreset("istighfar70", { forceReset: true });
        state.tasbih.count = 15;
        state.tasbih.todayDateKey = priorDayKey;
        state.tasbih.todayCount = 15;
        state.tasbih.presetProgress.istighfar70 = { stage: 0, count: 15, completed: false, todayDateKey: priorDayKey, todayCount: 15, todayCompleted: false };
        // Resetting with 0 taps today removes 0 from today's total (keeps 8)
        resetTasbih();
        assert(state.tasbih.count === 0 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 8, "Resetting a prior-day counter with 0 taps today must preserve today's total (8)");
        // Prior-day counter tapped 3 more times today: reset removes only 3
        state.tasbih.count = 15;
        state.tasbih.todayDateKey = priorDayKey;
        state.tasbih.todayCount = 15;
        for (let i = 0; i < 3; i++) tapTasbih();
        assert(state.tasbih.count === 18 && state.tasbih.todayDateKey === getTodayKey() && state.tasbih.todayCount === 3 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 11, "Tapping prior-day counter 3 times today must attribute 3 taps to today");
        resetTasbih();
        assert(state.tasbih.count === 0 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 8, "Resetting prior-day counter after 3 taps today must remove only 3 (back to 8)");

        // 5. Legacy unattributed counter (no todayDateKey): reset removes accumulated count and clamps safely at 0
        selectTasbihPreset("afw300", { forceReset: true });
        state.tasbih.count = 25;
        state.tasbih.todayDateKey = "";
        state.tasbih.todayCount = 0;
        resetTasbih();
        assert(state.tasbih.count === 0 && getTodayWorshipDhikrStats(state.worshipHistory).todayDhikrTotal === 0 && readDailyPill() === "تسبيح اليوم: 0", "Resetting legacy unattributed counter must subtract and clamp safely at 0");

        // Restore baseline state expected by subsequent checks
        state.tasbih = normalizeTasbihState({});
        selectTasbihPreset("custom", { forceReset: true });
        tapTasbih(); tapTasbih(); tapTasbih();
      }

      const multi = saveTasbihCustomPreset({ label: "تسبيح تجريبي", stages: [{ label: "سبحان الله", target: 2 }, { label: "الحمد لله", target: 2 }] });
      assert(multi.ok && multi.preset.stages?.length === 2 && getTasbihStageInfo(state.tasbih).stage.label === "سبحان الله", "saveTasbihCustomPreset must persist multi-section stages");
      tapTasbih();
      assert(tapTasbih().event === "stage" && state.tasbih.stage === 1 && state.tasbih.count === 0, "Multi-section preset must advance to stage 1");
      tapTasbih();
      assert(tapTasbih().event === "complete" && state.tasbih.completed === true, "Multi-section preset must complete after final stage");
      const norm = normalizeTasbihState({ presetId: multi.preset.id, stage: 1, count: 1, customPresets: [{ id: "custom:legacy1", label: "ذكر قديم", target: 33 }, multi.preset] });
      assert(norm.customPresets.length === 2 && norm.customPresets[0].target === 33 && !norm.customPresets[0].stages && norm.customPresets[1].stages?.length === 2, "normalizeTasbihState must preserve both legacy single-section and multi-section custom presets");

      const first = saveTasbihCustomPreset({ label: "سبحان الله وبحمده", target: 33 });
      assert(first.ok && first.preset.id.startsWith("custom:"), "saveTasbihCustomPreset must succeed");
      const updated = updateTasbihCustomPreset(first.preset.id, { label: "أستغفر الله العظيم", target: 70 });
      assert(updated.ok && updated.preset.id === first.preset.id && updated.preset.label === "أستغفر الله العظيم" && updated.preset.target === 70, "updateTasbihCustomPreset must update in place preserving ID");
      assert(!updateTasbihCustomPreset(first.preset.id, { label: "   ", target: 10 }).ok, "updateTasbihCustomPreset must reject blank label");
      const second = saveTasbihCustomPreset({ label: "ذكر ثانٍ أحدث", target: 2 });
      assert(second.ok && state.tasbih.customPresets[0]?.id === second.preset.id && state.tasbih.customPresets[1]?.id === first.preset.id, "Newest custom dhikr must prepend to index 0");

      const presetMenuEl = tasbihById.get("tasbihPresetMenu");
      assert(presetMenuEl.hidden === true && (presetMenuEl.innerHTML || "") === "", "#tasbihPresetMenu must stay empty while hidden until dropdown opens");
      tasbihById.get("tasbihPresetSelect").onclick?.();
      if (presetMenuEl.hidden) {
        presetMenuEl.hidden = false;
        renderTasbihUI({ forceRebuild: true });
      }
      const menuHtml = presetMenuEl.innerHTML || "";
      const freeIdx = menuHtml.indexOf('data-preset-id="custom"');
      const secondIdx = menuHtml.indexOf(`data-preset-id="${second.preset.id}"`);
      const firstIdx = menuHtml.indexOf(`data-preset-id="${first.preset.id}"`);
      const builtInIdx = menuHtml.indexOf('data-preset-id="zahra"');
      assert(freeIdx >= 0 && secondIdx > freeIdx && firstIdx > secondIdx && builtInIdx > firstIdx, "Dropdown order must be: الذكر الحر -> newest custom -> older custom -> built-in");
      assert(menuHtml.includes(`data-tasbih-custom-edit="${second.preset.id}"`) && menuHtml.includes(`data-tasbih-custom-del="${second.preset.id}"`) && !menuHtml.includes("(") && !menuHtml.includes(")"), "Dropdown menu must include inline edit/delete buttons and omit parenthesized counts");
      assert(tasbihById.get("tasbihSavedList").hidden === true && (tasbihById.get("tasbihSavedList").innerHTML || "") === "", "#tasbihSavedList must remain hidden and empty");

      toasts.length = 0;
      selectTasbihPreset("salawat100", { forceReset: true });
      tapTasbih(); tapTasbih();
      assert(!toasts.some(t => t.msg.includes("تقبل الله")), "Switching presets must not emit 'تقبل الله' toast");

      let onCompleteCalled = 0;
      openTasbihModal({ presetId: second.preset.id, autoCloseOnComplete: true, forceReset: true, onComplete: () => { onCompleteCalled++; } });
      assert(tasbihById.get("tasbihModalRoot").hidden === false && state.tasbih.presetId === second.preset.id, "Deed-launched openTasbihModal must open with target preset");
      tapTasbih(); tapTasbih();
      assert(tasbihById.get("tasbihModalRoot").hidden === true && onCompleteCalled === 1 && !toasts.some(t => t.msg.includes("تقبل الله")), "Deed-launched completion must close immediately, fire onComplete once, and suppress toast");
      assert(state.tasbih.presetId === "salawat100" && state.tasbih.count === 2 && readTasbihStateFromStorage()?.presetId === "salawat100", "Deed-launched completion must restore previous active preset and count");

      openTasbihModal({ presetId: "basmala_hawqala7", autoCloseOnComplete: true, forceReset: true });
      tapTasbih();
      closeTasbihModal();
      assert(state.tasbih.presetId === "salawat100" && state.tasbih.count === 2 && readTasbihStateFromStorage()?.presetId === "salawat100", "Closing deed-launched Tasbih early must restore previous active preset");
      openTasbihModal({});
      assert(state.tasbih.presetId === "salawat100", "Re-opening via FAB must show restored previous preset");

      toasts.length = 0;
      openTasbihModal({ presetId: second.preset.id, autoCloseOnComplete: false, forceReset: true });
      tapTasbih(); tapTasbih();
      assert(tasbihById.get("tasbihModalRoot").hidden === false && toasts.some(t => t.msg.includes("تقبل الله")), "Normal Tasbih completion must stay open and show 'تقبل الله' toast");

      openTasbihResetConfirm("tasbih", tasbihById.get("tasbihResetBtn"));
      assert(tasbihById.get("tasbihResetModalRoot").hidden === false && tasbihById.get("tasbihResetModalRoot").open === true && tasbihById.get("tasbihModalRoot").hidden === false && tasbihById.get("tasbihModalRoot").inert === false, "Reset popup must stack above #tasbihModalRoot via native dialog without mutating inert");
      hideTasbihResetConfirm({ restoreFocus: true });
      assert(tasbihById.get("tasbihResetModalRoot").hidden === true && tasbihById.get("tasbihResetModalRoot").open === false && tasbihById.get("tasbihModalRoot").inert === false, "Closing reset popup must close native dialog cleanly");

      openTasbihCustomModal({ editPresetId: first.preset.id, triggerEl: tasbihById.get("tasbihAddCustomBtn") });
      assert(tasbihById.get("tasbihCustomModalRoot").hidden === false && tasbihById.get("tasbihCustomModalRoot").open === true && tasbihById.get("tasbihModalRoot").inert === false && tasbihById.get("tasbihCustomLabelInput").value === "أستغفر الله العظيم" && tasbihById.get("tasbihCustomTargetInput").value === "70", "Edit popup must stack above #tasbihModalRoot via native dialog and pre-fill label/target");
      closeTasbihCustomModal({ restoreFocus: true });
      assert(tasbihById.get("tasbihCustomModalRoot").hidden === true && tasbihById.get("tasbihCustomModalRoot").open === false && tasbihById.get("tasbihModalRoot").inert === false, "Closing custom popup must close native dialog cleanly");

      selectTasbihPreset("istighfar70", { forceReset: true });
      state.tasbih.count = 70; state.tasbih.completed = true;
      startNewTasbihRound();
      assert(state.tasbih.presetId === "istighfar70" && state.tasbih.count === 0 && state.tasbih.stage === 0 && state.tasbih.completed === false, "startNewTasbihRound must reset count/stage/completed while keeping preset");
      setTasbihFullAreaTap(true);
      assert(state.tasbih.fullAreaTap === true && JSON.parse(tasbihStorage.getItem(TASBIH_STATE_KEY) || "{}").fullAreaTap === true, "fullAreaTap must persist");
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

      // Fast-path regression: 25 rapid intra-stage taps must perform zero redundant writes
      // to presetSelect, completeMsg, dhikrLabel, countSub, and free-mode ringFill.
      const [fpPresetSelect, fpCompleteMsg, fpDhikrLabel, fpCountSub, fpRingFill] = ["tasbihPresetSelect", "tasbihCompleteMsg", "tasbihDhikrLabel", "tasbihCountSub", "tasbihRingFill"].map(id => tasbihById.get(id));
      const fpCounts = { presetSelect: 0, completeMsg: 0, dhikrLabel: 0, countSub: 0, ringFill: 0 };
      const origPresetSetAttr = fpPresetSelect.setAttribute.bind(fpPresetSelect);
      const origRingSetAttr = fpRingFill.setAttribute.bind(fpRingFill);
      const spyTextContent = (elObj, key) => {
        const desc = Object.getOwnPropertyDescriptor(elObj, "textContent");
        let val = elObj.textContent;
        Object.defineProperty(elObj, "textContent", {
          configurable: true,
          get() { return desc?.get ? desc.get.call(elObj) : val; },
          set(v) { fpCounts[key] += 1; if (desc?.set) desc.set.call(elObj, v); else val = String(v ?? ""); }
        });
        return () => (desc ? Object.defineProperty(elObj, "textContent", desc) : (delete elObj.textContent, elObj.textContent = val));
      };
      const restores = [[fpCompleteMsg, "completeMsg"], [fpDhikrLabel, "dhikrLabel"], [fpCountSub, "countSub"]].map(([el, k]) => spyTextContent(el, k));
      withMockEnv({ cleanup: () => { for (const restore of restores) restore(); } }, () =>
        withPatched(fpPresetSelect, { setAttribute: (...args) => { fpCounts.presetSelect += 1; return origPresetSetAttr(...args); } }, () =>
          withPatched(fpRingFill, { setAttribute: (name, value) => { if (name === "stroke-dashoffset") fpCounts.ringFill += 1; return origRingSetAttr(name, value); } }, () => {
            selectTasbihPreset("zahra", { forceReset: true });
            fpCounts.presetSelect = fpCounts.completeMsg = fpCounts.dhikrLabel = fpCounts.countSub = fpCounts.ringFill = 0;
            for (let i = 0; i < 25; i++) tapTasbih();
            assert(tasbihById.get("tasbihCountMain").textContent === "25", "Fast-path zahra burst must reach count 25");
            assert(fpCounts.presetSelect === 0 && fpCounts.completeMsg === 0 && fpCounts.dhikrLabel === 0 && fpCounts.countSub === 0, `25 rapid zahra intra-stage taps must not rewrite static surface nodes (got ${JSON.stringify(fpCounts)})`);
            assert(fpCounts.ringFill === 25, `25 targeted zahra taps must update ringFill 25 times, got ${fpCounts.ringFill}`);
            undoTasbih();
            assert(tasbihById.get("tasbihCountMain").textContent === "24" && fpCounts.presetSelect === 0 && fpCounts.completeMsg === 0 && fpCounts.dhikrLabel === 0 && fpCounts.countSub === 0, "Intra-stage undoTasbih must use counter fast path without static node writes");

            selectTasbihPreset("custom", { forceReset: true });
            fpCounts.presetSelect = fpCounts.completeMsg = fpCounts.dhikrLabel = fpCounts.countSub = fpCounts.ringFill = 0;
            for (let i = 0; i < 25; i++) tapTasbih();
            assert(tasbihById.get("tasbihCountMain").textContent === "25", "Fast-path free-mode burst must reach count 25");
            assert(fpCounts.presetSelect === 0 && fpCounts.completeMsg === 0 && fpCounts.dhikrLabel === 0 && fpCounts.countSub === 0 && fpCounts.ringFill === 0, `25 rapid free-mode taps must perform 0 redundant writes including ringFill (got ${JSON.stringify(fpCounts)})`);
          })
        )
      );
      closeTasbihModal();

      const calcNorm = normalizeCalcSettings({ adjustments: { fajr: 95, maghrib: -85, nightPrayer: 25 } });
      assert(calcNorm.adjustments.fajr === 95 && calcNorm.adjustments.maghrib === -85 && calcNorm.adjustments.nightPrayer === 25, "normalizeCalcSettings must allow offsets beyond ±60 and preserve nightPrayer");
      const loc = { lat: 31.9996, lng: 44.3267, tz: "Asia/Baghdad" };
      const baseSched = AstroEngine.computeDaySchedule(loc, new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), normalizeCalcSettings({}), "Asia/Baghdad");
      const shiftedSched = AstroEngine.computeDaySchedule(loc, new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), normalizeCalcSettings({ adjustments: { nightPrayer: 25 } }), "Asia/Baghdad");
      assert(Math.round((shiftedSched.sunnah.nightPrayer.getTime() - baseSched.sunnah.nightPrayer.getTime()) / 60000) === 25, "nightPrayer adjustment must shift Salat al-Layl by +25 min");

      // Reader Arabic punctuation-only chunking regressions
      const shortArabic = "بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَآلِ مُحَمَّدٍ";
      const shortSegs = splitReaderArabicSegments(shortArabic);
      assert(shortSegs.length === 1 && shortSegs[0].cont === false, "Short Arabic text (<= 700 chars) must stay a single non-continuation segment");
      const shortHtml = renderReaderArabicSegmentsHtml(shortArabic);
      assert(!shortHtml.includes("arabic-seg") && shortHtml === shortArabic, "Short single-segment Arabic text must keep raw fast path without <p class=\"arabic-seg\">");

      const strongPunctLine = `${"سُبْحَانَ اللَّهِ ".repeat(34)}﴿١﴾ ${"وَالْحَمْدُ لِلَّهِ ".repeat(35)}`;
      const strongSegs = splitReaderArabicSegments(strongPunctLine);
      assert(strongSegs.length >= 2 && strongSegs[0].text.endsWith("﴿١﴾") && strongSegs[0].cont === false && strongSegs[1].cont === true, "Long Arabic line must prefer end-of-verse/sentence punctuation (﴾) and mark continuations");

      const commaLine = `${"يَا رَبِّ ".repeat(55)}يَا كَرِيمُ، ${"ارْحَمْنِي ".repeat(55)}`;
      const commaSegs = splitReaderArabicSegments(commaLine);
      assert(commaSegs.length >= 2 && commaSegs[0].text.endsWith("،") && commaSegs[0].text.length <= 700, "Long Arabic line without sentence punctuation must fall back to Arabic comma (،)");

      const forwardPunctLine = `${"كَلِمَةٌ ".repeat(92)}مُبَارَكَةٌ. ${"وَالْحَمْدُ لِلَّهِ ".repeat(20)}`.trim();
      const forwardPunctSegs = splitReaderArabicSegments(forwardPunctLine);
      assert(forwardPunctSegs.length === 2 && forwardPunctSegs[0].text.endsWith(".") && forwardPunctSegs[1].cont === true, "Long Arabic line with punctuation after 700 chars must scan forward to that punctuation boundary");

      const diacriticWord = "بِسْمِ\u064E\u0651\u0670اللَّهِ";
      const noPunctLong = `${"كَلِمَةٌ ".repeat(86)}${diacriticWord} ${"مُبَارَكَةٌ ".repeat(40)}`.trim();
      const noPunctSegs = splitReaderArabicSegments(noPunctLong);
      assert(noPunctSegs.length === 1 && noPunctSegs[0].cont === false && noPunctSegs[0].text === noPunctLong, "Long single-line Arabic string without punctuation must stay intact without arbitrary whitespace splits");

      const multiParaText = `${strongPunctLine}\n\nفَقْرَةٌ جَدِيدَةٌ بَعْدَ سَطْرَيْنِ`;
      const multiParaSegs = splitReaderArabicSegments(multiParaText);
      const multiParaHtml = renderReaderArabicSegmentsHtml(multiParaText);
      assert(multiParaSegs[0].cont === false && multiParaSegs[1].cont === true && multiParaSegs[multiParaSegs.length - 1].cont === false, "Natural \\n\\n paragraph breaks must reset cont=false while mid-paragraph chunks keep cont=true");
      assert(multiParaHtml.includes('class="arabic-seg"') && multiParaHtml.includes('class="arabic-seg arabic-seg--cont"'), "renderReaderArabicSegmentsHtml must apply .arabic-seg--cont to continuation chunks");

      const safePunctEndRe = /[﴾.؟!؛:،]$/;
      const unpunctuatedCheckIds = new Set([6, 7, 8, 54]);
      const flagshipPunctuatedIds = new Set([58, 190, 51, 304, 387]);
      let unpunctuatedChecked = 0;
      let flagshipChecked = 0;
      for (const rec of fullData) {
        const rawText = typeof rec?.arabic_text === "string" ? rec.arabic_text.trim() : "";
        if (!rawText) continue;
        for (const variant of [rawText, stripArabicTashkeel(rawText)]) {
          const segs = splitReaderArabicSegments(variant);
          for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            assert(seg.text.length > 0, `Deed #${rec.id} produced empty segment`);
            assert(!/^[\u064B-\u065F\u0670]/.test(seg.text), `Deed #${rec.id} split a combining diacritic from its base letter`);
          }
          // Verify no single long line ever splits at arbitrary whitespace
          for (const para of variant.split(/\n{2,}/)) {
            if (!para) continue;
            for (const line of para.split("\n")) {
              if (line.length <= 700) continue;
              const lineSegs = splitReaderArabicSegments(line);
              for (let i = 0; i < lineSegs.length - 1; i++) {
                assert(safePunctEndRe.test(lineSegs[i].text), `Deed #${rec.id} split long line at non-punctuation boundary: "...${lineSegs[i].text.slice(-24)}"`);
              }
            }
          }
        }
        if (unpunctuatedCheckIds.has(rec.id)) {
          unpunctuatedChecked++;
          const segs = splitReaderArabicSegments(rawText);
          for (let i = 0; i < segs.length - 1; i++) {
            assert(safePunctEndRe.test(segs[i].text), `Unpunctuated/taqibat deed #${rec.id} must never split at arbitrary whitespace`);
          }
          if (rec.id === 7 || rec.id === 8 || rec.id === 54) {
            assert(segs.length === 1, `Deed #${rec.id} without punctuation in split window must stay a single segment (got ${segs.length})`);
          }
        }
        if (flagshipPunctuatedIds.has(rec.id)) {
          flagshipChecked++;
          const html = renderReaderArabicSegmentsHtml(rawText);
          assert((html.match(/<p class="arabic-seg/g) || []).length >= 2, `Flagship punctuated deed #${rec.id} must render multiple <p class="arabic-seg"> elements`);
        }
      }
      assert(unpunctuatedChecked === unpunctuatedCheckIds.size, `Expected all ${unpunctuatedCheckIds.size} unpunctuated/taqibat deeds in catalog sweep, checked ${unpunctuatedChecked}`);
      assert(flagshipChecked === flagshipPunctuatedIds.size, `Expected all ${flagshipPunctuatedIds.size} flagship punctuated deeds in catalog sweep, checked ${flagshipChecked}`);

      // Exact parity between TASBIH_ELIGIBLE_DEED_IDS in aml.js and Object.keys(DEED_TASBIH_PRESETS) in tasbih-state.js
      const presetDeedIdSet = new Set(Object.keys(DEED_TASBIH_PRESETS).map(Number));
      assert(TASBIH_ELIGIBLE_DEED_IDS instanceof Set && TASBIH_ELIGIBLE_DEED_IDS.size === presetDeedIdSet.size && Array.from(presetDeedIdSet).every(id => TASBIH_ELIGIBLE_DEED_IDS.has(id)), `aml.js TASBIH_ELIGIBLE_DEED_IDS (${TASBIH_ELIGIBLE_DEED_IDS?.size}) must match Object.keys(DEED_TASBIH_PRESETS) (${presetDeedIdSet.size}) exactly`);
      assert(typeof flushPendingReaderArabicChunks === "function", "aml.js must export flushPendingReaderArabicChunks");
      runSourceChecks(assert, [{
        file: "assets/js/pages/aml.js",
        mustInclude: [
          "const READER_ARABIC_CHUNK_SIZE = 4;",
          'id="readerTasbihLaunchSlot"',
          'import("../tasbih-state.js")',
          "function scheduleReaderArabicChunks(",
          "function cancelPendingReaderArabicChunks(",
          'window.addEventListener("beforeprint", flushPendingReaderArabicChunks)',
          ["function bindReaderSourcesAccordion(", "aml.js must extract #readerSourcesAccordion setup into bindReaderSourcesAccordion"]
        ],
        mustMatch: [
          [/function refreshReaderTextDisplay\(\)[\s\S]*?readerRenderToken \+= 1;\s*cancelPendingReaderArabicChunks\(\);/, "aml.js must cancel stale chunks in refreshReaderTextDisplay"],
          [/function closeReader\(\)[\s\S]*?readerRenderToken \+= 1;\s*cancelPendingReaderArabicChunks\(\);/, "aml.js must cancel stale chunks in closeReader"],
          [/function startReaderAutoScroll\(\)[\s\S]*?flushPendingReaderArabicChunks\(\);/, "aml.js must flush pending chunks before auto-scroll"],
          [/if \(preservePosition\)\s*\{\s*flushPendingReaderArabicChunks\(\);/, "aml.js must flush pending chunks on preservePosition"],
          [/btn\.onclick\s*=\s*\(\)\s*=>\s*\{\s*flushPendingReaderArabicChunks\(\);/, "aml.js must flush pending chunks on resume click"]
        ],
        mustNotMatch: [
          [/^\s*import\s+[^\n]*tasbih-state\.js/m, "aml.js must not statically import tasbih-state.js"]
        ]
      }]);

      // Runtime Test: Deferred post-text blocks for chunked deeds (> 4 Arabic segments)
      {
        const chunkedText = Array.from({ length: 7 }, (_, i) => `فَقْرَةُ الدُّعَاءِ رَقَم ${i + 1}.`).join("\n\n");
        const chunkedDeed = {
          id: 435,
          title: "زيارة مجزأة للاختبار",
          arabic_text: chunkedText,
          after_ziyarah: "دُعَاءُ الوَدَاعِ بَعْدَ الزِّيَارَةِ",
          citations: [{ primary_book: "مفاتيح الجنان", page: "12" }]
        };
        const secondDeed = {
          id: 58,
          title: "دعاء ثانٍ للاختبار",
          arabic_text: chunkedText,
          after_ziyarah: "وداع ثانٍ",
          citations: [{ primary_book: "مفاتيح الجنان", page: "20" }]
        };

        withMockEnv(
          {
            frames: true,
            timers: true,
            globalKeys: ["document", "window"],
            state: ["activeReader", "progress", "readerShowTashkeel"]
          },
          ({ setGlobal, frames, timers }) => {
            const drainChunkWork = () => {
              let guard = 0;
              while ((frames.getPendingCount() > 0 || timers.timers.size > 0) && guard++ < 40) {
                frames.flush();
                timers.flushAll();
              }
            };
            const { doc, byId } = createMockDocument({
              page: "aml",
              elements: [["readerView", "main", { hidden: false }], ["readerBody", "div"], ["a11yStatus", "div"]]
            });
            const readerBody = byId.get("readerBody");
            readerBody.parentNode = doc.body;
            const arabicBox = createMockElement("div", "readerArabicBox");
            const afterTextEl = createMockElement("div", "");
            let sourcesAcc = createMockElement("details", "readerSourcesAccordion");
            let toggleCount = 0;
            const origAddListener = sourcesAcc.addEventListener.bind(sourcesAcc);
            sourcesAcc.addEventListener = (type, fn, opts) => {
              if (type === "toggle") toggleCount++;
              return origAddListener(type, fn, opts);
            };
            const resetDomHooks = () => {
              readerBody.innerHTML = "";
              arabicBox.innerHTML = "";
              afterTextEl.textContent = "";
              toggleCount = 0;
              sourcesAcc = createMockElement("details", "readerSourcesAccordion");
              const addL = sourcesAcc.addEventListener.bind(sourcesAcc);
              sourcesAcc.addEventListener = (type, fn, opts) => {
                if (type === "toggle") toggleCount++;
                return addL(type, fn, opts);
              };
              sourcesAcc.parentNode = readerBody;
              arabicBox.parentNode = readerBody;
              afterTextEl.parentNode = readerBody;
            };
            readerBody.insertAdjacentHTML = (_pos, html) => { readerBody.innerHTML += html; };
            arabicBox.insertAdjacentHTML = (_pos, html) => { arabicBox.innerHTML += html; };
            readerBody.querySelector = sel => {
              if (sel === "#readerArabicBox") return readerBody.innerHTML.includes('id="readerArabicBox"') ? arabicBox : null;
              if (sel === "#readerSourcesAccordion") return readerBody.innerHTML.includes('id="readerSourcesAccordion"') ? sourcesAcc : null;
              if (sel === ".after-ziyarah-text") return readerBody.innerHTML.includes('class="after-ziyarah-text"') ? afterTextEl : null;
              return null;
            };
            doc.querySelector = sel => {
              if (sel === "#readerBody") return readerBody;
              if (sel === "#readerView") return byId.get("readerView");
              if (sel === "#a11yStatus") return byId.get("a11yStatus");
              return readerBody.querySelector(sel);
            };
            setGlobal("document", doc);
            setGlobal("window", { location: { search: "", href: "https://amli.example/aml?id=435" }, history: { length: 1 } });
            state.progress = {};
            state.readerShowTashkeel = true;

            // 1) Initial chunked render omits trailing blocks until flushPendingReaderArabicChunks() runs
            resetDomHooks();
            renderReaderItemContent(chunkedDeed, null, "1447-09-01");
            assert(!readerBody.innerHTML.includes('class="after-ziyarah-box"') && !readerBody.innerHTML.includes('id="readerSajdaDuasBtn"') && !readerBody.innerHTML.includes('id="readerSourcesAccordion"') && toggleCount === 0, "Chunked deed (>4 segments) must omit after-ziyarah, sajda link, and #readerSourcesAccordion from initial bodyEl.innerHTML");
            assert(flushPendingReaderArabicChunks() === true, "flushPendingReaderArabicChunks() must return true while chunk streaming is pending");
            assert(readerBody.innerHTML.includes('class="after-ziyarah-box"') && readerBody.innerHTML.includes('id="readerSajdaDuasBtn"') && readerBody.innerHTML.includes('id="readerSourcesAccordion"') && toggleCount === 1, "flushPendingReaderArabicChunks() must mount deferred post-text blocks and bind #readerSourcesAccordion once");
            assert(flushPendingReaderArabicChunks() === false && (readerBody.innerHTML.match(/id="readerSourcesAccordion"/g) || []).length === 1, "Subsequent flushPendingReaderArabicChunks() must be a no-op without duplicating #readerSourcesAccordion");

            // 2) Async chunk completion mounts deferred tail once
            resetDomHooks();
            renderReaderItemContent(chunkedDeed, null, "1447-09-01");
            assert(!readerBody.innerHTML.includes('id="readerSourcesAccordion"'), "Async chunked deed must defer #readerSourcesAccordion until final batch");
            drainChunkWork();
            assert(readerBody.innerHTML.includes('id="readerSourcesAccordion"') && (readerBody.innerHTML.match(/id="readerSourcesAccordion"/g) || []).length === 1 && toggleCount === 1, "Completing async Arabic chunks must mount deferred post-text blocks and bind #readerSourcesAccordion once");

            // 3) refreshReaderTextDisplay() mid-stream mounts deferred tail and updates .after-ziyarah-text
            resetDomHooks();
            state.readerShowTashkeel = false;
            renderReaderItemContent(chunkedDeed, null, "1447-09-01");
            assert(!readerBody.innerHTML.includes('class="after-ziyarah-box"'), "Before mid-stream tashkeel refresh, deferred tail must still be unmounted");
            refreshReaderTextDisplay();
            assert(readerBody.innerHTML.includes('class="after-ziyarah-box"') && readerBody.innerHTML.includes('id="readerSourcesAccordion"') && toggleCount === 1 && afterTextEl.textContent.length > 0 && !/[\u064B-\u065F]/.test(afterTextEl.textContent), "refreshReaderTextDisplay() mid-stream must mount deferred tail, bind #readerSourcesAccordion, and update .after-ziyarah-text");
            drainChunkWork();
            assert((readerBody.innerHTML.match(/id="readerSourcesAccordion"/g) || []).length === 1, "Draining cancelled chunk timers after refreshReaderTextDisplay() must not duplicate #readerSourcesAccordion");

            // 4) Fast deed switch (stale render token) prevents old job from mounting duplicate tails
            resetDomHooks();
            state.readerShowTashkeel = true;
            renderReaderItemContent(chunkedDeed, null, "1447-09-01");
            renderReaderItemContent(secondDeed, null, "1447-09-01");
            drainChunkWork();
            assert(readerBody.innerHTML.includes("وداع ثانٍ") && !readerBody.innerHTML.includes("دُعَاءُ الوَدَاعِ بَعْدَ الزِّيَارَةِ") && (readerBody.innerHTML.match(/id="readerSourcesAccordion"/g) || []).length === 1 && toggleCount === 1, "Stale render token from fast deed switch must cancel old deferred tail and mount only the active deed tail once");

            // 5) closeReader() mid-stream cancels without mounting deferred tail
            resetDomHooks();
            renderReaderItemContent(chunkedDeed, null, "1447-09-01");
            closeReader();
            drainChunkWork();
            assert(!readerBody.innerHTML.includes('class="after-ziyarah-box"') && !readerBody.innerHTML.includes('id="readerSourcesAccordion"') && toggleCount === 0, "closeReader() mid-stream must cancel pending chunks without mounting deferred post-text blocks");
          }
        );
      }
    }
  );

  return validatorResult(
    "ux-core",
    errors,
    `Core UX, Reader/Sepia/Print, Tasbih (${TASBIH_PRESET_ORDER.length} presets, ${Object.keys(DEED_TASBIH_PRESETS).length} deeds), Arabic formatting, Imsakiyah, notifications, Qibla/GPS, Hijri modal, and tier-aware provenance (${mafatihOnlyCount} mafatih_only, ${structuralNoteCount} structural_note, ${sourceLinkedPendingCount} pending source_linked) verified`
  );
}


// === WCAG 2.2 Accessibility Validator (merged from check-a11y.mjs) ===

const HC_SCANNED_CSS_FILES = [
  "assets/css/base.css", "assets/css/overlays.css", "assets/css/times.css", "assets/css/tracker.css",
  "assets/css/aml.css", "assets/css/settings.css", "assets/css/library.css", "assets/css/calendar.css", "assets/css/deed-shared.css"
];

const SKIP_NON_SCREEN_MEDIA = sel => /\bprint\b/i.test(sel) || /forced-colors\s*:\s*active/i.test(sel);
const BORDER_PROPS = new Set([
  "border", "border-top", "border-bottom", "border-left", "border-right",
  "border-inline", "border-inline-start", "border-inline-end", "border-block", "border-block-start", "border-block-end"
]);
const ALLOWED_STRUCTURAL_SELECTORS = new Set([".bottom-nav"]);

function contrastRatio(hexA, hexB) {
  const parse = hex => {
    const c = hex.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(c)) {
      return [parseInt(c[0] + c[0], 16), parseInt(c[1] + c[1], 16), parseInt(c[2] + c[2], 16)];
    }
    return /^[0-9a-fA-F]{6}$/.test(c) ? [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)] : null;
  };
  const lum = ([r, g, b]) => {
    const lin = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const a = parse(hexA), b = parse(hexB);
  if (!a || !b) return 0;
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function isFormControlSelector(selector) {
  return selector.split(",").some(raw => {
    const s = raw.trim();
    if (!s || /:has\(/i.test(s)) return false;
    return /(?:^|[\s>+~])(?:input|select|textarea)(?:$|[\s.:#\[>+~])/i.test(s) ||
      /\.(?:[a-z0-9-]+-)?(?:input|select|textarea)(?:$|[\s.:#\[>+~])/i.test(s);
  });
}

function findGenericDivAriaLabels(src, label) {
  const violations = [];
  const re = /<(div|span)\b([^>]*?)>/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (!/\baria-label\s*=/i.test(m[2]) || /\brole\s*=/i.test(m[2])) continue;
    violations.push(`${label}: generic <${m[1].toLowerCase()}> has aria-label without explicit role: ${m[0].replace(/\s+/g, " ").slice(0, 120)}`);
  }
  return violations;
}

function findDanglingStaticAriaControls(html, file) {
  const violations = [];
  const declaredIds = new Set();
  for (const m of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) declaredIds.add(m[1]);
  for (const m of html.matchAll(/\baria-controls\s*=\s*["']([^"']+)["']/gi)) {
    for (const targetId of m[1].trim().split(/\s+/).filter(Boolean)) {
      if (!declaredIds.has(targetId)) {
        violations.push(`${file}: static aria-controls="${targetId}" references missing ID (not declared in page HTML)`);
      }
    }
  }
  return violations;
}

function findStaticLabelInNameViolations(html, file) {
  const violations = [];
  const norm = t => String(t || "").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
  for (const m of html.matchAll(/<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const ariaMatch = m[2].match(/\baria-label\s*=\s*["']([^"']+)["']/i);
    if (!ariaMatch) continue;
    const ariaLabel = norm(ariaMatch[1]);
    const visibleText = norm(m[3].replace(/<svg\b[\s\S]*?<\/svg>/gi, " ").replace(/<[^>]+>/g, " "));
    if (!visibleText || !/[\p{L}\p{N}]/u.test(visibleText)) continue;
    if (!ariaLabel.includes(visibleText)) {
      const idMatch = m[2].match(/\bid\s*=\s*["']([^"']+)["']/i);
      violations.push(`${file}: ${idMatch ? `#${idMatch[1]}` : `<${m[1].toLowerCase()}>`} aria-label ("${ariaLabel}") omits visible label ("${visibleText}") [WCAG 2.2 SC 2.5.3]`);
    }
  }
  return violations;
}

export function validateA11y() {
  const { errors, assert } = createAssert();
  const baseCss = readText("assets/css/base.css");
  const timesCss = readText("assets/css/times.css");
  const calendarCss = readText("assets/css/calendar.css");
  const trackerCss = readText("assets/css/tracker.css");
  const overlaysCss = readText("assets/css/overlays.css");

  // === PART 1: Form Control Contrast (WCAG 1.4.11) ===
  const extractVar = (block, name) => block.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\b`))?.[1] || null;
  const themes = [
    { name: "Light", block: baseCss.match(/:root\s*\{([^}]*color-scheme\s*:\s*light[^}]*)\}/)?.[1] || "" },
    { name: "Dark", block: baseCss.match(/html\[data-theme="dark"\]\s*\{([^}]*)\}/)?.[1] || "" }
  ];
  const checkedRatios = [];
  for (const theme of themes) {
    const outline = extractVar(theme.block, "--c-outline");
    const scLowest = extractVar(theme.block, "--c-sc-lowest");
    const scLow = extractVar(theme.block, "--c-sc-low");
    assert(Boolean(outline && scLowest && scLow), `base.css ${theme.name} theme must define --c-outline, --c-sc-lowest, and --c-sc-low`);
    if (outline && scLowest && scLow) {
      const rLowest = contrastRatio(outline, scLowest);
      const rLow = contrastRatio(outline, scLow);
      checkedRatios.push(`${theme.name}:${rLowest.toFixed(2)}/${rLow.toFixed(2)}`);
      assert(rLowest >= 3.0, `base.css ${theme.name} --c-outline (${outline}) vs --c-sc-lowest (${scLowest}) contrast ${rLowest.toFixed(2)}:1 < 3.0:1`);
      assert(rLow >= 3.0, `base.css ${theme.name} --c-outline (${outline}) vs --c-sc-low (${scLow}) contrast ${rLow.toFixed(2)}:1 < 3.0:1`);
    }
  }
  // Declarative static WCAG 2.2 CSS, JS, and HTML source contracts
  runSourceChecks(assert, [
    { file: "assets/css/base.css", mustInclude: ["--c-control-border:var(--c-outline)", "--adhan-banner-clearance:0px", 'html[data-adhan-banner="open"]{--adhan-banner-clearance:var(--adhan-banner-h,76px)}'], mustMatch: [/html\[data-contrast="high"\][^}]*--c-control-border:var\(--c-on-surface-variant\)/, /@media\s*\(forced-colors:active\)[\s\S]*--c-control-border:ButtonBorder/, /html\[data-contrast="high"\]\{[^}]*--hc-border-w:1px/, /html\[data-contrast="high"\]\s*:where\([^)]*\.typo-step-btn[^)]*\.btn\.outlined[^)]*\.btn\.btn-danger[^)]*\):not\(:focus-visible\):not\(:disabled\):not\(\[aria-disabled="true"\]\)\{box-shadow:inset 0 0 0 1px var\(--hc-border-c\)\}/, /html\[data-contrast="high"\]\s+:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\)\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/, /html\[data-contrast="high"\]\s+:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/, /html\{[^}]*scroll-padding-bottom:calc\([^}]*var\(--adhan-banner-clearance\)/, /\.wrap\{[^}]*padding:16px 14px calc\([^}]*var\(--adhan-banner-clearance\)/, /@media \(min-width:840px\)\{[\s\S]*?\.wrap\{padding-bottom:calc\(max\(36px,[^}]*var\(--adhan-banner-clearance\)/] },
    { file: "assets/css/tracker.css", mustInclude: ['.tracker-date-step-btn:not(:disabled):not([aria-disabled="true"])', '.qada-step-btn:not(:disabled):not([aria-disabled="true"])'], mustMatch: [/\.qada-est-field input\{[^}]*--c-control-border/, /\.qada-count-input\{[^}]*--c-control-border/, /\.tracker-summary-grid\s+\.tracker-fasting-box:not\(\[aria-disabled="true"\]\)\{[^}]*cursor\s*:\s*pointer/], mustNotMatch: [/html\[data-contrast="high"\][^{]*\.(?:tracker-date-step-btn|qada-step-btn|tracker-fasting-box)(?::disabled|\[aria-disabled="true"\])/, /\.tracker-summary-grid\s+\.tracker-fasting-box\{[^}]*cursor\s*:\s*pointer/] },
    { file: "assets/css/settings.css", mustMatch: [/\.notif-sound-select\{[^}]*--c-control-border/] },
    { file: "assets/css/times.css", mustInclude: [".state-pill--active{background:var(--c-primary);color:var(--c-on-primary)}", ".state-pill--upcoming{background:var(--c-secondary-container);color:var(--c-on-secondary-container)}", "#worshipSections .two-col-grid[data-section-mode]{grid-template-columns:minmax(0,1fr)}", "#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top{flex-wrap:nowrap}", "#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top > :first-child{flex:1 1 auto;min-width:0}"], mustMatch: [/html\[data-contrast="high"\]\s*:where\([^)]*\.state-pill[^)]*\)/] },
    { file: "assets/css/calendar.css", mustInclude: [".cat-item:not(.is-zero):not(:disabled)"], mustMatch: [/html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/, /html\[data-contrast="high"\]\s+:where\(\.cat-item\.is-zero\s*,\s*\.cat-item:disabled\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/, /html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s+\.cat-count\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\s+\.cat-count\{[^}]*background:\s*var\(--c-sc-lowest\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--hc-border-c\)/] },
    { file: "assets/css/overlays.css", mustInclude: [".status-popover{inset-inline-end:0;inset-inline-start:auto;transform-origin:top left;width:min(268px,calc(100vw - 24px))", ".notif-popover{width:min(312px,calc(100vw - 24px))", ".notif-popover-body{", ".dlg-foot{", '.tasbih-dropdown-item[aria-current="true"]', ".imsakiyah-table tbody tr.is-today{background:var(--c-primary-container);", ".imsakiyah-table tbody tr.is-today .imsakiyah-date-cell{background:var(--c-primary-container);", ".imsakiyah-table thead th.imsakiyah-col-midnight{", ".imsakiyah-table col{width:auto!important}"], mustMatch: [/\.notif-popover\{[^}]*overflow:hidden/, /\.notif-popover\s+\.pop-head\{[^}]*flex:none/, /\.notif-popover-body\{[^}]*flex:1 1 auto;min-height:0;overflow-y:auto/, /\.dlg-foot\{[^}]*flex:none/, /\.imsakiyah-table\{[^}]*display:table;width:100%;table-layout:auto;border-collapse:separate;border-spacing:0/, /\.imsakiyah-table thead th\{position:sticky;top:0;z-index:3;/, /\.imsakiyah-table thead th:first-child\{position:sticky;top:0;inset-inline-start:0;z-index:4;/, /\.imsakiyah-date-cell\{position:sticky;inset-inline-start:0;z-index:2;/, [/\.qibla-ring-outer\{[^}]*stroke:var\(--c-outline\)/, "assets/css/overlays.css .qibla-ring-outer, .qibla-tick-med, and .qibla-heading-tail must use stroke:var(--c-outline) [WCAG 2.2 SC 1.4.11]"], [/\.qibla-tick-med\{[^}]*stroke:var\(--c-outline\)/, "assets/css/overlays.css .qibla-ring-outer, .qibla-tick-med, and .qibla-heading-tail must use stroke:var(--c-outline) [WCAG 2.2 SC 1.4.11]"], [/\.qibla-heading-tail\{[^}]*stroke:var\(--c-outline\)/, "assets/css/overlays.css .qibla-ring-outer, .qibla-tick-med, and .qibla-heading-tail must use stroke:var(--c-outline) [WCAG 2.2 SC 1.4.11]"]], mustExclude: [".tasbih-dropdown-item[aria-selected", '.imsakiyah-table[data-cols-locked="true"]{table-layout:fixed}', ".imsakiyah-table tbody tr{content-visibility:auto;contain-intrinsic-size:auto 38px}", ".imsakiyah-day-cell", ".imsakiyah-col-day", ".imsakiyah-table thead,.imsakiyah-table tbody{display:block}", ".imsakiyah-table thead tr,.imsakiyah-table tbody tr{display:grid;", [".adhan-banner-stop", "assets/css/overlays.css must not keep unused .adhan-banner-stop rule"]], mustNotMatch: [/td\.imsakiyah-date-cell/, [/\.notif-popover\s+\.pop-head\{[^}]*position\s*:\s*sticky/i, "assets/css/overlays.css must not use position:sticky on .notif-popover .pop-head [WCAG 2.2 SC 2.4.11]"], [/\.qibla-cta-bar\{[^}]*position\s*:\s*sticky/i, "assets/css/overlays.css must not use position:sticky on .qibla-cta-bar [WCAG 2.2 SC 2.4.11]"]] },
    { file: "assets/css/aml.css", mustInclude: [".reader-sources-body .prov-box .dlg-state"] },
    { file: "assets/js/theme-boot.js", mustMatch: [/matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/, /setAttribute\(\s*["']data-contrast["']\s*,\s*["']high["']\s*\)/] },
    { file: "assets/js/core-app.js", mustInclude: ["syncDisclosureTrigger", "function syncNotifBtnVisibility(btn, isHidden)", "btn.hidden = isHidden;", "if (wrap) wrap.hidden = isHidden;", "focusElementSafely", 'isElVisible("#adhanBanner")', "lazyHooks.stopAdhanPlayback?.()", '$("#dlgFoot")', 'foot.innerHTML = ""; foot.hidden = true;'], mustMatch: [/matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/, /contrastMQ\?\.matches\s*\?\s*["']high["']/, /contrastMQ\?\.addEventListener\)\s*contrastMQ\.addEventListener\(\s*["']change["'][\s\S]*?applyContrast\(null,\s*false\)/] },
    { file: "assets/js/state.js", mustInclude: ['$("#a11yAlert") || $("#a11yStatus")'] },
    { file: "assets/js/shell-dom.js", mustInclude: ["export function syncDisclosureTrigger(", "export function transitionContainerSafely(", "export function syncDeedCompletionStatus(", 'btn.removeAttribute("aria-label")', "sr-only deed-done-sr", '" — مكتمل"', "popoverRestoreFocusMap", "function getModalFallbackFocusTarget(", "export function hideTopLayerPopover(el, { fallbackTarget = null } = {})", "opts.announce !== false", "announceStatus(announceMsg,", '<div class="dlg-foot" id="dlgFoot" hidden></div>', '<div class="notif-popover-body">'] },
    { file: "assets/js/ui-helpers.js", mustInclude: ["export function syncBoundStepperFocus(", "export function buildEmptyStateNode(", "relocateFocusBeforeStateChange,", "export function createDismissibleDropdown(", 'document.addEventListener("focusin",'] },
    { file: "assets/js/adhan-audio.js", mustInclude: ['role: "region"', '"aria-label": "شريط الأذان"', "announceStatus(msg);", 'announceStatus("تم إيقاف الأذان");', "stopAdhanPlayback({ silent: true, keepBanner, broadcast: shouldBroadcastStop });", 'if (e?.key !== "Escape" || banner.hidden) return;'], mustExclude: ['role: "status"', '"aria-live": "polite"'] },
    { file: "assets/js/collections-prefs.js", mustInclude: ["syncBoundStepperFocus(", "fallbackEl: range"] },
    { file: "assets/js/notif-ui.js", mustInclude: ["syncNotifBtnVisibility(btn, isEnabledActive)", "const canExpand = isPermissionDenied;", 'notifPerm === "granted"', 'announceStatus("تم تشغيل معاينة صوت التنبيه");', 'announceStatus(`تم تشغيل معاينة ${label}`);', "stopAdhanPlayback({ silent: true });"], mustExclude: ['if (hasNotificationApi && Notification.permission === "default") return false;\n  return true;'] },
    { file: "assets/js/tasbih-modal.js", mustInclude: ["syncDisclosureTrigger", '"#tasbihFab", "#readerTasbihFab"', "function syncTasbihSubModalTrigger(", 'id="tasbihPresetMenu" role="region" aria-label="صيغ التسبيح"', 'aria-current="true"', 'e.key === "ArrowLeft" || e.key === "ArrowRight"', "createDismissibleDropdown(", "tasbihDropdown.bindGlobalDismiss()", '"aria-current": isActive ? "step" : null', 'pill.setAttribute("aria-current", "step")', 'pill.removeAttribute("aria-current")'], mustExclude: ['id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-controls="tasbihCustomModalRoot"', 'id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-controls="tasbihResetModalRoot"', 'role="listbox"', 'aria-haspopup="listbox"', 'role="option"'], mustNotMatch: [/else if\s*\(e\.key\s*===\s*["']Tab["']\)/] },
    { file: "assets/js/pages/library.js", mustInclude: ["function restoreLibraryFocusAfterRemoval(", 'firstNewCard.querySelector("button.lib-card")', 'fallbackFocusTarget: () => $("#libraryQuickAddBtn") || $("#librarySearchInput")', 'fallbackFocusTarget: () => $("#libraryRenameColBtn") || $("#libraryQuickAddBtn")', 'fallbackFocusTarget: () => $("#libraryCollectionBar")?.querySelector?.(\'.chip[data-col-id="all"]\') || null'] },
    { file: "assets/js/pages/calendar.js", mustMatch: [/createDismissibleDropdown\(\{[\s\S]*?getSearchAccordionElements\("cats"\)[\s\S]*?searchCatsDropdown\.bindGlobalDismiss\(\)/] },
    { file: "assets/js/pages/tracker.js", mustInclude: ["syncBoundStepperFocus(", 'aria-valuetext="${prog.percent}%"', 'track.setAttribute("aria-valuetext", `${prog.percent}%`)', "`${fastedCount} صيام، يوم عذر شرعي`", "`${fastedCount} صيام، تم تسجيل صيام هذا اليوم، اضغط للإلغاء`", "`${fastedCount} صيام، اضغط لتسجيل صيام هذا اليوم`", '<span class="tracker-prayer-name">${shortLabel}</span>${timeStr ? ` <span class="tracker-prayer-time">${timeStr}</span>` : ""}', 'fallbackFocusTarget: () => $("#qadaImportBtn")', 'return (undoBtn && !undoBtn.disabled ? undoBtn : null) || $("#qadaTabManual") || $("#trackerQadaResetAskBtn");'], mustMatch: [/btn\.lastChild[\s\S]{0,400}document\.createTextNode\(\s*["'] ["']\s*\)[\s\S]{0,400}span\.className\s*=\s*["']tracker-prayer-time["']/, /timeEl\.previousSibling[\s\S]{0,400}timeEl\.remove\(\)/] },
    { file: "assets/js/pages/aml.js", mustInclude: ["function refreshActiveReaderOnVisible(", "refreshActiveReaderOnVisible(", "syncDisclosureTrigger", 'provBox.setAttribute("aria-busy", "true")', 'role="status" aria-live="polite"', "جارٍ تحميل المصادر والتخريج...", 'announceStatus("تم تحميل المصادر والتخريج")', 'role="alert"', 'id="readerSourcesRetryBtn"', "إعادة المحاولة", 'const guideBtnAriaLabel = "الإرشادات، التحضير والأداء";', 'guideBtn.setAttribute("aria-label", guideBtnAriaLabel);'], mustExclude: ["loadProvenancePopoverModule()\n            .then("], mustNotMatch: [/loadProvenancePopoverModule\(\)[\s\S]{0,400}\.catch\(\(\)\s*=>\s*\{\}\)/] },
    { file: "assets/js/pages/settings.js", mustInclude: ["const settingsBtnAriaLabel = `الإعدادات، ${returnLabel}`;", 'applyLink($("#settingsBtn"), false, settingsBtnAriaLabel);', 'applyLink($("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]"), true, returnLabel);', 'fallbackFocusTarget: () => $("#offlinePackDownloadBtn") || $("#offlineLibraryCard")', "relocateFocusBeforeStateChange", "relocateFocusBeforeStateChange(btn, fallbackTargets)", "relocateFocusBeforeStateChange(cancelBtn, fallbackTargets)"] },
    { file: "assets/js/pages/times.js", mustInclude: ['refs.bigCard.setAttribute("aria-label",', 'refs.bigCard.setAttribute("data-sk-label", "1")', 'refs.bigCard.removeAttribute("aria-label")', 'refs.bigCard.removeAttribute("data-sk-label")', 'refs.miniBtn.setAttribute("aria-label",', 'refs.miniBtn.setAttribute("data-sk-label", "1")', 'refs.miniBtn.removeAttribute("aria-label")', 'refs.miniBtn.removeAttribute("data-sk-label")', "transitionContainerSafely("], mustExclude: ['emptyLi.setAttribute("role", "status")', 'emptyEl.setAttribute("role", "status")', '<div class="anytime-shelf-title">', '<div class="anytime-shelf-sub">', "bar.innerHTML ="], mustNotMatch: [/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/, /"aria-label"\s*:\s*dDone\s*\?/] },
    { file: "assets/js/pages/times-sections.js", mustInclude: ['heading.className = "anytime-shelf-heading"', 'refs.card.setAttribute("aria-current", "time")', 'refs.card.removeAttribute("aria-current")', "wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode }", "ShellDomMod.syncDeedCompletionStatus(", '<span class="sr-only w-drawer-toggle-sr"></span>', 'drawerSrEl: $(".w-drawer-toggle-sr", toggleBtn)', "if (bar._lastSummaryKey === summaryKey) return;", "announceStatus(statusMsg);"], mustExclude: ['emptyLi.setAttribute("role", "status")', 'emptyEl.setAttribute("role", "status")', '<div class="anytime-shelf-title">', '<div class="anytime-shelf-sub">', "bar.innerHTML ="], mustNotMatch: [/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/, /"aria-label"\s*:\s*dDone\s*\?/] },
    { file: "assets/js/pages/times-interactions.js", mustInclude: ["buildEmptyStateNode(", "meta?.mode", "meta?.sectionMode", "buildCardFootHtml(cardMode, sectionMode, dateKey, itemId, totalSteps, prog)", "ShellDomMod.syncDeedCompletionStatus(", "{ announce: true }", "announceStatus(emptyMsg)", "announceStatus(statusMsg)"], mustExclude: ['emptyLi.setAttribute("role", "status")', 'emptyEl.setAttribute("role", "status")'], mustNotMatch: [/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/] },
    { file: "assets/js/skeleton-boot.js", mustInclude: ['closest?.("button[data-sk-label]")', 'btn.querySelector("[data-sk]")', 'btn.removeAttribute("aria-label")', 'btn.removeAttribute("data-sk-label")'] },
    { file: "assets/js/location-ip.js", mustInclude: ["announceStatus("] },
    { file: "assets/js/imsakiyah-modal.js", mustInclude: ["syncBoundStepperFocus(", "focusElementSafely", "transitionContainerSafely(", '<table class="imsakiyah-table" id="imsakiyahTable" role="table"', '<thead role="rowgroup">', '<tr role="row">', '<tbody role="rowgroup"></tbody>', 'el("th", { class: "imsakiyah-date-cell", scope: "row", role: "rowheader" }, dayMainEl, dateSubEl)', '<th scope="row" class="imsakiyah-date-cell" role="rowheader">', 'el("td", { class: "imsakiyah-time-cell", role: "cell" }, v)', "function getActiveImsakiyahTimeColumns(", "function nextGregorianCivilDate(", "const firstCivil = TzDate.getCivilDate(firstZonedNoon, timeZone);", "function scheduleMonthlyTimetablePrecompute(", "function cancelMonthlyTimetablePrecompute(", "function disconnectImsakiyahScrollObserver(", "IntersectionObserver", "IMSAKIYAH_PRECOMPUTE_SETTLE_MS", "requestIdleCallback(runStep", "setTimeout(runStep", "cancelIdleCallback(precomputeHandle)", "clearTimeout(precomputeHandle)", "onClose: () => cleanupMonthlyTimetableModal(modalState)", ["buildMonthlyTimetableHeadRowHtml(timeCols)", "assets/js/imsakiyah-modal.js must dynamically render التاريخ columnheader, active time columnheaders, and #imsakiyahFilterNote"], ['<th scope="col" role="columnheader">التاريخ</th>', "assets/js/imsakiyah-modal.js must dynamically render التاريخ columnheader, active time columnheaders, and #imsakiyahFilterNote"], ['<th scope="col" role="columnheader" class="${c.colClass}">${escapeHtml(c.label)}</th>', "assets/js/imsakiyah-modal.js must dynamically render التاريخ columnheader, active time columnheaders, and #imsakiyahFilterNote"], ['id="imsakiyahFilterNote"', "assets/js/imsakiyah-modal.js must dynamically render التاريخ columnheader, active time columnheaders, and #imsakiyahFilterNote"]], mustExclude: ["TzDate.getCivilDate(dayDate, timeZone)", "scheduleImsakiyahRowChunks", "flushPendingImsakiyahRows", "lockImsakiyahColumnWidths", "unlockImsakiyahColumnWidths", "getBoundingClientRect", "scrollLeft", "scrollWidth", "clientWidth", "imsakiyah-day-cell", "const imsakText = fmtTime(", "tableWrap.scrollTop"], mustMatch: [/if\s*\(resetDisabled\)[\s\S]*?focusElementSafely\(target\)[\s\S]*?resetBtn\.disabled\s*=\s*resetDisabled/, /el\("tr",\s*\{\s*role:\s*"row",/, /function clearMonthlyTimetableCache\(\)\s*\{\s*cancelMonthlyTimetablePrecompute\(\);/], mustNotMatch: [/<td[^>]*imsakiyah-date-cell/, /el\("td",\s*\{[^}]*imsakiyah-date-cell/] },
    { file: "settings.html", mustInclude: ['class="settings-font-preview arabic-box" role="region"', 'class="settings-ui-preview" role="region"', "<span>معاينة تنبيه الصلاة</span>", "<span>معاينة تنبيه الدعاء</span>"], mustMatch: [/id="settingsBtn"[^>]*aria-current="page"[^>]*aria-label="الإعدادات،\s*العودة إلى أوقات"/] },
    { file: "tracker.html", mustInclude: ['id="trackerHistoryGrid" role="group"'], mustMatch: [/id="trackerFastingBox"[^>]*aria-label="0 صيام،\s*اضغط لتسجيل صيام هذا اليوم"/] },
    { file: "aml.html", mustInclude: ['id="readerResumeChip" role="region" aria-label="متابعة القراءة" hidden'], mustExclude: ['id="readerResumeChip" role="status"'], mustMatch: [/id="readerGuideBtn"[^>]*aria-label="الإرشادات،\s*التحضير والأداء"/] },
    { file: "index.html", mustInclude: ['id="dailySummaryBar" role="group" aria-label="إنجاز أعمال اليوم"', '<div id="dailyUntimedWrap" class="daily-untimed-wrap">', 'data-static-shell="1"', '<h2 class="anytime-shelf-heading"><button type="button" class="anytime-shelf-toggle sl focus-inset" id="anytimeShelfToggle"'], mustExclude: ['id="dailySummaryBar" role="status"', '<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden', '<div class="anytime-shelf-title">', '<div class="anytime-shelf-sub">'] },
    ...HC_SCANNED_CSS_FILES.map(rel => ({
      file: rel,
      mustInclude: [
        ['html[data-contrast="high"]', `${rel} must define zero-shift html[data-contrast="high"] inset box-shadow boundaries`],
        ["inset 0 0 0", `${rel} must define zero-shift html[data-contrast="high"] inset box-shadow boundaries`]
      ],
      mustNotMatch: [
        [/@media\s*\(\s*prefers-contrast\s*:\s*more\s*\)/i, `${rel} must not duplicate high-contrast rules inside @media (prefers-contrast:more); resolve via html[data-contrast="high"]`]
      ]
    })),
    ...HTML_PAGES.map(page => ({
      file: page,
      mustInclude: [
        ['id="a11yStatus"', `${page}: must include always-mounted #a11yStatus live region`],
        ['id="a11yAlert"', `${page}: must include always-mounted #a11yAlert live region`]
      ],
      mustExclude: [
        ['id="notifBtn" aria-label="تفعيل الإشعارات" title="تفعيل الإشعارات" aria-expanded="false"', `${page} must not hardcode aria-expanded/aria-controls on #notifBtn`],
        ['aria-controls="tasbihModalRoot"', `${page} must not hardcode dangling aria-controls="tasbihModalRoot"`],
        ['aria-controls="modalRoot"', `${page} must not hardcode dangling aria-controls="modalRoot"`]
      ],
      mustMatch: [
        [/<div class="snack" id="snack" popover="manual" hidden>/, `${page}: #snack must set popover="manual" and remain hidden by default`],
        [/<button type="button" class="snack-close sl" id="snackCloseBtn" aria-label="إغلاق الإشعار" hidden><svg class="ms s18" aria-hidden="true"><use href="\.\/assets\/icons\/sprite\.svg\?v=[0-9a-f]{8}#ic-close"\/><\/svg><\/button>/, `${page}: #snack must include hidden #snackCloseBtn with aria-label and ic-close icon`],
        [/<div id="a11yAlert" class="sr-only" role="alert" aria-live="assertive" aria-atomic="true"><\/div>/, `${page}: #a11yAlert must have assertive alert live-region attributes`]
      ],
      mustNotMatch: [[/<div[^>]*id="snack"[^>]*(?:role="status"|aria-live=)/, `${page}: #snack must omit role="status" and aria-live`]]
    }))
  ]);

  // WCAG 2.2 SC 4.1.2: disclosure buttons controlling role="region" panels must not declare aria-haspopup="true"|"menu"
  for (const page of HTML_PAGES) {
    const html = readText(page);
    for (const m of html.matchAll(/<[a-z][^>]*\baria-haspopup="(true|menu)"[^>]*>/gi)) {
      const ctrlMatch = m[0].match(/\baria-controls="([^"]+)"/i);
      if (!ctrlMatch) continue;
      const targetId = ctrlMatch[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const targetTag = html.match(new RegExp(`<[^>]*\\bid="${targetId}"[^>]*>`, "i"))?.[0] || "";
      if (/\brole="region"/i.test(targetTag)) {
        errors.push(`${page}: disclosure trigger controlling #${ctrlMatch[1]} (role="region") must not declare aria-haspopup="${m[1]}"`);
      }
    }
  }

  const cssFiles = walkFiles("assets/css").filter(rel => /^assets\/css\/[^/]+\.css$/.test(rel) && !rel.endsWith(".min.css"));
  let scannedFormRules = 0;
  for (const rel of cssFiles) {
    for (const rule of extractCssRules(readText(rel))) {
      if (!isFormControlSelector(rule.selector)) continue;
      scannedFormRules++;
      for (const [prop, val] of iterCssDeclarations(rule.body)) {
        if ((prop === "border" || prop === "border-color") && val.includes("--c-outline-variant") && !val.includes("--c-control-border")) {
          errors.push(`${rel}: form control "${rule.selector}" binds border to --c-outline-variant (${prop}:${val}); use --c-control-border instead`);
        }
      }
    }
  }

  // === PART 2: Zero-Shift High-Contrast Borders ===
  const coreJs = readText("assets/js/core-app.js");
  let checkedBorderDecls = 0;
  for (const rel of HC_SCANNED_CSS_FILES) {
    const css = readText(rel);
    for (const rule of extractCssRules(css, { skipMedia: SKIP_NON_SCREEN_MEDIA })) {
      if (ALLOWED_STRUCTURAL_SELECTORS.has(rule.selector)) continue;
      for (const [prop, val] of iterCssDeclarations(rule.body)) {
        if (!BORDER_PROPS.has(prop) || val === "0" || val === "none") continue;
        checkedBorderDecls++;
        if (/^1px\s+(?:solid|dashed)\b/i.test(val) && !val.includes("--hc-border-w")) {
          errors.push(`${rel}: "${rule.selector}" hardcodes "${prop}:${val}" without var(--hc-border-w,1px)`);
        }
        if (/color-mix\([^)]*transparent\)/i.test(val) && !val.includes("--hc-border-c") && !val.includes("--c-inverse-on-surface")) {
          errors.push(`${rel}: "${rule.selector}" uses semi-transparent border "${prop}:${val}" without var(--hc-border-c, ...)`);
        }
      }
    }
  }
  const hcDisabledIdx = calendarCss.indexOf('html[data-contrast="high"] .cat-item.is-zero');
  const forcedColorsIdx = calendarCss.indexOf("@media (forced-colors:active)");
  assert(hcDisabledIdx !== -1 && forcedColorsIdx > hcDisabledIdx && /@media\s*\(forced-colors:active\)[\s\S]*GrayText[\s\S]*outline:\s*none/.test(calendarCss), "assets/css/calendar.css must place @media (forced-colors:active) disabled rules (GrayText, outline:none) after html[data-contrast=\"high\"] rules");
  const baseHcDisabledIdx = baseCss.indexOf('html[data-contrast="high"] :is(.btn,.typo-step-btn,.icon-btn,.acc-check,.tracker-date-step-btn,.qada-step-btn,.tracker-fasting-box):is(:disabled,[aria-disabled="true"])');
  const baseForcedColorsIdx = baseCss.indexOf("@media (forced-colors:active)");
  assert(baseHcDisabledIdx !== -1 && baseForcedColorsIdx > baseHcDisabledIdx && /@media\s*\(forced-colors:active\)[\s\S]*:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\)\{[^}]*opacity:\s*1[^}]*color:\s*GrayText[^}]*border-color:\s*GrayText[^}]*box-shadow:\s*none[\s\S]*:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\):not\(:focus-visible\)\{[^}]*outline:\s*none/.test(baseCss), "assets/css/base.css must place @media (forced-colors:active) disabled overrides (opacity:1, GrayText, box-shadow:none, outline:none) after html[data-contrast=\"high\"] rules");

  // === PART 3: WCAG 2.2 Structural, Focus, ARIA & Popover Checks ===
  const sharedShellJs = readText("assets/js/shell-dom.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesSectionsJs = readText("assets/js/pages/times-sections.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
  const indexHtml = readText("index.html");

  const assertForcedColorsTokens = (relPath, cssText, tokens, { requireAfterHighContrast = false } = {}) => {
    const fcMatch = cssText.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/);
    const fcBlock = fcMatch ? fcMatch[1] : "";
    if (requireAfterHighContrast) {
      assert(cssText.lastIndexOf('html[data-contrast="high"]') !== -1 && cssText.indexOf("@media (forced-colors:active)") > cssText.lastIndexOf('html[data-contrast="high"]') && Boolean(fcBlock), `${relPath} must define @media (forced-colors:active) after html[data-contrast="high"] rules`);
    } else {
      assert(Boolean(fcMatch), `${relPath} must define @media (forced-colors:active) block`);
    }
    for (const token of tokens) {
      assert(fcBlock.includes(token), `${relPath} @media (forced-colors:active) missing required rule/token: ${token}`);
    }
    return fcBlock;
  };

  assertForcedColorsTokens("assets/css/base.css", baseCss, [
    "--hc-border-w:1px", "--hc-border-c:ButtonBorder",
    "--fc-active-bg:Highlight", "--fc-active-fg:HighlightText", "--fc-active-border:ButtonText", "--fc-track-border:CanvasText",
    ".btn,.btn.tonal{border:1px solid ButtonBorder}", ".lib-card-wrap{border:1px solid var(--fc-track-border)}",
    ".bottom-nav-link .nav-indicator::before{display:none}",
    '.bottom-nav-link.active .nav-indicator,.bottom-nav-link[aria-current="page"] .nav-indicator,.icon-btn[aria-current="page"],#settingsBtn[aria-current="page"]{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border)}',
    '[role="progressbar"]', "forced-color-adjust:none",
    '[role="tab"][aria-selected="true"]', '[aria-pressed="true"]', '.acc-check[aria-checked="true"] .step-box', '.lib-picker-item[aria-checked="true"]'
  ]);

  for (const page of HTML_PAGES) {
    const html = readText(page);
    for (const v of findGenericDivAriaLabels(html, page)) errors.push(v);
    for (const v of findDanglingStaticAriaControls(html, page)) errors.push(v);
    for (const v of findStaticLabelInNameViolations(html, page)) errors.push(v);
  }
  const jsFiles = walkFiles("assets/js").filter(f => f.endsWith(".js") && !f.endsWith(".min.js"));
  for (const rel of jsFiles) {
    for (const v of findGenericDivAriaLabels(readText(rel), rel)) errors.push(v);
  }

  const mobileStatusPopoverRule = (overlaysCss.match(/@media\s*\(max-width\s*:\s*639px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "").match(/\.status-popover\s*\{([^}]*)\}/)?.[1] || "";
  assert(Boolean(mobileStatusPopoverRule) && ["inset-inline:12px", "width:auto", "max-width:none", "transform-origin:top center"].every(d => mobileStatusPopoverRule.includes(d)) && !mobileStatusPopoverRule.includes("max-width:320px") && !mobileStatusPopoverRule.includes("margin-inline:auto"), "assets/css/overlays.css @media (max-width:639px) .status-popover must use inset-inline:12px/width:auto/max-width:none/transform-origin:top center without 320px cap");

  const focusinBody = coreJs.match(/document\.addEventListener\("focusin",\s*e\s*=>\s*\{([\s\S]*?)\}\);/)?.[1] || "";
  assert(focusinBody.includes("!HEADER_POPOVERS.some(p => e.target?.closest?.(p.wrap))") && focusinBody.includes("closeHeaderPopovers()") && !focusinBody.includes(".focus("), "assets/js/core-app.js focusin listener must call closeHeaderPopovers() when focus leaves HEADER_POPOVERS without moving focus back to #notifBtn");

  const hpStart = coreJs.indexOf("const HEADER_POPOVERS =");
  const hpEnd = coreJs.indexOf("function showPrayerNotification(", hpStart);
  assert(hpStart >= 0 && hpEnd > hpStart, "assets/js/core-app.js must contain HEADER_POPOVERS block before showPrayerNotification");
  if (hpStart >= 0 && hpEnd > hpStart) {
    const docTarget = createMockEventTarget();
    let notifBtnFocusCount = 0, lastSync = null;
    const notifPanel = { id: "notifPopover", hidden: false };
    const notifBtn = { id: "notifBtn", focus() { notifBtnFocusCount++; } };
    runInVmSandbox(coreJs.slice(hpStart, hpEnd), {
      document: docTarget,
      window: { Notification: { permission: "granted" } }, Notification: { permission: "granted" },
      state: { alertPrefs: { enabled: true } }, normalizeAlertPrefs: p => p || { enabled: true },
      syncDisclosureTrigger: (el, opts) => { lastSync = { el, opts }; }, runWithOverlaysCss: fn => fn(),
      $: sel => (sel === "#notifPopover" ? notifPanel : sel === "#notifBtn" ? notifBtn : null)
    }, { filename: "assets/js/core-app.js#header-popovers" });
    assert(docTarget.listenerCount("focusin") === 1 && docTarget.listenerCount("click") === 1, "HEADER_POPOVERS block must register one click and one focusin listener");
    const dispatch = (type, target) => docTarget.dispatch(type, { target });
    dispatch("focusin", { closest: sel => (sel === "#notifMenuWrap" ? {} : null) });
    assert(notifPanel.hidden === false, "focusin inside #notifMenuWrap must keep #notifPopover open");
    dispatch("click", { closest: sel => (sel === "#notifMenuWrap" ? {} : null) });
    assert(notifPanel.hidden === false, "click inside #notifMenuWrap must keep #notifPopover open");
    let threwOnMockTarget = false;
    try { dispatch("focusin", {}); } catch { threwOnMockTarget = true; }
    assert(!threwOnMockTarget, "focusin handler must guard e.target?.closest?.(p.wrap) for non-Element targets");
    assert(notifPanel.hidden === true && notifBtnFocusCount === 0 && lastSync?.el === notifBtn && lastSync?.opts?.expanded === false, "focusin outside #notifMenuWrap must close #notifPopover without moving focus back to #notifBtn");
    notifPanel.hidden = false;
    dispatch("focusin", { closest: () => null });
    assert(notifPanel.hidden === true && notifBtnFocusCount === 0, "focusin on outside control must close #notifPopover immediately without refocusing #notifBtn");
  }

  const overlaysFcBlock = assertForcedColorsTokens("assets/css/overlays.css", overlaysCss, [
    ".tasbih-ring{forced-color-adjust:none}", ".tasbih-ring-track{stroke:var(--fc-track-border);stroke-width:2;stroke-dasharray:4 4}",
    ".tasbih-ring-fill{stroke:var(--fc-active-bg);stroke-width:6}", ".tasbih-stage-pill{background:Canvas;border:1px dashed var(--fc-track-border)}",
    ".tasbih-stage-pill.done{border:2px solid var(--fc-track-border)}", '.tasbih-stage-pill.done .tasbih-stage-num::before{content:"✓ " / ""}',
    '.tasbih-stage-pill[aria-current="step"]{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border);font-weight:700}',
    ".qibla-compass-svg{forced-color-adjust:none}", ".qibla-ring-outer{fill:Canvas;stroke:var(--fc-track-border)}",
    ".qibla-bearing-ray{stroke:var(--fc-active-bg)}", ".qibla-align-pill{background:Canvas;color:CanvasText;border:1px solid var(--fc-track-border)}",
    ".qibla-align-pill.is-aligned{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border)}",
    ".imsakiyah-legend-swatch.is-obligatory{forced-color-adjust:none;background:var(--fc-active-bg);border:1px solid var(--fc-track-border);box-shadow:none}",
    ".imsakiyah-legend-swatch.is-recommended{forced-color-adjust:none;background:Canvas;border:1px dashed var(--fc-track-border);border-inline-start:4px double var(--fc-track-border);box-shadow:none}",
    "tr.is-fasting-obligatory .imsakiyah-date-cell", "border-inline-start:4px solid var(--fc-active-bg)",
    "tr.is-fasting-recommended .imsakiyah-date-cell", "border-inline-start:4px double var(--fc-track-border)",
    "tr.is-today{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg)}",
    ".imsakiyah-today-badge{forced-color-adjust:none;background:var(--fc-active-fg);color:var(--fc-active-bg)",
    ".imsakiyah-table tbody tr.is-today :is(.imsakiyah-date-greg,.imsakiyah-fast-cue){color:var(--fc-active-fg)}"
  ], { requireAfterHighContrast: true });
  assert(overlaysFcBlock.indexOf("tr.is-today") > overlaysFcBlock.lastIndexOf("tr.is-fasting-recommended"), "assets/css/overlays.css @media (forced-colors:active) must place tr.is-today rules after fasting row rules");
  const adhanBannerRule = baseCss.match(/\.adhan-banner\{([^}]*)\}/)?.[1] || "";
  const adhanBannerInfoRule = baseCss.match(/\.adhan-banner-info\{([^}]*)\}/)?.[1] || "";
  const adhanBannerBtnRule = baseCss.match(/\.adhan-banner-btn\{([^}]*)\}/)?.[1] || "";
  const qiblaBearingRayRule = overlaysCss.match(/\.qibla-bearing-ray\{([^}]*)\}/)?.[1] || "";
  assert(Boolean(adhanBannerBtnRule), "assets/css/base.css .adhan-banner-btn must inherit 44px min-height from .btn without shrinking");
  runSourceChecks(assert, { adhanBannerRule, adhanBannerInfoRule, adhanBannerBtnRule, overlaysCss, qiblaBearingRayRule }, [
    { file: "adhanBannerRule", mustInclude: [["flex-wrap:wrap", "assets/css/base.css .adhan-banner must enable flex-wrap:wrap for 320px viewports"]] },
    {
      file: "adhanBannerInfoRule",
      mustInclude: [["flex:1 1 ", "assets/css/base.css .adhan-banner-info must specify a flexible width basis for readable wrapped text"]],
      mustExclude: [["flex:1 1 auto", "assets/css/base.css .adhan-banner-info must specify a flexible width basis for readable wrapped text"]]
    },
    { file: "adhanBannerBtnRule", mustNotMatch: [[/min-height\s*:/, "assets/css/base.css .adhan-banner-btn must inherit 44px min-height from .btn without shrinking"]] },
    { file: "overlaysCss", mustExclude: [[".adhan-banner", "assets/css/overlays.css must not duplicate .adhan-banner rules moved to base.css"]] },
    {
      file: "qiblaBearingRayRule",
      mustInclude: [["stroke:var(--c-primary)", "assets/css/overlays.css .qibla-bearing-ray must use solid stroke:var(--c-primary) without translucent color-mix [WCAG 2.2 SC 1.4.11]"]],
      mustExclude: [["color-mix(", "assets/css/overlays.css .qibla-bearing-ray must use solid stroke:var(--c-primary) without translucent color-mix [WCAG 2.2 SC 1.4.11]"]]
    }
  ]);

  assertForcedColorsTokens("assets/css/times.css", timesCss, [
    ".state-pill{border:1px solid var(--fc-track-border)}",
    ".prayer-group",
    ".w-drawer-item",
    ".w-card-wrap.is-obligatory-prayer.active-now{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border)}"
  ], { requireAfterHighContrast: true });

  assertForcedColorsTokens("assets/css/tracker.css", trackerCss, [
    ".history-dot{forced-color-adjust:none;background:Canvas;border:1px solid var(--fc-track-border)}",
    "forced-color-adjust:none;background:var(--fc-active-bg);border:1px solid var(--fc-active-bg)",
    ".history-cell.is-complete{border:2px solid var(--fc-active-bg)}",
    '.history-cell[aria-pressed="true"] .history-dot{background:transparent;border-color:var(--fc-active-fg)}',
    '.history-cell[aria-pressed="true"] .history-dot.on',
    ".qada-step-btn,.qada-tab,.qada-type-btn{border:1px solid var(--fc-track-border)}"
  ], { requireAfterHighContrast: true });

  const bigClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="bigClockCard"[^>]*>/);
  const miniClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="miniClockBtn"[^>]*>/);
  const bigClockAria = bigClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  const miniClockAria = miniClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  assert(Boolean(bigClockBtnMatch) && bigClockAria.length > 0 && bigClockBtnMatch[0].includes('data-sk-label="1"'), "index.html #bigClockCard must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer");
  assert(Boolean(miniClockBtnMatch) && miniClockAria.length > 0 && miniClockBtnMatch[0].includes('data-sk-label="1"'), "index.html #miniClockBtn must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer");
  assert(bigClockAria !== miniClockAria, "index.html #bigClockCard and #miniClockBtn must use distinct shimmer aria-label values");

  const unresolvedBlockSrc = (timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/)?.[0] || "").match(/if\s*\(!hasResolvedLocation\(\)\)\s*\{([\s\S]*?)\n\s*return;\n\s*\}/)?.[1] || "";
  const renderLocEmptySrc = timesInteractionsJs.match(/export function renderWorshipLocationEmpty\([\s\S]*?\n\}/)?.[0] || "";
  const buildFootSrc = timesSectionsJs.match(/function buildCardFootHtml\([\s\S]*?\n\}/)?.[0] || "";
  const syncShelfFnSrc = sharedShellJs.match(/export function syncShelfDeedButtonsCompletion\([\s\S]*?\n\}/)?.[0] || "";
  const syncDrawerFnSrc = timesSectionsJs.match(/function syncDrawerToggleSummary\([\s\S]*?\n\}/)?.[0] || "";
  runSourceChecks(assert, { unresolvedBlockSrc, renderLocEmptySrc, buildFootSrc, syncShelfFnSrc, syncDrawerFnSrc }, [
    {
      file: "unresolvedBlockSrc",
      mustInclude: [['$("#dailyUntimedWrap")', "assets/js/pages/times.js renderWorshipTimes() must unhide #dailyUntimedWrap when resolving and hide it without clearing innerHTML in the unresolved else branch"]],
      mustExclude: [["untimedWrap.innerHTML", "assets/js/pages/times.js renderWorshipTimes() must unhide #dailyUntimedWrap when resolving and hide it without clearing innerHTML in the unresolved else branch"]],
      mustMatch: [
        /if\s*\(state\.locationStatus\s*===\s*"resolving"\)[\s\S]*?untimedWrap\.hidden\s*=\s*false/,
        /\}\s*else\s*\{[\s\S]*?untimedWrap\.hidden\s*=\s*true[\s\S]*?renderWorshipLocationEmpty\(container\)/
      ].map(re => [re, "assets/js/pages/times.js renderWorshipTimes() must unhide #dailyUntimedWrap when resolving and hide it without clearing innerHTML in the unresolved else branch"])
    },
    {
      file: "renderLocEmptySrc",
      mustInclude: ['$("#dailyUntimedWrap")', "untimedWrap.hidden = true"].map(t => [t, "assets/js/pages/times-interactions.js renderWorshipLocationEmpty() must hide #dailyUntimedWrap without clearing its static shell innerHTML"]),
      mustExclude: [["untimedWrap.innerHTML", "assets/js/pages/times-interactions.js renderWorshipLocationEmpty() must hide #dailyUntimedWrap without clearing its static shell innerHTML"]]
    },
    {
      file: "buildFootSrc",
      mustInclude: ['stMode === "ended"', '<span class="state-pill">منتهٍ</span>', 'stMode === "active" && sectionMode !== "active"', '<span class="state-pill state-pill--active">نشط الآن</span>', 'stMode === "upcoming" && sectionMode !== "upcoming"', '<span class="state-pill state-pill--upcoming">قادم</span>'].map(t => [t, "assets/js/pages/times.js buildCardFootHtml must emit ended, active, and upcoming .state-pill markup"])
    },
    {
      file: "syncShelfFnSrc",
      mustInclude: [["syncDeedCompletionStatus(btn, dDone)", "assets/js/shared-shell.js syncShelfDeedButtonsCompletion must delegate to syncDeedCompletionStatus without setting aria-label"]],
      mustExclude: [['setAttribute("aria-label"', "assets/js/shared-shell.js syncShelfDeedButtonsCompletion must delegate to syncDeedCompletionStatus without setting aria-label"]]
    },
    {
      file: "syncDrawerFnSrc",
      mustInclude: ['removeAttribute("aria-label")', "refs.drawerSrEl.textContent"].map(t => [t, "assets/js/pages/times.js syncDrawerToggleSummary must update refs.drawerSrEl.textContent without aria-label overrides"]),
      mustExclude: ['setAttribute("aria-label"', "من ${attachedDeeds.length} مكتمل"].map(t => [t, "assets/js/pages/times.js syncDrawerToggleSummary must update refs.drawerSrEl.textContent without aria-label overrides"])
    }
  ]);

  const uiHelpersJs = readText("assets/js/ui-helpers.js");
  const floatingIdsMatch = uiHelpersJs.match(/const FLOATING_OBSTACLE_IDS\s*=\s*\[([^\]]+)\]/);
  const ignoredContainersMatch = uiHelpersJs.match(/const IGNORED_FOCUS_CONTAINERS\s*=\s*["']([^"']+)["']/);
  assert(Boolean(floatingIdsMatch && floatingIdsMatch[1].includes('"adhanBanner"')) && Boolean(ignoredContainersMatch && ignoredContainersMatch[1].includes("#adhanBanner")), "assets/js/ui-helpers.js must register adhanBanner in FLOATING_OBSTACLE_IDS and #adhanBanner in IGNORED_FOCUS_CONTAINERS");

  const obsDockConstStart = sharedShellJs.indexOf("const BOTTOM_NAV_DOCK_MAX_WIDTH =");
  const obsDockConstEnd = sharedShellJs.indexOf("\n", obsDockConstStart);
  const obsConstStart = uiHelpersJs.indexOf("const FLOATING_OBSTACLE_IDS =");
  const obsConstEnd = uiHelpersJs.indexOf("const FOCUS_NAV_KEYS =", obsConstStart);
  const obsHelpersStart = sharedShellJs.indexOf("function getComputedStyleSafe(");
  const obsHelpersEnd = sharedShellJs.indexOf("function measureRenderedHeight(", obsHelpersStart);
  const obsFnStart = uiHelpersJs.indexOf("function isFloatingObstacleVisible(");
  const obsFnEnd = uiHelpersJs.indexOf("function scrollWindowVertical(", obsFnStart);
  assert(obsDockConstStart >= 0 && obsDockConstEnd > obsDockConstStart && obsConstStart >= 0 && obsConstEnd > obsConstStart && obsHelpersStart >= 0 && obsHelpersEnd > obsHelpersStart && obsFnStart >= 0 && obsFnEnd > obsFnStart, "assets/js/state.js + ui-helpers.js must contain obstacle bounds helpers for VM verification");
  if (obsDockConstStart >= 0 && obsDockConstEnd > obsDockConstStart && obsConstStart >= 0 && obsConstEnd > obsConstStart && obsHelpersStart >= 0 && obsHelpersEnd > obsHelpersStart && obsFnStart >= 0 && obsFnEnd > obsFnStart) {
    const adhanBannerEl = { id: "adhanBanner", hidden: false, getBoundingClientRect: () => ({ top: 680, bottom: 750, left: 12, right: 378, width: 366, height: 70 }) };
    const bottomNavEl = { id: "bottomNav", hidden: false, getBoundingClientRect: () => ({ top: 780, bottom: 844, left: 0, right: 390, width: 390, height: 64 }) };
    const vmWindow = { innerWidth: 390, innerHeight: 844, visualViewport: { height: 844 }, getComputedStyle: el => (el && !el.hidden ? { display: "flex", visibility: "visible", pointerEvents: "auto", opacity: "1" } : { display: "none", visibility: "hidden", pointerEvents: "none", opacity: "0" }) };
    const { result: getBounds } = runInVmSandbox(
      `${stripEsmSyntax(sharedShellJs.slice(obsDockConstStart, obsDockConstEnd))}\n${uiHelpersJs.slice(obsConstStart, obsConstEnd)}\n${stripEsmSyntax(sharedShellJs.slice(obsHelpersStart, obsHelpersEnd))}\n${uiHelpersJs.slice(obsFnStart, obsFnEnd)}\ngetObstacleBounds;`,
      { window: vmWindow, document: { getElementById: id => (id === "adhanBanner" ? adhanBannerEl : id === "bottomNav" ? bottomNavEl : null) }, isNodeInsideContainer: (container, node) => container === node },
      { filename: "assets/js/ui-helpers.js#obstacle-bounds" }
    );
    assert(getBounds({ top: 700, bottom: 744, left: 20, right: 370 }).bottomBound === 680, "getObstacleBounds() must lower bottomBound to #adhanBanner top (680) when visible on mobile");
    adhanBannerEl.hidden = true;
    assert(getBounds({ top: 700, bottom: 744, left: 20, right: 370 }).bottomBound === 780, "getObstacleBounds() must ignore #adhanBanner when hidden and keep bottomBound at #bottomNav top (780)");
    adhanBannerEl.hidden = false;
    vmWindow.innerWidth = 1280;
    assert(getBounds({ top: 700, bottom: 744, left: 100, right: 300 }).bottomBound === 680, "getObstacleBounds() must lower bottomBound to #adhanBanner top (680) on desktop when horizontally overlapping");
    assert(getBounds({ top: 700, bottom: 744, left: 500, right: 700 }).bottomBound === 844, "getObstacleBounds() must not lower bottomBound on desktop when horizontally clear of #adhanBanner");
  }

  const overlaysPrintBlock = overlaysCss.match(/@media print\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(Boolean(overlaysPrintBlock) && /\.imsakiyah-table\{[^}]*display:table!important/.test(overlaysPrintBlock) && overlaysPrintBlock.includes(".imsakiyah-table thead{display:table-header-group!important;position:static!important}") && /\.imsakiyah-table tbody\{[^}]*display:table-row-group!important/.test(overlaysPrintBlock) && overlaysPrintBlock.includes(".imsakiyah-table thead tr,.imsakiyah-table tbody tr{display:table-row!important}") && overlaysPrintBlock.includes(".imsakiyah-table thead th,.imsakiyah-table tbody :is(th,td){display:table-cell!important}") && /\.imsakiyah-table tbody tr\{[^}]*content-visibility:visible!important/.test(overlaysPrintBlock), "assets/css/overlays.css @media print must restore table, table-header-group, table-row-group, table-row, table-cell, and content-visibility:visible for .imsakiyah-table");

  const imsakiyahHelpersStart = imsakiyahJs.indexOf("let precomputeHandle = null;");
  const imsakiyahHelpersEnd = imsakiyahJs.indexOf("function getTodayHijriForDisplay(", imsakiyahHelpersStart);
  assert(imsakiyahHelpersStart >= 0 && imsakiyahHelpersEnd > imsakiyahHelpersStart, "assets/js/imsakiyah-modal.js must contain precompute and civil-date helpers for VM verification");
  if (imsakiyahHelpersStart >= 0 && imsakiyahHelpersEnd > imsakiyahHelpersStart) {
    const idle = createFakeIdleScheduler();
    const warmedKeys = new Map();
    const vmEnv = {
      TzDate: {
        formatCivilDateKey: (y, m, d) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
      },
      state: { activeModal: { isMonthlyTimetable: true }, coords: { latitude: 31.84, longitude: 47.14 }, calcSettings: { method: "Jafari" }, hijriOffset: 0 },
      hasResolvedLocation: () => true,
      getActiveTimeZone: () => "Asia/Baghdad",
      getTodayHijriForDisplay: () => ({ year: 1448, month: 6, day: 10 }),
      monthlyTimetableCache: warmedKeys,
      buildMonthlyCacheKey: ({ safeYear, safeMonth }) => `${safeYear}-${safeMonth}`,
      computeMonthlyTimetable: ({ year, month }) => { warmedKeys.set(`${year}-${month}`, true); },
      requestIdleCallback: idle.requestIdleCallback,
      cancelIdleCallback: idle.cancelIdleCallback
    };
    const { result: helpers } = runInVmSandbox(
      `${imsakiyahJs.slice(imsakiyahHelpersStart, imsakiyahHelpersEnd)}\n({ nextGregorianCivilDate, scheduleMonthlyTimetablePrecompute, cancelMonthlyTimetablePrecompute });`,
      vmEnv,
      { filename: "assets/js/imsakiyah-modal.js#grid-idle-helpers" }
    );
    const feb29 = helpers.nextGregorianCivilDate({ year: 2024, month: 2, day: 28, dow: 3 });
    const mar1Leap = helpers.nextGregorianCivilDate(feb29);
    const mar1NonLeap = helpers.nextGregorianCivilDate({ year: 2025, month: 2, day: 28, dow: 5 });
    const newYear = helpers.nextGregorianCivilDate({ year: 2025, month: 12, day: 31, dow: 3 });
    assert(feb29.key === "2024-02-29" && feb29.dow === 4 && mar1Leap.key === "2024-03-01" && mar1Leap.dow === 5 && mar1NonLeap.key === "2025-03-01" && mar1NonLeap.dow === 6 && newYear.key === "2026-01-01" && newYear.dow === 4, "nextGregorianCivilDate must accurately advance across leap-year Feb 29, non-leap Feb 28, and Dec 31->Jan 1 boundaries");
    helpers.scheduleMonthlyTimetablePrecompute({ year: 1448, month: 6 });
    assert(idle.queue.length === 1, "scheduleMonthlyTimetablePrecompute must queue one idle slice at a time");
    idle.flush();
    assert(warmedKeys.has("1448-7") && warmedKeys.has("1448-5") && warmedKeys.size === 2, `Idle precomputation must warm month+1 (1448-7) and month-1 (1448-5), got [${[...warmedKeys.keys()].join(", ")}]`);
    warmedKeys.clear();
    helpers.scheduleMonthlyTimetablePrecompute({ year: 1448, month: 1 });
    const pendingId = idle.queue[0]?.id;
    helpers.cancelMonthlyTimetablePrecompute();
    idle.flush();
    assert(idle.canceled.includes(pendingId) && warmedKeys.size === 0, "cancelMonthlyTimetablePrecompute must cancel pending idle callback and prevent warming after modal close or cache clear");
  }

  // Modal focus restoration contract (WCAG 2.2 SC 2.4.3)
  const modalStart = coreJs.indexOf("let modalTriggerEl = null;");
  const modalEnd = coreJs.indexOf('if ($("#modalRoot")) ensureModalDomReady();', modalStart);
  assert(modalStart >= 0 && modalEnd > modalStart, "assets/js/core-app.js must contain modal lifecycle block for VM focus restoration verification");
  if (modalStart >= 0 && modalEnd > modalStart) {
    let activeEl = null;
    const mkBtn = (id, { connected = true, hidden = false, disabled = false } = {}) => {
      const btn = Object.assign(createMockElement("button", id), { hidden, disabled, inert: false });
      Object.defineProperty(btn, "isConnected", { value: connected, writable: true, configurable: true });
      btn.focus = () => { activeEl = btn; };
      return btn;
    };
    const modalRoot = Object.assign(createMockElement("div", "modalRoot"), { hidden: true });
    const dlgTitle = createMockElement("h2", "dlgTitle");
    const dlgBody = createMockElement("div", "dlgBody");
    const mainContent = mkBtn("mainContent");
    const byId = new Map();
    const selectors = new Map([
      ["#modalRoot", modalRoot],
      ["#dlgTitle", dlgTitle],
      ["#dlgBody", dlgBody],
      ["#mainContent", mainContent]
    ]);
    const modalVm = runInVmSandbox(
      `${coreJs.slice(modalStart, modalEnd)}\n({ showModal, closeModal, openConfirmModal });`,
      {
        document: {
          get activeElement() { return activeEl; },
          getElementById: id => byId.get(id) || null
        },
        $: sel => selectors.get(sel) || null,
        state: { activeModal: null, calcDialogOpen: false },
        sharedRefs: { modalRequestToken: 0, modalAbortController: null },
        lazyHooks: {},
        closeHeaderPopovers() {},
        dismissToast() {},
        ensureModalRoot: () => modalRoot,
        bindDialogBackdropDismiss() {},
        toggleDlgSourcePopover() {},
        closeDlgSourcePopover() {},
        runWithOverlaysCss: fn => fn(),
        openNativeDialog: r => { if (r) r.hidden = false; },
        closeNativeDialog: r => { if (r) r.hidden = true; },
        scheduleElementFocus: () => () => {},
        scheduleCloseFocusRestore: (candidates, guard) => {
          if (typeof guard === "function" && !guard()) return () => {};
          for (const item of candidates || []) {
            const el = typeof item === "function" ? item() : item;
            if (!el || el.isConnected === false || el.hidden || el.disabled || el.inert || typeof el.focus !== "function") continue;
            el.focus();
            break;
          }
          return () => {};
        },
        cancelPendingNominatimSearch() {},
        resetCalcHubGuard() {},
        clearCalcSettingsDraft() {},
        stopQiblaCompass() {},
        escapeHtml: s => String(s ?? ""),
        announceStatus() {},
        focusElementSafely: el => {
          if (!el || el.isConnected === false || el.hidden || el.disabled || el.inert || typeof el.focus !== "function") return false;
          el.focus();
          return true;
        }
      },
      { filename: "assets/js/core-app.js#modal-focus-restoration" }
    ).result;

    // 1. Detached trigger re-resolves by ID
    const staleEmptyBtn = mkBtn("libraryEmptyAddDeedsBtn");
    const rerenderedEmptyBtn = mkBtn("libraryEmptyAddDeedsBtn");
    byId.set("libraryEmptyAddDeedsBtn", rerenderedEmptyBtn);
    activeEl = null;
    modalVm.showModal(staleEmptyBtn);
    staleEmptyBtn.isConnected = false;
    modalVm.closeModal({ fromEscape: true });
    assert(activeEl === rerenderedEmptyBtn, "closeModal() must re-resolve detached trigger by ID when a replacement node with the same id is connected");

    // 2. Open-time fallbackFocusTarget runs after onClose when trigger and ID are gone
    const quickAddBtn = mkBtn("libraryQuickAddBtn", { hidden: true });
    const ephemeralTrigger = mkBtn("librarySearchPickerBtn");
    byId.set("librarySearchPickerBtn", ephemeralTrigger);
    activeEl = null;
    modalVm.showModal(ephemeralTrigger, {
      onClose: () => {
        ephemeralTrigger.isConnected = false;
        byId.delete("librarySearchPickerBtn");
        quickAddBtn.hidden = false;
      },
      fallbackFocusTarget: () => quickAddBtn
    });
    modalVm.closeModal({ fromEscape: true });
    assert(activeEl === quickAddBtn, "closeModal() must invoke open-time fallbackFocusTarget after onClose when trigger and its ID are absent");

    // 3. openConfirmModal forwards fallbackFocusTarget and close-time override takes precedence
    const confirmTrigger = mkBtn("offlinePackClearBtn");
    const openFallbackBtn = mkBtn("offlinePackDownloadBtn");
    const closeOverrideBtn = mkBtn("customCloseTarget");
    activeEl = null;
    modalVm.openConfirmModal({ triggerEl: confirmTrigger, fallbackFocusTarget: () => openFallbackBtn });
    confirmTrigger.isConnected = false;
    modalVm.closeModal({ fallbackFocusTarget: () => closeOverrideBtn });
    assert(activeEl === closeOverrideBtn, "closeModal() close-time fallbackFocusTarget override must take precedence over open-time fallback");

    activeEl = null;
    modalVm.openConfirmModal({ triggerEl: confirmTrigger, fallbackFocusTarget: () => openFallbackBtn });
    modalVm.closeModal();
    assert(activeEl === openFallbackBtn, "openConfirmModal() must forward open-time fallbackFocusTarget to showModal() for Escape/Cancel/Confirm dismissals");

    // 4. Main landmark fallback & no state leak from previous modal
    const vanishedTrigger = mkBtn("vanishedBtn");
    activeEl = null;
    modalVm.showModal(vanishedTrigger);
    vanishedTrigger.isConnected = false;
    modalVm.closeModal();
    assert(activeEl === mainContent, "closeModal() must fall back to #mainContent (and not leak prior modal fallbacks) when trigger and custom fallbacks are absent");

    // 5. restoreFocus: false skips focus restoration
    const intactTrigger = mkBtn("intactBtn");
    activeEl = null;
    modalVm.showModal(intactTrigger, { fallbackFocusTarget: () => quickAddBtn });
    modalVm.closeModal({ restoreFocus: false });
    assert(activeEl === null, "closeModal({ restoreFocus: false }) must skip focus restoration");
  }

  // Runtime check: top-layer popover focus recovery & offline library card button transitions
  {
    withMockEnv(
      { globalKeys: ["document"] },
      ({ setGlobal }) => {
        let mainContent = null;
        const { doc, docEl, body, make } = createMockDocument({
          elementOptions: { onFocus: node => { doc.activeElement = node; } },
          querySelector: sel => (sel === 'main[tabindex="-1"]' || sel === "#mainContent" ? mainContent : null)
        });
        docEl.appendChild(body);
        mainContent = make("main", "mainContent");
        body.appendChild(mainContent);
        const triggerBtn = make("button", "triggerBtn");
        const outsideBtn = make("button", "outsideBtn");
        body.appendChild(triggerBtn);
        body.appendChild(outsideBtn);

        const pop = make("div", "snack", { props: { hidden: true } });
        const popActionBtn = make("button", "snackActionBtn");
        pop.appendChild(popActionBtn);
        body.appendChild(pop);
        setGlobal("document", doc);

        // Case A: focus inside popover restores to pre-open trigger
        doc.activeElement = triggerBtn;
        showTopLayerPopover(pop);
        doc.activeElement = popActionBtn;
        hideTopLayerPopover(pop);
        assert(pop.hidden === true && doc.activeElement === triggerBtn, "hideTopLayerPopover() must restore focus to saved pre-open element when focus was inside popover");

        // Case B: focus outside popover is preserved on dismiss
        doc.activeElement = triggerBtn;
        showTopLayerPopover(pop);
        doc.activeElement = outsideBtn;
        hideTopLayerPopover(pop);
        assert(pop.hidden === true && doc.activeElement === outsideBtn, "hideTopLayerPopover() must not steal focus when focus is outside popover");

        // Case C: forcePromote does not overwrite saved pre-open trigger, and disconnected target falls back to main[tabindex=-1]
        doc.activeElement = triggerBtn;
        showTopLayerPopover(pop);
        doc.activeElement = outsideBtn;
        showTopLayerPopover(pop, { forcePromote: true });
        triggerBtn.remove();
        doc.activeElement = popActionBtn;
        hideTopLayerPopover(pop);
        assert(doc.activeElement === mainContent, "hideTopLayerPopover() must preserve original saved target across forcePromote and fall back to main[tabindex=-1] when disconnected");
        body.appendChild(triggerBtn);

        // Case D: modal coexistence restores focus inside open modal dialog
        const dlgCloseBtn = make("button", "dlgCloseBtn");
        const dlg = make("dialog", "modalRoot", {
          props: { open: false, hidden: true },
          querySelector: () => dlgCloseBtn
        });
        dlg.appendChild(dlgCloseBtn);
        body.appendChild(dlg);
        doc.activeElement = triggerBtn;
        showTopLayerPopover(pop);
        openNativeDialog(dlg);
        doc.activeElement = popActionBtn;
        hideTopLayerPopover(pop);
        assert(doc.activeElement === dlgCloseBtn, "hideTopLayerPopover() must restore focus inside the open modal dialog rather than background trigger");
        closeNativeDialog(dlg);

        // Case E: offlineLibraryCard button state transitions via relocateFocusBeforeStateChange
        const card = make("section", "offlineLibraryCard");
        const dlBtn = make("button", "offlinePackDownloadBtn");
        const cancelBtn = make("button", "offlinePackCancelBtn", { props: { hidden: true } });
        card.appendChild(dlBtn);
        card.appendChild(cancelBtn);
        body.appendChild(card);

        doc.activeElement = dlBtn;
        cancelBtn.hidden = false;
        relocateFocusBeforeStateChange(dlBtn, [cancelBtn, card]);
        dlBtn.disabled = true;
        assert(doc.activeElement === cancelBtn, "Relocating focus before disabling #offlinePackDownloadBtn must move focus to visible #offlinePackCancelBtn");

        dlBtn.hidden = true;
        relocateFocusBeforeStateChange(cancelBtn, [card]);
        cancelBtn.hidden = true;
        assert(doc.activeElement === card, "Relocating focus when no offline buttons remain active must fall back to #offlineLibraryCard");
      }
    );
  }

  // Runtime check: WCAG 2.2 SC 2.2.1 & SC 4.1.3 persistent interactive action toasts vs 2.6s informational toasts
  {
    withMockEnv(
      { globalKeys: ["document", "setTimeout", "clearTimeout", "requestAnimationFrame"] },
      ({ setGlobal }) => {
        const scheduled = new Map();
        let nextTimerId = 1;
        setGlobal("setTimeout", (fn, ms) => {
          const id = nextTimerId++;
          scheduled.set(id, { fn, ms });
          return id;
        });
        setGlobal("clearTimeout", id => { scheduled.delete(id); });
        setGlobal("requestAnimationFrame", undefined);

        const docListeners = new Map();
        const { doc, docEl, body, make } = createMockDocument({
          elementOptions: { onFocus: node => { doc.activeElement = node; } }
        });
        doc.addEventListener = (type, fn) => {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type).add(fn);
        };
        doc.removeEventListener = (type, fn) => { docListeners.get(type)?.delete(fn); };
        const dispatchKeydown = key => {
          const ev = { key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
          for (const fn of [...(docListeners.get("keydown") || [])]) fn(ev);
          return ev;
        };
        docEl.appendChild(body);
        const triggerBtn = make("button", "triggerBtn");
        body.appendChild(triggerBtn);
        const snack = make("div", "snack", { props: { hidden: true } });
        const snackMsg = make("span", "snackMsg");
        const snackActionBtn = make("button", "snackActionBtn", { props: { hidden: true } });
        const snackCloseBtn = make("button", "snackCloseBtn", { props: { hidden: true } });
        const a11yStatus = make("div", "a11yStatus");
        snack.appendChild(snackMsg);
        snack.appendChild(snackActionBtn);
        snack.appendChild(snackCloseBtn);
        body.appendChild(snack);
        body.appendChild(a11yStatus);
        setGlobal("document", doc);

        try {
          // 1. Interactive toast: persistent (no auto-dismiss timer), shows action & close buttons, announces action cue without stealing focus
          let undone = 0;
          doc.activeElement = triggerBtn;
          toast("تم تصفير عداد التسبيح", { variant: "info", actionLabel: "تراجع", onAction: () => { undone++; } });
          const dismissTimersAfterAction = [...scheduled.values()].filter(t => t.ms !== 20);
          assert(dismissTimersAfterAction.length === 0, "Interactive action toast must not schedule an auto-dismiss timer");
          assert(snack.hidden === false && snackActionBtn.hidden === false && snackCloseBtn.hidden === false, "Interactive action toast must show #snack, #snackActionBtn, and #snackCloseBtn");
          assert(doc.activeElement === triggerBtn, "Opening interactive toast must not steal keyboard focus");
          for (const [id, t] of [...scheduled.entries()]) {
            if (t.ms === 20) { scheduled.delete(id); t.fn(); }
          }
          assert(a11yStatus.textContent.includes("تم تصفير عداد التسبيح") && a11yStatus.textContent.includes("تراجع"), "Interactive toast must announce message and available action button via #a11yStatus");

          // 2. Close button dismisses interactive toast and restores focus
          doc.activeElement = snackCloseBtn;
          snackCloseBtn.onclick();
          assert(snack.hidden === true && snackActionBtn.hidden === true && snackCloseBtn.hidden === true && snackCloseBtn.onclick === null, "#snackCloseBtn must dismiss interactive toast and reset buttons");
          assert(doc.activeElement === triggerBtn, "Dismissing interactive toast via #snackCloseBtn must restore focus to saved trigger");

          // 3. Escape dismisses open interactive toast when no modal is open (and restores focus)
          doc.activeElement = triggerBtn;
          toast("تم حذف العنصر", { variant: "info", actionLabel: "تراجع", onAction: () => { undone++; } });
          doc.activeElement = snackActionBtn;
          const escEv = dispatchKeydown("Escape");
          assert(escEv.defaultPrevented === true && snack.hidden === true && doc.activeElement === triggerBtn, "Escape must dismiss open interactive toast when no modal is open and restore focus");

          // 4. Escape does NOT dismiss interactive toast while a modal dialog is open
          const dlgCloseBtn = make("button", "dlgCloseBtn");
          const dlg = make("dialog", "modalRoot", { props: { open: false, hidden: true }, querySelector: () => dlgCloseBtn });
          dlg.appendChild(dlgCloseBtn);
          body.appendChild(dlg);
          toast("تمت استعادة النسخة", { variant: "success", actionLabel: "تراجع", onAction: () => { undone++; } });
          openNativeDialog(dlg);
          dispatchKeydown("Escape");
          assert(snack.hidden === false, "Escape must not dismiss interactive toast while a top-layer modal dialog is active");
          closeNativeDialog(dlg);
          dismissToast();

          // 5. Non-interactive informational toast hides action/close buttons and auto-dismisses after 2600ms
          scheduled.clear();
          toast("تم الحفظ");
          assert(snack.hidden === false && snackActionBtn.hidden === true && snackCloseBtn.hidden === true, "Informational toast must hide #snackActionBtn and #snackCloseBtn");
          const infoTimer = [...scheduled.values()].find(t => t.ms === 2600);
          assert(Boolean(infoTimer), "Informational toast must schedule 2600ms auto-dismiss timer");
          infoTimer?.fn();
          assert(snack.hidden === true && undone === 0, "Informational toast timer must auto-dismiss #snack");
        } finally {
          dismissToast();
        }
      }
    );
  }

  // WCAG 2.2 SC 2.5.3 (Label in Name): #worshipOptionsToggle must separate .wo-filter-btn-label and #worshipFilterBtnBadge with whitespace
  const toggleFnStart = timesJs.indexOf("function ensureWorshipOptionsToggleBtn()");
  const toggleFnEnd = timesJs.indexOf("function syncWorshipOptionsState()", toggleFnStart);
  assert(toggleFnStart >= 0 && toggleFnEnd > toggleFnStart, "assets/js/pages/times.js must define ensureWorshipOptionsToggleBtn()");
  if (toggleFnStart >= 0 && toggleFnEnd > toggleFnStart) {
    const toggleFnSrc = timesJs.slice(toggleFnStart, toggleFnEnd);
    assert(
      /<span class="wo-filter-btn-label">فلترة<\/span>\s+`/.test(toggleFnSrc) ||
      /createTextNode\(\s*["']\s+["']\s*\)/.test(toggleFnSrc),
      "ensureWorshipOptionsToggleBtn() must separate .wo-filter-btn-label and #worshipFilterBtnBadge with whitespace"
    );

    const makeToggleSandbox = (extra = {}) => ({
      ...extra,
      document: { createTextNode: createMockTextNode },
      el: (tag, attrs = {}, text = "") => Object.assign(createMockElement(tag, attrs.id || ""), text ? { textContent: text } : {}),
      ic: () => "<svg></svg>",
      handleWorshipOptionsToggleClick() {},
      bindModalWarmup() {},
      warmTimesInteractions() {},
      syncWorshipToggleSummary() {}
    });

    // 1. Newly constructed button
    const createdVm = runInVmSandbox(
      `let worshipOptionsToggleEl = null; let worshipFilterBtnBadgeEl = null;\n${toggleFnSrc}\nensureWorshipOptionsToggleBtn();`,
      makeToggleSandbox(),
      { filename: "assets/js/pages/times.js#ensureWorshipOptionsToggleBtn-create" }
    );
    const createdBtn = createdVm.result;
    assert(/<span class="wo-filter-btn-label">فلترة<\/span>\s+$/.test(createdBtn.innerHTML) || (createdBtn.childNodes[0]?.nodeType === 3 && /\s/.test(createdBtn.childNodes[0].nodeValue)), "Newly constructed #worshipOptionsToggle must separate .wo-filter-btn-label and #worshipFilterBtnBadge with whitespace");

    // 2. Adopted/restored snapshot button missing separating whitespace
    const adoptedBtn = createMockElement("button", "worshipOptionsToggle");
    const adoptedLabel = Object.assign(createMockElement("span"), { textContent: "فلترة" });
    const adoptedBadge = Object.assign(createMockElement("span", "worshipFilterBtnBadge"), { textContent: "4" });
    adoptedBtn.appendChild(adoptedLabel);
    adoptedBtn.appendChild(adoptedBadge);
    const adoptedVm = runInVmSandbox(
      `let worshipOptionsToggleEl = __adoptedBtn; let worshipFilterBtnBadgeEl = null;\n${toggleFnSrc}\nensureWorshipOptionsToggleBtn(); ensureWorshipOptionsToggleBtn();`,
      makeToggleSandbox({ __adoptedBtn: adoptedBtn }),
      { filename: "assets/js/pages/times.js#ensureWorshipOptionsToggleBtn-adopt" }
    );
    const prevToBadge = adoptedBadge.previousSibling;
    assert(adoptedVm.result === adoptedBtn && prevToBadge?.nodeType === 3 && /\s/.test(prevToBadge.nodeValue || "") && adoptedBtn.childNodes.length === 3, "Adopted #worshipOptionsToggle must insert a single whitespace text node before #worshipFilterBtnBadge without duplicating on repeat calls");
  }

  return validatorResult(
    "a11y",
    errors,
    `WCAG 2.2 verified (${checkedRatios.join(", ")}, ${scannedFormRules} form rules, ${checkedBorderDecls} HC border decls across ${HC_SCANNED_CSS_FILES.length} CSS, ${HTML_PAGES.length} HTML & ${jsFiles.length} JS files)`
  );
}

// --- Page-Level UX Validator (Calendar, Library, Home Search) ---

function loadAccordionHelpers(calendarJsSource, { queryMap, initialDesktop }) {
  const startIdx = calendarJsSource.indexOf("/* Search Accordions");
  const endIdx = calendarJsSource.indexOf("/* Search Act Types");
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error("Could not locate Search Accordions helpers in assets/js/pages/calendar.js");
  }
  const snippet = calendarJsSource.slice(startIdx, endIdx);
  const mq = createMockMatchMedia(initialDesktop);
  const mockWindow = {
    innerWidth: mq.mql.matches ? 1280 : 390,
    matchMedia: mq.matchMedia
  };
  const sandbox = {
    window: mockWindow,
    $: sel => queryMap.get(sel) || null,
    createDismissibleDropdown
  };
  runInVmSandbox(
    `${snippet}\nthis.__exports = { initSearchAccordions, applySearchAccordionState, syncSearchAccordionsToViewport, searchAccordionState };`,
    sandbox,
    "assets/js/pages/calendar.js#search-accordions"
  );
  return {
    ...sandbox.__exports,
    fireViewportChange(nextDesktop) {
      mockWindow.innerWidth = Boolean(nextDesktop) ? 1280 : 390;
      mq.dispatchChange(nextDesktop);
    },
    listenerCount: () => mq.listenerCount()
  };
}

async function validateCalendarUx() {
  const { errors, assert, jsonEq } = createAssert();

  let fetchCalls = 0;
  await withMockEnv(
    {
      presets: ["browserTimers", "worship"],
      globalKeys: ["HTMLElement", "fetch", "setInterval", "clearInterval"],
      state: ["progress"]
    },
    async ({ setGlobal }) => {
    await import("../../assets/js/pages/times.js");
    await import("../../assets/js/imsakiyah-modal.js");
    const timerScheduler = createFakeTimerScheduler({
      fallbackClearTimeout: clearTimeout,
      fallbackClearInterval: clearInterval
    });
    setGlobal("setTimeout", timerScheduler.setTimeout);
    setGlobal("clearTimeout", timerScheduler.clearTimeout);
    setGlobal("setInterval", timerScheduler.setInterval);
    setGlobal("clearInterval", timerScheduler.clearInterval);
    const ls = createMockStorage();
    setGlobal("localStorage", ls);
    const { doc, byId, make } = createMockDocument({
        page: "times",
        presets: ["modal", "snack", "hijri"],
        elements: [
          ["appBar", "header"], ["monthlyTimetableBtn", "button"], ["dailySummaryBar", "div"], ["dailyProgressCount", "span"],
          ["stickyClockBar", "div"], ["stickyClockMainBtn", "button"], ["stickyClockIcon", "svg"], ["stickyClockLabel", "span"],
          ["stickyClockName", "span"], ["stickyClockCd", "span"], ["heroClockWrap", "div"], ["dailyUntimedWrap", "div"],
          ["worshipOptionsDisclosure", "div"], ["worshipOptionsPanel", "div"], ["timerFilterBar", "div"], ["worshipSections", "div"]
        ]
      });
    
      const heroChildIds = [
        ["locationPillBtn", "button"], ["locationPillText", "span"], ["qiblaBtn", "button"], ["bigClockCard", "button"],
        ["miniClockBtn", "button"], ["bigClockIcon", "svg"], ["bigClockLabel", "span"], ["bigClockName", "span"],
        ["bigClockCd", "div"], ["miniClockIcon", "svg"], ["miniClockText", "span"], ["miniClockCd", "span"]
      ];
      const heroWrap = byId.get("heroClockWrap");
      const heroMap = new Map();
      for (const [id, tag] of heroChildIds) {
        const ch = make(tag, id);
        heroMap.set(id, ch);
      }
      const origHeroQs = heroWrap.querySelector.bind(heroWrap);
      heroWrap.querySelector = sel => {
        if (typeof sel === "string" && sel.startsWith("#")) {
          const hit = heroMap.get(sel.slice(1));
          if (hit) return hit;
        }
        return origHeroQs(sel);
      };
      const origHeroContains = heroWrap.contains.bind(heroWrap);
      heroWrap.contains = node => (node && heroMap.has(node.id)) || origHeroContains(node);
    setGlobal("document", doc);
    if (typeof HTMLElement === "undefined") {
      setGlobal("HTMLElement", class HTMLElement {});
    }
    setGlobal("window", createMockEventTarget({
      innerWidth: 1280,
      location: { href: "https://amli.local/index.html", search: "" },
      print() {}
    }));
    setGlobal("fetch", async () => {
      fetchCalls++;
      throw new Error("Network fetch must not be invoked during day stepping or monthly timetable computation");
    });

    applyCityState(CITY_PRESETS.amara, { source: "manual", calcSettings: "default", locationExtra: { name: "العمارة", label: "العمارة" } });
    state.hijri = computeAutoHijriDate(new Date(), 0, "Asia/Baghdad");
    state.progress = {};

    fetchCalls = 0;

    assert(typeof computeMonthlyTimetable === "function", "computeMonthlyTimetable must be exported from imsakiyah-modal.js");
    assert(typeof coreHooks.renderWorshipTimes === "function", "coreHooks.renderWorshipTimes must be registered");
    assert(typeof coreHooks.tickWorshipClock === "function", "coreHooks.tickWorshipClock must be registered");
    assert(typeof openStationModal === "function", "openStationModal must be exported from times-interactions.js");

    // 0. Round 74 cold-boot race regression: early tickWorshipClock before deferredSectionTimerId must NOT orphan summary bar, untimed shelf, markFirstPaintReady, or syncSw alert sync
    await withPatched(globalThis, { process: undefined }, () =>
      withPatched(coreHooks, { renderWorshipTimes: coreHooks.renderWorshipTimes, tickWorshipClock: coreHooks.tickWorshipClock, markFirstPaintReady: coreHooks.markFirstPaintReady }, () =>
        withPatched(lazyHooks, { runForegroundAlertCycle: lazyHooks.runForegroundAlertCycle }, async () => {
          let markFirstPaintReadyCalls = 0, syncSwAlertCalls = 0;
          const [sectionsEl, summaryBarEl, progressCountEl, untimedWrapEl] = ["worshipSections", "dailySummaryBar", "dailyProgressCount", "dailyUntimedWrap"].map(id => byId.get(id));
          await import("../../assets/js/pages/times.js?coldboot-race=1");
          coreHooks.markFirstPaintReady = () => { markFirstPaintReadyCalls++; };
          lazyHooks.runForegroundAlertCycle = (_now, _stations, opts = {}) => { if (opts?.syncSw) syncSwAlertCalls++; };
          sectionsEl.innerHTML = "";
          summaryBarEl.innerHTML = "";
          summaryBarEl.removeAttribute("aria-label");
          progressCountEl.textContent = "";
          untimedWrapEl.innerHTML = "";
          untimedWrapEl.hidden = true;
          coreHooks.renderWorshipTimes();
          coreHooks.tickWorshipClock();
          for (let pass = 0; pass < 8 && timerScheduler.timers.size > 0; pass++) timerScheduler.flushUpTo(0);
          assert(Boolean((progressCountEl.textContent || "").trim()), "Cold-boot race: #dailyProgressCount must be populated after flushing timers");
          assert(Boolean(summaryBarEl.getAttribute("aria-label")), "Cold-boot race: #dailySummaryBar aria-label must be populated after flushing timers");
          assert(!untimedWrapEl.hidden && Boolean(untimedWrapEl.querySelector(".anytime-shelf")), "Cold-boot race: #dailyUntimedWrap must mount .anytime-shelf after flushing timers");
          assert(markFirstPaintReadyCalls >= 1, `Cold-boot race: markFirstPaintReady must run at least once (got ${markFirstPaintReadyCalls})`);
          assert(syncSwAlertCalls >= 1, `Cold-boot race: foreground alert sync (syncSw) must run at least once (got ${syncSwAlertCalls})`);

          const getMountedModes = () => [...sectionsEl.querySelectorAll(".two-col-grid[data-section-mode]")].map(n => n.dataset?.sectionMode);
          const baselineModes = getMountedModes();
          const baselineCardCount = sectionsEl.querySelectorAll(".w-card-wrap").length;
          const resetSectionsDom = () => {
            sectionsEl.innerHTML = "";
            summaryBarEl.innerHTML = "";
            summaryBarEl._lastSummaryKey = "";
            summaryBarEl.removeAttribute("aria-label");
            progressCountEl.textContent = "";
            untimedWrapEl.innerHTML = "";
            untimedWrapEl.hidden = true;
          };

          // 0b. Round 87 warm-render race regression: after firstCardPaintDone=true, tickWorshipClock during warm renderWorshipTimes must yield so syncSw alert sync & refreshMonthlyTimetableIfOpen survive
          const modalRootEl = byId.get("modalRoot");
          const prevActiveModal = state.activeModal;
          const prevModalHidden = modalRootEl ? modalRootEl.hidden : true;
          await withPatched(lazyHooks, { renderMonthlyTimetableBody: lazyHooks.renderMonthlyTimetableBody }, async () => {
            let warmSyncSwCalls = 0, warmMonthlyRefreshCalls = 0;
            lazyHooks.runForegroundAlertCycle = (_now, _stations, opts = {}) => { if (opts?.syncSw) warmSyncSwCalls++; };
            lazyHooks.renderMonthlyTimetableBody = () => { warmMonthlyRefreshCalls++; };
            state.activeModal = { isMonthlyTimetable: true };
            if (modalRootEl) modalRootEl.hidden = false;
            try {
              coreHooks.renderWorshipTimes();
              coreHooks.tickWorshipClock();
              for (let pass = 0; pass < 8 && timerScheduler.timers.size > 0; pass++) timerScheduler.flushUpTo(0);
              assert(warmSyncSwCalls >= 1, `Warm-render race: foreground alert sync (syncSw) must run at least once (got ${warmSyncSwCalls})`);
              assert(warmMonthlyRefreshCalls >= 1, `Warm-render race: refreshMonthlyTimetableIfOpen must run at least once (got ${warmMonthlyRefreshCalls})`);
            } finally {
              state.activeModal = prevActiveModal;
              if (modalRootEl) modalRootEl.hidden = prevModalHidden;
            }
          });

          // 0c. Round 93 pagehide -> bfcache pageshow interruption after batch 1 must recover all sections, summary, anytime shelf, first-paint hook, and syncSw alert sync
          {
            let bfFirstPaintCalls = 0, bfSyncSwCalls = 0;
            coreHooks.markFirstPaintReady = () => { bfFirstPaintCalls++; };
            lazyHooks.runForegroundAlertCycle = (_now, _stations, opts = {}) => { if (opts?.syncSw) bfSyncSwCalls++; };
            resetSectionsDom();
            coreHooks.renderWorshipTimes();
            timerScheduler.flushUpTo(0);
            globalThis.window.dispatch("pagehide", { persisted: true });
            globalThis.window.dispatch("pageshow", { persisted: true });
            for (let pass = 0; pass < 16 && timerScheduler.timers.size > 0; pass++) timerScheduler.flushUpTo(0);
            const bfModes = getMountedModes();
            assert(JSON.stringify(bfModes) === JSON.stringify(baselineModes), `bfcache recovery: mounted sections must match baseline ${JSON.stringify(baselineModes)} (got ${JSON.stringify(bfModes)})`);
            assert(sectionsEl.querySelectorAll(".w-card-wrap").length === baselineCardCount, `bfcache recovery: all ${baselineCardCount} cards must mount (got ${sectionsEl.querySelectorAll(".w-card-wrap").length})`);
            assert(Boolean((progressCountEl.textContent || "").trim()), "bfcache recovery: #dailyProgressCount must be populated");
            assert(!untimedWrapEl.hidden && Boolean(untimedWrapEl.querySelector(".anytime-shelf")), "bfcache recovery: .anytime-shelf must be populated");
            assert(bfFirstPaintCalls >= 1, `bfcache recovery: markFirstPaintReady must run at least once (got ${bfFirstPaintCalls})`);
            assert(bfSyncSwCalls >= 1, `bfcache recovery: runForegroundAlertCycle(syncSw: true) must run at least once (got ${bfSyncSwCalls})`);
          }

          // 0d. Round 93 overlapping renderWorshipTimes after batch 1 must mount all sections and invoke markFirstPaintReady
          {
            let overlapFirstPaintCalls = 0;
            coreHooks.markFirstPaintReady = () => { overlapFirstPaintCalls++; };
            resetSectionsDom();
            coreHooks.renderWorshipTimes();
            timerScheduler.flushUpTo(0);
            coreHooks.renderWorshipTimes();
            for (let pass = 0; pass < 16 && timerScheduler.timers.size > 0; pass++) timerScheduler.flushUpTo(0);
            const overlapModes = getMountedModes();
            assert(JSON.stringify(overlapModes) === JSON.stringify(baselineModes), `Overlapping render: mounted sections must match baseline ${JSON.stringify(baselineModes)} (got ${JSON.stringify(overlapModes)})`);
            assert(sectionsEl.querySelectorAll(".w-card-wrap").length === baselineCardCount, `Overlapping render: all ${baselineCardCount} cards must mount (got ${sectionsEl.querySelectorAll(".w-card-wrap").length})`);
            assert(Boolean((progressCountEl.textContent || "").trim()), "Overlapping render: #dailyProgressCount must be populated");
            assert(!untimedWrapEl.hidden && Boolean(untimedWrapEl.querySelector(".anytime-shelf")), "Overlapping render: .anytime-shelf must be populated");
            assert(overlapFirstPaintCalls >= 1, `Overlapping render: markFirstPaintReady must run at least once (got ${overlapFirstPaintCalls})`);
          }

          // 0e. Round 93 steady-state tickWorshipClock fast-path after full completion must skip DOM re-rendering
          {
            let domMutated = false;
            const origReplace = sectionsEl.replaceChildren;
            const origAppend = sectionsEl.appendChild;
            sectionsEl.replaceChildren = function (...args) { domMutated = true; return origReplace.apply(this, args); };
            sectionsEl.appendChild = function (...args) { domMutated = true; return origAppend.apply(this, args); };
            try {
              const timersBefore = timerScheduler.timers.size;
              coreHooks.tickWorshipClock();
              assert(!domMutated && timerScheduler.timers.size === timersBefore, `Steady-state tickWorshipClock must hit sectionsFastGuard without DOM re-render (domMutated=${domMutated}, timers=${timerScheduler.timers.size})`);
            } finally {
              sectionsEl.replaceChildren = origReplace;
              sectionsEl.appendChild = origAppend;
            }
          }
        })
      )
    );
    fetchCalls = 0;

    // 1. Initial live render & modal-only completion + HH:MM:SS time badges
    coreHooks.renderWorshipTimes();
    const liveSubhBefore = state.stations.find(s => s.id === "subh");
    assert(Boolean(liveSubhBefore && liveSubhBefore.time), "Live stations must include subh prayer");
    const liveSubhKeyBefore = liveSubhBefore && liveSubhBefore.time
      ? TzDate.getCivilDateKey(liveSubhBefore.time, "Asia/Baghdad")
      : "";
    const liveSubhMsBefore = liveSubhBefore && liveSubhBefore.time ? liveSubhBefore.time.getTime() : NaN;

    for (let i = 0; i < 3; i++) {
      coreHooks.tickWorshipClock();
    }
    const liveSubhAfterTick = state.stations.find(s => s.id === "subh");
    assert(liveSubhAfterTick && TzDate.getCivilDateKey(liveSubhAfterTick.time, "Asia/Baghdad") === liveSubhKeyBefore && liveSubhAfterTick.time.getTime() === liveSubhMsBefore, "state.stations must remain anchored to real today across tickWorshipClock cycles");

    const liveChecks = byId.get("worshipSections").querySelectorAll(".card-check-btn");
    assert(liveChecks.length === 0, "Live worship cards must keep completion inside modal only (0 outer .card-check-btn)");
    const liveWraps = byId.get("worshipSections").querySelectorAll(".w-card-wrap");
    assert(liveWraps.length > 0, "Live mode must render prayer cards");
    const liveBadges = byId.get("worshipSections").querySelectorAll(".w-time-badge");
    const badgeHasSeconds = b => {
      const txt = [b.textContent || "", ...(b.children || []).map(c => c.nodeValue || c.textContent || "")].join(" ");
      return /\d{1,2}:\d{2}:\d{2}/.test(txt);
    };
    assert(liveBadges.length > 0 && liveBadges.every(badgeHasSeconds), "Worship card time badges must display time with seconds (HH:MM:SS)");

    // 6. DST-safe date shifting via PrayerTiming.shiftCalendarDate
    const preDst = TzDate.civilDateToZonedNoon({ year: 2026, month: 3, day: 7 }, "America/New_York");
    const postDst = PrayerTiming.shiftCalendarDate(preDst, 1, "America/New_York");
    const postDstCivil = TzDate.getCivilDate(postDst, "America/New_York");
    assert(postDstCivil.year === 2026 && postDstCivil.month === 3 && postDstCivil.day === 8, `DST shiftCalendarDate expected 2026-03-08, got ${postDstCivil.key}`);

    // 7. Monthly Imsakiyah 29/30-day computation, performance (<250ms), 0 network calls
    const baseRamadanArgs = { year: 1448, month: 9, coords: state.coords, calcSettings: state.calcSettings, timeZone: "Asia/Baghdad", todayHijri: { year: 1448, month: 9, day: 15 } };
    const t0 = performance.now();
    const ramadanTable = computeMonthlyTimetable(baseRamadanArgs);
    const elapsedMs = performance.now() - t0;

    assert(ramadanTable.daysCount === 29 || ramadanTable.daysCount === 30, `Ramadan daysCount must be 29 or 30 (got ${ramadanTable.daysCount})`);
    assert(ramadanTable.rows.length === ramadanTable.daysCount, "Ramadan rows length must match daysCount");
    assert(ramadanTable.rows[0].imsakText === undefined && ramadanTable.rows[0].shuruqText === undefined && ramadanTable.rows[0].midnightText === undefined, "computeMonthlyTimetable must defer fmtTime() until columns are requested");
    assert(elapsedMs < 250, `Monthly timetable computation took too long (${elapsedMs.toFixed(1)}ms)`);

    // 7b. تغيير اليوم الهجري (إزاحة الهجري) يحرّك تواريخ الإمساكية ومواعيد الإمساك/الإفطار ولا تبقى قيم قديمة
    {
      const shiftBase = computeMonthlyTimetable({ ...baseRamadanArgs, hijriOffset: 0 });
      const shiftPlus = computeMonthlyTimetable({ ...baseRamadanArgs, hijriOffset: 1 });
      assert(shiftPlus.rows[0].civil.key !== shiftBase.rows[0].civil.key, "Hijri offset +1 must move 1 Ramadan to the previous Gregorian day");
      assert(new Date(shiftPlus.rows[0].imsak).getTime() !== new Date(shiftBase.rows[0].imsak).getTime(), "Hijri offset change must recompute the imsak time");
      assert(new Date(shiftPlus.rows[0].maghrib).getTime() !== new Date(shiftBase.rows[0].maghrib).getTime(), "Hijri offset change must recompute the iftar (maghrib) time");
      assert(shiftPlus.rows.every(r => r.fasting && r.fasting.type === "obligatory"), "Every Ramadan row must stay obligatory fasting after an offset change");
      assert(shiftPlus.rows.filter(r => r.isToday).length === 1 && shiftPlus.rows.find(r => r.isToday).hijriDay === 15, "The today row must follow todayHijri after an offset change");
    }
    assert(fetchCalls === 0, `Expected 0 network fetch calls, got ${fetchCalls}`);

    let todayRowCount = 0;
    for (const r of ramadanTable.rows) {
      if (r.isToday) todayRowCount++;
      for (const k of ["imsak", "fajr", "sunrise", "dhuhr", "maghrib", "midnight"]) {
        assert(r[k] instanceof Date && !Number.isNaN(r[k].getTime()), `Row ${r.hijriDay} invalid ${k}`);
      }
      assert(r.fajr.getTime() - r.imsak.getTime() === 10 * 60000, `Row ${r.hijriDay} imsak must be 10m before fajr`);
      assert((r.isha ? r.maghrib <= r.isha && r.isha < r.midnight : r.maghrib < r.midnight) && r.midnight < r.imsak && r.imsak < r.fajr && r.fajr < r.sunrise && r.sunrise < r.dhuhr, `Row ${r.hijriDay} times must be ordered (sunset-to-sunset)`);
    }
    assert(todayRowCount === 1, `Expected exactly 1 highlighted today row, got ${todayRowCount}`);

    // 8. Calc settings change updates monthly timetable
    const adjustedSettings = { ...state.calcSettings, adjustments: { ...state.calcSettings.adjustments, fajr: 7 } };
    const adjustedTable = computeMonthlyTimetable({ ...baseRamadanArgs, calcSettings: adjustedSettings });
    const fajrDeltaMin = Math.round((adjustedTable.rows[0].fajr.getTime() - ramadanTable.rows[0].fajr.getTime()) / 60000);
    assert(fajrDeltaMin === 7, `Expected +7m fajr shift after calcSettings adjustment, got ${fajrDeltaMin}m`);

    // 9. Static checks: index.html (calendar stepper removed from home), times.css @media print, Imsakiyah focusability & focus preservation
    runSourceChecks(assert, [
      { file: "index.html", mustExclude: [['id="timesDateNav"', "index.html must not contain removed #timesDateNav calendar section"]] },
      {
        file: "assets/js/imsakiyah-modal.js",
        mustInclude: [
          ["preserveFocusAcrossRender", "assets/js/imsakiyah-modal.js must wrap renderMonthlyTimetableBody dlgBody.innerHTML rebuild in preserveFocusAcrossRender"]
        ],
        mustExclude: [
          ["imsakiyahRamadanBtn", "assets/js/imsakiyah-modal.js must not contain removed #imsakiyahRamadanBtn"]
        ],
        mustMatch: [
          [/preserveFocusAcrossRender\(\s*dlgBody\b/, "assets/js/imsakiyah-modal.js must wrap renderMonthlyTimetableBody dlgBody.innerHTML rebuild in preserveFocusAcrossRender"],
          [/<div\s+class="imsakiyah-table-wrap"\s+tabindex="0"\s+role="region"\s+aria-label="/, 'assets/js/imsakiyah-modal.js .imsakiyah-table-wrap must have tabindex="0", role="region", and localized aria-label']
        ]
      },
      {
        file: "assets/css/base.css",
        mustInclude: [
          ["#appBar", "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar"],
          ["#bottomNav", "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar"]
        ],
        mustMatch: [[/:focus-visible\{[^}]*--focus-ring-width[^}]*--focus-ring-color[^}]*--focus-ring-offset[^}]*--focus-ring-inner/, "base.css must define global :focus-visible using shared --focus-ring-* tokens"]]
      },
      {
        file: "assets/css/times.css",
        mustInclude: [
          ["@media print", "assets/css/times.css missing @media print rules"],
          ["#stickyClockBar", "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar"]
        ]
      },
      {
        file: "assets/css/overlays.css",
        mustMatch: [
          [/\.imsakiyah-table\{[^}]*display\s*:\s*table\b/, "assets/css/overlays.css .imsakiyah-table must use native display:table with table-layout:auto"],
          [/\.imsakiyah-table\{[^}]*table-layout\s*:\s*auto\b/, "assets/css/overlays.css .imsakiyah-table must use native display:table with table-layout:auto"],
          [/\.imsakiyah-fast-badge\{[^}]*max-width\s*:\s*100%/, "assets/css/overlays.css .imsakiyah-fast-badge must set max-width:100% and white-space:normal to prevent horizontal protrusion"],
          [/\.imsakiyah-fast-badge\{[^}]*white-space\s*:\s*normal\b/, "assets/css/overlays.css .imsakiyah-fast-badge must set max-width:100% and white-space:normal to prevent horizontal protrusion"],
          [/\.modal-root\.modal-root--sheet\.modal-root--timetable\s+\.dialog\{[^}]*max-width\s*:[^;}]*\d+(?:\.\d+)?rem/, "assets/css/overlays.css must scope desktop timetable dialog with .modal-root.modal-root--sheet.modal-root--timetable .dialog and a rem-based max-width"]
        ],
        mustNotMatch: [
          [/\.imsakiyah-table-wrap:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/, "overlays.css must not suppress .imsakiyah-table-wrap focus outline"],
          [/\.imsakiyah-fast-badge\{[^}]*white-space\s*:\s*nowrap\b/, "assets/css/overlays.css .imsakiyah-fast-badge must not set white-space:nowrap"]
        ]
      }
    ]);

    // 10b. Runtime focus-preservation check for preserveFocusAcrossRender (same-id retention, fallback, and no focus stealing)
    {
      let activeEl = null;
      const bodyEl = { tagName: "BODY", id: "" };
      const makeBtn = id => {
        const b = { id, isConnected: true, parentNode: null, focusCalls: [], focus(opts) { b.focusCalls.push(opts || null); activeEl = b; } };
        return b;
      };
      let currentBtn = makeBtn("imsakiyahNextMonthBtn");
      const fallbackBtn = makeBtn("dlgCloseBtn");
      const outsideBtn = makeBtn("outsideControl");
      const container = {
        contains: node => node === container || node === currentBtn,
        querySelector: sel => (currentBtn && sel === `#${currentBtn.id}` ? currentBtn : null)
      };
      withMockEnv(
        {
          globals: {
            document: {
              body: bodyEl,
              documentElement: { tagName: "HTML" },
              get activeElement() { return activeEl; },
              getElementById: id => (currentBtn && currentBtn.id === id ? currentBtn : id === "dlgCloseBtn" ? fallbackBtn : null)
            }
          }
        },
        () => {
          const runFocusCase = (startEl, rebuild) => {
            activeEl = startEl;
            preserveFocusAcrossRender(container, rebuild, { getFallbackTarget: () => fallbackBtn });
          };
          // Case A: focused inside container -> replacement with same ID gets focus({ preventScroll: true })
          runFocusCase(currentBtn, () => { currentBtn.isConnected = false; activeEl = bodyEl; currentBtn = makeBtn("imsakiyahNextMonthBtn"); });
          assert(activeEl === currentBtn && activeEl.id === "imsakiyahNextMonthBtn", "preserveFocusAcrossRender must restore focus to replacement #imsakiyahNextMonthBtn after innerHTML rebuild");
          assert(currentBtn.focusCalls.length === 1 && currentBtn.focusCalls[0]?.preventScroll === true, "preserveFocusAcrossRender must call focus({ preventScroll: true })");
          // Case B: focused key removed -> fallback target receives focus
          runFocusCase(currentBtn, () => { currentBtn.isConnected = false; activeEl = bodyEl; currentBtn = makeBtn("otherBtn"); });
          assert(activeEl === fallbackBtn, "preserveFocusAcrossRender must fall back to #dlgCloseBtn when focused key disappears");
          // Case C: focus outside container -> must NOT steal focus
          runFocusCase(outsideBtn, () => { currentBtn = makeBtn("imsakiyahNextMonthBtn"); });
          assert(activeEl === outsideBtn, "preserveFocusAcrossRender must never steal focus when activeElement is outside container");
        }
      );
    }

    // 10c. Incremental Imsakiyah modal refresh updates rows on location/method switch (without removed #imsakiyahMeta)
    {
      const { lazyHooks, DOW_NAMES } = await import("../../assets/js/state.js");
      const imsakiyahMod = await import("../../assets/js/imsakiyah-modal.js");
      const dlgBody = byId.get("dlgBody");
      const sheetIds = [
        ["#imsakiyahMonthLabel", "imsakiyahMonthLabel", "h4"],
        ["#imsakiyahFastLegend", "imsakiyahFastLegend", "div"],
        ["#imsakiyahMinaNote", "imsakiyahMinaNote", "p"],
        ["#imsakiyahTableWrap", "imsakiyahTableWrap", "div"],
        ["#imsakiyahTable", "imsakiyahTable", "table"],
        ["#imsakiyahTable tbody", "", "tbody"]
      ];
      const sheetMap = new Map(sheetIds.map(([sel, id, tag]) => [sel, createMockElement(tag, id)]));
      const tbodyEl = { innerHTML: "" };
      sheetMap.set("#imsakiyahTable tbody", tbodyEl);
      const sheetEl = createMockElement("div", "imsakiyahSheet");
      wireQuerySelector(sheetEl, sheetMap);
      const origDlgQs = dlgBody.querySelector.bind(dlgBody);
      withMockEnv(
        {
          preset: "worship",
          stateKeys: ["activeModal", "cityTimeZone", "showIshaOpt", "showShuruq", "showAsrFadila"],
          cleanup() {
            dlgBody.querySelector = origDlgQs;
          }
        },
        () => {
        wireQuerySelector(dlgBody, { "#imsakiyahSheet": sheetEl }, origDlgQs);
        applyCityState(CITY_PRESETS.amara, { withCityTimeZone: true, calcSettings: { ...DEFAULT_CALC_SETTINGS, method: "Jafari" } });
        state.hijriOffset = 0;
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 8 };
        lazyHooks.renderMonthlyTimetableBody();
        const amarahRows = tbodyEl.innerHTML;

        // Switch location, method, and timezone while modal stays open
        applyCityState(CITY_PRESETS.london, { withCityTimeZone: true, calcSettings: { ...DEFAULT_CALC_SETTINGS, method: "Tehran" } });
        lazyHooks.renderMonthlyTimetableBody();
        assert(tbodyEl.innerHTML !== amarahRows, "Incremental Imsakiyah refresh must update tbody rows when location/method changes");

        // 10e. Merged Date+Weekday column first (weekday + Hijri primary with crescent beside Hijri date, MM/DD numeric Gregorian + inline occasion badge underneath), crescent cue on ALL fasting days
        const parseRowDayLabels = html => {
          const rows = [];
          const trRe = /<tr([^>]*)>[\s\S]*?<th scope="row" class="imsakiyah-date-cell" role="rowheader"><div class="imsakiyah-day-main"><span class="imsakiyah-day-name">([^<]+)<\/span><span class="imsakiyah-date-hijri">([^<]+)([\s\S]*?)<\/span>([\s\S]*?)<\/div><div class="imsakiyah-date-sub"><span class="imsakiyah-date-greg">([^<]+)<\/span>([\s\S]*?)<\/div><\/th>/g;
          let m;
          while ((m = trRe.exec(html)) !== null) {
            rows.push({
              trAttrs: m[1],
              dayLabel: m[2].trim(),
              hijriText: m[3].trim(),
              hijriCueHtml: m[4],
              dayMainRest: m[5],
              gregText: m[6].trim(),
              fastingHtml: m[7]
            });
          }
          return rows;
        };
        const hasDowName = label => DOW_NAMES.some(d => d && label.includes(d));

        // Rajab 1448 AH: has distinctive recommended fasting occasions (including White Days 13-15), weekly-only fasts, and regular days
        applyCityState(CITY_PRESETS.amara, { withCityTimeZone: true, calcSettings: { ...DEFAULT_CALC_SETTINGS, method: "Jafari" } });
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 };
        lazyHooks.renderMonthlyTimetableBody();
        const rajabRows = parseRowDayLabels(tbodyEl.innerHTML);
        assert(rajabRows.length >= 29, `Rajab 1448 AH must render >=29 rows (got ${rajabRows.length})`);
        const occasionRows = rajabRows.filter(r => r.fastingHtml.includes("imsakiyah-fast-badge"));
        const whiteDayRows = rajabRows.filter(r => r.fastingHtml.includes("الأيام البيض"));
        const fastingRows = rajabRows.filter(r => r.trAttrs.includes("is-fasting-"));
        const regularRows = rajabRows.filter(r => !r.trAttrs.includes("is-fasting-"));
        assert(occasionRows.length >= 5, `Rajab 1448 AH must include >=5 fasting occasion rows (got ${occasionRows.length})`);
        assert(whiteDayRows.length === 3, `Rajab 1448 AH must include 3 White Days rows (got ${whiteDayRows.length})`);
        assert(fastingRows.length > occasionRows.length, `Rajab 1448 AH must include both occasion and weekly fasting rows`);
        assert(regularRows.length >= 10, `Rajab 1448 AH must include regular rows (got ${regularRows.length})`);
        for (const r of rajabRows) {
          assert(hasDowName(r.dayLabel), `Every Rajab row (including White Days and occasion rows) must display Arabic weekday name (got "${r.dayLabel}")`);
          assert(/^\d+\s+رجب$/.test(r.hijriText), `Date column must show Hijri date as primary (got "${r.hijriText}")`);
          assert(/^(?:0[1-9]|1[0-2])\/(?:0[1-9]|[12]\d|3[01])$/.test(r.gregText), `Date column must show MM/DD numeric-only Gregorian date underneath without month names (got "${r.gregText}")`);
        }
        for (const r of fastingRows) {
          assert(r.hijriCueHtml.includes("imsakiyah-fast-cue"), `Every Rajab fasting row (including occasion rows) must render crescent cue directly beside Hijri date (day ${r.hijriText})`);
        }
        for (const r of regularRows) {
          assert(!r.hijriCueHtml.includes("imsakiyah-fast-cue") && !r.dayMainRest.includes("imsakiyah-fast-cue"), `Regular non-fasting Rajab row must not render crescent cue (day ${r.hijriText})`);
        }

        // Ramadan 1448 AH: all rows are obligatory fasting and must keep weekday names + crescent cue beside Hijri date
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 };
        lazyHooks.renderMonthlyTimetableBody();
        const ramadanRows = parseRowDayLabels(tbodyEl.innerHTML);
        assert(ramadanRows.length >= 29, `Ramadan 1448 AH must render >=29 rows (got ${ramadanRows.length})`);
        for (const r of ramadanRows) {
          assert(r.trAttrs.includes("is-fasting-obligatory") && r.hijriCueHtml.includes("imsakiyah-fast-cue") && hasDowName(r.dayLabel) && /^\d+\s+رمضان$/.test(r.hijriText) && /^(?:0[1-9]|1[0-2])\/(?:0[1-9]|[12]\d|3[01])$/.test(r.gregText), `Ramadan obligatory row must preserve weekday name, crescent cue beside Hijri date, and MM-DD Gregorian date cell (got "${r.dayLabel}", "${r.hijriText}", "${r.gregText}")`);
        }

        // 10f. Pre-allocated hidden Imsakiyah row badge/cue slots + lazy fasting cue SVG cloning: regular rows keep slots hidden with no SVG child until shown, and month switches reuse slots in place
        const domTbody = createMockElement("tbody");
        sheetMap.set("#imsakiyahTable tbody", domTbody);
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 }; // Rajab
        lazyHooks.renderMonthlyTimetableBody();
        assert(domTbody.children.length >= 29, `DOM Rajab tbody must mount >=29 rows (got ${domTbody.children.length})`);
        const domRegularRow = domTbody.children.find(tr => !tr.getAttribute("data-fasting") && !tr.classList.contains("is-today"));
        assert(Boolean(domRegularRow && domRegularRow._imsakiyahSlots && domRegularRow._imsakiyahSlots.cueEl?.hidden === true && !domRegularRow._imsakiyahSlots.cueEl.firstElementChild && domRegularRow._imsakiyahSlots.srFastEl?.hidden === true && domRegularRow._imsakiyahSlots.todayBadgeEl?.hidden === true && domRegularRow._imsakiyahSlots.fastBadgeEl?.hidden === true), "Regular Imsakiyah rows must pre-allocate hidden cueEl/srFastEl/todayBadgeEl/fastBadgeEl slots and lazily omit fasting cue SVG until shown");
        const domOccasionRow = domTbody.children.find(tr => tr._imsakiyahSlots?.fastBadgeEl && !tr._imsakiyahSlots.fastBadgeEl.hidden);
        assert(Boolean(domOccasionRow && domOccasionRow._imsakiyahSlots.fastBadgeEl.parentNode === domOccasionRow._imsakiyahSlots.dateSubEl && domOccasionRow._imsakiyahSlots.cueEl && !domOccasionRow._imsakiyahSlots.cueEl.hidden && domOccasionRow._imsakiyahSlots.cueEl.firstElementChild && domOccasionRow._imsakiyahSlots.cueEl.parentNode === domOccasionRow._imsakiyahSlots.hijriDateEl), "Rajab DOM occasion rows must unhide fastBadgeEl inside dateSubEl beside Gregorian date and lazily clone crescent SVG inside hijriDateEl cueEl");
        const preSwitchSlotRefs = domTbody.children.slice(0, 29).map(tr => ({
          cueEl: tr._imsakiyahSlots.cueEl, srFastEl: tr._imsakiyahSlots.srFastEl, todayBadgeEl: tr._imsakiyahSlots.todayBadgeEl, fastBadgeEl: tr._imsakiyahSlots.fastBadgeEl
        }));
        const preSwitchOccasionSvg = domOccasionRow._imsakiyahSlots.cueEl.firstElementChild;
        // Switch to Ramadan (obligatory fasting: crescent cue unhidden on all rows, missing SVGs cloned lazily, existing SVGs reused, occasion badges hidden in place)
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 };
        lazyHooks.renderMonthlyTimetableBody();
        assert(domTbody.children.every(tr => tr._imsakiyahSlots && tr._imsakiyahSlots.cueEl?.hidden === false && Boolean(tr._imsakiyahSlots.cueEl.firstElementChild) && tr._imsakiyahSlots.srFastEl?.hidden === false && tr._imsakiyahSlots.cueEl.parentNode === tr._imsakiyahSlots.hijriDateEl && tr._imsakiyahSlots.fastBadgeEl?.hidden === true), "Switching to Ramadan must unhide crescent cueEl/srFastEl with cloned SVG inside hijriDateEl on all obligatory rows and hide Rajab occasion badges in place");
        assert(domOccasionRow._imsakiyahSlots.cueEl.firstElementChild === preSwitchOccasionSvg, "Rows that already cloned a fasting cue SVG must reuse it on subsequent fasting months without re-cloning");
        assert(preSwitchSlotRefs.every((refs, idx) => { const s = domTbody.children[idx]?._imsakiyahSlots; return s && s.cueEl === refs.cueEl && s.srFastEl === refs.srFastEl && s.todayBadgeEl === refs.todayBadgeEl && s.fastBadgeEl === refs.fastBadgeEl; }), "Month switch must reuse pre-allocated badge/cue DOM nodes with zero node additions or removals");
        // 10g. Dynamic Imsakiyah columns: Sunrise removed; Isha, Midnight (Night Prayer), Shuruq Prayer, and Asr added in chronological order when enabled
        const baseCols = imsakiyahMod.getActiveImsakiyahTimeColumns({ showIshaOpt: false, showShuruq: false, showAsrFadila: false, timerFilters: { nightPrayer: false } }).map(c => c.key);
        jsonEq(baseCols, ["maghrib", "imsak", "fajr", "dhuhr"], "Base Imsakiyah time columns mismatch");
        const allExtraCols = imsakiyahMod.getActiveImsakiyahTimeColumns({ showIshaOpt: true, showShuruq: true, showAsrFadila: true, timerFilters: { nightPrayer: true } }).map(c => c.key);
        jsonEq(allExtraCols, ["maghrib", "isha", "midnight", "imsak", "fajr", "shuruq", "dhuhr", "asr"], "All-extra Imsakiyah time columns must be in Islamic-day chronological order without regular sunrise");
        const mockColgroup = { innerHTML: "" };
        const mockThead = { innerHTML: "" };
        const tableElMock = sheetMap.get("#imsakiyahTable");
        wireQuerySelector(tableElMock, { colgroup: mockColgroup, thead: mockThead });
        state.showIshaOpt = true;
        state.showShuruq = true;
        state.showAsrFadila = true;
        state.timerFilters = { ...(state.timerFilters || {}), nightPrayer: true };
        lazyHooks.renderMonthlyTimetableBody();
        assert(tableElMock.getAttribute("data-cols") === "9", `Enabling all 4 extra columns must set data-cols="9" (got ${tableElMock.getAttribute("data-cols")})`);
        assert(mockThead.innerHTML.includes(">التاريخ<") && !mockThead.innerHTML.includes("اليوم والتاريخ") && !mockThead.innerHTML.includes(">صلاة الشروق<"), "Imsakiyah header must use التاريخ only and label optional shuruq as الشروق (not صلاة الشروق)");
        assert(mockThead.innerHTML.includes(">العشاء<") && mockThead.innerHTML.includes(">منتصف الليل<") && mockThead.innerHTML.includes(">الشروق<") && mockThead.innerHTML.includes(">العصر<"), "Enabling all 4 toggles must render العشاء, منتصف الليل, الشروق, and العصر headers");
        assert(domTbody.children[0]._imsakiyahSlots.timeCells.length === 8, `Enabling all 4 toggles must rebuild DOM rows with 8 time cells (got ${domTbody.children[0]._imsakiyahSlots.timeCells.length})`);
        state.showIshaOpt = false;
        state.showShuruq = false;
        state.showAsrFadila = false;
        state.timerFilters = { ...(state.timerFilters || {}), nightPrayer: false };
        lazyHooks.renderMonthlyTimetableBody();
        assert(tableElMock.getAttribute("data-cols") === "5" && domTbody.children[0]._imsakiyahSlots.timeCells.length === 4 && !mockThead.innerHTML.includes(">الشروق<"), "Disabling extra toggles must restore 5-column layout (4 time cells + 1 merged date cell) and omit الشروق");

        // 10h. Progressive initial mount, single-pass full-table month-switch patching, shell-first deferred uncached open, and print/beforeprint flush
        {
          const streamTbody = createMockElement("tbody");
          withMockEnv(
            {
              frames: true,
              globals: {
                window: createMockEventTarget({ ...(globalThis.window || {}), print: () => {} })
              },
              cleanup() {
                streamTbody.remove?.();
              }
            },
            ({ frames }) => {
              try {
                dlgBody.appendChild(streamTbody);
                sheetMap.set("#imsakiyahTable tbody", streamTbody);
                // Initial mount into empty tbody: first 8 rows mount synchronously, remaining rows stream in rAF
                state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 };
                lazyHooks.renderMonthlyTimetableBody();
                assert(streamTbody.children.length === 8 && frames.getPendingCount() > 0, `Progressive open must mount 8 rows synchronously and queue remaining rows in rAF (got rows=${streamTbody.children.length}, pending=${frames.getPendingCount()})`);
                assert(typeof streamTbody._cancelBatch === "function" && typeof streamTbody._flushMonthlyRows === "function", "Progressive open must expose active batch cancel and print flush hooks while streaming");

                // Rapid month switch mid-stream cancels previous batch and patches 8 mounted rows synchronously
                state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 }; // Ramadan
                lazyHooks.renderMonthlyTimetableBody();
                assert(streamTbody.children.length === 8 && streamTbody.children.every(tr => tr.classList.contains("is-fasting-obligatory")), `Rapid month switch to Ramadan must cancel Rajab batch and patch first 8 rows synchronously (got rows=${streamTbody.children.length})`);
                frames.flush();
                assert(streamTbody.children.length >= 29 && streamTbody.children.every(tr => tr.classList.contains("is-fasting-obligatory")), `Draining rAF frames must complete all >=29 Ramadan rows (got ${streamTbody.children.length})`);
                assert(streamTbody._cancelBatch === null && streamTbody._flushMonthlyRows === null, "Completing all streamed rows must clear batch cancel and flush hooks");

                // Month switch with full mounted table patches all rows in a single synchronous pass without hiding rows or queueing rAF chunks
                state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 }; // Back to Rajab
                lazyHooks.renderMonthlyTimetableBody();
                assert(frames.getPendingCount() === 0 && streamTbody.children.length >= 29 && streamTbody.children.every(tr => !tr.hidden && tr.classList.contains("is-fasting-obligatory") === false), `Full-table month switch must patch all >=29 rows in a single synchronous pass with zero hidden rows and zero queued rAF frames (pending=${frames.getPendingCount()}, rows=${streamTbody.children.length})`);

                // Mid-stream print flush during cold progressive build synchronously mounts all remaining rows
                streamTbody.replaceChildren();
                state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 }; // Back to Ramadan
                lazyHooks.renderMonthlyTimetableBody();
                assert(frames.getPendingCount() > 0 && streamTbody.children.length === 8 && typeof streamTbody._flushMonthlyRows === "function", "Cold progressive build mid-stream must keep 8 mounted rows and expose _flushMonthlyRows");
                streamTbody._flushMonthlyRows();
                assert(frames.getPendingCount() === 0 && streamTbody.children.length >= 29 && streamTbody.children.every(tr => !tr.hidden && tr.classList.contains("is-fasting-obligatory")), "Print flush mid-stream must synchronously mount and show every row");

                // Shell-first deferred open for an uncached month: defers computation post-paint (rAF + setTimeout(0)), supports synchronous print flush, and keeps cached opens synchronous
                imsakiyahMod.clearMonthlyTimetableCache();
                streamTbody.replaceChildren();
                state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 10 }; // Shawwal (uncached)
                lazyHooks.renderMonthlyTimetableBody({ deferUncached: true });
                assert(streamTbody.children.length === 0 && frames.getPendingCount() === 1 && typeof streamTbody._flushMonthlyRows === "function", `Uncached deferred open must paint shell first with empty tbody and 1 queued rAF (rows=${streamTbody.children.length}, pending=${frames.getPendingCount()})`);
                // Print flush while deferred open is pending must synchronously compute and populate all rows
                streamTbody._flushMonthlyRows();
                assert(frames.getPendingCount() === 0 && streamTbody.children.length >= 29 && streamTbody.children.every(tr => !tr.hidden), `Print flush during pending deferred open must populate all >=29 visible rows synchronously (rows=${streamTbody.children.length}, pending=${frames.getPendingCount()})`);

                // Opening an already-cached month with deferUncached:true stays synchronous (no extra deferred open frame)
                streamTbody.replaceChildren();
                state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 10 }; // Shawwal (now cached)
                lazyHooks.renderMonthlyTimetableBody({ deferUncached: true });
                assert(streamTbody.children.length === 8, `Cached open must render rows synchronously without deferring computation (got rows=${streamTbody.children.length})`);
                frames.flush();
                assert(streamTbody.children.length >= 29 && streamTbody.children.every(tr => !tr.hidden), `Cached open rAF flush must complete all >=29 visible rows (got ${streamTbody.children.length})`);
              } finally {
                frames.clear();
                streamTbody.remove?.();
              }
            }
          );
        }

        // 10i. Warm reopen sheet reuse, IntersectionObserver/beforeprint re-attachment, mid-stream abort invalidation, and clearMonthlyTimetableCache invalidation
        {
          const mockWin = createMockEventTarget({ ...(globalThis.window || {}), print: () => {} });
          let beforePrintAdded = 0;
          let beforePrintRemoved = 0;
          const origWinAdd = mockWin.addEventListener.bind(mockWin);
          const origWinRemove = mockWin.removeEventListener.bind(mockWin);
          mockWin.addEventListener = (type, fn, opts) => {
            if (type === "beforeprint") beforePrintAdded++;
            return origWinAdd(type, fn, opts);
          };
          mockWin.removeEventListener = (type, fn, opts) => {
            if (type === "beforeprint") beforePrintRemoved++;
            return origWinRemove(type, fn, opts);
          };
          let ioCreated = 0;
          let ioDisconnected = 0;
          class MockIO {
            constructor() { ioCreated++; this.observed = []; }
            observe(target) { this.observed.push(target); }
            disconnect() { ioDisconnected++; }
          }
          const buildMockSheet = () => {
            const s = createMockElement("div", "imsakiyahSheet");
            const prevBtn = createMockElement("button", "imsakiyahPrevMonthBtn");
            const nextBtn = createMockElement("button", "imsakiyahNextMonthBtn");
            const printBtn = createMockElement("button", "imsakiyahPrintBtn");
            const monthLabel = createMockElement("h4", "imsakiyahMonthLabel");
            const legend = createMockElement("div", "imsakiyahFastLegend");
            const minaNote = createMockElement("p", "imsakiyahMinaNote");
            const scrollShell = createMockElement("div", "imsakiyahScrollShell");
            const tableWrap = createMockElement("div", "imsakiyahTableWrap");
            const table = createMockElement("table", "imsakiyahTable");
            const lastTh = createMockElement("th", "");
            const tb = createMockElement("tbody", "");
            const map = new Map([
              ["#imsakiyahPrevMonthBtn", prevBtn],
              ["#imsakiyahNextMonthBtn", nextBtn],
              ["#imsakiyahPrintBtn", printBtn],
              ["#imsakiyahMonthLabel", monthLabel],
              ["#imsakiyahFastLegend", legend],
              ["#imsakiyahMinaNote", minaNote],
              ["#imsakiyahScrollShell", scrollShell],
              ["#imsakiyahTableWrap", tableWrap],
              ["#imsakiyahTable", table],
              ["#imsakiyahTable thead th:last-child", lastTh],
              ["#imsakiyahTable tbody", tb]
            ]);
            s.querySelector = sel => map.get(sel) || null;
            tb.parentNode = s;
            s._mockTbody = tb;
            s._mockNextBtn = nextBtn;
            return s;
          };
          let createdSheets = 0;
          const origInnerHtmlDesc = Object.getOwnPropertyDescriptor(dlgBody, "innerHTML");
          const origDocQs = document.querySelector.bind(document);
          const origDocById = document.getElementById.bind(document);
          withMockEnv(
            {
              frames: true,
              globals: {
                IntersectionObserver: MockIO,
                window: mockWin
              }
            },
            ({ frames }) => {
              try {
                let rawHtml = "";
                Object.defineProperty(dlgBody, "innerHTML", {
                  configurable: true,
                  get() { return rawHtml; },
                  set(val) {
                    rawHtml = String(val || "");
                    dlgBody.replaceChildren();
                    if (rawHtml.includes('id="imsakiyahSheet"')) {
                      createdSheets++;
                      dlgBody.appendChild(buildMockSheet());
                    }
                  }
                });
                const findInDlg = sel => {
                  const mounted = dlgBody.children.find(ch => ch.id === "imsakiyahSheet") || null;
                  if (sel === "#imsakiyahSheet") return mounted;
                  return mounted ? mounted.querySelector(sel) : null;
                };
                dlgBody.querySelector = sel => findInDlg(sel);
                document.querySelector = sel => {
                  if (sel === "#imsakiyahSheet" || sel.startsWith("#imsakiyah")) return findInDlg(sel);
                  return origDocQs(sel);
                };
                document.getElementById = id => {
                  if (id === "imsakiyahSheet" || id.startsWith("imsakiyah")) return findInDlg(`#${id}`);
                  return origDocById(id);
                };

                imsakiyahMod.clearMonthlyTimetableCache();
                // 1) Cold open + drain to completion
                imsakiyahMod.openMonthlyTimetableModal({ year: 1448, month: 7 });
                // Deferred uncached open -> flush rAF + timer by calling _flushMonthlyRows
                const firstSheet = findInDlg("#imsakiyahSheet");
                assert(Boolean(firstSheet) && createdSheets === 1, "Cold open must mount initial #imsakiyahSheet");
                firstSheet._mockTbody._flushMonthlyRows?.();
                frames.flush();
                const firstRow0 = firstSheet._mockTbody.children[0];
                assert(firstSheet._mockTbody.children.length >= 29 && Boolean(firstRow0), "Cold open flush must mount >=29 rows");

                // 2) Close modal -> detaches sheet without clearing rows; overwrite dlgBody (simulating another modal)
                closeModal({ restoreFocus: false });
                assert(findInDlg("#imsakiyahSheet") === null && firstSheet._mockTbody.children.length >= 29, "Closing Imsakiyah modal must detach #imsakiyahSheet without clearing tbody rows");
                assert(ioDisconnected >= 1 && beforePrintRemoved >= 1, "Closing Imsakiyah modal must disconnect IntersectionObserver and remove beforeprint listener");
                dlgBody.innerHTML = `<div id="otherModalContent">other</div>`;

                // 3) Warm reopen for same month -> re-attaches exact same sheet & rows with 0 new sheet builds and rebinds IO + beforeprint + buttons
                const ioBeforeReopen = ioCreated;
                const bpBeforeReopen = beforePrintAdded;
                imsakiyahMod.openMonthlyTimetableModal({ year: 1448, month: 7 });
                const reopenedSheet = findInDlg("#imsakiyahSheet");
                assert(reopenedSheet === firstSheet && createdSheets === 1 && reopenedSheet._mockTbody.children[0] === firstRow0 && !reopenedSheet._mockTbody._cancelBatch && !reopenedSheet._mockTbody._flushMonthlyRows, `Warm reopen with matching render key must reuse detached #imsakiyahSheet and row nodes without rebuilding or queueing row batches (sameSheet=${reopenedSheet === firstSheet}, created=${createdSheets}, sameRow=${reopenedSheet?._mockTbody?.children?.[0] === firstRow0})`);
                assert(ioCreated > ioBeforeReopen && beforePrintAdded > bpBeforeReopen && typeof reopenedSheet._mockNextBtn.onclick === "function", "Warm reopen must re-attach IntersectionObserver, beforeprint listener, and navigation handlers");

                // 4) Mid-stream abort invalidates retained render key so next open completes all rows
                closeModal({ restoreFocus: false });
                imsakiyahMod.clearMonthlyTimetableCache();
                // Pre-populate cache for Rajab so reopen enters progressive streaming synchronously
                imsakiyahMod.computeMonthlyTimetable({ year: 1448, month: 7 });
                imsakiyahMod.openMonthlyTimetableModal({ year: 1448, month: 7 });
                const partialSheet = findInDlg("#imsakiyahSheet");
                assert(partialSheet._mockTbody.children.length === 8 && frames.getPendingCount() > 0, "Cold cached open must mount 8 rows before streaming remaining rows");
                closeModal({ restoreFocus: false });
                imsakiyahMod.openMonthlyTimetableModal({ year: 1448, month: 7 });
                frames.flush();
                assert(findInDlg("#imsakiyahSheet") === partialSheet && partialSheet._mockTbody.children.length >= 29, `Closing mid-stream must invalidate retained render key so next open finishes all >=29 rows (sameSheet=${findInDlg("#imsakiyahSheet") === partialSheet}, rows=${partialSheet._mockTbody.children.length})`);

                // 5) clearMonthlyTimetableCache() invalidates retained sheet so next open creates a fresh sheet
                closeModal({ restoreFocus: false });
                const sheetsBeforeClear = createdSheets;
                imsakiyahMod.clearMonthlyTimetableCache();
                imsakiyahMod.computeMonthlyTimetable({ year: 1448, month: 7 });
                imsakiyahMod.openMonthlyTimetableModal({ year: 1448, month: 7 });
                frames.flush();
                assert(createdSheets === sheetsBeforeClear + 1 && findInDlg("#imsakiyahSheet") !== partialSheet, "clearMonthlyTimetableCache() must discard retained #imsakiyahSheet so next open builds a fresh sheet");
                closeModal({ restoreFocus: false });
              } finally {
                frames.clear();
                if (origInnerHtmlDesc) Object.defineProperty(dlgBody, "innerHTML", origInnerHtmlDesc);
                else delete dlgBody.innerHTML;
                document.querySelector = origDocQs;
                document.getElementById = origDocById;
                dlgBody.querySelector = sel => (sel === "#imsakiyahSheet" ? sheetEl : origDlgQs(sel));
                imsakiyahMod.clearMonthlyTimetableCache();
              }
            }
          );
        }
        sheetMap.set("#imsakiyahTable tbody", tbodyEl);
        }
      );
    }

    }
  );

  // Part 2: Calendar search page rules, removed widgets & responsive search accordions
  {
  const calendarHtml = readText("calendar.html");
  const calendarCss = readText("assets/css/calendar.css");
  const calendarJs = readText("assets/js/pages/calendar.js");

  // 1–4. Strict user preferences, removed widgets, DOM order & CSS rules
  assert(!existsSync(repoPath("search.html")), "Must NOT split out a separate search.html page");
  const removedIds = [
    "openCatsBtn", "catModalRoot", "catModalDialog", "filterTypeList", "mobileCatList",
    "filterResetBtn", "filterApplyBtn", "bodySearchToggle", "bodySearchStatus",
    "hijriConverterCard", "upcomingOccasionsCard", "upcomingOccExportIcsBtn",
    "tab-calendar", "calGrid", "dayOccList", "calendarJumpBtn", "calendarBackToSearchBtn"
  ];
  runSourceChecks(assert, [
    {
      file: "calendar.html",
      mustInclude: [
        ["<title>إعمالي — بحث</title>", "calendar.html must keep title 'إعمالي — بحث'"],
        ['id="searchAllActsLabel">جميع الأعمال</span>', "calendar.html must keep 'جميع الأعمال' section heading"],
        ['id="searchActsToggle"', "calendar.html must render accessible 'الأعمال' accordion toggle and panel"],
        ['aria-controls="searchActsPanel"', "calendar.html must render accessible 'الأعمال' accordion toggle and panel"],
        ['<span class="sidebar-cats-title">الأعمال</span>', "calendar.html must render accessible 'الأعمال' accordion toggle and panel"],
        ['id="searchCatsToggle"', "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"],
        ['aria-controls="searchCatsPanel"', "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"],
        ['class="search-cats-dropdown"', "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"],
        ["أصناف", "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"]
      ],
      mustExclude: [
        ...removedIds.map(id => [`id="${id}"`, `calendar.html must NOT include removed #${id}`]),
        ["البحث في النصوص المحفوظة", "calendar.html must NOT render 'البحث في النصوص المحفوظة'"],
        ["محوّل التاريخ الهجري والميلادي", "calendar.html must NOT render Hijri-Gregorian converter"],
        ["المناسبات القادمة", "calendar.html must NOT render 'المناسبات القادمة'"],
        ["search-page-title", "calendar.html must remove the 'بحث' heading/icon above #globalSearchInput"]
      ],
      mustMatch: [[/id="nav-calendar"[^>]*href="\/calendar"[\s\S]*?<span class="bottom-nav-label">بحث<\/span>/, "#nav-calendar must keep href='/calendar' and label 'بحث'"]],
      mustNotMatch: [
        [/class="[^"]*chip-bar[^"]*"|id="searchChipBar"|id="topFilterChips"/i, "calendar.html must NOT add a top multi-chip filter bar"],
        [/<button[^>]*id="searchCatsToggle"[^>]*\baria-haspopup=/i, "calendar.html: #searchCatsToggle must not declare aria-haspopup"]
      ]
    },
    {
      file: "assets/js/pages/calendar.js",
      mustExclude: [
        ["renderCalendar(", "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers"],
        ["openCatModal(", "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers"],
        ["toggleBodyTextSearch(", "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers"]
      ]
    },
    {
      file: "assets/css/calendar.css",
      mustMatch: [
        [/body\[data-page="calendar"\]\s+\.shell-sidebar\{[^}]*order:0/, "calendar.css must keep controls stack at the top on mobile (natural DOM order)"],
        [/body\[data-page="calendar"\]\s+\.shell-main\{[^}]*order:0/, "calendar.css must keep controls stack at the top on mobile (natural DOM order)"],
        [/\.search-accordion-toggle\{[^}]*min-height:48px/, "calendar.css .search-accordion-toggle must enforce >=44px touch target"]
      ]
    }
  ]);

  const headerHtml = calendarHtml.match(/<header[^>]*id="appBar"[\s\S]*?<\/header>/)?.[0] || "";
  assert(!/ic-search|globalSearchBtn|headerSearch/i.test(headerHtml), "Top header must NOT add a Search button");

  const [searchCardStartIdx, searchInputIdx, catsIdx, actsIdx, sidebarCloseIdx, resultsIdx] = [
    'id="searchInputSection"', 'id="globalSearchInput"', 'id="searchCatsSection"',
    'id="searchActsSection"', "</aside>", 'id="globalSearchGrid"'
  ].map(s => calendarHtml.indexOf(s));
  assert(searchCardStartIdx !== -1 && searchCardStartIdx < searchInputIdx && searchInputIdx < catsIdx && catsIdx < actsIdx && actsIdx < sidebarCloseIdx && sidebarCloseIdx < resultsIdx, "calendar.html DOM order must be: Search card (#globalSearchInput + تصنيفات dropdown -> الأعمال) -> results");
  const searchCardSlice = calendarHtml.slice(searchCardStartIdx, sidebarCloseIdx);
  const catsInSlice = searchCardSlice.indexOf('id="searchCatsSection"');
  const actsInSlice = searchCardSlice.indexOf('id="searchActsSection"');
  assert(!searchCardSlice.slice(0, actsInSlice).includes("</section>") && catsInSlice > 0 && actsInSlice > catsInSlice, "calendar.html must nest #searchCatsSection (dropdown) and #searchActsSection INSIDE #searchInputSection");

  const desktopMediaIdx = calendarCss.indexOf("@media (min-width:1024px)");
  assert(desktopMediaIdx !== -1, "assets/css/calendar.css must have @media (min-width:1024px) block");
  const desktopCss = desktopMediaIdx !== -1 ? calendarCss.slice(desktopMediaIdx) : "";
  runSourceChecks(assert, { desktopCss }, [{
    file: "desktopCss",
    mustMatch: [
      [/\.search-facet-panel\s+\.cat-list\{[^}]*max-height:none[^}]*overflow-y:visible/, "calendar.css desktop (>=1024px) .search-facet-panel .cat-list must expand in-flow with max-height:none and overflow-y:visible"],
      [/\.gs-card\{[^}]*min-height:\s*(?:9[2-9]|1\d\d)px/, "calendar.css desktop (>=1024px) .gs-card must be taller/roomier (>=92px) to balance column height with the sidebar"]
    ]
  }]);
  const desktopPageSizeMatch = calendarJs.match(/const\s+GLOBAL_SEARCH_DESKTOP_PAGE_SIZE\s*=\s*(\d+)/);
  assert(Boolean(desktopPageSizeMatch) && Number(desktopPageSizeMatch[1]) >= 32, "calendar.js must define GLOBAL_SEARCH_DESKTOP_PAGE_SIZE >= 32 for desktop جميع الأعمال");

  // 4c. Pre-rendered initial search cards in calendar.html & in-place hydration in calendar.js
  {
    const expectedPrerender = buildCalendarPrerenderData();
    assert(expectedPrerender.shownCount === 16, `calendar.html pre-render must target 16 discoverable deeds (got ${expectedPrerender.shownCount})`);
    const gridMatch = calendarHtml.match(/<div class="two-col-grid gs-grid" id="globalSearchGrid">([\s\S]*?)<\/div>\s*<div class="gs-more-wrap">/);
    assert(Boolean(gridMatch), "calendar.html must contain pre-rendered #globalSearchGrid before .gs-more-wrap");
    const gridInner = gridMatch ? gridMatch[1] : "";
    const cardBtnMatches = [...gridInner.matchAll(/<button\b([^>]*class="[^"]*\bgs-card\b[^"]*"[^>]*)>/g)];
    assert(cardBtnMatches.length === 16, `calendar.html #globalSearchGrid must pre-render 16 .gs-card items (got ${cardBtnMatches.length})`);
    const htmlCardIds = cardBtnMatches.map(m => (m[1].match(/data-deed-id="([^"]+)"/) || [])[1] || "");
    assert(
      htmlCardIds.length === expectedPrerender.initialIds.length && htmlCardIds.every((id, i) => id === expectedPrerender.initialIds[i]),
      "calendar.html pre-rendered .gs-card IDs must match the first 16 discoverable deeds in data/mafatih_index.json"
    );
    assert(!/\bstyle\s*=/i.test(gridInner), "calendar.html pre-rendered search cards must contain zero inline style attributes");
    assert(!/(?:freq-badge|frequency-badge|gs-freq|lib-freq)/i.test(gridInner), "calendar.html pre-rendered search cards must contain zero frequency badges");
    assert(calendarHtml.includes(expectedPrerender.countHtml), "calendar.html #globalSearchCount must match pre-rendered count");
    assert(calendarHtml.includes(expectedPrerender.loadMoreHtml), "calendar.html #globalSearchLoadMoreBtn must match pre-rendered remaining count");

    runSourceChecks(assert, { calendarJs }, [{
      file: "calendarJs",
      mustInclude: [
        ["function bindGlobalSearchGridClick(", "calendar.js must use a delegated click listener on #globalSearchGrid"],
        ["pendingPreHydrationDeedClick", "calendar.js must queue pre-hydration card clicks until catalog data loads"],
        ["function getPrerenderedSearchCardIds(", "calendar.js must detect pre-rendered .gs-card nodes for in-place hydration"]
      ],
      mustMatch: [
        [/if \(!state\.dataLoaded\)\s*\{\s*bindGlobalSearchGridClick\(grid\);\s*if \(!getPrerenderedSearchCardIds\(grid\)\)/, "calendar.js must skip renderDataPending(grid) when pre-rendered cards are present"],
        [/if \(!hasAnyFilter && gsCachedCombined === null && focusIndexOnLoadMoreEnd < 0 && combined\.length > 0\)\s*\{\s*const existingIds = getPrerenderedSearchCardIds\(grid\);/, "calendar.js must hydrate matching pre-rendered .gs-card nodes in place on initial unfiltered render"]
      ],
      mustNotMatch: [
        [/function createGlobalSearchCard\(it\)[\s\S]*?btn\.onclick\s*=/, "calendar.js createGlobalSearchCard must not attach per-card btn.onclick handlers"]
      ]
    }]);
  }

  // 5. Runtime accordion & categories dropdown checks
  const buildAccordionDoc = () => createMockDocument({
    elements: [
      ["searchActsSection", "section"], ["searchActsToggle", "button"], ["searchActsPanel", "div"],
      ["searchCatsSection", "div"], ["searchCatsToggle", "button"], ["searchCatsPanel", "div"]
    ]
  });
  const expectAccState = (byId, prefix, open, msg) => {
    assert(byId.get(`${prefix}Toggle`).getAttribute("aria-expanded") === String(open) && byId.get(`${prefix}Panel`).hidden === !open, msg);
  };

  // 5a. Mobile initial (< 1024px): الأعمال closed, تصنيفات dropdown closed; live resize to >= 1024px opens الأعمال while keeping تصنيفات dropdown closed
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: false });
    harness.initSearchAccordions();
    expectAccState(byId, "searchActs", false, "Mobile (<1024px): 'الأعمال' must be collapsed by default");
    expectAccState(byId, "searchCats", false, "Mobile (<1024px): 'تصنيفات' dropdown must be closed by default");
    assert(harness.listenerCount() === 1, "initSearchAccordions must register a matchMedia(min-width: 1024px) change listener");

    const catsClick = byId.get("searchCatsToggle").listeners.get("click")?.[0];
    assert(typeof catsClick === "function", "#searchCatsToggle must bind a click handler");
    catsClick({ stopPropagation() {} });
    expectAccState(byId, "searchCats", true, "Clicking #searchCatsToggle must open 'تصنيفات' dropdown");
    catsClick({ stopPropagation() {} });
    expectAccState(byId, "searchCats", false, "Clicking #searchCatsToggle again must close 'تصنيفات' dropdown");

    harness.fireViewportChange(true);
    expectAccState(byId, "searchActs", true, "Resize to >=1024px must auto-open untoggled 'الأعمال'");
    harness.fireViewportChange(false);
    expectAccState(byId, "searchActs", false, "Resize to <1024px must auto-close untoggled 'الأعمال'");

    const actsClick = byId.get("searchActsToggle").listeners.get("click")?.[0];
    assert(typeof actsClick === "function", "#searchActsToggle must bind a click handler");
    actsClick();
    expectAccState(byId, "searchActs", true, "Clicking #searchActsToggle must expand 'الأعمال'");
    harness.fireViewportChange(true);
    harness.fireViewportChange(false);
    expectAccState(byId, "searchActs", true, "Manual toggle on 'الأعمال' must be preserved across viewport resize");
  }

  // 5b. Desktop initial (>= 1024px): 'الأعمال' open by default, 'تصنيفات' dropdown closed by default
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: true });
    harness.initSearchAccordions();
    expectAccState(byId, "searchActs", true, "Desktop (>=1024px): 'الأعمال' must be open by default");
    expectAccState(byId, "searchCats", false, "Desktop (>=1024px): 'تصنيفات' dropdown must start closed by default");
  }

  // 5c. Regression: cached Intl.Collator('ar'), fused cold-boot scan, and deferred hidden facet DOM until panel open
  {
    assert(calendarJs.includes('new Intl.Collator("ar")'), "calendar.js must cache Intl.Collator('ar') at module scope");
    assert(!/\.sort\([^)]*\.localeCompare\(/.test(calendarJs), "calendar.js must not call uncached localeCompare inside .sort() callbacks");
    const facetStart = calendarJs.indexOf("/* Search Accordions");
    const facetEnd = calendarJs.indexOf("function refreshAllSearchFacets");
    assert(facetStart !== -1 && facetEnd > facetStart, "Could not locate facet controllers in assets/js/pages/calendar.js");
    if (facetStart !== -1 && facetEnd > facetStart) {
      const snippet = calendarJs.slice(facetStart, facetEnd);
      const { doc: facetDoc, byId: facetById } = createMockDocument({
        elements: [
          ["searchActsPanel", "div", { hidden: true }],
          ["searchCatsPanel", "div", { hidden: true }],
          ["searchActsList", "div"],
          ["desktopCatList", "div"],
          ["searchActsTotal", "span"],
          ["desktopCatsTotal", "span"],
          ["searchActsToggle", "button"],
          ["searchCatsToggle", "button"]
        ]
      });
      const [actsPanel, catsPanel, actsList, catsList, actsTotal, catsTotal, actsToggle, catsToggle] =
        ["searchActsPanel", "searchCatsPanel", "searchActsList", "desktopCatList", "searchActsTotal", "desktopCatsTotal", "searchActsToggle", "searchCatsToggle"].map(id => facetById.get(id));
      const mockState = {
        dataLoaded: true,
        data: [
          { id: 1, title: "دعاء كميل", type: "أدعية", category: "أدعية" },
          { id: 2, title: "زيارة عاشوراء", type: "زيارات وإذن دخول ووداع", category: "زيارات" }
        ],
        globalSearch: "",
        globalSearchTemporal: "all",
        globalSearchType: "all",
        globalSearchCategory: "all"
      };
      const sandbox = {
        Intl,
        state: mockState,
        $: sel => facetById.get(sel.replace(/^#/, "")) || null,
        el: (tag, props = {}) => {
          const node = createMockElement(tag);
          if (props.dataset) Object.assign(node.dataset, props.dataset);
          node.disabled = Boolean(props.disabled);
          for (const [k, v] of Object.entries(props)) {
            if (k !== "dataset" && k !== "disabled") node.setAttribute(k, v);
          }
          return node;
        },
        document: facetDoc,
        window: { innerWidth: 390, matchMedia: createMockMatchMedia(false).matchMedia },
        preserveFocusAcrossRender: (_c, fn) => fn(),
        escapeHtml: s => String(s ?? ""),
        ic: () => "<svg></svg>",
        setSvgIcon() {},
        formatArCount: (n, f) => `${n} ${f.other}`,
        isDiscoverableEntry: () => true,
        getCanonicalShelf: it => it.category || "أدعية",
        CANONICAL_SHELF_ORDER: ["أدعية", "زيارات"],
        isItemInAnyCollection: () => false,
        getSearchQuerySpec: () => null,
        createFacetOrderCache,
        getItemTemporalCategory: () => "anytime",
        debouncedRenderGlobalSearch: { cancel() {} },
        getInitialGlobalSearchPageSize: () => 20,
        renderGlobalSearchResults() {},
        createDismissibleDropdown
      };
      runInVmSandbox(
        `${snippet}\nthis.__exports = { evaluateGlobalSearchState, actTypesFacet, categoriesFacet, setSearchDisclosureOpen, searchCatsDropdown };`,
        sandbox,
        "assets/js/pages/calendar.js#deferred-facets"
      );
      const { evaluateGlobalSearchState, actTypesFacet, categoriesFacet, setSearchDisclosureOpen, searchCatsDropdown } = sandbox.__exports;
      const evalRes = evaluateGlobalSearchState();
      actTypesFacet.refreshSelection(evalRes.actTypeEntries);
      categoriesFacet.refreshSelection(evalRes.categoryEntries);
      assert(actsList.children.length === 0 && catsList.children.length === 0, `Hidden facet panels must defer button DOM creation on mobile cold boot (acts=${actsList.children.length}, cats=${catsList.children.length})`);
      assert(actsTotal.textContent.includes("2") && catsTotal.textContent === "أصناف", `Hidden facet panels must still update summaries immediately (actsTotal=${JSON.stringify(actsTotal.textContent)}, catsTotal=${JSON.stringify(catsTotal.textContent)})`);

      setSearchDisclosureOpen("acts", true);
      assert(actsPanel.hidden === false && actsList.children.length === evalRes.actTypeEntries.length, `Opening #searchActsPanel must immediately populate ${evalRes.actTypeEntries.length} facet buttons (got ${actsList.children.length})`);
      // Clicking #searchCatsToggle invokes searchCatsDropdown.toggle() — must flush deferred category options
      searchCatsDropdown.toggle();
      assert(catsPanel.hidden === false && catsToggle.getAttribute("aria-expanded") === "true" && catsList.children.length === evalRes.categoryEntries.length, `Clicking #searchCatsToggle (searchCatsDropdown.toggle) must open #searchCatsPanel and populate ${evalRes.categoryEntries.length} category buttons (hidden=${catsPanel.hidden}, expanded=${catsToggle.getAttribute("aria-expanded")}, count=${catsList.children.length})`);
      searchCatsDropdown.close();
      assert(catsPanel.hidden === true && catsToggle.getAttribute("aria-expanded") === "false", `Closing searchCatsDropdown must hide #searchCatsPanel (hidden=${catsPanel.hidden})`);
      setSearchDisclosureOpen("cats", true);
      assert(catsPanel.hidden === false && catsList.children.length === evalRes.categoryEntries.length, `Opening #searchCatsPanel must immediately populate ${evalRes.categoryEntries.length} facet buttons (got ${catsList.children.length})`);
    }
    // 5d. Regression: calendar.js idle precomputation pause-resume & 12ms cold search time-slicing
    assert(calendarJs.includes("getItemSearchFields"), "calendar.js must import getItemSearchFields to detect uncached cold items");
    assert(calendarJs.includes("GLOBAL_SEARCH_COLD_SLICE_MS = 12") && calendarJs.includes("GLOBAL_SEARCH_COLD_BATCH_SIZE = 8"), "calendar.js must keep 12ms slice / 8-item micro-batch cold search constants");
    assert(calendarJs.includes("scheduleIdleSearchPrecomputation.pause()") && calendarJs.includes("scheduleIdleSearchPrecomputation.resume()"), "calendar.js must pause idle search precomputation during typing/filtering and resume after debounce");
    assert(calendarJs.includes("gsSearchQueryToken") && calendarJs.includes("cancelPendingGlobalSearchEval"), "calendar.js must cancel stale cold-search evaluation slices with a monotonic query token");
  }
  }

  return validatorResult("calendar-ux", errors, "Day-stepper, Imsakiyah modal performance, and Calendar search accordion & layout rules verified");
}

// === PART 2: Library Search & Deed Picker UX ===
async function validateLibrarySearchPicker() {
  const { errors, assert } = createAssert();

  // 1. Static preference & constraint checks
  // Strict preference: NO "قرئ مؤخراً" / Recently Read / Continue Reading shelf
  const forbiddenRecent = [/قرئ\s*مؤخراً/, /أكمل\s*القراءة/, /recent-?reads/i, /recentReads/, /continue-?reading/i];
  runSourceChecks(assert, [
    {
      file: "library.html",
      mustInclude: [
        ["<title>إعمالي — محفوظاتي</title>", "library.html must remain named 'محفوظاتي'"],
        ['aria-label="محفوظاتي"', "library.html #tab-library must keep aria-label='محفوظاتي'"],
        ['id="librarySearchInput"', "library.html must include RTL type='search' #librarySearchInput"],
        ['id="librarySearchClearBtn"', "library.html must include #librarySearchClearBtn"],
        ['id="libraryQuickAddBtn"', "library.html must include #libraryQuickAddBtn"]
      ],
      mustExclude: [['id="libraryTotalCount"', "library.html must NOT include top-left #libraryTotalCount counter pill"]],
      mustMatch: [
        [/<input[^>]*type="search"[^>]*id="librarySearchInput"/, "library.html must include RTL type='search' #librarySearchInput"],
        [/<div class="lib-head-actions">[\s\S]*?id="libraryNewColBtn"[\s\S]*?<\/div>/, "library.html must place static #libraryNewColBtn inside .lib-head-actions"],
        [/<div class="sbar lib-sbar"[^>]*role="search"/, "library.html must reuse shared .sbar (.sbar.lib-sbar) for the main search bar"]
      ],
      mustNotMatch: forbiddenRecent
    },
    {
      file: "assets/js/pages/library.js",
      mustInclude: [
        "normArSearch", "matchesAllTokens", "openSharedModal", "toggleItemInCollection",
        ["initialFocusEl: input", "assets/js/pages/library.js must pass initialFocusEl to openSharedModal in openCollectionNameModal"],
        ["initialFocusEl: searchInput", "assets/js/pages/library.js must pass initialFocusEl to openSharedModal in openCollectionDeedPickerModal"],
        ["renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)", "assets/js/pages/library.js must pass prog as progOverride to renderProgressBadgeHtml"],
        ["bindModalWarmup(quickAddBtn, warmPickerSearchCache)", "assets/js/pages/library.js must warm picker search cache on #libraryQuickAddBtn via bindModalWarmup"],
        ["cancelActivePickerFilterBatch()", "assets/js/pages/library.js must support cancelling in-flight time-sliced cold picker filtering"]
      ],
      mustExclude: [
        ['addBtn.id = "libraryNewColBtn"', "assets/js/pages/library.js must bind static #libraryNewColBtn instead of appending it inside #libraryCollectionBar"],
        ["verify-badge", "assets/js/pages/library.js must not load verify-badge styles when library cards omit verification badges"]
      ],
      mustMatch: [
        [/renderLibraryTab\(\);\s*closeModal\(\);/, "assets/js/pages/library.js openCollectionNameModal must call renderLibraryTab() before closeModal()"],
        [/openSharedModal\(\{[\s\S]*?triggerEl,[\s\S]*?initialFocusEl:\s*input,[\s\S]*?fallbackFocusTarget:\s*\(\)\s*=>\s*\$\("#libraryRenameColBtn"\)\s*\|\|\s*\$\("#libraryQuickAddBtn"\)[\s\S]*?\}\);/, "assets/js/pages/library.js openCollectionNameModal must register open-time fallbackFocusTarget in openSharedModal"],
        [/<div class="sbar lib-picker-search-wrap"[^>]*role="search"/, "assets/js/pages/library.js must reuse shared .sbar (.sbar.lib-picker-search-wrap) for the picker search bar"],
        [/const\s+scheduleIdleLibrarySearchResume\s*=\s*debounce\(/, "library.js must define debounced scheduleIdleLibrarySearchResume"],
        [/bindSearchInputWithClear\(\{[\s\S]*?input:\s*searchInput,[\s\S]*?onInput:\s*value\s*=>\s*\{[\s\S]*?runIdleLibrarySearchPrecomputation\.pause\(\)[\s\S]*?scheduleIdleLibrarySearchResume\.cancel\(\)/, "library.js must pause idle search precomputation on #libPickerSearchInput oninput and resume via debounced helper"]
      ],
      mustNotMatch: forbiddenRecent
    },
    {
      file: "assets/css/library.css",
      mustInclude: [".lib-col-bar.is-overflow-start", ".lib-col-bar.is-overflow-end", "mask-image:"],
      mustExclude: [
        [".lib-counter-pill", "assets/css/library.css must NOT include unused .lib-counter-pill rule"],
        [".lib-col-add-btn", "assets/css/library.css must remove unused .lib-col-add-btn"]
      ],
      mustMatch: [
        [/\.lib-picker-more-btn\{[^}]*min-height:44px/, ".lib-picker-more-btn must enforce 44px minimum touch target"],
        [/\.lib-grouped-grid\s+\.two-col-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/, "assets/css/library.css must render .lib-grouped-grid .two-col-grid as full-width single column on all viewports"],
        [/\.lib-grouped-grid\s+\.card-remove-btn\s*\{[^}]*width:\s*32px[^}]*height:\s*32px[^}]*overflow:\s*visible/, "assets/css/library.css must style .card-remove-btn as 32x32 with overflow:visible"],
        [/\.lib-grouped-grid\s+\.card-remove-btn::after\s*\{[^}]*inset:\s*-6px/, "assets/css/library.css must style .card-remove-btn::after with inset:-6px 44x44 touch target"],
        [/\.lib-grouped-grid\s+\.lib-card-wrap\s*\{[^}]*content-visibility:\s*auto[^}]*contain-intrinsic-size:\s*auto\s+108px/, "assets/css/library.css must set content-visibility:auto and contain-intrinsic-size:auto 108px on .lib-grouped-grid .lib-card-wrap"]
      ],
      mustNotMatch: [
        [/\.lib-search-/, "assets/css/library.css must not duplicate .lib-search-* rules"],
        [/media\s*\(max-width:\s*519px\)\s*\{[^}]*\.lib-grouped-grid\s+\.two-col-grid/, "assets/css/library.css must render .lib-grouped-grid .two-col-grid as full-width single column on all viewports"]
      ]
    },
    {
      file: "assets/css/overlays.css",
      mustMatch: [
        [/\.lib-picker-wrap\{[^}]*contain:layout style/, "assets/css/overlays.css must declare contain:layout style on .lib-picker-wrap"],
        [/\.lib-picker-list\{[^}]*contain:\s*layout style\b/, "assets/css/overlays.css must set contain:layout style on .lib-picker-list"],
        [/\.lib-picker-list\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/, "assets/css/overlays.css must set flex-shrink:0 on .lib-picker-list>* so wrapped picker rows never clip vertically"],
        [/\.lib-picker-item\{[^}]*min-height:44px[^}]*contain:\s*layout style[^}]*content-visibility:\s*auto/, ".lib-picker-item must enforce 44px minimum touch target with contain:layout style and content-visibility:auto"]
      ]
    },
    { file: "assets/js/core-app.js", mustInclude: [["options.initialFocusEl", "assets/js/core-app.js showModal() must support options.initialFocusEl"]] },
    {
      file: "assets/css/base.css",
      mustMatch: [
        [/\.sbar input\{[^}]*min-height:44px/, "assets/css/base.css .sbar input must enforce 44px minimum touch target"],
        [/\.icon-btn\{[^}]*width:44px[^}]*height:44px/, "assets/css/base.css .icon-btn must enforce 44px minimum touch target"]
      ]
    },
    {
      file: "assets/css/calendar.css",
      mustExclude: [[".lib-grouped-grid", "assets/css/calendar.css must NOT contain orphaned .lib-grouped-grid selector"]],
      mustMatch: [[/@media\s*\(max-width:\s*520px\)\s*\{[^}]*\.gs-grid\s*\{\s*grid-template-columns:\s*1fr\s*\}/, "assets/css/calendar.css must retain .gs-grid{grid-template-columns:1fr} inside @media (max-width:520px)"]]
    }
  ]);
  assert(LIBRARY_GRID_PAGE_SIZE === 16, `LIBRARY_GRID_PAGE_SIZE must be 16 (got ${LIBRARY_GRID_PAGE_SIZE})`);

  // 2. Runtime behavior checks
  withMockEnv(
    {
      preset: "browser",
      frames: true,
      globalKeys: ["ResizeObserver"],
      state: [
        "data", "dataById", "dataLoaded", "collections", "bookmarks",
        "activeLibraryCollectionId", "activeTab", "renderedTabs"
      ],
      cleanup() {
        setLibrarySearchQuery("");
      }
    },
    ({ setGlobal, frames }) => {
    const ls = createMockStorage();
    const { byId, dynamicEls, doc } = createMockDocument({
    page: "library",
    presets: ["modal", "notif", "snack"],
    elements: [
      ["libraryQuickAddBtn", "button"], ["libraryNewColBtn", "button"], ["libraryCollectionBar", "div"],
      ["libraryCollectionManage", "div", { hidden: true }], ["librarySearchInput", "input"],
      ["librarySearchClearBtn", "button", { hidden: true }], ["libraryCollectionGrid", "div"], ["readerView", "div", { hidden: true }]
    ],
    treeRoots: ["libraryCollectionBar"],
    dynamicIds: [
      "libPickerSearchInput", "libPickerSearchClearBtn", "libPickerSelectedCount",
      "libPickerList", "libPickerFooter", "libPickerCount", "libPickerMoreBtn", "libPickerDoneBtn",
      "libraryRenameColBtn", "libraryDeleteColBtn", "libraryEmptyAddDeedsBtn",
      "libraryEmptyShowAllBtn", "libraryEmptyNewColBtn", "librarySearchResetBtn", "librarySearchPickerBtn"
    ],
    dynamicContainers: ["dlgBody", "libraryCollectionManage", "libraryCollectionGrid"],
    elementOptions: { querySelector: (_el, sel) => (sel === ".lib-picker-item-check" ? createMockElement("span") : undefined) }
  });
    const { MockResizeObserver, instances: resizeObservers } = createMockResizeObserver();
    const mockWin = createMockEventTarget();
    setGlobal("localStorage", ls);
    setGlobal("document", doc);
    setGlobal("ResizeObserver", MockResizeObserver);
    setGlobal("window", mockWin);

    // Build 20 publishable catalog items so picker pagination (15/page) is exercised
    const sampleItems = [
      { id: 51, title: "دُعَاءُ كُمَيْل", type: "أدعية", main: "ليلة الجمعة", about: "دعاء معروف يقرأ ليلة الجمعة", entry_kind: "practice", content_status: "complete" },
      { id: 52, title: "زِيَارَةُ عَاشُورَاء", type: "زيارات", main: "زيارات الإمام الحسين", about: "زيارة مأثورة للإمام الحسين عليه السلام", entry_kind: "practice", content_status: "complete" },
      { id: 53, title: "تَعْقِيبُ صَلَاةِ الفَجْر", type: "تعقيبات", main: "التعقيبات", about: "تعقيب بعد صلاة الصبح", entry_kind: "practice", content_status: "complete" }
    ];
    for (let i = 4; i <= 20; i++) {
      sampleItems.push({ id: 100 + i, title: `دعاء يومي رقم ${i}`, type: "أدعية", main: "الأدعية اليومية", about: `وصف عمل رقم ${i}`, entry_kind: "practice", content_status: "complete" });
    }
    precomputeSearchFields(sampleItems);

    state.data = sampleItems;
    state.dataById = new Map(sampleItems.map(it => [Number(it.id), it]));
    state.dataLoaded = true;
    state.activeTab = "library";
    state.renderedTabs.library = true;
    state.activeLibraryCollectionId = "all";
    state.collections = [
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51] }
    ];
    state.bookmarks = [51, 52, 53];
    ls.setItem(COLLECTIONS_KEY, JSON.stringify(state.collections));
    setLibrarySearchQuery("");

    // 2a. Initial render groups saved items by act type (3 distinct types)
    renderLibraryTab();
    frames.flush();
    const grid = byId.get("libraryCollectionGrid");
    const colBar = byId.get("libraryCollectionBar");
    const newColBtn = byId.get("libraryNewColBtn");
    assert(colBar.children[0].innerHTML.includes(">3<"), `Expected 'الكل' chip count 3, got ${colBar.children[0].innerHTML}`);
    assert(grid.children.length === 3 && grid.children.every(c => c.classList.contains("lib-type-group")), "Saved items must remain grouped by act type (.lib-type-group)");
    assert(byId.get("librarySearchClearBtn").hidden === true, "Clear button must be hidden when search query is empty");
    assert(colBar.children.length === 3 && colBar.children.every(c => c.id !== "libraryNewColBtn"), `#libraryCollectionBar must render only collection chips (expected 3, got ${colBar.children.length})`);
    assert(typeof newColBtn.onclick === "function", "Static #libraryNewColBtn must be wired to openCreateCollectionModal");
    assert(resizeObservers.length === 1 && resizeObservers[0].observed.includes(colBar), "bindCollectionBarOverflow must attach a single ResizeObserver on #libraryCollectionBar");
    assert(!mockWin.listeners.has("resize"), "bindCollectionBarOverflow must not attach window.resize when ResizeObserver is available");

    // 2a-perf. Verify DOM writes complete before rAF geometry reads and bursts coalesce per frame
    const geom = { scrollWidth: 520, clientWidth: 280, scrollLeft: 0 };
    let geomReadCount = 0;
    for (const prop of Object.keys(geom)) {
      Object.defineProperty(colBar, prop, {
        configurable: true,
        get() { geomReadCount += 1; return geom[prop]; },
        set(v) { geom[prop] = v; }
      });
    }

    geomReadCount = 0;
    const prevActiveChip = colBar.children.find(c => c.classList.contains("active"));
    const prevBarInnerHtmlWrites = colBar.innerHTMLWrites;
    const prevScrollCalls = prevActiveChip ? prevActiveChip.scrollIntoViewCalls : 0;
    renderLibraryTab();
    assert(geomReadCount === 0 && frames.queue.length === 1, `renderLibraryTab must finish all DOM writes before reading colBar geometry (reads=${geomReadCount}, raf=${frames.queue.length})`);
    const activeChipAfterRender = colBar.children.find(c => c.classList.contains("active"));
    assert(activeChipAfterRender && activeChipAfterRender === prevActiveChip && colBar.innerHTMLWrites === prevBarInnerHtmlWrites, "renderLibraryTab must reconcile #libraryCollectionBar chips in place without clearing innerHTML when collection IDs are unchanged");
    assert(activeChipAfterRender && activeChipAfterRender.scrollIntoViewCalls === prevScrollCalls, "renderLibraryTab must defer activeChip.scrollIntoView until the post-render rAF callback");
    frames.flush();
    assert(geomReadCount === 3 && activeChipAfterRender.scrollIntoViewCalls === prevScrollCalls + 1, `Post-render rAF must perform 3 geometry reads and 1 scrollIntoView (reads=${geomReadCount}, delta=${activeChipAfterRender.scrollIntoViewCalls - prevScrollCalls})`);
    assert(!colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"), "#libraryCollectionBar must toggle .is-overflow-end when overflowing at scrollLeft=0");

    // Scroll burst (10 events) coalesces into 1 rAF update
    geomReadCount = 0;
    colBar.scrollLeft = -120;
    for (let i = 0; i < 10; i++) {
      for (const fn of (colBar.listeners.get("scroll") || [])) fn();
    }
    assert(geomReadCount === 0 && frames.queue.length === 1, `Scroll burst must coalesce to 1 rAF with 0 synchronous geometry reads (reads=${geomReadCount}, raf=${frames.queue.length})`);
    frames.flush();
    assert(geomReadCount === 3, `Coalesced scroll burst must execute 1 updateCollectionBarOverflow pass (3 reads, got ${geomReadCount})`);
    assert(colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"), "#libraryCollectionBar must toggle both overflow fade classes while scrolled mid-bar in RTL");

    // ResizeObserver burst (10 triggers) coalesces into 1 rAF update
    geomReadCount = 0;
    colBar.scrollLeft = -240;
    for (let i = 0; i < 10; i++) {
      resizeObservers[0].trigger();
    }
    assert(geomReadCount === 0 && frames.queue.length === 1, `ResizeObserver burst must coalesce to 1 rAF (reads=${geomReadCount}, raf=${frames.queue.length})`);
    frames.flush();
    assert(geomReadCount === 3 && colBar.classList.contains("is-overflow-start") && !colBar.classList.contains("is-overflow-end"), "#libraryCollectionBar must toggle only .is-overflow-start when scrolled to the trailing edge in RTL");

    // Threshold check (offset <= 2 does not set is-overflow-start)
    colBar.scrollLeft = -2;
    resizeObservers[0].trigger();
    frames.flush();
    assert(!colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"), "#libraryCollectionBar must keep RTL 2px overflow threshold intact");

    // Disconnected stale activeChip must be skipped on flush
    renderLibraryTab();
    const staleChip = colBar.children.find(c => c.classList.contains("active"));
    const staleCallsBefore = staleChip.scrollIntoViewCalls;
    staleChip.remove();
    frames.flush();
    assert(staleChip.scrollIntoViewCalls === staleCallsBefore, "Disconnected activeChip (isConnected === false) must not call scrollIntoView in rAF flush");
    setGlobal("window", undefined);

    // 2b. Inline Arabic-normalized search (unvocalized + taa marbuta variant)
    const filteredDirect = filterLibraryItems(sampleItems.slice(0, 3), "زياره عاشوراء");
    assert(filteredDirect.length === 1 && filteredDirect[0].id === 52, "filterLibraryItems must match diacritic/taa-marbuta normalized Arabic");

    const searchInput = byId.get("librarySearchInput");
    const initialDuaGroup = grid.children.find(g => g.children[0]?.innerHTML?.includes("أدعية"));
    const initialKumaylCard = initialDuaGroup ? initialDuaGroup.children[1]?.children?.[0] : null;
    assert(Boolean(initialKumaylCard), "Initial render must produce a card node for Dua Kumayl");
    searchInput.value = "دعاء كميل";
    searchInput.oninput({ target: searchInput });
    assert(searchInput.value === "دعاء كميل", "Search input handler must preserve #librarySearchInput.value");
    assert(byId.get("librarySearchClearBtn").hidden === false, "Clear button must be visible for non-empty query");
    assert(grid.children.length === 1 && grid.children[0].classList.contains("lib-type-group"), "Filtered results must remain grouped by act type");
    const reusedKumaylCard = grid.children[0]?.children?.[1]?.children?.[0];
    assert(reusedKumaylCard === initialKumaylCard, "gridOnly search update must reuse the cached .lib-card-wrap DOM node instead of rebuilding it");
    const groupNodeBeforeNoop = grid.children[0];
    renderLibraryTab({ gridOnly: true });
    assert(grid.children[0] === groupNodeBeforeNoop, "Unchanged gridOnly slice signature must skip rebuilding group DOM nodes");

    // 2c. Zero-matches search renders clean Arabic empty state with reset & picker buttons
    searchInput.value = "نص غير موجود نهائيا";
    searchInput.oninput({ target: searchInput });
    assert(grid.innerHTML.includes('id="librarySearchNoMatches"'), "Zero-match search must render #librarySearchNoMatches");
    assert(grid.innerHTML.includes('id="librarySearchResetBtn"'), "Zero-match search must include clear search button");
    assert(grid.innerHTML.includes('id="librarySearchPickerBtn"'), "Zero-match search must include open deed picker button");

    // 2d. Clear search button restores full collection and focuses #librarySearchInput
    const prevFocus = searchInput.focusCalls;
    byId.get("librarySearchClearBtn").click();
    assert(searchInput.value === "" && byId.get("librarySearchClearBtn").hidden === true, "Clear button must reset #librarySearchInput.value and hide #librarySearchClearBtn");
    assert(grid.children.length === 3, "Clear button must restore all 3 saved item groups");
    assert(searchInput.focusCalls > prevFocus, "Clear button must restore focus to #librarySearchInput");

    // 2e. Custom collection manage bar omits duplicate #libraryAddDeedsBtn and keeps rename/delete
    state.activeLibraryCollectionId = "col-friday";
    renderLibraryTab();
    frames.flush();
    assert(byId.get("libraryCollectionManage").hidden === false, "Custom collection must show #libraryCollectionManage");
    assert(!byId.get("libraryCollectionManage").innerHTML.includes('id="libraryAddDeedsBtn"'), "Custom collection manage bar must NOT include duplicate #libraryAddDeedsBtn");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryRenameColBtn"'), "Custom collection manage bar must keep #libraryRenameColBtn");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryDeleteColBtn"'), "Custom collection manage bar must keep #libraryDeleteColBtn");

    // 2e-fallback. Early-return path + Node/no-rAF & no-ResizeObserver fallback
    const fallbackWin = createMockEventTarget();
    setGlobal("requestAnimationFrame", undefined);
    setGlobal("ResizeObserver", undefined);
    setGlobal("window", fallbackWin);
    colBar.scrollLeft = -120;
    // Trigger empty-collection early-return path via a temporary empty collection
    state.collections.push({ id: "col-empty-test", name: "فارغة", isDefault: false, items: [] });
    state.activeLibraryCollectionId = "col-empty-test";
    renderLibraryTab();
    assert(colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"), "Early-return renderLibraryTab path must still sync collection bar overflow when requestAnimationFrame is absent");
    assert(fallbackWin.listenerCount("resize") === 1, "bindCollectionBarOverflow must bind window.resize fallback when ResizeObserver is absent");
    colBar.scrollLeft = 0;
    fallbackWin.dispatch("resize");
    assert(!colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"), "window.resize fallback must update overflow classes cleanly");
    state.collections.pop();
    state.activeLibraryCollectionId = "col-friday";
    setGlobal("window", undefined);
    setGlobal("requestAnimationFrame", frames.requestAnimationFrame);
    setGlobal("ResizeObserver", MockResizeObserver);
    renderLibraryTab();
    frames.flush();

    // 2f. Inline Collection Deed Picker modal: pagination (15/page + عرض المزيد), search, and toggleItemInCollection
    const dlgCloseFocusBefore = byId.get("dlgCloseBtn").focusCalls;
    openCollectionDeedPickerModal(state.collections[1], byId.get("libraryQuickAddBtn"));
    assert(byId.get("modalRoot").hidden === false, "openCollectionDeedPickerModal must open shared modal via showModal");
    frames.flush();
    const pickerSearchInitial = dynamicEls.get("libPickerSearchInput");
    assert(pickerSearchInitial.focusCalls > 0 && byId.get("dlgCloseBtn").focusCalls === dlgCloseFocusBefore, "showModal with initialFocusEl must focus #libPickerSearchInput instead of #dlgCloseBtn");
    const pickerList = dynamicEls.get("libPickerList");
    const pickerMoreBtn = dynamicEls.get("libPickerMoreBtn");
    assert(pickerList.children.length === DEED_PICKER_PAGE_SIZE, `Expected first page to show ${DEED_PICKER_PAGE_SIZE} items, got ${pickerList.children.length}`);
    assert(pickerMoreBtn.hidden === false, "Picker with 20 items must show 'عرض المزيد' button");

    // Load more -> shows all 20 items
    pickerMoreBtn.click();
    assert(pickerList.children.length === 20, `Expected 'عرض المزيد' to load all 20 items, got ${pickerList.children.length}`);
    assert(pickerMoreBtn.hidden === true, "'عرض المزيد' button must hide once all items are shown");

    // Search inside picker for زياره عاشوراء -> toggle membership in col-friday
    const pickerSearch = dynamicEls.get("libPickerSearchInput");
    pickerSearch.value = "زياره عاشوراء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 1, `Expected 1 picker match for 'زياره عاشوراء', got ${pickerList.children.length}`);
    const ashuraRow = pickerList.children[0];
    assert(ashuraRow.getAttribute("aria-checked") === "false", "Ziyarat Ashura should start unchecked in col-friday");
    ashuraRow.click();
    assert(ashuraRow.getAttribute("aria-checked") === "true", "Clicking picker row must check item");
    const persistedCols = JSON.parse(ls.getItem(COLLECTIONS_KEY) || "[]");
    const persistedFriday = persistedCols.find(c => c.id === "col-friday");
    assert(persistedFriday && persistedFriday.items.includes(52), "Toggling item in picker must persist to localStorage immediately");
    assert(dynamicEls.get("libPickerSelectedCount").textContent === "في المجموعة: 2", "Toggling item in picker must update picker selected count live");

    // Filtered picker search with >8 matches mounts 8 rows immediately, streams remaining on frame flush, and cancels stale batches on new input
    const origConnectedDesc = Object.getOwnPropertyDescriptor(pickerList, "isConnected");
    Object.defineProperty(pickerList, "isConnected", { value: true, configurable: true });
    pickerSearch.value = "دعاء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 8, `Expected filtered picker search (>8 matches) to mount 8 initial rows synchronously, got ${pickerList.children.length}`);
    // Typing a new query mid-batch cancels the stale chunked batch cleanly
    pickerSearch.value = "زياره عاشوراء";
    pickerSearch.oninput({ target: pickerSearch });
    frames.flush();
    assert(pickerList.children.length === 1, `Expected new input mid-batch to cancel stale rows and show 1 match, got ${pickerList.children.length}`);
    // Full frame flush on >8 filtered matches mounts the full page (15)
    pickerSearch.value = "دعاء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 8, `Expected 8 initial rows before frame flush, got ${pickerList.children.length}`);
    frames.flush();
    assert(pickerList.children.length === DEED_PICKER_PAGE_SIZE, `Expected ${DEED_PICKER_PAGE_SIZE} filtered rows after frame flush, got ${pickerList.children.length}`);
    if (origConnectedDesc) Object.defineProperty(pickerList, "isConnected", origConnectedDesc);
    else delete pickerList.isConnected;

    // 2f-cold. Cold-cache time-sliced picker filtering yields between slices and cancels stale runs on new input
    {
      let fakeNow = 0;
      withMockEnv({
        state: { data: state.data.map(it => ({ ...it })) },
        timers: true,
        globals: {
          window: { addEventListener: () => {}, removeEventListener: () => {} },
          performance: { now: () => { fakeNow += 7; return fakeNow; } }
        }
      }, ({ timers }) => {
        pickerSearch.value = "دعاء";
        pickerSearch.oninput({ target: pickerSearch });
        // Run the 100ms debounce timer -> starts first 12ms cold filter slice and schedules next slice
        const debounceEntry = Array.from(timers.timers.entries()).find(([, t]) => t.ms === 100);
        assert(Boolean(debounceEntry), "Browser picker oninput must schedule debounced search render");
        timers.timers.delete(debounceEntry[0]);
        debounceEntry[1].fn();
        const sliceEntry = Array.from(timers.timers.entries()).find(([, t]) => t.ms === 0);
        assert(Boolean(sliceEntry), "Cold-cache picker search must yield via time-sliced continuation when slice budget is reached");

        // Typing a second query mid-slice cancels the stale slice timer cleanly
        pickerSearch.value = "زياره عاشوراء";
        pickerSearch.oninput({ target: pickerSearch });
        assert(timers.canceledIds.includes(sliceEntry[0]), "New picker query mid-slice must cancel stale cold-filter slice timer");

        // Flush remaining timers -> renders only the latest query ('زياره عاشوراء' -> 1 match)
        let guard = 0;
        while (timers.timers.size > 0 && guard++ < 50) timers.flushAll();
        frames.flush();
        assert(pickerList.children.length === 1, `Expected latest query after mid-slice cancellation to render 1 match, got ${pickerList.children.length}`);
      });
    }

    // 2g. Cross-tab storage sync preserves zero write-backs and updates library
    ls.resetWriteCount();
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51, 52, 53] }
    ]));
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    frames.flush();
    assert(ls.getWriteCount() === 0, `Cross-tab storage sync must not write back (writes=${ls.getWriteCount()})`);
    assert(colBar.children[2].innerHTML.includes(">3<"), "Cross-tab storage sync must re-render active collection chip count to 3");

    // 2h. Single-item removal preserves unaffected libraryCardCache DOM nodes and reconciles #libraryCollectionBar in place
    state.activeLibraryCollectionId = "col-friday";
    renderLibraryTab();
    frames.flush();
    const chipBeforeRemove = colBar.children[2];
    const barWritesBeforeRemove = colBar.innerHTMLWrites;
    const cardsBeforeRemove = grid.children.flatMap(g => g._groupGrid?.children || []);
    assert(cardsBeforeRemove.length === 3, `Expected 3 cards in col-friday before removal, got ${cardsBeforeRemove.length}`);
    const keptCardNode = cardsBeforeRemove[0];
    toggleItemInCollection("col-friday", 53);
    frames.flush();
    const cardsAfterRemove = grid.children.flatMap(g => g._groupGrid?.children || []);
    assert(cardsAfterRemove.length === 2 && cardsAfterRemove.includes(keptCardNode), "Removing one item on /library must preserve unaffected DOM nodes from libraryCardCache");
    assert(colBar.children[2] === chipBeforeRemove && colBar.innerHTMLWrites === barWritesBeforeRemove && colBar.children[2].innerHTML.includes(">2<"), "Removing one item on /library must update collection chip count in place without clearing #libraryCollectionBar");
    }
  );

  return validatorResult(
    "library-search-picker",
    errors,
    "No Recently Read shelf re-added, inline RTL Arabic search + grouped results + zero-match empty state, paginated Collection Deed Picker (15/page + toggleItemInCollection), and cross-tab sync verified"
  );
}

// === PART 3: Home Deed Search & Filter Toolbar UX ===
function toHomeDeed(item) {
  return {
    id: `m-${item.id}`,
    name: item.title || "",
    kind: item.type || "",
    rawItem: item
  };
}

function getExpectedDrawerHay(deed) {
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(String(label).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)));
  const base = normArSearch(`${deed.name || ""} ${parts.join(" • ")}`);
  if (!deed.rawItem || typeof deed.rawItem !== "object") return base;
  const rawItem = deed.rawItem;
  const mainNorm = typeof rawItem.main === "string" && rawItem.main ? normArSearch(rawItem.main) : "";
  const safeMain = mainNorm ? getSafeMainSearchText(rawItem, mainNorm) : "";
  const shelf = normArSearch(getCanonicalShelf(rawItem) || "");
  const temporal = typeof rawItem.temporal === "string" && rawItem.temporal ? normArSearch(rawItem.temporal) : "";
  return [base, safeMain, shelf, temporal].filter(Boolean).join(" ");
}

function reconcileChildOrder(parent, desiredChildren) {
  parent.children = [...desiredChildren];
  for (const child of desiredChildren) {
    if (child && typeof child === "object") child.parentNode = parent;
  }
}

async function validateHomeDeedSearch(datasets) {
  const { errors, assert } = createAssert();

  // 1. Static architecture & lazy-loading guardrails
  const timesSectionsJs = readText("assets/js/pages/times-sections.js");
  runSourceChecks(assert, [
    {
      file: "assets/js/pages/times.js",
      mustInclude: [
        "createLazyModuleLoader(() => import(\"./times-interactions.js\"))"
      ],
      mustExclude: [
        ["search-helpers.js", "times.js must NOT import search-helpers.js directly"]
      ],
      mustNotMatch: [[/import\s+[\s\S]*?search-helpers\.js/, "times.js must NOT import search-helpers.js directly"]]
    },
    {
      file: "assets/js/pages/times-sections.js",
      mustInclude: [
        ".compileHomeDeedQuery(",
        ".matchesHomeDeedQuery(",
        "WorshipSchedule.formatShelfDeedSearchMeta(deed)",
        ["curRaw !== compiledShelfQuery.rawQuery", "times-sections.js shelf onReady guard must compare trimmed raw query against compiledShelfQuery.rawQuery"],
        "ShellDomMod.createDeedFilterToolbarShell", "ShellDomMod.reconcileDeedRowList", "cancelAnytimeShelfBatch("
      ],
      mustExclude: [
        ["search-helpers.js", "times-sections.js must NOT import search-helpers.js directly"],
        ["!hay.includes(shelfQuery)", "Home daily shelf search must not fall back to literal contiguous .includes(query)"],
        ['deed.isMonthly ? "شهري"', "times-sections.js must not render recurrence pills in #dailyUntimedWrap"],
        ["shelf-deed-pill", "times-sections.js must not render .shelf-deed-pill recurrence badges in #dailyUntimedWrap"]
      ],
      mustNotMatch: [[/import\s+[\s\S]*?search-helpers\.js/, "times-sections.js must NOT import search-helpers.js directly"]]
    },
    {
      file: "assets/js/pages/times-interactions.js",
      mustInclude: [
        'import("../search-helpers.js")',
        "WorshipSchedule.formatShelfDeedSearchMeta(deed)",
        ["curRaw !== compiledQuery.rawQuery", "times-interactions.js drawer onReady guard must compare trimmed raw query against compiledQuery.rawQuery"],
        "ShellDomMod.reconcileDeedRowList",
        ["useFragmentWhenEmpty: true", "times-interactions.js populateDrawerList must pass useFragmentWhenEmpty: true for single-commit DocumentFragment mounting"]
      ],
      mustExclude: [["getDrawerDeedSearchHay(deed).includes(", "Home drawer search must not fall back to literal contiguous .includes(query)"]],
      mustMatch: [
        [/const searchHelpersLoader = createLazyModuleLoader\(\(\) => import\("\.\.\/search-helpers\.js"\)\);[\s\S]*?export function loadSearchHelpersModule\(\)[\s\S]*?searchHelpersLoader\.load\(\)/, "times-interactions.js must lazily load ../search-helpers.js via createLazyModuleLoader-backed loadSearchHelpersModule()"],
        [/onFocus:\s*\(\)\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/, "syncDeedFilterToolbar() must warm loadSearchHelpersModule() on search input focus"],
        [/onInput:\s*value\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/, "syncDeedFilterToolbar() must warm loadSearchHelpersModule() on search input events"],
        [/function openAndScrollStationDrawer\([\s\S]*?populateDrawerList\([\s\S]*?refs\.drawerPanel\.hidden = false;/, "openAndScrollStationDrawer must populate drawer rows before unhiding refs.drawerPanel"]
      ],
      mustNotMatch: [[/^\s*import\s+[^(\n]*search-helpers\.js/m, "times-interactions.js must NOT statically import search-helpers.js"]]
    },
    {
      file: "assets/js/pages/times-interactions.min.js",
      mustInclude: [['import("../search-helpers.min.js")', "times-interactions.min.js must rewrite dynamic import('../search-helpers.js') to import('../search-helpers.min.js')"]],
      mustExclude: [['import("../search-helpers.js")', "times-interactions.min.js must rewrite dynamic import('../search-helpers.js') to import('../search-helpers.min.js')"]]
    },
    {
      file: "assets/js/pages/library.js",
      mustInclude: [
        ["const sortedGroups = trimmedQuery", "library.js renderLibraryTab must preserve Map insertion order during active search"],
        ["بدون تاريخ أو وقت محدد", "library.js fallback search haystack must exclude negative temporal placeholder"]
      ]
    },
    {
      file: "assets/css/times.css",
      mustMatch: [
        [/\.anytime-shelf-panel\{[^}]*contain\s*:\s*layout style\b/, "times.css must apply contain:layout style to .anytime-shelf-panel"],
        [/\.anytime-shelf-grid\{[^}]*contain\s*:\s*layout style\b/, "times.css must apply contain:layout style to .anytime-shelf-grid"],
        [/\.shelf-deed-btn\{[^}]*content-visibility\s*:\s*auto[^}]*contain-intrinsic-size\s*:\s*auto 64px/, "times.css must preserve content-visibility:auto on .shelf-deed-btn"]
      ]
    },
    {
      file: "assets/css/calendar.css",
      mustMatch: [
        [/\.gs-grid\{[^}]*contain\s*:\s*layout style\b/, "calendar.css must apply contain:layout style to .gs-grid"],
        [/\.gs-card-wrap\{[^}]*content-visibility\s*:\s*auto[^}]*contain-intrinsic-size\s*:\s*auto 84px/, "calendar.css must apply content-visibility:auto (84px mobile) to .gs-card-wrap"],
        [/@media \(min-width:1024px\)\{[\s\S]*?\.gs-card-wrap\{[^}]*contain-intrinsic-size\s*:\s*auto 98px/, "calendar.css must apply contain-intrinsic-size:auto 98px on desktop"],
        [/@media print\{[\s\S]*?\.gs-card-wrap\{[^}]*content-visibility\s*:\s*visible!important[^}]*contain-intrinsic-size\s*:\s*auto!important/, "calendar.css must override content-visibility in @media print"]
      ]
    },
    {
      file: "assets/js/pages/calendar.js",
      mustInclude: ["const gsCardDisplayCache = new WeakMap()", "getGlobalSearchCardDisplay("]
    },
    {
      file: "assets/js/shell-dom.js",
      mustInclude: ["export function cancelNodeBatch(", "export function reconcileNodesInFrames(", "export function reconcileDeedRowList("],
      mustMatch: [[/useFragmentWhenEmpty[\s\S]*?container\.children\.length === 0[\s\S]*?createDocumentFragment\(\)[\s\S]*?container\.appendChild\(frag\)/, "shell-dom.js reconcileNodesInFrames must commit single-pass empty containers via DocumentFragment"]]
    }
  ]);
  assert(typeof WorshipSchedule.getDailyUntimedSectionLabel === "function" && typeof WorshipSchedule.formatShelfDeedSearchMeta === "function" && WorshipSchedule.getShelfDeedRecurrencePill === undefined, "WorshipSchedule must export getDailyUntimedSectionLabel and formatShelfDeedSearchMeta without dead getShelfDeedRecurrencePill");

  // 2. Lazy-load fallback-to-upgrade path (must run BEFORE loadSearchHelpersModule() resolves)
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
  const allDeeds = homeIndex.map(toHomeDeed);
  const ahdDeed = allDeeds.find(d => normArSearch(d.name).includes("عهد"));
  const dhuhrTaqibDeed = allDeeds.find(d => normArSearch(d.name) === normArSearch("تعقيب صلاة الظهر"));
  const fillerDeeds = allDeeds.filter(d => d !== ahdDeed && d !== dhuhrTaqibDeed).slice(0, 6);
  assert(Boolean(ahdDeed) && Boolean(dhuhrTaqibDeed) && fillerDeeds.length === 6, "Test fixture deeds (عهد, تعقيب صلاة الظهر, and 6 fillers) must exist in data/mafatih_home_index.json");

  const drawerDeeds = [ahdDeed, dhuhrTaqibDeed, ...fillerDeeds];
  const toolbarPartsByBar = new WeakMap();
  const { doc: mockDoc } = createMockDocument({
    page: "times",
    elements: [],
    elementOptions: {
      querySelector(el, sel) {
        if (sel === ".w-drawer-search-input" || sel === ".w-drawer-clear-btn" || sel === ".w-drawer-filter-chip") {
          let parts = toolbarPartsByBar.get(el);
          if (!parts) {
            parts = {
              ".w-drawer-search-input": createMockElement("input"),
              ".w-drawer-clear-btn": createMockElement("button"),
              ".w-drawer-filter-chip": createMockElement("button")
            };
            toolbarPartsByBar.set(el, parts);
          }
          return parts[sel];
        }
        return undefined;
      }
    }
  });
  const origCreateElement = mockDoc.createElement.bind(mockDoc);
  mockDoc.createElement = tag => {
    const node = origCreateElement(tag);
    if (String(tag).toLowerCase() === "template") {
      const iconEl = origCreateElement("svg");
      iconEl.cloneNode = () => origCreateElement("svg");
      node.content = { firstElementChild: iconEl };
    }
    return node;
  };

  await withMockEnv({ globals: { document: mockDoc, localStorage: createMockStorage() } }, async () => {
    // 2a. Fallback multi-token matching before search-helpers.js resolves
    const pendingMultiToken = compileHomeDeedQuery("تعقيب الظهر");
    assert(Boolean(pendingMultiToken) && pendingMultiToken.pending === true && pendingMultiToken.spec === null, "compileHomeDeedQuery() must return a pending fallback query while search-helpers.js is in flight");
    assert(matchesHomeDeedQuery(dhuhrTaqibDeed, pendingMultiToken, "drawer") === true, "Pending multi-token fallback must match non-contiguous tokens ('تعقيب الظهر' -> 'تعقيب صلاة الظهر')");
    assert(matchesHomeDeedQuery(dhuhrTaqibDeed, pendingMultiToken, "shelf") === true, "Pending multi-token fallback must also work on the shelf surface");

    // 2b. populateDrawerList() upgrades from fallback empty state to full definite-article match on onReady
    const panelEl = mockDoc.createElement("div");
    panelEl.hidden = false;
    const listEl = mockDoc.createElement("ul");
    panelEl.appendChild(listEl);
    mockDoc.body.appendChild(panelEl);
    const triggerBtn = mockDoc.createElement("button");
    const filterState = { query: "دعاء العهد", remainingOnly: false };
    const worshipRenderState = { openDrawers: new Set(["dhuhr"]) };
    const drawerCtx = {
      worshipRenderState,
      getDrawerDeedId: d => d.id,
      getDrawerFilterState: () => filterState,
      transitionContainerSafely: (_c, fn) => fn(),
      reconcileChildOrder,
      openTimesDeed: () => {}
    };

    populateDrawerList(panelEl, listEl, drawerDeeds, triggerBtn, { dateKey: "1447-07-01", stationId: "dhuhr" }, drawerCtx);
    const initialHasEmpty = listEl.children.length === 1 && listEl.children[0].className === "w-drawer-empty";
    assert(initialHasEmpty, "Before search-helpers.js resolves, 'دعاء العهد' against 'دعاء عهد' renders fallback empty state");

    // Also test stale-query guard on a closed drawer before awaiting resolution
    const closedPanelEl = mockDoc.createElement("div");
    closedPanelEl.hidden = false;
    const closedListEl = mockDoc.createElement("ul");
    closedPanelEl.appendChild(closedListEl);
    mockDoc.body.appendChild(closedPanelEl);
    const closedFilter = { query: "دعاء العهد", remainingOnly: false };
    const closedRenderState = { openDrawers: new Set(["closed_station"]) };
    populateDrawerList(closedPanelEl, closedListEl, drawerDeeds, triggerBtn, { dateKey: "1447-07-01", stationId: "closed_station" }, {
      ...drawerCtx,
      worshipRenderState: closedRenderState,
      getDrawerFilterState: () => closedFilter
    });
    // Close drawer before module resolves
    closedRenderState.openDrawers.delete("closed_station");

    // Wait for lazy search-helpers.js promise & microtasks to flush
    const loadedMod = await loadSearchHelpersModule();
    assert(Boolean(loadedMod && typeof loadedMod.getSearchQuerySpec === "function"), "loadSearchHelpersModule() must resolve with search-helpers.js exports");
    await new Promise(resolve => setTimeout(resolve, 0));

    const upgradedRows = listEl.children.filter(c => c.className === "w-drawer-item-row");
    assert(upgradedRows.some(r => r._refs && r._refs.itemId === ahdDeed.id), "onReady must automatically re-filter open drawer with full definite-article matching ('دعاء العهد' -> 'دعاء عهد')");
    const closedRows = closedListEl.children.filter(c => c.className === "w-drawer-item-row");
    assert(closedRows.length === 0, "onReady must NOT re-render a drawer that was closed while search-helpers.js was loading");

    // 2c. Toolbar focus & input warm-up wiring
    const tbContainer = mockDoc.createElement("div");
    const tbBefore = mockDoc.createElement("ul");
    tbContainer.appendChild(tbBefore);
    const tbFilter = { query: "", remainingOnly: false };
    let onChangeCount = 0;
    const bar = syncDeedFilterToolbar(tbContainer, tbBefore, true, tbFilter, {
      placeholder: "بحث...",
      ariaLabel: "بحث",
      onChange: () => { onChangeCount++; }
    });
    const input = bar && bar.querySelector(".w-drawer-search-input");
    assert(Boolean(input && typeof input.onfocus === "function" && typeof input.oninput === "function"), "syncDeedFilterToolbar() must attach onfocus and oninput handlers to .w-drawer-search-input");
    if (input) {
      input.onfocus();
      input.oninput({ target: { value: "دعاء العهد" } });
      assert(tbFilter.query === "دعاء العهد", "searchInput.oninput must update filterState.query");
      bar._debouncedNotify?.cancel?.();
    }
    assert(onChangeCount === 0, "searchInput.oninput must stay debounced (not fire synchronously)");
  });

  // 3. Full parity checks against assets/js/search-helpers.js on all 269 Home index deeds
  const requiredQueries = [
    // Multi-word & definite-article queries from specification
    { q: "دعاء العهد", expectMin: 1, label: "definite-article" },
    { q: "تعقيب الظهر", expectMin: 1, label: "multi-word intervening" },
    { q: "دعاء النوم", expectMin: 1, label: "multi-word sleep" },
    { q: "دعاء المنام", expectMin: 1, label: "synonym+multi-word sleep" },
    { q: "دعاء رجب", expectMin: 1, label: "multi-word month" },
    { q: "دعاء الصباح", expectMin: 1, label: "multi-word morning" },
    // Proclitic variants
    { q: "بالصباح", expectMin: 1, label: "proclitic ب+ال" },
    { q: "للنوم", expectMin: 1, label: "proclitic لل" },
    { q: "والعهد", expectMin: 1, label: "proclitic و+ال" },
    // Synonym queries
    { q: "الحزن", expectMin: 2, label: "synonym grief -> الحزين + الهم" },
    { q: "الهم", expectMin: 1, label: "synonym worry" },
    { q: "المرض", expectMin: 1, label: "synonym illness" },
    { q: "قضاء الدين", expectMin: 1, label: "synonym debt -> أداء الدين" },
    // Shared search-helpers metadata recall (safe main, canonical shelf, temporal)
    { q: "الرزق", expectMin: 2, label: "shared metadata recall: sustenance" },
    { q: "القدر", expectMin: 12, label: "shared metadata recall: Qadr nights" },
    { q: "الفرج", expectMin: 5, label: "shared metadata recall: relief shelf" },
    { q: "صاحب الأمر", expectMin: 3, label: "shared metadata recall: Sahib al-Amr" },
    // Round 40: broad compound shelf parity (no multi-token bleed from BROAD_COMPOUND_SHELVES)
    { q: "أدعية الفرج", expectMin: 0, label: "broad compound shelf guard: أدعية الفرج" },
    { q: "سورة الآيات", expectMin: 0, label: "broad compound shelf guard: سورة الآيات" }
  ];

  let totalCheckedPairs = 0;
  for (const { q, expectMin, label } of requiredQueries) {
    let unexpectedOnReady = false;
    const compiled = compileHomeDeedQuery(q, () => { unexpectedOnReady = true; });
    assert(Boolean(compiled) && compiled.pending === false && Boolean(compiled.spec), `compileHomeDeedQuery(${JSON.stringify(q)}) must compile synchronously via search-helpers.js once loaded`);
    assert(!unexpectedOnReady, `compileHomeDeedQuery(${JSON.stringify(q)}) must not fire onReady when search-helpers.js is already cached`);

    const expectedSpec = getSearchQuerySpec(q);
    for (const surface of ["drawer", "shelf"]) {
      const actualIds = [];
      const expectedIds = [];
      for (const deed of allDeeds) {
        totalCheckedPairs++;
        const actual = matchesHomeDeedQuery(deed, compiled, surface);
        let expected;
        if (q === "أدعية الفرج" || q === "سورة الآيات") {
          expected = matchesItemSearchQuery(computeItemSearchFields(deed.rawItem), expectedSpec);
        } else {
          const sf = computeItemSearchFields(deed.rawItem);
          const extraHay = surface === "shelf"
            ? getShelfDeedSearchHay(deed)
            : getExpectedDrawerHay(deed);
          expected = matchesItemSearchQuery(sf, expectedSpec, extraHay);
        }
        if (actual) actualIds.push(deed.id);
        if (expected) expectedIds.push(deed.id);
      }
      assert(actualIds.join(",") === expectedIds.join(","), `Home ${surface} query ${JSON.stringify(q)} (${label}) diverged from search-helpers.js: got [${actualIds.join(",")}], expected [${expectedIds.join(",")}]`);
      if (surface === "drawer") {
        assert(actualIds.length >= expectMin, `Home ${surface} query ${JSON.stringify(q)} (${label}) expected >= ${expectMin} match(es), got ${actualIds.length}`);
      }
    }
  }

  // Round 40: Full-metadata Home deeds (mafatih_index.json subset) parity on broad compound shelves
  {
    const fullIndex = datasets?.index ?? readJson("data/mafatih_index.json");
    const homeIdSet = new Set(homeIndex.map(it => it.id));
    const fullHomeDeeds = fullIndex.filter(it => homeIdSet.has(it.id)).map(toHomeDeed);
    for (const [q, expectedCount] of [["أدعية الفرج", 0], ["سورة الآيات", 0]]) {
      const compiled = compileHomeDeedQuery(q);
      const spec = getSearchQuerySpec(q);
      for (const surface of ["drawer", "shelf"]) {
        const homeIds = fullHomeDeeds.filter(d => matchesHomeDeedQuery(d, compiled, surface)).map(d => d.rawItem.id);
        const searchIds = fullHomeDeeds.filter(d => matchesItemSearchQuery(computeItemSearchFields(d.rawItem), spec)).map(d => d.rawItem.id);
        assert(homeIds.join(",") === searchIds.join(","), `Home ${surface} broad-shelf query ${JSON.stringify(q)} must match matchesItemSearchQuery: got [${homeIds.join(",")}], expected [${searchIds.join(",")}]`);
        assert(homeIds.length === expectedCount, `Home ${surface} broad-shelf query ${JSON.stringify(q)} expected ${expectedCount} hits, got ${homeIds.length} ([${homeIds.join(",")}])`);
      }
    }
  }

  // Empty / whitespace queries must return null and match all deeds
  assert(compileHomeDeedQuery("") === null && compileHomeDeedQuery("   ") === null, "Empty/whitespace queries must compile to null");
  assert(matchesHomeDeedQuery(ahdDeed, null, "drawer") === true && matchesHomeDeedQuery(ahdDeed, null, "shelf") === true, "Null compiled query must match all deeds");

  // Morning/evening composite chapter bleed guard on #549, #550, #551, #553 (strip tags to isolate composite main)
  {
    const homeDeedById = new Map(allDeeds.map(d => [d.rawItem.id, { ...d, rawItem: { ...d.rawItem, tags: undefined } }]));
    const morningQuery = compileHomeDeedQuery("الصباح");
    const eveningQuery = compileHomeDeedQuery("المساء");
    for (const surface of ["drawer", "shelf"]) {
      for (const morningId of [549, 551, 553]) {
        const d = homeDeedById.get(morningId);
        assert(Boolean(d), `Fixture homeIndex must contain morning deed #${morningId}`);
        assert(matchesHomeDeedQuery(d, morningQuery, surface) === true, `Home ${surface} query "الصباح" must match morning deed #${morningId}`);
        assert(matchesHomeDeedQuery(d, eveningQuery, surface) === false, `Home ${surface} query "المساء" must NOT cross-bleed onto morning deed #${morningId}`);
      }
      const d550 = homeDeedById.get(550);
      assert(Boolean(d550), "Fixture homeIndex must contain evening deed #550");
      assert(matchesHomeDeedQuery(d550, eveningQuery, surface) === true, `Home ${surface} query "المساء" must match evening deed #550`);
      assert(matchesHomeDeedQuery(d550, morningQuery, surface) === false, `Home ${surface} query "الصباح" must NOT cross-bleed onto evening deed #550`);
    }

    // Occasion shelf search: "مناسبة" and "مناسبة اليوم" match occasion deeds via formatShelfDeedSearchMeta
    const sampleOccasion = { ...allDeeds[0], isOccasion: true };
    const sampleNonOccasion = { ...allDeeds[0], isOccasion: false };
    assert(WorshipSchedule.formatShelfDeedSearchMeta(sampleOccasion).includes("مناسبة اليوم"), "formatShelfDeedSearchMeta must include 'مناسبة اليوم' when deed.isOccasion === true");
    assert(!WorshipSchedule.formatShelfDeedSearchMeta(sampleNonOccasion).includes("مناسبة اليوم"), "formatShelfDeedSearchMeta must omit 'مناسبة اليوم' when deed.isOccasion !== true");
    for (const occQueryText of ["مناسبة", "مناسبة اليوم"]) {
      const occQuery = compileHomeDeedQuery(occQueryText);
      assert(matchesHomeDeedQuery(sampleOccasion, occQuery, "shelf") === true, `Home shelf query ${JSON.stringify(occQueryText)} must match occasion deeds`);
      assert(matchesHomeDeedQuery(sampleNonOccasion, occQuery, "shelf") === false, `Home shelf query ${JSON.stringify(occQueryText)} must not match non-occasion deeds`);
    }
    assert(WorshipSchedule.formatShelfDeedSearchMeta({ id: "occ-bare", isOccasion: true }).includes("مناسبة اليوم") && WorshipSchedule.formatShelfDeedSearchMeta(null) === "", "formatShelfDeedSearchMeta must stay null-safe for occasion deeds without rawItem or execution_window");
  }

  // 3b. Unified Home shelf search metadata: Hijri months, bedtime, recurrence pills, subsection headings, and missing-rawItem safety
  {
    // Hijri month queries on untimed annual items via execution_window.label_ar
    const hijriMonthNames = ["محرم", "صفر", "ربيع الأول", "ربيع الثاني", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"];
    const annualWithMonth = allDeeds.filter(d => {
      const label = d.rawItem?.execution_window?.label_ar || "";
      return label && hijriMonthNames.some(m => normArSearch(label).includes(normArSearch(m)));
    });
    assert(annualWithMonth.length > 0, "Fixture homeIndex must contain deeds with Hijri months in execution_window.label_ar");
    let monthChecked = 0;
    for (const monthName of hijriMonthNames) {
      const normMonth = normArSearch(monthName);
      const expectedForMonth = annualWithMonth.filter(d => normArSearch(d.rawItem.execution_window.label_ar).includes(normMonth));
      if (!expectedForMonth.length) continue;
      const compiledMonth = compileHomeDeedQuery(monthName);
      for (const deed of expectedForMonth) {
        monthChecked++;
        assert(matchesHomeDeedQuery(deed, compiledMonth, "shelf") === true, `Shelf query ${JSON.stringify(monthName)} must match deed ${deed.id} (${deed.name}) via execution_window.label_ar (${deed.rawItem.execution_window.label_ar})`);
      }
    }
    assert(monthChecked >= 20, `Expected >= 20 Hijri-month shelf matches checked, got ${monthChecked}`);

    // Bedtime queries ('نوم' and 'قبل النوم') must match all bedtime-section deeds
    const bedtimeDeeds = allDeeds.filter(d => WorshipSchedule.getDailyUntimedSection(d) === "bedtime");
    assert(bedtimeDeeds.length > 0, "Fixture homeIndex must contain bedtime untimed deeds");
    for (const q of ["نوم", "قبل النوم"]) {
      const compiledBed = compileHomeDeedQuery(q);
      for (const deed of bedtimeDeeds) {
        assert(matchesHomeDeedQuery(deed, compiledBed, "shelf") === true, `Bedtime shelf query ${JSON.stringify(q)} must match bedtime deed ${deed.id} (${deed.name})`);
      }
    }

    // Subsection headings by devotional type + purpose_specific + bedtime
    const sectionFixtures = [
      { deed: { id: "s-pr", name: "صلاة يوم الأحد", kind: "صلوات ركعتية", rawItem: { type: "صلوات ركعتية" } }, heading: "صلوات" },
      { deed: { id: "s-du", name: "دعاء يوم الأحد", kind: "أدعية", rawItem: { type: "أدعية", execution_window: { label_ar: "ليلة ١٥ شعبان" } } }, heading: "أدعية" },
      { deed: { id: "s-zi", name: "زيارة يوم الأحد", kind: "زيارات وإذن دخول ووداع", rawItem: { type: "زيارات وإذن دخول ووداع" } }, heading: "زيارات" },
      { deed: { id: "s-dh", name: "تسبيح يومي", kind: "تسبيحات وتهليلات واستغفار", rawItem: { type: "تسبيحات وتهليلات واستغفار" } }, heading: "أذكار وتسبيحات" },
      { deed: { id: "s-am", name: "عمل مناسبة", kind: "أعمال ومناسك", rawItem: { type: "أعمال ومناسك" } }, heading: "أعمال ومناسك" },
      { deed: { id: "s-ps", name: "دعاء للرزق", kind: "أدعية", rawItem: { home_section: "purpose_specific" } }, heading: "أدعية لحاجات وأغراض محددة" },
      { deed: { id: "s-bd", name: "ذكر خفيف", kind: "ذكر", rawItem: { home_section: "bedtime" } }, heading: "قبل النوم" }
    ];
    for (const fx of sectionFixtures) {
      assert(WorshipSchedule.getDailyUntimedSectionLabel(fx.deed) === fx.heading, `getDailyUntimedSectionLabel(${fx.deed.id}) expected ${fx.heading}, got ${WorshipSchedule.getDailyUntimedSectionLabel(fx.deed)}`);
      assert(matchesHomeDeedQuery(fx.deed, compileHomeDeedQuery(fx.heading), "shelf") === true, `Subsection heading query ${JSON.stringify(fx.heading)} must match ${fx.deed.id}`);
    }
    // Arabic-Indic digit normalization in execution_window.label_ar ("١٥" -> "15")
    assert(matchesHomeDeedQuery(sectionFixtures[1].deed, compileHomeDeedQuery("15 شعبان"), "shelf") === true, "Shelf search metadata must normalize Arabic-Indic digits in execution_window.label_ar");

    // Defensive safety: deed without rawItem or execution_window must not throw and still index kind and section
    const minimalDeed = { id: "s-min", name: "تسبيح", kind: "ذكر" };
    const minimalMeta = WorshipSchedule.formatShelfDeedSearchMeta(minimalDeed);
    assert(minimalMeta.includes("ذكر") && minimalMeta.includes("أذكار وتسبيحات"), `formatShelfDeedSearchMeta must handle deeds without rawItem (got ${JSON.stringify(minimalMeta)})`);
    assert(WorshipSchedule.formatShelfDeedSearchMeta(null) === "", "Shelf metadata helper must safely return empty string for null deed");
  }

  // 3c. Round 41: proclitic lookup, broad tag guards, kunyah splitting, لعنة protection, symmetric synonyms, Home tags parity & pre-lazy onReady guard
  {
    const fullIndex = datasets?.index ?? readJson("data/mafatih_index.json");
    const discIndex = fullIndex.filter(it => (!it.entry_kind || it.entry_kind === "practice" || it.entry_kind === "reference_note") && (!it.content_status || it.content_status === "complete") && it.schedule_mode !== "excluded" && it.canonical_id == null);
    const searchIndexIds = (q) => {
      const spec = getSearchQuerySpec(q);
      return discIndex.filter(it => matchesItemSearchQuery(computeItemSearchFields(it), spec)).map(it => it.id);
    };

    // Declarative search parity, recall, inclusion, exclusion, and ranking tables (Rounds 41, 48, 49, 63)
    const runSorted = q => {
      const spec = getSearchQuerySpec(q);
      const matched = discIndex.filter(it => matchesItemSearchQuery(computeItemSearchFields(it), spec));
      return { spec, sorted: sortSearchMatches(matched, spec, it => computeItemSearchFields(it)._sTitle) };
    };
    const searchParityTable = [
      ["دعاء للفرج", "دعاء الفرج", { exact: 6 }],
      ["دعاء للافطار", "دعاء الإفطار", { min: 1 }],
      ["سجود للشكر", "سجود الشكر", { min: 1 }],
      ["توسيع للرزق", "توسيع الرزق", { min: 1 }],
      ["تفريج للكرب", "تفريج الكرب", { min: 1 }],
      ["ابو عبدالله", "أبو عبد الله", { min: 32 }],
      ["أبو عبدالله", "أبو عبد الله", { min: 32 }],
      ["ابوعبدالله", "أبو عبد الله", { min: 32 }],
      ["ابي عبدالله", "أبو عبد الله", { min: 32 }],
      ["جمادى الثانية", "جمادى الآخرة", { exact: 2 }],
      ["الإمام المهدي", "صاحب الزمان", {}],
      ["لليل", "ليل", { exact: 7 }],
      ["ولليل", "ليل", { exact: 7 }],
      ["لليلة", "ليلة", { exact: 52 }],
      ["للقاء", "لقاء", { exact: 1 }]
    ];
    for (const [q1, q2, opts] of searchParityTable) {
      const ids1 = searchIndexIds(q1), ids2 = searchIndexIds(q2);
      const countOk = opts.exact != null ? ids1.length === opts.exact : (opts.min != null ? ids1.length >= opts.min : true);
      assert(countOk && ids1.join(",") === ids2.join(","), `Search parity ${JSON.stringify(q1)} vs ${JSON.stringify(q2)} failed (${ids1.length} vs ${ids2.length})`);
    }

    const searchCountAndSetTable = [
      { q: "الفرج", min: 90, msg: 'Single-word "الفرج" must keep broad _sGlobal recall' },
      { q: "لعنة", exact: 0, msg: 'Protected lexeme "لعنة" must return 0 false hits' },
      { q: "التوحيد", exact: 7, include: [493], msg: 'Query "التوحيد" must return 7 hits including #493' },
      { q: "دعاء للحمل", min: 2, include: [524, 681], exclude: [124, 201, 205, 236], msg: 'Query "دعاء للحمل" must return pregnancy deeds and exclude Mawlid entries' },
      { q: "الحمل", min: 2, msg: "Pregnancy query 'الحمل' must return pregnancy/birth deeds" },
      { q: "دعاء للذرية", include: [524, 681], exclude: [124, 201, 205, 236], msg: 'Query "دعاء للذرية" must exclude Mawlid entries #124/#201/#205/#236' },
      { q: "دعاء يامن ارجوه", include: [104, 617], msg: "Joined vocative 'دعاء يامن ارجوه' must match #104 and #617" },
      { q: "قضاء الحاجة", min: 15, msg: "Query 'قضاء الحاجة' must restore broad recall via الحاجة/الحوائج symmetry" },
      { q: "أدعية الفرج", exact: 6, msg: "Query 'أدعية الفرج' must match 'دعاء الفرج' (6 hits)" },
      { q: "دعاء كميل لأمير المؤمنين", include: [51], msg: "Imam-attributed query must match #51" },
      { q: "دعاء الصباح لأمير المؤمنين", include: [50], msg: "Imam-attributed query must match #50" },
      { q: "زيارة الإمام الحسن المجتبى", include: [44], msg: "Query 'زيارة الإمام الحسن المجتبى' must match #44" },
      { q: "دعاء على الأعداء", include: [252, 500], msg: "Query 'دعاء على الأعداء' must match #252 and #500" },
      { q: "الولادة", exactIds: [124, 201, 205, 236, 524, 681], msg: 'Query "الولادة" must return all 6 birth entries' },
      { q: "دعاء السحور", exact: 7, exclude: [544, 614], msg: 'Query "دعاء السحور" must return 7 suhoor hits excluding #544/#614' },
      { q: "دعاء وقت السحر", exact: 7, exclude: [544, 614], msg: 'Query "دعاء وقت السحر" must return 7 suhoor hits excluding #544/#614' },
      { q: "أحراز", exclude: [628, 638, 639, 640, 641, 642], msg: 'Query "أحراز" must exclude non-hirz duas under "بعض الأحراز والأدعية الموجزة"' }
    ];
    for (const c of searchCountAndSetTable) {
      const ids = searchIndexIds(c.q);
      if (c.exact != null) assert(ids.length === c.exact, `${c.msg} (got ${ids.length})`);
      if (c.min != null) assert(ids.length >= c.min, `${c.msg} (got ${ids.length})`);
      if (c.exactIds) assert(ids.join(",") === c.exactIds.join(","), `${c.msg} (got ${JSON.stringify(ids)})`);
      if (c.include) assert(c.include.every(id => ids.includes(id)), `${c.msg} (got ${JSON.stringify(ids)})`);
      if (c.exclude) assert(!c.exclude.some(id => ids.includes(id)), `${c.msg} (got ${JSON.stringify(ids)})`);
    }
    assert(normArSearch("بنيامين") === "بنيامين" && normArSearch("يمن") === "يمن", "Vocative يامن split must stay anchored to word boundaries");
    const home702Row = readJson("data/mafatih_home_index.json").find(it => it.id === 702);
    assert(Boolean(home702Row && matchesItemSearchQuery(computeItemSearchFields(home702Row), getSearchQuerySpec("زكاة الفطرة"))), "Home index search parity: #702 must match 'زكاة الفطرة' via projected non-boilerplate about");

    for (const [softQ, reqIds] of [
      ["دعاء عند الإفطار", [135]], ["دعاء للحسد", [545]], ["دعاء للصداع", [510]], ["دعاء للحمى", [525, 532]],
      ["دعاء للشقيقة", [511]], ["دعاء للشفاء من المرض", [597, 598]], ["دعاء للعين والحسد", [545]], ["دعاء لوجع الرأس", [510]],
      ["أم داوود", [113]], ["دعاء بعد الفجر", [8, 426]], ["دعاء بعد الظهر", [4, 439]], ["دعاء بعد العصر", [5, 440]],
      ["دعاء بعد المغرب", [6, 442]], ["دعاء بعد العشاء", [7, 443]], ["زيارة أهل القبور", [331]], ["صلاة الهدية للميت", [470, 471]]
    ]) {
      const ids = searchIndexIds(softQ);
      assert(ids.length > 0 && reqIds.every(id => ids.includes(id)), `Natural dua query ${JSON.stringify(softQ)} must return relevant entries ${JSON.stringify(reqIds)}, got ${JSON.stringify(ids)}`);
    }
    for (const [q, firstId, afterIds, label] of [
      ["دعاء للسحر", 543, [141, 144], "rank anti-sorcery #543 ahead of Ramadan Sahar #141/#144"],
      ["دعاء للسفر", 645, [290], "rank travel practice #645 ahead of reference_note #290"],
      ["زيارة الكاظمين", 279, [277], "rank #279 first ahead of #277"]
    ]) {
      const ids = runSorted(q).sorted.map(it => it.id);
      assert(ids[0] === firstId && afterIds.every(aid => ids.indexOf(aid) === -1 || ids.indexOf(firstId) < ids.indexOf(aid)), `Query ${JSON.stringify(q)} must ${label}, got ${JSON.stringify(ids.slice(0, 6))}`);
    }
    {
      const { sorted: nightSorted } = runSorted("صلاة الليل");
      assert(nightSorted[0]?.type === "صلاة", `Sorted "صلاة الليل" top hit must be in صلاة, got #${nightSorted[0]?.id} (${nightSorted[0]?.type})`);
      const relGroupNames = Array.from(new Set(nightSorted.map(it => it.type || "أعمال أخرى")));
      assert(relGroupNames[0] === "صلاة", `Library relevance grouping for "صلاة الليل" must place صلاة first, got ${JSON.stringify(relGroupNames)}`);
    }

    // Home index tags parity (including #306 for الإمام المهدي / صاحب الزمان)
    assert(homeIndex.some(h => Array.isArray(h.tags) && h.tags.length > 0), "data/mafatih_home_index.json must include non-empty tags");
    assert(homeIndex.every(h => !("tags" in h) || (Array.isArray(h.tags) && h.tags.length > 0)), "data/mafatih_home_index.json must omit empty tags arrays");
    const homeIdSet = new Set(homeIndex.map(h => h.id));
    for (const hq of ["الإمام المهدي", "صاحب الزمان", "الجمعة", "التحصين", "الشفاء"]) {
      const compiled = compileHomeDeedQuery(hq);
      const spec = getSearchQuerySpec(hq);
      const drawerMatched = allDeeds.filter(d => matchesHomeDeedQuery(d, compiled, "drawer")).map(d => d.rawItem.id);
      const searchSubset = discIndex.filter(it => homeIdSet.has(it.id) && matchesItemSearchQuery(computeItemSearchFields(it), spec)).map(it => it.id);
      for (const reqId of searchSubset) {
        if (hq === "الإمام المهدي" || hq === "صاحب الزمان" || hq === "الجمعة" || hq === "التحصين" || hq === "الشفاء") {
          assert(drawerMatched.includes(reqId) || !homeIndex.find(x => x.id === reqId)?.tags, `Home query ${JSON.stringify(hq)} should recall tagged Home deed #${reqId}`);
        }
      }
      if (hq === "الإمام المهدي" || hq === "صاحب الزمان") {
        assert(drawerMatched.includes(306), `Home query ${JSON.stringify(hq)} must recall tagged morning deed #306`);
      }
    }

    // Round 68: Home index stripped-keyword recall parity & relevance ranking via sortHomeDeedMatches
    {
      const homeDiscItems = homeIndex.filter(h => h && !h.canonical_id);
      const homeDiscDeeds = homeDiscItems.map(h => ({ id: `m-${h.id}`, name: h.title, rawItem: h }));
      for (const hq of ["تعقيب", "بعد الصلاة", "أذكار", "ذكر", "صلاة", "فضائل", "تلاوة", "الصباح", "دعاء"]) {
        const compiled = compileHomeDeedQuery(hq);
        const spec = getSearchQuerySpec(hq);
        const fullIds = sortSearchMatches(
          discIndex.filter(it => homeIdSet.has(it.id) && matchesItemSearchQuery(computeItemSearchFields(it), spec)),
          spec,
          it => computeItemSearchFields(it)._sTitle
        ).map(it => it.id);
        const homeRawIds = sortSearchMatches(
          homeDiscItems.filter(h => matchesItemSearchQuery(computeItemSearchFields(h), spec)),
          spec,
          h => computeItemSearchFields(h)._sTitle
        ).map(h => h.id);
        assert(fullIds.length > 0 && homeRawIds.length === fullIds.length, `Home index recall parity for ${JSON.stringify(hq)} expected ${fullIds.length} hits, got ${homeRawIds.length}`);
        for (const reqId of fullIds) {
          assert(homeRawIds.includes(reqId), `Home index query ${JSON.stringify(hq)} missing deed #${reqId}`);
        }
        const homeFiltered = homeDiscDeeds.filter(d => matchesHomeDeedQuery(d, compiled, "drawer"));
        const homeRankedIds = sortHomeDeedMatches(homeFiltered, compiled).map(d => d.rawItem.id);
        assert(homeRankedIds[0] === fullIds[0], `Home relevance ranking for ${JSON.stringify(hq)} expected top hit #${fullIds[0]}, got #${homeRankedIds[0]}`);
      }
    }

    // Round 68: Arabic normalization, morphological variants, vocative يا, homonyms, and ranking
    {
      for (const q of [
        "هم وغم", "دعا كميل", "دعا الصباح", "زياره عاشورا", "دعا البها", "دعا الفرج",
        "هموم", "غموم", "كروب", "ذنب", "بلايا", "ظالمين", "مؤمن", "صحة",
        "ياحسين", "يامهدي", "ياعلي", "يا حسين", "يا زهراء", "حرز النور"
      ]) {
        assert(runSorted(q).sorted.length > 0, `Arabic search variant ${JSON.stringify(q)} must return non-empty matches`);
      }
      for (const sq of ["وللسحر", "فللسحر"]) {
        const { spec, sorted } = runSorted(sq);
        const ids = sorted.map(it => it.id).sort((a, b) => a - b);
        assert(spec.hasProcliticSorcery === true && JSON.stringify(ids) === JSON.stringify([543, 544]), `Query ${JSON.stringify(sq)} must set hasProcliticSorcery=true and return exact [543, 544], got ${JSON.stringify(ids)}`);
      }
      const hasanRes = runSorted("الحسن المجتبى");
      assert(hasanRes.sorted.length > 0, 'Query "الحسن المجتبى" must return Imam Hasan al-Mujtaba deeds');
      for (const askariId of [636, 33, 293, 48, 459]) {
        assert(!hasanRes.sorted.some(it => it.id === askariId), `Query "الحسن المجتبى" must exclude Imam Hasan al-Askari deed #${askariId}`);
      }
      const hamlIds = runSorted("حمل").sorted.map(it => it.id);
      assert(hamlIds.includes(681) && hamlIds.includes(524) && !hamlIds.includes(346), `Query "حمل" must include pregnancy practices #681/#524 and exclude funeral-carrying #346, got ${JSON.stringify(hamlIds.slice(0, 5))}`);
      assert(runSorted("آداب حمل الجنازة").sorted[0]?.id === 346, 'Verbatim reference_note query "آداب حمل الجنازة" must keep #346 first');
      assert(runSorted("دعاء الفرج").sorted.some(it => it.id === 307), 'Query "دعاء الفرج" must include #307');
      assert(runSorted("حرز النور").sorted.some(it => it.id === 67), 'Query "حرز النور" must include #67');
    }

    // Pre-lazy onReady guard: rawQuery comparison survives normArSearch divergence ("ليلة ١٩", "دعاء ابن", "ابوالفضل", "آلام", "كميل.")
    for (const rawQ of ["ليلة ١٩", "دعاء ابن", "ابوالفضل", "آلام", "كميل."]) {
      const compiled = compileHomeDeedQuery(`  ${rawQ}  `);
      assert(compiled && compiled.rawQuery === rawQ, `compileHomeDeedQuery(${JSON.stringify(rawQ)}) must store trimmed rawQuery`);
    }
  }

  // 4. Grid containment, template cloning, synchronous shelf toolbar, and cancellable frame batching
  {
    const calendarJs = readText("assets/js/pages/calendar.js");
    const cardFn = calendarJs.match(/function createGlobalSearchCard\(it\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
    const appendFn = calendarJs.match(/function appendNextGlobalSearchPage\(\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
    const loadMoreBind = calendarJs.match(/bindOnClick\("#globalSearchLoadMoreBtn"[\s\S]*?\n\}\);/)?.[0] || "";
    assert(Boolean(cardFn), "calendar.js must define createGlobalSearchCard(it)");
    assert(Boolean(appendFn), "calendar.js must define appendNextGlobalSearchPage()");
    assert(Boolean(loadMoreBind), "#globalSearchLoadMoreBtn handler must exist");
    runSourceChecks(assert, { cardFn, appendFn, loadMoreBind }, [
      { file: "cardFn", mustInclude: [["cloneNode(true)", "createGlobalSearchCard must clone a cached DOM template"], [".textContent", "createGlobalSearchCard must set textContent on .lib-title and .lib-meta"]], mustExclude: [[".innerHTML", "createGlobalSearchCard must NOT use btn.innerHTML"]] },
      { file: "appendFn", mustInclude: [["grid.childElementCount", "appendNextGlobalSearchPage must use grid.childElementCount"], ["appendNodesInFrames(", "appendNextGlobalSearchPage must use shared appendNodesInFrames helper"]], mustExclude: [['querySelectorAll(".gs-card")', "appendNextGlobalSearchPage must NOT scan grid.querySelectorAll('.gs-card')"]] },
      { file: "loadMoreBind", mustExclude: [['querySelectorAll(".gs-card")', "#globalSearchLoadMoreBtn handler must NOT scan grid.querySelectorAll('.gs-card')"]] }
    ]);

    const mobileBatchSize = Number(timesSectionsJs.match(/const SHELF_MOBILE_INITIAL_BATCH_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    const desktopBatchSize = Number(timesSectionsJs.match(/const SHELF_DESKTOP_INITIAL_BATCH_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    const shelfChunkSize = Number(timesSectionsJs.match(/const SHELF_CHUNK_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    assert(mobileBatchSize >= 8 && mobileBatchSize <= 12 && desktopBatchSize >= 60 && shelfChunkSize >= 4 && shelfChunkSize <= 12, `times-sections.js shelf batch thresholds must be 8-12 mobile / >=60 desktop / 4-12 chunk so mobile expansion streams via appendNodesInFrames (got ${mobileBatchSize}/${desktopBatchSize}/${shelfChunkSize})`);

    const timesInteractionsSrc = readText("assets/js/pages/times-interactions.js");
    const drawerInitialBatchSize = Number(timesInteractionsSrc.match(/const DRAWER_INITIAL_BATCH_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    assert(drawerInitialBatchSize >= 8 && drawerInitialBatchSize <= 14, `times-interactions.js DRAWER_INITIAL_BATCH_SIZE must be 8-14 so prayer drawers mount a viewport-filling initial batch and stream off-screen rows via rAF (got ${drawerInitialBatchSize})`);

    // 4e. Runtime check: pre-mounted synchronous toolbar hydrates in place without duplicating node & preserves early input
    await withMockEnv({ dom: { doc: mockDoc } }, () => {
      const panel = mockDoc.createElement("div"), grid = mockDoc.createElement("div");
      panel.appendChild(grid);
      const toolbarCfg = { extraClass: "anytime-shelf-toolbar", placeholder: "بحث في اليوم...", ariaLabel: "البحث في أعمال ومناسبات اليوم" };
      const preBar = createDeedFilterToolbarShell(toolbarCfg);
      panel.insertBefore(preBar, grid);
      const earlyInput = preBar.querySelector(".w-drawer-search-input");
      if (earlyInput) earlyInput.value = "عهد";
      const shelfFilter = { query: "", remainingOnly: false };
      let changeCalls = 0;
      const hydratedBar = syncDeedFilterToolbar(panel, grid, true, shelfFilter, { ...toolbarCfg, toolbar: preBar, onChange: () => { changeCalls++; } });
      assert(hydratedBar === preBar, "syncDeedFilterToolbar must hydrate pre-mounted .anytime-shelf-toolbar in place");
      assert(panel.children.length === 2 && panel.children[0] === preBar && panel.children[1] === grid, "In-place toolbar hydration must not insert duplicate toolbar elements");
      assert(shelfFilter.query === "عهد", "In-place toolbar hydration must preserve early user input typed before times-interactions.js resolved");
      hydratedBar._debouncedNotify?.cancel?.();
      assert(changeCalls === 0, "Adopted early input must remain debounced");
    });

    // 4f. Runtime check: appendNodesInFrames synchronous initial slice, rAF chunks, and clean cancellation
    {
      const renderIdxNode = n => { const node = mockDoc.createElement("div"); node.dataset.idx = String(n); return node; };
      await withMockEnv(
        { dom: { doc: mockDoc }, frames: true },
        ({ frames: chunkFrames }) => {
          const container = mockDoc.createElement("div");
          mockDoc.body.appendChild(container);
          const items = Array.from({ length: 10 }, (_, idx) => idx);
          let completed = 0;
          const cancel = appendNodesInFrames(container, items, { initialCount: 4, chunkSize: 3, renderNode: renderIdxNode, onComplete: () => { completed++; } });
          assert(container.children.length === 4, `appendNodesInFrames must insert initialCount (4) synchronously (got ${container.children.length})`);
          assert(completed === 0, "onComplete must not fire before remaining chunks finish");
          assert(chunkFrames.flushNext(), "First rAF chunk must be scheduled");
          assert(container.children.length === 7, `First rAF chunk must append chunkSize (3) nodes (got ${container.children.length})`);
          assert(chunkFrames.flushNext(), "Second rAF chunk must be scheduled");
          assert(container.children.length === 10 && completed === 1, "Final rAF chunk must complete all 10 nodes and fire onComplete once");
          const mountedOrder = container.children.map(c => Number(c.dataset.idx));
          assert(mountedOrder.join(",") === "0,1,2,3,4,5,6,7,8,9", `Mounted order must have 0 duplicates or gaps (got ${mountedOrder.join(",")})`);
          cancel();

          const container2 = mockDoc.createElement("div");
          mockDoc.body.appendChild(container2);
          let completed2 = 0;
          const cancel2 = appendNodesInFrames(container2, items, { initialCount: 3, chunkSize: 3, renderNode: renderIdxNode, onComplete: () => { completed2++; } });
          assert(container2.children.length === 3, "Initial slice of cancelled batch must mount 3 nodes");
          cancel2();
          assert(chunkFrames.getPendingCount() === 0, "cancel() must remove scheduled rAF frame via cancelAnimationFrame");
          while (chunkFrames.flushNext()) {}
          assert(container2.children.length === 3 && completed2 === 0, "Cancelled batch must not append any further nodes or fire onComplete");

          // 4g. Runtime check: cancelNodeBatch & reconcileNodesInFrames (empty, populated, mid-batch cancel, fragment fallback)
          const c3 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c3);
          let c3Cancelled = 0;
          reconcileNodesInFrames(c3, items, {
            initialCount: 4,
            chunkSize: 3,
            renderNode: renderIdxNode,
            onCancel: () => { c3Cancelled++; }
          });
          assert(c3.children.length === 4 && typeof c3._cancelBatch === "function", "reconcileNodesInFrames must mount initial slice and attach cancel handle");
          assert(cancelNodeBatch(c3) === true && c3._cancelBatch === null && c3Cancelled === 1, "cancelNodeBatch must clear handle, run onCancel mid-batch, and return true");
          assert(cancelNodeBatch(c3) === false, "cancelNodeBatch must return false when no batch is active");
          while (chunkFrames.flushNext()) {}
          assert(c3.children.length === 4, "Cancelled reconcileNodesInFrames batch must not append further nodes");

          const c4 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c4);
          c4.appendChild(renderIdxNode(99));
          let reconcileCalls = 0;
          const fakeReconcile = (el, nodes) => {
            reconcileCalls++;
            el.children.length = 0;
            for (const n of nodes) el.appendChild(n);
          };
          reconcileNodesInFrames(c4, items.slice(0, 7), {
            initialCount: 3,
            chunkSize: 2,
            renderNode: renderIdxNode,
            reconcile: fakeReconcile
          });
          assert(reconcileCalls === 1 && c4.children.length === 3, "Populated container must reconcile initial slice before streaming tail");
          while (chunkFrames.flushNext()) {}
          assert(c4.children.length === 7 && c4._cancelBatch === null, "Populated container must stream remaining tail items and clear cancel handle");

          const c5 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c5);
          reconcileNodesInFrames(c5, items.slice(0, 3), {
            initialCount: 5,
            renderNode: renderIdxNode,
            useFragmentWhenEmpty: true
          });
          assert(c5.children.length === 3, "Empty container below initialCount with useFragmentWhenEmpty must commit via DocumentFragment");

          // 4h. Runtime check: reconcileDeedRowList reuses existing header & item nodes, streams chunks, and cancels cleanly
          const c6 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c6);
          const reusedHeader = mockDoc.createElement("div");
          reusedHeader.dataset.group = "g1";
          const reusedRow = mockDoc.createElement("div");
          reusedRow.dataset.itemId = "i1";
          c6.appendChild(reusedHeader);
          c6.appendChild(reusedRow);
          const deedItems = [
            { id: "i1", group: "g1" },
            { id: "i2", group: "g1" },
            { id: "i3", group: "g2" },
            { id: "i4", group: "g2" }
          ];
          let c6Done = 0;
          reconcileDeedRowList(c6, deedItems, {
            getExistingHeaderKey: child => child.dataset?.group || "",
            getExistingItemKey: child => child.dataset?.itemId || "",
            buildSpecs: (list, { takeExistingHeader, takeExistingItem }) => {
              let lastG = null;
              const specs = [];
              for (const it of list) {
                if (it.group !== lastG) {
                  lastG = it.group;
                  specs.push({ type: "header", group: it.group, existing: takeExistingHeader(it.group) });
                }
                specs.push({ type: "item", item: it, existing: takeExistingItem(it.id) });
              }
              return specs;
            },
            renderHeader: spec => {
              if (spec.existing) return spec.existing;
              const h = mockDoc.createElement("div");
              h.dataset.group = spec.group;
              return h;
            },
            renderItem: spec => {
              if (spec.existing) return spec.existing;
              const r = mockDoc.createElement("div");
              r.dataset.itemId = spec.item.id;
              return r;
            },
            initialCount: 3,
            chunkSize: 2,
            reconcile: fakeReconcile,
            onComplete: () => { c6Done++; }
          });
          assert(c6.children.length === 3 && c6.children[0] === reusedHeader && c6.children[1] === reusedRow, "reconcileDeedRowList must reuse existing header and row nodes in initial slice");
          while (chunkFrames.flushNext()) {}
          assert(c6.children.length === 6 && c6Done === 1 && c6._cancelBatch === null, "reconcileDeedRowList must stream remaining grouped specs and fire onComplete");

          // 4i. Runtime check: populateDrawerList mounts viewport-filling initial batch in 1 DocumentFragment, streams off-screen rows via rAF, cancels cleanly mid-stream on filter/close, and reuses nodes on warm refresh
          const largeDrawerPanel = mockDoc.createElement("div");
          largeDrawerPanel.hidden = true;
          const largeDrawerList = mockDoc.createElement("ul");
          largeDrawerPanel.appendChild(largeDrawerList);
          mockDoc.body.appendChild(largeDrawerPanel);
          const largeDrawerBtn = mockDoc.createElement("button");
          const largeDrawerDeeds = allDeeds.slice(0, 28);
          const largeDrawerFilter = { query: "", remainingOnly: false };
          const largeDrawerCtx = {
            worshipRenderState: { openDrawers: new Set(["subh"]) },
            getDrawerDeedId: d => d.id,
            getDrawerFilterState: () => largeDrawerFilter,
            transitionContainerSafely: (_c, fn) => fn(),
            reconcileChildOrder: fakeReconcile,
            openTimesDeed: () => {}
          };
          const origCreateFrag = mockDoc.createDocumentFragment.bind(mockDoc);
          let drawerFragCount = 0;
          withPatched(mockDoc, { createDocumentFragment: () => { drawerFragCount++; return origCreateFrag(); } }, () => {
            populateDrawerList(largeDrawerPanel, largeDrawerList, largeDrawerDeeds, largeDrawerBtn, { dateKey: "1447-07-02", stationId: "subh" }, largeDrawerCtx);
          });
          const initialChildCount = largeDrawerList.children.length;
          const initialRowCount = largeDrawerList.children.filter(c => c.className === "w-drawer-item-row").length;
          assert(drawerFragCount === 1 && initialChildCount === drawerInitialBatchSize && initialRowCount > 0 && initialRowCount < largeDrawerDeeds.length && chunkFrames.getPendingCount() > 0 && typeof largeDrawerList._cancelBatch === "function", `populateDrawerList must mount initial ${drawerInitialBatchSize} specs in 1 DocumentFragment and stream remaining rows via rAF (frags=${drawerFragCount}, initialChildren=${initialChildCount}, initialRows=${initialRowCount}, pendingRaf=${chunkFrames.getPendingCount()})`);
          while (chunkFrames.flushNext()) {}
          const mountedRowCount = largeDrawerList.children.filter(c => c.className === "w-drawer-item-row").length;
          assert(mountedRowCount === largeDrawerDeeds.length && largeDrawerList._cancelBatch === null, `populateDrawerList must complete all ${largeDrawerDeeds.length} prayer drawer rows after rAF chunks flush (rows=${mountedRowCount}, hasCancel=${Boolean(largeDrawerList._cancelBatch)})`);
          // Warm unchanged reopen hits _renderSig fast path with 0 rAF callbacks
          populateDrawerList(largeDrawerPanel, largeDrawerList, largeDrawerDeeds, largeDrawerBtn, { dateKey: "1447-07-02", stationId: "subh" }, largeDrawerCtx);
          assert(chunkFrames.getPendingCount() === 0 && !largeDrawerList._cancelBatch, "Re-opening an unchanged prayer drawer must hit _renderSig fast path with 0 rAF callbacks");
          // Warm dateKey refresh reuses existing row DOM nodes
          const firstRowBeforeRefresh = largeDrawerList.children.find(c => c.className === "w-drawer-item-row");
          populateDrawerList(largeDrawerPanel, largeDrawerList, largeDrawerDeeds, largeDrawerBtn, { dateKey: "1447-07-03", stationId: "subh" }, largeDrawerCtx);
          while (chunkFrames.flushNext()) {}
          const firstRowAfterRefresh = largeDrawerList.children.find(c => c.className === "w-drawer-item-row");
          assert(firstRowAfterRefresh === firstRowBeforeRefresh && largeDrawerList.children.filter(c => c.className === "w-drawer-item-row").length === largeDrawerDeeds.length, "Re-populating an already mounted prayer drawer must reuse existing row DOM nodes");
          // Mid-stream cancel & re-filter cleanly aborts pending rAF chunks
          const cancelDrawerPanel = mockDoc.createElement("div");
          const cancelDrawerList = mockDoc.createElement("ul");
          cancelDrawerPanel.appendChild(cancelDrawerList);
          mockDoc.body.appendChild(cancelDrawerPanel);
          const cancelFilter = { query: "", remainingOnly: false };
          const cancelCtx = { ...largeDrawerCtx, getDrawerFilterState: () => cancelFilter };
          populateDrawerList(cancelDrawerPanel, cancelDrawerList, largeDrawerDeeds, largeDrawerBtn, { dateKey: "1447-07-02", stationId: "subh" }, cancelCtx);
          assert(typeof cancelDrawerList._cancelBatch === "function" && chunkFrames.getPendingCount() > 0, "Fresh 28-deed drawer must have active rAF batch before mid-stream filter");
          cancelFilter.query = largeDrawerDeeds[0].name;
          populateDrawerList(cancelDrawerPanel, cancelDrawerList, largeDrawerDeeds, largeDrawerBtn, { dateKey: "1447-07-02", stationId: "subh" }, cancelCtx);
          while (chunkFrames.flushNext()) {}
          const filteredRows = cancelDrawerList.children.filter(c => c.className === "w-drawer-item-row");
          assert(filteredRows.length >= 1 && filteredRows.length < largeDrawerDeeds.length && !cancelDrawerList._cancelBatch, `Filtering mid-stream must cancel stale batch and mount only matching rows (got ${filteredRows.length})`);
        }
      );
    }
  }

  // Zero-reflow chrome height sync & sticky clock lastVisible regression check
  {
    const stateSrc = readText("assets/js/state.js");
    runSourceChecks(assert, [
      { file: "assets/js/pages/times.js", mustInclude: [['stickyClockState.lastVisible = bar.classList.contains("is-visible");', "times.js initStickyClockObserver must initialize stickyClockState.lastVisible from DOM classList"]], mustExclude: [["stickyClockState.lastVisible = null;", "times.js initStickyClockObserver must initialize stickyClockState.lastVisible from DOM classList"]] },
      { file: "assets/js/shell-dom.js", mustInclude: ["observedStickyClockH: 0", "function syncChromeHeightsFromCache()", "if (chromeSyncState.resizeObserver) syncChromeHeightsFromCache();"].map(t => [t, "shell-dom.js must cache observedStickyClockH in ResizeObserver and commit cached heights in scheduleChromeHeightSync()"]) }
    ]);
    let rectCalls = 0;
    const makeChromeEl = (id, h, visible = true) => {
      const el = createMockElement("div", id);
      if (visible) el.classList.add("is-visible");
      el.getBoundingClientRect = () => { rectCalls++; return { height: h }; };
      return el;
    };
    const appBarEl = makeChromeEl("appBar", 56, true);
    const stickyEl = makeChromeEl("stickyClockBar", 44, false);
    const bottomEl = makeChromeEl("bottomNav", 69, true);
    const makeStyleMock = () => {
      const props = new Map();
      let setCount = 0;
      let paddingBottomWrites = 0;
      let _paddingBottom = "";
      return {
        props,
        get setCount() { return setCount; },
        get paddingBottomWrites() { return paddingBottomWrites; },
        style: {
          setProperty(k, v) { setCount++; props.set(k, v); },
          getPropertyValue(k) { return props.get(k) || ""; },
          get paddingBottom() { return _paddingBottom; },
          set paddingBottom(v) { paddingBottomWrites++; _paddingBottom = v; }
        }
      };
    };
    const wrapMock = makeStyleMock();
    const snackMock = makeStyleMock();
    const adhanMock = makeStyleMock();
    const rootStyle = new Map();
    let rootScrollTopWrites = 0;
    let rootScrollBottomWrites = 0;
    let _scrollPaddingTop = "";
    let _scrollPaddingBottom = "";
    const mockRoot = {
      style: {
        setProperty: (k, v) => rootStyle.set(k, v),
        get scrollPaddingTop() { return _scrollPaddingTop; },
        set scrollPaddingTop(v) { rootScrollTopWrites++; _scrollPaddingTop = v; },
        get scrollPaddingBottom() { return _scrollPaddingBottom; },
        set scrollPaddingBottom(v) { rootScrollBottomWrites++; _scrollPaddingBottom = v; }
      }
    };
    const chromeRo = createMockResizeObserver();
    const chromeFrames = createFakeFrameScheduler();
    const { result: syncApi } = runInVmSandbox(
      `${stripEsmSyntax(readText("assets/js/shell-dom.js").match(/const BOTTOM_NAV_DOCK_MAX_WIDTH = \d+;[\s\S]*?function isNodeInsideContainer/)?.[0].replace(/function isNodeInsideContainer$/, "") || "")}
      ({ initChromeHeightSync, scheduleChromeHeightSync, onChromeHeightChange, chromeSyncState });`,
      {
        document: {
          documentElement: mockRoot,
          getElementById: id => (id === "appBar" ? appBarEl : id === "stickyClockBar" ? stickyEl : id === "bottomNav" ? bottomEl : id === "snack" ? snackMock : id === "adhanBanner" ? adhanMock : null),
          querySelector: sel => (sel === ".wrap" ? wrapMock : null),
          querySelectorAll: () => []
        },
        window: createMockEventTarget({
          innerWidth: 412,
          matchMedia: q => ({
            matches: q.includes("400px") ? false : (q.includes("639px") || q.includes("839px"))
          }),
          getComputedStyle: () => ({ display: "flex", visibility: "visible" })
        }),
        ResizeObserver: chromeRo.MockResizeObserver,
        isDesktopViewport: () => false,
        requestAnimationFrame: chromeFrames.requestAnimationFrame,
        cancelAnimationFrame: chromeFrames.cancelAnimationFrame
      },
      { filename: "assets/js/shell-dom.js#chrome-height-sync" }
    );
    let chromeChangeNotifications = 0;
    syncApi.onChromeHeightChange(() => { chromeChangeNotifications++; });
    syncApi.initChromeHeightSync();
    // Steady-state mobile boot at 412x823 (appBar=56, bottomNav=69) must perform zero DOM style writes and zero subscriber notifications
    chromeRo.trigger([
      { target: appBarEl, borderBoxSize: [{ blockSize: 56 }] },
      { target: stickyEl, borderBoxSize: [{ blockSize: 44 }] },
      { target: bottomEl, borderBoxSize: [{ blockSize: 69 }] }
    ]);
    chromeFrames.flush();
    assert(wrapMock.setCount === 0 && wrapMock.paddingBottomWrites === 0 && snackMock.setCount === 0 && adhanMock.setCount === 0 && rootScrollTopWrites === 0 && rootScrollBottomWrites === 0 && chromeChangeNotifications === 0, `Steady-state 412x823 boot must produce zero style writes and zero subscriber notifications (wrapSet=${wrapMock.setCount}, wrapPad=${wrapMock.paddingBottomWrites}, snack=${snackMock.setCount}, rootTop=${rootScrollTopWrites}, rootBot=${rootScrollBottomWrites}, notify=${chromeChangeNotifications})`);
    // Non-default bottomNav height must update .wrap via non-inherited paddingBottom (never --bottom-nav-h) and clear when returning to default
    chromeRo.trigger([{ target: bottomEl, borderBoxSize: [{ blockSize: 76 }] }]);
    chromeFrames.flush();
    assert(wrapMock.setCount === 0 && !wrapMock.props.has("--bottom-nav-h") && String(wrapMock.style.paddingBottom || "").includes("76px") && snackMock.props.get("--bottom-nav-h") === "76px" && adhanMock.props.get("--bottom-nav-h") === "76px", `Non-default bottomNav height must set non-inherited wrap.style.paddingBottom (never --bottom-nav-h on .wrap) and update #snack/#adhanBanner`);
    chromeRo.trigger([{ target: bottomEl, borderBoxSize: [{ blockSize: 69 }] }]);
    chromeFrames.flush();
    assert(wrapMock.style.paddingBottom === "", `Returning bottomNav to default 69px must clear wrap.style.paddingBottom to "", got "${wrapMock.style.paddingBottom}"`);
    stickyEl.classList.toggle("is-visible", true);
    syncApi.scheduleChromeHeightSync();
    chromeFrames.flush();
    assert(syncApi.chromeSyncState.lastStickyClockH === 44 && String(mockRoot.style.scrollPaddingTop || "").includes("44px"), `Expected lastStickyClockH=44 from cached ResizeObserver height, got ${syncApi.chromeSyncState.lastStickyClockH}`);
    stickyEl.classList.toggle("is-visible", false);
    syncApi.scheduleChromeHeightSync();
    chromeFrames.flush();
    assert(syncApi.chromeSyncState.lastStickyClockH === 0, `Expected lastStickyClockH=0 when hidden, got ${syncApi.chromeSyncState.lastStickyClockH}`);
    assert(rectCalls === 0, `Expected 0 getBoundingClientRect() calls during boot and sticky clock toggles when ResizeObserver is active, got ${rectCalls}`);
  }

  // Runtime check: aml.js ResizeObserver reader height observation (zero scrollHeight reads on boot/update/resize + fallback)
  {
    const amlSrc = readText("assets/js/pages/aml.js");
    const shellSrc = readText("assets/js/shell-dom.js");
    const borderBoxHelper = stripEsmSyntax(shellSrc.match(/export function readEntryBorderBoxHeight\([\s\S]*?\n\}/)?.[0] || "");
    const readerMetricsBlock = amlSrc.match(/let cachedReaderMaxScroll = -1;[\s\S]*?function scrollReaderTo\(/)?.[0]?.replace(/function scrollReaderTo\($/, "") || "";
    const readerProgressBlock = amlSrc.match(/function resetReaderProgressUI\(\)[\s\S]*?function captureReaderScrollRatio\(/)?.[0]?.replace(/function captureReaderScrollRatio\($/, "") || "";
    assert(borderBoxHelper && readerMetricsBlock && readerProgressBlock, "aml.js and shell-dom.js must contain reader scroll metrics, border-box helper, and progress UI blocks");

    let scrollHeightReads = 0;
    let mockInnerHeight = 800;
    const readerRo = createMockResizeObserver();
    const barEl = { hidden: true, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const fillEl = { style: { transform: "" } };
    const pctEl = { hidden: true, textContent: "0%" };
    const docEl = {
      clientHeight: 800,
      get scrollHeight() { scrollHeightReads++; return 2400; }
    };
    const mockState = { activeReader: { item: { id: 51 }, textLength: 1200 } };
    const makeReaderRoGlobals = (overrides = {}) => ({
      state: mockState,
      READING_PROGRESS_MIN_CHARS: 400,
      READER_AUTOSCROLL_TEXT_THROTTLE_MS: 250,
      readerAutoScrollRunning: false,
      readerProgressRafId: null,
      readerScrollRafId: null,
      lastReaderProgressHidden: null,
      lastReaderProgressPct: -1,
      lastReaderProgressTextTs: 0,
      lastReaderProgressTransform: "",
      lastReaderScrollTopBtnHidden: null,
      cancelRaf: () => null,
      getReaderScrollTop: () => 400,
      getReaderUiEls: () => ({ bar: barEl, fill: fillEl, pctEl }),
      $: () => null,
      document: { documentElement: docEl },
      window: { get innerHeight() { return mockInnerHeight; } },
      ResizeObserver: readerRo.MockResizeObserver,
      requestAnimationFrame: fn => { fn(); return 1; },
      ...overrides
    });
    const { result: roApi } = runInVmSandbox(
      `${borderBoxHelper}\n${readerMetricsBlock}\n${readerProgressBlock}\n({ ensureReaderResizeObserver, resetReaderProgressUI, refreshReaderScrollMetrics, getReaderMaxScroll, syncReaderProgressFromObservedHeight, updateReaderProgressUI });`,
      makeReaderRoGlobals(),
      { filename: "assets/js/pages/aml.js#reader-resize-observer" }
    );
    roApi.resetReaderProgressUI();
    assert(roApi.ensureReaderResizeObserver() === true && readerRo.observed.length === 1 && readerRo.observed[0] === docEl, "aml.js must attach ResizeObserver to document.documentElement");
    assert(scrollHeightReads === 0, `aml.js boot with ResizeObserver must perform 0 scrollHeight reads (got ${scrollHeightReads})`);
    // Long deed post-layout observation
    readerRo.trigger([{ borderBoxSize: [{ blockSize: 2400 }] }]);
    assert(barEl.hidden === false && pctEl.textContent === "25%", `Long deed ResizeObserver callback must reveal progress bar at 25% (hidden=${barEl.hidden}, pct=${pctEl.textContent})`);
    // Accordion expand increases height
    readerRo.trigger([{ borderBoxSize: [{ blockSize: 2800 }] }]);
    assert(pctEl.textContent === "20%", `Accordion ResizeObserver update must recompute progress to 20% (got ${pctEl.textContent})`);
    // Vertical-only resize recomputes from cached observed height with 0 scrollHeight reads
    mockInnerHeight = 1200;
    roApi.refreshReaderScrollMetrics();
    assert(pctEl.textContent === "25%" && scrollHeightReads === 0, `Vertical resize must recompute cachedReaderMaxScroll without scrollHeight reads (pct=${pctEl.textContent}, reads=${scrollHeightReads})`);
    // Short deed stays hidden
    mockState.activeReader = { item: { id: 99 }, textLength: 150 };
    roApi.resetReaderProgressUI();
    readerRo.trigger([{ borderBoxSize: [{ blockSize: 700 }] }]);
    assert(barEl.hidden === true && pctEl.hidden === true && scrollHeightReads === 0, "Short deed must keep progress bar hidden with 0 scrollHeight reads");

    // Fallback when ResizeObserver is absent
    scrollHeightReads = 0;
    const { result: fbApi } = runInVmSandbox(
      `${borderBoxHelper}\n${readerMetricsBlock}\n${readerProgressBlock}\n({ ensureReaderResizeObserver, refreshReaderScrollMetrics });`,
      makeReaderRoGlobals({
        state: { activeReader: { item: { id: 51 }, textLength: 1200 } },
        window: { innerHeight: 800 },
        ResizeObserver: undefined
      }),
      { filename: "assets/js/pages/aml.js#reader-resize-observer-fallback" }
    );
    assert(fbApi.ensureReaderResizeObserver() === false, "ensureReaderResizeObserver must return false when ResizeObserver is unavailable");
    fbApi.refreshReaderScrollMetrics();
    assert(scrollHeightReads === 1 && barEl.hidden === false, `Fallback path without ResizeObserver must read scrollHeight once and update progress (reads=${scrollHeightReads})`);
  }

  // Runtime check: schedulePostPaintFrame + scheduleCloseFocusRestore + scheduleElementFocus cancellation
  {
    const shellSrc = readText("assets/js/shell-dom.js");
    const helpersBlock = stripEsmSyntax(shellSrc.match(/export function schedulePostPaintFrame\(fn\)[\s\S]*?function resolveFocusCandidate\(/)?.[0]?.replace(/function resolveFocusCandidate\($/, "") || "");
    assert(helpersBlock, "shell-dom.js must export schedulePostPaintFrame, scheduleCloseFocusRestore, and scheduleElementFocus");
    const frames = createFakeFrameScheduler();
    const timers = createFakeTimerScheduler();
    let focused = null;
    const { result: frameApi } = runInVmSandbox(
      `${helpersBlock}\n({ schedulePostPaintFrame, scheduleCloseFocusRestore, scheduleElementFocus });`,
      {
        process: undefined,
        document: { hidden: false, visibilityState: "visible" },
        requestAnimationFrame: frames.requestAnimationFrame,
        cancelRaf: id => { frames.cancelAnimationFrame(id); },
        setTimeout: timers.setTimeout,
        clearTimer: id => { timers.clearTimeout(id); return null; },
        pickFirstFocusableCandidate: list => (list || []).find(Boolean) || null,
        focusElementSafely: el => { focused = el; return true; }
      },
      { filename: "assets/js/shell-dom.js#post-paint-helpers" }
    );
    let ranFirst = 0, ranSecond = 0;
    const cancelFirst = frameApi.schedulePostPaintFrame(() => { ranFirst++; });
    assert(ranFirst === 0 && frames.getPendingCount() === 1 && timers.timers.size === 0, "schedulePostPaintFrame must defer onto rAF first when visible");
    cancelFirst();
    const cancelSecond = frameApi.schedulePostPaintFrame(() => { ranSecond++; });
    frames.flushNext();
    assert(ranFirst === 0 && ranSecond === 0 && timers.timers.size === 1, "schedulePostPaintFrame must yield from rAF to setTimeout(0) after paint");
    timers.flushAll();
    assert(ranFirst === 0 && ranSecond === 1, "Cancelled schedulePostPaintFrame must not run while latest callback runs once");
    cancelSecond();

    const btn = { id: "locBtn" };
    const cancelFocus = frameApi.scheduleCloseFocusRestore([btn], () => true);
    assert(focused === null && frames.getPendingCount() === 1, "scheduleCloseFocusRestore must defer focus onto rAF");
    cancelFocus();
    frames.flushNext();
    assert(focused === null, "Cancelled scheduleCloseFocusRestore must not steal focus when modal reopens");
    frameApi.scheduleCloseFocusRestore([btn], () => true);
    frames.flushNext();
    assert(focused === btn, "Active scheduleCloseFocusRestore must focus trigger on rAF");

    focused = null;
    const targetBtn = { id: "dlgCloseBtn" };
    const cancelElFocus = frameApi.scheduleElementFocus(() => targetBtn, () => true);
    assert(focused === null && frames.getPendingCount() === 1, "scheduleElementFocus must schedule first rAF frame");
    frames.flushNext();
    assert(focused === null && frames.getPendingCount() === 1, "scheduleElementFocus must wait for second rAF frame");
    cancelElFocus();
    frames.flushNext();
    assert(focused === null, "Cancelled scheduleElementFocus must not focus on second rAF");
    frameApi.scheduleElementFocus(() => targetBtn, () => true);
    frames.flushNext();
    frames.flushNext();
    assert(focused === targetBtn, "Active scheduleElementFocus must focus target on second rAF");
  }

  return validatorResult(
    "home-deed-search",
    errors,
    `Lazy search-helpers.js loader, fallback-to-upgrade, and 100% parity across ${requiredQueries.length} multi-word/proclitic/synonym queries (${totalCheckedPairs} drawer+shelf deed checks) verified`
  );
}

export async function validateUxPages(datasets) {
  const calRes = await validateCalendarUx();
  const libRes = await validateLibrarySearchPicker();
  const homeRes = await validateHomeDeedSearch(datasets);
  const errors = [...calRes.errors, ...libRes.errors, ...homeRes.errors];
  return validatorResult("ux-pages", errors, `${calRes.summary}; ${libRes.summary}; ${homeRes.summary}`);
}

await runCli(import.meta.url, [validateA11y, validateUxCore, validateUxPages], { loadDatasets: true, exitOnPass: true });
