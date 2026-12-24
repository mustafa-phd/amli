/**
 * Consolidated WCAG 2.2 Accessibility Validator:
 * 1. Form control contrast (SC 1.4.11): Light/Dark >= 3:1 outline contrast, --c-control-border, no --c-outline-variant borders.
 * 2. Zero-shift High-Contrast borders across 12 stylesheets, Imsakiyah today row, Home cards, and Search zero-count HC/forced-colors rules.
 * 3. WCAG 2.2 v245 checks: forced-colors (SC 1.4.11), bound stepper focus & reader refresh (SC 2.4.3),
 *    disclosure ARIA & generic-div/dangling aria-controls lint (SC 4.1.2), deferred sources retry (SC 4.1.3),
 *    Label-in-Name parity (SC 2.5.3), mobile popover (SC 2.5.8) & focusin dismissal (SC 2.4.11),
 *    Tasbih disclosure/toast live regions, hero clock shimmer labels, unresolved #dailyUntimedWrap guard, and state-pill markup.
 */
import { HTML_PAGES, runCli, readText, walkFiles, createAssert, extractCssRules, runSourceChecks } from "./lib/load-data.mjs";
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
  // Declarative static WCAG 2.2 CSS, JS, and HTML source contracts
  runSourceChecks(assert, [
    { file: "assets/css/base.css", mustInclude: ["--c-control-border:var(--c-outline)", "--adhan-banner-clearance:0px", 'html[data-adhan-banner="open"]{--adhan-banner-clearance:var(--adhan-banner-h,76px)}'], mustMatch: [/html\[data-contrast="high"\][^}]*--c-control-border:var\(--c-on-surface-variant\)/, /@media\s*\(forced-colors:active\)[\s\S]*--c-control-border:ButtonBorder/, /html\[data-contrast="high"\]\{[^}]*--hc-border-w:1px/, /html\[data-contrast="high"\]\s*:where\([^)]*\.typo-step-btn[^)]*\.btn\.outlined[^)]*\.btn\.btn-danger[^)]*\):not\(:focus-visible\):not\(:disabled\):not\(\[aria-disabled="true"\]\)\{box-shadow:inset 0 0 0 1px var\(--hc-border-c\)\}/, /html\[data-contrast="high"\]\s+:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\)\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/, /html\[data-contrast="high"\]\s+:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/, /html\{[^}]*scroll-padding-bottom:calc\([^}]*var\(--adhan-banner-clearance\)/, /\.wrap\{[^}]*padding:16px 14px calc\([^}]*var\(--adhan-banner-clearance\)/, /@media \(min-width:840px\)\{[\s\S]*?\.wrap\{padding-bottom:calc\(max\(36px,[^}]*var\(--adhan-banner-clearance\)/] },
    { file: "assets/css/tracker.css", mustInclude: ['.tracker-date-step-btn:not(:disabled):not([aria-disabled="true"])', '.qada-step-btn:not(:disabled):not([aria-disabled="true"])'], mustMatch: [/\.qada-est-field input\{[^}]*--c-control-border/, /\.qada-count-input\{[^}]*--c-control-border/, /\.tracker-summary-grid\s+\.tracker-fasting-box:not\(\[aria-disabled="true"\]\)\{[^}]*cursor\s*:\s*pointer/], mustNotMatch: [/html\[data-contrast="high"\][^{]*\.(?:tracker-date-step-btn|qada-step-btn|tracker-fasting-box)(?::disabled|\[aria-disabled="true"\])/, /\.tracker-summary-grid\s+\.tracker-fasting-box\{[^}]*cursor\s*:\s*pointer/] },
    { file: "assets/css/settings.css", mustMatch: [/\.settings-alerts-card \.notif-sound-select\{[^}]*--c-control-border/] },
    { file: "assets/css/times.css", mustInclude: [".state-pill--active{background:var(--c-primary);color:var(--c-on-primary)}", ".state-pill--upcoming{background:var(--c-secondary-container);color:var(--c-on-secondary-container)}", "#worshipSections .two-col-grid[data-section-mode]{grid-template-columns:minmax(0,1fr)}", "#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top{flex-wrap:nowrap}", "#worshipSections .two-col-grid[data-section-mode] > .w-card-wrap .w-card-top > :first-child{flex:1 1 auto;min-width:0}"], mustMatch: [/html\[data-contrast="high"\]\s*:where\([^)]*\.state-pill[^)]*\)/] },
    { file: "assets/css/calendar.css", mustInclude: [".cat-item:not(.is-zero):not(:disabled)"], mustMatch: [/html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\{[^}]*opacity:\s*1[^}]*background:\s*var\(--c-sc-high\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*border-color:\s*transparent[^}]*box-shadow:\s*none/, /html\[data-contrast="high"\]\s+:where\(\.cat-item\.is-zero\s*,\s*\.cat-item:disabled\):not\(:focus-visible\)\{[^}]*outline:\s*2px\s+dashed\s+var\(--hc-border-c\)[^}]*outline-offset:\s*-2px/, /html\[data-contrast="high"\]\s+\.cat-item\.is-zero\s+\.cat-count\s*,\s*html\[data-contrast="high"\]\s+\.cat-item:disabled\s+\.cat-count\{[^}]*background:\s*var\(--c-sc-lowest\)[^}]*color:\s*var\(--c-on-surface-variant\)[^}]*box-shadow:\s*inset\s+0\s+0\s+0\s+1px\s+var\(--hc-border-c\)/] },
    { file: "assets/css/overlays.css", mustInclude: [".status-popover{inset-inline-end:0;inset-inline-start:auto;transform-origin:top left;width:min(268px,calc(100vw - 24px))", ".notif-popover{width:min(312px,calc(100vw - 24px))", '.tasbih-dropdown-item[aria-current="true"]', '.imsakiyah-table tbody tr.is-today,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today{background:var(--c-primary-container);', '.imsakiyah-table tbody tr.is-today td.imsakiyah-day-cell,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today td.imsakiyah-day-cell{background:var(--c-primary-container);', ".imsakiyah-table thead,.imsakiyah-table tbody{display:block}", ".imsakiyah-table thead tr,.imsakiyah-table tbody tr{display:grid;grid-template-columns:20% 16% repeat(5,10%) 14%}", ".imsakiyah-table tbody tr{content-visibility:auto;contain-intrinsic-size:auto 38px}"], mustMatch: [/\.imsakiyah-table\{[^}]*display:block/, /\.imsakiyah-table thead\{position:sticky;top:0;/, /\.imsakiyah-table thead th:first-child\{position:sticky;inset-inline-start:0;/, /\.imsakiyah-day-cell\{position:sticky;inset-inline-start:0;/], mustExclude: [".tasbih-dropdown-item[aria-selected"] },
    { file: "assets/css/aml.css", mustInclude: [".reader-sources-body .prov-box .dlg-state"] },
    { file: "assets/js/theme-boot.js", mustMatch: [/matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/, /setAttribute\(\s*["']data-contrast["']\s*,\s*["']high["']\s*\)/] },
    { file: "assets/js/core-app.js", mustInclude: ["syncDisclosureTrigger", "opts.announce !== false", "announceStatus(announceMsg,"], mustMatch: [/matchMedia\??\.\(\s*["']\(prefers-contrast:\s*more\)["']\s*\)/, /contrastMQ\?\.matches\s*\?\s*["']high["']/, /contrastMQ\?\.addEventListener\)\s*contrastMQ\.addEventListener\(\s*["']change["'][\s\S]*?applyContrast\(null,\s*false\)/] },
    { file: "assets/js/state.js", mustInclude: ["export function syncBoundStepperFocus(", "export function syncDisclosureTrigger(", '$("#a11yAlert") || $("#a11yStatus")', "export function transitionContainerSafely(", "export function buildEmptyStateNode(", "export function syncDeedCompletionStatus(", 'btn.removeAttribute("aria-label")', "sr-only deed-done-sr", '" — مكتمل"'] },
    { file: "assets/js/collections-prefs.js", mustInclude: ["syncBoundStepperFocus(", "fallbackEl: range"] },
    { file: "assets/js/imsakiyah-modal.js", mustInclude: ["syncBoundStepperFocus(", "focusElementSafely"], mustMatch: [/if\s*\(resetDisabled\)[\s\S]*?focusElementSafely\(target\)[\s\S]*?resetBtn\.disabled\s*=\s*resetDisabled/] },
    { file: "assets/js/notif-ui.js", mustInclude: ["syncDisclosureTrigger", 'Notification.permission === "granted"'], mustExclude: ['if (hasNotificationApi && Notification.permission === "default") return false;\n  return true;'] },
    { file: "assets/js/tasbih-modal.js", mustInclude: ["syncDisclosureTrigger", '"#tasbihFab", "#readerTasbihFab"', "function syncTasbihSubModalTrigger(", 'id="tasbihPresetMenu" role="region" aria-label="صيغ التسبيح"', 'aria-current="true"', 'e.key === "ArrowLeft" || e.key === "ArrowRight"', 'document.addEventListener("focusin",', '"aria-current": isActive ? "step" : null', 'pill.setAttribute("aria-current", "step")', 'pill.removeAttribute("aria-current")'], mustExclude: ['id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-controls="tasbihCustomModalRoot"', 'id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-controls="tasbihResetModalRoot"', 'role="listbox"', 'aria-haspopup="listbox"', 'role="option"'], mustNotMatch: [/else if\s*\(e\.key\s*===\s*["']Tab["']\)/] },
    { file: "assets/js/pages/library.js", mustInclude: ["function restoreLibraryFocusAfterRemoval(", 'firstNewCard.querySelector("button.lib-card")', 'fallbackFocusTarget: () => $("#libraryQuickAddBtn") || $("#librarySearchInput")', 'fallbackFocusTarget: () => $("#libraryRenameColBtn") || $("#libraryQuickAddBtn")', 'fallbackFocusTarget: () => $("#libraryCollectionBar")?.querySelector?.(\'.chip[data-col-id="all"]\') || null'] },
    { file: "assets/js/pages/calendar.js", mustMatch: [/document\.addEventListener\("focusin",\s*e\s*=>\s*\{[\s\S]*?getSearchAccordionElements\("cats"\)[\s\S]*?setSearchCatsDropdownOpen\(false\)/] },
    { file: "assets/js/pages/tracker.js", mustInclude: ["syncBoundStepperFocus(", 'aria-valuetext="${prog.percent}%"', 'track.setAttribute("aria-valuetext", `${prog.percent}%`)', "`${fastedCount} صيام، يوم عذر شرعي`", "`${fastedCount} صيام، تم تسجيل صيام هذا اليوم، اضغط للإلغاء`", "`${fastedCount} صيام، اضغط لتسجيل صيام هذا اليوم`", '<span class="tracker-prayer-name">${shortLabel}</span>${timeStr ? ` <span class="tracker-prayer-time">${timeStr}</span>` : ""}', 'fallbackFocusTarget: () => $("#qadaImportBtn")', 'return (undoBtn && !undoBtn.disabled ? undoBtn : null) || $("#qadaTabManual") || $("#trackerQadaResetAskBtn");'], mustMatch: [/btn\.lastChild[\s\S]{0,400}document\.createTextNode\(\s*["'] ["']\s*\)[\s\S]{0,400}span\.className\s*=\s*["']tracker-prayer-time["']/, /timeEl\.previousSibling[\s\S]{0,400}timeEl\.remove\(\)/] },
    { file: "assets/js/pages/aml.js", mustInclude: ["function refreshActiveReaderOnVisible(", "refreshActiveReaderOnVisible(", "syncDisclosureTrigger", 'provBox.setAttribute("aria-busy", "true")', 'role="status" aria-live="polite"', "جارٍ تحميل المصادر والتخريج...", 'announceStatus("تم تحميل المصادر والتخريج")', 'role="alert"', 'id="readerSourcesRetryBtn"', "إعادة المحاولة", 'const guideBtnAriaLabel = "الإرشادات، التحضير والأداء";', 'guideBtn.setAttribute("aria-label", guideBtnAriaLabel);'], mustExclude: ["loadProvenancePopoverModule()\n            .then("], mustNotMatch: [/loadProvenancePopoverModule\(\)[\s\S]{0,400}\.catch\(\(\)\s*=>\s*\{\}\)/] },
    { file: "assets/js/pages/settings.js", mustInclude: ["const settingsBtnAriaLabel = `الإعدادات، ${returnLabel}`;", 'applyLink($("#settingsBtn"), false, settingsBtnAriaLabel);', 'applyLink($("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]"), true, returnLabel);', 'fallbackFocusTarget: () => $("#offlinePackDownloadBtn") || $("#offlineLibraryCard")'] },
    { file: "assets/js/pages/times.js", mustInclude: ['refs.bigCard.setAttribute("aria-label",', 'refs.bigCard.setAttribute("data-sk-label", "1")', 'refs.bigCard.removeAttribute("aria-label")', 'refs.bigCard.removeAttribute("data-sk-label")', 'refs.miniBtn.setAttribute("aria-label",', 'refs.miniBtn.setAttribute("data-sk-label", "1")', 'refs.miniBtn.removeAttribute("aria-label")', 'refs.miniBtn.removeAttribute("data-sk-label")', "transitionContainerSafely(", 'heading.className = "anytime-shelf-heading"', 'refs.card.setAttribute("aria-current", "time")', 'refs.card.removeAttribute("aria-current")', "wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode }", "StateMod.syncDeedCompletionStatus(", '<span class="sr-only w-drawer-toggle-sr"></span>', 'drawerSrEl: $(".w-drawer-toggle-sr", toggleBtn)'], mustExclude: ['emptyLi.setAttribute("role", "status")', 'emptyEl.setAttribute("role", "status")', '<div class="anytime-shelf-title">', '<div class="anytime-shelf-sub">'], mustNotMatch: [/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/, /"aria-label"\s*:\s*dDone\s*\?/] },
    { file: "assets/js/pages/times-interactions.js", mustInclude: ["buildEmptyStateNode(", "meta?.mode", "meta?.sectionMode", "buildCardFootHtml(cardMode, sectionMode, dateKey, itemId, totalSteps, prog)", "StateMod.syncDeedCompletionStatus("], mustExclude: ['emptyLi.setAttribute("role", "status")', 'emptyEl.setAttribute("role", "status")'], mustNotMatch: [/setAttribute\(\s*["']aria-label["']\s*,\s*`[^`]*— مكتمل/] },
    { file: "assets/js/skeleton-boot.js", mustInclude: ['closest?.("button[data-sk-label]")', 'btn.querySelector("[data-sk]")', 'btn.removeAttribute("aria-label")', 'btn.removeAttribute("data-sk-label")'] },
    { file: "assets/js/location-ip.js", mustInclude: ["announceStatus("] },
    { file: "assets/js/imsakiyah-modal.js", mustInclude: ["transitionContainerSafely(", '<table class="imsakiyah-table" id="imsakiyahTable" role="table"', '<thead role="rowgroup">', '<tr role="row">', '<tbody role="rowgroup"></tbody>', 'el("td", { class: "imsakiyah-day-cell", role: "cell" }', 'el("td", { role: "cell" }, vals[0])', 'el("td", { class: "imsakiyah-time-cell", role: "cell" }, v)', "function nextGregorianCivilDate(", "const firstCivil = TzDate.getCivilDate(firstZonedNoon, timeZone);", "function scheduleMonthlyTimetablePrecompute(", "function cancelMonthlyTimetablePrecompute(", "requestIdleCallback(runStep", "setTimeout(runStep", "cancelIdleCallback(precomputeHandle)", "clearTimeout(precomputeHandle)", "showModal(triggerEl, { sheet: true, onClose: cancelMonthlyTimetablePrecompute })"], mustExclude: ["TzDate.getCivilDate(dayDate, timeZone)"], mustMatch: [/el\("tr",\s*\{\s*role:\s*"row",/, /function clearMonthlyTimetableCache\(\)\s*\{\s*cancelMonthlyTimetablePrecompute\(\);/] },
    { file: "settings.html", mustInclude: ['class="settings-font-preview arabic-box" role="region"', 'class="settings-ui-preview" role="region"'], mustMatch: [/id="settingsBtn"[^>]*aria-label="الإعدادات،\s*العودة إلى أوقات"/] },
    { file: "tracker.html", mustInclude: ['id="trackerHistoryGrid" role="group"'], mustMatch: [/id="trackerFastingBox"[^>]*aria-label="0 صيام،\s*اضغط لتسجيل صيام هذا اليوم"/] },
    { file: "aml.html", mustMatch: [/id="readerGuideBtn"[^>]*aria-label="الإرشادات،\s*التحضير والأداء"/] },
    { file: "index.html", mustInclude: ['<div id="dailyUntimedWrap" class="daily-untimed-wrap">', 'data-static-shell="1"', '<h2 class="anytime-shelf-heading"><button type="button" class="anytime-shelf-toggle sl focus-inset" id="anytimeShelfToggle"'], mustExclude: ['<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden', '<div class="anytime-shelf-title">', '<div class="anytime-shelf-sub">'] }
  ]);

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

  // === PART 2: Zero-Shift High-Contrast Borders ===
  const coreJs = readText("assets/js/core-app.js");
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
  const hcDisabledIdx = calendarCss.indexOf('html[data-contrast="high"] .cat-item.is-zero');
  const forcedColorsIdx = calendarCss.indexOf("@media (forced-colors:active)");
  assert(hcDisabledIdx !== -1 && forcedColorsIdx > hcDisabledIdx && /@media\s*\(forced-colors:active\)[\s\S]*GrayText[\s\S]*outline:\s*none/.test(calendarCss), "assets/css/calendar.css must place @media (forced-colors:active) disabled rules (GrayText, outline:none) after html[data-contrast=\"high\"] rules");
  const baseHcDisabledIdx = baseCss.indexOf('html[data-contrast="high"] :is(.btn,.typo-step-btn,.icon-btn,.acc-check,.tracker-date-step-btn,.qada-step-btn,.tracker-fasting-box):is(:disabled,[aria-disabled="true"])');
  const baseForcedColorsIdx = baseCss.indexOf("@media (forced-colors:active)");
  assert(baseHcDisabledIdx !== -1 && baseForcedColorsIdx > baseHcDisabledIdx && /@media\s*\(forced-colors:active\)[\s\S]*:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\)\{[^}]*opacity:\s*1[^}]*color:\s*GrayText[^}]*border-color:\s*GrayText[^}]*box-shadow:\s*none[\s\S]*:is\(\.btn,\.typo-step-btn,\.icon-btn,\.acc-check,\.tracker-date-step-btn,\.qada-step-btn,\.tracker-fasting-box\):is\(:disabled,\[aria-disabled="true"\]\):not\(:focus-visible\)\{[^}]*outline:\s*none/.test(baseCss), "assets/css/base.css must place @media (forced-colors:active) disabled overrides (opacity:1, GrayText, box-shadow:none, outline:none) after html[data-contrast=\"high\"] rules");

  // === PART 3: WCAG 2.2 Structural, Focus, ARIA & Popover Checks ===
  const sharedShellJs = readText("assets/js/state.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
  const indexHtml = readText("index.html");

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

  const mobileStatusPopoverRule = (overlaysCss.match(/@media\s*\(max-width\s*:\s*639px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "").match(/\.status-popover\s*\{([^}]*)\}/)?.[1] || "";
  assert(Boolean(mobileStatusPopoverRule) && ["inset-inline:12px", "width:auto", "max-width:none", "transform-origin:top center"].every(d => mobileStatusPopoverRule.includes(d)) && !mobileStatusPopoverRule.includes("max-width:320px") && !mobileStatusPopoverRule.includes("margin-inline:auto"), "assets/css/overlays.css @media (max-width:639px) .status-popover must use inset-inline:12px/width:auto/max-width:none/transform-origin:top center without 320px cap");

  const focusinBody = coreJs.match(/document\.addEventListener\("focusin",\s*e\s*=>\s*\{([\s\S]*?)\}\);/)?.[1] || "";
  assert(focusinBody.includes("!HEADER_POPOVERS.some(p => e.target?.closest?.(p.wrap))") && focusinBody.includes("closeHeaderPopovers()") && !focusinBody.includes(".focus("), "assets/js/core-app.js focusin listener must call closeHeaderPopovers() when focus leaves HEADER_POPOVERS without moving focus back to #notifBtn");

  const hpStart = coreJs.indexOf("const HEADER_POPOVERS =");
  const hpEnd = coreJs.indexOf("function showPrayerNotification(", hpStart);
  assert(hpStart >= 0 && hpEnd > hpStart, "assets/js/core-app.js must contain HEADER_POPOVERS block before showPrayerNotification");
  if (hpStart >= 0 && hpEnd > hpStart) {
    const listeners = new Map();
    let notifBtnFocusCount = 0, lastSync = null;
    const notifPanel = { id: "notifPopover", hidden: false };
    const notifBtn = { id: "notifBtn", focus() { notifBtnFocusCount++; } };
    runInVmSandbox(coreJs.slice(hpStart, hpEnd), {
      document: { addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); } },
      window: { Notification: { permission: "granted" } }, Notification: { permission: "granted" },
      state: { alertPrefs: { enabled: true } }, normalizeAlertPrefs: p => p || { enabled: true },
      syncDisclosureTrigger: (el, opts) => { lastSync = { el, opts }; }, runWithOverlaysCss: fn => fn(),
      $: sel => (sel === "#notifPopover" ? notifPanel : sel === "#notifBtn" ? notifBtn : null)
    }, { filename: "assets/js/core-app.js#header-popovers" });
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
    dispatch("focusin", { closest: () => null });
    assert(notifPanel.hidden === true && notifBtnFocusCount === 0, "focusin on outside control must close #notifPopover immediately without refocusing #notifBtn");
  }

  const overlaysFcBlock = overlaysCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(overlaysCss.lastIndexOf('html[data-contrast="high"]') !== -1 && overlaysCss.indexOf("@media (forced-colors:active)") > overlaysCss.lastIndexOf('html[data-contrast="high"]') && Boolean(overlaysFcBlock), 'assets/css/overlays.css must define @media (forced-colors:active) after html[data-contrast="high"] rules');
  for (const token of [
    ".tasbih-ring{forced-color-adjust:none}", ".tasbih-ring-track{stroke:var(--fc-track-border);stroke-width:2;stroke-dasharray:4 4}",
    ".tasbih-ring-fill{stroke:var(--fc-active-bg);stroke-width:6}", ".tasbih-stage-pill{background:Canvas;border:1px dashed var(--fc-track-border)}",
    ".tasbih-stage-pill.done{border:2px solid var(--fc-track-border)}", '.tasbih-stage-pill.done .tasbih-stage-num::before{content:"✓ " / ""}',
    '.tasbih-stage-pill[aria-current="step"]{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border);font-weight:700}',
    ".qibla-compass-svg{forced-color-adjust:none}", ".qibla-ring-outer{fill:Canvas;stroke:var(--fc-track-border)}",
    ".qibla-bearing-ray{stroke:var(--fc-active-bg)}", ".qibla-align-pill{background:Canvas;color:CanvasText;border:1px solid var(--fc-track-border)}",
    ".qibla-align-pill.is-aligned{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg);border:2px solid var(--fc-active-border)}",
    '.imsakiyah-legend-swatch.is-obligatory,html[data-theme="dark"] .imsakiyah-legend-swatch.is-obligatory{forced-color-adjust:none;background:var(--fc-active-bg);border:1px solid var(--fc-track-border);box-shadow:none}',
    '.imsakiyah-legend-swatch.is-recommended,html[data-theme="dark"] .imsakiyah-legend-swatch.is-recommended{forced-color-adjust:none;background:Canvas;border:1px dashed var(--fc-track-border);border-inline-start:4px double var(--fc-track-border);box-shadow:none}',
    "tr.is-fasting-obligatory td.imsakiyah-day-cell", "border-inline-start:4px solid var(--fc-active-bg)",
    "tr.is-fasting-recommended td.imsakiyah-day-cell", "border-inline-start:4px double var(--fc-track-border)",
    'tr.is-today,html[data-theme="dark"] .imsakiyah-table tbody tr.is-today{forced-color-adjust:none;background:var(--fc-active-bg);color:var(--fc-active-fg)}',
    ".imsakiyah-today-badge{forced-color-adjust:none;background:var(--fc-active-fg);color:var(--fc-active-bg)", ".imsakiyah-fast-cue{color:var(--fc-active-fg)}"
  ]) {
    assert(overlaysFcBlock.includes(token), `assets/css/overlays.css @media (forced-colors:active) missing a11y rule: ${token}`);
  }
  assert(overlaysFcBlock.indexOf("tr.is-today") > overlaysFcBlock.lastIndexOf("tr.is-fasting-recommended"), "assets/css/overlays.css @media (forced-colors:active) must place tr.is-today rules after fasting row rules");
  const qiblaBearingRayRule = overlaysCss.match(/\.qibla-bearing-ray\{([^}]*)\}/)?.[1] || "";
  assert(qiblaBearingRayRule.includes("stroke:var(--c-primary)") && !qiblaBearingRayRule.includes("color-mix("), "assets/css/overlays.css .qibla-bearing-ray must use solid stroke:var(--c-primary) without translucent color-mix [WCAG 2.2 SC 1.4.11]");
  assert([/\.qibla-ring-outer\{([^}]*)\}/, /\.qibla-tick-med\{([^}]*)\}/, /\.qibla-heading-tail\{([^}]*)\}/].every(re => (overlaysCss.match(re)?.[1] || "").includes("stroke:var(--c-outline)")), "assets/css/overlays.css .qibla-ring-outer, .qibla-tick-med, and .qibla-heading-tail must use stroke:var(--c-outline) [WCAG 2.2 SC 1.4.11]");

  const timesFcBlock = timesCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(timesCss.lastIndexOf('html[data-contrast="high"]') !== -1 && timesCss.indexOf("@media (forced-colors:active)") > timesCss.lastIndexOf('html[data-contrast="high"]') && Boolean(timesFcBlock), 'assets/css/times.css must define @media (forced-colors:active) after html[data-contrast="high"] rules');
  assert(timesFcBlock.includes(".state-pill{border:1px solid var(--fc-track-border)}"), "assets/css/times.css @media (forced-colors:active) missing required .state-pill rule");

  const trackerFcBlock = trackerCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(trackerCss.lastIndexOf('html[data-contrast="high"]') !== -1 && trackerCss.indexOf("@media (forced-colors:active)") > trackerCss.lastIndexOf('html[data-contrast="high"]') && Boolean(trackerFcBlock), 'assets/css/tracker.css must define @media (forced-colors:active) after html[data-contrast="high"] rules');
  for (const token of [
    ".history-dot{forced-color-adjust:none;background:Canvas;border:1px solid var(--fc-track-border)}",
    "forced-color-adjust:none;background:var(--fc-active-bg);border:1px solid var(--fc-active-bg)",
    ".history-cell.is-complete{border:2px solid var(--fc-active-bg)}",
    '.history-cell[aria-pressed="true"] .history-dot{background:transparent;border-color:var(--fc-active-fg)}',
    '.history-cell[aria-pressed="true"] .history-dot.on'
  ]) {
    assert(trackerFcBlock.includes(token), `assets/css/tracker.css @media (forced-colors:active) missing Tracker rule: ${token}`);
  }

  const bigClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="bigClockCard"[^>]*>/);
  const miniClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="miniClockBtn"[^>]*>/);
  const bigClockAria = bigClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  const miniClockAria = miniClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  assert(Boolean(bigClockBtnMatch) && bigClockAria.length > 0 && bigClockBtnMatch[0].includes('data-sk-label="1"'), "index.html #bigClockCard must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer");
  assert(Boolean(miniClockBtnMatch) && miniClockAria.length > 0 && miniClockBtnMatch[0].includes('data-sk-label="1"'), "index.html #miniClockBtn must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer");
  assert(bigClockAria !== miniClockAria, "index.html #bigClockCard and #miniClockBtn must use distinct shimmer aria-label values");

  const unresolvedBlockSrc = (timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/)?.[0] || "").match(/if\s*\(!hasResolvedLocation\(\)\)\s*\{([\s\S]*?)\n\s*return;\n\s*\}/)?.[1] || "";
  assert(Boolean(unresolvedBlockSrc) && unresolvedBlockSrc.includes('$("#dailyUntimedWrap")') && /if\s*\(state\.locationStatus\s*===\s*"resolving"\)[\s\S]*?untimedWrap\.hidden\s*=\s*false/.test(unresolvedBlockSrc) && /\}\s*else\s*\{[\s\S]*?untimedWrap\.hidden\s*=\s*true[\s\S]*?renderWorshipLocationEmpty\(container\)/.test(unresolvedBlockSrc) && !unresolvedBlockSrc.includes("untimedWrap.innerHTML"), "assets/js/pages/times.js renderWorshipTimes() must unhide #dailyUntimedWrap when resolving and hide it without clearing innerHTML in the unresolved else branch");
  const renderLocEmptySrc = timesInteractionsJs.match(/export function renderWorshipLocationEmpty\([\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(renderLocEmptySrc) && renderLocEmptySrc.includes('$("#dailyUntimedWrap")') && renderLocEmptySrc.includes("untimedWrap.hidden = true") && !renderLocEmptySrc.includes("untimedWrap.innerHTML"), "assets/js/pages/times-interactions.js renderWorshipLocationEmpty() must hide #dailyUntimedWrap without clearing its static shell innerHTML");
  const buildFootSrc = timesJs.match(/function buildCardFootHtml\([\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(buildFootSrc) && ['stMode === "ended"', '<span class="state-pill">منتهٍ</span>', 'stMode === "active" && sectionMode !== "active"', '<span class="state-pill state-pill--active">نشط الآن</span>', 'stMode === "upcoming" && sectionMode !== "upcoming"', '<span class="state-pill state-pill--upcoming">قادم</span>'].every(s => buildFootSrc.includes(s)), "assets/js/pages/times.js buildCardFootHtml must emit ended, active, and upcoming .state-pill markup");
  const syncShelfFnSrc = sharedShellJs.match(/export function syncShelfDeedButtonsCompletion\([\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(syncShelfFnSrc) && syncShelfFnSrc.includes("syncDeedCompletionStatus(btn, dDone)") && !syncShelfFnSrc.includes('setAttribute("aria-label"'), "assets/js/shared-shell.js syncShelfDeedButtonsCompletion must delegate to syncDeedCompletionStatus without setting aria-label");
  const syncDrawerFnSrc = timesJs.match(/function syncDrawerToggleSummary\([\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(syncDrawerFnSrc) && syncDrawerFnSrc.includes('removeAttribute("aria-label")') && syncDrawerFnSrc.includes("refs.drawerSrEl.textContent") && !syncDrawerFnSrc.includes('setAttribute("aria-label"') && !syncDrawerFnSrc.includes("من ${attachedDeeds.length} مكتمل"), "assets/js/pages/times.js syncDrawerToggleSummary must update refs.drawerSrEl.textContent without aria-label overrides");

  const floatingIdsMatch = sharedShellJs.match(/const FLOATING_OBSTACLE_IDS\s*=\s*\[([^\]]+)\]/);
  const ignoredContainersMatch = sharedShellJs.match(/const IGNORED_FOCUS_CONTAINERS\s*=\s*["']([^"']+)["']/);
  assert(Boolean(floatingIdsMatch && floatingIdsMatch[1].includes('"adhanBanner"')) && Boolean(ignoredContainersMatch && ignoredContainersMatch[1].includes("#adhanBanner")), "assets/js/shared-shell.js must register adhanBanner in FLOATING_OBSTACLE_IDS and #adhanBanner in IGNORED_FOCUS_CONTAINERS");

  const obsConstStart = sharedShellJs.indexOf("const BOTTOM_NAV_DOCK_MAX_WIDTH =");
  const obsConstEnd = sharedShellJs.indexOf("const FOCUS_NAV_KEYS =", obsConstStart);
  const obsHelpersStart = sharedShellJs.indexOf("function getComputedStyleSafe(");
  const obsHelpersEnd = sharedShellJs.indexOf("function measureRenderedHeight(", obsHelpersStart);
  const obsFnStart = sharedShellJs.indexOf("function isFloatingObstacleVisible(");
  const obsFnEnd = sharedShellJs.indexOf("function scrollWindowVertical(", obsFnStart);
  assert(obsConstStart >= 0 && obsConstEnd > obsConstStart && obsHelpersStart >= 0 && obsHelpersEnd > obsHelpersStart && obsFnStart >= 0 && obsFnEnd > obsFnStart, "assets/js/shared-shell.js must contain obstacle bounds helpers for VM verification");
  if (obsConstStart >= 0 && obsConstEnd > obsConstStart && obsHelpersStart >= 0 && obsHelpersEnd > obsHelpersStart && obsFnStart >= 0 && obsFnEnd > obsFnStart) {
    const adhanBannerEl = { id: "adhanBanner", hidden: false, getBoundingClientRect: () => ({ top: 680, bottom: 750, left: 12, right: 378, width: 366, height: 70 }) };
    const bottomNavEl = { id: "bottomNav", hidden: false, getBoundingClientRect: () => ({ top: 780, bottom: 844, left: 0, right: 390, width: 390, height: 64 }) };
    const vmWindow = { innerWidth: 390, innerHeight: 844, visualViewport: { height: 844 }, getComputedStyle: el => (el && !el.hidden ? { display: "flex", visibility: "visible", pointerEvents: "auto", opacity: "1" } : { display: "none", visibility: "hidden", pointerEvents: "none", opacity: "0" }) };
    const { result: getBounds } = runInVmSandbox(
      `${sharedShellJs.slice(obsConstStart, obsConstEnd)}\n${sharedShellJs.slice(obsHelpersStart, obsHelpersEnd)}\n${sharedShellJs.slice(obsFnStart, obsFnEnd)}\ngetObstacleBounds;`,
      { window: vmWindow, document: { getElementById: id => (id === "adhanBanner" ? adhanBannerEl : id === "bottomNav" ? bottomNavEl : null) }, isNodeInsideContainer: (container, node) => container === node },
      { filename: "assets/js/state.js#obstacle-bounds" }
    );
    assert(getBounds({ top: 700, bottom: 744, left: 20, right: 370 }).bottomBound === 680, "getObstacleBounds() must lower bottomBound to #adhanBanner top (680) when visible on mobile");
    adhanBannerEl.hidden = true;
    assert(getBounds({ top: 700, bottom: 744, left: 20, right: 370 }).bottomBound === 780, "getObstacleBounds() must ignore #adhanBanner when hidden and keep bottomBound at #bottomNav top (780)");
    adhanBannerEl.hidden = false;
    vmWindow.innerWidth = 1280;
    assert(getBounds({ top: 700, bottom: 744, left: 100, right: 300 }).bottomBound === 680, "getObstacleBounds() must lower bottomBound to #adhanBanner top (680) on desktop when horizontally overlapping");
    assert(getBounds({ top: 700, bottom: 744, left: 500, right: 700 }).bottomBound === 844, "getObstacleBounds() must not lower bottomBound on desktop when horizontally clear of #adhanBanner");
  }

  const overlaysPrintBlock = overlaysCss.match(/@media print\{([\s\S]*?)\n\}/)?.[1] || "";
  assert(Boolean(overlaysPrintBlock) && /\.imsakiyah-table\{[^}]*display:table!important/.test(overlaysPrintBlock) && overlaysPrintBlock.includes(".imsakiyah-table thead{display:table-header-group!important;position:static!important}") && /\.imsakiyah-table tbody\{[^}]*display:table-row-group!important/.test(overlaysPrintBlock) && overlaysPrintBlock.includes(".imsakiyah-table thead tr,.imsakiyah-table tbody tr{display:table-row!important}") && overlaysPrintBlock.includes(".imsakiyah-table thead th,.imsakiyah-table tbody td{display:table-cell!important}") && /\.imsakiyah-table tbody tr\{[^}]*content-visibility:visible!important/.test(overlaysPrintBlock), "assets/css/overlays.css @media print must restore table, table-header-group, table-row-group, table-row, table-cell, and content-visibility:visible for .imsakiyah-table");
  const headerColCount = (imsakiyahJs.match(/<th scope="col" role="columnheader">/g) || []).length;
  assert(headerColCount === 8, `assets/js/imsakiyah-modal.js must declare 8 columnheader cells (found ${headerColCount})`);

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

  // Modal focus restoration contract (WCAG 2.2 SC 2.4.3)
  const modalStart = coreJs.indexOf("let modalTriggerEl = null;");
  const modalEnd = coreJs.indexOf('if ($("#modalRoot")) ensureModalDomReady();', modalStart);
  assert(modalStart >= 0 && modalEnd > modalStart, "assets/js/core-app.js must contain modal lifecycle block for VM focus restoration verification");
  if (modalStart >= 0 && modalEnd > modalStart) {
    let activeEl = null;
    const mkBtn = (id, { connected = true, hidden = false, disabled = false } = {}) => {
      const btn = {
        id,
        isConnected: connected,
        hidden,
        disabled,
        inert: false,
        classList: { toggle() {}, remove() {}, add() {} },
        addEventListener() {},
        focus() { activeEl = btn; }
      };
      return btn;
    };
    const modalRoot = {
      id: "modalRoot",
      hidden: true,
      classList: { toggle() {}, remove() {}, add() {} },
      addEventListener() {}
    };
    const dlgTitle = { textContent: "" };
    const dlgBody = { innerHTML: "", classList: { remove() {} }, querySelector: () => null };
    const mainContent = mkBtn("mainContent");
    const byId = new Map();
    const selectors = new Map([
      ["#modalRoot", modalRoot],
      ["#dlgTitle", dlgTitle],
      ["#dlgBody", dlgBody],
      ["#mainContent", mainContent]
    ]);
    const modalVm = runInVmSandbox(
      `${coreJs.slice(modalStart, modalEnd)}\n({ showModal, closeModal, openConfirmModal });`,
      {
        document: {
          get activeElement() { return activeEl; },
          getElementById: id => byId.get(id) || null
        },
        $: sel => selectors.get(sel) || null,
        state: { activeModal: null, calcDialogOpen: false },
        sharedRefs: { modalRequestToken: 0, modalAbortController: null },
        lazyHooks: {},
        closeHeaderPopovers() {},
        dismissToast() {},
        ensureModalRoot: () => modalRoot,
        bindDialogBackdropDismiss() {},
        toggleDlgSourcePopover() {},
        closeDlgSourcePopover() {},
        runWithOverlaysCss: fn => fn(),
        openNativeDialog: r => { if (r) r.hidden = false; },
        closeNativeDialog: r => { if (r) r.hidden = true; },
        scheduleElementFocus: () => () => {},
        cancelPendingNominatimSearch() {},
        resetCalcHubGuard() {},
        clearCalcSettingsDraft() {},
        stopQiblaCompass() {},
        escapeHtml: s => String(s ?? ""),
        announceStatus() {},
        focusElementSafely: el => {
          if (!el || el.isConnected === false || el.hidden || el.disabled || el.inert || typeof el.focus !== "function") return false;
          el.focus();
          return true;
        }
      },
      { filename: "assets/js/core-app.js#modal-focus-restoration" }
    ).result;

    // 1. Detached trigger re-resolves by ID
    const staleEmptyBtn = mkBtn("libraryEmptyAddDeedsBtn");
    const rerenderedEmptyBtn = mkBtn("libraryEmptyAddDeedsBtn");
    byId.set("libraryEmptyAddDeedsBtn", rerenderedEmptyBtn);
    activeEl = null;
    modalVm.showModal(staleEmptyBtn);
    staleEmptyBtn.isConnected = false;
    modalVm.closeModal({ fromEscape: true });
    assert(activeEl === rerenderedEmptyBtn, "closeModal() must re-resolve detached trigger by ID when a replacement node with the same id is connected");

    // 2. Open-time fallbackFocusTarget runs after onClose when trigger and ID are gone
    const quickAddBtn = mkBtn("libraryQuickAddBtn", { hidden: true });
    const ephemeralTrigger = mkBtn("librarySearchPickerBtn");
    byId.set("librarySearchPickerBtn", ephemeralTrigger);
    activeEl = null;
    modalVm.showModal(ephemeralTrigger, {
      onClose: () => {
        ephemeralTrigger.isConnected = false;
        byId.delete("librarySearchPickerBtn");
        quickAddBtn.hidden = false;
      },
      fallbackFocusTarget: () => quickAddBtn
    });
    modalVm.closeModal({ fromEscape: true });
    assert(activeEl === quickAddBtn, "closeModal() must invoke open-time fallbackFocusTarget after onClose when trigger and its ID are absent");

    // 3. openConfirmModal forwards fallbackFocusTarget and close-time override takes precedence
    const confirmTrigger = mkBtn("offlinePackClearBtn");
    const openFallbackBtn = mkBtn("offlinePackDownloadBtn");
    const closeOverrideBtn = mkBtn("customCloseTarget");
    activeEl = null;
    modalVm.openConfirmModal({ triggerEl: confirmTrigger, fallbackFocusTarget: () => openFallbackBtn });
    confirmTrigger.isConnected = false;
    modalVm.closeModal({ fallbackFocusTarget: () => closeOverrideBtn });
    assert(activeEl === closeOverrideBtn, "closeModal() close-time fallbackFocusTarget override must take precedence over open-time fallback");

    activeEl = null;
    modalVm.openConfirmModal({ triggerEl: confirmTrigger, fallbackFocusTarget: () => openFallbackBtn });
    modalVm.closeModal();
    assert(activeEl === openFallbackBtn, "openConfirmModal() must forward open-time fallbackFocusTarget to showModal() for Escape/Cancel/Confirm dismissals");

    // 4. Main landmark fallback & no state leak from previous modal
    const vanishedTrigger = mkBtn("vanishedBtn");
    activeEl = null;
    modalVm.showModal(vanishedTrigger);
    vanishedTrigger.isConnected = false;
    modalVm.closeModal();
    assert(activeEl === mainContent, "closeModal() must fall back to #mainContent (and not leak prior modal fallbacks) when trigger and custom fallbacks are absent");

    // 5. restoreFocus: false skips focus restoration
    const intactTrigger = mkBtn("intactBtn");
    activeEl = null;
    modalVm.showModal(intactTrigger, { fallbackFocusTarget: () => quickAddBtn });
    modalVm.closeModal({ restoreFocus: false });
    assert(activeEl === null, "closeModal({ restoreFocus: false }) must skip focus restoration");
  }

  return {
    name: "a11y",
    ok: errors.length === 0,
    errors,
    summary: `WCAG 2.2 verified (${checkedRatios.join(", ")}, ${scannedFormRules} form rules, ${checkedBorderDecls} HC border decls across ${HC_SCANNED_CSS_FILES.length} CSS, ${HTML_PAGES.length} HTML & ${jsFiles.length} JS files)`
  };
}

await runCli(import.meta.url, validateA11y);
