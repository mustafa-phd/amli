// Shared state, constants, core DOM/a11y helpers, and hook registries (leaf ES module).
export const coreHooks = Object.create(null);
export const lazyHooks = Object.create(null);
export const sharedRefs = {
  activeCalcHubGuard: null,
  modalRequestToken: 0,
  modalAbortController: null,
};
const renderTasbihUI = (...args) => lazyHooks.renderTasbihUI?.(...args);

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
const GREGORIAN_MONTHS_AR = Object.freeze([
  "كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران",
  "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"
]);

function resolveGregorianParts(dateOrCivil, { utc = false } = {}) {
  if (!dateOrCivil) return null;
  if (dateOrCivil instanceof Date) {
    if (Number.isNaN(dateOrCivil.getTime())) return null;
    return utc
      ? {
          year: dateOrCivil.getUTCFullYear(),
          month: dateOrCivil.getUTCMonth() + 1,
          day: dateOrCivil.getUTCDate(),
          dow: dateOrCivil.getUTCDay()
        }
      : {
          year: dateOrCivil.getFullYear(),
          month: dateOrCivil.getMonth() + 1,
          day: dateOrCivil.getDate(),
          dow: dateOrCivil.getDay()
        };
  }
  if (typeof dateOrCivil === "object") {
    const year = Number(dateOrCivil.year);
    const month = Number(dateOrCivil.month);
    const day = Number(dateOrCivil.day);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
    const dow = Number.isInteger(dateOrCivil.dow) ? dateOrCivil.dow : null;
    return { year, month, day, dow };
  }
  return null;
}

function resolveGregorianWithMonth(dateOrCivil, opts = {}) {
  const parts = resolveGregorianParts(dateOrCivil, opts);
  if (!parts) return null;
  return { ...parts, monthName: GREGORIAN_MONTHS_AR[parts.month - 1] || String(parts.month) };
}

function formatGregorianMonthAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  return parts ? parts.monthName : "";
}

function formatGregorianMonthYearAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  return parts ? `${parts.monthName} ${parts.year}` : "";
}

function formatGregorianShortAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  return parts ? `${parts.day} ${parts.monthName}` : "";
}

function formatGregorianDateAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  if (!parts) return "";
  const base = `${parts.day} ${parts.monthName} ${parts.year}`;
  if (opts && opts.weekday && Number.isInteger(parts.dow) && DOW_NAMES[parts.dow]) {
    return `${DOW_NAMES[parts.dow]}، ${base}`;
  }
  return base;
}

function formatGregorianTimestampAr(dateOrIso) {
  if (!dateOrIso) return "غير محدد";
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  const datePart = formatGregorianDateAr(d);
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? "م" : "ص";
  const hours12 = hours24 % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, "0");
  return `${datePart}، ${String(hours12).padStart(2, "0")}:${mins} ${period}`;
}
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
const EXCUSED_PAUSE_ACTIVE_KEY = "mafatih_excused_pause_active";
const LINKED_BACKUP_ACTIVE_KEY = "mafatih_linked_backup_active";
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";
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
const OBLIGATORY_PRAYER_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha"];

function isObligatoryFastingHijriDate(dateKeyOrObj) {
  if (!dateKeyOrObj) return false;
  if (typeof dateKeyOrObj === "string") {
    const m = /^\d{4}-(\d{2})-\d{2}$/.exec(dateKeyOrObj.trim());
    return Boolean(m && Number(m[1]) === 9);
  }
  if (typeof dateKeyOrObj === "object") {
    return Number(dateKeyOrObj.month) === 9;
  }
  return false;
}

function notifyBackupDataChanged() {
  try {
    if (typeof lazyHooks.scheduleLinkedBackupAutoSync === "function") {
      lazyHooks.scheduleLinkedBackupAutoSync();
      return;
    }
    const hasActiveFlag = state.linkedBackupHandle
      || (typeof localStorage !== "undefined" && localStorage.getItem(LINKED_BACKUP_ACTIVE_KEY) === "1");
    if (!hasActiveFlag) return;
    if (typeof coreHooks.scheduleLinkedBackupAutoSync === "function") {
      coreHooks.scheduleLinkedBackupAutoSync();
    }
  } catch {}
}

function readExcusedPauseActive() {
  try {
    if (typeof localStorage === "undefined") return false;
    const raw = localStorage.getItem(EXCUSED_PAUSE_ACTIVE_KEY);
    return raw === "1" || raw === "true";
  } catch {
    return false;
  }
}

function saveExcusedPauseActive(active) {
  const on = Boolean(active);
  try {
    if (typeof localStorage !== "undefined") {
      if (on) localStorage.setItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      else localStorage.removeItem(EXCUSED_PAUSE_ACTIVE_KEY);
    }
  } catch {}
  notifyBackupDataChanged();
  return on;
}
const QADA_LEDGER_KEY = "mafatih_qada_ledger";
const QADA_CATEGORY_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"];
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);
const QADA_RECENT_LOG_MAX = 20;
const QADA_MAX_RECONCILED_DATES = 120;
const QADA_DAILY_PACE_MIN = 1;
const QADA_DAILY_PACE_MAX = 5;
const QADA_MAX_COUNT = 1000000;
const QADA_AUTO_ACCRUAL_MAX_DAYS = 7;
const RECENT_SEARCHES_KEY = "mafatih_recent_searches_v1";
const RECENT_SEARCHES_MAX_ITEMS = 8;
const THEME_KEY = "mafatih_theme";
const CONTRAST_KEY = "mafatih_contrast";
const CALC_SETTINGS_KEY = "mafatih_calc_settings";
const LEGACY_COORDS_KEY = "mafatih_coords";
const LEGACY_COORDS_SOURCE_KEY = "mafatih_coords_source";
const SHURUQ_TOGGLE_KEY = "mafatih_shuruq";
const ASR_FADILA_TOGGLE_KEY = "mafatih_asr_fadila";
const ISHA_OPT_TOGGLE_KEY = "mafatih_isha_opt";

