// Lazy ES module: location-hub
// @stitch-module-header-start

import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
  DEFAULT_LOCATION,
  LOCATION_STORAGE_KEY,
  IP_GEOLOCATION_ENDPOINT,
  IP_GEOLOCATION_TIMEOUT_MS,
  IP_GEOLOCATION_NEAREST_KM,
  VALID_LOCATION_SOURCES,
  readUnifiedLocationSettingsRaw,
  isValidCoords,
  parseSavedLocationRecord,
  state,
  ic,
  announceStatus,
  hideAndMoveFocus
} from "./state.7423916f.js";
const { CALC_SETTINGS_VERSION, CALC_ANGLE_MIN, CALC_ANGLE_MAX, CALC_OFFSET_MIN, CALC_OFFSET_MAX, CALC_METHODS, HIGH_LATITUDE_RULES, ASR_MADHABS, PRAYER_ADJUSTMENT_FIELDS, DEFAULT_CALC_SETTINGS, dayMatchCache, debouncedRenderDayOccasions } = coreHooks;
const toast = (...args) => coreHooks.toast(...args);
const loadProgressStore = (...args) => coreHooks.loadProgressStore(...args);
const loadHijriDate = (...args) => coreHooks.loadHijriDate(...args);
const validateManualCoords = (...args) => coreHooks.validateManualCoords(...args);
const findNearestCity = (...args) => coreHooks.findNearestCity(...args);
const indexCitiesCatalog = (...args) => coreHooks.indexCitiesCatalog(...args);
const filterCities = (...args) => coreHooks.filterCities(...args);
const getLocationPillText = (...args) => coreHooks.getLocationPillText(...args);
const getLocationSourceLabel = (...args) => coreHooks.getLocationSourceLabel(...args);
const writeUnifiedLocationSettings = (...args) => coreHooks.writeUnifiedLocationSettings(...args);
const persistLocation = (...args) => coreHooks.persistLocation(...args);
const syncLocationUI = (...args) => coreHooks.syncLocationUI(...args);
const migrateLegacyLocationIfNeeded = (...args) => coreHooks.migrateLegacyLocationIfNeeded(...args);
const fmtTime = (...args) => coreHooks.fmtTime(...args);
const cloneDefaultCalcSettings = (...args) => coreHooks.cloneDefaultCalcSettings(...args);
const parseCalcNumber = (...args) => coreHooks.parseCalcNumber(...args);
const clampAngle = (...args) => coreHooks.clampAngle(...args);
const clampOffset = (...args) => coreHooks.clampOffset(...args);
const normalizeCalcSettings = (...args) => coreHooks.normalizeCalcSettings(...args);
const getCalcMethodMeta = (...args) => coreHooks.getCalcMethodMeta(...args);
const getCalcSettingsKey = (...args) => coreHooks.getCalcSettingsKey(...args);
const isCalcDraftDirty = (...args) => coreHooks.isCalcDraftDirty(...args);
const getBaseTimes = (...args) => coreHooks.getBaseTimes(...args);
const invalidateWorshipCache = (...args) => coreHooks.invalidateWorshipCache(...args);
const renderWorshipTimes = (...args) => coreHooks.renderWorshipTimes(...args);
const handleCalcDirtyNavigationAttempt = (...args) => coreHooks.handleCalcDirtyNavigationAttempt(...args);
const applyCalcSettingsUpdate = (...args) => coreHooks.applyCalcSettingsUpdate(...args);
const normArSearch = (...args) => coreHooks.normArSearch(...args);
const renderCalendar = (...args) => coreHooks.renderCalendar(...args);
const renderDayOccasions = (...args) => coreHooks.renderDayOccasions(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const showModal = (...args) => coreHooks.showModal(...args);
const resetSharedModalState = (...args) => coreHooks.resetSharedModalState(...args);
const closeModal = (...args) => coreHooks.closeModal(...args);
const isManifestFileStale = (...args) => coreHooks.isManifestFileStale(...args);
const recordManifestFileHash = (...args) => coreHooks.recordManifestFileHash(...args);

// @stitch-module-header-end

// @stitch-chunk:02
const OFFLINE_FALLBACK_CITIES = [
  { id: "amarah", cityAr: "العمارة", countryAr: "العراق", aliases: ["Amarah", "Al Amarah", "ميسان", "Maysan"], lat: 31.8356, lng: 47.1449, tz: "Asia/Baghdad", featured: true },
  { id: "baghdad", cityAr: "بغداد", countryAr: "العراق", aliases: ["Baghdad"], lat: 33.3152, lng: 44.3661, tz: "Asia/Baghdad", featured: true },
  { id: "najaf", cityAr: "النجف الأشرف", countryAr: "العراق", aliases: ["Najaf", "Al Najaf", "النجف"], lat: 32.0000, lng: 44.3360, tz: "Asia/Baghdad", featured: true },
  { id: "karbala", cityAr: "كربلاء المقدسة", countryAr: "العراق", aliases: ["Karbala", "Kerbala", "كربلاء"], lat: 32.6160, lng: 44.0249, tz: "Asia/Baghdad", featured: true },
  { id: "basra", cityAr: "البصرة", countryAr: "العراق", aliases: ["Basra", "Al Basra"], lat: 30.5085, lng: 47.7804, tz: "Asia/Baghdad", featured: true },
  { id: "mosul", cityAr: "الموصل", countryAr: "العراق", aliases: ["Mosul", "نينوى"], lat: 36.3489, lng: 43.1577, tz: "Asia/Baghdad" },
  { id: "erbil", cityAr: "أربيل", countryAr: "العراق", aliases: ["Erbil", "Arbil"], lat: 36.1911, lng: 44.0092, tz: "Asia/Baghdad" },
  { id: "nasiriyah", cityAr: "الناصرية", countryAr: "العراق", aliases: ["Nasiriyah", "ذي قار"], lat: 31.0439, lng: 46.2573, tz: "Asia/Baghdad" },
  { id: "hillah", cityAr: "الحلة", countryAr: "العراق", aliases: ["Hillah", "بابل"], lat: 32.4637, lng: 44.4196, tz: "Asia/Baghdad" },
  { id: "kut", cityAr: "الكوت", countryAr: "العراق", aliases: ["Kut", "واسط"], lat: 32.5128, lng: 45.8182, tz: "Asia/Baghdad" },
  { id: "makkah", cityAr: "مكة المكرمة", countryAr: "السعودية", aliases: ["Makkah", "Mecca", "مكة"], lat: 21.4225, lng: 39.8262, tz: "Asia/Riyadh", featured: true },
  { id: "madinah", cityAr: "المدينة المنورة", countryAr: "السعودية", aliases: ["Madinah", "Medina", "المدينة"], lat: 24.4672, lng: 39.6112, tz: "Asia/Riyadh", featured: true },
  { id: "riyadh", cityAr: "الرياض", countryAr: "السعودية", aliases: ["Riyadh"], lat: 24.7136, lng: 46.6753, tz: "Asia/Riyadh" },
  { id: "jeddah", cityAr: "جدة", countryAr: "السعودية", aliases: ["Jeddah"], lat: 21.4858, lng: 39.1925, tz: "Asia/Riyadh" },
  { id: "qatif", cityAr: "القطيف", countryAr: "السعودية", aliases: ["Qatif", "Al Qatif"], lat: 26.5654, lng: 49.9964, tz: "Asia/Riyadh" },
  { id: "mashhad", cityAr: "مشهد", countryAr: "إيران", aliases: ["Mashhad", "مشهد المقدسة"], lat: 36.2972, lng: 59.6067, tz: "Asia/Tehran", featured: true },
  { id: "qom", cityAr: "قم", countryAr: "إيران", aliases: ["Qom", "Qum", "قم المقدسة"], lat: 34.6416, lng: 50.8746, tz: "Asia/Tehran", featured: true },
  { id: "tehran", cityAr: "طهران", countryAr: "إيران", aliases: ["Tehran"], lat: 35.6892, lng: 51.3890, tz: "Asia/Tehran" },
  { id: "isfahan", cityAr: "أصفهان", countryAr: "إيران", aliases: ["Isfahan"], lat: 32.6546, lng: 51.6680, tz: "Asia/Tehran" },
  { id: "kuwait", cityAr: "الكويت", countryAr: "الكويت", aliases: ["Kuwait", "Kuwait City"], lat: 29.3759, lng: 47.9774, tz: "Asia/Kuwait" },
  { id: "manama", cityAr: "المنامة", countryAr: "البحرين", aliases: ["Manama", "Bahrain"], lat: 26.2285, lng: 50.5860, tz: "Asia/Bahrain" },
  { id: "doha", cityAr: "الدوحة", countryAr: "قطر", aliases: ["Doha", "Qatar"], lat: 25.2854, lng: 51.5310, tz: "Asia/Qatar" },
  { id: "dubai", cityAr: "دبي", countryAr: "الإمارات", aliases: ["Dubai"], lat: 25.2048, lng: 55.2708, tz: "Asia/Dubai" },
  { id: "abudhabi", cityAr: "أبو ظبي", countryAr: "الإمارات", aliases: ["Abu Dhabi", "أبوظبي"], lat: 24.4539, lng: 54.3773, tz: "Asia/Dubai" },
  { id: "muscat", cityAr: "مسقط", countryAr: "عُمان", aliases: ["Muscat", "Oman"], lat: 23.5880, lng: 58.3829, tz: "Asia/Muscat" },
  { id: "sanaa", cityAr: "صنعاء", countryAr: "اليمن", aliases: ["Sanaa", "Sana'a"], lat: 15.3694, lng: 44.1910, tz: "Asia/Aden" },
  { id: "damascus", cityAr: "دمشق", countryAr: "سوريا", aliases: ["Damascus", "الشام"], lat: 33.5138, lng: 36.2765, tz: "Asia/Damascus" },
  { id: "beirut", cityAr: "بيروت", countryAr: "لبنان", aliases: ["Beirut", "Lebanon"], lat: 33.8938, lng: 35.5018, tz: "Asia/Beirut", featured: true },
  { id: "amman", cityAr: "عمّان", countryAr: "الأردن", aliases: ["Amman", "عمان"], lat: 31.9454, lng: 35.9284, tz: "Asia/Amman" },
  { id: "jerusalem", cityAr: "القدس", countryAr: "فلسطين", aliases: ["Jerusalem", "Al Quds", "القدس الشريف"], lat: 31.7683, lng: 35.2137, tz: "Asia/Jerusalem" },
  { id: "cairo", cityAr: "القاهرة", countryAr: "مصر", aliases: ["Cairo", "Egypt"], lat: 30.0444, lng: 31.2357, tz: "Africa/Cairo", featured: true },
  { id: "alexandria", cityAr: "الإسكندرية", countryAr: "مصر", aliases: ["Alexandria"], lat: 31.2001, lng: 29.9187, tz: "Africa/Cairo" },
  { id: "tripoli_ly", cityAr: "طرابلس", countryAr: "ليبيا", aliases: ["Tripoli"], lat: 32.8872, lng: 13.1913, tz: "Africa/Tripoli" },
  { id: "tunis", cityAr: "تونس", countryAr: "تونس", aliases: ["Tunis", "Tunisia"], lat: 36.8065, lng: 10.1815, tz: "Africa/Tunis" },
  { id: "algiers", cityAr: "الجزائر", countryAr: "الجزائر", aliases: ["Algiers", "Algeria"], lat: 36.7538, lng: 3.0588, tz: "Africa/Algiers" },
  { id: "casablanca", cityAr: "الدار البيضاء", countryAr: "المغرب", aliases: ["Casablanca"], lat: 33.5731, lng: -7.5898, tz: "Africa/Casablanca" },
  { id: "khartoum", cityAr: "الخرطوم", countryAr: "السودان", aliases: ["Khartoum", "Sudan"], lat: 15.5007, lng: 32.5599, tz: "Africa/Khartoum" },
  { id: "istanbul", cityAr: "إسطنبول", countryAr: "تركيا", aliases: ["Istanbul", "اسطنبول"], lat: 41.0082, lng: 28.9784, tz: "Europe/Istanbul" },
  { id: "karachi", cityAr: "كراتشي", countryAr: "باكستان", aliases: ["Karachi"], lat: 24.8607, lng: 67.0011, tz: "Asia/Karachi" },
  { id: "lahore", cityAr: "لاهور", countryAr: "باكستان", aliases: ["Lahore"], lat: 31.5204, lng: 74.3587, tz: "Asia/Karachi" },
  { id: "mumbai", cityAr: "مومباي", countryAr: "الهند", aliases: ["Mumbai", "Bombay"], lat: 19.0760, lng: 72.8777, tz: "Asia/Kolkata" },
  { id: "jakarta", cityAr: "جاكرتا", countryAr: "إندونيسيا", aliases: ["Jakarta"], lat: -6.2088, lng: 106.8456, tz: "Asia/Jakarta" },
  { id: "kualalumpur", cityAr: "كوالالمبور", countryAr: "ماليزيا", aliases: ["Kuala Lumpur"], lat: 3.1390, lng: 101.6869, tz: "Asia/Kuala_Lumpur" },
  { id: "london", cityAr: "لندن", countryAr: "المملكة المتحدة", aliases: ["London", "UK"], lat: 51.5074, lng: -0.1278, tz: "Europe/London", featured: true },
  { id: "paris", cityAr: "باريس", countryAr: "فرنسا", aliases: ["Paris", "France"], lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
  { id: "berlin", cityAr: "برلين", countryAr: "ألمانيا", aliases: ["Berlin", "Germany"], lat: 52.5200, lng: 13.4050, tz: "Europe/Berlin" },
  { id: "stockholm", cityAr: "ستوكهولم", countryAr: "السويد", aliases: ["Stockholm", "Sweden"], lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm" },
  { id: "dearborn", cityAr: "ديربورن", countryAr: "الولايات المتحدة", aliases: ["Dearborn", "Michigan"], lat: 42.3223, lng: -83.1763, tz: "America/Detroit" },
  { id: "newyork", cityAr: "نيويورك", countryAr: "الولايات المتحدة", aliases: ["New York", "NYC"], lat: 40.7128, lng: -74.0060, tz: "America/New_York" },
  { id: "sydney", cityAr: "سيدني", countryAr: "أستراليا", aliases: ["Sydney", "Australia"], lat: -33.8688, lng: 151.2093, tz: "Australia/Sydney" }
];

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const NOMINATIM_DEBOUNCE_MS = 400;
const NOMINATIM_MIN_INTERVAL_MS = 1000;
const NOMINATIM_TIMEOUT_MS = 5000;
const GEOCODE_CACHE_KEY = "mafatih_geocode_cache_v1";
const GEOCODE_CACHE_MAX_ENTRIES = 40;
const GEOCODE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const nominatimRuntime = {
  lastRequestAt: 0,
  debounceTimer: null,
  searchAbortController: null
};

function readGeocodeCache() {
  try {
    const raw = localStorage.getItem(GEOCODE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeGeocodeCache(cacheObj) {
  try {
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(cacheObj));
  } catch {}
}

function getCachedGeocode(key, now = Date.now()) {
  if (!key) return null;
  const cache = readGeocodeCache();
  const entry = cache[key];
  if (!entry || typeof entry !== "object") return null;
  if (typeof entry.ts !== "number" || now - entry.ts > GEOCODE_CACHE_TTL_MS) {
    delete cache[key];
    writeGeocodeCache(cache);
    return null;
  }
  return entry.data;
}

function setCachedGeocode(key, data, now = Date.now()) {
  if (!key) return;
  const cache = readGeocodeCache();
  cache[key] = { ts: now, data };
  const keys = Object.keys(cache);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!cache[k] || typeof cache[k].ts !== "number" || now - cache[k].ts > GEOCODE_CACHE_TTL_MS) {
      delete cache[k];
    }
  }
  const remaining = Object.keys(cache);
  if (remaining.length > GEOCODE_CACHE_MAX_ENTRIES) {
    remaining.sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0));
    const excess = remaining.length - GEOCODE_CACHE_MAX_ENTRIES;
    for (let i = 0; i < excess; i++) {
      delete cache[remaining[i]];
    }
  }
  writeGeocodeCache(cache);
}

function formatCoordFallbackLabel(lat, lng) {
  if (!isValidCoords(lat, lng)) return "موقعك الحالي";
  return `إحداثيات (${Number(lat).toFixed(2)}، ${Number(lng).toFixed(2)})`;
}

function isValidIanaTimeZone(tz) {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz.trim() }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function resolveTimezoneForCoords(lat, lng, countryAr = "", citiesList = null) {
  if (!isValidCoords(lat, lng)) return DEFAULT_LOCATION.tz;
  const catalog = Array.isArray(citiesList) && citiesList.length
    ? citiesList
    : (typeof state !== "undefined" && state && Array.isArray(state.cities) && state.cities.length
        ? state.cities
        : OFFLINE_FALLBACK_CITIES);
  const nearest = findNearestCity(lat, lng, catalog);
  if (nearest && nearest.city && isValidIanaTimeZone(nearest.city.tz)) {
    const normCountry = countryAr ? normArSearch(countryAr) : "";
    const cityCountry = nearest.city.countryAr ? normArSearch(nearest.city.countryAr) : "";
    if (nearest.distanceKm <= 600 || (normCountry && cityCountry === normCountry && nearest.distanceKm <= 1500)) {
      return nearest.city.tz;
    }
  }
  const offsetHours = Math.max(-12, Math.min(14, Math.round(lng / 15)));
  const etcTz = offsetHours === 0 ? "Etc/GMT" : (offsetHours > 0 ? `Etc/GMT-${offsetHours}` : `Etc/GMT+${Math.abs(offsetHours)}`);
  return isValidIanaTimeZone(etcTz) ? etcTz : "UTC";
}

function extractNominatimPlace(item) {
  if (!item || typeof item !== "object") return null;
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!isValidCoords(lat, lng)) return null;
  const addr = item.address && typeof item.address === "object" ? item.address : {};
  const primary =
    addr.city ||
    addr.town ||
    addr.village ||
    addr.municipality ||
    addr.hamlet ||
    addr.suburb ||
    addr.neighbourhood ||
    addr.county ||
    addr.state_district ||
    addr.state ||
    (typeof item.name === "string" ? item.name.trim() : "") ||
    (typeof item.display_name === "string" ? item.display_name.split(",")[0].trim() : "");
  const cityAr = String(primary || "").trim();
  if (!cityAr) return null;
  const countryAr = typeof addr.country === "string" ? addr.country.trim() : "";
  const regionPart = [addr.state || addr.county || addr.region || "", countryAr]
    .map(p => String(p || "").trim())
    .filter((p, idx, arr) => p && p !== cityAr && arr.indexOf(p) === idx)
    .join("، ");
  const displayName = typeof item.display_name === "string" ? item.display_name.trim() : "";
  const contextAr = regionPart || (displayName && displayName !== cityAr ? displayName : countryAr);
  const tz = resolveTimezoneForCoords(lat, lng, countryAr);
  return {
    placeId: String(item.place_id || `${lat.toFixed(4)},${lng.toFixed(4)}`),
    lat,
    lng,
    cityAr,
    countryAr,
    contextAr,
    displayName,
    tz
  };
}

