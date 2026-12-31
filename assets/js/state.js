// Shared state, constants, core DOM/a11y helpers, and hook registries (leaf ES module).
export const coreHooks = Object.create(null);
export const lazyHooks = Object.create(null);
export const sharedRefs = {
  activeCalcHubGuard: null,
  modalRequestToken: 0,
  modalAbortController: null,
};

export const HIJRI_CONFIG = {
  calendarEngine: "tabular",
  tableVersion: 0,
  tableSource: "embedded",
  anchorGregorian: "2026-12-11",
  anchorHijri: { year: 1448, month: 7, day: 1 },
  monthLengths: {
    "1448-1": 30, "1448-2": 29, "1448-3": 30, "1448-4": 29,
    "1448-5": 30, "1448-6": 29, "1448-7": 30, "1448-8": 29,
    "1448-9": 30, "1448-10": 29, "1448-11": 30, "1448-12": 29
  }
};

export const HIJRI_MONTHS = [
  "محرم","صفر","ربيع الأول","ربيع الثاني",
  "جمادى الأولى","جمادى الآخرة","رجب","شعبان",
  "رمضان","شوال","ذو القعدة","ذو الحجة"
];
export const DOW_NAMES = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
export const PROGRESS_KEY = "mafatih_progress_v1";
export const LEGACY_COMPLETIONS_KEY = "mafatih_completions_v1";
export const PROGRESS_MAX_DAYS = 60;
export const WORSHIP_HISTORY_KEY = "mafatih_worship_history";
export const WORSHIP_HISTORY_MAX_DAYS = 90;
export const EXCUSED_PAUSE_ACTIVE_KEY = "mafatih_excused_pause_active";
export const LINKED_BACKUP_ACTIVE_KEY = "mafatih_linked_backup_active";
export const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";
export const CANONICAL_SHELF_ORDER = [
  "التعقيبات والأذكار",
  "الأدعية المأثورة",
  "أدعية الحوائج والفرج",
  "المناجاة",
  "الصلوات اليومية",
  "الصلوات المستحبة",
  "الصلوات على المعصومين",
  "الزيارات",
  "أعمال ومناسك",
  "الأحراز والعوذات",
  "أدعية الآلام والأسقام",
  "الاستخارة والتفاؤل",
  "خواص السور والآيات",
  "آداب وأدعية الموت",
  "تعلم"
];
export const OBLIGATORY_PRAYER_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha"];
export const ALERT_CATCHUP_MS = 5 * 60 * 1000;
export const NAWAFIL_ALERT_STATION_IDS = Object.freeze(["nafila_fajr", "nafila_dhuhr", "nafila_asr", "nafila_maghrib", "watira"]);
export const NAWAFIL_TIMED_DEED_IDS = Object.freeze([503]);
export const DIRECT_ALERT_PREF_MAP = Object.freeze({
  subh: "fajr",
  shuruq: "shuruq",
  dhuhr: "dhuhr",
  asr: "asr",
  maghrib: "maghrib",
  isha: "isha",
  imsak: "imsak",
  iftar: "iftar",
  layl: "nightPrayer"
});
const DEFAULT_TRUE_ALERT_PREF_KEYS = new Set(["fajr", "dhuhr", "maghrib", "imsak", "iftar", "extraStations", "hijriOccasions"]);
export function isAlertPrefEnabled(prefKey, prefs) {
  if (!prefKey) return false;
  if (prefs && typeof prefs[prefKey] === "boolean") return prefs[prefKey];
  return DEFAULT_TRUE_ALERT_PREF_KEYS.has(prefKey);
}

export function isPlainRecord(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

export const OBLIGATORY_ALERT_SOUND_KEYS = Object.freeze(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
export const LOCKED_OBLIGATORY_ALERT_KEYS = Object.freeze(["fajr", "dhuhr", "maghrib"]);
export const ALERT_PREFS_DEFAULTS_VERSION = 5;
export const DEFAULT_ALERT_PREFS = Object.freeze({
  defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
  enabled: true,
  fajr: true,
  shuruq: false,
  dhuhr: true,
  asr: false,
  maghrib: true,
  isha: false,
  imsak: true,
  iftar: true,
  nightPrayer: false,
  nawafil: false,
  extraStations: true,
  hijriOccasions: true,
  preAlertMinutes: 0,
  soundMode: "adhan_najaf",
  stationSoundModes: Object.freeze({}),
  userMutedAlerts: Object.freeze({})
});
export const VALID_PRE_ALERT_MINUTES = new Set([0, 5, 10, 15]);
export const VALID_ALERT_SOUND_MODES = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);
export const ALERT_BOOL_KEYS = Object.freeze(["enabled", "fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar", "nightPrayer", "nawafil", "extraStations", "hijriOccasions"]);
export const AUTO_SYNC_ALERT_KEYS = Object.freeze(["shuruq", "asr", "isha", "nightPrayer", "nawafil", "extraStations", "hijriOccasions"]);

function normalizeStationSoundModes(raw) {
  const out = {};
  if (!isPlainRecord(raw)) return out;
  for (const key of OBLIGATORY_ALERT_SOUND_KEYS) {
    const val = raw[key];
    if (typeof val === "string" && VALID_ALERT_SOUND_MODES.has(val)) out[key] = val;
  }
  return out;
}

export function normalizeAlertPrefs(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const rawPreMins = Number(src.preAlertMinutes);
  const out = {
    defaultsVersion: (Number.isInteger(rawVer) && rawVer > 0) ? rawVer : ALERT_PREFS_DEFAULTS_VERSION
  };
  for (const key of ALERT_BOOL_KEYS) {
    out[key] = LOCKED_OBLIGATORY_ALERT_KEYS.includes(key)
      ? true
      : (typeof src[key] === "boolean" ? src[key] : DEFAULT_ALERT_PREFS[key]);
  }
  out.preAlertMinutes = VALID_PRE_ALERT_MINUTES.has(rawPreMins) ? rawPreMins : DEFAULT_ALERT_PREFS.preAlertMinutes;
  out.soundMode = VALID_ALERT_SOUND_MODES.has(src.soundMode) ? src.soundMode : DEFAULT_ALERT_PREFS.soundMode;
  out.stationSoundModes = normalizeStationSoundModes(src.stationSoundModes);
  const muted = {};
  if (isPlainRecord(src.userMutedAlerts)) {
    for (const key of AUTO_SYNC_ALERT_KEYS) {
      if (src.userMutedAlerts[key] === true) muted[key] = true;
    }
  }
  out.userMutedAlerts = muted;
  return out;
}

let storageCacheOwner = null;
const storageRawCache = new Map();
const storageJsonCache = new Map();

function getStorageOwner() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) {
      if (storageCacheOwner !== null) {
        storageCacheOwner = null;
        clearStorageCache();
      }
      return null;
    }
    if (storageCacheOwner !== localStorage) {
      storageCacheOwner = localStorage;
      clearStorageCache();
    }
    return localStorage;
  } catch {
    return null;
  }
}

