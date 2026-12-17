#!/usr/bin/env node
/**
 * Zero-dependency print layout validator.
 * Verifies shared @media print rules across base.css, times.css, and aml.css:
 *  - base.css resets html/body to #fff/#000, removes nav rail padding, hides shared chrome, collapses main.wrap & .shell-sidebar
 *  - times.css scopes main.wrap hiding to body:has(#modalRoot.modal-root--timetable:not([hidden])), hides #tasbihFab, and sets print-color-adjust: exact on fasting/today rows & legend swatches
 *  - aml.css hides reader chrome, keeps .reader-header static, forces #fff/#000 across all themes/surfaces, and sets .arabic-seg { content-visibility: visible }
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";

export function validatePrintLayout() {
  const { errors, assert } = createAssert();

  const baseCss = readText("assets/css/base.css");
  const timesCss = readText("assets/css/times.css");
  const amlCss = readText("assets/css/aml.css");

  // 1. base.css shared print foundation
  const basePrintMatch = baseCss.match(/@media print\{[\s\S]*\}\s*$/);
  assert(Boolean(basePrintMatch), "assets/css/base.css must define a shared @media print block");
  const basePrint = basePrintMatch ? basePrintMatch[0] : "";
  for (const sel of ["#appBar", "#bottomNav", "#tasbihFab", ".snack", ".adhan-banner", "#tasbihModalRoot", ".m-scrim", ".dlg-actions"]) {
    assert(basePrint.includes(sel), `assets/css/base.css @media print must hide ${sel}`);
  }
  assert(
    /html,body\{[^}]*background:#fff!important[^}]*color:#000!important[^}]*padding:0!important/.test(basePrint),
    "assets/css/base.css @media print must reset html/body to white background, black text, and zero padding"
  );
  assert(
    basePrint.includes('html[data-theme="dark"]') &&
    basePrint.includes("main.wrap") &&
    basePrint.includes(".shell-sidebar") &&
    basePrint.includes("break-inside:avoid"),
    "assets/css/base.css @media print must reset dark theme tokens, collapse main.wrap/.shell-sidebar, and set break-inside:avoid on cards"
  );

  // 2. times.css scoped modal print isolation & exact fasting colors
  const timesPrintMatch = timesCss.match(/@media print\{[\s\S]*\}\s*$/);
  assert(Boolean(timesPrintMatch), "assets/css/times.css must keep @media print at the end of the file");
  const timesPrint = timesPrintMatch ? timesPrintMatch[0] : "";
  assert(
    timesPrint.includes("body:has(#modalRoot.modal-root--timetable:not([hidden])) main.wrap{display:none!important}"),
    "assets/css/times.css @media print must scope main.wrap hiding to body:has(#modalRoot.modal-root--timetable:not([hidden]))"
  );
  assert(
    !/#stickyClockBar\s*,\s*main\.wrap/.test(timesPrint),
    "assets/css/times.css @media print must not hide main.wrap unconditionally"
  );
  assert(
    timesPrint.includes("#tasbihFab") && timesPrint.includes("#stickyClockBar"),
    "assets/css/times.css @media print must hide #tasbihFab and #stickyClockBar"
  );
  assert(
    timesPrint.includes("print-color-adjust:exact") && timesPrint.includes("-webkit-print-color-adjust:exact"),
    "assets/css/times.css @media print must declare print-color-adjust:exact and -webkit-print-color-adjust:exact"
  );
  for (const sel of [
    ".imsakiyah-legend-swatch.is-obligatory",
    ".imsakiyah-legend-swatch.is-recommended",
    ".imsakiyah-table tbody tr.is-fasting-obligatory",
    ".imsakiyah-table tbody tr.is-fasting-recommended",
    ".imsakiyah-table tbody tr.is-today"
  ]) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert(
      new RegExp(`${escaped}[^\\n]*print-color-adjust:exact`).test(timesPrint),
      `assets/css/times.css @media print must apply print-color-adjust:exact to ${sel}`
    );
  }
  assert(
    timesPrint.includes("position:static!important"),
    "assets/css/times.css @media print must reset sticky table headers/day cells to position:static"
  );

  // 3. aml.css standalone Deed Reader print rules
  const amlPrintMatch = amlCss.match(/@media print\{[\s\S]*\}\s*$/);
  assert(Boolean(amlPrintMatch), "assets/css/aml.css must define a @media print block");
  const amlPrint = amlPrintMatch ? amlPrintMatch[0] : "";
  for (const sel of [
    "#readerBackBtn",
    ".reader-toolbar",
    "#readerProgressPct",
    "#readerProgressBar",
    "#readerResumeChip",
    "#readerScrollTopBtn",
    "#readerTasbihFab",
    ".reader-complete-btn",
    ".reader-sheet-root"
  ]) {
    assert(amlPrint.includes(sel), `assets/css/aml.css @media print must hide ${sel}`);
  }
  assert(
    /\.reader-header\{[^}]*position:static!important/.test(amlPrint),
    "assets/css/aml.css @media print must keep .reader-header static for the deed title"
  );
  assert(
    amlPrint.includes('data-reader-surface="sepia"') &&
    amlPrint.includes('data-theme="dark"') &&
    amlPrint.includes("background:#fff!important") &&
    amlPrint.includes("color:#000!important"),
    "assets/css/aml.css @media print must force #fff background and #000 ink across light, dark, sepia, and dark-sepia themes"
  );
  assert(
    /\.arabic-seg\{[^}]*content-visibility:visible!important/.test(amlPrint),
    "assets/css/aml.css @media print must set .arabic-seg { content-visibility: visible }"
  );

  return {
    name: "print-layout",
    ok: errors.length === 0,
    errors,
    summary: "Shared base.css print reset, scoped times.css :has() Imsakiyah isolation + print-color-adjust:exact, and aml.css print rules verified"
  };
}

await runCli(import.meta.url, validatePrintLayout);
