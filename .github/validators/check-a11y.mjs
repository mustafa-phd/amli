/**
 * Consolidated WCAG 2.2 Accessibility Validator:
 * 1. Form control contrast (SC 1.4.11): Light/Dark >= 3:1 outline contrast, --c-control-border, no --c-outline-variant borders.
 * 2. Zero-shift High-Contrast borders across 12 stylesheets, Imsakiyah today row, Home cards, and Search zero-count HC/forced-colors rules.
 * 3. WCAG 2.2 v245 checks: forced-colors (SC 1.4.11), bound stepper focus & reader refresh (SC 2.4.3),
 *    disclosure ARIA & generic-div/dangling aria-controls lint (SC 4.1.2), deferred sources retry (SC 4.1.3),
 *    Label-in-Name parity (SC 2.5.3), mobile popover (SC 2.5.8) & focusin dismissal (SC 2.4.11),
 *    Tasbih disclosure/toast live regions, hero clock shimmer labels, unresolved #dailyUntimedWrap guard, and state-pill markup.
 */
import { HTML_PAGES, runCli, readText, walkFiles, createAssert, extractCssRules } from "./lib/load-data.mjs";
import { runInVmSandbox } from "./lib/mocks.mjs";

const HC_SCANNED_CSS_FILES = [
  "assets/css/base.css",
  "assets/css/overlays.css",
  "assets/css/times.css",
  "assets/css/tracker.css",
  "assets/css/aml.css",
  "assets/css/settings.css",
  "assets/css/library.css",
  "assets/css/calendar.css",
  "assets/css/deed-shared.css"
];

const SKIP_NON_SCREEN_MEDIA = sel => /\bprint\b/i.test(sel) || /forced-colors\s*:\s*active/i.test(sel);
const BORDER_PROPS = new Set([
  "border", "border-top", "border-bottom", "border-left", "border-right",
  "border-inline", "border-inline-start", "border-inline-end", "border-block", "border-block-start", "border-block-end"
]);
const ALLOWED_STRUCTURAL_SELECTORS = new Set([".bottom-nav"]);
const EAGER_SHELL_IDS = new Set(["notifPopover", "modalRoot"]);

