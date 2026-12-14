import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  state,
  coreHooks,
  normalizeAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  syncNotifBtn,
  syncAlertPrefsUI,
  syncSettingsCalcSummary,
  getCalcMethodMeta,
  applyCalcSettingsUpdate,
  DEFAULT_CALC_SETTINGS
} from "../../assets/js/core-app.js";

function createMockElement(id = "", tag = "div") {
  const attrs = new Map();
  const children = [];
  return {
    id,
    tagName: tag.toUpperCase(),
    hidden: false,
    className: "",
    title: "",
    textContent: "",
    innerHTML: "",
    value: "",
    checked: false,
    dataset: {},
    children,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    appendChild(child) { children.push(child); return child; },
    querySelector(sel) {
      if (sel === 'optgroup[data-adhan-group="1"]') {
        return children.find(c => c.getAttribute("data-adhan-group") === "1") || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === "input[data-alert-key]") {
        return children.filter(c => c.hasAttribute("data-alert-key"));
      }
      return [];
    }
  };
}

function createMockDom() {
  const byId = new Map();
  const make = (id, tag = "div") => {
    const el = createMockElement(id, tag);
    byId.set(id, el);
    return el;
  };

  // Header & popover status elements
  make("notifBtn", "button");
  make("notifIcon", "svg");
  make("notifStateBadge", "span");
  make("notifStatusText", "p");
  make("notifRecoverySteps", "ol").hidden = true;
  make("notifDefaultLocWarn", "div").hidden = true;
  make("notifEnableBtn", "button").hidden = true;

  // Settings inline alerts card elements
  const alertsCard = make("settingsAlertsCard", "section");
  make("settingsNotifStateBadge", "span");
  make("settingsNotifStatusText", "p");
  make("settingsNotifRecoverySteps", "ol").hidden = true;
  make("settingsNotifDefaultLocWarn", "div").hidden = true;
  make("settingsNotifEnableBtn", "button").hidden = true;

  for (const [id, key] of [
    ["alertToggleFajr", "fajr"],
    ["alertToggleShuruq", "shuruq"],
    ["alertToggleDhuhr", "dhuhr"],
    ["alertToggleAsr", "asr"],
    ["alertToggleMaghrib", "maghrib"],
    ["alertToggleIsha", "isha"],
    ["alertToggleImsak", "imsak"],
    ["alertToggleMidnight", "midnight"],
    ["alertExtraStations", "extraStations"]
  ]) {
    const inp = make(id, "input");
    inp.setAttribute("data-alert-key", key);
    alertsCard.appendChild(inp);
  }
  make("alertPreOffsetSelect", "select");
  make("alertSoundSelect", "select");
  make("alertCacheStatus", "p").hidden = true;

  // Settings calc method summary
  make("settingsCalcMethodSummary", "span");

  return {
    byId,
    doc: {
      body: { dataset: { page: "settings" }, appendChild() {} },
      getElementById(id) { return byId.get(id) || null; },
      querySelector(sel) {
        if (typeof sel === "string" && sel.startsWith("#")) return byId.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll() { return []; },
      createElement(tag) { return createMockElement("", tag); }
    }
  };
}

function createMockStorage() {
  const map = new Map();
  return {
    map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

export async function validateSettingsAlertsCalc() {
  const errors = [];
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };

  // 1. Static checks on settings.html
  const settingsHtml = readText("settings.html");
  for (const id of [
    "settingsAlertsCard",
    "settingsNotifStateBadge",
    "settingsNotifEnableBtn",
    "settingsNotifDisableBtn",
    "notifMenuWrap",
    "settingsNotifDefaultLocWarn",
    "settingsNotifPickCityBtn",
    "settingsNotifRecoverySteps",
    "alertToggleFajr",
    "alertToggleShuruq",
    "alertToggleDhuhr",
    "alertToggleAsr",
    "alertToggleMaghrib",
    "alertToggleIsha",
    "alertToggleImsak",
    "alertToggleMidnight",
    "alertExtraStations",
    "alertPreOffsetSelect",
    "alertSoundSelect",
    "alertSoundPreviewBtn",
    "alertCacheStatus",
    "settingsCalcMethodRow",
    "settingsCalcMethodSummary",
    "settingsOpenCalcBtn"
  ]) {
    assert(settingsHtml.includes(`id="${id}"`), `settings.html must include #${id}`);
  }
  assert(!settingsHtml.includes('id="settingsNotifStatusText"'), "settings.html must NOT include removed #settingsNotifStatusText");
  assert(!settingsHtml.includes('id="settingsNotifAudioNote"'), "settings.html must NOT include removed #settingsNotifAudioNote");

  // Lazy-loading guardrail on settings.html & settings.js
  for (const lazyMod of ["location-hub.js", "astro-engine.js", "prayer-timing.js"]) {
    assert(!settingsHtml.includes(lazyMod), `settings.html must keep ${lazyMod} lazy-loaded (not referenced in HTML)`);
  }
  const settingsJs = readText("assets/js/pages/settings.js");
  for (const lazyMod of ["location-hub.js", "astro-engine.js", "prayer-timing.js"]) {
    assert(!settingsJs.includes(lazyMod), `assets/js/pages/settings.js must keep ${lazyMod} lazy-loaded`);
  }
  assert(settingsJs.includes("openCalcSettingsModal"), "assets/js/pages/settings.js must wire openCalcSettingsModal");
  assert(settingsJs.includes("#settingsOpenCalcBtn"), "assets/js/pages/settings.js must bind #settingsOpenCalcBtn");
  assert(settingsJs.includes("#settingsCalcMethodRow"), "assets/js/pages/settings.js must bind #settingsCalcMethodRow");
  assert(settingsJs.includes("#settingsAlertsCard"), "assets/js/pages/settings.js must handle #settingsAlertsCard hash focus/highlight");

  // 1b. WCAG 2.5.3 Label in Name check for #calcSwitchToLocBtn in location-hub.js & base.css
  const locationHubJs = readText("assets/js/location-hub.js");
  assert(
    /<button[^>]*id="calcSwitchToLocBtn"[^>]*>/.test(locationHubJs) &&
    !/<button[^>]*id="calcSwitchToLocBtn"[^>]*aria-label=/.test(locationHubJs),
    "#calcSwitchToLocBtn in location-hub.js must NOT use overriding aria-label (WCAG 2.5.3 Label in Name)"
  );
  assert(
    /<button[^>]*id="calcSwitchToLocBtn"[^>]*>[\s\S]*?<span class="calc-preview-loc">[\s\S]*?<span class="sr-only">[^<]*تغيير الموقع الجغرافي[^<]*<\/span>[\s\S]*?<\/button>/.test(locationHubJs),
    "#calcSwitchToLocBtn must keep visible .calc-preview-loc text before trailing .sr-only action context"
  );
  const baseCss = readText("assets/css/base.css");
  assert(
    /\.calc-preview-loc-btn\{[^}]*position:relative/.test(baseCss),
    "assets/css/base.css .calc-preview-loc-btn must declare position:relative so .sr-only clips cleanly"
  );

  // 2. Static checks on shared-shell.js (#notifPopover with side-by-side manage/disable buttons, no moved alert toggles)
  const sharedShell = readText("assets/js/shared-shell.js");
  assert(sharedShell.includes('id="notifPopover"'), "shared-shell.js must include #notifPopover");
  assert(sharedShell.includes('id="notifManageSettingsLink"') && sharedShell.includes('id="notifDisableBtn"') && !sharedShell.includes('id="notifEnableBtn"'), "shared-shell.js #notifPopover must include #notifManageSettingsLink and #notifDisableBtn without #notifEnableBtn");
  for (const movedId of ["notifPrayersDisclosure", "alertToggleFajr", "alertSoundSelect", "alertSoundPreviewBtn"]) {
    assert(!sharedShell.includes(movedId), `shared-shell.js must not contain moved control #${movedId}`);
  }

  // 3. Runtime tests: live calc summary sync, inline alerts sync, and permission/location states
  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origNotification = globalThis.Notification;
  const origNavigator = globalThis.navigator;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origCalcSettings = state.calcSettings;
  const origAlertPrefs = state.alertPrefs;
  const origLocation = state.location;

  const setNavigator = value => {
    Object.defineProperty(globalThis, "navigator", {
      value,
      configurable: true,
      writable: true
    });
  };

  try {
    const dom = createMockDom();
    const ls = createMockStorage();
    globalThis.document = dom.doc;
    globalThis.localStorage = ls;
    let fakeTimerId = 1;
    globalThis.setTimeout = () => fakeTimerId++;
    globalThis.clearTimeout = () => {};

    // 3a. applyCalcSettingsUpdate live-updates #settingsCalcMethodSummary without reload
    state.calcSettings = { ...DEFAULT_CALC_SETTINGS, method: "Jafari" };
    syncSettingsCalcSummary();
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Jafari").labelAr,
      "Initial #settingsCalcMethodSummary must display Jafari label"
    );

    applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS, method: "Tehran" });
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Tehran").labelAr,
      "applyCalcSettingsUpdate('Tehran') must immediately update #settingsCalcMethodSummary"
    );

    applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS, method: "UmmAlQura" });
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("UmmAlQura").labelAr,
      "applyCalcSettingsUpdate('UmmAlQura') must immediately update #settingsCalcMethodSummary"
    );

    applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS });
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Jafari").labelAr,
      "Resetting via applyCalcSettingsUpdate must restore default method label"
    );

    // 3b. syncAlertPrefsUI updates toggles, pre-alert offset, and Adhan clip optgroup inside #settingsAlertsCard
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      fajr: true,
      shuruq: false,
      maghrib: true,
      extraStations: true,
      preAlertMinutes: 10,
      soundMode: "adhan_najaf"
    });
    syncAlertPrefsUI();
    assert(dom.byId.get("alertToggleFajr").checked === true, "syncAlertPrefsUI must check #alertToggleFajr");
    assert(dom.byId.get("alertToggleShuruq").checked === false, "syncAlertPrefsUI must uncheck #alertToggleShuruq");
    assert(dom.byId.get("alertToggleMaghrib").checked === true, "syncAlertPrefsUI must check #alertToggleMaghrib");
    assert(dom.byId.get("alertExtraStations").checked === true, "syncAlertPrefsUI must check #alertExtraStations");
    assert(dom.byId.get("alertPreOffsetSelect").value === "10", "syncAlertPrefsUI must set #alertPreOffsetSelect to 10");
    assert(dom.byId.get("alertSoundSelect").value === "adhan_najaf", "syncAlertPrefsUI must set #alertSoundSelect to adhan_najaf");
    assert(
      dom.byId.get("alertSoundSelect").children.some(c => c.getAttribute("data-adhan-group") === "1"),
      "syncAlertPrefsUI must populate Adhan optgroup in #alertSoundSelect"
    );

    // 3c. syncNotifBtn mirrors permission status & default-location warning to both #notifPopover and #settingsAlertsCard
    state.location = { cityAr: "العمارة", lat: 31.8356, lng: 47.1448, tz: "Asia/Baghdad", source: "default" };
    const MockNotifDefault = function () {};
    MockNotifDefault.permission = "default";
    globalThis.Notification = MockNotifDefault;
    globalThis.window = { location: { href: "https://amli.local/settings.html" }, Notification: MockNotifDefault };
    setNavigator({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 });
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifEnableBtn").hidden === false, "default permission must show #settingsNotifEnableBtn");
    assert(dom.byId.get("settingsNotifDefaultLocWarn").hidden === false, "default city must show #settingsNotifDefaultLocWarn");
    assert(dom.byId.get("notifDefaultLocWarn").hidden === true, "default permission keeps compact #notifPopover default-loc warn hidden");

    MockNotifDefault.permission = "granted";
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifStateBadge").textContent === "مفعّلة", "granted permission must set #settingsNotifStateBadge to مفعّلة");
    assert(dom.byId.get("settingsNotifEnableBtn").hidden === false && dom.byId.get("settingsNotifEnableBtn").getAttribute("aria-pressed") === "true", "granted permission must keep #settingsNotifEnableBtn visible with aria-pressed='true' alongside #settingsNotifDisableBtn");
    assert(dom.byId.get("notifDefaultLocWarn").hidden === false, "granted + default city must show #notifDefaultLocWarn");

    state.location = { cityAr: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifDefaultLocWarn").hidden === true, "custom city must hide #settingsNotifDefaultLocWarn");
    assert(dom.byId.get("notifDefaultLocWarn").hidden === true, "custom city must hide #notifDefaultLocWarn");

    // iOS Safari unsupported Notification recovery instructions mirrored to settings card
    delete globalThis.Notification;
    globalThis.window = { location: { href: "https://amli.local/settings.html" } };
    setNavigator({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5
    });
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifRecoverySteps").hidden === false, "iOS Safari must show #settingsNotifRecoverySteps");
    assert(dom.byId.get("settingsNotifRecoverySteps").innerHTML.includes("إضافة إلى الشاشة الرئيسية"), "iOS Safari #settingsNotifRecoverySteps must include Add to Home Screen guidance");

    // 4. Cache bust v133 check
    const swSrc = readText("sw.js");
    const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
    const cacheVer = swMatch ? Number(swMatch[1]) : 0;
    assert(cacheVer >= 133, `sw.js CACHE_NAME must be mafatih-m3-v133 or newer (got ${cacheVer})`);
    assert(!swSrc.includes(`?v=${cacheVer - 1}`), `sw.js must not contain stale ?v=${cacheVer - 1}`);
    for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
      const htmlSrc = readText(htmlFile);
      assert(htmlSrc.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
      assert(!htmlSrc.includes(`?v=${cacheVer - 1}`), `${htmlFile} must not contain stale ?v=${cacheVer - 1}`);
    }
  } finally {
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
    if (origNavigator === undefined) delete globalThis.navigator;
    else setNavigator(origNavigator);
    state.calcSettings = origCalcSettings;
    state.alertPrefs = origAlertPrefs;
    state.location = origLocation;
  }

  return {
    name: "settings-alerts-calc",
    ok: errors.length === 0,
    errors,
    summary: "Inline #settingsAlertsCard controls, Prayer Calculation row + lazy openCalcSettingsModal wiring, live applyCalcSettingsUpdate summary sync, compact #notifPopover link, and v133 cache bust verified"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateSettingsAlertsCalc();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
    process.exit(0);
  }
  console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
  process.exit(1);
}
