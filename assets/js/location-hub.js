// Lazy ES module: location-hub

import AstroEngine from "./astro-engine.js";
import PrayerTiming from "./prayer-timing.js";
import { serializeCalcSettingsKey, HIGH_LATITUDE_RULE_IDS, ASR_MADHAB_IDS } from "./sunset-boundary.js";
import {
  loadOfflineFallbackCities,
  getLoadedOfflineFallbackCities,
  findNearestCity,
  formatCoordFallbackLabel,
  isValidIanaTimeZone,
  resolveTimezoneForCoords,
  applyLocationUpdate,
  detectLocationByIp,
  autoDetectLocationByIpIfUnset
} from "./location-ip.js";
import {
  $,
  coreHooks,
  lazyHooks,
  sharedRefs,
  readLocalStorageJson,
  writeLocalStorageJson,
  isOfflineNow,
  isValidCoords,
  hasResolvedLocation,
  state,
  SVG_SPRITE_HREF,
  ic,
  announceStatus,
  setFieldError,
  clearFieldError,
  hideAndMoveFocus,
  isolateLtr,
  isViewportMinWidth
} from "./state.js";
const { CALC_SETTINGS_VERSION, CALC_ANGLE_MIN, CALC_ANGLE_MAX, CALC_METHODS, DEFAULT_CALC_SETTINGS } = coreHooks;
const CALC_METHOD_ANGLES_HINT = Object.freeze({
  Jafari: `الفجر ${isolateLtr("16°")} · المغرب ${isolateLtr("4.5°")} · العشاء ${isolateLtr("14°")}`,
  Tehran: `الفجر ${isolateLtr("17.7°")} · المغرب ${isolateLtr("4.5°")} · العشاء ${isolateLtr("14°")}`,
  MuslimWorldLeague: `الفجر ${isolateLtr("18°")} · العشاء ${isolateLtr("17°")}`,
  Egyptian: `الفجر ${isolateLtr("19.5°")} · العشاء ${isolateLtr("17.5°")}`,
  Karachi: `الفجر ${isolateLtr("18°")} · العشاء ${isolateLtr("18°")}`,
  UmmAlQura: `الفجر ${isolateLtr("18.5°")} · العشاء 90 د`,
  Dubai: `الفجر ${isolateLtr("18.2°")} · العشاء ${isolateLtr("18.2°")}`,
  MoonsightingCommittee: `الفجر ${isolateLtr("18°")} · العشاء ${isolateLtr("18°")}`,
  NorthAmerica: `الفجر ${isolateLtr("15°")} · العشاء ${isolateLtr("15°")}`,
  Kuwait: `الفجر ${isolateLtr("18°")} · العشاء ${isolateLtr("17.5°")}`,
  Qatar: `الفجر ${isolateLtr("18°")} · العشاء 90 د`,
  Singapore: `الفجر ${isolateLtr("20°")} · العشاء ${isolateLtr("18°")}`,
  Turkey: `الفجر ${isolateLtr("18°")} · العشاء ${isolateLtr("17°")}`,
  Other: "تحديد زوايا الفجر والمغرب والعشاء يدوياً"
});
const HIGH_LATITUDE_RULE_LABELS = Object.freeze({
  recommended: "تلقائي حسب خط العرض (موصى به)",
  MiddleOfTheNight: "منتصف الليل",
  SeventhOfTheNight: "سُبع الليل",
  TwilightAngle: "زاوية الشفق"
});
const ASR_MADHAB_LABELS = Object.freeze({
  Shafi: "الجمهور / الشافعي (ظل المثل)",
  Hanafi: "الحنفي (ظل المثلين)"
});
const HIGH_LATITUDE_RULES = HIGH_LATITUDE_RULE_IDS.map(id => ({ id, labelAr: HIGH_LATITUDE_RULE_LABELS[id] }));
const ASR_MADHABS = ASR_MADHAB_IDS.map(id => ({ id, labelAr: ASR_MADHAB_LABELS[id] }));
const PRAYER_ADJUSTMENT_FIELDS = [
  { key: "fajr", labelAr: "الفجر" },
  { key: "sunrise", labelAr: "الشروق" },
  { key: "dhuhr", labelAr: "الظهر" },
  { key: "asr", labelAr: "العصر" },
  { key: "maghrib", labelAr: "المغرب" },
  { key: "isha", labelAr: "العشاء" },
  { key: "nightPrayer", labelAr: "صلاة الليل" }
];
function getCalcMethodAnglesHint(methodId) {
  return CALC_METHOD_ANGLES_HINT[methodId] || CALC_METHOD_ANGLES_HINT.Jafari;
}
const toast = (...args) => coreHooks.toast(...args);
const matchesAllTokens = (...args) => coreHooks.matchesAllTokens(...args);
const getLocationPillText = (...args) => coreHooks.getLocationPillText(...args);
const getLocationSourceLabel = (...args) => coreHooks.getLocationSourceLabel(...args);
const formatApproxCoords = (lat, lng) => {
  if (typeof coreHooks.formatApproxCoords === "function") return coreHooks.formatApproxCoords(lat, lng);
  const la = Number(lat);
  const ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) ? `${la.toFixed(2)}°, ${ln.toFixed(2)}°` : "";
};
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
function isCalcDraftDirty(draft, saved) {
  return serializeCalcSettingsKey(normalizeCalcSettings(draft)) !== serializeCalcSettingsKey(normalizeCalcSettings(saved));
}
function handleCalcDirtyNavigationAttempt(target, triggerEl = null) {
  if (!state.calcDialogOpen || !sharedRefs.activeCalcHubGuard) return false;
  if (!sharedRefs.activeCalcHubGuard.isDirty()) return false;
  sharedRefs.activeCalcHubGuard.showBanner(target, triggerEl);
  return true;
}
function handleCalcDirtyCloseAttempt(options = {}) {
  if (!state.calcDialogOpen || !sharedRefs.activeCalcHubGuard) return false;
  if (sharedRefs.activeCalcHubGuard.isBannerVisible()) {
    if (options && options.fromEscape) {
      sharedRefs.activeCalcHubGuard.dismissBanner(true);
    } else {
      sharedRefs.activeCalcHubGuard.focusBanner();
    }
    return true;
  }
  if (!sharedRefs.activeCalcHubGuard.isDirty()) return false;
  sharedRefs.activeCalcHubGuard.showBanner("close", (options && options.triggerEl) || document.activeElement);
  return true;
}
const getBaseTimes = (now, settingsOverride, tzOverride) => {
  if (typeof coreHooks.getBaseTimes === "function") {
    return coreHooks.getBaseTimes(now, settingsOverride, tzOverride);
  }
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) return null;
  const coords = { lat: state.coords.lat, lng: state.coords.lng };
  const activeSettings = settingsOverride || state.calcSettings || DEFAULT_CALC_SETTINGS;
  const timeZone = tzOverride !== undefined
    ? tzOverride
    : (state.location && typeof state.location.tz === "string" ? state.location.tz.trim() : "");
  return PrayerTiming.computePrayerTimes(coords, now, activeSettings, {
    engine: AstroEngine,
    timeZone
  });
};
const applyCalcSettingsUpdate = (...args) => coreHooks.applyCalcSettingsUpdate(...args);
const normArSearch = (...args) => coreHooks.normArSearch(...args);
const escapeHtml = (...args) => coreHooks.escapeHtml(...args);
const showModal = (...args) => coreHooks.showModal(...args);
const resetSharedModalState = (...args) => coreHooks.resetSharedModalState(...args);
const closeModal = (...args) => coreHooks.closeModal(...args);
const isManifestFileStale = (...args) => (
  typeof coreHooks.isManifestFileStale === "function"
    ? coreHooks.isManifestFileStale(...args)
    : false
);
const recordManifestFileHash = (...args) => (
  typeof coreHooks.recordManifestFileHash === "function"
    ? coreHooks.recordManifestFileHash(...args)
    : undefined
);

function validateManualCoords(latRaw, lngRaw) {
  const lat = parseCalcNumber(latRaw);
  const lng = parseCalcNumber(lngRaw);
  if (!Number.isFinite(lat)) {
    return { ok: false, field: "lat", error: `يرجى إدخال قيمة رقمية صحيحة لخط العرض (بين ${isolateLtr("-90")} و 90).` };
  }
  if (lat < -90 || lat > 90) {
    return { ok: false, field: "lat", error: `خط العرض خارج النطاق المسموح به (يجب أن يكون بين ${isolateLtr("-90")} و 90).` };
  }
  if (!Number.isFinite(lng)) {
    return { ok: false, field: "lng", error: `يرجى إدخال قيمة رقمية صحيحة لخط الطول (بين ${isolateLtr("-180")} و 180).` };
  }
  if (lng < -180 || lng > 180) {
    return { ok: false, field: "lng", error: `خط الطول خارج النطاق المسموح به (يجب أن يكون بين ${isolateLtr("-180")} و 180).` };
  }
  return { ok: true, lat, lng, field: null, error: "" };
}

