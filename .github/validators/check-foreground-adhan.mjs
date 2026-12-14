import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  state,
  coreHooks,
  FIRED_ALERTS_KEY,
  normalizeAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  syncNotifBtn,
  isIosSafariBrowser,
  playAlertChime,
  playAdhanClip,
  showAdhanBanner,
  hideAdhanBanner,
  stopAdhanPlayback,
  handleAdhanBannerPlayClick
} from "../../assets/js/core-app.js";

function createMockElement(id = "") {
  const attrs = new Map();
  return {
    id,
    hidden: false,
    className: "",
    title: "",
    textContent: "",
    innerHTML: "",
    value: "",
    checked: false,
    dataset: {},
    onclick: null,
    onchange: null,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {}
  };
}

function createMockDom() {
  const byId = new Map();
  const make = id => {
    const el = createMockElement(id);
    byId.set(id, el);
    return el;
  };
  make("notifBtn");
  make("notifIcon");
  make("notifStateBadge");
  make("notifStatusText");
  const steps = make("notifRecoverySteps");
  steps.hidden = true;
  const defaultLocWarn = make("notifDefaultLocWarn");
  defaultLocWarn.hidden = true;
  const enableBtn = make("notifEnableBtn");
  enableBtn.hidden = true;
  const banner = make("adhanBanner");
  banner.hidden = true;
  make("adhanBannerText");
  const playBtn = make("adhanBannerPlayBtn");
  playBtn.hidden = true;
  make("adhanStopBtn");
  make("adhanBannerCloseBtn");

  return {
    byId,
    doc: {
      body: { dataset: { page: "times" }, appendChild() {} },
      getElementById(id) { return byId.get(id) || null; },
      querySelector(sel) {
        if (typeof sel === "string" && sel.startsWith("#")) return byId.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll() { return []; },
      createElement(tag) { return createMockElement(tag); }
    }
  };
}

function createMockStorage() {
  const map = new Map();
  return {
    map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

function createMockCaches(hitUrl = true) {
  const fakeCache = {
    async match() {
      if (!hitUrl) return undefined;
      return { ok: true, status: 200 };
    },
    async put() {},
    async keys() { return []; },
    async delete() { return true; }
  };
  return {
    async open() { return fakeCache; }
  };
}

export async function validateForegroundAdhan() {
  const errors = [];
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };

  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origNotification = globalThis.Notification;
  const origNavigator = globalThis.navigator;
  const origAudio = globalThis.Audio;
  const origAudioContext = globalThis.AudioContext;
  const origCaches = globalThis.caches;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origAlertPrefs = state.alertPrefs;
  const origFiredToday = state.firedToday;
  const origLocation = state.location;

  const setNavigator = value => {
    Object.defineProperty(globalThis, "navigator", {
      value,
      configurable: true,
      writable: true
    });
  };

  try {
    await import("../../assets/js/pages/times.js");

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

      const MockAudio = class {
        constructor(url) { this.src = url; }
        play() { audioPlayCalls++; return Promise.resolve(); }
        pause() {}
      };
      globalThis.Audio = MockAudio;

      const mockWindow = {
        location: { href: "https://amli.local/index.html" },
        Audio: MockAudio
      };

      if (permState === "unsupported") {
        delete globalThis.Notification;
      } else {
        const MockNotification = function MockNotification() { osNotifCalls++; };
        MockNotification.permission = permState;
        globalThis.Notification = MockNotification;
        mockWindow.Notification = MockNotification;
      }
      globalThis.window = mockWindow;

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
    const OffAudio = class { play() { offAudioCalls++; return Promise.resolve(); } pause() {} };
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
    const RejectingAudio = class {
      constructor(url) { this.src = url; }
      play() {
        if (rejectOnce) {
          rejectOnce = false;
          return Promise.reject(new Error("NotAllowedError"));
        }
        adhanGesturePlays++;
        return Promise.resolve();
      }
      pause() {}
    };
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
    class MockSuspendedAudioContext {
      constructor() { this.state = "suspended"; this.currentTime = 0; this.destination = {}; }
      resume() { ctxResumes++; this.state = "running"; return Promise.resolve(); }
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime() {} },
          connect() {},
          start() { chimeOscStarts++; },
          stop() {}
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}
        };
      }
    }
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
      const MockNotif = function () {};
      MockNotif.permission = p;
      globalThis.Notification = MockNotif;
      globalThis.window = { location: { href: "https://amli.local/index.html" }, Notification: MockNotif };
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

    const swSrc = readText("sw.js");
    const swCacheMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
    const cacheVer = swCacheMatch ? Number(swCacheMatch[1]) : 0;
    assert(cacheVer >= 130, `sw.js CACHE_NAME must be mafatih-m3-v130 or newer (got ${cacheVer})`);
    const prevVer = cacheVer - 1;
    assert(!swSrc.includes(`?v=${prevVer}`), `sw.js must not contain stale ?v=${prevVer}`);
    for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
      const htmlSrc = readText(htmlFile);
      assert(htmlSrc.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
      assert(!htmlSrc.includes(`?v=${prevVer}`), `${htmlFile} must not contain stale ?v=${prevVer}`);
    }
  } finally {
    if (typeof coreHooks.scheduleNextStationAlert === "function") {
      try { coreHooks.scheduleNextStationAlert(new Date(), []); } catch {}
    }
    stopAdhanPlayback();
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    if (origNotification === undefined) delete globalThis.Notification;
    else globalThis.Notification = origNotification;
    if (origNavigator === undefined) delete globalThis.navigator;
    else setNavigator(origNavigator);
    if (origAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = origAudio;
    if (origAudioContext === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = origAudioContext;
    if (origCaches === undefined) delete globalThis.caches;
    else globalThis.caches = origCaches;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    state.alertPrefs = origAlertPrefs;
    state.firedToday = origFiredToday;
    state.location = origLocation;
  }

  return {
    name: "foreground-adhan",
    ok: errors.length === 0,
    errors,
    summary: "Foreground scheduling/dispatch verified across default/denied/granted/unsupported states, soundMode=off silence, Adhan & chime autoplay banner fallback, iOS Safari A2HS guidance, and v130 cache bust"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateForegroundAdhan();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
    process.exit(0);
  }
  console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
  process.exit(1);
}
