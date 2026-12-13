// Shared application state, constants, DOM helpers, and cross-module hook registries.

export const coreHooks = {};
export const lazyHooks = {};

export const dayMatchCache = new Map();
export const itemDetailCache = new Map();
export const modalRequestState = { token: 0, abortController: null };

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
const DAILY_LOG_KEY = "mafatih_daily_log";
const DAILY_LOG_MAX_DAYS = 7;
const WORSHIP_HISTORY_KEY = "mafatih_worship_history";
const WORSHIP_HISTORY_MAX_DAYS = 90;
const OBLIGATORY_PRAYER_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha"];
const TASBIH_STATE_KEY = "mafatih_tasbih_state";
const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
const HIJRI_OFFSET_MIN = -2;
const HIJRI_OFFSET_MAX = 2;
const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";
const READER_PREFS_KEY = "mafatih_reader_prefs";
const BOOKMARKS_KEY = "mafatih_bookmarks";
const COLLECTIONS_KEY = "mafatih_collections";
const READING_PROGRESS_KEY = "mafatih_reading_progress";
const RECENT_READS_KEY = "mafatih_recent_reads";
const FIRED_ALERTS_KEY = "mafatih_fired_alerts_v1";
const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";
const ADHAN_AUDIO_CACHE = "mafatih-audio-v1";
const ALERT_CATCHUP_MS = 5 * 60 * 1000;
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./audio/adhan-mashhad.mp3" })
});
const DEFAULT_ALERT_PREFS = Object.freeze({
  fajr: true,
  shuruq: true,
  dhuhr: true,
  asr: true,
  maghrib: true,
  isha: true,
  imsak: false,
  midnight: false,
  extraStations: false,
  preAlertMinutes: 0,
  soundMode: "soft"
});
const VALID_PRE_ALERT_MINUTES = new Set([0, 5, 10, 15]);
const VALID_ALERT_SOUND_MODES = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);

function isAdhanClipMode(mode) {
  return Boolean(mode && Object.prototype.hasOwnProperty.call(ADHAN_CLIPS, mode));
}

function normalizeAlertPrefs(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const soundMode = VALID_ALERT_SOUND_MODES.has(src.soundMode) ? src.soundMode : DEFAULT_ALERT_PREFS.soundMode;
  const rawPreMins = Number(src.preAlertMinutes);
  const preAlertMinutes = VALID_PRE_ALERT_MINUTES.has(rawPreMins) ? rawPreMins : DEFAULT_ALERT_PREFS.preAlertMinutes;
  return {
    fajr: typeof src.fajr === "boolean" ? src.fajr : DEFAULT_ALERT_PREFS.fajr,
    shuruq: typeof src.shuruq === "boolean" ? src.shuruq : DEFAULT_ALERT_PREFS.shuruq,
    dhuhr: typeof src.dhuhr === "boolean" ? src.dhuhr : DEFAULT_ALERT_PREFS.dhuhr,
    asr: typeof src.asr === "boolean" ? src.asr : DEFAULT_ALERT_PREFS.asr,
    maghrib: typeof src.maghrib === "boolean" ? src.maghrib : DEFAULT_ALERT_PREFS.maghrib,
    isha: typeof src.isha === "boolean" ? src.isha : DEFAULT_ALERT_PREFS.isha,
    imsak: typeof src.imsak === "boolean" ? src.imsak : DEFAULT_ALERT_PREFS.imsak,
    midnight: typeof src.midnight === "boolean" ? src.midnight : DEFAULT_ALERT_PREFS.midnight,
    extraStations: typeof src.extraStations === "boolean" ? src.extraStations : DEFAULT_ALERT_PREFS.extraStations,
    preAlertMinutes,
    soundMode
  };
}

function loadAlertPrefs() {
  try {
    const raw = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(ALERT_PREFS_KEY) || "null") : null;
    return normalizeAlertPrefs(raw);
  } catch {
    return normalizeAlertPrefs(null);
  }
}

function saveAlertPrefs(prefs) {
  const normalized = normalizeAlertPrefs(prefs);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(normalized));
    }
  } catch {}
  return normalized;
}
const DEFAULT_COLLECTION_ID = "favorites";
const READER_FONT_MIN = 14;
const READER_FONT_MAX = 30;
const READER_FONT_DEFAULT = 17;
const READER_FONT_STEP = 2;
const READER_LINE_HEIGHTS = [1.8, 2.15, 2.5];
const READER_LINE_HEIGHT_DEFAULT = 2.15;
const READING_PROGRESS_MIN_CHARS = 1000;
const READING_PROGRESS_MAX_ITEMS = 50;
const READING_PROGRESS_DEBOUNCE_MS = 450;
const RECENT_READS_MAX_ITEMS = 24;
const FAVORITES_TAG = "المفضلة";

const DEFAULT_LOCATION = {
  lat: 31.8356,
  lng: 47.1449,
  cityAr: "العمارة",
  countryAr: "العراق",
  tz: "Asia/Baghdad",
  source: "default"
};
const LOCATION_STORAGE_KEY = "mafatih_location";
const LOCATION_SETTINGS_KEY = "mafatih_location_settings";
const VALID_LOCATION_SOURCES = new Set(["default", "catalog", "nominatim", "gps", "manual"]);