function normalizeRecentSearchesList(rawArr, normFn = null) {
  if (!Array.isArray(rawArr)) return [];
  const normalize = typeof normFn === "function"
    ? normFn
    : (typeof coreHooks.normArSearch === "function"
        ? coreHooks.normArSearch
        : s => String(s || "").trim().toLowerCase());
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawArr.length; i++) {
    const q = typeof rawArr[i] === "string" ? rawArr[i].trim() : "";
    const norm = normalize(q);
    if (!q || !norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(q);
    if (out.length >= RECENT_SEARCHES_MAX_ITEMS) break;
  }
  return out;
}

function isPlainQadaObject(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function isSafeQadaInt(val) {
  return typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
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
    const n = src && typeof src[cat] === "number" && Number.isInteger(src[cat]) && src[cat] >= 0 ? src[cat] : 0;
    out[cat] = Math.min(QADA_MAX_COUNT, n);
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
  return /^\d{4}-\d{2}-\d{2}$/.test(String(key || "")) && Number(String(key).slice(0, 4)) < 1900;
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

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!isPlainQadaObject(raw)) return base;
  const srcCounts = isPlainQadaObject(raw.counts) ? raw.counts : raw;
  const srcBaselines = isPlainQadaObject(raw.baselines) ? raw.baselines : null;
  for (const id of QADA_CATEGORY_IDS) {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  }
  if (typeof raw.dailyPace === "number" && Number.isInteger(raw.dailyPace) && raw.dailyPace >= QADA_DAILY_PACE_MIN && raw.dailyPace <= QADA_DAILY_PACE_MAX) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    base.recentLog = raw.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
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
const OBLIGATORY_ALERT_SOUND_KEYS = Object.freeze(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);
const LOCKED_OBLIGATORY_ALERT_KEYS = Object.freeze(["fajr", "dhuhr", "maghrib"]);
const LOCKED_OBLIGATORY_ALERT_SET = new Set(LOCKED_OBLIGATORY_ALERT_KEYS);
const ALERT_PREFS_DEFAULTS_VERSION = 3;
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
  midnight: false,
  nightPrayer: false,
  extraStations: false,
  hijriOccasions: false,
  preAlertMinutes: 0,
  soundMode: "soft",
  stationSoundModes: Object.freeze({}),
  userMutedAlerts: Object.freeze({})
});
const VALID_PRE_ALERT_MINUTES = new Set([0, 5, 10, 15]);
const VALID_ALERT_SOUND_MODES = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);

function isAdhanClipMode(mode) {
  return Boolean(mode && Object.hasOwn(ADHAN_CLIPS, mode));
}

function normalizeStationSoundModes(raw) {
  const out = {};
  if (!isPlainQadaObject(raw)) return out;
  for (const key of OBLIGATORY_ALERT_SOUND_KEYS) {
    const val = raw[key];
    if (typeof val === "string" && VALID_ALERT_SOUND_MODES.has(val)) {
      out[key] = val;
    }
  }
  return out;
}

function resolveStationSoundMode(stationId, prefs, { isPreAlert = false } = {}) {
  const effective = normalizeAlertPrefs(prefs);
  if (!isPreAlert) {
    const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
    const canonicalId = rawId === "subh" ? "fajr" : rawId;
    if (OBLIGATORY_ALERT_SOUND_SET.has(canonicalId)) {
      const override = effective.stationSoundModes && effective.stationSoundModes[canonicalId];
      return override && VALID_ALERT_SOUND_MODES.has(override) ? override : effective.soundMode;
    }
  }
  // Pre-alerts and non-prayer stations (shuruq, imsak, midnight, extra stations): clamp Adhan clips to soft chime
  if (effective.soundMode === "off") return "off";
  return isAdhanClipMode(effective.soundMode) ? "soft" : effective.soundMode;
}

function getReferencedAdhanClipIds(prefs) {
  const effective = normalizeAlertPrefs(prefs);
  const ids = new Set();
  if (isAdhanClipMode(effective.soundMode)) ids.add(effective.soundMode);
  if (effective.stationSoundModes) {
    for (const key of OBLIGATORY_ALERT_SOUND_KEYS) {
      const mode = effective.stationSoundModes[key];
      if (isAdhanClipMode(mode)) ids.add(mode);
    }
  }
  return ids;
}

const ALERT_BOOL_KEYS = ["enabled", "fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha", "imsak", "midnight", "nightPrayer", "extraStations", "hijriOccasions"];
const AUTO_SYNC_ALERT_KEYS = Object.freeze(["shuruq", "asr", "isha", "nightPrayer", "extraStations"]);
const AUTO_SYNC_ALERT_SET = new Set(AUTO_SYNC_ALERT_KEYS);

function normalizeUserMutedAlerts(raw) {
  const out = {};
  if (!isPlainQadaObject(raw)) return out;
  for (const key of AUTO_SYNC_ALERT_KEYS) {
    if (raw[key] === true) out[key] = true;
  }
  return out;
}

