// Core prayer timing & hero worship station calculation (lean static boot module for Home).
import TzDate, { pickValidSunset, isValidDateObj, resolveIslamicDayContext as tzResolveIslamicDayContext, computeShuruqStart, CARRIED_EVENING_COMPLETION_STATION_IDS, resolveCombinedPrayerStarts, computeNafilahStartTimes, getFastingDayRuling, getFastingDayInfo } from "./tz-calc.js";
import { coreHooks, state, isValidCoords, normAr, getOrComputeItemNormField, normalizeTimerFilters, OBLIGATORY_PRAYER_IDS, NAWAFIL_ALERT_STATION_IDS, NAWAFIL_TIMED_DEED_IDS } from "./state.js";
import AstroEngine, {
  computeNightBoundaries,
  getSunsetBoundaries,
  invalidateSunsetBoundaryCache
} from "./astro-engine.js";
import {
  getActiveTimeZone,
  computeAutoHijriDate,
  addHijriDays,
  addHijriDateKeyDays,
  getHijriDateKey,
  getCivilWorshipDayKey,
  getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS
} from "./core-app.js";

function addMins(d, m) {
  return new Date(d.getTime() + m * 60000);
}


function hasValidMidnight(sunnahObj) {
  return Boolean(sunnahObj && isValidDateObj(sunnahObj.middleOfTheNight));
}

function hasValidNightPrayer(sunnahObj) {
  return Boolean(sunnahObj && isValidDateObj(sunnahObj.nightPrayer));
}

function firstValidDate(...candidates) {
  for (let i = 0; i < candidates.length; i++) {
    if (isValidDateObj(candidates[i])) return candidates[i];
  }
  return null;
}

function resolveNocturnalPhaseFlags(now, pt, prevSunsetBoundary) {
  const boundary = pickValidSunset(pt);
  const isAfterSunset = Boolean(boundary && now >= boundary);
  const isBeforePrevSunset = !isAfterSunset && Boolean(prevSunsetBoundary && now < prevSunsetBoundary);
  const isPreFajr = !isAfterSunset && !isBeforePrevSunset && Boolean(pt && isValidDateObj(pt.fajr) && now < pt.fajr);
  return { boundary, isAfterSunset, isBeforePrevSunset, isPreFajr };
}

function resolvePrecomputedOngoingNight(baseTimes, requireValidMidnight = false) {
  if (!baseTimes) return null;
  if (requireValidMidnight) {
    return hasValidMidnight(baseTimes.ongoingNight) ? baseTimes.ongoingNight
      : (hasValidMidnight(baseTimes.prevSunnah) ? baseTimes.prevSunnah : null);
  }
  return baseTimes.ongoingNight || baseTimes.prevSunnah || null;
}

function resolveScheduleTimeContext({
  now = new Date(),
  baseTimes = null,
  prevBaseTimes = null,
  nextBaseTimes = null,
  ongoingSunnah = null,
  showAsrFadila = false,
  showIshaOpt = false
} = {}) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const calendarDayPt = (baseTimes && baseTimes.pt) || null;
  const calendarDaySunnah = (baseTimes && baseTimes.sunnah) || null;
  const prevSunsetBoundary = pickValidSunset(prevBaseTimes && prevBaseTimes.pt)
    || (baseTimes && isValidDateObj(baseTimes.prevSunset) ? baseTimes.prevSunset : null);
  const { isAfterSunset, isBeforePrevSunset, isPreFajr } = resolveNocturnalPhaseFlags(ref, calendarDayPt, prevSunsetBoundary);

  const prevPt = (prevBaseTimes && prevBaseTimes.pt) || null;
  const dayPt = (isBeforePrevSunset && prevPt)
    ? prevPt
    : calendarDayPt;

  const prevSunset = isPreFajr ? prevSunsetBoundary : null;

  const computedOngoing = (isPreFajr && isValidDateObj(prevSunset) && dayPt && isValidDateObj(dayPt.fajr))
    ? computeNightBoundaries(prevSunset, dayPt.fajr)
    : null;

  const ongoingNight = isPreFajr
    ? ((hasValidMidnight(ongoingSunnah) && hasValidNightPrayer(ongoingSunnah)) ? ongoingSunnah
      : resolvePrecomputedOngoingNight(baseTimes, true)
      || (hasValidMidnight(ongoingSunnah) ? ongoingSunnah : null)
      || (hasValidMidnight(prevBaseTimes && prevBaseTimes.sunnah) ? prevBaseTimes.sunnah : null)
      || (hasValidMidnight(computedOngoing) ? computedOngoing : null)
      || (prevBaseTimes && prevBaseTimes.sunnah)
      || calendarDaySunnah)
    : (resolvePrecomputedOngoingNight(baseTimes)
      || (prevBaseTimes && prevBaseTimes.sunnah)
      || null);

  const isOngoingEveningBeforeLegalMidnight = Boolean(
    isPreFajr &&
    hasValidMidnight(ongoingNight) &&
    ref < ongoingNight.middleOfTheNight &&
    prevPt
  );
  const eveningPt = isOngoingEveningBeforeLegalMidnight ? prevPt : dayPt;

  const eveningSunnah = (isBeforePrevSunset && prevBaseTimes && prevBaseTimes.sunnah)
    ? prevBaseTimes.sunnah
    : (isOngoingEveningBeforeLegalMidnight ? ongoingNight : calendarDaySunnah);

  const fallbackDayFajr = dayPt && isValidDateObj(dayPt.fajr) ? addMins(dayPt.fajr, 1440) : null;
  const nextFajr = isBeforePrevSunset
    ? firstValidDate(prevBaseTimes?.nextFajr, calendarDayPt?.fajr, fallbackDayFajr)
    : firstValidDate(
      baseTimes?.nextFajr,
      nextBaseTimes?.pt?.fajr,
      fallbackDayFajr
    );

  const schedulePt = dayPt;

  const { asrStart, ishaStart } = resolveCombinedPrayerStarts({ dayPt, eveningPt, showAsrFadila, showIshaOpt });
  const endOfNight = eveningSunnah ? eveningSunnah.middleOfTheNight : null;
  const eveSunset = pickValidSunset(eveningPt);
  const dhuhrEnd = dayPt ? endBeforeNextPrayer(dayPt.sunset, dayPt.dhuhr) : null;
  const maghribEnd = eveningPt ? endBeforeNextPrayer(endOfNight, eveningPt.maghrib) : null;

  return {
    now: ref,
    isAfterSunset,
    isBeforePrevSunset,
    isPreFajr,
    isOngoingEveningBeforeLegalMidnight,
    calendarDayPt,
    calendarDaySunnah,
    dayPt,
    eveningPt,
    eveningSunnah,
    upcomingEveningSunnah: calendarDaySunnah,
    ongoingNight,
    ongoingSunnah: ongoingNight,
    prevSunnah: ongoingNight,
    prevPt,
    prevSunset,
    nextFajr,
    schedulePt,
    pt: schedulePt,
    sunnah: eveningSunnah,
    asrStart,
    ishaStart,
    endOfNight,
    dhuhrEnd,
    maghribEnd,
    eveSunset,
    eveningSunset: eveSunset
  };
}

