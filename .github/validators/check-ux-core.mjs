/**
 * Consolidated Core UX, Formatting & Feature Parity Validator:
 * Consolidates v146-v150, batch2-ux, batch3-ux, batch5a-ux, batch5b-parity, and arabic-ui-formatting.
 * 1. Arabic UI formatting: formatArCount, normalizeUiDigits, isolateLtr, tanwin, 9-module adoption.
 * 2. Times & Imsakiyah UX: HH:MM:SS card slot, full-width active core acts, locked fard toggle,
 *    Shia Ja'fari fasting classification, amber/teal accent lines, sticky/RTL scroll shell, inline drawer search.
 * 3. Notifications & Header Popover UX: single #notifBtn, #notifPopover side-by-side actions,
 *    direct-enable vs popover toggle, immediate close on disable, blocked-permission recovery, M3 switches.
 * 4. Location & Qibla UX: exact GPS preservation, approx 2-decimal coords, auto-live Qibla + iOS fallback,
 *    haptics/calibration/ios-denied recovery, decoupled GPS recovery, no unconfirmed banner.
 * 5. Hijri Date Settings & Defaults: 'التاريخ الهجري' modal, unbounded integer day offsets, in-place reset,
 *    Nawafil/Layl OFF defaults, non-blocking hydration.
 * 6. Reader, Tasbih, Backup, Qada, Offline Pack, CSS boundaries, Tablist Keyboard & Tier-Aware Provenance.
 */
import { HTML_PAGES, runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument, createNotificationMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage, installMockNotification } from "./lib/mocks.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import {
  state,
  coreHooks,
  lazyHooks,
  HIJRI_OFFSET_KEY,
  GREGORIAN_MONTHS_AR,
  formatGregorianShortAr,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  formatArCount,
  normalizeUiDigits,
  isolateLtr,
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
import {
  syncNotifBtn,
  handleNotifBtnClick,
  handleNotifEnableClick,
  handleNotifDisableClick
} from "../../assets/js/notif-ui.js";
import { formatCoordFallbackLabel } from "../../assets/js/location-ip.js";
import "../../assets/js/deed-modal.js";
import {
  getCitationPendingNoticeText,
  renderProvenanceHtml,
  renderActSourcePopoverHtml
} from "../../assets/js/provenance-popover.js";

