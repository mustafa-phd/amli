import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { state, coreHooks } from "../../assets/js/state.js";
import {
  syncNotifBtn,
  handleNotifBtnClick,
  handleNotifDisableClick,
  formatApproxCoords,
  syncLocationUI,
  dismissToast
} from "../../assets/js/core-app.js";

function createMockElement(id = "") {
  const attrs = new Map();
  const classes = new Set();
  return {
    id,
    hidden: false,
    disabled: false,
    textContent: "",
    innerHTML: "",
    title: "",
    className: "",
    classList: {
      add(...ns) { ns.forEach(n => classes.add(n)); },
      remove(...ns) { ns.forEach(n => classes.delete(n)); },
      toggle(n, force) {
        if (force === undefined) {
          if (classes.has(n)) classes.delete(n);
          else classes.add(n);
        } else if (force) {
          classes.add(n);
        } else {
          classes.delete(n);
        }
      },
      contains(n) { return classes.has(n); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {}
  };
}

function createMockStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); }
  };
}

export async function validateV149Fixes() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const htmlFiles = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"];
  const sharedShellSrc = readText("assets/js/shared-shell.js");
  const coreAppSrc = readText("assets/js/core-app.js");
  const locHubSrc = readText("assets/js/location-hub.js");
  const settingsJsSrc = readText("assets/js/pages/settings.js");
  const baseCss = readText("assets/css/base.css");

  // 1. Static checks: #notifBtn + #notifPopover (no enable button; manage + disable side-by-side)
  for (const rel of htmlFiles) {
    const html = readText(rel);
    assert(
      html.includes('id="notifMenuWrap"') &&
      html.includes('id="notifBtn"') &&
      html.includes('aria-controls="notifPopover"') &&
      !html.includes('id="notifDisableBtn"'),
      `${rel} must have single #notifBtn inside #notifMenuWrap and NO #notifDisableBtn in header`
    );
  }
  const popoverLine = sharedShellSrc.split(/\r?\n/).find(l => l.includes("const NOTIF_POPOVER_HTML")) || "";
  assert(
    popoverLine.includes('id="notifPopover"') &&
    !popoverLine.includes('id="notifEnableBtn"') &&
    !popoverLine.includes("تفعيل الإشعار") &&
    popoverLine.includes('<div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="settings.html#settingsAlertsCard">') &&
    popoverLine.includes("<span>إدارة الإشعارات</span>") &&
    popoverLine.includes('id="notifDisableBtn"') &&
    popoverLine.includes("<span>تعطيل الإشعار</span>"),
    "shared-shell.js #notifPopover must remove #notifEnableBtn and display 'إدارة الإشعارات' and 'تعطيل الإشعار' side by side inside .notif-actions-row"
  );
  assert(
    baseCss.includes(".notif-actions-row{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;width:100%}"),
    "base.css must lay out .notif-actions-row on a single horizontal row"
  );
  assert(
    settingsJsSrc.includes("#settingsAlertsCard") && settingsJsSrc.includes("#prayerAlerts"),
    "settings.js must handle both #settingsAlertsCard and #prayerAlerts hashes"
  );

  // 2. Static checks: "تفاصيل الموقع والخصوصية" removed & approximate 2-decimal coords beside fetch method
  for (const [label, src] of [
    ["assets/js/location-hub.js", locHubSrc],
    ["assets/js/pages/settings.js", settingsJsSrc],
    ["settings.html", readText("settings.html")],
    ["index.html", readText("index.html")],
    ["assets/css/base.css", baseCss]
  ]) {
    assert(
      !src.includes("تفاصيل الموقع والخصوصية") &&
      !src.includes("locDetailsDisclosure") &&
      !src.includes("locPrivacyNotice") &&
      !src.includes("locOnlineGeocodeToggle"),
      `${label} must not contain removed 'تفاصيل الموقع والخصوصية' section or privacy disclosure controls`
    );
  }
  assert(
    !baseCss.includes(".loc-privacy-notice") && !baseCss.includes(".loc-details-body"),
    "base.css must remove dead .loc-privacy-* and .loc-details-* rules"
  );
  const locMetaBlockMatch = locHubSrc.match(/<div class="loc-current-meta">[\s\S]*?<\/div>/);
  const locMetaBlock = locMetaBlockMatch ? locMetaBlockMatch[0] : "";
  assert(
    locMetaBlock.includes('id="locCurrentBadge"') &&
    locMetaBlock.includes('id="locCurrentCoords"') &&
    locMetaBlock.includes("formatApproxCoords(loc.lat, loc.lng)"),
    "location-hub.js must render approximate coordinates (#locCurrentCoords via formatApproxCoords) beside #locCurrentBadge inside .loc-current-meta under #locCurrentCity"
  );

  // 3. Runtime checks: #notifBtn direct-enable vs popover toggle + immediate popover close on disable + approx coords
  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origNotification = globalThis.Notification;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origAlertPrefs = state.alertPrefs;
  const origStations = state.stations;
  const origLocation = state.location;
  const origLocationDialogOpen = state.locationDialogOpen;

  try {
    const bySelector = new Map();
    const register = (id, el = createMockElement(id)) => {
      bySelector.set(`#${id}`, el);
      return el;
    };
    const notifBtn = register("notifBtn");
    const notifIcon = register("notifIcon");
    const notifPopover = register("notifPopover");
    notifPopover.hidden = true;
    const notifStateBadge = register("notifStateBadge");
    const notifStatusText = register("notifStatusText");
    const notifDisableBtn = register("notifDisableBtn");
    const notifDefaultLocWarn = register("notifDefaultLocWarn");
    const notifRecoverySteps = register("notifRecoverySteps");
    const modalRoot = register("modalRoot");
    modalRoot.hidden = false;
    const locCurrentCity = register("locCurrentCity");
    const locCurrentBadge = register("locCurrentBadge");
    const locCurrentCoords = register("locCurrentCoords");
    register("snack");
    register("snackMsg");
    register("snackIcon");
    register("a11yStatus");

    globalThis.document = {
      querySelector(sel) { return bySelector.get(sel) || null; },
      querySelectorAll() { return []; },
      getElementById(id) { return bySelector.get(`#${id}`) || null; }
    };
    globalThis.localStorage = createMockStorage();
    let timerId = 1;
    globalThis.setTimeout = () => timerId++;
    globalThis.clearTimeout = () => {};

    let permRequestCount = 0;
    const MockNotif = function () {};
    MockNotif.permission = "default";
    MockNotif.requestPermission = async () => {
      permRequestCount++;
      MockNotif.permission = "granted";
      return "granted";
    };
    globalThis.Notification = MockNotif;
    globalThis.window = { Notification: MockNotif, location: { href: "https://amli.local/index.html" } };
    state.stations = [];
    state.alertPrefs = { enabled: true };

    // 3a. Not yet enabled (permission === "default"): clicking #notifBtn enables directly without opening #notifPopover
    syncNotifBtn();
    await handleNotifBtnClick({ stopPropagation() {} });
    assert(permRequestCount === 1, "Clicking #notifBtn while permission==='default' must request browser notification permission");
    assert(notifPopover.hidden === true, "Clicking #notifBtn while not yet enabled must NOT open #notifPopover");
    assert(notifBtn.getAttribute("aria-label") === "الإشعارات مفعّلة", "After enabling, #notifBtn aria-label must update to 'الإشعارات مفعّلة'");
    assert(notifBtn.classList.contains("is-active"), "After enabling, #notifBtn must gain .is-active visual state");

    // 3b. Now enabled (enabled=true & permission==='granted'): clicking #notifBtn opens/toggles #notifPopover
    await handleNotifBtnClick({ stopPropagation() {} });
    assert(notifPopover.hidden === false, "Clicking #notifBtn while enabled must open #notifPopover");
    assert(notifBtn.getAttribute("aria-expanded") === "true", "Opening #notifPopover must set #notifBtn aria-expanded='true'");
    assert(notifStateBadge.textContent === "مفعّلة", "Open #notifPopover badge must show 'مفعّلة'");
    assert(notifStatusText.textContent === "", "Verbose #notifStatusText must remain empty");

    // 3c. Clicking #notifDisableBtn disables notifications AND immediately closes #notifPopover
    handleNotifDisableClick({ stopPropagation() {} });
    assert(state.alertPrefs.enabled === false, "handleNotifDisableClick must set alertPrefs.enabled=false");
    assert(notifPopover.hidden === true, "Disabling notifications from #notifPopover must immediately close #notifPopover");
    assert(notifBtn.getAttribute("aria-expanded") === "false", "Closing #notifPopover on disable must set #notifBtn aria-expanded='false'");
    assert(notifBtn.getAttribute("aria-label") === "تفعيل الإشعارات", "Disabled #notifBtn aria-label must revert to 'تفعيل الإشعارات'");
    assert(!notifBtn.classList.contains("is-active"), "Disabled #notifBtn must remove .is-active");
    assert(notifDisableBtn.getAttribute("aria-pressed") === "true", "Disabled state must mark #notifDisableBtn aria-pressed='true'");

    // 3d. Disabled (alertPrefs.enabled=false, permission still 'granted'): clicking #notifBtn re-enables directly without opening popover
    await handleNotifBtnClick({ stopPropagation() {} });
    assert(state.alertPrefs.enabled === true, "Clicking #notifBtn while disabled must directly re-enable alertPrefs.enabled");
    assert(notifPopover.hidden === true, "Clicking #notifBtn while disabled must NOT open #notifPopover");
    assert(notifBtn.classList.contains("is-active"), "Re-enabling directly must restore .is-active on #notifBtn");

    // 3e. Approximate 2-decimal coordinates formatting & full-precision GPS preservation
    assert(formatApproxCoords(24.7136, 46.6753) === "24.71°, 46.68°", `formatApproxCoords(24.7136, 46.6753) must return '24.71°, 46.68°' (got '${formatApproxCoords(24.7136, 46.6753)}')`);
    assert(formatApproxCoords(31.891234, 47.213456) === "31.89°, 47.21°", `formatApproxCoords(31.891234, 47.213456) must return '31.89°, 47.21°'`);

    state.location = {
      lat: 24.713649,
      lng: 46.675296,
      cityAr: "الرياض",
      countryAr: "السعودية",
      tz: "Asia/Riyadh",
      source: "gps"
    };
    state.locationDialogOpen = true;
    syncLocationUI();
    assert(locCurrentCity.textContent === "الرياض — السعودية", `syncLocationUI must display city title (got '${locCurrentCity.textContent}')`);
    assert(locCurrentBadge.textContent === "GPS", `syncLocationUI must display fetch method badge 'GPS' (got '${locCurrentBadge.textContent}')`);
    assert(locCurrentCoords.textContent === "24.71°, 46.68°", `syncLocationUI must display approx 2-decimal coords '24.71°, 46.68°' (got '${locCurrentCoords.textContent}')`);
    assert(state.location.lat === 24.713649 && state.location.lng === 46.675296, "Full-precision GPS coordinates must remain untouched in state.location");

    // Keep unused references clean
    assert(notifIcon !== null && notifDefaultLocWarn !== null && notifRecoverySteps !== null, "Mock notification elements initialized");
  } finally {
    try { dismissToast(); } catch {}
    if (typeof coreHooks.scheduleNextStationAlert === "function") {
      try { coreHooks.scheduleNextStationAlert(new Date(), []); } catch {}
    }
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    if (origNotification === undefined) delete globalThis.Notification;
    else globalThis.Notification = origNotification;
    state.alertPrefs = origAlertPrefs;
    state.stations = origStations;
    state.location = origLocation;
    state.locationDialogOpen = origLocationDialogOpen;
  }

  // 4. Cache version lockstep v149+
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 149, `sw.js CACHE_NAME must be mafatih-m3-v149 or newer (got ${cacheVer})`);
  assert(!swSrc.includes("?v=148"), "sw.js must not contain stale ?v=148");
  const expectedQuery = `?v=${cacheVer}`;
  for (const htmlFile of htmlFiles) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
    assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
    assert(!htmlSrc.includes("?v=148"), `${htmlFile} must not contain stale ?v=148`);
  }

  // Ensure core-app.js has direct-enable handler wired
  assert(
    coreAppSrc.includes("async function handleNotifBtnClick(e)") &&
    coreAppSrc.includes('if ($("#notifBtn")) $("#notifBtn").onclick = handleNotifBtnClick;'),
    "core-app.js must wire #notifBtn onclick to handleNotifBtnClick"
  );

  return {
    name: "v149-fixes",
    ok: errors.length === 0,
    errors,
    summary: `Direct-enable #notifBtn vs #notifPopover ('إدارة الإشعارات' + 'تعطيل الإشعار' closing popover), removed 'تفاصيل الموقع والخصوصية', approx 2-decimal coords beside fetch method, and v${cacheVer} lockstep verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateV149Fixes();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
