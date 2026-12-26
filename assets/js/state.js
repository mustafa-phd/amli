// Shared state, constants, core DOM/a11y helpers, and hook registries (leaf ES module).
export const coreHooks = Object.create(null);
export const lazyHooks = Object.create(null);
export const sharedRefs = {
  activeCalcHubGuard: null,
  modalRequestToken: 0,
  modalAbortController: null,
};

const HIJRI_CONFIG = {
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

const HIJRI_MONTHS = [
  "محرم","صفر","ربيع الأول","ربيع الثاني",
  "جمادى الأولى","جمادى الآخرة","رجب","شعبان",
  "رمضان","شوال","ذو القعدة","ذو الحجة"
];
const DOW_NAMES = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
const WUDU_STEPS = [
  "النية: استحضار نية الوضوء قربةً إلى الله تعالى.",
  "غسل الوجه: غسل ما بين قصاص الشعر إلى الذقن طولاً، وما دارت عليه الإبهام والوسطى عرضاً من الأعلى إلى الأسفل.",
  "غسل اليد اليمنى: من المرفق إلى أطراف الأصابع مع إدخال المرفق.",
  "غسل اليد اليسرى: من المرفق إلى أطراف الأصابع كذلك.",
  "مسح الرأس: مسح مقدم الرأس ببلل الوضوء الباقي في اليد اليمنى من الأعلى إلى الأسفل.",
  "مسح القدم اليمنى: مسح ظاهر القدم اليمنى من أطراف الأصابع إلى الكعبين ببلل اليد.",
  "مسح القدم اليسرى: مسح ظاهر القدم اليسرى من أطراف الأصابع إلى الكعبين ببلل اليد."
];

const PROGRESS_KEY = "mafatih_progress_v1";
const LEGACY_COMPLETIONS_KEY = "mafatih_completions_v1";
const PROGRESS_MAX_DAYS = 60;
const WORSHIP_HISTORY_KEY = "mafatih_worship_history";
const WORSHIP_HISTORY_MAX_DAYS = 90;
const EXCUSED_PAUSE_ACTIVE_KEY = "mafatih_excused_pause_active";
const LINKED_BACKUP_ACTIVE_KEY = "mafatih_linked_backup_active";
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";
const MAFATIH_CATALOG_IDB_WARM_KEY = "mafatih_catalog_idb_warm_v1";
const MAFATIH_CATALOG_IDB_WARM_HOME_KEY = "mafatih_catalog_idb_warm_home_v1";
const MAFATIH_CATALOG_IDB_WARM_FULL_KEY = "mafatih_catalog_idb_warm_full_v1";
const CANONICAL_SHELF_ORDER = [
  "التعقيبات والأذكار",
  "الأدعية المأثورة",
  "أدعية الحوائج والفرج",
  "المناجاة",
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
const OBLIGATORY_PRAYER_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha"];

function isPlainRecord(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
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

function registerStorageCacheResetListener(fn) {
  if (typeof fn === "function") storageCacheResetListeners.add(fn);
}

function notifyStorageCacheReset(key) {
  for (const fn of storageCacheResetListeners) {
    try { fn(key); } catch {}
  }
}

function invalidateStorageCacheKey(key) {
  if (key === null || key === undefined) {
    clearStorageCache();
    return;
  }
  const k = String(key);
  storageRawCache.delete(k);
  storageJsonCache.delete(k);
  notifyStorageCacheReset(k);
}

function clearStorageCache() {
  storageRawCache.clear();
  storageJsonCache.clear();
  notifyStorageCacheReset(null);
}

function safeGetStorageItem(key, { fresh = false } = {}) {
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

function isLinkedBackupActiveCached() {
  return safeGetStorageItem(LINKED_BACKUP_ACTIVE_KEY) === "1";
}

function safeSetStorageItem(key, value) {
  const storage = getStorageOwner();
  if (!storage) return false;
  const k = String(key);
  const str = String(value);
  try {
    storage.setItem(k, str);
    storageRawCache.set(k, str);
    const cachedJson = storageJsonCache.get(k);
    if (cachedJson && cachedJson.raw !== str) {
      storageJsonCache.delete(k);
    }
    notifyStorageCacheReset(k);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveStorageItem(key) {
  const storage = getStorageOwner();
  if (!storage) return false;
  const k = String(key);
  try {
    storage.removeItem(k);
    storageRawCache.set(k, null);
    storageJsonCache.delete(k);
    notifyStorageCacheReset(k);
    return true;
  } catch {
    return false;
  }
}

const ISO_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function getFastingDayRuling(dateKeyOrObj) {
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
function getFastingDayInfo({ month, day, dow = null, daysInMonth = 30 } = {}) {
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

function notifyBackupDataChanged() {
  try {
    if (typeof lazyHooks.scheduleLinkedBackupAutoSync === "function") {
      lazyHooks.scheduleLinkedBackupAutoSync();
      return;
    }
    const hasActiveFlag = state.linkedBackupHandle || isLinkedBackupActiveCached();
    if (hasActiveFlag) coreHooks.scheduleLinkedBackupAutoSync?.();
  } catch {}
}

function readExcusedPauseActive() {
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY, { fresh: true });
  return raw === "1" || raw === "true";
}

function isExcusedPauseActiveCached() {
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  return raw === "1" || raw === "true";
}

const QADA_LEDGER_KEY = "mafatih_qada_ledger";
const THEME_KEY = "mafatih_theme";
const CONTRAST_KEY = "mafatih_contrast";
const CALC_SETTINGS_KEY = "mafatih_calc_settings";
const LEGACY_COORDS_KEY = "mafatih_coords";
const LEGACY_COORDS_SOURCE_KEY = "mafatih_coords_source";
const SHURUQ_TOGGLE_KEY = "mafatih_shuruq";
const ASR_FADILA_TOGGLE_KEY = "mafatih_asr_fadila";
const ISHA_OPT_TOGGLE_KEY = "mafatih_isha_opt";

const TASBIH_STATE_KEY = "mafatih_tasbih_state";
const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
const HIJRI_OFFSET_MIN = -36500;
const HIJRI_OFFSET_MAX = 36500;
const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";
const READER_PREFS_KEY = "mafatih_reader_prefs";
const BOOKMARKS_KEY = "mafatih_bookmarks";
const COLLECTIONS_KEY = "mafatih_collections";
const READING_PROGRESS_KEY = "mafatih_reading_progress";
const FIRED_ALERTS_KEY = "mafatih_fired_alerts_v1";
const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";

const DAY_MS = 86400000;
const MAX_TIMEOUT_MS = 2147483647;
const SHELF_FILTER_KEY = "__anytime_shelf__";
const AR_DAY_FORMS = Object.freeze({
  oblique: Object.freeze({ one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" }),
  nominative: Object.freeze({ one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً", other: "يوم" })
});
const AR_DEED_FORMS = Object.freeze({
  oblique: Object.freeze({ one: "عمل واحد", two: "عملين", few: "أعمال", many: "عملاً", other: "عمل" }),
  nominative: Object.freeze({ one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" })
});
const AR_REMAINING_FORMS = Object.freeze({ one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" });

function formatFilteredDeedsStatus(count, { query = "", remainingOnly = false, scopeLabel = "" } = {}) {
  const countLabel = formatArCount(count, AR_DEED_FORMS.nominative);
  if (query) return `تم العثور على ${countLabel} مطابقة للبحث`;
  const suffix = scopeLabel ? ` ${scopeLabel}` : "";
  return remainingOnly ? `يُعرض ${countLabel} متبقٍ${suffix}` : `يُعرض ${countLabel}${suffix}`;
}

function createLazyModuleLoader(importer, options = {}) {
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

function isViewportMinWidth(minPx = 1024) {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(min-width: ${minPx}px)`).matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= minPx;
}

const isDesktopViewport = () => isViewportMinWidth(1024);

function cancelRaf(id) {
  if (id != null && typeof cancelAnimationFrame === "function") {
    try { cancelAnimationFrame(id); } catch {}
  }
  return null;
}

function clearTimer(id) {
  if (id != null && typeof clearTimeout === "function") {
    try { clearTimeout(id); } catch {}
  }
  return null;
}

const ALERT_CATCHUP_MS = 5 * 60 * 1000;
const OBLIGATORY_ALERT_SOUND_KEYS = Object.freeze(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
const LOCKED_OBLIGATORY_ALERT_KEYS = Object.freeze(["fajr", "dhuhr", "maghrib"]);
const ALERT_PREFS_DEFAULTS_VERSION = 4;
const DEFAULT_ALERT_PREFS = Object.freeze({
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
  midnight: false,
  nightPrayer: false,
  extraStations: true,
  hijriOccasions: true,
  preAlertMinutes: 0,
  soundMode: "adhan_najaf",
  stationSoundModes: Object.freeze({}),
  userMutedAlerts: Object.freeze({})
});
const VALID_PRE_ALERT_MINUTES = new Set([0, 5, 10, 15]);
const VALID_ALERT_SOUND_MODES = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);

function normalizeStationSoundModes(raw) {
  const out = {};
  if (!isPlainRecord(raw)) return out;
  for (const key of OBLIGATORY_ALERT_SOUND_KEYS) {
    const val = raw[key];
    if (typeof val === "string" && VALID_ALERT_SOUND_MODES.has(val)) {
      out[key] = val;
    }
  }
  return out;
}

const ALERT_BOOL_KEYS = ["enabled", "fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar", "midnight", "nightPrayer", "extraStations", "hijriOccasions"];
const AUTO_SYNC_ALERT_KEYS = Object.freeze(["shuruq", "asr", "isha", "nightPrayer", "extraStations", "hijriOccasions"]);

function normalizeUserMutedAlerts(raw) {
  const out = {};
  if (!isPlainRecord(raw)) return out;
  for (const key of AUTO_SYNC_ALERT_KEYS) {
    if (raw[key] === true) out[key] = true;
  }
  return out;
}

function normalizeAlertPrefs(raw) {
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
  out.userMutedAlerts = normalizeUserMutedAlerts(src.userMutedAlerts);
  return out;
}

function readPersistedWorshipToggle(storageKey) {
  return safeGetStorageItem(storageKey) === "1";
}

function migrateLegacyAlertPrefs(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const base = normalizeAlertPrefs(src);
  const canAutoEnable = base.enabled !== false;
  const muted = base.userMutedAlerts;
  if (rawVer === 2 || rawVer === 3) {
    return normalizeAlertPrefs({
      ...base,
      defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
      ...(rawVer === 2 ? { imsak: true } : {}),
      extraStations: muted.extraStations ? false : (canAutoEnable ? true : base.extraStations),
      hijriOccasions: muted.hijriOccasions ? false : (canAutoEnable ? true : base.hijriOccasions)
    });
  }
  const homeShuruq = readPersistedWorshipToggle(SHURUQ_TOGGLE_KEY);
  const homeAsr = readPersistedWorshipToggle(ASR_FADILA_TOGGLE_KEY);
  const homeIsha = readPersistedWorshipToggle(ISHA_OPT_TOGGLE_KEY);
  const homeTimers = loadTimerFilters();
  return normalizeAlertPrefs({
    ...base,
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
    imsak: true,
    midnight: false,
    shuruq: Boolean(canAutoEnable && homeShuruq && !muted.shuruq),
    asr: Boolean(canAutoEnable && homeAsr && !muted.asr),
    isha: Boolean(canAutoEnable && homeIsha && !muted.isha),
    extraStations: Boolean(canAutoEnable && !muted.extraStations),
    hijriOccasions: Boolean(canAutoEnable && !muted.hijriOccasions),
    nightPrayer: Boolean(canAutoEnable && (homeTimers.nightPrayer || homeTimers.nawafil) && !muted.nightPrayer)
  });
}

function loadAlertPrefs({ persistMigration = true } = {}) {
  const raw = readLocalStorageJson(ALERT_PREFS_KEY, null, { plainObject: true });
  if (!raw) return normalizeAlertPrefs(null);
  const rawVer = Number(raw.defaultsVersion);
  if (!Number.isInteger(rawVer) || rawVer < ALERT_PREFS_DEFAULTS_VERSION) {
    const migrated = migrateLegacyAlertPrefs(raw);
    if (persistMigration) writeLocalStorageJson(ALERT_PREFS_KEY, migrated);
    return migrated;
  }
  return normalizeAlertPrefs(raw);
}

function setAutoSyncedOptionalAlerts(alertKeys, enable) {
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const curAlerts = normalizeAlertPrefs(state.alertPrefs);
  if (enable && curAlerts.enabled !== true) return false;
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !AUTO_SYNC_ALERT_KEYS.includes(key)) continue;
    if (enable && curAlerts.userMutedAlerts[key] === true) continue;
    if (Boolean(next[key]) !== enable) {
      next[key] = enable;
      changed = true;
    }
  }
  if (!changed) return false;
  const normalized = normalizeAlertPrefs({ ...next, defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION });
  writeLocalStorageJson(ALERT_PREFS_KEY, normalized);
  notifyBackupDataChanged();
  state.alertPrefs = normalized;
  lazyHooks.syncAlertPrefsUI?.();
  return true;
}

function autoEnableAlertsForOptionalOptions(alertKeys) {
  return setAutoSyncedOptionalAlerts(alertKeys, true);
}

function autoDisableAlertsForOptionalOptions(alertKeys) {
  return setAutoSyncedOptionalAlerts(alertKeys, false);
}
const DEFAULT_COLLECTION_ID = "favorites";
const READER_FONT_MIN = 14;
const READER_FONT_MAX = 30;
const READER_FONT_DEFAULT = 17;
const READER_FONT_STEP = 1;
const READER_LINE_HEIGHTS = [1.8, 2.15, 2.5];
const READER_LINE_HEIGHT_DEFAULT = 2.15;
const READER_KEEP_AWAKE_DEFAULT = true;
const READER_AUTO_SCROLL_SPEEDS = [16, 28, 44, 64, 90];
const READER_AUTO_SCROLL_SPEED_DEFAULT = 28;
const READING_PROGRESS_MIN_CHARS = 1000;
const READING_PROGRESS_MAX_ITEMS = 50;
const READING_PROGRESS_DEBOUNCE_MS = 450;
const FAVORITES_TAG = "المفضلة";

const UNSET_LOCATION = Object.freeze({
  lat: null,
  lng: null,
  cityAr: "",
  countryAr: "",
  tz: "",
  source: "unset"
});
const LOCATION_STORAGE_KEY = "mafatih_location";
const LOCATION_SETTINGS_KEY = "mafatih_location_settings";
const VALID_LOCATION_SOURCES = new Set(["unset", "catalog", "nominatim", "gps", "ip", "manual"]);
const IP_GEOLOCATION_ENDPOINT = "https://get.geojs.io/v1/ip/geo.json";
const IP_GEOLOCATION_TIMEOUT_MS = 4000;
const IP_GEOLOCATION_NEAREST_KM = 120;

function readLocalStorageJson(key, fallback = null, { plainObject = false, fresh = false } = {}) {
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

function writeLocalStorageJson(key, value) {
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

function isValidCoords(lat, lng) {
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

function hasResolvedLocation(loc = state.location, coords = state.coords) {
  if (loc && (loc.source === "unset" || loc.source === "default")) return false;
  if (loc && isValidCoords(loc.lat, loc.lng)) return true;
  return Boolean(coords && isValidCoords(coords.lat, coords.lng));
}

function parseSavedLocationRecord(parsed, fallbackSource) {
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

function readSavedLocationRecord({ migrateLegacy = false } = {}) {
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

function readSavedLocation() {
  return readSavedLocationRecord({ migrateLegacy: true }) || { ...UNSET_LOCATION, needsMigration: false };
}

function hydrateSavedLocationState(loc = readSavedLocation(), { unresolvedStatus = "failed" } = {}) {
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
const TIMER_FILTERS_STORAGE_KEY = "mafatih_timer_filters_v1";

function normalizeTimerFilters(raw) {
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

function loadTimerFilters() {
  return normalizeTimerFilters(readLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, null));
}

const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: SHURUQ_TOGGLE_KEY, alertKey: "shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: ASR_FADILA_TOGGLE_KEY, alertKey: "asr" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: ISHA_OPT_TOGGLE_KEY, alertKey: "isha" }
];

function createDefaultTasbihState() {
  return {
    presetId: "custom",
    stage: 0,
    count: 0,
    completed: false,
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

function getDedicatedTasbihPresetId(item) {
  if (!item || item.id == null) return null;
  const numId = Number(item.id);
  return Object.hasOwn(DEDICATED_TASBIH_DEED_PRESET_MAP, numId)
    ? DEDICATED_TASBIH_DEED_PRESET_MAP[numId]
    : null;
}

const state = {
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
  alertPrefs: loadAlertPrefs(),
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

const SVG_SPRITE_HREF = "./assets/icons/sprite.svg?v=118";
const $ = (s, r = typeof document !== "undefined" ? document : null) => (r ? r.querySelector(s) : null);
function setTextIfChanged(node, text) {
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
function el(tag, attrs, ...children) {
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
const ic = (name, cls = "") => `<svg class="ms${cls ? " " + cls : ""}" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-${name}"/></svg>`;
function setSvgIcon(svgEl, name) {
  if (!svgEl) return;
  const useEl = svgEl.querySelector("use");
  if (useEl) useEl.setAttribute("href", `${SVG_SPRITE_HREF}#ic-${name}`);
}

function announceStatus(text, options = {}) {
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

function formatArCount(count, forms = {}) {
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

function normAr(s) {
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
  return out;
}

const itemNormFieldCache = new WeakMap();

function getOrComputeItemNormField(it, cacheProp, rawProp) {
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

const FIRST_INTERACT_EVENTS = ["pointerdown", "keydown", "click"];
const interactedDocuments = new WeakSet();

function hasUserActivated() {
  if (typeof document !== "undefined" && document !== null && interactedDocuments.has(document)) {
    return true;
  }
  try {
    return Boolean(
      typeof navigator !== "undefined" &&
      navigator &&
      navigator.userActivation &&
      navigator.userActivation.hasBeenActive
    );
  } catch {
    return false;
  }
}

function onFirstUserInteraction(callback, options = {}) {
  if (typeof callback !== "function") return () => {};
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return () => {};
  }
  const doc = document;
  const includeVisibilityHidden = Boolean(options && options.includeVisibilityHidden);
  let fired = false;

  const cleanup = () => {
    for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
      try { doc.removeEventListener(FIRST_INTERACT_EVENTS[i], onInteract, true); } catch {}
    }
    if (includeVisibilityHidden) {
      try { doc.removeEventListener("visibilitychange", onVisChange, true); } catch {}
    }
  };

  const trigger = ev => {
    if (fired) return;
    fired = true;
    cleanup();
    callback(ev);
  };

  const onInteract = ev => {
    try { interactedDocuments.add(doc); } catch {}
    trigger(ev);
  };

  const onVisChange = ev => {
    if (doc.visibilityState === "hidden") {
      trigger(ev);
    }
  };

  for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
    try { doc.addEventListener(FIRST_INTERACT_EVENTS[i], onInteract, { capture: true, passive: true, once: true }); } catch {}
  }
  if (includeVisibilityHidden) {
    try { doc.addEventListener("visibilitychange", onVisChange, { capture: true, passive: true }); } catch {}
  }
  return cleanup;
}

function normalizeUiDigits(text) {
  if (text == null) return "";
  return String(text).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, ch => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
}

function isolateLtr(text) {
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

function isIosDevice(uaOverride) {
  const { nav, ua } = resolveUserAgent(uaOverride);
  if (!ua) return false;
  return /iPhone|iPad|iPod/i.test(ua)
    || Boolean(/Macintosh/i.test(ua) && nav && Number(nav.maxTouchPoints) > 1);
}

function isIosSafariBrowser(uaOverride) {
  const { ua } = resolveUserAgent(uaOverride);
  if (!ua) return false;
  return Boolean(isIosDevice(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua));
}

const DETAIL_CHUNK_STEP = 50;

function indexSourcesCatalog(catalog) {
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

export {
  HIJRI_CONFIG,
  HIJRI_MONTHS,
  DOW_NAMES,
  WUDU_STEPS,
  PROGRESS_KEY,
  PROGRESS_MAX_DAYS,
  LEGACY_COMPLETIONS_KEY,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  THEME_KEY,
  CONTRAST_KEY,
  CALC_SETTINGS_KEY,
  LEGACY_COORDS_KEY,
  LEGACY_COORDS_SOURCE_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  TASBIH_STATE_KEY,
  HIJRI_OFFSET_KEY,
  LEGACY_HIJRI_OVERRIDE_KEY,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  FIRED_ALERTS_KEY,
  ALERT_PREFS_KEY,
  DAY_MS,
  MAX_TIMEOUT_MS,
  SHELF_FILTER_KEY,
  AR_DAY_FORMS,
  AR_DEED_FORMS,
  AR_REMAINING_FORMS,
  formatFilteredDeedsStatus,
  createLazyModuleLoader,
  isViewportMinWidth,
  isDesktopViewport,
  cancelRaf,
  clearTimer,
  ALERT_CATCHUP_MS,
  ALERT_PREFS_DEFAULTS_VERSION,
  LOCKED_OBLIGATORY_ALERT_KEYS,
  AUTO_SYNC_ALERT_KEYS,
  normalizeAlertPrefs,
  loadAlertPrefs,
  autoEnableAlertsForOptionalOptions,
  autoDisableAlertsForOptionalOptions,
  EXCUSED_PAUSE_ACTIVE_KEY,
  LINKED_BACKUP_ACTIVE_KEY,
  isLinkedBackupActiveCached,
  invalidateStorageCacheKey,
  clearStorageCache,
  MAFATIH_MANIFEST_HASHES_KEY,
  MAFATIH_CATALOG_IDB_WARM_KEY,
  MAFATIH_CATALOG_IDB_WARM_HOME_KEY,
  MAFATIH_CATALOG_IDB_WARM_FULL_KEY,
  CANONICAL_SHELF_ORDER,
  getFastingDayRuling,
  getFastingDayInfo,
  notifyBackupDataChanged,
  readExcusedPauseActive,
  isExcusedPauseActiveCached,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
  READER_LINE_HEIGHTS,
  READER_LINE_HEIGHT_DEFAULT,
  READER_KEEP_AWAKE_DEFAULT,
  READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  READING_PROGRESS_DEBOUNCE_MS,
  FAVORITES_TAG,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  IP_GEOLOCATION_ENDPOINT,
  IP_GEOLOCATION_TIMEOUT_MS,
  IP_GEOLOCATION_NEAREST_KM,
  VALID_LOCATION_SOURCES,
  readLocalStorageJson,
  isValidCoords,
  hasResolvedLocation,
  parseSavedLocationRecord,
  readSavedLocationRecord,
  readSavedLocation,
  hydrateSavedLocationState,
  WORSHIP_TOGGLES,
  TIMER_FILTERS_STORAGE_KEY,
  normalizeTimerFilters,
  loadTimerFilters,
  state,
  SVG_SPRITE_HREF,
  $,
  el,
  setTextIfChanged,
  ic,
  setSvgIcon,
  announceStatus,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  writeLocalStorageJson,
  DETAIL_CHUNK_STEP,
  formatArCount,
  normAr,
  getOrComputeItemNormField,
  hasUserActivated,
  onFirstUserInteraction,
  normalizeUiDigits,
  isolateLtr,
  isIosDevice,
  isIosSafariBrowser,
  indexSourcesCatalog,
  BOTTOM_NAV_DOCK_MAX_WIDTH,
  getNowMs,
  getComputedStyleSafe,
  isElementRendered,
  isBottomNavDocked,
  isNodeInsideContainer,
  isElementHiddenOrDisabled
};

// --- Civil-date timezone & prayer calculation settings utilities ---
/**
 * Zero-dependency client-side civil-date timezone utility module.
 * Uses native Intl.DateTimeFormat (formatToParts) with per-IANA-timezone
 * formatter caching and pure UTC civil-date arithmetic.
 */

const DATE_PARTS_CACHE = new Map();
const DATETIME_PARTS_CACHE = new Map();
const VALID_TZ_CACHE = new Map();
const CIVIL_DATE_MINUTE_CACHE = new Map();
const CIVIL_DATE_CACHE_MAX = 64;
let localDatePartsFmt = null;
let localDateTimePartsFmt = null;
// Precomputed IANA timezone offset/DST rule table (2024-2035 inclusive) for zero-Intl hot paths
const TZ_WIN_START_MS = 1704067200000;
const TZ_WIN_END_MS = 2082758400000;
const TZ_PREFIXES = ["Africa/", "America/", "Antarctica/", "Arctic/", "Asia/", "Atlantic/", "Australia/", "Europe/", "Indian/", "Pacific/"];
const TZ_RULE_TABLE = [[0,"0/Abidjan,0/Accra,0/Bamako,0/Banjul,0/Bissau,0/Conakry,0/Dakar,0/Freetown,0/Lome,0/Monrovia,0/Nouakchott,0/Ouagadougou,0/Sao_Tome,1/Danmarkshavn,5/Reykjavik,5/St_Helena"],[180,"0/Addis_Ababa,0/Asmara,0/Asmera,0/Dar_es_Salaam,0/Djibouti,0/Kampala,0/Mogadishu,0/Nairobi,2/Syowa,4/Aden,4/Amman,4/Baghdad,4/Bahrain,4/Damascus,4/Kuwait,4/Qatar,4/Riyadh,7/Istanbul,7/Kirov,7/Minsk,7/Moscow,7/Simferopol,7/Volgograd,8/Antananarivo,8/Comoro,8/Mayotte"],[60,"0/Algiers,0/Bangui,0/Brazzaville,0/Douala,0/Kinshasa,0/Lagos,0/Libreville,0/Luanda,0/Malabo,0/Ndjamena,0/Niamey,0/Porto-Novo,0/Tunis"],[120,"0/Blantyre,0/Bujumbura,0/Gaborone,0/Harare,0/Johannesburg,0/Juba,0/Khartoum,0/Kigali,0/Lubumbashi,0/Lusaka,0/Maputo,0/Maseru,0/Mbabane,0/Tripoli,0/Windhoek,7/Kaliningrad"],["3c;3kso:50,5tyc:3c,5eho:50,5tyc:3c,5eho:50,5tyc:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5tyc:3c,5eho:50,5tyc:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c","0/Cairo"],["1o;24rc:0,12w0:1o,9q00:0,1ao0:1o,9q00:0,12w0:1o,5m6c:0","0/Casablanca,0/El_Aaiun"],["1o;2s1o:3c,6hc0:1o,4r40:3c,6hc0:1o,4r40:3c,6hc0:1o,4r40:3c,6p40:1o,4jc0:3c,6p40:1o,4jc0:3c,6p40:1o,4r40:3c,6hc0:1o,4r40:3c,6hc0:1o,4r40:3c,6p40:1o,4jc0:3c,6p40:1o,4jc0:3c,6p40:1o,4jc0:3c,6p40:1o","0/Ceuta,3/Longyearbyen,7/Amsterdam,7/Andorra,7/Belgrade,7/Berlin,7/Bratislava,7/Brussels,7/Budapest,7/Busingen,7/Copenhagen,7/Gibraltar,7/Ljubljana,7/Luxembourg,7/Madrid,7/Malta,7/Monaco,7/Oslo,7/Paris,7/Podgorica,7/Prague,7/Rome,7/San_Marino,7/Sarajevo,7/Skopje,7/Stockholm,7/Tirane,7/Vaduz,7/Vatican,7/Vienna,7/Warsaw,7/Zagreb,7/Zurich"],["-go;2580:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,43to:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,43to:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go","1/Adak"],["-f0;256c:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,43to:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,43to:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0","1/Anchorage,1/Juneau,1/Metlakatla,1/Nome,1/Sitka,1/Yakutat"],[-240,"1/Anguilla,1/Antigua,1/Aruba,1/Barbados,1/Blanc-Sablon,1/Boa_Vista,1/Campo_Grande,1/Caracas,1/Cuiaba,1/Curacao,1/Dominica,1/Grenada,1/Guadeloupe,1/Guyana,1/Kralendijk,1/La_Paz,1/Lower_Princes,1/Manaus,1/Marigot,1/Martinique,1/Montserrat,1/Port_of_Spain,1/Porto_Velho,1/Puerto_Rico,1/Santo_Domingo,1/St_Barthelemy,1/St_Kitts,1/St_Lucia,1/St_Thomas,1/St_Vincent,1/Tortola"],[-180,"1/Araguaina,1/Argentina/Buenos_Aires,1/Argentina/Catamarca,1/Argentina/Cordoba,1/Argentina/Jujuy,1/Argentina/La_Rioja,1/Argentina/Mendoza,1/Argentina/Rio_Gallegos,1/Argentina/Salta,1/Argentina/San_Juan,1/Argentina/San_Luis,1/Argentina/Tucuman,1/Argentina/Ushuaia,1/Bahia,1/Belem,1/Buenos_Aires,1/Catamarca,1/Cayenne,1/Cordoba,1/Fortaleza,1/Jujuy,1/Maceio,1/Mendoza,1/Montevideo,1/Paramaribo,1/Punta_Arenas,1/Recife,1/Santarem,1/Sao_Paulo,2/Palmer,2/Rothera,5/Stanley"],["-50;2kd0:-6o,61to:-50","1/Asuncion"],[-360,"1/Bahia_Banderas,1/Belize,1/Chihuahua,1/Costa_Rica,1/El_Salvador,1/Guatemala,1/Managua,1/Merida,1/Mexico_City,1/Monterrey,1/Regina,1/Swift_Current,1/Tegucigalpa,9/Galapagos"],[-300,"1/Bogota,1/Cancun,1/Cayman,1/Coral_Harbour,1/Eirunepe,1/Guayaquil,1/Jamaica,1/Lima,1/Panama,1/Rio_Branco"],["-bo;2530:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,43to:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,43to:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo","1/Boise,1/Cambridge_Bay,1/Ciudad_Juarez,1/Denver"],["-a0;251c:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,43to:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,43to:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0","1/Chicago,1/Indiana/Knox,1/Indiana/Tell_City,1/Matamoros,1/Menominee,1/North_Dakota/Beulah,1/North_Dakota/Center,1/North_Dakota/New_Salem,1/Ojinaga,1/Rankin_Inlet,1/Resolute"],["-50;2zx0:-6o,4r5o:-50","1/Coyhaique"],[-420,"1/Creston,1/Dawson,1/Dawson_Creek,1/Fort_Nelson,1/Hermosillo,1/Mazatlan,1/Phoenix,1/Whitehorse"],["-8c;24zo:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,43to:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,43to:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c","1/Detroit,1/Grand_Turk,1/Indiana/Indianapolis,1/Indiana/Marengo,1/Indiana/Petersburg,1/Indiana/Vevay,1/Indiana/Vincennes,1/Indiana/Winamac,1/Indianapolis,1/Iqaluit,1/Kentucky/Louisville,1/Kentucky/Monticello,1/Louisville,1/Nassau,1/New_York,1/Port-au-Prince,1/Toronto"],["-bo;2530:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0","1/Edmonton,1/Inuvik"],["-6o;24y0:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,43to:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,43to:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o","1/Glace_Bay,1/Goose_Bay,1/Halifax,1/Moncton,1/Thule,5/Bermuda"],["-3c;2s1o:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c","1/Godthab,1/Nuuk"],["-8c;24wc:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,43s0:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,43s0:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c","1/Havana"],["-dc;254o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,43to:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,43to:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc","1/Los_Angeles,1/Tijuana"],["-50;24wc:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,43to:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,43to:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50","1/Miquelon"],[-120,"1/Noronha,5/South_Georgia"],["-50;2zx0:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6p2c:-6o,4jdo:-50,6p2c:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6p2c:-6o,4jdo:-50","1/Santiago"],["-1o;99do:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c","1/Scoresbysund"],["-5u;24x6:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,43to:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,43to:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u","1/St_Johns"],["-dc;254o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo","1/Vancouver"],["-a0;251c:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c","1/Winnipeg"],[480,"2/Casey,4/Brunei,4/Hong_Kong,4/Irkutsk,4/Kuala_Lumpur,4/Kuching,4/Macau,4/Makassar,4/Manila,4/Shanghai,4/Singapore,4/Taipei,4/Ulaanbaatar,6/Perth"],[420,"2/Davis,4/Bangkok,4/Barnaul,4/Ho_Chi_Minh,4/Hovd,4/Jakarta,4/Krasnoyarsk,4/Novokuznetsk,4/Novosibirsk,4/Phnom_Penh,4/Pontianak,4/Saigon,4/Tomsk,4/Vientiane,8/Christmas"],[600,"2/DumontDUrville,4/Ust-Nera,4/Vladivostok,6/Brisbane,6/Lindeman,9/Chuuk,9/Guam,9/Port_Moresby,9/Saipan,9/Truk"],["ic;2zeo:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5u00:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5u00:ic","2/Macquarie,6/Hobart,6/Melbourne,6/Sydney"],[300,"2/Mawson,2/Vostok,4/Aqtau,4/Aqtobe,4/Ashgabat,4/Atyrau,4/Dushanbe,4/Karachi,4/Oral,4/Qyzylorda,4/Samarkand,4/Tashkent,4/Yekaterinburg,8/Kerguelen,8/Maldives"],["lo;2zbc:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5m80:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5m80:lo","2/McMurdo,9/Auckland"],["0;2s1o:3c,6hc0:0,4r40:3c,6hc0:0,4r40:3c,6hc0:0,4r40:3c,6p40:0,4jc0:3c,6p40:0,4jc0:3c,6p40:0,4r40:3c,6hc0:0,4r40:3c,6hc0:0,4r40:3c,6p40:0,4jc0:3c,6p40:0,4jc0:3c,6p40:0,4jc0:3c,6p40:0","2/Troll"],["a0;1ue0:8c","4/Almaty,4/Qostanay"],[720,"4/Anadyr,4/Kamchatka,9/Fiji,9/Funafuti,9/Kwajalein,9/Majuro,9/Nauru,9/Tarawa,9/Wake,9/Wallis"],[240,"4/Baku,4/Dubai,4/Muscat,4/Tbilisi,4/Yerevan,7/Astrakhan,7/Samara,7/Saratov,7/Ulyanovsk,8/Mahe,8/Mauritius,8/Reunion"],["3c;2rwo:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4r5o:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c","4/Beirut"],[360,"4/Bishkek,4/Dhaka,4/Omsk,4/Thimphu,4/Urumqi,8/Chagos"],[330,"4/Calcutta,4/Colombo,4/Kolkata"],[540,"4/Chita,4/Dili,4/Jayapura,4/Khandyga,4/Pyongyang,4/Seoul,4/Tokyo,4/Yakutsk,9/Palau"],["3c;2s1o:50,6hc0:3c,4r40:50,6hc0:3c,4r40:50,6hc0:3c,4r40:50,6p40:3c,4jc0:50,6p40:3c,4jc0:50,6p40:3c,4r40:50,6hc0:3c,4r40:50,6hc0:3c,4r40:50,6p40:3c,4jc0:50,6p40:3c,4jc0:50,6p40:3c,4jc0:50,6p40:3c","4/Famagusta,4/Nicosia,7/Athens,7/Bucharest,7/Chisinau,7/Helsinki,7/Kiev,7/Kyiv,7/Mariehamn,7/Riga,7/Sofia,7/Tallinn,7/Vilnius"],["3c;3e80:50,5tyc:3c,56po:50,61qc:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4r5o:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c","4/Gaza,4/Hebron"],["3c;2ps0:50,6jic:3c,4oxo:50,6jic:3c,4oxo:50,6jic:3c,4oxo:50,6rac:3c,4h5o:50,6rac:3c,4h5o:50,6rac:3c,4oxo:50,6jic:3c,4oxo:50,6jic:3c,4oxo:50,6rac:3c,4h5o:50,6rac:3c,4h5o:50,6rac:3c,4h5o:50,6rac:3c","4/Jerusalem"],[270,"4/Kabul"],[345,"4/Kathmandu,4/Katmandu"],[660,"4/Magadan,4/Sakhalin,4/Srednekolymsk,9/Bougainville,9/Efate,9/Guadalcanal,9/Kosrae,9/Noumea,9/Pohnpei,9/Ponape"],[390,"4/Rangoon,4/Yangon,8/Cocos"],[210,"4/Tehran"],["-1o;2s1o:0,6hc0:-1o,4r40:0,6hc0:-1o,4r40:0,6hc0:-1o,4r40:0,6p40:-1o,4jc0:0,6p40:-1o,4jc0:0,6p40:-1o,4r40:0,6hc0:-1o,4r40:0,6hc0:-1o,4r40:0,6p40:-1o,4jc0:0,6p40:-1o,4jc0:0,6p40:-1o,4jc0:0,6p40:-1o","5/Azores"],["0;2s1o:1o,6hc0:0,4r40:1o,6hc0:0,4r40:1o,6hc0:0,4r40:1o,6p40:0,4jc0:1o,6p40:0,4jc0:1o,6p40:0,4r40:1o,6hc0:0,4r40:1o,6hc0:0,4r40:1o,6p40:0,4jc0:1o,6p40:0,4jc0:1o,6p40:0,4jc0:1o,6p40:0","5/Canary,5/Faeroe,5/Faroe,5/Madeira,7/Dublin,7/Guernsey,7/Isle_of_Man,7/Jersey,7/Lisbon,7/London"],[-60,"5/Cape_Verde"],["hi;2zfi:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5u00:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5u00:hi","6/Adelaide,6/Broken_Hill"],[570,"6/Darwin"],[525,"6/Eucla"],["ic;2zd0:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5u0u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5u0u:ic","6/Lord_Howe"],[780,"9/Apia,9/Enderbury,9/Fakaofo,9/Tongatapu"],["mx;2zbc:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5m80:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5m80:mx","9/Chatham"],["-8c;2zx0:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6p2c:-a0,4jdo:-8c,6p2c:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6p2c:-a0,4jdo:-8c","9/Easter"],[-540,"9/Gambier"],[-600,"9/Honolulu,9/Rarotonga,9/Tahiti"],[840,"9/Kiritimati"],[-570,"9/Marquesas"],[-660,"9/Midway,9/Niue,9/Pago_Pago"],["k0;2zd0:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5u00:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5u00:k0","9/Norfolk"],[-480,"9/Pitcairn"]];
let _tzRuleMap = null;
let _supportedTzSet = null;

function parseFixedOffsetTz(tz) {
  if (tz === "UTC" || tz === "GMT" || tz === "Etc/UTC" || tz === "Etc/GMT" || tz === "Etc/GMT0" || tz === "Etc/GMT+0" || tz === "Etc/GMT-0") return 0;
  if (tz.startsWith("Etc/GMT")) {
    const m = /^Etc\/GMT([+-])(\d{1,2})$/.exec(tz);
    if (m) {
      const n = Number(m[2]);
      if (m[1] === "+" && n >= 1 && n <= 12) return -n * 60;
      if (m[1] === "-" && n >= 1 && n <= 14) return n * 60;
    }
  }
  return null;
}

function getTzRuleMap() {
  if (_tzRuleMap) return _tzRuleMap;
  const map = new Map();
  for (let i = 0; i < TZ_RULE_TABLE.length; i++) {
    const [rule, zonesCsv] = TZ_RULE_TABLE[i];
    const parts = zonesCsv.split(",");
    for (let j = 0; j < parts.length; j++) {
      const item = parts[j];
      const name = item.length > 2 && item[1] === "/" && item[0] >= "0" && item[0] <= "9"
        ? TZ_PREFIXES[Number(item[0])] + item.slice(2)
        : item;
      map.set(name, rule);
    }
  }
  _tzRuleMap = map;
  return map;
}

function decodeTzRule(raw) {
  const semi = raw.indexOf(";");
  const out = [Number.parseInt(raw.slice(0, semi), 36)];
  const segs = raw.slice(semi + 1).split(",");
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const colon = segs[i].indexOf(":");
    acc += Number.parseInt(segs[i].slice(0, colon), 36);
    out.push(acc, Number.parseInt(segs[i].slice(colon + 1), 36));
  }
  return out;
}

function getTzOffsetMinutes(utcMs, tz) {
  const fixed = parseFixedOffsetTz(tz);
  if (fixed !== null) return fixed;
  if (utcMs < TZ_WIN_START_MS || utcMs >= TZ_WIN_END_MS) return null;
  const map = getTzRuleMap();
  let rule = map.get(tz);
  if (rule === undefined) return null;
  if (typeof rule === "number") return rule;
  if (typeof rule === "string") {
    rule = decodeTzRule(rule);
    map.set(tz, rule);
  }
  const relMin = Math.floor((utcMs - TZ_WIN_START_MS) / 60000);
  let off = rule[0];
  for (let i = 1; i < rule.length; i += 2) {
    if (relMin >= rule[i]) off = rule[i + 1];
    else break;
  }
  return off;
}

export function isValidDateObj(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function toSafeDate(date) {
  if (isValidDateObj(date)) return date;
  if (date !== undefined && date !== null) {
    const parsed = new Date(date);
    if (isValidDateObj(parsed)) return parsed;
  }
  return new Date();
}

function normalizeTimeZone(timeZone) {
  return typeof timeZone === "string" ? timeZone.trim() : "";
}

const DATE_FMT_OPTS = { year: "numeric", month: "2-digit", day: "2-digit" };
const DATETIME_FMT_OPTS = { ...DATE_FMT_OPTS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

function getLocalPartsFormatter(withTime) {
  if (withTime) {
    return (localDateTimePartsFmt ||= new Intl.DateTimeFormat("en-US", DATETIME_FMT_OPTS));
  }
  return (localDatePartsFmt ||= new Intl.DateTimeFormat("en-US", DATE_FMT_OPTS));
}

function getPartsFormatter(timeZone, withTime = false) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return getLocalPartsFormatter(withTime);
  const cache = withTime ? DATETIME_PARTS_CACHE : DATE_PARTS_CACHE;
  if (cache.has(tz)) return cache.get(tz);
  const baseOpts = withTime ? DATETIME_FMT_OPTS : DATE_FMT_OPTS;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", { ...baseOpts, timeZone: tz });
    cache.set(tz, fmt);
    VALID_TZ_CACHE.set(tz, true);
    return fmt;
  } catch {
    const fallback = getLocalPartsFormatter(withTime);
    cache.set(tz, fallback);
    VALID_TZ_CACHE.set(tz, false);
    return fallback;
  }
}

function isValidTimeZone(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return false;
  if (VALID_TZ_CACHE.has(tz)) return VALID_TZ_CACHE.get(tz);
  if (parseFixedOffsetTz(tz) !== null || getTzRuleMap().has(tz)) {
    VALID_TZ_CACHE.set(tz, true);
    return true;
  }
  if (!_supportedTzSet && typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function") {
    try { _supportedTzSet = new Set(Intl.supportedValuesOf("timeZone")); } catch { _supportedTzSet = new Set(); }
  }
  if (_supportedTzSet && _supportedTzSet.has(tz)) {
    VALID_TZ_CACHE.set(tz, true);
    return true;
  }
  getPartsFormatter(tz, false);
  return Boolean(VALID_TZ_CACHE.get(tz));
}

function formatCivilDateKey(year, month, day) {
  const y = String(Math.trunc(Number(year) || 0)).padStart(4, "0");
  const m = String(Math.trunc(Number(month) || 0)).padStart(2, "0");
  const d = String(Math.trunc(Number(day) || 0)).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildCivilDate(year, month, day) {
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const y = utc.getUTCFullYear();
  const m = utc.getUTCMonth() + 1;
  const d = utc.getUTCDate();
  return {
    year: y,
    month: m,
    day: d,
    dow: utc.getUTCDay(),
    key: formatCivilDateKey(y, m, d)
  };
}

function isCivilDateTuple(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    Number.isInteger(value.year) &&
    Number.isInteger(value.month) &&
    Number.isInteger(value.day)
  );
}

function getCivilDate(date = new Date(), timeZone = "") {
  if (isCivilDateTuple(date)) {
    return buildCivilDate(date.year, date.month, date.day);
  }
  const d = toSafeDate(date);
  const tz = normalizeTimeZone(timeZone);
  const minuteKey = `${Math.floor(d.getTime() / 60000)}|${tz}`;
  const cached = CIVIL_DATE_MINUTE_CACHE.get(minuteKey);
  if (cached) return cached;
  let result = null;
  if (!tz) {
    result = buildCivilDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  } else {
    const offMin = getTzOffsetMinutes(d.getTime(), tz);
    if (offMin !== null) {
      const shifted = new Date(d.getTime() + offMin * 60000);
      result = buildCivilDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
    } else try {
      const fmt = getPartsFormatter(tz, false);
      const parts = fmt.formatToParts(d);
      let year = NaN;
      let month = NaN;
      let day = NaN;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.type === "year") year = Number(p.value);
        else if (p.type === "month") month = Number(p.value);
        else if (p.type === "day") day = Number(p.value);
      }
      if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
        result = buildCivilDate(year, month, day);
      }
    } catch {
      // Fall through to browser-local Date accessors.
    }
  }
  if (!result) {
    result = buildCivilDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (CIVIL_DATE_MINUTE_CACHE.size >= CIVIL_DATE_CACHE_MAX) {
    CIVIL_DATE_MINUTE_CACHE.clear();
  }
  CIVIL_DATE_MINUTE_CACHE.set(minuteKey, result);
  return result;
}

function getCivilDateKey(date = new Date(), timeZone = "") {
  return getCivilDate(date, timeZone).key;
}

function shiftCivilDate(civilOrDate, deltaDays = 0, timeZone = "") {
  const base = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const delta = Math.trunc(Number(deltaDays) || 0);
  return buildCivilDate(base.year, base.month, base.day + delta);
}

function civilDateToUtcNoon(civilOrYear, month, day) {
  if (isCivilDateTuple(civilOrYear)) {
    return new Date(Date.UTC(civilOrYear.year, civilOrYear.month - 1, civilOrYear.day, 12, 0, 0));
  }
  return new Date(Date.UTC(Number(civilOrYear), Number(month) - 1, Number(day), 12, 0, 0));
}

function civilDateToZonedNoon(civilOrDate, timeZone = "") {
  const civil = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const tz = normalizeTimeZone(timeZone);
  if (!tz) {
    return new Date(civil.year, civil.month - 1, civil.day, 12, 0, 0);
  }
  const guessMs = Date.UTC(civil.year, civil.month - 1, civil.day, 12, 0, 0);
  const offMin = getTzOffsetMinutes(guessMs, tz);
  if (offMin !== null) {
    const candMs = guessMs - offMin * 60000;
    const offMin2 = getTzOffsetMinutes(candMs, tz);
    return new Date(guessMs - (offMin2 !== null ? offMin2 : offMin) * 60000);
  }
  try {
    const parts = getPartsFormatter(tz, true).formatToParts(new Date(guessMs));
    let y = NaN, m = NaN, d = NaN, h = NaN, min = NaN;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === "year") y = Number(p.value);
      else if (p.type === "month") m = Number(p.value);
      else if (p.type === "day") d = Number(p.value);
      else if (p.type === "hour") h = Number(p.value);
      else if (p.type === "minute") min = Number(p.value);
    }
    if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && Number.isInteger(h) && Number.isInteger(min)) {
      const zonedAsUtcMs = Date.UTC(y, m - 1, d, h === 24 ? 0 : h, min, 0);
      return new Date(2 * guessMs - zonedAsUtcMs);
    }
  } catch {}
  return new Date(guessMs);
}

function shiftCalendarDate(date = new Date(), deltaDays = 0, timeZone = "") {
  const shifted = shiftCivilDate(date, deltaDays, timeZone);
  return civilDateToZonedNoon(shifted, timeZone);
}

function getZonedClockParts(date = new Date(), timeZone = "") {
  const d = toSafeDate(date);
  const tz = normalizeTimeZone(timeZone);
  if (!tz) {
    return { hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds() };
  }
  const offMin = getTzOffsetMinutes(d.getTime(), tz);
  if (offMin !== null) {
    const shifted = new Date(d.getTime() + offMin * 60000);
    return { hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes(), second: shifted.getUTCSeconds() };
  }
  return null;
}

const ARABIC_CLOCK_FMT_CACHE = new Map();
const ARABIC_CLOCK_FMT_CACHE_MAX = 64;

function getArabicClockFallbackFormatter(tz, withSeconds) {
  const key = `${withSeconds ? "1" : "0"}|${tz}`;
  let fmt = ARABIC_CLOCK_FMT_CACHE.get(key);
  if (fmt) return fmt;
  if (ARABIC_CLOCK_FMT_CACHE.size >= ARABIC_CLOCK_FMT_CACHE_MAX) {
    ARABIC_CLOCK_FMT_CACHE.clear();
  }
  const opts = { hour: "2-digit", minute: "2-digit", hour12: true };
  if (withSeconds) opts.second = "2-digit";
  try {
    fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", tz ? { ...opts, timeZone: tz } : opts);
  } catch {
    fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", opts);
  }
  ARABIC_CLOCK_FMT_CACHE.set(key, fmt);
  return fmt;
}

function formatArabicClockTime(date, timeZone = "", withSeconds = false) {
  if (!isValidDateObj(date)) return withSeconds ? "--:--:--" : "--:--";
  const tz = normalizeTimeZone(timeZone);
  const p = getZonedClockParts(date, tz);
  if (p) {
    const h12 = (p.hour % 12) || 12;
    const hh = h12 < 10 ? `0${h12}` : String(h12);
    const mm = p.minute < 10 ? `0${p.minute}` : String(p.minute);
    const ss = withSeconds ? `:${p.second < 10 ? `0${p.second}` : String(p.second)}` : "";
    return `${hh}:${mm}${ss} ${p.hour < 12 ? "ص" : "م"}`;
  }
  return getArabicClockFallbackFormatter(tz, Boolean(withSeconds)).format(date);
}

const TzDate = {
  isValidDateObj,
  toSafeDate,
  normalizeTimeZone,
  isValidTimeZone,
  formatCivilDateKey,
  getCivilDate,
  getCivilDateKey,
  shiftCivilDate,
  civilDateToUtcNoon,
  civilDateToZonedNoon,
  shiftCalendarDate,
  getZonedClockParts,
  formatArabicClockTime
};

export const CALC_SETTINGS_VERSION = 1;
export const CALC_ANGLE_MIN = 0;
export const CALC_ANGLE_MAX = 30;
export const CALC_METHOD_IDS = Object.freeze([
  "Jafari",
  "Tehran",
  "MuslimWorldLeague",
  "Egyptian",
  "Karachi",
  "UmmAlQura",
  "Dubai",
  "MoonsightingCommittee",
  "NorthAmerica",
  "Kuwait",
  "Qatar",
  "Singapore",
  "Turkey",
  "Other"
]);
export const HIGH_LATITUDE_RULE_IDS = Object.freeze([
  "recommended",
  "MiddleOfTheNight",
  "SeventhOfTheNight",
  "TwilightAngle"
]);
export const ASR_MADHAB_IDS = Object.freeze(["Shafi", "Hanafi"]);

const VALID_CALC_METHOD_IDS = new Set(CALC_METHOD_IDS);
const VALID_HIGH_LAT_RULES = new Set(HIGH_LATITUDE_RULE_IDS);
const VALID_ASR_MADHABS = new Set(ASR_MADHAB_IDS);

export const DEFAULT_CALC_SETTINGS = Object.freeze({
  version: CALC_SETTINGS_VERSION,
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 })
});

export function cloneDefaultCalcSettings() {
  return {
    version: CALC_SETTINGS_VERSION,
    method: DEFAULT_CALC_SETTINGS.method,
    customAngles: { ...DEFAULT_CALC_SETTINGS.customAngles },
    highLatitudeRule: DEFAULT_CALC_SETTINGS.highLatitudeRule,
    madhab: DEFAULT_CALC_SETTINGS.madhab,
    adjustments: { ...DEFAULT_CALC_SETTINGS.adjustments }
  };
}

export function parseCalcNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== "string") return NaN;
  const cleaned = raw
    .trim()
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06F0))
    .replace(/[−–—]/g, "-")
    .replace(/[٫،,]/g, ".");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function clampAngle(raw, fallback) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(CALC_ANGLE_MAX, Math.max(CALC_ANGLE_MIN, num));
  return Math.round(clamped * 100) / 100;
}

export function clampOffset(raw) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  return rounded === 0 ? 0 : rounded;
}

export function normalizeCalcSettings(raw) {
  const def = cloneDefaultCalcSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;

  const method = typeof raw.method === "string" && VALID_CALC_METHOD_IDS.has(raw.method)
    ? raw.method
    : def.method;
  const highLatitudeRule = typeof raw.highLatitudeRule === "string" && VALID_HIGH_LAT_RULES.has(raw.highLatitudeRule)
    ? raw.highLatitudeRule
    : def.highLatitudeRule;
  const madhab = typeof raw.madhab === "string" && VALID_ASR_MADHABS.has(raw.madhab)
    ? raw.madhab
    : def.madhab;

  const rawAngles = raw.customAngles && typeof raw.customAngles === "object" ? raw.customAngles : {};
  const customAngles = {
    fajr: clampAngle(rawAngles.fajr, def.customAngles.fajr),
    maghrib: clampAngle(rawAngles.maghrib, def.customAngles.maghrib),
    isha: clampAngle(rawAngles.isha, def.customAngles.isha)
  };

  const rawAdj = raw.adjustments && typeof raw.adjustments === "object" ? raw.adjustments : {};
  const adjustments = {
    fajr: clampOffset(rawAdj.fajr),
    sunrise: clampOffset(rawAdj.sunrise),
    dhuhr: clampOffset(rawAdj.dhuhr),
    asr: clampOffset(rawAdj.asr),
    maghrib: clampOffset(rawAdj.maghrib),
    isha: clampOffset(rawAdj.isha),
    nightPrayer: clampOffset(rawAdj.nightPrayer)
  };

  return {
    version: CALC_SETTINGS_VERSION,
    method,
    customAngles,
    highLatitudeRule,
    madhab,
    adjustments
  };
}

export function serializeNormalizedCalcSettingsKey(s) {
  const a = s.adjustments;
  const ang = s.customAngles;
  return `${s.method}|${ang.fajr},${ang.maghrib},${ang.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha},${a.nightPrayer}`;
}

export function serializeCalcSettingsKey(settings) {
  return serializeNormalizedCalcSettingsKey(normalizeCalcSettings(settings));
}

export function pickValidSunset(baseOrPt) {
  const pt = baseOrPt && baseOrPt.pt ? baseOrPt.pt : baseOrPt;
  if (!pt || typeof pt !== "object") return null;
  if (isValidDateObj(pt.sunset)) return pt.sunset;
  if (isValidDateObj(pt.maghrib)) return pt.maghrib;
  return null;
}

export function resolveIslamicDayContext({ now = new Date(), pt = null, prevPt = null, nextPt = null, timeZone = "" } = {}) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const boundary = pickValidSunset(pt);
  const sunsetRolled = Boolean(boundary && ref >= boundary);
  const prevBoundary = pickValidSunset(prevPt);
  const isBeforePrevSunset = !sunsetRolled && Boolean(prevBoundary && ref < prevBoundary);
  const rollover = sunsetRolled ? 1 : (isBeforePrevSunset ? -1 : 0);
  const hasFajr = Boolean(pt && isValidDateObj(pt.fajr));
  const isPreFajr = !sunsetRolled && !isBeforePrevSunset && hasFajr && ref < pt.fajr;
  const civilDate = getCivilDate(ref, timeZone);
  const shiftedCivilDate = shiftCivilDate(civilDate, rollover);
  const shiftedGreg = civilDateToUtcNoon(shiftedCivilDate);
  const islamicDow = shiftedCivilDate.dow;

  let nightStart = null;
  let nightEnd = null;
  if (isPreFajr) {
    nightStart = prevBoundary || (boundary ? new Date(boundary.getTime() - DAY_MS) : null);
    nightEnd = hasFajr ? pt.fajr : null;
  } else if (isBeforePrevSunset) {
    nightStart = prevBoundary;
    nightEnd = hasFajr ? pt.fajr : null;
  } else {
    nightStart = boundary;
    nightEnd = (nextPt && isValidDateObj(nextPt.fajr))
      ? nextPt.fajr
      : (hasFajr ? new Date(pt.fajr.getTime() + DAY_MS) : null);
  }

  const solarPhase = (isPreFajr || (sunsetRolled && (!nightEnd || ref < nightEnd))) ? "night" : "day";

  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset: sunsetRolled,
    isPreFajr,
    rollover,
    shiftedGreg,
    civilDate,
    shiftedCivilDate
  };
}

export { TzDate };
export default TzDate;

// --- Shared shell overlay, dialog, chrome & focus helpers ---
const NOTIF_POPOVER_HTML = `<div class="menu status-popover notif-popover" id="notifPopover" role="region" aria-label="حالة الإشعارات" hidden><div class="pop-head"><div class="pop-head-main"><span class="pop-title">إشعارات الأوقات</span><span class="pop-badge" id="notifStateBadge">غير مفعّلة</span></div><button type="button" class="icon-btn sl pop-close-btn focus-inset" id="notifCloseBtn" aria-label="إغلاق نافذة الإشعارات" title="إغلاق">${ic("close", "s20")}</button></div><p class="pop-note" id="notifStatusText" hidden></p><div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">${ic("tune", "s16")}<span>إدارة الإشعارات</span></a><button type="button" class="btn outlined sl pop-action" id="notifDisableBtn" aria-pressed="false">${ic("notifications_off", "s16")}<span>تعطيل الإشعار</span></button></div><ol class="pop-steps" id="notifRecoverySteps" hidden></ol></div>`;

const MODAL_ROOT_HTML = `<dialog class="modal-root" id="modalRoot" aria-labelledby="dlgTitle" hidden>
  <div class="dialog" id="modalDialog" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="dlgTitle"></h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl source-info-btn" id="dlgSourceBtn" aria-expanded="false" aria-controls="dlgSourcePopover" aria-label="مصدر العمل" title="مصدر العمل" hidden>${ic("info", "s20")}</button>
        <button type="button" class="icon-btn sl" id="dlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button>
      </div>
    </div>
    <div class="source-popover dlg-source-popover" id="dlgSourcePopover" role="region" aria-label="مصدر العمل" tabindex="0" hidden></div>
    <div class="dlg-body" id="dlgBody"></div>
  </div>
</dialog>`;

function ensureNotifPopover() {
  if (typeof document === "undefined") return null;
  const existing = document.getElementById("notifPopover");
  if (existing) return existing;
  const wrap = document.getElementById("notifMenuWrap");
  if (!wrap) return null;
  wrap.insertAdjacentHTML("beforeend", NOTIF_POPOVER_HTML);
  return document.getElementById("notifPopover");
}

export function insertBeforeAnchorOrBody(html, anchorIds = []) {
  if (typeof document === "undefined" || !document.body) return;
  for (const id of anchorIds) {
    const anchor = document.getElementById(id);
    if (anchor && anchor.parentNode === document.body) {
      anchor.insertAdjacentHTML("beforebegin", html);
      return;
    }
  }
  document.body.insertAdjacentHTML("beforeend", html);
}

export function ensureModalRoot() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("modalRoot");
  if (existing) return existing;
  insertBeforeAnchorOrBody(MODAL_ROOT_HTML, ["bottomNav"]);
  return document.getElementById("modalRoot");
}

const HOSTED_LIVE_REGION_IDS = ["a11yStatus", "a11yAlert"];
const HOSTED_POPOVER_IDS = ["adhanBanner", "snack"];
const openModalDialogStack = [];
const boundDialogCloseSafeguard = new WeakSet();
const popoverRestoreFocusMap = new WeakMap();

function pruneModalDialogStack() {
  for (let i = openModalDialogStack.length - 1; i >= 0; i--) {
    const dlg = openModalDialogStack[i];
    if (!dlg || dlg.isConnected === false || dlg.open === false || dlg.hidden) {
      openModalDialogStack.splice(i, 1);
    }
  }
}

function getTopModalDialog() {
  pruneModalDialogStack();
  return openModalDialogStack.length ? openModalDialogStack[openModalDialogStack.length - 1] : null;
}

function getOverlayHost() {
  return getTopModalDialog() || (typeof document !== "undefined" ? document.body : null);
}

function removeDialogFromStack(dlg) {
  const idx = openModalDialogStack.lastIndexOf(dlg);
  if (idx === -1) return false;
  openModalDialogStack.splice(idx, 1);
  return true;
}

function syncModalScrollLock() {
  if (typeof document === "undefined" || !document.documentElement) return;
  pruneModalDialogStack();
  if (openModalDialogStack.length > 0) {
    document.documentElement.dataset.modalOpen = "true";
  } else {
    delete document.documentElement.dataset.modalOpen;
  }
}

function syncHostedOverlays(targetHost = getOverlayHost()) {
  if (typeof document === "undefined" || !targetHost || typeof targetHost.appendChild !== "function") return;
  for (const id of HOSTED_LIVE_REGION_IDS) {
    const el = document.getElementById(id);
    if (el && el.parentNode !== targetHost) targetHost.appendChild(el);
  }
  for (const id of HOSTED_POPOVER_IDS) {
    const pop = document.getElementById(id);
    if (!pop) continue;
    if (pop.parentNode !== targetHost) targetHost.appendChild(pop);
    if (!pop.hidden) showTopLayerPopover(pop, { forcePromote: true });
  }
}

export function showTopLayerPopover(el, { forcePromote = false } = {}) {
  if (!el) return;
  const isOpen = typeof el.matches === "function" && el.matches(":popover-open");
  const isOpening = Boolean(el.hidden) || (!isOpen && !popoverRestoreFocusMap.has(el));
  if (isOpening && !forcePromote) {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (
      active &&
      active !== document.body &&
      active !== document.documentElement &&
      !isNodeInsideContainer(el, active)
    ) {
      popoverRestoreFocusMap.set(el, active);
    } else if (!active || active === document.body || active === document.documentElement) {
      popoverRestoreFocusMap.delete(el);
    }
  }
  const host = getOverlayHost();
  let hostChanged = false;
  if (host && el.parentNode !== host && typeof host.appendChild === "function") {
    host.appendChild(el);
    hostChanged = true;
  }
  if (el.id === "adhanBanner" && chromeSyncState.lastBottomNavH !== null && el.style) {
    const defaults = getCssDefaultChromeHeights();
    if (chromeSyncState.lastBottomNavH !== defaults.bottomNavH || el.style.getPropertyValue("--bottom-nav-h")) {
      el.style.setProperty("--bottom-nav-h", `${chromeSyncState.lastBottomNavH}px`);
    }
  }
  el.hidden = false;
  if (typeof el.showPopover === "function") {
    try {
      if (isOpen && !hostChanged && !forcePromote) return;
      if (isOpen) el.hidePopover?.();
      el.showPopover();
    } catch {}
  }
}

function getModalFallbackFocusTarget(dlg) {
  if (!dlg) return null;
  if (typeof dlg.querySelector === "function") {
    try {
      const ctrl = dlg.querySelector(
        'button:not([disabled]):not([hidden]), [href]:not([hidden]), input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"]):not([hidden])'
      );
      if (ctrl && !isElementHiddenOrDisabled(ctrl)) return ctrl;
    } catch {}
    try {
      const fallback = dlg.querySelector('[tabindex="-1"]:not([hidden])');
      if (fallback && !isElementHiddenOrDisabled(fallback)) return fallback;
    } catch {}
  }
  return dlg;
}

export function hideTopLayerPopover(el, { fallbackTarget = null } = {}) {
  if (!el) return;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const hadFocus = Boolean(active && isNodeInsideContainer(el, active));
  const savedTarget = popoverRestoreFocusMap.get(el) || null;
  popoverRestoreFocusMap.delete(el);
  if (typeof el.hidePopover === "function") {
    try { el.hidePopover(); } catch {}
  }
  el.hidden = true;
  if (typeof document !== "undefined" && document.body && el.parentNode !== document.body && typeof document.body.appendChild === "function") {
    document.body.appendChild(el);
  }
  if (!hadFocus) return;
  const explicitTarget = resolveFocusCandidate(fallbackTarget);
  if (explicitTarget && focusElementSafely(explicitTarget)) return;
  const host = getOverlayHost();
  const savedConnected = Boolean(savedTarget) && savedTarget.isConnected !== false
    && !(typeof Node !== "undefined" && savedTarget instanceof Node && !savedTarget.isConnected);
  if (savedConnected && (!host || isNodeInsideContainer(host, savedTarget)) && focusElementSafely(savedTarget)) return;
  const topModal = getTopModalDialog();
  if (topModal && focusElementSafely(getModalFallbackFocusTarget(topModal))) return;
  const mainEl = (typeof document !== "undefined" && (document.querySelector?.('main[tabindex="-1"]') || $("#mainContent") || $("#readerScroll"))) || null;
  if (mainEl) focusElementSafely(mainEl);
}

export function openNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  openModalDialogStack.push(dlg);
  if (typeof dlg.addEventListener === "function" && !boundDialogCloseSafeguard.has(dlg)) {
    boundDialogCloseSafeguard.add(dlg);
    dlg.addEventListener("close", () => {
      if (removeDialogFromStack(dlg)) syncHostedOverlays();
      syncModalScrollLock();
    });
  }
  dlg.hidden = false;
  if (typeof dlg.showModal === "function" && !dlg.open) {
    try { dlg.showModal(); } catch {}
  }
  syncHostedOverlays(dlg);
  syncModalScrollLock();
}

export function closeNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  dlg.hidden = true;
  if (typeof dlg.close === "function" && dlg.open) {
    try { dlg.close(); } catch {}
  }
  syncHostedOverlays();
  syncModalScrollLock();
}

export function bindDialogBackdropDismiss(dialog, onClose) {
  if (!dialog || typeof dialog.addEventListener !== "function" || typeof onClose !== "function") return;
  let pointerDownOnBackdrop = false;
  dialog.addEventListener("pointerdown", e => {
    pointerDownOnBackdrop = e.target === dialog;
  });
  dialog.addEventListener("pointercancel", () => {
    pointerDownOnBackdrop = false;
  });
  dialog.addEventListener("close", () => {
    pointerDownOnBackdrop = false;
  });
  dialog.addEventListener("click", e => {
    const shouldClose = pointerDownOnBackdrop && e.target === dialog && e.detail !== 0;
    pointerDownOnBackdrop = false;
    if (shouldClose) onClose(e);
  });
}

const BOTTOM_NAV_DOCK_MAX_WIDTH = 839;

const chromeSyncState = {
  initialized: false,
  resizeObserver: null,
  mutationObserver: null,
  rafId: null,
  resizeRafId: null,
  pendingResize: null,
  lastAppBarH: null,
  lastStickyClockH: null,
  observedStickyClockH: 0,
  lastBottomNavH: null
};

let focusGuardArmed = false;
function armLazyFocusScrollGuard() {
  if (focusGuardArmed || typeof document === "undefined" || typeof window === "undefined") return;
  focusGuardArmed = true;
  const navKeys = new Set([
    "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"
  ]);
  const onFirstNavKey = e => {
    if (!e || !navKeys.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    document.removeEventListener("keydown", onFirstNavKey, true);
    import("./ui-helpers.js").then(mod => mod.initFocusScrollGuard(e)).catch(() => {});
  };
  document.addEventListener("keydown", onFirstNavKey, true);
}

function getNowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function getComputedStyleSafe(el) {
  return el && typeof window !== "undefined" && typeof window.getComputedStyle === "function"
    ? window.getComputedStyle(el)
    : null;
}

function isElementRendered(el) {
  const style = getComputedStyleSafe(el);
  return Boolean(style && style.display !== "none" && style.visibility !== "hidden");
}

function isBottomNavDocked(bottomNav) {
  if (!bottomNav || typeof window === "undefined") return false;
  if (window.innerWidth > BOTTOM_NAV_DOCK_MAX_WIDTH) return false;
  return isElementRendered(bottomNav);
}

function measureRenderedHeight(el, fallback) {
  if (!el) return 0;
  const rectH = typeof el.getBoundingClientRect === "function" ? (el.getBoundingClientRect().height || 0) : 0;
  const h = Math.round(rectH || el.offsetHeight || 0);
  if (h > 0) return h;
  return isElementRendered(el) ? fallback : 0;
}

const chromeHeightSubscribers = new Set();

export function onChromeHeightChange(cb) {
  if (typeof cb !== "function") return () => {};
  chromeHeightSubscribers.add(cb);
  return () => chromeHeightSubscribers.delete(cb);
}

function notifyChromeHeightSubscribers() {
  if (!chromeHeightSubscribers.size) return;
  const payload = {
    appBarH: chromeSyncState.lastAppBarH ?? getCssDefaultChromeHeights().appBarH,
    stickyClockH: chromeSyncState.lastStickyClockH || 0,
    bottomNavH: chromeSyncState.lastBottomNavH || 0
  };
  for (const cb of chromeHeightSubscribers) {
    try { cb(payload); } catch {}
  }
}

const DESKTOP_LAYOUT_MQ = "(min-width: 1024px)";

export function subscribeDesktopViewport(onChange) {
  if (typeof onChange !== "function" || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  const mq = window.matchMedia(DESKTOP_LAYOUT_MQ);
  if (!mq || typeof mq.addEventListener !== "function") return null;
  const handler = e => onChange(Boolean(e.matches));
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener?.("change", handler);
}

function getCssDefaultChromeHeights() {
  const isDesktop = isDesktopViewport();
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const isTiny = !isDesktop && window.matchMedia("(max-width: 400px)").matches;
    const isCompact = !isDesktop && !isTiny && window.matchMedia("(max-width: 639px)").matches;
    const appBarH = isDesktop ? 67 : (isTiny ? 59 : (isCompact ? 58 : 60));
    const hasBottomNav = window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches;
    const bottomNavH = hasBottomNav ? (isTiny ? 57 : 64) : 0;
    return { appBarH, stickyClockH: 0, bottomNavH };
  }
  const w = typeof window !== "undefined" ? (window.innerWidth || 0) : 0;
  let appBarH = 60;
  if (isDesktop) {
    appBarH = 67;
  } else if (w > 0 && w <= 400) {
    appBarH = 59;
  } else if (w > 0 && w <= 639) {
    appBarH = 58;
  }
  const bottomNavH = w > BOTTOM_NAV_DOCK_MAX_WIDTH ? 0 : (w > 0 && w <= 400 ? 57 : 64);
  return { appBarH, stickyClockH: 0, bottomNavH };
}

function setScopedChromeVar(targets, varName, pxValue, isDefault) {
  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    if (!el || !el.style) continue;
    if (isDefault && !el.style.getPropertyValue(varName)) continue;
    el.style.setProperty(varName, pxValue);
  }
}

function getAppBarConsumers() {
  if (typeof document === "undefined") return [];
  const list = [];
  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar) list.push(stickyClockBar);
  if (typeof document.querySelectorAll === "function") {
    const cards = document.querySelectorAll(".offline-pack-card, .settings-alerts-card, .search-page-section");
    for (let i = 0; i < cards.length; i++) list.push(cards[i]);
  }
  return list;
}

