import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const CITIES_JSON_PATH = path.join(ROOT, "data", "cities.json");
const SW_PATH = path.join(ROOT, "sw.js");

function loadLocationHelpersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");

  const normStart = html.indexOf("function normAr(");
  const normEnd = html.indexOf("function precomputeSearchFields(");
  assert.ok(normStart !== -1 && normEnd > normStart, "Could not locate normAr helpers");

  const defaultStart = html.indexOf("const DEFAULT_LOCATION = {");
  const defaultEnd = html.indexOf("const INITIAL_LOCATION = readSavedLocation();");
  assert.ok(defaultStart !== -1 && defaultEnd > defaultStart, "Could not locate location persistence helpers");

  const catalogStart = html.indexOf("/* Offline City Catalog, Geolocation & Location Picker Dialog */");
  const catalogEnd = html.indexOf("function syncLocationUI(");
  assert.ok(catalogStart !== -1 && catalogEnd > catalogStart, "Could not locate city catalog helpers");

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  const state = { cities: [], location: null };
  const code = [
    html.slice(normStart, normEnd),
    html.slice(defaultStart, defaultEnd),
    html.slice(catalogStart, catalogEnd),
    `moduleExports = {
      DEFAULT_LOCATION,
      isValidCoords,
      readSavedLocation,
      parseCoordinateInput,
      validateManualCoords,
      haversineKm,
      findNearestCity,
      indexCitiesCatalog,
      filterCities,
      getLocationPillText,
      persistLocation,
      normAr,
      normArSearch
    };`,
  ].join("\n");

  const sandbox = { localStorage, state, moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return { ...sandbox.moduleExports, localStorage, state };
}

test("data/cities.json is valid, under 100 KB, and contains major Arab, Islamic, and global cities", () => {
  const raw = fs.readFileSync(CITIES_JSON_PATH, "utf8");
  const byteSize = Buffer.byteLength(raw, "utf8");
  assert.ok(byteSize < 100 * 1024, `Expected data/cities.json < 100 KB, got ${byteSize} bytes`);

  const cities = JSON.parse(raw);
  assert.ok(Array.isArray(cities) && cities.length >= 100, `Expected >= 100 cities, got ${cities.length}`);

  const ids = new Set();
  for (const c of cities) {
    assert.equal(typeof c.id, "string");
    assert.ok(c.id.length > 0 && !ids.has(c.id), `Duplicate or empty city id: ${c.id}`);
    ids.add(c.id);
    assert.equal(typeof c.cityAr, "string");
    assert.ok(c.cityAr.trim().length > 0);
    assert.equal(typeof c.countryAr, "string");
    assert.ok(c.countryAr.trim().length > 0);
    assert.ok(Array.isArray(c.aliases) && c.aliases.length > 0, `Expected aliases for ${c.id}`);
    assert.ok(typeof c.lat === "number" && c.lat >= -90 && c.lat <= 90, `Invalid lat for ${c.id}`);
    assert.ok(typeof c.lng === "number" && c.lng >= -180 && c.lng <= 180, `Invalid lng for ${c.id}`);
  }

  for (const requiredId of ["amarah", "baghdad", "najaf", "karbala", "makkah", "madinah", "mashhad", "qom", "beirut", "cairo", "london", "dearborn", "sydney", "jakarta"]) {
    assert.ok(ids.has(requiredId), `Missing expected city id: ${requiredId}`);
  }
});

test("filterCities matches Arabic diacritics, letter variants, and Latin aliases via normAr", () => {
  const { indexCitiesCatalog, filterCities } = loadLocationHelpersFromIndexHtml();
  const rawCities = JSON.parse(fs.readFileSync(CITIES_JSON_PATH, "utf8"));
  const cities = indexCitiesCatalog(rawCities);

  // Arabic with diacritics
  const baghdadDiacritics = filterCities(cities, "بَغْدَاد");
  assert.equal(baghdadDiacritics[0]?.id, "baghdad");

  // Taa marbuta / haa variant
  const amarahVariant = filterCities(cities, "العماره");
  assert.equal(amarahVariant[0]?.id, "amarah");

  // Alif hamza variant
  const erbilVariant = filterCities(cities, "اربيل");
  assert.equal(erbilVariant[0]?.id, "erbil");

  // Latin case-insensitive alias
  const londonLatin = filterCities(cities, "lOnDoN");
  assert.equal(londonLatin[0]?.id, "london");

  // Country + city multi-token query
  const najafIraq = filterCities(cities, "النجف العراق");
  assert.equal(najafIraq[0]?.id, "najaf");
});