function indexCitiesCatalog(rawCities) {
  if (!Array.isArray(rawCities)) return [];
  const out = [];
  for (let i = 0; i < rawCities.length; i++) {
    const c = rawCities[i];
    if (!c || typeof c.cityAr !== "string" || !isValidCoords(c.lat, c.lng)) continue;
    const aliases = Array.isArray(c.aliases) ? c.aliases.filter(a => typeof a === "string") : [];
    const countryAr = typeof c.countryAr === "string" ? c.countryAr : "";
    out.push({
      id: typeof c.id === "string" && c.id ? c.id : `city_${i}`,
      cityAr: c.cityAr.trim(),
      countryAr: countryAr.trim(),
      aliases,
      lat: c.lat,
      lng: c.lng,
      tz: typeof c.tz === "string" ? c.tz.trim() : "",
      _cityNorm: normArSearch(c.cityAr),
      _aliasesNorm: aliases.map(a => normArSearch(a)),
      _search: normArSearch([c.cityAr, countryAr, ...aliases].join(" "))
    });
  }
  return out;
}

function filterCities(cities, query) {
  if (!Array.isArray(cities)) return [];
  const q = normArSearch(query);
  if (!q) return cities;
  const tokens = q.split(" ").filter(Boolean);
  const scored = [];
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    const searchHay = c._search !== undefined
      ? c._search
      : normArSearch([c.cityAr, c.countryAr, ...(c.aliases || [])].join(" "));
    if (!matchesAllTokens(searchHay, tokens)) continue;
    const cityNorm = c._cityNorm !== undefined ? c._cityNorm : normArSearch(c.cityAr);
    const aliasesNorm = c._aliasesNorm !== undefined
      ? c._aliasesNorm
      : (c.aliases || []).map(a => normArSearch(a));
    let rank = 2;
    if (cityNorm === q || aliasesNorm.includes(q)) rank = 0;
    else if (cityNorm.startsWith(q) || aliasesNorm.some(a => a.startsWith(q))) rank = 1;
    scored.push({ city: c, rank, idx: i });
  }
  scored.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
  return scored.map(s => s.city);
}

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const LOCAL_SEARCH_DEBOUNCE_MS = 70;
const NOMINATIM_DEBOUNCE_MS = 400;
const NOMINATIM_MIN_INTERVAL_MS = 1000;
const NOMINATIM_TIMEOUT_MS = 5000;
const GEOCODE_CACHE_KEY = "mafatih_geocode_cache_v1";
const GEOCODE_CACHE_MAX_ENTRIES = 40;
const GEOCODE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const nominatimRuntime = {
  lastRequestAt: 0
};

let geocodeCacheMem = null;
let geocodeCacheStorageRef = null;
let geocodeCacheRaw = null;

function readGeocodeCache() {
  const ls = typeof localStorage !== "undefined" ? localStorage : null;
  let raw = null;
  if (ls) {
    try { raw = ls.getItem(GEOCODE_CACHE_KEY); } catch { raw = null; }
  }
  if (geocodeCacheMem && geocodeCacheStorageRef === ls && raw === geocodeCacheRaw) {
    return geocodeCacheMem;
  }
  geocodeCacheMem = readLocalStorageJson(GEOCODE_CACHE_KEY, {}, { plainObject: true });
  geocodeCacheStorageRef = ls;
  geocodeCacheRaw = raw;
  return geocodeCacheMem;
}

function writeGeocodeCache(cacheObj) {
  const ls = typeof localStorage !== "undefined" ? localStorage : null;
  writeLocalStorageJson(GEOCODE_CACHE_KEY, cacheObj);
  geocodeCacheMem = cacheObj;
  geocodeCacheStorageRef = ls;
  try { geocodeCacheRaw = ls ? ls.getItem(GEOCODE_CACHE_KEY) : null; } catch { geocodeCacheRaw = null; }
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

function createAbortError() {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function waitWithSignal(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(createAbortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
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
    throw createAbortError();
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

function setHiddenIfChanged(el, hidden) {
  const next = Boolean(hidden);
  if (el && el.hidden !== next) el.hidden = next;
}

function setTextIfChanged(el, text) {
  const next = String(text ?? "");
  if (el && el.textContent !== next) el.textContent = next;
}

function trimExcessChildren(container, keepCount = 0) {
  if (!container) return;
  while (container.children.length > keepCount) {
    const last = container.lastElementChild;
    if (!last) break;
    last.remove();
  }
}

function cancelPendingNominatimSearch() {
  locationSearchController.cancelAll();
}

async function loadCitiesCatalog(options = {}) {
  try {
    if (options && options.prefetchedCitiesPromise && typeof options.prefetchedCitiesPromise.then === "function") {
      const prefetched = await options.prefetchedCitiesPromise;
      if (Array.isArray(prefetched)) return indexCitiesCatalog(prefetched);
    }
    const forceRefresh = Boolean(options && options.forceRefresh);
    const res = forceRefresh
      ? await fetch("./data/cities.json", { cache: "reload" })
      : await fetch("./data/cities.json");
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed)) return indexCitiesCatalog(parsed);
    }
  } catch {}
  return ensureIndexedOfflineFallbackCities();
}

function isLocationDialogOpen() {
  return Boolean(state.locationDialogOpen && !$("#modalRoot")?.hidden);
}

function ensureCitiesLoaded(options = {}) {
  const citiesStale = isManifestFileStale("cities.json");
  if (state.citiesLoaded && !citiesStale) return Promise.resolve(state.cities);
  if (state.citiesPromise) return state.citiesPromise;
  const loadOpts = {
    forceRefresh: citiesStale,
    prefetchedCitiesPromise: options && options.prefetchedCitiesPromise ? options.prefetchedCitiesPromise : null
  };
  state.citiesPromise = loadCitiesCatalog(loadOpts).then(cities => {
    state.cities = cities;
    state.citiesLoaded = true;
    recordManifestFileHash("cities.json");
    migrateLegacyLocationIfNeeded();
    if (isLocationDialogOpen()) {
      locationSearchController.renderImmediate();
    }
    state.citiesPromise = null;
    return state.cities;
  }).catch(() => {
    state.citiesPromise = null;
    return state.cities;
  });
  return state.citiesPromise;
}

function showLocationDialogGpsError(msg, { denied = false } = {}) {
  const errEl = $("#locGpsError");
  const searchInput = $("#locSearchInput");
  if (errEl) {
    errEl.textContent = "";
    const msgP = document.createElement("p");
    msgP.className = "loc-gps-error-msg";
    msgP.textContent = msg;
    errEl.appendChild(msgP);
    if (denied) {
      const steps = document.createElement("ol");
      steps.className = "loc-gps-steps";
      [
        "اضغط أيقونة القفل أو إعدادات الموقع بجانب شريط العنوان في المتصفح واختر «السماح» للموقع الجغرافي.",
        "على أجهزة iOS: افتح الإعدادات > الخصوصية والأمن > خدمات الموقع > Safari ثم فعّل «أثناء استخدام التطبيق».",
        "بعد تفعيل الإذن، اضغط «إعادة محاولة GPS» أدناه أو اختر مدينتك مباشرة من القائمة."
      ].forEach(stepText => {
        const li = document.createElement("li");
        li.textContent = stepText;
        steps.appendChild(li);
      });
      errEl.appendChild(steps);
    }
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.id = "locGpsRetryBtn";
    retryBtn.className = "btn tonal sl loc-gps-retry-btn";
    retryBtn.innerHTML = `${ic("my_location", "s16")}<span>إعادة محاولة GPS</span>`;
    retryBtn.onclick = () => requestGPS(true, { fromDialog: true });
    errEl.appendChild(retryBtn);
    errEl.hidden = false;
  }
  if (searchInput && !denied) {
    searchInput.focus();
  }
  announceStatus(msg);
}

function showLocationDialogIpStatus(msg, { preserveGpsError = false } = {}) {
  if (!preserveGpsError) {
    const errEl = $("#locGpsError");
    if (errEl) errEl.hidden = true;
  }
  const ipEl = $("#locIpStatus");
  if (ipEl) {
    ipEl.textContent = msg;
    ipEl.hidden = false;
  }
  announceStatus(msg);
}

function handleGpsUnavailableWithIpFallback(manual, fromDialog, options, gpsErrorMsg, { denied = false } = {}) {
  if (!manual && !fromDialog) {
    state.gpsLoading = false;
    syncLocationUI();
    return Promise.resolve(null);
  }
  const hasExactSavedCoords = Boolean(
    state.location &&
    (state.location.source === "gps" || state.location.source === "manual") &&
    isValidCoords(state.location.lat, state.location.lng)
  );
  if (hasExactSavedCoords) {
    state.gpsLoading = false;
    syncLocationUI();
    presentGpsUnavailableError(gpsErrorMsg, { denied, fromDialog, manual, triggerEl: options.triggerEl });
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
      if (fromDialog && isLocationDialogOpen()) {
        locationSearchController.renderImmediate();
        if (denied) {
          showLocationDialogGpsError(gpsErrorMsg, { denied: true });
          showLocationDialogIpStatus(statusMsg, { preserveGpsError: true });
        } else {
          showLocationDialogIpStatus(statusMsg);
        }
      }
      toast(`تم تحديد الموقع التقريبي عبر IP: ${cityLabel}`);
      announceStatus(statusMsg);
      return state.location;
    }
    syncLocationUI();
    presentGpsUnavailableError(gpsErrorMsg, { denied, fromDialog, manual, triggerEl: options.triggerEl });
    return null;
  }).catch(() => {
    state.gpsLoading = false;
    syncLocationUI();
    presentGpsUnavailableError(gpsErrorMsg, { denied, fromDialog, manual, triggerEl: options.triggerEl });
    return null;
  });
}

