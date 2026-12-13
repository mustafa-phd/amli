import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {
  ROOT,
  STATIC_HTML_PAGES,
  readAllHtmlPages,
  readAppJs,
  readStylesCss,
  readSwJs,
} from "./helpers/app_sources.js";

function loadIpGeoRuntime({ initialStorage = {}, initialLocation = null, onlineGeocodingEnabled = true, navigatorOnline = true } = {}) {
  const appJs = readAppJs();

  const normStart = appJs.indexOf("function normAr(");
  const normEnd = appJs.indexOf("function precomputeSearchFields(");
  const defaultStart = appJs.indexOf("const DEFAULT_LOCATION = {");
  const defaultEnd = appJs.indexOf("const INITIAL_LOCATION = readSavedLocation();");
  const catalogStart = appJs.indexOf("/* Offline City Catalog, Geolocation & Location Picker Dialog */");
  const catalogEnd = appJs.indexOf("function syncLocationUI(");
  const ipStart = appJs.indexOf("function showLocationDialogGpsError(");
  const ipEnd = appJs.indexOf("function isCitySelected(");

  assert.ok(normStart !== -1 && normEnd > normStart, "Could not locate normAr block");
  assert.ok(defaultStart !== -1 && defaultEnd > defaultStart, "Could not locate DEFAULT_LOCATION block");
  assert.ok(catalogStart !== -1 && catalogEnd > catalogStart, "Could not locate city catalog block");
  assert.ok(ipStart !== -1 && ipEnd > ipStart, "Could not locate IP geolocation & GPS fallback block");

  const store = new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };

  const domElements = {
    "#modalRoot": { hidden: false },
    "#locGpsError": { hidden: true, textContent: "" },
    "#locIpStatus": { hidden: true, textContent: "" },
    "#locSearchInput": { focus() {} },
  };
  const appliedUpdates = [];
  const toasts = [];
  const announcements = [];
  let openedLocationModal = 0;
  let syncCalls = 0;

  const state = {
    cities: [],
    location: initialLocation || {
      lat: 31.8356,
      lng: 47.1449,
      cityAr: "العمارة",
      countryAr: "العراق",
      tz: "Asia/Baghdad",
      source: "default",
    },
    coords: { lat: 31.8356, lng: 47.1449 },
    gpsLoading: false,
    locationDialogOpen: true,
    onlineGeocodingEnabled,
  };

  const sandbox = {
    localStorage,
    state,
    $: (sel) => domElements[sel] || null,
    navigator: { onLine: navigatorOnline, geolocation: undefined },
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: null,
    toast: (msg) => toasts.push(msg),
    announceStatus: (msg) => announcements.push(msg),
    syncLocationUI: () => { syncCalls += 1; },
    openLocationModal: () => { openedLocationModal += 1; },
    closeModal: () => { domElements["#modalRoot"].hidden = true; },
    reverseGeocodeNominatim: () => Promise.resolve(null),
    applyLocationUpdate: (loc, opts) => {
      state.location = { ...loc };
      state.coords = { lat: loc.lat, lng: loc.lng };
      appliedUpdates.push({ loc: { ...loc }, opts: { ...opts } });
      return true;
    },
    exports: null,
  };

  const code = [
    appJs.slice(normStart, normEnd),
    appJs.slice(defaultStart, defaultEnd),
    appJs.slice(catalogStart, catalogEnd),
    appJs.slice(ipStart, ipEnd),
    `exports = {
      VALID_LOCATION_SOURCES,
      IP_GEOLOCATION_ENDPOINT,
      getLocationSourceLabel,
      hasSavedLocationPreference,
      parseIpGeolocationPayload,
      resolveIpLocationToRecord,
      detectLocationByIp,
      autoDetectLocationByIpIfUnset,
      handleGpsUnavailableWithIpFallback,
      requestGPS,
      ipGeoRuntime,
    };`,
  ].join("\n");

  vm.runInNewContext(code, sandbox);
  return {
    ...sandbox.exports,
    sandbox,
    state,
    store,
    domElements,
    appliedUpdates,
    toasts,
    announcements,
    getOpenedLocationModal: () => openedLocationModal,
    getSyncCalls: () => syncCalls,
  };
}

