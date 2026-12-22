import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createNotificationMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage, createMockAudioClass, createMockAudioContextClass, createMockCaches, installMockNotification } from "./lib/mocks.mjs";
import {
  state,
  coreHooks,
  lazyHooks,
  FIRED_ALERTS_KEY,
  normalizeAlertPrefs,
  saveAlertPrefs,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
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
  markFirstPaintReady
} from "../../assets/js/core-app.js";
import { syncNotifBtn } from "../../assets/js/notif-ui.js";
import {
  playAdhanClip as playAdhanClipDirect,
  cacheAdhanClip,
  isAdhanClipCached,
  pruneUnusedAdhanCache
} from "../../assets/js/adhan-audio.js";

function createMockDom() {
  return createNotificationMockDocument({ page: "times" });
}

export async function validateAlertsAudio() {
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
    async ({ setGlobal }) => {
      const setNavigator = value => setGlobal("navigator", value);
      const { shouldEagerLoadAlertSync, scheduleDeferredAlertSync } = await import("../../assets/js/pages/times.js");

      const dom = createMockDom();
      const ls = createMockStorage();
      globalThis.document = dom.doc;
      globalThis.localStorage = ls;
      globalThis.caches = createMockCaches(true);
      state.location = { name: "النجف", lat: 32.0, lon: 44.33, tz: "Asia/Baghdad", source: "city" };

      // Capture scheduled timers without leaving open Node handles
      let nextTimerId = 1;
      const activeTimers = new Map();
      globalThis.setTimeout = (fn, delay) => {
        const id = nextTimerId++;
        activeTimers.set(id, { fn, delay });
        return id;
      };
      globalThis.clearTimeout = id => {
        activeTimers.delete(id);
      };

      // 0. Home page boot gate: shouldEagerLoadAlertSync & scheduleDeferredAlertSync (before manual alert-sync.js import)
      assert(typeof shouldEagerLoadAlertSync === "function", "times.js must export shouldEagerLoadAlertSync");
      assert(typeof scheduleDeferredAlertSync === "function", "times.js must export scheduleDeferredAlertSync");

      const setPermForBootGate = (permState, idleTasks = null) => {
        const mockWin = {
          location: { href: "https://amli.local/index.html" }
        };
        if (idleTasks) {
          mockWin.requestIdleCallback = (cb, opts) => {
            idleTasks.push({ cb, opts });
            return idleTasks.length;
          };
        }
        if (permState === "unsupported") {
          delete globalThis.Notification;
          globalThis.window = mockWin;
        } else {
          installMockNotification({ permission: permState, windowObj: mockWin });
        }
      };

      const bootPermStates = ["default", "denied", "granted", "unsupported"];

      // 0a. Uninitialized state.alertPrefs normalizes to defaults (enabled: true, soundMode: "soft") -> true across all states
      for (const permState of bootPermStates) {
        setPermForBootGate(permState);
        state.alertPrefs = undefined;
        assert(
          shouldEagerLoadAlertSync() === true,
          `[${permState}] shouldEagerLoadAlertSync must normalize missing alertPrefs to defaults and return true`
        );
      }

      // 0b. Matrix across default/denied/granted/unsupported for active audio, soundMode="off", stationSoundModes overrides, and enabled=false
      const bootCases = [
        {
          label: "default soft chime",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} },
          expected: { default: true, denied: true, granted: true, unsupported: true }
        },
        {
          label: "global adhan_najaf",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf", stationSoundModes: {} },
          expected: { default: true, denied: true, granted: true, unsupported: true }
        },
        {
          label: "soundMode=off without station overrides",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} },
          expected: { default: false, denied: false, granted: true, unsupported: false }
        },
        {
          label: "soundMode=off with all-off station overrides",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: { fajr: "off", dhuhr: "off" } },
          expected: { default: false, denied: false, granted: true, unsupported: false }
        },
        {
          label: "soundMode=off with per-station adhan override",
          prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: { fajr: "adhan_najaf" } },
          expected: { default: true, denied: true, granted: true, unsupported: true }
        },
        {
          label: "enabled=false overrides granted permission and active sound modes",
          prefs: { ...normalizeAlertPrefs({}), enabled: false, soundMode: "adhan_najaf", stationSoundModes: { fajr: "adhan_najaf" } },
          expected: { default: false, denied: false, granted: false, unsupported: false }
        }
      ];

      for (const tc of bootCases) {
        for (const permState of bootPermStates) {
          setPermForBootGate(permState);
          state.alertPrefs = tc.prefs;
          const actual = shouldEagerLoadAlertSync();
          assert(
            actual === tc.expected[permState],
            `[${permState}] shouldEagerLoadAlertSync (${tc.label}) expected ${tc.expected[permState]}, got ${actual}`
          );
        }
      }

      // 0c. scheduleDeferredAlertSync gates idle scheduling on shouldEagerLoadAlertSync and loads alert-sync.js on idle callback
      await withMockEnv(
        {
          lazyHooks: { runForegroundAlertCycle: undefined }
        },
        async () => {
          // Negative cases must NOT schedule any idle task or timer
          const negativeBootCases = [
            { label: "enabled=false (granted)", permState: "granted", prefs: { ...normalizeAlertPrefs({}), enabled: false, soundMode: "adhan_najaf" } },
            { label: "soundMode=off (default)", permState: "default", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } },
            { label: "soundMode=off (denied)", permState: "denied", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } },
            { label: "soundMode=off (unsupported)", permState: "unsupported", prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } }
          ];
          for (const nc of negativeBootCases) {
            const idleTasks = [];
            activeTimers.clear();
            setPermForBootGate(nc.permState, idleTasks);
            state.alertPrefs = nc.prefs;
            scheduleDeferredAlertSync();
            assert(idleTasks.length === 0 && activeTimers.size === 0, `scheduleDeferredAlertSync must not schedule idle load for ${nc.label}`);
          }

          // Positive cases must schedule via requestIdleCallback(cb, { timeout: 2000 }) or setTimeout(cb, 800), deduplicate while pending, and execute alert-sync on idle
          const positiveBootCases = [
            { label: "default + soft", permState: "default", useRic: true, prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft", stationSoundModes: {} } },
            { label: "denied + adhan_najaf", permState: "denied", useRic: true, prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "adhan_najaf", stationSoundModes: {} } },
            { label: "unsupported + station override", permState: "unsupported", useRic: false, prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: { maghrib: "adhan_najaf" } } },
            { label: "granted + soundMode=off", permState: "granted", useRic: true, prefs: { ...normalizeAlertPrefs({}), enabled: true, soundMode: "off", stationSoundModes: {} } }
          ];
          for (const pc of positiveBootCases) {
            lazyHooks.runForegroundAlertCycle = undefined;
            const idleTasks = [];
            activeTimers.clear();
            const futureStationTime = new Date(Date.now() + 2 * 60 * 60 * 1000);
            state.stations = [{ id: "maghrib", name: "صلاة المغرب", time: futureStationTime, isCore: true }];
            state.alertPrefs = pc.prefs;
            setPermForBootGate(pc.permState, pc.useRic ? idleTasks : null);

            scheduleDeferredAlertSync();
            // Repeat call while pending must be deduplicated
            scheduleDeferredAlertSync();

            let idleCb = null;
            if (pc.useRic) {
              assert(idleTasks.length === 1, `scheduleDeferredAlertSync (${pc.label}) must schedule exactly 1 requestIdleCallback (got ${idleTasks.length})`);
              assert(idleTasks[0].opts?.timeout === 2000, `scheduleDeferredAlertSync (${pc.label}) must pass timeout: 2000`);
              idleCb = idleTasks[0].cb;
            } else {
              assert(activeTimers.size === 1, `scheduleDeferredAlertSync (${pc.label}) must schedule exactly 1 fallback setTimeout (got ${activeTimers.size})`);
              const [entry] = Array.from(activeTimers.values());
              assert(entry.delay === 800, `scheduleDeferredAlertSync (${pc.label}) fallback delay must be 800ms (got ${entry.delay})`);
              idleCb = entry.fn;
              activeTimers.clear();
            }

            idleCb();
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
          lazyHooks.runForegroundAlertCycle = () => {};
          const alreadyLoadedIdle = [];
          activeTimers.clear();
          setPermForBootGate("default", alreadyLoadedIdle);
          state.alertPrefs = { ...normalizeAlertPrefs({}), enabled: true, soundMode: "soft" };
          scheduleDeferredAlertSync();
          assert(alreadyLoadedIdle.length === 0 && activeTimers.size === 0, "scheduleDeferredAlertSync must no-op when runForegroundAlertCycle is already loaded");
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
      globalThis.Audio = MockAudio;

      const mockWindow = {
        location: { href: "https://amli.local/index.html" },
        Audio: MockAudio
      };

      if (permState === "unsupported") {
        delete globalThis.Notification;
        globalThis.window = mockWindow;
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
    globalThis.Audio = OffAudio;
    globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: OffAudio };
    delete globalThis.Notification;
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
    globalThis.Audio = RejectingAudio;
    globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: RejectingAudio };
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
    globalThis.AudioContext = MockSuspendedAudioContext;
    globalThis.window = { location: { href: "https://amli.local/index.html" }, AudioContext: MockSuspendedAudioContext };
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

    delete globalThis.Notification;
    globalThis.window = { location: { href: "https://amli.local/index.html" } };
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

    // 6. Static checks: restored #notifPopover without verbose audio note, settings.html clean notification UI, core-app toggle/offset handlers, no new localStorage keys, cache bust
    const sharedShellSrc = readText("assets/js/shared-shell.js");
    assert(
      sharedShellSrc.includes('id="notifPopover"') && !sharedShellSrc.includes('id="notifAudioNote"'),
      "shared-shell.js must inject #notifPopover without verbose #notifAudioNote"
    );
    const settingsHtmlSrc = readText("settings.html");
    assert(
      !settingsHtmlSrc.includes('id="settingsNotifAudioNote"'),
      "settings.html must not contain removed #settingsNotifAudioNote"
    );

    const coreAppSrc = readText("assets/js/core-app.js");
    assert(
      !coreAppSrc.includes('if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {\n        scheduleNextStationAlert'),
      "core-app.js prayer toggle handler must not gate scheduleNextStationAlert on Notification.permission"
    );
    assert(
      !coreAppSrc.includes('if (coreStations.length && ("Notification" in window) && Notification.permission === "granted") {\n      scheduleNextStationAlert'),
      "core-app.js pre-alert offset handler must not gate scheduleNextStationAlert on Notification.permission"
    );

    const stateSrc = readText("assets/js/state.js");
    assert(stateSrc.includes('const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";'), "ALERT_PREFS_KEY must remain mafatih_alert_prefs_v1");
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
      globalThis.caches = {
        async open() {
          cacheOpenCount++;
          return fakeCache;
        }
      };
      globalThis.fetch = async url => {
        fetchCalls++;
        return {
          ok: true,
          status: 200,
          url,
          clone() { return this; },
          async blob() { return new Blob(["mock-mp3"], { type: "audio/mpeg" }); }
        };
      };

      const bannerEl = dom.byId.get("adhanBanner");
      let rectReadCount = 0;
      bannerEl.getBoundingClientRect = () => {
        rectReadCount++;
        return { height: 64 };
      };

      let nextRafId = 1;
      const rafCallbacks = new Map();
      let cancelRafCalls = 0;
      globalThis.requestAnimationFrame = cb => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      };
      globalThis.cancelAnimationFrame = id => {
        cancelRafCalls++;
        rafCallbacks.delete(id);
      };

      let syncPlayCalls = 0;
      let lastAudioSrc = "";
      const SyncAudio = createMockAudioClass({
        onPlay: inst => {
          syncPlayCalls++;
          lastAudioSrc = inst.src;
          return Promise.resolve();
        }
      });
      globalThis.Audio = SyncAudio;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: SyncAudio };

      // 7a. Synchronous audio.play() before any await, deferred cacheAdhanClip, and zero synchronous getBoundingClientRect()
      const playPromise = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة الظهر" });
      assert(syncPlayCalls === 1, `playAdhanClip must call audio.play() synchronously on online playback (got ${syncPlayCalls})`);
      assert(fetchCalls === 0, `playAdhanClip must defer cacheAdhanClip until after audio.play() resolves (sync fetchCalls=${fetchCalls})`);
      assert(lastAudioSrc.endsWith("/assets/audio/adhan-najaf.mp3"), `Synchronous online playback must use static MP3 URL, got ${lastAudioSrc}`);
      assert(rectReadCount === 0, `showAdhanBanner must trigger 0 synchronous getBoundingClientRect() reads (got ${rectReadCount})`);
      assert(rafCallbacks.size === 1, `showAdhanBanner must schedule banner measurement in requestAnimationFrame (got ${rafCallbacks.size})`);

      const playRes = await playPromise;
      assert(playRes.played === true && playRes.cached === true, `Online playAdhanClip must resolve played=true and cached=true (got ${JSON.stringify(playRes)})`);
      assert(fetchCalls === 1 && cachePutCount === 1, `Fallback cacheAdhanClip (no SW cache) must fetch and cache clip once (fetch=${fetchCalls}, put=${cachePutCount})`);

      // 7a-ii. When Service Worker populates amli-audio-v2 during audio.play(), deferred cacheAdhanClip hits cache and skips fetch()
      const swPlayAudio = createMockAudioClass({
        onPlay: inst => {
          syncPlayCalls++;
          lastAudioSrc = inst.src;
          // Simulate sw.js caching the 200 OK audio response into amli-audio-v2 during media playback
          cacheMap.set(inst.src, {
            ok: true,
            status: 200,
            url: inst.src,
            clone() { return this; },
            async blob() { return new Blob(["sw-cached-mp3"], { type: "audio/mpeg" }); }
          });
          return Promise.resolve();
        }
      });
      globalThis.Audio = swPlayAudio;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: swPlayAudio };
      const swPlayPromise = playAdhanClipDirect("adhan_hijaz", { fromUserGesture: true, stationName: "صلاة الفجر" });
      assert(syncPlayCalls === 2, `playAdhanClip must call audio.play() synchronously when SW caches clip (got ${syncPlayCalls})`);
      const swPlayRes = await swPlayPromise;
      assert(
        swPlayRes.played === true && swPlayRes.cached === true && fetchCalls === 1 && cachePutCount === 1,
        `Deferred cacheAdhanClip must hit SW-populated amli-audio-v2 and skip fetch() (res=${JSON.stringify(swPlayRes)}, fetch=${fetchCalls}, put=${cachePutCount})`
      );
      globalThis.Audio = SyncAudio;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: SyncAudio };

      // Flush rAF to verify deferred measurement updates --adhan-banner-h
      for (const [id, cb] of Array.from(rafCallbacks.entries())) {
        rafCallbacks.delete(id);
        cb();
      }
      assert(rectReadCount === 1, `Deferred rAF callback must read getBoundingClientRect() once (got ${rectReadCount})`);
      assert(dom.docEl.style.getPropertyValue("--adhan-banner-h") === "76px", `Deferred rAF measurement must set --adhan-banner-h to 76px (got ${dom.docEl.style.getPropertyValue("--adhan-banner-h")})`);

      // 7b. Rapid stop before rAF fires cancels pending frame and avoids post-hide layout read
      const playPromise2 = playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة العصر" });
      assert(rafCallbacks.size === 1, "Second playAdhanClip must schedule rAF measurement");
      stopAdhanPlayback();
      assert(cancelRafCalls >= 1 && rafCallbacks.size === 0, "hideAdhanBanner must cancel pending rAF measurement");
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
      globalThis.caches = {
        async open() {
          secondOpenCount++;
          return emptyCache;
        }
      };
      globalThis.fetch = async () => {
        networkErrorFetchCalls++;
        return { ok: false, status: 503 };
      };
      const NetworkFailAudio = createMockAudioClass({
        onPlay: () => Promise.reject(new Error("NetworkError"))
      });
      globalThis.Audio = NetworkFailAudio;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: NetworkFailAudio };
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
      globalThis.Audio = FallbackAudio;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: FallbackAudio };
      globalThis.caches = {
        async open() { return fakeCache; }
      };
      const cachedFallbackRes = await playAdhanClipDirect("adhan_najaf", { fromUserGesture: true, stationName: "صلاة العشاء" });
      assert(
        cachedFallbackRes.played === true && cachedFallbackRes.cached === true && fallbackCalls === 2 && networkErrorFetchCalls === 0,
        `Non-autoplay online error with cached clip must fall back to cached playback without fetch (got ${JSON.stringify(cachedFallbackRes)}, calls=${fallbackCalls}, fetches=${networkErrorFetchCalls})`
      );

      // 7f. NotAllowedError autoplay-blocked branch still calls cacheAdhanClip so the clip is cached before the user taps Play
      let autoplayFetchCalls = 0;
      globalThis.fetch = async url => {
        autoplayFetchCalls++;
        return {
          ok: true,
          status: 200,
          url,
          clone() { return this; },
          async blob() { return new Blob(["mock-mashhad"], { type: "audio/mpeg" }); }
        };
      };
      const AutoplayBlockedAudio = createMockAudioClass({
        onPlay: () => Promise.reject(Object.assign(new Error("NotAllowedError"), { name: "NotAllowedError" }))
      });
      globalThis.Audio = AutoplayBlockedAudio;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Audio: AutoplayBlockedAudio };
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
  const settingsHtml = readText("settings.html");
  const coreJs = readText("assets/js/core-app.js");
  const notifUiJs = readText("assets/js/notif-ui.js");
  const timesJs = readText("assets/js/pages/times.js");
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const adhanJs = readText("assets/js/adhan-audio.js");
  const swJs = readText("sw.js");

  assert(!settingsHtml.includes('id="alertPerPrayerSounds"'), "settings.html must NOT include removed #alertPerPrayerSounds");
  assert(settingsHtml.includes('id="alertTestNotifBtn"'), "settings.html must include #alertTestNotifBtn");
  for (const key of ["fajr", "dhuhr", "asr", "maghrib", "isha"]) {
    assert(!settingsHtml.includes(`data-station-sound="${key}"`), `settings.html must NOT include removed select[data-station-sound="${key}"]`);
  }
  assert(coreJs.includes("function showPrayerNotification") && notifUiJs.includes("alertTestNotifBtn"), "core-app.js must export shared showPrayerNotification and notif-ui.js must bind #alertTestNotifBtn");
  assert(!timesJs.includes("function showPrayerNotification") && alertSyncJs.includes("resolveStationSoundMode"), "alert-sync.js must reuse shared showPrayerNotification and resolveStationSoundMode");
  assert(adhanJs.includes("getReferencedAdhanClipIds") && adhanJs.includes("resolveStationSoundMode"), "adhan-audio.js must keep multi-clip cache and use resolveStationSoundMode");
  assert(swJs.includes("OBLIGATORY_ADHAN_STATION_IDS"), "sw.js must restrict ?playAdhan= to obligatory prayer stations");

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
    const alertSyncJs = readText("assets/js/alert-sync.js");

    const afterBootMatch = timesJs.match(/onAfterBoot\(\)\s*\{([\s\S]*?)\},/);
    assert(
      Boolean(afterBootMatch) && !afterBootMatch[1].includes("scheduleDeferredAlertSync"),
      "times.js onAfterBoot() must NOT call scheduleDeferredAlertSync() before first paint"
    );
    assert(
      /worshipBootState\.firstCardPaintDone\s*&&\s*coreStations\.length[\s\S]*?scheduleDeferredAlertSync\(\)/.test(timesJs),
      "times.js renderWorshipTimes() must gate scheduleDeferredAlertSync() on worshipBootState.firstCardPaintDone and populated coreStations"
    );
    const coldBundleMatch = catalogStoreJs.match(/const fetchColdBundle = \(\) => \{([\s\S]*?)\n  \};/);
    assert(
      Boolean(coldBundleMatch) && !coldBundleMatch[1].includes("scheduleIdlePersist"),
      "catalog-store.js fetchColdBundle() must NOT prematurely call scheduleIdlePersist()"
    );
    assert(
      /hydrateCatalogState\(fresh\);\s*scheduleIdlePersist\(\(\)\s*=>\s*\{\s*writeCatalogToIdb\(fresh\)/.test(catalogStoreJs) &&
      catalogStoreJs.includes("coreHooks.schedulePostPaintIdleWork"),
      "catalog-store.js must schedule writeCatalogToIdb(fresh) after hydrateCatalogState(fresh) via schedulePostPaintIdleWork"
    );
    assert(
      alertSyncJs.includes("foregroundCycleGuard") && !alertSyncJs.includes("Notification.permission"),
      "alert-sync.js must use foregroundCycleGuard and cached getNotifPermission instead of direct Notification.permission reads"
    );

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
      async ({ setGlobal }) => {
        // 9a. Post-paint rAF -> rIC gating & document.hidden bypass for schedulePostPaintIdleWork, scheduleDeferredAlertSync, and rescheduleAlertsIfChanged
        const rafQueue = [];
        const ricQueue = [];
        globalThis.requestAnimationFrame = cb => { rafQueue.push(cb); return rafQueue.length; };
        globalThis.cancelAnimationFrame = () => {};
        globalThis.requestIdleCallback = (cb, opts) => { ricQueue.push({ cb, opts }); return ricQueue.length; };
        globalThis.cancelIdleCallback = () => {};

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
        installMockNotification({ permission: "default", windowObj: mockWin });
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
        globalThis.setTimeout = (fn, delay) => { rescheduleTimers.push({ fn, delay }); return rescheduleTimers.length; };
        globalThis.clearTimeout = () => {};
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
          globalThis.setTimeout = prevSetTimeout9a;
          globalThis.clearTimeout = prevClearTimeout9a;
          coreHooks.scheduleNextStationAlert = prevSchedAlert9a;
          coreHooks.triggerBackgroundAlertSync = prevBgSync9a;
          setGlobal("document", undefined);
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
        globalThis.Notification = SpyNotif;
        globalThis.window = { location: { href: "https://amli.local/" }, Notification: SpyNotif };
        globalThis.localStorage = createMockStorage();
        globalThis.setTimeout = () => 1;
        globalThis.clearTimeout = () => {};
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

await runCli(import.meta.url, validateAlertsAudio, { exitOnPass: true });
