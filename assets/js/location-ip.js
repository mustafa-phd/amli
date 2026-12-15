// Lazy ES module: location-ip (IP geolocation and shared location helpers)
import {
  coreHooks,
  lazyHooks,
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
  announceStatus
} from "./state.js";

const toast = (...args) => coreHooks.toast(...args);
const loadProgressStore = (...args) => coreHooks.loadProgressStore(...args);
const loadHijriDate = (...args) => coreHooks.loadHijriDate(...args);
const getLocationPillText = (...args) => coreHooks.getLocationPillText(...args);
const persistLocation = (...args) => coreHooks.persistLocation(...args);
const syncLocationUI = (...args) => coreHooks.syncLocationUI(...args);
const invalidateWorshipCache = (...args) => coreHooks.invalidateWorshipCache(...args);
const renderWorshipTimes = (...args) => coreHooks.renderWorshipTimes(...args);
const normArSearch = (...args) => coreHooks.normArSearch(...args);
const renderCalendar = (...args) => coreHooks.renderCalendar(...args);
const renderDayOccasions = (...args) => coreHooks.renderDayOccasions(...args);
const refreshCalendarTools = (...args) => coreHooks.refreshCalendarTools?.(...args);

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

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findNearestCity(lat, lng, cities = state.cities) {
  if (!Array.isArray(cities) || !cities.length || !isValidCoords(lat, lng)) return null;
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    if (!c || !isValidCoords(c.lat, c.lng)) continue;
    const d = haversineKm(lat, lng, c.lat, c.lng);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best ? { city: best, distanceKm: bestDist } : null;
}

lazyHooks.findNearestCity = findNearestCity;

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
    : (Array.isArray(state.cities) && state.cities.length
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
  if (coreHooks.dayMatchCache && typeof coreHooks.dayMatchCache.clear === "function") {
    coreHooks.dayMatchCache.clear();
  }
  if (coreHooks.debouncedRenderDayOccasions && typeof coreHooks.debouncedRenderDayOccasions.cancel === "function") {
    coreHooks.debouncedRenderDayOccasions.cancel();
  }
  loadProgressStore();
  syncLocationUI();
  renderWorshipTimes();
  coreHooks.triggerBackgroundAlertSync?.({ force: true });
  renderCalendar();
  renderDayOccasions();
  refreshCalendarTools();
  state.renderedTabs.calendar = true;
  state.dirtyTabs.calendar = !state.dataLoaded;

  if (options.announce) {
    const msg = `تم تحديث الموقع إلى ${getLocationPillText(state.location)}`;
    toast(msg);
    announceStatus(msg);
  }
  return true;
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
  const nearest = findNearestCity(parsed.lat, parsed.lng, list);
  if (nearest && nearest.city && nearest.distanceKm <= IP_GEOLOCATION_NEAREST_KM) {
    return {
      lat: parsed.lat,
      lng: parsed.lng,
      cityAr: nearest.city.cityAr,
      countryAr: nearest.city.countryAr || "",
      tz: nearest.city.tz || parsed.tz || resolveTimezoneForCoords(parsed.lat, parsed.lng, nearest.city.countryAr || ""),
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

export {
  OFFLINE_FALLBACK_CITIES,
  haversineKm,
  findNearestCity,
  formatCoordFallbackLabel,
  isValidIanaTimeZone,
  resolveTimezoneForCoords,
  applyLocationUpdate,
  ipGeoRuntime,
  hasSavedLocationPreference,
  parseIpGeolocationPayload,
  resolveIpLocationToRecord,
  detectLocationByIp,
  autoDetectLocationByIpIfUnset
};
