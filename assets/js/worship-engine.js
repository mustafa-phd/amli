// Prayer timing & worship schedule calculation engine (loaded only on times & tracker pages).
import TzDate, {
  pickValidSunset,
  isValidDateObj,
  resolveIslamicDayContext as tzResolveIslamicDayContext,
  coreHooks,
  state,
  isValidCoords,
  DOW_NAMES,
  ALERT_CATCHUP_MS,
  normAr,
  getOrComputeItemNormField,
  normalizeTimerFilters,
  OBLIGATORY_PRAYER_IDS,
  getFastingDayRuling,
  getFastingDayInfo,
  normalizeUiDigits
} from "./state.js";
import AstroEngine, {
  computeNightBoundaries,
  getSunsetBoundaries,
  invalidateSunsetBoundaryCache
} from "./astro-engine.js";
import { lookupDayBucketIds } from "./state.js";
import {
  getActiveTimeZone,
  getIslamicDayContext,
  computeAutoHijriDate,
  addHijriDays,
  getHijriDateKey,
  monthLen,
  normalizeCalcSettings,
  getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS,
  isPublishablePractice,
  resolveCanonicalItem,
  getAccordionItems,
  getItemAccordionCount,
  shouldIncludeWuduForStation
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

function computeShuruqStart(dayPt) {
  if (!dayPt || !isValidDateObj(dayPt.sunrise)) return null;
  const raw = addMins(dayPt.sunrise, 15);
  if (isValidDateObj(dayPt.dhuhr)) {
    return new Date(Math.min(raw.getTime(), dayPt.dhuhr.getTime()));
  }
  return raw;
}

function firstValidDate(...candidates) {
  for (let i = 0; i < candidates.length; i++) {
    if (isValidDateObj(candidates[i])) return candidates[i];
  }
  return null;
}

function getSunsetBoundary(pt) {
  return pickValidSunset(pt);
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
  const boundary = getSunsetBoundary(calendarDayPt);
  const isAfterSunset = Boolean(boundary && ref >= boundary);
  const prevSunsetBoundary = getSunsetBoundary(prevBaseTimes && prevBaseTimes.pt)
    || (baseTimes && isValidDateObj(baseTimes.prevSunset) ? baseTimes.prevSunset : null);
  const isBeforePrevSunset = !isAfterSunset && Boolean(prevSunsetBoundary && ref < prevSunsetBoundary);
  const isPreFajr = !isAfterSunset && !isBeforePrevSunset && Boolean(calendarDayPt && isValidDateObj(calendarDayPt.fajr) && ref < calendarDayPt.fajr);

  const dayPt = (isAfterSunset && nextBaseTimes && nextBaseTimes.pt)
    ? nextBaseTimes.pt
    : ((isBeforePrevSunset && prevBaseTimes && prevBaseTimes.pt) ? prevBaseTimes.pt : calendarDayPt);
  const eveningPt = ((isPreFajr || isBeforePrevSunset) && prevBaseTimes && prevBaseTimes.pt)
    ? prevBaseTimes.pt
    : calendarDayPt;

  const prevSunset = isPreFajr ? prevSunsetBoundary : null;

  const computedOngoing = (isPreFajr && isValidDateObj(prevSunset) && dayPt && isValidDateObj(dayPt.fajr))
    ? computeNightBoundaries(prevSunset, dayPt.fajr)
    : null;

  const ongoingNight = isPreFajr
    ? ((hasValidMidnight(ongoingSunnah) && hasValidNightPrayer(ongoingSunnah)) ? ongoingSunnah
      : hasValidMidnight(baseTimes && baseTimes.ongoingNight) ? baseTimes.ongoingNight
      : hasValidMidnight(baseTimes && baseTimes.prevSunnah) ? baseTimes.prevSunnah
      : hasValidMidnight(ongoingSunnah) ? ongoingSunnah
      : hasValidMidnight(prevBaseTimes && prevBaseTimes.sunnah) ? prevBaseTimes.sunnah
      : hasValidMidnight(computedOngoing) ? computedOngoing
      : (prevBaseTimes && prevBaseTimes.sunnah) || calendarDaySunnah)
    : ((baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah))
      || (prevBaseTimes && prevBaseTimes.sunnah)
      || null);

  const eveningSunnah = isPreFajr
    ? (ongoingNight || calendarDaySunnah)
    : ((isBeforePrevSunset && prevBaseTimes && prevBaseTimes.sunnah) ? prevBaseTimes.sunnah : calendarDaySunnah);

  const fallbackDayFajr = dayPt && isValidDateObj(dayPt.fajr) ? addMins(dayPt.fajr, 1440) : null;
  const nextFajr = isBeforePrevSunset
    ? firstValidDate(prevBaseTimes?.nextFajr, calendarDayPt?.fajr, fallbackDayFajr)
    : firstValidDate(
      isAfterSunset && dayPt !== calendarDayPt ? dayPt?.fajr : null,
      baseTimes?.nextFajr,
      nextBaseTimes?.pt?.fajr,
      fallbackDayFajr
    );

  const schedulePt = ((isAfterSunset || isPreFajr) && dayPt && eveningPt)
    ? { ...dayPt, maghrib: eveningPt.maghrib, isha: eveningPt.isha }
    : (eveningPt || dayPt);

  const asrStart = dayPt ? (showAsrFadila ? dayPt.asr : dayPt.dhuhr) : null;
  const ishaStart = eveningPt ? (showIshaOpt ? eveningPt.isha : eveningPt.maghrib) : null;
  const endOfNight = eveningSunnah ? eveningSunnah.middleOfTheNight : null;
  const eveSunset = getSunsetBoundary(eveningPt);

  return {
    now: ref,
    isAfterSunset,
    isBeforePrevSunset,
    isPreFajr,
    calendarDayPt,
    calendarDaySunnah,
    dayPt,
    eveningPt,
    eveningSunnah,
    upcomingEveningSunnah: calendarDaySunnah,
    ongoingNight,
    ongoingSunnah: ongoingNight,
    prevSunnah: ongoingNight,
    prevSunset,
    nextFajr,
    schedulePt,
    pt: schedulePt,
    sunnah: eveningSunnah,
    asrStart,
    ishaStart,
    endOfNight,
    eveSunset,
    eveningSunset: eveSunset
  };
}

