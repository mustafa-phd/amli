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

function formatGregorianShortAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  return parts ? `${parts.day} ${parts.monthName}` : "";
}

function formatGregorianDateAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  if (!parts) return "";
  const base = `${parts.day} ${parts.monthName} ${parts.year}`;
  if (opts?.weekday && Number.isInteger(parts.dow) && DOW_NAMES[parts.dow]) {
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
const WORSHIP_HISTORY_KEY = "mafatih_worship_history";
const WORSHIP_HISTORY_MAX_DAYS = 90;
const EXCUSED_PAUSE_ACTIVE_KEY = "mafatih_excused_pause_active";
const LINKED_BACKUP_ACTIVE_KEY = "mafatih_linked_backup_active";
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";
const MAFATIH_CATALOG_IDB_WARM_KEY = "mafatih_catalog_idb_warm_v1";
const MAFATIH_DETAIL_IDB_WARM_KEY = "mafatih_detail_idb_warm_v1";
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

function safeSetStorageItem(key, value) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveStorageItem(key) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function isOfflineNow() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

const ISO_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const RAMADAN_DATE_KEY_RE = /^\d{4}-(\d{2})-\d{2}$/;

function isObligatoryFastingHijriDate(dateKeyOrObj) {
  if (!dateKeyOrObj) return false;
  if (typeof dateKeyOrObj === "string") {
    const m = RAMADAN_DATE_KEY_RE.exec(dateKeyOrObj.trim());
    return Boolean(m && Number(m[1]) === 9);
  }
  return typeof dateKeyOrObj === "object" && Number(dateKeyOrObj.month) === 9;
}

function notifyBackupDataChanged() {
  try {
    if (typeof lazyHooks.scheduleLinkedBackupAutoSync === "function") {
      lazyHooks.scheduleLinkedBackupAutoSync();
      return;
    }
    const hasActiveFlag = state.linkedBackupHandle
      || safeGetStorageItem(LINKED_BACKUP_ACTIVE_KEY) === "1";
    if (hasActiveFlag) coreHooks.scheduleLinkedBackupAutoSync?.();
  } catch {}
}

function readExcusedPauseActive() {
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  return raw === "1" || raw === "true";
}

function saveExcusedPauseActive(active) {
  const on = Boolean(active);
  if (on) {
    safeSetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
  } else {
    safeRemoveStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  }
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
  if (!isPlainRecord(raw)) return out;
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
      return effective.stationSoundModes[canonicalId] || effective.soundMode;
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
  for (const mode of Object.values(effective.stationSoundModes)) {
    if (isAdhanClipMode(mode)) ids.add(mode);
  }
  return ids;
}

const ALERT_BOOL_KEYS = ["enabled", "fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha", "imsak", "midnight", "nightPrayer", "extraStations", "hijriOccasions"];
const AUTO_SYNC_ALERT_KEYS = Object.freeze(["shuruq", "asr", "isha", "nightPrayer", "extraStations"]);
const AUTO_SYNC_ALERT_SET = new Set(AUTO_SYNC_ALERT_KEYS);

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
  return safeGetStorageItem(storageKey) === "1";
}

function migrateLegacyAlertPrefs(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const base = normalizeAlertPrefs(src);
  if (rawVer === 2) {
    return { ...base, defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION, imsak: true };
  }
  const canAutoEnable = base.enabled !== false;
  const muted = base.userMutedAlerts;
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
    if (persistMigration) writeLocalStorageJson(ALERT_PREFS_KEY, migrated);
    return migrated;
  }
  return normalizeAlertPrefs(raw);
}

function saveAlertPrefs(prefs) {
  const normalized = normalizeAlertPrefs({
    ...(isPlainRecord(prefs) ? prefs : {}),
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION
  });
  writeLocalStorageJson(ALERT_PREFS_KEY, normalized);
  notifyBackupDataChanged();
  return normalized;
}

