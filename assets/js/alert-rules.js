// Domain module: Alert preferences, Adhan cache, Web Push state, scheduling, Hijri occasion payloads & timed-deed trigger rules (shared by browser & Worker).
import { isValidDateObj, visitExecutionWindowFireTimesMs, resolveHijriOccasionFireTimesMs, resolveMonthLengths, resolveTimedDeedPhaseMask, resolveTimedDeedPhaseMatch, normalizeHijriOffset } from "./tz-calc.js";
import {
  state,
  coreHooks,
  lazyHooks,
  HIJRI_MONTHS,
  ALERT_PREFS_KEY,
  ALERT_CATCHUP_MS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  ALERT_PREFS_DEFAULTS_VERSION,
  VALID_PRE_ALERT_MINUTES,
  ALERT_BOOL_KEYS,
  AUTO_SYNC_ALERT_KEYS,
  normalizeAlertPrefs,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  NAWAFIL_ALERT_STATION_IDS,
  NAWAFIL_TIMED_DEED_IDS,
  DIRECT_ALERT_PREF_MAP,
  isPlainRecord,
  safeGetStorageItem,
  safeRemoveStorageItem,
  readLocalStorageJson,
  writeLocalStorageJson,
  notifyBackupDataChanged,
  loadTimerFilters,
  createCachedCacheOpener,
  formatArCount,
  normAr
} from "./state.js";

const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);
const OBLIGATORY_CLICK_ADHAN_SET = new Set(["subh", ...OBLIGATORY_ALERT_SOUND_KEYS]);
const EXCUSED_MUTE_STATION_IDS = new Set([...OBLIGATORY_CLICK_ADHAN_SET, "imsak", "iftar"]);
const DUA_ALERT_STATION_IDS = new Set(["eve_deeds", "morning_deeds", "sahar", "ghuroob", "iftar"]);
const NAWAFIL_ALERT_STATION_SET = new Set(NAWAFIL_ALERT_STATION_IDS);
const VALID_PRE_ALERT_OFFSETS = Object.freeze(
  Array.from(VALID_PRE_ALERT_MINUTES).filter(n => n > 0).sort((a, b) => a - b)
);
const PUSH_HIJRI_OFFSET_MIN = -3;
const PUSH_HIJRI_OFFSET_MAX = 3;