function getBottomNavConsumers() {
  if (typeof document === "undefined") return [];
  const list = [];
  const wrap = typeof document.querySelector === "function" ? document.querySelector(".wrap") : null;
  if (wrap) list.push(wrap);
  const snack = document.getElementById("snack");
  if (snack) list.push(snack);
  const adhanBanner = document.getElementById("adhanBanner");
  if (adhanBanner) list.push(adhanBanner);
  return list;
}

function applyRootScrollPadding(root, appBarH, stickyClockH, bottomNavH, defaults, topChanged, bottomChanged) {
  if (!root || !root.style) return;
  if (topChanged) {
    const isTopDefault = appBarH === defaults.appBarH && stickyClockH === defaults.stickyClockH;
    if (!isTopDefault || root.style.scrollPaddingTop) {
      root.style.scrollPaddingTop = `calc(${appBarH}px + ${stickyClockH}px + var(--focus-safe-gap))`;
    }
  }
  if (bottomChanged) {
    const isBottomDefault = bottomNavH === defaults.bottomNavH;
    if (!isBottomDefault || root.style.scrollPaddingBottom) {
      root.style.scrollPaddingBottom = `calc(${bottomNavH}px + var(--fab-clearance) + var(--adhan-banner-clearance) + var(--focus-safe-gap) + env(safe-area-inset-bottom, 0px))`;
    }
  }
}

function commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults) {
  const appBarChanged = appBarH !== undefined && chromeSyncState.lastAppBarH !== appBarH;
  const stickyChanged = stickyClockH !== undefined && chromeSyncState.lastStickyClockH !== stickyClockH;
  const bottomChanged = bottomNavH !== undefined && chromeSyncState.lastBottomNavH !== bottomNavH;

  if (appBarChanged) {
    chromeSyncState.lastAppBarH = appBarH;
    setScopedChromeVar(getAppBarConsumers(), "--app-bar-h", `${appBarH}px`, appBarH === defaults.appBarH);
  }
  if (stickyChanged) {
    chromeSyncState.lastStickyClockH = stickyClockH;
    const searchSection = typeof document !== "undefined" && typeof document.querySelector === "function"
      ? document.querySelector(".search-page-section")
      : null;
    if (searchSection) {
      setScopedChromeVar([searchSection], "--sticky-clock-h", `${stickyClockH}px`, stickyClockH === defaults.stickyClockH);
    }
  }
  if (bottomChanged) {
    chromeSyncState.lastBottomNavH = bottomNavH;
    setScopedChromeVar(getBottomNavConsumers(), "--bottom-nav-h", `${bottomNavH}px`, bottomNavH === defaults.bottomNavH);
  }

  if (appBarChanged || stickyChanged || bottomChanged) {
    applyRootScrollPadding(
      root,
      chromeSyncState.lastAppBarH ?? defaults.appBarH,
      chromeSyncState.lastStickyClockH ?? defaults.stickyClockH,
      chromeSyncState.lastBottomNavH ?? defaults.bottomNavH,
      defaults,
      appBarChanged || stickyChanged,
      bottomChanged
    );
  }
  if (appBarChanged) notifyChromeHeightSubscribers();
  return appBarChanged;
}

