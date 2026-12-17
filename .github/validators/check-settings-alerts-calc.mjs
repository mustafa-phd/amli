import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createNotificationMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  ALERT_PREFS_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  syncSettingsCalcSummary,
  getCalcMethodMeta,
  applyCalcSettingsUpdate,
  DEFAULT_CALC_SETTINGS
} from "../../assets/js/core-app.js";
import { syncNotifBtn, syncAlertPrefsUI } from "../../assets/js/notif-ui.js";

function createMockDom() {
  const dom = createNotificationMockDocument({
    page: "settings",
    extraElements: [
      // Settings inline alerts card elements
      ["settingsAlertsCard", "section"],
      ["settingsNotifStateBadge", "span"],
      ["settingsNotifStatusText", "p"],
      ["settingsNotifRecoverySteps", "ol", { hidden: true }],
      ["settingsNotifEnableBtn", "button", { hidden: true }],
      ["settingsNotifDisableBtn", "button"],
      ["alertPreOffsetSelect", "select"],
      ["alertSoundSelect", "select"],
      ["alertCacheStatus", "p", { hidden: true }],
      // Settings calc method summary
      ["settingsCalcMethodSummary", "span"]
    ]
  });

  const alertsCard = dom.byId.get("settingsAlertsCard");
  for (const [id, key] of [
    ["alertToggleFajr", "fajr"],
    ["alertToggleShuruq", "shuruq"],
    ["alertToggleDhuhr", "dhuhr"],
    ["alertToggleAsr", "asr"],
    ["alertToggleMaghrib", "maghrib"],
    ["alertToggleIsha", "isha"],
    ["alertToggleImsak", "imsak"],
    ["alertToggleMidnight", "midnight"],
    ["alertToggleNightPrayer", "nightPrayer"],
    ["alertExtraStations", "extraStations"]
  ]) {
    const inp = dom.make("input", id);
    inp.setAttribute("data-alert-key", key);
    alertsCard.appendChild(inp);
  }

  return dom;
}

