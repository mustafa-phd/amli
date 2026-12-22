#!/usr/bin/env node
/**
 * Batch 9 Deliverable 6 Validator: Excused-day worship pause, streak bridging,
 * Qada auto-accrual skipping, and v1 backup compatibility.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { loadSwSandbox, withMockEnv, createMockStorage, createMockDocument } from "./lib/mocks.mjs";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import {
  state,
  coreHooks,
  lazyHooks,
  OBLIGATORY_PRAYER_IDS,
  EXCUSED_PAUSE_ACTIVE_KEY,
  WORSHIP_HISTORY_KEY,
  isExcusedPauseActiveCached,
  readExcusedPauseActive,
  normalizeQadaLedger
} from "../../assets/js/state.js";
import {
  addHijriDays,
  getHijriDateKey,
  computeWorshipStreaks,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive,
  loadWorshipHistory,
  flushWorshipHistorySave,
  rehydrateWorshipHistoryInPlace,
  syncStationToWorshipHistory,
  recordWorshipDhikr,
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
} from "../../assets/js/core-app.js";
import { getPendingQadaAccrual, renderTrackerChecklist } from "../../assets/js/pages/tracker.js";

function fullDayEntry() {
  const stations = {};
  for (const pid of OBLIGATORY_PRAYER_IDS) {
    stations[pid] = { done: true, steps: {} };
  }
  return { stations, dhikrCount: 0, tasbihSessions: 0, fasting: "fasted" };
}

export async function validateExcusedWorshipDays() {
  const { errors, assert } = createAssert();

  const trackerHtml = readText("tracker.html");
  const trackerCss = readText("assets/css/tracker.css");
  const backupJs = readText("assets/js/backup.js");

  assert(trackerHtml.includes('id="trackerExcusedPauseToggle"'), "tracker.html must include #trackerExcusedPauseToggle");
  assert(
    !trackerHtml.includes('id="trackerDayExcusedBtn"') && !trackerHtml.includes('id="trackerDayExcusedBar"'),
    "tracker.html must not render duplicate #trackerDayExcusedBtn inside #trackerChecklistCard"
  );
  assert(
    !trackerHtml.includes('id="trackerNawafilDetails"') &&
    !trackerHtml.includes('id="trackerMafatihDetails"') &&
    !trackerHtml.includes("النوافل والأعمال اليومية") &&
    !trackerHtml.includes("أعمال مفاتيح الجنان"),
    "tracker.html #trackerChecklistCard must not render Nawafil or Mafatih subsections"
  );
  assert(trackerHtml.includes('id="trackerExcusedBanner"'), "tracker.html must include #trackerExcusedBanner");
  assert(trackerHtml.includes("صيام") && trackerHtml.includes("يدوياً"), "tracker.html excused banner must explain Ja'fari fasting Qada rule");
  assert(trackerCss.includes(".history-cell.is-excused"), "tracker.css must style .history-cell.is-excused");
  assert(backupJs.includes("BACKUP_SCHEMA_VERSION = 1"), "Backup schema version must remain 1");
  assert(backupJs.includes(`"${EXCUSED_PAUSE_ACTIVE_KEY}"`), "backup.js must allow mafatih_excused_pause_active");

  const storage = createMockStorage();
  const {
    collectAlertStationsFromList,
    buildHijriOccasionAlertsForDate,
    buildAlertStations,
    buildSwSchedulePayload,
    scheduleNextStationAlert,
    syncScheduleToServiceWorker,
    runForegroundAlertCycle
  } = await import("../../assets/js/alert-sync.js");

  await withMockEnv(
    {
      globals: {
        localStorage: storage,
        setTimeout: () => 1,
        clearTimeout: () => {}
      },
      globalKeys: ["window", "Notification", "navigator"],
      state: ["coords", "location", "cityTimeZone", "calcSettings", "alertPrefs", "hijriOffset", "timerFilters", "excusedPauseActive", "worshipHistory", "stations", "showShuruq", "showAsrFadila", "showIshaOpt"],
      cleanup() {
        worshipCache.key = "";
      }
    },
    async ({ setGlobal }) => {
    const now = new Date(2026, 2, 10, 12, 0, 0);
    const todayHijri = coreHooks.resolveHijriDate(now);
    const keyOf = offset => getHijriDateKey(addHijriDays(todayHijri, offset));

    // Scenario A: 2 complete days (-4, -3), 2 excused days (-2, -1), 1 complete day (0) -> currentStreak = 3, longestStreak = 3
    const hist = {
      [keyOf(-4)]: fullDayEntry(),
      [keyOf(-3)]: fullDayEntry(),
      [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(0)]: fullDayEntry()
    };
    const sA = computeWorshipStreaks(hist, now);
    assert(sA.currentStreak === 3, `Expected bridged currentStreak=3, got ${sA.currentStreak}`);
    assert(sA.longestStreak === 3, `Expected bridged longestStreak=3, got ${sA.longestStreak}`);

    // Scenario B: All days excused -> streaks stay 0 (excused days bridge but never inflate)
    const allExcused = {
      [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(0)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true }
    };
    const sB = computeWorshipStreaks(allExcused, now);
    assert(sB.currentStreak === 0 && sB.longestStreak === 0, `Excused-only days must not inflate streaks (got ${sB.currentStreak}/${sB.longestStreak})`);

    // Scenario C: Unexcused gap breaks streak
    const withGap = {
      [keyOf(-3)]: fullDayEntry(),
      [keyOf(-2)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0 }, // unexcused miss
      [keyOf(-1)]: { stations: {}, dhikrCount: 0, tasbihSessions: 0, excused: true },
      [keyOf(0)]: fullDayEntry()
    };
    const sC = computeWorshipStreaks(withGap, now);
    assert(sC.currentStreak === 1, `Unexcused gap must break currentStreak to 1, got ${sC.currentStreak}`);

    // Scenario D: getPendingQadaAccrual skips excused days
    const ledger = normalizeQadaLedger({ autoAccrualEnabled: true });
    const pending = getPendingQadaAccrual(hist, ledger, now);
    assert(!pending.dateKeys.includes(keyOf(-1)) && !pending.dateKeys.includes(keyOf(-2)), "getPendingQadaAccrual must skip excused days");

    // Scenario E: setWorshipDayExcused & setExcusedPauseActive
    state.worshipHistory = {};
    state.hijri = todayHijri;
    const todayKey = keyOf(0);
    setWorshipDayExcused(todayKey, true);
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "setWorshipDayExcused(today, true) must mark day excused");
    setWorshipDayExcused(todayKey, false);
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "setWorshipDayExcused(today, false) must unmark day");

    setExcusedPauseActive(true, now);
    assert(state.excusedPauseActive === true && storage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === "1", "setExcusedPauseActive(true) must persist '1'");
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "Enabling excused pause must mark today excused");
    setExcusedPauseActive(false, now);
    assert(state.excusedPauseActive === false && storage.getItem(EXCUSED_PAUSE_ACTIVE_KEY) === null, "setExcusedPauseActive(false) must clear storage key");
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "Disabling excused pause must clear today's excused mark");

    // Scenario E2 (v200): Disabling excused pause hides #trackerExcusedBanner while preserving historical excused days & streak bridging
    state.worshipHistory = {
      [keyOf(-2)]: fullDayEntry(),
      [keyOf(-1)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true }
    };
    state.trackerSelectedDateKey = null;
    const { byId, doc } = createMockDocument({
      elements: [
        ["trackerChecklistCard", "section"],
        ["trackerChecklistTitleText", "span"],
        ["trackerSelectedDateLabel", "span"],
        ["trackerPastDayBadge", "span", { hidden: true }],
        ["trackerPrevDayBtn", "button"],
        ["trackerNextDayBtn", "button"],
        ["trackerReturnTodayBtn", "button", { hidden: true }],
        ["trackerExcusedBanner", "div", { hidden: true }],
        ["trackerObligatoryGrid", "div"],
        ["trackerTodayObligatoryBadge", "span"]
      ]
    });
    withMockEnv({ globals: { document: doc } }, () => {
      setExcusedPauseActive(true, now);
      renderTrackerChecklist(now);
      assert(byId.get("trackerExcusedBanner").hidden === false, "Enabling excused pause must show #trackerExcusedBanner");

      setExcusedPauseActive(false, now);
      renderTrackerChecklist(now);
      assert(byId.get("trackerExcusedBanner").hidden === true, "Disabling excused pause must immediately hide #trackerExcusedBanner");
      assert(isWorshipDayExcused(state.worshipHistory, todayKey) === false, "Today must no longer be marked excused after disabling pause");
      assert(isWorshipDayExcused(state.worshipHistory, keyOf(-1)) === true, "Historical excused day must be preserved after disabling pause");
      const streakAfterOff = computeWorshipStreaks(state.worshipHistory, now);
      assert(streakAfterOff.currentStreak === 1, `Historical excused day must still bridge streak=1 after disabling pause, got ${streakAfterOff.currentStreak}`);
    });

    // Scenario F (v186 + v260): loadWorshipHistory backfills skipped days while excused pause is active AND preserves existing.fasting
    storage.clear();
    const skippedHist = {
      [keyOf(-4)]: fullDayEntry(),
      [keyOf(-3)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true },
      [keyOf(-2)]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" }
    };
    storage.setItem(WORSHIP_HISTORY_KEY, JSON.stringify(skippedHist));
    storage.setItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
    state.worshipHistory = {};
    loadWorshipHistory(now);
    for (const off of [-3, -2, -1, 0]) {
      assert(isWorshipDayExcused(state.worshipHistory, keyOf(off)) === true, `loadWorshipHistory must backfill skipped paused day offset ${off} as excused`);
    }
    assert(
      state.worshipHistory[keyOf(-2)]?.fasting === "fasted",
      `loadWorshipHistory excused backfill must preserve existing.fasting (got ${JSON.stringify(state.worshipHistory[keyOf(-2)]?.fasting)})`
    );
    const bridgedAfterSkip = computeWorshipStreaks(state.worshipHistory, now);
    assert(bridgedAfterSkip.currentStreak === 1, `Backfilled skipped excused days must preserve streak=1, got ${bridgedAfterSkip.currentStreak}`);
    const pendingAfterSkip = getPendingQadaAccrual(state.worshipHistory, ledger, now);
    assert(
      !pendingAfterSkip.dateKeys.includes(keyOf(-2)) && !pendingAfterSkip.dateKeys.includes(keyOf(-1)),
      "Backfilled skipped excused days must not accrue false Qada"
    );

    // Scenario G (v186): syncStationToWorshipHistory & recordWorshipDhikr must not delete excused day records
    syncStationToWorshipHistory(todayKey, "subh", { done: true, steps: [] }, now);
    syncStationToWorshipHistory(todayKey, "subh", null, now);
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "syncStationToWorshipHistory clearing last station must preserve excused flag");
    recordWorshipDhikr(0, false, now, { flush: true });
    assert(isWorshipDayExcused(state.worshipHistory, todayKey) === true, "recordWorshipDhikr(0) cleanup must preserve excused flag");

    // Scenario H (v260): Excused mode mutes imsak & imsak-pre-* in alert-sync.js and sw.js (preserving canonical '/' click URL)
    const samplePrefs = {
      enabled: true,
      preAlertMinutes: 10,
      fajr: true,
      shuruq: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      imsak: true,
      midnight: true,
      hijriOccasions: true
    };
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
    assert(!mutedIds.includes("imsak") && !mutedIds.includes("imsak-pre-10"), `Excused-muted alert stations must omit imsak and imsak-pre-10 (got ${JSON.stringify(mutedIds)})`);
    assert(mutedIds.includes("shuruq") && mutedIds.includes("midnight"), "Excused-muted alert stations must preserve non-obligatory shuruq and midnight");

    const swSrc = readText("sw.js");
    assert(
      /const\s+EXCUSED_MUTE_STATION_IDS\s*=\s*new\s+Set\([^)]*['"]imsak['"]/.test(swSrc),
      "sw.js must define EXCUSED_MUTE_STATION_IDS including 'imsak'"
    );
    assert(
      swSrc.includes("EXCUSED_MUTE_STATION_IDS.has(baseId)"),
      "sw.js checkScheduledAlertsInSw must filter excusedMuted stations via EXCUSED_MUTE_STATION_IDS"
    );
    assert(
      /function\s+resolveAlertClickUrl[\s\S]*?OBLIGATORY_ADHAN_STATION_IDS\.has\(stationId\)[\s\S]*?:\s*['"]\/['"]/.test(swSrc),
      "sw.js resolveAlertClickUrl must keep using OBLIGATORY_ADHAN_STATION_IDS and return canonical '/' for non-adhan stations like imsak"
    );

    // Scenario I (v260): Laylat al-Qadr 19 & 23 occasion alerts include exactly one parenthetical Hijri date
    const prevHijriOffset = state.hijriOffset;
    state.hijriOffset = 0;
    const mockPt = {
      fajr: new Date(2026, 2, 8, 5, 0, 0),
      sunrise: new Date(2026, 2, 8, 6, 20, 0),
      maghrib: new Date(2026, 2, 8, 18, 10, 0)
    };
    const foundQadr = new Map();
    for (let dayOffset = -20; dayOffset <= 40; dayOffset++) {
      const probeDate = new Date(2026, 2, 1 + dayOffset, 12, 0, 0);
      const occs = buildHijriOccasionAlertsForDate(probeDate, samplePrefs, "UTC", mockPt);
      for (const occ of occs) {
        if (occ.id === "hijri_occ_9_19" || occ.id === "hijri_occ_9_23") {
          foundQadr.set(occ.id, occ);
        }
      }
    }
    state.hijriOffset = prevHijriOffset;
    for (const [qId, expectedUrl] of [
      ["hijri_occ_9_19", "/?focus=occasion&occ=9-19&phase=eve"],
      ["hijri_occ_9_23", "/?focus=occasion&occ=9-23&phase=eve"]
    ]) {
      const occ = foundQadr.get(qId);
      assert(Boolean(occ), `Expected Laylat al-Qadr occasion alert ${qId} to be generated`);
      if (occ) {
        const parenCount = (occ.body.match(/\([^)]*\)/g) || []).length;
        assert(parenCount === 1, `${qId} body must contain exactly 1 parenthetical Hijri date (got ${parenCount}: ${occ.body})`);
        assert(occ.url === expectedUrl, `${qId} must route to '${expectedUrl}' (got ${JSON.stringify(occ.url)})`);
      }
    }

    // Scenario I2 (v289): Occasion notification routing to /?focus=daily-deeds, SW notificationclick navigation/tab-preference, and times.js expansion
    const alertSyncSrc = readText("assets/js/alert-sync.js");
    assert(
      !alertSyncSrc.includes('"/calendar"') && !alertSyncSrc.includes("'/calendar'"),
      "assets/js/alert-sync.js must not route Hijri occasion alerts to /calendar"
    );
    assert(
      alertSyncSrc.includes('"/?focus=daily-deeds"'),
      "assets/js/alert-sync.js must route Hijri occasion alerts to '/?focus=daily-deeds'"
    );

    const timesSrc = readText("assets/js/pages/times.js");
    assert(
      (timesSrc.includes('params.get("focus") === "daily-deeds"') || timesSrc.includes('focusVal === "daily-deeds"')) &&
      timesSrc.includes('params.delete("focus")') &&
      timesSrc.includes("replaceState") &&
      timesSrc.includes('FOCUS_DAILY_DEEDS'),
      "assets/js/pages/times.js must handle ?focus=daily-deeds (with replaceState cleanup) and FOCUS_DAILY_DEEDS SW messages"
    );

    // Simulate sw.js notificationclick across cold launch, warm navigation from /settings, and warm tap preferring / over /tracker
    const runSwClickScenario = async (mockClients, notifData) => {
      const openedUrls = [];
      const { listeners } = loadSwSandbox(swSrc, {
        origin: "https://amli.example",
        clients: mockClients,
        onOpenWindow: async url => {
          openedUrls.push(url);
          return { url };
        }
      });
      const clickHandler = (listeners.get("notificationclick") || [])[0];
      assert(typeof clickHandler === "function", "sw.js must register a notificationclick listener");
      let waitPromise = null;
      clickHandler({
        notification: { close() {}, data: notifData },
        waitUntil(p) { waitPromise = p; }
      });
      await waitPromise;
      return { openedUrls };
    };

    const occNotifData = { url: "/?focus=daily-deeds", stationId: "hijri_occ_9_19", stationName: "ليلة القدر الأولى", isPreAlert: false, isHijriOccasion: true };
    // 1. Cold launch: opens /?focus=daily-deeds
    const coldRes = await runSwClickScenario([], occNotifData);
    assert(
      coldRes.openedUrls.length === 1 && coldRes.openedUrls[0] === "https://amli.example/?focus=daily-deeds",
      `Cold launch occasion tap must open https://amli.example/?focus=daily-deeds (got ${JSON.stringify(coldRes.openedUrls)})`
    );

    // 2. Warm tap from /settings: navigates existing client to /?focus=daily-deeds and focuses it
    const settingsActions = [];
    const settingsClient = {
      url: "https://amli.example/settings",
      async navigate(u) { settingsActions.push(`navigate:${u}`); return this; },
      async focus() { settingsActions.push("focus"); return this; },
      postMessage(m) { settingsActions.push(`msg:${m?.type}`); }
    };
    const warmSettingsRes = await runSwClickScenario([settingsClient], occNotifData);
    assert(
      warmSettingsRes.openedUrls.length === 0 &&
      settingsActions.includes("navigate:https://amli.example/?focus=daily-deeds") &&
      settingsActions.includes("focus"),
      `Warm tap from /settings must navigate and focus client (got actions=${JSON.stringify(settingsActions)}, opened=${JSON.stringify(warmSettingsRes.openedUrls)})`
    );

    // 3. Warm tap with /tracker and / open: prefers / tab and posts FOCUS_DAILY_DEEDS
    const trackerActions = [];
    const homeActions = [];
    const trackerClient = {
      url: "https://amli.example/tracker",
      async navigate(u) { trackerActions.push(`navigate:${u}`); return this; },
      async focus() { trackerActions.push("focus"); return this; },
      postMessage(m) { trackerActions.push(`msg:${m?.type}`); }
    };
    const homeClient = {
      url: "https://amli.example/",
      async navigate(u) { homeActions.push(`navigate:${u}`); return this; },
      async focus() { homeActions.push("focus"); return this; },
      postMessage(m) { homeActions.push(`msg:${m?.type}`); }
    };
    await runSwClickScenario([trackerClient, homeClient], occNotifData);
    assert(
      trackerActions.length === 0 &&
      homeActions.includes("focus") &&
      homeActions.includes("msg:FOCUS_DAILY_DEEDS"),
      `Warm tap with /tracker and / open must prefer / and post FOCUS_DAILY_DEEDS (tracker=${JSON.stringify(trackerActions)}, home=${JSON.stringify(homeActions)})`
    );

    // Scenario J (v286): Per-station sunset-anchored excused filtering, in-page next-day fallback parity, SW delivery, and preSig invalidation
    {
      const baghdadCoords = { lat: 33.3152, lng: 44.3661 };
      state.coords = baghdadCoords;
      state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
      state.cityTimeZone = "Asia/Baghdad";
      state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
      state.hijriOffset = 0;
      state.showAsrFadila = true;
      state.showIshaOpt = true;
      state.alertPrefs = {
        enabled: true,
        preAlertMinutes: 10,
        fajr: true,
        shuruq: true,
        dhuhr: true,
        asr: true,
        maghrib: true,
        isha: true,
        imsak: true,
        midnight: true,
        nightPrayer: false,
        extraStations: false,
        hijriOccasions: true
      };

      // Helper to run sw.js checkScheduledAlertsInSw in an isolated VM
      const runSwCheck = async (schedule, nowMs) => {
        const shown = [];
        const { store, result: fn } = loadSwSandbox(swSrc, {
          origin: "https://amli.app",
          onShowNotification(title, opts) {
            shown.push({ title, ...opts });
          },
          evalSuffix: ";checkScheduledAlertsInSw;"
        });
        const schedCache = await store.caches.open("amli-alerts-v2");
        await schedCache.put(
          "https://amli.app/__prayer_schedule__.json",
          new Response(JSON.stringify(schedule), { headers: { "Content-Type": "application/json" } })
        );
        const firedCount = await fn(nowMs);
        return { firedCount, shown };
      };

      // J1: Daytime on a single excused Islamic day (2026-12-17 09:00 UTC = 12:00 Baghdad) with pause OFF
      const daytimeNow = new Date("2026-12-17T09:00:00Z");
      const dayDKey = coreHooks.getIslamicDayKey(daytimeNow);
      state.worshipHistory = { [dayDKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
      setExcusedPauseActive(false, { now: daytimeNow });
      worshipCache.key = "";
      const dayCore = buildWorshipStations(daytimeNow).filter(s => s?.isCore);
      const dayAlerts = buildAlertStations(daytimeNow, dayCore);
      const dayAlertIds = dayAlerts.map(s => s.id);
      assert(!dayAlertIds.includes("subh") && !dayAlertIds.includes("dhuhr") && !dayAlertIds.includes("asr") && !dayAlertIds.includes("imsak"),
        `Daytime excused mode must mute daytime obligatory stations & imsak (got ${JSON.stringify(dayAlertIds)})`);
      assert(dayAlertIds.includes("maghrib") && dayAlertIds.includes("maghrib-pre-10") && dayAlertIds.includes("isha") && dayAlertIds.includes("isha-pre-10"),
        `Daytime single-day excused mode must retain tonight's post-sunset Maghrib, Isha, and their pre-alerts (got ${JSON.stringify(dayAlertIds)})`);

      const dayPayload = buildSwSchedulePayload(daytimeNow, dayCore, dayAlerts);
      assert(dayPayload.excusedPauseActive === false, "SW payload must expose excusedPauseActive=false on single-day excuse");
      const tomorrowOblig = dayPayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id));
      assert(tomorrowOblig.length === 5, `SW payload must include all 5 tomorrow obligatory alerts (imsak appears only on fasting days) (got ${tomorrowOblig.length})`);
      for (const st of tomorrowOblig) {
        const res = await runSwCheck(dayPayload, st.timeMs + 1000);
        assert(res.firedCount >= 1 && res.shown.some(n => n.tag === st.tag), `SW checkScheduledAlertsInSw must fire tomorrow's ${st.id} when only today is excused`);
      }

      // Legacy cached payload fallback in sw.js (excusedMuted: true without excusedPauseActive)
      const legacyPayload = { ...dayPayload, excusedMuted: true };
      delete legacyPayload.excusedPauseActive;
      const legacyRes = await runSwCheck(legacyPayload, tomorrowOblig[0].timeMs + 1000);
      assert(legacyRes.firedCount === 0, "SW checkScheduledAlertsInSw must safely mute legacy payload with excusedMuted:true and no excusedPauseActive");

      // J2: Post-sunset on an excused Islamic day (2026-12-17 16:00 UTC = 19:00 Baghdad) with pause OFF
      const postSunsetNow = new Date("2026-12-17T16:00:00Z");
      const eveningIslamicKey = coreHooks.getIslamicDayKey(postSunsetNow);
      state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
      setExcusedPauseActive(false, { now: postSunsetNow });
      worshipCache.key = "";
      const eveCore = buildWorshipStations(postSunsetNow).filter(s => s?.isCore);
      const evePayload = buildSwSchedulePayload(postSunsetNow, eveCore);
      const tomMorning = evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["imsak", "subh", "dhuhr", "asr"].includes(s.id));
      const tomEvening = evePayload.stations.filter(s => s.tag.startsWith("2026-12-18-") && ["maghrib", "isha"].includes(s.id));
      assert(tomMorning.length === 0, `Post-sunset excused day must omit tomorrow pre-sunset imsak/subh/dhuhr/asr (got ${tomMorning.map(s => s.id)})`);
      assert(tomEvening.length === 2, `Post-sunset excused day must keep tomorrow evening maghrib & isha (got ${tomEvening.map(s => s.id)})`);

      // J3: Toggling excusedPauseActive from false -> true on an already-excused day invalidates preSig on non-forced sync
      const postedMsgs = [];
      const mockWinNotif = { permission: "granted" };
      setGlobal("window", { Notification: mockWinNotif });
      setGlobal("Notification", mockWinNotif);
      const fakeTarget = { postMessage(msg) { postedMsgs.push(msg); } };
      setGlobal("navigator", {
        serviceWorker: {
          controller: fakeTarget,
          ready: Promise.resolve({ active: fakeTarget })
        }
      });
      state.worshipHistory = { [dayDKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
      setExcusedPauseActive(false, { now: daytimeNow });
      worshipCache.key = "";
      const p1 = syncScheduleToServiceWorker(daytimeNow, dayCore, true);
      assert(p1 && p1.excusedPauseActive === false && p1.stations.some(s => s.id === "maghrib"), "Initial non-pause sync must include Maghrib");
      setExcusedPauseActive(true, { now: daytimeNow });
      const p2 = syncScheduleToServiceWorker(daytimeNow, dayCore, false);
      await Promise.resolve();
      const obligAfterPause = p2.stations.filter(s => ["imsak", "subh", "dhuhr", "asr", "maghrib", "isha"].includes(s.id));
      assert(p2.excusedPauseActive === true && obligAfterPause.length === 0,
        `Non-forced sync after toggling excusedPauseActive must invalidate preSig and omit all obligatory stations (got ${obligAfterPause.map(s => s.id)})`);
      assert(postedMsgs.length >= 2 && postedMsgs[postedMsgs.length - 1].schedule.excusedPauseActive === true,
        "Non-forced sync after toggling excusedPauseActive must post updated SYNC_PRAYER_SCHEDULE to SW");

      // J3b: Non-forced sync invalidation on excused days across alertPrefs.enabled, alertPrefs.imsak,
      // calcSettings.adjustments.fajr, same-timezone coordinate changes, and showAsrFadila toggles
      // in both daytime and pre-Fajr windows.
      const preFajrNow = new Date("2026-12-17T01:00:00Z"); // 04:00 Asia/Baghdad (before Fajr)
      const excusedWindows = [
        { label: "daytime", refNow: daytimeNow },
        { label: "pre-Fajr", refNow: preFajrNow }
      ];
      for (const { label, refNow } of excusedWindows) {
        const winKey = coreHooks.getIslamicDayKey(refNow);
        state.coords = { lat: 33.3152, lng: 44.3661 };
        state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
        state.cityTimeZone = "Asia/Baghdad";
        state.calcSettings = {
          ...PrayerTiming.DEFAULT_TIMING_SETTINGS,
          adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}) }
        };
        state.hijriOffset = 0;
        state.showShuruq = false;
        state.showAsrFadila = true;
        state.showIshaOpt = true;
        state.alertPrefs = {
          enabled: true,
          preAlertMinutes: 10,
          fajr: true,
          shuruq: false,
          dhuhr: true,
          asr: true,
          maghrib: true,
          isha: true,
          imsak: true,
          midnight: false,
          nightPrayer: false,
          extraStations: false,
          hijriOccasions: false
        };
        state.worshipHistory = { [winKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
        setExcusedPauseActive(false, { now: refNow });
        worshipCache.key = "";
        const winCore = buildWorshipStations(refNow).filter(s => s?.isCore);

        const basePayload = syncScheduleToServiceWorker(refNow, winCore, true);
        await Promise.resolve();
        assert(basePayload && basePayload.stations.length > 0, `J3b (${label}): baseline forced sync must produce upcoming stations`);

        // 1. alertPrefs.enabled: true -> false -> true
        let postsBefore = postedMsgs.length;
        state.alertPrefs = { ...state.alertPrefs, enabled: false };
        const disabledPayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        assert(postedMsgs.length === postsBefore + 1 && disabledPayload.stations.length === 0,
          `J3b (${label}): non-forced sync must invalidate preSig when alertPrefs.enabled becomes false`);

        postsBefore = postedMsgs.length;
        state.alertPrefs = { ...state.alertPrefs, enabled: true };
        const reenabledPayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        assert(postedMsgs.length === postsBefore + 1 && reenabledPayload.stations.length > 0,
          `J3b (${label}): non-forced sync must invalidate preSig when alertPrefs.enabled becomes true`);

        // 2. alertPrefs.isha: true -> false -> true
        postsBefore = postedMsgs.length;
        state.alertPrefs = { ...state.alertPrefs, isha: false };
        const noIshaPayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        assert(postedMsgs.length === postsBefore + 1 && !noIshaPayload.stations.some(s => s.id === "isha"),
          `J3b (${label}): non-forced sync must invalidate preSig when alertPrefs.isha becomes false`);

        postsBefore = postedMsgs.length;
        state.alertPrefs = { ...state.alertPrefs, isha: true };
        const withIshaPayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        assert(postedMsgs.length === postsBefore + 1 && withIshaPayload.stations.some(s => s.id === "isha"),
          `J3b (${label}): non-forced sync must invalidate preSig when alertPrefs.isha becomes true`);

        // 3. calcSettings.adjustments.fajr: 0 -> +7 min (with worshipCache cold)
        const prevSubh = withIshaPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "subh");
        postsBefore = postedMsgs.length;
        worshipCache.key = "";
        state.calcSettings = {
          ...state.calcSettings,
          adjustments: { ...(state.calcSettings.adjustments || {}), fajr: 7 }
        };
        const adjFajrPayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        const nextSubh = adjFajrPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "subh");
        assert(postedMsgs.length === postsBefore + 1 && prevSubh && nextSubh && nextSubh.timeMs === prevSubh.timeMs + 7 * 60 * 1000,
          `J3b (${label}): non-forced sync must invalidate preSig on calcSettings.adjustments.fajr change`);

        // 4. Same-timezone coordinate change (Baghdad -> Najaf, both Asia/Baghdad)
        postsBefore = postedMsgs.length;
        worshipCache.key = "";
        state.coords = { lat: 31.9996, lng: 44.3148 };
        state.location = { lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
        const najafPayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        const najafSubh = najafPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "subh");
        assert(postedMsgs.length === postsBefore + 1 && najafSubh && najafSubh.timeMs !== nextSubh.timeMs,
          `J3b (${label}): non-forced sync must invalidate preSig on same-timezone coordinate change`);

        // 5. showAsrFadila toggle: true -> false
        const prevAsr = najafPayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "asr");
        postsBefore = postedMsgs.length;
        worshipCache.key = "";
        state.showAsrFadila = false;
        const asrTogglePayload = syncScheduleToServiceWorker(refNow, winCore, false);
        await Promise.resolve();
        const nextAsr = asrTogglePayload.stations.find(s => s.tag.startsWith("2026-12-18-") && s.id === "asr");
        assert(postedMsgs.length === postsBefore + 1 && prevAsr && nextAsr && nextAsr.timeMs !== prevAsr.timeMs,
          `J3b (${label}): non-forced sync must invalidate preSig on showAsrFadila toggle`);
      }

      // Restore Baghdad baseline before J4
      state.coords = baghdadCoords;
      state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
      state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
      state.showAsrFadila = true;
      state.showIshaOpt = true;
      state.showShuruq = false;
      worshipCache.key = "";

      // J4: In-page scheduleNextStationAlert next-day fallback parity (Ashura under excused pause + post-excuse prayers + disabled/empty guard)
      state.alertPrefs = {
        enabled: true,
        preAlertMinutes: 0,
        fajr: true,
        shuruq: false,
        dhuhr: true,
        asr: true,
        maghrib: true,
        isha: true,
        imsak: true,
        midnight: false,
        nightPrayer: false,
        extraStations: false,
        hijriOccasions: true
      };
      // Find a date whose next day is 10 Muharram (Ashura)
      let ashuraEve = null;
      for (let d = 0; d < 365; d++) {
        const probe = new Date(Date.UTC(2026, 0, 1 + d, 9, 0, 0));
        const nextOccs = buildHijriOccasionAlertsForDate(new Date(probe.getTime() + 86400000), state.alertPrefs, "Asia/Baghdad");
        if (nextOccs.some(o => o.id === "hijri_occ_1_10")) {
          ashuraEve = probe;
          break;
        }
      }
      assert(Boolean(ashuraEve), "Must locate 9 Muharram date preceding Ashura");
      if (ashuraEve) {
        setExcusedPauseActive(true, { now: ashuraEve });
        worshipCache.key = "";
        const ashuraCore = buildWorshipStations(ashuraEve).filter(s => s?.isCore);
        const nextScheduled = scheduleNextStationAlert(ashuraEve, ashuraCore);
        assert(nextScheduled && nextScheduled.id === "hijri_occ_1_10",
          `scheduleNextStationAlert must schedule next-day Ashura under excused pause when today has 0 alerts (got ${JSON.stringify(nextScheduled)})`);
      }

      // Post-excuse prayers after single-day excused evening (all today alerts muted, tomorrow evening maghrib/isha upcoming)
      setExcusedPauseActive(false, { now: postSunsetNow });
      state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
      state.alertPrefs.hijriOccasions = false;
      state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: false, fastRecommended: false, nightPrayerBeforeNawafil: false };
      worshipCache.key = "";
      const nextPostExcuse = scheduleNextStationAlert(postSunsetNow, eveCore);
      assert(nextPostExcuse && (nextPostExcuse.id === "maghrib" || nextPostExcuse.id === "iftar"),
        `scheduleNextStationAlert must fall back to next-day post-excuse Maghrib/Iftar when today's alerts are empty (got ${JSON.stringify(nextPostExcuse)})`);

      // Explicit stations = [] and enabled = false must still clear timer and return null
      assert(scheduleNextStationAlert(postSunsetNow, []) === null, "scheduleNextStationAlert(now, []) must return null");
      state.alertPrefs.enabled = false;
      assert(scheduleNextStationAlert(postSunsetNow, eveCore) === null, "scheduleNextStationAlert with enabled=false must return null");

      // Scenario K: Steady-state 1 Hz foreground alert cycle performs 0 localStorage.getItem reads
      // and 0 repeated next-day schedule builds across normal, excused-day, and Excused Pause modes,
      // plus cross-tab cache invalidation and scheduler memo edge cases.
      {
        const origGetItem = storage.getItem.bind(storage);
        let storageGetCount = 0;
        storage.getItem = key => {
          storageGetCount++;
          return origGetItem(key);
        };
        const origBuildCore = WorshipSchedule.buildCoreWorshipStations;
        let civilDayBuildCount = 0;
        WorshipSchedule.buildCoreWorshipStations = (...args) => {
          civilDayBuildCount++;
          return origBuildCore(...args);
        };
        const origSetTimeout = setTimeout;
        let lastScheduledCb = null;
        let timerSeq = 10;
        setGlobal("setTimeout", cb => {
          lastScheduledCb = cb;
          return ++timerSeq;
        });

        try {
          state.coords = baghdadCoords;
          state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
          state.cityTimeZone = "Asia/Baghdad";
          state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
          state.hijriOffset = 0;
          state.showShuruq = false;
          state.showAsrFadila = true;
          state.showIshaOpt = true;
          state.timerFilters = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true, fastObligatory: false, fastRecommended: false, nightPrayerBeforeNawafil: false };
          state.alertPrefs = {
            enabled: true,
            preAlertMinutes: 0,
            fajr: true,
            shuruq: false,
            dhuhr: true,
            asr: true,
            maghrib: true,
            isha: true,
            imsak: false,
            iftar: false,
            midnight: false,
            nightPrayer: false,
            extraStations: false,
            hijriOccasions: false
          };

          // K1a: Normal mode (daytime)
          setExcusedPauseActive(false, { now: daytimeNow });
          state.worshipHistory = {};
          worshipCache.key = "";
          const normCore = buildWorshipStations(daytimeNow).filter(s => s?.isCore);
          runForegroundAlertCycle(daytimeNow, normCore, { syncSw: false });
          storageGetCount = 0;
          civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) {
            runForegroundAlertCycle(new Date(daytimeNow.getTime() + sec * 1000), normCore, { syncSw: false });
          }
          assert(storageGetCount === 0, `Normal 1 Hz ticks must perform 0 localStorage.getItem calls (got ${storageGetCount})`);
          assert(civilDayBuildCount === 0, `Normal 1 Hz ticks must perform 0 repeated civil-day schedule builds (got ${civilDayBuildCount})`);

          // K1b: Single excused-day mode (post-sunset excused evening -> tomorrow's Maghrib scheduled)
          setExcusedPauseActive(false, { now: postSunsetNow });
          state.worshipHistory = { [eveningIslamicKey]: { excused: true, stations: {}, dhikrCount: 0, tasbihSessions: 0 } };
          worshipCache.key = "";
          const excCore = buildWorshipStations(postSunsetNow).filter(s => s?.isCore);
          civilDayBuildCount = 0;
          lastScheduledCb = null;
          runForegroundAlertCycle(postSunsetNow, excCore, { syncSw: false });
          const k1bTimerCb = lastScheduledCb;
          assert(civilDayBuildCount >= 1, `Single excused-day warm-up tick must build next-day schedule once (got ${civilDayBuildCount})`);
          storageGetCount = 0;
          civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) {
            runForegroundAlertCycle(new Date(postSunsetNow.getTime() + sec * 1000), excCore, { syncSw: false });
          }
          assert(storageGetCount === 0, `Excused-day 1 Hz ticks must perform 0 localStorage.getItem calls (got ${storageGetCount})`);
          assert(civilDayBuildCount === 0, `Excused-day 1 Hz ticks must perform 0 repeated next-day schedule builds (got ${civilDayBuildCount})`);

          // K2a: Backward time jump bypasses memo and recomputes
          civilDayBuildCount = 0;
          scheduleNextStationAlert(new Date(postSunsetNow.getTime() - 1000), excCore);
          assert(civilDayBuildCount >= 1, `Backward time jump must bypass scheduler memo and recompute (got ${civilDayBuildCount})`);

          // K2b: Timer firing clears memo and re-arms on next tick
          assert(typeof k1bTimerCb === "function", "Expected scheduleNextStationAlert to register a timeout callback");
          const prevTickHook = coreHooks.tickWorshipClock;
          coreHooks.tickWorshipClock = () => {};
          try {
            k1bTimerCb();
          } finally {
            if (prevTickHook === undefined) delete coreHooks.tickWorshipClock;
            else coreHooks.tickWorshipClock = prevTickHook;
          }
          civilDayBuildCount = 0;
          const rearmed = scheduleNextStationAlert(new Date(postSunsetNow.getTime() + 1000), excCore);
          assert(rearmed && civilDayBuildCount >= 1, `Firing nextStationAlertTimer must clear memo and recompute (got builds=${civilDayBuildCount})`);

          // K1c: Excused Pause mode (0 upcoming stations today or tomorrow)
          setExcusedPauseActive(true, { now: daytimeNow });
          worshipCache.key = "";
          const pauseCore = buildWorshipStations(daytimeNow).filter(s => s?.isCore);
          civilDayBuildCount = 0;
          runForegroundAlertCycle(daytimeNow, pauseCore, { syncSw: false });
          assert(civilDayBuildCount >= 1, `Excused Pause warm-up tick must probe next-day schedule once (got ${civilDayBuildCount})`);
          storageGetCount = 0;
          civilDayBuildCount = 0;
          for (let sec = 1; sec <= 5; sec++) {
            runForegroundAlertCycle(new Date(daytimeNow.getTime() + sec * 1000), pauseCore, { syncSw: false });
          }
          assert(storageGetCount === 0, `Excused Pause 1 Hz ticks must perform 0 localStorage.getItem calls (got ${storageGetCount})`);
          assert(civilDayBuildCount === 0, `Excused Pause 1 Hz ticks must perform 0 repeated next-day schedule builds (got ${civilDayBuildCount})`);

          // K2c: Pre-Fajr boundary invalidates scheduler memo cleanly
          const preFajrTick = new Date("2026-12-17T01:00:00Z"); // 04:00 Baghdad (before Fajr)
          const postFajrTick = new Date("2026-12-17T03:00:00Z"); // 06:00 Baghdad (after Fajr)
          worshipCache.key = "";
          const preFajrCore = buildWorshipStations(preFajrTick).filter(s => s?.isCore);
          runForegroundAlertCycle(preFajrTick, preFajrCore, { syncSw: false });
          civilDayBuildCount = 0;
          runForegroundAlertCycle(new Date(preFajrTick.getTime() + 1000), preFajrCore, { syncSw: false });
          assert(civilDayBuildCount === 0, `Pre-Fajr consecutive 1 Hz tick must hit scheduler memo (got ${civilDayBuildCount})`);
          runForegroundAlertCycle(postFajrTick, preFajrCore, { syncSw: false });
          assert(civilDayBuildCount >= 1, `Crossing pre-Fajr boundary must invalidate scheduler memo (got ${civilDayBuildCount})`);

          // K2d: Civil midnight rollover invalidates scheduler memo cleanly
          const beforeMidnight = new Date("2026-12-17T20:59:58Z"); // 23:59:58 Asia/Baghdad
          const afterMidnight = new Date("2026-12-17T21:00:02Z");  // 00:00:02 Asia/Baghdad (2026-12-18)
          worshipCache.key = "";
          const midCore = buildWorshipStations(beforeMidnight).filter(s => s?.isCore);
          runForegroundAlertCycle(beforeMidnight, midCore, { syncSw: false });
          civilDayBuildCount = 0;
          runForegroundAlertCycle(new Date(beforeMidnight.getTime() + 1000), midCore, { syncSw: false });
          assert(civilDayBuildCount === 0, `Pre-midnight consecutive 1 Hz tick must hit scheduler memo (got ${civilDayBuildCount})`);
          runForegroundAlertCycle(afterMidnight, midCore, { syncSw: false });
          assert(civilDayBuildCount >= 1, `Civil midnight rollover must invalidate scheduler memo (got ${civilDayBuildCount})`);

          // K2e: Sunset Islamic-day rollover invalidates scheduler memo cleanly
          const beforeSunset = new Date("2026-12-17T13:00:00Z"); // 16:00 Baghdad
          const afterSunset = new Date("2026-12-17T15:00:00Z");  // 18:00 Baghdad
          worshipCache.key = "";
          const sunsetCore = buildWorshipStations(beforeSunset).filter(s => s?.isCore);
          runForegroundAlertCycle(beforeSunset, sunsetCore, { syncSw: false });
          civilDayBuildCount = 0;
          runForegroundAlertCycle(new Date(beforeSunset.getTime() + 1000), sunsetCore, { syncSw: false });
          assert(civilDayBuildCount === 0, `Pre-sunset consecutive 1 Hz tick must hit scheduler memo (got ${civilDayBuildCount})`);
          runForegroundAlertCycle(afterSunset, sunsetCore, { syncSw: false });
          assert(civilDayBuildCount >= 1, `Sunset Islamic-day rollover must invalidate scheduler memo (got ${civilDayBuildCount})`);

          // K3: Cross-tab invalidation for excusedPauseActiveCache (both core-app.js cold path and cross-tab-sync.js)
          const crossTabMod = await import("../../assets/js/cross-tab-sync.js");
          setExcusedPauseActive(false, { now: daytimeNow });
          storageGetCount = 0;
          assert(isExcusedPauseActiveCached() === false && storageGetCount === 0, "isExcusedPauseActiveCached() must serve cached false with 0 storage reads");

          // Simulate another tab enabling EXCUSED_PAUSE_ACTIVE_KEY directly in localStorage
          storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
          assert(isExcusedPauseActiveCached() === false, "Cache must remain stale until invalidated by cross-tab event");
          crossTabMod.handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: storage });
          assert(isExcusedPauseActiveCached() === true, "cross-tab-sync handleCrossTabStorageEvent(EXCUSED_PAUSE_ACTIVE_KEY) must invalidate excusedPauseActiveCache");

          // Simulate localStorage.clear() (key === null) in another tab
          storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
          crossTabMod.handleCrossTabStorageEvent({ key: null, storageArea: storage });
          assert(isExcusedPauseActiveCached() === false, "cross-tab-sync handleCrossTabStorageEvent(key=null) must invalidate excusedPauseActiveCache");

          // Simulate visibility reconciliation in cross-tab-sync.js
          storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
          crossTabMod.reconcileStorageChangesOnVisible({ immediate: true });
          assert(isExcusedPauseActiveCached() === true, "cross-tab-sync reconcileStorageChangesOnVisible() must invalidate excusedPauseActiveCache");

          // Verify cold core-app.js paths (when lazyHooks are not yet populated)
          const prevLazyHandle = lazyHooks.handleCrossTabStorageEvent;
          const prevLazyReconcile = lazyHooks.reconcileStorageChangesOnVisible;
          try {
            delete lazyHooks.handleCrossTabStorageEvent;
            delete lazyHooks.reconcileStorageChangesOnVisible;
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: storage });
            assert(isExcusedPauseActiveCached() === false, "core-app handleCrossTabStorageEvent(EXCUSED_PAUSE_ACTIVE_KEY) must invalidate excusedPauseActiveCache");
            storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
            handleCrossTabStorageEvent({ key: null, storageArea: storage });
            assert(isExcusedPauseActiveCached() === true, "core-app handleCrossTabStorageEvent(key=null) must invalidate excusedPauseActiveCache");
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            reconcileStorageChangesOnVisible({ immediate: true });
            assert(isExcusedPauseActiveCached() === false, "core-app reconcileStorageChangesOnVisible() must invalidate excusedPauseActiveCache");
          } finally {
            if (prevLazyHandle) lazyHooks.handleCrossTabStorageEvent = prevLazyHandle;
            if (prevLazyReconcile) lazyHooks.reconcileStorageChangesOnVisible = prevLazyReconcile;
          }

          // Verify readExcusedPauseActive() refreshes cache from storage
          storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
          assert(readExcusedPauseActive() === true, "readExcusedPauseActive() must read fresh storage value");
          storageGetCount = 0;
          assert(isExcusedPauseActiveCached() === true && storageGetCount === 0, "readExcusedPauseActive() must refresh excusedPauseActiveCache");

          // K4: Same-tab (setWorshipDayExcused) and cross-tab (rehydrateWorshipHistoryInPlace) in-place un-excuse
          // during a prayer catch-up window must invalidate foregroundCycleGuard, fire the prayer alert, and sync SW.
          {
            const dhuhrDayPt = PrayerTiming.computePrayerTimes(
              baghdadCoords,
              daytimeNow,
              PrayerTiming.DEFAULT_TIMING_SETTINGS,
              { timeZone: "Asia/Baghdad" }
            ).pt;
            const dhuhrPlus2m = new Date(dhuhrDayPt.dhuhr.getTime() + 2 * 60000);
            const dhuhrIslamicKey = coreHooks.getIslamicDayKey(dhuhrPlus2m);
            const firedNotifs = [];
            const swMessages = [];

            function MockNotification(title, options) {
              firedNotifs.push({ title, options });
            }
            MockNotification.permission = "granted";
            const swTarget = {
              postMessage(msg) {
                swMessages.push(msg);
              }
            };

            await withMockEnv(
              {
                globals: {
                  Notification: MockNotification,
                  navigator: {
                    serviceWorker: {
                      controller: swTarget,
                      ready: Promise.resolve({ active: swTarget })
                    }
                  }
                },
                cleanup() {
                  syncScheduleToServiceWorker(daytimeNow, [], true);
                }
              },
              async () => {
              state.coords = baghdadCoords;
              state.cityTimeZone = "Asia/Baghdad";
              state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
              state.alertPrefs = {
                enabled: true,
                preAlertMinutes: 0,
                fajr: true,
                shuruq: false,
                dhuhr: true,
                asr: true,
                maghrib: true,
                isha: true,
                imsak: false,
                iftar: false,
                midnight: false,
                nightPrayer: false,
                extraStations: false,
                hijriOccasions: false
              };
              setExcusedPauseActive(false, dhuhrPlus2m);
              state.firedToday = {};
              storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
                [dhuhrIslamicKey]: { excused: true, stations: {}, dhikrTotal: 0, tasbihSessions: 0 }
              }));
              loadWorshipHistory(dhuhrPlus2m);
              worshipCache.key = "";
              const dhuhrCore = buildWorshipStations(dhuhrPlus2m).filter(s => s?.isCore);

              // Refresh cached Notification.permission to "granted" and seed foregroundCycleGuard while excused
              syncScheduleToServiceWorker(dhuhrPlus2m, dhuhrCore, true);
              await Promise.resolve();
              const excusedStations = runForegroundAlertCycle(dhuhrPlus2m, dhuhrCore, { syncSw: true });
              await Promise.resolve();
              assert(!excusedStations.some(s => s.id === "dhuhr"), "Excused day must mute Dhuhr in initial foregroundCycleGuard seed");
              const histRefBeforeSameTab = state.worshipHistory;
              const notifsBeforeSameTab = firedNotifs.length;
              const swBeforeSameTab = swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length;

              // K4a: Same-tab un-excuse via setWorshipDayExcused (mutates state.worshipHistory in place)
              setWorshipDayExcused(dhuhrIslamicKey, false, dhuhrPlus2m);
              assert(state.worshipHistory === histRefBeforeSameTab, "setWorshipDayExcused must mutate state.worshipHistory in place");
              const afterSameTab = runForegroundAlertCycle(new Date(dhuhrPlus2m.getTime() + 1000), dhuhrCore, { syncSw: true });
              await Promise.resolve();
              const swAfterSameTab = swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length;
              assert(
                afterSameTab.some(s => s.id === "dhuhr"),
                `Same-tab in-place un-excuse must invalidate foregroundCycleGuard and restore Dhuhr (got ${JSON.stringify(afterSameTab.map(s => s.id))}, pause=${state.excusedPauseActive}/${isExcusedPauseActiveCached()}, entry=${JSON.stringify(state.worshipHistory[dhuhrIslamicKey])})`
              );
              assert(firedNotifs.length > notifsBeforeSameTab, "Same-tab in-place un-excuse during catch-up window must fire Dhuhr notification");
              assert(swAfterSameTab > swBeforeSameTab, "Same-tab in-place un-excuse must sync updated schedule to Service Worker");

              // Steady-state 1 Hz ticks and unrelated in-place history writes (dhikr) must remain cached
              const cachedRef = afterSameTab;
              recordWorshipDhikr(1, false, dhuhrPlus2m);
              storageGetCount = 0;
              civilDayBuildCount = 0;
              for (let sec = 2; sec <= 4; sec++) {
                const tickStations = runForegroundAlertCycle(new Date(dhuhrPlus2m.getTime() + sec * 1000), dhuhrCore, { syncSw: false });
                assert(tickStations === cachedRef, `Post-unexcuse steady-state 1 Hz tick #${sec} must hit foregroundCycleGuard`);
              }
              assert(storageGetCount === 0, `Post-unexcuse 1 Hz ticks must perform 0 localStorage.getItem calls (got ${storageGetCount})`);
              assert(civilDayBuildCount === 0, `Post-unexcuse 1 Hz ticks must perform 0 repeated civil-day builds (got ${civilDayBuildCount})`);

              // K4b: Cross-tab un-excuse via rehydrateWorshipHistoryInPlace (reconcileStorageChangesOnVisible)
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

              // Simulate another tab un-excusing today in localStorage and reconciling in place
              const crossTabPayload = { [dhuhrIslamicKey]: { excused: false, stations: {}, dhikrTotal: 0, tasbihSessions: 0 } };
              storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify(crossTabPayload));
              crossTabMod.reconcileStorageChangesOnVisible({ immediate: true });
              assert(state.worshipHistory === histRefBeforeCrossTab, "Cross-tab rehydrateWorshipHistoryInPlace must mutate state.worshipHistory in place");
              const afterCrossTab = runForegroundAlertCycle(new Date(dhuhrPlus3m.getTime() + 1000), dhuhrCore, { syncSw: true });
              await Promise.resolve();
              const swAfterCrossTab = swMessages.filter(m => m.type === "SYNC_PRAYER_SCHEDULE").length;
              assert(
                afterCrossTab.some(s => s.id === "dhuhr"),
                `Cross-tab in-place un-excuse must invalidate foregroundCycleGuard and restore Dhuhr (got ${JSON.stringify(afterCrossTab.map(s => s.id))}, entry=${JSON.stringify(state.worshipHistory[dhuhrIslamicKey])})`
              );
              assert(firedNotifs.length > notifsBeforeCrossTab, "Cross-tab in-place un-excuse during catch-up window must fire Dhuhr notification");
              assert(swAfterCrossTab > swBeforeCrossTab, "Cross-tab in-place un-excuse must sync updated schedule to Service Worker");
              }
            );
          }

          // K5: Pending ON/OFF excused overrides must survive concurrent WORSHIP_HISTORY_KEY rehydrate+flush,
          // while remote EXCUSED_PAUSE_ACTIVE_KEY toggles or storage clears must supersede uncommitted local overrides.
          {
            const k5DayKey = coreHooks.getIslamicDayKey(daytimeNow);
            assert(Boolean(k5DayKey), "K5 requires a valid Islamic day key");

            // K5a: Pending ON toggle survives concurrent WORSHIP_HISTORY_KEY rehydration + subsequent remote edit + flush
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
              [k5DayKey]: { stations: {}, dhikrTotal: 5, tasbihSessions: 0 }
            }));
            loadWorshipHistory(daytimeNow);
            setExcusedPauseActive(true, daytimeNow);
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === true, "K5a: local ON toggle must mark day excused in memory");

            // Remote tab writes unrelated WORSHIP_HISTORY_KEY update during 1200ms debounce window
            storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
              [k5DayKey]: { stations: { fajr: { done: true, steps: [0] } }, dhikrTotal: 12, tasbihSessions: 0 }
            }));
            rehydrateWorshipHistoryInPlace();
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === true, "K5a: pending ON excused override must survive rehydrateWorshipHistoryInPlace");
            assert(state.worshipHistory[k5DayKey]?.dhikrTotal === 12, "K5a: rehydration must still pull remote dhikrTotal");
            assert(state.worshipHistory[k5DayKey]?.stations?.fajr?.done === true, "K5a: rehydration must still pull remote station completion");

            // Second remote tab write before debounce flush must still preserve unconsumed ON override
            storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
              [k5DayKey]: { stations: { fajr: { done: true, steps: [0] } }, dhikrTotal: 19, tasbihSessions: 1 }
            }));
            assert(flushWorshipHistorySave(daytimeNow) === true, "K5a: flushWorshipHistorySave must commit pending ON override");
            const k5aPersisted = JSON.parse(storage.map.get(WORSHIP_HISTORY_KEY) || "{}");
            assert(k5aPersisted[k5DayKey]?.excused === true, "K5a: flushed storage must retain excused=true");
            assert(k5aPersisted[k5DayKey]?.dhikrTotal === 19 && k5aPersisted[k5DayKey]?.tasbihSessions === 1, "K5a: flushed storage must preserve latest remote dhikr/tasbih");

            // K5b: Pending OFF toggle survives concurrent WORSHIP_HISTORY_KEY rehydration (carrying stale excused=true) + flush
            setExcusedPauseActive(false, daytimeNow);
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false, "K5b: local OFF toggle must clear excused in memory");

            // Remote tab writes WORSHIP_HISTORY_KEY with stale excused=true during 1200ms debounce window
            storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
              [k5DayKey]: { excused: true, stations: { fajr: { done: true, steps: [0] } }, dhikrTotal: 25, tasbihSessions: 1 }
            }));
            rehydrateWorshipHistoryInPlace();
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false, "K5b: pending OFF excused override must survive rehydrateWorshipHistoryInPlace");
            assert(state.worshipHistory[k5DayKey]?.dhikrTotal === 25, "K5b: rehydration must still pull remote dhikrTotal");

            assert(flushWorshipHistorySave(daytimeNow) === true, "K5b: flushWorshipHistorySave must commit pending OFF override");
            const k5bPersisted = JSON.parse(storage.map.get(WORSHIP_HISTORY_KEY) || "{}");
            assert(!k5bPersisted[k5DayKey]?.excused, "K5b: flushed storage must not retain stale excused=true after OFF toggle");
            assert(k5bPersisted[k5DayKey]?.dhikrTotal === 25, "K5b: flushed storage must preserve remote dhikrTotal");

            // K5c: Remote EXCUSED_PAUSE_ACTIVE_KEY toggle supersedes uncommitted local excused override and cancels pending save
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
              [k5DayKey]: { stations: {}, dhikrTotal: 3, tasbihSessions: 0 }
            }));
            loadWorshipHistory(daytimeNow);
            setWorshipDayExcused(k5DayKey, true, daytimeNow);
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === true, "K5c: uncommitted local override should mark day excused");

            // Another tab toggles EXCUSED_PAUSE_ACTIVE_KEY remotely and writes its own history snapshot
            storage.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
            const remoteSupersedeRaw = JSON.stringify({
              [k5DayKey]: { stations: {}, dhikrTotal: 7, tasbihSessions: 0 }
            });
            storage.map.set(WORSHIP_HISTORY_KEY, remoteSupersedeRaw);
            rehydrateWorshipHistoryInPlace();
            assert(state.excusedPauseActive === true, "K5c: remote EXCUSED_PAUSE_ACTIVE_KEY toggle must update state.excusedPauseActive");
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false, "K5c: remote EXCUSED_PAUSE_ACTIVE_KEY toggle must clear uncommitted local excused override");
            assert(flushWorshipHistorySave(daytimeNow) === false, "K5c: clearing uncommitted override with no pending dhikr deltas must cancel pending save");
            assert(storage.map.get(WORSHIP_HISTORY_KEY) === remoteSupersedeRaw, "K5c: remote history snapshot must not be overwritten after supersede");

            // K5d: Remote storage clear (WORSHIP_HISTORY_KEY deleted) supersedes uncommitted local excused override
            storage.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
            storage.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
              [k5DayKey]: { stations: {}, dhikrTotal: 2, tasbihSessions: 0 }
            }));
            loadWorshipHistory(daytimeNow);
            setWorshipDayExcused(k5DayKey, true, daytimeNow);
            storage.map.delete(WORSHIP_HISTORY_KEY);
            rehydrateWorshipHistoryInPlace();
            assert(isWorshipDayExcused(state.worshipHistory, k5DayKey) === false, "K5d: storage clear must discard uncommitted local excused override");
            assert(flushWorshipHistorySave(daytimeNow) === false, "K5d: storage clear with no pending dhikr deltas must cancel pending save");
            assert(storage.map.get(WORSHIP_HISTORY_KEY) === undefined, "K5d: cleared storage must remain empty without stale write-back");
          }

          scheduleNextStationAlert(daytimeNow, [], []);
        } finally {
          storage.getItem = origGetItem;
          WorshipSchedule.buildCoreWorshipStations = origBuildCore;
          setGlobal("setTimeout", origSetTimeout);
        }
      }
    }
    }
  );

  return {
    name: "excused-worship-days",
    ok: errors.length === 0,
    summary: "Excused-day worship pause, streak bridging (0 inflation), Qada accrual skipping, and v1 backup compatibility verified",
    errors
  };
}

await runCli(import.meta.url, validateExcusedWorshipDays);