test("findNearestCity resolves closest bundled city by Haversine distance", () => {
  const { indexCitiesCatalog, findNearestCity } = loadLocationHelpersFromIndexHtml();
  const cities = indexCitiesCatalog(JSON.parse(fs.readFileSync(CITIES_JSON_PATH, "utf8")));

  const nearBaghdad = findNearestCity(33.32, 44.37, cities);
  assert.equal(nearBaghdad?.city.id, "baghdad");
  assert.ok(nearBaghdad.distanceKm < 5);

  const nearLondon = findNearestCity(51.51, -0.13, cities);
  assert.equal(nearLondon?.city.id, "london");
  assert.ok(nearLondon.distanceKm < 5);

  const nearNajaf = findNearestCity(31.995, 44.33, cities);
  assert.equal(nearNajaf?.city.id, "najaf");
  assert.ok(nearNajaf.distanceKm < 5);
});

test("readSavedLocation defaults to Amarah, preserves structured records, and flags legacy coords for migration", () => {
  const { readSavedLocation, persistLocation, getLocationPillText, localStorage } = loadLocationHelpersFromIndexHtml();

  // Fresh user
  const fresh = readSavedLocation();
  assert.equal(fresh.source, "default");
  assert.equal(fresh.cityAr, "العمارة");
  assert.equal(fresh.needsMigration, false);
  assert.equal(getLocationPillText(fresh), "العمارة (افتراضي)");

  // Legacy { lat, lng } record without cityAr
  localStorage.setItem("mafatih_coords", JSON.stringify({ lat: 51.5074, lng: -0.1278 }));
  localStorage.setItem("mafatih_coords_source", "gps");
  const legacy = readSavedLocation();
  assert.equal(legacy.lat, 51.5074);
  assert.equal(legacy.lng, -0.1278);
  assert.equal(legacy.source, "gps");
  assert.equal(legacy.needsMigration, true);

  // Structured record round-trip
  persistLocation({ lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", source: "catalog" });
  const saved = readSavedLocation();
  assert.equal(saved.cityAr, "بغداد");
  assert.equal(saved.countryAr, "العراق");
  assert.equal(saved.source, "catalog");
  assert.equal(saved.needsMigration, false);
  assert.equal(getLocationPillText(saved), "بغداد");
});

test("validateManualCoords enforces -90..90 latitude and -180..180 longitude ranges", () => {
  const { validateManualCoords } = loadLocationHelpersFromIndexHtml();

  assert.equal(validateManualCoords("33.3152", "44.3661").ok, true);
  assert.equal(validateManualCoords("-33.8688", "151.2093").ok, true);
  assert.equal(validateManualCoords("٣٢٫٦١٦", "٤٤٫٠٢٤٩").ok, true);

  const highLat = validateManualCoords("91", "44");
  assert.equal(highLat.ok, false);
  assert.equal(highLat.field, "lat");

  const lowLat = validateManualCoords("-90.1", "44");
  assert.equal(lowLat.ok, false);
  assert.equal(lowLat.field, "lat");

  const highLng = validateManualCoords("33", "181");
  assert.equal(highLng.ok, false);
  assert.equal(highLng.field, "lng");

  const lowLng = validateManualCoords("33", "-180.5");
  assert.equal(lowLng.ok, false);
  assert.equal(lowLng.field, "lng");

  const nonNum = validateManualCoords("abc", "44");
  assert.equal(nonNum.ok, false);
  assert.equal(nonNum.field, "lat");
});

test("sw.js precaches ./data/cities.json under bumped CACHE_NAME mafatih-m3-v15 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(1[5-9]|[2-9]\d+)['"];/);
  assert.match(sw, /['"]\.\/data\/cities\.json['"]/);
});