function cloneJsonValue(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    const len = val.length;
    const out = new Array(len);
    for (let i = 0; i < len; i++) out[i] = cloneJsonValue(val[i]);
    return out;
  }
  const out = {};
  for (const key in val) {
    if (!Object.hasOwn(val, key)) continue;
    const cloned = cloneJsonValue(val[key]);
    if (key === "__proto__") {
      Object.defineProperty(out, key, { value: cloned, enumerable: true, writable: true, configurable: true });
    } else {
      out[key] = cloned;
    }
  }
  return out;
}

const storageCacheResetListeners = new Set();

export function registerStorageCacheResetListener(fn) {
  if (typeof fn === "function") storageCacheResetListeners.add(fn);
}

function notifyStorageCacheReset(key) {
  for (const fn of storageCacheResetListeners) {
    try { fn(key); } catch {}
  }
}

export function invalidateStorageCacheKey(key) {
  if (key === null || key === undefined) {
    clearStorageCache();
    return;
  }
  const k = String(key);
  storageRawCache.delete(k);
  storageJsonCache.delete(k);
  notifyStorageCacheReset(k);
}

export function clearStorageCache() {
  storageRawCache.clear();
  storageJsonCache.clear();
  notifyStorageCacheReset(null);
}

export function safeGetStorageItem(key, { fresh = false } = {}) {
  const storage = getStorageOwner();
  if (!storage) return null;
  const k = String(key);
  if (!fresh && storageRawCache.has(k)) {
    return storageRawCache.get(k);
  }
  try {
    const val = storage.getItem(k);
    const normalized = val === undefined ? null : val;
    storageRawCache.set(k, normalized);
    const cachedJson = storageJsonCache.get(k);
    if (cachedJson && cachedJson.raw !== normalized) {
      storageJsonCache.delete(k);
    }
    return normalized;
  } catch {
    return null;
  }
}

export function isLinkedBackupActiveCached() {
  return safeGetStorageItem(LINKED_BACKUP_ACTIVE_KEY) === "1";
}

function mutateStorageItem(key, nextRaw) {
  const storage = getStorageOwner();
  if (!storage) return false;
  const k = String(key);
  try {
    if (nextRaw === null) {
      storage.removeItem(k);
      storageRawCache.set(k, null);
      storageJsonCache.delete(k);
    } else {
      storage.setItem(k, nextRaw);
      storageRawCache.set(k, nextRaw);
      const cachedJson = storageJsonCache.get(k);
      if (cachedJson && cachedJson.raw !== nextRaw) {
        storageJsonCache.delete(k);
      }
    }
    notifyStorageCacheReset(k);
    return true;
  } catch {
    return false;
  }
}

export function safeSetStorageItem(key, value) {
  return mutateStorageItem(key, String(value));
}

export function safeRemoveStorageItem(key) {
  return mutateStorageItem(key, null);
}

export function isDailyScheduledItem(it) {
  if (!it || it.schedule_mode === "excluded") return false;
  const rec = it.recurrence || it.execution_window?.recurrence || (it.temporal === "يومي / أوقات اليوم" ? "daily" : "anytime");
  return rec === "daily";
}

export const ISO_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getFastingDayRuling(dateKeyOrObj) {
  let m = 0;
  let d = 0;
  if (typeof dateKeyOrObj === "string") {
    const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(dateKeyOrObj.trim());
    if (match) {
      m = Number(match[1]);
      d = Number(match[2]);
    }
  } else if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    m = Math.trunc(Number(dateKeyOrObj.month) || 0);
    d = Math.trunc(Number(dateKeyOrObj.day) || 0);
  }
  if (m < 1 || m > 12 || d < 1 || d > 30) return "allowed";
  if ((m === 10 && d === 1) || (m === 12 && d === 10)) return "prohibited";
  if (m === 1 && d === 10) return "discouraged";
  if (m === 9) return "obligatory";
  return "allowed";
}

/**
 * تصنيف يوم الصيام (واجب/مستحب) بحسب التاريخ الهجري ويوم الأسبوع.
 * مصدر واحد تستخدمه الصفحة الرئيسية والتنبيهات والإمساكية.
 */
export function getFastingDayInfo({ month, day, dow = null, daysInMonth = 30 } = {}) {
  const m = Math.trunc(Number(month) || 0);
  const d = Math.trunc(Number(day) || 0);
  if (m < 1 || m > 12 || d < 1 || d > 30) return null;

  // أيام لا يُعدّ صيامها: 1 شوال (عيد الفطر)، 10 ذي الحجة (عيد الأضحى)، 10 محرم (عاشوراء).
  const ruling = getFastingDayRuling({ month: m, day: d });
  if (ruling === "prohibited" || ruling === "discouraged") return null;

  if (ruling === "obligatory") {
    return { type: "obligatory", occasion: "", reason: "شهر رمضان", reasons: ["شهر رمضان"] };
  }

  const distinctiveReasons = [];
  const addReason = txt => {
    if (txt && !distinctiveReasons.includes(txt)) distinctiveReasons.push(txt);
  };

  if (m === 1 && d >= 1 && d <= 9) {
    addReason("أول تسعة من محرم");
  } else if (m === 3) {
    if (d === 1) addReason("أول ربيع الأول");
    else if (d === 17) addReason("المولد النبوي");
  } else if (m === 7) {
    if (d === 1) addReason("أول رجب");
    else if (d === 27) addReason("يوم المبعث");
    else if (daysInMonth >= 29 && d === daysInMonth) addReason("آخر يوم من رجب");
  } else if (m === 8) {
    if (d === 1) addReason("أول شعبان");
    else if (daysInMonth >= 29 && d >= daysInMonth - 2) addReason("أواخر شعبان");
  } else if (m === 11 && d === 25) {
    addReason("دحو الأرض");
  } else if (m === 12) {
    if (d === 9) addReason("يوم عرفة");
    else if (d >= 1 && d <= 8) addReason("العشر من ذي الحجة");
    else if (d === 18) addReason("عيد الغدير");
    else if (d === 24) addReason("يوم المباهلة");
  }

  if (d === 13 || d === 14 || d === 15) addReason("الأيام البيض");

  const isWeekly = dow === 1 || dow === 4;
  if (!distinctiveReasons.length && !isWeekly) return null;

  return {
    type: "recommended",
    occasion: distinctiveReasons[0] || "",
    reason: distinctiveReasons[0] || "",
    reasons: distinctiveReasons,
    isWeekly
  };
}

