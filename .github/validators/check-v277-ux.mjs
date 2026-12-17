#!/usr/bin/env node
/**
 * Zero-dependency regression validator for v277 UX/UI updates:
 *  1. tracker.html (#trackerHistoryCard) single unified 4-cell divided rectangle
 *  2. aml.html conditional #readerCompleteBtn (only when opened with from=times) & #readerCopyBtn removal
 *  3. aml.html #readerGuideSheet: no Complete button, Wudu first & non-optional, decoupled from deed completion, in-memory only (resets on reload)
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { getAccordionItems } from "../../assets/js/core-app.js";
import "../../assets/js/deed-modal.js";
import { coreHooks } from "../../assets/js/state.js";
import { buildDeedUrl } from "../../assets/js/reader.js";

export async function validateV277Ux() {
  const { errors, assert } = createAssert();

  const trackerHtml = readText("tracker.html");
  const trackerCss = readText("assets/css/tracker.css");
  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const readerJs = readText("assets/js/reader.js");
  const amlHtml = readText("aml.html");
  const amlCss = readText("assets/css/aml.css");
  const trackerTasbihJs = readText("assets/js/tracker-tasbih.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarCss = readText("assets/css/calendar.css");

  // 1. tracker.html (#trackerHistoryCard) 4-cell unified divided rectangle
  const historyMatch = trackerHtml.match(/<section[^>]*id="trackerHistoryCard"[\s\S]*?<\/section>/);
  assert(Boolean(historyMatch), "tracker.html must contain #trackerHistoryCard");
  if (historyMatch) {
    const historyHtml = historyMatch[0];
    assert(
      historyHtml.includes('class="tracker-summary-grid"') &&
      !historyHtml.includes('class="tracker-stats-row"') &&
      !historyHtml.includes('class="tracker-daily-boxes"'),
      "tracker.html #trackerHistoryCard must use single .tracker-summary-grid instead of split .tracker-stats-row + .tracker-daily-boxes"
    );
    const summaryCells = historyHtml.match(/class="tracker-summary-cell\b/g) || [];
    assert(
      summaryCells.length === 4,
      `tracker.html #trackerHistoryCard must contain exactly 4 .tracker-summary-cell items inside .tracker-summary-grid (got ${summaryCells.length})`
    );
    for (const id of ["trackerCurrentStreakVal", "trackerLongestStreakVal", "trackerFastingBox", "trackerFastingCountVal", "trackerTodayDhikrVal"]) {
      assert(historyHtml.includes(`id="${id}"`), `tracker.html #trackerSummaryGrid must preserve #${id}`);
    }
    const fastingCellMatch = historyHtml.match(/<button[^>]*id="trackerFastingBox"[\s\S]*?<\/button>/);
    assert(
      Boolean(fastingCellMatch) &&
      fastingCellMatch[0].includes('id="trackerFastingCountVal"') &&
      fastingCellMatch[0].includes('<span class="tracker-stat-lbl">صيام</span>') &&
      !fastingCellMatch[0].includes("tracker-outlined-title") &&
      !fastingCellMatch[0].includes("tracker-outlined-sub") &&
      !fastingCellMatch[0].includes("trackerFastingActions"),
      "tracker.html #trackerFastingBox must use uniform single-number + صيام label layout matching the other 3 cells"
    );
  }
  assert(
    trackerHtml.includes('id="trackerFastingRow"') &&
    trackerHtml.includes('id="trackerFastingToggleBtn"'),
    "tracker.html must include #trackerFastingRow inside #trackerChecklistCard for toggling fasting on any day"
  );
  const worshipHistoryJs = readText("assets/js/worship-history.js");
  assert(
    worshipHistoryJs.includes("function countFastedDays(") &&
    worshipHistoryJs.includes("fastedDays: countFastedDays("),
    "worship-history.js must count all fasted days (obligatory + mustahabb) in computeWorshipStreaks"
  );
  assert(
    /\.tracker-summary-grid\{[^}]*display:grid[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)[^}]*gap:0[^}]*border-radius:14px[^}]*overflow:hidden/.test(trackerCss) &&
    /\.tracker-summary-grid\s+\.tracker-summary-cell\s*\+\s*\.tracker-summary-cell\{[^}]*border-inline-start:/.test(trackerCss) &&
    !/\.tracker-summary-grid\s+\.tracker-summary-cell:nth-child\(n\+3\)/.test(trackerCss),
    "tracker.css must style .tracker-summary-grid as a single-row 4-column unified divided rectangle on both mobile and desktop"
  );
  assert(
    !/import\s*\{[^}]*\bisValidQadaPace\b[^}]*\}\s*from\s*["']\.\/state\.js["']/.test(trackerTasbihJs),
    "tracker-tasbih.js must not statically named-import newly-exported isValidQadaPace from ./state.js (SW upgrade safety)"
  );

  // 2. aml.html conditional #readerCompleteBtn (from=times only) & #readerCopyBtn removal
  assert(
    coreJs.includes('&from=') &&
    timesJs.includes('from: "times"'),
    "core-app.js and pages/times.js must pass from=times on deed links opened from index.html"
  );
  assert(
    readerJs.includes('params.get("from") === "times"') &&
    readerJs.includes("const allowComplete = isOpenedFromTimesPage()") &&
    readerJs.includes("(nonActionable || !allowComplete)"),
    "reader.js must only render #readerCompleteBtn when opened with from=times"
  );
  const canonicalUrl = buildDeedUrl(42);
  assert(
    canonicalUrl.includes("/aml?id=42") && !canonicalUrl.includes("from=times"),
    `buildDeedUrl(42) must remain a clean canonical URL without from=times (got ${canonicalUrl})`
  );
  assert(
    !readerJs.includes("readerCopyBtn") &&
    !readerJs.includes("copyTextWithFeedback") &&
    !readerJs.includes("نسخ النص") &&
    !amlHtml.includes("readerCopyBtn") &&
    !amlCss.includes(".reader-copy-btn") &&
    !amlCss.includes(".reader-arabic-actions"),
    "aml.html, reader.js, and aml.css must completely remove #readerCopyBtn and dead copy-text code"
  );

  // 3. aml.html #readerGuideSheet: no Complete button, Wudu first & non-optional & collapsed by default, decoupled & non-persisted
  assert(
    readerJs.includes("{ showCompleteBtn: false }") &&
    readerJs.includes("{ includeWudu: true, wuduFirst: true, defaultOpenFirst: false }") &&
    !readerJs.includes("renderOptionalWuduHtml") &&
    !readerJs.includes("bindOptionalWuduHandlers") &&
    !readerJs.includes("اختياري"),
    "reader.js must omit Complete button and optional Wudu box in #readerGuideBody and render Wudu first & collapsed by default"
  );
  const deedSharedCss = readText("assets/css/deed-shared.css");
  assert(
    !readerJs.includes("RECURRENCE_LABELS_AR") &&
    !readerJs.includes("timing-pill") &&
    !deedSharedCss.includes(".timing-pill"),
    "reader.js and deed-shared.css must remove all frequency/recurrence badges (.timing-pill / RECURRENCE_LABELS_AR) from aml.html"
  );
  const crossTabJs = readText("assets/js/cross-tab-sync.js");
  const amlPageJs = readText("assets/js/pages/aml.js");
  assert(
    !crossTabJs.includes("} else if (flags.needWorshipProgress)") &&
    crossTabJs.includes("if (flags.needWorshipProgress)") &&
    coreJs.includes("captureObservedStorageSnapshot()") &&
    coreJs.includes("onPageHide?.()") &&
    readerJs.includes("function resetTransientReaderUiOnLeave()") &&
    amlPageJs.includes("resetTransientReaderUiOnLeave()"),
    "bfcache/pageshow sync must always refresh worship progress UI and reset transient reader UI on leave/return"
  );
  assert(
    readerJs.includes("const readerPrepCheckedSteps = new Set()") &&
    readerJs.includes("readerPrepCheckedSteps.clear()") &&
    !readerJs.includes("bindModalChecklistHandlers") &&
    !readerJs.includes("setStepChecked"),
    "reader.js must track preparation checkmarks in memory only (reset on load) and never couple them to deed completion"
  );

  const synthSteps = [
    { title: "فضيلة هذا العمل", text: "فضل عظيم." },
    { title: "النية واستقبال القبلة", text: "استقبال القبلة." },
    { title: "كيفية الأداء", text: "قراءة النص." }
  ];
  const wuduFirstItems = getAccordionItems(synthSteps, { includeWudu: true, wuduFirst: true });
  assert(
    wuduFirstItems.length === 4 &&
    wuduFirstItems[0].title.includes("الوضوء") &&
    !wuduFirstItems[0].title.includes("اختياري"),
    `getAccordionItems(..., { includeWudu: true, wuduFirst: true }) must put Wudu first without اختياري (got: ${wuduFirstItems.map(x => x.title).join(" -> ")})`
  );

  const guideBarHtml = coreHooks.buildModalProgressBarHtml({ done: false, steps: [0] }, 4, { showCompleteBtn: false });
  assert(
    guideBarHtml.includes("1/4") &&
    !guideBarHtml.includes("dlgCompleteAllBtn") &&
    !guideBarHtml.includes("إكمال العمل"),
    "buildModalProgressBarHtml(..., { showCompleteBtn: false }) must omit Complete Deed button"
  );

  assert(
    amlHtml.includes('id="readerGuideBtn"') &&
    !amlHtml.includes('#ic-water_drop') &&
    amlHtml.includes('#ic-menu_book') &&
    readerJs.includes('const guideIcon = "menu_book"'),
    "aml.html and reader.js must render the guidance icon (menu_book) instead of water_drop on #readerGuideBtn and #readerGuideTitle"
  );

  // 4. calendar.html (Search) deed cards must not render frequency/recurrence badges
  assert(
    !calendarJs.includes("gs-temporal-badge") &&
    !calendarCss.includes(".gs-temporal-badge"),
    "calendar.js and calendar.css must omit frequency/recurrence badges (.gs-temporal-badge) from Search deed cards"
  );

  return {
    name: "v277-ux",
    ok: errors.length === 0,
    summary: "Tracker single-row 4-cell rectangle & SW upgrade safety, conditional aml.html #readerCompleteBtn (from=times), menu_book guidance icon, and calendar.html badge removal verified",
    errors
  };
}

await runCli(import.meta.url, validateV277Ux);
