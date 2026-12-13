import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installMockLocalStorage } from "./helpers/test_env.js";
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