export function notifyBackupDataChanged() {
  try {
    if (typeof lazyHooks.scheduleLinkedBackupAutoSync === "function") {
      lazyHooks.scheduleLinkedBackupAutoSync();
      return;
    }
    const hasActiveFlag = state.linkedBackupHandle || isLinkedBackupActiveCached();
    if (hasActiveFlag) coreHooks.scheduleLinkedBackupAutoSync?.();
  } catch {}
}

function readExcusedPauseFlag(options) {
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY, options);
  return raw === "1" || raw === "true";
}

export function readExcusedPauseActive() {
  return readExcusedPauseFlag({ fresh: true });
}

export function isExcusedPauseActiveCached() {
  return readExcusedPauseFlag();
}

export const QADA_LEDGER_KEY = "mafatih_qada_ledger";
export const THEME_KEY = "mafatih_theme";
export const CONTRAST_KEY = "mafatih_contrast";
export const CALC_SETTINGS_KEY = "mafatih_calc_settings";
export const LEGACY_COORDS_KEY = "mafatih_coords";
export const LEGACY_COORDS_SOURCE_KEY = "mafatih_coords_source";
export const SHURUQ_TOGGLE_KEY = "mafatih_shuruq";
export const ASR_FADILA_TOGGLE_KEY = "mafatih_asr_fadila";
export const ISHA_OPT_TOGGLE_KEY = "mafatih_isha_opt";

export const TASBIH_STATE_KEY = "mafatih_tasbih_state";
export const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
export const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
export const HIJRI_OFFSET_MIN = -36500;
export const HIJRI_OFFSET_MAX = 36500;
export const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";
export const READER_PREFS_KEY = "mafatih_reader_prefs";
export const BOOKMARKS_KEY = "mafatih_bookmarks";
export const COLLECTIONS_KEY = "mafatih_collections";
export const READING_PROGRESS_KEY = "mafatih_reading_progress";
export const FIRED_ALERTS_KEY = "mafatih_fired_alerts_v1";
export const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";

