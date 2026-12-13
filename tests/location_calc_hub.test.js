import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installMockLocalStorage, readAppSources } from "./helpers/test_env.js";
import {
  state,
  LOCATION_SETTINGS_KEY,
  DEFAULT_LOCATION,
  readSavedLocation,
  readOnlineGeocodingEnabled,
  readCalcSettings,
  persistCalcSettings,
  cloneDefaultCalcSettings,
} from "../js/state.js";
import { getBaseTimes } from "../js/main.js";
import {
  persistLocation,
  writeUnifiedLocationSettings,
  indexCitiesCatalog,
  resolveTimezoneForCoords,
  extractNominatimPlace,
  isValidIanaTimeZone,
  formatLocationCalcMethodText,
  hasUnsavedCalcDraft,
  clearCalcSettingsDraft,
} from "../js/location-hub.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CITIES_JSON_PATH = path.join(ROOT, "data", "cities.json");
const SW_PATH = path.join(ROOT, "sw.js");

function loadUnifiedHubHelpers() {
  const localStorage = installMockLocalStorage();
  Object.assign(state, {
    cities: [],
    location: { ...DEFAULT_LOCATION },
    coords: { lat: 31.8356, lng: 47.1449 },
    calcSettings: cloneDefaultCalcSettings(),
    onlineGeocodingEnabled: true,
  });
  return {
    LOCATION_SETTINGS_KEY,
    DEFAULT_LOCATION,
    readSavedLocation,
    readOnlineGeocodingEnabled,
    persistLocation,
    writeUnifiedLocationSettings,
    readCalcSettings,
    persistCalcSettings,
    cloneDefaultCalcSettings,
    indexCitiesCatalog,
    resolveTimezoneForCoords,
    extractNominatimPlace,
    isValidIanaTimeZone,
    getBaseTimes,
    state,
    localStorage,
  };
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

test("formatLocationCalcMethodText omits unisolated English Tehran token", () => {
  const mod = loadUnifiedHubHelpers();
  mod.state.calcSettings = { method: "Jafari", customAngles: { fajr: 16, maghrib: 4.5, isha: 14 } };
  const text = formatLocationCalcMethodText();
  assert.ok(text.includes("الجعفري (طهران)"), `Expected Arabic Jafari label, got: ${text}`);
  assert.ok(!text.includes("Tehran"), `Unexpected unisolated English 'Tehran' in: ${text}`);
});

test("openLocationModal removes redundant calc card, puts search first, and collapses technical details", () => {
  const { locationHubJs: js } = readAppSources();
  const start = js.indexOf("function openLocationModal(");
  const end = js.indexOf('bindHubTabHandlers("location")', start);
  assert.ok(start !== -1 && end > start, "Could not locate openLocationModal markup");
  const markup = js.slice(start, end);

  assert.ok(!markup.includes('id="locCalcMethodInfo"'), "Redundant #locCalcMethodInfo must be removed");
  assert.ok(!markup.includes('id="locSwitchToCalcBtn"'), "Redundant #locSwitchToCalcBtn must be removed");
  assert.ok(!markup.includes("Nominatim"), "Location tab markup must not contain raw Nominatim jargon");
  assert.ok(!markup.includes("OpenStreetMap"), "Location tab markup must use plain Arabic copy");

  const searchIdx = markup.indexOf('id="locSearchInput"');
  const gpsIdx = markup.indexOf('id="locGpsBtn"');
  const advIdx = markup.indexOf('id="locAdvancedDetails"');
  const coordsIdx = markup.indexOf('id="locCurrentCoords"');
  const tzIdx = markup.indexOf('id="locCurrentTz"');
  const privacyIdx = markup.indexOf('id="locPrivacyNotice"');
  const toggleIdx = markup.indexOf('id="locOnlineGeocodeToggle"');

  assert.ok(searchIdx !== -1 && gpsIdx > searchIdx, "#locSearchInput should appear before #locGpsBtn");
  assert.ok(advIdx !== -1, "Expected collapsed #locAdvancedDetails disclosure");
  assert.ok(coordsIdx > advIdx && tzIdx > advIdx, "Coordinates and timezone must live inside #locAdvancedDetails");
  assert.ok(privacyIdx > advIdx && toggleIdx > advIdx, "Privacy notice and toggle must live inside #locAdvancedDetails");
});

test("hasUnsavedCalcDraft detects edited draft differences against state.calcSettings", () => {
  const mod = loadUnifiedHubHelpers();
  mod.state.calcDialogOpen = true;
  mod.state.calcSettings = mod.cloneDefaultCalcSettings();
  mod.state.calcSettingsDraft = null;
  assert.equal(hasUnsavedCalcDraft(), false);

  mod.state.calcSettingsDraft = { ...mod.cloneDefaultCalcSettings() };
  assert.equal(hasUnsavedCalcDraft(), false);

  mod.state.calcSettingsDraft = {
    ...mod.cloneDefaultCalcSettings(),
    method: "Other",
    customAngles: { fajr: 17.5, maghrib: 4.5, isha: 14 },
    madhab: "Hanafi",
  };
  assert.equal(hasUnsavedCalcDraft(), true);

  clearCalcSettingsDraft();
  assert.equal(mod.state.calcSettingsDraft, null);
  assert.equal(hasUnsavedCalcDraft(), false);
});