function readEntryBorderBoxHeight(entry) {
  if (!entry) return 0;
  if (entry.borderBoxSize) {
    const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
    if (box && typeof box.blockSize === "number" && box.blockSize > 0) {
      return Math.round(box.blockSize);
    }
  }
  if (entry.contentRect && typeof entry.contentRect.height === "number" && entry.contentRect.height > 0) {
    return Math.round(entry.contentRect.height);
  }
  return 0;
}

export function getCachedChromeHeights() {
  if (chromeSyncState.lastAppBarH !== null) {
    return {
      appBarH: chromeSyncState.lastAppBarH,
      stickyClockH: chromeSyncState.lastStickyClockH || 0,
      bottomNavH: chromeSyncState.lastBottomNavH || 0
    };
  }
  return getCssDefaultChromeHeights();
}

export function syncChromeHeights() {
  if (typeof document === "undefined" || !document.documentElement) {
    return { appBarH: 56, stickyClockH: 0, bottomNavH: 0 };
  }
  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");
  const defaults = getCssDefaultChromeHeights();

  // Batch all DOM geometry reads before style writes to prevent forced reflow thrashing.
  let appBarH = defaults.appBarH;
  if (appBar) {
    const measuredAppBarH = measureRenderedHeight(appBar, defaults.appBarH);
    if (measuredAppBarH > 0) appBarH = Math.max(48, measuredAppBarH);
  }

  let stickyClockH = 0;
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible")) {
    stickyClockH = Math.max(0, measureRenderedHeight(stickyClockBar, 0));
  }

  let bottomNavH = 0;
  if (bottomNav && typeof window !== "undefined" && window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH) {
    bottomNavH = Math.max(0, measureRenderedHeight(bottomNav, defaults.bottomNavH));
  }

  commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults);

  return { appBarH, stickyClockH, bottomNavH };
}

function syncChromeHeightsFromCache() {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  const defaults = getCssDefaultChromeHeights();
  const stickyClockBar = document.getElementById("stickyClockBar");
  const isNarrow = typeof window !== "undefined" && (typeof window.matchMedia === "function"
    ? window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches
    : window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH);
  const appBarH = chromeSyncState.lastAppBarH != null ? chromeSyncState.lastAppBarH : defaults.appBarH;
  let stickyClockH = 0;
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible")) {
    if (chromeSyncState.observedStickyClockH > 0) {
      stickyClockH = chromeSyncState.observedStickyClockH;
    } else {
      stickyClockH = Math.max(0, measureRenderedHeight(stickyClockBar, 0));
      if (stickyClockH > 0) chromeSyncState.observedStickyClockH = stickyClockH;
    }
  }
  const bottomNavH = isNarrow
    ? (chromeSyncState.lastBottomNavH != null ? chromeSyncState.lastBottomNavH : defaults.bottomNavH)
    : 0;
  commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults);
}

export function scheduleChromeHeightSync() {
  if (typeof requestAnimationFrame !== "function") {
    if (chromeSyncState.resizeObserver) syncChromeHeightsFromCache();
    else syncChromeHeights();
    return;
  }
  if (chromeSyncState.rafId !== null) return;
  chromeSyncState.rafId = requestAnimationFrame(() => {
    chromeSyncState.rafId = null;
    if (chromeSyncState.resizeObserver) syncChromeHeightsFromCache();
    else syncChromeHeights();
  });
}

function initChromeHeightSync() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (chromeSyncState.initialized) return;
  chromeSyncState.initialized = true;

  window.addEventListener("resize", scheduleChromeHeightSync, { passive: true });

  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");

  if (typeof ResizeObserver === "function") {
    const flushPendingResize = () => {
      chromeSyncState.resizeRafId = null;
      const pending = chromeSyncState.pendingResize;
      chromeSyncState.pendingResize = null;
      if (!pending || !root) return;
      const defaults = getCssDefaultChromeHeights();
      if (!appBar) chromeSyncState.lastAppBarH ??= defaults.appBarH;
      if (!stickyClockBar) chromeSyncState.lastStickyClockH ??= 0;
      if (!bottomNav) chromeSyncState.lastBottomNavH ??= 0;
      commitChromeHeightValues(root, pending, defaults);
    };
    chromeSyncState.resizeObserver = new ResizeObserver(entries => {
      if (!root) return;
      const defaults = getCssDefaultChromeHeights();
      const isNarrow = typeof window.matchMedia === "function"
        ? window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches
        : window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH;
      const pending = chromeSyncState.pendingResize || (chromeSyncState.pendingResize = {});
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const target = entry && entry.target;
        if (!target) continue;
        const h = readEntryBorderBoxHeight(entry);
        if (target === appBar) {
          pending.appBarH = h > 0 ? Math.max(48, h) : defaults.appBarH;
        } else if (target === stickyClockBar) {
          const nextStickyH = Math.max(0, h);
          chromeSyncState.observedStickyClockH = nextStickyH;
          pending.stickyClockH = stickyClockBar.classList.contains("is-visible") ? nextStickyH : 0;
        } else if (target === bottomNav) {
          pending.bottomNavH = isNarrow ? Math.max(0, h) : 0;
        }
      }
      if (typeof requestAnimationFrame === "function") {
        if (chromeSyncState.resizeRafId === null) {
          chromeSyncState.resizeRafId = requestAnimationFrame(flushPendingResize);
        }
      } else {
        flushPendingResize();
      }
    });
    const observeTarget = el => {
      if (!el) return;
      try {
        chromeSyncState.resizeObserver.observe(el, { box: "border-box" });
      } catch {
        chromeSyncState.resizeObserver.observe(el);
      }
    };
    observeTarget(appBar);
    observeTarget(stickyClockBar);
    observeTarget(bottomNav);
  } else {
    scheduleChromeHeightSync();
    const bindFontsReady = () => {
      document.fonts?.ready?.then?.(() => scheduleChromeHeightSync()).catch(() => {});
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(bindFontsReady);
    } else {
      bindFontsReady();
    }
  }

  if (stickyClockBar && typeof MutationObserver === "function") {
    chromeSyncState.mutationObserver = new MutationObserver(() => {
      scheduleChromeHeightSync();
    });
    chromeSyncState.mutationObserver.observe(stickyClockBar, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }
}