function spanOffset(startDate, startMs, endMs, spanMs, minSpanMins, offsetMins, ratio) {
  return spanMs > minSpanMins * 60000
    ? addMins(startDate, offsetMins)
    : new Date(Math.min(endMs, startMs + Math.floor(spanMs * ratio)));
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

function buildCoreWorshipStations({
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
  now = new Date(),
  isAfterSunset = false,
  isPreFajr: isPreFajrArg,
  asrStart: asrStartArg,
  ishaStart: ishaStartArg,
  endOfNight: endOfNightArg,
  showShuruq = false,
  showAsrFadila = false,
  showIshaOpt = false,
  isRamadan = false
} = {}) {
  const ctx = scheduleCtx && typeof scheduleCtx === "object" ? scheduleCtx : null;
  const effectiveNow = now !== null ? now : (ctx ? ctx.now : new Date());
  const effectiveIsAfterSunset = typeof isAfterSunset === "boolean"
    ? (isAfterSunset || Boolean(ctx && ctx.isAfterSunset))
    : Boolean(ctx && ctx.isAfterSunset);
  const effectiveDayPt = dayPt || (ctx && ctx.dayPt) || eveningPt || (ctx && ctx.eveningPt);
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

  const asrStart = asrStartArg || (ctx && ctx.asrStart) || (showAsrFadila ? effectiveDayPt.asr : effectiveDayPt.dhuhr);
  const ishaStart = ishaStartArg || (ctx && ctx.ishaStart) || (showIshaOpt ? effectiveEveningPt.isha : effectiveEveningPt.maghrib);
  const endOfNight = endOfNightArg || (ctx && ctx.endOfNight) || effectiveEveningSunnah.middleOfTheNight;
  const nafilaAsrStart = showAsrFadila
    ? new Date(Math.max(effectiveDayPt.dhuhr.getTime(), addMins(effectiveDayPt.asr, -20).getTime()))
    : new Date(Math.min(addMins(effectiveDayPt.dhuhr, 15).getTime(), effectiveDayPt.sunset.getTime()));
  const fajrMs = effectiveDayPt.fajr.getTime();
  const sunriseMs = effectiveDayPt.sunrise.getTime();
  const fajrToSunriseMs = Math.max(0, sunriseMs - fajrMs);
  const nafilaFajrStart = spanOffset(effectiveDayPt.fajr, fajrMs, sunriseMs, fajrToSunriseMs, 2, 2, 0.1);
  const shuruqStart = computeShuruqStart(effectiveDayPt);
  const shuruqEnd = new Date(Math.min(addMins(effectiveDayPt.sunrise, 60).getTime(), effectiveDayPt.dhuhr.getTime()));
  const morningDeedsStart = effectiveDayPt.fajr;
  const morningDeedsEndRaw = isValidDateObj(effectiveDayPt.sunrise) ? addMins(effectiveDayPt.sunrise, 35) : effectiveDayPt.dhuhr;
  const morningDeedsEndCapped = (isValidDateObj(morningDeedsEndRaw) && isValidDateObj(effectiveDayPt.dhuhr))
    ? new Date(Math.min(morningDeedsEndRaw.getTime(), effectiveDayPt.dhuhr.getTime()))
    : morningDeedsEndRaw;
  const morningDeedsEnd = (isValidDateObj(morningDeedsStart) && isValidDateObj(morningDeedsEndCapped) && morningDeedsEndCapped.getTime() < morningDeedsStart.getTime())
    ? morningDeedsStart
    : morningDeedsEndCapped;

  const maghribMs = effectiveEveningPt.maghrib.getTime();
  const ishaMs = effectiveEveningPt.isha.getTime();
  const maghribToIshaMs = Math.max(0, ishaMs - maghribMs);
  const nafilaMaghribStart = spanOffset(effectiveEveningPt.maghrib, maghribMs, ishaMs, maghribToIshaMs, 20, 12, 0.4);
  const ghufaylaStart = spanOffset(effectiveEveningPt.maghrib, maghribMs, ishaMs, maghribToIshaMs, 20, 20, 0.6);
  const ishaStartMs = ishaStart.getTime();
  const endOfNightMs = endOfNight.getTime();
  const ishaToEndOfNightMs = Math.max(0, endOfNightMs - ishaStartMs);
  const watiraStart = spanOffset(ishaStart, ishaStartMs, endOfNightMs, ishaToEndOfNightMs, 14, 14, 0.35);
  const isPreFajr = typeof isPreFajrArg === "boolean"
    ? isPreFajrArg
    : (ctx && typeof ctx.isPreFajr === "boolean"
      ? ctx.isPreFajr
      : (!effectiveIsAfterSunset && effectiveNow < effectiveDayPt.fajr));
  const ongoingMidnight = (isPreFajr && hasValidMidnight(effectiveOngoingSunnah))
    ? effectiveOngoingSunnah.middleOfTheNight
    : effectiveEveningSunnah.middleOfTheNight;
  const daySunsetBoundary = getSunsetBoundary(effectiveDayPt);
  const eveningSunsetBoundary = getSunsetBoundary(effectiveEveningPt);
  const eveDeedsStartRaw = isPreFajr
    ? (effectivePrevSunset
      || (effectiveEveningPt !== effectiveDayPt ? eveningSunsetBoundary : null)
      || (daySunsetBoundary ? addMins(daySunsetBoundary, -1440) : null))
    : (eveningSunsetBoundary || daySunsetBoundary);
  const eveDeedsEnd = isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr;
  const eveDeedsStart = (isValidDateObj(eveDeedsStartRaw) && isValidDateObj(eveDeedsEnd) && eveDeedsStartRaw.getTime() > eveDeedsEnd.getTime())
    ? eveDeedsEnd
    : eveDeedsStartRaw;
  const ghuroobPt = (effectiveEveningPt && isValidDateObj(effectiveEveningPt.maghrib) && effectiveNow <= effectiveEveningPt.maghrib)
    ? effectiveEveningPt
    : effectiveDayPt;
  const ghuroobEnd = ghuroobPt.maghrib;
  const ghuroobStartRaw = addMins(ghuroobPt.sunset, -15);
  const ghuroobStart = (isValidDateObj(ghuroobStartRaw) && isValidDateObj(ghuroobEnd) && ghuroobStartRaw.getTime() > ghuroobEnd.getTime())
    ? ghuroobEnd
    : ghuroobStartRaw;
  const laylEnd = isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr;
  const ongoingLayl = (isPreFajr && effectiveOngoingSunnah && isValidDateObj(effectiveOngoingSunnah.nightPrayer))
    ? effectiveOngoingSunnah.nightPrayer
    : ongoingMidnight;
  const eveningLayl = (effectiveEveningSunnah && isValidDateObj(effectiveEveningSunnah.nightPrayer))
    ? effectiveEveningSunnah.nightPrayer
    : effectiveEveningSunnah.middleOfTheNight;
  const laylStartRaw = isPreFajr ? ongoingLayl : eveningLayl;
  const nightFloorMs = isValidDateObj(eveDeedsStart) ? eveDeedsStart.getTime() : -Infinity;
  const laylStart = (isValidDateObj(laylStartRaw) && isValidDateObj(laylEnd))
    ? new Date(Math.min(laylEnd.getTime(), Math.max(nightFloorMs, laylStartRaw.getTime())))
    : laylStartRaw;
  const saharSunnah = isPreFajr ? effectiveOngoingSunnah : effectiveEveningSunnah;
  const saharFloorDate = isPreFajr ? ongoingMidnight : effectiveEveningSunnah.middleOfTheNight;
  const saharFloorMs = isValidDateObj(saharFloorDate) ? Math.max(nightFloorMs, saharFloorDate.getTime()) : nightFloorMs;
  const saharEnd = laylEnd;
  const saharStartRaw = (isRamadan && saharSunnah && isValidDateObj(saharSunnah.lastThirdOfTheNight))
    ? saharSunnah.lastThirdOfTheNight
    : addMins(saharEnd, -45);
  const saharStart = isValidDateObj(saharEnd)
    ? new Date(Math.min(saharEnd.getTime(), Math.max(saharFloorMs, saharStartRaw.getTime())))
    : saharStartRaw;

  const dayAnchorField = isValidDateObj(effectiveDayPt.dhuhr) ? { dayAnchor: effectiveDayPt.dhuhr } : {};
  const mkStation = (id, name, kind, category, time, endTime, stepCount, extra) => ({
    id, name, kind, category, isCore: true, time, endTime, stepCount, ...extra
  });
  const mkDay = (id, name, kind, category, time, endTime, stepCount, extra) =>
    mkStation(id, name, kind, category, time, endTime, stepCount, { ...dayAnchorField, ...extra });
  const mkNight = (id, name, kind, category, time, endTime, stepCount, extra) =>
    mkStation(id, name, kind, category, time, endTime, stepCount, { nightStart: eveDeedsStart, ...extra });

  const dhuhrEnd = endBeforeNextPrayer(effectiveDayPt.sunset, effectiveDayPt.dhuhr);
  const maghribEnd = endBeforeNextPrayer(endOfNight, effectiveEveningPt.maghrib);

  return [
    mkDay("nafila_fajr", "نافلة الفجر", "ركعتان", "deed", nafilaFajrStart, effectiveDayPt.sunrise, 4),
    mkDay("subh", "صلاة الصبح", "فريضة • ركعتان", "prayer", effectiveDayPt.fajr, effectiveDayPt.sunrise, 4),
    mkDay("morning_deeds", "أعمال الصباح", "أعمال وأدعية صباحية", "deed", morningDeedsStart, morningDeedsEnd, 2, { heroEligible: false }),
    ...(showShuruq ? [mkDay("shuruq", "صلاة الشروق", "ركعتان", "deed", shuruqStart, shuruqEnd, 4)] : []),
    mkDay("nafila_dhuhr", "نافلة الظهر", "8 ركعات", "deed", effectiveDayPt.dhuhr, dhuhrEnd, 4, { fadilaEnd: effectiveDayPt.asr }),
    mkDay("dhuhr", "صلاة الظهر", "فريضة • 4 ركعات", "prayer", effectiveDayPt.dhuhr, dhuhrEnd, 6, showAsrFadila ? { fadilaEnd: effectiveDayPt.asr } : undefined),
    mkDay("nafila_asr", "نافلة العصر", "8 ركعات قبل العصر", "deed", nafilaAsrStart, effectiveDayPt.sunset, 4, { fadilaEnd: effectiveDayPt.asr }),
    mkDay("asr", showAsrFadila ? "صلاة العصر (فضيلة)" : "صلاة العصر", "فريضة • 4 ركعات", "prayer", asrStart, effectiveDayPt.sunset, 6),
    mkDay("ghuroob", "أذكار الغروب", "أذكار مسائية", "deed", ghuroobStart, ghuroobEnd, 2),
    mkNight("eve_deeds", "أعمال الليلة", "أعمال وأدعية ليلية", "deed", eveDeedsStart, eveDeedsEnd, 2, { heroEligible: false }),
    mkNight("maghrib", "صلاة المغرب", "فريضة • 3 ركعات", "prayer", effectiveEveningPt.maghrib, maghribEnd, 5, showIshaOpt ? { fadilaEnd: effectiveEveningPt.isha } : undefined),
    mkNight("nafila_maghrib", "نافلة المغرب", "4 ركعات", "deed", nafilaMaghribStart, effectiveEveningPt.isha, 4),
    mkNight("ghufayla", "صلاة الغفيلة", "ركعتان", "deed", ghufaylaStart, effectiveEveningPt.isha, 3),
    mkNight("isha", showIshaOpt ? "صلاة العشاء (منفصلة)" : "صلاة العشاء", "فريضة • 4 ركعات", "prayer", ishaStart, endOfNight, 6),
    mkNight("watira", "صلاة الوتيرة", "ركعتان من جلوس", "deed", watiraStart, endOfNight, 4),
    mkNight("layl", "صلاة الليل", "11 ركعة", "deed", laylStart, laylEnd, 4),
    mkNight("sahar", "أعمال السحر", "أسحار وأدعية", "deed", saharStart, saharEnd, 2)
  ];
}

function resolveClassifiedWindow(anchor, ctx, isMatchedAsEve = false) {
  const { pt, sunnah, prevSunnah, asrStart, ishaStart, endOfNight, nextFajr, now } = ctx;
  const isPreFajr = typeof ctx.isPreFajr === "boolean"
    ? ctx.isPreFajr
    : (!ctx.isAfterSunset && now < pt.fajr);
  const effectiveOngoingSunnah = ctx.ongoingSunnah || ctx.ongoingNight || prevSunnah
    || (ctx.prevSunset ? computeNightBoundaries(ctx.prevSunset, pt.fajr) : null);
  const ongoingMidnight = (isPreFajr && hasValidMidnight(effectiveOngoingSunnah))
    ? effectiveOngoingSunnah.middleOfTheNight
    : sunnah.middleOfTheNight;
  const resolveNightSpan = () => {
    if (ctx.nightStart && ctx.nightEnd) return { start: ctx.nightStart, end: ctx.nightEnd };
    return isPreFajr
      ? { start: ctx.prevSunset || ctx.eveSunset || ctx.eveningSunset || addMins(pt.sunset, -1440), end: pt.fajr }
      : { start: ctx.eveSunset || ctx.eveningSunset || pt.sunset, end: nextFajr };
  };
  if (isMatchedAsEve) return resolveNightSpan();

  const nightEnd = isPreFajr ? pt.fajr : nextFajr;
  const windowResolvers = {
    fajr: () => clampWindow(addMins(pt.fajr, 14), pt.sunrise),
    morning_deeds: () => {
      const rawEnd = addMins(pt.sunrise, 35);
      const end = isValidDateObj(pt.dhuhr) ? new Date(Math.min(rawEnd.getTime(), pt.dhuhr.getTime())) : rawEnd;
      return clampWindow(pt.fajr, end);
    },
    sunrise: () => {
      const rawEnd = addMins(pt.sunrise, 60);
      const end = isValidDateObj(pt.dhuhr) ? new Date(Math.min(rawEnd.getTime(), pt.dhuhr.getTime())) : rawEnd;
      return clampWindow(computeShuruqStart(pt) || addMins(pt.sunrise, 15), end);
    },
    dhuhr: () => clampWindow(addMins(pt.dhuhr, 10), pt.sunset),
    asr: () => clampWindow(addMins(asrStart, 10), pt.sunset),
    sunset: () => {
      const sunsetPt = (ctx.eveningPt && isValidDateObj(ctx.eveningPt.maghrib) && now <= ctx.eveningPt.maghrib)
        ? ctx.eveningPt
        : (ctx.dayPt || pt);
      return clampWindow(addMins(sunsetPt.sunset || pt.sunset, -12), isValidDateObj(sunsetPt.maghrib) ? sunsetPt.maghrib : pt.maghrib);
    },
    maghrib: () => clampWindow(addMins(pt.maghrib, 10), endOfNight),
    isha: () => clampWindow(addMins(ishaStart, 12), endOfNight),
    eve_deeds: () => {
      const span = resolveNightSpan();
      return clampWindow(span.start, span.end);
    },
    layl: () => {
      const start = isPreFajr
        ? (effectiveOngoingSunnah && isValidDateObj(effectiveOngoingSunnah.nightPrayer) ? effectiveOngoingSunnah.nightPrayer : ongoingMidnight)
        : (sunnah && isValidDateObj(sunnah.nightPrayer) ? sunnah.nightPrayer : sunnah.middleOfTheNight);
      return clampWindow(start, nightEnd);
    },
    sahar: () => {
      const sFloor = isPreFajr ? ongoingMidnight : sunnah.middleOfTheNight;
      const sRaw = addMins(nightEnd, -45);
      const sStart = (isValidDateObj(sFloor) && isValidDateObj(sRaw) && sRaw.getTime() < sFloor.getTime()) ? sFloor : sRaw;
      return clampWindow(sStart, nightEnd);
    }
  };
  return Object.hasOwn(windowResolvers, anchor) ? windowResolvers[anchor]() : null;
}

const DYNAMIC_RESOLVED_ANCHOR_MAP = {
  fajr: "fajr",
  sunrise: "sunrise",
  dhuhr: "dhuhr",
  asr: "asr",
  sunset: "sunset",
  maghrib: "maghrib",
  isha: "isha",
  midnight: "layl",
  last_third: "sahar"
};

function findOverlappingCoreStationId(resolvedWindow, coreStations, nowMs, { allowPrayer = false, allowOptional = false } = {}) {
  if (!resolvedWindow || !Array.isArray(coreStations) || !Number.isFinite(nowMs)) return null;
  const winStartMs = getValidTimeMs(resolvedWindow.start);
  const winEndMs = getValidTimeMs(resolvedWindow.end);
  if (!Number.isFinite(winStartMs) || !Number.isFinite(winEndMs)) return null;

  let activePrayerId = null;
  let activePrayerStartMs = -Infinity;
  let activeVisibleOtherId = null;
  let activeVisibleOtherStartMs = -Infinity;
  let activeOptionalOtherId = null;
  let activeOptionalOtherStartMs = -Infinity;
  let earliestUpcomingId = null;
  let earliestUpcomingStart = Infinity;

  for (let i = 0; i < coreStations.length; i++) {
    const st = coreStations[i];
    if (!st || !st.id || st.id === "eve_deeds" || st.id === "morning_deeds") continue;
    if (!allowPrayer && st.category === "prayer") continue;
    const filterCat = getStationFilterCategory(st);
    const isOptional = filterCat === "nightPrayer" || filterCat === "nawafil";
    if (!allowOptional && isOptional) continue;
    const stStartMs = getValidTimeMs(st.time);
    const stEndMs = getValidTimeMs(st.endTime);
    if (!Number.isFinite(stStartMs) || !Number.isFinite(stEndMs)) continue;
    if (!(stStartMs < winEndMs && stEndMs > winStartMs)) continue;

    if (nowMs >= stStartMs && nowMs <= stEndMs) {
      if (st.category === "prayer") {
        if (!activePrayerId || stStartMs > activePrayerStartMs) {
          activePrayerId = st.id;
          activePrayerStartMs = stStartMs;
        }
      } else {
        if (!isOptional) {
          if (!activeVisibleOtherId || stStartMs > activeVisibleOtherStartMs) {
            activeVisibleOtherId = st.id;
            activeVisibleOtherStartMs = stStartMs;
          }
        } else if (!activeOptionalOtherId || stStartMs > activeOptionalOtherStartMs) {
          activeOptionalOtherId = st.id;
          activeOptionalOtherStartMs = stStartMs;
        }
      }
    } else if (nowMs < stStartMs && stStartMs < earliestUpcomingStart) {
      earliestUpcomingStart = stStartMs;
      earliestUpcomingId = st.id;
    }
  }

  return (allowPrayer ? activePrayerId : null) || activeVisibleOtherId || (allowOptional ? activeOptionalOtherId : null) || earliestUpcomingId || null;
}

const ANCHOR_TO_STATION_ID = Object.freeze({
  morning_deeds: "morning_deeds",
  dhuhr: "dhuhr",
  asr: "asr",
  sunset: "ghuroob",
  maghrib: "maghrib",
  isha: "isha",
  eve_deeds: "eve_deeds",
  layl: "layl",
  sahar: "sahar"
});

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false, options = null) {
  if (effectiveMode !== "timed") return "anytime_daily";
  if ((classified && (classified.isTalisman || classified.isAntiSihr)) && effectiveAnchor === "sahar") {
    return "anytime_daily";
  }
  const titleNorm = getItemNormField(it, "_normTitle", "title");
  // نافلة الصبح تتبع محطة «نافلة الفجر» لا محطة صلاة الصبح
  if (titleNorm.includes("نافله صلاه الصبح") || titleNorm.includes("نافله الصبح")) return "nafila_fajr";
  // صلاة الوصية تُستخرج كبطاقة مستقلة ضمن مجموعة صلاة المغرب (تحت صلاة المغرب ونافلتها)
  if (titleNorm === "صلاه الوصيه") return "standalone_timed";
  const ew = it && it.execution_window;
  const opts = options && typeof options === "object" ? options : null;
  const resolvedWindow = opts && opts.resolvedWindow && typeof opts.resolvedWindow === "object" ? opts.resolvedWindow : null;
  const coreStations = opts && Array.isArray(opts.coreStations) ? opts.coreStations : null;
  const nowMs = opts && opts.now != null ? getValidTimeMs(opts.now) : NaN;

  const hasDynamicTrigger = Boolean(
    resolvedWindow &&
    typeof resolvedWindow.trigger === "string" &&
    DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.trigger]
  );

  const hasSpan = (s, e) => Boolean(
    (resolvedWindow && resolvedWindow.startAnchor === s && resolvedWindow.endAnchor === e) ||
    (ew && ew.start_anchor === s && ew.end_anchor === e)
  );
  const endsAtPreMidnight = (s, e) => e === "midnight" && s !== "midnight" && s !== "last_third";

  let anchorToMap = effectiveAnchor;
  if (!hasDynamicTrigger && (isMatchedAsEve || (ew && ew.is_eve === true))) {
    if (hasSpan("maghrib", "isha")) return "maghrib";
    if ((ew && ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr") || effectiveAnchor === "sahar") {
      anchorToMap = "sahar";
    } else {
      return "eve_deeds";
    }
  } else if (hasDynamicTrigger) {
    anchorToMap = DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.trigger];
  } else if (resolvedWindow && typeof resolvedWindow.startAnchor === "string") {
    if (resolvedWindow.startAnchor === "sunset" && resolvedWindow.endAnchor === "next_fajr") {
      anchorToMap = "eve_deeds";
    } else if (DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.startAnchor]) {
      anchorToMap = DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.startAnchor];
    }
  }
  if (
    anchorToMap === "layl" &&
    ((resolvedWindow && endsAtPreMidnight(resolvedWindow.startAnchor, resolvedWindow.endAnchor)) ||
      (ew && endsAtPreMidnight(ew.start_anchor, ew.end_anchor)))
  ) {
    anchorToMap = "isha";
  }

  let stationId;
  if (anchorToMap === "fajr") {
    const isExplicitSubh = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.includes("fajr"))
      || titleNorm.includes("تعقيب صلاه الصبح");
    const isMorningDeed = !isExplicitSubh && (
      hasSpan("fajr", "sunrise") ||
      hasArWord(titleNorm, "عهد") ||
      hasArWord(titleNorm, "صباح") ||
      titleNorm.includes("بين الطلوعين") ||
      titleNorm.includes("قبل طلوع الشمس") ||
      getItemNormField(it, "_normMain", "main").includes("بين الطلوعين")
    );
    stationId = isMorningDeed ? "morning_deeds" : "subh";
  } else if (anchorToMap === "sunrise") {
    const effectiveEndAnchor = (resolvedWindow?.endAnchor || ew?.end_anchor) || null;
    const isSunriseMorningWindow = !effectiveEndAnchor || effectiveEndAnchor === "sunrise";
    if (!showShuruq) {
      stationId = isSunriseMorningWindow ? "morning_deeds" : "standalone_timed";
    } else {
      let fitsShuruqWindow = isSunriseMorningWindow;
      if (fitsShuruqWindow && ew && ew.start_anchor === "sunrise" && ew.end_anchor === "sunrise" && (ew.start_offset_mins || 0) < 15) {
        fitsShuruqWindow = false;
      }
      if (fitsShuruqWindow && resolvedWindow && coreStations) {
        const shuruqStation = coreStations.find(st => st && st.id === "shuruq");
        const shuruqStartMs = shuruqStation ? getValidTimeMs(shuruqStation.time) : NaN;
        const shuruqEndMs = shuruqStation ? getValidTimeMs(shuruqStation.endTime) : NaN;
        const winStartMs = getValidTimeMs(resolvedWindow.start);
        const winEndMs = getValidTimeMs(resolvedWindow.end);
        if (
          (Number.isFinite(shuruqStartMs) && Number.isFinite(winStartMs) && winStartMs < shuruqStartMs) ||
          (Number.isFinite(shuruqEndMs) && Number.isFinite(winEndMs) && winEndMs > shuruqEndMs)
        ) {
          fitsShuruqWindow = false;
        }
      }
      stationId = fitsShuruqWindow ? "shuruq" : (isSunriseMorningWindow ? "morning_deeds" : "standalone_timed");
    }
  } else if (anchorToMap === "day_hour") {
    stationId = "standalone_timed";
  } else {
    stationId = ANCHOR_TO_STATION_ID[anchorToMap] || "anytime_daily";
  }

  if (resolvedWindow && coreStations && Number.isFinite(nowMs) && stationId !== "anytime_daily" && stationId !== "standalone_timed") {
    const winStartMs = getValidTimeMs(resolvedWindow.start);
    const winEndMs = getValidTimeMs(resolvedWindow.end);
    const isWindowActive = Number.isFinite(winStartMs) && Number.isFinite(winEndMs) && nowMs >= winStartMs && nowMs <= winEndMs;
    if (isWindowActive) {
      const mappedStation = coreStations.find(st => st && st.id === stationId);
      const mappedStartMs = mappedStation ? getValidTimeMs(mappedStation.time) : NaN;
      const mappedEndMs = mappedStation ? getValidTimeMs(mappedStation.endTime) : NaN;
      const isBeforeMappedStart = Number.isFinite(mappedStartMs) && nowMs < mappedStartMs;
      const isAfterMappedEnd = Number.isFinite(mappedEndMs) && nowMs > mappedEndMs;
      const isPrePrayerLeadIn = Boolean(
        ew &&
        ew.trigger_position === "before" &&
        mappedStation &&
        (mappedStation.category === "prayer" || isPrayerPhaseStation(mappedStation.id))
      );
      if (mappedStation && ((isBeforeMappedStart && !isPrePrayerLeadIn) || isAfterMappedEnd)) {
        const allowPrayer = Boolean(
          hasDynamicTrigger ||
          (ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) ||
          mappedStation.category === "prayer"
        );
        const mappedCat = getStationFilterCategory(mappedStation);
        const allowOptional = mappedCat === "nightPrayer" || mappedCat === "nawafil";
        const overlappingId = findOverlappingCoreStationId(resolvedWindow, coreStations, nowMs, { allowPrayer, allowOptional });
        if (overlappingId) {
          const overlappingStation = coreStations.find(st => st && st.id === overlappingId);
          const ovCat = overlappingStation ? getStationFilterCategory(overlappingStation) : "";
          const ovIsOptional = ovCat === "nightPrayer" || ovCat === "nawafil";
          const ovStartMs = overlappingStation ? getValidTimeMs(overlappingStation.time) : NaN;
          const ovEndMs = overlappingStation ? getValidTimeMs(overlappingStation.endTime) : NaN;
          if (
            overlappingStation &&
            (allowPrayer || overlappingStation.category !== "prayer") &&
            (allowOptional || !ovIsOptional) &&
            Number.isFinite(ovStartMs) &&
            Number.isFinite(ovEndMs) &&
            nowMs >= ovStartMs &&
            nowMs <= ovEndMs
          ) {
            stationId = overlappingId;
          }
        }
      }
    }
  }

  return stationId;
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