function readUnifiedLocationSettingsRaw() {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(LOCATION_SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readOnlineGeocodingEnabled() {
  const unified = readUnifiedLocationSettingsRaw();
  if (unified && typeof unified.onlineGeocodingEnabled === "boolean") {
    return unified.onlineGeocodingEnabled;
  }
  return true;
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

function parseSavedLocationRecord(parsed, fallbackSource) {
  if (!parsed || !isValidCoords(parsed.lat, parsed.lng)) return null;
  const hasLabel = typeof parsed.cityAr === "string" && parsed.cityAr.trim().length > 0;
  const rawSource = typeof parsed.source === "string" ? parsed.source : fallbackSource;
  const source = VALID_LOCATION_SOURCES.has(rawSource) ? rawSource : "gps";
  const tz = typeof parsed.tz === "string" ? parsed.tz.trim() : "";
  return {
    lat: parsed.lat,
    lng: parsed.lng,
    cityAr: hasLabel ? parsed.cityAr.trim() : "",
    countryAr: typeof parsed.countryAr === "string" ? parsed.countryAr.trim() : "",
    tz,
    source,
    needsMigration: !hasLabel
  };
}

function readSavedLocation() {
  try {
    const unified = readUnifiedLocationSettingsRaw();
    if (unified) {
      const recUnified = parseSavedLocationRecord(unified, "gps");
      if (recUnified) return recUnified;
    }
    const rawNew = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (rawNew) {
      const parsedNew = JSON.parse(rawNew);
      const recNew = parseSavedLocationRecord(parsedNew, "gps");
      if (recNew) return recNew;
    }
    const rawLegacy = localStorage.getItem("mafatih_coords");
    if (rawLegacy) {
      const parsedLegacy = JSON.parse(rawLegacy);
      const legacySource = localStorage.getItem("mafatih_coords_source") || "gps";
      const recLegacy = parseSavedLocationRecord(parsedLegacy, legacySource);
      if (recLegacy) {
        try {
          localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify({
            lat: recLegacy.lat,
            lng: recLegacy.lng,
            cityAr: recLegacy.cityAr,
            countryAr: recLegacy.countryAr,
            tz: recLegacy.tz,
            source: recLegacy.source
          }));
        } catch {}
        return recLegacy;
      }
    }
  } catch {}
  return { ...DEFAULT_LOCATION, needsMigration: false };
}

const INITIAL_LOCATION = readSavedLocation();
const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: "mafatih_shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: "mafatih_asr_fadila" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: "mafatih_isha_opt" }
];
const state = {
  data: [],
  cities: [],
  citiesLoaded: false,
  citiesPromise: null,
  calendarSchedule: null,
  timingWindows: null,
  timingWindowsLoaded: false,
  sourcesCatalog: [],
  sourcesById: new Map(),
  citationsById: null,
  citationsLoaded: false,
  citationsPromise: null,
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
    warming: false,
    error: false,
    probed: false,
    abortController: null
  },
  renderedTabs: { times: false, calendar: false, other: false, library: false, tracker: false },
  dirtyTabs: { calendar: true, other: true, library: true, tracker: true },
  location: {
    lat: INITIAL_LOCATION.lat,
    lng: INITIAL_LOCATION.lng,
    cityAr: INITIAL_LOCATION.cityAr,
    countryAr: INITIAL_LOCATION.countryAr,
    tz: INITIAL_LOCATION.tz || "",
    source: INITIAL_LOCATION.source
  },
  locationNeedsMigration: Boolean(INITIAL_LOCATION.needsMigration),
  onlineGeocodingEnabled: readOnlineGeocodingEnabled(),
  locationDialogOpen: false,
  calcDialogOpen: false,
  qiblaDialogOpen: false,
  hijriDialogOpen: false,
  calcSettings: null,
  calcSettingsDraft: null,
  coords: { lat: INITIAL_LOCATION.lat, lng: INITIAL_LOCATION.lng },
  coordsSource: INITIAL_LOCATION.source,
  gpsLoading: false,
  hijriOffset: 0,
  hijri: null,
  viewHijri: null,
  selectedDay: null,
  ...Object.fromEntries(WORSHIP_TOGGLES.map(({ stateKey, storageKey }) => [
    stateKey,
    typeof localStorage !== "undefined" && localStorage.getItem(storageKey) === "1"
  ])),
  firedToday: {},
  alertPrefs: loadAlertPrefs(),
  otherLimit: 40,
  calSearch: "",
  otherSearch: "",
  otherTag: "الكل",
  otherType: "الكل",
  readerFontSize: READER_FONT_DEFAULT,
  readerLineHeight: READER_LINE_HEIGHT_DEFAULT,
  readerSepia: false,
  bookmarks: [],
  collections: [],
  activeLibraryCollectionId: DEFAULT_COLLECTION_ID,
  readingProgress: {},
  recentReads: [],
  activeReader: null,
  readerHistoryPushed: false,
  activeTab: "times",
  progress: {},
  dailyLog: {},
  worshipHistory: {},
  historyRangeDays: 7,
  tasbih: { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: true },
  stations: [],
  stationsDayKey: "",
  activeModal: null
};

const $ = (s, r = typeof document !== "undefined" ? document : null) => (r ? r.querySelector(s) : null);
const $$ = (s, r = typeof document !== "undefined" ? document : null) => (r ? Array.from(r.querySelectorAll(s)) : []);
const ic = (name, cls = "") => `<svg class="ms${cls ? " " + cls : ""}" aria-hidden="true"><use href="#ic-${name}"/></svg>`;
function setSvgIcon(svgEl, name) {
  if (!svgEl) return;
  const useEl = svgEl.querySelector("use");
  if (useEl) useEl.setAttribute("href", `#ic-${name}`);
}

function announceStatus(text) {
  const el = $("#a11yStatus");
  if (!el || !text) return;
  clearTimeout(announceStatus._t);
  el.textContent = "";
  announceStatus._t = setTimeout(() => { el.textContent = text; }, 20);
}

function hideAndMoveFocus(control, target, force = false) {
  if (!control) return;
  const hasFocus = document.activeElement === control || (typeof control.contains === "function" && control.contains(document.activeElement));
  if ((hasFocus || force) && target && typeof target.focus === "function") {
    target.focus();
  }
  control.hidden = true;
}

function dismissToast() {
  clearTimeout(toast._t);
  toast._t = null;
  const el = $("#snack");
  if (el) el.hidden = true;
}

