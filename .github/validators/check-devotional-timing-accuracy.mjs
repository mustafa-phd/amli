import { runCli, readJson, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, withWorshipEnv, BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mock-env.mjs";
import { installMockNotification } from "./lib/mock-notifications.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import {
  state,
  coreHooks,
  lazyHooks,
  ALERT_PREFS_KEY,
  HIJRI_OFFSET_KEY
} from "../../assets/js/state.js";
import {
  invalidateWorshipCache,
  syncHijriRollover,
  setHijriOffset,
  triggerBackgroundAlertSync,
  dismissToast,
  getHijriDateKey,
  getItemProgress,
  DEFAULT_CALC_SETTINGS
} from "../../assets/js/core-app.js";
import {
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";
import { handleCrossTabStorageEvent } from "../../assets/js/cross-tab-sync.js";
import {
  computeMonthlyTimetable,
  clearMonthlyTimetableCache
} from "../../assets/js/imsakiyah-modal.js";

export async function validateDevotionalTimingAccuracy(datasets) {
  const { errors, assert } = createAssert();
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const byId = new Map(full.map(it => [it.id, it]));
  const dailyItems = full.filter(it => it.execution_window && it.execution_window.recurrence === "daily");

  // 1. Cross-tab alertPrefs sync reschedules alert timer & syncs SW
  {
    const ls = createMockStorage();
    const { doc } = createMockDocument({ page: "times", elements: ["notifBtn", "notifIcon", "snack", "snackMsg"] });
    const rafQueue = [];
    const scheduleCalls = [];
    const swMessages = [];
    await withWorshipEnv(
      {
        globals: {
          document: doc,
          localStorage: ls,
          Notification: { permission: "granted" },
          navigator: {
            serviceWorker: {
              controller: { postMessage: msg => swMessages.push(msg) },
              ready: Promise.resolve({ active: { postMessage: msg => swMessages.push(msg) } })
            }
          },
          requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
          cancelAnimationFrame: () => {}
        },
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        data: full,
        dataById: byId,
        dailyItems,
        hijriDayBuckets: buckets,
        stateOverrides: {
          hijri: { year: 1448, month: 2, day: 6 },
          activeTab: "times"
        },
        coreHooks: {
          scheduleNextStationAlert: (now, stations) => { scheduleCalls.push({ now, count: stations.length }); },
          syncScheduleToServiceWorker: (now, stations, force) => { swMessages.push({ type: "SYNC_DIRECT", count: stations.length, force }); return {}; },
          syncAlertPrefsUI: () => {},
          renderWorshipTimes: () => {}
        }
      },
      async () => {
        ls.setItem(ALERT_PREFS_KEY, JSON.stringify({ enabled: false }));
        handleCrossTabStorageEvent({ key: ALERT_PREFS_KEY, storageArea: ls });
        while (rafQueue.length) rafQueue.shift()();
        await Promise.resolve();
        assert(scheduleCalls.length === 1 && scheduleCalls[0].count === 0, "Fix 1: cross-tab alertPrefs disable must immediately clear/reschedule nextStationAlertTimer with []");
        assert(swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE" && Array.isArray(m.schedule?.stations) && m.schedule.stations.length === 0), "Fix 1: cross-tab alertPrefs disable must sync empty schedule to SW");

        ls.setItem(ALERT_PREFS_KEY, JSON.stringify({ enabled: true, preAlertMinutes: 10 }));
        handleCrossTabStorageEvent({ key: ALERT_PREFS_KEY, storageArea: ls });
        while (rafQueue.length) rafQueue.shift()();
        await Promise.resolve();
        assert(scheduleCalls.length === 2 && scheduleCalls[1].count > 0, "Fix 1: cross-tab alertPrefs re-enable must reschedule nextStationAlertTimer with fresh core stations");
        assert(swMessages.some(m => m && m.type === "SYNC_DIRECT" && m.count > 0 && m.force === true), "Fix 1: cross-tab alertPrefs re-enable must force SW schedule sync");
      }
    );
  }

  // 2. invalidateWorshipCache clears state.stations so tracker/alerts never reuse stale stations
  withWorshipEnv(
    {
      calcSettings: { ...DEFAULT_CALC_SETTINGS },
      data: full,
      dataById: byId,
      dailyItems,
      hijriDayBuckets: buckets,
      stateOverrides: {
        hijri: { year: 1448, month: 2, day: 6 }
      }
    },
    () => {
      const built = buildWorshipStations(new Date("2026-07-21T09:00:00Z"));
      state.stations = built;
      state.stationsDayKey = "1448-02-06";
      invalidateWorshipCache();
      assert(state.stations.length === 0 && state.stationsDayKey === null, "Fix 2: invalidateWorshipCache must clear state.stations and state.stationsDayKey");
    }
  );

  // 3. Imsakiyah computeMonthlyTimetable honors passed hijriOffset; syncHijriRollover & cross-tab hijriOffset clear cache & refresh open modal
  {
    const ls = createMockStorage();
    const { doc } = createMockDocument({ page: "times", elements: ["hijriDateLabel", "hijriOffsetBadge", "hijriOffsetBtn", "snack", "snackMsg"] });
    const rafQueue = [];
    let cacheCleared = 0;
    let modalRefreshed = 0;
    withWorshipEnv(
      {
        globals: {
          document: doc,
          localStorage: ls,
          requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
          cancelAnimationFrame: () => {},
          setTimeout: () => 0,
          clearTimeout: () => {}
        },
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: {
          hijriOffset: 0,
          hijri: { year: 1447, month: 9, day: 10 },
          activeTab: "times",
          activeModal: { isMonthlyTimetable: true, year: 1447, month: 9 }
        },
        lazyHooks: {
          clearMonthlyTimetableCache: () => { cacheCleared++; clearMonthlyTimetableCache(); },
          renderMonthlyTimetableBody: () => { modalRefreshed++; }
        },
        coreHooks: {
          renderWorshipTimes: () => {}
        },
        cleanup() {
          clearMonthlyTimetableCache();
        }
      },
      () => {
        clearMonthlyTimetableCache();
        const refNow = new Date("2026-02-28T09:00:00Z");
        const t0 = computeMonthlyTimetable({ year: 1447, month: 9, coords: BAGHDAD_COORDS, calcSettings: DEFAULT_CALC_SETTINGS, timeZone: BAGHDAD_TZ, todayHijri: { year: 1447, month: 9, day: 10 }, hijriOffset: 0, now: refNow });
        const t2 = computeMonthlyTimetable({ year: 1447, month: 9, coords: BAGHDAD_COORDS, calcSettings: DEFAULT_CALC_SETTINGS, timeZone: BAGHDAD_TZ, todayHijri: { year: 1447, month: 9, day: 10 }, hijriOffset: 2, now: refNow });
        const day0 = Date.UTC(t0.rows[0].civil.year, t0.rows[0].civil.month - 1, t0.rows[0].civil.day);
        const day2 = Date.UTC(t2.rows[0].civil.year, t2.rows[0].civil.month - 1, t2.rows[0].civil.day);
        assert((day0 - day2) / 86400000 === 2, `Fix 3: computeMonthlyTimetable hijriOffset=2 must shift Gregorian dates by -2 days relative to offset=0 (got ${(day0 - day2) / 86400000})`);

        state.hijri = { year: 1447, month: 9, day: 1 };
        const rolled = syncHijriRollover(new Date("2026-03-10T09:00:00Z"));
        assert(rolled === true && cacheCleared >= 1 && modalRefreshed >= 1, "Fix 3: syncHijriRollover must clear monthly timetable cache and refresh open Imsakiyah modal");

        const prevCleared = cacheCleared;
        const prevRefreshed = modalRefreshed;
        ls.setItem(HIJRI_OFFSET_KEY, "1");
        handleCrossTabStorageEvent({ key: HIJRI_OFFSET_KEY, storageArea: ls });
        while (rafQueue.length) rafQueue.shift()();
        assert(cacheCleared > prevCleared && modalRefreshed > prevRefreshed, "Fix 3: cross-tab hijriOffset sync must clear monthly timetable cache and refresh open Imsakiyah modal");
      }
    );
  }

  // 4, 6, 7. Ramadan Sahar last-third parenting, default Asr/Isha window attachment, and item 461 non-leak into eve_deeds
  withWorshipEnv(
    {
      calcSettings: { ...DEFAULT_CALC_SETTINGS },
      data: full,
      dataById: byId,
      dailyItems,
      hijriDayBuckets: buckets,
      stateOverrides: {
        showShuruq: false,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {
      // Fix 4: Ramadan Sahar practices (140, 141, 142, 144, 145) stay parented to 'sahar' during entire last third
      const ramBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-03-10T21:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const lastThirdPlus10 = new Date(ramBase.sunnah.lastThirdOfTheNight.getTime() + 10 * 60000);
      state.hijri = { year: 1447, month: 9, day: 21 };
      invalidateWorshipCache();
      const ramStations = buildWorshipStations(lastThirdPlus10);
      const ramCore = worshipCache.coreStations || [];
      const ramSahar = ramCore.find(s => s.id === "sahar");
      assert(
        ramSahar && lastThirdPlus10 >= ramSahar.time && lastThirdPlus10 <= ramSahar.endTime,
        "Fix 4: Ramadan sahar core station must be active during lastThirdOfTheNight"
      );
      const ramById = new Map(ramStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [140, 141, 142, 144, 145]) {
        const st = ramById.get(id);
        assert(st && st.parentStationId === "sahar", `Fix 4: Ramadan last-third ID ${id} must parent to 'sahar' (got ${JSON.stringify(st?.parentStationId)})`);
      }

      // Fix 6: Default settings (showAsrFadila=false, showIshaOpt=false) do not shadow Asr/Isha windows
      const sumBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-06-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      state.hijri = { year: 1448, month: 1, day: 6 };
      const checkParentAt = (ts, ids, expected, label) => {
        invalidateWorshipCache();
        const sts = buildWorshipStations(ts);
        const map = new Map(sts.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
        for (const id of ids) {
          const st = map.get(id);
          assert(st && st.parentStationId === expected, `Fix 6 (${label}): ID ${id} expected '${expected}', got ${JSON.stringify(st?.parentStationId)}`);
        }
      };
      checkParentAt(new Date(sumBase.pt.dhuhr.getTime() + 20 * 60000), [3, 413, 438], "dhuhr", "dhuhr+20m");
      checkParentAt(new Date(sumBase.pt.asr.getTime() + 20 * 60000), [3, 413, 438], "asr", "asr+20m");
      checkParentAt(new Date(sumBase.pt.maghrib.getTime() + 20 * 60000), [3, 413, 438], "maghrib", "maghrib+20m");
      checkParentAt(new Date(sumBase.pt.isha.getTime() + 20 * 60000), [3, 413, 438], "isha", "isha+20m");
      checkParentAt(new Date(sumBase.pt.asr.getTime() - 2 * 60000), [408, 571, 572], "asr", "asr-2m pre-prayer");
      checkParentAt(new Date(sumBase.pt.isha.getTime() - 2 * 60000), [408, 571, 572], "isha", "isha-2m pre-prayer");

      // Fix 6b: Non-trigger asr/isha anchors & Dua al-Simat (ID 53) under default combined-prayer flags (Baghdad Friday 2026-06-26)
      const friBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-06-26T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      state.hijri = { year: 1448, month: 1, day: 11 }; // Friday 11 Muharram 1448
      const dhuhrPlus15 = new Date(friBase.pt.dhuhr.getTime() + 15 * 60000);
      invalidateWorshipCache();
      const friDhuhrStations = buildWorshipStations(dhuhrPlus15);
      const friDhuhrById = new Map(friDhuhrStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [37, 38, 52, 53]) {
        const st = friDhuhrById.get(id);
        const isActiveAtDhuhr = Boolean(st && st.time && st.endTime && dhuhrPlus15 >= st.time && dhuhrPlus15 <= st.endTime);
        assert(!isActiveAtDhuhr, `Fix 6b: Friday ID ${id} must be inactive at Dhuhr+15m under default settings (start=${st?.time?.toISOString()})`);
      }
      const st53 = friDhuhrById.get(53);
      assert(
        st53 &&
        Math.abs(st53.time.getTime() - (friBase.pt.sunset.getTime() - 60 * 60000)) <= 1000 &&
        Math.abs(st53.endTime.getTime() - friBase.pt.sunset.getTime()) <= 1000,
        `Fix 6b: ID 53 (Dua al-Simat) must span [sunset-60m, sunset] (got ${st53?.time?.toISOString()}..${st53?.endTime?.toISOString()})`
      );
      const asrPlus15 = new Date(friBase.pt.asr.getTime() + 15 * 60000);
      invalidateWorshipCache();
      const friAsrStations = buildWorshipStations(asrPlus15);
      const friAsrById = new Map(friAsrStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [37, 38, 52]) {
        const st = friAsrById.get(id);
        assert(st && asrPlus15 >= st.time && asrPlus15 <= st.endTime, `Fix 6b: Friday ID ${id} must be active at astronomical Asr+15m`);
      }
      const maghribPlus20 = new Date(friBase.pt.maghrib.getTime() + 20 * 60000);
      invalidateWorshipCache();
      const friMagStations = buildWorshipStations(maghribPlus20);
      const friMagById = new Map(friMagStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friMagById.get(id);
        const isActiveAtMag = Boolean(st && st.time && st.endTime && maghribPlus20 >= st.time && maghribPlus20 <= st.endTime);
        assert(!isActiveAtMag, `Fix 6b: Bedtime ID ${id} must be inactive at Maghrib+20m under default settings`);
      }
      const ishaPlus20 = new Date(friBase.pt.isha.getTime() + 20 * 60000);
      invalidateWorshipCache();
      const friIshaStations = buildWorshipStations(ishaPlus20);
      const friIshaById = new Map(friIshaStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
      for (const id of [444, 558, 559, 560, 561, 675, 696]) {
        const st = friIshaById.get(id);
        assert(st && st.untimed === true && st.parentStationId === "anytime_daily", `Fix 6b: Bedtime ID ${id} must live in أعمال اليوم (anytime_daily), not isha`);
      }

      // Fix 7: Upstream eve_deeds stays empty on ordinary nights while IDs 461 and 562 live in anytime_daily (أعمال اليوم)
      const ordBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const afterMid = new Date(ordBase.sunnah.middleOfTheNight.getTime() + 30 * 60000);
      state.hijri = { year: 1448, month: 2, day: 7 };
      invalidateWorshipCache();
      const ordStations = buildWorshipStations(afterMid);
      const st461 = ordStations.find(s => s.rawItem && s.rawItem.id === 461);
      assert(st461 && st461.parentStationId !== "eve_deeds" && st461.parentStationId === "anytime_daily", `Fix 7: ordinary post-midnight item 461 must live in 'anytime_daily', not 'eve_deeds' (got ${JSON.stringify(st461?.parentStationId)})`);
      const eveList = worshipCache.groupedMafatih?.get("eve_deeds") || [];
      assert(eveList.length === 0, `Fix 7: occasion-only eve_deeds must remain empty on an ordinary night (found ${eveList.length} items)`);

      const filteredWithLayl = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true }
      );
      assert(!filteredWithLayl.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: eve_deeds must stay hidden on an ordinary night when nightPrayer is true");
      assert(!filteredWithLayl.coreStations.some(s => s.id === "sahar"), "Fix 7: empty sahar must stay hidden on an ordinary night");
      const anytimeWithLaylIds = new Set((filteredWithLayl.anytimeDeeds || []).map(d => d.rawItem?.id));
      assert(anytimeWithLaylIds.has(461) && anytimeWithLaylIds.has(562), "Fix 7: IDs 461 and 562 must appear in anytimeDeeds (أعمال اليوم)");

      const filteredNoAdhkar = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, adhkar: false }
      );
      assert(!filteredNoAdhkar.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: eve_deeds must stay hidden when adhkar is false");

      const baghdadNocturnalCases = [
        { label: "2026-03-05T17:00:00Z", date: new Date("2026-03-05T17:00:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-03-05T21:30:00Z", date: new Date("2026-03-05T21:30:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-03-06T00:30:00Z", date: new Date("2026-03-06T00:30:00Z"), hijri: { year: 1447, month: 9, day: 16 } },
        { label: "2026-07-21 post-midnight", date: afterMid, hijri: { year: 1448, month: 2, day: 7 } }
      ];
      for (const tc of baghdadNocturnalCases) {
        state.hijri = tc.hijri;
        invalidateWorshipCache();
        buildWorshipStations(tc.date);
        const filteredDef = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations,
          worshipCache.groupedMafatih,
          worshipCache.anytimeDeeds,
          WorshipSchedule.DEFAULT_TIMER_FILTERS
        );
        const visibleCoreIdSet = new Set(filteredDef.coreStations.map(s => s.id));
        const visibleDeedIds = new Set();
        filteredDef.groupedMafatih.forEach((deeds, stId) => {
          assert(visibleCoreIdSet.has(stId), `Fix 7 (${tc.label}): groupedMafatih key '${stId}' must exist in filtered.coreStations`);
          for (const d of deeds) {
            if (d?.rawItem?.id != null) visibleDeedIds.add(d.rawItem.id);
          }
        });
        const anytimeIds = new Set(filteredDef.anytimeDeeds.map(d => d?.rawItem?.id));
        assert(anytimeIds.has(461), `Fix 7 (${tc.label}): ID 461 must appear in أعمال اليوم (anytimeDeeds) under DEFAULT_TIMER_FILTERS`);
        assert(anytimeIds.has(562), `Fix 7 (${tc.label}): ID 562 must appear in أعمال اليوم (anytimeDeeds) under DEFAULT_TIMER_FILTERS`);
        for (const hiddenId of [364, 365, 445, 578, 446]) {
          assert(
            !visibleDeedIds.has(hiddenId) && !anytimeIds.has(hiddenId),
            `Fix 7 (${tc.label}): hidden night-prayer/nafila ID ${hiddenId} must not appear under DEFAULT_TIMER_FILTERS`
          );
        }
        // Zero orphaned groupedMafatih keys across all combinations of nightPrayer, nawafil, taqibat, adhkar
        for (const nightPrayer of [false, true]) {
          for (const nawafil of [false, true]) {
            for (const taqibat of [false, true]) {
              for (const adhkar of [false, true]) {
                const combo = WorshipSchedule.filterWorshipSchedule(
                  worshipCache.coreStations,
                  worshipCache.groupedMafatih,
                  worshipCache.anytimeDeeds,
                  { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer, nawafil, taqibat, adhkar }
                );
                const comboCoreIds = new Set(combo.coreStations.map(s => s.id));
                for (const stId of combo.groupedMafatih.keys()) {
                  assert(
                    comboCoreIds.has(stId),
                    `Fix 7 (${tc.label}): orphaned groupedMafatih key '${stId}' for filters ${JSON.stringify({ nightPrayer, nawafil, taqibat, adhkar })}`
                  );
                }
              }
            }
          }
        }
      }
    }
  );

  // 5. High-latitude recommended rule uses TwilightAngle above 48° (preserving finite Fajr, ishaToMid >= 30m, smooth transitions <= 5m)
  {
    assert(
      AstroEngine.HighLatitudeRule.recommended({ latitude: 51.5074 }) === AstroEngine.HighLatitudeRule.TwilightAngle &&
      AstroEngine.HighLatitudeRule.recommended(59.9139) === AstroEngine.HighLatitudeRule.TwilightAngle &&
      AstroEngine.HighLatitudeRule.recommended({ latitude: 48.0 }) === AstroEngine.HighLatitudeRule.MiddleOfTheNight &&
      AstroEngine.HighLatitudeRule.recommended(33.3152) === AstroEngine.HighLatitudeRule.MiddleOfTheNight,
      "Fix 5: HighLatitudeRule.recommended must return TwilightAngle above 48° and MiddleOfTheNight at <= 48°"
    );

    const solsticeCases = [
      { name: "London 2026-06-21", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 6, day: 21 } },
      { name: "Berlin 2026-06-21", lat: 52.52, lng: 13.405, tz: "Europe/Berlin", civil: { year: 2026, month: 6, day: 21 } },
      { name: "Oslo 2026-06-21", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo", civil: { year: 2026, month: 6, day: 21 } },
      { name: "Stockholm 2026-06-21", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm", civil: { year: 2026, month: 6, day: 21 } }
    ];
    for (const tc of solsticeCases) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        tc.civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      const expectedMid = Math.trunc(s.pt.sunset.getTime() + (s.nextFajr.getTime() - s.pt.sunset.getTime()) / 2);
      const ishaToMidMin = (s.sunnah.middleOfTheNight.getTime() - s.pt.isha.getTime()) / 60000;
      assert(
        s.sunnah.middleOfTheNight.getTime() === expectedMid && ishaToMidMin >= 30,
        `Fix 5 (${tc.name}): TwilightAngle summer solstice must keep ishaToMid >= 30m (got ${ishaToMidMin.toFixed(1)}m)`
      );
    }

    const finiteFajrCases = [
      { name: "Paris 2026-05-15", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris", civil: { year: 2026, month: 5, day: 15 } },
      { name: "London 2026-05-15", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 5, day: 15 } },
      { name: "Berlin 2026-05-15", lat: 52.52, lng: 13.405, tz: "Europe/Berlin", civil: { year: 2026, month: 5, day: 15 } },
      { name: "Oslo 2026-04-10", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo", civil: { year: 2026, month: 4, day: 10 } }
    ];
    for (const tc of finiteFajrCases) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        tc.civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      const dayStart = Date.UTC(tc.civil.year, tc.civil.month - 1, tc.civil.day);
      const astroFajrH = AstroEngine.solveAltitudeUtcHours(tc.civil.year, tc.civil.month, tc.civil.day, tc.lat, tc.lng, -16, true);
      const astroFajrMs = Math.trunc(dayStart + astroFajrH * 3600000);
      assert(
        Number.isFinite(astroFajrH) && Math.abs(s.pt.fajr.getTime() - astroFajrMs) <= 1000,
        `Fix 5 (${tc.name}): finite astronomical 16-deg Fajr must be preserved (expected ${new Date(astroFajrMs).toISOString()}, got ${s.pt.fajr.toISOString()})`
      );
    }

    for (const city of [
      { name: "Paris", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
      { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
      { name: "Berlin", lat: 52.52, lng: 13.405, tz: "Europe/Berlin" }
    ]) {
      let prevFajrTod = null;
      let prevIshaTod = null;
      let maxJump = 0;
      for (let d = 0; d < 365; d++) {
        const dt = new Date(Date.UTC(2026, 0, 1 + d));
        const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
        const base = Date.UTC(civil.year, civil.month - 1, civil.day);
        const s = AstroEngine.computeDaySchedule(
          { lat: city.lat, lng: city.lng },
          civil,
          { method: "Jafari", highLatitudeRule: "recommended" },
          { timeZone: city.tz }
        );
        const fajrTod = (s.pt.fajr.getTime() - base) / 60000;
        const ishaTod = (s.pt.isha.getTime() - base) / 60000;
        if (prevFajrTod !== null) {
          maxJump = Math.max(maxJump, Math.abs(fajrTod - prevFajrTod), Math.abs(ishaTod - prevIshaTod));
        }
        prevFajrTod = fajrTod;
        prevIshaTod = ishaTod;
      }
      assert(
        maxJump <= 5,
        `Fix 5 (${city.name}): day-over-day TwilightAngle Fajr/Isha transition must stay <= 5m (got ${maxJump.toFixed(2)}m)`
      );
    }
  }

  // 8. Ramadan next-day & pre-Fajr Sahar alerts align with lastThirdOfTheNight (Najaf 1447) + month boundaries
  {
    const { buildSwSchedulePayload } = await import("../../assets/js/alert-sync.js");
    const NAJAF_COORDS = { lat: 32.0, lng: 44.336 };
    const NAJAF_TZ = "Asia/Baghdad";
    const alertPrefs = { enabled: true, extraStations: true, preAlertMinutes: 0 };
    withMockEnv(
      {
        state: {
          coords: { ...NAJAF_COORDS },
          location: { lat: NAJAF_COORDS.lat, lng: NAJAF_COORDS.lng, cityAr: "النجف الأشرف", countryAr: "العراق", tz: NAJAF_TZ, source: "manual" },
          cityTimeZone: NAJAF_TZ,
          calcSettings: { ...DEFAULT_CALC_SETTINGS },
          alertPrefs,
          hijriOffset: 0,
          data: full,
          dataById: byId,
          dailyItems,
          hijriDayBuckets: buckets
        },
        stateKeys: ["hijri", "hijriOffset"],
        cleanup() {
          invalidateWorshipCache();
        }
      },
      () => {
        const getPayloadFor = (isoStr, hijri, offset = 0) => {
          state.hijri = hijri;
          state.hijriOffset = offset;
          invalidateWorshipCache();
          const now = new Date(isoStr);
          const stations = buildWorshipStations(now);
          const core = worshipCache.coreStations || stations.filter(s => s && s.isCore);
          return buildSwSchedulePayload(now, core);
        };

        // 11 Ramadan 1447 (2026-02-28) pre-Fajr & daytime: both 2026-02-28-sahar and 2026-03-01-sahar align with lastThirdOfTheNight (< 2m day-over-day delta)
        const baseFeb28 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 2, day: 28 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const baseMar01 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 3, day: 1 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const preFajrPayload = getPayloadFor("2026-02-28T00:30:00+03:00", { year: 1447, month: 9, day: 11 });
        const sahar28 = preFajrPayload.stations.find(s => s.tag === "2026-02-28-sahar");
        const sahar01 = preFajrPayload.stations.find(s => s.tag === "2026-03-01-sahar");
        assert(
          sahar28 && Math.abs(sahar28.timeMs - baseFeb28.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          `Fix 8: 2026-02-28-sahar must align with lastThirdOfTheNight (expected ${baseFeb28.sunnah.lastThirdOfTheNight.toISOString()}, got ${sahar28 ? new Date(sahar28.timeMs).toISOString() : "missing"})`
        );
        assert(
          sahar01 && Math.abs(sahar01.timeMs - baseMar01.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          `Fix 8: 2026-03-01-sahar must align with lastThirdOfTheNight (expected ${baseMar01.sunnah.lastThirdOfTheNight.toISOString()}, got ${sahar01 ? new Date(sahar01.timeMs).toISOString() : "missing"})`
        );
        const dayOverDayDeltaMin = Math.abs((sahar01.timeMs - sahar28.timeMs) - 86400000) / 60000;
        assert(
          dayOverDayDeltaMin < 2,
          `Fix 8: 2026-02-28-sahar -> 2026-03-01-sahar day-over-day delta must be < 2m (got ${dayOverDayDeltaMin.toFixed(2)}m)`
        );

        // Boundary 1: 29 Sha'ban 1447 (2026-02-17) evening is 1 Ramadan night -> 2026-02-17-sahar aligns with lastThirdOfTheNight
        const baseFeb17 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 2, day: 17 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const shaban29Payload = getPayloadFor("2026-02-17T01:00:00+03:00", { year: 1447, month: 8, day: 29 });
        const saharRam1 = shaban29Payload.stations.find(s => s.tag === "2026-02-17-sahar");
        assert(
          saharRam1 && Math.abs(saharRam1.timeMs - baseFeb17.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          `Fix 8: 29 Sha'ban -> 1 Ramadan boundary (2026-02-17-sahar) must align with lastThirdOfTheNight`
        );

        // Boundary 2: 29 Ramadan -> 30 Ramadan (2026-03-18-sahar = lastThird) vs 30 Ramadan -> 1 Shawwal (2026-03-19-sahar = nextFajr - 45m)
        const baseMar18 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 3, day: 18 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const baseMar19 = PrayerTiming.computePrayerTimes(NAJAF_COORDS, { year: 2026, month: 3, day: 19 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: NAJAF_TZ });
        const ram29Payload = getPayloadFor("2026-03-18T12:00:00+03:00", { year: 1447, month: 9, day: 29 });
        const saharRam30 = ram29Payload.stations.find(s => s.tag === "2026-03-18-sahar");
        const saharShawwal1 = ram29Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        assert(
          saharRam30 && Math.abs(saharRam30.timeMs - baseMar18.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
          "Fix 8: 29 Ramadan -> 30 Ramadan (2026-03-18-sahar) must align with lastThirdOfTheNight"
        );
        assert(
          saharShawwal1 && Math.abs(saharShawwal1.timeMs - (baseMar19.nextFajr.getTime() - 45 * 60000)) <= 1000,
          "Fix 8: 30 Ramadan -> 1 Shawwal (2026-03-19-sahar) must return to fajr - 45m"
        );

        // hijriOffset = +1 on 2026-03-18 shifts that night to 1 Shawwal -> fajr - 45m
        const offsetPayload = getPayloadFor("2026-03-18T01:00:00+03:00", { year: 1447, month: 9, day: 30 }, 1);
        const saharOffsetShawwal = offsetPayload.stations.find(s => s.tag === "2026-03-18-sahar");
        assert(
          saharOffsetShawwal && Math.abs(saharOffsetShawwal.timeMs - (baseMar18.nextFajr.getTime() - 45 * 60000)) <= 1000,
          "Fix 8: hijriOffset=+1 on 2026-03-18 must shift night to 1 Shawwal (fajr - 45m)"
        );

        // Fix 8b: Daytime (12:00+03:00) UI stations & SW payload on Ramadan boundaries match after-Maghrib Sahar within 1s
        const dayShaban29Payload = getPayloadFor("2026-02-17T12:00:00+03:00", { year: 1447, month: 8, day: 29 }, 0);
        const eveShaban29Payload = getPayloadFor("2026-02-17T19:00:00+03:00", { year: 1447, month: 8, day: 29 }, 0);
        const daySaharRam1 = dayShaban29Payload.stations.find(s => s.tag === "2026-02-17-sahar");
        const eveSaharRam1 = eveShaban29Payload.stations.find(s => s.tag === "2026-02-17-sahar");
        assert(
          daySaharRam1 && eveSaharRam1 && Math.abs(daySaharRam1.timeMs - eveSaharRam1.timeMs) <= 1000,
          `Fix 8b: Daytime 29 Sha'ban Sahar must match after-Maghrib Sahar (day=${daySaharRam1?.timeMs}, eve=${eveSaharRam1?.timeMs})`
        );

        const dayRam30Payload = getPayloadFor("2026-03-19T12:00:00+03:00", { year: 1447, month: 9, day: 30 }, 0);
        const eveRam30Payload = getPayloadFor("2026-03-19T19:00:00+03:00", { year: 1447, month: 9, day: 30 }, 0);
        const daySaharShw1 = dayRam30Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        const eveSaharShw1 = eveRam30Payload.stations.find(s => s.tag === "2026-03-19-sahar");
        assert(
          daySaharShw1 && eveSaharShw1 &&
          Math.abs(daySaharShw1.timeMs - eveSaharShw1.timeMs) <= 1000 &&
          Math.abs(daySaharShw1.timeMs - (baseMar19.nextFajr.getTime() - 45 * 60000)) <= 1000,
          `Fix 8b: Daytime 30 Ramadan Sahar must match after-Maghrib Shawwal Sahar (day=${daySaharShw1?.timeMs}, eve=${eveSaharShw1?.timeMs})`
        );
      }
    );
  }

  // 9. Lazy-load alert-sync.js in times.js coreHooks + empty-station short-circuit
  {
    const swMessages = [];
    const { doc } = createMockDocument({ page: "times", elements: ["snack", "snackMsg", "a11yStatus"] });
    const ls = createMockStorage();
    await withWorshipEnv(
      {
        globalKeys: ["document", "window", "localStorage", "Notification", "navigator", "setTimeout", "clearTimeout"],
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        data: full,
        dataById: byId,
        dailyItems,
        hijriDayBuckets: buckets,
        stateOverrides: {
          alertPrefs: { enabled: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, preAlertMinutes: 0 },
          hijri: { year: 1447, month: 9, day: 11 },
          hijriOffset: 0
        }
      },
      async () => {
        await import("../../assets/js/pages/times.js");
        const swReg = { active: { postMessage(msg) { swMessages.push(msg); } } };
        globalThis.document = doc;
        globalThis.localStorage = ls;
        installMockNotification({ permission: "granted", href: "https://amli.local/" });
        Object.defineProperty(globalThis, "navigator", {
          configurable: true,
          value: { serviceWorker: { controller: swReg.active, ready: Promise.resolve(swReg), getRegistration: () => Promise.resolve(swReg) } }
        });
        await withMockEnv(
          {
            lazyHooks: {
              checkStationNotifications: undefined,
              scheduleNextStationAlert: undefined,
              syncScheduleToServiceWorker: undefined
            },
            cleanup() {
              coreHooks.scheduleNextStationAlert?.(new Date(), [], []);
            }
          },
          async () => {
          const emptyRes = coreHooks.scheduleNextStationAlert(new Date(), []);
          assert(emptyRes === null, `Fix 9: empty-station scheduleNextStationAlert must return null synchronously without loading (got ${typeof emptyRes})`);
          assert(lazyHooks.scheduleNextStationAlert === undefined, "Fix 9: empty-station call must not load alert-sync.js");

          const syncPromise = triggerBackgroundAlertSync({ now: new Date("2026-02-28T09:00:00Z"), force: true });
          const payload = await syncPromise;
          assert(
            payload && Array.isArray(payload.stations) && payload.stations.length > 0 && swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE"),
            "Fix 9: triggerBackgroundAlertSync must lazy-load alert-sync.js through times.js coreHooks wrapper and post SYNC_PRAYER_SCHEDULE"
          );
          }
        );
      }
    );
  }

  // 10. setHijriOffset forces SW sync on non-times pages & preSig keys on state.hijriOffset
  {
    const { syncScheduleToServiceWorker } = await import("../../assets/js/alert-sync.js");
    const RIYADH_COORDS = { lat: 24.7136, lng: 46.6753 };
    const RIYADH_TZ = "Asia/Riyadh";
    const swMessages = [];
    const { doc } = createMockDocument({ page: "settings", elements: ["hijriDateLabel", "hijriOffsetBadge", "snack", "snackMsg", "a11yStatus"] });
    const ls = createMockStorage();
    await withMockEnv(
      {
        globalKeys: ["document", "window", "localStorage", "Notification", "navigator"],
        state: {
          activeTab: "settings",
          coords: { ...RIYADH_COORDS },
          location: { lat: RIYADH_COORDS.lat, lng: RIYADH_COORDS.lng, cityAr: "الرياض", countryAr: "السعودية", tz: RIYADH_TZ, source: "manual" },
          cityTimeZone: RIYADH_TZ,
          calcSettings: { ...DEFAULT_CALC_SETTINGS },
          alertPrefs: { enabled: true, extraStations: true, fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, preAlertMinutes: 0 },
          hijri: { year: 1447, month: 8, day: 28 },
          hijriOffset: -1,
          data: full,
          dataById: byId,
          dailyItems,
          hijriDayBuckets: buckets
        },
        cleanup() {
          invalidateWorshipCache();
          try { dismissToast(); } catch {}
        }
      },
      async () => {
        const swReg = { active: { postMessage(msg) { swMessages.push(msg); } } };
        globalThis.document = doc;
        globalThis.localStorage = ls;
        installMockNotification({ permission: "granted", href: "https://amli.local/settings.html" });
        Object.defineProperty(globalThis, "navigator", {
          configurable: true,
          value: { serviceWorker: { controller: swReg.active, ready: Promise.resolve(swReg), getRegistration: () => Promise.resolve(swReg) } }
        });
        await withMockEnv(
          {
            coreHooks: { renderWorshipTimes: undefined }
          },
          async () => {
          setHijriOffset(0);
          await new Promise(r => setTimeout(r, 15));
          assert(
            swMessages.some(m => m && m.type === "SYNC_PRAYER_SCHEDULE"),
            "Fix 10: setHijriOffset must trigger forced SYNC_PRAYER_SCHEDULE even when renderWorshipTimes is unset"
          );

          // Unforced syncScheduleToServiceWorker must rebuild nextDayAlerts when state.hijriOffset changes
          const ref = new Date("2026-02-16T12:00:00+03:00");
          const baseFeb17 = PrayerTiming.computePrayerTimes(RIYADH_COORDS, { year: 2026, month: 2, day: 17 }, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: RIYADH_TZ });
          state.hijriOffset = -1;
          state.hijri = { year: 1447, month: 8, day: 27 };
          invalidateWorshipCache();
          const st1 = buildWorshipStations(ref).filter(s => s && s.isCore);
          const p1 = syncScheduleToServiceWorker(ref, st1, true);
          const saharBefore = p1.stations.find(s => s.tag === "2026-02-17-sahar");

          state.hijriOffset = 0;
          state.hijri = { year: 1447, month: 8, day: 28 };
          const p2 = syncScheduleToServiceWorker(ref, st1, false);
          const saharAfter = p2.stations.find(s => s.tag === "2026-02-17-sahar");
          assert(
            saharBefore && saharAfter &&
            saharBefore.timeMs !== saharAfter.timeMs &&
            Math.abs(saharAfter.timeMs - baseFeb17.sunnah.lastThirdOfTheNight.getTime()) <= 1000,
            `Fix 10: unforced syncScheduleToServiceWorker must invalidate preSig on hijriOffset change and rebuild 2026-02-17-sahar (before=${saharBefore?.timeMs}, after=${saharAfter?.timeMs})`
          );
          }
        );
      }
    );
  }

  // 11. Active reader dateKey refreshes on foreground rollover, setHijriOffset, cross-tab HIJRI_OFFSET_KEY, live #readerCompleteBtn.onclick, and mid-fetch openItemReader rollover
  {
    const { openItemReader, refreshActiveReaderOnVisible } = await import("../../assets/js/reader.js");
    const ls = createMockStorage();
    const { doc, byId } = createMockDocument({
      page: "aml",
      elements: [
        ["readerView", "section", { hidden: false }],
        ["readerTitle", "h1"],
        ["readerBody", "div"],
        ["readerGuideBtn", "button"],
        ["readerGuideTitle", "h2"],
        ["readerGuideBody", "div"],
        ["readerSaveBtn", "button"],
        ["readerAutoScrollBtn", "button"],
        ["readerScrollTopBtn", "button"],
        ["hijriDateLabel", "span"],
        ["hijriOffsetBadge", "span"],
        ["snack", "div"],
        ["snackMsg", "span"],
        ["a11yStatus", "div"]
      ]
    });
    const readerBody = byId.get("readerBody");
    const completeBtn = doc.createElement("button");
    completeBtn.id = "readerCompleteBtn";
    completeBtn.setAttribute("id", "readerCompleteBtn");
    const origBodyQs = readerBody.querySelector.bind(readerBody);
    readerBody.querySelector = sel => {
      if (sel === "#readerCompleteBtn" && String(readerBody.innerHTML || "").includes('id="readerCompleteBtn"')) {
        return completeBtn;
      }
      return origBodyQs(sel);
    };
    const origDocQs = doc.querySelector.bind(doc);
    doc.querySelector = sel => {
      if (sel === "#readerCompleteBtn" && String(readerBody.innerHTML || "").includes('id="readerCompleteBtn"')) {
        return completeBtn;
      }
      return origDocQs(sel);
    };
    const rafQueue = [];
    const sampleItem = {
      id: 9901,
      title: "دعاء تجريبي",
      main: "أدعية يومية",
      arabic_text: "اللهم صل على محمد وآل محمد",
      guide: { steps: ["اقرأ الدعاء"] }
    };

    await withWorshipEnv(
      {
        globals: {
          document: doc,
          localStorage: ls,
          window: { location: { search: "?id=9901&from=times", pathname: "/aml.html", href: "https://amli.local/aml.html?id=9901&from=times" } },
          location: { search: "?id=9901&from=times", pathname: "/aml.html", href: "https://amli.local/aml.html?id=9901&from=times" },
          requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
          cancelAnimationFrame: () => {},
          setTimeout: () => 0,
          clearTimeout: () => {}
        },
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        stateOverrides: {
          activeTab: "aml",
          hijriOffset: 0,
          hijri: { year: 1447, month: 10, day: 1 },
          viewHijri: { year: 1447, month: 10, day: 1 },
          selectedDay: { year: 1447, month: 10, day: 1 },
          progressStore: {},
          activeReader: null
        },
        lazyHooks: {
          refreshActiveReaderOnVisible
        },
        coreHooks: {
          renderWorshipTimes: () => {},
          isItemInAnyCollection: () => false,
          getItemReadingTextLength: () => 0,
          recordReadingProgress: () => {},
          getSavedReadingProgress: () => null,
          normalizeReaderAutoScrollSpeed: v => v || 1,
          isWakeLockSupported: () => false,
          getAccordionItems: () => [],
          buildAccordionHtml: () => "",
          buildModalProgressBarHtml: () => "",
          renderProvenanceHtml: () => ""
        },
        cleanup() {
          state.activeReader = null;
          try { dismissToast(); } catch {}
        }
      },
      async () => {
        await openItemReader(sampleItem, { dateObj: state.hijri });
        assert(state.activeReader?.dateKey === "1447-10-01", `Fix 11: initial reader dateKey must be 1447-10-01 (got ${state.activeReader?.dateKey})`);
        assert(typeof completeBtn.onclick === "function", "Fix 11: #readerCompleteBtn.onclick must be bound when opened with from=times");

        // 11a. Foreground syncHijriRollover refreshes active reader dateKey
        const rolled = syncHijriRollover(new Date("2026-03-22T12:00:00+03:00"));
        const rolledKey = getHijriDateKey(state.hijri);
        assert(rolled === true && state.activeReader?.dateKey === rolledKey, `Fix 11a: foreground syncHijriRollover must refresh state.activeReader.dateKey to ${rolledKey} (got ${state.activeReader?.dateKey})`);

        // 11b. In-page setHijriOffset refreshes active reader dateKey
        setHijriOffset(1);
        const offsetKey = getHijriDateKey(state.hijri);
        assert(state.activeReader?.dateKey === offsetKey, `Fix 11b: setHijriOffset(1) must refresh state.activeReader.dateKey to ${offsetKey} (got ${state.activeReader?.dateKey})`);

        // 11c. Cross-tab HIJRI_OFFSET_KEY storage event refreshes active reader dateKey
        ls.setItem(HIJRI_OFFSET_KEY, "-1");
        handleCrossTabStorageEvent({ key: HIJRI_OFFSET_KEY, storageArea: ls });
        while (rafQueue.length) rafQueue.shift()();
        const crossTabKey = getHijriDateKey(state.hijri);
        assert(state.activeReader?.dateKey === crossTabKey, `Fix 11c: cross-tab HIJRI_OFFSET_KEY sync must refresh state.activeReader.dateKey to ${crossTabKey} (got ${state.activeReader?.dateKey})`);

        // 11d. #readerCompleteBtn.onclick resolves live dateKey from state.hijri even without re-render
        const staleKey = state.activeReader.dateKey;
        state.hijri = { year: 1447, month: 10, day: 15 };
        completeBtn.onclick();
        assert(state.activeReader?.dateKey === "1447-10-15", `Fix 11d: #readerCompleteBtn.onclick must sync state.activeReader.dateKey to live 1447-10-15 (got ${state.activeReader?.dateKey})`);
        assert(getItemProgress("1447-10-15", "m-9901").done === true, "Fix 11d: #readerCompleteBtn.onclick must write done=true to live dateKey 1447-10-15");
        assert(getItemProgress(staleKey, "m-9901").done === false, `Fix 11d: #readerCompleteBtn.onclick must NOT write completion to stale dateKey ${staleKey}`);

        // 11e. openItemReader computes fresh dateKey if state.hijri changes while fetchItemDetail is pending
        const asyncItem = { id: 9902, title: "دعاء غير متزامن", main: "أدعية يومية" };
        state.hijri = { year: 1447, month: 10, day: 16 };
        let resolveDetail;
        const pendingDetail = new Promise(res => { resolveDetail = res; });
        const savedFetchDetail = coreHooks.fetchItemDetail;
        try {
          coreHooks.fetchItemDetail = () => pendingDetail;
          const openPromise = openItemReader(asyncItem, { dateObj: state.hijri });
          state.hijri = { year: 1447, month: 10, day: 17 };
          resolveDetail({ id: 9902, arabic_text: "نص الدعاء", guide: { steps: ["خطوة"] } });
          await openPromise;
          assert(state.activeReader?.dateKey === "1447-10-17", `Fix 11e: openItemReader must compute fresh dateKey 1447-10-17 when state.hijri rolls over during fetchItemDetail (got ${state.activeReader?.dateKey})`);
        } finally {
          coreHooks.fetchItemDetail = savedFetchDetail;
        }
      }
    );
  }

  // 12. nafila_dhuhr.endTime aligns with dhuhr.endTime (10-minute Asr reserve window before sunset)
  withWorshipEnv(
    {
      calcSettings: { ...DEFAULT_CALC_SETTINGS },
      data: full,
      dataById: byId,
      dailyItems,
      hijriDayBuckets: buckets,
      stateOverrides: {
        timerFilters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true },
        hijri: { year: 1447, month: 12, day: 29 }
      }
    },
    () => {
      const baghJune15 = PrayerTiming.computePrayerTimes(
        BAGHDAD_COORDS,
        { year: 2026, month: 6, day: 15 },
        PrayerTiming.DEFAULT_TIMING_SETTINGS,
        { timeZone: BAGHDAD_TZ }
      );
      const sunsetMinus5 = new Date(baghJune15.pt.sunset.getTime() - 5 * 60000);
      invalidateWorshipCache();
      buildWorshipStations(sunsetMinus5);
      const core = worshipCache.coreStations || [];
      const nafilaDhuhr = core.find(s => s.id === "nafila_dhuhr");
      const dhuhr = core.find(s => s.id === "dhuhr");
      assert(
        Boolean(nafilaDhuhr && dhuhr) &&
        nafilaDhuhr.endTime.getTime() === dhuhr.endTime.getTime() &&
        baghJune15.pt.sunset.getTime() - nafilaDhuhr.endTime.getTime() === 10 * 60000,
        `Fix 12: nafila_dhuhr.endTime must equal dhuhr.endTime (10m before sunset), got nafila_dhuhr=${nafilaDhuhr?.endTime?.toISOString()} vs dhuhr=${dhuhr?.endTime?.toISOString()}`
      );
      const filtered = WorshipSchedule.filterWorshipSchedule(
        core,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        state.timerFilters
      );
      const parts = WorshipSchedule.partitionStations(sunsetMinus5, filtered.coreStations);
      assert(
        parts.endedFixed.some(s => s.id === "nafila_dhuhr") &&
        !parts.activeNow.some(s => s.id === "nafila_dhuhr") &&
        parts.endedFixed.some(s => s.id === "dhuhr"),
        "Fix 12: at sunset minus 5m with nawafil enabled, partitionStations must place nafila_dhuhr and dhuhr in endedFixed (not activeNow)"
      );
    }
  );

  // 13. Hero station filter passes worshipCache.groupedMafatih (Ramadan sahar visible, eve_deeds excluded, non-Ramadan empty sahar hidden)
  {
    const timesSrc = readText("assets/js/pages/times.js");
    const heroFnMatch = timesSrc.match(/function updateHeroClock\([\s\S]*?\n\}/);
    assert(
      Boolean(heroFnMatch) &&
      heroFnMatch[0].includes("WorshipSchedule.filterWorshipSchedule(stations, worshipCache.groupedMafatih || null, [], state.timerFilters)") &&
      !heroFnMatch[0].includes("filterWorshipSchedule(stations, null,") &&
      !heroFnMatch[0].includes("new Map()"),
      "Fix 13: times.js updateHeroClock must pass worshipCache.groupedMafatih || null (not null or new Map()) to WorshipSchedule.filterWorshipSchedule"
    );

    const NAJAF_COORDS = { lat: 32.0, lng: 44.336 };
    const NAJAF_TZ = "Asia/Baghdad";
    withMockEnv(
      {
        state: {
          coords: { ...NAJAF_COORDS },
          location: { lat: NAJAF_COORDS.lat, lng: NAJAF_COORDS.lng, cityAr: "النجف الأشرف", countryAr: "العراق", tz: NAJAF_TZ, source: "manual" },
          cityTimeZone: NAJAF_TZ,
          calcSettings: { ...DEFAULT_CALC_SETTINGS },
          hijriOffset: 0,
          timerFilters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS },
          data: full,
          dataById: byId,
          dailyItems,
          hijriDayBuckets: buckets
        },
        stateKeys: ["hijri"],
        cleanup() {
          invalidateWorshipCache();
        }
      },
      () => {
        // 19 Ramadan 1447 night in Najaf: sahar has deeds and must remain Hero-eligible; eve_deeds stays heroEligible === false
        state.hijri = { year: 1447, month: 9, day: 19 };
        invalidateWorshipCache();
        const ramNight = new Date("2026-03-08T22:00:00+03:00");
        buildWorshipStations(ramNight);
        const ramCore = worshipCache.coreStations || [];
        const heroRes1 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        const heroRes2 = WorshipSchedule.filterWorshipSchedule(ramCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(heroRes1 === heroRes2, "Fix 13: repeated Hero filterWorshipSchedule calls with worshipCache.groupedMafatih || null must hit cache");
        const ramSahar = heroRes1.coreStations.find(s => s.id === "sahar");
        assert(
          Boolean(ramSahar) && ramSahar.heroEligible !== false,
          "Fix 13: Ramadan 19 night Hero filter with worshipCache.groupedMafatih must retain Hero-eligible sahar station"
        );
        const ramEve = heroRes1.coreStations.find(s => s.id === "eve_deeds");
        assert(
          !ramEve || ramEve.heroEligible === false,
          "Fix 13: eve_deeds must remain excluded from Hero countdown (heroEligible === false)"
        );

        // Non-Ramadan night (15 Shawwal 1447): empty sahar must remain hidden
        state.hijri = { year: 1447, month: 10, day: 15 };
        invalidateWorshipCache();
        const shwNight = new Date("2026-04-03T22:00:00+03:00");
        buildWorshipStations(shwNight);
        const shwCore = worshipCache.coreStations || [];
        const shwHero = WorshipSchedule.filterWorshipSchedule(shwCore, worshipCache.groupedMafatih || null, [], state.timerFilters);
        assert(
          !shwHero.coreStations.some(s => s.id === "sahar"),
          "Fix 13: non-Ramadan empty sahar must remain hidden from Hero station list"
        );
      }
    );

    // 14. getTimerFilterSig serializes all 6 flags including fastObligatory and fastRecommended
    const sigFnMatch = timesSrc.match(/function getTimerFilterSig\s*\([^)]*\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(sigFnMatch), "Fix 14: times.js must define getTimerFilterSig");
    if (sigFnMatch) {
      const getTimerFilterSigFn = new Function(`${sigFnMatch[0]}; return getTimerFilterSig;`)();
      const defSig = getTimerFilterSigFn(WorshipSchedule.DEFAULT_TIMER_FILTERS);
      const nullSig = getTimerFilterSigFn(null);
      const emptySig = getTimerFilterSigFn({});
      const recOnSig = getTimerFilterSigFn({ ...WorshipSchedule.DEFAULT_TIMER_FILTERS, fastRecommended: true });
      const oblOffSig = getTimerFilterSigFn({ ...WorshipSchedule.DEFAULT_TIMER_FILTERS, fastObligatory: false });
      assert(
        defSig === "001110" && nullSig === defSig && emptySig === defSig,
        `Fix 14: getTimerFilterSig must normalize DEFAULT/null/{} to 6-bit '001110' (got def=${defSig}, null=${nullSig}, empty=${emptySig})`
      );
      assert(
        recOnSig !== defSig && recOnSig === "001111",
        `Fix 14: getTimerFilterSig must change when fastRecommended toggles (got ${recOnSig} vs ${defSig})`
      );
      assert(
        oblOffSig !== defSig && oblOffSig === "001100",
        `Fix 14: getTimerFilterSig must change when fastObligatory toggles (got ${oblOffSig} vs ${defSig})`
      );
    }
  }

  // 15. Home taqibat classifier uses deed role (purpose_specific, trigger_position, obligatory prayer_triggers) instead of main chapter substring
  {
    const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
    const homeById = new Map(homeIndex.map(it => [it.id, it]));
    const expectedNonTaqibatIds = [9, 424, 431, 432, 542, 439, 440, 442, 443, 365];
    const expectedTaqibatIds = [104, 150, 305, 503, 413, 427];

    for (const id of expectedNonTaqibatIds) {
      const item = homeById.get(id);
      assert(Boolean(item), `Fix 15: data/mafatih_home_index.json must contain ID ${id}`);
      if (item) {
        assert(
          WorshipSchedule.isTaqibatDeed(item) === false,
          `Fix 15: ID ${id} (${item.title}) must classify as non-taqibat (adhkar)`
        );
      }
    }
    for (const id of expectedTaqibatIds) {
      const item = homeById.get(id);
      assert(Boolean(item), `Fix 15: data/mafatih_home_index.json must contain ID ${id}`);
      if (item) {
        assert(
          WorshipSchedule.isTaqibatDeed(item) === true,
          `Fix 15: ID ${id} (${item.title}) must classify as taqibat`
        );
      }
    }

    const wrapDeed = (id, extra = {}) => {
      const rawItem = homeById.get(id);
      return { id: `m-${id}`, name: rawItem.title, kind: rawItem.type, rawItem, ...extra };
    };
    const coreFixture = [
      { id: "subh", category: "prayer", isCore: true, time: new Date("2026-07-21T02:00:00Z"), endTime: new Date("2026-07-21T03:30:00Z") },
      { id: "dhuhr", category: "prayer", isCore: true, time: new Date("2026-07-21T09:00:00Z"), endTime: new Date("2026-07-21T15:30:00Z") },
      { id: "asr", category: "prayer", isCore: true, time: new Date("2026-07-21T12:30:00Z"), endTime: new Date("2026-07-21T15:30:00Z") },
      { id: "maghrib", category: "prayer", isCore: true, time: new Date("2026-07-21T16:15:00Z"), endTime: new Date("2026-07-21T20:30:00Z") },
      { id: "isha", category: "prayer", isCore: true, time: new Date("2026-07-21T17:15:00Z"), endTime: new Date("2026-07-21T20:30:00Z") },
      { id: "layl", category: "deed", isCore: true, time: new Date("2026-07-21T21:00:00Z"), endTime: new Date("2026-07-22T02:00:00Z") },
      wrapDeed(9, { isStandaloneTimed: true, parentStationId: "standalone_timed" })
    ];
    const groupedFixture = new Map([
      ["subh", [wrapDeed(305), wrapDeed(413), wrapDeed(427), wrapDeed(104)]],
      ["dhuhr", [wrapDeed(439)]],
      ["asr", [wrapDeed(440)]],
      ["maghrib", [wrapDeed(150), wrapDeed(503), wrapDeed(442)]],
      ["isha", [wrapDeed(443)]],
      ["layl", [wrapDeed(365)]]
    ]);
    const anytimeFixture = [424, 431, 432, 542].map(id => wrapDeed(id));

    const collectVisibleIds = res => {
      const ids = new Set();
      for (const st of res.coreStations || []) {
        if (st?.rawItem?.id != null) ids.add(st.rawItem.id);
      }
      if (res.groupedMafatih) {
        res.groupedMafatih.forEach(list => {
          for (const d of list || []) {
            if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
          }
        });
      }
      for (const d of res.anytimeDeeds || []) {
        if (d?.rawItem?.id != null) ids.add(d.rawItem.id);
      }
      return ids;
    };

    const adhkarOnly = WorshipSchedule.filterWorshipSchedule(
      coreFixture,
      groupedFixture,
      anytimeFixture,
      { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: false, adhkar: true }
    );
    const adhkarOnlyIds = collectVisibleIds(adhkarOnly);
    for (const id of expectedNonTaqibatIds) {
      assert(
        adhkarOnlyIds.has(id),
        `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must remain visible`
      );
    }
    for (const id of expectedTaqibatIds) {
      assert(
        !adhkarOnlyIds.has(id),
        `Fix 15: under { taqibat: false, adhkar: true }, ID ${id} must be hidden`
      );
    }

    const taqibatOnly = WorshipSchedule.filterWorshipSchedule(
      coreFixture,
      groupedFixture,
      anytimeFixture,
      { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nightPrayer: true, taqibat: true, adhkar: false }
    );
    const taqibatOnlyIds = collectVisibleIds(taqibatOnly);
    for (const id of expectedTaqibatIds) {
      assert(
        taqibatOnlyIds.has(id),
        `Fix 15: under { taqibat: true, adhkar: false }, ID ${id} must remain visible`
      );
    }
    for (const id of expectedNonTaqibatIds) {
      assert(
        !taqibatOnlyIds.has(id),
        `Fix 15: under { taqibat: true, adhkar: false }, ID ${id} must be hidden`
      );
    }
  }

  return {
    name: "devotional-timing-accuracy",
    ok: errors.length === 0,
    errors,
    summary: "All 8 Devotional Timing Accuracy fixes verified (cross-tab alert reschedule, stale station invalidation, Imsakiyah offset/refresh, Ramadan Sahar last-third + next-day/pre-Fajr alerts, high-lat TwilightAngle >48°, default Asr/Isha triggers, item 461 eve_deeds isolation)"
  };
}

await runCli(import.meta.url, validateDevotionalTimingAccuracy);