function sortDrawerDeeds(now, deeds) {
  if (!Array.isArray(deeds) || deeds.length === 0) return [];
  const { activeNow, upcoming, endedFixed, anytime } = partitionStations(now, deeds);
  return [...activeNow, ...upcoming, ...endedFixed, ...anytime];
}

function buildAlertSpecialStations(dayPt, eveningSunnah, ongoingSunnah = null, isPreFajr = false) {
  const activeNightSunnah = (isPreFajr && hasValidMidnight(ongoingSunnah)) ? ongoingSunnah : eveningSunnah;
  const midnightTime = activeNightSunnah && isValidDateObj(activeNightSunnah.middleOfTheNight)
    ? activeNightSunnah.middleOfTheNight
    : null;
  const midnightNightStart = activeNightSunnah && isValidDateObj(activeNightSunnah.start)
    ? activeNightSunnah.start
    : null;
  const dayAnchorField = dayPt && isValidDateObj(dayPt.dhuhr) ? { dayAnchor: dayPt.dhuhr } : {};
  return {
    midnight: { id: "midnight", name: "منتصف الليل الشرعي", time: midnightTime, nightStart: midnightNightStart },
    shuruq: { id: "shuruq", name: "صلاة الشروق", time: computeShuruqStart(dayPt), ...dayAnchorField }
  };
}

const PRAYER_ASSOCIATED_STATION_MAP = {
  nafila_fajr: "subh",
  nafila_dhuhr: "dhuhr",
  nafila_asr: "asr",
  ghuroob: "maghrib",
  nafila_maghrib: "maghrib",
  ghufayla: "maghrib",
  "m-503": "maghrib",
  watira: "isha"
};

const PRE_PRAYER_STATION_IDS = new Set([
  "nafila_fajr",
  "nafila_dhuhr",
  "nafila_asr",
  "ghuroob"
]);

const NAWAFIL_STATION_IDS = new Set([
  "nafila_fajr",
  "nafila_dhuhr",
  "nafila_asr",
  "nafila_maghrib",
  "watira",
  "ghufayla",
  "m-503"
]);


/** محطتا الإمساك والإفطار ليوم الصيام (تظهران فقط في يوم صيام واجب أو مستحب). */
function buildFastingStations(dayPt, hijri, dow, daysInMonth = 30) {
  if (!dayPt || !hijri) return [];
  const fasting = getFastingDayInfo({ month: hijri.month, day: hijri.day, dow, daysInMonth });
  if (!fasting) return [];
  const isObligatory = fasting.type === "obligatory";
  const kind = isObligatory ? "الصيام الواجب" : "الصيام المستحب";
  const reason = fasting.reason || (fasting.isWeekly ? "صيام الاثنين والخميس" : "");
  const dayAnchorField = isValidDateObj(dayPt.dhuhr) ? { dayAnchor: dayPt.dhuhr } : {};
  const out = [];
  if (isValidDateObj(dayPt.fajr)) {
    out.push({
      id: "imsak",
      name: "الإمساك",
      kind,
      category: "fasting",
      fastingType: fasting.type,
      fastingReason: reason,
      isCore: true,
      time: addMins(dayPt.fajr, -10),
      endTime: dayPt.fajr,
      ...dayAnchorField,
      stepCount: 2
    });
  }
  if (isValidDateObj(dayPt.maghrib)) {
    out.push({
      id: "iftar",
      name: "الإفطار",
      kind,
      category: "fasting",
      fastingType: fasting.type,
      fastingReason: reason,
      isCore: true,
      time: dayPt.maghrib,
      endTime: addMins(dayPt.maghrib, 20),
      ...dayAnchorField,
      stepCount: 2
    });
  }
  return out;
}

// مقدار أداء الفريضة اللاحقة (أربع ركعات تقريباً): آخر وقت الظهر والمغرب يسبق آخر وقت العصر والعشاء بهذا المقدار
const NEXT_PRAYER_RESERVE_MINUTES = 10;

function endBeforeNextPrayer(endTime, startTime) {
  if (!isValidDateObj(endTime) || !isValidDateObj(startTime)) return endTime;
  const earlier = addMins(endTime, -NEXT_PRAYER_RESERVE_MINUTES);
  return earlier.getTime() > startTime.getTime() ? earlier : endTime;
}

// أقسام الأعمال داخل بطاقات الصلوات (الواجبة والمستحبة): قبل الصلاة، أثناء الصلاة، بعد الصلاة، وأعمال هذا الوقت
const PRAYER_PHASE_STATION_IDS = new Set([
  "subh", "dhuhr", "asr", "maghrib", "isha",
  "nafila_fajr", "nafila_dhuhr", "nafila_asr", "nafila_maghrib", "ghufayla", "watira", "layl"
]);

const PRAYER_PHASES = Object.freeze([
  Object.freeze({ key: "before", label: "قبل الصلاة" }),
  Object.freeze({ key: "during", label: "أثناء الصلاة" }),
  Object.freeze({ key: "after", label: "بعد الصلاة" }),
  Object.freeze({ key: "general", label: "أعمال هذا الوقت" })
]);

function isPrayerPhaseStation(stationId) {
  return PRAYER_PHASE_STATION_IDS.has(stationId);
}

const deedPrayerPhaseCache = new WeakMap();

function getDeedPrayerPhase(deed) {
  if (!deed || typeof deed !== "object") return "general";
  const raw = deed.rawItem && typeof deed.rawItem === "object" ? deed.rawItem : deed;
  if (deedPrayerPhaseCache.has(raw)) return deedPrayerPhaseCache.get(raw);
  const ew = raw.execution_window;
  const pos = ew && ew.trigger_position;
  let phase;
  if (pos === "before" || pos === "during" || pos === "after") {
    phase = pos;
  } else {
    const title = typeof raw.title === "string" ? raw.title : (typeof deed.name === "string" ? deed.name : "");
    phase = (/في (سجدة|سجود|ركوع|قنوت)|أثناء/.test(title) && !title.includes("سجدة الشكر")) ? "during" : "general";
  }
  deedPrayerPhaseCache.set(raw, phase);
  return phase;
}

const DEFAULT_TIMER_FILTERS = Object.freeze({
  obligatory: true,
  nightPrayer: false,
  nawafil: false,
  taqibat: true,
  adhkar: true,
  fastObligatory: true,
  fastRecommended: false,
  nightPrayerBeforeNawafil: false
});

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
const DAILY_UNTIMED_SECTION_LABELS = Object.freeze({
  prayers: "صلوات",
  duas: "أدعية",
  ziyarat: "زيارات",
  adhkar: "أذكار وتسبيحات",
  amal: "أعمال ومناسك",
  purpose_specific: "أدعية لحاجات وأغراض محددة",
  bedtime: "قبل النوم"
});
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

function formatShelfDeedSearchMeta(deed) {
  if (!deed || typeof deed !== "object") return "";
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(normalizeUiDigits(label));
  const sectionLabel = getDailyUntimedSectionLabel(deed);
  if (sectionLabel) parts.push(sectionLabel);
  if (deed.isOccasion === true) parts.push("مناسبة اليوم");
  return parts.join(" ");
}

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

const TAQIBAT_OBLIGATORY_PRAYER_TRIGGERS = new Set(["fajr", "subh", "dhuhr", "asr", "maghrib", "isha"]);
const TAQIBAT_SOLAR_ANCHORS = new Set(["sunrise", "sunset", "shuruq", "ghuroob", "midnight"]);
const taqibatDeedCache = new WeakMap();

