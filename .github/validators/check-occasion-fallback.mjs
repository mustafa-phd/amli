import { runCli, readJson, createAssert } from "./lib/load-data.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import { hasDateSpecificOccasion } from "../../assets/js/day-buckets.js";
import { state } from "../../assets/js/state.js";
import {
  getWorshipCacheKey,
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

const BAGHDAD_COORDS = { lat: 33.3152, lng: 44.3661 };
const BAGHDAD_TZ = "Asia/Baghdad";

function collectMafatihIds(stations, anytimeDeeds) {
  const ids = new Set();
  for (const st of stations || []) {
    if (st && st.rawItem && st.rawItem.id != null) ids.add(Number(st.rawItem.id));
  }
  for (const st of anytimeDeeds || []) {
    if (st && st.rawItem && st.rawItem.id != null) ids.add(Number(st.rawItem.id));
  }
  return ids;
}

function diffSets(expected, actual) {
  const missing = [...expected].filter(x => !actual.has(x)).sort((a, b) => a - b);
  const extra = [...actual].filter(x => !expected.has(x)).sort((a, b) => a - b);
  return { missing, extra };
}

export function validateOccasionFallback(datasets) {
  const { errors, assert } = createAssert();

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");

  withMockEnv(
    {
      state: {
        coords: { ...BAGHDAD_COORDS },
        location: { ...BAGHDAD_COORDS, cityAr: "بغداد", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" },
        calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
        data: full,
        dataById: new Map(full.map(item => [item.id, item])),
        dailyItems: [],
        previewDate: null
      },
      stateKeys: ["hijriDayBuckets", "calendarSchedule", "hijri"],
      cleanup() {
        worshipCache.key = "";
      }
    },
    () => {

    const scenarios = [
      {
        label: "Annual day (10 Muharram Ashura)",
        hijri: { year: 1448, month: 1, day: 10 },
        now: new Date("2026-06-25T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1
      },
      {
        label: "Annual eve (23 Ramadan Laylat al-Qadr)",
        hijri: { year: 1448, month: 9, day: 23 },
        now: new Date("2027-03-01T16:30:00Z"), // 19:30+03:00 after sunset
        expectMinCount: 2
      },
      {
        label: "Monthly occasion (1st of month)",
        hijri: { year: 1448, month: 5, day: 1 },
        now: new Date("2026-10-12T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1
      },
      {
        label: "Solar before Nisan (4-10)",
        hijri: { year: 1447, month: 10, day: 22 },
        now: new Date("2026-04-10T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 0,
        expectExcludeIds: [211]
      },
      {
        label: "Solar Nisan start (4-14, ID 211 anytime practice excluded)",
        hijri: { year: 1447, month: 10, day: 26 },
        now: new Date("2026-04-14T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 0,
        expectExcludeIds: [211]
      },
      {
        label: "Solar Nisan end (5-13, ID 211 anytime practice excluded)",
        hijri: { year: 1447, month: 11, day: 25 },
        now: new Date("2026-05-13T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 0,
        expectExcludeIds: [211]
      },
      {
        label: "Solar after Nisan (5-14)",
        hijri: { year: 1447, month: 11, day: 26 },
        now: new Date("2026-05-14T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 0,
        expectExcludeIds: [211]
      },
      {
        label: "Solar Nowruz (3-21)",
        hijri: { year: 1448, month: 10, day: 12 },
        now: new Date("2027-03-21T07:00:00Z"), // 10:00+03:00 daytime
        expectMinCount: 1,
        expectIncludeIds: [210]
      }
    ];

    for (const sc of scenarios) {
      state.hijri = { ...sc.hijri };

      // Mode A: Bucketed + schedule
      state.hijriDayBuckets = buckets;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const stBucketed = buildWorshipStations(sc.now);
      const idsBucketed = collectMafatihIds(stBucketed, worshipCache.anytimeDeeds);

      // Mode B: Fallback (hijriDayBuckets = null) with populated calendarSchedule
      state.hijriDayBuckets = null;
      state.calendarSchedule = schedule;
      worshipCache.key = "";
      const stFallbackWithSched = buildWorshipStations(sc.now);
      const idsFallbackWithSched = collectMafatihIds(stFallbackWithSched, worshipCache.anytimeDeeds);

      const diffB = diffSets(idsBucketed, idsFallbackWithSched);
      const unexpectedExtraB = diffB.extra.filter(id => Boolean(schedule[String(id)]));
      assert(
        diffB.missing.length === 0 && unexpectedExtraB.length === 0,
        `${sc.label} fallback (with schedule) diverged from bucketed: missing=[${diffB.missing.join(",")}], extra=[${unexpectedExtraB.join(",")}]`
      );

      // Mode C: Fallback (hijriDayBuckets = null) with null calendarSchedule
      state.hijriDayBuckets = null;
      state.calendarSchedule = null;
      worshipCache.key = "";
      const stFallbackNoSched = buildWorshipStations(sc.now);
      const idsFallbackNoSched = collectMafatihIds(stFallbackNoSched, worshipCache.anytimeDeeds);

      const diffC = diffSets(idsBucketed, idsFallbackNoSched);
      const unexpectedExtraC = diffC.extra.filter(id => Boolean(schedule[String(id)]));
      assert(
        diffC.missing.length === 0 && unexpectedExtraC.length === 0,
        `${sc.label} fallback (null schedule) diverged from bucketed: missing=[${diffC.missing.join(",")}], extra=[${unexpectedExtraC.join(",")}]`
      );
      assert(
        idsFallbackNoSched.size >= sc.expectMinCount,
        `${sc.label} fallback (null schedule) surfaced too few items (${idsFallbackNoSched.size})`
      );
      for (const reqId of sc.expectIncludeIds || []) {
        assert(idsBucketed.has(reqId), `${sc.label} bucketed mode must include ID ${reqId}`);
        assert(idsFallbackWithSched.has(reqId), `${sc.label} fallback (with schedule) must include ID ${reqId}`);
        assert(idsFallbackNoSched.has(reqId), `${sc.label} fallback (null schedule) must include ID ${reqId}`);
      }
      for (const excId of sc.expectExcludeIds || []) {
        assert(!idsBucketed.has(excId), `${sc.label} bucketed mode must exclude ID ${excId}`);
        assert(!idsFallbackWithSched.has(excId), `${sc.label} fallback (with schedule) must exclude ID ${excId}`);
        assert(!idsFallbackNoSched.has(excId), `${sc.label} fallback (null schedule) must exclude ID ${excId}`);
      }
    }

    // Dedicated ew.eve_dates fallback parity check for ID 120 on 15 Shaban eve (v186)
    const shaban15EveNow = new Date("2027-01-22T16:30:00Z"); // 19:30+03:00 after sunset
    state.hijri = { year: 1448, month: 8, day: 15 };
    state.hijriDayBuckets = buckets;
    state.calendarSchedule = schedule;
    worshipCache.key = "";
    const shaban15Bucketed = collectMafatihIds(buildWorshipStations(shaban15EveNow), worshipCache.anytimeDeeds);
    state.hijriDayBuckets = null;
    state.calendarSchedule = null;
    worshipCache.key = "";
    const shaban15NoSched = collectMafatihIds(buildWorshipStations(shaban15EveNow), worshipCache.anytimeDeeds);
    assert(shaban15Bucketed.has(120), "15 Shaban eve bucketed mode must include ID 120");
    assert(shaban15NoSched.has(120), "15 Shaban eve fallback (null schedule) must include ID 120 via ew.eve_dates");
    const item120 = full.find(x => x.id === 120);
    assert(
      Boolean(item120 && hasDateSpecificOccasion([item120], 1448, 8, 15, 29, 6, 1, 22, null)),
      "hasDateSpecificOccasion(null schedule) must recognize ID 120 on 15 Shaban via ew.eve_dates"
    );

    // Full-year Hijri 1448 null-schedule fallback parity for weekly+annual IDs 51 (8-15) and 304 (10-1, 12-10, 12-18)
    const item51 = full.find(x => x.id === 51);
    const item304 = full.find(x => x.id === 304);
    for (let m = 1; m <= 12; m++) {
      const mLen = m % 2 === 1 ? 30 : 29;
      for (let d = 1; d <= mLen; d++) {
        const dow = (m * 3 + d) % 7; // deterministic synthetic dow
        const expected51 = hasDateSpecificOccasion([item51], 1448, m, d, mLen, dow, 1, 1, schedule);
        const actual51 = hasDateSpecificOccasion([item51], 1448, m, d, mLen, dow, 1, 1, null);
        assert(
          expected51 === actual51,
          `ID 51 full-year 1448 (${m}-${d}) null-schedule parity mismatch: schedule=${expected51}, null=${actual51}`
        );
        const expected304 = hasDateSpecificOccasion([item304], 1448, m, d, mLen, dow, 1, 1, schedule);
        const actual304 = hasDateSpecificOccasion([item304], 1448, m, d, mLen, dow, 1, 1, null);
        assert(
          expected304 === actual304,
          `ID 304 full-year 1448 (${m}-${d}) null-schedule parity mismatch: schedule=${expected304}, null=${actual304}`
        );
      }
    }
    assert(
      hasDateSpecificOccasion([item51], 1448, 8, 15, 29, 6, 1, 22, null),
      "ID 51 (Dua Kumayl) null-schedule fallback must match 15 Sha'ban (8-15)"
    );
    for (const [m, d] of [[10, 1], [12, 10], [12, 18]]) {
      assert(
        hasDateSpecificOccasion([item304], 1448, m, d, 29, 2, 3, 9, null),
        `ID 304 (Dua al-Nudbah) null-schedule fallback must match Eid date (${m}-${d})`
      );
    }

    // Cache key invalidation when state.calendarSchedule loads while state.hijriDayBuckets is null
    const cacheNow = new Date("2026-06-25T07:00:00Z");
    state.hijri = { year: 1448, month: 1, day: 10 };
    state.hijriDayBuckets = null;
    state.calendarSchedule = null;
    const keyWithoutSched = getWorshipCacheKey(cacheNow);
    state.calendarSchedule = schedule;
    const keyWithSched = getWorshipCacheKey(cacheNow);
    assert(
      keyWithoutSched !== keyWithSched,
      `getWorshipCacheKey must change when state.calendarSchedule loads (both returned ${keyWithoutSched})`
    );
    }
  );

  return {
    name: "occasion-fallback",
    ok: errors.length === 0,
    errors,
    summary: "buildWorshipStations fallback parity verified for annual day, annual eve, and monthly occasions (with and without calendarSchedule) plus cache-key invalidation"
  };
}

await runCli(import.meta.url, validateOccasionFallback);