function toast(msg, variant = "success") {
  const iconName = variant === "error" || variant === "warn"
    ? "error"
    : variant === "info"
      ? "info"
      : "check_circle";
  setSvgIcon($("#snackIcon"), iconName);
  const snackMsg = $("#snackMsg");
  const snack = $("#snack");
  if (!snackMsg || !snack) return;
  snackMsg.textContent = msg;
  snack.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { const el = $("#snack"); if (el) el.hidden = true; }, 2600);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildAccessibleButtonLabel(visibleParts, contextSuffix = "") {
  const list = Array.isArray(visibleParts)
    ? visibleParts
    : (visibleParts == null ? [] : [visibleParts]);
  const visible = list
    .filter(p => p !== null && p !== undefined)
    .map(p => String(p).replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
  const suffix = contextSuffix == null
    ? ""
    : String(contextSuffix).replace(/\s+/g, " ").trim();
  if (visible && suffix) return `${visible} — ${suffix}`;
  return visible || suffix;
}


const worshipRenderState = {
  big: null,
  small: null,
  bigKey: null,
  smallKey: null,
  sectionsSignature: null,
  heroRefs: null,
  openDrawers: new Set(),
  anytimeShelfOpen: false
};

const CALC_SETTINGS_KEY = "mafatih_calc_settings";
const CALC_SETTINGS_VERSION = 1;
const CALC_ANGLE_MIN = 0;
const CALC_ANGLE_MAX = 30;
const CALC_OFFSET_MIN = -60;
const CALC_OFFSET_MAX = 60;

const CALC_METHODS = [
  { id: "Jafari", labelAr: "الجعفري (الافتراضي)", shortAr: "الجعفري", anglesHint: "الفجر 16° · المغرب 4.5° · العشاء 14°" },
  { id: "Tehran", labelAr: "معهد الجيوفيزياء بطهران", shortAr: "طهران", anglesHint: "الفجر 17.7° · المغرب 4.5° · العشاء 14°" },
  { id: "MuslimWorldLeague", labelAr: "رابطة العالم الإسلامي", shortAr: "رابطة العالم الإسلامي", anglesHint: "الفجر 18° · العشاء 17°" },
  { id: "Egyptian", labelAr: "الهيئة المصرية العامة للمساحة", shortAr: "الهيئة المصرية", anglesHint: "الفجر 19.5° · العشاء 17.5°" },
  { id: "Karachi", labelAr: "جامعة العلوم الإسلامية بكراتشي", shortAr: "كراتشي", anglesHint: "الفجر 18° · العشاء 18°" },
  { id: "UmmAlQura", labelAr: "أم القرى (مكة المكرمة)", shortAr: "أم القرى", anglesHint: "الفجر 18.5° · العشاء 90 د" },
  { id: "Dubai", labelAr: "دبي", shortAr: "دبي", anglesHint: "الفجر 18.2° · العشاء 18.2°" },
  { id: "MoonsightingCommittee", labelAr: "لجنة رؤية الهلال", shortAr: "لجنة رؤية الهلال", anglesHint: "الفجر 18° · العشاء 18°" },
  { id: "NorthAmerica", labelAr: "أمريكا الشمالية (ISNA)", shortAr: "أمريكا الشمالية (ISNA)", anglesHint: "الفجر 15° · العشاء 15°" },
  { id: "Kuwait", labelAr: "الكويت", shortAr: "الكويت", anglesHint: "الفجر 18° · العشاء 17.5°" },
  { id: "Qatar", labelAr: "قطر", shortAr: "قطر", anglesHint: "الفجر 18° · العشاء 90 د" },
  { id: "Singapore", labelAr: "سنغافورة", shortAr: "سنغافورة", anglesHint: "الفجر 20° · العشاء 18°" },
  { id: "Turkey", labelAr: "رئاسة الشؤون الدينية التركية", shortAr: "تركيا", anglesHint: "الفجر 18° · العشاء 17°" },
  { id: "Other", labelAr: "مخصص (زوايا مخصصة)", shortAr: "مخصص", anglesHint: "تحديد زوايا الفجر والمغرب والعشاء يدوياً" }
];
const VALID_CALC_METHOD_IDS = new Set(CALC_METHODS.map(m => m.id));

const HIGH_LATITUDE_RULES = [
  { id: "recommended", labelAr: "تلقائي حسب خط العرض (موصى به)" },
  { id: "MiddleOfTheNight", labelAr: "منتصف الليل" },
  { id: "SeventhOfTheNight", labelAr: "سُبع الليل" },
  { id: "TwilightAngle", labelAr: "زاوية الشفق" }
];
const VALID_HIGH_LAT_RULES = new Set(HIGH_LATITUDE_RULES.map(r => r.id));

const ASR_MADHABS = [
  { id: "Shafi", labelAr: "الجمهور / الشافعي (ظل المثل)" },
  { id: "Hanafi", labelAr: "الحنفي (ظل المثلين)" }
];
const VALID_ASR_MADHABS = new Set(ASR_MADHABS.map(m => m.id));

const PRAYER_ADJUSTMENT_FIELDS = [
  { key: "fajr", labelAr: "الفجر" },
  { key: "sunrise", labelAr: "الشروق" },
  { key: "dhuhr", labelAr: "الظهر" },
  { key: "asr", labelAr: "العصر" },
  { key: "maghrib", labelAr: "المغرب" },
  { key: "isha", labelAr: "العشاء" }
];

const DEFAULT_CALC_SETTINGS = {
  version: CALC_SETTINGS_VERSION,
  method: "Jafari",
  customAngles: { fajr: 16, maghrib: 4.5, isha: 14 },
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }
};

function cloneDefaultCalcSettings() {
  return {
    version: CALC_SETTINGS_VERSION,
    method: DEFAULT_CALC_SETTINGS.method,
    customAngles: { ...DEFAULT_CALC_SETTINGS.customAngles },
    highLatitudeRule: DEFAULT_CALC_SETTINGS.highLatitudeRule,
    madhab: DEFAULT_CALC_SETTINGS.madhab,
    adjustments: { ...DEFAULT_CALC_SETTINGS.adjustments }
  };
}

function parseCalcNumber(raw) {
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

function clampAngle(raw, fallback) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(CALC_ANGLE_MAX, Math.max(CALC_ANGLE_MIN, num));
  return Math.round(clamped * 100) / 100;
}

function clampOffset(raw) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  return Math.min(CALC_OFFSET_MAX, Math.max(CALC_OFFSET_MIN, rounded));
}