function contrastRatio(hexA, hexB) {
  const parse = hex => {
    const c = hex.trim().replace(/^#/, "");
    return /^[0-9a-fA-F]{6}$/.test(c) ? [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)] : null;
  };
  const lum = ([r, g, b]) => {
    const lin = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const a = parse(hexA), b = parse(hexB);
  if (!a || !b) return 0;
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function isFormControlSelector(selector) {
  return selector.split(",").some(raw => {
    const s = raw.trim();
    if (!s || /:has\(/i.test(s)) return false;
    return /(?:^|[\s>+~])(?:input|select|textarea)(?:$|[\s.:#\[>+~])/i.test(s) ||
      /\.(?:[a-z0-9-]+-)?(?:input|select|textarea)(?:$|[\s.:#\[>+~])/i.test(s);
  });
}

function findGenericDivAriaLabels(src, label) {
  const violations = [];
  const re = /<(div|span)\b([^>]*?)>/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (!/\baria-label\s*=/i.test(m[2]) || /\brole\s*=/i.test(m[2])) continue;
    violations.push(`${label}: generic <${m[1].toLowerCase()}> has aria-label without explicit role: ${m[0].replace(/\s+/g, " ").slice(0, 120)}`);
  }
  return violations;
}

function findDanglingStaticAriaControls(html, file) {
  const violations = [];
  const declaredIds = new Set();
  for (const m of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) declaredIds.add(m[1]);
  for (const m of html.matchAll(/\baria-controls\s*=\s*["']([^"']+)["']/gi)) {
    for (const targetId of m[1].trim().split(/\s+/).filter(Boolean)) {
      if (!declaredIds.has(targetId) && !EAGER_SHELL_IDS.has(targetId)) {
        violations.push(`${file}: static aria-controls="${targetId}" references missing ID (not in page or eager shell allowlist)`);
      }
    }
  }
  return violations;
}

function findStaticLabelInNameViolations(html, file) {
  const violations = [];
  const norm = t => String(t || "").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
  for (const m of html.matchAll(/<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const ariaMatch = m[2].match(/\baria-label\s*=\s*["']([^"']+)["']/i);
    if (!ariaMatch) continue;
    const ariaLabel = norm(ariaMatch[1]);
    const visibleText = norm(m[3].replace(/<svg\b[\s\S]*?<\/svg>/gi, " ").replace(/<[^>]+>/g, " "));
    if (!visibleText || !/[\p{L}\p{N}]/u.test(visibleText)) continue;
    if (!ariaLabel.includes(visibleText)) {
      const idMatch = m[2].match(/\bid\s*=\s*["']([^"']+)["']/i);
      violations.push(`${file}: ${idMatch ? `#${idMatch[1]}` : `<${m[1].toLowerCase()}>`} aria-label ("${ariaLabel}") omits visible label ("${visibleText}") [WCAG 2.2 SC 2.5.3]`);
    }
  }
  return violations;
}

export function validateA11y() {
  const { errors, assert } = createAssert();
  const baseCss = readText("assets/css/base.css");
  const timesCss = readText("assets/css/times.css");
  const calendarCss = readText("assets/css/calendar.css");
  const trackerCss = readText("assets/css/tracker.css");
  const settingsCss = readText("assets/css/settings.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const amlCss = readText("assets/css/aml.css");

  // === PART 1: Form Control Contrast (WCAG 1.4.11) ===
  const extractVar = (block, name) => block.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\b`))?.[1] || null;
  const themes = [
    { name: "Light", block: baseCss.match(/:root\s*\{([^}]*color-scheme\s*:\s*light[^}]*)\}/)?.[1] || "" },
    { name: "Dark", block: baseCss.match(/html\[data-theme="dark"\]\s*\{([^}]*)\}/)?.[1] || "" }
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
      assert(rLowest >= 3.0, `base.css ${theme.name} --md-sys-color-outline (${outline}) vs --md-sys-color-surface-container-lowest (${scLowest}) contrast ${rLowest.toFixed(2)}:1 < 3.0:1`);
      assert(rLow >= 3.0, `base.css ${theme.name} --md-sys-color-outline (${outline}) vs --md-sys-color-surface-container-low (${scLow}) contrast ${rLow.toFixed(2)}:1 < 3.0:1`);
    }
  }
  assert(baseCss.includes("--c-control-border:var(--c-outline)"), "base.css must map --c-control-border to var(--c-outline)");
  assert(/html\[data-contrast="high"\][^}]*--c-control-border:var\(--c-on-surface-variant\)/.test(baseCss), "base.css must map --c-control-border to var(--c-on-surface-variant) in high-contrast mode");
  assert(/@media\s*\(forced-colors:active\)[\s\S]*--c-control-border:ButtonBorder/.test(baseCss), "base.css must map --c-control-border to ButtonBorder in forced-colors:active");

  const cssFiles = walkFiles("assets/css").filter(rel => /^assets\/css\/[^/]+\.css$/.test(rel) && !rel.endsWith(".min.css"));
  let scannedFormRules = 0;
  for (const rel of cssFiles) {
    for (const rule of extractCssRules(readText(rel))) {
      if (!isFormControlSelector(rule.selector)) continue;
      scannedFormRules++;
      for (const raw of rule.body.split(";")) {
        const idx = raw.indexOf(":");
        if (idx === -1) continue;
        const prop = raw.slice(0, idx).trim().toLowerCase();
        const val = raw.slice(idx + 1).trim();
        if ((prop === "border" || prop === "border-color") && val.includes("--c-outline-variant") && !val.includes("--c-control-border")) {
          errors.push(`${rel}: form control "${rule.selector}" binds border to --c-outline-variant (${prop}:${val}); use --c-control-border instead`);
        }
      }
    }
  }
  assert(/\.qada-est-field input\{[^}]*--c-control-border/.test(trackerCss), "assets/css/tracker.css .qada-est-field input must use --c-control-border");
  assert(/\.qada-count-input\{[^}]*--c-control-border/.test(trackerCss), "assets/css/tracker.css .qada-count-input must use --c-control-border");
  assert(/\.settings-alerts-card \.notif-sound-select\{[^}]*--c-control-border/.test(settingsCss), "assets/css/settings.css .settings-alerts-card .notif-sound-select must use --c-control-border");
  assert(!/html\[data-contrast="high"\][^{]*\.(?:tracker-date-step-btn|qada-step-btn|tracker-fasting-box)(?::disabled|\[aria-disabled="true"\])/.test(trackerCss), "assets/css/tracker.css must not duplicate high-contrast disabled rules; consolidate them in assets/css/base.css");
  assert(trackerCss.includes('.tracker-date-step-btn:not(:disabled):not([aria-disabled="true"])') && trackerCss.includes('.qada-step-btn:not(:disabled):not([aria-disabled="true"])'), "assets/css/tracker.css must exclude both :disabled and [aria-disabled=\"true\"] from high-contrast inset box-shadows on .tracker-date-step-btn and .qada-step-btn");
  assert(!/\.tracker-summary-grid\s+\.tracker-fasting-box\{[^}]*cursor\s*:\s*pointer/.test(trackerCss) && /\.tracker-summary-grid\s+\.tracker-fasting-box:not\(\[aria-disabled="true"\]\)\{[^}]*cursor\s*:\s*pointer/.test(trackerCss), "assets/css/tracker.css must scope .tracker-summary-grid .tracker-fasting-box cursor:pointer to :not([aria-disabled=\"true\"])");

  // === PART 2: Zero-Shift High-Contrast Borders ===
  const themeBootJs = readText("assets/js/theme-boot.js");
  const coreJs = readText("assets/js/core-app.js");
  assert(/html\[data-contrast="high"\]\{[^}]*--hc-border-w:1px/.test(baseCss), "assets/css/base.css must keep --hc-border-w:1px under html[data-contrast=\"high\"] for zero layout shift");
  assert(/matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/.test(themeBootJs) && /setAttribute\(\s*["']data-contrast["']\s*,\s*["']high["']\s*\)/.test(themeBootJs), "assets/js/theme-boot.js must resolve (prefers-contrast: more) onto data-contrast=\"high\" synchronously");
  assert(/matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/.test(coreJs) && /contrastMQ\?\.matches\s*\?\s*["']high["']/.test(coreJs) && /contrastMQ\?\.addEventListener\)\s*contrastMQ\.addEventListener\(\s*["']change["'][\s\S]*?applyContrast\(null,\s*false\)/.test(coreJs), "assets/js/core-app.js must resolve (prefers-contrast: more) onto data-contrast=\"high\" in applyContrast and contrastMQ change listener");

  let checkedBorderDecls = 0;
  for (const rel of HC_SCANNED_CSS_FILES) {
    const css = readText(rel);
    assert(css.includes('html[data-contrast="high"]') && css.includes("inset 0 0 0"), `${rel} must define zero-shift html[data-contrast="high"] inset box-shadow boundaries`);
    assert(!/@media\s*\(\s*prefers-contrast\s*:\s*more\s*\)/i.test(css), `${rel} must not duplicate high-contrast rules inside @media (prefers-contrast:more); resolve via html[data-contrast="high"]`);
    for (const rule of extractCssRules(css, { skipMedia: SKIP_NON_SCREEN_MEDIA })) {
      if (ALLOWED_STRUCTURAL_SELECTORS.has(rule.selector)) continue;
      for (const raw of rule.body.split(";")) {
        const idx = raw.indexOf(":");
        if (idx === -1) continue;
        const prop = raw.slice(0, idx).trim().toLowerCase();
        const val = raw.slice(idx + 1).trim();
        if (!BORDER_PROPS.has(prop) || val === "0" || val === "none") continue;
        checkedBorderDecls++;
        if (/^1px\s+(?:solid|dashed)\b/i.test(val) && !val.includes("--hc-border-w")) {
          errors.push(`${rel}: "${rule.selector}" hardcodes "${prop}:${val}" without var(--hc-border-w,1px)`);
        }
        if (/color-mix\([^)]*transparent\)/i.test(val) && !val.includes("--hc-border-c") && !val.includes("--c-inverse-on-surface")) {
          errors.push(`${rel}: "${rule.selector}" uses semi-transparent border "${prop}:${val}" without var(--hc-border-c, ...)`);
        }
      }
    }
  }
  assert(timesCss.includes('.imsakiyah-table tbody tr.is-today,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today{background:var(--c-primary-container);') && timesCss.includes('.imsakiyah-table tbody tr.is-today td.imsakiyah-day-cell,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today td.imsakiyah-day-cell{background:var(--c-primary-container);'), "assets/css/times.css must use solid var(--c-primary-container) for Imsakiyah today row and sticky day cell");
  assert(timesCss.includes("#worshipSections .two-col-grid[data-section-mode]{grid-template-columns:minmax(0,1fr)}"), "assets/css/times.css must span all #worshipSections .two-col-grid[data-section-mode] grids single-column");
  assert(timesCss.includes("#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top{flex-wrap:nowrap}") && timesCss.includes("#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top > :first-child{flex:1 1 auto;min-width:0}"), "assets/css/times.css must prevent standalone Home card timestamp wrapping with flex-wrap:nowrap and min-width:0");
  assert(calendarCss.includes(".cat-item:not(.is-zero):not(:disabled)"), "assets/css/calendar.css must exclude .is-zero and :disabled from solid High Contrast .cat-item inset borders");
  assert(/html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/.test(calendarCss) && /html\[data-contrast="high"\]\s+:where\(\.cat-item\.is-zero\s*,\s*\.cat-item:disabled\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/.test(calendarCss), "assets/css/calendar.css must style zero-count/disabled .cat-item at opacity:1 with dashed inset outline in High Contrast mode");
  assert(/html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s+\.cat-count\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\s+\.cat-count\{[^}]*background:\s*var\(--c-sc-lowest\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--hc-border-c\)/.test(calendarCss), "assets/css/calendar.css must style zero-count/disabled .cat-count badges with --c-sc-lowest background and 1px inset border in High Contrast mode");
  const hcDisabledIdx = calendarCss.indexOf('html[data-contrast="high"] .cat-item.is-zero');
  const forcedColorsIdx = calendarCss.indexOf("@media (forced-colors:active)");
  assert(hcDisabledIdx !== -1 && forcedColorsIdx > hcDisabledIdx && /@media\s*\(forced-colors:active\)[\s\S]*GrayText[\s\S]*outline:\s*none/.test(calendarCss), "assets/css/calendar.css must place @media (forced-colors:active) disabled rules (GrayText, outline:none) after html[data-contrast=\"high\"] rules");

  assert(/html\[data-contrast="high"\]\s*:where\([^)]*\.typo-step-btn[^)]*\.btn\.outlined[^)]*\.btn\.btn-danger[^)]*\):not\(:focus-visible\):not\(:disabled\):not\(\[aria-disabled="true"\]\)\{box-shadow:inset 0 0 0 1px var\(--hc-border-c\)\}/.test(baseCss), "assets/css/base.css must exclude :disabled and [aria-disabled=\"true\"] from solid High Contrast inset box-shadows");
  assert(/html\[data-contrast="high"\]\s+:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\)\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/.test(baseCss) && /html\[data-contrast="high"\]\s+:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/.test(baseCss), "assets/css/base.css must unify high-contrast disabled rules for .btn, .typo-step-btn, .icon-btn, .acc-check, .tracker-date-step-btn, .qada-step-btn, and .tracker-fasting-box at opacity:1 with dashed outline on :not(:focus-visible)");
  const baseHcDisabledIdx = baseCss.indexOf('html[data-contrast="high"] :is(.btn,.typo-step-btn,.icon-btn,.acc-check,.tracker-date-step-btn,.qada-step-btn,.tracker-fasting-box):is(:disabled,[aria-disabled="true"])');
  const baseForcedColorsIdx = baseCss.indexOf("@media (forced-colors:active)");
  assert(baseHcDisabledIdx !== -1 && baseForcedColorsIdx > baseHcDisabledIdx && /@media\s*\(forced-colors:active\)[\s\S]*:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\)\{[^}]*opacity:\s*1[^}]*color:\s*GrayText[^}]*border-color:\s*GrayText[^}]*box-shadow:\s*none[\s\S]*:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\):not\(:focus-visible\)\{[^}]*outline:\s*none/.test(baseCss), "assets/css/base.css must place @media (forced-colors:active) disabled overrides (opacity:1, GrayText, box-shadow:none, outline:none) after html[data-contrast=\"high\"] rules");

  // === PART 3: WCAG 2.2 v245 Structural, Focus, ARIA & Popover Checks ===
  const sharedShellJs = readText("assets/js/state.js");
  const notifUiJs = readText("assets/js/notif-ui.js");
  const tasbihJs = readText("assets/js/tasbih-modal.js");
  const collectionsJs = readText("assets/js/collections-prefs.js");
  const hijriJs = readText("assets/js/hijri-modal.js");
  const trackerJs = readText("assets/js/pages/tracker.js");
  const readerJs = readText("assets/js/pages/aml.js");
  const amlJs = readText("assets/js/pages/aml.js");
  const settingsJs = readText("assets/js/pages/settings.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const stateJs = readText("assets/js/state.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const skeletonBootJs = readText("assets/js/skeleton-boot.js");
  const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
  const locationIpJs = readText("assets/js/location-ip.js");

  const fcMatch = baseCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/);
  assert(Boolean(fcMatch), "assets/css/base.css must define @media (forced-colors:active) block");
  const fcBlock = fcMatch ? fcMatch[1] : "";
  for (const token of [
    "--fc-active-bg:Highlight", "--fc-active-fg:HighlightText", "--fc-active-border:ButtonText", "--fc-track-border:CanvasText",
    ".btn,.btn.tonal{border:1px solid ButtonBorder}", '[role="progressbar"]', "forced-color-adjust:none",
    '[role="tab"][aria-selected="true"]', '[aria-pressed="true"]', '.acc-check[aria-checked="true"] .step-box', '.lib-picker-item[aria-checked="true"]'
  ]) {
    assert(fcBlock.includes(token), `assets/css/base.css @media (forced-colors:active) missing required rule/token: ${token}`);
  }

  assert(sharedShellJs.includes("export function syncBoundStepperFocus("), "shared-shell.js must export syncBoundStepperFocus");
  assert(collectionsJs.includes("syncBoundStepperFocus(") && collectionsJs.includes("fallbackEl: range"), "collections-prefs.js must adopt syncBoundStepperFocus with #settingsFontRange fallback");
  assert(hijriJs.includes("syncBoundStepperFocus("), "hijri-modal.js must adopt syncBoundStepperFocus");
  assert(
    hijriJs.includes("focusElementSafely") &&
    /if\s*\(resetDisabled\)[\s\S]*?focusElementSafely\(target\)[\s\S]*?resetBtn\.disabled\s*=\s*resetDisabled/.test(hijriJs),
    "hijri-modal.js must move focus via focusElementSafely before disabling #hijriDlgResetBtn"
  );
  assert(trackerJs.includes("syncBoundStepperFocus("), "tracker-tasbih.js must adopt syncBoundStepperFocus");
  assert(readerJs.includes("function refreshActiveReaderOnVisible(") && amlJs.includes("refreshActiveReaderOnVisible("), "reader.js must export refreshActiveReaderOnVisible and pages/aml.js must call it in onVisible()");

  assert(sharedShellJs.includes("export function syncDisclosureTrigger("), "shared-shell.js must export syncDisclosureTrigger");
  assert(coreJs.includes("syncDisclosureTrigger") && notifUiJs.includes("syncDisclosureTrigger") && tasbihJs.includes("syncDisclosureTrigger") && readerJs.includes("syncDisclosureTrigger"), "core-app.js, notif-ui.js, tasbih-modal.js, and reader.js must adopt syncDisclosureTrigger");
  assert(notifUiJs.includes('Notification.permission === "granted"') && !notifUiJs.includes('if (hasNotificationApi && Notification.permission === "default") return false;\n  return true;'), "notif-ui.js isNotificationsEnabledForPopover() must require Notification.permission === 'granted'");
  assert(tasbihJs.includes('"#tasbihFab", "#readerTasbihFab"'), "tasbih-modal.js must sync both #tasbihFab and #readerTasbihFab via syncDisclosureTrigger");
  assert(!tasbihJs.includes('id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-controls="tasbihCustomModalRoot"') && !tasbihJs.includes('id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-controls="tasbihResetModalRoot"') && tasbihJs.includes("function syncTasbihSubModalTrigger("), "tasbih-modal.js must not hardcode dangling aria-controls on #tasbihAddCustomBtn/#tasbihResetBtn and must sync them dynamically");
  assert(libraryJs.includes("function restoreLibraryFocusAfterRemoval(") && libraryJs.includes('firstNewCard.querySelector("button.lib-card")'), "library.js must restore focus after item removal and focus button.lib-card on Load More");

  for (const page of HTML_PAGES) {
    const html = readText(page);
    for (const v of findGenericDivAriaLabels(html, page)) errors.push(v);
    for (const v of findDanglingStaticAriaControls(html, page)) errors.push(v);
    for (const v of findStaticLabelInNameViolations(html, page)) errors.push(v);
    assert(!html.includes('id="notifBtn" aria-label="تفعيل الإشعارات" title="تفعيل الإشعارات" aria-expanded="false"'), `${page} must not hardcode aria-expanded/aria-controls on #notifBtn`);
    assert(!html.includes('aria-controls="tasbihModalRoot"'), `${page} must not hardcode dangling aria-controls="tasbihModalRoot"`);
    assert(/<div class="snack" id="snack" popover="manual" hidden>/.test(html) && !/<div[^>]*id="snack"[^>]*(?:role="status"|aria-live=)/.test(html), `${page}: #snack must set popover="manual", omit role="status" and aria-live, and remain hidden by default`);
    assert(html.includes('id="a11yStatus"') && html.includes('id="a11yAlert"') && /<div id="a11yAlert" class="sr-only" role="alert" aria-live="assertive" aria-atomic="true"><\/div>/.test(html), `${page}: must include always-mounted #a11yStatus and #a11yAlert live regions`);
  }

  const jsFiles = walkFiles("assets/js").filter(f => f.endsWith(".js") && !f.endsWith(".min.js"));
  for (const rel of jsFiles) {
    for (const v of findGenericDivAriaLabels(readText(rel), rel)) errors.push(v);
  }

  const settingsHtml = readText("settings.html");
  const trackerHtml = readText("tracker.html");
  const amlHtml = readText("aml.html");
  const indexHtml = readText("index.html");
  assert(settingsHtml.includes('class="settings-font-preview arabic-box" role="region"') && settingsHtml.includes('class="settings-ui-preview" role="region"'), "settings.html must give role=\"region\" to .settings-font-preview and .settings-ui-preview");
  assert(trackerHtml.includes('id="trackerHistoryGrid" role="group"'), "tracker.html must give role=\"group\" to #trackerHistoryGrid");
  assert(trackerJs.includes('aria-valuetext="${prog.percent}%"') && trackerJs.includes('track.setAttribute("aria-valuetext", `${prog.percent}%`)'), "tracker-tasbih.js must set and update aria-valuetext percentage on .qada-progress-track");

  assert(readerJs.includes('provBox.setAttribute("aria-busy", "true")') && readerJs.includes('role="status" aria-live="polite"') && readerJs.includes("جارٍ تحميل المصادر والتخريج...") && readerJs.includes('announceStatus("تم تحميل المصادر والتخريج")') && readerJs.includes('role="alert"') && readerJs.includes('id="readerSourcesRetryBtn"') && readerJs.includes("إعادة المحاولة") && !readerJs.includes("loadProvenancePopoverModule()\n            .then(") && !/loadProvenancePopoverModule\(\)[\s\S]{0,400}\.catch\(\(\)\s*=>\s*\{\}\)/.test(readerJs), "reader.js must render aria-busy loading status, completion announcement, and role=\"alert\" retry button without swallowing errors");
  assert(amlCss.includes(".reader-sources-body .prov-box .dlg-state"), "assets/css/aml.css must style .reader-sources-body .prov-box .dlg-state");

  assert(/id="settingsBtn"[^>]*aria-label="الإعدادات،\s*العودة إلى أوقات"/.test(settingsHtml), "settings.html #settingsBtn static aria-label must start with visible label 'الإعدادات'");
  assert(settingsJs.includes("const settingsBtnAriaLabel = `الإعدادات، ${returnLabel}`;") && settingsJs.includes('applyLink($("#settingsBtn"), false, settingsBtnAriaLabel);') && settingsJs.includes('applyLink($("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]"), true, returnLabel);'), "assets/js/pages/settings.js syncSettingsReturnLinks must keep 'الإعدادات، العودة إلى ...' on #settingsBtn and returnLabel on #settingsReturnBtn");
  assert(/id="readerGuideBtn"[^>]*aria-label="الإرشادات،\s*التحضير والأداء"/.test(amlHtml), "aml.html #readerGuideBtn static aria-label must start with visible label 'الإرشادات'");
  assert(readerJs.includes('const guideBtnAriaLabel = "الإرشادات، التحضير والأداء";') && readerJs.includes('guideBtn.setAttribute("aria-label", guideBtnAriaLabel);'), "assets/js/reader.js must set #readerGuideBtn aria-label starting with 'الإرشادات'");
  assert(/id="trackerFastingBox"[^>]*aria-label="0 صيام،\s*اضغط لتسجيل صيام هذا اليوم"/.test(trackerHtml), "tracker.html #trackerFastingBox static aria-label must start with '0 صيام'");
  assert(trackerJs.includes("`${fastedCount} صيام، يوم عذر شرعي`") && trackerJs.includes("`${fastedCount} صيام، تم تسجيل صيام هذا اليوم، اضغط للإلغاء`") && trackerJs.includes("`${fastedCount} صيام، اضغط لتسجيل صيام هذا اليوم`"), "assets/js/tracker-tasbih.js renderTrackerFastingBox must start aria-label with `${fastedCount} صيام` across all three states");
  assert(trackerJs.includes('<span class="tracker-prayer-name">${shortLabel}</span>${timeStr ? ` <span class="tracker-prayer-time">${timeStr}</span>` : ""}'), "assets/js/tracker-tasbih.js renderFullPrayerBtn must separate .tracker-prayer-name and .tracker-prayer-time with a single space [WCAG 2.2 SC 2.5.3]");
  assert(/btn\.lastChild[\s\S]{0,400}document\.createTextNode\(\s*["'] ["']\s*\)[\s\S]{0,400}span\.className\s*=\s*["']tracker-prayer-time["']/.test(trackerJs) && /timeEl\.previousSibling[\s\S]{0,400}timeEl\.remove\(\)/.test(trackerJs), "assets/js/tracker-tasbih.js incremental prayer button update must insert a whitespace text node before appending .tracker-prayer-time and remove any preceding whitespace text node before timeEl.remove() [WCAG 2.2 SC 2.5.3]");

  const mobilePopoverBlock = overlaysCss.match(/@media\s*\(max-width\s*:\s*639px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  const mobileStatusPopoverRule = mobilePopoverBlock.match(/\.status-popover\s*\{([^}]*)\}/)?.[1] || "";
  assert(Boolean(mobileStatusPopoverRule), "assets/css/overlays.css @media (max-width:639px) must define .status-popover rule");
  for (const decl of ["inset-inline:12px", "width:auto", "max-width:none", "transform-origin:top center"]) {
    assert(mobileStatusPopoverRule.includes(decl), `assets/css/overlays.css @media (max-width:639px) .status-popover missing required declaration: ${decl}`);
  }
  assert(!mobileStatusPopoverRule.includes("max-width:320px") && !mobileStatusPopoverRule.includes("margin-inline:auto"), "assets/css/overlays.css @media (max-width:639px) .status-popover must not cap width at 320px or center with margin-inline:auto");
  assert(overlaysCss.includes(".status-popover{inset-inline-end:0;inset-inline-start:auto;transform-origin:top left;width:min(268px,calc(100vw - 24px))") && overlaysCss.includes(".notif-popover{width:min(312px,calc(100vw - 24px))"), "assets/css/overlays.css must keep desktop .status-popover and .notif-popover width rules intact");

  const focusinBody = coreJs.match(/document\.addEventListener\("focusin",\s*e\s*=>\s*\{([\s\S]*?)\}\);/)?.[1] || "";
  assert(focusinBody.includes("!HEADER_POPOVERS.some(p => e.target?.closest?.(p.wrap))") && focusinBody.includes("closeHeaderPopovers()") && !focusinBody.includes(".focus("), "assets/js/core-app.js focusin listener must call closeHeaderPopovers() when focus leaves HEADER_POPOVERS without moving focus back to #notifBtn");

  const hpStart = coreJs.indexOf("const HEADER_POPOVERS =");
  const hpEnd = coreJs.indexOf("function showPrayerNotification(", hpStart);
  assert(hpStart >= 0 && hpEnd > hpStart, "assets/js/core-app.js must contain HEADER_POPOVERS block before showPrayerNotification");
  if (hpStart >= 0 && hpEnd > hpStart) {
    const listeners = new Map();
    let notifBtnFocusCount = 0;
    let lastSync = null;
    const notifPanel = { id: "notifPopover", hidden: false };
    const notifBtn = { id: "notifBtn", focus() { notifBtnFocusCount++; } };
    runInVmSandbox(
      coreJs.slice(hpStart, hpEnd),
      {
        document: { addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); } },
        window: { Notification: { permission: "granted" } },
        Notification: { permission: "granted" },
        state: { alertPrefs: { enabled: true } },
        normalizeAlertPrefs: p => p || { enabled: true },
        syncDisclosureTrigger: (el, opts) => { lastSync = { el, opts }; },
        runWithOverlaysCss: fn => fn(),
        $: sel => (sel === "#notifPopover" ? notifPanel : sel === "#notifBtn" ? notifBtn : null)
      },
      { filename: "assets/js/core-app.js#header-popovers" }
    );
    assert((listeners.get("focusin") || []).length === 1 && (listeners.get("click") || []).length === 1, "HEADER_POPOVERS block must register one click and one focusin listener");
    const dispatch = (type, target) => { for (const fn of listeners.get(type) || []) fn({ target }); };
    dispatch("focusin", { closest: sel => (sel === "#notifMenuWrap" ? {} : null) });
    assert(notifPanel.hidden === false, "focusin inside #notifMenuWrap must keep #notifPopover open");
    dispatch("click", { closest: sel => (sel === "#notifMenuWrap" ? {} : null) });
    assert(notifPanel.hidden === false, "click inside #notifMenuWrap must keep #notifPopover open");
    let threwOnMockTarget = false;
    try { dispatch("focusin", {}); } catch { threwOnMockTarget = true; }
    assert(!threwOnMockTarget, "focusin handler must guard e.target?.closest?.(p.wrap) for non-Element targets");
    assert(notifPanel.hidden === true && notifBtnFocusCount === 0 && lastSync?.el === notifBtn && lastSync?.opts?.expanded === false, "focusin outside #notifMenuWrap must close #notifPopover without moving focus back to #notifBtn");
    notifPanel.hidden = false;
    lastSync = null;
    dispatch("focusin", { closest: () => null });
    assert(notifPanel.hidden === true && notifBtnFocusCount === 0, "focusin on outside control must close #notifPopover immediately without refocusing #notifBtn");
  }

  assert(tasbihJs.includes('id="tasbihPresetMenu" role="region" aria-label="صيغ التسبيح"') && !tasbihJs.includes('role="listbox"') && !tasbihJs.includes('aria-haspopup="listbox"') && !tasbihJs.includes('role="option"') && tasbihJs.includes('aria-current="true"'), "assets/js/tasbih-modal.js must use role='region' disclosure panel and aria-current='true' instead of listbox/option/aria-selected");
  assert(!/else if\s*\(e\.key\s*===\s*["']Tab["']\)/.test(tasbihJs) && tasbihJs.includes('e.key === "ArrowLeft" || e.key === "ArrowRight"') && tasbihJs.includes('document.addEventListener("focusin",'), "assets/js/tasbih-modal.js must allow Tab traversal, support ArrowLeft/ArrowRight in custom rows, and dismiss on outside focusin");
  const overlaysFcMatch = overlaysCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/);
  const overlaysFcBlock = overlaysFcMatch ? overlaysFcMatch[1] : "";
  assert(
    overlaysCss.includes('.tasbih-dropdown-item[aria-current="true"]') && !overlaysCss.includes(".tasbih-dropdown-item[aria-selected") && Boolean(overlaysFcMatch),
    "assets/css/overlays.css must style .tasbih-dropdown-item[aria-current='true'] including @media (forced-colors:active)"
  );
  for (const token of [
    ".tasbih-ring{forced-color-adjust:none}",
    ".tasbih-ring-track{stroke:var(--fc-track-border);stroke-width:2;stroke-dasharray:4 4}",
    ".tasbih-ring-fill{stroke:var(--fc-active-bg);stroke-width:6}",
    ".tasbih-stage-pill{background:Canvas;border:1px dashed var(--fc-track-border)}",
    ".tasbih-stage-pill.done{border:2px solid var(--fc-track-border)}",
    '.tasbih-stage-pill.done .tasbih-stage-num::before{content:"✓ " / ""}',
    '.tasbih-stage-pill[aria-current="step"]{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border);font-weight:700}'
  ]) {
    assert(overlaysFcBlock.includes(token), `assets/css/overlays.css @media (forced-colors:active) missing Tasbih a11y rule: ${token}`);
  }
  const qiblaBearingRayRule = overlaysCss.match(/\.qibla-bearing-ray\{([^}]*)\}/)?.[1] || "";
  const qiblaRingOuterRule = overlaysCss.match(/\.qibla-ring-outer\{([^}]*)\}/)?.[1] || "";
  const qiblaTickMedRule = overlaysCss.match(/\.qibla-tick-med\{([^}]*)\}/)?.[1] || "";
  const qiblaHeadingTailRule = overlaysCss.match(/\.qibla-heading-tail\{([^}]*)\}/)?.[1] || "";
  assert(
    qiblaBearingRayRule.includes("stroke:var(--c-primary)") && !qiblaBearingRayRule.includes("color-mix("),
    "assets/css/overlays.css .qibla-bearing-ray must use solid stroke:var(--c-primary) without translucent color-mix [WCAG 2.2 SC 1.4.11]"
  );
  assert(
    qiblaRingOuterRule.includes("stroke:var(--c-outline)") &&
    qiblaTickMedRule.includes("stroke:var(--c-outline)") &&
    qiblaHeadingTailRule.includes("stroke:var(--c-outline)"),
    "assets/css/overlays.css .qibla-ring-outer, .qibla-tick-med, and .qibla-heading-tail must use stroke:var(--c-outline) [WCAG 2.2 SC 1.4.11]"
  );
  for (const token of [
    ".qibla-compass-svg{forced-color-adjust:none}",
    ".qibla-ring-outer{fill:Canvas;stroke:var(--fc-track-border)}",
    ".qibla-bearing-ray{stroke:var(--fc-active-bg)}",
    ".qibla-align-pill{background:Canvas;color:CanvasText;border:1px solid var(--fc-track-border)}",
    ".qibla-align-pill.is-aligned{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border)}"
  ]) {
    assert(overlaysFcBlock.includes(token), `assets/css/overlays.css @media (forced-colors:active) missing Qibla a11y rule: ${token}`);
  }
  const timesHcIdx = timesCss.lastIndexOf('html[data-contrast="high"]');
  const timesFcIdx = timesCss.indexOf("@media (forced-colors:active)");
  const timesFcBlock = timesCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(
    timesHcIdx !== -1 && timesFcIdx > timesHcIdx && Boolean(timesFcBlock),
    'assets/css/times.css must define @media (forced-colors:active) after html[data-contrast="high"] rules'
  );
  for (const token of [
    ".imsakiyah-legend-swatch.is-obligatory,html[data-theme=\"dark\"] .imsakiyah-legend-swatch.is-obligatory{forced-color-adjust:none;background:var(--fc-active-bg);border:1px solid var(--fc-track-border);box-shadow:none}",
    ".imsakiyah-legend-swatch.is-recommended,html[data-theme=\"dark\"] .imsakiyah-legend-swatch.is-recommended{forced-color-adjust:none;background:Canvas;border:1px dashed var(--fc-track-border);border-inline-start:4px double var(--fc-track-border);box-shadow:none}",
    "tr.is-fasting-obligatory td.imsakiyah-day-cell",
    "border-inline-start:4px solid var(--fc-active-bg)",
    "tr.is-fasting-recommended td.imsakiyah-day-cell",
    "border-inline-start:4px double var(--fc-track-border)",
    "tr.is-today,html[data-theme=\"dark\"] .imsakiyah-table tbody tr.is-today{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg)}",
    ".imsakiyah-today-badge{forced-color-adjust:none;background:var(--fc-active-fg);color:var(--fc-active-bg)",
    ".imsakiyah-fast-cue{color:var(--fc-active-fg)}"
  ]) {
    assert(timesFcBlock.includes(token), `assets/css/times.css @media (forced-colors:active) missing Imsakiyah rule: ${token}`);
  }
  assert(
    timesFcBlock.indexOf("tr.is-today") > timesFcBlock.lastIndexOf("tr.is-fasting-recommended"),
    "assets/css/times.css @media (forced-colors:active) must place tr.is-today rules after fasting row rules"
  );
  const trackerHcIdx = trackerCss.lastIndexOf('html[data-contrast="high"]');
  const trackerFcIdx = trackerCss.indexOf("@media (forced-colors:active)");
  const trackerFcBlock = trackerCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(
    trackerHcIdx !== -1 && trackerFcIdx > trackerHcIdx && Boolean(trackerFcBlock),
    'assets/css/tracker.css must define @media (forced-colors:active) after html[data-contrast="high"] rules'
  );
  for (const token of [
    ".history-dot{forced-color-adjust:none;background:Canvas;border:1px solid var(--fc-track-border)}",
    "forced-color-adjust:none;background:var(--fc-active-bg);border:1px solid var(--fc-active-bg)",
    ".history-cell.is-complete{border:2px solid var(--fc-active-bg)}",
    '.history-cell[aria-pressed="true"] .history-dot{background:transparent;border-color:var(--fc-active-fg)}',
    '.history-cell[aria-pressed="true"] .history-dot.on'
  ]) {
    assert(trackerFcBlock.includes(token), `assets/css/tracker.css @media (forced-colors:active) missing Tracker rule: ${token}`);
  }
  assert(
    tasbihJs.includes('"aria-current": isActive ? "step" : null') &&
    tasbihJs.includes('pill.setAttribute("aria-current", "step")') &&
    tasbihJs.includes('pill.removeAttribute("aria-current")'),
    'assets/js/tasbih-modal.js must sync aria-current="step" in both rebuild and fast-path stage-pill update loops'
  );
  assert(coreJs.includes("opts.announce !== false") && coreJs.includes("announceStatus(announceMsg,") && stateJs.includes('$("#a11yAlert") || $("#a11yStatus")'), "toast() in core-app.js must route through announceStatus() in state.js with #a11yAlert assertive support");
  assert(/document\.addEventListener\("focusin",\s*e\s*=>\s*\{[\s\S]*?getSearchAccordionElements\("cats"\)[\s\S]*?setSearchCatsDropdownOpen\(false\)/.test(calendarJs), "assets/js/pages/calendar.js must dismiss #searchCatsPanel on outside focusin without restoring focus");

  const bigClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="bigClockCard"[^>]*>/);
  const miniClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="miniClockBtn"[^>]*>/);
  const bigClockAria = bigClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  const miniClockAria = miniClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  assert(Boolean(bigClockBtnMatch) && bigClockAria.length > 0 && bigClockBtnMatch[0].includes('data-sk-label="1"'), "index.html #bigClockCard must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer");
  assert(Boolean(miniClockBtnMatch) && miniClockAria.length > 0 && miniClockBtnMatch[0].includes('data-sk-label="1"'), "index.html #miniClockBtn must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer");
  assert(bigClockAria !== miniClockAria, "index.html #bigClockCard and #miniClockBtn must use distinct shimmer aria-label values");
  assert(timesJs.includes('refs.bigCard.setAttribute("aria-label",') && timesJs.includes('refs.bigCard.setAttribute("data-sk-label", "1")') && timesJs.includes('refs.bigCard.removeAttribute("aria-label")') && timesJs.includes('refs.bigCard.removeAttribute("data-sk-label")') && timesJs.includes('refs.miniBtn.setAttribute("aria-label",') && timesJs.includes('refs.miniBtn.setAttribute("data-sk-label", "1")') && timesJs.includes('refs.miniBtn.removeAttribute("aria-label")') && timesJs.includes('refs.miniBtn.removeAttribute("data-sk-label")'), "assets/js/pages/times.js setHeroShimmer must toggle aria-label and data-sk-label on refs.bigCard and refs.miniBtn");
  assert(skeletonBootJs.includes('closest?.("button[data-sk-label]")') && skeletonBootJs.includes('btn.querySelector("[data-sk]")') && skeletonBootJs.includes('btn.removeAttribute("aria-label")') && skeletonBootJs.includes('btn.removeAttribute("data-sk-label")'), "assets/js/skeleton-boot.js release(el) must clear aria-label and data-sk-label on ancestor button[data-sk-label] once no [data-sk] descendants remain");
  assert(sharedShellJs.includes("export function transitionContainerSafely(") && sharedShellJs.includes("export function buildEmptyStateNode("), "assets/js/shared-shell.js must export transitionContainerSafely and buildEmptyStateNode");
  assert(!timesJs.includes('emptyLi.setAttribute("role", "status")') && !timesJs.includes('emptyEl.setAttribute("role", "status")') && !timesInteractionsJs.includes('emptyLi.setAttribute("role", "status")') && !timesInteractionsJs.includes('emptyEl.setAttribute("role", "status")') && timesInteractionsJs.includes("buildEmptyStateNode(") && timesJs.includes("transitionContainerSafely("), "assets/js/pages/times.js and times-interactions.js must use buildEmptyStateNode and transitionContainerSafely without placing role='status' on button wrappers");
  assert(imsakiyahJs.includes("transitionContainerSafely(") && locationIpJs.includes("announceStatus("), "imsakiyah-modal.js must use transitionContainerSafely and location-ip.js must announce detection failures via announceStatus");

  const renderWorshipTimesSrc = timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/)?.[0] || "";
  const unresolvedBlockSrc = renderWorshipTimesSrc.match(/if\s*\(!hasResolvedLocation\(\)\)\s*\{([\s\S]*?)\n\s*return;\n\s*\}/)?.[1] || "";
  assert(Boolean(unresolvedBlockSrc) && unresolvedBlockSrc.includes('$("#dailyUntimedWrap")') && /if\s*\(state\.locationStatus\s*===\s*"resolving"\)[\s\S]*?untimedWrap\.hidden\s*=\s*false/.test(unresolvedBlockSrc) && /\}\s*else\s*\{[\s\S]*?untimedWrap\.hidden\s*=\s*true[\s\S]*?renderWorshipLocationEmpty\(container\)/.test(unresolvedBlockSrc) && !unresolvedBlockSrc.includes("untimedWrap.innerHTML"), "assets/js/pages/times.js renderWorshipTimes() must unhide #dailyUntimedWrap when resolving and hide it (without clearing innerHTML) in the unresolved else branch");
  const renderLocEmptySrc = timesInteractionsJs.match(/export function renderWorshipLocationEmpty\([\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(renderLocEmptySrc) && renderLocEmptySrc.includes('$("#dailyUntimedWrap")') && renderLocEmptySrc.includes("untimedWrap.hidden = true") && !renderLocEmptySrc.includes("untimedWrap.innerHTML"), "assets/js/pages/times-interactions.js renderWorshipLocationEmpty() must hide #dailyUntimedWrap without clearing its static shell innerHTML");
  assert(indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap">') && !indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden') && indexHtml.includes('data-static-shell="1"'), "index.html must keep #dailyUntimedWrap pre-rendered without hidden and with data-static-shell='1'");

  assert(indexHtml.includes('<h2 class="anytime-shelf-heading"><button type="button" class="anytime-shelf-toggle sl focus-inset" id="anytimeShelfToggle"') && !indexHtml.includes('<div class="anytime-shelf-title">') && !indexHtml.includes('<div class="anytime-shelf-sub">') && timesJs.includes('heading.className = "anytime-shelf-heading"') && !timesJs.includes('<div class="anytime-shelf-title">') && !timesJs.includes('<div class="anytime-shelf-sub">'), "index.html and times.js must wrap #anytimeShelfToggle in h2.anytime-shelf-heading and use span elements instead of div inside the button");
  const buildFootSrc = timesJs.match(/function buildCardFootHtml\([\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(buildFootSrc) && buildFootSrc.includes('stMode === "ended"') && buildFootSrc.includes('<span class="state-pill">منتهٍ</span>') && buildFootSrc.includes('stMode === "active" && sectionMode !== "active"') && buildFootSrc.includes('<span class="state-pill state-pill--active">نشط الآن</span>') && buildFootSrc.includes('stMode === "upcoming" && sectionMode !== "upcoming"') && buildFootSrc.includes('<span class="state-pill state-pill--upcoming">قادم</span>'), "assets/js/pages/times.js buildCardFootHtml must emit active and upcoming .state-pill markup on mode mismatches in addition to ended");
  assert(timesJs.includes('refs.card.setAttribute("aria-current", "time")') && timesJs.includes('refs.card.removeAttribute("aria-current")') && timesJs.includes('wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode }'), "assets/js/pages/times.js syncWorshipCardWrap must toggle aria-current='time' and store mode & sectionMode in wrap._meta");
  assert(timesInteractionsJs.includes("meta?.mode") && timesInteractionsJs.includes("meta?.sectionMode") && timesInteractionsJs.includes("buildCardFootHtml(cardMode, sectionMode, dateKey, itemId, totalSteps, prog)"), "assets/js/pages/times-interactions.js refreshCardProgress must forward mode and sectionMode from wrap._meta to buildCardFootHtml");
  assert(baseCss.includes(".state-pill--active{background:var(--c-primary);color:var(--c-on-primary)}") && baseCss.includes(".state-pill--upcoming{background:var(--c-secondary-container);color:var(--c-on-secondary-container)}") && /html\[data-contrast="high"\]\s*:where\([^)]*\.state-pill[^)]*\)/.test(baseCss) && fcBlock.includes(".state-pill{border:1px solid var(--fc-track-border)}"), "assets/css/base.css must style .state-pill--active/.state-pill--upcoming and border .state-pill in high-contrast and forced-colors:active");

  // WCAG 2.2 SC 2.5.3 Label in Name: sr-only deed completion status and drawer toggle summary
  assert(
    sharedShellJs.includes("export function syncDeedCompletionStatus(") &&
    sharedShellJs.includes('btn.removeAttribute("aria-label")') &&
    sharedShellJs.includes("sr-only deed-done-sr") &&
    sharedShellJs.includes('" — مكتمل"'),
    "assets/js/shared-shell.js must export syncDeedCompletionStatus(btn, isDone) removing aria-label and toggling span.sr-only.deed-done-sr"
  );
  const syncShelfFnSrc = sharedShellJs.match(/export function syncShelfDeedButtonsCompletion\([\s\S]*?\n\}/)?.[0] || "";
  assert(
    Boolean(syncShelfFnSrc) && syncShelfFnSrc.includes("syncDeedCompletionStatus(btn, dDone)") && !syncShelfFnSrc.includes('setAttribute("aria-label"'),
    "assets/js/shared-shell.js syncShelfDeedButtonsCompletion must delegate to syncDeedCompletionStatus without setting aria-label"
  );
  assert(
    timesJs.includes("StateMod.syncDeedCompletionStatus(") &&
    !/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/.test(timesJs) &&
    !/"aria-label"\s*:\s*dDone\s*\?/.test(timesJs),
    "assets/js/pages/times.js must use StateMod.syncDeedCompletionStatus and never set aria-label completion overrides on .shelf-deed-btn"
  );
  assert(
    timesInteractionsJs.includes("StateMod.syncDeedCompletionStatus(") &&
    !/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/.test(timesInteractionsJs),
    "assets/js/pages/times-interactions.js must use StateMod.syncDeedCompletionStatus and never set aria-label completion overrides on .w-drawer-item"
  );
  const syncDrawerFnSrc = timesJs.match(/function syncDrawerToggleSummary\([\s\S]*?\n\}/)?.[0] || "";
  assert(
    timesJs.includes('<span class="sr-only w-drawer-toggle-sr"></span>') &&
    timesJs.includes('drawerSrEl: $(".w-drawer-toggle-sr", toggleBtn)') &&
    Boolean(syncDrawerFnSrc) &&
    syncDrawerFnSrc.includes('removeAttribute("aria-label")') &&
    syncDrawerFnSrc.includes("refs.drawerSrEl.textContent") &&
    !syncDrawerFnSrc.includes('setAttribute("aria-label"') &&
    !syncDrawerFnSrc.includes("من ${attachedDeeds.length} مكتمل"),
    "assets/js/pages/times.js must render span.sr-only.w-drawer-toggle-sr and update refs.drawerSrEl.textContent in syncDrawerToggleSummary without aria-label overrides"
  );

  // WCAG 2.2 SC 2.4.11 Focus Not Obscured: #adhanBanner obstacle guard & CSS clearance
  const floatingIdsMatch = sharedShellJs.match(/const FLOATING_OBSTACLE_IDS\s*=\s*\[([^\]]+)\]/);
  const ignoredContainersMatch = sharedShellJs.match(/const IGNORED_FOCUS_CONTAINERS\s*=\s*["']([^"']+)["']/);
  assert(
    Boolean(floatingIdsMatch && floatingIdsMatch[1].includes('"adhanBanner"')) &&
    Boolean(ignoredContainersMatch && ignoredContainersMatch[1].includes("#adhanBanner")),
    "assets/js/shared-shell.js must register adhanBanner in FLOATING_OBSTACLE_IDS and #adhanBanner in IGNORED_FOCUS_CONTAINERS"
  );
  assert(
    baseCss.includes("--adhan-banner-clearance:0px") &&
    baseCss.includes('html[data-adhan-banner="open"]{--adhan-banner-clearance:var(--adhan-banner-h,76px)}') &&
    /html\{[^}]*scroll-padding-bottom:calc\([^}]*var\(--adhan-banner-clearance\)/.test(baseCss) &&
    /\.wrap\{[^}]*padding:16px 14px calc\([^}]*var\(--adhan-banner-clearance\)/.test(baseCss) &&
    /@media \(min-width:840px\)\{[\s\S]*?\.wrap\{padding-bottom:calc\(max\(36px,[^}]*var\(--adhan-banner-clearance\)/.test(baseCss),
    "assets/css/base.css must declare --adhan-banner-clearance:0px, update it under html[data-adhan-banner=\"open\"], and include it in html scroll-padding-bottom and mobile/desktop .wrap bottom padding"
  );

  const obsConstStart = sharedShellJs.indexOf("const BOTTOM_NAV_DOCK_MAX_WIDTH =");
  const obsConstEnd = sharedShellJs.indexOf("const FOCUS_NAV_KEYS =", obsConstStart);
  const obsHelpersStart = sharedShellJs.indexOf("function getComputedStyleSafe(");
  const obsHelpersEnd = sharedShellJs.indexOf("function measureRenderedHeight(", obsHelpersStart);
  const obsFnStart = sharedShellJs.indexOf("function isFloatingObstacleVisible(");
  const obsFnEnd = sharedShellJs.indexOf("function scrollWindowVertical(", obsFnStart);
  assert(obsConstStart >= 0 && obsConstEnd > obsConstStart && obsHelpersStart >= 0 && obsHelpersEnd > obsHelpersStart && obsFnStart >= 0 && obsFnEnd > obsFnStart, "assets/js/shared-shell.js must contain obstacle bounds helpers for VM verification");
  if (obsConstStart >= 0 && obsConstEnd > obsConstStart && obsHelpersStart >= 0 && obsHelpersEnd > obsHelpersStart && obsFnStart >= 0 && obsFnEnd > obsFnStart) {
    const adhanBannerEl = {
      id: "adhanBanner",
      hidden: false,
      getBoundingClientRect: () => ({ top: 680, bottom: 750, left: 12, right: 378, width: 366, height: 70 })
    };
    const bottomNavEl = {
      id: "bottomNav",
      hidden: false,
      getBoundingClientRect: () => ({ top: 780, bottom: 844, left: 0, right: 390, width: 390, height: 64 })
    };
    const vmWindow = {
      innerWidth: 390,
      innerHeight: 844,
      visualViewport: { height: 844 },
      getComputedStyle: el => (el && !el.hidden ? { display: "flex", visibility: "visible", pointerEvents: "auto", opacity: "1" } : { display: "none", visibility: "hidden", pointerEvents: "none", opacity: "0" })
    };
    const vmDoc = {
      getElementById: id => (id === "adhanBanner" ? adhanBannerEl : id === "bottomNav" ? bottomNavEl : null)
    };
    const { result: getBounds } = runInVmSandbox(
      `${sharedShellJs.slice(obsConstStart, obsConstEnd)}\n${sharedShellJs.slice(obsHelpersStart, obsHelpersEnd)}\n${sharedShellJs.slice(obsFnStart, obsFnEnd)}\ngetObstacleBounds;`,
      { window: vmWindow, document: vmDoc, isNodeInsideContainer: (container, node) => container === node },
      { filename: "assets/js/state.js#obstacle-bounds" }
    );
    const mobileVisible = getBounds({ top: 700, bottom: 744, left: 20, right: 370 });
    assert(mobileVisible.bottomBound === 680, `getObstacleBounds() must lower bottomBound to #adhanBanner top (680) when visible on mobile, got ${mobileVisible.bottomBound}`);
    adhanBannerEl.hidden = true;
    const mobileHidden = getBounds({ top: 700, bottom: 744, left: 20, right: 370 });
    assert(mobileHidden.bottomBound === 780, `getObstacleBounds() must ignore #adhanBanner when hidden and keep bottomBound at #bottomNav top (780), got ${mobileHidden.bottomBound}`);
    adhanBannerEl.hidden = false;
    vmWindow.innerWidth = 1280;
    const desktopOverlap = getBounds({ top: 700, bottom: 744, left: 100, right: 300 });
    assert(desktopOverlap.bottomBound === 680, `getObstacleBounds() must lower bottomBound to #adhanBanner top (680) on desktop when horizontally overlapping, got ${desktopOverlap.bottomBound}`);
    const desktopNoOverlap = getBounds({ top: 700, bottom: 744, left: 500, right: 700 });
    assert(desktopNoOverlap.bottomBound === 844, `getObstacleBounds() must not lower bottomBound on desktop when horizontally clear of #adhanBanner, got ${desktopNoOverlap.bottomBound}`);
  }

  // Imsakiyah CSS Grid row containment, print restoration, explicit ARIA table roles, incremental civil dates & idle precomputation
  assert(
    /\.imsakiyah-table\{[^}]*display:block/.test(timesCss) &&
    timesCss.includes(".imsakiyah-table thead,.imsakiyah-table tbody{display:block}") &&
    /\.imsakiyah-table thead\{position:sticky;top:0;/.test(timesCss) &&
    timesCss.includes(".imsakiyah-table thead tr,.imsakiyah-table tbody tr{display:grid;grid-template-columns:20% 16% repeat(5,10%) 14%}") &&
    /\.imsakiyah-table thead th:first-child\{position:sticky;inset-inline-start:0;/.test(timesCss) &&
    timesCss.includes(".imsakiyah-table tbody tr{content-visibility:auto;contain-intrinsic-size:auto 38px}") &&
    /\.imsakiyah-day-cell\{position:sticky;inset-inline-start:0;/.test(timesCss),
    "assets/css/times.css must apply display:block to .imsakiyah-table/thead/tbody, CSS Grid columns to thead/tbody tr with content-visibility:auto, and sticky positioning on thead, thead th:first-child, and .imsakiyah-day-cell"
  );
  const timesPrintBlock = timesCss.match(/@media print\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(
    Boolean(timesPrintBlock) &&
    /\.imsakiyah-table\{[^}]*display:table!important/.test(timesPrintBlock) &&
    timesPrintBlock.includes(".imsakiyah-table thead{display:table-header-group!important;position:static!important}") &&
    timesPrintBlock.includes(".imsakiyah-table tbody{display:table-row-group!important}") &&
    timesPrintBlock.includes(".imsakiyah-table thead tr,.imsakiyah-table tbody tr{display:table-row!important}") &&
    timesPrintBlock.includes(".imsakiyah-table thead th,.imsakiyah-table tbody td{display:table-cell!important}") &&
    /\.imsakiyah-table tbody tr\{[^}]*content-visibility:visible!important/.test(timesPrintBlock),
    "assets/css/times.css @media print must restore table, table-header-group, table-row-group, table-row, table-cell, and content-visibility:visible for .imsakiyah-table"
  );
  const headerColCount = (imsakiyahJs.match(/<th scope="col" role="columnheader">/g) || []).length;
  assert(
    imsakiyahJs.includes('<table class="imsakiyah-table" id="imsakiyahTable" role="table"') &&
    imsakiyahJs.includes('<thead role="rowgroup">') &&
    imsakiyahJs.includes('<tr role="row">') &&
    headerColCount === 8 &&
    imsakiyahJs.includes('<tbody role="rowgroup"></tbody>') &&
    imsakiyahJs.includes('el("td", { class: "imsakiyah-day-cell", role: "cell" }') &&
    imsakiyahJs.includes('el("td", { role: "cell" }, vals[0])') &&
    imsakiyahJs.includes('el("td", { class: "imsakiyah-time-cell", role: "cell" }, v)') &&
    /el\("tr",\s*\{\s*role:\s*"row",/.test(imsakiyahJs),
    `assets/js/imsakiyah-modal.js must declare explicit ARIA table/rowgroup/row/columnheader/cell roles (found ${headerColCount} columnheaders)`
  );
  assert(
    imsakiyahJs.includes("function nextGregorianCivilDate(") &&
    imsakiyahJs.includes("const firstCivil = TzDate.getCivilDate(firstZonedNoon, timeZone);") &&
    !imsakiyahJs.includes("TzDate.getCivilDate(dayDate, timeZone)"),
    "assets/js/imsakiyah-modal.js computeMonthlyTimetable must derive per-day Gregorian civil dates incrementally from firstCivil instead of calling TzDate.getCivilDate per day"
  );
  assert(
    imsakiyahJs.includes("function scheduleMonthlyTimetablePrecompute(") &&
    imsakiyahJs.includes("function cancelMonthlyTimetablePrecompute(") &&
    imsakiyahJs.includes("requestIdleCallback(runStep") &&
    imsakiyahJs.includes("setTimeout(runStep") &&
    imsakiyahJs.includes("cancelIdleCallback(precomputeHandle)") &&
    imsakiyahJs.includes("clearTimeout(precomputeHandle)") &&
    /function clearMonthlyTimetableCache\(\)\s*\{\s*cancelMonthlyTimetablePrecompute\(\);/.test(imsakiyahJs) &&
    imsakiyahJs.includes("showModal(triggerEl, { sheet: true, onClose: cancelMonthlyTimetablePrecompute })"),
    "assets/js/imsakiyah-modal.js must schedule idle adjacent-month & Ramadan cache precomputation (requestIdleCallback with setTimeout fallback) and cancel on modal close or cache clear"
  );

  const imsakiyahHelpersStart = imsakiyahJs.indexOf("let precomputeHandle = null;");
  const imsakiyahHelpersEnd = imsakiyahJs.indexOf("function getTodayHijriForDisplay(", imsakiyahHelpersStart);
  assert(imsakiyahHelpersStart >= 0 && imsakiyahHelpersEnd > imsakiyahHelpersStart, "assets/js/imsakiyah-modal.js must contain precompute and civil-date helpers for VM verification");
  if (imsakiyahHelpersStart >= 0 && imsakiyahHelpersEnd > imsakiyahHelpersStart) {
    const idleQueue = [];
    let canceledIdleIds = [];
    let nextIdleId = 1;
    const warmedKeys = new Map();
    const vmEnv = {
      TzDate: {
        formatCivilDateKey: (y, m, d) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
      },
      state: { activeModal: { isMonthlyTimetable: true }, coords: { latitude: 31.84, longitude: 47.14 }, calcSettings: { method: "Jafari" }, hijriOffset: 0 },
      hasResolvedLocation: () => true,
      getActiveTimeZone: () => "Asia/Baghdad",
      getTodayHijriForDisplay: () => ({ year: 1448, month: 6, day: 10 }),
      monthlyTimetableCache: warmedKeys,
      buildMonthlyCacheKey: ({ safeYear, safeMonth }) => `${safeYear}-${safeMonth}`,
      computeMonthlyTimetable: ({ year, month }) => { warmedKeys.set(`${year}-${month}`, true); },
      requestIdleCallback: fn => { const id = nextIdleId++; idleQueue.push({ id, fn }); return id; },
      cancelIdleCallback: id => { canceledIdleIds.push(id); }
    };
    const { result: helpers } = runInVmSandbox(
      `${imsakiyahJs.slice(imsakiyahHelpersStart, imsakiyahHelpersEnd)}\n({ nextGregorianCivilDate, scheduleMonthlyTimetablePrecompute, cancelMonthlyTimetablePrecompute });`,
      vmEnv,
      { filename: "assets/js/imsakiyah-modal.js#grid-idle-helpers" }
    );
    const feb29 = helpers.nextGregorianCivilDate({ year: 2024, month: 2, day: 28, dow: 3 });
    const mar1Leap = helpers.nextGregorianCivilDate(feb29);
    const mar1NonLeap = helpers.nextGregorianCivilDate({ year: 2025, month: 2, day: 28, dow: 5 });
    const newYear = helpers.nextGregorianCivilDate({ year: 2025, month: 12, day: 31, dow: 3 });
    assert(
      feb29.key === "2024-02-29" && feb29.dow === 4 &&
      mar1Leap.key === "2024-03-01" && mar1Leap.dow === 5 &&
      mar1NonLeap.key === "2025-03-01" && mar1NonLeap.dow === 6 &&
      newYear.key === "2026-01-01" && newYear.dow === 4,
      "nextGregorianCivilDate must accurately advance across leap-year Feb 29, non-leap Feb 28, and Dec 31->Jan 1 boundaries"
    );
    helpers.scheduleMonthlyTimetablePrecompute({ year: 1448, month: 6, ramadanYear: 1448 });
    assert(idleQueue.length === 1, "scheduleMonthlyTimetablePrecompute must queue one idle slice at a time");
    while (idleQueue.length) idleQueue.shift().fn();
    assert(
      warmedKeys.has("1448-7") && warmedKeys.has("1448-5") && warmedKeys.has("1448-9") && warmedKeys.size === 3,
      `Idle precomputation must warm month+1 (1448-7), month-1 (1448-5), and Ramadan (1448-9), got [${[...warmedKeys.keys()].join(", ")}]`
    );
    warmedKeys.clear();
    helpers.scheduleMonthlyTimetablePrecompute({ year: 1448, month: 1, ramadanYear: 1448 });
    const pendingId = idleQueue[0]?.id;
    helpers.cancelMonthlyTimetablePrecompute();
    while (idleQueue.length) idleQueue.shift().fn();
    assert(
      canceledIdleIds.includes(pendingId) && warmedKeys.size === 0,
      "cancelMonthlyTimetablePrecompute must cancel pending idle callback and prevent warming after modal close or cache clear"
    );
  }

  return {
    name: "a11y",
    ok: errors.length === 0,
    errors,
    summary: `WCAG 2.2 verified (${checkedRatios.join(", ")}, ${scannedFormRules} form rules, ${checkedBorderDecls} HC border decls across ${HC_SCANNED_CSS_FILES.length} CSS, ${HTML_PAGES.length} HTML & ${jsFiles.length} JS files)`
  };
}

await runCli(import.meta.url, validateA11y);
