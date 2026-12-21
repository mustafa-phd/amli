#!/usr/bin/env node
/**
 * Standalone Deed Reader Validator (v229):
 * Verifies all standalone aml.html & streamlined reader requirements:
 *  1. Standalone aml.html?id=<id> (with ?deed=<id> alias & legacy ?deed redirect from shell pages) + Share URL
 *  2. Single-row reader header (flex-wrap: nowrap) on aml.html
 *  3. Description & timing/metadata card at top with #readerCompleteBtn ('إكمال العمل'/'اكتمل') in top-left (inline-end in RTL), removing #readerCompleteBar
 *  4. Removed unused reader controls (Search, Font/Typography popover, Info/! button, Recite dock) & overlay DOM injection
 *  5. Sources (المصادر) at the bottom in a collapsed-by-default accordion
 *  6. "آداب وكيفية الأداء" removed from body and merged into "إرشادات التحضير والأداء"
 *  7. Floating Tasbih FAB (#readerTasbihFab, left in RTL) + Right-side Back-to-Top (#readerScrollTopBtn) + Reader->Tasbih inert bridge
 *  8. Direct Auto-Scroll (#readerAutoScrollBtn) toggle without bottom toolbar
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import "../../assets/js/core-app.js";
import { buildDeedUrl } from "../../assets/js/reader.js";

export async function validateReaderCounter() {
  const { errors, assert } = createAssert();

  const amlHtml = readText("aml.html");
  const amlCss = readText("assets/css/aml.css");
  const amlJs = readText("assets/js/pages/aml.js");
  const readerJs = readText("assets/js/reader.js");
  const coreJs = readText("assets/js/core-app.js");
  const tasbihJs = readText("assets/js/tasbih-modal.js");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const provJs = readText("assets/js/provenance-popover.js");
  const overlaysCss = readText("assets/css/overlays.css");

  // 1. Standalone aml.html?id=<id> URL, legacy redirect & Share URL
  assert(
    readerJs.includes("buildDeedUrl(") &&
    readerJs.includes("navigator.share({ title, url })") &&
    readerJs.includes("تم نسخ رابط العمل إلى الحافظة") &&
    !readerJs.includes("READER_VIEW_HTML") &&
    !readerJs.includes("ensureReaderOverlay"),
    "reader.js must build aml.html?id=<id> URLs, share/copy the deed URL, and not inject overlay DOM"
  );
  assert(
    coreJs.includes("getRequestedDeedIdFromUrl") &&
    coreJs.includes("redirectLegacyDeedUrlIfNeeded") &&
    coreJs.includes("window.location.replace(`/aml?id=") &&
    amlJs.includes("openItemReader("),
    "core-app.js must redirect legacy ?deed=<id> links to /aml?id=<id> and pages/aml.js must load the deed"
  );
  const sampleUrl = buildDeedUrl(42);
  assert(sampleUrl.includes("/aml?id=42"), `buildDeedUrl(42) must include /aml?id=42, got ${sampleUrl}`);

  // 2. Single-row header & remaining toolbar buttons on aml.html
  for (const id of ["readerBackBtn", "readerTitle", "readerSaveBtn", "readerShareBtn", "readerGuideBtn", "readerAutoScrollBtn", "readerTasbihFab", "readerScrollTopBtn"]) {
    assert(amlHtml.includes(`id="${id}"`), `aml.html must include #${id}`);
  }
  assert(
    /\.reader-header\{[^}]*flex-wrap:nowrap/.test(amlCss) &&
    /\.reader-title\{[^}]*white-space:nowrap[^}]*text-overflow:ellipsis/.test(amlCss),
    "aml.css must keep .reader-header on a single horizontal row"
  );

  // 3. Description & timing metadata (with top-left #readerCompleteBtn, no #readerCompleteBar) at top, Sources accordion at bottom
  assert(
    readerJs.includes('id="readerCompleteBtn"') &&
    !readerJs.includes('id="readerCompleteBar"') &&
    !amlCss.includes(".reader-complete-bar") &&
    !overlaysCss.includes(".reader-complete-bar"),
    "reader.js must place #readerCompleteBtn in .timing-head and remove standalone #readerCompleteBar"
  );
  const descIdx = readerJs.indexOf("${descHtml}");
  const timingIdx = readerJs.indexOf("${timingHtml}");
  const textIdx = readerJs.indexOf("${textBlock}");
  const sourcesIdx = readerJs.indexOf("${sourcesAccordionHtml}");
  assert(
    descIdx !== -1 && timingIdx !== -1 && textIdx !== -1 && sourcesIdx !== -1 &&
    descIdx < timingIdx && timingIdx < textIdx && textIdx < sourcesIdx,
    "reader.js #readerBody order must be: description -> timing metadata (with complete button) -> text -> bottom Sources accordion"
  );

  // 4. Removed unused reader controls & standalone prep disclosure
  for (const removedId of [
    "readerSearchBtn",
    "readerSearchBar",
    "readerTypoBtn",
    "readerTypoPopover",
    "readerSourceBtn",
    "readerSourcePopover",
    "readerReciteDock",
    "readerReciteDockBtn",
    "readerCounterBtn",
    "readerCounterStrip",
    "readerPrepDisclosure",
    "readerCompleteBar"
  ]) {
    assert(!readerJs.includes(`id="${removedId}"`) && !amlHtml.includes(`id="${removedId}"`), `aml.html/reader.js must NOT render removed #${removedId}`);
  }
  assert(!readerJs.includes("آداب وكيفية الأداء"), "reader.js must remove standalone 'آداب وكيفية الأداء' from reader body");
  assert(readerJs.includes("إرشادات التحضير والأداء") && amlHtml.includes("إرشادات التحضير والأداء"), "aml.html and reader.js must present merged guidance under 'إرشادات التحضير والأداء'");

  // 5. Sources accordion collapsed by default + embedded citations fast path
  assert(
    readerJs.includes('<details class="reader-sources-accordion" id="readerSourcesAccordion">') &&
    readerJs.includes("المصادر") &&
    amlCss.includes(".reader-sources-accordion"),
    "reader.js and aml.css must render Sources ('المصادر') in a collapsed-by-default accordion"
  );
  assert(
    readerJs.includes("hasEmbeddedCitations") &&
    readerJs.includes("merged.citations") &&
    readerJs.includes("c.primary_book || c.book_title") &&
    readerJs.includes("mod.ensureCitationsLoaded({ itemId: it.id, refresh: false })") &&
    provJs.includes("options.refresh === false"),
    "reader.js must use embedded merged.citations before fetching catalog citations and pass refresh: false to ensureCitationsLoaded"
  );
  assert(
    tasbihJs.includes(".tasbih-actions") &&
    tasbihJs.includes("isViewingGuideDeed") &&
    tasbihJs.includes(".tasbih-complete-banner, .tasbih-preset-note") &&
    /\.tasbih-preset-note-link\{[^}]*min-height:44px/.test(tasbihSharedCss),
    "tasbih-modal.js and tasbih-shared.css must place .tasbih-preset-note below .tasbih-actions, guard full-area taps, suppress self-links, and keep .tasbih-preset-note-link >= 44px"
  );

  // 6. Floating Tasbih FAB (left in RTL) + Right-side Back-to-Top + inert bridge
  assert(
    /\.reader-tasbih-fab\{[^}]*inset-inline-end:16px/.test(amlCss) &&
    /\.reader-scroll-top\{[^}]*inset-inline-start:16px/.test(amlCss),
    "aml.css must position .reader-tasbih-fab on the left (inset-inline-end) and .reader-scroll-top on the right (inset-inline-start) in RTL"
  );
  assert(
    tasbihJs.includes('const readerView = $("#readerView")') &&
    tasbihJs.includes("readerView.inert = true") &&
    tasbihJs.includes("readerView.inert = false"),
    "tasbih-modal.js must preserve #readerView.inert symmetry when opening/closing Tasbih over Reader"
  );

  // 7. Direct Auto-Scroll toggle without bottom dock
  assert(
    readerJs.includes('bindClick("#readerAutoScrollBtn", () => toggleReaderAutoScroll())') &&
    !amlCss.includes(".reader-recite-dock") &&
    !overlaysCss.includes(".reader-recite-dock"),
    "reader.js must wire #readerAutoScrollBtn directly to toggleReaderAutoScroll() with zero bottom dock CSS"
  );

  return {
    name: "reader-counter",
    ok: errors.length === 0,
    summary: "Standalone aml.html Deed Reader (aml.html?id URL, single-row header, top metadata with inline-end Complete button, bottom Sources accordion, floating Tasbih FAB, right Back-to-Top, direct auto-scroll) verified",
    errors
  };
}

await runCli(import.meta.url, validateReaderCounter);