function clampWindow(start, end) {
  return isValidDateObj(start) && isValidDateObj(end) && start.getTime() > end.getTime()
    ? { start: end, end }
    : { start, end };
}

const normArSafe = normAr;

function getItemNormField(it, cacheProp, rawProp) {
  if (!it || typeof it !== "object") return "";
  const sf = typeof coreHooks !== "undefined" && typeof coreHooks.getItemSearchFields === "function"
    ? coreHooks.getItemSearchFields(it)
    : null;
  if (sf && typeof sf[cacheProp] === "string") return sf[cacheProp];
  return getOrComputeItemNormField(it, cacheProp, rawProp);
}

const arWordRegexCache = new Map();

function hasArWord(text, stem) {
  if (!text) return false;
  let re = arWordRegexCache.get(stem);
  if (!re) {
    re = new RegExp(`(?:^|[\\s،.:؛()«»\\-/])(?:و|ف|ب|ل|ك)?(?:ال)?${stem}(?=$|[\\s،.:؛()«»\\-/])`);
    arWordRegexCache.set(stem, re);
  }
  return re.test(text);
}

function resolveStationWindows({
  scheduleCtx = null,
  pt,
  sunnah,
  ongoingNight = null,
  dayPt = pt,
  eveningPt = pt,
  eveningSunnah = sunnah,
  ongoingSunnah = null,
  prevSunnah = null,
  prevSunset = null,
  nextFajr,
  nightStart = null,
  nightEnd: nightEndOverride = null,
  eveSunset = null,
  eveningSunset = null,
  now = new Date(),
  isAfterSunset = false,
  isPreFajr: isPreFajrArg,
  isRamadan = false,
  sunsetLeadMins = 15
} = {}) {
  const ctx = scheduleCtx && typeof scheduleCtx === "object" ? scheduleCtx : null;
  const effectiveNow = now !== null ? now : (ctx ? ctx.now : new Date());
  const effectiveIsAfterSunset = typeof isAfterSunset === "boolean"
    ? (isAfterSunset || Boolean(ctx && ctx.isAfterSunset))
    : Boolean(ctx && ctx.isAfterSunset);
  const effectiveDayPt = dayPt || (ctx && ctx.dayPt) || pt || (ctx && ctx.pt) || eveningPt || (ctx && ctx.eveningPt);
  const effectiveEveningPt = eveningPt || (ctx && ctx.eveningPt) || effectiveDayPt;
  const effectiveEveningSunnah = eveningSunnah || (ctx && ctx.eveningSunnah) || sunnah || (ctx && ctx.sunnah);
  const effectivePrevSunset = prevSunset || (ctx && ctx.prevSunset) || null;
  const effectiveNextFajr = nextFajr || (ctx && ctx.nextFajr) || addMins(effectiveDayPt.fajr, 24 * 60);
  const effectiveOngoingSunnah = ongoingSunnah
    || ongoingNight
    || prevSunnah
    || (ctx && (ctx.ongoingSunnah || ctx.ongoingNight || ctx.prevSunnah))
    || (effectivePrevSunset ? computeNightBoundaries(effectivePrevSunset, effectiveDayPt.fajr) : null)
    || effectiveEveningSunnah;

  const isPreFajr = typeof isPreFajrArg === "boolean"
    ? isPreFajrArg
    : (ctx && typeof ctx.isPreFajr === "boolean"
      ? ctx.isPreFajr
      : (!effectiveIsAfterSunset && effectiveNow < effectiveDayPt.fajr));
  const ongoingMidnight = (isPreFajr && hasValidMidnight(effectiveOngoingSunnah))
    ? effectiveOngoingSunnah.middleOfTheNight
    : effectiveEveningSunnah.middleOfTheNight;

  const capAtDhuhr = rawEnd => (isValidDateObj(rawEnd) && isValidDateObj(effectiveDayPt.dhuhr))
    ? new Date(Math.min(rawEnd.getTime(), effectiveDayPt.dhuhr.getTime()))
    : rawEnd;

  const morningDeedsStart = effectiveDayPt.fajr;
  const morningDeedsEndCapped = capAtDhuhr(isValidDateObj(effectiveDayPt.sunrise) ? addMins(effectiveDayPt.sunrise, 35) : effectiveDayPt.dhuhr);
  const morningDeedsEnd = (isValidDateObj(morningDeedsStart) && isValidDateObj(morningDeedsEndCapped) && morningDeedsEndCapped.getTime() < morningDeedsStart.getTime())
    ? morningDeedsStart
    : morningDeedsEndCapped;
  const morningDeeds = { start: morningDeedsStart, end: morningDeedsEnd };

  const sunriseEnd = capAtDhuhr(isValidDateObj(effectiveDayPt.sunrise) ? addMins(effectiveDayPt.sunrise, 60) : effectiveDayPt.dhuhr);
  const sunrise = clampWindow(computeShuruqStart(effectiveDayPt) || addMins(effectiveDayPt.sunrise, 15), sunriseEnd);

  const daySunsetBoundary = pickValidSunset(effectiveDayPt);
  const eveningSunsetBoundary = pickValidSunset(effectiveEveningPt);
  const explicitEveSunset = eveSunset || eveningSunset || null;
  const nightEnd = isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr;
  const rawNightSpan = (nightStart && nightEndOverride)
    ? { start: nightStart, end: nightEndOverride }
    : {
      start: isPreFajr
        ? (effectivePrevSunset
          || explicitEveSunset
          || (effectiveEveningPt !== effectiveDayPt ? eveningSunsetBoundary : null)
          || (daySunsetBoundary ? addMins(daySunsetBoundary, -1440) : null))
        : (explicitEveSunset || eveningSunsetBoundary || daySunsetBoundary),
      end: nightEnd
    };
  const eveDeeds = clampWindow(rawNightSpan.start, rawNightSpan.end);

  const sunsetPt = (effectiveEveningPt && isValidDateObj(effectiveEveningPt.maghrib) && effectiveNow <= effectiveEveningPt.maghrib)
    ? effectiveEveningPt
    : effectiveDayPt;
  const sunset = clampWindow(
    addMins(sunsetPt.sunset || effectiveDayPt.sunset, -sunsetLeadMins),
    isValidDateObj(sunsetPt.maghrib) ? sunsetPt.maghrib : effectiveDayPt.maghrib
  );

  const nightFloorMs = isValidDateObj(eveDeeds.start) ? eveDeeds.start.getTime() : -Infinity;
  const activeSunnah = isPreFajr ? effectiveOngoingSunnah : effectiveEveningSunnah;
  const laylStartRaw = (activeSunnah && isValidDateObj(activeSunnah.nightPrayer))
    ? activeSunnah.nightPrayer
    : ongoingMidnight;
  const laylStart = (isValidDateObj(laylStartRaw) && isValidDateObj(nightEnd))
    ? new Date(Math.min(nightEnd.getTime(), Math.max(nightFloorMs, laylStartRaw.getTime())))
    : laylStartRaw;
  const layl = { start: laylStart, end: nightEnd };

  const saharFloorMs = isValidDateObj(ongoingMidnight) ? Math.max(nightFloorMs, ongoingMidnight.getTime()) : nightFloorMs;
  const saharStartRaw = (isRamadan && activeSunnah && isValidDateObj(activeSunnah.lastThirdOfTheNight))
    ? activeSunnah.lastThirdOfTheNight
    : addMins(nightEnd, -45);
  const saharStart = isValidDateObj(nightEnd)
    ? new Date(Math.min(nightEnd.getTime(), Math.max(saharFloorMs, saharStartRaw.getTime())))
    : saharStartRaw;
  const sahar = { start: saharStart, end: nightEnd };

  return {
    ctx,
    effectiveDayPt,
    effectiveEveningPt,
    effectiveEveningSunnah,
    morningDeeds,
    sunrise,
    rawNightSpan,
    eveDeeds,
    sunset,
    layl,
    sahar
  };
}