function isNodeInsideContainer(container, node) {
  if (!container || !node) return false;
  if (container === node) return true;
  if (typeof container.contains === "function") {
    try {
      return Boolean(container.contains(node));
    } catch {}
  }
  let cur = node.parentNode;
  while (cur) {
    if (cur === container) return true;
    cur = cur.parentNode;
  }
  return false;
}

function isElementHiddenOrDisabled(el) {
  if (!el) return true;
  if (typeof Node !== "undefined" && el instanceof Node && !el.isConnected) return true;
  if (el.hidden === true || el.disabled === true || el.inert === true) return true;
  if (typeof el.hasAttribute === "function" && el.hasAttribute("inert")) return true;
  if (typeof el.closest === "function") {
    try {
      if (el.closest("[hidden], [inert]")) return true;
    } catch {
      if (el.closest("[hidden]")) return true;
    }
  }
  return false;
}

export function focusElementSafely(el, { preventScroll = true } = {}) {
  if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") return false;
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
  return true;
}

export function scheduleElementFocus(getTarget, isStillOpen = null) {
  const run = () => {
    if (typeof isStillOpen === "function" && !isStillOpen()) return false;
    const el = typeof getTarget === "function" ? getTarget() : getTarget;
    return focusElementSafely(el);
  };
  if (typeof requestAnimationFrame !== "function") {
    run();
    return () => {};
  }
  let cancelled = false;
  let rafId2 = null;
  const rafId1 = requestAnimationFrame(() => {
    if (cancelled) return;
    rafId2 = requestAnimationFrame(() => {
      rafId2 = null;
      if (!cancelled) run();
    });
  });
  return () => {
    cancelled = true;
    cancelRaf(rafId1);
    cancelRaf(rafId2);
  };
}

function resolveFocusCandidate(candidate) {
  if (!candidate) return null;
  if (typeof candidate === "function") {
    try { return candidate() || null; } catch { return null; }
  }
  if (typeof candidate === "string") {
    return typeof document !== "undefined" ? document.querySelector(candidate) : null;
  }
  return candidate;
}

function pickFirstFocusableCandidate(candidates, { excludeContainer = null } = {}) {
  const list = Array.isArray(candidates) ? candidates : (candidates ? [candidates] : []);
  for (const item of list) {
    const el = resolveFocusCandidate(item);
    if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") continue;
    if (excludeContainer && isNodeInsideContainer(excludeContainer, el)) continue;
    return el;
  }
  return null;
}

export function transitionContainerSafely(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  const {
    fallbackTargets = [],
    getFallbackTarget = null,
    preferPostRenderFallback = false,
    statusMessage = "",
    statusOptions = null
  } = options || {};

  const candidates = [
    ...(Array.isArray(fallbackTargets) ? fallbackTargets : (fallbackTargets ? [fallbackTargets] : [])),
    ...(typeof getFallbackTarget === "function" ? [() => getFallbackTarget(container)] : [])
  ];

  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const wasInside = Boolean(
    container &&
    prevActive &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive)
  );

  let relocatedBefore = false;
  if (wasInside) {
    const preTarget = pickFirstFocusableCandidate(candidates, { excludeContainer: container });
    if (preTarget) {
      relocatedBefore = focusElementSafely(preTarget);
    }
  }

  renderFn();

  if (wasInside && (preferPostRenderFallback || !relocatedBefore)) {
    const postTarget = pickFirstFocusableCandidate(candidates);
    if (postTarget) {
      focusElementSafely(postTarget);
    }
  } else if (wasInside && typeof document !== "undefined") {
    const curActive = document.activeElement;
    const dropped =
      !curActive ||
      curActive === document.body ||
      curActive === document.documentElement ||
      isElementHiddenOrDisabled(curActive);
    if (dropped) {
      const recoveryTarget = pickFirstFocusableCandidate(candidates);
      if (recoveryTarget) focusElementSafely(recoveryTarget);
    }
  }

  if (statusMessage) {
    announceStatus(statusMessage, statusOptions || {});
  }
}

export function syncDisclosureTrigger(el, options = {}) {
  if (!el) return false;
  const { targetId = "", expanded = false, canExpand = true, haspopup } = options || {};
  const targetExists = Boolean(targetId && typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById(targetId));
  const active = Boolean(canExpand && targetExists);
  if (active) {
    el.setAttribute("aria-controls", targetId);
    el.setAttribute("aria-expanded", String(Boolean(expanded)));
  } else {
    el.removeAttribute("aria-controls");
    el.removeAttribute("aria-expanded");
  }
  if (haspopup !== undefined) {
    if (haspopup) el.setAttribute("aria-haspopup", String(haspopup));
    else el.removeAttribute("aria-haspopup");
  }
  return active;
}

export function syncDeedCompletionStatus(btn, isDone) {
  if (!btn) return;
  btn.removeAttribute("aria-label");
  let sr = btn.querySelector?.(".deed-done-sr") || null;
  if (isDone) {
    if (!sr) {
      sr = document.createElement("span");
      sr.className = "sr-only deed-done-sr";
      sr.textContent = " — مكتمل";
      btn.appendChild(sr);
    } else if (sr.textContent !== " — مكتمل") {
      sr.textContent = " — مكتمل";
    }
  } else if (sr) {
    sr.remove();
  }
}

export function syncShelfDeedButtonsCompletion(root, dateKey, getProgressFn) {
  if (!root || typeof getProgressFn !== "function") return;
  root.querySelectorAll(".shelf-deed-btn[data-item-id]").forEach(btn => {
    const dId = btn.dataset.itemId;
    const dDone = Boolean(dId && getProgressFn(dateKey, dId).done);
    btn.classList.toggle("is-done", dDone);
    syncDeedCompletionStatus(btn, dDone);
  });
}

export function appendNodesInFrames(container, items, options = {}) {
  const {
    initialCount = 10,
    chunkSize = 10,
    frameBudgetMs = 0,
    renderNode = null,
    onChunk = null,
    onComplete = null
  } = options || {};
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  if (!container || !total) {
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  const syncCount = Math.max(0, Math.min(total, Number.isFinite(initialCount) ? Math.floor(initialCount) : 10));
  const stepSize = Math.max(1, Number.isFinite(chunkSize) ? Math.floor(chunkSize) : 10);
  const budgetMs = Number.isFinite(frameBudgetMs) && frameBudgetMs > 0 ? frameBudgetMs : 0;
  const getNow = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
  const appendSlice = (start, maxEnd, useBudget = false) => {
    const canFrag = typeof document !== "undefined" && typeof document.createDocumentFragment === "function";
    const target = canFrag ? document.createDocumentFragment() : container;
    const mounted = [];
    const startMs = useBudget && budgetMs > 0 ? getNow() : 0;
    let end = start;
    for (let i = start; i < maxEnd; i++) {
      const node = typeof renderNode === "function" ? renderNode(list[i], i) : list[i];
      end = i + 1;
      if (node) {
        target.appendChild(node);
        mounted.push(node);
      }
      if (useBudget && budgetMs > 0 && end < maxEnd && (getNow() - startMs) >= budgetMs) {
        break;
      }
    }
    if (canFrag && mounted.length) {
      container.appendChild(target);
    }
    if (typeof onChunk === "function") {
      onChunk(mounted, start, end);
    }
    return end;
  };

  if (typeof requestAnimationFrame !== "function") {
    appendSlice(0, total);
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let nextIdx = 0;
  if (syncCount > 0) {
    nextIdx = appendSlice(0, syncCount, true);
  }
  if (nextIdx >= total) {
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let cancelled = false;
  let rafId = null;
  const runNextChunk = () => {
    rafId = null;
    if (cancelled || container.isConnected === false) return;
    const maxEnd = Math.min(nextIdx + stepSize, total);
    nextIdx = appendSlice(nextIdx, maxEnd, true);
    if (nextIdx < total) {
      rafId = requestAnimationFrame(runNextChunk);
    } else if (typeof onComplete === "function") {
      onComplete();
    }
  };

  rafId = requestAnimationFrame(runNextChunk);

  return () => {
    cancelled = true;
    cancelRaf(rafId);
    rafId = null;
  };
}

export function cancelNodeBatch(target, prop = "_cancelBatch") {
  if (!target || typeof target[prop] !== "function") return false;
  const cancel = target[prop];
  target[prop] = null;
  cancel();
  return true;
}

export function reconcileNodesInFrames(container, specs, options = {}) {
  const {
    initialCount = 10,
    chunkSize = 10,
    frameBudgetMs = 0,
    renderNode = null,
    reconcile = null,
    cancelTarget = container,
    cancelProp = "_cancelBatch",
    useFragmentWhenEmpty = false,
    onCancel = null,
    onComplete = null
  } = options || {};
  const list = Array.isArray(specs) ? specs : [];
  const materialize = typeof renderNode === "function" ? renderNode : (node => node);
  if (!container) return;

  if (list.length > initialCount) {
    let batchDone = false;
    let stopFrames = null;
    const clearHandle = () => {
      if (cancelTarget && cancelTarget[cancelProp] === cancelCurrentBatch) {
        cancelTarget[cancelProp] = null;
      }
    };
    const handleComplete = () => {
      batchDone = true;
      clearHandle();
      if (typeof onComplete === "function") onComplete();
    };
    const cancelCurrentBatch = () => {
      if (stopFrames) stopFrames();
      if (!batchDone && typeof onCancel === "function") onCancel();
    };
    if (cancelTarget) cancelTarget[cancelProp] = cancelCurrentBatch;
    if (container.children.length === 0) {
      stopFrames = appendNodesInFrames(container, list, {
        initialCount,
        chunkSize,
        frameBudgetMs,
        renderNode: materialize,
        onComplete: handleComplete
      });
    } else {
      const initialNodes = list.slice(0, initialCount).map(materialize);
      if (typeof reconcile === "function") reconcile(container, initialNodes);
      stopFrames = appendNodesInFrames(container, list.slice(initialCount), {
        initialCount: 0,
        chunkSize,
        frameBudgetMs,
        renderNode: materialize,
        onComplete: handleComplete
      });
    }
    if (batchDone) clearHandle();
    return;
  }

  if (
    useFragmentWhenEmpty &&
    container.children.length === 0 &&
    typeof document !== "undefined" &&
    typeof document.createDocumentFragment === "function"
  ) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < list.length; i++) {
      const node = materialize(list[i], i);
      if (node) frag.appendChild(node);
    }
    container.appendChild(frag);
    if (typeof onComplete === "function") onComplete();
    return;
  }

  if (typeof reconcile === "function") {
    reconcile(container, list.map(materialize));
  }
  if (typeof onComplete === "function") onComplete();
}

export function reconcileDeedRowList(container, items, options = {}) {
  if (!container) return;
  const {
    getExistingHeaderKey = null,
    getExistingItemKey = null,
    buildSpecs = null,
    renderHeader = null,
    renderItem = null,
    initialCount = 10,
    chunkSize = 10,
    frameBudgetMs = 0,
    reconcile = null,
    cancelTarget = container,
    cancelProp = "_cancelBatch",
    useFragmentWhenEmpty = false,
    onCancel = null,
    onComplete = null
  } = options || {};

  const existingItems = new Map();
  const existingHeaders = new Map();
  const kids = container.children || [];
  for (let i = 0; i < kids.length; i++) {
    const child = kids[i];
    const itemKey = typeof getExistingItemKey === "function" ? getExistingItemKey(child) : "";
    if (itemKey) {
      existingItems.set(itemKey, child);
      continue;
    }
    const headerKey = typeof getExistingHeaderKey === "function" ? getExistingHeaderKey(child) : "";
    if (headerKey) {
      existingHeaders.set(headerKey, child);
    }
  }

  const takeExistingHeader = key => {
    if (!key) return null;
    const node = existingHeaders.get(key) || null;
    if (node) existingHeaders.delete(key);
    return node;
  };
  const takeExistingItem = key => {
    if (!key) return null;
    const node = existingItems.get(key) || null;
    if (node) existingItems.delete(key);
    return node;
  };

  const list = Array.isArray(items) ? items : [];
  const desiredSpecs = typeof buildSpecs === "function"
    ? (buildSpecs(list, { existingHeaders, existingItems, takeExistingHeader, takeExistingItem }) || [])
    : list.map(item => ({ type: "item", item, existing: null }));

  const materialize = (spec, idx) => {
    if (spec && spec.type === "header") {
      return typeof renderHeader === "function" ? renderHeader(spec, idx) : spec.existing || null;
    }
    return typeof renderItem === "function" ? renderItem(spec, idx) : spec?.existing || null;
  };

  reconcileNodesInFrames(container, desiredSpecs, {
    initialCount,
    chunkSize,
    frameBudgetMs,
    renderNode: materialize,
    reconcile,
    cancelTarget,
    cancelProp,
    useFragmentWhenEmpty,
    onCancel,
    onComplete
  });
}

export function createDeedFilterToolbarShell({ extraClass = "", placeholder = "", ariaLabel = "" } = {}) {
  const bar = document.createElement("div");
  bar.className = extraClass ? `w-drawer-toolbar ${extraClass}` : "w-drawer-toolbar";
  bar.innerHTML = `
      <div class="sbar w-drawer-search">
        ${ic("search", "s16")}
        <input type="search" class="w-drawer-search-input" placeholder="${placeholder}" aria-label="${ariaLabel}">
        <button type="button" class="icon-btn sl w-drawer-clear-btn" aria-label="مسح البحث" title="مسح" hidden>${ic("close", "s16")}</button>
      </div>
      <button type="button" class="chip sl w-drawer-filter-chip" aria-pressed="false">المتبقي فقط</button>
    `;
  return bar;
}

export function ensureSharedShell() {
  ensureNotifPopover();
  if (typeof document === "undefined" || document.body?.dataset?.page !== "aml") {
    ensureModalRoot();
  }
  initChromeHeightSync();
  armLazyFocusScrollGuard();
}

Object.assign(coreHooks, {
  isDesktopViewport,
  subscribeDesktopViewport
});

const SOLAR_RANGE_KEY_RE = /^(\d{1,2})-(\d{1,2})(?:\.\.|_|to)(\d{1,2})-(\d{1,2})$/;
const solarRangeCache = new WeakMap();

export function hasSolarRangeBounds(obj) {
  return Boolean(
    obj &&
    typeof obj.start_month === "number" &&
    typeof obj.start_day === "number" &&
    typeof obj.end_month === "number" &&
    typeof obj.end_day === "number"
  );
}

function getSolarRangeEntries(solarRange) {
  if (!solarRange || typeof solarRange !== "object") return [];
  const cached = solarRangeCache.get(solarRange);
  if (cached) return cached;
  const out = [];
  if (Array.isArray(solarRange)) {
    for (let i = 0; i < solarRange.length; i++) {
      const r = solarRange[i];
      if (hasSolarRangeBounds(r)) {
        out.push({ startMonth: r.start_month, startDay: r.start_day, endMonth: r.end_month, endDay: r.end_day, bucket: r });
      }
    }
  } else {
    for (const [key, val] of Object.entries(solarRange)) {
      if (!val || typeof val !== "object") continue;
      if (hasSolarRangeBounds(val)) {
        out.push({ startMonth: val.start_month, startDay: val.start_day, endMonth: val.end_month, endDay: val.end_day, bucket: val });
      } else {
        const mRange = SOLAR_RANGE_KEY_RE.exec(key);
        if (mRange) {
          out.push({
            startMonth: Number(mRange[1]),
            startDay: Number(mRange[2]),
            endMonth: Number(mRange[3]),
            endDay: Number(mRange[4]),
            bucket: val
          });
        }
      }
    }
  }
  solarRangeCache.set(solarRange, out);
  return out;
}

export function isInSolarRange(gMonth, gDay, startMonth, startDay, endMonth, endDay) {
  if (
    !Number.isInteger(gMonth) || !Number.isInteger(gDay) ||
    typeof startMonth !== "number" || typeof startDay !== "number" ||
    typeof endMonth !== "number" || typeof endDay !== "number"
  ) {
    return false;
  }
  const cur = gMonth * 100 + gDay;
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  return start <= end ? (cur >= start && cur <= end) : (cur >= start || cur <= end);
}

function appendUniqueIds(target, seen, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

export function lookupDayBucketIds(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const eveIds = [];
  const dayIds = [];
  const occasionEveIds = [];
  const occasionDayIds = [];
  if (!buckets || typeof buckets !== "object") {
    return { eveIds, dayIds, occasionEveIds, occasionDayIds };
  }
  const eveSeen = new Set();
  const daySeen = new Set();
  const occEveSeen = new Set();
  const occDaySeen = new Set();
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;

  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const collect = (bucketObj, intoEve, intoDay, isOccasion = true) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) {
      appendUniqueIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
      if (isOccasion) appendUniqueIds(occasionEveIds, occEveSeen, bucketObj.eve_after_sunset);
    }
    if (intoDay) {
      appendUniqueIds(dayIds, daySeen, bucketObj.daytime);
      if (isOccasion) appendUniqueIds(occasionDayIds, occDaySeen, bucketObj.daytime);
    }
  };

  if (hasHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${m}-${d}`], true, true, true);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(m)], true, true, true);
    if (isLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(m)], true, true, true);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(d)], true, true, true);
    if (isLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, true, true, true);
  }

  if (buckets.weekday) {
    if (Number.isInteger(eveDow)) collect(buckets.weekday[String(eveDow)], true, false, false);
    if (Number.isInteger(dow)) collect(buckets.weekday[String(dow)], false, true, false);
  }

  if (hasHijri) {
    if (buckets.hijri_month_weekday) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday[`${m}-${eveDow}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday[`${m}-${dow}`], false, true, true);
    }
    if (buckets.hijri_month_weekday_occ && occ != null) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday_occ[`${m}-${eveDow}-${occ}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday_occ[`${m}-${dow}-${occ}`], false, true, true);
    }
  }

  if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${gMonth}-${gDay}`], true, true, true);
    if (buckets.solar_month) collect(buckets.solar_month[String(gMonth)], true, true, true);
    if (buckets.solar_range) {
      const ranges = getSolarRangeEntries(buckets.solar_range);
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (isInSolarRange(gMonth, gDay, r.startMonth, r.startDay, r.endMonth, r.endDay)) {
          collect(r.bucket, true, true, true);
        }
      }
    }
  }

  return { eveIds, dayIds, occasionEveIds, occasionDayIds };
}

// --- Alert & Adhan Preferences Helpers (consolidated from alert-prefs.js) ---
const DETAIL_CACHE_NAME = "amli-details-v10";
const MAFATIH_DETAIL_IDB_WARM_KEY = "mafatih_detail_idb_warm_v1";
const ADHAN_AUDIO_CACHE = "amli-audio-v2";
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
});