function normalizeAlertPrefs(raw) {
  const src = isPlainQadaObject(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const rawPreMins = Number(src.preAlertMinutes);
  const out = {
    defaultsVersion: (Number.isInteger(rawVer) && rawVer > 0) ? rawVer : ALERT_PREFS_DEFAULTS_VERSION
  };
  for (const key of ALERT_BOOL_KEYS) {
    out[key] = LOCKED_OBLIGATORY_ALERT_SET.has(key)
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
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

function migrateLegacyAlertPrefs(raw) {
  const src = isPlainQadaObject(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const base = normalizeAlertPrefs(src);
  if (Number.isInteger(rawVer) && rawVer === 2) {
    return normalizeAlertPrefs({
      ...base,
      defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
      fajr: true,
      dhuhr: true,
      maghrib: true,
      imsak: true
    });
  }
  const canAutoEnable = base.enabled !== false;
  const muted = base.userMutedAlerts || {};
  const homeShuruq = readPersistedWorshipToggle(SHURUQ_TOGGLE_KEY);
  const homeAsr = readPersistedWorshipToggle(ASR_FADILA_TOGGLE_KEY);
  const homeIsha = readPersistedWorshipToggle(ISHA_OPT_TOGGLE_KEY);
  const homeTimers = loadTimerFilters();
  return normalizeAlertPrefs({
    ...base,
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
    fajr: true,
    dhuhr: true,
    maghrib: true,
    imsak: true,
    midnight: false,
    shuruq: Boolean(canAutoEnable && homeShuruq && !muted.shuruq),
    asr: Boolean(canAutoEnable && homeAsr && !muted.asr),
    isha: Boolean(canAutoEnable && homeIsha && !muted.isha),
    extraStations: Boolean(canAutoEnable && homeTimers.nawafil && !muted.extraStations),
    nightPrayer: Boolean(canAutoEnable && (homeTimers.nightPrayer || homeTimers.nawafil) && !muted.nightPrayer)
  });
}

function loadAlertPrefs({ persistMigration = true } = {}) {
  const raw = readLocalStorageJson(ALERT_PREFS_KEY, null, { plainObject: true });
  if (!raw) return normalizeAlertPrefs(null);
  const rawVer = Number(raw.defaultsVersion);
  if (!Number.isInteger(rawVer) || rawVer < ALERT_PREFS_DEFAULTS_VERSION) {
    const migrated = migrateLegacyAlertPrefs(raw);
    if (persistMigration && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(migrated));
      } catch {}
    }
    return migrated;
  }
  return normalizeAlertPrefs(raw);
}

function saveAlertPrefs(prefs) {
  const normalized = normalizeAlertPrefs({
    ...(isPlainQadaObject(prefs) ? prefs : {}),
    fajr: true,
    dhuhr: true,
    maghrib: true,
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION
  });
  try {
    localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(normalized));
  } catch {}
  notifyBackupDataChanged();
  return normalized;
}

function autoEnableAlertsForOptionalOptions(alertKeys) {
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const curAlerts = normalizeAlertPrefs(state.alertPrefs);
  if (curAlerts.enabled !== true) return false;
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !AUTO_SYNC_ALERT_SET.has(key)) continue;
    if (curAlerts.userMutedAlerts && curAlerts.userMutedAlerts[key] === true) continue;
    if (!next[key]) {
      next[key] = true;
      changed = true;
    }
  }
  if (!changed) return false;
  state.alertPrefs = saveAlertPrefs(next);
  if (typeof lazyHooks.syncAlertPrefsUI === "function") lazyHooks.syncAlertPrefsUI();
  return true;
}

function autoDisableAlertsForOptionalOptions(alertKeys) {
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const curAlerts = normalizeAlertPrefs(state.alertPrefs);
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !AUTO_SYNC_ALERT_SET.has(key)) continue;
    if (next[key]) {
      next[key] = false;
      changed = true;
    }
  }
  if (!changed) return false;
  state.alertPrefs = saveAlertPrefs(next);
  if (typeof lazyHooks.syncAlertPrefsUI === "function") lazyHooks.syncAlertPrefsUI();
  return true;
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

