// Alert, Adhan audio cache, and Web Push preference helpers.
import {
  state,
  coreHooks,
  lazyHooks,
  ALERT_PREFS_KEY,
  FIRED_ALERTS_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  isPlainRecord,
  safeGetStorageItem,
  readLocalStorageJson,
  writeLocalStorageJson,
  invalidateStorageCacheKey,
  notifyBackupDataChanged,
  loadTimerFilters
} from "./state.js";

const ALERT_CATCHUP_MS = 5 * 60 * 1000;
const OBLIGATORY_ALERT_SOUND_KEYS = Object.freeze(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
const LOCKED_OBLIGATORY_ALERT_KEYS = Object.freeze(["fajr", "dhuhr", "maghrib"]);
const ALERT_PREFS_DEFAULTS_VERSION = 5;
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
  nightPrayer: false,
  nawafil: false,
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

const ALERT_BOOL_KEYS = ["enabled", "fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar", "nightPrayer", "nawafil", "extraStations", "hijriOccasions"];
const AUTO_SYNC_ALERT_KEYS = Object.freeze(["shuruq", "asr", "isha", "nightPrayer", "nawafil", "extraStations", "hijriOccasions"]);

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

function buildSwAlertPrefs(rawPrefs) {
  const prefs = normalizeAlertPrefs(rawPrefs);
  const swAlertPrefs = { enabled: prefs.enabled !== false };
  for (const key of ALERT_BOOL_KEYS) {
    if (key !== "enabled") swAlertPrefs[key] = Boolean(prefs[key]);
  }
  return swAlertPrefs;
}

function buildSwAlertScheduleBase(rawPrefs, {
  dayKey = "",
  validDayKeys = null,
  timezone = "",
  updatedAt = Date.now(),
  stations = [],
  ...extra
} = {}) {
  const prefs = normalizeAlertPrefs(rawPrefs);
  const swAlertPrefs = buildSwAlertPrefs(prefs);
  const alertsEnabled = swAlertPrefs.enabled;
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

const ADHAN_AUDIO_CACHE = "amli-audio-v2";
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
});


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

const PUSH_STATE_STORAGE_KEY = "mafatih_web_push_v1";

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

function buildWebPushStateRecord({
  fcmToken = "",
  bucketId = "",
  bucketProof = "",
  topics = [],
  sig = "",
  endpoint = "",
  vapidPublicKey = "",
  updatedAt = 0
} = {}) {
  return {
    fcmToken: typeof fcmToken === "string" ? fcmToken : "",
    bucketId: typeof bucketId === "string" ? bucketId : "",
    ...(typeof bucketProof === "string" && bucketProof ? { bucketProof } : {}),
    topics: Array.isArray(topics) ? topics.filter(t => typeof t === "string" && t) : [],
    sig: typeof sig === "string" ? sig : "",
    ...(typeof endpoint === "string" && endpoint ? { endpoint } : {}),
    ...(typeof vapidPublicKey === "string" && vapidPublicKey ? { vapidPublicKey } : {}),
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
  const nextState = buildWebPushStateRecord({
    fcmToken: msg.fcmToken,
    bucketId: typeof msg.bucketId === "string" && (msg.bucketId || !isIncomplete) ? msg.bucketId : (stored?.bucketId || ""),
    bucketProof: (typeof msg.bucketProof === "string" && msg.bucketProof) ? msg.bucketProof : (stored?.bucketProof || ""),
    topics: rawTopics,
    sig: isIncomplete ? "" : (typeof resolveSig === "function" ? (resolveSig(msg) || "") : ""),
    endpoint: (typeof msg.endpoint === "string" && msg.endpoint) ? msg.endpoint : (stored?.endpoint || ""),
    vapidPublicKey: (typeof msg.vapidPublicKey === "string" && msg.vapidPublicKey) ? msg.vapidPublicKey : (stored?.vapidPublicKey || ""),
    updatedAt: msgUpdatedAt
  });
  writeLocalStorageJson(PUSH_STATE_STORAGE_KEY, nextState);
  return true;
}

function mergeSwFiredAlertTagsFallback(tags) {
  if (!Array.isArray(tags) || !tags.length) return;
  invalidateStorageCacheKey(FIRED_ALERTS_KEY);
  const existing = readLocalStorageJson(FIRED_ALERTS_KEY, {});
  const next = (existing && typeof existing === "object" && !Array.isArray(existing)) ? { ...existing } : {};
  if (!state.firedToday || typeof state.firedToday !== "object") state.firedToday = {};
  let changed = false;
  for (let i = 0; i < tags.length; i++) {
    const tag = typeof tags[i] === "string" ? tags[i].trim() : "";
    if (!tag) continue;
    if (!state.firedToday[tag]) { state.firedToday[tag] = true; changed = true; }
    if (!next[tag]) { next[tag] = true; changed = true; }
  }
  if (changed) writeLocalStorageJson(FIRED_ALERTS_KEY, next);
}

if (!state.alertPrefs) state.alertPrefs = loadAlertPrefs();
coreHooks.normalizeAlertPrefs = normalizeAlertPrefs;
coreHooks.buildSwAlertScheduleBase = buildSwAlertScheduleBase;

export {
  ALERT_CATCHUP_MS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  LOCKED_OBLIGATORY_ALERT_KEYS,
  ALERT_PREFS_DEFAULTS_VERSION,
  VALID_PRE_ALERT_MINUTES,
  AUTO_SYNC_ALERT_KEYS,
  normalizeAlertPrefs,
  buildSwAlertPrefs,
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
  buildWebPushStateRecord,
  reconcileRotatedWebPushState,
  mergeSwFiredAlertTagsFallback
};
