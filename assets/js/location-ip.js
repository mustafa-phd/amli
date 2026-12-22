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

const OFFLINE_FALLBACK_CITIES_URL = "./data/offline_fallback_cities.json";
let offlineFallbackCitiesCache = null;
let offlineFallbackCitiesPromise = null;
let nodeFallbackCities = null;

if (typeof process !== "undefined" && process.versions?.node) {
  try {
    const { readFileSync } = await import("node:fs");
    const parsed = JSON.parse(readFileSync(new URL("../../data/offline_fallback_cities.json", import.meta.url), "utf8"));
    if (Array.isArray(parsed) && parsed.length) nodeFallbackCities = parsed;
  } catch {}
}

function getLoadedOfflineFallbackCities() {
  if (Array.isArray(offlineFallbackCitiesCache) && offlineFallbackCitiesCache.length) {
    return offlineFallbackCitiesCache;
  }
  return Array.isArray(nodeFallbackCities) ? nodeFallbackCities : [];
}

async function loadOfflineFallbackCities(fetchImpl = null) {
  if (Array.isArray(offlineFallbackCitiesCache) && offlineFallbackCitiesCache.length) {
    return offlineFallbackCitiesCache;
  }
  if (offlineFallbackCitiesPromise) return offlineFallbackCitiesPromise;
  const fetcher = typeof fetchImpl === "function"
    ? fetchImpl
    : (typeof fetch === "function" ? fetch : null);
  if (!fetcher) return [];
  offlineFallbackCitiesPromise = Promise.resolve()
    .then(() => fetcher(OFFLINE_FALLBACK_CITIES_URL))
    .then(res => (res && res.ok ? res.json() : null))
    .then(parsed => {
      if (Array.isArray(parsed) && parsed.length) {
        offlineFallbackCitiesCache = parsed;
        return offlineFallbackCitiesCache;
      }
      offlineFallbackCitiesPromise = null;
      return [];
    })
    .catch(() => {
      offlineFallbackCitiesPromise = null;
      return [];
    });
  return offlineFallbackCitiesPromise;
}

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
  return Array.isArray(state.cities) && state.cities.length ? state.cities : getLoadedOfflineFallbackCities();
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
    const parsed = parseIpGeolocationPayload(data);
    if (!parsed) return null;
    const hasCallerCatalog = Array.isArray(options.catalog) && options.catalog.length > 0;
    const hasStateCities = Array.isArray(state.cities) && state.cities.length > 0;
    if (!hasCallerCatalog && !hasStateCities && (!parsed.city || !parsed.tz || !isValidIanaTimeZone(parsed.tz))) {
      await loadOfflineFallbackCities();
    }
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
    if (!Array.isArray(state.cities) || !state.cities.length) {
      await loadOfflineFallbackCities();
    }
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
  loadOfflineFallbackCities,
  getLoadedOfflineFallbackCities,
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
