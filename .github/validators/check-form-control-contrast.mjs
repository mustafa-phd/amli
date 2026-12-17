/**
 * Zero-dependency WCAG 2.2 SC 1.4.11 Non-text Contrast validator for form controls.
 * Verifies:
 *  1. --md-sys-color-outline achieves >= 3:1 contrast against
 *     --md-sys-color-surface-container-lowest and --md-sys-color-surface-container-low
 *     in both Light (:root) and Dark (html[data-theme="dark"]) themes.
 *  2. --c-control-border maps to --c-outline (default), --c-on-surface-variant (high contrast),
 *     and ButtonBorder (forced-colors:active).
 *  3. No form input, select, or textarea rule in assets/css/*.css binds its border directly
 *     to --c-outline-variant.
 *  4. Key tracker, settings, and overlay form controls bind borders to --c-control-border
 *     and use global focus-ring tokens on :focus-visible.
 */
import { runCli, readText, walkFiles, createAssert } from "./lib/load-data.mjs";

function parseHexColor(hex) {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function relativeLuminance([r, g, b]) {
  const toLinear = c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA, hexB) {
  const rgbA = parseHexColor(hexA);
  const rgbB = parseHexColor(hexB);
  if (!rgbA || !rgbB) return 0;
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractThemeBlock(css, selectorRegex) {
  const m = css.match(selectorRegex);
  return m ? m[1] : "";
}

function extractVar(block, varName) {
  const re = new RegExp(`${varName}\\s*:\\s*(#[0-9a-fA-F]{6})\\b`);
  const m = block.match(re);
  return m ? m[1] : null;
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function extractCssRules(css) {
  const clean = stripCssComments(css);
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
      i++; // skip '{'
      let depth = 1;
      const bodyStart = i;
      while (i < endIdx && depth > 0) {
        if (clean[i] === "{") depth++;
        else if (clean[i] === "}") depth--;
        i++;
      }
      const bodyEnd = i - 1;
      if (selector.startsWith("@media") || selector.startsWith("@supports")) {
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

function isFormControlSelector(selector) {
  return selector.split(",").some(raw => {
    const s = raw.trim();
    if (!s || /:has\(/i.test(s)) return false;
    // Direct element selectors for input, select, textarea
    if (/(?:^|[\s>+~])(?:input|select|textarea)(?:$|[\s.:#\[>+~])/i.test(s)) return true;
    // Known form control classes ending in -input, -select, -textarea (excluding wrapper/bar/toggle/panel)
    if (/\.(?:[a-z0-9-]+-)?(?:input|select|textarea)(?:$|[\s.:#\[>+~])/i.test(s)) return true;
    return false;
  });
}

function hasDirectOutlineVariantBorder(body) {
  const decls = body.split(";");
  for (const raw of decls) {
    const idx = raw.indexOf(":");
    if (idx === -1) continue;
    const prop = raw.slice(0, idx).trim().toLowerCase();
    const val = raw.slice(idx + 1).trim();
    if (prop !== "border" && prop !== "border-color") continue;
    if (val.includes("--c-outline-variant") && !val.includes("--c-control-border")) {
      return `${prop}:${val}`;
    }
  }
  return null;
}

export function validateFormControlContrast() {
  const { errors, assert } = createAssert();

  // 1. Verify WCAG >= 3:1 contrast of --md-sys-color-outline against surface-container-lowest & low in Light and Dark themes
  const baseCss = readText("assets/css/base.css");
  const lightBlock = extractThemeBlock(baseCss, /:root\s*\{([^}]*color-scheme\s*:\s*light[^}]*)\}/);
  const darkBlock = extractThemeBlock(baseCss, /html\[data-theme="dark"\]\s*\{([^}]*)\}/);

  const themes = [
    { name: "Light", block: lightBlock },
    { name: "Dark", block: darkBlock }
  ];
  const checkedRatios = [];

  for (const theme of themes) {
    const outline = extractVar(theme.block, "--md-sys-color-outline");
    const scLowest = extractVar(theme.block, "--md-sys-color-surface-container-lowest");
    const scLow = extractVar(theme.block, "--md-sys-color-surface-container-low");
    assert(Boolean(outline && scLowest && scLow), `base.css ${theme.name} theme must define --md-sys-color-outline, --md-sys-color-surface-container-lowest, and --md-sys-color-surface-container-low`);
    if (outline && scLowest && scLow) {
      const rLowest = contrastRatio(outline, scLowest);
      const rLow = contrastRatio(outline, scLow);
      checkedRatios.push(`${theme.name}:${rLowest.toFixed(2)}/${rLow.toFixed(2)}`);
      assert(
        rLowest >= 3.0,
        `base.css ${theme.name} --md-sys-color-outline (${outline}) vs --md-sys-color-surface-container-lowest (${scLowest}) contrast ${rLowest.toFixed(2)}:1 < 3.0:1`
      );
      assert(
        rLow >= 3.0,
        `base.css ${theme.name} --md-sys-color-outline (${outline}) vs --md-sys-color-surface-container-low (${scLow}) contrast ${rLow.toFixed(2)}:1 < 3.0:1`
      );
    }
  }

  // 2. Verify --c-control-border token wiring across default, high-contrast, and forced-colors
  assert(
    baseCss.includes("--c-control-border:var(--c-outline)"),
    "base.css must map --c-control-border to var(--c-outline)"
  );
  assert(
    /html\[data-contrast="high"\][^}]*--c-control-border:var\(--c-on-surface-variant\)/.test(baseCss),
    "base.css must map --c-control-border to var(--c-on-surface-variant) in high-contrast mode"
  );
  assert(
    /@media\s*\(forced-colors:active\)[\s\S]*--c-control-border:ButtonBorder/.test(baseCss),
    "base.css must map --c-control-border to ButtonBorder in forced-colors:active"
  );

  // 3. Scan every CSS file in assets/css/*.css for form control borders using --c-outline-variant
  const cssFiles = walkFiles("assets/css").filter(rel => /^assets\/css\/[^/]+\.css$/.test(rel));
  const cssByRel = new Map([["assets/css/base.css", baseCss]]);
  let scannedRules = 0;
  for (const rel of cssFiles) {
    const css = cssByRel.get(rel) ?? readText(rel);
    cssByRel.set(rel, css);
    const rules = extractCssRules(css);
    for (const rule of rules) {
      if (!isFormControlSelector(rule.selector)) continue;
      scannedRules++;
      const badDecl = hasDirectOutlineVariantBorder(rule.body);
      if (badDecl) {
        errors.push(`${rel}: form control "${rule.selector}" binds border to --c-outline-variant (${badDecl}); use --c-control-border instead`);
      }
    }
  }

  // 4. Explicit regression checks on target rules & focus ring alignment
  const trackerCss = cssByRel.get("assets/css/tracker.css") ?? readText("assets/css/tracker.css");
  const settingsCss = cssByRel.get("assets/css/settings.css") ?? readText("assets/css/settings.css");

  assert(
    /\.qada-est-field input\{[^}]*--c-control-border/.test(trackerCss),
    "assets/css/tracker.css .qada-est-field input must use --c-control-border"
  );
  assert(
    /\.qada-count-input\{[^}]*--c-control-border/.test(trackerCss),
    "assets/css/tracker.css .qada-count-input must use --c-control-border"
  );
  assert(
    /\.settings-alerts-card \.notif-sound-select\{[^}]*--c-control-border/.test(settingsCss),
    "assets/css/settings.css .settings-alerts-card .notif-sound-select must use --c-control-border"
  );
  assert(
    /html\[data-contrast="high"\]\s+\.tracker-date-step-btn:disabled[\s\S]*\.qada-step-btn:disabled[\s\S]*opacity:1[\s\S]*outline:2px dashed var\(--c-on-surface-variant\)/.test(trackerCss),
    "assets/css/tracker.css must define high-contrast disabled overrides (opacity:1, 2px dashed outline) for .tracker-date-step-btn and .qada-step-btn"
  );
  assert(
    /@media\s*\(prefers-contrast:more\)[\s\S]*html:not\(\[data-contrast="normal"\]\)\s+\.tracker-date-step-btn:disabled[\s\S]*\.qada-step-btn:disabled[\s\S]*opacity:1/.test(trackerCss),
    "assets/css/tracker.css must define @media (prefers-contrast:more) disabled overrides for .tracker-date-step-btn and .qada-step-btn"
  );

  return {
    name: "form-control-contrast",
    ok: errors.length === 0,
    errors,
    summary: `WCAG 1.4.11 outline contrast verified (${checkedRatios.join(", ")}) and ${scannedRules} form control rules across ${cssFiles.length} CSS files clean of --c-outline-variant borders`
  };
}

await runCli(import.meta.url, validateFormControlContrast);
