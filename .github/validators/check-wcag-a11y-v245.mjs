/**
 * Zero-dependency static validator for WCAG 2.2 accessibility fixes (v245):
 *  1. Forced-colors progress bars, active tabs, pressed toggles, and checked controls in assets/css/base.css (SC 1.4.11).
 *  2. Shared bound stepper focus handoff (syncBoundStepperFocus) and stateful reader visibility refresh (refreshActiveReaderOnVisible) (SC 2.4.3).
 *  3. Centralized disclosure ARIA sync (syncDisclosureTrigger), static generic-div aria-label check, and dangling static aria-controls check (SC 4.1.2).
 *  4. Accessible loading status, completion announcement, and error retry on deferred sources accordion (SC 4.1.3).
 *  5. Static and dynamic Label-in-Name parity across interactive controls on all 6 pages (SC 2.5.3 / F96).
 *  6. Mobile .status-popover full-width inset (SC 2.5.8) and HEADER_POPOVERS outside focusin dismissal (SC 2.4.11).
 */
import vm from "node:vm";
import { HTML_PAGES, runCli, readText, walkFiles, createAssert } from "./lib/load-data.mjs";

// Eager shell overlay IDs injected by ensureSharedShell() in assets/js/shared-shell.js
const EAGER_SHELL_IDS = new Set(["notifPopover", "modalRoot"]);

function findGenericDivAriaLabels(src, label) {
  const violations = [];
  const genericRe = /<(div|span)\b([^>]*?)>/gi;
  let m;
  while ((m = genericRe.exec(src)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    if (!/\baria-label\s*=/i.test(attrs)) continue;
    if (/\brole\s*=/i.test(attrs)) continue;
    const snippet = m[0].replace(/\s+/g, " ").slice(0, 120);
    violations.push(`${label}: generic <${tag}> has aria-label without explicit role: ${snippet}`);
  }
  return violations;
}

function findDanglingStaticAriaControls(html, file) {
  const violations = [];
  const declaredIds = new Set();
  const idRe = /\bid\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = idRe.exec(html)) !== null) {
    declaredIds.add(m[1]);
  }
  const controlsRe = /\baria-controls\s*=\s*["']([^"']+)["']/gi;
  while ((m = controlsRe.exec(html)) !== null) {
    const ids = m[1].trim().split(/\s+/).filter(Boolean);
    for (const targetId of ids) {
      if (!declaredIds.has(targetId) && !EAGER_SHELL_IDS.has(targetId)) {
        violations.push(`${file}: static aria-controls="${targetId}" references missing ID (not in page or eager shell allowlist)`);
      }
    }
  }
  return violations;
}

function normalizeLabelText(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findStaticLabelInNameViolations(html, file) {
  const violations = [];
  const controlRe = /<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = controlRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const ariaMatch = attrs.match(/\baria-label\s*=\s*["']([^"']+)["']/i);
    if (!ariaMatch) continue;
    const ariaLabel = normalizeLabelText(ariaMatch[1]);
    const visibleText = normalizeLabelText(
      m[3]
        .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
        .replace(/<[^>]+>/g, " ")
    );
    // Skip icon-only or pure-symbol controls (e.g. +, −) per WCAG 2.2 SC 2.5.3 Note 1
    if (!visibleText || !/[\p{L}\p{N}]/u.test(visibleText)) continue;
    if (!ariaLabel.includes(visibleText)) {
      const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
      const target = idMatch ? `#${idMatch[1]}` : `<${tag}>`;
      violations.push(
        `${file}: ${target} aria-label ("${ariaLabel}") omits visible label ("${visibleText}") [WCAG 2.2 SC 2.5.3]`
      );
    }
  }
  return violations;
}

