import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {
  ROOT,
  STATIC_HTML_PAGES,
  readHtmlPage,
  readAllHtmlPages,
  readStylesCss,
  readSwJs,
} from "./helpers/app_sources.js";

const MAIN_JS = fs.readFileSync(path.join(ROOT, "js", "main.js"), "utf8");
const READER_JS = fs.readFileSync(path.join(ROOT, "js", "reader.js"), "utf8");
const LOCATION_JS = fs.readFileSync(path.join(ROOT, "js", "location-hub.js"), "utf8");
const CSS = readStylesCss();
const INDEX_HTML = readHtmlPage("index.html");
const ALL_PAGES = readAllHtmlPages();

function loadSourceMetadataHelpers() {
  const startIdx = MAIN_JS.indexOf("function hasActSourceMetadata(");
  const endIdx = MAIN_JS.indexOf("function renderActSourcePopoverHtml(");
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate hasActSourceMetadata block");

  const btnState = {
    "#dlgSourceBtn": { hidden: false },
    "#readerSourceBtn": { hidden: false },
  };
  let dlgClosed = 0;
  let readerClosed = 0;

  const sandbox = {
    $: (sel) => btnState[sel] || null,
    closeDlgSourcePopover: () => { dlgClosed++; },
    closeReaderSourcePopover: () => { readerClosed++; },
    resolveItemCitations: (item) => ({
      verification_status: item && item.citations ? "verified" : "pending_review",
      citations: Array.isArray(item && item.citations) ? item.citations : [],
    }),
    moduleExports: null,
  };
  vm.runInNewContext(
    `${MAIN_JS.slice(startIdx, endIdx)}\nmoduleExports = { hasActSourceMetadata, syncDlgSourceButton, syncReaderSourceButton };`,
    sandbox
  );
  return {
    ...sandbox.moduleExports,
    btnState,
    getClosedCounts: () => ({ dlgClosed, readerClosed }),
  };
}

test("Phase 6A #1: Empty sources (!) button is hidden when no source metadata exists and shown only when verified metadata exists", () => {
  const { hasActSourceMetadata, syncDlgSourceButton, syncReaderSourceButton, btnState } = loadSourceMetadataHelpers();

  assert.equal(hasActSourceMetadata(null), false);
  assert.equal(hasActSourceMetadata({ id: "fajr", name: "صلاة الصبح", steps: [] }), false);
  assert.equal(syncDlgSourceButton({ id: "fajr", name: "صلاة الصبح" }), false);
  assert.equal(btnState["#dlgSourceBtn"].hidden, true);

  assert.equal(syncReaderSourceButton({ id: 99, title: "عمل بلا مصدر" }), false);
  assert.equal(btnState["#readerSourceBtn"].hidden, true);

  assert.equal(hasActSourceMetadata({ id: 1, citations: [{ book_title: "الكافي" }] }), true);
  assert.equal(syncReaderSourceButton({ id: 1, citations: [{ book_title: "الكافي" }] }), true);
  assert.equal(btnState["#readerSourceBtn"].hidden, false);

  assert.equal(hasActSourceMetadata({ id: 2, source: "مفاتيح الجنان" }), true);
  assert.equal(syncDlgSourceButton({ id: 2, source: "مفاتيح الجنان" }), true);
  assert.equal(btnState["#dlgSourceBtn"].hidden, false);

  assert.equal(hasActSourceMetadata({ id: 3, book: "الباب الأول" }), true);

  // HTML defaults #readerSourceBtn to hidden on pages that include it
  for (const file of ["index.html", "calendar.html", "other.html", "library.html"]) {
    assert.match(ALL_PAGES[file], /id="readerSourceBtn"[^>]*\bhidden\b/, `${file} #readerSourceBtn must default to hidden`);
  }
  assert.match(MAIN_JS, /syncDlgSourceButton\(st\);/, "openStationModal must call syncDlgSourceButton(st)");
  assert.match(READER_JS, /syncReaderSourceButton\(merged\);/, "renderReaderItemContent must call syncReaderSourceButton(merged)");
});