function isSwControlledPage() {
  try {
    return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

let adhanCacheHandleSource = null;
let adhanCachePromise = null;

function resolveAdhanClipUrl(clipId) {
  const clip = ADHAN_CLIPS[clipId] || null;
  if (!clip || !clip.url) return null;
  try {
    const base = (typeof window !== "undefined" && window.location && window.location.href)
      ? window.location.href
      : "https://amli.local/";
    return new URL(clip.url, base).href;
  } catch {
    return clip.url;
  }
}

function openAdhanAudioCache() {
  const cachesApi = typeof caches !== "undefined" ? caches : null;
  if (!cachesApi || typeof cachesApi.open !== "function") {
    adhanCacheHandleSource = null;
    adhanCachePromise = null;
    return Promise.resolve(null);
  }
  if (adhanCacheHandleSource !== cachesApi || !adhanCachePromise) {
    adhanCacheHandleSource = cachesApi;
    try {
      const pending = Promise.resolve(cachesApi.open(ADHAN_AUDIO_CACHE))
        .then(cache => {
          if (!cache && adhanCacheHandleSource === cachesApi && adhanCachePromise === pending) {
            adhanCacheHandleSource = null;
            adhanCachePromise = null;
          }
          return cache || null;
        })
        .catch(() => {
          if (adhanCacheHandleSource === cachesApi && adhanCachePromise === pending) {
            adhanCacheHandleSource = null;
            adhanCachePromise = null;
          }
          return null;
        });
      adhanCachePromise = pending;
    } catch {
      adhanCacheHandleSource = null;
      adhanCachePromise = null;
      return Promise.resolve(null);
    }
  }
  return adhanCachePromise;
}

async function isAdhanClipCached(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  const cache = resolved ? await openAdhanAudioCache() : null;
  if (!cache) return false;
  try {
    return Boolean(await cache.match(resolved));
  } catch {
    return false;
  }
}
const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);
const OBLIGATORY_CLICK_ADHAN_SET = new Set(["subh", ...OBLIGATORY_ALERT_SOUND_KEYS]);
const EXCUSED_MUTE_STATION_IDS = new Set([...OBLIGATORY_CLICK_ADHAN_SET, "imsak", "iftar"]);
const DUA_ALERT_STATION_IDS = new Set(["eve_deeds", "morning_deeds", "sahar", "ghuroob", "iftar"]);
const VALID_PRE_ALERT_OFFSETS = Object.freeze(
  Array.from(VALID_PRE_ALERT_MINUTES).filter(n => n > 0).sort((a, b) => a - b)
);

const HIJRI_OCCASION_TITLE = "إعمالي — تذكير بمناسبة هجرية";

const MAJOR_HIJRI_OCCASION_MAP = new Map([
  [1, 1, "day", "رأس السنة الهجرية"],
  [1, 10, "day", "يوم عاشوراء — شهادة الإمام الحسين عليه السلام"],
  [2, 20, "day", "أربعينية الإمام الحسين عليه السلام"],
  [3, 17, "day", "المولد النبوي الشريف ومولد الإمام الصادق عليه السلام"],
  [6, 20, "day", "ولادة السيدة فاطمة الزهراء عليها السلام"],
  [7, 13, "day", "ولادة الإمام علي بن أبي طالب عليه السلام"],
  [7, 27, "day", "يوم المبعث النبوي الشريف"],
  [8, 15, "eve", "ليلة النصف من شعبان — ولادة الإمام المهدي عجل الله فرجه"],
  [9, 1, "eve", "حلول شهر رمضان المبارك"],
  [9, 19, "eve", "ليلة القدر الأولى"],
  [9, 21, "eve", "ليلة القدر الثانية وشهادة الإمام علي عليه السلام"],
  [9, 23, "eve", "ليلة القدر الثالثة"],
  [10, 1, "day", "عيد الفطر المبارك"],
  [11, 25, "day", "يوم دحو الأرض"],
  [12, 9, "day", "يوم عرفة"],
  [12, 10, "day", "عيد الأضحى المبارك"],
  [12, 18, "day", "عيد الغدير الأغر"],
  [12, 24, "day", "يوم المباهلة"]
].map(([month, day, phase, name]) => [`${month}-${day}`, { month, day, phase, name }]));

function buildHijriOccasionFocusUrl(occasionKey, occasionPhase) {
  const key = typeof occasionKey === "string" ? occasionKey.trim() : "";
  const phase = occasionPhase === "eve" || occasionPhase === "day" ? occasionPhase : "";
  if (!key && !phase) return "/?focus=daily-deeds";
  const params = new URLSearchParams();
  params.set("focus", "occasion");
  if (key) params.set("occ", key);
  if (phase) params.set("phase", phase);
  return `/?${params.toString()}`;
}

function hasHijriOccasionForPair(dayHijri, nextNightHijri) {
  const dayOcc = dayHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
  if (dayOcc && dayOcc.phase === "day") return true;
  const eveOcc = nextNightHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
  return Boolean(eveOcc && eveOcc.phase === "eve");
}

function resolveHijriOccasionsForDay({ dayHijri = null, nextNightHijri = null, pt = null } = {}) {
  if (!pt) return [];
  const out = [];
  const dayOcc = dayHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
  if (dayOcc && dayOcc.phase === "day") {
    const time = isValidDateObj(pt.sunrise)
      ? new Date(pt.sunrise.getTime() + 30 * 60000)
      : (isValidDateObj(pt.fajr) ? new Date(pt.fajr.getTime() + 60 * 60000) : null);
    if (isValidDateObj(time)) {
      out.push({
        id: `hijri_occ_${dayOcc.month}_${dayOcc.day}`,
        month: dayOcc.month,
        day: dayOcc.day,
        occasionKey: `${dayOcc.month}-${dayOcc.day}`,
        occasionPhase: "day",
        name: dayOcc.name,
        time,
        isEve: false,
        nightStart: null
      });
    }
  }
  const eveOcc = nextNightHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
  if (eveOcc && eveOcc.phase === "eve" && isValidDateObj(pt.maghrib)) {
    out.push({
      id: `hijri_occ_${eveOcc.month}_${eveOcc.day}`,
      month: eveOcc.month,
      day: eveOcc.day,
      occasionKey: `${eveOcc.month}-${eveOcc.day}`,
      occasionPhase: "eve",
      name: eveOcc.name,
      time: new Date(pt.maghrib.getTime() + 15 * 60000),
      isEve: true,
      nightStart: pt.maghrib
    });
  }
  return out;
}

function buildHijriOccasionNotificationPayload({
  stationId = "",
  stationName = "",
  month = 0,
  day = 0,
  occasionKey = "",
  occasionPhase = ""
} = {}) {
  let occMonth = Number(month) || 0;
  let occDay = Number(day) || 0;
  let occ = null;
  if ((!occMonth || !occDay) && typeof stationId === "string") {
    const m = /^hijri_occ_(\d+)_(\d+)$/.exec(stationId);
    if (m) {
      occMonth = Number(m[1]);
      occDay = Number(m[2]);
    }
  }
  if ((!occMonth || !occDay) && typeof occasionKey === "string") {
    const m = /^(\d+)-(\d+)$/.exec(occasionKey.trim());
    if (m) {
      occMonth = Number(m[1]);
      occDay = Number(m[2]);
    }
  }
  if (occMonth > 0 && occDay > 0) {
    occ = MAJOR_HIJRI_OCCASION_MAP.get(`${occMonth}-${occDay}`) || null;
    if (occ) {
      occMonth = occ.month;
      occDay = occ.day;
    }
  }
  const resolvedKey = (typeof occasionKey === "string" && occasionKey.trim())
    || (occMonth > 0 && occDay > 0 ? `${occMonth}-${occDay}` : "");
  const resolvedPhase = (occasionPhase === "eve" || occasionPhase === "day")
    ? occasionPhase
    : (occ?.phase || "day");
  const resolvedName = (typeof stationName === "string" && stationName.trim())
    ? stationName.trim()
    : (occ?.name || "");
  const monthName = occMonth >= 1 && occMonth <= 12 ? (HIJRI_MONTHS[occMonth - 1] || "") : "";
  const dateLabel = occDay > 0 && monthName ? `${occDay} ${monthName}` : "";
  const body = dateLabel
    ? `${resolvedName} (${dateLabel}) — اضغط لاستعراض الأعمال المستحبة`
    : `${resolvedName} — اضغط لاستعراض الأعمال المستحبة`;
  return {
    title: HIJRI_OCCASION_TITLE,
    body,
    url: buildHijriOccasionFocusUrl(resolvedKey, resolvedPhase),
    occasionKey: resolvedKey,
    occasionPhase: resolvedPhase,
    dateLabel,
    alertKind: "dua"
  };
}

const isValidHijriYM = (y, m) => Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12;
const isValidHijriObj = o => Boolean(o && typeof o === "object" && isValidHijriYM(o.year, o.month) && Number.isInteger(o.day) && o.day >= 1 && o.day <= 30);

function parseIntlDigits(raw) {
  const ascii = normalizeUiDigits(raw ?? "").replace(/[^\d]/g, "");
  return ascii ? Number.parseInt(ascii, 10) : NaN;
}

function createIntlUmmAlQuraEngine() {
  const UAQ_Y0 = 1440, UAQ_D0 = 17785, UAQ_MASKS = [0x2ba,0x5b5,0x5aa,0xd55,0xa9a,0x92e,0x26e,0x55d,0xada,0x6d4,0x6a5,0xb27,0xa4d,0x4ad,0x56d,0xb5a,0x754,0xf49,0xe92,0xd26,0xa56];
  const UAQ_Y1 = UAQ_Y0 + UAQ_MASKS.length - 1, UAQ_YS = new Int32Array(UAQ_MASKS.length + 1);
  let _d = UAQ_D0;
  for (let i = 0; i < UAQ_MASKS.length; i++) {
    UAQ_YS[i] = _d;
    for (let m = 0; m < 12; m++) _d += (UAQ_MASKS[i] & (1 << m)) ? 30 : 29;
  }
  const UAQ_D1 = (UAQ_YS[UAQ_MASKS.length] = _d);
  const MEAN_LUNAR_MONTH = 29.530588853, REF_YEAR = 1448, REF_UTC_DAY = Math.floor(Date.UTC(2026, 5, 16) / DAY_MS);
  const monthStartCache = new Map(), monthLenCache = new Map(), utcDayCache = new Map();
  let initialized = false, formatter = null, supportedFlag = false;
  function formatUtcDayRaw(utcDay) {
    if (!formatter) return null;
    try {
      const parts = formatter.formatToParts(new Date(utcDay * DAY_MS + 43200000));
      let year = NaN, month = NaN, day = NaN;
      for (const p of parts) {
        if (p.type === "year") year = parseIntlDigits(p.value);
        else if (p.type === "month") month = parseIntlDigits(p.value);
        else if (p.type === "day") day = parseIntlDigits(p.value);
      }
      const res = { year, month, day };
      return isValidHijriObj(res) && year >= 1300 && year <= 1600 ? res : null;
    } catch { return null; }
  }
  function ensureInitialized() {
    if (initialized) return;
    initialized = true;
    try {
      if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
        const c = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
        if (c.resolvedOptions?.().calendar === "islamic-umalqura" && typeof c.formatToParts === "function") formatter = c;
      }
    } catch { formatter = null; }
    const probeUtcDay = Math.floor(Date.UTC(2026, 11, 10) / DAY_MS);
    const probe = formatUtcDayRaw(probeUtcDay);
    if (probe) utcDayCache.set(probeUtcDay, probe);
    supportedFlag = Boolean(probe);
  }
  function formatUtcDay(utcDay) {
    ensureInitialized();
    if (!supportedFlag) return null;
    if (utcDayCache.has(utcDay)) return utcDayCache.get(utcDay);
    const res = formatUtcDayRaw(utcDay);
    if (utcDayCache.size >= 256) utcDayCache.clear();
    utcDayCache.set(utcDay, res);
    return res;
  }
  function fromGregorian(gy, gm, gd) {
    const utcDay = Math.floor(Date.UTC(gy, gm - 1, gd) / DAY_MS);
    if (utcDay >= UAQ_D0 && utcDay < UAQ_D1) {
      let lo = 0, hi = UAQ_MASKS.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (UAQ_YS[mid] <= utcDay) lo = mid; else hi = mid - 1; }
      const mask = UAQ_MASKS[lo];
      let rem = utcDay - UAQ_YS[lo];
      for (let m = 1; m <= 12; m++) {
        const len = (mask & (1 << (m - 1))) ? 30 : 29;
        if (rem < len) return { year: UAQ_Y0 + lo, month: m, day: rem + 1 };
        rem -= len;
      }
    }
    ensureInitialized();
    return supportedFlag ? formatUtcDay(utcDay) : null;
  }
  function getMonthStartUtcDay(y, m) {
    if (!isValidHijriYM(y, m)) return null;
    if (y >= UAQ_Y0 && y <= UAQ_Y1) {
      const i = y - UAQ_Y0, mask = UAQ_MASKS[i];
      let d = UAQ_YS[i];
      for (let k = 0; k < m - 1; k++) d += (mask & (1 << k)) ? 30 : 29;
      return d;
    }
    ensureInitialized();
    if (!supportedFlag) return null;
    const key = `${y}-${m}`;
    if (monthStartCache.has(key)) return monthStartCache.get(key);
    let cur = Math.round(REF_UTC_DAY + ((y - REF_YEAR) * 12 + (m - 1)) * MEAN_LUNAR_MONTH);
    for (let step = 0; step < 40; step++) {
      const h = formatUtcDay(cur);
      if (!h) { monthStartCache.set(key, null); return null; }
      if (h.year === y && h.month === m) { if (h.day === 1) { monthStartCache.set(key, cur); return cur; } cur -= (h.day - 1); continue; }
      let jump = Math.round((y - h.year) * 354.367 + (m - h.month) * MEAN_LUNAR_MONTH + (1 - h.day));
      cur += jump || ((h.year < y || (h.year === y && h.month < m)) ? 1 : -1);
    }
    monthStartCache.set(key, null);
    return null;
  }
  function getMonthLength(y, m) {
    if (!isValidHijriYM(y, m)) return null;
    if (y >= UAQ_Y0 && y <= UAQ_Y1) return (UAQ_MASKS[y - UAQ_Y0] & (1 << (m - 1))) ? 30 : 29;
    ensureInitialized();
    if (!supportedFlag) return null;
    const key = `${y}-${m}`;
    if (monthLenCache.has(key)) return monthLenCache.get(key);
    const startUtcDay = getMonthStartUtcDay(y, m), day30 = startUtcDay !== null ? formatUtcDay(startUtcDay + 29) : null;
    if (!day30) return null;
    const len = (day30.year === y && day30.month === m && day30.day === 30) ? 30 : 29;
    monthLenCache.set(key, len);
    const nextKey = `${m === 12 ? y + 1 : y}-${m === 12 ? 1 : m + 1}`;
    if (!monthStartCache.has(nextKey)) monthStartCache.set(nextKey, startUtcDay + len);
    return len;
  }
  return {
    get supported() { return true; },
    get engine() { return "islamic-umalqura"; },
    fromGregorian, getMonthStartUtcDay, getMonthLength
  };
}

const HIJRI_INTL = createIntlUmmAlQuraEngine();
Object.defineProperty(HIJRI_CONFIG, "calendarEngine", {
  get() { return HIJRI_INTL.engine; },
  enumerable: true,
  configurable: true
});

function tabularHijriMonthLen(y, m) {
  const override = HIJRI_CONFIG.monthLengths?.[`${y}-${m}`];
  if (override) return override;
  if (m === 12 && ((((11 * y + 14) % 30) + 30) % 30) < 11) return 30;
  return m % 2 === 1 ? 30 : 29;
}

function monthLen(y, m) {
  const intlLen = HIJRI_INTL.getMonthLength(y, m);
  return (intlLen === 29 || intlLen === 30) ? intlLen : tabularHijriMonthLen(y, m);
}

const HIJRI_SIGNED_INT_RE = /^[+-]?\d+$/;
const HIJRI_CIVIL_CACHE_MAX = 512;
const hijriCivilDateCache = new Map();

function normalizeHijriOffset(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= HIJRI_OFFSET_MIN && val <= HIJRI_OFFSET_MAX ? val : 0;
  }
  const str = String(val ?? "").trim();
  if (!HIJRI_SIGNED_INT_RE.test(str)) return 0;
  const parsed = Number.parseInt(str, 10);
  if (!Number.isInteger(parsed) || parsed < HIJRI_OFFSET_MIN || parsed > HIJRI_OFFSET_MAX) return 0;
  return parsed;
}

function addHijriDays(h, delta) {
  let { year, month, day } = h, len;
  day += delta;
  while (day > (len = monthLen(year, month))) { day -= len; if (++month > 12) { month = 1; year++; } }
  while (day < 1) { if (--month < 1) { month = 12; year--; } day += monthLen(year, month); }
  return { year, month, day };
}

function resolveHijriCivilDate(gy, gm, gd) {
  if (!Number.isInteger(gy) || !Number.isInteger(gm) || !Number.isInteger(gd)) return null;
  const cacheKey = `${gy}-${gm < 10 ? "0" : ""}${gm}-${gd < 10 ? "0" : ""}${gd}`;
  if (hijriCivilDateCache.has(cacheKey)) {
    const hit = hijriCivilDateCache.get(cacheKey);
    return hit ? { year: hit.year, month: hit.month, day: hit.day } : null;
  }
  let res = HIJRI_INTL.fromGregorian(gy, gm, gd);
  if (!res) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(HIJRI_CONFIG.anchorGregorian || ""));
    const anchor = HIJRI_CONFIG.anchorHijri;
    if (m && anchor) {
      const ay = Number(m[1]);
      const am = Number(m[2]);
      const ad = Number(m[3]);
      const delta = Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(ay, am - 1, ad)) / DAY_MS);
      res = addHijriDays(anchor, delta);
    }
  }
  if (hijriCivilDateCache.size >= HIJRI_CIVIL_CACHE_MAX) {
    hijriCivilDateCache.clear();
  }
  hijriCivilDateCache.set(cacheKey, res ? { year: res.year, month: res.month, day: res.day } : null);
  return res ? { year: res.year, month: res.month, day: res.day } : null;
}

function resolveShiftedHijriCivilDate(gy, gm, gd, hijriOffset = 0) {
  const base = resolveHijriCivilDate(gy, gm, gd);
  if (!base) return null;
  const offset = normalizeHijriOffset(hijriOffset);
  return offset ? addHijriDays(base, offset) : base;
}

function computeShuruqStart(dayPt) {
  if (!dayPt || !isValidDateObj(dayPt.sunrise)) return null;
  const raw = new Date(dayPt.sunrise.getTime() + 15 * 60000);
  if (isValidDateObj(dayPt.dhuhr)) {
    return new Date(Math.min(raw.getTime(), dayPt.dhuhr.getTime()));
  }
  return raw;
}

function spanOffsetDate(startDate, startMs, endMs, spanMs, minSpanMins, offsetMins, ratio) {
  return spanMs > minSpanMins * 60000
    ? new Date(startMs + offsetMins * 60000)
    : new Date(Math.min(endMs, startMs + Math.floor(spanMs * ratio)));
}