function waitWithSignal(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const err = new Error("Aborted");
      err.name = "AbortError";
      reject(err);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error("Aborted");
      err.name = "AbortError";
      reject(err);
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function scheduleNominatimFetch(url, signal) {
  const waitMs = Math.max(0, NOMINATIM_MIN_INTERVAL_MS - (Date.now() - nominatimRuntime.lastRequestAt));
  if (waitMs > 0) {
    await waitWithSignal(waitMs, signal);
  }
  if (signal && signal.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }
  nominatimRuntime.lastRequestAt = Date.now();
  const timeoutCtrl = new AbortController();
  const onCallerAbort = () => timeoutCtrl.abort();
  if (signal) signal.addEventListener("abort", onCallerAbort, { once: true });
  const timeoutId = setTimeout(() => timeoutCtrl.abort(), NOMINATIM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: timeoutCtrl.signal
    });
    if (!res.ok) {
      const err = new Error(`Nominatim HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener("abort", onCallerAbort);
  }
}

async function searchNominatim(query, signal) {
  const trimmed = String(query || "").trim();
  const qNorm = normArSearch(trimmed);
  if (trimmed.length < 2 || !qNorm) {
    return { ok: true, results: [], fromCache: true };
  }
  const cacheKey = `fwd:${qNorm}`;
  const cached = getCachedGeocode(cacheKey);
  if (Array.isArray(cached)) {
    return { ok: true, results: cached, fromCache: true };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, offline: true, results: [] };
  }
  const url = `${NOMINATIM_SEARCH_URL}?q=${encodeURIComponent(trimmed)}&format=jsonv2&accept-language=ar&addressdetails=1&limit=8`;
  try {
    const raw = await scheduleNominatimFetch(url, signal);
    const seen = new Set();
    const results = [];
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        const place = extractNominatimPlace(raw[i]);
        if (!place) continue;
        const dedupeKey = `${place.cityAr}|${place.contextAr}|${place.lat.toFixed(3)}|${place.lng.toFixed(3)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        results.push(place);
      }
    }
    setCachedGeocode(cacheKey, results);
    return { ok: true, results, fromCache: false };
  } catch (err) {
    if (signal && signal.aborted) {
      return { ok: false, aborted: true, results: [] };
    }
    return { ok: false, offline: true, error: err, results: [] };
  }
}