function isTaqibatDeed(deed) {
  if (!deed || typeof deed !== "object") return false;
  const raw = deed.rawItem || deed;
  const cacheKey = raw && typeof raw === "object" ? raw : deed;
  if (taqibatDeedCache.has(cacheKey)) return taqibatDeedCache.get(cacheKey);
  let result;
  if (typeof raw?.type === "string" && raw.type.trim() === "صلوات ركعتية") {
    result = false;
  } else if (getDailyUntimedSection(raw) === "purpose_specific") {
    result = false;
  } else {
    const ew = raw && raw.execution_window && typeof raw.execution_window === "object" ? raw.execution_window : null;
    const pos = ew && typeof ew.trigger_position === "string" ? ew.trigger_position.trim() : "";
    if (pos === "during" || pos === "before") {
      result = false;
    } else if (pos === "after") {
      result = Array.isArray(ew.prayer_triggers)
        && ew.prayer_triggers.some(p => TAQIBAT_OBLIGATORY_PRAYER_TRIGGERS.has(String(p || "").trim().toLowerCase()));
    } else if (
      ew &&
      (!Array.isArray(ew.prayer_triggers) || ew.prayer_triggers.length === 0) &&
      (TAQIBAT_SOLAR_ANCHORS.has(String(ew.start_anchor || "").trim().toLowerCase()) ||
        TAQIBAT_SOLAR_ANCHORS.has(String(ew.end_anchor || "").trim().toLowerCase()))
    ) {
      result = false;
    } else {
      result = (raw.type ? getItemNormField(raw, "_normType", "type") : normArSafe(deed.kind || "")).includes("تعقيب")
        || (raw.title ? getItemNormField(raw, "_normTitle", "title") : normArSafe(deed.name || "")).includes("تعقيب");
    }
  }
  taqibatDeedCache.set(cacheKey, result);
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
      const kept = deeds.filter(d => (isTaqibatDeed(d) ? f.taqibat : f.adhkar));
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

function mergeNawafilIntoPrayerSections({ activeNow = [], upcoming = [], endedFixed = [] } = {}) {
  const buckets = {
    active: Array.isArray(activeNow) ? activeNow.filter(Boolean) : [],
    upcoming: Array.isArray(upcoming) ? upcoming.filter(Boolean) : [],
    ended: Array.isArray(endedFixed) ? endedFixed.filter(Boolean) : []
  };
  const stationModeById = new Map();
  const prayerSectionById = new Map();
  for (const mode of ["active", "upcoming", "ended"]) {
    const list = buckets[mode];
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (!st || !st.id) continue;
      if (!stationModeById.has(st.id)) stationModeById.set(st.id, mode);
      if (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)) {
        if (!prayerSectionById.has(st.id)) prayerSectionById.set(st.id, mode);
      }
    }
  }

  const merged = { active: [], upcoming: [], ended: [] };
  const movedBySection = { active: [], upcoming: [], ended: [] };
  for (const mode of ["active", "upcoming", "ended"]) {
    const list = buckets[mode];
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (!st) continue;
      if (NAWAFIL_STATION_IDS.has(st.id)) {
        const parentPrayerId = PRAYER_ASSOCIATED_STATION_MAP[st.id];
        const targetMode = parentPrayerId ? prayerSectionById.get(parentPrayerId) : null;
        if (targetMode && targetMode !== mode) {
          movedBySection[targetMode].push(st);
          continue;
        }
      }
      merged[mode].push(st);
    }
  }

  for (const mode of ["active", "upcoming", "ended"]) {
    if (movedBySection[mode].length > 0) {
      merged[mode].push(...movedBySection[mode]);
    }
  }

  return {
    activeNow: merged.active,
    upcoming: merged.upcoming,
    endedFixed: merged.ended,
    stationModeById
  };
}

function groupSectionStations(items = []) {
  if (!Array.isArray(items) || !items.length) return [];
  const obligatoryPresent = new Set();
  for (let i = 0; i < items.length; i++) {
    const st = items[i];
    if (st && (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id))) {
      obligatoryPresent.add(st.id);
    }
  }

  const preByPrayer = new Map();
  const postByPrayer = new Map();
  const claimedIds = new Set();
  for (let i = 0; i < items.length; i++) {
    const st = items[i];
    if (!st) continue;
    const parentPrayerId = PRAYER_ASSOCIATED_STATION_MAP[st.id];
    if (parentPrayerId && obligatoryPresent.has(parentPrayerId)) {
      const targetMap = PRE_PRAYER_STATION_IDS.has(st.id) ? preByPrayer : postByPrayer;
      if (!targetMap.has(parentPrayerId)) targetMap.set(parentPrayerId, []);
      targetMap.get(parentPrayerId).push(st);
      claimedIds.add(st.id);
    }
  }

  const blocks = [];
  let standaloneBuf = [];
  const flushStandalone = () => {
    if (standaloneBuf.length > 0) {
      blocks.push({ type: "standalone", items: standaloneBuf });
      standaloneBuf = [];
    }
  };

  for (let i = 0; i < items.length; i++) {
    const st = items[i];
    if (!st || claimedIds.has(st.id)) continue;
    if (obligatoryPresent.has(st.id)) {
      flushStandalone();
      const preAssociated = (preByPrayer.get(st.id) || []).slice().sort(compareStationTieBreak);
      const postAssociated = (postByPrayer.get(st.id) || []).slice().sort(compareStationTieBreak);
      blocks.push({
        type: "prayer-group",
        prayer: st,
        preAssociated,
        postAssociated
      });
    } else {
      standaloneBuf.push(st);
    }
  }
  flushStandalone();
  return blocks;
}

const WorshipSchedule = {
  resolveIslamicDayContext: tzResolveIslamicDayContext,
  resolveScheduleTimeContext,
  normArSafe,
  hasArWord,
  buildCoreWorshipStations,
  buildAlertSpecialStations,
  resolveClassifiedWindow,
  resolveParentStationId,
  partitionStations,
  sortDrawerDeeds,
  CORE_STATION_ORDER,
  getDeedSpecificityTier,
  compareDeedsBySpecificity,
  DEFAULT_TIMER_FILTERS,
  normalizeTimerFilters,
  isTimerFilterLocked,
  toggleTimerFilterState,
  getStationFilterCategory,
  isTaqibatDeed,
  filterWorshipSchedule,
  getFastingDayRuling,
  getFastingDayInfo,
  buildFastingStations,
  getDeedPrayerPhase,
  isPrayerPhaseStation,
  PRAYER_PHASES,
  DAILY_UNTIMED_SECTIONS,
  getDailyUntimedSection,
  getDailyUntimedSectionLabel,
  formatShelfDeedSearchMeta,
  mergeNawafilIntoPrayerSections,
  groupSectionStations,
  lookupDayBucketIds
};

const EW_ANCHOR_TO_STATION_ANCHOR = Object.freeze({
  ...DYNAMIC_RESOLVED_ANCHOR_MAP,
  day_hour: "day_hour"
});

const IFTAR_GRACE_MS = 20 * 60000;

const intOrZero = v => (Number.isInteger(v) ? v : 0);

let dayRuleMatcherFn = null;
let dayRuleMatcherPromise = null;

function ensureDayRuleMatcherLoaded() {
  if (dayRuleMatcherFn) return Promise.resolve(dayRuleMatcherFn);
  if (dayRuleMatcherPromise) return dayRuleMatcherPromise;
  dayRuleMatcherPromise = import("./day-rule-matcher.js")
    .then(mod => {
      dayRuleMatcherFn = typeof mod?.matchOccasionsForDate === "function" ? mod.matchOccasionsForDate : null;
      if (dayRuleMatcherFn && !state.hijriDayBuckets) {
        invalidateWorshipCache();
        coreHooks.renderWorshipTimes?.();
      }
      return dayRuleMatcherFn;
    })
    .catch(() => {
      dayRuleMatcherPromise = null;
      return null;
    });
  return dayRuleMatcherPromise;
}

if (typeof process !== "undefined" && process.versions?.node) {
  const mod = await import("./day-rule-matcher.js").catch(() => null);
  if (typeof mod?.matchOccasionsForDate === "function") {
    dayRuleMatcherFn = mod.matchOccasionsForDate;
  }
}

function isWeeklyPracticeItem(it, schedMap) {
  const itemEw = it.execution_window;
  const schedRules = schedMap && schedMap[String(it.id)];
  const hasWeekdayRule = Array.isArray(schedRules) && schedRules.some(r => r && r.type === "weekday");
  const hasWeekdaySubWindow = Boolean(
    itemEw && Array.isArray(itemEw.windows) && itemEw.windows.some(w => w && Array.isArray(w.weekdays) && w.weekdays.length > 0)
  );
  return Boolean(
    (itemEw && itemEw.recurrence === "weekly") ||
    it.temporal === "أسبوعي / أيام الأسبوع" ||
    hasWeekdayRule ||
    hasWeekdaySubWindow
  );
}

function shiftCalendarDateLocal(date, deltaDays, tzOverride) {
  const tz = tzOverride !== undefined ? tzOverride : getActiveTimeZone();
  return AstroEngine.shiftCalendarDate(date, deltaDays, tz);
}

function buildCalcParameters(coords, settings) {
  const s = normalizeCalcSettings(settings);
  return AstroEngine.buildCalcParameters(coords, s, AstroEngine);
}