const NOCTURNAL_COMPLETION_STATION_IDS = new Set(["eve_deeds", "layl", "sahar"]);

function resolveStationCompletionDayKey(stationId, {
  civilDayKey = "",
  nightDayKey = "",
  isOngoingEveningBeforeLegalMidnight = false,
  isBeforePrevSunset = false
} = {}) {
  if (NOCTURNAL_COMPLETION_STATION_IDS.has(stationId)) {
    return nightDayKey || civilDayKey || "";
  }
  if (isBeforePrevSunset || (isOngoingEveningBeforeLegalMidnight && CARRIED_EVENING_COMPLETION_STATION_IDS.has(stationId))) {
    return (civilDayKey ? addHijriDateKeyDays(civilDayKey, -1) : "") || civilDayKey || "";
  }
  return civilDayKey || "";
}

function buildCoreWorshipStations(opts = {}) {
  const {
    asrStart: asrStartArg,
    ishaStart: ishaStartArg,
    endOfNight: endOfNightArg,
    dhuhrEnd: dhuhrEndArg,
    maghribEnd: maghribEndArg,
    showShuruq = false,
    showAsrFadila = false,
    showIshaOpt = false,
    civilDayKey: civilDayKeyArg = "",
    nightDayKey: nightDayKeyArg = "",
    isOngoingEveningBeforeLegalMidnight: ongoingEveningArg,
    isBeforePrevSunset: beforePrevSunsetArg
  } = opts;
  const {
    ctx,
    effectiveDayPt,
    effectiveEveningPt,
    effectiveEveningSunnah,
    morningDeeds,
    sunrise,
    eveDeeds,
    sunset: ghuroob,
    layl,
    sahar
  } = resolveStationWindows({ ...opts, sunsetLeadMins: 15 });
  const isOngoingEvening = typeof ongoingEveningArg === "boolean"
    ? ongoingEveningArg
    : Boolean(ctx && ctx.isOngoingEveningBeforeLegalMidnight);
  const isBeforePrevSunset = typeof beforePrevSunsetArg === "boolean"
    ? beforePrevSunsetArg
    : Boolean(ctx && ctx.isBeforePrevSunset);
  const civilDayKey = civilDayKeyArg || getCivilWorshipDayKey(opts.now || (ctx && ctx.now) || new Date());
  const nightDayKey = nightDayKeyArg || civilDayKey;

  const combinedStarts = resolveCombinedPrayerStarts({
    dayPt: effectiveDayPt,
    eveningPt: effectiveEveningPt,
    showAsrFadila,
    showIshaOpt
  });
  const asrStart = asrStartArg || (ctx && ctx.asrStart) || combinedStarts.asrStart;
  const ishaStart = ishaStartArg || (ctx && ctx.ishaStart) || combinedStarts.ishaStart;
  const endOfNight = endOfNightArg || (ctx && ctx.endOfNight) || effectiveEveningSunnah.middleOfTheNight;
  const {
    nafila_fajr: nafilaFajrStart,
    nafila_asr: nafilaAsrStart,
    nafila_maghrib: nafilaMaghribStart,
    ghufayla: ghufaylaStart,
    watira: watiraStart
  } = computeNafilahStartTimes({
    dayPt: effectiveDayPt,
    eveningPt: effectiveEveningPt,
    eveningSunnah: effectiveEveningSunnah,
    showAsrFadila,
    showIshaOpt,
    ishaStart,
    endOfNight
  });

  const dayAnchorField = isValidDateObj(effectiveDayPt.dhuhr) ? { dayAnchor: effectiveDayPt.dhuhr } : {};
  const mkStation = (id, name, kind, category, time, endTime, stepCount, extra) => ({
    id,
    name,
    kind,
    category,
    isCore: true,
    time,
    endTime,
    stepCount,
    completionDayKey: resolveStationCompletionDayKey(id, {
      civilDayKey,
      nightDayKey,
      isOngoingEveningBeforeLegalMidnight: isOngoingEvening,
      isBeforePrevSunset
    }),
    ...extra
  });
  const mkDay = (id, name, kind, category, time, endTime, stepCount, extra) =>
    mkStation(id, name, kind, category, time, endTime, stepCount, { ...dayAnchorField, ...extra });
  const eveningNightStart = pickValidSunset(effectiveEveningPt) || eveDeeds.start;
  const mkEvening = (id, name, kind, category, time, endTime, stepCount, extra) =>
    mkStation(id, name, kind, category, time, endTime, stepCount, { nightStart: eveningNightStart, ...extra });
  const mkNight = (id, name, kind, category, time, endTime, stepCount, extra) =>
    mkStation(id, name, kind, category, time, endTime, stepCount, { nightStart: eveDeeds.start, ...extra });

  const dhuhrEnd = (isValidDateObj(dhuhrEndArg) && dhuhrEndArg)
    || (ctx && isValidDateObj(ctx.dhuhrEnd) && ctx.dhuhrEnd)
    || endBeforeNextPrayer(effectiveDayPt.sunset, effectiveDayPt.dhuhr);
  const maghribEnd = (isValidDateObj(maghribEndArg) && maghribEndArg)
    || (ctx && isValidDateObj(ctx.maghribEnd) && ctx.maghribEnd)
    || endBeforeNextPrayer(endOfNight, effectiveEveningPt.maghrib);

  return [
    mkDay("nafila_fajr", "نافلة الفجر", "ركعتان", "deed", nafilaFajrStart, effectiveDayPt.sunrise, 4),
    mkDay("subh", "صلاة الصبح", "فريضة • ركعتان", "prayer", effectiveDayPt.fajr, effectiveDayPt.sunrise, 4),
    mkDay("morning_deeds", "أعمال الصباح", "أعمال وأدعية صباحية", "deed", morningDeeds.start, morningDeeds.end, 2, { heroEligible: false }),
    ...(showShuruq ? [mkDay("shuruq", "صلاة الشروق", "ركعتان", "deed", sunrise.start, sunrise.end, 4)] : []),
    mkDay("nafila_dhuhr", "نافلة الظهر", "8 ركعات", "deed", effectiveDayPt.dhuhr, dhuhrEnd, 4, { fadilaEnd: effectiveDayPt.asr }),
    mkDay("dhuhr", "صلاة الظهر", "فريضة • 4 ركعات", "prayer", effectiveDayPt.dhuhr, dhuhrEnd, 6, showAsrFadila ? { fadilaEnd: effectiveDayPt.asr } : undefined),
    mkDay("nafila_asr", "نافلة العصر", "8 ركعات قبل العصر", "deed", nafilaAsrStart, effectiveDayPt.sunset, 4, { fadilaEnd: effectiveDayPt.asr }),
    mkDay("asr", showAsrFadila ? "صلاة العصر (فضيلة)" : "صلاة العصر", "فريضة • 4 ركعات", "prayer", asrStart, effectiveDayPt.sunset, 6),
    mkDay("ghuroob", "أذكار الغروب", "أذكار مسائية", "deed", ghuroob.start, ghuroob.end, 2),
    mkNight("eve_deeds", "أعمال الليلة", "أعمال وأدعية ليلية", "deed", eveDeeds.start, eveDeeds.end, 2, { heroEligible: false }),
    mkEvening("maghrib", "صلاة المغرب", "فريضة • 3 ركعات", "prayer", effectiveEveningPt.maghrib, maghribEnd, 5, showIshaOpt ? { fadilaEnd: effectiveEveningPt.isha } : undefined),
    mkEvening("nafila_maghrib", "نافلة المغرب", "4 ركعات", "deed", nafilaMaghribStart, effectiveEveningPt.isha, 4),
    mkEvening("ghufayla", "صلاة الغفيلة", "ركعتان", "deed", ghufaylaStart, effectiveEveningPt.isha, 3),
    mkEvening("isha", showIshaOpt ? "صلاة العشاء (منفصلة)" : "صلاة العشاء", "فريضة • 4 ركعات", "prayer", ishaStart, endOfNight, 6),
    mkEvening("watira", "صلاة الوتيرة", "ركعتان من جلوس", "deed", watiraStart, endOfNight, 4),
    mkNight("layl", "صلاة الليل", "11 ركعة", "deed", layl.start, layl.end, 4),
    mkNight("sahar", "أعمال السحر", "أسحار وأدعية", "deed", sahar.start, sahar.end, 2)
  ];
}