function buildSwAlertScheduleBase(rawPrefs, {
  dayKey = "",
  validDayKeys = null,
  timezone = "",
  updatedAt = Date.now(),
  stations = [],
  ...extra
} = {}) {
  const prefs = normalizeAlertPrefs(rawPrefs);
  const alertsEnabled = prefs.enabled !== false;
  const swAlertPrefs = { enabled: alertsEnabled };
  for (const key of ALERT_BOOL_KEYS) {
    if (key !== "enabled") swAlertPrefs[key] = Boolean(prefs[key]);
  }
  const keys = Array.isArray(validDayKeys) ? validDayKeys : (dayKey ? [dayKey] : []);
  return {
    dayKey,
    validDayKeys: keys,
    timezone,
    enabled: alertsEnabled,
    extraStationsEnabled: Boolean(alertsEnabled && swAlertPrefs.extraStations),
    nawafilEnabled: Boolean(alertsEnabled && swAlertPrefs.nawafil),
    nightPrayerEnabled: Boolean(alertsEnabled && swAlertPrefs.nightPrayer),
    alertPrefs: swAlertPrefs,
    preAlertMinutes: alertsEnabled ? prefs.preAlertMinutes : 0,
    catchupMs: ALERT_CATCHUP_MS,
    updatedAt,
    stations,
    ...extra
  };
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
  const explicitNawafil = typeof src.nawafil === "boolean" ? src.nawafil : false;
  if (rawVer === 4) {
    return normalizeAlertPrefs({
      ...base,
      defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
      nawafil: explicitNawafil
    });
  }
  if (rawVer === 2 || rawVer === 3) {
    return normalizeAlertPrefs({
      ...base,
      defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
      ...(rawVer === 2 ? { imsak: true } : {}),
      nawafil: explicitNawafil,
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
    shuruq: Boolean(canAutoEnable && homeShuruq && !muted.shuruq),
    asr: Boolean(canAutoEnable && homeAsr && !muted.asr),
    isha: Boolean(canAutoEnable && homeIsha && !muted.isha),
    nawafil: explicitNawafil,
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

const ADHAN_AUDIO_CACHE = "amli-audio-v3";
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
});

const adhanAudioCacheOpener = createCachedCacheOpener(ADHAN_AUDIO_CACHE);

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
  return adhanAudioCacheOpener.open();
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

const PUSH_STATE_STORAGE_KEY = "mafatih_web_push_v1";

function getStoredWebPushState() {
  const raw = readLocalStorageJson(PUSH_STATE_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return buildWebPushStateRecord(raw, { includeEmptyOptional: true });
}

function saveStoredWebPushState(next) {
  if (!next) {
    safeRemoveStorageItem(PUSH_STATE_STORAGE_KEY);
    return;
  }
  writeLocalStorageJson(PUSH_STATE_STORAGE_KEY, next);
}

function buildWebPushStateRecord({
  fcmToken = "",
  previousFcmToken = "",
  bucketId = "",
  bucketProof = "",
  topics = [],
  sig = "",
  endpoint = "",
  vapidPublicKey = "",
  updatedAt = 0
} = {}, { includeEmptyOptional = false } = {}) {
  const cleanToken = typeof fcmToken === "string" ? fcmToken : "";
  const cleanPrevToken = (typeof previousFcmToken === "string" && previousFcmToken && previousFcmToken !== cleanToken)
    ? previousFcmToken
    : "";
  const cleanProof = typeof bucketProof === "string" ? bucketProof : "";
  const cleanEndpoint = typeof endpoint === "string" ? endpoint : "";
  const cleanVapid = typeof vapidPublicKey === "string" ? vapidPublicKey : "";
  return {
    fcmToken: cleanToken,
    ...(includeEmptyOptional || cleanPrevToken ? { previousFcmToken: cleanPrevToken } : {}),
    bucketId: typeof bucketId === "string" ? bucketId : "",
    ...(includeEmptyOptional || cleanProof ? { bucketProof: cleanProof } : {}),
    topics: Array.isArray(topics) ? topics.filter(t => typeof t === "string" && t) : [],
    sig: typeof sig === "string" ? sig : "",
    ...(includeEmptyOptional || cleanEndpoint ? { endpoint: cleanEndpoint } : {}),
    ...(includeEmptyOptional || cleanVapid ? { vapidPublicKey: cleanVapid } : {}),
    updatedAt: Number(updatedAt) || 0
  };
}

function resolveNextPreviousFcmToken({
  primary = "",
  fallback = "",
  storedToken = "",
  currentToken = "",
  clear = false
} = {}) {
  if (clear) return "";
  const cleanPrimary = typeof primary === "string" && primary ? primary : "";
  const cleanFallback = typeof fallback === "string" && fallback ? fallback : "";
  const cleanStored = typeof storedToken === "string" && storedToken && storedToken !== currentToken ? storedToken : "";
  const candidate = cleanPrimary || cleanFallback || cleanStored;
  return candidate && candidate !== currentToken ? candidate : "";
}

function reconcileRotatedWebPushState(msg, { onAccepted = null, resolveSig = null } = {}) {
  if (!msg || typeof msg !== "object" || typeof msg.fcmToken !== "string" || !msg.fcmToken) return false;
  const stored = getStoredWebPushState();
  const isIncomplete = msg.syncComplete === false;
  const rawUpdatedAt = Number(msg.updatedAt) || 0;
  const msgUpdatedAt = isIncomplete ? 0 : (rawUpdatedAt || Date.now());
  if (!isIncomplete && stored?.updatedAt && stored.updatedAt > msgUpdatedAt) return false;
  if (isIncomplete && rawUpdatedAt > 0 && stored?.updatedAt && stored.updatedAt > rawUpdatedAt) return false;
  if (typeof onAccepted === "function") onAccepted();
  const rawTopics = isIncomplete
    ? (Array.isArray(msg.appliedTopics) ? msg.appliedTopics : (Array.isArray(msg.topics) ? msg.topics : []))
    : (Array.isArray(msg.topics) ? msg.topics : []);
  const hasFreshProof = typeof msg.bucketProof === "string" && Boolean(msg.bucketProof);
  const nextPrevToken = resolveNextPreviousFcmToken({
    primary: msg.previousFcmToken,
    fallback: stored?.previousFcmToken,
    storedToken: stored?.fcmToken,
    currentToken: msg.fcmToken,
    clear: !isIncomplete && hasFreshProof
  });
  const nextState = buildWebPushStateRecord({
    fcmToken: msg.fcmToken,
    previousFcmToken: nextPrevToken,
    bucketId: typeof msg.bucketId === "string" && (msg.bucketId || !isIncomplete) ? msg.bucketId : (stored?.bucketId || ""),
    bucketProof: hasFreshProof ? msg.bucketProof : (stored?.bucketProof || ""),
    topics: rawTopics,
    sig: isIncomplete ? "" : (typeof resolveSig === "function" ? (resolveSig(msg) || "") : ""),
    endpoint: (typeof msg.endpoint === "string" && msg.endpoint) ? msg.endpoint : (stored?.endpoint || ""),
    vapidPublicKey: (typeof msg.vapidPublicKey === "string" && msg.vapidPublicKey) ? msg.vapidPublicKey : (stored?.vapidPublicKey || ""),
    updatedAt: msgUpdatedAt
  });
  writeLocalStorageJson(PUSH_STATE_STORAGE_KEY, nextState);
  return true;
}

function buildTopicName(bucketId, stationId, preAlertMinutes = 0) {
  const pre = Number(preAlertMinutes) || 0;
  return pre > 0
    ? `amli_${bucketId}_${stationId}_pre${pre}`
    : `amli_${bucketId}_${stationId}`;
}

function resolveTopicStationId(st, { baseId = "", fastingType = "", isRecommendedFasting = false } = {}) {
  if (!st || typeof st !== "object") return "";
  if (st.isHijriOccasion) return "hijri_occasion";
  if (st.isDeedAlert) return resolveTimedDeedAlertTarget(st).topicStationId;
  const resolvedBase = baseId || st.id || "";
  if (NAWAFIL_ALERT_STATION_SET.has(resolvedBase)) return "nawafil";
  const recFasting = isRecommendedFasting || (fastingType || st.fastingType) === "recommended";
  if (recFasting) {
    if (st.recTopicStationId) return st.recTopicStationId;
    if (resolvedBase === "imsak" || resolvedBase === "iftar") return `${resolvedBase}_rec`;
  }
  return st.topicStationId || resolvedBase;
}

if (!state.alertPrefs) state.alertPrefs = loadAlertPrefs();
coreHooks.normalizeAlertPrefs = normalizeAlertPrefs;
coreHooks.buildSwAlertScheduleBase = buildSwAlertScheduleBase;

function normalizePushHijriOffset(val) {
  const n = normalizeHijriOffset(val);
  return Math.max(PUSH_HIJRI_OFFSET_MIN, Math.min(PUSH_HIJRI_OFFSET_MAX, n)) || 0;
}

const HIJRI_OCCASION_TITLE = "تذكير بمناسبة هجرية — إعمالي";

function formatNotificationTitle(title, fallback = "إعمالي") {
  const clean = typeof title === "string" ? title.trim() : "";
  if (!clean || clean === "إعمالي") return fallback;
  if (clean.endsWith("— إعمالي") || clean.endsWith("- إعمالي")) return clean;
  return `${clean} — إعمالي`;
}

function isClockStandaloneTimedDeed(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isStandaloneTimed === true) return true;
  if (item.schedule_mode !== "timed" || !item.execution_window || !item.id || !item.title) return false;
  const ew = item.execution_window;
  if (ew.is_eve === true) return false;
  if (Number.isInteger(ew.day_hour) && ew.day_hour >= 1 && ew.day_hour <= 12) return true;
  if (normAr(item.title) === "صلاه الوصيه") return true;
  if (
    ew.start_anchor === "sunrise" &&
    typeof ew.end_anchor === "string" &&
    ew.end_anchor.trim() &&
    ew.end_anchor !== "sunrise"
  ) {
    return true;
  }
  return false;
}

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

function getHijriOccasionForPhase(hijri, phase) {
  const occ = hijri && MAJOR_HIJRI_OCCASION_MAP.get(`${hijri.month}-${hijri.day}`);
  return occ && occ.phase === phase ? occ : null;
}

function hasHijriOccasionForPair(dayHijri, nextNightHijri) {
  return Boolean(getHijriOccasionForPhase(dayHijri, "day") || getHijriOccasionForPhase(nextNightHijri, "eve"));
}

function resolveHijriOccasionsForDay({ dayHijri = null, nextNightHijri = null, pt = null } = {}) {
  if (!pt) return [];
  const out = [];
  const pushOccasion = (occ, time, isEve, nightStart) => {
    if (!occ || !isValidDateObj(time)) return;
    out.push({
      id: `hijri_occ_${occ.month}_${occ.day}`,
      month: occ.month,
      day: occ.day,
      occasionKey: `${occ.month}-${occ.day}`,
      occasionPhase: isEve ? "eve" : "day",
      name: occ.name,
      time,
      isEve,
      nightStart
    });
  };
  const { dayMs, eveMs } = resolveHijriOccasionFireTimesMs(pt);
  const dayOcc = getHijriOccasionForPhase(dayHijri, "day");
  if (dayOcc && Number.isFinite(dayMs)) {
    pushOccasion(dayOcc, new Date(dayMs), false, null);
  }
  const eveOcc = getHijriOccasionForPhase(nextNightHijri, "eve");
  if (eveOcc && Number.isFinite(eveMs)) {
    pushOccasion(eveOcc, new Date(eveMs), true, pt.maghrib);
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

const NAWAFIL_TIMED_DEED_ID_SET = new Set(NAWAFIL_TIMED_DEED_IDS);
const REMOVED_PUSH_STATION_IDS = Object.freeze(["midnight", "ghufayla"]);

const NIGHT_PRAYER_TIMED_DEED_RE = /صلاه\s+(?:الليل|الوتر|وتر|الشفع|التهجد)(?=\s|$)|نافله\s+الليل(?=\s|$)|(?:في|بعد)\s+(?:سجده|قنوت|ركوع)\s+صلاه\s+(?:الليل|الوتر|وتر)(?=\s|$)/;
const NAFILAH_TIMED_DEED_RE = /(?:^|\s)(?:نافله|الوتيره|صلاه\s+الوصيه)(?=\s|$)/;

const TIMED_DEED_ALERT_TARGETS = Object.freeze({
  nightPrayer: Object.freeze({ prefKey: "nightPrayer", topicStationId: "layl", slotPrefix: "deeds_slot_layl_" }),
  nawafil: Object.freeze({ prefKey: "nawafil", topicStationId: "nawafil", slotPrefix: "deeds_slot_nawafil_" }),
  extraStations: Object.freeze({ prefKey: "extraStations", topicStationId: "deeds", slotPrefix: "deeds_slot_" })
});

function extractTimedDeedNumericId(item) {
  if (!item || typeof item !== "object") return NaN;
  for (const raw of [item.deedId, item.rawItem?.id, item.id]) {
    if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
    if (typeof raw === "string") {
      const m = raw.trim().match(/^(?:m-|deed_)?(\d+)(?:_|$)/);
      if (m) return Number(m[1]);
    }
  }
  return NaN;
}

function resolveTimedDeedAlertTarget(itemOrTitle) {
  if (NAWAFIL_TIMED_DEED_ID_SET.has(extractTimedDeedNumericId(itemOrTitle))) {
    return TIMED_DEED_ALERT_TARGETS.nawafil;
  }
  const title = typeof itemOrTitle === "string"
    ? itemOrTitle
    : (itemOrTitle?.title || itemOrTitle?.name || "");
  if (title) {
    const normalized = normAr(title);
    if (NIGHT_PRAYER_TIMED_DEED_RE.test(normalized)) return TIMED_DEED_ALERT_TARGETS.nightPrayer;
    if (NAFILAH_TIMED_DEED_RE.test(normalized)) return TIMED_DEED_ALERT_TARGETS.nawafil;
  }
  return TIMED_DEED_ALERT_TARGETS.extraStations;
}

const PUSH_STATIONS = Object.freeze([
  Object.freeze({ id: "subh", prefKey: "fajr", name: "صلاة الصبح", source: "pt", prop: "fajr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "shuruq", prefKey: "shuruq", name: "الشروق", source: "computed", prop: "shuruq", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "dhuhr", prefKey: "dhuhr", name: "صلاة الظهر", source: "pt", prop: "dhuhr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "asr", prefKey: "asr", name: "صلاة العصر", source: "pt", prop: "asr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "maghrib", prefKey: "maghrib", name: "صلاة المغرب", source: "pt", prop: "maghrib", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "isha", prefKey: "isha", name: "صلاة العشاء", source: "pt", prop: "isha", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "layl", prefKey: "nightPrayer", name: "صلاة الليل", source: "sunnah", prop: "nightPrayer", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "imsak", prefKey: "imsak", recTopicStationId: "imsak_rec", name: "الإمساك", source: "fasting", prop: "fajr", offsetMinutes: -10, isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "iftar", prefKey: "iftar", recTopicStationId: "iftar_rec", name: "الإفطار", source: "fasting", prop: "maghrib", offsetMinutes: 0, isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "nafila_fajr", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة الفجر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_dhuhr", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة الظهر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_asr", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة العصر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_maghrib", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة المغرب", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "watira", prefKey: "nawafil", topicStationId: "nawafil", name: "صلاة الوتيرة", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "deeds", prefKey: "extraStations", name: "الأعمال المستحبة", source: "deeds", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "hijri_occasion", prefKey: "hijriOccasions", name: "المناسبات الهجرية", source: "hijri", isAdhan: false, supportsPreAlert: false })
]);

function getDeedSlotMinute(ms) {
  return Math.floor(Math.round(ms / 1000) / 60);
}

function getDeedSlotKey(fireDateOrMs) {
  const ms = fireDateOrMs instanceof Date ? fireDateOrMs.getTime() : Number(fireDateOrMs);
  if (!Number.isFinite(ms)) return "";
  return String(getDeedSlotMinute(ms));
}

function resolveTimedDeedFireTimesForItem(it, pt, sunnah, { matchDay = true, matchNight = true, civilDow = null, nightDow = null, dayHijri = null, nextNightHijri = null } = {}) {
  const ew = it?.execution_window;
  if (!ew || !pt) return [];
  const out = [];
  visitTimedDeedFireTimesMs(
    it,
    ew,
    pt,
    sunnah,
    matchDay,
    matchNight,
    civilDow,
    nightDow,
    (_item, fireMs, slotMin, triggerKey, isNight) => {
      const date = new Date(fireMs);
      if (!isValidDateObj(date)) return;
      const slotKey = String(slotMin);
      out.push({ time: date, slotKey, triggerKey: String(triggerKey || slotKey), isNight: Boolean(isNight) });
    },
    true,
    dayHijri,
    nextNightHijri
  );
  return out;
}

function visitTimedDeedFireTimesMs(it, ew, pt, sunnah, matchDay, matchNight, civilDow, nightDow, onTrigger, includeMeta = false, dayHijri = null, nextNightHijri = null) {
  visitExecutionWindowFireTimesMs(
    ew,
    pt,
    sunnah,
    { matchDay, matchNight, civilDow, nightDow, dayHijri, nextNightHijri },
    (fireMs, triggerKey, isNight) => {
      if (!Number.isFinite(fireMs)) return;
      const slotMin = getDeedSlotMinute(fireMs);
      if (includeMeta) onTrigger(it, fireMs, slotMin, triggerKey, isNight);
      else onTrigger(it, fireMs, slotMin);
    }
  );
}

function traverseTimedDeedTriggersForDay(dayOpts, onTrigger, includeMeta = false, onItemDone = null) {
  if (!dayOpts || typeof onTrigger !== "function") return;
  const { items, schedule, dayHijri, nextNightHijri, civilDow, dayMonthLen, nightMonthLen } = dayOpts;
  if (!Array.isArray(items) || !items.length || !schedule?.pt) return;
  const pt = schedule.pt;
  const sunnah = schedule.sunnah || null;
  const nightDow = Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null;
  const [resolvedDayMLen, resolvedNightMLen] = resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen);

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
      onTrigger,
      includeMeta,
      dayHijri,
      nextNightHijri
    );
    if (onItemDone) onItemDone(it);
  }
}

function visitTimedDeedTriggersForDay(dayOpts, onTrigger) {
  traverseTimedDeedTriggersForDay(dayOpts, onTrigger, false);
}

function resolveTimedDeedInstancesForDay(dayOpts) {
  const out = [];
  let itemStartIdx = 0;
  traverseTimedDeedTriggersForDay(
    dayOpts,
    (it, fireMs, slotMin, triggerKey, isNight) => {
      const date = new Date(fireMs);
      if (!isValidDateObj(date)) return;
      const slotKey = String(slotMin);
      out.push({
        id: it.id,
        title: it.title,
        time: date,
        slotKey,
        triggerKey: String(triggerKey || slotKey),
        isNight: Boolean(isNight),
        multiTrigger: false
      });
    },
    true,
    () => {
      if (out.length - itemStartIdx > 1) {
        for (let j = itemStartIdx; j < out.length; j++) out[j].multiTrigger = true;
      }
      itemStartIdx = out.length;
    }
  );
  return out;
}

const PUSH_SYNC_SCHEMA_VERSION = 5;
const PUSH_SYNC_SIG_PREFIX = `v${PUSH_SYNC_SCHEMA_VERSION}|`;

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
  const cleanName = typeof stationName === "string" ? stationName.trim() : "";
  const alertKind = resolveAlertKind(stationId, { isPreAlert: pre, isHijriOccasion, fastingType });
  const title = pre
    ? formatNotificationTitle(cleanName ? `تذكير قبل ${cleanName}` : "تذكير قبل الصلاة")
    : formatNotificationTitle(cleanName);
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
    title: formatNotificationTitle(cleanTitle || "الأعمال المستحبة"),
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
  if (effective.enabled === false) return "off";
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

export {
  buildSwAlertScheduleBase,
  loadAlertPrefs,
  setAutoSyncedOptionalAlerts,
  ADHAN_CLIPS,
  resolveAdhanClipUrl,
  openAdhanAudioCache,
  isAdhanClipCached,
  PUSH_STATE_STORAGE_KEY,
  getStoredWebPushState,
  saveStoredWebPushState,
  buildWebPushStateRecord,
  resolveNextPreviousFcmToken,
  reconcileRotatedWebPushState,
  buildTopicName,
  resolveTopicStationId,
  EXCUSED_MUTE_STATION_IDS,
  VALID_PRE_ALERT_OFFSETS,
  normalizePushHijriOffset,
  HIJRI_OCCASION_TITLE,
  formatNotificationTitle,
  isClockStandaloneTimedDeed,
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  hasHijriOccasionForPair,
  resolveHijriOccasionsForDay,
  buildHijriOccasionNotificationPayload,
  NAWAFIL_ALERT_STATION_IDS,
  NAWAFIL_TIMED_DEED_IDS,
  REMOVED_PUSH_STATION_IDS,
  resolveTimedDeedAlertTarget,
  PUSH_STATIONS,
  getDeedSlotKey,
  resolveTimedDeedPhaseMatch,
  resolveTimedDeedFireTimesForItem,
  resolveTimedDeedInstancesForDay,
  visitTimedDeedTriggersForDay,
  PUSH_SYNC_SCHEMA_VERSION,
  PUSH_SYNC_SIG_PREFIX,
  DIRECT_ALERT_PREF_MAP,
  resolveAlertKind,
  buildStationNotificationCopy,
  buildTimedDeedNotificationCopy,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
};