export function validateWcagA11yV245() {
  const { errors, assert } = createAssert();

  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const amlCss = readText("assets/css/aml.css");
  const sharedShellJs = readText("assets/js/shared-shell.js");
  const coreJs = readText("assets/js/core-app.js");
  const notifUiJs = readText("assets/js/notif-ui.js");
  const tasbihJs = readText("assets/js/tasbih-modal.js");
  const collectionsJs = readText("assets/js/collections-prefs.js");
  const hijriJs = readText("assets/js/hijri-modal.js");
  const trackerJs = readText("assets/js/tracker-tasbih.js");
  const readerJs = readText("assets/js/reader.js");
  const amlJs = readText("assets/js/pages/aml.js");
  const settingsJs = readText("assets/js/pages/settings.js");

  // 1. Forced-colors state tokens and rules in base.css (SC 1.4.11)
  const fcMatch = baseCss.match(/@media\s*\(forced-colors\s*:\s*active\)\s*\{([\s\S]*?)\n\}/);
  assert(Boolean(fcMatch), "assets/css/base.css must define @media (forced-colors:active) block");
  const fcBlock = fcMatch ? fcMatch[1] : "";
  for (const token of [
    "--fc-active-bg:Highlight",
    "--fc-active-fg:HighlightText",
    "--fc-active-border:ButtonText",
    "--fc-track-border:CanvasText",
    ".btn,.btn.tonal{border:1px solid ButtonBorder}",
    '[role="progressbar"]',
    "forced-color-adjust:none",
    '[role="tab"][aria-selected="true"]',
    '[aria-pressed="true"]',
    '.acc-check[aria-checked="true"] .step-box',
    '.lib-picker-item[aria-checked="true"]'
  ]) {
    assert(fcBlock.includes(token), `assets/css/base.css @media (forced-colors:active) missing required rule/token: ${token}`);
  }

  // 2. Bound stepper focus handoff & stateful reader visibility refresh (SC 2.4.3)
  assert(sharedShellJs.includes("export function syncBoundStepperFocus("), "shared-shell.js must export syncBoundStepperFocus");
  assert(
    collectionsJs.includes("syncBoundStepperFocus(") && collectionsJs.includes("fallbackEl: range"),
    "collections-prefs.js must adopt syncBoundStepperFocus with #settingsFontRange fallback"
  );
  assert(hijriJs.includes("syncBoundStepperFocus("), "hijri-modal.js must adopt syncBoundStepperFocus");
  assert(trackerJs.includes("syncBoundStepperFocus("), "tracker-tasbih.js must adopt syncBoundStepperFocus");
  assert(
    readerJs.includes("function refreshActiveReaderOnVisible(") &&
    readerJs.includes("refreshActiveReaderOnVisible") &&
    amlJs.includes("refreshActiveReaderOnVisible("),
    "reader.js must export refreshActiveReaderOnVisible and pages/aml.js must call it in onVisible()"
  );

  // 3. Centralized disclosure ARIA sync & static HTML/JS ARIA lint (SC 4.1.2)
  assert(sharedShellJs.includes("export function syncDisclosureTrigger("), "shared-shell.js must export syncDisclosureTrigger");
  assert(
    coreJs.includes("syncDisclosureTrigger") &&
    notifUiJs.includes("syncDisclosureTrigger") &&
    tasbihJs.includes("syncDisclosureTrigger") &&
    readerJs.includes("syncDisclosureTrigger"),
    "core-app.js, notif-ui.js, tasbih-modal.js, and reader.js must adopt syncDisclosureTrigger"
  );
  assert(
    notifUiJs.includes('Notification.permission === "granted"') &&
    !notifUiJs.includes('if (hasNotificationApi && Notification.permission === "default") return false;\n  return true;'),
    "notif-ui.js isNotificationsEnabledForPopover() must require Notification.permission === 'granted'"
  );
  assert(
    tasbihJs.includes('"#tasbihFab", "#readerTasbihFab"'),
    "tasbih-modal.js must sync both #tasbihFab and #readerTasbihFab via syncDisclosureTrigger"
  );
  assert(
    !tasbihJs.includes('id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-controls="tasbihCustomModalRoot"') &&
    !tasbihJs.includes('id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-controls="tasbihResetModalRoot"') &&
    tasbihJs.includes("function syncTasbihSubModalTrigger("),
    "tasbih-modal.js must not hardcode dangling aria-controls on #tasbihAddCustomBtn/#tasbihResetBtn and must sync them dynamically"
  );
  const libraryJs = readText("assets/js/pages/library.js");
  assert(
    libraryJs.includes("function restoreLibraryFocusAfterRemoval(") &&
    libraryJs.includes('firstNewCard.querySelector("button.lib-card")'),
    "library.js must restore focus after item removal and focus button.lib-card on Load More"
  );

  // Scan all 6 HTML pages for generic <div> aria-label, dangling static aria-controls, and removed hardcoded trigger attrs
  let scannedHtml = 0;
  for (const page of HTML_PAGES) {
    scannedHtml++;
    const html = readText(page);
    for (const v of findGenericDivAriaLabels(html, page)) errors.push(v);
    for (const v of findDanglingStaticAriaControls(html, page)) errors.push(v);
    for (const v of findStaticLabelInNameViolations(html, page)) errors.push(v);
    assert(
      !html.includes('id="notifBtn" aria-label="تفعيل الإشعارات" title="تفعيل الإشعارات" aria-expanded="false"'),
      `${page} must not hardcode aria-expanded/aria-controls on #notifBtn`
    );
    assert(
      !html.includes('aria-controls="tasbihModalRoot"'),
      `${page} must not hardcode dangling aria-controls="tasbihModalRoot"`
    );
  }

  // Scan all JS files for generic <div> template strings with aria-label lacking role
  const jsFiles = walkFiles("assets/js").filter(f => f.endsWith(".js") && !f.endsWith(".min.js"));
  for (const rel of jsFiles) {
    const src = readText(rel);
    for (const v of findGenericDivAriaLabels(src, rel)) errors.push(v);
  }

  // Verify specific roles and Qada progressbar valuetext
  const settingsHtml = readText("settings.html");
  const trackerHtml = readText("tracker.html");
  assert(
    settingsHtml.includes('class="settings-font-preview arabic-box" role="region"') &&
    settingsHtml.includes('class="settings-ui-preview" role="region"'),
    "settings.html must give role=\"region\" to .settings-font-preview and .settings-ui-preview"
  );
  assert(
    trackerHtml.includes('id="trackerHistoryGrid" role="group"'),
    "tracker.html must give role=\"group\" to #trackerHistoryGrid"
  );
  assert(
    trackerJs.includes('aria-valuetext="${prog.percent}%"') &&
    trackerJs.includes('track.setAttribute("aria-valuetext", `${prog.percent}%`)'),
    "tracker-tasbih.js must set and update aria-valuetext percentage on .qada-progress-track"
  );

  // 4. Deferred sources accordion loading status & error retry (SC 4.1.3)
  assert(
    readerJs.includes('provBox.setAttribute("aria-busy", "true")') &&
    readerJs.includes('role="status" aria-live="polite"') &&
    readerJs.includes("جارٍ تحميل المصادر والتخريج...") &&
    readerJs.includes('announceStatus("تم تحميل المصادر والتخريج")') &&
    readerJs.includes('role="alert"') &&
    readerJs.includes('id="readerSourcesRetryBtn"') &&
    readerJs.includes("إعادة المحاولة") &&
    !readerJs.includes("loadProvenancePopoverModule()\n            .then(") &&
    !/loadProvenancePopoverModule\(\)[\s\S]{0,400}\.catch\(\(\)\s*=>\s*\{\}\)/.test(readerJs),
    "reader.js must render aria-busy loading status, completion announcement, and role=\"alert\" retry button without swallowing errors"
  );
  assert(
    amlCss.includes(".reader-sources-body .prov-box .dlg-state"),
    "assets/css/aml.css must style .reader-sources-body .prov-box .dlg-state"
  );

  // 5. Label-in-Name static & dynamic parity (SC 2.5.3 / F96)
  const amlHtml = readText("aml.html");
  assert(
    /id="settingsBtn"[^>]*aria-label="الإعدادات،\s*العودة إلى أوقات"/.test(settingsHtml),
    "settings.html #settingsBtn static aria-label must start with visible label 'الإعدادات'"
  );
  assert(
    settingsJs.includes("const settingsBtnAriaLabel = `الإعدادات، ${returnLabel}`;") &&
    settingsJs.includes('applyLink($("#settingsBtn"), false, settingsBtnAriaLabel);') &&
    settingsJs.includes('applyLink($("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]"), true, returnLabel);'),
    "assets/js/pages/settings.js syncSettingsReturnLinks must keep 'الإعدادات، العودة إلى ...' on #settingsBtn and returnLabel on #settingsReturnBtn"
  );
  assert(
    /id="readerGuideBtn"[^>]*aria-label="الإرشادات،\s*التحضير والأداء"/.test(amlHtml),
    "aml.html #readerGuideBtn static aria-label must start with visible label 'الإرشادات'"
  );
  assert(
    readerJs.includes('const guideBtnAriaLabel = "الإرشادات، التحضير والأداء";') &&
    readerJs.includes('guideBtn.setAttribute("aria-label", guideBtnAriaLabel);'),
    "assets/js/reader.js must set #readerGuideBtn aria-label starting with 'الإرشادات'"
  );
  assert(
    /id="trackerFastingBox"[^>]*aria-label="0 صيام،\s*اضغط لتسجيل صيام هذا اليوم"/.test(trackerHtml),
    "tracker.html #trackerFastingBox static aria-label must start with '0 صيام'"
  );
  assert(
    trackerJs.includes("`${fastedCount} صيام، يوم عذر شرعي`") &&
    trackerJs.includes("`${fastedCount} صيام، تم تسجيل صيام هذا اليوم، اضغط للإلغاء`") &&
    trackerJs.includes("`${fastedCount} صيام، اضغط لتسجيل صيام هذا اليوم`"),
    "assets/js/tracker-tasbih.js renderTrackerFastingBox must start aria-label with `${fastedCount} صيام` across all three states"
  );

  // 6. Mobile .status-popover width (SC 2.5.8) and HEADER_POPOVERS outside focusin dismissal (SC 2.4.11)
  const mobilePopoverMqMatch = overlaysCss.match(/@media\s*\(max-width\s*:\s*639px\)\s*\{([\s\S]*?)\n\}/);
  assert(Boolean(mobilePopoverMqMatch), "assets/css/overlays.css must define @media (max-width:639px) block");
  const mobilePopoverBlock = mobilePopoverMqMatch ? mobilePopoverMqMatch[1] : "";
  const mobileStatusPopoverMatch = mobilePopoverBlock.match(/\.status-popover\s*\{([^}]*)\}/);
  assert(Boolean(mobileStatusPopoverMatch), "assets/css/overlays.css @media (max-width:639px) must define .status-popover rule");
  const mobileStatusPopoverRule = mobileStatusPopoverMatch ? mobileStatusPopoverMatch[1] : "";
  for (const decl of ["inset-inline:12px", "width:auto", "max-width:none", "transform-origin:top center"]) {
    assert(
      mobileStatusPopoverRule.includes(decl),
      `assets/css/overlays.css @media (max-width:639px) .status-popover missing required declaration: ${decl}`
    );
  }
  assert(
    !mobileStatusPopoverRule.includes("max-width:320px") && !mobileStatusPopoverRule.includes("margin-inline:auto"),
    "assets/css/overlays.css @media (max-width:639px) .status-popover must not cap width at 320px or center with margin-inline:auto"
  );
  assert(
    overlaysCss.includes(".status-popover{inset-inline-end:0;inset-inline-start:auto;transform-origin:top left;width:min(268px,calc(100vw - 24px))") &&
    overlaysCss.includes(".notif-popover{width:min(312px,calc(100vw - 24px))"),
    "assets/css/overlays.css must keep desktop .status-popover and .notif-popover width rules intact"
  );

  const focusinListenerMatch = coreJs.match(/document\.addEventListener\("focusin",\s*e\s*=>\s*\{([\s\S]*?)\}\);/);
  assert(Boolean(focusinListenerMatch), 'assets/js/core-app.js must register document.addEventListener("focusin", ...) for HEADER_POPOVERS');
  const focusinBody = focusinListenerMatch ? focusinListenerMatch[1] : "";
  assert(
    focusinBody.includes("!HEADER_POPOVERS.some(p => e.target?.closest?.(p.wrap))") &&
    focusinBody.includes("closeHeaderPopovers()") &&
    !focusinBody.includes(".focus("),
    "assets/js/core-app.js focusin listener must call closeHeaderPopovers() when focus leaves HEADER_POPOVERS without moving focus back to #notifBtn"
  );

  // Runtime check: execute extracted HEADER_POPOVERS + closeHeaderPopovers + click/focusin listeners from core-app.js
  const headerPopoversStart = coreJs.indexOf("const HEADER_POPOVERS =");
  const headerPopoversEnd = coreJs.indexOf("function showPrayerNotification(", headerPopoversStart);
  assert(
    headerPopoversStart >= 0 && headerPopoversEnd > headerPopoversStart,
    "assets/js/core-app.js must contain HEADER_POPOVERS block before showPrayerNotification"
  );
  if (headerPopoversStart >= 0 && headerPopoversEnd > headerPopoversStart) {
    const snippet = coreJs.slice(headerPopoversStart, headerPopoversEnd);
    const listeners = new Map();
    let notifBtnFocusCount = 0;
    let lastSync = null;
    const notifPanel = { id: "notifPopover", hidden: false };
    const notifBtn = { id: "notifBtn", focus() { notifBtnFocusCount++; } };
    const sandbox = {
      document: {
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        }
      },
      window: { Notification: { permission: "granted" } },
      Notification: { permission: "granted" },
      state: { alertPrefs: { enabled: true } },
      normalizeAlertPrefs: p => p || { enabled: true },
      syncDisclosureTrigger: (el, opts) => { lastSync = { el, opts }; },
      runWithOverlaysCss: fn => fn(),
      ensureAlertCardCss: () => Promise.resolve(true),
      $: sel => (sel === "#notifPopover" ? notifPanel : sel === "#notifBtn" ? notifBtn : null)
    };
    vm.runInNewContext(snippet, sandbox, { filename: "assets/js/core-app.js#header-popovers" });
    const focusinFns = listeners.get("focusin") || [];
    const clickFns = listeners.get("click") || [];
    assert(focusinFns.length === 1 && clickFns.length === 1, "HEADER_POPOVERS block must register one click and one focusin listener");
    const dispatch = (type, target) => {
      for (const fn of listeners.get(type) || []) fn({ target });
    };

    // Focus inside #notifMenuWrap (e.g. #notifManageSettingsLink or #notifRecoverySteps) keeps popover open
    dispatch("focusin", { closest: sel => (sel === "#notifMenuWrap" ? {} : null) });
    assert(notifPanel.hidden === false, "focusin inside #notifMenuWrap must keep #notifPopover open");

    // Click on non-focusable text inside #notifPopover keeps popover open
    dispatch("click", { closest: sel => (sel === "#notifMenuWrap" ? {} : null) });
    assert(notifPanel.hidden === false, "click inside #notifMenuWrap must keep #notifPopover open");

    // Non-Element target lacking .closest() (e.g. mock DOM node or window) must not throw and closes popover safely
    let threwOnMockTarget = false;
    try {
      dispatch("focusin", {});
    } catch {
      threwOnMockTarget = true;
    }
    assert(!threwOnMockTarget, "focusin handler must guard e.target?.closest?.(p.wrap) for non-Element targets");
    assert(notifPanel.hidden === true, "focusin with target outside #notifMenuWrap must close #notifPopover");
    assert(notifBtnFocusCount === 0, "focusin dismissal must NOT move focus back to #notifBtn");
    assert(lastSync?.el === notifBtn && lastSync?.opts?.expanded === false, "focusin dismissal must sync #notifBtn disclosure state to collapsed");

    // Re-open and test explicit outside element focus (e.g. #qiblaBtn)
    notifPanel.hidden = false;
    lastSync = null;
    dispatch("focusin", { closest: () => null });
    assert(notifPanel.hidden === true, "focusin on outside control must close #notifPopover immediately");
    assert(notifBtnFocusCount === 0, "focusin on outside control must preserve natural focus without refocusing #notifBtn");
  }

  // 7. Round-3 WCAG 2.2 checks: Tasbih disclosure panel, toast live-region routing, and search categories focusin dismissal
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const stateJs = readText("assets/js/state.js");
  const calendarJs = readText("assets/js/pages/calendar.js");

  assert(
    tasbihJs.includes('id="tasbihPresetMenu" role="region" aria-label="صيغ التسبيح"') &&
    !tasbihJs.includes('role="listbox"') &&
    !tasbihJs.includes('aria-haspopup="listbox"') &&
    !tasbihJs.includes('role="option"') &&
    tasbihJs.includes('aria-current="true"'),
    "assets/js/tasbih-modal.js must use role='region' disclosure panel and aria-current='true' instead of listbox/option/aria-selected"
  );
  assert(
    !/else if\s*\(e\.key\s*===\s*["']Tab["']\)/.test(tasbihJs) &&
    tasbihJs.includes('e.key === "ArrowLeft" || e.key === "ArrowRight"') &&
    tasbihJs.includes('document.addEventListener("focusin",'),
    "assets/js/tasbih-modal.js must allow Tab traversal, support ArrowLeft/ArrowRight in custom rows, and dismiss on outside focusin"
  );
  assert(
    tasbihSharedCss.includes('.tasbih-dropdown-item[aria-current="true"]') &&
    !tasbihSharedCss.includes('aria-selected') &&
    tasbihSharedCss.includes('@media (forced-colors:active)'),
    "assets/css/tasbih-shared.css must style .tasbih-dropdown-item[aria-current='true'] including @media (forced-colors:active)"
  );

  for (const file of HTML_PAGES) {
    const html = readText(file);
    assert(
      /<div class="snack" id="snack" hidden>/.test(html) &&
      !/<div[^>]*id="snack"[^>]*(?:role="status"|aria-live=)/.test(html),
      `${file}: #snack must omit role="status" and aria-live while remaining hidden by default`
    );
    assert(
      html.includes('id="a11yStatus"') &&
      html.includes('id="a11yAlert"') &&
      /<div id="a11yAlert" class="sr-only" role="alert" aria-live="assertive" aria-atomic="true"><\/div>/.test(html),
      `${file}: must include always-mounted #a11yStatus and #a11yAlert live regions`
    );
  }
  assert(
    coreJs.includes('opts.announce !== false') &&
    coreJs.includes('announceStatus(announceMsg,') &&
    stateJs.includes('$("#a11yAlert") || $("#a11yStatus")'),
    "toast() in core-app.js must route through announceStatus() in state.js with #a11yAlert assertive support"
  );
  assert(
    /document\.addEventListener\("focusin",\s*e\s*=>\s*\{[\s\S]*?getSearchAccordionElements\("cats"\)[\s\S]*?setSearchCatsDropdownOpen\(false\)/.test(calendarJs),
    "assets/js/pages/calendar.js must dismiss #searchCatsPanel on outside focusin without restoring focus"
  );

  // 8. Hero clock shimmer aria-label (SC 4.1.2 / SC 2.5.3) & shared focus/status empty-state helpers (SC 2.4.3 / SC 4.1.3)
  const indexHtml = readText("index.html");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const skeletonBootJs = readText("assets/js/skeleton-boot.js");
  const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
  const locationIpJs = readText("assets/js/location-ip.js");

  const bigClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="bigClockCard"[^>]*>/);
  const miniClockBtnMatch = indexHtml.match(/<button\b[^>]*\bid="miniClockBtn"[^>]*>/);
  const bigClockAria = bigClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  const miniClockAria = miniClockBtnMatch?.[0].match(/\baria-label="([^"]+)"/)?.[1] || "";
  assert(
    Boolean(bigClockBtnMatch) &&
    bigClockAria.length > 0 &&
    bigClockBtnMatch[0].includes('data-sk-label="1"'),
    "index.html #bigClockCard must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer"
  );
  assert(
    Boolean(miniClockBtnMatch) &&
    miniClockAria.length > 0 &&
    miniClockBtnMatch[0].includes('data-sk-label="1"'),
    "index.html #miniClockBtn must declare a non-empty Arabic aria-label and data-sk-label='1' during shimmer"
  );
  assert(
    bigClockAria !== miniClockAria,
    "index.html #bigClockCard and #miniClockBtn must use distinct shimmer aria-label values"
  );
  assert(
    timesJs.includes('refs.bigCard.setAttribute("aria-label",') &&
    timesJs.includes('refs.bigCard.setAttribute("data-sk-label", "1")') &&
    timesJs.includes('refs.bigCard.removeAttribute("aria-label")') &&
    timesJs.includes('refs.bigCard.removeAttribute("data-sk-label")') &&
    timesJs.includes('refs.miniBtn.setAttribute("aria-label",') &&
    timesJs.includes('refs.miniBtn.setAttribute("data-sk-label", "1")') &&
    timesJs.includes('refs.miniBtn.removeAttribute("aria-label")') &&
    timesJs.includes('refs.miniBtn.removeAttribute("data-sk-label")'),
    "assets/js/pages/times.js setHeroShimmer must toggle aria-label and data-sk-label on refs.bigCard and refs.miniBtn"
  );
  assert(
    skeletonBootJs.includes('closest?.("button[data-sk-label]")') &&
    skeletonBootJs.includes('btn.querySelector("[data-sk]")') &&
    skeletonBootJs.includes('btn.removeAttribute("aria-label")') &&
    skeletonBootJs.includes('btn.removeAttribute("data-sk-label")'),
    "assets/js/skeleton-boot.js release(el) must clear aria-label and data-sk-label on ancestor button[data-sk-label] once no [data-sk] descendants remain"
  );
  assert(
    sharedShellJs.includes("export function transitionContainerSafely(") &&
    sharedShellJs.includes("export function buildEmptyStateNode("),
    "assets/js/shared-shell.js must export transitionContainerSafely and buildEmptyStateNode"
  );
  assert(
    !timesJs.includes('emptyLi.setAttribute("role", "status")') &&
    !timesJs.includes('emptyEl.setAttribute("role", "status")') &&
    !timesInteractionsJs.includes('emptyLi.setAttribute("role", "status")') &&
    !timesInteractionsJs.includes('emptyEl.setAttribute("role", "status")') &&
    timesInteractionsJs.includes("buildEmptyStateNode(") &&
    timesJs.includes("transitionContainerSafely("),
    "assets/js/pages/times.js and times-interactions.js must use buildEmptyStateNode and transitionContainerSafely without placing role='status' on button wrappers"
  );
  assert(
    imsakiyahJs.includes("transitionContainerSafely(") &&
    locationIpJs.includes("announceStatus("),
    "imsakiyah-modal.js must use transitionContainerSafely and location-ip.js must announce detection failures via announceStatus"
  );

  // 9. Hide #dailyUntimedWrap in unresolved location state while preserving index.html static shell (SC 4.1.2 / G108)
  const renderWorshipTimesMatch = timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/);
  const renderWorshipTimesSrc = renderWorshipTimesMatch ? renderWorshipTimesMatch[0] : "";
  const unresolvedBlockMatch = renderWorshipTimesSrc.match(/if\s*\(!hasResolvedLocation\(\)\)\s*\{([\s\S]*?)\n\s*return;\n\s*\}/);
  const unresolvedBlockSrc = unresolvedBlockMatch ? unresolvedBlockMatch[1] : "";
  assert(
    Boolean(unresolvedBlockSrc) &&
    unresolvedBlockSrc.includes('$("#dailyUntimedWrap")') &&
    /if\s*\(state\.locationStatus\s*===\s*"resolving"\)[\s\S]*?untimedWrap\.hidden\s*=\s*false/.test(unresolvedBlockSrc) &&
    /\}\s*else\s*\{[\s\S]*?untimedWrap\.hidden\s*=\s*true[\s\S]*?renderWorshipLocationEmpty\(container\)/.test(unresolvedBlockSrc) &&
    !unresolvedBlockSrc.includes("untimedWrap.innerHTML"),
    "assets/js/pages/times.js renderWorshipTimes() must unhide #dailyUntimedWrap when resolving and hide it (without clearing innerHTML) in the unresolved else branch"
  );
  const renderLocEmptyMatch = timesInteractionsJs.match(/export function renderWorshipLocationEmpty\([\s\S]*?\n\}/);
  const renderLocEmptySrc = renderLocEmptyMatch ? renderLocEmptyMatch[0] : "";
  assert(
    Boolean(renderLocEmptySrc) &&
    renderLocEmptySrc.includes('$("#dailyUntimedWrap")') &&
    renderLocEmptySrc.includes("untimedWrap.hidden = true") &&
    !renderLocEmptySrc.includes("untimedWrap.innerHTML"),
    "assets/js/pages/times-interactions.js renderWorshipLocationEmpty() must hide #dailyUntimedWrap without clearing its static shell innerHTML"
  );
  assert(
    indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap">') &&
    !indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden') &&
    indexHtml.includes('data-static-shell="1"'),
    "index.html must keep #dailyUntimedWrap pre-rendered without hidden and with data-static-shell='1' (check-perf-batch-4a.mjs contract)"
  );

  // 10. Daily shelf h2/span structure (SC 1.3.1 / G141) & mismatched merged Nawafil status pills + aria-current="time" (SC 1.3.1 / SC 1.4.1)
  assert(
    indexHtml.includes('<h2 class="anytime-shelf-heading"><button type="button" class="anytime-shelf-toggle sl focus-inset" id="anytimeShelfToggle"') &&
    !indexHtml.includes('<div class="anytime-shelf-title">') &&
    !indexHtml.includes('<div class="anytime-shelf-sub">') &&
    timesJs.includes('heading.className = "anytime-shelf-heading"') &&
    !timesJs.includes('<div class="anytime-shelf-title">') &&
    !timesJs.includes('<div class="anytime-shelf-sub">'),
    "index.html and times.js must wrap #anytimeShelfToggle in h2.anytime-shelf-heading and use span elements instead of div inside the button"
  );
  const buildFootMatch = timesJs.match(/function buildCardFootHtml\([\s\S]*?\n\}/);
  const buildFootSrc = buildFootMatch ? buildFootMatch[0] : "";
  assert(
    Boolean(buildFootSrc) &&
    buildFootSrc.includes('stMode === "ended"') &&
    buildFootSrc.includes('<span class="state-pill">منتهٍ</span>') &&
    buildFootSrc.includes('stMode === "active" && sectionMode !== "active"') &&
    buildFootSrc.includes('<span class="state-pill state-pill--active">نشط الآن</span>') &&
    buildFootSrc.includes('stMode === "upcoming" && sectionMode !== "upcoming"') &&
    buildFootSrc.includes('<span class="state-pill state-pill--upcoming">قادم</span>'),
    "assets/js/pages/times.js buildCardFootHtml must emit active and upcoming .state-pill markup on mode mismatches in addition to ended"
  );
  assert(
    timesJs.includes('refs.card.setAttribute("aria-current", "time")') &&
    timesJs.includes('refs.card.removeAttribute("aria-current")') &&
    timesJs.includes('wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode }'),
    "assets/js/pages/times.js syncWorshipCardWrap must toggle aria-current='time' and store mode & sectionMode in wrap._meta"
  );
  assert(
    timesInteractionsJs.includes('meta?.mode') &&
    timesInteractionsJs.includes('meta?.sectionMode') &&
    timesInteractionsJs.includes('buildCardFootHtml(cardMode, sectionMode, dateKey, itemId, totalSteps, prog)'),
    "assets/js/pages/times-interactions.js refreshCardProgress must forward mode and sectionMode from wrap._meta to buildCardFootHtml"
  );
  assert(
    baseCss.includes('.state-pill--active{background:var(--c-primary);color:var(--c-on-primary)}') &&
    baseCss.includes('.state-pill--upcoming{background:var(--c-secondary-container);color:var(--c-on-secondary-container)}') &&
    /html\[data-contrast="high"\]\s*:where\([^)]*\.state-pill[^)]*\)/.test(baseCss) &&
    fcBlock.includes('.state-pill{border:1px solid var(--fc-track-border)}'),
    "assets/css/base.css must style .state-pill--active/.state-pill--upcoming and border .state-pill in high-contrast and forced-colors:active"
  );

  return {
    name: "wcag-a11y-v245",
    ok: errors.length === 0,
    errors,
    summary: `WCAG 2.2 v245 verified across ${scannedHtml} HTML pages & ${jsFiles.length} JS modules (forced-colors SC 1.4.11, stepper/reader focus SC 2.4.3, Label-in-Name SC 2.5.3, mobile popover SC 2.5.8, focusin dismissal SC 2.4.11, disclosure ARIA & unresolved-location #dailyUntimedWrap guard & 0 generic-div/dangling-controls SC 4.1.2, sources loading/retry SC 4.1.3)`
  };
}

await runCli(import.meta.url, validateWcagA11yV245);