test("Phase 5 Qibla modal cleanup removes manual rotation and location card from app.js and styles.css", () => {
  const appJs = readAppJs();
  const css = readStylesCss();

  const dialogStart = appJs.indexOf("function openQiblaDialog(");
  const dialogEnd = appJs.indexOf("if ($(\"#qiblaBtn\"))", dialogStart);
  assert.ok(dialogStart !== -1 && dialogEnd > dialogStart, "Could not locate openQiblaDialog()");
  const dialogSlice = appJs.slice(dialogStart, dialogEnd);

  // Must be removed
  for (const forbidden of [
    "qiblaManualCtrl",
    "qiblaManualSlider",
    "qiblaManualResetBtn",
    "qiblaLocCard",
    "qiblaLocName",
    "qiblaLocSourceBadge",
    "qiblaLocCoords",
    "qiblaGpsBtn",
    "manualHeading",
    "manualInteracted",
  ]) {
    assert.equal(appJs.includes(forbidden), false, `app.js must not contain removed Qibla symbol '${forbidden}'`);
  }

  for (const forbiddenCss of [".qibla-manual-ctrl", ".qibla-manual-slider", ".qibla-loc-card", ".qibla-gps-btn"]) {
    assert.equal(css.includes(forbiddenCss), false, `styles.css must not contain removed Qibla CSS '${forbiddenCss}'`);
  }

  // Must be preserved
  for (const required of [
    'id="qiblaCompassSvg"',
    'id="qiblaDialGroup"',
    ">شمال<",
    ">شرق<",
    ">جنوب<",
    ">غرب<",
    'id="qiblaKaabaMarker"',
    'id="qiblaKaabaDegLabel"',
    'id="qiblaDegreeVal"',
    'id="qiblaCardinalVal"',
    'id="qiblaHeadingVal"',
    'id="qiblaHeadingCardinal"',
    'id="qiblaHeadingArrow"',
    'id="qiblaNoticeBox"',
    'id="qiblaEnableSensorBtn"',
  ]) {
    assert.ok(dialogSlice.includes(required), `openQiblaDialog must preserve '${required}'`);
  }
});

