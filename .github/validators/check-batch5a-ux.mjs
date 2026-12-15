import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state, coreHooks, normalizeAlertPrefs } from "../../assets/js/state.js";
import { syncNotifBtn, handleNotifEnableClick } from "../../assets/js/core-app.js";

export async function validateBatch5aUx() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const timesCss = readText("assets/css/times.css");
  const settingsCss = readText("assets/css/settings.css");
  const qiblaJs = readText("assets/js/qibla.js");
  const backupJs = readText("assets/js/backup.js");
  const sharedShellJs = readText("assets/js/shared-shell.js");
  const coreAppJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const indexHtml = readText("index.html");
  const settingsHtml = readText("settings.html");
  const swJs = readText("sw.js");

  // 1. Qibla heading & needle gating
  assert(
    overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"]) .qibla-metric-card.is-heading') &&
    overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"]) .qibla-heading-shaft') &&
    overlaysCss.includes('.qibla-compass-wrap:not([data-mode="live"]) .qibla-metrics-grid{grid-template-columns:1fr}'),
    "overlays.css must gate heading card and live compass needle strictly to data-mode='live'"
  );
  assert(
    qiblaJs.includes('id="qiblaHeadingCard"') &&
    qiblaJs.includes("headingCard.hidden = !isLive"),
    "qibla.js must render #qiblaHeadingCard hidden outside live mode"
  );

  // 2. Backup Share button gating
  assert(
    backupJs.includes("function canShareBackupFile(") &&
    backupJs.includes("const canShare = canShareBackupFile()") &&
    backupJs.includes('canShare ? "outlined" : "btn-primary"') &&
    !backupJs.includes("مشاركة / تنزيل النسخة الاحتياطية"),
    "backup.js must gate #backupShareBtn on canShareBackupFile(), promote #backupDownloadBtn to btn-primary, and remove ambiguous heading"
  );

  // 3. Monthly Imsakiyah RTL & sticky polish
  assert(sharedShellJs.includes('id="ic-print"'), "shared-shell.js must define #ic-print SVG symbol");
  assert(
    timesJs.includes('ic("print", "s18")') &&
    timesJs.includes("imsakiyahScrollHint") &&
    timesJs.includes("ResizeObserver") &&
    timesJs.includes("overflowEnd") &&
    timesJs.includes("\\u00A0هـ") &&
    timesJs.includes("formatImsakiyahTimezoneAr"),
    "times.js must include #ic-print on print button, horizontal scroll-fade/hint with ResizeObserver, non-breaking hijri suffix, and Arabic timezone localization"
  );
  assert(
    timesCss.includes(".imsakiyah-scroll-shell") &&
    timesCss.includes('[data-overflow-end="true"]::after') &&
    timesCss.includes(".imsakiyah-scroll-hint") &&
    timesCss.includes(".imsakiyah-action-btn") &&
    timesCss.includes("white-space:nowrap"),
    "times.css must style .imsakiyah-scroll-shell scroll fade, .imsakiyah-scroll-hint, and single-line action buttons"
  );

  // 4. Single outer focus ring on .sbar
  assert(
    baseCss.includes(".sbar input:focus-visible{outline:none;box-shadow:none}") &&
    /forced-colors:active[\s\S]*?\.sbar input:focus-visible\{outline:none/.test(baseCss),
    "base.css must suppress inner .sbar input:focus-visible outline in standard and forced-colors modes"
  );

  // 5. M3 switches & styled selects in #settingsAlertsCard
  const alertsStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsEnd = settingsHtml.indexOf("</section>", alertsStart);
  const alertsHtml = alertsStart >= 0 && alertsEnd > alertsStart ? settingsHtml.slice(alertsStart, alertsEnd) : "";
  assert((alertsHtml.match(/class="sw"/g) || []).length === 9, "#settingsAlertsCard must contain 9 M3 .sw switches");
  assert((alertsHtml.match(/class="notif-select-wrap"/g) || []).length === 7, "#settingsAlertsCard must wrap all 7 selects in .notif-select-wrap");
  assert(
    settingsCss.includes(".notif-select-wrap") &&
    settingsCss.includes("padding-inline-end:36px") &&
    overlaysCss.includes(".notif-select-wrap") &&
    overlaysCss.includes("padding-inline-end:36px"),
    "settings.css and overlays.css must style .notif-select-wrap with RTL padding-inline-end:36px"
  );
  assert(
    /function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/.test(coreAppJs),
    "core-app.js bindAlertToggleContainer must use closest?.('label')"
  );

  // 6. Bounded searchable inline Mafatih accordion (Rank-1 ONLY)
  assert(
    timesCss.includes("max-height:min(320px,45dvh)") &&
    timesCss.includes(".w-drawer-toolbar") &&
    timesCss.includes(".w-drawer-search") &&
    timesCss.includes(".w-drawer-filter-chip") &&
    timesCss.includes(".w-drawer-item.is-done"),
    "times.css must bound .w-drawer-list height and style accordion search toolbar, remaining chip, and .is-done state"
  );
  assert(
    timesJs.includes("w-drawer-search") &&
    timesJs.includes("w-drawer-filter-chip") &&
    timesJs.includes('ic("check_circle-fill"') &&
    timesJs.includes("refreshWorshipProgressUI") &&
    !timesJs.includes("card-check-btn"),
    "times.js must implement bounded searchable inline accordion with read-only completion state and live refreshWorshipProgressUI sync without .card-check-btn"
  );

  // 7. Weekly fasting & Imsakiyah visual cues
  assert(
    timesJs.includes('ic("dark_mode", "s14")') &&
    timesJs.includes("يوم صيام") &&
    timesJs.includes("imsakiyah-today-badge") &&
    timesJs.includes("legendItemsHtml") &&
    !timesJs.includes('"واجب"') &&
    !timesJs.includes('"مستحب"'),
    "times.js must render weekly crescent cue, compact 'اليوم' pill, and conditional legend without 'واجب'/'مستحب' text"
  );
  assert(
    timesCss.includes('html[data-theme="dark"] .imsakiyah-table tbody tr.is-today') &&
    timesCss.includes(".imsakiyah-today-badge") &&
    timesCss.includes(".imsakiyah-fast-meta"),
    "times.css must include dark-mode .is-today specificity fix and cue styles"
  );

  // 8. Notification blocked-permission recovery polish (preference-adapted)
  assert(sharedShellJs.includes('id="notifPopover"'), "shared-shell.js must keep #notifPopover intact");
  assert(
    coreAppJs.includes("settings.html?from=") &&
    coreAppJs.includes("#settingsAlertsCard") &&
    coreAppJs.includes("الإشعارات محظورة"),
    "core-app.js must route blocked #notifBtn clicks to settings.html?from=<page>#settingsAlertsCard and emit blocked toast"
  );

  // 9. Floating #tasbihFab bottom clearance
  assert(
    baseCss.includes("--fab-clearance:") &&
    baseCss.includes("var(--fab-clearance)") &&
    overlaysCss.includes("var(--fab-clearance)"),
    "base.css and overlays.css must apply --fab-clearance bottom offsets for .wrap, .snack, and .adhan-banner"
  );

  // 10. Accessible locked worship filter feedback
  assert(indexHtml.includes('id="timerFilterHint"'), "index.html must include #timerFilterHint");
  assert(
    timesJs.includes("aria-disabled") &&
    timesJs.includes("obligatory") &&
    timesJs.includes("timerFilterHint") &&
    !timesJs.includes("input.disabled = isLocked") &&
    !timesJs.includes('ic("lock"'),
    "times.js must use aria-disabled='true' with toast/announce feedback on locked filters, conditional #timerFilterHint, and no lock icons"
  );

  // 11. Lockstep v162 cache bump
  const swMatch = swJs.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 162, `sw.js CACHE_NAME must be mafatih-m3-v162 or newer (got ${cacheVer})`);
  assert(swJs.includes("DETAIL_CACHE_NAME = 'mafatih-details-v7'"), "sw.js must preserve DETAIL_CACHE_NAME = 'mafatih-details-v7'");
  assert(swJs.includes("STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1'"), "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1'");
  assert(coreAppJs.includes(`overlays.css?v=${cacheVer}`), `core-app.js must load overlays.css?v=${cacheVer}`);
  for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    const html = readText(htmlFile);
    assert(html.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
  }

  // 12. Runtime verification for Deliverable 8 (blocked-permission recovery when enabled=false + denied)
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origLS = globalThis.localStorage;
  const origNotif = globalThis.Notification;
  const origNav = globalThis.navigator;
  const origAlertPrefs = state.alertPrefs;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origRaf = globalThis.requestAnimationFrame;

  try {
    const ls = createMockStorage();
    globalThis.localStorage = ls;
    let fakeTimer = 1;
    const queuedTimers = [];
    globalThis.setTimeout = (fn, ms) => {
      if (typeof fn === "function" && (ms === undefined || ms <= 50)) queuedTimers.push(fn);
      return fakeTimer++;
    };
    globalThis.clearTimeout = () => {};
    globalThis.requestAnimationFrame = fn => {
      if (typeof fn === "function") fn();
      return fakeTimer++;
    };

    const dom = createMockDocument({
      page: "settings",
      elements: [
        ["notifBtn", "button"],
        ["notifIcon", "svg"],
        ["notifStateBadge", "span"],
        ["notifStatusText", "p"],
        ["notifRecoverySteps", "ol", { hidden: true }],
        ["notifDefaultLocWarn", "div", { hidden: true }],
        ["settingsAlertsCard", "section"],
        ["settingsNotifStateBadge", "span"],
        ["settingsNotifRecoverySteps", "ol", { hidden: true }],
        ["settingsNotifDefaultLocWarn", "div", { hidden: true }],
        ["settingsNotifEnableBtn", "button", { hidden: true }],
        ["settingsNotifDisableBtn", "button", { hidden: true }],
        ["snack", "div"],
        ["snackIcon", "svg"],
        ["snackMsg", "span"],
        ["snackActionBtn", "button", { hidden: true }],
        ["a11yStatus", "div"]
      ]
    });
    let recoveryFocused = false;
    dom.byId.get("settingsNotifRecoverySteps").focus = () => { recoveryFocused = true; };
    dom.byId.get("settingsNotifRecoverySteps").scrollIntoView = () => {};
    globalThis.document = dom.doc;

    const MockNotifDenied = function () {};
    MockNotifDenied.permission = "denied";
    globalThis.Notification = MockNotifDenied;
    globalThis.window = {
      location: { href: "https://amli.local/settings.html" },
      Notification: MockNotifDenied
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 },
      configurable: true,
      writable: true
    });

    // Blocked + enabled=false must STILL show #settingsNotifRecoverySteps
    state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: false };
    syncNotifBtn();
    assert(
      dom.byId.get("settingsNotifRecoverySteps").hidden === false,
      "syncNotifBtn must keep #settingsNotifRecoverySteps visible when permission === 'denied' even if alertPrefs.enabled === false"
    );
    assert(
      dom.byId.get("settingsNotifStateBadge").textContent === "محظورة",
      "syncNotifBtn must display 'محظورة' badge when permission === 'denied'"
    );

    // Calling handleNotifEnableClick while denied must toast + announce + focus recovery steps
    await handleNotifEnableClick();
    while (queuedTimers.length) queuedTimers.shift()();
    assert(
      dom.byId.get("snackMsg").textContent.includes("الإشعارات محظورة"),
      `handleNotifEnableClick while denied must emit blocked toast (got '${dom.byId.get("snackMsg").textContent}')`
    );
    assert(
      dom.byId.get("a11yStatus").textContent.includes("الإشعارات محظورة"),
      `handleNotifEnableClick while denied must announce status via #a11yStatus (got '${dom.byId.get("a11yStatus").textContent}')`
    );
    assert(recoveryFocused === true, "handleNotifEnableClick while denied must focus #settingsNotifRecoverySteps");
  } finally {
    if (typeof coreHooks.scheduleNextStationAlert === "function") {
      try { coreHooks.scheduleNextStationAlert(new Date(), []); } catch {}
    }
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    if (origRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = origRaf;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    if (origNotif === undefined) delete globalThis.Notification;
    else globalThis.Notification = origNotif;
    if (origNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, "navigator", { value: origNav, configurable: true, writable: true });
    state.alertPrefs = origAlertPrefs;
  }

  return {
    name: "batch5a-ux",
    ok: errors.length === 0,
    errors,
    summary: "All 10 Batch 5A Product Excellence deliverables, blocked-permission recovery runtime, and v162 cache lockstep verified"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateBatch5aUx();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
    process.exit(0);
  }
  console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
  process.exit(1);
}