function getValidTimeMs(value) {
  if (value == null) return NaN;
  const ms = value instanceof Date
    ? value.getTime()
    : (typeof value === "number" ? value : new Date(value).getTime());
  return Number.isFinite(ms) ? ms : NaN;
}

const CORE_STATION_ORDER = Object.freeze({
  imsak: 0,
  nafila_fajr: 2,
  subh: 3,
  morning_deeds: 4,
  shuruq: 6,
  nafila_dhuhr: 7,
  dhuhr: 8,
  nafila_asr: 9,
  asr: 10,
  ghuroob: 11,
  eve_deeds: 12,
  iftar: 13.5,
  maghrib: 13,
  nafila_maghrib: 14,
  ghufayla: 15,
  "m-503": 15.5,
  isha: 16,
  watira: 17,
  layl: 18,
  sahar: 19
});

function hasDateSpecificSpec(spec) {
  if (!spec || typeof spec !== "object") return false;
  if (spec.all_month === true) return false;
  return Boolean(
    typeof spec.hijri_day === "number" ||
    (Array.isArray(spec.hijri_days) && spec.hijri_days.length > 0) ||
    (spec.hijri_day_range && typeof spec.hijri_day_range.start === "number") ||
    spec.hijri_last_day === true ||
    typeof spec.weekday_occurrence === "number" ||
    typeof spec.solar_day === "number"
  );
}

function getDeedSpecificityTier(st) {
  if (!st || typeof st !== "object") return 5;
  const raw = st.rawItem && typeof st.rawItem === "object" ? st.rawItem : st;
  const ew = raw && raw.execution_window && typeof raw.execution_window === "object" ? raw.execution_window : null;
  if (ew) {
    if (ew.recurrence === "daily" || ew.recurrence === "anytime") return 5;
    if (ew.recurrence === "monthly") return 2;
    if (ew.recurrence === "weekly") {
      if (st.isOccasion === true) return 1;
      return 3;
    }
    if (ew.recurrence === "annual" || typeof ew.hijri_month === "number" || typeof ew.solar_month === "number" || Boolean(ew.solar_range)) {
      if (Array.isArray(ew.dates) && ew.dates.length > 0) {
        if (ew.dates.some(hasDateSpecificSpec)) return 1;
      }
      if (hasDateSpecificSpec(ew)) return 1;
      if (Array.isArray(ew.weekdays) && ew.weekdays.length > 0) return 3;
      if (ew.solar_range || ew.all_month === true || typeof ew.hijri_month === "number" || typeof ew.solar_month === "number") return 4;
    }
    if (hasDateSpecificSpec(ew)) return 1;
    if (Array.isArray(ew.weekdays) && ew.weekdays.length > 0) return 3;
  }
  if (st.isWeekly === true || raw.temporal === "أسبوعي / أيام الأسبوع") return 3;
  if (st.isOccasion === true) return 1;
  return 5;
}

function parseNumericCatalogId(st) {
  if (!st || typeof st !== "object") return Infinity;
  if (st.rawItem && Number.isInteger(st.rawItem.id)) return st.rawItem.id;
  if (Number.isInteger(st.id)) return st.id;
  const m = /^m-(\d+)$/.exec(String(st.id || ""));
  return m ? Number(m[1]) : Infinity;
}