test("Phase 5 Responsive Material 3 Navigation Rail rules and 6-page HTML parity", () => {
  const css = readStylesCss();
  const pages = readAllHtmlPages();

  assert.match(css, /@media\s*\(min-width:\s*840px\)/, "styles.css must transform nav into rail at >=840px");
  assert.match(css, /--nav-rail-w:\s*\d+px/, "styles.css must define --nav-rail-w");
  assert.match(css, /body\{padding-inline-start:var\(--nav-rail-w\)\}/, "styles.css must offset body via padding-inline-start");
  assert.match(css, /\.bottom-nav\{[^}]*inset-inline-start:0;inset-inline-end:auto;width:var\(--nav-rail-w\)/, "styles.css must pin rail to inline-start (right in RTL)");
  assert.match(css, /\.bottom-nav-link\s+\.nav-indicator\{/, "styles.css must style M3 pill .nav-indicator");

  for (const file of STATIC_HTML_PAGES) {
    const html = pages[file];
    const indicatorCount = (html.match(/class="nav-indicator"/g) || []).length;
    assert.equal(indicatorCount, 5, `${file} must wrap all 5 navigation icons in .nav-indicator`);
  }
});

test("Phase 5 automatic IP geolocation has no dedicated IP button/toggle and keeps 100% static assets", () => {
  const appJs = readAppJs();
  const wrangler = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
  const sw = readSwJs();

  assert.doesNotMatch(wrangler, /"main"\s*:/, "wrangler.jsonc must remain 100% static assets");
  assert.doesNotMatch(appJs, /\/api\//, "app.js must not call any /api/ endpoint");
  assert.doesNotMatch(appJs, /id="locIpBtn"|id="detectIpBtn"|تحديد.*عبر IP<\/span><\/button>/, "Must NOT add a dedicated IP geolocation button or toggle");

  const cacheMatch = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 59, `Expected CACHE_NAME >= mafatih-m3-v59, got ${cacheMatch?.[0]}`);
});

test("Phase 5 IP geolocation parses payload, matches nearest Arabic catalog city, and auto-runs only when no saved location exists", async () => {
  // 1. Fresh user (no saved location) -> autoDetectLocationByIpIfUnset applies nearest Arabic city (Baghdad)
  const fresh = loadIpGeoRuntime();
  assert.equal(fresh.getLocationSourceLabel("ip"), "موقع تقريبي (IP)");
  assert.equal(fresh.hasSavedLocationPreference(), false);

  const mockFetchBaghdad = async () => ({
    ok: true,
    json: async () => ({
      latitude: "33.315",
      longitude: "44.366",
      city: "Baghdad",
      country: "Iraq",
      timezone: "Asia/Baghdad",
    }),
  });

  const detected = await fresh.autoDetectLocationByIpIfUnset({ fetchImpl: mockFetchBaghdad });
  assert.ok(detected, "Expected IP geolocation to resolve a location for fresh user");
  assert.equal(detected.source, "ip");
  assert.equal(detected.cityAr, "بغداد");
  assert.equal(detected.countryAr, "العراق");
  assert.equal(fresh.appliedUpdates.length, 1);

  // 2. Returning user with saved location -> autoDetectLocationByIpIfUnset must NOT fetch or overwrite
  let fetchCalled = false;
  const returning = loadIpGeoRuntime({
    initialStorage: {
      mafatih_location: JSON.stringify({
        lat: 51.5074,
        lng: -0.1278,
        cityAr: "لندن",
        countryAr: "المملكة المتحدة",
        tz: "Europe/London",
        source: "catalog",
      }),
    },
    initialLocation: {
      lat: 51.5074,
      lng: -0.1278,
      cityAr: "لندن",
      countryAr: "المملكة المتحدة",
      tz: "Europe/London",
      source: "catalog",
    },
  });
  const skipped = await returning.autoDetectLocationByIpIfUnset({
    fetchImpl: async () => {
      fetchCalled = true;
      return { ok: true, json: async () => ({ latitude: "33.3", longitude: "44.3" }) };
    },
  });
  assert.equal(skipped, null);
  assert.equal(fetchCalled, false, "Must not fetch IP geolocation when user already has saved location");
});

test("Phase 5 GPS failure automatically falls back to client-side IP geolocation and degrades gracefully offline", async () => {
  // 1. GPS unavailable/denied + IP geolocation succeeds -> updates location and shows Arabic IP status
  const ctx = loadIpGeoRuntime();
  ctx.sandbox.fetch = async () => ({
    ok: true,
    json: async () => ({
      latitude: "51.5074",
      longitude: "-0.1278",
      city: "London",
      country: "United Kingdom",
      timezone: "Europe/London",
    }),
  });
  ctx.sandbox.navigator.geolocation = {
    getCurrentPosition(_ok, err) {
      err({ code: 1, message: "denied" });
    },
  };

  ctx.requestGPS(true, { fromDialog: true });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(ctx.appliedUpdates.length, 1);
  assert.equal(ctx.state.location.source, "ip");
  assert.equal(ctx.state.location.cityAr, "لندن");
  assert.equal(ctx.domElements["#locIpStatus"].hidden, false, "#locIpStatus must be shown on IP fallback");
  assert.match(ctx.domElements["#locIpStatus"].textContent, /IP/, "IP fallback status must mention IP");
  assert.equal(ctx.domElements["#locGpsError"].hidden, true, "#locGpsError should remain hidden when IP fallback succeeds");

  // 2. Offline / network failure -> does not throw and falls back cleanly to #locGpsError
  const offlineCtx = loadIpGeoRuntime({ navigatorOnline: false });
  offlineCtx.sandbox.fetch = async () => {
    throw new Error("Network offline");
  };
  offlineCtx.sandbox.navigator.geolocation = undefined;

  assert.doesNotThrow(() => offlineCtx.requestGPS(true, { fromDialog: true }));
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(offlineCtx.appliedUpdates.length, 0);
  assert.equal(offlineCtx.domElements["#locGpsError"].hidden, false, "#locGpsError must be displayed when both GPS and IP fail");
  assert.equal(offlineCtx.domElements["#locIpStatus"].hidden, true);
});