function normalizeCalcSettings(raw) {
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
    isha: clampOffset(rawAdj.isha)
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

function readCalcSettings() {
  if (typeof localStorage === "undefined") return cloneDefaultCalcSettings();
  try {
    const unifiedKey = typeof LOCATION_SETTINGS_KEY === "string" ? LOCATION_SETTINGS_KEY : "mafatih_location_settings";
    const unifiedStr = localStorage.getItem(unifiedKey);
    if (unifiedStr) {
      const parsedUnified = JSON.parse(unifiedStr);
      if (parsedUnified && typeof parsedUnified === "object" && !Array.isArray(parsedUnified) && typeof parsedUnified.method === "string") {
        return normalizeCalcSettings(parsedUnified);
      }
    }
  } catch {}
  try {
    const rawStr = localStorage.getItem(CALC_SETTINGS_KEY);
    if (!rawStr) return cloneDefaultCalcSettings();
    const parsed = JSON.parse(rawStr);
    return normalizeCalcSettings(parsed);
  } catch {
    return cloneDefaultCalcSettings();
  }
}

function persistCalcSettings(settings) {
  const normalized = normalizeCalcSettings(settings);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CALC_SETTINGS_KEY, JSON.stringify(normalized));
    } catch {}
    try {
      const unifiedKey = typeof LOCATION_SETTINGS_KEY === "string" ? LOCATION_SETTINGS_KEY : "mafatih_location_settings";
      let existing = {};
      const prevRaw = localStorage.getItem(unifiedKey);
      if (prevRaw) {
        const parsedPrev = JSON.parse(prevRaw);
        if (parsedPrev && typeof parsedPrev === "object" && !Array.isArray(parsedPrev)) existing = parsedPrev;
      }
      const locPatch = typeof state !== "undefined" && state && state.location && typeof state.location === "object"
        ? {
            lat: Number(state.location.lat),
            lng: Number(state.location.lng),
            cityAr: state.location.cityAr || "",
            countryAr: state.location.countryAr || "",
            tz: typeof state.location.tz === "string" ? state.location.tz.trim() : "",
            source: state.location.source || "default"
          }
        : {};
      const merged = {
        version: 1,
        ...existing,
        ...locPatch,
        method: normalized.method,
        customAngles: normalized.customAngles,
        highLatitudeRule: normalized.highLatitudeRule,
        madhab: normalized.madhab,
        adjustments: normalized.adjustments
      };
      if (typeof state !== "undefined" && state && typeof state.onlineGeocodingEnabled === "boolean") {
        merged.onlineGeocodingEnabled = state.onlineGeocodingEnabled;
      }
      localStorage.setItem(unifiedKey, JSON.stringify(merged));
    } catch {}
  }
  return normalized;
}

function getCalcMethodMeta(methodId) {
  return CALC_METHODS.find(m => m.id === methodId) || CALC_METHODS[0];
}

function getCalcSettingsKey(settings) {
  const s = normalizeCalcSettings(settings);
  const a = s.adjustments;
  const c = s.customAngles;
  return `${s.method}|${c.fajr},${c.maghrib},${c.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha}`;
}

function countNonZeroAdjustments(adjustments) {
  if (!adjustments) return 0;
  return PRAYER_ADJUSTMENT_FIELDS.reduce((acc, f) => acc + (adjustments[f.key] ? 1 : 0), 0);
}

function syncCalcMethodSummary() {
  const settings = normalizeCalcSettings(state.calcSettings);
  const meta = getCalcMethodMeta(settings.method);
  const adjCount = countNonZeroAdjustments(settings.adjustments);

  const tags = [];
  if (adjCount > 0) tags.push(`تعديل ${adjCount}`);
  if (settings.madhab === "Hanafi") tags.push("حنفي");
  if (settings.highLatitudeRule !== "recommended") tags.push("خطوط عرض عليا");

  const refs = worshipRenderState.heroRefs;
  if (refs && refs.heroMethodBtn && refs.heroMethodText) {
    const shortSummary = settings.method === "Other"
      ? `${meta.shortAr} (${settings.customAngles.fajr}°/${settings.customAngles.maghrib}°/${settings.customAngles.isha}°)`
      : meta.shortAr;
    const pillText = tags.length ? `${shortSummary} · ${tags[0]}` : shortSummary;
    refs.heroMethodText.textContent = pillText;
    const aria = buildAccessibleButtonLabel(
      [pillText],
      `طريقة الحساب: ${meta.labelAr}${tags.length ? ` — ${tags.join("، ")}` : ""} — اضغط للتعديل`
    );
    refs.heroMethodBtn.setAttribute("aria-label", aria);
    refs.heroMethodBtn.title = aria;
  }
}

function getLocationPillText(loc = state.location) {
  if (!loc || loc.source === "default") {
    return `${(loc && loc.cityAr) || DEFAULT_LOCATION.cityAr} (افتراضي)`;
  }
  if (loc.cityAr) return loc.cityAr;
  return "موقع محفوظ";
}

function getLocationSourceLabel(source) {
  if (source === "gps") return "GPS";
  if (source === "nominatim") return "بحث عبر الإنترنت";
  if (source === "catalog") return "من القائمة";
  if (source === "manual") return "إحداثيات يدوية";
  return "افتراضي";
}


function syncUnconfirmedLocationBanner(loc = state.location) {
  const banner = $("#locUnconfirmedBanner");
  if (!banner) return;
  banner.hidden = !loc || loc.source !== "default";
  const bannerGpsBtn = $("#locBannerGpsBtn");
  const bannerGpsLabel = $("#locBannerGpsLabel");
  if (bannerGpsBtn) {
    bannerGpsBtn.disabled = state.gpsLoading;
    bannerGpsBtn.classList.toggle("loading", state.gpsLoading);
    bannerGpsBtn.setAttribute("aria-busy", String(state.gpsLoading));
  }
  if (bannerGpsLabel) {
    bannerGpsLabel.textContent = state.gpsLoading ? "جارٍ..." : "GPS";
  }
}

function syncLocationUI() {
  const gpsBtn = $("#gpsBtn");
  const loc = state.location;
  const pillText = getLocationPillText(loc);
  const fullLabel = loc.countryAr ? `${loc.cityAr}، ${loc.countryAr}` : pillText;

  if (gpsBtn) {
    gpsBtn.setAttribute("aria-busy", String(state.gpsLoading));
    gpsBtn.classList.toggle("loading", state.gpsLoading);
    const titleText = `الموقع الحالي: ${fullLabel} — تغيير الموقع`;
    gpsBtn.title = titleText;
    gpsBtn.setAttribute("aria-label", titleText);
  }

  const refs = worshipRenderState.heroRefs;
  if (refs && refs.locPill && refs.locPillText) {
    refs.locPillText.textContent = pillText;
    refs.locPill.classList.toggle("is-default", loc.source === "default");
    const aria = buildAccessibleButtonLabel([pillText], `الموقع الحالي: ${fullLabel} — اضغط لتغيير الموقع`);
    refs.locPill.setAttribute("aria-label", aria);
    refs.locPill.title = aria;
  }

  syncUnconfirmedLocationBanner(loc);
  if (typeof coreHooks.syncNotifBtn === "function") {
    coreHooks.syncNotifBtn();
  }

  if (state.locationDialogOpen && !$("#modalRoot").hidden) {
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
    const curTz = $("#locCurrentTz");
    if (curCity) curCity.textContent = loc.countryAr ? `${pillText} — ${loc.countryAr}` : pillText;
    if (curBadge) {
      curBadge.textContent = getLocationSourceLabel(loc.source);
      curBadge.className = "pop-badge" + (loc.source === "default" ? "" : " ok");
    }
    if (curCoords) {
      curCoords.textContent = `${Number(loc.lat).toFixed(4)}, ${Number(loc.lng).toFixed(4)}`;
    }
    if (curTz) {
      curTz.textContent = loc.tz || "";
      curTz.hidden = !loc.tz;
    }
  }

  if (state.qiblaDialogOpen && !$("#modalRoot").hidden) {
    refreshQiblaLocationUI();
  }
  if (typeof syncQiblaInlineUI === "function") {
    syncQiblaInlineUI();
  }
}