function computeAstronomicalNight(nightStart, nightEnd) {
  return AstroEngine.computeNightBoundaries(nightStart, nightEnd);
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
  const params = buildCalcParameters(coords, activeSettings);
  return AstroEngine.computePrayerTimes(coords, now, activeSettings, {
    engine: AstroEngine,
    params,
    timeZone
  });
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
  anytimeDeeds: null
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
  const boundary = pickValidSunset(pt);
  const isAfterSunset = Boolean(boundary && now >= boundary);
  const prevBoundary = baseTimes && TzDate.isValidDateObj(baseTimes.prevSunset) ? baseTimes.prevSunset : null;
  const isBeforePrevSunset = !isAfterSunset && Boolean(prevBoundary && now < prevBoundary);
  const isPreFajr = !isAfterSunset && !isBeforePrevSunset && Boolean(pt && TzDate.isValidDateObj(pt.fajr) && now < pt.fajr);
  if (isAfterSunset && !worshipCache.nextBaseTimes) {
    const nextDay = shiftCalendarDateLocal(now, 1);
    worshipCache.nextBaseTimes = getBaseTimes(nextDay);
  }
  if ((isPreFajr || isBeforePrevSunset) && !worshipCache.prevBaseTimes) {
    const prevDay = shiftCalendarDateLocal(now, -1);
    worshipCache.prevBaseTimes = getBaseTimes(prevDay);
  }
  const precomputedOngoing = (baseTimes && baseTimes.ongoingNight && TzDate.isValidDateObj(baseTimes.ongoingNight.middleOfTheNight))
    ? baseTimes.ongoingNight
    : ((baseTimes && baseTimes.prevSunnah && TzDate.isValidDateObj(baseTimes.prevSunnah.middleOfTheNight))
      ? baseTimes.prevSunnah
      : null);
  const ongoingSunnah = isPreFajr
    ? (precomputedOngoing || (worshipCache.prevBaseTimes && worshipCache.prevBaseTimes.pt && pt
      ? computeAstronomicalNight(worshipCache.prevBaseTimes.pt.sunset, pt.fajr)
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

function getWorshipCacheKey(now = new Date()) {
  const cachedBase = getCachedBaseTimes(now);
  const { baseTimes, prevBaseTimes, nextBaseTimes, ongoingSunnah, isPreFajr } = cachedBase;
  const periodBucket = getPrayerPeriodBucket(now, baseTimes, ongoingSunnah);
  const dayCtx = getIslamicDayContext(now, {
    pt: baseTimes && baseTimes.pt,
    prevPt: prevBaseTimes && prevBaseTimes.pt,
    nextPt: nextBaseTimes && nextBaseTimes.pt
  });
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const dailyBaseKey = getDailyBaseCacheKey(cachedBase, null, dayCtx, nowMs);
  const midDate = (isPreFajr && ongoingSunnah && TzDate.isValidDateObj(ongoingSunnah.middleOfTheNight))
    ? ongoingSunnah.middleOfTheNight
    : (baseTimes && baseTimes.sunnah && TzDate.isValidDateObj(baseTimes.sunnah.middleOfTheNight)
      ? baseTimes.sunnah.middleOfTheNight
      : null);
  const midMs = midDate ? midDate.getTime() : NaN;
  const inBedtimePhase = Number.isFinite(nowMs) && Number.isFinite(midMs) && nowMs >= midMs - 25 * 60000 ? 1 : 0;
  return `${dailyBaseKey}|${periodBucket}|${inBedtimePhase}|${state.showShuruq ? 1 : 0}|${state.showAsrFadila ? 1 : 0}|${state.showIshaOpt ? 1 : 0}`;
}

function isWorshipCacheValid(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs) || !worshipCache.stations) return false;
  if (nowMs < worshipCache.validFromMs || nowMs >= worshipCache.nextTransitionMs) return false;
  return worshipCache.key === getWorshipCacheKey(now);
}

function resolveOngoingSunnahForCtx(ctx) {
  if (ctx.ongoingSunnah) return ctx.ongoingSunnah;
  if (ctx.ongoingNight) return ctx.ongoingNight;
  if (ctx.prevSunnah) return ctx.prevSunnah;
  if (ctx.prevSunset) return computeAstronomicalNight(ctx.prevSunset, ctx.pt.fajr);
  const todayBase = getBaseTimes(ctx.now);
  if (todayBase && (todayBase.ongoingNight || todayBase.prevSunnah)) {
    return todayBase.ongoingNight || todayBase.prevSunnah;
  }
  const prevPt = getBaseTimes(shiftCalendarDateLocal(ctx.now, -1)).pt;
  return computeAstronomicalNight(prevPt.sunset, ctx.pt.fajr);
}

function resolveAnchorTime(anchor, ctx, isEnd = false, isEve = false) {
  const { pt, sunnah, asrStart, ishaStart, endOfNight, nextFajr, now, isAfterSunset } = ctx;
  const isPreFajr = typeof ctx.isPreFajr === "boolean" ? ctx.isPreFajr : (!isAfterSunset && now < pt.fajr);
  switch (anchor) {
    case "fajr": return pt.fajr;
    case "sunrise": return pt.sunrise;
    case "dhuhr": return pt.dhuhr;
    case "asr": {
      const astroAsr = (ctx.dayPt && ctx.dayPt.asr) || pt.asr;
      return (astroAsr && !Number.isNaN(astroAsr.getTime())) ? astroAsr : asrStart;
    }
    case "sunset": return (isEve && !isEnd && (ctx.eveSunset || ctx.eveningSunset)) ? (ctx.eveSunset || ctx.eveningSunset) : pt.sunset;
    case "maghrib": return pt.maghrib;
    case "isha": {
      const astroIsha = (ctx.eveningPt && ctx.eveningPt.isha) || pt.isha;
      return (astroIsha && !Number.isNaN(astroIsha.getTime())) ? astroIsha : ishaStart;
    }
    case "midnight":
      return endOfNight || (isPreFajr ? resolveOngoingSunnahForCtx(ctx).middleOfTheNight : (sunnah && sunnah.middleOfTheNight));
    case "last_third":
      return isPreFajr ? resolveOngoingSunnahForCtx(ctx).lastThirdOfTheNight : sunnah.lastThirdOfTheNight;
    case "next_fajr":
      return (isPreFajr && isEnd) ? pt.fajr : nextFajr;
    default:
      return pt.fajr;
  }
}

function resolvePrayerTriggerWindow(ew, ctx) {
  const { pt, asrStart, ishaStart, endOfNight, now } = ctx;
  const triggers = ew.prayer_triggers;
  const pos = ew.trigger_position || "after";
  const startOff = Number.isInteger(ew.start_offset_mins)
    ? ew.start_offset_mins
    : (pos === "before" ? -5 : (pos === "during" ? 0 : 10));
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;

  const dhuhrEnd = ctx.dhuhrEnd || pt.sunset;
  const maghribEnd = ctx.maghribEnd || endOfNight;
  const hasDhuhrTrigger = triggers.includes("dhuhr");
  const hasMaghribTrigger = triggers.includes("maghrib");
  const astroAsr = (ctx.dayPt && ctx.dayPt.asr) || pt.asr;
  const astroIsha = (ctx.eveningPt && ctx.eveningPt.isha) || pt.isha;
  const effectiveAsrStart = (hasDhuhrTrigger && astroAsr && !Number.isNaN(astroAsr.getTime()))
    ? astroAsr
    : asrStart;
  const effectiveIshaStart = (hasMaghribTrigger && astroIsha && !Number.isNaN(astroIsha.getTime()))
    ? astroIsha
    : ishaStart;
  const prayerWindows = {
    fajr: { start: pt.fajr, end: pt.sunrise, endAnchor: "sunrise" },
    dhuhr: { start: pt.dhuhr, end: dhuhrEnd, endAnchor: "sunset" },
    asr: { start: effectiveAsrStart, end: pt.sunset, endAnchor: "sunset" },
    maghrib: { start: pt.maghrib, end: maghribEnd, endAnchor: "midnight" },
    isha: { start: effectiveIshaStart, end: endOfNight, endAnchor: "midnight" }
  };
  const explicitEnd = (pos !== "before" && ew.end_anchor)
    ? resolveAnchorTime(ew.end_anchor, ctx, true)
    : null;
  const hasValidExplicitEnd = Boolean(explicitEnd && !Number.isNaN(explicitEnd.getTime()));

  const candidates = [];
  for (let i = 0; i < triggers.length; i++) {
    const trigger = triggers[i];
    const base = prayerWindows[trigger];
    if (!base || !base.start || Number.isNaN(base.start.getTime())) continue;
    if (pos === "before") {
      const s = addMins(base.start, startOff < 0 ? startOff : -5);
      const e = addMins(base.start, endOff > 0 ? endOff : 5);
      candidates.push({ start: s, end: e, trigger, startAnchor: trigger, endAnchor: trigger });
    } else {
      let baseEnd = base.end;
      let effEndAnchor = base.endAnchor;
      if (hasValidExplicitEnd) {
        if (triggers.length === 1 && explicitEnd > base.start) {
          baseEnd = explicitEnd;
          effEndAnchor = ew.end_anchor;
        } else if (triggers.length > 1 && i === triggers.length - 1 && explicitEnd > base.start && explicitEnd < base.end) {
          baseEnd = explicitEnd;
          effEndAnchor = ew.end_anchor;
        }
      }
      const s = addMins(base.start, startOff);
      const e = addMins(baseEnd, endOff);
      candidates.push({ start: s, end: clampWindowEnd(s, e), trigger, startAnchor: trigger, endAnchor: effEndAnchor });
    }
  }
  if (!candidates.length) return null;
  return selectBestCandidateWindow(candidates, now, ctx);
}

const clampWindowEnd = (start, end) => (end >= start ? end : addMins(start, 30));

function buildDeedEntry(it, isWeekly, isOccasion, extra) {
  return {
    id: "m-" + it.id,
    name: it.title,
    kind: it.type,
    category: "deed",
    isCore: false,
    isWeekly,
    isOccasion,
    rawItem: it,
    ...extra
  };
}

function buildUntimedDeedEntry(it, isWeeklyMatch, isOccasionMatch) {
  return buildDeedEntry(it, isWeeklyMatch, isOccasionMatch, {
    parentStationId: "anytime_daily",
    scheduleMode: "anytime",
    scheduleAnchor: null,
    heroEligible: false,
    untimed: true,
    time: null,
    endTime: null
  });
}

function selectBestCandidateWindow(candidates, now, ctx) {
  candidates.sort((a, b) => a.start.getTime() - b.start.getTime());
  if (typeof ctx.collectBoundary === "function") {
    for (let i = 0; i < candidates.length; i++) {
      ctx.collectBoundary(candidates[i].start, 0);
      ctx.collectBoundary(candidates[i].end, 1);
    }
  }

  let activeCandidate = null;
  for (let i = 0; i < candidates.length; i++) {
    if (now >= candidates[i].start && now <= candidates[i].end) {
      if (!activeCandidate || candidates[i].start.getTime() > activeCandidate.start.getTime()) {
        activeCandidate = candidates[i];
      }
    }
  }
  if (activeCandidate) return activeCandidate;
  for (let i = 0; i < candidates.length; i++) {
    if (now < candidates[i].start) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function resolveNightBoundsForCtx(ctx, eveStart, isPreFajr) {
  if (ctx.nightStart && ctx.nightEnd) return { start: ctx.nightStart, end: ctx.nightEnd };
  if (isPreFajr) {
    const prevSunset = ctx.prevSunset || eveStart || getBaseTimes(shiftCalendarDateLocal(ctx.now, -1)).pt.sunset;
    return { start: prevSunset, end: ctx.pt.fajr };
  }
  return { start: eveStart, end: ctx.nextFajr };
}

function resolveSunsetToMaghribSpec(ctx, sOff, eOff) {
  const { pt, now } = ctx;
  const eveSunsetSrc = ctx.eveSunset || ctx.eveningSunset || (ctx.eveningPt && ctx.eveningPt.sunset) || pt.sunset;
  const eveMaghribSrc = (ctx.eveningPt && ctx.eveningPt.maghrib) || pt.maghrib;
  const eveningStart = addMins(eveSunsetSrc, sOff);
  const eveningEnd = addMins(eveMaghribSrc, eOff);
  if (TzDate.isValidDateObj(eveningStart) && TzDate.isValidDateObj(eveningEnd)) {
    if (typeof ctx.collectBoundary === "function") {
      ctx.collectBoundary(eveningStart, 0);
      ctx.collectBoundary(eveningEnd, 1);
    }
    if (eveningEnd >= eveningStart && now <= eveningEnd) {
      return { start: eveningStart, end: eveningEnd };
    }
  }
  if (ctx.dayPt && TzDate.isValidDateObj(ctx.dayPt.sunset) && TzDate.isValidDateObj(ctx.dayPt.maghrib)) {
    const dayStart = addMins(ctx.dayPt.sunset, sOff);
    const resolvedDayEnd = clampWindowEnd(dayStart, addMins(ctx.dayPt.maghrib, eOff));
    if (typeof ctx.collectBoundary === "function") {
      ctx.collectBoundary(dayStart, 0);
      ctx.collectBoundary(resolvedDayEnd, 1);
    }
    return { start: dayStart, end: resolvedDayEnd };
  }
  return { start: eveningStart, end: clampWindowEnd(eveningStart, eveningEnd) };
}

function resolveExecutionWindowWithCandidates(ew, ctx, isMatchedAsEve = false) {
  const { pt, hourStepMs, now } = ctx;
  const eveStart = ctx.eveSunset || ctx.eveningSunset || pt.sunset;
  const isPreFajr = typeof ctx.isPreFajr === "boolean" ? ctx.isPreFajr : (!ctx.isAfterSunset && now < pt.fajr);
  const solarPhase = ctx.solarPhase || ((ctx.isAfterSunset || isPreFajr) ? "night" : "day");
  const resolveWindowSpec = (spec) => {
    const sOff = intOrZero(spec.start_offset_mins);
    const eOff = intOrZero(spec.end_offset_mins);
    if (spec.start_anchor === "sunset" && spec.end_anchor === "next_fajr") {
      const nb = resolveNightBoundsForCtx(ctx, eveStart, isPreFajr);
      return { start: addMins(nb.start, sOff), end: addMins(nb.end, eOff) };
    }
    if (spec.start_anchor === "sunset" && spec.end_anchor === "maghrib") {
      return resolveSunsetToMaghribSpec(ctx, sOff, eOff);
    }
    let s = addMins(resolveAnchorTime(spec.start_anchor, ctx, false), sOff);
    let e = addMins(resolveAnchorTime(spec.end_anchor, ctx, true), eOff);
    if (spec.start_anchor === "maghrib" && spec.end_anchor === "next_fajr" && isPreFajr) {
      s = addMins(pt.maghrib, sOff);
      e = addMins(pt.fajr, eOff);
    }
    return { start: s, end: clampWindowEnd(s, e) };
  };

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
    const startOff = intOrZero(ew.start_offset_mins);
    const endOff = intOrZero(ew.end_offset_mins);
    const baseStart = new Date(pt.sunrise.getTime() + hrIdx * hourStepMs);
    const baseEnd = new Date(baseStart.getTime() + hourStepMs);
    return { window: { start: addMins(baseStart, startOff), end: addMins(baseEnd, endOff) }, fanOutCandidates: null };
  }
  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const resolved = resolvePrayerTriggerWindow(ew, ctx);
    if (resolved) return { window: resolved, fanOutCandidates: null };
  }
  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    const dowFiltered = Number.isInteger(ctx.islamicDow)
      ? ew.windows.filter(w => !w || !Array.isArray(w.weekdays) || w.weekdays.length === 0 || w.weekdays.includes(ctx.islamicDow))
      : ew.windows;
    const baseWindows = dowFiltered.length > 0 ? dowFiltered : ew.windows;
    const hasPhaseTagged = baseWindows.some(w => w && (w.phase === "night" || w.phase === "day"));
    const targetPhase = isMatchedAsEve ? "night" : solarPhase;
    const pool = hasPhaseTagged
      ? baseWindows.filter(w => w && w.phase === targetPhase)
      : baseWindows;
    const effectivePool = pool.length > 0 ? pool : baseWindows;
    const candidates = [];
    for (let i = 0; i < effectivePool.length; i++) {
      const w = effectivePool[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      const specWin = resolveWindowSpec(w);
      if (!specWin || !specWin.start || Number.isNaN(specWin.start.getTime())) continue;
      candidates.push({
        ...specWin,
        startAnchor: w.start_anchor,
        endAnchor: w.end_anchor
      });
    }
    if (candidates.length > 0) {
      return {
        window: selectBestCandidateWindow(candidates, now, ctx),
        fanOutCandidates: !hasPhaseTagged && candidates.length > 1 ? candidates : null
      };
    }
  }
  const isEveWindow = isMatchedAsEve || ew.is_eve === true;
  const isSaharWindow = ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr";
  if (!isSaharWindow && (isEveWindow || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"))) {
    const applyOffsets = Boolean(ew.is_eve || ew.phase === "night" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"));
    const startOff = applyOffsets && Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = applyOffsets && Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const nb = resolveNightBoundsForCtx(ctx, eveStart, isPreFajr);
    return { window: { start: addMins(nb.start, startOff), end: addMins(nb.end, endOff) }, fanOutCandidates: null };
  }
  const startOff = intOrZero(ew.start_offset_mins);
  const endOff = intOrZero(ew.end_offset_mins);
  if (!isMatchedAsEve && ew.include_eve === true && ew.start_anchor === "sunset" && ew.end_anchor === "sunset") {
    const dayStart = addMins(pt.sunrise, startOff);
    return { window: { start: dayStart, end: clampWindowEnd(dayStart, addMins(pt.sunset, endOff)) }, fanOutCandidates: null };
  }
  if ((ew.start_anchor === "sunset" || ew.start_anchor === "maghrib") && ew.end_anchor === "next_fajr" && isPreFajr) {
    const prevStart = addMins(ew.start_anchor === "sunset" ? eveStart : pt.maghrib, startOff);
    return { window: { start: prevStart, end: clampWindowEnd(prevStart, addMins(pt.fajr, endOff)) }, fanOutCandidates: null };
  }
  if (ew.start_anchor === "sunset" && ew.end_anchor === "maghrib") {
    return { window: resolveSunsetToMaghribSpec(ctx, startOff, endOff), fanOutCandidates: null };
  }
  const start = addMins(resolveAnchorTime(ew.start_anchor, ctx, false, isEveWindow), startOff);
  return { window: { start, end: clampWindowEnd(start, addMins(resolveAnchorTime(ew.end_anchor, ctx, true, isEveWindow), endOff)) }, fanOutCandidates: null };
}

function resolveExecutionWindow(ew, ctx, isMatchedAsEve = false) {
  return resolveExecutionWindowWithCandidates(ew, ctx, isMatchedAsEve).window;
}

const WORSHIP_SLOT_RULES = [
  { slot: "sunset", words: ["مساء", "غروب"], phrases: ["اصفرار الشمس"] },
  { slot: "sahar", words: ["سحر", "اسحار"], requiresSahar: true },
  { slot: "layl", words: ["وتر", "تهجد", "ليل"], phrases: ["صلاه الليل", "جوف الليل", "منتصف الليل", "نصف الليل", "اخر الليل"] },
  { slot: "fajr", words: ["عهد", "صباح", "فجر", "صبح"], phrases: ["بين الطلوعين", "قبل طلوع الشمس"] },
  { slot: "asr", words: ["عصر"] },
  { slot: "dhuhr", words: ["ظهر", "زوال"] },
  { slot: "maghrib", words: ["مغرب", "غفيله"] },
  { slot: "isha", words: ["عشاء", "وتيره"] },
  { slot: "sunrise", words: ["شروق", "ضحي"], phrases: ["طلوع الشمس"] }
];

function matchWorshipSlot(normText, allowSahar) {
  if (!normText) return null;
  for (let i = 0; i < WORSHIP_SLOT_RULES.length; i++) {
    const rule = WORSHIP_SLOT_RULES[i];
    if (rule.requiresSahar && !allowSahar) continue;
    if (
      (rule.words && rule.words.some(w => hasArWord(normText, w))) ||
      (rule.phrases && rule.phrases.some(p => normText.includes(p)))
    ) {
      return rule.slot;
    }
  }
  return null;
}

const worshipClassCache = new WeakMap();

function isGenericAllDaySpan(startAnchor, endAnchor) {
  return (startAnchor === "sunrise" || startAnchor === "fajr") && endAnchor === "sunset";
}

function isGenericFullNightSpan(startAnchor, endAnchor) {
  return startAnchor === "sunset" && endAnchor === "next_fajr";
}

function deriveAnchorFromExecutionWindow(ew, allowSahar) {
  if (!ew || typeof ew !== "object") return null;
  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const mapped = EW_ANCHOR_TO_STATION_ANCHOR[ew.prayer_triggers[0]];
    if (mapped) return mapped;
  }
  if (ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr") {
    return allowSahar ? "sahar" : null;
  }
  if (
    (ew.start_anchor === "maghrib" && ew.end_anchor === "isha") ||
    (Array.isArray(ew.windows) && ew.windows.some(w => w && w.phase === "night" && w.start_anchor === "maghrib" && w.end_anchor === "isha"))
  ) {
    return "maghrib";
  }
  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      if (isGenericAllDaySpan(w.start_anchor, w.end_anchor) || isGenericFullNightSpan(w.start_anchor, w.end_anchor)) continue;
      const mapped = EW_ANCHOR_TO_STATION_ANCHOR[w.start_anchor];
      if (mapped && (allowSahar || mapped !== "sahar")) return mapped;
    }
  }
  if (ew.is_eve === true && ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr") {
    return "layl";
  }
  if (ew.start_anchor && !isGenericAllDaySpan(ew.start_anchor, ew.end_anchor)) {
    const mapped = EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor];
    if (mapped && (allowSahar || mapped !== "sahar")) return mapped;
  }
  return null;
}

