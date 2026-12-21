// Lazy ES module: location-ip (IP geolocation and shared location helpers)
import TzDate from "./tz-date.js";
import {
  coreHooks,
  lazyHooks,
  IP_GEOLOCATION_ENDPOINT,
  IP_GEOLOCATION_TIMEOUT_MS,
  IP_GEOLOCATION_NEAREST_KM,
  VALID_LOCATION_SOURCES,
  isValidCoords,
  hasResolvedLocation,
  readSavedLocationRecord,
  state,
  isolateLtr,
  announceStatus
} from "./state.js";

const DEG2RAD = Math.PI / 180;

const OFFLINE_FALLBACK_CITIES = [
  { id: "amarah", cityAr: "العمارة", countryAr: "العراق", aliases: ["Amarah", "Al Amarah", "ميسان", "Maysan"], lat: 31.8356, lng: 47.1449, tz: "Asia/Baghdad" },
  { id: "baghdad", cityAr: "بغداد", countryAr: "العراق", aliases: ["Baghdad"], lat: 33.3152, lng: 44.3661, tz: "Asia/Baghdad" },
  { id: "najaf", cityAr: "النجف الأشرف", countryAr: "العراق", aliases: ["Najaf", "Al Najaf", "النجف"], lat: 32.0000, lng: 44.3360, tz: "Asia/Baghdad" },
  { id: "karbala", cityAr: "كربلاء المقدسة", countryAr: "العراق", aliases: ["Karbala", "Kerbala", "كربلاء"], lat: 32.6160, lng: 44.0249, tz: "Asia/Baghdad" },
  { id: "basra", cityAr: "البصرة", countryAr: "العراق", aliases: ["Basra", "Al Basra"], lat: 30.5085, lng: 47.7804, tz: "Asia/Baghdad" },
  { id: "mosul", cityAr: "الموصل", countryAr: "العراق", aliases: ["Mosul", "نينوى"], lat: 36.3489, lng: 43.1577, tz: "Asia/Baghdad" },
  { id: "erbil", cityAr: "أربيل", countryAr: "العراق", aliases: ["Erbil", "Arbil"], lat: 36.1911, lng: 44.0092, tz: "Asia/Baghdad" },
  { id: "nasiriyah", cityAr: "الناصرية", countryAr: "العراق", aliases: ["Nasiriyah", "ذي قار"], lat: 31.0439, lng: 46.2573, tz: "Asia/Baghdad" },
  { id: "hillah", cityAr: "الحلة", countryAr: "العراق", aliases: ["Hillah", "بابل"], lat: 32.4637, lng: 44.4196, tz: "Asia/Baghdad" },
  { id: "kut", cityAr: "الكوت", countryAr: "العراق", aliases: ["Kut", "واسط"], lat: 32.5128, lng: 45.8182, tz: "Asia/Baghdad" },
  { id: "makkah", cityAr: "مكة المكرمة", countryAr: "السعودية", aliases: ["Makkah", "Mecca", "مكة"], lat: 21.4225, lng: 39.8262, tz: "Asia/Riyadh" },
  { id: "madinah", cityAr: "المدينة المنورة", countryAr: "السعودية", aliases: ["Madinah", "Medina", "المدينة"], lat: 24.4672, lng: 39.6112, tz: "Asia/Riyadh" },
  { id: "riyadh", cityAr: "الرياض", countryAr: "السعودية", aliases: ["Riyadh"], lat: 24.7136, lng: 46.6753, tz: "Asia/Riyadh" },
  { id: "jeddah", cityAr: "جدة", countryAr: "السعودية", aliases: ["Jeddah"], lat: 21.4858, lng: 39.1925, tz: "Asia/Riyadh" },
  { id: "qatif", cityAr: "القطيف", countryAr: "السعودية", aliases: ["Qatif", "Al Qatif"], lat: 26.5654, lng: 49.9964, tz: "Asia/Riyadh" },
  { id: "mashhad", cityAr: "مشهد", countryAr: "إيران", aliases: ["Mashhad", "مشهد المقدسة"], lat: 36.2972, lng: 59.6067, tz: "Asia/Tehran" },
  { id: "qom", cityAr: "قم", countryAr: "إيران", aliases: ["Qom", "Qum", "قم المقدسة"], lat: 34.6416, lng: 50.8746, tz: "Asia/Tehran" },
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
  { id: "beirut", cityAr: "بيروت", countryAr: "لبنان", aliases: ["Beirut", "Lebanon"], lat: 33.8938, lng: 35.5018, tz: "Asia/Beirut" },
  { id: "amman", cityAr: "عمّان", countryAr: "الأردن", aliases: ["Amman", "عمان"], lat: 31.9454, lng: 35.9284, tz: "Asia/Amman" },
  { id: "jerusalem", cityAr: "القدس", countryAr: "فلسطين", aliases: ["Jerusalem", "Al Quds", "القدس الشريف"], lat: 31.7683, lng: 35.2137, tz: "Asia/Jerusalem" },
  { id: "cairo", cityAr: "القاهرة", countryAr: "مصر", aliases: ["Cairo", "Egypt"], lat: 30.0444, lng: 31.2357, tz: "Africa/Cairo" },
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
  { id: "london", cityAr: "لندن", countryAr: "المملكة المتحدة", aliases: ["London", "UK"], lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
  { id: "paris", cityAr: "باريس", countryAr: "فرنسا", aliases: ["Paris", "France"], lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
  { id: "berlin", cityAr: "برلين", countryAr: "ألمانيا", aliases: ["Berlin", "Germany"], lat: 52.5200, lng: 13.4050, tz: "Europe/Berlin" },
  { id: "stockholm", cityAr: "ستوكهولم", countryAr: "السويد", aliases: ["Stockholm", "Sweden"], lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm" },
  { id: "dearborn", cityAr: "ديربورن", countryAr: "الولايات المتحدة", aliases: ["Dearborn", "Michigan"], lat: 42.3223, lng: -83.1763, tz: "America/Detroit" },
  { id: "newyork", cityAr: "نيويورك", countryAr: "الولايات المتحدة", aliases: ["New York", "NYC"], lat: 40.7128, lng: -74.0060, tz: "America/New_York" },
  { id: "sydney", cityAr: "سيدني", countryAr: "أستراليا", aliases: ["Sydney", "Australia"], lat: -33.8688, lng: 151.2093, tz: "Australia/Sydney" }
];

function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLng = (lng2 - lng1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLng / 2) ** 2;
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
  return `إحداثيات (${isolateLtr(`${Number(lat).toFixed(2)}، ${Number(lng).toFixed(2)}`)})`;
}

function isValidIanaTimeZone(tz) {
  return TzDate.isValidTimeZone(tz);
}

function getCitiesCatalog(catalog = null) {
  if (Array.isArray(catalog) && catalog.length) return catalog;
  return Array.isArray(state.cities) && state.cities.length ? state.cities : OFFLINE_FALLBACK_CITIES;
}

function resolveTimezoneForCoords(lat, lng, countryAr = "", citiesList = null) {
  if (!isValidCoords(lat, lng)) return "";
  const nearest = findNearestCity(lat, lng, getCitiesCatalog(citiesList));
  if (nearest && nearest.city && isValidIanaTimeZone(nearest.city.tz)) {
    const normCountry = countryAr ? coreHooks.normArSearch(countryAr) : "";
    const cityCountry = nearest.city.countryAr ? coreHooks.normArSearch(nearest.city.countryAr) : "";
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
  const wasUnset = !hasResolvedLocation(state.location, state.coords);
  const source = VALID_LOCATION_SOURCES.has(nextLoc.source) ? nextLoc.source : "manual";
  state.location = {
    lat: Number(nextLoc.lat),
    lng: Number(nextLoc.lng),
    cityAr: typeof nextLoc.cityAr === "string" ? nextLoc.cityAr.trim() : "",
    countryAr: typeof nextLoc.countryAr === "string" ? nextLoc.countryAr.trim() : "",
    tz: typeof nextLoc.tz === "string" ? nextLoc.tz.trim() : "",
    source
  };
  state.locationStatus = "resolved";
  state.locationNeedsMigration = Boolean(options.needsMigration);
  state.coords = { lat: state.location.lat, lng: state.location.lng };
  coreHooks.persistLocation(state.location);

  const isQuietPostPaint = !wasUnset && (source === "ip" || source === "gps") && !options.announce && Boolean(options.deferWorshipReflow) && state.activeTab === "times";
  coreHooks.syncLocationTimezoneEffects({ syncUI: true, deferWorshipReflow: isQuietPostPaint });

  if (options.announce) {
    const msg = `تم تحديث الموقع إلى ${coreHooks.getLocationPillText(state.location)}`;
    coreHooks.toast(msg);
  }
  return true;
}

const ipGeoRuntime = {
  inFlight: null,
  gpsInFlight: null
};

function hasSavedLocationPreference() {
  if (typeof localStorage === "undefined") return false;
  const rec = readSavedLocationRecord();
  return Boolean(rec && rec.source !== "default" && rec.source !== "unset");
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
  const nearest = findNearestCity(parsed.lat, parsed.lng, getCitiesCatalog(catalog));
  const useNearest = Boolean(nearest && nearest.city && nearest.distanceKm <= IP_GEOLOCATION_NEAREST_KM);
  const countryAr = useNearest ? (nearest.city.countryAr || "") : (parsed.country || "");
  return {
    lat: parsed.lat,
    lng: parsed.lng,
    cityAr: useNearest ? nearest.city.cityAr : (parsed.city || formatCoordFallbackLabel(parsed.lat, parsed.lng)),
    countryAr,
    tz: (useNearest ? nearest.city.tz : "") || parsed.tz || resolveTimezoneForCoords(parsed.lat, parsed.lng, countryAr),
    source: "ip"
  };
}

async function detectLocationByIp(options = {}) {
  const hasPrefetched = Boolean(
    options &&
    options.prefetchedResponsePromise &&
    typeof options.prefetchedResponsePromise.then === "function"
  );
  const fetchImpl = typeof options.fetchImpl === "function"
    ? options.fetchImpl
    : (typeof fetch === "function" ? fetch : null);
  if (!hasPrefetched && !fetchImpl) return null;
  if (options.respectOnlinePref !== false && state.onlineGeocodingEnabled === false) return null;
  if (options.ignoreNavigatorOffline !== true && typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : IP_GEOLOCATION_TIMEOUT_MS;
  const endpoint = typeof options.endpoint === "string" && options.endpoint
    ? options.endpoint
    : IP_GEOLOCATION_ENDPOINT;

  let timerId = null;
  try {
    let res;
    if (hasPrefetched) {
      res = await Promise.race([
        options.prefetchedResponsePromise,
        new Promise(resolve => {
          timerId = setTimeout(() => resolve(null), timeoutMs);
        })
      ]);
    } else {
      const controller = new AbortController();
      timerId = setTimeout(() => {
        try { controller.abort(); } catch {}
      }, timeoutMs);
      res = await fetchImpl(endpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
    }
    if (!res || !res.ok) return null;
    const data = await res.json();
    return resolveIpLocationToRecord(data, options.catalog || null);
  } catch {
    return null;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

function isUnsetLocation() {
  return Boolean(!hasResolvedLocation(state.location, state.coords) && !hasSavedLocationPreference());
}

// Unset and "ip" are not exact GPS fixes: a real GPS fix (when the browser already granted it) replaces them.
function isApproxLocation() {
  return Boolean(!hasResolvedLocation(state.location, state.coords) || state.location?.source === "ip");
}

function markLocationDetectionFailedIfStillUnset() {
  if (hasResolvedLocation(state.location, state.coords)) return;
  const alreadyFailed = state.locationStatus === "failed";
  state.locationStatus = "failed";
  coreHooks.syncLocationUI?.();
  coreHooks.renderWorshipTimes?.();
  if (state.activeModal?.isMonthlyTimetable) {
    lazyHooks.renderMonthlyTimetableBody?.({ announce: false });
  }
  if (!alreadyFailed) {
    announceStatus("تعذّر تحديد موقعك تلقائياً. يمكنك اختيار مدينتك يدوياً أو إعادة المحاولة.", { politeness: "assertive" });
  }
}

async function tryGrantedGpsLocation() {
  try {
    if (typeof navigator === "undefined" || !navigator.geolocation || !navigator.permissions?.query) return null;
    const perm = await navigator.permissions.query({ name: "geolocation" });
    if (perm.state !== "granted") return null; // never prompt at startup
    const fix = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }));
    const lat = fix.coords.latitude, lng = fix.coords.longitude;
    if (!isValidCoords(lat, lng)) return null;
    const nearest = findNearestCity(lat, lng, getCitiesCatalog(null));
    const named = Boolean(nearest && nearest.city && nearest.distanceKm <= 30);
    const countryAr = named ? (nearest.city.countryAr || "") : "";
    return {
      lat, lng,
      cityAr: named ? nearest.city.cityAr : formatCoordFallbackLabel(lat, lng),
      countryAr,
      tz: (named ? nearest.city.tz : "") || resolveTimezoneForCoords(lat, lng, countryAr),
      source: "gps"
    };
  } catch {
    return null;
  }
}

function getOrStartGrantedGpsLookup() {
  if (ipGeoRuntime.gpsInFlight) return ipGeoRuntime.gpsInFlight;
  const gpsTask = tryGrantedGpsLocation()
    .catch(() => null)
    .finally(() => {
      if (ipGeoRuntime.gpsInFlight === gpsTask) {
        ipGeoRuntime.gpsInFlight = null;
      }
    });
  ipGeoRuntime.gpsInFlight = gpsTask;
  return gpsTask;
}

function autoDetectLocationByIpIfUnset(options = {}) {
  if (ipGeoRuntime.inFlight) return ipGeoRuntime.inFlight;
  if (!isApproxLocation()) return Promise.resolve(null);
  const wasUnset = isUnsetLocation();
  if (wasUnset) state.locationStatus = "resolving";
  const deferWorshipReflow = () => typeof options.shouldDeferWorshipReflow === "function"
    ? Boolean(options.shouldDeferWorshipReflow())
    : Boolean(options.deferWorshipReflow);

  if (!wasUnset) {
    // Returning visit with an approximate IP location: keep it rendered and upgrade via granted GPS in background only.
    const bgTask = getOrStartGrantedGpsLookup().then(gps => {
      if (gps && isApproxLocation()) {
        applyLocationUpdate(gps, { announce: false, deferWorshipReflow: deferWorshipReflow() });
        return state.location;
      }
      return null;
    }).catch(() => null).finally(() => {
      if (ipGeoRuntime.inFlight === bgTask) ipGeoRuntime.inFlight = null;
    });
    ipGeoRuntime.inFlight = bgTask;
    return bgTask;
  }

  // Cold visit: start IP geolocation (consuming prefetchedResponsePromise immediately) and granted GPS in parallel.
  const task = new Promise(resolve => {
    let settled = false;
    const resolveFirst = loc => {
      if (settled) return;
      settled = true;
      resolve(loc);
    };

    const ipHandled = detectLocationByIp(options)
      .catch(() => null)
      .then(ipLoc => {
        if (ipLoc && isUnsetLocation()) {
          applyLocationUpdate(ipLoc, { announce: false, deferWorshipReflow: deferWorshipReflow() });
          resolveFirst(state.location);
        }
        return ipLoc;
      });

    const gpsHandled = getOrStartGrantedGpsLookup()
      .then(gps => {
        if (gps && isApproxLocation()) {
          applyLocationUpdate(gps, { announce: false, deferWorshipReflow: deferWorshipReflow() });
          resolveFirst(state.location);
        }
        return gps;
      });

    Promise.allSettled([ipHandled, gpsHandled]).then(() => {
      if (!hasResolvedLocation(state.location, state.coords)) {
        markLocationDetectionFailedIfStillUnset();
      }
      resolveFirst(hasResolvedLocation(state.location, state.coords) ? state.location : null);
    });
  }).finally(() => {
    if (ipGeoRuntime.inFlight === task) ipGeoRuntime.inFlight = null;
  });

  ipGeoRuntime.inFlight = task;
  return task;
}

export {
  OFFLINE_FALLBACK_CITIES,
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