const QIBLA_ALIGNMENT_THRESHOLD_DEG = 5;
const QIBLA_SENSOR_TIMEOUT_MS = 1500;
const ARABIC_CARDINAL_DIRECTIONS = [
  "الشمال",
  "الشمال الشرقي",
  "الشرق",
  "الجنوب الشرقي",
  "الجنوب",
  "الجنوب الغربي",
  "الغرب",
  "الشمال الغربي"
];

function normalizeAngle(deg) {
  const num = Number(deg);
  if (!Number.isFinite(num)) return 0;
  return ((num % 360) + 360) % 360;
}

function shortestAngleDelta(fromDeg, toDeg) {
  const from = normalizeAngle(fromDeg);
  const to = normalizeAngle(toDeg);
  return ((to - from + 540) % 360) - 180;
}

function computeQiblaBearing(lat, lng) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return 0;
  return normalizeAngle(adhan.Qibla(new adhan.Coordinates(latNum, lngNum)));
}

function getArabicCardinalDirection(deg) {
  const norm = normalizeAngle(deg);
  const idx = Math.floor(((norm + 22.5) % 360) / 45);
  return ARABIC_CARDINAL_DIRECTIONS[idx] || ARABIC_CARDINAL_DIRECTIONS[0];
}

function formatQiblaDegreeText(deg) {
  return `${normalizeAngle(deg).toFixed(1)}°`;
}

function formatQiblaBearingSummary(lat, lng, source = "default") {
  const bearing = computeQiblaBearing(lat, lng);
  const degreeText = formatQiblaDegreeText(bearing);
  const cardinal = getArabicCardinalDirection(bearing);
  const isGps = source === "gps";
  const isDefault = source === "default";
  const sourceLabel = isGps
    ? "موقع GPS"
    : (isDefault ? "موقع افتراضي" : (typeof getLocationSourceLabel === "function" ? getLocationSourceLabel(source) : "موقع محفوظ"));
  return { bearing, degreeText, cardinal, isGps, isDefault, sourceLabel };
}

function syncQiblaInlineUI() {
  const summary = formatQiblaBearingSummary(
    state.coords.lat,
    state.coords.lng,
    state.location && state.location.source ? state.location.source : "default"
  );
  const refs = worshipRenderState.heroRefs;
  const pill = (refs && refs.heroQiblaBtn) || $("#heroQiblaBtn");
  const arrow = (refs && refs.qiblaArrow) || $("#qiblaInlineArrow");
  const degEl = (refs && refs.qiblaDeg) || $("#qiblaInlineDeg");

  if (arrow) {
    arrow.style.transform = `rotate(${summary.bearing.toFixed(1)}deg)`;
    arrow.dataset.bearing = summary.bearing.toFixed(1);
  }
  if (degEl) {
    degEl.textContent = summary.degreeText;
    degEl.dataset.bearingExact = summary.bearing.toFixed(2);
  }
  const sourceText = state.gpsLoading ? "جارٍ التحديث..." : summary.sourceLabel;
  if (pill) {
    pill.dataset.cardinal = summary.cardinal;
    pill.dataset.source = sourceText;
    const aria = buildAccessibleButtonLabel(
      ["القبلة", summary.degreeText],
      `${summary.cardinal} — ${sourceText} — فتح بوصلة اتجاه القبلة`
    );
    pill.setAttribute("aria-label", aria);
    pill.title = aria;
  }

  const dlgBtn = $("#dlgQiblaBtn");
  if (dlgBtn && !$("#modalRoot").hidden) {
    const dlgArrow = $("#dlgQiblaArrow");
    const dlgDeg = $("#dlgQiblaDeg");
    const dlgCard = $("#dlgQiblaCardinal");
    if (dlgArrow) {
      dlgArrow.style.transform = `rotate(${summary.bearing.toFixed(1)}deg)`;
      dlgArrow.dataset.bearing = summary.bearing.toFixed(1);
    }
    if (dlgDeg) {
      dlgDeg.textContent = summary.degreeText;
      dlgDeg.dataset.bearingExact = summary.bearing.toFixed(2);
    }
    if (dlgCard) {
      dlgCard.textContent = summary.cardinal;
    }
    dlgBtn.setAttribute("aria-label", `اتجاه القبلة ${summary.degreeText} ${summary.cardinal} — فتح بوصلة القبلة`);
  }
}

function renderQiblaLaunchButtonHtml() {
  const summary = formatQiblaBearingSummary(
    state.coords.lat,
    state.coords.lng,
    state.location && state.location.source ? state.location.source : "default"
  );
  return `
    <div class="qibla-inline-row">
      <button type="button" class="qibla-launch-btn sl" id="dlgQiblaBtn" aria-label="اتجاه القبلة ${summary.degreeText} ${summary.cardinal} — فتح بوصلة القبلة">
        <span class="qibla-badge-arrow" aria-hidden="true">
          <svg class="qibla-arrow-svg" id="dlgQiblaArrow" viewBox="0 0 24 24" data-bearing="${summary.bearing.toFixed(1)}" style="transform:rotate(${summary.bearing.toFixed(1)}deg)" aria-hidden="true"><path d="M12 2.5L18.5 19.5L12 15.8L5.5 19.5Z"/></svg>
        </span>
        <span>اتجاه القبلة</span>
        <span class="qibla-launch-deg" id="dlgQiblaDeg" data-bearing-exact="${summary.bearing.toFixed(2)}">${summary.degreeText}</span>
        <span class="qibla-launch-cardinal" id="dlgQiblaCardinal">${summary.cardinal}</span>
      </button>
    </div>
  `;
}

