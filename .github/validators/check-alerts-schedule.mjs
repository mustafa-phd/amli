import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createNotificationMockDocument } from "./lib/mock-dom.mjs";
import {
  withMockEnv,
  createMockStorage,
  createMockAudioClass,
  createMockAudioContextClass,
  createMockCaches,
  installMockNotification,
  runInVmSandbox
} from "./lib/mocks.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import {
  state,
  coreHooks,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  ALERT_PREFS_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  syncSettingsCalcSummary,
  getCalcMethodMeta,
  applyCalcSettingsUpdate,
  DEFAULT_CALC_SETTINGS
} from "../../assets/js/core-app.js";
import { syncNotifBtn, syncAlertPrefsUI, bindAlertToggleContainer } from "../../assets/js/notif-ui.js";
import { ensureCitiesLoaded } from "../../assets/js/location-hub.js";
import {
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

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

export async function validateAlertsSchedule() {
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
    async ({ setGlobal }) => {
      const setNavigator = val => setGlobal("navigator", val);
      const dom = createTimesAlertMockDom();
    const ls = createMockStorage();
    globalThis.document = dom.doc;
    globalThis.localStorage = ls;
    globalThis.setTimeout = () => 1;
    globalThis.clearTimeout = () => {};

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
    globalThis.Audio = MockAudio;
    globalThis.AudioContext = MockAudioContext;
    globalThis.caches = createMockCaches(true);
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
  // 1. Static checks on settings.html
  const settingsHtml = readText("settings.html");
  for (const id of [
    "settingsAlertsCard",
    "settingsNotifStateBadge",
    "settingsNotifEnableBtn",
    "settingsNotifDisableBtn",
    "notifMenuWrap",
    "settingsNotifRecoverySteps",
    "alertToggleFajr",
    "alertToggleShuruq",
    "alertToggleDhuhr",
    "alertToggleAsr",
    "alertToggleMaghrib",
    "alertToggleIsha",
    "alertToggleImsak",
    "alertToggleMidnight",
    "alertToggleNightPrayer",
    "alertToggleHijriOccasions",
    "alertExtraStations",
    "alertPreOffsetSelect",
    "alertSoundSelect",
    "alertSoundPreviewBtn",
    "alertCacheStatus",
    "settingsCalcMethodRow",
    "settingsCalcMethodSummary",
    "settingsOpenCalcBtn"
  ]) {
    assert(settingsHtml.includes(`id="${id}"`), `settings.html must include #${id}`);
  }
  assert(!settingsHtml.includes('id="settingsNotifStatusText"'), "settings.html must NOT include removed #settingsNotifStatusText");
  assert(!settingsHtml.includes('id="settingsNotifAudioNote"'), "settings.html must NOT include removed #settingsNotifAudioNote");
  assert(!settingsHtml.includes('id="settingsNotifDefaultLocWarn"'), "settings.html must NOT include removed #settingsNotifDefaultLocWarn");
  assert(!settingsHtml.includes('id="settingsNotifPickCityBtn"'), "settings.html must NOT include removed #settingsNotifPickCityBtn");
  assert(!settingsHtml.includes('id="alertPerPrayerSounds"'), "settings.html must NOT include removed #alertPerPrayerSounds");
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
  const settingsCss = readText("assets/css/settings.css");
  assert(
    settingsCss.includes(".notif-select-wrap") && settingsCss.includes("padding-inline-end:36px"),
    "settings.css must style .notif-select-wrap and RTL padding-inline-end:36px on .notif-sound-select"
  );
  assert(
    settingsCss.includes(".notif-toggle:has(input:disabled)") &&
    settingsCss.includes(".notif-toggle:has(input:checked:disabled) .sw"),
    "settings.css must style disabled checked notification toggles cleanly"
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
  assert(
    /function bindAlertToggleContainer[\s\S]*?closest\?\.\("label"\)/.test(readText("assets/js/notif-ui.js")),
    "notif-ui.js bindAlertToggleContainer must use closest?.('label') for M3 .sw markup"
  );

  // Lazy-loading guardrail on settings.html & settings.js
  for (const lazyMod of ["location-hub.js", "prayer-timing.js"]) {
    assert(!settingsHtml.includes(lazyMod), `settings.html must keep ${lazyMod} lazy-loaded (not referenced in HTML)`);
  }
  const settingsJs = readText("assets/js/pages/settings.js");
  for (const lazyMod of ["location-hub.js", "astro-engine.js", "prayer-timing.js"]) {
    assert(!settingsJs.includes(lazyMod), `assets/js/pages/settings.js must keep ${lazyMod} lazy-loaded`);
  }
  assert(settingsJs.includes("openCalcSettingsModal"), "assets/js/pages/settings.js must wire openCalcSettingsModal");
  assert(settingsJs.includes("#settingsOpenCalcBtn"), "assets/js/pages/settings.js must bind #settingsOpenCalcBtn");
  assert(settingsJs.includes("#settingsCalcMethodRow"), "assets/js/pages/settings.js must bind #settingsCalcMethodRow");
  assert(settingsJs.includes("#settingsAlertsCard"), "assets/js/pages/settings.js must handle #settingsAlertsCard hash focus/highlight");

  // 1b. WCAG 2.5.3 Label in Name check for #calcSwitchToLocBtn in location-hub.js & base.css
  const locationHubJs = readText("assets/js/location-hub.js");
  assert(
    /<button[^>]*id="calcSwitchToLocBtn"[^>]*>/.test(locationHubJs) &&
    !/<button[^>]*id="calcSwitchToLocBtn"[^>]*aria-label=/.test(locationHubJs),
    "#calcSwitchToLocBtn in location-hub.js must NOT use overriding aria-label (WCAG 2.5.3 Label in Name)"
  );
  assert(
    /<button[^>]*id="calcSwitchToLocBtn"[^>]*>[\s\S]*?<span class="calc-preview-loc">[\s\S]*?<span class="sr-only">[^<]*تغيير الموقع الجغرافي[^<]*<\/span>[\s\S]*?<\/button>/.test(locationHubJs),
    "#calcSwitchToLocBtn must keep visible .calc-preview-loc text before trailing .sr-only action context"
  );
  const overlaysCss = readText("assets/css/overlays.css");
  assert(
    /\.calc-preview-loc-btn\{[^}]*position:relative/.test(overlaysCss),
    "assets/css/overlays.css .calc-preview-loc-btn must declare position:relative so .sr-only clips cleanly"
  );
  assert(
    !overlaysCss.includes(".hub-tabs") && !overlaysCss.includes(".hub-tab{"),
    "assets/css/overlays.css must NOT keep dead .hub-tabs / .hub-tab CSS after removing prayer calc tabs from location modal"
  );

  // 1c. Regression guards: prayer calculation settings absent from location modal & responsive manual coordinates accordion
  const openLocationModalMatch = locationHubJs.match(/function openLocationModal\([\s\S]*?\nfunction openCalcSettingsModal\(/);
  assert(Boolean(openLocationModalMatch), "location-hub.js must define openLocationModal before openCalcSettingsModal");
  if (openLocationModalMatch) {
    const locModalBody = openLocationModalMatch[0];
    assert(
      !locModalBody.includes("إعدادات حساب أوقات الصلاة") &&
      !locModalBody.includes("حساب الأوقات") &&
      !locModalBody.includes("hubTabCalc") &&
      !locModalBody.includes("hub-tabs"),
      "openLocationModal in location-hub.js must NOT render prayer calculation settings or hub calc tabs"
    );
    assert(
      locModalBody.includes('id="locManualDetails"') &&
      locModalBody.includes("إدخال الإحداثيات يدوياً") &&
      locModalBody.includes("isLocManualDefaultOpen()"),
      "openLocationModal must render #locManualDetails ('إدخال الإحداثيات يدوياً') initialized via isLocManualDefaultOpen()"
    );
  }
  assert(
    locationHubJs.includes("coreHooks.isDesktopViewport") &&
    locationHubJs.includes("coreHooks.subscribeDesktopViewport") &&
    locationHubJs.includes("locManualUserToggled"),
    "location-hub.js must sync #locManualDetails open state via shared desktop viewport helpers on open and change events while respecting user toggles"
  );
  assert(
    /const\s+isManifestFileStale\s*=[\s\S]*?(?:typeof\s+coreHooks\.isManifestFileStale\s*===\s*["']function["']|coreHooks\.isManifestFileStale\?\.)[\s\S]*?false/.test(locationHubJs) &&
    /const\s+recordManifestFileHash\s*=[\s\S]*?(?:typeof\s+coreHooks\.recordManifestFileHash\s*===\s*["']function["']|coreHooks\.recordManifestFileHash\?\.)/.test(locationHubJs),
    "location-hub.js must safely guard optional coreHooks.isManifestFileStale (defaulting to false) and coreHooks.recordManifestFileHash"
  );

  // 2. Static checks on shared-shell.js (#notifPopover with side-by-side manage/disable buttons, no moved alert toggles)
  const sharedShell = readText("assets/js/shared-shell.js");
  assert(sharedShell.includes('id="notifPopover"'), "shared-shell.js must include #notifPopover");
  assert(!sharedShell.includes('id="notifDefaultLocWarn"'), "shared-shell.js must NOT include removed #notifDefaultLocWarn");
  assert(sharedShell.includes('id="notifManageSettingsLink"') && sharedShell.includes('id="notifDisableBtn"') && !sharedShell.includes('id="notifEnableBtn"'), "shared-shell.js #notifPopover must include #notifManageSettingsLink and #notifDisableBtn without #notifEnableBtn");
  for (const movedId of ["notifPrayersDisclosure", "alertToggleFajr", "alertSoundSelect", "alertSoundPreviewBtn"]) {
    assert(!sharedShell.includes(movedId), `shared-shell.js must not contain moved control #${movedId}`);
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
    ({ setGlobal }) => {
      const setNavigator = value => setGlobal("navigator", value);
      const dom = createSettingsAlertMockDom();
    const ls = createMockStorage();
    globalThis.document = dom.doc;
    globalThis.localStorage = ls;
    let fakeTimerId = 1;
    globalThis.setTimeout = () => fakeTimerId++;
    globalThis.clearTimeout = () => {};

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

    // 3b-migration. One-time defaultsVersion: 3 migration for pre-v2 legacy alert prefs
    ls.clear();
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      enabled: true,
      fajr: false,
      shuruq: true,
      dhuhr: false,
      asr: true,
      maghrib: false,
      isha: true,
      imsak: false,
      midnight: true,
      nightPrayer: true,
      extraStations: true,
      preAlertMinutes: 10,
      soundMode: "adhan_najaf",
      stationSoundModes: { fajr: "adhan_hijaz" }
    }));
    const migratedDefaultHome = loadAlertPrefs();
    assert(
      migratedDefaultHome.defaultsVersion === 3 &&
      migratedDefaultHome.enabled === true &&
      migratedDefaultHome.fajr === true && migratedDefaultHome.dhuhr === true && migratedDefaultHome.maghrib === true &&
      migratedDefaultHome.imsak === true &&
      migratedDefaultHome.shuruq === false && migratedDefaultHome.asr === false && migratedDefaultHome.isha === false &&
      migratedDefaultHome.midnight === false &&
      migratedDefaultHome.nightPrayer === false && migratedDefaultHome.extraStations === false &&
      migratedDefaultHome.preAlertMinutes === 10 && migratedDefaultHome.soundMode === "adhan_najaf" &&
      migratedDefaultHome.stationSoundModes.fajr === "adhan_hijaz",
      "Pre-v2 legacy alert prefs with default Home toggles must migrate to defaultsVersion=3 with fajr/dhuhr/maghrib/imsak ON, midnight/other optional OFF, and preserve sound/offset settings"
    );
    const persistedMigrated = JSON.parse(ls.getItem(ALERT_PREFS_KEY) || "{}");
    assert(
      persistedMigrated.defaultsVersion === 3 &&
      persistedMigrated.fajr === true && persistedMigrated.dhuhr === true && persistedMigrated.maghrib === true &&
      persistedMigrated.imsak === true && persistedMigrated.asr === false,
      "loadAlertPrefs() must persist defaultsVersion=3 after migrating pre-v2 legacy payload"
    );

    // Once defaultsVersion: 3 is persisted, toggling imsak OFF and asr ON must NOT be overwritten on later loads
    saveAlertPrefs({ ...migratedDefaultHome, imsak: false, asr: true });
    const reloadedV3 = loadAlertPrefs();
    assert(
      reloadedV3.defaultsVersion === 3 && reloadedV3.imsak === false && reloadedV3.asr === true &&
      reloadedV3.fajr === true && reloadedV3.dhuhr === true && reloadedV3.maghrib === true,
      "Migration must NOT re-run once defaultsVersion=3 is stored (imsak=false stays OFF)"
    );

    // v249 (defaultsVersion: 2) migration preserves user choices, forces fajr/dhuhr/maghrib=true, and turns imsak=true once
    ls.clear();
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      defaultsVersion: 2,
      enabled: true,
      fajr: false,
      dhuhr: false,
      maghrib: false,
      imsak: false,
      midnight: true,
      shuruq: true,
      asr: false,
      isha: true,
      extraStations: true,
      nightPrayer: false,
      preAlertMinutes: 5,
      soundMode: "tonal",
      stationSoundModes: { dhuhr: "adhan_mashhad" },
      userMutedAlerts: { asr: true }
    }));
    const migratedFromV2 = loadAlertPrefs();
    assert(
      migratedFromV2.defaultsVersion === 3 &&
      migratedFromV2.enabled === true &&
      migratedFromV2.fajr === true && migratedFromV2.dhuhr === true && migratedFromV2.maghrib === true &&
      migratedFromV2.imsak === true &&
      migratedFromV2.midnight === true &&
      migratedFromV2.shuruq === true &&
      migratedFromV2.asr === false &&
      migratedFromV2.isha === true &&
      migratedFromV2.extraStations === true &&
      migratedFromV2.nightPrayer === false &&
      migratedFromV2.preAlertMinutes === 5 &&
      migratedFromV2.soundMode === "tonal" &&
      migratedFromV2.stationSoundModes.dhuhr === "adhan_mashhad" &&
      migratedFromV2.userMutedAlerts.asr === true,
      "v249 (defaultsVersion=2) migration must preserve user choices (incl. midnight=true), force fajr/dhuhr/maghrib=true, and enable imsak=true once"
    );

    // Pre-v2 legacy migration respects active Home toggles and userMutedAlerts while forcing obligatory prayers & imsak ON
    ls.clear();
    ls.setItem(SHURUQ_TOGGLE_KEY, "1");
    ls.setItem(ASR_FADILA_TOGGLE_KEY, "1");
    ls.setItem(ISHA_OPT_TOGGLE_KEY, "0");
    ls.setItem(TIMER_FILTERS_STORAGE_KEY, JSON.stringify({ nawafil: true, nightPrayer: false }));
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      enabled: true,
      fajr: false,
      shuruq: false,
      dhuhr: true,
      asr: true,
      maghrib: false,
      isha: true,
      imsak: false,
      midnight: true,
      extraStations: false,
      nightPrayer: false,
      userMutedAlerts: { asr: true }
    }));
    const migratedWithHome = loadAlertPrefs();
    assert(
      migratedWithHome.defaultsVersion === 3 &&
      migratedWithHome.fajr === true && migratedWithHome.dhuhr === true && migratedWithHome.maghrib === true &&
      migratedWithHome.imsak === true &&
      migratedWithHome.shuruq === true &&
      migratedWithHome.asr === false &&
      migratedWithHome.isha === false &&
      migratedWithHome.extraStations === true &&
      migratedWithHome.nightPrayer === true &&
      migratedWithHome.midnight === false &&
      migratedWithHome.userMutedAlerts.asr === true,
      "Pre-v2 legacy migration must sync active Home toggles (incl. nawafil locking nightPrayer), respect userMutedAlerts, force obligatory prayers & imsak ON, and reset midnight=false"
    );

    // Pre-v2 legacy migration with global enabled: false keeps all 5 paired alerts OFF even when Home toggles are ON
    ls.setItem(ALERT_PREFS_KEY, JSON.stringify({
      defaultsVersion: 1,
      enabled: false,
      fajr: false,
      dhuhr: false,
      maghrib: false,
      shuruq: true,
      asr: true,
      isha: true,
      extraStations: true,
      nightPrayer: true
    }));
    const migratedDisabledGlobal = loadAlertPrefs();
    assert(
      migratedDisabledGlobal.defaultsVersion === 3 &&
      migratedDisabledGlobal.enabled === false &&
      migratedDisabledGlobal.fajr === true &&
      migratedDisabledGlobal.dhuhr === true &&
      migratedDisabledGlobal.maghrib === true &&
      migratedDisabledGlobal.imsak === true &&
      migratedDisabledGlobal.shuruq === false &&
      migratedDisabledGlobal.asr === false &&
      migratedDisabledGlobal.isha === false &&
      migratedDisabledGlobal.extraStations === false &&
      migratedDisabledGlobal.nightPrayer === false,
      "Pre-v2 legacy migration with enabled=false must keep all 5 Home-paired alerts OFF while locking obligatory prayers & enabling imsak"
    );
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
    delete globalThis.Notification;
    globalThis.window = { location: { href: "https://amli.local/settings.html" } };
    setNavigator({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5
    });
    syncNotifBtn();
    assert(dom.byId.get("settingsNotifRecoverySteps").hidden === false, "iOS Safari must show #settingsNotifRecoverySteps");
    assert(dom.byId.get("settingsNotifRecoverySteps").innerHTML.includes("إضافة إلى الشاشة الرئيسية"), "iOS Safari #settingsNotifRecoverySteps must include Add to Home Screen guidance");
    }
  );

  // 4. Runtime regression check: ensureCitiesLoaded() loads all 216 catalog cities when manifest hooks are undefined
  const rawCitiesCatalog = JSON.parse(readText("data/cities.json"));
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage", "fetch"],
      state: ["cities", "citiesLoaded", "citiesPromise", "location", "locationDialogOpen"],
      coreHooks: {
        isManifestFileStale: undefined,
        recordManifestFileHash: undefined
      }
    },
    async () => {
      const dom = createSettingsAlertMockDom();
      globalThis.document = dom.doc;
      globalThis.localStorage = createMockStorage();
      state.cities = [];
      state.citiesLoaded = false;
      state.citiesPromise = null;
      state.locationDialogOpen = false;
      state.location = { cityAr: "بغداد", lat: 33.3152, lng: 44.3661, tz: "Asia/Baghdad", source: "catalog" };
      let fetchCalls = 0;
      globalThis.fetch = async url => {
        fetchCalls += 1;
        if (String(url).includes("data/cities.json")) {
          return { ok: true, json: async () => rawCitiesCatalog };
        }
        return { ok: false, json: async () => null };
      };
      const loadedCities = await ensureCitiesLoaded();
      assert(
        fetchCalls === 1,
        `ensureCitiesLoaded() must fetch data/cities.json once when manifest hooks are undefined (got ${fetchCalls})`
      );
      assert(
        Array.isArray(loadedCities) && loadedCities.length === 216 && state.citiesLoaded === true && state.cities.length === 216,
        `ensureCitiesLoaded() must load all 216 catalog cities when manifest hooks are undefined (got ${Array.isArray(loadedCities) ? loadedCities.length : "non-array"})`
      );
      assert(
        loadedCities.some(c => c.cityAr === "كركوك" && typeof c._search === "string" && c._search.length > 0),
        "ensureCitiesLoaded() must index loaded catalog cities including كركوك"
      );
    }
  );

  }

  return {
    name: "alerts-schedule",
    ok: errors.length === 0,
    errors,
    summary: "NY DST post-midnight catch-up grace, 23:56 cross-midnight dedup, post-sunset SW tag parity, and 3-day SW prune window verified"
  };
}

await runCli(import.meta.url, validateAlertsSchedule, { exitOnPass: true });