async function reverseGeocodeNominatim(lat, lng) {
  if (!isValidCoords(lat, lng)) return null;
  const cacheKey = `rev:${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
  const cached = getCachedGeocode(cacheKey);
  if (cached && typeof cached.cityAr === "string" && cached.cityAr) {
    return cached;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }
  const url = `${NOMINATIM_REVERSE_URL}?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&format=jsonv2&accept-language=ar&addressdetails=1`;
  try {
    const raw = await scheduleNominatimFetch(url);
    const place = extractNominatimPlace(raw);
    if (place && place.cityAr) {
      const resolved = { cityAr: place.cityAr, countryAr: place.countryAr || "" };
      setCachedGeocode(cacheKey, resolved);
      return resolved;
    }
    return null;
  } catch {
    return null;
  }
}

function cancelPendingNominatimSearch() {
  if (nominatimRuntime.debounceTimer) {
    clearTimeout(nominatimRuntime.debounceTimer);
    nominatimRuntime.debounceTimer = null;
  }
  if (nominatimRuntime.searchAbortController) {
    nominatimRuntime.searchAbortController.abort();
    nominatimRuntime.searchAbortController = null;
  }
}

// @stitch-chunk-end

// @stitch-chunk:04
async function loadCitiesCatalog(options = {}) {
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const res = forceRefresh
      ? await fetch("./data/cities.json", { cache: "reload" })
      : await fetch("./data/cities.json");
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed)) return indexCitiesCatalog(parsed);
    }
  } catch {}
  return indexCitiesCatalog(OFFLINE_FALLBACK_CITIES);
}

function ensureCitiesLoaded() {
  const citiesStale = typeof isManifestFileStale === "function" && isManifestFileStale("cities.json");
  if (state.citiesLoaded && !citiesStale) return Promise.resolve(state.cities);
  if (state.citiesPromise) return state.citiesPromise;
  state.citiesPromise = (citiesStale ? loadCitiesCatalog({ forceRefresh: true }) : loadCitiesCatalog()).then(cities => {
    state.cities = cities;
    state.citiesLoaded = true;
    if (typeof recordManifestFileHash === "function") recordManifestFileHash("cities.json");
    migrateLegacyLocationIfNeeded();
    if (state.locationDialogOpen && !$("#modalRoot").hidden) {
      renderLocationDialogLists();
    }
    state.citiesPromise = null;
    return state.cities;
  }).catch(() => {
    state.citiesPromise = null;
    return state.cities;
  });
  return state.citiesPromise;
}

function applyLocationUpdate(nextLoc, options = {}) {
  if (!nextLoc || !isValidCoords(nextLoc.lat, nextLoc.lng)) return false;
  const source = VALID_LOCATION_SOURCES.has(nextLoc.source) ? nextLoc.source : "manual";
  state.location = {
    lat: Number(nextLoc.lat),
    lng: Number(nextLoc.lng),
    cityAr: typeof nextLoc.cityAr === "string" ? nextLoc.cityAr.trim() : "",
    countryAr: typeof nextLoc.countryAr === "string" ? nextLoc.countryAr.trim() : "",
    tz: typeof nextLoc.tz === "string" ? nextLoc.tz.trim() : "",
    source
  };
  state.locationNeedsMigration = Boolean(options.needsMigration);
  state.coords = { lat: state.location.lat, lng: state.location.lng };
  state.coordsSource = source;
  persistLocation(state.location);

  invalidateWorshipCache();
  loadHijriDate();
  dayMatchCache.clear();
  debouncedRenderDayOccasions.cancel();
  loadProgressStore();
  syncLocationUI();
  renderWorshipTimes();
  renderCalendar();
  renderDayOccasions();
  state.renderedTabs.calendar = true;
  state.dirtyTabs.calendar = !state.dataLoaded;

  if (options.announce) {
    const msg = `تم تحديث الموقع إلى ${getLocationPillText(state.location)}`;
    toast(msg);
    announceStatus(msg);
  }
  return true;
}

function showLocationDialogGpsError(msg) {
  const ipEl = $("#locIpStatus");
  if (ipEl) ipEl.hidden = true;
  const errEl = $("#locGpsError");
  const searchInput = $("#locSearchInput");
  if (errEl) {
    errEl.textContent = msg;
    errEl.hidden = false;
  }
  if (searchInput) {
    searchInput.focus();
  }
  announceStatus(msg);
}

function showLocationDialogIpStatus(msg) {
  const errEl = $("#locGpsError");
  if (errEl) errEl.hidden = true;
  const ipEl = $("#locIpStatus");
  if (ipEl) {
    ipEl.textContent = msg;
    ipEl.hidden = false;
  }
  announceStatus(msg);
}

const ipGeoRuntime = {
  inFlight: null
};

function hasSavedLocationPreference() {
  if (typeof localStorage === "undefined") return false;
  try {
    const unified = readUnifiedLocationSettingsRaw();
    if (unified) {
      const rec = parseSavedLocationRecord(unified, "gps");
      if (rec && rec.source !== "default") return true;
    }
    const rawNew = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (rawNew) {
      const rec = parseSavedLocationRecord(JSON.parse(rawNew), "gps");
      if (rec && rec.source !== "default") return true;
    }
    const rawLegacy = localStorage.getItem("mafatih_coords");
    if (rawLegacy) {
      const legacySource = localStorage.getItem("mafatih_coords_source") || "gps";
      const rec = parseSavedLocationRecord(JSON.parse(rawLegacy), legacySource);
      if (rec && rec.source !== "default") return true;
    }
  } catch {}
  return false;
}

function parseIpGeolocationPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  const lat = Number(payload.latitude ?? payload.lat);
  const lng = Number(payload.longitude ?? payload.lon ?? payload.lng);
  if (!isValidCoords(lat, lng)) return null;
  const city = typeof payload.city === "string" ? payload.city.trim() : "";
  const country = typeof payload.country === "string"
    ? payload.country.trim()
    : (typeof payload.country_name === "string" ? payload.country_name.trim() : "");
  const tz = typeof payload.timezone === "string" ? payload.timezone.trim() : "";
  return { lat, lng, city, country, tz };
}

function resolveIpLocationToRecord(payload, catalog = null) {
  const parsed = parseIpGeolocationPayload(payload);
  if (!parsed) return null;
  const list = Array.isArray(catalog) && catalog.length
    ? catalog
    : (Array.isArray(state.cities) && state.cities.length ? state.cities : OFFLINE_FALLBACK_CITIES);
  const nearest = typeof findNearestCity === "function"
    ? findNearestCity(parsed.lat, parsed.lng, list)
    : null;
  if (nearest && nearest.city && nearest.distanceKm <= IP_GEOLOCATION_NEAREST_KM) {
    return {
      lat: nearest.city.lat,
      lng: nearest.city.lng,
      cityAr: nearest.city.cityAr,
      countryAr: nearest.city.countryAr || "",
      tz: nearest.city.tz || parsed.tz || resolveTimezoneForCoords(nearest.city.lat, nearest.city.lng, nearest.city.countryAr || ""),
      source: "ip"
    };
  }
  const fallbackCity = parsed.city || formatCoordFallbackLabel(parsed.lat, parsed.lng);
  return {
    lat: parsed.lat,
    lng: parsed.lng,
    cityAr: fallbackCity,
    countryAr: parsed.country || "",
    tz: parsed.tz || resolveTimezoneForCoords(parsed.lat, parsed.lng, parsed.country || ""),
    source: "ip"
  };
}

async function detectLocationByIp(options = {}) {
  const fetchImpl = typeof options.fetchImpl === "function"
    ? options.fetchImpl
    : (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) return null;
  if (options.respectOnlinePref !== false && state.onlineGeocodingEnabled === false) return null;
  if (options.ignoreNavigatorOffline !== true && typeof navigator !== "undefined" && navigator && navigator.onLine === false) {
    return null;
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : IP_GEOLOCATION_TIMEOUT_MS;
  const endpoint = typeof options.endpoint === "string" && options.endpoint
    ? options.endpoint
    : IP_GEOLOCATION_ENDPOINT;

  let controller = null;
  let timerId = null;
  if (typeof AbortController === "function") {
    controller = new AbortController();
    timerId = setTimeout(() => {
      try { controller.abort(); } catch {}
    }, timeoutMs);
  }
  try {
    const res = await fetchImpl(endpoint, {
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    return resolveIpLocationToRecord(data, options.catalog || null);
  } catch {
    return null;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

function autoDetectLocationByIpIfUnset(options = {}) {
  if (ipGeoRuntime.inFlight) return ipGeoRuntime.inFlight;
  if (!state.location || state.location.source !== "default") return Promise.resolve(null);
  if (hasSavedLocationPreference()) return Promise.resolve(null);
  if (state.onlineGeocodingEnabled === false) return Promise.resolve(null);

  const task = detectLocationByIp(options).then(ipLoc => {
    ipGeoRuntime.inFlight = null;
    if (!ipLoc) return null;
    if (!state.location || state.location.source !== "default") return null;
    if (hasSavedLocationPreference()) return null;
    applyLocationUpdate(ipLoc, { announce: false });
    return state.location;
  }).catch(() => {
    ipGeoRuntime.inFlight = null;
    return null;
  });
  ipGeoRuntime.inFlight = task;
  return task;
}

function handleGpsUnavailableWithIpFallback(manual, fromDialog, options, gpsErrorMsg) {
  if (!manual && !fromDialog) {
    state.gpsLoading = false;
    syncLocationUI();
    return Promise.resolve(null);
  }
  state.gpsLoading = true;
  syncLocationUI();
  return detectLocationByIp().then(ipLoc => {
    state.gpsLoading = false;
    if (ipLoc) {
      applyLocationUpdate(ipLoc, { announce: false });
      const cityLabel = getLocationPillText(state.location);
      const statusMsg = `تعذر تحديد الموقع عبر GPS، فتم تحديد مدينتك التقريبية تلقائياً عبر IP (${cityLabel}). يمكنك اختيار مدينتك من القائمة أو إعادة محاولة GPS في أي وقت.`;
      if (fromDialog && state.locationDialogOpen && !$("#modalRoot").hidden) {
        if (typeof renderLocationDialogLists === "function") renderLocationDialogLists();
        showLocationDialogIpStatus(statusMsg);
      }
      if (typeof toast === "function") toast(`تم تحديد الموقع التقريبي عبر IP: ${cityLabel}`);
      announceStatus(statusMsg);
      return state.location;
    }
    syncLocationUI();
    if (fromDialog && state.locationDialogOpen && !$("#modalRoot").hidden) {
      showLocationDialogGpsError(gpsErrorMsg);
    } else if (manual && !fromDialog) {
      openLocationModal(options.triggerEl || null);
      showLocationDialogGpsError(gpsErrorMsg);
    }
    return null;
  }).catch(() => {
    state.gpsLoading = false;
    syncLocationUI();
    if (fromDialog && state.locationDialogOpen && !$("#modalRoot").hidden) {
      showLocationDialogGpsError(gpsErrorMsg);
    } else if (manual && !fromDialog) {
      openLocationModal(options.triggerEl || null);
      showLocationDialogGpsError(gpsErrorMsg);
    }
    return null;
  });
}

function requestGPS(manual = false, options = {}) {
  const fromDialog = Boolean(options.fromDialog);
  if (state.gpsLoading) return;
  if (!navigator.geolocation) {
    const msg = "المتصفح لا يدعم تحديد الموقع تلقائياً. ابحث عن مدينتك أدناه أو أدخل الإحداثيات يدوياً.";
    handleGpsUnavailableWithIpFallback(manual, fromDialog, options, msg);
    return;
  }
  state.gpsLoading = true;
  if (fromDialog) {
    const errEl = $("#locGpsError");
    if (errEl) errEl.hidden = true;
    const ipEl = $("#locIpStatus");
    if (ipEl) ipEl.hidden = true;
  }
  syncLocationUI();

  navigator.geolocation.getCurrentPosition(pos => {
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const fallbackLabel = formatCoordFallbackLabel(lat, lng);
    const resolvedTz = resolveTimezoneForCoords(lat, lng, "");
    state.gpsLoading = false;
    applyLocationUpdate(
      { lat, lng, cityAr: fallbackLabel, countryAr: "", tz: resolvedTz, source: "gps" },
      { announce: false }
    );
    if (fromDialog && state.locationDialogOpen && !$("#modalRoot").hidden) {
      closeModal();
    }
    if (state.onlineGeocodingEnabled === false) {
      if (manual || fromDialog) {
        const msg = `تم تحديث الموقع إلى ${getLocationPillText(state.location)}`;
        toast(msg);
        announceStatus(msg);
      }
      return;
    }
    reverseGeocodeNominatim(lat, lng).then(reversed => {
      const stillSameGps =
        state.location.source === "gps" &&
        Math.abs(state.location.lat - lat) < 0.0001 &&
        Math.abs(state.location.lng - lng) < 0.0001;
      if (stillSameGps && reversed && reversed.cityAr) {
        state.location.cityAr = reversed.cityAr;
        state.location.countryAr = reversed.countryAr || "";
        state.location.tz = resolveTimezoneForCoords(lat, lng, state.location.countryAr);
        persistLocation(state.location);
        syncLocationUI();
      }
      if (manual || fromDialog) {
        const msg = `تم تحديث الموقع إلى ${getLocationPillText(state.location)}`;
        toast(msg);
        announceStatus(msg);
      }
    });
  }, err => {
    const denied = err && err.code === 1;
    const msg = denied
      ? "تم رفض إذن الموقع الجغرافي. ابحث عن مدينتك من القائمة أدناه أو أدخل الإحداثيات يدوياً."
      : "تعذر تحديد موقعك عبر GPS حالياً. ابحث عن مدينتك من القائمة أدناه أو أدخل الإحداثيات يدوياً.";
    handleGpsUnavailableWithIpFallback(manual, fromDialog, options, msg);
  }, { enableHighAccuracy: true, timeout: 8000 });
}

function isCitySelected(city) {
  if (!city || !state.location) return false;
  return (
    Math.abs(city.lat - state.location.lat) < 0.001 &&
    Math.abs(city.lng - state.location.lng) < 0.001
  );
}

function selectCatalogCity(city) {
  if (!city) return;
  applyLocationUpdate(
    {
      lat: city.lat,
      lng: city.lng,
      cityAr: city.cityAr,
      countryAr: city.countryAr || "",
      tz: city.tz || "",
      source: "catalog"
    },
    { announce: true }
  );
  if (state.locationDialogOpen && !$("#modalRoot").hidden) {
    closeModal();
  }
}

function createLocationListItem({ active, dataset, innerHTML, onClick }) {
  const li = document.createElement("li");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "loc-item sl" + (active ? " active" : "");
  btn.setAttribute("aria-pressed", String(Boolean(active)));
  if (dataset) {
    Object.entries(dataset).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        btn.dataset[key] = String(value);
      }
    });
  }
  btn.innerHTML = innerHTML;
  btn.onclick = onClick;
  li.appendChild(btn);
  return li;
}

function getOfflineCitiesCatalog() {
  return Array.isArray(state.cities) && state.cities.length
    ? state.cities
    : OFFLINE_FALLBACK_CITIES;
}

function isOfflineLocationMode() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function renderLocationDialogLists() {
  const resultsSection = $("#locSearchResultsSection");
  const resultsLabel = $("#locSearchResultsLabel");
  const listWrap = $("#locCityList");
  const cityStatus = $("#locCityStatus");
  const remoteList = $("#locRemoteList");
  const remoteLoading = $("#locRemoteLoading");
  const searchInput = $("#locSearchInput");
  if (!listWrap) return;

  const query = searchInput ? searchInput.value : "";
  const qNorm = normArSearch(query);

  if (!qNorm) {
    if (resultsSection) resultsSection.hidden = true;
    listWrap.innerHTML = "";
    listWrap.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (remoteLoading) remoteLoading.hidden = true;
    if (cityStatus) { cityStatus.textContent = ""; cityStatus.hidden = true; }
    return;
  }

  if (resultsSection) resultsSection.hidden = false;

  const offline = isOfflineLocationMode();
  const onlineDisabled = state.onlineGeocodingEnabled === false;
  if (resultsLabel) {
    resultsLabel.textContent = offline
      ? "نتائج البحث المحلي (بدون إنترنت)"
      : (onlineDisabled ? "نتائج البحث المحلي" : "نتائج البحث");
  }

  const catalog = getOfflineCitiesCatalog();
  const matches = filterCities(catalog, query);
  const shown = matches.slice(0, 60);
  listWrap.innerHTML = "";

  if (shown.length) {
    if (cityStatus) cityStatus.hidden = true;
    listWrap.hidden = false;
    shown.forEach(city => {
      const active = isCitySelected(city);
      const li = createLocationListItem({
        active,
        dataset: { cityId: city.id },
        innerHTML: `
        <span class="loc-item-main">
          <span class="loc-item-city">${escapeHtml(city.cityAr)}</span>
          <span class="loc-item-country">${escapeHtml(city.countryAr)}</span>
        </span>
        <span style="display:inline-flex;align-items:center;gap:6px;flex:none">
          ${active ? ic("check", "s16") : ""}
        </span>
      `,
        onClick: () => selectCatalogCity(city)
      });
      listWrap.appendChild(li);
    });
    return;
  }

  listWrap.hidden = true;
  if (cityStatus) {
    if (offline) {
      cityStatus.textContent = "لم يتم العثور على المدينة في القائمة المحلية (أنت غير متصل بالإنترنت)";
      cityStatus.hidden = false;
    } else if (onlineDisabled) {
      cityStatus.textContent = "لم يتم العثور على المدينة في القائمة المحلية (البحث عبر الإنترنت متوقف)";
      cityStatus.hidden = false;
    } else if (query.trim().length < 2) {
      cityStatus.textContent = "لم يتم العثور على مدينة مطابقة. أضف المزيد من الأحرف للبحث أو افتح قسم «إدخال الإحداثيات يدوياً» أدناه.";
      cityStatus.hidden = false;
    } else {
      cityStatus.hidden = true;
    }
  }
}

function selectNominatimPlace(place) {
  if (!place || !isValidCoords(place.lat, place.lng)) return;
  const tz = isValidIanaTimeZone(place.tz)
    ? place.tz
    : resolveTimezoneForCoords(place.lat, place.lng, place.countryAr || "");
  applyLocationUpdate(
    {
      lat: place.lat,
      lng: place.lng,
      cityAr: place.cityAr,
      countryAr: place.countryAr || "",
      tz,
      source: "nominatim"
    },
    { announce: true }
  );
  if (state.locationDialogOpen && !$("#modalRoot").hidden) {
    closeModal();
  }
}

function renderRemoteSearchResults(results) {
  const resultsSection = $("#locSearchResultsSection");
  const remoteList = $("#locRemoteList");
  const remoteLoading = $("#locRemoteLoading");
  const cityList = $("#locCityList");
  const cityStatus = $("#locCityStatus");
  if (!remoteList) return;
  if (remoteLoading) remoteLoading.hidden = true;
  remoteList.innerHTML = "";
  const hasOfflineMatches = Boolean(cityList && !cityList.hidden && cityList.children.length > 0);
  if (!Array.isArray(results) || !results.length) {
    remoteList.hidden = true;
    if (!hasOfflineMatches && cityStatus) {
      cityStatus.textContent = "لم يتم العثور على مدينة مطابقة. يمكنك فتح قسم «إدخال الإحداثيات يدوياً» أدناه لإدخال خط العرض وخط الطول مباشرة.";
      cityStatus.hidden = false;
    }
    if (resultsSection) resultsSection.hidden = false;
    return;
  }
  if (cityStatus) cityStatus.hidden = true;
  remoteList.hidden = false;

  results.forEach(place => {
    const active = isCitySelected(place);
    const placeTz = isValidIanaTimeZone(place.tz)
      ? place.tz
      : resolveTimezoneForCoords(place.lat, place.lng, place.countryAr || "");
    const li = createLocationListItem({
      active,
      dataset: { placeId: place.placeId, tz: placeTz },
      innerHTML: `
      <span class="loc-item-main">
        <span class="loc-item-city">${escapeHtml(place.cityAr)}</span>
        <span class="loc-item-country">${escapeHtml(place.contextAr || place.countryAr || "")}</span>
      </span>
      <span style="display:inline-flex;flex-direction:column;align-items:flex-end;gap:2px;flex:none">
        <span style="display:inline-flex;align-items:center;gap:4px">
          <span class="loc-coords-ltr" dir="ltr">${place.lat.toFixed(2)}, ${place.lng.toFixed(2)}</span>
          ${active ? ic("check", "s16") : ""}
        </span>
        <span class="loc-tz-badge">${escapeHtml(placeTz)}</span>
      </span>
    `,
      onClick: () => selectNominatimPlace({ ...place, tz: placeTz })
    });
    remoteList.appendChild(li);
  });
  if (resultsSection) resultsSection.hidden = false;
}

function triggerRemoteLocationSearch(rawQuery) {
  cancelPendingNominatimSearch();
  const resultsSection = $("#locSearchResultsSection");
  const remoteList = $("#locRemoteList");
  const remoteLoading = $("#locRemoteLoading");
  const cityList = $("#locCityList");
  const cityStatus = $("#locCityStatus");
  const offlineNotice = $("#locOfflineNotice");
  const trimmed = String(rawQuery || "").trim();
  const qNorm = normArSearch(trimmed);

  if (trimmed.length < 2 || !qNorm) {
    if (remoteLoading) remoteLoading.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (offlineNotice) offlineNotice.hidden = true;
    return;
  }

  if (state.onlineGeocodingEnabled === false) {
    if (remoteLoading) remoteLoading.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (offlineNotice) {
      offlineNotice.hidden = false;
      const msgEl = $("#locOfflineNoticeText");
      if (msgEl) msgEl.textContent = "البحث عبر الإنترنت متوقف لحماية الخصوصية. يتم البحث في القائمة المحلية مباشرة.";
    }
    return;
  }

  const cached = getCachedGeocode(`fwd:${qNorm}`);
  if (Array.isArray(cached)) {
    if (offlineNotice) offlineNotice.hidden = true;
    renderRemoteSearchResults(cached);
    return;
  }

  if (isOfflineLocationMode()) {
    if (remoteLoading) remoteLoading.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (offlineNotice) offlineNotice.hidden = true;
    return;
  }

  if (offlineNotice) offlineNotice.hidden = true;
  if (resultsSection) resultsSection.hidden = false;
  if (remoteLoading) remoteLoading.hidden = false;
  if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }

  nominatimRuntime.debounceTimer = setTimeout(async () => {
    nominatimRuntime.debounceTimer = null;
    if (!state.locationDialogOpen || $("#modalRoot").hidden) return;
    const ctrl = new AbortController();
    nominatimRuntime.searchAbortController = ctrl;
    const res = await searchNominatim(trimmed, ctrl.signal);
    if (nominatimRuntime.searchAbortController === ctrl) {
      nominatimRuntime.searchAbortController = null;
    }
    if (res.aborted || !state.locationDialogOpen || $("#modalRoot").hidden) return;
    if (!res.ok) {
      if (remoteLoading) remoteLoading.hidden = true;
      if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
      const hasOfflineMatches = Boolean(cityList && !cityList.hidden && cityList.children.length > 0);
      if (!hasOfflineMatches && cityStatus) {
        cityStatus.textContent = "لم يتم العثور على المدينة في القائمة المحلية (أنت غير متصل بالإنترنت)";
        cityStatus.hidden = false;
      } else if (offlineNotice) {
        offlineNotice.hidden = false;
        const msgEl = $("#locOfflineNoticeText");
        if (msgEl) msgEl.textContent = "تعذر الاتصال بخدمة البحث عبر الإنترنت حالياً؛ تُعرض النتائج المطابقة من القائمة المحلية.";
      }
      return;
    }
    if (offlineNotice) offlineNotice.hidden = true;
    renderRemoteSearchResults(res.results);
  }, NOMINATIM_DEBOUNCE_MS);
}

function formatLocationCalcMethodText() {
  const settings = typeof normalizeCalcSettings === "function"
    ? normalizeCalcSettings(state.calcSettings)
    : { method: "Jafari", customAngles: { fajr: 16, maghrib: 4.5, isha: 14 } };
  const meta = typeof getCalcMethodMeta === "function" ? getCalcMethodMeta(settings.method) : null;
  if (settings.method === "Jafari") {
    return "الجعفري (طهران): الفجر 16° · المغرب 4.5° · العشاء 14°";
  }
  if (settings.method === "Other") {
    const a = settings.customAngles || { fajr: 16, maghrib: 4.5, isha: 14 };
    return `مخصص: الفجر ${a.fajr}° · المغرب ${a.maghrib}° · العشاء ${a.isha}°`;
  }
  if (meta) {
    return `${meta.labelAr} (${meta.anglesHint})`;
  }
  return "الجعفري (طهران): الفجر 16° · المغرب 4.5° · العشاء 14°";
}

let readActiveCalcSettingsDraft = null;

function hasUnsavedCalcDraft(candidate = state.calcSettingsDraft) {
  if (!candidate || typeof normalizeCalcSettings !== "function" || typeof getCalcSettingsKey !== "function") {
    return false;
  }
  const saved = normalizeCalcSettings(state.calcSettings);
  const draft = normalizeCalcSettings(candidate);
  return getCalcSettingsKey(draft) !== getCalcSettingsKey(saved);
}

function syncHubCalcUnsavedIndicator(draft = state.calcSettingsDraft) {
  const calcTab = $("#hubTabCalc");
  if (!calcTab) return;
  const dirty = hasUnsavedCalcDraft(draft);
  calcTab.classList.toggle("has-unsaved", dirty);
  const dot = $("#hubTabCalcUnsavedDot");
  if (dot) dot.hidden = !dirty;
}

function captureCalcSettingsDraft() {
  if (!state.calcDialogOpen || typeof readActiveCalcSettingsDraft !== "function") return null;
  const draft = readActiveCalcSettingsDraft();
  state.calcSettingsDraft = hasUnsavedCalcDraft(draft) ? draft : null;
  return state.calcSettingsDraft;
}

function clearActiveCalcDraftReader() {
  readActiveCalcSettingsDraft = null;
}

function clearCalcSettingsDraft() {
  state.calcSettingsDraft = null;
  readActiveCalcSettingsDraft = null;
}

function renderHubTabsHtml(activeTab) {
  const isLoc = activeTab === "location";
  const hasDraft = hasUnsavedCalcDraft();
  return `
    <div class="hub-tabs" role="tablist" aria-label="أقسام مركز الموقع والحساب">
      <button type="button" class="hub-tab sl" id="hubTabLocation" role="tab" aria-selected="${String(isLoc)}" tabindex="${isLoc ? "0" : "-1"}">
        ${ic("location_on", "s16")}
        <span>الموقع الجغرافي</span>
      </button>
      <button type="button" class="hub-tab sl${hasDraft ? " has-unsaved" : ""}" id="hubTabCalc" role="tab" aria-selected="${String(!isLoc)}" tabindex="${isLoc ? "-1" : "0"}">
        ${ic("tune", "s16")}
        <span>حساب الأوقات</span>
        <span class="hub-tab-dot" id="hubTabCalcUnsavedDot" aria-hidden="true"${hasDraft ? "" : " hidden"}></span>
      </button>
    </div>
  `;
}

function requestHubLocationSwitch(triggerEl = null) {
  if (state.calcDialogOpen && typeof handleCalcDirtyNavigationAttempt === "function") {
    if (handleCalcDirtyNavigationAttempt("location", triggerEl)) {
      return;
    }
  }
  openLocationModal(null, { keepFocusOnTab: true });
}

function bindHubTabHandlers(activeTab) {
  const locTab = $("#hubTabLocation");
  const calcTab = $("#hubTabCalc");
  if (locTab) {
    locTab.onclick = () => {
      if (activeTab !== "location") {
        requestHubLocationSwitch(locTab);
      }
    };
  }
  if (calcTab) {
    calcTab.onclick = () => {
      if (activeTab !== "calc") {
        openCalcSettingsModal(null, { keepFocusOnTab: true });
      }
    };
  }
}

function openLocationCalcHub(triggerEl, initialTab = "location") {
  if (initialTab === "calc") {
    openCalcSettingsModal(triggerEl);
  } else {
    openLocationModal(triggerEl);
  }
}

function openLocationModal(triggerEl, options = {}) {
  resetSharedModalState("locationDialogOpen");

  const loc = state.location;
  const pillText = getLocationPillText(loc);
  const currentTitle = loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText;

  $("#dlgTitle").textContent = "اختيار الموقع الجغرافي";
  $("#dlgBody").innerHTML = `
    ${renderHubTabsHtml("location")}

    <div class="loc-current" id="locCurrentCard">
      <div class="loc-current-info">
        <span class="loc-current-city" id="locCurrentCity">${escapeHtml(currentTitle)}</span>
        <div class="loc-current-meta">
          <span class="pop-badge${loc.source === "default" ? "" : " ok"}" id="locCurrentBadge">${escapeHtml(getLocationSourceLabel(loc.source))}</span>
        </div>
      </div>
      ${ic("location_on", "s20")}
    </div>

    <div class="sbar loc-sbar">
      ${ic("search", "s18")}
      <input type="search" id="locSearchInput" placeholder="ابحث عن أي مدينة أو قضاء بالعربية أو الإنجليزية..." aria-label="البحث عن مدينة" autocomplete="off">
      <button type="button" class="icon-btn sl" id="locSearchClear" hidden aria-label="مسح البحث">${ic("close", "s18")}</button>
    </div>

    <button type="button" class="btn tonal sl loc-gps-btn" id="locGpsBtn" aria-busy="${String(state.gpsLoading)}">
      ${ic("my_location", "s18")}
      <span id="locGpsLabel">${state.gpsLoading ? "جارٍ تحديد الموقع..." : "تحديد موقعي عبر GPS"}</span>
    </button>

    <div class="loc-alert" id="locGpsError" role="alert" hidden></div>
    <div class="loc-ip-status" id="locIpStatus" role="status" aria-live="polite" hidden></div>

    <div class="loc-offline-notice" id="locOfflineNotice" role="status" hidden>
      ${ic("cloud_off", "s18")}
      <span id="locOfflineNoticeText">تعذر الاتصال بخدمة البحث عبر الإنترنت حالياً؛ تُعرض النتائج المطابقة من القائمة المحلية.</span>
    </div>

    <div id="locSearchResultsSection" class="loc-search-results" hidden>
      <div class="loc-sec-label" id="locSearchResultsLabel">نتائج البحث</div>
      <div class="loc-remote-loading" id="locRemoteLoading" role="status" aria-live="polite" hidden>
        ${ic("refresh", "s16")}
        <span>جارٍ البحث عن المدن...</span>
      </div>
      <div class="loc-empty" id="locCityStatus" role="status" aria-live="polite" hidden></div>
      <ul class="loc-list" id="locCityList" aria-label="نتائج البحث عن المدن" hidden></ul>
      <ul class="loc-list" id="locRemoteList" aria-label="نتائج البحث عبر الإنترنت" hidden></ul>
    </div>

    <details class="loc-manual loc-details" id="locDetailsDisclosure">
      <summary>
        <span>تفاصيل الموقع والخصوصية</span>
        <svg class="ms s18 loc-manual-chev" aria-hidden="true"><use href="#ic-expand_more"/></svg>
      </summary>
      <div class="loc-details-body">
        <div class="loc-details-meta">
          <span class="loc-details-row">
            <span class="loc-details-label">الإحداثيات:</span>
            <span class="loc-coords-ltr" id="locCurrentCoords" dir="ltr">${Number(loc.lat).toFixed(4)}, ${Number(loc.lng).toFixed(4)}</span>
          </span>
          <span class="loc-details-row">
            <span class="loc-details-label">المنطقة الزمنية:</span>
            <span class="loc-tz-badge" id="locCurrentTz"${loc.tz ? "" : " hidden"}>${escapeHtml(loc.tz || "")}</span>
          </span>
        </div>
        <div class="loc-privacy-notice" id="locPrivacyNotice" role="note">
          <div class="loc-privacy-head">
            ${ic("info", "s16")}
            <span>لحماية خصوصيتك: عند البحث عبر الإنترنت أو جلب اسم مدينتك بعد تحديد الموقع، يُرسل اسم البحث أو الإحداثيات فقط لإظهار اسم المدينة بالعربية دون حفظ أي حساب أو هوية.</span>
          </div>
          <label class="loc-privacy-toggle" for="locOnlineGeocodeToggle">
            <span>تفعيل البحث وتسمية المدن عبر الإنترنت</span>
            <span class="sw"><input type="checkbox" id="locOnlineGeocodeToggle"${state.onlineGeocodingEnabled !== false ? " checked" : ""}><span class="thumb"></span></span>
          </label>
        </div>
      </div>
    </details>

    <details class="loc-manual" id="locManualDetails">
      <summary>
        <span>إدخال الإحداثيات يدوياً</span>
        <svg class="ms s18 loc-manual-chev" aria-hidden="true"><use href="#ic-expand_more"/></svg>
      </summary>
      <form class="loc-manual-form" id="locManualForm" novalidate>
        <div class="loc-field-grid">
          <div class="loc-field">
            <label for="locLatInput">خط العرض (Latitude)</label>
            <input type="text" inputmode="decimal" dir="ltr" class="loc-input" id="locLatInput" value="${Number(loc.lat).toFixed(4)}" placeholder="33.3152" autocomplete="off">
          </div>
          <div class="loc-field">
            <label for="locLngInput">خط الطول (Longitude)</label>
            <input type="text" inputmode="decimal" dir="ltr" class="loc-input" id="locLngInput" value="${Number(loc.lng).toFixed(4)}" placeholder="44.3661" autocomplete="off">
          </div>
        </div>
        <div class="loc-field">
          <label for="locLabelInput">اسم المدينة أو المنطقة (اختياري)</label>
          <input type="text" class="loc-input" id="locLabelInput" value="${loc.source === "manual" ? escapeHtml(loc.cityAr) : ""}" placeholder="مثال: الكوفة أو مدينتي" autocomplete="off">
        </div>
        <div class="loc-alert" id="locManualError" role="alert" hidden></div>
        <button type="submit" class="btn sl" id="locManualSaveBtn">حفظ الإحداثيات</button>
      </form>
    </details>

    <div class="loc-attribution" id="locAttribution">تعتمد خدمة البحث عبر الإنترنت على خرائط مفتوحة المصدر لإظهار أسماء المدن وإحداثياتها.</div>
  `;

  bindHubTabHandlers("location");
  const detailsDisclosure = $("#locDetailsDisclosure");
  if (detailsDisclosure) {
    detailsDisclosure.ontoggle = () => {
      if (detailsDisclosure.open) detailsDisclosure.scrollIntoView({ block: "nearest" });
    };
  }
  const onlineToggle = $("#locOnlineGeocodeToggle");
  if (onlineToggle) {
    onlineToggle.onchange = () => {
      state.onlineGeocodingEnabled = Boolean(onlineToggle.checked);
      writeUnifiedLocationSettings({ onlineGeocodingEnabled: state.onlineGeocodingEnabled });
      if (!state.onlineGeocodingEnabled) {
        cancelPendingNominatimSearch();
      }
      if (searchInput && searchInput.value.trim()) {
        triggerRemoteLocationSearch(searchInput.value);
      } else {
        const offlineNotice = $("#locOfflineNotice");
        if (offlineNotice) offlineNotice.hidden = true;
      }
    };
  }

  const searchInput = $("#locSearchInput");
  const clearBtn = $("#locSearchClear");
  const gpsBtn = $("#locGpsBtn");
  const manualForm = $("#locManualForm");
  const latInput = $("#locLatInput");
  const lngInput = $("#locLngInput");
  const labelInput = $("#locLabelInput");
  const manualError = $("#locManualError");

  if (gpsBtn) {
    gpsBtn.onclick = () => requestGPS(true, { fromDialog: true });
  }

  if (searchInput) {
    searchInput.oninput = () => {
      if (clearBtn) clearBtn.hidden = !searchInput.value.trim();
      renderLocationDialogLists();
      triggerRemoteLocationSearch(searchInput.value);
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (searchInput) searchInput.value = "";
      hideAndMoveFocus(clearBtn, searchInput, true);
      renderLocationDialogLists();
      triggerRemoteLocationSearch("");
    };
  }

  const clearManualInvalid = () => {
    if (latInput) latInput.removeAttribute("aria-invalid");
    if (lngInput) lngInput.removeAttribute("aria-invalid");
    if (manualError) manualError.hidden = true;
  };
  if (latInput) latInput.oninput = clearManualInvalid;
  if (lngInput) lngInput.oninput = clearManualInvalid;

  const manualDetails = $("#locManualDetails");
  if (manualDetails) {
    manualDetails.ontoggle = () => {
      if (manualDetails.open) manualDetails.scrollIntoView({ block: "nearest" });
    };
  }

  if (manualForm) {
    manualForm.onsubmit = e => {
      e.preventDefault();
      clearManualInvalid();
      const check = validateManualCoords(latInput ? latInput.value : "", lngInput ? lngInput.value : "");
      if (!check.ok) {
        if (manualError) {
          manualError.textContent = check.error;
          manualError.hidden = false;
        }
        const badEl = check.field === "lng" ? lngInput : latInput;
        if (badEl) {
          badEl.setAttribute("aria-invalid", "true");
          badEl.focus();
        }
        announceStatus(check.error);
        return;
      }
      const customLabel = labelInput ? labelInput.value.trim() : "";
      let cityAr = customLabel;
      let countryAr = "";
      if (!cityAr) {
        const nearest = state.cities.length ? findNearestCity(check.lat, check.lng, state.cities) : null;
        if (nearest && nearest.city && nearest.distanceKm <= 50) {
          cityAr = nearest.city.cityAr;
          countryAr = nearest.city.countryAr || "";
        } else {
          cityAr = "موقع مخصص";
        }
      }
      const tz = resolveTimezoneForCoords(check.lat, check.lng, countryAr);
      applyLocationUpdate(
        { lat: check.lat, lng: check.lng, cityAr, countryAr, tz, source: "manual" },
        { announce: true }
      );
      closeModal();
    };
  }

  renderLocationDialogLists();
  syncLocationUI();
  showModal(triggerEl, { preserveToast: Boolean(options.preserveToast) });
  if (options.keepFocusOnTab) {
    const locTab = $("#hubTabLocation");
    if (locTab) locTab.focus();
  }
  ensureCitiesLoaded();
}

// @stitch-chunk-end

// @stitch-chunk:06
function openCalcSettingsModal(triggerEl, options = {}) {
  resetSharedModalState("calcDialogOpen");

  const current = normalizeCalcSettings(state.calcSettingsDraft || state.calcSettings);
  const locText = getLocationPillText(state.location);

  const methodOptionsHtml = CALC_METHODS.map(m =>
    `<option value="${m.id}"${m.id === current.method ? " selected" : ""}>${escapeHtml(m.labelAr)}</option>`
  ).join("");

  const highLatOptionsHtml = HIGH_LATITUDE_RULES.map(r =>
    `<option value="${r.id}"${r.id === current.highLatitudeRule ? " selected" : ""}>${escapeHtml(r.labelAr)}</option>`
  ).join("");

  const madhabOptionsHtml = ASR_MADHABS.map(m =>
    `<option value="${m.id}"${m.id === current.madhab ? " selected" : ""}>${escapeHtml(m.labelAr)}</option>`
  ).join("");

  const offsetsHtml = PRAYER_ADJUSTMENT_FIELDS.map(f => {
    const val = current.adjustments[f.key] || 0;
    return `
      <div class="calc-offset-card">
        <div class="calc-offset-head">
          <label for="calcOffset_${f.key}">${f.labelAr}</label>
          <span class="calc-offset-unit">دقيقة</span>
        </div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" data-step-key="${f.key}" data-step-delta="-1" aria-label="إنقاص ${f.labelAr} دقيقة واحدة">−</button>
          <input type="number" class="calc-input" id="calcOffset_${f.key}" data-offset-key="${f.key}" min="${CALC_OFFSET_MIN}" max="${CALC_OFFSET_MAX}" step="1" inputmode="numeric" value="${val}" aria-label="تعديل وقت ${f.labelAr} بالدقائق">
          <button type="button" class="calc-step-btn sl" data-step-key="${f.key}" data-step-delta="1" aria-label="زيادة ${f.labelAr} دقيقة واحدة">+</button>
        </div>
      </div>
    `;
  }).join("");

  $("#dlgTitle").textContent = "إعدادات حساب أوقات الصلاة";
  $("#dlgBody").innerHTML = `
    ${renderHubTabsHtml("calc")}
    <div class="calc-dirty-guard" id="calcDirtyGuard" role="alert" hidden>
      <div class="calc-dirty-guard-head">
        ${ic("info", "s18")}
        <div class="calc-dirty-guard-text">
          <span class="calc-dirty-guard-title">لديك تعديلات غير محفوظة</span>
          <span id="calcDirtyGuardDesc">هل تريد حفظ التعديلات قبل المتابعة أم تجاهلها؟</span>
        </div>
      </div>
      <div class="calc-dirty-guard-actions">
        <button type="button" class="btn sl" id="calcDirtySaveBtn">حفظ والمتابعة</button>
        <button type="button" class="btn tonal sl" id="calcDirtyDiscardBtn">تجاهل التعديلات</button>
        <button type="button" class="btn outlined sl" id="calcDirtyKeepBtn">متابعة التعديل</button>
      </div>
    </div>
    <form class="calc-form" id="calcSettingsForm" novalidate>
      <div class="calc-preview-card" id="calcLivePreview" aria-live="polite">
        <div class="calc-preview-head">
          <span>معاينة أوقات اليوم</span>
          <button type="button" class="calc-preview-loc-btn sl" id="calcSwitchToLocBtn" aria-label="تغيير الموقع الجغرافي">
            ${ic("location_on", "s14")}
            <span class="calc-preview-loc">${escapeHtml(locText)}</span>
          </button>
        </div>
        <div class="calc-preview-grid" id="calcPreviewGrid"></div>
      </div>

      <div class="calc-section">
        <div class="calc-sec-head">
          <span class="calc-sec-title">طريقة الحساب</span>
        </div>
        <div class="calc-field">
          <label for="calcMethodSelect">الهيئة أو المذهب الحسابي</label>
          <select class="calc-select" id="calcMethodSelect" aria-describedby="calcMethodAnglesHint">${methodOptionsHtml}</select>
          <span class="calc-sec-sub" id="calcMethodAnglesHint" aria-live="polite">${escapeHtml(getCalcMethodMeta(current.method).anglesHint)}</span>
        </div>

        <div id="calcCustomAnglesSection"${current.method === "Other" ? "" : " hidden"}>
          <div class="calc-sec-sub" style="margin-bottom:6px">أدخل زوايا الشفق بالدرجات (من 0 إلى 30 درجة؛ 0 للمغرب يعني الغروب الفلكي).</div>
          <div class="calc-angles-grid">
            <div class="calc-field">
              <label for="calcFajrAngle">زاوية الفجر</label>
              <input type="number" class="calc-input" id="calcFajrAngle" min="${CALC_ANGLE_MIN}" max="${CALC_ANGLE_MAX}" step="0.1" inputmode="decimal" value="${current.customAngles.fajr}">
            </div>
            <div class="calc-field">
              <label for="calcMaghribAngle">زاوية المغرب</label>
              <input type="number" class="calc-input" id="calcMaghribAngle" min="${CALC_ANGLE_MIN}" max="${CALC_ANGLE_MAX}" step="0.1" inputmode="decimal" value="${current.customAngles.maghrib}">
            </div>
            <div class="calc-field">
              <label for="calcIshaAngle">زاوية العشاء</label>
              <input type="number" class="calc-input" id="calcIshaAngle" min="${CALC_ANGLE_MIN}" max="${CALC_ANGLE_MAX}" step="0.1" inputmode="decimal" value="${current.customAngles.isha}">
            </div>
          </div>
        </div>
      </div>

      <div class="calc-section">
        <div class="calc-sec-head">
          <span class="calc-sec-title">خيارات فلكية وفقهية</span>
        </div>
        <div class="calc-field">
          <label for="calcHighLatSelect">قاعدة خطوط العرض العليا</label>
          <select class="calc-select" id="calcHighLatSelect">${highLatOptionsHtml}</select>
          <span class="calc-sec-sub">تُستخدم لمعالجة استمرار الشفق في المناطق الواقعة فوق خط عرض 48°.</span>
        </div>
        <div class="calc-field">
          <label for="calcMadhabSelect">مذهب حساب وقت العصر</label>
          <select class="calc-select" id="calcMadhabSelect">${madhabOptionsHtml}</select>
          <span class="calc-sec-sub">يؤثر على وقت العصر خاصةً عند تفعيل خيار «فضيلة العصر».</span>
        </div>
      </div>

      <div class="calc-section">
        <div class="calc-sec-head">
          <span class="calc-sec-title">التعديل اليدوي بالدقائق</span>
          <span class="calc-sec-sub">من −60 إلى +60 دقيقة</span>
        </div>
        <div class="calc-offsets-grid">${offsetsHtml}</div>
      </div>

      <div class="loc-alert" id="calcValidationError" role="alert" hidden></div>

      <div class="calc-actions">
        <button type="submit" class="btn sl" id="calcSaveBtn">حفظ الإعدادات</button>
        <button type="button" class="btn tonal sl" id="calcResetBtn">إعادة الافتراضي</button>
        <button type="button" class="btn outlined sl" id="calcCancelBtn">إلغاء</button>
      </div>
    </form>
  `;

  const formEl = $("#calcSettingsForm");
  const methodEl = $("#calcMethodSelect");
  const methodHintEl = $("#calcMethodAnglesHint");
  const customSection = $("#calcCustomAnglesSection");
  const fajrAngleEl = $("#calcFajrAngle");
  const maghribAngleEl = $("#calcMaghribAngle");
  const ishaAngleEl = $("#calcIshaAngle");
  const highLatEl = $("#calcHighLatSelect");
  const madhabEl = $("#calcMadhabSelect");
  const previewGrid = $("#calcPreviewGrid");
  const errEl = $("#calcValidationError");
  const resetBtn = $("#calcResetBtn");
  const cancelBtn = $("#calcCancelBtn");
  const dirtyGuardEl = $("#calcDirtyGuard");
  const dirtySaveBtn = $("#calcDirtySaveBtn");
  const dirtyDiscardBtn = $("#calcDirtyDiscardBtn");
  const dirtyKeepBtn = $("#calcDirtyKeepBtn");

  let pendingNavTarget = null;
  let dirtyReturnFocusEl = null;

  const getOffsetInputs = () => PRAYER_ADJUSTMENT_FIELDS.map(f => ({
    key: f.key,
    labelAr: f.labelAr,
    el: $(`#calcOffset_${f.key}`)
  }));

  function readDraftFromForm(strict = false) {
    const method = methodEl ? methodEl.value : DEFAULT_CALC_SETTINGS.method;
    const highLatitudeRule = highLatEl ? highLatEl.value : DEFAULT_CALC_SETTINGS.highLatitudeRule;
    const madhab = madhabEl ? madhabEl.value : DEFAULT_CALC_SETTINGS.madhab;

    if (strict && method === "Other") {
      const checks = [
        { el: fajrAngleEl, name: "زاوية الفجر" },
        { el: maghribAngleEl, name: "زاوية المغرب" },
        { el: ishaAngleEl, name: "زاوية العشاء" }
      ];
      for (const item of checks) {
        const val = parseCalcNumber(item.el ? item.el.value : "");
        if (!Number.isFinite(val) || val < CALC_ANGLE_MIN || val > CALC_ANGLE_MAX) {
          return {
            ok: false,
            badEl: item.el,
            error: `يرجى إدخال قيمة صحيحة لـ${item.name} بين ${CALC_ANGLE_MIN} و${CALC_ANGLE_MAX} درجة.`
          };
        }
      }
    }

    const customAngles = {
      fajr: clampAngle(fajrAngleEl ? fajrAngleEl.value : "", DEFAULT_CALC_SETTINGS.customAngles.fajr),
      maghrib: clampAngle(maghribAngleEl ? maghribAngleEl.value : "", DEFAULT_CALC_SETTINGS.customAngles.maghrib),
      isha: clampAngle(ishaAngleEl ? ishaAngleEl.value : "", DEFAULT_CALC_SETTINGS.customAngles.isha)
    };

    const adjustments = {};
    for (const item of getOffsetInputs()) {
      const rawVal = item.el ? item.el.value : "0";
      if (strict && rawVal.trim() !== "") {
        const parsed = parseCalcNumber(rawVal);
        if (!Number.isFinite(parsed) || parsed < CALC_OFFSET_MIN || parsed > CALC_OFFSET_MAX) {
          return {
            ok: false,
            badEl: item.el,
            error: `يجب أن يكون تعديل ${item.labelAr} بين ${CALC_OFFSET_MIN} و+${CALC_OFFSET_MAX} دقيقة.`
          };
        }
      }
      adjustments[item.key] = clampOffset(rawVal);
    }

    return {
      ok: true,
      settings: normalizeCalcSettings({
        version: CALC_SETTINGS_VERSION,
        method,
        customAngles,
        highLatitudeRule,
        madhab,
        adjustments
      })
    };
  }

  function isCalcFormDirty() {
    const draft = readDraftFromForm(false).settings;
    if (isCalcDraftDirty(draft, state.calcSettings)) return true;
    return !readDraftFromForm(true).ok;
  }

  function clearValidationUI() {
    if (errEl) {
      errEl.textContent = "";
      errEl.hidden = true;
    }
    [fajrAngleEl, maghribAngleEl, ishaAngleEl].forEach(el => {
      if (el) el.removeAttribute("aria-invalid");
    });
    getOffsetInputs().forEach(({ el }) => {
      if (el) el.removeAttribute("aria-invalid");
    });
  }

  function dismissDirtyBanner(restoreFocus = false) {
    pendingNavTarget = null;
    if (dirtyGuardEl) dirtyGuardEl.hidden = true;
    const targetFocus = dirtyReturnFocusEl;
    dirtyReturnFocusEl = null;
    if (restoreFocus) {
      if (targetFocus && targetFocus.isConnected && targetFocus !== document.body && !targetFocus.closest("#calcDirtyGuard")) {
        targetFocus.focus();
      } else if (methodEl) {
        methodEl.focus();
      }
    }
  }

  function showDirtyBanner(target, triggerEl = null) {
    pendingNavTarget = target;
    if (!dirtyReturnFocusEl && triggerEl && triggerEl.isConnected) {
      dirtyReturnFocusEl = triggerEl;
    }
    if (dirtyGuardEl) {
      dirtyGuardEl.hidden = false;
      const bodyEl = $("#dlgBody");
      if (bodyEl) bodyEl.scrollTop = 0;
      dirtyGuardEl.scrollIntoView({ block: "nearest" });
    }
    if (dirtySaveBtn) dirtySaveBtn.focus();
    announceStatus("لديك تعديلات غير محفوظة في إعدادات الحساب. يمكنك الحفظ والمتابعة أو تجاهل التعديلات أو متابعة التعديل.");
  }

  function completePendingNavigation(target, navOptions = {}) {
    dismissDirtyBanner(false);
    if (target === "location") {
      openLocationModal(null, { keepFocusOnTab: true, preserveToast: Boolean(navOptions.preserveToast) });
    } else {
      closeModal({ force: true });
    }
  }

  function validateAndSaveDraft() {
    clearValidationUI();
    const check = readDraftFromForm(true);
    if (!check.ok) {
      dismissDirtyBanner(false);
      if (errEl) {
        errEl.textContent = check.error;
        errEl.hidden = false;
      }
      if (check.badEl) {
        check.badEl.setAttribute("aria-invalid", "true");
        check.badEl.focus();
      }
      announceStatus(check.error);
      return false;
    }
    const previousCalcSettings = normalizeCalcSettings(state.calcSettings);
    const meta = getCalcMethodMeta(check.settings.method);
    if (typeof clearCalcSettingsDraft === "function") clearCalcSettingsDraft();
    applyCalcSettingsUpdate(check.settings, {
      message: `تم حفظ إعدادات الحساب (${meta.shortAr})`,
      undoSnapshot: previousCalcSettings
    });
    return true;
  }

  function renderPreview() {
    if (customSection && methodEl) {
      customSection.hidden = methodEl.value !== "Other";
    }
    if (methodHintEl && methodEl) {
      methodHintEl.textContent = getCalcMethodMeta(methodEl.value).anglesHint;
    }
    const draft = readDraftFromForm(false).settings;
    syncHubCalcUnsavedIndicator(draft);
    const { pt } = getBaseTimes(new Date(), draft);
    if (!previewGrid) return;
    previewGrid.innerHTML = PRAYER_ADJUSTMENT_FIELDS.map(f => `
      <div class="calc-preview-item" data-preview-prayer="${f.key}">
        <span class="calc-preview-name">${f.labelAr}</span>
        <span class="calc-preview-time" id="calcPreview_${f.key}">${fmtTime(pt[f.key])}</span>
      </div>
    `).join("");
    if (dirtyGuardEl && !dirtyGuardEl.hidden && !isCalcFormDirty()) {
      dismissDirtyBanner(false);
    }
  }

  function populateForm(settings) {
    const s = normalizeCalcSettings(settings);
    if (methodEl) methodEl.value = s.method;
    if (fajrAngleEl) fajrAngleEl.value = String(s.customAngles.fajr);
    if (maghribAngleEl) maghribAngleEl.value = String(s.customAngles.maghrib);
    if (ishaAngleEl) ishaAngleEl.value = String(s.customAngles.isha);
    if (highLatEl) highLatEl.value = s.highLatitudeRule;
    if (madhabEl) madhabEl.value = s.madhab;
    getOffsetInputs().forEach(({ key, el }) => {
      if (el) el.value = String(s.adjustments[key] || 0);
    });
    clearValidationUI();
    dismissDirtyBanner(false);
    renderPreview();
  }

  sharedRefs.activeCalcHubGuard = {
    isDirty: isCalcFormDirty,
    isBannerVisible: () => Boolean(dirtyGuardEl && !dirtyGuardEl.hidden),
    showBanner: showDirtyBanner,
    dismissBanner: dismissDirtyBanner,
    focusBanner: () => { if (dirtySaveBtn) dirtySaveBtn.focus(); },
    syncForm: populateForm
  };

  if (dirtySaveBtn) {
    dirtySaveBtn.onclick = () => {
      const target = pendingNavTarget || "close";
      if (validateAndSaveDraft()) {
        completePendingNavigation(target, { preserveToast: true });
      }
    };
  }
  if (dirtyDiscardBtn) {
    dirtyDiscardBtn.onclick = () => {
      const target = pendingNavTarget || "close";
      if (typeof clearCalcSettingsDraft === "function") clearCalcSettingsDraft();
      populateForm(state.calcSettings);
      completePendingNavigation(target);
    };
  }
  if (dirtyKeepBtn) {
    dirtyKeepBtn.onclick = () => {
      dismissDirtyBanner(true);
    };
  }

  if (formEl) {
    formEl.addEventListener("input", () => {
      clearValidationUI();
      renderPreview();
    });
    formEl.addEventListener("change", () => {
      clearValidationUI();
      renderPreview();
    });
    $$(".calc-step-btn", formEl).forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.stepKey;
        const delta = Number(btn.dataset.stepDelta) || 0;
        const input = $(`#calcOffset_${key}`);
        if (!input) return;
        const nextVal = clampOffset(clampOffset(input.value) + delta);
        input.value = String(nextVal);
        clearValidationUI();
        renderPreview();
      };
    });
    formEl.onsubmit = e => {
      e.preventDefault();
      if (validateAndSaveDraft()) {
        closeModal({ force: true });
      }
    };
  }

  if (resetBtn) {
    resetBtn.onclick = () => {
      const previousCalcSettings = normalizeCalcSettings(state.calcSettings);
      const defaults = cloneDefaultCalcSettings();
      state.calcSettingsDraft = null;
      applyCalcSettingsUpdate(defaults, {
        message: "تمت إعادة إعدادات الحساب إلى الافتراضي (الجعفري)",
        undoSnapshot: previousCalcSettings
      });
      populateForm(defaults);
    };
  }

  if (cancelBtn) {
    cancelBtn.onclick = () => closeModal({ triggerEl: cancelBtn });
  }

  readActiveCalcSettingsDraft = () => readDraftFromForm(false).settings;
  bindHubTabHandlers("calc");
  const switchToLocBtn = $("#calcSwitchToLocBtn");
  if (switchToLocBtn) {
    switchToLocBtn.onclick = () => requestHubLocationSwitch(switchToLocBtn);
  }

  renderPreview();
  showModal(triggerEl);
  if (options.keepFocusOnTab) {
    const calcTab = $("#hubTabCalc");
    if (calcTab) calcTab.focus();
  }
}

