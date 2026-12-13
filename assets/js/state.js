// Shared state, constants, core DOM/a11y helpers, and hook registries (leaf ES module).
// @stitch-module-header-start
export const coreHooks = Object.create(null);
export const lazyHooks = Object.create(null);
export const sharedRefs = {
  activeCalcHubGuard: null,
  modalRequestToken: 0,
  modalAbortController: null,
};
const renderTasbihUI = (...args) => lazyHooks.renderTasbihUI?.(...args);
const _QIBLA_CARDINALS = ["الشمال","الشمال الشرقي","الشرق","الجنوب الشرقي","الجنوب","الجنوب الغربي","الغرب","الشمال الغربي"];
function formatQiblaBearingSummary(lat, lng, source = "default") {
  if (typeof lazyHooks.formatQiblaBearingSummary === "function") {
    return lazyHooks.formatQiblaBearingSummary(lat, lng, source);
  }
  const latNum = Number(lat);
  const lngNum = Number(lng);
  const raw = Number.isFinite(latNum) && Number.isFinite(lngNum) && globalThis.AstroEngine?.computeQibla
    ? Number(globalThis.AstroEngine.computeQibla(latNum, lngNum))
    : 0;
  const bearing = Number.isFinite(raw) ? ((raw % 360) + 360) % 360 : 0;
  const degreeText = `${bearing.toFixed(1)}°`;
  const cardinal = _QIBLA_CARDINALS[Math.floor(((bearing + 22.5) % 360) / 45)] || _QIBLA_CARDINALS[0];
  const isGps = source === "gps";
  const isDefault = source === "default";
  const sourceLabel = isGps
    ? "موقع GPS"
    : (isDefault ? "موقع افتراضي" : (typeof coreHooks.getLocationSourceLabel === "function" ? coreHooks.getLocationSourceLabel(source) : "موقع محفوظ"));
  return { bearing, degreeText, cardinal, isGps, isDefault, sourceLabel };
}
// @stitch-module-header-end

// @stitch-chunk:00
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
const QADA_LEDGER_KEY = "mafatih_qada_ledger";
const QADA_CATEGORY_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"];
const QADA_RECENT_LOG_MAX = 20;
const QADA_DAILY_PACE_MIN = 1;
const QADA_DAILY_PACE_MAX = 5;
const QADA_MAX_COUNT = 1000000;
const QADA_AUTO_ACCRUAL_MAX_DAYS = 7;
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
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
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
    const raw = JSON.parse((typeof localStorage !== "undefined" ? localStorage.getItem(ALERT_PREFS_KEY) : null) || "null");
    return normalizeAlertPrefs(raw);
  } catch {
    return normalizeAlertPrefs(null);
  }
}

function saveAlertPrefs(prefs) {
  const normalized = normalizeAlertPrefs(prefs);
  try {
    localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(normalized));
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
const READER_KEEP_AWAKE_DEFAULT = true;
const READER_AUTO_SCROLL_SPEEDS = [16, 28, 44, 64, 90];
const READER_AUTO_SCROLL_SPEED_DEFAULT = 28;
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
const VALID_LOCATION_SOURCES = new Set(["default", "catalog", "nominatim", "gps", "ip", "manual"]);
const IP_GEOLOCATION_ENDPOINT = "https://get.geojs.io/v1/ip/geo.json";
const IP_GEOLOCATION_TIMEOUT_MS = 4000;
const IP_GEOLOCATION_NEAREST_KM = 120;

function readUnifiedLocationSettingsRaw() {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = (typeof localStorage !== "undefined" ? localStorage.getItem(LOCATION_SETTINGS_KEY) : null);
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
    const rawNew = (typeof localStorage !== "undefined" ? localStorage.getItem(LOCATION_STORAGE_KEY) : null);
    if (rawNew) {
      const parsedNew = JSON.parse(rawNew);
      const recNew = parseSavedLocationRecord(parsedNew, "gps");
      if (recNew) return recNew;
    }
    const rawLegacy = (typeof localStorage !== "undefined" ? localStorage.getItem("mafatih_coords") : null);
    if (rawLegacy) {
      const parsedLegacy = JSON.parse(rawLegacy);
      const legacySource = (typeof localStorage !== "undefined" ? localStorage.getItem("mafatih_coords_source") : null) || "gps";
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
const TIMER_FILTERS_STORAGE_KEY = "mafatih_timer_filters_v1";
const TIMER_FILTER_DEFS = [
  { key: "obligatory", label: "أعمال فريضة", lockedAlways: true },
  { key: "nightPrayer", label: "صلاة الليل", lockedAlways: false },
  { key: "nawafil", label: "نوافل", lockedAlways: false },
  { key: "taqibat", label: "تعقيبات", lockedAlways: false },
  { key: "adhkar", label: "أذكار وأدعية", lockedAlways: false }
];

function loadTimerFilters() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(TIMER_FILTERS_STORAGE_KEY) || "null");
  } catch {}
  if (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function") {
    return WorshipSchedule.normalizeTimerFilters(raw);
  }
  const src = raw && typeof raw === "object" ? raw : {};
  const nawafil = typeof src.nawafil === "boolean" ? src.nawafil : true;
  const nightPrayerRaw = typeof src.nightPrayer === "boolean" ? src.nightPrayer : true;
  return {
    obligatory: true,
    nightPrayer: nawafil ? true : nightPrayerRaw,
    nawafil,
    taqibat: typeof src.taqibat === "boolean" ? src.taqibat : true,
    adhkar: typeof src.adhkar === "boolean" ? src.adhkar : true,
    nightPrayerBeforeNawafil: typeof src.nightPrayerBeforeNawafil === "boolean" ? src.nightPrayerBeforeNawafil : (nawafil ? true : nightPrayerRaw)
  };
}

