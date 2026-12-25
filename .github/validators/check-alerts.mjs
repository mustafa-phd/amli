/**
 * Unified Alerts Validator (Schedule + Audio + Notification UI).
 * Merges check-alerts-schedule.mjs and check-alerts-audio.mjs.
 */
import { runCli, readText, repoPath, createAssert, runSourceChecks } from "./lib/load-data.mjs";
import {
  withMockEnv, withAlertEnv, createMockDocument, createMockServiceWorker, createMockStorage, createMockAudioClass, createMockAudioContextClass, createMockCaches, createFakeFrameScheduler, createNotificationMockDocument, installMockNotification, loadSwSandbox, runInVmSandbox, BAGHDAD_COORDS, BAGHDAD_LOCATION, BAGHDAD_TZ
} from "./lib/mocks.mjs";
import TzDate from "../../assets/js/state.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import "../../assets/js/worship-history.js";
import {
  state, coreHooks, lazyHooks, FIRED_ALERTS_KEY, ALERT_CATCHUP_MS, ALERT_PREFS_KEY, SHURUQ_TOGGLE_KEY, ASR_FADILA_TOGGLE_KEY, ISHA_OPT_TOGGLE_KEY, TIMER_FILTERS_STORAGE_KEY, EXCUSED_PAUSE_ACTIVE_KEY, WORSHIP_HISTORY_KEY, readExcusedPauseActive, normalizeAlertPrefs, loadAlertPrefs, onFirstUserInteraction } from "../../assets/js/state.js";