function compareStationIds(a, b) {
  const aId = a && a.id != null ? String(a.id) : "";
  const bId = b && b.id != null ? String(b.id) : "";
  if (aId < bId) return -1;
  if (aId > bId) return 1;
  return 0;
}

function compareDeedsBySpecificity(a, b) {
  const tierDiff = getDeedSpecificityTier(a) - getDeedSpecificityTier(b);
  if (tierDiff !== 0) return tierDiff;
  const numA = parseNumericCatalogId(a);
  const numB = parseNumericCatalogId(b);
  if (numA !== numB) return numA - numB;
  return compareStationIds(a, b);
}

function compareStationTieBreak(a, b) {
  const aRank = a && Object.hasOwn(CORE_STATION_ORDER, a.id) ? CORE_STATION_ORDER[a.id] : null;
  const bRank = b && Object.hasOwn(CORE_STATION_ORDER, b.id) ? CORE_STATION_ORDER[b.id] : null;
  if (aRank !== null && bRank !== null) {
    if (aRank !== bRank) return aRank - bRank;
    return compareStationIds(a, b);
  }
  if (aRank !== null) return -1;
  if (bRank !== null) return 1;
  return compareDeedsBySpecificity(a, b);
}

function partitionStations(now, stations) {
  const activeNow = [];
  const upcoming = [];
  const endedFixed = [];
  const anytime = [];
  const list = Array.isArray(stations) ? stations : [];
  const nowMs = getValidTimeMs(now);
  const effectiveNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  list.forEach(st => {
    if (!st) return;
    const startMs = getValidTimeMs(st.time);
    const endMs = getValidTimeMs(st.endTime);
    if (st.untimed || st.scheduleMode === "anytime" || !Number.isFinite(startMs)) {
      anytime.push(st);
    } else {
      const effectiveEndMs = Number.isFinite(endMs) ? endMs : startMs;
      if (effectiveNowMs >= startMs && effectiveNowMs <= effectiveEndMs) {
        activeNow.push(st);
      } else if (effectiveNowMs < startMs) {
        upcoming.push(st);
      } else {
        endedFixed.push(st);
      }
    }
  });
  const getActivePriorityTier = st => {
    if (st && (st.category === "prayer" || (typeof OBLIGATORY_PRAYER_IDS !== "undefined" && OBLIGATORY_PRAYER_IDS.includes(st.id)))) return 0;
    if (st && st.isStandaloneTimed) return 2;
    return 1;
  };
  const makeTimeComparator = dir => (a, b) => {
    const diff = (getValidTimeMs(a.time) - getValidTimeMs(b.time)) * dir;
    return (Number.isFinite(diff) && diff !== 0) ? diff : compareStationTieBreak(a, b);
  };
  const compareTimeDesc = makeTimeComparator(-1);
  activeNow.sort((a, b) => {
    const tierDiff = getActivePriorityTier(a) - getActivePriorityTier(b);
    return tierDiff !== 0 ? tierDiff : compareTimeDesc(a, b);
  });
  const compareTimeAsc = makeTimeComparator(1);
  upcoming.sort(compareTimeAsc);
  endedFixed.sort(compareTimeAsc);
  anytime.sort(compareDeedsBySpecificity);
  return { activeNow, upcoming, endedFixed, anytime };
}


const NEXT_PRAYER_RESERVE_MINUTES = 10;

function endBeforeNextPrayer(endTime, startTime) {
  if (!isValidDateObj(endTime) || !isValidDateObj(startTime)) return endTime;
  const earlier = addMins(endTime, -NEXT_PRAYER_RESERVE_MINUTES);
  return earlier.getTime() > startTime.getTime() ? earlier : endTime;
}

// أقسام الأعمال داخل بطاقات الصلوات (الواجبة والمستحبة): قبل الصلاة، أثناء الصلاة، بعد الصلاة، وأعمال هذا الوقت

const DEFAULT_TIMER_FILTERS = Object.freeze(normalizeTimerFilters({}));

function isTimerFilterLocked(filters, key) {
  return key === "obligatory" || key === "fastObligatory" || (key === "nightPrayer" && normalizeTimerFilters(filters).nawafil);
}

function toggleTimerFilterState(current, key) {
  const f = normalizeTimerFilters(current);
  if (key === "obligatory" || key === "fastObligatory") return f;
  if (key === "nightPrayer") return f.nawafil ? f : { ...f, nightPrayer: !f.nightPrayer };
  if (key === "nawafil") {
    return f.nawafil
      ? { ...f, nawafil: false, nightPrayer: Boolean(f.nightPrayerBeforeNawafil) }
      : { ...f, nightPrayerBeforeNawafil: Boolean(f.nightPrayer), nawafil: true, nightPrayer: true };
  }
  if (key === "taqibat" || key === "adhkar" || key === "fastRecommended") return { ...f, [key]: !f[key] };
  return f;
}

const DAILY_UNTIMED_SECTIONS = Object.freeze([
  Object.freeze({ key: "prayers", label: "صلوات" }),
  Object.freeze({ key: "duas", label: "أدعية" }),
  Object.freeze({ key: "ziyarat", label: "زيارات" }),
  Object.freeze({ key: "adhkar", label: "أذكار وتسبيحات" }),
  Object.freeze({ key: "amal", label: "أعمال ومناسك" }),
  Object.freeze({ key: "purpose_specific", label: "أدعية لحاجات وأغراض محددة" }),
  Object.freeze({ key: "bedtime", label: "قبل النوم" })
]);
const DAILY_UNTIMED_SECTION_LABELS = Object.freeze(
  Object.fromEntries(DAILY_UNTIMED_SECTIONS.map(sec => [sec.key, sec.label]))
);
const DAILY_UNTIMED_TYPE_SECTION_MAP = Object.freeze({
  "صلوات ركعتية": "prayers",
  "صلوات": "prayers",
  "صلاة": "prayers",
  "أدعية": "duas",
  "دعاء": "duas",
  "مناجاة": "duas",
  "زيارات وإذن دخول ووداع": "ziyarat",
  "زيارات": "ziyarat",
  "زيارة": "ziyarat",
  "تسبيحات وتهليلات واستغفار": "adhkar",
  "صلوات على المعصومين": "adhkar",
  "تعقيبات": "adhkar",
  "أذكار": "adhkar",
  "أذكار وتسبيحات": "adhkar",
  "ذكر": "adhkar"
});

