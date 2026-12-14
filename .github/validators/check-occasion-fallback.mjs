import { isDirectExecution, readJson } from "./lib/load-data.mjs";
import PrayerTiming from "../../assets/js/prayer-timing.js";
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
  const errors = [];
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");

  const origCoords = { ...state.coords };
  const origLocation = { ...state.location };
  const origCalcSettings = { ...state.calcSettings };
  const origData = state.data;
  const origDataById = state.dataById;
  const origDailyItems = state.dailyItems;
  const origBuckets = state.hijriDayBuckets;
  const origSchedule = state.calendarSchedule;
  const origHijri = state.hijri ? { ...state.hijri } : null;
  const origPreviewDate = state.previewDate;

  try {
    state.coords = { ...BAGHDAD_COORDS };
    state.location = { ...BAGHDAD_COORDS, cityAr: "بغداد", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" };
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
    state.data = full;
    state.dataById = new Map(full.map(item => [item.id, item]));
    state.dailyItems = [];
    state.previewDate = null;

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
  } finally {
    state.coords = origCoords;
    state.location = origLocation;
    state.calcSettings = origCalcSettings;
    state.data = origData;
    state.dataById = origDataById;
    state.dailyItems = origDailyItems;
    state.hijriDayBuckets = origBuckets;
    state.calendarSchedule = origSchedule;
    if (origHijri) state.hijri = origHijri;
    state.previewDate = origPreviewDate;
    worshipCache.key = "";
  }

  return {
    name: "occasion-fallback",
    ok: errors.length === 0,
    errors,
    summary: "buildWorshipStations fallback parity verified for annual day, annual eve, and monthly occasions (with and without calendarSchedule) plus cache-key invalidation"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateOccasionFallback();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
