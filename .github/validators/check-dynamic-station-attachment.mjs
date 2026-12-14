import { isDirectExecution, readJson, readText } from "./lib/load-data.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { state } from "../../assets/js/state.js";
import {
  getWorshipCacheKey,
  resolveExecutionWindow,
  classifyWorshipItem,
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

const BAGHDAD_COORDS = { lat: 33.3152, lng: 44.3661 };
const BAGHDAD_TZ = "Asia/Baghdad";

const POST_PRAYER_IDS = [413, 435, 436, 437, 438, 131, 132, 133];
const DAILY_POST_PRAYER_IDS = [413, 435, 436, 437, 438, 412];
const DAILY_PRE_PRAYER_IDS = [408, 409, 411];
const BEDTIME_ISHA_IDS = [444, 558, 559, 560, 675, 696];
const DAYTIME_DUAL_PHASE_IDS = [191, 192, 195, 196, 238];
const MORNING_EVENING_IDS = [9, 391, 392, 396, 427, 447, 448, 552, 554, 556, 557];
const GHUROOB_EVENING_IDS = [9, 391, 392, 396, 447, 448, 554, 556, 557];

function buildContextForTimestamp(now) {
  const baseTimes = PrayerTiming.computePrayerTimes(
    BAGHDAD_COORDS,
    now,
    PrayerTiming.DEFAULT_TIMING_SETTINGS,
    { timeZone: BAGHDAD_TZ }
  );
  const prevDay = PrayerTiming.shiftCalendarDate(now, -1, BAGHDAD_TZ);
  const nextDay = PrayerTiming.shiftCalendarDate(now, 1, BAGHDAD_TZ);
  const prevBaseTimes = PrayerTiming.computePrayerTimes(
    BAGHDAD_COORDS,
    prevDay,
    PrayerTiming.DEFAULT_TIMING_SETTINGS,
    { timeZone: BAGHDAD_TZ }
  );
  const nextBaseTimes = PrayerTiming.computePrayerTimes(
    BAGHDAD_COORDS,
    nextDay,
    PrayerTiming.DEFAULT_TIMING_SETTINGS,
    { timeZone: BAGHDAD_TZ }
  );
  const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    showAsrFadila: false,
    showIshaOpt: false
  });
  const coreStations = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    showShuruq: false,
    showAsrFadila: false,
    showIshaOpt: false
  });
  const dayCtx = WorshipSchedule.resolveIslamicDayContext({
    now,
    pt: scheduleCtx.calendarDayPt,
    prevPt: prevBaseTimes.pt,
    nextPt: nextBaseTimes.pt,
    timeZone: BAGHDAD_TZ
  });
  const daySpanMs = Math.max(3600000, scheduleCtx.schedulePt.sunset - scheduleCtx.schedulePt.sunrise);
  const timingCtx = {
    ...scheduleCtx,
    pt: scheduleCtx.schedulePt,
    eveningSunset: scheduleCtx.eveSunset,
    sunnah: scheduleCtx.eveningSunnah,
    ongoingSunnah: scheduleCtx.ongoingNight,
    dhuhrEnd: scheduleCtx.schedulePt.sunset,
    maghribEnd: scheduleCtx.endOfNight,
    nightStart: dayCtx.nightStart,
    nightEnd: dayCtx.nightEnd,
    solarPhase: dayCtx.solarPhase,
    islamicDow: dayCtx.islamicDow,
    sunsetRolled: dayCtx.sunsetRolled,
    now,
    hourStepMs: daySpanMs / 12
  };
  return { baseTimes, scheduleCtx, coreStations, timingCtx, dayCtx };
}

function resolveDeedStationDirect(item, ctx, matchedAsEve = false) {
  const ew = item.execution_window;
  const classified = classifyWorshipItem(item);
  const effectiveAnchor = item.schedule_anchor || classified.anchor || (ew && ew.start_anchor) || "fajr";
  const resolvedWindow = resolveExecutionWindow(ew, ctx.timingCtx, matchedAsEve);
  const parentStationId = WorshipSchedule.resolveParentStationId(
    item,
    "timed",
    effectiveAnchor,
    classified,
    false,
    matchedAsEve,
    {
      resolvedWindow,
      coreStations: ctx.coreStations,
      now: ctx.timingCtx.now
    }
  );
  return { resolvedWindow, parentStationId };
}