function getDailyUntimedSection(deed) {
  if (!deed || typeof deed !== "object") return "amal";
  const raw = deed.rawItem && typeof deed.rawItem === "object" ? deed.rawItem : deed;
  const section = typeof raw.home_section === "string" ? raw.home_section.trim() : "";
  if (section === "bedtime" || section === "purpose_specific") return section;
  const rawType = typeof raw.type === "string" && raw.type.trim()
    ? raw.type.trim()
    : (typeof deed.kind === "string" ? deed.kind.trim() : "");
  return Object.hasOwn(DAILY_UNTIMED_TYPE_SECTION_MAP, rawType)
    ? DAILY_UNTIMED_TYPE_SECTION_MAP[rawType]
    : "amal";
}

function getDailyUntimedSectionLabel(deed) {
  return DAILY_UNTIMED_SECTION_LABELS[getDailyUntimedSection(deed)] || "";
}


const NAWAFIL_STATION_IDS = new Set([
  ...NAWAFIL_ALERT_STATION_IDS,
  "ghufayla",
  ...NAWAFIL_TIMED_DEED_IDS.map(id => `m-${id}`)
]);

function getStationFilterCategory(st) {
  if (!st || typeof st !== "object") return "adhkar";
  if (NAWAFIL_STATION_IDS.has(st.id)) return "nawafil";
  if (st.isStandaloneTimed || st.parentStationId === "standalone_timed") {
    return isTaqibatDeed(st) ? "taqibat" : "adhkar";
  }
  if (st.id === "imsak" || st.id === "iftar") return st.fastingType === "obligatory" ? "fastObligatory" : "fastRecommended";
  if (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)) return "obligatory";
  if (st.id === "shuruq") return "optIn";
  if (st.id === "layl") return "nightPrayer";
  if (st.id === "eve_deeds" || st.id === "morning_deeds") return "adhkar";
  return "adhkar";
}

function isObligatoryStation(st) {
  const cat = getStationFilterCategory(st);
  return cat === "obligatory" || cat === "fastObligatory";
}

const TAQIBAT_OBLIGATORY_PRAYER_TRIGGERS = new Set(["fajr", "subh", "dhuhr", "asr", "maghrib", "isha"]);
const TAQIBAT_SOLAR_ANCHORS = new Set(["sunrise", "sunset", "shuruq", "ghuroob", "midnight"]);
const taqibatDeedCache = new WeakMap();

function hasObligatoryPrayerTrigger(ew) {
  if (!ew || typeof ew !== "object") return false;
  if (
    Array.isArray(ew.prayer_triggers) &&
    ew.prayer_triggers.some(p => TAQIBAT_OBLIGATORY_PRAYER_TRIGGERS.has(String(p || "").trim().toLowerCase()))
  ) {
    return true;
  }
  if (
    Array.isArray(ew.windows) &&
    ew.windows.some(w => w && TAQIBAT_OBLIGATORY_PRAYER_TRIGGERS.has(String(w.prayer_trigger || "").trim().toLowerCase()))
  ) {
    return true;
  }
  return false;
}

function isTaqibatDeed(deed, stationId = "") {
  if (!deed || typeof deed !== "object") return false;
  const raw = deed.rawItem || deed;
  const cacheKey = raw && typeof raw === "object" ? raw : deed;
  const activeStationId = (typeof stationId === "string" && stationId)
    ? stationId.trim().toLowerCase()
    : (typeof deed.parentStationId === "string" ? deed.parentStationId.trim().toLowerCase() : "");
  const ew = raw && raw.execution_window && typeof raw.execution_window === "object" ? raw.execution_window : null;
  const pos = ew && typeof ew.trigger_position === "string" ? ew.trigger_position.trim() : "";
  const isStationDependent = Boolean(activeStationId && pos === "after");
  if (!isStationDependent && taqibatDeedCache.has(cacheKey)) return taqibatDeedCache.get(cacheKey);
  let result;
  const rawTypeTrimmed = typeof raw?.type === "string" ? raw.type.trim() : "";
  const rawCategoryTrimmed = typeof raw?.category === "string" ? raw.category.trim() : "";
  if (
    rawTypeTrimmed === "صلوات ركعتية" ||
    (rawTypeTrimmed === "صلاة" && (rawCategoryTrimmed === "الصلوات اليومية" || pos !== "after"))
  ) {
    result = false;
  } else if (getDailyUntimedSection(raw) === "purpose_specific") {
    result = false;
  } else {
    const typeNorm = raw.type ? getItemNormField(raw, "_normType", "type") : normArSafe(deed.kind || "");
    if (pos === "during") {
      result = false;
    } else if (pos === "before") {
      result = typeNorm.includes("تعقيب");
    } else if (pos === "after") {
      result = activeStationId
        ? TAQIBAT_OBLIGATORY_PRAYER_TRIGGERS.has(activeStationId)
        : hasObligatoryPrayerTrigger(ew);
    } else if (
      ew &&
      (!Array.isArray(ew.prayer_triggers) || ew.prayer_triggers.length === 0) &&
      (TAQIBAT_SOLAR_ANCHORS.has(String(ew.start_anchor || "").trim().toLowerCase()) ||
        TAQIBAT_SOLAR_ANCHORS.has(String(ew.end_anchor || "").trim().toLowerCase()))
    ) {
      result = false;
    } else {
      result = typeNorm.includes("تعقيب")
        || (raw.title ? getItemNormField(raw, "_normTitle", "title") : normArSafe(deed.name || "")).includes("تعقيب");
    }
  }
  if (!isStationDependent) taqibatDeedCache.set(cacheKey, result);
  return result;
}

const nightPrayerDeedCache = new WeakMap();

function isNightPrayerSpecificDeed(deed) {
  if (!deed || typeof deed !== "object") return false;
  const raw = deed.rawItem && typeof deed.rawItem === "object" ? deed.rawItem : deed;
  const cacheKey = raw && typeof raw === "object" ? raw : deed;
  if (nightPrayerDeedCache.has(cacheKey)) return nightPrayerDeedCache.get(cacheKey);
  const titleNorm = raw.title ? getItemNormField(raw, "_normTitle", "title") : normArSafe(deed.name || "");
  const result = /صلاه\s+(?:الليل|الوتر|وتر|الشفع|التهجد)|نافله\s+الليل|(?:في|بعد)\s+(?:سجده|قنوت|ركوع)\s+صلاه\s+(?:الليل|الوتر|وتر)/.test(titleNorm);
  nightPrayerDeedCache.set(cacheKey, result);
  return result;
}

const EMPTY_ARRAY_SENTINEL = Object.freeze([]);
const filterWorshipScheduleCache = [];
const FILTER_SCHEDULE_CACHE_MAX = 4;