/* Search Indexing & Calendar Caching */
// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  readGeocodeCache,
  writeGeocodeCache,
  getCachedGeocode,
  setCachedGeocode,
  formatCoordFallbackLabel,
  isValidIanaTimeZone,
  resolveTimezoneForCoords,
  extractNominatimPlace,
  waitWithSignal,
  scheduleNominatimFetch,
  searchNominatim,
  reverseGeocodeNominatim,
  cancelPendingNominatimSearch,
  loadCitiesCatalog,
  ensureCitiesLoaded,
  applyLocationUpdate,
  showLocationDialogGpsError,
  requestGPS,
  isCitySelected,
  selectCatalogCity,
  createLocationListItem,
  renderLocationDialogLists,
  selectNominatimPlace,
  renderRemoteSearchResults,
  triggerRemoteLocationSearch,
  formatLocationCalcMethodText,
  hasUnsavedCalcDraft,
  syncHubCalcUnsavedIndicator,
  captureCalcSettingsDraft,
  clearActiveCalcDraftReader,
  clearCalcSettingsDraft,
  renderHubTabsHtml,
  requestHubLocationSwitch,
  bindHubTabHandlers,
  openLocationCalcHub,
  openLocationModal,
  openCalcSettingsModal,
  autoDetectLocationByIpIfUnset,
});