function saveTimerFilters(filters) {
  try {
    localStorage.setItem(TIMER_FILTERS_STORAGE_KEY, JSON.stringify({
      nightPrayer: Boolean(filters.nightPrayer),
      nawafil: Boolean(filters.nawafil),
      taqibat: Boolean(filters.taqibat),
      adhkar: Boolean(filters.adhkar),
      nightPrayerBeforeNawafil: Boolean(filters.nightPrayerBeforeNawafil)
    }));
  } catch {}
}

const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: "mafatih_shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: "mafatih_asr_fadila" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: "mafatih_isha_opt" }
];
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
  backupDialogOpen: false,
  linkedBackupHandle: null,
  linkedBackupUpdatedAt: null,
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
    (typeof localStorage !== "undefined" ? localStorage.getItem(storageKey) : null) === "1"
  ])),
  timerFilters: loadTimerFilters(),
  firedToday: {},
  alertPrefs: loadAlertPrefs(),
  otherLimit: 40,
  calSearchLimit: 20,
  calSearch: "",
  globalSearch: "",
  globalSearchTemporal: "all",
  globalSearchType: "all",
  globalSearchCategory: "all",
  globalSearchLimit: 25,
  bodyTextSearchEnabled: false,
  recentSearches: [],
  otherSearch: "",
  otherSearchAllCatalog: true,
  otherTag: "الكل",
  otherType: "الكل",
  readerFontSize: READER_FONT_DEFAULT,
  readerLineHeight: READER_LINE_HEIGHT_DEFAULT,
  readerSepia: false,
  readerKeepAwake: READER_KEEP_AWAKE_DEFAULT,
  readerAutoScrollSpeed: READER_AUTO_SCROLL_SPEED_DEFAULT,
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
  qadaLedger: {
    counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
    baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  },
  qadaUndoSnapshot: null,
  historyRangeDays: 7,
  trackerMafatihQuery: "",
  trackerMafatihLimit: 15,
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
  const hasFocus = document.activeElement === control || control.contains(document.activeElement);
  if ((hasFocus || force) && target && typeof target.focus === "function") {
    target.focus();
  }
  control.hidden = true;
}

/* Ripple feedback */
if (typeof addEventListener === "function") addEventListener("pointerdown", e => {
  if (e.button > 0 || !e.target.closest) return;
  const h = e.target.closest(".sl");
  if (!h || h.disabled) return;
  const r = h.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const d = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
  const host = document.createElement("span");
  host.className = "rp-host";
  host.setAttribute("aria-hidden", "true");
  const w = document.createElement("span");
  w.className = "rp";
  w.style.cssText = `width:${d}px;height:${d}px;left:${x - d / 2}px;top:${y - d / 2}px`;
  host.appendChild(w);
  h.appendChild(host);
  const t0 = performance.now();
  const end = () => {
    removeEventListener("pointerup", end);
    removeEventListener("pointercancel", end);
    setTimeout(() => { w.classList.add("out"); setTimeout(() => host.remove(), 320); }, Math.max(0, 225 - (performance.now() - t0)));
  };
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);
}, { passive: true });

