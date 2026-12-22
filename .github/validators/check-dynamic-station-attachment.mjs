import { runCli, readJson } from "./lib/load-data.mjs";
import { withWorshipEnv, BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { coreHooks, state, ALERT_CATCHUP_MS } from "../../assets/js/state.js";
import { addHijriDays } from "../../assets/js/core-app.js";
import {
  getWorshipCacheKey,
  isWorshipCacheValid,
  resolveExecutionWindow,
  classifyWorshipItem,
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

const POST_PRAYER_IDS = [413, 438, 131, 132, 133];
const DAILY_POST_PRAYER_IDS = [413, 438];
const DAILY_PRE_PRAYER_IDS = [408];
const BEDTIME_ISHA_IDS = [444, 558, 559, 560, 675, 696];
const DAYTIME_DUAL_PHASE_IDS = [191, 192, 195, 196, 238];
const MORNING_EVENING_IDS = [9, 447, 448, 552, 554, 556, 557];
const GHUROOB_EVENING_IDS = [9, 447, 448, 554, 556, 557];
const MULTI_HOUR_SUNRISE_IDS = [304, 207, 257, 258, 259, 261, 262];

function buildContextForTimestamp(now, showShuruq = false) {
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
    showShuruq: Boolean(showShuruq),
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

function resolveDeedStationDirect(item, ctx, matchedAsEve = false, showShuruq = false) {
  const ew = item.execution_window;
  const classified = classifyWorshipItem(item);
  const effectiveAnchor = item.schedule_anchor || classified.anchor || (ew && ew.start_anchor) || "fajr";
  const resolvedWindow = resolveExecutionWindow(ew, ctx.timingCtx, matchedAsEve);
  const parentStationId = WorshipSchedule.resolveParentStationId(
    item,
    "timed",
    effectiveAnchor,
    classified,
    Boolean(showShuruq),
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
    404,
    410,
    433,
    461,
    52,
    182,
    543,
    ...DAYTIME_DUAL_PHASE_IDS,
    ...MORNING_EVENING_IDS,
    ...MULTI_HOUR_SUNRISE_IDS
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
  withWorshipEnv(
    {
      data: full,
      dataById: byId,
      dailyItems: full.filter(it => it.execution_window && it.execution_window.recurrence === "daily"),
      hijriDayBuckets: buckets,
      stateOverrides: {
        showShuruq: false,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {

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
      if (!st || st.parentStationId === "anytime_daily" || st.parentStationId !== "asr") {
        errors.push(`14:00 buildWorshipStations pre-prayer ID ${id}: expected 'asr', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const st410At1400 = entry1400ById.get(410);
    if (!st410At1400 || st410At1400.parentStationId !== "bayn") {
      errors.push(`14:00 buildWorshipStations ID 410: expected 'bayn', got ${JSON.stringify(st410At1400?.parentStationId)}`);
    }
    const st461At1400 = entry1400ById.get(461);
    if (!st461At1400 || st461At1400.parentStationId !== "anytime_daily") {
      errors.push(`14:00 buildWorshipStations ID 461: expected 'anytime_daily', got ${JSON.stringify(st461At1400?.parentStationId)}`);
    }
    if (entry1400ById.has(543)) {
      errors.push("14:00 buildWorshipStations ID 543: excluded talisman must not appear on daily timeline");
    }
    for (const id of BEDTIME_ISHA_IDS) {
      const st = entry1400ById.get(id);
      if (!st || st.parentStationId !== "anytime_daily") {
        errors.push(`14:00 buildWorshipStations bedtime ID ${id}: expected 'anytime_daily' (moved out of isha), got ${JSON.stringify(st?.parentStationId)}`);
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
    for (const id of [...DAILY_POST_PRAYER_IDS, ...DAILY_PRE_PRAYER_IDS]) {
      const st = entry1920ById.get(id);
      if (!st || st.parentStationId !== "maghrib") {
        errors.push(`19:20 buildWorshipStations ID ${id}: expected 'maghrib', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of [...BEDTIME_ISHA_IDS, 461]) {
      const st = entry1920ById.get(id);
      if (!st || st.parentStationId !== "anytime_daily") {
        errors.push(`19:20 buildWorshipStations bedtime/untimed ID ${id}: expected 'anytime_daily', got ${JSON.stringify(st?.parentStationId)}`);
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

    // 5. Daylight hours 5 & 6 (IDs 453, 454) render as standalone_timed cards before Dhuhr
    const t1030 = new Date("2026-06-21T07:30:00Z"); // 10:30 Baghdad (before Dhuhr ~12:04)
    const stations1030 = buildWorshipStations(t1030);
    const entry1030ById = new Map(stations1030.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [453, 454]) {
      const st = entry1030ById.get(id);
      if (!st || st.parentStationId !== "standalone_timed" || !st.isStandaloneTimed) {
        errors.push(`10:30 day_hour ID ${id}: expected 'standalone_timed', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 6. Bayn starts at Fajr (cache key invalidation across Fajr & early bayn deeds stay in active bayn) + bedtime cache key invalidation
    const fajrMs = ctx1400.baseTimes.pt.fajr.getTime();
    const beforeFajr = new Date(fajrMs - 5 * 60000);
    const fajrPlus5 = new Date(fajrMs + 5 * 60000);
    const fajrPlus16 = new Date(fajrMs + 16 * 60000);
    const afterBayn = new Date(fajrMs + 25 * 60000);
    if (getWorshipCacheKey(beforeFajr) === getWorshipCacheKey(fajrPlus5)) {
      errors.push("Crossing fajr (bayn start) did not invalidate getWorshipCacheKey");
    }
    const stationsFajrPlus5 = buildWorshipStations(fajrPlus5);
    const coreFajrPlus5 = worshipCache.coreStations || [];
    const baynCoreAtFajr5 = getStationById(coreFajrPlus5, "bayn");
    if (!baynCoreAtFajr5 || baynCoreAtFajr5.time.getTime() !== fajrMs) {
      errors.push(`bayn core station must start at Fajr (${new Date(fajrMs).toISOString()}), got ${baynCoreAtFajr5?.time?.toISOString()}`);
    }
    const entryFajrPlus5 = new Map(stationsFajrPlus5.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [404, 410]) {
      const stEarly = entryFajrPlus5.get(id);
      if (!stEarly || stEarly.parentStationId !== "bayn") {
        errors.push(`Early bayn ID ${id} at fajr+5m: expected 'bayn', got ${JSON.stringify(stEarly?.parentStationId)}`);
      }
    }

    const midMs = ctx1400.baseTimes.sunnah.middleOfTheNight.getTime();
    const beforeBedtime = new Date(midMs - 30 * 60000);
    const inBedtime = new Date(midMs - 10 * 60000);
    if (getWorshipCacheKey(beforeBedtime) === getWorshipCacheKey(inBedtime)) {
      errors.push("Crossing middleOfTheNight - 25m did not invalidate getWorshipCacheKey");
    }

    // 7. Twilight ghuroob & sunset->maghrib practice deeds stay active at 19:20 (after sunset, before Maghrib) and roll to next day at 20:00 & 02:00
    const SUNSET_MAGHRIB_11 = [441, 550, 9, 447, 448, 554, 556, 557];
    const core1920 = worshipCache.coreStations || [];
    const ghuroob1920 = getStationById(core1920, "ghuroob");
    if (!ghuroob1920 || !(t1920 >= ghuroob1920.time && t1920 <= ghuroob1920.endTime)) {
      errors.push("19:20 (after sunset, before Maghrib): ghuroob core station must stay active until eveningPt.maghrib");
    }
    for (const id of SUNSET_MAGHRIB_11) {
      const st = entry1920ById.get(id);
      if (!st || !(t1920 >= st.time && t1920 <= st.endTime) || st.parentStationId !== "ghuroob") {
        errors.push(`19:20 sunset->maghrib ID ${id}: expected active window attached to ghuroob, got parent=${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const t2000 = new Date("2026-06-21T17:00:00Z"); // 20:00 Baghdad (after Maghrib ~19:35)
    const stations2000 = buildWorshipStations(t2000);
    const entry2000ById = new Map(stations2000.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [441, 550]) {
      const st = entry2000ById.get(id);
      const durMins = st ? Math.round((st.endTime.getTime() - st.time.getTime()) / 60000) : -1;
      if (!st || TzDate.getCivilDateKey(st.time, BAGHDAD_TZ) !== "2026-06-22" || durMins === 30) {
        errors.push(`20:00 sunset->maghrib ID ${id}: expected paired next-day astronomical window, got date=${st && TzDate.getCivilDateKey(st.time, BAGHDAD_TZ)} dur=${durMins}m`);
      }
    }

    // 8. Maghrib->Isha deeds (IDs 106, 181, 552) keep positive duration under showIshaOpt=false and invalidate at astronomical Isha
    const maghribPlus5 = new Date(ctx1400.baseTimes.pt.maghrib.getTime() + 5 * 60000);
    const ishaPlus5 = new Date(ctx1400.baseTimes.pt.isha.getTime() + 5 * 60000);
    const ctxMag5 = buildContextForTimestamp(maghribPlus5);
    for (const id of [106, 181, 552]) {
      const item = byId.get(id);
      if (!item) continue;
      const isEveOcc = id === 106 || id === 181;
      const { resolvedWindow, parentStationId } = resolveDeedStationDirect(item, ctxMag5, isEveOcc);
      const durMs = resolvedWindow ? (resolvedWindow.end.getTime() - resolvedWindow.start.getTime()) : 0;
      if (!resolvedWindow || durMs <= 0 || resolvedWindow.end.getTime() !== ctxMag5.scheduleCtx.eveningPt.isha.getTime()) {
        errors.push(`Maghrib+5m showIshaOpt=false ID ${id}: expected positive maghrib->isha window ending at astronomical isha, got durMs=${durMs}`);
      }
      if (parentStationId !== "maghrib") {
        errors.push(`Maghrib+5m ID ${id}: expected parentStationId 'maghrib', got ${JSON.stringify(parentStationId)}`);
      }
    }
    const bucketBeforeIsha = PrayerTiming.getPrayerPeriodBucket(maghribPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    const bucketAfterIsha = PrayerTiming.getPrayerPeriodBucket(ishaPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    if (bucketBeforeIsha === bucketAfterIsha) {
      errors.push(`Astronomical Isha transition under showIshaOpt=false did not change getPrayerPeriodBucket (both ${bucketBeforeIsha})`);
    }
    if (getWorshipCacheKey(maghribPlus5) === getWorshipCacheKey(ishaPlus5)) {
      errors.push("Astronomical Isha transition under showIshaOpt=false did not invalidate getWorshipCacheKey");
    }

    // 9. Runtime execution_window precedence guard (explicit schedule_mode:"anytime" daily etiquette 405-407 untimed; generic full-day 462-468 untimed; pre-midnight layl -> isha)
    // آداب الخلاء والوضوء والمسجد (405-407) صارت من صنف «تعلم» وخرجت من صفحة الأوقات
    for (const id of [405, 406, 407]) {
      if (entry1400ById.has(id)) {
        errors.push(`Times page: etiquette/learning ID ${id} must not appear on the daily timeline`);
      }
    }
    for (const id of [462, 463, 464, 465, 467]) {
      const st = entry1400ById.get(id);
      if (!st || !st.untimed || st.parentStationId !== "anytime_daily") {
        errors.push(`Runtime execution_window precedence: generic full-day ID ${id} must remain untimed (anytime_daily)`);
      }
    }
    const preMidFakeItem = {
      id: 9999,
      title: "دعاء قبل النوم",
      main: "أعمال الليل",
      type: "أدعية",
      schedule_mode: "timed",
      schedule_anchor: "layl",
      execution_window: { recurrence: "daily", start_anchor: "isha", end_anchor: "midnight", start_offset_mins: 10, end_offset_mins: 0 }
    };
    const preMidParent = WorshipSchedule.resolveParentStationId(preMidFakeItem, "timed", "layl", { isTalisman: false, isAntiSihr: false }, false, false, {
      resolvedWindow: { start: ctx1400.baseTimes.pt.isha, end: ctx1400.baseTimes.sunnah.middleOfTheNight, startAnchor: "isha", endAnchor: "midnight" },
      coreStations: ctx1400.coreStations,
      now: t1400
    });
    if (preMidParent !== "isha") {
      errors.push(`Pre-midnight window ending at midnight with legacy anchor 'layl': expected 'isha', got ${JSON.stringify(preMidParent)}`);
    }

    // 10. Weekly eve nocturnal windows (IDs 18, 51; reference_notes 17, 394 excluded) and dual weekly/annual match-origin (IDs 51, 304)
    const fridayEveNow = new Date("2026-12-17T15:30:00Z"); // Thursday 18:30 Baghdad (after sunset -> Friday Eve)
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const fridayEveStations = buildWorshipStations(fridayEveNow);
    const fridayEveById = new Map(fridayEveStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [18, 51]) {
      const st = fridayEveById.get(id);
      const durMs = st && st.time && st.endTime ? (st.endTime.getTime() - st.time.getTime()) : 0;
      if (!st || st.untimed || st.parentStationId !== "eve_deeds" || durMs <= 0) {
        errors.push(`Friday Eve weekly nocturnal ID ${id}: expected timed eve_deeds window, got untimed=${st?.untimed} parent=${JSON.stringify(st?.parentStationId)} durMs=${durMs}`);
      }
    }
    for (const refId of [17, 394]) {
      if (fridayEveById.has(refId)) {
        errors.push(`Friday Eve reference_note ID ${refId}: must not appear in scheduled worship stations`);
      }
    }
    const id51OnOrdFri = fridayEveById.get(51);
    if (!id51OnOrdFri || !id51OnOrdFri.isWeekly || id51OnOrdFri.isOccasion || WorshipSchedule.getDeedSpecificityTier(id51OnOrdFri) !== 3) {
      errors.push(`Ordinary Friday Eve ID 51: expected isWeekly=true isOccasion=false tier=3, got weekly=${id51OnOrdFri?.isWeekly} occ=${id51OnOrdFri?.isOccasion} tier=${id51OnOrdFri && WorshipSchedule.getDeedSpecificityTier(id51OnOrdFri)}`);
    }

    const shaban15EveNow = new Date("2027-01-22T16:30:00Z"); // Friday 19:30 Baghdad (after sunset -> Saturday Eve, 15 Sha'ban 1448 Eve)
    state.hijri = { year: 1448, month: 8, day: 15 };
    worshipCache.key = "";
    const shaban15Stations = buildWorshipStations(shaban15EveNow);
    const id51OnShaban15 = shaban15Stations.find(s => s.rawItem && s.rawItem.id === 51);
    if (!id51OnShaban15 || !id51OnShaban15.isOccasion || WorshipSchedule.getDeedSpecificityTier(id51OnShaban15) !== 1) {
      errors.push(`15 Sha'ban Eve ID 51: expected isOccasion=true tier=1, got occ=${id51OnShaban15?.isOccasion} tier=${id51OnShaban15 && WorshipSchedule.getDeedSpecificityTier(id51OnShaban15)}`);
    }

    const ordFridayDayNow = new Date("2026-12-18T07:00:00Z"); // Friday 10:00 Baghdad
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const ordFridayStations = buildWorshipStations(ordFridayDayNow);
    const id304OnOrdFri = ordFridayStations.find(s => s.rawItem && s.rawItem.id === 304);
    if (!id304OnOrdFri || !id304OnOrdFri.isWeekly || id304OnOrdFri.isOccasion || WorshipSchedule.getDeedSpecificityTier(id304OnOrdFri) !== 3) {
      errors.push(`Ordinary Friday ID 304: expected isWeekly=true isOccasion=false tier=3, got weekly=${id304OnOrdFri?.isWeekly} occ=${id304OnOrdFri?.isOccasion} tier=${id304OnOrdFri && WorshipSchedule.getDeedSpecificityTier(id304OnOrdFri)}`);
    }

    const shawwal1DayNow = new Date("2027-03-09T07:00:00Z"); // Tuesday 10:00 Baghdad (non-Friday -> 1 Shawwal 1448)
    state.hijri = { year: 1448, month: 10, day: 1 };
    worshipCache.key = "";
    const shawwal1Stations = buildWorshipStations(shawwal1DayNow);
    const id304OnShawwal1 = shawwal1Stations.find(s => s.rawItem && s.rawItem.id === 304);
    if (!id304OnShawwal1 || !id304OnShawwal1.isOccasion || WorshipSchedule.getDeedSpecificityTier(id304OnShawwal1) !== 1) {
      errors.push(`1 Shawwal ID 304: expected isOccasion=true tier=1, got occ=${id304OnShawwal1?.isOccasion} tier=${id304OnShawwal1 && WorshipSchedule.getDeedSpecificityTier(id304OnShawwal1)}`);
    }

    // 11. Explicit end_anchor in resolvePrayerTriggerWindow (Maghrib->Isha & Dhuhr->Asr) + astronomical Asr bucket split
    state.showAsrFadila = false;
    state.showIshaOpt = false;
    const dhuhrPlus5 = new Date(ctx1400.baseTimes.pt.dhuhr.getTime() + 5 * 60000);
    const asrPlus5 = new Date(ctx1400.baseTimes.pt.asr.getTime() + 5 * 60000);
    const ctxDhuhr5 = buildContextForTimestamp(dhuhrPlus5);
    for (const id of [150, 6, 442, 429]) {
      const item = byId.get(id);
      if (!item) continue;
      const { resolvedWindow } = resolveDeedStationDirect(item, ctxMag5, id === 150);
      if (!resolvedWindow || resolvedWindow.end.getTime() !== ctxMag5.scheduleCtx.eveningPt.isha.getTime()) {
        errors.push(`Prayer trigger end_anchor='isha' ID ${id}: expected end at astronomical Isha, got ${resolvedWindow?.end?.toISOString()}`);
      }
    }
    for (const id of [4, 439]) {
      const item = byId.get(id);
      if (!item) continue;
      const { resolvedWindow } = resolveDeedStationDirect(item, ctxDhuhr5, false);
      if (!resolvedWindow || resolvedWindow.end.getTime() !== ctxDhuhr5.scheduleCtx.dayPt.asr.getTime()) {
        errors.push(`Prayer trigger end_anchor='asr' ID ${id}: expected end at astronomical Asr, got ${resolvedWindow?.end?.toISOString()}`);
      }
    }
    const item573 = byId.get(573);
    if (item573) {
      const { resolvedWindow } = resolveDeedStationDirect(item573, ctxDhuhr5, false);
      const expectedStart = ctxDhuhr5.scheduleCtx.pt.dhuhr.getTime() - 5 * 60000;
      const expectedEnd = ctxDhuhr5.scheduleCtx.pt.dhuhr.getTime() + 20 * 60000;
      if (!resolvedWindow || resolvedWindow.start.getTime() !== expectedStart || resolvedWindow.end.getTime() !== expectedEnd) {
        errors.push(`Zawal trigger_position='before' ID 573: expected dhuhr-5m..dhuhr+20m, got ${resolvedWindow?.start?.toISOString()}..${resolvedWindow?.end?.toISOString()}`);
      }
    }
    for (const id of [3, 104]) {
      const item = byId.get(id);
      if (!item) continue;
      const { resolvedWindow } = resolveDeedStationDirect(item, ctxDhuhr5, false);
      if (!resolvedWindow || resolvedWindow.end.getTime() !== ctxDhuhr5.scheduleCtx.dayPt.sunset.getTime()) {
        errors.push(`Five-prayer trigger ID ${id} at Dhuhr: expected sunset end, got ${resolvedWindow?.end?.toISOString()}`);
      }
    }
    const bucketBeforeAsr = PrayerTiming.getPrayerPeriodBucket(dhuhrPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    const bucketAfterAsr = PrayerTiming.getPrayerPeriodBucket(asrPlus5, ctx1400.baseTimes, { showAsrFadila: false, showIshaOpt: false });
    if (bucketBeforeAsr === bucketAfterAsr) {
      errors.push(`Astronomical Asr transition under showAsrFadila=false did not change getPrayerPeriodBucket (both ${bucketBeforeAsr})`);
    }

    // 12. Exact next-transition expiry in worshipCache (isWorshipCacheValid & backward clock jump)
    worshipCache.key = "";
    worshipCache.stations = null;
    const revBefore = worshipCache.revision || 0;
    buildWorshipStations(dhuhrPlus5);
    if (!isWorshipCacheValid(dhuhrPlus5)) {
      errors.push("isWorshipCacheValid must return true immediately after buildWorshipStations");
    }
    if (!Number.isFinite(worshipCache.nextTransitionMs) || worshipCache.nextTransitionMs <= dhuhrPlus5.getTime()) {
      errors.push(`worshipCache.nextTransitionMs must be a finite future boundary (got ${worshipCache.nextTransitionMs})`);
    }
    if (isWorshipCacheValid(new Date(worshipCache.nextTransitionMs))) {
      errors.push("isWorshipCacheValid must return false at exact nextTransitionMs boundary");
    }
    if (Number.isFinite(worshipCache.validFromMs) && isWorshipCacheValid(new Date(worshipCache.validFromMs - 1))) {
      errors.push("isWorshipCacheValid must return false when clock steps backward before validFromMs");
    }
    const revAfterBuild = worshipCache.revision;
    if (!(revAfterBuild > revBefore)) {
      errors.push(`worshipCache.revision must increment on rebuild (${revBefore} -> ${revAfterBuild})`);
    }

    // 13. ID 182 (1–9 Dhu al-Hijjah) dual after-Fajr & before-Maghrib attachment + virtue reference_notes (39, 391, 396–400, 412, 425) exclusion
    const item182 = byId.get(182);
    if (!item182) {
      errors.push("Missing required deed ID 182 in data/mafatih_full.json");
    } else {
      const ctxMorning182 = buildContextForTimestamp(afterBayn);
      const morning182 = resolveDeedStationDirect(item182, ctxMorning182, false);
      if (
        !morning182.resolvedWindow ||
        morning182.resolvedWindow.startAnchor !== "fajr" ||
        morning182.resolvedWindow.endAnchor !== "sunrise" ||
        morning182.parentStationId !== "bayn"
      ) {
        errors.push(`ID 182 morning (fajr+25m): expected fajr->sunrise attached to 'bayn', got window=${morning182.resolvedWindow?.startAnchor}->${morning182.resolvedWindow?.endAnchor} parent=${JSON.stringify(morning182.parentStationId)}`);
      }
      const ctxGhuroob182 = buildContextForTimestamp(t1905);
      const ghuroob182 = resolveDeedStationDirect(item182, ctxGhuroob182, false);
      if (
        !ghuroob182.resolvedWindow ||
        ghuroob182.resolvedWindow.startAnchor !== "sunset" ||
        ghuroob182.resolvedWindow.endAnchor !== "maghrib" ||
        ghuroob182.parentStationId !== "ghuroob"
      ) {
        errors.push(`ID 182 Ghuroob (19:05): expected sunset->maghrib attached to 'ghuroob', got window=${ghuroob182.resolvedWindow?.startAnchor}->${ghuroob182.resolvedWindow?.endAnchor} parent=${JSON.stringify(ghuroob182.parentStationId)}`);
      }
    }
    for (const refVirtueId of [39, 391, 396, 397, 398, 399, 400, 412, 425]) {
      if (entry1400ById.has(refVirtueId) || entry1905ById.has(refVirtueId) || entry1920ById.has(refVirtueId)) {
        errors.push(`Virtue reference_note ID ${refVirtueId}: must not appear in scheduled worship stations`);
      }
    }

    // 14. Ramadan Sahar deeds (140, 141, 142, 144, 145) activate on an active card at last_third and move to sahar at Fajr-45m
    const ramadanBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-03-10T21:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const lastThirdPlus10 = new Date(ramadanBase.sunnah.lastThirdOfTheNight.getTime() + 10 * 60000);
    const saharActiveTime = new Date(ramadanBase.nextFajr.getTime() - 20 * 60000);
    state.hijri = { year: 1447, month: 9, day: 21 };
    worshipCache.key = "";
    const ramadanLastThirdStations = buildWorshipStations(lastThirdPlus10);
    const ramadanLastThirdCore = worshipCache.coreStations || [];
    const ramadanLastThirdById = new Map(ramadanLastThirdStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [140, 141, 142, 144, 145]) {
      const st = ramadanLastThirdById.get(id);
      const parentCore = st ? getStationById(ramadanLastThirdCore, st.parentStationId) : null;
      if (!st || !parentCore || lastThirdPlus10 < parentCore.time || lastThirdPlus10 > parentCore.endTime) {
        errors.push(`Ramadan last_third+10m ID ${id}: expected active parent station, got ${JSON.stringify(st?.parentStationId)}`);
      } else {
        const parentCat = WorshipSchedule.getStationFilterCategory(parentCore);
        if (parentCat === "nightPrayer" || parentCat === "nawafil") {
          errors.push(`Ramadan last_third+10m ID ${id}: parent station ${JSON.stringify(parentCore.id)} must remain visible under DEFAULT_TIMER_FILTERS (got category ${parentCat})`);
        }
      }
    }
    worshipCache.key = "";
    const ramadanSaharStations = buildWorshipStations(saharActiveTime);
    const ramadanSaharById = new Map(ramadanSaharStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [140, 141, 142, 144, 145]) {
      const st = ramadanSaharById.get(id);
      if (!st || st.parentStationId !== "sahar") {
        errors.push(`Ramadan Fajr-20m ID ${id}: expected parentStationId 'sahar', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    // 14b. Pre-prayer supplications (IDs 408, 571, 572) remain attached to their target prayer stations during [prayer - 5m, prayer) and do not spawn sahar on non-Ramadan nights
    const preFajrDayBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-07-21T09:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const fajrMinus10 = new Date(preFajrDayBase.pt.fajr.getTime() - 10 * 60000);
    const fajrMinus3 = new Date(preFajrDayBase.pt.fajr.getTime() - 3 * 60000);
    state.hijri = { year: 1448, month: 2, day: 6 };
    worshipCache.key = "";
    const fajrMinus10Stations = buildWorshipStations(fajrMinus10);
    const fajrMinus10ById = new Map(fajrMinus10Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = fajrMinus10ById.get(id);
      if (!st || st.parentStationId !== "subh") {
        errors.push(`Pre-Fajr (Fajr-10m) ID ${id}: expected parentStationId 'subh', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    worshipCache.key = "";
    const fajrMinus3Stations = buildWorshipStations(fajrMinus3);
    const fajrMinus3ById = new Map(fajrMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = fajrMinus3ById.get(id);
      if (!st || st.parentStationId !== "subh") {
        errors.push(`Pre-Fajr (Fajr-3m) ID ${id}: expected parentStationId 'subh', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    const fajrMinus3Filtered = WorshipSchedule.filterWorshipSchedule(
      worshipCache.coreStations || [],
      worshipCache.groupedMafatih || null,
      worshipCache.anytimeDeeds || [],
      WorshipSchedule.DEFAULT_TIMER_FILTERS
    );
    if (fajrMinus3Filtered.coreStations.some(s => s && s.id === "sahar")) {
      errors.push("Pre-Fajr (Fajr-3m non-Ramadan): filterWorshipSchedule must hide empty 'sahar' station");
    }

    const maghribMinus3 = new Date(preFajrDayBase.pt.maghrib.getTime() - 3 * 60000);
    worshipCache.key = "";
    const maghribMinus3Stations = buildWorshipStations(maghribMinus3);
    const maghribMinus3ById = new Map(maghribMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = maghribMinus3ById.get(id);
      if (!st || st.parentStationId !== "maghrib") {
        errors.push(`Pre-Maghrib (Maghrib-3m) ID ${id}: expected parentStationId 'maghrib', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }

    state.showAsrFadila = true;
    const asrMinus3 = new Date(preFajrDayBase.pt.asr.getTime() - 3 * 60000);
    worshipCache.key = "";
    const asrMinus3Stations = buildWorshipStations(asrMinus3);
    const asrMinus3ById = new Map(asrMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = asrMinus3ById.get(id);
      if (!st || st.parentStationId !== "asr") {
        errors.push(`Pre-Asr (Asr-3m, showAsrFadila=true) ID ${id}: expected parentStationId 'asr', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    state.showAsrFadila = false;

    state.showIshaOpt = true;
    const ishaMinus3 = new Date(preFajrDayBase.pt.isha.getTime() - 3 * 60000);
    worshipCache.key = "";
    const ishaMinus3Stations = buildWorshipStations(ishaMinus3);
    const ishaMinus3ById = new Map(ishaMinus3Stations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [408, 571, 572]) {
      const st = ishaMinus3ById.get(id);
      if (!st || st.parentStationId !== "isha") {
        errors.push(`Pre-Isha (Isha-3m, showIshaOpt=true) ID ${id}: expected parentStationId 'isha', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    state.showIshaOpt = false;

    // 15. Shared post-prayer deeds transition to Asr (showAsrFadila=true) and Isha (showIshaOpt=true)
    state.showAsrFadila = true;
    state.showIshaOpt = true;
    state.hijri = { year: 1447, month: 9, day: 10 };
    const asrPlus20 = new Date(ctx1400.baseTimes.pt.asr.getTime() + 20 * 60000);
    worshipCache.key = "";
    const asrFadilaStations = buildWorshipStations(asrPlus20);
    const asrFadilaById = new Map(asrFadilaStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [413, 438]) {
      const st = asrFadilaById.get(id);
      if (!st || st.parentStationId !== "asr") {
        errors.push(`showAsrFadila=true at Asr+20m ID ${id}: expected parentStationId 'asr', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    for (const id of [436, 437]) {
      if (asrFadilaById.has(id)) {
        errors.push(`Educational prostration ID ${id} must not be attached to prayer drawers (got ${JSON.stringify(asrFadilaById.get(id)?.parentStationId)})`);
      }
    }
    const ishaPlus20 = new Date(ctx1400.baseTimes.pt.isha.getTime() + 20 * 60000);
    worshipCache.key = "";
    const ishaOptStations = buildWorshipStations(ishaPlus20);
    const ishaOptById = new Map(ishaOptStations.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const id of [413, 438]) {
      const st = ishaOptById.get(id);
      if (!st || st.parentStationId !== "isha") {
        errors.push(`showIshaOpt=true at Isha+20m ID ${id}: expected parentStationId 'isha', got ${JSON.stringify(st?.parentStationId)}`);
      }
    }
    state.showAsrFadila = false;
    state.showIshaOpt = false;

    // 16. mafatihTimed stations in buildWorshipStations are sorted active-first
    const nonCoreTimed1400 = stations1400.filter(s => !s.isCore && !s.untimed && s.time && s.endTime);
    let sawNonActive = false;
    for (const st of nonCoreTimed1400) {
      const isAct = t1400 >= st.time && t1400 <= st.endTime;
      if (!isAct) sawNonActive = true;
      else if (sawNonActive) {
        errors.push(`buildWorshipStations mafatihTimed not sorted active-first: active ${st.id} appeared after non-active deed`);
        break;
      }
    }

    // 17. Manual nightPrayer offset shifts core layl station and resolveClassifiedWindow('layl') deeds together (v179)
    const shiftedSettings = {
      ...PrayerTiming.DEFAULT_TIMING_SETTINGS,
      adjustments: { ...(PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments || {}), nightPrayer: 45 }
    };
    const shiftedBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, t1400, shiftedSettings, { timeZone: BAGHDAD_TZ });
    const shiftedSchedCtx = WorshipSchedule.resolveScheduleTimeContext({
      now: t1400,
      baseTimes: shiftedBase
    });
    const shiftedLaylWin = WorshipSchedule.resolveClassifiedWindow("layl", shiftedSchedCtx);
    const expectedLaylStartMs = shiftedSchedCtx.eveningSunnah.nightPrayer.getTime();
    if (!shiftedLaylWin || shiftedLaylWin.start.getTime() !== expectedLaylStartMs) {
      errors.push(`Manual nightPrayer=+45m must shift resolveClassifiedWindow('layl') start to ${new Date(expectedLaylStartMs).toISOString()}, got ${shiftedLaylWin?.start?.toISOString()}`);
    }

    // 18. Friday evening Dua al-Asharat (ID 52) moves to ghuroob & dual-phase sunrise occasions (207, 257, 258, 259, 261, 262) route to anytimeDeeds during daytime and eve_deeds at night
    const friBase = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, new Date("2026-12-18T12:00:00Z"), PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ });
    const friPreSunset = new Date(friBase.pt.sunset.getTime() - 10 * 60000);
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const friStations = buildWorshipStations(friPreSunset);
    const id52Fri = friStations.find(s => s.rawItem && s.rawItem.id === 52);
    if (!id52Fri || id52Fri.parentStationId !== "ghuroob") {
      errors.push(`Friday sunset-10m Dua al-Asharat (ID 52): expected parentStationId 'ghuroob', got ${JSON.stringify(id52Fri?.parentStationId)}`);
    }
    const dualPhaseSunriseCases = [
      { id: 207, hijri: { year: 1448, month: 5, day: 1 }, dayNoonUtc: "2026-10-12T09:00:00Z", dayNow: new Date("2026-10-12T07:00:00Z") },
      { id: 257, hijri: { year: 1448, month: 7, day: 1 }, dayNoonUtc: "2026-12-11T09:00:00Z", dayNow: new Date("2026-12-11T07:00:00Z") },
      { id: 258, hijri: { year: 1448, month: 7, day: 15 }, dayNoonUtc: "2026-12-25T09:00:00Z", dayNow: new Date("2026-12-25T07:00:00Z") },
      { id: 259, hijri: { year: 1448, month: 8, day: 15 }, dayNoonUtc: "2027-01-23T09:00:00Z", dayNow: new Date("2027-01-23T07:00:00Z") },
      { id: 261, hijri: { year: 1448, month: 10, day: 1 }, dayNoonUtc: "2027-03-09T09:00:00Z", dayNow: new Date("2027-03-09T07:00:00Z") },
      { id: 262, hijri: { year: 1448, month: 12, day: 9 }, dayNoonUtc: "2027-05-15T09:00:00Z", dayNow: new Date("2027-05-15T07:00:00Z") }
    ];
    const dualPhaseEveNow = new Date("2026-07-01T16:30:00Z"); // 19:30 Baghdad (after sunset)
    for (const tc of dualPhaseSunriseCases) {
      state.hijri = { ...tc.hijri };
      worshipCache.key = "";
      const stList = buildWorshipStations(tc.dayNow);
      const entry = stList.find(s => s.rawItem && s.rawItem.id === tc.id);
      if (!entry || !entry.untimed || entry.parentStationId !== "anytime_daily") {
        errors.push(`Dual-phase sunrise occasion ID ${tc.id} during daytime: expected untimed anytime_daily, got untimed=${entry?.untimed} parent=${JSON.stringify(entry?.parentStationId)}`);
      }
      state.hijri = addHijriDays(tc.hijri, -1);
      worshipCache.key = "";
      const eveList = buildWorshipStations(dualPhaseEveNow);
      const eveEntry = eveList.find(s => s.rawItem && s.rawItem.id === tc.id);
      if (!eveEntry || eveEntry.untimed || eveEntry.parentStationId !== "eve_deeds") {
        errors.push(`Dual-phase sunrise occasion ID ${tc.id} on eve: expected timed eve_deeds, got untimed=${eveEntry?.untimed} parent=${JSON.stringify(eveEntry?.parentStationId)}`);
      }
    }

    // 19. showShuruq: true keeps genuine sub-day sunrise deed m-304 standalone_timed, m-9 in shuruq, and dual-phase sunrise..sunset occasions (207, 257, 258, 259, 261, 262) in anytimeDeeds during daytime
    state.showShuruq = true;
    state.showAsrFadila = true;
    const m304Case = { id: 304, hijri: { year: 1448, month: 7, day: 8 }, dayNoonUtc: "2026-12-18T09:00:00Z" };
    {
      const dayBase = PrayerTiming.computePrayerTimes(
        BAGHDAD_COORDS,
        new Date(m304Case.dayNoonUtc),
        PrayerTiming.DEFAULT_TIMING_SETTINGS,
        { timeZone: BAGHDAD_TZ }
      );
      const checkpoints = [
        { label: "shuruq", time: new Date(dayBase.pt.sunrise.getTime() + 30 * 60000) },
        { label: "mid-morning", time: new Date(dayBase.pt.sunrise.getTime() + 120 * 60000) },
        { label: "dhuhr", time: new Date(dayBase.pt.dhuhr.getTime() + 20 * 60000) },
        { label: "asr", time: new Date(dayBase.pt.asr.getTime() + 20 * 60000) }
      ];
      state.hijri = { ...m304Case.hijri };
      for (const cp of checkpoints) {
        worshipCache.key = "";
        const stList = buildWorshipStations(cp.time);
        const entry = stList.find(s => s.rawItem && s.rawItem.id === m304Case.id);
        if (!entry || entry.parentStationId !== "standalone_timed" || !entry.isStandaloneTimed) {
          errors.push(`showShuruq=true ${cp.label} ID ${m304Case.id}: expected 'standalone_timed', got parent=${JSON.stringify(entry?.parentStationId)} standalone=${entry?.isStandaloneTimed}`);
        }
        const filtered = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations,
          worshipCache.groupedMafatih,
          worshipCache.anytimeDeeds
        );
        const morningAttached = worshipCache.groupedMafatih.get("morning_deeds") || [];
        if (morningAttached.some(d => d && d.rawItem && d.rawItem.id === m304Case.id)) {
          errors.push(`showShuruq=true ${cp.label} ID ${m304Case.id}: must not attach to morning_deeds`);
        }
        if (filtered.coreStations.some(st => st && st.id === "morning_deeds")) {
          errors.push(`showShuruq=true ${cp.label} ID ${m304Case.id}: morning_deeds must remain hidden in filterWorshipSchedule`);
        }
      }
    }
    for (const tc of dualPhaseSunriseCases) {
      const dayBase = PrayerTiming.computePrayerTimes(
        BAGHDAD_COORDS,
        new Date(tc.dayNoonUtc),
        PrayerTiming.DEFAULT_TIMING_SETTINGS,
        { timeZone: BAGHDAD_TZ }
      );
      const checkpoints = [
        { label: "shuruq", time: new Date(dayBase.pt.sunrise.getTime() + 30 * 60000) },
        { label: "mid-morning", time: new Date(dayBase.pt.sunrise.getTime() + 120 * 60000) },
        { label: "dhuhr", time: new Date(dayBase.pt.dhuhr.getTime() + 20 * 60000) },
        { label: "asr", time: new Date(dayBase.pt.asr.getTime() + 20 * 60000) }
      ];
      state.hijri = { ...tc.hijri };
      for (const cp of checkpoints) {
        worshipCache.key = "";
        const stList = buildWorshipStations(cp.time);
        const entry = stList.find(s => s.rawItem && s.rawItem.id === tc.id);
        if (!entry || !entry.untimed || entry.parentStationId !== "anytime_daily") {
          errors.push(`showShuruq=true ${cp.label} dual-phase ID ${tc.id}: expected untimed 'anytime_daily', got untimed=${entry?.untimed} parent=${JSON.stringify(entry?.parentStationId)}`);
        }
        const filtered = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations,
          worshipCache.groupedMafatih,
          worshipCache.anytimeDeeds
        );
        const morningAttached = worshipCache.groupedMafatih.get("morning_deeds") || [];
        if (morningAttached.some(d => d && d.rawItem && d.rawItem.id === tc.id)) {
          errors.push(`showShuruq=true ${cp.label} dual-phase ID ${tc.id}: must not attach to morning_deeds`);
        }
        if (filtered.coreStations.some(st => st && st.id === "morning_deeds")) {
          errors.push(`showShuruq=true ${cp.label} dual-phase ID ${tc.id}: morning_deeds must remain hidden in filterWorshipSchedule`);
        }
      }
    }

    // Verify m-9 attaches to 'shuruq' during both pre-Shuruq (sunrise+10m) and active Shuruq (sunrise+20m) when showShuruq=true, and morning_deeds is absent
    const morningShuruqDay = PrayerTiming.computePrayerTimes(
      BAGHDAD_COORDS,
      new Date("2026-06-21T09:00:00Z"),
      PrayerTiming.DEFAULT_TIMING_SETTINGS,
      { timeZone: BAGHDAD_TZ }
    );
    for (const minsAfterSunrise of [10, 20]) {
      const m9ShuruqNow = new Date(morningShuruqDay.pt.sunrise.getTime() + minsAfterSunrise * 60000);
      const ctxM9Shuruq = buildContextForTimestamp(m9ShuruqNow, true);
      if (ctxM9Shuruq.coreStations.some(st => st && st.id === "morning_deeds")) {
        errors.push(`showShuruq=true at sunrise+${minsAfterSunrise}m: morning_deeds must not exist in coreStations`);
      }
      const m9Direct = resolveDeedStationDirect(byId.get(9), ctxM9Shuruq, false, true);
      if (m9Direct.parentStationId !== "shuruq") {
        errors.push(`showShuruq=true direct resolve ID 9 at sunrise+${minsAfterSunrise}m: expected 'shuruq', got ${JSON.stringify(m9Direct.parentStationId)}`);
      }
      state.hijri = { year: 1448, month: 1, day: 6 };
      worshipCache.key = "";
      const m9Stations = buildWorshipStations(m9ShuruqNow);
      const m9Entry = m9Stations.find(s => s.rawItem && s.rawItem.id === 9);
      if (!m9Entry || m9Entry.parentStationId !== "shuruq") {
        errors.push(`showShuruq=true buildWorshipStations ID 9 at sunrise+${minsAfterSunrise}m: expected 'shuruq', got ${JSON.stringify(m9Entry?.parentStationId)}`);
      }
      if ((worshipCache.coreStations || []).some(st => st && st.id === "morning_deeds")) {
        errors.push(`showShuruq=true buildWorshipStations at sunrise+${minsAfterSunrise}m: morning_deeds must not exist in coreStations`);
      }
    }

    // Verify direct resolveParentStationId without options (resolvedWindow/coreStations omitted)
    for (const id of [304, 207]) {
      const item = byId.get(id);
      const directNoOpts = WorshipSchedule.resolveParentStationId(item, "timed", "sunrise", classifyWorshipItem(item), true, false);
      if (directNoOpts !== "standalone_timed") {
        errors.push(`showShuruq=true resolveParentStationId without options ID ${id}: expected 'standalone_timed', got ${JSON.stringify(directNoOpts)}`);
      }
    }
    const classifiedOnlySunriseItem = { id: 9998, title: "ذكر عند الشروق", main: "أذكار الصباح", type: "أذكار" };
    const classifiedOnlyParent = WorshipSchedule.resolveParentStationId(classifiedOnlySunriseItem, "timed", "sunrise", { isTalisman: false, isAntiSihr: false }, true, false);
    if (classifiedOnlyParent !== "shuruq") {
      errors.push(`showShuruq=true classified-only sunrise deed without options: expected 'shuruq', got ${JSON.stringify(classifiedOnlyParent)}`);
    }
    state.showShuruq = false;
    state.showAsrFadila = false;

    // 20. Guard Subh prayer routing & bayn alignment: prayer triggers (#408, #433) stay in subh, while #404, #410, #182 (morning), and the 12 morning deeds route to bayn across fajr+5m, fajr+16m, fajr+25m, and 365-day simulation reports 0 non-prayer deeds in subh
    const MORNING_OFFSET14_IDS = [50, 52, 306, 447, 448, 549, 551, 552, 553, 554, 556, 557];
    state.hijri = { year: 1448, month: 12, day: 5 };
    worshipCache.key = "";
    const stationsFajr5DhuHijjah = buildWorshipStations(fajrPlus5);
    const entryFajr5DhuHijjahById = new Map(stationsFajr5DhuHijjah.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    worshipCache.key = "";
    const stationsFajr16DhuHijjah = buildWorshipStations(fajrPlus16);
    const entryFajr16DhuHijjahById = new Map(stationsFajr16DhuHijjah.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    worshipCache.key = "";
    const stationsAfterBayn = buildWorshipStations(afterBayn);
    const entryAfterBaynById = new Map(stationsAfterBayn.filter(s => s.rawItem).map(s => [s.rawItem.id, s]));
    for (const slice of [
      { label: "fajr+5m (12-5)", map: entryFajr5DhuHijjahById, has182: true },
      { label: "fajr+16m (12-5)", map: entryFajr16DhuHijjahById, has182: true },
      { label: "afterBayn (fajr+25m)", map: entryAfterBaynById, has182: true },
      { label: "14:00 daytime", map: entry1400ById, has182: false }
    ]) {
      const st433 = slice.map.get(433);
      if (!st433 || st433.parentStationId !== "subh" || st433.rawItem?.execution_window?.trigger_position !== "after") {
        errors.push(`Fajr routing ${slice.label} ID 433: expected parentStationId 'subh' with trigger_position 'after', got parent=${JSON.stringify(st433?.parentStationId)} pos=${JSON.stringify(st433?.rawItem?.execution_window?.trigger_position)}`);
      }
      const st404 = slice.map.get(404);
      if (!st404 || st404.parentStationId !== "bayn") {
        errors.push(`Fajr routing ${slice.label} ID 404: expected parentStationId 'bayn', got parent=${JSON.stringify(st404?.parentStationId)}`);
      }
      const st410 = slice.map.get(410);
      if (!st410 || st410.parentStationId !== "bayn") {
        errors.push(`Fajr routing ${slice.label} ID 410: expected parentStationId 'bayn', got parent=${JSON.stringify(st410?.parentStationId)}`);
      }
      if (slice.has182) {
        const st182 = slice.map.get(182);
        if (!st182 || st182.parentStationId !== "bayn") {
          errors.push(`Fajr routing ${slice.label} ID 182: expected parentStationId 'bayn', got parent=${JSON.stringify(st182?.parentStationId)}`);
        }
        for (const morningId of MORNING_OFFSET14_IDS) {
          const stMorning = slice.map.get(morningId);
          if (!stMorning || stMorning.parentStationId !== "bayn") {
            errors.push(`Fajr routing ${slice.label} morning ID ${morningId}: expected parentStationId 'bayn', got ${JSON.stringify(stMorning?.parentStationId)}`);
          }
        }
      }
    }
    const st408Fajr5 = entryFajr5DhuHijjahById.get(408);
    if (!st408Fajr5 || st408Fajr5.parentStationId !== "subh") {
      errors.push(`Fajr routing fajr+5m ID 408: expected parentStationId 'subh', got ${JSON.stringify(st408Fajr5?.parentStationId)}`);
    }
    for (const morningDuaId of [52, 447]) {
      const item = byId.get(morningDuaId);
      const directFajrParent = WorshipSchedule.resolveParentStationId(item, "timed", "fajr", classifyWorshipItem(item), false, false);
      if (directFajrParent !== "bayn") {
        errors.push(`Fajr routing direct resolveParentStationId ID ${morningDuaId}: expected 'bayn', got ${JSON.stringify(directFajrParent)}`);
      }
    }
    const st52At1905 = entry1905ById.get(52);
    const st447At1905 = entry1905ById.get(447);
    if (!st52At1905 || st52At1905.parentStationId !== "ghuroob") {
      errors.push(`Evening Ghuroob (19:05) ID 52: expected parentStationId 'ghuroob', got ${JSON.stringify(st52At1905?.parentStationId)}`);
    }
    if (!st447At1905 || st447At1905.parentStationId !== "ghuroob") {
      errors.push(`Evening Ghuroob (19:05) ID 447: expected parentStationId 'ghuroob', got ${JSON.stringify(st447At1905?.parentStationId)}`);
    }

    // 21. 365-day simulation: zero non-prayer deeds in subh across fajr+5m, fajr+16m, fajr+25m
    const simStart = new Date("2026-06-17T09:00:00Z");
    let simHijri = { year: 1448, month: 1, day: 1 };
    let nonPrayerSubhLeaks = 0;
    const leakSamples = [];
    for (let dayIdx = 0; dayIdx < 365; dayIdx++) {
      const dayUtc = new Date(simStart.getTime() + dayIdx * 86400000);
      const dayPt = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, dayUtc, PrayerTiming.DEFAULT_TIMING_SETTINGS, { timeZone: BAGHDAD_TZ }).pt;
      state.hijri = { ...simHijri };
      for (const offsetMins of [5, 16, 25]) {
        const sliceTime = new Date(dayPt.fajr.getTime() + offsetMins * 60000);
        worshipCache.key = "";
        buildWorshipStations(sliceTime);
        const subhDeeds = worshipCache.groupedMafatih.get("subh") || [];
        for (const deed of subhDeeds) {
          const ew = deed.rawItem && deed.rawItem.execution_window;
          const hasFajrTrig = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.includes("fajr"));
          const isExplicitTaqib = WorshipSchedule.normArSafe(deed.name || "").includes("تعقيب صلاه الصبح");
          if (!hasFajrTrig && !isExplicitTaqib) {
            nonPrayerSubhLeaks++;
            if (leakSamples.length < 5) {
              leakSamples.push(`day ${dayIdx} (${simHijri.month}-${simHijri.day}) fajr+${offsetMins}m ID ${deed.rawItem?.id}`);
            }
          }
        }
      }
      simHijri = addHijriDays(simHijri, 1);
    }
    if (nonPrayerSubhLeaks > 0) {
      errors.push(`365-day Subh simulation found ${nonPrayerSubhLeaks} non-prayer deed leaks into subh (samples: ${leakSamples.join(", ")})`);
    }

    // 22. Friday Dua al-Simat (ID 53) stays attached to ghuroob (never nafila_asr) and visible across -65m..-5m before sunset under DEFAULT_TIMER_FILTERS and nawafil: true
    const simatFriBase = PrayerTiming.computePrayerTimes(
      BAGHDAD_COORDS,
      new Date("2026-01-02T12:00:00Z"),
      PrayerTiming.DEFAULT_TIMING_SETTINGS,
      { timeZone: BAGHDAD_TZ }
    );
    state.hijri = { year: 1447, month: 7, day: 12 };
    const simatFilterCases = [
      { label: "DEFAULT_TIMER_FILTERS", filters: WorshipSchedule.DEFAULT_TIMER_FILTERS },
      { label: "nawafil=true", filters: { ...WorshipSchedule.DEFAULT_TIMER_FILTERS, nawafil: true } }
    ];
    for (const offsetMins of [-65, -55, -45, -30, -20, -14, -5]) {
      const sliceTime = new Date(simatFriBase.pt.sunset.getTime() + offsetMins * 60000);
      worshipCache.key = "";
      const friSliceStations = buildWorshipStations(sliceTime);
      const id53 = friSliceStations.find(s => s.rawItem && s.rawItem.id === 53);
      if (!id53 || id53.parentStationId !== "ghuroob") {
        errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m: expected parentStationId 'ghuroob', got ${JSON.stringify(id53?.parentStationId)}`);
      }
      const nafilaAsrRaw = worshipCache.groupedMafatih.get("nafila_asr") || [];
      if (nafilaAsrRaw.some(d => d && d.rawItem && d.rawItem.id === 53)) {
        errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m: must never map to 'nafila_asr'`);
      }
      for (const fc of simatFilterCases) {
        const filtered = WorshipSchedule.filterWorshipSchedule(
          worshipCache.coreStations || [],
          worshipCache.groupedMafatih || null,
          worshipCache.anytimeDeeds || [],
          fc.filters
        );
        const ghuroobVisible = filtered.coreStations.some(st => st && st.id === "ghuroob");
        const ghuroobDeeds = filtered.groupedMafatih.get("ghuroob") || [];
        const has53InGhuroob = ghuroobDeeds.some(d => d && d.rawItem && d.rawItem.id === 53);
        const nafilaAsrFiltered = filtered.groupedMafatih.get("nafila_asr") || [];
        const has53InNafilaAsr = nafilaAsrFiltered.some(d => d && d.rawItem && d.rawItem.id === 53);
        if (!ghuroobVisible || !has53InGhuroob) {
          errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m (${fc.label}): expected visible in 'ghuroob' (ghuroobVisible=${ghuroobVisible}, has53InGhuroob=${has53InGhuroob})`);
        }
        if (has53InNafilaAsr) {
          errors.push(`Friday Dua al-Simat (ID 53) at sunset${offsetMins}m (${fc.label}): must not appear under 'nafila_asr'`);
        }
      }
    }

    // 23. Split worshipCache: flipping showShuruq/showAsrFadila/showIshaOpt reuses dailyBase (0 lookupDayBucketIds calls) with exact parity to cold runs across all 8 toggle combinations
    const toMsOrNull = d => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null);
    const snapshotProjection = (stations) => {
      const groupedEntries = Array.from((worshipCache.groupedMafatih || new Map()).entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([stId, list]) => [
          stId,
          list.map(d => `${d.id}@${toMsOrNull(d.time)}:${toMsOrNull(d.endTime)}`)
        ]);
      return JSON.stringify({
        key: worshipCache.key,
        validFromMs: worshipCache.validFromMs,
        nextTransitionMs: worshipCache.nextTransitionMs,
        coreStations: (worshipCache.coreStations || []).map(st => ({
          id: st.id,
          name: st.name,
          time: toMsOrNull(st.time),
          endTime: toMsOrNull(st.endTime),
          fadilaEnd: toMsOrNull(st.fadilaEnd)
        })),
        stations: stations.map(st => ({
          id: st.id,
          parentStationId: st.parentStationId ?? null,
          isStandaloneTimed: Boolean(st.isStandaloneTimed),
          untimed: Boolean(st.untimed),
          scheduleAnchor: st.scheduleAnchor ?? null,
          time: toMsOrNull(st.time),
          endTime: toMsOrNull(st.endTime)
        })),
        groupedMafatih: groupedEntries,
        standaloneTimedDeeds: (worshipCache.standaloneTimedDeeds || []).map(d => `${d.id}@${toMsOrNull(d.time)}:${toMsOrNull(d.endTime)}`),
        anytimeDeeds: (worshipCache.anytimeDeeds || []).map(d => d.id),
        alertSpecials: worshipCache.alertSpecials || null
      });
    };

    const toggleCombos = [];
    for (const showShuruq of [false, true]) {
      for (const showAsrFadila of [false, true]) {
        for (const showIshaOpt of [false, true]) {
          toggleCombos.push({ showShuruq, showAsrFadila, showIshaOpt });
        }
      }
    }

    const parityDayBase = PrayerTiming.computePrayerTimes(
      BAGHDAD_COORDS,
      new Date("2026-12-18T09:00:00Z"),
      PrayerTiming.DEFAULT_TIMING_SETTINGS,
      { timeZone: BAGHDAD_TZ }
    );
    const paritySlices = [
      { label: "shuruq+20m", now: new Date(parityDayBase.pt.sunrise.getTime() + 20 * 60000), hijri: { year: 1448, month: 7, day: 8 } },
      { label: "asr-10m", now: new Date(parityDayBase.pt.asr.getTime() - 10 * 60000), hijri: { year: 1448, month: 7, day: 8 } },
      { label: "asr+20m", now: new Date(parityDayBase.pt.asr.getTime() + 20 * 60000), hijri: { year: 1448, month: 7, day: 8 } },
      { label: "isha+20m", now: new Date(parityDayBase.pt.isha.getTime() + 20 * 60000), hijri: { year: 1448, month: 7, day: 8 } }
    ];

    const origLookupDayBucketIds = WorshipSchedule.lookupDayBucketIds;
    try {
      for (const slice of paritySlices) {
        state.hijri = { ...slice.hijri };
        const coldSnapshots = new Map();
        for (let ci = 0; ci < toggleCombos.length; ci++) {
          const combo = toggleCombos[ci];
          state.showShuruq = combo.showShuruq;
          state.showAsrFadila = combo.showAsrFadila;
          state.showIshaOpt = combo.showIshaOpt;
          coreHooks.invalidateWorshipCache();
          if (worshipCache.dailyBase !== null || worshipCache.dailyBaseKey !== null) {
            errors.push(`Split cache ${slice.label}: invalidateWorshipCache must clear dailyBase and dailyBaseKey`);
          }
          const coldStations = buildWorshipStations(slice.now);
          coldSnapshots.set(ci, snapshotProjection(coldStations));
        }

        let lookupCalls = 0;
        WorshipSchedule.lookupDayBucketIds = function (...args) {
          lookupCalls++;
          return origLookupDayBucketIds.apply(this, args);
        };

        // Cold seed on combo 0
        state.showShuruq = toggleCombos[0].showShuruq;
        state.showAsrFadila = toggleCombos[0].showAsrFadila;
        state.showIshaOpt = toggleCombos[0].showIshaOpt;
        coreHooks.invalidateWorshipCache();
        buildWorshipStations(slice.now);
        const seededDailyBase = worshipCache.dailyBase;
        const seededDailyBaseKey = worshipCache.dailyBaseKey;
        if (!seededDailyBase || lookupCalls === 0) {
          errors.push(`Split cache ${slice.label}: initial cold build should populate dailyBase via lookupDayBucketIds (calls=${lookupCalls})`);
        }

        // Warm projections across combos 1..7 and back to 0
        lookupCalls = 0;
        const warmOrder = [1, 2, 3, 4, 5, 6, 7, 0];
        for (const ci of warmOrder) {
          const combo = toggleCombos[ci];
          state.showShuruq = combo.showShuruq;
          state.showAsrFadila = combo.showAsrFadila;
          state.showIshaOpt = combo.showIshaOpt;
          if (isWorshipCacheValid(slice.now)) {
            errors.push(`Split cache ${slice.label} combo ${ci}: isWorshipCacheValid must be false after toggle change`);
          }
          const revBeforeFlip = worshipCache.revision;
          const warmStations = buildWorshipStations(slice.now);
          if (worshipCache.revision !== revBeforeFlip + 1) {
            errors.push(`Split cache ${slice.label} combo ${ci}: revision must increment on toggle projection (${revBeforeFlip} -> ${worshipCache.revision})`);
          }
          if (!isWorshipCacheValid(slice.now)) {
            errors.push(`Split cache ${slice.label} combo ${ci}: isWorshipCacheValid must be true immediately after toggle projection`);
          }
          if (lookupCalls !== 0) {
            errors.push(`Split cache ${slice.label} combo ${ci}: toggle flip must reuse dailyBase without calling lookupDayBucketIds (got ${lookupCalls} calls)`);
            lookupCalls = 0;
          }
          if (worshipCache.dailyBase !== seededDailyBase || worshipCache.dailyBaseKey !== seededDailyBaseKey) {
            errors.push(`Split cache ${slice.label} combo ${ci}: dailyBase reference/key must remain reused across display toggle flips`);
          }
          const warmSnap = snapshotProjection(warmStations);
          const coldSnap = coldSnapshots.get(ci);
          if (warmSnap !== coldSnap) {
            errors.push(`Split cache ${slice.label} combo ${ci} (${JSON.stringify(combo)}): warm projection diverged from cold buildWorshipStations`);
          }
        }

        // Clearing worshipCache.key forces a fresh projection while still reusing dailyBase when base inputs are unchanged
        const revBeforeKeyClear = worshipCache.revision;
        worshipCache.key = "";
        lookupCalls = 0;
        buildWorshipStations(slice.now);
        if (worshipCache.revision !== revBeforeKeyClear + 1) {
          errors.push(`Split cache ${slice.label}: clearing worshipCache.key must force fresh projection and increment revision`);
        }
        if (lookupCalls !== 0 || worshipCache.dailyBase !== seededDailyBase) {
          errors.push(`Split cache ${slice.label}: clearing worshipCache.key without base input changes should still reuse dailyBase`);
        }
        // Changing a base input (Hijri date) must invalidate dailyBase even without invalidateWorshipCache()
        state.hijri = addHijriDays(slice.hijri, 1);
        buildWorshipStations(slice.now);
        if (lookupCalls === 0 || worshipCache.dailyBase === seededDailyBase) {
          errors.push(`Split cache ${slice.label}: changing state.hijri must rebuild dailyBase`);
        }

        WorshipSchedule.lookupDayBucketIds = origLookupDayBucketIds;
      }
    } finally {
      WorshipSchedule.lookupDayBucketIds = origLookupDayBucketIds;
      state.showShuruq = false;
      state.showAsrFadila = false;
      state.showIshaOpt = false;
    }

    // 24. Unconditional daily-base phase expiry boundaries (Iftar grace, twilight, midnight catchup) & backward clock jump invalidation
    const prevCalcSettings = state.calcSettings;
    const prevHijri = state.hijri;
    try {
      const IFTAR_GRACE_MS = 20 * 60000;
      const sunEveningProbe = new Date("2026-05-03T18:00:00Z"); // Sunday evening in Baghdad -> Monday fast
      const iftarScenarios = [
        {
          label: "default",
          settings: PrayerTiming.DEFAULT_TIMING_SETTINGS
        },
        {
          label: "isha-35m",
          settings: {
            ...PrayerTiming.DEFAULT_TIMING_SETTINGS,
            adjustments: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS.adjustments, isha: -35 }
          }
        }
      ];

      for (const sc of iftarScenarios) {
        state.calcSettings = sc.settings;
        state.hijri = null;
        coreHooks.invalidateWorshipCache();

        const dayBase = PrayerTiming.computePrayerTimes(
          BAGHDAD_COORDS,
          sunEveningProbe,
          sc.settings,
          { timeZone: BAGHDAD_TZ }
        );
        const sunsetMs = dayBase.pt.sunset.getTime();
        const maghribMs = dayBase.pt.maghrib.getTime();

        // 24a: Inside 20-minute Iftar grace on a non-fasting evening before a fasting Monday
        const inGrace = new Date(maghribMs + 5 * 60000);
        const graceEndPlus1 = new Date(maghribMs + IFTAR_GRACE_MS + 1);
        const postGrace = new Date(maghribMs + 25 * 60000);

        const stInGrace = buildWorshipStations(inGrace);
        const hasFastingInGrace = stInGrace.some(s => s.id === "imsak" || s.id === "iftar");
        if (hasFastingInGrace) {
          errors.push(`Iftar grace (${sc.label}): non-fasting Sunday evening inside grace must not show Monday fasting stations yet`);
        }
        if (!(worshipCache.nextTransitionMs <= maghribMs + IFTAR_GRACE_MS + 1)) {
          errors.push(`Iftar grace (${sc.label}): nextTransitionMs must be clamped <= maghrib+20m+1ms (got ${worshipCache.nextTransitionMs}, expected <= ${maghribMs + IFTAR_GRACE_MS + 1})`);
        }
        if (isWorshipCacheValid(graceEndPlus1)) {
          errors.push(`Iftar grace (${sc.label}): isWorshipCacheValid must become false at maghrib+20m+1ms`);
        }
        if (getWorshipCacheKey(inGrace) === getWorshipCacheKey(graceEndPlus1)) {
          errors.push(`Iftar grace (${sc.label}): getWorshipCacheKey must change across Iftar grace expiry`);
        }
        const stAfterGrace = buildWorshipStations(graceEndPlus1);
        const hasMondayImsak = stAfterGrace.some(s => s.id === "imsak");
        const hasMondayIftar = stAfterGrace.some(s => s.id === "iftar");
        if (!hasMondayImsak || !hasMondayIftar) {
          errors.push(`Iftar grace (${sc.label}): buildWorshipStations after grace expiry must surface Monday imsak & iftar stations`);
        }

        // Backward clock jump from post-grace back into Iftar grace must invalidate via validFromMs and key
        buildWorshipStations(postGrace);
        if (!(worshipCache.validFromMs >= maghribMs + IFTAR_GRACE_MS + 1)) {
          errors.push(`Iftar grace (${sc.label}): post-grace validFromMs must be >= maghrib+20m+1ms (got ${worshipCache.validFromMs})`);
        }
        if (isWorshipCacheValid(inGrace)) {
          errors.push(`Iftar grace (${sc.label}): backward clock jump into Iftar grace must invalidate worshipCache`);
        }

        // 24b: Sunset-to-Maghrib twilight expiry and backward clock jump
        const inTwilight = new Date(sunsetMs + Math.floor((maghribMs - sunsetMs) / 2));
        const afterMaghrib1ms = new Date(maghribMs + 1);
        coreHooks.invalidateWorshipCache();
        buildWorshipStations(inTwilight);
        if (!(worshipCache.nextTransitionMs <= maghribMs + 1)) {
          errors.push(`Twilight (${sc.label}): nextTransitionMs must be clamped <= maghrib+1ms (got ${worshipCache.nextTransitionMs})`);
        }
        if (isWorshipCacheValid(afterMaghrib1ms)) {
          errors.push(`Twilight (${sc.label}): isWorshipCacheValid must become false at maghrib+1ms`);
        }
        if (getWorshipCacheKey(inTwilight) === getWorshipCacheKey(afterMaghrib1ms)) {
          errors.push(`Twilight (${sc.label}): getWorshipCacheKey must change across sunset-to-Maghrib twilight expiry`);
        }
        buildWorshipStations(inGrace);
        if (!(worshipCache.validFromMs >= maghribMs + 1)) {
          errors.push(`Twilight (${sc.label}): post-Maghrib validFromMs must be >= maghrib+1ms (got ${worshipCache.validFromMs})`);
        }
        if (isWorshipCacheValid(inTwilight)) {
          errors.push(`Twilight (${sc.label}): backward clock jump into twilight must invalidate worshipCache`);
        }
      }

      // 24c: Pre-Fajr midnight catchup expiry invalidates both cache key and validity window
      const prevCoords = state.coords;
      const prevTz = state.cityTimeZone;
      try {
        const madridCoords = { lat: 40.4168, lng: -3.7038 };
        const madridTz = "Europe/Madrid";
        state.coords = madridCoords;
        state.cityTimeZone = madridTz;
        state.calcSettings = PrayerTiming.DEFAULT_TIMING_SETTINGS;
        state.hijri = null;
        coreHooks.invalidateWorshipCache();
        const preFajrProbe = new Date("2026-06-21T01:00:00Z"); // 03:00 Madrid (pre-Fajr; astronomical midnight ~01:22 local)
        const preFajrBase = PrayerTiming.computePrayerTimes(
          madridCoords,
          preFajrProbe,
          PrayerTiming.DEFAULT_TIMING_SETTINGS,
          { timeZone: madridTz }
        );
        const prevEveningBase = PrayerTiming.computePrayerTimes(
          madridCoords,
          PrayerTiming.shiftCalendarDate(preFajrProbe, -1, madridTz),
          PrayerTiming.DEFAULT_TIMING_SETTINGS,
          { timeZone: madridTz }
        );
        const ongoingMid = PrayerTiming.computeNightBoundaries(prevEveningBase.pt.sunset, preFajrBase.pt.fajr).middleOfTheNight;
        const inMidCatchup = new Date(ongoingMid.getTime() + 60000);
        const afterMidCatchup = new Date(ongoingMid.getTime() + ALERT_CATCHUP_MS + 1);
        buildWorshipStations(inMidCatchup);
        if (!(worshipCache.nextTransitionMs <= ongoingMid.getTime() + ALERT_CATCHUP_MS + 1)) {
          errors.push(`Midnight catchup: nextTransitionMs must be clamped <= midnight+ALERT_CATCHUP_MS+1 (got ${worshipCache.nextTransitionMs})`);
        }
        if (isWorshipCacheValid(afterMidCatchup)) {
          errors.push("Midnight catchup: isWorshipCacheValid must become false at midnight+ALERT_CATCHUP_MS+1");
        }
        if (getWorshipCacheKey(inMidCatchup) === getWorshipCacheKey(afterMidCatchup)) {
          errors.push("Midnight catchup: getWorshipCacheKey must change across midnight catchup expiry");
        }
      } finally {
        state.coords = prevCoords;
        state.cityTimeZone = prevTz;
      }
    } finally {
      state.calcSettings = prevCalcSettings;
      state.hijri = prevHijri;
      coreHooks.invalidateWorshipCache();
    }

    }
  );

  return {
    name: "dynamic-station-attachment",
    ok: errors.length === 0,
    errors,
    summary: "Dhuhr (8 post-prayer + 5 dual-phase), Ghuroob (11 morning-evening), post-sunset Maghrib (8 post-prayer + ID 427), Ghuroob bucket invalidation, and v143 cache lockstep verified"
  };
}

await runCli(import.meta.url, validateDynamicStationAttachment);