function setAutoSyncedOptionalAlerts(alertKeys, enable) {
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const curAlerts = normalizeAlertPrefs(state.alertPrefs);
  if (enable && curAlerts.enabled !== true) return false;
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !AUTO_SYNC_ALERT_SET.has(key)) continue;
    if (enable && curAlerts.userMutedAlerts[key] === true) continue;
    if (Boolean(next[key]) !== enable) {
      next[key] = enable;
      changed = true;
    }
  }
  if (!changed) return false;
  state.alertPrefs = saveAlertPrefs(next);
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
  const raw = safeGetStorageItem(key);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return plainObject && !isPlainRecord(parsed) ? fallback : parsed;
  } catch {
    return fallback;
  }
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
  const src = isPlainRecord(raw) ? raw : {};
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
  writeLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, {
    nightPrayer: Boolean(filters.nightPrayer),
    nawafil: Boolean(filters.nawafil),
    taqibat: Boolean(filters.taqibat),
    adhkar: Boolean(filters.adhkar),
    nightPrayerBeforeNawafil: Boolean(filters.nightPrayerBeforeNawafil)
  });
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

function focusWithPreventScroll(el, preventScroll = true) {
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
}

function relocateFocusBeforeStateChange(control, target, options = {}) {
  if (!control) return false;
  const force = typeof options === "boolean" ? options : Boolean(options?.force);
  const preventScroll = typeof options === "object" && options !== null && "preventScroll" in options
    ? Boolean(options.preventScroll)
    : true;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const hasFocus = Boolean(active) && (active === control || (typeof control.contains === "function" && control.contains(active)));
  if (!hasFocus && !force) return false;
  const next = resolveRelocationFocusTarget(target);
  if (!next) return false;
  focusWithPreventScroll(next, preventScroll);
  return true;
}

function normalizeFieldInputs(inputs) {
  if (!inputs) return [];
  return (Array.isArray(inputs) ? inputs : [inputs]).filter(Boolean);
}

function updateDescribedByToken(el, token, add) {
  if (!el || !token || typeof el.getAttribute !== "function" || typeof el.setAttribute !== "function") return;
  const raw = el.getAttribute("aria-describedby");
  if (!add && !raw) return;
  const tokens = String(raw || "").split(/\s+/).filter(t => t && (add || t !== token));
  if (add && !tokens.includes(token)) tokens.push(token);
  if (tokens.length) {
    el.setAttribute("aria-describedby", tokens.join(" "));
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
  const errorId = errorEl?.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }
  let firstFocusable = null;
  for (const input of list) {
    if (typeof input.setAttribute === "function") {
      input.setAttribute("aria-invalid", "true");
    }
    if (errorId) updateDescribedByToken(input, errorId, true);
    if (!firstFocusable && isElementFocusableForRelocation(input)) {
      firstFocusable = input;
    }
  }
  if (options?.focus && firstFocusable) {
    focusWithPreventScroll(firstFocusable, Boolean(options.preventScroll));
  }
  if (options?.announce) {
    announceStatus(msg);
  }
}