function createCheckIcon() {
  if (typeof document.createElementNS === "function") {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "ms s16");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(svgNS, "use");
    use.setAttribute("href", `${SVG_SPRITE_HREF}#ic-check`);
    svg.appendChild(use);
    return svg;
  }
  const iconWrap = document.createElement("span");
  iconWrap.innerHTML = ic("check", "s16");
  return iconWrap.firstChild || iconWrap;
}

function createEl(tag, className = "", text = null, attrs = null) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== null) el.textContent = text;
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  }
  return el;
}

function createLocationMainSpan(cityText, countryText) {
  const mainEl = createEl("span", "loc-item-main");
  mainEl.appendChild(createEl("span", "loc-item-city", cityText));
  mainEl.appendChild(createEl("span", "loc-item-country", countryText));
  return mainEl;
}

function buildCityRowItem({ active, cityText, countryText, endEl, dataset, onClick }) {
  return createLocationListItem({
    active,
    dataset,
    children: [createLocationMainSpan(cityText, countryText), endEl],
    onClick
  });
}

const catalogRowRefs = new WeakMap();
const boundCityListEls = new WeakSet();

function createCatalogCityRow(city, active) {
  const li = document.createElement("li");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "loc-item sl" + (active ? " active" : "");
  btn.setAttribute("aria-pressed", String(Boolean(active)));
  btn.dataset.cityId = String(city.id);

  const mainEl = createEl("span", "loc-item-main");
  const cityEl = createEl("span", "loc-item-city", city.cityAr);
  const countryEl = createEl("span", "loc-item-country", city.countryAr || "");
  mainEl.appendChild(cityEl);
  mainEl.appendChild(countryEl);

  const endEl = createEl("span", "loc-item-end");
  let checkEl = null;
  if (active) {
    checkEl = createCheckIcon();
    endEl.appendChild(checkEl);
  }

  btn.appendChild(mainEl);
  btn.appendChild(endEl);
  li.appendChild(btn);
  catalogRowRefs.set(li, { btn, cityEl, countryEl, endEl, checkEl });
  return li;
}

function updateCatalogCityRow(li, city, active) {
  const refs = catalogRowRefs.get(li);
  if (!refs) return false;
  const isActive = Boolean(active);
  const nextCityId = String(city.id);
  if (refs.btn.dataset.cityId !== nextCityId) refs.btn.dataset.cityId = nextCityId;
  const nextPressed = String(isActive);
  if (refs.btn.getAttribute("aria-pressed") !== nextPressed) {
    refs.btn.setAttribute("aria-pressed", nextPressed);
  }
  if (refs.btn.classList.contains("active") !== isActive) {
    refs.btn.classList.toggle("active", isActive);
  }
  setTextIfChanged(refs.cityEl, city.cityAr);
  setTextIfChanged(refs.countryEl, city.countryAr || "");
  if (isActive) {
    if (!refs.checkEl) refs.checkEl = createCheckIcon();
    if (refs.checkEl.parentNode !== refs.endEl) refs.endEl.appendChild(refs.checkEl);
  } else if (refs.checkEl && refs.checkEl.parentNode === refs.endEl) {
    refs.checkEl.remove();
  }
  return true;
}

function appendCatalogCityItems(listWrap, cities) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < cities.length; i++) {
    const city = cities[i];
    frag.appendChild(createCatalogCityRow(city, isCitySelected(city)));
  }
  listWrap.appendChild(frag);
}

function presentGpsUnavailableError(gpsErrorMsg, { denied, fromDialog, manual, triggerEl }) {
  if (fromDialog && isLocationDialogOpen()) {
    showLocationDialogGpsError(gpsErrorMsg, { denied });
  } else if (manual && !fromDialog) {
    openLocationModal(triggerEl || null);
    showLocationDialogGpsError(gpsErrorMsg, { denied });
  }
}

function hasCityCatalogLoaded() {
  return (Array.isArray(state.cities) && state.cities.length > 0) || getLoadedOfflineFallbackCities().length > 0;
}

function announceCurrentLocationUpdated() {
  const msg = `تم تحديث الموقع إلى ${getLocationPillText(state.location)}`;
  toast(msg);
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
    const lat = Number(pos && pos.coords ? pos.coords.latitude : NaN);
    const lng = Number(pos && pos.coords ? pos.coords.longitude : NaN);
    if (!isValidCoords(lat, lng)) {
      const msg = "تعذر قراءة إحداثيات GPS صالحة حالياً. ابحث عن مدينتك من القائمة أدناه أو أدخل الإحداثيات يدوياً.";
      handleGpsUnavailableWithIpFallback(manual, fromDialog, options, msg);
      return;
    }
    const finishGpsFix = () => {
      const fallbackLabel = formatCoordFallbackLabel(lat, lng);
      const resolvedTz = resolveTimezoneForCoords(lat, lng, "");
      state.gpsLoading = false;
      applyLocationUpdate(
        { lat, lng, cityAr: fallbackLabel, countryAr: "", tz: resolvedTz, source: "gps" },
        { announce: false }
      );
      if (fromDialog && isLocationDialogOpen()) {
        closeModal();
      }
      if (state.onlineGeocodingEnabled === false) {
        if (manual || fromDialog) announceCurrentLocationUpdated();
        return;
      }
      reverseGeocodeNominatim(lat, lng).then(async reversed => {
        const isSameGps = () =>
          state.location.source === "gps" &&
          state.location.lat === lat &&
          state.location.lng === lng;
        if (isSameGps() && reversed && reversed.cityAr) {
          if (!hasCityCatalogLoaded()) {
            await loadOfflineFallbackCities();
            if (!isSameGps()) return;
          }
          const prevTz = state.location.tz || "";
          state.location.cityAr = reversed.cityAr;
          state.location.countryAr = reversed.countryAr || "";
          state.location.tz = resolveTimezoneForCoords(lat, lng, state.location.countryAr);
          persistLocation(state.location);
          syncLocationUI();
          if (state.location.tz !== prevTz) {
            coreHooks.syncLocationTimezoneEffects();
          }
        }
        if (manual || fromDialog) announceCurrentLocationUpdated();
      });
    };
    if (hasCityCatalogLoaded()) {
      finishGpsFix();
      return;
    }
    loadOfflineFallbackCities()
      .catch(() => [])
      .then(() => {
        finishGpsFix();
      });
  }, err => {
    const denied = Boolean(err && err.code === 1);
    const msg = denied
      ? "تم رفض إذن الموقع الجغرافي. ابحث عن مدينتك من القائمة أدناه أو اتبع الخطوات لإعادة التفعيل."
      : "تعذر تحديد موقعك عبر GPS حالياً. ابحث عن مدينتك من القائمة أدناه أو أدخل الإحداثيات يدوياً.";
    handleGpsUnavailableWithIpFallback(manual, fromDialog, options, msg, { denied });
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

function isCitySelected(city) {
  if (!city || !state.location || state.location.source === "gps") return false;
  return (
    Math.abs(city.lat - state.location.lat) < 0.001 &&
    Math.abs(city.lng - state.location.lng) < 0.001
  );
}

function commitSelectedLocation(payload) {
  applyLocationUpdate(payload, { announce: true });
  if (isLocationDialogOpen()) {
    closeModal();
  }
}

function selectCatalogCity(city) {
  if (!city) return;
  commitSelectedLocation({
    lat: city.lat,
    lng: city.lng,
    cityAr: city.cityAr,
    countryAr: city.countryAr || "",
    tz: city.tz || "",
    source: "catalog"
  });
}

function createLocationListItem({ active, dataset, children, onClick }) {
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
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      if (children[i]) btn.appendChild(children[i]);
    }
  }
  btn.onclick = onClick;
  li.appendChild(btn);
  return li;
}