function getStationById(coreStations, id) {
  return coreStations.find(st => st && st.id === id) || null;
}

export function validateDynamicStationAttachment(datasets) {
  const errors = [];
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");

  if (!Array.isArray(full) || full.length === 0) {
    errors.push("data/mafatih_full.json must be a non-empty array");
    return { name: "dynamic-station-attachment", ok: false, errors, summary: "empty dataset" };
  }

  const byId = new Map(full.map(it => [it.id, it]));
  const allTargetIds = new Set([
    ...POST_PRAYER_IDS,
    ...DAILY_POST_PRAYER_IDS,
    ...DAILY_PRE_PRAYER_IDS,
    ...BEDTIME_ISHA_IDS,
    410,
    461,
    543,
    ...DAYTIME_DUAL_PHASE_IDS,
    ...MORNING_EVENING_IDS
  ]);
  for (const id of allTargetIds) {
    if (!byId.has(id)) {
      errors.push(`Missing required deed ID ${id} in data/mafatih_full.json`);
    }
  }
  if (errors.length > 0) {
    return { name: "dynamic-station-attachment", ok: false, errors, summary: "missing target deeds" };
  }

  // Save and restore global state around buildWorshipStations calls
  const prevCoords = state.coords;
  const prevTz = state.cityTimeZone;
  const prevData = state.data;
  const prevDataById = state.dataById;
  const prevDailyItems = state.dailyItems;
  const prevBuckets = state.hijriDayBuckets;
  const prevShowShuruq = state.showShuruq;
  const prevShowAsrFadila = state.showAsrFadila;
  const prevShowIshaOpt = state.showIshaOpt;

  try {
    state.coords = { ...BAGHDAD_COORDS };
    state.cityTimeZone = BAGHDAD_TZ;
    state.data = full;
    state.dataById = byId;
    state.dailyItems = full.filter(it => it.execution_window && it.execution_window.recurrence === "daily");
    state.hijriDayBuckets = buckets;
    state.showShuruq = false;
    state.showAsrFadila = false;
    state.showIshaOpt = false;

    // 1. 14:00 Baghdad time on 2026-06-21 (UTC+3 -> 11:00Z)
    const t1400 = new Date("2026-06-21T11:00:00Z");
    const ctx1400 = buildContextForTimestamp(t1400);
    const activeDaytimeStations = new Set(["dhuhr", "asr"]);

    for (const id of POST_PRAYER_IDS) {
      const item = byId.get(id);
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctx1400, false);
      if (!resolvedWindow || !activeDaytimeStations.has(resolvedWindow.trigger)) {
        errors.push(`14:00 ID ${id}: expected trigger in [dhuhr, asr], got ${JSON.stringify(resolvedWindow?.trigger)}`);
      }
      if (!activeDaytimeStations.has(parentStationId)) {
        errors.push(`14:00 ID ${id}: expected parentStationId in [dhuhr, asr], got ${JSON.stringify(parentStationId)}`);
      }
    }

    for (const id of DAYTIME_DUAL_PHASE_IDS) {
      const item = byId.get(id);
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctx1400, false);
      if (!resolvedWindow || !(t1400 >= resolvedWindow.start && t1400 <= resolvedWindow.end)) {
        errors.push(`14:00 dual-phase ID ${id}: expected active daytime resolvedWindow`);
      }
      if (!activeDaytimeStations.has(parentStationId)) {
        errors.push(`14:00 dual-phase ID ${id}: expected active daytime station [dhuhr, asr], got ${JSON.stringify(parentStationId)}`);
      }
    }

    // Also verify buildWorshipStations end-to-end at 14:00
    const stations1400 = buildWorshipStations(t1400);
    const entry1400ById = new Map(stations1400.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of DAILY_POST_PRAYER_IDS) {
      const st = entry1400ById.get(id);
      if (!st || !activeDaytimeStations.has(st.parentStationId)) {
        errors.push(`14:00 buildWorshipStations ID ${id}: expected dhuhr/asr, got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of DAILY_PRE_PRAYER_IDS) {
      const st = entry1400ById.get(id);
      if (!st || st.parentStationId === "anytime_daily" || st.parentStationId !== "maghrib") {
        errors.push(`14:00 buildWorshipStations pre-prayer ID ${id}: expected 'maghrib', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const st410At1400 = entry1400ById.get(410);
    if (!st410At1400 || st410At1400.parentStationId !== "bayn") {
      errors.push(`14:00 buildWorshipStations ID 410: expected 'bayn', got ${JSON.stringify(st410At1400?.parentStationId)}`);
    }
    const st461At1400 = entry1400ById.get(461);
    if (!st461At1400 || !activeDaytimeStations.has(st461At1400.parentStationId)) {
      errors.push(`14:00 buildWorshipStations ID 461: expected active daytime station [dhuhr, asr], got ${JSON.stringify(st461At1400?.parentStationId)}`);
    }
    if (entry1400ById.has(543)) {
      errors.push("14:00 buildWorshipStations ID 543: excluded talisman must not appear on daily timeline");
    }
    for (const id of BEDTIME_ISHA_IDS) {
      const st = entry1400ById.get(id);
      if (!st || st.parentStationId !== "isha") {
        errors.push(`14:00 buildWorshipStations bedtime ID ${id}: expected 'isha', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 2. 19:05 Baghdad time on 2026-06-21 (UTC+3 -> 16:05Z, during active Ghuroob)
    const t1905 = new Date("2026-06-21T16:05:00Z");
    const stations1905 = buildWorshipStations(t1905);
    const core1905 = worshipCache.coreStations || [];
    const entry1905ById = new Map(stations1905.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    const endedMorningStations = new Set(["subh", "bayn", "morning_deeds"]);

    for (const id of MORNING_EVENING_IDS) {
      const entry = entry1905ById.get(id);
      if (!entry) {
        errors.push(`19:05 buildWorshipStations: missing morning-evening deed ID ${id}`);
        continue;
      }
      if (endedMorningStations.has(entry.parentStationId)) {
        errors.push(`19:05 ID ${id}: attached to ended morning station ${JSON.stringify(entry.parentStationId)}`);
      }
      const parentCore = getStationById(core1905, entry.parentStationId);
      if (!parentCore || t1905 > parentCore.endTime) {
        errors.push(`19:05 ID ${id}: parent station ${JSON.stringify(entry.parentStationId)} is already ended`);
      }
      if (GHUROOB_EVENING_IDS.includes(id) && entry.parentStationId !== "ghuroob") {
        errors.push(`19:05 ID ${id}: expected ghuroob during active Ghuroob, got ${JSON.stringify(entry.parentStationId)}`);
      }
      if (id === 552 && entry.parentStationId !== "maghrib") {
        errors.push(`19:05 ID 552: expected upcoming maghrib, got ${JSON.stringify(entry.parentStationId)}`);
      }
    }

    // 3. 19:20 Baghdad time on 2026-06-21 (UTC+3 -> 16:20Z, after sunset ~19:15 and before Maghrib ~19:35)
    const t1920 = new Date("2026-06-21T16:20:00Z");
    const ctx1920 = buildContextForTimestamp(t1920);
    for (const id of POST_PRAYER_IDS) {
      const item = byId.get(id);
      const isAnnualRamadan = id === 131 || id === 132 || id === 133;
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctx1920, isAnnualRamadan);
      if (!resolvedWindow || resolvedWindow.trigger !== "maghrib") {
        errors.push(`19:20 ID ${id}: expected trigger 'maghrib', got ${JSON.stringify(resolvedWindow?.trigger)}`);
      } else {
        const startDateKey = TzDate.getCivilDateKey(resolvedWindow.start, BAGHDAD_TZ);
        if (startDateKey !== "2026-06-21") {
          errors.push(`19:20 ID ${id}: expected tonight's Maghrib (2026-06-21), got ${startDateKey}`);
        }
      }
      if (parentStationId !== "maghrib") {
        errors.push(`19:20 ID ${id}: expected parentStationId 'maghrib', got ${JSON.stringify(parentStationId)}`);
      }
    }

    const stations1920 = buildWorshipStations(t1920);
    const entry1920ById = new Map(stations1920.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [...DAILY_POST_PRAYER_IDS, ...DAILY_PRE_PRAYER_IDS, 427, 461]) {
      const st = entry1920ById.get(id);
      if (!st || st.parentStationId !== "maghrib") {
        errors.push(`19:20 buildWorshipStations ID ${id}: expected 'maghrib', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of BEDTIME_ISHA_IDS) {
      const st = entry1920ById.get(id);
      if (!st || st.parentStationId !== "isha") {
        errors.push(`19:20 buildWorshipStations bedtime ID ${id}: expected 'isha', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 4. Crossing from Asr into Ghuroob (sunset - 15m) changes getPrayerPeriodBucket and getWorshipCacheKey
    const sunsetMs = ctx1400.baseTimes.pt.sunset.getTime();
    const beforeGhuroob = new Date(sunsetMs - 16 * 60000);
    const inGhuroob = new Date(sunsetMs - 14 * 60000);
    const bucketBefore = PrayerTiming.getPrayerPeriodBucket(beforeGhuroob, ctx1400.baseTimes, {
      showAsrFadila: false,
      showIshaOpt: false
    });
    const bucketIn = PrayerTiming.getPrayerPeriodBucket(inGhuroob, ctx1400.baseTimes, {
      showAsrFadila: false,
      showIshaOpt: false
    });
    if (bucketBefore === bucketIn) {
      errors.push(`Ghuroob transition did not change getPrayerPeriodBucket (both returned ${bucketBefore})`);
    }
    const cacheKeyBefore = getWorshipCacheKey(beforeGhuroob);
    const cacheKeyIn = getWorshipCacheKey(inGhuroob);
    if (cacheKeyBefore === cacheKeyIn) {
      errors.push("Ghuroob transition did not invalidate getWorshipCacheKey");
    }

    // 5. Verify v143+ cache bust lockstep across sw.js and all 5 HTML pages
    const swSrc = readText("sw.js");
    const cacheMatch = swSrc.match(/const CACHE_NAME = ['"]mafatih-m3-v(\d+)['"]/);
    if (!cacheMatch) {
      errors.push("sw.js missing CACHE_NAME mafatih-m3-vN");
    } else {
      const ver = Number(cacheMatch[1]);
      if (ver < 143) {
        errors.push(`sw.js CACHE_NAME version must be >= 143, got v${ver}`);
      }
      const pages = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"];
      for (const page of pages) {
        const html = readText(page);
        for (const m of html.matchAll(/\?v=(\d+)/g)) {
          if (Number(m[1]) !== ver) {
            errors.push(`${page} has ?v=${m[1]} (expected ?v=${ver} matching sw.js)`);
          }
        }
      }
    }
  } finally {
    state.coords = prevCoords;
    state.cityTimeZone = prevTz;
    state.data = prevData;
    state.dataById = prevDataById;
    state.dailyItems = prevDailyItems;
    state.hijriDayBuckets = prevBuckets;
    state.showShuruq = prevShowShuruq;
    state.showAsrFadila = prevShowAsrFadila;
    state.showIshaOpt = prevShowIshaOpt;
  }

  return {
    name: "dynamic-station-attachment",
    ok: errors.length === 0,
    errors,
    summary: "Dhuhr (8 post-prayer + 5 dual-phase), Ghuroob (11 morning-evening), post-sunset Maghrib (8 post-prayer + ID 427), Ghuroob bucket invalidation, and v143 cache lockstep verified"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateDynamicStationAttachment();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