function readLocalStorageJson(key, fallback = null, { plainObject = false } = {}) {
  if (typeof localStorage === "undefined" || !localStorage) return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (plainObject && !isPlainQadaObject(parsed)) {
      return fallback;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

function readUnifiedLocationSettingsRaw() {
  return readLocalStorageJson(LOCATION_SETTINGS_KEY, null, { plainObject: true });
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
  if (!parsed || typeof parsed !== "object") return null;
  const lat = Number(parsed.lat ?? parsed.latitude);
  const lng = Number(parsed.lng ?? parsed.longitude);
  if (!isValidCoords(lat, lng)) return null;
  const hasLabel = typeof parsed.cityAr === "string" && parsed.cityAr.trim().length > 0;
  const rawSource = typeof parsed.source === "string" ? parsed.source : fallbackSource;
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
  try {
    const unified = readUnifiedLocationSettingsRaw();
    if (unified) {
      const recUnified = parseSavedLocationRecord(unified, "gps");
      if (recUnified) return recUnified;
    }
    const parsedNew = readLocalStorageJson(LOCATION_STORAGE_KEY, null);
    if (parsedNew) {
      const recNew = parseSavedLocationRecord(parsedNew, "gps");
      if (recNew) return recNew;
    }
    const parsedLegacy = readLocalStorageJson(LEGACY_COORDS_KEY, null);
    if (parsedLegacy) {
      const legacySource = (typeof localStorage !== "undefined" ? localStorage.getItem(LEGACY_COORDS_SOURCE_KEY) : null) || "gps";
      const recLegacy = parseSavedLocationRecord(parsedLegacy, legacySource);
      if (recLegacy) {
        if (migrateLegacy) {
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
        }
        return recLegacy;
      }
    }
  } catch {}
  return null;
}

function readSavedLocation() {
  return readSavedLocationRecord({ migrateLegacy: true }) || { ...DEFAULT_LOCATION, needsMigration: false };
}

function hydrateSavedLocationState(loc = readSavedLocation()) {
  const next = loc || readSavedLocation();
  state.location = {
    lat: next.lat,
    lng: next.lng,
    cityAr: next.cityAr,
    countryAr: next.countryAr,
    tz: next.tz || "",
    source: next.source
  };
  state.coords = { lat: next.lat, lng: next.lng };
  state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
  return state.location;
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

function normalizeTimerFilters(raw) {
  const src = isPlainQadaObject(raw) ? raw : {};
  const nawafil = typeof src.nawafil === "boolean" ? src.nawafil : false;
  const nightPrayerRaw = typeof src.nightPrayer === "boolean" ? src.nightPrayer : false;
  return {
    obligatory: true,
    nightPrayer: nawafil ? true : nightPrayerRaw,
    nawafil,
    taqibat: typeof src.taqibat === "boolean" ? src.taqibat : true,
    adhkar: typeof src.adhkar === "boolean" ? src.adhkar : true,
    nightPrayerBeforeNawafil: typeof src.nightPrayerBeforeNawafil === "boolean" ? src.nightPrayerBeforeNawafil : (nawafil ? true : nightPrayerRaw)
  };
}

function loadTimerFilters() {
  return normalizeTimerFilters(readLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, null));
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
  notifyBackupDataChanged();
}

const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: SHURUQ_TOGGLE_KEY, alertKey: "shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: ASR_FADILA_TOGGLE_KEY, alertKey: "asr" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: ISHA_OPT_TOGGLE_KEY, alertKey: "isha" }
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
  globalSearch: "",
  globalSearchTemporal: "all",
  globalSearchType: "all",
  globalSearchCategory: "all",
  globalSearchLimit: 25,
  bodyTextSearchEnabled: false,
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
  recentReads: [],
  activeReader: null,
  activeTab: "times",
  dailyLog: {},
  worshipHistory: {},
  qadaLedger: createDefaultQadaLedger(),
  historyRangeDays: 7,
  trackerSelectedDateKey: null,
  tasbih: createDefaultTasbihState(),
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

function isElementFocusableForRelocation(el) {
  if (!el || typeof el.focus !== "function") return false;
  if (el.isConnected === false) return false;
  if (el.disabled === true || el.hidden === true) return false;
  if (typeof el.closest === "function" && el.closest("[hidden]")) return false;
  return true;
}

function resolveRelocationFocusTarget(target) {
  const raw = typeof target === "function" ? target() : target;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const candidate = typeof item === "function" ? item() : item;
      if (isElementFocusableForRelocation(candidate)) return candidate;
    }
    return null;
  }
  return isElementFocusableForRelocation(raw) ? raw : null;
}

function relocateFocusBeforeStateChange(control, target, options = {}) {
  if (!control) return false;
  const force = typeof options === "boolean" ? options : Boolean(options && options.force);
  const preventScroll = typeof options === "object" && options !== null && "preventScroll" in options
    ? Boolean(options.preventScroll)
    : true;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const hasFocus = Boolean(active) && (active === control || (typeof control.contains === "function" && control.contains(active)));
  if (!hasFocus && !force) return false;
  const next = resolveRelocationFocusTarget(target);
  if (!next) return false;
  try {
    next.focus({ preventScroll });
  } catch {
    next.focus();
  }
  return true;
}

function normalizeFieldInputs(inputs) {
  if (!inputs) return [];
  return (Array.isArray(inputs) ? inputs : [inputs]).filter(Boolean);
}

function addDescribedByToken(el, token) {
  if (!el || !token || typeof el.getAttribute !== "function" || typeof el.setAttribute !== "function") return;
  const existing = String(el.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter(Boolean);
  if (!existing.includes(token)) existing.push(token);
  el.setAttribute("aria-describedby", existing.join(" "));
}

function removeDescribedByToken(el, token) {
  if (!el || !token || typeof el.getAttribute !== "function" || typeof el.setAttribute !== "function") return;
  const raw = el.getAttribute("aria-describedby");
  if (!raw) return;
  const next = String(raw)
    .split(/\s+/)
    .filter(t => t && t !== token);
  if (next.length) {
    el.setAttribute("aria-describedby", next.join(" "));
  } else if (typeof el.removeAttribute === "function") {
    el.removeAttribute("aria-describedby");
  }
}

function setFieldError(inputs, errorEl, message, options = {}) {
  const msg = message == null ? "" : String(message);
  if (!msg) {
    clearFieldError(inputs, errorEl);
    return;
  }
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl && errorEl.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }
  let firstFocusable = null;
  for (const input of list) {
    if (typeof input.setAttribute === "function") {
      input.setAttribute("aria-invalid", "true");
    }
    if (errorId) addDescribedByToken(input, errorId);
    if (!firstFocusable && isElementFocusableForRelocation(input)) {
      firstFocusable = input;
    }
  }
  if (options && options.focus && firstFocusable) {
    try {
      firstFocusable.focus({ preventScroll: Boolean(options.preventScroll) });
    } catch {
      firstFocusable.focus();
    }
  }
  if (options && options.announce) {
    announceStatus(msg);
  }
}