let indexedOfflineFallbackCities = null;
let indexedOfflineFallbackSource = null;

function getIndexedOfflineFallbackCities(rawCities = null) {
  const source = Array.isArray(rawCities) && rawCities.length ? rawCities : getLoadedOfflineFallbackCities();
  if (!source.length) return [];
  if (!indexedOfflineFallbackCities || indexedOfflineFallbackSource !== source) {
    indexedOfflineFallbackSource = source;
    indexedOfflineFallbackCities = indexCitiesCatalog(source);
  }
  return indexedOfflineFallbackCities;
}

async function ensureIndexedOfflineFallbackCities() {
  if (indexedOfflineFallbackCities && indexedOfflineFallbackCities.length) {
    return indexedOfflineFallbackCities;
  }
  const raw = await loadOfflineFallbackCities();
  return getIndexedOfflineFallbackCities(raw);
}

function getOfflineCitiesCatalog() {
  return Array.isArray(state.cities) && state.cities.length
    ? state.cities
    : getIndexedOfflineFallbackCities();
}

function getActiveLocationSelectionKey() {
  const loc = state.location;
  if (!loc || loc.source === "gps") return "none";
  const lat = Number(loc.lat);
  const lng = Number(loc.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "none";
  return `${lat.toFixed(4)},${lng.toFixed(4)}|${loc.source || ""}`;
}

function resolvePlaceTimeZone(place) {
  return isValidIanaTimeZone(place.tz)
    ? place.tz
    : resolveTimezoneForCoords(place.lat, place.lng, place.countryAr || "");
}

function selectNominatimPlace(place) {
  if (!place || !isValidCoords(place.lat, place.lng)) return;
  commitSelectedLocation({
    lat: place.lat,
    lng: place.lng,
    cityAr: place.cityAr,
    countryAr: place.countryAr || "",
    tz: resolvePlaceTimeZone(place),
    source: "nominatim"
  });
}

function renderRemoteSearchResults(results) {
  const resultsSection = $("#locSearchResultsSection");
  const remoteList = $("#locRemoteList");
  const remoteLoading = $("#locRemoteLoading");
  const cityList = $("#locCityList");
  const cityStatus = $("#locCityStatus");
  if (!remoteList) return;
  setHiddenIfChanged(remoteLoading, true);
  trimExcessChildren(remoteList, 0);
  const hasOfflineMatches = Boolean(cityList && !cityList.hidden && cityList.children.length > 0);
  if (!Array.isArray(results) || !results.length) {
    setHiddenIfChanged(remoteList, true);
    if (!hasOfflineMatches && cityStatus) {
      setTextIfChanged(cityStatus, "لم يتم العثور على مدينة مطابقة. يمكنك فتح قسم «إدخال الإحداثيات يدوياً» أدناه لإدخال خط العرض وخط الطول مباشرة.");
      setHiddenIfChanged(cityStatus, false);
    }
    setHiddenIfChanged(resultsSection, false);
    return;
  }
  setHiddenIfChanged(cityStatus, true);
  setHiddenIfChanged(remoteList, false);

  const frag = document.createDocumentFragment();
  results.forEach(place => {
    const active = isCitySelected(place);
    const placeTz = resolvePlaceTimeZone(place);
    const metaEl = createEl("span", "loc-remote-meta");
    const coordsRowEl = createEl("span", "loc-remote-coords-row");
    coordsRowEl.appendChild(createEl("span", "loc-coords-ltr", `${place.lat.toFixed(2)}, ${place.lng.toFixed(2)}`, { dir: "ltr" }));
    if (active) coordsRowEl.appendChild(createCheckIcon());
    metaEl.appendChild(coordsRowEl);
    metaEl.appendChild(createEl("span", "loc-tz-badge", placeTz));
    frag.appendChild(buildCityRowItem({
      active,
      cityText: place.cityAr,
      countryText: place.contextAr || place.countryAr || "",
      endEl: metaEl,
      dataset: { placeId: place.placeId, tz: placeTz },
      onClick: () => selectNominatimPlace({ ...place, tz: placeTz })
    }));
  });
  remoteList.appendChild(frag);
  setHiddenIfChanged(resultsSection, false);
}

const locationSearchController = (() => {
  let localDebounceTimer = null;
  let localRenderRafId = null;
  let remoteDebounceTimer = null;
  let remoteAbortController = null;
  let lastLocalSignature = null;
  let lastLocalListEl = null;
  let lastRemoteQueryNorm = "";
  const renderedLocalCitiesById = new Map();

  function cancelLocal() {
    if (localDebounceTimer !== null) {
      clearTimeout(localDebounceTimer);
      localDebounceTimer = null;
    }
    if (localRenderRafId !== null) {
      if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(localRenderRafId);
      }
      localRenderRafId = null;
    }
  }

  function cancelRemote() {
    if (remoteDebounceTimer !== null) {
      clearTimeout(remoteDebounceTimer);
      remoteDebounceTimer = null;
    }
    if (remoteAbortController) {
      remoteAbortController.abort();
      remoteAbortController = null;
    }
  }

  function cancelAll() {
    cancelLocal();
    cancelRemote();
  }

  function resetSession() {
    cancelAll();
    lastLocalSignature = null;
    lastLocalListEl = null;
    lastRemoteQueryNorm = "";
    renderedLocalCitiesById.clear();
  }

  function clearRemoteUi(hideLoading = true) {
    const remoteList = $("#locRemoteList");
    const remoteLoading = $("#locRemoteLoading");
    if (hideLoading) setHiddenIfChanged(remoteLoading, true);
    if (remoteList) {
      trimExcessChildren(remoteList, 0);
      setHiddenIfChanged(remoteList, true);
    }
  }

  function commitEmptyState() {
    const resultsSection = $("#locSearchResultsSection");
    const resultsLabel = $("#locSearchResultsLabel");
    const listWrap = $("#locCityList");
    const cityStatus = $("#locCityStatus");
    const offlineNotice = $("#locOfflineNotice");
    setHiddenIfChanged(resultsSection, true);
    setTextIfChanged(resultsLabel, "");
    if (listWrap) {
      trimExcessChildren(listWrap, 0);
      setHiddenIfChanged(listWrap, true);
    }
    renderedLocalCitiesById.clear();
    lastLocalSignature = "";
    lastLocalListEl = listWrap || null;
    lastRemoteQueryNorm = "";
    clearRemoteUi(true);
    setTextIfChanged(cityStatus, "");
    setHiddenIfChanged(cityStatus, true);
    setHiddenIfChanged(offlineNotice, true);
  }

  function syncLocalCityList(listWrap, shown) {
    const selectionKey = getActiveLocationSelectionKey();
    const idParts = new Array(shown.length);
    for (let i = 0; i < shown.length; i++) idParts[i] = shown[i].id;
    const nextSignature = `${selectionKey}|${idParts.join("\u001f")}`;
    if (
      lastLocalListEl === listWrap &&
      lastLocalSignature === nextSignature &&
      listWrap.children.length === shown.length
    ) {
      return;
    }

    renderedLocalCitiesById.clear();
    for (let i = 0; i < shown.length; i++) {
      renderedLocalCitiesById.set(String(shown[i].id), shown[i]);
    }

    const existingCount = listWrap.children.length;
    const reusableCount = Math.min(existingCount, shown.length);
    let canReusePrefix = true;
    for (let i = 0; i < reusableCount; i++) {
      const city = shown[i];
      if (!updateCatalogCityRow(listWrap.children[i], city, isCitySelected(city))) {
        canReusePrefix = false;
        break;
      }
    }

    if (!canReusePrefix) {
      trimExcessChildren(listWrap, 0);
      appendCatalogCityItems(listWrap, shown);
    } else if (shown.length > existingCount) {
      appendCatalogCityItems(listWrap, shown.slice(existingCount));
    } else if (existingCount > shown.length) {
      trimExcessChildren(listWrap, shown.length);
    }

    lastLocalSignature = nextSignature;
    lastLocalListEl = listWrap;
  }

  function commitLocalSearch() {
    const resultsSection = $("#locSearchResultsSection");
    const resultsLabel = $("#locSearchResultsLabel");
    const listWrap = $("#locCityList");
    const cityStatus = $("#locCityStatus");
    const offlineNotice = $("#locOfflineNotice");
    const searchInput = $("#locSearchInput");
    if (!listWrap) return;

    const query = searchInput ? searchInput.value : "";
    const trimmed = query.trim();
    const qNorm = normArSearch(trimmed);

    if (!qNorm) {
      commitEmptyState();
      return;
    }

    if (lastRemoteQueryNorm && lastRemoteQueryNorm !== qNorm) {
      clearRemoteUi(true);
      setHiddenIfChanged(offlineNotice, true);
      lastRemoteQueryNorm = "";
    } else if (trimmed.length < 2) {
      clearRemoteUi(true);
      setHiddenIfChanged(offlineNotice, true);
    }

    setHiddenIfChanged(resultsSection, false);

    const offline = isOfflineNow();
    const onlineDisabled = state.onlineGeocodingEnabled === false;
    setTextIfChanged(
      resultsLabel,
      offline
        ? "نتائج البحث المحلي (بدون إنترنت)"
        : (onlineDisabled ? "نتائج البحث المحلي" : "نتائج البحث")
    );

    const catalog = getOfflineCitiesCatalog();
    if (!catalog.length) {
      ensureIndexedOfflineFallbackCities().then(fallback => {
        if (fallback.length && isLocationDialogOpen()) {
          renderImmediate();
        }
      });
    }
    const matches = filterCities(catalog, query);
    const shown = matches.slice(0, 60);

    if (shown.length) {
      setHiddenIfChanged(cityStatus, true);
      syncLocalCityList(listWrap, shown);
      setHiddenIfChanged(listWrap, false);
      return;
    }

    trimExcessChildren(listWrap, 0);
    renderedLocalCitiesById.clear();
    lastLocalSignature = "";
    lastLocalListEl = listWrap;
    setHiddenIfChanged(listWrap, true);

    if (cityStatus) {
      if (offline) {
        setTextIfChanged(cityStatus, "لم يتم العثور على المدينة في القائمة المحلية (أنت غير متصل بالإنترنت)");
        setHiddenIfChanged(cityStatus, false);
      } else if (onlineDisabled) {
        setTextIfChanged(cityStatus, "لم يتم العثور على المدينة في القائمة المحلية (البحث عبر الإنترنت متوقف)");
        setHiddenIfChanged(cityStatus, false);
      } else if (trimmed.length < 2) {
        setTextIfChanged(cityStatus, "لم يتم العثور على مدينة مطابقة. أضف المزيد من الأحرف للبحث أو افتح قسم «إدخال الإحداثيات يدوياً» أدناه.");
        setHiddenIfChanged(cityStatus, false);
      } else {
        setHiddenIfChanged(cityStatus, true);
      }
    }
  }

  function scheduleLocalCommit() {
    if (typeof requestAnimationFrame !== "function") {
      if (isLocationDialogOpen()) commitLocalSearch();
      return;
    }
    if (localRenderRafId !== null) return;
    localRenderRafId = requestAnimationFrame(() => {
      localRenderRafId = null;
      if (!isLocationDialogOpen()) return;
      commitLocalSearch();
    });
  }

  async function runRemoteSearch() {
    if (!isLocationDialogOpen()) return;
    const resultsSection = $("#locSearchResultsSection");
    const remoteLoading = $("#locRemoteLoading");
    const cityList = $("#locCityList");
    const cityStatus = $("#locCityStatus");
    const offlineNotice = $("#locOfflineNotice");
    const searchInput = $("#locSearchInput");
    const trimmed = String(searchInput ? searchInput.value : "").trim();
    const qNorm = normArSearch(trimmed);

    if (trimmed.length < 2 || !qNorm) {
      clearRemoteUi(true);
      setHiddenIfChanged(offlineNotice, true);
      lastRemoteQueryNorm = "";
      return;
    }

    if (state.onlineGeocodingEnabled === false) {
      clearRemoteUi(true);
      if (offlineNotice) {
        setHiddenIfChanged(offlineNotice, false);
        setTextIfChanged($("#locOfflineNoticeText"), "البحث عبر الإنترنت متوقف لحماية الخصوصية. يتم البحث في القائمة المحلية مباشرة.");
      }
      lastRemoteQueryNorm = qNorm;
      return;
    }

    const cached = getCachedGeocode(`fwd:${qNorm}`);
    if (Array.isArray(cached)) {
      setHiddenIfChanged(offlineNotice, true);
      renderRemoteSearchResults(cached);
      lastRemoteQueryNorm = qNorm;
      return;
    }

    if (isOfflineNow()) {
      clearRemoteUi(true);
      setHiddenIfChanged(offlineNotice, true);
      lastRemoteQueryNorm = "";
      return;
    }

    setHiddenIfChanged(offlineNotice, true);
    setHiddenIfChanged(resultsSection, false);
    setHiddenIfChanged(remoteLoading, false);
    clearRemoteUi(false);

    const ctrl = new AbortController();
    remoteAbortController = ctrl;
    const res = await searchNominatim(trimmed, ctrl.signal);
    if (remoteAbortController === ctrl) {
      remoteAbortController = null;
    }
    if (res.aborted || !isLocationDialogOpen()) return;
    if (!res.ok) {
      clearRemoteUi(true);
      const hasOfflineMatches = Boolean(cityList && !cityList.hidden && cityList.children.length > 0);
      if (!hasOfflineMatches && cityStatus) {
        setTextIfChanged(cityStatus, "لم يتم العثور على المدينة في القائمة المحلية (أنت غير متصل بالإنترنت)");
        setHiddenIfChanged(cityStatus, false);
      } else if (offlineNotice) {
        setHiddenIfChanged(offlineNotice, false);
        setTextIfChanged($("#locOfflineNoticeText"), "تعذر الاتصال بخدمة البحث عبر الإنترنت حالياً؛ تُعرض النتائج المطابقة من القائمة المحلية.");
      }
      lastRemoteQueryNorm = qNorm;
      return;
    }
    setHiddenIfChanged(offlineNotice, true);
    renderRemoteSearchResults(res.results);
    lastRemoteQueryNorm = qNorm;
  }

  function handleInput(rawQuery) {
    const clearBtn = $("#locSearchClear");
    const query = String(rawQuery ?? "");
    const trimmed = query.trim();
    setHiddenIfChanged(clearBtn, !trimmed);

    const qNorm = normArSearch(trimmed);
    if (!qNorm) {
      cancelAll();
      commitEmptyState();
      return;
    }

    cancelLocal();
    cancelRemote();

    localDebounceTimer = setTimeout(() => {
      localDebounceTimer = null;
      if (!isLocationDialogOpen()) return;
      scheduleLocalCommit();
    }, LOCAL_SEARCH_DEBOUNCE_MS);

    if (trimmed.length >= 2) {
      remoteDebounceTimer = setTimeout(() => {
        remoteDebounceTimer = null;
        if (!isLocationDialogOpen()) return;
        runRemoteSearch();
      }, NOMINATIM_DEBOUNCE_MS);
    }
  }

  function clear() {
    const searchInput = $("#locSearchInput");
    const clearBtn = $("#locSearchClear");
    cancelAll();
    if (searchInput) searchInput.value = "";
    if (clearBtn) hideAndMoveFocus(clearBtn, searchInput, true);
    commitEmptyState();
  }

  function renderImmediate() {
    cancelLocal();
    commitLocalSearch();
  }

  function getLocalCityById(cityId) {
    return renderedLocalCitiesById.get(String(cityId)) || null;
  }

  return {
    handleInput,
    clear,
    cancelAll,
    resetSession,
    renderImmediate,
    getLocalCityById
  };
})();

