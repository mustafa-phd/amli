#!/usr/bin/env node
/**
 * Streamlined Deed Reader Validator (v227):
 * Verifies all 8 direct reader requirements:
 *  1. Unique ?deed=<id> URL + Share URL (navigator.share({ title, url }) + clipboard fallback)
 *  2. Single-row reader header (flex-wrap: nowrap)
 *  3. Description & metadata/info at the top of #readerBody
 *  4. Removed unused reader controls (Search, Font/Typography popover, Info/! button, Recite dock)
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

  const readerJs = readText("assets/js/reader.js");
  const coreJs = readText("assets/js/core-app.js");
  const tasbihJs = readText("assets/js/tasbih-modal.js");
  const overlaysCss = readText("assets/css/overlays.css");

  // 1. Unique deed URL & Share URL
  assert(
    readerJs.includes("buildDeedUrl(") &&
    readerJs.includes("history.pushState") &&
    readerJs.includes("history.replaceState") &&
    readerJs.includes("navigator.share({ title, url })") &&
    readerJs.includes("تم نسخ رابط العمل إلى الحافظة"),
    "reader.js must assign unique ?deed=<id> URLs and share/copy the deed URL"
  );
  assert(
    coreJs.includes("getRequestedDeedIdFromUrl") &&
    coreJs.includes("maybeOpenDeedFromUrl") &&
    coreJs.includes('addEventListener("popstate"'),
    "core-app.js must auto-open ?deed=<id> URLs and handle popstate back/forward"
  );
  const sampleUrl = buildDeedUrl(42);
  assert(sampleUrl.includes("deed=42"), `buildDeedUrl(42) must include deed=42, got ${sampleUrl}`);

  // 2. Single-row header & remaining toolbar buttons
  for (const id of ["readerBackBtn", "readerTitle", "readerSaveBtn", "readerShareBtn", "readerGuideBtn", "readerAutoScrollBtn", "readerTasbihFab", "readerScrollTopBtn"]) {
    assert(readerJs.includes(`id="${id}"`), `reader.js must include #${id}`);
  }
  assert(
    /\.reader-header\{[^}]*flex-wrap:nowrap/.test(overlaysCss) &&
    /\.reader-title\{[^}]*white-space:nowrap[^}]*text-overflow:ellipsis/.test(overlaysCss),
    "overlays.css must keep .reader-header on a single horizontal row"
  );

  // 3. Description & timing metadata at top, Sources accordion at bottom
  const descIdx = readerJs.indexOf("${descHtml}");
  const timingIdx = readerJs.indexOf("${timingHtml}");
  const completeIdx = readerJs.indexOf("${completeBarHtml}");
  const textIdx = readerJs.indexOf("${textBlock}");
  const sourcesIdx = readerJs.indexOf("${sourcesAccordionHtml}");
  assert(
    descIdx !== -1 && timingIdx !== -1 && completeIdx !== -1 && textIdx !== -1 && sourcesIdx !== -1 &&
    descIdx < timingIdx && timingIdx < completeIdx && completeIdx < textIdx && textIdx < sourcesIdx,
    "reader.js #readerBody order must be: description -> timing metadata -> completion bar -> text -> bottom Sources accordion"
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
    "readerPrepDisclosure"
  ]) {
    assert(!readerJs.includes(`id="${removedId}"`), `reader.js must NOT render removed #${removedId}`);
  }
  assert(!readerJs.includes("آداب وكيفية الأداء"), "reader.js must remove standalone 'آداب وكيفية الأداء' from reader body");
  assert(readerJs.includes("إرشادات التحضير والأداء"), "reader.js must present merged guidance under 'إرشادات التحضير والأداء'");

  // 5. Sources accordion collapsed by default
  assert(
    readerJs.includes('<details class="reader-sources-accordion" id="readerSourcesAccordion">') &&
    readerJs.includes("المصادر") &&
    overlaysCss.includes(".reader-sources-accordion"),
    "reader.js and overlays.css must render Sources ('المصادر') in a collapsed-by-default accordion"
  );

  // 6. Floating Tasbih FAB (left in RTL) + Right-side Back-to-Top + inert bridge
  assert(
    /\.reader-tasbih-fab\{[^}]*inset-inline-end:16px/.test(overlaysCss) &&
    /\.reader-scroll-top\{[^}]*inset-inline-start:16px/.test(overlaysCss),
    "overlays.css must position .reader-tasbih-fab on the left (inset-inline-end) and .reader-scroll-top on the right (inset-inline-start) in RTL"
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
    !overlaysCss.includes(".reader-recite-dock"),
    "reader.js must wire #readerAutoScrollBtn directly to toggleReaderAutoScroll() with zero bottom dock CSS"
  );

  return {
    name: "reader-counter",
    ok: errors.length === 0,
    summary: "Streamlined Deed Reader (unique ?deed URL, single-row header, top metadata, bottom Sources accordion, floating Tasbih FAB, right Back-to-Top, direct auto-scroll) verified",
    errors
  };
}

await runCli(import.meta.url, validateReaderCounter);