test("Phase 6A #2: Single Qibla Compass button sits in Clock section top-left and all duplicate Qibla launchers are removed", () => {
  for (const file of STATIC_HTML_PAGES) {
    assert.doesNotMatch(ALL_PAGES[file], /id="qiblaBtn"/, `${file} top header must not contain duplicate #qiblaBtn`);
  }
  assert.match(MAIN_JS, /class="hero-clock"[\s\S]*?class="hero-meta-row"[\s\S]*?class="icon-btn hero-qibla-btn sl" id="qiblaBtn"/, "mountHeroClock must place #qiblaBtn at top-left of .hero-clock");
  assert.doesNotMatch(READER_JS, /renderQiblaLaunchButtonHtml/, "js/reader.js must not render duplicate Qibla launcher inside acts");
  const openStationIdx = MAIN_JS.indexOf("function openStationModal(");
  const openStationSlice = MAIN_JS.slice(openStationIdx, openStationIdx + 1200);
  assert.doesNotMatch(openStationSlice, /renderQiblaLaunchButtonHtml/, "openStationModal must not render duplicate Qibla launcher");
});

test("Phase 6A #3 & #4: Top header has no TT/book settings clutter or duplicate geographic location chip across all 6 pages", () => {
  for (const file of STATIC_HTML_PAGES) {
    const html = ALL_PAGES[file];
    const headerMatch = html.match(/<header class="app-bar"[\s\S]*?<\/header>/);
    assert.ok(headerMatch, `${file} missing <header class="app-bar">`);
    const headerHtml = headerMatch[0];
    assert.doesNotMatch(headerHtml, /id="headerBrandLocBtn"/, `${file} top header must not have duplicate location chip`);
    assert.doesNotMatch(headerHtml, /ic-text_fields/, `${file} top header must not have TT settings icon`);
    assert.doesNotMatch(headerHtml, /ic-menu_book/, `${file} top header must not have book settings icon`);
  }
  const settingsHtml = ALL_PAGES["settings.html"];
  assert.match(settingsHtml, /id="settingsFontRange"/, "settings.html must house typography controls");
  assert.match(settingsHtml, /id="settingsSepiaToggle"/, "settings.html must house reading view settings");
  assert.match(settingsHtml, /id="offlineLibraryCard"/, "settings.html must house offline reading library settings");
});

test("Phase 6A #5 & #6: Hijri date field has natural width and Clock section has generous vertical padding", () => {
  assert.match(CSS, /\.hijri-bar\{[^}]*width:auto;flex:0 1 auto;/, ".hijri-bar must size naturally");
  assert.match(CSS, /\.hijri-trigger\{[^}]*width:auto;/, ".hijri-trigger must size naturally");
  assert.doesNotMatch(CSS, /\.hijri-bar\{flex:1 1 0/, ".hijri-bar must not stretch artificially on mobile");
  assert.match(CSS, /\.hero-clock\{[^}]*padding:20px 16px;/, ".hero-clock must have generous vertical padding");
  assert.match(CSS, /\.shell-sidebar \.hero-clock\{[^}]*padding:22px 18px;/, "desktop .hero-clock must have generous vertical padding");
});

test("Phase 6A #7: Optional acts and Fadila toggles are unified into one single-line accordion preserving lock logic", () => {
  assert.match(
    INDEX_HTML,
    /id="worshipOptionsDisclosure"[\s\S]*?id="worshipOptionsToggle"[\s\S]*?أعمال اختيارية وفضيلة[\s\S]*?id="worshipOptionsPanel"[\s\S]*?id="timerFilterBar"[\s\S]*?id="toggleShuruq"[\s\S]*?id="toggleAsrFadila"[\s\S]*?id="toggleIshaOpt"/,
    "index.html must combine #timerFilterBar and Fadila switches inside one unified #worshipOptionsDisclosure accordion"
  );
  const timerFilterMatches = INDEX_HTML.match(/id="timerFilterBar"/g) || [];
  assert.equal(timerFilterMatches.length, 1, "index.html must have exactly one #timerFilterBar");
  assert.match(CSS, /\.worship-options-toggle\{[^}]*flex-wrap:nowrap;[^}]*white-space:nowrap;/, "Accordion summary must stay single-line on mobile");
});