function classifyWorshipItem(it) {
  const isObj = it !== null && typeof it === "object";
  if (isObj) {
    const cached = worshipClassCache.get(it);
    if (
      cached &&
      cached.title === it.title && cached.main === it.main && cached.type === it.type &&
      cached.schedule_mode === it.schedule_mode && cached.schedule_anchor === it.schedule_anchor &&
      cached.execution_window === it.execution_window
    ) {
      return cached.result;
    }
  }

  const titleNorm = getItemNormField(it, "_normTitle", "title");
  const typeNorm = getItemNormField(it, "_normType", "type");
  const isTalisman = typeNorm === "احراز وعوذات";
  const isAntiSihr = titleNorm.includes("بطلان السحر") || titleNorm.includes("ابطال السحر") || titleNorm.includes("لابطال السحر");
  const makeResult = (mode, anchor = null, heroEligible = false) => ({ mode, anchor, heroEligible, isTalisman, isAntiSihr });

  let result;
  if (isAntiSihr || (it && it.schedule_mode === "excluded")) {
    result = makeResult("excluded");
  } else if (it && it.schedule_mode === "anytime") {
    result = makeResult("anytime");
  } else {
    const allowSahar = !isTalisman;
    const explicitAnchor = (it && it.schedule_mode === "timed" && typeof it.schedule_anchor === "string" && it.schedule_anchor.trim())
      ? it.schedule_anchor.trim()
      : null;
    const structuredAnchor = (explicitAnchor && (allowSahar || explicitAnchor !== "sahar"))
      ? explicitAnchor
      : deriveAnchorFromExecutionWindow(it && it.execution_window, allowSahar);
    // Evaluate structured schedule metadata before Arabic title/chapter regex rules
    const anchor = structuredAnchor
      || matchWorshipSlot(titleNorm, allowSahar)
      || matchWorshipSlot(getItemNormField(it, "_normMain", "main"), allowSahar);
    result = anchor ? makeResult("timed", anchor, !isTalisman) : makeResult("anytime");
  }

  if (isObj) {
    worshipClassCache.set(it, {
      title: it.title, main: it.main, type: it.type,
      schedule_mode: it.schedule_mode, schedule_anchor: it.schedule_anchor, execution_window: it.execution_window,
      result
    });
  }
  return result;
}

function analyzeTimedSpecToggleDeps(it, effectiveAnchor) {
  const ew = it && it.execution_window;
  let dependsOnShuruq = effectiveAnchor === "sunrise";
  let dependsOnAsr = effectiveAnchor === "asr";
  let dependsOnIsha = effectiveAnchor === "isha";
  const checkSpan = span => {
    if (!span) return;
    if (span.start_anchor === "sunrise" || span.end_anchor === "sunrise") dependsOnShuruq = true;
    if (span.start_anchor === "asr" || span.end_anchor === "asr") dependsOnAsr = true;
    if (span.start_anchor === "isha" || span.end_anchor === "isha") dependsOnIsha = true;
  };
  if (ew) {
    checkSpan(ew);
    if (Array.isArray(ew.prayer_triggers)) {
      for (const t of ew.prayer_triggers) {
        if (t === "asr") dependsOnAsr = true;
        else if (t === "isha") dependsOnIsha = true;
      }
    }
    if (Array.isArray(ew.windows)) ew.windows.forEach(checkSpan);
  }
  return {
    dependsOnShuruq,
    dependsOnAsr,
    dependsOnIsha,
    windowDependsOnToggles: dependsOnAsr || dependsOnIsha,
    parentDependsOnToggles: dependsOnShuruq || dependsOnAsr || dependsOnIsha
  };
}

function resolveDailyBasePhaseContext(cachedBase, nowMs, scheduleCtx = null) {
  const {
    baseTimes = null,
    prevBaseTimes = null,
    ongoingSunnah = null,
    isAfterSunset = false,
    isBeforePrevSunset = false,
    isPreFajr = false
  } = cachedBase || {};
  const eveningPt = (scheduleCtx && scheduleCtx.eveningPt)
    || (((isPreFajr || isBeforePrevSunset) && prevBaseTimes && prevBaseTimes.pt)
      ? prevBaseTimes.pt
      : ((baseTimes && baseTimes.pt) || null));
  const ongoingNight = (scheduleCtx && scheduleCtx.ongoingNight)
    || (isPreFajr
      ? (ongoingSunnah
        || (prevBaseTimes && prevBaseTimes.sunnah)
        || (baseTimes && baseTimes.sunnah)
        || null)
      : null);
  const isNocturnalPhase = isAfterSunset || isPreFajr;
  const eveningMaghribDate = (isNocturnalPhase && eveningPt && TzDate.isValidDateObj(eveningPt.maghrib))
    ? eveningPt.maghrib
    : null;
  const maghribMs = eveningMaghribDate ? eveningMaghribDate.getTime() : NaN;
  const inSunsetToMaghribTwilight = Boolean(
    isNocturnalPhase && Number.isFinite(nowMs) && Number.isFinite(maghribMs) && nowMs <= maghribMs
  );
  const inIftarGrace = Boolean(
    isNocturnalPhase && Number.isFinite(nowMs) && Number.isFinite(maghribMs) && nowMs <= maghribMs + IFTAR_GRACE_MS
  );
  const ongoingMidnightDate = (isPreFajr && ongoingNight && TzDate.isValidDateObj(ongoingNight.middleOfTheNight))
    ? ongoingNight.middleOfTheNight
    : null;
  const ongoingMidMs = ongoingMidnightDate ? ongoingMidnightDate.getTime() : NaN;
  const inMidnightCatchup = Boolean(
    Number.isFinite(nowMs) && Number.isFinite(ongoingMidMs) && nowMs <= ongoingMidMs + ALERT_CATCHUP_MS
  );
  return {
    eveningPt,
    ongoingNight,
    eveningMaghribDate,
    ongoingMidnightDate,
    inSunsetToMaghribTwilight,
    inIftarGrace,
    inMidnightCatchup
  };
}

function getDailyBaseCacheKey(cachedBase, scheduleCtx, dayCtx, nowMs) {
  const { baseKey, isAfterSunset, isPreFajr } = cachedBase;
  const {
    inSunsetToMaghribTwilight,
    inIftarGrace,
    inMidnightCatchup
  } = resolveDailyBasePhaseContext(cachedBase, nowMs, scheduleCtx);
  const hijriTag = (dayCtx && dayCtx.hijriKey) || "";
  const hijriKey = state.hijri && state.hijri.year && state.hijri.month && state.hijri.day
    ? `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`
    : "";
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const solarPhase = (dayCtx && dayCtx.solarPhase) || ((isAfterSunset || isPreFajr) ? "night" : "day");
  const hasBuckets = state.hijriDayBuckets ? 1 : 0;
  const hasSchedule = state.calendarSchedule ? 1 : 0;
  const hasDayRuleMatcher = dayRuleMatcherFn ? 1 : 0;
  return `${baseKey}|${hijriTag}|${hijriKey}|${hijriOffset}|${solarPhase}|${isPreFajr ? 1 : 0}|${inSunsetToMaghribTwilight ? 1 : 0}|${inIftarGrace ? 1 : 0}|${inMidnightCatchup ? 1 : 0}|${hasBuckets}|${hasSchedule}|${hasDayRuleMatcher}|${state.data.length}`;
}

function isDailyBaseCacheValid(dailyBaseKey) {
  const base = worshipCache.dailyBase;
  return Boolean(
    base &&
    worshipCache.dailyBaseKey === dailyBaseKey &&
    base.dataRef === state.data &&
    base.bucketsRef === state.hijriDayBuckets &&
    base.scheduleRef === state.calendarSchedule &&
    base.dailyItemsRef === state.dailyItems &&
    base.dataByIdRef === state.dataById
  );
}

function hasSunsetToMaghribWindow(it) {
  const ew = it && it.execution_window;
  if (!ew) return false;
  if (ew.start_anchor === "sunset" && ew.end_anchor === "maghrib") return true;
  return Array.isArray(ew.windows) && ew.windows.some(w => w && w.start_anchor === "sunset" && w.end_anchor === "maghrib");
}

function resolveMafatihScheduleRouting(it, classified, { matchedAsEve, isWeeklyMatch, isOccasionMatch }) {
  const ew = it.execution_window;
  const explicitMode = (it.schedule_mode === "timed" || it.schedule_mode === "anytime") ? it.schedule_mode : null;
  let effectiveMode = explicitMode || classified.mode;
  let effectiveAnchor = explicitMode ? (it.schedule_anchor || classified.anchor || null) : classified.anchor;
  let needsSubAnchorResolve = false;
  const baseEffectiveAnchor = effectiveAnchor;

  const hasDailyEwTimed = Boolean(
    explicitMode !== "anytime" && !isOccasionMatch && !isWeeklyMatch && ew && (
      (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) ||
      (Array.isArray(ew.windows) && ew.windows.length > 0) ||
      (ew.start_anchor && EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor] && !isGenericAllDaySpan(ew.start_anchor, ew.end_anchor))
    )
  );
  if (hasDailyEwTimed) {
    effectiveMode = "timed";
    effectiveAnchor = effectiveAnchor
      || (ew.start_anchor && EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor])
      || (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0 && EW_ANCHOR_TO_STATION_ANCHOR[ew.prayer_triggers[0]])
      || "dhuhr";
  } else if (isOccasionMatch) {
    const hasPrayerTriggers = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0);
    const daySubWindows = (ew && Array.isArray(ew.windows) && ew.windows.length > 0)
      ? ew.windows.filter(w => w && w.start_anchor && w.end_anchor && (!w.phase || w.phase === "day"))
      : [];
    const hasSpecificDaySubWindow = daySubWindows.some(w => !isGenericAllDaySpan(w.start_anchor, w.end_anchor));
    if (matchedAsEve) {
      effectiveMode = "timed";
      effectiveAnchor = (ew && ew.start_anchor === "last_third") ? "sahar" : "eve_deeds";
    } else if (hasPrayerTriggers) {
      effectiveMode = "timed";
      effectiveAnchor = effectiveAnchor || (ew && ew.start_anchor && EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor]) || "dhuhr";
    } else if (hasSpecificDaySubWindow) {
      effectiveMode = "timed";
      needsSubAnchorResolve = true;
    } else if (!explicitMode && ew && ew.start_anchor && EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor]) {
      if (!(isGenericAllDaySpan(ew.start_anchor, ew.end_anchor) && it.type !== "صلوات ركعتية")) {
        effectiveMode = "timed";
        effectiveAnchor = EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor];
      }
    }
  } else if (
    matchedAsEve &&
    ew &&
    (
      (explicitMode !== "anytime" && ew.start_anchor && ew.end_anchor) ||
      (Array.isArray(ew.windows) && ew.windows.some(w => w && w.phase === "night" && w.start_anchor && w.end_anchor))
    )
  ) {
    effectiveMode = "timed";
    effectiveAnchor = ew.start_anchor === "last_third" ? "sahar" : "eve_deeds";
  }

  const blockedSahar = !needsSubAnchorResolve && (classified.isTalisman || classified.isAntiSihr) && effectiveAnchor === "sahar";
  const useEwWindow = Boolean(
    ew && (explicitMode === "timed" || hasDailyEwTimed || matchedAsEve || (isOccasionMatch && ew.start_anchor))
  );
  return { effectiveMode, effectiveAnchor, baseEffectiveAnchor, needsSubAnchorResolve, blockedSahar, useEwWindow };
}

function createBoundaryCollector(nowMs, initFrom = -Infinity, initNext = Infinity, parent = null) {
  let validFromMs = initFrom;
  let nextTransitionMs = initNext;
  const recordMs = ms => {
    if (ms <= nowMs) {
      if (ms > validFromMs) validFromMs = ms;
    } else if (ms < nextTransitionMs) {
      nextTransitionMs = ms;
    }
    if (parent) parent.recordMs(ms);
  };
  const collect = (val, deltaMs = 0) => {
    if (val == null || !Number.isFinite(nowMs)) return;
    const rawMs = val instanceof Date ? val.getTime() : (typeof val === "number" ? val : new Date(val).getTime());
    if (!Number.isFinite(rawMs)) return;
    recordMs(rawMs + deltaMs);
  };
  return {
    recordMs,
    collect,
    collectRange(start, end) {
      collect(start, 0);
      collect(end, 1);
    },
    getValidFrom: () => validFromMs,
    getNextTransition: () => nextTransitionMs
  };
}