export const DAY_MS = 86400000;
export const MAX_TIMEOUT_MS = 2147483647;
export const SHELF_FILTER_KEY = "__anytime_shelf__";
export const AR_DAY_FORMS = Object.freeze({
  oblique: Object.freeze({ one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" }),
  nominative: Object.freeze({ one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً", other: "يوم" })
});
export const AR_DEED_FORMS = Object.freeze({
  oblique: Object.freeze({ one: "عمل واحد", two: "عملين", few: "أعمال", many: "عملاً", other: "عمل" }),
  nominative: Object.freeze({ one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" })
});
export const AR_REMAINING_FORMS = Object.freeze({ one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" });


export function createLazyModuleLoader(importer, options = {}) {
  const { map, onLoad, onError } = options;
  let cached = null;
  let pendingPromise = null;
  return {
    load() {
      if (cached) return Promise.resolve(cached);
      if (!pendingPromise) {
        pendingPromise = importer()
          .then(mod => {
            const value = typeof map === "function" ? map(mod) : mod;
            cached = value;
            pendingPromise = null;
            if (typeof onLoad === "function") onLoad(value, mod);
            return value;
          })
          .catch(err => {
            pendingPromise = null;
            if (typeof onError === "function") return onError(err);
            throw err;
          });
      }
      return pendingPromise;
    },
    get() {
      return cached;
    },
    isPending() {
      return Boolean(pendingPromise);
    },
    set(value) {
      cached = value;
    }
  };
}

export function isViewportMinWidth(minPx = 1024) {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(min-width: ${minPx}px)`).matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= minPx;
}

export const isDesktopViewport = () => isViewportMinWidth(1024);

export function cancelRaf(id) {
  if (id != null && typeof cancelAnimationFrame === "function") {
    try { cancelAnimationFrame(id); } catch {}
  }
  return null;
}

export function clearTimer(id) {
  if (id != null && typeof clearTimeout === "function") {
    try { clearTimeout(id); } catch {}
  }
  return null;
}


export const DEFAULT_COLLECTION_ID = "favorites";
export const READER_FONT_MIN = 14;
export const READER_FONT_MAX = 30;
export const READER_FONT_DEFAULT = 17;
export const READER_FONT_STEP = 1;
export const READER_LINE_HEIGHTS = [1.8, 2.15, 2.5];
export const READER_LINE_HEIGHT_DEFAULT = 2.15;
export const READER_KEEP_AWAKE_DEFAULT = true;
export const READER_AUTO_SCROLL_SPEEDS = [16, 28, 44, 64, 90];
export const READER_AUTO_SCROLL_SPEED_DEFAULT = 28;
export const READING_PROGRESS_MIN_CHARS = 1000;
export const READING_PROGRESS_MAX_ITEMS = 50;
export const READING_PROGRESS_DEBOUNCE_MS = 450;
export const FAVORITES_TAG = "المفضلة";

const UNSET_LOCATION = Object.freeze({
  lat: null,
  lng: null,
  cityAr: "",
  countryAr: "",
  tz: "",
  source: "unset"
});
export const LOCATION_STORAGE_KEY = "mafatih_location";
export const LOCATION_SETTINGS_KEY = "mafatih_location_settings";
export const VALID_LOCATION_SOURCES = new Set(["unset", "catalog", "nominatim", "gps", "ip", "manual"]);
export const IP_GEOLOCATION_ENDPOINT = "https://get.geojs.io/v1/ip/geo.json";
export const IP_GEOLOCATION_TIMEOUT_MS = 4000;
export const IP_GEOLOCATION_NEAREST_KM = 120;

export function readLocalStorageJson(key, fallback = null, { plainObject = false, fresh = false } = {}) {
  const raw = safeGetStorageItem(key, { fresh });
  if (!raw) return fallback;
  const k = String(key);
  let entry = storageJsonCache.get(k);
  if (!entry || entry.raw !== raw) {
    try {
      const parsed = JSON.parse(raw);
      entry = { raw, value: parsed, invalid: false };
    } catch {
      entry = { raw, value: null, invalid: true };
    }
    storageJsonCache.set(k, entry);
  }
  if (entry.invalid) return fallback;
  if (plainObject && !isPlainRecord(entry.value)) return fallback;
  return cloneJsonValue(entry.value);
}

export function writeLocalStorageJson(key, value) {
  try {
    return safeSetStorageItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
}

function readUnifiedLocationSettingsRaw() {
  return readLocalStorageJson(LOCATION_SETTINGS_KEY, null, { plainObject: true });
}

function readOnlineGeocodingEnabled() {
  const unified = readUnifiedLocationSettingsRaw();
  return typeof unified?.onlineGeocodingEnabled === "boolean" ? unified.onlineGeocodingEnabled : true;
}

export function isValidCoords(lat, lng) {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function hasResolvedLocation(loc = state.location, coords = state.coords) {
  if (loc && (loc.source === "unset" || loc.source === "default")) return false;
  if (loc && isValidCoords(loc.lat, loc.lng)) return true;
  return Boolean(coords && isValidCoords(coords.lat, coords.lng));
}

export function parseSavedLocationRecord(parsed, fallbackSource) {
  if (!parsed || typeof parsed !== "object") return null;
  const rawLat = parsed.lat ?? parsed.latitude;
  const rawLng = parsed.lng ?? parsed.longitude;
  if (rawLat === null || rawLat === undefined || rawLat === "" || rawLng === null || rawLng === undefined || rawLng === "") return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!isValidCoords(lat, lng)) return null;
  const rawSource = typeof parsed.source === "string" ? parsed.source : fallbackSource;
  if (rawSource === "default" || rawSource === "unset") return null;
  const hasLabel = typeof parsed.cityAr === "string" && parsed.cityAr.trim().length > 0;
  const source = VALID_LOCATION_SOURCES.has(rawSource) ? rawSource : "gps";
  const tz = typeof parsed.tz === "string" ? parsed.tz.trim() : "";
  return {
    lat,
    lng,
    cityAr: hasLabel ? parsed.cityAr.trim() : "",
    countryAr: typeof parsed.countryAr === "string" ? parsed.countryAr.trim() : "",
    tz,
    source,
    needsMigration: !hasLabel
  };
}

export function readSavedLocationRecord({ migrateLegacy = false } = {}) {
  const recUnified = parseSavedLocationRecord(readUnifiedLocationSettingsRaw(), "gps");
  if (recUnified) return recUnified;
  const recNew = parseSavedLocationRecord(readLocalStorageJson(LOCATION_STORAGE_KEY, null), "gps");
  if (recNew) return recNew;
  const parsedLegacy = readLocalStorageJson(LEGACY_COORDS_KEY, null);
  if (!parsedLegacy) return null;
  const legacySource = safeGetStorageItem(LEGACY_COORDS_SOURCE_KEY) || "gps";
  const recLegacy = parseSavedLocationRecord(parsedLegacy, legacySource);
  if (recLegacy && migrateLegacy) {
    const { needsMigration: _, ...clean } = recLegacy;
    writeLocalStorageJson(LOCATION_STORAGE_KEY, clean);
  }
  return recLegacy;
}

export function readSavedLocation() {
  return readSavedLocationRecord({ migrateLegacy: true }) || { ...UNSET_LOCATION, needsMigration: false };
}

export function hydrateSavedLocationState(loc = readSavedLocation(), { unresolvedStatus = "failed" } = {}) {
  const next = loc || readSavedLocation();
  const resolved = hasResolvedLocation(next, null);
  state.location = resolved
    ? {
        lat: next.lat,
        lng: next.lng,
        cityAr: next.cityAr,
        countryAr: next.countryAr,
        tz: next.tz || "",
        source: next.source
      }
    : { ...UNSET_LOCATION };
  state.coords = resolved ? { lat: next.lat, lng: next.lng } : null;
  state.locationStatus = resolved ? "resolved" : unresolvedStatus;
  state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
  return state.location;
}

const INITIAL_LOCATION = readSavedLocation();
export const TIMER_FILTERS_STORAGE_KEY = "mafatih_timer_filters_v1";

export const TIMER_FILTER_KEYS = Object.freeze([
  "nightPrayer", "nawafil", "taqibat", "adhkar",
  "fastObligatory", "fastRecommended", "nightPrayerBeforeNawafil"
]);

export function normalizeTimerFilters(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const nawafil = typeof src.nawafil === "boolean" ? src.nawafil : false;
  const nightPrayerRaw = typeof src.nightPrayer === "boolean" ? src.nightPrayer : false;
  return {
    obligatory: true,
    nightPrayer: nawafil ? true : nightPrayerRaw,
    nawafil,
    taqibat: typeof src.taqibat === "boolean" ? src.taqibat : true,
    adhkar: typeof src.adhkar === "boolean" ? src.adhkar : true,
    fastObligatory: true,
    fastRecommended: typeof src.fastRecommended === "boolean" ? src.fastRecommended : false,
    nightPrayerBeforeNawafil: typeof src.nightPrayerBeforeNawafil === "boolean" ? src.nightPrayerBeforeNawafil : (nawafil ? true : nightPrayerRaw)
  };
}

export function loadTimerFilters() {
  return normalizeTimerFilters(readLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, null));
}

export const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: SHURUQ_TOGGLE_KEY, alertKey: "shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: ASR_FADILA_TOGGLE_KEY, alertKey: "asr" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: ISHA_OPT_TOGGLE_KEY, alertKey: "isha" }
];

export function createDefaultTasbihState() {
  return {
    presetId: "custom",
    stage: 0,
    count: 0,
    completed: false,
    todayDateKey: "",
    todayCount: 0,
    todayCompleted: false,
    customTarget: null,
    haptic: true,
    sound: false,
    fullAreaTap: false,
    customLabel: "",
    customPresets: [],
    presetProgress: {}
  };
}

const DEDICATED_TASBIH_DEED_PRESET_MAP = Object.freeze({
  145: "ramadan_sahar",
  147: "ramadan_tasbihat10",
  184: "dhulhijjah_tahlil10",
  188: "arafah_tasbihat",
  413: "zahra",
  415: "takbirat3",
  422: "tawhid12",
  429: "basmala_hawqala7",
  467: "istighfar400"
});

export function getDedicatedTasbihPresetId(item) {
  if (!item || item.id == null) return null;
  const numId = Number(item.id);
  return Object.hasOwn(DEDICATED_TASBIH_DEED_PRESET_MAP, numId)
    ? DEDICATED_TASBIH_DEED_PRESET_MAP[numId]
    : null;
}

export const state = {
  data: [],
  dataById: new Map(),
  dailyItems: [],
  cities: [],
  citiesLoaded: false,
  citiesPromise: null,
  calendarSchedule: null,
  hijriDayBuckets: null,
  timingWindows: null,
  sourcesCatalog: [],
  sourcesById: new Map(),
  citationsById: null,
  citationsLoaded: false,
  dataMode: "static",
  dataLoaded: false,
  dataError: null,
  dataPromise: null,
  catalogManifest: null,
  manifestHashes: {},
  offlinePack: {
    totalBuckets: 0,
    cachedBuckets: new Set(),
    downloading: false,
    error: false,
    probed: false,
    abortController: null
  },
  renderedTabs: { times: false, calendar: false, library: false, tracker: false },
  dirtyTabs: { calendar: true, library: true, tracker: true },
  location: {
    lat: INITIAL_LOCATION.lat,
    lng: INITIAL_LOCATION.lng,
    cityAr: INITIAL_LOCATION.cityAr,
    countryAr: INITIAL_LOCATION.countryAr,
    tz: INITIAL_LOCATION.tz || "",
    source: INITIAL_LOCATION.source
  },
  locationStatus: hasResolvedLocation(INITIAL_LOCATION, null) ? "resolved" : "resolving",
  locationNeedsMigration: Boolean(INITIAL_LOCATION.needsMigration),
  onlineGeocodingEnabled: readOnlineGeocodingEnabled(),
  locationDialogOpen: false,
  calcDialogOpen: false,
  qiblaDialogOpen: false,
  backupDialogOpen: false,
  linkedBackupHandle: null,
  linkedBackupUpdatedAt: null,
  calcSettings: null,
  calcSettingsDraft: null,
  coords: hasResolvedLocation(INITIAL_LOCATION, null) ? { lat: INITIAL_LOCATION.lat, lng: INITIAL_LOCATION.lng } : null,
  gpsLoading: false,
  hijriOffset: 0,
  hijri: null,
  viewHijri: null,
  selectedDay: null,
  ...Object.fromEntries(WORSHIP_TOGGLES.map(({ stateKey, storageKey }) => [
    stateKey,
    safeGetStorageItem(storageKey) === "1"
  ])),
  timerFilters: loadTimerFilters(),
  firedToday: {},
  alertPrefs: readLocalStorageJson(ALERT_PREFS_KEY, null, { plainObject: true }),
  globalSearch: "",
  globalSearchTemporal: "all",
  globalSearchType: "all",
  globalSearchCategory: "all",
  globalSearchLimit: 25,
  recentSearches: [],
  readerFontSize: READER_FONT_DEFAULT,
  readerLineHeight: READER_LINE_HEIGHT_DEFAULT,
  readerSepia: false,
  readerShowTashkeel: true,
  readerKeepAwake: READER_KEEP_AWAKE_DEFAULT,
  readerAutoScrollSpeed: READER_AUTO_SCROLL_SPEED_DEFAULT,
  bookmarks: [],
  collections: [],
  activeLibraryCollectionId: "all",
  readingProgress: {},
  activeReader: null,
  activeTab: "times",
  worshipHistory: {},
  qadaLedger: {
    counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
    baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  },
  historyRangeDays: 7,
  trackerSelectedDateKey: null,
  tasbih: createDefaultTasbihState(),
  stations: [],
  stationsDayKey: "",
  activeModal: null
};

export const SHELF_TOOLBAR_MIN_DEEDS = 6;
export const SVG_SPRITE_HREF = "./assets/icons/sprite.svg?v=e15f2c13";
export const $ = (s, r = typeof document !== "undefined" ? document : null) => (r ? r.querySelector(s) : null);
export function setTextIfChanged(node, text) {
  if (!node) return;
  const next = String(text ?? "");
  const first = node.firstChild;
  if (first && first.nodeType === 3 && !first.nextSibling) {
    if (first.nodeValue !== next) first.nodeValue = next;
    return;
  }
  if (node.textContent !== next) node.textContent = next;
}
const _EL_DIRECT_PROPS = new Set(["id", "type", "name", "value", "placeholder", "title", "tabIndex", "htmlFor", "min", "max", "step", "maxLength", "rows", "cols"]);
function _collectElChildren(items, out) {
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) _collectElChildren(c, out);
    else out.push(c);
  }
}
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  let kidArgs = children;
  if (attrs != null && typeof attrs === "object" && !Array.isArray(attrs) && attrs.nodeType == null) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null) continue;
      if (k === "class" || k === "className") {
        const cls = Array.isArray(v) ? v.filter(Boolean).join(" ") : String(v);
        if (cls) node.className = cls;
      } else if (k === "dataset" && typeof v === "object") {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (k === "style" && typeof v === "object") {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv !== undefined && sv !== null) {
            if (sk.startsWith("--")) node.style.setProperty(sk, String(sv));
            else node.style[sk] = String(sv);
          }
        }
      } else if (k === "on" && typeof v === "object") {
        for (const [evt, fn] of Object.entries(v)) {
          if (typeof fn === "function") node.addEventListener(evt, fn);
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node[k] = v;
      } else if (k === "text" || k === "textContent") {
        node.textContent = String(v);
      } else if (typeof v === "boolean") {
        if (k.startsWith("aria-") || k.startsWith("data-")) node.setAttribute(k, v ? "true" : "false");
        else if (k in node) node[k] = v;
        else if (v) node.setAttribute(k, "");
      } else if (_EL_DIRECT_PROPS.has(k)) {
        node[k] = v;
      } else {
        node.setAttribute(k, String(v));
      }
    }
  } else if (attrs !== undefined) {
    kidArgs = [attrs, ...children];
  }
  if (kidArgs.length) {
    const flat = [];
    _collectElChildren(kidArgs, flat);
    if (flat.length && flat.every(c => typeof c === "string" || typeof c === "number")) {
      node.textContent = flat.length === 1 ? String(flat[0]) : flat.join("");
    } else {
      for (let i = 0; i < flat.length; i++) {
        const c = flat[i];
        node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
      }
    }
  }
  return node;
}
export const ic = (name, cls = "") => `<svg class="ms${cls ? " " + cls : ""}" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-${name}"/></svg>`;
export function setSvgIcon(svgEl, name) {
  if (!svgEl) return;
  const useEl = svgEl.querySelector("use");
  if (useEl) useEl.setAttribute("href", `${SVG_SPRITE_HREF}#ic-${name}`);
}

export function announceStatus(text, options = {}) {
  const msg = typeof text === "string" ? text.trim() : "";
  if (!msg) return;
  const assertive = Boolean(options && options.politeness === "assertive");
  const el = assertive ? ($("#a11yAlert") || $("#a11yStatus")) : $("#a11yStatus");
  if (!el) return;
  announceStatus._t = clearTimer(announceStatus._t);
  el.textContent = "";
  announceStatus._t = setTimeout(() => { el.textContent = msg; }, 20);
}

const appBar = $("#appBar");
if (appBar && typeof addEventListener === "function") {
  addEventListener("scroll", () => appBar.classList.toggle("scrolled", scrollY > 4), { passive: true });
}

export function formatArCount(count, forms = {}) {
  const raw = Number(count);
  const n = Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
  const other = forms.other || forms.singular || forms.one || "";
  const many = forms.many || other;
  const few = forms.few || other;
  const one = forms.one || (other ? `1 ${other}` : "1");
  const two = forms.two || (other ? `2 ${other}` : "2");
  if (n === 0) return forms.zero || (other ? `0 ${other}` : "0");
  if (n === 1) return one;
  if (n === 2) return two;
  const mod100 = n % 100;
  if (mod100 >= 3 && mod100 <= 10) return few ? `${n} ${few}` : String(n);
  if (mod100 >= 11 && mod100 <= 99) return many ? `${n} ${many}` : String(n);
  return other ? `${n} ${other}` : String(n);
}

function isArabicDiacriticCode(code) {
  return (code >= 0x064B && code <= 0x065F) || code === 0x0670 || code === 0x0640;
}

function foldArabicCharCode(code, ch) {
  if (code === 0x0623 || code === 0x0625 || code === 0x0622 || code === 0x0671) return "ا";
  if (code === 0x0649 || code === 0x0626 || code === 0x06CC) return "ي";
  if (code === 0x0624) return "و";
  if (code === 0x06A9) return "ك";
  if (code === 0x0629) return "ه";
  return ch;
}

export function normAr(s) {
  if (!s) return "";
  const str = String(s);
  const len = str.length;
  let out = "";
  let chunkStart = 0;
  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    if (isArabicDiacriticCode(code)) {
      if (i > chunkStart) out += str.slice(chunkStart, i);
      chunkStart = i + 1;
      continue;
    }
    const ch = str[i];
    const folded = foldArabicCharCode(code, ch);
    if (folded !== ch) {
      if (i > chunkStart) out += str.slice(chunkStart, i);
      out += folded;
      chunkStart = i + 1;
    }
  }
  if (chunkStart === 0) {
    out = str;
  } else if (chunkStart < len) {
    out += str.slice(chunkStart);
  }
  if (out.includes("ذو ")) {
    out = out.replace(/ذو القعده/g, "ذي القعده").replace(/ذو الحجه/g, "ذي الحجه");
  }
  if (out.includes("اء")) {
    out = out.replace(/[\u0621-\u064A]+اء(?=$|[^\u0621-\u064A])/g, w => {
      const b = w.slice(0, -1).replace(/^[وفبلك]?ال/, "");
      const s = /^(?:لل|[وبلك])(?:ما|دا)$/.test(b) ? b.slice(-2) : b;
      return s.length >= 3 ? w.slice(0, -1) : w;
    });
  }
  return out;
}

const itemNormFieldCache = new WeakMap();

export function getOrComputeItemNormField(it, cacheProp, rawProp) {
  if (!it || typeof it !== "object") return "";
  const raw = it[rawProp];
  if (raw == null || raw === "") return "";
  let entry = itemNormFieldCache.get(it);
  if (!entry) {
    entry = Object.create(null);
    itemNormFieldCache.set(it, entry);
  }
  const cached = entry[cacheProp];
  if (cached && cached.raw === raw) return cached.norm;
  const norm = normAr(raw);
  entry[cacheProp] = { raw, norm };
  return norm;
}


export function normalizeUiDigits(text) {
  if (text == null) return "";
  return String(text).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, ch => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
}

export function isolateLtr(text) {
  if (text == null) return "";
  const str = String(text);
  if (!str) return "";
  if (str.startsWith("\u2066") && str.endsWith("\u2069")) return str;
  return `\u2066${str}\u2069`;
}

function resolveUserAgent(uaOverride) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const ua = typeof uaOverride === "string"
    ? uaOverride
    : (nav && typeof nav.userAgent === "string" ? nav.userAgent : "");
  return { nav, ua };
}

export function isIosDevice(uaOverride) {
  const { nav, ua } = resolveUserAgent(uaOverride);
  if (!ua) return false;
  return /iPhone|iPad|iPod/i.test(ua)
    || Boolean(/Macintosh/i.test(ua) && nav && Number(nav.maxTouchPoints) > 1);
}

export function isIosSafariBrowser(uaOverride) {
  const { ua } = resolveUserAgent(uaOverride);
  if (!ua) return false;
  return Boolean(isIosDevice(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua));
}

export const DETAIL_CHUNK_STEP = 5;

export function indexSourcesCatalog(catalog) {
  const map = new Map();
  if (Array.isArray(catalog)) {
    for (const src of catalog) {
      if (src && typeof src === "object" && typeof src.source_id === "string" && src.source_id.trim()) {
        map.set(src.source_id.trim(), src);
      }
    }
  } else if (catalog && typeof catalog === "object") {
    for (const [key, src] of Object.entries(catalog)) {
      if (src && typeof src === "object") {
        const sid = typeof src.source_id === "string" && src.source_id.trim() ? src.source_id.trim() : key;
        if (sid) map.set(sid, { source_id: sid, ...src });
      }
    }
  }
  return map;
}


export const DETAIL_CACHE_NAME = "amli-details-v11";
export const MAFATIH_DETAIL_IDB_WARM_KEY = "mafatih_detail_idb_warm_v1";

export function isSwControlledPage() {
  try {
    return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

export const ADHAN_LEASE_KEY = "amli_adhan_lease_v1";
const ADHAN_LEASE_TTL_MS = 300000;
export function readAdhanLease() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(ADHAN_LEASE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d !== "object" || !(Number(d.expiresAt) > Date.now())) {
      try { localStorage.removeItem(ADHAN_LEASE_KEY); } catch {}
      return null;
    }
    return d;
  } catch { return null; }
}
export function writeAdhanLease(lease) {
  try {
    if (typeof localStorage === "undefined") return;
    if (!lease) { localStorage.removeItem(ADHAN_LEASE_KEY); return; }
    const now = Number(lease.startedAt) || Date.now();
    localStorage.setItem(ADHAN_LEASE_KEY, JSON.stringify({
      tabId: lease.tabId || "",
      playbackId: lease.playbackId || "",
      label: lease.label || "",
      clipId: lease.clipId || "",
      stationName: lease.stationName || "",
      startedAt: now,
      expiresAt: now + ADHAN_LEASE_TTL_MS
    }));
  } catch {}
}

// --- Detail Bucket Helper (kept in state.js so catalog-sync.js stays lazy) ---
export function getRequiredDetailBuckets(items = state.data) {
  if (!Array.isArray(items) || !items.length) return [];
  const buckets = new Set();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const id = Number(it.id);
    if (Number.isFinite(id) && id >= 0) {
      buckets.add(Math.floor(id / DETAIL_CHUNK_STEP));
    }
  }
  return Array.from(buckets).sort((a, b) => a - b);
}

export function getManifestDetailBuckets(manifest = state.catalogManifest) {
  if (!manifest?.files || typeof manifest.files !== "object") return [];
  const buckets = [];
  const re = /^details\/chunk_(\d+)\.json$/;
  for (const key of Object.keys(manifest.files)) {
    const m = re.exec(key);
    if (m) buckets.push(Number(m[1]));
  }
  return buckets.sort((a, b) => a - b);
}

export function getKnownDetailBuckets() {
  const fromCatalog = getRequiredDetailBuckets(state.data);
  if (fromCatalog.length > 0) return fromCatalog;
  const fromManifest = getManifestDetailBuckets(state.catalogManifest);
  if (fromManifest.length > 0) return fromManifest;
  return [];
}

export function isAbortErr(err, signal) {
  return Boolean(signal?.aborted || err?.name === "AbortError");
}

const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function isSafeObjectKey(key) {
  return typeof key === "string" && key.length > 0 && !DANGEROUS_OBJECT_KEYS.has(key);
}

// --- Lightweight Collection & Reading-Progress Primitives (keeps collections-prefs.js lazy on aml.html) ---
export const STATE_ARABIC_LETTER_RE = /[\u0600-\u06FF]/;

export function normalizePositiveIntIds(raw, resolveId = null) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const v of raw) {
    const num = typeof resolveId === "function" ? resolveId(v) : Number(v);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

export function normalizeCollectionsList(raw, legacyBookmarks = [], resolveId = null) {
  const fallbackFav = {
    id: DEFAULT_COLLECTION_ID,
    name: FAVORITES_TAG,
    isDefault: true,
    items: normalizePositiveIntIds(legacyBookmarks, resolveId)
  };
  if (!Array.isArray(raw) || !raw.length) return [fallbackFav];
  const seenIds = new Set();
  const out = [];
  let favCol = null;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
    const id = isDef ? DEFAULT_COLLECTION_ID : (typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `col-${out.length + 1}`);
    if (seenIds.has(id)) continue;
    const name = isDef ? FAVORITES_TAG : (typeof entry.name === "string" ? entry.name.trim().slice(0, 40) : "");
    if (!name) continue;
    seenIds.add(id);
    const col = { id, name, isDefault: isDef, items: normalizePositiveIntIds(entry.items, resolveId) };
    if (isDef) favCol = col;
    else out.push(col);
  }
  if (!favCol) {
    favCol = fallbackFav;
  } else if (Array.isArray(legacyBookmarks) && legacyBookmarks.length) {
    favCol.items = normalizePositiveIntIds([...favCol.items, ...legacyBookmarks], resolveId);
  }
  return [favCol, ...out];
}

function ensureLightCollectionsLoaded() {
  if (Array.isArray(state.collections) && state.collections.length > 0) return state.collections;
  const cols = normalizeCollectionsList(
    readLocalStorageJson(COLLECTIONS_KEY, null),
    readLocalStorageJson(BOOKMARKS_KEY, [])
  );
  state.collections = cols;
  state.bookmarks = [...(cols[0]?.items || [])];
  return state.collections;
}

export function isItemInCollectionsLight(itemId) {
  if (typeof coreHooks.isItemInAnyCollection === "function") return coreHooks.isItemInAnyCollection(itemId);
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  return ensureLightCollectionsLoaded().some(c => Array.isArray(c.items) && c.items.includes(num));
}

export function hasCustomCollectionsLight() {
  if (typeof coreHooks.hasCustomCollections === "function") return coreHooks.hasCustomCollections();
  return ensureLightCollectionsLoaded().some(c => c && !c.isDefault && c.id !== DEFAULT_COLLECTION_ID);
}

export function toggleFavoriteCollectionItem(itemId) {
  const cols = ensureLightCollectionsLoaded();
  const fav = cols.find(c => c.id === DEFAULT_COLLECTION_ID) || cols[0];
  const num = Number(itemId);
  if (!fav || !Number.isInteger(num) || num <= 0) return { ok: false, saved: false };
  const idx = fav.items.indexOf(num);
  let saved = false;
  if (idx >= 0) {
    fav.items.splice(idx, 1);
  } else {
    fav.items.push(num);
    saved = true;
  }
  state.bookmarks = [...fav.items];
  writeLocalStorageJson(COLLECTIONS_KEY, cols);
  writeLocalStorageJson(BOOKMARKS_KEY, state.bookmarks);
  notifyBackupDataChanged();
  return { ok: true, saved, collection: fav };
}

export function getItemReadingTextLengthLight(item) {
  if (!item || typeof item !== "object") return 0;
  const arabic = typeof item.arabic_text === "string" && STATE_ARABIC_LETTER_RE.test(item.arabic_text.trim()) ? item.arabic_text.trim().length : 0;
  const after = typeof item.after_ziyarah === "string" ? item.after_ziyarah.trim().length : 0;
  return arabic + after;
}

export function getSavedReadingProgressLight(itemId) {
  if (typeof coreHooks.getSavedReadingProgress === "function") return coreHooks.getSavedReadingProgress(itemId);
  const idStr = String(Number(itemId));
  if (!idStr || idStr === "NaN") return null;
  const raw = readLocalStorageJson(READING_PROGRESS_KEY, null, { plainObject: true });
  const entry = raw && raw[idStr];
  if (!entry || typeof entry !== "object") return null;
  const ratio = Number(entry.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.03 || ratio > 0.97) return null;
  return { ratio, updatedAt: Number(entry.updatedAt) || 0 };
}

export function buildLocationPayload(loc) {
  if (!loc) return null;
  return {
    lat: Number(loc.lat),
    lng: Number(loc.lng),
    cityAr: loc.cityAr || "",
    countryAr: loc.countryAr || "",
    tz: typeof loc.tz === "string" ? loc.tz.trim() : "",
    source: loc.source || "manual"
  };
}

export function buildUnifiedLocationSettingsRecord(loc, onlineGeocodingEnabled, calc) {
  const out = { version: 1 };
  if (loc) Object.assign(out, loc);
  if (typeof onlineGeocodingEnabled === "boolean") out.onlineGeocodingEnabled = onlineGeocodingEnabled;
  if (calc) {
    const { method, customAngles, highLatitudeRule, madhab, adjustments } = calc;
    Object.assign(out, { method, customAngles, highLatitudeRule, madhab, adjustments });
  }
  return Object.keys(out).length > 1 ? out : null;
}

export function writeUnifiedLocationSettings(partial) {
  if (typeof localStorage === "undefined") return null;
  const next = { version: 1, ...readLocalStorageJson(LOCATION_SETTINGS_KEY, {}, { plainObject: true }), ...partial };
  writeLocalStorageJson(LOCATION_SETTINGS_KEY, next);
  return next;
}

export function normalizeWorshipStationProgress(rec) {
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

export function computeNextStepProgress(prev, stepIndex, checked, totalSteps) {
  const stepSet = new Set(prev.done && !prev.steps.length ? Array.from({ length: totalSteps }, (_, i) => i) : prev.steps);
  if (checked) stepSet.add(stepIndex);
  else stepSet.delete(stepIndex);
  const steps = Array.from(stepSet).filter(n => n >= 0 && n < totalSteps).sort((a, b) => a - b);
  const done = totalSteps > 0 && steps.length >= totalSteps;
  return { done, steps, justCompleted: !prev.done && done, value: (!done && !steps.length) ? null : { done, steps } };
}

export function computeToggleCompleteAllProgress(prev, totalSteps) {
  if (prev.done) return { done: false, steps: [], value: null };
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  return { done: true, steps, value: { done: true, steps } };
}

export function createDebouncedStorageWriter({
  key,
  delayMs = 1200,
  onFlush,
  resetTimerOnSchedule = true,
  flushOnPageHide = false,
  notifyBackup = false
} = {}) {
  let timerId = null;
  let dirty = false;
  let lastWrittenRaw = null;
  const clear = () => { timerId = clearTimer(timerId); };
  const writeRaw = (serialized, { skipStorageReadCheck = true } = {}) => {
    if (serialized === lastWrittenRaw) return false;
    if (!skipStorageReadCheck && safeGetStorageItem(key, { fresh: true }) === serialized) {
      lastWrittenRaw = serialized;
      return false;
    }
    if (safeSetStorageItem(key, serialized)) {
      lastWrittenRaw = serialized;
      if (notifyBackup) notifyBackupDataChanged();
      return true;
    }
    return false;
  };
  const flush = (...args) => {
    clear();
    if (!dirty) return false;
    dirty = false;
    onFlush?.(...args);
    return true;
  };
  const schedule = () => {
    dirty = true;
    if (typeof setTimeout !== "function") {
      flush();
      return;
    }
    if (resetTimerOnSchedule) clear();
    else if (timerId !== null) return;
    timerId = setTimeout(() => {
      timerId = null;
      flush();
    }, delayMs);
  };
  if (flushOnPageHide && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", () => flush());
  }
  return {
    schedule,
    flush,
    clear,
    writeRaw,
    isDirty: () => dirty,
    setDirty: val => { dirty = Boolean(val); },
    getLastWrittenRaw: () => lastWrittenRaw,
    setLastWrittenRaw: raw => { lastWrittenRaw = raw; }
  };
}

export function createCachedCacheOpener(cacheName) {
  let owner = null;
  let promise = null;
  const reset = () => { owner = null; promise = null; };
  const hasApi = () => typeof caches !== "undefined" && Boolean(caches) && typeof caches.open === "function";
  const open = () => {
    const api = typeof caches !== "undefined" ? caches : null;
    if (!api || typeof api.open !== "function") {
      reset();
      return Promise.resolve(null);
    }
    if (owner !== api || !promise) {
      owner = api;
      try {
        const pending = Promise.resolve(api.open(cacheName))
          .then(cache => {
            if (!cache && owner === api && promise === pending) reset();
            return cache || null;
          })
          .catch(() => {
            if (owner === api && promise === pending) reset();
            return null;
          });
        promise = pending;
      } catch {
        reset();
        return Promise.resolve(null);
      }
    }
    return promise;
  };
  return { open, reset, hasApi };
}