function computeNafilahStartTimes({
  dayPt = null,
  eveningPt = dayPt,
  eveningSunnah = null,
  showAsrFadila = false,
  showIshaOpt = false,
  ishaStart = null,
  endOfNight = null
} = {}) {
  let nafila_fajr = null;
  if (dayPt && isValidDateObj(dayPt.fajr) && isValidDateObj(dayPt.sunrise)) {
    const fajrMs = dayPt.fajr.getTime();
    const sunriseMs = dayPt.sunrise.getTime();
    nafila_fajr = spanOffsetDate(dayPt.fajr, fajrMs, sunriseMs, Math.max(0, sunriseMs - fajrMs), 2, 2, 0.1);
  }
  const nafila_dhuhr = dayPt && isValidDateObj(dayPt.dhuhr) ? dayPt.dhuhr : null;
  let nafila_asr = null;
  if (dayPt && isValidDateObj(dayPt.dhuhr)) {
    if (showAsrFadila && isValidDateObj(dayPt.asr)) {
      nafila_asr = new Date(Math.max(dayPt.dhuhr.getTime(), dayPt.asr.getTime() - 20 * 60000));
    } else if (isValidDateObj(dayPt.sunset)) {
      nafila_asr = new Date(Math.min(dayPt.dhuhr.getTime() + 15 * 60000, dayPt.sunset.getTime()));
    }
  }
  const evPt = eveningPt || dayPt;
  let nafila_maghrib = null;
  let ghufayla = null;
  if (evPt && isValidDateObj(evPt.maghrib) && isValidDateObj(evPt.isha)) {
    const maghribMs = evPt.maghrib.getTime();
    const ishaMs = evPt.isha.getTime();
    const maghribToIshaMs = Math.max(0, ishaMs - maghribMs);
    nafila_maghrib = spanOffsetDate(evPt.maghrib, maghribMs, ishaMs, maghribToIshaMs, 20, 12, 0.4);
    ghufayla = spanOffsetDate(evPt.maghrib, maghribMs, ishaMs, maghribToIshaMs, 20, 20, 0.6);
  }
  const resolvedIshaStart = isValidDateObj(ishaStart)
    ? ishaStart
    : (evPt ? (showIshaOpt ? evPt.isha : evPt.maghrib) : null);
  const resolvedEndOfNight = isValidDateObj(endOfNight)
    ? endOfNight
    : (eveningSunnah?.middleOfTheNight || null);
  let watira = null;
  if (isValidDateObj(resolvedIshaStart) && isValidDateObj(resolvedEndOfNight)) {
    const ishaStartMs = resolvedIshaStart.getTime();
    const endOfNightMs = resolvedEndOfNight.getTime();
    watira = spanOffsetDate(resolvedIshaStart, ishaStartMs, endOfNightMs, Math.max(0, endOfNightMs - ishaStartMs), 14, 14, 0.35);
  }
  return { nafila_fajr, nafila_dhuhr, nafila_asr, nafila_maghrib, ghufayla, watira };
}

const PUSH_STATIONS = Object.freeze([
  Object.freeze({ id: "subh", prefKey: "fajr", name: "صلاة الصبح", source: "pt", prop: "fajr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "shuruq", prefKey: "shuruq", name: "الشروق", source: "computed", prop: "shuruq", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "dhuhr", prefKey: "dhuhr", name: "صلاة الظهر", source: "pt", prop: "dhuhr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "asr", prefKey: "asr", name: "صلاة العصر", source: "pt", prop: "asr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "maghrib", prefKey: "maghrib", name: "صلاة المغرب", source: "pt", prop: "maghrib", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "isha", prefKey: "isha", name: "صلاة العشاء", source: "pt", prop: "isha", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "midnight", prefKey: "midnight", name: "منتصف الليل الشرعي", source: "sunnah", prop: "middleOfTheNight", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "layl", prefKey: "nightPrayer", name: "صلاة الليل", source: "sunnah", prop: "nightPrayer", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "imsak", prefKey: "imsak", recTopicStationId: "imsak_rec", name: "الإمساك", source: "fasting", prop: "fajr", offsetMinutes: -10, isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "iftar", prefKey: "iftar", recTopicStationId: "iftar_rec", name: "الإفطار", source: "fasting", prop: "maghrib", offsetMinutes: 0, isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "nafila_fajr", prefKey: "extraStations", topicStationId: "deeds", name: "نافلة الفجر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_dhuhr", prefKey: "extraStations", topicStationId: "deeds", name: "نافلة الظهر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_asr", prefKey: "extraStations", topicStationId: "deeds", name: "نافلة العصر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_maghrib", prefKey: "extraStations", topicStationId: "deeds", name: "نافلة المغرب", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "watira", prefKey: "extraStations", topicStationId: "deeds", name: "صلاة الوتيرة", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "deeds", prefKey: "extraStations", name: "الأعمال المستحبة", source: "deeds", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "hijri_occasion", prefKey: "hijriOccasions", name: "المناسبات الهجرية", source: "hijri", isAdhan: false, supportsPreAlert: false })
]);

function getDeedSlotKey(fireDateOrMs) {
  const ms = fireDateOrMs instanceof Date ? fireDateOrMs.getTime() : Number(fireDateOrMs);
  if (!Number.isFinite(ms)) return "";
  return String(Math.floor(Math.round(ms / 1000) / 60));
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
}

function matchesHijriDateSpec(spec, h, mLen, dow) {
  if (!spec || !h) return false;
  if (Number.isInteger(spec.hijri_month) && h.month !== spec.hijri_month) return false;
  if (Array.isArray(spec.weekdays)) {
    if (!Number.isInteger(dow) || !spec.weekdays.includes(dow)) return false;
    if (Number.isInteger(spec.weekday_occurrence)) {
      return Math.floor((h.day - 1) / 7) + 1 === spec.weekday_occurrence;
    }
    return true;
  }
  if (spec.all_month === true) return Number.isInteger(spec.hijri_month) && h.month === spec.hijri_month;
  if (spec.hijri_last_day === true) return Number.isInteger(mLen) && h.day === mLen;
  if (Number.isInteger(spec.hijri_day)) return h.day === spec.hijri_day;
  if (Array.isArray(spec.hijri_days)) return spec.hijri_days.includes(h.day);
  if (spec.hijri_day_range && typeof spec.hijri_day_range === "object") {
    const start = Number(spec.hijri_day_range.start);
    const end = Number(spec.hijri_day_range.end);
    return Number.isFinite(start) && Number.isFinite(end) && h.day >= start && h.day <= end;
  }
  return false;
}

function matchesHijriDateList(list, h, mLen, dow) {
  if (!Array.isArray(list) || !list.length || !h) return false;
  for (let i = 0; i < list.length; i++) {
    if (matchesHijriDateSpec(list[i], h, mLen, dow)) return true;
  }
  return false;
}

function resolveBaseAnchorDate(anchor, pt, sunnah) {
  if (!pt) return null;
  switch (anchor) {
    case "fajr": return isValidDateObj(pt.fajr) ? pt.fajr : null;
    case "sunrise": return isValidDateObj(pt.sunrise) ? pt.sunrise : null;
    case "dhuhr": return isValidDateObj(pt.dhuhr) ? pt.dhuhr : null;
    case "asr": return isValidDateObj(pt.asr) ? pt.asr : null;
    case "sunset": return isValidDateObj(pt.sunset) ? pt.sunset : null;
    case "maghrib": return isValidDateObj(pt.maghrib) ? pt.maghrib : null;
    case "isha": return isValidDateObj(pt.isha) ? pt.isha : null;
    case "midnight": return isValidDateObj(sunnah?.middleOfTheNight) ? sunnah.middleOfTheNight : null;
    case "last_third": return isValidDateObj(sunnah?.lastThirdOfTheNight) ? sunnah.lastThirdOfTheNight : null;
    default: return null;
  }
}

function resolvePrayerTriggerStartOffset(ew) {
  const pos = ew?.trigger_position || "after";
  if (Number.isInteger(ew?.start_offset_mins)) {
    return pos === "before" ? (ew.start_offset_mins < 0 ? ew.start_offset_mins : -5) : ew.start_offset_mins;
  }
  if (pos === "before") return -5;
  if (pos === "during") return 0;
  return 10;
}

function resolveTimedDeedFireTimesForItem(it, pt, sunnah, { matchDay = true, matchNight = true, civilDow = null, nightDow = null } = {}) {
  const ew = it?.execution_window;
  if (!ew || !pt) return [];
  const out = [];
  const pushTime = (date, triggerKey, isNight) => {
    if (!isValidDateObj(date)) return;
    const slotKey = getDeedSlotKey(date);
    if (!slotKey) return;
    out.push({ time: date, slotKey, triggerKey: String(triggerKey || slotKey), isNight: Boolean(isNight) });
  };

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    if (matchDay && isValidDateObj(pt.sunrise) && isValidDateObj(pt.sunset)) {
      const daySpanMs = Math.max(3600000, pt.sunset.getTime() - pt.sunrise.getTime());
      const hourStepMs = daySpanMs / 12;
      const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
      const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
      pushTime(new Date(pt.sunrise.getTime() + hrIdx * hourStepMs + off * 60000), `dh${ew.day_hour}`, false);
    }
    return out;
  }

  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const off = resolvePrayerTriggerStartOffset(ew);
    for (let i = 0; i < ew.prayer_triggers.length; i++) {
      const trig = ew.prayer_triggers[i];
      const isNightTrig = trig === "maghrib" || trig === "isha";
      if (isNightTrig && !matchNight) continue;
      if (!isNightTrig && !matchDay) continue;
      const base = resolveBaseAnchorDate(trig, pt, sunnah);
      if (base) pushTime(new Date(base.getTime() + off * 60000), trig, isNightTrig);
    }
    return out;
  }

  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor) continue;
      if (w.phase === "night" && !matchNight) continue;
      if (w.phase === "day" && !matchDay) continue;
      const isNightWin = w.phase === "night" || w.start_anchor === "maghrib" || w.start_anchor === "isha" || w.start_anchor === "midnight" || w.start_anchor === "last_third" || (w.start_anchor === "sunset" && w.end_anchor === "next_fajr");
      if (Array.isArray(w.weekdays) && w.weekdays.length > 0) {
        const refDow = isNightWin ? nightDow : civilDow;
        if (Number.isInteger(refDow) && !w.weekdays.includes(refDow)) continue;
      }
      const base = resolveBaseAnchorDate(w.start_anchor, pt, sunnah);
      const off = Number.isInteger(w.start_offset_mins) ? w.start_offset_mins : 0;
      if (base) pushTime(new Date(base.getTime() + off * 60000), `${w.start_anchor}_${i}`, isNightWin);
    }
    return out;
  }

  const isEveAnchor = ew.is_eve === true || ew.phase === "night";
  const isNightDefault = isEveAnchor || ew.start_anchor === "maghrib" || ew.start_anchor === "isha" || ew.start_anchor === "midnight" || ew.start_anchor === "last_third" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr");
  if (isNightDefault && !matchNight) return out;
  if (!isNightDefault && !matchDay) return out;
  const anchor = (isEveAnchor && ew.start_anchor !== "last_third" && ew.start_anchor !== "maghrib" && ew.start_anchor !== "isha" && ew.start_anchor !== "midnight")
    ? "sunset"
    : ew.start_anchor;
  const base = resolveBaseAnchorDate(anchor, pt, sunnah);
  const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
  if (base) pushTime(new Date(base.getTime() + off * 60000), anchor || "deed", isNightDefault);
  return out;
}

function resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen) {
  if (!ew || typeof ew !== "object") return 0;
  let mask = 0;
  const rec = ew.recurrence;
  if (rec === "daily") {
    return 3;
  }
  if (rec === "weekly") {
    const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
    const hasWeekdays = Array.isArray(ew.weekdays) && ew.weekdays.length > 0;
    const hasDates = Array.isArray(ew.dates) && ew.dates.length > 0;
    if (ewPhase === "day" || ewPhase === "both") {
      if (
        (Number.isInteger(civilDow) && hasWeekdays && ew.weekdays.includes(civilDow)) ||
        (hasDates && matchesHijriDateList(ew.dates, dayHijri, resolvedDayMLen, civilDow))
      ) {
        mask |= 1;
      }
    }
    if (ewPhase === "night" || ewPhase === "both" || ew.is_eve === true) {
      if (
        (Number.isInteger(resolvedNightDow) && hasWeekdays && ew.weekdays.includes(resolvedNightDow)) ||
        (hasDates && matchesHijriDateList(ew.dates, nextNightHijri, resolvedNightMLen, resolvedNightDow))
      ) {
        mask |= 2;
      }
    }
    return mask;
  }
  if (rec === "monthly" || rec === "annual") {
    const hasDates = Array.isArray(ew.dates) && ew.dates.length > 0;
    const isEveOnly = ew.is_eve === true || ew.phase === "night" || (
      ew.include_eve !== true &&
      ew.phase !== "both" &&
      ew.phase !== "day" &&
      ew.is_eve !== false &&
      isNocturnalAnchor(ew.start_anchor)
    );
    const includeEve = !isEveOnly && (ew.include_eve === true || ew.phase === "both");
    const hasExplicitEveDates = Array.isArray(ew.eve_dates) && ew.eve_dates.length > 0;
    if (!isEveOnly) {
      const matchedDay = hasDates
        ? matchesHijriDateList(ew.dates, dayHijri, resolvedDayMLen, civilDow)
        : matchesHijriDateSpec(ew, dayHijri, resolvedDayMLen, civilDow);
      if (matchedDay) mask |= 1;
    }
    if (hasExplicitEveDates) {
      if (matchesHijriDateList(ew.eve_dates, nextNightHijri, resolvedNightMLen, resolvedNightDow)) {
        mask |= 2;
      }
    } else if (isEveOnly || includeEve) {
      const matchedNight = hasDates
        ? matchesHijriDateList(ew.dates, nextNightHijri, resolvedNightMLen, resolvedNightDow)
        : matchesHijriDateSpec(ew, nextNightHijri, resolvedNightMLen, resolvedNightDow);
      if (matchedNight) mask |= 2;
    }
  }
  return mask;
}

function resolveTimedDeedPhaseMatch(ew, { dayHijri = null, nextNightHijri = null, civilDow = null, nightDow = null, dayMonthLen = null, nightMonthLen = null } = {}) {
  if (!ew || typeof ew !== "object") return { matchDay: false, matchNight: false };
  const resolvedNightDow = Number.isInteger(nightDow) ? nightDow : (Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null);
  const resolvedDayMLen = Number.isInteger(dayMonthLen)
    ? dayMonthLen
    : (dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30);
  const resolvedNightMLen = Number.isInteger(nightMonthLen)
    ? nightMonthLen
    : (nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30);
  const mask = resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen);
  return { matchDay: (mask & 1) !== 0, matchNight: (mask & 2) !== 0 };
}

function visitTimedDeedFireTimesMs(it, ew, pt, sunnah, matchDay, matchNight, civilDow, nightDow, onTrigger) {
  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    if (matchDay && isValidDateObj(pt.sunrise) && isValidDateObj(pt.sunset)) {
      const sunriseMs = pt.sunrise.getTime();
      const daySpanMs = Math.max(3600000, pt.sunset.getTime() - sunriseMs);
      const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
      const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
      const fireMs = sunriseMs + hrIdx * (daySpanMs / 12) + off * 60000;
      if (Number.isFinite(fireMs)) {
        onTrigger(it, fireMs, Math.floor(Math.round(fireMs / 1000) / 60));
      }
    }
    return;
  }

  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const offMs = resolvePrayerTriggerStartOffset(ew) * 60000;
    for (let i = 0; i < ew.prayer_triggers.length; i++) {
      const trig = ew.prayer_triggers[i];
      const isNightTrig = trig === "maghrib" || trig === "isha";
      if (isNightTrig ? !matchNight : !matchDay) continue;
      const base = resolveBaseAnchorDate(trig, pt, sunnah);
      if (base) {
        const fireMs = base.getTime() + offMs;
        onTrigger(it, fireMs, Math.floor(Math.round(fireMs / 1000) / 60));
      }
    }
    return;
  }

  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor) continue;
      if (w.phase === "night" && !matchNight) continue;
      if (w.phase === "day" && !matchDay) continue;
      const isNightWin = w.phase === "night" || w.start_anchor === "maghrib" || w.start_anchor === "isha" || w.start_anchor === "midnight" || w.start_anchor === "last_third" || (w.start_anchor === "sunset" && w.end_anchor === "next_fajr");
      if (Array.isArray(w.weekdays) && w.weekdays.length > 0) {
        const refDow = isNightWin ? nightDow : civilDow;
        if (Number.isInteger(refDow) && !w.weekdays.includes(refDow)) continue;
      }
      const base = resolveBaseAnchorDate(w.start_anchor, pt, sunnah);
      if (base) {
        const off = Number.isInteger(w.start_offset_mins) ? w.start_offset_mins : 0;
        const fireMs = base.getTime() + off * 60000;
        onTrigger(it, fireMs, Math.floor(Math.round(fireMs / 1000) / 60));
      }
    }
    return;
  }

  const isEveAnchor = ew.is_eve === true || ew.phase === "night";
  const isNightDefault = isEveAnchor || ew.start_anchor === "maghrib" || ew.start_anchor === "isha" || ew.start_anchor === "midnight" || ew.start_anchor === "last_third" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr");
  if (isNightDefault ? !matchNight : !matchDay) return;
  const anchor = (isEveAnchor && ew.start_anchor !== "last_third" && ew.start_anchor !== "maghrib" && ew.start_anchor !== "isha" && ew.start_anchor !== "midnight")
    ? "sunset"
    : ew.start_anchor;
  const base = resolveBaseAnchorDate(anchor, pt, sunnah);
  if (base) {
    const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const fireMs = base.getTime() + off * 60000;
    onTrigger(it, fireMs, Math.floor(Math.round(fireMs / 1000) / 60));
  }
}

function visitTimedDeedTriggersForDay(
  { items, schedule, dayHijri, nextNightHijri, civilDow, dayMonthLen, nightMonthLen },
  onTrigger
) {
  if (!Array.isArray(items) || !items.length || !schedule?.pt || typeof onTrigger !== "function") return;
  const pt = schedule.pt;
  const sunnah = schedule.sunnah || null;
  const nightDow = Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null;
  const resolvedDayMLen = Number.isInteger(dayMonthLen)
    ? dayMonthLen
    : (dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30);
  const resolvedNightMLen = Number.isInteger(nightMonthLen)
    ? nightMonthLen
    : (nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30);

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || it.schedule_mode !== "timed" || !it.execution_window || !it.id || !it.title) continue;
    const mask = resolveTimedDeedPhaseMask(
      it.execution_window,
      dayHijri,
      nextNightHijri,
      civilDow,
      nightDow,
      resolvedDayMLen,
      resolvedNightMLen
    );
    if (mask === 0) continue;
    visitTimedDeedFireTimesMs(
      it,
      it.execution_window,
      pt,
      sunnah,
      (mask & 1) !== 0,
      (mask & 2) !== 0,
      civilDow,
      nightDow,
      onTrigger
    );
  }
}

function resolveTimedDeedInstancesForDay({ items, schedule, dayHijri, nextNightHijri, civilDow, dayMonthLen, nightMonthLen }) {
  if (!Array.isArray(items) || !items.length || !schedule?.pt) return [];
  const pt = schedule.pt;
  const sunnah = schedule.sunnah || null;
  const nightDow = Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null;
  const out = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || it.schedule_mode !== "timed" || !it.execution_window || !it.id || !it.title) continue;
    const { matchDay, matchNight } = resolveTimedDeedPhaseMatch(it.execution_window, {
      dayHijri,
      nextNightHijri,
      civilDow,
      nightDow,
      dayMonthLen,
      nightMonthLen
    });

    if (!matchDay && !matchNight) continue;
    const fireTimes = resolveTimedDeedFireTimesForItem(it, pt, sunnah, { matchDay, matchNight, civilDow, nightDow });
    for (let j = 0; j < fireTimes.length; j++) {
      const ft = fireTimes[j];
      out.push({
        id: it.id,
        title: it.title,
        time: ft.time,
        slotKey: ft.slotKey,
        triggerKey: ft.triggerKey,
        isNight: ft.isNight,
        multiTrigger: fireTimes.length > 1
      });
    }
  }

  return out;
}

const PUSH_STATE_STORAGE_KEY = "mafatih_web_push_v1";
const PUSH_SYNC_SCHEMA_VERSION = 3;
const PUSH_SYNC_SIG_PREFIX = `v${PUSH_SYNC_SCHEMA_VERSION}|`;

