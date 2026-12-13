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
    const raw = JSON.parse(localStorage.getItem(ALERT_PREFS_KEY) || "null");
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
    localStorage.getItem(storageKey) === "1"
  ])),
  timerFilters: loadTimerFilters(),
  firedToday: {},
  alertPrefs: loadAlertPrefs(),
  otherLimit: 40,
  calSearchLimit: 20,
  calSearch: "",
  globalSearch: "",
  globalSearchTemporal: "all",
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

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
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
addEventListener("pointerdown", e => {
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

addEventListener("scroll", () => $("#appBar").classList.toggle("scrolled", scrollY > 4), { passive: true });

/* Auto-hiding Tasbih FAB on Downward Scroll & Input Focus */
const FAB_SCROLL_DELTA = 12;
let fabLastScrollY = Math.max(0, window.scrollY || 0);
let fabScrollTicking = false;
let tasbihFabInputFocused = false;

function isTextInputElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = (el.type || "text").toLowerCase();
  return !["checkbox", "radio", "button", "submit", "reset", "range", "file", "color", "hidden"].includes(type);
}

function resetTasbihFabScrollState() {
  fabLastScrollY = Math.max(0, window.scrollY || 0);
  const fab = $("#tasbihFab");
  if (fab) fab.classList.remove("is-scroll-hidden");
}

function updateTasbihFabOnScroll() {
  fabScrollTicking = false;
  const y = Math.max(0, window.scrollY || 0);
  const fab = $("#tasbihFab");
  if (!fab || fab.hidden) {
    fabLastScrollY = y;
    return;
  }
  if (y <= FAB_SCROLL_DELTA) {
    fab.classList.remove("is-scroll-hidden");
    fabLastScrollY = y;
    return;
  }
  const delta = y - fabLastScrollY;
  if (delta > FAB_SCROLL_DELTA) {
    fab.classList.add("is-scroll-hidden");
    fabLastScrollY = y;
  } else if (delta < -FAB_SCROLL_DELTA) {
    fab.classList.remove("is-scroll-hidden");
    fabLastScrollY = y;
  }
}

addEventListener("scroll", () => {
  if (!fabScrollTicking) {
    fabScrollTicking = true;
    requestAnimationFrame(updateTasbihFabOnScroll);
  }
}, { passive: true });

document.addEventListener("focusin", e => {
  if (isTextInputElement(e.target)) {
    tasbihFabInputFocused = true;
    if (typeof syncTasbihFabVisibility === "function") syncTasbihFabVisibility();
  }
});

document.addEventListener("focusout", e => {
  if (isTextInputElement(e.target)) {
    tasbihFabInputFocused = isTextInputElement(e.relatedTarget);
    if (typeof syncTasbihFabVisibility === "function") {
      syncTasbihFabVisibility({ inputFocused: tasbihFabInputFocused });
    }
  }
});

function dismissToast() {
  clearTimeout(toast._t);
  toast._t = null;
  const el = $("#snack");
  if (el) el.hidden = true;
  const actionBtn = $("#snackActionBtn");
  if (actionBtn) {
    actionBtn.hidden = true;
    actionBtn.textContent = "";
    actionBtn.onclick = null;
  }
}

function toast(msg, variantOrOptions = "success") {
  const opts = variantOrOptions && typeof variantOrOptions === "object"
    ? variantOrOptions
    : { variant: variantOrOptions };
  const variant = opts.variant || "success";
  const iconName = variant === "error" || variant === "warn"
    ? "error"
    : variant === "info"
      ? "info"
      : "check_circle";
  setSvgIcon($("#snackIcon"), iconName);
  $("#snackMsg").textContent = msg;
  const actionBtn = $("#snackActionBtn");
  const hasAction = Boolean(opts.actionLabel && typeof opts.onAction === "function");
  if (actionBtn) {
    if (hasAction) {
      actionBtn.textContent = opts.actionLabel;
      actionBtn.hidden = false;
      actionBtn.onclick = () => {
        const cb = opts.onAction;
        dismissToast();
        cb();
      };
    } else {
      actionBtn.hidden = true;
      actionBtn.textContent = "";
      actionBtn.onclick = null;
    }
  }
  $("#snack").hidden = false;
  clearTimeout(toast._t);
  const duration = Number.isFinite(opts.duration) ? opts.duration : (hasAction ? 6000 : 2600);
  toast._t = setTimeout(() => { dismissToast(); }, duration);
}

/* Theme & High-Contrast Mode */
function applyTheme(t) {
  const mode = t === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", mode);
  if ($("#themeIcon")) setSvgIcon($("#themeIcon"), mode === "dark" ? "light_mode" : "dark_mode");
  if ($("#themeMeta")) $("#themeMeta").content = mode === "dark" ? "#0F1511" : "#F5FBF6";
  const settingsToggle = $("#settingsThemeToggle");
  if (settingsToggle) settingsToggle.checked = mode === "dark";
  try { localStorage.setItem("mafatih_theme", mode); } catch {}
}
applyTheme(localStorage.getItem("mafatih_theme") || "light");
if ($("#themeBtn")) {
  $("#themeBtn").onclick = () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    announceStatus(next === "dark" ? "تم تفعيل المظهر الداكن" : "تم تفعيل المظهر الفاتح");
  };
}
if ($("#settingsThemeToggle")) {
  $("#settingsThemeToggle").onchange = e => {
    const next = e.target.checked ? "dark" : "light";
    applyTheme(next);
    announceStatus(next === "dark" ? "تم تفعيل المظهر الداكن" : "تم تفعيل المظهر الفاتح");
  };
}

const contrastMQ = window.matchMedia && window.matchMedia("(prefers-contrast: more)");
function isHighContrastActive() {
  const attr = document.documentElement.getAttribute("data-contrast");
  if (attr === "high") return true;
  if (attr === "normal") return false;
  return Boolean(contrastMQ && contrastMQ.matches);
}
function syncContrastBtn() {
  const active = isHighContrastActive();
  const btn = $("#contrastBtn");
  if (btn) btn.setAttribute("aria-pressed", String(active));
  const settingsToggle = $("#settingsContrastToggle");
  if (settingsToggle) settingsToggle.checked = active;
}
function applyContrast(mode, persist = true) {
  if (mode === "high" || mode === "normal") {
    document.documentElement.setAttribute("data-contrast", mode);
    if (persist) { try { localStorage.setItem("mafatih_contrast", mode); } catch {} }
  } else {
    document.documentElement.removeAttribute("data-contrast");
    if (persist) { try { localStorage.removeItem("mafatih_contrast"); } catch {} }
  }
  syncContrastBtn();
}
applyContrast(localStorage.getItem("mafatih_contrast"), false);
if (contrastMQ && contrastMQ.addEventListener) {
  contrastMQ.addEventListener("change", () => {
    if (!localStorage.getItem("mafatih_contrast")) syncContrastBtn();
  });
}
if ($("#contrastBtn")) {
  $("#contrastBtn").onclick = () => {
    const next = isHighContrastActive() ? "normal" : "high";
    applyContrast(next, true);
    announceStatus(next === "high" ? "تم تفعيل وضع التباين العالي" : "تم إيقاف وضع التباين العالي");
  };
}
if ($("#settingsContrastToggle")) {
  $("#settingsContrastToggle").onchange = e => {
    const next = e.target.checked ? "high" : "normal";
    applyContrast(next, true);
    announceStatus(next === "high" ? "تم تفعيل وضع التباين العالي" : "تم إيقاف وضع التباين العالي");
  };
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

/* Header Popovers */
const HEADER_POPOVERS = [
  { wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }
];

function closeHeaderPopovers(exceptPanelId = null) {
  let closedTrigger = null;
  HEADER_POPOVERS.forEach(p => {
    const panel = $(p.panel);
    const trigger = $(p.trigger);
    if (!panel || !trigger) return;
    if (exceptPanelId && panel.id === exceptPanelId) return;
    if (!panel.hidden) {
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      closedTrigger = trigger;
    }
  });
  return closedTrigger;
}

function toggleHeaderPopover(panelId, triggerId, onOpen) {
  const panel = $(`#${panelId}`);
  const trigger = $(`#${triggerId}`);
  if (!panel || !trigger) return false;
  const willOpen = panel.hidden;
  closeHeaderPopovers(willOpen ? panelId : null);
  if (willOpen && onOpen) onOpen();
  panel.hidden = !willOpen;
  trigger.setAttribute("aria-expanded", String(willOpen));
  return willOpen;
}

document.addEventListener("click", e => {
  const insideAny = HEADER_POPOVERS.some(p => e.target.closest(p.wrap));
  if (!insideAny) closeHeaderPopovers();
});

/* Notifications Popover */
function updateAlertCacheStatusUI(text, visible = true) {
  const el = $("#alertCacheStatus");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !visible || !text;
}

function ensureNotifOffsetSection() {
  if (typeof document === "undefined" || typeof $ !== "function") return null;
  let el = $("#alertPreOffsetSelect");
  if (el) return el;
  const soundSec = $("#notifSoundSection");
  if (!soundSec || !soundSec.parentNode) return null;
  const sec = document.createElement("div");
  sec.className = "notif-section";
  sec.id = "notifOffsetSection";
  sec.innerHTML =
    '<label class="notif-section-title" for="alertPreOffsetSelect">التذكير قبل دخول الوقت</label>' +
    '<select class="notif-sound-select" id="alertPreOffsetSelect">' +
      '<option value="0">عند دخول الوقت فقط</option>' +
      '<option value="5">قبل 5 دقائق</option>' +
      '<option value="10">قبل 10 دقائق</option>' +
      '<option value="15">قبل 15 دقيقة</option>' +
    '</select>';
  soundSec.parentNode.insertBefore(sec, soundSec);
  return $("#alertPreOffsetSelect");
}

function syncAlertPrefsUI() {
  const prefs = normalizeAlertPrefs(typeof state !== "undefined" ? state.alertPrefs : null);
  const pop = $("#notifPopover");
  if (pop && typeof pop.querySelectorAll === "function") {
    pop.querySelectorAll("input[data-alert-key]").forEach(input => {
      const key = input.getAttribute("data-alert-key");
      if (key && key in prefs) input.checked = Boolean(prefs[key]);
    });
  }
  const offsetSelect = ensureNotifOffsetSection();
  if (offsetSelect) offsetSelect.value = String(prefs.preAlertMinutes);
  const soundSelect = $("#alertSoundSelect");
  if (soundSelect) {
    if (typeof document !== "undefined" && !soundSelect.querySelector('optgroup[data-adhan-group="1"]')) {
      const grp = document.createElement("optgroup");
      grp.label = "مقاطع الأذان (محفوظة دون إنترنت)";
      grp.setAttribute("data-adhan-group", "1");
      Object.values(ADHAN_CLIPS).forEach(clip => {
        const opt = document.createElement("option");
        opt.value = clip.id;
        opt.textContent = clip.label;
        grp.appendChild(opt);
      });
      soundSelect.appendChild(grp);
    }
    soundSelect.value = prefs.soundMode;
  }
  if (isAdhanClipMode(prefs.soundMode) && typeof isAdhanClipCached === "function") {
    isAdhanClipCached(prefs.soundMode).then(cached => {
      if (normalizeAlertPrefs(state.alertPrefs).soundMode !== prefs.soundMode) return;
      updateAlertCacheStatusUI(cached ? "مقطع الأذان محفوظ للتشغيل دون إنترنت." : "سيُحفظ مقطع الأذان عند المعاينة أو الاختيار.", true);
    }).catch(() => {});
  } else {
    updateAlertCacheStatusUI("", false);
  }
}

function syncNotifBtn() {
  const btn = $("#notifBtn");
  const icon = $("#notifIcon");
  const badge = $("#notifStateBadge");
  const status = $("#notifStatusText");
  const steps = $("#notifRecoverySteps");
  const defaultLocWarn = $("#notifDefaultLocWarn");
  const enableBtn = $("#notifEnableBtn");
  const isDefaultLoc = Boolean(typeof state !== "undefined" && state.location && state.location.source === "default");
  btn.hidden = false;
  if (typeof syncAlertPrefsUI === "function") syncAlertPrefsUI();

  if (!("Notification" in window)) {
    setSvgIcon(icon, "notifications_off");
    btn.setAttribute("aria-label", "الإشعارات غير مدعومة في هذا المتصفح");
    btn.title = "الإشعارات غير مدعومة";
    badge.textContent = "غير مدعومة";
    badge.className = "pop-badge warn";
    status.textContent = "هذا المتصفح لا يدعم إشعارات الويب لتنبيهات أوقات الصلاة.";
    if (enableBtn) enableBtn.hidden = true;
    if (defaultLocWarn) defaultLocWarn.hidden = true;
    steps.innerHTML = "";
    steps.hidden = true;
    return;
  }

  const perm = Notification.permission;
  if (perm === "granted") {
    setSvgIcon(icon, "notifications_active");
    btn.setAttribute("aria-label", "الإشعارات مفعّلة — عرض الحالة");
    btn.title = "الإشعارات مفعّلة";
    badge.textContent = "مفعّلة";
    badge.className = "pop-badge ok";
    status.textContent = "تنبيهات أوقات الصلاة والأعمال اليومية مفعّلة وستصلك عند دخول كل وقت أثناء بقاء التطبيق مفتوحاً.";
    if (enableBtn) enableBtn.hidden = true;
    if (defaultLocWarn) defaultLocWarn.hidden = !isDefaultLoc;
    steps.innerHTML = "";
    steps.hidden = true;
  } else if (perm === "denied") {
    setSvgIcon(icon, "notifications_off");
    btn.setAttribute("aria-label", "الإشعارات محظورة — عرض خطوات التفعيل");
    btn.title = "الإشعارات محظورة";
    badge.textContent = "محظورة";
    badge.className = "pop-badge warn";
    status.textContent = "تم حظر الإشعارات في المتصفح. لإعادة تفعيلها اتبع الخطوات التالية:";
    if (enableBtn) enableBtn.hidden = true;
    if (defaultLocWarn) defaultLocWarn.hidden = true;
    steps.innerHTML = [
      "اضغط على أيقونة القفل أو إعدادات الموقع بجانب عنوان الصفحة في شريط المتصفح.",
      "افتح قسم «الأذونات» أو «إعدادات الموقع» ثم غيّر خيار «الإشعارات» إلى «سماح».",
      "أعد تحميل الصفحة لتبدأ التنبيهات بالعمل تلقائياً."
    ].map(s => `<li>${s}</li>`).join("");
    steps.hidden = false;
  } else {
    setSvgIcon(icon, "notifications");
    btn.setAttribute("aria-label", "تفعيل الإشعارات");
    btn.title = "تفعيل الإشعارات";
    badge.textContent = "غير مفعّلة";
    badge.className = "pop-badge";
    status.textContent = "خصّص تنبيهات الصلوات وصوت الإشعار أدناه، ثم اضغط «تفعيل الإشعارات» للسماح بها أثناء بقاء التطبيق مفتوحاً.";
    if (enableBtn) enableBtn.hidden = false;
    if (defaultLocWarn) defaultLocWarn.hidden = true;
    steps.innerHTML = "";
    steps.hidden = true;
  }
}
syncNotifBtn();
const notifPickCityBtnEl = $("#notifPickCityBtn");
if (notifPickCityBtnEl) {
  notifPickCityBtnEl.onclick = e => {
    e.stopPropagation();
    closeHeaderPopovers();
    openLocationModal($("#notifBtn"));
  };
}
const notifEnableBtnEl = $("#notifEnableBtn");
if (notifEnableBtnEl) {
  notifEnableBtnEl.onclick = async e => {
    e.stopPropagation();
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    if (!("Notification" in window)) {
      toast("هذا المتصفح لا يدعم إشعارات الويب.", "error");
      syncNotifBtn();
      return;
    }
    if (Notification.permission === "denied") {
      syncNotifBtn();
      return;
    }
    const p = await Notification.requestPermission();
    syncNotifBtn();
    if (p === "granted") {
      const isDefaultLoc = Boolean(state.location && state.location.source === "default");
      toast(
        isDefaultLoc
          ? "تم تفعيل الإشعارات، لكنها تستخدم الموقع الافتراضي (العمارة). اختر مدينتك لضبط الأوقات."
          : "تم تفعيل الإشعارات (تعمل التنبيهات أثناء بقاء التطبيق مفتوحاً)",
        isDefaultLoc ? "warn" : "success"
      );
      const now = new Date();
      const coreStations = worshipCache.coreStations || (state.stations || []).filter(s => s.isCore);
      if (coreStations.length) {
        checkStationNotifications(now, coreStations);
        scheduleNextStationAlert(now, coreStations);
        syncScheduleToServiceWorker(now, coreStations, true);
      }
    } else if (p === "denied") {
      toast("تم حظر الإشعارات. يمكنك إعادة تفعيلها من إعدادات الموقع في المتصفح.", "error");
    } else {
      toast("لم يتم تفعيل الإشعارات. يمكنك تفعيلها لاحقاً من زر الجرس.", "warn");
    }
  };
}
const notifPopoverEl = $("#notifPopover");
if (notifPopoverEl) {
  notifPopoverEl.querySelectorAll("input[data-alert-key]").forEach(input => {
    input.onchange = () => {
      const key = input.getAttribute("data-alert-key");
      if (!key) return;
      state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), [key]: input.checked });
      const now = new Date();
      const coreStations = worshipCache.coreStations || (state.stations || []).filter(s => s.isCore);
      if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {
        scheduleNextStationAlert(now, coreStations);
        syncScheduleToServiceWorker(now, coreStations, true);
      }
    };
  });
}
const alertPreOffsetSelectEl = $("#alertPreOffsetSelect");
if (alertPreOffsetSelectEl) {
  alertPreOffsetSelectEl.onchange = () => {
    const mins = Number(alertPreOffsetSelectEl.value);
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), preAlertMinutes: mins });
    const now = new Date();
    const coreStations = worshipCache.coreStations || (state.stations || []).filter(s => s.isCore);
    if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {
      scheduleNextStationAlert(now, coreStations);
      syncScheduleToServiceWorker(now, coreStations, true);
    }
  };
}
const alertSoundSelectEl = $("#alertSoundSelect");
if (alertSoundSelectEl) {
  alertSoundSelectEl.onchange = () => {
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
    const nextMode = alertSoundSelectEl.value;
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), soundMode: nextMode });
    if (isAdhanClipMode(nextMode)) {
      updateAlertCacheStatusUI("جارٍ حفظ مقطع الأذان للتشغيل دون إنترنت...", true);
      if (typeof cacheAdhanClip === "function") {
        cacheAdhanClip(nextMode).then(ok => {
          if (normalizeAlertPrefs(state.alertPrefs).soundMode !== nextMode) return;
          updateAlertCacheStatusUI(
            ok ? "تم حفظ مقطع الأذان للتشغيل دون إنترنت." : "تعذر حفظ المقطع حالياً (تحقق من الاتصال).",
            true
          );
        }).catch(() => {
          updateAlertCacheStatusUI("تعذر حفظ المقطع حالياً.", true);
        });
      }
    } else {
      updateAlertCacheStatusUI("", false);
      if (typeof pruneUnusedAdhanCache === "function") {
        pruneUnusedAdhanCache(null).catch(() => {});
      }
    }
  };
}
const alertSoundPreviewBtnEl = $("#alertSoundPreviewBtn");
if (alertSoundPreviewBtnEl) {
  alertSoundPreviewBtnEl.onclick = async e => {
    e.stopPropagation();
    const prefs = normalizeAlertPrefs(state.alertPrefs);
    if (prefs.soundMode === "off") {
      toast("صوت التنبيه مضبوط على «صامت». اختر نغمة أو مقطع أذان لمعاينته.", "info");
      return;
    }
    if (isAdhanClipMode(prefs.soundMode)) {
      const clip = ADHAN_CLIPS[prefs.soundMode];
      updateAlertCacheStatusUI("جارٍ تجهيز مقطع الأذان...", true);
      const res = typeof playAdhanClip === "function"
        ? await playAdhanClip(prefs.soundMode, { fromUserGesture: true, stationName: clip.label })
        : { played: false };
      if (res && res.cached) {
        updateAlertCacheStatusUI("تم حفظ مقطع الأذان للتشغيل دون إنترنت.", true);
      } else if (res && res.reason === "unavailable") {
        updateAlertCacheStatusUI("المقطع غير محفوظ حالياً دون إنترنت.", true);
        toast("تعذر تحميل مقطع الأذان. تأكد من الاتصال لحفظه أولاً.", "error");
      }
      return;
    }
    if (typeof unlockAlertAudio === "function") unlockAlertAudio();
    const played = typeof playAlertChime === "function" ? playAlertChime(prefs.soundMode, { fromUserGesture: true }) : false;
    if (!played) {
      toast("تعذر تشغيل معاينة الصوت في هذا المتصفح.", "error");
    }
  };
}
const adhanStopBtnEl = $("#adhanStopBtn");
if (adhanStopBtnEl) {
  adhanStopBtnEl.onclick = () => {
    if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
  };
}
const adhanBannerCloseBtnEl = $("#adhanBannerCloseBtn");
if (adhanBannerCloseBtnEl) {
  adhanBannerCloseBtnEl.onclick = () => {
    if (typeof stopAdhanPlayback === "function") stopAdhanPlayback();
  };
}
const adhanBannerPlayBtnEl = $("#adhanBannerPlayBtn");
if (adhanBannerPlayBtnEl) {
  adhanBannerPlayBtnEl.onclick = () => {
    const clipId = adhanBannerPlayBtnEl.dataset.clipId || normalizeAlertPrefs(state.alertPrefs).soundMode;
    const label = adhanBannerPlayBtnEl.dataset.stationName || "";
    if (typeof playAdhanClip === "function") {
      playAdhanClip(clipId, { fromUserGesture: true, stationName: label });
    }
  };
}
if ("serviceWorker" in navigator && typeof navigator.serviceWorker.addEventListener === "function") {
  navigator.serviceWorker.addEventListener("message", e => {
    const data = e && e.data;
    if (data && data.type === "PLAY_ADHAN" && typeof handlePlayAdhanTrigger === "function") {
      handlePlayAdhanTrigger(data.prayerId || "", data.stationName || "");
    }
  });
}
(() => {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const prayerId = params.get("playAdhan");
    if (!prayerId) return;
    params.delete("playAdhan");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash || ""}`;
    if (window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", cleanUrl);
    }
    setTimeout(() => {
      if (typeof handlePlayAdhanTrigger === "function") {
        handlePlayAdhanTrigger(prayerId, "");
      }
    }, 0);
  } catch {}
})();
$("#notifBtn").onclick = e => {
  e.stopPropagation();
  syncNotifBtn();
  toggleHeaderPopover("notifPopover", "notifBtn");
};

/* Hijri Date Utilities */
function applyHijriMonthsTable(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { applied: false, count: 0, changed: false, version: HIJRI_CONFIG.tableVersion || 0 };
  }
  let count = 0;
  let changed = false;
  const assignLen = (y, m, len) => {
    if ((len !== 29 && len !== 30) || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return;
    const key = `${y}-${m}`;
    if (HIJRI_CONFIG.monthLengths[key] !== len) changed = true;
    HIJRI_CONFIG.monthLengths[key] = len;
    count++;
  };
  if (payload.years && typeof payload.years === "object" && !Array.isArray(payload.years)) {
    for (const [yearKey, arr] of Object.entries(payload.years)) {
      if (!/^\d{3,4}$/.test(yearKey) || !Array.isArray(arr) || arr.length !== 12) continue;
      if (!arr.every(v => v === 29 || v === 30)) continue;
      const y = Number.parseInt(yearKey, 10);
      for (let i = 0; i < 12; i++) assignLen(y, i + 1, arr[i]);
    }
  }
  if (payload.monthLengths && typeof payload.monthLengths === "object" && !Array.isArray(payload.monthLengths)) {
    for (const [key, len] of Object.entries(payload.monthLengths)) {
      const m = /^(\d{3,4})-(1[0-2]|[1-9])$/.exec(key);
      if (!m) continue;
      assignLen(Number.parseInt(m[1], 10), Number.parseInt(m[2], 10), len);
    }
  }
  if (typeof payload.anchorGregorian === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.anchorGregorian)) {
    if (HIJRI_CONFIG.anchorGregorian !== payload.anchorGregorian) changed = true;
    HIJRI_CONFIG.anchorGregorian = payload.anchorGregorian;
  }
  if (
    payload.anchorHijri &&
    typeof payload.anchorHijri === "object" &&
    Number.isInteger(payload.anchorHijri.year) &&
    Number.isInteger(payload.anchorHijri.month) &&
    payload.anchorHijri.month >= 1 && payload.anchorHijri.month <= 12 &&
    Number.isInteger(payload.anchorHijri.day) &&
    payload.anchorHijri.day >= 1 && payload.anchorHijri.day <= 30
  ) {
    const a = HIJRI_CONFIG.anchorHijri;
    if (a.year !== payload.anchorHijri.year || a.month !== payload.anchorHijri.month || a.day !== payload.anchorHijri.day) {
      changed = true;
    }
    HIJRI_CONFIG.anchorHijri = {
      year: payload.anchorHijri.year,
      month: payload.anchorHijri.month,
      day: payload.anchorHijri.day
    };
  }
  if (count > 0) {
    const ver = Number.isInteger(payload.version) && payload.version > 0 ? payload.version : 1;
    HIJRI_CONFIG.tableVersion = ver;
    HIJRI_CONFIG.tableSource = "external";
  }
  return { applied: count > 0, count, changed, version: HIJRI_CONFIG.tableVersion || 0 };
}

function parseIntlDigits(raw) {
  const ascii = String(raw ?? "")
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[^\d]/g, "");
  if (!ascii) return NaN;
  return Number.parseInt(ascii, 10);
}

function createIntlUmmAlQuraEngine() {
  const MEAN_LUNAR_MONTH = 29.530588853;
  const REF_YEAR = 1448;
  const REF_UTC_DAY = Math.floor(Date.UTC(2026, 5, 16) / 86400000);
  const MAX_SEARCH_STEPS = 40;
  const monthStartCache = new Map();
  const monthLenCache = new Map();

  let formatter = null;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
      const candidate = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        timeZone: "UTC"
      });
      const resolved = typeof candidate.resolvedOptions === "function" ? candidate.resolvedOptions() : null;
      if (resolved && resolved.calendar === "islamic-umalqura" && typeof candidate.formatToParts === "function") {
        formatter = candidate;
      }
    }
  } catch {
    formatter = null;
  }

  function formatUtcDay(utcDay) {
    if (!formatter) return null;
    try {
      const parts = formatter.formatToParts(new Date(utcDay * 86400000 + 43200000));
      let year = NaN;
      let month = NaN;
      let day = NaN;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.type === "year") year = parseIntlDigits(p.value);
        else if (p.type === "month") month = parseIntlDigits(p.value);
        else if (p.type === "day") day = parseIntlDigits(p.value);
      }
      if (
        Number.isInteger(year) && year >= 1300 && year <= 1600 &&
        Number.isInteger(month) && month >= 1 && month <= 12 &&
        Number.isInteger(day) && day >= 1 && day <= 30
      ) {
        return { year, month, day };
      }
      return null;
    } catch {
      return null;
    }
  }

  const probe = formatter ? formatUtcDay(Math.floor(Date.UTC(2026, 11, 10) / 86400000)) : null;
  const supported = Boolean(probe);

  function fromGregorian(gy, gm, gd) {
    if (!supported) return null;
    const utcDay = Math.floor(Date.UTC(gy, gm - 1, gd) / 86400000);
    return formatUtcDay(utcDay);
  }

  function getMonthStartUtcDay(y, m) {
    if (!supported || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
    const key = `${y}-${m}`;
    if (monthStartCache.has(key)) return monthStartCache.get(key);

    const monthsFromRef = (y - REF_YEAR) * 12 + (m - 1);
    let cur = Math.round(REF_UTC_DAY + monthsFromRef * MEAN_LUNAR_MONTH);
    for (let step = 0; step < MAX_SEARCH_STEPS; step++) {
      const h = formatUtcDay(cur);
      if (!h) {
        monthStartCache.set(key, null);
        return null;
      }
      if (h.year === y && h.month === m) {
        if (h.day === 1) {
          monthStartCache.set(key, cur);
          return cur;
        }
        cur -= (h.day - 1);
        continue;
      }
      const approxDelta = (y - h.year) * 354.367 + (m - h.month) * MEAN_LUNAR_MONTH + (1 - h.day);
      let jump = Math.round(approxDelta);
      if (jump === 0) {
        jump = (h.year < y || (h.year === y && h.month < m)) ? 1 : -1;
      }
      cur += jump;
    }
    monthStartCache.set(key, null);
    return null;
  }

  function getMonthLength(y, m) {
    if (!supported || !Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null;
    const key = `${y}-${m}`;
    if (monthLenCache.has(key)) return monthLenCache.get(key);

    const startUtcDay = getMonthStartUtcDay(y, m);
    if (startUtcDay === null) return null;

    const day30 = formatUtcDay(startUtcDay + 29);
    if (!day30) return null;

    const len = (day30.year === y && day30.month === m && day30.day === 30) ? 30 : 29;
    monthLenCache.set(key, len);

    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    const nextKey = `${nextY}-${nextM}`;
    if (!monthStartCache.has(nextKey)) {
      monthStartCache.set(nextKey, startUtcDay + len);
    }
    return len;
  }

  return {
    supported,
    engine: supported ? "islamic-umalqura" : "tabular",
    fromGregorian,
    getMonthStartUtcDay,
    getMonthLength,
    clearCaches() {
      monthStartCache.clear();
      monthLenCache.clear();
    }
  };
}

const HIJRI_INTL = createIntlUmmAlQuraEngine();
HIJRI_CONFIG.calendarEngine = HIJRI_INTL.engine;

function utcDayToLocalDate(utcDay) {
  const d = new Date(utcDay * 86400000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function isHijriLeapYear(y) {
  return ((((11 * y + 14) % 30) + 30) % 30) < 11;
}

function tabularMonthLen(y, m) {
  const override = HIJRI_CONFIG.monthLengths[`${y}-${m}`];
  if (override) return override;
  if (m === 12 && isHijriLeapYear(y)) return 30;
  return m % 2 === 1 ? 30 : 29;
}

function monthLen(y, m) {
  if (HIJRI_INTL.supported) {
    const intlLen = HIJRI_INTL.getMonthLength(y, m);
    if (intlLen === 29 || intlLen === 30) return intlLen;
  }
  return tabularMonthLen(y, m);
}

function compareHijriDates(a, b) {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function diffHijriDays(from, to) {
  const cmp = compareHijriDates(from, to);
  if (cmp === 0) return 0;
  const sign = cmp < 0 ? 1 : -1;
  const start = cmp < 0 ? from : to;
  const end = cmp < 0 ? to : from;
  if (start.year === end.year && start.month === end.month) {
    return sign * (end.day - start.day);
  }
  let days = monthLen(start.year, start.month) - start.day;
  let y = start.year;
  let m = start.month + 1;
  if (m > 12) { m = 1; y++; }
  while (y < end.year || (y === end.year && m < end.month)) {
    days += monthLen(y, m);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  days += end.day;
  return sign * days;
}

function addHijriDays(h, delta) {
  let { year, month, day } = h;
  day += delta;
  while (day > monthLen(year, month)) {
    day -= monthLen(year, month);
    month++;
    if (month > 12) { month = 1; year++; }
  }
  while (day < 1) {
    month--;
    if (month < 1) { month = 12; year--; }
    day += monthLen(year, month);
  }
  return { year, month, day };
}

function getSunsetBoundaryTime(baseTimes) {
  const pt = baseTimes && baseTimes.pt ? baseTimes.pt : baseTimes;
  if (!pt || typeof pt !== "object") return null;
  if (pt.sunset && typeof pt.sunset.getTime === "function" && !Number.isNaN(pt.sunset.getTime())) return pt.sunset;
  if (pt.maghrib && typeof pt.maghrib.getTime === "function" && !Number.isNaN(pt.maghrib.getTime())) return pt.maghrib;
  return null;
}

function getSunsetRollover(now = new Date()) {
  const baseTimes = typeof getCachedBaseTimes === "function"
    ? getCachedBaseTimes(now).baseTimes
    : (typeof getBaseTimes === "function" ? getBaseTimes(now) : null);
  const boundary = getSunsetBoundaryTime(baseTimes);
  return boundary && now >= boundary ? 1 : 0;
}

function getMaghribRollover(now = new Date()) {
  return getSunsetRollover(now);
}

function getIslamicDayContext(now = new Date(), timesOverride = null) {
  const ref = now instanceof Date ? now : new Date(now);
  let pt = timesOverride && timesOverride.pt ? timesOverride.pt : null;
  let prevPt = timesOverride && timesOverride.prevPt ? timesOverride.prevPt : null;
  let nextPt = timesOverride && timesOverride.nextPt ? timesOverride.nextPt : null;

  if (!pt) {
    if (typeof getCachedBaseTimes === "function") {
      const cached = getCachedBaseTimes(ref);
      pt = cached && cached.baseTimes ? cached.baseTimes.pt : null;
      if (!prevPt && cached && cached.prevBaseTimes) prevPt = cached.prevBaseTimes.pt;
      if (!nextPt && cached && cached.nextBaseTimes) nextPt = cached.nextBaseTimes.pt;
    } else if (typeof getBaseTimes === "function") {
      const base = getBaseTimes(ref);
      pt = base && base.pt ? base.pt : base;
    }
  }

  let phaseCtx;
  if (typeof WorshipSchedule !== "undefined" && WorshipSchedule && typeof WorshipSchedule.resolveIslamicDayContext === "function") {
    phaseCtx = WorshipSchedule.resolveIslamicDayContext({ now: ref, pt, prevPt, nextPt });
  } else {
    const boundary = getSunsetBoundaryTime(pt);
    const sunsetRolled = Boolean(boundary && ref >= boundary);
    const rollover = sunsetRolled ? 1 : 0;
    const hasFajr = Boolean(pt && pt.fajr && typeof pt.fajr.getTime === "function" && !Number.isNaN(pt.fajr.getTime()));
    const isPreFajr = !sunsetRolled && hasFajr && ref < pt.fajr;
    const solarPhase = (sunsetRolled || isPreFajr) ? "night" : "day";
    const shiftedGreg = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + rollover);
    const islamicDow = shiftedGreg.getDay();
    let nightStart = null;
    let nightEnd = null;
    if (isPreFajr) {
      nightStart = getSunsetBoundaryTime(prevPt) || (boundary ? new Date(boundary.getTime() - 86400000) : null);
      nightEnd = hasFajr ? pt.fajr : null;
    } else {
      nightStart = boundary;
      nightEnd = (nextPt && nextPt.fajr && typeof nextPt.fajr.getTime === "function" && !Number.isNaN(nextPt.fajr.getTime()))
        ? nextPt.fajr
        : (hasFajr ? new Date(pt.fajr.getTime() + 86400000) : null);
    }
    phaseCtx = {
      islamicDow,
      solarPhase,
      nightStart,
      nightEnd,
      sunsetRolled,
      isAfterSunset: sunsetRolled,
      isPreFajr,
      rollover,
      shiftedGreg
    };
  }

  const {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset,
    isPreFajr,
    rollover,
    shiftedGreg
  } = phaseCtx;

  const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
    ? state.hijriOffset
    : 0;
  const autoHijri = typeof computeAutoHijriDate === "function"
    ? computeAutoHijriDate(ref, rollover)
    : null;
  const hijriDate = autoHijri
    ? addHijriDays(autoHijri, offset)
    : ((typeof state !== "undefined" && state && state.hijri) ? state.hijri : null);
  const hijriKey = hijriDate ? getHijriDateKey(hijriDate) : "";
  const y = shiftedGreg.getFullYear();
  const m = String(shiftedGreg.getMonth() + 1).padStart(2, "0");
  const d = String(shiftedGreg.getDate()).padStart(2, "0");
  const gregKey = `${y}-${m}-${d}`;
  const islamicDayKey = hijriKey || gregKey;
  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset,
    isPreFajr,
    rollover,
    shiftedGreg,
    islamicDayKey,
    hijriKey,
    autoHijri,
    hijriDate
  };
}

function hijriToGregorian(y, m, d, now = new Date()) {
  if (HIJRI_INTL.supported) {
    const startUtcDay = HIJRI_INTL.getMonthStartUtcDay(y, m);
    if (startUtcDay !== null) {
      const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
      return utcDayToLocalDate(startUtcDay + (d - 1) - offset);
    }
  }
  const dayOffset = diffHijriDays(state.hijri, { year: y, month: m, day: d });
  const afterSunset = getSunsetRollover(now);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + afterSunset + dayOffset);
}

function getHijriDateKey(h = state.hijri) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${String(h.year).padStart(4, "0")}-${String(h.month).padStart(2, "0")}-${String(h.day).padStart(2, "0")}`;
}

function parseHijriDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 30) return null;
  return { year, month, day };
}

function isLegacyGregorianDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return year >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function isValidHijriDateKey(dateKey) {
  const h = parseHijriDateKey(dateKey);
  if (!h || h.year < 1300 || h.year >= 1900) return false;
  const maxDay = typeof monthLen === "function" ? monthLen(h.year, h.month) : 30;
  return h.day >= 1 && h.day <= maxDay;
}

function addHijriDateKeyDays(hijriOrKey, delta) {
  const h = typeof hijriOrKey === "string" ? parseHijriDateKey(hijriOrKey) : hijriOrKey;
  if (!h) return "";
  return getHijriDateKey(addHijriDays(h, delta));
}

function gregorianKeyToHijriKey(gregKey, offset = null) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(gregKey || ""));
  if (!m) return "";
  const gy = Number(m[1]);
  const gm = Number(m[2]);
  const gd = Number(m[3]);
  if (gy < 1900 || gm < 1 || gm > 12 || gd < 1 || gd > 31) return "";
  let baseHijri = null;
  if (typeof HIJRI_INTL !== "undefined" && HIJRI_INTL && HIJRI_INTL.supported) {
    baseHijri = HIJRI_INTL.fromGregorian(gy, gm, gd);
  }
  if (!baseHijri && typeof HIJRI_CONFIG !== "undefined" && HIJRI_CONFIG && HIJRI_CONFIG.anchorGregorian && HIJRI_CONFIG.anchorHijri) {
    const am = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(HIJRI_CONFIG.anchorGregorian));
    if (am) {
      const diff = Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(Number(am[1]), Number(am[2]) - 1, Number(am[3]))) / 86400000);
      baseHijri = addHijriDays(HIJRI_CONFIG.anchorHijri, diff);
    }
  }
  if (!baseHijri) return "";
  const effOffset = Number.isInteger(offset)
    ? offset
    : ((typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset)) ? state.hijriOffset : 0);
  return getHijriDateKey(effOffset ? addHijriDays(baseHijri, effOffset) : baseHijri);
}

function isValidDateObj(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function resolveHijriDate(now) {
  if (isValidDateObj(now) && typeof computeAutoHijriDate === "function") {
    const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
      ? state.hijriOffset
      : 0;
    return addHijriDays(computeAutoHijriDate(now), offset);
  }
  if (typeof state !== "undefined" && state && state.hijri && state.hijri.year) {
    return state.hijri;
  }
  if (typeof computeAutoHijriDate === "function") {
    const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset))
      ? state.hijriOffset
      : 0;
    return addHijriDays(computeAutoHijriDate(new Date()), offset);
  }
  return null;
}

/* Unified Progress & Completion Store */
function saveProgressStore(now) {
  if (typeof saveWorshipHistory === "function") saveWorshipHistory(now);
}

function loadProgressStore(now) {
  if (typeof loadWorshipHistory === "function") loadWorshipHistory(now);
}

function getItemProgress(dateKey, itemId) {
  return getProgressRecord(dateKey, itemId);
}

function setStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  return setProgressStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now);
}

function toggleItemCompleteAll(dateKey, itemId, totalSteps, now) {
  return toggleProgressCompleteAll(dateKey, itemId, totalSteps, now);
}

function getDateCompletedCount(dateKey) {
  const key = resolveCanonicalProgressDateKey(dateKey);
  const stations = key && state.worshipHistory?.[key]?.stations;
  if (!stations || typeof stations !== "object") return 0;
  let count = 0;
  Object.keys(stations).forEach(k => {
    if (stations[k] && stations[k].done) count++;
  });
  return count;
}

function renderProgressBadgeHtml(dateKey, itemId, totalSteps, progOverride = null) {
  const prog = progOverride || getItemProgress(dateKey, itemId);
  if (prog.done) {
    return `<span class="prog-badge done">${ic("check_circle-fill", "s16")}مكتمل</span>`;
  }
  if (prog.steps.length > 0) {
    return `<span class="prog-badge partial">${prog.steps.length}/${totalSteps}</span>`;
  }
  return "";
}

function getCompletionAriaLabel(name, done) {
  return done ? `إلغاء إكمال «${name}»` : `تحديد «${name}» كمكتمل`;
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

/* Daily Worship Completion Log (sunset-anchored Hijri YYYY-MM-DD, 7-day pruning) */
function getLocalDateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getIslamicDayKey(now) {
  if (typeof resolveHijriDate === "function") {
    const h = resolveHijriDate(now);
    const hk = h ? getHijriDateKey(h) : "";
    if (hk) return hk;
  }
  const ref = isValidDateObj(now) ? now : new Date();
  if (typeof getIslamicDayContext === "function") {
    return getIslamicDayContext(ref).islamicDayKey;
  }
  if (typeof state !== "undefined" && state && state.hijri) {
    const hk = getHijriDateKey(state.hijri);
    if (hk) return hk;
  }
  let rollover = 0;
  if (typeof getSunsetRollover === "function") {
    rollover = getSunsetRollover(ref);
  }
  return getLocalDateKey(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + rollover));
}

function mergeStationRecord(existing, incoming) {
  const normOne = rec => {
    if (rec === true) return { done: true, steps: [] };
    if (!rec || typeof rec !== "object") return null;
    const steps = Array.isArray(rec.steps)
      ? Array.from(new Set(rec.steps.filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
      : [];
    const done = Boolean(rec.done);
    return (done || steps.length > 0) ? { done, steps } : null;
  };
  const a = normOne(existing);
  const b = normOne(incoming);
  if (!a) return b;
  if (!b) return a;
  const steps = Array.from(new Set([...a.steps, ...b.steps])).sort((x, y) => x - y);
  return { done: Boolean(a.done || b.done), steps };
}

function migrateLegacyDailyLogKeys(rawLog) {
  if (!rawLog || typeof rawLog !== "object" || Array.isArray(rawLog)) return {};
  const out = {};
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  Object.keys(rawLog).forEach(rawKey => {
    const dayObj = rawLog[rawKey];
    if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
      if (!targetKey) return;
    }
    if (!out[targetKey]) out[targetKey] = {};
    Object.keys(dayObj).forEach(stId => {
      const merged = mergeStationRecord(out[targetKey][stId], dayObj[stId]);
      if (merged) out[targetKey][stId] = merged;
    });
  });
  return out;
}

function shiftHijriDailyLogKeys(log, delta) {
  if (!delta || !log || typeof log !== "object") return log || {};
  const out = {};
  Object.keys(log).forEach(key => {
    const dayObj = log[key];
    if (!dayObj || typeof dayObj !== "object") return;
    const targetKey = (typeof isValidHijriDateKey === "function" ? isValidHijriDateKey(key) : /^\d{4}-\d{2}-\d{2}$/.test(key))
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    if (!out[targetKey]) out[targetKey] = {};
    Object.keys(dayObj).forEach(stId => {
      const merged = mergeStationRecord(out[targetKey][stId], dayObj[stId]);
      if (merged) out[targetKey][stId] = merged;
    });
  });
  return out;
}

function shiftHijriProgressKeys(store, delta) {
  if (!delta || !store || typeof store !== "object") return store || {};
  const out = {};
  Object.keys(store).forEach(key => {
    const dayObj = store[key];
    if (!dayObj || typeof dayObj !== "object") return;
    const targetKey = (typeof isValidHijriDateKey === "function" ? isValidHijriDateKey(key) : /^\d{4}-\d{2}-\d{2}$/.test(key))
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    if (!out[targetKey]) out[targetKey] = {};
    Object.keys(dayObj).forEach(itemId => {
      const merged = mergeStationRecord(out[targetKey][itemId], dayObj[itemId]);
      if (merged) out[targetKey][itemId] = merged;
    });
  });
  return out;
}

function pruneDailyLog(log, now) {
  if (!log || typeof log !== "object") return {};
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const cutoffKey = todayHijri && typeof addHijriDays === "function"
    ? getHijriDateKey(addHijriDays(todayHijri, -DAILY_LOG_MAX_DAYS))
    : "";
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const cleaned = {};
  Object.keys(log)
    .filter(k => validKeyFn(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const dayObj = log[dateKey];
      if (!dayObj || typeof dayObj !== "object") return;
      const nextDay = {};
      Object.keys(dayObj).forEach(stId => {
        const norm = mergeStationRecord(null, dayObj[stId]);
        if (norm) nextDay[stId] = norm;
      });
      if (Object.keys(nextDay).length > 0) {
        cleaned[dateKey] = nextDay;
      }
    });
  return cleaned;
}

function saveDailyLog(now) {
  state.dailyLog = pruneDailyLog(state.dailyLog, now);
  try {
    localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(state.dailyLog));
  } catch {}
}

function loadDailyLog(now) {
  try {
    const raw = localStorage.getItem(DAILY_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const migrated = migrateLegacyDailyLogKeys(parsed);
    state.dailyLog = pruneDailyLog(migrated, now);
    saveDailyLog(now);
  } catch {
    state.dailyLog = {};
  }
}

function getProgressKey() {
  return typeof PROGRESS_KEY === "string" ? PROGRESS_KEY : "mafatih_progress_v1";
}

function getLegacyCompletionsKey() {
  return typeof LEGACY_COMPLETIONS_KEY === "string" ? LEGACY_COMPLETIONS_KEY : "mafatih_completions_v1";
}

function getDailyLogKey() {
  return typeof DAILY_LOG_KEY === "string" ? DAILY_LOG_KEY : "mafatih_daily_log";
}

function resolveCanonicalProgressDateKey(dateKeyOrObj, now) {
  if (typeof dateKeyOrObj === "string" && dateKeyOrObj.trim()) {
    const trimmed = dateKeyOrObj.trim();
    const isValidHijri = typeof isValidHijriDateKey === "function"
      ? isValidHijriDateKey(trimmed)
      : (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && Number(trimmed.slice(0, 4)) < 1900);
    if (isValidHijri) return trimmed;
    const isGreg = typeof isLegacyGregorianDateKey === "function"
      ? isLegacyGregorianDateKey(trimmed)
      : (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && Number(trimmed.slice(0, 4)) >= 1900);
    if (isGreg && typeof gregorianKeyToHijriKey === "function") {
      return gregorianKeyToHijriKey(trimmed) || "";
    }
    return "";
  }
  if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    if (dateKeyOrObj instanceof Date) {
      return getIslamicDayKey(dateKeyOrObj);
    }
    if (typeof getHijriDateKey === "function" && dateKeyOrObj.year && dateKeyOrObj.month && dateKeyOrObj.day) {
      return getHijriDateKey(dateKeyOrObj);
    }
  }
  return getIslamicDayKey(now);
}

function getProgressRecord(dateKey, itemId) {
  const key = resolveCanonicalProgressDateKey(dateKey);
  if (!key || !itemId) return { done: false, steps: [] };
  const rec = state.worshipHistory && state.worshipHistory[key]?.stations?.[itemId];
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

function setProgressStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  if (!key || !itemId) return { done: false, steps: [], justCompleted: false };
  const prev = getProgressRecord(key, itemId);
  const initialSteps = prev.done && prev.steps.length === 0
    ? Array.from({ length: totalSteps }, (_, i) => i)
    : prev.steps;
  const stepSet = new Set(initialSteps);
  if (checked) stepSet.add(stepIndex);
  else stepSet.delete(stepIndex);
  const steps = Array.from(stepSet).filter(n => n >= 0 && n < totalSteps).sort((a, b) => a - b);
  const done = totalSteps > 0 && steps.length >= totalSteps;
  const justCompleted = !prev.done && done;

  if (!done && steps.length === 0) {
    syncStationToWorshipHistory(key, itemId, null, now);
  } else {
    syncStationToWorshipHistory(key, itemId, { done, steps }, now);
  }
  return { done, steps, justCompleted };
}

function toggleProgressCompleteAll(dateKey, itemId, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  if (!key || !itemId) return { done: false, steps: [] };
  const prev = getProgressRecord(key, itemId);
  if (prev.done) {
    syncStationToWorshipHistory(key, itemId, null, now);
    return { done: false, steps: [] };
  }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  syncStationToWorshipHistory(key, itemId, { done: true, steps }, now);
  return { done: true, steps };
}

function getDailyStationProgress(dateKey, stationId) {
  return getProgressRecord(dateKey, stationId);
}

function getWorshipHistoryKey() {
  return typeof WORSHIP_HISTORY_KEY === "string" ? WORSHIP_HISTORY_KEY : "mafatih_worship_history";
}

function getWorshipHistoryMaxDays() {
  return typeof WORSHIP_HISTORY_MAX_DAYS === "number" ? WORSHIP_HISTORY_MAX_DAYS : 90;
}

function getObligatoryPrayerIds() {
  return typeof OBLIGATORY_PRAYER_IDS !== "undefined" && Array.isArray(OBLIGATORY_PRAYER_IDS)
    ? OBLIGATORY_PRAYER_IDS
    : ["subh", "dhuhr", "asr", "maghrib", "isha"];
}

function parseLocalDateKey(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function normalizeWorshipDayEntry(rawDay) {
  if (!rawDay || typeof rawDay !== "object") return null;
  const stations = {};
  const srcStations = (rawDay.stations && typeof rawDay.stations === "object") ? rawDay.stations : rawDay;
  Object.keys(srcStations).forEach(stId => {
    if (stId === "stations" || stId === "dhikrTotal" || stId === "tasbihSessions" || stId === "prayers") return;
    const norm = mergeStationRecord(null, srcStations[stId]);
    if (norm) stations[stId] = norm;
  });
  if (rawDay.prayers && typeof rawDay.prayers === "object") {
    Object.keys(rawDay.prayers).forEach(pid => {
      if (rawDay.prayers[pid] && !stations[pid]) {
        stations[pid] = { done: true, steps: [] };
      }
    });
  }
  const dhikrTotal = Number.isInteger(rawDay.dhikrTotal) && rawDay.dhikrTotal > 0 ? rawDay.dhikrTotal : 0;
  const tasbihSessions = Number.isInteger(rawDay.tasbihSessions) && rawDay.tasbihSessions > 0 ? rawDay.tasbihSessions : 0;
  if (Object.keys(stations).length === 0 && dhikrTotal === 0 && tasbihSessions === 0) return null;
  return { stations, dhikrTotal, tasbihSessions };
}

function mergeWorshipDayEntries(existing, incoming) {
  const a = normalizeWorshipDayEntry(existing);
  const b = normalizeWorshipDayEntry(incoming);
  if (!a) return b;
  if (!b) return a;
  const stations = {};
  const allIds = new Set([...Object.keys(a.stations), ...Object.keys(b.stations)]);
  allIds.forEach(stId => {
    const merged = mergeStationRecord(a.stations[stId], b.stations[stId]);
    if (merged) stations[stId] = merged;
  });
  return {
    stations,
    dhikrTotal: Math.max(a.dhikrTotal, b.dhikrTotal),
    tasbihSessions: Math.max(a.tasbihSessions, b.tasbihSessions)
  };
}

function migrateLegacyWorshipHistoryKeys(rawHistory) {
  if (!rawHistory || typeof rawHistory !== "object" || Array.isArray(rawHistory)) return {};
  const out = {};
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  Object.keys(rawHistory).forEach(rawKey => {
    const norm = normalizeWorshipDayEntry(rawHistory[rawKey]);
    if (!norm) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
      if (!targetKey) return;
    }
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return out;
}

function shiftHijriWorshipHistoryKeys(history, delta) {
  if (!delta || !history || typeof history !== "object") return history || {};
  const out = {};
  Object.keys(history).forEach(key => {
    const norm = normalizeWorshipDayEntry(history[key]);
    if (!norm) return;
    const targetKey = (typeof isValidHijriDateKey === "function" ? isValidHijriDateKey(key) : /^\d{4}-\d{2}-\d{2}$/.test(key))
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return out;
}

function pruneWorshipHistory(history, now) {
  if (!history || typeof history !== "object") return {};
  const maxDays = getWorshipHistoryMaxDays();
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const cutoffKey = todayHijri && typeof addHijriDays === "function"
    ? getHijriDateKey(addHijriDays(todayHijri, -(maxDays - 1)))
    : "";
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const cleaned = {};
  Object.keys(history)
    .filter(k => validKeyFn(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const norm = normalizeWorshipDayEntry(history[dateKey]);
      if (norm) cleaned[dateKey] = norm;
    });
  return cleaned;
}

function saveWorshipHistory(now) {
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  state.worshipHistory = pruneWorshipHistory(state.worshipHistory, now);
  try {
    localStorage.setItem(getWorshipHistoryKey(), JSON.stringify(state.worshipHistory));
  } catch {}
}

function importLegacyCompletionMapIntoHistory(targetHistory, rawStore) {
  if (!rawStore || typeof rawStore !== "object" || Array.isArray(rawStore)) return;
  const isGreg = typeof isLegacyGregorianDateKey === "function"
    ? isLegacyGregorianDateKey
    : (k => /^(\d{4})-(\d{2})-(\d{2})$/.test(k) && Number(k.slice(0, 4)) >= 1900);
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  Object.keys(rawStore).forEach(rawKey => {
    const dayObj = rawStore[rawKey];
    if (!dayObj || typeof dayObj !== "object" || Array.isArray(dayObj)) return;
    let targetKey = rawKey;
    if (isGreg(rawKey)) {
      targetKey = typeof gregorianKeyToHijriKey === "function" ? gregorianKeyToHijriKey(rawKey) : "";
    }
    if (!targetKey || !validKeyFn(targetKey)) return;
    const srcStations = (dayObj.stations && typeof dayObj.stations === "object" && !Array.isArray(dayObj.stations))
      ? dayObj.stations
      : dayObj;
    Object.keys(srcStations).forEach(stId => {
      if (stId === "stations" || stId === "dhikrTotal" || stId === "tasbihSessions" || stId === "prayers") return;
      const norm = mergeStationRecord(null, srcStations[stId]);
      if (!norm) return;
      if (!targetHistory[targetKey]) {
        targetHistory[targetKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
      }
      // Never overwrite an existing canonical completion entry in worshipHistory
      if (!Object.prototype.hasOwnProperty.call(targetHistory[targetKey].stations, stId)) {
        targetHistory[targetKey].stations[stId] = norm;
      }
    });
  });
}

function loadWorshipHistory(now) {
  let parsed = {};
  try {
    const raw = localStorage.getItem(getWorshipHistoryKey());
    parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) parsed = {};
  } catch {
    parsed = {};
  }
  const migrated = migrateLegacyWorshipHistoryKeys(parsed);
  const merged = pruneWorshipHistory(migrated, now);

  // Idempotent migration from legacy localStorage stores (mafatih_daily_log, mafatih_progress_v1, mafatih_progress, mafatih_completions_v1)
  const legacyKeys = Array.from(new Set([
    getDailyLogKey(),
    getProgressKey(),
    "mafatih_progress",
    getLegacyCompletionsKey()
  ]));
  const keysToRemove = [];
  legacyKeys.forEach(storageKey => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw == null) return;
      keysToRemove.push(storageKey);
      const legacyParsed = JSON.parse(raw);
      importLegacyCompletionMapIntoHistory(merged, legacyParsed);
    } catch {
      // Corrupted or partial legacy payload: skip safely without throwing
    }
  });

  state.worshipHistory = pruneWorshipHistory(merged, now);
  saveWorshipHistory(now);

  keysToRemove.forEach(storageKey => {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  });
}

function syncStationToWorshipHistory(dateKey, stationId, recordOrNull, now) {
  if (!dateKey || !stationId) return;
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  if (!recordOrNull) {
    if (state.worshipHistory[dateKey]?.stations) {
      delete state.worshipHistory[dateKey].stations[stationId];
      const day = state.worshipHistory[dateKey];
      if (Object.keys(day.stations).length === 0 && !day.dhikrTotal && !day.tasbihSessions) {
        delete state.worshipHistory[dateKey];
      }
    }
  } else {
    if (!state.worshipHistory[dateKey]) {
      state.worshipHistory[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
    }
    state.worshipHistory[dateKey].stations[stationId] = {
      done: Boolean(recordOrNull.done),
      steps: Array.isArray(recordOrNull.steps) ? recordOrNull.steps.slice() : []
    };
  }
  saveWorshipHistory(now);
}

function recordWorshipDhikr(delta = 1, completedSession = false, now) {
  const dateKey = getIslamicDayKey(now);
  if (!dateKey) return { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  if (!state.worshipHistory[dateKey]) {
    state.worshipHistory[dateKey] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
  }
  const day = state.worshipHistory[dateKey];
  day.dhikrTotal = Math.max(0, (Number(day.dhikrTotal) || 0) + delta);
  if (completedSession) {
    day.tasbihSessions = (Number(day.tasbihSessions) || 0) + 1;
  }
  if (Object.keys(day.stations).length === 0 && day.dhikrTotal === 0 && day.tasbihSessions === 0) {
    delete state.worshipHistory[dateKey];
  }
  saveWorshipHistory(now);
  return day;
}

function getWorshipDayObligatoryCount(history, dateKey) {
  const day = history && history[dateKey];
  if (!day || !day.stations) return 0;
  return getObligatoryPrayerIds().reduce((acc, pid) => acc + (day.stations[pid]?.done ? 1 : 0), 0);
}

function computeWorshipStreaks(history = state.worshipHistory, now) {
  const safeHist = history && typeof history === "object" ? history : {};
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  const todayKey = todayHijri ? getHijriDateKey(todayHijri) : getIslamicDayKey(now);
  const reqCount = getObligatoryPrayerIds().length;
  const todayCompletedPrayers = getWorshipDayObligatoryCount(safeHist, todayKey);
  const todayAllObligatory = todayCompletedPrayers >= reqCount;

  // Current streak: if today is complete, count back from today; otherwise count back from yesterday
  let currentStreak = 0;
  let offset = todayAllObligatory ? 0 : 1;
  while (todayHijri && offset <= getWorshipHistoryMaxDays()) {
    const key = getHijriDateKey(addHijriDays(todayHijri, -offset));
    if (getWorshipDayObligatoryCount(safeHist, key) >= reqCount) {
      currentStreak++;
      offset++;
    } else {
      break;
    }
  }

  // Longest streak across all stored Hijri history
  const validKeyFn = typeof isValidHijriDateKey === "function"
    ? isValidHijriDateKey
    : (k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number(k.slice(0, 4)) < 1900);
  const completeKeys = Object.keys(safeHist)
    .filter(k => validKeyFn(k) && getWorshipDayObligatoryCount(safeHist, k) >= reqCount)
    .sort();
  let longestStreak = currentStreak;
  let run = 0;
  let prevKey = "";
  for (const key of completeKeys) {
    if (prevKey && addHijriDateKeyDays(prevKey, 1) === key) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = key;
  }

  const todayEntry = safeHist[todayKey] || { dhikrTotal: 0, tasbihSessions: 0 };
  return {
    currentStreak,
    longestStreak,
    todayCompletedPrayers,
    todayAllObligatory,
    todayDhikrTotal: Number(todayEntry.dhikrTotal) || 0,
    todayTasbihSessions: Number(todayEntry.tasbihSessions) || 0
  };
}

function resetWorshipHistory() {
  state.worshipHistory = {};
  state.dailyLog = {};
  state.progress = {};
  try {
    localStorage.removeItem(getWorshipHistoryKey());
    localStorage.removeItem(getDailyLogKey());
    localStorage.removeItem(getProgressKey());
    localStorage.removeItem("mafatih_progress");
    localStorage.removeItem(getLegacyCompletionsKey());
  } catch {}
}

function setDailyStationStepChecked(dateKey, stationId, stepIndex, checked, totalSteps, now) {
  return setProgressStepChecked(dateKey, stationId, stepIndex, checked, totalSteps, now);
}

function toggleDailyStationCompleteAll(dateKey, stationId, totalSteps, now) {
  return toggleProgressCompleteAll(dateKey, stationId, totalSteps, now);
}

/* Hijri Offset Control & Relative Date Calculation */
function formatHijriOffsetTag(offset) {
  return offset > 0 ? `+${offset}` : String(offset);
}

function normalizeHijriOffset(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= HIJRI_OFFSET_MIN && val <= HIJRI_OFFSET_MAX ? val : 0;
  }
  const str = String(val ?? "").trim();
  if (!/^[+-]?\d+$/.test(str)) return 0;
  const parsed = Number.parseInt(str, 10);
  if (!Number.isInteger(parsed) || parsed < HIJRI_OFFSET_MIN || parsed > HIJRI_OFFSET_MAX) return 0;
  return parsed;
}

function readHijriOffset() {
  try {
    const raw = localStorage.getItem(HIJRI_OFFSET_KEY);
    if (raw === null) return 0;
    const normalized = normalizeHijriOffset(raw);
    if (String(normalized) !== raw.trim() && !(normalized > 0 && raw.trim() === `+${normalized}`)) {
      localStorage.setItem(HIJRI_OFFSET_KEY, String(normalized));
    }
    return normalized;
  } catch {
    return 0;
  }
}

function computeAutoHijriDate(now = new Date(), rolloverOverride = null) {
  const afterSunset = rolloverOverride === 0 || rolloverOverride === 1
    ? rolloverOverride
    : getSunsetRollover(now);
  const adjGreg = new Date(now.getFullYear(), now.getMonth(), now.getDate() + afterSunset);
  if (HIJRI_INTL.supported) {
    const resolved = HIJRI_INTL.fromGregorian(adjGreg.getFullYear(), adjGreg.getMonth() + 1, adjGreg.getDate());
    if (resolved) return resolved;
  }
  const anchor = new Date(HIJRI_CONFIG.anchorGregorian + "T00:00:00");
  const diff = Math.round((adjGreg - anchor) / 86400000);
  return addHijriDays(HIJRI_CONFIG.anchorHijri, diff);
}

function migrateLegacyHijriOverride(now = new Date()) {
  try {
    const rawLegacy = localStorage.getItem(LEGACY_HIJRI_OVERRIDE_KEY);
    if (rawLegacy === null) return null;
    const hasModern = localStorage.getItem(HIJRI_OFFSET_KEY) !== null;
    localStorage.removeItem(LEGACY_HIJRI_OVERRIDE_KEY);
    if (hasModern) return null;

    let migrated = 0;
    const trimmed = String(rawLegacy).trim();
    if (/^[+-]?\d+$/.test(trimmed)) {
      migrated = normalizeHijriOffset(trimmed);
    } else {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === "number") {
          migrated = normalizeHijriOffset(parsed);
        } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          if (parsed.offset !== undefined) {
            migrated = normalizeHijriOffset(parsed.offset);
          } else if (
            Number.isInteger(parsed.year) &&
            Number.isInteger(parsed.month) && parsed.month >= 1 && parsed.month <= 12 &&
            Number.isInteger(parsed.day) && parsed.day >= 1 && parsed.day <= 30
          ) {
            const autoDate = computeAutoHijriDate(now);
            const delta = diffHijriDays(autoDate, { year: parsed.year, month: parsed.month, day: parsed.day });
            migrated = normalizeHijriOffset(delta);
          }
        }
      } catch {}
    }
    localStorage.setItem(HIJRI_OFFSET_KEY, String(migrated));
    return migrated;
  } catch {
    return null;
  }
}

function loadHijriDate(now = new Date()) {
  migrateLegacyHijriOverride(now);
  state.hijriOffset = readHijriOffset();
  state.hijri = addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  syncHijriDisplay();
}

function syncHijriDisplay() {
  const label = $("#hijriDateLabel");
  const badge = $("#hijriOffsetBadge");
  const btn = $("#hijriOffsetBtn");
  const resetBtn = $("#hijriBarResetBtn");
  const dateText = `${state.hijri.day} ${HIJRI_MONTHS[state.hijri.month - 1]} ${state.hijri.year}`;
  if (label) label.textContent = dateText;
  if (badge) {
    if (state.hijriOffset !== 0) {
      badge.textContent = formatHijriOffsetTag(state.hijriOffset);
      badge.hidden = false;
    } else {
      badge.textContent = "";
      badge.hidden = true;
    }
  }
  if (resetBtn) {
    if (state.hijriOffset !== 0) {
      resetBtn.hidden = false;
    } else if (typeof hideAndMoveFocus === "function") {
      hideAndMoveFocus(resetBtn, btn);
    } else {
      resetBtn.hidden = true;
    }
  }
  if (btn) {
    const offsetSuffix = state.hijriOffset !== 0
      ? ` — إزاحة ${formatHijriOffsetTag(state.hijriOffset)} يوم`
      : " — حساب تلقائي";
    btn.setAttribute("aria-label", `التاريخ الهجري: ${dateText}${offsetSuffix}`);
  }
}

function formatHijriDateAr(h) {
  if (!h || !h.year || !h.month || !h.day) return "";
  return `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year}`;
}

function openHijriAdjustModal(triggerEl = null) {
  resetSharedModalState("hijriDialogOpen");

  let draftOffset = state.hijriOffset;
  const presets = [
    { value: -1, tag: "-1", label: "تأخير يوم" },
    { value: 0, tag: "0", label: "تلقائي" },
    { value: 1, tag: "+1", label: "تقديم يوم" }
  ];

  $("#dlgTitle").textContent = "تعديل التاريخ الهجري (رؤية الهلال)";
  $("#dlgBody").innerHTML = `
    <div class="hijri-dlg-stack" id="hijriAdjustDialog">
      <div class="hijri-dlg-preview" id="hijriDlgPreview" aria-live="polite">
        <div class="hijri-dlg-preview-head">
          <span>المعاينة الحية للتاريخ الهجري</span>
          <span id="hijriDlgPreviewBadge"></span>
        </div>
        <div class="hijri-dlg-preview-date" id="hijriDlgPreviewDate"></div>
        <div class="hijri-dlg-preview-sub" id="hijriDlgPreviewGreg"></div>
      </div>

      <div class="hijri-dlg-meta">
        <div class="hijri-dlg-row">
          <span class="hijri-dlg-row-label">التاريخ التلقائي (بدون إزاحة)</span>
          <span class="hijri-dlg-row-val" id="hijriDlgAutoDate"></span>
        </div>
        <div class="hijri-dlg-row">
          <span class="hijri-dlg-row-label">الإزاحة المفعّلة حالياً</span>
          <span class="hijri-dlg-row-val" id="hijriDlgCurrentOffset"></span>
        </div>
      </div>

      <div>
        <div class="hijri-dlg-sec-title">ضبط سريع لرؤية الهلال</div>
        <div class="hijri-preset-grid" role="group" aria-label="إزاحة رؤية الهلال">
          ${presets.map(p => `
            <button type="button" class="hijri-preset-btn sl" data-hijri-preset="${p.value}" aria-pressed="${String(draftOffset === p.value)}">
              <span class="hijri-preset-tag">${p.tag}</span>
              <span class="hijri-preset-lbl">${p.label}</span>
            </button>
          `).join("")}
        </div>
      </div>

      <div class="hijri-custom-box">
        <div class="hijri-custom-head">
          <label for="hijriCustomOffsetInput">إزاحة مخصصة بالأيام</label>
          <span class="hijri-custom-hint">(${HIJRI_OFFSET_MIN} .. +${HIJRI_OFFSET_MAX})</span>
        </div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" id="hijriCustomDecBtn" aria-label="تأخير يوم واحد">−</button>
          <input type="number" class="calc-input" id="hijriCustomOffsetInput" min="${HIJRI_OFFSET_MIN}" max="${HIJRI_OFFSET_MAX}" step="1" inputmode="numeric" value="${draftOffset}" aria-label="قيمة الإزاحة بالأيام">
          <button type="button" class="calc-step-btn sl" id="hijriCustomIncBtn" aria-label="تقديم يوم واحد">+</button>
        </div>
      </div>

      <p class="hijri-dlg-note">
        ${ic("info", "s16")}
        <span>يُحفظ التعديل كإزاحة نسبية فقط، ويتقدم التاريخ الهجري تلقائياً كل يوم بعد غروب الشمس دون تجميد.</span>
      </p>

      <div class="hijri-dlg-actions">
        <button type="button" class="btn outlined sl" id="hijriDlgResetBtn">
          ${ic("refresh", "s18")}
          <span>إعادة الضبط للتلقائي</span>
        </button>
        <button type="button" class="btn sl" id="hijriDlgApplyBtn">
          ${ic("check", "s18")}
          <span>تطبيق الإزاحة</span>
        </button>
      </div>
    </div>
  `;

  let gregFmt;
  try {
    gregFmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  } catch {
    gregFmt = new Intl.DateTimeFormat("ar-IQ", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }

  const renderPreview = () => {
    const now = new Date();
    const dayCtx = getIslamicDayContext(now);
    const autoDate = dayCtx.autoHijri || computeAutoHijriDate(now);
    const previewDate = addHijriDays(autoDate, draftOffset);
    const gregDate = dayCtx.shiftedGreg;

    const autoEl = $("#hijriDlgAutoDate");
    const curEl = $("#hijriDlgCurrentOffset");
    const prevDateEl = $("#hijriDlgPreviewDate");
    const prevGregEl = $("#hijriDlgPreviewGreg");
    const prevBadgeEl = $("#hijriDlgPreviewBadge");
    const inputEl = $("#hijriCustomOffsetInput");
    const decBtn = $("#hijriCustomDecBtn");
    const incBtn = $("#hijriCustomIncBtn");
    const resetBtn = $("#hijriDlgResetBtn");

    if (autoEl) autoEl.textContent = formatHijriDateAr(autoDate);
    if (curEl) {
      curEl.textContent = state.hijriOffset === 0
        ? "تلقائي (0)"
        : `${formatHijriOffsetTag(state.hijriOffset)} يوم`;
    }
    if (prevDateEl) prevDateEl.textContent = formatHijriDateAr(previewDate);
    if (prevGregEl) {
      const sunsetNote = dayCtx.isAfterSunset ? " (بعد الغروب)" : "";
      prevGregEl.textContent = `${gregFmt.format(gregDate)}${sunsetNote}`;
    }
    if (prevBadgeEl) {
      prevBadgeEl.textContent = draftOffset === 0 ? "تلقائي (0)" : `${formatHijriOffsetTag(draftOffset)} يوم`;
    }
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value = String(draftOffset);
    }
    if (decBtn) decBtn.disabled = draftOffset <= HIJRI_OFFSET_MIN;
    if (incBtn) incBtn.disabled = draftOffset >= HIJRI_OFFSET_MAX;
    if (resetBtn) resetBtn.disabled = state.hijriOffset === 0 && draftOffset === 0;

    $$("#hijriAdjustDialog [data-hijri-preset]").forEach(btn => {
      const val = Number.parseInt(btn.dataset.hijriPreset, 10);
      btn.setAttribute("aria-pressed", String(val === draftOffset));
    });
  };

  $$("#hijriAdjustDialog [data-hijri-preset]").forEach(btn => {
    btn.onclick = () => {
      const val = normalizeHijriOffset(btn.dataset.hijriPreset);
      draftOffset = val;
      setHijriOffset(val);
      renderPreview();
    };
  });

  const decBtn = $("#hijriCustomDecBtn");
  const incBtn = $("#hijriCustomIncBtn");
  const inputEl = $("#hijriCustomOffsetInput");
  const resetBtn = $("#hijriDlgResetBtn");
  const applyBtn = $("#hijriDlgApplyBtn");

  if (decBtn) {
    decBtn.onclick = () => {
      draftOffset = Math.max(HIJRI_OFFSET_MIN, draftOffset - 1);
      if (inputEl) inputEl.value = String(draftOffset);
      renderPreview();
    };
  }
  if (incBtn) {
    incBtn.onclick = () => {
      draftOffset = Math.min(HIJRI_OFFSET_MAX, draftOffset + 1);
      if (inputEl) inputEl.value = String(draftOffset);
      renderPreview();
    };
  }
  if (inputEl) {
    inputEl.oninput = () => {
      const raw = inputEl.value.trim();
      if (!/^[+-]?\d+$/.test(raw)) return;
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed)) {
        draftOffset = Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, parsed));
        renderPreview();
      }
    };
    inputEl.onblur = () => {
      inputEl.value = String(draftOffset);
    };
  }
  if (resetBtn) {
    resetBtn.onclick = () => {
      draftOffset = 0;
      setHijriOffset(0);
      closeModal();
    };
  }
  if (applyBtn) {
    applyBtn.onclick = () => {
      if (draftOffset !== state.hijriOffset) {
        setHijriOffset(draftOffset);
      }
      closeModal();
    };
  }

  renderPreview();
  showModal(triggerEl || $("#hijriOffsetBtn"));
}

async function loadHijriMonthsTable() {
  try {
    const forceRefresh = typeof isManifestFileStale === "function" && isManifestFileStale("hijri_months.json");
    const res = forceRefresh
      ? await fetch("./data/hijri_months.json", { cache: "reload" })
      : await fetch("./data/hijri_months.json");
    if (!res.ok) return false;
    const payload = await res.json();
    const result = applyHijriMonthsTable(payload);
    if (typeof recordManifestFileHash === "function") recordManifestFileHash("hijri_months.json");
    if (result.changed && !HIJRI_INTL.supported && state.hijri) {
      const prevHijri = state.hijri;
      const nextHijri = addHijriDays(computeAutoHijriDate(), state.hijriOffset);
      const wasViewingToday = Boolean(
        state.viewHijri &&
        state.viewHijri.year === prevHijri.year &&
        state.viewHijri.month === prevHijri.month
      );
      const wasSelectingToday = Boolean(
        state.selectedDay &&
        state.selectedDay.year === prevHijri.year &&
        state.selectedDay.month === prevHijri.month &&
        state.selectedDay.day === prevHijri.day
      );
      state.hijri = nextHijri;
      if (wasViewingToday) state.viewHijri = { ...nextHijri };
      if (wasSelectingToday) state.selectedDay = { ...nextHijri };
      dayMatchCache.clear();
      syncHijriDisplay();
      renderCalendar();
      renderDayOccasions();
    }
    return result.applied;
  } catch {
    return false;
  }
}

$("#hijriOffsetBtn").onclick = e => {
  e.stopPropagation();
  openHijriAdjustModal($("#hijriOffsetBtn"));
};

$("#hijriBarResetBtn").onclick = e => {
  e.stopPropagation();
  setHijriOffset(0);
};

function setHijriOffset(offset) {
  const prevOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const nextOffset = normalizeHijriOffset(offset);
  const delta = nextOffset - prevOffset;
  state.hijriOffset = nextOffset;
  try {
    localStorage.setItem(HIJRI_OFFSET_KEY, String(nextOffset));
    localStorage.removeItem(LEGACY_HIJRI_OVERRIDE_KEY);
  } catch {}
  state.hijri = addHijriDays(computeAutoHijriDate(), nextOffset);
  state.viewHijri = { ...state.hijri };
  state.selectedDay = { ...state.hijri };
  // Re-key canonical Hijri-keyed worshipHistory store by delta so historical streaks and today's completions remain aligned
  if (delta !== 0) {
    if (typeof shiftHijriWorshipHistoryKeys === "function" && state.worshipHistory) {
      state.worshipHistory = shiftHijriWorshipHistoryKeys(state.worshipHistory, delta);
      if (typeof saveWorshipHistory === "function") saveWorshipHistory();
    }
  } else if (typeof loadWorshipHistory === "function") {
    loadWorshipHistory();
  }
  if (typeof invalidateWorshipCache === "function") invalidateWorshipCache();
  if (typeof dayMatchCache !== "undefined" && dayMatchCache) dayMatchCache.clear();
  if (typeof debouncedRenderDayOccasions !== "undefined" && debouncedRenderDayOccasions) debouncedRenderDayOccasions.cancel();
  syncHijriDisplay();
  if (typeof renderWorshipTimes === "function") renderWorshipTimes();
  if (!state.dirtyTabs || typeof state.dirtyTabs !== "object") state.dirtyTabs = {};
  if (!state.renderedTabs || typeof state.renderedTabs !== "object") state.renderedTabs = {};
  if (state.activeTab === "calendar") {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.activeTab === "other") {
    if (typeof renderOtherDeeds === "function") renderOtherDeeds();
    state.renderedTabs.other = true;
    state.dirtyTabs.other = false;
  } else {
    state.dirtyTabs.other = true;
  }
  if (state.activeTab === "tracker") {
    if (typeof renderTrackerTab === "function") renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }
  if (state.activeTab === "library") {
    if (typeof renderLibraryTab === "function") renderLibraryTab();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  } else {
    state.dirtyTabs.library = true;
  }
  const msg = nextOffset === 0
    ? "تمت إعادة التاريخ الهجري إلى الحساب التلقائي"
    : `تم تعديل التاريخ الهجري (${formatHijriOffsetTag(nextOffset)})`;
  if (typeof toast === "function") toast(msg);
  if (typeof announceStatus === "function") announceStatus(msg);
}

function syncHijriRollover(now = new Date()) {
  if (!state.hijri) return false;
  const dayCtx = getIslamicDayContext(now);
  const nextHijri = dayCtx.hijriDate || addHijriDays(computeAutoHijriDate(now), state.hijriOffset);
  if (
    nextHijri.year === state.hijri.year &&
    nextHijri.month === state.hijri.month &&
    nextHijri.day === state.hijri.day
  ) {
    return false;
  }
  const prevHijri = state.hijri;
  const wasViewingTodayMonth = Boolean(
    state.viewHijri &&
    state.viewHijri.year === prevHijri.year &&
    state.viewHijri.month === prevHijri.month
  );
  const wasSelectingToday = Boolean(
    state.selectedDay &&
    state.selectedDay.year === prevHijri.year &&
    state.selectedDay.month === prevHijri.month &&
    state.selectedDay.day === prevHijri.day
  );
  state.hijri = nextHijri;
  if (wasViewingTodayMonth) state.viewHijri = { ...nextHijri };
  if (wasSelectingToday) state.selectedDay = { ...nextHijri };
  if (typeof invalidateWorshipCache === "function") invalidateWorshipCache();
  dayMatchCache.clear();
  debouncedRenderDayOccasions.cancel();
  syncHijriDisplay();
  loadProgressStore();

  const activeTab = state.activeTab;
  if (!state.dirtyTabs || typeof state.dirtyTabs !== "object") state.dirtyTabs = {};
  if (!state.renderedTabs || typeof state.renderedTabs !== "object") state.renderedTabs = {};

  if (activeTab === "calendar" || activeTab === undefined) {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  } else {
    state.dirtyTabs.calendar = true;
  }

  if (activeTab === "other" && typeof renderOtherDeeds === "function") {
    renderOtherDeeds();
    state.renderedTabs.other = true;
    state.dirtyTabs.other = false;
  } else {
    state.dirtyTabs.other = true;
  }

  if (activeTab === "tracker" && typeof renderTrackerTab === "function") {
    renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  } else {
    state.dirtyTabs.tracker = true;
  }

  if (activeTab === "library" && typeof renderLibraryTab === "function") {
    renderLibraryTab();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  } else {
    state.dirtyTabs.library = true;
  }

  return true;
}

/* Offline City Catalog, Geolocation & Location Picker Dialog */
function parseCoordinateInput(raw) {
  const str = String(raw ?? "")
    .trim()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/،/g, ".");
  if (!str) return NaN;
  const num = Number(str);
  return Number.isFinite(num) ? num : NaN;
}

function validateManualCoords(latRaw, lngRaw) {
  const lat = parseCoordinateInput(latRaw);
  const lng = parseCoordinateInput(lngRaw);
  if (!Number.isFinite(lat)) {
    return { ok: false, field: "lat", error: "يرجى إدخال قيمة رقمية صحيحة لخط العرض (بين -90 و 90)." };
  }
  if (lat < -90 || lat > 90) {
    return { ok: false, field: "lat", error: "خط العرض خارج النطاق المسموح به (يجب أن يكون بين -90 و 90)." };
  }
  if (!Number.isFinite(lng)) {
    return { ok: false, field: "lng", error: "يرجى إدخال قيمة رقمية صحيحة لخط الطول (بين -180 و 180)." };
  }
  if (lng < -180 || lng > 180) {
    return { ok: false, field: "lng", error: "خط الطول خارج النطاق المسموح به (يجب أن يكون بين -180 و 180)." };
  }
  return { ok: true, lat, lng, field: null, error: "" };
}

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
      featured: Boolean(c.featured),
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

function getLocationPillText(loc = state.location) {
  if (!loc || loc.source === "default") {
    return `${(loc && loc.cityAr) || DEFAULT_LOCATION.cityAr} (افتراضي)`;
  }
  if (loc.cityAr) return loc.cityAr;
  return "موقع محفوظ";
}

function getLocationSourceLabel(source) {
  if (source === "gps") return "GPS";
  if (source === "ip") return "موقع تقريبي (IP)";
  if (source === "nominatim") return "بحث عبر الإنترنت";
  if (source === "catalog") return "من القائمة";
  if (source === "manual") return "إحداثيات يدوية";
  return "افتراضي";
}

function writeUnifiedLocationSettings(partial) {
  if (typeof localStorage === "undefined") return null;
  const key = typeof LOCATION_SETTINGS_KEY === "string" ? LOCATION_SETTINGS_KEY : "mafatih_location_settings";
  let existing = {};
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) existing = parsed;
    }
  } catch {}
  const next = {
    version: 1,
    ...existing,
    ...partial
  };
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {}
  return next;
}

function persistLocation(loc) {
  const payload = {
    lat: Number(loc.lat),
    lng: Number(loc.lng),
    cityAr: loc.cityAr || "",
    countryAr: loc.countryAr || "",
    tz: typeof loc.tz === "string" ? loc.tz.trim() : "",
    source: loc.source || "default"
  };
  try {
    const serialized = JSON.stringify(payload);
    localStorage.setItem(LOCATION_STORAGE_KEY, serialized);
    localStorage.setItem("mafatih_coords", serialized);
    localStorage.setItem("mafatih_coords_source", payload.source);
  } catch {}
  const unifiedPatch = {
    ...payload,
    onlineGeocodingEnabled: typeof state !== "undefined" && typeof state.onlineGeocodingEnabled === "boolean"
      ? state.onlineGeocodingEnabled
      : true
  };
  if (typeof state !== "undefined" && state && state.calcSettings && typeof state.calcSettings === "object") {
    unifiedPatch.method = state.calcSettings.method || "Jafari";
    unifiedPatch.customAngles = state.calcSettings.customAngles || { fajr: 16, maghrib: 4.5, isha: 14 };
    unifiedPatch.highLatitudeRule = state.calcSettings.highLatitudeRule || "recommended";
    unifiedPatch.madhab = state.calcSettings.madhab || "Shafi";
    if (state.calcSettings.adjustments) unifiedPatch.adjustments = state.calcSettings.adjustments;
  }
  writeUnifiedLocationSettings(unifiedPatch);
}

/* Embedded 50-City Offline Fallback & Nominatim Geocoding (Forward + Reverse + Bounded Cache) */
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

function syncUnconfirmedLocationBanner(loc = state.location) {
  const banner = $("#locUnconfirmedBanner");
  if (!banner) return;
  banner.hidden = !loc || loc.source !== "default";
}

function syncLocationUI() {
  const loc = state.location;
  const pillText = getLocationPillText(loc);
  const fullLabel = loc.countryAr ? `${loc.cityAr}، ${loc.countryAr}` : pillText;
  const titleText = `الموقع الحالي: ${fullLabel} — تغيير الموقع`;

  const headerLocBtn = $("#headerBrandLocBtn");
  const headerLocText = $("#headerBrandLocText");
  if (headerLocBtn) {
    headerLocBtn.setAttribute("aria-busy", String(state.gpsLoading));
    headerLocBtn.classList.toggle("loading", state.gpsLoading);
    headerLocBtn.classList.toggle("is-default", loc.source === "default");
    if (headerLocText) headerLocText.textContent = pillText;
    const aria = buildAccessibleButtonLabel([pillText], titleText);
    headerLocBtn.title = aria;
    headerLocBtn.setAttribute("aria-label", aria);
  }

  const settingsLocSummary = $("#settingsLocationSummary");
  if (settingsLocSummary) {
    settingsLocSummary.textContent = fullLabel;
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
  if (typeof syncQiblaInlineUI === "function") {
    syncQiblaInlineUI();
  }
  if (typeof syncNotifBtn === "function") {
    syncNotifBtn();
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
}

function migrateLegacyLocationIfNeeded() {
  if (!state.locationNeedsMigration || !state.cities.length) return false;
  const prevTz = state.location.tz || "";
  const nearest = findNearestCity(state.location.lat, state.location.lng, state.cities);
  if (nearest && nearest.city) {
    state.location.cityAr = nearest.city.cityAr;
    state.location.countryAr = nearest.city.countryAr || "";
    if (!state.location.tz && nearest.city.tz) {
      state.location.tz = nearest.city.tz;
    }
  } else {
    state.location.cityAr = "موقع محفوظ";
    state.location.countryAr = "";
  }
  state.locationNeedsMigration = false;
  persistLocation(state.location);
  syncLocationUI();
  if (state.location.tz && state.location.tz !== prevTz && typeof renderWorshipTimes === "function") {
    if (typeof invalidateWorshipCache === "function") invalidateWorshipCache();
    renderWorshipTimes();
  }
  return true;
}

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

function renderLocationDialogLists() {
  const chipsWrap = $("#locQuickPicks");
  const chipsSection = $("#locQuickPicksSection");
  const listWrap = $("#locCityList");
  const cityStatus = $("#locCityStatus");
  const searchInput = $("#locSearchInput");
  if (!chipsWrap || !listWrap) return;

  if (!state.citiesLoaded) {
    if (chipsSection) chipsSection.hidden = true;
    listWrap.innerHTML = "";
    listWrap.hidden = true;
    if (cityStatus) {
      cityStatus.textContent = "جارٍ تحميل قائمة المدن...";
      cityStatus.hidden = false;
    }
    return;
  }

  const query = searchInput ? searchInput.value : "";
  const qNorm = normArSearch(query);

  if (chipsSection) {
    chipsSection.hidden = Boolean(qNorm);
  }
  if (!qNorm) {
    const featured = state.cities.filter(c => c.featured);
    chipsWrap.innerHTML = "";
    featured.forEach(city => {
      const active = isCitySelected(city);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "loc-chip sl" + (active ? " active" : "");
      chip.dataset.cityId = city.id;
      chip.setAttribute("aria-pressed", String(active));
      chip.textContent = city.cityAr;
      chip.onclick = () => selectCatalogCity(city);
      chipsWrap.appendChild(chip);
    });
  }

  const matches = filterCities(state.cities, query);
  const shown = qNorm ? matches.slice(0, 60) : matches.slice(0, 25);
  listWrap.innerHTML = "";

  if (!shown.length) {
    listWrap.hidden = true;
    if (cityStatus) {
      cityStatus.textContent = "لم يتم العثور على مدينة مطابقة. يمكنك فتح قسم «إحداثيات يدوية» أدناه لإدخال خط العرض وخط الطول مباشرة.";
      cityStatus.hidden = false;
    }
    return;
  }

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
  const remoteSection = $("#locRemoteSection");
  const remoteList = $("#locRemoteList");
  const remoteLoading = $("#locRemoteLoading");
  const remoteEmpty = $("#locRemoteEmpty");
  if (!remoteSection || !remoteList) return;
  if (remoteLoading) remoteLoading.hidden = true;
  remoteList.innerHTML = "";
  if (!Array.isArray(results) || !results.length) {
    remoteList.hidden = true;
    if (remoteEmpty) {
      remoteEmpty.textContent = "لا توجد نتائج مطابقة عبر البحث بالإنترنت. يمكنك الاختيار من القائمة المحلية أدناه أو إدخال الإحداثيات يدوياً.";
      remoteEmpty.hidden = false;
    }
    remoteSection.hidden = false;
    return;
  }
  if (remoteEmpty) remoteEmpty.hidden = true;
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
  remoteSection.hidden = false;
}

function triggerRemoteLocationSearch(rawQuery) {
  cancelPendingNominatimSearch();
  const remoteSection = $("#locRemoteSection");
  const remoteList = $("#locRemoteList");
  const remoteLoading = $("#locRemoteLoading");
  const remoteEmpty = $("#locRemoteEmpty");
  const offlineNotice = $("#locOfflineNotice");
  const trimmed = String(rawQuery || "").trim();
  const qNorm = normArSearch(trimmed);

  if (trimmed.length < 2 || !qNorm) {
    if (remoteSection) remoteSection.hidden = true;
    if (remoteLoading) remoteLoading.hidden = true;
    if (remoteEmpty) remoteEmpty.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (offlineNotice) offlineNotice.hidden = true;
    return;
  }

  if (state.onlineGeocodingEnabled === false) {
    if (remoteSection) remoteSection.hidden = true;
    if (remoteLoading) remoteLoading.hidden = true;
    if (remoteEmpty) remoteEmpty.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (offlineNotice) {
      offlineNotice.hidden = false;
      const msgEl = $("#locOfflineNoticeText");
      if (msgEl) msgEl.textContent = "البحث عبر الإنترنت متوقف لحماية الخصوصية. يمكنك الاختيار من قائمة المدن المحلية أدناه أو تفعيل البحث عبر الإنترنت من قسم «تفاصيل الموقع والخصوصية» أدناه.";
    }
    return;
  }

  const cached = getCachedGeocode(`fwd:${qNorm}`);
  if (Array.isArray(cached)) {
    if (offlineNotice) offlineNotice.hidden = true;
    renderRemoteSearchResults(cached);
    return;
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (remoteSection) remoteSection.hidden = true;
    if (remoteLoading) remoteLoading.hidden = true;
    if (remoteEmpty) remoteEmpty.hidden = true;
    if (remoteList) { remoteList.innerHTML = ""; remoteList.hidden = true; }
    if (offlineNotice) {
      offlineNotice.hidden = false;
      const msgEl = $("#locOfflineNoticeText");
      if (msgEl) msgEl.textContent = "أنت غير متصل بالإنترنت حالياً. يمكنك الاختيار من قائمة المدن المحلية أدناه أو إدخال الإحداثيات يدوياً.";
    }
    return;
  }

  if (offlineNotice) offlineNotice.hidden = true;
  if (remoteSection) remoteSection.hidden = false;
  if (remoteLoading) remoteLoading.hidden = false;
  if (remoteEmpty) remoteEmpty.hidden = true;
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
      if (remoteSection) remoteSection.hidden = true;
      if (remoteLoading) remoteLoading.hidden = true;
      if (offlineNotice) {
        offlineNotice.hidden = false;
        const msgEl = $("#locOfflineNoticeText");
        if (msgEl) msgEl.textContent = "تعذر الاتصال بخدمة البحث عبر الإنترنت حالياً. يمكنك الاختيار من القائمة المحلية أدناه أو إدخال الإحداثيات يدوياً.";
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
      <span id="locOfflineNoticeText">تعذر الاتصال بخدمة البحث عبر الإنترنت حالياً. يمكنك الاختيار من القائمة المحلية أدناه أو إدخال الإحداثيات يدوياً.</span>
    </div>

    <div id="locRemoteSection" hidden>
      <div class="loc-sec-label">نتائج البحث عبر الإنترنت</div>
      <div class="loc-remote-loading" id="locRemoteLoading" role="status" aria-live="polite" hidden>
        ${ic("refresh", "s16")}
        <span>جارٍ البحث عن المدن عبر الإنترنت...</span>
      </div>
      <div class="loc-empty" id="locRemoteEmpty" role="status" aria-live="polite" hidden></div>
      <ul class="loc-list" id="locRemoteList" aria-label="نتائج البحث عبر الإنترنت" hidden></ul>
    </div>

    <div id="locQuickPicksSection">
      <div class="loc-sec-label">مدن شائعة</div>
      <div class="loc-chips" id="locQuickPicks" role="group" aria-label="مدن شائعة"></div>
    </div>

    <div>
      <div class="loc-sec-label">قائمة المدن (تعمل بدون إنترنت)</div>
      <div class="loc-empty" id="locCityStatus" role="status" aria-live="polite" hidden></div>
      <ul class="loc-list" id="locCityList" aria-label="نتائج البحث عن المدن"></ul>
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

const headerBrandLocBtnEl = $("#headerBrandLocBtn");
if (headerBrandLocBtnEl) headerBrandLocBtnEl.onclick = () => openLocationCalcHub(headerBrandLocBtnEl, "location");
const locBannerBrandBtnEl = $("#locBannerBrandBtn");
if (locBannerBrandBtnEl) locBannerBrandBtnEl.onclick = () => openLocationCalcHub(locBannerBrandBtnEl, "location");
const locBannerPickBtnEl = $("#locBannerPickBtn");
if (locBannerPickBtnEl) locBannerPickBtnEl.onclick = () => openLocationCalcHub(locBannerPickBtnEl, "location");
const settingsOpenLocationBtnEl = $("#settingsOpenLocationBtn");
if (settingsOpenLocationBtnEl) settingsOpenLocationBtnEl.onclick = () => openLocationCalcHub(settingsOpenLocationBtnEl, "location");

/* Prayer Time Formatting, Memoization & Builders */
const TIME_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: true });
const TIME_FMT_CACHE = new Map();
function getTimeFormatter(timeZone) {
  const tz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (!tz) return TIME_FMT;
  if (TIME_FMT_CACHE.has(tz)) return TIME_FMT_CACHE.get(tz);
  try {
    const fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: tz
    });
    TIME_FMT_CACHE.set(tz, fmt);
    return fmt;
  } catch {
    TIME_FMT_CACHE.set(tz, TIME_FMT);
    return TIME_FMT;
  }
}
function fmtTime(d, tzOverride) {
  if (!d || isNaN(d.getTime())) return "--:--";
  const tz = tzOverride !== undefined
    ? tzOverride
    : (typeof state !== "undefined" && state.location && state.location.tz ? state.location.tz : "");
  return getTimeFormatter(tz).format(d);
}
function fmtCountdown(ms) {
  const pos = ms > 0 ? ms : ms + 86400000;
  const hh = String(Math.floor(pos / 3600000)).padStart(2, "0");
  const mm = String(Math.floor((pos % 3600000) / 60000)).padStart(2, "0");
  const ss = String(Math.floor((pos % 60000) / 1000)).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
function addMins(d, m) { return WorshipSchedule.addMins(d, m); }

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

function isCalcDraftDirty(draft, saved) {
  return getCalcSettingsKey(normalizeCalcSettings(draft)) !== getCalcSettingsKey(normalizeCalcSettings(saved));
}

function shiftCalendarDateLocal(date, deltaDays) {
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.shiftCalendarDate === "function") {
    return PrayerTiming.shiftCalendarDate(date, deltaDays);
  }
  const base = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays, 12, 0, 0);
}

function buildCalcParameters(coords, settings) {
  const s = normalizeCalcSettings(settings);
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.buildCalcParameters === "function") {
    return PrayerTiming.buildCalcParameters(coords, s, typeof AstroEngine !== "undefined" ? AstroEngine : undefined);
  }
  return AstroEngine.buildParameters(coords, s);
}

function computeAstronomicalNight(nightStart, nightEnd) {
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.computeNightBoundaries === "function") {
    return PrayerTiming.computeNightBoundaries(nightStart, nightEnd);
  }
  return AstroEngine.computeNightBoundaries(nightStart, nightEnd);
}

function getBaseTimes(now, settingsOverride) {
  const coords = { lat: state.coords.lat, lng: state.coords.lng };
  const activeSettings = settingsOverride || (typeof state !== "undefined" && state.calcSettings) || DEFAULT_CALC_SETTINGS;
  const params = buildCalcParameters(coords, activeSettings);
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.computePrayerTimes === "function") {
    return PrayerTiming.computePrayerTimes(coords, now, activeSettings, {
      engine: typeof AstroEngine !== "undefined" ? AstroEngine : undefined,
      params
    });
  }
  const schedule = AstroEngine.computeDaySchedule(coords, now, params);
  return {
    ...schedule,
    prevSunnah: schedule.ongoingNight
  };
}

const worshipCache = {
  baseKey: null,
  baseTimes: null,
  nextBaseTimes: null,
  prevBaseTimes: null,
  key: null,
  stations: null,
  coreStations: null,
  alertSpecials: null,
  groupedMafatih: null,
  anytimeDeeds: null
};

function invalidateWorshipCache() {
  worshipCache.baseKey = null;
  worshipCache.baseTimes = null;
  worshipCache.nextBaseTimes = null;
  worshipCache.prevBaseTimes = null;
  worshipCache.key = null;
  worshipCache.stations = null;
  worshipCache.coreStations = null;
  worshipCache.alertSpecials = null;
  worshipCache.groupedMafatih = null;
  worshipCache.anytimeDeeds = null;
}

function getCachedBaseTimes(now) {
  const dateStr = now.toDateString();
  const coordsKey = `${state.coords.lat},${state.coords.lng}`;
  const calcKey = getCalcSettingsKey(typeof state !== "undefined" ? state.calcSettings : null);
  const baseKey = `${dateStr}|${coordsKey}|${calcKey}`;
  if (worshipCache.baseKey !== baseKey || !worshipCache.baseTimes) {
    worshipCache.baseKey = baseKey;
    worshipCache.baseTimes = getBaseTimes(now);
    worshipCache.nextBaseTimes = null;
    worshipCache.prevBaseTimes = null;
  }
  const baseTimes = worshipCache.baseTimes;
  const pt = baseTimes && baseTimes.pt;
  const boundary = pt && pt.sunset && typeof pt.sunset.getTime === "function" && !Number.isNaN(pt.sunset.getTime())
    ? pt.sunset
    : (pt && pt.maghrib && typeof pt.maghrib.getTime === "function" && !Number.isNaN(pt.maghrib.getTime()) ? pt.maghrib : null);
  const isAfterSunset = Boolean(boundary && now >= boundary);
  const isPreFajr = !isAfterSunset && Boolean(pt && pt.fajr && typeof pt.fajr.getTime === "function" && !Number.isNaN(pt.fajr.getTime()) && now < pt.fajr);
  if (isAfterSunset && !worshipCache.nextBaseTimes) {
    const nextDay = shiftCalendarDateLocal(now, 1);
    worshipCache.nextBaseTimes = getBaseTimes(nextDay);
  }
  if (isPreFajr && !worshipCache.prevBaseTimes) {
    const prevDay = shiftCalendarDateLocal(now, -1);
    worshipCache.prevBaseTimes = getBaseTimes(prevDay);
  }
  const ongoingSunnah = isPreFajr && worshipCache.prevBaseTimes && worshipCache.prevBaseTimes.pt && pt
    ? computeAstronomicalNight(worshipCache.prevBaseTimes.pt.sunset, pt.fajr)
    : null;
  const offset = (typeof state !== "undefined" && state && Number.isInteger(state.hijriOffset)) ? state.hijriOffset : 0;
  const autoHijri = typeof computeAutoHijriDate === "function"
    ? computeAutoHijriDate(now, isAfterSunset ? 1 : 0)
    : null;
  const hijriKey = autoHijri && typeof getHijriDateKey === "function"
    ? getHijriDateKey(addHijriDays(autoHijri, offset))
    : ((typeof state !== "undefined" && state && state.hijri && typeof getHijriDateKey === "function") ? getHijriDateKey(state.hijri) : "");
  const scheduleKey = `${hijriKey || baseKey}|${baseKey}|${isAfterSunset ? "post-sunset" : "pre-sunset"}`;
  return {
    baseKey: scheduleKey,
    hijriKey,
    baseTimes,
    nextBaseTimes: worshipCache.nextBaseTimes,
    prevBaseTimes: worshipCache.prevBaseTimes,
    ongoingSunnah,
    isAfterSunset,
    isPreFajr
  };
}

function getPrayerPeriodBucket(now, baseTimes, ongoingSunnah = null) {
  if (typeof PrayerTiming !== "undefined" && typeof PrayerTiming.getPrayerPeriodBucket === "function") {
    return PrayerTiming.getPrayerPeriodBucket(now, baseTimes, {
      showAsrFadila: state.showAsrFadila,
      showIshaOpt: state.showIshaOpt,
      ongoingSunnah: ongoingSunnah || (baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah)) || null
    });
  }
  const { pt, sunnah, ongoingNight, prevSunnah } = baseTimes;
  const effectiveOngoing = ongoingSunnah || ongoingNight || prevSunnah;
  const asrStart = state.showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = state.showIshaOpt ? pt.isha : pt.maghrib;
  if (now < pt.fajr) {
    if (effectiveOngoing && effectiveOngoing.lastThirdOfTheNight && !Number.isNaN(effectiveOngoing.lastThirdOfTheNight.getTime()) && now >= effectiveOngoing.lastThirdOfTheNight) return -1;
    if (effectiveOngoing && effectiveOngoing.middleOfTheNight && !Number.isNaN(effectiveOngoing.middleOfTheNight.getTime()) && now >= effectiveOngoing.middleOfTheNight) return -2;
    return 0;
  }
  if (now < pt.sunrise) return 1;
  if (now < pt.dhuhr) return 2;
  if (now < asrStart) return 3;
  if (now < pt.sunset) return 4;
  if (now < pt.maghrib) return 5;
  if (now < ishaStart) return 6;
  if (now < sunnah.middleOfTheNight) return 7;
  if (sunnah.lastThirdOfTheNight && now < sunnah.lastThirdOfTheNight) return 8;
  return 9;
}

function getWorshipCacheKey(now = new Date()) {
  const { baseKey, baseTimes, ongoingSunnah } = getCachedBaseTimes(now);
  const periodBucket = getPrayerPeriodBucket(now, baseTimes, ongoingSunnah);
  let hijriTag = "";
  if (typeof getIslamicDayContext === "function") {
    const dayCtx = getIslamicDayContext(now);
    hijriTag = (dayCtx && dayCtx.hijriKey) || "";
  } else if (state && state.hijri && state.hijri.year && state.hijri.month && state.hijri.day) {
    hijriTag = `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`;
  }
  const hijriKey = state && state.hijri && state.hijri.year && state.hijri.month && state.hijri.day
    ? `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`
    : "";
  const hijriOffset = state && Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const hasBuckets = state && state.hijriDayBuckets ? 1 : 0;
  return `${baseKey}|${hijriTag}|${hijriKey}|${hijriOffset}|${periodBucket}|${state.showShuruq ? 1 : 0}|${state.showAsrFadila ? 1 : 0}|${state.showIshaOpt ? 1 : 0}|${hasBuckets}|${state.data.length}`;
}

function isPublishablePractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "complete");
}

function isPendingTextPractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text");
}

function isDisplayablePractice(it) {
  return Boolean(
    it &&
    it.entry_kind === "practice" &&
    (it.content_status === "complete" || it.content_status === "pending_text")
  );
}

function comparePendingOrder(a, b) {
  return (isPendingTextPractice(a) ? 1 : 0) - (isPendingTextPractice(b) ? 1 : 0);
}

function isStructuralNote(it) {
  return Boolean(it && it.entry_kind === "structural_note");
}

function hasArabicText(it) {
  return Boolean(it && typeof it.arabic_text === "string" && it.arabic_text.trim().length > 0);
}

const CANONICAL_SHELF_ORDER = [
  "الزيارات",
  "أدعية الآلام والأسقام",
  "الأحراز والعوذات",
  "أدعية الحوائج والفرج",
  "الصلوات المستحبة",
  "المناجاة",
  "خواص السور والآيات",
  "الصلوات على المعصومين",
  "آداب وأدعية الموت",
  "الأدعية المأثورة"
];

function getCanonicalShelf(it) {
  const book = it && typeof it.book === "string" ? it.book.trim() : "";
  const main = it && typeof it.main === "string" ? it.main.trim() : "";
  const type = it && typeof it.type === "string" ? it.type.trim() : "";

  if (main === "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها") {
    return "أدعية الآلام والأسقام";
  }
  if (main === "في بعض آداب وأدعية الموت") {
    return "آداب وأدعية الموت";
  }
  if (type === "مناجاة" || main.includes("المناجاة") || main.includes("مناجاة")) {
    return "المناجاة";
  }
  if (
    type === "صلوات على المعصومين" ||
    main === "المقام الثالث: الصلوات على الحجج الطاهرة عليهم السلام"
  ) {
    return "الصلوات على المعصومين";
  }
  if (
    book === "الباب الثالث: الزيارات" ||
    book === "الخاتمة ١: زيارة الأنبياء والمؤمنين" ||
    type === "زيارات وإذن دخول ووداع"
  ) {
    return "الزيارات";
  }
  if (
    main === "الصلوات المستحبة التي لم تُذكر في مفاتيح الجنان" ||
    type === "صلوات ركعتية"
  ) {
    return "الصلوات المستحبة";
  }
  if (
    type === "أحراز وعوذات" ||
    main === "بعض الأحراز والأدعية الموجزة" ||
    main === "الفصل التاسع: في بعض الأحراز والعوذات" ||
    main === "بعض الأدعية الموجزة والعوذات المختصرة"
  ) {
    return "الأحراز والعوذات";
  }
  if (
    main === "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات" ||
    main === "فضائل بعض السور" ||
    main === "سور العنكبوت والروم والدخان وحديث الكساء" ||
    main === "آيات الاسم الأعظم" ||
    type === "سور وآيات ومرويات ومقدمات" ||
    type === "فضائل وثواب وخواص"
  ) {
    return "خواص السور والآيات";
  }
  if (
    main === "الفصل العاشر: أدعية لحوائج الدنيا والآخرة" ||
    main === "الفصل السابع: أدعية للهم والغم والخوف وغيرها" ||
    main === "الفصل الثالث: أدعية عند الخروج من المنزل" ||
    main === "الفصل الخامس: أدعية للرزق" ||
    main === "الفصل الثامن: أدعية للعلل والأمراض" ||
    main === "الفصل السادس: الدعاء لقضاء الدين" ||
    main === "أدعية الوسائل إلى المسائل"
  ) {
    return "أدعية الحوائج والفرج";
  }
  return "الأدعية المأثورة";
}

function isOtherDeedsItem(it) {
  if (!isDisplayablePractice(it)) return false;
  if (it.schedule_mode === "excluded") return true;
  if (it.execution_window && it.execution_window.recurrence && it.execution_window.recurrence !== "anytime") {
    return false;
  }
  return it.temporal === "بدون تاريخ أو وقت محدد";
}

function isOtherCatalogSearchActive(searchText = state.otherSearch) {
  return Boolean(state.otherSearchAllCatalog !== false && normArSearch(searchText));
}

function getTemporalBadgeLabel(it) {
  if (!it || isOtherDeedsItem(it)) return "";
  const rec = it.execution_window && it.execution_window.recurrence;
  if (rec === "daily") return "يومي";
  if (rec === "weekly") return "أسبوعي";
  if (rec === "monthly") return "شهري";
  if (rec === "annual") return "سنوي";
  const t = typeof it.temporal === "string" ? it.temporal.trim() : "";
  if (t.startsWith("يومي")) return "يومي";
  if (t.startsWith("أسبوعي")) return "أسبوعي";
  if (t.startsWith("شهري")) return "شهري";
  if (t.startsWith("سنوي")) return "سنوي";
  return "";
}

function resolveAnchorTime(anchor, ctx, isEnd = false, lateNightMode = false, isEve = false) {
  const { pt, sunnah, prevSunnah, asrStart, ishaStart, endOfNight, nextFajr, now, isAfterSunset } = ctx;
  const isPreFajr = !isAfterSunset && now < pt.fajr;
  const resolveOngoingSunnah = () => {
    if (ctx.ongoingSunnah) return ctx.ongoingSunnah;
    if (ctx.ongoingNight) return ctx.ongoingNight;
    if (prevSunnah) return prevSunnah;
    if (ctx.prevSunset) return computeAstronomicalNight(ctx.prevSunset, pt.fajr);
    if (typeof getBaseTimes === "function") {
      const todayBase = getBaseTimes(now);
      if (todayBase && (todayBase.ongoingNight || todayBase.prevSunnah)) {
        return todayBase.ongoingNight || todayBase.prevSunnah;
      }
      const prevPt = getBaseTimes(shiftCalendarDateLocal(now, -1)).pt;
      return computeAstronomicalNight(prevPt.sunset, pt.fajr);
    }
    return sunnah;
  };
  switch (anchor) {
    case "fajr": return pt.fajr;
    case "sunrise": return pt.sunrise;
    case "dhuhr": return pt.dhuhr;
    case "asr": return asrStart;
    case "sunset": return (isEve && !isEnd && (ctx.eveSunset || ctx.eveningSunset)) ? (ctx.eveSunset || ctx.eveningSunset) : pt.sunset;
    case "maghrib": return pt.maghrib;
    case "isha": return ishaStart;
    case "midnight":
      if (lateNightMode && isPreFajr) return resolveOngoingSunnah().middleOfTheNight;
      return endOfNight;
    case "last_third":
      if (isPreFajr) return resolveOngoingSunnah().lastThirdOfTheNight;
      return sunnah.lastThirdOfTheNight;
    case "next_fajr":
      return (isPreFajr && isEnd) ? pt.fajr : nextFajr;
    default:
      return pt.fajr;
  }
}

function resolvePrayerTriggerWindow(ew, ctx) {
  const { pt, asrStart, ishaStart, endOfNight, now } = ctx;
  const triggers = ew.prayer_triggers;
  const pos = ew.trigger_position || "after";
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : (pos === "before" ? -5 : 10);
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;

  const dhuhrEnd = ctx.dhuhrEnd || pt.sunset;
  const maghribEnd = ctx.maghribEnd || endOfNight;
  const prayerWindows = {
    fajr: { start: pt.fajr, end: pt.sunrise },
    dhuhr: { start: pt.dhuhr, end: dhuhrEnd },
    asr: { start: asrStart, end: pt.sunset },
    maghrib: { start: pt.maghrib, end: maghribEnd },
    isha: { start: ishaStart, end: endOfNight }
  };

  const candidates = [];
  for (let i = 0; i < triggers.length; i++) {
    const base = prayerWindows[triggers[i]];
    if (!base) continue;
    if (pos === "before") {
      const s = addMins(base.start, startOff < 0 ? startOff : -5);
      const e = addMins(base.start, endOff > 0 ? endOff : 5);
      candidates.push({ start: s, end: e });
    } else {
      const s = addMins(base.start, startOff);
      const e = addMins(base.end, endOff);
      candidates.push({ start: s, end: e >= s ? e : addMins(s, 30) });
    }
  }
  if (!candidates.length) return null;

  for (let i = 0; i < candidates.length; i++) {
    if (now >= candidates[i].start && now <= candidates[i].end) return candidates[i];
  }
  for (let i = 0; i < candidates.length; i++) {
    if (now < candidates[i].start) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function resolveExecutionWindow(ew, ctx, isMatchedAsEve = false) {
  const { pt, nextFajr, hourStepMs, now } = ctx;
  const eveStart = ctx.eveSunset || ctx.eveningSunset || pt.sunset;
  const isPreFajr = !ctx.isAfterSunset && now < pt.fajr;
  const solarPhase = ctx.solarPhase || ((ctx.isAfterSunset || isPreFajr) ? "night" : "day");
  const resolveNightBounds = () => {
    if (ctx.nightStart && ctx.nightEnd) {
      return { start: ctx.nightStart, end: ctx.nightEnd };
    }
    if (isPreFajr) {
      const prevSunset = ctx.prevSunset || (
        typeof getBaseTimes === "function"
          ? getBaseTimes(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0)).pt.sunset
          : addMins(pt.sunset, -1440)
      );
      return { start: prevSunset, end: pt.fajr };
    }
    return { start: eveStart, end: nextFajr };
  };
  const resolveWindowSpec = (spec) => {
    const sOff = Number.isInteger(spec.start_offset_mins) ? spec.start_offset_mins : 0;
    const eOff = Number.isInteger(spec.end_offset_mins) ? spec.end_offset_mins : 0;
    if (spec.start_anchor === "sunset" && spec.end_anchor === "next_fajr") {
      const nb = resolveNightBounds();
      return { start: addMins(nb.start, sOff), end: addMins(nb.end, eOff) };
    }
    const wLateNight = (spec.start_anchor === "midnight" || spec.start_anchor === "last_third" || spec.start_anchor === "maghrib") && spec.end_anchor === "next_fajr";
    let s = addMins(resolveAnchorTime(spec.start_anchor, ctx, false, wLateNight), sOff);
    let e = addMins(resolveAnchorTime(spec.end_anchor, ctx, true, wLateNight), eOff);
    if (spec.start_anchor === "maghrib" && spec.end_anchor === "next_fajr" && isPreFajr) {
      s = addMins(pt.maghrib, -1440 + sOff);
      e = addMins(pt.fajr, eOff);
    }
    return { start: s, end: e >= s ? e : addMins(s, 30) };
  };
  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
    const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const baseStart = new Date(pt.sunrise.getTime() + hrIdx * hourStepMs);
    const baseEnd = new Date(baseStart.getTime() + hourStepMs);
    return { start: addMins(baseStart, startOff), end: addMins(baseEnd, endOff) };
  }
  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const resolved = resolvePrayerTriggerWindow(ew, ctx);
    if (resolved) return resolved;
  }
  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    const hasPhaseTagged = ew.windows.some(w => w && (w.phase === "night" || w.phase === "day"));
    const targetPhase = isMatchedAsEve ? "night" : solarPhase;
    const pool = hasPhaseTagged
      ? ew.windows.filter(w => w && w.phase === targetPhase)
      : ew.windows;
    const effectivePool = pool.length > 0 ? pool : ew.windows;
    const candidates = [];
    for (let i = 0; i < effectivePool.length; i++) {
      const w = effectivePool[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      candidates.push(resolveWindowSpec(w));
    }
    if (candidates.length > 0) {
      for (let i = 0; i < candidates.length; i++) {
        if (now >= candidates[i].start && now <= candidates[i].end) return candidates[i];
      }
      for (let i = 0; i < candidates.length; i++) {
        if (now < candidates[i].start) return candidates[i];
      }
      return candidates[candidates.length - 1];
    }
  }
  const isEveWindow = isMatchedAsEve || ew.is_eve === true;
  const isSaharWindow = ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr";
  if (!isSaharWindow && (isEveWindow || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"))) {
    const applyOffsets = Boolean(ew.is_eve || ew.phase === "night" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"));
    const startOff = applyOffsets && Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = applyOffsets && Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const nb = resolveNightBounds();
    return { start: addMins(nb.start, startOff), end: addMins(nb.end, endOff) };
  }
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
  if (!isMatchedAsEve && ew.include_eve === true && ew.start_anchor === "sunset" && ew.end_anchor === "sunset") {
    const dayStart = addMins(pt.sunrise, startOff);
    const dayEnd = addMins(pt.sunset, endOff);
    return { start: dayStart, end: dayEnd >= dayStart ? dayEnd : addMins(dayStart, 30) };
  }
  if ((ew.start_anchor === "sunset" || ew.start_anchor === "maghrib") && ew.end_anchor === "next_fajr" && !ctx.isAfterSunset && now < pt.fajr) {
    const prevStart = addMins(ew.start_anchor === "sunset" ? eveStart : pt.maghrib, -1440 + startOff);
    const preFajrEnd = addMins(pt.fajr, endOff);
    return { start: prevStart, end: preFajrEnd >= prevStart ? preFajrEnd : addMins(prevStart, 30) };
  }
  const lateNightMode = (ew.start_anchor === "midnight" || ew.start_anchor === "last_third") && ew.end_anchor === "next_fajr";
  const start = addMins(resolveAnchorTime(ew.start_anchor, ctx, false, lateNightMode, isEveWindow), startOff);
  const end = addMins(resolveAnchorTime(ew.end_anchor, ctx, true, lateNightMode, isEveWindow), endOff);
  return { start, end: end >= start ? end : addMins(start, 30) };
}

function normArSafe(s) {
  return WorshipSchedule.normArSafe(s);
}

function hasArWord(text, stem) {
  return WorshipSchedule.hasArWord(text, stem);
}

function matchWorshipSlot(normText, allowSahar) {
  if (!normText) return null;
  // Evening / sunset
  if (
    hasArWord(normText, "مساء") ||
    hasArWord(normText, "غروب") ||
    normText.includes("اصفرار الشمس")
  ) {
    return "sunset";
  }
  // Pre-dawn / sahar (only when explicitly permitted)
  if (
    allowSahar &&
    (hasArWord(normText, "سحر") || hasArWord(normText, "اسحار"))
  ) {
    return "sahar";
  }
  // Night / witr / layl
  if (
    hasArWord(normText, "وتر") ||
    normText.includes("صلاه الليل") ||
    normText.includes("جوف الليل") ||
    normText.includes("منتصف الليل") ||
    normText.includes("نصف الليل") ||
    normText.includes("اخر الليل") ||
    hasArWord(normText, "تهجد") ||
    hasArWord(normText, "ليل")
  ) {
    return "layl";
  }
  // Morning / Fajr / Ahd
  if (
    hasArWord(normText, "عهد") ||
    hasArWord(normText, "صباح") ||
    hasArWord(normText, "فجر") ||
    hasArWord(normText, "صبح") ||
    normText.includes("بين الطلوعين") ||
    normText.includes("قبل طلوع الشمس")
  ) {
    return "fajr";
  }
  // Asr / afternoon
  if (hasArWord(normText, "عصر")) {
    return "asr";
  }
  // Dhuhr / noon
  if (hasArWord(normText, "ظهر") || hasArWord(normText, "زوال")) {
    return "dhuhr";
  }
  // Maghrib
  if (hasArWord(normText, "مغرب") || hasArWord(normText, "غفيله")) {
    return "maghrib";
  }
  // Isha / bedtime
  if (
    hasArWord(normText, "عشاء") ||
    hasArWord(normText, "وتيره") ||
    normText.includes("عند النوم") ||
    normText.includes("قبل النوم") ||
    hasArWord(normText, "نوم")
  ) {
    return "isha";
  }
  // Sunrise / Duha
  if (
    hasArWord(normText, "شروق") ||
    hasArWord(normText, "ضحي") ||
    normText.includes("طلوع الشمس")
  ) {
    return "sunrise";
  }
  return null;
}

function classifyWorshipItem(it) {
  const titleNorm = normArSafe(it && it.title);
  const mainNorm = normArSafe(it && it.main);
  const typeNorm = normArSafe(it && it.type);
  const isTalisman = typeNorm === "احراز وعوذات";
  const isAntiSihr =
    titleNorm.includes("بطلان السحر") ||
    titleNorm.includes("ابطال السحر") ||
    titleNorm.includes("لابطال السحر");

  if (isAntiSihr) {
    return {
      mode: "excluded",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  }

  const allowSahar = !isTalisman && !isAntiSihr;
  // Evaluate title rules before chapter (it.main) rules
  const anchor = matchWorshipSlot(titleNorm, allowSahar) || matchWorshipSlot(mainNorm, allowSahar);
  if (!anchor) {
    return {
      mode: "anytime",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  }

  return {
    mode: "timed",
    anchor,
    heroEligible: !isTalisman && !isAntiSihr,
    isTalisman,
    isAntiSihr
  };
}

function resolveClassifiedWindow(anchor, ctx, isMatchedAsEve = false) {
  return WorshipSchedule.resolveClassifiedWindow(anchor, ctx, isMatchedAsEve);
}

function classifyNocturnalPractice(it) {
  return WorshipSchedule.classifyNocturnalPractice(it);
}

function partitionNocturnalItems(items) {
  return WorshipSchedule.partitionNocturnalItems(items);
}

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false) {
  return WorshipSchedule.resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve);
}

function buildWorshipStations(now = new Date()) {
  const cacheKey = getWorshipCacheKey(now);
  if (worshipCache.key === cacheKey && worshipCache.stations) {
    return worshipCache.stations;
  }
  const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah, isAfterSunset, isPreFajr } = getCachedBaseTimes(now);
  const eveningPt = baseTimes.pt;
  const eveningSunnah = baseTimes.sunnah;
  const dayTimes = isAfterSunset && nextBaseTimes
    ? nextBaseTimes
    : baseTimes;
  const dayPt = dayTimes.pt;
  const nextFajr = isAfterSunset
    ? dayPt.fajr
    : (baseTimes.nextFajr || (nextBaseTimes ? nextBaseTimes.pt.fajr : getBaseTimes(shiftCalendarDateLocal(now, 1)).pt.fajr));
  const prevSunset = isPreFajr
    ? (baseTimes.prevSunset || (prevBaseTimes ? prevBaseTimes.pt.sunset : getBaseTimes(shiftCalendarDateLocal(now, -1)).pt.sunset))
    : null;
  const ongoingNight = isPreFajr
    ? (ongoingSunnah || baseTimes.ongoingNight || baseTimes.prevSunnah || (prevSunset ? computeAstronomicalNight(prevSunset, dayPt.fajr) : null))
    : (baseTimes.ongoingNight || baseTimes.prevSunnah || (prevBaseTimes ? prevBaseTimes.sunnah : null));
  const prevSunnah = ongoingNight;
  const asrStart = state.showAsrFadila ? dayPt.asr : dayPt.dhuhr;
  const ishaStart = state.showIshaOpt ? eveningPt.isha : eveningPt.maghrib;
  const endOfNight = eveningSunnah.middleOfTheNight;
  const base = WorshipSchedule.buildCoreWorshipStations({
    dayPt,
    eveningPt,
    eveningSunnah,
    ongoingSunnah: ongoingNight,
    ongoingNight,
    prevSunnah,
    prevSunset,
    nextFajr,
    now,
    isAfterSunset,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });

  const schedulePt = isAfterSunset ? {
    fajr: dayPt.fajr,
    sunrise: dayPt.sunrise,
    dhuhr: dayPt.dhuhr,
    asr: dayPt.asr,
    sunset: dayPt.sunset,
    maghrib: eveningPt.maghrib,
    isha: eveningPt.isha
  } : eveningPt;
  const dayCtxTimes = {
    pt: eveningPt,
    prevPt: prevBaseTimes ? prevBaseTimes.pt : (prevSunset ? { sunset: prevSunset } : null),
    nextPt: nextBaseTimes ? nextBaseTimes.pt : { fajr: nextFajr }
  };
  const dayCtx = typeof getIslamicDayContext === "function"
    ? getIslamicDayContext(now, dayCtxTimes)
    : WorshipSchedule.resolveIslamicDayContext({ now, ...dayCtxTimes });
  const islamicDow = dayCtx.islamicDow;
  const solarPhase = dayCtx.solarPhase;
  const isNocturnal = solarPhase === "night";
  const daySpanMs = Math.max(3600000, schedulePt.sunset - schedulePt.sunrise);
  const hourStepMs = daySpanMs / 12;
  const timingCtx = {
    pt: schedulePt,
    eveningSunset: eveningPt.sunset,
    sunnah: eveningSunnah,
    ongoingSunnah: ongoingNight,
    ongoingNight,
    prevSunnah,
    asrStart,
    ishaStart,
    dhuhrEnd: schedulePt.sunset,
    maghribEnd: endOfNight,
    endOfNight,
    nextFajr,
    eveSunset: eveningPt.sunset,
    prevSunset,
    nightStart: dayCtx.nightStart,
    nightEnd: dayCtx.nightEnd,
    solarPhase,
    islamicDow,
    sunsetRolled: dayCtx.sunsetRolled,
    now,
    hourStepMs,
    isAfterSunset
  };

  const coreIdSet = new Set(base.map(s => s.id));
  const groupedMafatih = new Map();
  const mafatihTimed = [];
  const mafatihUntimed = [];
  const seenMafatihIds = new Set();
  const ewAnchorToStationAnchor = {
    fajr: "fajr",
    sunrise: "sunrise",
    dhuhr: "dhuhr",
    asr: "asr",
    sunset: "sunset",
    maghrib: "maghrib",
    isha: "isha",
    midnight: "layl",
    last_third: "sahar",
    day_hour: "day_hour"
  };

  // Routes daily, weekly, and matched annual/monthly practices (via O(1) hijri_day_buckets.json
  // when loaded, or runtime occasion adapter fallback when in inline mode).
  const pushMafatihEntry = (it, matchedAsEve, isWeeklyMatch, isOccasionMatch = false) => {
    const ew = it.execution_window;
    const classified = classifyWorshipItem(it);
    if (it.schedule_mode === "excluded" || classified.mode === "excluded") return;

    const explicitMode = (it.schedule_mode === "timed" || it.schedule_mode === "anytime")
      ? it.schedule_mode
      : null;
    let effectiveMode = explicitMode || classified.mode;
    let effectiveAnchor = explicitMode
      ? (it.schedule_anchor || classified.anchor || null)
      : classified.anchor;

    if (isOccasionMatch) {
      const hasPrayerTriggers = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0);
      const isGenericFullDay = Boolean(ew && ew.start_anchor === "sunrise" && ew.end_anchor === "sunset" && !hasPrayerTriggers);
      if (matchedAsEve) {
        effectiveMode = "timed";
        effectiveAnchor = (ew && ew.start_anchor === "last_third") ? "sahar" : "layl";
      } else if (hasPrayerTriggers) {
        effectiveMode = "timed";
        effectiveAnchor = effectiveAnchor || (ew && ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) || "dhuhr";
      } else if (!explicitMode && ew && ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) {
        const isGenericAllDaySpan = ew.start_anchor === "sunrise" && ew.end_anchor === "sunset" && it.type !== "صلوات ركعتية";
        if (!isGenericAllDaySpan) {
          effectiveMode = "timed";
          effectiveAnchor = ewAnchorToStationAnchor[ew.start_anchor];
        }
      }
    } else if (matchedAsEve && explicitMode !== "anytime" && ew && ew.start_anchor && ew.end_anchor) {
      effectiveMode = "timed";
      effectiveAnchor = ew.start_anchor === "last_third" ? "sahar" : "layl";
    }

    const blockedSahar = (classified.isTalisman || classified.isAntiSihr) && effectiveAnchor === "sahar";
    if (effectiveMode !== "timed" || blockedSahar) {
      mafatihUntimed.push({
        id: "m-" + it.id,
        name: it.title,
        kind: it.type,
        category: "deed",
        isCore: false,
        parentStationId: "anytime_daily",
        isWeekly: isWeeklyMatch,
        isOccasion: isOccasionMatch,
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      return;
    }

    const useEwWindow = Boolean(
      ew && (explicitMode === "timed" || matchedAsEve || (isOccasionMatch && ew.start_anchor))
    );
    const resolvedWindow = useEwWindow
      ? resolveExecutionWindow(ew, timingCtx, matchedAsEve)
      : (resolveClassifiedWindow(effectiveAnchor, timingCtx, matchedAsEve) || (ew ? resolveExecutionWindow(ew, timingCtx, matchedAsEve) : null));

    if (!resolvedWindow) {
      mafatihUntimed.push({
        id: "m-" + it.id,
        name: it.title,
        kind: it.type,
        category: "deed",
        isCore: false,
        parentStationId: "anytime_daily",
        isWeekly: isWeeklyMatch,
        isOccasion: isOccasionMatch,
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      return;
    }

    const isSaharEve = Boolean(ew && ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr");
    let parentStationId = isSaharEve
      ? "sahar"
      : resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, state.showShuruq, matchedAsEve);
    if (parentStationId !== "anytime_daily" && !coreIdSet.has(parentStationId)) {
      parentStationId = "anytime_daily";
    }

    const timedEntry = {
      id: "m-" + it.id,
      name: it.title,
      kind: it.type,
      category: "deed",
      isCore: false,
      parentStationId,
      isWeekly: isWeeklyMatch,
      isOccasion: isOccasionMatch,
      scheduleMode: "timed",
      scheduleAnchor: effectiveAnchor,
      heroEligible: !classified.isTalisman && !classified.isAntiSihr && it.hero_eligible !== false && classified.heroEligible !== false,
      untimed: false,
      time: resolvedWindow.start,
      endTime: resolvedWindow.end,
      rawItem: it
    };
    mafatihTimed.push(timedEntry);
    if (parentStationId === "anytime_daily") {
      mafatihUntimed.push(timedEntry);
    } else {
      if (!groupedMafatih.has(parentStationId)) groupedMafatih.set(parentStationId, []);
      groupedMafatih.get(parentStationId).push(timedEntry);
    }
  };

  let activeOccHijri = state && state.hijri && state.hijri.year ? state.hijri : null;
  if (!activeOccHijri && typeof getIslamicDayContext === "function") {
    activeOccHijri = getIslamicDayContext(now).hijriDate || null;
  }
  if (activeOccHijri && isAfterSunset && typeof addHijriDays === "function") {
    const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
    const rolledHijri = typeof computeAutoHijriDate === "function"
      ? addHijriDays(computeAutoHijriDate(now, 1), offset)
      : null;
    const alreadyRolledOver = Boolean(
      rolledHijri &&
      activeOccHijri.year === rolledHijri.year &&
      activeOccHijri.month === rolledHijri.month &&
      activeOccHijri.day === rolledHijri.day
    );
    if (!alreadyRolledOver) {
      activeOccHijri = addHijriDays(activeOccHijri, 1);
    }
  }
  const activeMLen = activeOccHijri && typeof monthLen === "function"
    ? monthLen(activeOccHijri.year, activeOccHijri.month)
    : 30;
  const useBuckets = Boolean(
    state.hijriDayBuckets &&
    typeof WorshipSchedule !== "undefined" &&
    typeof WorshipSchedule.lookupDayBucketIds === "function"
  );

  if (useBuckets) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const dailySource = (Array.isArray(state.dailyItems) && state.dailyItems.length > 0 && state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dailyItems
      : state.data.filter(item => {
        const itemEw = item && item.execution_window;
        return itemEw ? itemEw.recurrence === "daily" : (item && item.temporal === "يومي / أوقات اليوم");
      });
    for (let i = 0; i < dailySource.length; i++) {
      const it = dailySource[i];
      if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) continue;
      seenMafatihIds.add(it.id);
      pushMafatihEntry(it, false, false, false);
    }
    const { eveIds, dayIds } = WorshipSchedule.lookupDayBucketIds(
      state.hijriDayBuckets,
      activeOccHijri ? activeOccHijri.month : null,
      activeOccHijri ? activeOccHijri.day : null,
      activeMLen,
      islamicDow,
      now.getMonth() + 1,
      now.getDate(),
      { mode: "prayer_times", eveDow: islamicDow }
    );
    const activeIds = isNocturnal ? eveIds : dayIds;
    for (let i = 0; i < activeIds.length; i++) {
      const id = activeIds[i];
      if (seenMafatihIds.has(id)) continue;
      const it = byId.get(id);
      if (!isPublishablePractice(it)) continue;
      seenMafatihIds.add(id);
      const itemEw = it.execution_window;
      const isWeeklyMatch = Boolean((itemEw && itemEw.recurrence === "weekly") || it.temporal === "أسبوعي / أيام الأسبوع");
      pushMafatihEntry(it, isNocturnal, isWeeklyMatch, !isWeeklyMatch);
    }
  } else {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (!isPublishablePractice(it)) continue;
      const ew = it.execution_window;

      let include = false;
      let matchedAsEve = false;
      let isWeeklyMatch = false;
      if (ew) {
        if (ew.recurrence === "daily") {
          include = true;
        } else if (ew.recurrence === "weekly" && Array.isArray(ew.weekdays)) {
          const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
          if (ew.weekdays.includes(islamicDow)) {
            if (isNocturnal && (ewPhase === "night" || ewPhase === "both")) {
              include = true;
              matchedAsEve = true;
              isWeeklyMatch = true;
            } else if (!isNocturnal && (ewPhase === "day" || ewPhase === "both")) {
              include = true;
              isWeeklyMatch = true;
            }
          }
        }
      } else if (it.temporal === "يومي / أوقات اليوم") {
        include = true;
      } else if (it.temporal === "أسبوعي / أيام الأسبوع") {
        const titleMainNorm = `${normArSafe(it.title)} ${normArSafe(it.main)}`;
        const islamicDayName = normArSafe(DOW_NAMES[islamicDow]);
        const isEveOnlyTitle = titleMainNorm.includes(`ليله ${islamicDayName}`) && !titleMainNorm.includes(`يوم ${islamicDayName}`);
        if (isNocturnal) {
          if (
            titleMainNorm.includes(`ليله ${islamicDayName}`) ||
            (titleMainNorm.includes("ليله") && titleMainNorm.includes(islamicDayName))
          ) {
            include = true;
            matchedAsEve = true;
            isWeeklyMatch = true;
          }
        } else if (titleMainNorm.includes(islamicDayName) && !isEveOnlyTitle) {
          include = true;
          isWeeklyMatch = true;
        }
      }
      if (!include) continue;
      seenMafatihIds.add(it.id);
      pushMafatihEntry(it, matchedAsEve, isWeeklyMatch, false);
    }

    // Runtime occasion adapter fallback: surface annual and monthly Hijri occasions when hijri_day_buckets.json is not loaded
    if (activeOccHijri && typeof matchDayItems === "function") {
      const queryOccasionMatches = (h) => {
        if (!h || !h.year || !h.month || !h.day) return [];
        const mLen = typeof monthLen === "function" ? monthLen(h.year, h.month) : 30;
        const targetGreg = typeof hijriToGregorian === "function"
          ? hijriToGregorian(h.year, h.month, h.day, now)
          : now;
        const dow = targetGreg.getDay();
        const gMonth = targetGreg.getMonth() + 1;
        const gDay = targetGreg.getDate();
        const schedMap = state.calendarSchedule !== undefined ? state.calendarSchedule : null;
        return matchDayItems(state.data, h.year, h.month, h.day, mLen, dow, gMonth, gDay, schedMap)
          .filter(it => {
            if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) return false;
            const ew = it.execution_window;
            if (ew && (ew.recurrence === "daily" || ew.recurrence === "weekly")) return false;
            if (!ew && (it.temporal === "يومي / أوقات اليوم" || it.temporal === "أسبوعي / أيام الأسبوع")) return false;
            return true;
          });
      };

      if (isNocturnal) {
        const occMatches = queryOccasionMatches(activeOccHijri);
        for (let i = 0; i < occMatches.length; i++) {
          const it = occMatches[i];
          const noc = classifyNocturnalPractice(it);
          if (!noc.isEveEligible) continue;
          seenMafatihIds.add(it.id);
          const isSaharAnchor = Boolean(it.execution_window && it.execution_window.start_anchor === "last_third");
          pushMafatihEntry(it, !isSaharAnchor, false, true);
        }
        for (let i = 0; i < occMatches.length; i++) {
          const it = occMatches[i];
          if (seenMafatihIds.has(it.id)) continue;
          const noc = classifyNocturnalPractice(it);
          if (noc.isEveOnly) continue;
          seenMafatihIds.add(it.id);
          pushMafatihEntry(it, false, false, true);
        }
      } else {
        const dayMatches = queryOccasionMatches(activeOccHijri);
        for (let i = 0; i < dayMatches.length; i++) {
          const it = dayMatches[i];
          const noc = classifyNocturnalPractice(it);
          if (noc.isEveOnly) continue;
          seenMafatihIds.add(it.id);
          pushMafatihEntry(it, false, false, true);
        }
      }
    }
  }

  for (const deeds of groupedMafatih.values()) {
    deeds.sort((a, b) => b.time - a.time);
  }

  const stations = [...base, ...mafatihTimed, ...mafatihUntimed];
  worshipCache.key = cacheKey;
  worshipCache.stations = stations;
  worshipCache.coreStations = base;
  const activeMidnightSunnah = (isPreFajr && ongoingNight && now <= ongoingNight.middleOfTheNight)
    ? ongoingNight
    : null;
  worshipCache.alertSpecials = WorshipSchedule.buildAlertSpecialStations(dayPt, eveningSunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  worshipCache.groupedMafatih = groupedMafatih;
  worshipCache.anytimeDeeds = mafatihUntimed;
  return stations;
}

function getGroupedWorshipSchedule(now = new Date()) {
  buildWorshipStations(now);
  return {
    stations: worshipCache.stations || [],
    coreStations: worshipCache.coreStations || [],
    groupedMafatih: worshipCache.groupedMafatih || new Map(),
    anytimeDeeds: worshipCache.anytimeDeeds || []
  };
}

/* Persistent Hero Clock & In-Place Worship Rendering */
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

function mountHeroClock(heroWrap) {
  heroWrap.innerHTML = `
    <div class="hero-clock">
      <div class="hero-meta-row">
        <button type="button" class="loc-pill sl" id="locationPillBtn" aria-haspopup="dialog" aria-controls="modalRoot">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-location_on"/></svg>
          <span class="loc-pill-text" id="locationPillText"></span>
          <svg class="ms s16 loc-pill-chev" aria-hidden="true"><use href="#ic-keyboard_arrow_down"/></svg>
        </button>
        <button type="button" class="hero-method-pill sl" id="heroMethodBtn" aria-haspopup="dialog" aria-controls="modalRoot" aria-label="طريقة حساب أوقات الصلاة">
          <svg class="ms s14" aria-hidden="true"><use href="#ic-tune"/></svg>
          <span class="hero-method-text" id="heroMethodText"></span>
        </button>
      </div>
      <button type="button" class="hc-top sl" id="bigClockCard">
        <div>
          <div class="hc-label"><svg class="ms s16" aria-hidden="true" id="bigClockIcon"><use href="#ic-auto_awesome"/></svg><span id="bigClockLabel"></span></div>
          <div class="hc-name" id="bigClockName"></div>
        </div>
        <div class="hc-cd" id="bigClockCd"></div>
      </button>
      <button type="button" class="mini-clock sl" id="miniClockBtn">
        <span class="mc-l"><svg class="ms s16" aria-hidden="true" id="miniClockIcon"><use href="#ic-mosque"/></svg><span id="miniClockText"></span></span>
        <span class="mc-cd" id="miniClockCd"></span>
      </button>
    </div>
  `;
  const locPill = $("#locationPillBtn", heroWrap);
  const heroMethodBtn = $("#heroMethodBtn", heroWrap);
  const bigCard = $("#bigClockCard", heroWrap);
  const miniBtn = $("#miniClockBtn", heroWrap);
  const stickyMainBtn = $("#stickyClockMainBtn");

  const openHeroEntry = (entry, triggerEl) => {
    if (!entry || !entry.item) return;
    if (entry.item.rawItem) {
      openItemModal(entry.item.rawItem, { dateObj: state.hijri, triggerEl });
    } else {
      openStationModal(entry.item, { dateObj: state.hijri, triggerEl });
    }
  };

  locPill.onclick = () => openLocationCalcHub(locPill, "location");
  heroMethodBtn.onclick = () => openLocationCalcHub(heroMethodBtn, "calc");
  bigCard.onclick = () => openHeroEntry(worshipRenderState.big, bigCard);
  miniBtn.onclick = () => openHeroEntry(worshipRenderState.small, miniBtn);
  if (stickyMainBtn) {
    stickyMainBtn.onclick = () => openHeroEntry(worshipRenderState.big, stickyMainBtn);
  }

  worshipRenderState.heroRefs = {
    locPill,
    locPillText: $("#locationPillText", heroWrap),
    heroMethodBtn,
    heroMethodText: $("#heroMethodText", heroWrap),
    bigCard,
    miniBtn,
    bigIcon: $("#bigClockIcon", heroWrap),
    bigLabel: $("#bigClockLabel", heroWrap),
    bigName: $("#bigClockName", heroWrap),
    bigCd: $("#bigClockCd", heroWrap),
    smallIcon: $("#miniClockIcon", heroWrap),
    smallText: $("#miniClockText", heroWrap),
    smallCd: $("#miniClockCd", heroWrap),
    stickyMainBtn,
    stickyIcon: $("#stickyClockIcon"),
    stickyLabel: $("#stickyClockLabel"),
    stickyName: $("#stickyClockName"),
    stickyCd: $("#stickyClockCd")
  };
  worshipRenderState.bigKey = null;
  worshipRenderState.smallKey = null;
  syncLocationUI();
  if (typeof syncCalcMethodSummary === "function") syncCalcMethodSummary();
  if (typeof initStickyClockObserver === "function") initStickyClockObserver();
}

const stickyClockState = {
  initialized: false,
  heroOutOfView: false,
  observer: null,
  resizeObserver: null,
  mq: null
};

function syncAppBarHeight() {
  const appBar = $("#appBar");
  if (!appBar || typeof document === "undefined" || !document.documentElement) return 56;
  const h = Math.max(48, Math.round(appBar.getBoundingClientRect().height || appBar.offsetHeight || 56));
  document.documentElement.style.setProperty("--app-bar-h", `${h}px`);
  return h;
}

function syncStickyClockVisibility() {
  const bar = $("#stickyClockBar");
  if (!bar) return;
  const isCompactViewport = stickyClockState.mq ? stickyClockState.mq.matches : (typeof window !== "undefined" ? window.innerWidth < 1024 : true);
  const shouldShow = Boolean(isCompactViewport && stickyClockState.heroOutOfView);
  bar.classList.toggle("is-visible", shouldShow);
  bar.setAttribute("aria-hidden", shouldShow ? "false" : "true");
  if ("inert" in bar) bar.inert = !shouldShow;
  else if (shouldShow) bar.removeAttribute("inert");
  else bar.setAttribute("inert", "");
  const btn = $("#stickyClockMainBtn", bar);
  if (btn) btn.tabIndex = shouldShow ? 0 : -1;
}

function initStickyClockObserver() {
  const bar = $("#stickyClockBar");
  const heroWrap = $("#heroClockWrap");
  if (!bar || !heroWrap) return;

  const appBarH = syncAppBarHeight();

  if (stickyClockState.observer) {
    stickyClockState.observer.disconnect();
    stickyClockState.observer = null;
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function" && !stickyClockState.mq) {
    stickyClockState.mq = window.matchMedia("(max-width: 1023px)");
    const onMqChange = () => syncStickyClockVisibility();
    if (typeof stickyClockState.mq.addEventListener === "function") {
      stickyClockState.mq.addEventListener("change", onMqChange);
    } else if (typeof stickyClockState.mq.addListener === "function") {
      stickyClockState.mq.addListener(onMqChange);
    }
  }

  if (!stickyClockState.initialized && typeof window !== "undefined") {
    stickyClockState.initialized = true;
    const onResize = () => {
      syncAppBarHeight();
      syncStickyClockVisibility();
    };
    window.addEventListener("resize", onResize, { passive: true });
    const appBar = $("#appBar");
    if (appBar && typeof ResizeObserver === "function") {
      stickyClockState.resizeObserver = new ResizeObserver(() => {
        syncAppBarHeight();
      });
      stickyClockState.resizeObserver.observe(appBar);
    }
  }

  if (typeof IntersectionObserver === "function") {
    stickyClockState.observer = new IntersectionObserver(
      entries => {
        const entry = entries && entries[0];
        if (!entry) return;
        const barHeight = syncAppBarHeight();
        stickyClockState.heroOutOfView = !entry.isIntersecting && entry.boundingClientRect.bottom <= barHeight + 4;
        syncStickyClockVisibility();
      },
      {
        root: null,
        rootMargin: `-${appBarH}px 0px 0px 0px`,
        threshold: 0
      }
    );
    stickyClockState.observer.observe(heroWrap);
  }
  syncStickyClockVisibility();
}

function renderTimerFilterBar() {
  const bar = $("#timerFilterBar");
  if (!bar) return;
  const f = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function"
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  state.timerFilters = f;

  if (!bar._chipRefs) {
    bar.innerHTML = "";
    const refs = {};
    TIMER_FILTER_DEFS.forEach(def => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "timer-filter-chip sl";
      btn.dataset.filterKey = def.key;
      const checkSpan = document.createElement("span");
      checkSpan.className = "timer-filter-check";
      checkSpan.setAttribute("aria-hidden", "true");
      checkSpan.innerHTML = ic("check", "s14");
      checkSpan.hidden = true;
      const labelSpan = document.createElement("span");
      labelSpan.className = "timer-filter-label";
      labelSpan.textContent = def.label;
      const lockSpan = document.createElement("span");
      lockSpan.className = "timer-filter-lock";
      lockSpan.setAttribute("aria-hidden", "true");
      lockSpan.innerHTML = ic("lock", "s14");
      lockSpan.hidden = true;
      btn.appendChild(checkSpan);
      btn.appendChild(labelSpan);
      btn.appendChild(lockSpan);
      btn.onclick = () => handleTimerFilterToggle(def.key);
      bar.appendChild(btn);
      refs[def.key] = { btn, checkSpan, lockSpan, def };
    });
    bar._chipRefs = refs;
  }

  TIMER_FILTER_DEFS.forEach(def => {
    const entry = bar._chipRefs[def.key];
    if (!entry) return;
    const isEnabled = def.key === "obligatory" ? true : Boolean(f[def.key]);
    const isLocked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
      ? WorshipSchedule.isTimerFilterLocked(f, def.key)
      : (def.key === "obligatory" || (def.key === "nightPrayer" && f.nawafil));
    entry.btn.setAttribute("aria-pressed", String(isEnabled));
    entry.btn.classList.toggle("is-active", isEnabled);
    entry.btn.classList.toggle("is-locked", isLocked);
    if (entry.checkSpan) entry.checkSpan.hidden = !(isEnabled && !isLocked);
    entry.lockSpan.hidden = !isLocked;
    if (isLocked) {
      entry.btn.setAttribute("aria-disabled", "true");
      const lockMsg = def.key === "obligatory"
        ? `${def.label} — مفعّلة دائماً ولا يمكن تعطيلها`
        : `${def.label} — مقفلة بالتفعيل تلقائياً أثناء تفعيل النوافل`;
      entry.btn.setAttribute("aria-label", lockMsg);
      entry.btn.title = lockMsg;
    } else {
      entry.btn.removeAttribute("aria-disabled");
      entry.btn.setAttribute("aria-label", def.label);
      entry.btn.title = def.label;
    }
  });
}

function handleTimerFilterToggle(key) {
  const prev = state.timerFilters;
  const isLocked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
    ? WorshipSchedule.isTimerFilterLocked(prev, key)
    : (key === "obligatory" || (key === "nightPrayer" && prev && prev.nawafil));
  if (isLocked) {
    const msg = key === "obligatory"
      ? "الأعمال الفريضة مفعّلة دائماً ولا يمكن تعطيلها"
      : "صلاة الليل مقفلة بالتفعيل أثناء تفعيل النوافل";
    announceStatus(msg);
    return;
  }
  const next = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.toggleTimerFilterState === "function"
    ? WorshipSchedule.toggleTimerFilterState(prev, key)
    : prev;
  state.timerFilters = next;
  saveTimerFilters(next);
  renderTimerFilterBar();
  const now = new Date();
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }
  renderTimerFilterBar();

  const filteredHeroStations = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function" && state.timerFilters)
    ? WorshipSchedule.filterWorshipSchedule(stations, null, [], state.timerFilters).coreStations
    : stations;

  let nextDeed = null, firstDeed = null;
  let nextPrayer = null, firstPrayer = null;
  const nowMs = now.getTime();
  const scanStations = list => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s.isCore || s.rawItem || s.untimed || s.scheduleMode === "anytime" || s.scheduleMode === "excluded" || s.heroEligible === false || !s.time) continue;
      const t = s.time.getTime();
      if (s.category === "deed") {
        if (!firstDeed) firstDeed = s;
        if (t > nowMs && (!nextDeed || t < nextDeed.time.getTime())) nextDeed = s;
      } else if (s.category === "prayer") {
        if (!firstPrayer) firstPrayer = s;
        if (t > nowMs && (!nextPrayer || t < nextPrayer.time.getTime())) nextPrayer = s;
      }
    }
  };
  scanStations(filteredHeroStations);
  if (!nextDeed && !firstDeed) scanStations(stations);
  nextDeed = nextDeed || firstDeed;
  nextPrayer = nextPrayer || firstPrayer;
  if (!nextDeed || !nextPrayer) return;

  const deedDiff = nextDeed.time > now ? (nextDeed.time - now) : (nextDeed.time - now + 86400000);
  const prayerDiff = nextPrayer.time > now ? (nextPrayer.time - now) : (nextPrayer.time - now + 86400000);

  const pair = [
    { label: "العمل القادم", item: nextDeed, diff: deedDiff, icon: "auto_awesome" },
    { label: "الصلاة القادمة", item: nextPrayer, diff: prayerDiff, icon: "mosque" }
  ].sort((a, b) => a.diff - b.diff);

  const big = pair[0];
  const small = pair[1];
  worshipRenderState.big = big;
  worshipRenderState.small = small;

  const refs = worshipRenderState.heroRefs;
  const bigKey = `${big.item.id}|${big.label}|${big.icon}|${big.item.name}`;
  if (worshipRenderState.bigKey !== bigKey) {
    setSvgIcon(refs.bigIcon, big.icon);
    refs.bigLabel.textContent = big.label;
    refs.bigName.textContent = big.item.name;
    if (refs.stickyIcon) setSvgIcon(refs.stickyIcon, big.icon);
    if (refs.stickyLabel) refs.stickyLabel.textContent = big.label;
    if (refs.stickyName) refs.stickyName.textContent = big.item.name;
    worshipRenderState.bigKey = bigKey;
  }

  const smallKey = `${small.item.id}|${small.label}|${small.icon}|${small.item.name}`;
  if (worshipRenderState.smallKey !== smallKey) {
    setSvgIcon(refs.smallIcon, small.icon);
    refs.smallText.textContent = `${small.label}: ${small.item.name}`;
    worshipRenderState.smallKey = smallKey;
  }

  const bigCdText = fmtCountdown(big.diff);
  if (refs.bigCd.firstChild && refs.bigCd.firstChild.nodeType === 3) {
    if (refs.bigCd.firstChild.nodeValue !== bigCdText) refs.bigCd.firstChild.nodeValue = bigCdText;
  } else if (refs.bigCd.textContent !== bigCdText) {
    refs.bigCd.textContent = bigCdText;
  }
  if (refs.stickyCd) {
    if (refs.stickyCd.firstChild && refs.stickyCd.firstChild.nodeType === 3) {
      if (refs.stickyCd.firstChild.nodeValue !== bigCdText) refs.stickyCd.firstChild.nodeValue = bigCdText;
    } else if (refs.stickyCd.textContent !== bigCdText) {
      refs.stickyCd.textContent = bigCdText;
    }
  }
  const smallCdText = fmtCountdown(small.diff);
  if (refs.smallCd.firstChild && refs.smallCd.firstChild.nodeType === 3) {
    if (refs.smallCd.firstChild.nodeValue !== smallCdText) refs.smallCd.firstChild.nodeValue = smallCdText;
  } else if (refs.smallCd.textContent !== smallCdText) {
    refs.smallCd.textContent = smallCdText;
  }
}

function getStationTotalSteps(st) {
  if (st.rawItem) return getItemAccordionCount(st.rawItem);
  return getAccordionItems(st.steps || [], { includeWudu: shouldIncludeWuduForStation(st) }).length;
}

function renderDailySummary(stations, now = new Date()) {
  const bar = $("#dailySummaryBar");
  if (!bar) return;
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const total = stations.length;
  let completed = 0;
  let prayersDone = 0;
  let prayersTotal = 0;
  stations.forEach(st => {
    const isDone = getItemProgress(dateKey, st.id).done;
    if (isDone) completed++;
    if (st.category === "prayer") {
      prayersTotal++;
      if (isDone) prayersDone++;
    }
  });
  const pct = total ? Math.round((completed / total) * 100) : 0;
  bar.innerHTML = `
    <span class="ds-title">${ic("task_alt", "s16")}<span>${prayersDone}/${prayersTotal} فرائض</span></span>
    <div class="ds-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${completed}" aria-label="نسبة إنجاز أعمال اليوم">
      <div class="ds-fill" style="width:${pct}%"></div>
    </div>
    <span class="ds-count">${completed}/${total} (${pct}%)</span>
  `;
}

function partitionStations(now, stations) {
  return WorshipSchedule.partitionStations(now, stations);
}

function reconcileChildOrder(parent, desiredChildren) {
  for (let i = 0; i < desiredChildren.length; i++) {
    const child = desiredChildren[i];
    const current = parent.children[i] || null;
    if (current !== child) {
      if (typeof parent.moveBefore === "function" && child.isConnected && parent.isConnected) {
        try {
          parent.moveBefore(child, current);
          continue;
        } catch {}
      }
      parent.insertBefore(child, current);
    }
  }
  while (parent.children.length > desiredChildren.length) {
    parent.lastElementChild.remove();
  }
}

function formatDeedDrawerMeta(deed) {
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(label);
  else if (deed.isWeekly) parts.push("عمل أسبوعي");
  return parts.join(" • ");
}

function syncWorshipCardWrap(existingWrap, st, mode, dateKey, attachedDeeds = []) {
  const totalSteps = getStationTotalSteps(st);
  const prog = getItemProgress(dateKey, st.id);
  const isActive = mode === "active";
  const isEnded = mode === "ended";
  const showTime = mode !== "anytime" && Boolean(st.time);
  const timeStr = showTime ? fmtTime(st.time) : "";
  const footHtml = `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, st.id, totalSteps, prog)}`;
  const chkIconName = prog.done ? "check_circle-fill" : "radio_button_unchecked";
  const chkAriaLabel = getCompletionAriaLabel(st.name, prog.done);

  let wrap = existingWrap;
  if (!wrap || !wrap._refs) {
    wrap = document.createElement("div");
    wrap.dataset.stationId = st.id;
    wrap.dataset.itemId = st.id;
    wrap.className = "w-card-wrap";

    const mainRow = document.createElement("div");
    mainRow.className = "w-card-main";

    const card = document.createElement("button");
    card.type = "button";
    card.dataset.stationId = st.id;
    card.dataset.itemId = st.id;
    card.className = "w-card sl";

    const topEl = document.createElement("div");
    topEl.className = "w-card-top";
    const textCol = document.createElement("div");
    textCol.style.minWidth = "0";
    const nameEl = document.createElement("div");
    nameEl.className = "w-name";
    const kindEl = document.createElement("div");
    kindEl.className = "w-kind";
    textCol.appendChild(nameEl);
    textCol.appendChild(kindEl);
    topEl.appendChild(textCol);

    const footEl = document.createElement("div");
    footEl.className = "card-prog-foot";

    card.appendChild(topEl);
    card.appendChild(footEl);
    card.onclick = () => {
      const meta = wrap._meta;
      if (!meta || !meta.st) return;
      if (meta.st.rawItem) openItemModal(meta.st.rawItem, { dateObj: state.hijri, triggerEl: card });
      else openStationModal(meta.st, { dateObj: state.hijri, triggerEl: card });
    };

    const chkBtn = document.createElement("button");
    chkBtn.type = "button";
    chkBtn.className = "card-check-btn sl";
    chkBtn.dataset.itemId = st.id;
    chkBtn.innerHTML = ic(chkIconName, "s20");
    chkBtn.onclick = e => {
      if (e) e.stopPropagation();
      const meta = wrap._meta;
      if (!meta || !meta.st) return;
      const res = toggleItemCompleteAll(meta.dateKey, meta.st.id, meta.totalSteps);
      syncProgressViews(meta.dateKey);
      const msg = res.done ? `تم إتمام «${meta.st.name}»` : `تم إلغاء إتمام «${meta.st.name}»`;
      toast(msg);
      announceStatus(msg);
    };

    mainRow.appendChild(card);
    mainRow.appendChild(chkBtn);
    wrap.appendChild(mainRow);
    wrap._refs = {
      mainRow,
      card,
      topEl,
      nameEl,
      kindEl,
      timeBadgeEl: null,
      timeTextNode: null,
      footEl,
      chkBtn,
      chkIcon: $(".ms", chkBtn),
      drawerToggleBtn: null,
      drawerCountEl: null,
      drawerPanelEl: null,
      drawerListEl: null,
      drawerSig: null
    };
  }

  wrap._meta = { st, dateKey, totalSteps, attachedDeeds };
  const refs = wrap._refs;

  wrap.classList.toggle("active-now", isActive);
  wrap.classList.toggle("ended-fixed", isEnded);
  wrap.classList.toggle("is-done", prog.done);

  refs.card.classList.toggle("active-now", isActive);
  refs.card.classList.toggle("ended-fixed", isEnded);
  refs.card.classList.toggle("is-done", prog.done);
  refs.card.dataset.totalSteps = String(totalSteps);

  if (refs.nameEl.textContent !== st.name) refs.nameEl.textContent = st.name;
  const kindStr = st.kind || "";
  if (refs.kindEl.textContent !== kindStr) refs.kindEl.textContent = kindStr;

  if (showTime) {
    if (!refs.timeBadgeEl) {
      const badge = document.createElement("span");
      badge.className = "w-time-badge";
      badge.innerHTML = ic("schedule", "s16");
      const textNode = document.createTextNode(timeStr);
      badge.appendChild(textNode);
      refs.topEl.appendChild(badge);
      refs.timeBadgeEl = badge;
      refs.timeTextNode = textNode;
    } else if (refs.timeTextNode && refs.timeTextNode.nodeValue !== timeStr) {
      refs.timeTextNode.nodeValue = timeStr;
    }
  } else if (refs.timeBadgeEl) {
    refs.timeBadgeEl.remove();
    refs.timeBadgeEl = null;
    refs.timeTextNode = null;
  }

  if (refs.footEl.innerHTML !== footHtml) refs.footEl.innerHTML = footHtml;

  const pressedStr = String(prog.done);
  if (refs.chkBtn.getAttribute("aria-pressed") !== pressedStr) {
    refs.chkBtn.setAttribute("aria-pressed", pressedStr);
  }
  if (refs.chkBtn.getAttribute("aria-label") !== chkAriaLabel) {
    refs.chkBtn.setAttribute("aria-label", chkAriaLabel);
  }
  if (refs.chkIcon) setSvgIcon(refs.chkIcon, chkIconName);

  // Contextual Mafatih deed drawer for this core station
  if (attachedDeeds.length > 0) {
    const panelId = `drawer-${st.id}`;
    if (!refs.drawerToggleBtn) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "w-drawer-toggle sl";
      toggleBtn.dataset.drawerStation = st.id;
      toggleBtn.setAttribute("aria-controls", panelId);
      toggleBtn.innerHTML = `
        <span class="w-drawer-toggle-main">
          ${ic("menu_book", "s16")}
          <span class="w-drawer-toggle-label">أعمال مفاتيح</span>
          <span class="w-drawer-count"></span>
        </span>
        ${ic("keyboard_arrow_down", "s18 w-drawer-chev")}
      `;
      toggleBtn.onclick = e => {
        if (e) e.stopPropagation();
        const isOpen = worshipRenderState.openDrawers.has(st.id);
        if (isOpen) worshipRenderState.openDrawers.delete(st.id);
        else worshipRenderState.openDrawers.add(st.id);
        const nowOpen = !isOpen;
        toggleBtn.setAttribute("aria-expanded", String(nowOpen));
        wrap.classList.toggle("drawer-open", nowOpen);
        if (refs.drawerPanelEl) refs.drawerPanelEl.hidden = !nowOpen;
      };

      const panel = document.createElement("div");
      panel.className = "w-drawer-panel";
      panel.id = panelId;
      panel.hidden = true;
      const list = document.createElement("div");
      list.className = "w-drawer-list";
      list.setAttribute("role", "list");
      panel.appendChild(list);

      wrap.appendChild(toggleBtn);
      wrap.appendChild(panel);
      refs.drawerToggleBtn = toggleBtn;
      refs.drawerCountEl = $(".w-drawer-count", toggleBtn);
      refs.drawerPanelEl = panel;
      refs.drawerListEl = list;
    }

    const isOpen = worshipRenderState.openDrawers.has(st.id);
    const expandedStr = String(isOpen);
    if (refs.drawerToggleBtn.getAttribute("aria-expanded") !== expandedStr) {
      refs.drawerToggleBtn.setAttribute("aria-expanded", expandedStr);
    }
    wrap.classList.toggle("drawer-open", isOpen);
    if (refs.drawerPanelEl.hidden !== !isOpen) {
      refs.drawerPanelEl.hidden = !isOpen;
    }
    const countStr = String(attachedDeeds.length);
    if (refs.drawerCountEl.textContent !== countStr) {
      refs.drawerCountEl.textContent = countStr;
    }
    const toggleAriaLabel = buildAccessibleButtonLabel(
      ["أعمال مفاتيح", countStr],
      st && st.name ? `لوقت ${st.name}` : ""
    );
    if (refs.drawerToggleBtn.getAttribute("aria-label") !== toggleAriaLabel) {
      refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel);
    }

    const drawerSig = attachedDeeds.map(d => d.id).join(",");
    if (refs.drawerSig !== drawerSig) {
      refs.drawerListEl.innerHTML = "";
      attachedDeeds.forEach(deed => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "w-drawer-item sl";
        btn.setAttribute("role", "listitem");
        btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
        const body = document.createElement("span");
        body.className = "w-drawer-item-body";
        const titleEl = document.createElement("span");
        titleEl.className = "w-drawer-item-title";
        titleEl.textContent = deed.name || "";
        const metaEl = document.createElement("span");
        metaEl.className = "w-drawer-item-meta";
        metaEl.textContent = formatDeedDrawerMeta(deed);
        body.appendChild(titleEl);
        body.appendChild(metaEl);
        btn.appendChild(body);
        btn.insertAdjacentHTML("beforeend", ic("chevron_left", "s18 w-drawer-item-chev"));
        btn.onclick = e => {
          if (e) e.stopPropagation();
          if (deed.rawItem) openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: btn });
        };
        refs.drawerListEl.appendChild(btn);
      });
      refs.drawerSig = drawerSig;
    }
  } else if (refs.drawerToggleBtn) {
    refs.drawerToggleBtn.remove();
    if (refs.drawerPanelEl) refs.drawerPanelEl.remove();
    refs.drawerToggleBtn = null;
    refs.drawerCountEl = null;
    refs.drawerPanelEl = null;
    refs.drawerListEl = null;
    refs.drawerSig = null;
    wrap.classList.remove("drawer-open");
  }

  return wrap;
}

function syncAnytimeShelf(existingShelf, anytimeDeeds) {
  let shelf = existingShelf;
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال يومية وأسبوعية في أي وقت");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl";
    toggleBtn.id = "anytimeShelfToggle";
    toggleBtn.setAttribute("aria-controls", "anytimeShelfPanel");
    toggleBtn.innerHTML = `
      <span class="anytime-shelf-toggle-main">
        ${ic("auto_awesome", "s20")}
        <span style="min-width:0">
          <div class="anytime-shelf-title">أعمال يومية وأسبوعية (في أي وقت)</div>
          <div class="anytime-shelf-sub">أدعية عامة وزيارات اليوم بدون أوقات محددة</div>
        </span>
      </span>
      <span class="anytime-shelf-right">
        <span class="anytime-shelf-badge" id="anytimeShelfCount"></span>
        ${ic("keyboard_arrow_down", "s20 anytime-shelf-chev")}
      </span>
    `;

    const panel = document.createElement("div");
    panel.className = "anytime-shelf-panel";
    panel.id = "anytimeShelfPanel";
    panel.hidden = true;

    const grid = document.createElement("div");
    grid.className = "anytime-shelf-grid";
    panel.appendChild(grid);

    toggleBtn.onclick = () => {
      worshipRenderState.anytimeShelfOpen = !worshipRenderState.anytimeShelfOpen;
      toggleBtn.setAttribute("aria-expanded", String(worshipRenderState.anytimeShelfOpen));
      panel.hidden = !worshipRenderState.anytimeShelfOpen;
    };

    shelf.appendChild(toggleBtn);
    shelf.appendChild(panel);
    shelf._refs = {
      toggleBtn,
      countEl: $("#anytimeShelfCount", toggleBtn),
      panel,
      grid,
      deedSig: null
    };
  }

  const refs = shelf._refs;
  const isOpen = Boolean(worshipRenderState.anytimeShelfOpen);
  if (refs.toggleBtn.getAttribute("aria-expanded") !== String(isOpen)) {
    refs.toggleBtn.setAttribute("aria-expanded", String(isOpen));
  }
  if (refs.panel.hidden !== !isOpen) {
    refs.panel.hidden = !isOpen;
  }
  const badgeText = `${anytimeDeeds.length} عملاً`;
  if (refs.countEl.textContent !== badgeText) {
    refs.countEl.textContent = badgeText;
  }

  const deedSig = anytimeDeeds.map(d => d.id).join(",");
  if (refs.deedSig !== deedSig) {
    refs.grid.innerHTML = "";
    anytimeDeeds.forEach(deed => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shelf-deed-btn sl";
      btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
      const titleEl = document.createElement("span");
      titleEl.className = "shelf-deed-title";
      titleEl.textContent = deed.name || "";
      const metaEl = document.createElement("span");
      metaEl.className = "shelf-deed-meta";
      const pillEl = document.createElement("span");
      pillEl.className = "shelf-deed-pill";
      pillEl.textContent = deed.isWeekly ? "أسبوعي" : "يومي";
      metaEl.appendChild(pillEl);
      if (deed.kind) {
        const kindEl = document.createElement("span");
        kindEl.textContent = deed.kind;
        metaEl.appendChild(kindEl);
      }
      btn.appendChild(titleEl);
      btn.appendChild(metaEl);
      btn.onclick = () => {
        if (deed.rawItem) openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: btn });
      };
      refs.grid.appendChild(btn);
    });
    refs.deedSig = deedSig;
  }

  return shelf;
}

function renderWorshipSections(now, stations) {
  const rawCoreStations = worshipCache.coreStations || stations.filter(s => s.isCore);
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));

  const filters = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function")
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  const filtered = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function")
    ? WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters)
    : { coreStations: rawCoreStations, groupedMafatih: rawGroupedMafatih, anytimeDeeds: rawAnytimeDeeds };

  const coreStations = filtered.coreStations;
  const groupedMafatih = filtered.groupedMafatih;
  const anytimeDeeds = filtered.anytimeDeeds;

  const { activeNow, upcoming, endedFixed } = partitionStations(now, coreStations);
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const container = $("#worshipSections");
  if (!container) return;
  const filterSig = filters
    ? `${filters.nightPrayer ? 1 : 0}${filters.nawafil ? 1 : 0}${filters.taqibat ? 1 : 0}${filters.adhkar ? 1 : 0}`
    : "1111";
  const groupSig = list => list.map(st => `${st.id}@${st.time ? fmtTime(st.time) : "anytime"}|${st.name}|${(groupedMafatih.get(st.id) || []).length}`).join(",");
  const anytimeSig = anytimeDeeds.map(d => d.id).join(",");
  const nextSignature = `${dateKey}|f:${filterSig}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${anytimeSig}`;

  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0) {
    return;
  }

  const activeEl = document.activeElement;
  const focusInsideSections = Boolean(activeEl && container.contains(activeEl));

  renderDailySummary(coreStations, now);

  const existingWraps = new Map();
  container.querySelectorAll(".w-card-wrap[data-station-id]").forEach(el => {
    const id = el.dataset.stationId;
    if (!existingWraps.has(id)) {
      existingWraps.set(id, el);
    } else {
      el.remove();
    }
  });

  const existingPrayerGroups = new Map();
  container.querySelectorAll(".prayer-group[data-prayer-group]").forEach(el => {
    const id = el.dataset.prayerGroup;
    if (!existingPrayerGroups.has(id)) {
      existingPrayerGroups.set(id, el);
    } else {
      el.remove();
    }
  });

  const existingHeads = new Map();
  const existingGrids = new Map();
  let existingShelf = null;
  for (let i = 0; i < container.children.length; i++) {
    const ch = container.children[i];
    if (ch.classList.contains("sec-title") && ch.dataset && ch.dataset.sectionHead) {
      existingHeads.set(ch.dataset.sectionHead, ch);
    } else if (ch.classList.contains("two-col-grid") && ch.dataset && ch.dataset.sectionMode) {
      existingGrids.set(ch.dataset.sectionMode, ch);
    } else if (ch.classList.contains("anytime-shelf")) {
      existingShelf = ch;
    }
  }

  const groups = [
    { title: "النشطة الآن", icon: "play_circle", items: activeNow, mode: "active" },
    { title: "الأوقات القادمة", icon: "upcoming", items: upcoming, mode: "upcoming" },
    { title: "المنتهية اليوم", icon: "history", items: endedFixed, mode: "ended" }
  ];

  const desiredTopLevel = [];
  const activeGroupEntries = [];

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g.items.length) continue;

    let head = existingHeads.get(g.mode);
    if (!head) {
      head = document.createElement("div");
      head.className = "sec-title";
      head.dataset.sectionHead = g.mode;
      head.innerHTML = `${ic(g.icon, "s18")}${g.title}`;
    }

    let grid = existingGrids.get(g.mode);
    if (!grid) {
      grid = document.createElement("div");
      grid.className = "two-col-grid";
      grid.dataset.sectionMode = g.mode;
    }

    desiredTopLevel.push(head, grid);
    activeGroupEntries.push({ g, grid });
  }

  if (anytimeDeeds.length > 0) {
    const shelf = syncAnytimeShelf(existingShelf, anytimeDeeds);
    desiredTopLevel.push(shelf);
  }

  // Ensure headings, grids, and shelf are connected in canonical order before moving cards
  reconcileChildOrder(container, desiredTopLevel);

  const createDivider = () => {
    const hr = document.createElement("hr");
    hr.className = "worship-group-divider";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  };

  for (let i = 0; i < activeGroupEntries.length; i++) {
    const { g, grid } = activeGroupEntries[i];
    const blocks = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.groupSectionStations === "function")
      ? WorshipSchedule.groupSectionStations(g.items)
      : [{ type: "standalone", items: g.items }];

    const desiredGridChildren = [];
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[b];
      if (b > 0) {
        desiredGridChildren.push(createDivider());
      }
      if (block.type === "prayer-group") {
        const prayerSt = block.prayer;
        let groupEl = existingPrayerGroups.get(prayerSt.id);
        if (groupEl) {
          existingPrayerGroups.delete(prayerSt.id);
        } else {
          groupEl = document.createElement("div");
          groupEl.className = "prayer-group";
          groupEl.dataset.prayerGroup = prayerSt.id;
        }
        groupEl.dataset.sectionMode = g.mode;

        const existingPrayerWrap = existingWraps.get(prayerSt.id) || null;
        if (existingPrayerWrap) existingWraps.delete(prayerSt.id);
        const prayerAttached = groupedMafatih.get(prayerSt.id) || [];
        const prayerWrap = syncWorshipCardWrap(existingPrayerWrap, prayerSt, g.mode, dateKey, prayerAttached);
        prayerWrap.classList.add("is-obligatory-prayer");

        const desiredGroupChildren = [prayerWrap];
        if (block.associated && block.associated.length > 0) {
          let actsGrid = groupEl.querySelector(":scope > .prayer-group-acts");
          if (!actsGrid) {
            actsGrid = document.createElement("div");
            actsGrid.className = "prayer-group-acts";
          }
          const assocWraps = block.associated.map(assocSt => {
            const existingAssoc = existingWraps.get(assocSt.id) || null;
            if (existingAssoc) existingWraps.delete(assocSt.id);
            const assocAttached = groupedMafatih.get(assocSt.id) || [];
            const assocWrap = syncWorshipCardWrap(existingAssoc, assocSt, g.mode, dateKey, assocAttached);
            assocWrap.classList.remove("is-obligatory-prayer");
            return assocWrap;
          });
          reconcileChildOrder(actsGrid, assocWraps);
          desiredGroupChildren.push(actsGrid);
        }
        reconcileChildOrder(groupEl, desiredGroupChildren);
        desiredGridChildren.push(groupEl);
      } else {
        for (let k = 0; k < block.items.length; k++) {
          const st = block.items[k];
          const existing = existingWraps.get(st.id) || null;
          if (existing) existingWraps.delete(st.id);
          const attachedDeeds = groupedMafatih.get(st.id) || [];
          const wrap = syncWorshipCardWrap(existing, st, g.mode, dateKey, attachedDeeds);
          wrap.classList.remove("is-obligatory-prayer");
          desiredGridChildren.push(wrap);
        }
      }
    }
    reconcileChildOrder(grid, desiredGridChildren);
  }

  // Remove any stale wraps and prayer groups no longer present
  existingWraps.forEach(el => el.remove());
  existingPrayerGroups.forEach(el => el.remove());

  worshipRenderState.sectionsSignature = nextSignature;

  if (focusInsideSections) {
    if (activeEl && container.contains(activeEl)) {
      if (document.activeElement !== activeEl) {
        activeEl.focus({ preventScroll: true });
      }
    } else {
      const fallbackCard = container.querySelector(".w-card");
      if (fallbackCard) fallbackCard.focus({ preventScroll: true });
    }
  }
}

function refreshWorshipProgressUI() {
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey();
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  if (coreStations.length) {
    renderDailySummary(coreStations);
  }
  const stationMap = new Map(state.stations.map(s => [s.id, s]));
  $$("#worshipSections .w-card-wrap[data-item-id]").forEach(wrap => {
    const itemId = wrap.dataset.itemId;
    const st = stationMap.get(itemId);
    const card = $(".w-card", wrap);
    const chkBtn = $(".card-check-btn", wrap);
    const totalSteps = st ? getStationTotalSteps(st) : parseInt(card?.dataset.totalSteps || "0", 10);
    if (card) card.dataset.totalSteps = String(totalSteps);
    const prog = getItemProgress(dateKey, itemId);
    wrap.classList.toggle("is-done", prog.done);
    if (card) {
      card.classList.toggle("is-done", prog.done);
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const isEnded = wrap.classList.contains("ended-fixed");
        foot.innerHTML = `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)}`;
      }
    }
    if (chkBtn) {
      chkBtn.setAttribute("aria-pressed", String(prog.done));
      chkBtn.setAttribute("aria-label", getCompletionAriaLabel(st ? st.name : "", prog.done));
      setSvgIcon($(".ms", chkBtn), prog.done ? "check_circle-fill" : "radio_button_unchecked");
    }
  });
}

function loadFiredAlerts(todayKey) {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const prefix = `${todayKey}-`;
      Object.keys(raw).forEach(k => {
        if (k.startsWith(prefix) && raw[k]) out[k] = true;
      });
    }
  } catch {}
  return out;
}

function saveFiredAlerts(firedMap, todayKey) {
  const pruned = {};
  const prefix = `${todayKey}-`;
  Object.keys(firedMap || {}).forEach(k => {
    if (k.startsWith(prefix) && firedMap[k]) pruned[k] = true;
  });
  try {
    localStorage.setItem(FIRED_ALERTS_KEY, JSON.stringify(pruned));
  } catch {}
}

function showPrayerNotification(title, options) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if ("serviceWorker" in navigator && typeof navigator.serviceWorker.getRegistration === "function") {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (reg && reg.active && typeof reg.showNotification === "function") {
        return reg.showNotification(title, options);
      }
      new Notification(title, options);
    }).catch(() => {
      try { new Notification(title, options); } catch {}
    });
    return;
  }
  try { new Notification(title, options); } catch {}
}

const MAX_STATION_TIMEOUT_MS = 2147483647;
const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;
let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let lastSwScheduleSig = null;
let alertAudioCtx = null;

function getEffectiveAlertPrefs(override) {
  const src = override || (typeof state !== "undefined" && state ? state.alertPrefs : null);
  if (typeof normalizeAlertPrefs === "function") return normalizeAlertPrefs(src);
  const raw = src && typeof src === "object" && !Array.isArray(src) ? src : {};
  const validModes = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);
  const soundMode = validModes.has(raw.soundMode) ? raw.soundMode : "soft";
  const rawPreMins = Number(raw.preAlertMinutes);
  const preAlertMinutes = [0, 5, 10, 15].includes(rawPreMins) ? rawPreMins : 0;
  return {
    fajr: typeof raw.fajr === "boolean" ? raw.fajr : true,
    shuruq: typeof raw.shuruq === "boolean" ? raw.shuruq : true,
    dhuhr: typeof raw.dhuhr === "boolean" ? raw.dhuhr : true,
    asr: typeof raw.asr === "boolean" ? raw.asr : true,
    maghrib: typeof raw.maghrib === "boolean" ? raw.maghrib : true,
    isha: typeof raw.isha === "boolean" ? raw.isha : true,
    imsak: typeof raw.imsak === "boolean" ? raw.imsak : false,
    midnight: typeof raw.midnight === "boolean" ? raw.midnight : false,
    extraStations: typeof raw.extraStations === "boolean" ? raw.extraStations : false,
    preAlertMinutes,
    soundMode
  };
}

const EXTRA_ALERT_STATION_IDS = new Set([
  "fajr", "nafila_fajr", "bayn", "morning_deeds", "nafila_dhuhr", "nafila_asr",
  "ghuroob", "nafila_maghrib", "ghufayla", "watira", "layl", "sahar"
]);

function getStationAlertPrefKey(stationId) {
  if (stationId === "subh") return "fajr";
  if (stationId === "shuruq") return "shuruq";
  if (stationId === "dhuhr") return "dhuhr";
  if (stationId === "asr") return "asr";
  if (stationId === "maghrib") return "maghrib";
  if (stationId === "isha") return "isha";
  if (stationId === "imsak") return "imsak";
  if (stationId === "midnight") return "midnight";
  if (EXTRA_ALERT_STATION_IDS.has(stationId)) return "extraStations";
  return null;
}

function getAlertSpecialStations(now) {
  if (typeof worshipCache !== "undefined" && worshipCache && worshipCache.alertSpecials) {
    return worshipCache.alertSpecials;
  }
  if (typeof getCachedBaseTimes === "function") {
    const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah, isAfterSunset, isPreFajr } = getCachedBaseTimes(now);
    const dayPt = isAfterSunset && nextBaseTimes ? nextBaseTimes.pt : baseTimes.pt;
    const eveningSunnah = baseTimes.sunnah;
    const resolvedOngoing = ongoingSunnah || baseTimes.prevSunnah || (prevBaseTimes ? prevBaseTimes.sunnah : null);
    const activeMidnightSunnah = (isPreFajr && resolvedOngoing && now <= resolvedOngoing.middleOfTheNight)
      ? resolvedOngoing
      : null;
    return WorshipSchedule.buildAlertSpecialStations(dayPt, eveningSunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  }
  return {};
}

function buildAlertStations(now, stations, alertPrefsOverride) {
  const prefs = getEffectiveAlertPrefs(alertPrefsOverride);
  const byId = new Map();
  (stations || []).forEach(st => {
    if (!st || !st.id || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (prefKey && !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });

  const specials = getAlertSpecialStations(now);
  if (prefs.shuruq && !byId.has("shuruq") && specials.shuruq && specials.shuruq.time) {
    byId.set("shuruq", specials.shuruq);
  }
  if (prefs.imsak && !byId.has("imsak") && specials.imsak && specials.imsak.time) {
    byId.set("imsak", specials.imsak);
  }
  if (prefs.midnight && !byId.has("midnight") && specials.midnight && specials.midnight.time) {
    byId.set("midnight", specials.midnight);
  }

  const baseStations = [...byId.values()];
  const result = [...baseStations];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    baseStations.forEach(st => {
      if (!st || !st.id || EXTRA_ALERT_STATION_IDS.has(st.id)) return;
      if (!st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * 60 * 1000),
        targetTime: st.time
      });
    });
  }

  return result.sort((a, b) => a.time.getTime() - b.time.getTime());
}

function getOrCreateAlertAudioContext() {
  try {
    const AudioCtx = (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext))
      || (typeof globalThis !== "undefined" && (globalThis.AudioContext || globalThis.webkitAudioContext));
    if (!AudioCtx) return null;
    if (!alertAudioCtx || alertAudioCtx.state === "closed") {
      alertAudioCtx = new AudioCtx();
    }
    return alertAudioCtx;
  } catch {
    return null;
  }
}

function unlockAlertAudio() {
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      Promise.resolve(ctx.resume()).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

function playAlertChime(modeOverride, opts = {}) {
  const prefs = getEffectiveAlertPrefs();
  const mode = modeOverride || prefs.soundMode;
  if (mode === "off") return false;
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") return false;
    if (ctx.state === "suspended") {
      if (opts && opts.fromUserGesture && typeof ctx.resume === "function") {
        Promise.resolve(ctx.resume()).catch(() => {});
      } else {
        return false;
      }
    }
    const baseTime = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
    const notes = mode === "tonal"
      ? [
          { freq: 587.33, start: 0.0, dur: 0.34, gain: 0.14, type: "triangle" },
          { freq: 622.25, start: 0.28, dur: 0.34, gain: 0.13, type: "sine" },
          { freq: 739.99, start: 0.58, dur: 0.44, gain: 0.14, type: "triangle" },
          { freq: 783.99, start: 0.96, dur: 0.42, gain: 0.13, type: "sine" },
          { freq: 587.33, start: 1.32, dur: 0.55, gain: 0.12, type: "sine" }
        ]
      : [
          { freq: 523.25, start: 0.0, dur: 0.42, gain: 0.12, type: "sine" },
          { freq: 659.25, start: 0.22, dur: 0.46, gain: 0.11, type: "sine" },
          { freq: 783.99, start: 0.46, dur: 0.62, gain: 0.10, type: "triangle" }
        ];
    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      if (osc.frequency && typeof osc.frequency.setValueAtTime === "function") {
        osc.frequency.setValueAtTime(n.freq, baseTime + n.start);
      }
      if (gain.gain && typeof gain.gain.setValueAtTime === "function") {
        gain.gain.setValueAtTime(0.0001, baseTime + n.start);
        if (typeof gain.gain.linearRampToValueAtTime === "function") {
          gain.gain.linearRampToValueAtTime(n.gain, baseTime + n.start + 0.03);
        }
        if (typeof gain.gain.exponentialRampToValueAtTime === "function") {
          gain.gain.exponentialRampToValueAtTime(0.0001, baseTime + n.start + n.dur);
        }
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(baseTime + n.start);
      osc.stop(baseTime + n.start + n.dur + 0.02);
    });
    return true;
  } catch {
    return false;
  }
}

let activeAdhanAudio = null;
let activeAdhanBlobUrl = null;
let activeAdhanClipId = null;

function resolveAdhanClipUrl(clipId) {
  const clip = typeof ADHAN_CLIPS !== "undefined" && ADHAN_CLIPS ? ADHAN_CLIPS[clipId] : null;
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

async function isAdhanClipCached(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved || typeof caches === "undefined" || typeof caches.open !== "function") return false;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    const match = await cache.match(resolved);
    return Boolean(match);
  } catch {
    return false;
  }
}

async function pruneUnusedAdhanCache(keepClipId) {
  if (typeof caches === "undefined" || typeof caches.open !== "function") return 0;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    if (!cache || typeof cache.keys !== "function" || typeof cache.delete !== "function") return 0;
    const keepUrl = keepClipId ? resolveAdhanClipUrl(keepClipId) : null;
    const keys = await cache.keys();
    let deleted = 0;
    for (const req of keys) {
      const reqUrl = typeof req === "string" ? req : (req && req.url ? req.url : "");
      if (!keepUrl || reqUrl !== keepUrl) {
        const ok = await cache.delete(req);
        if (ok) deleted++;
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}

async function cacheAdhanClip(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved || typeof caches === "undefined" || typeof caches.open !== "function") return false;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    const existing = await cache.match(resolved);
    if (existing) {
      await pruneUnusedAdhanCache(clipId);
      return true;
    }
    if (typeof fetch !== "function") return false;
    const res = await fetch(resolved);
    if (!res || !res.ok || res.status !== 200) return false;
    await cache.put(resolved, typeof res.clone === "function" ? res.clone() : res);
    await pruneUnusedAdhanCache(clipId);
    return true;
  } catch {
    return false;
  }
}

async function getCachedAdhanBlobUrl(clipId, opts = {}) {
  const allowNetwork = opts.allowNetwork !== false;
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved) return { url: null, cached: false };
  if (typeof caches !== "undefined" && typeof caches.open === "function") {
    try {
      const cache = await caches.open(ADHAN_AUDIO_CACHE);
      let res = await cache.match(resolved);
      if (!res && allowNetwork) {
        const ok = await cacheAdhanClip(clipId);
        if (ok) res = await cache.match(resolved);
      }
      if (res && typeof res.blob === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = await res.blob();
        return { url: URL.createObjectURL(blob), cached: true, isBlob: true };
      }
      if (res) {
        return { url: resolved, cached: true, isBlob: false };
      }
    } catch {}
  }
  return { url: null, cached: false };
}

function ensureAdhanBanner() {
  if (typeof $ !== "function") return null;
  let banner = $("#adhanBanner");
  if (banner || typeof document === "undefined" || !document.body) return banner;
  banner = document.createElement("div");
  banner.className = "adhan-banner";
  banner.id = "adhanBanner";
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  banner.hidden = true;
  banner.innerHTML =
    '<div class="adhan-banner-info">' +
      '<svg class="ms s18" aria-hidden="true"><use href="#ic-mosque"/></svg>' +
      '<span class="adhan-banner-text" id="adhanBannerText">الأذان</span>' +
    '</div>' +
    '<div class="adhan-banner-actions">' +
      '<button type="button" class="btn sl adhan-banner-btn" id="adhanBannerPlayBtn" hidden><svg class="ms s16" aria-hidden="true"><use href="#ic-play_circle"/></svg><span>تشغيل</span></button>' +
      '<button type="button" class="btn tonal sl adhan-banner-btn" id="adhanStopBtn"><svg class="ms s16" aria-hidden="true"><use href="#ic-notifications_off"/></svg><span>إيقاف</span></button>' +
      '<button type="button" class="icon-btn sl adhan-banner-close" id="adhanBannerCloseBtn" aria-label="إغلاق شريط الأذان"><svg class="ms s16" aria-hidden="true"><use href="#ic-close"/></svg></button>' +
    '</div>';
  document.body.appendChild(banner);
  const stopBtn = $("#adhanStopBtn");
  if (stopBtn) stopBtn.onclick = () => stopAdhanPlayback();
  const closeBtn = $("#adhanBannerCloseBtn");
  if (closeBtn) closeBtn.onclick = () => stopAdhanPlayback();
  const playBtn = $("#adhanBannerPlayBtn");
  if (playBtn) {
    playBtn.onclick = () => {
      const clipId = playBtn.dataset.clipId || getEffectiveAlertPrefs().soundMode;
      const label = playBtn.dataset.stationName || "";
      playAdhanClip(clipId, { fromUserGesture: true, stationName: label });
    };
  }
  return banner;
}

function showAdhanBanner(text, opts = {}) {
  const banner = ensureAdhanBanner();
  if (!banner || typeof $ !== "function") return;
  const textEl = $("#adhanBannerText");
  const playBtn = $("#adhanBannerPlayBtn");
  const stopBtn = $("#adhanStopBtn");
  if (textEl) textEl.textContent = text || "الأذان";
  if (playBtn) {
    playBtn.hidden = !opts.needsGesture;
    if (opts.clipId) playBtn.dataset.clipId = opts.clipId;
    if (opts.stationName) playBtn.dataset.stationName = opts.stationName;
  }
  if (stopBtn) stopBtn.hidden = Boolean(opts.needsGesture);
  banner.hidden = false;
}

function hideAdhanBanner() {
  if (typeof $ !== "function") return;
  const banner = $("#adhanBanner");
  if (banner) banner.hidden = true;
}

function stopAdhanPlayback() {
  try {
    if (activeAdhanAudio) {
      if (typeof activeAdhanAudio.pause === "function") activeAdhanAudio.pause();
      try { activeAdhanAudio.currentTime = 0; } catch {}
      activeAdhanAudio.onended = null;
      activeAdhanAudio.onerror = null;
      activeAdhanAudio = null;
    }
    if (activeAdhanBlobUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(activeAdhanBlobUrl);
    }
  } catch {}
  activeAdhanBlobUrl = null;
  activeAdhanClipId = null;
  hideAdhanBanner();
}

async function playAdhanClip(clipIdOverride, opts = {}) {
  const prefs = getEffectiveAlertPrefs();
  const clipId = clipIdOverride || prefs.soundMode;
  if (!isAdhanClipMode(clipId)) return { played: false, cached: false, reason: "invalid" };
  const clip = ADHAN_CLIPS[clipId];
  const label = opts.stationName ? `الأذان — ${opts.stationName}` : clip.label;

  stopAdhanPlayback();

  const allowNetwork = opts.allowNetwork !== false;
  const { url, cached, isBlob } = await getCachedAdhanBlobUrl(clipId, { allowNetwork });
  if (!url) {
    hideAdhanBanner();
    return { played: false, cached: false, reason: "unavailable" };
  }

  const AudioCtor = (typeof window !== "undefined" && window.Audio) || (typeof globalThis !== "undefined" && globalThis.Audio);
  if (typeof AudioCtor !== "function") {
    if (isBlob && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
    return { played: false, cached, reason: "no-audio-api" };
  }

  try {
    const audio = new AudioCtor(url);
    activeAdhanAudio = audio;
    activeAdhanBlobUrl = isBlob ? url : null;
    activeAdhanClipId = clipId;
    audio.onended = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    audio.onerror = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    showAdhanBanner(label, { needsGesture: false, clipId, stationName: opts.stationName || clip.label });
    const playResult = typeof audio.play === "function" ? audio.play() : null;
    await Promise.resolve(playResult);
    return { played: true, cached };
  } catch {
    showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, clipId, stationName: opts.stationName || clip.label });
    return { played: false, cached, reason: "autoplay-blocked" };
  }
}

const ADHAN_STATION_LABELS = Object.freeze({
  subh: "صلاة الصبح",
  shuruq: "صلاة الشروق",
  dhuhr: "صلاة الظهر",
  asr: "صلاة العصر",
  maghrib: "صلاة المغرب",
  isha: "صلاة العشاء",
  imsak: "الإمساك",
  midnight: "منتصف الليل الشرعي"
});

async function handlePlayAdhanTrigger(prayerId, stationNameOverride) {
  const prefs = getEffectiveAlertPrefs();
  if (prefs.soundMode === "off") return { played: false, reason: "muted" };
  const stationName = stationNameOverride || ADHAN_STATION_LABELS[prayerId] || "";
  if (isAdhanClipMode(prefs.soundMode)) {
    return playAdhanClip(prefs.soundMode, { fromUserGesture: true, stationId: prayerId, stationName });
  }
  const played = playAlertChime(prefs.soundMode, { fromUserGesture: true });
  return { played, reason: played ? "chime" : "blocked" };
}

function buildSwSchedulePayload(now, stations) {
  const dayKey = now.toDateString();
  const timezone = (typeof state !== "undefined" && state.location && state.location.tz) ? state.location.tz : "";
  const prefs = getEffectiveAlertPrefs();
  const alertStations = buildAlertStations(now, stations);
  const items = [];
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    if (st.isPreAlert) {
      const targetFmt = fmtTime(st.targetTime || st.time);
      items.push({
        id: st.id,
        baseStationId: st.baseStationId || st.id,
        isPreAlert: true,
        preAlertMinutes: st.preAlertMinutes,
        name: st.name,
        title: `مفاتيح الجنان — تذكير قبل ${st.name}`,
        body: `بعد ${st.preAlertMinutes} دقائق يحين وقت ${st.name} (${targetFmt})`,
        timeMs: st.time.getTime(),
        formattedTime: targetFmt,
        tag: `${dayKey}-${st.id}`
      });
    } else {
      items.push({
        id: st.id,
        name: st.name,
        timeMs: st.time.getTime(),
        formattedTime: fmtTime(st.time),
        tag: `${dayKey}-${st.id}`
      });
    }
  });
  return {
    dayKey,
    timezone,
    preAlertMinutes: prefs.preAlertMinutes,
    catchupMs: ALERT_CATCHUP_MS,
    updatedAt: now.getTime(),
    stations: items
  };
}

function notifyServiceWorkerAlertFired(tag, dayKey) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const msg = { type: "MARK_PRAYER_FIRED", tag, dayKey };
  try {
    if (navigator.serviceWorker.controller && typeof navigator.serviceWorker.controller.postMessage === "function") {
      navigator.serviceWorker.controller.postMessage(msg);
      return;
    }
    if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(reg => {
        if (reg && reg.active && typeof reg.active.postMessage === "function") {
          reg.active.postMessage(msg);
        }
      }).catch(() => {});
    }
  } catch {}
}

function syncScheduleToServiceWorker(now, stations, force = false) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (!("Notification" in window) || Notification.permission !== "granted") return null;
  const payload = buildSwSchedulePayload(now, stations);
  const sig = `${payload.dayKey}|${payload.timezone}|${payload.preAlertMinutes || 0}|${payload.stations.map(s => `${s.id}:${s.timeMs}:${s.formattedTime}:${s.name}:${s.isPreAlert ? 1 : 0}`).join(",")}`;
  if (!force && sig === lastSwScheduleSig) return payload;
  lastSwScheduleSig = sig;

  const postToReg = reg => {
    if (!reg) return;
    const target = reg.active || navigator.serviceWorker.controller;
    if (target && typeof target.postMessage === "function") {
      try { target.postMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule: payload }); } catch {}
    }
    if (reg.periodicSync && typeof reg.periodicSync.register === "function") {
      const registerPeriodic = () => {
        try {
          reg.periodicSync.register(SW_PERIODIC_SYNC_TAG, { minInterval: SW_PERIODIC_SYNC_MIN_INTERVAL_MS }).catch(() => {});
        } catch {}
      };
      if (navigator.permissions && typeof navigator.permissions.query === "function") {
        navigator.permissions.query({ name: "periodic-background-sync" }).then(status => {
          if (status && status.state === "granted") registerPeriodic();
        }).catch(() => {});
      } else {
        registerPeriodic();
      }
    }
  };

  try {
    if (navigator.serviceWorker.ready && typeof navigator.serviceWorker.ready.then === "function") {
      navigator.serviceWorker.ready.then(postToReg).catch(() => {});
    } else if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(postToReg).catch(() => {});
    }
  } catch {}
  return payload;
}

function scheduleNextStationAlert(now, stations) {
  if (!("Notification" in window) || Notification.permission !== "granted") {
    if (nextStationAlertTimer !== null) {
      clearTimeout(nextStationAlertTimer);
      nextStationAlertTimer = null;
      nextStationAlertTargetMs = null;
    }
    return null;
  }
  const nowMs = now.getTime();
  const alertStations = buildAlertStations(now, stations);
  let nextStation = null;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const t = st.time.getTime();
    if (t > nowMs && (!nextStation || t < nextStation.time.getTime())) {
      nextStation = st;
    }
  });

  if (!nextStation) {
    if (nextStationAlertTimer !== null) {
      clearTimeout(nextStationAlertTimer);
      nextStationAlertTimer = null;
      nextStationAlertTargetMs = null;
    }
    return null;
  }

  const targetMs = nextStation.time.getTime();
  const delay = Math.min(Math.max(0, targetMs - nowMs), MAX_STATION_TIMEOUT_MS);
  if (nextStationAlertTimer !== null && nextStationAlertTargetMs === targetMs) {
    return { id: nextStation.id, time: targetMs, delay };
  }
  if (nextStationAlertTimer !== null) {
    clearTimeout(nextStationAlertTimer);
  }
  nextStationAlertTargetMs = targetMs;
  nextStationAlertTimer = setTimeout(() => {
    nextStationAlertTimer = null;
    nextStationAlertTargetMs = null;
    if (typeof tickWorshipClock === "function") tickWorshipClock();
  }, delay);
  return { id: nextStation.id, time: targetMs, delay };
}

function checkStationNotifications(now, stations) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const keyPrefix = now.toDateString();
  const alertStations = typeof buildAlertStations === "function" ? buildAlertStations(now, stations) : (stations || []);
  let changed = false;
  let firedMainStation = null;
  let firedPreAlert = false;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const elapsed = now.getTime() - st.time.getTime();
    const fk = `${keyPrefix}-${st.id}`;
    if (elapsed >= 0 && elapsed <= ALERT_CATCHUP_MS && !state.firedToday[fk]) {
      state.firedToday[fk] = true;
      changed = true;
      if (st.isPreAlert) {
        firedPreAlert = true;
        const targetFmt = fmtTime(st.targetTime || st.time);
        showPrayerNotification(`مفاتيح الجنان — تذكير قبل ${st.name}`, {
          body: `بعد ${st.preAlertMinutes} دقائق يحين وقت ${st.name} (${targetFmt})`,
          icon: "./icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: "./index.html", stationId: st.id, baseStationId: st.baseStationId || st.id, stationName: st.name, isPreAlert: true }
        });
      } else {
        firedMainStation = st;
        showPrayerNotification(`مفاتيح الجنان — ${st.name}`, {
          body: `حان الآن وقت ${st.name} (${fmtTime(st.time)})`,
          icon: "./icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: `./index.html?playAdhan=${encodeURIComponent(st.id)}`, stationId: st.id, stationName: st.name, isPreAlert: false }
        });
      }
      if (typeof notifyServiceWorkerAlertFired === "function") {
        notifyServiceWorkerAlertFired(fk, keyPrefix);
      }
    }
  });
  if (changed) {
    const prefs = typeof getEffectiveAlertPrefs === "function" ? getEffectiveAlertPrefs() : null;
    const isAdhan = Boolean(prefs && typeof isAdhanClipMode === "function" && isAdhanClipMode(prefs.soundMode));
    if (firedMainStation && isAdhan && typeof playAdhanClip === "function") {
      Promise.resolve(
        playAdhanClip(prefs.soundMode, {
          fromUserGesture: false,
          stationId: firedMainStation.id,
          stationName: firedMainStation.name
        })
      ).catch(() => {});
    } else if (firedPreAlert && isAdhan && typeof playAlertChime === "function") {
      playAlertChime("soft");
    } else if (typeof playAlertChime === "function") {
      playAlertChime();
    }
    saveFiredAlerts(state.firedToday, keyPrefix);
  }
}

function renderWorshipTimes() {
  const now = new Date();
  state.stationsDayKey = getIslamicDayKey(now);
  state.stations = buildWorshipStations(now);
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
  checkStationNotifications(now, coreStations);
  scheduleNextStationAlert(now, coreStations);
  syncScheduleToServiceWorker(now, coreStations);
  if (state.renderedTabs.tracker) {
    renderTrackerChecklist(now);
  } else {
    state.dirtyTabs.tracker = true;
  }
}

function tickWorshipClock() {
  const now = new Date();
  const hijriRolled = syncHijriRollover(now);
  const dayKey = getIslamicDayKey(now);
  if (hijriRolled || !state.stations.length || state.stationsDayKey !== dayKey || worshipCache.key !== getWorshipCacheKey(now)) {
    renderWorshipTimes();
    return;
  }
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
  checkStationNotifications(now, coreStations);
  scheduleNextStationAlert(now, coreStations);
}

function syncWorshipToggleSummary() {
  const badge = $("#worshipToggleCountBadge");
  if (!badge) return;
  const activeCount = WORSHIP_TOGGLES.reduce((acc, { stateKey }) => acc + (state[stateKey] ? 1 : 0), 0);
  badge.textContent = `خيارات (${activeCount})`;
  badge.dataset.activeCount = String(activeCount);
}

WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
  const el = $(selector);
  if (!el) return;
  el.checked = state[stateKey];
  el.onchange = e => {
    state[stateKey] = e.target.checked;
    try { localStorage.setItem(storageKey, state[stateKey] ? "1" : "0"); } catch {}
    syncWorshipToggleSummary();
    renderWorshipTimes();
  };
});
syncWorshipToggleSummary();

const worshipOptionsToggleEl = $("#worshipOptionsToggle");
const worshipOptionsPanelEl = $("#worshipOptionsPanel");
if (worshipOptionsToggleEl && worshipOptionsPanelEl) {
  worshipOptionsToggleEl.onclick = () => {
    const nextOpen = worshipOptionsPanelEl.hidden;
    worshipOptionsPanelEl.hidden = !nextOpen;
    worshipOptionsToggleEl.setAttribute("aria-expanded", String(nextOpen));
  };
}

/* Prayer Calculation Settings Summary & Material 3 Dialog */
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

let activeCalcHubGuard = null;

function resetCalcHubGuard() {
  activeCalcHubGuard = null;
}

function handleCalcDirtyNavigationAttempt(target, triggerEl = null) {
  if (!state.calcDialogOpen || !activeCalcHubGuard) return false;
  if (!activeCalcHubGuard.isDirty()) return false;
  activeCalcHubGuard.showBanner(target, triggerEl);
  return true;
}

function handleCalcDirtyCloseAttempt(options = {}) {
  if (!state.calcDialogOpen || !activeCalcHubGuard) return false;
  if (activeCalcHubGuard.isBannerVisible()) {
    if (options && options.fromEscape) {
      activeCalcHubGuard.dismissBanner(true);
    } else {
      activeCalcHubGuard.focusBanner();
    }
    return true;
  }
  if (!activeCalcHubGuard.isDirty()) return false;
  activeCalcHubGuard.showBanner("close", (options && options.triggerEl) || document.activeElement);
  return true;
}

function applyCalcSettingsUpdate(nextSettings, options = {}) {
  const normalized = persistCalcSettings(nextSettings);
  state.calcSettings = normalized;

  invalidateWorshipCache();
  dayMatchCache.clear();
  debouncedRenderDayOccasions.cancel();

  let hasLegacyHijriOverride = false;
  try {
    hasLegacyHijriOverride = Boolean(localStorage.getItem(LEGACY_HIJRI_OVERRIDE_KEY));
  } catch {}
  if (!hasLegacyHijriOverride) {
    loadHijriDate();
  }

  loadProgressStore();
  syncCalcMethodSummary();
  renderWorshipTimes();
  renderCalendar();
  renderDayOccasions();
  state.renderedTabs.calendar = true;
  state.dirtyTabs.calendar = !state.dataLoaded;

  if (options.message) {
    if (options.undoSnapshot) {
      const undoSnapshot = normalizeCalcSettings(options.undoSnapshot);
      toast(options.message, {
        variant: "success",
        actionLabel: "تراجع",
        onAction: () => {
          applyCalcSettingsUpdate(undoSnapshot, {
            message: "تم التراجع عن تعديل إعدادات الحساب"
          });
          if (state.calcDialogOpen && activeCalcHubGuard && typeof activeCalcHubGuard.syncForm === "function") {
            activeCalcHubGuard.syncForm(undoSnapshot);
          }
        }
      });
    } else {
      toast(options.message);
    }
    announceStatus(options.message);
  }
  return normalized;
}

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

  activeCalcHubGuard = {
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
function normAr(s) {
  return (s || "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ىی]/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ة/g, "ه")
    .replace(/ذو القعده/g, "ذي القعده")
    .replace(/ذو الحجه/g, "ذي الحجه");
}

function normArSearch(s) {
  return normAr(s).toLowerCase().replace(/\s+/g, " ").trim();
}

function matchesAllTokens(text, tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!text.includes(tokens[i])) return false;
  }
  return true;
}

function titleMatchRank(titleNorm, tokens) {
  let hits = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (titleNorm.includes(tokens[i])) hits++;
  }
  if (hits === tokens.length) return 2;
  if (hits > 0) return 1;
  return 0;
}

let CAL_GREG_FMT;
try {
  CAL_GREG_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
} catch {
  CAL_GREG_FMT = new Intl.DateTimeFormat("ar-IQ", { day: "numeric", month: "long", year: "numeric" });
}
let CAL_GREG_MONTH_YEAR_FMT;
let CAL_GREG_MONTH_FMT;
try {
  CAL_GREG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long", year: "numeric" });
  CAL_GREG_MONTH_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long" });
} catch {
  CAL_GREG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("ar-IQ", { month: "long", year: "numeric" });
  CAL_GREG_MONTH_FMT = new Intl.DateTimeFormat("ar-IQ", { month: "long" });
}
const dayMatchCache = new Map();

function debounce(fn, ms) {
  let timer = null;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, ms);
  };
  debounced.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  return debounced;
}

const GLOBAL_SEARCH_PAGE_SIZE = 25;
const CAL_SEARCH_PAGE_SIZE = 20;

function getItemTemporalCategory(it) {
  const rec = it && it.execution_window && typeof it.execution_window.recurrence === "string"
    ? it.execution_window.recurrence.trim().toLowerCase()
    : "";
  if (rec === "daily") return "daily";
  if (rec === "weekly") return "weekly";
  if (rec === "annual" || rec === "monthly") return "annual";
  if (rec === "anytime") return "anytime";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (t.includes("يومي")) return "daily";
  if (t.includes("أسبوعي") || t.includes("اسبوعي")) return "weekly";
  if (t.includes("سنوي") || t.includes("شهري")) return "annual";
  return "anytime";
}

function getItemTemporalLabel(it) {
  const rec = it && it.execution_window && typeof it.execution_window.recurrence === "string"
    ? it.execution_window.recurrence.trim().toLowerCase()
    : "";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (rec === "monthly" || t.includes("شهري")) return "شهري";
  const cat = getItemTemporalCategory(it);
  if (cat === "daily") return "يومي";
  if (cat === "weekly") return "أسبوعي";
  if (cat === "annual") return "سنوي";
  return "مطلق";
}

function precomputeSearchFields(items) {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    it._sTitle = normArSearch(it.title);
    it._sCal = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""}`);
    it._sOther = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)}`);
    const temporalLabel = `${getItemTemporalLabel(it)} ${it.temporal || ""}`;
    it._sGlobal = normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${temporalLabel}`);
  }
}

function getGlobalSearchMatches(query = state.globalSearch, temporalFilter = state.globalSearchTemporal) {
  const q = normArSearch(query);
  const tokens = q ? q.split(" ") : [];
  const tf = temporalFilter || "all";
  const matches = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!isPublishablePractice(it)) continue;
    if (tf !== "all" && getItemTemporalCategory(it) !== tf) continue;
    if (tokens.length) {
      const hay = typeof it._sGlobal === "string"
        ? it._sGlobal
        : normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""}`);
      if (!matchesAllTokens(hay, tokens)) continue;
    }
    matches.push(it);
  }
  if (tokens.length) {
    matches.sort((a, b) => {
      const aTitle = typeof a._sTitle === "string" ? a._sTitle : normArSearch(a.title);
      const bTitle = typeof b._sTitle === "string" ? b._sTitle : normArSearch(b.title);
      return titleMatchRank(bTitle, tokens) - titleMatchRank(aTitle, tokens);
    });
  }
  return matches;
}

function renderDataPending(box) {
  if (!box) return;
  box.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "data-status-card" + (state.dataError ? " is-error" : "");
  wrap.setAttribute("role", state.dataError ? "alert" : "status");
  const p = document.createElement("p");
  p.className = "data-status-text";
  if (state.dataError) {
    p.innerHTML = `${ic("refresh", "s18")}<span>تعذر تحميل بيانات مفاتيح الجنان. تحقق من الاتصال ثم أعد المحاولة.</span>`;
    wrap.appendChild(p);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn tonal sl";
    btn.textContent = "إعادة المحاولة";
    btn.onclick = retryLoadCatalog;
    wrap.appendChild(btn);
  } else {
    p.innerHTML = `${ic("schedule", "s18")}<span>جارٍ تحميل الأعمال والمناسبات...</span>`;
    wrap.appendChild(p);
  }
  box.appendChild(wrap);
}

function matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay) {
  switch (rule.type) {
    case "hijri_date":
      if (m !== rule.month) return false;
      if (Array.isArray(rule.days)) return rule.days.includes(d);
      if (typeof rule.start_day === "number" && typeof rule.end_day === "number") {
        return d >= rule.start_day && d <= rule.end_day;
      }
      return false;
    case "hijri_month":
      return m === rule.month;
    case "hijri_last_day":
      return m === rule.month && d === mLen;
    case "hijri_monthly":
      if (Array.isArray(rule.days) && rule.days.includes(d)) return true;
      if (rule.last_day === true && d === mLen) return true;
      return false;
    case "weekday": {
      if (!Array.isArray(rule.days_of_week)) return false;
      const tonightDow = (dow + 1) % 7;
      if (rule.is_eve === true) return rule.days_of_week.includes(tonightDow);
      if (rule.include_eve === true) {
        return rule.days_of_week.includes(dow) || rule.days_of_week.includes(tonightDow);
      }
      return rule.days_of_week.includes(dow);
    }
    case "hijri_month_weekday":
      if (m !== rule.month || dow !== rule.day_of_week) return false;
      if (rule.occurrence != null) {
        return Math.floor((d - 1) / 7) + 1 === rule.occurrence;
      }
      return true;
    case "solar_date":
      if (gMonth !== rule.month) return false;
      return rule.day == null || gDay === rule.day;
    default:
      return false;
  }
}

function matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (typeof spec.solar_month === "number") {
    if (gMonth !== spec.solar_month) return false;
    return spec.solar_day == null || gDay === spec.solar_day;
  }
  if (typeof spec.hijri_month === "number" && m !== spec.hijri_month) {
    return false;
  }
  if (Array.isArray(spec.weekdays)) {
    if (!spec.weekdays.includes(dow)) return false;
    if (typeof spec.weekday_occurrence === "number") {
      return Math.floor((d - 1) / 7) + 1 === spec.weekday_occurrence;
    }
    return true;
  }
  if (spec.all_month === true) return typeof spec.hijri_month === "number" && m === spec.hijri_month;
  if (spec.hijri_last_day === true) return d === mLen;
  if (typeof spec.hijri_day === "number") return d === spec.hijri_day;
  if (Array.isArray(spec.hijri_days)) return spec.hijri_days.includes(d);
  if (spec.hijri_day_range && typeof spec.hijri_day_range.start === "number" && typeof spec.hijri_day_range.end === "number") {
    return d >= spec.hijri_day_range.start && d <= spec.hijri_day_range.end;
  }
  return false;
}

function matchesExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") {
    if (!Array.isArray(ew.weekdays)) return false;
    const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
    const tonightDow = (dow + 1) % 7;
    if (ewPhase === "night") return ew.weekdays.includes(tonightDow);
    if (ewPhase === "both") {
      return ew.weekdays.includes(dow) || ew.weekdays.includes(tonightDow);
    }
    return ew.weekdays.includes(dow);
  }
  if (ew.recurrence === "monthly" || ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      for (let i = 0; i < ew.dates.length; i++) {
        if (matchesExecutionDateSpec(ew.dates[i], m, d, mLen, dow, gMonth, gDay)) return true;
      }
      return false;
    }
    return matchesExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
}

function resolveCalendarRuleBuckets(rule, ew, m, d, mLen, dow, gMonth, gDay) {
  if (!rule || typeof rule !== "object") return { matched: false, night: false, day: false };
  if (rule.type === "weekday") {
    if (!Array.isArray(rule.days_of_week)) return { matched: false, night: false, day: false };
    const tonightDow = (dow + 1) % 7;
    if (rule.is_eve === true) {
      const mEve = rule.days_of_week.includes(tonightDow);
      return { matched: mEve, night: mEve, day: false };
    }
    if (rule.include_eve === true) {
      const mDay = rule.days_of_week.includes(dow);
      const mEve = rule.days_of_week.includes(tonightDow);
      return { matched: mDay || mEve, night: mEve, day: mDay };
    }
    const mDay = rule.days_of_week.includes(dow);
    return { matched: mDay, night: false, day: mDay };
  }

  if (!matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay)) {
    return { matched: false, night: false, day: false };
  }

  const ruleHasEveFlag = typeof rule.is_eve === "boolean" || typeof rule.include_eve === "boolean";
  const ewHasEveFlag = Boolean(ew && (typeof ew.is_eve === "boolean" || typeof ew.include_eve === "boolean"));
  let isEve = false;
  let includeEve = false;
  if (ruleHasEveFlag) {
    isEve = rule.is_eve === true;
    includeEve = rule.include_eve === true;
  } else if (ewHasEveFlag) {
    isEve = ew.is_eve === true;
    includeEve = ew.include_eve === true;
  } else if (ew && isNocturnalAnchor(ew.start_anchor)) {
    isEve = true;
  }

  if (isEve) return { matched: true, night: true, day: false };
  if (includeEve) return { matched: true, night: true, day: true };
  return { matched: true, night: false, day: true };
}

function resolveExecutionWindowBuckets(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return { matched: false, night: false, day: false };
  if (ew.recurrence === "weekly") {
    if (!Array.isArray(ew.weekdays)) return { matched: false, night: false, day: false };
    const tonightDow = (dow + 1) % 7;
    if (ew.is_eve === true) {
      const mEve = ew.weekdays.includes(tonightDow);
      return { matched: mEve, night: mEve, day: false };
    }
    if (ew.include_eve === true) {
      const mDay = ew.weekdays.includes(dow);
      const mEve = ew.weekdays.includes(tonightDow);
      return { matched: mDay || mEve, night: mEve, day: mDay };
    }
    const mDay = ew.weekdays.includes(dow);
    return { matched: mDay, night: false, day: mDay };
  }

  if (!matchesExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay)) {
    return { matched: false, night: false, day: false };
  }

  if (ew.is_eve === true) return { matched: true, night: true, day: false };
  if (ew.include_eve === true) return { matched: true, night: true, day: true };
  if (ew.is_eve !== false && isNocturnalAnchor(ew.start_anchor)) {
    return { matched: true, night: true, day: false };
  }
  return { matched: true, night: false, day: true };
}

function matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  const nightItems = [];
  const dayItems = [];
  const nightSeen = new Set();
  const daySeen = new Set();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;

    let isNight = false;
    let isDay = false;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        const res = resolveCalendarRuleBuckets(schedRules[j], it.execution_window, m, d, mLen, dow, gMonth, gDay);
        if (res.matched) {
          if (res.night) isNight = true;
          if (res.day) isDay = true;
        }
      }
    } else if (it.execution_window) {
      const res = resolveExecutionWindowBuckets(it.execution_window, m, d, mLen, dow, gMonth, gDay);
      if (res.matched) {
        if (res.night) isNight = true;
        if (res.day) isDay = true;
      }
    } else if (Array.isArray(it.calendar_rules) && it.calendar_rules.length > 0) {
      for (let j = 0; j < it.calendar_rules.length; j++) {
        const res = resolveCalendarRuleBuckets(it.calendar_rules[j], null, m, d, mLen, dow, gMonth, gDay);
        if (res.matched) {
          if (res.night) isNight = true;
          if (res.day) isDay = true;
        }
      }
    }

    if (isNight && !nightSeen.has(it.id)) {
      nightSeen.add(it.id);
      nightItems.push(it);
    }
    if (isDay && !daySeen.has(it.id)) {
      daySeen.add(it.id);
      dayItems.push(it);
    }
  }

  const itemsUnion = [...nightItems];
  const occIds = new Set(nightSeen);
  for (let i = 0; i < dayItems.length; i++) {
    const it = dayItems[i];
    if (!occIds.has(it.id)) {
      occIds.add(it.id);
      itemsUnion.push(it);
    }
  }
  return { nightItems, dayItems, items: itemsUnion, occIds };
}

function matchDayItems(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap) {
  return matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap).items;
}

function matchesDateSpecificCalendarRule(rule, m, d, mLen, dow, gMonth, gDay) {
  switch (rule.type) {
    case "hijri_date":
    case "hijri_last_day":
      return matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay);
    case "hijri_month_weekday":
      return rule.occurrence != null && matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay);
    case "solar_date":
      return rule.day != null && matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay);
    case "hijri_monthly":
      return d === 1 && Array.isArray(rule.days) && rule.days.includes(1);
    default:
      return false;
  }
}

function matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (!spec || typeof spec !== "object") return false;
  if (spec.all_month === true) return false;
  if (typeof spec.solar_month === "number") {
    return typeof spec.solar_day === "number" && gMonth === spec.solar_month && gDay === spec.solar_day;
  }
  if (Array.isArray(spec.weekdays) && typeof spec.weekday_occurrence !== "number") {
    return false;
  }
  return matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay);
}

function matchesDateSpecificExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") return false;
  if (ew.recurrence === "monthly") {
    if (d !== 1) return false;
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  if (ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function hasDateSpecificOccasion(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.temporal === "أسبوعي / أيام الأسبوع") continue;
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        if (matchesDateSpecificCalendarRule(schedRules[j], m, d, mLen, dow, gMonth, gDay)) return true;
      }
      continue;
    }
    if (it.execution_window) {
      if (matchesDateSpecificExecutionWindow(it.execution_window, m, d, mLen, dow, gMonth, gDay)) return true;
      continue;
    }
    const rules = it.calendar_rules;
    if (!Array.isArray(rules) || rules.length === 0) continue;
    for (let j = 0; j < rules.length; j++) {
      if (matchesDateSpecificCalendarRule(rules[j], m, d, mLen, dow, gMonth, gDay)) return true;
    }
  }
  return false;
}

function getDayMatches(y, m, d) {
  const targetGreg = hijriToGregorian(y, m, d);
  const dow = targetGreg.getDay();
  const gMonth = targetGreg.getMonth() + 1;
  const gDay = targetGreg.getDate();
  const mLen = monthLen(y, m);

  const cacheKey = `${y}-${m}-${d}-${mLen}-${dow}-${gMonth}-${gDay}-${state.hijriDayBuckets ? 1 : 0}`;
  const cached = dayMatchCache.get(cacheKey);
  if (cached) return cached;

  let eveItems = [];
  let dayItems = [];
  let items = [];

  if (
    state.hijriDayBuckets &&
    typeof WorshipSchedule !== "undefined" &&
    typeof WorshipSchedule.lookupDayBucketIds === "function"
  ) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const { eveIds, dayIds } = WorshipSchedule.lookupDayBucketIds(
      state.hijriDayBuckets, m, d, mLen, dow, gMonth, gDay, { mode: "calendar" }
    );
    const resolveIds = ids => {
      const out = [];
      for (let i = 0; i < ids.length; i++) {
        const it = byId.get(ids[i]);
        if (isDisplayablePractice(it)) out.push(it);
      }
      return out.sort(comparePendingOrder);
    };
    eveItems = resolveIds(eveIds);
    dayItems = resolveIds(dayIds);
    const seen = new Set();
    for (const it of eveItems) {
      seen.add(it.id);
      items.push(it);
    }
    for (const it of dayItems) {
      if (!seen.has(it.id)) {
        seen.add(it.id);
        items.push(it);
      }
    }
    items.sort(comparePendingOrder);
  } else if (typeof matchOccasionsForDate === "function") {
    const displayable = state.data.filter(isDisplayablePractice);
    const matched = matchOccasionsForDate(displayable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule);
    eveItems = matched.nightItems.slice().sort(comparePendingOrder);
    dayItems = matched.dayItems.slice().sort(comparePendingOrder);
    items = matched.items.slice().sort(comparePendingOrder);
  } else {
    const displayable = state.data.filter(isDisplayablePractice);
    items = matchDayItems(displayable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule)
      .sort(comparePendingOrder);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ew = it.execution_window;
      const isEve = Boolean(ew && ew.is_eve === true);
      const includeEve = Boolean(ew && ew.include_eve === true);
      if (isEve) {
        eveItems.push(it);
      } else if (includeEve) {
        if (ew && ew.recurrence === "weekly" && Array.isArray(ew.weekdays)) {
          const tonightDow = (dow + 1) % 7;
          if (ew.weekdays.includes(tonightDow)) eveItems.push(it);
          if (ew.weekdays.includes(dow)) dayItems.push(it);
        } else {
          eveItems.push(it);
          dayItems.push(it);
        }
      } else {
        dayItems.push(it);
      }
    }
  }

  const entry = { items, eveItems, nightItems: eveItems, dayItems, occIds: new Set(items.map(x => x.id)) };
  dayMatchCache.set(cacheKey, entry);
  return entry;
}

function renderCalendar() {
  const grid = $("#calGrid");
  if (!grid) return;
  const { year, month } = state.viewHijri;
  const monthTitle = $("#calMonthTitle");
  if (monthTitle) monthTitle.textContent = `${HIJRI_MONTHS[month - 1]} ${year}`;
  grid.innerHTML = "";
  DOW_NAMES.forEach(dn => {
    const el = document.createElement("div");
    el.className = "cal-dow";
    el.textContent = dn;
    grid.appendChild(el);
  });

  const firstGreg = hijriToGregorian(year, month, 1);
  const startDow = firstGreg.getDay();

  for (let i = 0; i < startDow; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-cell empty";
    empty.setAttribute("aria-hidden", "true");
    grid.appendChild(empty);
  }

  const len = monthLen(year, month);
  const gregSpanEl = $("#calGregSpan");
  if (gregSpanEl) {
    const lastGreg = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (len - 1));
    let myFmt = typeof CAL_GREG_MONTH_YEAR_FMT !== "undefined" ? CAL_GREG_MONTH_YEAR_FMT : null;
    let mFmt = typeof CAL_GREG_MONTH_FMT !== "undefined" ? CAL_GREG_MONTH_FMT : null;
    if (!myFmt || !mFmt) {
      try {
        myFmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long", year: "numeric" });
        mFmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long" });
      } catch {
        myFmt = new Intl.DateTimeFormat("ar-IQ", { month: "long", year: "numeric" });
        mFmt = new Intl.DateTimeFormat("ar-IQ", { month: "long" });
      }
    }
    const sameYear = firstGreg.getFullYear() === lastGreg.getFullYear();
    const sameMonth = sameYear && firstGreg.getMonth() === lastGreg.getMonth();
    gregSpanEl.textContent = sameMonth
      ? myFmt.format(firstGreg)
      : (sameYear
        ? `${mFmt.format(firstGreg)} / ${myFmt.format(lastGreg)}`
        : `${myFmt.format(firstGreg)} / ${myFmt.format(lastGreg)}`);
  }
  const useBucketsForDots = Boolean(
    state.hijriDayBuckets &&
    typeof WorshipSchedule !== "undefined" &&
    typeof WorshipSchedule.hasDateSpecificOccasionFromBuckets === "function"
  );
  const displayable = (state.dataLoaded && !useBucketsForDots) ? state.data.filter(isDisplayablePractice) : [];
  for (let d = 1; d <= len; d++) {
    const gDate = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
    const gNum = `${gDate.getDate()}/${gDate.getMonth() + 1}`;
    const gLabel = CAL_GREG_FMT.format(gDate);
    const isToday = year === state.hijri.year && month === state.hijri.month && d === state.hijri.day;
    const isSel = Boolean(state.selectedDay && year === state.selectedDay.year && month === state.selectedDay.month && d === state.selectedDay.day);
    const dateKey = getHijriDateKey({ year, month, day: d });
    const completedCount = getDateCompletedCount(dateKey);
    const hasOccasion = state.dataLoaded && (useBucketsForDots
      ? WorshipSchedule.hasDateSpecificOccasionFromBuckets(
        state.hijriDayBuckets, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate()
      )
      : (displayable.length > 0 && hasDateSpecificOccasion(
        displayable, year, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), state.calendarSchedule
      )));

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cal-cell sl" + (isToday ? " today" : "") + (isSel ? " selected" : "") + (hasOccasion ? " has-occasion" : "") + (completedCount > 0 ? " has-progress" : "");
    cell.setAttribute("aria-pressed", String(isSel));
    if (isToday) cell.setAttribute("aria-current", "date");
    cell.dataset.dateKey = dateKey;

    const labelParts = [`${DOW_NAMES[gDate.getDay()]} ${d} ${HIJRI_MONTHS[month - 1]} ${year}`, gLabel];
    if (isToday) labelParts.push("اليوم");
    if (hasOccasion) labelParts.push("مناسبة خاصة");
    if (completedCount > 0) labelParts.push(`${completedCount} عمل مكتمل`);
    cell.setAttribute("aria-label", labelParts.join("، "));

    cell.innerHTML = `${hasOccasion ? `<span class="occ-dot" aria-hidden="true"></span>` : ""}<span class="h-num">${d}</span><span class="g-num">${gNum}</span>${completedCount > 0 ? `<span class="cal-prog" title="أعمال مكتملة: ${completedCount}"><span class="cal-dot" aria-hidden="true"></span><span class="cal-cnt">${completedCount}</span></span>` : ""}`;
    cell.onclick = () => {
      debouncedRenderDayOccasions.cancel();
      state.selectedDay = { year, month, day: d };
      state.calSearchLimit = 20;
      const prev = grid.querySelector(".cal-cell.selected");
      if (prev && prev !== cell) {
        prev.classList.remove("selected");
        prev.setAttribute("aria-pressed", "false");
      }
      cell.classList.add("selected");
      cell.setAttribute("aria-pressed", "true");
      renderDayOccasions();
    };
    grid.appendChild(cell);
  }
}

function createOccasionSubsectionHead(sectionKey, iconName, titleText, count) {
  const head = document.createElement("div");
  head.className = "occ-subsection-head";
  head.dataset.occSection = sectionKey;
  head.innerHTML = `<h3 class="occ-subsection-title">${ic(iconName, "s16")}<span>${titleText}</span></h3><span class="occ-subsection-count">${count}</span>`;
  return head;
}

function renderDayOccasions() {
  const box = $("#dayOccList");
  if (!box) return;
  const { year, month, day } = state.selectedDay;
  const isToday = year === state.hijri.year && month === state.hijri.month && day === state.hijri.day;
  const titleEl = $("#dayOccTitle");
  const metaEl = $("#calSearchMeta");
  const baseTitle = `أعمال ومناسبات ${day} ${HIJRI_MONTHS[month - 1]} ${year}`;
  if (titleEl) titleEl.textContent = baseTitle;
  const loadMoreBtn = $("#loadMoreCalBtn");
  if (!state.dataLoaded) {
    if (metaEl) metaEl.hidden = true;
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(box);
    return;
  }
  const { items: occs, eveItems = [], dayItems = [], occIds } = getDayMatches(year, month, day);
  const q = normArSearch(state.calSearch);
  box.innerHTML = "";

  if (!q) {
    if (metaEl) metaEl.hidden = true;
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    if (!occs.length) {
      box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد مناسبة سنوية مقيدة لهذا اليوم.</p>`;
      return;
    }
    let nightItems;
    let groupedDayItems;
    if (state.hijriDayBuckets) {
      nightItems = eveItems;
      groupedDayItems = dayItems;
    } else {
      const partitioned = typeof partitionNocturnalItems === "function"
        ? partitionNocturnalItems(occs)
        : (typeof WorshipSchedule !== "undefined" && WorshipSchedule && typeof WorshipSchedule.partitionNocturnalItems === "function"
          ? WorshipSchedule.partitionNocturnalItems(occs)
          : { nightItems: eveItems, dayItems });
      nightItems = partitioned.nightItems;
      groupedDayItems = partitioned.dayItems;
    }
    if (!nightItems.length) {
      groupedDayItems.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
      return;
    }
    const appendGroup = (groupKey, iconId, label, items) => {
      if (!items.length) return;
      const head = document.createElement("div");
      head.className = `cal-occ-group-head cal-occ-group-${groupKey}`;
      head.dataset.occGroup = groupKey;
      head.dataset.occSection = groupKey;
      head.setAttribute("role", "heading");
      head.setAttribute("aria-level", "4");
      head.innerHTML = `<span class="cal-occ-group-label"><svg class="ms s16" aria-hidden="true"><use href="#${iconId}"/></svg><span>${label}</span></span><span class="cal-occ-group-count">${items.length}</span>`;
      box.appendChild(head);
      items.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
    };
    appendGroup("night", "ic-nights_stay", "أعمال الليلة (تبدأ من الغروب)", nightItems);
    appendGroup("day", "ic-wb_sunny", "أعمال النهار", groupedDayItems);
    return;
  }

  const tokens = q.split(" ");
  const matches = state.data
    .filter(it => isDisplayablePractice(it) && matchesAllTokens(it._sCal, tokens))
    .sort((a, b) => comparePendingOrder(a, b) || (titleMatchRank(b._sTitle, tokens) - titleMatchRank(a._sTitle, tokens)));
  const inDay = matches.filter(it => occIds.has(it.id));
  const allNotInDay = matches.filter(it => !occIds.has(it.id));
  const limit = Number.isFinite(state.calSearchLimit) && state.calSearchLimit > 0 ? state.calSearchLimit : CAL_SEARCH_PAGE_SIZE;
  const notInDay = allNotInDay.slice(0, limit);
  const totalMatches = inDay.length + allNotInDay.length;
  const shownCount = inDay.length + notInDay.length;
  if (titleEl) titleEl.textContent = `نتائج البحث (${totalMatches})`;

  if (!totalMatches) {
    if (metaEl) {
      metaEl.textContent = "0 نتيجة";
      metaEl.hidden = false;
    }
    if (loadMoreBtn) {
      if (typeof hideAndMoveFocus === "function") hideAndMoveFocus(loadMoreBtn, $("#calSearchInput"));
      else loadMoreBtn.hidden = true;
    }
    box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد نتائج مطابقة.</p>`;
    announceStatus("لا توجد نتائج مطابقة في التقويم");
    return;
  }
  inDay.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
  notInDay.forEach(it => box.appendChild(createLibCard(it, true, false, state.selectedDay)));
  if (metaEl) {
    metaEl.textContent = shownCount < totalMatches
      ? `عرض ${shownCount} من ${totalMatches} نتيجة`
      : `${totalMatches} نتيجة`;
    metaEl.hidden = false;
  }
  if (loadMoreBtn) {
    const remaining = allNotInDay.length - notInDay.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${remaining})`;
      loadMoreBtn.hidden = false;
    } else if (typeof hideAndMoveFocus === "function") {
      hideAndMoveFocus(loadMoreBtn, $("#calSearchInput"));
    } else {
      loadMoreBtn.hidden = true;
    }
  }
  announceStatus(`تم العثور على ${totalMatches} نتيجة في التقويم`);
}

const debouncedRenderDayOccasions = debounce(renderDayOccasions, 150);

if ($("#loadMoreCalBtn")) {
  $("#loadMoreCalBtn").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    const current = Number.isFinite(state.calSearchLimit) && state.calSearchLimit > 0 ? state.calSearchLimit : CAL_SEARCH_PAGE_SIZE;
    state.calSearchLimit = current + CAL_SEARCH_PAGE_SIZE;
    renderDayOccasions();
  };
}

if ($("#calSearchInput")) {
  $("#calSearchInput").oninput = e => {
    state.calSearch = e.target.value;
    state.calSearchLimit = 20;
    if (state.calSearch) {
      if ($("#clearCalSearch")) $("#clearCalSearch").hidden = false;
    } else if ($("#clearCalSearch")) {
      hideAndMoveFocus($("#clearCalSearch"), $("#calSearchInput"));
    }
    debouncedRenderDayOccasions();
  };
}
if ($("#clearCalSearch")) {
  $("#clearCalSearch").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    if ($("#calSearchInput")) $("#calSearchInput").value = "";
    state.calSearch = "";
    state.calSearchLimit = 20;
    hideAndMoveFocus($("#clearCalSearch"), $("#calSearchInput"), true);
    renderDayOccasions();
    announceStatus("تم مسح بحث التقويم");
  };
}

if ($("#calPrev")) {
  $("#calPrev").onclick = () => {
    let { year, month } = state.viewHijri;
    month--; if (month < 1) { month = 12; year--; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calNext")) {
  $("#calNext").onclick = () => {
    let { year, month } = state.viewHijri;
    month++; if (month > 12) { month = 1; year++; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calTodayBtn")) {
  $("#calTodayBtn").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    syncHijriRollover();
    state.viewHijri = { ...state.hijri };
    state.selectedDay = { ...state.hijri };
    state.calSearchLimit = 20;
    renderCalendar();
    renderDayOccasions();
  };
}

/* Other Deeds Categories (Desktop Sidebar + Mobile Sheet) */
function getOtherTags() {
  const counts = new Map();
  let total = 0;
  state.data.forEach(it => {
    if (!isOtherDeedsItem(it)) return;
    total++;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  });
  return [
    { tag: "الكل", count: total },
    ...Array.from(counts.entries())
      .sort((a, b) => {
        const pa = CANONICAL_SHELF_ORDER.indexOf(a[0]);
        const pb = CANONICAL_SHELF_ORDER.indexOf(b[0]);
        if (pa !== -1 && pb !== -1) return pa - pb;
        if (pa !== -1) return -1;
        if (pb !== -1) return 1;
        return b[1] - a[1] || a[0].localeCompare(b[0], "ar");
      })
      .map(([tag, count]) => ({ tag, count }))
  ];
}

function selectOtherTag(tag, fromMobileModal = false) {
  debouncedRenderOtherDeeds.cancel();
  state.otherTag = tag;
  state.otherLimit = 40;
  renderOtherCategories();
  renderOtherDeeds();
  if (fromMobileModal) closeCatModal(true);
}

function getOtherDeedTypeValue(it) {
  return it && typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
}

function getBookmarkedItems() {
  const bmSet = new Set(Array.isArray(state.bookmarks) ? state.bookmarks.map(Number) : []);
  if (!bmSet.size || !Array.isArray(state.data)) return [];
  return state.data.filter(it => it && bmSet.has(Number(it.id)));
}

function getOtherTagsWithFavorites() {
  const base = getOtherTags();
  const favCount = getBookmarkedItems().length;
  const favEntry = { tag: FAVORITES_TAG, count: favCount, isFavorites: true };
  return base.length ? [base[0], favEntry, ...base.slice(1)] : [favEntry];
}

function getOtherSearchTokens(searchText = state.otherSearch) {
  const q = normArSearch(searchText);
  return q ? q.split(" ") : [];
}

function filterOtherDeedItems({ search = state.otherSearch, type = state.otherType || "الكل", tag = state.otherTag || "الكل" } = {}) {
  const tokens = getOtherSearchTokens(search);
  const favTag = typeof FAVORITES_TAG === "string" ? FAVORITES_TAG : "المفضلة";
  const isFavMode = tag === favTag;
  const isCatalogSearch = Boolean(!isFavMode && tokens.length && state.otherSearchAllCatalog !== false);
  const bmSet = isFavMode
    ? new Set(Array.isArray(state.bookmarks) ? state.bookmarks.map(Number) : [])
    : null;
  return state.data.filter(it => {
    if (isFavMode) {
      if (!bmSet.has(Number(it.id))) return false;
      if (type !== "الكل" && getOtherDeedTypeValue(it) !== type) return false;
      if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
      return true;
    }
    if (isCatalogSearch) {
      if (!isDisplayablePractice(it)) return false;
    } else if (!isOtherDeedsItem(it)) {
      return false;
    }
    if (type !== "الكل" && getOtherDeedTypeValue(it) !== type) return false;
    if (tag !== "الكل" && getCanonicalShelf(it) !== tag) return false;
    if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
    return true;
  });
}

function getOtherTypes(searchText = state.otherSearch, selectedTag = state.otherTag || "الكل") {
  const baseTotals = new Map();
  state.data.forEach(it => {
    if (!isOtherDeedsItem(it)) return;
    const t = getOtherDeedTypeValue(it);
    baseTotals.set(t, (baseTotals.get(t) || 0) + 1);
  });
  const matching = filterOtherDeedItems({ search: searchText, type: "الكل", tag: selectedTag });
  const liveCounts = new Map();
  matching.forEach(it => {
    const t = getOtherDeedTypeValue(it);
    liveCounts.set(t, (liveCounts.get(t) || 0) + 1);
  });
  const orderedTypes = Array.from(baseTotals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type]) => ({ type, count: liveCounts.get(type) || 0 }));
  return [{ type: "الكل", count: matching.length }, ...orderedTypes];
}

function getOtherTagsWithLiveCounts(searchText = state.otherSearch, selectedType = state.otherType || "الكل") {
  const baseTags = getOtherTags();
  const matching = filterOtherDeedItems({ search: searchText, type: selectedType, tag: "الكل" });
  const liveCounts = new Map();
  matching.forEach(it => {
    const shelf = getCanonicalShelf(it);
    liveCounts.set(shelf, (liveCounts.get(shelf) || 0) + 1);
  });
  const favMatching = filterOtherDeedItems({ search: searchText, type: selectedType, tag: FAVORITES_TAG });
  const result = [
    { tag: "الكل", count: matching.length },
    { tag: FAVORITES_TAG, count: favMatching.length, isFavorites: true }
  ];
  baseTags.slice(1).forEach(({ tag }) => {
    result.push({ tag, count: liveCounts.get(tag) || 0 });
  });
  return result;
}

let filterSheetDraft = { type: "الكل", tag: "الكل" };

function buildCategoryButton({ tag, count, isFavorites }, fromMobileModal) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  const active = state.otherTag === tag;
  b.setAttribute("aria-pressed", String(active));
  const iconHtml = isFavorites
    ? ic(active ? "bookmark-fill" : "bookmark", "s16")
    : ic("check", "s16 cat-item-check");
  b.innerHTML = `
    <span class="cat-item-label">
      ${iconHtml}
      <span class="cat-item-text">${tag}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectOtherTag(tag, fromMobileModal);
  return b;
}

function buildFilterSheetOption({ label, count, active, disabled, iconName, facet, value, onSelect }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "filter-opt sl";
  b.dataset.facet = facet;
  b.dataset.value = value;
  b.setAttribute("aria-pressed", String(active));
  if (disabled) {
    b.disabled = true;
    b.setAttribute("aria-disabled", "true");
  }
  const iconHtml = iconName ? ic(iconName, "s16") : "";
  b.innerHTML = `${iconHtml}<span class="filter-opt-text">${label}</span><span class="filter-opt-count">${count}</span>`;
  b.onclick = onSelect;
  return b;
}

function renderFilterSheetOptions() {
  const typeList = $("#filterTypeList");
  const occList = $("#mobileCatList");
  const types = getOtherTypes(state.otherSearch, filterSheetDraft.tag);
  const tags = getOtherTagsWithLiveCounts(state.otherSearch, filterSheetDraft.type);

  if (typeList) {
    typeList.innerHTML = "";
    types.forEach(({ type, count }) => {
      const active = filterSheetDraft.type === type;
      const disabled = type !== "الكل" && !active && count === 0;
      typeList.appendChild(buildFilterSheetOption({
        label: type,
        count,
        active,
        disabled,
        iconName: active ? "check" : "",
        facet: "type",
        value: type,
        onSelect: () => {
          filterSheetDraft.type = type;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  if (occList) {
    occList.innerHTML = "";
    tags.forEach(({ tag, count, isFavorites }) => {
      const active = filterSheetDraft.tag === tag;
      const disabled = tag !== "الكل" && !isFavorites && !active && count === 0;
      const iconName = isFavorites
        ? (active ? "bookmark-fill" : "bookmark")
        : (active ? "check" : "");
      occList.appendChild(buildFilterSheetOption({
        label: tag,
        count,
        active,
        disabled,
        iconName,
        facet: "tag",
        value: tag,
        onSelect: () => {
          filterSheetDraft.tag = tag;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  const combinedCount = filterOtherDeedItems({
    search: state.otherSearch,
    type: filterSheetDraft.type,
    tag: filterSheetDraft.tag
  }).length;
  const applyBtn = $("#filterApplyBtn");
  if (applyBtn) {
    applyBtn.textContent = `عرض النتائج (${combinedCount})`;
  }
  const resetBtn = $("#filterResetBtn");
  if (resetBtn) {
    resetBtn.disabled = filterSheetDraft.type === "الكل" && filterSheetDraft.tag === "الكل";
  }
}

function applyFilterSheet() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherType = filterSheetDraft.type || "الكل";
  state.otherTag = filterSheetDraft.tag || "الكل";
  state.otherLimit = 40;
  renderOtherCategories();
  renderOtherDeeds();
  closeCatModal(true);
  announceStatus("تم تطبيق فلاتر الأعمال الأخرى");
}

function syncOtherScopeToggle() {
  const scopeBtn = $("#otherScopeToggle");
  if (!scopeBtn) return;
  const hasQuery = Boolean(normArSearch(state.otherSearch));
  const isFavMode = (state.otherTag || "الكل") === "المفضلة";
  scopeBtn.hidden = !hasQuery || isFavMode;
  const allCatalog = state.otherSearchAllCatalog !== false;
  const label = allCatalog ? "كل مفاتيح الجنان" : "الأعمال المطلقة فقط";
  scopeBtn.textContent = label;
  scopeBtn.setAttribute("aria-pressed", String(allCatalog));
  scopeBtn.setAttribute("aria-label", `نطاق البحث: ${label}`);
}

function renderOtherFilterToolbar() {
  const activeType = state.otherType || "الكل";
  const activeTag = state.otherTag || "الكل";
  const activeFilters = [];
  if (activeType !== "الكل") activeFilters.push({ facet: "type", label: activeType, ariaLabel: `إزالة تصفية النوع: ${activeType}` });
  if (activeTag !== "الكل") activeFilters.push({ facet: "tag", label: activeTag, ariaLabel: `إزالة تصفية المناسبة: ${activeTag}` });

  const badgeEl = $("#otherFilterCountBadge");
  if (badgeEl) {
    badgeEl.textContent = String(activeFilters.length);
    badgeEl.hidden = activeFilters.length === 0;
  }

  const pillsEl = $("#otherActivePills");
  if (pillsEl) {
    pillsEl.innerHTML = "";
    if (!activeFilters.length) {
      const summary = document.createElement("span");
      summary.className = "ofb-empty-label";
      summary.textContent = "جميع الأعمال";
      pillsEl.appendChild(summary);
    } else {
      activeFilters.forEach(({ facet, label, ariaLabel }) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ofb-pill sl";
        pill.dataset.facet = facet;
        pill.dataset.value = label;
        pill.setAttribute("aria-label", ariaLabel);
        pill.innerHTML = `<span>${label}</span>${ic("close", "s14")}`;
        pill.onclick = () => {
          if (facet === "type") state.otherType = "الكل";
          else state.otherTag = "الكل";
          state.otherLimit = 40;
          renderOtherCategories();
          renderOtherDeeds();
          const nextPill = pillsEl.querySelector && pillsEl.querySelector(".ofb-pill");
          const focusTarget = nextPill || $("#openCatsBtn");
          if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
          announceStatus(ariaLabel);
        };
        pillsEl.appendChild(pill);
      });
    }
  }
  if (typeof syncOtherScopeToggle === "function") syncOtherScopeToggle();
}

function renderOtherCategories() {
  if (!state.dataLoaded) return;
  const tags = getOtherTagsWithFavorites();
  renderOtherFilterToolbar();

  const desktopList = $("#desktopCatList");
  if (desktopList) {
    desktopList.innerHTML = "";
    tags.forEach(entry => desktopList.appendChild(buildCategoryButton(entry, false)));
  }
  const desktopTotal = $("#desktopCatsTotal");
  if (desktopTotal) desktopTotal.textContent = `${tags.length} تصنيف`;

  const catRoot = $("#catModalRoot");
  if (catRoot && !catRoot.hidden) {
    renderFilterSheetOptions();
  }
}

function renderOtherDeeds() {
  const grid = $("#otherGrid");
  if (!grid) return;
  if (!state.dataLoaded) {
    renderDataPending(grid);
    if ($("#loadMoreOtherBtn")) $("#loadMoreOtherBtn").hidden = true;
    return;
  }
  const q = normArSearch(state.otherSearch);
  const tokens = q ? q.split(" ") : [];
  const activeTag = state.otherTag || "الكل";
  const activeType = state.otherType || "الكل";
  const isFavMode = activeTag === "المفضلة";
  const isCatalogSearch = Boolean(!isFavMode && tokens.length && state.otherSearchAllCatalog !== false);
  if (typeof syncOtherScopeToggle === "function") syncOtherScopeToggle();
  const bmSet = isFavMode
    ? new Set(Array.isArray(state.bookmarks) ? state.bookmarks.map(Number) : [])
    : null;
  const undated = state.data.filter(it => {
    const itemType = it && typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    if (isFavMode) {
      if (!bmSet.has(Number(it.id))) return false;
      if (activeType !== "الكل" && itemType !== activeType) return false;
      if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
      return true;
    }
    if (isCatalogSearch) {
      if (!isDisplayablePractice(it)) return false;
    } else if (!isOtherDeedsItem(it)) {
      return false;
    }
    if (activeType !== "الكل" && itemType !== activeType) return false;
    const shelf = getCanonicalShelf(it);
    if (activeTag !== "الكل" && shelf !== activeTag) return false;
    if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
    return true;
  });
  undated.sort((a, b) => {
    const pendingDiff = comparePendingOrder(a, b);
    if (pendingDiff !== 0) return pendingDiff;
    if (tokens.length) {
      return titleMatchRank(b._sTitle, tokens) - titleMatchRank(a._sTitle, tokens);
    }
    return 0;
  });
  const countEl = $("#otherResultCount");
  if (countEl) countEl.textContent = `${undated.length} عمل`;
  grid.innerHTML = "";
  if (!undated.length) {
    const emptyCard = document.createElement("div");
    emptyCard.className = isFavMode && bmSet.size === 0 ? "fav-empty" : "other-empty";
    emptyCard.setAttribute("role", "status");
    emptyCard.setAttribute("aria-live", "polite");

    const iconWrap = document.createElement("div");
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.innerHTML = ic(isFavMode && bmSet.size === 0 ? "bookmark" : "search", "s20");
    emptyCard.appendChild(iconWrap);

    const titleEl = document.createElement("p");
    titleEl.className = "other-empty-title";
    const msgEl = document.createElement("p");
    msgEl.className = "other-empty-msg";
    const trimmedQuery = String(state.otherSearch || "").trim();
    const hasFilter = activeTag !== "الكل" || activeType !== "الكل";
    const filterParts = [];
    if (activeType !== "الكل") filterParts.push(`النوع «${activeType}»`);
    if (activeTag !== "الكل") filterParts.push(`المناسبة «${activeTag}»`);
    const filterDesc = filterParts.join(" و");

    if (isFavMode && bmSet.size === 0) {
      titleEl.textContent = "المفضلة فارغة حالياً";
      msgEl.textContent = "لا توجد أعمال محفوظة في المفضلة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته هنا.";
    } else if (trimmedQuery && hasFilter) {
      titleEl.textContent = "لا توجد أعمال مطابقة";
      msgEl.textContent = `لا توجد نتائج مطابقة لـ «${trimmedQuery}» ضمن ${filterDesc}.`;
    } else if (trimmedQuery) {
      titleEl.textContent = "لا توجد أعمال مطابقة";
      msgEl.textContent = `لم نعثر على أعمال تطابق «${trimmedQuery}». جرّب كلمات أخرى أو امسح البحث.`;
    } else {
      titleEl.textContent = "لا توجد أعمال مطابقة للفلاتر المحددة";
      msgEl.textContent = `لا توجد أعمال ضمن ${filterDesc} حالياً. يمكنك مسح الفلاتر للعودة إلى عرض جميع الأعمال.`;
    }
    emptyCard.appendChild(titleEl);
    emptyCard.appendChild(msgEl);

    const actions = document.createElement("div");
    actions.className = "other-empty-actions";

    if (hasFilter && !(isFavMode && bmSet.size === 0)) {
      const clearFiltersBtn = document.createElement("button");
      clearFiltersBtn.type = "button";
      clearFiltersBtn.id = "otherEmptyClearFiltersBtn";
      clearFiltersBtn.className = "btn outlined sl";
      clearFiltersBtn.textContent = "مسح الفلاتر";
      clearFiltersBtn.onclick = () => clearOtherActiveFilters();
      actions.appendChild(clearFiltersBtn);
    }

    if (trimmedQuery && hasFilter) {
      const clearSearchBtn = document.createElement("button");
      clearSearchBtn.type = "button";
      clearSearchBtn.id = "otherEmptyClearSearchBtn";
      clearSearchBtn.className = "btn outlined sl";
      clearSearchBtn.textContent = "مسح البحث";
      clearSearchBtn.onclick = () => clearOtherSearchOnly();
      actions.appendChild(clearSearchBtn);
    }

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.id = "otherEmptyResetBtn";
    resetBtn.className = "btn tonal sl";
    resetBtn.textContent = isFavMode && bmSet.size === 0
      ? "عرض جميع الأعمال"
      : (trimmedQuery && hasFilter ? "إعادة ضبط الكل" : (trimmedQuery ? "مسح البحث" : "إعادة ضبط الفلاتر"));
    resetBtn.onclick = () => resetOtherDeedsFilters();
    actions.appendChild(resetBtn);
    emptyCard.appendChild(actions);

    grid.appendChild(emptyCard);
  } else {
    undated.slice(0, state.otherLimit).forEach(it => grid.appendChild(createLibCard(it, false, true, null, true)));
  }
  $("#loadMoreOtherBtn").hidden = undated.length <= state.otherLimit;
}

function clearOtherActiveFilters() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherType = "الكل";
  state.otherTag = "الكل";
  state.otherLimit = 40;
  if (typeof renderOtherCategories === "function") renderOtherCategories();
  renderOtherDeeds();
  const triggerBtn = $("#openCatsBtn");
  if (triggerBtn && typeof triggerBtn.focus === "function") triggerBtn.focus();
  if (typeof announceStatus === "function") announceStatus("تم مسح فلاتر الأعمال الأخرى");
}

function clearOtherSearchOnly() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherSearch = "";
  state.otherSearchAllCatalog = true;
  state.otherLimit = 40;
  const searchInput = $("#otherSearchInput");
  if (searchInput) searchInput.value = "";
  const clearBtn = $("#clearOtherSearch");
  if (clearBtn) clearBtn.hidden = true;
  if (typeof renderOtherCategories === "function") renderOtherCategories();
  renderOtherDeeds();
  if (searchInput && typeof searchInput.focus === "function") searchInput.focus();
  if (typeof announceStatus === "function") announceStatus("تم مسح بحث الأعمال الأخرى");
}

function resetOtherDeedsFilters() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherSearch = "";
  state.otherSearchAllCatalog = true;
  state.otherTag = "الكل";
  state.otherType = "الكل";
  state.otherLimit = 40;
  const searchInput = $("#otherSearchInput");
  if (searchInput) searchInput.value = "";
  const clearBtn = $("#clearOtherSearch");
  if (clearBtn) clearBtn.hidden = true;
  if (typeof renderOtherCategories === "function") renderOtherCategories();
  renderOtherDeeds();
  if (searchInput && typeof searchInput.focus === "function") searchInput.focus();
  if (typeof announceStatus === "function") announceStatus("تمت إعادة ضبط البحث والتصفية وعرض جميع الأعمال");
}
const debouncedRenderOtherDeeds = debounce(renderOtherDeeds, 150);

if ($("#loadMoreOtherBtn")) {
  $("#loadMoreOtherBtn").onclick = () => {
    debouncedRenderOtherDeeds.cancel();
    state.otherLimit += 40;
    renderOtherDeeds();
  };
}
if ($("#otherSearchInput")) {
  $("#otherSearchInput").oninput = e => {
    state.otherSearch = e.target.value;
    state.otherLimit = 40;
    if (!normArSearch(state.otherSearch)) {
      state.otherSearchAllCatalog = true;
    }
    if (state.otherSearch) {
      if ($("#clearOtherSearch")) $("#clearOtherSearch").hidden = false;
    } else if ($("#clearOtherSearch")) {
      hideAndMoveFocus($("#clearOtherSearch"), $("#otherSearchInput"));
    }
    debouncedRenderOtherDeeds();
  };
}
if ($("#clearOtherSearch")) {
  $("#clearOtherSearch").onclick = () => {
    debouncedRenderOtherDeeds.cancel();
    if ($("#otherSearchInput")) $("#otherSearchInput").value = "";
    state.otherSearch = "";
    state.otherSearchAllCatalog = true;
    hideAndMoveFocus($("#clearOtherSearch"), $("#otherSearchInput"), true);
    renderOtherDeeds();
    announceStatus("تم مسح بحث الأعمال الأخرى");
  };
}
if ($("#otherScopeToggle")) {
  $("#otherScopeToggle").onclick = () => {
    debouncedRenderOtherDeeds.cancel();
    state.otherSearchAllCatalog = !(state.otherSearchAllCatalog !== false);
    state.otherLimit = 40;
    renderOtherDeeds();
    const catRoot = $("#catModalRoot");
    if (catRoot && !catRoot.hidden) {
      renderFilterSheetOptions();
    }
    announceStatus(
      state.otherSearchAllCatalog
        ? "نطاق البحث: كل مفاتيح الجنان"
        : "نطاق البحث: الأعمال المطلقة فقط"
    );
  };
}

function createLibCard(it, halfFocus = false, showShelf = false, dateObj = null, showTemporalBadge = false) {
  const itemId = "m-" + it.id;
  const resolveDateObj = () => dateObj || state.hijri;
  const dateKey = getHijriDateKey(resolveDateObj());
  const totalSteps = getItemAccordionCount(it);
  const prog = getItemProgress(dateKey, itemId);

  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap" + (halfFocus ? " half-focus" : "") + (prog.done ? " is-done" : "");

  const el = document.createElement("button");
  el.type = "button";
  el.className = "lib-card sl" + (halfFocus ? " half-focus" : "") + (prog.done ? " is-done" : "");
  const statusPill = halfFocus ? '<span class="state-pill">غير اليوم</span>' : "";
  const temporalLabel = showTemporalBadge && typeof getTemporalBadgeLabel === "function"
    ? getTemporalBadgeLabel(it)
    : "";
  const temporalPill = temporalLabel
    ? `<span class="state-pill temporal-pill">${temporalLabel}</span>`
    : "";
  const pendingPill = isPendingTextPractice(it)
    ? '<span class="verify-badge is-pending pending-text-badge" title="النص العربي الكامل لهذا العمل قيد التحقيق والإضافة">النص قيد التحقيق</span>'
    : "";
  const resolvedStatus = typeof resolveItemCitations === "function"
    ? resolveItemCitations(it).verification_status
    : it.verification_status;
  const verifyPill = renderVerificationBadgeHtml(resolvedStatus);
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = showShelf && shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : (itemType || shelf || "");
  const bookmarked = Array.isArray(state.bookmarks) && state.bookmarks.includes(Number(it.id));
  const bmIconHtml = bookmarked
    ? `<span class="card-bm-icon" aria-label="محفوظ في المفضلة" title="محفوظ في المفضلة">${ic("bookmark-fill", "s14")}</span>`
    : "";
  el.innerHTML = `
    <div style="min-width:0;width:100%">
      <div class="lib-title">${it.title}</div>
      <div class="lib-card-foot">
        <div class="lib-meta">${metaText}</div>
        ${bmIconHtml}
      </div>
    </div>
    <div class="card-prog-foot">${pendingPill}${verifyPill}${temporalPill}${statusPill}${renderProgressBadgeHtml(dateKey, itemId, totalSteps)}</div>
  `;
  el.onclick = () => openItemModal(it, { dateObj: resolveDateObj(), triggerEl: el });

  const chkBtn = document.createElement("button");
  chkBtn.type = "button";
  chkBtn.className = "card-check-btn sl";
  chkBtn.setAttribute("aria-pressed", String(prog.done));
  chkBtn.setAttribute("aria-label", getCompletionAriaLabel(it.title, prog.done));
  chkBtn.innerHTML = ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20");
  chkBtn.onclick = () => {
    const activeDateKey = getHijriDateKey(resolveDateObj());
    const res = toggleItemCompleteAll(activeDateKey, itemId, totalSteps);
    syncProgressViews(activeDateKey);
    const msg = res.done ? `تم إتمام «${it.title}»` : `تم إلغاء إتمام «${it.title}»`;
    toast(msg);
    announceStatus(msg);
  };

  wrap.appendChild(el);
  wrap.appendChild(chkBtn);
  return wrap;
}

/* Accordion & Modal Checklist Builders */
const itemDetailCache = new Map();
const detailChunkCache = new Map();
const detailChunkInflight = new Map();

function getMergedItem(it) {
  const cached = itemDetailCache.get(it.id);
  return cached ? { ...it, ...cached } : it;
}

function getItemDesc(it) {
  if (it && typeof it.about === "string" && it.about.trim()) return it.about.trim();
  const mainText = it && typeof it.main === "string" && it.main.trim() && it.main.trim() !== "عام"
    ? it.main.trim()
    : "";
  const context = mainText || getCanonicalShelf(it);
  const itemType = it && typeof it.type === "string" ? it.type.trim() : "";
  const parts = [itemType, context].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
  return parts.length ? `${parts.join(" • ")}.` : "";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildNiyyahText(merged) {
  const safeTitle = escapeHtml(merged.title || "");
  const customNiyyah = merged.guide && typeof merged.guide.niyyah === "string"
    ? merged.guide.niyyah.trim()
    : "";
  if (customNiyyah) {
    return escapeHtml(customNiyyah).replace(/\{title\}/g, safeTitle);
  }
  if (merged.type === "تعقيبات") {
    return `البقاء في مصلاك متجهاً للقبلة بعد التسليم مباشرة بنية تعقيب الصلاة بـ «${safeTitle}».`;
  }
  return `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${safeTitle}» قربةً إلى الله تعالى.`;
}

const FADILA_HEADINGS = {
  "صلوات ركعتية": "فضيلة هذه الصلاة",
  "أدعية": "فضيلة هذا الدعاء",
  "زيارات وإذن دخول ووداع": "فضيلة هذه الزيارة",
  "مناجاة": "فضيلة هذه المناجاة",
  "تعقيبات": "فضيلة هذا التعقيب",
  "تسبيحات وتهليلات واستغفار": "فضيلة هذا الذكر",
  "صلوات على المعصومين": "فضيلة هذه الصلوات",
  "أحراز وعوذات": "فضيلة هذا الحرز",
  "أعمال ومناسك": "فضيلة هذا العمل",
  "سور وآيات ومرويات ومقدمات": "فضيلة هذا النص",
  "آداب وأحكام": "فضيلة هذه الآداب",
  "استخارة وتفاؤل": "فضيلة هذه الاستخارة",
  "فضائل وثواب وخواص": "فضيلة هذا العمل"
};

function getFadilaHeading(type) {
  return FADILA_HEADINGS[type] || "فضيلة هذا العمل";
}

const DEFAULT_GUIDE_WAKING = "النهوض بسكينة وطمأنينة، وتنظيف الفم (بالسواك أو المضمضة)، واستحضار الخشوع والتفرغ للعبادة.";
const DEFAULT_GUIDE_CLOSING = "الختام بالصلاة على محمد وآل محمد، ثم سجدة الشكر أو الدعاء بالقبول وقضاء الحوائج وتعجيل الفرج.";
const BOILERPLATE_GUIDE_PERFORMANCES = new Set([
  "قراءة النص الوارد بتدبر وخشوع وتأنٍ، مع استحضار المعاني والتوسل إلى الله تعالى بالقبول.",
  "البدء بقراءة إذن الدخول بأدب وخشوع، ثم التوجه نحو القبلة أو القبر الشريف وقراءة نص الزيارة كاملاً، ثم صلاة ركعتين هديةً للمزور، ثم قراءة دعاء ما بعد الزيارة والوداع.",
  "الركعة الأولى: تكبيرة الإحرام، ثم الفاتحة والسورة، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام. الركعة الثانية: الفاتحة والسورة، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم.",
  "الطهارة والوضوء، ثم قراءة نص الحرز أو العوذة بيقين وتوكل على الله تعالى للحفظ والتحصين.",
  "الجلوس في موضع هادئ أو بعد صلاة ركعتين، وقراءة فقرات المناجاة بتأمل وتضرع وانقطاع إلى الله تعالى.",
  "تكبير الله ثلاثاً، ثم تسبيح السيدة الزهراء عليها السلام (٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)، ثم قراءة نص التعقيب المأثور.",
  "استحضار عظمة الله تعالى وترديد التسبيحات والتهليلات بالعدد الوارد مع التدبر.",
  "الوضوء واستقبال القبلة، ثم قراءة الدعاء الوارد والتوسل قبل الأخذ بالاستخارة وفق الكيفية المذكورة في النص."
]);
const PENDING_GUIDE_PERFORMANCE_NOTICE =
  "كيفية الأداء التفصيلية لهذا العمل قيد التحقيق والمراجعة من كتاب مفاتيح الجنان، ويُرجى الرجوع إلى النص المأثور أعلاه والعمل بما ورد فيه.";

function isDefaultGuideWaking(text) {
  return typeof text === "string" && text.trim() === DEFAULT_GUIDE_WAKING;
}

function isDefaultGuideClosing(text) {
  return typeof text === "string" && text.trim() === DEFAULT_GUIDE_CLOSING;
}

function isBoilerplateGuidePerformance(text) {
  return typeof text === "string" && BOILERPLATE_GUIDE_PERFORMANCES.has(text.trim());
}

function getItemSteps(it) {
  const merged = getMergedItem(it);
  if (isStructuralNote(merged)) return [];
  const g = merged.guide || {};
  const isPrayer = shouldIncludeWuduForItem(merged);
  const steps = [];
  if (typeof merged.fadila === "string" && merged.fadila.trim()) {
    steps.push({ title: getFadilaHeading(merged.type), text: merged.fadila.trim() });
  }
  const hasDetailPayload = Object.prototype.hasOwnProperty.call(merged, "arabic_text");
  const missingText = (hasDetailPayload || isPendingTextPractice(merged)) && !hasArabicText(merged);
  const rawPerf = typeof g.performance === "string" ? g.performance.trim() : "";
  let perfText = rawPerf || PENDING_GUIDE_PERFORMANCE_NOTICE;
  if (missingText && (perfText.includes("قراءة النص الوارد") || isBoilerplateGuidePerformance(perfText))) {
    perfText = "النص العربي الكامل لهذا العمل قيد التحقيق والإضافة، ويمكن مراجعته في كتاب مفاتيح الجنان إلى حين اكتماله.";
  } else if (isBoilerplateGuidePerformance(perfText)) {
    perfText = PENDING_GUIDE_PERFORMANCE_NOTICE;
  }
  const wakingText = typeof g.waking === "string" ? g.waking.trim() : "";
  if (isPrayer || (wakingText && !isDefaultGuideWaking(wakingText))) {
    steps.push({ title: "النهوض والاستعداد", text: wakingText || "الاستعداد والتهيؤ بسكينة وطمأنينة." });
  }
  steps.push(
    { title: "النية واستقبال القبلة", text: buildNiyyahText(merged) },
    { title: "كيفية الأداء", text: perfText }
  );
  const closingText = typeof g.closing === "string" ? g.closing.trim() : "";
  if (isPrayer || (closingText && !isDefaultGuideClosing(closingText))) {
    steps.push({ title: "التعقيب والختام", text: closingText || "الصلاة على محمد وآل محمد والدعاء بالقبول." });
  }
  if (merged.after_ziyarah) {
    steps.push({ title: "دعاء ما بعد الزيارة والوداع", text: merged.after_ziyarah });
  }
  return steps;
}

const PRAYER_STATION_IDS = new Set([
  "nafila_fajr", "shuruq", "nafila_dhuhr", "nafila_asr",
  "nafila_maghrib", "ghufayla", "watira", "layl"
]);

function shouldIncludeWuduForItem(it) {
  if (!it) return false;
  if (typeof it.requires_wudu === "boolean") return it.requires_wudu;
  const t = typeof it.type === "string" ? it.type.trim() : "";
  return t === "صلوات ركعتية" || t === "صلوات ركعتية (نماز)";
}

function shouldIncludeWuduForStation(st) {
  if (!st) return false;
  if (st.rawItem) return shouldIncludeWuduForItem(st.rawItem);
  return st.category === "prayer" || PRAYER_STATION_IDS.has(st.id);
}

function getAccordionItems(steps, opts = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const includeWudu = opts.includeWudu !== false;
  if (!includeWudu) {
    return steps.map((st, idx) => ({
      title: st.title,
      icon: idx === 0 ? "accessibility_new" : (idx === steps.length - 1 ? "task_alt" : "menu_book"),
      body: `<p>${st.text}</p>`
    }));
  }
  const wuduItem = {
    title: "الوضوء الكامل خطوة بخطوة",
    icon: "water_drop",
    body: `<ol>${WUDU_STEPS.map(s => `<li>${s}</li>`).join("")}</ol>`
  };
  return [
    { title: steps[0]?.title || "النهوض والاستعداد", icon: "accessibility_new", body: `<p>${steps[0]?.text || ""}</p>` },
    wuduItem,
    ...steps.slice(1).map((st, idx) => ({
      title: st.title,
      icon: idx === steps.length - 2 ? "task_alt" : "menu_book",
      body: `<p>${st.text}</p>`
    }))
  ];
}

function getItemAccordionCount(it) {
  if (isStructuralNote(it)) return 0;
  return getAccordionItems(getItemSteps(it), { includeWudu: shouldIncludeWuduForItem(it) }).length;
}

/* Contextual Tasbih Presets & Counter Engine */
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
    const raw = localStorage.getItem(TASBIH_STATE_KEY);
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

function selectTasbihPreset(presetId, { forceReset = true } = {}) {
  if (!TASBIH_PRESETS[presetId]) return;
  const samePreset = state.tasbih.presetId === presetId;
  if (!samePreset || forceReset || state.tasbih.completed) {
    state.tasbih = {
      presetId,
      stage: 0,
      count: 0,
      completed: false,
      customTarget: state.tasbih.customTarget,
      haptic: state.tasbih.haptic !== false
    };
    saveTasbihState();
  }
  syncTasbihFabBadge();
  renderTasbihUI();
}

function setTasbihCustomTarget(rawVal) {
  const str = String(rawVal ?? "").trim();
  if (!str) {
    state.tasbih.customTarget = null;
    state.tasbih.completed = false;
  } else {
    const num = Number.parseInt(str, 10);
    if (Number.isInteger(num) && num > 0) {
      const clamped = Math.min(10000, num);
      state.tasbih.customTarget = clamped;
      state.tasbih.completed = state.tasbih.presetId === "custom" && state.tasbih.count >= clamped;
    }
  }
  saveTasbihState();
  renderTasbihUI();
}

function tapTasbih() {
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    return { event: "already_complete", ...info };
  }
  state.tasbih.count += 1;
  let event = "tap";

  if (info.target && state.tasbih.count >= info.target) {
    if (info.stageIndex < info.preset.stages.length - 1) {
      state.tasbih.stage = info.stageIndex + 1;
      state.tasbih.count = 0;
      event = "stage";
      vibrateTasbih("stage");
      const nextStage = info.preset.stages[state.tasbih.stage];
      announceStatus(`الانتقال إلى ${nextStage.label} (${nextStage.target} مرة)`);
    } else {
      state.tasbih.count = info.target;
      state.tasbih.completed = true;
      event = "complete";
      vibrateTasbih("complete");
      announceStatus(info.preset.completeMsg);
    }
  } else {
    vibrateTasbih("tap");
  }

  if (typeof recordWorshipDhikr === "function") {
    recordWorshipDhikr(1, event === "complete");
  }
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  if (typeof renderTrackerHistory === "function" && state.renderedTabs && state.renderedTabs.tracker) {
    renderTrackerHistory();
  }
  return { event, ...getTasbihStageInfo(state.tasbih) };
}

function undoTasbih() {
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    state.tasbih.completed = false;
    state.tasbih.count = Math.max(0, state.tasbih.count - 1);
  } else if (state.tasbih.count > 0) {
    state.tasbih.count -= 1;
  } else if (state.tasbih.stage > 0) {
    state.tasbih.stage -= 1;
    const prevTarget = info.preset.stages[state.tasbih.stage].target || 1;
    state.tasbih.count = Math.max(0, prevTarget - 1);
  } else {
    return;
  }
  if (typeof recordWorshipDhikr === "function") {
    recordWorshipDhikr(-1, false);
  }
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  if (typeof renderTrackerHistory === "function" && state.renderedTabs && state.renderedTabs.tracker) {
    renderTrackerHistory();
  }
}

function resetTasbih() {
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  announceStatus("تم تصفير عداد التسبيح");
}

function renderTasbihSurface(prefix) {
  const id = name => $(`#${prefix}${name}`);
  const presetList = id("PresetList");
  const stagesEl = id("Stages");
  const customRow = id("CustomRow");
  const customInput = id("CustomTargetInput");
  const completeBanner = id("CompleteBanner");
  const completeMsg = id("CompleteMsg");
  const dhikrLabel = id("DhikrLabel");
  const tapBtn = id("TapBtn");
  const countMain = id("CountMain");
  const countSub = id("CountSub");
  const tapHint = id("TapHint");
  const totalLine = id("TotalLine");
  const ringFill = id("RingFill");
  const undoBtn = id("UndoBtn");
  const hapticToggle = id("HapticToggle");
  const dailyTotalPill = id("DailyTotal");
  if (!presetList || !tapBtn) return;

  const info = getTasbihStageInfo(state.tasbih);
  const { preset, stageIndex, stage, target, totalTarget, totalCount } = info;

  presetList.innerHTML = TASBIH_PRESET_ORDER.map(pid => {
    const p = TASBIH_PRESETS[pid];
    const active = p.id === preset.id;
    const presetAria = buildAccessibleButtonLabel([p.name, p.shortTag], "اختيار صيغة التسبيح");
    return `<button type="button" class="tasbih-preset-btn sl" data-tasbih-preset="${p.id}" aria-pressed="${active}" aria-label="${presetAria}"><span>${p.name}</span> <span class="tasbih-preset-tag">${p.shortTag}</span></button>`;
  }).join("");
  $$(".tasbih-preset-btn", presetList).forEach(btn => {
    btn.onclick = () => selectTasbihPreset(btn.dataset.tasbihPreset, { forceReset: true });
  });

  if (preset.stages.length > 1) {
    stagesEl.hidden = false;
    stagesEl.innerHTML = preset.stages.map((s, idx) => {
      const isDone = state.tasbih.completed || idx < stageIndex;
      const isActive = !state.tasbih.completed && idx === stageIndex;
      const stageDoneCount = isDone ? s.target : (isActive ? state.tasbih.count : 0);
      return `<div class="tasbih-stage-pill${isDone ? " done" : (isActive ? " active" : "")}"><span>${s.label}</span><span class="tasbih-stage-num">${stageDoneCount}/${s.target}</span></div>`;
    }).join("");
  } else {
    stagesEl.hidden = true;
    stagesEl.innerHTML = "";
  }

  customRow.hidden = preset.id !== "custom";
  if (preset.id === "custom" && customInput && document.activeElement !== customInput) {
    customInput.value = state.tasbih.customTarget ? String(state.tasbih.customTarget) : "";
  }

  completeBanner.hidden = !state.tasbih.completed;
  if (completeMsg) completeMsg.textContent = preset.completeMsg;

  const countStr = String(state.tasbih.count);
  const subStr = target ? `من ${target}` : "عدّ حر";
  const hintStr = state.tasbih.completed ? "اكتمل الذكر" : "اضغط للتسبيح";
  dhikrLabel.textContent = stage.label;
  countMain.textContent = countStr;
  countSub.textContent = subStr;
  tapHint.textContent = hintStr;
  tapBtn.classList.toggle("is-complete", state.tasbih.completed);
  tapBtn.setAttribute("aria-label", buildAccessibleButtonLabel(
    [countStr, subStr, hintStr],
    state.tasbih.completed ? `اكتمل ${stage.label}` : `تسبيح ${stage.label}`
  ));

  if (preset.stages.length > 1 && totalTarget) {
    totalLine.hidden = false;
    totalLine.textContent = `المجموع الكلي: ${totalCount} / ${totalTarget}`;
  } else {
    totalLine.hidden = true;
    totalLine.textContent = "";
  }

  if (ringFill) {
    const circumference = 534.07;
    const ratio = target ? Math.min(1, state.tasbih.count / target) : 0;
    ringFill.setAttribute("stroke-dashoffset", String((circumference * (1 - ratio)).toFixed(2)));
  }

  if (undoBtn) {
    undoBtn.disabled = totalCount === 0 && !state.tasbih.completed;
  }

  if (hapticToggle) {
    hapticToggle.checked = state.tasbih.haptic !== false;
  }

  if (dailyTotalPill && typeof computeWorshipStreaks === "function") {
    const stats = computeWorshipStreaks(state.worshipHistory);
    dailyTotalPill.textContent = stats.todayTasbihSessions > 0
      ? `تسبيح اليوم: ${stats.todayDhikrTotal} (${stats.todayTasbihSessions} مكتمل)`
      : `تسبيح اليوم: ${stats.todayDhikrTotal}`;
  }
}

function renderTasbihUI() {
  renderTasbihSurface("tasbih");
  renderTasbihSurface("trackerTasbih");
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

function buildAccordionHtml(steps, progress = { done: false, steps: [] }, opts = {}) {
  const all = getAccordionItems(steps, opts);
  if (!all.length) return "";
  const doneSet = new Set(progress.steps || []);
  const launchHtml = opts.stationId ? buildTasbihLaunchButtonsHtml(opts.stationId) : "";
  const openFirst = opts.defaultOpenFirst !== undefined ? Boolean(opts.defaultOpenFirst) : !opts.collapseByDefault;
  return `<div class="acc-list">` + all.map((a, i) => {
    const checked = progress.done || doneSet.has(i);
    const isLastWithTasbih = Boolean(launchHtml && i === all.length - 1);
    const expanded = (openFirst && i === 0) || isLastWithTasbih;
    return `
    <div class="acc-item${expanded ? " open" : ""}${checked ? " step-done" : ""}" data-step-index="${i}">
      <div class="acc-head">
        <button type="button" class="acc-check sl" role="checkbox" aria-checked="${checked}" aria-label="تحديد الخطوة ${i + 1}: ${a.title}" data-step-index="${i}">
          <span class="step-box">${checked ? ic("check", "s16") : ""}</span>
        </button>
        <button type="button" class="acc-toggle sl" id="accToggle-${i}" aria-expanded="${expanded}" aria-controls="accPanel-${i}">
          <span class="acc-head-l">${ic(a.icon, "s18")}<span class="acc-step-title">${i + 1}. ${a.title}</span></span>
          ${ic("expand_more", "s18 acc-chevron")}
        </button>
      </div>
      <div class="acc-panel" id="accPanel-${i}" role="region" aria-labelledby="accToggle-${i}">${a.body}${isLastWithTasbih ? launchHtml : ""}</div>
    </div>
  `;
  }).join("") + `</div>`;
}

function buildModalProgressBarHtml(progress, totalSteps) {
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  return `
    <div class="dlg-prog-bar">
      <div class="dlg-prog-meta">
        <span>تقدم الخطوات:</span>
        <strong id="dlgProgText" class="dlg-prog-text">${checkedCount}/${totalSteps}</strong>
      </div>
      <button type="button" class="btn dlg-complete-btn sl" id="dlgCompleteAllBtn" aria-pressed="${progress.done}">
        ${ic(progress.done ? "check_circle-fill" : "check_circle", "s16")}
        <span id="dlgCompleteAllLabel" class="dlg-complete-label">${progress.done ? "تم الإتمام" : "إتمام الكل"}</span>
      </button>
    </div>
  `;
}

function syncModalProgressUI(progress, totalSteps, container = $("#dlgBody")) {
  if (!container) return;
  const checkedCount = progress.done ? totalSteps : progress.steps.length;
  const doneSet = new Set(progress.steps || []);
  const progText = $(".dlg-prog-text", container) || $("#dlgProgText");
  if (progText) progText.textContent = `${checkedCount}/${totalSteps}`;

  const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
  if (completeBtn) {
    completeBtn.setAttribute("aria-pressed", String(progress.done));
    setSvgIcon($(".ms", completeBtn), progress.done ? "check_circle-fill" : "check_circle");
    const lbl = $(".dlg-complete-label", completeBtn) || $("#dlgCompleteAllLabel");
    if (lbl) lbl.textContent = progress.done ? "تم الإتمام" : "إتمام الكل";
  }

  $$(".acc-item[data-step-index]", container).forEach(item => {
    const idx = parseInt(item.dataset.stepIndex, 10);
    const checked = progress.done || doneSet.has(idx);
    item.classList.toggle("step-done", checked);
    const chk = $(".acc-check", item);
    if (chk) {
      chk.setAttribute("aria-checked", String(checked));
      const box = $(".step-box", chk);
      if (box) box.innerHTML = checked ? ic("check", "s16") : "";
    }
  });
}

function syncProgressViews(dateKey) {
  const todayKey = getHijriDateKey(state.hijri);
  if (dateKey === todayKey) {
    refreshWorshipProgressUI();
    if (state.renderedTabs.tracker) renderTrackerTab();
    else state.dirtyTabs.tracker = true;
    if (state.renderedTabs.other) renderOtherDeeds();
    else state.dirtyTabs.other = true;
    if (state.renderedTabs.library) renderLibraryTab();
    else state.dirtyTabs.library = true;
  }
  if (state.renderedTabs.calendar) {
    renderCalendar();
    if (state.selectedDay && dateKey === getHijriDateKey(state.selectedDay)) {
      renderDayOccasions();
    }
  } else {
    state.dirtyTabs.calendar = true;
  }
}

function bindModalChecklistHandlers(container = $("#dlgBody"), ctx = state.activeModal) {
  if (!ctx || !container) return;

  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });

  $$(".acc-check", container).forEach(btn => {
    btn.onclick = () => {
      const stepIndex = parseInt(btn.dataset.stepIndex, 10);
      const nextChecked = btn.getAttribute("aria-checked") !== "true";
      const res = setStepChecked(ctx.dateKey, ctx.itemId, stepIndex, nextChecked, ctx.totalSteps);
      syncModalProgressUI(res, ctx.totalSteps, container);
      syncProgressViews(ctx.dateKey);
      if (res.justCompleted) toast(`تم إتمام «${ctx.title}»`);
    };
  });

  const completeBtn = $(".dlg-complete-btn", container) || $("#dlgCompleteAllBtn");
  if (completeBtn) {
    completeBtn.onclick = () => {
      const res = toggleItemCompleteAll(ctx.dateKey, ctx.itemId, ctx.totalSteps);
      syncModalProgressUI(res, ctx.totalSteps, container);
      syncProgressViews(ctx.dateKey);
      const msg = res.done ? `تم إتمام «${ctx.title}»` : `تم إلغاء إتمام «${ctx.title}»`;
      toast(msg);
      announceStatus(msg);
    };
  }

  $$(".tasbih-launch-btn", container).forEach(btn => {
    btn.onclick = () => {
      openTasbihInTracker(btn.dataset.tasbihPreset);
    };
  });

  bindModalQiblaLauncher(container);
}

/* Interactive Qibla Compass Helpers, Dialog & Orientation Lifecycle */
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
  return normalizeAngle(AstroEngine.computeQibla(latNum, lngNum));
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

function getScreenOrientationAngle() {
  if (
    typeof screen !== "undefined" &&
    screen &&
    screen.orientation &&
    typeof screen.orientation.angle === "number" &&
    Number.isFinite(screen.orientation.angle)
  ) {
    return screen.orientation.angle;
  }
  return 0;
}

function extractCompassHeading(event, screenAngle = 0) {
  if (!event || typeof event !== "object") return null;
  if (typeof event.webkitCompassHeading === "number" && Number.isFinite(event.webkitCompassHeading)) {
    return normalizeAngle(event.webkitCompassHeading);
  }
  if (typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
    const offset = Number.isFinite(Number(screenAngle)) ? Number(screenAngle) : 0;
    return normalizeAngle(360 - event.alpha + offset);
  }
  return null;
}

function smoothHeadingAngle(prevDeg, targetDeg, alpha = 0.22) {
  const target = normalizeAngle(targetDeg);
  if (prevDeg === null || prevDeg === undefined || !Number.isFinite(Number(prevDeg))) {
    return target;
  }
  const factor = Math.max(0.05, Math.min(1, Number(alpha) || 0.22));
  return normalizeAngle(Number(prevDeg) + shortestAngleDelta(prevDeg, target) * factor);
}

function isQiblaAligned(headingDeg, qiblaBearing, thresholdDeg = QIBLA_ALIGNMENT_THRESHOLD_DEG) {
  if (headingDeg === null || headingDeg === undefined || !Number.isFinite(Number(headingDeg))) {
    return false;
  }
  return Math.abs(shortestAngleDelta(headingDeg, qiblaBearing)) <= thresholdDeg;
}

function needsIosOrientationPermission() {
  return (
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof DeviceOrientationEvent.requestPermission === "function"
  );
}

const qiblaRuntime = {
  active: false,
  mode: "static",
  bearing: 0,
  targetHeading: null,
  smoothedHeading: null,
  wasAligned: false,
  hasAbsolute: false,
  rafId: null,
  sensorTimeoutId: null,
  onAbsolute: null,
  onRelative: null,
  onScreenChange: null,
  screenAngle: 0
};

function stopQiblaCompass() {
  qiblaRuntime.active = false;
  if (qiblaRuntime.rafId !== null) {
    cancelAnimationFrame(qiblaRuntime.rafId);
    qiblaRuntime.rafId = null;
  }
  if (qiblaRuntime.sensorTimeoutId !== null) {
    clearTimeout(qiblaRuntime.sensorTimeoutId);
    qiblaRuntime.sensorTimeoutId = null;
  }
  if (qiblaRuntime.onAbsolute) {
    window.removeEventListener("deviceorientationabsolute", qiblaRuntime.onAbsolute);
    qiblaRuntime.onAbsolute = null;
  }
  if (qiblaRuntime.onRelative) {
    window.removeEventListener("deviceorientation", qiblaRuntime.onRelative);
    qiblaRuntime.onRelative = null;
  }
  if (qiblaRuntime.onScreenChange) {
    if (
      typeof screen !== "undefined" &&
      screen &&
      typeof screen.orientation?.removeEventListener === "function"
    ) {
      screen.orientation.removeEventListener("change", qiblaRuntime.onScreenChange);
    }
    qiblaRuntime.onScreenChange = null;
  }
  qiblaRuntime.targetHeading = null;
  qiblaRuntime.smoothedHeading = null;
  qiblaRuntime.wasAligned = false;
  qiblaRuntime.hasAbsolute = false;
}

function buildQiblaDialTicksSvg() {
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const isMajor = deg % 90 === 0;
    const isMedium = deg % 30 === 0;
    const rOuter = 103;
    const rInner = isMajor ? 91 : (isMedium ? 95 : 99);
    const cls = isMajor ? "qibla-tick qibla-tick-major" : (isMedium ? "qibla-tick qibla-tick-med" : "qibla-tick");
    ticks.push(
      `<line class="${cls}" x1="150" y1="${150 - rOuter}" x2="150" y2="${150 - rInner}" transform="rotate(${deg} 150 150)"/>`
    );
  }
  return ticks.join("");
}

function updateQiblaCompassVisuals() {
  if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  const wrap = $("#qiblaCompassWrap");
  const dialGroup = $("#qiblaDialGroup");
  const pointerGroup = $("#qiblaPointerGroup");
  const kaabaMarker = $("#qiblaKaabaMarker");
  const kaabaDegLabel = $("#qiblaKaabaDegLabel");
  const headingValEl = $("#qiblaHeadingVal");
  const headingCardEl = $("#qiblaHeadingCardinal");
  const modePill = $("#qiblaModePill");
  const bearing = qiblaRuntime.bearing;
  const isLive = qiblaRuntime.mode === "live" && qiblaRuntime.smoothedHeading !== null;
  const activeHeading = isLive ? normalizeAngle(qiblaRuntime.smoothedHeading) : 0;
  const dialAngle = -activeHeading;

  if (pointerGroup) {
    pointerGroup.setAttribute("transform", `rotate(${bearing.toFixed(2)} 150 150)`);
    pointerGroup.dataset.bearing = bearing.toFixed(1);
  }
  if (dialGroup) {
    dialGroup.setAttribute("transform", `rotate(${dialAngle.toFixed(2)} 150 150)`);
    dialGroup.dataset.heading = activeHeading.toFixed(1);
  }
  if (kaabaMarker) {
    const counterAngle = -(bearing + dialAngle);
    kaabaMarker.setAttribute("transform", `translate(150 36) rotate(${counterAngle.toFixed(2)})`);
  }
  if (kaabaDegLabel) {
    kaabaDegLabel.textContent = formatQiblaDegreeText(bearing);
  }
  if (headingValEl) {
    headingValEl.textContent = formatQiblaDegreeText(activeHeading);
    headingValEl.dataset.headingExact = activeHeading.toFixed(2);
  }
  if (headingCardEl) {
    headingCardEl.textContent = getArabicCardinalDirection(activeHeading);
  }

  const aligned = isLive && isQiblaAligned(activeHeading, bearing, QIBLA_ALIGNMENT_THRESHOLD_DEG);
  if (wrap) wrap.classList.toggle("is-aligned", aligned);

  if (aligned && !qiblaRuntime.wasAligned && typeof announceStatus === "function") {
    announceStatus("أنت متجه نحو القبلة");
  }
  qiblaRuntime.wasAligned = aligned;

  if (modePill && isLive) {
    modePill.textContent = aligned ? "أنت متجه نحو القبلة" : "بوصلة حية — وجّه السهم نحو الكعبة";
    modePill.className = "qibla-align-pill " + (aligned ? "is-aligned" : "is-live");
  }
}

function scheduleQiblaFrame() {
  if (!qiblaRuntime.active || qiblaRuntime.rafId !== null) return;
  qiblaRuntime.rafId = requestAnimationFrame(() => {
    qiblaRuntime.rafId = null;
    if (!qiblaRuntime.active || !state.qiblaDialogOpen || $("#modalRoot").hidden) return;
    if (qiblaRuntime.targetHeading !== null) {
      qiblaRuntime.smoothedHeading = smoothHeadingAngle(
        qiblaRuntime.smoothedHeading,
        qiblaRuntime.targetHeading,
        0.24
      );
      updateQiblaCompassVisuals();
      if (Math.abs(shortestAngleDelta(qiblaRuntime.smoothedHeading, qiblaRuntime.targetHeading)) > 0.25) {
        scheduleQiblaFrame();
      }
    }
  });
}

function setQiblaSensorMode(mode, noticeText = "") {
  qiblaRuntime.mode = mode;
  const modePill = $("#qiblaModePill");
  const noticeBox = $("#qiblaNoticeBox");
  const noticeEl = $("#qiblaNoticeText");
  const enableBtn = $("#qiblaEnableSensorBtn");
  const compassWrap = $("#qiblaCompassWrap");

  if (compassWrap) {
    compassWrap.dataset.mode = mode;
    if (mode !== "live") compassWrap.classList.remove("is-aligned");
  }
  if (enableBtn) {
    enableBtn.hidden = mode !== "ios-permission";
  }
  if (modePill) {
    if (mode === "live") {
      modePill.textContent = "بوصلة حية — وجّه الجهاز نحو الرمز";
      modePill.className = "qibla-align-pill is-live";
    } else if (mode === "ios-permission") {
      modePill.textContent = "زاوية ثابتة — بانتظار إذن المستشعر";
      modePill.className = "qibla-align-pill";
    } else if (mode === "waiting") {
      modePill.textContent = "جارٍ قراءة مستشعر الاتجاه...";
      modePill.className = "qibla-align-pill";
    } else {
      modePill.textContent = "اتجاه ثابت بالنسبة للشمال";
      modePill.className = "qibla-align-pill";
    }
  }
  if (noticeBox && noticeEl) {
    if (noticeText) {
      noticeEl.textContent = noticeText;
      noticeBox.hidden = false;
    } else {
      noticeBox.hidden = true;
    }
  }
  updateQiblaCompassVisuals();
}

function handleQiblaOrientationEvent(event, isAbsoluteStream) {
  if (!qiblaRuntime.active || !state.qiblaDialogOpen || $("#modalRoot").hidden) return;
  const isAbs = isAbsoluteStream || event.absolute === true || typeof event.webkitCompassHeading === "number";
  if (isAbs) {
    qiblaRuntime.hasAbsolute = true;
  } else if (qiblaRuntime.hasAbsolute) {
    return;
  }

  const heading = extractCompassHeading(event, qiblaRuntime.screenAngle);
  if (heading === null) return;

  if (qiblaRuntime.sensorTimeoutId !== null) {
    clearTimeout(qiblaRuntime.sensorTimeoutId);
    qiblaRuntime.sensorTimeoutId = null;
  }
  qiblaRuntime.targetHeading = heading;
  if (qiblaRuntime.mode !== "live") {
    setQiblaSensorMode("live", "");
  }
  if (qiblaRuntime.smoothedHeading === null) {
    qiblaRuntime.smoothedHeading = heading;
    updateQiblaCompassVisuals();
  } else {
    scheduleQiblaFrame();
  }
}

function attachQiblaOrientationListeners() {
  stopQiblaCompass();
  qiblaRuntime.active = true;
  qiblaRuntime.screenAngle = getScreenOrientationAngle();
  qiblaRuntime.onAbsolute = e => handleQiblaOrientationEvent(e, true);
  qiblaRuntime.onRelative = e => handleQiblaOrientationEvent(e, false);
  qiblaRuntime.onScreenChange = () => {
    qiblaRuntime.screenAngle = getScreenOrientationAngle();
  };

  window.addEventListener("deviceorientationabsolute", qiblaRuntime.onAbsolute);
  window.addEventListener("deviceorientation", qiblaRuntime.onRelative);
  if (
    typeof screen !== "undefined" &&
    screen &&
    typeof screen.orientation?.addEventListener === "function"
  ) {
    screen.orientation.addEventListener("change", qiblaRuntime.onScreenChange);
  }

  setQiblaSensorMode("waiting", "");
  qiblaRuntime.sensorTimeoutId = setTimeout(() => {
    qiblaRuntime.sensorTimeoutId = null;
    if (!qiblaRuntime.active || qiblaRuntime.mode === "live") return;
    setQiblaSensorMode(
      "static",
      "الدوران المباشر غير متاح على هذا الجهاز — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
  }, QIBLA_SENSOR_TIMEOUT_MS);
}

function startQiblaSensor() {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
    setQiblaSensorMode(
      "static",
      "هذا المتصفح لا يدعم مستشعر البوصلة — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
    return;
  }
  if (needsIosOrientationPermission()) {
    setQiblaSensorMode(
      "ios-permission",
      "لتفعيل الدوران الحي للبوصلة على جهازك، اضغط على زر «تفعيل البوصلة الحية» أدناه."
    );
    return;
  }
  attachQiblaOrientationListeners();
}

function requestIosQiblaPermission() {
  if (!needsIosOrientationPermission()) {
    attachQiblaOrientationListeners();
    return;
  }
  try {
    Promise.resolve(DeviceOrientationEvent.requestPermission())
      .then(result => {
        if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
        if (result === "granted") {
          attachQiblaOrientationListeners();
          announceStatus("تم تفعيل مستشعر البوصلة الحية");
        } else {
          setQiblaSensorMode(
            "static",
            "تم رفض إذن مستشعر الاتجاه — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
          );
          announceStatus("تم التبديل إلى عرض اتجاه القبلة الثابت");
        }
      })
      .catch(() => {
        if (!state.qiblaDialogOpen || $("#modalRoot").hidden) return;
        setQiblaSensorMode(
          "static",
          "تعذر تفعيل مستشعر الاتجاه — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
        );
      });
  } catch {
    setQiblaSensorMode(
      "static",
      "تعذر تفعيل مستشعر الاتجاه — يُعرض اتجاه القبلة الثابت بالنسبة للشمال الحقيقي."
    );
  }
}

function refreshQiblaLocationUI() {
  const bearing = computeQiblaBearing(state.coords.lat, state.coords.lng);
  const cardinal = getArabicCardinalDirection(bearing);
  qiblaRuntime.bearing = bearing;

  const degEl = $("#qiblaDegreeVal");
  const cardEl = $("#qiblaCardinalVal");
  const svgEl = $("#qiblaCompassSvg");

  if (degEl) {
    degEl.textContent = formatQiblaDegreeText(bearing);
    degEl.dataset.bearingExact = bearing.toFixed(2);
  }
  if (cardEl) cardEl.textContent = cardinal;
  if (svgEl) {
    svgEl.setAttribute("aria-label", `بوصلة اتجاه القبلة بزاوية ${formatQiblaDegreeText(bearing)} ${cardinal}`);
  }

  updateQiblaCompassVisuals();
}

function syncQiblaInlineUI() {
  const dlgBtn = $("#dlgQiblaBtn");
  if (!dlgBtn || $("#modalRoot").hidden) return;
  const summary = formatQiblaBearingSummary(
    state.coords.lat,
    state.coords.lng,
    state.location && state.location.source ? state.location.source : "default"
  );
  const dlgArrow = $("#dlgQiblaArrow");
  const dlgCard = $("#dlgQiblaCardinal");
  if (dlgArrow) {
    dlgArrow.style.transform = `rotate(${summary.bearing.toFixed(1)}deg)`;
    dlgArrow.dataset.bearing = summary.bearing.toFixed(1);
  }
  if (dlgCard) {
    dlgCard.textContent = summary.cardinal;
  }
  dlgBtn.setAttribute("aria-label", `بوصلة اتجاه القبلة (${summary.cardinal}) — فتح البوصلة`);
}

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

function bindModalQiblaLauncher(container = $("#dlgBody")) {
  const btn = (container && $(".qibla-launch-btn", container)) || $("#dlgQiblaBtn");
  if (btn) {
    btn.onclick = () => openQiblaDialog({ triggerEl: btn });
  }
}

function openQiblaDialog({ triggerEl = null } = {}) {
  resetSharedModalState("qiblaDialogOpen");

  const bearing = computeQiblaBearing(state.coords.lat, state.coords.lng);
  const cardinal = getArabicCardinalDirection(bearing);
  const degText = formatQiblaDegreeText(bearing);
  qiblaRuntime.bearing = bearing;
  qiblaRuntime.wasAligned = false;

  $("#dlgTitle").textContent = "بوصلة اتجاه القبلة";
  $("#dlgBody").innerHTML = `<div class="qibla-shell" id="qiblaDialogShell">
<div class="qibla-compass-wrap" id="qiblaCompassWrap" data-mode="static">
<div class="qibla-svg-stage">
<svg class="qibla-compass-svg" id="qiblaCompassSvg" viewBox="0 0 300 300" role="img" aria-label="بوصلة اتجاه القبلة بزاوية ${degText} ${cardinal}">
<circle class="qibla-ring-outer" cx="150" cy="150" r="104"/>
<circle class="qibla-ring-inner" cx="150" cy="150" r="66"/>
<g class="qibla-dial-group" id="qiblaDialGroup" data-heading="0.0" transform="rotate(0 150 150)">
${buildQiblaDialTicksSvg()}
<text class="qibla-cardinal qibla-cardinal-n" x="150" y="78">شمال</text>
<text class="qibla-cardinal" x="222" y="150">شرق</text>
<text class="qibla-cardinal" x="150" y="222">جنوب</text>
<text class="qibla-cardinal" x="78" y="150">غرب</text>
<g class="qibla-pointer-group" id="qiblaPointerGroup" data-bearing="${bearing.toFixed(1)}" transform="rotate(${bearing.toFixed(2)} 150 150)">
<line class="qibla-bearing-ray" x1="150" y1="150" x2="150" y2="52"/>
<g class="qibla-kaaba-marker" id="qiblaKaabaMarker" transform="translate(150 36) rotate(${(-bearing).toFixed(2)})">
<rect class="qibla-kaaba-pill" x="-23" y="-28" width="46" height="15" rx="7.5"/>
<text class="qibla-kaaba-deg" id="qiblaKaabaDegLabel" x="0" y="-20">${degText}</text>
<circle class="qibla-kaaba-halo" cx="0" cy="0" r="14"/>
<rect class="qibla-kaaba-badge" x="-8" y="-8" width="16" height="16" rx="2.5"/>
<rect class="qibla-kaaba-band" x="-7.5" y="-4" width="15" height="2.6"/>
<rect class="qibla-kaaba-door" x="1.5" y="1" width="3.5" height="5.5" rx="0.6"/>
</g>
</g>
</g>
<g class="qibla-heading-arrow" id="qiblaHeadingArrow">
<polygon class="qibla-top-marker" points="150,42 145,51 155,51"/>
<line class="qibla-heading-tail" x1="150" y1="150" x2="150" y2="178"/>
<line class="qibla-heading-shaft" x1="150" y1="150" x2="150" y2="96"/>
<polygon class="qibla-heading-head" points="150,82 142,100 150,95 158,100"/>
<circle class="qibla-hub" cx="150" cy="150" r="7.5"/>
<circle class="qibla-hub-core" cx="150" cy="150" r="3"/>
</g>
</svg>
</div>
<div class="qibla-metrics-grid">
<div class="qibla-metric-card is-qibla">
<span class="qibla-metric-label">اتجاه القبلة</span>
<span class="qibla-degree-val" id="qiblaDegreeVal" data-bearing-exact="${bearing.toFixed(2)}">${degText}</span>
<span class="qibla-cardinal-val" id="qiblaCardinalVal">${cardinal}</span>
</div>
<div class="qibla-metric-card is-heading">
<span class="qibla-metric-label">اتجاهك الحالي</span>
<span class="qibla-heading-val" id="qiblaHeadingVal" data-heading-exact="0.00">0.0°</span>
<span class="qibla-heading-cardinal" id="qiblaHeadingCardinal">الشمال</span>
</div>
</div>
<div class="qibla-status-row">
<span class="qibla-align-pill" id="qiblaModePill" role="status" aria-live="polite">اتجاه ثابت بالنسبة للشمال</span>
</div>
</div>
<div class="qibla-notice" id="qiblaNoticeBox" role="status" hidden>${ic("info", "s18")}<span id="qiblaNoticeText"></span></div>
<button type="button" class="btn sl qibla-sensor-btn" id="qiblaEnableSensorBtn" hidden>${ic("explore", "s18")}<span>تفعيل البوصلة الحية</span></button>
</div>`;

  refreshQiblaLocationUI();

  const enableBtn = $("#qiblaEnableSensorBtn");
  if (enableBtn) enableBtn.onclick = () => requestIosQiblaPermission();

  showModal(triggerEl);
  startQiblaSensor();
}

if ($("#qiblaBtn")) {
  $("#qiblaBtn").onclick = () => openQiblaDialog({ triggerEl: $("#qiblaBtn") });
}

/* ARIA Dialog Controller (shared by #modalRoot, #catModalRoot, and #tasbihModalRoot) */
const FOCUSABLE_SEL = 'button:not([disabled]):not([hidden]), a[href], area[href], input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]):not([hidden]), summary:not([hidden]), [tabindex]:not([tabindex="-1"]):not([hidden])';
let modalTriggerEl = null;
let catModalTriggerEl = null;
let tasbihTriggerEl = null;
let qadaTriggerEl = null;

function syncTasbihFabVisibility({ overlayOpen = null, inputFocused = null } = {}) {
  const fab = $("#tasbihFab");
  if (!fab) return;
  const hasOverlay = overlayOpen !== null ? Boolean(overlayOpen) : isAnyOverlayOpen();
  const hasFocusedInput = inputFocused !== null
    ? Boolean(inputFocused)
    : (tasbihFabInputFocused || isTextInputElement(document.activeElement));
  const shouldHide = state.activeTab === "tracker" || hasOverlay || hasFocusedInput;
  fab.hidden = shouldHide;
  if (shouldHide) {
    fab.classList.remove("is-scroll-hidden");
  }
}

function setBackgroundInert(isInert) {
  const header = $("header");
  const main = $("main");
  const fab = $("#tasbihFab");
  const bottomNav = $("#bottomNav");
  if (header) header.inert = isInert;
  if (main) main.inert = isInert;
  if (fab) fab.inert = isInert;
  if (bottomNav) bottomNav.inert = isInert;
  if (typeof document !== "undefined" && document.body) {
    document.body.style.overflow = isInert ? "hidden" : "";
  }
  syncTasbihFabVisibility({ overlayOpen: isInert || isAnyOverlayOpen() });
}

function openTasbihModal({ presetId = null, triggerEl = null } = {}) {
  closeHeaderPopovers();
  dismissToast();
  if (presetId && TASBIH_PRESETS[presetId]) {
    const shouldReset = state.tasbih.presetId !== presetId || state.tasbih.completed;
    selectTasbihPreset(presetId, { forceReset: shouldReset });
  } else {
    renderTasbihUI();
  }
  const root = $("#tasbihModalRoot");
  if (root.hidden) {
    tasbihTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : $("#tasbihFab"));
  }
  setBackgroundInert(true);
  const detailRoot = $("#modalRoot");
  if (detailRoot && !detailRoot.hidden) detailRoot.inert = true;
  root.hidden = false;
  const focusTarget = $("#tasbihTapBtn") || $("#tasbihDlgCloseBtn") || $("#tasbihModalDialog");
  if (focusTarget) focusTarget.focus();
}

function closeTasbihModal() {
  const root = $("#tasbihModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  const detailRoot = $("#modalRoot");
  if (detailRoot) detailRoot.inert = false;
  if (!isAnyOverlayOpen()) {
    setBackgroundInert(false);
  }
  const target = tasbihTriggerEl;
  tasbihTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#tasbihFab")) $("#tasbihFab").onclick = () => openTasbihModal({ triggerEl: $("#tasbihFab") });
if ($("#tasbihDlgCloseBtn")) $("#tasbihDlgCloseBtn").onclick = closeTasbihModal;
if ($("#tasbihModalScrim")) $("#tasbihModalScrim").onclick = closeTasbihModal;
if ($("#tasbihTapBtn")) $("#tasbihTapBtn").onclick = () => tapTasbih();
if ($("#tasbihUndoBtn")) $("#tasbihUndoBtn").onclick = () => undoTasbih();
if ($("#tasbihResetBtn")) $("#tasbihResetBtn").onclick = () => resetTasbih();
if ($("#tasbihCustomTargetInput")) {
  $("#tasbihCustomTargetInput").oninput = e => setTasbihCustomTarget(e.target.value);
}

if ($("#trackerTasbihTapBtn")) $("#trackerTasbihTapBtn").onclick = () => tapTasbih();
if ($("#trackerTasbihUndoBtn")) $("#trackerTasbihUndoBtn").onclick = () => undoTasbih();
if ($("#trackerTasbihResetBtn")) $("#trackerTasbihResetBtn").onclick = () => resetTasbih();
if ($("#trackerTasbihCustomTargetInput")) {
  $("#trackerTasbihCustomTargetInput").oninput = e => setTasbihCustomTarget(e.target.value);
}
if ($("#trackerTasbihHapticToggle")) {
  $("#trackerTasbihHapticToggle").onchange = e => setTasbihHaptic(e.target.checked);
}

function openTasbihInTracker(presetId) {
  closeModal();
  if (presetId && TASBIH_PRESETS[presetId]) {
    const shouldReset = state.tasbih.presetId !== presetId || state.tasbih.completed;
    selectTasbihPreset(presetId, { forceReset: shouldReset });
  }
  if (!$("#tab-tracker")) {
    window.location.href = "tracker.html#trackerTasbihCard";
    return;
  }
  renderTasbihUI();
  const card = $("#trackerTasbihCard");
  if (card && typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  const tapBtn = $("#trackerTasbihTapBtn");
  if (tapBtn) tapBtn.focus();
}

function getDialogFocusables(dlg) {
  if (!dlg) return [];
  return $$(FOCUSABLE_SEL, dlg).filter(el => {
    if (el.getClientRects().length === 0 || el.closest("[hidden]")) return false;
    const parentDetails = el.closest("details");
    if (parentDetails && !parentDetails.open) {
      return el.tagName === "SUMMARY" && el.parentElement === parentDetails;
    }
    return true;
  });
}

function isAnyOverlayOpen() {
  const rv = $("#readerView");
  const mr = $("#modalRoot");
  const cr = $("#catModalRoot");
  const tr = $("#tasbihModalRoot");
  const gs = $("#globalSearchModalRoot");
  const qr = $("#qadaModalRoot");
  return Boolean(
    (rv && !rv.hidden) ||
    (mr && !mr.hidden) ||
    (cr && !cr.hidden) ||
    (tr && !tr.hidden) ||
    (gs && !gs.hidden) ||
    (qr && !qr.hidden)
  );
}

function showModal(triggerEl, options = {}) {
  closeHeaderPopovers();
  if (!options.preserveToast) dismissToast();
  const root = $("#modalRoot");
  if (root.hidden) {
    modalTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }
  const rv = $("#readerView");
  if (rv && !rv.hidden) rv.inert = true;
  setBackgroundInert(true);
  root.hidden = false;
  const focusTarget = $("#dlgCloseBtn") || getDialogFocusables($("#modalDialog"))[0] || $("#modalDialog");
  if (focusTarget) focusTarget.focus();
}

function openCatModal() {
  closeHeaderPopovers();
  dismissToast();
  filterSheetDraft = {
    type: state.otherType || "الكل",
    tag: state.otherTag || "الكل"
  };
  renderFilterSheetOptions();
  const root = $("#catModalRoot");
  if (root.hidden) {
    catModalTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : $("#openCatsBtn");
  }
  setBackgroundInert(true);
  root.hidden = false;
  const activeBtn = $("#filterTypeList .filter-opt[aria-pressed='true']") || $("#mobileCatList .filter-opt[aria-pressed='true']") || $("#catDlgCloseBtn") || $("#catModalDialog");
  if (activeBtn) activeBtn.focus();
}

function closeCatModal(restoreFocus = true) {
  const root = $("#catModalRoot");
  if (root.hidden) return;
  root.hidden = true;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = catModalTriggerEl || $("#openCatsBtn");
  catModalTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#openCatsBtn")) $("#openCatsBtn").onclick = openCatModal;
if ($("#catDlgCloseBtn")) $("#catDlgCloseBtn").onclick = () => closeCatModal(true);
if ($("#catModalScrim")) $("#catModalScrim").onclick = () => closeCatModal(true);
if ($("#filterResetBtn")) {
  $("#filterResetBtn").onclick = () => {
    filterSheetDraft = { type: "الكل", tag: "الكل" };
    renderFilterSheetOptions();
  };
}
if ($("#filterApplyBtn")) {
  $("#filterApplyBtn").onclick = () => applyFilterSheet();
}

/* Global Search Modal (#globalSearchModalRoot) */
let globalSearchTriggerEl = null;
const MAFATIH_RECENT_SEARCHES_KEY = "mafatih_recent_searches_v1";
const MAX_RECENT_SEARCHES = 8;
const BODY_SEARCH_CHUNK_SIZE = 20;
let bodySearchScanToken = 0;
let activeBodyMatchesById = new Map();
let activeBodyScanQueryNorm = "";

function loadRecentSearches() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return [];
    const raw = localStorage.getItem(MAFATIH_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < parsed.length; i++) {
      const q = typeof parsed[i] === "string" ? parsed[i].trim() : "";
      const norm = normArSearch(q);
      if (!q || !norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(q);
      if (out.length >= MAX_RECENT_SEARCHES) break;
    }
    return out;
  } catch {
    return [];
  }
}

function saveRecentSearches(list) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return false;
    localStorage.setItem(MAFATIH_RECENT_SEARCHES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function addRecentSearch(query) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  const norm = normArSearch(trimmed);
  if (!trimmed || !norm) return state.recentSearches || [];
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = [trimmed, ...prev.filter(item => normArSearch(item) !== norm)].slice(0, MAX_RECENT_SEARCHES);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  return next;
}

function removeRecentSearch(query) {
  const norm = normArSearch(query);
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = prev.filter(item => normArSearch(item) !== norm);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  if (!next.length) hideRecentQueriesTray();
  if (typeof announceStatus === "function") {
    announceStatus(`تمت إزالة «${String(query || "").trim()}» من عمليات البحث الأخيرة`);
  }
  return next;
}

function clearAllRecentSearches() {
  state.recentSearches = [];
  saveRecentSearches([]);
  renderRecentQueriesTray();
  hideRecentQueriesTray();
  const inp = $("#globalSearchInput");
  if (inp && typeof inp.focus === "function") inp.focus();
  if (typeof announceStatus === "function") {
    announceStatus("تم مسح جميع عمليات البحث الأخيرة");
  }
}

function runRecentGlobalSearch(query) {
  const value = String(query || "").trim();
  if (!value) return;
  debouncedRenderGlobalSearch.cancel();
  state.globalSearch = value;
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  const inp = $("#globalSearchInput");
  if (inp) inp.value = value;
  if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
  addRecentSearch(value);
  hideRecentQueriesTray();
  renderGlobalSearchResults({ announce: true });
}

function renderRecentQueriesTray() {
  const listEl = $("#recentQueriesList");
  const tray = $("#recentQueriesTray");
  if (!listEl || !tray) return;
  const items = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  listEl.innerHTML = "";
  if (!items.length) {
    tray.hidden = true;
    return;
  }
  items.forEach(q => {
    const row = document.createElement("div");
    row.className = "recent-query-item";
    row.setAttribute("role", "listitem");

    const chipBtn = document.createElement("button");
    chipBtn.type = "button";
    chipBtn.className = "recent-query-chip sl";
    chipBtn.dataset.query = q;
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;
    chipBtn.onclick = () => runRecentGlobalSearch(q);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-query-remove sl";
    removeBtn.setAttribute("aria-label", `إزالة ${q} من البحث الأخير`);
    removeBtn.innerHTML = ic("close", "s14");
    removeBtn.onclick = e => {
      e.stopPropagation();
      removeRecentSearch(q);
    };

    row.appendChild(chipBtn);
    row.appendChild(removeBtn);
    listEl.appendChild(row);
  });
}

function showRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (!tray) return;
  const hasRecents = Array.isArray(state.recentSearches) && state.recentSearches.length > 0;
  const hasQuery = Boolean(normArSearch(state.globalSearch));
  if (hasRecents && !hasQuery) {
    renderRecentQueriesTray();
    tray.hidden = false;
  } else {
    tray.hidden = true;
  }
}

function hideRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (tray) tray.hidden = true;
}

function extractDetailBodyText(detail) {
  if (!detail || typeof detail !== "object") return "";
  const parts = [];
  if (typeof detail.arabic_text === "string" && detail.arabic_text.trim()) {
    parts.push(detail.arabic_text.trim());
  } else if (Array.isArray(detail.arabic_text)) {
    detail.arabic_text.forEach(seg => {
      if (typeof seg === "string" && seg.trim()) parts.push(seg.trim());
    });
  }
  if (typeof detail.guide === "string" && detail.guide.trim()) {
    parts.push(detail.guide.trim());
  }
  if (Array.isArray(detail.steps)) {
    detail.steps.forEach(st => {
      if (typeof st === "string" && st.trim()) parts.push(st.trim());
      else if (st && typeof st === "object") {
        if (typeof st.title === "string" && st.title.trim()) parts.push(st.title.trim());
        if (typeof st.text === "string" && st.text.trim()) parts.push(st.text.trim());
        if (typeof st.arabic_text === "string" && st.arabic_text.trim()) parts.push(st.arabic_text.trim());
      }
    });
  }
  return parts.join(" ");
}

function extractHighlightedSnippet(rawText, tokens, maxLen = 140) {
  const src = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!src) return "";
  const normChars = [];
  const normToRaw = [];
  let prevSpace = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    let mapped = ch;
    if (/[أإآٱ]/.test(ch)) mapped = "ا";
    else if (/[ىی]/.test(ch)) mapped = "ي";
    else if (ch === "ک") mapped = "ك";
    else if (ch === "ة") mapped = "ه";
    else mapped = ch.toLowerCase();
    if (/\s/.test(mapped)) {
      if (prevSpace || normChars.length === 0) continue;
      prevSpace = true;
      normChars.push(" ");
      normToRaw.push(i);
    } else {
      prevSpace = false;
      normChars.push(mapped);
      normToRaw.push(i);
    }
  }
  const normStr = normChars.join("");
  const fullPhrase = Array.isArray(tokens) ? tokens.join(" ").trim() : "";
  let matchIdx = fullPhrase ? normStr.indexOf(fullPhrase) : -1;
  let matchLen = fullPhrase.length;
  if (matchIdx === -1 && Array.isArray(tokens)) {
    for (let i = 0; i < tokens.length; i++) {
      const idx = normStr.indexOf(tokens[i]);
      if (idx !== -1) {
        matchIdx = idx;
        matchLen = tokens[i].length;
        break;
      }
    }
  }
  if (matchIdx === -1) {
    const fallback = src.length > maxLen ? `${src.slice(0, maxLen).trim()}…` : src;
    return escapeHtml(fallback);
  }
  const rawMatchStart = normToRaw[matchIdx];
  const lastNormIdx = Math.min(normToRaw.length - 1, matchIdx + Math.max(1, matchLen) - 1);
  let rawMatchEnd = normToRaw[lastNormIdx] + 1;
  while (rawMatchEnd < src.length && /[\u064B-\u065F\u0670\u0640]/.test(src[rawMatchEnd])) {
    rawMatchEnd++;
  }
  const contextPad = Math.max(24, Math.floor((maxLen - (rawMatchEnd - rawMatchStart)) / 2));
  let winStart = Math.max(0, rawMatchStart - contextPad);
  let winEnd = Math.min(src.length, rawMatchEnd + contextPad);
  if (winStart > 0) {
    const sp = src.indexOf(" ", winStart);
    if (sp !== -1 && sp < rawMatchStart) winStart = sp + 1;
  }
  if (winEnd < src.length) {
    const sp = src.lastIndexOf(" ", winEnd);
    if (sp > rawMatchEnd) winEnd = sp;
  }
  const prefix = winStart > 0 ? "…" : "";
  const suffix = winEnd < src.length ? "…" : "";
  const before = escapeHtml(src.slice(winStart, rawMatchStart));
  const hit = escapeHtml(src.slice(rawMatchStart, rawMatchEnd));
  const after = escapeHtml(src.slice(rawMatchEnd, winEnd));
  return `${prefix}${before}<mark class="search-hl">${hit}</mark>${after}${suffix}`;
}

function scheduleIdleSlice(cb) {
  if (typeof requestIdleCallback === "function") {
    return requestIdleCallback(() => cb(), { timeout: 60 });
  }
  return setTimeout(cb, 0);
}

async function scanCachedDetailsForBodyMatches(tokens, metaMatchedIds, scanToken, onProgress) {
  const byId = new Map();
  if (Array.isArray(state.data)) {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (isPublishablePractice(it)) byId.set(String(it.id), it);
    }
  }
  const candidateKeySet = new Set();
  if (typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.keys === "function") {
    for (const k of itemDetailCache.keys()) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  }
  const idbKeys = typeof readCachedDetailKeysFromIdb === "function"
    ? await readCachedDetailKeysFromIdb()
    : [];
  if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
  for (let i = 0; i < idbKeys.length; i++) {
    const sk = String(idbKeys[i]);
    if (byId.has(sk)) candidateKeySet.add(sk);
  }
  const candidateKeys = Array.from(candidateKeySet);
  const totalCached = candidateKeys.length;
  const matches = new Map();
  if (!totalCached) {
    if (typeof onProgress === "function") onProgress({ done: true, scanned: 0, total: 0, matches });
    return { cancelled: false, totalScanned: 0, matches };
  }

  let cursor = 0;
  while (cursor < totalCached) {
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    const batch = candidateKeys.slice(cursor, cursor + BODY_SEARCH_CHUNK_SIZE);
    const details = await Promise.all(batch.map(async key => {
      const it = byId.get(key);
      if (!it) return null;
      let detail = null;
      if (typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.get === "function") {
        detail = itemDetailCache.get(it.id) || itemDetailCache.get(Number(key)) || itemDetailCache.get(key) || null;
      }
      if (!detail && typeof readDetailFromIdb === "function") {
        detail = await readDetailFromIdb(key);
      }
      return detail ? { it, detail } : null;
    }));
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    let foundNew = false;
    for (let i = 0; i < details.length; i++) {
      const entry = details[i];
      if (!entry) continue;
      const rawBody = extractDetailBodyText(entry.detail);
      if (!rawBody) continue;
      const normBody = normArSearch(rawBody);
      if (!matchesAllTokens(normBody, tokens)) continue;
      const snippetHtml = extractHighlightedSnippet(rawBody, tokens);
      matches.set(entry.it.id, { item: entry.it, snippetHtml, bodyOnly: !metaMatchedIds.has(entry.it.id) });
      foundNew = true;
    }
    cursor += batch.length;
    if (typeof onProgress === "function" && (foundNew || cursor >= totalCached)) {
      onProgress({ done: cursor >= totalCached, scanned: cursor, total: totalCached, matches });
    }
    if (cursor < totalCached) {
      await new Promise(resolve => scheduleIdleSlice(resolve));
    }
  }
  return { cancelled: false, totalScanned: totalCached, matches };
}

function updateBodySearchStatusUi(text) {
  const statusEl = $("#bodySearchStatus");
  if (!statusEl) return;
  if (text) {
    statusEl.textContent = text;
    statusEl.hidden = false;
  } else {
    statusEl.textContent = "";
    statusEl.hidden = true;
  }
}

function toggleBodyTextSearch(forceState = null) {
  const next = typeof forceState === "boolean" ? forceState : !state.bodyTextSearchEnabled;
  state.bodyTextSearchEnabled = next;
  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(next));
  if (typeof announceStatus === "function") {
    announceStatus(next ? "تم تفعيل البحث في النصوص المحفوظة" : "تم إيقاف البحث في النصوص المحفوظة");
  }
  activeBodyMatchesById = new Map();
  activeBodyScanQueryNorm = "";
  renderGlobalSearchResults({ announce: true });
}

function createGlobalSearchCard(it, snippetHtml = "") {
  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap gs-card-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-card gs-card sl";
  btn.dataset.itemId = String(it.id);

  const cat = getItemTemporalCategory(it);
  const temporalLabel = getItemTemporalLabel(it);
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : itemType;

  btn.innerHTML = `
    <div class="gs-card-head">
      <div class="lib-title">${escapeHtml(it.title || "")}</div>
      <span class="gs-temporal-badge is-${cat}">${escapeHtml(temporalLabel)}</span>
    </div>
    ${snippetHtml ? `<p class="gs-snippet">${snippetHtml}</p>` : ""}
    <div class="lib-card-foot">
      <div class="lib-meta">${escapeHtml(metaText)}</div>
    </div>
  `;
  btn.onclick = () => {
    if (normArSearch(state.globalSearch)) addRecentSearch(state.globalSearch);
    openItemReader(it, { dateObj: state.hijri, triggerEl: btn });
  };
  wrap.appendChild(btn);
  return wrap;
}

function syncGlobalSearchChipStates() {
  const chipsWrap = $("#globalSearchChips");
  if (!chipsWrap) return;
  const active = state.globalSearchTemporal || "all";
  $$(".gs-chip", chipsWrap).forEach(chip => {
    chip.setAttribute("aria-pressed", String(chip.dataset.temporal === active));
  });
}

function renderGlobalSearchResultsDom(metaMatches, { announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const qNorm = normArSearch(state.globalSearch);
  const tf = state.globalSearchTemporal || "all";
  const useBodyMatches = Boolean(state.bodyTextSearchEnabled && qNorm && activeBodyMatchesById && activeBodyMatchesById.size > 0);
  const metaIds = new Set(metaMatches.map(it => it.id));
  const combined = metaMatches.map(it => {
    const bodyHit = useBodyMatches ? activeBodyMatchesById.get(it.id) : null;
    return { item: it, snippetHtml: bodyHit ? bodyHit.snippetHtml : "" };
  });

  if (useBodyMatches) {
    activeBodyMatchesById.forEach((hit, id) => {
      if (metaIds.has(id) || !hit || !hit.item || !isPublishablePractice(hit.item)) return;
      if (tf !== "all" && getItemTemporalCategory(hit.item) !== tf) return;
      combined.push({ item: hit.item, snippetHtml: hit.snippetHtml || "" });
    });
  }

  const limit = Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : GLOBAL_SEARCH_PAGE_SIZE;
  const visible = combined.slice(0, limit);

  grid.innerHTML = "";
  if (!combined.length) {
    const emptyWrap = document.createElement("div");
    emptyWrap.className = "gs-empty-wrap";
    emptyWrap.innerHTML = `<p class="gs-empty">${state.bodyTextSearchEnabled && qNorm
      ? "لا توجد نتائج مطابقة في العناوين أو النصوص المحفوظة محلياً."
      : "لا توجد نتائج مطابقة لبحثك."}</p>`;
    if (!state.bodyTextSearchEnabled && qNorm) {
      const enableBtn = document.createElement("button");
      enableBtn.type = "button";
      enableBtn.className = "btn tonal sl";
      enableBtn.textContent = "تفعيل البحث في النصوص المحفوظة";
      enableBtn.onclick = () => toggleBodyTextSearch(true);
      emptyWrap.appendChild(enableBtn);
    }
    grid.appendChild(emptyWrap);
    if (countEl) countEl.textContent = "0 عمل";
    if (loadMoreBtn) hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    frag.appendChild(createGlobalSearchCard(visible[i].item, visible[i].snippetHtml));
  }
  grid.appendChild(frag);

  if (countEl) {
    countEl.textContent = visible.length < combined.length
      ? `عرض ${visible.length} من ${combined.length} عمل`
      : `${combined.length} عمل`;
  }

  if (loadMoreBtn) {
    const remaining = combined.length - visible.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${remaining} متبقٍ)`;
      loadMoreBtn.hidden = false;
    } else {
      hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    }
  }

  if (announce) {
    announceStatus(`تم العثور على ${combined.length} نتيجة في البحث الشامل، يُعرض منها ${visible.length}`);
  }
}

function renderGlobalSearchResults({ announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  syncGlobalSearchChipStates();
  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(Boolean(state.bodyTextSearchEnabled)));

  if (!state.dataLoaded) {
    if (countEl) countEl.textContent = "جارٍ التحميل...";
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(grid);
    return;
  }

  const qNorm = normArSearch(state.globalSearch);
  if (!qNorm) {
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    updateBodySearchStatusUi("");
    showRecentQueriesTray();
  } else {
    hideRecentQueriesTray();
    if (qNorm !== activeBodyScanQueryNorm) {
      activeBodyMatchesById = new Map();
      activeBodyScanQueryNorm = qNorm;
    }
  }

  const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal);
  renderGlobalSearchResultsDom(metaMatches, { announce });

  if (!state.bodyTextSearchEnabled || !qNorm) {
    bodySearchScanToken++;
    updateBodySearchStatusUi("");
    return;
  }

  const tokens = qNorm.split(" ");
  const metaIds = new Set(metaMatches.map(it => it.id));
  const scanToken = ++bodySearchScanToken;
  updateBodySearchStatusUi("جارٍ البحث في النصوص المحفوظة محلياً...");
  scanCachedDetailsForBodyMatches(tokens, metaIds, scanToken, progress => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyMatchesById = progress.matches;
    if (progress.total === 0) {
      updateBodySearchStatusUi("لا توجد نصوص محفوظة محلياً بعد — افتح أي عمل أو حمّل مكتبة القراءة دون إنترنت.");
      return;
    }
    const latestMeta = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal);
    renderGlobalSearchResultsDom(latestMeta, { announce: progress.done });
    if (progress.done) {
      updateBodySearchStatusUi(`تم فحص ${progress.total} نصاً محفوظاً محلياً`);
    } else {
      updateBodySearchStatusUi(`جارٍ فحص النصوص المحفوظة (${progress.scanned}/${progress.total})...`);
    }
  });
}

const debouncedRenderGlobalSearch = debounce(() => renderGlobalSearchResults({ announce: true }), 100);

function openGlobalSearchModal(triggerEl = null) {
  closeHeaderPopovers();
  dismissToast();
  const root = $("#globalSearchModalRoot");
  if (!root) return;
  if (root.hidden) {
    globalSearchTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : $("#globalSearchBtn"));
  }
  state.recentSearches = loadRecentSearches();
  setBackgroundInert(true);
  root.inert = false;
  root.hidden = false;
  const input = $("#globalSearchInput");
  if (input) {
    input.value = state.globalSearch || "";
    if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = !state.globalSearch;
  }
  renderGlobalSearchResults({ announce: false });
  if (input) {
    input.focus();
  } else if ($("#globalSearchDialog")) {
    $("#globalSearchDialog").focus();
  }
}

function closeGlobalSearchModal(restoreFocus = true) {
  const root = $("#globalSearchModalRoot");
  if (!root || root.hidden) return;
  debouncedRenderGlobalSearch.cancel();
  bodySearchScanToken++;
  hideRecentQueriesTray();
  root.hidden = true;
  root.inert = false;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = globalSearchTriggerEl || $("#globalSearchBtn");
  globalSearchTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#globalSearchBtn")) {
  $("#globalSearchBtn").onclick = () => openGlobalSearchModal($("#globalSearchBtn"));
}
if ($("#globalSearchCloseBtn")) {
  $("#globalSearchCloseBtn").onclick = () => closeGlobalSearchModal(true);
}
if ($("#globalSearchScrim")) {
  $("#globalSearchScrim").onclick = () => closeGlobalSearchModal(true);
}
if ($("#globalSearchInput")) {
  $("#globalSearchInput").oninput = e => {
    state.globalSearch = e.target.value;
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    if (state.globalSearch) {
      if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
      hideRecentQueriesTray();
    } else {
      if ($("#clearGlobalSearch")) hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"));
      showRecentQueriesTray();
    }
    debouncedRenderGlobalSearch();
  };
  $("#globalSearchInput").addEventListener("focus", e => {
    if (!normArSearch(e.target.value)) showRecentQueriesTray();
  });
  $("#globalSearchInput").addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      debouncedRenderGlobalSearch.cancel();
      if (normArSearch(e.target.value)) {
        addRecentSearch(e.target.value);
        hideRecentQueriesTray();
      }
      renderGlobalSearchResults({ announce: true });
    }
  });
}
if ($("#clearGlobalSearch")) {
  $("#clearGlobalSearch").onclick = () => {
    debouncedRenderGlobalSearch.cancel();
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    if ($("#globalSearchInput")) $("#globalSearchInput").value = "";
    state.globalSearch = "";
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"), true);
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#clearAllRecentQueriesBtn")) {
  $("#clearAllRecentQueriesBtn").onclick = () => clearAllRecentSearches();
}
if ($("#bodySearchToggle")) {
  $("#bodySearchToggle").onclick = () => toggleBodyTextSearch();
}
if ($("#globalSearchChips")) {
  $("#globalSearchChips").onclick = e => {
    const chip = e.target.closest(".gs-chip");
    if (!chip || !chip.dataset.temporal) return;
    debouncedRenderGlobalSearch.cancel();
    state.globalSearchTemporal = chip.dataset.temporal;
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#globalSearchLoadMoreBtn")) {
  $("#globalSearchLoadMoreBtn").onclick = () => {
    state.globalSearchLimit = (state.globalSearchLimit || GLOBAL_SEARCH_PAGE_SIZE) + GLOBAL_SEARCH_PAGE_SIZE;
    renderGlobalSearchResults({ announce: true });
  };
}

/* On-Demand Detail Loading (Cloudflare Worker API + Static Chunk Fallback) */
let modalRequestToken = 0;
let modalAbortController = null;

function cancelModalRequest() {
  modalRequestToken += 1;
  if (modalAbortController) {
    modalAbortController.abort();
    modalAbortController = null;
  }
  stopQiblaCompass();
  return modalRequestToken;
}

function resetSharedModalState(activeDialogFlag = null) {
  cancelModalRequest();
  if (typeof cancelPendingNominatimSearch === "function") cancelPendingNominatimSearch();
  if (typeof resetCalcHubGuard === "function") resetCalcHubGuard();
  state.activeModal = null;
  if (activeDialogFlag !== "calcDialogOpen" && typeof clearActiveCalcDraftReader === "function") {
    clearActiveCalcDraftReader();
  }
  if (activeDialogFlag !== "locationDialogOpen" && activeDialogFlag !== "calcDialogOpen" && typeof clearCalcSettingsDraft === "function") {
    clearCalcSettingsDraft();
  }
  state.locationDialogOpen = activeDialogFlag === "locationDialogOpen";
  state.calcDialogOpen = activeDialogFlag === "calcDialogOpen";
  state.qiblaDialogOpen = activeDialogFlag === "qiblaDialogOpen";
  state.hijriDialogOpen = activeDialogFlag === "hijriDialogOpen";
  state.backupDialogOpen = activeDialogFlag === "backupDialogOpen";
  if (typeof closeDlgSourcePopover === "function") closeDlgSourcePopover(false);
  const dlgSourceBtn = typeof $ === "function" ? $("#dlgSourceBtn") : null;
  if (dlgSourceBtn) dlgSourceBtn.hidden = true;
}

function getRequiredDetailBuckets(items = state.data) {
  if (!Array.isArray(items) || !items.length) return [];
  const buckets = new Set();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const id = Number(it.id);
    if (Number.isFinite(id) && id >= 0) {
      buckets.add(Math.floor(id / 50));
    }
  }
  return Array.from(buckets).sort((a, b) => a - b);
}

function loadDetailChunk(bucket) {
  if (detailChunkCache.has(bucket)) {
    return Promise.resolve(detailChunkCache.get(bucket));
  }
  if (detailChunkInflight.has(bucket)) {
    return detailChunkInflight.get(bucket);
  }
  const req = fetch(`./data/details/chunk_${bucket}.json`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(chunk => {
      detailChunkCache.set(bucket, chunk);
      detailChunkInflight.delete(bucket);
      if (typeof writeChunkToIdb === "function") {
        writeChunkToIdb(chunk).catch(() => {});
      }
      return chunk;
    })
    .catch(err => {
      detailChunkInflight.delete(bucket);
      throw err;
    });
  detailChunkInflight.set(bucket, req);
  return req;
}

async function getCachedDetailBuckets(buckets = getRequiredDetailBuckets()) {
  const cached = new Set();
  if (!Array.isArray(buckets) || !buckets.length) return cached;

  const bucketItems = new Map();
  if (Array.isArray(state.data)) {
    for (const it of state.data) {
      if (!it || typeof it !== "object") continue;
      const id = Number(it.id);
      if (!Number.isFinite(id) || id < 0) continue;
      const b = Math.floor(id / 50);
      if (!bucketItems.has(b)) bucketItems.set(b, []);
      bucketItems.get(b).push(String(id));
    }
  }

  let idbKeySet = null;
  if (typeof readCachedDetailKeysFromIdb === "function") {
    try {
      const keys = await readCachedDetailKeysFromIdb();
      if (Array.isArray(keys) && keys.length) {
        idbKeySet = new Set(keys.map(String));
      }
    } catch {}
  }

  const hasCachesApi = typeof caches !== "undefined" && caches && typeof caches.match === "function";

  await Promise.all(buckets.map(async bucket => {
    if (detailChunkCache.has(bucket)) {
      cached.add(bucket);
      return;
    }
    if (idbKeySet) {
      const expectedIds = bucketItems.get(bucket);
      if (expectedIds && expectedIds.length > 0 && expectedIds.every(id => idbKeySet.has(id))) {
        cached.add(bucket);
        return;
      }
    }
    if (hasCachesApi) {
      try {
        const rel = `./data/details/chunk_${bucket}.json`;
        const match = await caches.match(rel);
        if (match && match.ok) {
          cached.add(bucket);
        }
      } catch {}
    }
  }));

  return cached;
}

function shouldWarmOfflineChunks() {
  if (typeof navigator !== "undefined") {
    if (navigator.onLine === false) return false;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && conn.saveData === true) return false;
  }
  return true;
}

async function downloadOfflineLibraryPack({ onProgress, signal } = {}) {
  const buckets = getRequiredDetailBuckets();
  const total = buckets.length;
  const cachedSet = await getCachedDetailBuckets(buckets);

  if (state.offlinePack) {
    state.offlinePack.totalBuckets = total;
    state.offlinePack.cachedBuckets = new Set(cachedSet);
    state.offlinePack.probed = true;
  }

  if (!total) {
    if (typeof onProgress === "function") {
      onProgress({ completed: 0, total: 0, downloaded: 0, failed: 0, bucket: null });
    }
    return { total: 0, completed: 0, downloaded: 0, failed: [], aborted: false, complete: true };
  }

  const missing = buckets.filter(b => !cachedSet.has(b));
  let downloaded = 0;
  const failed = [];
  let aborted = false;

  if (typeof onProgress === "function") {
    onProgress({ completed: cachedSet.size, total, downloaded, failed: 0, bucket: null });
  }

  if (!missing.length) {
    return { total, completed: cachedSet.size, downloaded: 0, failed: [], aborted: false, complete: true };
  }

  const CONCURRENCY = 3;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < missing.length) {
      if (signal && signal.aborted) {
        aborted = true;
        return;
      }
      const bucket = missing[nextIdx++];
      try {
        const chunk = await loadDetailChunk(bucket);
        if (typeof writeChunkToIdb === "function") {
          await writeChunkToIdb(chunk);
        }
        cachedSet.add(bucket);
        downloaded++;
        if (state.offlinePack) {
          state.offlinePack.cachedBuckets.add(bucket);
        }
      } catch {
        failed.push(bucket);
      }
      if (typeof onProgress === "function") {
        onProgress({ completed: cachedSet.size, total, downloaded, failed: failed.length, bucket });
      }
    }
  }

  const workerCount = Math.min(CONCURRENCY, missing.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const complete = !aborted && failed.length === 0 && cachedSet.size === total;
  return { total, completed: cachedSet.size, downloaded, failed, aborted, complete };
}

let idleWarmingHandle = null;
function scheduleIdleChunkWarming() {
  if (!shouldWarmOfflineChunks()) return false;
  if (state.offlinePack && (state.offlinePack.warming || state.offlinePack.downloading)) return false;
  const buckets = getRequiredDetailBuckets();
  if (!buckets.length) return false;

  if (state.offlinePack) {
    state.offlinePack.warming = true;
    state.offlinePack.totalBuckets = buckets.length;
  }

  const scheduleIdle = cb => {
    if (typeof requestIdleCallback === "function") {
      return requestIdleCallback(cb, { timeout: 4000 });
    }
    return setTimeout(() => cb({ didTimeout: true, timeRemaining: () => 16 }), 1500);
  };

  let remaining = [];

  const warmNext = () => {
    idleWarmingHandle = null;
    if (!shouldWarmOfflineChunks() || (state.offlinePack && state.offlinePack.downloading)) {
      if (state.offlinePack) state.offlinePack.warming = false;
      return;
    }
    while (remaining.length && state.offlinePack && state.offlinePack.cachedBuckets.has(remaining[0])) {
      remaining.shift();
    }
    if (!remaining.length) {
      if (state.offlinePack) state.offlinePack.warming = false;
      if (typeof renderOfflineLibraryCard === "function") renderOfflineLibraryCard();
      return;
    }
    const bucket = remaining.shift();
    loadDetailChunk(bucket)
      .then(async chunk => {
        if (typeof writeChunkToIdb === "function") {
          await writeChunkToIdb(chunk);
        }
        if (state.offlinePack) {
          state.offlinePack.cachedBuckets.add(bucket);
        }
        if (typeof renderOfflineLibraryCard === "function") renderOfflineLibraryCard();
        if (remaining.length && shouldWarmOfflineChunks() && !(state.offlinePack && state.offlinePack.downloading)) {
          idleWarmingHandle = scheduleIdle(warmNext);
        } else if (state.offlinePack) {
          state.offlinePack.warming = false;
        }
      })
      .catch(() => {
        if (state.offlinePack) state.offlinePack.warming = false;
      });
  };

  getCachedDetailBuckets(buckets)
    .then(cachedSet => {
      if (state.offlinePack) {
        state.offlinePack.cachedBuckets = new Set(cachedSet);
        state.offlinePack.totalBuckets = buckets.length;
        state.offlinePack.probed = true;
      }
      if (typeof renderOfflineLibraryCard === "function") renderOfflineLibraryCard();
      remaining = buckets.filter(b => !cachedSet.has(b));
      if (!remaining.length || !shouldWarmOfflineChunks() || (state.offlinePack && state.offlinePack.downloading)) {
        if (state.offlinePack) state.offlinePack.warming = false;
        return;
      }
      idleWarmingHandle = scheduleIdle(warmNext);
    })
    .catch(() => {
      if (state.offlinePack) state.offlinePack.warming = false;
    });

  return true;
}

async function fetchItemDetailFromNetwork(itemId, signal) {
  if (signal && signal.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
  const bucket = Math.floor(itemId / 50);
  const chunk = await loadDetailChunk(bucket);
  const detail = chunk && chunk[String(itemId)];
  if (!detail) throw new Error("Detail not found");
  return detail;
}

async function fetchItemDetail(itemId, signal) {
  if (signal && signal.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
  const cached = await readDetailFromIdb(itemId);
  if (cached) {
    fetchItemDetailFromNetwork(itemId)
      .then(fresh => {
        if (fresh) writeDetailToIdb(itemId, fresh);
      })
      .catch(() => {});
    return cached;
  }
  const detail = await fetchItemDetailFromNetwork(itemId, signal);
  writeDetailToIdb(itemId, detail);
  return detail;
}

function renderVerificationBadgeHtml(status) {
  if (status === "verified") {
    return `<span class="verify-badge is-verified" title="موثّق من المصادر الأولية">${ic("task_alt", "s14")}موثّق</span>`;
  }
  if (status === "mafatih_only") {
    return `<span class="verify-badge is-mafatih" title="من متن مفاتيح الجنان">متن المفاتيح</span>`;
  }
  return "";
}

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

function resolveItemCitations(itemOrId, options = {}) {
  const item = itemOrId && typeof itemOrId === "object" ? itemOrId : null;
  const id = item ? item.id : itemOrId;
  const hasState = typeof state !== "undefined" && state;
  const citationsMap = options.citationsById !== undefined
    ? options.citationsById
    : (hasState ? state.citationsById : null);
  const rawSources = options.sourcesById !== undefined
    ? options.sourcesById
    : (hasState ? state.sourcesById : null);
  const sourcesMap = rawSources && typeof rawSources.get === "function"
    ? rawSources
    : (rawSources && typeof rawSources === "object" ? indexSourcesCatalog(rawSources) : null);

  const entry = citationsMap && typeof citationsMap === "object" && id !== undefined && id !== null
    ? citationsMap[String(id)]
    : null;

  const status = (entry && typeof entry.verification_status === "string" && entry.verification_status)
    || (item && typeof item.verification_status === "string" && item.verification_status)
    || "pending_review";

  if (entry && Array.isArray(entry.citations) && sourcesMap && sourcesMap.size > 0) {
    const resolved = [];
    for (const ref of entry.citations) {
      if (!ref || typeof ref !== "object") continue;
      const src = typeof ref.source_id === "string" ? sourcesMap.get(ref.source_id) : null;
      if (!src) continue;
      resolved.push({
        source_id: src.source_id,
        book_title: src.book_title || "",
        primary_book: src.book_title || "",
        author: src.author || "",
        edition: src.edition || "",
        narrator: ref.narrator || "",
        volume_page: ref.volume_page || "",
        note: ref.note || ""
      });
    }
    return { verification_status: status, citations: resolved, fromCatalog: true };
  }

  const fallbackCitations = item && Array.isArray(item.citations)
    ? item.citations.map(c => ({
      source_id: c.source_id || "",
      book_title: c.book_title || c.primary_book || "",
      primary_book: c.primary_book || c.book_title || "",
      author: c.author || "",
      edition: c.edition || "",
      narrator: c.narrator || "",
      volume_page: c.volume_page || "",
      note: c.note || ""
    }))
    : [];

  return { verification_status: status, citations: fallbackCitations, fromCatalog: false };
}

function renderProvenanceHtml(item, options = {}) {
  const resolved = resolveItemCitations(item, options);
  const status = resolved.verification_status || "pending_review";
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const primarySourceNote = typeof item.primary_source_note === "string" ? item.primary_source_note.trim() : "";
  const pathParts = [];
  for (const seg of [item.book, item.part, item.main]) {
    const clean = typeof seg === "string" ? seg.trim() : "";
    if (clean && !pathParts.includes(clean)) {
      pathParts.push(clean);
    }
  }

  let statusLabel = "قيد المراجعة والتوثيق";
  let statusClass = "is-pending";
  if (status === "verified") {
    statusLabel = "موثّق من المصادر الأولية";
    statusClass = "is-verified";
  } else if (status === "mafatih_only") {
    statusLabel = "من متن مفاتيح الجنان";
    statusClass = "is-mafatih";
  }

  const primaryNoteHtml = primarySourceNote
    ? `<p class="prov-source-note"><span class="prov-source-note-label">ملاحظة المصدر الأولي:</span>${escapeHtml(primarySourceNote)}</p>`
    : "";

  let bodyHtml = "";
  if (citations.length > 0) {
    bodyHtml = `<ul class="prov-list">${citations.map(c => `
      <li class="prov-item">
        <div class="prov-book">${escapeHtml(c.book_title || c.primary_book || "")}</div>
        <dl class="prov-meta">
          <div class="prov-row"><dt>المؤلف:</dt><dd>${escapeHtml(c.author || "")}</dd></div>
          ${c.edition ? `<div class="prov-row"><dt>الطبعة:</dt><dd>${escapeHtml(c.edition)}</dd></div>` : ""}
          <div class="prov-row"><dt>الراوي:</dt><dd>${escapeHtml(c.narrator || "")}</dd></div>
          <div class="prov-row"><dt>الموضع:</dt><dd>${escapeHtml(c.volume_page || "")}</dd></div>
        </dl>
        ${c.note ? `<p class="prov-note">${escapeHtml(c.note)}</p>` : ""}
      </li>
    `).join("")}</ul>${primaryNoteHtml}`;
  } else if (status === "mafatih_only") {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">هذا النص من متن كتاب مفاتيح الجنان للشيخ عباس القمي دون تخريج حديثي منفصل.</p>`;
  } else if (primaryNoteHtml) {
    bodyHtml = `${primaryNoteHtml}<p class="prov-notice">التخريج الحديثي التفصيلي قيد المراجعة والتوثيق؛ ويُعرض أدناه موضعه في كتاب مفاتيح الجنان.</p>`;
  } else {
    bodyHtml = `<p class="prov-notice">جاري العمل على توثيق التخريج الأولي لهذا العمل من أمهات كتب الحديث؛ ويُعرض أدناه موضعه في كتاب مفاتيح الجنان.</p>`;
  }

  const pathHtml = pathParts.length
    ? `<div class="prov-path"><span class="prov-path-label">موضعه في مفاتيح الجنان:</span><span class="prov-path-val">${pathParts.map(p => escapeHtml(p)).join(" › ")}</span></div>`
    : "";

  return `
    <section class="prov-box" aria-label="المصدر والتخريج">
      <div class="prov-head">
        <h3 class="prov-title">${ic("menu_book-fill", "s16")}المصدر والتخريج</h3>
        <span class="verify-badge ${statusClass}">${status === "verified" ? ic("task_alt", "s14") : ""}${statusLabel}</span>
      </div>
      ${bodyHtml}
      ${pathHtml}
    </section>
  `;
}

function renderActSourcePopoverHtml(entry, options = {}) {
  const item = entry && typeof entry === "object" ? entry : null;
  const resolved = item && typeof resolveItemCitations === "function"
    ? resolveItemCitations(item, options)
    : { verification_status: "pending_review", citations: [] };
  const citations = Array.isArray(resolved.citations) ? resolved.citations : [];
  const directSource = item && typeof item.source === "string" ? item.source.trim() : "";
  const directRef = item && typeof item.reference === "string" ? item.reference.trim() : "";
  const primaryNote = item && typeof item.primary_source_note === "string" ? item.primary_source_note.trim() : "";

  const pathParts = [];
  if (item) {
    for (const seg of [item.book, item.part, item.main]) {
      const clean = typeof seg === "string" ? seg.trim() : "";
      if (clean && !pathParts.includes(clean)) pathParts.push(clean);
    }
  }

  const parts = [];
  if (citations.length > 0) {
    parts.push(`<ul class="source-pop-list">${citations.map(c => {
      const details = [
        c.author ? `المؤلف: ${escapeHtml(c.author)}` : "",
        c.edition ? `الطبعة: ${escapeHtml(c.edition)}` : "",
        c.narrator ? `الراوي: ${escapeHtml(c.narrator)}` : "",
        c.volume_page ? `الموضع: ${escapeHtml(c.volume_page)}` : ""
      ].filter(Boolean).join(" • ");
      return `<li class="source-pop-item"><div class="source-pop-book">${escapeHtml(c.book_title || c.primary_book || "")}</div>${details ? `<div class="source-pop-meta">${details}</div>` : ""}${c.note ? `<div class="source-pop-note">${escapeHtml(c.note)}</div>` : ""}</li>`;
    }).join("")}</ul>`);
  }
  if (directSource) {
    parts.push(`<p class="source-pop-line">${escapeHtml(directSource)}</p>`);
  }
  if (directRef && directRef !== directSource) {
    parts.push(`<p class="source-pop-line">${escapeHtml(directRef)}</p>`);
  }
  if (primaryNote) {
    parts.push(`<p class="source-pop-note">${escapeHtml(primaryNote)}</p>`);
  }
  if (pathParts.length > 0) {
    parts.push(`<p class="source-pop-path"><span>الموضع في مفاتيح الجنان:</span> ${pathParts.map(p => escapeHtml(p)).join(" › ")}</p>`);
  }

  const hasVerifiedMeta = parts.length > 0;
  const contentHtml = hasVerifiedMeta
    ? parts.join("")
    : `<p class="source-pop-empty">المصدر غير محدد</p>`;

  return `
    <div class="source-pop-head">
      <span class="source-pop-title">${ic("menu_book-fill", "s16")}مصدر العمل</span>
    </div>
    <div class="source-pop-body">${contentHtml}</div>
  `;
}

function closeDlgSourcePopover(restoreFocus = false) {
  const pop = $("#dlgSourcePopover");
  const btn = $("#dlgSourceBtn");
  if (pop) pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && !btn.hidden) btn.focus();
  }
}

function toggleDlgSourcePopover() {
  const pop = $("#dlgSourcePopover");
  const btn = $("#dlgSourceBtn");
  if (!pop || !btn || btn.hidden) return;
  const willOpen = pop.hidden;
  if (willOpen) {
    const entry = state.activeModal ? (state.activeModal.item || state.activeModal.station || null) : null;
    pop.innerHTML = renderActSourcePopoverHtml(entry);
  }
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
}

function closeReaderSourcePopover(restoreFocus = false) {
  const pop = $("#readerSourcePopover");
  const btn = $("#readerSourceBtn");
  if (pop) pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus && !btn.hidden) btn.focus();
  }
}

function toggleReaderSourcePopover() {
  const pop = $("#readerSourcePopover");
  const btn = $("#readerSourceBtn");
  if (!pop || !btn) return;
  const willOpen = pop.hidden;
  closeReaderTypoPopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  if (willOpen) {
    const entry = state.activeReader ? state.activeReader.item : null;
    pop.innerHTML = renderActSourcePopoverHtml(entry);
  }
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
}

const RECURRENCE_LABELS_AR = {
  daily: "يومي",
  weekly: "أسبوعي",
  monthly: "شهري",
  annual: "سنوي",
  anytime: "في كل وقت"
};

function renderTimingSummaryHtml(item) {
  const sidecarEw = (typeof state !== "undefined" && state && state.timingWindows && item && item.id != null)
    ? state.timingWindows[String(item.id)]
    : null;
  const ew = (item && item.execution_window) || sidecarEw || null;
  const recLabel = (ew && RECURRENCE_LABELS_AR[ew.recurrence]) || (item.temporal || "توقيت العمل");
  const mainLabel = (ew && ew.label_ar && ew.label_ar.trim())
    || [item.temporal, item.subtemporal].filter(Boolean).join(" • ")
    || "في أي وقت";
  const scopeParts = [];
  if (item.temporal && item.temporal.trim()) scopeParts.push(item.temporal.trim());
  if (item.subtemporal && item.subtemporal.trim() && item.subtemporal.trim() !== item.temporal) {
    scopeParts.push(item.subtemporal.trim());
  }
  const shelfLabel = getCanonicalShelf(item);
  const mainText = item && typeof item.main === "string" && item.main.trim() && item.main.trim() !== "عام"
    ? item.main.trim()
    : "";
  const facetLabel = mainText && mainText !== shelfLabel
    ? `${shelfLabel} — ${mainText}`
    : shelfLabel;

  return `
    <section class="timing-box" aria-label="وقت العمل وتكراره">
      <div class="timing-head">
        <h3 class="timing-title">${ic("schedule", "s16")}وقت العمل وتكراره</h3>
        <span class="timing-pill">${escapeHtml(recLabel)}</span>
      </div>
      <p class="timing-label">${escapeHtml(mainLabel)}</p>
      ${(scopeParts.length || facetLabel) ? `
        <div class="timing-meta">
          ${scopeParts.length ? `<span>${escapeHtml(scopeParts.join(" — "))}</span>` : ""}
          ${facetLabel ? `<span class="timing-when">${ic("menu_book", "s14")}القسم: ${escapeHtml(facetLabel)}</span>` : ""}
        </div>
      ` : ""}
    </section>
  `;
}

function renderOptionalWuduHtml(panelId = "dlgOptWuduPanel") {
  return `
    <div class="wudu-opt-box">
      <button type="button" class="wudu-opt-btn sl" aria-expanded="false" aria-controls="${panelId}">
        <span class="wudu-opt-btn-main">${ic("water_drop", "s16")}<span>مراجعة خطوات الوضوء (اختياري)</span></span>
        ${ic("expand_more", "s18 wudu-opt-chev")}
      </button>
      <div class="wudu-opt-panel" id="${panelId}" hidden>
        <ol>${WUDU_STEPS.map(s => `<li>${s}</li>`).join("")}</ol>
      </div>
    </div>
  `;
}

function bindOptionalWuduHandlers(container = $("#dlgBody")) {
  if (!container || typeof $$ !== "function") return;
  $$(".wudu-opt-btn", container).forEach(btn => {
    btn.onclick = () => {
      const panelId = btn.getAttribute("aria-controls");
      const panel = panelId ? container.querySelector(`#${panelId}`) : btn.nextElementSibling;
      const expanded = btn.getAttribute("aria-expanded") === "true";
      const next = !expanded;
      btn.setAttribute("aria-expanded", String(next));
      if (panel) panel.hidden = !next;
    };
  });
}

function openStationModal(st, { dateObj = state.hijri, triggerEl = null } = {}) {
  resetSharedModalState();
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const totalSteps = getAccordionItems(st.steps, { includeWudu }).length;
  const progress = getItemProgress(dateKey, st.id);
  state.activeModal = { dateKey, isDailyStation: true, itemId: st.id, title: st.name, station: st, totalSteps };
  const dlgSourceBtn = $("#dlgSourceBtn");
  if (dlgSourceBtn) dlgSourceBtn.hidden = false;
  closeDlgSourcePopover(false);

  $("#dlgTitle").textContent = `${st.name} — ${fmtTime(st.time)}`;
  const desc = st.desc || `${st.name} (${st.kind}).`;
  const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("dlgStationOptWuduPanel");
  $("#dlgBody").innerHTML = `
    <p class="dlg-desc">${desc}</p>
    ${renderQiblaLaunchButtonHtml()}
    ${buildModalProgressBarHtml(progress, totalSteps)}
    ${buildAccordionHtml(st.steps, progress, { stationId: st.id, includeWudu, defaultOpenFirst: true })}
    ${optionalWuduHtml}
  `;
  bindModalChecklistHandlers();
  bindOptionalWuduHandlers();
  showModal(triggerEl);
}

async function openItemModal(it, { dateObj = state.hijri, triggerEl = null } = {}) {
  return openItemReader(it, { dateObj, triggerEl });
}

function closeModal() {
  const o = arguments[0];
  if (!(o && o.force === true) && state.calcDialogOpen && typeof handleCalcDirtyCloseAttempt === "function" && handleCalcDirtyCloseAttempt(o)) return;
  resetSharedModalState();
  if (typeof clearCalcSettingsDraft === "function") clearCalcSettingsDraft();
  const root = $("#modalRoot");
  if (root.hidden) return;
  root.hidden = true;
  const rv = $("#readerView");
  if (rv) rv.inert = false;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = modalTriggerEl;
  modalTriggerEl = null;
  if (target && target.isConnected) target.focus();
}
$("#dlgCloseBtn").onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });
if ($("#dlgSourceBtn")) $("#dlgSourceBtn").onclick = () => toggleDlgSourcePopover();
$("#modalScrim").onclick = () => closeModal({ triggerEl: $("#dlgCloseBtn") });

/* Full-Screen Reader, Typography Prefs, Collections Store & Reading Progress */
let readerTriggerEl = null;
let readerSheetTriggerEl = null;
let readerScrollSaveTimer = null;
let pendingReaderScrollState = null;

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

function normalizeReaderAutoScrollSpeed(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return READER_AUTO_SCROLL_SPEED_DEFAULT;
  let best = READER_AUTO_SCROLL_SPEED_DEFAULT;
  let bestDiff = Infinity;
  for (const spd of READER_AUTO_SCROLL_SPEEDS) {
    const diff = Math.abs(spd - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = spd;
    }
  }
  return best;
}

function getReaderAutoScrollSpeedIndex(val) {
  const normalized = normalizeReaderAutoScrollSpeed(val);
  const idx = READER_AUTO_SCROLL_SPEEDS.indexOf(normalized);
  return idx >= 0 ? idx : READER_AUTO_SCROLL_SPEEDS.indexOf(READER_AUTO_SCROLL_SPEED_DEFAULT);
}

function getReaderAutoScrollSpeedLabel(speed) {
  const spd = normalizeReaderAutoScrollSpeed(speed);
  if (spd <= READER_AUTO_SCROLL_SPEEDS[0]) return "بطيء";
  if (spd <= READER_AUTO_SCROLL_SPEED_DEFAULT) return "متوسط";
  return "سريع";
}

let readerWakeLockSentinel = null;
let readerWakeLockRequestId = 0;
let readerWakeLockUnavailable = false;
let readerAutoScrollRunning = false;
let readerAutoScrollRafId = null;
let readerAutoScrollLastTs = 0;
let readerAutoScrollCarry = 0;

function isWakeLockSupported() {
  return typeof navigator !== "undefined" &&
    Boolean(navigator && navigator.wakeLock && typeof navigator.wakeLock.request === "function");
}
const isReaderWakeLockSupported = isWakeLockSupported;

async function acquireReaderWakeLock() {
  if (!state.readerKeepAwake) {
    await releaseReaderWakeLock();
    return false;
  }
  const rv = $("#readerView");
  if (rv && rv.hidden) return false;
  if (typeof document !== "undefined" && document.hidden) return false;
  if (!isWakeLockSupported()) {
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return false;
  }
  if (readerWakeLockSentinel && !readerWakeLockSentinel.released) {
    readerWakeLockUnavailable = false;
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return true;
  }
  const reqId = ++readerWakeLockRequestId;
  try {
    const sentinel = await navigator.wakeLock.request("screen");
    if (!sentinel) return false;
    const rvNow = $("#readerView");
    const stillOpen = !(rvNow && rvNow.hidden) && !(typeof document !== "undefined" && document.hidden);
    if (reqId !== readerWakeLockRequestId || !state.readerKeepAwake || !stillOpen) {
      if (typeof sentinel.release === "function") {
        try { await sentinel.release(); } catch {}
      }
      if (typeof syncReciteDockUI === "function") syncReciteDockUI();
      return false;
    }
    readerWakeLockSentinel = sentinel;
    readerWakeLockUnavailable = false;
    if (typeof sentinel.addEventListener === "function") {
      sentinel.addEventListener("release", () => {
        if (readerWakeLockSentinel === sentinel) {
          readerWakeLockSentinel = null;
        }
        if (typeof syncReciteDockUI === "function") syncReciteDockUI();
      }, { once: true });
    }
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return true;
  } catch {
    readerWakeLockSentinel = null;
    readerWakeLockUnavailable = true;
    if (typeof syncReciteDockUI === "function") syncReciteDockUI();
    return false;
  }
}

async function releaseReaderWakeLock() {
  readerWakeLockRequestId++;
  const sentinel = readerWakeLockSentinel;
  readerWakeLockSentinel = null;
  if (sentinel && typeof sentinel.release === "function") {
    try {
      await sentinel.release();
    } catch {}
  }
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
}

function prefersReducedMotion() {
  try {
    return Boolean(
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}
const isReducedMotionPreferred = prefersReducedMotion;

function syncReaderAutoScrollUI() {
  const btn = $("#readerAutoScrollBtn");
  if (btn) {
    btn.setAttribute("aria-pressed", String(readerAutoScrollRunning));
    const label = readerAutoScrollRunning ? "إيقاف التمرير التلقائي" : "بدء التمرير التلقائي";
    btn.setAttribute("aria-label", label);
    btn.title = readerAutoScrollRunning ? "إيقاف التمرير التلقائي" : "التمرير التلقائي";
    setSvgIcon(btn, readerAutoScrollRunning ? "pause_circle" : "play_circle");
  }
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
}

function stopReaderAutoScroll({ silent = false, reachedEnd = false, reason = "" } = {}) {
  if (readerAutoScrollRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(readerAutoScrollRafId);
  }
  readerAutoScrollRafId = null;
  const wasRunning = readerAutoScrollRunning;
  readerAutoScrollRunning = false;
  readerAutoScrollLastTs = 0;
  readerAutoScrollCarry = 0;
  syncReaderAutoScrollUI();
  if (wasRunning && !silent) {
    if (reachedEnd || reason === "bottom") {
      announceStatus("وصل التمرير التلقائي إلى نهاية النص");
    } else {
      announceStatus("تم إيقاف التمرير التلقائي");
    }
  }
}

function pauseReaderAutoScroll(reason = "") {
  if (!readerAutoScrollRunning) return false;
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  if (reason === "user") {
    announceStatus("تم إيقاف التمرير التلقائي مؤقتاً");
  }
  return true;
}

function stepReaderAutoScroll(ts) {
  if (!readerAutoScrollRunning) return;
  const rv = $("#readerView");
  if (prefersReducedMotion() || (rv && rv.hidden)) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
    return;
  }
  const scroller = $("#readerScroll");
  if (!scroller) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
    return;
  }
  const dt = readerAutoScrollLastTs
    ? Math.min(0.1, Math.max(0, (ts - readerAutoScrollLastTs) / 1000))
    : 0;
  readerAutoScrollLastTs = ts;
  const pxPerSec = normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed);
  readerAutoScrollCarry += pxPerSec * dt;
  const wholePx = Math.floor(readerAutoScrollCarry);
  if (wholePx >= 1) {
    readerAutoScrollCarry -= wholePx;
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextTop = Math.min(maxScroll, scroller.scrollTop + wholePx);
    scroller.scrollTop = nextTop;
    if (nextTop >= maxScroll - 1) {
      scroller.scrollTop = maxScroll;
      stopReaderAutoScroll({ reachedEnd: true, reason: "bottom" });
      return;
    }
  }
  readerAutoScrollRafId = requestAnimationFrame(stepReaderAutoScroll);
}

function startReaderAutoScroll() {
  if (prefersReducedMotion()) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
    toast("التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
    announceStatus("التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
    return false;
  }
  const rv = $("#readerView");
  const scroller = $("#readerScroll");
  if ((rv && rv.hidden) || !scroller) return false;
  const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  if (maxScroll <= 1 || scroller.scrollTop >= maxScroll - 1) {
    stopReaderAutoScroll({ silent: true, reachedEnd: false });
    toast("وصلت إلى نهاية النص");
    return false;
  }
  if (typeof requestAnimationFrame !== "function") return false;
  if (readerAutoScrollRunning) return true;
  readerAutoScrollRunning = true;
  readerAutoScrollLastTs = 0;
  readerAutoScrollCarry = 0;
  readerAutoScrollRafId = requestAnimationFrame(stepReaderAutoScroll);
  syncReaderAutoScrollUI();
  announceStatus("تم تشغيل التمرير التلقائي");
  return true;
}

function toggleReaderAutoScroll() {
  if (readerAutoScrollRunning) {
    pauseReaderAutoScroll("user");
    return false;
  }
  return startReaderAutoScroll();
}

function saveReaderPrefsToStorage() {
  try {
    localStorage.setItem(READER_PREFS_KEY, JSON.stringify({
      fontSize: state.readerFontSize,
      lineHeight: state.readerLineHeight,
      sepia: Boolean(state.readerSepia),
      keepAwake: typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT,
      autoScrollSpeed: normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed)
    }));
    localStorage.setItem(READER_FONT_SIZE_KEY, String(state.readerFontSize));
  } catch {}
}

function syncTypographyControlsUI() {
  const size = state.readerFontSize || READER_FONT_DEFAULT;
  const lh = state.readerLineHeight || READER_LINE_HEIGHT_DEFAULT;
  const sepia = Boolean(state.readerSepia);
  const keepAwake = typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT;
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(state.readerAutoScrollSpeed);

  const rDec = $("#readerFontDecBtn");
  const rInc = $("#readerFontIncBtn");
  const rRange = $("#readerFontRange");
  const rVal = $("#readerFontSizeVal");
  if (rDec) rDec.disabled = size <= READER_FONT_MIN;
  if (rInc) rInc.disabled = size >= READER_FONT_MAX;
  if (rRange) rRange.value = String(size);
  if (rVal) rVal.textContent = `${size}px`;

  const lhVal = $("#readerLineHeightVal");
  if (lhVal) lhVal.textContent = String(lh);
  $$("#readerLineHeightGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Math.abs(Number(btn.dataset.lh) - lh) < 0.01;
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  const sepiaToggle = $("#readerSepiaToggle");
  if (sepiaToggle) sepiaToggle.checked = sepia;
  const rv = $("#readerView");
  if (rv) {
    if (sepia) rv.setAttribute("data-reader-surface", "sepia");
    else rv.removeAttribute("data-reader-surface");
  }

  const speedVal = $("#readerAutoScrollSpeedVal");
  if (speedVal) speedVal.textContent = getReaderAutoScrollSpeedLabel(autoScrollSpeed);
  $$("#readerAutoScrollSpeedGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Number(btn.dataset.speed) === autoScrollSpeed;
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  const wakeSupported = isWakeLockSupported();
  const keepAwakeRow = $("#readerKeepAwakeRow");
  const keepAwakeToggle = $("#readerKeepAwakeToggle");
  if (keepAwakeRow) keepAwakeRow.hidden = !wakeSupported;
  if (keepAwakeToggle) {
    keepAwakeToggle.disabled = !wakeSupported;
    keepAwakeToggle.checked = keepAwake;
  }

  const sDec = $("#settingsFontDecBtn");
  const sInc = $("#settingsFontIncBtn");
  const sRange = $("#settingsFontRange");
  const sVal = $("#settingsFontSizeVal");
  if (sDec) sDec.disabled = size <= READER_FONT_MIN;
  if (sInc) sInc.disabled = size >= READER_FONT_MAX;
  if (sRange) sRange.value = String(size);
  if (sVal) sVal.textContent = `${size}px`;
  $$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
    const isMatch = Number(btn.dataset.fontSize) === size;
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  const sLhVal = $("#settingsLineHeightVal");
  if (sLhVal) sLhVal.textContent = String(lh);
  $$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
    const isMatch = Math.abs(Number(btn.dataset.lh) - lh) < 0.01;
    btn.setAttribute("aria-pressed", String(isMatch));
  });
  const sSepia = $("#settingsSepiaToggle");
  if (sSepia) sSepia.checked = sepia;
}

function computeAppFontSizePx(readerSize) {
  const delta = clampReaderFontSize(readerSize) - READER_FONT_DEFAULT;
  return Math.max(12, Math.min(16, Math.round((13 + delta * 0.25) * 10) / 10));
}

function applyReaderFontSize(size, persist = false) {
  const clamped = clampReaderFontSize(size);
  state.readerFontSize = clamped;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${clamped}px`);
    document.documentElement.style.setProperty("--app-font-size", `${computeAppFontSizePx(clamped)}px`);
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return clamped;
}

function applyReaderLineHeight(lh, persist = false) {
  const normalized = normalizeReaderLineHeight(lh);
  state.readerLineHeight = normalized;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-line-height", String(normalized));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return normalized;
}

function applyReaderSepia(enabled, persist = false) {
  state.readerSepia = Boolean(enabled);
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  return state.readerSepia;
}

function applyReaderKeepAwake(enabled, persist = false) {
  state.readerKeepAwake = Boolean(enabled);
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (state.readerKeepAwake) {
    const rv = $("#readerView");
    if (rv && !rv.hidden) {
      acquireReaderWakeLock();
    }
  } else {
    releaseReaderWakeLock();
  }
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
  return state.readerKeepAwake;
}

function applyReaderAutoScrollSpeed(speed, persist = false) {
  const normalized = normalizeReaderAutoScrollSpeed(speed);
  state.readerAutoScrollSpeed = normalized;
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
  return normalized;
}

function stepReaderAutoScrollSpeed(delta) {
  const curIdx = getReaderAutoScrollSpeedIndex(state.readerAutoScrollSpeed);
  const nextIdx = Math.max(0, Math.min(READER_AUTO_SCROLL_SPEEDS.length - 1, curIdx + delta));
  const next = applyReaderAutoScrollSpeed(READER_AUTO_SCROLL_SPEEDS[nextIdx], true);
  announceStatus(`سرعة التمرير التلقائي ${nextIdx + 1} من ${READER_AUTO_SCROLL_SPEEDS.length}`);
  return next;
}
function applyReaderPrefs(prefs = {}, persist = false) {
  const fontSize = clampReaderFontSize(prefs.fontSize != null ? prefs.fontSize : state.readerFontSize);
  const lineHeight = normalizeReaderLineHeight(prefs.lineHeight != null ? prefs.lineHeight : state.readerLineHeight);
  const sepia = typeof prefs.sepia === "boolean" ? prefs.sepia : Boolean(state.readerSepia);
  const keepAwake = typeof prefs.keepAwake === "boolean"
    ? prefs.keepAwake
    : (typeof state.readerKeepAwake === "boolean" ? state.readerKeepAwake : READER_KEEP_AWAKE_DEFAULT);
  const autoScrollSpeed = normalizeReaderAutoScrollSpeed(
    prefs.autoScrollSpeed != null ? prefs.autoScrollSpeed : state.readerAutoScrollSpeed
  );
  state.readerFontSize = fontSize;
  state.readerLineHeight = lineHeight;
  state.readerSepia = sepia;
  state.readerKeepAwake = keepAwake;
  state.readerAutoScrollSpeed = autoScrollSpeed;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.style.setProperty("--reader-font-size", `${fontSize}px`);
    document.documentElement.style.setProperty("--app-font-size", `${computeAppFontSizePx(fontSize)}px`);
    document.documentElement.style.setProperty("--reader-line-height", String(lineHeight));
  }
  if (persist) saveReaderPrefsToStorage();
  syncTypographyControlsUI();
  if (typeof syncReciteDockUI === "function") syncReciteDockUI();
  return { fontSize, lineHeight, sepia, keepAwake, autoScrollSpeed };
}

function stepReaderFontSize(delta) {
  const next = applyReaderFontSize((state.readerFontSize || READER_FONT_DEFAULT) + delta, true);
  announceStatus(`حجم الخط ${next}`);
  return next;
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

function createCollection(rawName) {
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  const exists = state.collections.some(c => c.name.trim() === name);
  if (exists) return { ok: false, reason: "duplicate" };
  const col = {
    id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    isDefault: false,
    items: []
  };
  state.collections.push(col);
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function renameCollection(colId, rawName) {
  const col = state.collections.find(c => c.id === colId);
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "protected" };
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!name) return { ok: false, reason: "empty" };
  const duplicate = state.collections.some(c => c.id !== colId && c.name.trim() === name);
  if (duplicate) return { ok: false, reason: "duplicate" };
  col.name = name;
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, collection: col };
}

function deleteCollection(colId) {
  const idx = state.collections.findIndex(c => c.id === colId);
  if (idx === -1) return { ok: false, reason: "not_found" };
  const col = state.collections[idx];
  if (col.isDefault || col.id === DEFAULT_COLLECTION_ID) return { ok: false, reason: "protected" };
  state.collections.splice(idx, 1);
  if (state.activeLibraryCollectionId === colId) {
    state.activeLibraryCollectionId = DEFAULT_COLLECTION_ID;
  }
  saveCollectionsStore();
  markCollectionsViewsDirty();
  return { ok: true, deleted: col };
}

function toggleItemInCollection(colId, itemId) {
  const col = state.collections.find(c => c.id === colId);
  const num = Number(itemId);
  if (!col || !Number.isInteger(num) || num <= 0) return { ok: false, saved: false };
  const idx = col.items.indexOf(num);
  let saved;
  if (idx === -1) {
    col.items.push(num);
    saved = true;
  } else {
    col.items.splice(idx, 1);
    saved = false;
  }
  saveCollectionsStore();
  markCollectionsViewsDirty();
  if (state.activeReader && state.activeReader.item && Number(state.activeReader.item.id) === num) {
    syncReaderSaveButton(state.activeReader.item);
  }
  return { ok: true, saved, collection: col };
}

function markCollectionsViewsDirty() {
  if (state.renderedTabs.other) {
    renderOtherCategories();
    renderOtherDeeds();
  } else {
    state.dirtyTabs.other = true;
  }
  if (state.renderedTabs.calendar) {
    renderDayOccasions();
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.renderedTabs.library) {
    renderLibraryTab();
  } else {
    state.dirtyTabs.library = true;
  }
}

/* Reading Progress (mafatih_reading_progress) & Recent Reads */
function getItemReadingTextLength(item) {
  if (!item || typeof item !== "object") return 0;
  const arabic = typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";
  const after = typeof item.after_ziyarah === "string" ? item.after_ziyarah.trim() : "";
  return arabic.length + after.length;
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

function saveReadingProgressStore() {
  state.readingProgress = pruneReadingProgressMap(state.readingProgress, READING_PROGRESS_MAX_ITEMS);
  try {
    localStorage.setItem(READING_PROGRESS_KEY, JSON.stringify(state.readingProgress));
  } catch {}
}

function recordReadingProgress(itemId, ratio, textLength, nowMs = Date.now()) {
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  if (Number(textLength) <= READING_PROGRESS_MIN_CHARS) return false;
  const clamped = Math.max(0, Math.min(1, Number(ratio)));
  if (!Number.isFinite(clamped)) return false;
  if (clamped < 0.02) {
    if (state.readingProgress[String(num)]) {
      delete state.readingProgress[String(num)];
      saveReadingProgressStore();
    }
    return false;
  }
  state.readingProgress[String(num)] = {
    ratio: Math.round(clamped * 1000) / 1000,
    updatedAt: nowMs
  };
  saveReadingProgressStore();
  if (state.renderedTabs.library) renderLibraryRecent();
  else state.dirtyTabs.library = true;
  return true;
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
  if (state.renderedTabs.library) renderLibraryRecent();
  else state.dirtyTabs.library = true;
}

function loadReaderPrefs() {
  let savedFont = READER_FONT_DEFAULT;
  let savedLh = READER_LINE_HEIGHT_DEFAULT;
  let savedSepia = false;
  let savedKeepAwake = READER_KEEP_AWAKE_DEFAULT;
  let savedAutoScrollSpeed = READER_AUTO_SCROLL_SPEED_DEFAULT;
  try {
    const rawPrefs = localStorage.getItem(READER_PREFS_KEY);
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed && typeof parsed === "object") {
        if (parsed.fontSize != null) savedFont = clampReaderFontSize(parsed.fontSize);
        if (parsed.lineHeight != null) savedLh = normalizeReaderLineHeight(parsed.lineHeight);
        if (typeof parsed.sepia === "boolean") savedSepia = parsed.sepia;
        if (typeof parsed.keepAwake === "boolean") savedKeepAwake = parsed.keepAwake;
        if (parsed.autoScrollSpeed != null) savedAutoScrollSpeed = normalizeReaderAutoScrollSpeed(parsed.autoScrollSpeed);
      }
    } else {
      const rawFont = localStorage.getItem(READER_FONT_SIZE_KEY);
      if (rawFont !== null && rawFont !== "") {
        savedFont = clampReaderFontSize(Number(rawFont));
      }
    }
  } catch {}
  applyReaderPrefs({
    fontSize: savedFont,
    lineHeight: savedLh,
    sepia: savedSepia,
    keepAwake: savedKeepAwake,
    autoScrollSpeed: savedAutoScrollSpeed
  }, false);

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

function syncReaderSaveButton(item) {
  const saveBtn = $("#readerSaveBtn");
  if (!saveBtn || !item) return;
  const saved = isItemInAnyCollection(item.id);
  saveBtn.setAttribute("aria-pressed", String(saved));
  const label = saved ? "محفوظ في المجموعات — تعديل" : "حفظ في المجموعات";
  saveBtn.setAttribute("aria-label", label);
  saveBtn.setAttribute("title", label);
  setSvgIcon($(".ms", saveBtn), saved ? "bookmark-fill" : "bookmark");
}

function buildSharePayload(item) {
  const title = item && typeof item.title === "string" ? item.title.trim() : "";
  const arabic = item && typeof item.arabic_text === "string" ? item.arabic_text.trim() : "";
  const about = item && typeof item.about === "string" ? item.about.trim() : "";
  const body = arabic || about || getItemDesc(item);
  const text = body ? (title ? `${title}\n\n${body}` : body) : title;
  return { title, text };
}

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

async function shareActiveItem() {
  const item = (state.activeReader && state.activeReader.item) || (state.activeModal && state.activeModal.item);
  if (!item) return;
  const { title, text } = buildSharePayload(item);
  if (!text) return;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text });
      toast("تمت المشاركة بنجاح");
      announceStatus("تمت المشاركة بنجاح");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  try {
    const copied = await copyTextFallback(text);
    if (copied) {
      toast("تم نسخ النص إلى الحافظة");
      announceStatus("تم نسخ النص إلى الحافظة");
    } else {
      toast("تعذر نسخ النص");
    }
  } catch {
    toast("تعذر نسخ النص");
  }
}

/* Full-Screen Reader UI Lifecycle */
function syncReciteDockUI() {
  const dock = $("#readerReciteDock");
  const dockBtn = $("#readerReciteDockBtn");
  const rv = $("#readerView");
  const isOpen = Boolean(dock && !dock.hidden);
  if (dockBtn) dockBtn.setAttribute("aria-expanded", String(isOpen));
  if (rv) {
    if (isOpen) rv.setAttribute("data-recite-dock", "open");
    else rv.removeAttribute("data-recite-dock");
  }

  const reducedMotion = isReducedMotionPreferred();
  const playBtn = $("#readerAutoScrollToggleBtn");
  const playLabel = $("#readerAutoScrollLabel");
  if (playBtn) {
    if (reducedMotion) {
      playBtn.disabled = true;
      playBtn.setAttribute("aria-pressed", "false");
      playBtn.setAttribute("aria-label", "التمرير التلقائي معطّل لاحترام تفضيل تقليل الحركة");
      playBtn.setAttribute("title", "التمرير التلقائي معطّل (تقليل الحركة)");
      setSvgIcon($(".ms", playBtn), "play_arrow");
      if (playLabel) playLabel.textContent = "معطّل";
    } else {
      playBtn.disabled = false;
      playBtn.setAttribute("aria-pressed", String(readerAutoScrollRunning));
      const label = readerAutoScrollRunning ? "إيقاف التمرير التلقائي مؤقتاً" : "تشغيل التمرير التلقائي";
      playBtn.setAttribute("aria-label", label);
      playBtn.setAttribute("title", label);
      setSvgIcon($(".ms", playBtn), readerAutoScrollRunning ? "pause" : "play_arrow");
      if (playLabel) playLabel.textContent = readerAutoScrollRunning ? "إيقاف" : "تمرير";
    }
  }

  const idx = getReaderAutoScrollSpeedIndex(state.readerAutoScrollSpeed);
  const speedVal = $("#readerSpeedVal");
  const decBtn = $("#readerSpeedDecBtn");
  const incBtn = $("#readerSpeedIncBtn");
  if (speedVal) speedVal.textContent = `${idx + 1}×`;
  if (decBtn) decBtn.disabled = reducedMotion || idx <= 0;
  if (incBtn) incBtn.disabled = reducedMotion || idx >= READER_AUTO_SCROLL_SPEEDS.length - 1;

  const awakeBtn = $("#readerKeepAwakeBtn");
  if (awakeBtn) {
    const supported = isReaderWakeLockSupported();
    if (!supported || readerWakeLockUnavailable) {
      awakeBtn.disabled = true;
      awakeBtn.setAttribute("aria-pressed", "false");
      const msg = !supported
        ? "إبقاء الشاشة مضاءة غير مدعوم في هذا المتصفح"
        : "تعذر تفعيل إبقاء الشاشة مضاءة حالياً";
      awakeBtn.setAttribute("aria-label", msg);
      awakeBtn.setAttribute("title", msg);
    } else {
      const on = Boolean(state.readerKeepAwake);
      awakeBtn.disabled = false;
      awakeBtn.setAttribute("aria-pressed", String(on));
      const msg = on ? "إيقاف إبقاء الشاشة مضاءة" : "تفعيل إبقاء الشاشة مضاءة";
      awakeBtn.setAttribute("aria-label", msg);
      awakeBtn.setAttribute("title", msg);
    }
  }
}

function openReaderReciteDock() {
  const dock = $("#readerReciteDock");
  if (!dock) return;
  closeReaderTypoPopover(false);
  if (typeof closeReaderSourcePopover === "function") closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  dock.hidden = false;
  syncReciteDockUI();
}

function closeReaderReciteDock(restoreFocus = false) {
  const dock = $("#readerReciteDock");
  const btn = $("#readerReciteDockBtn");
  if (!dock || dock.hidden) {
    syncReciteDockUI();
    return;
  }
  dock.hidden = true;
  syncReciteDockUI();
  if (restoreFocus && btn && btn.isConnected) btn.focus();
}

function toggleReaderReciteDock() {
  const dock = $("#readerReciteDock");
  if (!dock) return;
  if (dock.hidden) openReaderReciteDock();
  else closeReaderReciteDock(false);
}

function closeReaderTypoPopover(restoreFocus = false) {
  const pop = $("#readerTypoPopover");
  const btn = $("#readerTypoBtn");
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  if (btn) {
    btn.setAttribute("aria-expanded", "false");
    if (restoreFocus) btn.focus();
  }
}

function toggleReaderTypoPopover() {
  const pop = $("#readerTypoPopover");
  const btn = $("#readerTypoBtn");
  if (!pop || !btn) return;
  const willOpen = pop.hidden;
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  pop.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
  if (willOpen) {
    syncTypographyControlsUI();
    const range = $("#readerFontRange");
    if (range) range.focus();
  }
}

function openReaderGuideSheet() {
  const sheet = $("#readerGuideSheet");
  if (!sheet) return;
  closeReaderTypoPopover(false);
  closeReaderSourcePopover(false);
  closeReaderCollectionSheet(false);
  closeReaderReciteDock(false);
  pauseReaderAutoScroll();
  readerSheetTriggerEl = $("#readerGuideBtn");
  sheet.hidden = false;
  const closeBtn = $("#readerGuideCloseBtn") || $("#readerGuideDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderGuideSheet(restoreFocus = true) {
  const sheet = $("#readerGuideSheet");
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  const target = readerSheetTriggerEl || $("#readerGuideBtn");
  readerSheetTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus();
}

function renderReaderCollectionSheetList() {
  const list = $("#readerCollectionList");
  const item = state.activeReader && state.activeReader.item;
  if (!list || !item) return;
  const itemId = Number(item.id);
  list.innerHTML = "";
  state.collections.forEach(col => {
    const inCol = col.items.includes(itemId);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "col-pick-row sl";
    btn.dataset.colId = col.id;
    btn.setAttribute("aria-pressed", String(inCol));
    btn.innerHTML = `
      <span class="col-pick-main">
        ${ic(inCol ? "check_circle-fill" : "radio_button_unchecked", "s18")}
        <span>${escapeHtml(col.name)}</span>
      </span>
      <span class="col-pick-count">${col.items.length} عمل</span>
    `;
    btn.onclick = () => {
      const res = toggleItemInCollection(col.id, itemId);
      if (res.ok) {
        renderReaderCollectionSheetList();
        const msg = res.saved
          ? `تم الحفظ في «${col.name}»`
          : `تمت الإزالة من «${col.name}»`;
        toast(msg);
        announceStatus(msg);
      }
    };
    list.appendChild(btn);
  });
}

function openReaderCollectionSheet() {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || !state.activeReader || !state.activeReader.item) return;
  closeReaderTypoPopover(false);
  closeReaderGuideSheet(false);
  closeReaderReciteDock(false);
  pauseReaderAutoScroll();
  readerSheetTriggerEl = $("#readerSaveBtn");
  renderReaderCollectionSheetList();
  sheet.hidden = false;
  const closeBtn = $("#readerCollectionCloseBtn") || $("#readerCollectionDialog");
  if (closeBtn) closeBtn.focus();
}

function closeReaderCollectionSheet(restoreFocus = true) {
  const sheet = $("#readerCollectionSheet");
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  const target = readerSheetTriggerEl || $("#readerSaveBtn");
  readerSheetTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus();
}

function flushPendingReadingProgress() {
  if (readerScrollSaveTimer) {
    clearTimeout(readerScrollSaveTimer);
    readerScrollSaveTimer = null;
  }
  if (pendingReaderScrollState) {
    const { itemId, ratio, textLength } = pendingReaderScrollState;
    pendingReaderScrollState = null;
    recordReadingProgress(itemId, ratio, textLength, Date.now());
  }
}

function hideResumeChip() {
  const chip = $("#readerResumeChip");
  if (chip) chip.hidden = true;
}

function showResumeChipIfEligible(merged) {
  const chip = $("#readerResumeChip");
  const label = $("#readerResumeLabel");
  const btn = $("#readerResumeBtn");
  if (!chip || !label || !btn) return;
  const textLength = getItemReadingTextLength(merged);
  if (textLength <= READING_PROGRESS_MIN_CHARS) {
    chip.hidden = true;
    return;
  }
  const saved = getSavedReadingProgress(merged.id);
  if (!saved) {
    chip.hidden = true;
    return;
  }
  const pct = Math.max(1, Math.min(99, Math.round(saved.ratio * 100)));
  label.textContent = `متابعة القراءة من ${pct}%`;
  btn.onclick = () => {
    const scroller = $("#readerScroll");
    if (scroller) {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTo({ top: Math.round(saved.ratio * maxScroll), behavior: "smooth" });
    }
    chip.hidden = true;
    announceStatus(`تم الانتقال إلى ${pct}% من النص`);
  };
  chip.hidden = false;
}

function renderReaderItemContent(it, detail, dateKey) {
  const merged = detail
    ? { ...it, ...detail, execution_window: it.execution_window || detail.execution_window }
    : it;
  const itemId = "m-" + it.id;
  const desc = getItemDesc(merged);
  const timingHtml = renderTimingSummaryHtml(merged);
  const arabicText = typeof merged.arabic_text === "string" ? merged.arabic_text.trim() : "";
  const afterZiyarahText = typeof merged.after_ziyarah === "string" ? merged.after_ziyarah.trim() : "";
  const afterZiyarahHtml = afterZiyarahText
    ? `<section class="after-ziyarah-box" aria-label="دعاء ما بعد الزيارة والوداع"><h4 class="after-ziyarah-title">${ic("menu_book", "s16")}دعاء ما بعد الزيارة والوداع</h4><div class="after-ziyarah-text">${escapeHtml(afterZiyarahText)}</div></section>`
    : "";
  const qiblaBtnHtml = typeof renderQiblaLaunchButtonHtml === "function" ? renderQiblaLaunchButtonHtml() : "";
  const structural = isStructuralNote(merged);

  const textBlock = arabicText
    ? `<div class="arabic-box">${arabicText}</div>`
    : (structural
      ? ""
      : `<div class="pending-text-notice" role="status">${ic("menu_book", "s18")}<span>النص العربي الكامل لهذا العمل قيد التحقيق والإضافة من المصادر المعتمدة، ولم يُدرج بعد.</span></div>`);

  const steps = structural ? [] : getItemSteps(merged);
  const includeWudu = !structural && shouldIncludeWuduForItem(merged);
  const totalSteps = structural ? 0 : getAccordionItems(steps, { includeWudu }).length;
  const progress = structural ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const textLength = getItemReadingTextLength(merged);

  const readerCtx = { dateKey, itemId, title: it.title, item: merged, totalSteps, textLength };
  state.activeReader = readerCtx;

  const bodyEl = $("#readerBody");
  if (bodyEl) {
    const prepItems = structural ? [] : getAccordionItems(steps, { includeWudu });
    const prepDisclosureHtml = (!structural && prepItems.length > 0)
      ? `<details class="prep-disclosure" id="readerPrepDisclosure"${arabicText ? "" : " open"}>
          <summary>
            <span class="prep-disclosure-title">${ic(includeWudu ? "water_drop" : "menu_book", "s18")}آداب وكيفية الأداء</span>
            ${ic("expand_more", "s20 prep-disclosure-chev")}
          </summary>
          <div class="prep-disclosure-body">
            ${prepItems.map(p => `<div class="prep-step"><h4 class="prep-step-title">${ic(p.icon || "menu_book", "s16")}${p.title}</h4><div class="prep-step-body">${p.body}</div></div>`).join("")}
            <button type="button" class="btn tonal sl" id="readerOpenChecklistBtn">${ic("task_alt", "s18")}فتح قائمة المتابعة التفاعلية</button>
          </div>
        </details>`
      : "";
    bodyEl.innerHTML = arabicText
      ? `
        ${textBlock}
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${afterZiyarahHtml}
        ${qiblaBtnHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
        ${prepDisclosureHtml}
      `
      : `
        ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
        ${textBlock}
        ${afterZiyarahHtml}
        ${qiblaBtnHtml}
        ${timingHtml}
        ${renderProvenanceHtml(merged)}
        ${prepDisclosureHtml}
      `;
    bindModalQiblaLauncher(bodyEl);
    const openChecklistBtn = bodyEl.querySelector("#readerOpenChecklistBtn");
    if (openChecklistBtn) openChecklistBtn.onclick = () => openReaderGuideSheet();
  }

  const guideBtn = $("#readerGuideBtn");
  const guideTitle = $("#readerGuideTitle");
  const guideBody = $("#readerGuideBody");
  const guideIcon = includeWudu ? "water_drop" : "menu_book";
  const guideLabel = includeWudu ? "إرشادات التحضير والوضوء" : "إرشادات التحضير والأداء";
  if (guideBtn) {
    guideBtn.hidden = structural;
    guideBtn.setAttribute("aria-label", guideLabel);
    guideBtn.setAttribute("title", includeWudu ? "التحضير والوضوء" : "التحضير والأداء");
    setSvgIcon($(".ms", guideBtn), guideIcon);
  }
  if (guideTitle) {
    guideTitle.innerHTML = `${ic(guideIcon, "s18")}${guideLabel}`;
  }
  if (guideBody) {
    if (structural) {
      guideBody.innerHTML = "";
    } else {
      const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("readerOptWuduPanel");
      guideBody.innerHTML = `
        ${buildModalProgressBarHtml(progress, totalSteps)}
        ${buildAccordionHtml(steps, progress, { includeWudu, defaultOpenFirst: !arabicText })}
        ${optionalWuduHtml}
      `;
      bindModalChecklistHandlers(guideBody, readerCtx);
      bindOptionalWuduHandlers(guideBody);
    }
  }

  syncReaderSaveButton(merged);
  syncTypographyControlsUI();

  const scroller = $("#readerScroll");
  if (scroller) scroller.scrollTop = 0;
  const scrollTopBtn = $("#readerScrollTopBtn");
  if (scrollTopBtn) scrollTopBtn.hidden = true;
  showResumeChipIfEligible(merged);
}

async function openItemReader(it, { dateObj = state.hijri, triggerEl = null } = {}) {
  const token = cancelModalRequest();
  closeHeaderPopovers();
  closeReaderTypoPopover(false);
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  flushPendingReadingProgress();

  const rv = $("#readerView");
  if (!rv) return;
  const wasHidden = rv.hidden;
  if (wasHidden) {
    readerTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }

  const dateKey = getHijriDateKey(dateObj || state.hijri);
  $("#readerTitle").textContent = it.title;
  state.activeReader = { dateKey, itemId: "m-" + it.id, title: it.title, item: it, totalSteps: 0, textLength: getItemReadingTextLength(it) };
  syncReaderSaveButton(it);
  syncTypographyControlsUI();
  hideResumeChip();
  recordRecentRead(it.id);

  setBackgroundInert(true);
  const gs = $("#globalSearchModalRoot");
  if (gs && !gs.hidden) gs.inert = true;
  rv.inert = false;
  rv.hidden = false;
  readerWakeLockUnavailable = false;
  syncReciteDockUI();
  if (state.readerKeepAwake) {
    acquireReaderWakeLock();
  }

  if (wasHidden) {
    state.readerHistoryPushed = false;
    try {
      if (typeof history !== "undefined" && typeof history.pushState === "function") {
        if (!(history.state && history.state.mafatihReader)) {
          history.pushState({ mafatihReader: true, itemId: it.id }, "");
          state.readerHistoryPushed = true;
        }
      }
    } catch {
      state.readerHistoryPushed = false;
    }
  }

  const backBtn = $("#readerBackBtn") || rv;
  if (backBtn) backBtn.focus();

  if (typeof ensureCitationsLoaded === "function") {
    ensureCitationsLoaded();
  }

  if ("guide" in it || "arabic_text" in it) {
    renderReaderItemContent(it, null, dateKey);
    return;
  }

  const cached = itemDetailCache.get(it.id);
  if (cached) {
    renderReaderItemContent(it, cached, dateKey);
    return;
  }

  const desc = getItemDesc(it);
  const timingHtml = renderTimingSummaryHtml(it);
  $("#readerBody").innerHTML = `
    ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
    ${timingHtml}
    <div class="dlg-state" role="status" aria-live="polite">
      ${ic("hourglass_top", "s20")}
      <p class="dlg-state-text">جارٍ تحميل تفاصيل العمل...</p>
    </div>
  `;

  const controller = new AbortController();
  modalAbortController = controller;

  try {
    const detail = await fetchItemDetail(it.id, controller.signal);
    itemDetailCache.set(it.id, detail);
    if (token !== modalRequestToken || rv.hidden) return;
    renderReaderItemContent(it, detail, dateKey);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (token !== modalRequestToken || rv.hidden) return;
    $("#readerBody").innerHTML = `
      ${desc ? `<p class="dlg-desc">${desc}</p>` : ""}
      ${timingHtml}
      <div class="dlg-state" role="alert">
        ${ic("cloud_off", "s20")}
        <p class="dlg-state-text">تعذر تحميل تفاصيل هذا العمل. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.</p>
        <p class="dlg-state-hint">تلميح: عند عودة الاتصال، يمكنك تحميل حزمة القراءة دون إنترنت من تبويب «مكتبتي» لقراءة جميع الأعمال في أي وقت.</p>
        <button type="button" class="btn tonal sl" id="readerRetryBtn">${ic("refresh", "s18")}إعادة المحاولة</button>
      </div>
    `;
    const retryBtn = $("#readerRetryBtn");
    if (retryBtn) retryBtn.onclick = () => openItemReader(it, { dateObj, triggerEl: readerTriggerEl });
  } finally {
    if (modalAbortController === controller) modalAbortController = null;
  }
}

function closeReader({ fromPopstate = false } = {}) {
  flushPendingReadingProgress();
  cancelModalRequest();
  stopReaderAutoScroll({ silent: true, reachedEnd: false });
  closeReaderReciteDock(false);
  releaseReaderWakeLock();
  closeReaderTypoPopover(false);
  closeReaderSourcePopover(false);
  closeReaderGuideSheet(false);
  closeReaderCollectionSheet(false);
  hideResumeChip();
  const scrollTopBtn = $("#readerScrollTopBtn");
  if (scrollTopBtn) scrollTopBtn.hidden = true;

  const rv = $("#readerView");
  if (!rv || rv.hidden) return;
  rv.hidden = true;
  rv.inert = false;
  state.activeReader = null;

  const shouldPopHistory = !fromPopstate && state.readerHistoryPushed;
  state.readerHistoryPushed = false;
  if (shouldPopHistory) {
    try {
      if (typeof history !== "undefined" && typeof history.back === "function") {
        history.back();
      }
    } catch {}
  }

  const gs = $("#globalSearchModalRoot");
  if (gs && !gs.hidden) gs.inert = false;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = readerTriggerEl;
  readerTriggerEl = null;
  if (target && target.isConnected) target.focus();
}

window.addEventListener("popstate", () => {
  const rv = $("#readerView");
  if (rv && !rv.hidden) {
    closeReader({ fromPopstate: true });
  }
});

if ($("#readerScroll")) {
  $("#readerScroll").addEventListener("scroll", () => {
    const scroller = $("#readerScroll");
    const scrollTopBtn = $("#readerScrollTopBtn");
    if (scrollTopBtn) scrollTopBtn.hidden = scroller.scrollTop <= 300;
    const ctx = state.activeReader;
    if (!ctx || !ctx.item || ctx.textLength <= READING_PROGRESS_MIN_CHARS) return;
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    if (maxScroll <= 20) return;
    const ratio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
    pendingReaderScrollState = {
      itemId: ctx.item.id,
      ratio,
      textLength: ctx.textLength
    };
    if (readerScrollSaveTimer) clearTimeout(readerScrollSaveTimer);
    readerScrollSaveTimer = setTimeout(() => {
      flushPendingReadingProgress();
    }, READING_PROGRESS_DEBOUNCE_MS);
  }, { passive: true });
  $("#readerScroll").addEventListener("touchstart", () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  }, { passive: true });
  $("#readerScroll").addEventListener("wheel", () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  }, { passive: true });
  $("#readerScroll").addEventListener("pointerdown", () => {
    if (readerAutoScrollRunning) pauseReaderAutoScroll("user");
  }, { passive: true });
}
if ($("#readerScrollTopBtn")) {
  $("#readerScrollTopBtn").onclick = () => {
    pauseReaderAutoScroll("user");
    const scroller = $("#readerScroll");
    if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
    announceStatus("العودة إلى أعلى النص");
  };
}

if ($("#readerBackBtn")) $("#readerBackBtn").onclick = () => closeReader({ fromPopstate: false });
if ($("#readerSaveBtn")) $("#readerSaveBtn").onclick = () => openReaderCollectionSheet();
if ($("#readerShareBtn")) $("#readerShareBtn").onclick = () => shareActiveItem();
if ($("#readerGuideBtn")) $("#readerGuideBtn").onclick = () => openReaderGuideSheet();
if ($("#readerAutoScrollBtn")) $("#readerAutoScrollBtn").onclick = () => toggleReaderAutoScroll();
if ($("#readerReciteDockBtn")) $("#readerReciteDockBtn").onclick = () => toggleReaderReciteDock();
if ($("#readerReciteDockCloseBtn")) $("#readerReciteDockCloseBtn").onclick = () => closeReaderReciteDock(true);
if ($("#readerAutoScrollToggleBtn")) $("#readerAutoScrollToggleBtn").onclick = () => toggleReaderAutoScroll();
if ($("#readerSpeedDecBtn")) $("#readerSpeedDecBtn").onclick = () => stepReaderAutoScrollSpeed(-1);
if ($("#readerSpeedIncBtn")) $("#readerSpeedIncBtn").onclick = () => stepReaderAutoScrollSpeed(1);
if ($("#readerKeepAwakeBtn")) {
  $("#readerKeepAwakeBtn").onclick = () => {
    const on = applyReaderKeepAwake(!state.readerKeepAwake, true);
    announceStatus(on ? "تم تفعيل إبقاء الشاشة مضاءة" : "تم إيقاف إبقاء الشاشة مضاءة");
  };
}
if ($("#readerTypoBtn")) $("#readerTypoBtn").onclick = () => toggleReaderTypoPopover();
if ($("#readerSourceBtn")) $("#readerSourceBtn").onclick = () => toggleReaderSourcePopover();
if ($("#readerResumeDismissBtn")) $("#readerResumeDismissBtn").onclick = () => hideResumeChip();

if ($("#readerFontDecBtn")) $("#readerFontDecBtn").onclick = () => stepReaderFontSize(-READER_FONT_STEP);
if ($("#readerFontIncBtn")) $("#readerFontIncBtn").onclick = () => stepReaderFontSize(READER_FONT_STEP);
if ($("#readerFontRange")) {
  $("#readerFontRange").oninput = e => {
    applyReaderFontSize(Number(e.target.value), true);
  };
}
$$("#readerLineHeightGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const lh = applyReaderLineHeight(Number(btn.dataset.lh), true);
    announceStatus(`تباعد الأسطر ${lh}`);
  };
});
if ($("#readerSepiaToggle")) {
  $("#readerSepiaToggle").onchange = e => {
    const on = applyReaderSepia(e.target.checked, true);
    announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
  };
}
$$("#readerAutoScrollSpeedGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const spd = applyReaderAutoScrollSpeed(Number(btn.dataset.speed), true);
    announceStatus(`سرعة التمرير التلقائي ${getReaderAutoScrollSpeedLabel(spd)}`);
  };
});
if ($("#readerKeepAwakeToggle")) {
  $("#readerKeepAwakeToggle").onchange = e => {
    const on = applyReaderKeepAwake(e.target.checked, true);
    announceStatus(on ? "تم تفعيل إبقاء الشاشة مضاءة أثناء القراءة" : "تم إيقاف إبقاء الشاشة مضاءة أثناء القراءة");
  };
}

if ($("#readerGuideCloseBtn")) $("#readerGuideCloseBtn").onclick = () => closeReaderGuideSheet(true);
if ($("#readerGuideScrim")) $("#readerGuideScrim").onclick = () => closeReaderGuideSheet(true);
if ($("#readerCollectionCloseBtn")) $("#readerCollectionCloseBtn").onclick = () => closeReaderCollectionSheet(true);
if ($("#readerCollectionScrim")) $("#readerCollectionScrim").onclick = () => closeReaderCollectionSheet(true);

if ($("#readerNewColForm")) {
  $("#readerNewColForm").onsubmit = e => {
    e.preventDefault();
    const input = $("#readerNewColInput");
    const name = input ? input.value : "";
    const res = createCollection(name);
    if (!res.ok) {
      toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة");
      return;
    }
    if (input) input.value = "";
    const activeItem = state.activeReader && state.activeReader.item;
    if (activeItem) {
      toggleItemInCollection(res.collection.id, activeItem.id);
    }
    renderReaderCollectionSheetList();
    toast(`تم إنشاء «${res.collection.name}» وحفظ العمل فيها`);
    announceStatus(`تم إنشاء مجموعة ${res.collection.name}`);
  };
}

if ($("#readerView")) {
  $("#readerView").addEventListener("click", e => {
    const pop = $("#readerTypoPopover");
    const btn = $("#readerTypoBtn");
    if (pop && !pop.hidden && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
      closeReaderTypoPopover(false);
    }
    const srcPop = $("#readerSourcePopover");
    const srcBtn = $("#readerSourceBtn");
    if (srcPop && !srcPop.hidden && !srcPop.contains(e.target) && (!srcBtn || !srcBtn.contains(e.target))) {
      closeReaderSourcePopover(false);
    }
  });
}

if ($("#modalDialog")) {
  $("#modalDialog").addEventListener("click", e => {
    const srcPop = $("#dlgSourcePopover");
    const srcBtn = $("#dlgSourceBtn");
    if (srcPop && !srcPop.hidden && !srcPop.contains(e.target) && (!srcBtn || !srcBtn.contains(e.target))) {
      closeDlgSourcePopover(false);
    }
  });
}

if ($("#settingsFontDecBtn")) $("#settingsFontDecBtn").onclick = () => stepReaderFontSize(-READER_FONT_STEP);
if ($("#settingsFontIncBtn")) $("#settingsFontIncBtn").onclick = () => stepReaderFontSize(READER_FONT_STEP);
if ($("#settingsFontRange")) {
  $("#settingsFontRange").oninput = e => {
    applyReaderFontSize(Number(e.target.value), true);
  };
}
$$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const size = applyReaderFontSize(Number(btn.dataset.fontSize), true);
    announceStatus(`حجم الخط ${size}`);
  };
});
$$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const lh = applyReaderLineHeight(Number(btn.dataset.lh), true);
    announceStatus(`تباعد الأسطر ${lh}`);
  };
});
if ($("#settingsSepiaToggle")) {
  $("#settingsSepiaToggle").onchange = e => {
    const on = applyReaderSepia(e.target.checked, true);
    announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
  };
}
if ($("#settingsResetDisplayBtn")) {
  $("#settingsResetDisplayBtn").onclick = () => {
    applyTheme("light");
    applyContrast("normal", true);
    applyReaderPrefs({ fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false }, true);
    toast("تمت إعادة ضبط إعدادات المظهر والخط");
    announceStatus("تمت إعادة ضبط إعدادات المظهر والخط");
  };
}
if ($("#settingsOpenBackupBtn")) {
  $("#settingsOpenBackupBtn").onclick = () => openBackupModal($("#settingsOpenBackupBtn"), { initialTab: "export" });
}
/* Global Keyboard Handler for Dialog Focus Traps & Popover Escape */
function handleDialogKeydown(e, dlg, onClose) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    onClose();
    return;
  }
  if (e.key === "Tab") {
    const focusables = getDialogFocusables(dlg);
    if (!focusables.length) {
      e.preventDefault();
      dlg.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !dlg.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !dlg.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }
}

document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || "").toLowerCase() === "k") {
    const gs = $("#globalSearchModalRoot");
    if (gs && !gs.hidden && !gs.inert) {
      e.preventDefault();
      if ($("#globalSearchInput")) $("#globalSearchInput").focus();
      return;
    }
    if (!isAnyOverlayOpen()) {
      e.preventDefault();
      openGlobalSearchModal(document.activeElement instanceof HTMLElement ? document.activeElement : $("#globalSearchBtn"));
      return;
    }
  }
  if ($("#qadaModalRoot") && !$("#qadaModalRoot").hidden) {
    handleDialogKeydown(e, $("#qadaModalDialog"), closeQadaModal);
    return;
  }
  if ($("#tasbihModalRoot") && !$("#tasbihModalRoot").hidden) {
    handleDialogKeydown(e, $("#tasbihModalDialog"), closeTasbihModal);
    return;
  }
  if ($("#catModalRoot") && !$("#catModalRoot").hidden) {
    handleDialogKeydown(e, $("#catModalDialog"), () => closeCatModal(true));
    return;
  }
  if ($("#modalRoot") && !$("#modalRoot").hidden) {
    handleDialogKeydown(e, $("#modalDialog"), () => {
      if ($("#dlgSourcePopover") && !$("#dlgSourcePopover").hidden) {
        closeDlgSourcePopover(true);
      } else {
        closeModal({ fromEscape: true });
      }
    });
    return;
  }
  if ($("#readerCollectionSheet") && !$("#readerCollectionSheet").hidden) {
    handleDialogKeydown(e, $("#readerCollectionDialog"), () => closeReaderCollectionSheet(true));
    return;
  }
  if ($("#readerGuideSheet") && !$("#readerGuideSheet").hidden) {
    handleDialogKeydown(e, $("#readerGuideDialog"), () => closeReaderGuideSheet(true));
    return;
  }
  if ($("#readerView") && !$("#readerView").hidden) {
    handleDialogKeydown(e, $("#readerView"), () => {
      if ($("#readerSourcePopover") && !$("#readerSourcePopover").hidden) {
        closeReaderSourcePopover(true);
      } else if ($("#readerTypoPopover") && !$("#readerTypoPopover").hidden) {
        closeReaderTypoPopover(true);
      } else {
        closeReader({ fromPopstate: false });
      }
    });
    return;
  }
  if ($("#globalSearchModalRoot") && !$("#globalSearchModalRoot").hidden) {
    handleDialogKeydown(e, $("#globalSearchDialog"), () => closeGlobalSearchModal(true));
    return;
  }
  if (e.key === "Escape") {
    const trigger = closeHeaderPopovers();
    if (trigger) {
      e.preventDefault();
      trigger.focus();
    }
  }
});

/* Qada Prayer & Fasting Ledger + Opt-in Auto-Accrual (#qadaModalRoot) */
const QADA_CATEGORIES = [
  { id: "subh", label: "الصبح", name: "صلاة الصبح", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "dhuhr", label: "الظهر", name: "صلاة الظهر", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "asr", label: "العصر", name: "صلاة العصر", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "maghrib", label: "المغرب", name: "صلاة المغرب", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "isha", label: "العشاء", name: "صلاة العشاء", unit: "صلاة", isPrayer: true, isObligatory: true },
  { id: "ayat", label: "صلاة الآيات", name: "صلاة الآيات", unit: "صلاة", isPrayer: true, isObligatory: false },
  { id: "fasting", label: "الصيام", name: "قضاء الصيام", unit: "يوم", isPrayer: false, isObligatory: false }
];
const QADA_MAX_RECONCILED_DATES = 120;

function getQadaCategories() {
  return QADA_CATEGORIES;
}

function getQadaLedgerKey() {
  return typeof QADA_LEDGER_KEY === "string" ? QADA_LEDGER_KEY : "mafatih_qada_ledger";
}

function getQadaAutoAccrualMaxDays() {
  return typeof QADA_AUTO_ACCRUAL_MAX_DAYS === "number" && QADA_AUTO_ACCRUAL_MAX_DAYS > 0
    ? QADA_AUTO_ACCRUAL_MAX_DAYS
    : 7;
}

function getQadaCategoryIds() {
  return typeof QADA_CATEGORY_IDS !== "undefined" && Array.isArray(QADA_CATEGORY_IDS)
    ? QADA_CATEGORY_IDS
    : QADA_CATEGORIES.map(c => c.id);
}

function getQadaMaxCount() {
  return typeof QADA_MAX_COUNT === "number" && QADA_MAX_COUNT > 0 ? QADA_MAX_COUNT : 1000000;
}

function getQadaDailyPaceMin() {
  return typeof QADA_DAILY_PACE_MIN === "number" ? QADA_DAILY_PACE_MIN : 1;
}

function getQadaDailyPaceMax() {
  return typeof QADA_DAILY_PACE_MAX === "number" ? QADA_DAILY_PACE_MAX : 5;
}

function getQadaRecentLogMax() {
  return typeof QADA_RECENT_LOG_MAX === "number" && QADA_RECENT_LOG_MAX > 0 ? QADA_RECENT_LOG_MAX : 20;
}

function createDefaultQadaLedger() {
  const counts = {};
  const baselines = {};
  getQadaCategoryIds().forEach(id => {
    counts[id] = 0;
    baselines[id] = 0;
  });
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

function clampQadaInt(val, max = getQadaMaxCount()) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function normalizeQadaCount(val) {
  return clampQadaInt(val);
}

function ensureQadaLedgerState() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  return state.qadaLedger;
}

function cloneQadaLedger(ledger) {
  return normalizeQadaLedger(ledger);
}

function getQadaTotalCount(ledger = state.qadaLedger) {
  return getQadaTotals(ledger).grandTotal;
}

function isQadaValidHijriKey(key) {
  if (typeof isValidHijriDateKey === "function") return isValidHijriDateKey(key);
  return /^\d{4}-\d{2}-\d{2}$/.test(String(key || "")) && Number(String(key).slice(0, 4)) < 1900;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const srcCounts = raw.counts && typeof raw.counts === "object" && !Array.isArray(raw.counts) ? raw.counts : raw;
  const srcBaselines = raw.baselines && typeof raw.baselines === "object" && !Array.isArray(raw.baselines) ? raw.baselines : null;
  getQadaCategoryIds().forEach(id => {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  });
  if (typeof raw.dailyPace === "number" && Number.isInteger(raw.dailyPace) && raw.dailyPace >= getQadaDailyPaceMin() && raw.dailyPace <= getQadaDailyPaceMax()) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    const sanitize = typeof sanitizeQadaLogEntry === "function" ? sanitizeQadaLogEntry : (e => e);
    const cleaned = raw.recentLog.map(sanitize).filter(Boolean);
    base.recentLog = cleaned.slice(-getQadaRecentLogMax());
  }
  base.autoAccrualEnabled = raw.autoAccrualEnabled === true;
  base.lastReconciledDate = isQadaValidHijriKey(raw.lastReconciledDate) ? String(raw.lastReconciledDate) : "";
  const recSet = new Set();
  if (Array.isArray(raw.reconciledDates)) {
    raw.reconciledDates.forEach(k => {
      if (isQadaValidHijriKey(k)) recSet.add(String(k));
    });
  }
  if (base.lastReconciledDate) recSet.add(base.lastReconciledDate);
  base.reconciledDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  if (base.reconciledDates.length && (!base.lastReconciledDate || base.reconciledDates[base.reconciledDates.length - 1] > base.lastReconciledDate)) {
    base.lastReconciledDate = base.reconciledDates[base.reconciledDates.length - 1];
  }
  return base;
}

function saveQadaLedger() {
  state.qadaLedger = normalizeQadaLedger(state.qadaLedger);
  try {
    localStorage.setItem(getQadaLedgerKey(), JSON.stringify(state.qadaLedger));
  } catch {}
  return state.qadaLedger;
}

function loadQadaLedger() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(getQadaLedgerKey());
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  state.qadaLedger = normalizeQadaLedger(parsed);
  return state.qadaLedger;
}

function getQadaTotals(ledger = state.qadaLedger) {
  const norm = normalizeQadaLedger(ledger);
  const dailyPrayersTotal = getObligatoryPrayerIds().reduce((sum, id) => sum + (norm.counts[id] || 0), 0);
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

function adjustQadaCount(categoryId, delta) {
  if (!getQadaCategoryIds().includes(categoryId)) return 0;
  if (!state.qadaLedger) loadQadaLedger();
  const current = ensureQadaLedgerState();
  const prev = clampQadaInt(current.counts[categoryId]);
  const next = clampQadaInt(prev + (Number(delta) || 0));
  if (next !== prev) {
    state.qadaUndoSnapshot = cloneQadaLedger(current);
    current.counts[categoryId] = next;
    if (current.baselines && next > (current.baselines[categoryId] || 0)) {
      current.baselines[categoryId] = next;
    }
    saveQadaLedger();
  }
  return next;
}

function setQadaCount(categoryId, value) {
  if (!getQadaCategoryIds().includes(categoryId)) return { changed: false, ledger: ensureQadaLedgerState() };
  const current = ensureQadaLedgerState();
  const prevVal = clampQadaInt(current.counts[categoryId]);
  const nextVal = clampQadaInt(value);
  if (nextVal === prevVal) return { changed: false, value: prevVal, ledger: current };
  state.qadaUndoSnapshot = cloneQadaLedger(current);
  current.counts[categoryId] = nextVal;
  saveQadaLedger();
  return { changed: true, value: nextVal, ledger: state.qadaLedger };
}

function logQadaDay() {
  const current = ensureQadaLedgerState();
  const dailyIds = getObligatoryPrayerIds();
  const hasAny = dailyIds.some(id => clampQadaInt(current.counts[id]) > 0);
  if (!hasAny) return { changed: false, decremented: 0, ledger: current };
  state.qadaUndoSnapshot = cloneQadaLedger(current);
  let decremented = 0;
  dailyIds.forEach(id => {
    if (current.counts[id] > 0) {
      current.counts[id] = clampQadaInt(current.counts[id] - 1);
      decremented++;
    }
  });
  saveQadaLedger();
  return { changed: true, decremented, ledger: state.qadaLedger };
}

function calculateBulkQada(years, months, days, fastingDays = 0) {
  const y = clampQadaInt(years);
  const m = clampQadaInt(months);
  const d = clampQadaInt(days);
  const f = clampQadaInt(fastingDays);
  const prayerDays = clampQadaInt(y * 365 + m * 30 + d);
  return {
    years: y,
    months: m,
    days: d,
    prayerDays,
    totalPrayers: prayerDays * getObligatoryPrayerIds().length,
    fastingDays: f
  };
}

function applyBulkQada(years, months, days, fastingDays = 0) {
  const calc = calculateBulkQada(years, months, days, fastingDays);
  const current = ensureQadaLedgerState();
  if (calc.prayerDays === 0 && calc.fastingDays === 0) {
    return { changed: false, calc, ledger: current };
  }
  state.qadaUndoSnapshot = cloneQadaLedger(current);
  if (calc.prayerDays > 0) {
    getObligatoryPrayerIds().forEach(id => {
      const nextVal = clampQadaInt((current.counts[id] || 0) + calc.prayerDays);
      current.counts[id] = nextVal;
      if (current.baselines && nextVal > (current.baselines[id] || 0)) {
        current.baselines[id] = nextVal;
      }
    });
  }
  if (calc.fastingDays > 0) {
    const nextFast = clampQadaInt((current.counts.fasting || 0) + calc.fastingDays);
    current.counts.fasting = nextFast;
    if (current.baselines && nextFast > (current.baselines.fasting || 0)) {
      current.baselines.fasting = nextFast;
    }
  }
  saveQadaLedger();
  return { changed: true, calc, ledger: state.qadaLedger };
}

function undoQadaChange() {
  if (!state.qadaUndoSnapshot) return { changed: false, ledger: ensureQadaLedgerState() };
  state.qadaLedger = normalizeQadaLedger(state.qadaUndoSnapshot);
  state.qadaUndoSnapshot = null;
  saveQadaLedger();
  return { changed: true, ledger: state.qadaLedger };
}

function resetQadaLedger() {
  const current = ensureQadaLedgerState();
  const total = getQadaTotalCount(current);
  if (total > 0) {
    state.qadaUndoSnapshot = cloneQadaLedger(current);
  }
  getQadaCategoryIds().forEach(id => { current.counts[id] = 0; });
  saveQadaLedger();
  return { changed: total > 0, ledger: state.qadaLedger };
}

function computeQadaBulkDelta({ years = 0, months = 0, days = 0, includePrayers = true, includeFasting = false } = {}) {
  const y = clampQadaInt(years, 100);
  const m = clampQadaInt(months, 1200);
  const d = clampQadaInt(days, 36500);
  const totalPrayerDays = y * 365 + m * 30 + d;
  const perDailyPrayer = includePrayers ? totalPrayerDays : 0;
  const totalPrayersAdded = perDailyPrayer * getObligatoryPrayerIds().length;
  const fastingDaysAdded = includeFasting ? (y * 30 + m * 30 + d) : 0;
  return {
    years: y,
    months: m,
    days: d,
    totalPrayerDays,
    perDailyPrayer,
    totalPrayersAdded,
    fastingDaysAdded
  };
}

function applyQadaBulkCalculation(opts = {}) {
  const delta = computeQadaBulkDelta(opts);
  if (delta.totalPrayersAdded <= 0 && delta.fastingDaysAdded <= 0) {
    return { applied: false, delta };
  }
  if (!state.qadaLedger) loadQadaLedger();
  state.qadaUndoSnapshot = cloneQadaLedger(state.qadaLedger);
  if (delta.perDailyPrayer > 0) {
    getObligatoryPrayerIds().forEach(pid => {
      const nextVal = clampQadaInt((state.qadaLedger.counts[pid] || 0) + delta.perDailyPrayer);
      state.qadaLedger.counts[pid] = nextVal;
      if (state.qadaLedger.baselines && nextVal > (state.qadaLedger.baselines[pid] || 0)) {
        state.qadaLedger.baselines[pid] = nextVal;
      }
    });
  }
  if (delta.fastingDaysAdded > 0) {
    const nextFast = clampQadaInt((state.qadaLedger.counts.fasting || 0) + delta.fastingDaysAdded);
    state.qadaLedger.counts.fasting = nextFast;
    if (state.qadaLedger.baselines && nextFast > (state.qadaLedger.baselines.fasting || 0)) {
      state.qadaLedger.baselines.fasting = nextFast;
    }
  }
  saveQadaLedger();
  return { applied: true, delta };
}

function setQadaAutoAccrualEnabled(enabled) {
  if (!state.qadaLedger) loadQadaLedger();
  state.qadaLedger.autoAccrualEnabled = Boolean(enabled);
  saveQadaLedger();
  return state.qadaLedger.autoAccrualEnabled;
}

function getPendingQadaAccrual(history = state.worshipHistory, ledger = state.qadaLedger, now) {
  const normLedger = normalizeQadaLedger(ledger);
  if (!normLedger.autoAccrualEnabled) {
    return { items: [], totalMissed: 0, dateKeys: [], yesterdayKey: "" };
  }
  const todayHijri = typeof resolveHijriDate === "function" ? resolveHijriDate(now) : (state && state.hijri);
  if (!todayHijri || typeof addHijriDays !== "function" || typeof getHijriDateKey !== "function") {
    return { items: [], totalMissed: 0, dateKeys: [], yesterdayKey: "" };
  }
  const safeHist = history && typeof history === "object" ? history : {};
  const obligatoryIds = getObligatoryPrayerIds();
  const maxDays = getQadaAutoAccrualMaxDays();
  const reconciledSet = new Set(normLedger.reconciledDates);
  const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
  const items = [];
  let totalMissed = 0;

  for (let offset = maxDays; offset >= 1; offset--) {
    const h = addHijriDays(todayHijri, -offset);
    const dateKey = getHijriDateKey(h);
    if (!isQadaValidHijriKey(dateKey)) continue;
    if (normLedger.lastReconciledDate && dateKey <= normLedger.lastReconciledDate) continue;
    if (reconciledSet.has(dateKey)) continue;

    const dayEntry = safeHist[dateKey];
    let missed = [];
    if (dayEntry && typeof dayEntry === "object") {
      missed = obligatoryIds.filter(pid => !dayEntry.stations?.[pid]?.done);
    } else if (normLedger.lastReconciledDate || offset === 1) {
      missed = obligatoryIds.slice();
    } else {
      continue;
    }

    if (missed.length > 0) {
      items.push({ dateKey, missed });
      totalMissed += missed.length;
    }
  }

  return {
    items,
    totalMissed,
    dateKeys: items.map(it => it.dateKey),
    yesterdayKey
  };
}

function reconcilePendingQadaAccrual(action, history = state.worshipHistory, now) {
  if (!state.qadaLedger) loadQadaLedger();
  const pending = getPendingQadaAccrual(history, state.qadaLedger, now);
  if (!pending.items.length) {
    return { applied: 0, dates: [], action };
  }
  let applied = 0;
  if (action === "confirm") {
    pending.items.forEach(item => {
      item.missed.forEach(pid => {
        if (getQadaCategoryIds().includes(pid)) {
          const nextVal = clampQadaInt((state.qadaLedger.counts[pid] || 0) + 1);
          state.qadaLedger.counts[pid] = nextVal;
          if (state.qadaLedger.baselines && nextVal > (state.qadaLedger.baselines[pid] || 0)) {
            state.qadaLedger.baselines[pid] = nextVal;
          }
          applied++;
        }
      });
    });
  }
  const recSet = new Set(state.qadaLedger.reconciledDates || []);
  pending.dateKeys.forEach(k => recSet.add(k));
  if (pending.yesterdayKey && isQadaValidHijriKey(pending.yesterdayKey)) {
    recSet.add(pending.yesterdayKey);
  }
  const sortedDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  state.qadaLedger.reconciledDates = sortedDates;
  const latest = sortedDates.length ? sortedDates[sortedDates.length - 1] : state.qadaLedger.lastReconciledDate;
  if (latest && (!state.qadaLedger.lastReconciledDate || latest > state.qadaLedger.lastReconciledDate)) {
    state.qadaLedger.lastReconciledDate = latest;
  }
  saveQadaLedger();
  return { applied, dates: pending.dateKeys, action };
}

function formatQadaPendingSummary(pending) {
  if (!pending || !pending.items.length) return "";
  const parts = pending.items.map(item => {
    const names = item.missed.map(pid => OBLIGATORY_SHORT_LABELS[pid] || pid).join("، ");
    const dayTag = item.dateKey === pending.yesterdayKey ? `الأمس (${item.dateKey})` : item.dateKey;
    return `${dayTag}: ${names}`;
  });
  return `العدد المقترح: ${pending.totalMissed} صلاة — ${parts.join(" • ")}`;
}

function renderTrackerQadaSummary(now = new Date()) {
  const prayersEl = $("#qadaSummaryPrayersVal");
  const fastingEl = $("#qadaSummaryFastingVal");
  const banner = $("#qadaAccrualBanner");
  const summaryEl = $("#qadaAccrualSummary");
  if (!prayersEl && !banner) return;

  if (!state.qadaLedger) loadQadaLedger();
  const totals = getQadaTotals(state.qadaLedger);
  if (prayersEl) prayersEl.textContent = `الصلوات: ${totals.prayersTotal}`;
  if (fastingEl) fastingEl.textContent = `الصيام: ${totals.fastingTotal} يوم`;

  if (banner) {
    const pending = getPendingQadaAccrual(state.worshipHistory, state.qadaLedger, now);
    if (pending.items.length > 0) {
      if (summaryEl) summaryEl.textContent = formatQadaPendingSummary(pending);
      banner.hidden = false;
    } else {
      if (summaryEl) summaryEl.textContent = "";
      banner.hidden = true;
    }
  }
}

function readQadaCalcInputs() {
  return {
    years: Number($("#qadaCalcYears")?.value || 0),
    months: Number($("#qadaCalcMonths")?.value || 0),
    days: Number($("#qadaCalcDays")?.value || 0),
    includePrayers: Boolean($("#qadaCalcIncludePrayers")?.checked),
    includeFasting: Boolean($("#qadaCalcIncludeFasting")?.checked)
  };
}

function renderQadaCalcPreview() {
  const previewEl = $("#qadaCalcPreview");
  const applyBtn = $("#qadaCalcApplyBtn");
  if (!previewEl) return;
  const delta = computeQadaBulkDelta(readQadaCalcInputs());
  const parts = [];
  if (delta.perDailyPrayer > 0) {
    parts.push(`+${delta.perDailyPrayer} لكل صلاة يومية (الإجمالي ${delta.totalPrayersAdded} صلاة)`);
  }
  if (delta.fastingDaysAdded > 0) {
    parts.push(`+${delta.fastingDaysAdded} يوم صيام`);
  }
  if (parts.length > 0) {
    previewEl.textContent = `سيُضاف: ${parts.join(" و ")}`;
    if (applyBtn) applyBtn.disabled = false;
  } else {
    previewEl.textContent = "أدخل مدة لحساب العدد المضاف.";
    if (applyBtn) applyBtn.disabled = true;
  }
}

function renderQadaModal() {
  if (!state.qadaLedger) loadQadaLedger();
  const totals = getQadaTotals(state.qadaLedger);
  const prayersVal = $("#qadaModalPrayersTotal");
  const fastingVal = $("#qadaModalFastingTotal");
  const listEl = $("#qadaCategoryList");
  const accrualToggle = $("#qadaAutoAccrualToggle");

  if (prayersVal) prayersVal.textContent = String(totals.prayersTotal);
  if (fastingVal) fastingVal.textContent = String(totals.fastingTotal);
  if (accrualToggle) accrualToggle.checked = Boolean(state.qadaLedger.autoAccrualEnabled);

  if (listEl) {
    listEl.innerHTML = "";
    QADA_CATEGORIES.forEach(cat => {
      const count = clampQadaInt(state.qadaLedger.counts[cat.id]);
      const row = document.createElement("div");
      row.className = "qada-row";
      row.setAttribute("role", "listitem");
      row.dataset.qadaCategory = cat.id;

      const info = document.createElement("div");
      info.className = "qada-row-info";
      info.innerHTML = `<span class="qada-row-name">${cat.name}</span><span class="qada-row-unit">${cat.unit}</span>`;

      const stepper = document.createElement("div");
      stepper.className = "qada-stepper";

      const decBtn = document.createElement("button");
      decBtn.type = "button";
      decBtn.className = "qada-step-btn sl";
      decBtn.dataset.qadaAction = "dec";
      decBtn.dataset.qadaCategory = cat.id;
      decBtn.disabled = count <= 0;
      decBtn.setAttribute("aria-label", `إنقاص ${cat.name} بمقدار 1`);
      decBtn.innerHTML = `<span aria-hidden="true">−</span>`;
      decBtn.onclick = () => {
        const next = adjustQadaCount(cat.id, -1);
        renderQadaModal();
        renderTrackerQadaSummary();
        if (typeof renderTrackerQada === "function") renderTrackerQada();
        announceStatus(`تم تحديث ${cat.name} إلى ${next}`);
        const sameBtn = $(`#qadaCategoryList [data-qada-category="${cat.id}"][data-qada-action="dec"]`);
        if (sameBtn && !sameBtn.disabled) sameBtn.focus();
        else {
          const incSibling = $(`#qadaCategoryList [data-qada-category="${cat.id}"][data-qada-action="inc"]`);
          if (incSibling) incSibling.focus();
        }
      };

      const valEl = document.createElement("span");
      valEl.className = "qada-step-val";
      valEl.id = `qadaCount-${cat.id}`;
      valEl.textContent = String(count);

      const incBtn = document.createElement("button");
      incBtn.type = "button";
      incBtn.className = "qada-step-btn sl";
      incBtn.dataset.qadaAction = "inc";
      incBtn.dataset.qadaCategory = cat.id;
      incBtn.setAttribute("aria-label", `زيادة ${cat.name} بمقدار 1`);
      incBtn.innerHTML = `<span aria-hidden="true">+</span>`;
      incBtn.onclick = () => {
        const next = adjustQadaCount(cat.id, 1);
        renderQadaModal();
        renderTrackerQadaSummary();
        if (typeof renderTrackerQada === "function") renderTrackerQada();
        announceStatus(`تم تحديث ${cat.name} إلى ${next}`);
        const sameBtn = $(`#qadaCategoryList [data-qada-category="${cat.id}"][data-qada-action="inc"]`);
        if (sameBtn) sameBtn.focus();
      };

      stepper.appendChild(decBtn);
      stepper.appendChild(valEl);
      stepper.appendChild(incBtn);
      row.appendChild(info);
      row.appendChild(stepper);
      listEl.appendChild(row);
    });
  }
  renderQadaCalcPreview();
}

function openQadaModal({ triggerEl = null } = {}) {
  const root = $("#qadaModalRoot");
  if (!root) return;
  closeHeaderPopovers();
  dismissToast();
  if (root.hidden) {
    qadaTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : $("#openQadaModalBtn"));
  }
  renderQadaModal();
  setBackgroundInert(true);
  const detailRoot = $("#modalRoot");
  if (detailRoot && !detailRoot.hidden) detailRoot.inert = true;
  root.hidden = false;
  const focusTarget = $("#qadaDlgCloseBtn") || getDialogFocusables($("#qadaModalDialog"))[0] || $("#qadaModalDialog");
  if (focusTarget) focusTarget.focus();
}

function closeQadaModal() {
  const root = $("#qadaModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  const detailRoot = $("#modalRoot");
  if (detailRoot) detailRoot.inert = false;
  if (!isAnyOverlayOpen()) {
    setBackgroundInert(false);
  }
  renderTrackerQadaSummary();
  const target = qadaTriggerEl || $("#openQadaModalBtn");
  qadaTriggerEl = null;
  if (target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#openQadaModalBtn")) {
  $("#openQadaModalBtn").onclick = () => openQadaModal({ triggerEl: $("#openQadaModalBtn") });
}
if ($("#qadaDlgCloseBtn")) $("#qadaDlgCloseBtn").onclick = closeQadaModal;
if ($("#qadaModalScrim")) $("#qadaModalScrim").onclick = closeQadaModal;
["#qadaCalcYears", "#qadaCalcMonths", "#qadaCalcDays"].forEach(sel => {
  if ($(sel)) $(sel).oninput = renderQadaCalcPreview;
});
["#qadaCalcIncludePrayers", "#qadaCalcIncludeFasting"].forEach(sel => {
  if ($(sel)) $(sel).onchange = renderQadaCalcPreview;
});
if ($("#qadaCalcApplyBtn")) {
  $("#qadaCalcApplyBtn").onclick = () => {
    const res = applyQadaBulkCalculation(readQadaCalcInputs());
    if (!res.applied) {
      toast("أدخل مدة صالحة لحساب القضاء");
      return;
    }
    if ($("#qadaCalcYears")) $("#qadaCalcYears").value = "0";
    if ($("#qadaCalcMonths")) $("#qadaCalcMonths").value = "0";
    if ($("#qadaCalcDays")) $("#qadaCalcDays").value = "0";
    renderQadaModal();
    renderTrackerQadaSummary();
    if (typeof renderTrackerQada === "function") renderTrackerQada();
    const msg = "تمت إضافة القضاء المحسوب إلى الدفتر";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAutoAccrualToggle")) {
  $("#qadaAutoAccrualToggle").onchange = e => {
    const enabled = setQadaAutoAccrualEnabled(e.target.checked);
    renderTrackerQadaSummary();
    const msg = enabled ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت" : "تم إيقاف الترحيل التلقائي للفوائت";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualConfirmBtn")) {
  $("#qadaAccrualConfirmBtn").onclick = () => {
    const res = reconcilePendingQadaAccrual("confirm", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#openQadaModalBtn"));
    renderTrackerQadaSummary();
    if (typeof renderTrackerQada === "function") renderTrackerQada();
    const msg = res.applied > 0 ? `تمت إضافة ${res.applied} صلاة فائتة إلى دفتر القضاء` : "تمت تسوية الأيام السابقة";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#qadaAccrualDismissBtn")) {
  $("#qadaAccrualDismissBtn").onclick = () => {
    reconcilePendingQadaAccrual("dismiss", state.worshipHistory, new Date());
    hideAndMoveFocus($("#qadaAccrualBanner"), $("#openQadaModalBtn"));
    renderTrackerQadaSummary();
    const msg = "تم تجاهل الفوائت السابقة وتسوية التاريخ";
    toast(msg);
    announceStatus(msg);
  };
}
/* End Qada Prayer & Fasting Ledger */

/* Worship Tracker & Streak History Tab (#tab-tracker) */
const OBLIGATORY_SHORT_LABELS = {
  subh: "الصبح",
  dhuhr: "الظهر",
  asr: "العصر",
  maghrib: "المغرب",
  isha: "العشاء"
};
const ARABIC_SHORT_DOW = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

const TRACKER_MAFATIH_PAGE_SIZE = 15;

function ensureTrackerMafatihShell() {
  const details = $("#trackerMafatihDetails");
  if (!details || details.dataset.hydrated === "1") return;
  details.dataset.hydrated = "1";
  details.innerHTML = `
    <summary>
      <span id="trackerMafatihSummaryLabel">أعمال مفاتيح الجنان</span>
      ${ic("expand_more", "s18 nawafil-chev")}
    </summary>
    <div class="tracker-mafatih-body">
      <div class="tracker-mafatih-search-wrap">
        <label class="sr-only" for="trackerMafatihSearch">ابحث في أعمال مفاتيح الجنان</label>
        <input type="search" id="trackerMafatihSearch" class="tracker-mafatih-search" placeholder="ابحث في أعمال مفاتيح الجنان..." autocomplete="off" aria-label="ابحث في أعمال مفاتيح الجنان">
        <button type="button" class="icon-btn sl tracker-mafatih-clear" id="trackerMafatihClearBtn" aria-label="مسح البحث" hidden>
          ${ic("close", "s18")}
        </button>
      </div>
      <div class="tracker-nawafil-list tracker-mafatih-list" id="trackerMafatihList" role="group" aria-label="قائمة أعمال مفاتيح الجنان"></div>
      <div class="tracker-mafatih-footer" id="trackerMafatihFooter" hidden>
        <span class="tracker-mafatih-count" id="trackerMafatihCount"></span>
        <button type="button" class="btn tonal sl tracker-mafatih-more-btn" id="trackerMafatihMoreBtn">عرض المزيد</button>
      </div>
    </div>
  `;
  const searchInput = $("#trackerMafatihSearch");
  if (searchInput) {
    searchInput.oninput = e => {
      state.trackerMafatihQuery = e.target.value || "";
      state.trackerMafatihLimit = TRACKER_MAFATIH_PAGE_SIZE;
      renderTrackerChecklist();
    };
  }
  const clearBtn = $("#trackerMafatihClearBtn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      state.trackerMafatihQuery = "";
      state.trackerMafatihLimit = TRACKER_MAFATIH_PAGE_SIZE;
      const input = $("#trackerMafatihSearch");
      if (input) {
        input.value = "";
        input.focus();
      }
      renderTrackerChecklist();
      announceStatus("تم مسح بحث أعمال مفاتيح الجنان");
    };
  }
  const moreBtn = $("#trackerMafatihMoreBtn");
  if (moreBtn) {
    moreBtn.onclick = () => {
      state.trackerMafatihLimit = (Number(state.trackerMafatihLimit) || TRACKER_MAFATIH_PAGE_SIZE) + TRACKER_MAFATIH_PAGE_SIZE;
      renderTrackerChecklist();
    };
  }
}

function renderTrackerMafatihList(hijriKey, mafatihDeeds) {
  ensureTrackerMafatihShell();
  const listEl = $("#trackerMafatihList");
  const summaryEl = $("#trackerMafatihSummaryLabel");
  const footerEl = $("#trackerMafatihFooter");
  const countEl = $("#trackerMafatihCount");
  const moreBtn = $("#trackerMafatihMoreBtn");
  const clearBtn = $("#trackerMafatihClearBtn");
  const searchInput = $("#trackerMafatihSearch");

  let mafDone = 0;
  mafatihDeeds.forEach(st => {
    if (getItemProgress(hijriKey, st.id).done) mafDone++;
  });
  if (summaryEl) {
    summaryEl.textContent = `أعمال مفاتيح الجنان (${mafDone}/${mafatihDeeds.length})`;
  }

  const rawQuery = typeof state.trackerMafatihQuery === "string" ? state.trackerMafatihQuery : "";
  if (searchInput && document.activeElement !== searchInput && searchInput.value !== rawQuery) {
    searchInput.value = rawQuery;
  }
  if (clearBtn) {
    clearBtn.hidden = !rawQuery.trim();
  }

  if (!listEl) return;

  const normQuery = typeof normArSearch === "function" ? normArSearch(rawQuery) : rawQuery.trim().toLowerCase();
  const tokens = normQuery ? normQuery.split(" ").filter(Boolean) : [];
  const filtered = tokens.length
    ? mafatihDeeds.filter(st => {
        const hay = typeof normArSearch === "function"
          ? normArSearch(`${st.name || ""} ${st.kind || ""}`)
          : `${st.name || ""} ${st.kind || ""}`.toLowerCase();
        return matchesAllTokens(hay, tokens);
      })
    : mafatihDeeds;

  const limit = Math.max(TRACKER_MAFATIH_PAGE_SIZE, Number(state.trackerMafatihLimit) || TRACKER_MAFATIH_PAGE_SIZE);
  const shown = filtered.slice(0, limit);

  listEl.innerHTML = "";
  if (shown.length === 0) {
    const empty = document.createElement("p");
    empty.className = "tracker-mafatih-empty";
    empty.textContent = tokens.length ? "لا توجد أعمال مطابقة للبحث." : "لا توجد أعمال متاحة حالياً.";
    listEl.appendChild(empty);
  } else {
    shown.forEach(st => {
      const totalSteps = getStationTotalSteps(st);
      const prog = getItemProgress(hijriKey, st.id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tracker-nafila-btn sl";
      btn.dataset.stationId = st.id;
      btn.setAttribute("aria-pressed", String(prog.done));
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));
      btn.innerHTML = `<span>${st.name}</span>${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
      btn.onclick = () => {
        const res = toggleItemCompleteAll(hijriKey, st.id, totalSteps);
        syncProgressViews(hijriKey);
        const msg = res.done ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
        toast(msg);
        announceStatus(msg);
      };
      listEl.appendChild(btn);
    });
  }

  if (footerEl) {
    const remaining = filtered.length - shown.length;
    if (remaining > 0) {
      footerEl.hidden = false;
      if (countEl) countEl.textContent = `عرض ${shown.length} من ${filtered.length}`;
      if (moreBtn) {
        const nextBatch = Math.min(TRACKER_MAFATIH_PAGE_SIZE, remaining);
        moreBtn.textContent = `عرض المزيد (+${nextBatch})`;
      }
    } else if (tokens.length && filtered.length > 0) {
      footerEl.hidden = false;
      if (countEl) countEl.textContent = `النتائج: ${filtered.length} من ${mafatihDeeds.length}`;
      if (moreBtn) moreBtn.hidden = true;
    } else {
      footerEl.hidden = true;
    }
    if (moreBtn && remaining > 0) moreBtn.hidden = false;
  }
}

function renderTrackerChecklist(now = new Date()) {
  const obGrid = $("#trackerObligatoryGrid");
  const nafList = $("#trackerNawafilList");
  const obBadge = $("#trackerTodayObligatoryBadge");
  const nafSummary = $("#trackerNawafilSummaryLabel");
  if (!obGrid) return;

  const hijriKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const stations = state.stations.length ? state.stations : buildWorshipStations(now);
  const stationMap = new Map(stations.map(s => [s.id, s]));

  let obDone = 0;
  obGrid.innerHTML = "";
  OBLIGATORY_PRAYER_IDS.forEach(pid => {
    const st = stationMap.get(pid);
    const totalSteps = st ? getStationTotalSteps(st) : 0;
    const prog = getItemProgress(hijriKey, pid);
    if (prog.done) obDone++;
    const shortLabel = OBLIGATORY_SHORT_LABELS[pid] || (st ? st.name : pid);
    const timeStr = st ? fmtTime(st.time) : "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tracker-prayer-btn sl";
    btn.dataset.stationId = pid;
    btn.setAttribute("aria-pressed", String(prog.done));
    btn.setAttribute(
      "aria-label",
      buildAccessibleButtonLabel([shortLabel, timeStr], prog.done ? "إلغاء الإكمال" : "تحديد كمكتمل")
    );
    btn.innerHTML = `
      <span class="tracker-prayer-icon">${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20")}</span>
      <span class="tracker-prayer-name">${shortLabel}</span>
      <span class="tracker-prayer-time">${timeStr}</span>
    `;
    btn.onclick = () => {
      const res = toggleItemCompleteAll(hijriKey, pid, totalSteps);
      syncProgressViews(hijriKey);
      const label = st ? st.name : OBLIGATORY_SHORT_LABELS[pid];
      const msg = res.done ? `تم إتمام «${label}»` : `تم إلغاء إتمام «${label}»`;
      toast(msg);
      announceStatus(msg);
    };
    obGrid.appendChild(btn);
  });

  if (obBadge) {
    obBadge.textContent = `${obDone}/5 فرائض`;
    obBadge.classList.toggle("complete", obDone >= 5);
  }

  const obligatorySet = new Set(OBLIGATORY_PRAYER_IDS);
  if (nafList) {
    const nawafil = stations.filter(st => st && st.isCore && !obligatorySet.has(st.id));
    let nafDone = 0;
    nafList.innerHTML = "";
    nawafil.forEach(st => {
      const totalSteps = getStationTotalSteps(st);
      const prog = getItemProgress(hijriKey, st.id);
      if (prog.done) nafDone++;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tracker-nafila-btn sl";
      btn.dataset.stationId = st.id;
      btn.setAttribute("aria-pressed", String(prog.done));
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));
      btn.innerHTML = `<span>${st.name}</span>${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
      btn.onclick = () => {
        const res = toggleItemCompleteAll(hijriKey, st.id, totalSteps);
        syncProgressViews(hijriKey);
        const msg = res.done ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
        toast(msg);
        announceStatus(msg);
      };
      nafList.appendChild(btn);
    });
    if (nafSummary) {
      nafSummary.textContent = `النوافل والأعمال اليومية (${nafDone}/${nawafil.length})`;
    }
  }

  const seenMafatihIds = new Set();
  const mafatihDeeds = stations.filter(st => {
    if (st.isCore || obligatorySet.has(st.id) || seenMafatihIds.has(st.id)) return false;
    seenMafatihIds.add(st.id);
    return true;
  });
  renderTrackerMafatihList(hijriKey, mafatihDeeds);
}

function renderTrackerHistory(now) {
  const grid = $("#trackerHistoryGrid");
  const curVal = $("#trackerCurrentStreakVal");
  const longVal = $("#trackerLongestStreakVal");
  const dhikrVal = $("#trackerTodayDhikrVal");
  const rangeBtn = $("#trackerHistoryRangeBtn");
  if (!grid) return;

  const refNow = isValidDateObj(now) ? now : new Date();
  const stats = computeWorshipStreaks(state.worshipHistory, now);
  if (curVal) curVal.textContent = String(stats.currentStreak);
  if (longVal) longVal.textContent = String(stats.longestStreak);
  if (dhikrVal) dhikrVal.textContent = String(stats.todayDhikrTotal);

  const days = state.historyRangeDays === 30 ? 30 : 7;
  grid.classList.toggle("is-30", days === 30);
  if (rangeBtn) {
    rangeBtn.textContent = days === 30 ? "عرض 7 أيام" : "عرض 30 يوماً";
    rangeBtn.setAttribute("aria-expanded", String(days === 30));
  }

  const todayHijri = resolveHijriDate(now) || state.hijri;
  const todayKey = getHijriDateKey(todayHijri);
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
    const h = addHijriDays(todayHijri, -i);
    const key = getHijriDateKey(h);
    const gregDate = typeof hijriToGregorian === "function"
      ? hijriToGregorian(h.year, h.month, h.day, refNow)
      : new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() - i);
    const count = getWorshipDayObligatoryCount(state.worshipHistory, key);
    const isComplete = count >= 5;
    const isPartial = count > 0 && count < 5;
    const isToday = key === todayKey;
    const dowLabel = isToday ? "اليوم" : (ARABIC_SHORT_DOW[gregDate.getDay()] || "");
    const dayNum = `${h.day}/${h.month}`;
    const dotsHtml = OBLIGATORY_PRAYER_IDS.map(pid => {
      const on = Boolean(state.worshipHistory[key]?.stations?.[pid]?.done);
      return `<span class="history-dot${on ? " on" : ""}"></span>`;
    }).join("");
    cells.push(`
      <div class="history-cell${isToday ? " is-today" : ""}${isComplete ? " is-complete" : (isPartial ? " is-partial" : "")}" data-date-key="${key}" aria-label="${key}: ${count} من 5 فرائض">
        <span class="history-day-lbl">${dowLabel}</span>
        <span class="history-date-num">${dayNum}</span>
        <span class="history-dots" aria-hidden="true">${dotsHtml}</span>
        <span class="history-count-lbl">${count}/5</span>
      </div>
    `);
  }
  grid.innerHTML = cells.join("");
}

function readTrackerQadaCalcInputs() {
  return calculateBulkQada(
    $("#trackerQadaCalcYears") ? $("#trackerQadaCalcYears").value : 0,
    $("#trackerQadaCalcMonths") ? $("#trackerQadaCalcMonths").value : 0,
    $("#trackerQadaCalcDays") ? $("#trackerQadaCalcDays").value : 0,
    $("#trackerQadaCalcFasting") ? $("#trackerQadaCalcFasting").value : 0
  );
}

function formatQadaCalcSummary(calc) {
  const parts = [];
  if (calc.prayerDays > 0) {
    parts.push(`إضافة ${calc.prayerDays} لكل صلاة يومية (${calc.totalPrayers} صلاة إجمالاً)`);
  }
  if (calc.fastingDays > 0) {
    parts.push(`إضافة ${calc.fastingDays} يوم صيام`);
  }
  return parts.join(" و");
}

function updateQadaCalcPreview() {
  const preview = $("#trackerQadaCalcPreview");
  if (!preview) return;
  const calc = readTrackerQadaCalcInputs();
  const summary = formatQadaCalcSummary(calc);
  preview.textContent = summary
    ? `المعاينة: ${summary}.`
    : "أدخل المدة الفائتة لمعاينة العدد المضاف إلى السجل.";
}

function renderTrackerTab() {
  const now = new Date();
  renderTrackerChecklist(now);
  if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary(now);
  renderTrackerHistory(now);
  if (typeof renderTrackerQada === "function") renderTrackerQada(now);
  renderTasbihUI();
}

if ($("#trackerHistoryRangeBtn")) {
  $("#trackerHistoryRangeBtn").onclick = () => {
    state.historyRangeDays = state.historyRangeDays === 30 ? 7 : 30;
    renderTrackerHistory();
    announceStatus(state.historyRangeDays === 30 ? "تم توسيع السجل إلى 30 يوماً" : "تم تقليص السجل إلى 7 أيام");
  };
}
if ($("#trackerResetAskBtn")) {
  $("#trackerResetAskBtn").onclick = () => {
    const box = $("#trackerResetConfirmBox");
    if (box) {
      box.hidden = false;
      const cancelBtn = $("#trackerResetCancelBtn");
      if (cancelBtn) cancelBtn.focus();
    }
  };
}
if ($("#trackerResetCancelBtn")) {
  $("#trackerResetCancelBtn").onclick = () => {
    hideAndMoveFocus($("#trackerResetConfirmBox"), $("#trackerResetAskBtn"));
  };
}
if ($("#trackerResetExportBtn")) {
  $("#trackerResetExportBtn").onclick = () => {
    if (typeof exportBackupToFile === "function") {
      exportBackupToFile();
    }
  };
}
if ($("#trackerResetBackupBtn")) {
  $("#trackerResetBackupBtn").onclick = () => {
    openBackupModal($("#trackerResetBackupBtn"), { initialTab: "export" });
  };
}
if ($("#trackerResetConfirmBtn")) {
  $("#trackerResetConfirmBtn").onclick = () => {
    resetWorshipHistory();
    hideAndMoveFocus($("#trackerResetConfirmBox"), $("#trackerResetAskBtn"));
    syncProgressViews(getHijriDateKey(state.hijri));
    renderTrackerTab();
    toast("تم تصفير سجل المتابعة");
    announceStatus("تم تصفير سجل المتابعة والأذكار");
  };
}

/* Qada Ledger & Daily Repayment Planner */
const QADA_CATEGORY_META = Object.freeze({
  subh: Object.freeze({ id: "subh", label: "صلاة الصبح", unit: "صلاة", obligatory: true }),
  dhuhr: Object.freeze({ id: "dhuhr", label: "صلاة الظهر", unit: "صلاة", obligatory: true }),
  asr: Object.freeze({ id: "asr", label: "صلاة العصر", unit: "صلاة", obligatory: true }),
  maghrib: Object.freeze({ id: "maghrib", label: "صلاة المغرب", unit: "صلاة", obligatory: true }),
  isha: Object.freeze({ id: "isha", label: "صلاة العشاء", unit: "صلاة", obligatory: true }),
  ayat: Object.freeze({ id: "ayat", label: "صلاة الآيات", unit: "صلاة", obligatory: false }),
  fasting: Object.freeze({ id: "fasting", label: "صيام شهر رمضان", unit: "يوم", obligatory: false })
});

const QADA_GREGORIAN_MONTHS_AR = Object.freeze([
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
]);

const QADA_ALLOWED_BACKUP_KEYS = new Set(["version", "exportedAt", "counts", "baselines", "dailyPace", "recentLog"]);
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);

function isPlainQadaObject(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function isSafeQadaInt(val) {
  return typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
}

function createZeroQadaMap() {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) out[cat] = 0;
  return out;
}

function cloneQadaMap(src) {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) {
    const n = src && typeof src[cat] === "number" && Number.isInteger(src[cat]) && src[cat] >= 0 ? src[cat] : 0;
    out[cat] = Math.min(QADA_MAX_COUNT, n);
  }
  return out;
}

function createEmptyQadaLedger() {
  return createDefaultQadaLedger();
}

function sanitizeQadaLogEntry(entry) {
  if (!isPlainQadaObject(entry)) return null;
  const type = typeof entry.type === "string" ? entry.type : "step";
  const out = {
    type,
    at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
    prevCounts: cloneQadaMap(entry.prevCounts),
    prevBaselines: cloneQadaMap(entry.prevBaselines),
    prevDailyPace: (typeof entry.prevDailyPace === "number" && Number.isInteger(entry.prevDailyPace) && entry.prevDailyPace >= QADA_DAILY_PACE_MIN && entry.prevDailyPace <= QADA_DAILY_PACE_MAX)
      ? entry.prevDailyPace
      : 1
  };
  if (typeof entry.category === "string" && QADA_CATEGORY_SET.has(entry.category)) {
    out.category = entry.category;
  }
  if (typeof entry.delta === "number" && Number.isInteger(entry.delta)) {
    out.delta = entry.delta;
  }
  if (typeof entry.prayerDays === "number" && Number.isInteger(entry.prayerDays) && entry.prayerDays >= 0) {
    out.prayerDays = entry.prayerDays;
  }
  if (typeof entry.fastingDays === "number" && Number.isInteger(entry.fastingDays) && entry.fastingDays >= 0) {
    out.fastingDays = entry.fastingDays;
  }
  return out;
}

function ensureQadaLedger() {
  if (!state.qadaLedger || !isPlainQadaObject(state.qadaLedger)) {
    state.qadaLedger = createEmptyQadaLedger();
  }
  return state.qadaLedger;
}

function pushQadaRecentLog(ledger, entry) {
  if (!Array.isArray(ledger.recentLog)) ledger.recentLog = [];
  ledger.recentLog.push(entry);
  if (ledger.recentLog.length > QADA_RECENT_LOG_MAX) {
    ledger.recentLog = ledger.recentLog.slice(-QADA_RECENT_LOG_MAX);
  }
}

function computeQadaCategoryProgress(remaining, baseline) {
  const rem = Math.max(0, Number(remaining) || 0);
  const base = Math.max(0, Number(baseline) || 0);
  if (base <= 0) {
    return { remaining: rem, baseline: 0, cleared: 0, percent: 0 };
  }
  const cleared = Math.max(0, base - rem);
  const percent = Math.max(0, Math.min(100, Math.round((cleared / base) * 100)));
  return { remaining: rem, baseline: base, cleared, percent };
}

function formatArabicGregorianDate(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "—";
  const monthName = QADA_GREGORIAN_MONTHS_AR[dateObj.getMonth()] || "";
  return `${dateObj.getDate()} ${monthName} ${dateObj.getFullYear()}`;
}

function computeQadaProjection(ledgerInput, now = new Date()) {
  const ledger = normalizeQadaLedger(ledgerInput || ensureQadaLedger());
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  let maxObligatoryRemaining = 0;
  for (const id of OBLIGATORY_PRAYER_IDS) {
    if (ledger.counts[id] > maxObligatoryRemaining) {
      maxObligatoryRemaining = ledger.counts[id];
    }
  }
  let totalRemaining = 0;
  let totalBaseline = 0;
  let totalCleared = 0;
  for (const cat of QADA_CATEGORY_IDS) {
    const rem = ledger.counts[cat] || 0;
    const base = ledger.baselines[cat] || 0;
    totalRemaining += rem;
    totalBaseline += base;
    if (base > 0) totalCleared += Math.max(0, base - rem);
  }
  const overallPercent = totalBaseline > 0
    ? Math.max(0, Math.min(100, Math.round((totalCleared / totalBaseline) * 100)))
    : 0;
  const pace = Math.max(QADA_DAILY_PACE_MIN, Math.min(QADA_DAILY_PACE_MAX, ledger.dailyPace || 1));
  const daysNeeded = maxObligatoryRemaining > 0 ? Math.ceil(maxObligatoryRemaining / pace) : 0;
  const projectedDate = daysNeeded > 0
    ? new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() + daysNeeded)
    : null;
  let projectedDateLabel = "—";
  if (projectedDate) {
    projectedDateLabel = formatArabicGregorianDate(projectedDate);
  } else if (totalBaseline > 0 && totalRemaining === 0) {
    projectedDateLabel = "مكتمل";
  }
  return {
    maxObligatoryRemaining,
    totalRemaining,
    totalBaseline,
    totalCleared,
    overallPercent,
    dailyPace: pace,
    daysNeeded,
    projectedDate,
    projectedDateLabel
  };
}

function adjustQadaCategory(category, delta, now = new Date()) {
  if (!QADA_CATEGORY_SET.has(category)) return false;
  if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0) return false;
  const ledger = ensureQadaLedger();
  const prevVal = ledger.counts[category] || 0;
  const nextVal = Math.max(0, Math.min(QADA_MAX_COUNT, prevVal + delta));
  if (nextVal === prevVal) return false;

  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  pushQadaRecentLog(ledger, {
    type: "step",
    category,
    delta: nextVal - prevVal,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });

  ledger.counts[category] = nextVal;
  if (nextVal > (ledger.baselines[category] || 0)) {
    ledger.baselines[category] = nextVal;
  }
  saveQadaLedger();
  return true;
}

logQadaDay = function logQadaPlannerDay(now = new Date()) {
  const ledger = ensureQadaLedger();
  const anyRemaining = OBLIGATORY_PRAYER_IDS.some(id => (ledger.counts[id] || 0) > 0);
  if (!anyRemaining) return false;

  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  pushQadaRecentLog(ledger, {
    type: "qada_day",
    delta: -1,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });

  for (const id of OBLIGATORY_PRAYER_IDS) {
    ledger.counts[id] = Math.max(0, (ledger.counts[id] || 0) - 1);
  }
  saveQadaLedger();
  return true;
}

function setQadaDailyPace(pace) {
  const num = Number(pace);
  if (!Number.isInteger(num) || num < QADA_DAILY_PACE_MIN || num > QADA_DAILY_PACE_MAX) return false;
  const ledger = ensureQadaLedger();
  ledger.dailyPace = num;
  saveQadaLedger();
  return true;
}

function applyQadaEstimator(input, now = new Date()) {
  const src = isPlainQadaObject(input) ? input : {};
  const years = Number(src.years ?? 0);
  const months = Number(src.months ?? 0);
  const days = Number(src.days ?? 0);
  const fastingMonths = Number(src.fastingMonths ?? 0);

  if (![years, months, days, fastingMonths].every(v => Number.isInteger(v) && v >= 0 && v <= 100000)) {
    return { ok: false, error: "يرجى إدخال أعداد صحيحة غير سالبة في حاسبة القضاء." };
  }

  const prayerDays = years * 365 + months * 30 + days;
  const fastingDays = fastingMonths * 30;
  if (prayerDays === 0 && fastingDays === 0) {
    return { ok: false, error: "يرجى إدخال مدة واحدة على الأقل (سنوات أو أشهر أو أيام أو صيام) لحساب الرصيد." };
  }
  if (prayerDays > QADA_MAX_COUNT || fastingDays > QADA_MAX_COUNT) {
    return { ok: false, error: "القيمة المدخلة تتجاوز الحد المسموح به." };
  }

  let nextPace = ensureQadaLedger().dailyPace;
  if (src.dailyPace !== undefined && src.dailyPace !== null) {
    const p = Number(src.dailyPace);
    if (!Number.isInteger(p) || p < QADA_DAILY_PACE_MIN || p > QADA_DAILY_PACE_MAX) {
      return { ok: false, error: "وتيرة السداد اليومية يجب أن تكون بين 1 و 5 أيام." };
    }
    nextPace = p;
  }

  const ledger = ensureQadaLedger();
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  pushQadaRecentLog(ledger, {
    type: "estimator",
    prayerDays,
    fastingDays,
    at: refNow.toISOString(),
    prevCounts: cloneQadaMap(ledger.counts),
    prevBaselines: cloneQadaMap(ledger.baselines),
    prevDailyPace: ledger.dailyPace
  });

  if (prayerDays > 0) {
    for (const id of OBLIGATORY_PRAYER_IDS) {
      ledger.counts[id] = prayerDays;
      ledger.baselines[id] = prayerDays;
    }
  }
  if (fastingDays > 0) {
    ledger.counts.fasting = fastingDays;
    ledger.baselines.fasting = fastingDays;
  }
  ledger.dailyPace = nextPace;
  saveQadaLedger();
  return { ok: true, prayerDays, fastingDays, ledger };
}

function undoQadaAction() {
  const ledger = ensureQadaLedger();
  if (!Array.isArray(ledger.recentLog) || ledger.recentLog.length === 0) return null;
  const last = ledger.recentLog.pop();
  ledger.counts = cloneQadaMap(last.prevCounts);
  ledger.baselines = cloneQadaMap(last.prevBaselines);
  if (typeof last.prevDailyPace === "number" && Number.isInteger(last.prevDailyPace) && last.prevDailyPace >= QADA_DAILY_PACE_MIN && last.prevDailyPace <= QADA_DAILY_PACE_MAX) {
    ledger.dailyPace = last.prevDailyPace;
  }
  saveQadaLedger();
  return last;
}

function serializeQadaLedgerBackup(ledgerInput, now = new Date()) {
  const ledger = normalizeQadaLedger(ledgerInput || ensureQadaLedger());
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  return JSON.stringify({
    version: 1,
    exportedAt: refNow.toISOString(),
    counts: cloneQadaMap(ledger.counts),
    baselines: cloneQadaMap(ledger.baselines),
    dailyPace: ledger.dailyPace,
    recentLog: ledger.recentLog.slice(-QADA_RECENT_LOG_MAX)
  }, null, 2);
}

function validateQadaCategoryMapStrict(mapObj, fieldLabelAr) {
  if (!isPlainQadaObject(mapObj)) {
    return { ok: false, error: `تنسيق حقل ${fieldLabelAr} غير صالح في ملف النسخة الاحتياطية.` };
  }
  const keys = Object.keys(mapObj);
  for (const k of keys) {
    if (!QADA_CATEGORY_SET.has(k)) {
      return { ok: false, error: `يحتوي ملف النسخة الاحتياطية على فئة غير معروفة (${k}) في ${fieldLabelAr}.` };
    }
  }
  for (const cat of QADA_CATEGORY_IDS) {
    if (!Object.prototype.hasOwnProperty.call(mapObj, cat)) {
      return { ok: false, error: `ينقص ملف النسخة الاحتياطية فئة مطلوبة (${cat}) في ${fieldLabelAr}.` };
    }
    if (!isSafeQadaInt(mapObj[cat])) {
      return { ok: false, error: `يجب أن تكون جميع القيم في ${fieldLabelAr} أعداداً صحيحة غير سالبة.` };
    }
  }
  return { ok: true, map: cloneQadaMap(mapObj) };
}

function validateQadaLedgerImport(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return { ok: false, error: "تعذر قراءة ملف JSON؛ تأكد من سلامة بنية الملف." };
    }
  }
  if (!isPlainQadaObject(parsed)) {
    return { ok: false, error: "بنية ملف النسخة الاحتياطية غير صالحة؛ يجب أن يكون كائن JSON." };
  }
  for (const key of Object.keys(parsed)) {
    if (!QADA_ALLOWED_BACKUP_KEYS.has(key)) {
      return { ok: false, error: `يحتوي الملف على حقل غير مدعوم (${key}).` };
    }
  }
  if (parsed.version !== undefined && parsed.version !== 1) {
    return { ok: false, error: "إصدار ملف النسخة الاحتياطية غير مدعوم." };
  }
  if (parsed.exportedAt !== undefined && typeof parsed.exportedAt !== "string") {
    return { ok: false, error: "حقل تاريخ التصدير غير صالح في الملف." };
  }

  const countsCheck = validateQadaCategoryMapStrict(parsed.counts, "الأعداد المتبقية");
  if (!countsCheck.ok) return countsCheck;

  const baselinesCheck = validateQadaCategoryMapStrict(parsed.baselines, "الأرصدة الأساسية");
  if (!baselinesCheck.ok) return baselinesCheck;

  if (typeof parsed.dailyPace !== "number" || !Number.isInteger(parsed.dailyPace) || parsed.dailyPace < QADA_DAILY_PACE_MIN || parsed.dailyPace > QADA_DAILY_PACE_MAX) {
    return { ok: false, error: "قيمة وتيرة السداد اليومية يجب أن تكون عدداً صحيحاً بين 1 و 5." };
  }

  let recentLog = [];
  if (parsed.recentLog !== undefined) {
    if (!Array.isArray(parsed.recentLog)) {
      return { ok: false, error: "حقل السجل الأخير (recentLog) يجب أن يكون مصفوفة صالحة." };
    }
    for (const item of parsed.recentLog) {
      if (!isPlainQadaObject(item)) {
        return { ok: false, error: "يحتوي السجل الأخير على عناصر غير صالحة." };
      }
    }
    recentLog = parsed.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }

  return {
    ok: true,
    ledger: {
      counts: countsCheck.map,
      baselines: baselinesCheck.map,
      dailyPace: parsed.dailyPace,
      recentLog
    }
  };
}

function importQadaLedgerJson(rawInput) {
  const result = validateQadaLedgerImport(rawInput);
  if (!result.ok) return result;
  state.qadaLedger = result.ledger;
  saveQadaLedger();
  return { ok: true, ledger: state.qadaLedger };
}

function exportQadaLedgerJson(now = new Date()) {
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  const json = serializeQadaLedgerBackup(ensureQadaLedger(), refNow);
  const pad = n => String(n).padStart(2, "0");
  const stamp = `${refNow.getFullYear()}-${pad(refNow.getMonth() + 1)}-${pad(refNow.getDate())}`;
  const filename = `mafatih-qada-ledger-${stamp}.json`;
  if (typeof Blob !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && typeof document !== "undefined") {
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      try { URL.revokeObjectURL(url); } catch {}
    }, 1000);
  }
  return { filename, json };
}

function updateQadaEstimatorPreview() {
  const previewEl = $("#qadaEstimatorPreview");
  if (!previewEl) return;
  const years = Math.max(0, Number($("#qadaEstYears")?.value || 0) || 0);
  const months = Math.max(0, Number($("#qadaEstMonths")?.value || 0) || 0);
  const days = Math.max(0, Number($("#qadaEstDays")?.value || 0) || 0);
  const fastingMonths = Math.max(0, Number($("#qadaEstFastingMonths")?.value || 0) || 0);
  const prayerDays = Math.floor(years) * 365 + Math.floor(months) * 30 + Math.floor(days);
  const fastingDays = Math.floor(fastingMonths) * 30;
  const pace = ensureQadaLedger().dailyPace || 1;
  if (prayerDays === 0 && fastingDays === 0) {
    previewEl.textContent = "أدخل المدة التقديرية لتعيين الرصيد الأساسي وحساب تاريخ الإتمام.";
    return;
  }
  const parts = [];
  if (prayerDays > 0) {
    const daysNeeded = Math.ceil(prayerDays / pace);
    const finish = new Date();
    finish.setDate(finish.getDate() + daysNeeded);
    parts.push(`${prayerDays} يوماً لكل فريضة (الإتمام المتوقع: ${formatArabicGregorianDate(finish)} خلال ${daysNeeded} يوماً بوتيرة ${pace}/يوم)`);
  }
  if (fastingDays > 0) {
    parts.push(`${fastingDays} يوم صيام`);
  }
  previewEl.textContent = `التقدير المحسوب: ${parts.join(" • ")}.`;
}

function renderTrackerQada(now = new Date()) {
  const card = $("#trackerQadaCard");
  if (!card) return;
  const ledger = ensureQadaLedger();
  const proj = computeQadaProjection(ledger, now);

  const pill = $("#qadaSummaryPill");
  if (pill) {
    pill.textContent = proj.totalRemaining > 0 ? `${proj.totalRemaining} متبقٍ` : (proj.totalBaseline > 0 ? "مكتمل 100%" : "0 متبقٍ");
    pill.classList.toggle("complete", proj.totalBaseline > 0 && proj.totalRemaining === 0);
  }
  const totalRemEl = $("#qadaTotalRemainingVal");
  if (totalRemEl) totalRemEl.textContent = String(proj.totalRemaining);
  const pctEl = $("#qadaOverallPercentVal");
  if (pctEl) pctEl.textContent = `${proj.overallPercent}%`;
  const projDateEl = $("#qadaProjectedDateVal");
  if (projDateEl) projDateEl.textContent = proj.projectedDateLabel;
  const projSubEl = $("#qadaProjectedDaysSub");
  if (projSubEl) {
    projSubEl.textContent = proj.daysNeeded > 0
      ? `بعد ${proj.daysNeeded} يوماً (وتيرة ${proj.dailyPace}/يوم)`
      : (proj.totalBaseline > 0 && proj.totalRemaining === 0 ? "أتممت جميع الفوائت المسجلة" : `وتيرة ${proj.dailyPace} يوم قضاء/يوم`);
  }

  const logDayBtn = $("#qadaLogDayBtn");
  if (logDayBtn) {
    logDayBtn.disabled = proj.maxObligatoryRemaining <= 0;
  }
  const undoBtn = $("#qadaUndoBtn");
  if (undoBtn) {
    undoBtn.disabled = !Array.isArray(ledger.recentLog) || ledger.recentLog.length === 0;
  }

  const paceGroup = $("#qadaPaceGroup");
  if (paceGroup) {
    paceGroup.querySelectorAll("[data-qada-pace]").forEach(btn => {
      const p = Number(btn.getAttribute("data-qada-pace"));
      btn.setAttribute("aria-pressed", String(p === ledger.dailyPace));
    });
  }

  const list = $("#qadaLedgerCategoryList");
  if (list) {
    list.innerHTML = QADA_CATEGORY_IDS.map(cat => {
      const meta = QADA_CATEGORY_META[cat];
      const rem = ledger.counts[cat] || 0;
      const base = ledger.baselines[cat] || 0;
      const prog = computeQadaCategoryProgress(rem, base);
      const metaText = base > 0
        ? `تم قضاء ${prog.cleared} من ${base} (${prog.percent}%)`
        : "لا يوجد رصيد مسجل بعد";
      return `
        <div class="qada-row" role="listitem" data-qada-cat="${cat}">
          <div class="qada-row-top">
            <div class="qada-row-info">
              <span class="qada-row-name">${meta.label}</span>
              <span class="qada-row-meta">${metaText}</span>
            </div>
            <div class="qada-stepper" role="group" aria-label="تعديل عدد ${meta.label}">
              <button type="button" class="qada-step-btn is-dec sl" data-qada-action="dec" data-qada-cat="${cat}" aria-label="إنقاص ${meta.label} بمقدار 1"${rem <= 0 ? " disabled" : ""}>−1</button>
              <span class="qada-count-val" aria-live="polite">${rem}</span>
              <button type="button" class="qada-step-btn is-inc sl" data-qada-action="inc" data-qada-cat="${cat}" aria-label="زيادة ${meta.label} بمقدار 1">+1</button>
            </div>
          </div>
          <div class="qada-progress-wrap" aria-label="نسبة إنجاز ${meta.label}: ${prog.percent}%">
            <div class="qada-progress-track" role="progressbar" aria-valuenow="${prog.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="تقدم ${meta.label}">
              <div class="qada-progress-fill" style="width:${prog.percent}%"></div>
            </div>
            <span class="qada-progress-pct">${prog.percent}%</span>
          </div>
        </div>
      `;
    }).join("");
  }

  updateQadaEstimatorPreview();
}

if ($("#qadaLedgerCategoryList")) {
  $("#qadaLedgerCategoryList").addEventListener("click", e => {
    const btn = e.target.closest("[data-qada-action][data-qada-cat]");
    if (!btn) return;
    const cat = btn.getAttribute("data-qada-cat");
    const action = btn.getAttribute("data-qada-action");
    const delta = action === "dec" ? -1 : 1;
    if (adjustQadaCategory(cat, delta)) {
      renderTrackerQada();
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
      const label = QADA_CATEGORY_META[cat]?.label || "";
      announceStatus(delta < 0 ? `تم تسجيل قضاء ${label}` : `تمت إضافة 1 إلى ${label}`);
    }
  });
}

if ($("#qadaLogDayBtn")) {
  $("#qadaLogDayBtn").onclick = () => {
    if (logQadaDay()) {
      renderTrackerQada();
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
      toast("تم تسجيل قضاء يوم كامل للفرائض الخمس");
      announceStatus("تم إنقاص الفرائض الخمس بمقدار 1 وتسجيل قضاء يوم كامل");
    } else {
      toast("لا توجد فرائض متبقية للتسجيل");
    }
  };
}

if ($("#qadaUndoBtn")) {
  $("#qadaUndoBtn").onclick = () => {
    const undone = undoQadaAction();
    if (undone) {
      renderTrackerQada();
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
      toast("تم التراجع عن آخر تعديل في سجل القضاء");
      announceStatus("تم التراجع عن آخر تعديل في سجل القضاء");
    }
  };
}

if ($("#qadaPaceGroup")) {
  $("#qadaPaceGroup").addEventListener("click", e => {
    const btn = e.target.closest("[data-qada-pace]");
    if (!btn) return;
    const pace = Number(btn.getAttribute("data-qada-pace"));
    if (setQadaDailyPace(pace)) {
      renderTrackerQada();
      announceStatus(`تم ضبط وتيرة السداد اليومية على ${pace} يوم قضاء في اليوم`);
    }
  });
}

for (const inputId of ["#qadaEstYears", "#qadaEstMonths", "#qadaEstDays", "#qadaEstFastingMonths"]) {
  const inp = $(inputId);
  if (inp) {
    inp.addEventListener("input", () => {
      const errBox = $("#qadaEstimatorError");
      if (errBox) errBox.hidden = true;
      updateQadaEstimatorPreview();
    });
  }
}

if ($("#qadaApplyEstimatorBtn")) {
  $("#qadaApplyEstimatorBtn").onclick = () => {
    const errBox = $("#qadaEstimatorError");
    const years = Number($("#qadaEstYears")?.value || 0);
    const months = Number($("#qadaEstMonths")?.value || 0);
    const days = Number($("#qadaEstDays")?.value || 0);
    const fastingMonths = Number($("#qadaEstFastingMonths")?.value || 0);
    const res = applyQadaEstimator({
      years,
      months,
      days,
      fastingMonths,
      dailyPace: ensureQadaLedger().dailyPace
    });
    if (!res.ok) {
      if (errBox) {
        errBox.textContent = res.error;
        errBox.hidden = false;
      }
      announceStatus(res.error);
      return;
    }
    if (errBox) errBox.hidden = true;
    renderTrackerQada();
    if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
    toast("تم تحديث رصيد القضاء وخطة السداد");
    announceStatus("تم اعتماد رصيد القضاء وحساب تاريخ الإتمام المتوقع");
  };
}

if ($("#qadaExportBtn")) {
  $("#qadaExportBtn").onclick = () => {
    const errBox = $("#qadaImportError");
    if (errBox) errBox.hidden = true;
    exportQadaLedgerJson();
    toast("تم تصدير نسخة احتياطية من سجل القضاء (JSON)");
    announceStatus("تم تصدير ملف النسخة الاحتياطية لسجل القضاء");
  };
}

if ($("#qadaImportBtn") && $("#qadaImportInput")) {
  $("#qadaImportBtn").onclick = () => {
    const errBox = $("#qadaImportError");
    if (errBox) errBox.hidden = true;
    $("#qadaImportInput").value = "";
    $("#qadaImportInput").click();
  };
  $("#qadaImportInput").addEventListener("change", async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const errBox = $("#qadaImportError");
    try {
      const text = typeof file.text === "function"
        ? await file.text()
        : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("read_error"));
            reader.readAsText(file);
          });
      const res = importQadaLedgerJson(text);
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.error;
          errBox.hidden = false;
        }
        announceStatus(res.error);
        return;
      }
      if (errBox) errBox.hidden = true;
      renderTrackerQada();
      if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
      toast("تم استيراد سجل القضاء بنجاح");
      announceStatus("تم استعادة سجل القضاء من النسخة الاحتياطية بنجاح");
    } catch {
      const msg = "تعذر قراءة الملف المختار؛ يرجى اختيار ملف JSON صالح.";
      if (errBox) {
        errBox.textContent = msg;
        errBox.hidden = false;
      }
      announceStatus(msg);
    }
  });
}

["#trackerQadaCalcYears", "#trackerQadaCalcMonths", "#trackerQadaCalcDays", "#trackerQadaCalcFasting"].forEach(sel => {
  const el = $(sel);
  if (el) {
    el.addEventListener("input", () => {
      updateQadaCalcPreview();
      const box = $("#trackerQadaCalcConfirmBox");
      if (box && !box.hidden) box.hidden = true;
    });
  }
});

if ($("#trackerQadaCalcApplyBtn")) {
  $("#trackerQadaCalcApplyBtn").onclick = () => {
    const calc = readTrackerQadaCalcInputs();
    if (calc.prayerDays === 0 && calc.fastingDays === 0) {
      const msg = "أدخل عدد السنوات أو الأشهر أو الأيام أولاً";
      toast(msg);
      announceStatus(msg);
      return;
    }
    const box = $("#trackerQadaCalcConfirmBox");
    const txt = $("#trackerQadaCalcConfirmText");
    if (txt) txt.textContent = `هل تريد تأكيد ${formatQadaCalcSummary(calc)}؟`;
    if (box) {
      box.hidden = false;
      const confirmBtn = $("#trackerQadaCalcConfirmBtn");
      if (confirmBtn) confirmBtn.focus();
    }
  };
}

if ($("#trackerQadaCalcCancelBtn")) {
  $("#trackerQadaCalcCancelBtn").onclick = () => {
    hideAndMoveFocus($("#trackerQadaCalcConfirmBox"), $("#trackerQadaCalcApplyBtn"));
  };
}

if ($("#trackerQadaCalcConfirmBtn")) {
  $("#trackerQadaCalcConfirmBtn").onclick = () => {
    const years = $("#trackerQadaCalcYears") ? $("#trackerQadaCalcYears").value : 0;
    const months = $("#trackerQadaCalcMonths") ? $("#trackerQadaCalcMonths").value : 0;
    const days = $("#trackerQadaCalcDays") ? $("#trackerQadaCalcDays").value : 0;
    const fasting = $("#trackerQadaCalcFasting") ? $("#trackerQadaCalcFasting").value : 0;
    const res = applyBulkQada(years, months, days, fasting);
    ["#trackerQadaCalcYears", "#trackerQadaCalcMonths", "#trackerQadaCalcDays", "#trackerQadaCalcFasting"].forEach(sel => {
      const el = $(sel);
      if (el) el.value = "0";
    });
    hideAndMoveFocus($("#trackerQadaCalcConfirmBox"), $("#trackerQadaCalcApplyBtn"));
    renderTrackerQada();
    if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
    if (res.changed) {
      const msg = `تمت ${formatQadaCalcSummary(res.calc)}`;
      toast(msg);
      announceStatus(msg);
    }
  };
}

if ($("#trackerQadaResetAskBtn")) {
  $("#trackerQadaResetAskBtn").onclick = () => {
    const box = $("#trackerQadaResetConfirmBox");
    if (box) {
      box.hidden = false;
      const cancelBtn = $("#trackerQadaResetCancelBtn");
      if (cancelBtn) cancelBtn.focus();
    }
  };
}

if ($("#trackerQadaResetCancelBtn")) {
  $("#trackerQadaResetCancelBtn").onclick = () => {
    hideAndMoveFocus($("#trackerQadaResetConfirmBox"), $("#trackerQadaResetAskBtn"));
  };
}

if ($("#trackerQadaResetConfirmBtn")) {
  $("#trackerQadaResetConfirmBtn").onclick = () => {
    resetQadaLedger();
    hideAndMoveFocus($("#trackerQadaResetConfirmBox"), $("#trackerQadaResetAskBtn"));
    renderTrackerQada();
    if (typeof renderTrackerQadaSummary === "function") renderTrackerQadaSummary();
    toast("تم تصفير سجل القضاء");
    announceStatus("تم تصفير سجل قضاء الصلوات والصيام");
  };
}
/* My Library Tab (#tab-library) */
function hideLibraryCollectionForms() {
  const f1 = $("#libNewColForm");
  const f2 = $("#libRenameColForm");
  const f3 = $("#libDeleteColConfirm");
  if (f1) f1.hidden = true;
  if (f2) f2.hidden = true;
  if (f3) f3.hidden = true;
}

function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || !Array.isArray(state.data)) return null;
  return state.data.find(it => it && Number(it.id) === num) || null;
}

function renderLibraryRecent() {
  const grid = $("#libraryRecentGrid");
  if (!grid) return;
  if (!state.dataLoaded) {
    renderDataPending(grid);
    return;
  }
  const mergedMap = new Map();
  (state.recentReads || []).forEach(r => {
    if (r && Number.isInteger(Number(r.id))) {
      mergedMap.set(Number(r.id), Number(r.updatedAt) || 0);
    }
  });
  Object.entries(state.readingProgress || {}).forEach(([k, v]) => {
    const id = Number(k);
    const ts = v && Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    if (Number.isInteger(id) && (!mergedMap.has(id) || ts > mergedMap.get(id))) {
      mergedMap.set(id, ts);
    }
  });
  const sortedIds = Array.from(mergedMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  const items = sortedIds.map(id => getCatalogItemById(id)).filter(Boolean).slice(0, 12);

  grid.innerHTML = "";
  if (!items.length) {
    grid.innerHTML = `<div class="fav-empty" role="status">${ic("history", "s20")}<p>لم تقرأ أي عمل بعد. ستظهر هنا آخر الأدعية والزيارات التي فتحتها للعودة إليها بسرعة.</p></div>`;
    return;
  }
  items.forEach(it => {
    const card = createLibCard(it, false, true, null);
    const savedProg = getSavedReadingProgress(it.id);
    if (savedProg) {
      const pct = Math.max(1, Math.min(99, Math.round(savedProg.ratio * 100)));
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const pill = document.createElement("span");
        pill.className = "lib-progress-pill";
        pill.textContent = `قراءة ${pct}%`;
        foot.appendChild(pill);
      }
    }
    grid.appendChild(card);
  });
}

function renderOfflineLibraryCard() {
  const card = $("#offlineLibraryCard");
  if (!card) return;
  const btn = $("#offlinePackDownloadBtn");
  const btnLabel = $("#offlinePackBtnLabel");
  const badge = $("#offlinePackReadyBadge");
  const statusEl = $("#offlinePackStatusText");
  const progWrap = $("#offlinePackProgressWrap");
  const progBar = $("#offlinePackProgressBar");

  const pack = state.offlinePack;
  const buckets = getRequiredDetailBuckets();
  const total = buckets.length || pack.totalBuckets || 15;
  const cachedCount = Math.min(total, pack.cachedBuckets ? pack.cachedBuckets.size : 0);
  const pct = total > 0 ? Math.round((cachedCount / total) * 100) : 0;
  const isReady = state.dataLoaded && total > 0 && cachedCount >= total;

  if (progWrap) {
    progWrap.setAttribute("aria-valuemax", String(total));
    progWrap.setAttribute("aria-valuenow", String(cachedCount));
  }
  if (progBar) {
    progBar.style.width = `${pct}%`;
  }
  if (badge) {
    badge.hidden = !isReady;
  }
  if (btn) {
    btn.hidden = isReady;
    btn.disabled = !state.dataLoaded || pack.downloading;
  }
  if (btnLabel) {
    if (pack.downloading) {
      btnLabel.textContent = `جارٍ التحميل (${cachedCount}/${total})...`;
    } else if (pack.error && cachedCount > 0) {
      btnLabel.textContent = `استئناف التحميل (${cachedCount}/${total})`;
    } else {
      btnLabel.textContent = "تحميل المكتبة (~1.3 م.ب)";
    }
  }
  if (statusEl) {
    if (!state.dataLoaded) {
      statusEl.textContent = "جارٍ تحضير قائمة الأعمال...";
    } else if (isReady) {
      const totalItems = Array.isArray(state.data) ? state.data.length : 696;
      statusEl.textContent = `تم حفظ جميع الحزم (${cachedCount} من ${total} • ${totalItems} عملاً) للقراءة دون إنترنت.`;
    } else if (pack.downloading) {
      statusEl.textContent = `جارٍ تنزيل حزم القراءة دون إنترنت: ${cachedCount} من ${total} حزمة (~1.3 م.ب)...`;
    } else if (pack.error) {
      statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${total} حزمة. أعد المحاولة للاستئناف عند توفر الاتصال.`;
    } else {
      statusEl.textContent = `تم حفظ ${cachedCount} من ${total} حزمة (~1.3 م.ب) لقراءة جميع الأعمال دون إنترنت.`;
    }
  }
}

async function refreshOfflinePackStatus() {
  if (!state.dataLoaded) {
    renderOfflineLibraryCard();
    return;
  }
  const buckets = getRequiredDetailBuckets();
  const cachedSet = await getCachedDetailBuckets(buckets);
  state.offlinePack.totalBuckets = buckets.length;
  state.offlinePack.cachedBuckets = new Set(cachedSet);
  state.offlinePack.probed = true;
  renderOfflineLibraryCard();
}

function renderLibraryTab() {
  renderOfflineLibraryCard();
  if (state.dataLoaded && !state.offlinePack.downloading) {
    refreshOfflinePackStatus();
  }
  const chipsEl = $("#libraryCollectionChips");
  const grid = $("#libraryCollectionGrid");
  const manageBar = $("#libraryCollectionManageBar");
  const activeNameEl = $("#libraryActiveColName");
  const activeCountEl = $("#libraryActiveColCount");
  if (!chipsEl || !grid) return;

  if (!state.collections.some(c => c.id === state.activeLibraryCollectionId)) {
    state.activeLibraryCollectionId = DEFAULT_COLLECTION_ID;
  }
  const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId) || getDefaultCollection();

  chipsEl.innerHTML = "";
  state.collections.forEach(col => {
    const b = document.createElement("button");
    b.type = "button";
    const isActive = col.id === activeCol.id;
    b.className = "chip sl" + (isActive ? " active" : "");
    b.dataset.colId = col.id;
    b.setAttribute("aria-pressed", String(isActive));
    const iconHtml = col.isDefault ? ic(isActive ? "bookmark-fill" : "bookmark", "s16") : "";
    b.innerHTML = `${iconHtml}<span>${escapeHtml(col.name)}</span><span class="chip-count">${col.items.length}</span>`;
    b.onclick = () => {
      state.activeLibraryCollectionId = col.id;
      hideLibraryCollectionForms();
      renderLibraryTab();
    };
    chipsEl.appendChild(b);
  });

  if (manageBar) {
    const isCustom = !activeCol.isDefault && activeCol.id !== DEFAULT_COLLECTION_ID;
    manageBar.hidden = !isCustom;
    if (activeNameEl) activeNameEl.textContent = activeCol.name;
    if (activeCountEl) activeCountEl.textContent = `${activeCol.items.length} عمل`;
  }

  if (!state.dataLoaded) {
    renderDataPending(grid);
  } else {
    const items = activeCol.items.map(id => getCatalogItemById(id)).filter(Boolean);
    grid.innerHTML = "";
    if (!items.length) {
      grid.innerHTML = `<div class="fav-empty" role="status">${ic("collections_bookmark", "s20")}<p>لا توجد أعمال محفوظة في «${escapeHtml(activeCol.name)}» بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته هنا.</p></div>`;
    } else {
      items.forEach(it => grid.appendChild(createLibCard(it, false, true, null)));
    }
  }
  renderLibraryRecent();
}

if ($("#offlinePackDownloadBtn")) {
  $("#offlinePackDownloadBtn").onclick = async () => {
    if (!state.dataLoaded || state.offlinePack.downloading) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      state.offlinePack.error = true;
      renderOfflineLibraryCard();
      toast("تعذر التحميل: لا يوجد اتصال بالإنترنت");
      return;
    }
    state.offlinePack.downloading = true;
    state.offlinePack.error = false;
    const controller = new AbortController();
    state.offlinePack.abortController = controller;
    renderOfflineLibraryCard();
    try {
      const res = await downloadOfflineLibraryPack({
        signal: controller.signal,
        onProgress: () => renderOfflineLibraryCard()
      });
      state.offlinePack.downloading = false;
      state.offlinePack.abortController = null;
      if (res.complete) {
        state.offlinePack.error = false;
        renderOfflineLibraryCard();
        toast("أصبحت المكتبة كاملة جاهزة للقراءة دون إنترنت");
        announceStatus("تم تحميل جميع حزم المكتبة للقراءة دون إنترنت");
      } else {
        state.offlinePack.error = res.failed.length > 0;
        renderOfflineLibraryCard();
        if (res.failed.length > 0) {
          toast("تعذر إكمال بعض الحزم. يمكنك الاستئناف لاحقاً");
        }
      }
    } catch {
      state.offlinePack.downloading = false;
      state.offlinePack.abortController = null;
      state.offlinePack.error = true;
      renderOfflineLibraryCard();
      toast("تعذر إكمال تحميل المكتبة دون إنترنت");
    }
  };
}
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => {
    if (state.dataLoaded && !state.offlinePack.downloading) {
      scheduleIdleChunkWarming();
      renderOfflineLibraryCard();
    }
  });
}

if ($("#libNewColToggleBtn")) {
  $("#libNewColToggleBtn").onclick = () => {
    const form = $("#libNewColForm");
    if (!form) return;
    const willShow = form.hidden;
    hideLibraryCollectionForms();
    form.hidden = !willShow;
    if (willShow) {
      const inp = $("#libNewColInput");
      if (inp) { inp.value = ""; inp.focus(); }
    }
  };
}
if ($("#libNewColCancelBtn")) {
  $("#libNewColCancelBtn").onclick = () => {
    hideAndMoveFocus($("#libNewColForm"), $("#libNewColToggleBtn"));
  };
}
if ($("#libNewColForm")) {
  $("#libNewColForm").onsubmit = e => {
    e.preventDefault();
    const inp = $("#libNewColInput");
    const res = createCollection(inp ? inp.value : "");
    if (!res.ok) {
      toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة");
      return;
    }
    state.activeLibraryCollectionId = res.collection.id;
    hideLibraryCollectionForms();
    renderLibraryTab();
    toast(`تم إنشاء مجموعة «${res.collection.name}»`);
    announceStatus(`تم إنشاء مجموعة ${res.collection.name}`);
  };
}
if ($("#libRenameColBtn")) {
  $("#libRenameColBtn").onclick = () => {
    const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId);
    if (!activeCol || activeCol.isDefault) return;
    hideLibraryCollectionForms();
    const form = $("#libRenameColForm");
    const inp = $("#libRenameColInput");
    if (form && inp) {
      inp.value = activeCol.name;
      form.hidden = false;
      inp.focus();
      inp.select();
    }
  };
}
if ($("#libRenameColCancelBtn")) {
  $("#libRenameColCancelBtn").onclick = () => {
    hideAndMoveFocus($("#libRenameColForm"), $("#libRenameColBtn"));
  };
}
if ($("#libRenameColForm")) {
  $("#libRenameColForm").onsubmit = e => {
    e.preventDefault();
    const inp = $("#libRenameColInput");
    const res = renameCollection(state.activeLibraryCollectionId, inp ? inp.value : "");
    if (!res.ok) {
      toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً صالحاً للمجموعة");
      return;
    }
    hideLibraryCollectionForms();
    renderLibraryTab();
    toast(`تم تغيير الاسم إلى «${res.collection.name}»`);
    announceStatus(`تمت إعادة تسمية المجموعة إلى ${res.collection.name}`);
  };
}
if ($("#libDeleteColBtn")) {
  $("#libDeleteColBtn").onclick = () => {
    const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId);
    if (!activeCol || activeCol.isDefault) return;
    hideLibraryCollectionForms();
    const box = $("#libDeleteColConfirm");
    const msg = $("#libDeleteColConfirmMsg");
    if (msg) msg.textContent = `هل تريد حذف مجموعة «${activeCol.name}»؟`;
    if (box) {
      box.hidden = false;
      const cancelBtn = $("#libDeleteColCancelBtn");
      if (cancelBtn) cancelBtn.focus();
    }
  };
}
if ($("#libDeleteColCancelBtn")) {
  $("#libDeleteColCancelBtn").onclick = () => {
    hideAndMoveFocus($("#libDeleteColConfirm"), $("#libDeleteColBtn"));
  };
}
if ($("#libDeleteColConfirmBtn")) {
  $("#libDeleteColConfirmBtn").onclick = () => {
    const res = deleteCollection(state.activeLibraryCollectionId);
    hideLibraryCollectionForms();
    if (res.ok) {
      renderLibraryTab();
      toast(`تم حذف مجموعة «${res.deleted.name}»`);
      announceStatus(`تم حذف مجموعة ${res.deleted.name}`);
    }
  };
}

/* Multi-Page Initialization & Lazy Rendering */
function getCurrentPageId() {
  return (typeof document !== "undefined" && document.body && document.body.dataset && document.body.dataset.page) || "times";
}

function ensureTabRendered(name) {
  if (name === "calendar") {
    if (!state.renderedTabs.calendar || state.dirtyTabs.calendar) {
      renderCalendar();
      renderDayOccasions();
      state.renderedTabs.calendar = true;
      state.dirtyTabs.calendar = false;
    }
  } else if (name === "other") {
    if (!state.renderedTabs.other || state.dirtyTabs.other) {
      renderOtherCategories();
      renderOtherDeeds();
      state.renderedTabs.other = true;
      state.dirtyTabs.other = false;
    }
  } else if (name === "library") {
    if (!state.renderedTabs.library || state.dirtyTabs.library) {
      renderLibraryTab();
      state.renderedTabs.library = true;
      state.dirtyTabs.library = false;
    }
  } else if (name === "tracker") {
    if (!state.renderedTabs.tracker || state.dirtyTabs.tracker) {
      renderTrackerTab();
      state.renderedTabs.tracker = true;
      state.dirtyTabs.tracker = false;
    }
  } else if (name === "settings") {
    if (typeof syncOfflinePackUI === "function") syncOfflinePackUI();
    if (typeof probeOfflinePackCache === "function" && !state.offlinePack.probed) {
      probeOfflinePackCache();
    }
  }
}

const PAGE_HREF_MAP = {
  times: "index.html",
  calendar: "calendar.html",
  other: "other.html",
  library: "library.html",
  tracker: "tracker.html",
  settings: "settings.html"
};

function switchTab(name) {
  const current = getCurrentPageId();
  if (name === current) {
    ensureTabRendered(name);
    return;
  }
  if (PAGE_HREF_MAP[name]) {
    window.location.href = PAGE_HREF_MAP[name];
  }
}

/* Versioned IndexedDB Store (Stale-While-Revalidate with Clean Degradation) */
const MAFATIH_IDB_NAME = "mafatih_library_db";
const MAFATIH_IDB_VERSION = 1;
const MAFATIH_IDB_CATALOG_STORE = "catalog";
const MAFATIH_IDB_DETAILS_STORE = "details";
const MAFATIH_IDB_CATALOG_KEY = "bundle_v1";
const MAFATIH_IDB_SCHEMA_VERSION = 1;
let libraryDbPromise = null;

function openLibraryDb() {
  if (libraryDbPromise) return libraryDbPromise;
  if (typeof indexedDB === "undefined" || !indexedDB || typeof indexedDB.open !== "function") {
    return Promise.resolve(null);
  }
  libraryDbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(MAFATIH_IDB_NAME, MAFATIH_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MAFATIH_IDB_CATALOG_STORE)) {
          db.createObjectStore(MAFATIH_IDB_CATALOG_STORE);
        }
        if (!db.objectStoreNames.contains(MAFATIH_IDB_DETAILS_STORE)) {
          db.createObjectStore(MAFATIH_IDB_DETAILS_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch {}
          libraryDbPromise = null;
        };
        db.onclose = () => { libraryDbPromise = null; };
        resolve(db);
      };
      req.onerror = () => {
        libraryDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        libraryDbPromise = null;
        resolve(null);
      };
    } catch {
      libraryDbPromise = null;
      resolve(null);
    }
  });
  return libraryDbPromise;
}

async function readCatalogFromIdb() {
  const db = await openLibraryDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readonly");
      const req = tx.objectStore(MAFATIH_IDB_CATALOG_STORE).get(MAFATIH_IDB_CATALOG_KEY);
      req.onsuccess = () => {
        const rec = req.result;
        if (rec && rec.schemaVersion === MAFATIH_IDB_SCHEMA_VERSION && Array.isArray(rec.data) && rec.data.length > 0) {
          resolve(rec);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCatalogToIdb(bundle) {
  if (!bundle || !Array.isArray(bundle.data) || !bundle.data.length) return false;
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_CATALOG_STORE, "readwrite");
      const payload = {
        schemaVersion: MAFATIH_IDB_SCHEMA_VERSION,
        updatedAt: Date.now(),
        data: bundle.data,
        calendarSchedule: bundle.calendarSchedule || null,
        hijriDayBuckets: bundle.hijriDayBuckets || null,
        timingWindows: bundle.timingWindows || null,
        sourcesCatalog: Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog : [],
        citationsById: bundle.citationsById || null,
        dataMode: bundle.dataMode || "static",
        etag: typeof bundle.etag === "string" && bundle.etag ? bundle.etag : null,
        lastModified: typeof bundle.lastModified === "string" && bundle.lastModified ? bundle.lastModified : null,
        scheduleEtag: typeof bundle.scheduleEtag === "string" && bundle.scheduleEtag ? bundle.scheduleEtag : null,
        scheduleLastModified: typeof bundle.scheduleLastModified === "string" && bundle.scheduleLastModified ? bundle.scheduleLastModified : null,
        bucketsEtag: typeof bundle.bucketsEtag === "string" && bundle.bucketsEtag ? bundle.bucketsEtag : null,
        bucketsLastModified: typeof bundle.bucketsLastModified === "string" && bundle.bucketsLastModified ? bundle.bucketsLastModified : null,
        manifestHashes: bundle.manifestHashes && typeof bundle.manifestHashes === "object" && !Array.isArray(bundle.manifestHashes)
          ? { ...bundle.manifestHashes }
          : null
      };
      tx.objectStore(MAFATIH_IDB_CATALOG_STORE).put(payload, MAFATIH_IDB_CATALOG_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function readDetailFromIdb(itemId) {
  const db = await openLibraryDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const req = tx.objectStore(MAFATIH_IDB_DETAILS_STORE).get(String(itemId));
      req.onsuccess = () => {
        const rec = req.result;
        resolve(rec && rec.detail ? rec.detail : null);
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeDetailToIdb(itemId, detail) {
  if (!detail) return false;
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readwrite");
      tx.objectStore(MAFATIH_IDB_DETAILS_STORE).put({ detail, updatedAt: Date.now() }, String(itemId));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function writeChunkToIdb(chunkObj) {
  if (!chunkObj || typeof chunkObj !== "object" || Array.isArray(chunkObj)) return false;
  const entries = Object.entries(chunkObj).filter(([, detail]) => Boolean(detail));
  if (!entries.length) return false;
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readwrite");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      const updatedAt = Date.now();
      for (const [itemId, detail] of entries) {
        store.put({ detail, updatedAt }, String(itemId));
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function readCachedDetailKeysFromIdb() {
  const db = await openLibraryDb();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(MAFATIH_IDB_DETAILS_STORE, "readonly");
      const store = tx.objectStore(MAFATIH_IDB_DETAILS_STORE);
      if (typeof store.getAllKeys !== "function") {
        resolve([]);
        return;
      }
      const req = store.getAllKeys();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function hydrateCatalogState(bundle) {
  const validTiming = bundle.timingWindows && typeof bundle.timingWindows === "object" && !Array.isArray(bundle.timingWindows)
    ? bundle.timingWindows
    : null;
  state.timingWindows = validTiming;
  state.timingWindowsLoaded = Boolean(validTiming);
  state.data = mergeTimingWindows(Array.isArray(bundle.data) ? bundle.data : [], validTiming);
  state.dataById = new Map(state.data.map(it => [it.id, it]));
  state.dailyItems = state.data.filter(it => {
    const ew = it && it.execution_window;
    return ew ? ew.recurrence === "daily" : (it && it.temporal === "يومي / أوقات اليوم");
  });
  state.calendarSchedule = bundle.calendarSchedule && typeof bundle.calendarSchedule === "object" && !Array.isArray(bundle.calendarSchedule)
    ? bundle.calendarSchedule
    : null;
  state.hijriDayBuckets = bundle.hijriDayBuckets && typeof bundle.hijriDayBuckets === "object" && !Array.isArray(bundle.hijriDayBuckets)
    ? bundle.hijriDayBuckets
    : null;
  if (Array.isArray(bundle.sourcesCatalog) && bundle.sourcesCatalog.length > 0) {
    state.sourcesCatalog = bundle.sourcesCatalog;
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
  } else if (!state.citationsLoaded) {
    state.sourcesCatalog = Array.isArray(bundle.sourcesCatalog) ? bundle.sourcesCatalog : [];
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
  }
  if (bundle.citationsById && typeof bundle.citationsById === "object" && !Array.isArray(bundle.citationsById)) {
    state.citationsById = bundle.citationsById;
  } else if (!state.citationsLoaded) {
    state.citationsById = null;
  }
  state.citationsLoaded = Boolean(state.sourcesById && state.sourcesById.size > 0 && state.citationsById);
  if (bundle.dataMode) state.dataMode = bundle.dataMode;
  state.dataLoaded = true;
  state.dataError = null;
  precomputeSearchFields(state.data);
  dayMatchCache.clear();
  invalidateWorshipCache();
  renderWorshipTimes();
  state.dirtyTabs.calendar = true;
  state.dirtyTabs.other = true;
  state.dirtyTabs.library = true;
  state.dirtyTabs.tracker = true;
  if (state.activeTab === "calendar" || state.activeTab === "other" || state.activeTab === "library" || state.activeTab === "tracker") {
    ensureTabRendered(state.activeTab);
  }
  if ($("#globalSearchModalRoot") && !$("#globalSearchModalRoot").hidden) {
    renderGlobalSearchResults({ announce: false });
  }
  return state.data;
}

/* Data Loading, Immediate Core Render & Background Hydration */
const CATALOG_MANIFEST_URL = "./data/catalog_manifest.json";
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";

function getManifestFileHash(manifest, filename) {
  if (!manifest || typeof manifest !== "object" || !manifest.files || typeof manifest.files !== "object") {
    return null;
  }
  const hash = manifest.files[filename];
  return typeof hash === "string" && hash.length > 0 ? hash : null;
}

function readStoredManifestHashes() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return {};
    const raw = localStorage.getItem(MAFATIH_MANIFEST_HASHES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredManifestHashes(hashes) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return;
    localStorage.setItem(MAFATIH_MANIFEST_HASHES_KEY, JSON.stringify(hashes));
  } catch {}
}

function isManifestFileStale(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return false;
  const stored = readStoredManifestHashes();
  const localHash = (state.manifestHashes && state.manifestHashes[filename]) || stored[filename] || null;
  return Boolean(localHash && localHash !== remoteHash);
}

function recordManifestFileHash(filename) {
  const remoteHash = getManifestFileHash(state.catalogManifest, filename);
  if (!remoteHash) return;
  if (!state.manifestHashes || typeof state.manifestHashes !== "object") state.manifestHashes = {};
  state.manifestHashes[filename] = remoteHash;
  const stored = readStoredManifestHashes();
  stored[filename] = remoteHash;
  saveStoredManifestHashes(stored);
}

async function loadCatalogManifest() {
  try {
    const res = await fetch(CATALOG_MANIFEST_URL, { cache: "no-cache" });
    if (!res.ok) return null;
    const parsed = await res.json();
    if (parsed && typeof parsed === "object" && parsed.files && typeof parsed.files === "object" && !Array.isArray(parsed.files)) {
      return parsed;
    }
  } catch {}
  return null;
}

function buildConditionalHeaders(validators) {
  const headers = {};
  if (validators && typeof validators.etag === "string" && validators.etag) {
    headers["If-None-Match"] = validators.etag;
  }
  if (validators && typeof validators.lastModified === "string" && validators.lastModified) {
    headers["If-Modified-Since"] = validators.lastModified;
  }
  return Object.keys(headers).length ? headers : undefined;
}

async function loadCatalogIndex(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  const forceRefresh = Boolean(options && options.forceRefresh);
  const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
  const fetchOpts = {};
  if (headers) fetchOpts.headers = headers;
  if (forceRefresh) fetchOpts.cache = "reload";
  const resolvedFetchOpts = Object.keys(fetchOpts).length ? fetchOpts : undefined;

  const staticRes = await fetch("./data/mafatih_index.json", resolvedFetchOpts);
  if (staticRes.status === 304) {
    state.dataMode = "static";
    return withMeta
      ? {
        notModified: true,
        data: null,
        etag: (staticRes.headers && staticRes.headers.get("etag")) || options.etag || null,
        lastModified: (staticRes.headers && staticRes.headers.get("last-modified")) || options.lastModified || null,
        dataMode: "static"
      }
      : null;
  }
  if (!staticRes.ok) throw new Error(`HTTP ${staticRes.status}`);
  state.dataMode = "static";
  const data = await staticRes.json();
  return withMeta
    ? {
      notModified: false,
      data,
      etag: (staticRes.headers && staticRes.headers.get("etag")) || null,
      lastModified: (staticRes.headers && staticRes.headers.get("last-modified")) || null,
      dataMode: "static"
    }
    : data;
}

async function loadCalendarSchedule(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
    const fetchOpts = {};
    if (headers) fetchOpts.headers = headers;
    if (forceRefresh) fetchOpts.cache = "reload";
    const res = Object.keys(fetchOpts).length
      ? await fetch("./data/calendar_schedule.json", fetchOpts)
      : await fetch("./data/calendar_schedule.json");
    if (res.status === 304) {
      return withMeta
        ? {
          notModified: true,
          data: null,
          etag: (res.headers && res.headers.get("etag")) || options.etag || null,
          lastModified: (res.headers && res.headers.get("last-modified")) || options.lastModified || null
        }
        : null;
    }
    if (res.ok) {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return withMeta
          ? {
            notModified: false,
            data: parsed,
            etag: (res.headers && res.headers.get("etag")) || null,
            lastModified: (res.headers && res.headers.get("last-modified")) || null
          }
          : parsed;
      }
    }
  } catch {}
  return withMeta ? { notModified: false, data: null, etag: null, lastModified: null } : null;
}

async function loadHijriDayBuckets(options = {}) {
  const withMeta = Boolean(options && options.withMeta);
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const headers = forceRefresh ? undefined : buildConditionalHeaders(options);
    const fetchOpts = {};
    if (headers) fetchOpts.headers = headers;
    if (forceRefresh) fetchOpts.cache = "reload";
    const res = Object.keys(fetchOpts).length
      ? await fetch("./data/hijri_day_buckets.json", fetchOpts)
      : await fetch("./data/hijri_day_buckets.json");
    if (res.status === 304) {
      return withMeta
        ? {
          notModified: true,
          data: null,
          etag: (res.headers && res.headers.get("etag")) || options.etag || null,
          lastModified: (res.headers && res.headers.get("last-modified")) || options.lastModified || null
        }
        : null;
    }
    if (res.ok) {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.hijri) {
        return withMeta
          ? {
            notModified: false,
            data: parsed,
            etag: (res.headers && res.headers.get("etag")) || null,
            lastModified: (res.headers && res.headers.get("last-modified")) || null
          }
          : parsed;
      }
    }
  } catch {}
  return withMeta ? { notModified: false, data: null, etag: null, lastModified: null } : null;
}

async function loadSourcesCatalog(options = {}) {
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const res = forceRefresh
      ? await fetch("./data/sources_catalog.json", { cache: "reload" })
      : await fetch("./data/sources_catalog.json");
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return null;
}

async function loadCitationsById(options = {}) {
  try {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const res = forceRefresh
      ? await fetch("./data/citations_by_id.json", { cache: "reload" })
      : await fetch("./data/citations_by_id.json");
    if (res.ok) {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return null;
}

function refreshActiveProvenanceSection() {
  if (state.activeReader && state.activeReader.item) {
    const rv = $("#readerView");
    const bodyEl = $("#readerBody");
    if (rv && !rv.hidden && bodyEl && typeof bodyEl.querySelector === "function") {
      const provEl = bodyEl.querySelector(".prov-box");
      if (provEl) provEl.outerHTML = renderProvenanceHtml(state.activeReader.item);
    }
    const readerSourcePop = $("#readerSourcePopover");
    if (readerSourcePop && !readerSourcePop.hidden) {
      readerSourcePop.innerHTML = renderActSourcePopoverHtml(state.activeReader.item);
    }
  }
  if (state.activeModal && state.activeModal.item) {
    const modalRoot = $("#modalRoot");
    const dlgBody = $("#dlgBody");
    if (modalRoot && !modalRoot.hidden && dlgBody && typeof dlgBody.querySelector === "function") {
      const provEl = dlgBody.querySelector(".prov-box");
      if (provEl) provEl.outerHTML = renderProvenanceHtml(state.activeModal.item);
    }
    const dlgSourcePop = $("#dlgSourcePopover");
    if (dlgSourcePop && !dlgSourcePop.hidden) {
      dlgSourcePop.innerHTML = renderActSourcePopoverHtml(state.activeModal.item);
    }
  }
}

function ensureCitationsLoaded() {
  const sourcesStale = typeof isManifestFileStale === "function" && isManifestFileStale("sources_catalog.json");
  const citationsStale = typeof isManifestFileStale === "function" && isManifestFileStale("citations_by_id.json");
  if (state.citationsLoaded && !sourcesStale && !citationsStale) {
    return Promise.resolve({
      sourcesCatalog: state.sourcesCatalog,
      sourcesById: state.sourcesById,
      citationsById: state.citationsById
    });
  }
  if (state.citationsPromise) return state.citationsPromise;
  state.citationsPromise = Promise.all([
    sourcesStale ? loadSourcesCatalog({ forceRefresh: true }) : loadSourcesCatalog(),
    citationsStale ? loadCitationsById({ forceRefresh: true }) : loadCitationsById()
  ]).then(([sourcesCatalog, citationsById]) => {
    const validSources = Array.isArray(sourcesCatalog) ? sourcesCatalog : [];
    const validCitations = citationsById && typeof citationsById === "object" && !Array.isArray(citationsById)
      ? citationsById
      : null;
    if (validSources.length > 0 && validCitations) {
      state.sourcesCatalog = validSources;
      state.sourcesById = indexSourcesCatalog(validSources);
      state.citationsById = validCitations;
      state.citationsLoaded = true;
      if (typeof recordManifestFileHash === "function") {
        recordManifestFileHash("sources_catalog.json");
        recordManifestFileHash("citations_by_id.json");
      }
      refreshActiveProvenanceSection();
    }
    state.citationsPromise = null;
    return {
      sourcesCatalog: state.sourcesCatalog,
      sourcesById: state.sourcesById,
      citationsById: state.citationsById
    };
  }).catch(() => {
    state.citationsPromise = null;
    return {
      sourcesCatalog: state.sourcesCatalog,
      sourcesById: state.sourcesById,
      citationsById: state.citationsById
    };
  });
  return state.citationsPromise;
}

function mergeTimingWindows(items, timingMap) {
  if (!Array.isArray(items)) return [];
  const hasMap = Boolean(timingMap && typeof timingMap === "object" && !Array.isArray(timingMap));
  if (!hasMap) return items;
  return items.map(it => {
    if (!it || typeof it !== "object") return it;
    const key = String(it.id);
    const sidecar = Object.prototype.hasOwnProperty.call(timingMap, key) ? timingMap[key] : null;
    if (sidecar && typeof sidecar === "object" && !Array.isArray(sidecar)) {
      return { ...it, execution_window: sidecar };
    }
    return it;
  });
}

function loadCatalogInBackground() {
  if (state.dataLoaded) return Promise.resolve(state.data);
  if (state.dataPromise) return state.dataPromise;

  state.dataError = null;
  const hashOf = (manifest, filename) => (
    manifest && manifest.files && typeof manifest.files[filename] === "string" && manifest.files[filename]
      ? manifest.files[filename]
      : null
  );
  const normalizeIndexMeta = (indexRes, fallbackMode) => (
    Array.isArray(indexRes)
      ? { notModified: false, data: indexRes, etag: null, lastModified: null, dataMode: fallbackMode }
      : (indexRes && typeof indexRes === "object"
        ? indexRes
        : { notModified: false, data: [], etag: null, lastModified: null, dataMode: fallbackMode })
  );
  const normalizeScheduleMeta = scheduleRes => (
    scheduleRes && typeof scheduleRes === "object" && !Array.isArray(scheduleRes) && ("notModified" in scheduleRes)
      ? scheduleRes
      : { notModified: false, data: scheduleRes && typeof scheduleRes === "object" && !Array.isArray(scheduleRes) ? scheduleRes : null, etag: null, lastModified: null }
  );

  const fetchColdBundle = () => {
    const manifestPromise = typeof loadCatalogManifest === "function"
      ? loadCatalogManifest().catch(() => null)
      : Promise.resolve(null);
    return Promise.all([
      loadCatalogIndex({ withMeta: true }),
      loadCalendarSchedule({ withMeta: true }),
      typeof loadHijriDayBuckets === "function"
        ? loadHijriDayBuckets({ withMeta: true })
        : Promise.resolve({ notModified: false, data: null, etag: null, lastModified: null })
    ]).then(async ([indexRes, scheduleRes, bucketsRes]) => {
      const manifest = await manifestPromise;
      if (manifest) state.catalogManifest = manifest;
      const indexMeta = normalizeIndexMeta(indexRes, state.dataMode || "static");
      const scheduleMeta = normalizeScheduleMeta(scheduleRes);
      const bucketsMeta = normalizeScheduleMeta(bucketsRes);
      const data = Array.isArray(indexMeta.data) ? indexMeta.data : [];
      const calendarSchedule = scheduleMeta.data && typeof scheduleMeta.data === "object" && !Array.isArray(scheduleMeta.data)
        ? scheduleMeta.data
        : null;
      const hijriDayBuckets = bucketsMeta.data && typeof bucketsMeta.data === "object" && !Array.isArray(bucketsMeta.data)
        ? bucketsMeta.data
        : null;
      const manifestHashes = {};
      const idxHash = hashOf(manifest, "mafatih_index.json");
      const calHash = hashOf(manifest, "calendar_schedule.json");
      const bucketsHash = hashOf(manifest, "hijri_day_buckets.json");
      if (idxHash && data.length > 0) manifestHashes["mafatih_index.json"] = idxHash;
      if (calHash && calendarSchedule) manifestHashes["calendar_schedule.json"] = calHash;
      if (bucketsHash && hijriDayBuckets) manifestHashes["hijri_day_buckets.json"] = bucketsHash;
      state.manifestHashes = { ...manifestHashes };
      return {
        notModified: false,
        data,
        calendarSchedule,
        hijriDayBuckets,
        timingWindows: null,
        sourcesCatalog: [],
        citationsById: null,
        dataMode: indexMeta.dataMode || state.dataMode || "static",
        etag: indexMeta.etag || null,
        lastModified: indexMeta.lastModified || null,
        scheduleEtag: scheduleMeta.etag || null,
        scheduleLastModified: scheduleMeta.lastModified || null,
        bucketsEtag: bucketsMeta.etag || null,
        bucketsLastModified: bucketsMeta.lastModified || null,
        manifestHashes: Object.keys(manifestHashes).length ? manifestHashes : null
      };
    });
  };

  const revalidateCachedBundle = async cached => {
    const manifest = typeof loadCatalogManifest === "function"
      ? await loadCatalogManifest().catch(() => null)
      : null;
    if (!manifest) {
      return { notModified: true };
    }
    state.catalogManifest = manifest;

    const storedHashes = cached.manifestHashes && typeof cached.manifestHashes === "object" && !Array.isArray(cached.manifestHashes)
      ? cached.manifestHashes
      : {};
    const remoteIndexHash = hashOf(manifest, "mafatih_index.json");
    const remoteScheduleHash = hashOf(manifest, "calendar_schedule.json");
    const remoteBucketsHash = hashOf(manifest, "hijri_day_buckets.json");
    const needIndex = !remoteIndexHash || storedHashes["mafatih_index.json"] !== remoteIndexHash;
    const needSchedule = !remoteScheduleHash || storedHashes["calendar_schedule.json"] !== remoteScheduleHash || !cached.calendarSchedule;
    const needBuckets = typeof loadHijriDayBuckets === "function" &&
      Boolean(remoteBucketsHash) &&
      (storedHashes["hijri_day_buckets.json"] !== remoteBucketsHash || !cached.hijriDayBuckets);

    if (!needIndex && !needSchedule && !needBuckets) {
      return { notModified: true };
    }

    const [indexRes, scheduleRes, bucketsRes] = await Promise.all([
      needIndex
        ? loadCatalogIndex({ dataMode: cached.dataMode, forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.etag, lastModified: cached.lastModified, dataMode: cached.dataMode }),
      needSchedule
        ? loadCalendarSchedule({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.scheduleEtag, lastModified: cached.scheduleLastModified }),
      needBuckets
        ? loadHijriDayBuckets({ forceRefresh: true, withMeta: true })
        : Promise.resolve({ notModified: true, data: null, etag: cached.bucketsEtag, lastModified: cached.bucketsLastModified })
    ]);

    const indexMeta = normalizeIndexMeta(indexRes, cached.dataMode || state.dataMode || "static");
    const scheduleMeta = normalizeScheduleMeta(scheduleRes);
    const bucketsMeta = normalizeScheduleMeta(bucketsRes);

    const hasFreshIndex = needIndex && !indexMeta.notModified && Array.isArray(indexMeta.data) && indexMeta.data.length > 0;
    const hasFreshSchedule = needSchedule && !scheduleMeta.notModified && Boolean(scheduleMeta.data && typeof scheduleMeta.data === "object" && !Array.isArray(scheduleMeta.data));
    const hasFreshBuckets = needBuckets && !bucketsMeta.notModified && Boolean(bucketsMeta.data && typeof bucketsMeta.data === "object" && !Array.isArray(bucketsMeta.data));

    const data = hasFreshIndex ? indexMeta.data : cached.data;
    const calendarSchedule = hasFreshSchedule ? scheduleMeta.data : cached.calendarSchedule;
    const hijriDayBuckets = hasFreshBuckets ? bucketsMeta.data : cached.hijriDayBuckets;
    const nextHashes = { ...storedHashes };
    if (remoteIndexHash && (!needIndex || hasFreshIndex)) {
      nextHashes["mafatih_index.json"] = remoteIndexHash;
    }
    if (remoteScheduleHash && (!needSchedule || hasFreshSchedule)) {
      nextHashes["calendar_schedule.json"] = remoteScheduleHash;
    }
    if (remoteBucketsHash && (!needBuckets || hasFreshBuckets)) {
      nextHashes["hijri_day_buckets.json"] = remoteBucketsHash;
    }
    state.manifestHashes = { ...nextHashes };

    return {
      notModified: false,
      data,
      calendarSchedule,
      hijriDayBuckets,
      timingWindows: null,
      sourcesCatalog: [],
      citationsById: null,
      dataMode: indexMeta.dataMode || cached.dataMode || state.dataMode || "static",
      etag: indexMeta.etag || cached.etag || null,
      lastModified: indexMeta.lastModified || cached.lastModified || null,
      scheduleEtag: scheduleMeta.etag || cached.scheduleEtag || null,
      scheduleLastModified: scheduleMeta.lastModified || cached.scheduleLastModified || null,
      bucketsEtag: bucketsMeta.etag || cached.bucketsEtag || null,
      bucketsLastModified: bucketsMeta.lastModified || cached.bucketsLastModified || null,
      manifestHashes: Object.keys(nextHashes).length ? nextHashes : null
    };
  };

  state.dataPromise = readCatalogFromIdb()
    .then(cached => {
      if (cached) {
        hydrateCatalogState(cached);
        state.dataSource = "idb";
        state.manifestHashes = cached.manifestHashes && typeof cached.manifestHashes === "object" && !Array.isArray(cached.manifestHashes)
          ? { ...cached.manifestHashes }
          : {};
        revalidateCachedBundle(cached)
          .then(fresh => {
            if (!fresh || fresh.notModified || !Array.isArray(fresh.data) || !fresh.data.length) return;
            writeCatalogToIdb(fresh);
            hydrateCatalogState(fresh);
          })
          .catch(() => {});
        if (Array.isArray(state.data) && state.data.length > 0 && typeof scheduleIdleChunkWarming === "function") {
          scheduleIdleChunkWarming();
        }
        return state.data;
      }
      return fetchColdBundle().then(fresh => {
        hydrateCatalogState(fresh);
        state.dataSource = "network";
        writeCatalogToIdb(fresh);
        if (Array.isArray(state.data) && state.data.length > 0 && typeof scheduleIdleChunkWarming === "function") {
          scheduleIdleChunkWarming();
        }
        return state.data;
      });
    })
    .catch(err => {
      state.dataError = err || new Error("Failed to load catalog");
      state.dataLoaded = false;
      state.dataPromise = null;
      toast("تعذر تحميل قائمة الأعمال");
      renderDayOccasions();
      renderDataPending($("#otherGrid"));
      return [];
    });
  return state.dataPromise;
}

function retryLoadCatalog() {
  state.dataError = null;
  renderDayOccasions();
  renderDataPending($("#otherGrid"));
  return loadCatalogInBackground();
}

/* Portable Backup & Restore Engine */
var BACKUP_SCHEMA_VERSION = 1;
const BACKUP_CODE_MAX_BYTES = 32 * 1024;
const BACKUP_PBKDF2_ITERATIONS = 100000;
const BACKUP_PREFIX_GZ = "AMLI1:GZ:";
const BACKUP_PREFIX_RAW = "AMLI1:RAW:";
const BACKUP_PREFIX_ENC = "AMLI1:ENC:";
const BACKUP_HANDLE_DB_NAME = "mafatih_backup_handles_v1";
const BACKUP_HANDLE_STORE_NAME = "handles";
const BACKUP_HANDLE_KEY = "linked_backup_file";

const BACKUP_ALLOWED_KEYS = Object.freeze([
  "mafatih_progress_v1",
  "mafatih_daily_log",
  "mafatih_worship_history",
  "mafatih_tasbih_state",
  "mafatih_hijri_offset",
  "mafatih_reader_font_size",
  "mafatih_reader_prefs",
  "mafatih_bookmarks",
  "mafatih_collections",
  "mafatih_reading_progress",
  "mafatih_recent_reads",
  "mafatih_alert_prefs_v1",
  "mafatih_location",
  "mafatih_location_settings",
  "mafatih_calc_settings",
  "mafatih_theme",
  "mafatih_contrast",
  "mafatih_shuruq",
  "mafatih_asr_fadila",
  "mafatih_isha_opt"
]);

const BACKUP_ALLOWED_KEY_SET = new Set(BACKUP_ALLOWED_KEYS);
const BACKUP_JSON_KEY_SET = new Set([
  "mafatih_progress_v1",
  "mafatih_daily_log",
  "mafatih_worship_history",
  "mafatih_tasbih_state",
  "mafatih_reader_prefs",
  "mafatih_bookmarks",
  "mafatih_collections",
  "mafatih_reading_progress",
  "mafatih_recent_reads",
  "mafatih_alert_prefs_v1",
  "mafatih_location",
  "mafatih_location_settings",
  "mafatih_calc_settings"
]);

const BACKUP_SETTINGS_KEY_SET = new Set([
  "mafatih_hijri_offset",
  "mafatih_reader_font_size",
  "mafatih_reader_prefs",
  "mafatih_alert_prefs_v1",
  "mafatih_location",
  "mafatih_location_settings",
  "mafatih_calc_settings",
  "mafatih_theme",
  "mafatih_contrast",
  "mafatih_shuruq",
  "mafatih_asr_fadila",
  "mafatih_isha_opt"
]);

function getBackupFilename(now = new Date()) {
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `amli-backup-${yyyy}-${mm}-${dd}.json`;
}

function buildBackupEnvelope(now = new Date()) {
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const data = {};
  if (typeof localStorage !== "undefined") {
    for (const key of BACKUP_ALLOWED_KEYS) {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
      } catch {
        raw = null;
      }
      if (raw === null || raw === undefined) continue;
      if (BACKUP_JSON_KEY_SET.has(key)) {
        try {
          data[key] = JSON.parse(raw);
        } catch {}
      } else {
        data[key] = String(raw);
      }
    }
  }
  return {
    app: "amli",
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: d.toISOString(),
    data
  };
}

function bytesToBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    const slice = arr.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  const b64 = typeof btoa === "function"
    ? btoa(binary)
    : Buffer.from(arr).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str) {
  if (typeof str !== "string" || !str.length || !/^[A-Za-z0-9\-_]+$/.test(str)) {
    throw new Error("رمز النسخة الاحتياطية غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  if (typeof atob === "function") {
    let binary;
    try {
      binary = atob(padded);
    } catch {
      throw new Error("رمز النسخة الاحتياطية غير صالح أو تالف. لم يتم تعديل بياناتك.");
    }
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(padded, "base64"));
}

async function transformBytesWithStream(bytes, stream) {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function gzipBytes(bytes) {
  if (typeof CompressionStream !== "function") return null;
  const cs = new CompressionStream("gzip");
  return transformBytesWithStream(bytes, cs);
}

async function gunzipBytes(bytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("هذا المتصفح لا يدعم فك ضغط رمز النسخة الاحتياطية؛ يرجى استيراد ملف JSON بدلاً من ذلك.");
  }
  try {
    const ds = new DecompressionStream("gzip");
    return await transformBytesWithStream(bytes, ds);
  } catch {
    throw new Error("تعذر فك ضغط رمز النسخة الاحتياطية؛ قد يكون الرمز ناقصاً أو تالفاً. لم يتم تعديل بياناتك.");
  }
}

function getBackupCrypto() {
  if (typeof crypto !== "undefined" && crypto && crypto.subtle && typeof crypto.getRandomValues === "function") {
    return crypto;
  }
  return null;
}

async function deriveBackupAesKey(cryptoApi, passphrase, salt, usages) {
  const enc = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return cryptoApi.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: BACKUP_PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

async function encryptBackupBytes(payloadBytes, isCompressed, passphrase) {
  const cryptoApi = getBackupCrypto();
  if (!cryptoApi) {
    throw new Error("التشفير بكلمة مرور يتطلب اتصالاً آمناً (HTTPS).");
  }
  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveBackupAesKey(cryptoApi, passphrase, salt, ["encrypt"]);
  const cipherBuf = await cryptoApi.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    payloadBytes
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const packed = new Uint8Array(2 + salt.length + iv.length + cipherBytes.length);
  packed[0] = 1;
  packed[1] = isCompressed ? 1 : 0;
  packed.set(salt, 2);
  packed.set(iv, 18);
  packed.set(cipherBytes, 30);
  return packed;
}

async function decryptBackupBytes(packedBytes, passphrase) {
  const cryptoApi = getBackupCrypto();
  if (!cryptoApi) {
    throw new Error("فك التشفير بكلمة مرور يتطلب اتصالاً آمناً (HTTPS).");
  }
  if (!(packedBytes instanceof Uint8Array) || packedBytes.length < 46 || packedBytes[0] !== 1) {
    throw new Error("رمز النسخة الاحتياطية المشفر غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  const isCompressed = (packedBytes[1] & 1) === 1;
  const salt = packedBytes.subarray(2, 18);
  const iv = packedBytes.subarray(18, 30);
  const ciphertext = packedBytes.subarray(30);
  try {
    const aesKey = await deriveBackupAesKey(cryptoApi, passphrase, salt, ["decrypt"]);
    const plainBuf = await cryptoApi.subtle.decrypt(
      { name: "AES-GCM", iv },
      aesKey,
      ciphertext
    );
    return {
      bytes: new Uint8Array(plainBuf),
      compressed: isCompressed
    };
  } catch {
    throw new Error("كلمة المرور غير صحيحة أو رمز النسخة الاحتياطية تالف. لم يتم تعديل بياناتك.");
  }
}

async function encodePortableBackupCode(envelope, passphrase = "") {
  const jsonStr = JSON.stringify(envelope);
  const rawBytes = new TextEncoder().encode(jsonStr);
  let payloadBytes = rawBytes;
  let compressed = false;
  try {
    const gz = await gzipBytes(rawBytes);
    if (gz && gz.length > 0) {
      payloadBytes = gz;
      compressed = true;
    }
  } catch {
    payloadBytes = rawBytes;
    compressed = false;
  }

  const pwd = typeof passphrase === "string" ? passphrase : "";
  let code = "";
  let encrypted = false;
  if (pwd.length > 0) {
    const packed = await encryptBackupBytes(payloadBytes, compressed, pwd);
    code = BACKUP_PREFIX_ENC + bytesToBase64Url(packed);
    encrypted = true;
  } else {
    code = (compressed ? BACKUP_PREFIX_GZ : BACKUP_PREFIX_RAW) + bytesToBase64Url(payloadBytes);
  }

  const byteLength = code.length;
  return {
    code,
    byteLength,
    exceedsLimit: byteLength > BACKUP_CODE_MAX_BYTES,
    compressed,
    encrypted
  };
}

async function decodePortableBackupCode(rawInput, passphrase = "") {
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!trimmed) {
    throw new Error("يرجى لصق رمز النسخة الاحتياطية أو اختيار ملف JSON أولاً.");
  }

  if (trimmed.startsWith("{")) {
    try {
      return { needsPassphrase: false, envelope: JSON.parse(trimmed) };
    } catch {
      throw new Error("تعذر قراءة ملف JSON؛ تأكد من سلامة الملف. لم يتم تعديل بياناتك.");
    }
  }

  const compact = trimmed.replace(/\s+/g, "");
  let payloadBytes = null;
  let compressed = false;

  if (compact.startsWith(BACKUP_PREFIX_ENC)) {
    const pwd = typeof passphrase === "string" ? passphrase : "";
    if (!pwd.length) {
      return { needsPassphrase: true, envelope: null };
    }
    const packed = base64UrlToBytes(compact.slice(BACKUP_PREFIX_ENC.length));
    const decrypted = await decryptBackupBytes(packed, pwd);
    payloadBytes = decrypted.bytes;
    compressed = decrypted.compressed;
  } else if (compact.startsWith(BACKUP_PREFIX_GZ)) {
    payloadBytes = base64UrlToBytes(compact.slice(BACKUP_PREFIX_GZ.length));
    compressed = true;
  } else if (compact.startsWith(BACKUP_PREFIX_RAW)) {
    payloadBytes = base64UrlToBytes(compact.slice(BACKUP_PREFIX_RAW.length));
    compressed = false;
  } else {
    throw new Error("صيغة رمز النسخة الاحتياطية غير معروفة. يجب أن يبدأ الرمز بـ AMLI1 أو يكون ملف JSON صالحاً.");
  }

  const jsonBytes = compressed ? await gunzipBytes(payloadBytes) : payloadBytes;
  let jsonText = "";
  try {
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes);
  } catch {
    throw new Error("بيانات النسخة الاحتياطية تالفة ولا يمكن قراءتها. لم يتم تعديل بياناتك.");
  }
  try {
    return { needsPassphrase: false, envelope: JSON.parse(jsonText) };
  } catch {
    throw new Error("تعذر تحليل بيانات النسخة الاحتياطية؛ قد يكون الرمز تالفاً. لم يتم تعديل بياناتك.");
  }
}

function parseJsonValueIfString(val) {
  if (typeof val === "string") {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return val;
}

function normalizeTasbihBackupValue(raw) {
  const obj = parseJsonValueIfString(raw);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const presets = typeof TASBIH_PRESETS === "object" && TASBIH_PRESETS ? TASBIH_PRESETS : null;
  const presetId = typeof obj.presetId === "string" && (!presets || presets[obj.presetId]) ? obj.presetId : "zahra";
  const stage = Number.isInteger(obj.stage) && obj.stage >= 0 ? obj.stage : 0;
  const count = Number.isInteger(obj.count) && obj.count >= 0 ? obj.count : 0;
  const completed = Boolean(obj.completed);
  const customTarget = Number.isInteger(obj.customTarget) && obj.customTarget > 0 && obj.customTarget <= 10000 ? obj.customTarget : null;
  const haptic = typeof obj.haptic === "boolean" ? obj.haptic : true;
  return { presetId, stage, count, completed, customTarget, haptic };
}

function normalizeLocationSettingsBackupValue(raw) {
  const obj = parseJsonValueIfString(raw);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const out = { version: 1 };
  if (typeof parseSavedLocationRecord === "function") {
    const loc = parseSavedLocationRecord(obj, obj.source);
    if (loc) {
      out.lat = loc.lat;
      out.lng = loc.lng;
      out.cityAr = loc.cityAr;
      out.countryAr = loc.countryAr;
      out.tz = loc.tz;
      out.source = loc.source;
    }
  }
  if (typeof obj.onlineGeocodingEnabled === "boolean") {
    out.onlineGeocodingEnabled = obj.onlineGeocodingEnabled;
  }
  if (typeof obj.method === "string" && typeof normalizeCalcSettings === "function") {
    const calc = normalizeCalcSettings(obj);
    out.method = calc.method;
    out.customAngles = calc.customAngles;
    out.highLatitudeRule = calc.highLatitudeRule;
    out.madhab = calc.madhab;
    out.adjustments = calc.adjustments;
  }
  return Object.keys(out).length > 1 ? out : null;
}

function normalizeBackupKeyValue(key, rawVal, now = new Date()) {
  if (!BACKUP_ALLOWED_KEY_SET.has(key) || rawVal === null || rawVal === undefined) return undefined;

  if (key === "mafatih_progress_v1") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof pruneProgressStore === "function" ? pruneProgressStore(obj) : obj;
  }
  if (key === "mafatih_daily_log") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    const migrated = typeof migrateLegacyDailyLogKeys === "function" ? migrateLegacyDailyLogKeys(obj) : obj;
    return typeof pruneDailyLog === "function" ? pruneDailyLog(migrated, now) : migrated;
  }
  if (key === "mafatih_worship_history") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    const migrated = typeof migrateLegacyWorshipHistoryKeys === "function" ? migrateLegacyWorshipHistoryKeys(obj) : obj;
    return typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(migrated, now) : migrated;
  }
  if (key === "mafatih_tasbih_state") {
    const norm = normalizeTasbihBackupValue(rawVal);
    return norm || undefined;
  }
  if (key === "mafatih_hijri_offset") {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return undefined;
    const min = typeof HIJRI_OFFSET_MIN === "number" ? HIJRI_OFFSET_MIN : -2;
    const max = typeof HIJRI_OFFSET_MAX === "number" ? HIJRI_OFFSET_MAX : 2;
    const clamped = Math.max(min, Math.min(max, Math.round(num)));
    return String(clamped);
  }
  if (key === "mafatih_reader_font_size") {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return undefined;
    const clamped = typeof clampReaderFontSize === "function"
      ? clampReaderFontSize(num)
      : Math.max(14, Math.min(30, Math.round(num)));
    return String(clamped);
  }
  if (key === "mafatih_reader_prefs") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    const fontSize = typeof clampReaderFontSize === "function"
      ? clampReaderFontSize(obj.fontSize ?? 17)
      : Math.max(14, Math.min(30, Math.round(Number(obj.fontSize) || 17)));
    const lineHeight = typeof normalizeReaderLineHeight === "function"
      ? normalizeReaderLineHeight(obj.lineHeight ?? 2.15)
      : ([1.8, 2.15, 2.5].includes(Number(obj.lineHeight)) ? Number(obj.lineHeight) : 2.15);
    return { fontSize, lineHeight, sepia: Boolean(obj.sepia) };
  }
  if (key === "mafatih_bookmarks") {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    return typeof normalizeBookmarksList === "function"
      ? normalizeBookmarksList(arr)
      : Array.from(new Set(arr.map(Number).filter(n => Number.isInteger(n) && n > 0)));
  }
  if (key === "mafatih_collections") {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    return typeof normalizeCollectionsStore === "function"
      ? normalizeCollectionsStore(arr, [])
      : arr;
  }
  if (key === "mafatih_reading_progress") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof pruneReadingProgressMap === "function" ? pruneReadingProgressMap(obj) : obj;
  }
  if (key === "mafatih_recent_reads") {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    const maxItems = typeof RECENT_READS_MAX_ITEMS === "number" ? RECENT_READS_MAX_ITEMS : 24;
    const seen = new Set();
    const cleaned = [];
    for (const r of arr) {
      if (!r || typeof r !== "object") continue;
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      cleaned.push({ id, ts: Number.isFinite(Number(r.ts)) ? Number(r.ts) : Date.now() });
      if (cleaned.length >= maxItems) break;
    }
    return cleaned;
  }
  if (key === "mafatih_alert_prefs_v1") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof normalizeAlertPrefs === "function" ? normalizeAlertPrefs(obj) : obj;
  }
  if (key === "mafatih_location") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    if (typeof parseSavedLocationRecord === "function") {
      const rec = parseSavedLocationRecord(obj, obj.source);
      if (!rec) return undefined;
      return {
        lat: rec.lat,
        lng: rec.lng,
        cityAr: rec.cityAr,
        countryAr: rec.countryAr,
        tz: rec.tz,
        source: rec.source
      };
    }
    return obj;
  }
  if (key === "mafatih_location_settings") {
    const norm = normalizeLocationSettingsBackupValue(rawVal);
    return norm || undefined;
  }
  if (key === "mafatih_calc_settings") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof normalizeCalcSettings === "function" ? normalizeCalcSettings(obj) : obj;
  }
  if (key === "mafatih_theme") {
    const v = String(rawVal).trim();
    return v === "dark" || v === "light" ? v : undefined;
  }
  if (key === "mafatih_contrast") {
    const v = String(rawVal).trim();
    return v === "more" ? "more" : undefined;
  }
  if (key === "mafatih_shuruq" || key === "mafatih_asr_fadila" || key === "mafatih_isha_opt") {
    const v = String(rawVal).trim();
    return v === "1" || v === "0" ? v : undefined;
  }
  return undefined;
}

function validateAndNormalizeBackupEnvelope(envelope, now = new Date()) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw new Error("بنية النسخة الاحتياطية غير صالحة. لم يتم تعديل بياناتك.");
  }
  if (envelope.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error("إصدار النسخة الاحتياطية غير مدعوم. لم يتم تعديل بياناتك.");
  }
  if (!envelope.data || typeof envelope.data !== "object" || Array.isArray(envelope.data)) {
    throw new Error("النسخة الاحتياطية لا تحتوي على قسم البيانات المطلوب. لم يتم تعديل بياناتك.");
  }

  const normalizedData = {};
  let ignoredKeysCount = 0;
  for (const key of Object.keys(envelope.data)) {
    if (!BACKUP_ALLOWED_KEY_SET.has(key)) {
      ignoredKeysCount += 1;
      continue;
    }
    const normalizedVal = normalizeBackupKeyValue(key, envelope.data[key], now);
    if (normalizedVal !== undefined) {
      normalizedData[key] = normalizedVal;
    }
  }

  const totalKeys = Object.keys(normalizedData).length;
  if (totalKeys === 0) {
    throw new Error("النسخة الاحتياطية لا تحتوي على بيانات صالحة للاستعادة. لم يتم تعديل بياناتك.");
  }

  const worshipDays = normalizedData.mafatih_worship_history
    ? Object.keys(normalizedData.mafatih_worship_history).length
    : 0;
  const dailyLogDays = normalizedData.mafatih_daily_log
    ? Object.keys(normalizedData.mafatih_daily_log).length
    : 0;
  const progressDays = normalizedData.mafatih_progress_v1
    ? Object.keys(normalizedData.mafatih_progress_v1).length
    : 0;
  const bookmarkIdSet = new Set();
  if (Array.isArray(normalizedData.mafatih_bookmarks)) {
    normalizedData.mafatih_bookmarks.forEach(id => bookmarkIdSet.add(Number(id)));
  }
  if (Array.isArray(normalizedData.mafatih_collections)) {
    normalizedData.mafatih_collections.forEach(col => {
      if (col && Array.isArray(col.items)) col.items.forEach(id => bookmarkIdSet.add(Number(id)));
    });
  }
  const collectionsCount = Array.isArray(normalizedData.mafatih_collections)
    ? normalizedData.mafatih_collections.length
    : 0;
  const readingProgressCount = normalizedData.mafatih_reading_progress
    ? Object.keys(normalizedData.mafatih_reading_progress).length
    : 0;
  let settingsCount = 0;
  for (const k of Object.keys(normalizedData)) {
    if (BACKUP_SETTINGS_KEY_SET.has(k)) settingsCount += 1;
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: typeof envelope.exportedAt === "string" ? envelope.exportedAt : null,
    data: normalizedData,
    counts: {
      worshipDays,
      dailyLogDays,
      progressDays,
      bookmarksCount: bookmarkIdSet.size,
      collectionsCount,
      readingProgressCount,
      settingsCount,
      totalKeys,
      ignoredKeysCount
    }
  };
}

function readLocalJsonForMerge(key, fallback) {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function mergeProgressStores(existing, incoming) {
  const out = {};
  const addStore = src => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const dateKey of Object.keys(src)) {
      const dayMap = src[dateKey];
      if (!dayMap || typeof dayMap !== "object" || Array.isArray(dayMap)) continue;
      if (!out[dateKey]) out[dateKey] = {};
      for (const itemId of Object.keys(dayMap)) {
        const rec = dayMap[itemId];
        if (!rec || typeof rec !== "object") continue;
        const prev = out[dateKey][itemId];
        if (!prev) {
          out[dateKey][itemId] = {
            done: Boolean(rec.done),
            steps: Array.isArray(rec.steps) ? Array.from(new Set(rec.steps.map(Number).filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b) : []
          };
        } else {
          const stepSet = new Set([
            ...(Array.isArray(prev.steps) ? prev.steps : []),
            ...(Array.isArray(rec.steps) ? rec.steps.map(Number).filter(n => Number.isInteger(n) && n >= 0) : [])
          ]);
          out[dateKey][itemId] = {
            done: Boolean(prev.done || rec.done),
            steps: Array.from(stepSet).sort((a, b) => a - b)
          };
        }
      }
    }
  };
  addStore(existing);
  addStore(incoming);
  return typeof pruneProgressStore === "function" ? pruneProgressStore(out) : out;
}

function mergeDailyLogs(existing, incoming, now = new Date()) {
  const out = {};
  const addLog = src => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const dateKey of Object.keys(src)) {
      const dayMap = src[dateKey];
      if (!dayMap || typeof dayMap !== "object" || Array.isArray(dayMap)) continue;
      if (!out[dateKey]) out[dateKey] = {};
      for (const stId of Object.keys(dayMap)) {
        if (typeof mergeStationRecord === "function") {
          const merged = mergeStationRecord(out[dateKey][stId], dayMap[stId]);
          if (merged) out[dateKey][stId] = merged;
        } else if (dayMap[stId]) {
          out[dateKey][stId] = dayMap[stId];
        }
      }
    }
  };
  addLog(existing);
  addLog(incoming);
  return typeof pruneDailyLog === "function" ? pruneDailyLog(out, now) : out;
}

function mergeWorshipHistories(existing, incoming, now = new Date()) {
  const out = {};
  const allKeys = new Set([
    ...(existing && typeof existing === "object" ? Object.keys(existing) : []),
    ...(incoming && typeof incoming === "object" ? Object.keys(incoming) : [])
  ]);
  for (const dateKey of allKeys) {
    if (typeof mergeWorshipDayEntries === "function") {
      const merged = mergeWorshipDayEntries(existing?.[dateKey], incoming?.[dateKey]);
      if (merged) out[dateKey] = merged;
    } else {
      out[dateKey] = incoming?.[dateKey] || existing?.[dateKey];
    }
  }
  return typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(out, now) : out;
}

function mergeCollectionsLists(existing, incoming) {
  const byId = new Map();
  const order = [];
  const addList = list => {
    if (!Array.isArray(list)) return;
    for (const col of list) {
      if (!col || typeof col !== "object" || !col.id) continue;
      const id = String(col.id);
      const items = Array.isArray(col.items) ? col.items.map(Number).filter(n => Number.isInteger(n) && n > 0) : [];
      if (!byId.has(id)) {
        const entry = {
          id,
          name: typeof col.name === "string" && col.name.trim() ? col.name.trim() : id,
          items: Array.from(new Set(items)),
          createdAt: Number(col.createdAt) || Date.now()
        };
        byId.set(id, entry);
        order.push(id);
      } else {
        const prev = byId.get(id);
        prev.items = Array.from(new Set([...prev.items, ...items]));
      }
    }
  };
  addList(existing);
  addList(incoming);
  const combined = order.map(id => byId.get(id));
  return typeof normalizeCollectionsStore === "function"
    ? normalizeCollectionsStore(combined, [])
    : combined;
}

function mergeReadingProgressMaps(existing, incoming) {
  const out = {};
  const addMap = src => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const key of Object.keys(src)) {
      const rec = src[key];
      if (!rec || typeof rec !== "object") continue;
      const prev = out[key];
      const recTs = Number(rec.updatedAt) || 0;
      const prevTs = prev ? (Number(prev.updatedAt) || 0) : -1;
      if (!prev || recTs >= prevTs) {
        out[key] = rec;
      }
    }
  };
  addMap(existing);
  addMap(incoming);
  return typeof pruneReadingProgressMap === "function" ? pruneReadingProgressMap(out) : out;
}

function mergeRecentReadsLists(existing, incoming) {
  const maxItems = typeof RECENT_READS_MAX_ITEMS === "number" ? RECENT_READS_MAX_ITEMS : 24;
  const byId = new Map();
  const addList = list => {
    if (!Array.isArray(list)) return;
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const ts = Number.isFinite(Number(r.ts)) ? Number(r.ts) : 0;
      const prev = byId.get(id);
      if (!prev || ts >= prev.ts) {
        byId.set(id, { id, ts });
      }
    }
  };
  addList(existing);
  addList(incoming);
  return Array.from(byId.values())
    .sort((a, b) => b.ts - a.ts)
    .slice(0, maxItems);
}

function applyBackupRestore(validated, mode = "merge", now = new Date()) {
  if (!validated || !validated.data || typeof validated.data !== "object") {
    throw new Error("لا توجد بيانات صالحة للاستعادة.");
  }
  const restoreMode = mode === "replace" ? "replace" : "merge";
  const incoming = validated.data;

  if (restoreMode === "replace") {
    for (const key of BACKUP_ALLOWED_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {}
    }
    for (const key of Object.keys(incoming)) {
      const val = incoming[key];
      try {
        if (BACKUP_JSON_KEY_SET.has(key)) {
          localStorage.setItem(key, JSON.stringify(val));
        } else {
          localStorage.setItem(key, String(val));
        }
      } catch {}
    }
  } else {
    for (const key of Object.keys(incoming)) {
      const val = incoming[key];
      try {
        if (key === "mafatih_progress_v1") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeProgressStores(existing, val)));
        } else if (key === "mafatih_daily_log") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeDailyLogs(existing, val, now)));
        } else if (key === "mafatih_worship_history") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeWorshipHistories(existing, val, now)));
        } else if (key === "mafatih_bookmarks") {
          const existing = readLocalJsonForMerge(key, []);
          const merged = Array.from(new Set([
            ...(Array.isArray(existing) ? existing.map(Number).filter(n => Number.isInteger(n) && n > 0) : []),
            ...(Array.isArray(val) ? val.map(Number).filter(n => Number.isInteger(n) && n > 0) : [])
          ]));
          localStorage.setItem(key, JSON.stringify(merged));
        } else if (key === "mafatih_collections") {
          const existing = readLocalJsonForMerge(key, []);
          localStorage.setItem(key, JSON.stringify(mergeCollectionsLists(existing, val)));
        } else if (key === "mafatih_reading_progress") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeReadingProgressMaps(existing, val)));
        } else if (key === "mafatih_recent_reads") {
          const existing = readLocalJsonForMerge(key, []);
          localStorage.setItem(key, JSON.stringify(mergeRecentReadsLists(existing, val)));
        } else if (BACKUP_JSON_KEY_SET.has(key)) {
          localStorage.setItem(key, JSON.stringify(val));
        } else {
          localStorage.setItem(key, String(val));
        }
      } catch {}
    }
  }

  return {
    mode: restoreMode,
    restoredKeys: Object.keys(incoming).length
  };
}

function rehydrateAppStateAfterImport() {
  try {
    if (typeof applyTheme === "function") {
      applyTheme(localStorage.getItem("mafatih_theme") || "light");
    }
  } catch {}
  try {
    if (typeof applyContrast === "function") {
      applyContrast(localStorage.getItem("mafatih_contrast"), false);
    }
  } catch {}
  try {
    if (typeof WORSHIP_TOGGLES !== "undefined" && Array.isArray(WORSHIP_TOGGLES)) {
      WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
        const val = localStorage.getItem(storageKey) === "1";
        state[stateKey] = val;
        const el = typeof $ === "function" ? $(selector) : null;
        if (el) el.checked = val;
      });
    }
  } catch {}
  try {
    if (typeof readSavedLocation === "function") {
      const loc = readSavedLocation();
      state.location = {
        lat: loc.lat,
        lng: loc.lng,
        cityAr: loc.cityAr,
        countryAr: loc.countryAr,
        tz: loc.tz || "",
        source: loc.source
      };
      state.coords = { lat: loc.lat, lng: loc.lng };
      state.coordsSource = loc.source;
    }
    if (typeof readOnlineGeocodingEnabled === "function") {
      state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
    }
  } catch {}
  if (typeof readCalcSettings === "function") state.calcSettings = readCalcSettings();
  if (typeof loadAlertPrefs === "function") state.alertPrefs = loadAlertPrefs();
  if (typeof loadReaderPrefs === "function") loadReaderPrefs();
  if (typeof loadHijriDate === "function") loadHijriDate();
  if (typeof loadProgressStore === "function") loadProgressStore();
  if (typeof loadDailyLog === "function") loadDailyLog();
  if (typeof loadWorshipHistory === "function") loadWorshipHistory();
  if (typeof loadTasbihState === "function") loadTasbihState();

  if (typeof renderWorshipTimes === "function") renderWorshipTimes();
  if (typeof syncLocationUI === "function") syncLocationUI();
  if (typeof syncCalcMethodSummary === "function") syncCalcMethodSummary();
  if (typeof syncAlertPrefsUI === "function") syncAlertPrefsUI();
  if (typeof renderTasbihUI === "function") renderTasbihUI();
  if (state.activeTab === "tracker" && typeof renderTrackerTab === "function") renderTrackerTab();
  if (state.activeTab === "library" && typeof renderLibraryTab === "function") renderLibraryTab();
  if (state.activeTab === "calendar") {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
  }
}

function canShareBackupFile(filename = getBackupFilename()) {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || typeof File !== "function") {
    return false;
  }
  try {
    const probe = new File(["{}"], filename, { type: "application/json" });
    return Boolean(navigator.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

function downloadBackupBlob(envelope, now = new Date()) {
  const filename = getBackupFilename(now);
  const jsonStr = JSON.stringify(envelope, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 100);
  return { method: "download", filename };
}

async function shareOrDownloadBackup(envelope, now = new Date()) {
  const filename = getBackupFilename(now);
  const jsonStr = JSON.stringify(envelope, null, 2);
  if (canShareBackupFile(filename)) {
    const file = new File([jsonStr], filename, { type: "application/json" });
    try {
      await navigator.share({
        files: [file],
        title: "نسخة احتياطية — مفاتيح الجنان",
        text: "ملف النسخة الاحتياطية لبيانات تطبيق مفاتيح الجنان"
      });
      return { method: "share", filename };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { method: "cancelled", filename };
      }
    }
  }
  return downloadBackupBlob(envelope, now);
}

function supportsFileHandleSync() {
  return typeof window !== "undefined" && typeof window.showSaveFilePicker === "function";
}

function openBackupHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(BACKUP_HANDLE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BACKUP_HANDLE_STORE_NAME)) {
          db.createObjectStore(BACKUP_HANDLE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredBackupHandle() {
  if (state.linkedBackupHandle) return state.linkedBackupHandle;
  const db = await openBackupHandleDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readonly");
      const req = tx.objectStore(BACKUP_HANDLE_STORE_NAME).get(BACKUP_HANDLE_KEY);
      req.onsuccess = () => {
        const rec = req.result;
        if (rec && rec.handle) {
          state.linkedBackupHandle = rec.handle;
          state.linkedBackupUpdatedAt = rec.updatedAt || null;
          resolve(rec.handle);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function storeBackupHandle(handle, updatedAt = new Date().toISOString()) {
  state.linkedBackupHandle = handle;
  state.linkedBackupUpdatedAt = updatedAt;
  const db = await openBackupHandleDb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readwrite");
      tx.objectStore(BACKUP_HANDLE_STORE_NAME).put({ handle, updatedAt }, BACKUP_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearStoredBackupHandle() {
  state.linkedBackupHandle = null;
  state.linkedBackupUpdatedAt = null;
  const db = await openBackupHandleDb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readwrite");
      tx.objectStore(BACKUP_HANDLE_STORE_NAME).delete(BACKUP_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function writeEnvelopeToFileHandle(handle, envelope) {
  if (!handle || typeof handle.createWritable !== "function") {
    throw new Error("تعذر الوصول إلى الملف المرتبط.");
  }
  if (typeof handle.queryPermission === "function") {
    let perm = await handle.queryPermission({ mode: "readwrite" });
    if (perm !== "granted" && typeof handle.requestPermission === "function") {
      perm = await handle.requestPermission({ mode: "readwrite" });
    }
    if (perm !== "granted") {
      throw new Error("لم يتم منح إذن الكتابة إلى الملف المرتبط.");
    }
  }
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(envelope, null, 2));
  await writable.close();
}

async function linkBackupFile(now = new Date()) {
  if (!supportsFileHandleSync()) {
    throw new Error("هذا المتصفح لا يدعم ربط ملف محلي.");
  }
  const handle = await window.showSaveFilePicker({
    suggestedName: getBackupFilename(now),
    types: [
      {
        description: "ملف نسخة احتياطية JSON",
        accept: { "application/json": [".json"] }
      }
    ]
  });
  const envelope = buildBackupEnvelope(now);
  await writeEnvelopeToFileHandle(handle, envelope);
  const updatedAt = now.toISOString();
  await storeBackupHandle(handle, updatedAt);
  return { name: handle.name || "amli-backup.json", updatedAt };
}

async function updateLinkedBackupFile(now = new Date()) {
  const handle = await readStoredBackupHandle();
  if (!handle) {
    throw new Error("لا يوجد ملف نسخ احتياطي مرتبط حالياً.");
  }
  const envelope = buildBackupEnvelope(now);
  await writeEnvelopeToFileHandle(handle, envelope);
  const updatedAt = now.toISOString();
  await storeBackupHandle(handle, updatedAt);
  return { name: handle.name || "amli-backup.json", updatedAt };
}

function formatBackupTimestamp(isoStr) {
  if (!isoStr) return "غير محدد";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  try {
    return d.toLocaleString("ar-IQ", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return isoStr.slice(0, 16).replace("T", " ");
  }
}

function openBackupModal(triggerEl = null, options = {}) {
  resetSharedModalState("backupDialogOpen");
  const initialTab = options.initialTab === "import" ? "import" : "export";
  const canShare = canShareBackupFile();
  const hasFileHandleSync = supportsFileHandleSync();

  const currentEnv = buildBackupEnvelope();
  const currentWorshipDays = currentEnv.data.mafatih_worship_history
    ? Object.keys(currentEnv.data.mafatih_worship_history).length
    : 0;
  const currentKeysCount = Object.keys(currentEnv.data).length;

  $("#dlgTitle").textContent = "النسخ الاحتياطي والاستعادة";
  $("#dlgBody").innerHTML = `
    <div class="backup-dlg-stack" id="backupDialog">
      <div class="backup-dlg-tabs" id="backupDlgTabs" role="tablist" aria-label="أقسام النسخ الاحتياطي">
        <button type="button" class="backup-dlg-tab sl" id="backupTabExport" role="tab" aria-selected="${String(initialTab === "export")}" aria-controls="backupPanelExport" tabindex="${initialTab === "export" ? "0" : "-1"}">تصدير ومشاركة</button>
        <button type="button" class="backup-dlg-tab sl" id="backupTabImport" role="tab" aria-selected="${String(initialTab === "import")}" aria-controls="backupPanelImport" tabindex="${initialTab === "import" ? "0" : "-1"}">استيراد واستعادة</button>
      </div>

      <div class="backup-panel" id="backupPanelExport" role="tabpanel" aria-labelledby="backupTabExport" ${initialTab === "export" ? "" : "hidden"}>
        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>مشاركة أو تنزيل ملف النسخة الاحتياطية</span>
            <span class="pop-badge">${currentKeysCount} عنصر</span>
          </div>
          <p class="backup-sec-note">يشمل سجل المتابعة (${currentWorshipDays} يوماً)، التسبيح، المجموعات والمفضلة، والإعدادات. يتم الحفظ محلياً فقط دون أي خادم.</p>
          <div class="backup-btn-row">
            <button type="button" class="btn btn-primary sl" id="backupShareBtn">
              ${ic(canShare ? "share" : "download", "s16")}
              <span>${canShare ? "مشاركة النسخة الاحتياطية" : "مشاركة / تنزيل النسخة الاحتياطية"}</span>
            </button>
            <button type="button" class="btn outlined sl" id="backupDownloadBtn">
              ${ic("download", "s16")}
              <span>تنزيل ملف JSON</span>
            </button>
          </div>
        </div>

        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>رمز النسخ الاحتياطي المحمول</span>
          </div>
          <p class="backup-sec-note">أنشئ رمزاً نصياً مضغوطاً للصقه في الملاحظات أو مدير كلمات المرور ونقله بسهولة بين أجهزتك.</p>
          <input type="password" class="backup-input" id="backupExportPassphrase" autocomplete="new-password" placeholder="كلمة مرور اختيارية للتشفير (AES-GCM)...">
          <div class="backup-btn-row">
            <button type="button" class="btn tonal sl" id="backupGenerateCodeBtn">إنشاء رمز النسخ الاحتياطي</button>
            <button type="button" class="btn outlined sl" id="backupCopyCodeBtn" hidden>نسخ الرمز</button>
          </div>
          <div class="backup-warn-box" id="backupCodeSizeWarn" role="status" hidden>حجم رمز النسخ الاحتياطي يتجاوز 32 كيلوبايت؛ يُفضّل استخدام مشاركة الملف أو تنزيل ملف JSON لضمان عدم اقتطاع النص.</div>
          <div id="backupCodeWrap" hidden>
            <div class="backup-meta-row">
              <span id="backupCodeMeta"></span>
            </div>
            <textarea class="backup-textarea" id="backupCodeOutput" readonly aria-label="رمز النسخ الاحتياطي المحمول"></textarea>
          </div>
          <div class="backup-error-box" id="backupExportError" role="alert" hidden></div>
        </div>

        ${hasFileHandleSync ? `
        <div class="backup-sec" id="backupLinkedFileSection">
          <div class="backup-sec-title">
            <span>مزامنة ملف محلي مرتبط</span>
          </div>
          <p class="backup-sec-note">اربط ملفاً داخل مجلد متزامن (مثل iCloud أو Google Drive أو OneDrive) لتحديث النسخة الاحتياطية بنقرة واحدة.</p>
          <div id="backupLinkedFileStatus" hidden>
            <span class="backup-file-pill" id="backupLinkedFileName"></span>
          </div>
          <div class="backup-btn-row">
            <button type="button" class="btn tonal sl" id="backupLinkFileBtn">ربط ملف نسخ احتياطي</button>
            <button type="button" class="btn btn-primary sl" id="backupUpdateLinkedBtn" hidden>تحديث الملف المرتبط</button>
            <button type="button" class="btn outlined sl" id="backupUnlinkFileBtn" hidden>إلغاء الربط</button>
          </div>
        </div>` : ""}
      </div>

      <div class="backup-panel" id="backupPanelImport" role="tabpanel" aria-labelledby="backupTabImport" ${initialTab === "import" ? "" : "hidden"}>
        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>استيراد من رمز محمول أو ملف JSON</span>
          </div>
          <p class="backup-sec-note">اختر ملف نسخة احتياطية (.json) أو الصق رمز النسخ الاحتياطي (AMLI1:...) لمعاينة البيانات قبل الاستعادة.</p>
          <div class="backup-btn-row">
            <label class="btn tonal sl" for="backupImportFileInput" style="cursor:pointer">
              ${ic("download", "s16")}
              <span>اختيار ملف JSON</span>
            </label>
            <input type="file" id="backupImportFileInput" accept=".json,application/json" hidden>
          </div>
          <textarea class="backup-textarea" id="backupImportCodeInput" placeholder="الصق رمز النسخة الاحتياطية (AMLI1:...) أو محتوى JSON هنا..." aria-label="رمز النسخة الاحتياطية للاستيراد"></textarea>
          <input type="password" class="backup-input" id="backupImportPassphrase" autocomplete="off" placeholder="كلمة مرور فك التشفير (إذا كان الرمز مشفراً)..." hidden>
          <div class="backup-btn-row">
            <button type="button" class="btn btn-primary sl" id="backupPreviewImportBtn">معاينة النسخة الاحتياطية</button>
          </div>
          <div class="backup-error-box" id="backupImportError" role="alert" hidden></div>
        </div>

        <div class="backup-preview-box" id="backupImportPreview" hidden>
          <div class="backup-sec-title">
            <span>معاينة البيانات الجاهزة للاستعادة</span>
            <span class="pop-badge" id="backupPreviewDate"></span>
          </div>
          <div class="backup-preview-grid" id="backupPreviewStats"></div>
          <div class="backup-mode-group" role="radiogroup" aria-label="وضع الاستعادة">
            <label class="backup-mode-opt">
              <input type="radio" name="backupRestoreMode" value="merge" checked>
              <span>دمج مع البيانات الحالية<span class="backup-mode-sub">يحتفظ بسجلاتك ومجموعاتك الحالية ويضيف إليها بيانات النسخة الاحتياطية.</span></span>
            </label>
            <label class="backup-mode-opt">
              <input type="radio" name="backupRestoreMode" value="replace">
              <span>استبدال كامل<span class="backup-mode-sub">يمسح البيانات الحالية ويستبدلها بالكامل بمحتوى النسخة الاحتياطية.</span></span>
            </label>
          </div>
          <button type="button" class="btn btn-primary sl" id="backupConfirmRestoreBtn">تأكيد الاستعادة</button>
        </div>
      </div>
    </div>
  `;

  let activeTab = initialTab;
  let pendingValidated = null;

  const tabExport = $("#backupTabExport");
  const tabImport = $("#backupTabImport");
  const panelExport = $("#backupPanelExport");
  const panelImport = $("#backupPanelImport");

  function switchBackupTab(nextTab, { focusTab = false } = {}) {
    activeTab = nextTab === "import" ? "import" : "export";
    const isExport = activeTab === "export";
    if (tabExport) {
      tabExport.setAttribute("aria-selected", String(isExport));
      tabExport.tabIndex = isExport ? 0 : -1;
    }
    if (tabImport) {
      tabImport.setAttribute("aria-selected", String(!isExport));
      tabImport.tabIndex = !isExport ? 0 : -1;
    }
    if (panelExport) panelExport.hidden = !isExport;
    if (panelImport) panelImport.hidden = isExport;
    if (focusTab) {
      const target = isExport ? tabExport : tabImport;
      if (target) target.focus();
    }
  }

  if (tabExport) tabExport.onclick = () => switchBackupTab("export");
  if (tabImport) tabImport.onclick = () => switchBackupTab("import");
  const tabsBar = $("#backupDlgTabs");
  if (tabsBar) {
    tabsBar.addEventListener("keydown", e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        switchBackupTab(activeTab === "export" ? "import" : "export", { focusTab: true });
      } else if (e.key === "Home") {
        e.preventDefault();
        switchBackupTab("export", { focusTab: true });
      } else if (e.key === "End") {
        e.preventDefault();
        switchBackupTab("import", { focusTab: true });
      }
    });
  }

  const showExportErr = msg => {
    const el = $("#backupExportError");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  };

  const showImportErr = msg => {
    const el = $("#backupImportError");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  };

  if ($("#backupShareBtn")) {
    $("#backupShareBtn").onclick = async () => {
      showExportErr("");
      try {
        const res = await shareOrDownloadBackup(buildBackupEnvelope());
        if (res.method === "share") {
          toast("تمت مشاركة النسخة الاحتياطية");
          announceStatus("تمت مشاركة ملف النسخة الاحتياطية");
        } else if (res.method === "download") {
          toast("تم تنزيل ملف النسخة الاحتياطية");
          announceStatus("تم تنزيل ملف النسخة الاحتياطية");
        }
      } catch (err) {
        showExportErr(err && err.message ? err.message : "تعذرت مشاركة النسخة الاحتياطية.");
      }
    };
  }

  if ($("#backupDownloadBtn")) {
    $("#backupDownloadBtn").onclick = () => {
      showExportErr("");
      try {
        downloadBackupBlob(buildBackupEnvelope());
        toast("تم تنزيل ملف النسخة الاحتياطية");
        announceStatus("تم تنزيل ملف النسخة الاحتياطية");
      } catch (err) {
        showExportErr(err && err.message ? err.message : "تعذر تنزيل ملف النسخة الاحتياطية.");
      }
    };
  }

  if ($("#backupGenerateCodeBtn")) {
    $("#backupGenerateCodeBtn").onclick = async () => {
      showExportErr("");
      const pwdInput = $("#backupExportPassphrase");
      const passphrase = pwdInput ? pwdInput.value : "";
      try {
        const res = await encodePortableBackupCode(buildBackupEnvelope(), passphrase);
        const wrap = $("#backupCodeWrap");
        const out = $("#backupCodeOutput");
        const meta = $("#backupCodeMeta");
        const warn = $("#backupCodeSizeWarn");
        const copyBtn = $("#backupCopyCodeBtn");
        if (out) out.value = res.code;
        if (wrap) wrap.hidden = false;
        if (copyBtn) copyBtn.hidden = false;
        if (warn) warn.hidden = !res.exceedsLimit;
        if (meta) {
          const kb = (res.byteLength / 1024).toFixed(1);
          const flags = [
            res.compressed ? "مضغوط" : "غير مضغوط",
            res.encrypted ? "مشفر" : "غير مشفر"
          ].join(" • ");
          meta.textContent = `الحجم: ${kb} كيلوبايت (${flags})`;
        }
        announceStatus("تم إنشاء رمز النسخ الاحتياطي");
      } catch (err) {
        showExportErr(err && err.message ? err.message : "تعذر إنشاء رمز النسخ الاحتياطي.");
      }
    };
  }

  if ($("#backupCopyCodeBtn")) {
    $("#backupCopyCodeBtn").onclick = async () => {
      const out = $("#backupCodeOutput");
      const code = out ? out.value : "";
      if (!code) return;
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(code);
        } else if (typeof copyTextFallback === "function") {
          copyTextFallback(code);
        }
        toast("تم نسخ رمز النسخة الاحتياطية");
        announceStatus("تم نسخ رمز النسخة الاحتياطية إلى الحافظة");
      } catch {
        if (typeof copyTextFallback === "function") {
          copyTextFallback(code);
          toast("تم نسخ رمز النسخة الاحتياطية");
        }
      }
    };
  }

  function syncLinkedFileUI(handle) {
    if (!hasFileHandleSync) return;
    const statusWrap = $("#backupLinkedFileStatus");
    const nameEl = $("#backupLinkedFileName");
    const updateBtn = $("#backupUpdateLinkedBtn");
    const unlinkBtn = $("#backupUnlinkFileBtn");
    const hasHandle = Boolean(handle);
    if (statusWrap) statusWrap.hidden = !hasHandle;
    if (updateBtn) updateBtn.hidden = !hasHandle;
    if (unlinkBtn) unlinkBtn.hidden = !hasHandle;
    if (hasHandle && nameEl) {
      const ts = state.linkedBackupUpdatedAt ? ` • آخر تحديث: ${formatBackupTimestamp(state.linkedBackupUpdatedAt)}` : "";
      nameEl.textContent = `${handle.name || "amli-backup.json"}${ts}`;
    }
  }

  if (hasFileHandleSync) {
    readStoredBackupHandle().then(h => {
      if (state.backupDialogOpen) syncLinkedFileUI(h);
    });
    if ($("#backupLinkFileBtn")) {
      $("#backupLinkFileBtn").onclick = async () => {
        showExportErr("");
        try {
          const info = await linkBackupFile();
          syncLinkedFileUI(state.linkedBackupHandle);
          toast(`تم ربط وحفظ الملف: ${info.name}`);
          announceStatus("تم ربط ملف النسخ الاحتياطي وحفظه");
        } catch (err) {
          if (err && err.name === "AbortError") return;
          showExportErr(err && err.message ? err.message : "تعذر ربط ملف النسخ الاحتياطي.");
        }
      };
    }
    if ($("#backupUpdateLinkedBtn")) {
      $("#backupUpdateLinkedBtn").onclick = async () => {
        showExportErr("");
        try {
          const info = await updateLinkedBackupFile();
          syncLinkedFileUI(state.linkedBackupHandle);
          toast(`تم تحديث الملف المرتبط: ${info.name}`);
          announceStatus("تم تحديث ملف النسخ الاحتياطي المرتبط");
        } catch (err) {
          if (err && err.name === "AbortError") return;
          showExportErr(err && err.message ? err.message : "تعذر تحديث الملف المرتبط.");
        }
      };
    }
    if ($("#backupUnlinkFileBtn")) {
      $("#backupUnlinkFileBtn").onclick = async () => {
        await clearStoredBackupHandle();
        syncLinkedFileUI(null);
        toast("تم إلغاء ربط الملف");
      };
    }
  }

  const codeInput = $("#backupImportCodeInput");
  const pwdInputImport = $("#backupImportPassphrase");
  const fileInput = $("#backupImportFileInput");
  const previewBox = $("#backupImportPreview");

  function syncImportPassphraseVisibility() {
    if (!codeInput || !pwdInputImport) return;
    const compact = codeInput.value.replace(/\s+/g, "");
    const isEnc = compact.startsWith(BACKUP_PREFIX_ENC);
    pwdInputImport.hidden = !isEnc;
  }

  if (codeInput) {
    codeInput.oninput = () => {
      syncImportPassphraseVisibility();
      pendingValidated = null;
      if (previewBox) previewBox.hidden = true;
      showImportErr("");
    };
  }

  if (fileInput) {
    fileInput.onchange = async e => {
      const file = e.target && e.target.files && e.target.files[0];
      if (!file) return;
      showImportErr("");
      try {
        const text = await file.text();
        if (codeInput) codeInput.value = text;
        syncImportPassphraseVisibility();
        await runImportPreview();
      } catch {
        showImportErr("تعذرت قراءة الملف المختار. لم يتم تعديل بياناتك.");
      } finally {
        fileInput.value = "";
      }
    };
  }

  async function runImportPreview() {
    showImportErr("");
    pendingValidated = null;
    if (previewBox) previewBox.hidden = true;
    const raw = codeInput ? codeInput.value : "";
    const pwd = pwdInputImport && !pwdInputImport.hidden ? pwdInputImport.value : "";
    try {
      const decoded = await decodePortableBackupCode(raw, pwd);
      if (decoded.needsPassphrase) {
        if (pwdInputImport) {
          pwdInputImport.hidden = false;
          pwdInputImport.focus();
        }
        showImportErr("هذا الرمز مشفر؛ أدخل كلمة المرور ثم اضغط معاينة النسخة الاحتياطية.");
        return;
      }
      const validated = validateAndNormalizeBackupEnvelope(decoded.envelope);
      pendingValidated = validated;
      const statsEl = $("#backupPreviewStats");
      const dateEl = $("#backupPreviewDate");
      if (dateEl) dateEl.textContent = formatBackupTimestamp(validated.exportedAt);
      if (statsEl) {
        const c = validated.counts;
        statsEl.innerHTML = `
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.worshipDays}</span><span class="backup-preview-lbl">أيام سجل المتابعة</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.bookmarksCount}</span><span class="backup-preview-lbl">الأعمال المحفوظة</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.collectionsCount}</span><span class="backup-preview-lbl">المجموعات</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.settingsCount}</span><span class="backup-preview-lbl">الإعدادات والتفضيلات</span></div>
        `;
      }
      if (previewBox) previewBox.hidden = false;
      announceStatus("تمت معاينة النسخة الاحتياطية بنجاح");
    } catch (err) {
      showImportErr(err && err.message ? err.message : "تعذرت قراءة النسخة الاحتياطية. لم يتم تعديل بياناتك.");
    }
  }

  if ($("#backupPreviewImportBtn")) {
    $("#backupPreviewImportBtn").onclick = () => runImportPreview();
  }

  if ($("#backupConfirmRestoreBtn")) {
    $("#backupConfirmRestoreBtn").onclick = () => {
      if (!pendingValidated) return;
      showImportErr("");
      const modeInput = document.querySelector('input[name="backupRestoreMode"]:checked');
      const mode = modeInput ? modeInput.value : "merge";
      try {
        applyBackupRestore(pendingValidated, mode);
        rehydrateAppStateAfterImport();
        closeModal();
        toast(mode === "replace" ? "تمت استعادة النسخة الاحتياطية (استبدال كامل)" : "تم دمج النسخة الاحتياطية بنجاح");
        announceStatus("تمت استعادة النسخة الاحتياطية وتحديث البيانات");
      } catch (err) {
        showImportErr(err && err.message ? err.message : "تعذر تطبيق الاستعادة.");
      }
    };
  }

  showModal(triggerEl);
}
/* End Portable Backup & Restore Engine */

/* Versioned Local JSON Backup & Restore Dialog */
var BACKUP_SCHEMA_VERSION = 1;
const BACKUP_APP_ID = "amli";
const BACKUP_MAX_FILE_BYTES = 2 * 1024 * 1024;
const BACKUP_JSON_OBJECT_KEYS = Object.freeze([
  PROGRESS_KEY,
  DAILY_LOG_KEY,
  WORSHIP_HISTORY_KEY,
  TASBIH_STATE_KEY,
  READER_PREFS_KEY,
  READING_PROGRESS_KEY,
  ALERT_PREFS_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  CALC_SETTINGS_KEY
]);
const BACKUP_JSON_ARRAY_KEYS = Object.freeze([
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  RECENT_READS_KEY
]);
const BACKUP_STRING_KEYS = Object.freeze([
  HIJRI_OFFSET_KEY,
  READER_FONT_SIZE_KEY,
  "mafatih_theme",
  "mafatih_contrast",
  "mafatih_shuruq",
  "mafatih_asr_fadila",
  "mafatih_isha_opt"
]);
const BACKUP_USER_DATA_KEYS = Object.freeze([
  ...BACKUP_JSON_OBJECT_KEYS,
  ...BACKUP_JSON_ARRAY_KEYS,
  ...BACKUP_STRING_KEYS
]);
const BACKUP_USER_DATA_KEY_SET = new Set(BACKUP_USER_DATA_KEYS);
const BACKUP_JSON_OBJECT_KEY_SET = new Set(BACKUP_JSON_OBJECT_KEYS);
const BACKUP_JSON_ARRAY_KEY_SET = new Set(BACKUP_JSON_ARRAY_KEYS);
const BACKUP_EXCLUDED_KEYS = Object.freeze([
  FIRED_ALERTS_KEY,
  GEOCODE_CACHE_KEY,
  MAFATIH_MANIFEST_HASHES_KEY,
  LEGACY_COMPLETIONS_KEY,
  LEGACY_HIJRI_OVERRIDE_KEY,
  "mafatih_coords",
  "mafatih_coords_source"
]);

const BACKUP_KEY_LABELS_AR = Object.freeze({
  [PROGRESS_KEY]: "سجل إتمام الأعمال",
  [DAILY_LOG_KEY]: "سجل الصلوات اليومي",
  [WORSHIP_HISTORY_KEY]: "سجل متابعة العبادات",
  [TASBIH_STATE_KEY]: "حالة المسبحة",
  [HIJRI_OFFSET_KEY]: "تعديل التاريخ الهجري",
  [READER_FONT_SIZE_KEY]: "حجم خط القراءة",
  [READER_PREFS_KEY]: "تفضيلات القراءة",
  [BOOKMARKS_KEY]: "المفضلة",
  [COLLECTIONS_KEY]: "المجموعات",
  [READING_PROGRESS_KEY]: "تقدم القراءة",
  [RECENT_READS_KEY]: "المقروء مؤخراً",
  [ALERT_PREFS_KEY]: "إعدادات التنبيهات",
  [LOCATION_STORAGE_KEY]: "الموقع الجغرافي",
  [LOCATION_SETTINGS_KEY]: "إعدادات الموقع والحساب",
  [CALC_SETTINGS_KEY]: "إعدادات حساب المواقيت",
  mafatih_theme: "المظهر",
  mafatih_contrast: "التباين العالي",
  mafatih_shuruq: "خيار عرض الشروق",
  mafatih_asr_fadila: "خيار فضيلة العصر",
  mafatih_isha_opt: "خيار وقت العشاء"
});

function isPlainObject(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function buildBackupFilename(now = new Date()) {
  const d = (now && typeof now.getFullYear === "function" && !Number.isNaN(now.getTime())) ? now : new Date();
  const y = String(d.getFullYear());
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `amli-backup-${y}-${m}-${day}.json`;
}

function readStoredBackupValue(key) {
  if (typeof localStorage === "undefined") return { present: false, value: null };
  let raw = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { present: false, value: null };
  }
  if (raw === null) return { present: false, value: null };
  if (BACKUP_JSON_OBJECT_KEY_SET.has(key) || BACKUP_JSON_ARRAY_KEY_SET.has(key)) {
    try {
      const parsed = JSON.parse(raw);
      if (BACKUP_JSON_OBJECT_KEY_SET.has(key) && isPlainObject(parsed)) {
        return { present: true, value: parsed };
      }
      if (BACKUP_JSON_ARRAY_KEY_SET.has(key) && Array.isArray(parsed)) {
        return { present: true, value: parsed };
      }
    } catch {}
    return { present: false, value: null };
  }
  return { present: true, value: String(raw) };
}

function buildBackupPayload(now = new Date()) {
  const d = (now && typeof now.getTime === "function" && !Number.isNaN(now.getTime())) ? now : new Date();
  const keys = {};
  for (const key of BACKUP_USER_DATA_KEYS) {
    const rec = readStoredBackupValue(key);
    if (rec.present) {
      keys[key] = rec.value;
    }
  }
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_ID,
    exportedAt: d.toISOString(),
    keys
  };
}

function normalizeRecentReadsList(raw, maxItems = RECENT_READS_MAX_ITEMS) {
  if (!Array.isArray(raw)) return [];
  const byId = new Map();
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const id = Number(entry.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const updatedAt = Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : 0;
    const prev = byId.get(id);
    if (!prev || updatedAt > prev.updatedAt) {
      byId.set(id, { id, updatedAt });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, maxItems);
}

function enforceMaxDateKeys(map, maxDays) {
  if (!isPlainObject(map)) return {};
  const sortedKeys = Object.keys(map).sort();
  const kept = sortedKeys.length > maxDays ? sortedKeys.slice(-maxDays) : sortedKeys;
  const out = {};
  for (const k of kept) out[k] = map[k];
  return out;
}

function normalizeValidatedBackupKey(key, value, now = new Date()) {
  const label = BACKUP_KEY_LABELS_AR[key] || key;
  if (key === PROGRESS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const pruned = typeof pruneProgressStore === "function" ? pruneProgressStore(value) : value;
    return { ok: true, value: enforceMaxDateKeys(pruned, PROGRESS_MAX_DAYS) };
  }
  if (key === DAILY_LOG_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const migrated = typeof migrateLegacyDailyLogKeys === "function" ? migrateLegacyDailyLogKeys(value) : value;
    const pruned = typeof pruneDailyLog === "function" ? pruneDailyLog(migrated, now) : migrated;
    return { ok: true, value: enforceMaxDateKeys(pruned, DAILY_LOG_MAX_DAYS) };
  }
  if (key === WORSHIP_HISTORY_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const migrated = typeof migrateLegacyWorshipHistoryKeys === "function" ? migrateLegacyWorshipHistoryKeys(value) : value;
    const pruned = typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(migrated, now) : migrated;
    return { ok: true, value: enforceMaxDateKeys(pruned, WORSHIP_HISTORY_MAX_DAYS) };
  }
  if (key === TASBIH_STATE_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeTasbihState === "function" ? normalizeTasbihState(value) : value;
    return { ok: true, value: norm };
  }
  if (key === READER_PREFS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    if (value.fontSize !== undefined && !Number.isFinite(Number(value.fontSize))) {
      return { ok: false, error: `حجم الخط غير صالح في حقل ${label}.` };
    }
    if (value.lineHeight !== undefined && !Number.isFinite(Number(value.lineHeight))) {
      return { ok: false, error: `تباعد الأسطر غير صالح في حقل ${label}.` };
    }
    if (value.sepia !== undefined && typeof value.sepia !== "boolean") {
      return { ok: false, error: `قيمة خلفية القراءة غير صالحة في حقل ${label}.` };
    }
    const out = {};
    if (value.fontSize !== undefined) out.fontSize = clampReaderFontSize(value.fontSize);
    if (value.lineHeight !== undefined) out.lineHeight = normalizeReaderLineHeight(value.lineHeight);
    if (value.sepia !== undefined) out.sepia = value.sepia;
    return { ok: true, value: out };
  }
  if (key === BOOKMARKS_KEY) {
    if (!Array.isArray(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeBookmarksList === "function" ? normalizeBookmarksList(value) : value;
    return { ok: true, value: norm };
  }
  if (key === COLLECTIONS_KEY) {
    if (!Array.isArray(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeCollectionsStore === "function" ? normalizeCollectionsStore(value, []) : value;
    return { ok: true, value: norm };
  }
  if (key === READING_PROGRESS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const pruned = typeof pruneReadingProgressMap === "function"
      ? pruneReadingProgressMap(value, READING_PROGRESS_MAX_ITEMS)
      : value;
    return { ok: true, value: pruned };
  }
  if (key === RECENT_READS_KEY) {
    if (!Array.isArray(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    return { ok: true, value: normalizeRecentReadsList(value, RECENT_READS_MAX_ITEMS) };
  }
  if (key === ALERT_PREFS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeAlertPrefs === "function" ? normalizeAlertPrefs(value) : value;
    return { ok: true, value: norm };
  }
  if (key === LOCATION_STORAGE_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const rec = typeof parseSavedLocationRecord === "function" ? parseSavedLocationRecord(value, value.source) : null;
    if (!rec) return { ok: false, error: `إحداثيات الموقع غير صالحة في حقل ${label}.` };
    return {
      ok: true,
      value: {
        lat: rec.lat,
        lng: rec.lng,
        cityAr: rec.cityAr,
        countryAr: rec.countryAr,
        tz: rec.tz,
        source: rec.source
      }
    };
  }
  if (key === LOCATION_SETTINGS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    if (value.onlineGeocodingEnabled !== undefined && typeof value.onlineGeocodingEnabled !== "boolean") {
      return { ok: false, error: `قيمة البحث الجغرافي غير صالحة في حقل ${label}.` };
    }
    return { ok: true, value: { ...value } };
  }
  if (key === CALC_SETTINGS_KEY) {
    if (!isPlainObject(value)) return { ok: false, error: `قيمة غير صالحة في حقل ${label}.` };
    const norm = typeof normalizeCalcSettings === "function" ? normalizeCalcSettings(value) : value;
    return { ok: true, value: norm };
  }
  if (key === HIJRI_OFFSET_KEY) {
    const num = typeof value === "number" ? value : (typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : NaN);
    if (!Number.isInteger(num) || num < HIJRI_OFFSET_MIN || num > HIJRI_OFFSET_MAX) {
      return { ok: false, error: `قيمة ${label} يجب أن تكون عدداً صحيحاً بين ${HIJRI_OFFSET_MIN} و ${HIJRI_OFFSET_MAX}.` };
    }
    return { ok: true, value: String(num) };
  }
  if (key === READER_FONT_SIZE_KEY) {
    const num = typeof value === "number" ? value : (typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : NaN);
    if (!Number.isFinite(num) || num < READER_FONT_MIN || num > READER_FONT_MAX) {
      return { ok: false, error: `قيمة ${label} غير صالحة.` };
    }
    return { ok: true, value: String(Math.round(num)) };
  }
  if (key === "mafatih_theme") {
    if (value !== "light" && value !== "dark") {
      return { ok: false, error: `قيمة ${label} يجب أن تكون light أو dark.` };
    }
    return { ok: true, value };
  }
  if (key === "mafatih_contrast") {
    if (value !== "high" && value !== "normal") {
      return { ok: false, error: `قيمة ${label} غير صالحة.` };
    }
    return { ok: true, value };
  }
  if (key === "mafatih_shuruq" || key === "mafatih_asr_fadila" || key === "mafatih_isha_opt") {
    if (value !== "0" && value !== "1") {
      return { ok: false, error: `قيمة ${label} غير صالحة.` };
    }
    return { ok: true, value };
  }
  return { ok: false, error: `حقل غير معروف: ${key}` };
}

function summarizeBackupKeys(keys) {
  const src = isPlainObject(keys) ? keys : {};
  const worshipDays = isPlainObject(src[WORSHIP_HISTORY_KEY]) ? Object.keys(src[WORSHIP_HISTORY_KEY]).length : 0;
  const progressDays = isPlainObject(src[PROGRESS_KEY]) ? Object.keys(src[PROGRESS_KEY]).length : 0;
  let collectionsCount = 0;
  let favItemsCount = 0;
  if (Array.isArray(src[COLLECTIONS_KEY])) {
    collectionsCount = src[COLLECTIONS_KEY].length;
    const fav = src[COLLECTIONS_KEY].find(c => c && c.id === DEFAULT_COLLECTION_ID);
    if (fav && Array.isArray(fav.items)) favItemsCount = fav.items.length;
  }
  const bookmarksCount = Array.isArray(src[BOOKMARKS_KEY])
    ? Math.max(src[BOOKMARKS_KEY].length, favItemsCount)
    : favItemsCount;
  const recentReadsCount = Array.isArray(src[RECENT_READS_KEY]) ? src[RECENT_READS_KEY].length : 0;
  const readingProgressCount = isPlainObject(src[READING_PROGRESS_KEY]) ? Object.keys(src[READING_PROGRESS_KEY]).length : 0;
  const settingKeys = [
    HIJRI_OFFSET_KEY,
    READER_FONT_SIZE_KEY,
    READER_PREFS_KEY,
    ALERT_PREFS_KEY,
    LOCATION_STORAGE_KEY,
    LOCATION_SETTINGS_KEY,
    CALC_SETTINGS_KEY,
    TASBIH_STATE_KEY,
    "mafatih_theme",
    "mafatih_contrast",
    "mafatih_shuruq",
    "mafatih_asr_fadila",
    "mafatih_isha_opt"
  ];
  const settingsCount = settingKeys.filter(k => Object.prototype.hasOwnProperty.call(src, k)).length;
  return {
    worshipDays,
    progressDays,
    bookmarksCount,
    collectionsCount,
    recentReadsCount,
    readingProgressCount,
    settingsCount,
    totalKeys: Object.keys(src).length
  };
}

function validateBackupPayload(rawInput, now = new Date()) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    const byteLen = typeof Blob !== "undefined" ? new Blob([rawInput]).size : rawInput.length;
    if (byteLen > BACKUP_MAX_FILE_BYTES) {
      return { ok: false, error: "حجم الملف يتجاوز الحد الأقصى المسموح به (2 ميجابايت)." };
    }
    if (!rawInput.trim()) {
      return { ok: false, error: "ملف النسخة الاحتياطية فارغ." };
    }
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      return { ok: false, error: "تعذر قراءة الملف: صيغة JSON غير صالحة أو تالفة." };
    }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: "بنية ملف النسخة الاحتياطية غير صالحة." };
  }
  if (parsed.app !== BACKUP_APP_ID) {
    return { ok: false, error: "هذا الملف لا يخص تطبيق مفاتيح الجنان (amli)." };
  }
  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `إصدار النسخة الاحتياطية (${String(parsed.schemaVersion ?? "غير محدد")}) غير مدعوم في هذا الإصدار.`
    };
  }
  if (!isPlainObject(parsed.keys)) {
    return { ok: false, error: "حقل البيانات (keys) مفقود أو غير صالح في الملف." };
  }

  const validatedKeys = {};
  const ignoredKeys = [];
  for (const [k, v] of Object.entries(parsed.keys)) {
    if (!BACKUP_USER_DATA_KEY_SET.has(k)) {
      ignoredKeys.push(k);
      continue;
    }
    const res = normalizeValidatedBackupKey(k, v, now);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    validatedKeys[k] = res.value;
  }

  return {
    ok: true,
    schemaVersion: parsed.schemaVersion,
    app: parsed.app,
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : "",
    keys: validatedKeys,
    ignoredKeys,
    summary: summarizeBackupKeys(validatedKeys)
  };
}

function mergeProgressMaps(existing, incoming) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [dateKey, dayObj] of Object.entries(src)) {
      if (!isPlainObject(dayObj)) continue;
      if (!merged[dateKey]) merged[dateKey] = {};
      for (const [itemId, rec] of Object.entries(dayObj)) {
        const prev = merged[dateKey][itemId];
        const nextRec = typeof mergeStationRecord === "function" ? mergeStationRecord(prev, rec) : rec;
        if (nextRec) merged[dateKey][itemId] = nextRec;
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  const pruned = typeof pruneProgressStore === "function" ? pruneProgressStore(merged) : merged;
  return enforceMaxDateKeys(pruned, PROGRESS_MAX_DAYS);
}

function mergeDailyLogMaps(existing, incoming, now = new Date()) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [dateKey, dayObj] of Object.entries(src)) {
      if (!isPlainObject(dayObj)) continue;
      if (!merged[dateKey]) merged[dateKey] = {};
      for (const [stId, rec] of Object.entries(dayObj)) {
        const prev = merged[dateKey][stId];
        const nextRec = typeof mergeStationRecord === "function" ? mergeStationRecord(prev, rec) : rec;
        if (nextRec) merged[dateKey][stId] = nextRec;
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  const pruned = typeof pruneDailyLog === "function" ? pruneDailyLog(merged, now) : merged;
  return enforceMaxDateKeys(pruned, DAILY_LOG_MAX_DAYS);
}

function mergeWorshipHistoryMaps(existing, incoming, now = new Date()) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [dateKey, entry] of Object.entries(src)) {
      const norm = typeof normalizeWorshipDayEntry === "function" ? normalizeWorshipDayEntry(entry) : entry;
      if (!norm) continue;
      if (!merged[dateKey]) {
        merged[dateKey] = {
          stations: { ...norm.stations },
          dhikrTotal: Number(norm.dhikrTotal) || 0,
          tasbihSessions: Number(norm.tasbihSessions) || 0
        };
      } else {
        const cur = merged[dateKey];
        for (const [stId, rec] of Object.entries(norm.stations || {})) {
          const nextRec = typeof mergeStationRecord === "function" ? mergeStationRecord(cur.stations[stId], rec) : rec;
          if (nextRec) cur.stations[stId] = nextRec;
        }
        cur.dhikrTotal = Math.max(Number(cur.dhikrTotal) || 0, Number(norm.dhikrTotal) || 0);
        cur.tasbihSessions = Math.max(Number(cur.tasbihSessions) || 0, Number(norm.tasbihSessions) || 0);
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  const pruned = typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(merged, now) : merged;
  return enforceMaxDateKeys(pruned, WORSHIP_HISTORY_MAX_DAYS);
}

function mergeBackupCollectionsLists(existing, incoming) {
  const existingNorm = typeof normalizeCollectionsStore === "function" ? normalizeCollectionsStore(existing, []) : (Array.isArray(existing) ? existing : []);
  const incomingNorm = typeof normalizeCollectionsStore === "function" ? normalizeCollectionsStore(incoming, []) : (Array.isArray(incoming) ? incoming : []);
  const byId = new Map();
  const order = [];
  for (const col of existingNorm) {
    byId.set(col.id, { ...col, items: Array.isArray(col.items) ? col.items.slice() : [] });
    order.push(col.id);
  }
  for (const col of incomingNorm) {
    if (byId.has(col.id)) {
      const cur = byId.get(col.id);
      cur.items = typeof normalizeBookmarksList === "function"
        ? normalizeBookmarksList([...cur.items, ...(col.items || [])])
        : Array.from(new Set([...cur.items, ...(col.items || [])]));
    } else {
      byId.set(col.id, { ...col, items: Array.isArray(col.items) ? col.items.slice() : [] });
      order.push(col.id);
    }
  }
  return typeof normalizeCollectionsStore === "function"
    ? normalizeCollectionsStore(order.map(id => byId.get(id)), [])
    : order.map(id => byId.get(id));
}

function mergeBackupReadingProgressMaps(existing, incoming) {
  const merged = {};
  const addFrom = src => {
    if (!isPlainObject(src)) return;
    for (const [k, v] of Object.entries(src)) {
      if (!isPlainObject(v)) continue;
      const prev = merged[k];
      const nextTs = Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
      const prevTs = prev && Number.isFinite(Number(prev.updatedAt)) ? Number(prev.updatedAt) : -1;
      if (!prev || nextTs >= prevTs) {
        merged[k] = { ratio: v.ratio, updatedAt: nextTs };
      }
    }
  };
  addFrom(existing);
  addFrom(incoming);
  return typeof pruneReadingProgressMap === "function"
    ? pruneReadingProgressMap(merged, READING_PROGRESS_MAX_ITEMS)
    : merged;
}

function writeStorageKey(key, value) {
  if (typeof localStorage === "undefined") return;
  if (BACKUP_JSON_OBJECT_KEY_SET.has(key) || BACKUP_JSON_ARRAY_KEY_SET.has(key)) {
    localStorage.setItem(key, JSON.stringify(value));
  } else {
    localStorage.setItem(key, String(value));
  }
}

function rehydrateStateFromStorage(now = new Date()) {
  if (typeof applyTheme === "function") {
    applyTheme(localStorage.getItem("mafatih_theme") || "light");
  }
  if (typeof applyContrast === "function") {
    applyContrast(localStorage.getItem("mafatih_contrast"), false);
  }
  if (typeof readSavedLocation === "function") {
    const savedLoc = readSavedLocation();
    state.location = {
      lat: savedLoc.lat,
      lng: savedLoc.lng,
      cityAr: savedLoc.cityAr,
      countryAr: savedLoc.countryAr,
      tz: savedLoc.tz || "",
      source: savedLoc.source
    };
    state.coords = { lat: savedLoc.lat, lng: savedLoc.lng };
    state.coordsSource = savedLoc.source;
    state.locationNeedsMigration = Boolean(savedLoc.needsMigration);
  }
  if (typeof readOnlineGeocodingEnabled === "function") {
    state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
  }
  if (typeof readCalcSettings === "function") {
    state.calcSettings = readCalcSettings();
  }
  if (Array.isArray(WORSHIP_TOGGLES)) {
    WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
      const on = localStorage.getItem(storageKey) === "1";
      state[stateKey] = on;
      const el = $(selector);
      if (el) el.checked = on;
    });
  }
  if (typeof loadAlertPrefs === "function") {
    state.alertPrefs = loadAlertPrefs();
  }
  if (typeof syncAlertPrefsUI === "function") {
    syncAlertPrefsUI();
  }
  if (typeof loadReaderPrefs === "function") {
    loadReaderPrefs();
  }
  if (typeof loadHijriDate === "function") {
    loadHijriDate(now);
  }
  if (typeof loadProgressStore === "function") {
    loadProgressStore();
  }
  if (typeof loadDailyLog === "function") {
    loadDailyLog(now);
  }
  if (typeof loadWorshipHistory === "function") {
    loadWorshipHistory(now);
  }
  if (typeof loadTasbihState === "function") {
    loadTasbihState();
  }
  if (typeof invalidateWorshipCache === "function") {
    invalidateWorshipCache();
  }
  if (typeof dayMatchCache !== "undefined" && dayMatchCache && typeof dayMatchCache.clear === "function") {
    dayMatchCache.clear();
  }
  if (typeof syncHijriDisplay === "function") {
    syncHijriDisplay();
  }
  if (typeof syncLocationUI === "function") {
    syncLocationUI();
  }
  if (typeof syncCalcMethodSummary === "function") {
    syncCalcMethodSummary();
  }
  if (typeof renderWorshipTimes === "function") {
    renderWorshipTimes();
  }
  if (typeof syncProgressViews === "function" && state.hijri && typeof getHijriDateKey === "function") {
    syncProgressViews(getHijriDateKey(state.hijri));
  }
  if (state.activeTab === "calendar" || state.renderedTabs.calendar) {
    if (typeof renderCalendar === "function") renderCalendar();
    if (typeof renderDayOccasions === "function") renderDayOccasions();
  } else {
    state.dirtyTabs.calendar = true;
  }
  if (state.activeTab === "other" || state.renderedTabs.other) {
    if (typeof renderOtherCategories === "function") renderOtherCategories();
    if (typeof renderOtherDeeds === "function") renderOtherDeeds();
  } else {
    state.dirtyTabs.other = true;
  }
  if (state.activeTab === "library" || state.renderedTabs.library) {
    if (typeof renderLibraryTab === "function") renderLibraryTab();
  } else {
    state.dirtyTabs.library = true;
  }
  if (state.activeTab === "tracker" || state.renderedTabs.tracker) {
    if (typeof renderTrackerTab === "function") renderTrackerTab();
  } else {
    state.dirtyTabs.tracker = true;
  }
  if (state.activeReader && state.activeReader.item && typeof syncReaderSaveButton === "function") {
    syncReaderSaveButton(state.activeReader.item);
  }
}

function applyBackupImport(validatedKeys, { mode = "merge", now = new Date(), rehydrate = true } = {}) {
  if (!isPlainObject(validatedKeys)) {
    return { ok: false, error: "بيانات الاستيراد غير صالحة." };
  }
  const importMode = mode === "replace" ? "replace" : "merge";
  const appliedKeys = [];

  if (importMode === "replace") {
    for (const key of BACKUP_USER_DATA_KEYS) {
      if (Object.prototype.hasOwnProperty.call(validatedKeys, key)) {
        writeStorageKey(key, validatedKeys[key]);
        appliedKeys.push(key);
      } else if (typeof localStorage !== "undefined") {
        localStorage.removeItem(key);
      }
    }
  } else {
    for (const key of BACKUP_USER_DATA_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(validatedKeys, key)) continue;
      const incoming = validatedKeys[key];
      const existingRec = readStoredBackupValue(key);
      const existing = existingRec.present ? existingRec.value : null;

      if (key === PROGRESS_KEY) {
        writeStorageKey(key, mergeProgressMaps(existing, incoming));
      } else if (key === DAILY_LOG_KEY) {
        writeStorageKey(key, mergeDailyLogMaps(existing, incoming, now));
      } else if (key === WORSHIP_HISTORY_KEY) {
        writeStorageKey(key, mergeWorshipHistoryMaps(existing, incoming, now));
      } else if (key === BOOKMARKS_KEY) {
        const mergedBm = typeof normalizeBookmarksList === "function"
          ? normalizeBookmarksList([...(Array.isArray(existing) ? existing : []), ...incoming])
          : Array.from(new Set([...(Array.isArray(existing) ? existing : []), ...incoming]));
        writeStorageKey(key, mergedBm);
      } else if (key === COLLECTIONS_KEY) {
        writeStorageKey(key, mergeBackupCollectionsLists(existing, incoming));
      } else if (key === READING_PROGRESS_KEY) {
        writeStorageKey(key, mergeBackupReadingProgressMaps(existing, incoming));
      } else if (key === RECENT_READS_KEY) {
        const combined = [...(Array.isArray(existing) ? existing : []), ...incoming];
        writeStorageKey(key, normalizeRecentReadsList(combined, RECENT_READS_MAX_ITEMS));
      } else if (key === READER_PREFS_KEY) {
        const mergedPrefs = isPlainObject(existing) ? { ...existing, ...incoming } : { ...incoming };
        writeStorageKey(key, mergedPrefs);
        if (mergedPrefs.fontSize !== undefined && !Object.prototype.hasOwnProperty.call(validatedKeys, READER_FONT_SIZE_KEY)) {
          writeStorageKey(READER_FONT_SIZE_KEY, String(clampReaderFontSize(mergedPrefs.fontSize)));
        }
      } else if (key === READER_FONT_SIZE_KEY) {
        writeStorageKey(key, incoming);
        if (!Object.prototype.hasOwnProperty.call(validatedKeys, READER_PREFS_KEY)) {
          const prevPrefsRec = readStoredBackupValue(READER_PREFS_KEY);
          if (prevPrefsRec.present && isPlainObject(prevPrefsRec.value)) {
            writeStorageKey(READER_PREFS_KEY, { ...prevPrefsRec.value, fontSize: clampReaderFontSize(incoming) });
          }
        }
      } else if (key === LOCATION_SETTINGS_KEY) {
        const mergedLocSettings = isPlainObject(existing) ? { ...existing, ...incoming } : { ...incoming };
        writeStorageKey(key, mergedLocSettings);
      } else if (key === ALERT_PREFS_KEY) {
        const mergedAlerts = isPlainObject(existing) ? normalizeAlertPrefs({ ...existing, ...incoming }) : incoming;
        writeStorageKey(key, mergedAlerts);
      } else {
        writeStorageKey(key, incoming);
      }
      appliedKeys.push(key);
    }
  }

  if (rehydrate) {
    rehydrateStateFromStorage(now);
  }
  return { ok: true, mode: importMode, appliedKeys };
}

function exportBackupToFile(now = new Date()) {
  const payload = buildBackupPayload(now);
  const filename = buildBackupFilename(now);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch {}
  }, 1000);
  const msg = `تم تصدير النسخة الاحتياطية (${filename})`;
  if (typeof toast === "function") toast(msg);
  if (typeof announceStatus === "function") announceStatus(msg);
  return { ok: true, filename, payload, keyCount: Object.keys(payload.keys).length };
}

function formatBackupExportDate(isoStr) {
  if (!isoStr || typeof isoStr !== "string") return "غير محدد";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  try {
    return new Intl.DateTimeFormat("ar", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(d);
  } catch {
    return isoStr.slice(0, 10);
  }
}

function openBackupDialog({ triggerEl = null } = {}) {
  resetSharedModalState("backupDialogOpen");
  const currentPayload = buildBackupPayload();
  const currentSummary = summarizeBackupKeys(currentPayload.keys);
  let pendingValidation = null;

  $("#dlgTitle").textContent = "النسخ الاحتياطي والاستعادة";
  $("#dlgBody").innerHTML = `
    <div class="backup-shell" id="backupDialogShell" dir="rtl">
      <section class="backup-section" aria-labelledby="backupExportHeading">
        <div class="backup-section-head">
          <h4 class="backup-section-title" id="backupExportHeading">${ic("download", "s18")}<span>تصدير نسخة احتياطية</span></h4>
        </div>
        <p class="backup-section-desc">احفظ سجل الصلوات والسلاسل والمفضلة والمجموعات وإعدادات التطبيق في ملف JSON محلي لاستعادتها على أي جهاز دون حساب.</p>
        <div class="backup-stats-grid" id="backupCurrentStats" aria-label="ملخص البيانات المحفوظة حالياً">
          <div class="backup-stat-card">
            <span class="backup-stat-val" id="backupCurDaysVal">${currentSummary.worshipDays}</span>
            <span class="backup-stat-lbl">أيام المتابعة</span>
          </div>
          <div class="backup-stat-card">
            <span class="backup-stat-val" id="backupCurColsVal">${currentSummary.collectionsCount}</span>
            <span class="backup-stat-lbl">المجموعات</span>
          </div>
          <div class="backup-stat-card">
            <span class="backup-stat-val" id="backupCurBmVal">${currentSummary.bookmarksCount}</span>
            <span class="backup-stat-lbl">المفضلة</span>
          </div>
        </div>
        <button type="button" class="btn btn-primary sl backup-action-btn" id="backupExportBtn">
          ${ic("download", "s18")}
          <span>تصدير نسخة احتياطية (JSON)</span>
        </button>
      </section>

      <section class="backup-section" aria-labelledby="backupImportHeading">
        <div class="backup-section-head">
          <h4 class="backup-section-title" id="backupImportHeading">${ic("upload", "s18")}<span>استعادة من ملف</span></h4>
        </div>
        <p class="backup-section-desc">اختر ملف نسخة احتياطية بصيغة .json (بحد أقصى 2 ميجابايت) لمراجعة محتواه قبل الدمج أو الاستبدال.</p>
        <div class="backup-file-wrap">
          <input type="file" class="backup-file-input" id="backupFileInput" accept=".json,application/json">
          <label class="backup-file-label sl" for="backupFileInput" id="backupFileLabel">
            ${ic("upload", "s18")}
            <span>اختيار ملف نسخة احتياطية (.json)</span>
          </label>
        </div>

        <div class="backup-error-box" id="backupErrorBox" role="alert" hidden>
          ${ic("error", "s18")}
          <span id="backupErrorText"></span>
        </div>

        <div class="backup-summary-card" id="backupImportSummary" hidden>
          <div class="backup-summary-head">
            <span class="backup-summary-title">ملخص النسخة المختارة</span>
            <span class="backup-summary-meta" id="backupImportDate"></span>
          </div>
          <div class="backup-stats-grid" aria-label="إحصائيات ملف النسخة الاحتياطية">
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpDaysVal">0</span>
              <span class="backup-stat-lbl">أيام المتابعة</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpColsVal">0</span>
              <span class="backup-stat-lbl">المجموعات</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpBmVal">0</span>
              <span class="backup-stat-lbl">المفضلة</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpSettingsVal">0</span>
              <span class="backup-stat-lbl">الإعدادات</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpProgressVal">0</span>
              <span class="backup-stat-lbl">سجل الأعمال</span>
            </div>
            <div class="backup-stat-card">
              <span class="backup-stat-val" id="backupImpKeysVal">0</span>
              <span class="backup-stat-lbl">إجمالي الحقول</span>
            </div>
          </div>

          <fieldset class="backup-mode-group">
            <legend class="backup-mode-legend">اختر طريقة الاستعادة:</legend>
            <label class="backup-mode-opt" for="backupModeMerge">
              <input type="radio" name="backupImportMode" id="backupModeMerge" value="merge" checked>
              <span class="backup-mode-text">
                <span class="backup-mode-title">دمج مع البيانات الحالية (موصى به)</span>
                <span class="backup-mode-sub">يحفظ أيام المتابعة الحالية ويضيف السجلات والمجموعات الجديدة دون تكرار.</span>
              </span>
            </label>
            <label class="backup-mode-opt" for="backupModeReplace">
              <input type="radio" name="backupImportMode" id="backupModeReplace" value="replace">
              <span class="backup-mode-text">
                <span class="backup-mode-title">استبدال كامل</span>
                <span class="backup-mode-sub">يستبدل جميع البيانات والإعدادات الحالية بمحتوى ملف النسخة الاحتياطية.</span>
              </span>
            </label>
          </fieldset>

          <div class="backup-actions-row">
            <button type="button" class="btn btn-primary sl" id="backupConfirmImportBtn">تأكيد الاستعادة</button>
            <button type="button" class="btn outlined sl" id="backupCancelImportBtn">إلغاء</button>
          </div>
        </div>
      </section>
    </div>
  `;

  const showError = msg => {
    pendingValidation = null;
    const errBox = $("#backupErrorBox");
    const errTxt = $("#backupErrorText");
    const sumBox = $("#backupImportSummary");
    if (sumBox) sumBox.hidden = true;
    if (errTxt) errTxt.textContent = msg;
    if (errBox) errBox.hidden = false;
    if (typeof announceStatus === "function") announceStatus(msg);
  };

  const clearImportPreview = () => {
    pendingValidation = null;
    const errBox = $("#backupErrorBox");
    const sumBox = $("#backupImportSummary");
    const input = $("#backupFileInput");
    if (errBox) errBox.hidden = true;
    if (sumBox) sumBox.hidden = true;
    if (input) input.value = "";
  };

  if ($("#backupExportBtn")) {
    $("#backupExportBtn").onclick = () => {
      exportBackupToFile();
    };
  }

  if ($("#backupFileInput")) {
    $("#backupFileInput").onchange = e => {
      const file = e.target && e.target.files ? e.target.files[0] : null;
      if (!file) return;
      if (file.size > BACKUP_MAX_FILE_BYTES) {
        showError("حجم الملف يتجاوز الحد الأقصى المسموح به (2 ميجابايت).");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === "string" ? reader.result : "";
        const result = validateBackupPayload(text);
        if (!result.ok) {
          showError(result.error);
          return;
        }
        pendingValidation = result;
        const errBox = $("#backupErrorBox");
        if (errBox) errBox.hidden = true;
        const sum = result.summary;
        if ($("#backupImportDate")) $("#backupImportDate").textContent = `تاريخ التصدير: ${formatBackupExportDate(result.exportedAt)}`;
        if ($("#backupImpDaysVal")) $("#backupImpDaysVal").textContent = String(sum.worshipDays);
        if ($("#backupImpColsVal")) $("#backupImpColsVal").textContent = String(sum.collectionsCount);
        if ($("#backupImpBmVal")) $("#backupImpBmVal").textContent = String(sum.bookmarksCount);
        if ($("#backupImpSettingsVal")) $("#backupImpSettingsVal").textContent = String(sum.settingsCount);
        if ($("#backupImpProgressVal")) $("#backupImpProgressVal").textContent = String(sum.progressDays);
        if ($("#backupImpKeysVal")) $("#backupImpKeysVal").textContent = String(sum.totalKeys);
        const sumBox = $("#backupImportSummary");
        if (sumBox) sumBox.hidden = false;
        if (typeof announceStatus === "function") {
          announceStatus("تم التحقق من ملف النسخة الاحتياطية بنجاح. اختر الدمج أو الاستبدال ثم اضغط تأكيد الاستعادة.");
        }
      };
      reader.onerror = () => {
        showError("تعذر قراءة الملف المختار. يرجى المحاولة مرة أخرى.");
      };
      reader.readAsText(file, "UTF-8");
    };
  }

  if ($("#backupCancelImportBtn")) {
    $("#backupCancelImportBtn").onclick = () => {
      clearImportPreview();
      const label = $("#backupFileLabel");
      if (label) label.focus();
    };
  }

  if ($("#backupConfirmImportBtn")) {
    $("#backupConfirmImportBtn").onclick = () => {
      if (!pendingValidation || !pendingValidation.ok) return;
      const modeInput = document.querySelector('input[name="backupImportMode"]:checked');
      const mode = modeInput && modeInput.value === "replace" ? "replace" : "merge";
      const res = applyBackupImport(pendingValidation.keys, { mode });
      if (!res.ok) {
        showError(res.error || "تعذر إتمام عملية الاستعادة.");
        return;
      }
      closeModal();
      const msg = mode === "replace"
        ? "تم استبدال البيانات واستعادة النسخة الاحتياطية بنجاح"
        : "تم دمج النسخة الاحتياطية مع بياناتك الحالية بنجاح";
      if (typeof toast === "function") toast(msg);
      if (typeof announceStatus === "function") announceStatus(msg);
    };
  }

  showModal(triggerEl);
}

if ($("#backupBtn")) {
  $("#backupBtn").onclick = () => openBackupDialog({ triggerEl: $("#backupBtn") });
}

function init() {
  const page = typeof getCurrentPageId === "function" ? getCurrentPageId() : "times";
  state.activeTab = page;
  state.calcSettings = readCalcSettings();
  loadReaderPrefs();
  loadHijriDate();
  loadWorshipHistory();
  if (typeof loadQadaLedger === "function") loadQadaLedger();
  loadTasbihState();
  state.firedToday = loadFiredAlerts(new Date().toDateString());
  if (typeof loadRecentSearches === "function") state.recentSearches = loadRecentSearches();
  renderWorshipTimes();
  if (page === "calendar") {
    renderCalendar();
    renderDayOccasions();
    state.renderedTabs.calendar = true;
  } else if (page === "other") {
    renderDataPending($("#otherGrid"));
    if (typeof ensureTabRendered === "function") ensureTabRendered("other");
  } else if (page === "library") {
    if (typeof ensureTabRendered === "function") ensureTabRendered("library");
  } else if (page === "tracker") {
    if (typeof ensureTabRendered === "function") ensureTabRendered("tracker");
  } else if (page === "settings") {
    if (typeof ensureTabRendered === "function") ensureTabRendered("settings");
  } else {
    state.renderedTabs.times = true;
  }
  syncLocationUI();
  syncCalcMethodSummary();
  if (typeof syncTasbihFabVisibility === "function") syncTasbihFabVisibility();
  if (!HIJRI_INTL.supported) loadHijriMonthsTable();
  if (state.locationNeedsMigration) ensureCitiesLoaded();
  if (typeof autoDetectLocationByIpIfUnset === "function") autoDetectLocationByIpIfUnset();
  loadCatalogInBackground();
  setInterval(tickWorshipClock, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      tickWorshipClock();
      const rv = $("#readerView");
      if (rv && !rv.hidden && state.readerKeepAwake) {
        acquireReaderWakeLock();
      }
    } else {
      pauseReaderAutoScroll("hidden");
      releaseReaderWakeLock();
    }
  });
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
