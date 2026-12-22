/**
 * Consolidated Reader, Layout, Sepia, Print & v277 UX Validator:
 * 1. Standalone aml.html Deed Reader (aml.html?id URL, single-row header, top metadata + inline-end Complete button when from=times, bottom Sources accordion, floating Tasbih FAB, Back-to-Top, auto-scroll, removed dead controls & #readerCopyBtn, guidance sheet with Wudu first & collapsed).
 * 2. Standalone aml.html desktop 0px rail padding reset, root sepia boot hydration, and #themeMeta sync.
 * 3. Shared @media print layout across base.css, times.css (:has() Imsakiyah isolation + print-color-adjust:exact), and aml.css.
 * 4. Tracker single-row 4-cell divided rectangle & SW upgrade safety, bfcache/pageshow sync, and calendar.html badge removal.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { runThemeBootSandbox } from "./lib/mocks.mjs";
import { getAccordionItems } from "../../assets/js/core-app.js";
import "../../assets/js/deed-modal.js";
import { coreHooks } from "../../assets/js/state.js";
import { buildDeedUrl } from "../../assets/js/reader.js";

function runThemeBoot({ pathname, theme = "light", sepia = false }) {
  const storageEntries = new Map();
  if (theme) storageEntries.set("mafatih_theme", theme);
  storageEntries.set("mafatih_reader_prefs", JSON.stringify({ fontSize: 17, lineHeight: 2.15, sepia }));
  const { theme: appliedTheme, readerSurface, themeMeta } = runThemeBootSandbox({ pathname, storageEntries });
  return { theme: appliedTheme, readerSurface, themeMeta };
}

export async function validateUxReaderLayout() {
  const { errors, assert } = createAssert();

  const amlHtml = readText("aml.html");
  const amlCss = readText("assets/css/aml.css");
  const amlJs = readText("assets/js/pages/aml.js");
  const readerJs = readText("assets/js/reader.js");
  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const tasbihJs = readText("assets/js/tasbih-modal.js");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const provJs = readText("assets/js/provenance-popover.js");
  const prefsJs = readText("assets/js/collections-prefs.js");
  const trackerHtml = readText("tracker.html");
  const trackerCss = readText("assets/css/tracker.css");
  const trackerTasbihJs = readText("assets/js/pages/tracker.js");
  const worshipHistoryJs = readText("assets/js/worship-history.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarCss = readText("assets/css/calendar.css");
  const crossTabJs = readText("assets/js/cross-tab-sync.js");

  // === PART 1: Standalone aml.html Deed Reader & v277 Reader Rules ===
  assert(readerJs.includes("buildDeedUrl(") && readerJs.includes("navigator.share({ title, url })") && readerJs.includes("تم نسخ رابط العمل إلى الحافظة") && !readerJs.includes("READER_VIEW_HTML") && !readerJs.includes("ensureReaderOverlay"), "reader.js must build aml.html?id=<id> URLs, share/copy the deed URL, and not inject overlay DOM");
  assert(coreJs.includes("getRequestedDeedIdFromUrl") && coreJs.includes("redirectLegacyDeedUrlIfNeeded") && coreJs.includes("window.location.replace(`/aml?id=") && amlJs.includes("openItemReader("), "core-app.js must redirect legacy ?deed=<id> links to /aml?id=<id> and pages/aml.js must load the deed");
  const canonicalUrl = buildDeedUrl(42);
  assert(canonicalUrl.includes("/aml?id=42") && !canonicalUrl.includes("from=times"), `buildDeedUrl(42) must remain a clean canonical /aml?id=42 URL without from=times (got ${canonicalUrl})`);

  for (const id of ["readerBackBtn", "readerTitle", "readerSaveBtn", "readerShareBtn", "readerGuideBtn", "readerAutoScrollBtn", "readerTasbihFab", "readerScrollTopBtn"]) {
    assert(amlHtml.includes(`id="${id}"`), `aml.html must include #${id}`);
  }
  assert(/\.reader-header\{[^}]*flex-wrap:nowrap/.test(amlCss) && /\.reader-title\{[^}]*white-space:nowrap[^}]*text-overflow:ellipsis/.test(amlCss), "aml.css must keep .reader-header on a single horizontal row");

  assert(readerJs.includes('id="readerCompleteBtn"') && !readerJs.includes('id="readerCompleteBar"') && !amlCss.includes(".reader-complete-bar") && !overlaysCss.includes(".reader-complete-bar"), "reader.js must place #readerCompleteBtn in .timing-head and remove standalone #readerCompleteBar");
  assert(coreJs.includes("&from=") && timesJs.includes('from: "times"'), "core-app.js and pages/times.js must pass from=times on deed links opened from index.html");
  assert(readerJs.includes('params.get("from") === "times"') && readerJs.includes("const allowComplete = isOpenedFromTimesPage()") && readerJs.includes("(nonActionable || !allowComplete)"), "reader.js must only render #readerCompleteBtn when opened with from=times");
  assert(!readerJs.includes("readerCopyBtn") && !readerJs.includes("copyTextWithFeedback") && !readerJs.includes("نسخ النص") && !amlHtml.includes("readerCopyBtn") && !amlCss.includes(".reader-copy-btn") && !amlCss.includes(".reader-arabic-actions"), "aml.html, reader.js, and aml.css must completely remove #readerCopyBtn and dead copy-text code");

  const descIdx = readerJs.indexOf("${descHtml}");
  const timingIdx = readerJs.indexOf("${timingHtml}");
  const textIdx = readerJs.indexOf("${textBlock}");
  const sourcesIdx = readerJs.indexOf("${sourcesAccordionHtml}");
  assert(descIdx !== -1 && timingIdx !== -1 && textIdx !== -1 && sourcesIdx !== -1 && descIdx < timingIdx && timingIdx < textIdx && textIdx < sourcesIdx, "reader.js #readerBody order must be: description -> timing metadata (with complete button) -> text -> bottom Sources accordion");

  for (const removedId of ["readerSearchBtn", "readerSearchBar", "readerTypoBtn", "readerTypoPopover", "readerSourceBtn", "readerSourcePopover", "readerReciteDock", "readerReciteDockBtn", "readerCounterBtn", "readerCounterStrip", "readerPrepDisclosure", "readerCompleteBar"]) {
    assert(!readerJs.includes(`id="${removedId}"`) && !amlHtml.includes(`id="${removedId}"`), `aml.html/reader.js must NOT render removed #${removedId}`);
  }
  assert(!readerJs.includes("آداب وكيفية الأداء"), "reader.js must remove standalone 'آداب وكيفية الأداء' from reader body");
  assert(readerJs.includes("إرشادات التحضير والأداء") && amlHtml.includes("إرشادات التحضير والأداء"), "aml.html and reader.js must present merged guidance under 'إرشادات التحضير والأداء'");
  assert(readerJs.includes("{ showCompleteBtn: false }") && readerJs.includes("{ includeWudu: true, wuduFirst: true, defaultOpenFirst: false }") && !readerJs.includes("renderOptionalWuduHtml") && !readerJs.includes("bindOptionalWuduHandlers") && !readerJs.includes("اختياري"), "reader.js must omit Complete button and optional Wudu box in #readerGuideBody and render Wudu first & collapsed by default");
  assert(!readerJs.includes("RECURRENCE_LABELS_AR") && !readerJs.includes("timing-pill") && !deedSharedCss.includes(".timing-pill"), "reader.js and deed-shared.css must remove all frequency/recurrence badges (.timing-pill / RECURRENCE_LABELS_AR) from aml.html");
  assert(readerJs.includes("const readerPrepCheckedSteps = new Set()") && readerJs.includes("readerPrepCheckedSteps.clear()") && !readerJs.includes("bindModalChecklistHandlers") && !readerJs.includes("setStepChecked"), "reader.js must track preparation checkmarks in memory only (reset on load) and never couple them to deed completion");

  const wuduFirstItems = getAccordionItems([
    { title: "فضيلة هذا العمل", text: "فضل عظيم." },
    { title: "النية واستقبال القبلة", text: "استقبال القبلة." },
    { title: "كيفية الأداء", text: "قراءة النص." }
  ], { includeWudu: true, wuduFirst: true });
  assert(wuduFirstItems.length === 4 && wuduFirstItems[0].title.includes("الوضوء") && !wuduFirstItems[0].title.includes("اختياري"), `getAccordionItems(..., { includeWudu: true, wuduFirst: true }) must put Wudu first without اختياري`);
  const guideBarHtml = coreHooks.buildModalProgressBarHtml({ done: false, steps: [0] }, 4, { showCompleteBtn: false });
  assert(guideBarHtml.includes("1/4") && !guideBarHtml.includes("dlgCompleteAllBtn") && !guideBarHtml.includes("إكمال العمل"), "buildModalProgressBarHtml(..., { showCompleteBtn: false }) must omit Complete Deed button");
  assert(amlHtml.includes('id="readerGuideBtn"') && !amlHtml.includes("#ic-water_drop") && amlHtml.includes("#ic-menu_book") && readerJs.includes('const guideIcon = "menu_book"'), "aml.html and reader.js must render menu_book instead of water_drop on #readerGuideBtn and #readerGuideTitle");

  assert(readerJs.includes('<details class="reader-sources-accordion" id="readerSourcesAccordion">') && readerJs.includes("المصادر") && amlCss.includes(".reader-sources-accordion"), "reader.js and aml.css must render Sources ('المصادر') in a collapsed-by-default accordion");
  assert(readerJs.includes("hasEmbeddedCitations") && readerJs.includes("merged.citations") && readerJs.includes("c.primary_book || c.book_title") && readerJs.includes("mod.ensureCitationsLoaded({ itemId: it.id, refresh: false })") && provJs.includes("options.refresh === false"), "reader.js must use embedded merged.citations before fetching catalog citations and pass refresh: false");
  assert(tasbihJs.includes(".tasbih-actions") && tasbihJs.includes("isViewingGuideDeed") && tasbihJs.includes(".tasbih-complete-banner, .tasbih-preset-note") && /\.tasbih-preset-note-link\{[^}]*min-height:44px/.test(tasbihSharedCss), "tasbih-modal.js and tasbih-shared.css must place .tasbih-preset-note below .tasbih-actions, guard full-area taps, suppress self-links, and keep .tasbih-preset-note-link >= 44px");
  assert(/\.reader-tasbih-fab\{[^}]*inset-inline-end:16px/.test(amlCss) && /\.reader-scroll-top\{[^}]*inset-inline-start:16px/.test(amlCss), "aml.css must position .reader-tasbih-fab on the left (inset-inline-end) and .reader-scroll-top on the right (inset-inline-start) in RTL");
  assert(tasbihJs.includes('const readerView = $("#readerView")') && tasbihJs.includes("pauseReaderAutoScroll") && tasbihJs.includes("openNativeDialog(root)") && tasbihJs.includes("closeNativeDialog(root)") && !tasbihJs.includes("readerView.inert"), "tasbih-modal.js must open/close Tasbih over Reader via native <dialog> and pause auto-scroll without mutating #readerView.inert");
  assert(readerJs.includes('bindClick("#readerAutoScrollBtn", () => toggleReaderAutoScroll())') && !amlCss.includes(".reader-recite-dock") && !overlaysCss.includes(".reader-recite-dock"), "reader.js must wire #readerAutoScrollBtn directly to toggleReaderAutoScroll() with zero bottom dock CSS");

  // === PART 2: aml.html Desktop Rail Padding Reset & Root Sepia Boot Hydration ===
  assert(/@media\s*\(min-width:840px\)\s*\{[\s\S]*?body\[data-page="aml"\]\{padding-inline-start:0\}/.test(amlCss), 'assets/css/aml.css must reset body[data-page="aml"]{padding-inline-start:0} inside @media (min-width:840px)');
  assert(amlCss.includes('html[data-reader-surface="sepia"] body[data-page="aml"],html[data-reader-surface="sepia"] .reader-view'), 'assets/css/aml.css must scope light sepia tokens to html[data-reader-surface="sepia"] body[data-page="aml"] and .reader-view');
  assert(amlCss.includes('html[data-theme="dark"][data-reader-surface="sepia"] body[data-page="aml"],html[data-theme="dark"][data-reader-surface="sepia"] .reader-view'), 'assets/css/aml.css must scope dark sepia tokens to html[data-theme="dark"][data-reader-surface="sepia"] body[data-page="aml"] and .reader-view');
  assert(amlCss.includes('html[data-contrast="high"][data-reader-surface="sepia"] body[data-page="aml"]'), 'assets/css/aml.css must preserve high-contrast sepia tokens on body[data-page="aml"]');
  const amlLightSepia = runThemeBoot({ pathname: "/aml.html", theme: "light", sepia: true });
  assert(amlLightSepia.readerSurface === "sepia" && amlLightSepia.themeMeta === "#F6EFE0", `theme-boot.js on /aml.html (light+sepia) must set data-reader-surface="sepia" and #themeMeta="#F6EFE0"`);
  const amlDarkSepia = runThemeBoot({ pathname: "/aml", theme: "dark", sepia: true });
  assert(amlDarkSepia.readerSurface === "sepia" && amlDarkSepia.themeMeta === "#211B14", `theme-boot.js on /aml (dark+sepia) must set data-reader-surface="sepia" and #themeMeta="#211B14"`);
  const amlLightStd = runThemeBoot({ pathname: "/aml", theme: "light", sepia: false });
  assert(amlLightStd.readerSurface === null && amlLightStd.themeMeta === "#F5FBF8", `theme-boot.js on /aml (light, sepia off) must omit data-reader-surface and set #themeMeta="#F5FBF8"`);
  for (const nonReaderPath of ["/", "/index.html", "/settings", "/calendar", "/library", "/tracker"]) {
    const res = runThemeBoot({ pathname: nonReaderPath, theme: "light", sepia: true });
    assert(res.readerSurface === null && res.themeMeta === "#F5FBF8", `theme-boot.js on non-reader route ${nonReaderPath} must not apply sepia surface or sepia #themeMeta`);
  }
  assert(coreJs.includes('document.documentElement.getAttribute("data-reader-surface") === "sepia"') && coreJs.includes('"#211B14"') && coreJs.includes('"#F6EFE0"'), "assets/js/core-app.js applyTheme() must preserve sepia #themeMeta colors");
  assert(prefsJs.includes('document.documentElement.setAttribute("data-reader-surface", "sepia")') && prefsJs.includes('document.documentElement.removeAttribute("data-reader-surface")') && prefsJs.includes('"#211B14"') && prefsJs.includes('"#F6EFE0"'), "assets/js/collections-prefs.js syncTypographyControlsUI() must keep documentElement[data-reader-surface] and #themeMeta synchronized");

  // === PART 3: Print Layout (base.css, times.css, aml.css) ===
  const basePrint = baseCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(basePrint), "assets/css/base.css must define a shared @media print block");
  for (const sel of ["#appBar", "#bottomNav", "#tasbihFab", ".snack", ".adhan-banner", "#tasbihModalRoot", ".m-scrim", ".dlg-actions"]) {
    assert(basePrint.includes(sel), `assets/css/base.css @media print must hide ${sel}`);
  }
  assert(/html,body\{[^}]*background:#fff!important[^}]*color:#000!important[^}]*padding:0!important/.test(basePrint), "assets/css/base.css @media print must reset html/body to white background, black text, and zero padding");
  assert(basePrint.includes('html[data-theme="dark"]') && basePrint.includes("main.wrap") && basePrint.includes(".shell-sidebar") && basePrint.includes("break-inside:avoid"), "assets/css/base.css @media print must reset dark theme tokens, collapse main.wrap/.shell-sidebar, and set break-inside:avoid on cards");

  const timesPrint = timesCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(timesPrint), "assets/css/times.css must keep @media print at the end of the file");
  assert(timesPrint.includes("body:has(#modalRoot.modal-root--timetable:not([hidden])) main.wrap{display:none!important}"), "assets/css/times.css @media print must scope main.wrap hiding to body:has(#modalRoot.modal-root--timetable:not([hidden]))");
  assert(!/#stickyClockBar\s*,\s*main\.wrap/.test(timesPrint) && timesPrint.includes("#stickyClockBar"), "assets/css/times.css @media print must hide #stickyClockBar without hiding main.wrap unconditionally");
  assert(timesPrint.includes("print-color-adjust:exact") && timesPrint.includes("-webkit-print-color-adjust:exact") && timesPrint.includes("position:static!important"), "assets/css/times.css @media print must declare print-color-adjust:exact and reset sticky positions to static");
  for (const sel of [".imsakiyah-legend-swatch.is-obligatory", ".imsakiyah-legend-swatch.is-recommended", ".imsakiyah-table tbody tr.is-fasting-obligatory", ".imsakiyah-table tbody tr.is-fasting-recommended", ".imsakiyah-table tbody tr.is-today"]) {
    assert(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\n]*print-color-adjust:exact`).test(timesPrint), `assets/css/times.css @media print must apply print-color-adjust:exact to ${sel}`);
  }

  const amlPrint = amlCss.match(/@media print\{[\s\S]*\}\s*$/)?.[0] || "";
  assert(Boolean(amlPrint), "assets/css/aml.css must define a @media print block");
  for (const sel of ["#readerBackBtn", ".reader-toolbar", "#readerProgressPct", "#readerProgressBar", "#readerResumeChip", "#readerScrollTopBtn", "#readerTasbihFab", ".reader-complete-btn", ".reader-sheet-root"]) {
    assert(amlPrint.includes(sel), `assets/css/aml.css @media print must hide ${sel}`);
  }
  assert(/\.reader-header\{[^}]*position:static!important/.test(amlPrint) && /\.arabic-seg\{[^}]*content-visibility:visible!important/.test(amlPrint), "assets/css/aml.css @media print must keep .reader-header static and set .arabic-seg content-visibility:visible");
  assert(amlPrint.includes('data-reader-surface="sepia"') && amlPrint.includes('data-theme="dark"') && amlPrint.includes("background:#fff!important") && amlPrint.includes("color:#000!important"), "assets/css/aml.css @media print must force #fff background and #000 ink across all themes/surfaces");

  // === PART 4: Tracker 4-Cell Grid, bfcache Sync, and Calendar Badge Removal (v277) ===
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
  assert(trackerHtml.includes('id="trackerFastingRow"') && trackerHtml.includes('id="trackerFastingToggleBtn"'), "tracker.html must include #trackerFastingRow inside #trackerChecklistCard");
  assert(worshipHistoryJs.includes("function countFastedDays(") && worshipHistoryJs.includes("fastedDays: countFastedDays("), "worship-history.js must count all fasted days in computeWorshipStreaks");
  assert(/\.tracker-summary-grid\{[^}]*display:grid[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)[^}]*gap:0[^}]*border-radius:14px[^}]*overflow:hidden/.test(trackerCss) && /\.tracker-summary-grid\s+\.tracker-summary-cell\s*\+\s*\.tracker-summary-cell\{[^}]*border-inline-start:/.test(trackerCss) && !/\.tracker-summary-grid\s+\.tracker-summary-cell:nth-child\(n\+3\)/.test(trackerCss), "tracker.css must style .tracker-summary-grid as a single-row 4-column unified divided rectangle");
  assert(!/import\s*\{[^}]*\bisValidQadaPace\b[^}]*\}\s*from\s*["']\.\.?\/state\.js["']/.test(trackerTasbihJs), "pages/tracker.js must not statically named-import isValidQadaPace from ../state.js (SW upgrade safety)");
  assert(!crossTabJs.includes("} else if (flags.needWorshipProgress)") && crossTabJs.includes("if (flags.needWorshipProgress)") && coreJs.includes("captureObservedStorageSnapshot()") && coreJs.includes("onPageHide?.()") && readerJs.includes("function resetTransientReaderUiOnLeave()") && amlJs.includes("resetTransientReaderUiOnLeave()"), "bfcache/pageshow sync must refresh worship progress UI and reset transient reader UI on leave/return");
  assert(!calendarJs.includes("gs-temporal-badge") && !calendarCss.includes(".gs-temporal-badge"), "calendar.js and calendar.css must omit .gs-temporal-badge from Search deed cards");

  return {
    name: "ux-reader-layout",
    ok: errors.length === 0,
    errors,
    summary: "Standalone aml.html Reader, root sepia boot hydration, shared/scoped @media print layout, Tracker 4-cell grid & SW safety, and Search badge removal verified"
  };
}

await runCli(import.meta.url, validateUxReaderLayout);
