// Alert, Adhan audio cache, and Web Push preference helpers.
import {
  state,
  coreHooks,
  lazyHooks,
  ALERT_PREFS_KEY,
  ALERT_CATCHUP_MS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  LOCKED_OBLIGATORY_ALERT_KEYS,
  ALERT_PREFS_DEFAULTS_VERSION,
  DEFAULT_ALERT_PREFS,
  VALID_PRE_ALERT_MINUTES,
  VALID_ALERT_SOUND_MODES,
  ALERT_BOOL_KEYS,
  AUTO_SYNC_ALERT_KEYS,
  normalizeAlertPrefs,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  isPlainRecord,
  safeGetStorageItem,
  safeRemoveStorageItem,
  readLocalStorageJson,
  writeLocalStorageJson,
  notifyBackupDataChanged,
  loadTimerFilters,
  createCachedCacheOpener
} from "./state.js";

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

function autoEnableAlertsForOptionalOptions(alertKeys) {
  return setAutoSyncedOptionalAlerts(alertKeys, true);
}

function autoDisableAlertsForOptionalOptions(alertKeys) {
  return setAutoSyncedOptionalAlerts(alertKeys, false);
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
  const candidatePrevToken = (typeof msg.previousFcmToken === "string" && msg.previousFcmToken)
    || (typeof stored?.previousFcmToken === "string" && stored.previousFcmToken)
    || (stored?.fcmToken && stored.fcmToken !== msg.fcmToken ? stored.fcmToken : "");
  const nextPrevToken = (!isIncomplete && hasFreshProof)
    ? ""
    : (candidatePrevToken && candidatePrevToken !== msg.fcmToken ? candidatePrevToken : "");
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

if (!state.alertPrefs) state.alertPrefs = loadAlertPrefs();
coreHooks.normalizeAlertPrefs = normalizeAlertPrefs;
coreHooks.buildSwAlertScheduleBase = buildSwAlertScheduleBase;

export {
  ALERT_CATCHUP_MS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  LOCKED_OBLIGATORY_ALERT_KEYS,
  ALERT_PREFS_DEFAULTS_VERSION,
  DEFAULT_ALERT_PREFS,
  VALID_PRE_ALERT_MINUTES,
  VALID_ALERT_SOUND_MODES,
  ALERT_BOOL_KEYS,
  AUTO_SYNC_ALERT_KEYS,
  normalizeAlertPrefs,
  buildSwAlertScheduleBase,
  loadAlertPrefs,
  autoEnableAlertsForOptionalOptions,
  autoDisableAlertsForOptionalOptions,
  ADHAN_CLIPS,
  resolveAdhanClipUrl,
  openAdhanAudioCache,
  isAdhanClipCached,
  PUSH_STATE_STORAGE_KEY,
  getStoredWebPushState,
  saveStoredWebPushState,
  buildWebPushStateRecord,
  reconcileRotatedWebPushState
};