const TASBIH_PRESETS = {
  zahra: {
    id: "zahra",
    name: "تسبيح الزهراء",
    shortTag: "100",
    launchLabel: "بدء تسبيح الزهراء (34/33/33)",
    stages: [
      { label: "الله أكبر", target: 34 },
      { label: "الحمد لله", target: 33 },
      { label: "سبحان الله", target: 33 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيح السيدة الزهراء عليها السلام (100/100)"
  },
  istighfar70: {
    id: "istighfar70",
    name: "الاستغفار 70",
    shortTag: "70",
    launchLabel: "بدء الاستغفار 70 مرة",
    stages: [
      { label: "أستغفر الله ربي وأتوب إليه", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت الاستغفار 70 مرة"
  },
  afw300: {
    id: "afw300",
    name: "العفو 300",
    shortTag: "300",
    launchLabel: "بدء «العفو» 300 مرة",
    stages: [
      { label: "العفو", target: 300 }
    ],
    completeMsg: "تقبل الله! أتممت قول «العفو» 300 مرة"
  },
  custom: {
    id: "custom",
    name: "ذكر حر",
    shortTag: "حر",
    launchLabel: "فتح الذكر الحر",
    stages: [
      { label: "ذكر حر", target: null }
    ],
    completeMsg: "تقبل الله! بلغت الهدف المحدد للذكر"
  }
};

function getTasbihPreset(presetId = state.tasbih.presetId) {
  return TASBIH_PRESETS[presetId] || TASBIH_PRESETS.zahra;
}

function getTasbihStageInfo(tasbih = state.tasbih) {
  const preset = getTasbihPreset(tasbih.presetId);
  const stageIndex = Math.max(0, Math.min(preset.stages.length - 1, Number(tasbih.stage) || 0));
  const stage = preset.stages[stageIndex];
  const target = preset.id === "custom"
    ? (Number.isInteger(tasbih.customTarget) && tasbih.customTarget > 0 ? tasbih.customTarget : null)
    : stage.target;
  const totalTarget = preset.id === "custom"
    ? target
    : preset.stages.reduce((sum, s) => sum + (s.target || 0), 0);
  let priorCount = 0;
  for (let i = 0; i < stageIndex; i++) {
    priorCount += preset.stages[i].target || 0;
  }
  const totalCount = priorCount + (Number(tasbih.count) || 0);
  return { preset, stageIndex, stage, target, totalTarget, totalCount };
}

const TASBIH_PRESET_ORDER = ["zahra", "istighfar70", "afw300", "custom"];
const STATION_TASBIH_PRESETS = {
  subh: ["zahra"],
  dhuhr: ["zahra"],
  asr: ["zahra"],
  maghrib: ["zahra"],
  isha: ["zahra"],
  nafila_asr: ["istighfar70"],
  layl: ["istighfar70", "afw300", "zahra"]
};


function normalizeTasbihState(raw) {
  const fallback = { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: true };
  if (!raw || typeof raw !== "object") return fallback;
  const presetId = TASBIH_PRESETS[raw.presetId] ? raw.presetId : "zahra";
  const preset = TASBIH_PRESETS[presetId];
  const customTarget = Number.isInteger(raw.customTarget) && raw.customTarget > 0 && raw.customTarget <= 10000
    ? raw.customTarget
    : null;
  const stage = Number.isInteger(raw.stage) && raw.stage >= 0 && raw.stage < preset.stages.length ? raw.stage : 0;
  const maxStageTarget = presetId === "custom" ? customTarget : preset.stages[stage].target;
  let count = Number.isInteger(raw.count) && raw.count >= 0 ? raw.count : 0;
  if (maxStageTarget && count > maxStageTarget) count = maxStageTarget;
  const completed = Boolean(raw.completed && maxStageTarget && stage === preset.stages.length - 1 && count >= maxStageTarget);
  const haptic = raw.haptic !== false;
  return { presetId, stage, count, completed, customTarget, haptic };
}

function saveTasbihState() {
  try {
    localStorage.setItem(TASBIH_STATE_KEY, JSON.stringify(state.tasbih));
  } catch {}
}

function loadTasbihState() {
  try {
    const raw = localStorage.getItem(TASBIH_STATE_KEY);
    state.tasbih = normalizeTasbihState(raw ? JSON.parse(raw) : null);
  } catch {
    state.tasbih = normalizeTasbihState(null);
  }
  syncTasbihFabBadge();
}


function syncTasbihFabBadge() {
  if (typeof document === "undefined") return;
  const { totalCount } = getTasbihStageInfo(state.tasbih);
  const badges = [$("#tasbihFabBadge"), $("#trackerTabBadge")].filter(Boolean);
  badges.forEach(badge => {
    if (totalCount > 0) {
      badge.textContent = String(totalCount);
      badge.hidden = false;
    } else {
      badge.textContent = "0";
      badge.hidden = true;
    }
  });
  const fab = $("#tasbihFab");
  if (fab) {
    fab.setAttribute(
      "aria-label",
      totalCount > 0
        ? `فتح مسبحة الذكر والتسبيح (${totalCount})`
        : "فتح مسبحة الذكر والتسبيح"
    );
  }
}


function buildTasbihLaunchButtonsHtml(stationId) {
  const presetIds = STATION_TASBIH_PRESETS[stationId];
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const p = TASBIH_PRESETS[pid];
    if (!p) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${p.id}" aria-label="${p.launchLabel}">${ic("tasbih", "s16")}<span>${p.launchLabel}</span></button>`;
  }).join("") + `</div>`;
}


function clampReaderFontSize(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_FONT_DEFAULT;
  return Math.max(READER_FONT_MIN, Math.min(READER_FONT_MAX, Math.round(num)));
}

function normalizeReaderLineHeight(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_LINE_HEIGHT_DEFAULT;
  let best = READER_LINE_HEIGHT_DEFAULT;
  let bestDiff = Infinity;
  for (const lh of READER_LINE_HEIGHTS) {
    const diff = Math.abs(lh - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = lh;
    }
  }
  return best;
}


function applyReaderFontSize(size, persist = false) {
  const clamped = clampReaderFontSize(size);
  state.readerFontSize = clamped;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${clamped}px`);
  }
  if (persist && typeof lazyHooks.saveReaderPrefsToStorage === "function") lazyHooks.saveReaderPrefsToStorage();
  if (typeof lazyHooks.syncTypographyControlsUI === "function") lazyHooks.syncTypographyControlsUI();
  return clamped;
}

function applyReaderLineHeight(lh, persist = false) {
  const normalized = normalizeReaderLineHeight(lh);
  state.readerLineHeight = normalized;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-line-height", String(normalized));
  }
  if (persist && typeof lazyHooks.saveReaderPrefsToStorage === "function") lazyHooks.saveReaderPrefsToStorage();
  if (typeof lazyHooks.syncTypographyControlsUI === "function") lazyHooks.syncTypographyControlsUI();
  return normalized;
}

function applyReaderSepia(enabled, persist = false) {
  state.readerSepia = Boolean(enabled);
  if (persist && typeof lazyHooks.saveReaderPrefsToStorage === "function") lazyHooks.saveReaderPrefsToStorage();
  if (typeof lazyHooks.syncTypographyControlsUI === "function") lazyHooks.syncTypographyControlsUI();
  return state.readerSepia;
}

function applyReaderPrefs(prefs = {}, persist = false) {
  const fontSize = clampReaderFontSize(prefs.fontSize != null ? prefs.fontSize : state.readerFontSize);
  const lineHeight = normalizeReaderLineHeight(prefs.lineHeight != null ? prefs.lineHeight : state.readerLineHeight);
  const sepia = typeof prefs.sepia === "boolean" ? prefs.sepia : Boolean(state.readerSepia);
  state.readerFontSize = fontSize;
  state.readerLineHeight = lineHeight;
  state.readerSepia = sepia;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${fontSize}px`);
    document.documentElement.style.setProperty("--reader-line-height", String(lineHeight));
  }
  if (persist && typeof lazyHooks.saveReaderPrefsToStorage === "function") lazyHooks.saveReaderPrefsToStorage();
  if (typeof lazyHooks.syncTypographyControlsUI === "function") lazyHooks.syncTypographyControlsUI();
  return { fontSize, lineHeight, sepia };
}