if (typeof addEventListener === "function") addEventListener("scroll", () => $("#appBar").classList.toggle("scrolled", scrollY > 4), { passive: true });

// @stitch-chunk-end

// @stitch-chunk:10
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
    const raw = (typeof localStorage !== "undefined" ? localStorage.getItem(TASBIH_STATE_KEY) : null);
    state.tasbih = normalizeTasbihState(raw ? JSON.parse(raw) : null);
  } catch {
    state.tasbih = normalizeTasbihState(null);
  }
  syncTasbihFabBadge();
}

function vibrateTasbih(kind) {
  try {
    if (state.tasbih && state.tasbih.haptic === false) return;
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    if (kind === "complete") navigator.vibrate([40, 60, 40, 60, 80]);
    else if (kind === "stage") navigator.vibrate([25, 40, 25]);
    else navigator.vibrate(15);
  } catch {}
}

function setTasbihHaptic(enabled) {
  state.tasbih.haptic = Boolean(enabled);
  saveTasbihState();
  renderTasbihUI();
}

function syncTasbihFabBadge() {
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

// @stitch-chunk-end

// @stitch-chunk:12
function buildTasbihLaunchButtonsHtml(stationId) {
  const presetIds = STATION_TASBIH_PRESETS[stationId];
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const p = TASBIH_PRESETS[pid];
    if (!p) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${p.id}" aria-label="${p.launchLabel}">${ic("tasbih", "s16")}<span>${p.launchLabel}</span></button>`;
  }).join("") + `</div>`;
}

// @stitch-chunk-end

// @stitch-chunk:15
function renderQiblaLaunchButtonHtml() {
  const summary = formatQiblaBearingSummary(
    state.coords.lat,
    state.coords.lng,
    state.location && state.location.source ? state.location.source : "default"
  );
  return `
    <div class="qibla-inline-row">
      <button type="button" class="qibla-launch-btn sl" id="dlgQiblaBtn" aria-label="بوصلة اتجاه القبلة (${summary.cardinal}) — فتح البوصلة">
        <span class="qibla-badge-arrow" aria-hidden="true">
          <svg class="qibla-arrow-svg" id="dlgQiblaArrow" viewBox="0 0 24 24" data-bearing="${summary.bearing.toFixed(1)}" style="transform:rotate(${summary.bearing.toFixed(1)}deg)" aria-hidden="true"><path d="M12 2.5L18.5 19.5L12 15.8L5.5 19.5Z"/></svg>
        </span>
        <span>بوصلة القبلة</span>
        <span class="qibla-launch-cardinal" id="dlgQiblaCardinal">${summary.cardinal}</span>
      </button>
    </div>
  `;
}

// @stitch-chunk-end

// @stitch-chunk:25
async function copyTextFallback(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return true;
  }
  if (typeof document !== "undefined" && document.body) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-9999px;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      return true;
    } finally {
      ta.remove();
    }
  }
  return false;
}

// @stitch-chunk-end

// @stitch-module-footer-start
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
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_RECENT_LOG_MAX,
  QADA_DAILY_PACE_MIN,
  QADA_DAILY_PACE_MAX,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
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
  READER_KEEP_AWAKE_DEFAULT,
  READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  READING_PROGRESS_DEBOUNCE_MS,
  RECENT_READS_MAX_ITEMS,
  FAVORITES_TAG,
  DEFAULT_LOCATION,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  IP_GEOLOCATION_ENDPOINT,
  IP_GEOLOCATION_TIMEOUT_MS,
  IP_GEOLOCATION_NEAREST_KM,
  VALID_LOCATION_SOURCES,
  readUnifiedLocationSettingsRaw,
  readOnlineGeocodingEnabled,
  isValidCoords,
  parseSavedLocationRecord,
  readSavedLocation,
  INITIAL_LOCATION,
  WORSHIP_TOGGLES,
  TIMER_FILTER_DEFS,
  saveTimerFilters,
  state,
  $,
  $$,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  STATION_TASBIH_PRESETS,
  getTasbihPreset,
  getTasbihStageInfo,
  normalizeTasbihState,
  saveTasbihState,
  loadTasbihState,
  vibrateTasbih,
  setTasbihHaptic,
  syncTasbihFabBadge,
  buildTasbihLaunchButtonsHtml,
  renderQiblaLaunchButtonHtml,
  copyTextFallback
};
// @stitch-module-footer-end
