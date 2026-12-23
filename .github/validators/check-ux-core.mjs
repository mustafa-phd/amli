/**
 * Consolidated Core UX, Reader Layout, Tasbih & Feature Parity Validator:
 * Consolidates check-ux-core, check-ux-reader-layout, and check-ux-tasbih.
 * 1. Declarative source contract table (Arabic UI formatting, Times/Imsakiyah, Notifications,
 *    Location/Qibla, Hijri modal, Reader/Sepia/Print, Tasbih/v280-v284, Backup/Qada/Offline/CSS).
 * 2. Runtime tests: Arabic formatting & Gregorian helpers, openConfirmModal deferred focus,
 *    toast & bindTablistKeyboard, tier-aware provenance & Wudu accordion ordering,
 *    Qibla auto-live + iOS fallback, exact GPS, Imsakiyah Shia Ja'fari fasting,
 *    Notification popover/direct-enable/disable/recovery, Hijri modal in-place reset,
 *    Reader compact citation retry, theme-boot sepia hydration, Tasbih preset catalog & runtime CRUD.
 */
import { HTML_PAGES, runCli, readText, createAssert, runSourceChecks } from "./lib/load-data.mjs";
import {
  createMockElement,
  createMockDocument,
  createNotificationMockDocument,
  createTasbihMockDocument,
  withMockEnv,
  createMockStorage,
  installMockNotification,
  createFakeFrameScheduler,
  runThemeBootSandbox
} from "./lib/mocks.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { normalizeCalcSettings } from "../../assets/js/state.js";
import {
  state,
  coreHooks,
  lazyHooks,
  HIJRI_OFFSET_KEY,
  TASBIH_STATE_KEY,
  GREGORIAN_MONTHS_AR,
  formatGregorianShortAr,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  formatArCount,
  normalizeUiDigits,
  isolateLtr,
  stripArabicTashkeel,
  bindTablistKeyboard,
  normalizeAlertPrefs,
  saveAlertPrefs,
  parseSavedLocationRecord,
  readSavedLocation,
  normalizeTimerFilters as normalizeStateTimerFilters
} from "../../assets/js/state.js";
import {
  fmtTimeWithSeconds,
  formatApproxCoords,
  syncLocationUI,
  normalizeHijriOffset,
  openHijriAdjustModal,
  getAccordionItems,
  toast,
  dismissToast
} from "../../assets/js/core-app.js";
import "../../assets/js/worship-history.js";
import {
  syncNotifBtn,
  handleNotifBtnClick,
  handleNotifEnableClick,
  handleNotifDisableClick
} from "../../assets/js/notif-ui.js";
import { formatCoordFallbackLabel } from "../../assets/js/location-ip.js";
import "../../assets/js/deed-modal.js";
import { buildDeedUrl, splitReaderArabicSegments, renderReaderArabicSegmentsHtml } from "../../assets/js/pages/aml.js";
import {
  getCitationPendingNoticeText,
  renderProvenanceHtml,
  renderActSourcePopoverHtml
} from "../../assets/js/provenance-popover.js";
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
  undoTasbih,
  resetTasbih,
  startNewTasbihRound,
  selectTasbihPreset,
  saveTasbihCustomPreset,
  updateTasbihCustomPreset,
  deleteTasbihCustomPreset
} from "../../assets/js/tasbih-modal.js";

function runThemeBoot({ pathname, theme = "light", sepia = false }) {
  const storageEntries = new Map();
  if (theme) storageEntries.set("mafatih_theme", theme);
  storageEntries.set("mafatih_reader_prefs", JSON.stringify({ fontSize: 17, lineHeight: 2.15, sepia }));
  const { theme: appliedTheme, readerSurface, themeMeta } = runThemeBootSandbox({ pathname, storageEntries });
  return { theme: appliedTheme, readerSurface, themeMeta };
}