function normalizeBookmarksList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const v of raw) {
    const num = Number(v);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

function normalizeCollectionsStore(raw, legacyBookmarks = []) {
  const fallbackFav = {
    id: DEFAULT_COLLECTION_ID,
    name: FAVORITES_TAG,
    isDefault: true,
    items: normalizeBookmarksList(legacyBookmarks)
  };
  if (!Array.isArray(raw) || !raw.length) {
    return [fallbackFav];
  }
  const seenIds = new Set();
  const out = [];
  let favCol = null;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
    const id = isDef ? DEFAULT_COLLECTION_ID : (typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `col-${out.length + 1}`);
    if (seenIds.has(id)) continue;
    const name = isDef
      ? FAVORITES_TAG
      : (typeof entry.name === "string" ? entry.name.trim().slice(0, 40) : "");
    if (!name) continue;
    seenIds.add(id);
    const col = {
      id,
      name,
      isDefault: isDef,
      items: normalizeBookmarksList(entry.items)
    };
    if (isDef) favCol = col;
    else out.push(col);
  }
  if (!favCol) {
    favCol = fallbackFav;
  } else if (legacyBookmarks.length) {
    favCol.items = normalizeBookmarksList([...favCol.items, ...legacyBookmarks]);
  }
  return [favCol, ...out];
}

function syncBookmarksFromCollections() {
  const fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  state.bookmarks = fav ? [...fav.items] : [];
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(state.bookmarks));
  } catch {}
}

function saveCollectionsStore() {
  syncBookmarksFromCollections();
  try {
    localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(state.collections));
  } catch {}
}

function getDefaultCollection() {
  let fav = state.collections.find(c => c.id === DEFAULT_COLLECTION_ID);
  if (!fav) {
    fav = { id: DEFAULT_COLLECTION_ID, name: FAVORITES_TAG, isDefault: true, items: [] };
    state.collections.unshift(fav);
  }
  return fav;
}

function getItemCollectionIds(itemId) {
  const num = Number(itemId);
  if (!Number.isInteger(num)) return [];
  return (state.collections || []).filter(c => c.items.includes(num)).map(c => c.id);
}

function isItemInAnyCollection(itemId) {
  return getItemCollectionIds(itemId).length > 0;
}


function pruneReadingProgressMap(map, maxItems = READING_PROGRESS_MAX_ITEMS) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return {};
  const entries = [];
  for (const [k, v] of Object.entries(map)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id <= 0 || !v || typeof v !== "object") continue;
    const ratio = Number(v.ratio);
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) continue;
    const updatedAt = Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    entries.push([String(id), { ratio: Math.round(ratio * 1000) / 1000, updatedAt }]);
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const pruned = {};
  for (const [k, v] of entries.slice(0, maxItems)) {
    pruned[k] = v;
  }
  return pruned;
}

function getSavedReadingProgress(itemId) {
  const rec = state.readingProgress && state.readingProgress[String(itemId)];
  if (!rec || typeof rec !== "object") return null;
  const ratio = Number(rec.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.03 || ratio >= 0.98) return null;
  return rec;
}

function recordRecentRead(itemId, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return;
  const filtered = (state.recentReads || []).filter(r => r && Number(r.id) !== num);
  filtered.unshift({ id: num, updatedAt: nowMs });
  state.recentReads = filtered.slice(0, RECENT_READS_MAX_ITEMS);
  try {
    localStorage.setItem(RECENT_READS_KEY, JSON.stringify(state.recentReads));
  } catch {}
  if (state.renderedTabs.library) lazyHooks.renderLibraryRecent?.();
  else state.dirtyTabs.library = true;
}

function loadReaderPrefs() {
  let savedFont = READER_FONT_DEFAULT;
  let savedLh = READER_LINE_HEIGHT_DEFAULT;
  let savedSepia = false;
  try {
    const rawPrefs = localStorage.getItem(READER_PREFS_KEY);
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed && typeof parsed === "object") {
        if (parsed.fontSize != null) savedFont = clampReaderFontSize(parsed.fontSize);
        if (parsed.lineHeight != null) savedLh = normalizeReaderLineHeight(parsed.lineHeight);
        if (typeof parsed.sepia === "boolean") savedSepia = parsed.sepia;
      }
    } else {
      const rawFont = localStorage.getItem(READER_FONT_SIZE_KEY);
      if (rawFont !== null && rawFont !== "") {
        savedFont = clampReaderFontSize(Number(rawFont));
      }
    }
  } catch {}
  applyReaderPrefs({ fontSize: savedFont, lineHeight: savedLh, sepia: savedSepia }, false);

  let legacyBookmarks = [];
  try {
    const rawBm = localStorage.getItem(BOOKMARKS_KEY);
    if (rawBm) legacyBookmarks = normalizeBookmarksList(JSON.parse(rawBm));
  } catch {
    legacyBookmarks = [];
  }

  let savedCollections = null;
  try {
    const rawCols = localStorage.getItem(COLLECTIONS_KEY);
    if (rawCols) savedCollections = JSON.parse(rawCols);
  } catch {
    savedCollections = null;
  }
  state.collections = normalizeCollectionsStore(savedCollections, legacyBookmarks);
  syncBookmarksFromCollections();

  try {
    const rawProg = localStorage.getItem(READING_PROGRESS_KEY);
    state.readingProgress = rawProg ? pruneReadingProgressMap(JSON.parse(rawProg)) : {};
  } catch {
    state.readingProgress = {};
  }

  try {
    const rawRec = localStorage.getItem(RECENT_READS_KEY);
    const parsedRec = rawRec ? JSON.parse(rawRec) : [];
    state.recentReads = Array.isArray(parsedRec)
      ? parsedRec.filter(r => r && Number.isInteger(Number(r.id)) && Number(r.id) > 0).slice(0, RECENT_READS_MAX_ITEMS)
      : [];
  } catch {
    state.recentReads = [];
  }
}

