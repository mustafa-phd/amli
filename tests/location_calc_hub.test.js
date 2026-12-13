import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CITIES_JSON_PATH = path.join(ROOT, "data", "cities.json");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const SW_PATH = path.join(ROOT, "sw.js");

function loadUnifiedHubHelpers() {
  const html = loadAppSources().combined;
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const normStart = html.indexOf("function normAr(");
  const normEnd = html.indexOf("function precomputeSearchFields(");
  assert.ok(normStart !== -1 && normEnd > normStart, "Could not locate normAr helpers");

  const defaultStart = html.indexOf("const DEFAULT_LOCATION = {");
  const defaultEnd = html.indexOf("const INITIAL_LOCATION = readSavedLocation();");
  assert.ok(defaultStart !== -1 && defaultEnd > defaultStart, "Could not locate location persistence helpers");

  const catalogStart = html.indexOf("/* Offline City Catalog, Geolocation & Location Picker Dialog */");
  const catalogEnd = html.indexOf("function syncLocationUI(");
  assert.ok(catalogStart !== -1 && catalogEnd > catalogStart, "Could not locate city catalog helpers");

  const calcStart = html.indexOf("const CALC_SETTINGS_KEY = ");
  const calcEnd = html.indexOf("function getPrayerPeriodBucket(");
  assert.ok(calcStart !== -1 && calcEnd > calcStart, "Could not locate calc helpers");

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  const sandbox = {
    window: {},
    self: {},
    PrayerTiming,
    Date,
    Math,
    Array,
    Number,
    String,
    Boolean,
    Object,
    Set,
    Map,
    JSON,
    Intl,
    localStorage,
    state: {
      cities: [],
      location: null,
      coords: { lat: 31.8356, lng: 47.1449 },
      calcSettings: null,
      onlineGeocodingEnabled: true,
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;

  const code = `
    ${adhanSrc}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    ${html.slice(normStart, normEnd)}
    ${html.slice(defaultStart, defaultEnd)}
    ${html.slice(catalogStart, catalogEnd)}
    ${html.slice(calcStart, calcEnd)}
    moduleExports = {
      LOCATION_SETTINGS_KEY,
      DEFAULT_LOCATION,
      readSavedLocation,
      readOnlineGeocodingEnabled,
      persistLocation,
      writeUnifiedLocationSettings,
      readCalcSettings,
      persistCalcSettings,
      cloneDefaultCalcSettings,
      normalizeCalcSettings,
      getCalcSettingsKey,
      indexCitiesCatalog,
      resolveTimezoneForCoords,
      extractNominatimPlace,
      isValidIanaTimeZone,
      getBaseTimes,
      state,
      localStorage,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("mafatih_location_settings persists and restores unified location, timezone, calc method, custom angles, high-lat rule, and geocoding consent", () => {
  const mod = loadUnifiedHubHelpers();
  assert.equal(mod.LOCATION_SETTINGS_KEY, "mafatih_location_settings");

  mod.state.location = {
    lat: 42.3223,
    lng: -83.1763,
    cityAr: "ديربورن",
    countryAr: "الولايات المتحدة",
    tz: "America/Detroit",
    source: "catalog",
  };
  mod.state.onlineGeocodingEnabled = false;
  mod.persistLocation(mod.state.location);

  mod.state.calcSettings = mod.persistCalcSettings({
    ...mod.cloneDefaultCalcSettings(),
    method: "Other",
    customAngles: { fajr: 17.5, maghrib: 4, isha: 15 },
    highLatitudeRule: "SeventhOfTheNight",
    madhab: "Hanafi",
  });

  const stored = JSON.parse(mod.localStorage.getItem("mafatih_location_settings"));
  assert.equal(stored.source, "catalog");
  assert.equal(stored.cityAr, "ديربورن");
  assert.equal(stored.lat, 42.3223);
  assert.equal(stored.lng, -83.1763);
  assert.equal(stored.tz, "America/Detroit");
  assert.equal(stored.method, "Other");
  assert.deepEqual(stored.customAngles, { fajr: 17.5, maghrib: 4, isha: 15 });
  assert.equal(stored.highLatitudeRule, "SeventhOfTheNight");
  assert.equal(stored.madhab, "Hanafi");
  assert.equal(stored.onlineGeocodingEnabled, false);

  // Clear legacy keys and confirm unified mafatih_location_settings alone restores everything
  mod.localStorage.removeItem("mafatih_location");
  mod.localStorage.removeItem("mafatih_coords");
  mod.localStorage.removeItem("mafatih_calc_settings");

  const restoredLoc = mod.readSavedLocation();
  const restoredCalc = mod.readCalcSettings();
  assert.equal(restoredLoc.cityAr, "ديربورن");
  assert.equal(restoredLoc.tz, "America/Detroit");
  assert.equal(restoredLoc.source, "catalog");
  assert.equal(restoredCalc.method, "Other");
  assert.deepEqual({ ...restoredCalc.customAngles }, { fajr: 17.5, maghrib: 4, isha: 15 });
  assert.equal(restoredCalc.highLatitudeRule, "SeventhOfTheNight");
  assert.equal(mod.readOnlineGeocodingEnabled(), false);
});

test("resolveTimezoneForCoords and extractNominatimPlace resolve valid IANA timezones for global cities and remote coordinates", () => {
  const mod = loadUnifiedHubHelpers();
  const cities = mod.indexCitiesCatalog(JSON.parse(fs.readFileSync(CITIES_JSON_PATH, "utf8")));
  mod.state.cities = cities;

  // Town in Iraq -> Asia/Baghdad
  const aliAlGharbi = mod.extractNominatimPlace({
    place_id: 9001,
    lat: "32.4631",
    lon: "46.6875",
    display_name: "علي الغربي، محافظة ميسان، العراق",
    address: { town: "علي الغربي", state: "ميسان", country: "العراق" },
  });
  assert.equal(aliAlGharbi.cityAr, "علي الغربي");
  assert.equal(aliAlGharbi.tz, "Asia/Baghdad");
  assert.equal(mod.isValidIanaTimeZone(aliAlGharbi.tz), true);

  // Manchester, UK -> Europe/London
  const manchester = mod.extractNominatimPlace({
    place_id: 9002,
    lat: "53.4808",
    lon: "-2.2426",
    display_name: "مانشستر، المملكة المتحدة",
    address: { city: "مانشستر", country: "المملكة المتحدة" },
  });
  assert.equal(manchester.tz, "Europe/London");

  // Ann Arbor, Michigan -> America/Detroit
  assert.equal(mod.resolveTimezoneForCoords(42.2808, -83.743, "الولايات المتحدة", cities), "America/Detroit");

  // Remote mid-Pacific coordinate -> valid Etc/GMT fallback
  const pacificTz = mod.resolveTimezoneForCoords(0, -150, "", cities);
  assert.equal(pacificTz, "Etc/GMT+10");
  assert.equal(mod.isValidIanaTimeZone(pacificTz), true);
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v30 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const match = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not find CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 30, `Expected CACHE_NAME >= v30, got v${match[1]}`);
});

test("simplified Location tab removes #locCalcMethodInfo, hides coords/tz/privacy in collapsed disclosure, and omits Nominatim jargon", () => {
  const js = loadAppSources().js;
  const openLocStart = js.indexOf("function openLocationModal(");
  const openLocEnd = js.indexOf("bindHubTabHandlers(\"location\");", openLocStart);
  const openLocSrc = openLocEnd > openLocStart ? js.slice(openLocStart, openLocEnd) : js.slice(openLocStart, openLocStart + 9000);

  assert.ok(!openLocSrc.includes('id="locCalcMethodInfo"'), "openLocationModal must not render #locCalcMethodInfo");
  assert.ok(!openLocSrc.includes('id="locSwitchToCalcBtn"'), "openLocationModal must not render #locSwitchToCalcBtn");
  assert.ok(openLocSrc.includes('<details class="loc-manual loc-details" id="locDetailsDisclosure">'), "Expected collapsed #locDetailsDisclosure");
  assert.ok(!openLocSrc.includes("Nominatim"), "openLocationModal UI copy must not contain Nominatim jargon");
  assert.ok(!openLocSrc.includes("OpenStreetMap"), "openLocationModal UI copy must not contain OpenStreetMap jargon");

  const searchIdx = openLocSrc.indexOf('id="locSearchInput"');
  const gpsIdx = openLocSrc.indexOf('id="locGpsBtn"');
  const detailsIdx = openLocSrc.indexOf('id="locDetailsDisclosure"');
  const coordsIdx = openLocSrc.indexOf('id="locCurrentCoords"');
  const tzIdx = openLocSrc.indexOf('id="locCurrentTz"');
  const privacyIdx = openLocSrc.indexOf('id="locPrivacyNotice"');
  const toggleIdx = openLocSrc.indexOf('id="locOnlineGeocodeToggle"');
  assert.ok(searchIdx !== -1 && gpsIdx > searchIdx && detailsIdx > gpsIdx, "Expected #locSearchInput elevated above #locGpsBtn and #locDetailsDisclosure");
  assert.ok(coordsIdx > detailsIdx && tzIdx > detailsIdx && privacyIdx > detailsIdx && toggleIdx > detailsIdx, "Expected coords, tz, privacy notice, and toggle inside #locDetailsDisclosure");
});

test("formatLocationCalcMethodText omits unisolated English Tehran token", () => {
  const js = loadAppSources().js;
  const start = js.indexOf("function formatLocationCalcMethodText(");
  const end = js.indexOf("let readActiveCalcSettingsDraft =", start);
  assert.ok(start !== -1 && end > start, "Could not locate formatLocationCalcMethodText");

  const sandbox = {
    state: { calcSettings: { method: "Jafari", customAngles: { fajr: 16, maghrib: 4.5, isha: 14 } } },
    moduleExports: null,
  };
  vm.runInNewContext(
    `${js.slice(start, end)}\nmoduleExports = { formatLocationCalcMethodText };`,
    sandbox
  );
  const text = sandbox.moduleExports.formatLocationCalcMethodText();
  assert.ok(text.includes("الجعفري (طهران)"), `Expected Arabic Jafari label, got: ${text}`);
  assert.ok(!text.includes("Tehran"), `Unexpected unisolated English 'Tehran' in: ${text}`);
});

test("hasUnsavedCalcDraft detects edited draft differences against state.calcSettings", () => {
  const mod = loadUnifiedHubHelpers();
  const js = loadAppSources().js;
  const start = js.indexOf("let readActiveCalcSettingsDraft =");
  const end = js.indexOf("function renderHubTabsHtml(", start);
  assert.ok(start !== -1 && end > start, "Could not locate calc draft helpers");

  const sandbox = {
    state: {
      calcDialogOpen: true,
      calcSettings: mod.cloneDefaultCalcSettings(),
      calcSettingsDraft: null,
    },
    normalizeCalcSettings: mod.normalizeCalcSettings,
    getCalcSettingsKey: mod.getCalcSettingsKey,
    $: () => null,
    moduleExports: null,
  };
  vm.runInNewContext(
    `${js.slice(start, end)}\nmoduleExports = { hasUnsavedCalcDraft, clearCalcSettingsDraft, state };`,
    sandbox
  );

  const { hasUnsavedCalcDraft, clearCalcSettingsDraft, state } = sandbox.moduleExports;
  assert.equal(hasUnsavedCalcDraft(), false);

  state.calcSettingsDraft = { ...mod.cloneDefaultCalcSettings() };
  assert.equal(hasUnsavedCalcDraft(), false);

  state.calcSettingsDraft = {
    ...mod.cloneDefaultCalcSettings(),
    method: "Other",
    customAngles: { fajr: 17.5, maghrib: 4.5, isha: 14 },
    madhab: "Hanafi",
  };
  assert.equal(hasUnsavedCalcDraft(), true);

  clearCalcSettingsDraft();
  assert.equal(state.calcSettingsDraft, null);
  assert.equal(hasUnsavedCalcDraft(), false);
});