export async function validateUxCore(datasets) {
  const { errors, assert } = createAssert();

  const swJs = readText("sw.js");
  const coreJs = readText("assets/js/core-app.js");
  const stateJs = readText("assets/js/state.js");
  const sharedShellJs = readText("assets/js/shared-shell.js");
  const notifUiJs = readText("assets/js/notif-ui.js");
  const hijriModalJs = readText("assets/js/hijri-modal.js");
  const qiblaJs = readText("assets/js/qibla.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const locationIpJs = readText("assets/js/location-ip.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const timesAllJs = `${timesJs}\n${timesInteractionsJs}`;
  const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
  const worshipScheduleJs = readText("assets/js/worship-schedule.js");
  const catalogStoreJs = readText("assets/js/catalog-store.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const settingsJs = readText("assets/js/pages/settings.js");
  const trackerTasbihJs = readText("assets/js/pages/tracker.js");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const tasbihStateJs = readText("assets/js/tasbih-state.js");
  const deedModalJs = readText("assets/js/deed-modal.js");
  const readerJs = readText("assets/js/reader.js");
  const backupJs = readText("assets/js/backup.js");
  const crossTabJs = readText("assets/js/cross-tab-sync.js");
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const provenanceJs = readText("assets/js/provenance-popover.js");

  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const timesCss = readText("assets/css/times.css");
  const trackerCss = readText("assets/css/tracker.css");
  const calendarCss = readText("assets/css/calendar.css");
  const settingsCss = readText("assets/css/settings.css");
  const amlCss = readText("assets/css/aml.css");

  const indexHtml = readText("index.html");
  const calendarHtml = readText("calendar.html");
  const trackerHtml = readText("tracker.html");
  const settingsHtml = readText("settings.html");
  const amlHtml = readText("aml.html");
  const spriteSvg = readText("assets/icons/sprite.svg");

  // =========================================================================
  // 1. Arabic UI Formatting (formatArCount, normalizeUiDigits, isolateLtr, tanwin)
  // =========================================================================
  const deedForms = { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" };
  const countCases = [
    [0, "0 عمل"], [1, "عمل واحد"], [2, "عملان"], [3, "3 أعمال"], [10, "10 أعمال"],
    [11, "11 عملاً"], [15, "15 عملاً"], [99, "99 عملاً"], [100, "100 عمل"],
    [101, "101 عمل"], [102, "102 عمل"], [103, "103 أعمال"], [110, "110 أعمال"],
    [111, "111 عملاً"], [199, "199 عملاً"], [-5, "0 عمل"],
    [Number.NaN, "0 عمل"], [Number.POSITIVE_INFINITY, "0 عمل"]
  ];
  for (const [input, expected] of countCases) {
    const actual = formatArCount(input, deedForms);
    assert(actual === expected, `formatArCount(${input}) expected "${expected}", got "${actual}"`);
  }

  assert(normalizeUiDigits("١٢٣٤٥٦٧٨٩٠") === "1234567890", "normalizeUiDigits must map Eastern Arabic digits ٠-٩ to 0-9");
  assert(normalizeUiDigits("ليلة ٢٣ رمضان — الساعة ١٢:٣٠") === "ليلة 23 رمضان — الساعة 12:30", "normalizeUiDigits must preserve Arabic letters while converting digits");
  assert(normalizeUiDigits("۰۱۲۳۴۵۶۷۸۹") === "0123456789", "normalizeUiDigits must map extended Arabic-Indic digits ۰-۹ to 0-9");
  assert(normalizeUiDigits(null) === "" && normalizeUiDigits(undefined) === "", "normalizeUiDigits must safely return empty string for nullish inputs");

  assert(libraryJs.includes("متبقٍ"), "assets/js/pages/library.js must use tanwin 'متبقٍ'");
  assert(!/\bمتبقي\b|\(\$\{remaining\}\s+متبقي\)/.test(libraryJs), "assets/js/pages/library.js must not contain un-tanwined 'متبقي'");
  assert(provenanceJs.includes("جارٍ العمل على توثيق"), "assets/js/provenance-popover.js must use tanwin 'جارٍ العمل على توثيق'");
  assert(!provenanceJs.includes("جاري العمل على توثيق") && !coreJs.includes("جاري العمل على توثيق"), "provenance-popover.js and core-app.js must not contain un-tanwined 'جاري العمل على توثيق'");

  assert(
    readerJs.includes("normalizeUiDigits") && /const mainLabel = normalizeUiDigits\(/.test(readerJs),
    "assets/js/reader.js must wrap rendered execution_window.label_ar with normalizeUiDigits"
  );
  assert(
    !readerJs.includes("(٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)") &&
    readerJs.includes("BOILERPLATE_GUIDE_PERFORMANCES.has(normalizeUiDigits(text).trim())"),
    "assets/js/reader.js BOILERPLATE_GUIDE_PERFORMANCES must use Western digits and normalize incoming guide.performance"
  );
  assert(
    timesInteractionsJs.includes("normalizeUiDigits") && timesInteractionsJs.includes("normalizeUiDigits(label)"),
    "assets/js/pages/times-interactions.js must wrap rendered execution_window.label_ar with normalizeUiDigits"
  );
  for (const [normPath, src] of [
    ["assets/js/reader.js", readerJs],
    ["assets/js/pages/calendar.js", calendarJs],
    ["assets/js/pages/library.js", libraryJs],
    ["assets/js/provenance-popover.js", provenanceJs]
  ]) {
    assert(src.includes("normalizeUiDigits("), `${normPath} must import and apply normalizeUiDigits() to rendered fields`);
  }
  for (const [modPath, src] of [
    ["assets/js/core-app.js", coreJs],
    ["assets/js/hijri-modal.js", hijriModalJs],
    ["assets/js/pages/times.js", timesJs],
    ["assets/js/pages/calendar.js", calendarJs],
    ["assets/js/pages/library.js", libraryJs],
    ["assets/js/pages/settings.js", settingsJs],
    ["assets/js/reader.js", readerJs],
    ["assets/js/backup.js", backupJs],
    ["assets/js/pages/tracker.js", trackerTasbihJs]
  ]) {
    assert(src.includes("formatArCount("), `${modPath} must use shared formatArCount() helper`);
  }
  assert(!calendarJs.includes("${publishableCount} نصاً") && !calendarJs.includes("${progress.total} نصاً"), "assets/js/pages/calendar.js must not hardcode 'نصاً' for dynamic counts");
  assert(!coreJs.includes("${formatHijriOffsetTag(state.hijriOffset)} يوم") && !hijriModalJs.includes("${coreHooks.formatHijriOffsetTag(draftOffset)} يوم"), "core-app.js and hijri-modal.js must not hardcode 'يوم' for dynamic Hijri offset counts");
  assert(!trackerTasbihJs.includes("(${nextStage.target} مرة)"), "assets/js/pages/tracker.js must not hardcode 'مرة' for dynamic tasbih stage target counts");

  assert(isolateLtr(null) === "" && isolateLtr(undefined) === "" && isolateLtr("") === "", "isolateLtr must return empty string for nullish or empty inputs");
  assert(isolateLtr("-74.01") === "\u2066-74.01\u2069", "isolateLtr must wrap signed strings in LRI/PDI");
  assert(isolateLtr("+1") === "\u2066+1\u2069", "isolateLtr must wrap positive signed strings in LRI/PDI");
  assert(isolateLtr("\u2066-90\u2069") === "\u2066-90\u2069", "isolateLtr must be idempotent for already-isolated strings");
  assert(
    formatCoordFallbackLabel(40.7128, -74.0060) === "إحداثيات (\u206640.71، -74.01\u2069)",
    `formatCoordFallbackLabel must isolate signed lat/lng pair with LRI/PDI (got "${formatCoordFallbackLabel(40.7128, -74.0060)}")`
  );
  assert(formatCoordFallbackLabel(Number.NaN, 0) === "موقعك الحالي", "formatCoordFallbackLabel must preserve 'موقعك الحالي' for invalid coordinates");
  assert(locationIpJs.includes("isolateLtr") && /formatCoordFallbackLabel[\s\S]*isolateLtr\(/.test(locationIpJs), "assets/js/location-ip.js must import and apply isolateLtr in formatCoordFallbackLabel");
  assert(locationHubJs.includes("isolateLtr") && locationHubJs.includes('isolateLtr("-90")') && locationHubJs.includes('isolateLtr("-180")'), "assets/js/location-hub.js must isolate -90 and -180 bounds with isolateLtr in validateManualCoords");
  assert(coreJs.includes("isolateLtr") && coreJs.includes("isolateLtr(formatHijriOffsetTag(nextOffset))"), "assets/js/core-app.js must isolate formatHijriOffsetTag(nextOffset) with isolateLtr in setHijriOffset toast");
  assert(deedModalJs.includes("isolateLtr") && deedModalJs.includes('isolateLtr(`${i + 1}.`)'), "assets/js/deed-modal.js must import isolateLtr and wrap step prefixes (`${i + 1}.`) in buildAccordionHtml");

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

  // =========================================================================
  // 2. Times Page, Card Time Slot, Locked Toggle, Drawers & Monthly Imsakiyah
  // =========================================================================
  assert(readerJs.includes('id="readerCompleteBtn"') && !readerJs.includes('id="readerCompleteBar"'), "reader.js must render #readerCompleteBtn inside .timing-head (without standalone #readerCompleteBar)");
  assert(readerJs.includes('"اكتمل"') && readerJs.includes('"إكمال العمل"'), "reader.js must use 'إكمال العمل' / 'اكتمل' labels");
  const timingIdx = readerJs.indexOf("${timingHtml}");
  const textBlockIdx = readerJs.indexOf("${textBlock}");
  assert(timingIdx !== -1 && textBlockIdx !== -1 && timingIdx < textBlockIdx, "reader.js must place ${timingHtml} (with #readerCompleteBtn) above ${textBlock} so completion button is visible immediately");
  assert(deedModalJs.includes('id="dlgCompleteAllBtn"') && deedModalJs.includes('"تم الإكمال"') && deedModalJs.includes('"إكمال العمل"'), "deed-modal.js modal progress bar must use 'إكمال العمل' / 'تم الإكمال' labels");

  assert(!timesJs.includes("heroLiveClock") && !timesCss.includes(".hero-live-clock"), "#heroLiveClock must be completely removed from times.js and times.css");
  assert(!timesAllJs.includes("card-check-btn") && !timesCss.includes(".card-check-btn"), "Outer .card-check-btn must be removed from times.js/times-interactions.js and times.css so completion exists inside modal only");
  assert(timesJs.includes("fmtTimeWithSeconds(st.time)"), "times.js must display prayer/station time with seconds via fmtTimeWithSeconds(st.time) in the card slot");
  const formattedSec = fmtTimeWithSeconds(new Date("2026-06-15T14:05:09Z"), "UTC");
  assert(/\d{2}:\d{2}:\d{2}/.test(formattedSec), `fmtTimeWithSeconds must include HH:MM:SS seconds (got "${formattedSec}")`);

  const timesCssLines = timesCss.split(/\r?\n/);
  const badgeLine = timesCssLines.find(l => l.startsWith(".w-time-badge{")) || "";
  assert(
    badgeLine.includes("background:transparent") && badgeLine.includes("border:none") && badgeLine.includes("box-shadow:none") && badgeLine.includes("font-variant-numeric:tabular-nums"),
    ".w-time-badge must have transparent background, no border, no box-shadow, and tabular-nums"
  );
  const activeBadgeLine = timesCssLines.find(l => l.startsWith(".w-card-wrap.active-now .w-time-badge{")) || "";
  assert(activeBadgeLine.includes("background:transparent") && activeBadgeLine.includes("border:none"), ".w-card-wrap.active-now .w-time-badge must have transparent background and no border");
  const endedBadgeLine = timesCssLines.find(l => l.startsWith(".w-card-wrap.ended-fixed .w-time-badge{")) || "";
  assert(endedBadgeLine.includes("background:transparent") && endedBadgeLine.includes("border:none"), ".w-card-wrap.ended-fixed .w-time-badge must have transparent background and no border");

  assert(timesCss.includes('.two-col-grid[data-section-mode="active"]{grid-template-columns:minmax(0,1fr)}'), 'times.css must render active core acts at full width (.two-col-grid[data-section-mode="active"])');
  assert(timesCss.includes(".two-col-grid>.w-card-wrap.is-obligatory-prayer{grid-column:1 / -1;width:100%}"), "times.css must keep obligatory prayer cards full-width in .two-col-grid");
  assert(baseCss.includes(".sw-row.is-locked,.sw-row.is-disabled{cursor:not-allowed;opacity:.62}"), "base.css must style .sw-row.is-locked as half-disabled (opacity .62, cursor not-allowed)");
  assert(!baseCss.includes(".sw-row.is-locked .sw,.sw-row.is-disabled .sw{cursor:not-allowed;background:var(--c-surface-variant)!important"), "base.css must NOT override locked fard switch track to dead flat gray !important");
  assert(!baseCss.includes(".sw-row.is-locked .sw .thumb,.sw-row.is-disabled .sw .thumb{background:var(--c-outline)!important"), "base.css must NOT override locked fard switch thumb to dead flat gray !important");

  // Locked worship filter feedback
  assert(!indexHtml.includes('id="timerFilterHint"'), "index.html must not include removed #timerFilterHint");
  assert(
    timesInteractionsJs.includes("aria-disabled") && timesInteractionsJs.includes("obligatory") &&
    !timesAllJs.includes("timerFilterHint") && !timesAllJs.includes("input.disabled = isLocked") && !timesAllJs.includes('ic("lock"'),
    "times-interactions.js must use aria-disabled='true' with toast/announce feedback on locked filters, no #timerFilterHint, and no lock icons"
  );

  // Bounded searchable inline Mafatih accordion
  assert(
    timesCss.includes("max-height:min(320px,45dvh)") && timesCss.includes(".w-drawer-toolbar") &&
    timesCss.includes(".w-drawer-search") && timesCss.includes(".w-drawer-filter-chip") &&
    timesCss.includes(".w-drawer-item.is-done") &&
    /\.w-drawer-group-title\{[^}]*grid-column:1 \/ -1/.test(timesCss) &&
    /\.shelf-empty\{[^}]*grid-column:1 \/ -1/.test(timesCss) &&
    timesCss.includes(":where(.w-drawer-empty,.shelf-empty){outline:2px dashed var(--hc-border-c);outline-offset:-2px}"),
    "times.css must bound .w-drawer-list height, style accordion search toolbar, span .w-drawer-group-title and .shelf-empty across full grid, and apply HC dashed outline to both empty states"
  );
  assert(
    timesInteractionsJs.includes("w-drawer-search") && timesInteractionsJs.includes("w-drawer-filter-chip") &&
    timesInteractionsJs.includes("function syncDeedFilterToolbar(") && !timesAllJs.includes("function syncShelfToolbar(") &&
    (timesInteractionsJs.match(/w-drawer-reset-btn/g) || []).length >= 2 && timesInteractionsJs.includes('ic("check_circle-fill"') &&
    timesAllJs.includes("refreshWorshipProgressUI"),
    "times.js / times-interactions.js must share syncDeedFilterToolbar across drawers and anytime shelf, render reset buttons in both empty states, and keep read-only completion state"
  );
  assert(
    worshipScheduleJs.includes("deedPrayerPhaseCache = new WeakMap()") &&
    timesInteractionsJs.includes("bar._debouncedNotify") && timesInteractionsJs.includes("cloneDrawerDoneIcon") &&
    timesInteractionsJs.includes("cloneNode(true)") && !timesAllJs.includes("|${shelfQuery}|") &&
    timesInteractionsJs.includes("reconcileChildOrder(listEl,") && timesJs.includes("reconcileChildOrder(refs.grid,"),
    "Times drawer/shelf search must memoize getDeedPrayerPhase via WeakMap, debounce toolbar input, omit raw shelfQuery from deedSig, reconcile DOM nodes, and clone cached SVG icon templates"
  );

  // Monthly Imsakiyah CSS, SVG sprite & static checks
  assert(
    timesCss.includes(".imsakiyah-fast-legend") &&
    timesCss.includes(".imsakiyah-table tbody tr.is-fasting-obligatory{background:color-mix(") &&
    timesCss.includes(".imsakiyah-table tbody tr.is-fasting-recommended{background:color-mix("),
    "times.css must style .imsakiyah-fast-legend and highlight obligatory/recommended fasting rows with tinted backgrounds"
  );
  const obRowLine = timesCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory{")) || "";
  const recRowLine = timesCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended{")) || "";
  const obBarLine = timesCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory td.imsakiyah-day-cell{")) || "";
  const recBarLine = timesCssLines.find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended td.imsakiyah-day-cell{")) || "";
  const obDarkBarLine = timesCssLines.find(l => l.startsWith('html[data-theme="dark"] .imsakiyah-table tbody tr.is-fasting-obligatory td.imsakiyah-day-cell{')) || "";
  const recDarkBarLine = timesCssLines.find(l => l.startsWith('html[data-theme="dark"] .imsakiyah-table tbody tr.is-fasting-recommended td.imsakiyah-day-cell{')) || "";
  assert(
    obRowLine && recRowLine && obRowLine !== recRowLine &&
    obBarLine.includes("inset -4px 0 0 #b45309") && recBarLine.includes("inset -4px 0 0 #0f766e") &&
    obDarkBarLine.includes("inset -4px 0 0 #fbbf24") && recDarkBarLine.includes("inset -4px 0 0 #2dd4bf"),
    "times.css must style obligatory (amber) and recommended (teal) Imsakiyah rows with distinct colors and 4px inline-start accent lines in both light and dark modes"
  );
  assert(
    timesCss.includes(".imsakiyah-legend-swatch.is-obligatory{") && timesCss.includes(".imsakiyah-legend-swatch.is-recommended{") &&
    timesCss.includes("box-shadow:inset -4px 0 0 #b45309") && timesCss.includes("box-shadow:inset -4px 0 0 #0f766e"),
    "times.css must style Imsakiyah legend swatches to match obligatory (amber) vs recommended (teal) palettes"
  );
  assert(
    spriteSvg.includes('id="ic-print"') &&
    HTML_PAGES.every(page => !readText(page).includes('id="sharedSvgSprite"') && readText(page).includes("assets/icons/sprite.svg?v=")),
    "assets/icons/sprite.svg must define #ic-print and all 6 HTML pages must reference the external sprite without inlining #sharedSvgSprite"
  );
  assert(
    imsakiyahJs.includes('ic("print", "s18")') && imsakiyahJs.includes("imsakiyahScrollHint") &&
    imsakiyahJs.includes("ResizeObserver") && imsakiyahJs.includes("overflowEnd") &&
    imsakiyahJs.includes("\\u00A0هـ") && imsakiyahJs.includes("formatImsakiyahTimezoneAr") &&
    imsakiyahJs.includes('ic("dark_mode", "s14")') && imsakiyahJs.includes("يوم صيام") &&
    imsakiyahJs.includes("imsakiyah-today-badge") && imsakiyahJs.includes("legendItemsHtml") &&
    imsakiyahJs.includes("imsakiyahMinaNote") && imsakiyahJs.includes("منى") &&
    !imsakiyahJs.includes('"واجب"') && !imsakiyahJs.includes('"مستحب"'),
    "imsakiyah-modal.js must include #ic-print, scroll-fade/hint with ResizeObserver, non-breaking hijri suffix, Arabic timezone localization, weekly crescent cue, compact 'اليوم' pill, Mina caveat, and conditional legend without 'واجب'/'مستحب' text"
  );
  assert(
    timesCss.includes(".imsakiyah-scroll-shell") && timesCss.includes('[data-overflow-end="true"]::after') &&
    timesCss.includes(".imsakiyah-scroll-hint") && timesCss.includes(".imsakiyah-action-btn") &&
    timesCss.includes("white-space:nowrap") &&
    timesCss.includes('html[data-theme="dark"] .imsakiyah-table tbody tr.is-today') &&
    timesCss.includes(".imsakiyah-today-badge") && timesCss.includes(".imsakiyah-fast-meta") &&
    timesCss.includes(".imsakiyah-table thead th{position:sticky;top:0") &&
    timesCss.includes("td.imsakiyah-day-cell") && /@media print\{[\s\S]*position:static/.test(timesCss),
    "times.css must style .imsakiyah-scroll-shell, sticky headers/day col with print reset, dark-mode .is-today, and cue styles"
  );

  // =========================================================================
  // 3. Notifications, Header Popover, & Settings Alerts Card
  // =========================================================================
  for (const rel of HTML_PAGES) {
    const html = readText(rel);
    assert(
      !html.includes("إشعارات النظام مفعّلة") && !html.includes("وصوت الأذان والنغمات"),
      `${rel} must NOT contain removed notification status text`
    );
    assert(
      !html.includes("hijriBarResetBtn") && !html.includes("hijri-reset-inline"),
      `${rel} must not include removed top-bar #hijriBarResetBtn / .hijri-reset-inline`
    );
    if (rel !== "aml.html") {
      assert(
        html.includes('id="notifMenuWrap"') && html.includes('id="notifBtn"') && !html.includes('id="notifDisableBtn"'),
        `${rel} must keep only #notifBtn inside #notifMenuWrap (no #notifDisableBtn in header)`
      );
    }
  }
  for (const [rel, src] of [
    ["assets/js/core-app.js", coreJs],
    ["assets/js/shared-shell.js", sharedShellJs],
    ["assets/js/pages/times.js", timesJs],
    ["assets/js/pages/settings.js", settingsJs]
  ]) {
    assert(
      !src.includes("إشعارات النظام مفعّلة") && !src.includes("وصوت الأذان والنغمات"),
      `${rel} must NOT contain removed notification status text`
    );
  }
  assert(
    !settingsHtml.includes('id="settingsNotifStatusText"') && !settingsHtml.includes('id="settingsNotifAudioNote"') &&
    settingsHtml.includes('id="settingsNotifDisableBtn"') && settingsHtml.includes("تعطيل الإشعارات"),
    "settings.html must remove verbose notification status text and include #settingsNotifDisableBtn"
  );
  for (const forbidden of [
    "إشعارات النظام غير مدعومة في هذا المتصفح",
    "صوت الأذان والنغمات يعمل أثناء بقاء التبويب مفتوحاً",
    "فعّل إشعارات النظام للتنبيه عند دخول وقت الصلاة",
    "إذن الإشعارات محظور في المتصفح"
  ]) {
    assert(!coreJs.includes(forbidden), `core-app.js must NOT contain removed verbose notification status string: "${forbidden}"`);
  }

  const popoverLine = sharedShellJs.split(/\r?\n/).find(l => l.includes("const NOTIF_POPOVER_HTML")) || "";
  assert(
    sharedShellJs.includes("ensureNotifPopover()") && !sharedShellJs.includes('id="notifAudioNote"') &&
    popoverLine.includes('id="notifPopover"') && !popoverLine.includes('id="notifEnableBtn"') && !popoverLine.includes("تفعيل الإشعار") &&
    popoverLine.includes('<div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">') &&
    popoverLine.includes("<span>إدارة الإشعارات</span>") && popoverLine.includes('id="notifDisableBtn"') && popoverLine.includes("<span>تعطيل الإشعار</span>"),
    "shared-shell.js #notifPopover must remove #notifEnableBtn and display 'إدارة الإشعارات' and 'تعطيل الإشعار' side by side inside .notif-actions-row"
  );
  assert(baseCss.includes(".notif-actions-row{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;width:100%}"), "base.css must lay out .notif-actions-row on a single horizontal row");
  assert(
    coreJs.includes('{ wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }') &&
    coreJs.includes("async function handleNotifBtnClick(e)") &&
    coreJs.includes('if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;') &&
    notifUiJs.includes('toggleHeaderPopover("notifPopover", "notifBtn")') &&
    notifUiJs.includes("/settings?from=") && notifUiJs.includes("#settingsAlertsCard") && notifUiJs.includes("الإشعارات محظورة"),
    "core-app.js and notif-ui.js must wire #notifBtn direct-enable/popover toggle and blocked recovery routing"
  );
  assert(settingsJs.includes("#settingsAlertsCard") && settingsJs.includes("#prayerAlerts"), "settings.js must handle both #settingsAlertsCard and #prayerAlerts hashes");

  const alertsStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsEnd = settingsHtml.indexOf("</section>", alertsStart);
  const alertsHtml = alertsStart >= 0 && alertsEnd > alertsStart ? settingsHtml.slice(alertsStart, alertsEnd) : "";
  assert((alertsHtml.match(/class="sw"/g) || []).length === 12, "#settingsAlertsCard must contain 12 M3 .sw switches");
  assert((alertsHtml.match(/class="notif-select-wrap"/g) || []).length === 2, "#settingsAlertsCard must wrap both selects in .notif-select-wrap");
  assert(settingsCss.includes(".notif-select-wrap") && settingsCss.includes("padding-inline-end:36px"), "settings.css must style .notif-select-wrap with RTL padding-inline-end:36px");
  assert(/function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/.test(notifUiJs), "notif-ui.js bindAlertToggleContainer must use closest?.('label')");

  // =========================================================================
  // 4. Location, GPS & Qibla Static Checks
  // =========================================================================
  assert(
    !qiblaJs.includes("qiblaEnableSensorBtn") && !qiblaJs.includes("تفعيل البوصلة الحية") &&
    !qiblaJs.includes('type="range"') && !qiblaJs.includes("manualRotation") &&
    !qiblaJs.includes("qiblaCoords") && !qiblaJs.includes("qiblaLocationBox") &&
    !qiblaJs.includes("بوصلة حية") && !indexHtml.includes("بوصلة حية") && !settingsHtml.includes("بوصلة حية"),
    "qibla.js and HTML must omit manual Live toggle, manual rotation, coordinates box, and 'بوصلة حية' prefix"
  );
  assert(
    overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"]) .qibla-metric-card.is-heading') &&
    overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"]) .qibla-heading-shaft') &&
    overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"]) .qibla-metrics-grid{grid-template-columns:1fr}') &&
    qiblaJs.includes('id="qiblaHeadingCard"') && qiblaJs.includes("headingCard.hidden = !isLive"),
    "overlays.css and qibla.js must gate heading card and live compass needle strictly to data-mode='live'"
  );
  assert(
    qiblaJs.includes("vibrateQiblaAligned") && qiblaJs.includes("QIBLA_HAPTIC_COOLDOWN_MS") &&
    qiblaJs.includes("getQiblaCalibrationWarning") && qiblaJs.includes("QIBLA_ACCURACY_WARN_DEG") &&
    qiblaJs.includes('"ios-denied"') && qiblaJs.includes("QIBLA_IOS_DENIED_RECOVERY_MSG") &&
    overlaysCss.includes(".qibla-align-pill.is-warning") && overlaysCss.includes(".qibla-notice.is-warning"),
    "qibla.js and overlays.css must implement alignment haptics, magnetic calibration warnings, and ios-denied recovery"
  );

  assert(
    locationHubJs.includes("enableHighAccuracy: true") && !locationHubJs.includes("lat: nearest.city.lat") &&
    locationHubJs.includes("const hasExactSavedCoords = Boolean(") &&
    locationHubJs.includes('(state.location.source === "gps" || state.location.source === "manual")') &&
    !locationHubJs.includes("المدن الشائعة") &&
    locationHubJs.includes("preserveGpsError") && locationHubJs.includes("loc-gps-steps") && locationHubJs.includes("locGpsRetryBtn") &&
    locationHubJs.includes('id="locGpsBtn"') && locationHubJs.includes("autoDetectLocationByIpIfUnset") &&
    locationHubJs.includes("detectLocationByIp") && locationHubJs.includes("handleGpsUnavailableWithIpFallback") &&
    locationHubJs.includes("formatApproxCoords(loc.lat, loc.lng)") &&
    locationHubJs.includes("requestHubLocationSwitch") && !locationHubJs.includes("hubTabCalc") && !locationHubJs.includes("renderHubTabsHtml"),
    "location-hub.js must preserve exact GPS coords, decoupled GPS error recovery, IP fallback, approx coords, and requestHubLocationSwitch without 'المدن الشائعة' or hub tab switcher"
  );
  const parsedExact = parseSavedLocationRecord({ name: "العمارة (GPS)", lat: 31.874219, lng: 47.191643, tz: "Asia/Baghdad", source: "gps" });
  assert(parsedExact && parsedExact.lat === 31.874219 && parsedExact.lng === 47.191643 && parsedExact.source === "gps", "parseSavedLocationRecord must preserve exact full-precision GPS lat/lng without rounding");

  for (const [label, src] of [
    ["assets/js/location-hub.js", locationHubJs],
    ["assets/js/pages/settings.js", settingsJs],
    ["settings.html", settingsHtml],
    ["index.html", indexHtml],
    ["assets/css/base.css", baseCss],
    ["assets/css/overlays.css", overlaysCss]
  ]) {
    assert(
      !src.includes("تفاصيل الموقع والخصوصية") && !src.includes("locDetailsDisclosure") &&
      !src.includes("locPrivacyNotice") && !src.includes("locOnlineGeocodeToggle"),
      `${label} must not contain removed 'تفاصيل الموقع والخصوصية' section or privacy disclosure controls`
    );
  }
  assert(
    !baseCss.includes(".loc-privacy-notice") && !baseCss.includes(".loc-details-body") &&
    !overlaysCss.includes(".loc-privacy-notice") && !overlaysCss.includes(".loc-details-body"),
    "base.css and overlays.css must remove dead .loc-privacy-* and .loc-details-* rules"
  );
  const locMetaBlockMatch = locationHubJs.match(/<div class="loc-current-meta">[\s\S]*?<\/div>/);
  const locMetaBlock = locMetaBlockMatch ? locMetaBlockMatch[0] : "";
  assert(
    locMetaBlock.includes('id="locCurrentBadge"') && locMetaBlock.includes('id="locCurrentCoords"') && locMetaBlock.includes("formatApproxCoords(loc.lat, loc.lng)"),
    "location-hub.js must render approximate coordinates (#locCurrentCoords via formatApproxCoords) beside #locCurrentBadge inside .loc-current-meta"
  );
  assert(
    !indexHtml.includes("locUnconfirmedBanner") && !indexHtml.includes("locBannerBrandBtn") && !indexHtml.includes("locBannerPickBtn") &&
    !indexHtml.includes("تفعيل GPS") && !indexHtml.includes("موقع تقريبي") && !indexHtml.includes("الموقع التقريبي") &&
    !settingsHtml.includes("الموقع التقريبي") && !settingsJs.includes("الموقع التقريبي") &&
    !timesJs.includes("locBannerBrandBtn") && !timesJs.includes("locBannerPickBtn") && !timesJs.includes("تفعيل GPS") &&
    !timesCss.includes(".loc-unconfirmed-banner") && !coreJs.includes("locUnconfirmedBanner") && !coreJs.includes("syncUnconfirmedLocationBanner") &&
    !coreJs.includes("تفعيل GPS") && !baseCss.includes(".loc-unconfirmed-banner") && !baseCss.includes(".loc-banner-head") &&
    !baseCss.includes(".loc-banner-btn") && !baseCss.includes(".loc-banner-text"),
    "Approximate location / 'تفعيل GPS' banner (#locUnconfirmedBanner) and all dead handlers/CSS must be removed completely"
  );

  // =========================================================================
  // 5. Hijri Date Settings, Shelf Title, Nawafil/Layl Defaults & Hydration
  // =========================================================================
  assert(
    hijriModalJs.includes('$("#dlgTitle").textContent = "التاريخ الهجري";') &&
    !hijriModalJs.includes("تعديل التاريخ الهجري (رؤية الهلال)") && !coreJs.includes("تعديل التاريخ الهجري (رؤية الهلال)"),
    "Hijri settings modal heading must be 'التاريخ الهجري' and old heading removed"
  );
  assert(
    !coreJs.includes("التاريخ الافتراضي") && !hijriModalJs.includes("التاريخ الافتراضي") && !hijriModalJs.includes("بدون إزاحة") &&
    !hijriModalJs.includes("الإزاحة المفعّلة حالياً") && !hijriModalJs.includes("hijriDlgAutoDate") && !hijriModalJs.includes("hijriDlgCurrentOffset") &&
    !hijriModalJs.includes("hijri-dlg-meta") && !settingsHtml.includes("التاريخ الافتراضي") && !settingsJs.includes("التاريخ الافتراضي") &&
    !baseCss.includes(".hijri-dlg-meta") && !baseCss.includes(".hijri-dlg-row") && !overlaysCss.includes(".hijri-dlg-meta") &&
    !overlaysCss.includes(".hijri-dlg-row") && !settingsCss.includes(".hijri-dlg-meta"),
    "Hijri default/current-offset summary section and dead CSS must be removed completely"
  );
  assert(
    !coreJs.includes("ضبط سريع لرؤية الهلال") && !hijriModalJs.includes("ضبط سريع لرؤية الهلال") && !hijriModalJs.includes("hijri-preset-grid") &&
    !hijriModalJs.includes("hijri-preset-btn") && !hijriModalJs.includes("data-hijri-preset") && !settingsHtml.includes("ضبط سريع لرؤية الهلال") &&
    !settingsJs.includes("ضبط سريع لرؤية الهلال") && !baseCss.includes(".hijri-dlg-sec-title") && !overlaysCss.includes(".hijri-dlg-sec-title") &&
    !baseCss.includes(".hijri-preset-grid") && !overlaysCss.includes(".hijri-preset-grid") && !baseCss.includes(".hijri-preset-btn") &&
    !baseCss.includes(".hijri-preset-tag") && !baseCss.includes(".hijri-preset-lbl"),
    "Hijri quick-adjust preset section and dead CSS must be removed"
  );
  assert(
    !coreJs.includes("إزاحة مخصصة بالأيام") && !hijriModalJs.includes("إزاحة مخصصة بالأيام") &&
    !settingsHtml.includes("إزاحة مخصصة بالأيام") && !settingsJs.includes("إزاحة مخصصة بالأيام") &&
    hijriModalJs.includes('<label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>'),
    "Custom day offset label must be 'تعديل التاريخ بالأيام'"
  );
  assert(
    !coreJs.includes("hijri-dlg-note") && !hijriModalJs.includes("hijri-dlg-note") && !baseCss.includes(".hijri-dlg-note") &&
    !overlaysCss.includes(".hijri-dlg-note") && !settingsCss.includes(".hijri-dlg-note") && !coreJs.includes("hijri-custom-hint") &&
    !hijriModalJs.includes("hijri-custom-hint") && !baseCss.includes(".hijri-custom-hint") && !overlaysCss.includes(".hijri-custom-hint"),
    "Hijri note banner (.hijri-dlg-note) and range hint (.hijri-custom-hint) must be removed along with dead CSS"
  );
  assert(hijriModalJs.includes('id="hijriCustomOffsetInput"') && !/id="hijriCustomOffsetInput"[^>]*\b(?:min|max)=/.test(hijriModalJs), "#hijriCustomOffsetInput must not have min/max HTML attributes clamping day offsets");
  assert(
    hijriModalJs.includes('id="hijriDlgResetBtn"') && /id="hijriDlgResetBtn"[\s\S]{0,160}<span>إعادة ضبط<\/span>/.test(hijriModalJs) &&
    !hijriModalJs.includes("إعادة ضبط سريع") && !hijriModalJs.includes("إعادة الضبط للافتراضي") &&
    !settingsHtml.includes("إعادة ضبط سريع") && !settingsJs.includes("إعادة ضبط سريع"),
    "#hijriDlgResetBtn label must be 'إعادة ضبط' only"
  );
  assert(!coreJs.includes("hijriBarResetBtn") && !baseCss.includes("hijriBarResetBtn") && !baseCss.includes(".hijri-reset-inline"), "core-app.js and base.css must not retain dead #hijriBarResetBtn / .hijri-reset-inline");
  assert(
    timesJs.includes('<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>') &&
    indexHtml.includes('<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>') &&
    timesJs.includes('shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد")'),
    "Daily untimed shelf must use 'أعمال ومناسبات اليوم' title and aria-label"
  );

  // Default timer filters
  const baseStateFilters = normalizeStateTimerFilters(null);
  const baseSchedFilters = WorshipSchedule.normalizeTimerFilters(null);
  for (const [label, f] of [["state.js", baseStateFilters], ["worship-schedule.js", baseSchedFilters], ["DEFAULT_TIMER_FILTERS", WorshipSchedule.DEFAULT_TIMER_FILTERS]]) {
    assert(
      f.obligatory === true && f.nawafil === false && f.nightPrayer === false &&
      f.taqibat === true && f.adhkar === true && f.nightPrayerBeforeNawafil === false,
      `${label} base timer filters must have nawafil=false, nightPrayer=false, obligatory=true, taqibat=true, adhkar=true`
    );
  }
  const toggledLaylOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nightPrayer");
  assert(toggledLaylOn.nightPrayer === true && toggledLaylOn.nawafil === false, "Users must still be able to toggle صلاة الليل on independently when Nawafil is off");
  const toggledNawafilOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nawafil");
  assert(toggledNawafilOn.nawafil === true && toggledNawafilOn.nightPrayer === true && toggledNawafilOn.nightPrayerBeforeNawafil === false, "Toggling نوافل on must enable both نوافل and صلاة الليل and remember prior صلاة الليل=false");
  const toggledNawafilOff = WorshipSchedule.toggleTimerFilterState(toggledNawafilOn, "nawafil");
  assert(toggledNawafilOff.nawafil === false && toggledNawafilOff.nightPrayer === false, "Toggling نوافل back off must restore صلاة الليل=false");

  assert(
    !catalogStoreJs.includes("const manifest = await manifestPromise;") &&
    catalogStoreJs.includes("IDB_READ_TIMEOUT_MS") &&
    timesJs.includes("worshipRenderState.sectionsSignature = null;") &&
    timesJs.includes("untimedNeedsSync"),
    "First-load catalog hydration must not block on catalog_manifest.json, must guard IDB reads with a timeout, and must force-sync worship sections & #dailyUntimedWrap on hydration"
  );

  // =========================================================================
  // 6. Preview Modal, Tasbih, Reader, Backup, Qada, Offline Pack & CSS Rules
  // =========================================================================
  assert(/function\s+bindModalChecklistHandlers\(container\s*=\s*\$\("#dlgBody"\),\s*ctx\s*=\s*state\.activeModal\)[\s\S]{0,160}Boolean\(ctx\.previewMode\)/.test(deedModalJs), "deed-modal.js bindModalChecklistHandlers must be preview-aware via ctx.previewMode");
  assert(!timesJs.includes(".step-chk"), "times.js must not reference removed .step-chk selector");
  assert(/const\s+openHeroEntry[\s\S]{0,260}openStationModal\(entry\.item,\s*\{\s*dateObj:\s*state\.hijri,\s*triggerEl,\s*previewMode:\s*false\s*\}\)/.test(timesJs), "times.js openHeroEntry must open station modal with { previewMode: false }");
  assert(/\.acc-check:disabled,\s*\.acc-check\[aria-disabled="true"\]\{/.test(deedSharedCss), "deed-shared.css must style disabled .acc-check controls");

  assert(!/tasbihModalScrim["']?\)\s*\.onclick\s*=\s*closeTasbihModal/.test(tasbihModalJs), "tasbih-modal.js must NOT bind #tasbihModalScrim click to closeTasbihModal");
  assert(/tasbihDlgCloseBtn["']?\)\.onclick\s*=\s*closeTasbihModal/.test(tasbihModalJs), "tasbih-modal.js must keep #tasbihDlgCloseBtn wired to closeTasbihModal");
  assert(tasbihModalJs.includes('id="tasbihDailyTotal"') && settingsHtml.includes('id="settingsTasbihHapticToggle"'), "tasbih-modal.js must include #tasbihDailyTotal and settings.html must include #settingsTasbihHapticToggle");
  assert(/selectTasbihPreset\([^,]+,\s*\{\s*forceReset:\s*false\s*\}\)/.test(tasbihModalJs), "tasbih-modal.js preset selection must pass { forceReset: false }");
  assert(tasbihModalJs.includes("function restoreTasbihSnapshot(") && tasbihModalJs.includes('actionLabel: "تراجع"'), "tasbih-modal.js must provide undo snackbar via restoreTasbihSnapshot");
  assert(settingsJs.includes('$("#settingsTasbihHapticToggle")') || settingsJs.includes('getElementById("settingsTasbihHapticToggle")'), "settings.js must bind #settingsTasbihHapticToggle");
  assert(tasbihStateJs.includes("customPresets") && tasbihStateJs.includes("customLabel") && tasbihStateJs.includes("playTasbihSound"), "tasbih-state.js must support customPresets, customLabel, and Web Audio playTasbihSound");
  assert(
    settingsHtml.includes('id="settingsTasbihSoundToggle"') && settingsJs.includes("setTasbihSound") &&
    tasbihModalJs.includes('id="tasbihSavedList"') && tasbihModalJs.includes('id="tasbihCustomLabelInput"') && tasbihModalJs.includes('id="tasbihCustomSaveBtn"') &&
    !trackerHtml.includes('id="trackerTasbihCard"') && trackerHtml.includes('id="tasbihFab"') &&
    tasbihModalJs.includes('id="tasbihPresetSelect"') && tasbihModalJs.includes('id="tasbihPresetMenu"') &&
    tasbihModalJs.includes('id="tasbihAddCustomBtn"') && tasbihModalJs.includes('id="tasbihCustomModalRoot"') &&
    tasbihModalJs.includes("saveTasbihCustomPreset") && tasbihModalJs.includes("deleteTasbihCustomPreset") &&
    backupJs.includes("customPresets") && backupJs.includes("customLabel"),
    "Tasbih sound toggle, custom adhkar controls, floating #tasbihFab, and backup customPresets preservation must be intact"
  );

  // Reader lifecycle & streamlined controls
  assert(/function\s+openReaderCollectionSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/.test(readerJs), "reader.js openReaderCollectionSheet must call pauseReaderAutoScroll()");
  assert(/function\s+openReaderGuideSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/.test(readerJs), "reader.js openReaderGuideSheet must call pauseReaderAutoScroll()");
  assert(/if\s*\(\s*(?:scroller\.)?scrollTop\s*>\s*24\s*\)\s*hideResumeChip\(\)/.test(readerJs), "reader.js scroll handler must dismiss #readerResumeChip when scrollTop > 24");
  assert((/prefers-reduced-motion:\s*reduce/.test(readerJs) || (/prefers-reduced-motion:\s*reduce/.test(stateJs) && /prefersReducedMotion\(\)/.test(readerJs))), "reader.js must honor prefers-reduced-motion for smooth scrolling");
  assert(
    !readerJs.includes('id="readerSearchBtn"') && !readerJs.includes('id="readerSearchBar"') &&
    !readerJs.includes('id="readerTypoBtn"') && !readerJs.includes('id="readerTypoPopover"') &&
    amlHtml.includes('id="readerProgressBar"') && amlHtml.includes('id="readerProgressPct"') &&
    settingsHtml.includes('id="settingsTashkeelToggle"') && settingsJs.includes("applyReaderTashkeel") &&
    readerJs.includes("stripArabicTashkeel") && !readerJs.includes("readerCopyBtn") &&
    readerJs.includes("updateReaderProgressUI") && readerJs.includes("scaleX("),
    "Streamlined Reader controls, tashkeel toggle, and GPU progress bar must be intact"
  );
  const schedProgMatch = readerJs.match(/function scheduleReaderProgressUI\(\)\s*\{[\s\S]*?\n\}/);
  assert(
    Boolean(schedProgMatch) && !/requestAnimationFrame\(\s*updateReaderProgressUI\s*\)/.test(schedProgMatch[0]) &&
    /requestAnimationFrame\(\s*\(\)\s*=>\s*updateReaderProgressUI\(\)\s*\)/.test(schedProgMatch[0]),
    "reader.js scheduleReaderProgressUI must wrap updateReaderProgressUI in a zero-arg rAF callback"
  );
  const eduLoopMatch = timesJs.match(/for\s*\([^)]*educationalProstrationCards\.length[\s\S]*?desiredEduCards\.push\(wrap\);/);
  assert(
    Boolean(eduLoopMatch) && eduLoopMatch[0].includes("link.href = `/aml?id=${encodeURIComponent(String(def.id))}`;") && !eduLoopMatch[0].includes("from=times"),
    "times.js educationalProstrationCards links must omit from=times"
  );
  const renderItemMatch = readerJs.match(/function renderReaderItemContent\([\s\S]*?const timingHtml = renderTimingSummaryHtml/);
  assert(
    Boolean(renderItemMatch) && renderItemMatch[0].includes("SAJDA_SHUKR_EDUCATIONAL_IDS") &&
    /allowComplete\s*=.*!/.test(renderItemMatch[0]) && readerJs.includes("const SAJDA_SHUKR_DUAS_ID = 438;") &&
    readerJs.includes('id="readerSajdaDuasBtn"'),
    "reader.js renderReaderItemContent must disable allowComplete for SAJDA_SHUKR_EDUCATIONAL_IDS while keeping #readerSajdaDuasBtn"
  );
  assert(amlCss.includes(".reader-progress-fill") && !amlCss.includes(".reader-search-bar") && !overlaysCss.includes(".reader-search-bar") && !overlaysCss.includes("mark.reader-match"), "aml.css and overlays.css must keep .reader-progress-fill and remove dead reader search bar styles");

  // Backup share, Calendar removed widgets, Qada inputs, Offline library pack
  assert(
    backupJs.includes("function canShareBackupText(") && backupJs.includes("async function shareBackupText(") &&
    backupJs.includes("async function shareQadaBackupText(") && backupJs.includes('id="backupShareBtn"') &&
    backupJs.includes('id="backupDownloadBtn"') && backupJs.includes('id="backupDownloadQadaBtn"') &&
    backupJs.includes('id="backupShareQadaBtn"') && !backupJs.includes('id="backupExportPassphrase"') &&
    !backupJs.includes('id="backupIncludeQadaToggle"') && !backupJs.includes('id="backupUpdateLinkedBtn"') &&
    !backupJs.includes("مشاركة / تنزيل النسخة الاحتياطية") &&
    backupJs.includes('class="backup-mode-copy"') && overlaysCss.includes(".backup-mode-copy{"),
    "backup.js and overlays.css must implement text-based backup/Qada share without legacy passphrase/linked controls"
  );
  assert(!calendarHtml.includes('id="hijriConverterCard"') && !calendarHtml.includes('id="upcomingOccasionsCard"') && !calendarHtml.includes('id="bodySearchToggle"') && !calendarHtml.includes('id="bodySearchStatus"'), "calendar.html must NOT render removed secondary widgets or bodySearch controls");
  assert(!swJs.includes("'./assets/js/hijri-tools.js'"), "sw.js CORE_ASSETS must NOT precache deleted ./assets/js/hijri-tools.js");
  assert(
    !coreJs.includes("refreshCalendarTools") && !crossTabJs.includes("refreshCalendarTools") &&
    !crossTabJs.includes("needCalendarTools") && !locationIpJs.includes("refreshCalendarTools") && !backupJs.includes("refreshCalendarTools"),
    "Legacy refreshCalendarTools / needCalendarTools hooks must be removed"
  );
  assert(
    !trackerHtml.includes('id="qadaCalcAyatCount"') && !trackerHtml.includes('id="qadaCalcFastingDays"') &&
    trackerTasbihJs.includes("function setQadaCategoryCount(") && trackerTasbihJs.includes('class="qada-count-input"') &&
    trackerTasbihJs.includes("ledger.counts.ayat = safeAyat") &&
    !/\.qada-count-input:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/.test(trackerCss),
    "Qada direct numeric inputs, 7-category support, and focus outline must be preserved"
  );
  assert(
    offlineDetailsJs.includes("async function clearOfflineLibraryPack()") &&
    settingsHtml.includes('id="offlinePackCancelBtn"') && settingsHtml.includes('id="offlinePackReverifyBtn"') &&
    settingsHtml.includes('id="offlinePackClearBtn"') && settingsHtml.includes('id="offlineLibraryCard" aria-label="القراءة دون إنترنت" tabindex="-1"') &&
    settingsJs.includes("focusOfflineLibraryCard") && settingsJs.includes("clearOfflineLibraryPack"),
    "Offline library pack lifecycle controls (Cancel/Re-verify/Clear) must be wired in settings"
  );

  // Gregorian date helper, RTL direction, semantic buttons, CSS boundaries, focus & layout
  assert(Array.isArray(GREGORIAN_MONTHS_AR) && GREGORIAN_MONTHS_AR.length === 12 && GREGORIAN_MONTHS_AR[0] === "كانون الثاني" && GREGORIAN_MONTHS_AR[11] === "كانون الأول", "GREGORIAN_MONTHS_AR must export 12 Iraqi/Levantine Arabic month names");
  assert(formatGregorianShortAr({ year: 2026, month: 3, day: 5 }) === "5 آذار", "formatGregorianShortAr mismatch");
  assert(formatGregorianDateAr(new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), { timeZone: "UTC" }) === "15 آذار 2026", "formatGregorianDateAr mismatch");
  assert(formatGregorianTimestampAr("2026-03-15T12:30:00Z").includes("آذار 2026"), "formatGregorianTimestampAr mismatch");
  for (const [label, src] of [["times.js", timesJs], ["calendar.js", calendarJs], ["pages/tracker.js", trackerTasbihJs], ["core-app.js", coreJs], ["backup.js", backupJs]]) {
    assert(!src.includes("QADA_GREGORIAN_MONTHS_AR"), `${label} must not define duplicate QADA_GREGORIAN_MONTHS_AR`);
    assert(!/const\s+GREGORIAN_MONTHS_AR\s*=/.test(src), `${label} must not redefine GREGORIAN_MONTHS_AR locally`);
    assert(!/toLocaleDateString\(["']ar-IQ["']/.test(src), `${label} must use shared Gregorian helper instead of toLocaleDateString("ar-IQ")`);
    assert(!/Intl\.DateTimeFormat\(["']ar-IQ["']/.test(src), `${label} must use shared Gregorian helper instead of Intl.DateTimeFormat("ar-IQ")`);
  }
  assert(/\.calc-preview-time\{[^}]*direction:rtl;unicode-bidi:isolate/.test(overlaysCss), "overlays.css .calc-preview-time must set direction:rtl;unicode-bidi:isolate");
  assert(/\.tasbih-count-sub\{[^}]*direction:rtl;unicode-bidi:isolate/.test(tasbihSharedCss), "tasbih-shared.css .tasbih-count-sub must set direction:rtl;unicode-bidi:isolate");
  assert(/\.w-time-badge\{[^}]*direction:rtl;unicode-bidi:isolate/.test(timesCss), "times.css .w-time-badge must set direction:rtl;unicode-bidi:isolate");
  assert(/\.imsakiyah-time-cell\{[^}]*direction:rtl;unicode-bidi:isolate/.test(timesCss), "times.css .imsakiyah-time-cell must set direction:rtl;unicode-bidi:isolate");
  assert(/\.tracker-prayer-time\{[^}]*direction:rtl;unicode-bidi:isolate/.test(trackerCss), "tracker.css .tracker-prayer-time must set direction:rtl;unicode-bidi:isolate");

  assert(
    /\.btn:disabled,\.btn\[aria-disabled="true"\]\{[^}]*opacity:\.45[^}]*cursor:not-allowed/.test(baseCss) &&
    /\.sl:disabled,\.sl\[aria-disabled="true"\]\{[^}]*cursor:not-allowed/.test(baseCss) &&
    /\.btn\.pop-action:disabled\{[^}]*cursor:wait/.test(baseCss) &&
    /\.btn\.btn-danger\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/.test(baseCss) &&
    /\.loc-alert\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/.test(overlaysCss) &&
    /\.loc-input\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/.test(overlaysCss) &&
    /\.calc-input\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/.test(overlaysCss) &&
    /function openConfirmModal\([\s\S]*?class="btn btn-danger sl"/.test(coreJs) &&
    baseCss.includes("--fab-clearance:") && baseCss.includes("var(--fab-clearance)") && overlaysCss.includes("var(--fab-clearance)") &&
    baseCss.includes(".sbar input:focus-visible{outline:none;box-shadow:none}") &&
    /forced-colors:active[\s\S]*?\.sbar input:focus-visible\{outline:none/.test(baseCss) &&
    baseCss.includes(".sbar input::-webkit-search-cancel-button") &&
    /\.sbar input::-webkit-search-cancel-button[^{]*\{[^}]*-webkit-appearance:none;appearance:none/.test(baseCss),
    "Semantic button/error states, --fab-clearance, and .sbar focus/cancel-button rules must be intact"
  );
  for (const id of ["trackerQadaResetConfirmBtn", "qadaImportConfirmBtn"]) {
    assert(new RegExp(`openConfirmModal\\(\\{[\\s\\S]*?confirmId:\\s*["']${id}["']`).test(trackerTasbihJs), `pages/tracker.js #${id} must wire through openConfirmModal (btn-danger)`);
  }
  {
    const confirmFnMatch = coreJs.match(/function openConfirmModal\([\s\S]*?\n\}/);
    const confirmFnSrc = confirmFnMatch ? confirmFnMatch[0] : "";
    assert(
      confirmFnSrc.includes("o.focusCancel !== false") &&
      confirmFnSrc.includes("initialFocusEl:") &&
      !confirmFnSrc.includes("cBtn.focus(") &&
      !confirmFnSrc.includes("cBtn?.focus("),
      "openConfirmModal must default safe cancel focus, pass initialFocusEl to showModal, and omit synchronous cBtn.focus()"
    );
    assert(
      !trackerTasbihJs.includes("focusCancel: true") && !settingsJs.includes("focusCancel: true"),
      "pages/tracker.js and pages/settings.js must omit redundant focusCancel: true flags"
    );

    const { doc: confirmDoc, byId: confirmById } = createMockDocument({
      page: "tracker",
      elements: [
        ["modalRoot", "dialog", { hidden: true }],
        ["modalDialog", "div"],
        ["dlgTitle", "h3"],
        ["dlgBody", "div"],
        ["dlgCloseBtn", "button"],
        ["dlgSourceBtn", "button", { hidden: true }],
        ["dlgSourcePopover", "div", { hidden: true }],
        ["a11yStatus", "div"],
        ["testCancelBtn", "button"],
        ["testConfirmBtn", "button"]
      ]
    });
    const rafQueue = [];
    const flushRaf = () => {
      let guard = 0;
      while (rafQueue.length > 0 && guard++ < 10) {
        const batch = rafQueue.splice(0, rafQueue.length);
        for (const fn of batch) fn();
      }
    };
    withMockEnv(
      {
        globals: {
          document: confirmDoc,
          requestAnimationFrame: fn => { rafQueue.push(fn); return rafQueue.length; },
          cancelAnimationFrame: () => {}
        }
      },
      () => {
        const cancelBtn = confirmById.get("testCancelBtn");
        const closeBtn = confirmById.get("dlgCloseBtn");
        confirmById.get("modalDialog").appendChild(closeBtn);
        confirmById.get("dlgBody").appendChild(cancelBtn);
        confirmById.get("modalRoot").appendChild(confirmById.get("modalDialog"));
        confirmById.get("modalDialog").appendChild(confirmById.get("dlgBody"));

        // Default: deferred focus lands on cancel button, not #dlgCloseBtn
        coreHooks.openConfirmModal({
          title: "تأكيد اختباري",
          messageText: "رسالة اختبارية",
          cancelId: "testCancelBtn",
          confirmId: "testConfirmBtn"
        });
        assert(cancelBtn.focusCalls === 0, "openConfirmModal must not synchronously call cBtn.focus() before rAF");
        flushRaf();
        assert(
          cancelBtn.focusCalls === 1 && closeBtn.focusCalls === 0,
          `openConfirmModal must land deferred focus on cancel button by default (cancel=${cancelBtn.focusCalls}, close=${closeBtn.focusCalls})`
        );
        coreHooks.closeModal({ restoreFocus: false });

        // Opt-out: focusCancel: false falls back to #dlgCloseBtn
        cancelBtn.focusCalls = 0;
        closeBtn.focusCalls = 0;
        coreHooks.openConfirmModal({
          title: "تأكيد اختباري 2",
          messageText: "رسالة اختبارية",
          cancelId: "testCancelBtn",
          confirmId: "testConfirmBtn",
          focusCancel: false
        });
        flushRaf();
        assert(
          cancelBtn.focusCalls === 0 && closeBtn.focusCalls === 1,
          `openConfirmModal with focusCancel: false must fall back to #dlgCloseBtn (cancel=${cancelBtn.focusCalls}, close=${closeBtn.focusCalls})`
        );
        coreHooks.closeModal({ restoreFocus: false });
      }
    );
  }

  const timesCssNoPrint = timesCss.replace(/@media print\{[\s\S]*$/m, "");
  assert(!timesCssNoPrint.includes(".snack") && !timesCssNoPrint.includes(".adhan-banner") && !timesCss.includes("@supports selector(:has(*))") && !timesCss.includes(".hijri-bar:has(:focus-visible)") && !timesCss.includes("forced-colors:active"), "times.css must not contain shared rules moved to base.css/calendar.css");
  assert(baseCss.includes(".adhan-banner{bottom:calc(24px") && baseCss.includes(".hijri-bar:has(:focus-visible),.sbar:has(:focus-visible),.sw:has(input:focus-visible){outline:var(--focus-ring-width) solid var(--focus-ring-color)") && baseCss.includes("@media (forced-colors:active)"), "base.css must own desktop .snack/.adhan-banner offset, :has(:focus-visible), and shared forced-colors rules");
  assert(/@media\s*\(forced-colors:active\)[\s\S]*\.cat-item\[aria-pressed="true"\]/.test(calendarCss), "calendar.css must own .cat-item[aria-pressed='true'] forced-colors rules");
  assert(/@media\s*\(max-width:380px\)\{\s*\.history-grid:not\(\.is-30\)\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/.test(trackerCss), "tracker.css must wrap 7-day .history-grid:not(.is-30) to 4 columns below 380px");
  assert(/body\[data-page="calendar"\]\s+\.wrap\{[^}]*grid-template-columns:384px minmax\(0,1fr\)/.test(calendarCss), "calendar.css desktop calendar sidebar must be 384px");
  assert(calendarJs.includes("preserveFocusAcrossRender") && calendarJs.includes("#searchActsList") && calendarJs.includes("#desktopCatList") && calendarJs.includes("function removeRecentSearch("), "calendar.js must preserve focus across search act types, categories, and recent-search removal");

  // Toast null-guard & bindTablistKeyboard runtime tests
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

  // Tier-aware provenance & Wudu step ordering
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

  // Unresolved compact source_id citations with empty sourcesById must never render blank book titles or empty author rows across all 698 entries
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
  assert(
    blankBookCount === 0 && emptyAuthorCount === 0,
    `Unresolved compact citations with empty sourcesById must emit 0 blank book titles and 0 empty author rows across all ${datasets.full.length} entries (got blankBooks=${blankBookCount}, emptyAuthors=${emptyAuthorCount})`
  );
  const synthNoAuthor = { id: 99903, title: "اختبار بدون مؤلف", citations: [{ book_title: "كتاب اختبار", author: "" }] };
  const synthNoAuthorProv = renderProvenanceHtml(synthNoAuthor, emptySourcesOpts);
  assert(
    synthNoAuthorProv.includes("<span>كتاب اختبار</span>") && !emptyAuthorRowRe.test(synthNoAuthorProv),
    "renderProvenanceHtml must render book title and omit empty author <dl> row when author is blank"
  );
  const synthResolvedMap = new Map([["misbah_al_mutahajjid", { source_id: "misbah_al_mutahajjid", book_title: "مصباح المتهجد", author: "الشيخ الطوسي", edition: "مؤسسة فقه الشيعة" }]]);
  const synthCompact = { id: 99904, title: "اختبار مضغوط", citations: [{ source_id: "misbah_al_mutahajjid", page: 12 }] };
  const synthCompactProv = renderProvenanceHtml(synthCompact, { sourcesById: synthResolvedMap, citationsById: {} });
  assert(
    synthCompactProv.includes("<span>مصباح المتهجد</span>") && synthCompactProv.includes("<dd>الشيخ الطوسي</dd>"),
    "renderProvenanceHtml must expand compact source_id citations when sourcesById is populated"
  );
  assert(!readerJs.includes("hasFallbackCits"), "reader.js must not retain broken hasFallbackCits fallback masking citRes.complete === false");

  const rec305 = datasets.full.find(r => r.id === 305);
  const cit305 = datasets.citations["305"];
  const citations305 = (cit305 && Array.isArray(cit305.citations) ? cit305.citations : (rec305 && rec305.citations)) || [];
  const notice305 = getCitationPendingNoticeText(citations305, { verification_tier: rec305?.verification_tier || "source_linked" });
  assert(notice305.includes("المرجع الثانوي") && notice305.includes("للمصدر الأولي"), `ID 305 must emit mixed-pagination notice (got: "${notice305}")`);
  const synthMixedGeneric = [
    { source_id: "bihar_al_anwar", source_tier: "secondary", volume: 99, page: 114, narrator_specificity: "specific" },
    { source_id: "misbah_al_zair", source_tier: "primary", narrator_specificity: "generic_umbrella" }
  ];
  const noticeMixedGeneric = getCitationPendingNoticeText(synthMixedGeneric, { verification_tier: "umbrella_linked" });
  assert(noticeMixedGeneric.includes("المرجع الثانوي") && noticeMixedGeneric.includes("والرواة") && noticeMixedGeneric.includes("للمصدر الأولي"), `Synthetic mixed-pagination record with generic_umbrella mismatch (got: "${noticeMixedGeneric}")`);

  assert(!coreJs.includes("صلوات ركعتية (نماز)"), "core-app.js must not contain legacy 'صلوات ركعتية (نماز)' category fallback");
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

  // =========================================================================
  // 7. Runtime Tests: Qibla Auto-Live + iOS Fallback, Exact GPS, Imsakiyah Fasting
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
      globalThis.setTimeout = () => nextTimerId++;
      globalThis.clearTimeout = () => {};
      globalThis.requestAnimationFrame = () => nextTimerId++;
      globalThis.cancelAnimationFrame = () => {};
      globalThis.localStorage = createMockStorage();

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
      globalThis.window = {
        addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); }
      };
      globalThis.document = doc;
      coreHooks.resetSharedModalState = key => { state.qiblaDialogOpen = key === "qiblaDialogOpen"; };
      coreHooks.showModal = () => { byId.get("modalRoot").hidden = false; };

      // 7a. Qibla auto-live (non-iOS)
      state.coords = { lat: 31.891234, lng: 47.213456 };
      globalThis.DeviceOrientationEvent = function DeviceOrientationEvent() {};
      const qiblaMod = await import("../../assets/js/qibla.js");
      qiblaMod.openQiblaDialog();
      assert((listeners.get("deviceorientationabsolute")?.size || 0) === 1 && (listeners.get("deviceorientation")?.size || 0) === 1, "Qibla modal must automatically attach orientation listeners on open");
      assert(byId.get("qiblaCtaBar").hidden === true && byId.get("qiblaHeadingCard").hidden === true, "Qibla CTA bar and heading card must stay hidden before live sensor heading arrives");

      Array.from(listeners.get("deviceorientationabsolute"))[0]({ absolute: true, alpha: 180 });
      assert(byId.get("qiblaCompassWrap").dataset.mode === "live", `Qibla compass must enter live mode automatically on sensor event (got ${byId.get("qiblaCompassWrap").dataset.mode})`);
      assert(byId.get("qiblaHeadingCard").hidden === false && byId.get("qiblaHeadingVal").textContent !== "—", "Qibla heading card must become visible with live heading in live mode");
      assert(!byId.get("qiblaModePill").textContent.includes("بوصلة حية") && byId.get("qiblaModePill").textContent === "وجّه السهم نحو الكعبة", `Live Qibla mode pill mismatch (got '${byId.get("qiblaModePill").textContent}')`);
      lazyHooks.stopQiblaCompass?.();

      // 7b. Qibla iOS permission granted
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1", maxTouchPoints: 5 });
      let iosReqCalls = 0;
      globalThis.DeviceOrientationEvent = { requestPermission() { iosReqCalls++; return Promise.resolve("granted"); } };
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(iosReqCalls === 1 && (listeners.get("deviceorientation")?.size || 0) === 1 && byId.get("qiblaCtaBar").hidden === true, "iOS Qibla open must requestPermission and start live compass with no button shown");
      lazyHooks.stopQiblaCompass?.();

      // 7c. Qibla iOS permission rejected
      globalThis.DeviceOrientationEvent = { requestPermission() { return Promise.reject(new Error("NotAllowedError: user gesture required")); } };
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(byId.get("qiblaCompassWrap").dataset.mode === "ios-permission" && byId.get("qiblaCtaBar").hidden === false && byId.get("qiblaCtaBar").innerHTML.includes('id="qiblaPermissionBtn"'), "Rejected iOS requestPermission must show minimal #qiblaPermissionBtn fallback");
      lazyHooks.stopQiblaCompass?.();

      // 7d. Non-iOS Chromium with requestPermission returning "denied"
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", maxTouchPoints: 0 });
      let nonIosReqCalls = 0;
      globalThis.DeviceOrientationEvent = { requestPermission() { nonIosReqCalls++; return Promise.resolve("denied"); } };
      qiblaMod.openQiblaDialog();
      await Promise.resolve(); await Promise.resolve();
      assert(nonIosReqCalls === 0 && byId.get("qiblaCompassWrap").dataset.mode !== "ios-denied" && byId.get("qiblaCtaBar").hidden === true, "Non-iOS Chromium must skip iOS permission flow and keep #qiblaCtaBar hidden");
      lazyHooks.stopQiblaCompass?.();

      // 7e. Exact GPS coordinates preserved end-to-end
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

      // 7f. Monthly Imsakiyah fasting classification (Shia Ja'fari fiqh)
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
      assert(safarMon && safarMon.type === "recommended" && safarMon.isWeekly === true && safarMon.occasion === "" && safarMon.reasons.length === 0, "Weekly-only Monday must have empty occasion (no 'الاثنين' badge)");
      const safarThu = getFast({ month: 2, day: 8, dow: 4, daysInMonth: 29 });
      assert(safarThu && safarThu.type === "recommended" && safarThu.isWeekly === true && safarThu.occasion === "" && safarThu.reasons.length === 0, "Weekly-only Thursday must have empty occasion (no 'الخميس' badge)");
      assert(getFast({ month: 2, day: 6, dow: 2 }) === null, "Ordinary Tuesday in Safar must not be marked");

      const rajab1Mon = getFast({ month: 7, day: 1, dow: 1, daysInMonth: 30 });
      assert(rajab1Mon && rajab1Mon.type === "recommended" && rajab1Mon.occasion === "أول رجب" && !rajab1Mon.reasons.includes("الاثنين"), "1 Rajab on Monday must show only 'أول رجب'");
      const ghadirThu = getFast({ month: 12, day: 18, dow: 4, daysInMonth: 30 });
      assert(ghadirThu && ghadirThu.type === "recommended" && ghadirThu.occasion === "عيد الغدير" && !ghadirThu.reasons.includes("الخميس"), "18 Dhu al-Hijjah on Thursday must show only 'عيد الغدير'");

      const annualChecks = [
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
      ];
      for (const [args, expectedReason] of annualChecks) {
        const res = getFast(args);
        assert(res && res.type === "recommended" && res.reason === expectedReason, `Expected recommended fasting '${expectedReason}' for ${args.month}/${args.day}, got ${JSON.stringify(res)}`);
      }
      assert(getFast({ month: 7, day: 29, dow: 2, daysInMonth: 30 }) === null, "29 Rajab in a 30-day Rajab month (non-Mon/Thu) must not be marked");
    }
  );

  // =========================================================================
  // 8. Runtime Tests: Notification Direct-Enable, Popover Toggle, Disable & Blocked Recovery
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
      globalThis.setTimeout = (fn, ms) => {
        if (typeof fn === "function" && (ms === undefined || ms <= 50)) queuedTimers.push(fn);
        return fakeTimer++;
      };
      globalThis.clearTimeout = () => {};
      globalThis.requestAnimationFrame = fn => { if (typeof fn === "function") fn(); return fakeTimer++; };
      globalThis.localStorage = createMockStorage();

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
      globalThis.document = dom.doc;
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

      // 8a. Permission "default" -> direct enable without opening popover
      syncNotifBtn();
      await handleNotifBtnClick({ stopPropagation() {} });
      assert(permRequestCount === 1 && byId.get("notifPopover").hidden === true, "Clicking #notifBtn while permission==='default' must enable directly without opening popover");
      assert(byId.get("notifBtn").getAttribute("aria-label") === "الإشعارات مفعّلة" && byId.get("notifBtn").classList.contains("is-active"), "Enabled #notifBtn must have active label and class");

      // 8b. Enabled + granted -> toggles popover open
      await handleNotifBtnClick({ stopPropagation() {} });
      assert(byId.get("notifPopover").hidden === false && byId.get("notifBtn").getAttribute("aria-expanded") === "true" && byId.get("notifStateBadge").textContent === "مفعّلة" && byId.get("notifStatusText").textContent === "", "Clicking #notifBtn while enabled must open #notifPopover cleanly");

      // 8c. Quick disable closes popover, persists enabled:false, and stops scheduling
      handleNotifDisableClick({ preventDefault() {}, stopPropagation() {} });
      assert(state.alertPrefs.enabled === false && byId.get("notifPopover").hidden === true, "handleNotifDisableClick must disable and immediately close #notifPopover");
      assert(byId.get("notifBtn").getAttribute("aria-expanded") === null && byId.get("notifBtn").getAttribute("aria-controls") === null && byId.get("notifBtn").getAttribute("aria-label") === "تفعيل الإشعارات" && !byId.get("notifBtn").classList.contains("is-active"), "Disabled #notifBtn must revert ARIA and active class");
      assert(byId.get("notifDisableBtn").getAttribute("aria-pressed") === "true" && byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "true", "Disable buttons must reflect aria-pressed='true'");
      assert(JSON.parse(globalThis.localStorage.getItem("mafatih_alert_prefs_v1")).enabled === false, "handleNotifDisableClick must persist enabled: false");
      const scheduledWhenDisabled = coreHooks.scheduleNextStationAlert(new Date("2026-06-15T09:00:00Z"), [{ id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-06-15T10:00:00Z"), isCore: true }]);
      assert(scheduledWhenDisabled === null, "scheduleNextStationAlert must schedule nothing when alertPrefs.enabled === false");

      // 8d. Disabled + granted -> direct re-enable without opening popover
      await handleNotifBtnClick({ stopPropagation() {} });
      assert(state.alertPrefs.enabled === true && byId.get("notifPopover").hidden === true && byId.get("notifBtn").classList.contains("is-active"), "Clicking #notifBtn while disabled must directly re-enable without opening popover");

      // 8e. Approximate 2-decimal coords & full-precision GPS preservation
      assert(formatApproxCoords(24.7136, 46.6753) === "24.71°, 46.68°" && formatApproxCoords(31.891234, 47.213456) === "31.89°, 47.21°", "formatApproxCoords must round to 2 decimals");
      state.location = { lat: 24.713649, lng: 46.675296, cityAr: "الرياض", countryAr: "السعودية", tz: "Asia/Riyadh", source: "gps" };
      state.locationDialogOpen = true;
      syncLocationUI();
      assert(byId.get("locCurrentCity").textContent === "الرياض — السعودية" && byId.get("locCurrentBadge").textContent === "GPS" && byId.get("locCurrentCoords").textContent === "24.71°, 46.68°" && state.location.lat === 24.713649 && state.location.lng === 46.675296, "syncLocationUI must display city, GPS badge, approx coords while preserving full precision");

      // 8f. Blocked permission recovery (enabled=false + denied)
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
  // 9. Runtime Tests: Hijri Offset Normalization & Modal In-Place Reset
  // =========================================================================
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage"],
      state: ["hijriOffset", "hijri", "viewHijri", "selectedDay"],
      coreHooks: { renderWorshipTimes: undefined, renderTrackerTab: undefined, renderLibraryTab: undefined },
      cleanup() { dismissToast(); }
    },
    async () => {
      for (const val of [-365, -30, -5, -2, -1, 0, 1, 2, 5, 14, 365]) {
        assert(normalizeHijriOffset(val) === val && normalizeHijriOffset(String(val)) === val, `normalizeHijriOffset must accept integer ${val}`);
      }
      assert(normalizeHijriOffset("abc") === 0 && normalizeHijriOffset(1.5) === 0, "normalizeHijriOffset must reject non-integers");

      const mockLS = createMockStorage();
      globalThis.localStorage = mockLS;
      const { doc, byId, bySelector: elMap } = createMockDocument({
        elements: [
          ["dlgTitle", "h2"], ["dlgBody", "div"], ["modalRoot", "div"],
          ["snack", "div"], ["snackMsg", "span"], ["snackIcon", "svg"], ["snackActionBtn", "button"], ["a11yStatus", "div"],
          ["hijriOffsetBtn", "button"], ["hijriDateLabel", "span"], ["hijriOffsetBadge", "span"],
          ["hijriDlgPreviewDate", "div"], ["hijriDlgPreviewGreg", "div"], ["hijriDlgPreviewBadge", "span"],
          ["hijriCustomDecBtn", "button"], ["hijriCustomIncBtn", "button"], ["hijriCustomOffsetInput", "input"],
          ["hijriDlgResetBtn", "button"], ["hijriDlgApplyBtn", "button"]
        ]
      });
      globalThis.document = doc;
      const dlgTitle = byId.get("dlgTitle");
      const dlgBody = byId.get("dlgBody");
      const modalRoot = byId.get("modalRoot");
      const previewDateEl = byId.get("hijriDlgPreviewDate");
      const previewBadgeEl = byId.get("hijriDlgPreviewBadge");
      const decBtn = byId.get("hijriCustomDecBtn");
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
      inputEl.focus = () => { inputFocusCalls += 1; globalThis.document.activeElement = inputEl; };
      inputEl.select = () => { inputSelectCalls += 1; };
      inputEl.blur = () => {
        inputBlurCalls += 1;
        if (globalThis.document.activeElement === inputEl) globalThis.document.activeElement = null;
        if (typeof inputEl.onblur === "function") inputEl.onblur();
      };
      await openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));
      assert(modalRoot.hidden === false && dlgBody.innerHTML.includes('id="hijriAdjustDialog"') && inputEl.value === "14" && previewBadgeEl.textContent === "+14 يوماً", "Re-opened Hijri modal must reflect +14");
      globalThis.document.activeElement = resetBtn;
      resetBtn.onclick();
      assert(state.hijriOffset === 0 && mockLS.getItem(HIJRI_OFFSET_KEY) === "0" && inputEl.value === "0" && previewBadgeEl.textContent === "افتراضي" && resetBtn.disabled === true && modalRoot.hidden === false && inputFocusCalls === 0 && inputSelectCalls === 0, "Resetting Hijri offset must reset in place without closing modal or focusing input");

      for (let i = 0; i < 3; i++) decBtn.onclick();
      assert(inputEl.value === "-3" && previewBadgeEl.textContent === "−3 أيام", "Stepping draft to -3 must update input and preview");
      globalThis.document.activeElement = inputEl;
      resetBtn.onclick();
      assert(inputBlurCalls === 1 && inputFocusCalls === 0 && inputSelectCalls === 0 && globalThis.document.activeElement !== inputEl && inputEl.value === "0" && previewBadgeEl.textContent === "افتراضي" && modalRoot.hidden === false, "Resetting uncommitted draft while input focused must blur input and keep modal open");
    }
  );

  // =========================================================================
  // 10. Runtime Test: Reader Compact Citation Load Failure & Retry Recovery
  // =========================================================================
  await withMockEnv(
    {
      globalKeys: ["document", "window"],
      state: ["activeReader", "sourcesById", "citationsById", "progress"],
      coreHooks: ["loadProvenancePopoverModule"],
      lazyHooks: ["isCitationBucketCached", "renderProvenanceHtml"]
    },
    async () => {
      const { renderReaderItemContent } = await import("../../assets/js/reader.js");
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
      sourcesAcc.querySelector = sel => {
        if (sel === ".prov-box") return provBox;
        if (sel === "summary") return summaryEl;
        return null;
      };
      const { doc, byId } = createMockDocument({
        page: "aml",
        elements: [
          ["readerView", "main", { hidden: false }],
          ["readerBody", "div"],
          ["a11yStatus", "div"]
        ]
      });
      const readerBody = byId.get("readerBody");
      sourcesAcc.parentNode = readerBody;
      readerBody.querySelector = sel => {
        if (sel === "#readerSourcesAccordion") return sourcesAcc;
        if (sel === ".prov-box") return provBox;
        return null;
      };
      readerBody.querySelectorAll = () => [];
      globalThis.document = doc;
      globalThis.window = { location: { search: "" } };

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
          if (!shouldSucceed) {
            return { complete: false, sourcesLoaded: false, failedBuckets: [0], aborted: false };
          }
          state.sourcesById = new Map([
            ["misbah_al_mutahajjid", { source_id: "misbah_al_mutahajjid", book_title: "مصباح المتهجد", author: "الشيخ الطوسي", edition: "مؤسسة فقه الشيعة" }]
          ]);
          return { complete: true, sourcesLoaded: true, failedBuckets: [], aborted: false };
        },
        refreshActiveProvenanceSection() {
          refreshCalls++;
          provBox.innerHTML = renderProvenanceHtml(state.activeReader.item);
        }
      });

      const compactItem = {
        id: 1,
        title: "دعاء اختباري",
        arabic_text: "اللهم صل على محمد وآل محمد",
        citations: [{ source_id: "misbah_al_mutahajjid", page: 5 }]
      };
      renderReaderItemContent(compactItem, null, "1447-09-01");

      sourcesAcc.open = true;
      sourcesAcc.dispatchEvent({ type: "toggle" });
      await new Promise(resolve => setTimeout(resolve, 20));

      assert(
        ensureCalls === 1 &&
        refreshCalls === 0 &&
        provBox.innerHTML.includes("تعذر تحميل المصادر والتخريج") &&
        provBox.innerHTML.includes('id="readerSourcesRetryBtn"') &&
        retryBtn && typeof retryBtn.onclick === "function",
        "Expanding #readerSourcesAccordion with compact source_id citations and failed ensureCitationsLoaded must render error state with #readerSourcesRetryBtn"
      );

      shouldSucceed = true;
      retryBtn.onclick();
      await new Promise(resolve => setTimeout(resolve, 20));

      assert(
        ensureCalls === 2 &&
        refreshCalls === 1 &&
        provBox.innerHTML.includes("<span>مصباح المتهجد</span>") &&
        provBox.innerHTML.includes("<dd>الشيخ الطوسي</dd>"),
        "Clicking #readerSourcesRetryBtn after connectivity returns must load sources_catalog and render full book title and author"
      );
    }
  );

  return {
    name: "ux-core",
    ok: errors.length === 0,
    errors,
    summary: `Core UX, Arabic formatting, Imsakiyah, notifications, Qibla/GPS, Hijri modal, Reader/Tasbih/Backup/Qada/Offline parity, and tier-aware provenance (${mafatihOnlyCount} mafatih_only, ${structuralNoteCount} structural_note, ${sourceLinkedPendingCount} pending source_linked) verified`
  };
}

await runCli(import.meta.url, validateUxCore, { loadDatasets: true, exitOnPass: true });