function clearFieldError(inputs, errorEl) {
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl && errorEl.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  for (const input of list) {
    if (typeof input.removeAttribute === "function") {
      input.removeAttribute("aria-invalid");
    }
    if (errorId) removeDescribedByToken(input, errorId);
  }
}

function hideAndMoveFocus(control, target, forceOrOptions = false) {
  if (!control) return;
  const opts = typeof forceOrOptions === "boolean"
    ? { force: forceOrOptions, preventScroll: true }
    : (forceOrOptions || {});
  relocateFocusBeforeStateChange(control, target, opts);
  control.hidden = true;
}

function bindTablistKeyboard(tablistEl, tabsOrGetter, onActivate) {
  if (!tablistEl || typeof onActivate !== "function") return;
  const handler = e => {
    const key = e && e.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
    const rawTabs = typeof tabsOrGetter === "function" ? tabsOrGetter() : tabsOrGetter;
    const tabs = Array.isArray(rawTabs) ? rawTabs.filter(Boolean) : [];
    if (tabs.length < 2) return;
    const currentIdx = Math.max(
      0,
      tabs.findIndex(t => t === document.activeElement || t.getAttribute?.("aria-selected") === "true")
    );
    const isRtl =
      (typeof document !== "undefined" && document.documentElement?.dir === "rtl") ||
      tablistEl.dir === "rtl";
    let nextIdx = currentIdx;
    if (key === "Home") {
      nextIdx = 0;
    } else if (key === "End") {
      nextIdx = tabs.length - 1;
    } else if (key === "ArrowLeft") {
      nextIdx = isRtl
        ? (currentIdx + 1) % tabs.length
        : (currentIdx - 1 + tabs.length) % tabs.length;
    } else if (key === "ArrowRight") {
      nextIdx = isRtl
        ? (currentIdx - 1 + tabs.length) % tabs.length
        : (currentIdx + 1) % tabs.length;
    }
    if (typeof e.preventDefault === "function") e.preventDefault();
    const nextTab = tabs[nextIdx];
    if (nextTab) onActivate(nextTab, nextIdx);
  };
  if (typeof tablistEl.addEventListener === "function") {
    tablistEl.addEventListener("keydown", handler);
  } else {
    tablistEl.onkeydown = handler;
  }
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
  w.style.width = `${d}px`;
  w.style.height = `${d}px`;
  w.style.left = `${x - d / 2}px`;
  w.style.top = `${y - d / 2}px`;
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

if (typeof addEventListener === "function") addEventListener("scroll", () => { const bar = $("#appBar"); if (bar) bar.classList.toggle("scrolled", scrollY > 4); }, { passive: true });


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
    name: "الذكر الحر",
    shortTag: "حر",
    launchLabel: "فتح الذكر الحر",
    stages: [
      { label: "الذكر الحر", target: null }
    ],
    completeMsg: "تقبل الله! بلغت الهدف المحدد للذكر"
  }
};

const TASBIH_PRESET_ORDER = ["zahra", "istighfar70", "afw300", "custom"];
const TASBIH_CUSTOM_PRESETS_MAX = 20;
const TASBIH_CUSTOM_LABEL_MAX = 60;
const STATION_TASBIH_PRESETS = {
  subh: ["zahra"],
  dhuhr: ["zahra"],
  asr: ["zahra"],
  maghrib: ["zahra"],
  isha: ["zahra"],
  nafila_asr: ["istighfar70"],
  layl: ["istighfar70", "afw300", "zahra"]
};