export async function validateUxCore(datasets) {
  const { errors, assert } = createAssert();

  const sources = {
    swJs: readText("sw.js"),
    coreJs: readText("assets/js/core-app.js"),
    stateJs: readText("assets/js/state.js"),
    sharedShellJs: readText("assets/js/state.js"),
    notifUiJs: readText("assets/js/notif-ui.js"),
    hijriModalJs: readText("assets/js/hijri-modal.js"),
    qiblaJs: readText("assets/js/qibla.js"),
    locationHubJs: readText("assets/js/location-hub.js"),
    locationIpJs: readText("assets/js/location-ip.js"),
    timesJs: readText("assets/js/pages/times.js"),
    timesInteractionsJs: readText("assets/js/pages/times-interactions.js"),
    imsakiyahJs: readText("assets/js/imsakiyah-modal.js"),
    worshipScheduleJs: readText("assets/js/worship-schedule.js"),
    worshipHistoryJs: readText("assets/js/worship-history.js"),
    catalogStoreJs: readText("assets/js/catalog-store.js"),
    calendarJs: readText("assets/js/pages/calendar.js"),
    libraryJs: readText("assets/js/pages/library.js"),
    settingsJs: readText("assets/js/pages/settings.js"),
    trackerJs: readText("assets/js/pages/tracker.js"),
    amlJs: readText("assets/js/pages/aml.js"),
    tasbihModalJs: readText("assets/js/tasbih-modal.js"),
    tasbihStateJs: readText("assets/js/tasbih-state.js"),
    deedModalJs: readText("assets/js/deed-modal.js"),
    readerJs: readText("assets/js/pages/aml.js"),
    backupJs: readText("assets/js/backup.js"),
    crossTabJs: readText("assets/js/cross-tab-sync.js"),
    offlineDetailsJs: readText("assets/js/offline-details.js"),
    provenanceJs: readText("assets/js/provenance-popover.js"),
    prefsJs: readText("assets/js/collections-prefs.js"),
    searchHelpersJs: readText("assets/js/search-helpers.js"),
    baseCss: readText("assets/css/base.css"),
    overlaysCss: readText("assets/css/overlays.css"),
    deedSharedCss: readText("assets/css/deed-shared.css"),
    timesCss: readText("assets/css/times.css"),
    trackerCss: readText("assets/css/tracker.css"),
    calendarCss: readText("assets/css/calendar.css"),
    settingsCss: readText("assets/css/settings.css"),
    amlCss: readText("assets/css/aml.css"),
    indexHtml: readText("index.html"),
    calendarHtml: readText("calendar.html"),
    libraryHtml: readText("library.html"),
    trackerHtml: readText("tracker.html"),
    settingsHtml: readText("settings.html"),
    amlHtml: readText("aml.html"),
    spriteSvg: readText("assets/icons/sprite.svg")
  };
  sources.timesAllJs = `${sources.timesJs}\n${sources.timesInteractionsJs}`;
  sources.timesCssNoPrint = sources.timesCss.replace(/@media print\{[\s\S]*$/m, "");

  const {
    coreJs, stateJs, sharedShellJs, hijriModalJs, locationHubJs,
    timesJs, timesCss, calendarJs, calendarCss, settingsJs, settingsHtml,
    trackerHtml, trackerCss, trackerJs, amlHtml, amlCss, baseCss, overlaysCss,
    readerJs, tasbihModalJs
  } = sources;

  // =========================================================================
  // 1. Declarative Static Source Contract Table
  // =========================================================================
  runSourceChecks(assert, sources, [
    // Arabic UI formatting & tanwin
    { file: "libraryJs", mustInclude: ["متبقٍ", "normalizeUiDigits(", "formatArCount("], mustNotMatch: [/\bمتبقي\b|\(\$\{remaining\}\s+متبقي\)/] },
    { file: "provenanceJs", mustInclude: ["جارٍ العمل على توثيق", "normalizeUiDigits(", "options.refresh === false"], mustExclude: ["جاري العمل على توثيق"] },
    { file: "coreJs", mustInclude: ["formatArCount(", "isolateLtr", "isolateLtr(formatHijriOffsetTag(nextOffset))", '{ wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }', "async function handleNotifBtnClick(e)", 'if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;', "getRequestedDeedIdFromUrl", "redirectLegacyDeedUrlIfNeeded", "window.location.replace(`/aml?id=", "&from=", 'document.documentElement.getAttribute("data-reader-surface") === "sepia"', '"#211B14"', '"#F6EFE0"', "captureObservedStorageSnapshot()", "onPageHide?.()", 'e.code === "Space"', "lazyHooks.tapTasbih"], mustExclude: ["جاري العمل على توثيق", "${formatHijriOffsetTag(state.hijriOffset)} يوم", "إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", "إشعارات النظام غير مدعومة في هذا المتصفح", "صوت الأذان والنغمات يعمل أثناء بقاء التبويب مفتوحاً", "فعّل إشعارات النظام للتنبيه عند دخول وقت الصلاة", "إذن الإشعارات محظور في المتصفح", "locUnconfirmedBanner", "syncUnconfirmedLocationBanner", "تفعيل GPS", "تعديل التاريخ الهجري (رؤية الهلال)", "التاريخ الافتراضي", "ضبط سريع لرؤية الهلال", "إزاحة مخصصة بالأيام", "hijri-dlg-note", "hijri-custom-hint", "hijriBarResetBtn", "refreshCalendarTools", "صلوات ركعتية (نماز)", "getTemporalBadgeLabel", "getCompletionAriaLabel"], mustMatch: [/function openConfirmModal\([\s\S]*?class="btn btn-danger sl"/] },
    { file: "readerJs", mustInclude: ["normalizeUiDigits(", "BOILERPLATE_GUIDE_PERFORMANCES.has(normalizeUiDigits(text).trim())", "formatArCount(", 'id="readerCompleteBtn"', '"اكتمل"', '"إكمال العمل"', "stripArabicTashkeel", "updateReaderProgressUI", "scaleX(", "const SAJDA_SHUKR_DUAS_ID = 438;", 'id="readerSajdaDuasBtn"', "buildDeedUrl(", "navigator.share({ title, url })", "تم نسخ رابط العمل إلى الحافظة", 'params.get("from") === "times"', "const allowComplete = isOpenedFromTimesPage()", "(nonActionable || !allowComplete)", "إرشادات التحضير والأداء", "{ showCompleteBtn: false }", "{ includeWudu: true, wuduFirst: true, defaultOpenFirst: false }", "const readerPrepCheckedSteps = new Set()", "readerPrepCheckedSteps.clear()", 'const guideIcon = "menu_book"', '<details class="reader-sources-accordion" id="readerSourcesAccordion">', "المصادر", "hasEmbeddedCitations", "merged.citations", "c.primary_book || c.book_title", "mod.ensureCitationsLoaded({ itemId: it.id, refresh: false })", 'bindClick("#readerAutoScrollBtn", () => toggleReaderAutoScroll())', "function resetTransientReaderUiOnLeave()"], mustExclude: ["(٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)", 'id="readerCompleteBar"', "hasFallbackCits", "READER_VIEW_HTML", "ensureReaderOverlay", "readerCopyBtn", "copyTextWithFeedback", "نسخ النص", "آداب وكيفية الأداء", "renderOptionalWuduHtml", "bindOptionalWuduHandlers", "اختياري", "RECURRENCE_LABELS_AR", "timing-pill", "bindModalChecklistHandlers", "setStepChecked"], mustMatch: [/const mainLabel = normalizeUiDigits\(/, /function\s+openReaderCollectionSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/, /function\s+openReaderGuideSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/, /if\s*\(\s*(?:scroller\.)?scrollTop\s*>\s*24\s*\)\s*hideResumeChip\(\)/] },
    { file: "timesInteractionsJs", mustInclude: ["normalizeUiDigits", "normalizeUiDigits(label)", "aria-disabled", "obligatory", "w-drawer-search", "w-drawer-filter-chip", "function syncDeedFilterToolbar(", 'ic("check_circle-fill"', "bar._debouncedNotify", "cloneDrawerDoneIcon", "cloneNode(true)", "reconcileChildOrder(listEl,"] },
    { file: "timesAllJs", mustInclude: ["refreshWorshipProgressUI"], mustExclude: ["card-check-btn", "timerFilterHint", "input.disabled = isLocked", 'ic("lock"', "function syncShelfToolbar(", "|${shelfQuery}|"] },
    { file: "timesJs", mustInclude: ["formatArCount(", "fmtTimeWithSeconds(st.time)", "reconcileChildOrder(refs.grid,", '<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>', 'shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد")', "worshipRenderState.sectionsSignature = null;", "untimedNeedsSync", 'from: "times"', '<span class="wo-filter-btn-label">فلترة</span>', "function openTimesDeed(", "getDedicatedTasbihPresetId(", "autoCloseOnComplete: true", "onComplete:"], mustExclude: ["heroLiveClock", "إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", "locBannerBrandBtn", "locBannerPickBtn", "تفعيل GPS", ".step-chk"], mustMatch: [/const\s+openHeroEntry[\s\S]{0,260}openStationModal\(entry\.item,\s*\{\s*dateObj:\s*state\.hijri,\s*triggerEl,\s*previewMode:\s*false\s*\}\)/], mustNotMatch: [/import\s*\{[^}]*\b(getDedicatedTasbihPresetId|DEDICATED_TASBIH_DEED_IDS)\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/] },
    { file: "hijriModalJs", mustInclude: ["formatArCount(", '$("#dlgTitle").textContent = "التاريخ الهجري";', '<label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>', 'id="hijriCustomOffsetInput"', 'id="hijriDlgResetBtn"'], mustExclude: ["${coreHooks.formatHijriOffsetTag(draftOffset)} يوم", "تعديل التاريخ الهجري (رؤية الهلال)", "التاريخ الافتراضي", "بدون إزاحة", "الإزاحة المفعّلة حالياً", "hijriDlgAutoDate", "hijriDlgCurrentOffset", "hijri-dlg-meta", "ضبط سريع لرؤية الهلال", "hijri-preset-grid", "hijri-preset-btn", "data-hijri-preset", "إزاحة مخصصة بالأيام", "hijri-dlg-note", "hijri-custom-hint", "إعادة ضبط سريع", "إعادة الضبط للافتراضي"], mustMatch: [/id="hijriDlgResetBtn"[\s\S]{0,160}<span>إعادة ضبط<\/span>/], mustNotMatch: [/id="hijriCustomOffsetInput"[^>]*\b(?:min|max)=/] },
    { file: "calendarJs", mustInclude: ["normalizeUiDigits(", "formatArCount(", "#searchActsList", "#desktopCatList", "function removeRecentSearch("], mustExclude: ["${publishableCount} نصاً", "${progress.total} نصاً", "gs-temporal-badge"], mustMatch: [/syncSearchCategoriesSelection[\s\S]*?summary\s*=\s*"أصناف"/] },
    { file: "settingsJs", mustInclude: ["formatArCount(", "#prayerAlerts", "setTasbihSound", "setTasbihFullAreaTap", "applyReaderTashkeel", "focusOfflineLibraryCard", "clearOfflineLibraryPack"], mustExclude: ["إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "الموقع التقريبي", "التاريخ الافتراضي", "ضبط سريع لرؤية الهلال", "إزاحة مخصصة بالأيام", "إعادة ضبط سريع", "focusCancel: true"] },
    { file: "trackerJs", mustInclude: ["formatArCount(", "function setQadaCategoryCount(", 'class="qada-count-input"', "ledger.counts.ayat = safeAyat"], mustExclude: ["(${nextStage.target} مرة)", "focusCancel: true"], mustNotMatch: [/import\s*\{[^}]*\bisValidQadaPace\b[^}]*\}\s*from\s*["']\.\.?\/state\.js["']/] },
    { file: "backupJs", mustInclude: ["formatArCount(", "async function shareQadaBackupText(", 'id="backupShareBtn"', 'id="backupDownloadBtn"', 'id="backupDownloadQadaBtn"', 'id="backupShareQadaBtn"', 'class="backup-mode-copy"', "customPresets", "customLabel"], mustExclude: ['id="backupExportPassphrase"', 'id="backupIncludeQadaToggle"', 'id="backupUpdateLinkedBtn"', "refreshCalendarTools"] },
    { file: "locationIpJs", mustInclude: ["isolateLtr"], mustExclude: ["refreshCalendarTools"], mustMatch: [/formatCoordFallbackLabel[\s\S]*isolateLtr\(/] },
    { file: "locationHubJs", mustInclude: ["isolateLtr", 'isolateLtr("-90")', 'isolateLtr("-180")', "enableHighAccuracy: true", "const hasExactSavedCoords = Boolean(", '(state.location.source === "gps" || state.location.source === "manual")', "preserveGpsError", "loc-gps-steps", "locGpsRetryBtn", 'id="locGpsBtn"', "detectLocationByIp", "handleGpsUnavailableWithIpFallback", "formatApproxCoords(loc.lat, loc.lng)", "requestHubLocationSwitch", 'key: "nightPrayer"'], mustExclude: ["lat: nearest.city.lat", "renderHubTabsHtml", "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "من −60 إلى +60 دقيقة"] },
    { file: "deedModalJs", mustInclude: ["isolateLtr", "isolateLtr(`${i + 1}.`)", 'id="dlgCompleteAllBtn"', '"تم الإكمال"', '"إكمال العمل"'], mustExclude: ["getTemporalBadgeLabel"], mustMatch: [/function\s+bindModalChecklistHandlers\(container\s*=\s*\$\("#dlgBody"\),\s*ctx\s*=\s*state\.activeModal\)[\s\S]{0,160}Boolean\(ctx\.previewMode\)/] },
    { file: "worshipScheduleJs", mustInclude: ["deedPrayerPhaseCache = new WeakMap()"] },
    { file: "worshipHistoryJs", mustInclude: ["function countFastedDays(", "fastedDays: countFastedDays("] },
    { file: "catalogStoreJs", mustInclude: ["IDB_READ_TIMEOUT_MS"], mustExclude: ["const manifest = await manifestPromise;"] },
    { file: "imsakiyahJs", mustInclude: ['ic("print", "s18")', "imsakiyahScrollHint", "ResizeObserver", "overflowEnd", "\\u00A0هـ", "formatImsakiyahTimezoneAr", 'ic("dark_mode", "s14")', "يوم صيام", "imsakiyah-today-badge", "legendItemsHtml", "imsakiyahMinaNote", "منى"], mustExclude: ['"واجب"', '"مستحب"'] },
    { file: "sharedShellJs", mustInclude: ["ensureNotifPopover()"], mustExclude: ["إشعارات النظام مفعّلة", "وصوت الأذان والنغمات", 'id="notifAudioNote"', 'id="tasbihResetConfirmBox"', 'id="tasbihCustomRow"', "اضغط للتسبيح", 'id="tasbihFullTapToggle"', 'id="tasbihHapticToggle"', 'id="tasbihSoundToggle"', 'id="ic-content_copy"'] },
    { file: "notifUiJs", mustInclude: ['toggleHeaderPopover("notifPopover", "notifBtn")', "/settings?from=", "الإشعارات محظورة"], mustMatch: [/function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/, /#settingsAlertsCard/] },
    { file: "qiblaJs", mustInclude: ['id="qiblaHeadingCard"', "headingCard.hidden = !isLive", "vibrateQiblaAligned", "QIBLA_HAPTIC_COOLDOWN_MS", "getQiblaCalibrationWarning", "QIBLA_ACCURACY_WARN_DEG", '"ios-denied"', "QIBLA_IOS_DENIED_RECOVERY_MSG"], mustExclude: ["qiblaEnableSensorBtn", "تفعيل البوصلة الحية", 'type="range"', "manualRotation", "qiblaCoords", "qiblaLocationBox"] },
    { file: "tasbihModalJs", mustInclude: ['id="tasbihDailyTotal"', "function restoreTasbihSnapshot(", 'actionLabel: "تراجع"', 'id="tasbihSavedList"', 'id="tasbihCustomLabelInput"', 'id="tasbihCustomSaveBtn"', 'id="tasbihPresetSelect"', 'id="tasbihPresetMenu"', 'id="tasbihAddCustomBtn"', 'id="tasbihCustomModalRoot"', "saveTasbihCustomPreset", "deleteTasbihCustomPreset", ".tasbih-actions", "isViewingGuideDeed", ".tasbih-complete-banner, .tasbih-preset-note", 'const readerView = $("#readerView")', "pauseReaderAutoScroll", "openNativeDialog(root)", "closeNativeDialog(root)", 'id="tasbihNewRoundBtn"', 'id="tasbihResetModalRoot"', 'id="tasbihResetConfirmBtn"', 'id="tasbihCustomForm"', "tasbih-saved-edit", "updateTasbihCustomPreset", "dailyTotalPill.textContent = `تسبيح اليوم: ${stats.todayDhikrTotal}`;"], mustExclude: ["readerView.inert", 'document.body?.dataset?.page === "tracker"', '$("#tasbihModalScrim").onclick', "tasbihAutoCloseTimerId", "جلسات مكتملة", "جلسة مكتملة", "جلستان مكتملتان", "syncTasbihFabBadge", "tasbihFabBadgeDirty"], mustMatch: [/tasbihDlgCloseBtn["']?\)\.onclick\s*=\s*closeTasbihModal/, /selectTasbihPreset\([^,]+,\s*\{\s*forceReset:\s*false\s*\}\)/], mustNotMatch: [/tasbihModalScrim["']?\)\s*\.onclick\s*=\s*closeTasbihModal/] },
    { file: "tasbihStateJs", mustInclude: ["customPresets", "customLabel", "playTasbihSound"] },
    { file: "stateJs", mustExclude: ["syncTasbihFabBadge", "tasbihFabBadge"] },
    { file: "crossTabJs", mustInclude: ["if (flags.needWorshipProgress)"], mustExclude: ["refreshCalendarTools", "needCalendarTools", "} else if (flags.needWorshipProgress)"] },
    { file: "offlineDetailsJs", mustInclude: ["async function clearOfflineLibraryPack()"] },
    { file: "prefsJs", mustInclude: ['document.documentElement.setAttribute("data-reader-surface", "sepia")', 'document.documentElement.removeAttribute("data-reader-surface")', '"#211B14"', '"#F6EFE0"'] },
    { file: "amlJs", mustInclude: ["openItemReader(", "resetTransientReaderUiOnLeave()"] },
    { file: "searchHelpersJs", mustExclude: ["getTemporalBadgeLabel"] },
    { file: "swJs", mustExclude: ["'./assets/js/hijri-tools.js'"] },

    // CSS contracts
    { file: "timesCss", mustInclude: [".sw-row.is-locked,.sw-row.is-disabled{cursor:not-allowed;opacity:.62}", '.two-col-grid[data-section-mode="active"]{grid-template-columns:minmax(0,1fr)}', ".two-col-grid>.w-card-wrap.is-obligatory-prayer{grid-column:1 / -1;width:100%}", "max-height:min(320px,45dvh)", ".w-drawer-toolbar", ".w-drawer-search", ".w-drawer-filter-chip", ".w-drawer-item.is-done", ":where(.w-drawer-empty,.shelf-empty){outline:2px dashed var(--hc-border-c);outline-offset:-2px}", ".wo-filter-btn-label{display:inline"], mustExclude: [".hero-live-clock", ".card-check-btn", ".loc-unconfirmed-banner", "@supports selector(:has(*))", ".hijri-bar:has(:focus-visible)", ".prayer-group-pre", ".prayer-group-post", ".imsakiyah-", "modal-root--timetable"], mustMatch: [/\.w-drawer-group-title\{[^}]*grid-column:1 \/ -1/, /\.shelf-empty\{[^}]*grid-column:1 \/ -1/, /\.w-time-badge\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.header-timetable-btn\{[^}]*width:44px[^}]*min-width:44px[^}]*height:44px[^}]*padding:0/, /@media \(min-width:840px\)\{[\s\S]*?\.header-timetable-btn\{[^}]*width:auto[^}]*padding:0 12px/], mustNotMatch: [/\.wo-filter-btn-label\{[^}]*display:\s*none/, /@media \(max-width:420px\)\{[\s\S]*?\.header-timetable-btn/] },
    { file: "timesCssNoPrint", mustExclude: [".snack", ".adhan-banner"] },
    { file: "baseCss", mustInclude: [".notif-actions-row{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;width:100%}", "--fab-clearance:", "var(--fab-clearance)", ".sbar input:focus-visible{outline:none;box-shadow:none}", ".sbar input::-webkit-search-cancel-button", ".adhan-banner{bottom:calc(24px", ".hijri-bar:has(:focus-visible),.sbar:has(:focus-visible),.sw:has(input:focus-visible){outline:var(--focus-ring-width) solid var(--focus-ring-color)", ".icon-btn-label{display:none}"], mustExclude: [".sw-row.is-locked .sw,.sw-row.is-disabled .sw{cursor:not-allowed;background:var(--c-surface-variant)!important", ".sw-row.is-locked .sw .thumb,.sw-row.is-disabled .sw .thumb{background:var(--c-outline)!important", "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", ".loc-privacy-notice", ".loc-details-body", ".loc-unconfirmed-banner", ".loc-banner-head", ".loc-banner-btn", ".loc-banner-text", ".hijri-dlg-meta", ".hijri-dlg-row", ".hijri-dlg-sec-title", ".hijri-preset-grid", ".hijri-preset-btn", ".hijri-preset-tag", ".hijri-preset-lbl", ".hijri-dlg-note", ".hijri-custom-hint", "hijriBarResetBtn", ".hijri-reset-inline", ".tasbih-fab-badge", "--md-sys-typescale-title-medium", ".card-check-btn", ".card-bm-icon", ".lib-card-wrap.half-focus"], mustMatch: [/\.btn:disabled,\.btn\[aria-disabled="true"\]\{[^}]*opacity:\.45[^}]*cursor:not-allowed/, /\.sl:disabled,\.sl\[aria-disabled="true"\]\{[^}]*cursor:not-allowed/, /\.btn\.pop-action:disabled\{[^}]*cursor:wait/, /\.btn\.btn-danger\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/, /forced-colors:active[\s\S]*?\.sbar input:focus-visible\{outline:none/, /\.sbar input::-webkit-search-cancel-button[^{]*\{[^}]*-webkit-appearance:none;appearance:none/, /\.app-bar\{[^}]*max-width:none/, /@media \(min-width:840px\)\{[\s\S]*?\.icon-btn-label\{[^}]*display:inline/] },
    { file: "overlaysCss", mustInclude: ['.qibla-compass-wrap:not([data-mode="live"]) .qibla-metric-card.is-heading', '.qibla-compass-wrap:not([data-mode="live"]) .qibla-heading-shaft', '.qibla-compass-wrap:not([data-mode="live"]) .qibla-metrics-grid{grid-template-columns:1fr}', ".qibla-align-pill.is-warning", ".qibla-notice.is-warning", ".backup-mode-copy{", "var(--fab-clearance)", ".tasbih-dropdown-trigger{", ".tasbih-dropdown-custom-row{", ".imsakiyah-fast-legend", ".imsakiyah-table tbody tr.is-fasting-obligatory{background:color-mix(", ".imsakiyah-table tbody tr.is-fasting-recommended{background:color-mix(", ".imsakiyah-legend-swatch.is-obligatory{", ".imsakiyah-legend-swatch.is-recommended{", "box-shadow:inset -4px 0 0 #b45309", "box-shadow:inset -4px 0 0 #0f766e", ".imsakiyah-scroll-shell", '[data-overflow-end="true"]::after', ".imsakiyah-scroll-hint", ".imsakiyah-action-btn", "white-space:nowrap", 'html[data-theme="dark"] .imsakiyah-table tbody tr.is-today', ".imsakiyah-today-badge", ".imsakiyah-fast-meta", ".imsakiyah-table thead th{position:sticky;top:0", "td.imsakiyah-day-cell"], mustExclude: ["تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", ".loc-privacy-notice", ".loc-details-body", ".hijri-dlg-meta", ".hijri-dlg-row", ".hijri-dlg-sec-title", ".hijri-preset-grid", ".hijri-preset-btn", ".hijri-preset-tag", ".hijri-preset-lbl", ".hijri-dlg-note", ".hijri-custom-hint", ".reader-search-bar", "mark.reader-match", ".reader-complete-bar", ".reader-recite-dock", ".tasbih-saved-select", ".tasbih-saved-list", ".tasbih-saved-chip"], mustMatch: [/\.calc-preview-time\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.loc-alert\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/, /\.loc-input\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/, /\.calc-input\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/, /\.tasbih-count-sub\{[^}]*direction:rtl;unicode-bidi:isolate/, /\.tasbih-preset-note-link\{[^}]*min-height:44px/, /\.tasbih-tap-btn\{[^}]*contain:\s*layout\s+style\s+paint/, /\.tasbih-count-main\{[^}]*font-variant-numeric:\s*tabular-nums/, /@media print\{[\s\S]*position:static/, /\.imsakiyah-time-cell\{[^}]*direction:rtl;unicode-bidi:isolate/], mustNotMatch: [/\.tasbih-ring-fill\{[^}]*transition\s*:[^;}]*stroke-dashoffset/] },
    { file: "deedSharedCss", mustInclude: [".arabic-seg--cont"], mustExclude: [".timing-pill", ".card-prog-foot .verify-badge"], mustMatch: [/\.acc-check:disabled,\s*\.acc-check\[aria-disabled="true"\]\{/] },
    { file: "trackerCss", mustExclude: [".tasbih-dropdown-trigger", ".tasbih-saved-select"], mustMatch: [/\.tracker-prayer-time\{[^}]*direction:rtl;unicode-bidi:isolate/, /@media\s*\(max-width:380px\)\{\s*\.history-grid:not\(\.is-30\)\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/, /\.tracker-summary-grid\{[^}]*display:grid[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)[^}]*gap:0[^}]*border-radius:14px[^}]*overflow:hidden/, /\.tracker-summary-grid\s+\.tracker-summary-cell\s*\+\s*\.tracker-summary-cell\{[^}]*border-inline-start:/], mustNotMatch: [/\.qada-count-input:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/, /\.tracker-summary-grid\s+\.tracker-summary-cell:nth-child\(n\+3\)/] },
    { file: "calendarCss", mustInclude: [".gs-search-row", ".search-cats-menu"], mustExclude: [".gs-temporal-badge"], mustMatch: [/@media\s*\(forced-colors:active\)[\s\S]*\.cat-item\[aria-pressed="true"\]/, /body\[data-page="calendar"\]\s+\.wrap\{[^}]*grid-template-columns:384px minmax\(0,1fr\)/], mustNotMatch: [/\.search-cats-trigger-label\{[^}]*display:\s*none/] },
    { file: "settingsCss", mustExclude: [".hijri-dlg-meta", ".hijri-dlg-note"] },
    { file: "amlCss", mustInclude: [".reader-progress-fill", ".reader-sources-accordion", 'html[data-reader-surface="sepia"] body[data-page="aml"],html[data-reader-surface="sepia"] .reader-view', 'html[data-theme="dark"][data-reader-surface="sepia"] body[data-page="aml"],html[data-theme="dark"][data-reader-surface="sepia"] .reader-view', 'html[data-contrast="high"][data-reader-surface="sepia"] body[data-page="aml"]'], mustExclude: [".reader-search-bar", ".reader-complete-bar", ".reader-copy-btn", ".reader-arabic-actions", ".reader-recite-dock", ".reader-tasbih-launch-head", ".reader-tasbih-launch-actions"], mustMatch: [/\.reader-header\{[^}]*flex-wrap:nowrap/, /\.reader-title\{[^}]*white-space:nowrap[^}]*text-overflow:ellipsis/, /\.reader-tasbih-fab\{[^}]*inset-inline-end:16px/, /\.reader-scroll-top\{[^}]*inset-inline-start:16px/, /@media\s*\(min-width:840px\)\s*\{[\s\S]*?body\[data-page="aml"\]\{padding-inline-start:0\}/, /\.reader-header\{[^}]*max-width:none/] },

    // HTML & SVG contracts
    { file: "spriteSvg", mustInclude: ['id="ic-print"'] },
    { file: "indexHtml", mustInclude: ['<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>'], mustExclude: ['id="timerFilterHint"', "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "locUnconfirmedBanner", "locBannerBrandBtn", "locBannerPickBtn", "تفعيل GPS", "موقع تقريبي", "الموقع التقريبي"] },
    { file: "settingsHtml", mustInclude: ['id="settingsNotifDisableBtn"', "تعطيل الإشعارات", 'id="settingsTasbihHapticToggle"', 'id="settingsTasbihSoundToggle"', 'id="settingsTasbihFullTapToggle"', 'id="settingsTasbihCard"', 'id="settingsTashkeelToggle"', 'id="offlinePackCancelBtn"', 'id="offlinePackReverifyBtn"', 'id="offlinePackClearBtn"', 'id="offlineLibraryCard" aria-label="القراءة دون إنترنت" tabindex="-1"'], mustExclude: ['id="settingsNotifStatusText"', 'id="settingsNotifAudioNote"', "تفاصيل الموقع والخصوصية", "locDetailsDisclosure", "locPrivacyNotice", "locOnlineGeocodeToggle", "الموقع التقريبي", "التاريخ الافتراضي", "ضبط سريع لرؤية الهلال", "إزاحة مخصصة بالأيام", "إعادة ضبط سريع"] },
    { file: "calendarHtml", mustInclude: ['class="gs-search-row"', 'class="search-cats-dropdown"', 'id="searchCatsToggle"', 'aria-controls="searchCatsPanel"'], mustExclude: ['id="hijriConverterCard"', 'id="upcomingOccasionsCard"', 'id="bodySearchToggle"', 'id="bodySearchStatus"'], mustMatch: [/<button[^>]*id="searchCatsToggle"[^>]*>[\s\S]*?<span[^>]*id="desktopCatsTotal"[^>]*>أصناف<\/span>/] },
    { file: "libraryHtml", mustExclude: ["تصفح الأعمال", "تصفح أعمال"], mustMatch: [/<button[^>]*id="libraryQuickAddBtn"(?![^>]*\bhidden\b)[^>]*>[\s\S]*?إضافة أعمال/] },
    { file: "trackerHtml", mustInclude: ['id="tasbihFab"', 'aria-haspopup="dialog"', 'id="trackerFastingRow"', 'id="trackerFastingToggleBtn"'], mustExclude: ['id="trackerTasbihCard"', 'id="qadaCalcAyatCount"', 'id="qadaCalcFastingDays"', "tracker-page-head", "tracker-page-title", 'id="trackerTasbihResetConfirmBox"', 'id="trackerTasbihCustomRow"', "اضغط للتسبيح", ">مسبحة الذكر والتسبيح<", "tracker-tasbih-workspace", "tasbih-shared.css"], mustMatch: [/<h1[^>]*class="sr-only"[^>]*>[\s\S]*?عملي/] },
    { file: "amlHtml", mustInclude: ['id="readerProgressBar"', 'id="readerProgressPct"', 'id="readerBackBtn"', 'id="readerTitle"', 'id="readerSaveBtn"', 'id="readerShareBtn"', 'id="readerGuideBtn"', 'id="readerAutoScrollBtn"', 'id="readerTasbihFab"', 'id="readerScrollTopBtn"', "إرشادات التحضير والأداء", "#ic-menu_book"], mustExclude: ["readerCopyBtn", "#ic-water_drop"] }
  ]);

  // Additional structural / regex / multi-page static checks
  assert((sources.timesInteractionsJs.match(/w-drawer-reset-btn/g) || []).length >= 2, "times-interactions.js must render reset buttons in both drawer and shelf empty states");
  assert(settingsJs.includes('$("#settingsTasbihHapticToggle")') || settingsJs.includes('getElementById("settingsTasbihHapticToggle")'), "settings.js must bind #settingsTasbihHapticToggle");
  assert((/prefers-reduced-motion:\s*reduce/.test(readerJs) || (/prefers-reduced-motion:\s*reduce/.test(stateJs) && /prefersReducedMotion\(\)/.test(readerJs))), "reader.js must honor prefers-reduced-motion for smooth scrolling");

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
  assert(badgeLine.includes("background:transparent") && badgeLine.includes("border:none") && badgeLine.includes("box-shadow:none") && badgeLine.includes("font-variant-numeric:tabular-nums"), ".w-time-badge must have transparent background, no border, no box-shadow, and tabular-nums");
  const activeBadgeLine = timesCssLines.find(l => l.startsWith(".w-card-wrap.active-now .w-time-badge{")) || "";
  assert(activeBadgeLine.includes("background:transparent") && activeBadgeLine.includes("border:none"), ".w-card-wrap.active-now .w-time-badge must have transparent background and no border");
  const endedBadgeLine = timesCssLines.find(l => l.startsWith(".w-card-wrap.ended-fixed .w-time-badge{")) || "";
  assert(endedBadgeLine.includes("background:transparent") && endedBadgeLine.includes("border:none"), ".w-card-wrap.ended-fixed .w-time-badge must have transparent background and no border");

  const overlaysCssLines = overlaysCss.split(/\r?\n/);
  const obRowLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory{")) || "";
  const recRowLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended{")) || "";
  const obBarLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory td.imsakiyah-day-cell{")) || "";
  const recBarLine = overlaysCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended td.imsakiyah-day-cell{")) || "";
  const obDarkBarLine = overlaysCssLines.find(l => l.startsWith('html[data-theme="dark"] .imsakiyah-table tbody tr.is-fasting-obligatory td.imsakiyah-day-cell{')) || "";
  const recDarkBarLine = overlaysCssLines.find(l => l.startsWith('html[data-theme="dark"] .imsakiyah-table tbody tr.is-fasting-recommended td.imsakiyah-day-cell{')) || "";
  assert(obRowLine && recRowLine && obRowLine !== recRowLine && obBarLine.includes("inset -4px 0 0 #b45309") && recBarLine.includes("inset -4px 0 0 #0f766e") && obDarkBarLine.includes("inset -4px 0 0 #fbbf24") && recDarkBarLine.includes("inset -4px 0 0 #2dd4bf"), "overlays.css must style obligatory (amber) and recommended (teal) Imsakiyah rows with distinct colors and 4px inline-start accent lines in both light and dark modes");

  for (const rel of HTML_PAGES) {
    const html = readText(rel);
    assert(!html.includes('id="sharedSvgSprite"') && html.includes("assets/icons/sprite.svg?v="), `${rel} must reference external sprite without inlining #sharedSvgSprite`);
    assert(!html.includes("إشعارات النظام مفعّلة") && !html.includes("وصوت الأذان والنغمات"), `${rel} must NOT contain removed notification status text`);
    assert(!html.includes("hijriBarResetBtn") && !html.includes("hijri-reset-inline"), `${rel} must not include removed top-bar #hijriBarResetBtn / .hijri-reset-inline`);
    assert(html.includes('class="icon-btn-label"'), `${rel} must include .icon-btn-label on top-bar icon buttons`);
    assert(!html.includes("tasbihFabBadge") && !html.includes("tasbihFabCount") && !html.includes("readerTasbihFabCount") && !html.includes("tasbih-fab-badge"), `${rel} must not render a count badge inside the floating Tasbih button`);
    if (rel !== "aml.html") {
      assert(html.includes('id="notifMenuWrap"') && html.includes('id="notifBtn"') && !html.includes('id="notifDisableBtn"'), `${rel} must keep only #notifBtn inside #notifMenuWrap (no #notifDisableBtn in header)`);
    }
  }

  const popoverLine = sharedShellJs.split(/\r?\n/).find(l => l.includes("const NOTIF_POPOVER_HTML")) || "";
  assert(
    popoverLine.includes('id="notifPopover"') && !popoverLine.includes('id="notifEnableBtn"') && !popoverLine.includes("تفعيل الإشعار") &&
    popoverLine.includes('<div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">') &&
    popoverLine.includes("<span>إدارة الإشعارات</span>") && popoverLine.includes('id="notifDisableBtn"') && popoverLine.includes("<span>تعطيل الإشعار</span>"),
    "shared-shell.js #notifPopover must remove #notifEnableBtn and display 'إدارة الإشعارات' and 'تعطيل الإشعار' side by side inside .notif-actions-row"
  );

  const alertsStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsEnd = settingsHtml.indexOf("</section>", alertsStart);
  const alertsHtml = alertsStart >= 0 && alertsEnd > alertsStart ? settingsHtml.slice(alertsStart, alertsEnd) : "";
  assert((alertsHtml.match(/class="sw"/g) || []).length === 12, "#settingsAlertsCard must contain 12 M3 .sw switches");
  assert((alertsHtml.match(/class="notif-select-wrap"/g) || []).length === 2, "#settingsAlertsCard must wrap both selects in .notif-select-wrap");

  const locMetaBlock = locationHubJs.match(/<div class="loc-current-meta">[\s\S]*?<\/div>/)?.[0] || "";
  assert(locMetaBlock.includes('id="locCurrentBadge"') && locMetaBlock.includes('id="locCurrentCoords"') && locMetaBlock.includes("formatApproxCoords(loc.lat, loc.lng)"), "location-hub.js must render approximate coordinates (#locCurrentCoords via formatApproxCoords) beside #locCurrentBadge inside .loc-current-meta");

  const descIdx = readerJs.indexOf("${descHtml}");
  const timingIdx = readerJs.indexOf("${timingHtml}");
  const textIdx = readerJs.indexOf("${textBlock}");
  const sourcesIdx = readerJs.indexOf("${sourcesAccordionHtml}");
  assert(descIdx !== -1 && timingIdx !== -1 && textIdx !== -1 && sourcesIdx !== -1 && descIdx < timingIdx && timingIdx < textIdx && textIdx < sourcesIdx, "reader.js #readerBody order must be: description -> timing metadata (with complete button) -> text -> bottom Sources accordion");

  for (const removedId of ["readerSearchBtn", "readerSearchBar", "readerTypoBtn", "readerTypoPopover", "readerSourceBtn", "readerSourcePopover", "readerReciteDock", "readerReciteDockBtn", "readerCounterBtn", "readerCounterStrip", "readerPrepDisclosure", "readerCompleteBar"]) {
    assert(!readerJs.includes(`id="${removedId}"`) && !amlHtml.includes(`id="${removedId}"`), `aml.html/reader.js must NOT render removed #${removedId}`);
  }
  const schedProgMatch = readerJs.match(/function scheduleReaderProgressUI\(\)\s*\{[\s\S]*?\n\}/);
  assert(Boolean(schedProgMatch) && !/requestAnimationFrame\(\s*updateReaderProgressUI\s*\)/.test(schedProgMatch[0]) && /requestAnimationFrame\(\s*\(\)\s*=>\s*updateReaderProgressUI\(\)\s*\)/.test(schedProgMatch[0]), "reader.js scheduleReaderProgressUI must wrap updateReaderProgressUI in a zero-arg rAF callback");
  assert(!timesJs.includes("getEducationalProstrationCards") && !timesJs.includes("EDUCATIONAL_PROSTRATION_KIND") && !timesJs.includes("سجدة الشكر (تعليمية)") && !timesJs.includes("is-educational-card"), "times.js must not render removed educational prostration section");
  assert(!timesCss.includes(".w-card-link-cue"), "times.css must not keep dead .w-card-link-cue rule");
  assert(readerJs.includes("const SAJDA_SHUKR_JUMP_IDS = new Set([435, 436, 437]);") && readerJs.includes("const SAJDA_SHUKR_DUAS_ID = 438;"), "reader.js must keep Sajdah al-Shukr jump link for #435/#436/#437 -> #438");

  for (const [label, src] of [["times.js", timesJs], ["calendar.js", calendarJs], ["pages/tracker.js", trackerJs], ["core-app.js", coreJs], ["backup.js", sources.backupJs]]) {
    assert(!src.includes("QADA_GREGORIAN_MONTHS_AR"), `${label} must not define duplicate QADA_GREGORIAN_MONTHS_AR`);
    assert(!/const\s+GREGORIAN_MONTHS_AR\s*=/.test(src), `${label} must not redefine GREGORIAN_MONTHS_AR locally`);
    assert(!/toLocaleDateString\(["']ar-IQ["']/.test(src), `${label} must use shared Gregorian helper instead of toLocaleDateString("ar-IQ")`);
    assert(!/Intl\.DateTimeFormat\(["']ar-IQ["']/.test(src), `${label} must use shared Gregorian helper instead of Intl.DateTimeFormat("ar-IQ")`);
  }
  for (const id of ["trackerQadaResetConfirmBtn", "qadaImportConfirmBtn"]) {
    assert(new RegExp(`openConfirmModal\\(\\{[\\s\\S]*?confirmId:\\s*["']${id}["']`).test(trackerJs), `pages/tracker.js #${id} must wire through openConfirmModal (btn-danger)`);
  }

  // Print layout & Tracker 4-cell grid & Search dropdown layering
  const basePrint = baseCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(basePrint), "assets/css/base.css must define a shared @media print block");
  for (const sel of ["#appBar", "#bottomNav", "#tasbihFab", ".snack", ".adhan-banner", "#tasbihModalRoot", "dialog::backdrop", ".dlg-actions"]) {
    assert(basePrint.includes(sel), `assets/css/base.css @media print must hide ${sel}`);
  }
  assert(/html,body\{[^}]*background:#fff!important[^}]*color:#000!important[^}]*padding:0!important/.test(basePrint), "assets/css/base.css @media print must reset html/body to white background, black text, and zero padding");
  assert(basePrint.includes('html[data-theme="dark"]') && basePrint.includes("main.wrap") && basePrint.includes(".shell-sidebar") && basePrint.includes("break-inside:avoid"), "assets/css/base.css @media print must reset dark theme tokens, collapse main.wrap/.shell-sidebar, and set break-inside:avoid on cards");

  const timesPrint = timesCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(timesPrint), "assets/css/times.css must keep @media print at the end of the file");
  assert(!/#stickyClockBar\s*,\s*main\.wrap/.test(timesPrint) && /#stickyClockBar\b/.test(timesPrint), "assets/css/times.css @media print must hide #stickyClockBar without hiding main.wrap unconditionally");

  const overlaysPrint = overlaysCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(overlaysPrint), "assets/css/overlays.css must keep @media print at the end of the file");
  assert(overlaysPrint.includes("body:has(#modalRoot.modal-root--timetable:not([hidden])) main.wrap{display:none!important}"), "assets/css/overlays.css @media print must scope main.wrap hiding to body:has(#modalRoot.modal-root--timetable:not([hidden]))");
  assert(overlaysPrint.includes("print-color-adjust:exact") && overlaysPrint.includes("-webkit-print-color-adjust:exact") && overlaysPrint.includes("position:static!important"), "assets/css/overlays.css @media print must declare print-color-adjust:exact and reset sticky positions to static");
  for (const sel of [".imsakiyah-legend-swatch.is-obligatory", ".imsakiyah-legend-swatch.is-recommended", ".imsakiyah-table tbody tr.is-fasting-obligatory", ".imsakiyah-table tbody tr.is-fasting-recommended", ".imsakiyah-table tbody tr.is-today"]) {
    assert(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\n]*print-color-adjust:exact`).test(overlaysPrint), `assets/css/overlays.css @media print must apply print-color-adjust:exact to ${sel}`);
  }

  const amlPrint = amlCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(amlPrint), "assets/css/aml.css must define a @media print block");
  for (const sel of ["#readerBackBtn", ".reader-toolbar", "#readerProgressPct", "#readerProgressBar", "#readerResumeChip", "#readerScrollTopBtn", "#readerTasbihFab", ".reader-complete-btn", ".reader-sheet-root"]) {
    assert(amlPrint.includes(sel), `assets/css/aml.css @media print must hide ${sel}`);
  }
  assert(/\.reader-header\{[^}]*position:static!important/.test(amlPrint) && /\.arabic-seg\{[^}]*content-visibility:visible!important/.test(amlPrint), "assets/css/aml.css @media print must keep .reader-header static and set .arabic-seg content-visibility:visible");
  assert(amlPrint.includes('data-reader-surface="sepia"') && amlPrint.includes('data-theme="dark"') && amlPrint.includes("background:#fff!important") && amlPrint.includes("color:#000!important"), "assets/css/aml.css @media print must force #fff background and #000 ink across all themes/surfaces");

  const historyMatch = trackerHtml.match(/<section[^>]*id="trackerHistoryCard"[\s\S]*?<\/section>/);
  assert(Boolean(historyMatch), "tracker.html must contain #trackerHistoryCard");
  if (historyMatch) {
    const historyHtml = historyMatch[0];
    assert(historyHtml.includes('class="tracker-summary-grid"') && !historyHtml.includes('class="tracker-stats-row"') && !historyHtml.includes('class="tracker-daily-boxes"'), "tracker.html #trackerHistoryCard must use single .tracker-summary-grid");
    assert((historyHtml.match(/class="tracker-summary-cell\b/g) || []).length === 4, "tracker.html #trackerHistoryCard must contain exactly 4 .tracker-summary-cell items");
    for (const id of ["trackerCurrentStreakVal", "trackerLongestStreakVal", "trackerFastingBox", "trackerFastingCountVal", "trackerTodayDhikrVal"]) {
      assert(historyHtml.includes(`id="${id}"`), `tracker.html #trackerSummaryGrid must preserve #${id}`);
    }
    const fastingCellMatch = historyHtml.match(/<button[^>]*id="trackerFastingBox"[\s\S]*?<\/button>/);
    assert(Boolean(fastingCellMatch) && fastingCellMatch[0].includes('id="trackerFastingCountVal"') && fastingCellMatch[0].includes('<span class="tracker-stat-lbl">صيام</span>') && !fastingCellMatch[0].includes("tracker-outlined-title") && !fastingCellMatch[0].includes("tracker-outlined-sub") && !fastingCellMatch[0].includes("trackerFastingActions"), "tracker.html #trackerFastingBox must use uniform single-number + صيام label layout");
  }

  const parseZ = (css, sel) => Number(css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\{[^}]*z-index:\\s*(-?\\d+)`))?.[1]);
  const [searchCatsZ, appBarZ, bottomNavZ, tasbihFabZ, modalRootZ] = [parseZ(calendarCss, ".search-cats-menu"), parseZ(baseCss, ".app-bar"), parseZ(baseCss, ".bottom-nav"), parseZ(baseCss, ".tasbih-fab"), parseZ(overlaysCss, ".modal-root")];
  assert([searchCatsZ, appBarZ, bottomNavZ, tasbihFabZ, modalRootZ].every(Number.isFinite) && searchCatsZ > appBarZ && searchCatsZ > bottomNavZ && searchCatsZ > tasbihFabZ && searchCatsZ < modalRootZ, `.search-cats-menu z-index (${searchCatsZ}) must layer above app-bar/bottom-nav/tasbih-fab and below modal-root (${modalRootZ})`);
  const getActsSrc = calendarJs.match(/function\s+getSearchActTypes[\s\S]*?\n\}/)?.[0] || "";
  const syncActsSrc = calendarJs.match(/function\s+syncSearchActTypesSelection[\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(getActsSrc) && getActsSrc.includes("it.type") && !getActsSrc.includes("TIME_TAG_DEFS") && !getActsSrc.includes("getItemTimeTag"), "calendar.js getSearchActTypes must group by original item.type");
  assert(Boolean(syncActsSrc) && !syncActsSrc.includes('one: "عمل واحد"') && /typesList\.length\s*-\s*1/.test(syncActsSrc) && /one:\s*"نوع واحد"/.test(syncActsSrc), "calendar.js syncSearchActTypesSelection must format #searchActsTotal using deed type count ('نوع')");
  const searchWrapMediaSrc = calendarCss.match(/@media\s*\(max-width:\s*480px\)\s*,\s*\(min-width:\s*1024px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(Boolean(searchWrapMediaSrc) && /\.gs-search-row\{[^}]*flex-wrap:\s*wrap/.test(searchWrapMediaSrc) && /\.gs-sbar\{[^}]*flex:\s*1\s+1\s+216px/.test(searchWrapMediaSrc) && /\.search-cats-dropdown\{[^}]*position:\s*static[^}]*flex:\s*0\s+1\s+auto/.test(searchWrapMediaSrc) && /\.search-cats-trigger\{[^}]*max-width:\s*100%/.test(searchWrapMediaSrc) && /\.search-cats-menu\{[^}]*width:\s*min\(320px,\s*100%\)/.test(searchWrapMediaSrc), "calendar.css @media (max-width:480px), (min-width:1024px) must wrap .gs-search-row and anchor .search-cats-menu within 100%");
  const timetableBtnHtml = sources.indexHtml.match(/<button\b[^>]*id="monthlyTimetableBtn"[^>]*>[\s\S]*?<\/button>/)?.[0] || "";
  assert(Boolean(timetableBtnHtml) && timetableBtnHtml.includes('aria-label="إمساكية"') && timetableBtnHtml.includes('title="إمساكية"') && timetableBtnHtml.includes('<span class="icon-btn-label">إمساكية</span>'), "index.html #monthlyTimetableBtn must have aria-label/title='إمساكية' and .icon-btn-label");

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
  for (const [label, f] of [["state.js", baseStateFilters], ["worship-schedule.js", baseSchedFilters], ["DEFAULT_TIMER_FILTERS", WorshipSchedule.DEFAULT_TIMER_FILTERS]]) {
    assert(f.obligatory === true && f.nawafil === false && f.nightPrayer === false && f.taqibat === true && f.adhkar === true && f.nightPrayerBeforeNawafil === false, `${label} base timer filters must have nawafil=false, nightPrayer=false, obligatory=true, taqibat=true, adhkar=true`);
  }
  const toggledLaylOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nightPrayer");
  assert(toggledLaylOn.nightPrayer === true && toggledLaylOn.nawafil === false, "Users must still be able to toggle صلاة الليل on independently when Nawafil is off");
  const toggledNawafilOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nawafil");
  assert(toggledNawafilOn.nawafil === true && toggledNawafilOn.nightPrayer === true && toggledNawafilOn.nightPrayerBeforeNawafil === false, "Toggling نوافل on must enable both نوافل and صلاة الليل and remember prior صلاة الليل=false");
  const toggledNawafilOff = WorshipSchedule.toggleTimerFilterState(toggledNawafilOn, "nawafil");
  assert(toggledNawafilOff.nawafil === false && toggledNawafilOff.nightPrayer === false, "Toggling نوافل back off must restore صلاة الليل=false");

  assert(Array.isArray(GREGORIAN_MONTHS_AR) && GREGORIAN_MONTHS_AR.length === 12 && GREGORIAN_MONTHS_AR[0] === "كانون الثاني" && GREGORIAN_MONTHS_AR[11] === "كانون الأول", "GREGORIAN_MONTHS_AR must export 12 Iraqi/Levantine Arabic month names");
  assert(formatGregorianShortAr({ year: 2026, month: 3, day: 5 }) === "5 آذار", "formatGregorianShortAr mismatch");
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
      elements: [
        ["modalRoot", "dialog", { hidden: true }],
        ["modalDialog", "div"], ["dlgTitle", "h3"], ["dlgBody", "div"],
        ["dlgCloseBtn", "button"], ["dlgSourceBtn", "button", { hidden: true }],
        ["dlgSourcePopover", "div", { hidden: true }], ["a11yStatus", "div"],
        ["testCancelBtn", "button"], ["testConfirmBtn", "button"]
      ]
    });
    const frames = createFakeFrameScheduler({ maxIterations: 10 });
    withMockEnv(
      {
        globals: {
          document: confirmDoc,
          requestAnimationFrame: frames.requestAnimationFrame,
          cancelAnimationFrame: frames.cancelAnimationFrame
        }
      },
      () => {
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
        coreHooks.closeModal({ restoreFocus: false });

        cancelBtn.focusCalls = 0;
        closeBtn.focusCalls = 0;
        coreHooks.openConfirmModal({ title: "تأكيد اختباري 2", messageText: "رسالة اختبارية", cancelId: "testCancelBtn", confirmId: "testConfirmBtn", focusCancel: false });
        frames.flush();
        assert(cancelBtn.focusCalls === 0 && closeBtn.focusCalls === 1, `openConfirmModal with focusCancel: false must fall back to #dlgCloseBtn (cancel=${cancelBtn.focusCalls}, close=${closeBtn.focusCalls})`);
        coreHooks.closeModal({ restoreFocus: false });
      }
    );
  }

  withMockEnv({ globals: { document: { querySelector: () => null, getElementById: () => null } } }, () => {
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
      const handlers = new Map();
      const activated = [];
      const tablist = { dir: "rtl", addEventListener(ev, fn) { handlers.set(ev, fn); } };
      bindTablistKeyboard(tablist, tabs, tab => activated.push(tab.id));
      const keydown = handlers.get("keydown");
      assert(typeof keydown === "function", "bindTablistKeyboard must attach keydown listener");
      let prevented = false;
      keydown({ key: "ArrowLeft", preventDefault() { prevented = true; } });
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
      assert(!provHtml.includes("prov-pending-notice") && !popHtml.includes("source-pop-pending-notice"), `mafatih_only record #${rec.id} must not render pending notice`);
    } else if (tier === "structural_note") {
      structuralNoteCount++;
      assert(!provHtml.includes("prov-pending-notice") && !popHtml.includes("source-pop-pending-notice"), `structural_note record #${rec.id} must not render pending notice`);
    } else if (tier === "source_linked") {
      const hasNumericPage = citations.some(c => typeof c.page === "number" && Number.isFinite(c.page) && c.page >= 1);
      if (!hasNumericPage) {
        sourceLinkedPendingCount++;
        assert(provHtml.includes("prov-pending-notice"), `source_linked record #${rec.id} without numeric page must keep prov-pending-notice`);
      }
    }
  }
  const synthMafatih = { id: 99901, title: "اختبار مفاتيح", verification_status: "mafatih_only", citations: [{ source_id: "mafatih", book_title: "مفاتيح الجنان", author: "الشيخ عباس القمي", narrator_specificity: "compiler" }] };
  assert(!renderProvenanceHtml(synthMafatih).includes("prov-pending-notice") && renderProvenanceHtml(synthMafatih).includes("دون تخريج حديثي منفصل") && !renderActSourcePopoverHtml(synthMafatih).includes("source-pop-pending-notice"), "Synthetic mafatih_only record must show compiler context without pending notice");
  const synthStructural = { id: 99902, title: "اختبار ملاحظة", entry_kind: "structural_note", citations: [{ source_id: "mafatih", book_title: "مفاتيح الجنان", author: "الشيخ عباس القمي", attribution_type: "structural_note" }] };
  assert(!renderProvenanceHtml(synthStructural).includes("prov-pending-notice") && renderProvenanceHtml(synthStructural).includes("مقدمة تحريرية") && !renderActSourcePopoverHtml(synthStructural).includes("source-pop-pending-notice"), "Synthetic structural_note record must show editorial context without pending notice");

  const emptySourcesOpts = { sourcesById: new Map(), citationsById: {} };
  const emptyProvBookRe = /<div class="prov-book">\s*<span>\s*<\/span>/;
  const emptyPopBookRe = /<div class="source-pop-book">\s*<span>\s*<\/span>/;
  const emptyAuthorRowRe = /<dt>المؤلف:<\/dt>\s*<dd>\s*<\/dd>/;
  let blankBookCount = 0;
  let emptyAuthorCount = 0;
  for (const rec of datasets.full) {
    const citEntry = datasets.citations[String(rec.id)];
    const mergedRec = citEntry ? { ...rec, citations: citEntry.citations } : rec;
    const provEmptyHtml = renderProvenanceHtml(mergedRec, emptySourcesOpts);
    const popEmptyHtml = renderActSourcePopoverHtml(mergedRec, emptySourcesOpts);
    if (emptyProvBookRe.test(provEmptyHtml) || emptyPopBookRe.test(popEmptyHtml)) blankBookCount++;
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
      globalKeys: ["document", "window", "localStorage", "navigator", "DeviceOrientationEvent", "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
      state: ["location", "coords", "coordsSource", "cities", "gpsLoading", "onlineGeocodingEnabled", "qiblaDialogOpen", "locationNeedsMigration"],
      coreHooks: ["showModal", "resetSharedModalState"],
      cleanup() { lazyHooks.stopQiblaCompass?.(); }
    },
    async ({ setGlobal }) => {
      await import("../../assets/js/pages/times.js");
      await import("../../assets/js/imsakiyah-modal.js");
      let nextTimerId = 1;
      setGlobal("setTimeout", () => nextTimerId++);
      setGlobal("clearTimeout", () => {});
      setGlobal("requestAnimationFrame", () => nextTimerId++);
      setGlobal("cancelAnimationFrame", () => {});
      setGlobal("localStorage", createMockStorage());

      const { doc, byId } = createMockDocument({
        page: "times",
        elements: [
          "modalRoot", "dlgTitle", "dlgBody", "qiblaCompassWrap", "qiblaDialGroup",
          "qiblaPointerGroup", "qiblaKaabaMarker", "qiblaKaabaDegLabel", "qiblaHeadingCard",
          "qiblaHeadingVal", "qiblaHeadingCardinal", "qiblaModePill", "qiblaNoticeBox",
          "qiblaNoticeText", "qiblaCtaBar", "qiblaDegreeVal", "qiblaCardinalVal",
          "qiblaCompassSvg", "snack", "snackIcon", "snackMsg", "snackActionBtn", "a11yStatus"
        ],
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

      const listeners = new Map();
      setGlobal("window", {
        addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); }
      });
      setGlobal("document", doc);
      coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
      coreHooks.showModal = () => { byId.get("modalRoot").hidden = false; };

      // 5a. Qibla auto-live (non-iOS)
      state.coords = { lat: 31.891234, lng: 47.213456 };
      setGlobal("DeviceOrientationEvent", function DeviceOrientationEvent() {});
      const qiblaMod = await import("../../assets/js/qibla.js");
      qiblaMod.openQiblaDialog();
      assert((listeners.get("deviceorientationabsolute")?.size || 0) === 1 && (listeners.get("deviceorientation")?.size || 0) === 1, "Qibla modal must automatically attach orientation listeners on open");
      assert(byId.get("qiblaCtaBar").hidden === true && byId.get("qiblaHeadingCard").hidden === true, "Qibla CTA bar and heading card must stay hidden before live sensor heading arrives");

      Array.from(listeners.get("deviceorientationabsolute"))[0]({ absolute: true, alpha: 180 });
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
      assert(iosReqCalls === 1 && (listeners.get("deviceorientation")?.size || 0) === 1 && byId.get("qiblaCtaBar").hidden === true, "iOS Qibla open must requestPermission and start live compass with no button shown");
      lazyHooks.stopQiblaCompass?.();

      // 5c. Qibla iOS permission rejected
      setGlobal("DeviceOrientationEvent", { requestPermission() { return Promise.reject(new Error("NotAllowedError: user gesture required")); } });
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(byId.get("qiblaCompassWrap").dataset.mode === "ios-permission" && byId.get("qiblaCtaBar").hidden === false && byId.get("qiblaCtaBar").innerHTML.includes('id="qiblaPermissionBtn"'), "Rejected iOS requestPermission must show minimal #qiblaPermissionBtn fallback");
      lazyHooks.stopQiblaCompass?.();

      // 5d. Non-iOS Chromium with requestPermission returning "denied"
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", maxTouchPoints: 0 });
      let nonIosReqCalls = 0;
      setGlobal("DeviceOrientationEvent", { requestPermission() { nonIosReqCalls++; return Promise.resolve("denied"); } });
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(nonIosReqCalls === 0 && byId.get("qiblaCompassWrap").dataset.mode !== "ios-denied" && byId.get("qiblaCtaBar").hidden === true, "Non-iOS Chromium must skip iOS permission flow and keep #qiblaCtaBar hidden");
      lazyHooks.stopQiblaCompass?.();

      // 5d2. Kaaba-only Qibla static guards, bearing parity, 3D tilt-compensated compass heading,
      // absolute-only gating, 0°/360° smoothing, and unresolved location states (folded from check-qibla-targets)
      runSourceChecks(assert, [
        {
          file: "assets/js/qibla.js",
          mustInclude: [
            ['"وجّه السهم نحو الكعبة"', "qibla.js must preserve exact Kaaba live prompt copy"],
            ['"أنت متجه نحو القبلة"', "qibla.js must preserve exact Kaaba aligned copy"]
          ],
          mustExclude: [
            ["QIBLA_TARGETS", "qibla.js must NOT define QIBLA_TARGETS shrine selector"],
            ["qiblaTargetBar", "qibla.js must NOT render #qiblaTargetBar"],
            ["selectQiblaTarget", "qibla.js must NOT define selectQiblaTarget"],
            ["qiblaDistanceVal", "qibla.js must NOT render #qiblaDistanceVal"],
            ["qiblaLocPill", "qibla.js must NOT render bottom-left #qiblaLocPill badge"],
            ["qibla-loc-pill", "qibla.js must NOT render bottom-left #qiblaLocPill badge"],
            ["describeQiblaPosition", "qibla.js must NOT define dead describeQiblaPosition helper"],
            ["بوصلة حية", "qibla.js must NOT include 'بوصلة حية' prefix"],
            ["window.orientation", "qibla.js must NOT use deprecated window.orientation"],
            ["orientationchange", "qibla.js must NOT attach deprecated window orientationchange listener"]
          ]
        },
        {
          file: "assets/css/overlays.css",
          mustInclude: [
            ['.qibla-compass-wrap:not([data-mode="live"])', "overlays.css must keep non-live compass rules intact"],
            ['.qibla-compass-wrap[data-has-bearing="false"] .qibla-pointer-group{display:none}', "overlays.css must hide .qibla-pointer-group when data-has-bearing is false"]
          ],
          mustExclude: [
            [".qibla-loc-pill", "overlays.css must NOT contain dead .qibla-loc-pill styles"],
            [".qibla-target-bar", "overlays.css must NOT contain shrine target selector styles"],
            [".qibla-target-chip", "overlays.css must NOT contain shrine target selector styles"]
          ]
        }
      ]);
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
        const qFrames = createFakeFrameScheduler();
        const { doc: qDoc, byId: qById } = createMockDocument({
          page: "times",
          elements: [
            "modalRoot", "dlgTitle", "dlgBody", "qiblaCompassWrap", "qiblaDialGroup",
            "qiblaPointerGroup", "qiblaKaabaMarker", "qiblaKaabaDegLabel", "qiblaHeadingCard",
            "qiblaHeadingVal", "qiblaHeadingCardinal", "qiblaModePill", "qiblaNoticeBox",
            "qiblaNoticeText", "qiblaCtaBar", "qiblaDegreeVal", "qiblaCardinalVal",
            "qiblaCompassSvg", "qiblaPickLocBtn", "a11yStatus"
          ]
        });
        qById.get("modalRoot").hidden = false;
        const qListeners = new Map();
        const screenListeners = new Set();
        let mockScreenAngle = 0;
        let screenAngleReads = 0;
        withMockEnv(
          {
            globals: {
              document: qDoc,
              setTimeout: () => 1,
              clearTimeout: () => {},
              requestAnimationFrame: qFrames.requestAnimationFrame,
              cancelAnimationFrame: qFrames.cancelAnimationFrame,
              DeviceOrientationEvent: function DeviceOrientationEvent() {},
              window: {
                addEventListener(type, fn) { if (!qListeners.has(type)) qListeners.set(type, new Set()); qListeners.get(type).add(fn); },
                removeEventListener(type, fn) { qListeners.get(type)?.delete(fn); }
              },
              screen: {
                orientation: {
                  get angle() { screenAngleReads++; return mockScreenAngle; },
                  addEventListener(type, fn) { if (type === "change") screenListeners.add(fn); },
                  removeEventListener(type, fn) { if (type === "change") screenListeners.delete(fn); }
                }
              }
            },
            state: ["coords", "locationStatus", "qiblaDialogOpen"],
            coreHooks: ["showModal", "resetSharedModalState", "openLocationModal"],
            cleanup() { lazyHooks.stopQiblaCompass?.(); }
          },
          () => {
            coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
            coreHooks.showModal = () => { qById.get("modalRoot").hidden = false; };
            state.coords = { lat: amaraLat, lng: amaraLng };
            qiblaMod.openQiblaDialog();
            assert(!qById.get("dlgBody").innerHTML.includes("qiblaTargetBar"), "Rendered Qibla dialog must NOT include #qiblaTargetBar");
            assert(!qById.get("dlgBody").innerHTML.includes("qiblaLocPill") && !qById.get("dlgBody").innerHTML.includes("qibla-loc-pill"), "Rendered Qibla dialog must NOT include bottom-left #qiblaLocPill badge");
            assert(!qListeners.has("orientationchange"), "openQiblaDialog must NOT register deprecated window orientationchange listener");
            assert(screenListeners.size === 1, "openQiblaDialog must register exactly one screen.orientation change listener");

            const onRel = Array.from(qListeners.get("deviceorientation"))[0];
            onRel({ absolute: false, alpha: 30, beta: 0, gamma: 0 });
            assert(qById.get("qiblaCompassWrap").dataset.mode === "waiting", `Relative deviceorientation must NOT hijack compass into live mode (got ${qById.get("qiblaCompassWrap").dataset.mode})`);

            const onAbs = Array.from(qListeners.get("deviceorientationabsolute"))[0];
            onAbs({ absolute: true, alpha: 146, beta: 45, gamma: 20 });
            assert(qById.get("qiblaCompassWrap").dataset.mode === "live", `Absolute orientation event must enter live mode (got ${qById.get("qiblaCompassWrap").dataset.mode})`);
            assert(qById.get("qiblaModePill").textContent === "أنت متجه نحو القبلة", `Tilted absolute heading facing Kaaba must align (got '${qById.get("qiblaModePill").textContent}')`);

            onRel({ absolute: false, alpha: 326, beta: 0, gamma: 0 });
            assert(qById.get("qiblaHeadingVal").textContent === "214.0°", `Subsequent relative event must NOT alter heading (got '${qById.get("qiblaHeadingVal").textContent}')`);

            const readsBeforeChange = screenAngleReads;
            mockScreenAngle = 90;
            for (const fn of screenListeners) fn();
            assert(screenAngleReads > readsBeforeChange, "screen.orientation change event must read updated screen.orientation.angle");
            onAbs({ absolute: true, alpha: 90, beta: 0, gamma: 0 });
            qFrames.flush();
            assert(qById.get("qiblaHeadingVal").textContent !== "214.0°", `screen.orientation change event must update compass heading (still '${qById.get("qiblaHeadingVal").textContent}')`);
            lazyHooks.stopQiblaCompass?.();
            assert(screenListeners.size === 0, "stopQiblaCompass must remove screen.orientation change listener");

            let openedLocationWith = null;
            coreHooks.openLocationModal = trigger => { openedLocationWith = trigger; };
            state.coords = null;
            state.locationStatus = "resolving";
            qById.get("a11yStatus").textContent = "";
            qiblaMod.openQiblaDialog();
            assert(qById.get("qiblaCompassWrap").dataset.hasBearing === "false", `Resolving state must set data-has-bearing='false' (got '${qById.get("qiblaCompassWrap").dataset.hasBearing}')`);
            assert(qById.get("qiblaPointerGroup").hidden === true && qById.get("qiblaPointerGroup").dataset.bearing === "" && qById.get("qiblaKaabaDegLabel").textContent === "" && qById.get("qiblaPickLocBtn").hidden === true, "Resolving state must hide pointer/picker and clear bearing labels");
            assert(qById.get("qiblaModePill").textContent === "جارٍ تحديد الموقع...", `Resolving state mode pill mismatch (got '${qById.get("qiblaModePill").textContent}')`);
            Array.from(qListeners.get("deviceorientationabsolute"))[0]({ absolute: true, alpha: 0, beta: 0, gamma: 0 });
            assert(!qById.get("qiblaCompassWrap").classList.contains("is-aligned") && qById.get("a11yStatus").textContent !== "أنت متجه نحو القبلة" && qById.get("qiblaModePill").textContent === "جارٍ تحديد الموقع...", "Resolving state must NOT trigger alignment on 0° heading");
            lazyHooks.stopQiblaCompass?.();

            state.coords = null;
            state.locationStatus = "unset";
            qById.get("a11yStatus").textContent = "";
            qiblaMod.openQiblaDialog();
            assert(qById.get("qiblaCompassWrap").dataset.hasBearing === "false" && qById.get("qiblaPointerGroup").hidden === true && qById.get("qiblaPickLocBtn").hidden === false, "Unset state must hide pointer and show #qiblaPickLocBtn");
            assert(qById.get("qiblaModePill").textContent === "بانتظار تحديد الموقع لحساب القبلة", `Unset state mode pill mismatch (got '${qById.get("qiblaModePill").textContent}')`);
            Array.from(qListeners.get("deviceorientationabsolute"))[0]({ absolute: true, alpha: 0, beta: 0, gamma: 0 });
            assert(!qById.get("qiblaCompassWrap").classList.contains("is-aligned") && qById.get("a11yStatus").textContent !== "أنت متجه نحو القبلة", "Unset state must NOT trigger alignment on 0° heading");
            qById.get("qiblaPickLocBtn").onclick?.();
            assert(openedLocationWith === qById.get("qiblaPickLocBtn"), "#qiblaPickLocBtn click must delegate to coreHooks.openLocationModal(btn)");

            state.coords = { lat: amaraLat, lng: amaraLng };
            state.locationStatus = "resolved";
            lazyHooks.refreshQiblaLocationUI?.();
            assert(
              qById.get("qiblaCompassWrap").dataset.hasBearing === "true" &&
              qById.get("qiblaPointerGroup").hidden === false &&
              qById.get("qiblaPointerGroup").dataset.bearing === bearingDeg.toFixed(1) &&
              qById.get("qiblaKaabaDegLabel").textContent === `${bearingDeg.toFixed(1)}°` &&
              qById.get("qiblaPickLocBtn").hidden === true &&
              qById.get("qiblaModePill").textContent !== "بانتظار تحديد الموقع لحساب القبلة" &&
              qById.get("qiblaModePill").textContent !== "جارٍ تحديد الموقع...",
              "Resolved coordinates must restore pointer, bearing label, mode pill, and hide #qiblaPickLocBtn"
            );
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
      assert(typeof coreHooks.getFastingDayInfo === "function", "coreHooks.getFastingDayInfo must be registered");
      const getFast = coreHooks.getFastingDayInfo;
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
      globalKeys: ["window", "document", "localStorage", "Notification", "navigator", "setTimeout", "clearTimeout", "requestAnimationFrame"],
      state: ["alertPrefs", "stations", "location", "coords", "locationDialogOpen"],
      cleanup() {
        try { dismissToast(); } catch {}
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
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
          ["notifPopover", "div", { hidden: true }],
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

      syncNotifBtn();
      await handleNotifBtnClick({ stopPropagation() {} });
      assert(permRequestCount === 1 && byId.get("notifPopover").hidden === true, "Clicking #notifBtn while permission==='default' must enable directly without opening popover");
      assert(byId.get("notifBtn").getAttribute("aria-label") === "الإشعارات مفعّلة" && byId.get("notifBtn").classList.contains("is-active"), "Enabled #notifBtn must have active label and class");

      await handleNotifBtnClick({ stopPropagation() {} });
      assert(byId.get("notifPopover").hidden === false && byId.get("notifBtn").getAttribute("aria-expanded") === "true" && byId.get("notifStateBadge").textContent === "مفعّلة" && byId.get("notifStatusText").textContent === "", "Clicking #notifBtn while enabled must open #notifPopover cleanly");

      handleNotifDisableClick({ preventDefault() {}, stopPropagation() {} });
      assert(state.alertPrefs.enabled === false && byId.get("notifPopover").hidden === true, "handleNotifDisableClick must disable and immediately close #notifPopover");
      assert(byId.get("notifBtn").getAttribute("aria-expanded") === null && byId.get("notifBtn").getAttribute("aria-controls") === null && byId.get("notifBtn").getAttribute("aria-label") === "تفعيل الإشعارات" && !byId.get("notifBtn").classList.contains("is-active"), "Disabled #notifBtn must revert ARIA and active class");
      assert(byId.get("notifDisableBtn").getAttribute("aria-pressed") === "true" && byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "true", "Disable buttons must reflect aria-pressed='true'");
      assert(JSON.parse(mockStorage.getItem("mafatih_alert_prefs_v1")).enabled === false, "handleNotifDisableClick must persist enabled: false");
      assert(coreHooks.scheduleNextStationAlert(new Date("2026-06-15T09:00:00Z"), [{ id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-06-15T10:00:00Z"), isCore: true }]) === null, "scheduleNextStationAlert must schedule nothing when alertPrefs.enabled === false");

      await handleNotifBtnClick({ stopPropagation() {} });
      assert(state.alertPrefs.enabled === true && byId.get("notifPopover").hidden === true && byId.get("notifBtn").classList.contains("is-active"), "Clicking #notifBtn while disabled must directly re-enable without opening popover");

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
        elements: [
          ["dlgTitle", "h2"], ["dlgBody", "div"], ["modalRoot", "div"], ["dlgCloseBtn", "button"],
          ["snack", "div"], ["snackMsg", "span"], ["snackIcon", "svg"], ["snackActionBtn", "button"], ["a11yStatus", "div"],
          ["hijriOffsetBtn", "button"], ["hijriDateLabel", "span"], ["hijriOffsetBadge", "span"],
          ["hijriDlgPreviewDate", "div"], ["hijriDlgPreviewGreg", "div"], ["hijriDlgPreviewBadge", "span"],
          ["hijriCustomDecBtn", "button"], ["hijriCustomIncBtn", "button"], ["hijriCustomOffsetInput", "input"],
          ["hijriDlgResetBtn", "button"], ["hijriDlgApplyBtn", "button"]
        ]
      });
      setGlobal("localStorage", mockLS);
      setGlobal("document", doc);

      const dlgTitle = byId.get("dlgTitle");
      const dlgBody = byId.get("dlgBody");
      const modalRoot = byId.get("modalRoot");
      const previewDateEl = byId.get("hijriDlgPreviewDate");
      const previewBadgeEl = byId.get("hijriDlgPreviewBadge");
      const dlgCloseBtn = byId.get("dlgCloseBtn");
      const decBtn = byId.get("hijriCustomDecBtn");
      const incBtn = byId.get("hijriCustomIncBtn");
      const inputEl = byId.get("hijriCustomOffsetInput");
      const resetBtn = byId.get("hijriDlgResetBtn");
      const applyBtn = byId.get("hijriDlgApplyBtn");

      state.hijriOffset = 0;
      await openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));
      assert(
        dlgTitle.textContent === "التاريخ الهجري" && !dlgBody.innerHTML.includes("التاريخ الافتراضي") && !dlgBody.innerHTML.includes("بدون إزاحة") &&
        !dlgBody.innerHTML.includes("الإزاحة المفعّلة حالياً") && !dlgBody.innerHTML.includes("hijriDlgAutoDate") && !dlgBody.innerHTML.includes("hijriDlgCurrentOffset") &&
        !dlgBody.innerHTML.includes("hijri-dlg-meta") && !dlgBody.innerHTML.includes("ضبط سريع لرؤية الهلال") && !dlgBody.innerHTML.includes("hijri-preset-grid") &&
        !dlgBody.innerHTML.includes("data-hijri-preset") && !dlgBody.innerHTML.includes("hijri-dlg-note") && dlgBody.innerHTML.includes("تعديل التاريخ بالأيام") &&
        dlgBody.innerHTML.includes("<span>إعادة ضبط</span>") && !dlgBody.innerHTML.includes("إعادة ضبط سريع") && !dlgBody.innerHTML.includes("إعادة الضبط للافتراضي") &&
        previewBadgeEl.textContent === "افتراضي",
        "Rendered Hijri modal structure and default badge must match v150 spec"
      );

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
      sourcesAcc.querySelector = sel => (sel === ".prov-box" ? provBox : sel === "summary" ? summaryEl : null);
      const { doc, byId } = createMockDocument({
        page: "aml",
        elements: [["readerView", "main", { hidden: false }], ["readerBody", "div"], ["a11yStatus", "div"]]
      });
      const readerBody = byId.get("readerBody");
      sourcesAcc.parentNode = readerBody;
      readerBody.querySelector = sel => (sel === "#readerSourcesAccordion" ? sourcesAcc : sel === ".prov-box" ? provBox : null);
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

  const tasbihStorage = createMockStorage();
  const { doc: tasbihDoc, byId: tasbihById } = createTasbihMockDocument({ page: "times", modalHidden: true });
  const toasts = [];
  withMockEnv(
    {
      globals: { document: tasbihDoc, localStorage: tasbihStorage },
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

      const menuHtml = tasbihById.get("tasbihPresetMenu").innerHTML || "";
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
      const fpPresetSelect = tasbihById.get("tasbihPresetSelect");
      const fpCompleteMsg = tasbihById.get("tasbihCompleteMsg");
      const fpDhikrLabel = tasbihById.get("tasbihDhikrLabel");
      const fpCountSub = tasbihById.get("tasbihCountSub");
      const fpRingFill = tasbihById.get("tasbihRingFill");
      const fpCounts = { presetSelect: 0, completeMsg: 0, dhikrLabel: 0, countSub: 0, ringFill: 0 };
      const origPresetSetAttr = fpPresetSelect.setAttribute.bind(fpPresetSelect);
      const origRingSetAttr = fpRingFill.setAttribute.bind(fpRingFill);
      const spyTextContent = (elObj, key) => {
        const desc = Object.getOwnPropertyDescriptor(elObj, "textContent");
        let val = elObj.textContent;
        Object.defineProperty(elObj, "textContent", {
          configurable: true,
          get() { return desc?.get ? desc.get.call(elObj) : val; },
          set(v) {
            fpCounts[key] += 1;
            if (desc?.set) desc.set.call(elObj, v);
            else val = String(v ?? "");
          }
        });
        return () => {
          if (desc) Object.defineProperty(elObj, "textContent", desc);
          else { delete elObj.textContent; elObj.textContent = val; }
        };
      };
      const restores = [
        spyTextContent(fpCompleteMsg, "completeMsg"),
        spyTextContent(fpDhikrLabel, "dhikrLabel"),
        spyTextContent(fpCountSub, "countSub")
      ];
      fpPresetSelect.setAttribute = (...args) => { fpCounts.presetSelect += 1; return origPresetSetAttr(...args); };
      fpRingFill.setAttribute = (name, value) => {
        if (name === "stroke-dashoffset") fpCounts.ringFill += 1;
        return origRingSetAttr(name, value);
      };
      try {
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
      } finally {
        fpPresetSelect.setAttribute = origPresetSetAttr;
        fpRingFill.setAttribute = origRingSetAttr;
        for (const restore of restores) restore();
      }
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
    }
  );

  return {
    name: "ux-core",
    ok: errors.length === 0,
    errors,
    summary: `Core UX, Reader/Sepia/Print, Tasbih (${TASBIH_PRESET_ORDER.length} presets, ${Object.keys(DEED_TASBIH_PRESETS).length} deeds), Arabic formatting, Imsakiyah, notifications, Qibla/GPS, Hijri modal, and tier-aware provenance (${mafatihOnlyCount} mafatih_only, ${structuralNoteCount} structural_note, ${sourceLinkedPendingCount} pending source_linked) verified`
  };
}

await runCli(import.meta.url, validateUxCore, { loadDatasets: true, exitOnPass: true });
