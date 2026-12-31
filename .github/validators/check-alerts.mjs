/**
 * Unified Alerts & Web Push Validator (Schedule + Audio + Notification UI + Web Push Worker).
 * Merges check-alerts-schedule.mjs, check-alerts-audio.mjs, and check-web-push.mjs.
 */
import { DatabaseSync } from "node:sqlite";
import {
  runCli, readText, repoPath, createAssert, runSourceChecks, withPatched,
  withMockEnv, withWorshipEnv, createMockDocument, createMockEventTarget, createMockServiceWorker, createMockStorage, createMockCaches, createFakeFrameScheduler, createFakeTimerScheduler, createNotificationMockDocument, installMockNotification, loadSwSandbox, runInVmSandbox, jsonResponse, flushMicrotasks, createDeferred, createFakeDateClass, BAGHDAD_COORDS, BAGHDAD_LOCATION, BAGHDAD_TZ
} from "./lib/harness.mjs";
import { buildTimedDeedsManifest, buildStandaloneTimedDeedRules } from "./build-catalog.mjs";
import TzDate from "../../assets/js/tz-calc.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import "../../assets/js/worship-history.js";
import { HIJRI_INTL, monthLen, resolveHijriCivilDate, computeImsakStart, computeShuruqStart, computeNafilahStartTimes, STANDALONE_TIMED_DEED_RULES, collectPassiveAlertTimestamps } from "../../assets/js/tz-calc.js";
import { ALERT_CATCHUP_MS, normalizeAlertPrefs, buildSwAlertScheduleBase, loadAlertPrefs, reconcileRotatedWebPushState, resolveAdhanClipUrl } from "../../assets/js/alert-prefs.js";
import { onFirstUserInteraction, unlockGestureAudio, bindGestureAudioUnlock } from "../../assets/js/shell-dom.js";
import { state, coreHooks, lazyHooks, HIJRI_OFFSET_MIN, HIJRI_OFFSET_MAX, NAWAFIL_ALERT_STATION_IDS, LOCKED_OBLIGATORY_ALERT_KEYS, FIRED_ALERTS_KEY, invalidateStorageCacheKey, ALERT_PREFS_KEY, SHURUQ_TOGGLE_KEY, ASR_FADILA_TOGGLE_KEY, ISHA_OPT_TOGGLE_KEY, TIMER_FILTERS_STORAGE_KEY, EXCUSED_PAUSE_ACTIVE_KEY, WORSHIP_HISTORY_KEY, safeRemoveStorageItem, readExcusedPauseActive } from "../../assets/js/state.js";
import {
  EXCUSED_MUTE_STATION_IDS,
  normalizePushHijriOffset,
  buildHijriOccasionNotificationPayload,
  buildStationNotificationCopy,
  buildTimedDeedNotificationCopy,
  getReferencedAdhanClipIds,
  resolveAlertKind,
  resolveStationSoundMode,
  resolveTimedDeedAlertTarget,
  resolveTimedDeedInstancesForDay,
  resolveTimedDeedPhaseMatch
} from "../../assets/js/alert-rules.js";
import { isExcusedPauseActiveCached } from "../../assets/js/ui-helpers.js";
import {
  bootPage,
  isIosSafariBrowser,
  unlockAlertAudio,
  playAlertChime,
  playAdhanClip,
  stopAdhanPlayback,
  showPrayerNotification,
  handleAdhanBannerPlayClick,
  getNotifPermission,
  setNotifPermissionCache,
  schedulePostPaintIdleWork,
  markFirstPaintReady,
  syncSettingsCalcSummary,
  getCalcMethodMeta,
  applyCalcSettingsUpdate,
  DEFAULT_CALC_SETTINGS,
  getIslamicDayKey,
  syncHijriRollover,
  setWorshipDayExcused,
  setExcusedPauseActive,
  loadWorshipHistory,
  flushWorshipHistorySave,
  recordWorshipDhikr,
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible,
  triggerBackgroundAlertSync,
  getEffectiveAlertPrefs,
  hasActiveAlertAudio,
  shouldEagerLoadAlertSync,
  clearDeferredAlertTriggers,
  armGestureAudioUnlock,
  scheduleNextSunsetRollover,
  scheduleDeferredAlertPrefSync,
  flushDeferredAlertPrefSync,
  cancelDeferredAlertPrefSync,
  monthLen as coreAppMonthLen
} from "../../assets/js/core-app.js";
import { saveAlertPrefs, syncNotifBtn, syncAlertPrefsUI, handleAdhanAudioCached, bindAlertToggleContainer, updatePushStatusUI, retryWebPushSyncOnOnline, resetSettingsPushAutoSync, handleNotifDisableClick, handleNotifEnableClick } from "../../assets/js/notif-ui.js";
import { buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import {
  getAlertToneNotes,
  isAdhanPlaying,
  getAdhanBannerOwner,
  reconcileClearedAdhanLease,
  handlePlayAdhanTrigger,
  handleRemoteAdhanPlaying,
  playAdhanClip as playAdhanClipDirect,
  cacheAdhanClip,
  isAdhanClipCached,
  pruneUnusedAdhanCache
} from "../../assets/js/adhan-audio.js";
import {
  CLOCK_STANDALONE_DEED_IDS,
  CURRENT_SCHEDULE_SCHEMA_VERSION,
  D1_BULK_INSERT_MAX_BYTES,
  D1_BULK_INSERT_MAX_ROWS,
  D1_REPLENISH_BATCH_STMTS,
  D1_SCHEMA_INIT_SQL,
  DAILY_REPLENISH_CRON,
  INACTIVE_BUCKET_RETENTION_SEC,
  MAX_D1_QUERIES_PER_INVOCATION,
  MAX_DUE_ROWS_PER_RUN,
  MAX_STALE_SEC,
  MAX_SUBREQUESTS_PER_INVOCATION,
  MAX_WAIT_MS,
  PRECOMPUTE_HORIZON_DAYS,
  REPLENISH_BUCKET_LIMIT,
  REPLENISH_MAX_BUCKET_DAYS_PER_RUN,
  REPLENISH_MAX_ROWS_PER_RUN,
  SENDING_LEASE_SEC,
  STALE_BUCKET_RETENTION_SEC,
  buildBudgetedBucketScheduleStatements,
  buildPruneEmptyBucketsStatements,
  buildFcmTopicMessageBody,
  buildPushNotificationPayload,
  chunkJsonArrayRows,
  claimDueSchedules,
  computeBucketId,
  computeIncrementalStartDayOffset,
  createSubrequestBudget,
  dispatchDueSchedules,
  ensureD1Schema,
  executeD1Batches,
  fetchFcmTokenTopics,
  filterClockStandaloneDeeds,
  formatLocalTimeArabic,
  getFcmAccessToken,
  hashSubscriberToken,
  invalidateFcmAccessToken,
  isD1SchemaError,
  mutateFcmTopicMembership,
  normalizeBucketInput,
  parseServiceAccount,
  quantizeCoord,
  refreshFcmAccessTokenIfBudgeted,
  replenishAndCleanupSchedules,
  resetFcmTokenCache,
  resolveStaleDisabledTopics,
  resolveSubscribedTopics,
  runWithFcm401Retry,
  signBucketProof,
  signGoogleServiceAccountJwt,
  trimRowsToCivilDayBudget,
  updateFcmTopicSubscriptions,
  utf8ByteLength
} from "../../worker/core.js";
import {
  TIMED_DEEDS_CATALOG,
  precomputeBucketSchedules,
  serializeDeedSlotChunks
} from "../../worker/precompute.js";
import * as workerEntryModule from "../../worker/index.js";
import { STANDALONE_TIMED_DEEDS } from "../../assets/js/timed-deeds-manifest.js";
import { PUSH_STATE_STORAGE_KEY, getStoredWebPushState } from "../../assets/js/alert-prefs.js";
import { ADHAN_LEASE_KEY, readAdhanLease, writeAdhanLease } from "../../assets/js/state.js";
import {
  PUSH_SYNC_SCHEMA_VERSION,
  buildExcusedWindows,
  buildPushSyncSignatureFromInputs,
  buildSwSchedulePayload,
  checkStationNotifications,
  collectAlertStationsFromList,
  fetchPushConfig,
  hydrateFiredAlertsFromSwCache,
  onForegroundLifecycle,
  reconcileRotatedPushSubscription,
  rehydrateFiredAlertsFromStorage,
  resetForegroundHydrationState,
  resetPushClientSessionCache,
  runForegroundAlertCycle,
  runForegroundAlertCycleFromState,
  scheduleNextStationAlert,
  saveFiredAlerts,
  syncWebPushSubscription,
  unsubscribeWebPush,
  urlBase64ToUint8Array
} from "../../assets/js/alert-sync.js";

const AstroEngine = PrayerTiming;
const workerHandler = workerEntryModule.default;
const SW_SOURCE = readText("sw.js");

function createAlertAssert(name) {
  const { errors, assert } = createAssert();
  const eq = (actual, expected, msg) => assert(actual === expected, `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  const jsonEq = (actual, expected, msg) => assert(JSON.stringify(actual) === JSON.stringify(expected), `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  const match = (obj, spec, msg) => {
    for (const [k, exp] of Object.entries(spec)) {
      const val = obj?.[k];
      if (!(typeof exp === "function" ? exp(val, obj) : val === exp)) {
        errors.push(`${msg}: ${k} mismatch (got ${JSON.stringify(val)}, obj=${JSON.stringify(obj)})`);
        return false;
      }
    }
    return true;
  };
  const hasAll = (coll, items, msg) => {
    const missing = items.filter(x => (typeof coll === "string" || Array.isArray(coll) ? !coll.includes(x) : !coll?.has?.(x)));
    if (missing.length) errors.push(`${msg} (missing=${JSON.stringify(missing)})`);
  };
  const lacksAll = (coll, items, msg) => {
    const present = items.filter(x => (typeof coll === "string" || Array.isArray(coll) ? coll.includes(x) : coll?.has?.(x)));
    if (present.length) errors.push(`${msg} (unexpected=${JSON.stringify(present)})`);
  };
  const finish = summary => ({ name, ok: errors.length === 0, errors, summary });
  return { errors, assert, eq, jsonEq, match, hasAll, lacksAll, finish };
}

function createWaitUntilCtx(extra = {}, onWaitUntil = null) {
  const promises = [];
  return {
    ...extra,
    promises,
    waitUntil(p) {
      if (onWaitUntil) onWaitUntil(p);
      promises.push(p);
    },
    flush: () => Promise.all(promises)
  };
}

async function persistBucketSchedules(
  db,
  bucketId,
  rows,
  scheduleThroughUtc,
  nowSec = Math.floor(Date.now() / 1000),
  { d1Budget = null, scheduleSchemaVersion = null } = {}
) {
  const { stmts } = buildBudgetedBucketScheduleStatements(db, bucketId, rows, scheduleThroughUtc, Infinity, nowSec, { scheduleSchemaVersion });
  await executeD1Batches(db, stmts, D1_REPLENISH_BATCH_STMTS, { d1Budget });
  return rows.length;
}

function createMockSwClient(url, actions, { navPrefix = "navigate:" } = {}) {
  return {
    url,
    async navigate(u) { actions.push(`${navPrefix}${u}`); return this; },
    async focus() { actions.push("focus"); return this; },
    postMessage(m) { actions.push(`msg:${m?.type}`); }
  };
}

async function runSwClickScenario(clients, notifData, { origin = "https://amli.example", action } = {}) {
  const openedUrls = [];
  const sw = loadSwSandbox(SW_SOURCE, {
    origin,
    clients,
    onOpenWindow: async url => { openedUrls.push(url); return { url }; }
  });
  await sw.dispatchClick(notifData, { action });
  return { openedUrls, sw };
}

async function runSwClickTable(cases) {
  for (const tc of cases) {
    const actionLists = [];
    const clients = (tc.clients || []).map(c => {
      if (typeof c === "string") {
        const actions = [];
        actionLists.push(actions);
        return createMockSwClient(c, actions, { navPrefix: tc.navPrefix || "navigate:" });
      }
      return c;
    });
    const res = await runSwClickScenario(clients, tc.data, tc.opts);
    tc.check(res, actionLists);
  }
}

async function readAlertCacheJson(sb, key, origin = "https://example.com") {
  const cache = await sb.store.caches.open("amli-alerts-v2");
  const resp = await cache.match(`${origin}/${key}`);
  return resp ? await resp.json() : null;
}

async function runSwRotationTable(cases) {
  for (const tc of cases) {
    const res = await runSwRotationScenario(tc.scenario);
    await tc.check(res);
  }
}

function createMockAudioClass(options = {}) {
  const { onCreate, onPlay, onPause } = options;
  return class MockAudio {
    constructor(url) {
      this.src = url;
      this.paused = true;
      this.currentTime = 0;
      if (typeof onCreate === "function") onCreate(this, url);
    }
    play() {
      if (typeof onPlay === "function") {
        const res = onPlay(this);
        this.paused = false;
        if (res && typeof res.then === "function") {
          return res.catch(err => {
            this.paused = true;
            throw err;
          });
        }
        return res;
      }
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      if (typeof onPause === "function") onPause(this);
    }
  };
}

function createMockAudioContextClass(options = {}) {
  const { initialState, keepSuspended = false, asyncResume = false, onResume, onCreateOscillator, onOscillatorStart, onFrequencySet } = options;
  return class MockAudioContext {
    constructor() {
      if (initialState !== undefined) this.state = initialState;
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      if (typeof onResume === "function") onResume(this);
      if (asyncResume) {
        return Promise.resolve().then(() => {
          if (!keepSuspended && this.state === "suspended") this.state = "running";
          if (typeof options.onResumeResolved === "function") options.onResumeResolved(this);
        });
      }
      if (!keepSuspended && this.state === "suspended") this.state = "running";
      return Promise.resolve();
    }
    createOscillator() {
      if (typeof onCreateOscillator === "function") onCreateOscillator(this);
      return {
        type: "sine",
        frequency: {
          setValueAtTime(f, t) { if (typeof onFrequencySet === "function") onFrequencySet(f, t); },
          exponentialRampToValueAtTime() {}
        },
        connect() {},
        start() { if (typeof onOscillatorStart === "function") onOscillatorStart(); },
        stop() {}
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {}
      };
    }
  };
}

function installMockAudio(setGlobal, options = {}, { href = "https://amli.local/index.html", attachToWindow = false } = {}) {
  const AudioClass = typeof options === "function" ? options : createMockAudioClass(options);
  setGlobal("Audio", AudioClass);
  if (attachToWindow && globalThis.window) globalThis.window.Audio = AudioClass;
  else setGlobal("window", { location: { href }, Audio: AudioClass });
  return AudioClass;
}

function installMockAudioContext(setGlobal, options = {}, { href = "https://amli.local/index.html", attachToWindow = false } = {}) {
  const AudioCtxClass = typeof options === "function" ? options : createMockAudioContextClass(options);
  setGlobal("AudioContext", AudioCtxClass);
  if (attachToWindow && globalThis.window) globalThis.window.AudioContext = AudioCtxClass;
  else setGlobal("window", { location: { href }, AudioContext: AudioCtxClass });
  return AudioCtxClass;
}

const REAL_SET_TIMEOUT = globalThis.setTimeout;
const sleepReal = ms => new Promise(r => REAL_SET_TIMEOUT(r, ms));

function inspectReplenishWriteBatches(db) {
  const isBulkBucketUpdateSql = s => s.startsWith("UPDATE push_buckets") && s.includes("FROM json_each(?)");
  const writeBatches = db.stats.batchSqls.slice(1);
  const bucketUpdatesCount = writeBatches.reduce((acc, sqlList) => acc + sqlList.filter(isBulkBucketUpdateSql).length, 0);
  const atomicBucketsOk = writeBatches.every(sqlList =>
    sqlList.length > 0 &&
    sqlList.length <= D1_REPLENISH_BATCH_STMTS &&
    (
      isBulkBucketUpdateSql(sqlList[sqlList.length - 1]) ||
      sqlList.every(s => s.startsWith("INSERT INTO push_schedules"))
    )
  );
  return { writeBatches, bucketUpdatesCount, atomicBucketsOk };
}

function makeMockMp3Response(url, label = "mock-mp3", extra = {}) {
  return {
    ok: true,
    status: 200,
    redirected: false,
    url,
    headers: new Headers({ "content-type": "audio/mpeg" }),
    ...extra,
    clone() { return makeMockMp3Response(url, label, extra); },
    async blob() { return new Blob([label], { type: "audio/mpeg" }); },
    async arrayBuffer() { return new TextEncoder().encode(label).buffer; }
  };
}

function applyCityState(coords, cityAr, countryAr, tz, opts = {}) {
  state.coords = { ...coords };
  state.location = { ...coords, cityAr, countryAr, tz, source: opts.source || "manual" };
  if (opts.cityTimeZone !== undefined) state.cityTimeZone = opts.cityTimeZone;
  else if (opts.withCityTimeZone) state.cityTimeZone = tz;
  if (opts.calcSettings !== undefined) {
    state.calcSettings = opts.calcSettings === "default"
      ? { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}) } }
      : opts.calcSettings;
  }
  if (opts.firedToday !== undefined) state.firedToday = opts.firedToday;
  if (opts.clearStorage) opts.clearStorage.clear();
  if (opts.alertPrefs !== undefined) state.alertPrefs = opts.savePrefs ? saveAlertPrefs(opts.alertPrefs) : opts.alertPrefs;
  if (opts.hijriOffset !== undefined) state.hijriOffset = opts.hijriOffset;
  if (opts.showShuruq !== undefined) state.showShuruq = opts.showShuruq;
  if (opts.showAsrFadila !== undefined) state.showAsrFadila = opts.showAsrFadila;
  if (opts.showIshaOpt !== undefined) state.showIshaOpt = opts.showIshaOpt;
  if (opts.clearWorshipCache) worshipCache.key = "";
}

async function runSwScheduleCheck(schedule, nowMs, { origin = "https://amli.app", checkOpts } = {}) {
  const { store, shownNotifs, seedCache, result: checkFn } = loadSwSandbox(SW_SOURCE, {
    origin,
    evalSuffix: ";checkScheduledAlertsInSw;"
  });
  const cache = await seedCache("amli-alerts-v2", [
    [`${origin}/__prayer_schedule__.json`, jsonResponse(schedule)]
  ]);
  const firedCount = checkOpts ? await checkFn(nowMs, checkOpts) : await checkFn(nowMs);
  const shown = shownNotifs.map(n => ({ title: n.title, ...n.opts, opts: n.opts }));
  return { firedCount, shown, shownNotifs, store, cache, checkFn };
}


function createSwPushScenario({ origin = "https://amli.example", clients, clientIds, ...rest } = {}) {
  const clientMsgs = new Map();
  let resolvedClients = clients;
  if (!resolvedClients && Array.isArray(clientIds)) {
    resolvedClients = clientIds.map(spec => {
      const c = typeof spec === "string" ? { id: spec } : spec;
      const msgs = [];
      clientMsgs.set(c.id, msgs);
      return {
        url: `${origin}/`,
        focus: async function () { return this; },
        ...c,
        postMessage(m) { msgs.push(m); }
      };
    });
  }
  const sw = loadSwSandbox(SW_SOURCE, {
    origin,
    ...(resolvedClients ? { clients: resolvedClients } : {}),
    ...rest
  });
  return { ...sw, sw, clientMsgs };
}

const buildCoreSlice = now => {
  worshipCache.key = "";
  return buildWorshipStations(now).filter(s => s?.isCore);
};

const ALERT_SOURCE_CHECKS = [
  {
    file: "assets/js/state.js",
    mustInclude: [
      ['const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";', "ALERT_PREFS_KEY must remain mafatih_alert_prefs_v1"]
    ]
  },
  {
    file: "assets/js/shell-dom.js",
    mustInclude: [
      ['id="notifPopover"', "shell-dom.js must inject #notifPopover"],
      'id="notifManageSettingsLink"',
      'id="notifDisableBtn"'
    ],
    mustExclude: [
      ['id="notifAudioNote"', "shell-dom.js must inject #notifPopover without verbose #notifAudioNote"],
      'id="notifDefaultLocWarn"', 'id="notifEnableBtn"',
      "notifPrayersDisclosure", "alertToggleFajr", "alertSoundSelect", "alertSoundPreviewBtn"
    ]
  },
  {
    file: "settings.html",
    mustInclude: [
      ['id="alertTestNotifBtn"', "settings.html must include #alertTestNotifBtn"],
      ...[
        "settingsAlertsCard", "settingsNotifStateBadge", "settingsNotifEnableBtn", "settingsNotifDisableBtn",
        "notifMenuWrap", "settingsNotifRecoverySteps", "alertToggleFajr", "alertToggleShuruq", "alertToggleDhuhr",
        "alertToggleAsr", "alertToggleMaghrib", "alertToggleIsha", "alertToggleImsak", "alertToggleNawafil",
        "alertToggleNightPrayer", "alertToggleHijriOccasions", "alertExtraStations", "alertPreOffsetSelect",
        "alertSoundSelect", "alertSoundPreviewBtn", "alertCacheStatus", "settingsCalcMethodRow",
        "settingsCalcMethodSummary", "settingsOpenCalcBtn"
      ].map(id => [`id="${id}"`, `settings.html must include #${id}`])
    ],
    mustExclude: [
      ...["settingsNotifStatusText", "settingsNotifAudioNote", "settingsNotifDefaultLocWarn", "settingsNotifPickCityBtn", "alertPerPrayerSounds", "alertToggleMidnight"]
        .map(id => [`id="${id}"`, `settings.html must NOT include removed #${id}`]),
      ...["fajr", "dhuhr", "asr", "maghrib", "isha"]
        .map(k => [`data-station-sound="${k}"`, `settings.html must NOT include removed select[data-station-sound="${k}"]`]),
      ["location-hub.js", "settings.html must keep location-hub.js lazy-loaded (not referenced in HTML)"]
    ]
  },
  {
    file: "assets/js/core-app.js",
    mustInclude: [
      ["function showPrayerNotification", "core-app.js must export shared showPrayerNotification"],
      "triggerBackgroundAlertSync({ now: rollNow, force: true })",
      "coreHooks.isWorshipCacheValid"
    ],
    mustExclude: [
      ['if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {\n        scheduleNextStationAlert', "core-app.js prayer toggle handler must not gate scheduleNextStationAlert on Notification.permission"],
      ['if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {\n      scheduleNextStationAlert', "core-app.js pre-alert offset handler must not gate scheduleNextStationAlert on Notification.permission"]
    ]
  },
  {
    file: "assets/js/notif-ui.js",
    mustInclude: [
      ["alertTestNotifBtn", "notif-ui.js must bind #alertTestNotifBtn"],
      ["playAdhanClip(soundMode, { fromUserGesture: true })", "notif-ui.js #alertSoundPreviewBtn must omit redundant stationName so preview uses clip.label directly"]
    ],
    mustExclude: [["stationName: ADHAN_CLIPS[soundMode].label", "notif-ui.js must not pass redundant clip label as stationName"]],
    mustMatch: [[/function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/, "notif-ui.js bindAlertToggleContainer must use closest?.('label') for M3 .sw markup"]]
  },
  {
    file: "assets/js/pages/times.js",
    mustInclude: [
      ['params.delete("focus")', "assets/js/pages/times.js must clean up ?focus=daily-deeds via params.delete"],
      ["replaceState", "assets/js/pages/times.js must use replaceState after ?focus=daily-deeds"],
      ["FOCUS_DAILY_DEEDS", "assets/js/pages/times.js must handle FOCUS_DAILY_DEEDS SW messages"]
    ],
    mustExclude: [["function showPrayerNotification", "times.js must reuse shared showPrayerNotification"]],
    mustMatch: [
      [/worshipBootState\.firstCardPaintDone\s*&&\s*coreStations\.length[\s\S]*?scheduleDeferredAlertSync\(\)/, "times.js renderWorshipTimes() must gate scheduleDeferredAlertSync() on worshipBootState.firstCardPaintDone and populated coreStations"],
      [/(?:params\.get\("focus"\)|focusVal)\s*===\s*"daily-deeds"/, "assets/js/pages/times.js must handle ?focus=daily-deeds"]
    ]
  },
  {
    file: "assets/js/alert-rules.js",
    mustInclude: [
      ['"/?focus=daily-deeds"', "assets/js/alert-rules.js must route Hijri occasion fallback alerts to '/?focus=daily-deeds'"]
    ]
  },
  {
    file: "assets/js/alert-sync.js",
    mustInclude: [
      ["resolveStationSoundMode", "alert-sync.js must use resolveStationSoundMode"],
      ["foregroundCycleGuard", "alert-sync.js must use foregroundCycleGuard"],
      ["worshipCache.alertSpecials && isWorshipCacheValid(now)", "alert-sync.js getAlertSpecialStations must validate isWorshipCacheValid(now) before returning cached alertSpecials"],
      ["buildHijriOccasionFocusUrl", "alert-sync.js must route Hijri occasion alerts via buildHijriOccasionFocusUrl"]
    ],
    mustExclude: [
      ["Notification.permission", "alert-sync.js must use cached getNotifPermission instead of direct Notification.permission reads"],
      ['"/calendar"', "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"],
      ["'/calendar'", "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"],
      ["ui-helpers.js", "assets/js/alert-sync.js must not import ui-helpers.js (read isExcusedPauseActiveCached from state.js)"]
    ]
  },
  {
    file: "assets/js/adhan-audio.js",
    mustInclude: [
      "getReferencedAdhanClipIds",
      "resolveStationSoundMode",
      ['class="btn btn-danger sl adhan-banner-btn" id="adhanStopBtn"', "adhan-audio.js #adhanStopBtn must use shared .btn.btn-danger styling"]
    ],
    mustExclude: [
      ["adhan-banner-stop", "adhan-audio.js must not reference removed .adhan-banner-stop class"],
      ["ensureOverlaysCss", "adhan-audio.js showAdhanBanner must not load overlays.min.css (.adhan-banner rules live in base.css)"]
    ]
  },
  {
    file: "assets/js/catalog-store.js",
    mustInclude: ["loadCatalogIndex", "loadCalendarSchedule"],
    mustExclude: ["scheduleColdCatalogPersist", "writeCatalogToIdb", "hydrateColdManifestHashesAsync"]
  },
  {
    file: "sw.js",
    mustInclude: [
      ["OBLIGATORY_ADHAN_STATION_IDS", "sw.js must restrict ?playAdhan= to obligatory prayer stations"],
      "let firedCacheQueue = Promise.resolve()",
      "enqueueFiredCacheOp",
      "Array.isArray(data.tags)",
      ["EXCUSED_MUTE_STATION_IDS.has(baseId)", "sw.js checkScheduledAlertsInSw must filter excusedMuted stations via EXCUSED_MUTE_STATION_IDS"]
    ],
    mustMatch: [
      [/const\s+EXCUSED_MUTE_STATION_IDS\s*=\s*new\s+Set\([^)]*['"]imsak['"]/, "sw.js must define EXCUSED_MUTE_STATION_IDS including 'imsak'"],
      [/function\s+resolveAlertClickUrl[\s\S]*?OBLIGATORY_ADHAN_STATION_IDS\.has\(stationId\)[\s\S]*?:\s*['"]\/['"]/, "sw.js resolveAlertClickUrl must keep using OBLIGATORY_ADHAN_STATION_IDS and return canonical '/' for non-adhan stations like imsak"]
    ]
  },
  {
    file: "assets/css/settings.css",
    mustInclude: [".notif-select-wrap", "padding-inline-end:36px", ".notif-toggle:has(input:disabled)", ".notif-toggle:has(input:checked:disabled) .sw"]
  },
  {
    file: "assets/js/pages/settings.js",
    mustInclude: ["openCalcSettingsModal", "#settingsOpenCalcBtn", "#settingsCalcMethodRow", "#settingsAlertsCard"],
    mustExclude: [["location-hub.js", "assets/js/pages/settings.js must keep location-hub.js lazy-loaded"]]
  },
  {
    file: "assets/js/location-hub.js",
    mustInclude: ["coreHooks.isDesktopViewport", "coreHooks.subscribeDesktopViewport", "locManualUserToggled"],
    mustMatch: [
      [/<button[^>]*id="calcSwitchToLocBtn"[^>]*>/, "#calcSwitchToLocBtn must exist in location-hub.js"],
      [/<button[^>]*id="calcSwitchToLocBtn"[^>]*>[\s\S]*?<span class="calc-preview-loc">[\s\S]*?<span class="sr-only">[^<]*تغيير الموقع الجغرافي[^<]*<\/span>[\s\S]*?<\/button>/, "#calcSwitchToLocBtn must keep visible .calc-preview-loc text before trailing .sr-only action context"],
      [/const\s+isManifestFileStale\s*=[\s\S]*?(?:typeof\s+coreHooks\.isManifestFileStale\s*===\s*["']function["']|coreHooks\.isManifestFileStale\?\.)[\s\S]*?false/, "location-hub.js must safely guard optional coreHooks.isManifestFileStale (defaulting to false)"],
      [/const\s+recordManifestFileHash\s*=[\s\S]*?(?:typeof\s+coreHooks\.recordManifestFileHash\s*===\s*["']function["']|coreHooks\.recordManifestFileHash\?\.)/, "location-hub.js must safely guard optional coreHooks.recordManifestFileHash"]
    ],
    mustNotMatch: [[/<button[^>]*id="calcSwitchToLocBtn"[^>]*aria-label=/, "#calcSwitchToLocBtn in location-hub.js must NOT use overriding aria-label (WCAG 2.5.3 Label in Name)"]]
  },
  {
    file: "assets/css/overlays.css",
    mustExclude: [".hub-tabs", ".hub-tab{"],
    mustMatch: [[/\.calc-preview-loc-btn\{[^}]*position:relative/, "assets/css/overlays.css .calc-preview-loc-btn must declare position:relative so .sr-only clips cleanly"]]
  },
  {
    file: "migrations/0004_push_schedules_covering_index.sql",
    msg: "migrations/0004_push_schedules_covering_index.sql must create covering index and drop superseded idx_push_schedules_bucket",
    mustInclude: ["idx_push_schedules_bucket_station", "(bucket_id, fire_at_utc, station_id)", "DROP INDEX IF EXISTS idx_push_schedules_bucket"]
  },
  {
    file: "migrations/0005_push_buckets_last_active_index.sql",
    msg: "migrations/0005_push_buckets_last_active_index.sql must create idx_push_buckets_last_active and drop idx_push_buckets_inactive",
    mustInclude: ["idx_push_buckets_last_active", "(last_active_utc, subscriber_count)", "DROP INDEX IF EXISTS idx_push_buckets_inactive"]
  },
  {
    file: "migrations/0007_prune_legacy_deeds_slot.sql",
    msg: "migrations/0007_prune_legacy_deeds_slot.sql must delete legacy non-Clock deeds_slot_% rows",
    mustInclude: ["DELETE FROM push_schedules", "station_id LIKE 'deeds_slot_%'"]
  },
  {
    file: "migrations/0008_push_buckets_schedule_schema_version.sql",
    mustInclude: [["ALTER TABLE push_buckets ADD COLUMN schedule_schema_version INTEGER NOT NULL DEFAULT 0", "migrations/0008_push_buckets_schedule_schema_version.sql must add schedule_schema_version column with DEFAULT 0"]]
  },
  {
    file: "migrations/0009_push_bucket_subscribers_covering_index.sql",
    msg: "migrations/0009_push_bucket_subscribers_covering_index.sql must recreate idx_push_bucket_subscribers_updated_at on (updated_at_utc, bucket_id) and create idx_push_bucket_subscribers_bucket_updated_at on (bucket_id, updated_at_utc)",
    mustInclude: [
      "DROP INDEX IF EXISTS idx_push_bucket_subscribers_updated_at",
      "idx_push_bucket_subscribers_updated_at",
      "(updated_at_utc, bucket_id)",
      "idx_push_bucket_subscribers_bucket_updated_at",
      "(bucket_id, updated_at_utc)"
    ]
  },
  {
    file: "migrations/0010_push_buckets_active_schema_index.sql",
    msg: "migrations/0010_push_buckets_active_schema_index.sql must create partial index idx_push_buckets_active_schema on push_buckets",
    mustInclude: [
      "idx_push_buckets_active_schema",
      "(schedule_schema_version, COALESCE(schedule_through_utc, ''))",
      "WHERE subscriber_count > 0"
    ]
  },
  {
    file: "migrations/0011_push_buckets_empty_scheduled_index.sql",
    msg: "migrations/0011_push_buckets_empty_scheduled_index.sql must create partial index idx_push_buckets_empty_scheduled on push_buckets",
    mustInclude: [
      "idx_push_buckets_empty_scheduled",
      "(bucket_id)",
      "WHERE subscriber_count <= 0 AND schedule_through_utc IS NOT NULL"
    ]
  },
  {
    file: "worker/index.js",
    msg: "handlePushSubscribe must read schedule_schema_version directly from push_buckets with an indexed EXISTS(has_future_pending) check and zero SELECT COUNT(*) scans",
    mustInclude: ["SELECT bucket_id, pre_offsets_json, schedule_through_utc, schedule_schema_version, EXISTS (SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND +status = 'pending' AND fire_at_utc >= ?) AS has_future_pending FROM push_buckets WHERE bucket_id = ?"],
    mustExclude: ["scheduled_station_count", "scheduled_deeds_count", "scheduled_nawafil_count", "scheduled_hijri_count", "SELECT COUNT(*)"]
  }
];

async function validateAlertsAudio() {
  const { errors, assert, finish } = createAlertAssert("alerts-audio");
  const {
    scheduleDeferredAlertSync,
    clearDeferredAlertTriggers
  } = await import("../../assets/js/pages/times.js");

  await withMockEnv(
    {
      preset: "alerts",
      storage: true,
      dom: createNotificationMockDocument({ page: "times" }),
      timers: true,
      globals: { caches: createMockCaches(true) },
      globalKeys: ["Audio", "AudioContext", "fetch", "requestAnimationFrame", "cancelAnimationFrame"],
      cleanup: stopAdhanPlayback
    },
    async ({ setGlobal, deleteGlobal, storage: ls, dom, timers: timerScheduler }) => {
      const setNavigator = value => setGlobal("navigator", value);
      const clearScheduledAlert = () => {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          coreHooks.scheduleNextStationAlert(new Date(), [], []);
        }
      };
      const mkPrefs = (overrides = {}) => ({ ...normalizeAlertPrefs({}), ...overrides });

      state.location = { name: "النجف", lat: 32.0, lon: 44.33, tz: "Asia/Baghdad", source: "city" };
      const activeTimers = timerScheduler.timers;

      // 0. Home page boot gate: shouldEagerLoadAlertSync (core-app.js) & scheduleDeferredAlertSync (times.js)
      assert(typeof shouldEagerLoadAlertSync === "function", "core-app.js must export shouldEagerLoadAlertSync");
      assert(typeof scheduleDeferredAlertSync === "function", "times.js must export scheduleDeferredAlertSync");

      const setPermForBootGate = (permState, idleTasks = null, { hasBeenActive = false, omitUserActivation = false } = {}) => {
        const mockWin = {
          location: { href: "https://amli.local/index.html" }
        };
        if (idleTasks) {
          mockWin.requestIdleCallback = (cb, opts) => {
            idleTasks.push({ cb, opts });
            return idleTasks.length;
          };
        }
        setNavigator(omitUserActivation ? {} : { userActivation: { hasBeenActive } });
        if (permState === "unsupported") {
          deleteGlobal("Notification");
          setGlobal("window", mockWin);
        } else {
          installMockNotification({ permission: permState, windowObj: mockWin });
        }
      };

      const bootPermStates = ["default", "denied", "granted", "unsupported"];

      // 0a & 0a2. Missing state.alertPrefs: cold unactivated -> true ONLY when granted; activated -> true across all states
      for (const permState of bootPermStates) {
        for (const hasBeenActive of [false, true]) {
          setGlobal("document", createMockDocument().doc);
          setPermForBootGate(permState, null, { hasBeenActive });
          state.alertPrefs = undefined;
          const expected = hasBeenActive || permState === "granted";
          assert(shouldEagerLoadAlertSync() === expected, `[${permState}] ${hasBeenActive ? "activated" : "cold unactivated"} shouldEagerLoadAlertSync with missing alertPrefs expected ${expected}, got ${shouldEagerLoadAlertSync()}`);
        }
      }

      // 0b. Matrix across default/denied/granted/unsupported for cold (unactivated) vs activated visits
      const COLD_GRANTED_ONLY = { default: false, denied: false, granted: true, unsupported: false };
      const ALL_TRUE = { default: true, denied: true, granted: true, unsupported: true };
      const ALL_FALSE = { default: false, denied: false, granted: false, unsupported: false };
      const bootCases = [
        { label: "default soft chime", prefs: mkPrefs({ enabled: true, soundMode: "soft", stationSoundModes: {} }), coldExpected: COLD_GRANTED_ONLY, activeExpected: ALL_TRUE },
        { label: "global adhan_najaf", prefs: mkPrefs({ enabled: true, soundMode: "adhan_najaf", stationSoundModes: {} }), coldExpected: COLD_GRANTED_ONLY, activeExpected: ALL_TRUE },
        { label: "soundMode=off without station overrides", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: {} }), coldExpected: COLD_GRANTED_ONLY, activeExpected: COLD_GRANTED_ONLY },
        { label: "soundMode=off with all-off station overrides", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: { fajr: "off", dhuhr: "off" } }), coldExpected: COLD_GRANTED_ONLY, activeExpected: COLD_GRANTED_ONLY },
        { label: "soundMode=off with per-station adhan override", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: { fajr: "adhan_najaf" } }), coldExpected: COLD_GRANTED_ONLY, activeExpected: ALL_TRUE },
        { label: "enabled=false overrides granted permission and active sound modes", prefs: mkPrefs({ enabled: false, soundMode: "adhan_najaf", stationSoundModes: { fajr: "adhan_najaf" } }), coldExpected: ALL_FALSE, activeExpected: ALL_FALSE }
      ];

      for (const tc of bootCases) {
        for (const permState of bootPermStates) {
          setGlobal("document", createMockDocument().doc);
          state.alertPrefs = tc.prefs;
          for (const [hasBeenActive, tag, expectedMap] of [[false, "cold", tc.coldExpected], [true, "activated", tc.activeExpected]]) {
            setPermForBootGate(permState, null, { hasBeenActive });
            const actual = shouldEagerLoadAlertSync();
            assert(actual === expectedMap[permState], `[${permState}] ${tag} shouldEagerLoadAlertSync (${tc.label}) expected ${expectedMap[permState]}, got ${actual}`);
          }
        }
      }

      // 0b2. Browser omitting navigator.userActivation falls back to local interaction tracking via onFirstUserInteraction
      {
        const noApiDoc = createMockDocument().doc;
        setGlobal("document", noApiDoc);
        setPermForBootGate("default", null, { omitUserActivation: true });
        state.alertPrefs = mkPrefs({ enabled: true, soundMode: "soft", stationSoundModes: {} });
        assert(shouldEagerLoadAlertSync() === false, "Missing navigator.userActivation must default to unactivated (false)");
        let fired = 0;
        onFirstUserInteraction(() => { fired++; });
        noApiDoc.dispatch("pointerdown");
        assert(fired === 1 && shouldEagerLoadAlertSync() === true, "Local interaction via onFirstUserInteraction must activate shouldEagerLoadAlertSync when navigator.userActivation is absent");
      }

      // 0c. scheduleDeferredAlertSync gates eager idle scheduling on permission/activation and defers cold active-audio visits to first user interaction or passive boundary arrival
      const savedCache = { ...worshipCache };
      await withMockEnv(
        {
          lazyHooks: { runForegroundAlertCycle: undefined },
          state: ["coords", "locationStatus", "stationsDayKey"],
          cleanup() {
            clearDeferredAlertTriggers();
            Object.assign(worshipCache, savedCache);
            setGlobal("document", dom.doc);
          }
        },
        async () => {
          const QUIET_BOOT_NOW_MS = Date.UTC(2026, 5, 15, 12, 15, 0);
          let fakeNowMs = QUIET_BOOT_NOW_MS;
          const ControlledDate = createFakeDateClass(() => fakeNowMs, { hasInstance: true });
          const resetWorshipCacheForBoot = () => {
            Object.assign(worshipCache, {
              baseKey: null, coreStations: null, stations: null, alertSpecials: null, baseTimes: null, nextBaseTimes: null,
              prevBaseTimes: null, nextTransitionMs: Infinity, validFromMs: -Infinity, key: null
            });
          };
          const prepBoot = ({ permState = "default", hasBeenActive = false, useRic = true, stations, prefs, resetCache = true } = {}) => {
            fakeNowMs = QUIET_BOOT_NOW_MS;
            clearDeferredAlertTriggers();
            if (resetCache) resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const idleTasks = [];
            const doc = createMockDocument().doc;
            setGlobal("document", doc);
            activeTimers.clear();
            if (stations !== undefined) state.stations = stations;
            if (prefs !== undefined) state.alertPrefs = prefs;
            setPermForBootGate(permState, useRic ? idleTasks : null, { hasBeenActive });
            return { idleTasks, doc };
          };
          const SOFT_PREFS = mkPrefs({ enabled: true, soundMode: "soft", stationSoundModes: {} });
          const futureMaghrib = (msOffset = 2 * 60 * 60 * 1000) => ({ id: "maghrib", name: "صلاة المغرب", time: new Date(fakeNowMs + msOffset), isCore: true });
          await withPatched(globalThis, { Date: ControlledDate }, async () => {
            resetWorshipCacheForBoot();
            // Negative cases must NOT schedule any idle task, timer, or interaction listener
            for (const nc of [
              { label: "enabled=false (granted)", permState: "granted", prefs: mkPrefs({ enabled: false, soundMode: "adhan_najaf" }) },
              { label: "soundMode=off (default)", permState: "default", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: {} }) },
              { label: "soundMode=off (denied)", permState: "denied", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: {} }) },
              { label: "soundMode=off (unsupported)", permState: "unsupported", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: {} }) }
            ]) {
              const { idleTasks, doc } = prepBoot({ permState: nc.permState, prefs: nc.prefs, resetCache: false });
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 0 && activeTimers.size === 0 && doc.listenerCount() === 0, `scheduleDeferredAlertSync must not schedule idle load or listeners for ${nc.label}`);
            }

            // Cold ungranted visits with active audio must arm one-time interaction listeners + 1 deduplicated boundary timer without eager idle load when next prayer is distant
            for (const ic of [
              { label: "cold default + soft", permState: "default", useRic: true, eventType: "pointerdown", prefs: SOFT_PREFS },
              { label: "cold denied + adhan_najaf", permState: "denied", useRic: true, eventType: "keydown", prefs: mkPrefs({ enabled: true, soundMode: "adhan_najaf", stationSoundModes: {} }) },
              { label: "cold unsupported + station override", permState: "unsupported", useRic: false, eventType: "click", prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: { maghrib: "adhan_najaf" } }) }
            ]) {
              const { idleTasks, doc: coldDoc } = prepBoot({ permState: ic.permState, useRic: ic.useRic, stations: [futureMaghrib()], prefs: ic.prefs });
              scheduleDeferredAlertSync();
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 0, `scheduleDeferredAlertSync (${ic.label}) must NOT schedule eager idle load when next prayer is distant`);
              assert(activeTimers.size === 1, `scheduleDeferredAlertSync (${ic.label}) must arm 1 deduplicated passive boundary timer (got ${activeTimers.size})`);
              const [boundaryTimerEntry] = Array.from(activeTimers.values());
              assert(boundaryTimerEntry.delay > 60 * 60 * 1000 && boundaryTimerEntry.delay <= 2 * 60 * 60 * 1000, `scheduleDeferredAlertSync (${ic.label}) boundary timer delay must target next prayer (~2h, got ${boundaryTimerEntry.delay})`);
              assert(coldDoc.listenerCount("pointerdown") === 1 && coldDoc.listenerCount("keydown") === 1 && coldDoc.listenerCount("click") === 1, `scheduleDeferredAlertSync (${ic.label}) must arm exactly 1 deduplicated listener set (got ${coldDoc.listenerCount()})`);

              coldDoc.dispatch(ic.eventType);
              assert(coldDoc.listenerCount() === 0, `scheduleDeferredAlertSync (${ic.label}) must remove all interaction listeners after ${ic.eventType}`);
              assert(idleTasks.length === 0, `scheduleDeferredAlertSync (${ic.label}) must defer idle scheduling until after interaction paint (quiet: true)`);
              const quietEntries = Array.from(activeTimers.entries()).filter(([, entry]) => entry.delay === 0);
              assert(quietEntries.length === 1, `scheduleDeferredAlertSync (${ic.label}) must queue 1 quiet post-interaction timer (got ${quietEntries.length})`);
              const [quietId, quietEntry] = quietEntries[0];
              activeTimers.delete(quietId);
              quietEntry.fn();

              let idleCb = null;
              if (ic.useRic) {
                assert(activeTimers.size === 0, `scheduleDeferredAlertSync (${ic.label}) must clear passive boundary timer after user interaction`);
                assert(idleTasks.length === 1, `scheduleDeferredAlertSync (${ic.label}) must schedule 1 requestIdleCallback after interaction (got ${idleTasks.length})`);
                assert(idleTasks[0].opts?.timeout === 2000, `scheduleDeferredAlertSync (${ic.label}) must pass timeout: 2000`);
                idleCb = idleTasks[0].cb;
              } else {
                assert(activeTimers.size === 1, `scheduleDeferredAlertSync (${ic.label}) must replace boundary timer with 1 fallback setTimeout after interaction (got ${activeTimers.size})`);
                const [entry] = Array.from(activeTimers.values());
                assert(entry.delay === 800, `scheduleDeferredAlertSync (${ic.label}) fallback delay must be 800ms (got ${entry.delay})`);
                idleCb = entry.fn;
                activeTimers.clear();
              }

              idleCb();
              await sleepReal(30);
              assert(activeTimers.size > 0, `scheduleDeferredAlertSync (${ic.label}) idle callback must load alert-sync.js and run foreground alert cycle`);
              clearScheduledAlert();
            }

            // 0d-1. Passive tab boundary timer fires on arrival -> loads alert-sync.js without user interaction (deterministic fake clock)
            {
              const { idleTasks, doc: passiveDoc } = prepBoot({
                stations: [{ id: "dhuhr", name: "صلاة الظهر", time: new Date(QUIET_BOOT_NOW_MS + 20), isCore: true }, futureMaghrib()],
                prefs: SOFT_PREFS
              });
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 0 && activeTimers.size === 1, "Passive boundary arrival test must arm 1 boundary timer without eager idle load");
              const [entry] = Array.from(activeTimers.values());
              activeTimers.clear();
              fakeNowMs += 30;
              entry.fn();
              await sleepReal(30);
              assert(passiveDoc.listenerCount() === 0 && activeTimers.size > 0, "Passive boundary timer arrival must clear listeners, load alert-sync.js, and schedule next station alert");
              clearScheduledAlert();
            }

            // 0d-2. Unactivated cold tab during ALERT_CATCHUP_MS (prayer or non-core timed deed) must schedule
            //       a single post-paint idle passive load (syncSw:false) so catchup is not missed.
            {
              const { idleTasks, doc: catchupDoc } = prepBoot({
                stations: [
                  { id: "dhuhr", name: "صلاة الظهر", time: new Date(QUIET_BOOT_NOW_MS - 60 * 1000), isCore: true },
                  { id: "deed_99", name: "دعاء مستحب", time: new Date(QUIET_BOOT_NOW_MS - 30 * 1000), isCore: false },
                  futureMaghrib()
                ],
                prefs: mkPrefs({ enabled: true, soundMode: "soft", extraStations: true, stationSoundModes: {} })
              });
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 1 && catchupDoc.listenerCount() === 0 && activeTimers.size === 0, `Unactivated cold tab inside ALERT_CATCHUP_MS must schedule post-paint idle passive catchup (idle=${idleTasks.length}, listeners=${catchupDoc.listenerCount()}, timers=${activeTimers.size})`);
              clearScheduledAlert();
            }

            // 0d-3. preAlertMinutes offset, hijriOccasions anchors, nextTransitionMs fallback, and 2147483647ms clamp
            {
              const { idleTasks: preIdle, doc: preDoc } = prepBoot({
                stations: [futureMaghrib(14 * 60 * 1000)],
                prefs: mkPrefs({ enabled: true, soundMode: "soft", preAlertMinutes: 15, stationSoundModes: {} })
              });
              scheduleDeferredAlertSync();
              assert(preIdle.length === 1 && preDoc.listenerCount() === 0 && activeTimers.size === 0, `Unactivated preAlertMinutes offset inside ALERT_CATCHUP_MS must schedule post-paint idle passive catchup (idle=${preIdle.length}, listeners=${preDoc.listenerCount()}, timers=${activeTimers.size})`);
              clearScheduledAlert();

              // hijriOccasions anchors (sunrise + 30m, fajr + 60m fallback, maghrib + 15m) & nextTransitionMs fallback
              const { doc: occDoc } = prepBoot({
                stations: [],
                prefs: mkPrefs({ enabled: true, soundMode: "soft", hijriOccasions: true, stationSoundModes: {} })
              });
              for (const [label, setup, minM, maxM] of [
                ["hijriOccasions sunrise + 30m", () => { worshipCache.baseTimes = { pt: { sunrise: new Date(fakeNowMs + 20 * 60 * 1000), maghrib: new Date(fakeNowMs + 5 * 60 * 60 * 1000) } }; }, 49, 51],
                ["hijriOccasions maghrib + 15m", () => { worshipCache.baseTimes = { pt: { fajr: new Date(fakeNowMs + 2 * 60 * 60 * 1000), maghrib: new Date(fakeNowMs + 30 * 60 * 1000) } }; }, 44, 46],
                ["nextTransitionMs fallback", () => { resetWorshipCacheForBoot(); state.stations = [{ id: "subh", name: "صلاة الفجر", time: new Date(fakeNowMs - 3 * 60 * 60 * 1000), isCore: true }]; worshipCache.nextTransitionMs = fakeNowMs + 90 * 60 * 1000; state.alertPrefs = SOFT_PREFS; }, 89, 91]
              ]) {
                clearDeferredAlertTriggers();
                activeTimers.clear();
                setup();
                scheduleDeferredAlertSync();
                assert(activeTimers.size === 1, `${label} must arm 1 boundary timer`);
                const [t] = Array.from(activeTimers.values());
                assert(t.delay >= minM * 60 * 1000 && t.delay <= maxM * 60 * 1000, `${label} delay expected ${minM}-${maxM}m, got ${t.delay}`);
              }

              // 32-bit setTimeout clamp (2147483647ms) and early wake re-arm
              clearDeferredAlertTriggers();
              resetWorshipCacheForBoot();
              activeTimers.clear();
              state.stations = [futureMaghrib(30 * 24 * 60 * 60 * 1000)];
              scheduleDeferredAlertSync();
              assert(activeTimers.size === 1, "Long delay must arm 1 clamped boundary timer");
              const [clampedTimer] = Array.from(activeTimers.values());
              assert(clampedTimer.delay === 2147483647, `Long boundary delay must clamp to 2147483647ms (got ${clampedTimer.delay})`);
              activeTimers.clear();
              clampedTimer.fn();
              assert(typeof lazyHooks.runForegroundAlertCycle !== "function" && activeTimers.size === 1, "Early wake from clamped boundary timer must re-arm without loading alert-sync.js");

              // Disabling alerts clears both listeners and boundary timer
              state.alertPrefs = mkPrefs({ enabled: false, soundMode: "soft", stationSoundModes: {} });
              scheduleDeferredAlertSync();
              assert(activeTimers.size === 0 && occDoc.listenerCount() === 0, "Disabling alerts must clear deferred interaction listeners and boundary timer");
            }

            // 0d-4. tickWorshipClock rollover loads alert-sync.js when now >= deferredAlertBoundaryMs (deterministic fake clock)
            {
              const { doc: tickDoc } = prepBoot({ prefs: SOFT_PREFS });
              state.coords = { lat: 32.0, lng: 44.33 };
              state.location = { name: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
              state.locationStatus = "ready";
              const nowRef = new Date(fakeNowMs);
              syncHijriRollover(nowRef);
              const builtStations = buildWorshipStations(nowRef);
              state.stations = [
                { id: "dhuhr", name: "صلاة الظهر", time: new Date(fakeNowMs + 20), isCore: true },
                futureMaghrib(),
                ...builtStations.filter(s => s && s.id !== "dhuhr" && s.id !== "maghrib")
              ];
              state.stationsDayKey = `${coreHooks.getCivilWorshipDayKey(nowRef)}|${getIslamicDayKey(nowRef)}`;
              Object.assign(worshipCache, { validFromMs: fakeNowMs - 60 * 1000, nextTransitionMs: fakeNowMs + 60 * 60 * 1000, coreStations: null, alertSpecials: null, nextBaseTimes: null });

              activeTimers.clear();
              scheduleDeferredAlertSync();
              assert(activeTimers.size === 1, `tickWorshipClock rollover test must arm 1 boundary timer (got ${activeTimers.size})`);
              const firstTimerEntry = Array.from(activeTimers.entries())[0];
              assert(Boolean(firstTimerEntry), "tickWorshipClock rollover test must have an active boundary timer entry");
              if (firstTimerEntry) {
                const [boundaryTimerId] = firstTimerEntry;
                fakeNowMs += 30;
                coreHooks.tickWorshipClock?.();
                assert(!activeTimers.has(boundaryTimerId) && tickDoc.listenerCount() === 0, "tickWorshipClock rollover must clear deferred boundary timer and interaction listeners synchronously");
                await sleepReal(30);
                assert(activeTimers.size > 0, "tickWorshipClock rollover must load alert-sync.js and run foreground alert cycle when boundary has arrived");
              }
              clearScheduledAlert();
            }

            // Eager cases (granted OR already activated with active audio) schedule idle load immediately and deduplicate while pending
            for (const pc of [
              { label: "granted + soundMode=off", permState: "granted", hasBeenActive: false, prefs: mkPrefs({ enabled: true, soundMode: "off", stationSoundModes: {} }) },
              { label: "activated default + soft", permState: "default", hasBeenActive: true, prefs: SOFT_PREFS }
            ]) {
              const { idleTasks, doc: eagerDoc } = prepBoot({ permState: pc.permState, hasBeenActive: pc.hasBeenActive, stations: [futureMaghrib()], prefs: pc.prefs });
              scheduleDeferredAlertSync();
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 1 && eagerDoc.listenerCount() === 0, `scheduleDeferredAlertSync (${pc.label}) must schedule 1 eager idle callback without interaction listeners`);
              idleTasks[0].cb();
              await sleepReal(30);
              assert(activeTimers.size > 0, `scheduleDeferredAlertSync (${pc.label}) idle callback must load alert-sync.js and run foreground alert cycle`);
              clearScheduledAlert();
            }

            // Once lazyHooks.runForegroundAlertCycle is loaded, scheduleDeferredAlertSync is a no-op for BOTH primary and secondary pages,
            // and syncPageLiveState (via syncLocationTimezoneEffects on secondary pages) delegates directly to runForegroundAlertCycleFromState
            const { idleTasks: alreadyLoadedIdle, doc: loadedDoc } = prepBoot({ prefs: mkPrefs({ enabled: true, soundMode: "soft" }), resetCache: false });
            lazyHooks.runForegroundAlertCycle = () => {};
            scheduleDeferredAlertSync();
            scheduleDeferredAlertSync({ secondary: true });
            assert(alreadyLoadedIdle.length === 0 && activeTimers.size === 0 && loadedDoc.listenerCount() === 0, "scheduleDeferredAlertSync must no-op when runForegroundAlertCycle is already loaded on both primary and secondary pages");

            let fgFromStateCalls = 0;
            const prevPageCfg = coreHooks.getActivePageConfig?.() || null;
            await withPatched(state, { activeTab: "calendar", coords: { lat: 32.0, lng: 44.33 }, location: { name: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "catalog" }, locationStatus: "ready" }, async () => {
              await withPatched(coreHooks, {
                runForegroundAlertCycleFromState: () => { fgFromStateCalls += 1; return []; },
                triggerBackgroundAlertSync: () => null,
                loadHijriDate: () => {},
                invalidateWorshipCache: () => {}
              }, async () => {
                loadedDoc.readyState = "loading";
                bootPage({ pageId: "calendar", catalogNeeds: { index: false, schedule: false, buckets: false }, onRender() {} });
                activeTimers.clear();
                fgFromStateCalls = 0;
                coreHooks.syncLocationTimezoneEffects();
                const interactionListeners = loadedDoc.listenerCount("pointerdown") + loadedDoc.listenerCount("keydown") + loadedDoc.listenerCount("click");
                assert(fgFromStateCalls === 1 && activeTimers.size === 0 && interactionListeners === 0, `Post-load secondary syncPageLiveState must delegate directly to runForegroundAlertCycleFromState with 0 passive timers/listeners (calls=${fgFromStateCalls}, timers=${activeTimers.size}, listeners=${interactionListeners})`);
                bootPage(prevPageCfg);
              });
            });

            // Pre-load getEffectiveAlertPrefs must enforce LOCKED_OBLIGATORY_ALERT_KEYS and valid soundMode even before alert-prefs.js registers coreHooks.normalizeAlertPrefs
            await withPatched(coreHooks, { normalizeAlertPrefs: undefined }, async () => {
              const lockedRes = getEffectiveAlertPrefs({ enabled: true, fajr: false, dhuhr: false, maghrib: false, soundMode: "invalid_mode", preAlertMinutes: 99 });
              for (const k of LOCKED_OBLIGATORY_ALERT_KEYS) {
                assert(lockedRes[k] === true, `Pre-load getEffectiveAlertPrefs must enforce LOCKED_OBLIGATORY_ALERT_KEYS (${k}=true, got ${lockedRes[k]})`);
              }
              assert(lockedRes.soundMode === "adhan_najaf" && lockedRes.preAlertMinutes === 0, `Pre-load getEffectiveAlertPrefs must normalize invalid soundMode/preAlertMinutes (got ${lockedRes.soundMode}/${lockedRes.preAlertMinutes})`);
              const legacyRes = getEffectiveAlertPrefs({ adhanAudio: false });
              assert(legacyRes.enabled === true && legacyRes.fajr === true && legacyRes.dhuhr === true && legacyRes.maghrib === true && legacyRes.soundMode === "adhan_najaf", `Pre-load getEffectiveAlertPrefs must normalize legacy payload { adhanAudio: false } consistently`);
            });
          });
        }
      );

      await import("../../assets/js/alert-sync.js");

    const scheduleFn = coreHooks.scheduleNextStationAlert;
    const checkFn = coreHooks.checkStationNotifications;
    const swSyncFn = coreHooks.syncScheduleToServiceWorker;
    assert(typeof scheduleFn === "function", "coreHooks.scheduleNextStationAlert must be registered by times.js");
    assert(typeof checkFn === "function", "coreHooks.checkStationNotifications must be registered by times.js");
    assert(typeof swSyncFn === "function", "coreHooks.syncScheduleToServiceWorker must be registered by times.js");

    // 1. Foreground scheduling & dispatch under "default", "denied", "granted", and unsupported states
    const baseMs = Date.UTC(2026, 5, 15, 9, 0, 30); // Dhuhr + 30s
    const dhuhrTime = new Date(baseMs - 30 * 1000);
    const asrTime = new Date(baseMs + 3 * 60 * 60 * 1000);
    const now = new Date(baseMs);
    const stations = [
      { id: "dhuhr", name: "صلاة الظهر", time: dhuhrTime, isCore: true },
      { id: "asr", name: "صلاة العصر", time: asrTime, isCore: true }
    ];

    const permissionStates = ["default", "denied", "granted", "unsupported"];
    for (const permState of permissionStates) {
      stopAdhanPlayback();
      ls.clear();
      state.firedToday = {};
      state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), dhuhr: true, asr: true, soundMode: "adhan_najaf" });

      let osNotifCalls = 0;
      let swPostCalls = 0;
      let audioPlayCalls = 0;

      const MockAudio = createMockAudioClass({
        onPlay: () => { audioPlayCalls++; return Promise.resolve(); }
      });
      setGlobal("Audio", MockAudio);

      const mockWindow = {
        location: { href: "https://amli.local/index.html" },
        Audio: MockAudio
      };

      if (permState === "unsupported") {
        deleteGlobal("Notification");
        setGlobal("window", mockWindow);
      } else {
        installMockNotification({
          permission: permState,
          onConstruct: () => { osNotifCalls++; },
          windowObj: mockWindow
        });
      }

      const swReg = {
        active: { postMessage(msg) { if (msg && msg.type === "SYNC_PRAYER_SCHEDULE") swPostCalls++; } },
        showNotification() { osNotifCalls++; return Promise.resolve(); }
      };
      setNavigator({
        userAgent: "Mozilla/5.0 (Linux; Android 14)",
        serviceWorker: createMockServiceWorker({ reg: swReg })
      });

      // Schedule next future station (asr)
      const scheduled = scheduleFn(now, stations);
      assert(scheduled && scheduled.id === "asr", `[${permState}] scheduleNextStationAlert should schedule 'asr'`);
      assert(activeTimers.size > 0, `[${permState}] scheduleNextStationAlert should register a timer`);

      // Check notifications at Dhuhr + 30s
      checkFn(now, stations);
      await sleepReal(10);

      assert(audioPlayCalls === 1, `[${permState}] expected 1 Adhan Audio.play call, got ${audioPlayCalls}`);
      assert(dom.byId.get("adhanBanner").hidden === false, `[${permState}] #adhanBanner should be visible`);
      assert(Object.keys(state.firedToday).some(k => k.endsWith("-dhuhr")), `[${permState}] firedToday must record dhuhr`);
      assert(Boolean(ls.getItem(FIRED_ALERTS_KEY)), `[${permState}] FIRED_ALERTS_KEY must be persisted`);

      // Calling checkStationNotifications again must NOT duplicate audio
      checkFn(now, stations);
      await sleepReal(10);
      assert(audioPlayCalls === 1, `[${permState}] duplicate checkStationNotifications must not replay audio`);

      // OS notification & SW sync gating
      swSyncFn(now, stations, true);
      await sleepReal(10);
      if (permState === "granted") {
        assert(osNotifCalls === 1, `[granted] OS Notification must fire once (got ${osNotifCalls})`);
        assert(swPostCalls >= 1, `[granted] syncScheduleToServiceWorker must post schedule (got ${swPostCalls})`);
      } else {
        assert(osNotifCalls === 0, `[${permState}] OS Notification must NOT fire (got ${osNotifCalls})`);
        assert(swPostCalls === 0, `[${permState}] syncScheduleToServiceWorker must NOT post schedule (got ${swPostCalls})`);
      }
    }

    // 2. soundMode === "off" must not play audio/chimes or show #adhanBanner
    stopAdhanPlayback();
    ls.clear();
    state.firedToday = {};
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), dhuhr: true, soundMode: "off" });
    let offAudioCalls = 0;
    installMockAudio(setGlobal, { onPlay: () => { offAudioCalls++; return Promise.resolve(); } });
    deleteGlobal("Notification");
    checkFn(now, stations);
    await sleepReal(10);
    assert(offAudioCalls === 0, "soundMode === 'off' must not play Adhan audio");
    assert(dom.byId.get("adhanBanner").hidden === true, "soundMode === 'off' must keep #adhanBanner hidden");
    assert(Object.keys(state.firedToday).some(k => k.endsWith("-dhuhr")), "soundMode === 'off' must still record fired key");

    // 3. Autoplay rejection fallback for playAdhanClip
    stopAdhanPlayback();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), soundMode: "adhan_najaf" });
    let rejectOnce = true;
    let adhanGesturePlays = 0;
    installMockAudio(setGlobal, {
      onPlay: () => {
        if (rejectOnce) {
          rejectOnce = false;
          return Promise.reject(new Error("NotAllowedError"));
        }
        adhanGesturePlays++;
        return Promise.resolve();
      }
    });
    const blockedRes = await playAdhanClip("adhan_najaf", { fromUserGesture: false, stationName: "صلاة الظهر" });
    assert(blockedRes.reason === "autoplay-blocked", "playAdhanClip must return autoplay-blocked on Audio.play rejection");
    assert(dom.byId.get("adhanBanner").hidden === false, "#adhanBanner must remain visible on autoplay block");
    assert(dom.byId.get("adhanBannerPlayBtn").hidden === false, "#adhanBannerPlayBtn must be visible on autoplay block");
    assert(dom.byId.get("adhanBannerPlayBtn").textContent === "تشغيل الأذان", `#adhanBannerPlayBtn must show 'تشغيل الأذان' for blocked Adhan clip (got ${dom.byId.get("adhanBannerPlayBtn").textContent})`);
    handleAdhanBannerPlayClick(dom.byId.get("adhanBannerPlayBtn"));
    await sleepReal(10);
    assert(adhanGesturePlays === 1, "Clicking #adhanBannerPlayBtn must start Adhan playback");

    // 3b. Preview and prefixed stationName labels must not duplicate 'الأذان' while custom stationName keeps prefix
    await playAdhanClip("adhan_najaf", { fromUserGesture: true });
    assert(dom.byId.get("adhanBannerText").textContent === "أذان النجف (مقام البيات)", `Preview playAdhanClip without stationName must render clip.label directly (got ${dom.byId.get("adhanBannerText").textContent})`);
    await playAdhanClip("adhan_najaf", { fromUserGesture: true, stationName: "أذان النجف (مقام البيات)" });
    assert(dom.byId.get("adhanBannerText").textContent === "أذان النجف (مقام البيات)", `playAdhanClip must skip duplicate 'الأذان' prefix when stationName already starts with 'أذان' (got ${dom.byId.get("adhanBannerText").textContent})`);
    await playAdhanClip("adhan_najaf", { fromUserGesture: true, stationName: "إشعار تجريبي" });
    assert(dom.byId.get("adhanBannerText").textContent === "الأذان — إشعار تجريبي", `playAdhanClip must retain 'الأذان' prefix for custom stationName like 'إشعار تجريبي' (got ${dom.byId.get("adhanBannerText").textContent})`);

    // 4. Bounded ctx.resume() recovery and autoplay fallback for playAlertChime when AudioContext is suspended
    stopAdhanPlayback();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), soundMode: "soft" });
    let chimeOscStarts = 0;
    let ctxResumes = 0;
    installMockAudioContext(setGlobal, {
      initialState: "suspended",
      onResume: () => { ctxResumes++; },
      onOscillatorStart: () => { chimeOscStarts++; }
    });
    const chimeRecovered = await playAlertChime("soft", { fromUserGesture: false, stationName: "صلاة العصر" });
    assert(chimeRecovered === true && ctxResumes >= 1 && chimeOscStarts > 0, "playAlertChime without user gesture must attempt ctx.resume() and play oscillators when resume succeeds");

    // When ctx.resume() leaves AudioContext suspended, fallback banner appears and manual Play recovers
    chimeOscStarts = 0;
    ctxResumes = 0;
    lazyHooks._sharedAudioCtx = null;
    installMockAudioContext(setGlobal, {
      initialState: "suspended",
      keepSuspended: true,
      onResume: () => { ctxResumes++; },
      onOscillatorStart: () => { chimeOscStarts++; }
    });
    const chimeBlocked = await playAlertChime("soft", { fromUserGesture: false, stationName: "صلاة العصر" });
    assert(chimeBlocked === false && ctxResumes >= 1, "playAlertChime must return false after bounded ctx.resume() remains suspended");
    assert(dom.byId.get("adhanBanner").hidden === false, "#adhanBanner must appear when chime is autoplay-blocked");
    assert(dom.byId.get("adhanBannerPlayBtn").hidden === false, "#adhanBannerPlayBtn must be visible for blocked chime");
    assert(dom.byId.get("adhanBannerPlayBtn").dataset.clipId === "soft", "#adhanBannerPlayBtn dataset.clipId must store chime mode");
    assert(dom.byId.get("adhanBannerPlayBtn").textContent === "تشغيل التنبيه", `#adhanBannerPlayBtn must show 'تشغيل التنبيه' for blocked chime (got ${dom.byId.get("adhanBannerPlayBtn").textContent})`);
    lazyHooks._sharedAudioCtx = null;
    installMockAudioContext(setGlobal, {
      initialState: "suspended",
      onResume: () => { ctxResumes++; },
      onOscillatorStart: () => { chimeOscStarts++; }
    });
    handleAdhanBannerPlayClick(dom.byId.get("adhanBannerPlayBtn"));
    await flushMicrotasks();
    assert(ctxResumes >= 2, "Tapping #adhanBannerPlayBtn for blocked chime must resume AudioContext");
    assert(chimeOscStarts > 0, "Tapping #adhanBannerPlayBtn for blocked chime must play oscillators");
    assert(dom.byId.get("adhanBanner").hidden === true, "Tapping #adhanBannerPlayBtn for blocked chime must hide banner after playback");

    // 5. iOS Safari Add to Home Screen guidance & open-tab status copy in syncNotifBtn
    const iosUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
    const chromeIosUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.0.0 Mobile/15E148 Safari/604.1";
    const desktopUa = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
    assert(isIosSafariBrowser(iosUa) === true, "isIosSafariBrowser must return true for iOS Safari UA");
    assert(isIosSafariBrowser(chromeIosUa) === false, "isIosSafariBrowser must return false for Chrome on iOS");
    assert(isIosSafariBrowser(desktopUa) === false, "isIosSafariBrowser must return false for desktop Chrome");

    deleteGlobal("Notification");
    setGlobal("window", { location: { href: "https://amli.local/index.html" } });
    setNavigator({ userAgent: iosUa, maxTouchPoints: 5 });
    syncNotifBtn();
    assert(dom.byId.get("notifRecoverySteps").hidden === false, "iOS Safari unsupported Notification must show #notifRecoverySteps");
    assert(dom.byId.get("notifRecoverySteps").innerHTML.includes("مشاركة"), "iOS Safari steps must mention Share (مشاركة)");
    assert(dom.byId.get("notifRecoverySteps").innerHTML.includes("إضافة إلى الشاشة الرئيسية"), "iOS Safari steps must mention Add to Home Screen");
    assert(dom.byId.get("notifStatusText").textContent === "", "Verbose notification status text must remain empty");

    // Non-iOS unsupported
    setNavigator({ userAgent: desktopUa, maxTouchPoints: 0 });
    syncNotifBtn();
    assert(dom.byId.get("notifRecoverySteps").hidden === true, "Non-iOS unsupported Notification must hide #notifRecoverySteps");
    assert(dom.byId.get("notifStatusText").textContent === "", "Non-iOS unsupported status text must remain empty");

    // Default & denied status copy
    for (const p of ["default", "denied"]) {
      installMockNotification({ permission: p, href: "https://amli.local/index.html" });
      syncNotifBtn();
      assert(dom.byId.get("notifStatusText").textContent === "", `[${p}] verbose status text must remain empty`);
    }

    // 6. Verify saveAlertPrefs persists under mafatih_alert_prefs_v1 (static checks in ALERT_SOURCE_CHECKS)
    assert(Boolean(ls.getItem("mafatih_alert_prefs_v1")), "saveAlertPrefs must persist under mafatih_alert_prefs_v1");

    // 7. Adhan audio fast-start: synchronous audio.play(), single caches.open() per instance, deduplicated caching, and rAF-deferred banner measurement
    {
      stopAdhanPlayback();
      state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), soundMode: "adhan_najaf" });

      const setMockAudio = opts => installMockAudio(setGlobal, opts);

      let fetchCalls = 0;
      const mainCaches = createMockCaches({ stateful: true });
      setGlobal("caches", mainCaches.caches);
      setGlobal("fetch", async url => { fetchCalls++; return makeMockMp3Response(url); });

      const bannerEl = dom.byId.get("adhanBanner");
      let rectReadCount = 0;
      bannerEl.getBoundingClientRect = () => {
        rectReadCount++;
        return { height: 64 };
      };

      const bannerFrames = createFakeFrameScheduler();
      setGlobal("requestAnimationFrame", bannerFrames.requestAnimationFrame);
      setGlobal("cancelAnimationFrame", bannerFrames.cancelAnimationFrame);

      let syncPlayCalls = 0;
      let lastAudioSrc = "";
      const SyncAudio = createMockAudioClass({
        onPlay: inst => { syncPlayCalls++; lastAudioSrc = inst.src; return Promise.resolve(); }
      });
      setMockAudio(SyncAudio);

      // 7a. Synchronous audio.play() before any await, deferred cacheAdhanClip, and zero synchronous getBoundingClientRect()
      const playPromise = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الظهر" });
      assert(syncPlayCalls === 1, `playAdhanClip must call audio.play() synchronously on online playback (got ${syncPlayCalls})`);
      assert(fetchCalls === 0, `playAdhanClip must defer cacheAdhanClip until after audio.play() resolves (sync fetchCalls=${fetchCalls})`);
      assert(lastAudioSrc.endsWith("/assets/audio/adhan-najaf.mp3"), `Synchronous online playback must use static MP3 URL, got ${lastAudioSrc}`);
      assert(rectReadCount === 0, `showAdhanBanner must trigger 0 synchronous getBoundingClientRect() reads (got ${rectReadCount})`);
      assert(bannerFrames.getPendingCount() === 1, `showAdhanBanner must schedule banner measurement in requestAnimationFrame (got ${bannerFrames.getPendingCount()})`);

      const playRes = await playPromise;
      assert(playRes.played === true && playRes.cached === true, `Online playAdhanClip must resolve played=true and cached=true (got ${JSON.stringify(playRes)})`);
      assert(fetchCalls === 1 && mainCaches.stats.put === 1, `Fallback cacheAdhanClip (no SW cache) must fetch and cache clip once (fetch=${fetchCalls}, put=${mainCaches.stats.put})`);

      // 7a-ii. When Service Worker populates amli-audio-v3 during audio.play(), deferred cacheAdhanClip hits cache and skips fetch()
      setMockAudio({
        onPlay: inst => {
          syncPlayCalls++;
          lastAudioSrc = inst.src;
          mainCaches.store.get("amli-audio-v3")?.set(inst.src, makeMockMp3Response(inst.src, "sw-cached-mp3"));
          return Promise.resolve();
        }
      });
      const swPlayPromise = playAdhanClipDirect("adhan_hijaz", { fromUserGesture: true, stationName: "صلاة الفجر" });
      assert(syncPlayCalls === 2, `playAdhanClip must call audio.play() synchronously when SW caches clip (got ${syncPlayCalls})`);
      const swPlayRes = await swPlayPromise;
      assert(swPlayRes.played === true && swPlayRes.cached === true && fetchCalls === 1 && mainCaches.stats.put === 1, `Deferred cacheAdhanClip must hit SW-populated amli-audio-v3 and skip fetch() (res=${JSON.stringify(swPlayRes)}, fetch=${fetchCalls}, put=${mainCaches.stats.put})`);
      setMockAudio(SyncAudio);

      // Flush rAF to verify deferred measurement updates --adhan-banner-h
      bannerFrames.flush();
      assert(rectReadCount === 1, `Deferred rAF callback must read getBoundingClientRect() once (got ${rectReadCount})`);
      assert(dom.docEl.style.getPropertyValue("--adhan-banner-h") === "76px", `Deferred rAF measurement must set --adhan-banner-h to 76px (got ${dom.docEl.style.getPropertyValue("--adhan-banner-h")})`);

      // 7b. Rapid stop before rAF fires cancels pending frame and avoids post-hide layout read
      const playPromise2 = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة العصر" });
      assert(bannerFrames.getPendingCount() === 1, "Second playAdhanClip must schedule rAF measurement");
      stopAdhanPlayback();
      assert(bannerFrames.getPendingCount() === 0, "hideAdhanBanner must cancel pending rAF measurement");
      await playPromise2;
      assert(rectReadCount === 1, `Cancelled rAF measurement must not call getBoundingClientRect() (got ${rectReadCount})`);

      // 7c. Single caches.open() per globalThis.caches instance + in-flight deduplication
      await isAdhanClipCached("adhan_najaf");
      await pruneUnusedAdhanCache(["adhan_najaf"]);
      await Promise.all([cacheAdhanClip("adhan_hijaz"), cacheAdhanClip("adhan_hijaz")]);
      assert(mainCaches.stats.open === 1, `caches.open() must be called at most once per globalThis.caches instance (got ${mainCaches.stats.open})`);
      assert(fetchCalls === 2, `Concurrent cacheAdhanClip calls for same clipId must deduplicate fetch (expected 2 total, got ${fetchCalls})`);

      // 7d. Swapping globalThis.caches resets memoized handle; non-autoplay NetworkError skips cacheAdhanClip and falls back directly to getCachedAdhanBlobUrl
      let networkErrorFetchCalls = 0;
      const emptyCaches = createMockCaches({ stateful: true });
      setGlobal("caches", emptyCaches.caches);
      setGlobal("fetch", async () => { networkErrorFetchCalls++; return { ok: false, status: 503 }; });
      setMockAudio({ onPlay: () => Promise.reject(new Error("NetworkError")) });
      const uncachedFailRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: true, stationName: "صلاة المغرب" });
      assert(emptyCaches.stats.open === 1, `New globalThis.caches instance must open once (got ${emptyCaches.stats.open})`);
      assert(networkErrorFetchCalls === 0, `Non-autoplay NetworkError must skip cacheAdhanClip and avoid extra fetch() (got ${networkErrorFetchCalls})`);
      assert(uncachedFailRes.played === false && uncachedFailRes.cached === false && uncachedFailRes.reason === "unavailable", `Non-autoplay online playback error with uncached clip must return unavailable (got ${JSON.stringify(uncachedFailRes)})`);
      assert(bannerEl.hidden === true, "Uncached unavailable fallback must hide #adhanBanner");

      // 7e. Non-autoplay online error with cached clip falls back to cached playback without calling fetch()
      let fallbackCalls = 0;
      setMockAudio({ onPlay: () => (++fallbackCalls === 1 ? Promise.reject(new Error("NetworkError")) : Promise.resolve()) });
      setGlobal("caches", mainCaches.caches);
      const cachedFallbackRes = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة العشاء" });
      assert(cachedFallbackRes.played === true && cachedFallbackRes.cached === true && fallbackCalls === 2 && networkErrorFetchCalls === 0, `Non-autoplay online error with cached clip must fall back to cached playback without fetch (got ${JSON.stringify(cachedFallbackRes)}, calls=${fallbackCalls}, fetches=${networkErrorFetchCalls})`);

      // 7f. Automatic Adhan playback attempts audio.play() even when userActivation.hasBeenActive === false;
      //     NotAllowedError autoplay-blocked branch falls back cleanly with 0 redundant fetches
      let autoplayFetchCalls = 0;
      let autoplayAudioCtorCalls = 0;
      setGlobal("fetch", async url => { autoplayFetchCalls++; return makeMockMp3Response(url, "mock-mashhad"); });
      const playBtnEl = dom.byId.get("adhanBannerPlayBtn");
      const stopBtnEl = dom.byId.get("adhanStopBtn");

      // 7f-1: Even when userActivation.hasBeenActive === false, playAdhanClip attempts automatic playback
      setMockAudio({
        onPlay: () => { autoplayAudioCtorCalls++; return Promise.resolve(); }
      });
      setGlobal("navigator", { userActivation: { hasBeenActive: false } });
      const autoPlayRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: false, stationName: "صلاة الفجر" });
      assert(autoPlayRes.played === true && autoplayAudioCtorCalls === 1 && bannerEl.hidden === false && playBtnEl?.hidden === true && stopBtnEl?.hidden === false, `playAdhanClip must attempt automatic playback even when userActivation.hasBeenActive === false (res=${JSON.stringify(autoPlayRes)}, audio=${autoplayAudioCtorCalls}, playHidden=${playBtnEl?.hidden}, stopHidden=${stopBtnEl?.hidden})`);
      stopAdhanPlayback({ silent: true, broadcast: false });

      // 7f-2: NotAllowedError catch path shows tap-to-play banner with 0 redundant cacheAdhanClip fetches
      autoplayFetchCalls = 0;
      autoplayAudioCtorCalls = 0;
      const AutoplayBlockedAudio = setMockAudio({
        onPlay: () => { autoplayAudioCtorCalls++; return Promise.reject(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" })); }
      });
      setGlobal("navigator", { userActivation: { hasBeenActive: true } });
      const autoplayBlockedRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: false, stationName: "صلاة الفجر" });
      assert(autoplayBlockedRes.played === false && autoplayBlockedRes.cached === false && autoplayBlockedRes.reason === "autoplay-blocked" && autoplayAudioCtorCalls === 1 && autoplayFetchCalls === 0 && bannerEl.hidden === false && playBtnEl?.hidden === false, `NotAllowedError branch must show tap-to-play banner without redundant cacheAdhanClip fetch (res=${JSON.stringify(autoplayBlockedRes)}, audio=${autoplayAudioCtorCalls}, fetchCalls=${autoplayFetchCalls})`);

      // 7f-3: Adhan banner keyboard focus preservation across Play-to-Stop, Stop-to-Play, pre-banner restoration, and external focus isolation
      {
        const preTriggerBtn = dom.doc.createElement("button");
        preTriggerBtn.id = "preBannerTriggerBtn";
        dom.doc.body.appendChild(preTriggerBtn);
        const closeBtnEl = dom.byId.get("adhanBannerCloseBtn");
        const wireFocus = node => {
          if (!node) return;
          node.focus = () => { dom.doc.activeElement = node; };
        };
        [preTriggerBtn, playBtnEl, stopBtnEl, closeBtnEl].forEach(wireFocus);
        [playBtnEl, stopBtnEl, closeBtnEl].forEach(btn => {
          if (btn && !bannerEl.contains?.(btn)) bannerEl.appendChild(btn);
        });
        stopAdhanPlayback({ silent: true, broadcast: false });
        preTriggerBtn.focus();
        assert(dom.doc.activeElement === preTriggerBtn, "Pre-banner trigger must hold focus before opening #adhanBanner");

        // Open gesture banner (external focus must NOT be stolen)
        setMockAudio({ onPlay: () => Promise.reject(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" })) });
        await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: false, stationName: "صلاة الفجر" });
        assert(bannerEl.hidden === false && playBtnEl.hidden === false && stopBtnEl.hidden === true, "Autoplay-blocked banner must show Play button");
        assert(dom.doc.activeElement === preTriggerBtn, "Showing #adhanBanner must not steal focus when activeElement is outside #adhanBanner");

        // Move focus onto Play button -> Play-to-Stop swap must keep banner open and transfer focus to #adhanStopBtn
        playBtnEl.focus();
        setMockAudio({ onPlay: () => Promise.resolve() });
        const playSwapRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: true, stationName: "صلاة الفجر" });
        assert(playSwapRes.played === true && bannerEl.hidden === false && stopBtnEl.hidden === false && playBtnEl.hidden === true, "Play-to-Stop swap must keep #adhanBanner open with Stop visible");
        assert(dom.doc.activeElement === stopBtnEl, `Play-to-Stop swap must move focus from hidden #adhanBannerPlayBtn to #adhanStopBtn (active=${dom.doc.activeElement?.id})`);

        // Stop-to-Play swap (e.g., new clip hits NotAllowedError while Stop is focused) must transfer focus to #adhanBannerPlayBtn
        setMockAudio({ onPlay: () => Promise.reject(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" })) });
        await playAdhanClipDirect("adhan_najaf", { fromUserGesture: false, stationName: "صلاة الظهر" });
        assert(bannerEl.hidden === false && playBtnEl.hidden === false && stopBtnEl.hidden === true, "Stop-to-Play swap must show Play button");
        assert(dom.doc.activeElement === playBtnEl, `Stop-to-Play swap must move focus from hidden #adhanStopBtn to #adhanBannerPlayBtn (active=${dom.doc.activeElement?.id})`);

        // Genuine stopAdhanPlayback must hide banner and restore focus to the original pre-banner control
        stopAdhanPlayback({ silent: true, broadcast: false });
        assert(bannerEl.hidden === true && dom.doc.activeElement === preTriggerBtn, `stopAdhanPlayback must hide #adhanBanner and restore focus to pre-banner trigger (hidden=${bannerEl.hidden}, active=${dom.doc.activeElement?.id})`);
      }

      // 7g. SW-controlled page delegation: online playAdhanClip skips immediate cacheAdhanClip (0 page fetch, 0 page cache.put, schedules prune);
      //     Settings prefetch (cacheAdhanClip) issues 1 fetch, cancels unused body, and does 0 page cache.put;
      //     Autoplay-blocked path issues 0 fetches until user taps Play.
      let swControlledFetchCalls = 0;
      let swControlledBodyCancels = 0;
      const staleClipUrl = "https://amli.local/assets/audio/adhan-stale-old.mp3";
      const swCaches = createMockCaches({ stateful: true });
      swCaches.store.set("amli-audio-v3", new Map([[staleClipUrl, { ok: true, status: 200, url: staleClipUrl }]]));
      setGlobal("navigator", { serviceWorker: { controller: { state: "activated" } } });
      setGlobal("caches", swCaches.caches);
      setGlobal("fetch", async url => {
        swControlledFetchCalls++;
        const resp = makeMockMp3Response(url, "sw-delegated-mp3", { body: { cancel: async () => { swControlledBodyCancels++; } } });
        swCaches.store.get("amli-audio-v3")?.set(String(url), resp);
        return resp;
      });
      let swAudioPlayCalls = 0;
      setMockAudio({
        onPlay: inst => {
          swAudioPlayCalls++;
          swCaches.store.get("amli-audio-v3")?.set(inst.src, makeMockMp3Response(inst.src, "sw-streamed-mp3"));
          return Promise.resolve();
        }
      });

      const swOnlineRes = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الظهر" });
      for (let i = 0; i < 6; i++) await Promise.resolve();
      assert(swOnlineRes.played === true && swOnlineRes.cached === true && swAudioPlayCalls === 1 && swControlledFetchCalls === 0 && swCaches.stats.put === 0 && swCaches.deletedKeys.includes(staleClipUrl), `SW-controlled online playAdhanClip must issue 1 audio playback, 0 page fetch(), 0 page cache.put(), and schedule unused cache pruning (res=${JSON.stringify(swOnlineRes)}, play=${swAudioPlayCalls}, fetch=${swControlledFetchCalls}, put=${swCaches.stats.put}, deleted=${JSON.stringify(swCaches.deletedKeys)})`);

      // Settings prefetch (cacheAdhanClip) on SW-controlled page: 1 fetch, cancels unused body, 0 page cache.put
      const swPrefetchOk = await cacheAdhanClip("adhan_hijaz");
      assert(swPrefetchOk === true && swControlledFetchCalls === 1 && swCaches.stats.put === 0 && swControlledBodyCancels === 1, `SW-controlled cacheAdhanClip must issue 1 fetch, cancel unused body, and perform 0 page cache.put() (ok=${swPrefetchOk}, fetch=${swControlledFetchCalls}, put=${swCaches.stats.put}, cancels=${swControlledBodyCancels})`);

      // Autoplay-blocked on SW-controlled page: 0 extra fetches until user taps Play
      setMockAudio(AutoplayBlockedAudio);
      const swAutoplayRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: false, stationName: "صلاة العصر" });
      assert(swAutoplayRes.played === false && swAutoplayRes.cached === false && swAutoplayRes.reason === "autoplay-blocked" && swControlledFetchCalls === 1 && swCaches.stats.put === 0 && swControlledBodyCancels === 1, `SW-controlled autoplay-blocked playAdhanClip must issue 0 extra fetches until user taps Play (res=${JSON.stringify(swAutoplayRes)}, fetch=${swControlledFetchCalls}, put=${swCaches.stats.put}, cancels=${swControlledBodyCancels})`);
    }
    }
  );

  // 8. Per-prayer alert sound overrides, non-prayer/pre-alert clamping, multi-clip Adhan cache & #alertTestNotifBtn
  {
  // Runtime checks for normalization, clamping, and referenced clip extraction
  const normDefault = normalizeAlertPrefs({});
  assert(normDefault.stationSoundModes && Object.keys(normDefault.stationSoundModes).length === 0, "stationSoundModes must default to empty object (all inherit)");

  const customPrefs = normalizeAlertPrefs({
    soundMode: "soft",
    stationSoundModes: {
      fajr: "adhan_najaf",
      dhuhr: "off",
      asr: "inherit",
      maghrib: "adhan_hijaz",
      isha: "invalid-junk"
    }
  });
  assert(customPrefs.stationSoundModes.isha === undefined && customPrefs.stationSoundModes.asr === undefined, "Invalid/inherit stationSoundMode must omit key to inherit global");
  const globalAdhanPrefs = normalizeAlertPrefs({ soundMode: "adhan_najaf" });
  for (const [station, prefs, opts, expected, msg] of [
    ["subh", customPrefs, undefined, "adhan_najaf", "subh must alias to fajr override"],
    ["fajr", customPrefs, undefined, "adhan_najaf", "fajr must resolve to its override"],
    ["dhuhr", customPrefs, undefined, "off", "dhuhr must resolve to 'off'"],
    ["asr", customPrefs, undefined, "soft", "asr inherit must fall back to global soundMode"],
    ["maghrib", customPrefs, undefined, "adhan_hijaz", "maghrib must resolve to its override"],
    ["shuruq", globalAdhanPrefs, undefined, "prayer", "shuruq must clamp adhan_* to 'prayer'"],
    ["imsak", globalAdhanPrefs, undefined, "prayer", "non-obligatory imsak must clamp adhan_* to 'prayer'"],
    ["imsak", globalAdhanPrefs, { fastingType: "recommended" }, "prayer", "recommended fasting imsak must resolve to 'prayer'"],
    ["imsak", globalAdhanPrefs, { fastingType: "obligatory" }, "adhan_najaf", "obligatory fasting imsak must resolve to Adhan clip"],
    ["imsak", normalizeAlertPrefs({ soundMode: "off" }), { fastingType: "obligatory" }, "off", "obligatory fasting imsak must respect soundMode=off"],
    ["midnight", globalAdhanPrefs, undefined, "prayer", "midnight must clamp adhan_* to 'prayer'"],
    ["layl", globalAdhanPrefs, undefined, "prayer", "layl must clamp adhan_* to 'prayer'"],
    ["fajr", globalAdhanPrefs, { isPreAlert: true }, "prayer", "pre-alerts must clamp adhan_* to 'prayer'"],
    ["hijri_occ_9_1", globalAdhanPrefs, { isHijriOccasion: true }, "dua", "Hijri occasions must resolve to distinct 'dua' tone"],
    ["eve_deeds", globalAdhanPrefs, undefined, "dua", "devotional deeds must resolve to distinct 'dua' tone"],
    ["hijri_occ_9_1", normalizeAlertPrefs({ soundMode: "off" }), { isHijriOccasion: true }, "off", "Hijri occasions must respect soundMode=off"]
  ]) {
    assert(resolveStationSoundMode(station, prefs, opts) === expected, msg);
  }

  // Distinct Prayer vs. Dua tone patterns & alertKind classification
  assert(resolveAlertKind("subh") === "adhan" && resolveAlertKind("dhuhr") === "adhan" && resolveAlertKind("imsak", { fastingType: "obligatory" }) === "adhan" && resolveAlertKind("imsak", { fastingType: "recommended" }) === "prayer" && resolveAlertKind("dhuhr", { isPreAlert: true }) === "prayer" && resolveAlertKind("hijri_occ_12_18", { isHijriOccasion: true }) === "dua" && resolveAlertKind("eve_deeds") === "dua", "resolveAlertKind must distinguish adhan (obligatory prayers + obligatory fasting imsak), prayer (pre-alerts + non-obligatory stations), and dua (occasions/devotional deeds)");
  const prayerToneNotes = getAlertToneNotes("prayer");
  const duaToneNotes = getAlertToneNotes("dua");
  const softToneNotes = getAlertToneNotes("soft");
  const tonalToneNotes = getAlertToneNotes("tonal");
  assert(Array.isArray(prayerToneNotes) && Array.isArray(duaToneNotes) && prayerToneNotes.length >= 3 && duaToneNotes.length >= 3 && getAlertToneNotes("soft", "dua") === duaToneNotes && softToneNotes !== tonalToneNotes && JSON.stringify(prayerToneNotes.map(n => n.freq)) !== JSON.stringify(duaToneNotes.map(n => n.freq)), "Prayer and Dua alert tones must have distinct frequency sequences");
  const obligImsakCopy = buildStationNotificationCopy({ stationId: "imsak", stationName: "الإمساك", formattedTime: "04:40 ص", fastingType: "obligatory" });
  const recImsakCopy = buildStationNotificationCopy({ stationId: "imsak", stationName: "الإمساك", formattedTime: "04:40 ص", fastingType: "recommended" });
  assert(obligImsakCopy.alertKind === "adhan" && obligImsakCopy.url === "/?playAdhan=imsak&fastingType=obligatory" && recImsakCopy.alertKind === "prayer" && recImsakCopy.url === "/", `Obligatory vs recommended Imsak notification copy mismatch (oblig=${JSON.stringify(obligImsakCopy)}, rec=${JSON.stringify(recImsakCopy)})`);

  // Obligatory fasting Imsak trigger + Stop button lifecycle + distinct Dua vs Prayer Web Audio playback
  const playedSrcs = [];
  let pauseCount = 0;
  await withAlertClientEnv(
    {
      page: "times",
      href: "https://example.com/",
      caches: createMockCaches().caches,
      fetch: async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
      audio: { onCreate: (_audio, src) => { playedSrcs.push(src); }, onPause: () => { pauseCount++; } },
      alertPrefs: { soundMode: "adhan_najaf" },
      cleanup: stopAdhanPlayback
    },
    async ({ setGlobal, dom }) => {
      const a11yStatusEl = document.createElement("div");
      a11yStatusEl.id = "a11yStatus";
      document.body.appendChild(a11yStatusEl);
      dom.byId.set("a11yStatus", a11yStatusEl);

      const imsakRes = await handlePlayAdhanTrigger("imsak", "", { fastingType: "obligatory" });
      assert(imsakRes.played === true && playedSrcs.length === 1 && playedSrcs[0].includes("adhan-najaf.mp3") && isAdhanPlaying() === true && dom.byId.get("adhanBanner")?.hidden === false && dom.byId.get("adhanStopBtn")?.hidden === false && dom.byId.get("adhanBannerText")?.textContent.includes("إمساك الصيام الواجب"), `Obligatory fasting Imsak trigger must play Adhan and show #adhanStopBtn (res=${JSON.stringify(imsakRes)})`);
      await sleepReal(30);
      assert(a11yStatusEl.textContent.includes("إمساك الصيام الواجب"), `showAdhanBanner() must announce banner message via #a11yStatus (got ${JSON.stringify(a11yStatusEl.textContent)})`);
      stopAdhanPlayback();
      assert(pauseCount === 1 && isAdhanPlaying() === false && dom.byId.get("adhanBanner")?.hidden === true, "Stopping Adhan playback must immediately pause Audio and hide #adhanBanner");
      await sleepReal(30);
      assert(a11yStatusEl.textContent === "تم إيقاف الأذان", `Active stopAdhanPlayback() must announce stop via #a11yStatus (got ${JSON.stringify(a11yStatusEl.textContent)})`);

      // Silent/inactive stopAdhanPlayback must NOT overwrite #a11yStatus
      a11yStatusEl.textContent = "حالة محفوظة";
      stopAdhanPlayback();
      await sleepReal(30);
      assert(a11yStatusEl.textContent === "حالة محفوظة", "Inactive stopAdhanPlayback() must not announce a spurious stop message");

      // Freshly created #adhanBanner must use role="region" + aria-label (no role="status"/aria-live) and dismiss on Escape
      dom.byId.delete("adhanBanner");
      await handlePlayAdhanTrigger("dhuhr", "صلاة الظهر");
      const freshBanner = dom.byId.get("adhanBanner") || document.body.children.findLast(c => c && c.id === "adhanBanner");
      if (freshBanner) dom.byId.set("adhanBanner", freshBanner);
      assert(Boolean(freshBanner) && freshBanner.getAttribute("role") === "region" && freshBanner.getAttribute("aria-label") === "شريط الأذان" && !freshBanner.getAttribute("aria-live"), "#adhanBanner must use role='region' with aria-label='شريط الأذان' and omit aria-live");
      let escPrevented = false;
      let escStopped = false;
      freshBanner.dispatchEvent({ type: "keydown", key: "Escape", preventDefault() { escPrevented = true; }, stopPropagation() { escStopped = true; } });
      assert(escPrevented && escStopped && freshBanner.hidden === true && isAdhanPlaying() === false, "Pressing Escape inside #adhanBanner must preventDefault, stopPropagation, stop audio, and hide #adhanBanner");
      await sleepReal(30);
      assert(a11yStatusEl.textContent === "تم إيقاف الأذان", "Escape dismissal of active #adhanBanner must announce stop via #a11yStatus");

      // Distinct frequencies played for Prayer vs Dua tones via AudioContext
      const recordedFreqs = [];
      installMockAudioContext(setGlobal, {
        initialState: "running",
        onFrequencySet: f => recordedFreqs.push(f)
      }, { attachToWindow: true });

      recordedFreqs.length = 0;
      const prayerPlayed = playAlertChime("prayer", { fromUserGesture: true });
      const prayerFreqs = [...recordedFreqs];
      recordedFreqs.length = 0;
      const duaPlayed = playAlertChime("dua", { fromUserGesture: true });
      const duaFreqs = [...recordedFreqs];
      assert(prayerPlayed === true && duaPlayed === true && prayerFreqs.length === prayerToneNotes.length && duaFreqs.length === duaToneNotes.length && JSON.stringify(prayerFreqs) !== JSON.stringify(duaFreqs), `Prayer and Dua chimes must play distinct oscillator frequencies (prayer=${JSON.stringify(prayerFreqs)}, dua=${JSON.stringify(duaFreqs)})`);
    }
  );

  // Referenced Adhan clips must include both global and per-prayer clips
  const clips = getReferencedAdhanClipIds(customPrefs);
  assert(clips instanceof Set && clips.has("adhan_najaf") && clips.has("adhan_hijaz") && clips.size === 2, `Expected 2 referenced clips, got ${JSON.stringify([...clips])}`);
  assert(normDefault.imsak === true && normDefault.extraStations === true && normDefault.hijriOccasions === true && normDefault.nawafil === false && normDefault.nightPrayer === false && !("midnight" in normDefault), "Default imsak/extraStations/hijriOccasions must be true while nawafil/nightPrayer remain false and midnight is removed");

  }

  // 9. Post-paint sync gating, reactive Notification.permission cache & foregroundCycleGuard O(1) steady-state ticks
  {
    const timesJs = readText("assets/js/pages/times.js");
    const catalogStoreJs = readText("assets/js/catalog-store.js");
    const afterBootMatch = timesJs.match(/onAfterBoot\(\)\s*\{([\s\S]*?)\},/);
    assert(Boolean(afterBootMatch) && !afterBootMatch[1].includes("scheduleDeferredAlertSync"), "times.js onAfterBoot() must NOT call scheduleDeferredAlertSync() before first paint");
    const coldBundleMatch = catalogStoreJs.match(/const fetchColdBundle = \(\) => \{([\s\S]*?)\n  \};/);
    assert(Boolean(coldBundleMatch) && !coldBundleMatch[1].includes("scheduleIdlePersist"), "catalog-store.js fetchColdBundle() must NOT prematurely call scheduleIdlePersist()");

    const { scheduleDeferredAlertSync } = await import("../../assets/js/pages/times.js");
    const { rescheduleAlertsIfChanged } = await import("../../assets/js/pages/times-interactions.js");
    const { runForegroundAlertCycle, syncScheduleToServiceWorker } = await import("../../assets/js/alert-sync.js");

    await withMockEnv(
      {
        preset: "alerts",
        frames: true,
        globalKeys: ["requestIdleCallback", "cancelIdleCallback"],
        lazyHooks: { runForegroundAlertCycle: undefined }
      },
      async ({ setGlobal, frames }) => {
        // 9a. Post-paint rAF -> rIC gating & document.hidden bypass for schedulePostPaintIdleWork, scheduleDeferredAlertSync, and rescheduleAlertsIfChanged
        const ricQueue = [];
        setGlobal("requestIdleCallback", (cb, opts) => { ricQueue.push({ cb, opts }); return ricQueue.length; });
        setGlobal("cancelIdleCallback", () => {});

        let postPaintRan = 0;
        schedulePostPaintIdleWork(() => { postPaintRan++; }, 2000);
        assert(frames.getPendingCount() === 0 && ricQueue.length === 0 && postPaintRan === 0, "schedulePostPaintIdleWork must wait for markFirstPaintReady() before queuing rAF or rIC");
        markFirstPaintReady();
        assert(ricQueue.length === 0 && postPaintRan === 0, "schedulePostPaintIdleWork must NOT schedule requestIdleCallback before requestAnimationFrame commits");
        assert(frames.getPendingCount() === 1, `schedulePostPaintIdleWork must queue 1 rAF after markFirstPaintReady (got ${frames.getPendingCount()})`);
        frames.flushNext();
        assert(ricQueue.length === 1 && ricQueue[0].opts?.timeout === 2000, "schedulePostPaintIdleWork must schedule requestIdleCallback after rAF commits");
        ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 50 });
        assert(postPaintRan === 1, "schedulePostPaintIdleWork callback must execute on idle slice");

        // Visible tab (document.hidden === false): schedulePostPaintIdleWork & scheduleDeferredAlertSync wait for rAF
        setGlobal("document", { hidden: false });
        let visiblePostPaintRan = 0;
        schedulePostPaintIdleWork(() => { visiblePostPaintRan++; }, 1800);
        assert(frames.getPendingCount() === 1 && ricQueue.length === 0, "Visible tab: schedulePostPaintIdleWork must wait for rAF before rIC");
        frames.flushNext();
        assert(ricQueue.length === 1 && ricQueue[0].opts?.timeout === 1800, "Visible tab: schedulePostPaintIdleWork must queue rIC after rAF");
        ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 50 });
        assert(visiblePostPaintRan === 1, "Visible tab: schedulePostPaintIdleWork callback must execute");

        // Hidden tab (document.hidden === true): schedulePostPaintIdleWork skips rAF and queues rIC directly
        setGlobal("document", { hidden: true });
        let hiddenPostPaintRan = 0;
        schedulePostPaintIdleWork(() => { hiddenPostPaintRan++; }, 1800);
        assert(frames.getPendingCount() === 0, `Hidden tab: schedulePostPaintIdleWork must skip rAF (got ${frames.getPendingCount()} queued)`);
        assert(ricQueue.length === 1 && ricQueue[0].opts?.timeout === 1800, "Hidden tab: schedulePostPaintIdleWork must queue rIC directly");
        ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 50 });
        assert(hiddenPostPaintRan === 1, "Hidden tab: schedulePostPaintIdleWork callback must execute without rAF");

        // scheduleDeferredAlertSync also defers past rAF when visible and bypasses rAF when hidden
        const winIdle = [];
        const mockWin = {
          location: { href: "https://amli.local/" },
          requestIdleCallback: (cb, opts) => { winIdle.push({ cb, opts }); return winIdle.length; }
        };
        installMockNotification({ permission: "granted", windowObj: mockWin });
        state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft" };

        setGlobal("document", { hidden: false });
        scheduleDeferredAlertSync();
        assert(winIdle.length === 0 && frames.getPendingCount() === 1, "Visible tab: scheduleDeferredAlertSync must wait for rAF before scheduling requestIdleCallback");
        frames.flushNext();
        assert(winIdle.length === 1 && winIdle[0].opts?.timeout === 2000, "Visible tab: scheduleDeferredAlertSync must schedule requestIdleCallback({ timeout: 2000 }) after rAF");
        // Drain the visible-tab callback so deferredAlertSyncScheduled resets before the hidden-tab test
        winIdle.shift().cb();
        await sleepReal(20);
        lazyHooks.runForegroundAlertCycle = undefined;

        setGlobal("document", { hidden: true });
        scheduleDeferredAlertSync();
        assert(frames.getPendingCount() === 0, `Hidden tab: scheduleDeferredAlertSync must skip rAF (got ${frames.getPendingCount()} queued)`);
        assert(winIdle.length === 1 && winIdle[0].opts?.timeout === 2000, "Hidden tab: scheduleDeferredAlertSync must schedule requestIdleCallback({ timeout: 2000 }) directly without rAF");
        winIdle.shift().cb();
        await sleepReal(20);

        // rescheduleAlertsIfChanged waits for rAF when visible, skips rAF and uses setTimeout(..., 0) when hidden
        await withMockEnv(
          { timers: true, globalKeys: ["document"], coreHooks: ["scheduleNextStationAlert", "triggerBackgroundAlertSync"] },
          ({ setGlobal: setScopedGlobal, timers }) => {
            let schedAlertCalls = 0;
            let bgSyncCalls = 0;
            coreHooks.scheduleNextStationAlert = () => { schedAlertCalls++; };
            coreHooks.triggerBackgroundAlertSync = () => { bgSyncCalls++; };
            const fakeCoreStations = () => [{ id: "dhuhr", name: "صلاة الظهر", time: new Date(Date.now() + 60000), isCore: true }];

            setScopedGlobal("document", { hidden: false });
            rescheduleAlertsIfChanged(true, fakeCoreStations);
            assert(frames.getPendingCount() === 1 && timers.timers.size === 0, "Visible tab: rescheduleAlertsIfChanged must wait for rAF before setTimeout");
            frames.flushNext();
            assert(timers.timers.size === 1 && [...timers.timers.values()][0].delay === 0, "Visible tab: rescheduleAlertsIfChanged must queue setTimeout(..., 0) after rAF");
            timers.flushAll();
            assert(schedAlertCalls === 1 && bgSyncCalls === 1, "Visible tab: rescheduleAlertsIfChanged must run alert reschedule after rAF + timer");

            setScopedGlobal("document", { hidden: true });
            rescheduleAlertsIfChanged(true, fakeCoreStations);
            assert(frames.getPendingCount() === 0, `Hidden tab: rescheduleAlertsIfChanged must skip rAF (got ${frames.getPendingCount()} queued)`);
            assert(timers.timers.size === 1 && [...timers.timers.values()][0].delay === 0, "Hidden tab: rescheduleAlertsIfChanged must fall back directly to setTimeout(..., 0)");
            timers.flushAll();
            assert(schedAlertCalls === 2 && bgSyncCalls === 2, "Hidden tab: rescheduleAlertsIfChanged must execute alert reschedule without rAF");
          }
        );

        // 9b. Post-interaction quiet scheduling in onFirstUserInteraction defers work past paint while flushing immediately on visibilitychange hidden
        await withMockEnv(
          { timers: true, globalKeys: ["document"] },
          ({ setGlobal: setScopedGlobal, timers }) => {
            let quietFired = 0;
            const docInteract = createMockDocument().doc;
            docInteract.hidden = false;
            setScopedGlobal("document", docInteract);
            onFirstUserInteraction(() => { quietFired++; }, { quiet: true, includeVisibilityHidden: true });
            docInteract.dispatch("pointerdown");
            assert(quietFired === 0 && frames.getPendingCount() === 1 && timers.timers.size === 0, "Quiet onFirstUserInteraction must NOT invoke callback synchronously during pointerdown");
            frames.flushNext();
            assert(quietFired === 0 && timers.timers.size === 1 && [...timers.timers.values()][0].delay === 0, "Quiet onFirstUserInteraction must schedule setTimeout(..., 0) after interaction paint rAF");
            timers.flushAll();
            assert(quietFired === 1 && docInteract.listenerCount() === 0, "Quiet onFirstUserInteraction must invoke callback once after paint frame and clean up listeners");

            // visibilitychange to hidden flushes immediately
            let visFired = 0;
            const docVis = createMockDocument().doc;
            docVis.hidden = false;
            setScopedGlobal("document", docVis);
            onFirstUserInteraction(() => { visFired++; }, { quiet: true, includeVisibilityHidden: true });
            docVis.visibilityState = "hidden";
            docVis.hidden = true;
            docVis.dispatch("visibilitychange");
            assert(visFired === 1 && docVis.listenerCount() === 0, "Quiet onFirstUserInteraction with includeVisibilityHidden must flush immediately on tab hide");

            // cleanup cancels pending quiet callback
            let cancelFired = 0;
            const docCancel = createMockDocument().doc;
            docCancel.hidden = false;
            setScopedGlobal("document", docCancel);
            const stopQuiet = onFirstUserInteraction(() => { cancelFired++; }, { quiet: true });
            docCancel.dispatch("keydown");
            stopQuiet();
            frames.flush();
            timers.flushAll();
            assert(cancelFired === 0, "Canceling quiet onFirstUserInteraction must prevent deferred callback execution");
          }
        );
        setGlobal("document", undefined);

        // 9b. Reactive Notification.permission cache: zero steady-state getter reads, onchange & ref-swap refresh
        let permGetterReads = 0;
        let backingPerm = "default";
        let permStatusObj = null;
        const swReg = {
          active: { postMessage() {} },
          showNotification() { return Promise.resolve(); }
        };
        setGlobal("navigator", {
          userAgent: "Mozilla/5.0 (Linux; Android 14)",
          serviceWorker: createMockServiceWorker({ reg: swReg }),
          permissions: {
            query: async () => {
              permStatusObj = { state: "prompt", onchange: null };
              return permStatusObj;
            }
          }
        });
        const SpyNotif = function SpyNotif() {};
        Object.defineProperty(SpyNotif, "permission", {
          configurable: true,
          get() { permGetterReads++; return backingPerm; }
        });
        setGlobal("Notification", SpyNotif);
        setGlobal("window", { location: { href: "https://amli.local/" }, Notification: SpyNotif });
        setGlobal("localStorage", createMockStorage());
        const spyTimers = createFakeTimerScheduler();
        setGlobal("setTimeout", spyTimers.setTimeout);
        setGlobal("clearTimeout", spyTimers.clearTimeout);
        state.location = { name: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
        state.coords = { lat: 32.0, lng: 44.33 };
        state.firedToday = {};

        const baseMs = Date.UTC(2026, 5, 15, 7, 0, 0);
        const coreStations = [
          { id: "dhuhr", name: "صلاة الظهر", time: new Date(baseMs + 2 * 60 * 60 * 1000), isCore: true },
          { id: "asr", name: "صلاة العصر", time: new Date(baseMs + 5 * 60 * 60 * 1000), isCore: true }
        ];

        // Warm-up call reads Notification.permission once; subsequent steady-state calls read it 0 times
        const firstStations = runForegroundAlertCycle(new Date(baseMs), coreStations, { syncSw: true });
        assert(permGetterReads === 1, `Initial permission read should hit getter once (got ${permGetterReads})`);
        permGetterReads = 0;
        for (let i = 1; i <= 10; i++) {
          const res = runForegroundAlertCycle(new Date(baseMs + i * 1000), coreStations, { syncSw: true });
          assert(res === firstStations, `Steady-state 1 Hz tick #${i} must hit foregroundCycleGuard and reuse cached alertStations ref`);
          syncScheduleToServiceWorker(new Date(baseMs + i * 1000), coreStations, false);
        }
        assert(permGetterReads === 0, `Steady-state renders and 1 Hz ticks must perform 0 Notification.permission getter reads (got ${permGetterReads})`);

        // Permissions API onchange updates cache reactively
        await sleepReal(10);
        assert(permStatusObj && typeof permStatusObj.onchange === "function", "getNotifPermission must subscribe to navigator.permissions.query({ name: 'notifications' }) onchange");
        backingPerm = "granted";
        permStatusObj.state = "granted";
        permStatusObj.onchange();
        assert(getNotifPermission() === "granted", "Permissions API onchange must update cached permission to 'granted'");
        setNotifPermissionCache("denied");
        assert(getNotifPermission() === "denied", "setNotifPermissionCache must update cached permission immediately");

        // force === true refreshes getter
        const readsBeforeForce = permGetterReads;
        syncScheduleToServiceWorker(new Date(baseMs + 15000), coreStations, true);
        assert(permGetterReads === readsBeforeForce + 1, "syncScheduleToServiceWorker(..., force=true) must refresh Notification.permission");

        // 9c. Backward clock jump & state ref mutation invalidate foregroundCycleGuard
        const prevPrefs = state.alertPrefs;
        state.alertPrefs = { ...prevPrefs, preAlertMinutes: 5 };
        const afterPrefChange = runForegroundAlertCycle(new Date(baseMs + 16000), coreStations, { syncSw: false });
        assert(afterPrefChange !== firstStations, "Mutating state.alertPrefs ref must invalidate foregroundCycleGuard");

        const backTick = runForegroundAlertCycle(new Date(baseMs + 12000), coreStations, { syncSw: false });
        assert(Array.isArray(backTick), "Backward time jump must invalidate foregroundCycleGuard and recompute cleanly");

        // Crossing station boundary invalidates guard and fires alert
        state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, dhuhr: true, soundMode: "off" };
        const atDhuhr = new Date(baseMs + 2 * 60 * 60 * 1000 + 1000);
        runForegroundAlertCycle(atDhuhr, coreStations, { syncSw: false });
        assert(Object.keys(state.firedToday).some(k => k.endsWith("-dhuhr")), "Crossing station boundary must bypass foregroundCycleGuard and fire station alert");
      }
    );
  }

  return finish("Foreground scheduling/dispatch verified across default/denied/granted/unsupported states, soundMode=off silence, Adhan & chime autoplay banner fallback, iOS Safari A2HS guidance, and v133 cache bust");
}




function extractSwPruneHelpers(swSrc) {
  const start = swSrc.indexOf("function formatUtcDateKey(");
  const end = swSrc.indexOf("\nasync function checkScheduledAlertsInSw(");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Could not locate pruneFiredMap helpers in sw.js");
  }
  const snippet = swSrc.slice(start, end) + "\n({ formatUtcDateKey, expandValidDayKeys, pruneFiredMap });";
  return runInVmSandbox(snippet, Object.create(null), "sw.js:pruneFiredMap").result;
}

function createSettingsAlertMockDom() {
  const dom = createNotificationMockDocument({
    page: "settings",
    extraElements: [
      // Settings inline alerts card elements
      ["settingsAlertsCard", "section"],
      ["settingsNotifStateBadge", "span"],
      ["settingsNotifStatusText", "p"],
      ["settingsNotifRecoverySteps", "ol", { hidden: true }],
      ["settingsNotifEnableBtn", "button", { hidden: true }],
      ["settingsNotifDisableBtn", "button"],
      ["alertPreOffsetSelect", "select"],
      ["alertSoundSelect", "select"],
      ["alertCacheStatus", "p", { hidden: true }],
      // Settings calc method summary
      ["settingsCalcMethodSummary", "span"]
    ]
  });

  const alertsCard = dom.byId.get("settingsAlertsCard");
  for (const [id, key] of [
    ["alertToggleFajr", "fajr"],
    ["alertToggleShuruq", "shuruq"],
    ["alertToggleDhuhr", "dhuhr"],
    ["alertToggleAsr", "asr"],
    ["alertToggleMaghrib", "maghrib"],
    ["alertToggleIsha", "isha"],
    ["alertToggleImsak", "imsak"],
    ["alertToggleNawafil", "nawafil"],
    ["alertToggleNightPrayer", "nightPrayer"],
    ["alertExtraStations", "extraStations"]
  ]) {
    const inp = dom.make("input", id);
    inp.setAttribute("data-alert-key", key);
    alertsCard.appendChild(inp);
  }

  return dom;
}

async function validateAlertsSchedule() {
  const { errors, assert, finish } = createAlertAssert("alerts-schedule");

  await withMockEnv(
    {
      preset: "alerts",
      storage: true,
      dom: createNotificationMockDocument({ page: "times", readyState: "loading", extraElements: ["snack", "snackMsg"] }),
      timers: true,
      globalKeys: ["Audio", "AudioContext", "caches"],
      state: [
        "coords", "calcSettings", "previewDate", "hijri", "hijriOffset",
        "timerFilters", "mafatih", "hijriDayBuckets"
      ],
      cleanup() {
        worshipCache.key = "";
      }
    },
    async ({ setGlobal, storage: ls }) => {
      const setNavigator = val => setGlobal("navigator", val);

    await import("../../assets/js/pages/times.js");
    const alertSyncMod = await import("../../assets/js/alert-sync.js");
    const checkFn = coreHooks.checkStationNotifications;
    const swSyncFn = coreHooks.syncScheduleToServiceWorker;
    assert(typeof checkFn === "function", "coreHooks.checkStationNotifications must be registered");
    assert(typeof swSyncFn === "function", "coreHooks.syncScheduleToServiceWorker must be registered");

    let osNotifCalls = 0;
    let audioPlayCalls = 0;
    const swMessages = [];

    const MockAudio = createMockAudioClass({
      onPlay: () => { audioPlayCalls++; return Promise.resolve(); }
    });
    const MockAudioContext = createMockAudioContextClass();

    const swReg = {
      active: { postMessage(msg) { swMessages.push(msg); } },
      showNotification(title, opts) { osNotifCalls++; return Promise.resolve({ title, opts }); }
    };
    const mockWindow = {
      location: { href: "https://amli.local/index.html" },
      Audio: MockAudio,
      AudioContext: MockAudioContext
    };
    installMockNotification({ permission: "granted", windowObj: mockWindow });
    setGlobal("Audio", MockAudio);
    setGlobal("AudioContext", MockAudioContext);
    setGlobal("caches", createMockCaches(true));
    setNavigator({
      userAgent: "Mozilla/5.0 (Linux; Android 14)",
      serviceWorker: createMockServiceWorker({ reg: swReg })
    });

    const setCity = (coords, cityAr, countryAr, tz, opts = {}) => applyCityState(coords, cityAr, countryAr, tz, opts);
    const buildAndSync = (now) => {
      worshipCache.key = "";
      const st = buildWorshipStations(now);
      return { stations: st, payload: swSyncFn(now, st, true) };
    };
    const verifyTwoWindowDistinctAlerts = async ({ label, t1, t2, tag1, tag2, expectedPerWindow = 1, firedTags = [tag1, tag2] }) => {
      osNotifCalls = 0;
      const w1 = buildAndSync(t1);
      assert(Boolean(w1.payload && w1.payload.stations.some(s => s.tag === tag1) && w1.payload.stations.some(s => s.tag === tag2)), `${label} SW payload must retain distinct ${tag1} and ${tag2} tags`);
      checkFn(t1, w1.stations);
      await sleepReal(10);
      assert(osNotifCalls === expectedPerWindow, `${label} Window 1: expected ${expectedPerWindow} notification(s), got ${osNotifCalls}`);
      const w2 = buildAndSync(t2);
      checkFn(t2, w2.stations);
      await sleepReal(10);
      assert(osNotifCalls === expectedPerWindow * 2, `${label} Window 2 must NOT be dropped (expected total ${expectedPerWindow * 2} notifications, got ${osNotifCalls})`);
      for (const ft of firedTags) {
        assert(state.firedToday[ft] === true, `${label}: ${ft} must be recorded in firedToday`);
      }
    };

    // 1. Post-midnight nightPrayer (layl) alert catch-up grace in America/New_York on 2026-03-09 (DST)
    state.previewDate = null;
    state.mafatih = [];
    state.hijriDayBuckets = null;
    setCity({ lat: 40.7128, lng: -74.006 }, "نيويورك", "الولايات المتحدة", "America/New_York", {
      calcSettings: "default", firedToday: {}, clearStorage: ls, savePrefs: true,
      alertPrefs: { ...normalizeAlertPrefs({}), nightPrayer: true, extraStations: false, hijriOccasions: false, soundMode: "chime" }
    });

    const nyRef = new Date("2026-03-09T04:00:00Z");
    const nyPrevTimes = PrayerTiming.computePrayerTimes(state.coords, PrayerTiming.shiftCalendarDate(nyRef, -1, "America/New_York"), state.calcSettings, { timeZone: "America/New_York" });
    const laylDate = nyPrevTimes.sunnah.nightPrayer;
    const laylMs = laylDate.getTime();
    assert(TzDate.getCivilDateKey(laylDate, "America/New_York") === "2026-03-09", `Expected NY DST nightPrayer on 2026-03-09, got ${TzDate.getCivilDateKey(laylDate, "America/New_York")}`);

    // At layl + 1s: active nocturnal sunnah must keep 2026-03-09 layl, never emit midnight, and fire once
    const tLaylPlus1s = new Date(laylMs + 1000);
    const { stations: stations1, payload: payload1 } = buildAndSync(tLaylPlus1s);
    const swLayl1 = payload1?.stations.find(s => s.id === "layl");
    assert(!payload1?.stations.some(s => s.id === "midnight"), "NY DST layl+1s: SW payload must NEVER include removed midnight station");
    assert(Boolean(swLayl1), "NY DST layl+1s: SW payload must include layl station");
    assert(swLayl1 && swLayl1.timeMs === laylMs, `NY DST layl+1s: layl time must remain ${laylDate.toISOString()}, got ${swLayl1 ? new Date(swLayl1.timeMs).toISOString() : "null"}`);
    assert(swLayl1 && swLayl1.tag === "2026-03-08-layl", `NY DST layl+1s: expected sunset-anchored tag 2026-03-08-layl, got ${swLayl1?.tag}`);
    osNotifCalls = 0;
    checkFn(tLaylPlus1s, stations1);
    await sleepReal(10);
    assert(osNotifCalls === 1, `NY DST layl+1s: expected 1 layl notification, got ${osNotifCalls}`);
    assert(state.firedToday["2026-03-08-layl"] === true, "NY DST layl+1s: firedToday must record 2026-03-08-layl");

    // At layl + 4m59s: still inside grace window, must stay on 2026-03-08 night and NOT double-fire
    const tLaylPlus4m59s = new Date(laylMs + ALERT_CATCHUP_MS - 1000);
    const { stations: stations2, payload: payload2 } = buildAndSync(tLaylPlus4m59s);
    const swLayl2 = payload2?.stations.find(s => s.id === "layl");
    assert(swLayl2 && swLayl2.timeMs === laylMs, `NY DST layl+4m59s: layl must stay at ${laylDate.toISOString()}`);
    checkFn(tLaylPlus4m59s, stations2);
    await sleepReal(10);
    assert(osNotifCalls === 1, `NY DST layl+4m59s: layl must not double-fire (got ${osNotifCalls})`);

    // At layl + 5m01s: past grace window, next night's 2026-03-09-layl is present in SW payload
    const { payload: payload3 } = buildAndSync(new Date(laylMs + ALERT_CATCHUP_MS + 1000));
    const swLayl3 = payload3?.stations.find(s => s.tag === "2026-03-09-layl");
    assert(Boolean(swLayl3), `NY DST layl+5m01s: SW payload must include next night 2026-03-09-layl (got ${JSON.stringify(payload3?.stations.filter(s => s.id === "layl").map(s => s.tag))})`);

    // 2. Late-night 23:56 alert cross-midnight deduplication (no duplicate at 00:00:05)
    setCity({ lat: 59.9139, lng: 10.7522 }, "أوسلو", "النرويج", "Europe/Oslo", {
      firedToday: {}, clearStorage: ls, savePrefs: true,
      alertPrefs: { ...normalizeAlertPrefs({}), isha: true, soundMode: "adhan_najaf" }
    });
    const fakeStations = [{ id: "isha", name: "صلاة العشاء", time: new Date("2026-06-21T21:56:00Z"), endTime: new Date("2026-06-21T23:30:00Z") }];
    osNotifCalls = 0;
    audioPlayCalls = 0;
    checkFn(new Date("2026-06-21T21:56:15Z"), fakeStations);
    await sleepReal(10);
    assert(osNotifCalls === 1 && audioPlayCalls === 1 && state.firedToday["2026-06-21-isha"] === true, `23:56 alert: expected 1 notif/audio and 2026-06-21-isha (notif=${osNotifCalls}, audio=${audioPlayCalls})`);
    checkFn(new Date("2026-06-21T22:00:05Z"), fakeStations);
    await sleepReal(10);
    assert(osNotifCalls === 1 && audioPlayCalls === 1, `00:00:05 cross-midnight check: expected 0 duplicates (notif=${osNotifCalls}, audio=${audioPlayCalls})`);
    assert(JSON.parse(ls.getItem(FIRED_ALERTS_KEY) || "{}")["2026-06-21-isha"] === true, "00:00:05 cross-midnight check: 3-day window must retain 2026-06-21-isha");

    // 3. Post-sunset SW payload tag parity (tomorrow's prayers carry tomorrow's civil date)
    state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: true, fastRecommended: true, nightPrayerBeforeNawafil: false };
    setCity(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
      savePrefs: true,
      alertPrefs: { ...normalizeAlertPrefs({}), imsak: true, subh: true, dhuhr: true, asr: true, maghrib: true, isha: true, midnight: true }
    });
    const baghdadEvening = new Date("2026-06-21T17:30:00Z");
    const { payload: eveningPayload } = buildAndSync(baghdadEvening);
    assert(eveningPayload && eveningPayload.dayKey === "2026-06-21", `Expected Baghdad evening dayKey=2026-06-21, got ${eveningPayload?.dayKey}`);
    for (const id of ["imsak", "subh", "dhuhr", "asr"]) {
      const item = eveningPayload?.stations.find(s => s.id === id && !s.isPreAlert && s.timeMs > baghdadEvening.getTime());
      assert(Boolean(item), `Post-sunset SW payload missing station '${id}'`);
      if (item) {
        const expectedDay = TzDate.getCivilDateKey(new Date(item.timeMs), "Asia/Baghdad");
        assert(expectedDay === "2026-06-22" && item.tag === `2026-06-22-${id}`, `Post-sunset station '${id}' should be 2026-06-22-${id}, got ${expectedDay} / ${item.tag}`);
      }
    }

    // 4. sw.js pruneFiredMap 3-day civil-date window
    const { pruneFiredMap } = extractSwPruneHelpers(SW_SOURCE);
    const pruned = pruneFiredMap({ "2026-06-19-subh": true, "2026-06-20-isha": true, "2026-06-21-dhuhr": true, "2026-06-22-subh": true, "2026-06-23-subh": true }, "2026-06-21");
    assert(!pruned["2026-06-19-subh"] && pruned["2026-06-20-isha"] === true && pruned["2026-06-21-dhuhr"] === true && pruned["2026-06-22-subh"] === true && !pruned["2026-06-23-subh"], "sw.js pruneFiredMap must preserve only the 3-day civil-date window around 2026-06-21");

    // 5. Lazy alert-sync.js background sync from empty state.stations, disable fast-path, and sw.js firedCacheQueue
    const { syncAlertScheduleFromState } = await import(repoPath("assets/js/alert-sync.js"));
    const { triggerBackgroundAlertSync } = await import(repoPath("assets/js/core-app.js"));
    state.stations = [];
    const lazyPayload = syncAlertScheduleFromState({ now: baghdadEvening, force: true });
    assert(lazyPayload && Array.isArray(lazyPayload.stations) && lazyPayload.stations.length > 0, "alert-sync.js syncAlertScheduleFromState must build stations when state.stations is empty");
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: false });
    const prevSyncHook = coreHooks.syncScheduleToServiceWorker;
    coreHooks.syncScheduleToServiceWorker = undefined;
    const disabledPayload = triggerBackgroundAlertSync({ now: baghdadEvening, force: true });
    coreHooks.syncScheduleToServiceWorker = prevSyncHook;
    assert(disabledPayload && Array.isArray(disabledPayload.stations) && disabledPayload.stations.length === 0, "triggerBackgroundAlertSync must fast-path empty stations: [] when alerts are disabled");

    // 6. Pre-sunset SW payload includes tomorrow's Imsak & Fajr, stale state.stations refreshes, and core-app.js re-syncs on sunset rollover
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: true, imsak: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, midnight: true });
    const baghdadNoon = new Date("2026-06-21T10:00:00Z");
    const { stations: noonStations, payload: noonPayload } = buildAndSync(baghdadNoon);
    for (const tag of ["2026-06-22-subh", "2026-06-22-imsak", "2026-06-22-iftar"]) {
      assert(Boolean(noonPayload?.stations.some(s => s.tag === tag)), `Pre-sunset SW payload must include tomorrow's ${tag}`);
    }
    const filtersBeforeFastOff = state.timerFilters;
    state.timerFilters = { ...filtersBeforeFastOff, fastObligatory: false, fastRecommended: false };
    const { payload: noFastPayload } = buildAndSync(baghdadNoon);
    assert(Boolean(noFastPayload) && !noFastPayload.stations.some(s => /-(imsak|iftar)(-pre-\d+)?$/.test(s.tag)), "Fasting filters OFF must remove imsak/iftar (and their pre-alerts) from the SW payload");
    state.timerFilters = filtersBeforeFastOff;
    worshipCache.key = "";

    state.stations = noonStations;
    const staleRefreshPayload = syncAlertScheduleFromState({ now: baghdadEvening, force: true });
    assert(Boolean(staleRefreshPayload && staleRefreshPayload.stations.some(s => s.tag === "2026-06-22-subh") && staleRefreshPayload.dayKey === "2026-06-21"), "syncAlertScheduleFromState must refresh stale stations when worshipCache is invalid");

    // 7. Pre-Fajr alert sync includes same-day Maghrib, Isha, and their pre-alerts in both times.js and alert-sync.js (v179)
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, preAlertMinutes: 10 });
    const baghdadPreFajr = new Date("2026-06-21T00:15:00Z");
    const { stations: preFajrStations, payload: preFajrTimesPayload } = buildAndSync(baghdadPreFajr);
    state.stations = preFajrStations;
    const preFajrLazyPayload = syncAlertScheduleFromState({ now: baghdadPreFajr, force: true });
    for (const [label, pl] of [["pages/times.js", preFajrTimesPayload], ["alert-sync.js", preFajrLazyPayload]]) {
      for (const expectedTag of ["2026-06-21-subh", "2026-06-21-maghrib", "2026-06-21-maghrib-pre-10", "2026-06-21-isha", "2026-06-21-isha-pre-10", "2026-06-22-subh"]) {
        assert(Boolean(pl && pl.stations.some(s => s.tag === expectedTag)), `Pre-Fajr ${label} SW payload must include ${expectedTag}`);
      }
    }

    // 8. DST fall-back / two consecutive Islamic nights' nocturnal alerts on the same civil date (v186)
    setCity({ lat: 39.7684, lng: -86.1581 }, "إنديانابوليس", "الولايات المتحدة", "America/Indiana/Indianapolis", {
      firedToday: {}, clearStorage: ls, savePrefs: true,
      alertPrefs: { ...normalizeAlertPrefs({}), enabled: true, nightPrayer: true, extraStations: false, hijriOccasions: false, soundMode: "chime" }
    });
    const night1Layl = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-10-31T16:00:00Z"), state.calcSettings, { timeZone: "America/Indiana/Indianapolis" }).sunnah.nightPrayer;
    const night2Layl = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-11-01T16:00:00Z"), state.calcSettings, { timeZone: "America/Indiana/Indianapolis" }).sunnah.nightPrayer;
    assert(TzDate.getCivilDateKey(night1Layl, "America/Indiana/Indianapolis") === "2026-11-01" && TzDate.getCivilDateKey(night2Layl, "America/Indiana/Indianapolis") === "2026-11-01", "Indianapolis DST fall-back test requires both Oct 31 and Nov 1 nightPrayer on civil date 2026-11-01");
    await verifyTwoWindowDistinctAlerts({
      label: "DST fall-back",
      t1: new Date(night1Layl.getTime() + 1000),
      t2: new Date(night2Layl.getTime() + 1000),
      tag1: "2026-10-31-layl",
      tag2: "2026-11-01-layl",
      expectedPerWindow: 1,
      firedTags: ["2026-10-31-layl", "2026-11-01-layl"]
    });

    // 9. High-latitude Tromso morning alerts crossing local midnight retain distinct solar-day tags (v215)
    const tromsoCoords = { lat: 69.6492, lng: 18.9553 };
    const tromsoTz = "Europe/Oslo";
    setCity(tromsoCoords, "ترومسو", "النرويج", tromsoTz);
    const ALL_ALERTS_OFF = { enabled: true, fajr: false, shuruq: false, dhuhr: false, asr: false, maghrib: false, isha: false, imsak: false, midnight: false, extraStations: false, preAlertMinutes: 0, soundMode: "chime" };

    // 9a. MuslimWorldLeague imsak-pre-15 on 2026-03-20 and 2026-03-21
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, method: "MuslimWorldLeague", adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, fajr: -78 } };
    state.firedToday = {};
    ls.clear();
    const prevHijriOffsetForImsak = state.hijriOffset;
    const prevHijriForImsak = state.hijri;
    state.hijriOffset = 12;
    state.hijri = { year: 1447, month: 10, day: 13 };
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), ...ALL_ALERTS_OFF, imsak: true, preAlertMinutes: 15 });
    const imsakPre1 = new Date(PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-20T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz }).pt.fajr.getTime() - 25 * 60000);
    const imsakPre2 = new Date(PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-21T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz }).pt.fajr.getTime() - 25 * 60000);
    assert(TzDate.getCivilDateKey(imsakPre1, tromsoTz) === "2026-03-20" && TzDate.getCivilDateKey(imsakPre2, tromsoTz) === "2026-03-20", "Tromso MWL test requires both Day 1 & Day 2 imsak-pre-15 on civil date 2026-03-20");
    await verifyTwoWindowDistinctAlerts({ label: "Tromso MWL", t1: new Date(imsakPre1.getTime() + 1000), t2: new Date(imsakPre2.getTime() + 1000), tag1: "2026-03-20-imsak-pre-15", tag2: "2026-03-21-imsak-pre-15" });
    state.hijriOffset = prevHijriOffsetForImsak;
    state.hijri = prevHijriForImsak;

    // 9b. Tehran subh on 2026-03-20 and 2026-03-21
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, method: "Tehran", adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, fajr: -108 } };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), ...ALL_ALERTS_OFF, fajr: true });
    const tehDay1 = PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-20T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz });
    const tehDay2 = PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-21T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz });
    assert(TzDate.getCivilDateKey(tehDay1.pt.fajr, tromsoTz) === "2026-03-20" && TzDate.getCivilDateKey(tehDay2.pt.fajr, tromsoTz) === "2026-03-20", "Tromso Tehran test requires both Day 1 & Day 2 subh on civil date 2026-03-20");
    await verifyTwoWindowDistinctAlerts({ label: "Tromso Tehran", t1: new Date(tehDay1.pt.fajr.getTime() + 1000), t2: new Date(tehDay2.pt.fajr.getTime() + 1000), tag1: "2026-03-20-subh", tag2: "2026-03-21-subh" });

    // 10. High-latitude Reykjavik summer solstice (prevSunset after civil midnight) includes all 5 obligatory prayers for today
    const reykjavikCoords = { lat: 64.1466, lng: -21.9426 };
    const reykjavikTz = "Atlantic/Reykjavik";
    const REYKJAVIK_BASE_PREFS = { ...normalizeAlertPrefs({}), enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, iftar: false, preAlertMinutes: 0, soundMode: "chime" };
    setCity(reykjavikCoords, "ريكيافيك", "آيسلندا", reykjavikTz, {
      calcSettings: "default", firedToday: {}, clearStorage: ls, savePrefs: true, alertPrefs: REYKJAVIK_BASE_PREFS
    });
    const reykjavikSolstice = new Date("2026-06-21T00:01:00Z");
    const reykjavikPrevDay = PrayerTiming.computePrayerTimes(reykjavikCoords, { year: 2026, month: 6, day: 20 }, state.calcSettings, { timeZone: reykjavikTz });
    assert(reykjavikPrevDay.pt.sunset > reykjavikSolstice, `Reykjavik solstice test requires prevSunset after 2026-06-21T00:01:00Z (got ${reykjavikPrevDay.pt.sunset.toISOString()})`);
    const { stations: solsticeStations, payload: solsticePayload } = buildAndSync(reykjavikSolstice);
    const solsticeTags = Array.isArray(solsticePayload?.stations) ? solsticePayload.stations.map(s => s.tag) : [];
    assert(new Set(solsticeTags).size === solsticeTags.length, "Reykjavik solstice SW payload must not contain duplicate station tags");
    for (const expectedTag of ["2026-06-21-subh", "2026-06-21-dhuhr", "2026-06-21-asr", "2026-06-21-maghrib", "2026-06-21-isha"]) {
      assert(solsticeTags.includes(expectedTag), `Reykjavik solstice SW payload must include today's obligatory prayer ${expectedTag}`);
    }

    const scheduleFn = coreHooks.scheduleNextStationAlert;
    assert(typeof scheduleFn === "function", "coreHooks.scheduleNextStationAlert must be registered");
    const nextSolsticeAlert = scheduleFn(reykjavikSolstice, solsticeStations.filter(s => s?.time && s.time <= reykjavikSolstice));
    assert(Boolean(nextSolsticeAlert) && nextSolsticeAlert.id === "subh" && TzDate.getCivilDateKey(new Date(nextSolsticeAlert.time), reykjavikTz) === "2026-06-21", "Reykjavik solstice scheduleNextStationAlert must schedule 2026-06-21 subh");
    scheduleFn(reykjavikSolstice, [], []);

    // 10b. Reykjavik solstice with nightPrayer: true keeps tonight's 2026-06-20-layl alert (and never emits midnight) in foreground (warm & cold cache) and SW sync
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({ ...REYKJAVIK_BASE_PREFS, nightPrayer: true, extraStations: false, hijriOccasions: false });
    const expectedSolsticeLaylMs = reykjavikPrevDay.sunnah.nightPrayer.getTime();
    const expectedSolsticeNightStartMs = reykjavikPrevDay.sunnah.start.getTime();
    const { stations: solsticeLaylStations, payload: solsticeLaylPayload } = buildAndSync(reykjavikSolstice);
    for (const [cacheLabel, clearCache] of [["warm-cache", false], ["cold-cache", true]]) {
      if (clearCache) worshipCache.key = "";
      const built = alertSyncMod.buildAlertStations(reykjavikSolstice, solsticeLaylStations);
      const layl = built.find(s => s?.id === "layl");
      assert(!built.some(s => s?.id === "midnight"), `Reykjavik solstice ${cacheLabel} foreground must never emit removed midnight`);
      assert(Boolean(layl?.time?.getTime() === expectedSolsticeLaylMs && layl?.nightStart?.getTime() === expectedSolsticeNightStartMs), `Reykjavik solstice ${cacheLabel} foreground must include tonight's 2026-06-20 layl`);
    }
    const solsticeLaylTags = Array.isArray(solsticeLaylPayload?.stations) ? solsticeLaylPayload.stations.map(s => s.tag) : [];
    const swLaylItem = solsticeLaylPayload?.stations?.find(s => s.tag === "2026-06-20-layl");
    assert(new Set(solsticeLaylTags).size === solsticeLaylTags.length && Boolean(swLaylItem && swLaylItem.timeMs === expectedSolsticeLaylMs) && !solsticeLaylPayload?.stations?.some(s => s.id === "midnight"), "Reykjavik solstice SW payload must include unique 2026-06-20-layl and omit midnight");

    // 11. Null guards: buildAlertSpecialStations(null, null, null, false) and alert-sync with state.coords = null must not throw
    const nullSpecials = WorshipSchedule.buildAlertSpecialStations(null, null, null, false);
    assert(Boolean(nullSpecials && !("midnight" in nullSpecials) && nullSpecials.shuruq && nullSpecials.shuruq.time === null), `buildAlertSpecialStations(null, null, null, false) must return safe null shuruq without midnight (got ${JSON.stringify(nullSpecials)})`);
    state.coords = null;
    worshipCache.key = "";
    worshipCache.alertSpecials = null;
    assert(alertSyncMod.getAlertSpecialStations(reykjavikSolstice) === null, "getAlertSpecialStations must return null when state.coords is null");
    const nullCoordEmptyAlerts = alertSyncMod.buildAlertStations(reykjavikSolstice, []);
    assert(Array.isArray(nullCoordEmptyAlerts) && nullCoordEmptyAlerts.length === 0, "buildAlertStations must return [] when state.coords is null and stations is empty");
    const nullCoordWithStation = alertSyncMod.buildAlertStations(reykjavikSolstice, [
      { id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-06-21T13:29:00Z") }
    ]);
    assert(Array.isArray(nullCoordWithStation) && nullCoordWithStation.length === 1 && nullCoordWithStation[0].id === "dhuhr", "buildAlertStations must still collect non-empty stations when specials is null");
    assert(alertSyncMod.scheduleNextStationAlert(reykjavikSolstice, []) === null, "scheduleNextStationAlert must return null without throwing when state.coords is null");
    }
  );

  // 12. Settings inline alerts card, prayer calc summary sync, defaultsVersion=3 migration & ensureCitiesLoaded
  {
  // 1–2. Structural checks on settings.html & location-hub.js (static checks in ALERT_SOURCE_CHECKS)
  const settingsHtml = readText("settings.html");
  const locationHubJs = readText("assets/js/location-hub.js");

  const alertsCardStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsCardEnd = settingsHtml.indexOf("</section>", alertsCardStart);
  const alertsCardHtml = alertsCardStart >= 0 && alertsCardEnd > alertsCardStart ? settingsHtml.slice(alertsCardStart, alertsCardEnd) : "";
  const swMatches = alertsCardHtml.match(/class="sw"/g) || [];
  assert(swMatches.length === 12, `#settingsAlertsCard must render 12 M3 .sw switches (found ${swMatches.length})`);
  assert(alertsCardHtml.includes('class="notif-select-wrap"') && (alertsCardHtml.match(/class="notif-select-wrap"/g) || []).length === 2 && (alertsCardHtml.match(/href="[^"]*#ic-expand_more"/g) || []).length >= 2, "#settingsAlertsCard must wrap both selects in .notif-select-wrap with #ic-expand_more chevrons");
  for (const lockedId of ["alertToggleFajr", "alertToggleDhuhr", "alertToggleMaghrib"]) {
    assert(new RegExp(`<input[^>]*id="${lockedId}"[^>]*checked[^>]*disabled|<input[^>]*id="${lockedId}"[^>]*disabled[^>]*checked`).test(alertsCardHtml), `settings.html must mark #${lockedId} as checked disabled`);
  }
  assert(/<input[^>]*id="alertToggleImsak"[^>]*>/.test(alertsCardHtml) && !/<input[^>]*id="alertToggleImsak"[^>]*\bdisabled\b/.test(alertsCardHtml), "settings.html must keep #alertToggleImsak enabled (NOT disabled)");

  // 1c. Regression guards: prayer calculation settings absent from location modal & responsive manual coordinates accordion
  const openLocationModalMatch = locationHubJs.match(/function openLocationModal\([\s\S]*?\nfunction openCalcSettingsModal\(/);
  assert(Boolean(openLocationModalMatch), "location-hub.js must define openLocationModal before openCalcSettingsModal");
  if (openLocationModalMatch) {
    const locModalBody = openLocationModalMatch[0];
    assert(!locModalBody.includes("إعدادات حساب أوقات الصلاة") && !locModalBody.includes("حساب الأوقات") && !locModalBody.includes("hubTabCalc") && !locModalBody.includes("hub-tabs"), "openLocationModal in location-hub.js must NOT render prayer calculation settings or hub calc tabs");
    assert(locModalBody.includes('id="locManualDetails"') && locModalBody.includes("إدخال الإحداثيات يدوياً") && locModalBody.includes("isLocManualDefaultOpen()"), "openLocationModal must render #locManualDetails ('إدخال الإحداثيات يدوياً') initialized via isLocManualDefaultOpen()");
  }

  // 3. Runtime tests: live calc summary sync, inline alerts sync, and permission/location states
  await withMockEnv(
    {
      preset: "alerts",
      storage: true,
      dom: createSettingsAlertMockDom(),
      timers: true,
      state: ["calcSettings"]
    },
    ({ setGlobal, deleteGlobal, dom, storage: ls }) => {
      const setNavigator = value => setGlobal("navigator", value);

    // 3a. applyCalcSettingsUpdate live-updates #settingsCalcMethodSummary without reload
    state.calcSettings = { ...DEFAULT_CALC_SETTINGS, method: "Jafari" };
    syncSettingsCalcSummary();
    assert(dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Jafari").labelAr, "Initial #settingsCalcMethodSummary must display Jafari label");
    for (const method of ["Tehran", "UmmAlQura", "Jafari"]) {
      applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS, method });
      assert(dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta(method).labelAr, `applyCalcSettingsUpdate('${method}') must immediately update #settingsCalcMethodSummary`);
    }

    // 3b. syncAlertPrefsUI updates toggles, pre-alert offset, and Adhan clip optgroup inside #settingsAlertsCard
    const defaultAlerts = normalizeAlertPrefs({});
    assert(defaultAlerts.defaultsVersion === 5 && defaultAlerts.fajr === true && defaultAlerts.dhuhr === true && defaultAlerts.maghrib === true && defaultAlerts.imsak === true && defaultAlerts.extraStations === true && defaultAlerts.hijriOccasions === true && defaultAlerts.shuruq === false && defaultAlerts.asr === false && defaultAlerts.isha === false && defaultAlerts.nawafil === false && defaultAlerts.nightPrayer === false && !("midnight" in defaultAlerts), "Default alert prefs must have defaultsVersion=5, fajr/dhuhr/maghrib/imsak/extraStations/hijriOccasions ON, all other 5 optional alerts (including nawafil/nightPrayer) OFF, and midnight removed");

    // Locked obligatory prayers cannot be turned off via normalizeAlertPrefs or saveAlertPrefs
    const forcedNorm = normalizeAlertPrefs({ fajr: false, dhuhr: false, maghrib: false, imsak: false });
    assert(forcedNorm.fajr === true && forcedNorm.dhuhr === true && forcedNorm.maghrib === true && forcedNorm.imsak === false, "normalizeAlertPrefs must unconditionally force fajr/dhuhr/maghrib=true while allowing imsak=false");
    const forcedSave = saveAlertPrefs({ fajr: false, dhuhr: false, maghrib: false, imsak: false });
    assert(forcedSave.defaultsVersion === 5 && forcedSave.fajr === true && forcedSave.dhuhr === true && forcedSave.maghrib === true && forcedSave.imsak === false, "saveAlertPrefs must unconditionally force fajr/dhuhr/maghrib=true while persisting imsak=false at defaultsVersion=5");

    // 3b-migration. One-time defaultsVersion: 5 migration matrix
    const migrationCases = [
      {
        label: "Pre-v2 legacy with default Home toggles",
        payload: { enabled: true, fajr: false, shuruq: true, dhuhr: false, asr: true, maghrib: false, isha: true, imsak: false, midnight: true, nightPrayer: true, extraStations: true, preAlertMinutes: 10, soundMode: "adhan_najaf", stationSoundModes: { fajr: "adhan_hijaz" } },
        expected: { defaultsVersion: 5, enabled: true, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: false, asr: false, isha: false, nawafil: false, nightPrayer: false, extraStations: true, hijriOccasions: true, preAlertMinutes: 10, soundMode: "adhan_najaf" },
        check: (res) => {
          assert(!("midnight" in res), "Pre-v2 legacy migration must strip removed midnight key");
          assert(res.stationSoundModes.fajr === "adhan_hijaz", "Pre-v2 legacy migration must preserve stationSoundModes.fajr");
          const persisted = JSON.parse(ls.getItem(ALERT_PREFS_KEY) || "{}");
          assert(persisted.defaultsVersion === 5 && persisted.fajr === true && persisted.dhuhr === true && persisted.maghrib === true && persisted.imsak === true && persisted.extraStations === true && persisted.hijriOccasions === true && persisted.nawafil === false && persisted.asr === false && !("midnight" in persisted), "loadAlertPrefs() must persist defaultsVersion=5 after migrating pre-v2 legacy payload");
          saveAlertPrefs({ ...res, imsak: false, asr: true, extraStations: false, nawafil: true, hijriOccasions: false });
          const reloaded = loadAlertPrefs();
          assert(reloaded.defaultsVersion === 5 && reloaded.imsak === false && reloaded.asr === true && reloaded.extraStations === false && reloaded.nawafil === true && reloaded.hijriOccasions === false && reloaded.fajr === true && reloaded.dhuhr === true && reloaded.maghrib === true, "Migration must NOT re-run once defaultsVersion=5 is stored");
        }
      },
      {
        label: "v249 (defaultsVersion=2) preserves user choices and enables deeds/occasions",
        payload: { defaultsVersion: 2, enabled: true, fajr: false, dhuhr: false, maghrib: false, imsak: false, midnight: true, shuruq: true, asr: false, isha: true, extraStations: true, nightPrayer: false, preAlertMinutes: 5, soundMode: "tonal", stationSoundModes: { dhuhr: "adhan_mashhad" }, userMutedAlerts: { asr: true } },
        expected: { defaultsVersion: 5, enabled: true, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: true, asr: false, isha: true, extraStations: true, nawafil: false, hijriOccasions: true, nightPrayer: false, preAlertMinutes: 5, soundMode: "tonal" },
        check: (res) => assert(!("midnight" in res) && res.stationSoundModes.dhuhr === "adhan_mashhad" && res.userMutedAlerts.asr === true, "v249 migration must strip midnight and preserve stationSoundModes and userMutedAlerts")
      },
      {
        label: "v3 -> v5 upgrades deeds/occasions ON while keeping nawafil OFF",
        payload: { defaultsVersion: 3, enabled: true, fajr: true, dhuhr: true, maghrib: true, imsak: false, asr: true, extraStations: false, hijriOccasions: false },
        expected: { defaultsVersion: 5, enabled: true, fajr: true, dhuhr: true, maghrib: true, imsak: false, asr: true, extraStations: true, nawafil: false, hijriOccasions: true }
      },
      {
        label: "v3 -> v5 respects userMutedAlerts for extraStations and hijriOccasions",
        payload: { defaultsVersion: 3, enabled: true, extraStations: false, hijriOccasions: false, userMutedAlerts: { extraStations: true, hijriOccasions: true } },
        expected: { defaultsVersion: 5, enabled: true, extraStations: false, nawafil: false, hijriOccasions: false },
        check: (res) => assert(res.userMutedAlerts.extraStations === true && res.userMutedAlerts.hijriOccasions === true, "v3 -> v5 migration must preserve userMutedAlerts for extraStations & hijriOccasions")
      },
      {
        label: "v3 -> v5 respects global enabled=false",
        payload: { defaultsVersion: 3, enabled: false, extraStations: false, hijriOccasions: false },
        expected: { defaultsVersion: 5, enabled: false, extraStations: false, nawafil: false, hijriOccasions: false }
      },
      {
        label: "v4 -> v5 strips midnight, defaults nawafil=false, and preserves extraStations/nightPrayer",
        payload: { defaultsVersion: 4, enabled: true, fajr: true, dhuhr: true, maghrib: true, midnight: true, extraStations: true, nightPrayer: false, hijriOccasions: true },
        expected: { defaultsVersion: 5, enabled: true, fajr: true, dhuhr: true, maghrib: true, extraStations: true, nawafil: false, nightPrayer: false, hijriOccasions: true },
        check: (res) => assert(!("midnight" in res), "v4 -> v5 migration must strip removed midnight preference")
      },
      {
        label: "Pre-v2 legacy with active Home toggles + userMutedAlerts",
        storage: { [SHURUQ_TOGGLE_KEY]: "1", [ASR_FADILA_TOGGLE_KEY]: "1", [ISHA_OPT_TOGGLE_KEY]: "0", [TIMER_FILTERS_STORAGE_KEY]: JSON.stringify({ nawafil: true, nightPrayer: false }) },
        payload: { enabled: true, fajr: false, shuruq: false, dhuhr: true, asr: true, maghrib: false, isha: true, imsak: false, midnight: true, extraStations: false, nightPrayer: false, userMutedAlerts: { asr: true } },
        expected: { defaultsVersion: 5, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: true, asr: false, isha: false, extraStations: true, nawafil: false, hijriOccasions: true, nightPrayer: true },
        check: (res) => assert(!("midnight" in res) && res.userMutedAlerts.asr === true, "Pre-v2 legacy migration must strip midnight and preserve userMutedAlerts.asr")
      },
      {
        label: "Pre-v2 legacy with global enabled=false",
        keepStorage: true,
        payload: { defaultsVersion: 1, enabled: false, fajr: false, dhuhr: false, maghrib: false, shuruq: true, asr: true, isha: true, extraStations: true, nightPrayer: true },
        expected: { defaultsVersion: 5, enabled: false, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: false, asr: false, isha: false, extraStations: false, nawafil: false, hijriOccasions: false, nightPrayer: false }
      }
    ];

    // 3b-deeds. Individual timed deeds replace coarse group alerts (morning_deeds/eve_deeds/ghuroob/sahar) when extraStations=true
    {
      const sampleMorning = { id: "morning_deeds", name: "أعمال الصباح", isCore: true, time: new Date("2026-12-25T05:30:00+03:00") };
      const sampleEve = { id: "eve_deeds", name: "أعمال الليلة", isCore: true, time: new Date("2026-12-25T17:00:00+03:00") };
      const sampleGhuroob = { id: "ghuroob", name: "أذكار الغروب", isCore: true, time: new Date("2026-12-25T16:45:00+03:00") };
      const sampleSahar = { id: "sahar", name: "أعمال السحر", isCore: true, time: new Date("2026-12-25T04:45:00+03:00") };
      const sampleDeedSingle = {
        id: "m-9",
        name: "دعاء الصباح",
        isCore: false,
        time: new Date("2026-12-25T05:44:00+03:00"),
        rawItem: { id: 9, title: "دعاء الصباح", schedule_mode: "timed", execution_window: { recurrence: "daily", start_anchor: "fajr", start_offset_mins: 14 } }
      };
      const sampleDeedMulti = {
        id: "m-3",
        name: "التعقيبات المشتركة",
        isCore: false,
        time: new Date("2026-12-25T05:40:00+03:00"),
        rawItem: {
          id: 3,
          title: "التعقيبات المشتركة",
          schedule_mode: "timed",
          execution_window: { recurrence: "daily", prayer_triggers: ["fajr", "dhuhr", "asr", "maghrib", "isha"], trigger_position: "after", start_anchor: "fajr", start_offset_mins: 10 }
        }
      };
      const sampleAstro = AstroEngine.computePrayerTimes(
        { lat: 33.3152, lng: 44.3661 },
        new Date("2026-12-25T12:00:00+03:00"),
        { method: "Jafari" },
        { timeZone: "Asia/Baghdad" }
      );
      const sampleClockHour = {
        id: "m-449",
        name: "أعمال الساعة الأولى",
        isCore: false,
        isStandaloneTimed: true,
        time: new Date("2026-12-25T07:05:00+03:00"),
        rawItem: { id: 449, title: "أعمال الساعة الأولى", schedule_mode: "timed", execution_window: { recurrence: "daily", day_hour: 1 } }
      };
      const sampleClockNudba = {
        id: "m-304",
        name: "دعاء الندبة",
        isCore: false,
        isStandaloneTimed: true,
        time: new Date("2026-12-25T07:20:00+03:00"),
        rawItem: { id: 304, title: "دعاء الندبة", schedule_mode: "timed", execution_window: { recurrence: "weekly", weekdays: [5], start_anchor: "sunrise", end_anchor: "dhuhr" } }
      };
      const sampleClockWasiyya = {
        id: "m-503",
        name: "صلاة الوصية",
        isCore: false,
        isStandaloneTimed: true,
        time: new Date("2026-12-25T17:15:00+03:00"),
        rawItem: { id: 503, title: "صلاة الوصية", schedule_mode: "timed", execution_window: { recurrence: "daily", start_anchor: "maghrib", end_anchor: "isha" } }
      };
      const sampleGhufayla = { id: "ghufayla", name: "صلاة الغفيلة", isCore: true, time: new Date("2026-12-25T17:20:00+03:00") };
      const sampleNafilaMaghrib = { id: "nafila_maghrib", name: "نافلة المغرب", isCore: true, time: new Date("2026-12-25T17:12:00+03:00") };
      const sampleWatira = { id: "watira", name: "صلاة الوتيرة", isCore: true, time: new Date("2026-12-25T18:40:00+03:00") };
      const onList = collectAlertStationsFromList(
        [sampleMorning, sampleEve, sampleGhuroob, sampleSahar, sampleNafilaMaghrib, sampleGhufayla, sampleWatira, sampleDeedSingle, sampleDeedMulti, sampleClockHour, sampleClockNudba, sampleClockWasiyya],
        null,
        normalizeAlertPrefs({ enabled: true, extraStations: true, nawafil: false, preAlertMinutes: 10 }),
        { baseTimes: sampleAstro, civilDow: 5 }
      );
      const clockHourDeed = onList.find(s => s.isDeedAlert && s.deedId === 449);
      const clockNudbaDeed = onList.find(s => s.isDeedAlert && s.deedId === 304);
      assert(!onList.some(s => ["morning_deeds", "eve_deeds", "ghuroob", "sahar", "ghufayla", "nafila_maghrib", "watira"].includes(s.id)) && !onList.some(s => s.isDeedAlert && (s.deedId === 3 || s.deedId === 9 || s.deedId === 503)) && Boolean(clockHourDeed) && clockHourDeed.id === "deed_449" && clockHourDeed.alertKind === "dua" && clockHourDeed.url === "/aml?id=449" && Boolean(clockNudbaDeed) && clockNudbaDeed.id === "deed_304" && clockNudbaDeed.alertKind === "dua" && clockNudbaDeed.url === "/aml?id=304" && !onList.some(s => s.isPreAlert), `collectAlertStationsFromList with extraStations=true, nawafil=false must include Clock standalone deeds (#449, #304) and exclude prayer-drawer deeds (#3, #9), #503 (nawafil), coarse groups, ghufayla, and nawafil without pre-alerts (got ${JSON.stringify(onList.map(s => ({ id: s.id, url: s.url, slotKey: s.slotKey })))})`);
      const nawafilOnlyList = collectAlertStationsFromList(
        [sampleMorning, sampleEve, sampleGhuroob, sampleSahar, sampleNafilaMaghrib, sampleGhufayla, sampleWatira, sampleDeedSingle, sampleDeedMulti, sampleClockWasiyya],
        null,
        normalizeAlertPrefs({ enabled: true, extraStations: false, nawafil: true, preAlertMinutes: 10 }),
        { baseTimes: sampleAstro, civilDow: 5 }
      );
      const clockWasiyyaDeed = nawafilOnlyList.find(s => s.isDeedAlert && s.deedId === 503);
      assert(nawafilOnlyList.some(s => s.id === "nafila_maghrib") && nawafilOnlyList.some(s => s.id === "watira") && Boolean(clockWasiyyaDeed) && clockWasiyyaDeed.alertPrefKey === "nawafil" && !nawafilOnlyList.some(s => ["ghufayla", "deed_9", "deed_3_fajr"].includes(s.id)) && !nawafilOnlyList.some(s => s.isPreAlert), `collectAlertStationsFromList with nawafil=true, extraStations=false must include nafila_maghrib/watira/#503 and exclude ghufayla & regular timed deeds (got ${JSON.stringify(nawafilOnlyList.map(s => s.id))})`);
      // Timed deed category routing: layl deeds -> nightPrayer/layl, nafilah deeds (including #503) -> nawafil/nawafil, regular deeds -> extraStations/deeds
      for (const [input, expPref, expTopic, expPrefix] of [
        ["صلاة الليل", "nightPrayer", "layl", "deeds_slot_layl_"],
        ["تعقيبات صلاة الليل", "nightPrayer", "layl", "deeds_slot_layl_"],
        ["نافلة المغرب", "nawafil", "nawafil", "deeds_slot_nawafil_"],
        ["صلاة الوصية", "nawafil", "nawafil", "deeds_slot_nawafil_"],
        [{ id: 503, title: "صلاة الوصية" }, "nawafil", "nawafil", "deeds_slot_nawafil_"],
        [{ id: "m-503", title: "عنوان مخصص" }, "nawafil", "nawafil", "deeds_slot_nawafil_"],
        [{ id: "deed_503", title: "عنوان مخصص" }, "nawafil", "nawafil", "deeds_slot_nawafil_"],
        [{ deedId: 503, name: "عنوان مخصص" }, "nawafil", "nawafil", "deeds_slot_nawafil_"],
        ["صلاة الليلة الأولى من كل شهر", "extraStations", "deeds", "deeds_slot_"],
        ["دعاء الصباح", "extraStations", "deeds", "deeds_slot_"]
      ]) {
        const routed = resolveTimedDeedAlertTarget(input);
        assert(routed.prefKey === expPref && routed.topicStationId === expTopic && routed.slotPrefix === expPrefix, `resolveTimedDeedAlertTarget(${JSON.stringify(input)}) must route to ${expPref}/${expTopic}/${expPrefix} (got ${JSON.stringify(routed)})`);
      }
      const coreWorship = WorshipSchedule.buildCoreWorshipStations({
        pt: sampleAstro.pt,
        sunnah: sampleAstro.sunnah,
        now: new Date("2026-12-25T12:00:00+03:00")
      });
      assert(coreWorship.some(s => s.id === "ghufayla"), "buildCoreWorshipStations must still include ghufayla in the worship schedule even though its alert is removed");
      const offList = collectAlertStationsFromList(
        [sampleMorning, sampleEve, sampleDeedSingle, sampleDeedMulti],
        null,
        normalizeAlertPrefs({ enabled: true, extraStations: false }),
        { baseTimes: sampleAstro, civilDow: 5 }
      );
      assert(offList.length === 0, `collectAlertStationsFromList must exclude individual deeds when extraStations=false (got ${JSON.stringify(offList.map(s => s.id))})`);
    }

    // 3b-phase. Annual phase matching: month-end sunset rollover (30 Ramadan & 30 Rajab 1447) + eve_dates precedence (Shaban 1448 deed 120)
    withPatched(
      state,
      { hijriOffset: 0, location: { ...BAGHDAD_LOCATION, source: "city" } },
      () => {
        const extraOnPrefs = normalizeAlertPrefs({ enabled: true, extraStations: true, preAlertMinutes: 0 });
        const homeIndex = JSON.parse(readText("data/mafatih_home_index.json"));
        const byHomeId = new Map(homeIndex.map(it => [it.id, it]));
        const byCatalogId = new Map(TIMED_DEEDS_CATALOG.map(it => [it.id, it]));

        // Prayer-drawer deeds (131-134, 104, 120) must be excluded from TIMED_DEEDS_CATALOG and collectAlertStationsFromList,
        // while resolveTimedDeedInstancesForDay still enforces strict Hijri day/night phase boundaries.
        const ramadanEndAstro = AstroEngine.computePrayerTimes(
          { lat: 33.3152, lng: 44.3661 },
          new Date("2026-03-19T12:00:00+03:00"),
          { method: "Jafari" },
          { timeZone: "Asia/Baghdad" }
        );
        const ramadanIds = [131, 132, 133, 134];
        for (const id of [...ramadanIds, 104, 120, 3, 8, 408, 413, 436]) {
          assert(!byCatalogId.has(id), `Prayer/group-drawer deed ${id} must NOT be in TIMED_DEEDS_CATALOG`);
        }
        const ramadanStations = ramadanIds.map(id => {
          const rawItem = byHomeId.get(id);
          return { id: `m-${id}`, name: rawItem.title, isCore: false, time: ramadanEndAstro.pt.fajr, rawItem };
        });
        const ramadanDayH = resolveHijriCivilDate(2026, 3, 19);
        const ramadanNightH = resolveHijriCivilDate(2026, 3, 20);
        assert(ramadanDayH?.year === 1447 && ramadanDayH?.month === 9 && ramadanDayH?.day === 30 && ramadanNightH?.year === 1447 && ramadanNightH?.month === 10 && ramadanNightH?.day === 1, `Expected 2026-03-19 -> 1447-09-30 and 2026-03-20 -> 1447-10-01 (got ${JSON.stringify(ramadanDayH)} / ${JSON.stringify(ramadanNightH)})`);
        const ramadanCollected = collectAlertStationsFromList(ramadanStations, null, extraOnPrefs, {
          baseTimes: ramadanEndAstro,
          civilDow: 4,
          dayHijri: ramadanDayH,
          nextNightHijri: ramadanNightH,
          dayMonthLen: monthLen(1447, 9),
          nightMonthLen: monthLen(1447, 10)
        });
        assert(ramadanCollected.filter(s => s.isDeedAlert).length === 0, `Prayer-drawer Ramadan deeds 131-134 must NOT be emitted by collectAlertStationsFromList (got ${ramadanCollected.length})`);
        for (const id of ramadanIds) {
          const rawItem = byHomeId.get(id);
          const instances = resolveTimedDeedInstancesForDay({
            items: [rawItem],
            schedule: ramadanEndAstro,
            dayHijri: ramadanDayH,
            nextNightHijri: ramadanNightH,
            civilDow: 4,
            dayMonthLen: monthLen(1447, 9),
            nightMonthLen: monthLen(1447, 10)
          });
          const keys = instances.map(x => `deed_${id}_${x.triggerKey}`).sort();
          const expected = [`deed_${id}_asr`, `deed_${id}_dhuhr`, `deed_${id}_fajr`];
          assert(JSON.stringify(keys) === JSON.stringify(expected), `30 Ramadan 1447: deed ${id} must resolve only fajr/dhuhr/asr without Eid eve spillover (got ${JSON.stringify(keys)})`);
        }

        // 30 Rajab 1447 (2026-01-19) -> 1 Shaban eve: Rajab deed 104 must be excluded from alerts and resolve only fajr, dhuhr, asr
        const rajabEndAstro = AstroEngine.computePrayerTimes(
          { lat: 33.3152, lng: 44.3661 },
          new Date("2026-01-19T12:00:00+03:00"),
          { method: "Jafari" },
          { timeZone: "Asia/Baghdad" }
        );
        const deed104 = byHomeId.get(104);
        const rajabCollected = collectAlertStationsFromList(
          [{ id: "m-104", name: deed104.title, isCore: false, time: rajabEndAstro.pt.fajr, rawItem: deed104 }],
          null,
          extraOnPrefs,
          { baseTimes: rajabEndAstro, civilDow: 1 }
        );
        assert(rajabCollected.filter(s => s.isDeedAlert && s.deedId === 104).length === 0, `Prayer-drawer Rajab deed 104 must NOT be emitted by collectAlertStationsFromList`);
        const rajabDayH = resolveHijriCivilDate(2026, 1, 19);
        const rajabNightH = resolveHijriCivilDate(2026, 1, 20);
        const rajabInstances = resolveTimedDeedInstancesForDay({
          items: [deed104],
          schedule: rajabEndAstro,
          dayHijri: rajabDayH,
          nextNightHijri: rajabNightH,
          civilDow: 1,
          dayMonthLen: monthLen(rajabDayH.year, rajabDayH.month),
          nightMonthLen: monthLen(rajabNightH.year, rajabNightH.month)
        });
        const rajabIds = rajabInstances.map(x => `deed_104_${x.triggerKey}`).sort();
        assert(JSON.stringify(rajabIds) === JSON.stringify(["deed_104_asr", "deed_104_dhuhr", "deed_104_fajr"]), `30 Rajab 1447: deed 104 must resolve only fajr/dhuhr/asr without 1 Shaban eve spillover (got ${JSON.stringify(rajabIds)})`);

        // Full-month Shaban 1448 (2027-01-08 .. 2027-02-10) for deed 120: 30 daytime + 1 sunset (15 Shaban eve) in resolver, excluded from alerts
        const deed120 = byHomeId.get(120);
        let shabanDayCount = 0;
        const shabanNightDates = [];
        for (let d = new Date("2027-01-08T12:00:00+03:00"); d <= new Date("2027-02-10T12:00:00+03:00"); d = new Date(d.getTime() + 86400000)) {
          const civil = TzDate.getCivilDate(d, "Asia/Baghdad");
          const nextCivil = TzDate.shiftCivilDate(civil, 1);
          const dayH = resolveHijriCivilDate(civil.year, civil.month, civil.day);
          const nightH = resolveHijriCivilDate(nextCivil.year, nextCivil.month, nextCivil.day);
          const dayAstro = AstroEngine.computePrayerTimes(BAGHDAD_COORDS, d, { method: "Jafari" }, { timeZone: BAGHDAD_TZ });
          const instances = resolveTimedDeedInstancesForDay({
            items: [deed120],
            schedule: dayAstro,
            dayHijri: dayH,
            nextNightHijri: nightH,
            civilDow: civil.dow,
            dayMonthLen: monthLen(dayH.year, dayH.month),
            nightMonthLen: monthLen(nightH.year, nightH.month)
          });
          for (const inst of instances) {
            if (inst.isNight) shabanNightDates.push(`${civil.key}|${nightH.year}-${nightH.month}-${nightH.day}`);
            else shabanDayCount++;
          }
          if ((dayH.month === 8 && dayH.day === 10) || (nightH.month === 8 && nightH.day === 15)) {
            const clientCollected = collectAlertStationsFromList(
              [{ id: "m-120", name: deed120.title, isCore: false, time: dayAstro.pt.dhuhr, rawItem: deed120 }],
              null,
              extraOnPrefs,
              {
                baseTimes: dayAstro,
                civilDow: civil.dow,
                dayHijri: dayH,
                nextNightHijri: nightH,
                dayMonthLen: monthLen(dayH.year, dayH.month),
                nightMonthLen: monthLen(nightH.year, nightH.month)
              }
            ).filter(s => s.isDeedAlert && s.deedId === 120);
            assert(clientCollected.length === 0, `Non-standalone deed 120 must NOT be emitted by collectAlertStationsFromList on ${civil.key}`);
          }
        }
        assert(shabanDayCount === 30 && shabanNightDates.length === 1 && shabanNightDates[0].endsWith("|1448-8-15"), `Shaban 1448 deed 120 must emit 30 daytime alerts and 1 sunset alert on 15 Shaban eve (got day=${shabanDayCount}, nights=${JSON.stringify(shabanNightDates)})`);
        // Direct unit check on resolveTimedDeedPhaseMatch for explicit eve_dates precedence
        const phaseNonEve = resolveTimedDeedPhaseMatch(deed120.execution_window, {
          dayHijri: { year: 1448, month: 8, day: 10 },
          nextNightHijri: { year: 1448, month: 8, day: 11 },
          civilDow: 1,
          dayMonthLen: 30,
          nightMonthLen: 30
        });
        assert(phaseNonEve.matchDay === true && phaseNonEve.matchNight === false, `resolveTimedDeedPhaseMatch must evaluate eve_dates before all_month on non-eve Shaban nights (got ${JSON.stringify(phaseNonEve)})`);
      }
    );
    for (const mc of migrationCases) {
      if (!mc.keepStorage) ls.clear();
      if (mc.storage) for (const [k, v] of Object.entries(mc.storage)) ls.setItem(k, v);
      ls.setItem(ALERT_PREFS_KEY, JSON.stringify(mc.payload));
      const migrated = loadAlertPrefs();
      for (const [k, exp] of Object.entries(mc.expected)) {
        assert(migrated[k] === exp, `${mc.label}: expected ${k}=${JSON.stringify(exp)}, got ${JSON.stringify(migrated[k])}`);
      }
      if (mc.check) mc.check(migrated);
    }
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...defaultAlerts,
      fajr: false,
      shuruq: false,
      maghrib: false,
      imsak: true,
      extraStations: true,
      preAlertMinutes: 10,
      soundMode: "adhan_najaf"
    });
    syncAlertPrefsUI();
    for (const [id, checked, disabled, desc] of [
      ["alertToggleFajr", true, true, "keep #alertToggleFajr checked and disabled"],
      ["alertToggleDhuhr", true, true, "keep #alertToggleDhuhr checked and disabled"],
      ["alertToggleMaghrib", true, true, "keep #alertToggleMaghrib checked and disabled"],
      ["alertToggleImsak", true, false, "keep #alertToggleImsak checked and enabled"],
      ["alertToggleShuruq", false, false, "uncheck #alertToggleShuruq and keep it enabled"]
    ]) {
      const el = dom.byId.get(id);
      assert(el.checked === checked && el.disabled === disabled, `syncAlertPrefsUI must ${desc}`);
    }
    assert(dom.byId.get("alertExtraStations").checked === true, "syncAlertPrefsUI must check #alertExtraStations");
    assert(dom.byId.get("alertPreOffsetSelect").value === "10", "syncAlertPrefsUI must set #alertPreOffsetSelect to 10");
    assert(dom.byId.get("alertSoundSelect").value === "adhan_najaf", "syncAlertPrefsUI must set #alertSoundSelect to adhan_najaf");
    assert(dom.byId.get("alertSoundSelect").children.some(c => c.getAttribute("data-adhan-group") === "1"), "syncAlertPrefsUI must populate Adhan optgroup in #alertSoundSelect");

    // bindAlertToggleContainer ignores onchange on locked obligatory keys and allows toggling imsak OFF/ON
    bindAlertToggleContainer(dom.byId.get("settingsAlertsCard"));
    const fajrInp = dom.byId.get("alertToggleFajr");
    fajrInp.checked = false;
    fajrInp.disabled = false;
    fajrInp.onchange();
    assert(fajrInp.checked === true && fajrInp.disabled === true && state.alertPrefs.fajr === true, "bindAlertToggleContainer must ignore onchange on locked #alertToggleFajr and restore checked/disabled");
    const imsakInp = dom.byId.get("alertToggleImsak");
    imsakInp.checked = false;
    imsakInp.onchange();
    assert(state.alertPrefs.imsak === false && loadAlertPrefs().imsak === false, "bindAlertToggleContainer must allow toggling #alertToggleImsak OFF and persist across reload");
    imsakInp.checked = true;
    imsakInp.onchange();
    assert(state.alertPrefs.imsak === true && loadAlertPrefs().imsak === true, "bindAlertToggleContainer must allow toggling #alertToggleImsak back ON and persist across reload");

    // 3c. syncNotifBtn mirrors permission status to both #notifPopover and #settingsAlertsCard without default-location warning
    state.location = { cityAr: "العمارة", lat: 31.8356, lng: 47.1448, tz: "Asia/Baghdad", source: "default" };
    const MockNotifDefault = installMockNotification({ permission: "default", href: "https://amli.local/settings.html" });
    setNavigator({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 });
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifEnableBtn").hidden === false, "default permission must show #settingsNotifEnableBtn");

    MockNotifDefault.permission = "granted";
    dom.byId.get("notifDisableBtn").setAttribute("aria-label", "stale-override");
    dom.byId.get("settingsNotifDisableBtn").setAttribute("aria-label", "stale-override");
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifStateBadge").textContent === "مفعّلة", "granted permission must set #settingsNotifStateBadge to مفعّلة");
    assert(dom.byId.get("settingsNotifEnableBtn").hidden === false && dom.byId.get("settingsNotifEnableBtn").getAttribute("aria-pressed") === "true", "granted permission must keep #settingsNotifEnableBtn visible with aria-pressed='true' alongside #settingsNotifDisableBtn");
    // WCAG 2.5.3 Label in Name: disable buttons must NOT carry overriding aria-label in enabled or disabled states
    assert(dom.byId.get("notifDisableBtn").getAttribute("aria-label") === null && dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-label") === null, "Enabled state must remove/omit aria-label on #notifDisableBtn and #settingsNotifDisableBtn (WCAG 2.5.3 Label in Name)");
    assert(dom.byId.get("notifDisableBtn").getAttribute("aria-pressed") === "false" && dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "false", "Enabled state must set aria-pressed='false' on notification disable buttons");

    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), enabled: false });
    syncNotifBtn();
    assert(dom.byId.get("notifDisableBtn").getAttribute("aria-label") === null && dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-label") === null, "Disabled state must remove/omit aria-label on #notifDisableBtn and #settingsNotifDisableBtn (WCAG 2.5.3 Label in Name)");
    assert(dom.byId.get("notifDisableBtn").getAttribute("aria-pressed") === "true" && dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "true", "Disabled state must set aria-pressed='true' on notification disable buttons");
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), enabled: true });

    state.location = { cityAr: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
    syncNotifBtn();

    // iOS Safari unsupported Notification recovery instructions mirrored to settings card
    deleteGlobal("Notification");
    setGlobal("window", { location: { href: "https://amli.local/settings.html" } });
    setNavigator({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5
    });
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifRecoverySteps").hidden === false, "iOS Safari must show #settingsNotifRecoverySteps");
    assert(dom.byId.get("settingsNotifRecoverySteps").innerHTML.includes("إضافة إلى الشاشة الرئيسية"), "iOS Safari #settingsNotifRecoverySteps must include Add to Home Screen guidance");
    }
  );

  // 4. Excused-day alert suppression, occasion routing, SW delivery, and 1 Hz cache invalidation
  {
    const {
      collectAlertStationsFromList,
      buildHijriOccasionAlertsForDate,
      buildAlertStations,
      buildSwSchedulePayload,
      scheduleNextStationAlert,
      syncScheduleToServiceWorker,
      runForegroundAlertCycle
    } = await import("../../assets/js/alert-sync.js");

    const swSrc = SW_SOURCE;
    await withMockEnv(
      {
        preset: "alerts",
        storage: true,
        timers: true,
        state: ["coords", "cityTimeZone", "calcSettings", "hijriOffset", "timerFilters", "excusedPauseActive", "worshipHistory", "showShuruq", "showAsrFadila", "showIshaOpt"],
        cleanup() { worshipCache.key = ""; }
      },
      async ({ setGlobal, storage }) => {
        const samplePrefs = { enabled: true, preAlertMinutes: 10, fajr: true, shuruq: true, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, midnight: true, hijriOccasions: true };
        const sampleStations = [
          { id: "subh", name: "صلاة الصبح", time: new Date(2026, 2, 10, 5, 0, 0) },
          { id: "dhuhr", name: "صلاة الظهر", time: new Date(2026, 2, 10, 12, 15, 0) }
        ];
        const sampleSpecials = {
          shuruq: { id: "shuruq", name: "الشروق", time: new Date(2026, 2, 10, 6, 20, 0) },
          imsak: { id: "imsak", name: "الإمساك", time: new Date(2026, 2, 10, 4, 50, 0) },
          midnight: { id: "midnight", name: "منتصف الليل الشرعي", time: new Date(2026, 2, 10, 23, 30, 0) }
        };
        const unmutedIds = collectAlertStationsFromList(sampleStations, sampleSpecials, samplePrefs, { excusedMuted: false }).map(s => s.id);
        assert(unmutedIds.includes("imsak") && unmutedIds.includes("imsak-pre-10") && !unmutedIds.includes("midnight"), "Unmuted alert stations must include imsak/imsak-pre-10 and never emit removed midnight");
        const mutedIds = collectAlertStationsFromList(sampleStations, sampleSpecials, samplePrefs, { excusedMuted: true }).map(s => s.id);
        assert(!mutedIds.includes("imsak") && !mutedIds.includes("imsak-pre-10") && !mutedIds.includes("midnight") && mutedIds.includes("shuruq"), `Excused-muted alert stations must omit imsak/imsak-pre-10/midnight while preserving shuruq (got ${JSON.stringify(mutedIds)})`);

        // Laylat al-Qadr 19 & 23 occasion alerts
        state.hijriOffset = 0;
        const mockPt = { fajr: new Date(2026, 2, 8, 5, 0, 0), sunrise: new Date(2026, 2, 8, 6, 20, 0), maghrib: new Date(2026, 2, 8, 18, 10, 0) };
        const foundQadr = new Map();
        for (let dayOffset = -20; dayOffset <= 40; dayOffset++) {
          for (const occ of buildHijriOccasionAlertsForDate(new Date(2026, 2, 1 + dayOffset, 12, 0, 0), samplePrefs, "UTC", mockPt)) {
            if (occ.id === "hijri_occ_9_19" || occ.id === "hijri_occ_9_23") foundQadr.set(occ.id, occ);
          }
        }
        for (const [qId, expectedUrl] of [["hijri_occ_9_19", "/?focus=occasion&occ=9-19&phase=eve"], ["hijri_occ_9_23", "/?focus=occasion&occ=9-23&phase=eve"]]) {
          const occ = foundQadr.get(qId);
          assert(Boolean(occ) && (occ.body.match(/\([^)]*\)/g) || []).length === 1 && occ.url === expectedUrl, `${qId} must be generated with 1 parenthetical date and route to ${expectedUrl}`);
        }

        // SW notificationclick routing across cold launch, warm /settings navigation, and / tab preference
        const occNotifData = { url: "/?focus=daily-deeds", stationId: "hijri_occ_9_19", stationName: "ليلة القدر الأولى", isPreAlert: false, isHijriOccasion: true };
        await runSwClickTable([
          {
            clients: [], data: occNotifData,
            check: res => {
              assert(typeof (res.sw.listeners.get("notificationclick") || [])[0] === "function", "sw.js must register a notificationclick listener");
              assert(res.openedUrls.length === 1 && res.openedUrls[0] === "https://amli.example/?focus=daily-deeds", "Cold launch occasion tap must open https://amli.example/?focus=daily-deeds");
            }
          },
          {
            clients: ["https://amli.example/settings"], data: occNotifData,
            check: (res, [actions]) => assert(res.openedUrls.length === 0 && actions.includes("navigate:https://amli.example/?focus=daily-deeds") && actions.includes("focus"), "Warm tap from /settings must navigate and focus client")
          },
          {
            clients: ["https://amli.example/tracker", "https://amli.example/"], data: occNotifData,
            check: (_res, [trackerActions, homeActions]) => assert(trackerActions.length === 0 && homeActions.includes("focus") && homeActions.includes("msg:FOCUS_DAILY_DEEDS"), "Warm tap with /tracker and / open must prefer / and post FOCUS_DAILY_DEEDS")
          }
        ]);

        // Per-station sunset-anchored excused filtering, SW delivery, preSig invalidation, and 1 Hz caching
        const baghdadCoords = { ...BAGHDAD_COORDS };
        const applyBaghdad = (opts = {}) => applyCityState(baghdadCoords, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, { withCityTimeZone: true, ...opts });
        applyBaghdad({
          calcSettings: "default", hijriOffset: 0, showAsrFadila: true, showIshaOpt: true,
          alertPrefs: { ...samplePrefs, nightPrayer: false, extraStations: false }
        });

        const runSwCheck = (schedule, nowMs) => runSwScheduleCheck(schedule, nowMs);

        const daytimeNow = new Date("2026-12-17T09:00:00Z");
        const dayDKey = coreHooks.getIslamicDayKey(daytimeNow);
        state.worshipHistory = { [dayDKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, { now: daytimeNow });
        const dayCore = buildCoreSlice(daytimeNow);
        const dayAlerts = buildAlertStations(daytimeNow, dayCore);
        const dayAlertIds = dayAlerts.map(s => s.id);
        assert(!dayAlertIds.includes("subh") && !dayAlertIds.includes("dhuhr") && !dayAlertIds.includes("asr") && !dayAlertIds.includes("maghrib") && !dayAlertIds.includes("isha") && !dayAlertIds.includes("imsak"), `Daytime excused mode must mute all civil-day obligatory stations & imsak (got ${JSON.stringify(dayAlertIds)})`);

        const dayPayload = buildSwSchedulePayload(daytimeNow, dayCore, dayAlerts);
        assert(Array.isArray(dayPayload.excusedWindows) && dayPayload.excusedWindows.length === 1 && dayPayload.excusedWindows[0][0] < dayPayload.excusedWindows[0][1] && daytimeNow.getTime() >= dayPayload.excusedWindows[0][0] && daytimeNow.getTime() < dayPayload.excusedWindows[0][1], `Daytime excused SW payload must include civil-day excusedWindows covering daytimeNow (got ${JSON.stringify(dayPayload.excusedWindows)})`);
        const tomorrowOblig = dayPayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id));
        assert(dayPayload.excusedPauseActive === false && tomorrowOblig.length === 5, `SW payload must expose excusedPauseActive=false and 5 tomorrow obligatory alerts (got ${tomorrowOblig.length})`);
        for (const st of tomorrowOblig) {
          const res = await runSwCheck(dayPayload, st.timeMs + 1000);
          assert(res.firedCount >= 1 && res.shown.some(n => n.tag === st.tag && n.badge === "./assets/icons/icon-192.png"), `SW checkScheduledAlertsInSw must fire tomorrow's ${st.id} with badge './assets/icons/icon-192.png'`);
        }
        const legacyPayload = { ...dayPayload, excusedMuted: true };
        delete legacyPayload.excusedPauseActive;
        assert((await runSwCheck(legacyPayload, tomorrowOblig[0].timeMs + 1000)).firedCount === 0, "SW must mute legacy payload with excusedMuted:true and no excusedPauseActive");

        const postSunsetNow = new Date("2026-12-17T16:00:00Z");
        const eveningCivilKey = coreHooks.getCivilWorshipDayKey(postSunsetNow);
        state.worshipHistory = { [eveningCivilKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, { now: postSunsetNow });
        const eveCore = buildCoreSlice(postSunsetNow);
        const evePayload = buildSwSchedulePayload(postSunsetNow, eveCore);
        assert(Array.isArray(evePayload.excusedWindows) && evePayload.excusedWindows.length === 1 && postSunsetNow.getTime() >= evePayload.excusedWindows[0][0] && postSunsetNow.getTime() < evePayload.excusedWindows[0][1], `Post-sunset excused SW payload must include active civil-day window covering postSunsetNow (got ${JSON.stringify(evePayload.excusedWindows)})`);
        assert(evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id)).length === 5, "Post-sunset excused civil day must retain all 5 tomorrow obligatory alerts");

        // J3 & J3b: preSig invalidation on excusedPauseActive, alertPrefs, calcSettings, coords, showAsrFadila
        const postedMsgs = [];
        installMockNotification({ permission: "granted" });
        const fakeTarget = { postMessage(msg) { postedMsgs.push(msg); } };
        setGlobal("navigator", { serviceWorker: createMockServiceWorker({ target: fakeTarget }) });
        state.worshipHistory = { [dayDKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, daytimeNow);
        worshipCache.key = "";
        const p1 = syncScheduleToServiceWorker(daytimeNow, dayCore, true);
        assert(p1 && p1.excusedPauseActive === false && p1.stations.some(s => s.id === "subh" && s.tag.startsWith("2026-12-18-")), "Initial non-pause sync must include tomorrow's Subh");
        setExcusedPauseActive(true, daytimeNow);
        const p2 = syncScheduleToServiceWorker(daytimeNow, dayCore, false);
        await Promise.resolve();
        assert(p2.excusedPauseActive === true && p2.stations.filter(s => ["imsak", "subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id)).length === 0 && postedMsgs.length >= 2 && postedMsgs[postedMsgs.length - 1].schedule.excusedPauseActive === true, "Non-forced sync after toggling excusedPauseActive must invalidate preSig and post updated schedule");

        for (const [label, refNow] of [["daytime", daytimeNow], ["pre-Fajr", new Date("2026-12-17T01:00:00Z")]]) {
          const winKey = coreHooks.getCivilWorshipDayKey(refNow);
          applyBaghdad({
            calcSettings: "default", hijriOffset: 0, showShuruq: false, showAsrFadila: true, showIshaOpt: true,
            alertPrefs: { enabled: true, preAlertMinutes: 10, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: false }
          });
          state.worshipHistory = { [winKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
          setExcusedPauseActive(false, refNow);
          const winCore = buildCoreSlice(refNow);
          const basePayload = syncScheduleToServiceWorker(refNow, winCore, true);
          await Promise.resolve();
          assert(basePayload && basePayload.stations.length > 0, `J3b (${label}): baseline forced sync must produce upcoming stations`);

          const runPreSigStep = async (stepLabel, mutate, checkFnStep, clearCache = false) => {
            const postsBefore = postedMsgs.length;
            if (clearCache) worshipCache.key = "";
            mutate();
            const pl = syncScheduleToServiceWorker(refNow, winCore, false);
            await Promise.resolve();
            assert(postedMsgs.length === postsBefore + 1 && checkFnStep(pl), `J3b (${label}): preSig must invalidate on ${stepLabel}`);
            return pl;
          };
          await runPreSigStep("alertPrefs.enabled=false", () => { state.alertPrefs = { ...state.alertPrefs, enabled: false }; }, pl => pl.stations.length === 0);
          await runPreSigStep("alertPrefs.enabled=true", () => { state.alertPrefs = { ...state.alertPrefs, enabled: true }; }, pl => pl.stations.length > 0);
          await runPreSigStep("alertPrefs.isha=false", () => { state.alertPrefs = { ...state.alertPrefs, isha: false }; }, pl => !pl.stations.some(s => s.id === "isha"));
          const withIshaPayload = await runPreSigStep("alertPrefs.isha=true", () => { state.alertPrefs = { ...state.alertPrefs, isha: true }; }, pl => pl.stations.some(s => s.id === "isha"));

          const findNextDay = (pl, id) => pl.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === id);
          const prevSubh = findNextDay(withIshaPayload, "subh");
          const adjFajrPayload = await runPreSigStep("calcSettings.adjustments.fajr", () => { state.calcSettings = { ...state.calcSettings, adjustments: { ...(state.calcSettings.adjustments || {}), fajr: 7 } }; }, pl => { const ns = findNextDay(pl, "subh"); return Boolean(prevSubh && ns && ns.timeMs === prevSubh.timeMs + 7 * 60 * 1000); }, true);
          const nextSubh = findNextDay(adjFajrPayload, "subh");
          const najafPayload = await runPreSigStep("same-timezone coord change", () => { applyCityState({ lat: 31.9996, lng: 44.3148 }, "النجف", "العراق", "Asia/Baghdad"); }, pl => { const ns = findNextDay(pl, "subh"); return Boolean(ns && ns.timeMs !== nextSubh.timeMs); }, true);
          const prevAsr = findNextDay(najafPayload, "asr");
          await runPreSigStep("showAsrFadila toggle", () => { state.showAsrFadila = false; }, pl => { const na = findNextDay(pl, "asr"); return Boolean(prevAsr && na && na.timeMs !== prevAsr.timeMs); }, true);
        }

        // J4: scheduleNextStationAlert next-day fallback parity
        applyBaghdad({
          calcSettings: "default", showAsrFadila: true, showIshaOpt: true, showShuruq: false, clearWorshipCache: true,
          alertPrefs: { enabled: true, preAlertMinutes: 0, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: true }
        });
        let ashuraEve = null;
        for (let d = 0; d < 365; d++) {
          const probe = new Date(Date.UTC(2026, 0, 1 + d, 9, 0, 0));
          if (buildHijriOccasionAlertsForDate(new Date(probe.getTime() + 86400000), state.alertPrefs, "Asia/Baghdad").some(o => o.id === "hijri_occ_1_10")) { ashuraEve = probe; break; }
        }
        assert(Boolean(ashuraEve), "Must locate 9 Muharram date preceding Ashura");
        if (ashuraEve) {
          setExcusedPauseActive(true, ashuraEve);
          worshipCache.key = "";
          const nextScheduled = scheduleNextStationAlert(ashuraEve, buildWorshipStations(ashuraEve).filter(s => s?.isCore));
          assert(nextScheduled && nextScheduled.id === "hijri_occ_1_10", "scheduleNextStationAlert must schedule next-day Ashura under excused pause");
        }
        setExcusedPauseActive(false, postSunsetNow);
        state.worshipHistory = { [eveningCivilKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        state.alertPrefs.hijriOccasions = false;
        state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: false, fastRecommended: false, nightPrayerBeforeNawafil: false };
        worshipCache.key = "";
        const nextPostExcuse = scheduleNextStationAlert(postSunsetNow, eveCore);
        assert(nextPostExcuse && (nextPostExcuse.id === "subh" || nextPostExcuse.id === "imsak"), "scheduleNextStationAlert must fall back to next-day post-excuse Subh/Imsak");

        // J4b: Pre-Fajr excused day with shuruq enabled must evaluate pre-Fajr same-day alerts so foreground matches SW
        const preFajrTehran = new Date("2026-06-15T01:30:00+03:30");
        applyCityState({ lat: 35.6892, lng: 51.389 }, "طهران", "إيران", "Asia/Tehran", {
          withCityTimeZone: true, calcSettings: "default", hijriOffset: 0, showShuruq: false, showAsrFadila: true, showIshaOpt: true,
          alertPrefs: { enabled: true, preAlertMinutes: 0, fajr: true, shuruq: true, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, iftar: false, nawafil: false, nightPrayer: false, extraStations: false, hijriOccasions: false }
        });
        setExcusedPauseActive(false, preFajrTehran);
        worshipCache.key = "";
        const preFajrExcusedKey = coreHooks.getCivilWorshipDayKey(preFajrTehran);
        state.worshipHistory = { [preFajrExcusedKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        worshipCache.key = "";
        const preFajrCore = buildWorshipStations(preFajrTehran).filter(s => s?.isCore);
        const preFajrAlerts = buildAlertStations(preFajrTehran, preFajrCore);
        assert(preFajrAlerts.some(s => s.id === "shuruq" && s.time.getTime() > preFajrTehran.getTime()), "Pre-Fajr excused-day alertStations must contain today's future shuruq");
        const preFajrSwPayload = buildSwSchedulePayload(preFajrTehran, preFajrCore, preFajrAlerts);
        const earliestSwFuture = preFajrSwPayload.stations.find(s => s.timeMs > preFajrTehran.getTime());
        const preFajrNext = scheduleNextStationAlert(preFajrTehran, preFajrCore, preFajrAlerts);
        assert(Boolean(preFajrNext) && Boolean(earliestSwFuture) && preFajrNext.id === earliestSwFuture.id && preFajrNext.time === earliestSwFuture.timeMs, `Pre-Fajr excused-day + shuruq must schedule target matching SW payload (fg=${JSON.stringify(preFajrNext)}, sw=${JSON.stringify(earliestSwFuture)})`);
        // Steady-state 1 Hz ticks on pre-Fajr excused day + shuruq must hit scheduler memo with 0 civil-day rebuilds
        {
          const origBuildCoreCheck = WorshipSchedule.buildCoreWorshipStations;
          let preFajrRebuilds = 0;
          withPatched(
            WorshipSchedule,
            { buildCoreWorshipStations: (...args) => { preFajrRebuilds++; return origBuildCoreCheck(...args); } },
            () => {
              for (let sec = 1; sec <= 3; sec++) {
                const tickNext = scheduleNextStationAlert(new Date(preFajrTehran.getTime() + sec * 1000), preFajrCore, preFajrAlerts);
                assert(tickNext && tickNext.id === earliestSwFuture.id && tickNext.time === earliestSwFuture.timeMs, "Pre-Fajr steady-state memo tick must preserve target");
              }
              assert(preFajrRebuilds === 0, `Pre-Fajr excused-day + shuruq 1 Hz ticks must perform 0 civil-day rebuilds (got ${preFajrRebuilds})`);
            }
          );
        }
        applyBaghdad({ clearWorshipCache: true });
        state.worshipHistory = { [eveningCivilKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        state.alertPrefs.shuruq = false;

        assert(scheduleNextStationAlert(postSunsetNow, []) === null, "scheduleNextStationAlert(now, []) must return null");
        state.alertPrefs.enabled = false;
        assert(scheduleNextStationAlert(postSunsetNow, eveCore) === null, "scheduleNextStationAlert with enabled=false must return null");

        // Scenario K1-K4: 1 Hz steady-state 0 storage reads / 0 civil-day rebuilds, cross-tab cache invalidation & in-place un-excuse
        const origGetItem = storage.getItem.bind(storage);
        let storageGetCount = 0;
        const origBuildCore = WorshipSchedule.buildCoreWorshipStations;
        let civilDayBuildCount = 0;
        await withPatched(storage, { getItem: key => { storageGetCount++; return origGetItem(key); } }, () =>
          withPatched(WorshipSchedule, { buildCoreWorshipStations: (...args) => { civilDayBuildCount++; return origBuildCore(...args); } }, () =>
            withMockEnv({ timers: true }, async ({ timers }) => {
          state.alertPrefs = { enabled: true, preAlertMinutes: 0, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, iftar: false, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: false };
          setExcusedPauseActive(false, daytimeNow);
          state.worshipHistory = {};
          const normCore = buildCoreSlice(daytimeNow);
          runForegroundAlertCycle(daytimeNow, normCore, { syncSw: false });
          storageGetCount = 0; civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) runForegroundAlertCycle(new Date(daytimeNow.getTime() + sec * 1000), normCore, { syncSw: false });
          assert(storageGetCount === 0 && civilDayBuildCount === 0, `Normal 1 Hz ticks must perform 0 storage reads & 0 civil-day builds (reads=${storageGetCount}, builds=${civilDayBuildCount})`);

          setExcusedPauseActive(false, postSunsetNow);
          state.worshipHistory = { [eveningCivilKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
          const excCore = buildCoreSlice(postSunsetNow);
          civilDayBuildCount = 0; timers.clear();
          runForegroundAlertCycle(postSunsetNow, excCore, { syncSw: false });
          const k1bTimerCb = [...timers.timers.values()].at(-1)?.fn;
          assert(civilDayBuildCount >= 1, "Single excused-day warm-up tick must build next-day schedule once");
          storageGetCount = 0; civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) runForegroundAlertCycle(new Date(postSunsetNow.getTime() + sec * 1000), excCore, { syncSw: false });
          assert(storageGetCount === 0 && civilDayBuildCount === 0, "Excused-day 1 Hz ticks must perform 0 storage reads & 0 civil-day builds");

          civilDayBuildCount = 0;
          scheduleNextStationAlert(new Date(postSunsetNow.getTime() - 1000), excCore);
          assert(civilDayBuildCount >= 1, "Backward time jump must bypass scheduler memo");

          assert(typeof k1bTimerCb === "function", "Expected scheduleNextStationAlert to register timeout callback");
          withPatched(coreHooks, { tickWorshipClock: () => {} }, () => k1bTimerCb());
          civilDayBuildCount = 0;
          assert(Boolean(scheduleNextStationAlert(new Date(postSunsetNow.getTime() + 1000), excCore)) && civilDayBuildCount >= 1, "Firing nextStationAlertTimer must clear memo and recompute");

          setExcusedPauseActive(true, daytimeNow);
          const pauseCore = buildCoreSlice(daytimeNow);
          civilDayBuildCount = 0;
          runForegroundAlertCycle(daytimeNow, pauseCore, { syncSw: false });
          assert(civilDayBuildCount >= 1, "Excused Pause warm-up tick must probe next-day schedule once");
          storageGetCount = 0; civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) runForegroundAlertCycle(new Date(daytimeNow.getTime() + sec * 1000), pauseCore, { syncSw: false });
          assert(storageGetCount === 0 && civilDayBuildCount === 0, "Excused Pause 1 Hz ticks must perform 0 storage reads & 0 civil-day builds");

          for (const [label, tBefore, tAfter] of [
            ["pre-Fajr", new Date("2026-12-17T01:00:00Z"), new Date("2026-12-17T03:00:00Z")],
            ["midnight", new Date("2026-12-17T20:59:58Z"), new Date("2026-12-17T21:00:02Z")],
            ["sunset", new Date("2026-12-17T13:00:00Z"), new Date("2026-12-17T15:00:00Z")]
          ]) {
            const boundaryCore = buildCoreSlice(tBefore);
            runForegroundAlertCycle(tBefore, boundaryCore, { syncSw: false });
            civilDayBuildCount = 0;
            runForegroundAlertCycle(new Date(tBefore.getTime() + 1000), boundaryCore, { syncSw: false });
            assert(civilDayBuildCount === 0, `${label} consecutive 1 Hz tick must hit scheduler memo`);
            runForegroundAlertCycle(tAfter, boundaryCore, { syncSw: false });
            assert(civilDayBuildCount >= 1, `Crossing ${label} boundary must invalidate scheduler memo`);
          }

          // K3: Cross-tab invalidation for excusedPauseActiveCache (cross-tab-sync.js and cold core-app.js)
          const crossTabMod = await import("../../assets/js/cross-tab-sync.js");
          setExcusedPauseActive(false, daytimeNow);
          storageGetCount = 0;
          assert(isExcusedPauseActiveCached() === false && storageGetCount === 0, "isExcusedPauseActiveCached() must serve cached false with 0 storage reads");
          storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
          assert(isExcusedPauseActiveCached() === false, "Cache must remain stale until invalidated");
          crossTabMod.handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: storage });
          assert(isExcusedPauseActiveCached() === true, "cross-tab-sync handleCrossTabStorageEvent(EXCUSED_PAUSE_ACTIVE_KEY) must invalidate cache");
          storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
          crossTabMod.handleCrossTabStorageEvent({ key: null, storageArea: storage });
          assert(isExcusedPauseActiveCached() === false, "cross-tab-sync handleCrossTabStorageEvent(key=null) must invalidate cache");
          storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
          crossTabMod.reconcileStorageChangesOnVisible({ immediate: true });
          assert(isExcusedPauseActiveCached() === true, "cross-tab-sync reconcileStorageChangesOnVisible() must invalidate cache");
          withPatched(lazyHooks, { handleCrossTabStorageEvent: undefined, reconcileStorageChangesOnVisible: undefined }, () => {
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: storage });
            assert(isExcusedPauseActiveCached() === false, "core-app handleCrossTabStorageEvent(EXCUSED_PAUSE_ACTIVE_KEY) must invalidate cache");
            storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
            handleCrossTabStorageEvent({ key: null, storageArea: storage });
            assert(isExcusedPauseActiveCached() === true, "core-app handleCrossTabStorageEvent(key=null) must invalidate cache");
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            reconcileStorageChangesOnVisible({ immediate: true });
            assert(isExcusedPauseActiveCached() === false, "core-app reconcileStorageChangesOnVisible() must invalidate cache");
          });
          storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
          assert(readExcusedPauseActive() === true, "readExcusedPauseActive() must read fresh storage value");
          storageGetCount = 0;
          assert(isExcusedPauseActiveCached() === true && storageGetCount === 0, "readExcusedPauseActive() must refresh excusedPauseActiveCache");

          // K4: Same-tab & cross-tab in-place un-excuse during prayer catch-up window using installMockNotification
          const dhuhrDayPt = PrayerTiming.computePrayerTimes(baghdadCoords, daytimeNow, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: "Asia/Baghdad" }).pt;
          const dhuhrPlus2m = new Date(dhuhrDayPt.dhuhr.getTime() + 2 * 60000);
          const dhuhrIslamicKey = coreHooks.getIslamicDayKey(dhuhrPlus2m);
          const firedNotifs = [];
          const swMessages = [];
          const swTarget = { postMessage(msg) { swMessages.push(msg); } };
          await withMockEnv(
            {
              notification: { permission: "granted", onConstruct: (title, options) => firedNotifs.push({ title, options }) },
              serviceWorker: createMockServiceWorker({ target: swTarget }),
              cleanup() { syncScheduleToServiceWorker(daytimeNow, [], true); }
            },
            async () => {
              applyBaghdad({ calcSettings: "default", firedToday: {} });
              setExcusedPauseActive(false, dhuhrPlus2m);
              storage.map.delete(FIRED_ALERTS_KEY);
              invalidateStorageCacheKey(FIRED_ALERTS_KEY);
              rehydrateFiredAlertsFromStorage(dhuhrPlus2m, { replace: true });
              storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [dhuhrIslamicKey]: { excused: true, stations: {}, dhikrTotal: 0, tasbihSessions: 0 } }));
              loadWorshipHistory(dhuhrPlus2m);
              const dhuhrCore = buildCoreSlice(dhuhrPlus2m);
              syncScheduleToServiceWorker(dhuhrPlus2m, dhuhrCore, true);
              await Promise.resolve();
              const excusedStations = runForegroundAlertCycle(dhuhrPlus2m, dhuhrCore, { syncSw: true });
              await Promise.resolve();
              assert(!excusedStations.some(s => s.id === "dhuhr"), "Excused day must mute Dhuhr in initial foregroundCycleGuard seed");

              const verifyInPlaceUnexcuse = async (label, atTime, unexcuseFn) => {
                const histRefBefore = state.worshipHistory;
                const notifsBefore = firedNotifs.length;
                const swBefore = swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length;
                unexcuseFn();
                assert(state.worshipHistory === histRefBefore, `${label} must mutate state.worshipHistory in place`);
                const afterStations = runForegroundAlertCycle(new Date(atTime.getTime() + 1000), dhuhrCore, { syncSw: true });
                await Promise.resolve();
                assert(afterStations.some(s => s.id === "dhuhr"), `${label} must invalidate foregroundCycleGuard and restore Dhuhr`);
                assert(firedNotifs.length > notifsBefore, `${label} must fire Dhuhr notification (fired=${firedNotifs.length})`);
                assert(swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length > swBefore, `${label} must sync SW`);
                return afterStations;
              };
              const afterSameTab = await verifyInPlaceUnexcuse("Same-tab in-place un-excuse", dhuhrPlus2m, () => setWorshipDayExcused(dhuhrIslamicKey, false, dhuhrPlus2m));
              recordWorshipDhikr(1, false, dhuhrPlus2m);
              storageGetCount = 0; civilDayBuildCount = 0;
              for (let sec = 2; sec <= 4; sec++) {
                assert(runForegroundAlertCycle(new Date(dhuhrPlus2m.getTime() + sec * 1000), dhuhrCore, { syncSw: false }) === afterSameTab, `Post-unexcuse 1 Hz tick #${sec} must hit foregroundCycleGuard`);
              }
              assert(storageGetCount === 0 && civilDayBuildCount === 0, "Post-unexcuse 1 Hz ticks must perform 0 storage reads & 0 civil-day builds");

              state.firedToday = {};
              storage.map.delete(FIRED_ALERTS_KEY);
              invalidateStorageCacheKey(FIRED_ALERTS_KEY);
              rehydrateFiredAlertsFromStorage(dhuhrPlus2m, { replace: true });
              setWorshipDayExcused(dhuhrIslamicKey, true, dhuhrPlus2m);
              flushWorshipHistorySave(dhuhrPlus2m);
              const dhuhrPlus3m = new Date(dhuhrDayPt.dhuhr.getTime() + 3 * 60000);
              const reExcusedStations = runForegroundAlertCycle(dhuhrPlus3m, dhuhrCore, { syncSw: true });
              await Promise.resolve();
              assert(!reExcusedStations.some(s => s.id === "dhuhr"), "Re-excusing day must mute Dhuhr before cross-tab test");
              await verifyInPlaceUnexcuse("Cross-tab in-place un-excuse", dhuhrPlus3m, () => {
                storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [dhuhrIslamicKey]: { excused: false, stations: {}, dhikrTotal: 0, tasbihSessions: 0 } }));
                crossTabMod.reconcileStorageChangesOnVisible({ immediate: true });
              });
            }
          );
          scheduleNextStationAlert(daytimeNow, [], []);
            })
          )
        );
      }
    );
  }

  // 14. Deferred IP-to-GPS reflow preserves stations/alerts passively & renderWorshipTimes clears deferred state
  {
    const { applyLocationUpdate } = await import("../../assets/js/location-ip.js");
    const storage = createMockStorage();
    const { doc, byId } = createMockDocument({
      elements: [
        ["worshipSections", "div"],
        ["dailyUntimedWrap", "div"],
        ["modalRoot", "dialog", { hidden: true }]
      ]
    });
    const baghdadIp = { ...BAGHDAD_LOCATION, source: "ip" };
    const londonGps = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "gps" };
    const baseLondonNoon = new Date("2026-06-15T11:30:00Z");
    const londonPt = PrayerTiming.computePrayerTimes({ lat: londonGps.lat, lng: londonGps.lng }, baseLondonNoon, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: londonGps.tz }).pt;
    const baghdadPt = PrayerTiming.computePrayerTimes({ lat: baghdadIp.lat, lng: baghdadIp.lng }, baseLondonNoon, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: baghdadIp.tz }).pt;
    assert(Math.abs(londonPt.dhuhr.getTime() - baghdadPt.dhuhr.getTime()) > 60 * 60000, "Test fixture requires distinct London vs Baghdad Dhuhr times");

    let fakeNowMs = londonPt.dhuhr.getTime() - 10 * 60000;
    const ControlledDate = createFakeDateClass(() => fakeNowMs);

    const alertCalls = [];
    const origBuildCore = WorshipSchedule.buildCoreWorshipStations;
    let coreBuildCount = 0;

    await withMockEnv(
      {
        storage,
        globals: { document: doc, Date: ControlledDate },
        state: ["activeTab", "coords", "location", "locationStatus", "cityTimeZone", "calcSettings", "stations", "stationsDayKey", "hijri", "hijriOffset", "alertPrefs", "renderedTabs", "dirtyTabs"],
        lazyHooks: {
          runForegroundAlertCycle: (now, coreStations, opts) => {
            alertCalls.push({ nowMs: now.getTime(), coreStations, opts });
          }
        },
        cleanup() {
          WorshipSchedule.buildCoreWorshipStations = origBuildCore;
          worshipCache.key = "";
        }
      },
      async () => {
        WorshipSchedule.buildCoreWorshipStations = function (...args) {
          coreBuildCount++;
          return origBuildCore.apply(this, args);
        };
        const sectionsEl = byId.get("worshipSections");
        const snapshotTree = node => {
          if (!node) return "";
          const kids = Array.isArray(node.children) ? node.children.map(snapshotTree).join(",") : "";
          return `${node.tagName || ""}:${node.nodeValue || ""}:${node.textContent || ""}:${node.innerHTML || ""}[${kids}]`;
        };

        state.activeTab = "times";
        state.locationStatus = "ready";
        applyCityState({ lat: baghdadIp.lat, lng: baghdadIp.lng }, baghdadIp.cityAr, baghdadIp.countryAr, baghdadIp.tz, {
          source: "ip", withCityTimeZone: true, calcSettings: "default", hijriOffset: 0
        });
        state.renderedTabs = { times: true, tracker: false };
        state.dirtyTabs = {};

        // Initial post-paint render with IP location
        coreHooks.renderWorshipTimes();
        assert(state.stations.length > 0, "Initial IP render must populate state.stations");
        const sectionsSnapAfterIpPaint = snapshotTree(sectionsEl);
        alertCalls.length = 0;

        // Post-paint IP-to-GPS refinement with deferWorshipReflow: true
        applyLocationUpdate(londonGps, { announce: false, deferWorshipReflow: true });
        assert(state.stations.length > 0, "Deferred GPS refinement must keep state.stations populated");
        const refinedDhuhr = state.stations.find(s => s?.id === "dhuhr");
        assert(refinedDhuhr && Math.abs(refinedDhuhr.time.getTime() - londonPt.dhuhr.getTime()) < 60000, "Deferred GPS refinement must rebuild state.stations for refined London GPS coordinates");
        assert(snapshotTree(sectionsEl) === sectionsSnapAfterIpPaint, "Deferred GPS refinement must NOT mutate #worshipSections before user interaction");
        assert(alertCalls.length === 1 && alertCalls[0].opts?.syncSw === true, `Deferred GPS refinement must immediately dispatch foreground alert cycle with syncSw:true (calls=${alertCalls.length})`);

        // Passive tick crossing refined GPS prayer boundary with zero user interaction
        fakeNowMs = londonPt.dhuhr.getTime() + 1000;
        coreHooks.tickWorshipClock();
        assert(snapshotTree(sectionsEl) === sectionsSnapAfterIpPaint, "Deferred boundary tickWorshipClock must NOT mutate #worshipSections before user interaction");
        assert(alertCalls.length === 2 && alertCalls[1].opts?.syncSw === false, `Passive deferred boundary tick must dispatch foreground alert cycle with zero user interaction (calls=${alertCalls.length})`);

        // Subsequent 1s steady-state deferred ticks must reuse state.stations without rebuilding every 1s
        const refinedStationsAfterBoundary = state.stations;
        coreBuildCount = 0;
        fakeNowMs = londonPt.dhuhr.getTime() + 2000;
        coreHooks.tickWorshipClock();
        fakeNowMs = londonPt.dhuhr.getTime() + 3000;
        coreHooks.tickWorshipClock();
        assert(state.stations === refinedStationsAfterBoundary && coreBuildCount === 0, `Deferred tickWorshipClock must reuse state.stations without rebuilding every 1s (rebuilds=${coreBuildCount})`);
        assert(snapshotTree(sectionsEl) === sectionsSnapAfterIpPaint, "Steady-state deferred tickWorshipClock must NOT mutate #worshipSections before user interaction");
        assert(alertCalls.length === 4 && alertCalls[2].opts?.syncSw === false && alertCalls[3].opts?.syncSw === false, `Steady-state passive deferred ticks must continue dispatching foreground alert cycles (calls=${alertCalls.length})`);

        // Full renderWorshipTimes clears pendingDeferredLocationReflow and cancels deferred interaction listeners
        assert(doc.listenerCount("pointerdown") > 0, "Deferred GPS refinement must bind interaction listeners before flush");
        coreHooks.renderWorshipTimes();
        assert(doc.listenerCount("pointerdown") === 0, "Full renderWorshipTimes must remove pending deferred interaction listeners");
        assert(snapshotTree(sectionsEl) !== sectionsSnapAfterIpPaint, "Full renderWorshipTimes must update #worshipSections to refined GPS schedule");
        const sectionsSnapAfterFullRender = snapshotTree(sectionsEl);
        const callsAfterFullRender = alertCalls.length;
        doc.dispatch("pointerdown");
        assert(snapshotTree(sectionsEl) === sectionsSnapAfterFullRender && alertCalls.length === callsAfterFullRender, "renderWorshipTimes must cancel deferred interaction listeners so later pointerdown does not flush again");

        // Subsequent tick runs normal path and continues firing foreground alerts
        fakeNowMs = londonPt.dhuhr.getTime() + 4000;
        coreHooks.tickWorshipClock();
        assert(alertCalls.length === callsAfterFullRender + 1 && alertCalls[alertCalls.length - 1].opts?.syncSw === false, "Normal tickWorshipClock after renderWorshipTimes must continue dispatching foreground alert cycles");
      }
    );
  }

  // Regression: warm browser renderWorshipTimes defers post-render alert sync & chunks upcoming/ended section mounting, and cancels stale timers on rapid city switches
  {
    let fgAlertCalls = 0;
    const FixedDate = createFakeDateClass(Date.parse("2026-07-21T03:00:00Z")); // 06:00 Asia/Baghdad (active + upcoming + ended)
    const { doc: tDoc, byId: tById } = createMockDocument({
      elements: [
        ["worshipSections", "div"], ["dailySummaryBar", "div"], ["dailyProgressCount", "span"],
        ["dailyUntimedWrap", "div"], ["locationPillText", "span"], ["locationPillBtn", "button"]
      ]
    });
    await withMockEnv(
      {
        timers: true,
        state: ["location", "coords", "locationStatus", "stations", "stationsDayKey", "hijri", "hijriOffset", "dataLoaded", "activeTab", "renderedTabs", "dirtyTabs"],
        globals: {
          Date: FixedDate,
          document: tDoc,
          process: undefined,
          window: { location: { protocol: "https:", search: "", hash: "" }, addEventListener: () => {}, removeEventListener: () => {} },
          requestAnimationFrame: cb => { cb(); return 1; },
          cancelAnimationFrame: () => {}
        },
        coreHooks: { syncLocationUI: () => {}, markFirstPaintReady: () => {} },
        lazyHooks: { runForegroundAlertCycle: () => { fgAlertCalls += 1; } }
      },
      ({ timers: tTimers }) => {
        const sectionsEl = tById.get("worshipSections");
        state.activeTab = "times";
        state.dataLoaded = true;
        state.locationStatus = "ready";
        state.hijri = { year: 1448, month: 2, day: 6 };
        state.hijriOffset = 0;
        applyCityState({ lat: 31.996, lng: 44.314 }, "النجف", "العراق", BAGHDAD_TZ);
        coreHooks.invalidateWorshipCache();

        // Initial render (establishes warm mounted state once timers drain)
        coreHooks.renderWorshipTimes();
        assert(fgAlertCalls === 0, `Browser renderWorshipTimes must defer foreground alert cycle off the synchronous render path (calls=${fgAlertCalls})`);
        const initialModes = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(initialModes.length === 1, `Immediate render must mount only the first section before deferred batches (modes=${JSON.stringify(initialModes)})`);
        assert(!sectionsEl.children.some(c => c.dataset?.sectionHead === "ended"), "Immediate render must withhold ended header until its first card batch");
        tTimers.flushAll();
        assert(fgAlertCalls === 1, `Draining deferred timers must execute deferred foreground alert cycle once (calls=${fgAlertCalls})`);
        const fullModesAfterCold = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(fullModesAfterCold.length >= 2, `After draining deferred batches, secondary sections must mount (modes=${JSON.stringify(fullModesAfterCold)})`);

        // Warm city switch 1 (Baghdad) -> immediately superseded by Warm city switch 2 (London) mid-batch
        fgAlertCalls = 0;
        applyCityState({ lat: 33.315, lng: 44.366 }, "بغداد", "العراق", BAGHDAD_TZ);
        coreHooks.invalidateWorshipCache();
        coreHooks.renderWorshipTimes();
        assert(fgAlertCalls === 0, `Warm city switch must still defer foreground alert cycle (calls=${fgAlertCalls})`);
        const warmImmediateModes = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(warmImmediateModes.length === 1, `Warm city switch must mount only the primary section synchronously (modes=${JSON.stringify(warmImmediateModes)})`);

        // Rapid second city switch before Baghdad's deferred section batches run
        applyCityState({ lat: 51.5074, lng: -0.1278 }, "لندن", "المملكة المتحدة", "Europe/London");
        coreHooks.invalidateWorshipCache();
        coreHooks.renderWorshipTimes();
        tTimers.flushAll();
        assert(fgAlertCalls === 1, `Rapid back-to-back city switches must cancel stale deferred alert timer and run only final alert cycle (calls=${fgAlertCalls})`);
        const wrapIds = sectionsEl.querySelectorAll(".w-card-wrap[data-station-id]").map(n => n.dataset.stationId);
        assert(wrapIds.length === new Set(wrapIds).size && wrapIds.length > 0, `Rapid city switches must leave zero duplicate or orphaned .w-card-wrap nodes (ids=${JSON.stringify(wrapIds)})`);
        const groupIds = sectionsEl.querySelectorAll(".prayer-group[data-prayer-group]").map(n => n.dataset.prayerGroup);
        assert(groupIds.length === new Set(groupIds).size, `Rapid city switches must leave zero duplicate or orphaned .prayer-group nodes (ids=${JSON.stringify(groupIds)})`);
      }
    );
  }

  // Regression: cold browser renderWorshipTimes paints hero clock synchronously and yields one macrotask before mounting sections, cancelling stale cold mounts on back-to-back calls
  {
    const savedCoreHooks = { ...coreHooks };
    await import("../../assets/js/pages/times.js?cold-split-test=1");
    const coldRenderWorshipTimes = coreHooks.renderWorshipTimes;
    Object.keys(coreHooks).forEach(k => { if (!(k in savedCoreHooks)) delete coreHooks[k]; });
    Object.assign(coreHooks, savedCoreHooks);

    let fgAlertCalls = 0;
    const FixedDate = createFakeDateClass(Date.parse("2026-07-21T03:00:00Z"));
    const { doc: cDoc, byId: cById } = createMockDocument({
      elements: [
        ["heroClockWrap", "div"], ["worshipSections", "div"], ["dailySummaryBar", "div"],
        ["dailyProgressCount", "span"], ["dailyUntimedWrap", "div"], ["locationPillText", "span"]
      ]
    });
    const cHeroWrap = cById.get("heroClockWrap");
    for (const [id, tag] of [
      ["locationPillBtn", "button"], ["qiblaBtn", "button"], ["bigClockCard", "button"],
      ["bigClockIcon", "svg"], ["bigClockName", "div"], ["bigClockCd", "div"],
      ["miniClockBtn", "button"], ["miniClockIcon", "svg"], ["miniClockText", "span"], ["miniClockCd", "span"]
    ]) {
      const node = cDoc.createElement(tag);
      node.id = id;
      cHeroWrap.appendChild(node);
    }
    await withMockEnv(
      {
        timers: true,
        state: ["location", "coords", "locationStatus", "stations", "stationsDayKey", "hijri", "hijriOffset", "dataLoaded", "activeTab", "renderedTabs", "dirtyTabs"],
        globals: {
          Date: FixedDate,
          document: cDoc,
          process: undefined,
          window: { location: { protocol: "https:", search: "", hash: "" }, addEventListener: () => {}, removeEventListener: () => {} },
          requestAnimationFrame: cb => { cb(); return 1; },
          cancelAnimationFrame: () => {}
        },
        coreHooks: { syncLocationUI: () => {}, markFirstPaintReady: () => {} },
        lazyHooks: { runForegroundAlertCycle: () => { fgAlertCalls += 1; } }
      },
      ({ timers: cTimers }) => {
        const heroWrap = cById.get("heroClockWrap");
        const sectionsEl = cById.get("worshipSections");
        state.activeTab = "times";
        state.dataLoaded = true;
        state.locationStatus = "ready";
        state.hijri = { year: 1448, month: 2, day: 6 };
        state.hijriOffset = 0;

        // Cold render 1 (Baghdad) -> updates hero clock synchronously, defers section mount by 1 macrotask
        applyCityState({ lat: 33.315, lng: 44.366 }, "بغداد", "العراق", BAGHDAD_TZ);
        coreHooks.invalidateWorshipCache();
        coldRenderWorshipTimes();
        const miniTextNode = heroWrap.querySelector("#miniClockText");
        assert(Boolean(miniTextNode && miniTextNode.textContent && miniTextNode.textContent.trim().length > 0), "Cold browser renderWorshipTimes must paint #miniClockText synchronously before yielding");
        const coldSyncModes = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(coldSyncModes.length === 0, `Cold browser renderWorshipTimes must defer section mount off the hero-clock task (modes=${JSON.stringify(coldSyncModes)})`);
        assert(fgAlertCalls === 0, `Cold browser renderWorshipTimes must not run alert cycle before section mount (calls=${fgAlertCalls})`);

        // Back-to-back cold render 2 (London) before Baghdad's deferred section mount runs
        applyCityState({ lat: 51.5074, lng: -0.1278 }, "لندن", "المملكة المتحدة", "Europe/London");
        coreHooks.invalidateWorshipCache();
        coldRenderWorshipTimes();
        const stillUnmounted = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(stillUnmounted.length === 0, `Superseded cold renderWorshipTimes must still defer section mount until macrotask (modes=${JSON.stringify(stillUnmounted)})`);

        cTimers.flushAll();
        const afterFirstTickModes = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(afterFirstTickModes.length === 1, `First cold macrotask must mount only the primary section before deferred batches (modes=${JSON.stringify(afterFirstTickModes)})`);
        assert(fgAlertCalls === 0, `Post-render alert cycle must remain deferred until after primary section mount (calls=${fgAlertCalls})`);

        for (let i = 0; i < 20 && cTimers.flushAll() > 0; i++) {}
        assert(fgAlertCalls === 1, `Back-to-back cold renders must cancel the first pending mount and run alert cycle once (calls=${fgAlertCalls})`);
        const finalModes = sectionsEl.children.filter(c => c.dataset?.sectionMode).map(c => c.dataset.sectionMode);
        assert(finalModes.length >= 2, `After draining cold deferred timers, sections must mount (modes=${JSON.stringify(finalModes)})`);
        const wrapIds = sectionsEl.querySelectorAll(".w-card-wrap[data-station-id]").map(n => n.dataset.stationId);
        assert(wrapIds.length === new Set(wrapIds).size && wrapIds.length > 0, `Back-to-back cold renders must leave zero duplicate .w-card-wrap nodes (ids=${JSON.stringify(wrapIds)})`);
        const groupIds = sectionsEl.querySelectorAll(".prayer-group[data-prayer-group]").map(n => n.dataset.prayerGroup);
        assert(groupIds.length === new Set(groupIds).size, `Back-to-back cold renders must leave zero duplicate .prayer-group nodes (ids=${JSON.stringify(groupIds)})`);
      }
    );
  }

  // Round 47 Batch 4 regression suite: bounded alert dispatch, secondary-page deed merge,
  // notification routing/close, offline audio cleanup, cold-start chime banner, and lazy AudioContext resume
  {
    const swSrc = SW_SOURCE;

    // R47-1: periodicsync wakeup with 10 missed alerts spanning 40 minutes emits <= 4 notifications,
    // prioritizes fresh obligatory prayers, collapses stale/overflow into 1 summary, and marks all 10 fired
    {
      const nowMs = Date.parse("2026-12-25T09:40:00Z");
      const dayKey = "2026-12-25";
      const stations = [
        // 2 fresh prayers within 15 min (5m and 10m ago)
        { id: "dhuhr", name: "صلاة الظهر", timeMs: nowMs - 5 * 60000, tag: `${dayKey}-dhuhr`, formattedTime: "12:35 م", alertKind: "adhan" },
        { id: "subh", name: "صلاة الصبح", timeMs: nowMs - 10 * 60000, tag: `${dayKey}-subh`, formattedTime: "12:30 م", alertKind: "adhan" },
        // 3 fresh deeds within 5 min
        { id: "deed_1", name: "دعاء الصباح", timeMs: nowMs - 2 * 60000, tag: `${dayKey}-deed-1`, formattedTime: "12:38 م", isDeedAlert: true, deedId: 1, alertKind: "dua", url: "/aml?id=1" },
        { id: "deed_2", name: "دعاء العهد", timeMs: nowMs - 3 * 60000, tag: `${dayKey}-deed-2`, formattedTime: "12:37 م", isDeedAlert: true, deedId: 2, alertKind: "dua", url: "/aml?id=2" },
        { id: "deed_3", name: "تعقيب الظهر", timeMs: nowMs - 4 * 60000, tag: `${dayKey}-deed-3`, formattedTime: "12:36 م", isDeedAlert: true, deedId: 3, alertKind: "dua", url: "/aml?id=3" },
        // 5 stale missed items beyond fresh cutoffs (20-38 min ago)
        { id: "asr", name: "صلاة العصر", timeMs: nowMs - 22 * 60000, tag: `${dayKey}-asr`, formattedTime: "12:18 م", alertKind: "adhan" },
        { id: "deed_4", name: "عمل فائت ١", timeMs: nowMs - 25 * 60000, tag: `${dayKey}-deed-4`, formattedTime: "12:15 م", isDeedAlert: true, deedId: 4, alertKind: "dua", url: "/aml?id=4" },
        { id: "deed_5", name: "عمل فائت ٢", timeMs: nowMs - 30 * 60000, tag: `${dayKey}-deed-5`, formattedTime: "12:10 م", isDeedAlert: true, deedId: 5, alertKind: "dua", url: "/aml?id=5" },
        { id: "hijri_occ_1", name: "مناسبة فائتة", timeMs: nowMs - 35 * 60000, tag: `${dayKey}-occ-1`, formattedTime: "12:05 م", isHijriOccasion: true, alertKind: "dua", url: "/?focus=daily-deeds" },
        { id: "dhuhr-pre-10", name: "صلاة الظهر", timeMs: nowMs - 38 * 60000, tag: `${dayKey}-dhuhr-pre-10`, formattedTime: "12:02 م", isPreAlert: true, baseStationId: "dhuhr", alertKind: "prayer" }
      ];
      const { firedCount: firstCount, shownNotifs: shown, cache, checkFn } = await runSwScheduleCheck(
        { dayKey, validDayKeys: [dayKey], catchupMs: 5 * 60000, stations },
        nowMs,
        { checkOpts: { lateMs: 15 * 60000, backgroundSync: true } }
      );
      const summaryNotif = shown.find(n => n.opts?.data?.isOverflowSummary === true);
      const individualTags = shown.filter(n => !n.opts?.data?.isOverflowSummary).map(n => n.opts?.tag);
      assert(firstCount <= 4 && shown.length <= 4 && individualTags.includes(`${dayKey}-dhuhr`) && individualTags.includes(`${dayKey}-subh`) && Boolean(summaryNotif) && summaryNotif.opts?.data?.url === "/", `R47-1 periodicsync wakeup must cap at <=4, prioritize fresh obligatory prayers, and collapse overflow/stale into 1 summary (count=${firstCount}, shown=${shown.length}, tags=${JSON.stringify(individualTags)})`);
      const firedRes = await cache.match("https://amli.app/__prayer_fired__.json");
      const firedMap = firedRes ? await firedRes.json() : {};
      assert(stations.every(st => firedMap[st.tag] === true), `R47-1 must mark all 10 missed tags as fired (firedKeys=${Object.keys(firedMap).length})`);
      shown.length = 0;
      const secondCount = await checkFn(nowMs + 1000, { lateMs: 15 * 60000, backgroundSync: true });
      assert(secondCount === 0 && shown.length === 0, `R47-1 second periodicsync must emit 0 alerts (count=${secondCount})`);
    }

    // R47-2: Web Push deedsList batch: 3 deeds -> 3 individual /aml?id=<id>; 8 deeds -> 3 individual + 1 summary, all 8 marked fired
    {
      const { store, shownNotifs: shown, result: handlePush } = createSwPushScenario({ origin: "https://amli.app", evalSuffix: ";handleIncomingPush;" });
      const makePush = deeds => ({
        json() {
          return {
            stationId: "deeds_slot_9911",
            tag: "2026-12-25-deeds_slot_9911",
            formattedTime: "06:00 ص",
            fireAtUtc: Math.floor(Date.parse("2026-12-25T06:00:00Z") / 1000),
            deeds
          };
        }
      });
      await handlePush(makePush([
        { id: 101, t: "عمل أول" },
        { id: 102, t: "عمل ثانٍ" },
        { id: 103, t: "عمل ثالث" }
      ]));
      assert(shown.length === 3 && shown[0].opts?.data?.url === "/aml?id=101" && shown[1].opts?.data?.url === "/aml?id=102" && shown[2].opts?.data?.url === "/aml?id=103", `R47-2 push with 3 deeds must emit 3 individual /aml?id=<id> notifications (got ${shown.length})`);
      shown.length = 0;
      const eightDeeds = Array.from({ length: 8 }, (_, i) => ({ id: 200 + i, t: `عمل ${i + 1}` }));
      await handlePush({
        json() {
          return {
            stationId: "deeds_slot_9922",
            tag: "2026-12-25-deeds_slot_9922",
            formattedTime: "07:00 ص",
            fireAtUtc: Math.floor(Date.parse("2026-12-25T07:00:00Z") / 1000),
            deeds: eightDeeds
          };
        }
      });
      const cache = await store.caches.open("amli-alerts-v2");
      const firedRes = await cache.match("https://amli.app/__prayer_fired__.json");
      const firedMap = firedRes ? await firedRes.json() : {};
      const allEightFired = eightDeeds.every(d => firedMap[`2026-12-25-deed-${d.id}-9922`] === true);
      assert(shown.length === 4 && shown.slice(0, 3).every((n, i) => n.opts?.data?.url === `/aml?id=${200 + i}`) && shown[3].opts?.data?.isOverflowSummary === true && shown[3].opts?.data?.url === "/" && allEightFired, `R47-2 push with 8 deeds must emit 3 individual + 1 summary and mark all 8 fired (shown=${shown.length}, allEightFired=${allEightFired})`);
    }

    // R47-3: Foreground checkStationNotifications cap: 3 deeds -> 3 individual; 8 deeds -> 3 individual + 1 summary, all 8 marked fired
    const fgNotifs = [];
    await withWorshipEnv(
      {
        coords: BAGHDAD_COORDS,
        location: BAGHDAD_LOCATION,
        cityTimeZone: BAGHDAD_TZ,
        alertPrefs: { ...normalizeAlertPrefs({}), enabled: true, extraStations: true, soundMode: "off" },
        globals: { navigator: {} },
        notification: {
          permission: "granted",
          onConstruct: (title, opts) => { fgNotifs.push({ title, opts }); }
        }
      },
      async () => {
        {
          const baseTime = new Date("2026-12-25T09:00:00Z");
          const mkDeed = i => ({
            id: `deed_${i}`,
            name: `عمل ${i}`,
            time: baseTime,
            isDeedAlert: true,
            deedId: i,
            url: `/aml?id=${i}`
          });
          state.firedToday = {};
          safeRemoveStorageItem(FIRED_ALERTS_KEY);
          checkStationNotifications(new Date(baseTime.getTime() + 1000), [], [mkDeed(1), mkDeed(2), mkDeed(3)], { isColdHydration: false });
          assert(fgNotifs.length === 3 && fgNotifs.every((n, i) => n.opts?.data?.url === `/aml?id=${i + 1}`), `R47-3 foreground 3 deeds must emit 3 individual notifications (got ${fgNotifs.length})`);

          fgNotifs.length = 0;
          state.firedToday = {};
          safeRemoveStorageItem(FIRED_ALERTS_KEY);
          const eight = Array.from({ length: 8 }, (_, i) => mkDeed(10 + i));
          checkStationNotifications(new Date(baseTime.getTime() + 1000), [], eight, { isColdHydration: false });
          const allMarked = eight.every(d => state.firedToday[`2026-12-25-${d.id}`] === true);
          assert(fgNotifs.length === 4 && fgNotifs[3].opts?.data?.isOverflowSummary === true && fgNotifs[3].opts?.data?.url === "/" && allMarked, `R47-3 foreground 8 deeds must emit 3 individual + 1 summary and mark all 8 fired (got ${fgNotifs.length}, allMarked=${allMarked})`);
        }
      }
    );

    // R47-4: Secondary-page SYNC_PRAYER_SCHEDULE preserves cached timed deeds when state.data is empty,
    // clears them when extraStations/enabled is false, and invalidates on contextFingerprint mismatch
    {
      const sw = createSwPushScenario({ origin: "https://amli.app" });
      assert(typeof (sw.listeners.get("message") || [])[0] === "function", "sw.js must register message listener");
      const sendMsg = payload => sw.dispatchMessage(payload);
      const { store } = sw;
      const fpA = "Asia/Baghdad|33.3152,44.3661|jafari:16:4.5:14|0";
      const fpB = "Europe/London|51.5074,-0.1278|jafari:16:4.5:14|0";
      const deedSt = { id: "deed_9", name: "دعاء الصباح", timeMs: Date.parse("2026-12-25T06:00:00Z"), tag: "2026-12-25-deed_9", isDeedAlert: true, deedId: 9, alertKind: "dua", url: "/aml?id=9" };
      const prayerSt = { id: "dhuhr", name: "صلاة الظهر", timeMs: Date.parse("2026-12-25T09:00:00Z"), tag: "2026-12-25-dhuhr", alertKind: "adhan" };

      await sendMsg({
        type: "SYNC_PRAYER_SCHEDULE",
        schedule: { dayKey: "2026-12-25", validDayKeys: ["2026-12-25"], enabled: true, extraStationsEnabled: true, includesTimedDeeds: true, contextFingerprint: fpA, stations: [deedSt, prayerSt] }
      });
      // Secondary page sync with state.data empty (includesTimedDeeds: false) and matching contextFingerprint
      await sendMsg({
        type: "SYNC_PRAYER_SCHEDULE",
        schedule: { dayKey: "2026-12-25", validDayKeys: ["2026-12-25"], enabled: true, extraStationsEnabled: true, includesTimedDeeds: false, contextFingerprint: fpA, stations: [prayerSt] }
      });
      const cache = await store.caches.open("amli-alerts-v2");
      const mergedSched = await (await cache.match("https://amli.app/__prayer_schedule__.json")).json();
      assert(mergedSched.stations.some(s => s.isDeedAlert === true && s.tag === deedSt.tag), `R47-4 secondary-page sync must preserve cached timed deeds when contextFingerprint matches (stations=${JSON.stringify(mergedSched.stations.map(s => s.tag))})`);

      // Context mismatch (location changed) must invalidate cached timed deeds
      await sendMsg({
        type: "SYNC_PRAYER_SCHEDULE",
        schedule: { dayKey: "2026-12-25", validDayKeys: ["2026-12-25"], enabled: true, extraStationsEnabled: true, includesTimedDeeds: false, contextFingerprint: fpB, stations: [prayerSt] }
      });
      const changedCtxSched = await (await cache.match("https://amli.app/__prayer_schedule__.json")).json();
      assert(!changedCtxSched.stations.some(s => s.isDeedAlert === true), "R47-4 contextFingerprint mismatch must invalidate cached timed deeds");

      // Restore deeds then disable extraStations -> must clear timed deeds immediately
      await sendMsg({
        type: "SYNC_PRAYER_SCHEDULE",
        schedule: { dayKey: "2026-12-25", validDayKeys: ["2026-12-25"], enabled: true, extraStationsEnabled: true, includesTimedDeeds: true, contextFingerprint: fpA, stations: [deedSt, prayerSt] }
      });
      await sendMsg({
        type: "SYNC_PRAYER_SCHEDULE",
        schedule: { dayKey: "2026-12-25", validDayKeys: ["2026-12-25"], enabled: true, extraStationsEnabled: false, includesTimedDeeds: false, contextFingerprint: fpA, stations: [prayerSt] }
      });
      const disabledSched = await (await cache.match("https://amli.app/__prayer_schedule__.json")).json();
      assert(!disabledSched.stations.some(s => s.isDeedAlert === true), "R47-4 disabling extraStations must clear cached timed deeds immediately");
    }

    // R47-5: notificationclick routing (/aml?id=A -> /aml?id=B, /index.html normalization, no duplicate PLAY_ADHAN on nav)
    // and notificationclose Adhan stop broadcast (no-op for pre-alerts, deeds, occasions)
    {
      await runSwClickTable([
        {
          navPrefix: "nav:", clients: ["https://amli.example/aml?id=3"],
          data: { url: "/aml?id=9", stationId: "deed_9", stationName: "دعاء الصباح", isDeedAlert: true, alertKind: "dua" },
          check: (_res, [a]) => assert(a.includes("nav:https://amli.example/aml?id=9") && a.includes("focus"), `R47-5 tapping /aml?id=9 while /aml?id=3 is open must navigate (actions=${JSON.stringify(a)})`)
        },
        {
          navPrefix: "nav:", clients: ["https://amli.example/index.html"],
          data: { stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan" },
          check: (_res, [a]) => assert(!a.some(x => x.startsWith("nav:")) && a.includes("focus") && a.includes("msg:PLAY_ADHAN"), `R47-5 /index.html must normalize to / and handle PLAY_ADHAN in-page without navigating (actions=${JSON.stringify(a)})`)
        },
        {
          navPrefix: "nav:", clients: ["https://amli.example/settings"],
          data: { stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan" },
          check: (_res, [a]) => assert(a.includes("nav:https://amli.example/?playAdhan=maghrib") && !a.includes("msg:PLAY_ADHAN"), `R47-5 cross-page navigation to /?playAdhan=maghrib must not post duplicate PLAY_ADHAN (actions=${JSON.stringify(a)})`)
        }
      ]);

      // notificationclose: Adhan broadcasts STOP_ADHAN without opening/focusing; pre-alert, deed, occasion are no-ops
      const closeActions = [];
      let closeOpened = 0;
      const closeSandbox = createSwPushScenario({
        clients: [createMockSwClient("https://amli.example/", closeActions, { navPrefix: "nav:" })],
        onOpenWindow: async () => { closeOpened++; }
      });
      assert(typeof (closeSandbox.listeners.get("notificationclose") || [])[0] === "function", "sw.js must register notificationclose listener");
      const dispatchClose = data => closeSandbox.dispatchEvent("notificationclose", { notification: { data } });
      await dispatchClose({ stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan" });
      assert(closeActions.length === 1 && closeActions[0] === "msg:STOP_ADHAN" && closeOpened === 0, `R47-5 notificationclose on Adhan alert must broadcast STOP_ADHAN without opening/focusing (actions=${JSON.stringify(closeActions)}, opened=${closeOpened})`);
      closeActions.length = 0;
      await dispatchClose({ stationId: "maghrib-pre-10", baseStationId: "maghrib", isPreAlert: true, alertKind: "prayer" });
      await dispatchClose({ stationId: "deed_9", isDeedAlert: true, alertKind: "dua" });
      await dispatchClose({ stationId: "hijri_occ_7_27", isHijriOccasion: true, alertKind: "dua" });
      assert(closeActions.length === 0 && closeOpened === 0, `R47-5 notificationclose must be a no-op for pre-alerts, deeds, and Hijri occasions (actions=${JSON.stringify(closeActions)})`);
    }

    // R47-6: Offline playAdhanClip failure cleanup, cold-start chime fallback banner, and lazy AudioContext resume
    {
      const dom = createNotificationMockDocument({ page: "times" });
      await withMockEnv({ dom }, async ({ setGlobal }) => {
        const doc = dom.doc;
        let revokedUrls = [];
        let lastCreatedAudio = null;
        await withPatched(
          URL,
          { createObjectURL: () => "blob:amli-offline-test", revokeObjectURL: u => { revokedUrls.push(u); } },
          async () => {
          const offlineCache = {
            async match() { return makeMockMp3Response("blob:amli-offline-test", "mp3"); },
            async keys() { return []; },
            async delete() { return false; }
          };
          setGlobal("caches", { async open() { return offlineCache; } });
          installMockAudio(setGlobal, {
            onCreate: inst => { inst.onended = null; inst.onerror = null; lastCreatedAudio = inst; },
            onPlay: () => Promise.reject(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
          }, { href: "https://amli.local/" });
          const offRes = await playAdhanClipDirect("adhan_najaf", { allowNetwork: false, stationName: "صلاة المغرب" });
          const banner = doc.querySelector("#adhanBanner");
          assert(offRes.played === false && offRes.reason === "autoplay-blocked" && lastCreatedAudio && lastCreatedAudio.onended === null && lastCreatedAudio.onerror === null && revokedUrls.includes("blob:amli-offline-test") && banner && !banner.hidden, `R47-6 offline catch must detach onended/onerror, revoke blob URL, and keep #adhanBanner visible (res=${JSON.stringify(offRes)}, revoked=${JSON.stringify(revokedUrls)})`);

          // Cold-start handlePlayAdhanTrigger without fromUserGesture must show banner when AudioContext is suspended
          state.alertPrefs = { ...normalizeAlertPrefs({}), soundMode: "prayer", prayerTone: "prayer" };
          let resumeCalls = 0;
          let oscCalls = 0;
          lazyHooks._sharedAudioCtx = null;
          installMockAudioContext(setGlobal, {
            initialState: "suspended",
            keepSuspended: true,
            onResume: () => { resumeCalls++; },
            onCreateOscillator: () => { oscCalls++; }
          }, { attachToWindow: true });
          const coldTriggerRes = await handlePlayAdhanTrigger("dhuhr", "صلاة الظهر", { alertKind: "prayer" });
          assert(coldTriggerRes.played === false && coldTriggerRes.reason === "blocked" && resumeCalls === 1 && oscCalls === 0, `R47-6 cold-start handlePlayAdhanTrigger must attempt bounded ctx.resume() and fall back when AudioContext stays suspended (res=${JSON.stringify(coldTriggerRes)}, resume=${resumeCalls}, osc=${oscCalls})`);

          // playAlertChime with fromUserGesture awaits ctx.resume() before scheduling notes
          let resumeResolved = false;
          lazyHooks._sharedAudioCtx = null;
          installMockAudioContext(setGlobal, {
            initialState: "suspended",
            asyncResume: true,
            onResume: () => { resumeCalls++; },
            onResumeResolved: () => { resumeResolved = true; },
            onCreateOscillator: () => {
              assert(resumeResolved === true, "R47-6 playAlertChime must await ctx.resume() before creating oscillators");
              oscCalls++;
            }
          }, { attachToWindow: true });
          const resumedPlayed = await playAlertChime("prayer", { fromUserGesture: true });
          assert(resumedPlayed === true && oscCalls > 0, `R47-6 playAlertChime with fromUserGesture must await ctx.resume() and schedule notes (played=${resumedPlayed}, osc=${oscCalls})`);

          // Synchronous AudioContext unlock in core-app.js before lazyHooks.unlockAlertAudio is bound
          let syncResumeCalls = 0;
          const SyncGestureCtx = installMockAudioContext(setGlobal, {
            initialState: "suspended",
            onResume: () => { syncResumeCalls++; }
          }, { attachToWindow: true });
          withPatched(lazyHooks, { unlockAlertAudio: null, _sharedAudioCtx: null }, () => {
            const syncOk = unlockAlertAudio();
            assert(syncOk === true && syncResumeCalls === 1 && lazyHooks._sharedAudioCtx instanceof SyncGestureCtx, `R47-6 core-app unlockAlertAudio must create and resume shared AudioContext synchronously (ok=${syncOk}, resumes=${syncResumeCalls})`);
          });
          lazyHooks._sharedAudioCtx = null;

          // Unified gesture audio unlock: all browsers (Safari macOS, Firefox, iOS Safari, Chromium) bind bubble-phase click/keydown
          // when audio alerts are active regardless of Notification permission; zero allocation on boot/pointerdown; 0 listeners when disabled/off
          {
            const SAFARI_MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
            const FIREFOX_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0";
            const IOS_SAFARI_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
            let ctxResumes = 0;
            let audioConstructs = 0;
            class CountingAudio {
              constructor(src = "") {
                audioConstructs++;
                this.src = src;
                this.muted = false;
                this.preload = "";
                this.currentTime = 0;
              }
              play() { return Promise.resolve(); }
              pause() {}
            }
            const CountingCtx = installMockAudioContext(setGlobal, {
              initialState: "suspended",
              onResume: () => { ctxResumes++; }
            }, { attachToWindow: false });

            const setupGestureWin = (navObj, permState) => {
              const win = createMockEventTarget({
                location: { href: "https://amli.local/" },
                AudioContext: CountingCtx,
                Audio: CountingAudio
              });
              setGlobal("Audio", CountingAudio);
              setGlobal("AudioContext", CountingCtx);
              setGlobal("navigator", navObj);
              if (permState === null) {
                setGlobal("Notification", undefined);
              } else {
                installMockNotification({ permission: permState, windowObj: win });
              }
              setGlobal("window", win);
              lazyHooks._sharedAudioCtx = null;
              lazyHooks._unlockedAudioEl = null;
              return win;
            };

            // (1) Safari macOS, Firefox, and iOS Safari with default/denied/absent Notification permission bind touchend/click/keydown (NOT pointerdown)
            for (const [label, ua, permState] of [
              ["Safari macOS default", SAFARI_MAC_UA, "default"],
              ["Firefox denied", FIREFOX_UA, "denied"],
              ["iOS Safari no Notification API", IOS_SAFARI_UA, null]
            ]) {
              ctxResumes = 0;
              audioConstructs = 0;
              const doc = createMockDocument({ page: "times" }).doc;
              doc.readyState = "complete";
              setGlobal("document", doc);
              const win = setupGestureWin({ userActivation: { hasBeenActive: false }, userAgent: ua }, permState);
              state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf" };
              bootPage({ page: "times", onRender: () => {} });
              assert(win.listenerCount("pointerdown") === 0 && win.listenerCount("touchend") === 1 && win.listenerCount("click") === 1 && win.listenerCount("keydown") === 1, `${label} must bind touchend/click/keydown without pointerdown when audio alerts are enabled (pd=${win.listenerCount("pointerdown")}, te=${win.listenerCount("touchend")}, click=${win.listenerCount("click")}, keydown=${win.listenerCount("keydown")})`);
              win.dispatch("keydown", { type: "keydown", key: "Tab" });
              assert(ctxResumes === 0 && lazyHooks._sharedAudioCtx === null && audioConstructs === 0 && win.listenerCount("touchend") === 1, `${label} non-activating Tab keydown must not consume unlock listeners or allocate audio (resumes=${ctxResumes}, audio=${audioConstructs})`);
              win.dispatch("pointerdown");
              assert(ctxResumes === 0 && audioConstructs === 0 && win.listenerCount("touchend") === 1, `${label} pointerdown must NOT consume unlock listeners or allocate audio`);
              win.dispatch("touchend");
              await Promise.resolve();
              await Promise.resolve();
              assert(ctxResumes === 1 && lazyHooks._sharedAudioCtx instanceof CountingCtx && audioConstructs === 1 && lazyHooks._unlockedAudioEl instanceof CountingAudio && lazyHooks._unlockedAudioEl.muted === false && win.listenerCount("touchend") === 0 && win.listenerCount("click") === 0 && win.listenerCount("keydown") === 0, `${label} touchend must unlock AudioContext + unmuted Audio once and detach all listeners (resumes=${ctxResumes}, audio=${audioConstructs}, muted=${lazyHooks._unlockedAudioEl?.muted}, click=${win.listenerCount("click")})`);
            }

            // (2) Tab booting with alerts disabled or soundMode="off" binds 0 listeners, then armGestureAudioUnlock re-arms after enabling
            for (const disabledPrefs of [
              { enabled: false, soundMode: "adhan_najaf" },
              { enabled: true, soundMode: "off", stationSoundModes: {} }
            ]) {
              ctxResumes = 0;
              audioConstructs = 0;
              const doc = createMockDocument({ page: "times" }).doc;
              doc.readyState = "complete";
              setGlobal("document", doc);
              const win = setupGestureWin({ userActivation: { hasBeenActive: false }, userAgent: SAFARI_MAC_UA }, "default");
              state.alertPrefs = { ...normalizeAlertPrefs({}), ...disabledPrefs };
              bootPage({ page: "times", onRender: () => {} });
              assert(win.listenerCount("pointerdown") === 0 && win.listenerCount("click") === 0 && win.listenerCount("keydown") === 0, `Disabled/silent prefs must bind 0 gesture audio listeners (prefs=${JSON.stringify(disabledPrefs)})`);
              state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf" };
              armGestureAudioUnlock();
              assert(win.listenerCount("click") === 1 && win.listenerCount("keydown") === 1, `armGestureAudioUnlock must bind click/keydown after alerts/sound become enabled`);
              win.dispatch("keydown");
              assert(ctxResumes === 1 && audioConstructs === 1 && win.listenerCount("click") === 0 && win.listenerCount("keydown") === 0, `keydown after armGestureAudioUnlock must unlock once and remove listeners`);
            }

            // (3) Non-WebKit defers post-paint when userActivation.isActive === true; WebKit/iOS Safari unlocks synchronously
            {
              const CHROME_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
              const origRaf = globalThis.requestAnimationFrame;
              const origSetTimeout = globalThis.setTimeout;
              const rafQueue = [];
              const timerQueue = [];
              const drainPostPaint = () => {
                for (const fn of rafQueue.splice(0)) fn();
                for (const fn of timerQueue.splice(0)) fn();
              };
              try {
              setGlobal("requestAnimationFrame", fn => { rafQueue.push(fn); return rafQueue.length; });
              setGlobal("setTimeout", fn => { timerQueue.push(fn); return timerQueue.length; });

              // Chromium with active userActivation defers unlock past paint
              ctxResumes = 0;
              audioConstructs = 0;
              const doc1 = createMockDocument({ page: "times" }).doc;
              doc1.readyState = "complete";
              setGlobal("document", doc1);
              const navActive = { userActivation: { hasBeenActive: true, isActive: true }, userAgent: CHROME_UA };
              const win1 = setupGestureWin(navActive, "default");
              state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf" };
              bootPage({ page: "times", onRender: () => {} });
              win1.dispatch("click");
              assert(ctxResumes === 0 && audioConstructs === 0 && rafQueue.length === 1, `Chromium first click with userActivation.isActive must defer unlock post-paint (resumes=${ctxResumes}, audio=${audioConstructs}, raf=${rafQueue.length})`);
              drainPostPaint();
              assert(lazyHooks._unlockedAudioEl === null, "Deferred non-WebKit unlock must not commit _unlockedAudioEl before audio.play() resolves");
              await flushMicrotasks();
              assert(ctxResumes === 1 && audioConstructs === 1 && lazyHooks._unlockedAudioEl?.src?.startsWith("data:audio/wav;base64,"), "Deferred non-WebKit unlock must prime AudioContext and static data:audio/wav URI after play() resolves");

              // WebKit (Safari macOS & iOS Safari) unlocks synchronously even when userActivation.isActive === true
              for (const [wkLabel, wkUa] of [["Safari macOS", SAFARI_MAC_UA], ["iOS Safari", IOS_SAFARI_UA]]) {
                ctxResumes = 0;
                audioConstructs = 0;
                rafQueue.length = 0;
                timerQueue.length = 0;
                const docWk = createMockDocument({ page: "times" }).doc;
                docWk.readyState = "complete";
                setGlobal("document", docWk);
                const winWk = setupGestureWin({ userActivation: { hasBeenActive: true, isActive: true }, userAgent: wkUa }, "default");
                state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf" };
                bootPage({ page: "times", onRender: () => {} });
                winWk.dispatch("click");
                assert(ctxResumes === 1 && audioConstructs === 1 && rafQueue.length === 0, `${wkLabel} must unlock synchronously inside gesture stack even when userActivation.isActive is true`);
              }

              // Selective priming: chime-only skips HTMLAudioElement; Adhan-only skips AudioContext; expanding prefs re-arms
              ctxResumes = 0;
              audioConstructs = 0;
              rafQueue.length = 0;
              timerQueue.length = 0;
              const docSel = createMockDocument({ page: "times" }).doc;
              docSel.readyState = "complete";
              setGlobal("document", docSel);
              const winSel = setupGestureWin({ userActivation: { hasBeenActive: true, isActive: true }, userAgent: SAFARI_MAC_UA }, "default");
              state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} };
              bootPage({ page: "times", onRender: () => {} });
              winSel.dispatch("click");
              assert(ctxResumes === 1 && audioConstructs === 0, `Chime-only prefs must prime AudioContext only and skip HTMLAudioElement (resumes=${ctxResumes}, audio=${audioConstructs})`);
              // Expanding from chime-only to Adhan re-arms and primes HTMLAudioElement on next gesture
              state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf" };
              armGestureAudioUnlock();
              assert(winSel.listenerCount("click") === 1, "armGestureAudioUnlock must re-arm when alert prefs expand to require HTMLAudioElement");
              winSel.dispatch("click");
              assert(audioConstructs === 1, "Re-armed gesture must prime newly needed HTMLAudioElement");

              // Adhan-only (all non-Adhan stations disabled, preAlertMinutes=0) skips AudioContext
              ctxResumes = 0;
              audioConstructs = 0;
              const docAdhan = createMockDocument({ page: "times" }).doc;
              docAdhan.readyState = "complete";
              setGlobal("document", docAdhan);
              const winAdhan = setupGestureWin({ userActivation: { hasBeenActive: true, isActive: true }, userAgent: SAFARI_MAC_UA }, "default");
              state.alertPrefs = {
                ...normalizeAlertPrefs({}),
                enabled: true,
                soundMode: "adhan_najaf",
                shuruq: false,
                imsak: false,
                iftar: false,
                nightPrayer: false,
                nawafil: false,
                extraStations: false,
                hijriOccasions: false,
                preAlertMinutes: 0,
                stationSoundModes: {}
              };
              bootPage({ page: "times", onRender: () => {} });
              winAdhan.dispatch("click");
              assert(ctxResumes === 0 && audioConstructs === 1, `Adhan-only prefs must prime HTMLAudioElement only and skip AudioContext (resumes=${ctxResumes}, audio=${audioConstructs})`);

              // Expired userActivation before deferred callback re-arms listeners
              ctxResumes = 0;
              audioConstructs = 0;
              rafQueue.length = 0;
              timerQueue.length = 0;
              const docExp = createMockDocument({ page: "times" }).doc;
              docExp.readyState = "complete";
              setGlobal("document", docExp);
              const navExp = { userActivation: { hasBeenActive: true, isActive: true }, userAgent: CHROME_UA };
              const winExp = setupGestureWin(navExp, "default");
              state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf" };
              bootPage({ page: "times", onRender: () => {} });
              winExp.dispatch("click");
              navExp.userActivation.isActive = false;
              drainPostPaint();
              assert(ctxResumes === 0 && audioConstructs === 0 && winExp.listenerCount("click") === 1, "Expired userActivation before deferred callback must skip unlock and re-arm gesture listeners");
              } finally {
                setGlobal("requestAnimationFrame", origRaf);
                setGlobal("setTimeout", origSetTimeout);
              }
            }
            lazyHooks._sharedAudioCtx = null;
            lazyHooks._unlockedAudioEl = null;
          }
        });
      });
    }
  }

  }

  return finish("NY DST post-midnight catch-up grace, 23:56 cross-midnight dedup, post-sunset SW tag parity, and 3-day SW prune window verified");
}

export async function validateAlerts() {
  const { errors, assert, finish } = createAlertAssert("alerts");
  runSourceChecks(assert, ALERT_SOURCE_CHECKS);
  const [audioRes, schedRes] = [await validateAlertsAudio(), await validateAlertsSchedule()];
  errors.push(...audioRes.errors, ...schedRes.errors);
  return finish(`${audioRes.summary} | ${schedRes.summary}`);
}



// === Web Push & Cloudflare Worker Scheduler ===
/**
 * Minimal in-memory Cloudflare D1 mock supporting `prepare().bind().all()/first()/run()`
 * and `batch()` for `push_buckets` and `push_schedules`.
 */
const D1_MIGRATION_FILES = Object.freeze([
  "migrations/0001_push_schedules.sql",
  "migrations/0002_push_buckets_indexes.sql",
  "migrations/0003_push_fasting_and_hijri_offset.sql",
  "migrations/0004_push_schedules_covering_index.sql",
  "migrations/0005_push_buckets_last_active_index.sql",
  "migrations/0006_push_bucket_subscribers.sql",
  "migrations/0007_prune_legacy_deeds_slot.sql",
  "migrations/0008_push_buckets_schedule_schema_version.sql",
  "migrations/0009_push_bucket_subscribers_covering_index.sql",
  "migrations/0010_push_buckets_active_schema_index.sql",
  "migrations/0011_push_buckets_empty_scheduled_index.sql"
]);

function createMockD1(options = {}) {
  const {
    legacySchema = false,
    schemaMode = legacySchema ? "legacy" : "init",
    failAlterWithDuplicate = false,
    onQuery = null
  } = options;
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  if (schemaMode === "legacy") {
    db.exec(readText("migrations/0001_push_schedules.sql"));
    db.exec(readText("migrations/0002_push_buckets_indexes.sql"));
  } else if (schemaMode === "migrations") {
    for (const migPath of D1_MIGRATION_FILES) db.exec(readText(migPath));
  } else if (schemaMode !== "empty") {
    for (const stmt of D1_SCHEMA_INIT_SQL) {
      if (!/^PRAGMA\b/i.test(stmt.trim())) db.exec(`${stmt};`);
    }
  }

  const stats = {
    batchCalls: 0,
    directCalls: 0,
    totalStatements: 0,
    maxParamsPerStmt: 0,
    lastBatchSize: 0,
    batchSizes: [],
    batchSqls: [],
    schemaBatchCalls: 0,
    schemaDirectCalls: 0,
    schemaSqls: [],
    alterSqls: []
  };

  const isSchemaSql = sql => /^(?:CREATE TABLE|CREATE INDEX|DROP INDEX|PRAGMA table_info|ALTER TABLE)\b/i.test(sql);

  function execStatement(sql, params) {
    stats.totalStatements++;
    if (params.length > 100) {
      throw new Error(`MockD1 exceeded 100 bound parameters (${params.length}): ${sql.slice(0, 80)}`);
    }
    if (params.length > stats.maxParamsPerStmt) stats.maxParamsPerStmt = params.length;
    const normalizedSql = String(sql || "").replace(/\s+/g, " ").trim();
    if (typeof onQuery === "function") onQuery(normalizedSql, params);

    const alterMatch = /^ALTER TABLE (push_buckets|push_schedules) ADD COLUMN ([a-z_][a-z0-9_]*)\b/i.exec(normalizedSql);
    if (alterMatch) {
      stats.alterSqls.push(normalizedSql);
      if (failAlterWithDuplicate) {
        try { db.exec(`${normalizedSql};`); } catch {}
        throw new Error(`D1_ERROR: duplicate column name: ${alterMatch[2].toLowerCase()}: SQLITE_ERROR`);
      }
    }

    const prepared = db.prepare(sql);
    const hasReturning = /\bRETURNING\b/i.test(normalizedSql);
    if (/^(?:SELECT|PRAGMA)\b/i.test(normalizedSql) || hasReturning) {
      const results = prepared.all(...params);
      return { results, meta: { changes: hasReturning ? results.length : 0 } };
    }
    const info = prepared.run(...params);
    return { results: [], meta: { changes: Number(info.changes || 0) } };
  }

  const insertBucket = (rec, { ignoreExisting = false } = {}) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const hasHijri = schemaMode !== "legacy";
    const verb = ignoreExisting ? "INSERT OR IGNORE" : "INSERT";
    const cols = [
      "bucket_id", "lat", "lng", "timezone", "city_label", "calc_settings_json",
      "pre_offsets_json", "subscriber_count", "schedule_through_utc",
      "created_at_utc", "updated_at_utc", "last_active_utc",
      ...(hasHijri ? ["hijri_offset", "schedule_schema_version"] : [])
    ];
    const vals = [
      rec.bucket_id, rec.lat ?? 33.3, rec.lng ?? 44.4, rec.timezone ?? "Asia/Baghdad",
      rec.city_label ?? "Baghdad", rec.calc_settings_json ?? "{}", rec.pre_offsets_json ?? "[]",
      rec.subscriber_count ?? 1, rec.schedule_through_utc ?? null,
      rec.created_at_utc ?? nowSec, rec.updated_at_utc ?? nowSec, rec.last_active_utc ?? nowSec,
      ...(hasHijri ? [rec.hijri_offset ?? 0, rec.schedule_schema_version ?? CURRENT_SCHEDULE_SCHEMA_VERSION] : [])
    ];
    db.prepare(`${verb} INTO push_buckets (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...vals);
    return rec;
  };

  const insertSchedule = rec => {
    const hasId = rec.id !== undefined && rec.id !== null;
    const hasFasting = schemaMode !== "legacy";
    const cols = [
      ...(hasId ? ["id"] : []),
      "bucket_id", "topic", "station_id", "station_name", "is_pre_alert",
      "pre_alert_minutes", "formatted_time", "tag", "fire_at_utc", "status",
      "claimed_at_utc", "sent_at_utc", "error_message",
      ...(hasFasting ? ["fasting_type"] : [])
    ];
    const vals = [
      ...(hasId ? [rec.id] : []),
      rec.bucket_id, rec.topic, rec.station_id ?? "subh", rec.station_name ?? "الفجر",
      rec.is_pre_alert ?? 0, rec.pre_alert_minutes ?? 0, rec.formatted_time ?? "05:00",
      rec.tag, rec.fire_at_utc, rec.status ?? "pending",
      rec.claimed_at_utc ?? null, rec.sent_at_utc ?? null, rec.error_message ?? null,
      ...(hasFasting ? [rec.fasting_type ?? ""] : [])
    ];
    db.prepare(`INSERT OR REPLACE INTO push_schedules (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...vals);
    return rec;
  };

  const insertBucketSubscriber = (bucketId, subscriberHash, updatedAtUtc = Math.floor(Date.now() / 1000)) => {
    db.prepare(
      `INSERT INTO push_bucket_subscribers (bucket_id, subscriber_hash, updated_at_utc) VALUES (?, ?, ?) ON CONFLICT(bucket_id, subscriber_hash) DO UPDATE SET updated_at_utc = excluded.updated_at_utc`
    ).run(bucketId, subscriberHash, updatedAtUtc);
  };

  return {
    db,
    stats,
    insertBucket,
    insertSchedule,
    insertBucketSubscriber,
    close() { db.close(); },
    get buckets() {
      return new Map(db.prepare("SELECT * FROM push_buckets").all().map(r => [r.bucket_id, r]));
    },
    get schedules() {
      return new Map(db.prepare("SELECT * FROM push_schedules").all().map(r => [r.id, r]));
    },
    get bucketSubscribers() {
      return db.prepare("SELECT * FROM push_bucket_subscribers").all();
    },
    get bucketColumns() {
      return new Set(db.prepare("PRAGMA table_info(push_buckets)").all().map(r => r.name));
    },
    get scheduleColumns() {
      return new Set(db.prepare("PRAGMA table_info(push_schedules)").all().map(r => r.name));
    },
    prepare(sql) {
      let bound = [];
      const normalizedSql = String(sql || "").replace(/\s+/g, " ").trim();
      const schemaStmt = isSchemaSql(normalizedSql);
      const recordDirect = () => {
        if (schemaStmt) {
          stats.schemaDirectCalls++;
          stats.schemaSqls.push(normalizedSql);
        } else {
          stats.directCalls++;
        }
      };
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async all() {
          recordDirect();
          return execStatement(sql, bound);
        },
        async first() {
          recordDirect();
          const res = execStatement(sql, bound);
          return res.results[0] || null;
        },
        async run() {
          recordDirect();
          return execStatement(sql, bound);
        },
        _sql: normalizedSql,
        _execInBatch() {
          return execStatement(sql, bound);
        }
      };
      return stmt;
    },
    async batch(stmts) {
      const isPureSchemaBatch = stmts.length > 0 && stmts.every(s => isSchemaSql(s._sql));
      if (isPureSchemaBatch) {
        stats.schemaBatchCalls++;
        stats.schemaSqls.push(stmts.map(s => s._sql));
      } else {
        stats.batchCalls++;
        stats.lastBatchSize = stmts.length;
        stats.batchSizes.push(stmts.length);
        stats.batchSqls.push(stmts.map(s => s._sql));
      }
      return stmts.map(s => s._execInBatch());
    }
  };
}

async function generateTestServiceAccount() {
  const kp = await globalThis.crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256"
    },
    true,
    ["sign", "verify"]
  );
  const pkcs8 = await globalThis.crypto.subtle.exportKey("pkcs8", kp.privateKey);
  const b64 = Buffer.from(pkcs8).toString("base64").match(/.{1,64}/g).join("\n");
  const privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
  return {
    publicKey: kp.publicKey,
    serviceAccountObj: {
      project_id: "amli-test-project",
      client_email: "firebase-adminsdk@amli-test-project.iam.gserviceaccount.com",
      private_key: privateKeyPem
    },
    serviceAccountJson: JSON.stringify({
      project_id: "amli-test-project",
      client_email: "firebase-adminsdk@amli-test-project.iam.gserviceaccount.com",
      private_key: privateKeyPem
    })
  };
}

const TEST_VAPID_KEY = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk";
const TEST_PUSH_KEYS = Object.freeze({
  p256dh: `${TEST_VAPID_KEY}=`,
  auth: "tBHItJI5svbpez7KI4CCXg=="
});

function makeMockPushSub(endpoint, { keys = { p256dh: "p", auth: "a" }, applicationServerKey, onUnsubscribe } = {}) {
  return {
    endpoint,
    ...(applicationServerKey ? { options: { applicationServerKey } } : {}),
    toJSON: () => ({ endpoint, keys: { ...keys } }),
    ...(onUnsubscribe !== undefined ? { unsubscribe: async () => (typeof onUnsubscribe === "function" ? onUnsubscribe() : true) } : {})
  };
}

function createMockPushReg({
  endpoint = "https://fcm.googleapis.com/fcm/send/mock-sub",
  getEndpoint = null,
  vapidPublicKey = null,
  keys = TEST_PUSH_KEYS,
  postMessage = () => {},
  onSubscribe = null,
  onUnsubscribe = null,
  active = true
} = {}) {
  const resolveEndpoint = () => (typeof getEndpoint === "function" ? getEndpoint() : endpoint);
  const buildSub = ({ ep = resolveEndpoint(), applicationServerKey, subKeys = keys } = {}) =>
    makeMockPushSub(ep, { keys: subKeys, applicationServerKey, onUnsubscribe: onUnsubscribe || true });
  const defaultSub = buildSub({
    applicationServerKey: vapidPublicKey ? urlBase64ToUint8Array(vapidPublicKey) : undefined
  });
  return {
    ...(active ? { active: { postMessage } } : {}),
    pushManager: {
      getSubscription: async () => (typeof getEndpoint === "function"
        ? buildSub({ applicationServerKey: vapidPublicKey ? urlBase64ToUint8Array(vapidPublicKey) : undefined })
        : defaultSub),
      subscribe: async (opts = {}) => {
        if (typeof onSubscribe === "function") return onSubscribe(opts);
        return typeof getEndpoint === "function"
          ? buildSub({ applicationServerKey: opts.applicationServerKey })
          : defaultSub;
      }
    }
  };
}

function createPushApiFetch({
  vapidPublicKey = TEST_VAPID_KEY,
  configRes = null,
  subscribeRes = null,
  unsubscribeRes = null,
  onCall = null,
  onConfig = null,
  onSubscribe = null,
  onUnsubscribe = null
} = {}) {
  return async (url, opts) => {
    const u = String(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (typeof onCall === "function") onCall({ url: u, cache: opts?.cache, method: opts?.method || "GET", body });
    if (u === "/api/push/config") {
      if (typeof onConfig === "function") return onConfig({ url: u, cache: opts?.cache, opts });
      if (configRes) return typeof configRes === "function" ? configRes({ url: u, cache: opts?.cache, opts }) : configRes;
      return jsonResponse({ configured: true, vapidPublicKey });
    }
    if (u === "/api/push/subscribe") {
      if (typeof onSubscribe === "function") return onSubscribe(body, { url: u, opts });
      if (subscribeRes) return typeof subscribeRes === "function" ? subscribeRes(body, { url: u, opts }) : subscribeRes;
      return jsonResponse({ ok: true, fcmToken: "tok-default", bucketId: "", topics: [] });
    }
    if (u === "/api/push/unsubscribe") {
      if (typeof onUnsubscribe === "function") return onUnsubscribe(body, { url: u, opts });
      if (unsubscribeRes) return typeof unsubscribeRes === "function" ? unsubscribeRes(body, { url: u, opts }) : unsubscribeRes;
      return jsonResponse({ ok: true });
    }
    return new Response("Not Found", { status: 404 });
  };
}

function seedStoredPushState(overrides = {}) {
  globalThis.localStorage.setItem(PUSH_STATE_STORAGE_KEY, JSON.stringify({
    updatedAt: Date.now(),
    ...overrides
  }));
  invalidateStorageCacheKey(PUSH_STATE_STORAGE_KEY);
  resetPushClientSessionCache();
}

const DEFAULT_STATION_NAMES = Object.freeze({
  subh: "صلاة الصبح",
  shuruq: "الشروق",
  dhuhr: "صلاة الظهر",
  asr: "صلاة العصر",
  maghrib: "صلاة المغرب",
  isha: "صلاة العشاء"
});

function makeScheduleRow(overrides = {}) {
  const bucket_id = overrides.bucket_id ?? "";
  const station_id = overrides.station_id ?? "dhuhr";
  const is_pre_alert = overrides.is_pre_alert ?? 0;
  const pre_alert_minutes = overrides.pre_alert_minutes ?? 0;
  const suffix = is_pre_alert === 1 && pre_alert_minutes > 0 ? `_pre${pre_alert_minutes}` : "";
  return {
    bucket_id,
    topic: overrides.topic ?? (bucket_id ? `amli_${bucket_id}_${station_id}${suffix}` : ""),
    station_id,
    station_name: overrides.station_name ?? DEFAULT_STATION_NAMES[station_id] ?? "صلاة الظهر",
    is_pre_alert,
    pre_alert_minutes,
    formatted_time: "12:00 م",
    ...overrides
  };
}

function makePushRequest(path, body, methodOrOpts = body === undefined ? "GET" : "POST") {
  const opts = typeof methodOrOpts === "string" ? { method: methodOrOpts } : (methodOrOpts || {});
  const method = opts.method || (body === undefined ? "GET" : "POST");
  const origin = opts.origin || "https://amli.mustafa-phd.workers.dev";
  const url = `${origin}${path}`;
  if (body === undefined) return new Request(url, { method, ...(opts.headers ? { headers: opts.headers } : {}) });
  return new Request(url, {
    method,
    headers: opts.headers || { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

function makePushPayload(overrides = {}) {
  return {
    title: "إعمالي — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (05:05 م)",
    tag: "2026-12-25-maghrib",
    stationId: "maghrib",
    stationName: "صلاة المغرب",
    ...overrides
  };
}

function withPushWorshipEnv({ reg, serviceWorker, fetch, doc, extraGlobals }, fn) {
  return withWorshipEnv({
    globals: {
      ...(doc ? { document: doc } : {}),
      window: { PushManager: function PushManager() {}, Notification: { permission: "granted" } },
      Notification: { permission: "granted" },
      localStorage: createMockStorage(),
      navigator: { onLine: true, serviceWorker: serviceWorker || createMockServiceWorker({ reg, includeGetRegistration: true }) },
      fetch,
      ...(extraGlobals || {})
    }
  }, fn);
}

async function runSwRotationScenario({
  clientId = "c-rot", evalSuffix = ";handlePushSubscriptionChange;", fetchImpl, initialContext = {}, newSubEndpoint, oldSubscription = null
} = {}) {
  const sw = createSwPushScenario({ clientIds: [clientId], evalSuffix, fetchImpl: (url, init) => fetchImpl(url, init, sw) });
  const cache = await sw.store.caches.open("amli-alerts-v2");
  await cache.put("https://amli.example/__push_context__.json", jsonResponse({
    coords: BAGHDAD_COORDS, tz: BAGHDAD_TZ, calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
    alertPrefs: normalizeAlertPrefs({ enabled: true }), ...initialContext
  }));
  const handler = typeof sw.result === "function" ? sw.result : sw.result.handlePushSubscriptionChange;
  const result = await handler({ newSubscription: makeMockPushSub(newSubEndpoint), ...(oldSubscription !== undefined ? { oldSubscription } : {}) });
  const savedResp = await cache.match("https://amli.example/__push_context__.json");
  const savedCtx = savedResp ? await savedResp.json() : null;
  const msgs = sw.clientMsgs.get(clientId) || [];
  return { sw, cache, savedCtx, result, msgs, rotatedMsg: msgs.find(m => m.type === "PUSH_SUBSCRIPTION_ROTATED") };
}

async function withSwHydrationEnv({
  swCacheData = {}, gateCacheOpen = false, storage = false, preset, doc, swPosted, pushState, alertPrefs, applyBaghdad = false, locationHref, cloneWindow = false
} = {}, fn) {
  const shown = [];
  let matchGate = null;
  const armMatchBarrier = () => { const d = createDeferred(); matchGate = d; return () => d.resolve(); };
  let releaseOpen = null;
  let cachesObj;
  if (gateCacheOpen) {
    const baseCaches = createMockCaches({ stateful: true, origin: locationHref || "https://amli.app" }).caches;
    const alertCache = await baseCaches.open("amli-alerts-v2");
    await alertCache.put(new URL("./__prayer_fired__.json", locationHref || "https://amli.app/").href, jsonResponse(swCacheData));
    const openGate = createDeferred();
    releaseOpen = () => openGate.resolve();
    cachesObj = { open: name => openGate.promise.then(() => baseCaches.open(name)) };
  } else {
    const mockCache = {
      match: async key => {
        if (!String(key).includes("__prayer_fired__.json")) return null;
        if (matchGate) { const gate = matchGate; matchGate = null; await gate.promise; }
        return jsonResponse(swCacheData);
      }
    };
    cachesObj = { open: async () => mockCache };
  }
  const globals = {
    caches: cachesObj,
    ...(doc ? { document: doc } : {}),
    ...(locationHref ? { location: { href: locationHref } } : {}),
    ...(swPosted ? { navigator: { onLine: true, serviceWorker: createMockServiceWorker({ controller: { postMessage: msg => swPosted.push(msg) } }) } } : {})
  };
  return withMockEnv({
    ...(preset ? { preset } : {}),
    ...(storage ? { storage: true } : {}),
    globals,
    notification: { permission: "granted", onConstruct: (title, opts) => shown.push({ title, opts }), ...(cloneWindow ? { windowObj: globalThis.window ? { ...globalThis.window } : undefined } : {}) },
    cleanup: resetForegroundHydrationState
  }, async ctx => {
    if (applyBaghdad) {
      applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
        withCityTimeZone: true, calcSettings: "default", ...(alertPrefs ? { alertPrefs: normalizeAlertPrefs(alertPrefs) } : {})
      });
    }
    if (pushState) seedStoredPushState(pushState);
    state.firedToday = {};
    if (ctx.storage) { ctx.storage.removeItem(FIRED_ALERTS_KEY); invalidateStorageCacheKey(FIRED_ALERTS_KEY); }
    resetForegroundHydrationState();
    return fn({ ...ctx, shown, swCacheData, releaseOpen, armMatchBarrier });
  });
}

function withAlertClientEnv({
  page = null,
  dom = page === "settings" ? createSettingsAlertMockDom() : (page ? createNotificationMockDocument({ page }) : undefined),
  storage = true,
  sessionStorage = false,
  timers = false,
  href = "https://amli.local/",
  window: winOverrides,
  windowListeners = false,
  notification,
  navigator: navObj,
  fetch,
  caches,
  location,
  audio,
  audioContext,
  baghdad = false,
  alertPrefs,
  pushState,
  globals,
  globalKeys = [],
  state: stateKeys = ["alertPrefs", "coords", "location"],
  coreHooks: hookKeys,
  lazyHooks: lazyHookKeys,
  cleanup
} = {}, fn) {
  const extraGlobals = { ...(globals || {}) };
  const sessStorage = sessionStorage
    ? (typeof sessionStorage === "object" && typeof sessionStorage.getItem === "function" ? sessionStorage : createMockStorage(typeof sessionStorage === "object" ? sessionStorage : {}))
    : null;
  if (sessStorage) extraGlobals.sessionStorage = sessStorage;
  if (fetch !== undefined) extraGlobals.fetch = fetch;
  if (caches !== undefined) extraGlobals.caches = caches;
  if (location !== undefined) extraGlobals.location = location;
  return withMockEnv({
    preset: "alerts",
    storage,
    ...(dom !== undefined ? { dom } : {}),
    ...(timers ? { timers } : {}),
    globals: extraGlobals,
    globalKeys: [...new Set(["window", "Notification", "navigator", "fetch", "caches", "URL", "Audio", "AudioContext", "location", ...globalKeys])],
    state: stateKeys,
    ...(hookKeys ? { coreHooks: hookKeys } : {}),
    ...(lazyHookKeys ? { lazyHooks: lazyHookKeys } : {}),
    ...(cleanup ? { cleanup } : {})
  }, async ctx => {
    const parsedUrl = new URL(href);
    const baseLocation = { href: parsedUrl.href, pathname: parsedUrl.pathname, search: parsedUrl.search, hash: parsedUrl.hash, origin: parsedUrl.origin };
    const winProps = { ...(winOverrides || {}), location: winOverrides?.location ? { ...baseLocation, ...winOverrides.location } : baseLocation };
    const mockWin = windowListeners ? createMockEventTarget(winProps) : winProps;
    ctx.setGlobal("window", mockWin);
    if (notification) installMockNotification({ ...notification, windowObj: mockWin });
    if (navObj !== undefined) ctx.setGlobal("navigator", navObj);
    if (audio) installMockAudio(ctx.setGlobal, audio, { href, attachToWindow: true });
    if (audioContext) installMockAudioContext(ctx.setGlobal, audioContext, { href, attachToWindow: true });
    if (baghdad) {
      applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
        withCityTimeZone: true, calcSettings: "default", ...(alertPrefs ? { alertPrefs: normalizeAlertPrefs(alertPrefs) } : {})
      });
    } else if (alertPrefs) {
      state.alertPrefs = normalizeAlertPrefs(alertPrefs);
    }
    if (pushState) seedStoredPushState(pushState);
    return fn({ ...ctx, window: mockWin, sessionStorage: sessStorage });
  });
}

export async function validateWebPush() {
  const { errors, assert, eq, jsonEq, match, hasAll, lacksAll, finish } = createAlertAssert("web-push");

  // 1. Multi-city precomputation & deterministic bucket IDs
  const startDate = new Date("2026-12-25T00:00:00Z");
  const baghdadIn = normalizeBucketInput({ coords: BAGHDAD_COORDS, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, cityLabel: "بغداد" });
  const londonIn = normalizeBucketInput({ coords: { lat: 51.5074, lng: -0.1278 }, timezone: "Europe/London", calcSettings: { method: "MuslimWorldLeague" }, cityLabel: "لندن" });
  const baghdadBucketId = await computeBucketId(baghdadIn);
  const londonBucketId = await computeBucketId(londonIn);
  assert(baghdadBucketId.length === 16 && /^[0-9a-f]{16}$/.test(baghdadBucketId), `Expected 16-char hex bucketId, got ${baghdadBucketId}`);
  assert(baghdadBucketId !== londonBucketId, "Distinct cities/methods must produce distinct bucket IDs");

  const precomputeBaghdad = (overrides = {}) => precomputeBucketSchedules({
    bucketId: baghdadBucketId,
    ...baghdadIn,
    ...overrides
  });
  const makeBaghdadRow = (overrides = {}) => makeScheduleRow({ bucket_id: baghdadBucketId, ...overrides });
  const seedBucket = (targetDb, overrides = {}) => {
    const bucketId = overrides.bucket_id ?? baghdadBucketId;
    const nowSec = Math.floor(Date.now() / 1000);
    const rec = {
      bucket_id: bucketId,
      lat: baghdadIn.lat,
      lng: baghdadIn.lng,
      timezone: baghdadIn.timezone,
      city_label: "بغداد",
      calc_settings_json: JSON.stringify(baghdadIn.calcSettings),
      pre_offsets_json: "[]",
      subscriber_count: 1,
      schedule_through_utc: null,
      created_at_utc: nowSec - 86400,
      updated_at_utc: nowSec - 86400,
      last_active_utc: nowSec - 3600,
      hijri_offset: 0,
      ...overrides
    };
    targetDb.insertBucket(rec, { ignoreExisting: true });
    return rec;
  };
  const withMockFetch = (handler, fn) => withMockEnv({ globals: { fetch: handler }, cleanup: resetFcmTokenCache }, fn);
  const getSchedules = targetDb => Array.from(targetDb.schedules.values());
  const getScheduleStatusMap = targetDb => new Map(getSchedules(targetDb).map(r => [r.tag, r.status]));
  const syncPush = (apiOpts = {}, { force = false } = {}) =>
    syncWebPushSubscription({ force, fetchImpl: createPushApiFetch(apiOpts) });

  const createMockFcmFetch = ({
    fisToken = "fis-auth-test",
    fcmToken = "fcm-token-test",
    accessToken = "ya29.test",
    oauthTokenPrefix = null,
    failFirstBearerAuth = false,
    strictThis = true,
    onRequest = null,
    onFis = null,
    onFcmReg = null,
    onOAuth = null,
    onFcmSend = null,
    onIidInfo = null,
    onBatchAdd = null,
    onBatchRemove = null
  } = {}) => {
    let oauthCalls = 0;
    let requestCount = 0;
    const addedTopics = [];
    const removedTopics = [];
    const resolveOpt = (fn, def, ...args) => {
      const r = fn ? fn(...args) : undefined;
      return Promise.resolve(r === undefined ? def() : r);
    };
    const mockFcmFetch = function mockFcmFetch(url, opts) {
      if (strictThis && this !== globalThis) throw new TypeError("Illegal invocation");
      requestCount++;
      if (onRequest) onRequest(url, opts);
      const u = String(url);
      if (u.includes("firebaseinstallations.googleapis.com")) {
        return resolveOpt(onFis, () => jsonResponse({ authToken: { token: fisToken } }), u, opts);
      }
      if (u.includes("fcmregistrations.googleapis.com")) {
        return resolveOpt(onFcmReg, () => jsonResponse({ token: fcmToken }), u, opts);
      }
      if (u.includes("oauth2.googleapis.com")) {
        oauthCalls++;
        const tok = oauthTokenPrefix ? `${oauthTokenPrefix}-${oauthCalls}` : accessToken;
        return resolveOpt(onOAuth, () => jsonResponse({ access_token: tok, expires_in: 3600 }), u, opts, oauthCalls);
      }
      if (failFirstBearerAuth && oauthTokenPrefix && opts?.headers?.authorization === `Bearer ${oauthTokenPrefix}-1`) {
        return Promise.resolve(new Response("Unauthorized", { status: 401 }));
      }
      if (u.includes("messages:send")) {
        return resolveOpt(onFcmSend, () => jsonResponse({ name: "ok" }), opts?.body ? JSON.parse(opts.body) : null, u, opts);
      }
      if (u.includes("iid.googleapis.com/iid/info/")) {
        return resolveOpt(onIidInfo, () => jsonResponse({ rel: { topics: {} } }), u, opts);
      }
      if (u.includes("iid.googleapis.com/iid/v1:batchAdd")) {
        const parsed = JSON.parse(opts.body);
        addedTopics.push(parsed.to);
        return resolveOpt(onBatchAdd, () => jsonResponse({ results: [{}] }), parsed, u, opts);
      }
      if (u.includes("iid.googleapis.com/iid/v1:batchRemove")) {
        const parsed = JSON.parse(opts.body);
        removedTopics.push(parsed.to);
        return resolveOpt(onBatchRemove, () => jsonResponse({ results: [{}] }), parsed, u, opts);
      }
      return Promise.resolve(new Response("Not Found", { status: 404 }));
    };
    mockFcmFetch.getOAuthCalls = () => oauthCalls;
    mockFcmFetch.getRequestCount = () => requestCount;
    mockFcmFetch.addedTopics = addedTopics;
    mockFcmFetch.removedTopics = removedTopics;
    return mockFcmFetch;
  };

  const baghdadPre = precomputeBaghdad({ preOffsets: [10], startDate, horizonDays: 14 });
  assert(baghdadPre.rows.length >= 14 * 8, `Expected >=112 schedule rows for 14 days, got ${baghdadPre.rows.length}`);
  assert(baghdadPre.rows.some(r => r.is_pre_alert === 1 && r.pre_alert_minutes === 10), "Precomputed rows must include 10-minute pre-alert entries");
  assert(baghdadPre.rows.every(r => Number.isInteger(r.fire_at_utc) && r.fire_at_utc > 1700000000), "All precomputed rows must store exact integer UTC seconds in fire_at_utc");

  const resolvedTopics = resolveSubscribedTopics(baghdadBucketId, {
    enabled: true,
    fajr: true,
    dhuhr: true,
    maghrib: true,
    asr: false,
    isha: false,
    shuruq: false,
    imsak: false,
    iftar: false,
    midnight: false,
    nightPrayer: false,
    extraStations: false,
    hijriOccasions: false,
    preAlertMinutes: 10
  });
  assert(resolvedTopics.topics.length === 6 && resolvedTopics.topics.includes(`amli_${baghdadBucketId}_subh`) && resolvedTopics.topics.includes(`amli_${baghdadBucketId}_subh_pre10`), `Expected 6 subscribed topics (3 prayers + 3 pre-alerts), got ${resolvedTopics.topics.join(", ")}`);

  const resolvedWithDeeds = resolveSubscribedTopics(baghdadBucketId, {
    enabled: true,
    fajr: true,
    dhuhr: true,
    maghrib: true,
    asr: false,
    isha: false,
    shuruq: false,
    midnight: false,
    nightPrayer: false,
    extraStations: true,
    hijriOccasions: true,
    preAlertMinutes: 10
  });
  assert(resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_deeds`) && !resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_deeds_pre10`) && !resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_morning_deeds`) && !resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_eve_deeds`) && !resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_ghuroob`) && !resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_sahar`), `resolveSubscribedTopics with extraStations=true must subscribe to single canonical deeds topic with no pre-alert or legacy coarse group topics (got ${resolvedWithDeeds.topics.join(", ")})`);
  assert(resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_hijri_occasion`) && !resolvedWithDeeds.topics.includes(`amli_${baghdadBucketId}_hijri_occasion_pre10`), `resolveSubscribedTopics with hijriOccasions=true must subscribe to amli_${baghdadBucketId}_hijri_occasion with no pre-alert topic (got ${resolvedWithDeeds.topics.join(", ")})`);

  // 1a-hijri. precomputeBucketSchedules emits Hijri occasion rows (day + eve) and buildPushNotificationPayload formats them
  {
    // 2027-01-01 .. 2027-01-31 (1448-07-22 .. 1448-08-22) covers both 7-27 (day) and 8-15 (eve)
    const hijriPre = precomputeBaghdad({
      preOffsets: [10],
      startDate: new Date("2027-01-01T00:00:00+03:00"),
      horizonDays: 30
    });
    const mabathRow = hijriPre.rows.find(r => r.station_id === "hijri_occ_7_27");
    const shabanEveRow = hijriPre.rows.find(r => r.station_id === "hijri_occ_8_15");
    assert(Boolean(mabathRow) && mabathRow.topic === `amli_${baghdadBucketId}_hijri_occasion` && mabathRow.is_pre_alert === 0 && mabathRow.tag.endsWith("-hijri_occ_7_27"), `precomputeBucketSchedules must emit day Hijri occasion hijri_occ_7_27 (got ${JSON.stringify(mabathRow)})`);
    assert(Boolean(shabanEveRow) && shabanEveRow.topic === `amli_${baghdadBucketId}_hijri_occasion` && shabanEveRow.is_pre_alert === 0 && shabanEveRow.tag.endsWith("-hijri_occ_8_15"), `precomputeBucketSchedules must emit eve Hijri occasion hijri_occ_8_15 (got ${JSON.stringify(shabanEveRow)})`);
    if (mabathRow) {
      const mabathDayKey = mabathRow.tag.slice(0, 10);
      const astroMabath = AstroEngine.computePrayerTimes(
        { lat: baghdadIn.lat, lng: baghdadIn.lng },
        new Date(`${mabathDayKey}T12:00:00+03:00`),
        { method: "Jafari" },
        { timeZone: baghdadIn.timezone }
      );
      const expectedDaySec = Math.round((astroMabath.pt.sunrise.getTime() + 30 * 60_000) / 1000);
      assert(mabathRow.fire_at_utc === expectedDaySec, `hijri_occ_7_27 must fire at sunrise + 30m (got ${mabathRow.fire_at_utc}, expected ${expectedDaySec})`);
      const mabathPayload = buildPushNotificationPayload(mabathRow);
      assert(mabathPayload.isHijriOccasion === "1" && mabathPayload.alertKind === "dua" && mabathPayload.occasionKey === "7-27" && mabathPayload.occasionPhase === "day" && mabathPayload.title === "تذكير بمناسبة هجرية — إعمالي" && mabathPayload.body === `${mabathRow.station_name} (27 رجب) — اضغط لاستعراض الأعمال المستحبة` && mabathPayload.url === "/?focus=occasion&occ=7-27&phase=day", `buildPushNotificationPayload for hijri_occ_7_27 mismatch: ${JSON.stringify(mabathPayload)}`);
    }
    if (shabanEveRow) {
      const eveDayKey = shabanEveRow.tag.slice(0, 10);
      const astroEve = AstroEngine.computePrayerTimes(
        { lat: baghdadIn.lat, lng: baghdadIn.lng },
        new Date(`${eveDayKey}T12:00:00+03:00`),
        { method: "Jafari" },
        { timeZone: baghdadIn.timezone }
      );
      const expectedEveSec = Math.round((astroEve.pt.maghrib.getTime() + 15 * 60_000) / 1000);
      assert(shabanEveRow.fire_at_utc === expectedEveSec, `hijri_occ_8_15 must fire at maghrib + 15m (got ${shabanEveRow.fire_at_utc}, expected ${expectedEveSec})`);
      const evePayload = buildPushNotificationPayload(shabanEveRow);
      assert(evePayload.isHijriOccasion === "1" && evePayload.alertKind === "dua" && evePayload.occasionKey === "8-15" && evePayload.occasionPhase === "eve" && evePayload.body === `${shabanEveRow.station_name} (15 شعبان) — اضغط لاستعراض الأعمال المستحبة` && evePayload.url === "/?focus=occasion&occ=8-15&phase=eve", `buildPushNotificationPayload for hijri_occ_8_15 mismatch: ${JSON.stringify(evePayload)}`);
    }
  }

  // 1a. Per-deed slot batching, compact JSON, 2.4KB chunking, and payload generation in precomputeBucketSchedules
  {
    const deedsPre = precomputeBaghdad({
      preOffsets: [],
      startDate: new Date("2026-12-25T00:00:00+03:00"),
      horizonDays: 1
    });
    const deedSlotRows = deedsPre.rows.filter(r => r.station_id.startsWith("deeds_slot_"));
    const regularDeedSlots = deedSlotRows.filter(r => r.topic === `amli_${baghdadBucketId}_deeds`);
    const laylDeedSlots = deedSlotRows.filter(r => r.topic === `amli_${baghdadBucketId}_layl` && r.station_id.startsWith("deeds_slot_layl_"));
    const nawafilDeedSlots = deedSlotRows.filter(r => r.topic === `amli_${baghdadBucketId}_nawafil` && r.station_id.startsWith("deeds_slot_nawafil_"));
    const legacyCoarseRows = deedsPre.rows.filter(r => ["morning_deeds", "ghuroob", "eve_deeds", "sahar"].includes(r.station_id));
    assert(deedSlotRows.length === 14 && regularDeedSlots.length === 13 && nawafilDeedSlots.length === 1 && JSON.parse(nawafilDeedSlots[0].station_name).some(d => d.id === 503) && laylDeedSlots.length === 0 && legacyCoarseRows.length === 0 && deedSlotRows.every(r => (r.topic === `amli_${baghdadBucketId}_deeds` || r.topic === `amli_${baghdadBucketId}_nawafil`) && r.is_pre_alert === 0), `precomputeBucketSchedules must emit 13 regular Clock standalone deeds_slot_* rows (12 day-hours + #304) and 1 deeds_slot_nawafil_* row (#503) on Friday with zero prayer/layl/coarse rows (slots=${deedSlotRows.length}, regular=${regularDeedSlots.length}, layl=${laylDeedSlots.length}, nawafil=${nawafilDeedSlots.length}, legacy=${legacyCoarseRows.length})`);
    const forbiddenDrawerIds = new Set([3, 8, 408, 413, 436, 131, 104, 120, 141]);
    const forbiddenSlots = deedSlotRows.filter(r => {
      try {
        const arr = JSON.parse(r.station_name);
        return Array.isArray(arr) && arr.some(d => forbiddenDrawerIds.has(d.id));
      } catch {
        return false;
      }
    });
    assert(forbiddenSlots.length === 0, `Prayer/group-drawer deeds (التعقيبات وأدعية داخل الصلاة) must NOT appear in precomputed deeds_slot_* rows (got ${forbiddenSlots.length})`);
    const sampleSlotRow = regularDeedSlots[0];
    const slotPayload = buildPushNotificationPayload(sampleSlotRow);
    assert(!("isDeedBatch" in slotPayload) && slotPayload.alertKind === "dua" && slotPayload.title.endsWith(" — إعمالي") && slotPayload.deeds === sampleSlotRow.station_name && typeof slotPayload.slotKey === "string" && slotPayload.slotKey.length > 0 && slotPayload.url.startsWith("/aml?id="), `buildPushNotificationPayload for deeds_slot_* mismatch: ${JSON.stringify(slotPayload)}`);
    // Direct serializeDeedSlotChunks verification (UTF-8 2.4KB limit, parsed {id,t} counts, empty inputs, _slotJson fast path, single oversized deed)
    const bigDeeds = Array.from({ length: 40 }, (_, i) => ({
      id: 1000 + i,
      title: `دعاء مستحب طويل رقم ${i + 1} للأوقات المباركة في اليوم والليلة`
    }));
    const serializedChunks = serializeDeedSlotChunks(bigDeeds);
    const encoder = new TextEncoder();
    const parsedChunks = serializedChunks.map(c => JSON.parse(c));
    assert(serializedChunks.length >= 2 && serializedChunks.every(c => encoder.encode(c).length <= 2400) && parsedChunks.reduce((sum, arr) => sum + arr.length, 0) === bigDeeds.length && parsedChunks.every(arr => arr.every(entry => typeof entry.id === "number" && typeof entry.t === "string")), `serializeDeedSlotChunks must split oversized slots into <=2400B JSON chunks without losing deeds (chunks=${serializedChunks.length})`);
    assert(serializeDeedSlotChunks([]).length === 0 && serializeDeedSlotChunks(null).length === 0, "serializeDeedSlotChunks must return [] for empty or non-array inputs");
    const catalogSample = TIMED_DEEDS_CATALOG.slice(0, 5);
    const catalogChunks = serializeDeedSlotChunks(catalogSample);
    assert(catalogChunks.length === 1 && JSON.parse(catalogChunks[0]).length === catalogSample.length && JSON.parse(catalogChunks[0])[0].id === catalogSample[0].id && JSON.parse(catalogChunks[0])[0].t === catalogSample[0].title, `serializeDeedSlotChunks must honor catalog _slotJson fast path (chunks=${catalogChunks.length})`);
    const singleOversized = [{ id: 9999, title: "أ".repeat(1500) }];
    const oversizedChunks = serializeDeedSlotChunks(singleOversized, 2400);
    assert(oversizedChunks.length === 1 && JSON.parse(oversizedChunks[0]).length === 1 && JSON.parse(oversizedChunks[0])[0].id === 9999, "serializeDeedSlotChunks must emit a single oversized deed in its own chunk rather than looping or dropping");
    // Standalone Clock timed deeds catalog verification (14 standalone deeds, 0 prayer-drawer/taqibat deeds)
    assert(TIMED_DEEDS_CATALOG.length === 14, `Expected 14 Clock standalone timed deeds in catalog (got ${TIMED_DEEDS_CATALOG.length})`);
    const annualDeeds = TIMED_DEEDS_CATALOG.filter(it => it?.execution_window?.recurrence === "annual");
    assert(annualDeeds.length === 0, `Expected 0 annual prayer-drawer timed deeds in Clock standalone catalog (got ${annualDeeds.length})`);
    const ramadanPrecompute = precomputeBucketSchedules({
      bucketId: "ramadan2400",
      lat: 33.3,
      lng: 44.4,
      timezone: "Asia/Baghdad",
      calcSettings: { method: "Jafari" },
      hijriOffset: 0,
      preOffsets: [],
      startDate: new Date("2027-02-10T06:00:00Z"),
      startDayOffset: 0,
      horizonDays: 21
    });
    const ramadanDeedRows = ramadanPrecompute.rows.filter(r => r.station_id.startsWith("deeds_slot_"));
    assert(ramadanDeedRows.length > 0 && ramadanDeedRows.every(r => encoder.encode(r.station_name).length <= 2400), `Every precomputed Ramadan deeds_slot_* row must stay <= 2400 UTF-8 bytes (rows=${ramadanDeedRows.length})`);
    // Cross-runtime parity: EXCUSED_MUTE_STATION_IDS, sw.js pre-alert fallback copy, and Worker/client Hijri & timed-deed payloads
    const expectedExcusedIds = ["subh", "fajr", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar"];
    assert(EXCUSED_MUTE_STATION_IDS.size === expectedExcusedIds.length && expectedExcusedIds.every(id => EXCUSED_MUTE_STATION_IDS.has(id)), `state.js EXCUSED_MUTE_STATION_IDS must contain all 8 stations including fajr`);
    const swSetsMatch = SW_SOURCE.match(/const OBLIGATORY_ADHAN_STATION_IDS = new Set\([^;]+;\s*const EXCUSED_MUTE_STATION_IDS = new Set\([^;]+;/);
    assert(Boolean(swSetsMatch), "sw.js must define OBLIGATORY_ADHAN_STATION_IDS and EXCUSED_MUTE_STATION_IDS");
    const swExcusedSet = new Function(`${swSetsMatch[0]}; return EXCUSED_MUTE_STATION_IDS;`)();
    assert(swExcusedSet.size === EXCUSED_MUTE_STATION_IDS.size && Array.from(EXCUSED_MUTE_STATION_IDS).every(id => swExcusedSet.has(id)), `sw.js EXCUSED_MUTE_STATION_IDS must exactly match state.js EXCUSED_MUTE_STATION_IDS`);
    const swPreBodyMatch = SW_SOURCE.match(/function formatSwPreAlertBody[\s\S]*?\n\}/);
    assert(Boolean(swPreBodyMatch), "sw.js must define formatSwPreAlertBody aligned with state.js formatPreAlertBody");
    const evalSwPreAlertBody = new Function(`${swPreBodyMatch[0]}; return formatSwPreAlertBody;`)();
    for (const preMins of [1, 2, 5, 10, 15]) {
      const stateCopy = buildStationNotificationCopy({ stationId: "dhuhr", stationName: "صلاة الظهر", formattedTime: "12:15 م", isPreAlert: true, preAlertMinutes: preMins });
      const swCopy = evalSwPreAlertBody(preMins, "صلاة الظهر", "12:15 م");
      assert(swCopy === stateCopy.body, `sw.js pre-alert fallback copy (${preMins}m) drifted from state.js: sw="${swCopy}" vs state="${stateCopy.body}"`);
    }
    const workerOccPayload = buildPushNotificationPayload({
      station_id: "hijri_occ_9_23",
      station_name: "ليلة القدر الثالثة",
      tag: "2027-03-01-hijri_occ_9_23",
      formatted_time: "06:15 م",
      fire_at_utc: 1803914100
    });
    const sharedOccPayload = buildHijriOccasionNotificationPayload({
      month: 9,
      day: 23,
      stationName: "ليلة القدر الثالثة",
      occasionKey: "9-23",
      occasionPhase: "eve"
    });
    assert(workerOccPayload.title === sharedOccPayload.title && workerOccPayload.body === sharedOccPayload.body && workerOccPayload.url === sharedOccPayload.url && workerOccPayload.occasionKey === sharedOccPayload.occasionKey && workerOccPayload.occasionPhase === sharedOccPayload.occasionPhase && workerOccPayload.alertKind === sharedOccPayload.alertKind, `Worker and client Hijri occasion notification payload mismatch: worker=${JSON.stringify(workerOccPayload)} shared=${JSON.stringify(sharedOccPayload)}`);
    const firstSampleDeed = JSON.parse(sampleSlotRow.station_name)[0];
    const sharedDeedCopy = buildTimedDeedNotificationCopy({
      deedId: firstSampleDeed.id,
      deedTitle: firstSampleDeed.t,
      formattedTime: sampleSlotRow.formatted_time
    });
    assert(slotPayload.title === sharedDeedCopy.title && slotPayload.body === sharedDeedCopy.body && slotPayload.url === sharedDeedCopy.url && slotPayload.stationName === sharedDeedCopy.stationName && slotPayload.alertKind === sharedDeedCopy.alertKind, `Worker and client timed-deed notification payload mismatch: worker=${JSON.stringify(slotPayload)} shared=${JSON.stringify(sharedDeedCopy)}`);
  }

  // 1a-uaq. Consolidated Umm al-Qura calendar engine parity (state.js, core-app.js, worker/core.js) across 2025-2029 and Shaban/Ramadan 1448
  {
    assert(monthLen === coreAppMonthLen, "core-app.js must re-export the exact same monthLen function from state.js");
    const intlUaq = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      timeZone: "UTC"
    });
    const parseUaqParts = dt => {
      let year = 0, month = 0, day = 0;
      for (const p of intlUaq.formatToParts(dt)) {
        if (p.type === "year") year = Number.parseInt(p.value, 10);
        else if (p.type === "month") month = Number.parseInt(p.value, 10);
        else if (p.type === "day") day = Number.parseInt(p.value, 10);
      }
      return { year, month, day };
    };
    // Verify Umm al-Qura monthLen & resolveHijriCivilDate across all 60 months from 2025 through 2029
    const observedMaxDayByMonth = new Map();
    let civilMismatches = 0;
    for (let t = Date.UTC(2025, 0, 1, 12); t <= Date.UTC(2029, 11, 31, 12); t += 86400000) {
      const dt = new Date(t);
      const gy = dt.getUTCFullYear();
      const gm = dt.getUTCMonth() + 1;
      const gd = dt.getUTCDate();
      const expected = parseUaqParts(dt);
      const actual = resolveHijriCivilDate(gy, gm, gd);
      const fromEngine = HIJRI_INTL.fromGregorian(gy, gm, gd);
      if (
        !actual || !fromEngine ||
        actual.year !== expected.year || actual.month !== expected.month || actual.day !== expected.day ||
        fromEngine.year !== actual.year || fromEngine.month !== actual.month || fromEngine.day !== actual.day
      ) {
        civilMismatches++;
      }
      const key = `${expected.year}-${expected.month}`;
      const prev = observedMaxDayByMonth.get(key) || 0;
      if (expected.day > prev) observedMaxDayByMonth.set(key, expected.day);
    }
    assert(civilMismatches === 0, `resolveHijriCivilDate and HIJRI_INTL.fromGregorian must match Intl Umm al-Qura on every day in 2025-2029 (mismatches=${civilMismatches})`);
    const monthLenMismatches = [];
    for (const [key, maxDay] of observedMaxDayByMonth.entries()) {
      if (maxDay < 29) continue; // skip partial boundary months at start/end of 2025-2029 window
      const [y, m] = key.split("-").map(Number);
      const ml = monthLen(y, m);
      if (ml !== maxDay) monthLenMismatches.push(`${key}:got=${ml},exp=${maxDay}`);
    }
    assert(observedMaxDayByMonth.size >= 60 && monthLenMismatches.length === 0, `monthLen must match Umm al-Qura lengths across 2025-2029 with 0 mismatches (checked=${observedMaxDayByMonth.size}, mismatches=${JSON.stringify(monthLenMismatches)})`);

    // Worker precomputeBucketSchedules across Shaban & Ramadan 1448: non-standalone eve drawer deeds (128, 174) must be excluded,
    // while Clock standalone deeds (#449 daily day-hour, #304 Friday/Eid Nudba) fire on schedule.
    const uaqPre = precomputeBaghdad({
      preOffsets: [],
      startDate: new Date("2027-02-01T00:00:00+03:00"),
      horizonDays: 38
    });
    const findDeedDates = deedId => {
      const dates = [];
      for (const r of uaqPre.rows) {
        if (!r.station_id.startsWith("deeds_slot_")) continue;
        try {
          const arr = JSON.parse(r.station_name);
          if (Array.isArray(arr) && arr.some(d => d.id === deedId)) {
            dates.push(r.tag.slice(0, 10));
          }
        } catch {}
      }
      return dates;
    };
    const deed128Dates = findDeedDates(128);
    const deed174Dates = findDeedDates(174);
    const deed449Dates = findDeedDates(449);
    const deed304Dates = findDeedDates(304);
    assert(deed128Dates.length === 0 && deed174Dates.length === 0, `Worker precomputeBucketSchedules must exclude non-standalone eve drawer deeds 128 and 174 (got 128=${JSON.stringify(deed128Dates)}, 174=${JSON.stringify(deed174Dates)})`);
    assert(deed449Dates.length === 38 && deed304Dates.length >= 5, `Worker precomputeBucketSchedules must emit daily Clock standalone deed 449 (38 days) and Friday/Eid deed 304 (>=5 days) (got 449=${deed449Dates.length}, 304=${deed304Dates.length})`);
  }

  // 1b. layl station parity with AstroEngine sunnah.nightPrayer (default & non-zero adjustment)
  for (const adj of [0, -15]) {
    const calcAdj = { method: "Jafari", adjustments: adj ? { nightPrayer: adj } : {} };
    const preAdj = precomputeBaghdad({
      calcSettings: calcAdj,
      preOffsets: [10],
      startDate: new Date("2026-12-25T06:00:00+03:00"),
      horizonDays: 1
    });
    const astroSched = AstroEngine.computePrayerTimes(
      { lat: baghdadIn.lat, lng: baghdadIn.lng },
      new Date("2026-12-25T12:00:00+03:00"),
      calcAdj,
      { timeZone: baghdadIn.timezone }
    );
    const expectedSec = Math.round(astroSched.sunnah.nightPrayer.getTime() / 1000);
    const laylRow = preAdj.rows.find(r => r.tag === "2026-12-25-layl");
    const laylPreRow = preAdj.rows.find(r => r.tag === "2026-12-25-layl-pre-10");
    assert(laylRow && laylRow.fire_at_utc === expectedSec, `layl fire_at_utc must match sunnah.nightPrayer for adj=${adj} (got ${laylRow?.fire_at_utc}, expected ${expectedSec})`);
    assert(laylPreRow && laylPreRow.fire_at_utc === expectedSec - 600, `layl pre-alert must match sunnah.nightPrayer - 10m for adj=${adj}`);
  }

  // 1c. Arabic pre-alert pluralization (5/10 -> دقائق, 15 -> دقيقة) & copy parity with alert-prefs.js
  for (const [mins, expectedFragment] of [[5, "بعد 5 دقائق"], [10, "بعد 10 دقائق"], [15, "بعد 15 دقيقة"]]) {
    const payload = buildPushNotificationPayload(makeScheduleRow({
      station_id: "maghrib",
      station_name: "صلاة المغرب",
      is_pre_alert: 1,
      pre_alert_minutes: mins,
      formatted_time: "05:05 م",
      tag: `2026-12-25-maghrib-pre-${mins}`,
      fire_at_utc: 1766670000
    }));
    const canonicalCopy = buildStationNotificationCopy({ stationId: "maghrib", stationName: "صلاة المغرب", formattedTime: "05:05 م", isPreAlert: true, preAlertMinutes: mins });
    assert(payload.body.includes(expectedFragment) && payload.body === canonicalCopy.body && payload.title === canonicalCopy.title && payload.title.endsWith(" — إعمالي") && payload.url === "/", `Pre-alert (${mins}m) payload mismatch: ${JSON.stringify(payload)}`);
  }

  // 1d. Zero-Intl offset-based formatLocalTimeArabic parity + fallback on out-of-window & invalid timezone
  {
    const sampleDate = new Date("2026-12-25T15:05:00Z");
    const parityCases = [
      // Whole-hour & midnight/noon boundary hours
      [new Date("2026-12-25T00:05:00Z"), "UTC"],
      [new Date("2026-12-25T12:05:00Z"), "UTC"],
      [sampleDate, "UTC"],
      [sampleDate, "Asia/Baghdad"],
      [new Date("2026-06-15T21:05:00Z"), "Asia/Baghdad"],
      // Half-hour offsets
      [sampleDate, "Asia/Tehran"],
      [new Date("2026-06-15T08:45:00Z"), "Asia/Tehran"],
      [sampleDate, "Asia/Kolkata"],
      [new Date("2026-06-15T06:35:00Z"), "Asia/Kolkata"],
      // 45-minute offsets
      [sampleDate, "Asia/Kathmandu"],
      [new Date("2026-06-15T18:20:00Z"), "Asia/Kathmandu"],
      [new Date("2026-01-15T10:15:00Z"), "Pacific/Chatham"],
      [new Date("2026-07-15T10:15:00Z"), "Pacific/Chatham"],
      // DST transitions (America/New_York & Europe/London)
      [new Date("2026-03-08T06:30:00Z"), "America/New_York"],
      [new Date("2026-03-08T07:30:00Z"), "America/New_York"],
      [new Date("2026-11-01T05:30:00Z"), "America/New_York"],
      [new Date("2026-11-01T06:30:00Z"), "America/New_York"],
      [new Date("2026-03-29T00:30:00Z"), "Europe/London"],
      [new Date("2026-03-29T01:30:00Z"), "Europe/London"],
      [new Date("2026-10-25T00:30:00Z"), "Europe/London"],
      [new Date("2026-10-25T01:30:00Z"), "Europe/London"]
    ];

    const OrigDTF = Intl.DateTimeFormat;
    let dtfConstructs = 0;
    withPatched(
      Intl,
      { DateTimeFormat: function SpyDTF(...args) { dtfConstructs++; return new OrigDTF(...args); } },
      () => {
        for (const [d, tz] of parityCases) {
          const actual = formatLocalTimeArabic(d, tz);
          const expected = new OrigDTF("ar-IQ-u-nu-latn", {
            timeZone: tz,
            hour: "2-digit",
            minute: "2-digit",
            hour12: true
          }).format(d);
          assert(actual === expected, `formatLocalTimeArabic parity mismatch for ${tz} @ ${d.toISOString()}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
        }
        assert(dtfConstructs === 0, `Covered 2024-2035 timezones must construct 0 Intl.DateTimeFormat instances (got ${dtfConstructs})`);

        // Out-of-window date (>2035) falls back to cached Intl.DateTimeFormat
        const futureDate = new Date("2036-06-15T15:05:00Z");
        const futureActual1 = formatLocalTimeArabic(futureDate, "Asia/Baghdad");
        const constructsAfterFirstFallback = dtfConstructs;
        const futureActual2 = formatLocalTimeArabic(new Date("2036-06-15T16:10:00Z"), "Asia/Baghdad");
        const futureExpected = new OrigDTF("ar-IQ-u-nu-latn", {
          timeZone: "Asia/Baghdad",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true
        }).format(futureDate);
        assert(futureActual1 === futureExpected && futureActual2.length > 0, `Out-of-window fallback mismatch (got ${JSON.stringify(futureActual1)}, expected ${JSON.stringify(futureExpected)})`);
        assert(dtfConstructs === constructsAfterFirstFallback, `Warm out-of-window fallback must reuse cached Intl.DateTimeFormat (got ${dtfConstructs - constructsAfterFirstFallback} extra constructions)`);
      }
    );

    const invalidFmt = formatLocalTimeArabic(sampleDate, "Invalid/Zone");
    assert(invalidFmt === "15:05", `Invalid timezone must fall back to UTC HH:MM (got ${invalidFmt})`);
  }

  // 1e. Post-midnight ongoing-night alerts (Baghdad with nightPrayer offset & Stockholm summer)
  {
    const baghdadPostMidnight = precomputeBaghdad({
      calcSettings: { method: "Jafari", adjustments: { nightPrayer: 120 } },
      preOffsets: [10],
      startDate: new Date("2026-12-26T00:05:00+03:00"),
      horizonDays: 2
    });
    const baghdadPrevTags = baghdadPostMidnight.rows.filter(r => r.tag.startsWith("2026-12-25-")).map(r => r.tag);
    assert(baghdadPrevTags.includes("2026-12-25-layl") && baghdadPrevTags.includes("2026-12-25-layl-pre-10") && !baghdadPrevTags.includes("2026-12-25-dhuhr"), `Baghdad post-midnight must include ongoing-night layl + pre-alert and omit past daytime rows (got ${baghdadPrevTags.join(", ")})`);

    const stockholmPostMidnight = precomputeBucketSchedules({
      bucketId: londonBucketId,
      lat: 59.33,
      lng: 18.07,
      timezone: "Europe/Stockholm",
      calcSettings: { method: "Jafari" },
      preOffsets: [10],
      startDate: new Date("2026-06-21T00:05:00+02:00"),
      horizonDays: 2
    });
    const stockholmPrevTags = stockholmPostMidnight.rows.filter(r => r.tag.startsWith("2026-06-20-")).map(r => r.tag);
    assert(!stockholmPrevTags.includes("2026-06-20-midnight") && stockholmPrevTags.includes("2026-06-20-layl") && !stockholmPrevTags.includes("2026-06-20-dhuhr"), `Stockholm post-midnight must include 2026-06-20-layl and omit removed midnight & past daytime rows (got ${stockholmPrevTags.join(", ")})`);
  }

  // 1f. computeMonthSchedules single-call reuse & exact parity across DST, high-latitude/polar, date-line & adjustments
  {
    const origComputeMonth = AstroEngine.computeMonthSchedules;
    const origComputeDay = AstroEngine.computePrayerTimes;
    let monthCalls = 0;
    let singleDayCalls = 0;
    withPatched(
      AstroEngine,
      {
        computeMonthSchedules: function spyMonth(...args) { monthCalls++; return origComputeMonth.apply(this, args); },
        computePrayerTimes: function spyDay(...args) { singleDayCalls++; return origComputeDay.apply(this, args); }
      },
      () => {
        const spyRes = precomputeBaghdad({ preOffsets: [5, 10], startDate, horizonDays: 21 });
        assert(monthCalls === 1 && singleDayCalls === 0 && spyRes.rows.length > 0, `precomputeBucketSchedules must call computeMonthSchedules once and never loop computePrayerTimes (monthCalls=${monthCalls}, dayCalls=${singleDayCalls})`);

        const emptyRes = precomputeBaghdad({ preOffsets: [5], startDate, startDayOffset: 21, horizonDays: 21 });
        assert(monthCalls === 1 && emptyRes.rows.length === 0, `Empty horizon range must skip computeMonthSchedules and return 0 rows (monthCalls=${monthCalls}, rows=${emptyRes.rows.length})`);
      }
    );

    // Exact row parity vs single-day computePrayerTimes across DST, high-lat/polar, date-line & custom adjustments
    const parityCases = [
      { name: "New York DST spring", lat: 40.71, lng: -74.01, timezone: "America/New_York", calcSettings: { method: "Jafari" }, startDate: new Date("2026-03-07T05:00:00Z"), horizonDays: 4 },
      { name: "London DST autumn", lat: 51.51, lng: -0.13, timezone: "Europe/London", calcSettings: { method: "MuslimWorldLeague", adjustments: { maghrib: 3 } }, startDate: new Date("2026-10-24T05:00:00Z"), horizonDays: 4 },
      { name: "Stockholm polar summer", lat: 59.33, lng: 18.07, timezone: "Europe/Stockholm", calcSettings: { method: "Jafari", adjustments: { nightPrayer: -10 } }, startDate: new Date("2026-06-20T00:05:00+02:00"), horizonDays: 4 },
      { name: "Auckland date-line", lat: -36.85, lng: 174.76, timezone: "Pacific/Auckland", calcSettings: { method: "Jafari" }, startDate: new Date("2026-12-25T00:00:00Z"), horizonDays: 3 },
      { name: "Honolulu date-line", lat: 21.31, lng: -157.86, timezone: "Pacific/Honolulu", calcSettings: { method: "Jafari" }, startDate: new Date("2026-12-25T00:00:00Z"), horizonDays: 3 },
      { name: "Kiritimati UTC+14", lat: 1.87, lng: -157.4, timezone: "Pacific/Kiritimati", calcSettings: { method: "Jafari" }, startDate: new Date("2026-12-25T00:00:00Z"), horizonDays: 3 }
    ];
    for (const tc of parityCases) {
      const res = precomputeBucketSchedules({
        bucketId: "00000000000000bb",
        lat: tc.lat,
        lng: tc.lng,
        timezone: tc.timezone,
        calcSettings: tc.calcSettings,
        preOffsets: [10],
        startDate: tc.startDate,
        horizonDays: tc.horizonDays
      });
      const byTag = new Map(res.rows.map(r => [r.tag, r]));
      let mismatches = 0;
      const minFireSec = Math.floor(tc.startDate.getTime() / 1000) - 60;
      for (let off = -1; off < tc.horizonDays; off++) {
        const dayDate = new Date(tc.startDate.getTime() + off * 86_400_000);
        const single = AstroEngine.computePrayerTimes(
          { lat: tc.lat, lng: tc.lng },
          dayDate,
          tc.calcSettings,
          { timeZone: tc.timezone }
        );
        if (!single?.pt) continue;
        const exactDhuhr = Math.round(single.pt.dhuhr.getTime() / 1000);
        const exactLayl = Math.round(single.sunnah.nightPrayer.getTime() / 1000);
        if (exactDhuhr >= minFireSec && !res.rows.some(r => r.station_id === "dhuhr" && r.is_pre_alert === 0 && r.fire_at_utc === exactDhuhr)) {
          mismatches++;
        }
        if (exactLayl >= minFireSec && !res.rows.some(r => r.station_id === "layl" && r.is_pre_alert === 0 && r.fire_at_utc === exactLayl)) {
          mismatches++;
        }
      }
      assert(mismatches === 0 && byTag.size === res.rows.length && res.rows.length > 0, `computeMonthSchedules parity mismatch for ${tc.name} (mismatches=${mismatches}, rows=${res.rows.length})`);
    }
  }

  // 2. Web Crypto RS256 JWT signing, verification & OAuth2 token caching
  resetFcmTokenCache();
  const { publicKey, serviceAccountObj, serviceAccountJson } = await generateTestServiceAccount();
  const jwt = await signGoogleServiceAccountJwt(
    {
      projectId: serviceAccountObj.project_id,
      clientEmail: serviceAccountObj.client_email,
      privateKey: serviceAccountObj.private_key
    },
    { nowSec: 1766620800 }
  );
  const jwtParts = jwt.split(".");
  assert(jwtParts.length === 3, "Signed Google Service Account JWT must have 3 dot-separated parts");
  const sigBytes = Buffer.from(jwtParts[2].replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const sigValid = await globalThis.crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    sigBytes,
    new TextEncoder().encode(`${jwtParts[0]}.${jwtParts[1]}`)
  );
  assert(sigValid, "RS256 JWT signature must verify cleanly against the RSA public key");

  let oauthFetchCalls = 0;
  const mockOAuthFetch = createMockFcmFetch({
    strictThis: false,
    onOAuth: () => {
      oauthFetchCalls++;
      return jsonResponse({ access_token: "ya29.test-token", expires_in: 3600 });
    },
    onFcmSend: () => jsonResponse({ name: "projects/amli-test-project/messages/1" })
  });
  const saParsed = {
    projectId: serviceAccountObj.project_id,
    clientEmail: serviceAccountObj.client_email,
    privateKey: serviceAccountObj.private_key
  };
  const t1 = await getFcmAccessToken(saParsed, { fetchImpl: mockOAuthFetch, nowMs: 1_000_000 });
  const t2 = await getFcmAccessToken(saParsed, { fetchImpl: mockOAuthFetch, nowMs: 1_030_000 });
  assert(t1 === "ya29.test-token" && t2 === "ya29.test-token" && oauthFetchCalls === 1, "OAuth2 access token must be cached across warm invocations");

  // 2b. RS256 CryptoKey caching across JWT signings + resetFcmTokenCache invalidation
  {
    resetFcmTokenCache();
    let importKeyCalls = 0;
    const spyCrypto = {
      subtle: {
        importKey: (...args) => {
          importKeyCalls++;
          return globalThis.crypto.subtle.importKey(...args);
        },
        sign: (...args) => globalThis.crypto.subtle.sign(...args)
      }
    };
    await signGoogleServiceAccountJwt(saParsed, { nowSec: 1766620800, cryptoImpl: spyCrypto });
    await signGoogleServiceAccountJwt(saParsed, { nowSec: 1766624400, cryptoImpl: spyCrypto });
    assert(importKeyCalls === 1, `Repeated signGoogleServiceAccountJwt with same PEM must invoke crypto.subtle.importKey only once (got ${importKeyCalls})`);
    resetFcmTokenCache();
    await signGoogleServiceAccountJwt(saParsed, { nowSec: 1766628000, cryptoImpl: spyCrypto });
    assert(importKeyCalls === 2, `resetFcmTokenCache() must clear cached RS256 CryptoKey (expected 2 importKey calls, got ${importKeyCalls})`);
    resetFcmTokenCache();
  }

  // 3. FCM HTTP v1 high-priority payload structure & fcm_options.link https:// guard
  const fcmBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_maghrib`, {
    title: "إعمالي — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (05:05 م)",
    url: "/?playAdhan=maghrib",
    stationId: "maghrib"
  });
  assert(fcmBody.message.webpush.headers.Urgency === "high", "FCM webpush Urgency header must be 'high'");
  assert(fcmBody.message.android.priority === "HIGH", "FCM android.priority must be 'HIGH'");
  assert(fcmBody.message.apns.headers["apns-priority"] === "10", "FCM apns-priority header must be '10'");
  assert(fcmBody.message.webpush.fcm_options === undefined && fcmBody.message.data.url === "/?playAdhan=maghrib", "FCM webpush.fcm_options must be omitted for relative URL '/?playAdhan=maghrib' while preserving data.url");

  const fcmRootBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_subh`, {
    title: "اختبار",
    body: "نص",
    url: "/"
  });
  assert(fcmRootBody.message.webpush.fcm_options === undefined && fcmRootBody.message.data.url === "/", "FCM webpush.fcm_options must be omitted for relative URL '/'");

  const fcmSubhRelBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_subh`, {
    title: "صلاة الصبح",
    body: "حان الآن وقت صلاة الصبح",
    url: "/?playAdhan=subh"
  });
  assert(fcmSubhRelBody.message.webpush.fcm_options === undefined && fcmSubhRelBody.message.data.url === "/?playAdhan=subh", "FCM webpush.fcm_options must be omitted for relative URL '/?playAdhan=subh'");

  const fcmHttpsBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_subh`, {
    title: "صلاة الصبح",
    body: "حان الآن وقت صلاة الصبح",
    url: "https://amli.example/?playAdhan=subh"
  });
  assert(fcmHttpsBody.message.webpush.fcm_options?.link === "https://amli.example/?playAdhan=subh", "FCM webpush.fcm_options.link must be included for valid https:// URLs");

  const doubleEscapedServiceAccountJson = JSON.stringify({
    project_id: serviceAccountObj.project_id,
    client_email: serviceAccountObj.client_email,
    private_key: serviceAccountObj.private_key.replace(/\n/g, "\\n")
  });
  const baseWorkerEnv = {
    FIREBASE_SERVICE_ACCOUNT_JSON: doubleEscapedServiceAccountJson,
    VAPID_PUBLIC_KEY: TEST_VAPID_KEY,
    FIREBASE_WEB_API_KEY: "AIzaSyTestWebApiKey12345",
    FIREBASE_APP_ID: "1:1234567890:web:abcdef123456"
  };
  const makeFcmSub = (slug, overrides = {}) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${slug}`,
    keys: { ...TEST_PUSH_KEYS },
    ...overrides
  });
  const postSubscribe = (payloadOverrides = {}, env = workerdEnv, ctxOrOpts = undefined) => workerHandler.fetch(
    makePushRequest("/api/push/subscribe", {
      coords: { lat: baghdadIn.lat, lng: baghdadIn.lng },
      timezone: baghdadIn.timezone,
      calcSettings: baghdadIn.calcSettings,
      ...payloadOverrides
    }),
    env,
    ctxOrOpts
  );
  const createWorkerD1Fixture = async ({
    d1Opts,
    envOverrides,
    useRawServiceAccount = false,
    initSchema = false,
    buckets = [],
    subscribers = [],
    schedules = []
  } = {}) => {
    const db = createMockD1(d1Opts);
    if (initSchema) await ensureD1Schema(db);
    for (const b of buckets) seedBucket(db, b);
    for (const [bid, tok, ts] of subscribers) {
      db.insertBucketSubscriber(bid, await hashSubscriberToken(serviceAccountObj.private_key, tok), ts);
    }
    for (const s of schedules) db.insertSchedule(makeBaghdadRow(s));
    const env = {
      ...baseWorkerEnv,
      ...(useRawServiceAccount ? { FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson } : {}),
      DB: db,
      ...envOverrides
    };
    return {
      db,
      env,
      postSubscribe: (body, ctx) => postSubscribe(body, env, ctx),
      postUnsubscribe: (body, ctx) => workerHandler.fetch(makePushRequest("/api/push/unsubscribe", body), env, ctx),
      withFcmFetch: (fcmOpts, fn) => withMockFetch(typeof fcmOpts === "function" ? fcmOpts : createMockFcmFetch(fcmOpts), fn),
      runReplenish: opts => replenishAndCleanupSchedules(env, opts),
      makeSub: makeFcmSub,
      getPendingCount: bid => getSchedules(db).filter(r => r.bucket_id === bid && r.status === "pending").length,
      createWaitUntil: createWaitUntilCtx
    };
  };
  const runWorkerScenario = async ({ fcm = null, resetCache = true, ...fixtureOpts } = {}, fn) => {
    const fix = await createWorkerD1Fixture(fixtureOpts);
    if (resetCache) resetFcmTokenCache();
    if (!fcm) return fn(fix);
    const fcmFetch = typeof fcm === "function" ? fcm : createMockFcmFetch(fcm);
    return fix.withFcmFetch(fcmFetch, () => fn({ ...fix, fcm: fcmFetch }));
  };
  const createSyntheticBucketsFixture = ({
    count,
    baseId = 0,
    ids = null,
    labelPrefix = "City",
    nowSec,
    preOffsetsJson,
    scheduleThrough = "2027-01-14",
    includeCoords = true
  }) => {
    const list = ids || Array.from({ length: count }, (_, i) => (baseId + i).toString(16).padStart(16, "0"));
    return createWorkerD1Fixture({
      buckets: list.map((bucket_id, i) => ({
        bucket_id,
        ...(includeCoords ? { lat: 33.3, lng: 44.4, city_label: `${labelPrefix}-${i}` } : {}),
        ...(preOffsetsJson !== undefined ? { pre_offsets_json: preOffsetsJson } : {}),
        schedule_through_utc: typeof scheduleThrough === "function" ? scheduleThrough(i, list.length) : scheduleThrough,
        created_at_utc: nowSec - 86400,
        updated_at_utc: nowSec - 86400,
        last_active_utc: nowSec
      }))
    });
  };
  const makeBurstRows = (count, tagPrefix, overridesOrFn) =>
    Array.from({ length: count }, (_, i) => makeBaghdadRow({
      tag: `${tagPrefix}-${i}`,
      ...(typeof overridesOrFn === "function" ? overridesOrFn(i) : overridesOrFn)
    }));

  // 4. Second-level precision Cron scheduler + late catch-up + idempotent claim
  const runCronDispatch = async ({
    db: providedDb = null,
    bucketId = baghdadBucketId,
    rows = null,
    scheduleThroughUtc = "2027-01-15",
    nowSec,
    scheduledTimeMs = nowSec * 1000,
    nowFn = null,
    sleepFn = null,
    fetchImpl = null,
    onRequest = null,
    onOAuth = null,
    onSend = null,
    accessToken = "ya29.cron-token",
    maxSubrequests = undefined,
    resetTokenCache = false
  }) => {
    const targetDb = providedDb || createMockD1();
    if (rows) {
      for (const bid of new Set([bucketId, ...rows.map(r => r.bucket_id).filter(Boolean)])) {
        seedBucket(targetDb, { bucket_id: bid });
      }
      await persistBucketSchedules(targetDb, bucketId, rows, scheduleThroughUtc, nowSec);
    }
    if (resetTokenCache) resetFcmTokenCache();
    let curNowMs = scheduledTimeMs;
    const effectiveNowFn = nowFn || (() => curNowMs);
    const effectiveSleepFn = sleepFn || (async ms => { curNowMs += ms; });
    const effectiveFetch = fetchImpl || createMockFcmFetch({ strictThis: false, accessToken, onRequest, onOAuth, onFcmSend: onSend });
    const env = { DB: targetDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson };
    const batchesBefore = targetDb.stats.batchCalls;
    const dispatchOpts = {
      scheduledTimeMs,
      nowFn: effectiveNowFn,
      sleepFn: effectiveSleepFn,
      fetchImpl: effectiveFetch
    };
    if (maxSubrequests !== undefined) dispatchOpts.maxSubrequests = maxSubrequests;
    const res = await dispatchDueSchedules(env, dispatchOpts);
    return { db: targetDb, env, res, batchDelta: targetDb.stats.batchCalls - batchesBefore };
  };

  const baseMinSec = 1766664000; // exact :00 boundary
  let fakeNowMs = baseMinSec * 1000;
  const sentEvents = [];
  const recordedWaits = [];
  const fakeSleep = async ms => {
    recordedWaits.push(ms);
    fakeNowMs += ms;
  };
  const mockDispatchFetch = createMockFcmFetch({
    strictThis: false,
    onOAuth: (u, opts) => mockOAuthFetch(u, opts),
    onFcmSend: parsed => {
      sentEvents.push({ topic: parsed.message.topic, sentAtSec: Math.floor(fakeNowMs / 1000) });
      return jsonResponse({ name: "ok" });
    }
  });

  const { db, res: dispatchRes } = await runCronDispatch({
    nowSec: baseMinSec,
    rows: [
      makeBaghdadRow({ station_id: "dhuhr", tag: "2026-12-25-dhuhr", fire_at_utc: baseMinSec - 5 }), // 5s late catch-up (within MAX_STALE_SEC)
      makeBaghdadRow({ station_id: "asr", tag: "2026-12-25-asr", fire_at_utc: baseMinSec + 17 }),
      makeScheduleRow({ bucket_id: londonBucketId, station_id: "maghrib", formatted_time: "03:54 م", tag: "2026-12-25-maghrib", fire_at_utc: baseMinSec + 43 })
    ],
    nowFn: () => fakeNowMs,
    sleepFn: fakeSleep,
    fetchImpl: mockDispatchFetch
  });

  assert(dispatchRes.sent === 3 && dispatchRes.failed === 0, `Expected 3 sent pushes, got ${JSON.stringify(dispatchRes)}`);
  assert(sentEvents.length === 3 && sentEvents[0].sentAtSec === baseMinSec && sentEvents[1].sentAtSec === baseMinSec + 17 && sentEvents[2].sentAtSec === baseMinSec + 43, `Second-level precision dispatch mismatch: ${JSON.stringify(sentEvents)}`);
  assert(recordedWaits.length === 2 && recordedWaits[0] === 17000 && recordedWaits[1] === 26000 && recordedWaits.every(w => w <= MAX_WAIT_MS), `Expected exact second sleeps [17000, 26000], got ${JSON.stringify(recordedWaits)}`);
  assert(MAX_STALE_SEC === 180, "MAX_STALE_SEC must be 180s");
  assert(SENDING_LEASE_SEC === 90, "SENDING_LEASE_SEC must be 90s");
  assert(MAX_SUBREQUESTS_PER_INVOCATION === 45, `MAX_SUBREQUESTS_PER_INVOCATION must be 45 (got ${MAX_SUBREQUESTS_PER_INVOCATION})`);
  assert(MAX_DUE_ROWS_PER_RUN === 43, `MAX_DUE_ROWS_PER_RUN must be capped at 43 (maxSubrequests - 2) (got ${MAX_DUE_ROWS_PER_RUN})`);

  // Re-running the same minute must send 0 duplicates (idempotent D1 claim/mark-sent)
  const { res: rerunRes } = await runCronDispatch({
    db,
    nowSec: baseMinSec,
    nowFn: () => baseMinSec * 1000,
    sleepFn: fakeSleep,
    fetchImpl: mockDispatchFetch
  });
  assert(rerunRes.queried === 0 && rerunRes.sent === 0, `Duplicate Cron run must send 0 rows, got ${JSON.stringify(rerunRes)}`);

  // 4a. Subrequest cap (<= 45 fetches), priority ordering (is_pre_alert=0 ahead of 1), overflow drain,
  //     OAuth2 pre-warm during sleep, expired-only 0-fetch, 180s catch-up, 90s lease recovery, 1-batch claim.
  {
    const burstMinSec = baseMinSec + 3600;
    const burstRows = [
      // 25 primary + 28 pre-alert rows at exact same second -> 53 total (> 43 cap)
      ...makeBurstRows(28, "burst-pre", { station_id: "subh", is_pre_alert: 1, pre_alert_minutes: 5, formatted_time: "05:30 ص", fire_at_utc: burstMinSec + 10 }),
      ...makeBurstRows(25, "burst-main", { station_id: "subh", formatted_time: "05:30 ص", fire_at_utc: burstMinSec + 10 })
    ];

    let burstFetchCount = 0;
    const burstSentTags = [];
    let oauthResolvedDuringSleep = false;
    let sleepFinished = false;
    const burstFetch = createMockFcmFetch({
      strictThis: false,
      onRequest: () => { burstFetchCount++; },
      onOAuth: () => {
        if (!sleepFinished) oauthResolvedDuringSleep = true;
        return jsonResponse({ access_token: "ya29.burst-token", expires_in: 3600 });
      },
      onFcmSend: parsed => {
        burstSentTags.push(parsed.message.data.tag);
        return jsonResponse({ name: "ok" });
      }
    });

    let burstNowMs = burstMinSec * 1000;
    const { db: burstDb } = await createWorkerD1Fixture({ buckets: [{}] });
    await persistBucketSchedules(burstDb, baghdadBucketId, burstRows, "2027-01-15", burstMinSec);
    const { res: burstRes1, batchDelta: burstBatchDelta } = await runCronDispatch({
      db: burstDb,
      nowSec: burstMinSec,
      resetTokenCache: true,
      nowFn: () => burstNowMs,
      sleepFn: async ms => {
        await sleepReal(25);
        sleepFinished = true;
        burstNowMs += ms;
      },
      fetchImpl: burstFetch
    });
    assert(burstRes1.queried === 43 && burstRes1.sent === 43 && burstFetchCount <= 44, `Cold burst run must claim 43 rows and issue <= 44 external fetches (got queried=${burstRes1.queried}, sent=${burstRes1.sent}, fetches=${burstFetchCount})`);
    assert(oauthResolvedDuringSleep, "OAuth2 token acquisition must run in parallel and complete before sleepFn wakes");
    const mainSentCount = burstSentTags.filter(t => t.startsWith("burst-main-")).length;
    assert(mainSentCount === 25, `All 25 primary Adhan rows must be prioritized ahead of pre-alerts (got ${mainSentCount})`);
    const remainingPending = getSchedules(burstDb).filter(r => r.status === "pending").length;
    assert(remainingPending === 10, `Expected 10 overflow rows remaining pending, got ${remainingPending}`);
    assert(burstBatchDelta === 2, `Single-second burst dispatch must use 1 batch for claim + 1 batch for outcomes (got ${burstBatchDelta})`);

    // Next Cron tick 60s later drains remaining 10 overflow rows via 180s catch-up window
    const { res: burstRes2 } = await runCronDispatch({
      db: burstDb,
      nowSec: burstMinSec + 60,
      sleepFn: async () => {},
      fetchImpl: burstFetch
    });
    assert(burstRes2.queried === 10 && burstRes2.sent === 10, `Next Cron tick must drain 10 overflow rows (got ${JSON.stringify(burstRes2)})`);

    // Expired-only batch consumes 0 external fetches
    let expiredFetches = 0;
    const { res: expRes } = await runCronDispatch({
      nowSec: burstMinSec,
      resetTokenCache: true,
      rows: [makeBaghdadRow({ station_id: "dhuhr", tag: "expired-only-1", fire_at_utc: burstMinSec - 175 })],
      nowFn: () => (burstMinSec + 20) * 1000, // 195s past fire_at_utc (> 180s)
      sleepFn: async () => {},
      fetchImpl: async () => { expiredFetches++; return new Response("{}"); }
    });
    assert(expRes.expired === 1 && expRes.sent === 0 && expiredFetches === 0, `Expired-only batch must issue 0 fetches (got ${JSON.stringify(expRes)}, fetches=${expiredFetches})`);

    // 90s lease recovery + 180s catch-up + 1-batch claim check
    const { db: leaseDb } = await createWorkerD1Fixture({ buckets: [{}] });
    await persistBucketSchedules(
      leaseDb,
      baghdadBucketId,
      [
        makeBaghdadRow({ station_id: "dhuhr", tag: "lease-abandoned", fire_at_utc: burstMinSec - 120 }),
        makeBaghdadRow({ station_id: "asr", formatted_time: "03:00 م", tag: "lease-live", fire_at_utc: burstMinSec - 20 })
      ],
      "2027-01-15",
      burstMinSec
    );
    leaseDb.db.prepare("UPDATE push_schedules SET status = 'sending', claimed_at_utc = ? WHERE tag = ?").run(burstMinSec - 95, "lease-abandoned");
    leaseDb.db.prepare("UPDATE push_schedules SET status = 'sending', claimed_at_utc = ? WHERE tag = ?").run(burstMinSec - 30, "lease-live");

    const claimBatchesBefore = leaseDb.stats.batchCalls;
    const claimDirectBefore = leaseDb.stats.directCalls;
    const reclaimedClaim = await claimDueSchedules(leaseDb, {
      windowStartSec: burstMinSec - MAX_STALE_SEC,
      windowEndSec: burstMinSec + 60,
      nowSec: burstMinSec
    });
    const liveRowAfter = getSchedules(leaseDb).find(r => r.tag === "lease-live");
    assert(reclaimedClaim.length === 1 && reclaimedClaim[0].tag === "lease-abandoned" && liveRowAfter?.status === "sending", `claimDueSchedules must reclaim >90s abandoned sending row and preserve active sending row (got ${JSON.stringify(reclaimedClaim)})`);
    assert(leaseDb.stats.batchCalls - claimBatchesBefore === 1 && leaseDb.stats.directCalls === claimDirectBefore, "claimDueSchedules must execute in exactly 1 D1 batch round-trip");

    // 4b. Coalesced end-of-run D1 outcome flushing (0 inter-second D1 writes, single bulk flush in try/finally)
    {
      const { db: coalDb } = await createWorkerD1Fixture({ buckets: [{}] });
      const coalMinSec = burstMinSec + 7200;
      await persistBucketSchedules(
        coalDb,
        baghdadBucketId,
        [
          makeBaghdadRow({ station_id: "subh", formatted_time: "05:00 ص", tag: "coal-exp", fire_at_utc: coalMinSec - 175 }),
          ...Array.from({ length: 5 }, (_, idx) => makeBaghdadRow({
            station_id: "dhuhr",
            tag: `coal-sec-${idx}`,
            fire_at_utc: coalMinSec + 10 + idx * 5
          }))
        ],
        "2027-01-15",
        coalMinSec
      );

      let coalNowMs = (coalMinSec + 10) * 1000; // coal-exp is 185s stale (>180s), coal-sec-0..4 are active
      const batchesBeforeCoal = coalDb.stats.batchCalls;
      const stmtsBeforeCoal = coalDb.stats.totalStatements;
      const batchesObservedBetweenGroups = [];
      let fcmCallsSeen = 0;
      const { res: coalRes, batchDelta: coalBatchDelta } = await runCronDispatch({
        db: coalDb,
        nowSec: coalMinSec,
        accessToken: "ya29.coal",
        nowFn: () => coalNowMs,
        sleepFn: async ms => {
          batchesObservedBetweenGroups.push(coalDb.stats.batchCalls - batchesBeforeCoal);
          coalNowMs += ms;
        },
        onSend: () => {
          fcmCallsSeen++;
          return jsonResponse({ name: "ok" });
        }
      });
      const coalStmtDelta = coalDb.stats.totalStatements - stmtsBeforeCoal;
      const coalRowsAfter = getSchedules(coalDb);
      const coalExpRow = coalRowsAfter.find(r => r.tag === "coal-exp");
      const coalSentCount = coalRowsAfter.filter(r => r.tag.startsWith("coal-sec-") && r.status === "sent").length;
      assert(coalRes.sent === 5 && coalRes.expired === 1 && fcmCallsSeen === 5 && coalExpRow?.status === "failed" && coalSentCount === 5, `Multi-second dispatch must send 5 active and expire 1 stale (got ${JSON.stringify(coalRes)}, exp=${coalExpRow?.status}, sentRows=${coalSentCount})`);
      // 1 claim batch (2 stmts) + 1 coalesced end-of-run outcome flush (1 stmt) = 2 batches, 3 statements
      assert(coalBatchDelta === 2 && coalStmtDelta === 3, `Coalesced dispatch must flush all outcomes in 1 end-of-run D1 batch (got ${coalBatchDelta} batches, ${coalStmtDelta} stmts)`);
      assert(batchesObservedBetweenGroups.length === 4 && batchesObservedBetweenGroups.every(n => n === 1), `Zero D1 writes may occur between consecutive second groups during sleep (observed: ${JSON.stringify(batchesObservedBetweenGroups)})`);

      // Mid-loop abort after group 1 must still persist already-dispatched group 1 as 'sent' via finally
      const { db: errDb } = await createWorkerD1Fixture();
      const errMinSec = coalMinSec + 3600;
      let errCaught = false;
      try {
        await runCronDispatch({
          db: errDb,
          nowSec: errMinSec,
          accessToken: "ya29.coal",
          rows: [
            makeBaghdadRow({ station_id: "dhuhr", tag: "err-g1", fire_at_utc: errMinSec + 5 }),
            makeBaghdadRow({ station_id: "asr", formatted_time: "03:00 م", tag: "err-g2", fire_at_utc: errMinSec + 20 })
          ],
          nowFn: () => (errMinSec + 5) * 1000,
          sleepFn: async () => { throw new Error("Simulated mid-loop abort"); }
        });
      } catch (e) {
        errCaught = String(e.message).includes("Simulated mid-loop abort");
      }
      const g1Row = getSchedules(errDb).find(r => r.tag === "err-g1");
      assert(errCaught && g1Row?.status === "sent", `Mid-loop abort must flush already-dispatched group 1 as sent via finally (caught=${errCaught}, g1Status=${g1Row?.status})`);
    }
  }

  // 5. Daily replenishment & cleanup Cron (incremental delta + single-batch 11-row persistence + tz parity)
  {
    const seedNow = new Date("2026-12-25T02:15:00Z");
    const seedSec = Math.floor(seedNow.getTime() / 1000);
    const incFix = await createWorkerD1Fixture({
      buckets: [{
        pre_offsets_json: "[5,10,15]",
        subscriber_count: 3,
        created_at_utc: seedSec - 86400,
        updated_at_utc: seedSec - 86400,
        last_active_utc: seedSec
      }]
    });
    const { db: incDb } = incFix;

    // Initial full 21-day seed with all preOffsets [5, 10, 15] -> chunked batches, 0 direct calls, <= 100 params/stmt
    const initBatchesBefore = incDb.stats.batchCalls;
    const initDirectBefore = incDb.stats.directCalls;
    const initRes = await incFix.runReplenish({ now: seedNow, maxBucketDays: PRECOMPUTE_HORIZON_DAYS, maxRows: Infinity });
    assert(initRes.replenishedBuckets === 1 && initRes.insertedRows >= 21 * 8 * 4 - 8, `Initial replenishment must seed 21 days (got ${JSON.stringify(initRes)})`);
    assert(incDb.stats.batchCalls - initBatchesBefore >= 2 && incDb.stats.directCalls === initDirectBefore && incDb.stats.maxParamsPerStmt <= 100, `Initial 21-day replenishment must use chunked db.batch() calls and 0 direct calls with <= 100 params/stmt (got batches=${incDb.stats.batchCalls - initBatchesBefore}, direct=${incDb.stats.directCalls - initDirectBefore}, maxParams=${incDb.stats.maxParamsPerStmt})`);

    // 7 days later (2027-01-01): schedule_through_utc is 2027-01-14 -> startDayOffset = 14 -> 7 uncovered days (8 core * 4 + fasting + Nafilah + per-deed slots) with 0 duplicates and bulk json_each batches <= D1_REPLENISH_BATCH_STMTS
    const rolloverNow = new Date("2027-01-01T02:15:00Z");
    const expectedOffset = computeIncrementalStartDayOffset(incDb.buckets.get(baghdadBucketId).schedule_through_utc, rolloverNow, baghdadIn.timezone);
    assert(expectedOffset === 14, `Expected incremental startDayOffset=14 after 7-day rollover, got ${expectedOffset}`);
    const rolloverBatchesBefore = incDb.stats.batchCalls;
    const rolloverDirectBefore = incDb.stats.directCalls;
    const rolloverStmtsBefore = incDb.stats.totalStatements;
    const sizeBeforeRollover = incDb.schedules.size;
    const rolloverRes = await incFix.runReplenish({ now: rolloverNow });
    const netInserted = (incDb.schedules.size - sizeBeforeRollover) + rolloverRes.prunedRows;
    const expectedRolloverStmts = Math.ceil(rolloverRes.insertedRows / D1_BULK_INSERT_MAX_ROWS) + 1;
    const expectedRolloverBatches = 1 + Math.ceil(expectedRolloverStmts / D1_REPLENISH_BATCH_STMTS);
    const rolloverTotalStmts = incDb.stats.totalStatements - rolloverStmtsBefore;
    assert(rolloverRes.replenishedBuckets === 1 && rolloverRes.insertedRows >= 7 * 8 * 4 && netInserted === rolloverRes.insertedRows, `7-day rollover must insert 7 uncovered days of core + per-deed rows with 0 duplicates (got ${JSON.stringify(rolloverRes)}, netInserted=${netInserted})`);
    assert(incDb.stats.batchCalls - rolloverBatchesBefore === expectedRolloverBatches && incDb.stats.directCalls === rolloverDirectBefore && incDb.stats.lastBatchSize <= D1_REPLENISH_BATCH_STMTS && rolloverTotalStmts < 15, `7-day rollover must commit in ${expectedRolloverBatches} bulk db.batch() calls (<15 total D1 queries) and 0 direct calls, got batches=${incDb.stats.batchCalls - rolloverBatchesBefore}, direct=${incDb.stats.directCalls - rolloverDirectBefore}, lastBatchSize=${incDb.stats.lastBatchSize}, totalStmts=${rolloverTotalStmts}`);

    // 5b. Stalest-first ordering (>200 due buckets) + bulk json_each multi-bucket D1 batching (<= 24 stmts/batch, <= 100 params/stmt)
    {
      assert(REPLENISH_BUCKET_LIMIT === 200, `REPLENISH_BUCKET_LIMIT must be 200 (got ${REPLENISH_BUCKET_LIMIT})`);
      assert(D1_BULK_INSERT_MAX_ROWS === 200 && D1_BULK_INSERT_MAX_BYTES === 64 * 1024 && MAX_D1_QUERIES_PER_INVOCATION < 50, `Bulk D1 constants must enforce 200 rows / 64KB chunks and <50 query budget (rows=${D1_BULK_INSERT_MAX_ROWS}, bytes=${D1_BULK_INSERT_MAX_BYTES}, maxQueries=${MAX_D1_QUERIES_PER_INVOCATION})`);
      assert(D1_REPLENISH_BATCH_STMTS > 0 && D1_REPLENISH_BATCH_STMTS <= 24, `D1_REPLENISH_BATCH_STMTS must be <= 24 (got ${D1_REPLENISH_BATCH_STMTS})`);
      assert(REPLENISH_MAX_BUCKET_DAYS_PER_RUN === 18 && REPLENISH_MAX_ROWS_PER_RUN === 1000, `Deterministic replenishment caps must be 18 bucket-days / 1000 rows for <10ms CPU (bucketDays=${REPLENISH_MAX_BUCKET_DAYS_PER_RUN}, rows=${REPLENISH_MAX_ROWS_PER_RUN})`);
      const scaleNow = new Date("2027-01-01T02:15:00Z");
      const scaleSec = Math.floor(scaleNow.getTime() / 1000);
      // Seed 210 due buckets: first 10 have fresher schedule_through_utc (2027-01-14),
      // next 200 have older dates (2027-01-05..2027-01-13) or null -> those 200 stalest MUST replenish first.
      const scaleFix = await createSyntheticBucketsFixture({
        count: 210,
        nowSec: scaleSec,
        scheduleThrough: i => (i < 10 ? "2027-01-14" : (i === 209 ? null : "2027-01-13"))
      });
      const { db: scaleDb } = scaleFix;
      const scaleRes = await scaleFix.runReplenish({ now: scaleNow, maxBucketDays: Infinity, maxRows: Infinity, maxD1Queries: Infinity });
      assert(scaleRes.replenishedBuckets === 200 && scaleRes.stoppedEarly === false && scaleDb.stats.directCalls === 0 && scaleDb.stats.maxParamsPerStmt <= 100, `200-bucket replenishment must use 0 direct calls and <= 100 params/stmt (got res=${JSON.stringify(scaleRes)}, batches=${scaleDb.stats.batchCalls}, direct=${scaleDb.stats.directCalls}, maxParams=${scaleDb.stats.maxParamsPerStmt})`);
      // Verify the 10 fresher buckets were skipped in favor of the 200 stalest (including the null bucket)
      const nullBucketUpdated = scaleDb.buckets.get((209).toString(16).padStart(16, "0"))?.schedule_through_utc;
      const fresherStillOld = Array.from({ length: 10 }, (_, idx) => scaleDb.buckets.get(idx.toString(16).padStart(16, "0"))?.schedule_through_utc)
        .every(v => v === "2027-01-14");
      assert(nullBucketUpdated && nullBucketUpdated >= "2027-01-21" && fresherStillOld, `Due-bucket replenishment must prioritize stalest/null schedule_through_utc first (nullBucket=${nullBucketUpdated}, fresherStillOld=${fresherStillOld})`);
      // Verify every write batch respects D1_REPLENISH_BATCH_STMTS and any bulk UPDATE push_buckets only appears as the trailing statement of a batch
      const { writeBatches, bucketUpdatesCount, atomicBucketsOk } = inspectReplenishWriteBatches(scaleDb);
      assert(atomicBucketsOk && bucketUpdatesCount >= 1 && bucketUpdatesCount < 200 && writeBatches.length < 200, `Every replenishment write batch must be <= ${D1_REPLENISH_BATCH_STMTS} stmts with coalesced INSERT chunks and trailing bulk UPDATE push_buckets (batches=${writeBatches.length}, updates=${bucketUpdatesCount})`);
      assert(typeof buildBudgetedBucketScheduleStatements === "function", "buildBudgetedBucketScheduleStatements must be exported from worker/core.js");

      // 5b-ii. O(R) trimRowsToCivilDayBudget incremental chunking, per-day rollback (row & byte limits), and single-pass chunk reuse
      {
        const serializeTestScheduleRow = r => JSON.stringify([
          r.bucket_id,
          r.topic,
          r.station_id,
          r.station_name,
          r.is_pre_alert,
          r.pre_alert_minutes,
          r.formatted_time,
          r.tag,
          r.fire_at_utc,
          typeof r.fasting_type === "string" ? r.fasting_type : ""
        ]);
        const makeCaptureDb = () => ({
          prepare(sql) {
            return {
              bind(...params) {
                return { sql, params };
              }
            };
          }
        });
        const captureDb = makeCaptureDb();
        const makeTrackedRow = (dayIdx, rowIdx, { name = "الفجر", bucketId = "0123456789abcdef" } = {}) => {
          const day = String(dayIdx + 1).padStart(2, "0");
          const row = {
            bucket_id: bucketId,
            topic: `amli_${bucketId}_subh`,
            station_id: "subh",
            is_pre_alert: 0,
            pre_alert_minutes: 0,
            formatted_time: "05:00 ص",
            tag: `2027-01-${day}|subh|r${rowIdx}`,
            fire_at_utc: 1798761600 + dayIdx * 86400 + rowIdx,
            fasting_type: "",
            _reads: 0
          };
          Object.defineProperty(row, "station_name", {
            enumerable: true,
            get() {
              row._reads++;
              return name;
            }
          });
          return row;
        };

        // (i) Row-limit rollback: 5 days x 60 rows = 300 rows. With insertLimit=1 (max 200 rows),
        // 3 days (180 rows) fit in 1 chunk; day 4 (240 rows -> 2 chunks) rolls back completely.
        const rowLimitRows = [];
        for (let d = 0; d < 5; d++) {
          for (let r = 0; r < 60; r++) rowLimitRows.push(makeTrackedRow(d, r));
        }
        const trimmedByRows = trimRowsToCivilDayBudget(rowLimitRows, 1);
        const refRowChunks = chunkJsonArrayRows(trimmedByRows.rows, serializeTestScheduleRow);
        assert(trimmedByRows.trimmed === true && trimmedByRows.committedDays === 3 && trimmedByRows.rows.length === 180 && trimmedByRows.scheduleThroughUtc === "2027-01-03" && trimmedByRows.jsonChunks.length === 1 && JSON.stringify(trimmedByRows.jsonChunks) === JSON.stringify(refRowChunks), `trimRowsToCivilDayBudget row-limit rollback must stop at day 3 with byte-identical jsonChunks (days=${trimmedByRows.committedDays}, rows=${trimmedByRows.rows.length}, chunks=${trimmedByRows.jsonChunks.length})`);

        // (ii) Byte-limit rollback: 4 days x 10 rows with ~2KB station_name each (~20KB/day).
        // With insertLimit=1 (64KB cap), 3 days (~60KB) fit; day 4 (~80KB -> 2 chunks) rolls back cleanly.
        const bigName = "أ".repeat(1000); // 2000 UTF-8 bytes
        const byteLimitRows = [];
        for (let d = 0; d < 4; d++) {
          for (let r = 0; r < 10; r++) byteLimitRows.push(makeTrackedRow(d, r, { name: bigName }));
        }
        const trimmedByBytes = trimRowsToCivilDayBudget(byteLimitRows, 1);
        const refByteChunks = chunkJsonArrayRows(trimmedByBytes.rows, serializeTestScheduleRow);
        assert(trimmedByBytes.trimmed === true && trimmedByBytes.committedDays === 3 && trimmedByBytes.rows.length === 30 && trimmedByBytes.scheduleThroughUtc === "2027-01-03" && trimmedByBytes.jsonChunks.length === 1 && Buffer.byteLength(trimmedByBytes.jsonChunks[0], "utf8") <= D1_BULK_INSERT_MAX_BYTES && JSON.stringify(trimmedByBytes.jsonChunks) === JSON.stringify(refByteChunks), `trimRowsToCivilDayBudget byte-limit rollback must respect 64KB cap and match chunkJsonArrayRows (days=${trimmedByBytes.committedDays}, rows=${trimmedByBytes.rows.length}, bytes=${Buffer.byteLength(trimmedByBytes.jsonChunks[0] || "", "utf8")})`);

        // (iii) Single-pass verification in buildBudgetedBucketScheduleStatements (both trimmed & untrimmed)
        const singlePassTrimRows = [];
        for (let d = 0; d < 5; d++) {
          for (let r = 0; r < 60; r++) singlePassTrimRows.push(makeTrackedRow(d, r));
        }
        const budgetedTrimmed = buildBudgetedBucketScheduleStatements(captureDb, "0123456789abcdef", singlePassTrimRows, "2027-01-05", 2, 1000);
        const maxTrimReads = Math.max(...singlePassTrimRows.map(r => r._reads));
        const keptAllOnce = singlePassTrimRows.slice(0, 180).every(r => r._reads === 1);
        assert(budgetedTrimmed.trimmed === true && budgetedTrimmed.stmts.length === 2 && budgetedTrimmed.committedDays === 3 && budgetedTrimmed.scheduleThroughUtc === "2027-01-03" && maxTrimReads === 1 && keptAllOnce, `buildBudgetedBucketScheduleStatements (trimmed) must serialize each row at most once (maxReads=${maxTrimReads}, keptAllOnce=${keptAllOnce}, stmts=${budgetedTrimmed.stmts.length})`);

        const singlePassFullRows = [];
        for (let d = 0; d < 5; d++) {
          for (let r = 0; r < 60; r++) singlePassFullRows.push(makeTrackedRow(d, r));
        }
        const budgetedFull = buildBudgetedBucketScheduleStatements(captureDb, "0123456789abcdef", singlePassFullRows, "2027-01-05", Infinity, 1000);
        const fullAllOnce = singlePassFullRows.every(r => r._reads === 1);
        const refFullChunks = chunkJsonArrayRows(singlePassFullRows, serializeTestScheduleRow);
        const actualFullChunks = budgetedFull.stmts.slice(0, -1).map(s => s.params[0]);
        assert(budgetedFull.trimmed === false && budgetedFull.committedDays === null && budgetedFull.scheduleThroughUtc === "2027-01-05" && budgetedFull.rows === singlePassFullRows && fullAllOnce && JSON.stringify(actualFullChunks) === JSON.stringify(refFullChunks), `buildBudgetedBucketScheduleStatements (Infinity/untrimmed) must run in a single pass and match chunkJsonArrayRows (fullAllOnce=${fullAllOnce}, trimmed=${budgetedFull.trimmed})`);

        // (iv) Edge cases: empty rows, availableStmts < 2, and oversized single row on an empty open chunk
        const emptyOk = buildBudgetedBucketScheduleStatements(captureDb, "0123456789abcdef", [], "2027-01-10", 1, 1000);
        const emptyZero = buildBudgetedBucketScheduleStatements(captureDb, "0123456789abcdef", [], "2027-01-10", 0, 1000);
        const nonEmptyTooTight = buildBudgetedBucketScheduleStatements(captureDb, "0123456789abcdef", [makeTrackedRow(0, 0)], "2027-01-01", 1, 1000);
        const oversizedRow = makeTrackedRow(0, 0, { name: "x".repeat(D1_BULK_INSERT_MAX_BYTES + 128) });
        const oversizedTrim = trimRowsToCivilDayBudget([oversizedRow], 1);
        assert(emptyOk.trimmed === false && emptyOk.stmts.length === 1 && emptyOk.scheduleThroughUtc === "2027-01-10" && emptyOk.committedDays === null && emptyZero.trimmed === true && emptyZero.stmts.length === 0 && nonEmptyTooTight.trimmed === true && nonEmptyTooTight.stmts.length === 0 && nonEmptyTooTight.committedDays === 0 && oversizedTrim.trimmed === false && oversizedTrim.rows.length === 1 && oversizedTrim.jsonChunks.length === 1, `Schedule trimming edge cases failed (emptyOk=${emptyOk.stmts.length}/${emptyOk.trimmed}, emptyZero=${emptyZero.stmts.length}, tooTight=${nonEmptyTooTight.stmts.length}, oversized=${oversizedTrim.jsonChunks.length})`);

        // (v) Zero-allocation utf8ByteLength parity against TextEncoder (ASCII, Arabic, BMP 3-byte, surrogate pairs, lone surrogates)
        const te = new TextEncoder();
        const utf8Samples = [
          "",
          "amli_0123456789abcdef_subh",
          "صلاة الفجر — إعمالي ٠٥:١٢ ص",
          "دعاء العهد — 🌙🕌✨ — 日本語",
          "\uD800", // lone high surrogate
          "\uDC00", // lone low surrogate
          "\uD800abc\uDC00\uD83D\uDE00", // mixed lone + valid surrogate pair
          JSON.stringify({ id: 304, t: "دعاء الفرج 🤲", u: "https://amli.app/?a=1" })
        ];
        for (const sample of utf8Samples) {
          const expectedBytes = te.encode(sample).length;
          const actualBytes = utf8ByteLength(sample);
          assert(actualBytes === expectedBytes, `utf8ByteLength must match TextEncoder exactly (got ${actualBytes}, expected ${expectedBytes} for ${JSON.stringify(sample)})`);
        }

        // (vi) Out-of-order day keys in trimRowsToCivilDayBudget trigger Map fallback and remain byte-identical with <=1 read/row
        const oooRows = [];
        for (let r = 0; r < 40; r++) oooRows.push(makeTrackedRow(0, r));
        for (let r = 0; r < 40; r++) oooRows.push(makeTrackedRow(1, r));
        for (let r = 40; r < 60; r++) oooRows.push(makeTrackedRow(0, r)); // out-of-order day 0
        for (let r = 0; r < 40; r++) oooRows.push(makeTrackedRow(2, r));
        for (let r = 40; r < 60; r++) oooRows.push(makeTrackedRow(1, r)); // out-of-order day 1
        for (let r = 0; r < 60; r++) oooRows.push(makeTrackedRow(3, r)); // day 3 exceeds 200-row cap
        const oooTrim = trimRowsToCivilDayBudget(oooRows, 1);
        const oooRefChunks = chunkJsonArrayRows(oooTrim.rows, serializeTestScheduleRow);
        const oooMaxReads = Math.max(...oooRows.map(r => r._reads));
        assert(
          oooTrim.trimmed === true &&
          oooTrim.committedDays === 3 &&
          oooTrim.rows.length === 160 &&
          oooTrim.scheduleThroughUtc === "2027-01-03" &&
          oooMaxReads <= 2 && // 1 in trimRowsToCivilDayBudget + 1 in chunkJsonArrayRows ref
          JSON.stringify(oooTrim.jsonChunks) === JSON.stringify(oooRefChunks),
          `Out-of-order trimRowsToCivilDayBudget must regroup via Map and match chunkJsonArrayRows (days=${oooTrim.committedDays}, rows=${oooTrim.rows.length}, through=${oooTrim.scheduleThroughUtc})`
        );

        // (vi-b) Multi-chunk 64 KB fallback splitting from materialized tuples with <= 1 read per row
        {
          const medName = "أ".repeat(750); // 1500 UTF-8 bytes/row -> ~45 KB/day (30 rows/day), 3 days = 90 rows (< 200) & ~135 KB -> 3 chunks
          const multiByteRows = [];
          for (let d = 0; d < 3; d++) {
            for (let r = 0; r < 30; r++) multiByteRows.push(makeTrackedRow(d, r, { name: medName }));
          }
          const multiTrim = trimRowsToCivilDayBudget(multiByteRows, Infinity);
          const multiMaxReadsBeforeRef = Math.max(...multiByteRows.map(r => r._reads));
          const multiRefChunks = chunkJsonArrayRows(multiTrim.rows, serializeTestScheduleRow);
          const multiAllWithinCap = multiTrim.jsonChunks.every(c => Buffer.byteLength(c, "utf8") <= D1_BULK_INSERT_MAX_BYTES);
          assert(
            multiTrim.trimmed === false &&
            multiTrim.committedDays === 3 &&
            multiTrim.rows.length === 90 &&
            multiTrim.jsonChunks.length >= 3 &&
            multiAllWithinCap &&
            multiMaxReadsBeforeRef <= 1 &&
            JSON.stringify(multiTrim.jsonChunks) === JSON.stringify(multiRefChunks),
            `Multi-chunk 64KB fallback splitting must materialize each row at most once and match chunkJsonArrayRows (chunks=${multiTrim.jsonChunks.length}, maxReads=${multiMaxReadsBeforeRef}, withinCap=${multiAllWithinCap})`
          );

          // Budgeted multi-chunk 64KB rollback (limit=2 -> day 3 rolls back cleanly with <= 1 read/row)
          const multiBudgetRows = [];
          for (let d = 0; d < 3; d++) {
            for (let r = 0; r < 30; r++) multiBudgetRows.push(makeTrackedRow(d, r, { name: medName }));
          }
          const multiBudgetTrim = trimRowsToCivilDayBudget(multiBudgetRows, 2);
          const multiBudgetMaxReads = Math.max(...multiBudgetRows.map(r => r._reads));
          const multiBudgetRef = chunkJsonArrayRows(multiBudgetTrim.rows, serializeTestScheduleRow);
          assert(
            multiBudgetTrim.trimmed === true &&
            multiBudgetTrim.committedDays === 2 &&
            multiBudgetTrim.rows.length === 60 &&
            multiBudgetTrim.jsonChunks.length === 2 &&
            multiBudgetMaxReads <= 1 &&
            JSON.stringify(multiBudgetTrim.jsonChunks) === JSON.stringify(multiBudgetRef),
            `Budgeted multi-chunk 64KB rollback must keep 2 days with <= 1 read/row (days=${multiBudgetTrim.committedDays}, chunks=${multiBudgetTrim.jsonChunks.length}, maxReads=${multiBudgetMaxReads})`
          );
        }

        // (vii) TIMED_DEEDS_CATALOG carries frozen _alertTarget matching resolveTimedDeedAlertTarget
        //       and precomputeBucketSchedules skips formatLocalTimeArabic for discarded past stations on dayOffset = -1
        assert(TIMED_DEEDS_CATALOG.length > 0 && TIMED_DEEDS_CATALOG.every(item => { const expected = resolveTimedDeedAlertTarget(item); return (item._alertTarget && Object.isFrozen(item._alertTarget) && item._alertTarget.topicStationId === expected.topicStationId && item._alertTarget.slotPrefix === expected.slotPrefix); }), "Every TIMED_DEEDS_CATALOG entry must carry a frozen _alertTarget matching resolveTimedDeedAlertTarget");

        let formatClockCalls = 0;
        const origFormatArabicClockTime = TzDate.formatArabicClockTime;
        withPatched(TzDate, {
          formatArabicClockTime: (...args) => {
            formatClockCalls++;
            return origFormatArabicClockTime(...args);
          }
        }, () => {
          // 23:55 Baghdad time (20:55 UTC): every station on dayOffset = -1 is >24h in the past (< minFireSec)
          const lateNightStart = new Date("2026-12-25T20:55:00Z");
          const latePre = precomputeBaghdad({ startDate: lateNightStart, horizonDays: 1, preOffsets: [10] });
          const uniqueNonPreRows = latePre.rows.filter(r => r.is_pre_alert === 0).length;
          assert(formatClockCalls <= uniqueNonPreRows, `precomputeBucketSchedules must defer formatLocalTimeArabic for discarded past stations and compute at most once per station (calls=${formatClockCalls}, emittedStations=${uniqueNonPreRows})`);
        });
      }
    }

    // 5c. Deterministic bucket-day and row caps per run (no performance.now() dependency)
    {
      const budgetNow = new Date("2027-01-01T02:15:00Z");
      const budgetSec = Math.floor(budgetNow.getTime() / 1000);
      const seedBudgetFix = count => createSyntheticBucketsFixture({
        count,
        baseId: 0x1000,
        labelPrefix: "BudgetCity",
        nowSec: budgetSec,
        preOffsetsJson: "[10]",
        scheduleThrough: (i, len) => (i === len - 1 ? null : `2027-01-${String(10 + i).padStart(2, "0")}`)
      });

      // Stops deterministically at exact 30 bucket-days (21 on stalest + 9 capped on 2nd bucket <= 30 cap)
      const fixMulti = await seedBudgetFix(5);
      const { db: dbMulti } = fixMulti;
      const resMulti = await fixMulti.runReplenish({ now: budgetNow, maxBucketDays: 30, maxRows: Infinity });
      const stalestBid = (0x1000 + 4).toString(16).padStart(16, "0");
      const stalestThrough = dbMulti.buckets.get(stalestBid)?.schedule_through_utc;
      const { writeBatches: multiWriteBatches, bucketUpdatesCount: multiUpdatesCount, atomicBucketsOk: multiBatchesAtomic } = inspectReplenishWriteBatches(dbMulti);
      const multiAtomicOk = multiWriteBatches.length > 0 && multiUpdatesCount === 1 && multiBatchesAtomic;
      assert(resMulti.replenishedBuckets === 2 && resMulti.stoppedEarly === true && resMulti.computedBucketDays === 30 && stalestThrough && stalestThrough >= "2027-01-21" && multiAtomicOk, `Deterministic bucket-day cap must never exceed cap (30) while committing coalesced buckets atomically (res=${JSON.stringify(resMulti)}, stalestThrough=${stalestThrough}, updates=${multiUpdatesCount})`);

      // Always processes and commits at least one due bucket even when maxRows=1
      const fixZero = await seedBudgetFix(3);
      const resZero = await fixZero.runReplenish({ now: budgetNow, maxBucketDays: Infinity, maxRows: 1 });
      const zeroStalestThrough = fixZero.db.buckets.get((0x1000 + 2).toString(16).padStart(16, "0"))?.schedule_through_utc;
      assert(resZero.replenishedBuckets === 1 && resZero.stoppedEarly === true && zeroStalestThrough && zeroStalestThrough >= "2027-01-21", `Deterministic row cap must always commit at least 1 stalest bucket (res=${JSON.stringify(resZero)})`);

      // Single due bucket within bucket-day cap finishes all due work with stoppedEarly === false, while capped horizon sets stoppedEarly === true
      const fixSingle = await seedBudgetFix(1);
      const resSingle = await fixSingle.runReplenish({ now: budgetNow, maxBucketDays: PRECOMPUTE_HORIZON_DAYS, maxRows: 1 });
      assert(resSingle.replenishedBuckets === 1 && resSingle.stoppedEarly === false, `Completing the sole due bucket must report stoppedEarly=false (res=${JSON.stringify(resSingle)})`);
      const fixSingleCapped = await seedBudgetFix(1);
      const resSingleCapped = await fixSingleCapped.runReplenish({ now: budgetNow, maxBucketDays: 5, maxRows: Infinity });
      assert(resSingleCapped.replenishedBuckets === 1 && resSingleCapped.computedBucketDays === 5 && resSingleCapped.stoppedEarly === true, `Partial horizon cap on sole due bucket must cap at 5 days and report stoppedEarly=true (res=${JSON.stringify(resSingleCapped)})`);
    }

    // Timezone boundary parity: incremental replenishment matches full 21-day recomputation with 0 dropped subh/shuruq
    for (const [tz, lat, lng] of [
      ["America/Los_Angeles", 34.05, -118.24],
      ["UTC", 51.51, -0.13],
      ["Asia/Baghdad", 33.32, 44.37],
      ["Asia/Tokyo", 35.68, 139.65],
      ["Pacific/Kiritimati", 1.87, -157.4]
    ]) {
      const full1 = precomputeBucketSchedules({
        bucketId: "00000000000000aa",
        lat,
        lng,
        timezone: tz,
        calcSettings: { method: "Jafari" },
        preOffsets: [5],
        startDate: seedNow,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      });
      const deltaOffset = computeIncrementalStartDayOffset(full1.scheduleThroughUtc, rolloverNow, tz);
      const incRows = precomputeBucketSchedules({
        bucketId: "00000000000000aa",
        lat,
        lng,
        timezone: tz,
        calcSettings: { method: "Jafari" },
        preOffsets: [5],
        startDate: rolloverNow,
        startDayOffset: deltaOffset,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      }).rows;
      const fullRollover = precomputeBucketSchedules({
        bucketId: "00000000000000aa",
        lat,
        lng,
        timezone: tz,
        calcSettings: { method: "Jafari" },
        preOffsets: [5],
        startDate: rolloverNow,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      }).rows;
      const combinedTags = new Set([...full1.rows.map(r => r.tag), ...incRows.map(r => r.tag)]);
      const missingTags = fullRollover.filter(r => !combinedTags.has(r.tag)).map(r => r.tag);
      assert(missingTags.length === 0, `Incremental replenishment in ${tz} dropped rows vs full 21-day recompute: ${missingTags.slice(0, 5).join(", ")}`);
    }
  }
  assert(DAILY_REPLENISH_CRON === "15 2,6,10,14,18,22 * * *", `DAILY_REPLENISH_CRON must match wrangler.jsonc (got ${DAILY_REPLENISH_CRON})`);
  const wranglerConfig = JSON.parse(readText("wrangler.jsonc"));
  assert(
    Array.isArray(wranglerConfig?.triggers?.crons) &&
    wranglerConfig.triggers.crons.length === 2 &&
    wranglerConfig.triggers.crons.includes("* * * * *") &&
    wranglerConfig.triggers.crons.includes(DAILY_REPLENISH_CRON) &&
    Array.isArray(wranglerConfig?.assets?.run_worker_first) &&
    wranglerConfig.assets.run_worker_first.length === 1 &&
    wranglerConfig.assets.run_worker_first[0] === "/api/push/*",
    `wrangler.jsonc must preserve run_worker_first=["/api/push/*"] and 2 cron triggers including ${DAILY_REPLENISH_CRON}`
  );
  const workerExportKeys = Object.keys(workerEntryModule);
  assert(workerExportKeys.length === 1 && workerExportKeys[0] === "default" && workerEntryModule.default && typeof workerEntryModule.default.fetch === "function", `worker/index.js must export default workerHandler as its sole export (found: ${workerExportKeys.join(", ")})`);

  // 6. Worker HTTP API graceful degradation when unconfigured
  const unconfRes = await workerHandler.fetch(makePushRequest("/api/push/config"), {});
  const unconfJson = await unconfRes.json();
  assert(unconfRes.status === 200 && unconfJson.configured === false && unconfJson.vapidPublicKey === null, "Unconfigured /api/push/config must degrade gracefully");
  assert(unconfRes.headers.get("cache-control") === "public, max-age=300", `Unconfigured /api/push/config must send public max-age=300 cache-control (got ${unconfRes.headers.get("cache-control")})`);

  const unconfSubRes = await workerHandler.fetch(makePushRequest("/api/push/subscribe", "{}"), {});
  assert(unconfSubRes.status === 503, "Unconfigured /api/push/subscribe must return 503 cleanly");
  assert(unconfSubRes.headers.get("cache-control") === "no-store", `POST /api/push/subscribe 503 must keep cache-control: no-store (got ${unconfSubRes.headers.get("cache-control")})`);

  // 6b. Cloudflare Workers (workerd) strictness: detached fetch must never throw Illegal invocation,
  // end-to-end POST /api/push/subscribe & /api/push/unsubscribe, double-escaped PEM, and 500 JSON guard.
  assert(typeof window === "undefined" && typeof document === "undefined" && typeof localStorage === "undefined", "Worker execution path must run cleanly with window/document/localStorage absent");
  resetFcmTokenCache();
  const workerdFix = await createWorkerD1Fixture();
  const { db: workerdDb, env: workerdEnv } = workerdFix;
  const createWorkerPushBridge = (env, { fcmFetch, onSubscribeResponse } = {}) => {
    let passFetches = 0;
    const baseFcmFetch = typeof fcmFetch === "function"
      ? (url, opts) => { passFetches++; return fcmFetch(url, opts); }
      : createMockFcmFetch({
          strictThis: false,
          ...fcmFetch,
          onRequest: (url, opts) => { passFetches++; fcmFetch?.onRequest?.(url, opts); }
        });
    return async (url, init) => {
      const u = String(url);
      if (u === "/api/push/config") {
        return workerHandler.fetch(makePushRequest("/api/push/config", undefined, { origin: "https://amli.app" }), env);
      }
      if (u === "/api/push/subscribe") {
        passFetches = 0;
        const resp = await withMockFetch(baseFcmFetch, () =>
          workerHandler.fetch(makePushRequest("/api/push/subscribe", init.body, { origin: "https://amli.app", headers: init.headers }), env)
        );
        if (onSubscribeResponse) {
          const j = await resp.clone().json();
          onSubscribeResponse(resp, j, passFetches);
        }
        return resp;
      }
      if (u === "/api/push/unsubscribe") {
        passFetches = 0;
        return withMockFetch(baseFcmFetch, () =>
          workerHandler.fetch(makePushRequest("/api/push/unsubscribe", init.body, { origin: "https://amli.app", headers: init.headers }), env)
        );
      }
      return new Response("Not Found", { status: 404 });
    };
  };

  const workerdFcm = createMockFcmFetch({ fisToken: "fis-auth-workerd", fcmToken: "fcm-token-workerd-001", accessToken: "ya29.workerd-token" });
  const { addedTopics: workerdAddedTopics, removedTopics: workerdRemovedTopics } = workerdFcm;
  await workerdFix.withFcmFetch(workerdFcm, async () => {
      const confRes = await workerHandler.fetch(
        makePushRequest("/api/push/config"),
        workerdEnv
      );
      const confJson = await confRes.json();
      assert(confRes.status === 200 && confJson.configured === true && confJson.vapidPublicKey === workerdEnv.VAPID_PUBLIC_KEY && confRes.headers.get("cache-control") === "public, max-age=3600, stale-while-revalidate=86400", `Configured /api/push/config must return public cache-control header (got status=${confRes.status}, cc=${confRes.headers.get("cache-control")})`);

      const subRes = await workerdFix.postSubscribe({ coords: { lat: 32.0, lng: 44.3 }, calcSettings: undefined, subscription: workerdFix.makeSub("dummy-check") });
      const subJson = await subRes.json();
      assert(subRes.status === 200 && subRes.headers.get("cache-control") === "no-store" && subJson.ok === true && subJson.fcmToken === "fcm-token-workerd-001" && Array.isArray(subJson.topics) && subJson.topics.length === 7 && subJson.topics.includes(`amli_${subJson.bucketId}_imsak`) && subJson.topics.includes(`amli_${subJson.bucketId}_iftar`) && subJson.topics.includes(`amli_${subJson.bucketId}_deeds`) && subJson.topics.includes(`amli_${subJson.bucketId}_hijri_occasion`) && subJson.precomputedRows >= 20 * 12 && workerdDb.buckets.size === 1 && workerdDb.schedules.size >= 20 * 12 && workerdAddedTopics.length === 7, `End-to-end workerd POST /api/push/subscribe failed: status=${subRes.status}, body=${JSON.stringify(subJson)}`);

      const unsubRes = await workerdFix.postUnsubscribe({ fcmToken: subJson.fcmToken, topics: subJson.topics, bucketId: subJson.bucketId, bucketProof: subJson.bucketProof });
      const unsubJson = await unsubRes.json();
      assert(unsubRes.status === 200 && unsubRes.headers.get("cache-control") === "no-store" && unsubJson.ok === true && workerdRemovedTopics.length === 7 && workerdDb.buckets.get(subJson.bucketId)?.subscriber_count === 0, `End-to-end workerd POST /api/push/unsubscribe failed: status=${unsubRes.status}, body=${JSON.stringify(unsubJson)}`);

      // Top-level & D1 error handling must return structured JSON 500 instead of throwing (Cloudflare 1101)
      await withPatched(console, { error: () => {} }, async () => {
        const brokenDbEnv = {
          ...workerdEnv,
          DB: {
            prepare() {
              throw new Error("D1_ERROR: no such table: push_buckets");
            }
          }
        };
        const dbErrRes = await postSubscribe({ coords: { lat: 32.0, lng: 44.3 }, calcSettings: undefined, fcmToken: "fcm-token-workerd-001" }, brokenDbEnv); const dbErrJson = await dbErrRes.json(); assert(dbErrRes.status === 500 && dbErrJson.ok === false && typeof dbErrJson.error === "string" && dbErrJson.error.includes("no such table"), `D1 failure must return structured JSON 500 instead of crashing (got ${dbErrRes.status}: ${JSON.stringify(dbErrJson)})`);  const topErrRes = await workerHandler.fetch( { get url() { throw new Error("Simulated unexpected fetch error"); } }, workerdEnv ); const topErrJson = await topErrRes.json(); assert(topErrRes.status === 500 && topErrJson.ok === false && topErrJson.error === "Simulated unexpected fetch error", `Top-level workerHandler.fetch catch must return JSON 500 (got ${topErrRes.status}: ${JSON.stringify(topErrJson)})`);  const wuErr = createWaitUntilCtx(); const schedErrRes = await workerHandler.scheduled({ cron: "* * * * *", scheduledTime: baseMinSec * 1000 }, brokenDbEnv, wuErr); await wuErr.flush(); assert(schedErrRes && schedErrRes.ok === false && String(schedErrRes.error).includes("no such table"), `workerHandler.scheduled must catch and report errors cleanly without rejecting (got ${JSON.stringify(schedErrRes)})`); });
    }
  );

  // 6c. Subscribe Wave 1 I/O overlap, ctx.waitUntil immediate-3d + tail deferral, 502 0-write guard, and concurrent upsert safety
  {
    const subEvents = [];
    const waitUntilFix = await createWorkerD1Fixture();
    const { db: waitUntilDb, env: waitUntilEnv } = waitUntilFix;
    const origPrepare = waitUntilDb.prepare.bind(waitUntilDb);
    waitUntilDb.prepare = function trackedPrepare(sql) {
      const stmt = origPrepare(sql);
      const origFirst = stmt.first.bind(stmt);
      stmt.first = async () => {
        subEvents.push("d1:select:start");
        await sleepReal(15);
        subEvents.push("d1:select:end");
        return origFirst();
      };
      return stmt;
    };
    const origBatch = waitUntilDb.batch.bind(waitUntilDb);
    waitUntilDb.batch = async stmts => {
      subEvents.push(`d1:batch:${stmts.length}`);
      return origBatch(stmts);
    };

    await waitUntilFix.withFcmFetch(
      {
        onFis: async () => {
          subEvents.push("fis:start");
          await sleepReal(15);
          subEvents.push("fis:end");
          return jsonResponse({ authToken: { token: "fis-overlap" } });
        },
        onFcmReg: async () => {
          subEvents.push("fcmreg:start");
          await sleepReal(5);
          subEvents.push("fcmreg:end");
          return jsonResponse({ token: "fcm-token-overlap" });
        },
        onOAuth: async () => {
          subEvents.push("oauth:start");
          await sleepReal(15);
          subEvents.push("oauth:end");
          return jsonResponse({ access_token: "ya29.overlap", expires_in: 3600 });
        },
        onBatchAdd: () => { subEvents.push("iid:add"); }
      },
      async () => {
      resetFcmTokenCache();
      let syncSnapshot = null;
      const mockCtx = createWaitUntilCtx({}, () => {
        if (!syncSnapshot) {
          syncSnapshot = {
            batchCalls: waitUntilDb.stats.batchCalls,
            lastBatchSize: waitUntilDb.stats.lastBatchSize,
            schedulesSize: waitUntilDb.schedules.size,
            throughs: Array.from(waitUntilDb.buckets.values()).map(b => b.schedule_through_utc)
          };
        }
      });
      const tailPromises = mockCtx.promises;
      const coldRes = await waitUntilFix.postSubscribe({
        coords: { lat: 33.32, lng: 44.37 },
        calcSettings: undefined,
        subscription: waitUntilFix.makeSub("overlap-check")
      }, mockCtx);
      const coldJson = await coldRes.json();
      const fisStartIdx = subEvents.indexOf("fis:start");
      const oauthStartIdx = subEvents.indexOf("oauth:start");
      const d1SelStartIdx = subEvents.indexOf("d1:select:start");
      const firstEndIdx = Math.min(subEvents.indexOf("fis:end"), subEvents.indexOf("oauth:end"), subEvents.indexOf("d1:select:end"));
      assert(coldRes.status === 200 && coldJson.ok === true && fisStartIdx >= 0 && oauthStartIdx >= 0 && d1SelStartIdx >= 0 && Math.max(fisStartIdx, oauthStartIdx, d1SelStartIdx) < firstEndIdx, `Cold subscribe Wave 1 must start FIS, OAuth2, and D1 SELECT concurrently (events=${JSON.stringify(subEvents)})`);
      const syncScheduleCount = syncSnapshot?.schedulesSize ?? 0;
      const syncThrough = syncSnapshot?.throughs?.[0] ?? null;
      assert(tailPromises.length === 1 && syncSnapshot?.batchCalls === 1 && syncSnapshot?.lastBatchSize <= 12 && syncScheduleCount >= 24 && syncScheduleCount <= 120 && coldJson.precomputedRows === syncScheduleCount, `Cold subscribe with ctx.waitUntil must commit immediate 3-day window in 1 small batch before HTTP 200 (snapshot=${JSON.stringify(syncSnapshot)}, precomputedRows=${coldJson.precomputedRows}, tails=${tailPromises.length})`);
      await Promise.all(tailPromises);
      const fullScheduleCount = waitUntilDb.schedules.size;
      const fullThrough = waitUntilDb.buckets.get(coldJson.bucketId)?.schedule_through_utc;
      const maxBatchStmts = Math.max(...waitUntilDb.stats.batchSqls.map(s => s.length));
      assert(waitUntilDb.stats.batchCalls >= 2 && maxBatchStmts <= D1_REPLENISH_BATCH_STMTS && fullScheduleCount >= 9 * 8 && fullThrough > syncThrough, `Deferred ctx.waitUntil tail must populate bounded horizon in chunked <=${D1_REPLENISH_BATCH_STMTS}-stmt batches (batches=${waitUntilDb.stats.batchCalls}, maxBatch=${maxBatchStmts}, sync=${syncScheduleCount}/${syncThrough}, full=${fullScheduleCount}/${fullThrough})`);

      // Warm existing-bucket subscribe must overlap IID topic sync with D1 SELECT and finish in 1 write batch
      subEvents.length = 0;
      const batchesBeforeWarm = waitUntilDb.stats.batchCalls;
      const warmRes = await postSubscribe({
        coords: { lat: 33.32, lng: 44.37 },
        calcSettings: undefined,
        fcmToken: "fcm-token-overlap-2",
        previousTopics: []
      }, waitUntilEnv, mockCtx);
      const warmJson = await warmRes.json();
      assert(warmRes.status === 200 && warmJson.ok === true && subEvents.indexOf("iid:add") < subEvents.indexOf("d1:select:end") && waitUntilDb.stats.batchCalls - batchesBeforeWarm === 1 && waitUntilDb.buckets.get(coldJson.bucketId)?.subscriber_count === 2, `Warm existing-bucket subscribe must overlap topic sync with D1 SELECT and commit in 1 batch (events=${JSON.stringify(subEvents)}, count=${waitUntilDb.buckets.get(coldJson.bucketId)?.subscriber_count})`);

      // Same subscriber re-subscribing without previousBucketId must NOT inflate subscriber_count
      const dupWarmRes = await postSubscribe({
        coords: { lat: 33.32, lng: 44.37 },
        calcSettings: undefined,
        fcmToken: "fcm-token-overlap-2",
        previousTopics: []
      }, waitUntilEnv, mockCtx);
      assert(dupWarmRes.status === 200 && waitUntilDb.buckets.get(coldJson.bucketId)?.subscriber_count === 2, `Duplicate subscribe from existing subscriber must keep subscriber_count=2 (got ${waitUntilDb.buckets.get(coldJson.bucketId)?.subscriber_count})`);

      // Concurrent cold subscribes from two distinct subscribers for the same new bucket must both succeed with subscriber_count=2
      const concFix = await createWorkerD1Fixture();
      const { db: concDb } = concFix;
      const [c1, c2] = await Promise.all([
        concFix.postSubscribe({ coords: { lat: 35.68, lng: 139.65 }, timezone: "Asia/Tokyo", calcSettings: undefined, fcmToken: "fcm-token-conc-1" }),
        concFix.postSubscribe({ coords: { lat: 35.68, lng: 139.65 }, timezone: "Asia/Tokyo", calcSettings: undefined, fcmToken: "fcm-token-conc-2" })
      ]);
      const cj1 = await c1.json();
      const cj2 = await c2.json();
      assert(c1.status === 200 && c2.status === 200 && cj1.bucketId === cj2.bucketId && concDb.buckets.get(cj1.bucketId)?.subscriber_count === 2, `Concurrent cold subscribes must both succeed with subscriber_count=2 (s1=${c1.status}, s2=${c2.status}, count=${concDb.buckets.get(cj1.bucketId)?.subscriber_count})`);

      // Failed FCM registration must return 502 and execute 0 D1 writes
      const failFix = await createWorkerD1Fixture();
      const { db: failDb } = failFix;
      await failFix.withFcmFetch(
        {
          accessToken: "ya29.fail",
          onFis: () => new Response("upstream error", { status: 500 })
        },
        async () => {
          const failRes = await failFix.postSubscribe({
            coords: { lat: 33.32, lng: 44.37 },
            calcSettings: undefined,
            subscription: failFix.makeSub("fail-check", { keys: { p256dh: "k1", auth: "a1" } })
          }, mockCtx);
          assert(failRes.status === 502 && failDb.stats.batchCalls === 0 && failDb.buckets.size === 0 && failDb.schedules.size === 0, `Failed FCM registration must return 502 and execute 0 D1 writes (status=${failRes.status}, batches=${failDb.stats.batchCalls}, buckets=${failDb.buckets.size})`);
        }
      );

      // Hoisted/parameterized daily bucket seeder reused across backfill & quiet-window tests
      const dailyStationIds = ["subh", "shuruq", "dhuhr", "asr", "maghrib", "isha", "layl"];
      const seedDailyBucket = (targetDb, refDate, { includeDeedSlot = true, includeNawafilSlot = true, stationIds = dailyStationIds, customRows = [], scheduleSchemaVersion = CURRENT_SCHEDULE_SCHEMA_VERSION } = {}) => {
        const refSec = Math.floor(refDate.getTime() / 1000);
        const throughIso = new Date((refSec + 20 * 86400) * 1000).toISOString().slice(0, 10);
        seedBucket(targetDb, {
          schedule_through_utc: throughIso,
          schedule_schema_version: scheduleSchemaVersion,
          created_at_utc: refSec - 86400,
          updated_at_utc: refSec - 86400,
          last_active_utc: refSec - 3600
        });
        stationIds.forEach((sid, idx) => {
          targetDb.insertSchedule(makeBaghdadRow({ id: 50000 + idx, station_id: sid, station_name: sid, tag: `2027-01-01-${sid}`, fire_at_utc: refSec + 86400 + idx * 60, status: "pending", claimed_at_utc: null, sent_at_utc: null, error_message: null })); });
        if (includeDeedSlot) {
          targetDb.insertSchedule(makeBaghdadRow({
            id: 50100,
            topic: `amli_${baghdadBucketId}_deeds`,
            station_id: "deeds_slot_29990000",
            station_name: JSON.stringify([{ id: 3, t: "التعقيبات المشتركة" }]),
            formatted_time: "05:40 ص",
            tag: "2027-01-01-deeds_slot_29990000",
            fire_at_utc: refSec + 86400,
            status: "pending",
            claimed_at_utc: null,
            sent_at_utc: null,
            error_message: null
          }));
        }
        if (includeNawafilSlot) {
          targetDb.insertSchedule(makeBaghdadRow({
            id: 50101,
            topic: `amli_${baghdadBucketId}_nawafil`,
            station_id: "nafila_fajr",
            station_name: "نافلة الفجر",
            formatted_time: "05:10 ص",
            tag: "2027-01-01-nafila_fajr",
            fire_at_utc: refSec + 86400,
            status: "pending",
            claimed_at_utc: null,
            sent_at_utc: null,
            error_message: null
          }));
        }
        for (const [rowId, row] of customRows) targetDb.insertSchedule({ ...row, id: rowId });
      };

      // Table-driven D1 version-upgrade & warm-skip matrix
      const backfillNowDate = new Date();
      const backfillNowSec = Math.floor(backfillNowDate.getTime() / 1000);
      const occBackfillPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true, extraStations: true, hijriOccasions: true, preAlertMinutes: 0 };
      const occBackfillDate = new Date("2026-12-25T09:00:00Z"); // 12 days before 27 Rajab (hijri_occ_7_27)
      const quietDate = new Date("2027-03-20T09:00:00Z"); // ~10 Shawwal -> ~1 Dhu al-Qi'dah 1448 (0 major occasions in next 21d)
      const backfillCases = [
        {
          date: backfillNowDate,
          useWaitUntilCtx: true,
          alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true, extraStations: true, preAlertMinutes: 0 },
          seedOpts: {
            scheduleSchemaVersion: 0,
            includeDeedSlot: false,
            stationIds: [],
            customRows: [[99999, makeBaghdadRow({
              id: 99999,
              station_id: "subh",
              formatted_time: "05:30 ص",
              tag: "2099-01-01-subh",
              fire_at_utc: backfillNowSec + 3600,
              status: "pending",
              claimed_at_utc: null,
              sent_at_utc: null,
              error_message: null
            })]]
          },
          check: (res, json, targetDb, stationIds) => assert(
            res.status === 200 && json.ok === true && json.precomputedRows > 0 &&
            Array.from(stationIds).some(id => id.startsWith("deeds_slot_")) &&
            targetDb.schedules.get(99999)?.tag === "2099-01-01-subh" &&
            targetDb.buckets.get(baghdadBucketId)?.schedule_schema_version === CURRENT_SCHEDULE_SCHEMA_VERSION,
            `Legacy version=0 bucket must upgrade immediately while preserving existing rows and stamping schema version (status=${res.status}, precomputedRows=${json.precomputedRows}, ver=${targetDb.buckets.get(baghdadBucketId)?.schedule_schema_version})`
          )
        },
        {
          date: occBackfillDate,
          alertPrefs: occBackfillPrefs,
          seedOpts: { scheduleSchemaVersion: 0 },
          check: (res, json, targetDb, stationIds) => assert(
            res.status === 200 && json.ok === true && json.precomputedRows > 0 && stationIds.has("hijri_occ_7_27") &&
            targetDb.buckets.get(baghdadBucketId)?.schedule_schema_version === CURRENT_SCHEDULE_SCHEMA_VERSION,
            `Legacy version=0 bucket must backfill upcoming Hijri occasions and stamp schema version (precomputedRows=${json.precomputedRows})`
          )
        },
        {
          date: quietDate,
          alertPrefs: occBackfillPrefs,
          seedOpts: { includeDeedSlot: true, scheduleSchemaVersion: CURRENT_SCHEDULE_SCHEMA_VERSION },
          check: (res, json) => assert(
            res.status === 200 && json.ok === true && json.precomputedRows === 0,
            `Up-to-date bucket at CURRENT_SCHEDULE_SCHEMA_VERSION must skip recompute on warm subscribe (precomputedRows=${json.precomputedRows})`
          )
        },
        {
          date: quietDate,
          alertPrefs: occBackfillPrefs,
          seedOpts: { includeDeedSlot: false, scheduleSchemaVersion: 0 },
          check: (res, json, targetDb) => assert(
            res.status === 200 && json.ok === true && json.precomputedRows > 0 &&
            getSchedules(targetDb).some(r => r.station_id.startsWith("deeds_slot_")) &&
            targetDb.buckets.get(baghdadBucketId)?.schedule_schema_version === CURRENT_SCHEDULE_SCHEMA_VERSION,
            `Legacy version=0 bucket in quiet window must upgrade and backfill per-deed slots (precomputedRows=${json.precomputedRows})`
          )
        }
      ];
      for (const bc of backfillCases) {
        const bcFix = await createWorkerD1Fixture();
        const { db: targetDb } = bcFix;
        seedDailyBucket(targetDb, bc.date, bc.seedOpts);
        const wu = createWaitUntilCtx();
        const res = await bcFix.postSubscribe({
          fcmToken: "existing-fcm-tok",
          previousBucketId: baghdadBucketId,
          previousTopics: [`amli_${baghdadBucketId}_subh`],
          alertPrefs: bc.alertPrefs
        }, bc.useWaitUntilCtx ? wu : { now: bc.date });
        const json = await res.json();
        await wu.flush();
        const stationIds = new Set(getSchedules(targetDb).map(r => r.station_id));
        bc.check(res, json, targetDb, stationIds);
      }

      // 6d. Fresh/rotated fcmToken subscribes ALL topics even with non-empty previousTopics;
      //     IID HTTP 200 results[0].error triggers isInvalidToken auto-re-register or 410; partial addTopics failure throws.
      {
        const iidCalls = [];
        let reRegCount = 0;
        let mockIidInfoTopics = [];
        const freshFix = await createWorkerD1Fixture();
        const basicAlertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true, extraStations: false, preAlertMinutes: 0 };
        const runIidSub = async (payloadOverrides) => {
          iidCalls.length = 0;
          const res = await freshFix.postSubscribe({ alertPrefs: basicAlertPrefs, ...payloadOverrides });
          const json = await res.json();
          return {
            res,
            json,
            adds: iidCalls.filter(c => c.op === "add"),
            removes: iidCalls.filter(c => c.op === "remove")
          };
        };
        await freshFix.withFcmFetch(
          {
            accessToken: "ya29.iid-test",
            onFis: () => { reRegCount++; return jsonResponse({ authToken: { token: `fis-${reRegCount}` } }); },
            onFcmReg: () => jsonResponse({ token: `fresh-fcm-tok-${reRegCount}` }),
            onIidInfo: () => {
              const topicsObj = {};
              for (const t of mockIidInfoTopics) topicsObj[t] = { addDate: "2026-12-01" };
              return jsonResponse({ rel: { topics: topicsObj } });
            },
            onBatchAdd: b => {
              iidCalls.push({ op: "add", to: b.to, token: b.registration_tokens[0] });
              if (b.registration_tokens[0] === "dead-fcm-token") return jsonResponse({ results: [{ error: "NOT_FOUND" }] });
            },
            onBatchRemove: b => { iidCalls.push({ op: "remove", to: b.to, token: b.registration_tokens[0] }); }
          },
          async () => {
        // 1) Fresh token with non-empty previousTopics MUST subscribe ALL topics and send 0 batchRemove calls
        const expectedTopics = resolveSubscribedTopics(baghdadBucketId, basicAlertPrefs).topics;
        const { res: freshRes, json: freshJson, adds: freshAdds, removes: freshRemoves } = await runIidSub({
          subscription: freshFix.makeSub("fresh-sub"),
          previousTopics: expectedTopics
        });
        assert(freshRes.status === 200 && freshJson.ok === true && freshAdds.length === expectedTopics.length && freshRemoves.length === 0, `Fresh fcmToken with matching previousTopics must subscribe ALL ${expectedTopics.length} topics with 0 removes (adds=${freshAdds.length}, removes=${freshRemoves.length})`);

        // 2) forceTopicSync: true with existing token re-subscribes ALL topics
        const { res: forceRes, adds: forceAdds } = await runIidSub({
          fcmToken: freshJson.fcmToken,
          previousBucketId: baghdadBucketId,
          previousTopics: expectedTopics,
          forceTopicSync: true
        });
        assert(forceRes.status === 200 && forceAdds.length === expectedTopics.length, `forceTopicSync:true must re-subscribe all ${expectedTopics.length} topics (got ${iidCalls.length})`);

        // 3) Dead fcmToken + HTTP 200 results:[{error:"NOT_FOUND"}] WITHOUT subscription -> HTTP 410 { ok:false, tokenInvalid:true }
        const { res: deadNoSubRes, json: deadNoSubJson } = await runIidSub({
          fcmToken: "dead-fcm-token",
          previousTopics: []
        });
        assert(deadNoSubRes.status === 410 && deadNoSubJson.ok === false && deadNoSubJson.tokenInvalid === true, `Dead fcmToken without subscription must return 410 tokenInvalid:true (status=${deadNoSubRes.status}, body=${JSON.stringify(deadNoSubJson)})`);

        // 4) Dead fcmToken + subscription -> auto-re-register new fcmToken and subscribe ALL topics
        const reRegBefore = reRegCount;
        const { res: deadWithSubRes, json: deadWithSubJson, adds: deadWithSubAdds } = await runIidSub({
          fcmToken: "dead-fcm-token",
          subscription: freshFix.makeSub("auto-rereg"),
          previousTopics: []
        });
        const newTokAdds = deadWithSubAdds.filter(c => c.token === deadWithSubJson.fcmToken);
        assert(deadWithSubRes.status === 200 && deadWithSubJson.ok === true && reRegCount === reRegBefore + 1 && deadWithSubJson.fcmToken !== "dead-fcm-token" && newTokAdds.length === expectedTopics.length, `Dead fcmToken with subscription must auto-re-register and subscribe all topics (status=${deadWithSubRes.status}, newTok=${deadWithSubJson.fcmToken}, adds=${newTokAdds.length})`);

        // 5) Structured IID per-token error parsing & partial topic sync outcomes (never silently dropped)
        for (const errCode of ["NOT_FOUND", "INVALID_ARGUMENT", "TOO_MANY_TOPICS"]) {
          let caughtErr = null;
          try {
            await mutateFcmTopicMembership({
              url: "https://iid.googleapis.com/iid/v1:batchAdd",
              topic: "amli_test_subh",
              fcmToken: "tok-iid",
              accessToken: "ya29.test",
              fetchImpl: async () => jsonResponse({ results: [{ error: errCode }] })
            });
          } catch (err) {
            caughtErr = err;
          }
          const expectInvalid = errCode === "NOT_FOUND" || errCode === "INVALID_ARGUMENT";
          assert(caughtErr && caughtErr.iidError === errCode && caughtErr.code === errCode && Boolean(caughtErr.isInvalidToken) === expectInvalid, `mutateFcmTopicMembership must throw typed error for ${errCode} (iidError=${caughtErr?.iidError}, isInvalidToken=${caughtErr?.isInvalidToken})`);
        }

        const partialOutcome = await updateFcmTopicSubscriptions({
          fcmToken: "partial-tok",
          addTopics: ["amli_test_subh", "amli_test_dhuhr"],
          removeTopics: ["amli_test_old"],
          accessToken: "ya29.test",
          fetchImpl: async (_url, opts) => {
            const b = JSON.parse(opts.body);
            if (b.to.endsWith("dhuhr")) return jsonResponse({ results: [{ error: "UNREGISTERED" }] });
            return jsonResponse({ results: [{}] });
          }
        });
        assert(partialOutcome.tokenInvalid === true && partialOutcome.addedTopics.length === 1 && partialOutcome.addedTopics[0] === "amli_test_subh" && partialOutcome.removedTopics.length === 1 && partialOutcome.removedTopics[0] === "amli_test_old" && partialOutcome.failedAdds.length === 1 && partialOutcome.failedAdds[0].topic === "amli_test_dhuhr" && partialOutcome.failedRemoves.length === 0, `updateFcmTopicSubscriptions must return structured per-topic outcome (got ${JSON.stringify(partialOutcome)})`);

        // 6) forceReregister:true forces fresh FCM registration even when fcmToken is supplied,
        //    and partial non-token topic failure returns HTTP 502 with exact appliedTopics
        const forceReRegBefore = reRegCount;
        const { res: forceReRegRes, json: forceReRegJson } = await runIidSub({
          fcmToken: freshJson.fcmToken,
          forceReregister: true,
          subscription: freshFix.makeSub("force-rereg"),
          previousTopics: expectedTopics
        });
        assert(forceReRegRes.status === 200 && forceReRegJson.ok === true && reRegCount === forceReRegBefore + 1 && forceReRegJson.fcmToken !== freshJson.fcmToken, `forceReregister:true must force registerWebPushForFcmToken (status=${forceReRegRes.status}, reReg=${reRegCount})`);

        await freshFix.withFcmFetch(
          {
            accessToken: "ya29.iid-test",
            onBatchAdd: b => jsonResponse(b.to.endsWith("_maghrib") ? { results: [{ error: "TOO_MANY_TOPICS" }] } : { results: [{}] })
          },
          async () => {
            const { res: partial502Res, json: partial502Json } = await runIidSub({
              fcmToken: forceReRegJson.fcmToken,
              previousTopics: [`amli_${baghdadBucketId}_subh`]
            });
            assert(partial502Res.status === 502 && partial502Json.ok === false && Array.isArray(partial502Json.appliedTopics) && partial502Json.appliedTopics.includes(`amli_${baghdadBucketId}_subh`) && partial502Json.appliedTopics.includes(`amli_${baghdadBucketId}_dhuhr`) && !partial502Json.appliedTopics.includes(`amli_${baghdadBucketId}_maghrib`), `Partial topic sync failure must return HTTP 502 with exact appliedTopics (status=${partial502Res.status}, body=${JSON.stringify(partial502Json)})`);
          }
        );

        // 7) Server-side excusedMuted topic unsubscription in resolveSubscribedTopics & /api/push/subscribe
        const allPrefsForExcused = {
          enabled: true, fajr: true, shuruq: true, dhuhr: true, asr: true, maghrib: true, isha: true,
          imsak: true, iftar: true, nawafil: true, nightPrayer: true, extraStations: true, hijriOccasions: true,
          preAlertMinutes: 10
        };
        const excusedTopicList = resolveSubscribedTopics(baghdadBucketId, allPrefsForExcused, { excusedMuted: true }).topics;
        for (const muted of ["subh", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar"]) {
          assert(!excusedTopicList.includes(`amli_${baghdadBucketId}_${muted}`) && !excusedTopicList.includes(`amli_${baghdadBucketId}_${muted}_pre10`), `resolveSubscribedTopics(excusedMuted:true) must omit ${muted} and its pre-alert`);
        }
        for (const kept of ["shuruq", "nawafil", "layl", "deeds", "hijri_occasion"]) {
          assert(excusedTopicList.includes(`amli_${baghdadBucketId}_${kept}`), `resolveSubscribedTopics(excusedMuted:true) must retain non-obligatory topic ${kept}`);
        }
        assert(!excusedTopicList.includes(`amli_${baghdadBucketId}_midnight`), "resolveSubscribedTopics must NEVER include removed midnight topic");
        const normalTopicsForExcused = resolveSubscribedTopics(baghdadBucketId, allPrefsForExcused, { excusedMuted: false }).topics;
        const { res: excusedSubRes, json: excusedSubJson, removes: excusedRemoves } = await runIidSub({
          fcmToken: forceReRegJson.fcmToken,
          previousTopics: normalTopicsForExcused,
          excusedMuted: true,
          alertPrefs: allPrefsForExcused
        });
        const removedObligCount = excusedRemoves.length;
        assert(excusedSubRes.status === 200 && excusedSubJson.ok === true && removedObligCount === normalTopicsForExcused.length - excusedTopicList.length && excusedSubJson.topics.length === excusedTopicList.length, `POST /api/push/subscribe with excusedMuted:true must remove obligatory topics via IID batchRemove (removed=${removedObligCount}, remaining=${excusedSubJson.topics?.length})`);

        // 7b) forceTopicSync: true actively unsubscribes live stale disabled topics (layl, midnight, nawafil) even when omitted from previousTopics
        mockIidInfoTopics = [
          `amli_${baghdadBucketId}_subh`,
          `amli_${baghdadBucketId}_layl`,
          `amli_${baghdadBucketId}_layl_pre10`,
          `amli_${baghdadBucketId}_midnight`,
          `amli_${baghdadBucketId}_nawafil`
        ];
        const { res: staleRepairRes, json: staleRepairJson, removes: staleRepairRemoves } = await runIidSub({
          fcmToken: forceReRegJson.fcmToken,
          previousTopics: [],
          forceTopicSync: true,
          excusedMuted: false,
          alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true, extraStations: true, nawafil: false, nightPrayer: false, hijriOccasions: true, preAlertMinutes: 10 }
        });
        const removedTopicPaths = staleRepairRemoves.map(r => (typeof r === "string" ? r : r?.to));
        const staleRepairTopics = Array.isArray(staleRepairJson.topics) ? staleRepairJson.topics : staleRepairJson.appliedTopics;
        assert(staleRepairRes.status === 200 && staleRepairJson.ok === true && staleRepairJson.syncComplete === true && removedTopicPaths.includes(`/topics/amli_${baghdadBucketId}_layl`) && removedTopicPaths.includes(`/topics/amli_${baghdadBucketId}_layl_pre10`) && removedTopicPaths.includes(`/topics/amli_${baghdadBucketId}_midnight`) && removedTopicPaths.includes(`/topics/amli_${baghdadBucketId}_nawafil`) && Array.isArray(staleRepairTopics) && !staleRepairTopics.includes(`amli_${baghdadBucketId}_layl`) && !staleRepairTopics.includes(`amli_${baghdadBucketId}_midnight`) && !staleRepairTopics.includes(`amli_${baghdadBucketId}_nawafil`), `forceTopicSync:true must actively unsubscribe live stale disabled layl/midnight/nawafil topics in 1 pass even when previousTopics is empty (removes=${JSON.stringify(removedTopicPaths)})`);

        // 7c) resolveStaleDisabledTopics enumerates all VALID_PRE_ALERT_OFFSETS in prioritized order & forceTopicSync sweeps 15->0 and 15->5 within 45 subrequests
        const zeroPreActive = resolveSubscribedTopics(baghdadBucketId, { enabled: true, fajr: true, dhuhr: true, maghrib: true, preAlertMinutes: 0 }).topics;
        const staleForZeroPre = resolveStaleDisabledTopics(baghdadBucketId, new Set(zeroPreActive));
        const idxInactiveBase = staleForZeroPre.indexOf(`amli_${baghdadBucketId}_layl`);
        const idxRemovedMidnight = staleForZeroPre.indexOf(`amli_${baghdadBucketId}_midnight`);
        const idxPrimaryPre15 = staleForZeroPre.indexOf(`amli_${baghdadBucketId}_subh_pre15`);
        const idxRecPre15 = staleForZeroPre.indexOf(`amli_${baghdadBucketId}_imsak_rec_pre15`);
        assert(staleForZeroPre.includes(`amli_${baghdadBucketId}_subh_pre15`) && staleForZeroPre.includes(`amli_${baghdadBucketId}_dhuhr_pre15`) && staleForZeroPre.includes(`amli_${baghdadBucketId}_maghrib_pre15`) && staleForZeroPre.includes(`amli_${baghdadBucketId}_subh_pre5`) && staleForZeroPre.includes(`amli_${baghdadBucketId}_imsak_rec_pre15`) && idxInactiveBase >= 0 && idxInactiveBase < idxRemovedMidnight && idxRemovedMidnight < idxPrimaryPre15 && idxPrimaryPre15 < idxRecPre15, `resolveStaleDisabledTopics must include all VALID_PRE_ALERT_OFFSETS ordered base -> removed -> primary pre -> rec pre (indices=${idxInactiveBase},${idxRemovedMidnight},${idxPrimaryPre15},${idxRecPre15})`);

        const baseIidPre15Topics = [
          `amli_${baghdadBucketId}_subh`,
          `amli_${baghdadBucketId}_dhuhr`,
          `amli_${baghdadBucketId}_maghrib`,
          `amli_${baghdadBucketId}_subh_pre15`,
          `amli_${baghdadBucketId}_dhuhr_pre15`,
          `amli_${baghdadBucketId}_maghrib_pre15`
        ];
        for (const tc of [
          { label: "15->0", preAlertMinutes: 0, extraTopics: [], mustRetain: null },
          { label: "15->5", preAlertMinutes: 5, extraTopics: [`amli_${baghdadBucketId}_subh_pre5`], mustRetain: `/topics/amli_${baghdadBucketId}_subh_pre5` }
        ]) {
          mockIidInfoTopics = [...baseIidPre15Topics, ...tc.extraTopics];
          const { res, json, adds, removes } = await runIidSub({
            fcmToken: forceReRegJson.fcmToken,
            previousTopics: [],
            forceTopicSync: true,
            alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true, preAlertMinutes: tc.preAlertMinutes }
          });
          const removePaths = removes.map(r => (typeof r === "string" ? r : r?.to));
          assert(res.status === 200 && json.ok === true && json.syncComplete === true && adds.length + removes.length <= MAX_SUBREQUESTS_PER_INVOCATION && removePaths.includes(`/topics/amli_${baghdadBucketId}_subh_pre15`) && removePaths.includes(`/topics/amli_${baghdadBucketId}_dhuhr_pre15`) && removePaths.includes(`/topics/amli_${baghdadBucketId}_maghrib_pre15`) && (!tc.mustRetain || !removePaths.includes(tc.mustRetain)), `forceTopicSync ${tc.label} must return 200 within ${MAX_SUBREQUESTS_PER_INVOCATION} subrequests, unsubscribe _pre15${tc.mustRetain ? ", and retain _pre5" : " topics"} (status=${res.status}, total=${adds.length + removes.length})`);
        }
        mockIidInfoTopics = [];
        });
      }

      // 6e. Minimal worker/timed-deeds-manifest.json parity + persistBucketSchedules <= 24-stmt batch chunking
      {
        const homeIndex = JSON.parse(readText("data/mafatih_home_index.json"));
        const expectedTimed = buildTimedDeedsManifest(homeIndex);
        const manifestRaw = readText("worker/timed-deeds-manifest.json");
        const manifestData = JSON.parse(manifestRaw);
        assert(manifestRaw.length < 65_000 && Array.isArray(manifestData) && manifestData.length === expectedTimed.length && TIMED_DEEDS_CATALOG.length === expectedTimed.length && manifestData.every((it, idx) => it.id === expectedTimed[idx].id && it.title === expectedTimed[idx].title), `worker/timed-deeds-manifest.json must be compact (<65KB) and match all ${expectedTimed.length} timed deeds in mafatih_home_index.json (bytes=${manifestRaw.length}, count=${manifestData.length})`);
        const manifestIdSet = new Set(manifestData.map(it => it.id));
        assert(CLOCK_STANDALONE_DEED_IDS instanceof Set && CLOCK_STANDALONE_DEED_IDS.size === manifestIdSet.size && Array.from(manifestIdSet).every(id => CLOCK_STANDALONE_DEED_IDS.has(id)), `worker/core.js CLOCK_STANDALONE_DEED_IDS must match worker/timed-deeds-manifest.json IDs in lockstep (core=${JSON.stringify(Array.from(CLOCK_STANDALONE_DEED_IDS))}, manifest=${JSON.stringify(Array.from(manifestIdSet))})`);

        // 6e-legacy. dispatchDueSchedules and buildPushNotificationPayload must filter pre-PR#763 legacy D1 deeds_slot_* rows
        {
          const legacyOnlyJson = JSON.stringify([
            { id: 3, t: "التعقيبات المشتركة" },
            { id: 8, t: "دعاء الفرج" }
          ]);
          const mixedLegacyJson = JSON.stringify([
            { id: 3, t: "التعقيبات المشتركة" },
            { id: 503, t: "صلاة الوصية" }
          ]);
          assert(filterClockStandaloneDeeds(legacyOnlyJson).length === 0 && JSON.stringify(filterClockStandaloneDeeds(mixedLegacyJson)) === JSON.stringify([{ id: 503, t: "صلاة الوصية" }]), "filterClockStandaloneDeeds must strip non-Clock prayer-drawer deeds and retain Clock standalone deeds");

          const directMixedPayload = buildPushNotificationPayload(makeScheduleRow({
            station_id: "deeds_slot_29970001",
            station_name: mixedLegacyJson,
            formatted_time: "05:05 م",
            tag: "2026-12-25-deeds_slot_29970001",
            fire_at_utc: baseMinSec + 7200
          }));
          assert(directMixedPayload.deeds === JSON.stringify([{ id: 503, t: "صلاة الوصية" }]) && directMixedPayload.title === "صلاة الوصية — إعمالي" && directMixedPayload.url === "/aml?id=503", `buildPushNotificationPayload must filter mixed legacy deeds_slot_* rows (got ${JSON.stringify(directMixedPayload)})`);

          // Legacy-only D1 deeds_slot_* row: excluded in SQL (0 claimed, 0 fetches), pruned by replenishAndCleanupSchedules
          const legacyOnlyMinSec = baseMinSec + 10800;
          let legacyOnlyFetchCalls = 0;
          const { db: legacyOnlyDb, res: legacyOnlyRes } = await runCronDispatch({
            nowSec: legacyOnlyMinSec,
            resetTokenCache: true,
            rows: [
              makeBaghdadRow({ topic: `amli_${baghdadBucketId}_deeds`, station_id: "deeds_slot_legacy_only", station_name: legacyOnlyJson, formatted_time: "05:40 ص", tag: "2026-12-25-deeds_slot_legacy_only", fire_at_utc: legacyOnlyMinSec + 10 })
            ],
            onRequest: () => { legacyOnlyFetchCalls++; }
          });
          assert(legacyOnlyFetchCalls === 0 && legacyOnlyRes.queried === 0 && legacyOnlyRes.sent === 0 && legacyOnlyRes.failed === 0, `Legacy non-Clock deeds_slot_* row must be excluded in SQL with 0 claimed and 0 fetches (fetches=${legacyOnlyFetchCalls}, res=${JSON.stringify(legacyOnlyRes)})`);
          // Migration 0007 deletes legacy non-Clock deeds_slot_* rows once during deployment
          legacyOnlyDb.db.exec(readText("migrations/0007_prune_legacy_deeds_slot.sql"));
          const legacyOnlyAfterMig = getSchedules(legacyOnlyDb).find(r => r.tag === "2026-12-25-deeds_slot_legacy_only");
          assert(!legacyOnlyAfterMig, `migrations/0007_prune_legacy_deeds_slot.sql must prune legacy non-Clock deeds_slot_* rows (remaining=${JSON.stringify(legacyOnlyAfterMig)})`);

          // Mixed legacy D1 deeds_slot_* row: sends FCM with ONLY Clock standalone deed (#503 صلاة الوصية)
          const mixedLegacyMinSec = baseMinSec + 14400;
          const mixedSentPayloads = [];
          const { db: mixedLegacyDb, res: mixedLegacyRes } = await runCronDispatch({
            nowSec: mixedLegacyMinSec,
            rows: [
              makeBaghdadRow({ topic: `amli_${baghdadBucketId}_deeds`, station_id: "deeds_slot_legacy_mixed", station_name: mixedLegacyJson, formatted_time: "05:05 م", tag: "2026-12-25-deeds_slot_legacy_mixed", fire_at_utc: mixedLegacyMinSec + 5 })
            ],
            onSend: parsed => {
              mixedSentPayloads.push(parsed.message.data);
              return jsonResponse({ name: "ok" });
            }
          });
          const mixedLegacyRow = getSchedules(mixedLegacyDb).find(r => r.tag === "2026-12-25-deeds_slot_legacy_mixed");
          assert(mixedLegacyRes.sent === 1 && mixedLegacyRes.failed === 0 && mixedLegacyRow?.status === "sent" && mixedSentPayloads.length === 1 && mixedSentPayloads[0].deeds === JSON.stringify([{ id: 503, t: "صلاة الوصية" }]) && mixedSentPayloads[0].title === "صلاة الوصية — إعمالي", `Mixed legacy deeds_slot_* row must send FCM with ONLY #503 صلاة الوصية (res=${JSON.stringify(mixedLegacyRes)}, payloads=${JSON.stringify(mixedSentPayloads)})`);
        }

        const { db: chunkDb } = await createWorkerD1Fixture({ buckets: [{}] });
        const heavyPre = precomputeBaghdad({
          preOffsets: [5, 10, 15],
          startDate: new Date("2026-12-25T09:00:00Z"),
          horizonDays: PRECOMPUTE_HORIZON_DAYS
        });
        await persistBucketSchedules(chunkDb, baghdadBucketId, heavyPre.rows, heavyPre.scheduleThroughUtc);
        const maxChunkBatch = Math.max(...chunkDb.stats.batchSqls.map(s => s.length));
        assert(chunkDb.stats.batchCalls === 1 && maxChunkBatch <= D1_REPLENISH_BATCH_STMTS && chunkDb.stats.totalStatements <= 10 && chunkDb.schedules.size === heavyPre.rows.length, `persistBucketSchedules must persist ${heavyPre.rows.length} rows via bulk json_each in 1 batch (<=10 stmts) (batches=${chunkDb.stats.batchCalls}, maxBatch=${maxChunkBatch}, totalStmts=${chunkDb.stats.totalStatements}, saved=${chunkDb.schedules.size})`);
        const { db: multiBatchDb } = await createWorkerD1Fixture();
        const dummyStmts = Array.from({ length: D1_REPLENISH_BATCH_STMTS + 3 }, () => multiBatchDb.prepare("SELECT 1"));
        await executeD1Batches(multiBatchDb, dummyStmts);
        assert(multiBatchDb.stats.batchCalls === 2 && multiBatchDb.stats.batchSizes[0] === D1_REPLENISH_BATCH_STMTS && multiBatchDb.stats.batchSizes[1] === 3, `executeD1Batches must chunk >${D1_REPLENISH_BATCH_STMTS} statements into bounded batches (sizes=${JSON.stringify(multiBatchDb.stats.batchSizes)})`);
      }
      }
    );
  }

  // 7. Service Worker push handler (display, dedup, excused mute, /api/ fetch bypass)
  const swSandbox = createSwPushScenario({ origin: "https://example.com" });
  const { shownNotifs } = swSandbox;
  assert(typeof swSandbox.listeners.get("push")?.[0] === "function", "sw.js must register a 'push' event listener");

  await swSandbox.dispatchPush(makePushPayload({
    alertKind: "adhan",
    url: "/?playAdhan=maghrib"
  }));
  assert(shownNotifs.length === 1 && shownNotifs[0].opts.tag === "2026-12-25-maghrib" && shownNotifs[0].opts.data?.alertKind === "adhan" && Array.isArray(shownNotifs[0].opts.actions) && shownNotifs[0].opts.actions.some(a => a.action === "play") && shownNotifs[0].opts.actions.some(a => a.action === "stop"), "SW push handler must show Adhan notification with alertKind='adhan' and play/stop actions");

  // Worker push payload must emit alertKind='adhan' for obligatory prayers and 'prayer' for pre-alerts/non-obligatory stations
  const maghribPushPayload = buildPushNotificationPayload(makeScheduleRow({
    station_id: "maghrib",
    station_name: "صلاة المغرب",
    formatted_time: "05:05 م",
    tag: "2026-12-25-maghrib",
    fire_at_utc: 1766671500
  }));
  const prePushPayload = buildPushNotificationPayload(makeScheduleRow({
    station_id: "maghrib",
    station_name: "صلاة المغرب",
    is_pre_alert: 1,
    pre_alert_minutes: 10,
    formatted_time: "05:05 م",
    tag: "2026-12-25-maghrib-pre-10",
    fire_at_utc: 1766670900
  }));
  const obligImsakPushPayload = buildPushNotificationPayload(makeScheduleRow({
    station_id: "imsak",
    station_name: "الإمساك",
    fasting_type: "obligatory",
    formatted_time: "04:40 ص",
    tag: "2026-03-01-imsak",
    fire_at_utc: 1772329200
  }));
  assert(maghribPushPayload.alertKind === "adhan" && maghribPushPayload.playAdhan === "1" && maghribPushPayload.isObligatory === "1" && maghribPushPayload.title === "صلاة المغرب — إعمالي" && prePushPayload.alertKind === "prayer" && !("playAdhan" in prePushPayload) && obligImsakPushPayload.alertKind === "adhan" && obligImsakPushPayload.playAdhan === "1" && obligImsakPushPayload.isObligatory === "1" && obligImsakPushPayload.url === "/?playAdhan=imsak&fastingType=obligatory", `Worker buildPushNotificationPayload must classify alertKind, playAdhan, isObligatory, and '<Title> — إعمالي' properly (maghrib=${JSON.stringify(maghribPushPayload)}, pre=${JSON.stringify(prePushPayload)}, obligImsak=${JSON.stringify(obligImsakPushPayload)})`);

  // SW notificationclick 'stop' action must post STOP_ADHAN to open clients without opening a new window
  const stopPosted = [];
  const stopRes = await runSwClickScenario(
    [{ url: "https://example.com/", postMessage: m => stopPosted.push(m), focus: async () => {} }],
    { stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan" },
    { origin: "https://example.com", action: "stop" }
  );
  assert(typeof stopRes.sw.listeners.get("notificationclick")?.[0] === "function", "sw.js must register a 'notificationclick' event listener");
  assert(stopPosted.length === 1 && stopPosted[0]?.type === "STOP_ADHAN" && stopRes.openedUrls.length === 0, `SW notificationclick action='stop' must post STOP_ADHAN without opening a window (posted=${JSON.stringify(stopPosted)}, opened=${stopRes.openedUrls.length})`);

  // Duplicate Adhan tag must coalesce silently under a distinct tag so the live Adhan notification (play/stop actions + requireInteraction) stays intact
  const beforeDupCount = shownNotifs.length;
  const liveAdhanNotif = shownNotifs.findLast(n => n?.opts?.tag === "2026-12-25-maghrib");
  await swSandbox.dispatchPush(makePushPayload());
  const dupNotif = shownNotifs[shownNotifs.length - 1];
  assert(shownNotifs.length === beforeDupCount + 1 && dupNotif?.opts?.tag === "2026-12-25-maghrib-coalesced" && dupNotif?.opts?.silent === true && dupNotif?.opts?.renotify === false && dupNotif?.opts?.data?.coalesced === true && liveAdhanNotif?.opts?.requireInteraction === true && Array.isArray(liveAdhanNotif?.opts?.actions) && liveAdhanNotif.opts.actions.some(a => a.action === "play") && liveAdhanNotif.opts.actions.some(a => a.action === "stop"), `SW push handler must silently coalesce duplicate Adhan tag under a distinct tag while preserving live Adhan notification actions/requireInteraction (dup=${JSON.stringify(dupNotif)}, live=${JSON.stringify(liveAdhanNotif)})`);

  // SW push handler must display Hijri occasion push with isHijriOccasion=true, alertKind='dua', and occasion URL
  const beforeOccCount = shownNotifs.length;
  const hijriOccPushPayload = buildPushNotificationPayload(makeScheduleRow({
    station_id: "hijri_occ_7_27",
    station_name: "يوم المبعث النبوي الشريف",
    formatted_time: "07:35 ص",
    tag: "2027-01-06-hijri_occ_7_27",
    fire_at_utc: 1799210100
  }));
  await swSandbox.dispatchPush(hijriOccPushPayload);
  const occNotif = shownNotifs[shownNotifs.length - 1];
  assert(shownNotifs.length === beforeOccCount + 1 && occNotif?.opts?.tag === "2027-01-06-hijri_occ_7_27" && occNotif?.opts?.data?.isHijriOccasion === true && occNotif?.opts?.data?.alertKind === "dua" && occNotif?.opts?.data?.url === "/?focus=occasion&occ=7-27&phase=day", `SW push handler must display Hijri occasion push with isHijriOccasion=true, alertKind='dua', and occasion URL (got ${JSON.stringify(occNotif)})`);

  // SW push handler must fan out a deeds_slot_* push into individual per-deed notifications with distinct tags, alertKind='dua', and /aml?id=<id> URLs
  {
    const deedBatchPayload = buildPushNotificationPayload(makeScheduleRow({
      station_id: "deeds_slot_29969430",
      station_name: JSON.stringify([
        { id: 304, t: "دعاء الندبة" },
        { id: 503, t: "صلاة الوصية" }
      ]),
      formatted_time: "05:40 ص",
      tag: "2026-12-25-deeds_slot_29969430",
      fire_at_utc: 1798165800
    }));
    const beforeCount = shownNotifs.length;
    await swSandbox.dispatchPush(deedBatchPayload);
    const fanned = shownNotifs.slice(beforeCount);
    assert(fanned.length === 2 && fanned[0].title === "دعاء الندبة — إعمالي" && fanned[0].opts.tag === "2026-12-25-deed-304-29969430" && fanned[0].opts.data?.alertKind === "dua" && fanned[0].opts.data?.url === "/aml?id=304" && fanned[1].title === "صلاة الوصية — إعمالي" && fanned[1].opts.tag === "2026-12-25-deed-503-29969430" && fanned[1].opts.data?.alertKind === "dua" && fanned[1].opts.data?.url === "/aml?id=503", `SW push handler must fan out deeds_slot_* into individual notifications per deed (got ${JSON.stringify(fanned)})`);
    // Re-dispatching the exact same deeds_slot_* push must silently coalesce instead of re-alerting or dropping silently
    await swSandbox.dispatchPush(deedBatchPayload);
    const coalescedDeed = shownNotifs[shownNotifs.length - 1];
    assert(shownNotifs.length === beforeCount + 3 && coalescedDeed?.opts?.tag === "2026-12-25-deed-304-29969430" && coalescedDeed?.opts?.silent === true && coalescedDeed?.opts?.renotify === false && coalescedDeed?.opts?.data?.coalesced === true, `SW push handler must silently coalesce already-fired per-deed batch (got ${JSON.stringify(coalescedDeed)})`);
  }

  // SW showSwAlertNotification must retry cleanly without `actions` when showNotification throws on actions,
  // and must NOT persist fired[tag] when showNotification fails completely (so retry succeeds later).
  {
    const retryCalls = [];
    let failMode = "actions-only";
    const retrySandbox = createSwPushScenario({
      origin: "https://example.com",
      onShowNotification: (title, opts) => {
        retryCalls.push({ title, opts });
        if (failMode === "actions-only" && opts?.actions) {
          throw new TypeError("Actions not supported");
        }
        if (failMode === "always-fail") {
          throw new Error("Transient display failure");
        }
      }
    });

    // Case A: actions-only failure retries once without actions and succeeds
    const fajrPayload = makePushPayload({ title: "صلاة الصبح — إعمالي", body: "حان الآن وقت صلاة الصبح (05:15 ص)", tag: "2026-12-25-subh", stationId: "subh", stationName: "صلاة الصبح", alertKind: "adhan", url: "/?playAdhan=subh" });
    const actionsFallbackOk = await retrySandbox.dispatchPush(fajrPayload);
    assert(actionsFallbackOk === true && retryCalls.length === 2 && Array.isArray(retryCalls[0].opts.actions) && retryCalls[0].opts.requireInteraction === true && retryCalls[0].opts.renotify === true && retryCalls[0].opts.silent === false && Array.isArray(retryCalls[0].opts.vibrate) && retryCalls[1].opts.actions === undefined, `SW showSwAlertNotification must attach Adhan options (actions/requireInteraction/renotify/silent:false/vibrate) and retry once without extended options when showNotification throws (ok=${actionsFallbackOk}, calls=${retryCalls.length})`);

    // Case B: total display failure must NOT persist fired[tag], so a subsequent retry displays
    retryCalls.length = 0;
    failMode = "always-fail";
    const dhuhrPayload = makePushPayload({ title: "صلاة الظهر — إعمالي", body: "حان الآن وقت صلاة الظهر (12:05 م)", tag: "2026-12-25-dhuhr", stationId: "dhuhr", stationName: "صلاة الظهر", alertKind: "adhan", url: "/?playAdhan=dhuhr" });
    const failedOk = await retrySandbox.dispatchPush(dhuhrPayload);
    assert(failedOk === false && retryCalls.length === 6, `Total showNotification failure must return false after progressive display + coalesced fallback retries (ok=${failedOk}, calls=${retryCalls.length})`);

    failMode = "succeed";
    retryCalls.length = 0;
    const retriedOk = await retrySandbox.dispatchPush(dhuhrPayload);
    assert(retriedOk === true && retryCalls.length === 1, `Subsequent push with same tag after transient failure must NOT be suppressed by ALERT_FIRED_KEY (ok=${retriedOk}, calls=${retryCalls.length})`);

    // Case C: Adhan push immediately broadcasts PLAY_ADHAN to open same-origin window clients, and notificationclick sends fromUserGesture:true
    const adhanSandbox = createSwPushScenario({ origin: "https://amli.app", clientIds: ["open-tab-1"] });
    const adhanClientMsgs = adhanSandbox.clientMsgs.get("open-tab-1");
    const adhanPushOk = await adhanSandbox.dispatchPush(makePushPayload({
      title: "صلاة المغرب — إعمالي", body: "حان الآن وقت صلاة المغرب (05:15 م)", tag: "2026-12-25-maghrib",
      stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan", playAdhan: "1", url: "/?playAdhan=maghrib"
    }));
    const pushAdhanMsg = adhanClientMsgs.find(m => m?.type === "PLAY_ADHAN" && m.fromPush === true);
    assert(adhanPushOk === true && pushAdhanMsg?.prayerId === "maghrib" && pushAdhanMsg?.alertKind === "adhan", `SW Adhan push must immediately broadcast PLAY_ADHAN to open window clients (ok=${adhanPushOk}, msgs=${JSON.stringify(adhanClientMsgs)})`);
    const clickMsgs = [];
    await runSwClickTable([{
      clients: [{ url: "https://amli.app/", postMessage: m => clickMsgs.push(m), focus: async () => {} }],
      data: { stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan", url: "/?playAdhan=maghrib" },
      opts: { origin: "https://amli.app", action: "play" },
      check: () => {
        const msg = clickMsgs.find(m => m?.type === "PLAY_ADHAN" && m.fromUserGesture === true);
        assert(msg?.prayerId === "maghrib", `SW notificationclick on Adhan notification must post PLAY_ADHAN with fromUserGesture:true (msgs=${JSON.stringify(clickMsgs)})`);
      }
    }]);
  }

  // Table-driven SW excused-pause, per-day sunset-anchored excusedWindows, and legacy fallback push matrix
  const syncSwSchedule = schedule => swSandbox.dispatchMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule });
  const winStartSec = 1766674800; // e.g. Dec 25 sunset
  const winEndSec = winStartSec + 86400; // Dec 26 sunset
  const swExcusedMatrix = [
    {
      schedule: { dayKey: "2026-12-25", excusedPauseActive: true, stations: [] },
      payload: { title: "صلاة الصبح — إعمالي", body: "حان الآن وقت صلاة الصبح (05:30 ص)", tag: "2026-12-25-subh", stationId: "subh", stationName: "صلاة الصبح" },
      expectMuted: true,
      msg: n => `SW push handler must silently coalesce obligatory prayer push during excusedPauseActive (got ${JSON.stringify(n)})`
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, excusedWindows: [[winStartSec * 1000, winEndSec * 1000]], stations: [] },
      payload: { title: "صلاة الظهر — إعمالي", body: "حان الآن وقت صلاة الظهر", tag: "2026-12-26-dhuhr", stationId: "dhuhr", stationName: "صلاة الظهر", fireAtUtc: String(winStartSec + 43200) },
      expectMuted: true,
      msg: () => "SW push handler must silently coalesce obligatory prayer inside schedule.excusedWindows"
    },
    {
      payload: { title: "تذكير قبل صلاة المغرب — إعمالي", body: "اقترب وقت صلاة المغرب", tag: "2026-12-25-maghrib-pre-10", isPreAlert: "1", preAlertMinutes: "10", fireAtUtc: String(winStartSec - 600) },
      expectMuted: true,
      msg: () => "SW push handler must silently coalesce pre-alert whose target time (+preAlertMinutes) lands inside excusedWindows"
    },
    {
      payload: { title: "تذكير قبل صلاة المغرب — إعمالي", body: "اقترب وقت صلاة المغرب", tag: "2026-12-26-maghrib-pre-10", isPreAlert: "1", preAlertMinutes: "10", fireAtUtc: String(winEndSec - 600) },
      expectMuted: false,
      msg: () => "SW push handler must allow Maghrib pre-alert whose target time crosses sunset out of excusedWindows"
    },
    {
      payload: { title: "صلاة الشروق — إعمالي", body: "حان وقت الشروق", tag: "2026-12-26-shuruq", stationId: "shuruq", stationName: "صلاة الشروق", fireAtUtc: String(winStartSec + 18000) },
      expectMuted: false,
      msg: () => "SW push handler must allow non-obligatory stations during excusedWindows"
    },
    {
      payload: { title: "منتصف الليل الشرعي — إعمالي", body: "حان وقت منتصف الليل", tag: "2026-12-26-midnight", stationId: "midnight", stationName: "منتصف الليل الشرعي", fireAtUtc: String(winStartSec + 18000) },
      expectMuted: true,
      muteFlag: "removedStationMuted",
      msg: () => "SW push handler must always suppress removed midnight push notifications"
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true, nightPrayer: false, nawafil: false, extraStations: true, hijriOccasions: true }, stations: [] },
      payload: { title: "صلاة الليل — إعمالي", body: "حان وقت صلاة الليل", tag: "2026-12-26-layl", stationId: "layl", stationName: "صلاة الليل", fireAtUtc: String(winStartSec + 25000) },
      expectMuted: true,
      muteFlag: "prefMuted",
      msg: () => "SW push handler must suppress layl push when alertPrefs.nightPrayer is false"
    },
    {
      payload: { title: "أعمال صلاة الليل — إعمالي", body: "حان وقت صلاة الليل", tag: "2026-12-26-deeds_slot_layl_29990000", stationId: "deeds_slot_layl_29990000", stationName: "صلاة الليل", fireAtUtc: String(winStartSec + 25200) },
      expectMuted: true,
      muteFlag: "prefMuted",
      msg: () => "SW push handler must suppress deeds_slot_layl_* push when alertPrefs.nightPrayer is false"
    },
    {
      payload: { title: "نافلة الفجر — إعمالي", body: "حان وقت نافلة الفجر", tag: "2026-12-26-nafila_fajr", stationId: "nafila_fajr", stationName: "نافلة الفجر", fireAtUtc: String(winStartSec + 28000) },
      expectMuted: true,
      muteFlag: "prefMuted",
      msg: () => "SW push handler must suppress nafila_fajr push when alertPrefs.nawafil is false"
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, alertPrefs: { enabled: false, fajr: true, dhuhr: true, maghrib: true }, stations: [] },
      payload: { title: "صلاة الصبح — إعمالي", body: "حان وقت صلاة الصبح", tag: "2026-12-26-subh-disabled", stationId: "subh", stationName: "صلاة الصبح", fireAtUtc: String(winStartSec + 30000) },
      expectMuted: true,
      muteFlag: "prefMuted",
      msg: () => "SW push handler must suppress all push notifications when alertPrefs.enabled is false"
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, preAlertMinutes: 0, alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true }, stations: [] },
      payload: { title: "تذكير قبل صلاة الصبح — إعمالي", body: "اقترب وقت صلاة الصبح", tag: "2026-12-26-subh-pre-15-off", stationId: "subh", stationName: "صلاة الصبح", isPreAlert: "1", preAlertMinutes: "15", fireAtUtc: String(winStartSec + 31000) },
      expectMuted: true,
      muteFlag: "prefMuted",
      msg: () => "SW push handler must suppress pre-alert push when schedule.preAlertMinutes is 0"
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, preAlertMinutes: 5, alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true }, stations: [] },
      payload: { title: "تذكير قبل صلاة الظهر — إعمالي", body: "اقترب وقت صلاة الظهر", tag: "2026-12-26-dhuhr-pre-15-mismatch", stationId: "dhuhr", stationName: "صلاة الظهر", isPreAlert: "1", preAlertMinutes: "15", fireAtUtc: String(winStartSec + 32000) },
      expectMuted: true,
      muteFlag: "prefMuted",
      msg: () => "SW push handler must suppress pre-alert push when incoming offset (15) differs from schedule.preAlertMinutes (5)"
    },
    {
      payload: { title: "تذكير قبل صلاة الظهر — إعمالي", body: "اقترب وقت صلاة الظهر", tag: "2026-12-26-dhuhr-pre-5-match", stationId: "dhuhr", stationName: "صلاة الظهر", isPreAlert: "1", preAlertMinutes: "5", fireAtUtc: String(winStartSec + 33000) },
      expectMuted: false,
      msg: () => "SW push handler must allow pre-alert push when incoming offset (5) matches schedule.preAlertMinutes (5)"
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, stations: [] },
      payload: { title: "تذكير قبل صلاة العصر — إعمالي", body: "اقترب وقت صلاة العصر", tag: "2026-12-26-asr-pre-15-legacy", stationId: "asr", stationName: "صلاة العصر", isPreAlert: "1", preAlertMinutes: "15", fireAtUtc: String(winStartSec + 53000) },
      expectMuted: false,
      msg: () => "SW push handler must allow pre-alert push when legacy schedule omits preAlertMinutes"
    },
    {
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, stations: [] },
      payload: { title: "صلاة العصر — إعمالي", body: "حان الآن وقت صلاة العصر", tag: "2026-12-26-asr", stationId: "asr", stationName: "صلاة العصر", fireAtUtc: String(winStartSec + 54000) },
      expectMuted: false,
      msg: () => "SW push handler must allow obligatory prayer when legacy schedule omits excusedWindows"
    }
  ];
  for (const row of swExcusedMatrix) {
    if (row.schedule) await syncSwSchedule(row.schedule);
    const before = shownNotifs.length;
    await swSandbox.dispatchPush(makePushPayload(row.payload));
    const last = shownNotifs[shownNotifs.length - 1];
    if (row.expectMuted) {
      const muteFlag = row.muteFlag || "excusedMuted";
      assert(shownNotifs.length === before + 1 && last?.opts?.silent === true && last?.opts?.renotify === false && last?.opts?.data?.[muteFlag] === true, row.msg(last));
    } else {
      assert(shownNotifs.length === before + 1 && last?.opts?.tag === row.payload.tag && last?.opts?.silent !== true, row.msg(last));
    }
  }

  // Fallback push tag without raw.tag must be YYYY-MM-DD- prefixed (survives pruneFiredMap),
  // ALERT_FIRED must be broadcast to open clients, and pushsubscriptionchange must autonomously recover
  {
    const subChangeFetches = [];
    const rotSandbox = createSwPushScenario({
      origin: "https://example.com",
      clientIds: ["rot-tab"],
      fetchImpl: async (url, opts) => {
        const u = String(url);
        subChangeFetches.push({ url: u, method: opts?.method || "GET", body: opts?.body ? JSON.parse(opts.body) : null });
        if (u.endsWith("/api/push/subscribe")) {
          return jsonResponse({
            ok: true,
            fcmToken: "fcm-rotated-sw-tok",
            bucketId: "bkt1234567890abc",
            topics: ["amli_bkt1234567890abc_subh"]
          });
        }
        return jsonResponse({ configured: true, vapidPublicKey: TEST_VAPID_KEY });
      }
    });
    const swBroadcasts = rotSandbox.clientMsgs.get("rot-tab");

    // Fallback tag prefix + ALERT_FIRED broadcast
    await rotSandbox.dispatchPush({ stationId: "dhuhr", stationName: "صلاة الظهر", fireAtUtc: String(Date.UTC(2026, 11, 25, 9, 5, 0) / 1000) });
    const fallbackNotif = rotSandbox.shownNotifs[0];
    const firedBroadcast = swBroadcasts.find(m => m.type === "ALERT_FIRED");
    assert(/^2026-12-25-push-dhuhr-/.test(fallbackNotif?.opts?.tag || "") && firedBroadcast && Array.isArray(firedBroadcast.tags) && firedBroadcast.tags[0] === fallbackNotif.opts.tag, `Fallback push tag must be YYYY-MM-DD- prefixed and broadcast ALERT_FIRED (tag=${fallbackNotif?.opts?.tag}, broadcast=${JSON.stringify(firedBroadcast)})`);

    // Thrown exception inside push handler must still display silent fallback notification
    const errSandbox = createSwPushScenario({ origin: "https://example.com" });
    errSandbox.context.handleIncomingPush = async () => { throw new Error("Simulated handleIncomingPush failure"); };
    await errSandbox.dispatchPush({ title: "t", tag: "2026-12-25-err" });
    assert(errSandbox.shownNotifs.length === 1 && errSandbox.shownNotifs[0]?.opts?.silent === true, "SW push listener must show silent fallback notification when handleIncomingPush rejects");

    // SYNC_PUSH_CONTEXT + pushsubscriptionchange autonomous recovery
    assert(typeof rotSandbox.listeners.get("pushsubscriptionchange")?.[0] === "function", "sw.js must register a 'pushsubscriptionchange' event listener");
    await rotSandbox.dispatchMessage({
      type: "SYNC_PUSH_CONTEXT",
      context: {
        coords: { lat: 33.3, lng: 44.4 },
        timezone: "Asia/Baghdad",
        cityLabel: "بغداد",
        hijriOffset: 0,
        calcSettings: { method: "Jafari" },
        alertPrefs: { enabled: true, fajr: true, preAlertMinutes: 0 },
        excusedMuted: false,
        vapidPublicKey: TEST_VAPID_KEY,
        bucketId: "bkt1234567890abc",
        topics: ["amli_bkt1234567890abc_subh"],
        endpoint: "https://fcm.googleapis.com/fcm/send/old-ep",
        fcmToken: "stale-fcm-token",
        sig: "test-sig"
      }
    });

    await rotSandbox.dispatchEvent("pushsubscriptionchange", {
      newSubscription: makeMockPushSub("https://fcm.googleapis.com/fcm/send/rotated-ep", { keys: TEST_PUSH_KEYS })
    });
    const subPost = subChangeFetches.find(f => f.url.endsWith("/api/push/subscribe"));
    const rotatedMsg = swBroadcasts.find(m => m.type === "PUSH_SUBSCRIPTION_ROTATED");
    assert(subPost && subPost.body.fcmToken === undefined && Array.isArray(subPost.body.previousTopics) && subPost.body.previousTopics.length === 0 && subPost.body.subscription?.endpoint === "https://fcm.googleapis.com/fcm/send/rotated-ep" && rotatedMsg?.fcmToken === "fcm-rotated-sw-tok" && rotatedMsg?.endpoint === "https://fcm.googleapis.com/fcm/send/rotated-ep", `pushsubscriptionchange must re-register with previousTopics:[] and no stale fcmToken, then broadcast PUSH_SUBSCRIPTION_ROTATED (post=${JSON.stringify(subPost)}, msg=${JSON.stringify(rotatedMsg)})`);
  }

  // /api/push/config must NOT be intercepted by SW fetch handler
  const { respondWithCalled: apiIntercepted } = swSandbox.dispatchFetch("https://example.com/api/push/config", {
    request: makePushRequest("/api/push/config", undefined, { origin: "https://example.com" })
  });
  assert(!apiIntercepted, "sw.js fetch handler must bypass /api/* requests");

  // 8. Client push-client.js graceful degradation, base64url helper & strict Window.fetch binding
  await withMockEnv({}, async () => {
    resetPushClientSessionCache();
    const cfg404 = await fetchPushConfig({
      force: true,
      fetchImpl: async () => new Response("Not Found", { status: 404 })
    });
    assert(cfg404.configured === false && cfg404.vapidPublicKey === null, "push-client fetchPushConfig must gracefully degrade on 404");

    const seenCacheModes = [];
    const cfg503 = await fetchPushConfig({
      force: true,
      fetchImpl: async (_url, opts) => {
        seenCacheModes.push(opts?.cache);
        return jsonResponse({ configured: false }, 503);
      }
    });
    assert(cfg503.configured === false && cfg503.vapidPublicKey === null && cfg503.reason === "unconfigured" && seenCacheModes[0] === "no-store", `push-client fetchPushConfig must handle 503 cleanly and use cache:'no-store' on force:true (got ${JSON.stringify(cfg503)}, caches=${JSON.stringify(seenCacheModes)})`);

    resetPushClientSessionCache();
    await fetchPushConfig({
      force: false,
      fetchImpl: async (_url, opts) => {
        seenCacheModes.push(opts?.cache);
        return jsonResponse({ configured: false, vapidPublicKey: null });
      }
    });
    assert(seenCacheModes[1] === "default", `push-client fetchPushConfig must use cache:'default' when force:false (got ${seenCacheModes[1]})`);

    const decoded = urlBase64ToUint8Array("SGVsbG8");
    assert(decoded instanceof Uint8Array && decoded.length === 5, "urlBase64ToUint8Array must decode VAPID base64url strings");
  });

  // 8b. push-client.js defaultFetch must preserve `this === globalThis` (Safari/iOS & Firefox strict Window.fetch binding)
  const mockReg = createMockPushReg({ endpoint: "https://fcm.googleapis.com/fcm/send/strict-client-check" });
  const strictClientUrls = [];
  const strictPushApiFetch = createPushApiFetch({
    onCall: ({ url }) => { strictClientUrls.push(url); },
    subscribeRes: () => jsonResponse({
      ok: true,
      fcmToken: "fcm-strict-client-token",
      bucketId: baghdadBucketId,
      topics: [`amli_${baghdadBucketId}_subh`]
    })
  });
  await withPushWorshipEnv(
    {
      reg: mockReg,
      fetch: function strictBrowserFetch(url, opts) {
        if (this !== globalThis) {
          throw new TypeError("Illegal invocation");
        }
        return strictPushApiFetch(url, opts);
      }
    },
    async () => {
      resetPushClientSessionCache();
      const strictCfg = await fetchPushConfig({ force: true });
      assert(strictCfg.configured === true && Boolean(strictCfg.vapidPublicKey), `push-client fetchPushConfig must work under strict globalThis.fetch binding (got ${JSON.stringify(strictCfg)})`);

      const strictSync = await syncWebPushSubscription({ force: true });
      assert(strictSync.ok === true && strictSync.active === true && strictSync.topics.length === 1, `push-client syncWebPushSubscription must work under strict globalThis.fetch binding (got ${JSON.stringify(strictSync)})`);

      const strictUnsub = await unsubscribeWebPush();
      assert(strictUnsub.ok === true && strictClientUrls.includes("/api/push/config") && strictClientUrls.includes("/api/push/subscribe") && strictClientUrls.includes("/api/push/unsubscribe"), `push-client unsubscribeWebPush must work under strict globalThis.fetch binding (urls=${JSON.stringify(strictClientUrls)})`);
    }
  );

  // 8c. Deferred /api/push/config fetch, 0-fetch cached sync, 503 subscribe degradation,
  //     VAPID key rotation, serialized concurrent sync + stale-write guard, and disabled-alert unsubscribe.
  {
    let activeSubUnsubCount = 0;
    let activeSubSubscribeCount = 0;
    const onUnsub = () => { activeSubUnsubCount++; currentSub = null; return true; };
    let currentSub = makeMockPushSub("https://fcm.googleapis.com/fcm/send/v1", { keys: { p256dh: "k1", auth: "a1" }, applicationServerKey: urlBase64ToUint8Array(TEST_VAPID_KEY), onUnsubscribe: onUnsub });
    const rotReg = {
      active: { postMessage() {} },
      pushManager: {
        getSubscription: async () => currentSub,
        subscribe: async ({ applicationServerKey }) => {
          activeSubSubscribeCount++;
          currentSub = makeMockPushSub(`https://fcm.googleapis.com/fcm/send/v${activeSubSubscribeCount + 1}`, { keys: { p256dh: "k2", auth: "a2" }, applicationServerKey, onUnsubscribe: onUnsub });
          return currentSub;
        }
      }
    };

    await withPushWorshipEnv(
      {
        reg: rotReg,
        fetch: async () => new Response("Unexpected global fetch", { status: 500 })
      },
      async () => {
        resetPushClientSessionCache();
        const vapidV1 = TEST_VAPID_KEY;
        const vapidV2 = "BOrRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7AA";

        // Initial sync populates localStorage and rotates orphaned browser subscription when stored fcmToken is missing
        const initCalls = [];
        const initRes = await syncPush({
          vapidPublicKey: vapidV1,
          onCall: call => initCalls.push({ url: call.url, cache: call.cache, body: call.body }),
          subscribeRes: () => jsonResponse({ ok: true, fcmToken: "tok-1", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] })
        });
        assert(initRes.ok === true && initCalls.length === 2 && activeSubUnsubCount === 1 && activeSubSubscribeCount === 1, `Initial sync with orphaned browser subscription must rotate subscription and call config+subscribe (calls=${initCalls.length}, unsub=${activeSubUnsubCount}, sub=${activeSubSubscribeCount})`);

        // Repeat sync with unchanged signature (even after session cache reset, simulating MPA reload) -> 0 fetch calls!
        resetPushClientSessionCache();
        let repeatFetchCount = 0;
        const cachedRes = await syncWebPushSubscription({
          force: false,
          fetchImpl: async () => { repeatFetchCount++; return new Response("Should not fetch", { status: 500 }); }
        });
        assert(cachedRes.ok === true && cachedRes.cached === true && repeatFetchCount === 0, `Matching stored signature must return cached:true with 0 fetch calls (got fetches=${repeatFetchCount}, res=${JSON.stringify(cachedRes)})`);

        // Stale stored state (> 7 days old) must NOT short-circuit even with matching signature
        {
          const curStored = getStoredWebPushState();
          seedStoredPushState({ ...curStored, updatedAt: Date.now() - 8 * 24 * 60 * 60 * 1000 });
          const ttlCalls = [];
          const ttlRes = await syncPush({
            vapidPublicKey: vapidV1,
            onCall: ({ url }) => ttlCalls.push(url),
            subscribeRes: () => jsonResponse({ ok: true, fcmToken: "tok-1", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] })
          });
          assert(ttlRes.ok === true && ttlRes.cached !== true && ttlCalls.includes("/api/push/subscribe"), `Stored push state older than 7 days must re-sync instead of returning cached (calls=${JSON.stringify(ttlCalls)}, res=${JSON.stringify(ttlRes)})`);
        }

        // Changed signature with existing fcmToken -> 0 /api/push/config calls, direct /api/push/subscribe; 503 degrades cleanly
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 15 };
        const changedCalls = [];
        const unconf503Res = await syncWebPushSubscription({
          force: false,
          fetchImpl: async (url) => {
            changedCalls.push(String(url));
            return jsonResponse({ ok: false, configured: false }, 503);
          }
        });
        assert(changedCalls.length === 1 && changedCalls[0] === "/api/push/subscribe" && unconf503Res.ok === false && unconf503Res.configured === false && unconf503Res.reason === "unconfigured", `Changed signature with existing fcmToken must skip /api/push/config and handle 503 as unconfigured (calls=${JSON.stringify(changedCalls)}, res=${JSON.stringify(unconf503Res)})`);

        // force: true fetches /api/push/config with cache:'no-store' and rotates subscription on VAPID key change
        const rotCalls = [];
        const rotRes = await syncPush({
          vapidPublicKey: vapidV2,
          onCall: call => rotCalls.push({ url: call.url, cache: call.cache, body: call.body }),
          subscribeRes: () => jsonResponse({ ok: true, fcmToken: "tok-2", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh_pre15`] })
        }, { force: true });
        assert(rotRes.ok === true && rotCalls[0]?.url === "/api/push/config" && rotCalls[0]?.cache === "no-store" && rotCalls[1]?.url === "/api/push/subscribe" && rotCalls[1]?.body?.fcmToken === undefined && activeSubUnsubCount === 2 && activeSubSubscribeCount === 2 && getStoredWebPushState()?.fcmToken === "tok-2", `force:true VAPID rotation must bypass cache, unsubscribe stale sub, and omit old fcmToken (calls=${JSON.stringify(rotCalls)})`);

        // Serialized concurrent sync with mid-flight preference edit must run follow-up pass & persist newer signature
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 5 };
        const firstSubStarted = createDeferred();
        const firstSubGate = createDeferred();
        const serialSubBodies = [];
        const serialFetch = async (url, opts) => {
          const body = JSON.parse(opts.body);
          serialSubBodies.push(body);
          if (serialSubBodies.length === 1) {
            firstSubStarted.resolve();
            await firstSubGate.promise;
          }
          return jsonResponse({
            ok: true,
            fcmToken: "tok-2",
            bucketId: baghdadBucketId,
            topics: [`amli_${baghdadBucketId}_subh_pre${body.alertPrefs.preAlertMinutes}`]
          });
        };

        const p1 = syncWebPushSubscription({ force: false, fetchImpl: serialFetch });
        await firstSubStarted.promise;
        // Mutate state mid-flight and fire overlapping sync
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 10 };
        const p2 = syncWebPushSubscription({ force: false, fetchImpl: serialFetch });
        firstSubGate.resolve();
        const [r1, r2] = await Promise.all([p1, p2]);
        assert(serialSubBodies.length === 2 && serialSubBodies[0].alertPrefs.preAlertMinutes === 5 && serialSubBodies[1].alertPrefs.preAlertMinutes === 10 && r1.ok === true && r2.ok === true && r2.topics[0].endsWith("_pre10") && getStoredWebPushState()?.topics?.[0]?.endsWith("_pre10"), `Concurrent sync with mid-flight edit must serialize follow-up pass (bodies=${JSON.stringify(serialSubBodies.map(b => b.alertPrefs.preAlertMinutes))}, stored=${JSON.stringify(getStoredWebPushState())})`);

        // In-flight sync racing with unsubscribeWebPush must NOT overwrite cleared storage and must unsubscribe returned token
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 15 };
        const raceStarted = createDeferred();
        const raceGate = createDeferred();
        const raceUnsubTokens = [];
        const raceFetch = createPushApiFetch({
          onSubscribe: async () => {
            raceStarted.resolve();
            await raceGate.promise;
            return jsonResponse({ ok: true, fcmToken: "tok-race", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] });
          },
          onUnsubscribe: body => {
            raceUnsubTokens.push(body.fcmToken);
            return jsonResponse({ ok: true });
          }
        });
        const raceSyncP = syncWebPushSubscription({ force: false, fetchImpl: raceFetch });
        await raceStarted.promise;
        await unsubscribeWebPush({ fetchImpl: raceFetch });
        raceGate.resolve();
        const raceRes = await raceSyncP;
        assert(raceRes.ok === false && raceRes.reason === "disabled" && getStoredWebPushState() === null && raceUnsubTokens.includes("tok-race"), `In-flight sync racing with unsubscribeWebPush must not save stale state and must unsubscribe returned token (res=${JSON.stringify(raceRes)}, unsubs=${JSON.stringify(raceUnsubTokens)})`);

        // triggerBackgroundAlertSync when alerts are disabled must clear local SW schedule AND unsubscribe Web Push
        seedStoredPushState({ fcmToken: "tok-bg-unsub", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`], sig: "old-sig" });
        const bgUnsubCalls = [];
        globalThis.fetch = createPushApiFetch({
          onUnsubscribe: body => {
            bgUnsubCalls.push(body);
            return jsonResponse({ ok: true });
          }
        });
        state.alertPrefs = { ...state.alertPrefs, enabled: false };
        const bgSchedule = triggerBackgroundAlertSync({ now: new Date("2026-12-25T10:00:00Z"), force: true });
        await sleepReal(30);
        assert(bgSchedule && Array.isArray(bgSchedule.stations) && bgSchedule.stations.length === 0 && getStoredWebPushState() === null && bgUnsubCalls.length === 1 && bgUnsubCalls[0].fcmToken === "tok-bg-unsub", `triggerBackgroundAlertSync with disabled alerts must unsubscribe Web Push (stored=${JSON.stringify(getStoredWebPushState())}, calls=${JSON.stringify(bgUnsubCalls)})`);

        // 8d. Endpoint verification (missing stored endpoint auto-heal, changed endpoint rotation, missing browser sub) + HTTP 410 tokenInvalid recovery
        state.alertPrefs = { ...state.alertPrefs, enabled: true, preAlertMinutes: 0 };
        resetPushClientSessionCache();
        // Seed legacy amli-v103 stored state (no endpoint field) with matching sig
        const v103InitRes = await syncPush({
          vapidPublicKey: vapidV1,
          subscribeRes: () => jsonResponse({ ok: true, fcmToken: "tok-v103", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] })
        }, { force: true });
        assert(v103InitRes.ok === true && Boolean(getStoredWebPushState()?.endpoint), "Successful sync must persist browser PushSubscription endpoint");
        const savedWithEndpoint = getStoredWebPushState();
        // Simulate legacy amli-v103 user without endpoint field -> must auto-heal with forceTopicSync:true
        seedStoredPushState({ ...savedWithEndpoint, endpoint: undefined });
        const healBodies = [];
        const healRes = await syncPush({
          vapidPublicKey: vapidV1,
          onSubscribe: body => {
            healBodies.push(body);
            return jsonResponse({ ok: true, fcmToken: "tok-v103", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] });
          }
        });
        assert(healRes.ok === true && healRes.cached !== true && healBodies.length === 1 && healBodies[0].forceTopicSync === true && Boolean(healBodies[0].subscription?.endpoint) && Boolean(getStoredWebPushState()?.endpoint), `Missing stored endpoint (amli-v103 upgrade) must auto-heal with subscription + forceTopicSync:true (bodies=${JSON.stringify(healBodies)})`);

        // Simulate browser PushSubscription endpoint change -> must detect mismatch, omit old fcmToken & previousTopics, and forceTopicSync:true
        currentSub = makeMockPushSub("https://fcm.googleapis.com/fcm/send/rotated-by-browser", {
          keys: { p256dh: "k3", auth: "a3" },
          applicationServerKey: currentSub.options.applicationServerKey,
          onUnsubscribe: onUnsub
        });
        const rotDetectBodies = [];
        const rotDetectRes = await syncPush({
          vapidPublicKey: vapidV1,
          onSubscribe: body => {
            rotDetectBodies.push(body);
            return jsonResponse({ ok: true, fcmToken: "tok-rot-browser", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] });
          }
        });
        assert(rotDetectRes.ok === true && rotDetectBodies.length === 1 && rotDetectBodies[0].fcmToken === undefined && Array.isArray(rotDetectBodies[0].previousTopics) && rotDetectBodies[0].previousTopics.length === 0 && rotDetectBodies[0].forceTopicSync === true && getStoredWebPushState()?.endpoint === "https://fcm.googleapis.com/fcm/send/rotated-by-browser", `Changed browser PushSubscription endpoint must omit old fcmToken/previousTopics and forceTopicSync (bodies=${JSON.stringify(rotDetectBodies)})`);

        // Simulate HTTP 410 tokenInvalid response -> must rotate subscription and retry once
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 5 };
        const retry410Bodies = [];
        const res410 = await syncPush({
          vapidPublicKey: vapidV1,
          onSubscribe: b => {
            retry410Bodies.push(b);
            if (retry410Bodies.length === 1) {
              return jsonResponse({ ok: false, tokenInvalid: true, error: "FCM topic sync failed: NOT_FOUND" }, 410);
            }
            return jsonResponse({ ok: true, fcmToken: "tok-after-410", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh_pre5`] });
          }
        });
        assert(res410.ok === true && retry410Bodies.length === 2 && retry410Bodies[0].fcmToken === "tok-rot-browser" && retry410Bodies[1].fcmToken === undefined && retry410Bodies[1].previousTopics.length === 0 && retry410Bodies[1].forceTopicSync === true && getStoredWebPushState()?.fcmToken === "tok-after-410", `HTTP 410 tokenInvalid must clear stale token, rotate subscription, and retry once (bodies=${JSON.stringify(retry410Bodies)}, res=${JSON.stringify(res410)})`);

        // 8e. SW CacheStorage ALERT_FIRED_KEY merge + cold app-open deed flood suppression vs live per-deed timer firing
        {
          const dayNow = new Date("2026-12-25T05:43:00+03:00");
          const swFiredTag = "2026-12-25-subh";
          await withSwHydrationEnv(
            { swCacheData: { [swFiredTag]: true }, cloneWindow: true },
            async ({ shown: shownForeground }) => {
              const mergedCount = await hydrateFiredAlertsFromSwCache(dayNow);
              assert(mergedCount >= 1 && state.firedToday[swFiredTag] === true, `hydrateFiredAlertsFromSwCache must merge SW-fired tags into state.firedToday (merged=${mergedCount})`);

              const deedPast1 = { id: "deed_9", deedId: 9, slotKey: "0540", name: "دعاء الصباح", time: new Date("2026-12-25T05:40:00+03:00"), alertKind: "dua", url: "/aml?id=9", isDeedAlert: true };
              const deedPast2 = { id: "deed_10", deedId: 10, slotKey: "0541", name: "دعاء العهد", time: new Date("2026-12-25T05:41:00+03:00"), alertKind: "dua", url: "/aml?id=10", isDeedAlert: true };
              const subhAlreadySw = { id: "subh", name: "صلاة الصبح", time: new Date("2026-12-25T05:40:00+03:00") };
              const dhuhrUnfired = { id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-12-25T05:42:00+03:00") };

              // Cold hydration: past deeds are silently marked (0 notifications), SW-fired subh is skipped, unfired obligatory dhuhr still fires
              checkStationNotifications(dayNow, [], [subhAlreadySw, deedPast1, deedPast2, dhuhrUnfired], { isColdHydration: true });
              await sleepReal(10);
              assert(shownForeground.length === 1 && shownForeground[0].opts?.data?.stationId === "dhuhr" && state.firedToday["2026-12-25-deed-9-0540"] === true && state.firedToday["2026-12-25-deed-10-0541"] === true, `Cold hydration must suppress past deed flood, skip SW-fired subh, and keep unfired obligatory prayer catchup (shown=${JSON.stringify(shownForeground.map(n => n.opts?.tag))})`);

              // Live foreground tick (isColdHydration: false): individual timed deed fires normally with alertKind:'dua' and /aml?id=
              shownForeground.length = 0;
              const liveDeed = { id: "deed_11", deedId: 11, slotKey: "0543", name: "دعاء الحزين", time: new Date("2026-12-25T05:43:00+03:00"), alertKind: "dua", url: "/aml?id=11", isDeedAlert: true };
              checkStationNotifications(dayNow, [], [liveDeed], { isColdHydration: false });
              await sleepReal(10);
              assert(shownForeground.length === 1 && shownForeground[0].opts?.tag === "2026-12-25-deed-11-0543" && shownForeground[0].opts?.data?.alertKind === "dua" && shownForeground[0].opts?.data?.url === "/aml?id=11", `Live foreground tick must still fire individual timed deeds with alertKind:'dua' and /aml?id= (shown=${JSON.stringify(shownForeground)})`);
            }
          );
        }
      }
    );
  }

  // 9. Rank-1 Worker Push Parity & Free Tier Hardening regression suite
  {
    // 9a. Shuruq parity (min(sunrise+15m, dhuhr)), fasting stations (Ramadan obligatory vs recommended), and 6 Nafilah on deeds topic
    const ramadanStart = new Date("2027-02-08T00:00:00+03:00"); // 1 Ramadan 1448
    const ramadanPre = precomputeBaghdad({ preOffsets: [10], startDate: ramadanStart, horizonDays: 2 });
    const astroRamDay = AstroEngine.computePrayerTimes(
      { lat: baghdadIn.lat, lng: baghdadIn.lng },
      new Date("2027-02-08T12:00:00+03:00"),
      { method: "Jafari" },
      { timeZone: baghdadIn.timezone }
    );
    const shuruqRow = ramadanPre.rows.find(r => r.tag === "2027-02-08-shuruq");
    const expectedShuruqSec = Math.round(computeShuruqStart(astroRamDay.pt).getTime() / 1000);
    assert(shuruqRow && shuruqRow.fire_at_utc === expectedShuruqSec, `shuruq push row must equal computeShuruqStart(pt) (got ${shuruqRow?.fire_at_utc}, expected ${expectedShuruqSec})`);

    const imsakRow = ramadanPre.rows.find(r => r.tag === "2027-02-08-imsak");
    const imsakPreRow = ramadanPre.rows.find(r => r.tag === "2027-02-08-imsak-pre-10");
    const iftarRow = ramadanPre.rows.find(r => r.tag === "2027-02-08-iftar");
    const expectedImsakSec = Math.round((astroRamDay.pt.fajr.getTime() - 10 * 60_000) / 1000);
    const expectedIftarSec = Math.round(astroRamDay.pt.maghrib.getTime() / 1000);
    assert(imsakRow && imsakRow.fire_at_utc === expectedImsakSec && imsakRow.fasting_type === "obligatory" && imsakPreRow && imsakPreRow.fire_at_utc === expectedImsakSec - 600 && iftarRow && iftarRow.fire_at_utc === expectedIftarSec && iftarRow.fasting_type === "obligatory", `Ramadan fasting rows must emit obligatory imsak/iftar with pre-alert (imsak=${JSON.stringify(imsakRow)}, iftar=${JSON.stringify(iftarRow)})`);
    const ramImsakPayload = buildPushNotificationPayload(imsakRow);
    assert(ramImsakPayload.alertKind === "adhan" && ramImsakPayload.fastingType === "obligatory" && ramImsakPayload.url === "/?playAdhan=imsak&fastingType=obligatory", `Ramadan imsak payload must emit alertKind='adhan' & fastingType='obligatory' (got ${JSON.stringify(ramImsakPayload)})`);

    // Non-fasting day vs recommended fasting day (Monday/Thursday)
    const shawwalPre = precomputeBaghdad({
      preOffsets: [],
      startDate: new Date("2027-03-10T00:00:00+03:00"), // 1 Shawwal (Eid al-Fitr, prohibited) .. 5 Shawwal
      horizonDays: 5
    });
    assert(!shawwalPre.rows.some(r => r.tag === "2027-03-10-imsak" || r.tag === "2027-03-10-iftar"), "Eid al-Fitr (1 Shawwal) must NOT schedule imsak or iftar rows");
    const recImsakRow = shawwalPre.rows.find(r => r.station_id === "imsak" && r.fasting_type === "recommended");
    assert(Boolean(recImsakRow), "Recommended fasting day (e.g. Thursday in Shawwal) must schedule imsak with fasting_type='recommended'");

    // All 5 alerted Nafilah stations on nawafil topic matching computeNafilahStartTimes with zero pre-alerts (ghufayla & midnight excluded)
    const expectedNafilah = computeNafilahStartTimes({
      dayPt: astroRamDay.pt,
      eveningPt: astroRamDay.pt,
      eveningSunnah: astroRamDay.sunnah
    });
    const nafilahIds = ["nafila_fajr", "nafila_dhuhr", "nafila_asr", "nafila_maghrib", "watira"];
    for (const nid of nafilahIds) {
      const nRow = ramadanPre.rows.find(r => r.tag === `2027-02-08-${nid}`);
      const expSec = Math.round(expectedNafilah[nid].getTime() / 1000);
      assert(nRow && nRow.topic === `amli_${baghdadBucketId}_nawafil` && nRow.fire_at_utc === expSec && nRow.is_pre_alert === 0, `Nafilah ${nid} must schedule on nawafil topic at exact computeNafilahStartTimes time (got ${JSON.stringify(nRow)}, expSec=${expSec})`);
      assert(!ramadanPre.rows.some(r => r.tag === `2027-02-08-${nid}-pre-10`), `Nafilah ${nid} must NOT emit pre-alert rows`);
    }
    assert(!ramadanPre.rows.some(r => r.station_id === "ghufayla" || String(r.tag || "").includes("ghufayla")), "ghufayla must NOT be scheduled for Web Push alerts");
    assert(!ramadanPre.rows.some(r => r.station_id === "midnight" || String(r.tag || "").includes("midnight")), "midnight must NOT be scheduled for Web Push alerts");
    // Legacy pending ghufayla, midnight, and nafilah-on-deeds rows already in D1 must never be claimed by claimDueSchedules
    {
      const { db: legacyDb } = await createWorkerD1Fixture({ buckets: [{}] });
      const legacyFireSec = Math.floor(Date.parse("2027-02-08T15:00:00Z") / 1000);
      await persistBucketSchedules(legacyDb, baghdadBucketId, [
        {
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_deeds`,
          station_id: "ghufayla",
          station_name: "صلاة الغفيلة",
          is_pre_alert: 0,
          pre_alert_minutes: 0,
          formatted_time: "٦:٠٠ م",
          tag: "2027-02-08-ghufayla",
          fire_at_utc: legacyFireSec,
          fasting_type: ""
        },
        {
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_midnight`,
          station_id: "midnight",
          station_name: "منتصف الليل الشرعي",
          is_pre_alert: 0,
          pre_alert_minutes: 0,
          formatted_time: "١١:٣٠ م",
          tag: "2027-02-08-midnight",
          fire_at_utc: legacyFireSec,
          fasting_type: ""
        },
        {
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_deeds`,
          station_id: "nafila_maghrib",
          station_name: "نافلة المغرب",
          is_pre_alert: 0,
          pre_alert_minutes: 0,
          formatted_time: "٦:١٠ م",
          tag: "2027-02-08-nafila_maghrib-legacy",
          fire_at_utc: legacyFireSec,
          fasting_type: ""
        }
      ], "2027-02-10", legacyFireSec - 60);
      const legacyClaimed = await claimDueSchedules(legacyDb, {
        windowStartSec: legacyFireSec - 60,
        windowEndSec: legacyFireSec + 60,
        nowSec: legacyFireSec
      });
      assert(legacyClaimed.length === 0, `claimDueSchedules must never claim legacy pending ghufayla, midnight, or nafilah-on-deeds rows (got ${legacyClaimed.length})`);
    }

    // Max topics <= 21 (midnight removed, nawafil separated) and worst-case bucket switch <= 45 external subrequests
    const allEnabledPrefs = {
      enabled: true, fajr: true, shuruq: true, dhuhr: true, asr: true, maghrib: true, isha: true,
      imsak: true, iftar: true, nawafil: true, nightPrayer: true, extraStations: true, hijriOccasions: true,
      preAlertMinutes: 10
    };
    const maxTopicsA = resolveSubscribedTopics(baghdadBucketId, allEnabledPrefs).topics;
    const maxTopicsB = resolveSubscribedTopics(londonBucketId, allEnabledPrefs).topics;
    assert(maxTopicsA.length === 21 && maxTopicsB.length === 21, `All-enabled user must have exactly 21 topics (got ${maxTopicsA.length})`);
    // Worst-case switch: 1 OAuth + 21 remove + 21 add = 43 <= 45
    const worstCaseSwitchSubrequests = 1 + maxTopicsA.length + maxTopicsB.length;
    assert(worstCaseSwitchSubrequests <= 45, `Worst-case bucket switch must be <= 45 external subrequests (got ${worstCaseSwitchSubrequests})`);

    // 9b. 0.1-degree quantization & neighborhood consolidation + hijriOffset bucket distinction & shifting
    assert(quantizeCoord(33.3152) === 33.3 && quantizeCoord(33.349) === 33.3 && quantizeCoord(44.3661) === 44.4, "quantizeCoord must round to 0.1 degrees");
    const hoodA = await computeBucketId(normalizeBucketInput({ coords: { lat: 33.31, lng: 44.36 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" } }));
    const hoodB = await computeBucketId(normalizeBucketInput({ coords: { lat: 33.34, lng: 44.44 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" } }));
    assert(hoodA === hoodB, `Adjacent neighborhood coords within 0.1 deg must share one bucket_id (${hoodA} vs ${hoodB})`);

    const offsetBucket0 = await computeBucketId(normalizeBucketInput({ coords: { lat: 33.32, lng: 44.37 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, hijriOffset: 0 }));
    const offsetBucketPlus1 = await computeBucketId(normalizeBucketInput({ coords: { lat: 33.32, lng: 44.37 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, hijriOffset: 1 }));
    assert(offsetBucket0 !== offsetBucketPlus1, "Non-zero hijriOffset must produce a distinct bucket_id");

    // hijriOffset = +1 shifts 27 Rajab 1448 (normally 2027-01-05) to 2027-01-04
    const shiftedPre = precomputeBucketSchedules({
      bucketId: offsetBucketPlus1,
      lat: 33.3,
      lng: 44.4,
      timezone: "Asia/Baghdad",
      calcSettings: { method: "Jafari" },
      hijriOffset: 1,
      preOffsets: [],
      startDate: new Date("2027-01-04T00:00:00+03:00"),
      horizonDays: 4
    });
    const shiftedMabath = shiftedPre.rows.find(r => r.station_id === "hijri_occ_7_27");
    assert(shiftedMabath && shiftedMabath.tag.startsWith("2027-01-04-"), `hijriOffset=+1 must shift 27 Rajab occasion to 2027-01-04 (got ${shiftedMabath?.tag})`);

    // Same-day Hijri occasion detection (dayOffset = 0)
    const mabathDayDate = new Date("2027-01-05T03:00:00+03:00"); // 27 Rajab 1448
    const sameDayPre = precomputeBucketSchedules({
      bucketId: offsetBucket0,
      lat: 33.3,
      lng: 44.4,
      timezone: "Asia/Baghdad",
      calcSettings: { method: "Jafari" },
      hijriOffset: 0,
      preOffsets: [],
      startDate: mabathDayDate,
      horizonDays: 1
    });
    assert(sameDayPre.rows.some(r => r.station_id === "hijri_occ_7_27"), "precomputeBucketSchedules(horizonDays: 1) must include same-day occasion (dayOffset=0)");
    const sameDayOffsetPre = precomputeBucketSchedules({
      bucketId: offsetBucketPlus1,
      lat: 33.3,
      lng: 44.4,
      timezone: "Asia/Baghdad",
      calcSettings: { method: "Jafari" },
      hijriOffset: 1,
      preOffsets: [],
      startDate: new Date("2027-01-04T03:00:00+03:00"),
      horizonDays: 1
    });
    assert(sameDayOffsetPre.rows.some(r => r.station_id === "hijri_occ_7_27"), "precomputeBucketSchedules(horizonDays: 1) must honor hijriOffset for dayOffset=0");

    // Memoized resolveHijriCivilDate invokes HIJRI_INTL at most once per unique civil day
    if (HIJRI_INTL && typeof HIJRI_INTL.formatToParts === "function") {
      const origFormatToParts = HIJRI_INTL.formatToParts;
      let hijriIntlCalls = 0;
      withPatched(
        HIJRI_INTL,
        { formatToParts(...args) { hijriIntlCalls++; return origFormatToParts.apply(this, args); } },
        () => {
          const firstCall = resolveHijriCivilDate(2031, 6, 15);
          const secondCall = resolveHijriCivilDate(2031, 6, 15);
          const thirdCall = resolveHijriCivilDate(2031, 6, 15);
          assert(hijriIntlCalls === 1 && firstCall && secondCall && thirdCall && firstCall.year === secondCall.year && firstCall.month === secondCall.month && firstCall.day === secondCall.day, `resolveHijriCivilDate must memoize per civil date (intlCalls=${hijriIntlCalls})`);
        }
      );
    }

    // 9c. Client cityLabel (cityAr) + hijriOffset in /api/push/subscribe body
    await withPushWorshipEnv(
      {
        reg: createMockPushReg({ endpoint: "https://fcm.googleapis.com/fcm/send/city-test", active: false }),
        fetch: async () => jsonResponse({})
      },
      async () => {
        resetPushClientSessionCache();
        state.coords = { lat: 33.3152, lng: 44.3661 };
        state.location = { cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad" };
        state.hijriOffset = -1;
        state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true, preAlertMinutes: 0 };
        const capturedBodies = [];
        await syncPush({
          onSubscribe: body => {
            capturedBodies.push(body);
            return jsonResponse({ ok: true, fcmToken: "tok-city", bucketId: offsetBucket0, topics: [`amli_${offsetBucket0}_subh`] });
          }
        }, { force: true });
        assert(capturedBodies.length === 1 && capturedBodies[0].cityLabel === "بغداد" && capturedBodies[0].hijriOffset === -1, `Client /api/push/subscribe must send state.location.cityAr as cityLabel and state.hijriOffset (got ${JSON.stringify(capturedBodies[0])})`);
        state.hijriOffset = 0;
      }
    );

    // 9d. Dispatch hardening: accessTokenPromise rejection releases to pending, HTTP 401 refreshes once, HTTP 429/5xx releases to pending
    {
      const retryMinSec = baseMinSec + 18000;
      const { db: retryDb, res: tokFailRes } = await runCronDispatch({
        nowSec: retryMinSec,
        resetTokenCache: true,
        rows: [
          makeBaghdadRow({ station_id: "subh", station_name: "صلاة الصبح", formatted_time: "05:00 ص", tag: "tok-err-1", fire_at_utc: retryMinSec + 5 }),
          makeBaghdadRow({ station_id: "dhuhr", tag: "tok-err-2", fire_at_utc: retryMinSec + 10 })
        ],
        nowFn: () => (retryMinSec + 5) * 1000,
        sleepFn: async () => {},
        fetchImpl: async () => new Response("OAuth down", { status: 503 })
      });
      const tokFailStatuses = getSchedules(retryDb).map(r => r.status);
      assert(tokFailRes.retried === 2 && tokFailStatuses.every(s => s === "pending"), `OAuth2 accessTokenPromise rejection must release all remaining claimed rows back to pending (res=${JSON.stringify(tokFailRes)}, statuses=${JSON.stringify(tokFailStatuses)})`);

      // HTTP 401 triggers single forced token refresh + retry; HTTP 429 & 503 release back to pending
      const fcmRetryMinSec = retryMinSec + 3600;
      let oauthCalls401 = 0;
      const { db: fcmRetryDb, res: fcmRetryRes } = await runCronDispatch({
        nowSec: fcmRetryMinSec,
        resetTokenCache: true,
        rows: [
          makeBaghdadRow({ station_id: "subh", station_name: "صلاة الصبح", formatted_time: "05:00 ص", tag: "retry-401", fire_at_utc: fcmRetryMinSec + 5 }),
          makeBaghdadRow({ station_id: "dhuhr", tag: "retry-429", fire_at_utc: fcmRetryMinSec + 5 }),
          makeBaghdadRow({ station_id: "asr", station_name: "صلاة العصر", formatted_time: "03:00 م", tag: "retry-503", fire_at_utc: fcmRetryMinSec + 5 })
        ],
        nowFn: () => (fcmRetryMinSec + 5) * 1000,
        sleepFn: async () => {},
        onOAuth: () => {
          oauthCalls401++;
          return jsonResponse({ access_token: `ya29.tok-${oauthCalls401}`, expires_in: 3600 });
        },
        onSend: (parsed, _u, opts) => {
          const tag = parsed.message.data.tag;
          if (tag === "retry-401") {
            return opts.headers.authorization === "Bearer ya29.tok-1" ? new Response("Unauthorized", { status: 401 }) : jsonResponse({ name: "ok" });
          }
          if (tag === "retry-429") return new Response("Rate limited", { status: 429 });
          if (tag === "retry-503") return new Response("Unavailable", { status: 503 });
          return jsonResponse({ name: "ok" });
        }
      });
      const byTagRetry = getScheduleStatusMap(fcmRetryDb);
      assert(oauthCalls401 === 2 && fcmRetryRes.sent === 1 && fcmRetryRes.retried === 2 && fcmRetryRes.failed === 0 && byTagRetry.get("retry-401") === "sent" && byTagRetry.get("retry-429") === "pending" && byTagRetry.get("retry-503") === "pending", `HTTP 401 must refresh OAuth2 token once & succeed; 429/503 must release to pending (oauthCalls=${oauthCalls401}, res=${JSON.stringify(fcmRetryRes)}, map=${JSON.stringify(Object.fromEntries(byTagRetry))})`);
    }

    // 9e. Obligatory prayer priority ahead of deeds/Nafilah, concurrent preAlertMinutes merge, MAX(1,...) floor, and ON CONFLICT DO UPDATE pending refresh
    {
      const { db: prioDb } = await createWorkerD1Fixture({ buckets: [{}] });
      const prioSec = baseMinSec + 25200;
      const prioRows = [];
      for (let i = 0; i < 40; i++) {
        prioRows.push(makeScheduleRow({
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_deeds`,
          station_id: `deeds_slot_${i}`,
          station_name: JSON.stringify([{ id: i + 1, t: "دعاء" }]),
          formatted_time: "12:00 م",
          tag: `prio-deed-${i}`,
          fire_at_utc: prioSec + 10
        }));
      }
      for (let i = 0; i < 10; i++) {
        prioRows.push(makeScheduleRow({
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_dhuhr`,
          station_id: "dhuhr",
          station_name: "صلاة الظهر",
          formatted_time: "12:00 م",
          tag: `prio-oblig-${i}`,
          fire_at_utc: prioSec + 10
        }));
      }
      await persistBucketSchedules(prioDb, baghdadBucketId, prioRows, "2027-01-15", prioSec);
      const claimedPrio = await claimDueSchedules(prioDb, { windowStartSec: prioSec, windowEndSec: prioSec + 60, nowSec: prioSec, limit: 45 });
      const claimedOblig = claimedPrio.filter(r => r.station_id === "dhuhr").length;
      assert(claimedOblig === 10 && claimedPrio[0].station_id === "dhuhr", `All 10 obligatory prayers must be claimed ahead of deeds_slot_* rows (claimedOblig=${claimedOblig})`);

      // ON CONFLICT(topic, tag) DO UPDATE refreshes stale pending row but preserves sent row
      const refreshRow = makeScheduleRow({ bucket_id: baghdadBucketId, topic: `amli_${baghdadBucketId}_shuruq`, station_id: "shuruq", station_name: "الشروق", formatted_time: "07:00 ص", tag: "2027-02-01-shuruq", fire_at_utc: prioSec + 500 });
      const sentRow = makeScheduleRow({ bucket_id: baghdadBucketId, topic: `amli_${baghdadBucketId}_subh`, station_id: "subh", station_name: "صلاة الصبح", formatted_time: "05:30 ص", tag: "2027-02-01-subh", fire_at_utc: prioSec + 400 });
      await persistBucketSchedules(prioDb, baghdadBucketId, [refreshRow, sentRow], "2027-02-01", prioSec);
      prioDb.db.prepare("UPDATE push_schedules SET status = 'sent' WHERE tag = ?").run("2027-02-01-subh");
      await persistBucketSchedules(
        prioDb,
        baghdadBucketId,
        [
          { ...refreshRow, fire_at_utc: prioSec + 1400, formatted_time: "07:15 ص" },
          { ...sentRow, fire_at_utc: prioSec + 9999, formatted_time: "09:00 ص" }
        ],
        "2027-02-01",
        prioSec
      );
      const updatedPending = getSchedules(prioDb).find(r => r.tag === "2027-02-01-shuruq");
      const preservedSent = getSchedules(prioDb).find(r => r.tag === "2027-02-01-subh");
      assert(updatedPending?.fire_at_utc === prioSec + 1400 && updatedPending?.formatted_time === "07:15 ص" && preservedSent?.fire_at_utc === prioSec + 400 && preservedSent?.status === "sent", `ON CONFLICT DO UPDATE must refresh pending rows and preserve sent rows (pending=${JSON.stringify(updatedPending)}, sent=${JSON.stringify(preservedSent)})`);

      // Concurrent /api/push/subscribe with different preAlertMinutes preserves both offsets & MAX(1,...) floor without decrementing unverified previousBucketId
      const victimId = "000000000000dead";
      const concMergeFix = await createWorkerD1Fixture({
        buckets: [{
          bucket_id: victimId, lat: 33.3, lng: 44.4, calc_settings_json: "{}",
          schedule_through_utc: "2027-01-20", created_at_utc: prioSec, updated_at_utc: prioSec, last_active_utc: prioSec
        }]
      });
      const { db: concMergeDb } = concMergeFix;
      await concMergeFix.withFcmFetch(
        { accessToken: "ya29.cm" },
        async () => {
          resetFcmTokenCache();
          const [r5, r15] = await Promise.all([
            concMergeFix.postSubscribe({ coords: { lat: 33.32, lng: 44.37 }, calcSettings: undefined, fcmToken: "tok-c5", previousBucketId: victimId, alertPrefs: { enabled: true, fajr: true, preAlertMinutes: 5 } }),
            concMergeFix.postSubscribe({ coords: { lat: 33.32, lng: 44.37 }, calcSettings: undefined, fcmToken: "tok-c15", previousBucketId: victimId, alertPrefs: { enabled: true, fajr: true, preAlertMinutes: 15 } })
          ]);
          const j5 = await r5.json();
          const mergedBucket = concMergeDb.buckets.get(j5.bucketId);
          const offsets = JSON.parse(mergedBucket?.pre_offsets_json || "[]");
          assert(r5.status === 200 && r15.status === 200 && offsets.includes(5) && offsets.includes(15) && mergedBucket.subscriber_count >= 1 && concMergeDb.buckets.get(victimId).subscriber_count === 1, `Concurrent subscribe must merge [5,15], keep subscriber_count>=1, and NOT decrement unverified previousBucketId (offsets=${JSON.stringify(offsets)}, count=${mergedBucket?.subscriber_count}, victim=${concMergeDb.buckets.get(victimId)?.subscriber_count})`);
        }
      );
    }

    // 10. Client partial-502 appliedTopics recovery, extended buildExcusedWindows (>4 days),
    //     buildPushSyncSignatureFromInputs excusedMuted diff, foreground push deferral, merge-safe saveFiredAlerts,
    //     and cross-tab FIRED_ALERTS_KEY + timerFilters resync
    {
      const swPosted = [];
      let liveEndpoint = "https://fcm.googleapis.com/fcm/send/ep-initial";
      const mockReg = createMockPushReg({
        getEndpoint: () => liveEndpoint,
        postMessage: m => swPosted.push(m)
      });

      await withPushWorshipEnv({ reg: mockReg, fetch: async () => jsonResponse({}) }, async () => {
        const storage = localStorage;
        resetPushClientSessionCache();
        state.coords = { lat: 33.3152, lng: 44.3661 };
        state.location = { cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad" };
        state.hijriOffset = 0;
        state.excusedPauseActive = false;
        state.worshipHistory = {};
        state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true, preAlertMinutes: 0 };

        // 10a. buildPushSyncSignatureFromInputs changes when excusedMuted toggles
        const sigNormal = buildPushSyncSignatureFromInputs({ coords: state.coords, timezone: "Asia/Baghdad", calcSettings: state.calcSettings, prefs: state.alertPrefs, hijriOffset: 0, excusedMuted: false });
        const sigExcused = buildPushSyncSignatureFromInputs({ coords: state.coords, timezone: "Asia/Baghdad", calcSettings: state.calcSettings, prefs: state.alertPrefs, hijriOffset: 0, excusedMuted: true });
        assert(sigNormal !== sigExcused, "buildPushSyncSignatureFromInputs must differ when excusedMuted toggles");

        // 10b. HTTP 502 with appliedTopics saves partial topics and clears sig/updatedAt so next pass retries missing diff
        const subCalls = [];
        let failOnce = true;
        const partialFetch = createPushApiFetch({
          onSubscribe: body => {
            subCalls.push(body);
            if (failOnce) {
              failOnce = false;
              return jsonResponse({
                ok: false,
                fcmToken: "tok-partial-502",
                bucketId: baghdadBucketId,
                appliedTopics: [`amli_${baghdadBucketId}_subh`],
                error: "Partial failure"
              }, 502);
            }
            return jsonResponse({
              ok: true,
              fcmToken: "tok-partial-502",
              bucketId: baghdadBucketId,
              topics: [`amli_${baghdadBucketId}_subh`, `amli_${baghdadBucketId}_dhuhr`, `amli_${baghdadBucketId}_maghrib`]
            });
          }
        });
        const r502 = await syncWebPushSubscription({ force: false, fetchImpl: partialFetch });
        const after502 = getStoredWebPushState();
        assert(r502.ok === false && after502?.fcmToken === "tok-partial-502" && after502?.topics?.length === 1 && after502?.sig === "" && after502?.updatedAt === 0, `HTTP 502 with appliedTopics must persist appliedTopics and clear sig/updatedAt (stored=${JSON.stringify(after502)})`);
        const rRetry = await syncWebPushSubscription({ force: false, fetchImpl: partialFetch });
        assert(rRetry.ok === true && subCalls.length === 2 && Array.isArray(subCalls[1].previousTopics) && subCalls[1].previousTopics.length === 1 && swPosted.some(m => m.type === "SYNC_PUSH_CONTEXT" && m.context?.fcmToken === "tok-partial-502"), `Next sync pass after 502 must retry immediately with appliedTopics as previousTopics and mirror SYNC_PUSH_CONTEXT (calls=${subCalls.length})`);

        // 10c. Endpoint rotation within 7-day TTL bypasses cache and omits stale fcmToken
        liveEndpoint = "https://fcm.googleapis.com/fcm/send/ep-rotated-within-ttl";
        const rRot = await syncWebPushSubscription({ force: false, fetchImpl: partialFetch });
        const afterRot = getStoredWebPushState();
        assert(rRot.ok === true && subCalls.length === 3 && subCalls[2].fcmToken === undefined && afterRot?.endpoint === liveEndpoint, `Changed sub.endpoint within 7-day TTL must bypass cache, omit stale fcmToken, and persist new endpoint (req=${JSON.stringify(subCalls[2])}, stored=${JSON.stringify(afterRot)})`);

        // 10d. reconcileRotatedPushSubscription ignores stale updates and clears sig when foreground edits differ
        const freshUpdatedAt = afterRot.updatedAt;
        assert(reconcileRotatedPushSubscription({ fcmToken: "old-sw-tok", updatedAt: freshUpdatedAt - 1000, topics: [] }) === false && getStoredWebPushState()?.fcmToken === afterRot.fcmToken, "reconcileRotatedPushSubscription must ignore older SW rotation messages");
        reconcileRotatedPushSubscription({
          fcmToken: "newer-sw-tok",
          bucketId: baghdadBucketId,
          topics: [`amli_${baghdadBucketId}_subh`],
          endpoint: "https://fcm.googleapis.com/fcm/send/ep-sw",
          sig: "stale-foreground-sig",
          updatedAt: freshUpdatedAt + 5000
        });
        const afterReconcile = getStoredWebPushState();
        assert(afterReconcile?.fcmToken === "newer-sw-tok" && afterReconcile?.sig === "", `reconcileRotatedPushSubscription must clear sig when foreground state differs (got ${JSON.stringify(afterReconcile)})`);

        // 10e. buildExcusedWindows covers > 4 civil days when multi-day excused dates are recorded
        const winRef = new Date("2026-12-25T09:00:00+03:00");
        const multiHist = {};
        for (let off = 0; off < 7; off++) {
          const d = TzDate.shiftCalendarDate(winRef, off, "Asia/Baghdad");
          const h = resolveHijriCivilDate(
            TzDate.getCivilDate(d, "Asia/Baghdad").year,
            TzDate.getCivilDate(d, "Asia/Baghdad").month,
            TzDate.getCivilDate(d, "Asia/Baghdad").day
          );
          if (h) multiHist[TzDate.formatCivilDateKey(h.year, h.month, h.day)] = { excused: true, stations: {} };
        }
        state.worshipHistory = multiHist;
        const extWindows = buildExcusedWindows(winRef, "Asia/Baghdad");
        assert(extWindows.length === 7 && extWindows.every(w => Array.isArray(w) && w[0] < w[1]), `buildExcusedWindows must cover all 7 consecutive excused days beyond 4-day window (got ${extWindows.length})`);
        state.worshipHistory = {};

        // 10f. Foreground push coordination defers push-covered station within 12s, fires after 12s, and fires immediately when unsubscribed
        const fgShown = [];
        await withPatched(mockReg, {
          showNotification: async (title, opts) => { fgShown.push({ title, opts }); }
        }, () => withMockEnv(
          {
            notification: {
              permission: "granted",
              onConstruct: (title, opts) => { fgShown.push({ title, opts }); },
              windowObj: globalThis.window ? { ...globalThis.window } : undefined
            }
          },
          async () => {
            seedStoredPushState({ fcmToken: "active-push-tok", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_dhuhr`], endpoint: liveEndpoint });
            state.firedToday = {};
            safeRemoveStorageItem(FIRED_ALERTS_KEY);
            const dhuhrTime = new Date("2026-12-25T12:00:00+03:00");
            const dhuhrSt = { id: "dhuhr", name: "صلاة الظهر", time: dhuhrTime };

            // 3 seconds after Dhuhr with active push -> deferred (0 shown, NOT marked fired)
            checkStationNotifications(new Date(dhuhrTime.getTime() + 3000), [], [dhuhrSt], { isColdHydration: false });
            await flushMicrotasks(3);
            assert(fgShown.length === 0 && !state.firedToday["2026-12-25-dhuhr"], `Active push-covered station must defer within 12s without pre-marking fired (shown=${fgShown.length})`);

            // 15 seconds after Dhuhr (push never arrived) -> fallback fires locally
            checkStationNotifications(new Date(dhuhrTime.getTime() + 15000), [], [dhuhrSt], { isColdHydration: false });
            await flushMicrotasks(3);
            assert(fgShown.length === 1 && state.firedToday["2026-12-25-dhuhr"] === true, `Push-covered station must fire locally after 12s defer window if push did not arrive (shown=${fgShown.length})`);

            // Unsubscribed (no push state) -> fires immediately at +3s
            fgShown.length = 0;
            state.firedToday = {};
            safeRemoveStorageItem(FIRED_ALERTS_KEY);
            safeRemoveStorageItem(PUSH_STATE_STORAGE_KEY);
            checkStationNotifications(new Date(dhuhrTime.getTime() + 3000), [], [dhuhrSt], { isColdHydration: false });
            await flushMicrotasks(3);
            assert(fgShown.length === 1 && state.firedToday["2026-12-25-dhuhr"] === true, `Unsubscribed client must fire foreground notification immediately at +3s (shown=${fgShown.length})`);
          }
        ));

        // 10g. Merge-safe saveFiredAlerts preserves peer tab tags & rehydrateFiredAlertsFromStorage reloads same day
        storage.map.set(FIRED_ALERTS_KEY, JSON.stringify({ "2026-12-25-subh": true }));
        saveFiredAlerts({ "2026-12-25-dhuhr": true }, "2026-12-25");
        const mergedStored = JSON.parse(storage.map.get(FIRED_ALERTS_KEY) || "{}");
        assert(mergedStored["2026-12-25-subh"] === true && mergedStored["2026-12-25-dhuhr"] === true, `saveFiredAlerts must read-merge-write without overwriting peer tab tags (got ${JSON.stringify(mergedStored)})`);
        state.firedToday = {};
        rehydrateFiredAlertsFromStorage(new Date("2026-12-25T12:00:00+03:00"));
        assert(state.firedToday["2026-12-25-subh"] === true && state.firedToday["2026-12-25-dhuhr"] === true, "rehydrateFiredAlertsFromStorage must reload fired tags on the same civil day");
      });
    }
  }

  // 11. Idempotent D1 schema auto-migration (legacy upgrade, already-migrated skip, isolate race, WeakMap cache & retry)
  {
    assert(typeof ensureD1Schema === "function", "worker/core.js must export ensureD1Schema");

    // 11a. Legacy D1 schema missing hijri_offset & fasting_type auto-migrates cleanly end-to-end
    const legacyFix = await createWorkerD1Fixture({ d1Opts: { legacySchema: true } });
    const { db: legacyDb } = legacyFix;
    assert(!legacyDb.bucketColumns.has("hijri_offset") && !legacyDb.scheduleColumns.has("fasting_type"), "Legacy mock D1 must start without hijri_offset and fasting_type columns");
    await legacyFix.withFcmFetch(
      {
        accessToken: "ya29.legacy-mig",
        fisAuthToken: "fis-legacy-mig",
        fcmToken: "fcm-token-legacy-mig"
      },
      async () => {
        resetFcmTokenCache();
        const subRes = await legacyFix.postSubscribe({ coords: { lat: 32.0, lng: 44.3 }, calcSettings: undefined, hijriOffset: 1, subscription: legacyFix.makeSub("legacy-mig") });
        const subJson = await subRes.json();
        const legacyBucketIndexes = legacyDb.db
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'push_buckets'`)
          .all()
          .map(r => r.name);
        assert(subRes.status === 200 && subJson.ok === true && legacyDb.bucketColumns.has("hijri_offset") && legacyDb.bucketColumns.has("schedule_schema_version") && legacyDb.scheduleColumns.has("fasting_type") && legacyDb.stats.alterSqls.length === 3 && legacyBucketIndexes.includes("idx_push_buckets_active_schema") && legacyDb.buckets.get(subJson.bucketId)?.hijri_offset === 1 && legacyDb.buckets.get(subJson.bucketId)?.schedule_schema_version === CURRENT_SCHEDULE_SCHEMA_VERSION, `Legacy D1 schema must auto-migrate hijri_offset, schedule_schema_version, fasting_type & idx_push_buckets_active_schema on subscribe (status=${subRes.status}, body=${JSON.stringify(subJson)}, alters=${JSON.stringify(legacyDb.stats.alterSqls)}, indexes=${JSON.stringify(legacyBucketIndexes)})`);

        const schemaBatchesAfterSub = legacyDb.stats.schemaBatchCalls;
        const schemaDirectAfterSub = legacyDb.stats.schemaDirectCalls;

        // Subsequent unsubscribe, dispatch, and replenish on the same db instance must reuse WeakMap cache (0 extra schema queries)
        const unsubRes = await legacyFix.postUnsubscribe({ fcmToken: subJson.fcmToken, topics: subJson.topics, bucketId: subJson.bucketId, bucketProof: subJson.bucketProof });
        const unsubJson = await unsubRes.json();
        assert(unsubRes.status === 200 && unsubJson.ok === true, `Unsubscribe on auto-migrated DB must succeed (status=${unsubRes.status})`);

        const { res: dispRes } = await runCronDispatch({
          db: legacyDb,
          nowSec: baseMinSec,
          nowFn: () => baseMinSec * 1000,
          sleepFn: async () => {}
        });
        assert(dispRes.configured === true, "dispatchDueSchedules must succeed on auto-migrated DB");

        const repRes = await legacyFix.runReplenish({ now: new Date("2026-12-25T02:15:00Z") });
        assert(repRes.configured === true, "replenishAndCleanupSchedules must succeed on auto-migrated DB");

        assert(legacyDb.stats.schemaBatchCalls === schemaBatchesAfterSub && legacyDb.stats.schemaDirectCalls === schemaDirectAfterSub, `Warm calls on same db instance must hit WeakMap cache with 0 extra schema queries (batches=${legacyDb.stats.schemaBatchCalls}/${schemaBatchesAfterSub}, direct=${legacyDb.stats.schemaDirectCalls}/${schemaDirectAfterSub})`);
      }
    );

    // 11b. Already-migrated schema and fresh empty DB both succeed in 1 batch with 0 ALTER/direct calls
    const migratedDb = createMockD1();
    await ensureD1Schema(migratedDb);
    assert(migratedDb.stats.schemaBatchCalls === 1 && migratedDb.stats.alterSqls.length === 0 && migratedDb.stats.schemaDirectCalls === 0, `Already-migrated schema must run 1 batch and skip ALTER TABLE (batches=${migratedDb.stats.schemaBatchCalls}, alters=${migratedDb.stats.alterSqls.length}, direct=${migratedDb.stats.schemaDirectCalls})`);
    const emptyDb = createMockD1({ schemaMode: "empty" });
    await ensureD1Schema(emptyDb);
    const emptyBucketIndexes = emptyDb.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'push_buckets'`)
      .all()
      .map(r => r.name);
    assert(emptyDb.stats.schemaBatchCalls === 1 && emptyDb.stats.alterSqls.length === 0 && emptyDb.stats.schemaDirectCalls === 0 && emptyBucketIndexes.includes("idx_push_buckets_active_schema"), `Fresh empty DB must initialize tables and idx_push_buckets_active_schema in 1 batch (batches=${emptyDb.stats.schemaBatchCalls}, alters=${emptyDb.stats.alterSqls.length}, direct=${emptyDb.stats.schemaDirectCalls})`);

    // 11c. Racing isolates (duplicate column name error on ALTER TABLE) succeed idempotently
    const raceDb = createMockD1({ legacySchema: true, failAlterWithDuplicate: true });
    await ensureD1Schema(raceDb);
    const raceBucketIndexes = raceDb.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'push_buckets'`)
      .all()
      .map(r => r.name);
    assert(raceDb.stats.schemaBatchCalls === 2 && raceDb.stats.alterSqls.length === 3 && raceDb.bucketColumns.has("hijri_offset") && raceDb.bucketColumns.has("schedule_schema_version") && raceDb.scheduleColumns.has("fasting_type") && raceBucketIndexes.includes("idx_push_buckets_active_schema"), `Racing isolates hitting duplicate column name must succeed idempotently and create idx_push_buckets_active_schema (batches=${raceDb.stats.schemaBatchCalls}, alters=${raceDb.stats.alterSqls.length}, indexes=${JSON.stringify(raceBucketIndexes)})`);
    await ensureD1Schema(raceDb);
    assert(raceDb.stats.schemaBatchCalls === 2 && raceDb.stats.schemaDirectCalls === 4, "Post-race cached db instance must execute 0 extra schema queries");

    // 11d. Concurrent and repeated calls share WeakMap cache; transient failure clears cache for retry
    const cacheDb = createMockD1();
    await Promise.all([ensureD1Schema(cacheDb), ensureD1Schema(cacheDb), ensureD1Schema(cacheDb)]);
    await ensureD1Schema(cacheDb);
    assert(cacheDb.stats.schemaBatchCalls === 1 && cacheDb.stats.schemaDirectCalls === 0, `Concurrent and repeated ensureD1Schema calls must execute exactly 1 schema batch (batches=${cacheDb.stats.schemaBatchCalls}, direct=${cacheDb.stats.schemaDirectCalls})`);

    const flakyDb = createMockD1();
    const realFlakyBatch = flakyDb.batch.bind(flakyDb);
    let failFirstBatch = true;
    flakyDb.batch = async stmts => {
      if (failFirstBatch) {
        failFirstBatch = false;
        throw new Error("D1_ERROR: transient timeout");
      }
      return realFlakyBatch(stmts);
    };
    let flakyThrew = false;
    try {
      await ensureD1Schema(flakyDb);
    } catch (err) {
      flakyThrew = String(err?.message || "").includes("transient timeout");
    }
    assert(flakyThrew, "Transient D1 error in ensureD1Schema must reject");
    await ensureD1Schema(flakyDb);
    await ensureD1Schema(flakyDb);
    assert(flakyDb.stats.schemaBatchCalls === 1, `After transient error, ensureD1Schema must clear cache, retry once, and cache success (batches=${flakyDb.stats.schemaBatchCalls})`);
  }

  // 12. Web Push sync schema version v2, forced repair path in UI, /settings auto-sync, online retry, and #settingsPushStatus states
  {
    const pushEndpoint = "https://fcm.googleapis.com/fcm/send/v2-schema-ep";
    const mockReg = createMockPushReg({ endpoint: pushEndpoint, vapidPublicKey: TEST_VAPID_KEY });

    // 12a. PUSH_SYNC_SCHEMA_VERSION === 5, v5| prefix on buildPushSyncSignatureFromInputs, and automatic forced re-sync for unversioned / v1 / v2 / v3 / v4 stored sig
    assert(PUSH_SYNC_SCHEMA_VERSION === 5, `PUSH_SYNC_SCHEMA_VERSION must be 5 (got ${PUSH_SYNC_SCHEMA_VERSION})`);
    await withPushWorshipEnv(
      {
        reg: mockReg,
        fetch: async () => new Response("Unexpected global fetch", { status: 500 })
      },
      async () => {
        resetPushClientSessionCache();
        const v5Sig = buildPushSyncSignatureFromInputs({ coords: state.coords, timezone: "Asia/Baghdad", calcSettings: state.calcSettings, prefs: state.alertPrefs, hijriOffset: 0, excusedMuted: false });
        assert(v5Sig.startsWith("v5|"), `buildPushSyncSignatureFromInputs must start with v5| prefix (got ${v5Sig})`);
        const unversionedSig = v5Sig.slice(3);

        for (const legacySig of [unversionedSig, `v1|${unversionedSig}`, `v2|${unversionedSig}`, `v3|${unversionedSig}`, `v4|${unversionedSig}`]) {
          seedStoredPushState({ fcmToken: "tok-legacy-v4", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`], sig: legacySig, endpoint: pushEndpoint, vapidPublicKey: TEST_VAPID_KEY });
          const legacyCalls = [];
          const res = await syncPush({
            onCall: ({ url, body }) => legacyCalls.push({ url, body }),
            subscribeRes: () => jsonResponse({ ok: true, fcmToken: "tok-legacy-v4", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] })
          });
          assert(res.ok === true && res.cached !== true && legacyCalls.length === 2 && legacyCalls[0].url === "/api/push/config" && legacyCalls[1].url === "/api/push/subscribe" && legacyCalls[1].body?.forceTopicSync === true && getStoredWebPushState()?.sig === v5Sig, `Legacy sig (${legacySig.slice(0, 12)}) must bypass 7-day cache, verify VAPID, send forceTopicSync:true, and save v5| sig (calls=${JSON.stringify(legacyCalls)}, res=${JSON.stringify(res)})`);
        }
      }
    );

    // 12b. updatePushStatusUI feedback states, /settings auto-sync, online retry, and handleNotifEnableClick force:true without duplicate sync
    {
      const { doc, byId } = createNotificationMockDocument({
        page: "settings",
        extraElements: [
          ["settingsPushStatus", "p", { hidden: true }],
          ["settingsAlertsCard", "section"]
        ]
      });
      const pushStatusEl = byId.get("settingsPushStatus");
      let apiMode = "ok";
      const fetchCalls = [];
      await withPushWorshipEnv(
        {
          reg: mockReg,
          doc,
          fetch: createPushApiFetch({
            onCall: ({ url, cache, body }) => fetchCalls.push({ url, cache, body }),
            onSubscribe: () => {
              if (apiMode === "error") return jsonResponse({ ok: false, error: "D1_ERROR" }, 500);
              return jsonResponse({ ok: true, fcmToken: "tok-settings-ui", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] });
            }
          })
        },
        async () => {
          resetPushClientSessionCache();
          resetSettingsPushAutoSync();
          setNotifPermissionCache("granted");

          // Verify all updatePushStatusUI states directly
          const ACTIVE_PUSH_COPY = "إشعارات الخلفية السحابية مفعّلة (تعمل حتى عند إغلاق التطبيق).";
          const ERROR_PUSH_COPY = "تعذر تفعيل إشعارات الخلفية السحابية حالياً — اضغط «تفعيل الإشعارات» لإعادة المحاولة.";
          const pushStatusCases = [
            { input: "syncing", hidden: false, text: "جارٍ تفعيل إشعارات الخلفية السحابية...", label: "syncing status" },
            { input: { ok: true, active: true }, hidden: false, text: ACTIVE_PUSH_COPY, label: "active status" },
            { input: { ok: false, active: false, reason: "no-coords" }, hidden: false, text: "حدد موقعك الجغرافي لتفعيل إشعارات الخلفية السحابية.", label: "no-coords status" },
            { input: { ok: false, active: false, reason: "offline" }, hidden: false, text: "لا يوجد اتصال بالإنترنت — ستتم مزامنة إشعارات الخلفية تلقائياً عند عودة الاتصال.", label: "offline inactive status" },
            { input: { ok: false, active: true, reason: "offline" }, hidden: false, text: ACTIVE_PUSH_COPY, label: "offline already-active status" },
            ...["subscribe-failed", "no-subscription", "api-error", "network-error", "token-invalid", "invalid-response"].map(errReason => ({
              input: { ok: false, active: false, reason: errReason },
              hidden: false,
              text: ERROR_PUSH_COPY,
              label: `error status (${errReason})`
            })),
            ...["disabled", "unsupported", "unconfigured"].map(hiddenReason => ({
              input: { ok: false, active: false, reason: hiddenReason },
              hidden: true,
              text: "",
              label: `hidden status (${hiddenReason})`
            }))
          ];
          for (const tc of pushStatusCases) {
            updatePushStatusUI(tc.input);
            assert(pushStatusEl.hidden === tc.hidden && pushStatusEl.textContent === tc.text, `${tc.label} copy mismatch (hidden=${pushStatusEl.hidden}, got ${pushStatusEl.textContent})`);
          }

          // /settings syncNotifBtn() auto-triggers Web Push sync when isEnabledActive is true & shows syncing -> active
          globalThis.localStorage.removeItem(PUSH_STATE_STORAGE_KEY);
          fetchCalls.length = 0;
          resetSettingsPushAutoSync();
          syncNotifBtn();
          assert(pushStatusEl.hidden === false && pushStatusEl.textContent === "جارٍ تفعيل إشعارات الخلفية السحابية...", `syncNotifBtn on /settings must immediately show syncing status (got ${pushStatusEl.textContent})`);
          await sleepReal(40);
          assert(fetchCalls.some(c => c.url === "/api/push/subscribe") && pushStatusEl.hidden === false && pushStatusEl.textContent === "إشعارات الخلفية السحابية مفعّلة (تعمل حتى عند إغلاق التطبيق).", `/settings syncNotifBtn must auto-sync Web Push and transition to active (calls=${JSON.stringify(fetchCalls)}, text=${pushStatusEl.textContent})`);

          // handleNotifEnableClick() must trigger a SINGLE forced Web Push sync (force:true -> cache:'no-store', forceTopicSync:true) with no redundant unforced pass
          fetchCalls.length = 0;
          await handleNotifEnableClick();
          await sleepReal(40);
          const cfgCalls = fetchCalls.filter(c => c.url === "/api/push/config");
          const subCalls = fetchCalls.filter(c => c.url === "/api/push/subscribe");
          assert(cfgCalls.length === 1 && cfgCalls[0].cache === "no-store" && subCalls.length === 1 && subCalls[0].body?.forceTopicSync === true, `handleNotifEnableClick must run exactly one forced Web Push sync (config=${JSON.stringify(cfgCalls)}, subscribe=${JSON.stringify(subCalls)})`);

          // API failure during forced click shows error feedback; retryWebPushSyncOnOnline recovers once online/healthy
          globalThis.localStorage.removeItem(PUSH_STATE_STORAGE_KEY);
          resetPushClientSessionCache();
          apiMode = "error";
          fetchCalls.length = 0;
          await handleNotifEnableClick();
          await sleepReal(40);
          assert(pushStatusEl.hidden === false && pushStatusEl.textContent === "تعذر تفعيل إشعارات الخلفية السحابية حالياً — اضغط «تفعيل الإشعارات» لإعادة المحاولة.", `API error during handleNotifEnableClick must display retry prompt (got ${pushStatusEl.textContent})`);

          apiMode = "ok";
          fetchCalls.length = 0;
          await retryWebPushSyncOnOnline();
          assert(fetchCalls.some(c => c.url === "/api/push/subscribe") && pushStatusEl.hidden === false && pushStatusEl.textContent === "إشعارات الخلفية السحابية مفعّلة (تعمل حتى عند إغلاق التطبيق).", `retryWebPushSyncOnOnline must retry and recover active status when push is not yet active (calls=${JSON.stringify(fetchCalls)}, text=${pushStatusEl.textContent})`);
        }
      );
    }
  }

  // 13. Worker performance, reliability, D1 & code-health regressions
  {
    // 13a. Static import isolation: worker/index.js and worker/core.js must NOT statically import precompute/astro-engine/manifest
    const workerIndexSrc = readText("worker/index.js");
    const workerCoreSrc = readText("worker/core.js");
    const staticImportRe = /^\s*import\s+[\s\S]*?\s+from\s+["']([^"']+)["']/gm;
    const collectStaticImports = src => {
      const specs = [];
      let m;
      staticImportRe.lastIndex = 0;
      while ((m = staticImportRe.exec(src)) !== null) specs.push(m[1]);
      return specs;
    };
    const indexStaticImports = collectStaticImports(workerIndexSrc);
    const coreStaticImports = collectStaticImports(workerCoreSrc);
    const forbiddenHotImports = ["scheduler.js", "precompute.js", "astro-engine.js", "timed-deeds-manifest.json"];
    for (const forbidden of forbiddenHotImports) {
      assert(!indexStaticImports.some(s => s.includes(forbidden)), `worker/index.js must NOT statically import ${forbidden} (found: ${JSON.stringify(indexStaticImports)})`);
      assert(!coreStaticImports.some(s => s.includes(forbidden)), `worker/core.js must NOT statically import ${forbidden} (found: ${JSON.stringify(coreStaticImports)})`);
    }
    assert(workerIndexSrc.includes('import("./precompute.js")') && workerCoreSrc.includes('import("./precompute.js")'), "worker/index.js and worker/core.js must load ./precompute.js via dynamic import()");
    const precomputeExports = await import("../../worker/precompute.js");
    assert(!("chunkDeedsForSlot" in precomputeExports) && typeof precomputeExports.serializeDeedSlotChunks === "function", "worker/precompute.js must export serializeDeedSlotChunks instead of removed chunkDeedsForSlot");

    const coreExports = await import("../../worker/core.js");
    assert(!("isValidFcmTopic" in coreExports) && typeof coreExports.CURRENT_SCHEDULE_SCHEMA_VERSION === "number" && coreExports.CURRENT_SCHEDULE_SCHEMA_VERSION >= 1, "worker/core.js must export CURRENT_SCHEDULE_SCHEMA_VERSION and keep isValidFcmTopic private");

    // 13b. Subscribe PK lookup (schedule_schema_version), empty-bucket delete, & migration 0004/0005/0007/0008/0009/0010 SQLite plan regression guards
    {
      const getTableIndexes = (sqliteDb, tbl) => sqliteDb.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?`).all(tbl).map(r => r.name);
      const capturePrepared = () => {
        const captured = [];
        const fakeDb = { prepare: sql => ({ bind: (...params) => { const entry = { sql: sql.trim(), params }; captured.push(entry); return entry; } }) };
        return { fakeDb, captured };
      };
      const checkQueryPlan = (sqliteDb, { label, sql, params, analyze = true, mustInclude = [], mustExclude = [], customCheck }) => {
        for (const phase of analyze ? ["before", "after"] : ["before"]) {
          if (phase === "after") sqliteDb.exec("ANALYZE;");
          const rows = sqliteDb.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params);
          const details = rows.map(r => r.detail);
          if (customCheck) { customCheck(details, phase, rows); continue; }
          const ok = mustInclude.every(tok => details.some(d => d.includes(tok))) && mustExclude.every(tok => details.every(d => !d.includes(tok)));
          assert(ok, `${label} EXPLAIN QUERY PLAN (${phase} ANALYZE) mismatch: ${JSON.stringify(details)}`);
        }
      };

      // Static SQL & D1_SCHEMA_INIT_SQL parity checks
      assert(workerIndexSrc.includes("...buildPruneEmptyBucketsStatements(db, nowSec, { bucketId })") && !workerIndexSrc.includes("buildDeleteEmptyBucketPendingSchedulesStatement"), "worker/index.js buildReleaseBucketStatements must delegate to shared buildPruneEmptyBucketsStatements from worker/core.js");
      const subscribeFreshnessMatch = workerIndexSrc.match(/`(SELECT bucket_id, pre_offsets_json, schedule_through_utc, schedule_schema_version, EXISTS \([^`]+`)/);
      assert(Boolean(subscribeFreshnessMatch), "Could not locate handlePushSubscribe PK+EXISTS lookup SQL in worker/index.js");
      const subscribeFreshnessSql = subscribeFreshnessMatch[1].replace(/`$/, "").trim();
      const subscribeUpsertMatch = workerIndexSrc.match(/db\.prepare\(\s*`(\s*INSERT INTO push_buckets[\s\S]*?ON CONFLICT\(bucket_id\) DO UPDATE SET[\s\S]*?)`\s*\)/);
      assert(Boolean(subscribeUpsertMatch), "Could not locate handlePushSubscribe upsert SQL in worker/index.js");
      const subscribeUpsertSql = subscribeUpsertMatch[1].trim();
      assert(!subscribeUpsertSql.includes("SELECT COUNT(*)") && (subscribeUpsertSql.match(/\?/g) || []).length === 14, `handlePushSubscribe upsert must use O(1) delta with 14 bound params and zero SELECT COUNT(*) (params=${(subscribeUpsertSql.match(/\?/g) || []).length})`);
      assert(INACTIVE_BUCKET_RETENTION_SEC === 30 * 24 * 3600 && STALE_BUCKET_RETENTION_SEC === 60 * 24 * 3600 && INACTIVE_BUCKET_RETENTION_SEC <= STALE_BUCKET_RETENTION_SEC, `Factored prune predicate requires INACTIVE_BUCKET_RETENTION_SEC (${INACTIVE_BUCKET_RETENTION_SEC}) <= STALE_BUCKET_RETENTION_SEC (${STALE_BUCKET_RETENTION_SEC})`);
      for (const [needle, msg] of [
        ["CREATE INDEX IF NOT EXISTS idx_push_buckets_last_active ON push_buckets (last_active_utc, subscriber_count)", "D1_SCHEMA_INIT_SQL must mirror migration 0005 (create idx_push_buckets_last_active)"],
        ["DROP INDEX IF EXISTS idx_push_buckets_inactive", "D1_SCHEMA_INIT_SQL must mirror migration 0005 (drop idx_push_buckets_inactive)"],
        ["CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_updated_at ON push_bucket_subscribers (updated_at_utc, bucket_id)", "D1_SCHEMA_INIT_SQL must mirror migration 0009 (updated_at, bucket_id)"],
        ["CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_bucket_updated_at ON push_bucket_subscribers (bucket_id, updated_at_utc)", "D1_SCHEMA_INIT_SQL must mirror migration 0009 (bucket_id, updated_at)"],
        ["CREATE INDEX IF NOT EXISTS idx_push_buckets_active_schema ON push_buckets (schedule_schema_version, COALESCE(schedule_through_utc, '')) WHERE subscriber_count > 0", "D1_SCHEMA_INIT_SQL must mirror migration 0010 (create idx_push_buckets_active_schema)"],
        ["CREATE INDEX IF NOT EXISTS idx_push_buckets_empty_scheduled ON push_buckets (bucket_id) WHERE subscriber_count <= 0 AND schedule_through_utc IS NOT NULL", "D1_SCHEMA_INIT_SQL must mirror migration 0011 (create idx_push_buckets_empty_scheduled)"]
      ]) {
        assert(D1_SCHEMA_INIT_SQL.some(s => s.includes(needle)), msg);
      }
      assert(!D1_SCHEMA_INIT_SQL.some(s => s.includes("CREATE INDEX IF NOT EXISTS idx_push_buckets_inactive")), "D1_SCHEMA_INIT_SQL must not create dropped idx_push_buckets_inactive");

      const QUERY_PLAN_SPECS = [
        {
          schemaMode: "init",
          async run(planMockDb, sqliteDb) {
            const nowSec = 1_800_000_000;
            const singleCap = capturePrepared();
            buildPruneEmptyBucketsStatements(singleCap.fakeDb, nowSec, { bucketId: "b_empty" });
            eq(singleCap.captured.length, 2, "Single-bucket buildPruneEmptyBucketsStatements must emit 2 statements");
            const [singleDel, singleUpd] = singleCap.captured;
            hasAll(singleDel.sql, ["AND +status = 'pending'", "AND NOT EXISTS (SELECT 1 FROM push_bucket_subscribers WHERE bucket_id = ?)"], "Single-bucket delete SQL mismatch");
            hasAll(singleUpd.sql, ["SET schedule_through_utc = NULL", "NOT EXISTS (SELECT 1 FROM push_bucket_subscribers WHERE bucket_id = push_buckets.bucket_id)"], "Single-bucket update SQL mismatch");

            const setCap = capturePrepared();
            buildPruneEmptyBucketsStatements(setCap.fakeDb, nowSec);
            eq(setCap.captured.length, 2, "Set-based buildPruneEmptyBucketsStatements must emit 2 statements");
            const [setDel, setUpd] = setCap.captured;
            hasAll(setDel.sql, ["AND +status = 'pending'", "schedule_through_utc IS NOT NULL", "NOT EXISTS (SELECT 1 FROM push_bucket_subscribers WHERE bucket_id = push_buckets.bucket_id)"], "Set-based delete SQL mismatch");
            hasAll(setUpd.sql, ["SET schedule_through_utc = NULL", "schedule_through_utc IS NOT NULL"], "Set-based update SQL mismatch");

            const assertEmptyPrunePlan = (label, { requireScheduleIdx = false } = {}) => (details, phase) => {
              const hasPartialIdx = details.some(d => d.includes("idx_push_buckets_empty_scheduled"));
              const hasFullBucketScan = details.some(d => d === "SCAN push_buckets");
              const hasSchedIdx = !requireScheduleIdx || details.some(d => d.includes("idx_push_schedules_bucket_station"));
              const hasDueIdx = requireScheduleIdx && details.some(d => d.includes("idx_push_schedules_due"));
              assert(hasPartialIdx && !hasFullBucketScan && hasSchedIdx && !hasDueIdx, `${label} EXPLAIN QUERY PLAN (${phase} ANALYZE) mismatch: ${JSON.stringify(details)}`);
            };

            for (const plan of [
              { label: "Single-bucket empty delete", sql: singleDel.sql, params: singleDel.params, analyze: false, mustInclude: ["idx_push_schedules_bucket_station"], mustExclude: ["idx_push_schedules_due"] },
              { label: "Set-based empty delete (init)", sql: setDel.sql, params: setDel.params, customCheck: assertEmptyPrunePlan("Set-based empty delete (init)", { requireScheduleIdx: true }) },
              { label: "Set-based empty update (init)", sql: setUpd.sql, params: setUpd.params, customCheck: assertEmptyPrunePlan("Set-based empty update (init)") },
              { label: "handlePushSubscribe lookup", sql: subscribeFreshnessSql, params: [nowSec, "b_empty"], analyze: false, mustInclude: ["SEARCH push_buckets USING INDEX sqlite_autoindex_push_buckets_1 (bucket_id=?)", "idx_push_schedules_bucket_station"], mustExclude: ["idx_push_schedules_due", "SCAN push_schedules"] },
              {
                label: "handlePushSubscribe upsert",
                sql: subscribeUpsertSql,
                params: ["b_empty", 33.3, 44.4, BAGHDAD_TZ, "Baghdad", "{}", "[]", nowSec, nowSec, nowSec, 0, "hash_cur", 1, "hash_prev"],
                customCheck: (details, phase) => {
                  const subProbes = details.filter(d => d.includes("push_bucket_subscribers"));
                  assert(subProbes.length === 2 && subProbes.every(d => d.includes("USING COVERING INDEX sqlite_autoindex_push_bucket_subscribers_1 (bucket_id=? AND subscriber_hash=?)")) && details.every(d => !d.includes("(bucket_id=?)")), `handlePushSubscribe upsert EXPLAIN QUERY PLAN (${phase} ANALYZE) must use only O(1) covering PK lookups with zero bucket_id range scans: ${JSON.stringify(details)}`);
                }
              }
            ]) checkQueryPlan(sqliteDb, plan);

            for (const [id, subs] of [["b_empty", 0], ["b_drifted", 0], ["b_active", 2]]) {
              planMockDb.insertBucket({ bucket_id: id, subscriber_count: subs, schedule_through_utc: "2027-01-20", created_at_utc: nowSec - 1000, updated_at_utc: nowSec - 100, last_active_utc: nowSec });
            }
            planMockDb.insertBucketSubscriber("b_drifted", "h_drifted_live", nowSec);
            for (const row of [
              { bucket_id: "b_empty", topic: "t_empty", tag: "past_pending", fire_at_utc: nowSec - 60, status: "pending" },
              { bucket_id: "b_empty", topic: "t_empty", tag: "future_pending", fire_at_utc: nowSec + 60, status: "pending" },
              { bucket_id: "b_empty", topic: "t_empty", tag: "future_sent", fire_at_utc: nowSec + 120, status: "sent" },
              { bucket_id: "b_drifted", topic: "t_drifted", tag: "drifted_future_pending", fire_at_utc: nowSec + 60, status: "pending" },
              { bucket_id: "b_active", topic: "t_active", tag: "active_future_pending", fire_at_utc: nowSec + 60, status: "pending" }
            ]) planMockDb.insertSchedule(row);

            for (const [bid, expDel, expUpd, expThrough, label] of [
              ["b_active", 0, 0, "2027-01-20", "Active bucket must preserve pending schedules"],
              ["b_drifted", 0, 0, "2027-01-20", "Drifted bucket with live subscriber must preserve pending schedules"],
              ["b_empty", 1, 1, null, "Empty bucket must delete 1 future pending schedule and clear schedule_through_utc"]
            ]) {
              const [delRes, updRes] = await planMockDb.batch(buildPruneEmptyBucketsStatements(planMockDb, nowSec, { bucketId: bid }));
              assert(delRes.meta.changes === expDel && updRes.meta.changes === expUpd && planMockDb.buckets.get(bid)?.schedule_through_utc === expThrough, `${label} (del=${delRes.meta.changes}, upd=${updRes.meta.changes}, through=${planMockDb.buckets.get(bid)?.schedule_through_utc})`);
            }
            jsonEq(sqliteDb.prepare(`SELECT tag FROM push_schedules ORDER BY tag ASC`).all().map(r => r.tag), ["active_future_pending", "drifted_future_pending", "future_sent", "past_pending"], "Unexpected remaining schedules after empty-bucket delete");
          }
        },
        {
          schemaMode: "migrations",
          captureFilter: sql => sql.startsWith("DELETE FROM push_buckets"),
          indexCheck: { table: "push_buckets", include: ["idx_push_buckets_last_active"], exclude: ["idx_push_buckets_inactive"] },
          async run(migMockDb, sqliteDb, captured) {
            const nowDate = new Date("2026-12-25T02:15:00Z");
            const nowSec = Math.floor(nowDate.getTime() / 1000);
            const fixtures = [
              { id: "inactive_old_31d", subs: 0, ageDays: 31, shouldDelete: true },
              { id: "active_stale_61d", subs: 3, ageDays: 61, shouldDelete: true },
              { id: "active_mid_45d", subs: 2, ageDays: 45, shouldDelete: false },
              { id: "inactive_recent_15d", subs: 0, ageDays: 15, shouldDelete: false },
              { id: "active_fresh_5d", subs: 1, ageDays: 5, shouldDelete: false }
            ];
            for (const f of fixtures) {
              const ts = nowSec - f.ageDays * 86400;
              migMockDb.insertBucket({ bucket_id: f.id, subscriber_count: f.subs, schedule_through_utc: "2027-01-20", created_at_utc: ts, updated_at_utc: ts, last_active_utc: ts });
              migMockDb.insertSchedule({ bucket_id: f.id, topic: `topic_${f.id}`, tag: `tag_${f.id}`, fire_at_utc: nowSec + 3600 });
            }
            const pruneRes = await replenishAndCleanupSchedules({ DB: migMockDb }, { now: nowDate });
            assert(Boolean(captured.sql) && captured.params.length === 2, `replenishAndCleanupSchedules must execute pruneBucketsStmt with 2 bound cutoffs (got sql=${captured.sql})`);
            checkQueryPlan(sqliteDb, { label: "pruneBucketsStmt", sql: captured.sql, params: captured.params, mustInclude: ["SEARCH push_buckets USING COVERING INDEX idx_push_buckets_last_active"], mustExclude: ["SCAN push_buckets", "MULTI-INDEX OR"] });
            eq(pruneRes.prunedBuckets, 2, "Factored pruneBucketsStmt prunedBuckets count");
            jsonEq(Array.from(migMockDb.buckets.keys()).sort(), fixtures.filter(f => !f.shouldDelete).map(f => f.id).sort(), "Factored pruneBucketsStmt remaining buckets");
            jsonEq(getSchedules(migMockDb).map(r => r.bucket_id).sort(), fixtures.filter(f => !f.shouldDelete && f.subs > 0).map(f => f.id).sort(), "Factored pruneBucketsStmt remaining schedule buckets");
            eq(migMockDb.buckets.get("inactive_recent_15d")?.schedule_through_utc, null, "Empty inactive_recent_15d must clear schedule_through_utc");
          }
        },
        {
          schemaMode: "migrations",
          captureFilter: sql => sql.startsWith("DELETE FROM push_schedules WHERE fire_at_utc <"),
          async run(prunePlanDb, sqliteDb, captured) {
            const nowDate = new Date("2026-12-25T02:15:00Z");
            const nowSec = Math.floor(nowDate.getTime() / 1000);
            prunePlanDb.insertBucket({ bucket_id: "b_mig7", subscriber_count: 1, schedule_through_utc: "2027-01-20", created_at_utc: nowSec, updated_at_utc: nowSec, last_active_utc: nowSec });
            for (const row of [
              { bucket_id: "b_mig7", topic: "t_deeds", station_id: "deeds_slot_legacy_1", station_name: JSON.stringify([{ id: 3, t: "التعقيبات" }]), tag: "legacy_only", fire_at_utc: nowSec + 3600 },
              { bucket_id: "b_mig7", topic: "t_deeds", station_id: "deeds_slot_clock_1", station_name: JSON.stringify([{ id: 503, t: "صلاة الوصية" }]), tag: "clock_standalone", fire_at_utc: nowSec + 3600 },
              { bucket_id: "b_mig7", topic: "t_subh", station_id: "subh", station_name: "الفجر", tag: "normal_subh", fire_at_utc: nowSec + 3600 },
              { bucket_id: "b_mig7", topic: "t_subh", station_id: "subh", station_name: "الفجر", tag: "expired_subh", fire_at_utc: nowSec - 4 * 86400 }
            ]) prunePlanDb.insertSchedule(row);
            sqliteDb.exec(readText("migrations/0007_prune_legacy_deeds_slot.sql"));
            jsonEq(getSchedules(prunePlanDb).map(r => r.tag).sort(), ["clock_standalone", "expired_subh", "normal_subh"], "Migration 0007 must remove only legacy non-Clock deeds_slot_% rows");
            const pruneRowsRun = await replenishAndCleanupSchedules({ DB: prunePlanDb }, { now: nowDate });
            assert(pruneRowsRun.prunedRows === 1 && captured.sql === "DELETE FROM push_schedules WHERE fire_at_utc < ?" && captured.params.length === 1, `pruneRowsStmt must execute indexed DELETE with 1 param (sql=${captured.sql}, pruned=${pruneRowsRun.prunedRows})`);
            checkQueryPlan(sqliteDb, { label: "pruneRowsStmt", sql: captured.sql, params: captured.params, mustInclude: ["SEARCH push_schedules USING COVERING INDEX idx_push_schedules_fire_at"], mustExclude: ["SCAN push_schedules", "json_each"] });
          }
        },
        {
          schemaMode: "migrations",
          captureFilter: sql => sql.includes("UPDATE push_buckets SET subscriber_count = CASE WHEN subscriber_count - stale.stale_count > 0"),
          indexCheck: { table: "push_bucket_subscribers", include: ["idx_push_bucket_subscribers_updated_at", "idx_push_bucket_subscribers_bucket_updated_at"] },
          async run(decPlanDb, sqliteDb, captured) {
            const decNow = new Date("2026-12-25T02:15:00Z");
            const decNowSec = Math.floor(decNow.getTime() / 1000);
            const staleTs = decNowSec - STALE_BUCKET_RETENTION_SEC - 3600;
            const freshTs = decNowSec - 3600;
            for (const [id, subs, through] of [["b_multi", 5, "2027-01-20"], ["b_floor", 1, "2026-12-26"], ["b_clamp", 1, "2027-01-20"], ["b_fresh", 2, "2027-01-20"]]) {
              decPlanDb.insertBucket({ bucket_id: id, subscriber_count: subs, schedule_through_utc: through, created_at_utc: freshTs, updated_at_utc: freshTs, last_active_utc: decNowSec });
            }
            for (const [bid, h, ts] of [
              ["b_multi", "h_m_stale_1", staleTs], ["b_multi", "h_m_stale_2", staleTs - 60], ["b_multi", "h_m_fresh_1", freshTs],
              ["b_floor", "h_fl_stale_1", staleTs], ["b_floor", "h_fl_fresh_1", freshTs],
              ["b_clamp", "h_c_stale_1", staleTs], ["b_clamp", "h_c_stale_2", staleTs - 60], ["b_clamp", "h_c_stale_3", staleTs - 120],
              ["b_fresh", "h_f_fresh_1", freshTs], ["b_fresh", "h_f_fresh_2", freshTs]
            ]) decPlanDb.insertBucketSubscriber(bid, h, ts);

            const decReplRes = await replenishAndCleanupSchedules({ DB: decPlanDb }, { now: decNow });
            hasAll(captured.sql, ["WHEN EXISTS ( SELECT 1 FROM push_bucket_subscribers", "GROUP BY +bucket_id"], "decrementStaleSubscribersStmt SQL mismatch");
            eq(captured.params.length, 3, "decrementStaleSubscribersStmt must bind 3 params");
            assert(decReplRes.replenishedBuckets >= 1, "b_floor must be replenished");
            for (const [bid, expSubs, expUpd, expRows] of [
              ["b_multi", 3, decNowSec, 1], ["b_floor", 1, decNowSec, 1], ["b_clamp", 0, decNowSec, 0], ["b_fresh", 2, freshTs, 2]
            ]) {
              const b = decPlanDb.buckets.get(bid);
              const rows = decPlanDb.bucketSubscribers.filter(r => r.bucket_id === bid).length;
              assert(b?.subscriber_count === expSubs && b?.updated_at_utc === expUpd && rows === expRows, `decrementStaleSubscribersStmt mismatch for ${bid} (got subs=${b?.subscriber_count}, upd=${b?.updated_at_utc}, rows=${rows})`);
            }
            await replenishAndCleanupSchedules({ DB: decPlanDb }, { now: new Date("2026-12-26T02:15:00Z") });
            assert(decPlanDb.buckets.get("b_multi")?.updated_at_utc === decNowSec && decPlanDb.buckets.get("b_fresh")?.updated_at_utc === freshTs, "Zero-stale replenish run must not modify push_buckets.updated_at_utc");
            for (let i = 0; i < 100; i++) decPlanDb.insertBucketSubscriber("b_fresh", `h_f_bulk_${i}`, freshTs - i);
            checkQueryPlan(sqliteDb, {
              label: "decrementStaleSubscribersStmt",
              sql: captured.sql,
              params: captured.params,
              mustInclude: ["SEARCH push_bucket_subscribers USING COVERING INDEX idx_push_bucket_subscribers_updated_at", "SEARCH push_bucket_subscribers USING COVERING INDEX idx_push_bucket_subscribers_bucket_updated_at"],
              mustExclude: ["SCAN push_bucket_subscribers"]
            });
          }
        },
        {
          schemaMode: "migrations",
          indexCheck: { table: "push_buckets", include: ["idx_push_buckets_empty_scheduled"] },
          async run(setPruneDb, sqliteDb) {
            const nowSec = 1_800_000_000;
            const prevTs = nowSec - 600;
            for (let i = 0; i < 60; i++) {
              setPruneDb.insertBucket({ bucket_id: `b_active_${i}`, subscriber_count: 1, schedule_through_utc: "2027-01-20", created_at_utc: prevTs, updated_at_utc: prevTs, last_active_utc: nowSec });
              for (let j = 0; j < 5; j++) {
                setPruneDb.insertSchedule({ bucket_id: `b_active_${i}`, topic: `t_act_${i}`, tag: `act_future_${i}_${j}`, fire_at_utc: nowSec + 60 + i * 10 + j, status: "pending" });
              }
              setPruneDb.insertBucket({ bucket_id: `b_pruned_${i}`, subscriber_count: 0, schedule_through_utc: null, created_at_utc: prevTs, updated_at_utc: prevTs, last_active_utc: prevTs });
            }
            for (const [id, subs, through] of [
              ["b_newly_empty", 0, "2027-01-20"],
              ["b_drifted_live", 0, "2027-01-20"],
              ["b_already_pruned", 0, null],
              ["b_active_keep", 2, "2027-01-20"]
            ]) {
              setPruneDb.insertBucket({ bucket_id: id, subscriber_count: subs, schedule_through_utc: through, created_at_utc: prevTs, updated_at_utc: prevTs, last_active_utc: nowSec });
            }
            setPruneDb.insertBucketSubscriber("b_drifted_live", "h_live", nowSec);
            for (const row of [
              { bucket_id: "b_newly_empty", topic: "t_ne", tag: "ne_past_pending", fire_at_utc: nowSec - 60, status: "pending" },
              { bucket_id: "b_newly_empty", topic: "t_ne", tag: "ne_future_pending", fire_at_utc: nowSec + 60, status: "pending" },
              { bucket_id: "b_newly_empty", topic: "t_ne", tag: "ne_future_sent", fire_at_utc: nowSec + 120, status: "sent" },
              { bucket_id: "b_drifted_live", topic: "t_dl", tag: "dl_future_pending", fire_at_utc: nowSec + 60, status: "pending" },
              { bucket_id: "b_active_keep", topic: "t_ak", tag: "ak_future_pending", fire_at_utc: nowSec + 60, status: "pending" },
              { bucket_id: "b_already_pruned", topic: "t_ap", tag: "ap_past_pending", fire_at_utc: nowSec - 60, status: "pending" }
            ]) setPruneDb.insertSchedule(row);

            const setCap = capturePrepared();
            buildPruneEmptyBucketsStatements(setCap.fakeDb, nowSec);
            const [setDel, setUpd] = setCap.captured;
            checkQueryPlan(sqliteDb, {
              label: "Set-based empty delete (migrations)",
              sql: setDel.sql,
              params: setDel.params,
              customCheck: (details, phase) => {
                assert(
                  details.some(d => d.includes("idx_push_buckets_empty_scheduled")) &&
                  details.some(d => d.includes("idx_push_schedules_bucket_station")) &&
                  details.every(d => d !== "SCAN push_buckets" && !d.includes("idx_push_schedules_due")),
                  `Set-based empty delete (migrations) EXPLAIN QUERY PLAN (${phase} ANALYZE) mismatch: ${JSON.stringify(details)}`
                );
              }
            });
            checkQueryPlan(sqliteDb, {
              label: "Set-based empty update (migrations)",
              sql: setUpd.sql,
              params: setUpd.params,
              customCheck: (details, phase) => {
                assert(
                  details.some(d => d.includes("idx_push_buckets_empty_scheduled")) &&
                  details.every(d => d !== "SCAN push_buckets"),
                  `Set-based empty update (migrations) EXPLAIN QUERY PLAN (${phase} ANALYZE) mismatch: ${JSON.stringify(details)}`
                );
              }
            });

            const [delRes, updRes] = await setPruneDb.batch(buildPruneEmptyBucketsStatements(setPruneDb, nowSec));
            assert(delRes.meta.changes === 1 && updRes.meta.changes === 1, `Set-based empty-bucket prune must delete 1 future pending row and clear 1 newly emptied bucket (del=${delRes.meta.changes}, upd=${updRes.meta.changes})`);
            assert(setPruneDb.buckets.get("b_newly_empty")?.schedule_through_utc === null && setPruneDb.buckets.get("b_newly_empty")?.updated_at_utc === nowSec, "Newly emptied bucket must clear schedule_through_utc and stamp updated_at_utc");
            assert(setPruneDb.buckets.get("b_drifted_live")?.schedule_through_utc === "2027-01-20" && setPruneDb.buckets.get("b_drifted_live")?.updated_at_utc === prevTs, "Drifted bucket with live subscriber must be preserved");
            assert(setPruneDb.buckets.get("b_active_keep")?.schedule_through_utc === "2027-01-20" && setPruneDb.buckets.get("b_active_keep")?.updated_at_utc === prevTs, "Active bucket must be preserved");
            assert(setPruneDb.buckets.get("b_already_pruned")?.schedule_through_utc === null && setPruneDb.buckets.get("b_already_pruned")?.updated_at_utc === prevTs, "Already pruned empty bucket must be skipped without updating updated_at_utc");
            jsonEq(sqliteDb.prepare(`SELECT tag FROM push_schedules WHERE tag NOT LIKE 'act_future_%' ORDER BY tag ASC`).all().map(r => r.tag), ["ak_future_pending", "ap_past_pending", "dl_future_pending", "ne_future_sent", "ne_past_pending"], "Unexpected remaining schedules after set-based empty-bucket prune");
            eq(sqliteDb.prepare(`SELECT COUNT(*) AS c FROM push_schedules WHERE tag LIKE 'act_future_%'`).get().c, 300, "Active bulk bucket schedules must remain untouched after set-based empty-bucket prune");
          }
        },
        {
          schemaMode: "migrations",
          captureFilter: sql => sql.includes("UNION") && sql.includes("schedule_schema_version < ?"),
          indexCheck: { table: "push_buckets", include: ["idx_push_buckets_active_due", "idx_push_buckets_active_schema"] },
          async run(duePlanDb, sqliteDb, captured) {
            const dueNow = new Date("2026-12-25T02:15:00Z");
            const dueNowSec = Math.floor(dueNow.getTime() / 1000);
            const seedDue = (id, subs, through, ver) => duePlanDb.insertBucket({ bucket_id: id, subscriber_count: subs, schedule_through_utc: through, schedule_schema_version: ver, created_at_utc: dueNowSec, updated_at_utc: dueNowSec, last_active_utc: dueNowSec });
            for (let i = 0; i < 120; i++) seedDue(`b_ok_${i}`, 1, "2027-01-20", CURRENT_SCHEDULE_SCHEMA_VERSION);
            for (const [id, subs, through, ver] of [
              ["b_inactive_both", 0, null, 0],
              ["b_null_due", 1, null, CURRENT_SCHEDULE_SCHEMA_VERSION],
              ["b_both_old", 2, "2026-12-26", 0],
              ["b_due_only", 1, "2026-12-28", CURRENT_SCHEDULE_SCHEMA_VERSION],
              ["b_schema_only", 1, "2027-01-20", 0]
            ]) seedDue(id, subs, through, ver);

            await replenishAndCleanupSchedules({ DB: duePlanDb }, { now: dueNow, runCleanup: false, maxBucketDays: 0 });
            assert(Boolean(captured.sql) && captured.params.length === 5, `replenishAndCleanupSchedules must execute bounded UNION dueBucketsStmt with 5 bound params (got ${captured.params.length}, sql=${captured.sql})`);
            jsonEq(sqliteDb.prepare(captured.sql).all(...captured.params).map(r => r.bucket_id), ["b_null_due", "b_both_old", "b_due_only", "b_schema_only"], "dueBucketsStmt UNION ordering mismatch");
            jsonEq(sqliteDb.prepare(captured.sql).all(captured.params[0], 2, captured.params[2], 2, 2).map(r => r.bucket_id), ["b_null_due", "b_both_old"], "dueBucketsStmt UNION LIMIT 2 mismatch");
            checkQueryPlan(sqliteDb, {
              label: "dueBucketsStmt",
              sql: captured.sql,
              params: captured.params,
              customCheck: (details, phase, rows) => {
                assert(details.every(d => !d.includes("SCAN push_buckets")), `dueBucketsStmt (${phase} ANALYZE) must not SCAN push_buckets: ${JSON.stringify(details)}`);
                const byId = new Map(rows.map(r => [r.id, r]));
                const dueSearch = rows.find(r => r.detail.includes("SEARCH push_buckets USING INDEX idx_push_buckets_active_due"));
                const schemaSearch = rows.find(r => r.detail.includes("SEARCH push_buckets USING INDEX idx_push_buckets_active_schema"));
                assert(Boolean(dueSearch) && Boolean(schemaSearch), `dueBucketsStmt (${phase} ANALYZE) must SEARCH both partial indexes: ${JSON.stringify(details)}`);
                for (const [name, searchRow] of [["due", dueSearch], ["schema", schemaSearch]]) {
                  const parentRow = byId.get(searchRow.parent);
                  assert(parentRow && parentRow.detail.includes("CO-ROUTINE"), `dueBucketsStmt ${name} branch (${phase} ANALYZE) must run inside an inner CO-ROUTINE subquery: ${JSON.stringify(rows)}`);
                  const innerTempSort = rows.some(r => r.parent === parentRow.id && r.detail.includes("USE TEMP B-TREE FOR ORDER BY"));
                  assert(!innerTempSort, `dueBucketsStmt ${name} inner CO-ROUTINE (${phase} ANALYZE) must not USE TEMP B-TREE FOR ORDER BY: ${JSON.stringify(rows)}`);
                }
              }
            });

            // Overlapping due + stale-schema rows above the branch limit must deduplicate cleanly and return exact bounded count
            for (const [id, through] of [
              ["b_ov_1", "2026-12-25"],
              ["b_ov_2", "2026-12-25"],
              ["b_ov_3", "2026-12-27"]
            ]) seedDue(id, 1, through, 0);
            const overlapRows = sqliteDb.prepare(captured.sql).all(captured.params[0], 3, captured.params[2], 3, 3).map(r => r.bucket_id);
            assert(overlapRows.length === 3 && new Set(overlapRows).size === 3, `dueBucketsStmt overlapping UNION must return 3 unique rows (got ${JSON.stringify(overlapRows)})`);
            assert(overlapRows[0] === "b_null_due" && overlapRows.includes("b_ov_1") && overlapRows.includes("b_ov_2"), `dueBucketsStmt overlapping UNION must prioritize earliest due/stale buckets (got ${JSON.stringify(overlapRows)})`);
          }
        }
      ];

      for (const spec of QUERY_PLAN_SPECS) {
        const captured = { sql: "", params: [] };
        const mockDb = createMockD1({
          schemaMode: spec.schemaMode,
          ...(spec.captureFilter ? { onQuery: (sql, params) => { if (spec.captureFilter(sql, params)) { captured.sql = sql; captured.params = params; } } } : {})
        });
        try {
          if (spec.indexCheck) {
            const idx = getTableIndexes(mockDb.db, spec.indexCheck.table);
            if (spec.indexCheck.include) hasAll(idx, spec.indexCheck.include, `${spec.indexCheck.table} missing expected indexes`);
            if (spec.indexCheck.exclude) lacksAll(idx, spec.indexCheck.exclude, `${spec.indexCheck.table} still has dropped indexes`);
          }
          await spec.run(mockDb, mockDb.db, captured);
        } finally {
          mockDb.close();
        }
      }

      // Verify version=0 legacy bucket upgrades once on subscribe, skips recompute on next warm subscribe, never stamps when trimmed, and upgrades on replenish
      {
        const upgDate = new Date("2026-12-25T09:00:00Z");
        const upgSec = Math.floor(upgDate.getTime() / 1000);
        const upgFix = await createWorkerD1Fixture({ d1Opts: { schemaMode: "migrations" }, buckets: [{ bucket_id: baghdadBucketId, schedule_through_utc: "2027-01-14", schedule_schema_version: 0, created_at_utc: upgSec - 86400, updated_at_utc: upgSec - 86400, last_active_utc: upgSec - 3600 }] });
        await upgFix.withFcmFetch({ accessToken: "ya29.upg" }, async () => {
          resetFcmTokenCache();
          const subPayload = { fcmToken: "upg-fcm-tok", previousBucketId: baghdadBucketId, previousTopics: [`amli_${baghdadBucketId}_subh`], alertPrefs: { enabled: true, fajr: true, preAlertMinutes: 0 } };
          const firstSub = await upgFix.postSubscribe(subPayload, { now: upgDate });
          const firstJson = await firstSub.json();
          assert(firstSub.status === 200 && firstJson.precomputedRows > 0 && upgFix.db.buckets.get(baghdadBucketId)?.schedule_schema_version === CURRENT_SCHEDULE_SCHEMA_VERSION, `Legacy version=0 bucket must recompute on subscribe and stamp version ${CURRENT_SCHEDULE_SCHEMA_VERSION} (rows=${firstJson.precomputedRows}, ver=${upgFix.db.buckets.get(baghdadBucketId)?.schedule_schema_version})`);
          const secondSub = await upgFix.postSubscribe(subPayload, { now: upgDate });
          const secondJson = await secondSub.json();
          assert(secondSub.status === 200 && secondJson.precomputedRows === 0, `Upgraded bucket must skip recomputation on subsequent warm subscribe (rows=${secondJson.precomputedRows})`);
        });
        const trimCaptureDb = { prepare: sql => ({ bind: (...params) => ({ sql, params }) }) };
        const fakeRows = Array.from({ length: 450 }, (_, idx) => makeBaghdadRow({
          station_id: "subh", station_name: "الفجر", formatted_time: "05:00",
          tag: `2027-01-${String(1 + Math.floor(idx / 150)).padStart(2, "0")}-subh-${idx}`, fire_at_utc: upgSec + idx, fasting_type: ""
        }));
        const trimmedStmtsRes = buildBudgetedBucketScheduleStatements(trimCaptureDb, baghdadBucketId, fakeRows, "2027-01-03", 2, upgSec, { scheduleSchemaVersion: CURRENT_SCHEDULE_SCHEMA_VERSION });
        const trimmedUpdateSql = trimmedStmtsRes.stmts[trimmedStmtsRes.stmts.length - 1]?.sql || "";
        assert(trimmedStmtsRes.trimmed === true && !trimmedUpdateSql.includes("schedule_schema_version"), `Trimmed buildBudgetedBucketScheduleStatements must NOT stamp schedule_schema_version (sql=${trimmedUpdateSql})`);

        const repUpgFix = await createWorkerD1Fixture({ buckets: [{ bucket_id: baghdadBucketId, schedule_through_utc: "2027-01-20", schedule_schema_version: 0, created_at_utc: upgSec - 86400, updated_at_utc: upgSec - 86400, last_active_utc: upgSec }] });
        const repUpgRes = await repUpgFix.runReplenish({ now: upgDate });
        assert(repUpgRes.replenishedBuckets === 1 && repUpgRes.computedBucketDays === REPLENISH_MAX_BUCKET_DAYS_PER_RUN && repUpgFix.db.buckets.get(baghdadBucketId)?.schedule_schema_version === CURRENT_SCHEDULE_SCHEMA_VERSION, `replenishAndCleanupSchedules must upgrade active version=0 buckets from day 0 (res=${JSON.stringify(repUpgRes)}, ver=${repUpgFix.db.buckets.get(baghdadBucketId)?.schedule_schema_version})`);
      }
    }

    // 13b-iv. Bulk json_each upserts/outcomes & <50 D1 query budget across replenish, subscribe+waitUntil, and cold dispatch
    {
      const bulkNow = new Date("2027-01-01T02:15:00Z");
      const bulkSec = Math.floor(bulkNow.getTime() / 1000);

      // (a) Cold 18-day bucket with 4 pre-alert offsets ([5,10,15,30]) completes in <= 15 D1 queries
      const cold4Fix = await createSyntheticBucketsFixture({
        ids: ["c01d000000000001"],
        includeCoords: false,
        nowSec: bulkSec,
        preOffsetsJson: "[5,10,15,30]",
        scheduleThrough: null
      });
      const { db: cold4Db } = cold4Fix;
      const cold4Res = await cold4Fix.runReplenish({ now: bulkNow });
      assert(cold4Res.replenishedBuckets === 1 && cold4Res.computedBucketDays === 18 && cold4Res.insertedRows >= 850 && cold4Db.stats.totalStatements <= 15 && Boolean(cold4Db.buckets.get("c01d000000000001")?.schedule_through_utc), `Cold 18-day bucket with 4 pre-offsets must commit in <= 15 D1 queries and advance schedule_through_utc (res=${JSON.stringify(cold4Res)}, queries=${cold4Db.stats.totalStatements})`);
      cold4Db.close();

      // (b) Two warm 7-day buckets complete in one Cron invocation using < 20 D1 queries total
      const warm2Fix = await createSyntheticBucketsFixture({
        ids: ["a100000000000001", "a100000000000002"],
        includeCoords: false,
        nowSec: bulkSec,
        preOffsetsJson: "[5,10,15,30]",
        scheduleThrough: "2027-01-14"
      });
      const { db: warm2Db } = warm2Fix;
      const warm2Res = await warm2Fix.runReplenish({ now: bulkNow });
      assert(warm2Res.replenishedBuckets === 2 && warm2Res.stoppedEarly === false && warm2Db.stats.totalStatements < 20, `Two warm 7-day buckets must complete in < 20 D1 queries (res=${JSON.stringify(warm2Res)}, queries=${warm2Db.stats.totalStatements})`);
      warm2Db.close();

      // (c) Forced low D1 query budget caps cleanly, writes schedule_through_utc for committed days, and prevents head-of-line blocking
      const tightFix = await createSyntheticBucketsFixture({
        ids: ["b001000000000001", "b002000000000002"],
        includeCoords: false,
        nowSec: bulkSec,
        preOffsetsJson: "[5,10,15,30]",
        scheduleThrough: null
      });
      const { db: tightDb } = tightFix;
      const tightRun1 = await tightFix.runReplenish({ now: bulkNow, maxD1Queries: 9 });
      const b1ThroughAfterRun1 = tightDb.buckets.get("b001000000000001")?.schedule_through_utc;
      const b2ThroughAfterRun1 = tightDb.buckets.get("b002000000000002")?.schedule_through_utc;
      assert(tightRun1.replenishedBuckets === 1 && tightRun1.stoppedEarly === true && tightDb.stats.totalStatements <= 9 && Boolean(b1ThroughAfterRun1) && !b2ThroughAfterRun1, `Forced low query budget (9) must cap bucket 1 cleanly and advance schedule_through_utc (res=${JSON.stringify(tightRun1)}, queries=${tightDb.stats.totalStatements}, b1=${b1ThroughAfterRun1}, b2=${b2ThroughAfterRun1})`);
      const tightRun2 = await tightFix.runReplenish({ now: bulkNow, maxD1Queries: 9 });
      const b2ThroughAfterRun2 = tightDb.buckets.get("b002000000000002")?.schedule_through_utc;
      assert(tightRun2.replenishedBuckets === 1 && Boolean(b2ThroughAfterRun2), `Second Cron run under tight query budget must advance bucket 2 without head-of-line blocking (res=${JSON.stringify(tightRun2)}, b2=${b2ThroughAfterRun2})`);
      tightDb.close();

      // (d) POST /api/push/subscribe + ctx.waitUntil tail with 4 pre-offsets uses < 15 D1 queries
      await runWorkerScenario(
        {
          buckets: [{
            bucket_id: baghdadBucketId, pre_offsets_json: "[5,10,15]", schedule_through_utc: null,
            created_at_utc: bulkSec - 86400, updated_at_utc: bulkSec - 86400, last_active_utc: bulkSec
          }],
          fcm: { accessToken: "ya29.sub-budget", fisToken: "fis-sub-budget", fcmToken: "fcm-sub-budget" }
        },
        async ({ db: subBudgetDb, postSubscribe: postSub, makeSub, createWaitUntil }) => {
          const wu = createWaitUntil({ now: bulkNow });
          const subRes = await postSub({
            alertPrefs: { enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, preAlertMinutes: 30 },
            subscription: makeSub("sub-budget")
          }, wu);
          assert(subRes.status === 200, `Subscribe with 4 pre-offsets must return 200 (got ${subRes.status})`);
          await wu.flush();
          assert(wu.promises.length === 1 && subBudgetDb.stats.totalStatements < 15, `POST /api/push/subscribe + ctx.waitUntil tail with 4 pre-offsets must use < 15 D1 queries (got ${subBudgetDb.stats.totalStatements})`);
          subBudgetDb.close();
        }
      );

      // (e)/(e2) dispatchDueSchedules with 43 claimed rows (same-second & 43 distinct seconds) + cold schema recovery completes in <= 26 D1 statements
      const dispMinSec = baseMinSec + 36000;
      for (const tc of [
        { label: "43 rows and cold schema recovery", minSec: dispMinSec, tagPrefix: "bulk43", startOffsetSec: 10, stepSec: 0, expectWaits: null },
        { label: "43 rows across 43 distinct seconds + cold schema recovery", minSec: dispMinSec + 3600, tagPrefix: "distinct43", startOffsetSec: 5, stepSec: 1, expectWaits: 42 }
      ]) {
        const { db: coldDb } = await createWorkerD1Fixture({ d1Opts: { legacySchema: true } });
        const rows = Array.from({ length: 43 }, (_, idx) => makeBaghdadRow({
          topic: `amli_${baghdadBucketId}_subh`,
          station_id: "subh",
          station_name: "الفجر",
          tag: `2026-12-25-${tc.tagPrefix}-${idx}`,
          fire_at_utc: tc.minSec + tc.startOffsetSec + idx * tc.stepSec
        }));
        let simNowMs = (tc.minSec + tc.startOffsetSec) * 1000;
        const { res } = await runCronDispatch({
          db: coldDb,
          nowSec: tc.minSec,
          nowFn: () => simNowMs,
          sleepFn: async ms => { if (tc.stepSec) simNowMs += ms; },
          resetTokenCache: true,
          rows
        });
        assert(res.queried === 43 && res.sent === 43 && (tc.expectWaits === null || res.waitsMs.length === tc.expectWaits) && coldDb.stats.schemaBatchCalls === 2 && coldDb.stats.totalStatements <= 26, `dispatchDueSchedules with ${tc.label} must complete in <= 26 D1 queries (res=${JSON.stringify(res)}, queries=${coldDb.stats.totalStatements})`);
        coldDb.close();
      }
    }

    // 13c. Warm UNREGISTERED token recovery across 22 added + 22 removed topics (<= 26 external fetches, succeeds in 1 request)
    //      + updateFcmTopicSubscriptions subrequest budget exhaustion handling
    {
      const maxPrefs = {
        enabled: true, fajr: true, shuruq: true, dhuhr: true, asr: true, maghrib: true, isha: true,
        imsak: true, iftar: true, midnight: true, nightPrayer: true, extraStations: true, hijriOccasions: true,
        deeds: true, preAlertMinutes: 10
      };
      const targetTopics = resolveSubscribedTopics(baghdadBucketId, maxPrefs).topics;
      const oldTopics = targetTopics.map(t => t.replace(baghdadBucketId, "00000000000000ff"));
      assert(targetTopics.length >= 16 && oldTopics.length === targetTopics.length, `Expected full topic set for probe test (got ${targetTopics.length})`);

      let staleIidCalls = 0;
      let freshIidCalls = 0;
      await runWorkerScenario(
        {
          fcm: {
            accessToken: "ya29.probe-tok",
            fisToken: "fis-probe",
            fcmToken: "fcm-fresh-probe",
            onBatchAdd: b => {
              if (b.registration_tokens[0] === "stale-unregistered-tok") { staleIidCalls++; return jsonResponse({ results: [{ error: "UNREGISTERED" }] }); }
              freshIidCalls++;
            },
            onBatchRemove: b => {
              if (b.registration_tokens[0] === "stale-unregistered-tok") { staleIidCalls++; return jsonResponse({ results: [{ error: "UNREGISTERED" }] }); }
            }
          }
        },
        async ({ postSubscribe: postProbe, makeSub, fcm }) => {
          const probeRes = await postProbe({
            fcmToken: "stale-unregistered-tok",
            subscription: makeSub("probe-recover"),
            previousTopics: oldTopics,
            alertPrefs: maxPrefs
          });
          const probeJson = await probeRes.json();
          const totalProbeFetches = fcm.getRequestCount();
          const maxExpected = 1 + 1 + 2 + targetTopics.length; // 1 OAuth2 + 1 probe + 2 reg + N fresh adds <= 26 for 22 topics
          assert(probeRes.status === 200 && probeJson.ok === true && probeJson.fcmToken === "fcm-fresh-probe" && staleIidCalls === 1 && freshIidCalls === targetTopics.length && totalProbeFetches <= Math.max(26, maxExpected) && totalProbeFetches <= MAX_SUBREQUESTS_PER_INVOCATION, `Warm UNREGISTERED recovery must probe 1 topic, skip remaining stale IID calls, and finish <= 26 fetches (status=${probeRes.status}, staleIid=${staleIidCalls}, freshIid=${freshIidCalls}, totalFetches=${totalProbeFetches})`);
        }
      );

      // Fresh subscribe must dispatch all topic additions in a single parallel wave (no lone probe wave)
      {
        const wavePrefs = { enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true };
        const expectedWaveTopics = resolveSubscribedTopics(baghdadBucketId, wavePrefs).topics;
        let inFlightAdds = 0;
        let maxConcurrentAdds = 0;
        let addBatches = 0;
        const addDeferreds = [];
        await runWorkerScenario(
          {
            fcm: {
              accessToken: "ya29.fresh-wave-tok",
              fisToken: "fis-wave",
              fcmToken: "fcm-fresh-wave",
              onBatchAdd: () => {
                inFlightAdds++;
                if (inFlightAdds > maxConcurrentAdds) maxConcurrentAdds = inFlightAdds;
                const d = createDeferred();
                addDeferreds.push(d);
                if (addDeferreds.length === expectedWaveTopics.length) {
                  addBatches++;
                  for (const item of addDeferreds.splice(0)) item.resolve();
                }
                return d.promise.then(() => {
                  inFlightAdds--;
                  return jsonResponse({ results: [{}] });
                });
              }
            }
          },
          async ({ postSubscribe: postWave, makeSub }) => {
            const waveRes = await postWave({
              subscription: makeSub("fresh-wave"),
              alertPrefs: wavePrefs
            });
            const waveJson = await waveRes.json();
            assert(
              waveRes.status === 200 &&
              waveJson.ok === true &&
              expectedWaveTopics.length >= 6 &&
              maxConcurrentAdds === expectedWaveTopics.length &&
              addBatches === 1,
              `Fresh /api/push/subscribe must dispatch all ${expectedWaveTopics.length} iid/v1:batchAdd calls in 1 parallel wave without probing (status=${waveRes.status}, maxConcurrent=${maxConcurrentAdds}, waves=${addBatches})`
            );
          }
        );
      }

      // updateFcmTopicSubscriptions bounded to remaining subrequest budget
      const tinyBudget = createSubrequestBudget(3);
      let budgetFetchCalls = 0;
      const boundedOutcome = await updateFcmTopicSubscriptions({
        fcmToken: "tok-budget",
        addTopics: ["amli_b_1", "amli_b_2", "amli_b_3", "amli_b_4"],
        removeTopics: ["amli_b_old1"],
        accessToken: "ya29.budget",
        budget: tinyBudget,
        fetchImpl: async () => {
          budgetFetchCalls++;
          return jsonResponse({ results: [{}] });
        }
      });
      assert(budgetFetchCalls === 3 && boundedOutcome.addedTopics.length === 3 && boundedOutcome.failedAdds.length === 1 && boundedOutcome.failedAdds[0].iidError === "SUBREQUEST_BUDGET_EXHAUSTED" && boundedOutcome.failedRemoves.length === 1 && boundedOutcome.failedRemoves[0].iidError === "SUBREQUEST_BUDGET_EXHAUSTED", `updateFcmTopicSubscriptions must enforce subrequest budget and report skipped topics (calls=${budgetFetchCalls}, outcome=${JSON.stringify(boundedOutcome)})`);
    }

    // 13d. Full-batch (21 rows) HTTP 401 refresh + retry stays <= 44 external fetches; budget exhaustion returns rows to pending
    {
      const batch401MinSec = baseMinSec + 36000;
      let fetches401 = 0;
      let oauth401Count = 0;
      const { res: res401 } = await runCronDispatch({
        nowSec: batch401MinSec,
        resetTokenCache: true,
        rows: makeBurstRows(21, "full401", { station_id: "subh", formatted_time: "05:30 ص", fire_at_utc: batch401MinSec + 5 }),
        nowFn: () => (batch401MinSec + 5) * 1000,
        sleepFn: async () => {},
        onRequest: () => { fetches401++; },
        onOAuth: () => jsonResponse({ access_token: `ya29.full401-${++oauth401Count}`, expires_in: 3600 }),
        onSend: (_p, _u, opts) => opts.headers.authorization === "Bearer ya29.full401-1"
          ? new Response("Unauthorized", { status: 401 })
          : jsonResponse({ name: "ok" })
      });
      assert(res401.queried === 21 && res401.sent === 21 && res401.failed === 0 && oauth401Count === 2 && fetches401 === 44 && fetches401 <= MAX_SUBREQUESTS_PER_INVOCATION, `Full 21-row 401 refresh+retry must deliver all 21 rows in <= 44 fetches (res=${JSON.stringify(res401)}, oauth=${oauth401Count}, fetches=${fetches401})`);

      // Budget-exhausted 401 retry must return un-retried rows to pending while fresh
      const tightMinSec = batch401MinSec + 3600;
      let tightFetches = 0;
      let tightOauth = 0;
      // Budget = 8: 1 cold OAuth2 + 4 initial 401s + 1 forced refresh + 2 retries = 8 -> 2 sent, 2 returned to pending
      const { db: tight401Db, res: tightRes } = await runCronDispatch({
        nowSec: tightMinSec,
        resetTokenCache: true,
        maxSubrequests: 8,
        rows: makeBurstRows(4, "tight401", { station_id: "dhuhr", formatted_time: "12:00 م", fire_at_utc: tightMinSec + 5 }),
        nowFn: () => (tightMinSec + 5) * 1000,
        sleepFn: async () => {},
        onRequest: () => { tightFetches++; },
        onOAuth: () => jsonResponse({ access_token: `ya29.tight-${++tightOauth}`, expires_in: 3600 }),
        onSend: (_p, _u, opts) => opts.headers.authorization === "Bearer ya29.tight-1"
          ? new Response("Unauthorized", { status: 401 })
          : jsonResponse({ name: "ok" })
      });
      const tightPending = getSchedules(tight401Db).filter(r => r.status === "pending").length;
      assert(tightFetches === 8 && tightRes.sent === 2 && tightRes.retried === 2 && tightRes.failed === 0 && tightPending === 2, `Budget-exhausted 401 retries must return un-retried rows to pending (fetches=${tightFetches}, res=${JSON.stringify(tightRes)}, pending=${tightPending})`);

      // 13d-ii. Immediate OAuth2 token eviction on 401 (budget===1, OAuth2 503 during Cron 401 refresh, concurrent refresh protection, rs256KeyCache retention)
      {
        const saParsed = parseServiceAccount(serviceAccountJson);
        resetFcmTokenCache();

        // (a) budget.remaining() === 1: refresh skipped, but stale token is still evicted
        let b1OauthCalls = 0;
        const b1Fetch = async () => {
          b1OauthCalls++;
          return jsonResponse({ access_token: `ya29.b1-${b1OauthCalls}`, expires_in: 3600 });
        };
        const tok1 = await getFcmAccessToken(saParsed, { fetchImpl: b1Fetch, nowMs: 1_700_000_000_000 });
        const skippedRefresh = await refreshFcmAccessTokenIfBudgeted(
          opts => getFcmAccessToken(saParsed, { fetchImpl: b1Fetch, nowMs: 1_700_000_001_000, ...opts }),
          createSubrequestBudget(1),
          2,
          { staleToken: tok1 }
        );
        const tok2 = await getFcmAccessToken(saParsed, { fetchImpl: b1Fetch, nowMs: 1_700_000_002_000 });
        assert(
          tok1 === "ya29.b1-1" && skippedRefresh === null && tok2 === "ya29.b1-2" && b1OauthCalls === 2,
          `refreshFcmAccessTokenIfBudgeted must evict staleToken even when budget.remaining() === 1 (tok1=${tok1}, skipped=${skippedRefresh}, tok2=${tok2}, calls=${b1OauthCalls})`
        );

        // (b) OAuth2 HTTP 503 during Cron 401 refresh evicts revoked token so Run 2 incurs 0 wasted 401 subrequests
        const evictMinSec = tightMinSec + 3600;
        let evictOauthCalls = 0;
        let run2Wasted401s = 0;
        const evictRows = makeBurstRows(3, "evict503", { station_id: "subh", formatted_time: "05:15 ص", fire_at_utc: evictMinSec + 5 });
        const { db: evictDb, res: run1Res } = await runCronDispatch({
          nowSec: evictMinSec,
          resetTokenCache: true,
          rows: evictRows,
          nowFn: () => (evictMinSec + 5) * 1000,
          sleepFn: async () => {},
          onOAuth: () => {
            evictOauthCalls++;
            if (evictOauthCalls === 1) return jsonResponse({ access_token: "ya29.revoked-503", expires_in: 3600 });
            if (evictOauthCalls === 2) return new Response("OAuth temporary 503", { status: 503 });
            return jsonResponse({ access_token: "ya29.fresh-503", expires_in: 3600 });
          },
          onSend: (_p, _u, opts) => opts.headers.authorization === "Bearer ya29.revoked-503"
            ? new Response("Unauthorized", { status: 401 })
            : jsonResponse({ name: "ok" })
        });
        const { res: run2Res } = await runCronDispatch({
          db: evictDb,
          nowSec: evictMinSec + 60,
          resetTokenCache: false,
          nowFn: () => (evictMinSec + 65) * 1000,
          sleepFn: async () => {},
          onOAuth: () => {
            evictOauthCalls++;
            return jsonResponse({ access_token: "ya29.fresh-503", expires_in: 3600 });
          },
          onSend: (_p, _u, opts) => {
            if (opts.headers.authorization === "Bearer ya29.revoked-503") {
              run2Wasted401s++;
              return new Response("Unauthorized", { status: 401 });
            }
            return jsonResponse({ name: "ok" });
          }
        });
        assert(
          run1Res.retried === 3 && run2Res.sent === 3 && run2Wasted401s === 0 && evictOauthCalls === 3,
          `OAuth2 HTTP 503 during Cron 401 refresh must evict revoked token so Run 2 sends with 0 wasted 401s (run1=${JSON.stringify(run1Res)}, run2=${JSON.stringify(run2Res)}, wasted401=${run2Wasted401s}, oauth=${evictOauthCalls})`
        );

        // (c) Concurrent refresh protection: staleToken mismatch must not clobber a newer cached token
        resetFcmTokenCache();
        let concCalls = 0;
        const concFetch = async () => jsonResponse({ access_token: `ya29.conc-${++concCalls}`, expires_in: 3600 });
        const newerTok = await getFcmAccessToken(saParsed, { fetchImpl: concFetch, nowMs: 1_700_000_010_000 });
        const mismatchEvicted = invalidateFcmAccessToken("ya29.lagging-old");
        const stillNewer = await getFcmAccessToken(saParsed, { fetchImpl: concFetch, nowMs: 1_700_000_011_000 });
        assert(
          newerTok === "ya29.conc-1" && mismatchEvicted === false && stillNewer === "ya29.conc-1" && concCalls === 1,
          `invalidateFcmAccessToken must not evict a newer cached token when staleToken differs (evicted=${mismatchEvicted}, stillNewer=${stillNewer}, calls=${concCalls})`
        );

        // (d) rs256KeyCache retention: invalidateFcmAccessToken clears token without forcing crypto.subtle.importKey re-import
        resetFcmTokenCache();
        let importKeyCalls = 0;
        const countingCrypto = {
          subtle: {
            importKey: (...args) => { importKeyCalls++; return globalThis.crypto.subtle.importKey(...args); },
            sign: (...args) => globalThis.crypto.subtle.sign(...args)
          }
        };
        let keyOauthCalls = 0;
        const keyFetch = async () => jsonResponse({ access_token: `ya29.key-${++keyOauthCalls}`, expires_in: 3600 });
        const kt1 = await getFcmAccessToken(saParsed, { fetchImpl: keyFetch, cryptoImpl: countingCrypto, nowMs: 1_700_000_020_000 });
        const evictedKt1 = invalidateFcmAccessToken(kt1);
        const kt2 = await getFcmAccessToken(saParsed, { fetchImpl: keyFetch, cryptoImpl: countingCrypto, nowMs: 1_700_000_021_000 });
        assert(
          evictedKt1 === true && kt1 === "ya29.key-1" && kt2 === "ya29.key-2" && importKeyCalls === 1,
          `invalidateFcmAccessToken must preserve rs256KeyCache across token refreshes (evicted=${evictedKt1}, kt1=${kt1}, kt2=${kt2}, importKeyCalls=${importKeyCalls})`
        );
      }
    }

    // 13e. Transient status === 0 network errors reset fresh rows to pending, mark stale rows failed; local validation error marks failed
    {
      const netMinSec = baseMinSec + 43200;
      let nowCallCount = 0;
      // preCheck at netMinSec + 5 (so net-stale is 175s old < 180s and passes preCheck),
      // then after dispatch nowFn advances to netMinSec + 15 (so net-stale is 185s old >= 180s -> failed, net-fresh is 10s old -> pending)
      let currentNetMs = (netMinSec + 5) * 1000;
      const { db: netErrDb, res: netRes } = await runCronDispatch({
        nowSec: netMinSec,
        resetTokenCache: true,
        accessToken: "ya29.net-err",
        rows: [
          makeBaghdadRow({ station_id: "subh", tag: "net-fresh", fire_at_utc: netMinSec + 5 }),
          makeBaghdadRow({ station_id: "dhuhr", tag: "net-stale", fire_at_utc: netMinSec - 170 }),
          makeBaghdadRow({ topic: "invalid topic with spaces!", station_id: "asr", tag: "local-invalid", fire_at_utc: netMinSec + 5 })
        ],
        nowFn: () => { nowCallCount++; return currentNetMs; },
        sleepFn: async () => {},
        onSend: () => {
          currentNetMs = (netMinSec + 15) * 1000;
          throw new TypeError("fetch failed: connection reset");
        }
      });
      const netByTag = getScheduleStatusMap(netErrDb);
      assert(netRes.retried === 1 && netRes.failed === 2 && netByTag.get("net-fresh") === "pending" && netByTag.get("net-stale") === "failed" && netByTag.get("local-invalid") === "failed", `status===0 network errors must reset fresh rows to pending and mark stale/validation rows failed (res=${JSON.stringify(netRes)}, map=${JSON.stringify(Object.fromEntries(netByTag))})`);
    }

    // 13f. Coalesced multi-bucket D1 writes, 4-hour replenishment windows, and 02:15 UTC cleanup gating
    {
      const flushNow = new Date("2027-01-01T02:15:00Z");
      const flushSec = Math.floor(flushNow.getTime() / 1000);

      // (i) 3 buckets capped at 18 bucket-days coalesce into 1 write batch with 1 trailing bulk UPDATE
      const flushFix = await createSyntheticBucketsFixture({ count: 3, baseId: 0x2000, labelPrefix: "FlushCity", nowSec: flushSec, preOffsetsJson: "[]" });
      const { db: flushDb } = flushFix;
      const flushRes = await flushFix.runReplenish({ now: flushNow, maxBucketDays: 18, maxRows: 1000 });
      const { writeBatches, bucketUpdatesCount: bulkUpdatesCount, atomicBucketsOk } = inspectReplenishWriteBatches(flushDb);
      assert(flushRes.replenishedBuckets === 3 && flushRes.computedBucketDays === 18 && flushRes.stoppedEarly === true && writeBatches.length === 1 && bulkUpdatesCount === 1 && atomicBucketsOk, `replenishAndCleanupSchedules must coalesce 3 buckets into 1 write batch with 1 trailing bulk UPDATE (res=${JSON.stringify(flushRes)}, writeBatches=${writeBatches.length}, bulkUpdates=${bulkUpdatesCount})`);

      // (ii) Coalesced multi-bucket statement/round-trip budget for runCleanup=true vs runCleanup=false, plus 50-bucket-day scale within MAX_D1_QUERIES_PER_INVOCATION
      const refill50Fix = await createSyntheticBucketsFixture({ count: 50, baseId: 0x4000, labelPrefix: "Scale50", nowSec: flushSec, preOffsetsJson: "[]" });
      const refill50Res = await refill50Fix.runReplenish({
        now: flushNow,
        maxBucketDays: 18,
        maxRows: 1000,
        runCleanup: true
      });
      assert(refill50Res.replenishedBuckets === 3 && refill50Res.computedBucketDays === 18 && refill50Fix.db.stats.batchCalls === 2 && refill50Fix.db.stats.totalStatements <= 11, `Coalesced replenishment with runCleanup=true must finish in 2 round-trips and <=11 D1 statements (batches=${refill50Fix.db.stats.batchCalls}, stmts=${refill50Fix.db.stats.totalStatements})`);

      const refill50UncappedFix = await createSyntheticBucketsFixture({ count: 10, baseId: 0x4500, labelPrefix: "Uncapped", nowSec: flushSec, preOffsetsJson: "[]" });
      const refill50UncappedRes = await refill50UncappedFix.runReplenish({
        now: flushNow,
        maxBucketDays: 50,
        maxRows: Infinity,
        maxD1Queries: MAX_D1_QUERIES_PER_INVOCATION,
        runCleanup: true
      });
      assert(refill50UncappedRes.computedBucketDays === 50 && refill50UncappedFix.db.stats.totalStatements <= MAX_D1_QUERIES_PER_INVOCATION, `50 bucket-days coalesced refill must stay within MAX_D1_QUERIES_PER_INVOCATION=${MAX_D1_QUERIES_PER_INVOCATION} (days=${refill50UncappedRes.computedBucketDays}, stmts=${refill50UncappedFix.db.stats.totalStatements})`);

      const refillNoCleanupFix = await createSyntheticBucketsFixture({ count: 25, baseId: 0x5000, labelPrefix: "NoClean", nowSec: flushSec, preOffsetsJson: "[]" });
      const refillNoCleanupRes = await refillNoCleanupFix.runReplenish({
        now: new Date("2027-01-01T06:15:00Z"),
        maxBucketDays: 18,
        maxRows: 1000,
        runCleanup: false
      });
      assert(refillNoCleanupRes.replenishedBuckets === 3 && refillNoCleanupRes.computedBucketDays === 18 && refillNoCleanupFix.db.stats.batchCalls === 2 && refillNoCleanupFix.db.stats.totalStatements <= 7 && refillNoCleanupFix.db.stats.batchSqls[0].length === 1, `Coalesced replenishment with runCleanup=false must skip cleanup statements and finish in 2 round-trips and <=7 D1 statements (batches=${refillNoCleanupFix.db.stats.batchCalls}, stmts=${refillNoCleanupFix.db.stats.totalStatements}, initStmts=${refillNoCleanupFix.db.stats.batchSqls[0].length})`);

      // (iii) Scheduled cron cleanup gating across all six 4-hour UTC windows
      for (const hour of [2, 6, 10, 14, 18, 22]) {
        const winDate = new Date(`2027-01-01T${String(hour).padStart(2, "0")}:15:00Z`);
        const winSec = Math.floor(winDate.getTime() / 1000);
        const winFix = await createWorkerD1Fixture({
          buckets: [{
            bucket_id: baghdadBucketId,
            schedule_through_utc: "2027-01-14",
            created_at_utc: winSec - 86400,
            updated_at_utc: winSec - 86400,
            last_active_utc: winSec
          }]
        });
        winFix.db.insertSchedule(makeBaghdadRow({
          tag: "2026-12-20-subh-expired",
          fire_at_utc: winSec - 5 * 86400,
          status: "sent"
        }));
        const winRes = await workerHandler.scheduled(
          { cron: DAILY_REPLENISH_CRON, scheduledTime: winDate.getTime() },
          winFix.env,
          null
        );
        const expectCleanup = hour === 2;
        assert(winRes.configured === true && winRes.replenishedBuckets === 1 && winFix.db.stats.batchSqls[0].length === (expectCleanup ? 7 : 1) && winRes.prunedRows === (expectCleanup ? 1 : 0), `Scheduled replenishment at ${String(hour).padStart(2, "0")}:15 UTC must ${expectCleanup ? "run" : "skip"} cleanup (initStmts=${winFix.db.stats.batchSqls[0].length}, prunedRows=${winRes.prunedRows})`);
      }
    }

    // 13g. Lazy D1 schema recovery on cold isolates (0 eager DDL batches on migrated DB; auto-migrates legacy DB on schema error)
    {
      assert(isD1SchemaError(new Error("D1_ERROR: no such table: push_buckets")) && isD1SchemaError(new Error("D1_ERROR: no such column: fasting_type")) && isD1SchemaError(new Error("D1_ERROR: table push_buckets has no column named hijri_offset")) && !isD1SchemaError(new Error("D1_ERROR: transient timeout")), "isD1SchemaError must match SQLite missing-table and missing-column errors only");

      // Fresh cold DB instances (never seen by ensureD1Schema WeakMap) on already-migrated schema -> 0 schema batches!
      const { db: coldDispatchDb, res: coldDispatchRes } = await runCronDispatch({
        nowSec: baseMinSec,
        nowFn: () => baseMinSec * 1000,
        sleepFn: async () => {}
      });
      assert(coldDispatchRes.configured === true && coldDispatchDb.stats.schemaBatchCalls === 0 && coldDispatchDb.stats.schemaDirectCalls === 0, `Cold dispatchDueSchedules on migrated DB must run 0 schema batches (batches=${coldDispatchDb.stats.schemaBatchCalls}, direct=${coldDispatchDb.stats.schemaDirectCalls})`);

      const coldReplenishFix = await createWorkerD1Fixture();
      const { db: coldReplenishDb } = coldReplenishFix;
      const coldReplenishRes = await coldReplenishFix.runReplenish({ now: new Date("2026-12-25T02:15:00Z") });
      assert(coldReplenishRes.configured === true && coldReplenishDb.stats.schemaBatchCalls === 0 && coldReplenishDb.stats.schemaDirectCalls === 0, `Cold replenishAndCleanupSchedules on migrated DB must run 0 schema batches (batches=${coldReplenishDb.stats.schemaBatchCalls}, direct=${coldReplenishDb.stats.schemaDirectCalls})`);

      const coldSubFix = await createWorkerD1Fixture();
      const coldUnsubFix = await createWorkerD1Fixture();
      const { db: coldSubDb } = coldSubFix;
      const { db: coldUnsubDb } = coldUnsubFix;
      await coldSubFix.withFcmFetch(
        { accessToken: "ya29.cold-lazy", fisToken: "fis-cold-lazy", fcmToken: "fcm-cold-lazy" },
        async () => {
          resetFcmTokenCache();
          const coldSubRes = await coldSubFix.postSubscribe({ subscription: coldSubFix.makeSub("cold-lazy") });
          assert(coldSubRes.status === 200 && coldSubDb.stats.schemaBatchCalls === 0 && coldSubDb.stats.schemaDirectCalls === 0, `Cold /api/push/subscribe on migrated DB must run 0 schema batches (status=${coldSubRes.status}, batches=${coldSubDb.stats.schemaBatchCalls})`);

          const coldUnsubRes = await coldUnsubFix.postUnsubscribe({ fcmToken: "fcm-cold-lazy", topics: [], bucketId: baghdadBucketId });
          assert(coldUnsubRes.status === 200 && coldUnsubDb.stats.schemaBatchCalls === 0 && coldUnsubDb.stats.schemaDirectCalls === 0, `Cold /api/push/unsubscribe on migrated DB must run 0 schema batches (status=${coldUnsubRes.status}, batches=${coldUnsubDb.stats.schemaBatchCalls})`);
        }
      );

      // Legacy DB auto-migrates lazily on dispatchDueSchedules and replenishAndCleanupSchedules
      const { db: legacyDispatchDb } = await createWorkerD1Fixture({ d1Opts: { legacySchema: true } });
      const { res: legDispRes } = await runCronDispatch({
        db: legacyDispatchDb,
        nowSec: baseMinSec,
        nowFn: () => baseMinSec * 1000,
        sleepFn: async () => {}
      });
      assert(legDispRes.configured === true && legacyDispatchDb.stats.schemaBatchCalls === 2 && legacyDispatchDb.scheduleColumns.has("fasting_type"), `Legacy dispatchDueSchedules must lazily recover schema and retry (batches=${legacyDispatchDb.stats.schemaBatchCalls})`);

      const legacyReplenishFix = await createWorkerD1Fixture({ d1Opts: { legacySchema: true } });
      const { db: legacyReplenishDb } = legacyReplenishFix;
      const legRepRes = await legacyReplenishFix.runReplenish({ now: new Date("2026-12-25T02:15:00Z") });
      assert(legRepRes.configured === true && legacyReplenishDb.stats.schemaBatchCalls === 2 && legacyReplenishDb.bucketColumns.has("hijri_offset"), `Legacy replenishAndCleanupSchedules must lazily recover schema and retry (batches=${legacyReplenishDb.stats.schemaBatchCalls})`);
    }

  }

  // 17. Round 50 Batch 3a: Multi-tab claim gate, SW sibling broadcast, async hydration gate, bucketProof + 60d TTL, fasting/excused/Nafilah push parity, and push context dedup/overlap
  {
    // 17a. Split fasting topics (imsak/iftar vs imsak_rec/iftar_rec) & unified EXCUSED_MUTE_STATION_IDS muting
    const defaultTopics = resolveSubscribedTopics(baghdadBucketId, { enabled: true, imsak: true, iftar: true, preAlertMinutes: 10 }, { excusedMuted: false, fastRecommended: false });
    assert(defaultTopics.topics.includes(`amli_${baghdadBucketId}_imsak`) && defaultTopics.topics.includes(`amli_${baghdadBucketId}_iftar`) && defaultTopics.topics.includes(`amli_${baghdadBucketId}_imsak_pre10`) && defaultTopics.topics.includes(`amli_${baghdadBucketId}_iftar_pre10`) && !defaultTopics.topics.some(t => t.includes("_rec")), `resolveSubscribedTopics must omit imsak_rec/iftar_rec when fastRecommended=false (got ${JSON.stringify(defaultTopics.topics)})`);
    const recEnabledTopics = resolveSubscribedTopics(baghdadBucketId, { enabled: true, imsak: true, iftar: false, preAlertMinutes: 10 }, { excusedMuted: false, fastRecommended: true });
    assert(recEnabledTopics.topics.includes(`amli_${baghdadBucketId}_imsak_rec`) && recEnabledTopics.topics.includes(`amli_${baghdadBucketId}_imsak_rec_pre10`) && !recEnabledTopics.topics.includes(`amli_${baghdadBucketId}_iftar_rec`) && !recEnabledTopics.topics.includes(`amli_${baghdadBucketId}_iftar_rec_pre10`), `resolveSubscribedTopics must gate imsak_rec/iftar_rec on both fastRecommended and matching pref (got ${JSON.stringify(recEnabledTopics.topics)})`);
    const excusedTopics = resolveSubscribedTopics(baghdadBucketId, { enabled: true, fajr: true, dhuhr: true, imsak: true, iftar: true, preAlertMinutes: 10 }, { excusedMuted: true, fastRecommended: true });
    assert(!excusedTopics.topics.some(t => /_(?:subh|dhuhr|asr|maghrib|isha|imsak|iftar|imsak_rec|iftar_rec)(?:_pre\d+)?$/.test(t)), `resolveSubscribedTopics with excusedMuted=true must mute all EXCUSED_MUTE_STATION_IDS including iftar, imsak_rec, and iftar_rec (got ${JSON.stringify(excusedTopics.topics)})`);
    const shawwalRecPre = precomputeBucketSchedules({
      bucketId: baghdadBucketId,
      lat: 33.3,
      lng: 44.4,
      timezone: "Asia/Baghdad",
      calcSettings: { method: "Jafari" },
      preOffsets: [10],
      startDate: new Date("2027-03-17T06:00:00Z"),
      horizonDays: 5
    });
    const recImsakPreRow = shawwalRecPre.rows.find(r => r.station_id === "imsak" && r.fasting_type === "recommended" && r.is_pre_alert === 0);
    const recImsakPreAlertRow = shawwalRecPre.rows.find(r => r.station_id === "imsak" && r.fasting_type === "recommended" && r.is_pre_alert === 1);
    const recIftarPreRow = shawwalRecPre.rows.find(r => r.station_id === "iftar" && r.fasting_type === "recommended" && r.is_pre_alert === 0);
    assert(recImsakPreRow?.topic === `amli_${baghdadBucketId}_imsak_rec` && recImsakPreAlertRow?.topic === `amli_${baghdadBucketId}_imsak_rec_pre10` && recIftarPreRow?.topic === `amli_${baghdadBucketId}_iftar_rec`, `Recommended fasting rows must route to imsak_rec/iftar_rec topics (imsak=${recImsakPreRow?.topic}, pre=${recImsakPreAlertRow?.topic}, iftar=${recIftarPreRow?.topic})`);

    // 17b. Nafilah bucket alignment (showAsrFadila & showIshaOpt) & default bucket ID preservation
    const defNorm = normalizeBucketInput({ coords: { lat: 33.3, lng: 44.4 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, hijriOffset: 0, showAsrFadila: false, showIshaOpt: false });
    const defId = await computeBucketId(defNorm);
    assert(defId === baghdadBucketId, `Default showAsrFadila=false/showIshaOpt=false must preserve bucketId (${defId} vs ${baghdadBucketId})`);
    const afNorm = normalizeBucketInput({ coords: { lat: 33.3, lng: 44.4 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, hijriOffset: 0, showAsrFadila: true, showIshaOpt: false });
    const ioNorm = normalizeBucketInput({ coords: { lat: 33.3, lng: 44.4 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, hijriOffset: 0, showAsrFadila: false, showIshaOpt: true });
    const bothNorm = normalizeBucketInput({ coords: { lat: 33.3, lng: 44.4 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, hijriOffset: 0, showAsrFadila: true, showIshaOpt: true });
    const [afId, ioId, bothId] = await Promise.all([computeBucketId(afNorm), computeBucketId(ioNorm), computeBucketId(bothNorm)]);
    assert(new Set([defId, afId, ioId, bothId]).size === 4, `All 4 combinations of showAsrFadila/showIshaOpt must produce distinct bucketIds`);
    const nafDate = new Date("2026-12-20T06:00:00Z");
    const daySchedule = PrayerTiming.computePrayerTimes({ lat: 33.3, lng: 44.4 }, nafDate, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: "Asia/Baghdad" });
    for (const [af, io] of [[false, false], [true, false], [false, true], [true, true]]) {
      const expectedNaf = computeNafilahStartTimes({
        dayPt: daySchedule.pt,
        eveningPt: daySchedule.pt,
        eveningSunnah: daySchedule.sunnah,
        showAsrFadila: af,
        showIshaOpt: io,
        ishaStart: io ? daySchedule.pt.isha : daySchedule.pt.maghrib,
        endOfNight: daySchedule.sunnah.middleOfTheNight
      });
      const coreStations = WorshipSchedule.buildCoreWorshipStations({
        pt: daySchedule.pt,
        sunnah: daySchedule.sunnah,
        now: nafDate,
        showAsrFadila: af,
        showIshaOpt: io
      });
      const expectedAsrSec = Math.round(coreStations.find(s => s.id === "asr").time.getTime() / 1000);
      const expectedIshaSec = Math.round(coreStations.find(s => s.id === "isha").time.getTime() / 1000);
      const pre = precomputeBucketSchedules({
        bucketId: "naf_test",
        lat: 33.3,
        lng: 44.4,
        timezone: "Asia/Baghdad",
        calcSettings: { method: "Jafari" },
        showAsrFadila: af,
        showIshaOpt: io,
        preOffsets: [10],
        startDate: nafDate,
        horizonDays: 1
      });
      const nafAsrRow = pre.rows.find(r => r.tag === "2026-12-20-nafila_asr");
      const watiraRow = pre.rows.find(r => r.tag === "2026-12-20-watira");
      const asrRow = pre.rows.find(r => r.tag === "2026-12-20-asr");
      const asrPreRow = pre.rows.find(r => r.tag === "2026-12-20-asr-pre-10");
      const ishaRow = pre.rows.find(r => r.tag === "2026-12-20-isha");
      const ishaPreRow = pre.rows.find(r => r.tag === "2026-12-20-isha-pre-10");
      assert(nafAsrRow?.fire_at_utc === Math.round(expectedNaf.nafila_asr.getTime() / 1000) && watiraRow?.fire_at_utc === Math.round(expectedNaf.watira.getTime() / 1000) && asrRow?.fire_at_utc === expectedAsrSec && asrPreRow?.fire_at_utc === expectedAsrSec - 600 && ishaRow?.fire_at_utc === expectedIshaSec && ishaPreRow?.fire_at_utc === expectedIshaSec - 600, `Combined-prayer & nafilah precompute must match buildCoreWorshipStations for showAsrFadila=${af}, showIshaOpt=${io} (asr=${asrRow?.fire_at_utc}/${expectedAsrSec}, isha=${ishaRow?.fire_at_utc}/${expectedIshaSec})`);
    }

    // 17c. HMAC bucketProof verification on migration (empty vs shared bucket) & 60-day stale bucket TTL
    const migFix = await createWorkerD1Fixture();
    const { db: migDb } = migFix;
    const migToken = "fcm-proof-tok-1";
    const nowSec = Math.floor(new Date("2026-12-25T12:00:00Z").getTime() / 1000);
    await migFix.withFcmFetch(
      { accessToken: "oa-proof", fisToken: "fis-proof", fcmToken: migToken },
      async () => {
        resetFcmTokenCache();
        const migNow = new Date(nowSec * 1000);
        const sub1Res = await migFix.postSubscribe({
          coords: { lat: 33.3, lng: 44.4 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true },
          subscription: migFix.makeSub("proof-1")
        }, { now: migNow });
        const sub1 = await sub1Res.json();
        assert(sub1Res.status === 200 && sub1.ok === true && typeof sub1.bucketProof === "string" && sub1.bucketProof.length > 20, `POST /api/push/subscribe must return signed bucketProof (got ${JSON.stringify(sub1)})`);
        const oldBucketId = sub1.bucketId;
        const oldSchedulesBefore = migFix.getPendingCount(oldBucketId);
        assert(oldSchedulesBefore > 0, "Old bucket must have pending schedules before migration");

        // Verified migration to Najaf decrements old bucket to 0 and deletes future pending schedules
        const sub2Res = await migFix.postSubscribe({
          fcmToken: sub1.fcmToken,
          previousBucketId: oldBucketId,
          previousBucketProof: sub1.bucketProof,
          previousTopics: sub1.topics,
          coords: { lat: 32.0, lng: 44.3 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true }
        }, { now: migNow });
        const sub2 = await sub2Res.json();
        assert(sub2Res.status === 200 && sub2.ok === true && sub2.bucketId !== oldBucketId, "Verified migration must succeed");
        const oldBucketAfter = migDb.buckets.get(oldBucketId);
        const oldFuturePendingAfter = getSchedules(migDb).filter(r => r.bucket_id === oldBucketId && r.status === "pending" && r.fire_at_utc >= nowSec).length;
        assert(oldBucketAfter?.subscriber_count === 0 && oldFuturePendingAfter === 0, `Verified migration from sole-subscriber bucket must decrement count to 0 and delete future pending schedules (count=${oldBucketAfter?.subscriber_count}, pending=${oldFuturePendingAfter})`);

        // Shared bucket (subscriber_count >= 2 -> 1) keeps its pending schedules intact
        const sharedBucketId = sub2.bucketId;
        migDb.db.prepare("UPDATE push_buckets SET subscriber_count = 2 WHERE bucket_id = ?").run(sharedBucketId);
        const sharedPendingBefore = migFix.getPendingCount(sharedBucketId);
        const sub3Res = await migFix.postSubscribe({ fcmToken: sub2.fcmToken, previousBucketId: sharedBucketId, previousBucketProof: sub2.bucketProof, previousTopics: sub2.topics, coords: { lat: 35.7, lng: 51.4 }, timezone: "Asia/Tehran", calcSettings: { method: "Jafari" }, alertPrefs: { enabled: true, fajr: true } });
        assert(sub3Res.status === 200, "Migration from shared bucket must succeed");
        const sharedPendingAfter = getSchedules(migDb).filter(r => r.bucket_id === sharedBucketId && r.status === "pending").length;
        assert(migDb.buckets.get(sharedBucketId)?.subscriber_count === 1 && sharedPendingAfter === sharedPendingBefore, `Shared bucket with remaining subscribers must keep all pending schedules (count=${migDb.buckets.get(sharedBucketId)?.subscriber_count}, before=${sharedPendingBefore}, after=${sharedPendingAfter})`);

        // 60-day STALE_BUCKET_RETENTION_SEC prunes abandoned active buckets & cascades schedules
        assert(STALE_BUCKET_RETENTION_SEC === 60 * 24 * 3600, `STALE_BUCKET_RETENTION_SEC must be 60 days`);
        const staleNow = new Date("2026-12-25T02:15:00Z");
        const staleNowSec = Math.floor(staleNow.getTime() / 1000);
        migDb.db.prepare("UPDATE push_buckets SET last_active_utc = ? WHERE bucket_id = ?").run(staleNowSec - STALE_BUCKET_RETENTION_SEC - 3600, sharedBucketId);
        const repStale = await replenishAndCleanupSchedules({ DB: migDb }, { now: staleNow });
        assert(repStale.prunedBuckets >= 1 && !migDb.buckets.has(sharedBucketId) && getSchedules(migDb).every(r => r.bucket_id !== sharedBucketId), `60-day stale bucket must be pruned along with its orphaned schedules (pruned=${repStale.prunedBuckets})`);
      }
    );

    // 17d. SW MARK_PRAYER_FIRED sibling broadcast, PUSH_CONTEXT_KEY dedup (incl. restart), and recommended fasting defensive coalescing
    {
      const sw1 = createSwPushScenario({ origin: "https://amli.app", clientIds: [ { id: "tab1", url: "https://amli.app/" }, { id: "tab2", url: "https://amli.app/settings" } ] });
      const clientMsgs = { tab1: sw1.clientMsgs.get("tab1"), tab2: sw1.clientMsgs.get("tab2") };

      // MARK_PRAYER_FIRED broadcasts ALERT_FIRED to sibling client (excluding sender)
      await sw1.dispatchMessage(
        { type: "MARK_PRAYER_FIRED", tags: ["2026-12-25-dhuhr"], dayKey: "2026-12-25" },
        { source: { id: "tab1" } }
      );
      assert(clientMsgs.tab1.length === 0 && clientMsgs.tab2.length === 1 && clientMsgs.tab2[0].type === "ALERT_FIRED" && clientMsgs.tab2[0].tags.includes("2026-12-25-dhuhr"), `MARK_PRAYER_FIRED must broadcast ALERT_FIRED to sibling window clients (tab1=${JSON.stringify(clientMsgs.tab1)}, tab2=${JSON.stringify(clientMsgs.tab2)})`);

      // SYNC_PUSH_CONTEXT deduplicates identical writes in-memory AND across SW restart
      const putsBefore = sw1.store.stats.put;
      const samplePushCtx = { coords: { lat: 33.3, lng: 44.4 }, timezone: "Asia/Baghdad", fastRecommended: false, bucketId: baghdadBucketId, fcmToken: "t1", topics: [] };
      for (let i = 0; i < 3; i++) {
        await sw1.dispatchMessage({ type: "SYNC_PUSH_CONTEXT", context: samplePushCtx });
      }
      assert(sw1.store.stats.put - putsBefore === 1, `SW SYNC_PUSH_CONTEXT must skip duplicate writes (expected 1 put, got ${sw1.store.stats.put - putsBefore})`);

      // Fresh SW isolate (restart) sharing the same CacheStorage reads cached PUSH_CONTEXT_KEY and skips identical write
      const sw2 = createSwPushScenario({ origin: "https://amli.app", store: sw1.store });
      await sw2.dispatchMessage({ type: "SYNC_PUSH_CONTEXT", context: samplePushCtx });
      assert(sw1.store.stats.put - putsBefore === 1, `Restarted SW must compare against CacheStorage and skip identical PUSH_CONTEXT_KEY write (puts=${sw1.store.stats.put - putsBefore})`);

      // Defensive recommended fasting coalescing in handleIncomingPush when fastRecommended=false
      await sw2.dispatchPush({
        data: {
          stationId: "imsak",
          stationName: "الإمساك",
          fastingType: "recommended",
          tag: "2026-12-25-imsak",
          fireAtUtc: String(Math.floor(new Date("2026-12-25T02:30:00Z").getTime() / 1000))
        }
      });
      assert(sw2.shownNotifs.length === 1 && sw2.shownNotifs[0].opts?.silent === true && sw2.shownNotifs[0].opts?.data?.fastRecommendedMuted === true, `Stale recommended fasting push must silently coalesce when fastRecommended=false (notifs=${JSON.stringify(sw2.shownNotifs)})`);
    }

    // 17e. Client SYNC_PUSH_CONTEXT dedup + single cold SW lookup + overlapped fetchPushConfig + lookup-throw fallback
    {
      const postedMsgs = [];
      const swTarget = { postMessage: m => postedMsgs.push(m) };
      let readyCount = 0;
      let getSubCount = 0;
      const timeline = [];
      const mockSub = makeMockPushSub("https://fcm.googleapis.com/fcm/send/overlap-1", { keys: TEST_PUSH_KEYS });
      const mockRegObj = {
        active: swTarget,
        pushManager: {
          getSubscription: async () => { getSubCount++; return mockSub; },
          subscribe: async () => mockSub
        }
      };
      const mockSwOverlap = {
        controller: swTarget,
        get ready() {
          readyCount++;
          timeline.push("sw.ready:start");
          return new Promise(resolve => setTimeout(() => { timeline.push("sw.ready:end"); resolve(mockRegObj); }, 15));
        },
        getRegistration: async () => mockRegObj
      };
      await withPushWorshipEnv(
        { serviceWorker: mockSwOverlap, fetch: async () => new Response("Unexpected global fetch", { status: 500 }) },
        async () => {
          applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
            withCityTimeZone: true, calcSettings: "default", alertPrefs: normalizeAlertPrefs({ enabled: true, fajr: true })
          });
          resetPushClientSessionCache();
          globalThis.localStorage.removeItem(PUSH_STATE_STORAGE_KEY);
          invalidateStorageCacheKey(PUSH_STATE_STORAGE_KEY);
          const res1 = await syncPush({
            onConfig: () => {
              timeline.push("config:start");
              return jsonResponse({ configured: true, vapidPublicKey: TEST_VAPID_KEY });
            },
            subscribeRes: () => jsonResponse({
              ok: true,
              fcmToken: "tok-overlap-1",
              bucketId: baghdadBucketId,
              bucketProof: "proof-overlap-1",
              topics: [`amli_${baghdadBucketId}_subh`]
            })
          });
          assert(res1.ok === true && readyCount === 1 && getSubCount === 1 && timeline.indexOf("config:start") < timeline.indexOf("sw.ready:end"), `Cold push sync must overlap fetchPushConfig with SW lookup and only query SW once (res1=${JSON.stringify(res1)}, ready=${readyCount}, getSub=${getSubCount}, timeline=${JSON.stringify(timeline)})`);
          assert(getStoredWebPushState()?.bucketProof === "proof-overlap-1", "Client must persist bucketProof in PUSH_STATE_STORAGE_KEY");

          // Repeat cached pass 2x: 0 additional SYNC_PUSH_CONTEXT posts
          const syncPostsBefore = postedMsgs.filter(m => m.type === "SYNC_PUSH_CONTEXT").length;
          await syncWebPushSubscription({ force: false, fetchImpl: async () => new Response("No network expected", { status: 500 }) });
          await syncWebPushSubscription({ force: false, fetchImpl: async () => new Response("No network expected", { status: 500 }) });
          const syncPostsAfter = postedMsgs.filter(m => m.type === "SYNC_PUSH_CONTEXT").length;
          assert(syncPostsBefore === 1 && syncPostsAfter === 1, `Cached push passes must deduplicate identical SYNC_PUSH_CONTEXT posts (before=${syncPostsBefore}, after=${syncPostsAfter})`);
        }
      );
    }

    // 17f. Multi-tab claim gate (Web Locks race) & slow CacheStorage hydration blocking intermediate 1 Hz ticks
    {
      const dueDate = new Date("2026-12-25T12:00:00Z");
      const dhuhrPt = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, dueDate, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ }).pt;
      const dhuhrPlus1m = new Date(dhuhrPt.dhuhr.getTime() + 60_000);
      const dhuhrTag = "2026-12-25-dhuhr";

      await withSwHydrationEnv(
        {
          swCacheData: { [dhuhrTag]: true },
          gateCacheOpen: true,
          storage: true,
          locationHref: "https://amli.app/",
          applyBaghdad: true,
          alertPrefs: { enabled: true, dhuhr: true, soundMode: "off" }
        },
        async ({ shown: notifCalls, releaseOpen }) => {
          const coreSlice = [{ id: "dhuhr", name: "صلاة الظهر", time: dhuhrPt.dhuhr }];
          runForegroundAlertCycle(dhuhrPlus1m, coreSlice);
          // Interleaved 1 Hz ticks while hydration is in flight must not emit notifications
          runForegroundAlertCycle(new Date(dhuhrPlus1m.getTime() + 1000), coreSlice);
          runForegroundAlertCycle(new Date(dhuhrPlus1m.getTime() + 2000), coreSlice);
          assert(notifCalls.length === 0, `1 Hz ticks during slow CacheStorage hydration must emit 0 notifications (got ${notifCalls.length})`);

          releaseOpen();
          await sleepReal(15);
          assert(notifCalls.length === 0 && state.firedToday[dhuhrTag] === true, `Settled hydration must merge SW fired tag and never re-fire (notifs=${notifCalls.length})`);
        }
      );

      // Concurrent multi-tab claim gate with navigator.locks serializes claim and emits once
      let lockChain = Promise.resolve();
      const mockLocks = {
        request: (_name, cb) => {
          const next = lockChain.then(() => cb());
          lockChain = next.then(() => {}, () => {});
          return next;
        }
      };
      const raceNotifs = [];
      await withPatched(navigator, { locks: mockLocks }, () =>
        withMockEnv(
          {
            storage: true,
            notification: { permission: "granted", onConstruct: (t, o) => raceNotifs.push({ t, o }) }
          },
          async ({ storage }) => {
            state.coords = BAGHDAD_COORDS;
            state.cityTimeZone = BAGHDAD_TZ;
            state.calcSettings = { ...PrayerTiming.DEFAULT_CALC_SETTINGS };
            state.alertPrefs = normalizeAlertPrefs({ enabled: true, dhuhr: true, extraStations: false, soundMode: "off" });
            state.firedToday = {};
            storage.removeItem(FIRED_ALERTS_KEY);
            invalidateStorageCacheKey(FIRED_ALERTS_KEY);
            rehydrateFiredAlertsFromStorage(dhuhrPlus1m, { replace: true });

            const coreSlice = [{ id: "dhuhr", name: "صلاة الظهر", time: dhuhrPt.dhuhr }];
            const p1 = checkStationNotifications(dhuhrPlus1m, coreSlice);
            // Simulate sibling tab with stale in-memory state.firedToday before p1 finishes
            state.firedToday = {};
            const p2 = checkStationNotifications(dhuhrPlus1m, coreSlice);
            await Promise.all([p1, p2]);
            assert(raceNotifs.length === 1, `Concurrent multi-tab claim race must emit exactly 1 notification (got ${raceNotifs.length})`);
          }
        )
      );
    }

  }

  // 18. Round 55 Batch 1 regression suite:
  //     (18a) Priority-first Cron claim, 43-row dynamic budget, SQL legacy deeds filter, 401 refresh failure retryability, & budget-0 short-circuit
  //     (18b) Resumable chunked topic sync (2-pass migration & forceTopicSync), 401 OAuth2 recovery, client 502 proof preservation, & verified unsubscribe cleanup
  //     (18c) Web Push excusedMuted scoped strictly to continuous pause (single-day excused stays excusedMuted:false, legacy ex1 recovery)
  //     (18d) fastingType propagation onto pre-alert stations, SW schedules, topic routing, & priority tier
  {
    // 18a-1. Priority-first claim across 50+ mixed rows spanning 1 minute + SQL exclusion of legacy deeds_slot_*
    const r55Sec = baseMinSec + 86400;
    const { db: prioBurstDb } = await createWorkerD1Fixture({ buckets: [{}] });
    const prioBurstRows = [
      // 10 legacy non-Clock deeds_slot_* firing earliest (must consume 0 claim slots)
      ...makeBurstRows(10, "r55-legacy", i => ({ topic: `amli_${baghdadBucketId}_deeds`, station_id: `deeds_slot_legacy_${i}`, station_name: JSON.stringify([{ id: 990 + i, t: "عمل قديم" }]), formatted_time: "05:00 ص", fire_at_utc: r55Sec + 2 })),
      // 15 early pre-alerts firing at t+5
      ...makeBurstRows(15, "r55-pre", { station_id: "maghrib", is_pre_alert: 1, pre_alert_minutes: 10, formatted_time: "06:00 م", fire_at_utc: r55Sec + 5 }),
      // 10 early valid Clock deeds_slot_* firing at t+8
      ...makeBurstRows(10, "r55-clock-deed", i => ({ topic: `amli_${baghdadBucketId}_deeds`, station_id: `deeds_slot_clock_${i}`, station_name: JSON.stringify([{ id: 304, t: "دعاء العهد" }]), formatted_time: "06:00 م", fire_at_utc: r55Sec + 8 })),
      // 10 early nafila_fajr rows firing at t+9
      ...makeBurstRows(10, "r55-nafila", { topic: `amli_${baghdadBucketId}_nawafil`, station_id: "nafila_fajr", station_name: "نافلة الصبح", formatted_time: "06:00 م", fire_at_utc: r55Sec + 9 }),
      // 20 later obligatory prayers (15 maghrib + 5 obligatory imsak) firing at t+40
      ...makeBurstRows(15, "r55-oblig-maghrib", { station_id: "maghrib", formatted_time: "06:00 م", fire_at_utc: r55Sec + 40 }),
      ...makeBurstRows(5, "r55-oblig-imsak", { station_id: "imsak", fasting_type: "obligatory", formatted_time: "04:30 ص", fire_at_utc: r55Sec + 35 })
    ];
    await persistBucketSchedules(prioBurstDb, baghdadBucketId, prioBurstRows, "2027-01-20", r55Sec);
    const claimed50 = await claimDueSchedules(prioBurstDb, {
      windowStartSec: r55Sec,
      windowEndSec: r55Sec + 60,
      nowSec: r55Sec,
      limit: MAX_DUE_ROWS_PER_RUN
    });
    const claimedTags50 = claimed50.map(r => r.tag);
    const obligClaimedCount = claimedTags50.filter(t => t.startsWith("r55-oblig-")).length;
    const legacyClaimedCount = claimedTags50.filter(t => t.startsWith("r55-legacy-")).length;
    const isChronological = claimed50.every((r, idx) => idx === 0 || Number(r.fire_at_utc) >= Number(claimed50[idx - 1].fire_at_utc));
    assert(claimed50.length === 43 && obligClaimedCount === 20 && legacyClaimedCount === 0 && isChronological, `Priority-first claim must claim 43 valid rows with all 20 later obligatory prayers, 0 legacy deeds, and chronological order (len=${claimed50.length}, oblig=${obligClaimedCount}, legacy=${legacyClaimedCount}, chrono=${isChronological})`);

    // 18a-2. Forced 401 OAuth2 refresh error (400) & subsequent unrefreshed 401 return fresh rows to pending
    const r55AuthSec = r55Sec + 3600;
    let authRefreshCalls = 0;
    const { db: r55AuthDb, res: r55AuthRes } = await runCronDispatch({
      nowSec: r55AuthSec,
      resetTokenCache: true,
      rows: [
        makeBaghdadRow({ station_id: "subh", tag: "r55-401-grp1", fire_at_utc: r55AuthSec + 5 }),
        makeBaghdadRow({ station_id: "dhuhr", tag: "r55-401-grp2", fire_at_utc: r55AuthSec + 15 })
      ],
      nowFn: () => (r55AuthSec + 20) * 1000,
      sleepFn: async () => {},
      onOAuth: () => {
        authRefreshCalls++;
        if (authRefreshCalls === 1) return jsonResponse({ access_token: "ya29.expired-1", expires_in: 3600 });
        return new Response("invalid_grant", { status: 400 });
      },
      onSend: () => new Response("Unauthorized", { status: 401 })
    });
    const r55AuthStatuses = new Map(getSchedules(r55AuthDb).map(r => [r.tag, r.status]));
    assert(authRefreshCalls === 2 && r55AuthRes.retried === 2 && r55AuthRes.failed === 0 && r55AuthStatuses.get("r55-401-grp1") === "pending" && r55AuthStatuses.get("r55-401-grp2") === "pending", `Forced 401 refresh error and subsequent unrefreshed 401 must return fresh rows to pending (calls=${authRefreshCalls}, res=${JSON.stringify(r55AuthRes)}, map=${JSON.stringify(Object.fromEntries(r55AuthStatuses))})`);

    // 18a-3. Budget exhaustion short-circuits remaining activeGroups back to pending with 0 extra sleepFn waits
    const r55ShortSec = r55AuthSec + 3600;
    let shortFetches = 0;
    let shortOauth = 0;
    const shortWaits = [];
    // maxSubrequests = 6 -> claimLimit = 4; 1 cold OAuth2 + 2 initial 401s + 1 forced refresh + 2 retries = 6 -> budget.remaining() === 0 before group 2 (t+30)!
    const { db: shortDb, res: shortRes } = await runCronDispatch({
      nowSec: r55ShortSec,
      resetTokenCache: true,
      maxSubrequests: 6,
      rows: [
        makeBaghdadRow({ station_id: "subh", tag: "r55-short-g1-a", fire_at_utc: r55ShortSec + 5 }),
        makeBaghdadRow({ station_id: "dhuhr", tag: "r55-short-g1-b", fire_at_utc: r55ShortSec + 5 }),
        makeBaghdadRow({ station_id: "asr", tag: "r55-short-g2-a", fire_at_utc: r55ShortSec + 30 }),
        makeBaghdadRow({ station_id: "maghrib", tag: "r55-short-g2-b", fire_at_utc: r55ShortSec + 30 })
      ],
      nowFn: () => (r55ShortSec + 5) * 1000,
      sleepFn: async ms => { shortWaits.push(ms); },
      onRequest: () => { shortFetches++; },
      onOAuth: () => jsonResponse({ access_token: `ya29.short-${++shortOauth}`, expires_in: 3600 }),
      onSend: (_p, _u, opts) => opts.headers.authorization === "Bearer ya29.short-1"
        ? new Response("Unauthorized", { status: 401 })
        : jsonResponse({ name: "ok" })
    });
    const shortStatuses = new Map(getSchedules(shortDb).map(r => [r.tag, r.status]));
    assert(shortFetches === 6 && shortWaits.length === 0 && shortRes.sent === 2 && shortRes.retried === 2 && shortRes.failed === 0 && shortStatuses.get("r55-short-g2-a") === "pending" && shortStatuses.get("r55-short-g2-b") === "pending", `Budget exhaustion must short-circuit remaining groups to pending without sleepFn waits (fetches=${shortFetches}, waits=${JSON.stringify(shortWaits)}, res=${JSON.stringify(shortRes)})`);

  }

  // 18b-1. Resumable 2-pass bucket migration (25 adds + 25 removes + cold OAuth2 = 51 > 45) via client syncWebPushSubscription -> real Worker
  {
    const allCatsPrefs = normalizeAlertPrefs({ enabled: true, fajr: true, shuruq: true, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, iftar: true, nightPrayer: true, nawafil: true, extraStations: true, hijriOccasions: true, preAlertMinutes: 10 });
    const oldBucketId = baghdadBucketId;
    const oldTopics = resolveSubscribedTopics(oldBucketId, allCatsPrefs, { excusedMuted: false, fastRecommended: true }).topics;
    assert(oldTopics.length === 25, `All categories + preAlertMinutes=10 + fastRecommended must yield 25 topics (got ${oldTopics.length})`);
    const { db: migR55Db, env: migEnv } = await createWorkerD1Fixture({ useRawServiceAccount: true, buckets: [{ bucket_id: oldBucketId, subscriber_count: 1 }], subscribers: [[oldBucketId, "fcm-tok-mig-r55"]], schedules: [{ bucket_id: oldBucketId, tag: "r55-old-pending", fire_at_utc: Math.floor(Date.now() / 1000) + 3600 }] });
    const oldProof = await signBucketProof(serviceAccountObj.private_key, oldBucketId, "fcm-tok-mig-r55");

    const addedAll = [];
    const removedAll = [];
    const subscribeStatuses = [];
    let maxFetchesInAnyPass = 0;

    const mockReg = createMockPushReg({ endpoint: "https://fcm.googleapis.com/fcm/send/mig-r55-ep", vapidPublicKey: TEST_VAPID_KEY });

    await withPushWorshipEnv({ reg: mockReg, fetch: async () => jsonResponse({}) }, async () => {
      resetFcmTokenCache();
      applyCityState({ lat: 31.9996, lng: 44.3148 }, "النجف", "العراق", "Asia/Baghdad", {
        withCityTimeZone: true, calcSettings: { ...PrayerTiming.DEFAULT_CALC_SETTINGS }, alertPrefs: allCatsPrefs
      });
      state.timerFilters = { fastRecommended: true };
      state.excusedPauseActive = false;
      state.worshipHistory = {};
      seedStoredPushState({ fcmToken: "fcm-tok-mig-r55", bucketId: oldBucketId, bucketProof: oldProof, topics: oldTopics, sig: buildPushSyncSignatureFromInputs({ coords: BAGHDAD_COORDS, timezone: "Asia/Baghdad", calcSettings: state.calcSettings, prefs: allCatsPrefs, hijriOffset: 0, excusedMuted: false, fastRecommended: true }), endpoint: "https://fcm.googleapis.com/fcm/send/mig-r55-ep", vapidPublicKey: TEST_VAPID_KEY });

      const workerFetch = createWorkerPushBridge(migEnv, {
        fcmFetch: {
          accessToken: "ya29.mig-r55",
          onBatchAdd: bodyObj => { addedAll.push(bodyObj.to); },
          onBatchRemove: bodyObj => { removedAll.push(bodyObj.to); }
        },
        onSubscribeResponse: (resp, j, passFetches) => {
          if (passFetches > maxFetchesInAnyPass) maxFetchesInAnyPass = passFetches;
          subscribeStatuses.push({ status: resp.status, syncComplete: j.syncComplete });
          if (j.syncComplete === false) {
            assert(migR55Db.buckets.get(oldBucketId)?.subscriber_count === 1 && migR55Db.buckets.size === 1, "Incomplete Pass 1 must defer D1 bucket upsert & old bucket decrement");
          }
        }
      });

      const migRes = await syncWebPushSubscription({ force: false, fetchImpl: workerFetch });
      const oldBucketAfter = migR55Db.buckets.get(oldBucketId);
      const oldPendingAfter = getSchedules(migR55Db).filter(r => r.bucket_id === oldBucketId && r.status === "pending");
      const newBucketAfter = migR55Db.buckets.get(migRes.bucketId);
      assert(migRes.ok === true && subscribeStatuses.length === 2 && subscribeStatuses[0].status === 200 && subscribeStatuses[0].syncComplete === false && subscribeStatuses[1].status === 200 && subscribeStatuses[1].syncComplete === true && maxFetchesInAnyPass <= MAX_SUBREQUESTS_PER_INVOCATION && addedAll.length === 25 && removedAll.length === 25 && oldBucketAfter?.subscriber_count === 0 && oldPendingAfter.length === 0 && newBucketAfter?.subscriber_count === 1, `2-pass bucket migration must complete with 0 502s, <=45 fetches/pass, old bucket decremented & cleaned, new bucket seeded (res=${JSON.stringify(migRes)}, passes=${JSON.stringify(subscribeStatuses)}, maxFetches=${maxFetchesInAnyPass}, adds=${addedAll.length}, removes=${removedAll.length})`);

      // 18b-2. Warm forceTopicSync queries live IID topics before diffing -> single-pass completion with Wave 1 D1 overlap & cross-bucket cleanup
      const forceAddedAll = [];
      const forceRemovedAll = [];
      const forcePasses = [];
      const activeNajafTopics = [...(migRes.topics || [])];
      const missingActiveTopic = activeNajafTopics[activeNajafTopics.length - 1];
      const staleSameBucket = `amli_${migRes.bucketId}_subh_pre15`;
      const staleCrossBucket = "amli_00000000000000aa_subh";
      const nonAmliTopic = "external_unrelated_topic";
      const liveTopicsObj = {
        [staleSameBucket]: { addDate: "2026-11-01" },
        [staleCrossBucket]: { addDate: "2026-10-01" },
        [nonAmliTopic]: { addDate: "2026-10-01" }
      };
      for (const t of activeNajafTopics) {
        if (t !== missingActiveTopic) liveTopicsObj[t] = { addDate: "2026-12-01" };
      }
      const d1DirectBeforeForce = migR55Db.stats.directCalls;
      let wave1D1StartedDuringIidInfo = false;
      const forceWorkerFetch = createWorkerPushBridge(migEnv, {
        fcmFetch: {
          accessToken: "ya29.force-r55",
          onIidInfo: () => {
            wave1D1StartedDuringIidInfo = migR55Db.stats.directCalls > d1DirectBeforeForce;
            return jsonResponse({ rel: { topics: liveTopicsObj } });
          },
          onBatchAdd: b => { forceAddedAll.push(b.to); },
          onBatchRemove: b => { forceRemovedAll.push(b.to); }
        },
        onSubscribeResponse: (resp, j, passFetches) => {
          forcePasses.push({ status: resp.status, syncComplete: j.syncComplete, fetches: passFetches });
        }
      });
      const forceRes = await syncWebPushSubscription({ force: true, fetchImpl: forceWorkerFetch });
      assert(forceRes.ok === true && forcePasses.length === 1 && forcePasses[0].status === 200 && forcePasses[0].syncComplete === true && forcePasses[0].fetches <= 5 && wave1D1StartedDuringIidInfo === true && forceAddedAll.length === 1 && forceAddedAll[0] === `/topics/${missingActiveTopic}` && forceRemovedAll.length === 2 && forceRemovedAll.includes(`/topics/${staleSameBucket}`) && forceRemovedAll.includes(`/topics/${staleCrossBucket}`) && !forceRemovedAll.includes(`/topics/${nonAmliTopic}`), `Warm forceTopicSync via IID info must complete in 1 pass with Wave 1 D1 overlap and exact delta (passes=${JSON.stringify(forcePasses)}, wave1D1=${wave1D1StartedDuringIidInfo}, adds=${JSON.stringify(forceAddedAll)}, removes=${JSON.stringify(forceRemovedAll)})`);

      // 18b-2b. IID info regression matrix: unit parsing, HTTP 401 refresh, HTTP 404 re-registration & 410, and HTTP 500 / missing rel fallback
      {
        // Unit checks for fetchFcmTokenTopics
        const parsedSet = await fetchFcmTokenTopics("tok-unit", "ya29.u", async (u, opts) => {
          assert(u === "https://iid.googleapis.com/iid/info/tok-unit?details=true" && opts.headers.authorization === "Bearer ya29.u" && opts.headers.access_token_auth === "true", `Unexpected IID info request: ${u}`);
          return jsonResponse({ rel: { topics: { amli_abc_subh: { addDate: "2026-12-01" }, "invalid topic!": {} } } });
        });
        assert(parsedSet instanceof Set && parsedSet.size === 1 && parsedSet.has("amli_abc_subh"), "fetchFcmTokenTopics must return validated Set of topics");
        for (const [tok, body, msg] of [
          ["tok-empty", { rel: {} }, "rel.topics is absent so warm sync falls back to stale-topic sweep"],
          ["tok-null", { rel: { topics: null } }, "rel.topics is null"],
          ["tok-arr", { rel: { topics: [] } }, "rel.topics is an array"],
          ["tok-prim", { rel: { topics: "bad" } }, "rel.topics is a primitive"],
          ["tok-norel", { applicationVersion: "1" }, "rel is omitted"]
        ]) {
          assert((await fetchFcmTokenTopics(tok, "ya29.u", async () => jsonResponse(body))) === null, `fetchFcmTokenTopics must return null when ${msg}`);
        }
        const emptyObjTopics = await fetchFcmTokenTopics("tok-empty-obj", "ya29.u", async () => jsonResponse({ rel: { topics: {} } }));
        assert(emptyObjTopics instanceof Set && emptyObjTopics.size === 0, "fetchFcmTokenTopics must return empty Set when rel.topics is an explicit empty object {}");
        let err404 = null;
        try {
          await fetchFcmTokenTopics("tok-404", "ya29.u", async () => new Response("Not Found", { status: 404 }));
        } catch (e) { err404 = e; }
        assert(err404 && err404.status === 404 && err404.isInvalidToken === true, "fetchFcmTokenTopics must mark HTTP 404 as isInvalidToken");

        const postIidSub = async (fetchOpts, payload, { resetCache = true } = {}) => {
          if (resetCache) resetFcmTokenCache();
          const mockFetch = createMockFcmFetch({ strictThis: false, ...fetchOpts });
          const res = await withMockFetch(mockFetch, () => postSubscribe({
            coords: { lat: 31.9996, lng: 44.3148 },
            timezone: "Asia/Baghdad",
            previousTopics: [],
            forceTopicSync: true,
            ...payload
          }, migEnv));
          return { res, json: await res.json(), mockFetch };
        };

        // (i) HTTP 401 on iid/info triggers single-shot OAuth2 refresh and completes in 1 pass
        const { res: info401Res, json: info401Json, mockFetch: info401Fetch } = await postIidSub(
          { oauthTokenPrefix: "ya29.info401", failFirstBearerAuth: true, onIidInfo: () => jsonResponse({ rel: { topics: { [`amli_${migRes.bucketId}_subh`]: {} } } }) },
          { fcmToken: "fcm-tok-info-401", alertPrefs: { enabled: true, fajr: true, dhuhr: true } }
        );
        assert(info401Res.status === 200 && info401Json.ok === true && info401Json.syncComplete === true && info401Fetch.getOAuthCalls() === 2, `HTTP 401 on iid/info must trigger single-shot OAuth2 refresh and succeed (status=${info401Res.status}, oauth=${info401Fetch.getOAuthCalls()})`);

        // (ii) HTTP 404 on iid/info triggers re-registration when subscription is provided, or HTTP 410 without subscription
        const { res: info404NoSubRes, json: info404NoSubJson } = await postIidSub(
          { accessToken: "ya29.info404", onIidInfo: () => new Response("Not Found", { status: 404 }) },
          { fcmToken: "fcm-tok-info-404-nosub", alertPrefs: { enabled: true, fajr: true } }
        );
        assert(info404NoSubRes.status === 410 && info404NoSubJson.ok === false && info404NoSubJson.tokenInvalid === true, `HTTP 404 on iid/info without subscription must return 410 tokenInvalid:true (status=${info404NoSubRes.status}, body=${JSON.stringify(info404NoSubJson)})`);

        let reRegTriggered = 0;
        const { res: info404SubRes, json: info404SubJson } = await postIidSub(
          {
            accessToken: "ya29.info404",
            fcmToken: "fcm-tok-info-404-reborn",
            onFis: () => { reRegTriggered++; return jsonResponse({ authToken: { token: "fis-404" } }); },
            onIidInfo: () => new Response("Not Found", { status: 404 })
          },
          {
            fcmToken: "fcm-tok-info-404-dead",
            subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/reborn-404", keys: { p256dh: "p256", auth: "auth" } },
            alertPrefs: { enabled: true, fajr: true }
          },
          { resetCache: false }
        );
        assert(info404SubRes.status === 200 && info404SubJson.ok === true && reRegTriggered === 1 && info404SubJson.fcmToken === "fcm-tok-info-404-reborn", `HTTP 404 on iid/info with subscription must auto-re-register new fcmToken (status=${info404SubRes.status}, reReg=${reRegTriggered}, tok=${info404SubJson.fcmToken})`);

        // (iii) HTTP 500 on iid/info falls back to resolveStaleDisabledTopics and 2-pass continuation
        const fbRemovedAll = [];
        const fbPasses = [];
        const fbWorkerFetch = createWorkerPushBridge(migEnv, {
          fcmFetch: {
            accessToken: "ya29.force-fb500",
            onIidInfo: () => new Response("Internal Server Error", { status: 500 }),
            onBatchRemove: b => { fbRemovedAll.push(b.to); }
          },
          onSubscribeResponse: (resp, j, passFetches) => {
            fbPasses.push({ status: resp.status, syncComplete: j.syncComplete, fetches: passFetches });
          }
        });
        const fbRes = await syncWebPushSubscription({ force: true, fetchImpl: fbWorkerFetch });
        const expectedFbStale = resolveStaleDisabledTopics(migRes.bucketId, new Set(fbRes.topics || []));
        const missingFbStale = expectedFbStale.filter(t => !fbRemovedAll.includes(`/topics/${t}`));
        assert(fbRes.ok === true && fbPasses.length === 2 && fbPasses[0].syncComplete === false && fbPasses[1].syncComplete === true && fbPasses.every(p => p.status === 200 && p.fetches <= MAX_SUBREQUESTS_PER_INVOCATION) && missingFbStale.length === 0, `HTTP 500 on iid/info must fall back to resolveStaleDisabledTopics + 2-pass continuation (passes=${JSON.stringify(fbPasses)}, missing=${JSON.stringify(missingFbStale)})`);

        // 18b-3. HTTP 401 from FCM IID triggers single forceRefresh OAuth2 call and succeeds on subscribe & unsubscribe
        const { res: sub401Res, json: sub401Json, mockFetch: sub401Fetch } = await postIidSub(
          { oauthTokenPrefix: "ya29.iid401", failFirstBearerAuth: true },
          { coords: BAGHDAD_COORDS, timezone: undefined, forceTopicSync: false, fcmToken: "fcm-tok-401-sub", alertPrefs: { enabled: true, fajr: true, dhuhr: true } }
        );
        assert(sub401Res.status === 200 && sub401Json.ok === true && sub401Fetch.getOAuthCalls() === 2, `HTTP 401 from FCM IID on /api/push/subscribe must refresh OAuth2 token once and succeed (status=${sub401Res.status}, oauth=${sub401Fetch.getOAuthCalls()})`);
      }

      // 18b-4. Unverified / forged /api/push/unsubscribe leaves D1 subscriber_count & pending schedules untouched;
      //        verified /api/push/unsubscribe atomically decrements & deletes empty-bucket pending schedules, with 401 recovery
      const unsubFix = await createWorkerD1Fixture({ useRawServiceAccount: true, buckets: [{ bucket_id: oldBucketId, subscriber_count: 1 }], subscribers: [[oldBucketId, "fcm-tok-unsub-r55"]], schedules: [{ bucket_id: oldBucketId, tag: "r55-unsub-pending", fire_at_utc: Math.floor(Date.now() / 1000) + 7200 }] });
      const { db: unsubCheckDb } = unsubFix;
      const validUnsubProof = await signBucketProof(serviceAccountObj.private_key, oldBucketId, "fcm-tok-unsub-r55");

      // Missing proof & forged proof
      const noProofRes = await unsubFix.withFcmFetch({ strictThis: false }, () =>
        unsubFix.postUnsubscribe({ fcmToken: "fcm-tok-unsub-r55", topics: [`amli_${oldBucketId}_subh`], bucketId: oldBucketId })
      );
      const badProofRes = await unsubFix.withFcmFetch({ strictThis: false }, () =>
        unsubFix.postUnsubscribe({ fcmToken: "fcm-tok-unsub-r55", topics: [`amli_${oldBucketId}_subh`], bucketId: oldBucketId, bucketProof: "forged-invalid-proof" })
      );
      assert(noProofRes.status === 200 && badProofRes.status === 200 && unsubCheckDb.buckets.get(oldBucketId)?.subscriber_count === 1 && unsubFix.getPendingCount(oldBucketId) === 1, "Unverified or forged /api/push/unsubscribe must leave subscriber_count and pending schedules unchanged");

      // Valid proof + simulated 401 OAuth2 recovery
      resetFcmTokenCache();
      const unsubBatchesBefore = unsubCheckDb.stats.batchCalls;
      const unsub401Fetch = createMockFcmFetch({ strictThis: false, oauthTokenPrefix: "ya29.unsub401", failFirstBearerAuth: true });
      const okUnsubRes = await unsubFix.withFcmFetch(unsub401Fetch, () =>
        unsubFix.postUnsubscribe({ fcmToken: "fcm-tok-unsub-r55", topics: [`amli_${oldBucketId}_subh`, `amli_${oldBucketId}_dhuhr`], bucketId: oldBucketId, bucketProof: validUnsubProof })
      );
      assert(okUnsubRes.status === 200 && unsub401Fetch.getOAuthCalls() === 2 && unsubCheckDb.buckets.get(oldBucketId)?.subscriber_count === 0 && unsubFix.getPendingCount(oldBucketId) === 0 && unsubCheckDb.stats.batchCalls - unsubBatchesBefore === 1, `Verified /api/push/unsubscribe must recover 401, decrement subscriber_count to 0, and atomically delete empty-bucket pending schedules in 1 batch (oauth=${unsub401Fetch.getOAuthCalls()}, count=${unsubCheckDb.buckets.get(oldBucketId)?.subscriber_count})`);

      // 18b-4a. Concurrent IID + D1 execution on /api/push/unsubscribe (D1 release starts while IID batchRemove is still in-flight; IID error stays 200; D1 error returns 500)
      {
        const concFix = await createWorkerD1Fixture({
          useRawServiceAccount: true,
          buckets: [{ bucket_id: oldBucketId, subscriber_count: 1 }],
          subscribers: [[oldBucketId, "fcm-tok-unsub-conc"]],
          schedules: [{ bucket_id: oldBucketId, tag: "r83-unsub-conc", fire_at_utc: Math.floor(Date.now() / 1000) + 7200 }]
        });
        const concProof = await signBucketProof(serviceAccountObj.private_key, oldBucketId, "fcm-tok-unsub-conc");
        const iidGate = createDeferred();
        let iidInFlight = 0;
        let maxIidInFlight = 0;
        let d1StartedWhileIidInFlight = false;
        const origBatch = concFix.db.batch.bind(concFix.db);
        concFix.db.batch = async stmts => {
          if (iidInFlight > 0) {
            d1StartedWhileIidInFlight = true;
            iidGate.resolve();
          }
          return origBatch(stmts);
        };
        const concUnsubFetch = createMockFcmFetch({
          strictThis: false,
          accessToken: "ya29.unsub-conc",
          onBatchRemove: () => {
            iidInFlight++;
            if (iidInFlight > maxIidInFlight) maxIidInFlight = iidInFlight;
            return iidGate.promise.then(() => {
              iidInFlight--;
              return jsonResponse({ results: [{}] });
            });
          }
        });
        // Warm OAuth2 cache so IID batchRemove starts immediately in Wave 1 alongside D1
        resetFcmTokenCache();
        await getFcmAccessToken(parseServiceAccount(serviceAccountJson), { fetchImpl: concUnsubFetch });
        const concRes = await concFix.withFcmFetch(concUnsubFetch, () =>
          concFix.postUnsubscribe({
            fcmToken: "fcm-tok-unsub-conc",
            topics: [`amli_${oldBucketId}_subh`, `amli_${oldBucketId}_dhuhr`, `amli_${oldBucketId}_asr`],
            bucketId: oldBucketId,
            bucketProof: concProof
          })
        );
        assert(
          concRes.status === 200 &&
          d1StartedWhileIidInFlight === true &&
          maxIidInFlight === 3 &&
          concFix.db.buckets.get(oldBucketId)?.subscriber_count === 0,
          `/api/push/unsubscribe must run single-wave IID removal concurrently with D1 bucket release (status=${concRes.status}, overlap=${d1StartedWhileIidInFlight}, maxIid=${maxIidInFlight}, count=${concFix.db.buckets.get(oldBucketId)?.subscriber_count})`
        );

        // D1 persistence error still returns HTTP 500 even when IID succeeds
        concFix.db.batch = async () => { throw new Error("Simulated D1 failure"); };
        const d1ErrRes = await withPatched(console, { error: () => {} }, () =>
          concFix.withFcmFetch({ strictThis: false }, () =>
            concFix.postUnsubscribe({
              fcmToken: "fcm-tok-unsub-conc",
              topics: [`amli_${oldBucketId}_subh`],
              bucketId: oldBucketId,
              bucketProof: concProof
            })
          )
        );
        assert(d1ErrRes.status === 500, `/api/push/unsubscribe must still return HTTP 500 when D1 persistence fails (got ${d1ErrRes.status})`);
      }

      // 18b-4b. Replay resistance: 5x /api/push/unsubscribe replays and 3x previousBucketProof replays cannot drain shared buckets;
      //         zero raw fcmToken stored in D1; 60-day stale membership pruning keeps subscriber_count accurate
      {
        const replayNow = new Date("2026-12-25T12:00:00Z");
        const replayNowSec = Math.floor(replayNow.getTime() / 1000);
        const sharedBid = oldBucketId;
        const replayFix = await createWorkerD1Fixture({
          useRawServiceAccount: true,
          buckets: [{
            bucket_id: sharedBid,
            subscriber_count: 5,
            schedule_through_utc: "2027-01-20",
            created_at_utc: replayNowSec - 86400,
            updated_at_utc: replayNowSec - 86400,
            last_active_utc: replayNowSec
          }],
          subscribers: Array.from({ length: 5 }, (_, i) => [sharedBid, `fcm-shared-user-${i + 1}`, replayNowSec]),
          schedules: Array.from({ length: 10 }, (_, i) => ({ bucket_id: sharedBid, tag: `replay-shared-${i}`, fire_at_utc: replayNowSec + 3600 + i * 60 }))
        });
        const { db: replayDb } = replayFix;

        // 5 replays of verified /api/push/unsubscribe from user 1 must decrement 5 -> 4 once and preserve all 10 pending schedules
        const attackerToken = "fcm-shared-user-1";
        const attackerProof = await signBucketProof(serviceAccountObj.private_key, sharedBid, attackerToken);
        await replayFix.withFcmFetch({ strictThis: false }, async () => {
          for (let attempt = 0; attempt < 5; attempt++) {
            const r = await replayFix.postUnsubscribe({ fcmToken: attackerToken, topics: [], bucketId: sharedBid, bucketProof: attackerProof });
            assert(r.status === 200, `Replay unsubscribe #${attempt + 1} must return 200`);
          }
        });
        assert(replayDb.buckets.get(sharedBid)?.subscriber_count === 4 && replayFix.getPendingCount(sharedBid) === 10 && replayDb.bucketSubscribers.filter(r => r.bucket_id === sharedBid).length === 4, `5x unsubscribe replays must decrement shared bucket only once (5->4) and preserve all pending schedules (count=${replayDb.buckets.get(sharedBid)?.subscriber_count}, members=${replayDb.bucketSubscribers.filter(r => r.bucket_id === sharedBid).length})`);

        // 3 replays of verified previousBucketProof on /api/push/subscribe from user 2 must decrement 4 -> 3 once
        const switcherToken = "fcm-shared-user-2";
        const switcherProof = await signBucketProof(serviceAccountObj.private_key, sharedBid, switcherToken);
        await replayFix.withFcmFetch(
          { accessToken: "ya29.replay-switch", fisToken: "fis-rs", fcmToken: switcherToken },
          async () => {
            resetFcmTokenCache();
            for (let attempt = 0; attempt < 3; attempt++) {
              const r = await replayFix.postSubscribe({
                fcmToken: switcherToken,
                previousBucketId: sharedBid,
                previousBucketProof: switcherProof,
                previousTopics: [],
                coords: { lat: 32.0, lng: 44.3 },
                timezone: "Asia/Baghdad",
                calcSettings: { method: "Jafari" },
                alertPrefs: { enabled: true, fajr: true }
              }, { now: replayNow });
              assert(r.status === 200, `Replay subscribe previousBucketProof #${attempt + 1} must return 200`);
            }
          }
        );
        const allMemberHashes = replayDb.bucketSubscribers.map(r => r.subscriber_hash);
        assert(replayDb.buckets.get(sharedBid)?.subscriber_count === 3 && replayFix.getPendingCount(sharedBid) === 10 && allMemberHashes.every(h => !h.includes("fcm-shared-user")), `3x previousBucketProof replays must decrement shared bucket only once (4->3), preserve schedules, and store only HMAC hashes (count=${replayDb.buckets.get(sharedBid)?.subscriber_count})`);

        // 60-day stale membership pruning in replenishAndCleanupSchedules decrements subscriber_count accurately
        const staleHash = await hashSubscriberToken(serviceAccountObj.private_key, "fcm-shared-user-3");
        replayDb.db.prepare("UPDATE push_bucket_subscribers SET updated_at_utc = ? WHERE bucket_id = ? AND subscriber_hash = ?")
          .run(replayNowSec - STALE_BUCKET_RETENTION_SEC - 3600, sharedBid, staleHash);
        await replenishAndCleanupSchedules({ DB: replayDb }, { now: replayNow });
        assert(replayDb.buckets.get(sharedBid)?.subscriber_count === 2 && replayDb.bucketSubscribers.filter(r => r.bucket_id === sharedBid).length === 2, `Daily replenish must prune >60-day stale membership rows and keep subscriber_count accurate (count=${replayDb.buckets.get(sharedBid)?.subscriber_count}, members=${replayDb.bucketSubscribers.filter(r => r.bucket_id === sharedBid).length})`);
        replayDb.close();
      }

      // 18b-5. Client partial-502 preserves stored.bucketId & stored.bucketProof; unsubscribeWebPush sends bucketProof
      seedStoredPushState({ fcmToken: "tok-keep-proof", bucketId: oldBucketId, bucketProof: oldProof, topics: [`amli_${oldBucketId}_subh`], sig: "stale-sig", endpoint: "https://fcm.googleapis.com/fcm/send/mig-r55-ep", vapidPublicKey: TEST_VAPID_KEY });
      const partial502Res = await syncWebPushSubscription({
        force: false,
        fetchImpl: createPushApiFetch({
          onSubscribe: () => jsonResponse({
            ok: false,
            fcmToken: "tok-keep-proof",
            bucketId: "different-new-bucket",
            appliedTopics: [`amli_${oldBucketId}_subh`, "amli_different-new-bucket_subh"],
            error: "Partial failure"
          }, 502)
        })
      });
      const storedAfterPartial502 = getStoredWebPushState();
      assert(partial502Res.ok === false && storedAfterPartial502?.bucketId === oldBucketId && storedAfterPartial502?.bucketProof === oldProof && storedAfterPartial502?.topics?.length === 2, `Client HTTP 502 with appliedTopics must preserve stored.bucketId & stored.bucketProof (stored=${JSON.stringify(storedAfterPartial502)})`);

      let capturedUnsubBody = null;
      await unsubscribeWebPush({
        fetchImpl: async (url, init) => {
          if (String(url) === "/api/push/unsubscribe") capturedUnsubBody = JSON.parse(init.body);
          return jsonResponse({ ok: true });
        }
      });
      assert(capturedUnsubBody?.bucketProof === oldProof && capturedUnsubBody?.bucketId === oldBucketId, `unsubscribeWebPush must transmit bucketProof in /api/push/unsubscribe (got ${JSON.stringify(capturedUnsubBody)})`);

      // 18c. Web Push excusedMuted scoped strictly to continuous pause (single-day excused stays excusedMuted:false)
      resetPushClientSessionCache();
      applyCityState(BAGHDAD_COORDS, "بغداد", "العراق", BAGHDAD_TZ, {
        withCityTimeZone: true, calcSettings: { ...PrayerTiming.DEFAULT_CALC_SETTINGS },
        alertPrefs: normalizeAlertPrefs({ enabled: true, fajr: true, dhuhr: true, maghrib: true, preAlertMinutes: 0 })
      });
      state.excusedPauseActive = false;
      const todayIsoKey = coreHooks.getIslamicDayKey(new Date());
      state.worshipHistory = { [todayIsoKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };

      const defaultSigSingleDay = buildPushSyncSignatureFromInputs({ coords: state.coords, timezone: BAGHDAD_TZ, calcSettings: state.calcSettings, prefs: state.alertPrefs });
      assert(defaultSigSingleDay.includes("|ex0|"), `Single-day excused mode must produce ex0 in buildPushSyncSignatureFromInputs when continuous pause is off (got ${defaultSigSingleDay})`);

      // Legacy cached ex1 signature with pause off must auto-resync with excusedMuted: false
      const legacyEx1Sig = defaultSigSingleDay.replace("|ex0|", "|ex1|");
      seedStoredPushState({ fcmToken: "tok-ex-recover", bucketId: baghdadBucketId, bucketProof: "proof-ex-recover", topics: [], sig: legacyEx1Sig, endpoint: "https://fcm.googleapis.com/fcm/send/mig-r55-ep", vapidPublicKey: TEST_VAPID_KEY });
      const exPayloads = [];
      const exFetch = createPushApiFetch({
        onSubscribe: body => {
          exPayloads.push(body);
          return jsonResponse({
            ok: true,
            fcmToken: "tok-ex-recover",
            bucketId: baghdadBucketId,
            bucketProof: "proof-ex-recover",
            topics: [`amli_${baghdadBucketId}_subh`, `amli_${baghdadBucketId}_dhuhr`, `amli_${baghdadBucketId}_maghrib`]
          });
        }
      });
      const exRecoverRes = await syncWebPushSubscription({ force: false, fetchImpl: exFetch });
      assert(exRecoverRes.ok === true && exPayloads.length === 1 && exPayloads[0].excusedMuted === false, `Legacy ex1 signature with single-day excused & pause off must resync with excusedMuted:false (payloads=${JSON.stringify(exPayloads)})`);

      // Continuous pause ON sends excusedMuted: true, OFF sends excusedMuted: false
      state.excusedPauseActive = true;
      await syncWebPushSubscription({ force: false, fetchImpl: exFetch });
      state.excusedPauseActive = false;
      await syncWebPushSubscription({ force: false, fetchImpl: exFetch });
      assert(exPayloads.length === 3 && exPayloads[1].excusedMuted === true && exPayloads[2].excusedMuted === false, `Continuous excused pause toggle must send excusedMuted:true then excusedMuted:false (got ${JSON.stringify(exPayloads.map(p => p.excusedMuted))})`);
      state.worshipHistory = {};

      // 18d. fastingType propagation onto pre-alert stations, SW schedules, and topic routing
      const fNow = new Date("2026-12-25T02:00:00Z");
      const fStations = [
        { id: "imsak", name: "الإمساك", time: new Date("2026-12-25T03:30:00Z"), fastingType: "recommended" },
        { id: "iftar", name: "الإفطار", time: new Date("2026-12-25T14:00:00Z"), fastingType: "recommended" },
        { id: "subh", name: "صلاة الصبح", time: new Date("2026-12-25T03:45:00Z") }
      ];
      state.timerFilters = { fastRecommended: true };
      state.alertPrefs = normalizeAlertPrefs({ enabled: true, fajr: true, imsak: true, iftar: true, preAlertMinutes: 10 });
      const recCollected = collectAlertStationsFromList(fStations, null, state.alertPrefs, { excusedMuted: false });
      const recImsakPre = recCollected.find(s => s.id === "imsak-pre-10");
      const recIftarPre = recCollected.find(s => s.id === "iftar-pre-10");
      const subhPre = recCollected.find(s => s.id === "subh-pre-10");
      assert(recImsakPre?.fastingType === "recommended" && recIftarPre?.fastingType === "recommended" && !("fastingType" in subhPre), `collectAlertStationsFromList must copy fastingType onto fasting pre-alerts and omit it on non-fasting pre-alerts (imsak=${JSON.stringify(recImsakPre)}, subh=${JSON.stringify(subhPre)})`);

      const recSwPayload = buildSwSchedulePayload(fNow, fStations, recCollected);
      const recImsakSw = recSwPayload.stations.find(s => s.id === "imsak-pre-10");
      const subhPreSw = recSwPayload.stations.find(s => s.id === "subh-pre-10");
      assert(recImsakSw?.fastingType === "recommended" && recImsakSw?.alertKind === "prayer" && !("fastingType" in subhPreSw), `SW schedule payload must preserve fastingType and alertKind:'prayer' on fasting pre-alerts and omit fastingType on non-fasting pre-alerts (imsakSw=${JSON.stringify(recImsakSw)}, subhSw=${JSON.stringify(subhPreSw)})`);

      // Obligatory Imsak pre-alert keeps fastingType:'obligatory'
      const obligStations = [
        { id: "imsak", name: "الإمساك", time: new Date("2026-12-25T03:30:00Z"), fastingType: "obligatory" },
        { id: "subh", name: "صلاة الصبح", time: new Date("2026-12-25T03:30:00Z") }
      ];
      const obligCollected = collectAlertStationsFromList(obligStations, null, state.alertPrefs, { excusedMuted: false });
      const obligImsakPre = obligCollected.find(s => s.id === "imsak-pre-10");
      const obligSwPayload = buildSwSchedulePayload(fNow, obligStations, obligCollected);
      const obligImsakSw = obligSwPayload.stations.find(s => s.id === "imsak-pre-10");
      assert(obligImsakPre?.fastingType === "obligatory" && obligImsakSw?.fastingType === "obligatory" && obligImsakSw?.alertKind === "prayer", `Obligatory Imsak pre-alert must preserve fastingType:'obligatory' and alertKind:'prayer' (st=${JSON.stringify(obligImsakPre)}, sw=${JSON.stringify(obligImsakSw)})`);

      // 18e. Canonical disabled schedule schema, serialized SW mute state, and offline-unsubscribe push muting
      {
        const disabledPrefs = normalizeAlertPrefs({ enabled: false, fajr: true, dhuhr: true, maghrib: true, asr: true, preAlertMinutes: 10 });
        const canonicalFromHelper = buildSwAlertScheduleBase(disabledPrefs, { dayKey: "2026-12-25", timezone: "Asia/Baghdad", updatedAt: fNow.getTime() });
        state.alertPrefs = disabledPrefs;
        const disabledFromAlertSync = buildSwSchedulePayload(fNow, fStations, []);
        const swPostedDisabled = [];
        await withAlertClientEnv(
          {
            storage: false,
            notification: { permission: "granted" },
            navigator: { serviceWorker: createMockServiceWorker({ reg: { active: { postMessage(m) { swPostedDisabled.push(m); } } } }) },
            state: []
          },
          async () => {
            const fastSchedule = triggerBackgroundAlertSync({ now: fNow, force: true, skipWebPush: true });
            await flushMicrotasks();
            assert(fastSchedule?.enabled === false && fastSchedule?.alertPrefs?.enabled === false && JSON.stringify(fastSchedule.alertPrefs) === JSON.stringify(disabledFromAlertSync.alertPrefs) && JSON.stringify(fastSchedule.alertPrefs) === JSON.stringify(canonicalFromHelper.alertPrefs) && swPostedDisabled.some(m => m?.type === "SYNC_PRAYER_SCHEDULE" && m.schedule?.enabled === false && m.schedule?.alertPrefs?.enabled === false), `Disabled triggerBackgroundAlertSync must post canonical enabled:false + alertPrefs matching buildSwSchedulePayload (fast=${JSON.stringify(fastSchedule)}, posted=${JSON.stringify(swPostedDisabled)})`);
          }
        );

        // SW mute state: handleNotifDisableClick + CLEAR_PUSH_CONTEXT (in-flight & offline-unsubscribe) + checkScheduledAlertsInSw + re-enable
        const muteSw = createSwPushScenario({ clientIds: [{ id: "c-mute", focused: true, visibilityState: "visible" }] });
        const muteClientMsgs = muteSw.clientMsgs.get("c-mute");
        const maghribPush = { ...makePushPayload(), fireAtUtc: String(Math.floor(Date.UTC(2026, 11, 25, 14, 0, 0) / 1000)) };
        // Seed enabled schedule + push context, then disable via handleNotifDisableClick flow (SYNC_PRAYER_SCHEDULE disabled -> CLEAR_PUSH_CONTEXT)
        await muteSw.dispatchMessage({
          type: "SYNC_PUSH_CONTEXT",
          context: { alertPrefs: { enabled: true, maghrib: true }, fastRecommended: true }
        });
        await muteSw.dispatchMessage({
          type: "SYNC_PRAYER_SCHEDULE",
          schedule: buildSwAlertScheduleBase({ enabled: false, maghrib: true }, { dayKey: "2026-12-25", timezone: "Asia/Baghdad", updatedAt: Date.now() })
        });
        await muteSw.dispatchMessage({ type: "CLEAR_PUSH_CONTEXT" });
        const beforeMuteCount = muteSw.shownNotifs.length;
        muteClientMsgs.length = 0;
        await muteSw.dispatchPush(maghribPush);
        const mutedNotif = muteSw.shownNotifs[muteSw.shownNotifs.length - 1];
        assert(muteSw.shownNotifs.length === beforeMuteCount + 1 && mutedNotif?.opts?.tag === "2026-12-25-alerts-disabled-muted" && mutedNotif?.opts?.silent === true && mutedNotif?.opts?.renotify === false && muteClientMsgs.filter(m => m?.type === "PLAY_ADHAN").length === 0, `After disabled schedule sync + CLEAR_PUSH_CONTEXT, handleIncomingPush must mute silently with 0 PLAY_ADHAN (notif=${JSON.stringify(mutedNotif)}, msgs=${JSON.stringify(muteClientMsgs)})`);

        // CLEAR_PUSH_CONTEXT arriving when ALERT_SCHEDULE_KEY is missing or still enabled must write a minimal enabled:false marker
        const earlyClearSw = createSwPushScenario({ clientIds: [{ id: "c-early", focused: true }] });
        const earlyClientMsgs = earlyClearSw.clientMsgs.get("c-early");
        await earlyClearSw.dispatchMessage({ type: "CLEAR_PUSH_CONTEXT" });
        await earlyClearSw.dispatchPush(maghribPush);
        const earlyMuted = earlyClearSw.shownNotifs[earlyClearSw.shownNotifs.length - 1];
        assert(earlyMuted?.opts?.tag === "2026-12-25-alerts-disabled-muted" && earlyMuted?.opts?.silent === true && earlyClientMsgs.filter(m => m?.type === "PLAY_ADHAN").length === 0, `CLEAR_PUSH_CONTEXT with absent ALERT_SCHEDULE_KEY must still mute incoming pushes silently (got ${JSON.stringify(earlyMuted)})`);

        // checkScheduledAlertsInSw must return 0 when schedule.enabled === false even if stations exist
        const disabledWithStation = buildSwAlertScheduleBase({ enabled: false, maghrib: true }, {
          dayKey: "2026-12-25",
          timezone: "Asia/Baghdad",
          updatedAt: Date.UTC(2026, 11, 25, 14, 0, 0),
          stations: [{ id: "maghrib", name: "صلاة المغرب", timeMs: Date.UTC(2026, 11, 25, 14, 0, 0), tag: "2026-12-25-maghrib", alertKind: "adhan" }]
        });
        await earlyClearSw.dispatchMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule: disabledWithStation });
        const beforePeriodicCount = earlyClearSw.shownNotifs.length;
        await earlyClearSw.dispatchEvent("periodicsync", { tag: "prayer-alerts-sync" });
        assert(earlyClearSw.shownNotifs.length === beforePeriodicCount, `checkScheduledAlertsInSw must skip firing when schedule.enabled === false (before=${beforePeriodicCount}, after=${earlyClearSw.shownNotifs.length})`);

        // Re-enabling overwrites ALERT_SCHEDULE_KEY with enabled:true and restores normal alert delivery
        await earlyClearSw.dispatchMessage({
          type: "SYNC_PRAYER_SCHEDULE",
          schedule: buildSwAlertScheduleBase({ enabled: true, maghrib: true }, { dayKey: "2026-12-25", timezone: "Asia/Baghdad", updatedAt: Date.now() })
        });
        await earlyClearSw.dispatchPush(maghribPush);
        const restoredNotif = earlyClearSw.shownNotifs[earlyClearSw.shownNotifs.length - 1];
        assert(restoredNotif?.opts?.tag === "2026-12-25-maghrib" && restoredNotif?.opts?.silent === false && restoredNotif?.opts?.requireInteraction === true, `Re-enabling notifications must restore normal Adhan push delivery (got ${JSON.stringify(restoredNotif)})`);

        // End-to-end handleNotifDisableClick + offline unsubscribeWebPush posts disabled schedule and CLEAR_PUSH_CONTEXT
        const postedDisableMsgs = [];
        await withAlertClientEnv(
          {
            page: "settings",
            timers: true,
            window: { PushManager: function PushManager() {} },
            notification: { permission: "granted" },
            navigator: {
              userAgent: "Mozilla/5.0 (Linux; Android 14)",
              serviceWorker: createMockServiceWorker({
                reg: createMockPushReg({ endpoint: "https://fcm.googleapis.com/fcm/send/offline-ep", postMessage: m => postedDisableMsgs.push(m) })
              })
            },
            fetch: async () => { throw new Error("offline"); }
          },
          async () => {
            applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ);
            state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: true, maghrib: true });
            handleNotifDisableClick({ stopPropagation() {} });
            await unsubscribeWebPush({ fetchImpl: async () => { throw new Error("offline"); } });
            await flushMicrotasks();
            assert(state.alertPrefs.enabled === false && postedDisableMsgs.some(m => m?.type === "SYNC_PRAYER_SCHEDULE" && m.schedule?.enabled === false && m.schedule?.alertPrefs?.enabled === false) && postedDisableMsgs.some(m => m?.type === "CLEAR_PUSH_CONTEXT"), `handleNotifDisableClick + offline unsubscribeWebPush must post canonical disabled schedule and CLEAR_PUSH_CONTEXT (msgs=${JSON.stringify(postedDisableMsgs)})`);
          }
        );
      }

    });
  }

  // 18f. Single-client PLAY_ADHAN election, cross-tab STOP_ADHAN relay, generation cancellation, and default clip caching on enable
  {
    // Single-client election: focused > visible > first open
    for (const [label, winner, clientsSpec] of [
      ["focused client", "t3", [{ id: "t1", focused: false, visibilityState: "hidden" }, { id: "t2", focused: false, visibilityState: "visible" }, { id: "t3", focused: true, visibilityState: "visible" }]],
      ["first visible client when none focused", "t2", [{ id: "t1", focused: false, visibilityState: "hidden" }, { id: "t2", focused: false, visibilityState: "visible" }, { id: "t3", focused: false, visibilityState: "visible" }]],
      ["first open client when all hidden", "t1", [{ id: "t1", focused: false, visibilityState: "hidden" }, { id: "t2", focused: false, visibilityState: "hidden" }]]
    ]) {
      const { sw, clientMsgs } = createSwPushScenario({ clientIds: clientsSpec });
      await sw.dispatchPush(makePushPayload());
      assert(clientsSpec.every(c => clientMsgs.get(c.id).filter(m => m.type === "PLAY_ADHAN").length === (c.id === winner ? 1 : 0)), `Single-client election must prefer ${label} (counts=${JSON.stringify(Object.fromEntries(clientsSpec.map(c => [c.id, clientMsgs.get(c.id).length])))})`);
    }

    // Cross-tab STOP_ADHAN relay excludes sender client
    const relaySw = createSwPushScenario({ clientIds: ["a", "b", "c"] });
    await relaySw.dispatchMessage({ type: "STOP_ADHAN" }, { source: { id: "b" } });
    const relayLog = Object.fromEntries(relaySw.clientMsgs);
    assert(relayLog.a.some(m => m.type === "STOP_ADHAN") && relayLog.b.length === 0 && relayLog.c.some(m => m.type === "STOP_ADHAN"), `SW STOP_ADHAN relay must notify all other clients and exclude sender (got ${JSON.stringify(relayLog)})`);

    // stopAdhanPlayback broadcasts STOP_ADHAN by default and suppresses it with { broadcast: false }, plus generation cancellation across async boundaries
    const ctrlMsgs = [];
    await withAlertClientEnv(
      {
        page: "times",
        storage: false,
        navigator: {
          serviceWorker: createMockServiceWorker({ controller: { postMessage(m) { ctrlMsgs.push(m); } } }),
          userActivation: { hasBeenActive: true }
        },
        state: ["alertPrefs"]
      },
      async ({ setGlobal }) => {
        state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });

        stopAdhanPlayback();
        assert(ctrlMsgs.length === 1 && ctrlMsgs[0]?.type === "STOP_ADHAN", `stopAdhanPlayback() must post STOP_ADHAN to SW controller by default (got ${JSON.stringify(ctrlMsgs)})`);
        ctrlMsgs.length = 0;
        stopAdhanPlayback({ broadcast: false });
        assert(ctrlMsgs.length === 0, `stopAdhanPlayback({ broadcast: false }) must NOT echo STOP_ADHAN to SW controller (got ${JSON.stringify(ctrlMsgs)})`);

        // Stale generation passed into handlePlayAdhanTrigger (simulating early STOP_ADHAN before lazy load completes) must abort without creating Audio
        let audioCreated = 0;
        const playDeferred = createDeferred();
        let lastAudio = null;
        installMockAudio(setGlobal, {
          onCreate(inst) { audioCreated++; lastAudio = inst; },
          onPlay() { return playDeferred.promise; }
        }, { attachToWindow: true });

        const capturedGen = (lazyHooks._adhanGen || 0) + 1;
        lazyHooks._adhanGen = capturedGen + 1; // superseded by stopAdhanPlayback
        const staleRes = await handlePlayAdhanTrigger("maghrib", "صلاة المغرب", { fromUserGesture: true, generation: capturedGen });
        assert(staleRes?.played === false && staleRes?.reason === "cancelled" && audioCreated === 0 && isAdhanPlaying() === false, `Stale generation must abort handlePlayAdhanTrigger before creating Audio (res=${JSON.stringify(staleRes)}, created=${audioCreated})`);

        // Calling stopAdhanPlayback() while awaiting audio.play() must immediately pause & clean up stale Audio
        const playPromise = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة المغرب" });
        await flushMicrotasks();
        assert(lastAudio !== null, "playAdhanClip should create Audio instance before awaiting play()");
        stopAdhanPlayback({ broadcast: false });
        playDeferred.resolve();
        const playCancelledRes = await playPromise;
        assert(playCancelledRes?.played === false && playCancelledRes?.reason === "cancelled" && lastAudio.paused === true && isAdhanPlaying() === false, `stopAdhanPlayback during awaiting audio.play() must cancel and pause stale audio (res=${JSON.stringify(playCancelledRes)}, paused=${lastAudio?.paused})`);

        // Calling stopAdhanPlayback() while awaiting getCachedAdhanBlobUrl() (offline/network-disabled path) must cancel and revoke blob URL
        const cacheOpenDeferred = createDeferred();
        const revokedUrls = [];
        setGlobal("URL", {
          createObjectURL: () => "blob:adhan-stale-test",
          revokeObjectURL: u => revokedUrls.push(u)
        });
        setGlobal("caches", {
          open: async () => {
            await cacheOpenDeferred.promise;
            return {
              match: async () => ({ ok: true, blob: async () => new Blob(["mp3"]) })
            };
          }
        });
        const cachedPlayPromise = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, allowNetwork: false });
        await flushMicrotasks();
        stopAdhanPlayback({ broadcast: false });
        cacheOpenDeferred.resolve();
        const cachedCancelledRes = await cachedPlayPromise;
        assert(cachedCancelledRes?.played === false && cachedCancelledRes?.reason === "cancelled" && revokedUrls.includes("blob:adhan-stale-test") && isAdhanPlaying() === false, `stopAdhanPlayback during awaiting getCachedAdhanBlobUrl() must cancel and revoke stale blob URL (res=${JSON.stringify(cachedCancelledRes)}, revoked=${JSON.stringify(revokedUrls)})`);
      }
    );

    // handleNotifEnableClick must cache default adhan_najaf clip immediately on both already-granted and newly-granted paths
    for (const initialPerm of ["granted", "default"]) {
      const fetchedAudioUrls = [];
      await withAlertClientEnv(
        {
          page: "settings",
          timers: true,
          caches: createMockCaches({ stateful: true, origin: "https://amli.local" }).caches,
          location: { href: "https://amli.local/" },
          fetch: async url => {
            fetchedAudioUrls.push(String(url));
            return new Response("fake-adhan-mp3", { status: 200, headers: { "content-type": "audio/mpeg" } });
          },
          notification: { permission: initialPerm },
          navigator: {
            userAgent: "Mozilla/5.0 (Linux; Android 14)",
            serviceWorker: createMockServiceWorker({ reg: { active: { postMessage() {} } }, controller: null })
          }
        },
        async () => {
          globalThis.Notification.requestPermission = async () => {
            globalThis.Notification.permission = "granted";
            return "granted";
          };
          state.coords = { ...BAGHDAD_COORDS };
          state.location = { ...BAGHDAD_LOCATION };
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });
          await handleNotifEnableClick({ stopPropagation() {} });
          await sleepReal(40);
          await flushMicrotasks();
          const isCached = await isAdhanClipCached("adhan_najaf");
          assert(isCached === true && fetchedAudioUrls.some(u => u.includes("adhan-najaf.mp3")), `handleNotifEnableClick (initialPerm=${initialPerm}) must cache default adhan_najaf clip into amli-audio-v3 immediately (cached=${isCached}, fetched=${JSON.stringify(fetchedAudioUrls)})`);
        }
      );
    }

    // Regression 1: Secondary-page foreground alert scheduling & timer firing without coreHooks.tickWorshipClock
    const shownSecNotifs = [];
    await withAlertClientEnv(
      {
        page: "library",
        timers: true,
        notification: { permission: "granted", onConstruct: (title, opts) => shownSecNotifs.push({ title, ...opts }) },
        navigator: { serviceWorker: createMockServiceWorker({ controller: null }) },
        state: ["coords", "location", "cityTimeZone", "calcSettings", "alertPrefs", "stations", "stationsDayKey", "firedToday", "worshipHistory"],
        coreHooks: ["tickWorshipClock"],
        cleanup() { scheduleNextStationAlert(new Date(), []); }
      },
      async ({ timers }) => {
        applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
          withCityTimeZone: true, calcSettings: "default", firedToday: {},
          alertPrefs: normalizeAlertPrefs({ enabled: true, soundMode: "off", fajr: true, dhuhr: true, maghrib: true })
        });
        state.stations = [];
        state.stationsDayKey = null;
        state.worshipHistory = {};
        coreHooks.tickWorshipClock = undefined;

        const baseNow = new Date("2026-12-17T08:00:00Z");
        const dueList = await runForegroundAlertCycleFromState({ now: baseNow, syncSw: false });
        assert(Array.isArray(dueList), "runForegroundAlertCycleFromState must return an array on secondary pages");
        assert(timers.timers.size >= 1, `Secondary-page runForegroundAlertCycleFromState must arm nextStationAlertTimer when state.stations is empty (got ${timers.timers.size})`);

        // Simulate timer firing for an upcoming station without coreHooks.tickWorshipClock
        const nextDhuhr = new Date(Date.now() + 2000);
        const fakeStations = [{ id: "dhuhr", name: "صلاة الظهر", time: nextDhuhr }];
        timers.clear();
        scheduleNextStationAlert(new Date(), fakeStations);
        assert(timers.timers.size === 1, `scheduleNextStationAlert must arm timer on secondary page (got ${timers.timers.size})`);
        const [armedId, armedTimer] = [...timers.timers.entries()][0];
        await armedTimer.fn();
        await flushMicrotasks();
        assert(timers.timers.size >= 1 && [...timers.timers.keys()].some(id => id > armedId), `Secondary-page timer expiration without tickWorshipClock must re-run runForegroundAlertCycleFromState and re-arm timer (got ${timers.timers.size})`);
      }
    );

    // Regression 1b: Secondary-page syncPageLiveState gates on resolved location and defers post-interaction alert sync to idle (while preserving granted-permission scheduling)
    await withAlertClientEnv(
      {
        storage: false,
        timers: true,
        globals: {
          Date: createFakeDateClass(Date.parse("2026-12-31T10:00:00Z"), { hasInstance: true }),
          requestAnimationFrame: undefined,
          cancelAnimationFrame: undefined
        },
        globalKeys: ["document"],
        state: ["activeTab", "alertPrefs", "coords", "location", "locationStatus", "stations", "stationsDayKey", "worshipHistory", "renderedTabs", "dirtyTabs"],
        coreHooks: ["runForegroundAlertCycleFromState"],
        lazyHooks: { runForegroundAlertCycle: undefined },
        cleanup: clearDeferredAlertTriggers
      },
      async ({ setGlobal, timers }) => {
        const runSecondaryBootCase = ({ perm, soundMode, hasBeenActive, resolvedLocation = true, fireInteraction = false, cancelBeforeIdle = false }) => {
          clearDeferredAlertTriggers();
          timers.clear();
          const { doc } = createMockDocument();
          doc.readyState = "complete";
          const idleCbs = new Map();
          let nextIdleId = 1;
          let cancelledIdleCount = 0;
          const win = {
            location: { protocol: "file:", pathname: "/settings.html", href: "file:///settings.html", search: "", hash: "" },
            addEventListener: () => {},
            removeEventListener: () => {},
            requestIdleCallback: fn => {
              const id = nextIdleId++;
              idleCbs.set(id, fn);
              return id;
            },
            cancelIdleCallback: id => {
              if (idleCbs.delete(id)) cancelledIdleCount++;
            }
          };
          setGlobal("document", doc);
          setGlobal("window", win);
          installMockNotification({ permission: perm, windowObj: win });
          setGlobal("navigator", { userActivation: { hasBeenActive } });
          if (resolvedLocation) {
            state.location = { ...BAGHDAD_LOCATION, source: "catalog" };
            state.coords = { ...BAGHDAD_COORDS };
            state.locationStatus = "resolved";
          } else {
            state.location = { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" };
            state.coords = null;
            state.locationStatus = "unset";
          }
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode, stationSoundModes: {} });
          let cycleCalls = 0;
          coreHooks.runForegroundAlertCycleFromState = () => { cycleCalls++; return []; };
          bootPage({ pageId: "settings", catalogNeeds: { index: false, schedule: false, buckets: false }, onRender() {} });
          const callsOnBoot = cycleCalls;
          const pointerdownListeners = doc.listenerCount("pointerdown");
          let callsBeforeIdle = cycleCalls;
          let queuedIdleCount = 0;
          if (fireInteraction) {
            timers.clear();
            doc.dispatch("pointerdown");
            timers.flushAll();
            callsBeforeIdle = cycleCalls;
            queuedIdleCount = idleCbs.size;
            if (cancelBeforeIdle) {
              bootPage({ pageId: "times", catalogNeeds: { index: false, schedule: false, buckets: false }, onRender() {} });
            }
            for (const [id, fn] of [...idleCbs.entries()]) {
              idleCbs.delete(id);
              fn({ didTimeout: false, timeRemaining: () => 20 });
            }
          }
          return { callsOnBoot, pointerdownListeners, callsBeforeIdle, queuedIdleCount, cancelledIdleCount, callsAfterInteraction: cycleCalls };
        };

        const unresolvedCold = runSecondaryBootCase({ perm: "default", soundMode: "soft", hasBeenActive: false, resolvedLocation: false, fireInteraction: true });
        assert(unresolvedCold.callsOnBoot === 0 && unresolvedCold.pointerdownListeners === 0 && unresolvedCold.callsAfterInteraction === 0, `Cold unresolved /settings must skip alert sync and interaction listener registration (got ${JSON.stringify(unresolvedCold)})`);

        const unresolvedGranted = runSecondaryBootCase({ perm: "granted", soundMode: "off", hasBeenActive: false, resolvedLocation: false });
        assert(unresolvedGranted.callsOnBoot === 0, `Unresolved /settings even with granted permission must skip runForegroundAlertCycleFromState (got ${unresolvedGranted.callsOnBoot})`);

        const coldDefault = runSecondaryBootCase({ perm: "default", soundMode: "soft", hasBeenActive: false, resolvedLocation: true, fireInteraction: true });
        assert(coldDefault.callsOnBoot === 0 && coldDefault.pointerdownListeners === 1, `Cold unactivated /settings with default permission must skip runForegroundAlertCycleFromState on boot and bind 1 pointerdown listener (got callsOnBoot=${coldDefault.callsOnBoot}, pointerdownListeners=${coldDefault.pointerdownListeners})`);
        assert(coldDefault.callsBeforeIdle === 0 && coldDefault.queuedIdleCount === 1, `Cold resolved /settings must defer post-interaction alert sync to idle (got beforeIdle=${coldDefault.callsBeforeIdle}, queuedIdle=${coldDefault.queuedIdleCount})`);
        assert(coldDefault.callsAfterInteraction === 1, `Cold resolved /settings must trigger runForegroundAlertCycleFromState once after idle flush (got ${coldDefault.callsAfterInteraction})`);

        const cancelledIdle = runSecondaryBootCase({ perm: "default", soundMode: "soft", hasBeenActive: false, resolvedLocation: true, fireInteraction: true, cancelBeforeIdle: true });
        assert(cancelledIdle.cancelledIdleCount === 1 && cancelledIdle.callsAfterInteraction === 0, `clearSecAlert must cancel pending post-interaction idle alert sync (got ${JSON.stringify(cancelledIdle)})`);

        const activeDefault = runSecondaryBootCase({ perm: "default", soundMode: "soft", hasBeenActive: true, resolvedLocation: true });
        assert(activeDefault.callsOnBoot === 1, `Activated /settings with active audio must run runForegroundAlertCycleFromState on boot (got ${activeDefault.callsOnBoot})`);

        const coldGranted = runSecondaryBootCase({ perm: "granted", soundMode: "off", hasBeenActive: false, resolvedLocation: true });
        assert(coldGranted.callsOnBoot === 1, `Cold unactivated /settings with granted permission must still run runForegroundAlertCycleFromState on boot (got ${coldGranted.callsOnBoot})`);
      }
    );

    // Regression 2: SW background push rotation continuation loop + partial state persistence & client reconciliation
    {
      let subscribeCalls = 0;
      const { savedCtx, rotatedMsg: rotMsg } = await runSwRotationScenario({
        clientId: "c1",
        initialContext: { fcmToken: "tok-rot-old", bucketId: "b-rot", bucketProof: "proof-old", topics: ["t-old"] },
        newSubEndpoint: "https://fcm.googleapis.com/fcm/send/new-sub",
        fetchImpl: async (url, init) => {
          if (String(url).endsWith("/api/push/subscribe")) {
            subscribeCalls++;
            const body = JSON.parse(init.body);
            return jsonResponse({
              ok: true, fcmToken: "tok-rot-new", bucketId: "b-rot", bucketProof: "proof-rot",
              appliedTopics: body.previousTopics ? [...body.previousTopics, `t-${subscribeCalls}`] : [`t-${subscribeCalls}`],
              pendingAddTopics: ["t-remaining"], pendingRemoveTopics: [], syncComplete: false
            });
          }
          return jsonResponse({ ok: false }, 404);
        }
      });
      assert(subscribeCalls === 3, `SW rotation continuation must cap at MAX_SW_ROTATION_SYNC_PASSES=3 (got ${subscribeCalls})`);
      assert(savedCtx && savedCtx.syncComplete === false && savedCtx.sig === "" && savedCtx.updatedAt === 0 && Array.isArray(savedCtx.topics) && savedCtx.topics.length === 3, `Incomplete SW rotation must persist appliedTopics, sig="", updatedAt=0, syncComplete=false (got ${JSON.stringify(savedCtx)})`);
      assert(rotMsg && rotMsg.syncComplete === false && rotMsg.fcmToken === "tok-rot-new", `Incomplete SW rotation must broadcast PUSH_SUBSCRIPTION_ROTATED with syncComplete:false (got ${JSON.stringify(rotMsg)})`);

      // Client reconcileRotatedPushSubscription with syncComplete:false must clear sig/updatedAt and trigger continuation
      let syncTriggered = false;
      await withPushWorshipEnv(
        {
          reg: createMockPushReg({ endpoint: "https://fcm.googleapis.com/fcm/send/new-sub", keys: { p256dh: "p", auth: "a" } }),
          fetch: createPushApiFetch({
            onSubscribe: () => {
              syncTriggered = true;
              return jsonResponse({ ok: true, fcmToken: "tok-rot-new", bucketId: "b-rot", bucketProof: "proof-rot", appliedTopics: ["t-1"], syncComplete: true });
            }
          })
        },
        async () => {
          resetPushClientSessionCache();
          applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
            withCityTimeZone: true, calcSettings: "default", alertPrefs: normalizeAlertPrefs({ enabled: true })
          });
          reconcileRotatedPushSubscription({ fcmToken: "tok-rot-new", bucketId: "b-rot", bucketProof: "proof-rot", topics: ["t-1"], syncComplete: false });
          const stBefore = getStoredWebPushState();
          assert(stBefore && stBefore.sig === "" && stBefore.updatedAt === 0 && stBefore.fcmToken === "tok-rot-new", `reconcileRotatedPushSubscription(syncComplete:false) must clear sig/updatedAt (got ${JSON.stringify(stBefore)})`);
          await flushMicrotasks();
          await sleepReal(30);
          assert(syncTriggered === true, "reconcileRotatedPushSubscription(syncComplete:false) must trigger continuation syncWebPushSubscription");
        }
      );
    }

    // Regression 3: Weekly active-topic refresh split (sweepStaleTopics:false vs true) + Pass-2 bestEffortRemoveTopics isolation
    {
      let bestEffortFails = false;
      await runWorkerScenario(
        {
          useRawServiceAccount: true,
          initSchema: true,
          fcm: {
            strictThis: false,
            accessToken: "ya29.split",
            onBatchRemove: () => (bestEffortFails ? new Response("err", { status: 500 }) : undefined)
          }
        },
        async ({ postSubscribe: postSub, makeSub, fcm }) => {
          const baseBody = {
            subscription: makeSub("split-sub", { keys: { p256dh: "p", auth: "a" } }),
            fcmToken: "tok-split-1",
            coords: BAGHDAD_COORDS,
            tz: BAGHDAD_TZ,
            calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
            alertPrefs: normalizeAlertPrefs({ enabled: true, fajr: true, dhuhr: true, maghrib: true, asr: false, isha: false, shuruq: false, nightPrayer: false, nawafil: false, extraStations: false, hijriOccasions: false })
          };
          // Weekly active-topic refresh (sweepStaleTopics: false) must NOT remove stale disabled topics
          const resWeekly = await postSub({ ...baseBody, forceTopicSync: true, sweepStaleTopics: false });
          const weeklyJson = await resWeekly.json();
          assert(resWeekly.status === 200 && weeklyJson.syncComplete === true && fcm.removedTopics.length === 0, `sweepStaleTopics:false must only refresh active topics with 0 batchRemove calls (status=${resWeekly.status}, removes=${fcm.removedTopics.length})`);

          // Explicit Pass 2 with bestEffortRemoveTopics failing must still return 200 OK (not 502)
          bestEffortFails = true;
          const resPass2 = await postSub({ ...baseBody, forceTopicSync: false, previousTopics: weeklyJson.topics, bestEffortRemoveTopics: ["amli_stale_best_effort_1"] });
          const pass2Json = await resPass2.json();
          assert(resPass2.status === 200 && pass2Json.ok === true, `Best-effort remove failure on Pass 2 must remain non-fatal 200 OK (status=${resPass2.status}, body=${JSON.stringify(pass2Json)})`);
        }
      );
    }

    // Regression 4: Multi-tab Adhan playback bus (BroadcastChannel + localStorage lease), decode-error handling & alertKind propagation
    await withAlertClientEnv(
      {
        page: "library",
        href: "https://amli.local/library",
        navigator: { serviceWorker: createMockServiceWorker({ controller: null }) },
        state: ["alertPrefs"]
      },
      async ({ setGlobal }) => {
        state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });

        // Remote ADHAN_PLAYING shows banner on secondary tab without echoing STOP_ADHAN when remote lease is live
        writeAdhanLease({ label: "صلاة الظهر", stationName: "صلاة الظهر", tabId: "other-tab", playbackId: "remote-1" });
        assert(readAdhanLease()?.stationName === "صلاة الظهر", "writeAdhanLease/readAdhanLease must persist active lease");
        handleRemoteAdhanPlaying({ label: "صلاة الظهر", stationName: "صلاة الظهر", playbackId: "remote-1" });
        const banner = globalThis.document.getElementById("adhanBanner");
        const stopBtn = globalThis.document.getElementById("adhanStopBtn");
        assert(banner && !banner.hidden && stopBtn && !stopBtn.hidden, "handleRemoteAdhanPlaying must display #adhanBanner with stop button");

        // Storage event clearing ADHAN_LEASE_KEY hides banner even when SW controller is null
        handleCrossTabStorageEvent({ key: ADHAN_LEASE_KEY, newValue: null });
        assert(banner.hidden === true, "Clearing ADHAN_LEASE_KEY via storage event must stop local/remote Adhan banner");

        // Cached-audio NotSupportedError (decode error) must delete corrupt cache entry and return reason:'decode-error' without showing autoplay retry banner
        let deletedCacheKey = null;
        setGlobal("URL", { createObjectURL: () => "blob:corrupt-adhan", revokeObjectURL: () => {} });
        setGlobal("caches", {
          open: async () => ({
            match: async () => ({ ok: true, blob: async () => new Blob(["corrupt"]) }),
            delete: async k => { deletedCacheKey = k; return true; }
          })
        });
        installMockAudio(setGlobal, {
          onPlay() { const e = new Error("Unable to decode audio data"); e.name = "NotSupportedError"; return Promise.reject(e); }
        }, { attachToWindow: true });
        const decodeRes = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: false, allowNetwork: false, stationName: "صلاة الفجر" });
        assert(decodeRes?.played === false && decodeRes?.reason === "decode-error" && deletedCacheKey !== null && banner.hidden === true, `Cached NotSupportedError must delete corrupt cache entry, hide banner, and return reason:'decode-error' (res=${JSON.stringify(decodeRes)}, deleted=${deletedCacheKey}, hidden=${banner.hidden})`);

        // Suspended playAlertChime("soft", { alertKind: "dua" }) must propagate dataset.alertKind="dua" onto #adhanBannerPlayBtn
        installMockAudioContext(setGlobal, { initialState: "suspended", keepSuspended: true }, { attachToWindow: true });
        lazyHooks._sharedAudioCtx = null;
        playAlertChime("soft", { alertKind: "dua", stationName: "دعاء الصباح" });
        await flushMicrotasks();
        const playBtn = globalThis.document.getElementById("adhanBannerPlayBtn");
        assert(playBtn && playBtn.dataset.alertKind === "dua", `Suspended dua chime fallback must store dataset.alertKind='dua' on #adhanBannerPlayBtn (got ${playBtn?.dataset?.alertKind})`);
      }
    );

    // Regression 5 (Round 62): Same-bucket token rotation cleanup, cross-bucket fresh registration, 410/continuation previousFcmToken propagation, forged-proof rejection & Day-61 replenishment
    {
      const rotFix = await createWorkerD1Fixture({ useRawServiceAccount: true, initSchema: true });
      resetFcmTokenCache();
      let regCounter = 0;
      let forceTokenInvalidOnce = false;
      const baseAlertPrefs = normalizeAlertPrefs({ enabled: true, fajr: true, dhuhr: true, maghrib: true, asr: false, isha: false, shuruq: false, nightPrayer: false, nawafil: false, extraStations: false, hijriOccasions: false });
      const day0 = new Date("2027-01-01T02:00:00Z");
      const day10 = new Date("2027-01-11T02:00:00Z");
      const day55 = new Date("2027-02-25T02:00:00Z");
      const day61 = new Date("2027-03-03T02:00:00Z");

      await rotFix.withFcmFetch(
        {
          strictThis: false,
          accessToken: "ya29.rot62",
          onFcmReg: () => jsonResponse({ token: `tok-r62-${++regCounter}` }),
          onBatchAdd: () => {
            if (forceTokenInvalidOnce) { forceTokenInvalidOnce = false; return jsonResponse({ results: [{ error: "NOT_FOUND" }] }); }
          }
        },
        async () => {
          const baseReq = {
            subscription: rotFix.makeSub("r62-sub", { keys: { p256dh: "p", auth: "a" } }),
            coords: BAGHDAD_COORDS,
            timezone: BAGHDAD_TZ,
            calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
            alertPrefs: baseAlertPrefs
          };
          const postJson = async (extra, now) => (await rotFix.postSubscribe({ ...baseReq, ...extra }, { now })).json();
          const subState = id => ({
            count: rotFix.db.buckets.get(id)?.subscriber_count,
            rows: rotFix.db.bucketSubscribers.filter(r => r.bucket_id === id).length
          });

          // Day 0: initial subscribe
          const r0 = await postJson({}, day0);
          const bId = r0.bucketId;
          let st = subState(bId);
          assert(r0.ok && r0.fcmToken === "tok-r62-1" && r0.bucketProof && st.count === 1 && st.rows === 1, `Day 0 subscribe must create 1 subscriber row (res=${JSON.stringify(r0)})`);

          // Day 10a: same-bucket rotation via tokenInvalid auto-re-registration
          forceTokenInvalidOnce = true;
          const r10a = await postJson({ fcmToken: r0.fcmToken, previousBucketId: bId, previousBucketProof: r0.bucketProof, previousTopics: r0.topics, forceTopicSync: true }, day10);
          st = subState(bId);
          assert(r10a.ok && r10a.fcmToken === "tok-r62-2" && st.count === 1 && st.rows === 1, `Day 10 tokenInvalid same-bucket rotation must prune prior subscriber_hash and keep subscriber_count=1 (rows=${st.rows}, count=${st.count})`);

          // Day 10b: same-bucket rotation via forceReregister:true
          const r10b = await postJson({ fcmToken: r10a.fcmToken, forceReregister: true, previousBucketId: bId, previousBucketProof: r10a.bucketProof }, day10);
          st = subState(bId);
          assert(r10b.ok && r10b.fcmToken === "tok-r62-3" && st.count === 1 && st.rows === 1, `forceReregister same-bucket rotation must prune prior subscriber_hash and keep subscriber_count=1 (rows=${st.rows})`);

          // Day 10c: fresh registration (empty fcmToken + previousFcmToken) on same bucket
          const r10c = await postJson({ previousFcmToken: r10b.fcmToken, previousBucketId: bId, previousBucketProof: r10b.bucketProof }, day10);
          st = subState(bId);
          assert(r10c.ok && r10c.fcmToken === "tok-r62-4" && st.count === 1 && st.rows === 1, `Fresh same-bucket registration with previousFcmToken must prune prior subscriber_hash (rows=${st.rows})`);

          // Forged previousFcmToken / previousBucketProof must NOT delete rows or decrement any bucket
          const forgedRes = await postJson({ previousFcmToken: "forged-token", previousBucketId: bId, previousBucketProof: "forged-proof" }, day10);
          st = subState(bId);
          assert(forgedRes.ok && st.count === 2 && st.rows === 2, `Forged previousFcmToken/previousBucketProof must not delete existing subscriber row and must increment subscriber_count for the new subscriber (count=${st.count}, rows=${st.rows})`);
          // Clean up the extra forged subscriber row and restore subscriber_count before Day 55/61 check
          const forgedHash = await hashSubscriberToken(serviceAccountObj.private_key, forgedRes.fcmToken);
          rotFix.db.db.prepare("DELETE FROM push_bucket_subscribers WHERE bucket_id = ? AND subscriber_hash = ?").run(bId, forgedHash);
          rotFix.db.db.prepare("UPDATE push_buckets SET subscriber_count = 1 WHERE bucket_id = ?").run(bId);

          // Day 55: routine refresh updates live subscriber row; also insert a legacy Day-0 orphaned row to test floor
          const r55 = await postJson({ fcmToken: r10c.fcmToken, previousBucketId: bId, previousBucketProof: r10c.bucketProof, previousTopics: r10c.topics }, day55);
          assert(r55.ok && subState(bId).count === 1, "Day 55 refresh must succeed");
          rotFix.db.insertBucketSubscriber(bId, "legacy_orphan_day0_hash", Math.floor(day0.getTime() / 1000));
          // Force schedule_through_utc to be due for replenishment on Day 61
          rotFix.db.db.prepare("UPDATE push_buckets SET schedule_through_utc = '2027-03-04' WHERE bucket_id = ?").run(bId);

          // Day 61: replenishAndCleanupSchedules must prune the Day-0 orphan, floor subscriber_count at 1, and replenish the bucket
          const r61 = await replenishAndCleanupSchedules({ DB: rotFix.db }, { now: day61 });
          st = subState(bId);
          assert(st.count === 1 && st.rows === 1 && r61.replenishedBuckets >= 1, `Day 61 replenish must floor subscriber_count at 1 live row and replenish bucket (count=${st.count}, rows=${st.rows}, replenished=${r61.replenishedBuckets})`);

          // Verified cross-bucket fresh registration with previousFcmToken releases old bucket and deletes its subscriber row
          const rCross = await postJson({ coords: { lat: 35.6892, lng: 51.3890 }, timezone: "Asia/Tehran", previousFcmToken: r55.fcmToken, previousBucketId: bId, previousBucketProof: r55.bucketProof }, day61);
          st = subState(bId);
          assert(rCross.ok && rCross.bucketId !== bId && st.count === 0 && st.rows === 0 && subState(rCross.bucketId).count === 1, `Verified cross-bucket fresh registration must release old bucket and delete old subscriber_hash (oldCount=${st.count}, oldRows=${st.rows})`);
        }
      );

      // Client-side alert-sync.js: previousFcmToken propagation across HTTP 410 retry and syncComplete:false continuation
      const clientRotReg = createMockPushReg({ endpoint: "https://push.example/ep-new", vapidPublicKey: TEST_VAPID_KEY });
      await withPushWorshipEnv({ reg: clientRotReg, fetch: async () => jsonResponse({}) }, async () => {
        resetPushClientSessionCache();
        applyCityState(BAGHDAD_COORDS, BAGHDAD_LOCATION.cityAr, BAGHDAD_LOCATION.countryAr, BAGHDAD_TZ, {
          withCityTimeZone: true, calcSettings: "default", alertPrefs: baseAlertPrefs
        });
        seedStoredPushState({ fcmToken: "tok-client-old", bucketId: "b-client-1", bucketProof: "proof-client-old", topics: ["amli_b-client-1_subh"], sig: "v1|old", endpoint: "https://push.example/ep-old", vapidPublicKey: TEST_VAPID_KEY });
        const sentPayloads = [];
        let subCallIdx = 0;
        const clientRes = await syncPush({
          onSubscribe: parsed => {
            sentPayloads.push(parsed);
            subCallIdx++;
            if (subCallIdx === 1) return new Response("gone", { status: 410 });
            if (subCallIdx === 2) {
              return jsonResponse({ ok: true, syncComplete: false, fcmToken: "tok-client-new", appliedTopics: ["amli_b-client-1_subh"], pendingAddTopics: ["amli_b-client-1_dhuhr"], pendingRemoveTopics: [] });
            }
            return jsonResponse({ ok: true, syncComplete: true, fcmToken: "tok-client-new", bucketId: "b-client-1", bucketProof: "proof-client-new", topics: ["amli_b-client-1_subh", "amli_b-client-1_dhuhr"] });
          }
        }, { force: true });
        assert(clientRes.ok === true && sentPayloads.length === 3 && sentPayloads[0].previousFcmToken === "tok-client-old" && sentPayloads[0].fcmToken === undefined && sentPayloads[1].previousFcmToken === "tok-client-old" && sentPayloads[1].fcmToken === undefined && sentPayloads[2].previousFcmToken === "tok-client-old" && sentPayloads[2].fcmToken === "tok-client-new", `Client must propagate previousFcmToken across fresh registration, 410 retry, and syncComplete:false continuation (res=${JSON.stringify(clientRes)}, payloads=${JSON.stringify(sentPayloads.map(p => ({ fcm: p.fcmToken, prev: p.previousFcmToken })))})`);
      });
    }

    // Regression 6 (Round 62): Decouple cold hydration from tab hide, check FOREGROUND_PUSH_DEFER_MS before cold deed suppression, and exclude silentlyMarkedTags from MARK_PRAYER_FIRED
    {
      const swPosted = [];
      const mockDoc = createNotificationMockDocument({ page: "times", visibilityState: "visible", hidden: false });
      await withSwHydrationEnv(
        {
          preset: "alerts",
          storage: true,
          doc: mockDoc,
          swPosted,
          swCacheData: { "2026-12-25-subh": true },
          applyBaghdad: true,
          alertPrefs: { enabled: true, dhuhr: true, extraStations: true, soundMode: "off" },
          pushState: { fcmToken: "tok-hid-1", bucketId: "b-hid-1", topics: ["amli_b-hid-1_deeds"], sig: "v1|hid" }
        },
        async ({ shown: shownNotifs, swCacheData }) => {
          // Initial cold hydration completes
          const bootNow = new Date("2026-12-25T05:30:00+03:00");
          runForegroundAlertCycle(bootNow, []);
          await sleepReal(15);
          assert(state.firedToday["2026-12-25-subh"] === true, "Initial cold hydration must merge SW cache tags");

          // Hide tab: must NOT reset cold hydration state
          mockDoc.hidden = true;
          mockDoc.visibilityState = "hidden";
          onForegroundLifecycle("hidden", new Date("2026-12-25T05:35:00+03:00"));

          const deedDueNow = new Date("2026-12-25T05:40:03+03:00"); // 3s elapsed (< 12s FOREGROUND_PUSH_DEFER_MS)
          const timedDeed = { id: "deed_9", deedId: 9, slotKey: "0540", name: "دعاء الصباح", time: new Date("2026-12-25T05:40:00+03:00"), alertKind: "dua", url: "/aml?id=9", isDeedAlert: true };
          swPosted.length = 0;
          shownNotifs.length = 0;
          checkStationNotifications(deedDueNow, [], [timedDeed]);
          await sleepReal(10);
          assert(!state.firedToday["2026-12-25-deed-9-0540"] && shownNotifs.length === 0 && swPosted.filter(m => m?.type === "MARK_PRAYER_FIRED").length === 0, `Hidden-tab wakeup within FOREGROUND_PUSH_DEFER_MS must defer to Web Push without marking fired or posting MARK_PRAYER_FIRED (fired=${state.firedToday["2026-12-25-deed-9-0540"]}, posted=${JSON.stringify(swPosted)})`);

          // Returning to visible must still hydrate newly fired SW cache tags
          swCacheData["2026-12-25-deed-9-0540"] = true;
          mockDoc.hidden = false;
          mockDoc.visibilityState = "visible";
          onForegroundLifecycle("visible", deedDueNow);
          await sleepReal(15);
          assert(state.firedToday["2026-12-25-deed-9-0540"] === true, "Returning to visible tab must hydrate newly fired SW tags from CacheStorage");

          // Cold-boot reload within FOREGROUND_PUSH_DEFER_MS defers to active Web Push
          const deedWithin = { id: "deed_12", deedId: 12, slotKey: "0541", name: "دعاء العهد", time: new Date("2026-12-25T05:41:00+03:00"), alertKind: "dua", url: "/aml?id=12", isDeedAlert: true };
          swPosted.length = 0;
          shownNotifs.length = 0;
          checkStationNotifications(new Date("2026-12-25T05:41:04+03:00"), [], [deedWithin], { isColdHydration: true, _swCacheHydrated: true });
          await sleepReal(10);
          assert(!state.firedToday["2026-12-25-deed-12-0541"] && swPosted.filter(m => m?.type === "MARK_PRAYER_FIRED").length === 0, `Cold-boot reload within FOREGROUND_PUSH_DEFER_MS must defer to active Web Push without silently marking deed`);

          // Cold-boot reload beyond FOREGROUND_PUSH_DEFER_MS marks past deed locally AND forwards both silentlyMarkedTags + firedTags in MARK_PRAYER_FIRED
          const deedBeyond = { id: "deed_13", deedId: 13, slotKey: "0542", name: "دعاء الفرج", time: new Date("2026-12-25T05:42:00+03:00"), alertKind: "dua", url: "/aml?id=13", isDeedAlert: true };
          const dhuhrLive = { id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-12-25T05:42:00+03:00") };
          swPosted.length = 0;
          shownNotifs.length = 0;
          checkStationNotifications(new Date("2026-12-25T05:42:20+03:00"), [], [deedBeyond, dhuhrLive], { isColdHydration: true, _swCacheHydrated: true });
          await sleepReal(10);
          const markMsgs = swPosted.filter(m => m?.type === "MARK_PRAYER_FIRED");
          const markedTags = markMsgs.flatMap(m => m.tags || []);
          assert(state.firedToday["2026-12-25-deed-13-0542"] === true && shownNotifs.length === 1 && shownNotifs[0].opts?.tag === "2026-12-25-dhuhr" && markedTags.includes("2026-12-25-dhuhr") && markedTags.includes("2026-12-25-deed-13-0542"), `Cold-boot reload beyond FOREGROUND_PUSH_DEFER_MS must forward both silentlyMarkedTags and firedTags in MARK_PRAYER_FIRED (markedTags=${JSON.stringify(markedTags)})`);
        }
      );
    }

  }

  // Regression 7 (Round 62): Align core-app getEffectiveAlertPrefs fallback to adhan_najaf & trigger secondary-page foreground alerts after location resolves
  {
    // 7a. Fallback alignment when coreHooks.normalizeAlertPrefs is absent
    withMockEnv(
      { state: ["alertPrefs"], coreHooks: { normalizeAlertPrefs: undefined } },
      () => {
        state.alertPrefs = null;
        const fbNull = getEffectiveAlertPrefs();
        assert(fbNull.enabled === true && fbNull.soundMode === "adhan_najaf" && hasActiveAlertAudio(fbNull) === true, `Null alertPrefs fallback must default soundMode to adhan_najaf (got ${JSON.stringify(fbNull)})`);

        state.alertPrefs = { enabled: true };
        const fbNoSound = getEffectiveAlertPrefs();
        assert(fbNoSound.soundMode === "adhan_najaf" && hasActiveAlertAudio(fbNoSound) === true, `AlertPrefs missing soundMode must default to adhan_najaf (got ${JSON.stringify(fbNoSound)})`);

        state.alertPrefs = { enabled: false };
        const fbDisabled = getEffectiveAlertPrefs();
        assert(fbDisabled.enabled === false && shouldEagerLoadAlertSync(fbDisabled) === false, `Explicit enabled:false must be preserved (got ${JSON.stringify(fbDisabled)})`);

        state.alertPrefs = { enabled: true, soundMode: "off" };
        const fbOff = getEffectiveAlertPrefs();
        assert(fbOff.soundMode === "off" && hasActiveAlertAudio(fbOff) === false, `Explicit soundMode:'off' must be preserved (got ${JSON.stringify(fbOff)})`);
      }
    );

    // 7b. Post-geolocation syncLocationTimezoneEffects triggers secondary-page foreground alerts without duplicating listeners or running on times
    let fgCycleCalls = 0;
    let bgSyncCalls = 0;
    await withMockEnv(
      {
        state: ["activeTab", "coords", "location", "alertPrefs", "renderedTabs"],
        coreHooks: {
          runForegroundAlertCycleFromState: () => { fgCycleCalls++; return []; },
          triggerBackgroundAlertSync: () => { bgSyncCalls++; return null; },
          loadHijriDate: () => {},
          renderWorshipTimes: () => {},
          invalidateWorshipCache: () => {},
          syncLocationUI: () => {}
        }
      },
      async () => {
        await withMockEnv({ storage: true, notification: { permission: "granted" } }, async () => {
          state.alertPrefs = null;
          state.location = { ...BAGHDAD_LOCATION, source: "catalog" };
          for (const secPage of ["aml", "tracker", "calendar", "library", "settings"]) {
            state.activeTab = secPage;
            state.coords = BAGHDAD_COORDS;
            fgCycleCalls = 0;
            coreHooks.syncLocationTimezoneEffects();
            assert(fgCycleCalls === 1, `syncLocationTimezoneEffects on secondary page '${secPage}' must invoke foreground alert cycle (calls=${fgCycleCalls})`);
          }

          // On times page, must NOT invoke syncPageLiveState / runForegroundAlertCycleFromState redundantly
          state.activeTab = "times";
          fgCycleCalls = 0;
          coreHooks.syncLocationTimezoneEffects();
          assert(fgCycleCalls === 0, `syncLocationTimezoneEffects on 'times' must NOT invoke secondary-page syncPageLiveState (calls=${fgCycleCalls})`);
        });

        // Verify no duplicate onFirstUserInteraction listeners when syncLocationTimezoneEffects runs multiple times before user activation (quiet clock outside catch-up windows)
        const secMockDom = createMockDocument({ page: "aml" });
        await withMockEnv(
          {
            storage: true,
            dom: secMockDom,
            notification: { permission: "default" },
            globals: { Date: createFakeDateClass(Date.parse("2026-12-31T10:00:00Z"), { hasInstance: true }) },
            lazyHooks: { runForegroundAlertCycle: undefined },
            cleanup: clearDeferredAlertTriggers
          },
          async () => {
            clearDeferredAlertTriggers();
            state.renderedTabs.tracker = false;
            state.activeTab = "aml";
            state.alertPrefs = null;
            state.location = { ...BAGHDAD_LOCATION, source: "catalog" };
            state.coords = BAGHDAD_COORDS;
            fgCycleCalls = 0;
            coreHooks.syncLocationTimezoneEffects();
            coreHooks.syncLocationTimezoneEffects();
            const pointerdownAdds = secMockDom.doc.listenerCount("pointerdown");
            assert(pointerdownAdds === 1 && fgCycleCalls === 0, `Repeated syncLocationTimezoneEffects before user interaction must bind onFirstUserInteraction once without eager-loading alert-sync (pointerdownAdds=${pointerdownAdds}, fgCalls=${fgCycleCalls})`);
          }
        );

        // Verify eager Baghdad catch-up window (2026-12-31T14:29:00Z = 17:29 Asia/Baghdad, within 5m of Maghrib) schedules catch-up callback without binding pointerdown
        const catchupMockDom = createMockDocument({ page: "aml" });
        await withMockEnv(
          {
            storage: true,
            timers: true,
            dom: catchupMockDom,
            notification: { permission: "default" },
            globals: { Date: createFakeDateClass(Date.parse("2026-12-31T14:29:00Z"), { hasInstance: true }) },
            lazyHooks: { runForegroundAlertCycle: undefined },
            cleanup: clearDeferredAlertTriggers
          },
          async ({ timers }) => {
            clearDeferredAlertTriggers();
            state.renderedTabs.tracker = false;
            state.activeTab = "aml";
            state.alertPrefs = null;
            state.location = { ...BAGHDAD_LOCATION, source: "catalog" };
            state.coords = BAGHDAD_COORDS;
            fgCycleCalls = 0;
            coreHooks.syncLocationTimezoneEffects();
            const pointerdownAdds = catchupMockDom.doc.listenerCount("pointerdown");
            assert(pointerdownAdds === 0 && fgCycleCalls === 0, `Baghdad catch-up window must schedule eager catch-up without binding pointerdown before flush (pointerdownAdds=${pointerdownAdds}, fgCalls=${fgCycleCalls})`);
            timers.flushAll();
            assert(fgCycleCalls === 1, `Flushing Baghdad catch-up timer must invoke runForegroundAlertCycleFromState once (fgCalls=${fgCycleCalls})`);
          }
        );
      }
    );

  }

  // R62 Batch 2 regressions: verified SW audio cache writes, permission-recovery caching, non-SW onclose,
  // deferred SW_ACTIVATED reload, pagehide lease release, _onAdhanBus/handleRemoteAdhanPlaying guards,
  // prefs.enabled === false audio gating, and coalesced notificationclose guard.
  {
    // (1) sw.js /assets/audio/ non-Range awaits cache.put before returning, releases inflightAudioFetches on failure;
    //     Range keeps async scheduleCachePut; fetchAndCacheAdhanClip/playAdhanClip verify cache.match on SW-controlled pages.
    {
      const audioUrl = "https://amli.example/assets/audio/adhan-najaf.mp3";
      let putGate = createDeferred();
      let putFinished = false;
      let failPut = false;
      const audioStore = new Map();
      const audioCacheMock = {
        async match(k) { return audioStore.get(typeof k === "string" ? k : k?.url) || undefined; },
        async put(k, v) {
          const key = typeof k === "string" ? k : k?.url;
          await putGate.promise;
          if (failPut) throw new Error("QuotaExceededError");
          audioStore.set(key, v);
          putFinished = true;
        }
      };
      const swAudio = loadSwSandbox(SW_SOURCE, {
        origin: "https://amli.example",
        store: { caches: { async open() { return audioCacheMock; }, async keys() { return []; }, async delete() { return true; } } },
        fetchImpl: async () => makeMockMp3Response(audioUrl, "mp3-bytes")
      });
      assert(typeof (swAudio.listeners.get("fetch") || [])[0] === "function", "sw.js must register fetch listener");

      // Non-Range must wait for cache.put before resolving
      let nonRangeSettled = false;
      const nr = swAudio.dispatchFetch(audioUrl);
      nr.responsePromise.then(() => { nonRangeSettled = true; });
      await flushMicrotasks();
      assert(nonRangeSettled === false && putFinished === false, "Non-Range /assets/audio/ fetch must await cache.put before returning");
      putGate.resolve();
      await nr.responsePromise;
      assert(putFinished === true && audioStore.has(audioUrl), "Non-Range /assets/audio/ fetch must populate amli-audio-v3 before returning");

      // QuotaExceededError on non-Range must still release inflightAudioFetches so next fetch retries cleanly
      audioStore.clear();
      failPut = true;
      putGate = createDeferred();
      putGate.resolve();
      const failRes = await swAudio.dispatchFetch(audioUrl).responsePromise;
      assert(failRes && failRes.status === 200 && !audioStore.has(audioUrl), "Failed cache.put must return 200 without falsely populating cache");
      failPut = false;
      const retryRes = await swAudio.dispatchFetch(audioUrl).responsePromise;
      assert(retryRes && retryRes.status === 200 && audioStore.has(audioUrl), "inflightAudioFetches must be released in finally after failed cache.put");

      // Range request must return immediately without awaiting slow scheduleCachePut
      audioStore.clear();
      putGate = createDeferred();
      const rg = swAudio.dispatchFetch(audioUrl, { headers: { range: "bytes=0-3" } });
      const rgRes = await rg.responsePromise;
      assert(rgRes && rgRes.status === 206 && !audioStore.has(audioUrl), "Range /assets/audio/ fetch must return immediately via scheduleCachePut");
      putGate.resolve();
      await rg.waitUntilPromise;
      assert(audioStore.has(audioUrl), "Range scheduleCachePut must finish caching asynchronously");

      // fetchAndCacheAdhanClip and playAdhanClip on SW-controlled page must return cached:false when amli-audio-v3 is empty
      await withAlertClientEnv(
        {
          page: "settings",
          href: "https://amli.local/settings",
          navigator: { serviceWorker: { controller: { state: "activated" } } },
          state: ["alertPrefs"]
        },
        async ({ setGlobal }) => {
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });
          const emptyCaches = createMockCaches({ stateful: true });
          emptyCaches.store.set("amli-audio-v3", new Map());
          setGlobal("caches", emptyCaches.caches);
          setGlobal("fetch", async url => ({
            ok: true, status: 200, url: String(url),
            body: { cancel: async () => {} },
            clone() { return this; }
          }));
          installMockAudio(setGlobal, { onPlay: () => Promise.resolve() }, { attachToWindow: true });

          const failedPrefetch = await cacheAdhanClip("adhan_najaf");
          assert(failedPrefetch === false, `SW-controlled cacheAdhanClip must return false when amli-audio-v3 lacks entry (got ${failedPrefetch})`);
          const unverifiedPlay = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الفجر" });
          assert(unverifiedPlay.played === true && unverifiedPlay.cached === false, `SW-controlled playAdhanClip must report cached:false when amli-audio-v3 lacks entry (got ${JSON.stringify(unverifiedPlay)})`);
          stopAdhanPlayback({ silent: true, broadcast: false });

          // Once SW populates amli-audio-v3, both report cached:true
          const najafUrl = "https://amli.local/assets/audio/adhan-najaf.mp3";
          emptyCaches.store.get("amli-audio-v3").set(najafUrl, { ok: true, status: 200, url: najafUrl });
          const verifiedPlay = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الفجر" });
          assert(verifiedPlay.played === true && verifiedPlay.cached === true, `SW-controlled playAdhanClip must report cached:true when amli-audio-v3 has entry (got ${JSON.stringify(verifiedPlay)})`);
          stopAdhanPlayback({ silent: true, broadcast: false });
        }
      );
    }

    // (2) Permission-recovery (permissions.query onchange and visibilitychange) caches configured Adhan clip
    {
      const permStatus = { state: "denied", onchange: null };
      let permCaches = createMockCaches({ stateful: true });
      let fetchedPermAudio = [];
      const permDom = createMockDocument({ page: "times", hidden: true });
      permDom.doc.readyState = "complete";
      await withAlertClientEnv(
        {
          dom: permDom,
          storage: true,
          windowListeners: true,
          notification: { permission: "denied" },
          caches: permCaches.caches,
          fetch: async url => {
            fetchedPermAudio.push(String(url));
            return { ok: true, status: 200, url: String(url), clone() { return this; } };
          },
          navigator: {
            serviceWorker: { controller: null },
            permissions: { query: async () => permStatus }
          }
        },
        async ({ window: permWin }) => {
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });
          // permissions.query onchange: denied -> granted
          getNotifPermission(true);
          await flushMicrotasks();
          assert(typeof permStatus.onchange === "function", "getNotifPermission must bind permissions.query onchange");
          permStatus.state = "granted";
          permWin.Notification.permission = "granted";
          permStatus.onchange();
          await flushMicrotasks(64);
          assert(fetchedPermAudio.some(u => u.includes("adhan-najaf.mp3")), `permissions.query onchange recovery must cache default adhan_najaf (fetched=${JSON.stringify(fetchedPermAudio)})`);

          // visibilitychange recovery: denied -> granted
          fetchedPermAudio = [];
          permCaches = createMockCaches({ stateful: true });
          globalThis.caches = permCaches.caches;
          permWin.Notification.permission = "denied";
          setNotifPermissionCache("denied");
          bootPage({ page: "times", onRender() {} });
          permWin.Notification.permission = "granted";
          permDom.doc.hidden = false;
          permDom.doc.dispatch("visibilitychange");
          await flushMicrotasks(64);
          assert(fetchedPermAudio.some(u => u.includes("adhan-najaf.mp3")), `visibilitychange permission recovery must cache default adhan_najaf (fetched=${JSON.stringify(fetchedPermAudio)})`);
        }
      );
    }

    // (3) Non-SW Notification.onclose stops Adhan for non-deed Adhan alerts and is a no-op for deed/pre-alert/occasion/coalesced
    {
      const createdNotifs = [];
      let stopCalls = 0;
      await withAlertClientEnv(
        {
          storage: true,
          notification: {
            permission: "granted",
            onConstruct(title, opts) { this.title = title; this.opts = opts; createdNotifs.push(this); }
          },
          navigator: {},
          lazyHooks: { stopAdhanPlayback: () => { stopCalls++; } }
        },
        async () => {
          setNotifPermissionCache("granted");
          showPrayerNotification("صلاة الظهر — إعمالي", { data: { stationId: "dhuhr", alertKind: "adhan" } });
          assert(typeof createdNotifs[0]?.onclose === "function", "Non-SW Adhan fallback Notification must attach onclose");
          createdNotifs[0].onclose();
          assert(stopCalls === 1, `Closing non-SW Adhan Notification must call stopAdhanPlayback (stopCalls=${stopCalls})`);

          for (const nonAdhanData of [
            { stationId: "deed_9", isDeedAlert: true, alertKind: "adhan" },
            { stationId: "dhuhr-pre-10", isPreAlert: true, alertKind: "adhan" },
            { stationId: "hijri_occ_1", isHijriOccasion: true, alertKind: "adhan" },
            { stationId: "dhuhr", coalesced: true, alertKind: "adhan" },
            { stationId: "shuruq", alertKind: "prayer" }
          ]) {
            const prevLen = createdNotifs.length;
            showPrayerNotification("تنبيه — إعمالي", { data: nonAdhanData });
            assert(createdNotifs.length === prevLen + 1 && createdNotifs[prevLen].onclose === null, `Non-SW non-Adhan/deed/coalesced Notification must NOT attach onclose (data=${JSON.stringify(nonAdhanData)})`);
          }
        }
      );
    }

    // (4) Deferred SW_ACTIVATED reload during local Adhan playback + flush on onended and stopAdhanPlayback
    {
      let reloadCalls = 0;
      let lastAdhanAudio = null;
      const mockSw = createMockServiceWorker({ controller: { state: "activated" }, withListeners: true });
      await withAlertClientEnv(
        {
          page: "times",
          storage: true,
          sessionStorage: true,
          windowListeners: true,
          window: { location: { reload() { reloadCalls++; } } },
          navigator: { serviceWorker: mockSw },
          coreHooks: Object.keys(coreHooks),
          cleanup: () => stopAdhanPlayback({ silent: true, broadcast: false })
        },
        async ({ setGlobal, sessionStorage }) => {
          await import("../../assets/js/core-app.js?r62swreload=1");
          assert(mockSw.listenerCount("message") > 0, "core-app.js must bind navigator.serviceWorker message listener");
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });
          installMockAudio(setGlobal, {
            onCreate: a => { lastAdhanAudio = a; },
            onPlay: () => Promise.resolve()
          }, { attachToWindow: true });

          // Start local Adhan playback, fire SW_ACTIVATED -> reload must be deferred
          await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الفجر" });
          assert(isAdhanPlaying() === true, "Local Adhan must be playing before SW_ACTIVATED");
          mockSw.dispatch("message", { data: { type: "SW_ACTIVATED", version: "152" } });
          assert(reloadCalls === 0, `SW_ACTIVATED during local Adhan must defer reload (reloadCalls=${reloadCalls})`);

          // Finishing playback via onended must clear lease and flush deferred reload
          lastAdhanAudio.onended();
          assert(reloadCalls === 1 && readAdhanLease() === null, `onended must clear lease and flush deferred SW reload (reloadCalls=${reloadCalls})`);

          // Also verify flush on manual stopAdhanPlayback (fresh module instance for clean _swReload flag)
          reloadCalls = 0;
          sessionStorage.clear();
          mockSw.listeners.clear();
          await import("../../assets/js/core-app.js?r62swreload=2");
          await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الظهر" });
          mockSw.dispatch("message", { data: { type: "SW_ACTIVATED", version: "153" } });
          assert(reloadCalls === 0, "Second SW_ACTIVATED during local Adhan must also defer reload");
          stopAdhanPlayback({ silent: true, broadcast: false });
          assert(reloadCalls === 1, `stopAdhanPlayback must flush deferred SW reload (reloadCalls=${reloadCalls})`);
        }
      );
    }

    // (5) pagehide clears ADHAN_LEASE_KEY only when owned by ADHAN_TAB_ID
    {
      const phDom = createMockDocument({ page: "times", hidden: false });
      phDom.doc.readyState = "complete";
      await withAlertClientEnv(
        {
          dom: phDom,
          storage: true,
          windowListeners: true
        },
        async ({ window: phWin }) => {
          bootPage({ page: "times", onRender() {} });
          assert(phWin.listenerCount("pagehide") > 0, "bootPage must bind window pagehide listener");
          // Owned by this tab -> cleared on pagehide
          writeAdhanLease({ tabId: coreHooks.adhanTabId, playbackId: "owned-1", label: "صلاة الفجر" });
          phWin.dispatch("pagehide");
          assert(readAdhanLease() === null, "pagehide must clear ADHAN_LEASE_KEY when owned by ADHAN_TAB_ID");
          // Owned by another tab -> preserved on pagehide
          writeAdhanLease({ tabId: "remote-other-tab", playbackId: "remote-2", label: "صلاة الفجر" });
          phWin.dispatch("pagehide");
          assert(readAdhanLease()?.tabId === "remote-other-tab", "pagehide must NOT clear ADHAN_LEASE_KEY owned by another tab");
          writeAdhanLease(null);
        }
      );
    }

    // (6) handleRemoteAdhanPlaying & _onAdhanBus generation + live remote lease guard
    await withAlertClientEnv(
      {
        page: "library",
        href: "https://amli.local/library",
        navigator: { serviceWorker: createMockServiceWorker({ controller: null }) },
        state: ["alertPrefs"]
      },
      async () => {
        stopAdhanPlayback({ silent: true, broadcast: false });
        // No lease -> must NOT show banner
        writeAdhanLease(null);
        handleRemoteAdhanPlaying({ label: "صلاة الفجر", stationName: "صلاة الفجر", playbackId: "no-lease" });
        const banner = globalThis.document.getElementById("adhanBanner");
        assert(!banner || banner.hidden === true, "handleRemoteAdhanPlaying with no live lease must NOT mount #adhanBanner");

        // Own-tab lease -> must NOT treat as remote
        writeAdhanLease({ tabId: coreHooks.adhanTabId, playbackId: "self-1", label: "صلاة الفجر" });
        handleRemoteAdhanPlaying({ label: "صلاة الفجر", playbackId: "self-1" });
        assert(!banner || banner.hidden === true, "handleRemoteAdhanPlaying with own ADHAN_TAB_ID lease must NOT mount #adhanBanner");

        // Stale generation (simulating STOP_ADHAN arriving before lazy load resolved) -> must NOT show banner
        writeAdhanLease({ tabId: "remote-tab-x", playbackId: "rem-gen", label: "صلاة المغرب" });
        const staleGen = (lazyHooks._adhanGen || 0) - 1;
        handleRemoteAdhanPlaying({ label: "صلاة المغرب", playbackId: "rem-gen", generation: staleGen });
        assert(!banner || banner.hidden === true, "handleRemoteAdhanPlaying with stale generation must NOT mount #adhanBanner");

        // Mismatched playbackId -> must NOT show banner
        handleRemoteAdhanPlaying({ label: "صلاة المغرب", playbackId: "old-playback-id", generation: lazyHooks._adhanGen });
        assert(!banner || banner.hidden === true, "handleRemoteAdhanPlaying with mismatched playbackId must NOT mount #adhanBanner");
        writeAdhanLease(null);
      }
    );

    // (7) prefs.enabled === false gates resolveStationSoundMode and handlePlayAdhanTrigger
    {
      const disabledPrefs = normalizeAlertPrefs({ enabled: false, soundMode: "adhan_najaf", stationSoundModes: { fajr: "adhan_hijaz" } });
      assert(resolveStationSoundMode("fajr", disabledPrefs) === "off", "resolveStationSoundMode must return 'off' when prefs.enabled === false");
      assert(resolveStationSoundMode("shuruq", disabledPrefs) === "off", "resolveStationSoundMode must return 'off' for non-adhan station when prefs.enabled === false");
      await withPatched(state, { alertPrefs: disabledPrefs }, async () => {
        const trigRes = await handlePlayAdhanTrigger("fajr", "صلاة الفجر", { fromUserGesture: true });
        assert(trigRes.played === false && trigRes.reason === "muted", `handlePlayAdhanTrigger must return muted when prefs.enabled === false (got ${JSON.stringify(trigRes)})`);
      });
    }

    // (8) sw.js notificationclose with data.coalesced === true must NOT call broadcastStopAdhan()
    {
      const coalActions = [];
      const coalSw = loadSwSandbox(SW_SOURCE, {
        origin: "https://amli.example",
        clients: [createMockSwClient("https://amli.example/", coalActions, { navPrefix: "nav:" })]
      });
      await coalSw.dispatchEvent("notificationclose", {
        notification: { data: { stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan", coalesced: true } }
      });
      assert(coalActions.length === 0, `notificationclose with data.coalesced===true must NOT broadcast STOP_ADHAN (actions=${JSON.stringify(coalActions)})`);
    }

  }

  // (9) Notification & Adhan Reliability: Solutions 1, 2, 3 regression suite
  {
    // (9a) Sol 1: Same-bucket re-subscribe after Day-60 prune increments subscriber_count; 2nd subscriber unsubscribe does not wipe bucket schedules
    const s1Fix = await createWorkerD1Fixture({ useRawServiceAccount: true, initSchema: true });
    resetFcmTokenCache();
    let s1TokSeq = 0;
    const s1ReqBase = {
      coords: BAGHDAD_COORDS,
      timezone: BAGHDAD_TZ,
      calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
      hijriOffset: 0,
      alertPrefs: normalizeAlertPrefs({ enabled: true, fajr: true, dhuhr: false, asr: false, maghrib: false, isha: false }),
      subscription: s1Fix.makeSub("s1-a", { keys: { p256dh: "p", auth: "a" } })
    };
    const postS1Sub = async (extra = {}) => (await s1Fix.postSubscribe({ ...s1ReqBase, ...extra })).json();
    let subA, subB;
    await s1Fix.withFcmFetch(
      { strictThis: false, accessToken: "ya29.s1", onFcmReg: () => jsonResponse({ token: `tok-s1-${++s1TokSeq}` }) },
      async () => {
        subA = await postS1Sub();
        subB = await postS1Sub({ subscription: s1Fix.makeSub("s1-b", { keys: { p256dh: "p2", auth: "a2" } }) });
        const s1Count = () => s1Fix.db.buckets.get(subA.bucketId)?.subscriber_count;
        assert(subA.ok && subB.ok && subA.bucketId === subB.bucketId && s1Count() === 2, `Two subscribers in same bucket must yield subscriber_count=2 (got ${s1Count()})`);
        // Simulate Day-60 prune of subA's row while subB stays active (count drops to 1)
        const hashA = await hashSubscriberToken(serviceAccountObj.private_key, subA.fcmToken);
        s1Fix.db.db.prepare("DELETE FROM push_bucket_subscribers WHERE bucket_id = ? AND subscriber_hash = ?").run(subA.bucketId, hashA);
        s1Fix.db.db.prepare("UPDATE push_buckets SET subscriber_count = 1 WHERE bucket_id = ?").run(subA.bucketId);
        // subA returns with previousBucketId === bucketId (same-bucket re-subscribe after prune)
        const subARe = await postS1Sub({ fcmToken: subA.fcmToken, previousBucketId: subA.bucketId, previousBucketProof: subA.bucketProof, previousTopics: subA.topics });
        assert(subARe.ok && s1Count() === 2, `Same-bucket re-subscribe after Day-60 prune must increment subscriber_count back to 2 (got ${s1Count()})`);
        // Now subB unsubscribes -> subscriber_count must drop to 1 (NOT 0) and pending schedules must survive!
        const unsubB = await (await s1Fix.postUnsubscribe({ fcmToken: subB.fcmToken, bucketId: subB.bucketId, bucketProof: subB.bucketProof, topics: subB.topics })).json();
        const remainingPending = s1Fix.getPendingCount(subA.bucketId);
        assert(unsubB.ok && s1Count() === 1 && remainingPending > 0, `Unsubscribing subB after subA same-bucket recovery must keep subscriber_count=1 and preserve pending schedules (count=${s1Count()}, pending=${remainingPending})`);
      }
    );
    // Warm topic sync with malformed rel.topics (absent) must fall back to stale-topic sweep
    resetFcmTokenCache();
    const staleFcm = createMockFcmFetch({ strictThis: false, accessToken: "ya29.s1-stale", onIidInfo: () => jsonResponse({ rel: {} }) });
    await s1Fix.withFcmFetch(staleFcm, async () => {
      const staleRes = await postS1Sub({ fcmToken: subA.fcmToken, previousBucketId: subA.bucketId, previousBucketProof: subA.bucketProof, previousTopics: [], forceTopicSync: true });
      assert(staleRes.ok && staleFcm.removedTopics.length > 0, `Malformed IID rel.topics (absent) during warm sync must fall back to stale-topic sweep (removed=${staleFcm.removedTopics.length})`);
    });

    // (9b) Sol 1: SW handlePushSubscriptionChange sends previousFcmToken, aborts & unsubscribes on concurrent CLEAR_PUSH_CONTEXT, and persists partial failure on network throw
    {
      const seenBodies = [];
      const unsubCalls = [];
      let passIdx = 0;
      await runSwRotationTable([
        {
          scenario: {
            clientId: "c-race",
            initialContext: { fcmToken: "tok-rot-prev", bucketId: "b-rot-race", bucketProof: "proof-prev", topics: ["amli_b-rot-race_subh"] },
            newSubEndpoint: "https://fcm.googleapis.com/fcm/send/race-new",
            fetchImpl: async (url, init, sw) => {
              const u = String(url), body = JSON.parse(init.body || "{}");
              if (u.endsWith("/api/push/subscribe")) {
                seenBodies.push(body);
                await sw.dispatchEvent("message", { data: { type: "CLEAR_PUSH_CONTEXT" } });
                return jsonResponse({ ok: true, fcmToken: "tok-rot-muted-new", bucketId: "b-rot-race", bucketProof: "proof-rot-race", topics: ["amli_b-rot-race_subh"], syncComplete: true });
              }
              if (u.endsWith("/api/push/unsubscribe")) { unsubCalls.push(body); return jsonResponse({ ok: true }); }
              return jsonResponse({ ok: false }, 404);
            }
          },
          check: ({ savedCtx, msgs }) => {
            assert(seenBodies.length === 1 && seenBodies[0].previousFcmToken === "tok-rot-prev", `SW handlePushSubscriptionChange must send previousFcmToken on pass 0 (got ${JSON.stringify(seenBodies[0])})`);
            assert(!savedCtx && !msgs.some(m => m.type === "PUSH_SUBSCRIPTION_ROTATED") && unsubCalls.length === 1 && unsubCalls[0].fcmToken === "tok-rot-muted-new", `Concurrent CLEAR_PUSH_CONTEXT during SW rotation must block persistence/broadcast and best-effort unsubscribe rotated token (ctx=${Boolean(savedCtx)}, msgs=${JSON.stringify(msgs)}, unsubs=${JSON.stringify(unsubCalls)})`);
          }
        },
        {
          scenario: {
            clientId: "c-net",
            initialContext: { fcmToken: "tok-rot-net-old", bucketId: "b-rot-net", bucketProof: "proof-net-old", topics: ["t-old"] },
            newSubEndpoint: "https://fcm.googleapis.com/fcm/send/net-new",
            fetchImpl: async url => {
              if (String(url).endsWith("/api/push/subscribe")) {
                if (++passIdx === 1) return jsonResponse({ ok: true, fcmToken: "tok-rot-net", bucketId: "b-rot-net", bucketProof: "proof-net", appliedTopics: ["t-1"], pendingAddTopics: ["t-2"], syncComplete: false });
                throw new Error("Simulated offline network rejection");
              }
              return jsonResponse({ ok: false }, 404);
            }
          },
          check: ({ savedCtx }) => assert(savedCtx?.fcmToken === "tok-rot-net" && savedCtx.syncComplete === false && Array.isArray(savedCtx.topics) && savedCtx.topics[0] === "t-1", `Network rejection on SW rotation continuation pass must persist partial failure state (got ${JSON.stringify(savedCtx)})`)
        }
      ]);
    }

    // (9c) Sol 2: Hidden-tab resume & BFCache restore barrier against Cache Storage; preserves PR #793 unfired timed deed delivery & generation guard
    {
      const resumeNow = new Date("2026-12-25T05:43:00+03:00");
      const swTag = "2026-12-25-dhuhr";
      await withSwHydrationEnv(
        { swCacheData: { [swTag]: true }, cloneWindow: true },
        async ({ shown: resumeShown, armMatchBarrier }) => {
          // 1. Tab hidden -> visible while SW fired dhuhr 90s ago (between 12s and 5m) and postMessage dropped
          onForegroundLifecycle("hidden", resumeNow);
          const unlockRead = armMatchBarrier();
          onForegroundLifecycle("visible", resumeNow);
          const dhuhrSwFired = { id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-12-25T05:41:30+03:00") };
          const unfiredDeed = { id: "deed_9", deedId: 9, slotKey: "0541", name: "دعاء الصباح", time: new Date("2026-12-25T05:41:30+03:00"), alertKind: "dua", url: "/aml?id=9", isDeedAlert: true };
          checkStationNotifications(resumeNow, [], [dhuhrSwFired, unfiredDeed], { isColdHydration: false });
          // Before Cache Storage resolves, neither must fire prematurely
          assert(resumeShown.length === 0, `checkStationNotifications must wait for resume SW cache hydration barrier (shown=${resumeShown.length})`);
          unlockRead();
          await sleepReal(25);
          assert(resumeShown.length === 1 && resumeShown[0].opts?.tag === "2026-12-25-deed-9-0541" && state.firedToday[swTag] === true, `Resume hydration barrier must suppress SW-fired dhuhr (0 dupes) while still delivering unfired timed deed past 12s (PR #793) (shown=${JSON.stringify(resumeShown.map(n => n.opts?.tag))})`);

          // 2. BFCache restore ("bfcache") must also hydrate SW cache before firing
          resumeShown.length = 0;
          state.firedToday = {};
          onForegroundLifecycle("bfcache", resumeNow);
          checkStationNotifications(resumeNow, [], [dhuhrSwFired], { isColdHydration: false });
          await sleepReal(25);
          assert(resumeShown.length === 0 && state.firedToday[swTag] === true, `BFCache restore must gate checkStationNotifications on SW cache hydration and emit 0 duplicates (shown=${resumeShown.length})`);

          // 3. Rapid hide-show generation guard discards stale in-flight hydration callback (must not dispatch queued notification)
          resumeShown.length = 0;
          state.firedToday = {};
          onForegroundLifecycle("hidden", resumeNow);
          const unlockStale = armMatchBarrier();
          onForegroundLifecycle("visible", resumeNow);
          checkStationNotifications(resumeNow, [], [unfiredDeed], { isColdHydration: false });
          onForegroundLifecycle("hidden", resumeNow);
          unlockStale();
          await sleepReal(20);
          assert(resumeShown.length === 0, `Stale in-flight resume hydration discarded after rapid hide must not fire queued notification (shown=${resumeShown.length})`);
        }
      );
    }

    // (9d) Sol 3: assets/js/timed-deeds-manifest.js parity, import isolation, and empty state.data includesTimedDeeds:true
    {
      const workerTimedManifest = JSON.parse(readText("worker/timed-deeds-manifest.json"));
      assert(Object.isFrozen(STANDALONE_TIMED_DEEDS) && STANDALONE_TIMED_DEEDS.length === workerTimedManifest.length && STANDALONE_TIMED_DEEDS.every((it, idx) => Number(it.id) === Number(workerTimedManifest[idx].id)), `assets/js/timed-deeds-manifest.js must export frozen ${workerTimedManifest.length}-item STANDALONE_TIMED_DEEDS matching worker/timed-deeds-manifest.json (got ${STANDALONE_TIMED_DEEDS.length})`);
      runSourceChecks(assert, [
        { file: "assets/js/core-app.js", forbidden: ["timed-deeds-manifest"], message: "timed-deeds-manifest.js must NOT be imported by core-app.js" },
        { file: "assets/js/astro-engine.js", forbidden: ["timed-deeds-manifest"], message: "timed-deeds-manifest.js must NOT be imported by astro-engine.js" },
        { file: "assets/js/alert-sync.js", required: ["timed-deeds-manifest.js"], message: "timed-deeds-manifest.js must be imported by lazy alert-sync.js" },
        { file: "sw.js", required: ["./assets/js/timed-deeds-manifest.min.js"], message: "timed-deeds-manifest.min.js must be precached in sw.js" }
      ]);
      await withPatched(state, {
        data: [],
        coords: BAGHDAD_COORDS,
        location: { lat: BAGHDAD_COORDS.lat, lng: BAGHDAD_COORDS.lng, tz: BAGHDAD_TZ, name: "بغداد" },
        alertPrefs: normalizeAlertPrefs({ enabled: true, extraStations: true, nawafil: true, nightPrayer: true })
      }, () => {
        const sched = AstroEngine.computeDaySchedule(new Date("2026-12-25T10:00:00+03:00"), BAGHDAD_COORDS, BAGHDAD_TZ, PrayerTiming.DEFAULT_TIMING_SETTINGS, 0);
        const swPayload = buildSwSchedulePayload(new Date("2026-12-25T10:00:00+03:00"), sched.stations);
        const hasStandaloneDeed = swPayload.stations.some(s => s.alertKind === "dua" && String(s.id || "").startsWith("deed_"));
        assert(swPayload.includesTimedDeeds === true && hasStandaloneDeed, `buildSwSchedulePayload with empty state.data must resolve standalone timed deeds from timed-deeds-manifest.js and set includesTimedDeeds:true (includes=${swPayload.includesTimedDeeds}, hasDeed=${hasStandaloneDeed})`);
      });
    }

  }

  // (9e) Round 70: SW rotation liveCtx merge/drift, silent coalesced click & mute guards, and passive alert boundaries
  {
    // 1. SW rotation drift, HTTP 502 partial failure, and concurrent disable abort
    const unsubDisabled = [];
    await runSwRotationTable([
      {
        scenario: {
          clientId: "c-drift",
          evalSuffix: ";({ handlePushSubscriptionChange, handleIncomingPush });",
          initialContext: { fcmToken: "tok-old", bucketId: "b-old", bucketProof: "proof-old", sig: "sig-pre", timezone: BAGHDAD_TZ, cityLabel: "بغداد", hijriOffset: 0, fastRecommended: false },
          newSubEndpoint: "https://fcm.googleapis.com/fcm/send/drift-new",
          oldSubscription: undefined,
          fetchImpl: async (url, _init, sw) => {
            if (!String(url).endsWith("/api/push/subscribe")) return jsonResponse({ ok: false }, 404);
            await sw.dispatchEvent("message", { data: { type: "SYNC_PUSH_CONTEXT", context: { fcmToken: "tok-old", bucketId: "b-live", bucketProof: "proof-live", sig: "sig-live-new", coords: { lat: 32.0, lng: 44.33 }, timezone: BAGHDAD_TZ, cityLabel: "النجف", hijriOffset: 0, calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS, alertPrefs: normalizeAlertPrefs({ enabled: true }), fastRecommended: true } } });
            return jsonResponse({ ok: true, fcmToken: "tok-rot-drifted", bucketId: "b-old", bucketProof: "proof-old", topics: ["amli_b-old_subh"], syncComplete: true });
          }
        },
        check: async ({ sw, savedCtx, rotatedMsg }) => {
          match(savedCtx, { cityLabel: "النجف", fastRecommended: true, fcmToken: "tok-rot-drifted", syncComplete: false, sig: "", updatedAt: 0 }, "Drifted SW rotation savedCtx");
          assert(rotatedMsg?.syncComplete === false && rotatedMsg?.sig === "" && rotatedMsg?.updatedAt === 0 && rotatedMsg?.appliedTopics?.[0] === "amli_b-old_subh", `Drifted SW rotation msg mismatch: ${JSON.stringify(rotatedMsg)}`);
          const recShown = await sw.result.handleIncomingPush({ json: () => ({ stationId: "imsak", stationName: "الإمساك", fastingType: "recommended", fireAtUtc: Date.now(), tag: "2027-02-09-imsak-rec-drift" }) });
          eq(recShown, true, "Post-rotation handleIncomingPush must honor live fastRecommended:true");
        }
      },
      {
        scenario: {
          clientId: "c-502",
          initialContext: { fcmToken: "tok-502-old", bucketId: "b-stale-502", bucketProof: "proof-stale-502", sig: "sig-502-stale", timezone: BAGHDAD_TZ, cityLabel: "بغداد", alertPrefs: normalizeAlertPrefs({ enabled: true, asr: true }), fastRecommended: false },
          newSubEndpoint: "https://fcm.googleapis.com/fcm/send/502-new",
          oldSubscription: undefined,
          fetchImpl: async (url, _init, sw) => {
            if (!String(url).endsWith("/api/push/subscribe")) return jsonResponse({ ok: false }, 404);
            await sw.dispatchEvent("message", { data: { type: "SYNC_PUSH_CONTEXT", context: { fcmToken: "tok-502-old", bucketId: "b-live-502", bucketProof: "proof-live-502", sig: "sig-502-live", coords: { lat: 32.0, lng: 44.33 }, timezone: BAGHDAD_TZ, cityLabel: "كربلاء", calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS, alertPrefs: normalizeAlertPrefs({ enabled: true, asr: false }), fastRecommended: true } } });
            return jsonResponse({ ok: false, fcmToken: "tok-502-partial", appliedTopics: ["t-502-a"] }, 502);
          }
        },
        check: ({ savedCtx }) => match(savedCtx, {
          cityLabel: "كربلاء", alertPrefs: p => p?.asr === false, bucketId: "b-live-502", bucketProof: "proof-live-502",
          fcmToken: "tok-502-partial", syncComplete: false, topics: t => t?.[0] === "t-502-a"
        }, "HTTP 502 partial rotation failure must preserve liveCtx user fields and live bucket metadata")
      },
      {
        scenario: {
          clientId: "c-dis",
          initialContext: { timezone: BAGHDAD_TZ },
          newSubEndpoint: "https://fcm.googleapis.com/fcm/send/dis-new",
          oldSubscription: undefined,
          fetchImpl: async (url, init, sw) => {
            if (String(url).endsWith("/api/push/subscribe")) {
              await sw.dispatchEvent("message", { data: { type: "SYNC_PUSH_CONTEXT", context: { coords: BAGHDAD_COORDS, timezone: BAGHDAD_TZ, alertPrefs: normalizeAlertPrefs({ enabled: false }) } } });
              return jsonResponse({ ok: true, fcmToken: "tok-dis-new", bucketId: "b-dis", bucketProof: "p-dis", topics: ["t-dis"], syncComplete: true });
            }
            if (String(url).endsWith("/api/push/unsubscribe")) { unsubDisabled.push(JSON.parse(init.body || "{}")); return jsonResponse({ ok: true }); }
            return jsonResponse({ ok: false }, 404);
          }
        },
        check: ({ result, msgs }) => assert(result === false && unsubDisabled.length === 1 && unsubDisabled[0].fcmToken === "tok-dis-new" && msgs.length === 0, `Concurrent alertPrefs.enabled:false during rotation must abort and unsubscribe rotated token (res=${result}, unsub=${JSON.stringify(unsubDisabled)})`)
      }
    ]);

    // 2. Silent coalesced click guards, mixed-case excused muting, client handlePlayAdhanTrigger guards, and live Adhan click parity
    const openedUrls = [];
    const navUrls = [];
    const clickSw = createSwPushScenario({
      clientIds: [{ id: "c-click", url: "https://amli.example/settings", navigate: async (u) => { navUrls.push(u); return null; } }],
      openWindow: async (u) => { openedUrls.push(u); },
      evalSuffix: ";({ handleIncomingPush, resolvePushMuteReason });"
    });
    const clickCache = await clickSw.store.caches.open("amli-alerts-v2");
    await clickCache.put("https://amli.example/__prayer_schedule__.json", jsonResponse({
      enabled: true,
      excusedPauseActive: true,
      alertPrefs: normalizeAlertPrefs({ enabled: true, asr: false })
    }));
    const mixedExcused = clickSw.result.resolvePushMuteReason({
      stationId: "Dhuhr",
      baseStationId: "Dhuhr",
      isPreAlert: false,
      isHijriOccasion: false,
      preAlertMinutes: 0,
      fastingType: "",
      targetTimeMs: Date.now(),
      fallbackDatePrefix: "2027-02-09",
      hasDeedsPayload: false,
      schedule: { enabled: true, excusedPauseActive: true, alertPrefs: normalizeAlertPrefs({ enabled: true }) },
      pushCtx: null
    });
    assert(mixedExcused?.extraData?.excusedMuted === true, `resolvePushMuteReason must normalize mixed-case baseStationId "Dhuhr" for EXCUSED_MUTE_STATION_IDS (got ${JSON.stringify(mixedExcused)})`);
    const clickMsgs = clickSw.clientMsgs.get("c-click") || [];
    for (const suppressedData of [
      { stationId: "dhuhr", stationName: "صلاة الظهر", coalesced: true, excusedMuted: true, url: "/?playAdhan=dhuhr" },
      { stationId: "asr", stationName: "صلاة العصر", coalesced: true, prefMuted: true, url: "/?playAdhan=asr" },
      { stationId: "maghrib", stationName: "صلاة المغرب", coalesced: true, url: "/?playAdhan=maghrib" }
    ]) {
      navUrls.length = 0;
      await clickSw.dispatchEvent("notificationclick", {
        action: "",
        notification: { data: suppressedData, close() {} }
      });
      assert(!clickMsgs.some(m => m.type === "PLAY_ADHAN") && navUrls.length === 1 && !navUrls[0].includes("playAdhan"), `Suppressed coalesced click must post zero PLAY_ADHAN and strip playAdhan from URL (data=${JSON.stringify(suppressedData)}, nav=${JSON.stringify(navUrls)}, msgs=${JSON.stringify(clickMsgs)})`);
    }
    navUrls.length = 0;
    await clickSw.dispatchEvent("notificationclick", {
      action: "",
      notification: { data: { stationId: "deed_42", coalesced: true, isDeedAlert: true, url: "/aml?id=42" }, close() {} }
    });
    assert(navUrls.length === 1 && navUrls[0].endsWith("/aml?id=42"), `Coalesced deed notification click must preserve /aml?id=42 route (nav=${JSON.stringify(navUrls)})`);
    // Live unmuted obligatory prayer click still posts PLAY_ADHAN with fromUserGesture:true
    const liveClickSw = createSwPushScenario({ clientIds: [{ id: "c-live", url: "https://amli.example/" }] });
    await liveClickSw.dispatchEvent("notificationclick", {
      action: "",
      notification: { data: { stationId: "dhuhr", stationName: "صلاة الظهر", alertKind: "adhan", url: "/?playAdhan=dhuhr" }, close() {} }
    });
    const liveClickMsgs = liveClickSw.clientMsgs.get("c-live") || [];
    assert(liveClickMsgs.some(m => m.type === "PLAY_ADHAN" && m.prayerId === "dhuhr" && m.fromUserGesture === true), `Live unmuted Dhuhr click must still post PLAY_ADHAN with fromUserGesture:true (msgs=${JSON.stringify(liveClickMsgs)})`);
    // Client handlePlayAdhanTrigger per-prayer mute & excused pause guards
    const assertMutedTrigger = async (id, label, extra = {}, ctx = "") => {
      const r = await handlePlayAdhanTrigger(id, label, { fromUserGesture: true, ...extra });
      assert(r.played === false && r.reason === "muted", `handlePlayAdhanTrigger must block ${ctx || id} (got ${JSON.stringify(r)})`);
    };
    await withPatched(state, { alertPrefs: normalizeAlertPrefs({ enabled: true, asr: false, dhuhr: true, soundMode: "soft" }), excusedPauseActive: false }, async () => {
      await assertMutedTrigger("asr", "صلاة العصر", {}, "per-prayer muted asr");
      await withPatched(coreHooks, { getEffectiveAlertPrefs: () => ({ ...normalizeAlertPrefs({ enabled: true, asr: false, soundMode: "soft" }), fajr: false }) }, async () => {
        await assertMutedTrigger("subh", "صلاة الصبح", {}, "per-prayer muted subh");
        await assertMutedTrigger("fajr", "صلاة الفجر", {}, "per-prayer muted fajr");
      });
    });
    await withPatched(state, { alertPrefs: normalizeAlertPrefs({ enabled: true, dhuhr: true, imsak: true, soundMode: "soft" }), excusedPauseActive: true }, async () => {
      await assertMutedTrigger("Dhuhr", "صلاة الظهر", {}, "excused-muted Dhuhr");
      await assertMutedTrigger("imsak", "الإمساك", { fastingType: "obligatory" }, "excused-muted imsak");
    });

    // 3. Passive alert boundary collector: Baghdad Ramadan Imsak (2027-02-09), Shuruq, Nawafil (default + showAsrFadila/showIshaOpt), base.nextFajr, src.nextBase
    const bagPab = (now, prefs, extra = {}) => coreHooks._pab(now, prefs, {
      coords: BAGHDAD_COORDS,
      calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS,
      timeZone: BAGHDAD_TZ,
      ...extra
    });
    const ramadanDay = new Date("2027-02-09T03:00:00+03:00");
    const bagSched = PrayerTiming.computeDaySchedule(BAGHDAD_COORDS, ramadanDay, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const expectedImsak = computeImsakStart(bagSched.pt);
    const imsakPab = bagPab(new Date(bagSched.pt.fajr.getTime() - 20 * 60000), normalizeAlertPrefs({ enabled: true, imsak: true, preAlertMinutes: 0 }));
    assert(imsakPab.boundaryMs === expectedImsak.getTime(), `Passive boundary at fajr-20m must wake at Imsak (${expectedImsak.toISOString()}), got ${new Date(imsakPab.boundaryMs).toISOString()}`);
    const expectedShuruq = computeShuruqStart(bagSched.pt);
    const shuruqPab = bagPab(new Date(bagSched.pt.sunrise.getTime() + 6 * 60000), normalizeAlertPrefs({ enabled: true, shuruq: true, preAlertMinutes: 0 }));
    assert(shuruqPab.boundaryMs === expectedShuruq.getTime(), `Passive boundary at sunrise+6m with shuruq:true must wake at computeShuruqStart (${expectedShuruq.toISOString()}), got ${new Date(shuruqPab.boundaryMs).toISOString()}`);
    const nawafilPrefs = normalizeAlertPrefs({ enabled: true, nawafil: true, hijriOccasions: false, extraStations: false, preAlertMinutes: 0 });
    for (const [showAsrFadila, showIshaOpt] of [[false, false], [true, true]]) {
      const expectedN = computeNafilahStartTimes({ dayPt: bagSched.pt, eveningPt: bagSched.pt, eveningSunnah: bagSched.sunnah, showAsrFadila, showIshaOpt });
      for (const key of NAWAFIL_ALERT_STATION_IDS) {
        const targetDt = expectedN[key];
        const probe = bagPab(new Date(targetDt.getTime() - 60000), nawafilPrefs, { showAsrFadila, showIshaOpt });
        assert(probe.boundaryMs === targetDt.getTime(), `Passive boundary for ${key} (asrFadila=${showAsrFadila}, ishaOpt=${showIshaOpt}) must match computeNafilahStartTimes (${targetDt.toISOString()}, got ${new Date(probe.boundaryMs).toISOString()})`);
        const catchupProbe = bagPab(new Date(targetDt.getTime() + 2 * 60000), nawafilPrefs, { showAsrFadila, showIshaOpt });
        assert(catchupProbe.catchupDue === true, `Passive boundary for ${key} (asrFadila=${showAsrFadila}, ishaOpt=${showIshaOpt}) must set catchupDue=true within ALERT_CATCHUP_MS`);
      }
      const ghufaylaTarget = expectedN.ghufayla;
      const ghufaylaProbe = bagPab(new Date(ghufaylaTarget.getTime() - 60000), nawafilPrefs, { showAsrFadila, showIshaOpt });
      assert(ghufaylaProbe.boundaryMs !== ghufaylaTarget.getTime(), `Non-alertable ghufayla must be excluded from passive nawafil boundaries (got ${new Date(ghufaylaProbe.boundaryMs).toISOString()})`);
    }
    // R81A: Explicit iftar (even if maghrib is disabled), combined asr/isha starts, ongoingNight pre-Fajr layl & pre-alert, and standalone deed allowCatchup:false
    {
      const iftarOnlyPrefs = { enabled: true, fajr: false, dhuhr: false, asr: false, maghrib: false, isha: false, imsak: false, shuruq: false, iftar: true, nightPrayer: false, nawafil: false, extraStations: false, hijriOccasions: false, preAlertMinutes: 0 };
      const iftarEntries = collectPassiveAlertTimestamps({ pt: bagSched.pt, sunnah: bagSched.sunnah, prefs: iftarOnlyPrefs, includeOccasions: false });
      assert(iftarEntries.some(e => e.ts === bagSched.pt.maghrib.getTime() && e.includePre === true && e.allowCatchup === true), "collectPassiveAlertTimestamps must push pt.maghrib when iftar is enabled even if maghrib is disabled");

      const asrIshaOnlyPrefs = { enabled: true, fajr: false, dhuhr: false, asr: true, maghrib: false, isha: true, imsak: false, shuruq: false, iftar: false, nightPrayer: false, nawafil: false, extraStations: false, hijriOccasions: false, preAlertMinutes: 0 };
      const combinedEntries = collectPassiveAlertTimestamps({ pt: bagSched.pt, sunnah: bagSched.sunnah, prefs: asrIshaOnlyPrefs, showAsrFadila: false, showIshaOpt: false, includeOccasions: false });
      assert(combinedEntries.some(e => e.ts === bagSched.pt.dhuhr.getTime()) && combinedEntries.some(e => e.ts === bagSched.pt.maghrib.getTime()) && !combinedEntries.some(e => e.ts === bagSched.pt.asr.getTime()) && !combinedEntries.some(e => e.ts === bagSched.pt.isha.getTime()), "collectPassiveAlertTimestamps must resolve combined asr->dhuhr and isha->maghrib when showAsrFadila/showIshaOpt are false");
      const splitEntries = collectPassiveAlertTimestamps({ pt: bagSched.pt, sunnah: bagSched.sunnah, prefs: asrIshaOnlyPrefs, showAsrFadila: true, showIshaOpt: true, includeOccasions: false });
      assert(splitEntries.some(e => e.ts === bagSched.pt.asr.getTime()) && splitEntries.some(e => e.ts === bagSched.pt.isha.getTime()), "collectPassiveAlertTimestamps must use pt.asr and pt.isha when showAsrFadila/showIshaOpt are true");

      // Post-midnight ongoingNight.nightPrayer in Madrid (2026-06-21) via computePassiveAlertBoundary coords branch
      const madridCoords = { lat: 40.4168, lng: -3.7038 };
      const madridTz = "Europe/Madrid";
      const madridPreFajr = new Date("2026-06-21T01:00:00+02:00");
      const madridSched = PrayerTiming.computeDaySchedule(madridCoords, madridPreFajr, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: madridTz });
      const ongoingLaylMs = madridSched.ongoingNight?.nightPrayer?.getTime();
      assert(Number.isFinite(ongoingLaylMs), "Madrid 2026-06-21 must have valid ongoingNight.nightPrayer");
      const laylPrePrefs = normalizeAlertPrefs({ enabled: true, nightPrayer: true, hijriOccasions: false, extraStations: false, preAlertMinutes: 15 });
      const laylUpcoming = coreHooks._pab(new Date(ongoingLaylMs - 20 * 60000), laylPrePrefs, { coords: madridCoords, calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS, timeZone: madridTz });
      assert(laylUpcoming.boundaryMs === ongoingLaylMs - 15 * 60000, `Secondary coords passive boundary must wake at ongoingNight layl-pre-15 (${new Date(ongoingLaylMs - 15 * 60000).toISOString()}, got ${new Date(laylUpcoming.boundaryMs).toISOString()})`);
      const laylCatchup = coreHooks._pab(new Date(ongoingLaylMs + 2 * 60000), laylPrePrefs, { coords: madridCoords, calcSettings: PrayerTiming.DEFAULT_TIMING_SETTINGS, timeZone: madridTz });
      assert(laylCatchup.catchupDue === true, "Secondary coords passive boundary must trigger catchupDue=true for ongoingNight.nightPrayer within ALERT_CATCHUP_MS");

      // Standalone timed deeds must set allowCatchup=false to match index.html cold-hydration suppression
      const deedOnlyPrefs = { enabled: true, fajr: false, dhuhr: false, asr: false, maghrib: false, isha: false, imsak: false, shuruq: false, iftar: false, nightPrayer: false, nawafil: false, extraStations: true, hijriOccasions: false, preAlertMinutes: 0 };
      const deedEntries = collectPassiveAlertTimestamps({ pt: bagSched.pt, sunnah: bagSched.sunnah, prefs: deedOnlyPrefs, civilDow: 5, includeOccasions: false });
      assert(deedEntries.length > 0 && deedEntries.every(e => e.allowCatchup === false && e.includePre === false), `STANDALONE_TIMED_DEED_RULES entries must have allowCatchup=false and includePre=false (count=${deedEntries.length})`);
    }
    // Overnight base.nextFajr and src.nextBase must wake at tomorrow's Imsak (nextFajr - 10m)
    const nextBagSched = PrayerTiming.computeDaySchedule(BAGHDAD_COORDS, TzDate.shiftCalendarDate(ramadanDay, 1, BAGHDAD_TZ), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const expectedNextImsak = computeImsakStart(nextBagSched.pt);
    const overnightNow = new Date(nextBagSched.pt.fajr.getTime() - 30 * 60000);
    const overnightPrefs = normalizeAlertPrefs({ enabled: true, imsak: true, nightPrayer: false, hijriOccasions: false, preAlertMinutes: 0 });
    const nextBasePab = coreHooks._pab(overnightNow, overnightPrefs, { src: { coreStations: [], allStations: [], alertSpecials: {}, nextBase: nextBagSched } });
    const nextFajrPab = bagPab(new Date(bagSched.nextFajr.getTime() - 30 * 60000), overnightPrefs);
    assert(nextBasePab.boundaryMs === expectedNextImsak.getTime() && nextFajrPab.boundaryMs === computeImsakStart({ fajr: bagSched.nextFajr }).getTime(), `Overnight src.nextBase and base.nextFajr must wake at tomorrow's Imsak (nextBase=${new Date(nextBasePab.boundaryMs).toISOString()}, nextFajr=${new Date(nextFajrPab.boundaryMs).toISOString()})`);

    // 3b. Preference-filtered passive alert boundaries: disabled/non-alert stations must never trigger catchupDue under default or unnormalized cold-boot prefs
    {
      const coldBootPrefs = { enabled: true, soundMode: "adhan_najaf" };
      const defaultPrefsNoPre = normalizeAlertPrefs({ enabled: true, hijriOccasions: false, extraStations: false, preAlertMinutes: 0 });
      const testBaseMs = Date.parse("2027-02-09T12:00:00Z");
      const probeNow = new Date(testBaseMs + 60 * 1000); // 1 min after station time (inside 5m catchup window)
      const disabledOrNonAlertSrc = {
        coreStations: [
          { id: "asr", time: new Date(testBaseMs) },
          { id: "isha", time: new Date(testBaseMs) },
          { id: "shuruq", time: new Date(testBaseMs) },
          { id: "layl", time: new Date(testBaseMs) },
          { id: "nafila_fajr", time: new Date(testBaseMs) },
          { id: "ghufayla", time: new Date(testBaseMs) },
          { id: "sahar", time: new Date(testBaseMs) },
          { id: "ghuroob", time: new Date(testBaseMs) },
          { id: "eve_deeds", time: new Date(testBaseMs) },
          { id: "morning_deeds", time: new Date(testBaseMs) }
        ],
        allStations: [],
        alertSpecials: { shuruq: { id: "shuruq", time: new Date(testBaseMs) } }
      };
      for (const [label, prefsObj] of [["default", defaultPrefsNoPre], ["cold-boot unnormalized", coldBootPrefs]]) {
        const res = coreHooks._pab(probeNow, prefsObj, { src: disabledOrNonAlertSrc });
        assert(res.catchupDue === false && !Number.isFinite(res.boundaryMs), `Disabled/non-alert src stations must never trigger catchupDue under ${label} prefs (got catchupDue=${res.catchupDue}, boundaryMs=${res.boundaryMs})`);
      }
      // Coords path: sunrise, sunset, asr, isha must not trigger catchupDue under default or cold-boot prefs
      const coldBootNoExtra = { ...coldBootPrefs, extraStations: false };
      for (const key of ["sunrise", "asr", "sunset", "isha"]) {
        const targetDt = bagSched.pt[key];
        const afterDt = new Date(targetDt.getTime() + 60 * 1000);
        const coldVariant = key === "sunrise" ? coldBootNoExtra : coldBootPrefs;
        for (const [label, prefsObj] of [["default", defaultPrefsNoPre], ["cold-boot unnormalized", coldVariant]]) {
          const res = bagPab(afterDt, prefsObj);
          assert(res.catchupDue === false, `Coords passive boundary at ${key}+1m must not trigger catchupDue under ${label} prefs`);
        }
      }
      // Enabled default stations (subh/dhuhr/maghrib/imsak) must trigger catchupDue under cold-boot unnormalized prefs
      for (const sid of ["subh", "dhuhr", "maghrib", "imsak"]) {
        const res = coreHooks._pab(probeNow, coldBootPrefs, {
          src: { coreStations: [{ id: sid, time: new Date(testBaseMs) }], allStations: [], alertSpecials: {} }
        });
        assert(res.catchupDue === true, `Default-enabled station ${sid} must trigger catchupDue under unnormalized cold-boot prefs`);
      }
      // Explicitly enabled optional stations (asr, isha, shuruq, layl, nafila_fajr) must wake on time; nawafil excludes preAlertMinutes
      const optionalPrefs = normalizeAlertPrefs({ enabled: true, asr: true, isha: true, shuruq: true, nightPrayer: true, nawafil: true, preAlertMinutes: 10 });
      for (const sid of ["asr", "isha", "shuruq", "layl", "nafila_fajr"]) {
        const res = coreHooks._pab(probeNow, optionalPrefs, {
          src: { coreStations: [{ id: sid, time: new Date(testBaseMs) }], allStations: [], alertSpecials: {} }
        });
        assert(res.catchupDue === true, `Explicitly enabled optional station ${sid} must trigger catchupDue`);
      }
      const preProbeNow = new Date(testBaseMs - 11 * 60 * 1000);
      const nawafilNoPre = coreHooks._pab(preProbeNow, optionalPrefs, {
        src: { coreStations: [{ id: "nafila_fajr", time: new Date(testBaseMs) }], allStations: [], alertSpecials: {} }
      });
      assert(nawafilNoPre.boundaryMs === testBaseMs, `Enabled nawafil station must pass includePre=false (expected ${testBaseMs}, got ${nawafilNoPre.boundaryMs})`);
      const asrWithPre = coreHooks._pab(preProbeNow, optionalPrefs, {
        src: { coreStations: [{ id: "asr", time: new Date(testBaseMs) }], allStations: [], alertSpecials: {} }
      });
      assert(asrWithPre.boundaryMs === testBaseMs - 10 * 60 * 1000, `Enabled asr station must include 10m preAlertMinutes (expected ${testBaseMs - 10 * 60 * 1000}, got ${asrWithPre.boundaryMs})`);
    }
  }

    // 18. Empty-bucket pruning & re-subscription self-healing lifecycle (unsubscribe+resubscribe, migration+revert, multi-subscriber preservation, daily stale-subscriber cleanup, pre-corrupted bucket self-healing)
    {
      const lifeNow = new Date("2026-12-30T09:00:00Z");
      const lifeNowSec = Math.floor(lifeNow.getTime() / 1000);
      const countFuturePending = (db, bid, sec = lifeNowSec) =>
        getSchedules(db).filter(r => r.bucket_id === bid && r.status === "pending" && r.fire_at_utc >= sec).length;

      // 18a. Unsubscribe last subscriber -> single db.batch() clears future pending schedules & sets schedule_through_utc = NULL; re-subscribe recomputes from day 0
      const unsubFix = await createWorkerD1Fixture();
      const { db: unsubDb } = unsubFix;
      await unsubFix.withFcmFetch({ accessToken: "ya29.life-a" }, async () => {
        resetFcmTokenCache();
        const s1Res = await unsubFix.postSubscribe({
          fcmToken: "tok-life-sole",
          coords: { lat: 33.32, lng: 44.37 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true }
        }, { now: lifeNow });
        const s1 = await s1Res.json();
        assert(s1Res.status === 200 && s1.ok === true && s1.precomputedRows > 0 && countFuturePending(unsubDb, s1.bucketId) > 0 && Boolean(unsubDb.buckets.get(s1.bucketId)?.schedule_through_utc), `Initial subscribe must persist future pending rows and schedule_through_utc (res=${JSON.stringify(s1)})`);

        const batchesBeforeUnsub = unsubDb.stats.batchCalls;
        const uRes = await unsubFix.postUnsubscribe({
          fcmToken: s1.fcmToken,
          topics: s1.topics,
          bucketId: s1.bucketId,
          bucketProof: s1.bucketProof
        }, { now: lifeNow });
        const uJson = await uRes.json();
        const bucketAfterUnsub = unsubDb.buckets.get(s1.bucketId);
        assert(uRes.status === 200 && uJson.ok === true && unsubDb.stats.batchCalls - batchesBeforeUnsub === 1 && bucketAfterUnsub?.subscriber_count === 0 && bucketAfterUnsub?.schedule_through_utc === null && countFuturePending(unsubDb, s1.bucketId) === 0, `Unsubscribing last subscriber must delete future pending rows and set schedule_through_utc=NULL in 1 db.batch() (batches=${unsubDb.stats.batchCalls - batchesBeforeUnsub}, count=${bucketAfterUnsub?.subscriber_count}, through=${bucketAfterUnsub?.schedule_through_utc}, pending=${countFuturePending(unsubDb, s1.bucketId)})`);

        const s2Res = await unsubFix.postSubscribe({ fcmToken: "tok-life-sole-return", coords: { lat: 33.32, lng: 44.37 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true } }, { now: lifeNow }); const s2 = await s2Res.json(); assert(s2Res.status === 200 && s2.ok === true && s2.bucketId === s1.bucketId && s2.precomputedRows > 0 && countFuturePending(unsubDb, s1.bucketId) > 0 && Boolean(unsubDb.buckets.get(s1.bucketId)?.schedule_through_utc), `Re-subscribing to a released bucket must recompute from day offset 0 with non-zero precomputedRows (precomputedRows=${s2.precomputedRows}, pending=${countFuturePending(unsubDb, s1.bucketId)}, through=${unsubDb.buckets.get(s1.bucketId)?.schedule_through_utc})`); });

      // 18b. Bucket migration (city A -> city B -> revert to city A) clears city A on departure and regenerates on return
      const migRevFix = await createWorkerD1Fixture();
      const { db: migRevDb } = migRevFix;
      await migRevFix.withFcmFetch({ accessToken: "ya29.life-b" }, async () => {
        resetFcmTokenCache();
        const cityA1Res = await migRevFix.postSubscribe({
          fcmToken: "tok-life-mig",
          coords: { lat: 33.32, lng: 44.37 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true }
        }, { now: lifeNow });
        const cityA1 = await cityA1Res.json();
        const cityABucketId = cityA1.bucketId;

        const cityBRes = await migRevFix.postSubscribe({
          fcmToken: cityA1.fcmToken,
          previousBucketId: cityABucketId,
          previousBucketProof: cityA1.bucketProof,
          previousTopics: cityA1.topics,
          coords: { lat: 32.0, lng: 44.3 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true }
        }, { now: lifeNow });
        const cityB = await cityBRes.json();
        const cityAAfterLeave = migRevDb.buckets.get(cityABucketId);
        assert(cityBRes.status === 200 && cityB.bucketId !== cityABucketId && cityAAfterLeave?.subscriber_count === 0 && cityAAfterLeave?.schedule_through_utc === null && countFuturePending(migRevDb, cityABucketId) === 0, `Leaving sole-subscriber bucket during migration must clear future pending rows and schedule_through_utc (count=${cityAAfterLeave?.subscriber_count}, through=${cityAAfterLeave?.schedule_through_utc}, pending=${countFuturePending(migRevDb, cityABucketId)})`);

        const cityA2Res = await migRevFix.postSubscribe({ fcmToken: cityB.fcmToken, previousBucketId: cityB.bucketId, previousBucketProof: cityB.bucketProof, previousTopics: cityB.topics, coords: { lat: 33.32, lng: 44.37 }, timezone: "Asia/Baghdad", calcSettings: { method: "Jafari" }, alertPrefs: { enabled: true, fajr: true } }, { now: lifeNow }); const cityA2 = await cityA2Res.json(); assert(cityA2Res.status === 200 && cityA2.bucketId === cityABucketId && cityA2.precomputedRows > 0 && countFuturePending(migRevDb, cityABucketId) > 0 && Boolean(migRevDb.buckets.get(cityABucketId)?.schedule_through_utc) && migRevDb.buckets.get(cityB.bucketId)?.subscriber_count === 0 && migRevDb.buckets.get(cityB.bucketId)?.schedule_through_utc === null && countFuturePending(migRevDb, cityB.bucketId) === 0, `Reverting to previous bucket must regenerate schedules from day offset 0 and prune vacated bucket (precomputedRows=${cityA2.precomputedRows}, pendingA=${countFuturePending(migRevDb, cityABucketId)}, pendingB=${countFuturePending(migRevDb, cityB.bucketId)})`); });

      // 18c. Multi-subscriber preservation: unsubscribing 1 of 2 subscribers leaves pending schedules & schedule_through_utc untouched
      const multiFix = await createWorkerD1Fixture();
      const { db: multiDb } = multiFix;
      await multiFix.withFcmFetch({ accessToken: "ya29.life-c" }, async () => {
        resetFcmTokenCache();
        const m1 = await (await multiFix.postSubscribe({
          fcmToken: "tok-multi-1",
          coords: { lat: 33.32, lng: 44.37 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true }
        }, { now: lifeNow })).json();
        const m2 = await (await multiFix.postSubscribe({
          fcmToken: "tok-multi-2",
          coords: { lat: 33.32, lng: 44.37 },
          timezone: "Asia/Baghdad",
          calcSettings: { method: "Jafari" },
          alertPrefs: { enabled: true, fajr: true }
        }, { now: lifeNow })).json();
        const pendingBefore = countFuturePending(multiDb, m1.bucketId);
        const throughBefore = multiDb.buckets.get(m1.bucketId)?.schedule_through_utc;
        assert(m1.bucketId === m2.bucketId && multiDb.buckets.get(m1.bucketId)?.subscriber_count === 2 && pendingBefore > 0 && Boolean(throughBefore), "Multi-subscriber setup failed");

        const u1Res = await multiFix.postUnsubscribe({ fcmToken: m1.fcmToken, topics: m1.topics, bucketId: m1.bucketId, bucketProof: m1.bucketProof }, { now: lifeNow }); assert(u1Res.status === 200 && multiDb.buckets.get(m1.bucketId)?.subscriber_count === 1 && multiDb.buckets.get(m1.bucketId)?.schedule_through_utc === throughBefore && countFuturePending(multiDb, m1.bucketId) === pendingBefore, `Unsubscribing 1 of 2 subscribers must leave future pending schedules and schedule_through_utc untouched (count=${multiDb.buckets.get(m1.bucketId)?.subscriber_count}, through=${multiDb.buckets.get(m1.bucketId)?.schedule_through_utc}, pendingBefore=${pendingBefore}, pendingAfter=${countFuturePending(multiDb, m1.bucketId)})`); });

      // 18d. Daily 02:15 UTC stale-subscriber cleanup empties stale bucket within 30-day retention (deletes future pending rows + clears schedule_through_utc) while preserving active bucket
      const staleCleanNow = new Date("2026-12-30T02:15:00Z");
      const staleCleanSec = Math.floor(staleCleanNow.getTime() / 1000);
      const staleSubTs = staleCleanSec - STALE_BUCKET_RETENTION_SEC - 3600;
      const freshSubTs = staleCleanSec - 3600;
      const staleCleanFix = await createWorkerD1Fixture({
        buckets: [
          {
            bucket_id: "b_stale_emptied",
            subscriber_count: 1,
            schedule_through_utc: "2027-01-20",
            schedule_schema_version: CURRENT_SCHEDULE_SCHEMA_VERSION,
            created_at_utc: staleSubTs,
            updated_at_utc: freshSubTs,
            last_active_utc: staleCleanSec - 5 * 86400
          },
          {
            bucket_id: "b_still_active",
            subscriber_count: 2,
            schedule_through_utc: "2027-01-20",
            schedule_schema_version: CURRENT_SCHEDULE_SCHEMA_VERSION,
            created_at_utc: staleSubTs,
            updated_at_utc: freshSubTs,
            last_active_utc: staleCleanSec - 5 * 86400
          }
        ],
        schedules: [
          { bucket_id: "b_stale_emptied", topic: "amli_b_stale_emptied_subh", tag: "2027-01-01-subh-stale", fire_at_utc: staleCleanSec + 3600, status: "pending" },
          { bucket_id: "b_stale_emptied", topic: "amli_b_stale_emptied_dhuhr", tag: "2027-01-01-dhuhr-stale", fire_at_utc: staleCleanSec + 7200, status: "pending" },
          { bucket_id: "b_still_active", topic: "amli_b_still_active_subh", tag: "2027-01-01-subh-active", fire_at_utc: staleCleanSec + 3600, status: "pending" }
        ]
      });
      staleCleanFix.db.insertBucketSubscriber("b_stale_emptied", "h_stale_only", staleSubTs);
      staleCleanFix.db.insertBucketSubscriber("b_still_active", "h_active_stale", staleSubTs);
      staleCleanFix.db.insertBucketSubscriber("b_still_active", "h_active_live", freshSubTs);

      await staleCleanFix.runReplenish({ now: staleCleanNow, runCleanup: true });
      const emptiedBucket = staleCleanFix.db.buckets.get("b_stale_emptied");
      const activeBucket = staleCleanFix.db.buckets.get("b_still_active");
      assert(emptiedBucket?.subscriber_count === 0 && emptiedBucket?.schedule_through_utc === null && countFuturePending(staleCleanFix.db, "b_stale_emptied", staleCleanSec) === 0 && activeBucket?.subscriber_count === 1 && activeBucket?.schedule_through_utc === "2027-01-20" && countFuturePending(staleCleanFix.db, "b_still_active", staleCleanSec) === 1, `Daily stale-subscriber cleanup must prune future pending rows & clear schedule_through_utc for newly emptied buckets while preserving active buckets (emptied=${JSON.stringify(emptiedBucket)}, emptiedPending=${countFuturePending(staleCleanFix.db, "b_stale_emptied", staleCleanSec)}, active=${JSON.stringify(activeBucket)}, activePending=${countFuturePending(staleCleanFix.db, "b_still_active", staleCleanSec)})`);

      // 18e. Self-healing pre-corrupted bucket: schedule_through_utc 10 days ahead with 0 future pending rows is detected in readExistingBucket (zero extra D1 queries) and recomputed from day offset 0
      const aheadIso = new Date(lifeNow.getTime() + 10 * 86_400_000).toISOString().slice(0, 10);
      for (const useWaitUntil of [false, true]) {
        const healFix = await createWorkerD1Fixture({
          buckets: [{
            bucket_id: baghdadBucketId,
            subscriber_count: 0,
            schedule_through_utc: aheadIso,
            schedule_schema_version: CURRENT_SCHEDULE_SCHEMA_VERSION,
            created_at_utc: lifeNowSec - 86400,
            updated_at_utc: lifeNowSec - 3600,
            last_active_utc: lifeNowSec - 3600
          }]
        });
        const { db: healDb } = healFix;
        let selectCalls = 0;
        const origPrepare = healDb.prepare.bind(healDb);
        healDb.prepare = function countSelects(sql) {
          const stmt = origPrepare(sql);
          if (sql.trim().startsWith("SELECT ")) {
            const origFirst = stmt.first.bind(stmt);
            stmt.first = async () => {
              selectCalls++;
              return origFirst();
            };
          }
          return stmt;
        };

        await healFix.withFcmFetch({ accessToken: "ya29.life-e" }, async () => {
          resetFcmTokenCache();
          const wu = createWaitUntilCtx({ now: lifeNow });
          const healRes = await healFix.postSubscribe({ fcmToken: `tok-heal-${useWaitUntil ? "wu" : "sync"}`, coords: BAGHDAD_COORDS, timezone: BAGHDAD_TZ, calcSettings: { method: "Jafari" }, alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true } }, useWaitUntil ? wu : { now: lifeNow }); const healJson = await healRes.json(); await wu.flush(); const healedPending = countFuturePending(healDb, baghdadBucketId); assert(healRes.status === 200 && healJson.ok === true && selectCalls === 1 && healJson.precomputedRows > 0 && healedPending > 0 && Boolean(healDb.buckets.get(baghdadBucketId)?.schedule_through_utc), `Pre-corrupted bucket (waitUntil=${useWaitUntil}) must self-heal from day offset 0 in 1 D1 SELECT query (selectCalls=${selectCalls}, precomputedRows=${healJson.precomputedRows}, pending=${healedPending}, through=${healDb.buckets.get(baghdadBucketId)?.schedule_through_utc})`); });
      }
    }

    // Round 74 Wave 2 regressions (Solutions 1-5)
    {
      // R74-S1: Unified Adhan lifecycle state machine defers SW_ACTIVATED during pending, loading, playing, awaiting_gesture and flushes on every terminal idle transition
      {
        const mockSw = createMockServiceWorker({ controller: { state: "activated" }, withListeners: true });
        let reloadCalls = 0;
        let playDeferred = null;
        let playRejectErr = null;
        let lastAudio = null;
        const dom = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv(
          {
            dom,
            storage: true,
            sessionStorage: true,
            windowListeners: true,
            navigator: { serviceWorker: mockSw },
            coreHooks: Object.keys(coreHooks),
            window: {
              location: {
                href: "https://amli.local/?playAdhan=subh",
                pathname: "/",
                search: "?playAdhan=subh",
                hash: "",
                reload: () => { reloadCalls++; }
              },
              history: { replaceState: () => {} }
            },
            cleanup: () => stopAdhanPlayback({ silent: true, broadcast: false })
          },
          async ({ setGlobal, sessionStorage }) => {
            setGlobal("BroadcastChannel", undefined);
            await withPatched(lazyHooks, { _unlockedAudioEl: null }, async () => {
            installMockAudio(setGlobal, {
              onCreate: a => { lastAudio = a; },
              onPlay: a => {
                lastAudio = a;
                if (playRejectErr) {
                  const e = playRejectErr;
                  playRejectErr = null;
                  return Promise.reject(e);
                }
                if (playDeferred) return playDeferred.promise;
                return Promise.resolve();
              }
            }, { attachToWindow: true });

            // 1a. Boot ?playAdhan=subh enters pending synchronously before setTimeout/lazy load; SW_ACTIVATED defers reload, then loading -> playing -> idle flushes
            playDeferred = createDeferred();
            state.excusedPauseActive = false;
            state.alertPrefs = normalizeAlertPrefs({ enabled: true, fajr: true, soundMode: "adhan_najaf" });
            const corePending = await import("../../assets/js/core-app.js?r74s1=1");
            assert(corePending.getAdhanLifecycleState() === "pending" && corePending.isAdhanSessionActive() === true, `?playAdhan boot must enter pending synchronously (state=${corePending.getAdhanLifecycleState()})`);
            mockSw.dispatch("message", { data: { type: "SW_ACTIVATED", version: "173" } });
            assert(reloadCalls === 0, `SW_ACTIVATED during pending must defer reload (reloadCalls=${reloadCalls})`);
            await sleepReal(20);
            assert(corePending.getAdhanLifecycleState() === "loading" && reloadCalls === 0, `SW_ACTIVATED during MP3 buffering must stay in loading and defer reload (state=${corePending.getAdhanLifecycleState()}, reloadCalls=${reloadCalls})`);
            playDeferred.resolve();
            playDeferred = null;
            await flushMicrotasks();
            assert(corePending.getAdhanLifecycleState() === "playing" && reloadCalls === 0, `Resolved audio.play() must transition to playing without reloading (state=${corePending.getAdhanLifecycleState()}, reloadCalls=${reloadCalls})`);
            assert(lastAudio && typeof lastAudio.onended === "function", "Expected MockAudio instance with onended handler");
            if (lastAudio?.onended) lastAudio.onended();
            assert(corePending.getAdhanLifecycleState() === "idle" && reloadCalls === 1, `onended must transition to idle and flush deferred reload once (state=${corePending.getAdhanLifecycleState()}, reloadCalls=${reloadCalls})`);

            // 1b. NotAllowedError -> awaiting_gesture defers SW_ACTIVATED until banner closed / stopped
            reloadCalls = 0;
            sessionStorage.clear();
            mockSw.listeners.clear();
            window.location.search = "";
            const coreBlocked = await import("../../assets/js/core-app.js?r74s1=2");
            playRejectErr = Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" });
            await coreBlocked.playAdhanClip("adhan_najaf", { fromUserGesture: false, stationName: "صلاة الظهر" });
            assert(coreBlocked.getAdhanLifecycleState() === "awaiting_gesture" && dom.byId.get("adhanBanner")?.hidden === false, `NotAllowedError must transition to awaiting_gesture with banner open (state=${coreBlocked.getAdhanLifecycleState()})`);
            mockSw.dispatch("message", { data: { type: "SW_ACTIVATED", version: "174" } });
            assert(reloadCalls === 0, `SW_ACTIVATED during awaiting_gesture must not dismiss banner or reload (reloadCalls=${reloadCalls})`);
            coreBlocked.stopAdhanPlayback({ silent: true, broadcast: false });
            assert(coreBlocked.getAdhanLifecycleState() === "idle" && reloadCalls === 1, `Closing tap-to-play banner must return to idle and flush deferred reload (state=${coreBlocked.getAdhanLifecycleState()}, reloadCalls=${reloadCalls})`);

            // 1c. Muted trigger exits cleanly to idle and flushes queued reload
            reloadCalls = 0;
            sessionStorage.clear();
            mockSw.listeners.clear();
            state.alertPrefs = normalizeAlertPrefs({ enabled: false, soundMode: "adhan_najaf" });
            const coreMuted = await import("../../assets/js/core-app.js?r74s1=3");
            mockSw.dispatch("message", { data: { type: "PLAY_ADHAN", prayerId: "fajr", stationName: "صلاة الصبح" } });
            mockSw.dispatch("message", { data: { type: "SW_ACTIVATED", version: "175" } });
            await sleepReal(20);
            assert(coreMuted.getAdhanLifecycleState() === "idle" && reloadCalls === 1, `Muted PLAY_ADHAN trigger must return to idle and flush queued SW reload (state=${coreMuted.getAdhanLifecycleState()}, reloadCalls=${reloadCalls})`);
            });
          }
        );
      }

      // R74-S2: SW progressive bare { body } push fallback (without marking fired[tag]) and atomic try/finally rotation persistence
      {
        // 2a-2c: Progressive bare { body } fallbacks (Adhan, non-Adhan pre-alert, coalesced fallback)
        for (const tc of [
          {
            label: "Adhan push display failure",
            rejectWhen: opts => opts && ("icon" in opts || "actions" in opts || "tag" in opts),
            payload: { title: "حان وقت صلاة الفجر", body: "حان الآن وقت صلاة الفجر", tag: "2026-12-25-subh", stationId: "subh", stationName: "صلاة الفجر", alertKind: "adhan" },
            expectedAttempts: 3,
            checkFiredTag: "2026-12-25-subh"
          },
          {
            label: "Non-Adhan pre-alert display failure",
            rejectWhen: opts => opts && "icon" in opts,
            payload: { title: "تذكير قبل صلاة الظهر", body: "بعد 10 دقائق يحين وقت صلاة الظهر", tag: "2026-12-25-dhuhr-pre-10", stationId: "dhuhr", isPreAlert: true, preAlertMinutes: 10 },
            expectedAttempts: 2
          },
          {
            label: "Coalesced push fallback failure",
            rejectWhen: opts => opts && ("silent" in opts || "tag" in opts),
            payload: { title: "t", tag: "2026-12-25-coal" },
            forceReturnFalse: true,
            expectedAttempts: 3
          }
        ]) {
          let attempts = 0;
          const sb = createSwPushScenario({
            origin: "https://example.com",
            onShowNotification: async (_title, opts) => { attempts++; if (tc.rejectWhen(opts)) throw new Error("Simulated rejection"); }
          });
          if (tc.forceReturnFalse) sb.context.handleIncomingPush = async () => false;
          await sb.dispatchPush(tc.payload);
          const fired = tc.checkFiredTag ? await readAlertCacheJson(sb, "__prayer_fired__.json") : null;
          assert(attempts === tc.expectedAttempts && sb.shownNotifs.length === tc.expectedAttempts && Object.keys(sb.shownNotifs[tc.expectedAttempts - 1].opts || {}).join(",") === "body" && (!tc.checkFiredTag || !fired?.[tc.checkFiredTag]), `${tc.label} must degrade to bare { body } (attempts=${attempts}, shown=${JSON.stringify(sb.shownNotifs)}, fired=${JSON.stringify(fired)})`);
        }

        // 2d-2e: Multi-pass pushsubscriptionchange persistence (HTTP 200 HTML & HTTP 500 non-2xx)
        for (const tc of [
          {
            label: "Pass 1 HTTP 200 HTML",
            oldTok: "old-token-000", newTok: "new-token-123", bucketId: "bkt-r74", bucketProof: "prf-r74",
            appliedTopics: ["amli_bkt_subh"], endpoint: "https://fcm.googleapis.com/fcm/send/r74-html",
            pass2Res: () => new Response("<html>502</html>", { status: 200, headers: { "content-type": "text/html" } }),
            expectBroadcasts: 1
          },
          {
            label: "Pass 1 non-2xx with empty appliedTopics",
            oldTok: "old-token-500", newTok: "new-token-500", bucketId: "bkt-500",
            appliedTopics: [], endpoint: "https://fcm.googleapis.com/fcm/send/r74-500",
            pass2Res: () => new Response("error", { status: 500 })
          }
        ]) {
          let pass = 0;
          const sb = createSwPushScenario({
            origin: "https://example.com",
            clientIds: ["c1"],
            fetchImpl: async () => (++pass === 1
              ? jsonResponse({ ok: true, fcmToken: tc.newTok, bucketId: tc.bucketId, ...(tc.bucketProof ? { bucketProof: tc.bucketProof } : {}), syncComplete: false, appliedTopics: tc.appliedTopics })
              : tc.pass2Res())
          });
          await sb.dispatchMessage({
            type: "SYNC_PUSH_CONTEXT",
            context: { coords: { lat: 33.3, lng: 44.4 }, timezone: BAGHDAD_TZ, calcSettings: { method: "Jafari" }, alertPrefs: { enabled: true, fajr: true }, vapidPublicKey: TEST_VAPID_KEY, fcmToken: tc.oldTok, bucketId: tc.bucketId }
          });
          await sb.dispatchEvent("pushsubscriptionchange", { newSubscription: makeMockPushSub(tc.endpoint) });
          const ctx = await readAlertCacheJson(sb, "__push_context__.json");
          const broadcasts = (sb.clientMsgs.get("c1") || []).filter(m => m.type === "PUSH_SUBSCRIPTION_ROTATED").length;
          assert(ctx?.fcmToken === tc.newTok && ctx?.syncComplete === false && (tc.expectBroadcasts === undefined || broadcasts === tc.expectBroadcasts), `${tc.label} must persist ${tc.newTok} with syncComplete:false (ctx=${JSON.stringify(ctx)}, broadcasts=${broadcasts})`);
        }
      }

      // R74-S3: Unified standalone timed-deed alerts across mafatih_index.json hydration, passive wake boundaries, and STANDALONE_TIMED_DEED_RULES parity
      {
        const workerTimedManifest = JSON.parse(readText("worker/timed-deeds-manifest.json"));
        const expectedRules = buildStandaloneTimedDeedRules(workerTimedManifest);
        assert(Object.isFrozen(STANDALONE_TIMED_DEED_RULES) && JSON.stringify(STANDALONE_TIMED_DEED_RULES) === JSON.stringify(expectedRules), `STANDALONE_TIMED_DEED_RULES in tz-calc.js must match worker/timed-deeds-manifest.json in lockstep (got ${STANDALONE_TIMED_DEED_RULES.length}, expected ${expectedRules.length})`);

        withPatched(state, { data: state.data }, () => {
          const fullIndex = JSON.parse(readText("data/mafatih_index.json"));
          const friNow = new Date("2026-03-06T04:30:00Z"); // 07:30 Asia/Baghdad (Friday in Najaf)
          const najafCoords = { lat: 32.0, lng: 44.33 };
          applyCityState(najafCoords, "النجف", "العراق", BAGHDAD_TZ, {
            withCityTimeZone: true,
            calcSettings: { ...PrayerTiming.DEFAULT_CALC_SETTINGS },
            alertPrefs: normalizeAlertPrefs({ enabled: true, extraStations: true, nawafil: false, nightPrayer: false, preAlertMinutes: 0, hijriOccasions: false })
          });
          state.data = [];
          const emptyPayload = buildSwSchedulePayload(friNow, []);
          state.data = fullIndex;
          const indexPayload = buildSwSchedulePayload(friNow, []);
          const emptyDeedIds = emptyPayload.stations.filter(s => s.isDeedAlert).map(s => s.deedId).sort((a, b) => a - b);
          const indexDeedIds = indexPayload.stations.filter(s => s.isDeedAlert).map(s => s.deedId).sort((a, b) => a - b);
          assert(indexPayload.includesTimedDeeds === true && indexDeedIds.length >= 14 && JSON.stringify(indexDeedIds) === JSON.stringify(emptyDeedIds), `buildSwSchedulePayload with 705-item mafatih_index.json must match empty state.data standalone timed deeds (index=${indexDeedIds.length}, empty=${emptyDeedIds.length})`);

          const daySched = PrayerTiming.computeDaySchedule(najafCoords, friNow, PrayerTiming.DEFAULT_CALC_SETTINGS, { timeZone: BAGHDAD_TZ });
          const dhuhrMs = daySched.pt.dhuhr.getTime();
          const passiveRes = coreHooks._pab(friNow, state.alertPrefs, { coords: najafCoords, calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS, timeZone: BAGHDAD_TZ, hijriOffset: 0 });
          assert(Number.isFinite(passiveRes.boundaryMs) && passiveRes.boundaryMs > friNow.getTime() && passiveRes.boundaryMs < dhuhrMs, `Passive boundary on Najaf Friday 07:30 must wake for next standalone timed deed before Dhuhr (boundary=${new Date(passiveRes.boundaryMs).toISOString()}, dhuhr=${daySched.pt.dhuhr.toISOString()})`);

          const disabledPrefs = normalizeAlertPrefs({ enabled: true, extraStations: false, nawafil: false, nightPrayer: false, hijriOccasions: false });
          const enabledTs = collectPassiveAlertTimestamps({ pt: daySched.pt, sunnah: daySched.sunnah, prefs: state.alertPrefs, civilDow: 5, includeOccasions: false });
          const disabledTs = collectPassiveAlertTimestamps({ pt: daySched.pt, sunnah: daySched.sunnah, prefs: disabledPrefs, civilDow: 5, includeOccasions: false });
          assert(enabledTs.length > disabledTs.length, `collectPassiveAlertTimestamps must omit standalone timed deeds when extraStations/nawafil/nightPrayer are all disabled (enabled=${enabledTs.length}, disabled=${disabledTs.length})`);
        });
      }

      // R74-S4: Bounded ctx.resume() timeout (~250ms) falls back to showChimeFallbackBanner when ctx.resume() hangs
      {
        const dom = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv({ dom, storage: true }, async ({ setGlobal }) => {
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "soft" });
          class HangingAudioContext {
            constructor() {
              this.state = "suspended";
              this.currentTime = 0;
              this.destination = {};
            }
            resume() { return new Promise(() => {}); }
            createOscillator() { return { type: "sine", frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
            createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
          }
          installMockAudioContext(setGlobal, HangingAudioContext, { attachToWindow: true });
          const freshAdhanAudio = await import("../../assets/js/adhan-audio.js?r74s4=1");
          const startedAt = Date.now();
          const played = await freshAdhanAudio.playAlertChime("soft", { fromUserGesture: false, stationName: "صلاة المغرب" });
          const elapsed = Date.now() - startedAt;
          assert(played === false && elapsed >= 200 && elapsed < 1500 && dom.byId.get("adhanBanner")?.hidden === false, `Hanging ctx.resume() must time out cleanly (~250ms) and show fallback banner (played=${played}, elapsed=${elapsed}ms, hidden=${dom.byId.get("adhanBanner")?.hidden})`);
          freshAdhanAudio.stopAdhanPlayback({ silent: true, broadcast: false });
        });
      }

      // R74-S5: Iftar pre-alert emits alertKind:"dua" in SW schedule and plays "dua" tone in foreground
      {
        const iftarNow = new Date("2026-12-25T13:50:00Z");
        const iftarStations = [
          { id: "imsak", name: "الإمساك", time: new Date("2026-12-25T03:30:00Z"), fastingType: "obligatory" },
          { id: "subh", name: "صلاة الصبح", time: new Date("2026-12-25T03:45:00Z") },
          { id: "iftar", name: "الإفطار", time: new Date("2026-12-25T14:00:00Z"), fastingType: "obligatory" }
        ];
        applyCityState(BAGHDAD_COORDS, "بغداد", "العراق", BAGHDAD_TZ, {
          withCityTimeZone: true,
          calcSettings: { ...PrayerTiming.DEFAULT_CALC_SETTINGS },
          alertPrefs: normalizeAlertPrefs({ enabled: true, imsak: true, fajr: true, iftar: true, preAlertMinutes: 10, soundMode: "adhan_najaf" })
        });
        const swSched = buildSwSchedulePayload(new Date("2026-12-25T02:00:00Z"), iftarStations);
        const iftarPre = swSched.stations.find(s => s.id === "iftar-pre-10");
        const imsakPre = swSched.stations.find(s => s.id === "imsak-pre-10");
        const subhPre = swSched.stations.find(s => s.id === "subh-pre-10");
        assert(iftarPre?.alertKind === "dua" && imsakPre?.alertKind === "prayer" && subhPre?.alertKind === "prayer", `buildSwSchedulePayload must set alertKind:'dua' for iftar-pre-10 and 'prayer' for imsak-pre-10/subh-pre-10 (iftar=${iftarPre?.alertKind}, imsak=${imsakPre?.alertKind}, subh=${subhPre?.alertKind})`);

        const fgDom = createNotificationMockDocument({ page: "times" });
        let playedChimeCall = null;
        await withAlertClientEnv({ dom: fgDom, storage: true }, async () => {
          installMockNotification({ permission: "granted" });
          await withPatched(lazyHooks, { playAlertChime: (mode, opts) => { playedChimeCall = { mode, opts }; return true; } }, async () => {
            state.firedToday = {};
            checkStationNotifications(iftarNow, iftarStations);
            await flushMicrotasks();
            assert(playedChimeCall?.mode === "dua" && playedChimeCall?.opts?.alertKind === "dua", `checkStationNotifications must play 'dua' tone for iftar-pre-10 (got ${JSON.stringify(playedChimeCall)})`);
          });
        });
      }
    }

    // Round 81B Regressions: Push Hijri offset bounds & 401 refresh guards, partial rotation token persistence & SW sync, Adhan unlock/lease/cache sync
    {
      // R81B-1a: normalizePushHijriOffset clamps push layer to [-3, +3] while leaving client HIJRI_OFFSET_MIN/MAX (±36500) unchanged
      assert(HIJRI_OFFSET_MIN === -36500 && HIJRI_OFFSET_MAX === 36500, `Client HIJRI_OFFSET_MIN/MAX must remain ±36500`);
      const sampleOffsets = [-36500, -10, -3, 0, 2, 3, 10, 36500];
      const clampedExpected = [-3, -3, -3, 0, 2, 3, 3, 3];
      const bucketIds = new Set();
      for (let i = 0; i < sampleOffsets.length; i++) {
        const rawOff = sampleOffsets[i];
        const expOff = clampedExpected[i];
        assert(normalizePushHijriOffset(rawOff) === expOff, `normalizePushHijriOffset(${rawOff}) must equal ${expOff} (got ${normalizePushHijriOffset(rawOff)})`);
        const normIn = normalizeBucketInput({ coords: BAGHDAD_COORDS, timezone: BAGHDAD_TZ, calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS, hijriOffset: rawOff });
        assert(normIn.hijriOffset === expOff, `normalizeBucketInput hijriOffset(${rawOff}) must clamp to ${expOff} (got ${normIn.hijriOffset})`);
        const bid = await computeBucketId({ ...normIn, hijriOffset: rawOff });
        const bidExp = await computeBucketId({ ...normIn, hijriOffset: expOff });
        assert(bid === bidExp, `computeBucketId must clamp hijriOffset(${rawOff}) to ${expOff}`);
        bucketIds.add(bid);
      }
      assert(bucketIds.size <= 7, `Clamped push offsets must yield <=7 distinct bucket IDs (got ${bucketIds.size})`);

      // R81B-1b: Client push sync signature clamps hijriOffset so +10 and +20 produce identical signatures
      const sigPlus10 = buildPushSyncSignatureFromInputs({ coords: BAGHDAD_COORDS, timezone: BAGHDAD_TZ, calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS, prefs: normalizeAlertPrefs({ enabled: true }), hijriOffset: 10 });
      const sigPlus20 = buildPushSyncSignatureFromInputs({ coords: BAGHDAD_COORDS, timezone: BAGHDAD_TZ, calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS, prefs: normalizeAlertPrefs({ enabled: true }), hijriOffset: 20 });
      const sigPlus3 = buildPushSyncSignatureFromInputs({ coords: BAGHDAD_COORDS, timezone: BAGHDAD_TZ, calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS, prefs: normalizeAlertPrefs({ enabled: true }), hijriOffset: 3 });
      assert(sigPlus10 === sigPlus20 && sigPlus10 === sigPlus3, `Client push sync signatures must clamp hijriOffset (+10/+20/+3 must match)`);

      // R81B-1c: precomputeBucketSchedules & replenishAndCleanupSchedules clamp legacy out-of-range hijriOffset rows safely
      const preExtreme = precomputeBucketSchedules({
        bucketId: "r81b_extreme",
        lat: BAGHDAD_COORDS.lat,
        lng: BAGHDAD_COORDS.lng,
        timezone: BAGHDAD_TZ,
        calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS,
        hijriOffset: 36500,
        startDate: new Date("2026-12-25T00:00:00Z"),
        horizonDays: 2
      });
      const preClamped = precomputeBucketSchedules({
        bucketId: "r81b_extreme",
        lat: BAGHDAD_COORDS.lat,
        lng: BAGHDAD_COORDS.lng,
        timezone: BAGHDAD_TZ,
        calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS,
        hijriOffset: 3,
        startDate: new Date("2026-12-25T00:00:00Z"),
        horizonDays: 2
      });
      assert(preExtreme.rows.length === preClamped.rows.length && preExtreme.rows.length > 0, `precomputeBucketSchedules(36500) must match clamped +3 row count`);

      // R81B-1d: runWithFcm401Retry requires 2 subrequests before refreshing so remaining===1 skips refresh and rethrows original 401
      {
        const budget2 = createSubrequestBudget(2);
        let refreshCalls = 0;
        const getTok = async ({ forceRefresh = false } = {}) => {
          if (forceRefresh) {
            refreshCalls++;
            budget2.consume(1);
            return "refreshed-tok";
          }
          return "initial-tok";
        };
        let caughtErr = null;
        try {
          await runWithFcm401Retry(getTok, async () => {
            budget2.consume(1); // remaining === 1
            const err = new Error("Unauthorized");
            err.status = 401;
            throw err;
          }, { budget: budget2 });
        } catch (err) {
          caughtErr = err;
        }
        assert(caughtErr && caughtErr.status === 401 && caughtErr.code !== "SUBREQUEST_BUDGET_EXHAUSTED" && refreshCalls === 0 && budget2.remaining() === 1, `runWithFcm401Retry at budget.remaining()===1 must skip refresh and rethrow 401 (err=${caughtErr?.code || caughtErr?.status}, refreshes=${refreshCalls}, rem=${budget2.remaining()})`);
      }

      // R81B-1e: syncTopicsOrError / runBoundedBatch preserves appliedSet when OAuth2 refresh throws after partial topic updates
      {
        const fixR81 = await createWorkerD1Fixture({ initSchema: true, useRawServiceAccount: true });
        resetFcmTokenCache();
        let oauthCalls = 0;
        let addCalls = 0;
        const fakeFetch = async (url) => {
          const u = String(url);
          if (u.includes("oauth2.googleapis.com")) {
            oauthCalls++;
            if (oauthCalls === 1) return jsonResponse({ access_token: "tok-initial", expires_in: 3600 });
            throw new Error("OAuth2 refresh down");
          }
          if (u.includes("iid.googleapis.com/iid/v1:batchAdd")) {
            addCalls++;
            if (addCalls === 1) return jsonResponse({ results: [{}] });
            return jsonResponse({ error: "UNAUTHENTICATED" }, 401);
          }
          return jsonResponse({ results: [{}] });
        };
        let resData = null;
        await fixR81.withFcmFetch(fakeFetch, async () => {
          const res = await fixR81.postSubscribe({
            fcmToken: "fcm-r81b-401-partial",
            coords: BAGHDAD_COORDS,
            timezone: BAGHDAD_TZ,
            calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS,
            alertPrefs: normalizeAlertPrefs({ enabled: true, fajr: true, dhuhr: true, maghrib: true }),
            previousTopics: []
          });
          resData = await res.json();
        });
        resetFcmTokenCache();
        assert(Array.isArray(resData?.appliedTopics) && resData.appliedTopics.length >= 1, `OAuth2 refresh failure after partial topic updates must preserve appliedSet in appliedTopics (got ${JSON.stringify(resData?.appliedTopics)})`);
      }

      // R81B-2a: Partial rotation in sw.js persists previousFcmToken, broadcasts it, and keeps enqueueFiredCacheOp non-blocking during slow unsubscribe
      {
        const oldToken = "fcm-r81b-old";
        const newToken = "fcm-r81b-new";
        const oldBucketId = "bkt_r81b_rot";
        const oldProof = "proof_r81b_old";
        const postedClientMsgs = [];
        let activeFetch = async (url) => {
          if (String(url).includes("/api/push/subscribe")) {
            return jsonResponse({ ok: true, syncComplete: false, fcmToken: newToken, appliedTopics: [`amli_${oldBucketId}_subh`], pendingRemoveTopics: [] });
          }
          return jsonResponse({ ok: true });
        };
        const sw = loadSwSandbox(SW_SOURCE, {
          origin: "https://amli.local",
          clients: [{ id: "c1", url: "https://amli.local/", postMessage: m => postedClientMsgs.push(m) }],
          fetchImpl: (...args) => activeFetch(...args),
          evalSuffix: "({ resolvePushMuteReason })"
        });
        const newSubObj = {
          endpoint: "https://fcm.googleapis.com/fcm/send/r81b-new",
          toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/r81b-new", keys: { p256dh: "k1", auth: "a1" } })
        };
        const alertCache = await sw.store.caches.open("amli-alerts-v2");
        await alertCache.put("./__push_context__.json", jsonResponse({
          fcmToken: oldToken,
          bucketId: oldBucketId,
          bucketProof: oldProof,
          topics: [`amli_${oldBucketId}_subh`],
          coords: BAGHDAD_COORDS,
          timezone: BAGHDAD_TZ,
          calcSettings: PrayerTiming.DEFAULT_CALC_SETTINGS,
          alertPrefs: normalizeAlertPrefs({ enabled: true }),
          excusedMuted: true,
          vapidPublicKey: "vapid-r81b",
          sig: "v3:test"
        }));
        await sw.dispatchEvent("pushsubscriptionchange", { newSubscription: newSubObj });
        const updatedCtxRes = await alertCache.match("./__push_context__.json");
        const updatedCtx = updatedCtxRes ? await updatedCtxRes.json() : null;
        const rotMsg = postedClientMsgs.find(m => m?.type === "PUSH_SUBSCRIPTION_ROTATED");
        assert(updatedCtx?.fcmToken === newToken && updatedCtx?.previousFcmToken === oldToken && rotMsg?.previousFcmToken === oldToken && rotMsg?.syncComplete === false, `SW partial rotation must persist & broadcast previousFcmToken (ctx=${JSON.stringify(updatedCtx)}, msg=${JSON.stringify(rotMsg)})`);

        // Slow /api/push/unsubscribe during disabled rotation must not block enqueueFiredCacheOp (MARK_PRAYER_FIRED)
        const unsubGate = createDeferred();
        let unsubReqBody = null;
        await alertCache.put("./__prayer_schedule__.json", jsonResponse({ enabled: false, stations: [] }));
        activeFetch = async (url, init) => {
          const u = String(url);
          if (u.includes("/api/push/subscribe")) {
            return jsonResponse({ ok: true, syncComplete: false, fcmToken: "fcm-r81b-dis", appliedTopics: [`amli_${oldBucketId}_subh`], pendingRemoveTopics: [] });
          }
          if (u.includes("/api/push/unsubscribe")) {
            unsubReqBody = JSON.parse(init.body);
            await unsubGate.promise;
            return jsonResponse({ ok: true });
          }
          return jsonResponse({ ok: true });
        };
        const rotPromise = sw.dispatchEvent("pushsubscriptionchange", { newSubscription: newSubObj });
        await flushMicrotasks();
        await sw.dispatchMessage({ type: "MARK_PRAYER_FIRED", tags: ["2026-12-25-r81b-nonblock"], dayKey: "2026-12-25" });
        const firedRes = await alertCache.match("./__prayer_fired__.json");
        const firedJson = firedRes ? await firedRes.json() : null;
        assert(firedJson?.["2026-12-25-r81b-nonblock"] === true, `Slow /api/push/unsubscribe in persistAndBroadcast must not block MARK_PRAYER_FIRED cache op`);
        unsubGate.resolve();
        await rotPromise;
        assert(unsubReqBody?.previousFcmToken === oldToken, `SW disabled-rotation unsubscribe must include previousFcmToken (got ${JSON.stringify(unsubReqBody)})`);

        // R81B-2b: resolvePushMuteReason falls back to pushCtx.excusedMuted when schedule is null
        const muteRes = sw.result.resolvePushMuteReason({
          stationId: "dhuhr",
          baseStationId: "dhuhr",
          isPreAlert: false,
          isHijriOccasion: false,
          preAlertMinutes: 0,
          fastingType: "",
          targetTimeMs: Date.now(),
          fallbackDatePrefix: "2026-12-25",
          hasDeedsPayload: false,
          schedule: null,
          pushCtx: { excusedMuted: true, alertPrefs: normalizeAlertPrefs({ enabled: true }) }
        });
        assert(muteRes?.extraData?.excusedMuted === true, `resolvePushMuteReason must honor pushCtx.excusedMuted===true when schedule is null (got ${JSON.stringify(muteRes)})`);
      }

      // R81B-2c: reconcileRotatedWebPushState retains previousFcmToken across incomplete sync & clears on verified complete sync; handlePushUnsubscribe verifies against previousFcmToken
      {
        const domR81 = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv({ dom: domR81, storage: true }, async () => {
          localStorage.setItem(PUSH_STATE_STORAGE_KEY, JSON.stringify({
            fcmToken: "fcm-r81b-orig",
            bucketId: "bkt_r81b_c",
            bucketProof: "proof_orig",
            topics: ["amli_bkt_r81b_c_subh"],
            sig: "v3:orig",
            endpoint: "https://fcm.googleapis.com/fcm/send/orig",
            updatedAt: 100
          }));
          reconcileRotatedWebPushState({
            fcmToken: "fcm-r81b-rotated",
            previousFcmToken: "fcm-r81b-orig",
            bucketId: "bkt_r81b_c",
            appliedTopics: ["amli_bkt_r81b_c_subh"],
            syncComplete: false,
            updatedAt: 0
          });
          const afterPartial = getStoredWebPushState();
          assert(afterPartial?.fcmToken === "fcm-r81b-rotated" && afterPartial?.previousFcmToken === "fcm-r81b-orig" && afterPartial?.bucketProof === "proof_orig", `reconcileRotatedWebPushState must retain previousFcmToken & old bucketProof on syncComplete:false (got ${JSON.stringify(afterPartial)})`);
          reconcileRotatedWebPushState({
            fcmToken: "fcm-r81b-rotated",
            bucketId: "bkt_r81b_c",
            bucketProof: "proof_new_verified",
            topics: ["amli_bkt_r81b_c_subh"],
            syncComplete: true,
            updatedAt: 200
          });
          const afterComplete = getStoredWebPushState();
          assert(afterComplete?.fcmToken === "fcm-r81b-rotated" && !afterComplete?.previousFcmToken && afterComplete?.bucketProof === "proof_new_verified", `reconcileRotatedWebPushState must clear previousFcmToken once syncComplete:true returns fresh bucketProof (got ${JSON.stringify(afterComplete)})`);
        });

        // Worker /api/push/unsubscribe releases old subscriber row when previousFcmToken matches bucketProof
        const unsubBucketId = "bkt_r81b_unsub";
        const origTok = "fcm-r81b-unsub-orig";
        const newTok = "fcm-r81b-unsub-new";
        const origProof = await signBucketProof(serviceAccountObj.private_key, unsubBucketId, origTok);
        const fixUnsub = await createWorkerD1Fixture({
          initSchema: true,
          useRawServiceAccount: true,
          buckets: [{ bucket_id: unsubBucketId, subscriber_count: 1, created_at_utc: 1000, updated_at_utc: 1000, last_active_utc: 1000, schedule_schema_version: 1 }],
          subscribers: [[unsubBucketId, origTok, 1000]]
        });
        const unsubRes = await fixUnsub.postUnsubscribe({ fcmToken: newTok, previousFcmToken: origTok, bucketId: unsubBucketId, bucketProof: origProof, topics: [] });
        assert(unsubRes.ok, `handlePushUnsubscribe with previousFcmToken must succeed`);
        const bRow = fixUnsub.db.buckets.get(unsubBucketId);
        assert(Number(bRow?.subscriber_count) === 0, `handlePushUnsubscribe must release old subscriber row via previousFcmToken proof (count=${bRow?.subscriber_count})`);
      }

      // R81B-2d: Cold hydration with ONLY silentlyMarkedTags (empty firedTags) must still call notifyServiceWorkerAlertFired
      {
        const domSilent = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv({ dom: domSilent, storage: true }, async ({ setGlobal }) => {
          const swPosted = [];
          setGlobal("navigator", { serviceWorker: { controller: { postMessage: m => swPosted.push(m) }, ready: Promise.resolve({ active: { postMessage: m => swPosted.push(m) } }) } });
          installMockNotification({ permission: "granted" });
          applyCityState(BAGHDAD_COORDS, "بغداد", "العراق", BAGHDAD_TZ, { withCityTimeZone: true, alertPrefs: normalizeAlertPrefs({ enabled: true, extraStations: true }) });
          state.firedToday = {};
          const silentOnlyDeed = { id: "deed_99", deedId: 99, slotKey: "0545", name: "دعاء", time: new Date("2026-12-25T05:45:00+03:00"), alertKind: "dua", url: "/aml?id=99", isDeedAlert: true };
          checkStationNotifications(new Date("2026-12-25T05:45:30+03:00"), [], [silentOnlyDeed], { isColdHydration: true, _swCacheHydrated: true });
          await flushMicrotasks();
          const marked = swPosted.filter(m => m?.type === "MARK_PRAYER_FIRED").flatMap(m => m.tags || []);
          assert(marked.includes("2026-12-25-deed-99-0545"), `Cold hydration with only silentlyMarkedTags must notify SW via MARK_PRAYER_FIRED (got ${JSON.stringify(marked)})`);
        });
      }

      // R81B-3a: unlockGestureAudio rejects -> _unlockedAudioEl stays null & bindGestureAudioUnlock re-arms so next gesture succeeds
      {
        const domU = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv({ dom: domU, storage: true }, async ({ setGlobal }) => {
          let attempts = 0;
          class FlakyAudio {
            constructor(src = "") { this.src = src; this.muted = false; this.preload = ""; this.currentTime = 0; }
            play() {
              attempts++;
              if (attempts === 1) return Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
              return Promise.resolve();
            }
            pause() {}
          }
          const winU = createMockEventTarget({ location: { href: "https://amli.local/" }, Audio: FlakyAudio });
          setGlobal("window", winU);
          setGlobal("Audio", FlakyAudio);
          setGlobal("navigator", { userActivation: { isActive: false }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15" });
          lazyHooks._unlockedAudioEl = null;
          bindGestureAudioUnlock(() => (lazyHooks._unlockedAudioEl ? null : { primeAudio: true, primeContext: false }));
          // Non-activating keys must not trigger unlock
          winU.dispatch("keydown", { type: "keydown", key: "Escape" });
          winU.dispatch("keydown", { type: "keydown", key: "ArrowDown" });
          assert(attempts === 0 && lazyHooks._unlockedAudioEl === null, `Non-activating keys must not invoke Audio.play()`);
          // First touch rejects -> _unlockedAudioEl stays null & listeners re-arm
          winU.dispatch("touchend", { type: "touchend" });
          await flushMicrotasks();
          assert(attempts === 1 && lazyHooks._unlockedAudioEl === null && winU.listenerCount("touchend") === 1, `Rejected play() must leave _unlockedAudioEl null and re-arm gesture listeners (attempts=${attempts}, el=${Boolean(lazyHooks._unlockedAudioEl)}, te=${winU.listenerCount("touchend")})`);
          // Second touch resolves -> _unlockedAudioEl committed & listeners detached
          winU.dispatch("touchend", { type: "touchend" });
          await flushMicrotasks();
          assert(attempts === 2 && lazyHooks._unlockedAudioEl instanceof FlakyAudio && winU.listenerCount("touchend") === 0, `Resolved play() on retry gesture must commit _unlockedAudioEl and detach listeners`);
          lazyHooks._unlockedAudioEl = null;
        });
      }

      // R81B-3b: Explicit banner ownership & reconcileClearedAdhanLease clears remote banner without touching local awaiting_gesture
      {
        const domL = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv({ dom: domL, storage: true }, async () => {
          writeAdhanLease({ tabId: "remote-tab-r81b", playbackId: "pb-1", label: "أذان الظهر", clipId: "adhan_najaf", stationName: "الظهر", startedAt: Date.now() });
          handleRemoteAdhanPlaying({ tabId: "remote-tab-r81b", playbackId: "pb-1", label: "أذان الظهر", clipId: "adhan_najaf", stationName: "الظهر" });
          assert(getAdhanBannerOwner() === "remote" && domL.byId.get("adhanBanner")?.hidden === false, `handleRemoteAdhanPlaying must mark banner owner as 'remote'`);
          writeAdhanLease(null);
          const cleared = reconcileClearedAdhanLease();
          assert(cleared === true && getAdhanBannerOwner() === "" && domL.byId.get("adhanBanner")?.hidden === true, `reconcileClearedAdhanLease must dismiss stale remote #adhanBanner when lease is null`);
        });
      }

      // R81B-3c: sw.js audio Range request returns 206 immediately and broadcasts ADHAN_AUDIO_CACHED once cache.put settles, updating notif-ui #alertCacheStatus
      {
        const swMsgs = [];
        const audioUrl = "https://amli.local/assets/audio/adhan-najaf.mp3";
        const swAudio = loadSwSandbox(SW_SOURCE, {
          origin: "https://amli.local",
          clients: [{ id: "c-audio", url: "https://amli.local/", postMessage: m => swMsgs.push(m) }],
          fetchImpl: async () => new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), { status: 200, headers: { "content-type": "audio/mpeg", "content-length": "8" } })
        });
        const rg = swAudio.dispatchFetch(audioUrl, { headers: { range: "bytes=0-3" } });
        const fetchRes = await rg.responsePromise;
        assert(fetchRes.status === 206, `SW audio Range request must return 206 immediately (got ${fetchRes.status})`);
        await rg.waitUntilPromise;
        await flushMicrotasks();
        const cachedMsg = swMsgs.find(m => m?.type === "ADHAN_AUDIO_CACHED" && m.url === audioUrl);
        assert(cachedMsg?.ok === true, `SW scheduleCachePut must broadcast ADHAN_AUDIO_CACHED with ok:true after cache.put settles (msgs=${JSON.stringify(swMsgs)})`);

        const domUi = createNotificationMockDocument({ page: "settings" });
        await withAlertClientEnv({ dom: domUi, storage: true }, async () => {
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "adhan_najaf" });
          const statusEl = domUi.byId.get("alertCacheStatus");
          if (statusEl) {
            statusEl.textContent = "جارٍ تجهيز مقطع الأذان...";
            statusEl.hidden = false;
            const handled = handleAdhanAudioCached({ type: "ADHAN_AUDIO_CACHED", url: resolveAdhanClipUrl("adhan_najaf"), ok: true });
            assert(handled === true && statusEl.textContent === "تم حفظ مقطع الأذان للتشغيل دون إنترنت.", `handleAdhanAudioCached must update #alertCacheStatus out of loading text (handled=${handled}, text=${statusEl.textContent})`);
            handleAdhanAudioCached({ type: "ADHAN_AUDIO_CACHED", url: resolveAdhanClipUrl("adhan_najaf"), ok: false });
            assert(statusEl.textContent.includes("تعذر حفظ المقطع"), `handleAdhanAudioCached(ok:false) must show fallback error text (text=${statusEl.textContent})`);
          }
        });
      }

      // --- Round 83 Wave 2 Regression Tests ---
      // R83W2-1a: boundaryWake dispatches due timed deeds after SW fired hydration while normal cold load suppresses them silently
      {
        const alertSyncMod = await import("../../assets/js/alert-sync.js");
        const deedStart = new Date("2026-06-15T06:00:00Z");
        const wakeNow = new Date(deedStart.getTime() + 50);
        const deedStation = {
          id: "deed_999",
          name: "دعاء العهد",
          time: deedStart,
          isCore: false,
          isDeedAlert: true,
          deedId: 999,
          alertPrefKey: "extraStations"
        };
        for (const [isWake, expectNotif] of [[true, true], [false, false]]) {
          const shownNotifs = [];
          const domW = createNotificationMockDocument({ page: "times" });
          await withAlertClientEnv({ dom: domW, storage: true }, async ({ setGlobal }) => {
            state.coords = BAGHDAD_COORDS;
            state.location = BAGHDAD_LOCATION;
            state.alertPrefs = normalizeAlertPrefs({ enabled: true, extraStations: true, soundMode: "off" });
            state.firedToday = {};
            const MockN = installMockNotification({ permission: "granted", onConstruct: (t, o) => shownNotifs.push({ t, o }) });
            setGlobal("Notification", MockN);
            const c = createMockCaches({ stateful: true });
            setGlobal("caches", c.caches);
            alertSyncMod.resetForegroundHydrationState();
            alertSyncMod.runForegroundAlertCycle(wakeNow, [deedStation], { syncSw: false, boundaryWake: isWake });
            await flushMicrotasks();
            await flushMicrotasks();
            await new Promise(r => setTimeout(r, 10));
            await flushMicrotasks();
            const firedCount = Object.keys(state.firedToday).filter(k => k.includes("deed_999")).length;
            assert(
              firedCount === 1 && (expectNotif ? shownNotifs.length >= 1 : shownNotifs.length === 0),
              `R83W2-1a (boundaryWake=${isWake}): expected notif=${expectNotif}, fired=1 (got notifs=${shownNotifs.length}, fired=${firedCount})`
            );
          });
        }
      }

      // R83W2-1b: computePassiveAlertBoundary secondary-page coords returns finite next-day Dhuhr before sunset & high-lat post-midnight prevPt eve
      {
        const preSunsetNow = new Date("2026-06-15T13:30:00Z"); // 16:30 Asia/Baghdad (after Dhuhr, before Sunset)
        const dhuhrOnlyPrefs = normalizeAlertPrefs({
          enabled: true, fajr: false, imsak: false, shuruq: false, dhuhr: true,
          asr: false, maghrib: false, isha: false, iftar: false,
          nightPrayer: false, nawafil: false, extraStations: false, hijriOccasions: false, preAlertMinutes: 0
        });
        const nextDhuhrRes = coreHooks._pab(preSunsetNow, dhuhrOnlyPrefs, {
          coords: BAGHDAD_COORDS,
          calcSettings: DEFAULT_CALC_SETTINGS,
          timeZone: BAGHDAD_TZ,
          hijriOffset: 0
        });
        assert(
          Number.isFinite(nextDhuhrRes.boundaryMs) && nextDhuhrRes.boundaryMs > preSunsetNow.getTime(),
          `R83W2-1b: secondary-page coords before sunset with only dhuhr enabled must return finite next-day boundaryMs (got ${nextDhuhrRes.boundaryMs})`
        );

        // High-latitude (Oslo in June): sunset/maghrib is near 22:45+02:00, eve occasion (maghrib+15m) can cross midnight or carry from prevPt
        const osloCoords = { lat: 64.1466, lng: -21.9426 }; // Reykjavik June: sunset ~23:55 UTC, maghrib+15m is post-midnight UTC
        const reykNow = new Date("2026-06-21T00:05:00Z");
        const occPrefs = normalizeAlertPrefs({
          enabled: true, fajr: false, imsak: false, shuruq: false, dhuhr: false,
          asr: false, maghrib: false, isha: false, iftar: false,
          nightPrayer: false, nawafil: false, extraStations: false, hijriOccasions: true, preAlertMinutes: 0
        });
        const prevPtRes = coreHooks._pab(reykNow, occPrefs, {
          coords: osloCoords,
          calcSettings: DEFAULT_CALC_SETTINGS,
          timeZone: "Atlantic/Reykjavik",
          hijriOffset: 0
        });
        assert(
          Number.isFinite(prevPtRes.boundaryMs) && prevPtRes.boundaryMs > reykNow.getTime() && prevPtRes.boundaryMs - reykNow.getTime() < 2 * 3600 * 1000,
          `R83W2-1b: high-lat secondary-page coords before post-midnight prevPt eve must return carried-over prevPt timestamp (got delta=${prevPtRes.boundaryMs - reykNow.getTime()})`
        );
      }

      // R83W2-1c: Persisted pageshow runs syncHijriRollover before onForegroundLifecycle("bfcache") & syncPageLiveState
      {
        const callOrder = [];
        const domPs = createMockDocument({ page: "tracker" }).doc;
        domPs.readyState = "complete";
        await withAlertClientEnv({ dom: domPs, storage: true }, async ({ setGlobal }) => {
          const winPs = createMockEventTarget({ location: { href: "https://amli.local/tracker.html" } });
          setGlobal("window", winPs);
          state.coords = BAGHDAD_COORDS;
          state.location = BAGHDAD_LOCATION;
          const origOnFg = lazyHooks.onForegroundLifecycle;
          const origCycle = coreHooks.runForegroundAlertCycleFromState;
          const origGetSunset = coreHooks.getSunsetBoundaries;
          try {
            let hijriRolled = false;
            state.hijri = { year: 1447, month: 8, day: 30 };
            lazyHooks.onForegroundLifecycle = reason => {
              if (reason === "bfcache") callOrder.push(`bfcache:${state.hijri?.month}/${state.hijri?.day}`);
            };
            coreHooks.runForegroundAlertCycleFromState = () => {
              callOrder.push(`sync:${state.hijri?.month}/${state.hijri?.day}`);
              return [];
            };
            bootPage({ pageId: "tracker", onRender: () => {} });
            callOrder.length = 0;
            // Force a stale hijri state that syncHijriRollover will advance
            const prevHijri = { ...state.hijri };
            state.hijri = { year: 1440, month: 1, day: 1 };
            winPs.dispatch("pageshow", { persisted: true });
            hijriRolled = state.hijri.year !== 1440;
            assert(
              hijriRolled && callOrder.length >= 1 && !callOrder[0].includes("1440") && !callOrder.some(c => c.endsWith(":1/1")),
              `R83W2-1c: persisted pageshow must roll over state.hijri before bfcache/syncPageLiveState (order=${JSON.stringify(callOrder)}, hijri=${JSON.stringify(state.hijri)})`
            );
            state.hijri = prevHijri;
          } finally {
            lazyHooks.onForegroundLifecycle = origOnFg;
            coreHooks.runForegroundAlertCycleFromState = origCycle;
            coreHooks.getSunsetBoundaries = origGetSunset;
          }
        });
      }

      // R83W2-2a & 2b: SW per-event push visibility tracker (concurrent push isolation) & unconditional pushCtx.excusedMuted
      {
        assert(!SW_SOURCE.includes("pushNotificationShownCount"), "R83W2-2a: sw.js must not contain module-level pushNotificationShownCount");
        let failSecondPushPrimary = true;
        const swConc = loadSwSandbox(SW_SOURCE, {
          origin: "https://amli.local",
          onShowNotification: async (title, opts) => {
            if (failSecondPushPrimary && opts?.tag?.includes("push-b-fail")) {
              failSecondPushPrimary = false;
              throw new Error("Simulated primary showNotification failure for Push B");
            }
            if (opts?.body?.includes("Push B") && !opts?.data?.fallback && !opts?.data?.coalesced) {
              throw new Error("Simulated bare fallback failure for Push B");
            }
          }
        });
        const evA = swConc.dispatchPush({ stationId: "fajr", stationName: "صلاة الفجر", tag: "2026-06-15-push-a-ok", fireAtUtc: Date.parse("2026-06-15T02:00:00Z") });
        const evB = swConc.dispatchPush({ stationId: "dhuhr", stationName: "صلاة الظهر", body: "Push B", tag: "2026-06-15-push-b-fail", fireAtUtc: Date.parse("2026-06-15T09:00:00Z") });
        await Promise.all([evA, evB]);
        const hasFallbackB = swConc.shownNotifs.some(n => n.opts?.data?.fallback === true);
        assert(
          swConc.shownNotifs.length >= 2 && hasFallbackB,
          `R83W2-2a: concurrent Push B failure must invoke fallback() even after Push A succeeds (shown=${swConc.shownNotifs.length}, hasFallbackB=${hasFallbackB})`
        );

        // R83W2-2b: pushCtx.excusedMuted === true mutes obligatory dhuhr even when schedule.excusedWindows has a past entry
        const swExc = loadSwSandbox(SW_SOURCE, {
          origin: "https://amli.local"
        });
        const pastStart = Date.parse("2026-06-10T00:00:00Z");
        const pastEnd = Date.parse("2026-06-10T23:59:59Z");
        await swExc.seedCache("amli-alerts-v2", [
          ["https://amli.local/__prayer_schedule__.json", jsonResponse({
            enabled: true,
            excusedPauseActive: false,
            excusedWindows: [{ startMs: pastStart, endMs: pastEnd }],
            stations: []
          })],
          ["https://amli.local/__push_context__.json", jsonResponse({
            excusedMuted: true,
            alertPrefs: { enabled: true, dhuhr: true }
          })]
        ]);
        await swExc.dispatchPush({
          stationId: "dhuhr",
          baseStationId: "dhuhr",
          stationName: "صلاة الظهر",
          tag: "2026-06-15-dhuhr-exc",
          fireAtUtc: Date.parse("2026-06-15T09:15:00Z")
        });
        assert(
          swExc.shownNotifs.length === 1 && swExc.shownNotifs[0].opts?.silent === true && swExc.shownNotifs[0].opts?.data?.excusedMuted === true,
          `R83W2-2b: pushCtx.excusedMuted=true must mute obligatory dhuhr even when schedule.excusedWindows is non-empty (got ${JSON.stringify(swExc.shownNotifs)})`
        );
      }

      // R83W2-3a & 3b: Async ctx.resume() chime-only listener detach & stale local playAdhanClip does not clobber active remote banner
      {
        await withAlertClientEnv({ dom: createNotificationMockDocument({ page: "times" }), storage: true }, async ({ setGlobal }) => {
          let resumeResolve = null;
          class AsyncResumeCtx {
            constructor() { this.state = "suspended"; }
            resume() {
              return new Promise(r => {
                resumeResolve = () => { this.state = "running"; r(); };
              });
            }
          }
          const winChime = createMockEventTarget({ location: { href: "https://amli.local/" }, AudioContext: AsyncResumeCtx });
          setGlobal("window", winChime);
          setGlobal("AudioContext", AsyncResumeCtx);
          setGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15" });
          lazyHooks._sharedAudioCtx = null;
          lazyHooks._unlockedAudioEl = null;
          state.alertPrefs = normalizeAlertPrefs({ enabled: true, soundMode: "soft", stationSoundModes: {} });
          armGestureAudioUnlock();
          assert(winChime.listenerCount("touchend") === 1, "R83W2-3a: chime-only mode must bind touchend");
          winChime.dispatch("touchend");
          assert(typeof resumeResolve === "function" && winChime.listenerCount("touchend") === 0, "R83W2-3a: listeners stay detached while async ctx.resume() is pending");
          resumeResolve();
          await flushMicrotasks();
          await flushMicrotasks();
          assert(lazyHooks._sharedAudioCtx?.state === "running" && winChime.listenerCount("touchend") === 0 && winChime.listenerCount("click") === 0, "R83W2-3a: chime-only mode must NOT re-arm listeners once async ctx.resume() settles to running");
          lazyHooks._sharedAudioCtx = null;
        });

        // R83W2-3b: Superseded local playAdhanClip rejecting/resolving after handleRemoteAdhanPlaying must NOT hide remote banner
        const domStale = createNotificationMockDocument({ page: "times" });
        await withAlertClientEnv({ dom: domStale, storage: true }, async ({ setGlobal }) => {
          let rejectStalePlay = null;
          class PendingPlayAudio {
            constructor() { this.paused = false; }
            play() { return new Promise((_, rej) => { rejectStalePlay = rej; }); }
            pause() { this.paused = true; }
          }
          setGlobal("Audio", PendingPlayAudio);
          setGlobal("window", { Audio: PendingPlayAudio, location: { href: "https://amli.local/" } });
          lazyHooks._unlockedAudioEl = null;
          const stalePromise = playAdhanClipDirect("adhan_najaf", { fromUserGesture: false, stationName: "صلاة الفجر" });
          await flushMicrotasks();
          writeAdhanLease({ tabId: "other-tab-r83w2", playbackId: "pb-remote-83", label: "أذان الفجر", clipId: "adhan_najaf", stationName: "الفجر", startedAt: Date.now() });
          handleRemoteAdhanPlaying({ tabId: "other-tab-r83w2", playbackId: "pb-remote-83", label: "أذان الفجر", clipId: "adhan_najaf", stationName: "الفجر" });
          assert(getAdhanBannerOwner() === "remote" && domStale.byId.get("adhanBanner")?.hidden === false, "R83W2-3b: remote banner must be open before stale local play settles");
          rejectStalePlay(new Error("Superseded local failure"));
          const staleRes = await stalePromise;
          assert(
            staleRes.reason === "cancelled" && getAdhanBannerOwner() === "remote" && domStale.byId.get("adhanBanner")?.hidden === false,
            `R83W2-3b: stale local playAdhanClip settlement must not hide active remote banner (res=${JSON.stringify(staleRes)}, owner=${getAdhanBannerOwner()}, hidden=${domStale.byId.get("adhanBanner")?.hidden})`
          );
          stopAdhanPlayback({ silent: true, broadcast: false });
        });
      }

      // R83W2-6: Coalesced deferred alert preference sync coordinator (debounce, cancel on disable, pagehide/hidden flush)
      {
        const domCo = createNotificationMockDocument({ page: "settings" });
        await withAlertClientEnv({ dom: domCo, storage: true }, async ({ setGlobal }) => {
          const timers = createFakeTimerScheduler();
          const winCo = createMockEventTarget({ location: { href: "https://amli.local/settings.html" } });
          setGlobal("window", winCo);
          setGlobal("setTimeout", timers.setTimeout);
          setGlobal("clearTimeout", timers.clearTimeout);
          const origBg = coreHooks.triggerBackgroundAlertSync;
          const origFg = coreHooks.runForegroundAlertCycleFromState;
          let bgCalls = [];
          let fgCalls = 0;
          try {
            coreHooks.triggerBackgroundAlertSync = opts => { bgCalls.push(opts); return null; };
            coreHooks.runForegroundAlertCycleFromState = () => { fgCalls++; return []; };
            state.alertPrefs = saveAlertPrefs(normalizeAlertPrefs({ enabled: true, imsak: true, shuruq: false, asr: false, isha: false }));
            const cardEl = domCo.byId.get("settingsAlertsCard") || domCo.doc.createElement("div");
            const makeToggle = (id, key, checked) => {
              let inp = domCo.byId.get(id);
              if (!inp) {
                inp = domCo.doc.createElement("input");
                inp.id = id;
                inp.type = "checkbox";
                inp.setAttribute("data-alert-key", key);
                cardEl.appendChild(inp);
              }
              inp.checked = checked;
              return inp;
            };
            const imsakEl = makeToggle("alertToggleImsak", "imsak", true);
            const shuruqEl = makeToggle("alertToggleShuruq", "shuruq", false);
            bindAlertToggleContainer(cardEl);

            // 1. Rapid toggles persist synchronously, defer sync, and coalesce into 1 force:false sync after 250ms
            imsakEl.checked = false; imsakEl.onchange();
            shuruqEl.checked = true; shuruqEl.onchange();
            assert(state.alertPrefs.imsak === false && state.alertPrefs.shuruq === true && loadAlertPrefs().shuruq === true, "R83W2-6: rapid toggles must persist state.alertPrefs and localStorage synchronously");
            assert(bgCalls.length === 0 && fgCalls === 0, `R83W2-6: rapid toggles must defer background/foreground sync (bg=${bgCalls.length}, fg=${fgCalls})`);
            timers.flushAll();
            assert(bgCalls.length === 1 && bgCalls[0]?.force === false && fgCalls === 1, `R83W2-6: rapid toggles must coalesce into 1 deferred sync with force:false (bg=${JSON.stringify(bgCalls)}, fg=${fgCalls})`);

            // 2. handleNotifDisableClick cancels pending deferred sync
            bgCalls = [];
            fgCalls = 0;
            shuruqEl.checked = false; shuruqEl.onchange();
            assert(timers.timers.size > 0, "R83W2-6: toggle must arm debounce timer");
            handleNotifDisableClick();
            assert(timers.timers.size === 0, "R83W2-6: handleNotifDisableClick must cancel pending deferred alert sync timer");

            // 3. pagehide and hidden visibilitychange flush immediately
            bgCalls = [];
            fgCalls = 0;
            state.alertPrefs = saveAlertPrefs(normalizeAlertPrefs({ enabled: true, imsak: true }));
            scheduleDeferredAlertPrefSync({ delayMs: 250 });
            assert(bgCalls.length === 0, "R83W2-6: scheduled sync must wait before pagehide");
            winCo.dispatch("pagehide");
            assert(bgCalls.length === 1 && timers.timers.size === 0, `R83W2-6: pagehide must flush pending deferred sync immediately (bg=${bgCalls.length})`);

            bgCalls = [];
            scheduleDeferredAlertPrefSync({ delayMs: 250 });
            domCo.doc.visibilityState = "hidden";
            domCo.doc.hidden = true;
            domCo.doc.dispatch("visibilitychange");
            assert(bgCalls.length === 1 && timers.timers.size === 0, `R83W2-6: hidden visibilitychange must flush pending deferred sync immediately (bg=${bgCalls.length})`);
          } finally {
            cancelDeferredAlertPrefSync();
            coreHooks.triggerBackgroundAlertSync = origBg;
            coreHooks.runForegroundAlertCycleFromState = origFg;
          }
        });
      }
    }

  return finish(`Multi-city precompute (${baghdadPre.rows.length} rows), RS256 JWT + OAuth2 cache, 2nd-level Cron precision (0 duplicates), D1 replenish, Worker API & SW push/dedup/excused verified`);
}

await runCli(import.meta.url, [validateAlerts, validateWebPush], { exitOnPass: true });