let locManualLayoutSyncBound = false;
let locManualUserToggled = false;
let locManualExpectedOpen = false;

function isLocManualDefaultOpen() {
  return typeof coreHooks.isDesktopViewport === "function"
    ? coreHooks.isDesktopViewport()
    : isViewportMinWidth(1024);
}

function bindLocManualLayoutSync() {
  if (locManualLayoutSyncBound) return;
  const onChange = matches => {
    if (!isLocationDialogOpen()) return;
    if (locManualUserToggled) return;
    const manualDetails = $("#locManualDetails");
    if (!manualDetails) return;
    const nextOpen = Boolean(matches);
    locManualExpectedOpen = nextOpen;
    manualDetails.open = nextOpen;
  };
  if (typeof coreHooks.subscribeDesktopViewport === "function") {
    if (coreHooks.subscribeDesktopViewport(onChange)) {
      locManualLayoutSyncBound = true;
    }
    return;
  }
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  const mq = window.matchMedia("(min-width: 1024px)");
  if (!mq || typeof mq.addEventListener !== "function") return;
  locManualLayoutSyncBound = true;
  mq.addEventListener("change", e => onChange(Boolean(e.matches)));
}

function clearCalcSettingsDraft() {
  state.calcSettingsDraft = null;
}

function requestHubLocationSwitch(triggerEl = null) {
  if (state.calcDialogOpen) {
    if (handleCalcDirtyNavigationAttempt("location", triggerEl)) {
      return;
    }
  }
  openLocationModal(null);
}