export {
  OFFLINE_FALLBACK_CITIES,
  NOMINATIM_SEARCH_URL,
  NOMINATIM_REVERSE_URL,
  NOMINATIM_DEBOUNCE_MS,
  NOMINATIM_MIN_INTERVAL_MS,
  NOMINATIM_TIMEOUT_MS,
  GEOCODE_CACHE_KEY,
  GEOCODE_CACHE_MAX_ENTRIES,
  GEOCODE_CACHE_TTL_MS,
  nominatimRuntime,
  readGeocodeCache,
  writeGeocodeCache,
  getCachedGeocode,
  setCachedGeocode,
  formatCoordFallbackLabel,
  isValidIanaTimeZone,
  resolveTimezoneForCoords,
  extractNominatimPlace,
  waitWithSignal,
  scheduleNominatimFetch,
  searchNominatim,
  reverseGeocodeNominatim,
  cancelPendingNominatimSearch,
  loadCitiesCatalog,
  ensureCitiesLoaded,
  applyLocationUpdate,
  showLocationDialogGpsError,
  requestGPS,
  isCitySelected,
  selectCatalogCity,
  createLocationListItem,
  renderLocationDialogLists,
  selectNominatimPlace,
  renderRemoteSearchResults,
  triggerRemoteLocationSearch,
  formatLocationCalcMethodText,
  readActiveCalcSettingsDraft,
  hasUnsavedCalcDraft,
  syncHubCalcUnsavedIndicator,
  captureCalcSettingsDraft,
  clearActiveCalcDraftReader,
  clearCalcSettingsDraft,
  renderHubTabsHtml,
  requestHubLocationSwitch,
  bindHubTabHandlers,
  openLocationCalcHub,
  openLocationModal,
  openCalcSettingsModal,
  autoDetectLocationByIpIfUnset
};
// @stitch-module-footer-end
