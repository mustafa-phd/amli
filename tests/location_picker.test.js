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
      OFFLINE_FALLBACK_CITIES,
      GEOCODE_CACHE_KEY,
      GEOCODE_CACHE_MAX_ENTRIES,
      GEOCODE_CACHE_TTL_MS,
      getCachedGeocode,
      setCachedGeocode,
      readGeocodeCache,
      extractNominatimPlace,
      formatCoordFallbackLabel,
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

test("sw.js caches ./data/cities.json on demand under bumped CACHE_NAME and bypasses cross-origin geocoding", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(3[7-9]|[4-9]\d+)['"];/);
  assert.doesNotMatch(sw, /['"]\.\/data\/cities\.json['"]/);
  assert.match(sw, /\/data\/catalog_manifest\.json/);
  assert.match(sw, /url\.pathname\.includes\(['"]\/data\/['"]\)/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
});

test("OFFLINE_FALLBACK_CITIES embeds 50 valid major Arab and global cities in index.html", () => {
  const { OFFLINE_FALLBACK_CITIES, isValidCoords } = loadLocationHelpersFromIndexHtml();
  assert.ok(Array.isArray(OFFLINE_FALLBACK_CITIES));
  assert.equal(OFFLINE_FALLBACK_CITIES.length, 50);
  const ids = new Set();
  for (const c of OFFLINE_FALLBACK_CITIES) {
    assert.ok(typeof c.id === "string" && c.id.length > 0 && !ids.has(c.id));
    ids.add(c.id);
    assert.ok(typeof c.cityAr === "string" && c.cityAr.trim().length > 0);
    assert.ok(typeof c.countryAr === "string" && c.countryAr.trim().length > 0);
    assert.ok(isValidCoords(c.lat, c.lng), `Invalid fallback coords for ${c.id}`);
  }
});

test("geocode cache enforces bounded entry limit and TTL expiry in localStorage", () => {
  const {
    GEOCODE_CACHE_MAX_ENTRIES,
    GEOCODE_CACHE_TTL_MS,
    getCachedGeocode,
    setCachedGeocode,
    readGeocodeCache,
  } = loadLocationHelpersFromIndexHtml();

  const baseNow = 1_700_000_000_000;
  for (let i = 0; i < GEOCODE_CACHE_MAX_ENTRIES + 10; i++) {
    setCachedGeocode(`fwd:q${i}`, [{ cityAr: `مدينة ${i}` }], baseNow + i * 1000);
  }
  const cache = readGeocodeCache();
  assert.equal(Object.keys(cache).length, GEOCODE_CACHE_MAX_ENTRIES);
  assert.equal(getCachedGeocode("fwd:q0", baseNow + 60_000), null, "Oldest entry should be evicted");
  const newest = getCachedGeocode(`fwd:q${GEOCODE_CACHE_MAX_ENTRIES + 9}`, baseNow + 60_000);
  assert.equal(newest?.length, 1);
  assert.equal(newest[0]?.cityAr, `مدينة ${GEOCODE_CACHE_MAX_ENTRIES + 9}`);

  // Expired entry returns null
  assert.equal(
    getCachedGeocode(`fwd:q${GEOCODE_CACHE_MAX_ENTRIES + 9}`, baseNow + GEOCODE_CACHE_TTL_MS + 100_000),
    null
  );
});

test("extractNominatimPlace parses Arabic town/governorate labels and formatCoordFallbackLabel formats readable fallback", () => {
  const { extractNominatimPlace, formatCoordFallbackLabel } = loadLocationHelpersFromIndexHtml();

  const place = extractNominatimPlace({
    place_id: 12345,
    lat: "32.4567",
    lon: "46.7890",
    display_name: "علي الغربي، محافظة ميسان، العراق",
    address: { town: "علي الغربي", state: "ميسان", country: "العراق" },
  });
  assert.equal(place.cityAr, "علي الغربي");
  assert.equal(place.countryAr, "العراق");
  assert.equal(place.contextAr, "ميسان، العراق");
  assert.equal(place.lat, 32.4567);
  assert.equal(place.lng, 46.789);

  assert.equal(extractNominatimPlace({ lat: "999", lon: "44", address: { city: "x" } }), null);
  assert.equal(formatCoordFallbackLabel(35.1234, 44.5678), "إحداثيات (35.12، 44.57)");
});

test("data/cities.json is under 50 KB and every city has a valid IANA timezone", () => {
  const raw = fs.readFileSync(CITIES_JSON_PATH, "utf8");
  const byteSize = Buffer.byteLength(raw, "utf8");
  assert.ok(byteSize < 50 * 1024, `Expected data/cities.json < 50 KB, got ${byteSize} bytes`);

  const cities = JSON.parse(raw);
  const sampleDate = new Date("2026-12-12T12:00:00Z");
  for (const c of cities) {
    assert.equal(typeof c.tz, "string", `Missing tz for ${c.id}`);
    assert.ok(c.tz.includes("/"), `Expected IANA timezone for ${c.id}, got ${c.tz}`);
    const formatted = new Intl.DateTimeFormat("ar-IQ", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: c.tz,
    }).format(sampleDate);
    assert.ok(formatted.length > 0, `Failed formatting timezone ${c.tz} for ${c.id}`);
  }
});

test("readSavedLocation migrates legacy mafatih_coords into mafatih_location and preserves IANA tz", () => {
  const { readSavedLocation, persistLocation, localStorage } = loadLocationHelpersFromIndexHtml();

  // Legacy mafatih_coords without mafatih_location
  localStorage.setItem("mafatih_coords", JSON.stringify({ lat: 51.5074, lng: -0.1278 }));
  localStorage.setItem("mafatih_coords_source", "gps");
  const migrated = readSavedLocation();
  assert.equal(migrated.lat, 51.5074);
  assert.equal(migrated.lng, -0.1278);
  assert.equal(migrated.source, "gps");
  assert.equal(migrated.needsMigration, true);
  const storedNew = JSON.parse(localStorage.getItem("mafatih_location"));
  assert.equal(storedNew.lat, 51.5074);
  assert.equal(storedNew.lng, -0.1278);
  assert.equal(storedNew.source, "gps");

  // Structured mafatih_location with IANA tz round-trip
  persistLocation({
    lat: 51.5074,
    lng: -0.1278,
    cityAr: "لندن",
    countryAr: "المملكة المتحدة",
    tz: "Europe/London",
    source: "catalog",
  });
  const saved = readSavedLocation();
  assert.equal(saved.cityAr, "لندن");
  assert.equal(saved.tz, "Europe/London");
  assert.equal(JSON.parse(localStorage.getItem("mafatih_location")).tz, "Europe/London");
});

test("fmtTime formats prayer times using state.location.tz and falls back safely on invalid timezone", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const start = html.indexOf("const TIME_FMT = new Intl.DateTimeFormat(");
  const end = html.indexOf("function fmtCountdown(");
  assert.ok(start !== -1 && end > start, "Could not locate fmtTime in index.html");

  const sandbox = { state: { location: { tz: "Asia/Baghdad" } }, moduleExports: null };
  vm.runInNewContext(
    html.slice(start, end) + "\nmoduleExports = { fmtTime };",
    sandbox
  );
  const { fmtTime } = sandbox.moduleExports;
  const noonUtc = new Date("2026-12-12T12:00:00Z");

  const baghdadTime = fmtTime(noonUtc);
  sandbox.state.location.tz = "Europe/London";
  const londonTime = fmtTime(noonUtc);
  sandbox.state.location.tz = "America/Detroit";
  const detroitTime = fmtTime(noonUtc);

  assert.notEqual(baghdadTime, londonTime, "Baghdad and London formatted times should differ");
  assert.notEqual(londonTime, detroitTime, "London and Detroit formatted times should differ");

  // Invalid timezone degrades safely without throwing
  sandbox.state.location.tz = "Invalid/Zone";
  const fallbackTime = fmtTime(noonUtc);
  assert.ok(typeof fallbackTime === "string" && fallbackTime.length > 0 && fallbackTime !== "--:--");
});

test("init() does not trigger eager requestGPS(false) on startup", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const initIdx = html.indexOf("function init()");
  assert.ok(initIdx !== -1, "Could not locate init() in index.html");
  const initBody = html.slice(initIdx, initIdx + 1200);
  assert.ok(!initBody.includes("requestGPS("), "init() must not call requestGPS() automatically on load");
});
