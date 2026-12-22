import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createNotificationMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { installMockNotification } from "./lib/mock-notifications.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state, coreHooks, normalizeAlertPrefs } from "../../assets/js/state.js";
import { syncNotifBtn, handleNotifEnableClick } from "../../assets/js/notif-ui.js";

export async function validateBatch5aUx() {
  const { errors, assert } = createAssert();

  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const timesCss = readText("assets/css/times.css");
  const settingsCss = readText("assets/css/settings.css");
  const qiblaJs = readText("assets/js/qibla.js");
  const backupJs = readText("assets/js/backup.js");
  const sharedShellJs = readText("assets/js/shared-shell.js");
  const notifUiJs = readText("assets/js/notif-ui.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const timesAllJs = `${timesJs}\n${timesInteractionsJs}`;
  const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
  const indexHtml = readText("index.html");
  const settingsHtml = readText("settings.html");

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

  // 2. Backup Share button (text share via navigator.share with clipboard fallback) & v201 no-password export + Qada share
  assert(
    backupJs.includes("function canShareBackupText(") &&
    backupJs.includes("async function shareBackupText(") &&
    backupJs.includes("async function shareQadaBackupText(") &&
    backupJs.includes('id="backupShareBtn"') &&
    backupJs.includes('id="backupDownloadBtn"') &&
    backupJs.includes('id="backupDownloadQadaBtn"') &&
    backupJs.includes('id="backupShareQadaBtn"') &&
    !backupJs.includes('id="backupExportPassphrase"') &&
    !backupJs.includes('id="backupIncludeQadaToggle"') &&
    !backupJs.includes('id="backupUpdateLinkedBtn"') &&
    !backupJs.includes("مشاركة / تنزيل النسخة الاحتياطية"),
    "backup.js must implement text-based shareBackupText()/shareQadaBackupText() with #backupShareBtn, #backupDownloadBtn, #backupDownloadQadaBtn, #backupShareQadaBtn, without #backupExportPassphrase, #backupIncludeQadaToggle, #backupUpdateLinkedBtn, or ambiguous heading"
  );

  // 3. Monthly Imsakiyah RTL & sticky polish
  const spriteSvg = readText("assets/icons/sprite.svg");
  const printSymbolPages = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html", "aml.html"];
  assert(
    spriteSvg.includes('id="ic-print"') &&
    printSymbolPages.every(page => !readText(page).includes('id="sharedSvgSprite"') && readText(page).includes("assets/icons/sprite.svg?v=")),
    "assets/icons/sprite.svg must define #ic-print and all 6 HTML pages must reference the external sprite without inlining #sharedSvgSprite"
  );
  assert(
    imsakiyahJs.includes('ic("print", "s18")') &&
    imsakiyahJs.includes("imsakiyahScrollHint") &&
    imsakiyahJs.includes("ResizeObserver") &&
    imsakiyahJs.includes("overflowEnd") &&
    imsakiyahJs.includes("\\u00A0هـ") &&
    imsakiyahJs.includes("formatImsakiyahTimezoneAr"),
    "imsakiyah-modal.js must include #ic-print on print button, horizontal scroll-fade/hint with ResizeObserver, non-breaking hijri suffix, and Arabic timezone localization"
  );
  assert(
    timesCss.includes(".imsakiyah-scroll-shell") &&
    timesCss.includes('[data-overflow-end="true"]::after') &&
    timesCss.includes(".imsakiyah-scroll-hint") &&
    timesCss.includes(".imsakiyah-action-btn") &&
    timesCss.includes("white-space:nowrap"),
    "times.css must style .imsakiyah-scroll-shell scroll fade, .imsakiyah-scroll-hint, and single-line action buttons"
  );

  // 4. Single outer focus ring and native WebKit search cancel suppression on .sbar
  assert(
    baseCss.includes(".sbar input:focus-visible{outline:none;box-shadow:none}") &&
    /forced-colors:active[\s\S]*?\.sbar input:focus-visible\{outline:none/.test(baseCss) &&
    baseCss.includes(".sbar input::-webkit-search-cancel-button") &&
    /\.sbar input::-webkit-search-cancel-button[^{]*\{[^}]*-webkit-appearance:none;appearance:none/.test(baseCss),
    "base.css must suppress inner .sbar input:focus-visible outline in standard/forced-colors modes and hide native ::-webkit-search-cancel-button"
  );

  // 5. M3 switches & styled selects in #settingsAlertsCard
  const alertsStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsEnd = settingsHtml.indexOf("</section>", alertsStart);
  const alertsHtml = alertsStart >= 0 && alertsEnd > alertsStart ? settingsHtml.slice(alertsStart, alertsEnd) : "";
  assert((alertsHtml.match(/class="sw"/g) || []).length === 12, "#settingsAlertsCard must contain 12 M3 .sw switches");
  assert((alertsHtml.match(/class="notif-select-wrap"/g) || []).length === 2, "#settingsAlertsCard must wrap both selects in .notif-select-wrap");
  assert(
    settingsCss.includes(".notif-select-wrap") &&
    settingsCss.includes("padding-inline-end:36px"),
    "settings.css must style .notif-select-wrap with RTL padding-inline-end:36px"
  );
  assert(
    /function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/.test(notifUiJs),
    "notif-ui.js bindAlertToggleContainer must use closest?.('label')"
  );

  // 6. Bounded searchable inline Mafatih accordion (Rank-1 ONLY)
  assert(
    timesCss.includes("max-height:min(320px,45dvh)") &&
    timesCss.includes(".w-drawer-toolbar") &&
    timesCss.includes(".w-drawer-search") &&
    timesCss.includes(".w-drawer-filter-chip") &&
    timesCss.includes(".w-drawer-item.is-done") &&
    /\.w-drawer-group-title\{[^}]*grid-column:1 \/ -1/.test(timesCss) &&
    /\.shelf-empty\{[^}]*grid-column:1 \/ -1/.test(timesCss) &&
    timesCss.includes(":where(.w-drawer-empty,.shelf-empty){outline:2px dashed var(--hc-border-c);outline-offset:-2px}"),
    "times.css must bound .w-drawer-list height, style accordion search toolbar, span .w-drawer-group-title and .shelf-empty across full grid, and apply HC dashed outline to both empty states"
  );
  assert(
    timesInteractionsJs.includes("w-drawer-search") &&
    timesInteractionsJs.includes("w-drawer-filter-chip") &&
    timesInteractionsJs.includes("function syncDeedFilterToolbar(") &&
    !timesAllJs.includes("function syncShelfToolbar(") &&
    (timesInteractionsJs.match(/w-drawer-reset-btn/g) || []).length >= 2 &&
    timesInteractionsJs.includes('ic("check_circle-fill"') &&
    timesAllJs.includes("refreshWorshipProgressUI") &&
    !timesAllJs.includes("card-check-btn"),
    "times.js / times-interactions.js must share syncDeedFilterToolbar across drawers and anytime shelf, render reset buttons in both empty states, and keep read-only completion state without .card-check-btn"
  );
  const worshipScheduleJs = readText("assets/js/worship-schedule.js");
  assert(
    worshipScheduleJs.includes("deedPrayerPhaseCache = new WeakMap()") &&
    timesInteractionsJs.includes("bar._debouncedNotify") &&
    timesInteractionsJs.includes("cloneDrawerDoneIcon") &&
    timesInteractionsJs.includes("cloneNode(true)") &&
    !timesAllJs.includes("|${shelfQuery}|") &&
    timesInteractionsJs.includes("reconcileChildOrder(listEl,") &&
    timesJs.includes("reconcileChildOrder(refs.grid,"),
    "Times drawer/shelf search must memoize getDeedPrayerPhase via WeakMap, debounce toolbar input, omit raw shelfQuery from deedSig, reconcile DOM nodes, and clone cached SVG icon templates"
  );

  // 7. Weekly fasting & Imsakiyah visual cues
  assert(
    imsakiyahJs.includes('ic("dark_mode", "s14")') &&
    imsakiyahJs.includes("يوم صيام") &&
    imsakiyahJs.includes("imsakiyah-today-badge") &&
    imsakiyahJs.includes("legendItemsHtml") &&
    !imsakiyahJs.includes('"واجب"') &&
    !imsakiyahJs.includes('"مستحب"'),
    "imsakiyah-modal.js must render weekly crescent cue, compact 'اليوم' pill, and conditional legend without 'واجب'/'مستحب' text"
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
    notifUiJs.includes("/settings?from=") &&
    notifUiJs.includes("#settingsAlertsCard") &&
    notifUiJs.includes("الإشعارات محظورة"),
    "notif-ui.js must route blocked #notifBtn clicks to /settings?from=<page>#settingsAlertsCard and emit blocked toast"
  );

  // 9. Floating #tasbihFab bottom clearance
  assert(
    baseCss.includes("--fab-clearance:") &&
    baseCss.includes("var(--fab-clearance)") &&
    overlaysCss.includes("var(--fab-clearance)"),
    "base.css and overlays.css must apply --fab-clearance bottom offsets for .wrap, .snack, and .adhan-banner"
  );

  // 10. Accessible locked worship filter feedback (helper text #timerFilterHint intentionally removed in v246)
  assert(!indexHtml.includes('id="timerFilterHint"'), "index.html must not include removed #timerFilterHint");
  assert(
    timesInteractionsJs.includes("aria-disabled") &&
    timesInteractionsJs.includes("obligatory") &&
    !timesAllJs.includes("timerFilterHint") &&
    !timesAllJs.includes("input.disabled = isLocked") &&
    !timesAllJs.includes('ic("lock"'),
    "times-interactions.js must use aria-disabled='true' with toast/announce feedback on locked filters, no #timerFilterHint, and no lock icons"
  );

  // 11. Runtime verification for Deliverable 8 (blocked-permission recovery when enabled=false + denied)
  await withMockEnv(
    {
      globalKeys: [
        "document", "window", "localStorage", "Notification",
        "navigator", "setTimeout", "clearTimeout", "requestAnimationFrame"
      ],
      state: ["alertPrefs"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
      }
    },
    async ({ setGlobal }) => {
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

      const dom = createNotificationMockDocument({
        page: "settings",
        extraElements: [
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

      installMockNotification({ permission: "denied", href: "https://amli.local/settings.html" });
      setGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 });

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
    }
  );

  return {
    name: "batch5a-ux",
    ok: errors.length === 0,
    errors,
    summary: "All 10 Batch 5A Product Excellence deliverables and blocked-permission recovery runtime verified"
  };
}

await runCli(import.meta.url, validateBatch5aUx, { exitOnPass: true });
