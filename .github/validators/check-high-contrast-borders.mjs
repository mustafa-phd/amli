/**
 * Zero-dependency static validator for zero-shift high-contrast borders,
 * Imsakiyah today row contrast, and Home standalone card header layout.
 *
 * Verifies:
 *  1. assets/css/base.css keeps --hc-border-w:1px (zero layout shift) in both
 *     html[data-contrast="high"] and @media (prefers-contrast:more).
 *  2. Non-print, non-forced-colors CSS rules across the 9 non-Search stylesheets
 *     do not hardcode `1px` borders or semi-transparent `color-mix(..., transparent)`
 *     borders without `--hc-border-w` / `--hc-border-c` tokenization.
 *  3. Each non-Search stylesheet defines zero-shift high-contrast inset box-shadow
 *     rules for both `html[data-contrast="high"]` and `@media (prefers-contrast:more)`.
 *  4. assets/css/times.css uses solid `var(--c-primary-container)` for `.imsakiyah-table
 *     tbody tr.is-today` and renders `#worshipSections .two-col-grid[data-section-mode]`
 *     single-column with `.w-card-top { flex-wrap: nowrap }`.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";

const SCANNED_CSS_FILES = [
  "assets/css/base.css",
  "assets/css/overlays.css",
  "assets/css/times.css",
  "assets/css/tracker.css",
  "assets/css/aml.css",
  "assets/css/settings.css",
  "assets/css/library.css",
  "assets/css/verify-badge.css",
  "assets/css/tasbih-shared.css",
  "assets/css/alert-card-shared.css"
];

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function extractNonPrintRules(css) {
  const clean = stripComments(css);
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
        // Exclude @media print and @media (forced-colors:active)
        if (/\bprint\b/i.test(selector) || /forced-colors\s*:\s*active/i.test(selector)) {
          continue;
        }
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
  assert(
    /@media\s*\(prefers-contrast:more\)\s*\{\s*html:not\(\[data-contrast="normal"\]\)\{[^}]*--hc-border-w:1px/.test(baseCss),
    "assets/css/base.css must keep --hc-border-w:1px under @media (prefers-contrast:more) for zero layout shift"
  );

  // 2. Scan all non-Search CSS files for hardcoded 1px or untokenized semi-transparent borders
  let checkedDecls = 0;
  for (const rel of SCANNED_CSS_FILES) {
    const css = rel === "assets/css/base.css" ? baseCss : rel === "assets/css/times.css" ? timesCss : readText(rel);
    const rules = extractNonPrintRules(css);

    assert(
      css.includes('html[data-contrast="high"]') && css.includes("inset 0 0 0"),
      `${rel} must define zero-shift html[data-contrast="high"] inset box-shadow boundaries`
    );
    assert(
      css.includes("@media (prefers-contrast:more)"),
      `${rel} must mirror zero-shift high-contrast boundaries under @media (prefers-contrast:more)`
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

  return {
    name: "high-contrast-borders",
    ok: errors.length === 0,
    errors,
    summary: `Zero-shift HC borders verified across ${SCANNED_CSS_FILES.length} CSS files (${checkedDecls} border decls), solid Imsakiyah today row, and single-column Home cards`
  };
}

await runCli(import.meta.url, validateHighContrastBorders);