function saveBookmarks() {
  const fav = getDefaultCollection();
  fav.items = normalizeBookmarksList(state.bookmarks);
  saveCollectionsStore();
}

function isBookmarked(id) {
  const num = Number(id);
  return Array.isArray(state.bookmarks) && state.bookmarks.includes(num);
}

function setModalItemActionsVisible(visible) {
  const box = $("#dlgItemActions");
  if (box) box.hidden = !visible;
  if (!visible && typeof coreHooks.setModalTabsVisible === "function") coreHooks.setModalTabsVisible(false);
}

function syncModalReaderActions(item) {
  const hasItem = Boolean(item);
  const hasArabic = Boolean(item && typeof item.arabic_text === "string" && item.arabic_text.trim());
  setModalItemActionsVisible(hasItem);
  const decBtn = $("#dlgFontDecBtn");
  const incBtn = $("#dlgFontIncBtn");
  const copyBtn = $("#dlgCopyBtn");
  if (decBtn) decBtn.hidden = !hasArabic;
  if (incBtn) incBtn.hidden = !hasArabic;
  if (copyBtn) copyBtn.hidden = !hasArabic;
  applyReaderFontSize(state.readerFontSize || READER_FONT_DEFAULT, false);
  const bmBtn = $("#dlgBookmarkBtn");
  if (bmBtn && item) {
    const saved = isBookmarked(item.id);
    bmBtn.setAttribute("aria-pressed", String(saved));
    const label = saved ? "إزالة من المفضلة" : "حفظ في المفضلة";
    bmBtn.setAttribute("aria-label", label);
    bmBtn.setAttribute("title", label);
    setSvgIcon($(".ms", bmBtn), saved ? "bookmark-fill" : "bookmark");
  }
}


export {
  HIJRI_CONFIG,
  HIJRI_MONTHS,
  DOW_NAMES,
  WUDU_STEPS,
  PROGRESS_KEY,
  LEGACY_COMPLETIONS_KEY,
  PROGRESS_MAX_DAYS,
  DAILY_LOG_KEY,
  DAILY_LOG_MAX_DAYS,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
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
  RECENT_READS_KEY,
  FIRED_ALERTS_KEY,
  ALERT_PREFS_KEY,
  ADHAN_AUDIO_CACHE,
  ALERT_CATCHUP_MS,
  ADHAN_CLIPS,
  DEFAULT_ALERT_PREFS,
  VALID_PRE_ALERT_MINUTES,
  VALID_ALERT_SOUND_MODES,
  isAdhanClipMode,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
  READER_LINE_HEIGHTS,
  READER_LINE_HEIGHT_DEFAULT,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  READING_PROGRESS_DEBOUNCE_MS,
  RECENT_READS_MAX_ITEMS,
  FAVORITES_TAG,
  DEFAULT_LOCATION,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  VALID_LOCATION_SOURCES,
  readUnifiedLocationSettingsRaw,
  readOnlineGeocodingEnabled,
  isValidCoords,
  parseSavedLocationRecord,
  readSavedLocation,
  INITIAL_LOCATION,
  WORSHIP_TOGGLES,
  state,
  $,
  $$,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  dismissToast,
  toast,
  escapeHtml,
  buildAccessibleButtonLabel,
  worshipRenderState,
  CALC_SETTINGS_KEY,
  CALC_SETTINGS_VERSION,
  CALC_ANGLE_MIN,
  CALC_ANGLE_MAX,
  CALC_OFFSET_MIN,
  CALC_OFFSET_MAX,
  CALC_METHODS,
  VALID_CALC_METHOD_IDS,
  HIGH_LATITUDE_RULES,
  VALID_HIGH_LAT_RULES,
  ASR_MADHABS,
  VALID_ASR_MADHABS,
  PRAYER_ADJUSTMENT_FIELDS,
  DEFAULT_CALC_SETTINGS,
  cloneDefaultCalcSettings,
  parseCalcNumber,
  clampAngle,
  clampOffset,
  normalizeCalcSettings,
  readCalcSettings,
  persistCalcSettings,
  getCalcMethodMeta,
  getCalcSettingsKey,
  countNonZeroAdjustments,
  syncCalcMethodSummary,
  getLocationPillText,
  getLocationSourceLabel,
  syncUnconfirmedLocationBanner,
  syncLocationUI,
  QIBLA_ALIGNMENT_THRESHOLD_DEG,
  QIBLA_SENSOR_TIMEOUT_MS,
  ARABIC_CARDINAL_DIRECTIONS,
  normalizeAngle,
  shortestAngleDelta,
  computeQiblaBearing,
  getArabicCardinalDirection,
  formatQiblaDegreeText,
  formatQiblaBearingSummary,
  syncQiblaInlineUI,
  renderQiblaLaunchButtonHtml,
  TASBIH_PRESETS,
  getTasbihPreset,
  getTasbihStageInfo,
  TASBIH_PRESET_ORDER,
  STATION_TASBIH_PRESETS,
  normalizeTasbihState,
  saveTasbihState,
  loadTasbihState,
  syncTasbihFabBadge,
  buildTasbihLaunchButtonsHtml,
  clampReaderFontSize,
  normalizeReaderLineHeight,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderPrefs,
  normalizeBookmarksList,
  normalizeCollectionsStore,
  syncBookmarksFromCollections,
  saveCollectionsStore,
  getDefaultCollection,
  getItemCollectionIds,
  isItemInAnyCollection,
  pruneReadingProgressMap,
  getSavedReadingProgress,
  recordRecentRead,
  loadReaderPrefs,
  saveBookmarks,
  isBookmarked,
  setModalItemActionsVisible,
  syncModalReaderActions
};
