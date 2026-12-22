import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockAudioClass, createMockAudioContextClass } from "./lib/mock-audio.mjs";
import { createNotificationMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockCaches, installMockNotification } from "./lib/mock-notifications.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  coreHooks,
  FIRED_ALERTS_KEY,
  normalizeAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  isIosSafariBrowser,
  playAlertChime,
  playAdhanClip,
  stopAdhanPlayback,
  handleAdhanBannerPlayClick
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

export async function validateForegroundAdhan() {
  const { errors, assert } = createAssert();
  const origSetTimeout = globalThis.setTimeout;

  await withMockEnv(
    {
      globalKeys: [
        "window", "document", "localStorage", "Notification", "navigator",
        "Audio", "AudioContext", "caches", "fetch", "setTimeout", "clearTimeout",
        "requestAnimationFrame", "cancelAnimationFrame"
      ],
      state: ["alertPrefs", "firedToday", "location"],
      cleanup() {
        if (typeof coreHooks.scheduleNextStationAlert === "function") {
          try { coreHooks.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
        stopAdhanPlayback();
      }
    },
    async ({ setGlobal }) => {
      const setNavigator = value => setGlobal("navigator", value);
      await import("../../assets/js/pages/times.js");
      await import("../../assets/js/alert-sync.js");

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

  return {
    name: "foreground-adhan",
    ok: errors.length === 0,
    errors,
    summary: "Foreground scheduling/dispatch verified across default/denied/granted/unsupported states, soundMode=off silence, Adhan & chime autoplay banner fallback, iOS Safari A2HS guidance, and v130 cache bust"
  };
}

await runCli(import.meta.url, validateForegroundAdhan, { exitOnPass: true });