function buildDailyBaseSchedule(now, nowMs, dailyBaseKey, cachedBase, scheduleCtx, dayCtx) {
  const { baseTimes } = cachedBase;
  const {
    isAfterSunset,
    isBeforePrevSunset,
    isPreFajr,
    calendarDaySunnah,
    dayPt,
    eveningPt,
    eveningSunnah,
    ongoingNight,
    schedulePt,
    endOfNight
  } = scheduleCtx;

  const activeTz = getActiveTimeZone();
  const cityCivil = TzDate.getCivilDate(now, activeTz);
  let activeOccHijri = state && state.hijri && state.hijri.year ? state.hijri : null;
  if (!activeOccHijri) {
    activeOccHijri = dayCtx.hijriDate || null;
  }
  if (activeOccHijri && isAfterSunset) {
    const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
    const rolledHijri = addHijriDays(computeAutoHijriDate(now, 1, activeTz), offset);
    const alreadyRolledOver = Boolean(
      rolledHijri &&
      activeOccHijri.year === rolledHijri.year &&
      activeOccHijri.month === rolledHijri.month &&
      activeOccHijri.day === rolledHijri.day
    );
    if (!alreadyRolledOver) {
      activeOccHijri = addHijriDays(activeOccHijri, 1);
    }
  }
  let nightHijri = activeOccHijri;
  if (!isAfterSunset && !isPreFajr) {
    if (activeOccHijri) {
      nightHijri = addHijriDays(activeOccHijri, 1);
    } else {
      const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
      nightHijri = addHijriDays(computeAutoHijriDate(now, 1, activeTz), offset);
    }
  }
  const isRamadan = Boolean(nightHijri && nightHijri.month === 9);
  const islamicDow = dayCtx.islamicDow;
  const solarPhase = dayCtx.solarPhase;
  const isNocturnal = solarPhase === "night";
  const daySpanMs = Math.max(3600000, schedulePt.sunset - schedulePt.sunrise);
  const hourStepMs = daySpanMs / 12;

  const timedSpecs = [];
  const mafatihUntimed = [];
  const seenMafatihIds = new Set();

  // Routes daily, weekly, and matched annual/monthly practices (via O(1) hijri_day_buckets.json
  // when loaded, or runtime occasion adapter fallback when in inline mode).
  const collectMafatihSpec = (it, matchedAsEve, isWeeklyMatch, isOccasionMatch = false) => {
    if (it.schedule_mode === "excluded") return;
    const classified = classifyWorshipItem(it);
    if (classified.mode === "excluded") return;

    const routing = resolveMafatihScheduleRouting(it, classified, { matchedAsEve, isWeeklyMatch, isOccasionMatch });
    if (routing.effectiveMode !== "timed" || routing.blockedSahar) {
      mafatihUntimed.push(buildUntimedDeedEntry(it, isWeeklyMatch, isOccasionMatch));
      return;
    }

    const deps = analyzeTimedSpecToggleDeps(it, routing.effectiveAnchor);
    timedSpecs.push({
      it,
      matchedAsEve,
      isWeeklyMatch,
      isOccasionMatch,
      classified,
      effectiveMode: routing.effectiveMode,
      effectiveAnchor: routing.effectiveAnchor,
      baseEffectiveAnchor: routing.baseEffectiveAnchor,
      needsSubAnchorResolve: routing.needsSubAnchorResolve,
      useEwWindow: routing.useEwWindow,
      heroEligible: !classified.isTalisman && !classified.isAntiSihr && it.hero_eligible === true && classified.heroEligible !== false,
      ...deps,
      cachedWindow: null,
      cachedStartMs: NaN,
      cachedEndMs: NaN,
      cachedEffectiveAnchor: null,
      cachedEntry: null
    });
  };

  const activeMLen = activeOccHijri ? monthLen(activeOccHijri.year, activeOccHijri.month) : 30;
  const useBuckets = Boolean(state.hijriDayBuckets);
  const phaseCtx = resolveDailyBasePhaseContext(cachedBase, nowMs, scheduleCtx);
  const inSunsetToMaghribTwilight = Boolean(activeOccHijri && phaseCtx.inSunsetToMaghribTwilight);

  const addMafatihIfNew = (raw, matchedAsEve, isWeekly, isOccasion, guard) => {
    const it = resolveCanonicalItem(raw) || raw;
    if (!isPublishablePractice(it) || seenMafatihIds.has(it.id) || (guard && !guard(it))) return;
    seenMafatihIds.add(it.id);
    collectMafatihSpec(it, matchedAsEve, isWeekly, isOccasion);
  };

  const collectTwilightPrevDay = resolvePrevList => {
    if (!inSunsetToMaghribTwilight) return;
    const prevOccHijri = addHijriDays(activeOccHijri, -1);
    if (!prevOccHijri) return;
    const prevDow = (islamicDow + 6) % 7;
    const prevCivil = isPreFajr ? TzDate.shiftCivilDate(cityCivil, -1) : cityCivil;
    const rawList = resolvePrevList(prevOccHijri, prevDow, monthLen(prevOccHijri.year, prevOccHijri.month), prevCivil);
    for (let i = 0; i < rawList.length; i++) {
      addMafatihIfNew(rawList[i], false, false, true, hasSunsetToMaghribWindow);
    }
  };

  if (useBuckets) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const { eveIds, dayIds, occasionEveIds, occasionDayIds } = WorshipSchedule.lookupDayBucketIds(
      state.hijriDayBuckets,
      activeOccHijri ? activeOccHijri.month : null,
      activeOccHijri ? activeOccHijri.day : null,
      activeMLen, islamicDow, cityCivil.month, cityCivil.day,
      { mode: "prayer_times", eveDow: islamicDow }
    );
    const activeIds = isNocturnal ? eveIds : dayIds;
    const occasionActiveSet = new Set(isNocturnal ? (occasionEveIds || []) : (occasionDayIds || []));
    for (let i = 0; i < activeIds.length; i++) {
      const id = activeIds[i];
      const rawIt = byId.get(id);
      const it = resolveCanonicalItem(rawIt) || rawIt;
      addMafatihIfNew(it, isNocturnal, isWeeklyPracticeItem(it, state.calendarSchedule), occasionActiveSet.has(id) || (it && occasionActiveSet.has(it.id)));
    }
    collectTwilightPrevDay((prevOccHijri, prevDow, prevMLen, prevCivil) =>
      WorshipSchedule.lookupDayBucketIds(
        state.hijriDayBuckets, prevOccHijri.month, prevOccHijri.day, prevMLen, prevDow,
        prevCivil.month, prevCivil.day, { mode: "prayer_times", eveDow: prevDow }
      ).dayIds.map(id => byId.get(id))
    );
    const dailySource = (Array.isArray(state.dailyItems) && state.dailyItems.length > 0 && state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dailyItems
      : state.data.filter(item => {
        const itemEw = item && item.execution_window;
        return itemEw ? itemEw.recurrence === "daily" : (item && item.temporal === "يومي / أوقات اليوم");
      });
    for (let i = 0; i < dailySource.length; i++) addMafatihIfNew(dailySource[i], false, false, false);
  } else {
    // Runtime occasion adapter fallback: surface annual and monthly Hijri occasions before daily deeds
    if (activeOccHijri) {
      if (!dayRuleMatcherFn) {
        if (state.dataLoaded && !state.dataPromise) {
          ensureDayRuleMatcherLoaded();
        }
      } else {
        const schedMap = state.calendarSchedule !== undefined ? state.calendarSchedule : null;
        const matched = dayRuleMatcherFn(
          state.data, activeOccHijri.year, activeOccHijri.month, activeOccHijri.day,
          activeMLen, islamicDow, cityCivil.month, cityCivil.day, schedMap,
          { mode: "prayer_times", eveDow: islamicDow }
        );
        const occasionActiveIds = isNocturnal ? matched.occasionNightIds : matched.occasionDayIds;
        const rawActive = isNocturnal ? matched.nightItems : matched.dayItems;
        for (let i = 0; i < rawActive.length; i++) {
          const it = resolveCanonicalItem(rawActive[i]) || rawActive[i];
          if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) continue;
          const isOcc = Boolean(occasionActiveIds && occasionActiveIds.has(it.id));
          if (!isOcc) {
            const ew = it.execution_window;
            if (ew ? (ew.recurrence === "daily" || ew.recurrence === "weekly") : (it.temporal === "يومي / أوقات اليوم" || it.temporal === "أسبوعي / أيام الأسبوع")) continue;
          }
          const isWeeklyItem = isWeeklyPracticeItem(it, schedMap);
          addMafatihIfNew(it, isNocturnal, isWeeklyItem, occasionActiveIds ? isOcc : !isWeeklyItem);
        }
        collectTwilightPrevDay((prevOccHijri, prevDow, prevMLen, prevCivil) =>
          dayRuleMatcherFn(
            state.data, prevOccHijri.year, prevOccHijri.month, prevOccHijri.day, prevMLen, prevDow,
            prevCivil.month, prevCivil.day, schedMap, { mode: "prayer_times", eveDow: prevDow }
          ).dayItems
        );
      }
    }

    const fallbackDaily = [];
    const islamicDayName = normArSafe(DOW_NAMES[islamicDow]);
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) continue;
      const ew = it.execution_window;

      let matchedAsEve = false;
      let isWeeklyMatch = false;
      let isDailyMatch = false;
      if (ew) {
        if (ew.recurrence === "daily") {
          isDailyMatch = true;
        } else if (ew.recurrence === "weekly" && Array.isArray(ew.weekdays)) {
          const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
          if (ew.weekdays.includes(islamicDow)) {
            if (isNocturnal && (ewPhase === "night" || ewPhase === "both")) {
              matchedAsEve = true;
              isWeeklyMatch = true;
            } else if (!isNocturnal && (ewPhase === "day" || ewPhase === "both")) {
              isWeeklyMatch = true;
            }
          }
        }
      } else if (it.temporal === "يومي / أوقات اليوم") {
        isDailyMatch = true;
      } else if (it.temporal === "أسبوعي / أيام الأسبوع") {
        const titleNorm = getItemNormField(it, "_normTitle", "title");
        const mainNorm = getItemNormField(it, "_normMain", "main");
        const titleMainNorm = `${titleNorm} ${mainNorm}`;
        const isEveOnlyTitle = titleMainNorm.includes(`ليله ${islamicDayName}`) && !titleMainNorm.includes(`يوم ${islamicDayName}`);
        if (isNocturnal) {
          if (titleMainNorm.includes("ليله") && titleMainNorm.includes(islamicDayName)) {
            matchedAsEve = true;
            isWeeklyMatch = true;
          }
        } else if (titleMainNorm.includes(islamicDayName) && !isEveOnlyTitle) {
          isWeeklyMatch = true;
        }
      }
      if (isWeeklyMatch) {
        seenMafatihIds.add(it.id);
        collectMafatihSpec(it, matchedAsEve, true, false);
      } else if (isDailyMatch) {
        fallbackDaily.push(it);
      }
    }
    for (let i = 0; i < fallbackDaily.length; i++) {
      const it = fallbackDaily[i];
      if (seenMafatihIds.has(it.id)) continue;
      seenMafatihIds.add(it.id);
      collectMafatihSpec(it, false, false, false);
    }
  }

  mafatihUntimed.sort(WorshipSchedule.compareDeedsBySpecificity);

  const hasOngoingMidnight = Boolean(phaseCtx.ongoingMidnightDate);
  // محطتا الإمساك والإفطار (يوم صيام واجب/مستحب) تُضافان بعد ربط الأعمال حتى لا تُستقبل أعمالاً في أدراجها
  let fastingStations = [];
  if (activeOccHijri) {
    if (phaseCtx.inIftarGrace) {
      // بين الغروب والمغرب بدأ اليوم الإسلامي الجديد لكن صيام اليوم المنصرم لم ينتهِ بعد: يبقى إفطاره معروضاً
      const prevHijri = addHijriDays(activeOccHijri, -1);
      if (prevHijri) {
        fastingStations = WorshipSchedule.buildFastingStations(
          phaseCtx.eveningPt,
          prevHijri,
          (dayCtx.islamicDow + 6) % 7,
          monthLen(prevHijri.year, prevHijri.month)
        ).filter(st => st.id === "iftar");
      }
    } else {
      fastingStations = WorshipSchedule.buildFastingStations(
        scheduleCtx.dayPt,
        activeOccHijri,
        dayCtx.islamicDow,
        monthLen(activeOccHijri.year, activeOccHijri.month)
      );
    }
  }

  const activeMidnightSunnah = phaseCtx.inMidnightCatchup
    ? phaseCtx.ongoingNight
    : null;
  const alertSpecials = WorshipSchedule.buildAlertSpecialStations(
    dayPt,
    (isBeforePrevSunset ? eveningSunnah : calendarDaySunnah) || baseTimes.sunnah,
    activeMidnightSunnah,
    Boolean(activeMidnightSunnah)
  );

  const dailyBase = {
    key: dailyBaseKey,
    dataRef: state.data,
    bucketsRef: state.hijriDayBuckets,
    scheduleRef: state.calendarSchedule,
    dailyItemsRef: state.dailyItems,
    dataByIdRef: state.dataById,
    isRamadan,
    islamicDow,
    solarPhase,
    daySpanMs,
    hourStepMs,
    dayCtx,
    dhuhrEnd: schedulePt.sunset,
    maghribEnd: endOfNight,
    hasOngoingMidnight,
    ongoingMidnightDate: phaseCtx.ongoingMidnightDate,
    eveningMaghribDate: phaseCtx.eveningMaghribDate,
    fastingStations,
    alertSpecials,
    anytimeDeeds: mafatihUntimed,
    timedSpecs,
    windowValidFromMs: Infinity,
    windowNextTransitionMs: -Infinity
  };
  worshipCache.dailyBaseKey = dailyBaseKey;
  worshipCache.dailyBase = dailyBase;
  return dailyBase;
}