function createDefaultTasbihState() {
  return {
    presetId: "zahra",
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

function sanitizeTasbihCustomLabel(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, TASBIH_CUSTOM_LABEL_MAX);
}

function normalizeTasbihCustomPresets(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < rawList.length && out.length < TASBIH_CUSTOM_PRESETS_MAX; i++) {
    const entry = rawList[i];
    if (!isPlainQadaObject(entry)) continue;
    const label = sanitizeTasbihCustomLabel(entry.label);
    if (!label) continue;
    const target = Number.isInteger(entry.target) && entry.target >= 1 && entry.target <= 10000
      ? entry.target
      : null;
    const rawId = typeof entry.id === "string" ? entry.id.trim() : "";
    const id = /^custom:[a-z0-9_-]{1,40}$/i.test(rawId)
      ? rawId
      : `custom:dhikr_${out.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({ id, label, target });
  }
  return out;
}

function getTasbihPreset(presetId = state.tasbih.presetId, tasbih = state.tasbih) {
  if (typeof presetId === "string" && Object.hasOwn(TASBIH_PRESETS, presetId)) {
    return TASBIH_PRESETS[presetId];
  }
  const saved = tasbih && Array.isArray(tasbih.customPresets) ? tasbih.customPresets : [];
  const match = typeof presetId === "string" ? saved.find(p => p && p.id === presetId) : null;
  if (match) {
    return {
      id: match.id,
      name: match.label,
      shortTag: match.target ? String(match.target) : "حر",
      launchLabel: `بدء ${match.label}`,
      stages: [{ label: match.label, target: match.target }],
      completeMsg: `تقبل الله! أتممت ${match.label}`,
      isCustomSaved: true
    };
  }
  return TASBIH_PRESETS.zahra;
}

function getTasbihStageInfo(tasbih = state.tasbih) {
  const preset = getTasbihPreset(tasbih.presetId, tasbih);
  const stageIndex = Math.max(0, Math.min(preset.stages.length - 1, Number(tasbih.stage) || 0));
  const rawStage = preset.stages[stageIndex];
  const customLabel = preset.id === "custom" ? sanitizeTasbihCustomLabel(tasbih.customLabel) : "";
  const stage = customLabel ? { ...rawStage, label: customLabel } : rawStage;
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

function normalizeTasbihPresetEntry(rawEntry, presetId, customTarget, customPresets) {
  const preset = getTasbihPreset(presetId, { customPresets });
  const src = isPlainQadaObject(rawEntry) ? rawEntry : {};
  const stage = Number.isInteger(src.stage) && src.stage >= 0 && src.stage < preset.stages.length ? src.stage : 0;
  const maxStageTarget = presetId === "custom" ? customTarget : preset.stages[stage].target;
  let count = Number.isInteger(src.count) && src.count >= 0 ? src.count : 0;
  if (maxStageTarget && count > maxStageTarget) count = maxStageTarget;
  const completed = Boolean(src.completed && maxStageTarget && stage === preset.stages.length - 1 && count >= maxStageTarget);
  return { stage, count, completed };
}

function normalizeTasbihPresetProgress(rawMap, customTarget, customPresets) {
  const out = {};
  if (!isPlainQadaObject(rawMap)) return out;
  const validCustomIds = new Set(Array.isArray(customPresets) ? customPresets.map(p => p && p.id).filter(Boolean) : []);
  for (const key of Object.keys(rawMap)) {
    if (!isSafeObjectKey(key)) continue;
    if (!Object.hasOwn(TASBIH_PRESETS, key) && !validCustomIds.has(key)) continue;
    out[key] = normalizeTasbihPresetEntry(rawMap[key], key, customTarget, customPresets);
  }
  return out;
}

function normalizeTasbihState(raw) {
  if (!raw || typeof raw !== "object") return createDefaultTasbihState();
  const customPresets = normalizeTasbihCustomPresets(raw.customPresets);
  const customLabel = sanitizeTasbihCustomLabel(raw.customLabel);
  const isSavedCustom = typeof raw.presetId === "string" && customPresets.some(p => p.id === raw.presetId);
  const presetId = typeof raw.presetId === "string" && (Object.hasOwn(TASBIH_PRESETS, raw.presetId) || isSavedCustom)
    ? raw.presetId
    : "zahra";
  const customTarget = Number.isInteger(raw.customTarget) && raw.customTarget > 0 && raw.customTarget <= 10000
    ? raw.customTarget
    : null;
  const activeEntry = normalizeTasbihPresetEntry(raw, presetId, customTarget, customPresets);
  const presetProgress = normalizeTasbihPresetProgress(raw.presetProgress, customTarget, customPresets);
  presetProgress[presetId] = { ...activeEntry };
  return {
    presetId,
    stage: activeEntry.stage,
    count: activeEntry.count,
    completed: activeEntry.completed,
    customTarget,
    haptic: raw.haptic !== false,
    sound: raw.sound === true,
    fullAreaTap: raw.fullAreaTap === true,
    customLabel,
    customPresets,
    presetProgress
  };
}

const TASBIH_STATE_SAVE_DEBOUNCE_MS = 1200;
const TASBIH_MERGEABLE_FIELDS = ["haptic", "sound", "fullAreaTap", "customTarget", "customLabel", "customPresets"];
let tasbihStateSaveTimerId = null;
let tasbihStateDirty = false;
const tasbihLocalDirtyFields = new Set();

function clearTasbihSaveTimer() {
  if (tasbihStateSaveTimerId !== null) {
    clearTimeout(tasbihStateSaveTimerId);
    tasbihStateSaveTimerId = null;
  }
}

function readTasbihStateFromStorage() {
  const parsed = readLocalStorageJson(TASBIH_STATE_KEY, undefined);
  return parsed === undefined ? null : normalizeTasbihState(parsed);
}

function markTasbihDirtyFields(...fields) {
  for (const f of fields) {
    if (f) tasbihLocalDirtyFields.add(f);
  }
}

function writeTasbihStateNow() {
  if (!isPlainQadaObject(state.tasbih.presetProgress)) {
    state.tasbih.presetProgress = {};
  }
  if (tasbihLocalDirtyFields.size > 0) {
    const latest = readTasbihStateFromStorage();
    if (latest) {
      for (const field of TASBIH_MERGEABLE_FIELDS) {
        if (!tasbihLocalDirtyFields.has(field)) {
          state.tasbih[field] = latest[field];
        }
      }
      if (latest.presetProgress && typeof latest.presetProgress === "object") {
        const mergedProgress = { ...latest.presetProgress, ...state.tasbih.presetProgress };
        state.tasbih.presetProgress = normalizeTasbihPresetProgress(
          mergedProgress,
          state.tasbih.customTarget,
          state.tasbih.customPresets
        );
      }
    }
    tasbihLocalDirtyFields.clear();
  }
  if (typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)) {
    state.tasbih.presetProgress[state.tasbih.presetId] = {
      stage: Number.isInteger(state.tasbih.stage) && state.tasbih.stage >= 0 ? state.tasbih.stage : 0,
      count: Number.isInteger(state.tasbih.count) && state.tasbih.count >= 0 ? state.tasbih.count : 0,
      completed: Boolean(state.tasbih.completed)
    };
  }
  state.tasbih.presetProgress = normalizeTasbihPresetProgress(
    state.tasbih.presetProgress,
    state.tasbih.customTarget,
    state.tasbih.customPresets
  );
  try {
    localStorage.setItem(TASBIH_STATE_KEY, JSON.stringify(state.tasbih));
  } catch {}
  notifyBackupDataChanged();
}

function saveTasbihState() {
  clearTasbihSaveTimer();
  tasbihStateDirty = false;
  writeTasbihStateNow();
}

function scheduleTasbihStateSave() {
  tasbihStateDirty = true;
  clearTasbihSaveTimer();
  tasbihStateSaveTimerId = setTimeout(() => {
    tasbihStateSaveTimerId = null;
    flushTasbihStateSave();
  }, TASBIH_STATE_SAVE_DEBOUNCE_MS);
}

function flushTasbihStateSave() {
  clearTasbihSaveTimer();
  if (!tasbihStateDirty) return false;
  tasbihStateDirty = false;
  writeTasbihStateNow();
  return true;
}

function loadTasbihState() {
  state.tasbih = normalizeTasbihState(readLocalStorageJson(TASBIH_STATE_KEY, null));
  if (!tasbihStateDirty) tasbihLocalDirtyFields.clear();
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

let tasbihAudioCtx = null;

function getOrCreateTasbihAudioContext() {
  if (typeof window === "undefined") return null;
  const AudioCtx = window.AudioContext;
  if (typeof AudioCtx !== "function") return null;
  try {
    if (!tasbihAudioCtx) {
      tasbihAudioCtx = new AudioCtx();
    }
    if (tasbihAudioCtx.state === "suspended" && typeof tasbihAudioCtx.resume === "function") {
      tasbihAudioCtx.resume().catch(() => {});
    }
    return tasbihAudioCtx;
  } catch {
    return null;
  }
}

function playTasbihSound(kind = "tap") {
  try {
    if (!state.tasbih || state.tasbih.sound !== true) return false;
    const ctx = getOrCreateTasbihAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") {
      return false;
    }
    const now = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
    const playTone = (freq, startOffset, duration, peakGain, endFreq = null) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      if (endFreq !== null && typeof osc.frequency.exponentialRampToValueAtTime === "function") {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + duration);
      }
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(peakGain, now + startOffset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };

    if (kind === "complete") {
      playTone(523.25, 0, 0.14, 0.14);
      playTone(659.25, 0.11, 0.16, 0.14);
      playTone(783.99, 0.23, 0.24, 0.16);
    } else if (kind === "stage") {
      playTone(523.25, 0, 0.09, 0.12);
      playTone(659.25, 0.08, 0.12, 0.13);
    } else {
      playTone(880, 0, 0.032, 0.09, 620);
    }
    return true;
  } catch {
    return false;
  }
}

function updateTasbihPref(field, enabled, afterUpdate = null) {
  if (!tasbihStateDirty) {
    const latest = readTasbihStateFromStorage();
    if (latest) state.tasbih = latest;
  }
  const nextVal = Boolean(enabled);
  state.tasbih[field] = nextVal;
  if (afterUpdate) afterUpdate(nextVal);
  markTasbihDirtyFields(field);
  saveTasbihState();
  coreHooks.syncSettingsTasbihControls?.();
  renderTasbihUI();
  return nextVal;
}

function setTasbihSound(enabled) {
  return updateTasbihPref("sound", enabled, on => {
    if (on) getOrCreateTasbihAudioContext();
  });
}

function setTasbihHaptic(enabled) {
  return updateTasbihPref("haptic", enabled);
}

function setTasbihFullAreaTap(enabled) {
  return updateTasbihPref("fullAreaTap", enabled, on => {
    announceStatus(on ? "تم تفعيل التسبيح بلمس كامل النافذة" : "تم إيقاف التسبيح بلمس كامل النافذة");
  });
}

function syncTasbihFabBadge() {
  const { totalCount } = getTasbihStageInfo(state.tasbih);
  const fabBadge = $("#tasbihFabBadge");
  if (fabBadge) {
    if (totalCount > 0) {
      fabBadge.textContent = String(totalCount);
      fabBadge.hidden = false;
    } else {
      fabBadge.textContent = "0";
      fabBadge.hidden = true;
    }
  }
  const trackerBadge = $("#trackerTabBadge");
  if (trackerBadge) {
    trackerBadge.textContent = "0";
    trackerBadge.hidden = true;
  }
  const fab = $("#tasbihFab");
  if (fab) {
    const isTrackerPage =
      (typeof document !== "undefined" && document.body?.dataset?.page === "tracker") ||
      state.activeTab === "tracker";
    const baseLabel = isTrackerPage
      ? "الانتقال إلى مسبحة الذكر والتسبيح"
      : "فتح مسبحة الذكر والتسبيح";
    fab.setAttribute(
      "aria-label",
      totalCount > 0 ? `${baseLabel} (${totalCount})` : baseLabel
    );
  }
}


function buildTasbihLaunchButtonsHtml(stationId) {
  const presetIds = typeof stationId === "string" && Object.hasOwn(STATION_TASBIH_PRESETS, stationId)
    ? STATION_TASBIH_PRESETS[stationId]
    : null;
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const p = typeof pid === "string" && Object.hasOwn(TASBIH_PRESETS, pid) ? TASBIH_PRESETS[pid] : null;
    if (!p) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${p.id}" aria-label="${p.launchLabel}">${ic("tasbih", "s16")}<span>${p.launchLabel}</span></button>`;
  }).join("") + `</div>`;
}