function filterWorshipSchedule(coreStations = [], groupedMafatih = null, anytimeDeeds = [], filters = DEFAULT_TIMER_FILTERS) {
  const f = normalizeTimerFilters(filters);
  const coreKey = Array.isArray(coreStations)
    ? (coreStations.length === 0 ? EMPTY_ARRAY_SENTINEL : coreStations)
    : EMPTY_ARRAY_SENTINEL;
  const groupedKey = groupedMafatih && typeof groupedMafatih.forEach === "function" ? groupedMafatih : null;
  const anytimeKey = Array.isArray(anytimeDeeds)
    ? (anytimeDeeds.length === 0 ? EMPTY_ARRAY_SENTINEL : anytimeDeeds)
    : EMPTY_ARRAY_SENTINEL;
  const filterKey = `${f.nightPrayer ? 1 : 0}${f.nawafil ? 1 : 0}${f.taqibat ? 1 : 0}${f.adhkar ? 1 : 0}${f.fastObligatory ? 1 : 0}${f.fastRecommended ? 1 : 0}`;

  for (let i = 0; i < filterWorshipScheduleCache.length; i++) {
    const entry = filterWorshipScheduleCache[i];
    if (
      entry.coreKey === coreKey &&
      entry.groupedKey === groupedKey &&
      entry.anytimeKey === anytimeKey &&
      entry.filterKey === filterKey
    ) {
      return entry.result;
    }
  }

  const filteredGroupedMafatih = new Map();
  if (groupedKey) {
    groupedKey.forEach((deeds, stationId) => {
      if (!Array.isArray(deeds) || !deeds.length) return;
      const kept = deeds.filter(d => (isTaqibatDeed(d, stationId) ? f.taqibat : f.adhkar));
      if (kept.length > 0) filteredGroupedMafatih.set(stationId, kept);
    });
  }

  if (!f.nightPrayer && f.adhkar && coreKey !== EMPTY_ARRAY_SENTINEL) {
    const hiddenLaylDeeds = filteredGroupedMafatih.get("layl");
    if (Array.isArray(hiddenLaylDeeds) && hiddenLaylDeeds.length > 0) {
      const saharStation = coreKey.find(st => st && st.id === "sahar") || null;
      const eveDeedsStation = coreKey.find(st => st && st.id === "eve_deeds") || null;
      const saharStartMs = saharStation ? getValidTimeMs(saharStation.time) : NaN;
      const saharEndMs = saharStation ? getValidTimeMs(saharStation.endTime) : NaN;
      const hasSaharWindow = Number.isFinite(saharStartMs) && Number.isFinite(saharEndMs);
      for (let i = 0; i < hiddenLaylDeeds.length; i++) {
        const deed = hiddenLaylDeeds[i];
        if (!deed || isNightPrayerSpecificDeed(deed)) continue;
        let targetStationId = null;
        if (saharStation && hasSaharWindow) {
          const deedStartMs = getValidTimeMs(deed.time);
          const deedEndMs = getValidTimeMs(deed.endTime);
          const startsInSahar = Number.isFinite(deedStartMs) && deedStartMs >= saharStartMs && deedStartMs <= saharEndMs;
          const overlapsSahar = Number.isFinite(deedStartMs) && Number.isFinite(deedEndMs) && deedStartMs <= saharEndMs && deedEndMs >= saharStartMs;
          if (startsInSahar || (!eveDeedsStation && overlapsSahar)) {
            targetStationId = "sahar";
          }
        }
        if (!targetStationId && eveDeedsStation) {
          targetStationId = "eve_deeds";
        }
        if (!targetStationId) continue;
        const existing = filteredGroupedMafatih.get(targetStationId);
        if (Array.isArray(existing)) {
          const alreadyPresent = existing.some(item => item === deed || (item && deed.id != null && item.id === deed.id));
          if (!alreadyPresent) existing.push(deed);
        } else {
          filteredGroupedMafatih.set(targetStationId, [deed]);
        }
      }
    }
  }

  const visibleCoreStations = coreKey !== EMPTY_ARRAY_SENTINEL
    ? coreKey.filter(st => {
      if (!st) return false;
      if (st.id === "morning_deeds" || st.id === "eve_deeds" || st.id === "sahar") {
        const attachedItems = filteredGroupedMafatih.get(st.id);
        if (!Array.isArray(attachedItems) || attachedItems.length === 0) return false;
      }
      const cat = getStationFilterCategory(st);
      if (cat === "obligatory" || cat === "optIn") return true;
      return Boolean(f[cat]);
    })
    : [];

  const visibleCoreIds = new Set();
  for (let i = 0; i < visibleCoreStations.length; i++) {
    const st = visibleCoreStations[i];
    if (st && st.id) visibleCoreIds.add(st.id);
  }
  for (const stationId of Array.from(filteredGroupedMafatih.keys())) {
    if (!visibleCoreIds.has(stationId)) {
      filteredGroupedMafatih.delete(stationId);
    }
  }

  const filteredAnytimeDeeds = anytimeKey !== EMPTY_ARRAY_SENTINEL
    ? anytimeKey.filter(d => (isTaqibatDeed(d) ? f.taqibat : f.adhkar))
    : [];

  const result = {
    coreStations: visibleCoreStations,
    groupedMafatih: filteredGroupedMafatih,
    anytimeDeeds: filteredAnytimeDeeds
  };

  if (filterWorshipScheduleCache.length >= FILTER_SCHEDULE_CACHE_MAX) {
    filterWorshipScheduleCache.shift();
  }
  filterWorshipScheduleCache.push({ coreKey, groupedKey, anytimeKey, filterKey, result });
  return result;
}


function shiftCalendarDateLocal(date, deltaDays, tzOverride) {
  const tz = tzOverride !== undefined ? tzOverride : getActiveTimeZone();
  return AstroEngine.shiftCalendarDate(date, deltaDays, tz);
}

function getBaseTimes(now, settingsOverride, tzOverride) {
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) return null;
  const coords = { lat: state.coords.lat, lng: state.coords.lng };
  const activeSettings = settingsOverride || (state.calcSettings) || DEFAULT_CALC_SETTINGS;
  const timeZone = tzOverride !== undefined ? tzOverride : getActiveTimeZone();
  const shared = getSunsetBoundaries(now, coords, activeSettings, timeZone);
  if (shared && shared.pt) {
    return {
      pt: shared.pt,
      sunnah: shared.sunnah,
      ongoingNight: shared.ongoingNight,
      prevSunnah: shared.prevSunnah,
      nextFajr: shared.nextFajr,
      prevSunset: shared.prevSunset
    };
  }
  return AstroEngine.computePrayerTimes(coords, now, activeSettings, { timeZone });
}