function buildTimedDeedEntry(spec, effectiveAnchor, resolvedWindow, parentStationId, isStandaloneTimed) {
  return buildDeedEntry(spec.it, spec.isWeeklyMatch, spec.isOccasionMatch, {
    isStandaloneTimed,
    parentStationId,
    scheduleMode: "timed",
    scheduleAnchor: effectiveAnchor,
    heroEligible: spec.heroEligible,
    untimed: false,
    time: resolvedWindow.start,
    endTime: resolvedWindow.end
  });
}

function buildWorshipStations(now = new Date()) {
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) return [];
  if (isWorshipCacheValid(now)) {
    return worshipCache.stations;
  }
  const cacheKey = getWorshipCacheKey(now);
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const cachedBase = getCachedBaseTimes(now);
  const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah } = cachedBase;
  const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    ongoingSunnah,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
  const dayCtxTimes = {
    pt: scheduleCtx.calendarDayPt,
    prevPt: prevBaseTimes ? prevBaseTimes.pt : (scheduleCtx.prevSunset ? { sunset: scheduleCtx.prevSunset } : null),
    nextPt: nextBaseTimes ? nextBaseTimes.pt : { fajr: scheduleCtx.nextFajr }
  };
  const dayCtx = getIslamicDayContext(now, dayCtxTimes);
  const dailyBaseKey = getDailyBaseCacheKey(cachedBase, scheduleCtx, dayCtx, nowMs);
  const dailyBase = isDailyBaseCacheValid(dailyBaseKey)
    ? worshipCache.dailyBase
    : buildDailyBaseSchedule(now, nowMs, dailyBaseKey, cachedBase, scheduleCtx, dayCtx);

  const reuseIndepWindows = (
    Number.isFinite(nowMs) &&
    nowMs >= dailyBase.windowValidFromMs &&
    nowMs < dailyBase.windowNextTransitionMs
  );

  const depBoundaries = createBoundaryCollector(
    nowMs,
    reuseIndepWindows ? dailyBase.windowValidFromMs : -Infinity,
    reuseIndepWindows ? dailyBase.windowNextTransitionMs : Infinity
  );
  const indepBoundaries = createBoundaryCollector(nowMs, -Infinity, Infinity, depBoundaries);

  const base = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt,
    isRamadan: dailyBase.isRamadan
  });
  for (let i = 0; i < base.length; i++) {
    const st = base[i];
    if (st) depBoundaries.collectRange(st.time, st.endTime);
  }

  if (!reuseIndepWindows) {
    if (dailyBase.hasOngoingMidnight) indepBoundaries.collect(dailyBase.ongoingMidnightDate, ALERT_CATCHUP_MS + 1);
    if (dailyBase.eveningMaghribDate) {
      indepBoundaries.collect(dailyBase.eveningMaghribDate, 1);
      indepBoundaries.collect(dailyBase.eveningMaghribDate, IFTAR_GRACE_MS + 1);
    }
    for (const st of dailyBase.fastingStations) indepBoundaries.collectRange(st.time, st.endTime);
  }

  const baseTimingCtx = {
    ...scheduleCtx,
    dhuhrEnd: dailyBase.dhuhrEnd,
    maghribEnd: dailyBase.maghribEnd,
    nightStart: dailyBase.dayCtx.nightStart,
    nightEnd: dailyBase.dayCtx.nightEnd,
    solarPhase: dailyBase.solarPhase,
    islamicDow: dailyBase.islamicDow,
    sunsetRolled: dailyBase.dayCtx.sunsetRolled,
    hourStepMs: dailyBase.hourStepMs
  };
  const depTimingCtx = { ...baseTimingCtx, collectBoundary: depBoundaries.collect };
  const indepTimingCtx = { ...baseTimingCtx, collectBoundary: indepBoundaries.collect };

  const coreIdSet = new Set(base.map(s => s.id));
  const groupedMafatih = new Map();
  const standaloneTimedDeeds = [];
  const mafatihTimed = [];
  let extraUntimed = null;

  function attachTimedEntryToDrawers(spec, effectiveAnchor, timedEntry, fanOutCandidates) {
    const attachedStations = new Set();
    const pushToStation = (stationId, entry) => {
      if (!coreIdSet.has(stationId) || attachedStations.has(stationId)) return;
      attachedStations.add(stationId);
      if (!groupedMafatih.has(stationId)) groupedMafatih.set(stationId, []);
      groupedMafatih.get(stationId).push(entry);
    };
    const ew = spec.it && spec.it.execution_window;
    const prayerTriggers = Array.isArray(ew && ew.prayer_triggers) ? ew.prayer_triggers : null;
    if (prayerTriggers && prayerTriggers.length > 1) {
      for (let t = 0; t < prayerTriggers.length; t++) {
        const trig = prayerTriggers[t];
        const targetStationId = trig === "fajr" ? "subh" : trig;
        const entryForStation = targetStationId === timedEntry.parentStationId
          ? timedEntry
          : { ...timedEntry, parentStationId: targetStationId };
        pushToStation(targetStationId, entryForStation);
      }
    }
    if (Array.isArray(fanOutCandidates) && fanOutCandidates.length > 1) {
      for (let c = 0; c < fanOutCandidates.length; c++) {
        const cand = fanOutCandidates[c];
        if (!cand || !cand.start || !cand.end) continue;
        const candAnchor = (cand.startAnchor && EW_ANCHOR_TO_STATION_ANCHOR[cand.startAnchor]) || effectiveAnchor;
        const targetStationId = resolveParentStationId(spec.it, spec.effectiveMode, candAnchor, spec.classified, state.showShuruq, spec.matchedAsEve, {
          resolvedWindow: cand,
          coreStations: base,
          now
        });
        if (targetStationId === "standalone_timed" || targetStationId === "anytime_daily") continue;
        const entryForStation = targetStationId === timedEntry.parentStationId
          ? timedEntry
          : { ...timedEntry, parentStationId: targetStationId, time: cand.start, endTime: cand.end };
        pushToStation(targetStationId, entryForStation);
      }
    }
    pushToStation(timedEntry.parentStationId, timedEntry);
  }

  const specs = dailyBase.timedSpecs;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const it = spec.it;
    const ew = it.execution_window;
    const isDep = spec.windowDependsOnToggles;

    let effectiveAnchor = spec.effectiveAnchor;
    let resolvedWindow;
    let fanOutCandidates = null;
    let winStartMs;
    let winEndMs;

    if (!isDep && reuseIndepWindows && spec.cachedWindow) {
      resolvedWindow = spec.cachedWindow;
      fanOutCandidates = spec.cachedFanOutCandidates || null;
      winStartMs = spec.cachedStartMs;
      winEndMs = spec.cachedEndMs;
      if (spec.needsSubAnchorResolve && spec.cachedEffectiveAnchor) {
        effectiveAnchor = spec.cachedEffectiveAnchor;
      }
    } else {
      const activeTimingCtx = isDep ? depTimingCtx : indepTimingCtx;
      if (spec.needsSubAnchorResolve) {
        const resolvedSub = resolveExecutionWindow(ew, activeTimingCtx, false);
        const subAnchor = resolvedSub && resolvedSub.startAnchor && EW_ANCHOR_TO_STATION_ANCHOR[resolvedSub.startAnchor];
        effectiveAnchor = subAnchor || spec.baseEffectiveAnchor || (ew.start_anchor && EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor]) || "dhuhr";
        if ((spec.classified.isTalisman || spec.classified.isAntiSihr) && effectiveAnchor === "sahar") {
          if (!extraUntimed) extraUntimed = [];
          extraUntimed.push(buildUntimedDeedEntry(it, spec.isWeeklyMatch, spec.isOccasionMatch));
          continue;
        }
      }
      if (spec.useEwWindow) {
        const resolvedEw = resolveExecutionWindowWithCandidates(ew, activeTimingCtx, spec.matchedAsEve);
        resolvedWindow = resolvedEw.window;
        fanOutCandidates = resolvedEw.fanOutCandidates;
      } else {
        resolvedWindow = resolveClassifiedWindow(effectiveAnchor, activeTimingCtx, spec.matchedAsEve);
        if (!resolvedWindow && ew) {
          const resolvedEw = resolveExecutionWindowWithCandidates(ew, activeTimingCtx, spec.matchedAsEve);
          resolvedWindow = resolvedEw.window;
          fanOutCandidates = resolvedEw.fanOutCandidates;
        }
      }
      if (!resolvedWindow) {
        if (!extraUntimed) extraUntimed = [];
        extraUntimed.push(buildUntimedDeedEntry(it, spec.isWeeklyMatch, spec.isOccasionMatch));
        continue;
      }
      winStartMs = resolvedWindow.start instanceof Date ? resolvedWindow.start.getTime() : NaN;
      winEndMs = resolvedWindow.end instanceof Date ? resolvedWindow.end.getTime() : NaN;
      if (isDep) {
        depBoundaries.collectRange(resolvedWindow.start, resolvedWindow.end);
      } else {
        indepBoundaries.collectRange(resolvedWindow.start, resolvedWindow.end);
        spec.cachedWindow = resolvedWindow;
        spec.cachedFanOutCandidates = fanOutCandidates;
        spec.cachedStartMs = winStartMs;
        spec.cachedEndMs = winEndMs;
        spec.cachedEffectiveAnchor = effectiveAnchor;
        spec.cachedEntry = null;
      }
    }

    const isWindowActive = Number.isFinite(nowMs) && Number.isFinite(winStartMs) && Number.isFinite(winEndMs) && nowMs >= winStartMs && nowMs <= winEndMs;
    let timedEntry;
    if (
      !isDep &&
      !spec.parentDependsOnToggles &&
      !isWindowActive &&
      spec.cachedEntry &&
      spec.cachedEntry.parentStationId !== "shuruq" &&
      (spec.cachedEntry.isStandaloneTimed || spec.cachedEntry.parentStationId === "anytime_daily" || coreIdSet.has(spec.cachedEntry.parentStationId))
    ) {
      timedEntry = spec.cachedEntry;
    } else {
      let parentStationId = resolveParentStationId(it, spec.effectiveMode, effectiveAnchor, spec.classified, state.showShuruq, spec.matchedAsEve, {
        resolvedWindow,
        coreStations: base,
        now
      });
      const isStandaloneTimed = parentStationId === "standalone_timed";
      if (!isStandaloneTimed && parentStationId !== "anytime_daily" && !coreIdSet.has(parentStationId)) {
        parentStationId = "anytime_daily";
      }
      timedEntry = buildTimedDeedEntry(spec, effectiveAnchor, resolvedWindow, parentStationId, isStandaloneTimed);
      if (!isDep && !spec.parentDependsOnToggles && !isWindowActive) {
        spec.cachedEntry = timedEntry;
      }
    }

    mafatihTimed.push(timedEntry);
    if (timedEntry.isStandaloneTimed) {
      standaloneTimedDeeds.push(timedEntry);
    } else if (timedEntry.parentStationId !== "anytime_daily") {
      attachTimedEntryToDrawers(spec, effectiveAnchor, timedEntry, fanOutCandidates);
    }
  }

  if (!reuseIndepWindows) {
    dailyBase.windowValidFromMs = indepBoundaries.getValidFrom();
    dailyBase.windowNextTransitionMs = indepBoundaries.getNextTransition();
  }

  for (const [stationId, deeds] of groupedMafatih.entries()) {
    groupedMafatih.set(stationId, WorshipSchedule.sortDrawerDeeds(now, deeds));
  }
  const sortedMafatihTimed = WorshipSchedule.sortDrawerDeeds(now, mafatihTimed);
  const sortedStandaloneTimed = WorshipSchedule.sortDrawerDeeds(now, standaloneTimedDeeds);
  const mafatihUntimed = extraUntimed
    ? [...dailyBase.anytimeDeeds, ...extraUntimed].sort(WorshipSchedule.compareDeedsBySpecificity)
    : dailyBase.anytimeDeeds;

  const fastingStations = dailyBase.fastingStations;
  const coreWithFasting = fastingStations.length ? [...base, ...fastingStations] : base;
  const stations = [...coreWithFasting, ...sortedMafatihTimed, ...mafatihUntimed];
  worshipCache.key = cacheKey;
  worshipCache.validFromMs = depBoundaries.getValidFrom();
  worshipCache.nextTransitionMs = depBoundaries.getNextTransition();
  worshipCache.revision = (worshipCache.revision || 0) + 1;
  worshipCache.stations = stations;
  worshipCache.coreStations = coreWithFasting;
  worshipCache.standaloneTimedDeeds = sortedStandaloneTimed;
  worshipCache.alertSpecials = dailyBase.alertSpecials;
  worshipCache.groupedMafatih = groupedMafatih;
  worshipCache.anytimeDeeds = mafatihUntimed;
  return stations;
}

function getStationTotalSteps(st) {
  if (!st) return 0;
  if (st.rawItem) return getItemAccordionCount(st.rawItem);
  const includeWudu = shouldIncludeWuduForStation(st);
  if (Number.isInteger(st.stepCount) && st.stepCount > 0) {
    return st.stepCount + (includeWudu ? 1 : 0);
  }
  return getAccordionItems(st.steps || [], { includeWudu }).length;
}

Object.assign(coreHooks, {
  getBaseTimes,
  getCachedBaseTimes,
  invalidateWorshipCache,
  isWorshipCacheValid,
  buildWorshipStations,
  getStationTotalSteps
});

export {
  getBaseTimes,
  worshipCache,
  getCachedBaseTimes,
  getWorshipCacheKey,
  isWorshipCacheValid,
  resolveExecutionWindow,
  classifyWorshipItem,
  buildWorshipStations,
  getStationTotalSteps
};

export default WorshipSchedule;