test("Phase 6A #8: فرائض is renamed to إنجاز next to Hijri date and updates dynamically with active filters", () => {
  const headerMatch = INDEX_HTML.match(/<header class="app-bar"[\s\S]*?<\/header>/);
  assert.ok(headerMatch, "index.html missing <header class=\"app-bar\">");
  assert.match(headerMatch[0], /id="hijriMenuWrap"[\s\S]*?id="dailySummaryBar"[\s\S]*?إنجاز/, "index.html header must place إنجاز pill next to Hijri date");
  const dailySummaryMatches = INDEX_HTML.match(/id="dailySummaryBar"/g) || [];
  assert.equal(dailySummaryMatches.length, 1, "index.html must have only one #dailySummaryBar");
  assert.match(MAIN_JS, /function getActiveFilteredCoreStations\(\)/, "js/main.js must compute active filtered core stations for dynamic إنجاز count");
  assert.match(MAIN_JS, /bar\.innerHTML\s*=\s*`[^`]*إنجاز[^`]*\$\{completed\}\/\$\{total\}[^`]*`/, "renderDailySummary must render إنجاز with completed/total");
});

test("Phase 6A #9: Card checkmark is top-left without divider, includes اكتمل label, and completed cards show تقبل الله badge", () => {
  assert.match(MAIN_JS, /<span class="card-check-label">اكتمل<\/span>/, "Card checkmark button must display اكتمل");
  assert.match(MAIN_JS, /class="prog-badge done taqabbal-badge"[\s\S]*?تقبل الله/, "Completed cards must show تقبل الله badge");
  assert.match(CSS, /\.card-check-btn\{[^}]*align-self:flex-start;[^}]*border-radius:999px;/, ".card-check-btn must align to top-left without full-height divider");
});

test("Phase 6A #10: Generous M3 Expressive spacing from m3 amax.html applied across sections and grids", () => {
  assert.match(CSS, /\.wrap\{[^}]*padding:16px 14px/, ".wrap must have generous padding");
  assert.match(CSS, /\.two-col-grid\{[^}]*gap:14px/, ".two-col-grid must have generous gap");
  assert.match(CSS, /\.sec-title\{[^}]*margin:22px 0 12px/, ".sec-title must have generous vertical margin");
  assert.match(CSS, /\.worship-group-divider\{[^}]*margin:18px 0/, ".worship-group-divider must have generous vertical margin");
});

test("Phase 6A #11 & #12: Popular Cities removed and offline cities merged into location search bar with offline no-match Arabic error", () => {
  assert.doesNotMatch(LOCATION_JS, /مدن شائعة/, "Popular Cities label must be removed from js/location-hub.js");
  assert.doesNotMatch(LOCATION_JS, /locQuickPicks/, "Popular Cities container must be removed from js/location-hub.js");
  assert.doesNotMatch(LOCATION_JS, /قائمة المدن \(تعمل بدون إنترنت\)/, "Standalone offline cities list heading must be removed");
  assert.doesNotMatch(CSS, /\.loc-chips\b/, "Orphaned .loc-chips CSS must be removed");
  assert.match(LOCATION_JS, /id="locSearchResultsSection"/, "Unified #locSearchResultsSection must exist");
  assert.match(
    LOCATION_JS,
    /لم يتم العثور على المدينة في القائمة المحلية \(أنت غير متصل بالإنترنت\)/,
    "Offline no-match Arabic error message must be present"
  );

  const sw = readSwJs();
  const verMatch = sw.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(verMatch && Number(verMatch[1]) >= 63, "sw.js CACHE_NAME must be bumped to v63 or newer");
});