const WORSHIP_CACHE_DEFAULTS = {
  baseKey: null,
  baseTimes: null,
  nextBaseTimes: null,
  prevBaseTimes: null,
  dailyBaseKey: null,
  dailyBase: null,
  key: null,
  validFromMs: -Infinity,
  nextTransitionMs: Infinity,
  stations: null,
  coreStations: null,
  standaloneTimedDeeds: null,
  alertSpecials: null,
  groupedMafatih: null,
  anytimeDeeds: null,
  activeCompletionDayKeys: null
};

const worshipCache = { ...WORSHIP_CACHE_DEFAULTS, revision: 0 };

function invalidateWorshipCache() {
  invalidateSunsetBoundaryCache();
  state.stations = [];
  state.stationsDayKey = null;
  Object.assign(worshipCache, WORSHIP_CACHE_DEFAULTS);
}

function getCachedBaseTimes(now) {
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) {
    return {
      baseKey: "",
      hijriKey: "",
      baseTimes: null,
      nextBaseTimes: null,
      prevBaseTimes: null,
      ongoingSunnah: null,
      isAfterSunset: false,
      isBeforePrevSunset: false,
      isPreFajr: false
    };
  }
  const tz = getActiveTimeZone();
  const dateStr = TzDate.getCivilDateKey(now, tz);
  const coordsKey = `${state.coords.lat},${state.coords.lng}`;
  const calcKey = getCalcSettingsKey(state.calcSettings);
  const baseKey = `${dateStr}|${tz}|${coordsKey}|${calcKey}`;
  if (worshipCache.baseKey !== baseKey || !worshipCache.baseTimes) {
    worshipCache.baseKey = baseKey;
    worshipCache.baseTimes = getBaseTimes(now);
    worshipCache.nextBaseTimes = null;
    worshipCache.prevBaseTimes = null;
  }
  const baseTimes = worshipCache.baseTimes;
  const pt = baseTimes && baseTimes.pt;
  const prevBoundary = baseTimes && isValidDateObj(baseTimes.prevSunset) ? baseTimes.prevSunset : null;
  const { isAfterSunset, isBeforePrevSunset, isPreFajr } = resolveNocturnalPhaseFlags(now, pt, prevBoundary);
  if (isAfterSunset && !worshipCache.nextBaseTimes) {
    const nextDay = shiftCalendarDateLocal(now, 1);
    worshipCache.nextBaseTimes = getBaseTimes(nextDay);
  }
  if ((isPreFajr || isBeforePrevSunset) && !worshipCache.prevBaseTimes) {
    const prevDay = shiftCalendarDateLocal(now, -1);
    worshipCache.prevBaseTimes = getBaseTimes(prevDay);
  }
  const precomputedOngoing = resolvePrecomputedOngoingNight(baseTimes, true);
  const ongoingSunnah = isPreFajr
    ? (precomputedOngoing || (worshipCache.prevBaseTimes && worshipCache.prevBaseTimes.pt && pt
      ? computeNightBoundaries(worshipCache.prevBaseTimes.pt.sunset, pt.fajr)
      : null))
    : null;
  const offset = (Number.isInteger(state.hijriOffset)) ? state.hijriOffset : 0;
  const rollover = isAfterSunset ? 1 : (isBeforePrevSunset ? -1 : 0);
  const autoHijri = computeAutoHijriDate(now, rollover);
  const hijriKey = autoHijri
    ? getHijriDateKey(addHijriDays(autoHijri, offset))
    : ((state.hijri) ? getHijriDateKey(state.hijri) : "");
  const phaseTag = isAfterSunset ? "post-sunset" : (isBeforePrevSunset ? "pre-prev-sunset" : "pre-sunset");
  const scheduleKey = `${hijriKey || baseKey}|${baseKey}|${phaseTag}`;
  return {
    baseKey: scheduleKey,
    hijriKey,
    baseTimes,
    nextBaseTimes: worshipCache.nextBaseTimes,
    prevBaseTimes: worshipCache.prevBaseTimes,
    ongoingSunnah,
    isAfterSunset,
    isBeforePrevSunset,
    isPreFajr
  };
}

function getPrayerPeriodBucket(now, baseTimes, ongoingSunnah = null) {
  return AstroEngine.getPrayerPeriodBucket(now, baseTimes, {
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt,
    ongoingSunnah: ongoingSunnah || (baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah)) || null
  });
}

function resolveCurrentScheduleTimeContext(now, cachedBase) {
  const { baseTimes, prevBaseTimes, nextBaseTimes, ongoingSunnah } = cachedBase || {};
  return WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    ongoingSunnah,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
}


const WorshipSchedule = {
  resolveIslamicDayContext: tzResolveIslamicDayContext,
  resolveScheduleTimeContext,
  normArSafe,
  hasArWord,
  buildCoreWorshipStations,
  partitionStations,
  CORE_STATION_ORDER,
  getDeedSpecificityTier,
  compareDeedsBySpecificity,
  DEFAULT_TIMER_FILTERS,
  normalizeTimerFilters,
  isTimerFilterLocked,
  toggleTimerFilterState,
  getStationFilterCategory,
  isObligatoryStation,
  isTaqibatDeed,
  filterWorshipSchedule,
  getFastingDayRuling,
  getFastingDayInfo,
  DAILY_UNTIMED_SECTIONS,
  getDailyUntimedSection,
  getDailyUntimedSectionLabel
};

Object.assign(coreHooks, {
  getBaseTimes,
  getCachedBaseTimes,
  invalidateWorshipCache
});

export {
  addMins,
  resolvePrecomputedOngoingNight,
  resolveScheduleTimeContext,
  clampWindow,
  normArSafe,
  getItemNormField,
  hasArWord,
  resolveStationWindows,
  resolveStationCompletionDayKey,
  buildCoreWorshipStations,
  getValidTimeMs,
  CORE_STATION_ORDER,
  getDeedSpecificityTier,
  compareDeedsBySpecificity,
  compareStationTieBreak,
  partitionStations,
  endBeforeNextPrayer,
  DEFAULT_TIMER_FILTERS,
  isTimerFilterLocked,
  toggleTimerFilterState,
  DAILY_UNTIMED_SECTIONS,
  getDailyUntimedSection,
  getDailyUntimedSectionLabel,
  NAWAFIL_STATION_IDS,
  getStationFilterCategory,
  isObligatoryStation,
  isTaqibatDeed,
  isNightPrayerSpecificDeed,
  filterWorshipSchedule,
  shiftCalendarDateLocal,
  getBaseTimes,
  worshipCache,
  invalidateWorshipCache,
  getCachedBaseTimes,
  getPrayerPeriodBucket,
  resolveCurrentScheduleTimeContext
};

export default WorshipSchedule;