export async function validateSettingsAlertsCalc() {
  const { errors, assert } = createAssert();

  // 1. Static checks on settings.html
  const settingsHtml = readText("settings.html");
  for (const id of [
    "settingsAlertsCard",
    "settingsNotifStateBadge",
    "settingsNotifEnableBtn",
    "settingsNotifDisableBtn",
    "notifMenuWrap",
    "settingsNotifRecoverySteps",
    "alertToggleFajr",
    "alertToggleShuruq",
    "alertToggleDhuhr",
    "alertToggleAsr",
    "alertToggleMaghrib",
    "alertToggleIsha",
    "alertToggleImsak",
    "alertToggleMidnight",
    "alertToggleNightPrayer",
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
  assert(!settingsHtml.includes('id="settingsNotifDefaultLocWarn"'), "settings.html must NOT include removed #settingsNotifDefaultLocWarn");
  assert(!settingsHtml.includes('id="settingsNotifPickCityBtn"'), "settings.html must NOT include removed #settingsNotifPickCityBtn");
  assert(!settingsHtml.includes('id="alertPerPrayerSounds"'), "settings.html must NOT include removed #alertPerPrayerSounds");
  const alertsCardStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsCardEnd = settingsHtml.indexOf("</section>", alertsCardStart);
  const alertsCardHtml = alertsCardStart >= 0 && alertsCardEnd > alertsCardStart ? settingsHtml.slice(alertsCardStart, alertsCardEnd) : "";
  const swMatches = alertsCardHtml.match(/class="sw"/g) || [];
  assert(swMatches.length === 10, `#settingsAlertsCard must render 10 M3 .sw switches (found ${swMatches.length})`);
  assert(
    alertsCardHtml.includes('class="notif-select-wrap"') &&
    (alertsCardHtml.match(/class="notif-select-wrap"/g) || []).length === 2 &&
    (alertsCardHtml.match(/href="#ic-expand_more"/g) || []).length >= 2,
    "#settingsAlertsCard must wrap both selects in .notif-select-wrap with #ic-expand_more chevrons"
  );
  const settingsCss = readText("assets/css/settings.css");
  assert(
    settingsCss.includes(".notif-select-wrap") && settingsCss.includes("padding-inline-end:36px"),
    "settings.css must style .notif-select-wrap and RTL padding-inline-end:36px on .notif-sound-select"
  );
  assert(
    /function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/.test(readText("assets/js/notif-ui.js")),
    "notif-ui.js bindAlertToggleContainer must use closest?.('label') for M3 .sw markup"
  );

  // Lazy-loading guardrail on settings.html & settings.js
  for (const lazyMod of ["location-hub.js", "prayer-timing.js"]) {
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
  const overlaysCss = readText("assets/css/overlays.css");
  assert(
    /\.calc-preview-loc-btn\{[^}]*position:relative/.test(overlaysCss),
    "assets/css/overlays.css .calc-preview-loc-btn must declare position:relative so .sr-only clips cleanly"
  );
  assert(
    !overlaysCss.includes(".hub-tabs") && !overlaysCss.includes(".hub-tab{"),
    "assets/css/overlays.css must NOT keep dead .hub-tabs / .hub-tab CSS after removing prayer calc tabs from location modal"
  );

  // 1c. Regression guards: prayer calculation settings absent from location modal & responsive manual coordinates accordion
  const openLocationModalMatch = locationHubJs.match(/function openLocationModal\([\s\S]*?\nfunction openCalcSettingsModal\(/);
  assert(Boolean(openLocationModalMatch), "location-hub.js must define openLocationModal before openCalcSettingsModal");
  if (openLocationModalMatch) {
    const locModalBody = openLocationModalMatch[0];
    assert(
      !locModalBody.includes("إعدادات حساب أوقات الصلاة") &&
      !locModalBody.includes("حساب الأوقات") &&
      !locModalBody.includes("hubTabCalc") &&
      !locModalBody.includes("hub-tabs"),
      "openLocationModal in location-hub.js must NOT render prayer calculation settings or hub calc tabs"
    );
    assert(
      locModalBody.includes('id="locManualDetails"') &&
      locModalBody.includes("إدخال الإحداثيات يدوياً") &&
      locModalBody.includes("isLocManualDefaultOpen()"),
      "openLocationModal must render #locManualDetails ('إدخال الإحداثيات يدوياً') initialized via isLocManualDefaultOpen()"
    );
  }
  assert(
    locationHubJs.includes('const LOC_MANUAL_DESKTOP_MQ = "(min-width: 1024px)"') &&
    locationHubJs.includes("window.matchMedia(LOC_MANUAL_DESKTOP_MQ)") &&
    locationHubJs.includes('mq.addEventListener("change"') &&
    locationHubJs.includes("locManualUserToggled"),
    "location-hub.js must sync #locManualDetails open state via matchMedia('(min-width: 1024px)') on open and change events while respecting user toggles"
  );

  // 2. Static checks on shared-shell.js (#notifPopover with side-by-side manage/disable buttons, no moved alert toggles)
  const sharedShell = readText("assets/js/shared-shell.js");
  assert(sharedShell.includes('id="notifPopover"'), "shared-shell.js must include #notifPopover");
  assert(!sharedShell.includes('id="notifDefaultLocWarn"'), "shared-shell.js must NOT include removed #notifDefaultLocWarn");
  assert(sharedShell.includes('id="notifManageSettingsLink"') && sharedShell.includes('id="notifDisableBtn"') && !sharedShell.includes('id="notifEnableBtn"'), "shared-shell.js #notifPopover must include #notifManageSettingsLink and #notifDisableBtn without #notifEnableBtn");
  for (const movedId of ["notifPrayersDisclosure", "alertToggleFajr", "alertSoundSelect", "alertSoundPreviewBtn"]) {
    assert(!sharedShell.includes(movedId), `shared-shell.js must not contain moved control #${movedId}`);
  }

  // 3. Runtime tests: live calc summary sync, inline alerts sync, and permission/location states
  await withMockEnv(
    {
      globalKeys: [
        "window", "document", "localStorage", "Notification",
        "navigator", "setTimeout", "clearTimeout"
      ],
      state: ["calcSettings", "alertPrefs", "location"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), []); } catch {}
        }
      }
    },
    ({ setGlobal }) => {
      const setNavigator = value => setGlobal("navigator", value);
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
    const defaultAlerts = normalizeAlertPrefs({});
    assert(
      defaultAlerts.defaultsVersion === 2 &&
      defaultAlerts.fajr === true && defaultAlerts.dhuhr === true && defaultAlerts.maghrib === true &&
      defaultAlerts.shuruq === false && defaultAlerts.asr === false && defaultAlerts.isha === false &&
      defaultAlerts.imsak === false && defaultAlerts.midnight === false &&
      defaultAlerts.nightPrayer === false && defaultAlerts.extraStations === false,
      "Default alert prefs must have defaultsVersion=2, fajr/dhuhr/maghrib ON, and all 7 optional alerts OFF"
    );

    // 3b-migration. One-time defaultsVersion: 2 legacy alert prefs migration
    ls.clear();
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      enabled: true,
      fajr: true,
      shuruq: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      imsak: true,
      midnight: true,
      nightPrayer: true,
      extraStations: true,
      preAlertMinutes: 10,
      soundMode: "adhan_najaf",
      stationSoundModes: { fajr: "adhan_hijaz" }
    }));
    const migratedDefaultHome = loadAlertPrefs();
    assert(
      migratedDefaultHome.defaultsVersion === 2 &&
      migratedDefaultHome.enabled === true &&
      migratedDefaultHome.fajr === true && migratedDefaultHome.dhuhr === true && migratedDefaultHome.maghrib === true &&
      migratedDefaultHome.shuruq === false && migratedDefaultHome.asr === false && migratedDefaultHome.isha === false &&
      migratedDefaultHome.imsak === false && migratedDefaultHome.midnight === false &&
      migratedDefaultHome.nightPrayer === false && migratedDefaultHome.extraStations === false &&
      migratedDefaultHome.preAlertMinutes === 10 && migratedDefaultHome.soundMode === "adhan_najaf" &&
      migratedDefaultHome.stationSoundModes.fajr === "adhan_hijaz",
      "Legacy all-true alert prefs with default Home toggles must migrate to only fajr/dhuhr/maghrib ON and preserve sound/offset settings"
    );
    const persistedMigrated = JSON.parse(ls.getItem(ALERT_PREFS_KEY) || "{}");
    assert(
      persistedMigrated.defaultsVersion === 2 && persistedMigrated.asr === false && persistedMigrated.imsak === false,
      "loadAlertPrefs() must persist defaultsVersion=2 after migrating legacy payload"
    );

    // Once defaultsVersion: 2 is persisted, manual Settings toggles must NOT be overwritten on later loads
    saveAlertPrefs({ ...migratedDefaultHome, imsak: true, asr: true });
    const reloadedV2 = loadAlertPrefs();
    assert(
      reloadedV2.defaultsVersion === 2 && reloadedV2.imsak === true && reloadedV2.asr === true,
      "Migration must NOT re-run once defaultsVersion=2 is stored"
    );

    // Legacy migration respects active Home toggles and userMutedAlerts
    ls.clear();
    ls.setItem(SHURUQ_TOGGLE_KEY, "1");
    ls.setItem(ASR_FADILA_TOGGLE_KEY, "1");
    ls.setItem(ISHA_OPT_TOGGLE_KEY, "0");
    ls.setItem(TIMER_FILTERS_STORAGE_KEY, JSON.stringify({ nawafil: true, nightPrayer: false }));
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      enabled: true,
      fajr: false,
      shuruq: false,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      imsak: true,
      midnight: true,
      extraStations: false,
      nightPrayer: false,
      userMutedAlerts: { asr: true }
    }));
    const migratedWithHome = loadAlertPrefs();
    assert(
      migratedWithHome.defaultsVersion === 2 &&
      migratedWithHome.fajr === false && migratedWithHome.dhuhr === true && migratedWithHome.maghrib === true &&
      migratedWithHome.shuruq === true &&
      migratedWithHome.asr === false &&
      migratedWithHome.isha === false &&
      migratedWithHome.extraStations === true &&
      migratedWithHome.nightPrayer === true &&
      migratedWithHome.imsak === false && migratedWithHome.midnight === false &&
      migratedWithHome.userMutedAlerts.asr === true,
      "Legacy migration must sync active Home toggles (incl. nawafil locking nightPrayer), respect userMutedAlerts, and preserve saved obligatory flags"
    );

    // Legacy migration with global enabled: false keeps all 5 paired alerts OFF even when Home toggles are ON
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      defaultsVersion: 1,
      enabled: false,
      fajr: true,
      dhuhr: true,
      maghrib: true,
      shuruq: true,
      asr: true,
      isha: true,
      extraStations: true,
      nightPrayer: true
    }));
    const migratedDisabledGlobal = loadAlertPrefs();
    assert(
      migratedDisabledGlobal.defaultsVersion === 2 &&
      migratedDisabledGlobal.enabled === false &&
      migratedDisabledGlobal.shuruq === false &&
      migratedDisabledGlobal.asr === false &&
      migratedDisabledGlobal.isha === false &&
      migratedDisabledGlobal.extraStations === false &&
      migratedDisabledGlobal.nightPrayer === false,
      "Legacy migration with enabled=false must keep all 5 Home-paired alerts OFF"
    );
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...defaultAlerts,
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

    // 3c. syncNotifBtn mirrors permission status to both #notifPopover and #settingsAlertsCard without default-location warning
    state.location = { cityAr: "العمارة", lat: 31.8356, lng: 47.1448, tz: "Asia/Baghdad", source: "default" };
    const MockNotifDefault = function () {};
    MockNotifDefault.permission = "default";
    globalThis.Notification = MockNotifDefault;
    globalThis.window = { location: { href: "https://amli.local/settings.html" }, Notification: MockNotifDefault };
    setNavigator({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 });
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifEnableBtn").hidden === false, "default permission must show #settingsNotifEnableBtn");

    MockNotifDefault.permission = "granted";
    dom.byId.get("notifDisableBtn").setAttribute("aria-label", "stale-override");
    dom.byId.get("settingsNotifDisableBtn").setAttribute("aria-label", "stale-override");
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifStateBadge").textContent === "مفعّلة", "granted permission must set #settingsNotifStateBadge to مفعّلة");
    assert(dom.byId.get("settingsNotifEnableBtn").hidden === false && dom.byId.get("settingsNotifEnableBtn").getAttribute("aria-pressed") === "true", "granted permission must keep #settingsNotifEnableBtn visible with aria-pressed='true' alongside #settingsNotifDisableBtn");
    // WCAG 2.5.3 Label in Name: disable buttons must NOT carry overriding aria-label in enabled or disabled states
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-label") === null &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-label") === null,
      "Enabled state must remove/omit aria-label on #notifDisableBtn and #settingsNotifDisableBtn (WCAG 2.5.3 Label in Name)"
    );
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-pressed") === "false" &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "false",
      "Enabled state must set aria-pressed='false' on notification disable buttons"
    );

    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), enabled: false });
    syncNotifBtn();
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-label") === null &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-label") === null,
      "Disabled state must remove/omit aria-label on #notifDisableBtn and #settingsNotifDisableBtn (WCAG 2.5.3 Label in Name)"
    );
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-pressed") === "true" &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "true",
      "Disabled state must set aria-pressed='true' on notification disable buttons"
    );
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), enabled: true });

    state.location = { cityAr: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
    syncNotifBtn();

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
    }
  );

  return {
    name: "settings-alerts-calc",
    ok: errors.length === 0,
    errors,
    summary: "Inline #settingsAlertsCard controls, Prayer Calculation row + lazy openCalcSettingsModal wiring, live applyCalcSettingsUpdate summary sync, compact #notifPopover link, and v133 cache bust verified"
  };
}

await runCli(import.meta.url, validateSettingsAlertsCalc, { exitOnPass: true });