const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeObjectKey(key) {
  return typeof key === "string" && key.length > 0 && !DANGEROUS_OBJECT_KEYS.has(key);
}

function toPlainObject(map) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  for (const key of Object.keys(map)) {
    if (!isSafeObjectKey(key)) continue;
    out[key] = map[key];
  }
  return out;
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

function stripArabicTashkeel(text) {
  return String(text || "").replace(/[\u064B-\u065F\u0670]/g, "");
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

function normalizeUiDigits(text) {
  if (text == null) return "";
  return String(text).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, ch => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
}

async function copyTextFallback(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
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

function getFreshCoreStations(now = new Date()) {
  const cacheFresh = typeof coreHooks.isWorshipCacheValid === "function"
    ? coreHooks.isWorshipCacheValid(now)
    : false;
  let stations = cacheFresh ? (state.stations || []) : [];
  if (!stations.length && typeof coreHooks.buildWorshipStations === "function") {
    stations = coreHooks.buildWorshipStations(now) || [];
  }
  if (!stations.length && typeof coreHooks.isWorshipCacheValid !== "function") {
    stations = state.stations || [];
  }
  return stations.filter(s => s && s.isCore);
}

function isPlainRecord(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

function safeGetStorageItem(key) {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function isAbortErr(err, signal) {
  return Boolean(signal?.aborted || err?.name === "AbortError");
}

function getCitationChunkManifestKey(bucket) {
  return `citations/chunk_${bucket}.json`;
}

export {
  getFreshCoreStations,
  HIJRI_CONFIG,
  HIJRI_MONTHS,
  DOW_NAMES,
  GREGORIAN_MONTHS_AR,
  formatGregorianMonthAr,
  formatGregorianMonthYearAr,
  formatGregorianShortAr,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  WUDU_STEPS,
  PROGRESS_KEY,
  PROGRESS_MAX_DAYS,
  LEGACY_COMPLETIONS_KEY,
  DAILY_LOG_KEY,
  DAILY_LOG_MAX_DAYS,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_DAILY_PACE_MIN,
  QADA_DAILY_PACE_MAX,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  normalizeRecentSearchesList,
  THEME_KEY,
  CONTRAST_KEY,
  CALC_SETTINGS_KEY,
  LEGACY_COORDS_KEY,
  LEGACY_COORDS_SOURCE_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  isPlainQadaObject,
  isSafeQadaInt,
  clampQadaInt,
  cloneQadaMap,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotals,
  getQadaTotalCount,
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
  OBLIGATORY_ALERT_SOUND_KEYS,
  LOCKED_OBLIGATORY_ALERT_SET,
  AUTO_SYNC_ALERT_SET,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs,
  autoEnableAlertsForOptionalOptions,
  autoDisableAlertsForOptionalOptions,
  EXCUSED_PAUSE_ACTIVE_KEY,
  LINKED_BACKUP_ACTIVE_KEY,
  MAFATIH_MANIFEST_HASHES_KEY,
  CANONICAL_SHELF_ORDER,
  isObligatoryFastingHijriDate,
  notifyBackupDataChanged,
  readExcusedPauseActive,
  saveExcusedPauseActive,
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
  readLocalStorageJson,
  isValidCoords,
  parseSavedLocationRecord,
  readSavedLocationRecord,
  readSavedLocation,
  hydrateSavedLocationState,
  WORSHIP_TOGGLES,
  TIMER_FILTERS_STORAGE_KEY,
  TIMER_FILTER_DEFS,
  normalizeTimerFilters,
  loadTimerFilters,
  saveTimerFilters,
  state,
  $,
  $$,
  ic,
  setSvgIcon,
  announceStatus,
  setFieldError,
  clearFieldError,
  hideAndMoveFocus,
  bindTablistKeyboard,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_CUSTOM_PRESETS_MAX,
  sanitizeTasbihCustomLabel,
  normalizeTasbihPresetEntry,
  normalizeTasbihPresetProgress,
  normalizeTasbihState,
  getTasbihStageInfo,
  readTasbihStateFromStorage,
  markTasbihDirtyFields,
  saveTasbihState,
  scheduleTasbihStateSave,
  flushTasbihStateSave,
  loadTasbihState,
  vibrateTasbih,
  playTasbihSound,
  setTasbihSound,
  setTasbihHaptic,
  setTasbihFullAreaTap,
  syncTasbihFabBadge,
  buildTasbihLaunchButtonsHtml,
  isSafeObjectKey,
  toPlainObject,
  isPlainRecord,
  safeGetStorageItem,
  isAbortErr,
  getCitationChunkManifestKey,
  formatArCount,
  isArabicDiacriticCode,
  stripArabicTashkeel,
  foldArabicCharCode,
  normAr,
  normalizeUiDigits,
  copyTextFallback,
  isIosDevice,
  isIosSafariBrowser,
  prefersReducedMotion,
  getRequiredDetailBuckets,
  indexSourcesCatalog
};