function openLocationModal(triggerEl, options = {}) {
  resetSharedModalState("locationDialogOpen");

  const loc = state.location;
  const resolved = hasResolvedLocation(loc, state.coords);
  const resolving = !resolved && state.locationStatus === "resolving";
  const pillText = getLocationPillText(loc);
  const currentTitle = resolved
    ? (loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText)
    : (resolving ? "" : "لم يُحدّد الموقع بعد");
  const initialManualOpen = isLocManualDefaultOpen();
  locManualUserToggled = false;
  locManualExpectedOpen = initialManualOpen;
  bindLocManualLayoutSync();

  $("#dlgTitle").textContent = "اختيار الموقع الجغرافي";
  $("#dlgBody").innerHTML = `
    <div class="loc-current" id="locCurrentCard">
      <div class="loc-current-info">
        <span class="loc-current-city${resolving ? " sk-w3" : ""}" id="locCurrentCity"${resolving ? ' data-sk aria-hidden="true"' : ""}>${resolving ? "&nbsp;" : escapeHtml(currentTitle)}</span>
        <div class="loc-current-meta">
          <span class="pop-badge${resolved ? " ok" : ""}" id="locCurrentBadge">${escapeHtml(resolving ? "جارٍ التحديد..." : getLocationSourceLabel(loc.source))}</span>
          <span class="loc-coords-ltr" id="locCurrentCoords" dir="ltr">${resolved ? escapeHtml(formatApproxCoords(loc.lat, loc.lng)) : ""}</span>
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

    <details class="loc-manual" id="locManualDetails"${initialManualOpen ? " open" : ""}>
      <summary class="focus-inset">
        <span>إدخال الإحداثيات يدوياً</span>
        ${ic("expand_more", "s18 loc-manual-chev")}
      </summary>
      <form class="loc-manual-form" id="locManualForm" novalidate>
        <div class="loc-field-grid">
          <div class="loc-field">
            <label for="locLatInput">خط العرض (Latitude)</label>
            <input type="text" inputmode="decimal" dir="ltr" class="loc-input" id="locLatInput" value="${Number(loc.lat).toFixed(loc.source === "gps" || loc.source === "manual" ? 6 : 4)}" placeholder="33.3152" autocomplete="off">
          </div>
          <div class="loc-field">
            <label for="locLngInput">خط الطول (Longitude)</label>
            <input type="text" inputmode="decimal" dir="ltr" class="loc-input" id="locLngInput" value="${Number(loc.lng).toFixed(loc.source === "gps" || loc.source === "manual" ? 6 : 4)}" placeholder="44.3661" autocomplete="off">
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

  const searchInput = $("#locSearchInput");
  const clearBtn = $("#locSearchClear");
  const cityList = $("#locCityList");
  const gpsBtn = $("#locGpsBtn");
  const manualForm = $("#locManualForm");
  const manualSaveBtn = $("#locManualSaveBtn");
  const latInput = $("#locLatInput");
  const lngInput = $("#locLngInput");
  const labelInput = $("#locLabelInput");
  const manualError = $("#locManualError");

  locationSearchController.resetSession();

  if (cityList && !boundCityListEls.has(cityList)) {
    boundCityListEls.add(cityList);
    cityList.addEventListener("click", e => {
      const btn = e.target?.closest?.("button.loc-item[data-city-id]");
      if (!btn || !cityList.contains(btn)) return;
      const city = locationSearchController.getLocalCityById(btn.dataset.cityId);
      if (city) selectCatalogCity(city);
    });
  }

  if (gpsBtn) {
    gpsBtn.onclick = () => requestGPS(true, { fromDialog: true });
  }

  if (searchInput) {
    searchInput.oninput = () => {
      locationSearchController.handleInput(searchInput.value);
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => {
      locationSearchController.clear();
    };
  }

  const clearManualInvalid = () => {
    clearFieldError([latInput, lngInput], manualError);
  };
  if (latInput) latInput.oninput = clearManualInvalid;
  if (lngInput) lngInput.oninput = clearManualInvalid;

  const manualDetails = $("#locManualDetails");
  if (manualDetails) {
    manualDetails.ontoggle = () => {
      const nextOpen = Boolean(manualDetails.open);
      if (nextOpen !== locManualExpectedOpen) {
        locManualUserToggled = true;
        locManualExpectedOpen = nextOpen;
        if (nextOpen) manualDetails.scrollIntoView({ block: "nearest" });
      }
    };
  }

  if (manualForm) {
    let manualSubmitting = false;
    manualForm.onsubmit = async e => {
      e.preventDefault();
      if (manualSubmitting) return;
      clearManualInvalid();
      const check = validateManualCoords(latInput ? latInput.value : "", lngInput ? lngInput.value : "");
      if (!check.ok) {
        const badEl = check.field === "lng" ? lngInput : latInput;
        setFieldError(badEl, manualError, check.error, { focus: true, announce: true });
        return;
      }
      const customLabel = labelInput ? labelInput.value.trim() : "";
      const commitManualCoords = (loadedFallback = null) => {
        const catalog = Array.isArray(state.cities) && state.cities.length
          ? state.cities
          : (Array.isArray(loadedFallback) && loadedFallback.length ? loadedFallback : getLoadedOfflineFallbackCities());
        let cityAr = customLabel;
        let countryAr = "";
        if (!cityAr) {
          const nearest = catalog.length ? findNearestCity(check.lat, check.lng, catalog) : null;
          if (nearest && nearest.city && nearest.distanceKm <= 50) {
            cityAr = nearest.city.cityAr;
            countryAr = nearest.city.countryAr || "";
          } else {
            cityAr = "موقع مخصص";
          }
        }
        const tz = resolveTimezoneForCoords(check.lat, check.lng, countryAr, catalog);
        applyLocationUpdate(
          { lat: check.lat, lng: check.lng, cityAr, countryAr, tz, source: "manual" },
          { announce: true }
        );
        if (isLocationDialogOpen()) {
          closeModal();
        }
      };
      if (hasCityCatalogLoaded()) {
        commitManualCoords();
        return;
      }
      manualSubmitting = true;
      if (manualSaveBtn) {
        manualSaveBtn.disabled = true;
        manualSaveBtn.setAttribute("aria-busy", "true");
      }
      try {
        const fallbackCities = await loadOfflineFallbackCities();
        commitManualCoords(fallbackCities);
      } finally {
        manualSubmitting = false;
        if (manualSaveBtn) {
          manualSaveBtn.disabled = false;
          manualSaveBtn.removeAttribute("aria-busy");
        }
      }
    };
  }

  locationSearchController.renderImmediate();
  syncLocationUI();
  showModal(triggerEl, { preserveToast: Boolean(options.preserveToast) });
  ensureCitiesLoaded(options && options.prefetchedCitiesPromise ? { prefetchedCitiesPromise: options.prefetchedCitiesPromise } : undefined);
}

function buildSelectOptionsHtml(list, selectedId) {
  return list.map(item =>
    `<option value="${item.id}"${item.id === selectedId ? " selected" : ""}>${escapeHtml(item.labelAr)}</option>`
  ).join("");
}

const CALC_ANGLE_FIELDS = Object.freeze([
  { key: "fajr", id: "calcFajrAngle", labelAr: "زاوية الفجر" },
  { key: "maghrib", id: "calcMaghribAngle", labelAr: "زاوية المغرب" },
  { key: "isha", id: "calcIshaAngle", labelAr: "زاوية العشاء" }
]);

function openCalcSettingsModal(triggerEl) {
  resetSharedModalState("calcDialogOpen");

  const current = normalizeCalcSettings(state.calcSettingsDraft || state.calcSettings);
  const locText = getLocationPillText(state.location);
  const methodOptionsHtml = buildSelectOptionsHtml(CALC_METHODS, current.method);
  const highLatOptionsHtml = buildSelectOptionsHtml(HIGH_LATITUDE_RULES, current.highLatitudeRule);
  const madhabOptionsHtml = buildSelectOptionsHtml(ASR_MADHABS, current.madhab);

  const angleFieldsHtml = CALC_ANGLE_FIELDS.map(f => `
            <div class="calc-field">
              <label for="${f.id}">${f.labelAr}</label>
              <input type="number" class="calc-input" id="${f.id}" min="${CALC_ANGLE_MIN}" max="${CALC_ANGLE_MAX}" step="0.1" inputmode="decimal" value="${current.customAngles[f.key]}">
            </div>`).join("");

  const offsetsHtml = PRAYER_ADJUSTMENT_FIELDS.map(f => {
    const val = current.adjustments[f.key] || 0;
    return `
      <div class="calc-offset-card">
        <div class="calc-offset-head"><label for="calcOffset_${f.key}">${f.labelAr}</label><span class="calc-offset-unit">دقيقة</span></div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" data-step-key="${f.key}" data-step-delta="-1" aria-label="إنقاص ${f.labelAr} دقيقة واحدة">−</button>
          <input type="number" class="calc-input" id="calcOffset_${f.key}" step="1" inputmode="numeric" value="${val}" aria-label="تعديل وقت ${f.labelAr} بالدقائق">
          <button type="button" class="calc-step-btn sl" data-step-key="${f.key}" data-step-delta="1" aria-label="زيادة ${f.labelAr} دقيقة واحدة">+</button>
        </div>
      </div>`;
  }).join("");

  $("#dlgTitle").textContent = "إعدادات حساب أوقات الصلاة";
  $("#dlgBody").innerHTML = `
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
          <button type="button" class="calc-preview-loc-btn sl" id="calcSwitchToLocBtn">${ic("location_on", "s14")}<span class="calc-preview-loc">${escapeHtml(locText)}</span><span class="sr-only"> — تغيير الموقع الجغرافي</span></button>
        </div>
        <div class="calc-preview-grid" id="calcPreviewGrid"></div>
        <p class="calc-preview-status" id="calcPreviewStatus" hidden></p>
      </div>

      <div class="calc-section">
        <div class="calc-sec-head"><span class="calc-sec-title">طريقة الحساب</span></div>
        <div class="calc-field">
          <label for="calcMethodSelect">الهيئة أو المذهب الحسابي</label>
          <select class="calc-select" id="calcMethodSelect" aria-describedby="calcMethodAnglesHint">${methodOptionsHtml}</select>
          <span class="calc-sec-sub" id="calcMethodAnglesHint" aria-live="polite">${escapeHtml(getCalcMethodAnglesHint(current.method))}</span>
        </div>
        <div id="calcCustomAnglesSection"${current.method === "Other" ? "" : " hidden"}>
          <div class="calc-sec-sub calc-custom-angles-hint">أدخل زوايا الشفق بالدرجات (من 0 إلى 30 درجة؛ 0 للمغرب يعني الغروب الفلكي).</div>
          <div class="calc-angles-grid">${angleFieldsHtml}</div>
        </div>
      </div>

      <div class="calc-section">
        <div class="calc-sec-head"><span class="calc-sec-title">خيارات فلكية وفقهية</span></div>
        <div class="calc-field">
          <label for="calcHighLatSelect">قاعدة خطوط العرض العليا</label>
          <select class="calc-select" id="calcHighLatSelect">${highLatOptionsHtml}</select>
          <span class="calc-sec-sub">تُستخدم عند استمرار الشفق الفلكي في خطوط العرض العليا؛ يحافظ الوضع التلقائي على الشفق الفلكي الصحيح ويلجأ لمنتصف الليل عند تعذره.</span>
        </div>
        <div class="calc-field">
          <label for="calcMadhabSelect">مذهب حساب وقت العصر</label>
          <select class="calc-select" id="calcMadhabSelect">${madhabOptionsHtml}</select>
          <span class="calc-sec-sub">يؤثر على وقت العصر خاصةً عند تفعيل خيار «فضيلة العصر».</span>
        </div>
      </div>

      <div class="calc-section">
        <div class="calc-sec-head"><span class="calc-sec-title">التعديل اليدوي بالدقائق</span></div>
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
  const highLatEl = $("#calcHighLatSelect");
  const madhabEl = $("#calcMadhabSelect");
  const previewGrid = $("#calcPreviewGrid");
  const previewStatusEl = $("#calcPreviewStatus");
  const switchToLocBtn = $("#calcSwitchToLocBtn");
  const errEl = $("#calcValidationError");
  const resetBtn = $("#calcResetBtn");
  const cancelBtn = $("#calcCancelBtn");
  const dirtyGuardEl = $("#calcDirtyGuard");
  const dirtySaveBtn = $("#calcDirtySaveBtn");
  const dirtyDiscardBtn = $("#calcDirtyDiscardBtn");
  const dirtyKeepBtn = $("#calcDirtyKeepBtn");

  let pendingNavTarget = null;
  let dirtyReturnFocusEl = null;

  const angleInputs = CALC_ANGLE_FIELDS.map(f => ({ ...f, el: $(`#${f.id}`) }));
  const offsetInputs = PRAYER_ADJUSTMENT_FIELDS.map(f => ({ key: f.key, labelAr: f.labelAr, el: $(`#calcOffset_${f.key}`) }));
  const offsetInputByKey = new Map(offsetInputs.map(item => [item.key, item.el]));
  const allValidatedInputs = [...angleInputs.map(item => item.el), ...offsetInputs.map(item => item.el)];

  function readDraftFromForm(strict = false) {
    const method = methodEl ? methodEl.value : DEFAULT_CALC_SETTINGS.method;
    const highLatitudeRule = highLatEl ? highLatEl.value : DEFAULT_CALC_SETTINGS.highLatitudeRule;
    const madhab = madhabEl ? madhabEl.value : DEFAULT_CALC_SETTINGS.madhab;

    const customAngles = {};
    for (const item of angleInputs) {
      const rawVal = item.el ? item.el.value : "";
      if (strict && method === "Other") {
        const val = parseCalcNumber(rawVal);
        if (!Number.isFinite(val) || val < CALC_ANGLE_MIN || val > CALC_ANGLE_MAX) {
          return {
            ok: false,
            badEl: item.el,
            error: `يرجى إدخال قيمة صحيحة لـ${item.labelAr} بين ${CALC_ANGLE_MIN} و${CALC_ANGLE_MAX} درجة.`
          };
        }
      }
      customAngles[item.key] = clampAngle(rawVal, DEFAULT_CALC_SETTINGS.customAngles[item.key]);
    }

    const adjustments = {};
    for (const item of offsetInputs) {
      const rawVal = item.el ? item.el.value : "0";
      if (strict && rawVal.trim() !== "" && !Number.isFinite(parseCalcNumber(rawVal))) {
        return {
          ok: false,
          badEl: item.el,
          error: `يرجى إدخال قيمة رقمية صحيحة لتعديل ${item.labelAr}.`
        };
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
    const strictCheck = readDraftFromForm(true);
    return !strictCheck.ok || isCalcDraftDirty(strictCheck.settings, state.calcSettings);
  }

  function clearValidationUI() {
    clearFieldError(allValidatedInputs, errEl);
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
    if (!dirtyReturnFocusEl && triggerEl && triggerEl.isConnected) dirtyReturnFocusEl = triggerEl;
    if (dirtyGuardEl) {
      dirtyGuardEl.hidden = false;
      const bodyEl = $("#dlgBody");
      if (bodyEl) bodyEl.scrollTop = 0;
      dirtyGuardEl.scrollIntoView({ block: "nearest" });
    }
    dirtySaveBtn?.focus();
    announceStatus("لديك تعديلات غير محفوظة في إعدادات الحساب. يمكنك الحفظ والمتابعة أو تجاهل التعديلات أو متابعة التعديل.");
  }

  function completePendingNavigation(target, navOptions = {}) {
    dismissDirtyBanner(false);
    if (target === "location") {
      openLocationModal(null, { preserveToast: Boolean(navOptions.preserveToast) });
    } else {
      closeModal({ force: true });
    }
  }

  function validateAndSaveDraft() {
    clearValidationUI();
    const check = readDraftFromForm(true);
    if (!check.ok) {
      dismissDirtyBanner(false);
      setFieldError(check.badEl, errEl, check.error, { focus: true, announce: true });
      return false;
    }
    const previousCalcSettings = normalizeCalcSettings(state.calcSettings);
    const meta = getCalcMethodMeta(check.settings.method);
    clearCalcSettingsDraft();
    applyCalcSettingsUpdate(check.settings, {
      message: `تم حفظ إعدادات الحساب (${meta.shortAr})`,
      undoSnapshot: previousCalcSettings
    });
    return true;
  }

  let lastPreviewKey = null;
  const previewTimeEls = new Map();
  if (previewGrid) {
    const previewFrag = document.createDocumentFragment();
    PRAYER_ADJUSTMENT_FIELDS.forEach(f => {
      const itemEl = createEl("div", "calc-preview-item");
      const timeEl = createEl("span", "calc-preview-time", null, { id: `calcPreview_${f.key}` });
      itemEl.appendChild(createEl("span", "calc-preview-name", f.labelAr));
      itemEl.appendChild(timeEl);
      previewFrag.appendChild(itemEl);
      previewTimeEls.set(f.key, timeEl);
    });
    previewGrid.appendChild(previewFrag);
  }

  function renderPreview(force = false) {
    if (customSection && methodEl) customSection.hidden = methodEl.value !== "Other";
    if (methodHintEl && methodEl) methodHintEl.textContent = getCalcMethodAnglesHint(methodEl.value);
    const draft = readDraftFromForm(false).settings;
    const hasCoords = Boolean(state.coords && isValidCoords(state.coords.lat, state.coords.lng));
    const tzKey = state.location?.tz || state.cityTimeZone || "";
    const locKey = `${hasCoords ? `${state.coords.lat},${state.coords.lng}` : "none"}|${tzKey}|${state.locationStatus || ""}`;
    const nextPreviewKey = `${serializeCalcSettingsKey(draft)}|${locKey}`;
    if (force || nextPreviewKey !== lastPreviewKey) {
      lastPreviewKey = nextPreviewKey;
      const baseTimes = getBaseTimes(new Date(), draft);
      const pt = baseTimes && baseTimes.pt ? baseTimes.pt : null;
      if (previewGrid) {
        const isResolving = !pt && state.locationStatus === "resolving";
        const isPlaceholder = !pt && !isResolving;
        PRAYER_ADJUSTMENT_FIELDS.forEach(f => {
          const timeEl = previewTimeEls.get(f.key);
          if (!timeEl) return;
          if (isResolving) {
            timeEl.setAttribute("data-sk", "");
            timeEl.setAttribute("aria-hidden", "true");
          } else {
            timeEl.removeAttribute("data-sk");
            timeEl.removeAttribute("aria-hidden");
          }
          timeEl.classList.toggle("is-placeholder", isPlaceholder);
          timeEl.textContent = pt ? fmtTime(pt[f.key]) : (isResolving ? "\u00A0" : "--:--");
        });
        if (previewStatusEl) {
          const statusMsg = pt ? "" : (isResolving ? "جارٍ تحديد الموقع لمعاينة الأوقات..." : "اختر مدينتك لمعاينة أوقات الصلاة اليوم.");
          previewStatusEl.textContent = statusMsg;
          previewStatusEl.hidden = !statusMsg;
        }
      }
    }
    if (dirtyGuardEl && !dirtyGuardEl.hidden && !isCalcFormDirty()) dismissDirtyBanner(false);
  }

  function populateForm(settings) {
    const s = normalizeCalcSettings(settings);
    if (methodEl) methodEl.value = s.method;
    angleInputs.forEach(({ key, el }) => { if (el) el.value = String(s.customAngles[key]); });
    if (highLatEl) highLatEl.value = s.highLatitudeRule;
    if (madhabEl) madhabEl.value = s.madhab;
    offsetInputs.forEach(({ key, el }) => { if (el) el.value = String(s.adjustments[key] || 0); });
    clearValidationUI();
    dismissDirtyBanner(false);
    lastPreviewKey = null;
    renderPreview(true);
  }

  function syncLocation(loc, pillText) {
    const locLabelEl = $("#calcSwitchToLocBtn .calc-preview-loc") || switchToLocBtn?.querySelector?.(".calc-preview-loc");
    if (locLabelEl) locLabelEl.textContent = pillText || getLocationPillText(loc || state.location);
    renderPreview(true);
  }

  sharedRefs.activeCalcHubGuard = {
    isDirty: isCalcFormDirty,
    isBannerVisible: () => Boolean(dirtyGuardEl && !dirtyGuardEl.hidden),
    showBanner: showDirtyBanner,
    dismissBanner: dismissDirtyBanner,
    focusBanner: () => dirtySaveBtn?.focus(),
    syncForm: populateForm,
    syncLocation
  };

  if (dirtySaveBtn) {
    dirtySaveBtn.onclick = () => {
      const target = pendingNavTarget || "close";
      if (validateAndSaveDraft()) completePendingNavigation(target, { preserveToast: true });
    };
  }
  if (dirtyDiscardBtn) {
    dirtyDiscardBtn.onclick = () => {
      const target = pendingNavTarget || "close";
      clearCalcSettingsDraft();
      populateForm(state.calcSettings);
      completePendingNavigation(target);
    };
  }
  if (dirtyKeepBtn) dirtyKeepBtn.onclick = () => dismissDirtyBanner(true);

  if (formEl) {
    const onCalcFieldChange = () => {
      clearValidationUI();
      renderPreview();
    };
    formEl.addEventListener("input", onCalcFieldChange);
    formEl.addEventListener("change", onCalcFieldChange);
    formEl.addEventListener("click", e => {
      const btn = e.target?.closest?.(".calc-step-btn");
      if (!btn || !formEl.contains(btn)) return;
      const input = offsetInputByKey.get(btn.dataset.stepKey);
      if (!input) return;
      input.value = String(clampOffset(clampOffset(input.value) + (Number(btn.dataset.stepDelta) || 0)));
      onCalcFieldChange();
    });
    formEl.onsubmit = e => {
      e.preventDefault();
      if (validateAndSaveDraft()) closeModal({ force: true });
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
  if (cancelBtn) cancelBtn.onclick = () => closeModal({ triggerEl: cancelBtn });
  if (switchToLocBtn) switchToLocBtn.onclick = () => requestHubLocationSwitch(switchToLocBtn);

  renderPreview();
  showModal(triggerEl);
}

function syncLocationDialogUI(loc, pillText) {
  const dlgGpsBtn = $("#locGpsBtn");
  const dlgGpsLabel = $("#locGpsLabel");
  if (dlgGpsBtn) {
    dlgGpsBtn.disabled = state.gpsLoading;
    dlgGpsBtn.classList.toggle("loading", state.gpsLoading);
    dlgGpsBtn.setAttribute("aria-busy", String(state.gpsLoading));
  }
  if (dlgGpsLabel) {
    dlgGpsLabel.textContent = state.gpsLoading ? "جارٍ تحديد الموقع..." : "تحديد موقعي عبر GPS";
  }
  const curCity = $("#locCurrentCity");
  const curBadge = $("#locCurrentBadge");
  const curCoords = $("#locCurrentCoords");
  const resolved = hasResolvedLocation(loc, state.coords);
  const resolving = !resolved && state.locationStatus === "resolving";
  if (curCity) {
    if (resolving) {
      curCity.setAttribute("data-sk", "");
      curCity.setAttribute("aria-hidden", "true");
      curCity.textContent = "\u00A0";
    } else {
      curCity.removeAttribute("data-sk");
      curCity.removeAttribute("aria-hidden");
      curCity.textContent = resolved ? (loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText) : "لم يُحدّد الموقع بعد";
    }
  }
  if (curBadge) {
    curBadge.textContent = resolving ? "جارٍ التحديد..." : getLocationSourceLabel(loc.source);
    curBadge.className = "pop-badge" + (resolved ? " ok" : "");
  }
  if (curCoords) {
    curCoords.textContent = resolved ? formatApproxCoords(loc.lat, loc.lng) : "";
  }
}

Object.assign(lazyHooks, {
  cancelPendingNominatimSearch,
  clearCalcSettingsDraft,
  handleCalcDirtyCloseAttempt,
  syncLocationDialogUI
});

export {
  ensureCitiesLoaded,
  requestGPS,
  openLocationModal,
  openCalcSettingsModal,
  autoDetectLocationByIpIfUnset
};