function getStoredWebPushState() {
  const raw = readLocalStorageJson(PUSH_STATE_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    fcmToken: typeof raw.fcmToken === "string" ? raw.fcmToken : "",
    bucketId: typeof raw.bucketId === "string" ? raw.bucketId : "",
    bucketProof: typeof raw.bucketProof === "string" ? raw.bucketProof : "",
    topics: Array.isArray(raw.topics) ? raw.topics.filter(t => typeof t === "string" && t) : [],
    sig: typeof raw.sig === "string" ? raw.sig : "",
    endpoint: typeof raw.endpoint === "string" ? raw.endpoint : "",
    vapidPublicKey: typeof raw.vapidPublicKey === "string" ? raw.vapidPublicKey : "",
    updatedAt: Number(raw.updatedAt) || 0
  };
}

const DIRECT_ALERT_PREF_MAP = Object.freeze({
  subh: "fajr",
  shuruq: "shuruq",
  dhuhr: "dhuhr",
  asr: "asr",
  maghrib: "maghrib",
  isha: "isha",
  imsak: "imsak",
  iftar: "iftar",
  midnight: "midnight",
  layl: "nightPrayer"
});

const PRE_ALERT_MINUTE_FORMS = Object.freeze({
  one: "دقيقة واحدة",
  two: "دقيقتين",
  few: "دقائق",
  many: "دقيقة",
  other: "دقيقة"
});

function formatPreAlertBody(preAlertMinutes, stationName, formattedTime) {
  return `بعد ${formatArCount(preAlertMinutes, PRE_ALERT_MINUTE_FORMS)} يحين وقت ${stationName} (${formattedTime})`;
}

function resolveAlertKind(stationId, { isPreAlert = false, isHijriOccasion = false, isDeedAlert = false, fastingType = "", alertKind = "" } = {}) {
  if (alertKind === "adhan" || alertKind === "prayer" || alertKind === "dua") return alertKind;
  const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
  if (isHijriOccasion || isDeedAlert || rawId.startsWith("hijri_occ_") || rawId.startsWith("deed_") || rawId.startsWith("deeds_slot_") || DUA_ALERT_STATION_IDS.has(rawId)) return "dua";
  if (isPreAlert) return "prayer";
  if (OBLIGATORY_CLICK_ADHAN_SET.has(rawId)) return "adhan";
  if (rawId === "imsak" && fastingType === "obligatory") return "adhan";
  return "prayer";
}

function buildStationNotificationCopy({ stationId, stationName, formattedTime, isPreAlert = false, preAlertMinutes = 0, fastingType = "", isHijriOccasion = false }) {
  const pre = Boolean(isPreAlert);
  const preMins = Number(preAlertMinutes) || 0;
  const alertKind = resolveAlertKind(stationId, { isPreAlert: pre, isHijriOccasion, fastingType });
  const title = pre
    ? `إعمالي — تذكير قبل ${stationName}`
    : `إعمالي — ${stationName}`;
  const body = pre
    ? formatPreAlertBody(preMins, stationName, formattedTime)
    : `حان الآن وقت ${stationName} (${formattedTime})`;
  let url = "/";
  if (alertKind === "adhan" && stationId) {
    const qs = stationId === "imsak" && fastingType === "obligatory" ? "&fastingType=obligatory" : "";
    url = `/?playAdhan=${encodeURIComponent(stationId)}${qs}`;
  }
  return { title, body, url, alertKind };
}

function buildTimedDeedNotificationCopy({ deedId = "", deedTitle = "", formattedTime = "" } = {}) {
  const cleanTitle = typeof deedTitle === "string" ? deedTitle.trim() : "";
  const cleanId = deedId !== null && deedId !== undefined && String(deedId).trim() ? String(deedId).trim() : "";
  const cleanTime = typeof formattedTime === "string" ? formattedTime.trim() : "";
  return {
    title: cleanTitle ? `إعمالي — ${cleanTitle}` : "إعمالي — الأعمال المستحبة",
    body: cleanTitle
      ? (cleanTime ? `حان الآن وقت ${cleanTitle} (${cleanTime})` : `حان الآن وقت ${cleanTitle}`)
      : "حان الآن وقت الأعمال المستحبة",
    stationName: cleanTitle || "الأعمال المستحبة",
    url: cleanId ? `/aml?id=${cleanId}` : "/",
    alertKind: "dua"
  };
}

function isAdhanClipMode(mode) {
  return Boolean(mode && Object.hasOwn(ADHAN_CLIPS, mode));
}

function resolveStationSoundMode(stationId, prefs, opts = {}) {
  const effective = normalizeAlertPrefs(prefs);
  const kind = resolveAlertKind(stationId, opts);
  if (kind === "adhan") {
    const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
    const canonicalId = rawId === "subh" ? "fajr" : rawId;
    if (OBLIGATORY_ALERT_SOUND_SET.has(canonicalId)) {
      return effective.stationSoundModes[canonicalId] || effective.soundMode;
    }
    return effective.soundMode;
  }
  if (effective.soundMode === "off") return "off";
  if (kind === "dua") return "dua";
  return isAdhanClipMode(effective.soundMode) ? "prayer" : effective.soundMode;
}

function getReferencedAdhanClipIds(prefs) {
  const effective = normalizeAlertPrefs(prefs);
  const ids = new Set();
  if (isAdhanClipMode(effective.soundMode)) ids.add(effective.soundMode);
  for (const mode of Object.values(effective.stationSoundModes)) {
    if (isAdhanClipMode(mode)) ids.add(mode);
  }
  return ids;
}

// --- Qada Ledger Schema & Normalization (consolidated from qada-schema.js) ---
const QADA_CATEGORY_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"];
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);
const QADA_RECENT_LOG_MAX = 20;
const QADA_MAX_RECONCILED_DATES = 120;
const QADA_DAILY_PACE_MIN = 1;
const QADA_DAILY_PACE_MAX = 5;
const QADA_MAX_COUNT = 1000000;
const QADA_AUTO_ACCRUAL_MAX_DAYS = 7;

function isSafeQadaInt(val) {
  return Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
}

function isValidQadaPace(val) {
  return Number.isInteger(val) && val >= QADA_DAILY_PACE_MIN && val <= QADA_DAILY_PACE_MAX;
}

function clampQadaInt(val, max = QADA_MAX_COUNT) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function cloneQadaMap(src) {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) {
    const v = src?.[cat];
    out[cat] = Number.isInteger(v) && v >= 0 ? Math.min(QADA_MAX_COUNT, v) : 0;
  }
  return out;
}

function createDefaultQadaLedger() {
  const counts = {};
  const baselines = {};
  for (const id of QADA_CATEGORY_IDS) {
    counts[id] = 0;
    baselines[id] = 0;
  }
  return {
    counts,
    baselines,
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  };
}

function isQadaValidHijriKey(key) {
  if (typeof coreHooks.isValidHijriDateKey === "function") return coreHooks.isValidHijriDateKey(key);
  const str = String(key || "");
  return ISO_DATE_KEY_RE.test(str) && Number(str.slice(0, 4)) < 1900;
}

function sanitizeQadaLogEntry(entry) {
  if (!isPlainRecord(entry)) return null;
  const out = {
    type: typeof entry.type === "string" ? entry.type : "step",
    at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
    prevCounts: cloneQadaMap(entry.prevCounts),
    prevBaselines: cloneQadaMap(entry.prevBaselines),
    prevDailyPace: isValidQadaPace(entry.prevDailyPace) ? entry.prevDailyPace : 1
  };
  if (typeof entry.category === "string" && QADA_CATEGORY_SET.has(entry.category)) {
    out.category = entry.category;
  }
  if (Number.isInteger(entry.delta)) {
    out.delta = entry.delta;
  }
  if (Number.isInteger(entry.prayerDays) && entry.prayerDays >= 0) {
    out.prayerDays = entry.prayerDays;
  }
  if (Number.isInteger(entry.fastingDays) && entry.fastingDays >= 0) {
    out.fastingDays = entry.fastingDays;
  }
  return out;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!isPlainRecord(raw)) return base;
  const srcCounts = isPlainRecord(raw.counts) ? raw.counts : raw;
  const srcBaselines = isPlainRecord(raw.baselines) ? raw.baselines : null;
  for (const id of QADA_CATEGORY_IDS) {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  }
  if (isValidQadaPace(raw.dailyPace)) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    base.recentLog = raw.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }
  base.autoAccrualEnabled = raw.autoAccrualEnabled === true;
  base.lastReconciledDate = isQadaValidHijriKey(raw.lastReconciledDate) ? String(raw.lastReconciledDate) : "";
  const recSet = new Set();
  if (Array.isArray(raw.reconciledDates)) {
    for (const k of raw.reconciledDates) {
      if (isQadaValidHijriKey(k)) recSet.add(String(k));
    }
  }
  if (base.lastReconciledDate) recSet.add(base.lastReconciledDate);
  base.reconciledDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  if (base.reconciledDates.length) {
    const latestRec = base.reconciledDates[base.reconciledDates.length - 1];
    if (!base.lastReconciledDate || latestRec > base.lastReconciledDate) {
      base.lastReconciledDate = latestRec;
    }
  }
  return base;
}

function getQadaTotals(ledger = state.qadaLedger) {
  const norm = normalizeQadaLedger(ledger);
  const dailyPrayersTotal = OBLIGATORY_PRAYER_IDS.reduce((sum, id) => sum + (norm.counts[id] || 0), 0);
  const ayatTotal = norm.counts.ayat || 0;
  const prayersTotal = dailyPrayersTotal + ayatTotal;
  const fastingTotal = norm.counts.fasting || 0;
  return {
    dailyPrayersTotal,
    ayatTotal,
    prayersTotal,
    fastingTotal,
    grandTotal: prayersTotal + fastingTotal
  };
}

function getQadaTotalCount(ledger = state.qadaLedger) {
  return getQadaTotals(ledger).grandTotal;
}

coreHooks.normalizeQadaLedger = normalizeQadaLedger;

// --- Saved Deed Metadata Cache (consolidated from saved-deed-meta.js) ---
const SAVED_DEED_META_KEY = "mafatih_saved_deed_meta_v1";
const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeMetaKey(key) {
  return typeof key === "string" && key.length > 0 && !DANGEROUS_OBJECT_KEYS.has(key);
}

let _savedDeedMetaRaw = null;
let _savedDeedMetaParsed = null;

function resetSavedDeedMetaCache() {
  _savedDeedMetaRaw = null;
  _savedDeedMetaParsed = null;
}

registerStorageCacheResetListener(key => {
  if (key === null || key === SAVED_DEED_META_KEY) {
    resetSavedDeedMetaCache();
  }
});

function commitSavedDeedMetaCache(raw, clean) {
  _savedDeedMetaRaw = raw;
  const nextCache = Object.create(null);
  if (clean) Object.assign(nextCache, clean);
  _savedDeedMetaParsed = nextCache;
}

const SAVED_DEED_META_FIELDS = Object.freeze([
  { key: "id", kind: "positiveInt", required: true },
  { key: "title", kind: "trimString", required: true },
  { key: "type", kind: "rawString" },
  { key: "book", kind: "rawString" },
  { key: "main", kind: "rawString" },
  { key: "category", kind: "trimString" },
  { key: "about", kind: "trimString" },
  { key: "recurrence", kind: "trimString" },
  { key: "temporal", kind: "trimString" },
  { key: "tags", kind: "stringArray" },
  { key: "entry_kind", kind: "rawString" },
  { key: "requires_wudu", kind: "boolean" },
  { key: "canonical_id", kind: "positiveInt" }
]);

function normalizeSavedDeedMetaField(kind, raw) {
  switch (kind) {
    case "positiveInt": {
      const n = Number(raw);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    }
    case "rawString":
      return typeof raw === "string" && raw ? raw : undefined;
    case "trimString": {
      if (typeof raw !== "string") return undefined;
      const trimmed = raw.trim();
      return trimmed || undefined;
    }
    case "stringArray": {
      if (!Array.isArray(raw)) return undefined;
      const out = [];
      for (let i = 0; i < raw.length; i++) {
        const val = typeof raw[i] === "string" ? raw[i].trim() : "";
        if (val) out.push(val);
      }
      return out.length ? out : undefined;
    }
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    default:
      return undefined;
  }
}

function pickSavedDeedMeta(item) {
  if (!item || typeof item !== "object") return null;
  const out = {};
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind, required } = SAVED_DEED_META_FIELDS[i];
    const val = normalizeSavedDeedMetaField(kind, item[key]);
    if (val === undefined) {
      if (required) return null;
      continue;
    }
    out[key] = val;
  }
  return out;
}

function readSavedDeedMetaCache() {
  const raw = safeGetStorageItem(SAVED_DEED_META_KEY);
  if (raw === _savedDeedMetaRaw && _savedDeedMetaParsed) return _savedDeedMetaParsed;
  _savedDeedMetaRaw = raw;
  const out = Object.create(null);
  if (!raw) {
    _savedDeedMetaParsed = out;
    return out;
  }
  try {
    const parsed = JSON.parse(raw);
    if (isPlainRecord(parsed)) {
      for (const [key, val] of Object.entries(parsed)) {
        if (!isSafeMetaKey(key)) continue;
        const picked = pickSavedDeedMeta(val);
        if (picked && String(picked.id) === String(key)) {
          out[String(picked.id)] = picked;
        }
      }
    }
  } catch {}
  _savedDeedMetaParsed = out;
  return out;
}

function writeSavedDeedMetaCache(mapObj) {
  const clean = {};
  if (mapObj && typeof mapObj === "object") {
    const keys = Object.keys(mapObj).sort((a, b) => Number(a) - Number(b));
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!isSafeMetaKey(k)) continue;
      const picked = pickSavedDeedMeta(mapObj[k]);
      if (picked) clean[String(picked.id)] = picked;
    }
  }
  const serialized = Object.keys(clean).length ? JSON.stringify(clean) : "";
  if (!serialized) {
    if (safeGetStorageItem(SAVED_DEED_META_KEY) !== null) {
      safeRemoveStorageItem(SAVED_DEED_META_KEY);
    }
    commitSavedDeedMetaCache(null, null);
    return true;
  }
  if (safeGetStorageItem(SAVED_DEED_META_KEY) === serialized) {
    commitSavedDeedMetaCache(serialized, clean);
    return false;
  }
  const ok = safeSetStorageItem(SAVED_DEED_META_KEY, serialized);
  if (ok) {
    commitSavedDeedMetaCache(serialized, clean);
  }
  return ok;
}

function mergeSavedDeedMeta(picked, prev) {
  if (!picked || !prev || picked === prev) return picked;
  const merged = { ...picked };
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind, required } = SAVED_DEED_META_FIELDS[i];
    if (required) continue;
    if (kind === "stringArray") {
      if ((!Array.isArray(merged[key]) || !merged[key].length) && Array.isArray(prev[key]) && prev[key].length) {
        merged[key] = prev[key].slice();
      }
    } else if (kind === "boolean") {
      if (typeof merged[key] !== "boolean" && typeof prev[key] === "boolean") {
        merged[key] = prev[key];
      }
    } else if (!merged[key] && prev[key]) {
      merged[key] = prev[key];
    }
  }
  return pickSavedDeedMeta(merged);
}

function isSavedDeedMetaEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind } = SAVED_DEED_META_FIELDS[i];
    if (kind === "stringArray") {
      const arrA = Array.isArray(a[key]) ? a[key] : null;
      const arrB = Array.isArray(b[key]) ? b[key] : null;
      if (Boolean(arrA) !== Boolean(arrB)) return false;
      if (arrA && arrB) {
        if (arrA.length !== arrB.length) return false;
        for (let j = 0; j < arrA.length; j++) {
          if (arrA[j] !== arrB[j]) return false;
        }
      }
    } else if (a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

function syncSavedDeedMetaCache({ savedIds = null, items = null } = {}) {
  const idSet = new Set();
  const addId = val => {
    const n = Number(val);
    if (Number.isInteger(n) && n > 0) idSet.add(n);
  };
  if (savedIds) {
    for (const id of savedIds) addId(id);
  } else {
    if (Array.isArray(state.bookmarks)) {
      for (let i = 0; i < state.bookmarks.length; i++) addId(state.bookmarks[i]);
    }
    if (Array.isArray(state.collections)) {
      for (let i = 0; i < state.collections.length; i++) {
        const col = state.collections[i];
        if (col && Array.isArray(col.items)) {
          for (let j = 0; j < col.items.length; j++) addId(col.items[j]);
        }
      }
    }
    if (!idSet.size) {
      const rawCols = readLocalStorageJson(COLLECTIONS_KEY, null);
      if (Array.isArray(rawCols)) {
        for (let i = 0; i < rawCols.length; i++) {
          const col = rawCols[i];
          if (col && Array.isArray(col.items)) {
            for (let j = 0; j < col.items.length; j++) addId(col.items[j]);
          }
        }
      }
      const rawBm = readLocalStorageJson(BOOKMARKS_KEY, null);
      if (Array.isArray(rawBm)) {
        for (let i = 0; i < rawBm.length; i++) addId(rawBm[i]);
      }
    }
  }
  if (!idSet.size) {
    return writeSavedDeedMetaCache(null);
  }
  const existing = readSavedDeedMetaCache();
  const extraById = new Map();
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i++) {
      const picked = pickSavedDeedMeta(items[i]);
      if (picked) extraById.set(picked.id, picked);
    }
  }
  const next = Object.create(null);
  let nextCount = 0;
  let allUnchanged = true;
  for (const id of idSet) {
    const key = String(id);
    const prev = existing[key] || null;
    const source = extraById.get(id)
      || (state.dataById instanceof Map ? state.dataById.get(id) : null)
      || prev
      || null;
    const rawPicked = pickSavedDeedMeta(source);
    if (rawPicked) {
      const picked = prev && source !== prev ? mergeSavedDeedMeta(rawPicked, prev) : rawPicked;
      next[key] = picked;
      nextCount++;
      if (allUnchanged && !isSavedDeedMetaEqual(prev, picked)) {
        allUnchanged = false;
      }
    }
  }
  if (allUnchanged && Object.keys(existing).length === nextCount) {
    return false;
  }
  return writeSavedDeedMetaCache(next);
}

// --- Detail Bucket Helper (kept in state.js so catalog-sync.js stays lazy) ---
function getRequiredDetailBuckets(items = state.data) {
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

export {
  DETAIL_CACHE_NAME,
  MAFATIH_DETAIL_IDB_WARM_KEY,
  ADHAN_AUDIO_CACHE,
  ADHAN_CLIPS,
  isSwControlledPage,
  resolveAdhanClipUrl,
  openAdhanAudioCache,
  isAdhanClipCached,
  HIJRI_OCCASION_TITLE,
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  hasHijriOccasionForPair,
  resolveHijriOccasionsForDay,
  buildHijriOccasionNotificationPayload,
  isValidHijriYM,
  isValidHijriObj,
  HIJRI_INTL,
  monthLen,
  normalizeHijriOffset,
  addHijriDays,
  resolveHijriCivilDate,
  resolveShiftedHijriCivilDate,
  computeShuruqStart,
  computeNafilahStartTimes,
  PUSH_STATIONS,
  createDefaultTasbihState,
  DEDICATED_TASBIH_DEED_PRESET_MAP,
  getDedicatedTasbihPresetId,
  isNocturnalAnchor,
  resolveBaseAnchorDate,
  resolvePrayerTriggerStartOffset,
  getDeedSlotKey,
  resolveTimedDeedPhaseMatch,
  resolveTimedDeedFireTimesForItem,
  resolveTimedDeedInstancesForDay,
  visitTimedDeedTriggersForDay,
  PUSH_STATE_STORAGE_KEY,
  PUSH_SYNC_SCHEMA_VERSION,
  PUSH_SYNC_SIG_PREFIX,
  getStoredWebPushState,
  DIRECT_ALERT_PREF_MAP,
  EXCUSED_MUTE_STATION_IDS,
  VALID_PRE_ALERT_OFFSETS,
  resolveAlertKind,
  buildStationNotificationCopy,
  buildTimedDeedNotificationCopy,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  isSafeQadaInt,
  isValidQadaPace,
  clampQadaInt,
  cloneQadaMap,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotals,
  getQadaTotalCount,
  readSavedDeedMetaCache,
  syncSavedDeedMetaCache,
  getRequiredDetailBuckets
};
