import { runCli, readJson, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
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

const BAGHDAD_COORDS = { lat: 33.3152, lng: 44.3661 };
const BAGHDAD_TZ = "Asia/Baghdad";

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
    await withMockEnv(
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
        state: {
          coords: { ...BAGHDAD_COORDS },
          cityTimeZone: BAGHDAD_TZ,
          calcSettings: { ...DEFAULT_CALC_SETTINGS },
          data: full,
          dataById: byId,
          dailyItems,
          hijriDayBuckets: buckets,
          hijri: { year: 1448, month: 2, day: 6 },
          activeTab: "times"
        },
        coreHooks: {
          scheduleNextStationAlert: (now, stations) => { scheduleCalls.push({ now, count: stations.length }); },
          syncScheduleToServiceWorker: (now, stations, force) => { swMessages.push({ type: "SYNC_DIRECT", count: stations.length, force }); return {}; },
          syncAlertPrefsUI: () => {},
          renderWorshipTimes: () => {}
        },
        cleanup() {
          invalidateWorshipCache();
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
  withMockEnv(
    {
      state: {
        coords: { ...BAGHDAD_COORDS },
        cityTimeZone: BAGHDAD_TZ,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        data: full,
        dataById: byId,
        dailyItems,
        hijriDayBuckets: buckets,
        hijri: { year: 1448, month: 2, day: 6 }
      },
      cleanup() {
        invalidateWorshipCache();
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
    withMockEnv(
      {
        globals: {
          document: doc,
          localStorage: ls,
          requestAnimationFrame: cb => { rafQueue.push(cb); return rafQueue.length; },
          cancelAnimationFrame: () => {},
          setTimeout: () => 0,
          clearTimeout: () => {}
        },
        state: {
          coords: { ...BAGHDAD_COORDS },
          cityTimeZone: BAGHDAD_TZ,
          calcSettings: { ...DEFAULT_CALC_SETTINGS },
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
          invalidateWorshipCache();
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
  withMockEnv(
    {
      state: {
        coords: { ...BAGHDAD_COORDS },
        cityTimeZone: BAGHDAD_TZ,
        calcSettings: { ...DEFAULT_CALC_SETTINGS },
        data: full,
        dataById: byId,
        dailyItems,
        hijriDayBuckets: buckets,
        showShuruq: false,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"],
      cleanup() {
        invalidateWorshipCache();
      }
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
      checkParentAt(new Date(sumBase.pt.dhuhr.getTime() + 20 * 60000), [3, 413, 436, 437, 438], "dhuhr", "dhuhr+20m");
      checkParentAt(new Date(sumBase.pt.asr.getTime() + 20 * 60000), [3, 413, 436, 437, 438], "asr", "asr+20m");
      checkParentAt(new Date(sumBase.pt.maghrib.getTime() + 20 * 60000), [3, 413, 436, 437, 438], "maghrib", "maghrib+20m");
      checkParentAt(new Date(sumBase.pt.isha.getTime() + 20 * 60000), [3, 413, 436, 437, 438], "isha", "isha+20m");
      checkParentAt(new Date(sumBase.pt.asr.getTime() - 2 * 60000), [408, 571, 572], "asr", "asr-2m pre-prayer");
      checkParentAt(new Date(sumBase.pt.isha.getTime() - 2 * 60000), [408, 571, 572], "isha", "isha-2m pre-prayer");

      // Fix 7: Ordinary night item 461 does not leak into occasion-only eve_deeds after legal midnight
      const ordBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
      const afterMid = new Date(ordBase.sunnah.middleOfTheNight.getTime() + 30 * 60000);
      state.hijri = { year: 1448, month: 2, day: 7 };
      invalidateWorshipCache();
      const ordStations = buildWorshipStations(afterMid);
      const st461 = ordStations.find(s => s.rawItem && s.rawItem.id === 461);
      assert(st461 && st461.parentStationId !== "eve_deeds" && st461.parentStationId === "layl", `Fix 7: ordinary post-midnight item 461 must attach to 'layl', not 'eve_deeds' (got ${JSON.stringify(st461?.parentStationId)})`);
      const eveList = worshipCache.groupedMafatih?.get("eve_deeds") || [];
      assert(eveList.length === 0, `Fix 7: occasion-only eve_deeds must remain empty on an ordinary night (found ${eveList.length} items)`);
      const filtered = WorshipSchedule.filterWorshipSchedule(worshipCache.coreStations, worshipCache.groupedMafatih, worshipCache.anytimeDeeds);
      assert(!filtered.coreStations.some(s => s.id === "eve_deeds"), "Fix 7: eve_deeds must be hidden on an ordinary night");
    }
  );

  // 5. High-latitude default recommended rule preserves finite astronomical Isha and Ja'fari legal midnight
  {
    const cases = [
      { name: "London 2026-06-21", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 6, day: 21 } },
      { name: "London 2026-06-01", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 6, day: 1 } },
      { name: "Berlin 2026-06-01", lat: 52.52, lng: 13.405, tz: "Europe/Berlin", civil: { year: 2026, month: 6, day: 1 } }
    ];
    for (const tc of cases) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        tc.civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      const dayStart = Date.UTC(tc.civil.year, tc.civil.month - 1, tc.civil.day);
      const astroIshaH = AstroEngine.solveAltitudeUtcHours(tc.civil.year, tc.civil.month, tc.civil.day, tc.lat, tc.lng, -14, false);
      const astroIshaMs = Math.trunc(dayStart + astroIshaH * 3600000);
      assert(
        Number.isFinite(astroIshaH) && Math.abs(s.pt.isha.getTime() - astroIshaMs) <= 1000,
        `Fix 5 (${tc.name}): finite astronomical 14-deg Isha must not be clamped (expected ${new Date(astroIshaMs).toISOString()}, got ${s.pt.isha.toISOString()})`
      );
      const expectedMid = Math.trunc(s.pt.sunset.getTime() + (s.nextFajr.getTime() - s.pt.sunset.getTime()) / 2);
      assert(
        s.sunnah.middleOfTheNight.getTime() === expectedMid && s.pt.isha.getTime() < s.sunnah.middleOfTheNight.getTime(),
        `Fix 5 (${tc.name}): Ja'fari legal midnight must equal midpoint(sunset, nextFajr) and remain strictly after Isha`
      );
    }
  }

  return {
    name: "devotional-timing-accuracy",
    ok: errors.length === 0,
    errors,
    summary: "All 7 Devotional Timing Accuracy fixes verified (cross-tab alert reschedule, stale station invalidation, Imsakiyah offset/refresh, Ramadan Sahar last-third, high-lat finite Isha, default Asr/Isha triggers, item 461 eve_deeds isolation)"
  };
}

await runCli(import.meta.url, validateDevotionalTimingAccuracy);