import { isExcusedPauseActiveCached } from "../../assets/js/ui-helpers.js";
import { resolveAlertKind, resolveStationSoundMode, getReferencedAdhanClipIds, buildStationNotificationCopy } from "../../assets/js/alert-prefs.js";
import {
  isIosSafariBrowser,
  playAlertChime,
  playAdhanClip,
  stopAdhanPlayback,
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
  reconcileStorageChangesOnVisible
} from "../../assets/js/core-app.js";
import { saveAlertPrefs, syncNotifBtn, syncAlertPrefsUI, bindAlertToggleContainer } from "../../assets/js/notif-ui.js";
import { buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import {
  ALERT_TONE_PATTERNS,
  getAlertToneNotes,
  isAdhanPlaying,
  handlePlayAdhanTrigger,
  playAdhanClip as playAdhanClipDirect,
  cacheAdhanClip,
  isAdhanClipCached,
  pruneUnusedAdhanCache
} from "../../assets/js/adhan-audio.js";


const buildCoreSlice = now => {
  worshipCache.key = "";
  return buildWorshipStations(now).filter(s => s?.isCore);
};

const ALERT_SOURCE_CHECKS = [
  {
    file: "assets/js/state.js",
    mustInclude: [
      ['id="notifPopover"', "shared-shell.js must inject #notifPopover"],
      ['const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";', "ALERT_PREFS_KEY must remain mafatih_alert_prefs_v1"],
      'id="notifManageSettingsLink"',
      'id="notifDisableBtn"'
    ],
    mustExclude: [
      ['id="notifAudioNote"', "shared-shell.js must inject #notifPopover without verbose #notifAudioNote"],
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
        "alertToggleAsr", "alertToggleMaghrib", "alertToggleIsha", "alertToggleImsak", "alertToggleMidnight",
        "alertToggleNightPrayer", "alertToggleHijriOccasions", "alertExtraStations", "alertPreOffsetSelect",
        "alertSoundSelect", "alertSoundPreviewBtn", "alertCacheStatus", "settingsCalcMethodRow",
        "settingsCalcMethodSummary", "settingsOpenCalcBtn"
      ].map(id => [`id="${id}"`, `settings.html must include #${id}`])
    ],
    mustExclude: [
      ...["settingsNotifStatusText", "settingsNotifAudioNote", "settingsNotifDefaultLocWarn", "settingsNotifPickCityBtn", "alertPerPrayerSounds"]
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
    mustInclude: [["alertTestNotifBtn", "notif-ui.js must bind #alertTestNotifBtn"]],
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
    file: "assets/js/alert-sync.js",
    mustInclude: [
      ["resolveStationSoundMode", "alert-sync.js must use resolveStationSoundMode"],
      ["foregroundCycleGuard", "alert-sync.js must use foregroundCycleGuard"],
      ["worshipCache.alertSpecials && isWorshipCacheValid(now)", "alert-sync.js getAlertSpecialStations must validate isWorshipCacheValid(now) before returning cached alertSpecials"],
      ['"/?focus=daily-deeds"', "assets/js/alert-sync.js must route Hijri occasion alerts to '/?focus=daily-deeds'"]
    ],
    mustExclude: [
      ["Notification.permission", "alert-sync.js must use cached getNotifPermission instead of direct Notification.permission reads"],
      ['"/calendar"', "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"],
      ["'/calendar'", "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"]
    ]
  },
  { file: "assets/js/adhan-audio.js", mustInclude: ["getReferencedAdhanClipIds", "resolveStationSoundMode"] },
  {
    file: "assets/js/catalog-store.js",
    mustInclude: ["coreHooks.schedulePostPaintIdleWork", "onFirstUserInteraction"],
    mustMatch: [[/hydrateCatalogState\(fresh\);\s*scheduleColdCatalogPersist\(fresh\);/, "catalog-store.js must schedule cold persistence after hydrateCatalogState(fresh) via scheduleColdCatalogPersist + onFirstUserInteraction"]]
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
  }
];

async function validateAlertsAudio() {
  const { errors, assert } = createAssert();
  const origSetTimeout = globalThis.setTimeout;
  const {
    shouldEagerLoadAlertSync,
    scheduleDeferredAlertSync,
    clearDeferredAlertTriggers
  } = await import("../../assets/js/pages/times.js");

  await withAlertEnv(
    {
      dom: createNotificationMockDocument({ page: "times" }),
      timers: true,
      globals: { caches: createMockCaches(true) },
      globalKeys: [
        "window", "Notification", "navigator", "Audio", "AudioContext",
        "fetch", "requestAnimationFrame", "cancelAnimationFrame"
      ],
      state: ["alertPrefs", "firedToday", "location", "stations"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
        stopAdhanPlayback();
      }
    },
    async ({ setGlobal, deleteGlobal, storage: ls, dom, timers: timerScheduler }) => {
      const setNavigator = value => setGlobal("navigator", value);
      const sleep = ms => new Promise(r => origSetTimeout(r, ms));
      const clearScheduledAlert = () => {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          coreHooks.scheduleNextStationAlert(new Date(), [], []);
        }
      };
      const mkPrefs = (overrides = {}) => ({ ...normalizeAlertPrefs({}), ...overrides });

      state.location = { name: "النجف", lat: 32.0, lon: 44.33, tz: "Asia/Baghdad", source: "city" };
      const activeTimers = timerScheduler.timers;

      // 0. Home page boot gate: shouldEagerLoadAlertSync & scheduleDeferredAlertSync (before manual alert-sync.js import)
      assert(typeof shouldEagerLoadAlertSync === "function", "times.js must export shouldEagerLoadAlertSync");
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
      await withMockEnv(
        {
          lazyHooks: { runForegroundAlertCycle: undefined },
          state: ["coords", "locationStatus", "stationsDayKey"]
        },
        async () => {
          const savedCache = { ...worshipCache };
          const resetWorshipCacheForBoot = () => {
            Object.assign(worshipCache, {
              baseKey: null, alertSpecials: null, baseTimes: null, nextBaseTimes: null,
              prevBaseTimes: null, nextTransitionMs: Infinity, validFromMs: -Infinity, key: null
            });
          };
          const prepBoot = ({ permState = "default", hasBeenActive = false, useRic = true, stations, prefs, resetCache = true } = {}) => {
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
          const futureMaghrib = (msOffset = 2 * 60 * 60 * 1000) => ({ id: "maghrib", name: "صلاة المغرب", time: new Date(Date.now() + msOffset), isCore: true });
          try {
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
              await sleep(30);
              assert(activeTimers.size > 0, `scheduleDeferredAlertSync (${ic.label}) idle callback must load alert-sync.js and run foreground alert cycle`);
              clearScheduledAlert();
            }

            // 0d-1. Passive tab boundary timer fires on arrival -> loads alert-sync.js without user interaction
            {
              const { idleTasks, doc: passiveDoc } = prepBoot({
                stations: [{ id: "dhuhr", name: "صلاة الظهر", time: new Date(Date.now() + 20), isCore: true }, futureMaghrib()],
                prefs: SOFT_PREFS
              });
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 0 && activeTimers.size === 1, "Passive boundary arrival test must arm 1 boundary timer without eager idle load");
              const [entry] = Array.from(activeTimers.values());
              activeTimers.clear();
              await sleep(30);
              entry.fn();
              await sleep(30);
              assert(passiveDoc.listenerCount() === 0 && activeTimers.size > 0, "Passive boundary timer arrival must clear listeners, load alert-sync.js, and schedule next station alert");
              clearScheduledAlert();
            }

            // 0d-2. Passive tab opened during ALERT_CATCHUP_MS schedules post-paint idle run immediately
            {
              const { idleTasks, doc: catchupDoc } = prepBoot({
                stations: [{ id: "dhuhr", name: "صلاة الظهر", time: new Date(Date.now() - 60 * 1000), isCore: true }, futureMaghrib()],
                prefs: SOFT_PREFS
              });
              scheduleDeferredAlertSync();
              assert(idleTasks.length === 1 && catchupDoc.listenerCount() === 0 && activeTimers.size === 0, `Passive tab inside ALERT_CATCHUP_MS must schedule post-paint idle run (idle=${idleTasks.length}, listeners=${catchupDoc.listenerCount()}, timers=${activeTimers.size})`);
              idleTasks[0].cb();
              await sleep(30);
              assert(activeTimers.size > 0, "ALERT_CATCHUP_MS idle callback must load alert-sync.js and run foreground alert cycle");
              clearScheduledAlert();
            }

            // 0d-3. preAlertMinutes offset, hijriOccasions anchors, nextTransitionMs fallback, and 2147483647ms clamp
            {
              const { idleTasks: preIdle } = prepBoot({
                stations: [futureMaghrib(14 * 60 * 1000)],
                prefs: mkPrefs({ enabled: true, soundMode: "soft", preAlertMinutes: 15, stationSoundModes: {} })
              });
              scheduleDeferredAlertSync();
              assert(preIdle.length === 1, "preAlertMinutes offset inside ALERT_CATCHUP_MS must schedule post-paint idle catchup");
              preIdle[0].cb();
              await sleep(30);
              clearScheduledAlert();

              // hijriOccasions anchors (sunrise + 30m, fajr + 60m fallback, maghrib + 15m) & nextTransitionMs fallback
              const { doc: occDoc } = prepBoot({
                stations: [],
                prefs: mkPrefs({ enabled: true, soundMode: "soft", hijriOccasions: true, stationSoundModes: {} })
              });
              for (const [label, setup, minM, maxM] of [
                ["hijriOccasions sunrise + 30m", () => { worshipCache.baseTimes = { pt: { sunrise: new Date(Date.now() + 20 * 60 * 1000), maghrib: new Date(Date.now() + 5 * 60 * 60 * 1000) } }; }, 49, 51],
                ["hijriOccasions maghrib + 15m", () => { worshipCache.baseTimes = { pt: { fajr: new Date(Date.now() + 2 * 60 * 60 * 1000), maghrib: new Date(Date.now() + 30 * 60 * 1000) } }; }, 44, 46],
                ["nextTransitionMs fallback", () => { resetWorshipCacheForBoot(); state.stations = [{ id: "subh", name: "صلاة الفجر", time: new Date(Date.now() - 3 * 60 * 60 * 1000), isCore: true }]; worshipCache.nextTransitionMs = Date.now() + 90 * 60 * 1000; state.alertPrefs = SOFT_PREFS; }, 89, 91]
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

            // 0d-4. tickWorshipClock rollover loads alert-sync.js when now >= deferredAlertBoundaryMs (even if setTimeout was throttled)
            {
              const { doc: tickDoc } = prepBoot({ prefs: SOFT_PREFS });
              state.coords = { lat: 32.0, lng: 44.33 };
              state.location = { name: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
              state.locationStatus = "ready";
              const nowRef = new Date();
              syncHijriRollover(nowRef);
              const builtStations = buildWorshipStations(nowRef);
              state.stations = [
                { id: "dhuhr", name: "صلاة الظهر", time: new Date(Date.now() + 20), isCore: true },
                futureMaghrib(),
                ...builtStations.filter(s => s && s.id !== "dhuhr" && s.id !== "maghrib")
              ];
              state.stationsDayKey = getIslamicDayKey(nowRef);
              Object.assign(worshipCache, { validFromMs: Date.now() - 60 * 1000, nextTransitionMs: Date.now() + 60 * 60 * 1000, coreStations: null, alertSpecials: null, nextBaseTimes: null });

              scheduleDeferredAlertSync();
              assert(activeTimers.size === 1, "tickWorshipClock rollover test must arm 1 boundary timer");
              const [[boundaryTimerId]] = Array.from(activeTimers.entries());
              await sleep(30);
              coreHooks.tickWorshipClock?.();
              assert(!activeTimers.has(boundaryTimerId) && tickDoc.listenerCount() === 0, "tickWorshipClock rollover must clear deferred boundary timer and interaction listeners synchronously");
              await sleep(30);
              assert(activeTimers.size > 0, "tickWorshipClock rollover must load alert-sync.js and run foreground alert cycle when boundary has arrived");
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
              await sleep(30);
              assert(activeTimers.size > 0, `scheduleDeferredAlertSync (${pc.label}) idle callback must load alert-sync.js and run foreground alert cycle`);
              clearScheduledAlert();
            }

            // Once lazyHooks.runForegroundAlertCycle is loaded, scheduleDeferredAlertSync is a no-op
            const { idleTasks: alreadyLoadedIdle, doc: loadedDoc } = prepBoot({ prefs: mkPrefs({ enabled: true, soundMode: "soft" }), resetCache: false });
            lazyHooks.runForegroundAlertCycle = () => {};
            scheduleDeferredAlertSync();
            assert(alreadyLoadedIdle.length === 0 && activeTimers.size === 0 && loadedDoc.listenerCount() === 0, "scheduleDeferredAlertSync must no-op when runForegroundAlertCycle is already loaded");
          } finally {
            clearDeferredAlertTriggers();
            Object.assign(worshipCache, savedCache);
            setGlobal("document", dom.doc);
          }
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
      await new Promise(r => origSetTimeout(r, 10));

      assert(audioPlayCalls === 1, `[${permState}] expected 1 Adhan Audio.play call, got ${audioPlayCalls}`);
      assert(dom.byId.get("adhanBanner").hidden === false, `[${permState}] #adhanBanner should be visible`);
      assert(Object.keys(state.firedToday).some(k => k.endsWith("-dhuhr")), `[${permState}] firedToday must record dhuhr`);
      assert(Boolean(ls.getItem(FIRED_ALERTS_KEY)), `[${permState}] FIRED_ALERTS_KEY must be persisted`);

      // Calling checkStationNotifications again must NOT duplicate audio
      checkFn(now, stations);
      await new Promise(r => origSetTimeout(r, 10));
      assert(audioPlayCalls === 1, `[${permState}] duplicate checkStationNotifications must not replay audio`);

      // OS notification & SW sync gating
      swSyncFn(now, stations, true);
      await new Promise(r => origSetTimeout(r, 10));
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
    const OffAudio = createMockAudioClass({
      onPlay: () => { offAudioCalls++; return Promise.resolve(); }
    });
    setGlobal("Audio", OffAudio);
    setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: OffAudio });
    deleteGlobal("Notification");
    checkFn(now, stations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(offAudioCalls === 0, "soundMode === 'off' must not play Adhan audio");
    assert(dom.byId.get("adhanBanner").hidden === true, "soundMode === 'off' must keep #adhanBanner hidden");
    assert(Object.keys(state.firedToday).some(k => k.endsWith("-dhuhr")), "soundMode === 'off' must still record fired key");

    // 3. Autoplay rejection fallback for playAdhanClip
    stopAdhanPlayback();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), soundMode: "adhan_najaf" });
    let rejectOnce = true;
    let adhanGesturePlays = 0;
    const RejectingAudio = createMockAudioClass({
      onPlay: () => {
        if (rejectOnce) {
          rejectOnce = false;
          return Promise.reject(new Error("NotAllowedError"));
        }
        adhanGesturePlays++;
        return Promise.resolve();
      }
    });
    setGlobal("Audio", RejectingAudio);
    setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: RejectingAudio });
    const blockedRes = await playAdhanClip("adhan_najaf", { fromUserGesture: false, stationName: "صلاة الظهر" });
    assert(blockedRes.reason === "autoplay-blocked", "playAdhanClip must return autoplay-blocked on Audio.play rejection");
    assert(dom.byId.get("adhanBanner").hidden === false, "#adhanBanner must remain visible on autoplay block");
    assert(dom.byId.get("adhanBannerPlayBtn").hidden === false, "#adhanBannerPlayBtn must be visible on autoplay block");
    handleAdhanBannerPlayClick(dom.byId.get("adhanBannerPlayBtn"));
    await new Promise(r => origSetTimeout(r, 10));
    assert(adhanGesturePlays === 1, "Clicking #adhanBannerPlayBtn must start Adhan playback");

    // 4. Autoplay fallback for playAlertChime when AudioContext is suspended
    stopAdhanPlayback();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), soundMode: "soft" });
    let chimeOscStarts = 0;
    let ctxResumes = 0;
    const MockSuspendedAudioContext = createMockAudioContextClass({
      initialState: "suspended",
      onResume: () => { ctxResumes++; },
      onOscillatorStart: () => { chimeOscStarts++; }
    });
    setGlobal("AudioContext", MockSuspendedAudioContext);
    setGlobal("window", { location: { href: "https://amli.local/index.html" }, AudioContext: MockSuspendedAudioContext });
    const chimeBlocked = playAlertChime("soft", { fromUserGesture: false, stationName: "صلاة العصر" });
    assert(chimeBlocked === false, "playAlertChime must return false when AudioContext is suspended without user gesture");
    assert(dom.byId.get("adhanBanner").hidden === false, "#adhanBanner must appear when chime is autoplay-blocked");
    assert(dom.byId.get("adhanBannerPlayBtn").hidden === false, "#adhanBannerPlayBtn must be visible for blocked chime");
    assert(dom.byId.get("adhanBannerPlayBtn").dataset.clipId === "soft", "#adhanBannerPlayBtn dataset.clipId must store chime mode");
    handleAdhanBannerPlayClick(dom.byId.get("adhanBannerPlayBtn"));
    assert(ctxResumes >= 1, "Tapping #adhanBannerPlayBtn for blocked chime must resume AudioContext");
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

      let cacheOpenCount = 0;
      let cacheMatchCount = 0;
      let cachePutCount = 0;
      let fetchCalls = 0;
      const cacheMap = new Map();
      const fakeCache = {
        async match(url) {
          cacheMatchCount++;
          return cacheMap.get(url);
        },
        async put(url, res) {
          cachePutCount++;
          cacheMap.set(url, res);
        },
        async keys() {
          return Array.from(cacheMap.keys(), url => ({ url }));
        },
        async delete(req) {
          const url = typeof req === "string" ? req : req?.url;
          return cacheMap.delete(url);
        }
      };
      setGlobal("caches", {
        async open() {
          cacheOpenCount++;
          return fakeCache;
        }
      });
      setGlobal("fetch", async url => {
        fetchCalls++;
        return {
          ok: true,
          status: 200,
          url,
          clone() { return this; },
          async blob() { return new Blob(["mock-mp3"], { type: "audio/mpeg" }); }
        };
      });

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
        onPlay: inst => {
          syncPlayCalls++;
          lastAudioSrc = inst.src;
          return Promise.resolve();
        }
      });
      setGlobal("Audio", SyncAudio);
      setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: SyncAudio });

      // 7a. Synchronous audio.play() before any await, deferred cacheAdhanClip, and zero synchronous getBoundingClientRect()
      const playPromise = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الظهر" });
      assert(syncPlayCalls === 1, `playAdhanClip must call audio.play() synchronously on online playback (got ${syncPlayCalls})`);
      assert(fetchCalls === 0, `playAdhanClip must defer cacheAdhanClip until after audio.play() resolves (sync fetchCalls=${fetchCalls})`);
      assert(lastAudioSrc.endsWith("/assets/audio/adhan-najaf.mp3"), `Synchronous online playback must use static MP3 URL, got ${lastAudioSrc}`);
      assert(rectReadCount === 0, `showAdhanBanner must trigger 0 synchronous getBoundingClientRect() reads (got ${rectReadCount})`);
      assert(bannerFrames.getPendingCount() === 1, `showAdhanBanner must schedule banner measurement in requestAnimationFrame (got ${bannerFrames.getPendingCount()})`);

      const playRes = await playPromise;
      assert(playRes.played === true && playRes.cached === true, `Online playAdhanClip must resolve played=true and cached=true (got ${JSON.stringify(playRes)})`);
      assert(fetchCalls === 1 && cachePutCount === 1, `Fallback cacheAdhanClip (no SW cache) must fetch and cache clip once (fetch=${fetchCalls}, put=${cachePutCount})`);

      // 7a-ii. When Service Worker populates amli-audio-v2 during audio.play(), deferred cacheAdhanClip hits cache and skips fetch()
      const swPlayAudio = createMockAudioClass({
        onPlay: inst => {
          syncPlayCalls++;
          lastAudioSrc = inst.src;
          cacheMap.set(inst.src, { ok: true, status: 200, url: inst.src, clone() { return this; }, async blob() { return new Blob(["sw-cached-mp3"], { type: "audio/mpeg" }); } });
          return Promise.resolve();
        }
      });
      setGlobal("Audio", swPlayAudio);
      setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: swPlayAudio });
      const swPlayPromise = playAdhanClipDirect("adhan_hijaz", { fromUserGesture: true, stationName: "صلاة الفجر" });
      assert(syncPlayCalls === 2, `playAdhanClip must call audio.play() synchronously when SW caches clip (got ${syncPlayCalls})`);
      const swPlayRes = await swPlayPromise;
      assert(swPlayRes.played === true && swPlayRes.cached === true && fetchCalls === 1 && cachePutCount === 1, `Deferred cacheAdhanClip must hit SW-populated amli-audio-v2 and skip fetch() (res=${JSON.stringify(swPlayRes)}, fetch=${fetchCalls}, put=${cachePutCount})`);
      setGlobal("Audio", SyncAudio);
      setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: SyncAudio });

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
      assert(cacheOpenCount === 1, `caches.open() must be called at most once per globalThis.caches instance (got ${cacheOpenCount})`);
      assert(fetchCalls === 2, `Concurrent cacheAdhanClip calls for same clipId must deduplicate fetch (expected 2 total, got ${fetchCalls})`);

      // 7d. Swapping globalThis.caches resets memoized handle; non-autoplay NetworkError skips cacheAdhanClip and falls back directly to getCachedAdhanBlobUrl
      let secondOpenCount = 0;
      let networkErrorFetchCalls = 0;
      const emptyCache = {
        async match() { return undefined; },
        async put() {},
        async keys() { return []; },
        async delete() { return false; }
      };
      setGlobal("caches", {
        async open() {
          secondOpenCount++;
          return emptyCache;
        }
      });
      setGlobal("fetch", async ({ setGlobal, deleteGlobal }) => {
        networkErrorFetchCalls++;
        return { ok: false, status: 503 };
      });
      const NetworkFailAudio = createMockAudioClass({
        onPlay: () => Promise.reject(new Error("NetworkError"))
      });
      setGlobal("Audio", NetworkFailAudio);
      setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: NetworkFailAudio });
      const uncachedFailRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: true, stationName: "صلاة المغرب" });
      assert(secondOpenCount === 1, `New globalThis.caches instance must open once (got ${secondOpenCount})`);
      assert(networkErrorFetchCalls === 0, `Non-autoplay NetworkError must skip cacheAdhanClip and avoid extra fetch() (got ${networkErrorFetchCalls})`);
      assert(uncachedFailRes.played === false && uncachedFailRes.cached === false && uncachedFailRes.reason === "unavailable", `Non-autoplay online playback error with uncached clip must return unavailable (got ${JSON.stringify(uncachedFailRes)})`);
      assert(bannerEl.hidden === true, "Uncached unavailable fallback must hide #adhanBanner");

      // 7e. Non-autoplay online error with cached clip falls back to cached playback without calling fetch()
      let fallbackCalls = 0;
      const FallbackAudio = createMockAudioClass({
        onPlay: () => {
          fallbackCalls++;
          if (fallbackCalls === 1) return Promise.reject(new Error("NetworkError"));
          return Promise.resolve();
        }
      });
      setGlobal("Audio", FallbackAudio);
      setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: FallbackAudio });
      setGlobal("caches", {
        async open() { return fakeCache; }
      });
      const cachedFallbackRes = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة العشاء" });
      assert(cachedFallbackRes.played === true && cachedFallbackRes.cached === true && fallbackCalls === 2 && networkErrorFetchCalls === 0, `Non-autoplay online error with cached clip must fall back to cached playback without fetch (got ${JSON.stringify(cachedFallbackRes)}, calls=${fallbackCalls}, fetches=${networkErrorFetchCalls})`);

      // 7f. NotAllowedError autoplay-blocked branch still calls cacheAdhanClip so the clip is cached before the user taps Play
      let autoplayFetchCalls = 0;
      setGlobal("fetch", async url => {
        autoplayFetchCalls++;
        return {
          ok: true,
          status: 200,
          url,
          clone() { return this; },
          async blob() { return new Blob(["mock-mashhad"], { type: "audio/mpeg" }); }
        };
      });
      const AutoplayBlockedAudio = createMockAudioClass({
        onPlay: () => Promise.reject(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
      });
      setGlobal("Audio", AutoplayBlockedAudio);
      setGlobal("window", { location: { href: "https://amli.local/index.html" }, Audio: AutoplayBlockedAudio });
      const autoplayBlockedRes = await playAdhanClipDirect("adhan_mashhad", { fromUserGesture: false, stationName: "صلاة الفجر" });
      assert(autoplayBlockedRes.played === false && autoplayBlockedRes.cached === true && autoplayBlockedRes.reason === "autoplay-blocked" && autoplayFetchCalls === 1, `NotAllowedError branch must cache clip via cacheAdhanClip (res=${JSON.stringify(autoplayBlockedRes)}, fetchCalls=${autoplayFetchCalls})`);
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
  assert(
    resolveAlertKind("subh") === "adhan" &&
      resolveAlertKind("dhuhr") === "adhan" &&
      resolveAlertKind("imsak", { fastingType: "obligatory" }) === "adhan" &&
      resolveAlertKind("imsak", { fastingType: "recommended" }) === "prayer" &&
      resolveAlertKind("dhuhr", { isPreAlert: true }) === "prayer" &&
      resolveAlertKind("hijri_occ_12_18", { isHijriOccasion: true }) === "dua" &&
      resolveAlertKind("eve_deeds") === "dua",
    "resolveAlertKind must distinguish adhan (obligatory prayers + obligatory fasting imsak), prayer (pre-alerts + non-obligatory stations), and dua (occasions/devotional deeds)"
  );
  const prayerToneNotes = getAlertToneNotes("prayer");
  const duaToneNotes = getAlertToneNotes("dua");
  assert(
    Array.isArray(prayerToneNotes) &&
      Array.isArray(duaToneNotes) &&
      prayerToneNotes.length >= 3 &&
      duaToneNotes.length >= 3 &&
      ALERT_TONE_PATTERNS.prayer === prayerToneNotes &&
      ALERT_TONE_PATTERNS.dua === duaToneNotes &&
      JSON.stringify(prayerToneNotes.map(n => n.freq)) !== JSON.stringify(duaToneNotes.map(n => n.freq)),
    "Prayer and Dua alert tones must have distinct frequency sequences"
  );
  const obligImsakCopy = buildStationNotificationCopy({
    stationId: "imsak",
    stationName: "الإمساك",
    formattedTime: "04:40 ص",
    fastingType: "obligatory"
  });
  const recImsakCopy = buildStationNotificationCopy({
    stationId: "imsak",
    stationName: "الإمساك",
    formattedTime: "04:40 ص",
    fastingType: "recommended"
  });
  assert(
    obligImsakCopy.alertKind === "adhan" &&
      obligImsakCopy.url === "/?playAdhan=imsak&fastingType=obligatory" &&
      recImsakCopy.alertKind === "prayer" &&
      recImsakCopy.url === "/",
    `Obligatory vs recommended Imsak notification copy mismatch (oblig=${JSON.stringify(obligImsakCopy)}, rec=${JSON.stringify(recImsakCopy)})`
  );

  // Obligatory fasting Imsak trigger + Stop button lifecycle + distinct Dua vs Prayer Web Audio playback
  await withAlertEnv(
    {
      globalKeys: ["Audio", "AudioContext", "URL", "fetch", "caches", "Notification"],
      state: ["alertPrefs"],
      cleanup() { stopAdhanPlayback(); }
    },
    async ({ setGlobal }) => {
      const dom = createNotificationMockDocument({ page: "times" });
      setGlobal("document", dom.doc);
      setGlobal("window", { location: { href: "https://example.com/" } });
      setGlobal("caches", createMockCaches().caches);
      setGlobal("fetch", async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
      const playedSrcs = [];
      let pauseCount = 0;
      const FakeAudio = class {
        constructor(src) {
          this.src = src;
          this.paused = true;
          this.currentTime = 0;
          playedSrcs.push(src);
        }
        play() {
          this.paused = false;
          return Promise.resolve();
        }
        pause() {
          this.paused = true;
          pauseCount++;
        }
      };
      setGlobal("Audio", FakeAudio);
      globalThis.window.Audio = FakeAudio;

      state.alertPrefs = normalizeAlertPrefs({ soundMode: "adhan_najaf" });
      const imsakRes = await handlePlayAdhanTrigger("imsak", "", { fastingType: "obligatory" });
      assert(
        imsakRes.played === true &&
          playedSrcs.length === 1 &&
          playedSrcs[0].includes("adhan-najaf.mp3") &&
          isAdhanPlaying() === true &&
          dom.byId.get("adhanBanner")?.hidden === false &&
          dom.byId.get("adhanStopBtn")?.hidden === false &&
          dom.byId.get("adhanBannerText")?.textContent.includes("إمساك الصيام الواجب"),
        `Obligatory fasting Imsak trigger must play Adhan and show #adhanStopBtn (res=${JSON.stringify(imsakRes)})`
      );
      stopAdhanPlayback();
      assert(
        pauseCount === 1 && isAdhanPlaying() === false && dom.byId.get("adhanBanner")?.hidden === true,
        "Stopping Adhan playback must immediately pause Audio and hide #adhanBanner"
      );

      // Distinct frequencies played for Prayer vs Dua tones via AudioContext
      const recordedFreqs = [];
      const FakeAudioCtx = class {
        constructor() {
          this.state = "running";
          this.currentTime = 0;
          this.destination = {};
        }
        createOscillator() {
          const osc = {
            type: "sine",
            frequency: { setValueAtTime: f => recordedFreqs.push(f) },
            connect() {},
            start() {},
            stop() {}
          };
          return osc;
        }
        createGain() {
          return {
            gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
            connect() {}
          };
        }
      };
      setGlobal("AudioContext", FakeAudioCtx);
      globalThis.window.AudioContext = FakeAudioCtx;

      recordedFreqs.length = 0;
      const prayerPlayed = playAlertChime("prayer", { fromUserGesture: true });
      const prayerFreqs = [...recordedFreqs];
      recordedFreqs.length = 0;
      const duaPlayed = playAlertChime("dua", { fromUserGesture: true });
      const duaFreqs = [...recordedFreqs];
      assert(
        prayerPlayed === true &&
          duaPlayed === true &&
          prayerFreqs.length === prayerToneNotes.length &&
          duaFreqs.length === duaToneNotes.length &&
          JSON.stringify(prayerFreqs) !== JSON.stringify(duaFreqs),
        `Prayer and Dua chimes must play distinct oscillator frequencies (prayer=${JSON.stringify(prayerFreqs)}, dua=${JSON.stringify(duaFreqs)})`
      );
    }
  );

  // Referenced Adhan clips must include both global and per-prayer clips
  const clips = getReferencedAdhanClipIds(customPrefs);
  assert(clips instanceof Set && clips.has("adhan_najaf") && clips.has("adhan_hijaz") && clips.size === 2, `Expected 2 referenced clips, got ${JSON.stringify([...clips])}`);
  assert(normDefault.imsak === true && normDefault.midnight === false && normDefault.nightPrayer === false && normDefault.extraStations === false, "Default imsak must be true while midnight/nightPrayer/extraStations remain false");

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
        globalKeys: ["window", "document", "localStorage", "Notification", "navigator", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "setTimeout", "clearTimeout"],
        state: ["alertPrefs", "firedToday", "location", "stations"],
        lazyHooks: { runForegroundAlertCycle: undefined },
        cleanup() {
          if (typeof coreHooks.scheduleNextStationAlert === "function") {
            try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
          }
        }
      },
      async ({ setGlobal, deleteGlobal }) => {
        // 9a. Post-paint rAF -> rIC gating & document.hidden bypass for schedulePostPaintIdleWork, scheduleDeferredAlertSync, and rescheduleAlertsIfChanged
        const frames = createFakeFrameScheduler();
        const ricQueue = [];
        setGlobal("requestAnimationFrame", frames.requestAnimationFrame);
        setGlobal("cancelAnimationFrame", frames.cancelAnimationFrame);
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
        await new Promise(r => origSetTimeout(r, 20));
        lazyHooks.runForegroundAlertCycle = undefined;

        setGlobal("document", { hidden: true });
        scheduleDeferredAlertSync();
        assert(frames.getPendingCount() === 0, `Hidden tab: scheduleDeferredAlertSync must skip rAF (got ${frames.getPendingCount()} queued)`);
        assert(winIdle.length === 1 && winIdle[0].opts?.timeout === 2000, "Hidden tab: scheduleDeferredAlertSync must schedule requestIdleCallback({ timeout: 2000 }) directly without rAF");
        winIdle.shift().cb();
        await new Promise(r => origSetTimeout(r, 20));

        // rescheduleAlertsIfChanged waits for rAF when visible, skips rAF and uses setTimeout(..., 0) when hidden
        const rescheduleTimers = [];
        const prevSetTimeout9a = globalThis.setTimeout;
        const prevClearTimeout9a = globalThis.clearTimeout;
        const prevSchedAlert9a = coreHooks.scheduleNextStationAlert;
        const prevBgSync9a = coreHooks.triggerBackgroundAlertSync;
        let schedAlertCalls = 0;
        let bgSyncCalls = 0;
        setGlobal("setTimeout", (fn, delay) => { rescheduleTimers.push({ fn, delay }); return rescheduleTimers.length; });
        setGlobal("clearTimeout", () => {});
        coreHooks.scheduleNextStationAlert = () => { schedAlertCalls++; };
        coreHooks.triggerBackgroundAlertSync = () => { bgSyncCalls++; };
        try {
          const fakeCoreStations = () => [{ id: "dhuhr", name: "صلاة الظهر", time: new Date(Date.now() + 60000), isCore: true }];

          setGlobal("document", { hidden: false });
          rescheduleAlertsIfChanged(true, fakeCoreStations);
          assert(frames.getPendingCount() === 1 && rescheduleTimers.length === 0, "Visible tab: rescheduleAlertsIfChanged must wait for rAF before setTimeout");
          frames.flushNext();
          assert(rescheduleTimers.length === 1 && rescheduleTimers[0].delay === 0, "Visible tab: rescheduleAlertsIfChanged must queue setTimeout(..., 0) after rAF");
          rescheduleTimers.shift().fn();
          assert(schedAlertCalls === 1 && bgSyncCalls === 1, "Visible tab: rescheduleAlertsIfChanged must run alert reschedule after rAF + timer");

          setGlobal("document", { hidden: true });
          rescheduleAlertsIfChanged(true, fakeCoreStations);
          assert(frames.getPendingCount() === 0, `Hidden tab: rescheduleAlertsIfChanged must skip rAF (got ${frames.getPendingCount()} queued)`);
          assert(rescheduleTimers.length === 1 && rescheduleTimers[0].delay === 0, "Hidden tab: rescheduleAlertsIfChanged must fall back directly to setTimeout(..., 0)");
          rescheduleTimers.shift().fn();
          assert(schedAlertCalls === 2 && bgSyncCalls === 2, "Hidden tab: rescheduleAlertsIfChanged must execute alert reschedule without rAF");
        } finally {
          setGlobal("setTimeout", prevSetTimeout9a);
          setGlobal("clearTimeout", prevClearTimeout9a);
          coreHooks.scheduleNextStationAlert = prevSchedAlert9a;
          coreHooks.triggerBackgroundAlertSync = prevBgSync9a;
          setGlobal("document", undefined);
        }

        // 9b. Cold catalog persistence defers catalog-sync.js import until user interaction or tab hide
        {
          const coldCatalogStore = await import("../../assets/js/catalog-store.js?coldPersistCheck=1");
          const prevPostPaint = coreHooks.schedulePostPaintIdleWork;
          const scheduledIdleFns = [];
          coreHooks.schedulePostPaintIdleWork = (fn, timeoutMs) => {
            scheduledIdleFns.push({ fn, timeoutMs });
          };
          const makeColdDoc = () => createMockDocument().doc;
          try {
            // Cold visit with document.addEventListener defers idle persist until tab hide or user interaction
            const docVis = makeColdDoc();
            setGlobal("document", docVis);
            coldCatalogStore.scheduleColdCatalogPersist({ catalogScope: "home", data: [{ id: 1 }] });
            coldCatalogStore.scheduleColdCatalogPersist({ catalogScope: "home", data: [{ id: 2 }] });
            assert(scheduledIdleFns.length === 0, "Cold scheduleColdCatalogPersist must NOT schedule idle persist before interaction or tab hide");
            assert(docVis.listenerCount("pointerdown") === 1 && docVis.listenerCount("keydown") === 1 && docVis.listenerCount("click") === 1 && docVis.listenerCount("visibilitychange") === 1, `Cold scheduleColdCatalogPersist must deduplicate interaction + visibilitychange listeners (got ${docVis.listenerCount()})`);
            docVis.dispatch("visibilitychange");
            assert(scheduledIdleFns.length === 0 && docVis.listenerCount("visibilitychange") === 1, "visibilitychange while visible must NOT trigger cold catalog persist");
            docVis.visibilityState = "hidden";
            docVis.dispatch("visibilitychange");
            assert(scheduledIdleFns.length === 1 && docVis.listenerCount() === 0, "visibilitychange to hidden must flush cold catalog persist and clean up listeners");

            // User interaction also triggers cold catalog persist
            scheduledIdleFns.length = 0;
            const docInteract = makeColdDoc();
            setGlobal("document", docInteract);
            coldCatalogStore.scheduleColdCatalogPersist({ catalogScope: "home", data: [{ id: 3 }] });
            assert(scheduledIdleFns.length === 0, "Cold scheduleColdCatalogPersist must wait for interaction");
            docInteract.dispatch("pointerdown");
            assert(scheduledIdleFns.length === 1 && docInteract.listenerCount() === 0, "pointerdown must flush cold catalog persist and clean up all listeners");

            // Missing document.addEventListener falls back to immediate idle scheduling
            scheduledIdleFns.length = 0;
            setGlobal("document", { querySelector() { return null; } });
            coldCatalogStore.scheduleColdCatalogPersist({ catalogScope: "home", data: [{ id: 4 }] });
            assert(scheduledIdleFns.length === 1, "scheduleColdCatalogPersist must fall back to immediate idle persist when document.addEventListener is unavailable");
          } finally {
            coreHooks.schedulePostPaintIdleWork = prevPostPaint;
            setGlobal("document", undefined);
          }
        }

        // 9b. Reactive Notification.permission cache: zero steady-state getter reads, onchange & ref-swap refresh
        let permGetterReads = 0;
        let backingPerm = "default";
        let permStatusObj = null;
        let swPosts = 0;
        const swReg = {
          active: { postMessage(msg) { if (msg?.type === "SYNC_PRAYER_SCHEDULE") swPosts++; } },
          showNotification() { return Promise.resolve(); }
        };
        setGlobal("navigator", {
          userAgent: "Mozilla/5.0 (Linux; Android 14)",
          serviceWorker: createMockServiceWorker({ reg: swReg }),
          permissions: {
            query: async ({ setGlobal, deleteGlobal }) => {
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
        setGlobal("setTimeout", () => 1);
        setGlobal("clearTimeout", () => {});
        state.location = { name: "النجف", lat: 32.0, lon: 44.33, tz: "Asia/Baghdad", source: "city" };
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
        await new Promise(r => origSetTimeout(r, 10));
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

  return {
    name: "alerts-audio",
    ok: errors.length === 0,
    errors,
    summary: "Foreground scheduling/dispatch verified across default/denied/granted/unsupported states, soundMode=off silence, Adhan & chime autoplay banner fallback, iOS Safari A2HS guidance, and v130 cache bust"
  };
}




function createTimesAlertMockDom() {
  return createNotificationMockDocument({
    page: "times",
    readyState: "loading",
    extraElements: ["snack", "snackMsg"]
  });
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
    ["alertToggleMidnight", "midnight"],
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
  const { errors, assert } = createAssert();
  const origSetTimeout = globalThis.setTimeout;

  await withMockEnv(
    {
      globalKeys: [
        "window", "document", "localStorage", "Notification", "navigator",
        "Audio", "AudioContext", "caches", "setTimeout", "clearTimeout"
      ],
      state: [
        "coords", "location", "calcSettings", "alertPrefs", "firedToday",
        "previewDate", "hijri", "hijriOffset", "timerFilters", "mafatih", "hijriDayBuckets"
      ],
      cleanup() {
        worshipCache.key = "";
      }
    },
    async ({ setGlobal, deleteGlobal }) => {
      const setNavigator = val => setGlobal("navigator", val);
      const dom = createTimesAlertMockDom();
    const ls = createMockStorage();
    setGlobal("document", dom.doc);
    setGlobal("localStorage", ls);
    setGlobal("setTimeout", () => 1);
    setGlobal("clearTimeout", () => {});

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

    const setCity = (coords, cityAr, countryAr, tz) => {
      state.coords = coords;
      state.location = { ...coords, cityAr, countryAr, tz, source: "manual" };
    };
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
      await new Promise(r => origSetTimeout(r, 10));
      assert(osNotifCalls === expectedPerWindow, `${label} Window 1: expected ${expectedPerWindow} notification(s), got ${osNotifCalls}`);
      const w2 = buildAndSync(t2);
      checkFn(t2, w2.stations);
      await new Promise(r => origSetTimeout(r, 10));
      assert(osNotifCalls === expectedPerWindow * 2, `${label} Window 2 must NOT be dropped (expected total ${expectedPerWindow * 2} notifications, got ${osNotifCalls})`);
      for (const ft of firedTags) {
        assert(state.firedToday[ft] === true, `${label}: ${ft} must be recorded in firedToday`);
      }
    };

    // 1. Post-midnight legal midnight alert catch-up grace in America/New_York on 2026-03-09 (DST)
    state.previewDate = null;
    state.mafatih = [];
    state.hijriDayBuckets = null;
    setCity({ lat: 40.7128, lng: -74.006 }, "نيويورك", "الولايات المتحدة", "America/New_York");
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), midnight: true, soundMode: "chime" });

    const nyRef = new Date("2026-03-09T04:00:00Z");
    const nyPrevTimes = PrayerTiming.computePrayerTimes(state.coords, PrayerTiming.shiftCalendarDate(nyRef, -1, "America/New_York"), state.calcSettings, { timeZone: "America/New_York" });
    const midDate = nyPrevTimes.sunnah.middleOfTheNight;
    const midMs = midDate.getTime();
    assert(TzDate.getCivilDateKey(midDate, "America/New_York") === "2026-03-09", `Expected NY DST legal midnight on 2026-03-09, got ${TzDate.getCivilDateKey(midDate, "America/New_York")}`);

    // At mid + 1s: activeMidnightSunnah must keep 2026-03-09 midnight and fire once
    const tMidPlus1s = new Date(midMs + 1000);
    const { stations: stations1, payload: payload1 } = buildAndSync(tMidPlus1s);
    const swMid1 = payload1?.stations.find(s => s.id === "midnight");
    assert(Boolean(swMid1), "NY DST mid+1s: SW payload must include midnight station");
    assert(swMid1 && swMid1.timeMs === midMs, `NY DST mid+1s: midnight time must remain ${midDate.toISOString()}, got ${swMid1 ? new Date(swMid1.timeMs).toISOString() : "null"}`);
    assert(swMid1 && swMid1.tag === "2026-03-08-midnight", `NY DST mid+1s: expected sunset-anchored tag 2026-03-08-midnight, got ${swMid1?.tag}`);
    osNotifCalls = 0;
    checkFn(tMidPlus1s, stations1);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `NY DST mid+1s: expected 1 midnight notification, got ${osNotifCalls}`);
    assert(state.firedToday["2026-03-08-midnight"] === true, "NY DST mid+1s: firedToday must record 2026-03-08-midnight");

    // At mid + 4m59s: still inside grace window, must stay on 2026-03-08 night and NOT double-fire
    const tMidPlus4m59s = new Date(midMs + ALERT_CATCHUP_MS - 1000);
    const { stations: stations2, payload: payload2 } = buildAndSync(tMidPlus4m59s);
    const swMid2 = payload2?.stations.find(s => s.id === "midnight");
    assert(swMid2 && swMid2.timeMs === midMs, `NY DST mid+4m59s: midnight must stay at ${midDate.toISOString()}`);
    checkFn(tMidPlus4m59s, stations2);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `NY DST mid+4m59s: midnight must not double-fire (got ${osNotifCalls})`);

    // At mid + 5m01s: past grace window, midnight advances to 2026-03-09 night
    const { payload: payload3 } = buildAndSync(new Date(midMs + ALERT_CATCHUP_MS + 1000));
    const swMid3 = payload3?.stations.find(s => s.id === "midnight");
    assert(swMid3 && swMid3.tag === "2026-03-09-midnight", `NY DST mid+5m01s: midnight must advance to 2026-03-09-midnight, got ${swMid3?.tag}`);

    // 2. Late-night 23:56 alert cross-midnight deduplication (no duplicate at 00:00:05)
    ls.clear();
    state.firedToday = {};
    setCity({ lat: 59.9139, lng: 10.7522 }, "أوسلو", "النرويج", "Europe/Oslo");
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), isha: true, soundMode: "adhan_najaf" });
    const fakeStations = [{ id: "isha", name: "صلاة العشاء", time: new Date("2026-06-21T21:56:00Z"), endTime: new Date("2026-06-21T23:30:00Z") }];
    osNotifCalls = 0;
    audioPlayCalls = 0;
    checkFn(new Date("2026-06-21T21:56:15Z"), fakeStations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1 && audioPlayCalls === 1 && state.firedToday["2026-06-21-isha"] === true, `23:56 alert: expected 1 notif/audio and 2026-06-21-isha (notif=${osNotifCalls}, audio=${audioPlayCalls})`);
    checkFn(new Date("2026-06-21T22:00:05Z"), fakeStations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1 && audioPlayCalls === 1, `00:00:05 cross-midnight check: expected 0 duplicates (notif=${osNotifCalls}, audio=${audioPlayCalls})`);
    assert(JSON.parse(ls.getItem(FIRED_ALERTS_KEY) || "{}")["2026-06-21-isha"] === true, "00:00:05 cross-midnight check: 3-day window must retain 2026-06-21-isha");

    // 3. Post-sunset SW payload tag parity (tomorrow's prayers carry tomorrow's civil date)
    state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: true, fastRecommended: true, nightPrayerBeforeNawafil: false };
    state.coords = { ...BAGHDAD_COORDS };
    state.location = { ...BAGHDAD_LOCATION };
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), imsak: true, subh: true, dhuhr: true, asr: true, maghrib: true, isha: true, midnight: true });
    const baghdadEvening = new Date("2026-06-21T17:30:00Z");
    const { payload: eveningPayload } = buildAndSync(baghdadEvening);
    assert(eveningPayload && eveningPayload.dayKey === "2026-06-21", `Expected Baghdad evening dayKey=2026-06-21, got ${eveningPayload?.dayKey}`);
    for (const id of ["imsak", "subh", "dhuhr", "asr"]) {
      const item = eveningPayload?.stations.find(s => s.id === id && !s.isPreAlert);
      assert(Boolean(item), `Post-sunset SW payload missing station '${id}'`);
      if (item) {
        const expectedDay = TzDate.getCivilDateKey(new Date(item.timeMs), "Asia/Baghdad");
        assert(expectedDay === "2026-06-22" && item.tag === `2026-06-22-${id}`, `Post-sunset station '${id}' should be 2026-06-22-${id}, got ${expectedDay} / ${item.tag}`);
      }
    }

    // 4. sw.js pruneFiredMap 3-day civil-date window
    const swSrcText = readText("sw.js");
    const { pruneFiredMap } = extractSwPruneHelpers(swSrcText);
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
    setCity({ lat: 39.7684, lng: -86.1581 }, "إنديانابوليس", "الولايات المتحدة", "America/Indiana/Indianapolis");
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: true, midnight: true, nightPrayer: true, extraStations: true, soundMode: "chime" });
    const night1Mid = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-10-31T16:00:00Z"), state.calcSettings, { timeZone: "America/Indiana/Indianapolis" }).sunnah.middleOfTheNight;
    const night2Mid = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-11-01T16:00:00Z"), state.calcSettings, { timeZone: "America/Indiana/Indianapolis" }).sunnah.middleOfTheNight;
    assert(TzDate.getCivilDateKey(night1Mid, "America/Indiana/Indianapolis") === "2026-11-01" && TzDate.getCivilDateKey(night2Mid, "America/Indiana/Indianapolis") === "2026-11-01", "Indianapolis DST fall-back test requires both Oct 31 and Nov 1 legal midnights on civil date 2026-11-01");
    await verifyTwoWindowDistinctAlerts({
      label: "DST fall-back",
      t1: new Date(night1Mid.getTime() + 1000),
      t2: new Date(night2Mid.getTime() + 1000),
      tag1: "2026-10-31-midnight",
      tag2: "2026-11-01-midnight",
      expectedPerWindow: 2,
      firedTags: ["2026-10-31-midnight", "2026-11-01-midnight", "2026-10-31-layl", "2026-11-01-layl"]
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
    setCity(reykjavikCoords, "ريكيافيك", "آيسلندا", reykjavikTz);
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
    state.firedToday = {};
    ls.clear();
    const REYKJAVIK_BASE_PREFS = { ...normalizeAlertPrefs({}), enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, iftar: false, preAlertMinutes: 0, soundMode: "chime" };
    state.alertPrefs = saveAlertPrefs(REYKJAVIK_BASE_PREFS);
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

    // 10b. Reykjavik solstice with midnight: true keeps tonight's 2026-06-20-midnight alert in foreground (warm & cold cache) and SW sync
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({ ...REYKJAVIK_BASE_PREFS, midnight: true });
    const expectedSolsticeMidnightMs = reykjavikPrevDay.sunnah.middleOfTheNight.getTime();
    const expectedSolsticeNightStartMs = reykjavikPrevDay.sunnah.start.getTime();
    const { stations: solsticeMidnightStations, payload: solsticeMidPayload } = buildAndSync(reykjavikSolstice);
    for (const [cacheLabel, clearCache] of [["warm-cache", false], ["cold-cache", true]]) {
      if (clearCache) worshipCache.key = "";
      const mid = alertSyncMod.buildAlertStations(reykjavikSolstice, solsticeMidnightStations).find(s => s?.id === "midnight");
      assert(Boolean(mid?.time?.getTime() === expectedSolsticeMidnightMs && mid?.nightStart?.getTime() === expectedSolsticeNightStartMs), `Reykjavik solstice ${cacheLabel} foreground must include tonight's 2026-06-20 midnight`);
    }
    const solsticeMidTags = Array.isArray(solsticeMidPayload?.stations) ? solsticeMidPayload.stations.map(s => s.tag) : [];
    const swMidItem = solsticeMidPayload?.stations?.find(s => s.tag === "2026-06-20-midnight");
    assert(new Set(solsticeMidTags).size === solsticeMidTags.length && Boolean(swMidItem && swMidItem.timeMs === expectedSolsticeMidnightMs), "Reykjavik solstice SW payload must include unique 2026-06-20-midnight");

    // 11. Null guards: buildAlertSpecialStations(null, null, null, false) and alert-sync with state.coords = null must not throw
    const nullSpecials = WorshipSchedule.buildAlertSpecialStations(null, null, null, false);
    assert(Boolean(nullSpecials && nullSpecials.midnight && nullSpecials.midnight.time === null && nullSpecials.midnight.nightStart === null && nullSpecials.shuruq && nullSpecials.shuruq.time === null), `buildAlertSpecialStations(null, null, null, false) must return safe null times (got ${JSON.stringify(nullSpecials)})`);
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
  let fakeTimerId = 1;
  await withAlertEnv(
    {
      dom: createSettingsAlertMockDom(),
      globals: { setTimeout: () => fakeTimerId++, clearTimeout: () => {} },
      globalKeys: ["window", "Notification", "navigator"],
      state: ["calcSettings", "alertPrefs", "location"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
      }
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
    assert(defaultAlerts.defaultsVersion === 3 && defaultAlerts.fajr === true && defaultAlerts.dhuhr === true && defaultAlerts.maghrib === true && defaultAlerts.imsak === true && defaultAlerts.shuruq === false && defaultAlerts.asr === false && defaultAlerts.isha === false && defaultAlerts.midnight === false && defaultAlerts.nightPrayer === false && defaultAlerts.extraStations === false, "Default alert prefs must have defaultsVersion=3, fajr/dhuhr/maghrib/imsak ON, and all other 6 optional alerts OFF");

    // Locked obligatory prayers cannot be turned off via normalizeAlertPrefs or saveAlertPrefs
    const forcedNorm = normalizeAlertPrefs({ fajr: false, dhuhr: false, maghrib: false, imsak: false });
    assert(forcedNorm.fajr === true && forcedNorm.dhuhr === true && forcedNorm.maghrib === true && forcedNorm.imsak === false, "normalizeAlertPrefs must unconditionally force fajr/dhuhr/maghrib=true while allowing imsak=false");
    const forcedSave = saveAlertPrefs({ fajr: false, dhuhr: false, maghrib: false, imsak: false });
    assert(forcedSave.defaultsVersion === 3 && forcedSave.fajr === true && forcedSave.dhuhr === true && forcedSave.maghrib === true && forcedSave.imsak === false, "saveAlertPrefs must unconditionally force fajr/dhuhr/maghrib=true while persisting imsak=false at defaultsVersion=3");

    // 3b-migration. One-time defaultsVersion: 3 migration matrix
    const migrationCases = [
      {
        label: "Pre-v2 legacy with default Home toggles",
        payload: { enabled: true, fajr: false, shuruq: true, dhuhr: false, asr: true, maghrib: false, isha: true, imsak: false, midnight: true, nightPrayer: true, extraStations: true, preAlertMinutes: 10, soundMode: "adhan_najaf", stationSoundModes: { fajr: "adhan_hijaz" } },
        expected: { defaultsVersion: 3, enabled: true, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: false, asr: false, isha: false, midnight: false, nightPrayer: false, extraStations: false, preAlertMinutes: 10, soundMode: "adhan_najaf" },
        check: (res) => {
          assert(res.stationSoundModes.fajr === "adhan_hijaz", "Pre-v2 legacy migration must preserve stationSoundModes.fajr");
          const persisted = JSON.parse(ls.getItem(ALERT_PREFS_KEY) || "{}");
          assert(persisted.defaultsVersion === 3 && persisted.fajr === true && persisted.dhuhr === true && persisted.maghrib === true && persisted.imsak === true && persisted.asr === false, "loadAlertPrefs() must persist defaultsVersion=3 after migrating pre-v2 legacy payload");
          saveAlertPrefs({ ...res, imsak: false, asr: true });
          const reloaded = loadAlertPrefs();
          assert(reloaded.defaultsVersion === 3 && reloaded.imsak === false && reloaded.asr === true && reloaded.fajr === true && reloaded.dhuhr === true && reloaded.maghrib === true, "Migration must NOT re-run once defaultsVersion=3 is stored (imsak=false stays OFF)");
        }
      },
      {
        label: "v249 (defaultsVersion=2) preserves user choices",
        payload: { defaultsVersion: 2, enabled: true, fajr: false, dhuhr: false, maghrib: false, imsak: false, midnight: true, shuruq: true, asr: false, isha: true, extraStations: true, nightPrayer: false, preAlertMinutes: 5, soundMode: "tonal", stationSoundModes: { dhuhr: "adhan_mashhad" }, userMutedAlerts: { asr: true } },
        expected: { defaultsVersion: 3, enabled: true, fajr: true, dhuhr: true, maghrib: true, imsak: true, midnight: true, shuruq: true, asr: false, isha: true, extraStations: true, nightPrayer: false, preAlertMinutes: 5, soundMode: "tonal" },
        check: (res) => assert(res.stationSoundModes.dhuhr === "adhan_mashhad" && res.userMutedAlerts.asr === true, "v249 migration must preserve stationSoundModes and userMutedAlerts")
      },
      {
        label: "Pre-v2 legacy with active Home toggles + userMutedAlerts",
        storage: { [SHURUQ_TOGGLE_KEY]: "1", [ASR_FADILA_TOGGLE_KEY]: "1", [ISHA_OPT_TOGGLE_KEY]: "0", [TIMER_FILTERS_STORAGE_KEY]: JSON.stringify({ nawafil: true, nightPrayer: false }) },
        payload: { enabled: true, fajr: false, shuruq: false, dhuhr: true, asr: true, maghrib: false, isha: true, imsak: false, midnight: true, extraStations: false, nightPrayer: false, userMutedAlerts: { asr: true } },
        expected: { defaultsVersion: 3, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: true, asr: false, isha: false, extraStations: true, nightPrayer: true, midnight: false },
        check: (res) => assert(res.userMutedAlerts.asr === true, "Pre-v2 legacy migration must preserve userMutedAlerts.asr")
      },
      {
        label: "Pre-v2 legacy with global enabled=false",
        keepStorage: true,
        payload: { defaultsVersion: 1, enabled: false, fajr: false, dhuhr: false, maghrib: false, shuruq: true, asr: true, isha: true, extraStations: true, nightPrayer: true },
        expected: { defaultsVersion: 3, enabled: false, fajr: true, dhuhr: true, maghrib: true, imsak: true, shuruq: false, asr: false, isha: false, extraStations: false, nightPrayer: false }
      }
    ];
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

    const swSrc = readText("sw.js");
    await withAlertEnv(
      {
        globals: { setTimeout: () => 1, clearTimeout: () => {} },
        globalKeys: ["window", "Notification", "navigator"],
        state: ["coords", "location", "cityTimeZone", "calcSettings", "alertPrefs", "hijriOffset", "timerFilters", "excusedPauseActive", "worshipHistory", "stations", "showShuruq", "showAsrFadila", "showIshaOpt", "firedToday"],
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
        assert(unmutedIds.includes("imsak") && unmutedIds.includes("imsak-pre-10"), "Unmuted alert stations must include imsak and imsak-pre-10");
        const mutedIds = collectAlertStationsFromList(sampleStations, sampleSpecials, samplePrefs, { excusedMuted: true }).map(s => s.id);
        assert(!mutedIds.includes("imsak") && !mutedIds.includes("imsak-pre-10") && mutedIds.includes("shuruq") && mutedIds.includes("midnight"), `Excused-muted alert stations must omit imsak/imsak-pre-10 while preserving shuruq/midnight (got ${JSON.stringify(mutedIds)})`);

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
        const runSwClickScenario = async (mockClients, notifData) => {
          const openedUrls = [];
          const { listeners } = loadSwSandbox(swSrc, {
            origin: "https://amli.example",
            clients: mockClients,
            onOpenWindow: async url => { openedUrls.push(url); return { url }; }
          });
          const clickHandler = (listeners.get("notificationclick") || [])[0];
          assert(typeof clickHandler === "function", "sw.js must register a notificationclick listener");
          let waitPromise = null;
          clickHandler({ notification: { close() {}, data: notifData }, waitUntil(p) { waitPromise = p; } });
          await waitPromise;
          return { openedUrls };
        };
        const occNotifData = { url: "/?focus=daily-deeds", stationId: "hijri_occ_9_19", stationName: "ليلة القدر الأولى", isPreAlert: false, isHijriOccasion: true };
        const coldRes = await runSwClickScenario([], occNotifData);
        assert(coldRes.openedUrls.length === 1 && coldRes.openedUrls[0] === "https://amli.example/?focus=daily-deeds", "Cold launch occasion tap must open https://amli.example/?focus=daily-deeds");
        const mkClient = (url, actions) => ({ url, async navigate(u) { actions.push(`navigate:${u}`); return this; }, async focus() { actions.push("focus"); return this; }, postMessage(m) { actions.push(`msg:${m?.type}`); } });
        const settingsActions = [];
        const warmSettingsRes = await runSwClickScenario([mkClient("https://amli.example/settings", settingsActions)], occNotifData);
        assert(warmSettingsRes.openedUrls.length === 0 && settingsActions.includes("navigate:https://amli.example/?focus=daily-deeds") && settingsActions.includes("focus"), "Warm tap from /settings must navigate and focus client");
        const trackerActions = [];
        const homeActions = [];
        await runSwClickScenario([mkClient("https://amli.example/tracker", trackerActions), mkClient("https://amli.example/", homeActions)], occNotifData);
        assert(trackerActions.length === 0 && homeActions.includes("focus") && homeActions.includes("msg:FOCUS_DAILY_DEEDS"), "Warm tap with /tracker and / open must prefer / and post FOCUS_DAILY_DEEDS");

        // Per-station sunset-anchored excused filtering, SW delivery, preSig invalidation, and 1 Hz caching
        const baghdadCoords = { ...BAGHDAD_COORDS };
        state.coords = baghdadCoords;
        state.location = { ...BAGHDAD_LOCATION };
        state.cityTimeZone = BAGHDAD_TZ;
        state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
        state.hijriOffset = 0;
        state.showAsrFadila = true;
        state.showIshaOpt = true;
        state.alertPrefs = { ...samplePrefs, nightPrayer: false, extraStations: false };

        const runSwCheck = async (schedule, nowMs) => {
          const shown = [];
          const { store, result: fn } = loadSwSandbox(swSrc, {
            origin: "https://amli.app",
            onShowNotification(title, opts) { shown.push({ title, ...opts }); },
            evalSuffix: ";checkScheduledAlertsInSw;"
          });
          const schedCache = await store.caches.open("amli-alerts-v2");
          await schedCache.put("https://amli.app/__prayer_schedule__.json", new Response(JSON.stringify(schedule), { headers: { "Content-Type": "application/json" } }));
          return { firedCount: await fn(nowMs), shown };
        };

        const daytimeNow = new Date("2026-12-17T09:00:00Z");
        const dayDKey = coreHooks.getIslamicDayKey(daytimeNow);
        state.worshipHistory = { [dayDKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, { now: daytimeNow });
        const dayCore = buildCoreSlice(daytimeNow);
        const dayAlerts = buildAlertStations(daytimeNow, dayCore);
        const dayAlertIds = dayAlerts.map(s => s.id);
        assert(!dayAlertIds.includes("subh") && !dayAlertIds.includes("dhuhr") && !dayAlertIds.includes("asr") && !dayAlertIds.includes("imsak"), `Daytime excused mode must mute daytime obligatory stations & imsak (got ${JSON.stringify(dayAlertIds)})`);
        assert(dayAlertIds.includes("maghrib") && dayAlertIds.includes("maghrib-pre-10") && dayAlertIds.includes("isha") && dayAlertIds.includes("isha-pre-10"), "Daytime single-day excused mode must retain tonight's Maghrib/Isha and pre-alerts");

        const dayPayload = buildSwSchedulePayload(daytimeNow, dayCore, dayAlerts);
        assert(
          Array.isArray(dayPayload.excusedWindows) && dayPayload.excusedWindows.length === 1 && dayPayload.excusedWindows[0][0] < dayPayload.excusedWindows[0][1],
          `Daytime excused SW payload must include sunset-anchored excusedWindows (got ${JSON.stringify(dayPayload.excusedWindows)})`
        );
        const tomorrowOblig = dayPayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id));
        assert(dayPayload.excusedPauseActive === false && tomorrowOblig.length === 5, `SW payload must expose excusedPauseActive=false and 5 tomorrow obligatory alerts (got ${tomorrowOblig.length})`);
        for (const st of tomorrowOblig) {
          const res = await runSwCheck(dayPayload, st.timeMs + 1000);
          assert(
            res.firedCount >= 1 && res.shown.some(n => n.tag === st.tag && n.badge === "./assets/icons/icon-192.png"),
            `SW checkScheduledAlertsInSw must fire tomorrow's ${st.id} with badge './assets/icons/icon-192.png'`
          );
        }
        const legacyPayload = { ...dayPayload, excusedMuted: true };
        delete legacyPayload.excusedPauseActive;
        assert((await runSwCheck(legacyPayload, tomorrowOblig[0].timeMs + 1000)).firedCount === 0, "SW must mute legacy payload with excusedMuted:true and no excusedPauseActive");

        const postSunsetNow = new Date("2026-12-17T16:00:00Z");
        const eveningIslamicKey = coreHooks.getIslamicDayKey(postSunsetNow);
        state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, { now: postSunsetNow });
        const eveCore = buildCoreSlice(postSunsetNow);
        const evePayload = buildSwSchedulePayload(postSunsetNow, eveCore);
        assert(
          Array.isArray(evePayload.excusedWindows) && evePayload.excusedWindows.length === 1 && postSunsetNow.getTime() >= evePayload.excusedWindows[0][0] && postSunsetNow.getTime() < evePayload.excusedWindows[0][1],
          `Post-sunset excused SW payload must include active sunset-anchored window covering postSunsetNow (got ${JSON.stringify(evePayload.excusedWindows)})`
        );
        assert(evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["imsak", "subh", "dhuhr", "asr"].includes(s.id)).length === 0, "Post-sunset excused day must omit tomorrow pre-sunset obligatory alerts");
        assert(evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["maghrib", "isha"].includes(s.id)).length === 2, "Post-sunset excused day must keep tomorrow evening maghrib & isha");

        // J3 & J3b: preSig invalidation on excusedPauseActive, alertPrefs, calcSettings, coords, showAsrFadila
        const postedMsgs = [];
        installMockNotification({ permission: "granted" });
        const fakeTarget = { postMessage(msg) { postedMsgs.push(msg); } };
        setGlobal("navigator", { serviceWorker: createMockServiceWorker({ target: fakeTarget }) });
        state.worshipHistory = { [dayDKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, daytimeNow);
        worshipCache.key = "";
        const p1 = syncScheduleToServiceWorker(daytimeNow, dayCore, true);
        assert(p1 && p1.excusedPauseActive === false && p1.stations.some(s => s.id === "maghrib"), "Initial non-pause sync must include Maghrib");
        setExcusedPauseActive(true, daytimeNow);
        const p2 = syncScheduleToServiceWorker(daytimeNow, dayCore, false);
        await Promise.resolve();
        assert(p2.excusedPauseActive === true && p2.stations.filter(s => ["imsak", "subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id)).length === 0 && postedMsgs.length >= 2 && postedMsgs[postedMsgs.length - 1].schedule.excusedPauseActive === true, "Non-forced sync after toggling excusedPauseActive must invalidate preSig and post updated schedule");

        for (const [label, refNow] of [["daytime", daytimeNow], ["pre-Fajr", new Date("2026-12-17T01:00:00Z")]]) {
          const winKey = coreHooks.getIslamicDayKey(refNow);
          state.coords = baghdadCoords;
          state.location = { ...BAGHDAD_LOCATION };
          state.cityTimeZone = BAGHDAD_TZ;
          state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}) } };
          state.hijriOffset = 0; state.showShuruq = false; state.showAsrFadila = true; state.showIshaOpt = true;
          state.alertPrefs = { enabled: true, preAlertMinutes: 10, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: false };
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
          const najafPayload = await runPreSigStep("same-timezone coord change", () => { state.coords = { lat: 31.9996, lng: 44.3148 }; state.location = { lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }; }, pl => { const ns = findNextDay(pl, "subh"); return Boolean(ns && ns.timeMs !== nextSubh.timeMs); }, true);
          const prevAsr = findNextDay(najafPayload, "asr");
          await runPreSigStep("showAsrFadila toggle", () => { state.showAsrFadila = false; }, pl => { const na = findNextDay(pl, "asr"); return Boolean(prevAsr && na && na.timeMs !== prevAsr.timeMs); }, true);
        }

        // J4: scheduleNextStationAlert next-day fallback parity
        state.coords = baghdadCoords;
        state.location = { ...BAGHDAD_LOCATION };
        state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
        state.showAsrFadila = true; state.showIshaOpt = true; state.showShuruq = false; worshipCache.key = "";
        state.alertPrefs = { enabled: true, preAlertMinutes: 0, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: true };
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
        state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        state.alertPrefs.hijriOccasions = false;
        state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: false, fastRecommended: false, nightPrayerBeforeNawafil: false };
        worshipCache.key = "";
        const nextPostExcuse = scheduleNextStationAlert(postSunsetNow, eveCore);
        assert(nextPostExcuse && (nextPostExcuse.id === "maghrib" || nextPostExcuse.id === "iftar"), "scheduleNextStationAlert must fall back to next-day post-excuse Maghrib/Iftar");

        // J4b: Pre-Fajr excused day with midnight enabled must evaluate pre-Fajr same-day alerts so foreground matches SW (maghrib < midnight)
        const tehranCoords = { lat: 35.6892, lng: 51.389 };
        const preFajrTehran = new Date("2026-06-15T01:30:00+03:30");
        state.coords = tehranCoords;
        state.location = { lat: 35.6892, lng: 51.389, cityAr: "طهران", countryAr: "إيران", tz: "Asia/Tehran", source: "manual" };
        state.cityTimeZone = "Asia/Tehran";
        state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
        state.hijriOffset = 0;
        state.showShuruq = false; state.showAsrFadila = true; state.showIshaOpt = true;
        state.alertPrefs = { enabled: true, preAlertMinutes: 0, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, iftar: false, midnight: true, nightPrayer: false, extraStations: false, hijriOccasions: false };
        setExcusedPauseActive(false, preFajrTehran);
        worshipCache.key = "";
        const preFajrExcusedKey = coreHooks.getIslamicDayKey(preFajrTehran);
        state.worshipHistory = { [preFajrExcusedKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        worshipCache.key = "";
        const preFajrCore = buildWorshipStations(preFajrTehran).filter(s => s?.isCore);
        const preFajrAlerts = buildAlertStations(preFajrTehran, preFajrCore);
        assert(preFajrAlerts.some(s => s.id === "midnight" && s.time.getTime() > preFajrTehran.getTime()), "Pre-Fajr excused-day alertStations must contain tonight's future midnight");
        const preFajrSwPayload = buildSwSchedulePayload(preFajrTehran, preFajrCore, preFajrAlerts);
        const earliestSwFuture = preFajrSwPayload.stations.find(s => s.timeMs > preFajrTehran.getTime());
        const preFajrNext = scheduleNextStationAlert(preFajrTehran, preFajrCore, preFajrAlerts);
        assert(Boolean(preFajrNext) && Boolean(earliestSwFuture) && preFajrNext.id === "maghrib" && earliestSwFuture.id === "maghrib" && preFajrNext.time === earliestSwFuture.timeMs, `Pre-Fajr excused-day + midnight must schedule maghrib matching SW payload (fg=${JSON.stringify(preFajrNext)}, sw=${JSON.stringify(earliestSwFuture)})`);
        // Steady-state 1 Hz ticks on pre-Fajr excused day + midnight must hit scheduler memo with 0 civil-day rebuilds
        {
          const origBuildCoreCheck = WorshipSchedule.buildCoreWorshipStations;
          let preFajrRebuilds = 0;
          WorshipSchedule.buildCoreWorshipStations = (...args) => { preFajrRebuilds++; return origBuildCoreCheck(...args); };
          try {
            for (let sec = 1; sec <= 3; sec++) {
              const tickNext = scheduleNextStationAlert(new Date(preFajrTehran.getTime() + sec * 1000), preFajrCore, preFajrAlerts);
              assert(tickNext && tickNext.id === "maghrib" && tickNext.time === earliestSwFuture.timeMs, "Pre-Fajr steady-state memo tick must preserve maghrib target");
            }
            assert(preFajrRebuilds === 0, `Pre-Fajr excused-day + midnight 1 Hz ticks must perform 0 civil-day rebuilds (got ${preFajrRebuilds})`);
          } finally {
            WorshipSchedule.buildCoreWorshipStations = origBuildCoreCheck;
          }
        }
        state.coords = baghdadCoords;
        state.location = { ...BAGHDAD_LOCATION };
        state.cityTimeZone = BAGHDAD_TZ;
        state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        state.alertPrefs.midnight = false;
        worshipCache.key = "";

        assert(scheduleNextStationAlert(postSunsetNow, []) === null, "scheduleNextStationAlert(now, []) must return null");
        state.alertPrefs.enabled = false;
        assert(scheduleNextStationAlert(postSunsetNow, eveCore) === null, "scheduleNextStationAlert with enabled=false must return null");

        // Scenario K1-K4: 1 Hz steady-state 0 storage reads / 0 civil-day rebuilds, cross-tab cache invalidation & in-place un-excuse
        const origGetItem = storage.getItem.bind(storage);
        let storageGetCount = 0;
        storage.getItem = key => { storageGetCount++; return origGetItem(key); };
        const origBuildCore = WorshipSchedule.buildCoreWorshipStations;
        let civilDayBuildCount = 0;
        WorshipSchedule.buildCoreWorshipStations = (...args) => { civilDayBuildCount++; return origBuildCore(...args); };
        const origSetTimeout = setTimeout;
        let lastScheduledCb = null;
        let timerSeq = 10;
        setGlobal("setTimeout", cb => { lastScheduledCb = cb; return ++timerSeq; });
        try {
          state.alertPrefs = { enabled: true, preAlertMinutes: 0, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, iftar: false, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: false };
          setExcusedPauseActive(false, daytimeNow);
          state.worshipHistory = {};
          const normCore = buildCoreSlice(daytimeNow);
          runForegroundAlertCycle(daytimeNow, normCore, { syncSw: false });
          storageGetCount = 0; civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) runForegroundAlertCycle(new Date(daytimeNow.getTime() + sec * 1000), normCore, { syncSw: false });
          assert(storageGetCount === 0 && civilDayBuildCount === 0, `Normal 1 Hz ticks must perform 0 storage reads & 0 civil-day builds (reads=${storageGetCount}, builds=${civilDayBuildCount})`);

          setExcusedPauseActive(false, postSunsetNow);
          state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
          const excCore = buildCoreSlice(postSunsetNow);
          civilDayBuildCount = 0; lastScheduledCb = null;
          runForegroundAlertCycle(postSunsetNow, excCore, { syncSw: false });
          const k1bTimerCb = lastScheduledCb;
          assert(civilDayBuildCount >= 1, "Single excused-day warm-up tick must build next-day schedule once");
          storageGetCount = 0; civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) runForegroundAlertCycle(new Date(postSunsetNow.getTime() + sec * 1000), excCore, { syncSw: false });
          assert(storageGetCount === 0 && civilDayBuildCount === 0, "Excused-day 1 Hz ticks must perform 0 storage reads & 0 civil-day builds");

          civilDayBuildCount = 0;
          scheduleNextStationAlert(new Date(postSunsetNow.getTime() - 1000), excCore);
          assert(civilDayBuildCount >= 1, "Backward time jump must bypass scheduler memo");

          assert(typeof k1bTimerCb === "function", "Expected scheduleNextStationAlert to register timeout callback");
          const prevTickHook = coreHooks.tickWorshipClock;
          coreHooks.tickWorshipClock = () => {};
          try { k1bTimerCb(); } finally { if (prevTickHook === undefined) delete coreHooks.tickWorshipClock; else coreHooks.tickWorshipClock = prevTickHook; }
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
          const prevLazyHandle = lazyHooks.handleCrossTabStorageEvent;
          const prevLazyReconcile = lazyHooks.reconcileStorageChangesOnVisible;
          try {
            delete lazyHooks.handleCrossTabStorageEvent;
            delete lazyHooks.reconcileStorageChangesOnVisible;
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: storage });
            assert(isExcusedPauseActiveCached() === false, "core-app handleCrossTabStorageEvent(EXCUSED_PAUSE_ACTIVE_KEY) must invalidate cache");
            storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
            handleCrossTabStorageEvent({ key: null, storageArea: storage });
            assert(isExcusedPauseActiveCached() === true, "core-app handleCrossTabStorageEvent(key=null) must invalidate cache");
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            reconcileStorageChangesOnVisible({ immediate: true });
            assert(isExcusedPauseActiveCached() === false, "core-app reconcileStorageChangesOnVisible() must invalidate cache");
          } finally {
            if (prevLazyHandle) lazyHooks.handleCrossTabStorageEvent = prevLazyHandle;
            if (prevLazyReconcile) lazyHooks.reconcileStorageChangesOnVisible = prevLazyReconcile;
          }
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
              globalKeys: ["Notification", "window", "navigator"],
              cleanup() { syncScheduleToServiceWorker(daytimeNow, [], true); }
            },
            async ({ setGlobal: setInnerGlobal }) => {
              installMockNotification({ permission: "granted", onConstruct: (title, options) => firedNotifs.push({ title, options }) });
              setInnerGlobal("navigator", { serviceWorker: createMockServiceWorker({ target: swTarget }) });
              state.coords = baghdadCoords;
              state.cityTimeZone = "Asia/Baghdad";
              state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
              setExcusedPauseActive(false, dhuhrPlus2m);
              state.firedToday = {};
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
        } finally {
          storage.getItem = origGetItem;
          WorshipSchedule.buildCoreWorshipStations = origBuildCore;
          setGlobal("setTimeout", origSetTimeout);
        }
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

    const RealDate = globalThis.Date;
    let fakeNowMs = londonPt.dhuhr.getTime() - 10 * 60000;
    class ControlledDate extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : [fakeNowMs]));
      }
      static now() { return fakeNowMs; }
    }

    const alertCalls = [];
    const origBuildCore = WorshipSchedule.buildCoreWorshipStations;
    let coreBuildCount = 0;

    await withMockEnv(
      {
        globals: { localStorage: storage, document: doc, Date: ControlledDate },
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
        state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
        state.hijriOffset = 0;
        state.locationStatus = "ready";
        state.location = { ...baghdadIp };
        state.coords = { lat: baghdadIp.lat, lng: baghdadIp.lng };
        state.cityTimeZone = baghdadIp.tz;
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

  }

  return {
    name: "alerts-schedule",
    ok: errors.length === 0,
    errors,
    summary: "NY DST post-midnight catch-up grace, 23:56 cross-midnight dedup, post-sunset SW tag parity, and 3-day SW prune window verified"
  };
}



export async function validateAlerts() {
  const { errors: srcErrors, assert: srcAssert } = createAssert();
  runSourceChecks(srcAssert, ALERT_SOURCE_CHECKS);
  const [audioRes, schedRes] = [await validateAlertsAudio(), await validateAlertsSchedule()];
  const errors = [...srcErrors, ...audioRes.errors, ...schedRes.errors];
  return {
    name: "alerts",
    ok: errors.length === 0,
    errors,
    summary: `${audioRes.summary} | ${schedRes.summary}`
  };
}

await runCli(import.meta.url, validateAlerts, { exitOnPass: true });