function clearFieldError(inputs, errorEl) {
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl?.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  for (const input of list) {
    if (typeof input.removeAttribute === "function") {
      input.removeAttribute("aria-invalid");
    }
    if (errorId) updateDescribedByToken(input, errorId, false);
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
    const key = e?.key;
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
    let nextIdx;
    if (key === "Home") {
      nextIdx = 0;
    } else if (key === "End") {
      nextIdx = tabs.length - 1;
    } else {
      const step = key === "ArrowLeft" ? (isRtl ? 1 : -1) : (isRtl ? -1 : 1);
      nextIdx = (currentIdx + step + tabs.length) % tabs.length;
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

if (typeof addEventListener === "function") addEventListener("scroll", () => $("#appBar")?.classList.toggle("scrolled", scrollY > 4), { passive: true });

const TASBIH_PRESETS = {
  custom: {
    id: "custom",
    name: "الذكر الحر",
    shortTag: "حر",
    launchLabel: "فتح الذكر الحر",
    stages: [
      { label: "الذكر الحر", target: null }
    ],
    completeMsg: "تقبل الله! بلغت الهدف المحدد للذكر"
  },
  zahra: {
    id: "zahra",
    name: "تسبيح الزهراء",
    shortTag: "100",
    launchLabel: "بدء تسبيح الزهراء",
    stages: [
      { label: "الله أكبر", target: 34 },
      { label: "الحمد لله", target: 33 },
      { label: "سبحان الله", target: 33 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيح السيدة الزهراء عليها السلام"
  },
  tasbihat4: {
    id: "tasbihat4",
    name: "التسبيحات الأربع",
    shortTag: "100",
    launchLabel: "بدء التسبيحات الأربع",
    stages: [
      { label: "سبحان الله والحمد لله ولا إله إلا الله والله أكبر", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت التسبيحات الأربع"
  },
  jafar_tasbihat: {
    id: "jafar_tasbihat",
    name: "تسبيحات صلاة جعفر الطيار",
    shortTag: "300",
    launchLabel: "بدء تسبيحات صلاة جعفر الطيار",
    stages: [
      { label: "الركعة الأولى — التسبيحات الأربع", target: 75 },
      { label: "الركعة الثانية — التسبيحات الأربع", target: 75 },
      { label: "الركعة الثالثة — التسبيحات الأربع", target: 75 },
      { label: "الركعة الرابعة — التسبيحات الأربع", target: 75 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات صلاة جعفر الطيار عليه السلام"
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
  istighfar100: {
    id: "istighfar100",
    name: "الاستغفار 100",
    shortTag: "100",
    launchLabel: "بدء الاستغفار 100 مرة",
    stages: [
      { label: "أستغفر الله ربي وأتوب إليه", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت الاستغفار 100 مرة"
  },
  istighfar400: {
    id: "istighfar400",
    name: "استغفار زيادة العلم والمال",
    shortTag: "400",
    launchLabel: "بدء الاستغفار 400 مرة",
    stages: [
      { label: "أستغفر الله الذي لا إله إلا هو الحي القيوم الرحمن الرحيم بديع السماوات والأرض", target: 400 }
    ],
    completeMsg: "تقبل الله! أتممت استغفار زيادة العلم والمال"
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
  salawat100: {
    id: "salawat100",
    name: "الصلاة على محمد وآل محمد",
    shortTag: "100",
    launchLabel: "بدء الصلاة على محمد وآل محمد",
    stages: [
      { label: "اللهم صل على محمد وآل محمد", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت الصلاة على محمد وآل محمد"
  },
  salawat70: {
    id: "salawat70",
    name: "صلوات ليلة الرغائب",
    shortTag: "70",
    launchLabel: "بدء صلوات ليلة الرغائب",
    stages: [
      { label: "اللهم صل على محمد النبي الأمي وعلى آله", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت صلوات ليلة الرغائب"
  },
  istighatha_zahra: {
    id: "istighatha_zahra",
    name: "استغاثة السيدة الزهراء",
    shortTag: "100",
    launchLabel: "بدء استغاثة السيدة الزهراء",
    stages: [
      { label: "يا مولاتي يا فاطمة أغيثيني", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت استغاثة السيدة فاطمة الزهراء عليها السلام"
  },
  iyyaka_nabudu: {
    id: "iyyaka_nabudu",
    name: "إياك نعبد وإياك نستعين",
    shortTag: "100",
    launchLabel: "بدء «إياك نعبد وإياك نستعين»",
    stages: [
      { label: "إياك نعبد وإياك نستعين", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت تكرار «إياك نعبد وإياك نستعين»"
  },
  rabb_ighfir: {
    id: "rabb_ighfir",
    name: "تسبيح صلاة العفو والاستغفار",
    shortTag: "150",
    launchLabel: "بدء تسبيح صلاة العفو والاستغفار",
    stages: [
      { label: "الركعة الأولى — رب اغفر لي", target: 75 },
      { label: "الركعة الثانية — رب اغفر لي", target: 75 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيح صلاة العفو والاستغفار"
  },
  arafah_eve_tasbihat1000: {
    id: "arafah_eve_tasbihat1000",
    name: "تسبيحات ليلة عرفة",
    shortTag: "1000",
    launchLabel: "بدء تسبيحات ليلة عرفة",
    stages: [
      { label: "التسبيحات العشر في ليلة عرفة", target: 1000 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات ليلة عرفة"
  },
  arafah_tasbihat: {
    id: "arafah_tasbihat",
    name: "تسبيحات يوم عرفة",
    shortTag: "200",
    launchLabel: "بدء تسبيحات يوم عرفة",
    stages: [
      { label: "سبحان الله والحمد لله ولا إله إلا الله والله أكبر", target: 100 },
      { label: "لا إله إلا الله وحده لا شريك له له الملك وله الحمد يحيي ويميت ويميت ويحيي وهو حي لا يموت بيده الخير وهو على كل شيء قدير", target: 10 },
      { label: "أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", target: 10 },
      { label: "يا الله", target: 10 },
      { label: "يا رحمن", target: 10 },
      { label: "يا رحيم", target: 10 },
      { label: "يا بديع السماوات والأرض يا ذا الجلال والإكرام", target: 10 },
      { label: "يا حي يا قيوم", target: 10 },
      { label: "يا حنان يا منان", target: 10 },
      { label: "يا لا إله إلا أنت", target: 10 },
      { label: "آمين", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات يوم عرفة"
  },
  ramadan_tasbihat10: {
    id: "ramadan_tasbihat10",
    name: "تسبيحات أيام شهر رمضان",
    shortTag: "10",
    launchLabel: "بدء تسبيحات أيام شهر رمضان",
    stages: [
      { label: "التسبيحات العشر في شهر رمضان", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات أيام شهر رمضان"
  },
  ramadan_sahar: {
    id: "ramadan_sahar",
    name: "تسبيحات السحر في رمضان",
    shortTag: "10",
    launchLabel: "بدء تسبيحات السحر في رمضان",
    stages: [
      { label: "سبحان من يعلم جوارح القلوب", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات السحر في رمضان"
  },
  dhulhijjah_tahlil10: {
    id: "dhulhijjah_tahlil10",
    name: "تهليلات عشر ذي الحجة",
    shortTag: "10",
    launchLabel: "بدء تهليلات عشر ذي الحجة",
    stages: [
      { label: "لا إله إلا الله عدد الليالي والدهور", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تهليلات العشر الأوائل من ذي الحجة"
  },
  laan100: {
    id: "laan100",
    name: "لعن قتلة أمير المؤمنين",
    shortTag: "100",
    launchLabel: "بدء لعن قتلة أمير المؤمنين",
    stages: [
      { label: "اللهم العن قتلة أمير المؤمنين", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت الذكر المأثور"
  },
  qadr76: {
    id: "qadr76",
    name: "سورة القدر 76",
    shortTag: "76",
    launchLabel: "بدء عداد سورة القدر",
    stages: [
      { label: "سورة القدر", target: 76 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة القدر 76 مرة"
  },
  qadr1000: {
    id: "qadr1000",
    name: "سورة القدر 1000",
    shortTag: "1000",
    launchLabel: "بدء عداد سورة القدر 1000 مرة",
    stages: [
      { label: "سورة القدر", target: 1000 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة القدر 1000 مرة"
  },
  qadr10: {
    id: "qadr10",
    name: "سورة القدر 10",
    shortTag: "10",
    launchLabel: "بدء عداد سورة القدر 10 مرات",
    stages: [
      { label: "سورة القدر", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة القدر 10 مرات"
  },
  tawhid100: {
    id: "tawhid100",
    name: "سورة التوحيد 100",
    shortTag: "100",
    launchLabel: "بدء عداد سورة التوحيد 100 مرة",
    stages: [
      { label: "سورة التوحيد", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة التوحيد 100 مرة"
  },
  tawhid70: {
    id: "tawhid70",
    name: "سورة التوحيد 70",
    shortTag: "70",
    launchLabel: "بدء عداد سورة التوحيد 70 مرة",
    stages: [
      { label: "سورة التوحيد", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة التوحيد 70 مرة"
  },
  tawhid12: {
    id: "tawhid12",
    name: "سورة التوحيد 12",
    shortTag: "12",
    launchLabel: "بدء عداد سورة التوحيد 12 مرة",
    stages: [
      { label: "سورة التوحيد", target: 12 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة التوحيد 12 مرة"
  },
  first_month_prayer: {
    id: "first_month_prayer",
    name: "صلاة أول الشهر",
    shortTag: "60",
    launchLabel: "بدء عداد صلاة أول الشهر",
    stages: [
      { label: "الركعة الأولى — سورة التوحيد", target: 30 },
      { label: "الركعة الثانية — سورة القدر", target: 30 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة صلاة أول الشهر"
  },
  shahada100: {
    id: "shahada100",
    name: "آية الشهادة 100",
    shortTag: "100",
    launchLabel: "بدء عداد آية الشهادة",
    stages: [
      { label: "شهد الله أنه لا إله إلا هو والملائكة وأولو العلم قائماً بالقسط", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة آية الشهادة 100 مرة"
  },
  insan10: {
    id: "insan10",
    name: "سورة الإنسان 10",
    shortTag: "10",
    launchLabel: "بدء عداد سورة الإنسان",
    stages: [
      { label: "سورة الإنسان", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة الإنسان 10 مرات"
  },
  safar_dua10: {
    id: "safar_dua10",
    name: "دعاء شهر صفر 10",
    shortTag: "10",
    launchLabel: "بدء عداد دعاء شهر صفر",
    stages: [
      { label: "دعاء شهر صفر لدفع البلاء", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة دعاء شهر صفر 10 مرات"
  },
  nisan70: {
    id: "nisan70",
    name: "أذكار ماء نيسان 70",
    shortTag: "70",
    launchLabel: "بدء عداد أذكار ماء نيسان",
    stages: [
      { label: "أذكار ماء نيسان", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت أذكار ماء نيسان 70 مرة"
  },
  takbirat3: {
    id: "takbirat3",
    name: "التكبيرات الثلاث بعد الصلاة",
    shortTag: "3",
    launchLabel: "بدء التكبيرات الثلاث بعد الصلاة",
    stages: [
      { label: "الله أكبر", target: 3 }
    ],
    completeMsg: "تقبل الله! أتممت التكبيرات الثلاث بعد الصلاة"
  },
  basmala_hawqala7: {
    id: "basmala_hawqala7",
    name: "البسملة والحوقلة 7",
    shortTag: "7",
    launchLabel: "بدء البسملة والحوقلة 7 مرات",
    stages: [
      { label: "بسم الله الرحمن الرحيم لا حول ولا قوة إلا بالله العلي العظيم", target: 7 }
    ],
    completeMsg: "تقبل الله! أتممت البسملة والحوقلة 7 مرات"
  },
  shukr100: {
    id: "shukr100",
    name: "سجدة الشكر 100",
    shortTag: "100",
    launchLabel: "بدء ذكر سجدة الشكر 100 مرة",
    stages: [
      { label: "شكراً لله", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت ذكر سجدة الشكر 100 مرة"
  }
};

const TASBIH_PRESET_ORDER = [
  "custom",
  "zahra",
  "tasbihat4",
  "jafar_tasbihat",
  "istighfar70",
  "istighfar100",
  "istighfar400",
  "afw300",
  "salawat100",
  "salawat70",
  "shukr100",
  "basmala_hawqala7",
  "takbirat3",
  "istighatha_zahra",
  "iyyaka_nabudu",
  "rabb_ighfir",
  "arafah_eve_tasbihat1000",
  "arafah_tasbihat",
  "ramadan_tasbihat10",
  "ramadan_sahar",
  "dhulhijjah_tahlil10",
  "laan100",
  "qadr76",
  "qadr1000",
  "qadr10",
  "tawhid100",
  "tawhid70",
  "tawhid12",
  "first_month_prayer",
  "shahada100",
  "insan10",
  "safar_dua10",
  "nisan70"
];
const TASBIH_CUSTOM_PRESETS_MAX = 20;
const TASBIH_CUSTOM_LABEL_MAX = 60;
const TASBIH_CUSTOM_STAGES_MAX = 10;
const DEED_TASBIH_PRESETS = Object.freeze({
  3: ["zahra"],
  4: ["zahra"],
  5: ["zahra", "istighfar70"],
  6: ["zahra"],
  7: ["zahra"],
  8: ["zahra"],
  20: ["jafar_tasbihat"],
  23: ["zahra", "tawhid100"],
  26: ["tawhid100"],
  27: ["tasbihat4"],
  28: ["shahada100"],
  30: ["insan10"],
  31: ["tawhid70"],
  34: ["iyyaka_nabudu"],
  35: ["jafar_tasbihat"],
  96: ["istighfar70", "tawhid100"],
  106: ["salawat70"],
  119: ["salawat100", "tawhid100"],
  145: ["ramadan_sahar"],
  147: ["ramadan_tasbihat10"],
  159: ["istighfar70"],
  160: ["istighfar100", "laan100"],
  173: ["qadr1000"],
  179: ["istighfar70"],
  184: ["dhulhijjah_tahlil10"],
  185: ["zahra"],
  186: ["arafah_eve_tasbihat1000"],
  188: ["arafah_tasbihat"],
  197: ["safar_dua10"],
  209: ["first_month_prayer"],
  211: ["nisan70"],
  413: ["zahra"],
  415: ["takbirat3"],
  422: ["tawhid12"],
  426: ["zahra"],
  427: ["qadr76"],
  429: ["basmala_hawqala7"],
  436: ["shukr100"],
  439: ["zahra"],
  467: ["istighfar400"],
  471: ["qadr10"],
  482: ["salawat100"],
  484: ["istighfar70"],
  496: ["istighatha_zahra"],
  498: ["iyyaka_nabudu", "zahra", "salawat100"],
  499: ["iyyaka_nabudu"],
  502: ["istighfar70"],
  504: ["rabb_ighfir"]
});
const STATION_TASBIH_PRESETS = {
  subh: ["zahra"],
  dhuhr: ["zahra"],
  asr: ["zahra"],
  maghrib: ["zahra"],
  isha: ["zahra"],
  nafila_asr: ["istighfar70"],
  layl: ["istighfar70", "afw300", "zahra"]
};

const DEDICATED_TASBIH_DEED_IDS = Object.freeze(new Set([
  145, // تسبيحات السحر في شهر رمضان
  147, // تسبيحات كل يوم من شهر رمضان
  184, // تهليلات أمير المؤمنين في العشر الأوائل من ذي الحجة
  188, // تسبيحات رسول الله في يوم عرفة
  197, // دعاء شهر صفر لدفع البلاء (10 مرات)
  413, // تسبيح السيدة الزهراء عليها السلام
  415, // استحباب التكبيرات الثلاث بعد الفراغ من الصلاة
  422, // فضيلة سورة التوحيد بعد كل صلاة
  427, // فضيلة سورة القدر وكيفية توزيعها 76 مرة
  429, // فضيلة البسملة والحوقلة (7 مرات)
  436, // كيفية سجدة الشكر (100 مرة)
  467  // الاستغفار لزيادة العلم والمال (400 مرة)
]));

function getDedicatedTasbihPresetId(item) {
  if (!item || item.id == null) return null;
  const numId = Number(item.id);
  const isDedicated = DEDICATED_TASBIH_DEED_IDS.has(numId)
    || String(item.type || "").trim() === "تسبيحات وتهليلات واستغفار";
  if (!isDedicated) return null;
  const presetIds = DEED_TASBIH_PRESETS[numId];
  if (!Array.isArray(presetIds) || presetIds.length !== 1) return null;
  const pid = presetIds[0];
  return typeof pid === "string" && Object.hasOwn(TASBIH_PRESETS, pid) ? pid : null;
}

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

function sanitizeTasbihCustomLabel(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, TASBIH_CUSTOM_LABEL_MAX);
}

function normalizeTasbihCustomStages(rawStages) {
  if (!Array.isArray(rawStages) || !rawStages.length) return null;
  const out = [];
  for (let i = 0; i < rawStages.length && out.length < TASBIH_CUSTOM_STAGES_MAX; i++) {
    const st = rawStages[i];
    if (!isPlainRecord(st)) continue;
    const label = sanitizeTasbihCustomLabel(st.label);
    if (!label) continue;
    const target = Number.isInteger(st.target) && st.target >= 1 && st.target <= 10000
      ? st.target
      : null;
    out.push({ label, target });
  }
  return out.length > 1 ? out : null;
}

function normalizeTasbihCustomPresets(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < rawList.length && out.length < TASBIH_CUSTOM_PRESETS_MAX; i++) {
    const entry = rawList[i];
    if (!isPlainRecord(entry)) continue;
    const label = sanitizeTasbihCustomLabel(entry.label);
    if (!label) continue;
    const stages = normalizeTasbihCustomStages(entry.stages);
    const target = stages
      ? stages.reduce((sum, s) => sum + (s.target || 0), 0) || null
      : (Number.isInteger(entry.target) && entry.target >= 1 && entry.target <= 10000
        ? entry.target
        : null);
    const rawId = typeof entry.id === "string" ? entry.id.trim() : "";
    const id = /^custom:[a-z0-9_-]{1,40}$/i.test(rawId)
      ? rawId
      : `custom:dhikr_${out.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const normalizedEntry = { id, label, target };
    if (stages) normalizedEntry.stages = stages;
    out.push(normalizedEntry);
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
    const customStages = Array.isArray(match.stages) && match.stages.length > 1
      ? match.stages
      : [{ label: match.label, target: match.target }];
    const totalT = customStages.reduce((sum, s) => sum + (s.target || 0), 0);
    return {
      id: match.id,
      name: match.label,
      shortTag: totalT > 0 ? String(totalT) : "حر",
      launchLabel: `بدء ${match.label}`,
      stages: customStages,
      completeMsg: `تقبل الله! أتممت ${match.label}`,
      isCustomSaved: true
    };
  }
  return TASBIH_PRESETS.custom;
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
  const src = isPlainRecord(rawEntry) ? rawEntry : {};
  const stage = Number.isInteger(src.stage) && src.stage >= 0 && src.stage < preset.stages.length ? src.stage : 0;
  const maxStageTarget = presetId === "custom" ? customTarget : preset.stages[stage].target;
  let count = Number.isInteger(src.count) && src.count >= 0 ? src.count : 0;
  if (maxStageTarget && count > maxStageTarget) count = maxStageTarget;
  const completed = Boolean(src.completed && maxStageTarget && stage === preset.stages.length - 1 && count >= maxStageTarget);
  return { stage, count, completed };
}

function normalizeTasbihPresetProgress(rawMap, customTarget, customPresets) {
  const out = {};
  if (!isPlainRecord(rawMap)) return out;
  const validCustomIds = new Set(Array.isArray(customPresets) ? customPresets.map(p => p?.id).filter(Boolean) : []);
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
    : "custom";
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
  if (!isPlainRecord(state.tasbih.presetProgress)) {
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
      if (isPlainRecord(latest.presetProgress)) {
        state.tasbih.presetProgress = { ...latest.presetProgress, ...state.tasbih.presetProgress };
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
  writeLocalStorageJson(TASBIH_STATE_KEY, state.tasbih);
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
  lazyHooks.renderTasbihUI?.();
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

function isolateLtr(text) {
  if (text == null) return "";
  const str = String(text);
  if (!str) return "";
  if (str.startsWith("\u2066") && str.endsWith("\u2069")) return str;
  return `\u2066${str}\u2069`;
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
  const hasValidator = typeof coreHooks.isWorshipCacheValid === "function";
  let stations = hasValidator && coreHooks.isWorshipCacheValid(now) ? (state.stations || []) : [];
  if (!stations.length && typeof coreHooks.buildWorshipStations === "function") {
    stations = coreHooks.buildWorshipStations(now) || [];
  }
  if (!stations.length && !hasValidator) {
    stations = state.stations || [];
  }
  return stations.filter(s => s && s.isCore);
}

function isAbortErr(err, signal) {
  return Boolean(signal?.aborted || err?.name === "AbortError");
}

async function runAbortablePool(items, workerFn, { concurrency = 3, signal, isAborted } = {}) {
  let aborted = Boolean(signal?.aborted || isAborted?.());
  if (!Array.isArray(items) || !items.length || aborted) {
    return { aborted };
  }
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < items.length) {
      if (aborted || signal?.aborted || isAborted?.()) {
        aborted = true;
        return;
      }
      const item = items[nextIdx++];
      try {
        await workerFn(item);
      } catch (err) {
        if (isAbortErr(err, signal)) {
          aborted = true;
          return;
        }
        throw err;
      }
    }
  };
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { aborted };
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
  formatGregorianShortAr,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  WUDU_STEPS,
  PROGRESS_KEY,
  PROGRESS_MAX_DAYS,
  LEGACY_COMPLETIONS_KEY,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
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
  isSafeQadaInt,
  isValidQadaPace,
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
  MAFATIH_CATALOG_IDB_WARM_KEY,
  MAFATIH_DETAIL_IDB_WARM_KEY,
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
  TASBIH_CUSTOM_STAGES_MAX,
  DEED_TASBIH_PRESETS,
  DEDICATED_TASBIH_DEED_IDS,
  getDedicatedTasbihPresetId,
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
  buildTasbihLaunchButtonsHtml,
  isSafeObjectKey,
  toPlainObject,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  writeLocalStorageJson,
  isOfflineNow,
  isAbortErr,
  runAbortablePool,
  getCitationChunkManifestKey,
  formatArCount,
  isArabicDiacriticCode,
  stripArabicTashkeel,
  foldArabicCharCode,
  normAr,
  normalizeUiDigits,
  isolateLtr,
  copyTextFallback,
  isIosDevice,
  isIosSafariBrowser,
  prefersReducedMotion,
  getRequiredDetailBuckets,
  indexSourcesCatalog
};
