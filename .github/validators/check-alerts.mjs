/**
 * Unified Alerts Validator (Schedule + Audio + Notification UI).
 * Merges check-alerts-schedule.mjs and check-alerts-audio.mjs.
 */
import { runCli, readText, repoPath, createAssert, runSourceChecks } from "./lib/load-data.mjs";
import {
  withMockEnv,
  createMockStorage,
  createMockAudioClass,
  createMockAudioContextClass,
  createMockCaches,
  createFakeFrameScheduler,
  createNotificationMockDocument,
  installMockNotification,
  loadSwSandbox,
  runInVmSandbox
} from "./lib/mocks.mjs";
import TzDate from "../../assets/js/state.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import "../../assets/js/worship-history.js";
import {
  state,
  coreHooks,
  lazyHooks,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  ALERT_PREFS_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  EXCUSED_PAUSE_ACTIVE_KEY,
  WORSHIP_HISTORY_KEY,
  isExcusedPauseActiveCached,
  readExcusedPauseActive,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs,
  resolveStationSoundMode,
  getReferencedAdhanClipIds,
  onFirstUserInteraction
} from "../../assets/js/state.js";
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
import { syncNotifBtn, syncAlertPrefsUI, bindAlertToggleContainer } from "../../assets/js/notif-ui.js";
import { buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import {
  playAdhanClip as playAdhanClipDirect,
  cacheAdhanClip,
  isAdhanClipCached,
  pruneUnusedAdhanCache
} from "../../assets/js/adhan-audio.js";


async function validateAlertsAudio() {
  const { errors, assert } = createAssert();
  const origSetTimeout = globalThis.setTimeout;

  await withMockEnv(
    {
      globalKeys: [
        "window", "document", "localStorage", "Notification", "navigator",
        "Audio", "AudioContext", "caches", "fetch", "setTimeout", "clearTimeout",
        "requestAnimationFrame", "cancelAnimationFrame"
      ],
      state: ["alertPrefs", "firedToday", "location", "stations"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
        stopAdhanPlayback();
      }
    },
    async ({ setGlobal, deleteGlobal }) => {
      const setNavigator = value => setGlobal("navigator", value);
      const {
        shouldEagerLoadAlertSync,
        scheduleDeferredAlertSync,
        clearDeferredAlertTriggers
      } = await import("../../assets/js/pages/times.js");

      const dom = createNotificationMockDocument({ page: "times" });
      const ls = createMockStorage();
      setGlobal("document", dom.doc);
      setGlobal("localStorage", ls);
      setGlobal("caches", createMockCaches(true));
      state.location = { name: "النجف", lat: 32.0, lon: 44.33, tz: "Asia/Baghdad", source: "city" };

      // Capture scheduled timers without leaving open Node handles
      let nextTimerId = 1;
      const activeTimers = new Map();
      setGlobal("setTimeout", (fn, delay) => {
        const id = nextTimerId++;
        activeTimers.set(id, { fn, delay });
        return id;
      });
      setGlobal("clearTimeout", id => {
        activeTimers.delete(id);
      });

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

      const createInteractDoc = ({ hidden = false, visibilityState = "visible" } = {}) => {
        const listeners = new Map();
        return {
          hidden,
          visibilityState,
          querySelector() { return null; },
          addEventListener(type, fn, opts) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push({ fn, opts });
          },
          removeEventListener(type, fn) {
            const list = listeners.get(type);
            if (!list) return;
            const idx = list.findIndex(entry => entry.fn === fn);
            if (idx >= 0) list.splice(idx, 1);
          },
          dispatch(type, ev = {}) {
            const list = [...(listeners.get(type) || [])];
            for (const entry of list) {
              if (entry.opts && entry.opts.once) {
                this.removeEventListener(type, entry.fn);
              }
              entry.fn(ev);
            }
          },
          listenerCount(type) {
            if (type) return (listeners.get(type) || []).length;
            let total = 0;
            for (const list of listeners.values()) total += list.length;
            return total;
          }
        };
      };

      const bootPermStates = ["default", "denied", "granted", "unsupported"];

      // 0a. Cold unactivated visit: missing state.alertPrefs (defaults enabled: true, soundMode: "soft") -> true ONLY when granted
      for (const permState of bootPermStates) {
        setGlobal("document", createInteractDoc());
        setPermForBootGate(permState, null, { hasBeenActive: false });
        state.alertPrefs = undefined;
        const expectedCold = permState === "granted";
        assert(
          shouldEagerLoadAlertSync() === expectedCold,
          `[${permState}] cold unactivated shouldEagerLoadAlertSync with missing alertPrefs expected ${expectedCold}, got ${shouldEagerLoadAlertSync()}`
        );
      }

      // 0a2. Activated visit: missing state.alertPrefs -> true across all permission states
      for (const permState of bootPermStates) {
        setGlobal("document", createInteractDoc());
        setPermForBootGate(permState, null, { hasBeenActive: true });
        state.alertPrefs = undefined;
        assert(
          shouldEagerLoadAlertSync() === true,
          `[${permState}] activated shouldEagerLoadAlertSync with missing alertPrefs must return true`
        );
      }

      // 0b. Matrix across default/denied/granted/unsupported for cold (unactivated) vs activated visits
      const bootCases = [
        {
          label: "default soft chime",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} },
          coldExpected: { default: false, denied: false, granted: true, unsupported: false },
          activeExpected: { default: true, denied: true, granted: true, unsupported: true }
        },
        {
          label: "global adhan_najaf",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf", stationSoundModes: {} },
          coldExpected: { default: false, denied: false, granted: true, unsupported: false },
          activeExpected: { default: true, denied: true, granted: true, unsupported: true }
        },
        {
          label: "soundMode=off without station overrides",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} },
          coldExpected: { default: false, denied: false, granted: true, unsupported: false },
          activeExpected: { default: false, denied: false, granted: true, unsupported: false }
        },
        {
          label: "soundMode=off with all-off station overrides",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: { fajr: "off", dhuhr: "off" } },
          coldExpected: { default: false, denied: false, granted: true, unsupported: false },
          activeExpected: { default: false, denied: false, granted: true, unsupported: false }
        },
        {
          label: "soundMode=off with per-station adhan override",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: { fajr: "adhan_najaf" } },
          coldExpected: { default: false, denied: false, granted: true, unsupported: false },
          activeExpected: { default: true, denied: true, granted: true, unsupported: true }
        },
        {
          label: "enabled=false overrides granted permission and active sound modes",
          prefs: { ...normalizeAlertPrefs({}), enabled: false, soundMode: "adhan_najaf", stationSoundModes: { fajr: "adhan_najaf" } },
          coldExpected: { default: false, denied: false, granted: false, unsupported: false },
          activeExpected: { default: false, denied: false, granted: false, unsupported: false }
        }
      ];

      for (const tc of bootCases) {
        for (const permState of bootPermStates) {
          setGlobal("document", createInteractDoc());
          setPermForBootGate(permState, null, { hasBeenActive: false });
          state.alertPrefs = tc.prefs;
          const actualCold = shouldEagerLoadAlertSync();
          assert(
            actualCold === tc.coldExpected[permState],
            `[${permState}] cold shouldEagerLoadAlertSync (${tc.label}) expected ${tc.coldExpected[permState]}, got ${actualCold}`
          );

          setPermForBootGate(permState, null, { hasBeenActive: true });
          const actualActive = shouldEagerLoadAlertSync();
          assert(
            actualActive === tc.activeExpected[permState],
            `[${permState}] activated shouldEagerLoadAlertSync (${tc.label}) expected ${tc.activeExpected[permState]}, got ${actualActive}`
          );
        }
      }

      // 0b2. Browser omitting navigator.userActivation falls back to local interaction tracking via onFirstUserInteraction
      {
        const noApiDoc = createInteractDoc();
        setGlobal("document", noApiDoc);
        setPermForBootGate("default", null, { omitUserActivation: true });
        state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} };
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
            worshipCache.baseKey = null;
            worshipCache.alertSpecials = null;
            worshipCache.baseTimes = null;
            worshipCache.nextBaseTimes = null;
            worshipCache.prevBaseTimes = null;
            worshipCache.nextTransitionMs = Infinity;
            worshipCache.validFromMs = -Infinity;
            worshipCache.key = null;
          };
          try {
          resetWorshipCacheForBoot();
          // Negative cases must NOT schedule any idle task, timer, or interaction listener
          const negativeBootCases = [
            { label: "enabled=false (granted)", permState: "granted", prefs: { ...normalizeAlertPrefs({}), enabled: false, soundMode: "adhan_najaf" } },
            { label: "soundMode=off (default)", permState: "default", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } },
            { label: "soundMode=off (denied)", permState: "denied", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } },
            { label: "soundMode=off (unsupported)", permState: "unsupported", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } }
          ];
          for (const nc of negativeBootCases) {
            clearDeferredAlertTriggers();
            const idleTasks = [];
            const negDoc = createInteractDoc();
            setGlobal("document", negDoc);
            activeTimers.clear();
            setPermForBootGate(nc.permState, idleTasks, { hasBeenActive: false });
            state.alertPrefs = nc.prefs;
            scheduleDeferredAlertSync();
            assert(
              idleTasks.length === 0 && activeTimers.size === 0 && negDoc.listenerCount() === 0,
              `scheduleDeferredAlertSync must not schedule idle load or listeners for ${nc.label}`
            );
          }

          // Cold ungranted visits with active audio must arm one-time interaction listeners + 1 deduplicated boundary timer without eager idle load when next prayer is distant
          const interactionGatedCases = [
            { label: "cold default + soft", permState: "default", useRic: true, eventType: "pointerdown", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} } },
            { label: "cold denied + adhan_najaf", permState: "denied", useRic: true, eventType: "keydown", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf", stationSoundModes: {} } },
            { label: "cold unsupported + station override", permState: "unsupported", useRic: false, eventType: "click", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: { maghrib: "adhan_najaf" } } }
          ];
          for (const ic of interactionGatedCases) {
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const idleTasks = [];
            const coldDoc = createInteractDoc();
            setGlobal("document", coldDoc);
            activeTimers.clear();
            const futureStationTime = new Date(Date.now() + 2 * 60 * 60 * 1000);
            state.stations = [{ id: "maghrib", name: "صلاة المغرب", time: futureStationTime, isCore: true }];
            state.alertPrefs = ic.prefs;
            setPermForBootGate(ic.permState, ic.useRic ? idleTasks : null, { hasBeenActive: false });

            scheduleDeferredAlertSync();
            // Repeat call while waiting for interaction must deduplicate both listeners and boundary timer
            scheduleDeferredAlertSync();
            assert(
              idleTasks.length === 0,
              `scheduleDeferredAlertSync (${ic.label}) must NOT schedule eager idle load when next prayer is distant`
            );
            assert(
              activeTimers.size === 1,
              `scheduleDeferredAlertSync (${ic.label}) must arm 1 deduplicated passive boundary timer (got ${activeTimers.size})`
            );
            const [boundaryTimerEntry] = Array.from(activeTimers.values());
            assert(
              boundaryTimerEntry.delay > 60 * 60 * 1000 && boundaryTimerEntry.delay <= 2 * 60 * 60 * 1000,
              `scheduleDeferredAlertSync (${ic.label}) boundary timer delay must target next prayer (~2h, got ${boundaryTimerEntry.delay})`
            );
            assert(
              coldDoc.listenerCount("pointerdown") === 1 && coldDoc.listenerCount("keydown") === 1 && coldDoc.listenerCount("click") === 1,
              `scheduleDeferredAlertSync (${ic.label}) must arm exactly 1 deduplicated listener set (got ${coldDoc.listenerCount()})`
            );

            // First user interaction cleans up listeners and boundary timer, then schedules idle load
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
            await new Promise(r => origSetTimeout(r, 30));
            assert(
              activeTimers.size > 0,
              `scheduleDeferredAlertSync (${ic.label}) idle callback must load alert-sync.js and run foreground alert cycle`
            );
            if (typeof coreHooks.scheduleNextStationAlert === "function") {
              coreHooks.scheduleNextStationAlert(new Date(), [], []);
            }
          }

          // 0d. Passive-tab boundary arrival, ALERT_CATCHUP_MS catchup, offsets, clamping, and tickWorshipClock rollover
          // 0d-1. Passive tab boundary timer fires on arrival -> loads alert-sync.js without user interaction
          {
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const idleTasks = [];
            const passiveDoc = createInteractDoc();
            setGlobal("document", passiveDoc);
            activeTimers.clear();
            const soonTime = new Date(Date.now() + 20);
            const laterTime = new Date(Date.now() + 2 * 60 * 60 * 1000);
            state.stations = [
              { id: "dhuhr", name: "صلاة الظهر", time: soonTime, isCore: true },
              { id: "maghrib", name: "صلاة المغرب", time: laterTime, isCore: true }
            ];
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} };
            setPermForBootGate("default", idleTasks, { hasBeenActive: false });

            scheduleDeferredAlertSync();
            assert(idleTasks.length === 0 && activeTimers.size === 1, "Passive boundary arrival test must arm 1 boundary timer without eager idle load");
            const [entry] = Array.from(activeTimers.values());
            activeTimers.clear();
            await new Promise(r => origSetTimeout(r, 30));
            entry.fn();
            await new Promise(r => origSetTimeout(r, 30));
            assert(
              passiveDoc.listenerCount() === 0 && activeTimers.size > 0,
              "Passive boundary timer arrival must clear listeners, load alert-sync.js, and schedule next station alert"
            );
            if (typeof coreHooks.scheduleNextStationAlert === "function") {
              coreHooks.scheduleNextStationAlert(new Date(), [], []);
            }
          }

          // 0d-2. Passive tab opened during ALERT_CATCHUP_MS schedules post-paint idle run immediately
          {
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const idleTasks = [];
            const catchupDoc = createInteractDoc();
            setGlobal("document", catchupDoc);
            activeTimers.clear();
            state.stations = [
              { id: "dhuhr", name: "صلاة الظهر", time: new Date(Date.now() - 60 * 1000), isCore: true },
              { id: "maghrib", name: "صلاة المغرب", time: new Date(Date.now() + 2 * 60 * 60 * 1000), isCore: true }
            ];
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} };
            setPermForBootGate("default", idleTasks, { hasBeenActive: false });

            scheduleDeferredAlertSync();
            assert(
              idleTasks.length === 1 && catchupDoc.listenerCount() === 0 && activeTimers.size === 0,
              `Passive tab inside ALERT_CATCHUP_MS must schedule post-paint idle run (idle=${idleTasks.length}, listeners=${catchupDoc.listenerCount()}, timers=${activeTimers.size})`
            );
            idleTasks[0].cb();
            await new Promise(r => origSetTimeout(r, 30));
            assert(
              activeTimers.size > 0,
              "ALERT_CATCHUP_MS idle callback must load alert-sync.js and run foreground alert cycle"
            );
            if (typeof coreHooks.scheduleNextStationAlert === "function") {
              coreHooks.scheduleNextStationAlert(new Date(), [], []);
            }
          }

          // 0d-3. preAlertMinutes offset, hijriOccasions anchors, nextTransitionMs fallback, and 2147483647ms clamp
          {
            // preAlertMinutes brings a station 14m ahead into ALERT_CATCHUP_MS when preAlertMinutes=15
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const preIdle = [];
            const preDoc = createInteractDoc();
            setGlobal("document", preDoc);
            activeTimers.clear();
            state.stations = [{ id: "maghrib", name: "صلاة المغرب", time: new Date(Date.now() + 14 * 60 * 1000), isCore: true }];
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", preAlertMinutes: 15, stationSoundModes: {} };
            setPermForBootGate("default", preIdle, { hasBeenActive: false });
            scheduleDeferredAlertSync();
            assert(preIdle.length === 1, "preAlertMinutes offset inside ALERT_CATCHUP_MS must schedule post-paint idle catchup");
            preIdle[0].cb();
            await new Promise(r => origSetTimeout(r, 30));
            if (typeof coreHooks.scheduleNextStationAlert === "function") {
              coreHooks.scheduleNextStationAlert(new Date(), [], []);
            }

            // hijriOccasions anchors (sunrise + 30m, fajr + 60m fallback, maghrib + 15m)
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const occDoc = createInteractDoc();
            setGlobal("document", occDoc);
            activeTimers.clear();
            state.stations = [];
            worshipCache.baseTimes = {
              pt: {
                sunrise: new Date(Date.now() + 20 * 60 * 1000),
                maghrib: new Date(Date.now() + 5 * 60 * 60 * 1000)
              }
            };
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", hijriOccasions: true, stationSoundModes: {} };
            setPermForBootGate("default", [], { hasBeenActive: false });
            scheduleDeferredAlertSync();
            assert(activeTimers.size === 1, "hijriOccasions sunrise + 30m anchor must arm 1 boundary timer");
            const [occTimer1] = Array.from(activeTimers.values());
            assert(
              occTimer1.delay >= 49 * 60 * 1000 && occTimer1.delay <= 51 * 60 * 1000,
              `hijriOccasions sunrise + 30m delay expected ~50m, got ${occTimer1.delay}`
            );

            // fajr + 60m fallback when sunrise is absent + maghrib + 15m eve anchor
            clearDeferredAlertTriggers();
            activeTimers.clear();
            worshipCache.baseTimes = {
              pt: {
                fajr: new Date(Date.now() + 2 * 60 * 60 * 1000),
                maghrib: new Date(Date.now() + 30 * 60 * 1000)
              }
            };
            scheduleDeferredAlertSync();
            const [occTimer2] = Array.from(activeTimers.values());
            assert(
              occTimer2.delay >= 44 * 60 * 1000 && occTimer2.delay <= 46 * 60 * 1000,
              `hijriOccasions maghrib + 15m delay expected ~45m, got ${occTimer2.delay}`
            );

            // nextTransitionMs fallback when no station remains today
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            activeTimers.clear();
            state.stations = [{ id: "subh", name: "صلاة الفجر", time: new Date(Date.now() - 3 * 60 * 60 * 1000), isCore: true }];
            worshipCache.nextTransitionMs = Date.now() + 90 * 60 * 1000;
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} };
            scheduleDeferredAlertSync();
            assert(activeTimers.size === 1, "nextTransitionMs fallback must arm 1 boundary timer when no station remains today");
            const [fallbackTimer] = Array.from(activeTimers.values());
            assert(
              fallbackTimer.delay >= 89 * 60 * 1000 && fallbackTimer.delay <= 91 * 60 * 1000,
              `nextTransitionMs fallback delay expected ~90m, got ${fallbackTimer.delay}`
            );

            // 32-bit setTimeout clamp (2147483647ms) and early wake re-arm
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            activeTimers.clear();
            state.stations = [{ id: "maghrib", name: "صلاة المغرب", time: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), isCore: true }];
            scheduleDeferredAlertSync();
            assert(activeTimers.size === 1, "Long delay must arm 1 clamped boundary timer");
            const [clampedTimer] = Array.from(activeTimers.values());
            assert(clampedTimer.delay === 2147483647, `Long boundary delay must clamp to 2147483647ms (got ${clampedTimer.delay})`);
            activeTimers.clear();
            clampedTimer.fn();
            assert(
              typeof lazyHooks.runForegroundAlertCycle !== "function" && activeTimers.size === 1,
              "Early wake from clamped boundary timer must re-arm without loading alert-sync.js"
            );

            // Disabling alerts clears both listeners and boundary timer
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: false, soundMode: "soft", stationSoundModes: {} };
            scheduleDeferredAlertSync();
            assert(
              activeTimers.size === 0 && occDoc.listenerCount() === 0,
              "Disabling alerts must clear deferred interaction listeners and boundary timer"
            );
          }

          // 0d-4. tickWorshipClock rollover loads alert-sync.js when now >= deferredAlertBoundaryMs (even if setTimeout was throttled)
          {
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const tickDoc = createInteractDoc();
            setGlobal("document", tickDoc);
            activeTimers.clear();
            state.coords = { lat: 32.0, lng: 44.33 };
            state.location = { name: "النجف", lat: 32.0, lng: 44.33, tz: "Asia/Baghdad", source: "city" };
            state.locationStatus = "ready";
            const nowRef = new Date();
            syncHijriRollover(nowRef);
            const builtStations = buildWorshipStations(nowRef);
            const soonBoundary = new Date(Date.now() + 20);
            state.stations = [
              { id: "dhuhr", name: "صلاة الظهر", time: soonBoundary, isCore: true },
              { id: "maghrib", name: "صلاة المغرب", time: new Date(Date.now() + 2 * 60 * 60 * 1000), isCore: true },
              ...builtStations.filter(s => s && s.id !== "dhuhr" && s.id !== "maghrib")
            ];
            state.stationsDayKey = getIslamicDayKey(nowRef);
            worshipCache.validFromMs = Date.now() - 60 * 1000;
            worshipCache.nextTransitionMs = Date.now() + 60 * 60 * 1000;
            worshipCache.coreStations = null;
            worshipCache.alertSpecials = null;
            worshipCache.nextBaseTimes = null;
            state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} };
            setPermForBootGate("default", [], { hasBeenActive: false });

            scheduleDeferredAlertSync();
            assert(activeTimers.size === 1, "tickWorshipClock rollover test must arm 1 boundary timer");
            const [[boundaryTimerId]] = Array.from(activeTimers.entries());
            await new Promise(r => origSetTimeout(r, 30));
            // Do NOT fire the throttled setTimeout; trigger tickWorshipClock instead
            coreHooks.tickWorshipClock?.();
            assert(
              !activeTimers.has(boundaryTimerId) && tickDoc.listenerCount() === 0,
              "tickWorshipClock rollover must clear deferred boundary timer and interaction listeners synchronously"
            );
            await new Promise(r => origSetTimeout(r, 30));
            assert(
              activeTimers.size > 0,
              "tickWorshipClock rollover must load alert-sync.js and run foreground alert cycle when boundary has arrived"
            );
            if (typeof coreHooks.scheduleNextStationAlert === "function") {
              coreHooks.scheduleNextStationAlert(new Date(), [], []);
            }
          }

          // Eager cases (granted OR already activated with active audio) schedule idle load immediately and deduplicate while pending
          const eagerBootCases = [
            { label: "granted + soundMode=off", permState: "granted", hasBeenActive: false, useRic: true, prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } },
            { label: "activated default + soft", permState: "default", hasBeenActive: true, useRic: true, prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} } }
          ];
          for (const pc of eagerBootCases) {
            clearDeferredAlertTriggers();
            resetWorshipCacheForBoot();
            lazyHooks.runForegroundAlertCycle = undefined;
            const idleTasks = [];
            const eagerDoc = createInteractDoc();
            setGlobal("document", eagerDoc);
            activeTimers.clear();
            const futureStationTime = new Date(Date.now() + 2 * 60 * 60 * 1000);
            state.stations = [{ id: "maghrib", name: "صلاة المغرب", time: futureStationTime, isCore: true }];
            state.alertPrefs = pc.prefs;
            setPermForBootGate(pc.permState, pc.useRic ? idleTasks : null, { hasBeenActive: pc.hasBeenActive });

            scheduleDeferredAlertSync();
            scheduleDeferredAlertSync();
            assert(idleTasks.length === 1 && eagerDoc.listenerCount() === 0, `scheduleDeferredAlertSync (${pc.label}) must schedule 1 eager idle callback without interaction listeners`);
            idleTasks[0].cb();
            await new Promise(r => origSetTimeout(r, 30));
            assert(
              activeTimers.size > 0,
              `scheduleDeferredAlertSync (${pc.label}) idle callback must load alert-sync.js and run foreground alert cycle`
            );
            if (typeof coreHooks.scheduleNextStationAlert === "function") {
              coreHooks.scheduleNextStationAlert(new Date(), [], []);
            }
          }

          // Once lazyHooks.runForegroundAlertCycle is loaded, scheduleDeferredAlertSync is a no-op
          clearDeferredAlertTriggers();
          lazyHooks.runForegroundAlertCycle = () => {};
          const alreadyLoadedIdle = [];
          const loadedDoc = createInteractDoc();
          setGlobal("document", loadedDoc);
          activeTimers.clear();
          setPermForBootGate("default", alreadyLoadedIdle, { hasBeenActive: false });
          state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft" };
          scheduleDeferredAlertSync();
          assert(alreadyLoadedIdle.length === 0 && activeTimers.size === 0 && loadedDoc.listenerCount() === 0, "scheduleDeferredAlertSync must no-op when runForegroundAlertCycle is already loaded");
          } finally {
            clearDeferredAlertTriggers();
            Object.assign(worshipCache, savedCache);
            // Restore notification mock document for subsequent sections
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
        serviceWorker: {
          controller: swReg.active,
          ready: Promise.resolve(swReg),
          getRegistration: () => Promise.resolve(swReg)
        }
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

    // 6. Static checks: restored #notifPopover without verbose audio note, settings.html clean notification UI, core-app toggle/offset handlers, no new localStorage keys
    runSourceChecks(assert, [
      {
        file: "assets/js/state.js",
        mustInclude: [
          ['id="notifPopover"', "shared-shell.js must inject #notifPopover"],
          ['const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";', "ALERT_PREFS_KEY must remain mafatih_alert_prefs_v1"]
        ],
        mustExclude: [['id="notifAudioNote"', "shared-shell.js must inject #notifPopover without verbose #notifAudioNote"]]
      },
      { file: "settings.html", mustExclude: [['id="settingsNotifAudioNote"', "settings.html must not contain removed #settingsNotifAudioNote"]] },
      {
        file: "assets/js/core-app.js",
        mustExclude: [
          ['if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {\n        scheduleNextStationAlert', "core-app.js prayer toggle handler must not gate scheduleNextStationAlert on Notification.permission"],
          ['if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {\n      scheduleNextStationAlert', "core-app.js pre-alert offset handler must not gate scheduleNextStationAlert on Notification.permission"]
        ]
      }
    ]);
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
      assert(
        swPlayRes.played === true && swPlayRes.cached === true && fetchCalls === 1 && cachePutCount === 1,
        `Deferred cacheAdhanClip must hit SW-populated amli-audio-v2 and skip fetch() (res=${JSON.stringify(swPlayRes)}, fetch=${fetchCalls}, put=${cachePutCount})`
      );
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
      assert(
        uncachedFailRes.played === false && uncachedFailRes.cached === false && uncachedFailRes.reason === "unavailable",
        `Non-autoplay online playback error with uncached clip must return unavailable (got ${JSON.stringify(uncachedFailRes)})`
      );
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
      assert(
        cachedFallbackRes.played === true && cachedFallbackRes.cached === true && fallbackCalls === 2 && networkErrorFetchCalls === 0,
        `Non-autoplay online error with cached clip must fall back to cached playback without fetch (got ${JSON.stringify(cachedFallbackRes)}, calls=${fallbackCalls}, fetches=${networkErrorFetchCalls})`
      );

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
      assert(
        autoplayBlockedRes.played === false && autoplayBlockedRes.cached === true &&
        autoplayBlockedRes.reason === "autoplay-blocked" && autoplayFetchCalls === 1,
        `NotAllowedError branch must cache clip via cacheAdhanClip (res=${JSON.stringify(autoplayBlockedRes)}, fetchCalls=${autoplayFetchCalls})`
      );
    }
    }
  );

  // 8. Per-prayer alert sound overrides, non-prayer/pre-alert clamping, multi-clip Adhan cache & #alertTestNotifBtn
  {
  runSourceChecks(assert, [
    {
      file: "settings.html",
      mustInclude: [['id="alertTestNotifBtn"', "settings.html must include #alertTestNotifBtn"]],
      mustExclude: [
        ['id="alertPerPrayerSounds"', "settings.html must NOT include removed #alertPerPrayerSounds"],
        ...["fajr", "dhuhr", "asr", "maghrib", "isha"].map(k => [`data-station-sound="${k}"`, `settings.html must NOT include removed select[data-station-sound="${k}"]`])
      ]
    },
    { file: "assets/js/core-app.js", mustInclude: [["function showPrayerNotification", "core-app.js must export shared showPrayerNotification"]] },
    { file: "assets/js/notif-ui.js", mustInclude: [["alertTestNotifBtn", "notif-ui.js must bind #alertTestNotifBtn"]] },
    { file: "assets/js/pages/times.js", mustExclude: [["function showPrayerNotification", "times.js must reuse shared showPrayerNotification"]] },
    { file: "assets/js/alert-sync.js", mustInclude: [["resolveStationSoundMode", "alert-sync.js must use resolveStationSoundMode"]] },
    { file: "assets/js/adhan-audio.js", mustInclude: ["getReferencedAdhanClipIds", "resolveStationSoundMode"] },
    { file: "sw.js", mustInclude: [["OBLIGATORY_ADHAN_STATION_IDS", "sw.js must restrict ?playAdhan= to obligatory prayer stations"]] }
  ]);

  // Runtime checks for normalization, clamping, and referenced clip extraction
  const normDefault = normalizeAlertPrefs({});
  assert(
    normDefault.stationSoundModes &&
    Object.keys(normDefault.stationSoundModes).length === 0,
    "stationSoundModes must default to empty object (all inherit)"
  );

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
  assert(resolveStationSoundMode("subh", customPrefs) === "adhan_najaf", "subh must alias to fajr override");
  assert(resolveStationSoundMode("fajr", customPrefs) === "adhan_najaf", "fajr must resolve to its override");
  assert(resolveStationSoundMode("dhuhr", customPrefs) === "off", "dhuhr must resolve to 'off'");
  assert(resolveStationSoundMode("asr", customPrefs) === "soft", "asr inherit must fall back to global soundMode");
  assert(resolveStationSoundMode("maghrib", customPrefs) === "adhan_hijaz", "maghrib must resolve to its override");

  // Non-prayer stations and pre-alerts must clamp adhan_* to 'soft'
  const globalAdhanPrefs = normalizeAlertPrefs({ soundMode: "adhan_najaf" });
  assert(resolveStationSoundMode("shuruq", globalAdhanPrefs) === "soft", "shuruq must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("imsak", globalAdhanPrefs) === "soft", "imsak must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("midnight", globalAdhanPrefs) === "soft", "midnight must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("layl", globalAdhanPrefs) === "soft", "layl must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("fajr", globalAdhanPrefs, { isPreAlert: true }) === "soft", "pre-alerts must clamp adhan_* to 'soft'");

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
    runSourceChecks(assert, [
      { file: "assets/js/pages/times.js", mustMatch: [[/worshipBootState\.firstCardPaintDone\s*&&\s*coreStations\.length[\s\S]*?scheduleDeferredAlertSync\(\)/, "times.js renderWorshipTimes() must gate scheduleDeferredAlertSync() on worshipBootState.firstCardPaintDone and populated coreStations"]] },
      {
        file: "assets/js/catalog-store.js",
        mustInclude: ["coreHooks.schedulePostPaintIdleWork", "onFirstUserInteraction"],
        mustMatch: [[/hydrateCatalogState\(fresh\);\s*scheduleColdCatalogPersist\(fresh\);/, "catalog-store.js must schedule cold persistence after hydrateCatalogState(fresh) via scheduleColdCatalogPersist + onFirstUserInteraction"]]
      },
      {
        file: "assets/js/alert-sync.js",
        mustInclude: [["foregroundCycleGuard", "alert-sync.js must use foregroundCycleGuard"]],
        mustExclude: [["Notification.permission", "alert-sync.js must use cached getNotifPermission instead of direct Notification.permission reads"]]
      }
    ]);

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
        const rafQueue = [];
        const ricQueue = [];
        setGlobal("requestAnimationFrame", cb => { rafQueue.push(cb); return rafQueue.length; });
        setGlobal("cancelAnimationFrame", () => {});
        setGlobal("requestIdleCallback", (cb, opts) => { ricQueue.push({ cb, opts }); return ricQueue.length; });
        setGlobal("cancelIdleCallback", () => {});

        let postPaintRan = 0;
        schedulePostPaintIdleWork(() => { postPaintRan++; }, 2000);
        assert(rafQueue.length === 0 && ricQueue.length === 0 && postPaintRan === 0, "schedulePostPaintIdleWork must wait for markFirstPaintReady() before queuing rAF or rIC");
        markFirstPaintReady();
        assert(ricQueue.length === 0 && postPaintRan === 0, "schedulePostPaintIdleWork must NOT schedule requestIdleCallback before requestAnimationFrame commits");
        assert(rafQueue.length === 1, `schedulePostPaintIdleWork must queue 1 rAF after markFirstPaintReady (got ${rafQueue.length})`);
        rafQueue.shift()();
        assert(ricQueue.length === 1 && ricQueue[0].opts?.timeout === 2000, "schedulePostPaintIdleWork must schedule requestIdleCallback after rAF commits");
        ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 50 });
        assert(postPaintRan === 1, "schedulePostPaintIdleWork callback must execute on idle slice");

        // Visible tab (document.hidden === false): schedulePostPaintIdleWork & scheduleDeferredAlertSync wait for rAF
        setGlobal("document", { hidden: false });
        let visiblePostPaintRan = 0;
        schedulePostPaintIdleWork(() => { visiblePostPaintRan++; }, 1800);
        assert(rafQueue.length === 1 && ricQueue.length === 0, "Visible tab: schedulePostPaintIdleWork must wait for rAF before rIC");
        rafQueue.shift()();
        assert(ricQueue.length === 1 && ricQueue[0].opts?.timeout === 1800, "Visible tab: schedulePostPaintIdleWork must queue rIC after rAF");
        ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 50 });
        assert(visiblePostPaintRan === 1, "Visible tab: schedulePostPaintIdleWork callback must execute");

        // Hidden tab (document.hidden === true): schedulePostPaintIdleWork skips rAF and queues rIC directly
        setGlobal("document", { hidden: true });
        let hiddenPostPaintRan = 0;
        schedulePostPaintIdleWork(() => { hiddenPostPaintRan++; }, 1800);
        assert(rafQueue.length === 0, `Hidden tab: schedulePostPaintIdleWork must skip rAF (got ${rafQueue.length} queued)`);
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
        assert(winIdle.length === 0 && rafQueue.length === 1, "Visible tab: scheduleDeferredAlertSync must wait for rAF before scheduling requestIdleCallback");
        rafQueue.shift()();
        assert(winIdle.length === 1 && winIdle[0].opts?.timeout === 2000, "Visible tab: scheduleDeferredAlertSync must schedule requestIdleCallback({ timeout: 2000 }) after rAF");
        // Drain the visible-tab callback so deferredAlertSyncScheduled resets before the hidden-tab test
        winIdle.shift().cb();
        await new Promise(r => origSetTimeout(r, 20));
        lazyHooks.runForegroundAlertCycle = undefined;

        setGlobal("document", { hidden: true });
        scheduleDeferredAlertSync();
        assert(rafQueue.length === 0, `Hidden tab: scheduleDeferredAlertSync must skip rAF (got ${rafQueue.length} queued)`);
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
          assert(rafQueue.length === 1 && rescheduleTimers.length === 0, "Visible tab: rescheduleAlertsIfChanged must wait for rAF before setTimeout");
          rafQueue.shift()();
          assert(rescheduleTimers.length === 1 && rescheduleTimers[0].delay === 0, "Visible tab: rescheduleAlertsIfChanged must queue setTimeout(..., 0) after rAF");
          rescheduleTimers.shift().fn();
          assert(schedAlertCalls === 1 && bgSyncCalls === 1, "Visible tab: rescheduleAlertsIfChanged must run alert reschedule after rAF + timer");

          setGlobal("document", { hidden: true });
          rescheduleAlertsIfChanged(true, fakeCoreStations);
          assert(rafQueue.length === 0, `Hidden tab: rescheduleAlertsIfChanged must skip rAF (got ${rafQueue.length} queued)`);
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
          const makeColdDoc = () => {
            const listeners = new Map();
            return {
              visibilityState: "visible",
              querySelector() { return null; },
              addEventListener(type, fn, opts) {
                if (!listeners.has(type)) listeners.set(type, []);
                listeners.get(type).push({ fn, opts });
              },
              removeEventListener(type, fn) {
                const list = listeners.get(type);
                if (!list) return;
                const idx = list.findIndex(e => e.fn === fn);
                if (idx >= 0) list.splice(idx, 1);
              },
              dispatch(type, ev = {}) {
                const list = [...(listeners.get(type) || [])];
                for (const entry of list) {
                  if (entry.opts && entry.opts.once) this.removeEventListener(type, entry.fn);
                  entry.fn(ev);
                }
              },
              listenerCount(type) {
                if (type) return (listeners.get(type) || []).length;
                let total = 0;
                for (const list of listeners.values()) total += list.length;
                return total;
              }
            };
          };
          try {
            // Cold visit with document.addEventListener defers idle persist until tab hide or user interaction
            const docVis = makeColdDoc();
            setGlobal("document", docVis);
            coldCatalogStore.scheduleColdCatalogPersist({ catalogScope: "home", data: [{ id: 1 }] });
            coldCatalogStore.scheduleColdCatalogPersist({ catalogScope: "home", data: [{ id: 2 }] });
            assert(scheduledIdleFns.length === 0, "Cold scheduleColdCatalogPersist must NOT schedule idle persist before interaction or tab hide");
            assert(
              docVis.listenerCount("pointerdown") === 1 &&
              docVis.listenerCount("keydown") === 1 &&
              docVis.listenerCount("click") === 1 &&
              docVis.listenerCount("visibilitychange") === 1,
              `Cold scheduleColdCatalogPersist must deduplicate interaction + visibilitychange listeners (got ${docVis.listenerCount()})`
            );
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
          serviceWorker: { controller: swReg.active, ready: Promise.resolve(swReg), getRegistration: () => Promise.resolve(swReg) },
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
      serviceWorker: {
        controller: swReg.active,
        ready: Promise.resolve(swReg),
        getRegistration: () => Promise.resolve(swReg)
      }
    });

    // 1. Post-midnight legal midnight alert catch-up grace in America/New_York on 2026-03-09 (DST)
    state.previewDate = null;
    state.mafatih = [];
    state.hijriDayBuckets = null;
    state.coords = { lat: 40.7128, lng: -74.006 };
    state.location = { lat: 40.7128, lng: -74.006, cityAr: "نيويورك", countryAr: "الولايات المتحدة", tz: "America/New_York", source: "manual" };
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      midnight: true,
      soundMode: "chime"
    });

    const nyRef = new Date("2026-03-09T04:00:00Z");
    const nyPrevDay = PrayerTiming.shiftCalendarDate(nyRef, -1, "America/New_York");
    const nyPrevTimes = PrayerTiming.computePrayerTimes(state.coords, nyPrevDay, state.calcSettings, { timeZone: "America/New_York" });
    const midDate = nyPrevTimes.sunnah.middleOfTheNight;
    const midMs = midDate.getTime();
    const midDayKey = TzDate.getCivilDateKey(midDate, "America/New_York");
    assert(midDayKey === "2026-03-09", `Expected NY DST legal midnight on 2026-03-09, got ${midDayKey}`);

    // At mid + 1s: activeMidnightSunnah must keep 2026-03-09 midnight and fire once
    const tMidPlus1s = new Date(midMs + 1000);
    worshipCache.key = "";
    const stations1 = buildWorshipStations(tMidPlus1s);
    const payload1 = swSyncFn(tMidPlus1s, stations1, true);
    const swMid1 = payload1 && payload1.stations.find(s => s.id === "midnight");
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
    worshipCache.key = "";
    const stations2 = buildWorshipStations(tMidPlus4m59s);
    const payload2 = swSyncFn(tMidPlus4m59s, stations2, true);
    const swMid2 = payload2 && payload2.stations.find(s => s.id === "midnight");
    assert(swMid2 && swMid2.timeMs === midMs, `NY DST mid+4m59s: midnight must stay at ${midDate.toISOString()}`);
    checkFn(tMidPlus4m59s, stations2);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `NY DST mid+4m59s: midnight must not double-fire (got ${osNotifCalls})`);

    // At mid + 5m01s: past grace window, midnight advances to 2026-03-09 night
    const tMidPlus5m01s = new Date(midMs + ALERT_CATCHUP_MS + 1000);
    worshipCache.key = "";
    const stations3 = buildWorshipStations(tMidPlus5m01s);
    const payload3 = swSyncFn(tMidPlus5m01s, stations3, true);
    const swMid3 = payload3 && payload3.stations.find(s => s.id === "midnight");
    assert(swMid3 && swMid3.tag === "2026-03-09-midnight", `NY DST mid+5m01s: midnight must advance to 2026-03-09-midnight, got ${swMid3?.tag}`);

    // 2. Late-night 23:56 alert cross-midnight deduplication (no duplicate at 00:00:05)
    ls.clear();
    state.firedToday = {};
    state.coords = { lat: 59.9139, lng: 10.7522 };
    state.location = { lat: 59.9139, lng: 10.7522, cityAr: "أوسلو", countryAr: "النرويج", tz: "Europe/Oslo", source: "manual" };
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      isha: true,
      soundMode: "adhan_najaf"
    });
    const lateIshaTime = new Date("2026-06-21T21:56:00Z"); // 23:56 CEST in Europe/Oslo
    const fakeStations = [{
      id: "isha",
      name: "صلاة العشاء",
      time: lateIshaTime,
      endTime: new Date("2026-06-21T23:30:00Z")
    }];
    osNotifCalls = 0;
    audioPlayCalls = 0;
    const t2356 = new Date("2026-06-21T21:56:15Z"); // 23:56:15 CEST (2026-06-21)
    checkFn(t2356, fakeStations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `23:56 alert: expected 1 notification, got ${osNotifCalls}`);
    assert(audioPlayCalls === 1, `23:56 alert: expected 1 audio call, got ${audioPlayCalls}`);
    assert(state.firedToday["2026-06-21-isha"] === true, "23:56 alert: must record station civil date 2026-06-21-isha");

    const t000005 = new Date("2026-06-21T22:00:05Z"); // 00:00:05 CEST (2026-06-22, still within 5m catchup)
    checkFn(t000005, fakeStations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `00:00:05 cross-midnight check: expected 0 duplicate notifications (total=${osNotifCalls})`);
    assert(audioPlayCalls === 1, `00:00:05 cross-midnight check: expected 0 duplicate audio calls (total=${audioPlayCalls})`);
    const persistedAfterMidnight = JSON.parse(ls.getItem(FIRED_ALERTS_KEY) || "{}");
    assert(persistedAfterMidnight["2026-06-21-isha"] === true, "00:00:05 cross-midnight check: 3-day window must retain 2026-06-21-isha");

    // 3. Post-sunset SW payload tag parity (tomorrow's prayers carry tomorrow's civil date)
    // محطتا الإمساك والإفطار لا تظهران إلا في يوم صيام، فنفعّل الفلترين (21-22 يونيو 2026 ≈ 6-7 محرم، من أول تسعة محرم المستحبة)
    state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: true, fastRecommended: true, nightPrayerBeforeNawafil: false };
    state.coords = { lat: 33.3152, lng: 44.3661 };
    state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      imsak: true,
      subh: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      midnight: true
    });
    const baghdadEvening = new Date("2026-06-21T17:30:00Z"); // 20:30+03:00 (after sunset on 2026-06-21)
    worshipCache.key = "";
    const eveningStations = buildWorshipStations(baghdadEvening);
    const eveningPayload = swSyncFn(baghdadEvening, eveningStations, true);
    assert(eveningPayload && eveningPayload.dayKey === "2026-06-21", `Expected Baghdad evening dayKey=2026-06-21, got ${eveningPayload?.dayKey}`);
    for (const id of ["imsak", "subh", "dhuhr", "asr"]) {
      const item = eveningPayload && eveningPayload.stations.find(s => s.id === id && !s.isPreAlert);
      assert(Boolean(item), `Post-sunset SW payload missing station '${id}'`);
      if (item) {
        const expectedDay = TzDate.getCivilDateKey(new Date(item.timeMs), "Asia/Baghdad");
        assert(expectedDay === "2026-06-22", `Post-sunset station '${id}' should be on 2026-06-22, got ${expectedDay}`);
        assert(item.tag === `2026-06-22-${id}`, `Post-sunset station '${id}' tag should be 2026-06-22-${id}, got ${item.tag}`);
      }
    }

    // 4. sw.js pruneFiredMap 3-day civil-date window
    const swSrcText = readText("sw.js");
    const { pruneFiredMap } = extractSwPruneHelpers(swSrcText);
    const pruned = pruneFiredMap({
      "2026-06-19-subh": true,
      "2026-06-20-isha": true,
      "2026-06-21-dhuhr": true,
      "2026-06-22-subh": true,
      "2026-06-23-subh": true
    }, "2026-06-21");
    assert(!pruned["2026-06-19-subh"], "sw.js pruneFiredMap should drop 2-day-old tag 2026-06-19-subh");
    assert(pruned["2026-06-20-isha"] === true, "sw.js pruneFiredMap must preserve yesterday tag 2026-06-20-isha");
    assert(pruned["2026-06-21-dhuhr"] === true, "sw.js pruneFiredMap must preserve today tag 2026-06-21-dhuhr");
    assert(pruned["2026-06-22-subh"] === true, "sw.js pruneFiredMap must preserve tomorrow tag 2026-06-22-subh");
    assert(!pruned["2026-06-23-subh"], "sw.js pruneFiredMap should drop +2-day tag 2026-06-23-subh");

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
    assert(swSrcText.includes("let firedCacheQueue = Promise.resolve()") && swSrcText.includes("enqueueFiredCacheOp") && swSrcText.includes("Array.isArray(data.tags)"), "sw.js must serialize ALERT_FIRED_KEY updates via firedCacheQueue and accept data.tags array");

    // 6. Pre-sunset SW payload includes tomorrow's Imsak & Fajr, stale state.stations refreshes, and core-app.js re-syncs on sunset rollover
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      imsak: true,
      fajr: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      midnight: true
    });
    const baghdadNoon = new Date("2026-06-21T10:00:00Z"); // 13:00+03:00 (before sunset on 2026-06-21)
    worshipCache.key = "";
    const noonStations = buildWorshipStations(baghdadNoon);
    const noonPayload = swSyncFn(baghdadNoon, noonStations, true);
    const nextDaySubh = noonPayload && noonPayload.stations.find(s => s.tag === "2026-06-22-subh");
    const nextDayImsak = noonPayload && noonPayload.stations.find(s => s.tag === "2026-06-22-imsak");
    assert(Boolean(nextDaySubh && nextDayImsak), "Pre-sunset SW payload must include tomorrow's 2026-06-22-subh and 2026-06-22-imsak");
    const nextDayIftar = noonPayload && noonPayload.stations.find(s => s.tag === "2026-06-22-iftar");
    assert(Boolean(nextDayIftar), "Pre-sunset SW payload must include tomorrow's 2026-06-22-iftar on a fasting day");
    // الفلاتر تتحكم بالتنبيهين: إيقاف الصيام الواجب والمستحب يزيل الإمساك والإفطار من الحمولة
    const filtersBeforeFastOff = state.timerFilters;
    state.timerFilters = { ...filtersBeforeFastOff, fastObligatory: false, fastRecommended: false };
    worshipCache.key = "";
    const noFastPayload = swSyncFn(baghdadNoon, buildWorshipStations(baghdadNoon), true);
    assert(
      Boolean(noFastPayload) && !noFastPayload.stations.some(s => /-(imsak|iftar)(-pre-\d+)?$/.test(s.tag)),
      "Fasting filters OFF must remove imsak/iftar (and their pre-alerts) from the SW payload"
    );
    state.timerFilters = filtersBeforeFastOff;
    worshipCache.key = "";

    // Stale stations from noon must be refreshed when syncing at evening
    state.stations = noonStations;
    const staleRefreshPayload = syncAlertScheduleFromState({ now: baghdadEvening, force: true });
    assert(
      Boolean(staleRefreshPayload && staleRefreshPayload.stations.some(s => s.tag === "2026-06-22-subh") && staleRefreshPayload.dayKey === "2026-06-21"),
      "syncAlertScheduleFromState must refresh stale stations when worshipCache is invalid"
    );

    const coreAppText = readText("assets/js/core-app.js");
    assert(
      coreAppText.includes("triggerBackgroundAlertSync({ now: rollNow, force: true })") &&
      coreAppText.includes("coreHooks.isWorshipCacheValid"),
      "core-app.js must re-sync background alerts on sunset rollover and validate worshipCache freshness"
    );

    // 7. Pre-Fajr alert sync includes same-day Maghrib, Isha, and their pre-alerts in both times.js and alert-sync.js (v179)
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      fajr: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      preAlertMinutes: 10
    });
    const baghdadPreFajr = new Date("2026-06-21T00:15:00Z"); // 03:15+03:00 (between midnight and Fajr on 2026-06-21)
    worshipCache.key = "";
    const preFajrStations = buildWorshipStations(baghdadPreFajr);
    const preFajrTimesPayload = swSyncFn(baghdadPreFajr, preFajrStations, true);
    state.stations = preFajrStations;
    const preFajrLazyPayload = syncAlertScheduleFromState({ now: baghdadPreFajr, force: true });
    for (const [label, pl] of [["pages/times.js", preFajrTimesPayload], ["alert-sync.js", preFajrLazyPayload]]) {
      for (const expectedTag of [
        "2026-06-21-subh",
        "2026-06-21-maghrib",
        "2026-06-21-maghrib-pre-10",
        "2026-06-21-isha",
        "2026-06-21-isha-pre-10",
        "2026-06-22-subh"
      ]) {
        assert(
          Boolean(pl && pl.stations.some(s => s.tag === expectedTag)),
          `Pre-Fajr ${label} SW payload must include ${expectedTag}`
        );
      }
    }
    const alertSyncSrcText = readText("assets/js/alert-sync.js");
    assert(
      alertSyncSrcText.includes("worshipCache.alertSpecials && isWorshipCacheValid(now)"),
      "alert-sync.js getAlertSpecialStations must validate isWorshipCacheValid(now) before returning cached alertSpecials"
    );

    // 8. DST fall-back / two consecutive Islamic nights' nocturnal alerts on the same civil date (v186)
    state.coords = { lat: 39.7684, lng: -86.1581 };
    state.location = { lat: 39.7684, lng: -86.1581, cityAr: "إنديانابوليس", countryAr: "الولايات المتحدة", tz: "America/Indiana/Indianapolis", source: "manual" };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      midnight: true,
      nightPrayer: true,
      extraStations: true,
      soundMode: "chime"
    });
    const oct31Times = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-10-31T16:00:00Z"), state.calcSettings, { timeZone: "America/Indiana/Indianapolis" });
    const nov01Times = PrayerTiming.computePrayerTimes(state.coords, new Date("2026-11-01T16:00:00Z"), state.calcSettings, { timeZone: "America/Indiana/Indianapolis" });
    const night1Mid = oct31Times.sunnah.middleOfTheNight; // 2026-11-01 ~00:50 EDT
    const night2Mid = nov01Times.sunnah.middleOfTheNight; // 2026-11-01 ~23:50 EST
    assert(
      TzDate.getCivilDateKey(night1Mid, "America/Indiana/Indianapolis") === "2026-11-01" &&
      TzDate.getCivilDateKey(night2Mid, "America/Indiana/Indianapolis") === "2026-11-01",
      `Indianapolis DST fall-back test requires both Oct 31 and Nov 1 legal midnights on civil date 2026-11-01 (got ${TzDate.getCivilDateKey(night1Mid, "America/Indiana/Indianapolis")} & ${TzDate.getCivilDateKey(night2Mid, "America/Indiana/Indianapolis")})`
    );
    osNotifCalls = 0;
    const tNight1 = new Date(night1Mid.getTime() + 1000);
    worshipCache.key = "";
    const stNight1 = buildWorshipStations(tNight1);
    const plNight1 = swSyncFn(tNight1, stNight1, true);
    assert(
      Boolean(plNight1 && plNight1.stations.some(s => s.tag === "2026-10-31-midnight") && plNight1.stations.some(s => s.tag === "2026-11-01-midnight")),
      "DST fall-back SW payload must retain distinct 2026-10-31-midnight and 2026-11-01-midnight tags on same civil date"
    );
    checkFn(tNight1, stNight1);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 2, `DST fall-back Night 1 (midnight + layl): expected 2 notifications, got ${osNotifCalls}`);
    const tNight2 = new Date(night2Mid.getTime() + 1000);
    worshipCache.key = "";
    const stNight2 = buildWorshipStations(tNight2);
    checkFn(tNight2, stNight2);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 4, `DST fall-back Night 2 (midnight + layl) must NOT be dropped (expected total 4 notifications, got ${osNotifCalls})`);
    assert(
      state.firedToday["2026-10-31-midnight"] === true &&
      state.firedToday["2026-11-01-midnight"] === true &&
      state.firedToday["2026-10-31-layl"] === true &&
      state.firedToday["2026-11-01-layl"] === true,
      "Both 2026-10-31 and 2026-11-01 midnight & layl tags must be recorded in firedToday"
    );

    // 9. High-latitude Tromso morning alerts crossing local midnight retain distinct solar-day tags (v215)
    const tromsoCoords = { lat: 69.6492, lng: 18.9553 };
    const tromsoTz = "Europe/Oslo";
    state.coords = tromsoCoords;
    state.location = { lat: tromsoCoords.lat, lng: tromsoCoords.lng, cityAr: "ترومسو", countryAr: "النرويج", tz: tromsoTz, source: "manual" };

    // 9a. MuslimWorldLeague imsak-pre-15 on 2026-03-20 and 2026-03-21 (Day 2 pre-alert crosses before midnight onto 2026-03-20)
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, method: "MuslimWorldLeague", adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, fajr: -78 } };
    state.firedToday = {};
    ls.clear();
    // الإمساك لا يظهر إلا في يوم صيام: نزيح التاريخ الهجري ليكون 20-21 مارس هما 13-14 شوال (الأيام البيض المستحبة)
    const prevHijriOffsetForImsak = state.hijriOffset;
    const prevHijriForImsak = state.hijri;
    state.hijriOffset = 12;
    state.hijri = { year: 1447, month: 10, day: 13 };
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      fajr: false,
      shuruq: false,
      dhuhr: false,
      asr: false,
      maghrib: false,
      isha: false,
      imsak: true,
      midnight: false,
      extraStations: false,
      preAlertMinutes: 15,
      soundMode: "chime"
    });
    const mwlDay1 = PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-20T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz });
    const mwlDay2 = PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-21T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz });
    const imsakPre1 = new Date(mwlDay1.pt.fajr.getTime() - 25 * 60000);
    const imsakPre2 = new Date(mwlDay2.pt.fajr.getTime() - 25 * 60000);
    assert(
      TzDate.getCivilDateKey(imsakPre1, tromsoTz) === "2026-03-20" &&
      TzDate.getCivilDateKey(imsakPre2, tromsoTz) === "2026-03-20",
      `Tromso MWL test requires both Day 1 & Day 2 imsak-pre-15 on civil date 2026-03-20 (got ${TzDate.getCivilDateKey(imsakPre1, tromsoTz)} & ${TzDate.getCivilDateKey(imsakPre2, tromsoTz)})`
    );
    osNotifCalls = 0;
    const tImsak1 = new Date(imsakPre1.getTime() + 1000);
    worshipCache.key = "";
    const stImsak1 = buildWorshipStations(tImsak1);
    const plImsak1 = swSyncFn(tImsak1, stImsak1, true);
    assert(
      Boolean(
        plImsak1 &&
        plImsak1.stations.some(s => s.tag === "2026-03-20-imsak-pre-15") &&
        plImsak1.stations.some(s => s.tag === "2026-03-21-imsak-pre-15")
      ),
      "Tromso MWL SW payload must retain distinct 2026-03-20-imsak-pre-15 and 2026-03-21-imsak-pre-15 tags"
    );
    checkFn(tImsak1, stImsak1);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `Tromso MWL Day 1 imsak-pre-15: expected 1 notification, got ${osNotifCalls}`);
    const tImsak2 = new Date(imsakPre2.getTime() + 1000);
    worshipCache.key = "";
    const stImsak2 = buildWorshipStations(tImsak2);
    checkFn(tImsak2, stImsak2);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 2, `Tromso MWL Day 2 imsak-pre-15 must NOT be dropped (expected total 2 notifications, got ${osNotifCalls})`);
    assert(
      state.firedToday["2026-03-20-imsak-pre-15"] === true &&
      state.firedToday["2026-03-21-imsak-pre-15"] === true,
      "Both 2026-03-20-imsak-pre-15 and 2026-03-21-imsak-pre-15 must be recorded in firedToday"
    );
    state.hijriOffset = prevHijriOffsetForImsak;
    state.hijri = prevHijriForImsak;

    // 9b. Tehran subh on 2026-03-20 and 2026-03-21 (Day 2 Fajr crosses before midnight onto 2026-03-20)
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, method: "Tehran", adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, fajr: -108 } };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      fajr: true,
      shuruq: false,
      dhuhr: false,
      asr: false,
      maghrib: false,
      isha: false,
      imsak: false,
      midnight: false,
      extraStations: false,
      preAlertMinutes: 0,
      soundMode: "chime"
    });
    const tehDay1 = PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-20T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz });
    const tehDay2 = PrayerTiming.computePrayerTimes(tromsoCoords, new Date("2026-03-21T12:00:00Z"), state.calcSettings, { timeZone: tromsoTz });
    assert(
      TzDate.getCivilDateKey(tehDay1.pt.fajr, tromsoTz) === "2026-03-20" &&
      TzDate.getCivilDateKey(tehDay2.pt.fajr, tromsoTz) === "2026-03-20",
      `Tromso Tehran test requires both Day 1 & Day 2 subh on civil date 2026-03-20 (got ${TzDate.getCivilDateKey(tehDay1.pt.fajr, tromsoTz)} & ${TzDate.getCivilDateKey(tehDay2.pt.fajr, tromsoTz)})`
    );
    osNotifCalls = 0;
    const tSubh1 = new Date(tehDay1.pt.fajr.getTime() + 1000);
    worshipCache.key = "";
    const stSubh1 = buildWorshipStations(tSubh1);
    const plSubh1 = swSyncFn(tSubh1, stSubh1, true);
    assert(
      Boolean(
        plSubh1 &&
        plSubh1.stations.some(s => s.tag === "2026-03-20-subh") &&
        plSubh1.stations.some(s => s.tag === "2026-03-21-subh")
      ),
      "Tromso Tehran SW payload must retain distinct 2026-03-20-subh and 2026-03-21-subh tags"
    );
    checkFn(tSubh1, stSubh1);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `Tromso Tehran Day 1 subh: expected 1 notification, got ${osNotifCalls}`);
    const tSubh2 = new Date(tehDay2.pt.fajr.getTime() + 1000);
    worshipCache.key = "";
    const stSubh2 = buildWorshipStations(tSubh2);
    checkFn(tSubh2, stSubh2);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 2, `Tromso Tehran Day 2 subh must NOT be dropped (expected total 2 notifications, got ${osNotifCalls})`);
    assert(
      state.firedToday["2026-03-20-subh"] === true &&
      state.firedToday["2026-03-21-subh"] === true,
      "Both 2026-03-20-subh and 2026-03-21-subh must be recorded in firedToday"
    );

    // 10. High-latitude Reykjavik summer solstice (prevSunset after civil midnight) includes all 5 obligatory prayers for today
    const reykjavikCoords = { lat: 64.1466, lng: -21.9426 };
    const reykjavikTz = "Atlantic/Reykjavik";
    state.coords = reykjavikCoords;
    state.location = { lat: reykjavikCoords.lat, lng: reykjavikCoords.lng, cityAr: "ريكيافيك", countryAr: "آيسلندا", tz: reykjavikTz, source: "manual" };
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      fajr: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      imsak: false,
      iftar: false,
      preAlertMinutes: 0,
      soundMode: "chime"
    });
    const reykjavikSolstice = new Date("2026-06-21T00:01:00Z");
    const reykjavikPrevDay = PrayerTiming.computePrayerTimes(reykjavikCoords, { year: 2026, month: 6, day: 20 }, state.calcSettings, { timeZone: reykjavikTz });
    assert(
      reykjavikPrevDay.pt.sunset > reykjavikSolstice,
      `Reykjavik solstice test requires prevSunset after 2026-06-21T00:01:00Z (got ${reykjavikPrevDay.pt.sunset.toISOString()})`
    );
    worshipCache.key = "";
    const solsticeStations = buildWorshipStations(reykjavikSolstice);
    const solsticePayload = swSyncFn(reykjavikSolstice, solsticeStations, true);
    const solsticeTags = (solsticePayload && Array.isArray(solsticePayload.stations))
      ? solsticePayload.stations.map(s => s.tag)
      : [];
    assert(
      new Set(solsticeTags).size === solsticeTags.length,
      "Reykjavik solstice SW payload must not contain duplicate station tags"
    );
    for (const expectedTag of [
      "2026-06-21-subh",
      "2026-06-21-dhuhr",
      "2026-06-21-asr",
      "2026-06-21-maghrib",
      "2026-06-21-isha"
    ]) {
      assert(
        solsticeTags.includes(expectedTag),
        `Reykjavik solstice SW payload must include today's obligatory prayer ${expectedTag}`
      );
    }

    // Foreground fallback scheduleNextStationAlert must schedule today's 2026-06-21 subh rather than jumping to 2026-06-22
    const scheduleFn = coreHooks.scheduleNextStationAlert;
    assert(typeof scheduleFn === "function", "coreHooks.scheduleNextStationAlert must be registered");
    const pastSolsticeStations = solsticeStations.filter(s => s && s.time && s.time <= reykjavikSolstice);
    const nextSolsticeAlert = scheduleFn(reykjavikSolstice, pastSolsticeStations);
    assert(
      Boolean(nextSolsticeAlert) &&
      nextSolsticeAlert.id === "subh" &&
      TzDate.getCivilDateKey(new Date(nextSolsticeAlert.time), reykjavikTz) === "2026-06-21",
      `Reykjavik solstice scheduleNextStationAlert must schedule 2026-06-21 subh (got ${JSON.stringify(nextSolsticeAlert ? { id: nextSolsticeAlert.id, day: TzDate.getCivilDateKey(new Date(nextSolsticeAlert.time), reykjavikTz) } : null)})`
    );
    scheduleFn(reykjavikSolstice, [], []);

    // 10b. Reykjavik solstice with midnight: true keeps tonight's 2026-06-20-midnight alert in foreground (warm & cold cache) and SW sync
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      enabled: true,
      fajr: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      imsak: false,
      iftar: false,
      midnight: true,
      preAlertMinutes: 0,
      soundMode: "chime"
    });
    const expectedSolsticeMidnightMs = reykjavikPrevDay.sunnah.middleOfTheNight.getTime();
    const expectedSolsticeNightStartMs = reykjavikPrevDay.sunnah.start.getTime();
    worshipCache.key = "";
    const solsticeMidnightStations = buildWorshipStations(reykjavikSolstice);
    const warmMidnightAlerts = alertSyncMod.buildAlertStations(reykjavikSolstice, solsticeMidnightStations);
    const warmMid = warmMidnightAlerts.find(s => s && s.id === "midnight");
    assert(
      Boolean(warmMid && warmMid.time && warmMid.time.getTime() === expectedSolsticeMidnightMs) &&
      Boolean(warmMid.nightStart && warmMid.nightStart.getTime() === expectedSolsticeNightStartMs),
      `Reykjavik solstice warm-cache foreground must include tonight's 2026-06-20 midnight (${reykjavikPrevDay.sunnah.middleOfTheNight.toISOString()}, got ${warmMid?.time?.toISOString()})`
    );
    worshipCache.key = "";
    const coldMidnightAlerts = alertSyncMod.buildAlertStations(reykjavikSolstice, solsticeMidnightStations);
    const coldMid = coldMidnightAlerts.find(s => s && s.id === "midnight");
    assert(
      Boolean(coldMid && coldMid.time && coldMid.time.getTime() === expectedSolsticeMidnightMs) &&
      Boolean(coldMid.nightStart && coldMid.nightStart.getTime() === expectedSolsticeNightStartMs),
      `Reykjavik solstice cold-cache foreground must include tonight's 2026-06-20 midnight (${reykjavikPrevDay.sunnah.middleOfTheNight.toISOString()}, got ${coldMid?.time?.toISOString()})`
    );
    const solsticeMidPayload = swSyncFn(reykjavikSolstice, solsticeMidnightStations, true);
    const solsticeMidTags = (solsticeMidPayload && Array.isArray(solsticeMidPayload.stations))
      ? solsticeMidPayload.stations.map(s => s.tag)
      : [];
    assert(
      new Set(solsticeMidTags).size === solsticeMidTags.length,
      "Reykjavik solstice midnight SW payload must not contain duplicate station tags"
    );
    const swMidItem = solsticeMidPayload?.stations?.find(s => s.tag === "2026-06-20-midnight");
    assert(
      Boolean(swMidItem && swMidItem.timeMs === expectedSolsticeMidnightMs),
      `Reykjavik solstice SW payload must include 2026-06-20-midnight at ${reykjavikPrevDay.sunnah.middleOfTheNight.toISOString()} (got ${JSON.stringify(swMidItem || null)})`
    );

    // 11. Null guards: buildAlertSpecialStations(null, null, null, false) and alert-sync with state.coords = null must not throw
    const nullSpecials = WorshipSchedule.buildAlertSpecialStations(null, null, null, false);
    assert(
      Boolean(nullSpecials && nullSpecials.midnight && nullSpecials.midnight.time === null && nullSpecials.midnight.nightStart === null && nullSpecials.shuruq && nullSpecials.shuruq.time === null),
      `buildAlertSpecialStations(null, null, null, false) must return safe null times (got ${JSON.stringify(nullSpecials)})`
    );
    state.coords = null;
    worshipCache.key = "";
    worshipCache.alertSpecials = null;
    assert(
      alertSyncMod.getAlertSpecialStations(reykjavikSolstice) === null,
      "getAlertSpecialStations must return null when state.coords is null"
    );
    const nullCoordEmptyAlerts = alertSyncMod.buildAlertStations(reykjavikSolstice, []);
    assert(
      Array.isArray(nullCoordEmptyAlerts) && nullCoordEmptyAlerts.length === 0,
      "buildAlertStations must return [] when state.coords is null and stations is empty"
    );
    const nullCoordWithStation = alertSyncMod.buildAlertStations(reykjavikSolstice, [
      { id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-06-21T13:29:00Z") }
    ]);
    assert(
      Array.isArray(nullCoordWithStation) && nullCoordWithStation.length === 1 && nullCoordWithStation[0].id === "dhuhr",
      "buildAlertStations must still collect non-empty stations when specials is null"
    );
    assert(
      alertSyncMod.scheduleNextStationAlert(reykjavikSolstice, []) === null,
      "scheduleNextStationAlert must return null without throwing when state.coords is null"
    );
    }
  );

  // 12. Settings inline alerts card, prayer calc summary sync, defaultsVersion=3 migration & ensureCitiesLoaded
  {
  // 1–2. Static checks on settings.html, settings.css, notif-ui.js, settings.js, location-hub.js, overlays.css, and state.js
  const settingsHtml = readText("settings.html");
  const locationHubJs = readText("assets/js/location-hub.js");
  runSourceChecks(assert, [
    {
      file: "settings.html",
      mustInclude: [
        "settingsAlertsCard", "settingsNotifStateBadge", "settingsNotifEnableBtn", "settingsNotifDisableBtn",
        "notifMenuWrap", "settingsNotifRecoverySteps", "alertToggleFajr", "alertToggleShuruq", "alertToggleDhuhr",
        "alertToggleAsr", "alertToggleMaghrib", "alertToggleIsha", "alertToggleImsak", "alertToggleMidnight",
        "alertToggleNightPrayer", "alertToggleHijriOccasions", "alertExtraStations", "alertPreOffsetSelect",
        "alertSoundSelect", "alertSoundPreviewBtn", "alertCacheStatus", "settingsCalcMethodRow",
        "settingsCalcMethodSummary", "settingsOpenCalcBtn"
      ].map(id => [`id="${id}"`, `settings.html must include #${id}`]),
      mustExclude: [
        ...["settingsNotifStatusText", "settingsNotifAudioNote", "settingsNotifDefaultLocWarn", "settingsNotifPickCityBtn", "alertPerPrayerSounds"]
          .map(id => [`id="${id}"`, `settings.html must NOT include removed #${id}`]),
        ["location-hub.js", "settings.html must keep location-hub.js lazy-loaded (not referenced in HTML)"]
      ]
    },
    {
      file: "assets/css/settings.css",
      mustInclude: [".notif-select-wrap", "padding-inline-end:36px", ".notif-toggle:has(input:disabled)", ".notif-toggle:has(input:checked:disabled) .sw"]
    },
    { file: "assets/js/notif-ui.js", mustMatch: [[/function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/, "notif-ui.js bindAlertToggleContainer must use closest?.('label') for M3 .sw markup"]] },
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
      file: "assets/js/state.js",
      mustInclude: ['id="notifPopover"', 'id="notifManageSettingsLink"', 'id="notifDisableBtn"'],
      mustExclude: ['id="notifDefaultLocWarn"', 'id="notifEnableBtn"', "notifPrayersDisclosure", "alertToggleFajr", "alertSoundSelect", "alertSoundPreviewBtn"]
    }
  ]);

  const alertsCardStart = settingsHtml.indexOf('id="settingsAlertsCard"');
  const alertsCardEnd = settingsHtml.indexOf("</section>", alertsCardStart);
  const alertsCardHtml = alertsCardStart >= 0 && alertsCardEnd > alertsCardStart ? settingsHtml.slice(alertsCardStart, alertsCardEnd) : "";
  const swMatches = alertsCardHtml.match(/class="sw"/g) || [];
  assert(swMatches.length === 12, `#settingsAlertsCard must render 12 M3 .sw switches (found ${swMatches.length})`);
  assert(
    alertsCardHtml.includes('class="notif-select-wrap"') &&
    (alertsCardHtml.match(/class="notif-select-wrap"/g) || []).length === 2 &&
    (alertsCardHtml.match(/href="[^"]*#ic-expand_more"/g) || []).length >= 2,
    "#settingsAlertsCard must wrap both selects in .notif-select-wrap with #ic-expand_more chevrons"
  );
  for (const lockedId of ["alertToggleFajr", "alertToggleDhuhr", "alertToggleMaghrib"]) {
    assert(
      new RegExp(`<input[^>]*id="${lockedId}"[^>]*checked[^>]*disabled|<input[^>]*id="${lockedId}"[^>]*disabled[^>]*checked`).test(alertsCardHtml),
      `settings.html must mark #${lockedId} as checked disabled`
    );
  }
  assert(
    /<input[^>]*id="alertToggleImsak"[^>]*>/.test(alertsCardHtml) &&
    !/<input[^>]*id="alertToggleImsak"[^>]*\bdisabled\b/.test(alertsCardHtml),
    "settings.html must keep #alertToggleImsak enabled (NOT disabled)"
  );

  // 1c. Regression guards: prayer calculation settings absent from location modal & responsive manual coordinates accordion
  const openLocationModalMatch = locationHubJs.match(/function openLocationModal\([\s\S]*?\nfunction openCalcSettingsModal\(/);
  assert(Boolean(openLocationModalMatch), "location-hub.js must define openLocationModal before openCalcSettingsModal");
  if (openLocationModalMatch) {
    const locModalBody = openLocationModalMatch[0];
    assert(
      !locModalBody.includes("إعدادات حساب أوقات الصلاة") && !locModalBody.includes("حساب الأوقات") &&
      !locModalBody.includes("hubTabCalc") && !locModalBody.includes("hub-tabs"),
      "openLocationModal in location-hub.js must NOT render prayer calculation settings or hub calc tabs"
    );
    assert(
      locModalBody.includes('id="locManualDetails"') && locModalBody.includes("إدخال الإحداثيات يدوياً") && locModalBody.includes("isLocManualDefaultOpen()"),
      "openLocationModal must render #locManualDetails ('إدخال الإحداثيات يدوياً') initialized via isLocManualDefaultOpen()"
    );
  }

  // 3. Runtime tests: live calc summary sync, inline alerts sync, and permission/location states
  await withMockEnv(
    {
      globalKeys: [
        "window", "document", "localStorage", "Notification",
        "navigator", "setTimeout", "clearTimeout"
      ],
      state: ["calcSettings", "alertPrefs", "location"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
      }
    },
    ({ setGlobal, deleteGlobal }) => {
      const setNavigator = value => setGlobal("navigator", value);
      const dom = createSettingsAlertMockDom();
    const ls = createMockStorage();
    setGlobal("document", dom.doc);
    setGlobal("localStorage", ls);
    let fakeTimerId = 1;
    setGlobal("setTimeout", () => fakeTimerId++);
    setGlobal("clearTimeout", () => {});

    // 3a. applyCalcSettingsUpdate live-updates #settingsCalcMethodSummary without reload
    state.calcSettings = { ...DEFAULT_CALC_SETTINGS, method: "Jafari" };
    syncSettingsCalcSummary();
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Jafari").labelAr,
      "Initial #settingsCalcMethodSummary must display Jafari label"
    );

    applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS, method: "Tehran" });
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Tehran").labelAr,
      "applyCalcSettingsUpdate('Tehran') must immediately update #settingsCalcMethodSummary"
    );

    applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS, method: "UmmAlQura" });
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("UmmAlQura").labelAr,
      "applyCalcSettingsUpdate('UmmAlQura') must immediately update #settingsCalcMethodSummary"
    );

    applyCalcSettingsUpdate({ ...DEFAULT_CALC_SETTINGS });
    assert(
      dom.byId.get("settingsCalcMethodSummary").textContent === getCalcMethodMeta("Jafari").labelAr,
      "Resetting via applyCalcSettingsUpdate must restore default method label"
    );

    // 3b. syncAlertPrefsUI updates toggles, pre-alert offset, and Adhan clip optgroup inside #settingsAlertsCard
    const defaultAlerts = normalizeAlertPrefs({});
    assert(
      defaultAlerts.defaultsVersion === 3 &&
      defaultAlerts.fajr === true && defaultAlerts.dhuhr === true && defaultAlerts.maghrib === true &&
      defaultAlerts.imsak === true &&
      defaultAlerts.shuruq === false && defaultAlerts.asr === false && defaultAlerts.isha === false &&
      defaultAlerts.midnight === false &&
      defaultAlerts.nightPrayer === false && defaultAlerts.extraStations === false,
      "Default alert prefs must have defaultsVersion=3, fajr/dhuhr/maghrib/imsak ON, and all other 6 optional alerts OFF"
    );

    // Locked obligatory prayers cannot be turned off via normalizeAlertPrefs or saveAlertPrefs
    const forcedNorm = normalizeAlertPrefs({ fajr: false, dhuhr: false, maghrib: false, imsak: false });
    assert(
      forcedNorm.fajr === true && forcedNorm.dhuhr === true && forcedNorm.maghrib === true && forcedNorm.imsak === false,
      "normalizeAlertPrefs must unconditionally force fajr/dhuhr/maghrib=true while allowing imsak=false"
    );
    const forcedSave = saveAlertPrefs({ fajr: false, dhuhr: false, maghrib: false, imsak: false });
    assert(
      forcedSave.defaultsVersion === 3 &&
      forcedSave.fajr === true && forcedSave.dhuhr === true && forcedSave.maghrib === true && forcedSave.imsak === false,
      "saveAlertPrefs must unconditionally force fajr/dhuhr/maghrib=true while persisting imsak=false at defaultsVersion=3"
    );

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
    assert(dom.byId.get("alertToggleFajr").checked === true && dom.byId.get("alertToggleFajr").disabled === true, "syncAlertPrefsUI must keep #alertToggleFajr checked and disabled");
    assert(dom.byId.get("alertToggleDhuhr").checked === true && dom.byId.get("alertToggleDhuhr").disabled === true, "syncAlertPrefsUI must keep #alertToggleDhuhr checked and disabled");
    assert(dom.byId.get("alertToggleMaghrib").checked === true && dom.byId.get("alertToggleMaghrib").disabled === true, "syncAlertPrefsUI must keep #alertToggleMaghrib checked and disabled");
    assert(dom.byId.get("alertToggleImsak").checked === true && dom.byId.get("alertToggleImsak").disabled === false, "syncAlertPrefsUI must keep #alertToggleImsak checked and enabled");
    assert(dom.byId.get("alertToggleShuruq").checked === false && dom.byId.get("alertToggleShuruq").disabled === false, "syncAlertPrefsUI must uncheck #alertToggleShuruq and keep it enabled");
    assert(dom.byId.get("alertExtraStations").checked === true, "syncAlertPrefsUI must check #alertExtraStations");
    assert(dom.byId.get("alertPreOffsetSelect").value === "10", "syncAlertPrefsUI must set #alertPreOffsetSelect to 10");
    assert(dom.byId.get("alertSoundSelect").value === "adhan_najaf", "syncAlertPrefsUI must set #alertSoundSelect to adhan_najaf");
    assert(
      dom.byId.get("alertSoundSelect").children.some(c => c.getAttribute("data-adhan-group") === "1"),
      "syncAlertPrefsUI must populate Adhan optgroup in #alertSoundSelect"
    );

    // bindAlertToggleContainer ignores onchange on locked obligatory keys and allows toggling imsak OFF/ON
    bindAlertToggleContainer(dom.byId.get("settingsAlertsCard"));
    const fajrInp = dom.byId.get("alertToggleFajr");
    fajrInp.checked = false;
    fajrInp.disabled = false;
    fajrInp.onchange();
    assert(
      fajrInp.checked === true && fajrInp.disabled === true && state.alertPrefs.fajr === true,
      "bindAlertToggleContainer must ignore onchange on locked #alertToggleFajr and restore checked/disabled"
    );
    const imsakInp = dom.byId.get("alertToggleImsak");
    imsakInp.checked = false;
    imsakInp.onchange();
    assert(
      state.alertPrefs.imsak === false && loadAlertPrefs().imsak === false,
      "bindAlertToggleContainer must allow toggling #alertToggleImsak OFF and persist across reload"
    );
    imsakInp.checked = true;
    imsakInp.onchange();
    assert(
      state.alertPrefs.imsak === true && loadAlertPrefs().imsak === true,
      "bindAlertToggleContainer must allow toggling #alertToggleImsak back ON and persist across reload"
    );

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
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-label") === null &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-label") === null,
      "Enabled state must remove/omit aria-label on #notifDisableBtn and #settingsNotifDisableBtn (WCAG 2.5.3 Label in Name)"
    );
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-pressed") === "false" &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "false",
      "Enabled state must set aria-pressed='false' on notification disable buttons"
    );

    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs(state.alertPrefs), enabled: false });
    syncNotifBtn();
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-label") === null &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-label") === null,
      "Disabled state must remove/omit aria-label on #notifDisableBtn and #settingsNotifDisableBtn (WCAG 2.5.3 Label in Name)"
    );
    assert(
      dom.byId.get("notifDisableBtn").getAttribute("aria-pressed") === "true" &&
      dom.byId.get("settingsNotifDisableBtn").getAttribute("aria-pressed") === "true",
      "Disabled state must set aria-pressed='true' on notification disable buttons"
    );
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

    runSourceChecks(assert, [
      {
        file: "sw.js",
        mustInclude: [["EXCUSED_MUTE_STATION_IDS.has(baseId)", "sw.js checkScheduledAlertsInSw must filter excusedMuted stations via EXCUSED_MUTE_STATION_IDS"]],
        mustMatch: [
          [/const\s+EXCUSED_MUTE_STATION_IDS\s*=\s*new\s+Set\([^)]*['"]imsak['"]/, "sw.js must define EXCUSED_MUTE_STATION_IDS including 'imsak'"],
          [/function\s+resolveAlertClickUrl[\s\S]*?OBLIGATORY_ADHAN_STATION_IDS\.has\(stationId\)[\s\S]*?:\s*['"]\/['"]/, "sw.js resolveAlertClickUrl must keep using OBLIGATORY_ADHAN_STATION_IDS and return canonical '/' for non-adhan stations like imsak"]
        ]
      },
      {
        file: "assets/js/alert-sync.js",
        mustInclude: [['"/?focus=daily-deeds"', "assets/js/alert-sync.js must route Hijri occasion alerts to '/?focus=daily-deeds'"]],
        mustExclude: [
          ['"/calendar"', "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"],
          ["'/calendar'", "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"]
        ]
      },
      {
        file: "assets/js/pages/times.js",
        mustInclude: [
          ['params.delete("focus")', "assets/js/pages/times.js must clean up ?focus=daily-deeds via params.delete"],
          ["replaceState", "assets/js/pages/times.js must use replaceState after ?focus=daily-deeds"],
          ["FOCUS_DAILY_DEEDS", "assets/js/pages/times.js must handle FOCUS_DAILY_DEEDS SW messages"]
        ],
        mustMatch: [[/(?:params\.get\("focus"\)|focusVal)\s*===\s*"daily-deeds"/, "assets/js/pages/times.js must handle ?focus=daily-deeds"]]
      }
    ]);

    const swSrc = readText("sw.js");
    const storage = createMockStorage();
    await withMockEnv(
      {
        globals: { localStorage: storage, setTimeout: () => 1, clearTimeout: () => {} },
        globalKeys: ["window", "Notification", "navigator"],
        state: ["coords", "location", "cityTimeZone", "calcSettings", "alertPrefs", "hijriOffset", "timerFilters", "excusedPauseActive", "worshipHistory", "stations", "showShuruq", "showAsrFadila", "showIshaOpt", "firedToday"],
        cleanup() { worshipCache.key = ""; }
      },
      async ({ setGlobal }) => {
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
        const baghdadCoords = { lat: 33.3152, lng: 44.3661 };
        state.coords = baghdadCoords;
        state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
        state.cityTimeZone = "Asia/Baghdad";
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
        worshipCache.key = "";
        const dayCore = buildWorshipStations(daytimeNow).filter(s => s?.isCore);
        const dayAlerts = buildAlertStations(daytimeNow, dayCore);
        const dayAlertIds = dayAlerts.map(s => s.id);
        assert(!dayAlertIds.includes("subh") && !dayAlertIds.includes("dhuhr") && !dayAlertIds.includes("asr") && !dayAlertIds.includes("imsak"), `Daytime excused mode must mute daytime obligatory stations & imsak (got ${JSON.stringify(dayAlertIds)})`);
        assert(dayAlertIds.includes("maghrib") && dayAlertIds.includes("maghrib-pre-10") && dayAlertIds.includes("isha") && dayAlertIds.includes("isha-pre-10"), "Daytime single-day excused mode must retain tonight's Maghrib/Isha and pre-alerts");

        const dayPayload = buildSwSchedulePayload(daytimeNow, dayCore, dayAlerts);
        const tomorrowOblig = dayPayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id));
        assert(dayPayload.excusedPauseActive === false && tomorrowOblig.length === 5, `SW payload must expose excusedPauseActive=false and 5 tomorrow obligatory alerts (got ${tomorrowOblig.length})`);
        for (const st of tomorrowOblig) {
          const res = await runSwCheck(dayPayload, st.timeMs + 1000);
          assert(res.firedCount >= 1 && res.shown.some(n => n.tag === st.tag), `SW checkScheduledAlertsInSw must fire tomorrow's ${st.id}`);
        }
        const legacyPayload = { ...dayPayload, excusedMuted: true };
        delete legacyPayload.excusedPauseActive;
        assert((await runSwCheck(legacyPayload, tomorrowOblig[0].timeMs + 1000)).firedCount === 0, "SW must mute legacy payload with excusedMuted:true and no excusedPauseActive");

        const postSunsetNow = new Date("2026-12-17T16:00:00Z");
        const eveningIslamicKey = coreHooks.getIslamicDayKey(postSunsetNow);
        state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, { now: postSunsetNow });
        worshipCache.key = "";
        const eveCore = buildWorshipStations(postSunsetNow).filter(s => s?.isCore);
        const evePayload = buildSwSchedulePayload(postSunsetNow, eveCore);
        assert(evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["imsak", "subh", "dhuhr", "asr"].includes(s.id)).length === 0, "Post-sunset excused day must omit tomorrow pre-sunset obligatory alerts");
        assert(evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["maghrib", "isha"].includes(s.id)).length === 2, "Post-sunset excused day must keep tomorrow evening maghrib & isha");

        // J3 & J3b: preSig invalidation on excusedPauseActive, alertPrefs, calcSettings, coords, showAsrFadila
        const postedMsgs = [];
        installMockNotification({ permission: "granted" });
        const fakeTarget = { postMessage(msg) { postedMsgs.push(msg); } };
        setGlobal("navigator", { serviceWorker: { controller: fakeTarget, ready: Promise.resolve({ active: fakeTarget }) } });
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
          state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
          state.cityTimeZone = "Asia/Baghdad";
          state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS, adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}) } };
          state.hijriOffset = 0; state.showShuruq = false; state.showAsrFadila = true; state.showIshaOpt = true;
          state.alertPrefs = { enabled: true, preAlertMinutes: 10, fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: true, midnight: false, nightPrayer: false, extraStations: false, hijriOccasions: false };
          state.worshipHistory = { [winKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
          setExcusedPauseActive(false, refNow);
          worshipCache.key = "";
          const winCore = buildWorshipStations(refNow).filter(s => s?.isCore);
          const basePayload = syncScheduleToServiceWorker(refNow, winCore, true);
          await Promise.resolve();
          assert(basePayload && basePayload.stations.length > 0, `J3b (${label}): baseline forced sync must produce upcoming stations`);

          let postsBefore = postedMsgs.length;
          state.alertPrefs = { ...state.alertPrefs, enabled: false };
          const disabledPayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          assert(postedMsgs.length === postsBefore + 1 && disabledPayload.stations.length === 0, `J3b (${label}): preSig must invalidate on alertPrefs.enabled=false`);

          postsBefore = postedMsgs.length;
          state.alertPrefs = { ...state.alertPrefs, enabled: true };
          const reenabledPayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          assert(postedMsgs.length === postsBefore + 1 && reenabledPayload.stations.length > 0, `J3b (${label}): preSig must invalidate on alertPrefs.enabled=true`);

          postsBefore = postedMsgs.length;
          state.alertPrefs = { ...state.alertPrefs, isha: false };
          const noIshaPayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          assert(postedMsgs.length === postsBefore + 1 && !noIshaPayload.stations.some(s => s.id === "isha"), `J3b (${label}): preSig must invalidate on alertPrefs.isha=false`);

          postsBefore = postedMsgs.length;
          state.alertPrefs = { ...state.alertPrefs, isha: true };
          const withIshaPayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          assert(postedMsgs.length === postsBefore + 1 && withIshaPayload.stations.some(s => s.id === "isha"), `J3b (${label}): preSig must invalidate on alertPrefs.isha=true`);

          const prevSubh = withIshaPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "subh");
          postsBefore = postedMsgs.length; worshipCache.key = "";
          state.calcSettings = { ...state.calcSettings, adjustments: { ...(state.calcSettings.adjustments || {}), fajr: 7 } };
          const adjFajrPayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          const nextSubh = adjFajrPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "subh");
          assert(postedMsgs.length === postsBefore + 1 && prevSubh && nextSubh && nextSubh.timeMs === prevSubh.timeMs + 7 * 60 * 1000, `J3b (${label}): preSig must invalidate on calcSettings.adjustments.fajr`);

          postsBefore = postedMsgs.length; worshipCache.key = "";
          state.coords = { lat: 31.9996, lng: 44.3148 };
          state.location = { lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
          const najafPayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          const najafSubh = najafPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "subh");
          assert(postedMsgs.length === postsBefore + 1 && najafSubh && najafSubh.timeMs !== nextSubh.timeMs, `J3b (${label}): preSig must invalidate on same-timezone coord change`);

          const prevAsr = najafPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "asr");
          postsBefore = postedMsgs.length; worshipCache.key = "";
          state.showAsrFadila = false;
          const asrTogglePayload = syncScheduleToServiceWorker(refNow, winCore, false);
          await Promise.resolve();
          const nextAsr = asrTogglePayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "asr");
          assert(postedMsgs.length === postsBefore + 1 && prevAsr && nextAsr && nextAsr.timeMs !== prevAsr.timeMs, `J3b (${label}): preSig must invalidate on showAsrFadila toggle`);
        }

        // J4: scheduleNextStationAlert next-day fallback parity
        state.coords = baghdadCoords;
        state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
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
        assert(
          Boolean(preFajrNext) && Boolean(earliestSwFuture) &&
          preFajrNext.id === "maghrib" &&
          earliestSwFuture.id === "maghrib" &&
          preFajrNext.time === earliestSwFuture.timeMs,
          `Pre-Fajr excused-day + midnight must schedule maghrib matching SW payload (fg=${JSON.stringify(preFajrNext)}, sw=${JSON.stringify(earliestSwFuture)})`
        );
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
        state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
        state.cityTimeZone = "Asia/Baghdad";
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
          state.worshipHistory = {}; worshipCache.key = "";
          const normCore = buildWorshipStations(daytimeNow).filter(s => s?.isCore);
          runForegroundAlertCycle(daytimeNow, normCore, { syncSw: false });
          storageGetCount = 0; civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) runForegroundAlertCycle(new Date(daytimeNow.getTime() + sec * 1000), normCore, { syncSw: false });
          assert(storageGetCount === 0 && civilDayBuildCount === 0, `Normal 1 Hz ticks must perform 0 storage reads & 0 civil-day builds (reads=${storageGetCount}, builds=${civilDayBuildCount})`);

          setExcusedPauseActive(false, postSunsetNow);
          state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
          worshipCache.key = "";
          const excCore = buildWorshipStations(postSunsetNow).filter(s => s?.isCore);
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

          setExcusedPauseActive(true, daytimeNow); worshipCache.key = "";
          const pauseCore = buildWorshipStations(daytimeNow).filter(s => s?.isCore);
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
            worshipCache.key = "";
            const boundaryCore = buildWorshipStations(tBefore).filter(s => s?.isCore);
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
              setInnerGlobal("navigator", { serviceWorker: { controller: swTarget, ready: Promise.resolve({ active: swTarget }) } });
              state.coords = baghdadCoords;
              state.cityTimeZone = "Asia/Baghdad";
              state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
              setExcusedPauseActive(false, dhuhrPlus2m);
              state.firedToday = {};
              storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [dhuhrIslamicKey]: { excused: true, stations: {}, dhikrTotal: 0, tasbihSessions: 0 } }));
              loadWorshipHistory(dhuhrPlus2m);
              worshipCache.key = "";
              const dhuhrCore = buildWorshipStations(dhuhrPlus2m).filter(s => s?.isCore);
              syncScheduleToServiceWorker(dhuhrPlus2m, dhuhrCore, true);
              await Promise.resolve();
              const excusedStations = runForegroundAlertCycle(dhuhrPlus2m, dhuhrCore, { syncSw: true });
              await Promise.resolve();
              assert(!excusedStations.some(s => s.id === "dhuhr"), "Excused day must mute Dhuhr in initial foregroundCycleGuard seed");

              const histRefBeforeSameTab = state.worshipHistory;
              const notifsBeforeSameTab = firedNotifs.length;
              const swBeforeSameTab = swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length;
              setWorshipDayExcused(dhuhrIslamicKey, false, dhuhrPlus2m);
              assert(state.worshipHistory === histRefBeforeSameTab, "setWorshipDayExcused must mutate state.worshipHistory in place");
              const afterSameTab = runForegroundAlertCycle(new Date(dhuhrPlus2m.getTime() + 1000), dhuhrCore, { syncSw: true });
              await Promise.resolve();
              assert(afterSameTab.some(s => s.id === "dhuhr"), "Same-tab in-place un-excuse must invalidate foregroundCycleGuard and restore Dhuhr");
              assert(firedNotifs.length > notifsBeforeSameTab, `Same-tab in-place un-excuse must fire Dhuhr notification (fired=${firedNotifs.length})`);
              assert(swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length > swBeforeSameTab, "Same-tab in-place un-excuse must sync SW");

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
              const histRefBeforeCrossTab = state.worshipHistory;
              const notifsBeforeCrossTab = firedNotifs.length;
              const swBeforeCrossTab = swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length;
              storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ [dhuhrIslamicKey]: { excused: false, stations: {}, dhikrTotal: 0, tasbihSessions: 0 } }));
              crossTabMod.reconcileStorageChangesOnVisible({ immediate: true });
              assert(state.worshipHistory === histRefBeforeCrossTab, "Cross-tab rehydrateWorshipHistoryInPlace must mutate state.worshipHistory in place");
              const afterCrossTab = runForegroundAlertCycle(new Date(dhuhrPlus3m.getTime() + 1000), dhuhrCore, { syncSw: true });
              await Promise.resolve();
              assert(afterCrossTab.some(s => s.id === "dhuhr"), "Cross-tab in-place un-excuse must invalidate foregroundCycleGuard and restore Dhuhr");
              assert(firedNotifs.length > notifsBeforeCrossTab, `Cross-tab in-place un-excuse must fire Dhuhr notification (fired=${firedNotifs.length})`);
              assert(swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length > swBeforeCrossTab, "Cross-tab in-place un-excuse must sync SW");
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

  }

  return {
    name: "alerts-schedule",
    ok: errors.length === 0,
    errors,
    summary: "NY DST post-midnight catch-up grace, 23:56 cross-midnight dedup, post-sunset SW tag parity, and 3-day SW prune window verified"
  };
}



export async function validateAlerts() {
  const [audioRes, schedRes] = [await validateAlertsAudio(), await validateAlertsSchedule()];
  const errors = [...audioRes.errors, ...schedRes.errors];
  return {
    name: "alerts",
    ok: errors.length === 0,
    errors,
    summary: `${audioRes.summary} | ${schedRes.summary}`
  };
}

await runCli(import.meta.url, validateAlerts, { exitOnPass: true });
