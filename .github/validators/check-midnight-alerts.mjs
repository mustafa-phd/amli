import vm from "node:vm";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockAudioClass, createMockAudioContextClass } from "./lib/mock-audio.mjs";
import { createNotificationMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockCaches, installMockNotification } from "./lib/mock-notifications.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import {
  state,
  coreHooks,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  normalizeAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

function createMockDom() {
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
  return vm.runInNewContext(snippet, Object.create(null));
}

export async function validateMidnightAlerts() {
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
      const dom = createMockDom();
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

  return {
    name: "midnight-alerts",
    ok: errors.length === 0,
    errors,
    summary: "NY DST post-midnight catch-up grace, 23:56 cross-midnight dedup, post-sunset SW tag parity, and 3-day SW prune window verified"
  };
}

await runCli(import.meta.url, validateMidnightAlerts);
