/**
 * Zero-dependency static validator for zero-shift high-contrast borders,
 * Imsakiyah today row contrast, and Home standalone card header layout.
 *
 * Verifies:
 *  1. assets/css/base.css keeps --hc-border-w:1px (zero layout shift) in
 *     html[data-contrast="high"].
 *  2. Non-print, non-forced-colors CSS rules across all 12 stylesheets (including Search)
 *     do not hardcode `1px` borders or semi-transparent `color-mix(..., transparent)`
 *     borders without `--hc-border-w` / `--hc-border-c` tokenization.
 *  3. Each stylesheet defines zero-shift high-contrast inset box-shadow rules under
 *     `html[data-contrast="high"]` and contains zero duplicated `@media (prefers-contrast:more)` blocks,
 *     while `assets/js/theme-boot.js` and `assets/js/core-app.js` resolve `(prefers-contrast: more)`
 *     onto `data-contrast="high"`.
 *  4. assets/css/times.css uses solid `var(--c-primary-container)` for `.imsakiyah-table
 *     tbody tr.is-today` and renders `#worshipSections .two-col-grid[data-section-mode]`
 *     single-column with `.w-card-top { flex-wrap: nowrap }`.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { extractCssRules } from "./lib/css-rules.mjs";

const SCANNED_CSS_FILES = [
  "assets/css/base.css",
  "assets/css/overlays.css",
  "assets/css/times.css",
  "assets/css/tracker.css",
  "assets/css/aml.css",
  "assets/css/settings.css",
  "assets/css/library.css",
  "assets/css/calendar.css",
  "assets/css/verify-badge.css",
  "assets/css/tasbih-shared.css",
  "assets/css/alert-card-shared.css",
  "assets/css/deed-shared.css"
];

const SKIP_NON_SCREEN_MEDIA = selector => /\bprint\b/i.test(selector) || /forced-colors\s*:\s*active/i.test(selector);

const BORDER_PROPS = new Set([
  "border",
  "border-top",
  "border-bottom",
  "border-left",
  "border-right",
  "border-inline",
  "border-inline-start",
  "border-inline-end",
  "border-block",
  "border-block-start",
  "border-block-end"
]);

// Intentional layout-fixed structural hairlines that rely on --c-outline-variant -> --c-on-surface-variant
const ALLOWED_STRUCTURAL_SELECTORS = new Set([
  ".bottom-nav"
]);

export function validateHighContrastBorders() {
  const { errors, assert } = createAssert();

  const baseCss = readText("assets/css/base.css");
  const timesCss = readText("assets/css/times.css");

  // 1. Zero-shift guarantee: --hc-border-w must remain 1px (never 2px)
  assert(
    /html\[data-contrast="high"\]\{[^}]*--hc-border-w:1px/.test(baseCss),
    "assets/css/base.css must keep --hc-border-w:1px under html[data-contrast=\"high\"] for zero layout shift"
  );

  // 1b. Synchronous & runtime JS contrast resolution onto html[data-contrast="high"]
  const themeBootJs = readText("assets/js/theme-boot.js");
  const coreAppJs = readText("assets/js/core-app.js");
  assert(
    /matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/.test(themeBootJs) &&
    /setAttribute\(\s*["']data-contrast["']\s*,\s*["']high["']\s*\)/.test(themeBootJs),
    "assets/js/theme-boot.js must resolve (prefers-contrast: more) onto data-contrast=\"high\" synchronously"
  );
  assert(
    /matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/.test(coreAppJs) &&
    /contrastMQ\?\.matches\s*\?\s*["']high["']/.test(coreAppJs) &&
    /contrastMQ\?\.addEventListener\)\s*contrastMQ\.addEventListener\(\s*["']change["'][\s\S]*?applyContrast\(null,\s*false\)/.test(coreAppJs),
    "assets/js/core-app.js must resolve (prefers-contrast: more) onto data-contrast=\"high\" in applyContrast and contrastMQ change listener"
  );

  // 2. Scan all 12 CSS files (including Search) for hardcoded 1px or untokenized semi-transparent borders
  let checkedDecls = 0;
  for (const rel of SCANNED_CSS_FILES) {
    const css = rel === "assets/css/base.css" ? baseCss : rel === "assets/css/times.css" ? timesCss : readText(rel);
    const rules = extractCssRules(css, { skipMedia: SKIP_NON_SCREEN_MEDIA });

    assert(
      css.includes('html[data-contrast="high"]') && css.includes("inset 0 0 0"),
      `${rel} must define zero-shift html[data-contrast="high"] inset box-shadow boundaries`
    );
    assert(
      !/@media\s*\(\s*prefers-contrast\s*:\s*more\s*\)/i.test(css),
      `${rel} must not duplicate high-contrast rules inside @media (prefers-contrast:more); resolve via html[data-contrast="high"]`
    );

    for (const rule of rules) {
      if (ALLOWED_STRUCTURAL_SELECTORS.has(rule.selector)) continue;
      const decls = rule.body.split(";");
      for (const raw of decls) {
        const idx = raw.indexOf(":");
        if (idx === -1) continue;
        const prop = raw.slice(0, idx).trim().toLowerCase();
        const val = raw.slice(idx + 1).trim();
        if (!BORDER_PROPS.has(prop)) continue;
        if (val === "0" || val === "none") continue;
        checkedDecls++;

        if (/^1px\s+(?:solid|dashed)\b/i.test(val) && !val.includes("--hc-border-w")) {
          errors.push(`${rel}: "${rule.selector}" hardcodes "${prop}:${val}" without var(--hc-border-w,1px)`);
        }
        if (/color-mix\([^)]*transparent\)/i.test(val) && !val.includes("--hc-border-c") && !val.includes("--c-inverse-on-surface")) {
          errors.push(`${rel}: "${rule.selector}" uses semi-transparent border "${prop}:${val}" without var(--hc-border-c, ...)`);
        }
      }
    }
  }

  // 3. Imsakiyah today row must use solid var(--c-primary-container) (no translucent color-mix)
  assert(
    timesCss.includes('.imsakiyah-table tbody tr.is-today,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today{background:var(--c-primary-container);') &&
    timesCss.includes('.imsakiyah-table tbody tr.is-today td.imsakiyah-day-cell,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today td.imsakiyah-day-cell{background:var(--c-primary-container);'),
    "assets/css/times.css must use solid var(--c-primary-container) for Imsakiyah today row and sticky day cell"
  );

  // 4. Home standalone cards full-width single column + single-row timestamp header
  assert(
    timesCss.includes("#worshipSections .two-col-grid[data-section-mode]{grid-template-columns:minmax(0,1fr)}"),
    "assets/css/times.css must span all #worshipSections .two-col-grid[data-section-mode] grids single-column"
  );
  assert(
    timesCss.includes("#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top{flex-wrap:nowrap}") &&
    timesCss.includes("#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top > :first-child{flex:1 1 auto;min-width:0}"),
    "assets/css/times.css must prevent standalone Home card timestamp wrapping with flex-wrap:nowrap and min-width:0"
  );

  // 5. Search zero-count / disabled facets High Contrast override & forced-colors precedence
  const calendarCss = readText("assets/css/calendar.css");
  assert(
    calendarCss.includes(".cat-item:not(.is-zero):not(:disabled)"),
    "assets/css/calendar.css must exclude .is-zero and :disabled from solid High Contrast .cat-item inset borders"
  );
  assert(
    /html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/.test(calendarCss) &&
    /html\[data-contrast="high"\]\s+:where\(\.cat-item\.is-zero\s*,\s*\.cat-item:disabled\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/.test(calendarCss),
    "assets/css/calendar.css must style zero-count/disabled .cat-item at opacity:1 with dashed inset outline in High Contrast mode"
  );
  assert(
    /html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s+\.cat-count\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\s+\.cat-count\{[^}]*background:\s*var\(--c-sc-lowest\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--hc-border-c\)/.test(calendarCss),
    "assets/css/calendar.css must style zero-count/disabled .cat-count badges with --c-sc-lowest background and 1px inset border in High Contrast mode"
  );
  const hcDisabledIdx = calendarCss.indexOf('html[data-contrast="high"] .cat-item.is-zero');
  const forcedColorsIdx = calendarCss.indexOf("@media (forced-colors:active)");
  assert(
    hcDisabledIdx !== -1 &&
    forcedColorsIdx > hcDisabledIdx &&
    /@media\s*\(forced-colors:active\)[\s\S]*GrayText[\s\S]*outline:\s*none/.test(calendarCss),
    "assets/css/calendar.css must place @media (forced-colors:active) disabled rules (GrayText, outline:none) after html[data-contrast=\"high\"] rules"
  );

  return {
    name: "high-contrast-borders",
    ok: errors.length === 0,
    errors,
    summary: `Zero-shift HC borders verified across ${SCANNED_CSS_FILES.length} CSS files (${checkedDecls} border decls), solid Imsakiyah today row, and single-column Home cards`
  };
}

await runCli(import.meta.url, validateHighContrastBorders);
