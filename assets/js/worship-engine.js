// Prayer timing & worship schedule calculation engine (loaded only on times & tracker pages).
import TzDate, { pickValidSunset, isValidDateObj, resolveIslamicDayContext as tzResolveIslamicDayContext, computeImsakStart, computeShuruqStart, CARRIED_EVENING_COMPLETION_STATION_IDS, resolveCombinedPrayerStarts, buildCivilDayScheduleContext, computeNafilahStartTimes, lookupDayBucketIds, resolveBaseAnchorDate, resolvePrayerTriggerStartOffset, isNightPrayerTrigger, matchesWindowHijriDay, resolveTimedDeedPhaseMatch } from "./tz-calc.js";
import { coreHooks, state, isValidCoords, DOW_NAMES, normAr, getOrComputeItemNormField, normalizeTimerFilters, OBLIGATORY_PRAYER_IDS, ALERT_CATCHUP_MS, NAWAFIL_ALERT_STATION_IDS, NAWAFIL_TIMED_DEED_IDS, getFastingDayRuling, getFastingDayInfo, normalizeUiDigits, isDailyScheduledItem } from "./state.js";
import { shouldIncludeWuduForStation } from "./shell-dom.js";
import AstroEngine, {
  computeNightBoundaries,
  getSunsetBoundaries,
  invalidateSunsetBoundaryCache
} from "./astro-engine.js";
import {
  getActiveTimeZone,
  getIslamicDayContext,
  computeAutoHijriDate,
  addHijriDays,
  addHijriDateKeyDays,
  getHijriDateKey,
  getCivilWorshipDayKey,
  monthLen,
  getCalcSettingsKey,
  DEFAULT_CALC_SETTINGS,
  isPublishablePractice,
  resolveCanonicalItem,
  getAccordionItems,
  getItemAccordionCount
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

function resolveStationCompletionDayKey(stationId, { civilDayKey = "", nightDayKey = "", isOngoingEveningBeforeLegalMidnight = false } = {}) {
  if (NOCTURNAL_COMPLETION_STATION_IDS.has(stationId)) {
    return nightDayKey || civilDayKey || "";
  }
  if (isOngoingEveningBeforeLegalMidnight && CARRIED_EVENING_COMPLETION_STATION_IDS.has(stationId)) {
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
    isOngoingEveningBeforeLegalMidnight: ongoingEveningArg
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
      isOngoingEveningBeforeLegalMidnight: isOngoingEvening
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

function resolveClassifiedWindow(anchor, ctx, isMatchedAsEve = false) {
  const { pt, eveningPt, asrStart, ishaStart, endOfNight } = ctx;
  const effEveningPt = eveningPt || pt;
  const windows = resolveStationWindows({ ...ctx, sunsetLeadMins: 12 });
  if (isMatchedAsEve) return windows.rawNightSpan;

  const windowResolvers = {
    fajr: () => clampWindow(addMins(pt.fajr, 14), pt.sunrise),
    morning_deeds: () => windows.morningDeeds,
    sunrise: () => windows.sunrise,
    dhuhr: () => clampWindow(addMins(pt.dhuhr, 10), pt.sunset),
    asr: () => clampWindow(addMins(asrStart, 10), pt.sunset),
    sunset: () => windows.sunset,
    maghrib: () => clampWindow(addMins(effEveningPt.maghrib, 10), endOfNight),
    isha: () => clampWindow(addMins(ishaStart, 12), endOfNight),
    eve_deeds: () => windows.eveDeeds,
    layl: () => windows.layl,
    sahar: () => windows.sahar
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
    if (nowMs < stStartMs || nowMs > stEndMs) continue;

    if (st.category === "prayer") {
      if (!activePrayerId || stStartMs > activePrayerStartMs) {
        activePrayerId = st.id;
        activePrayerStartMs = stStartMs;
      }
    } else if (!isOptional) {
      if (!activeVisibleOtherId || stStartMs > activeVisibleOtherStartMs) {
        activeVisibleOtherId = st.id;
        activeVisibleOtherStartMs = stStartMs;
      }
    } else if (!activeOptionalOtherId || stStartMs > activeOptionalOtherStartMs) {
      activeOptionalOtherId = st.id;
      activeOptionalOtherStartMs = stStartMs;
    }
  }

  return (allowPrayer ? activePrayerId : null) || activeVisibleOtherId || (allowOptional ? activeOptionalOtherId : null) || null;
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
  if (effectiveMode !== "timed" || (it && it.home_section === "bedtime")) return "anytime_daily";
  if ((classified && (classified.isTalisman || classified.isAntiSihr)) && effectiveAnchor === "sahar") {
    return "anytime_daily";
  }
  const titleNorm = getItemNormField(it, "_normTitle", "title");
  // نافلة الصبح تتبع محطة «نافلة الفجر» لا محطة صلاة الصبح
  if (titleNorm.includes("نافله صلاه الصبح") || titleNorm.includes("نافله الصبح")) return "nafila_fajr";
  // دعاء بعد الفراغ من صلاة الزوال يتبع محطة «نافلة الظهر» لا صلاة الظهر المفروضة (مع إبقاء صلاة زوال يوم الجمعة على جدولها الأسبوعي)
  if (titleNorm.includes("صلاه الزوال")) return "nafila_dhuhr";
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
  } else if (
    effectiveAnchor === "eve_deeds" ||
    hasSpan("sunset", "next_fajr")
  ) {
    anchorToMap = "eve_deeds";
  } else if (resolvedWindow && typeof resolvedWindow.startAnchor === "string" && DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.startAnchor]) {
    anchorToMap = DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.startAnchor];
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
      || Boolean(resolvedWindow && resolvedWindow.trigger === "fajr")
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
        if (overlappingId) stationId = overlappingId;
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
  const bySpecThenTime = (a, b) => {
    const specDiff = compareDeedsBySpecificity(a, b);
    if (specDiff !== 0) return specDiff;
    const diff = getValidTimeMs(a.time) - getValidTimeMs(b.time);
    return Number.isFinite(diff) && diff !== 0 ? diff : compareStationTieBreak(a, b);
  };
  activeNow.sort(bySpecThenTime);
  upcoming.sort(bySpecThenTime);
  endedFixed.sort(bySpecThenTime);
  return [...activeNow, ...upcoming, ...endedFixed, ...anytime];
}

function buildAlertSpecialStations(dayPt) {
  const dayAnchorField = dayPt && isValidDateObj(dayPt.dhuhr) ? { dayAnchor: dayPt.dhuhr } : {};
  return {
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
  ...NAWAFIL_ALERT_STATION_IDS,
  "ghufayla",
  ...NAWAFIL_TIMED_DEED_IDS.map(id => `m-${id}`)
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
  const base = {
    kind,
    category: "fasting",
    fastingType: fasting.type,
    fastingReason: reason,
    isCore: true,
    ...dayAnchorField,
    stepCount: 2
  };
  const imsakStart = computeImsakStart(dayPt);
  if (imsakStart) {
    out.push({ id: "imsak", name: "الإمساك", ...base, time: imsakStart, endTime: dayPt.fajr });
  }
  if (isValidDateObj(dayPt.maghrib)) {
    out.push({ id: "iftar", name: "الإفطار", ...base, time: dayPt.maghrib, endTime: addMins(dayPt.maghrib, 20) });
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

const PRECEDING_NAFILA_TO_PRAYER = Object.freeze({
  nafila_fajr: "fajr",
  nafila_dhuhr: "dhuhr",
  nafila_asr: "asr"
});

const deedPrayerPhaseCache = new WeakMap();

function getDeedPrayerPhase(deed, stationId = "") {
  if (!deed || typeof deed !== "object") return "general";
  const raw = deed.rawItem && typeof deed.rawItem === "object" ? deed.rawItem : deed;
  let basePhase;
  if (deedPrayerPhaseCache.has(raw)) {
    basePhase = deedPrayerPhaseCache.get(raw);
  } else {
    const ew = raw.execution_window;
    const pos = ew && ew.trigger_position;
    if (pos === "before" || pos === "during" || pos === "after") {
      basePhase = pos;
    } else {
      const title = typeof raw.title === "string" ? raw.title : (typeof deed.name === "string" ? deed.name : "");
      basePhase = (/في (سجدة|سجود|ركوع|قنوت)|أثناء/.test(title) && !title.includes("سجدة الشكر")) ? "during" : "general";
    }
    deedPrayerPhaseCache.set(raw, basePhase);
  }
  const activeStationId = (typeof stationId === "string" && stationId)
    ? stationId
    : (typeof deed.parentStationId === "string" ? deed.parentStationId : "");
  if (basePhase === "before" && activeStationId) {
    const followedPrayer = PRECEDING_NAFILA_TO_PRAYER[activeStationId];
    const triggers = raw.execution_window && raw.execution_window.prayer_triggers;
    if (followedPrayer && Array.isArray(triggers) && triggers.some(p => String(p || "").trim().toLowerCase() === followedPrayer)) {
      return "after";
    }
  }
  return basePhase;
}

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
  isObligatoryStation,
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

function getWorshipCacheKey(now = new Date()) {
  const cachedBase = getCachedBaseTimes(now);
  const { baseTimes, prevBaseTimes, nextBaseTimes, ongoingSunnah, isPreFajr } = cachedBase;
  const periodBucket = getPrayerPeriodBucket(now, baseTimes, ongoingSunnah);
  const dayCtx = getIslamicDayContext(now, {
    pt: baseTimes && baseTimes.pt,
    prevPt: prevBaseTimes && prevBaseTimes.pt,
    nextPt: nextBaseTimes && nextBaseTimes.pt
  });
  const nowMs = getValidTimeMs(now);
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
  const nowMs = getValidTimeMs(now);
  if (!Number.isFinite(nowMs) || !worshipCache.stations) return false;
  if (nowMs < worshipCache.validFromMs || nowMs >= worshipCache.nextTransitionMs) return false;
  return worshipCache.key === getWorshipCacheKey(now);
}

function resolveOngoingSunnahForCtx(ctx) {
  const direct = ctx.ongoingSunnah || resolvePrecomputedOngoingNight(ctx);
  if (direct) return direct;
  if (ctx.prevSunset) return computeNightBoundaries(ctx.prevSunset, ctx.pt.fajr);
  const todayOngoing = resolvePrecomputedOngoingNight(getBaseTimes(ctx.now));
  if (todayOngoing) return todayOngoing;
  const prevPt = getBaseTimes(shiftCalendarDateLocal(ctx.now, -1)).pt;
  return computeNightBoundaries(prevPt.sunset, ctx.pt.fajr);
}

function resolveOngoingNightPt(ctx) {
  if (ctx.prevPt) return ctx.prevPt;
  try {
    return getBaseTimes(shiftCalendarDateLocal(ctx.now, -1))?.pt || null;
  } catch {
    return null;
  }
}

function resolveAnchorTime(anchor, ctx, isEnd = false, isEve = false) {
  const { pt, sunnah, asrStart, ishaStart, endOfNight, nextFajr, now, isAfterSunset } = ctx;
  const isPreFajr = typeof ctx.isPreFajr === "boolean" ? ctx.isPreFajr : (!isAfterSunset && now < pt.fajr);
  const useOngoingNight = Boolean(isPreFajr && isEve);
  const useOngoingEveningPrayer = Boolean(ctx.isOngoingEveningBeforeLegalMidnight && isEve);
  const effEveningPt = ctx.eveningPt || pt;
  const resolveNocturnalAnchor = (key, allowOngoing) => {
    if (!allowOngoing) return null;
    const ongoingPt = resolveOngoingNightPt(ctx);
    if (ongoingPt && isValidDateObj(ongoingPt[key])) return ongoingPt[key];
    if (key === "sunset" && isValidDateObj(ctx.prevSunset)) return ctx.prevSunset;
    if (pt && isValidDateObj(pt[key])) return addMins(pt[key], -1440);
    if (isValidDateObj(ctx.prevSunset)) return ctx.prevSunset;
    return null;
  };
  switch (anchor) {
    case "asr": {
      const astroAsr = (ctx.dayPt && ctx.dayPt.asr) || pt.asr;
      return (astroAsr && !Number.isNaN(astroAsr.getTime())) ? astroAsr : asrStart;
    }
    case "sunset": {
      const ongoingSunset = resolveNocturnalAnchor("sunset", useOngoingNight);
      if (ongoingSunset) return ongoingSunset;
      return (isEve && !isEnd && (ctx.eveSunset || ctx.eveningSunset)) ? (ctx.eveSunset || ctx.eveningSunset) : pt.sunset;
    }
    case "maghrib": {
      const ongoingMaghrib = resolveNocturnalAnchor("maghrib", useOngoingEveningPrayer);
      if (ongoingMaghrib) return ongoingMaghrib;
      return (effEveningPt && isValidDateObj(effEveningPt.maghrib)) ? effEveningPt.maghrib : pt.maghrib;
    }
    case "isha": {
      const ongoingIsha = resolveNocturnalAnchor("isha", useOngoingEveningPrayer);
      if (ongoingIsha) return ongoingIsha;
      const astroIsha = (effEveningPt && effEveningPt.isha) || pt.isha;
      return (astroIsha && !Number.isNaN(astroIsha.getTime())) ? astroIsha : ishaStart;
    }
    case "midnight":
      return isPreFajr
        ? resolveOngoingSunnahForCtx(ctx).middleOfTheNight
        : (endOfNight || (sunnah && sunnah.middleOfTheNight));
    case "last_third":
      return isPreFajr ? resolveOngoingSunnahForCtx(ctx).lastThirdOfTheNight : sunnah.lastThirdOfTheNight;
    case "next_fajr":
      return (isPreFajr && isEnd) ? pt.fajr : nextFajr;
    default:
      return resolveBaseAnchorDate(anchor, pt, sunnah) || pt.fajr;
  }
}

function resolvePrayerTriggerWindow(ew, ctx, isEveWindow = false) {
  const { pt, asrStart, ishaStart, endOfNight, now } = ctx;
  const useOngoingNight = Boolean(ctx.isOngoingEveningBeforeLegalMidnight && (isEveWindow || ew.end_anchor === "next_fajr"));
  const ongoingNightPt = useOngoingNight ? resolveOngoingNightPt(ctx) : null;
  const ongoingNightSunnah = useOngoingNight ? resolveOngoingSunnahForCtx(ctx) : null;
  const effEveningPt = ongoingNightPt || ctx.eveningPt || pt;
  const effEndOfNight = (ongoingNightSunnah && ongoingNightSunnah.middleOfTheNight) || endOfNight;
  let triggers = ew.prayer_triggers;
  if (ctx.dayHijri || ctx.nextNightHijri) {
    const { matchDay, matchNight } = resolveTimedDeedPhaseMatch(ew, ctx);
    triggers = triggers.filter(trigger => (isNightPrayerTrigger(trigger) ? matchNight : matchDay));
    if (!triggers.length) return null;
  }
  const pos = ew.trigger_position || "after";
  const startOff = resolvePrayerTriggerStartOffset(ew);
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;

  const dhuhrEnd = ctx.dhuhrEnd || endBeforeNextPrayer(pt.sunset, pt.dhuhr);
  const effMaghribStart = (effEveningPt && isValidDateObj(effEveningPt.maghrib))
    ? effEveningPt.maghrib
    : (useOngoingNight && isValidDateObj(pt.maghrib) ? addMins(pt.maghrib, -1440) : pt.maghrib);
  const maghribEnd = (!useOngoingNight && ctx.maghribEnd)
    || endBeforeNextPrayer(effEndOfNight, effMaghribStart);
  const hasDhuhrTrigger = triggers.includes("dhuhr");
  const hasMaghribTrigger = triggers.includes("maghrib");
  const astroAsr = (ctx.dayPt && ctx.dayPt.asr) || pt.asr;
  const astroIsha = (effEveningPt && isValidDateObj(effEveningPt.isha))
    ? effEveningPt.isha
    : (useOngoingNight && isValidDateObj(pt.isha) ? addMins(pt.isha, -1440) : pt.isha);
  const effectiveAsrStart = (hasDhuhrTrigger && astroAsr && !Number.isNaN(astroAsr.getTime()))
    ? astroAsr
    : asrStart;
  const effectiveIshaStart = ((hasMaghribTrigger || useOngoingNight) && astroIsha && !Number.isNaN(astroIsha.getTime()))
    ? astroIsha
    : ishaStart;
  const prayerWindows = {
    fajr: { start: pt.fajr, end: pt.sunrise, endAnchor: "sunrise" },
    dhuhr: { start: pt.dhuhr, end: dhuhrEnd, endAnchor: "sunset" },
    asr: { start: effectiveAsrStart, end: pt.sunset, endAnchor: "sunset" },
    maghrib: { start: effMaghribStart, end: maghribEnd, endAnchor: "midnight" },
    isha: { start: effectiveIshaStart, end: effEndOfNight, endAnchor: "midnight" }
  };
  const explicitEnd = ew.end_anchor
    ? resolveAnchorTime(ew.end_anchor, ctx, true, useOngoingNight)
    : null;
  const hasValidExplicitEnd = Boolean(explicitEnd && !Number.isNaN(explicitEnd.getTime()));

  const candidates = [];
  for (let i = 0; i < triggers.length; i++) {
    const trigger = triggers[i];
    const base = prayerWindows[trigger];
    if (!base || !base.start || Number.isNaN(base.start.getTime())) continue;
    if (pos === "before") {
      const s = addMins(base.start, startOff);
      if (hasValidExplicitEnd && triggers.length === 1 && explicitEnd > base.start) {
        const e = addMins(explicitEnd, endOff);
        candidates.push({ start: s, end: clampWindowEnd(s, e), trigger, startAnchor: trigger, endAnchor: ew.end_anchor });
      } else {
        const e = addMins(base.start, endOff > 0 ? endOff : 5);
        candidates.push({ start: s, end: e, trigger, startAnchor: trigger, endAnchor: trigger });
      }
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
  return { window: selectBestCandidateWindow(candidates, now, ctx), candidates };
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
  const isEveWindow = isMatchedAsEve || ew.is_eve === true;
  const resolveWindowSpec = (spec, { isEveWindow: specIsEve = false, isCandidate = true } = {}) => {
    const isSaharWindow = spec.start_anchor === "last_third" && spec.end_anchor === "next_fajr";
    const isNightSpan = spec.start_anchor === "sunset" && spec.end_anchor === "next_fajr";
    if (!isSaharWindow && (isNightSpan || (!isCandidate && specIsEve))) {
      const applyOffsets = isCandidate || Boolean(spec.is_eve || spec.phase === "night" || isNightSpan);
      const sOff = applyOffsets ? intOrZero(spec.start_offset_mins) : 0;
      const eOff = applyOffsets ? intOrZero(spec.end_offset_mins) : 0;
      const nb = resolveNightBoundsForCtx(ctx, eveStart, isPreFajr);
      return { start: addMins(nb.start, sOff), end: addMins(nb.end, eOff) };
    }
    const sOff = intOrZero(spec.start_offset_mins);
    const eOff = intOrZero(spec.end_offset_mins);
    if (!isCandidate && !isMatchedAsEve && spec.include_eve === true && spec.start_anchor === "sunset" && spec.end_anchor === "sunset") {
      const dayStart = addMins(pt.sunrise, sOff);
      return { start: dayStart, end: clampWindowEnd(dayStart, addMins(pt.sunset, eOff)) };
    }
    if (spec.start_anchor === "sunset" && spec.end_anchor === "maghrib") {
      return resolveSunsetToMaghribSpec(ctx, sOff, eOff);
    }
    const isEveningPrayerAnchor = spec.start_anchor === "maghrib" || spec.start_anchor === "isha" || spec.end_anchor === "maghrib" || spec.end_anchor === "isha";
    const useOngoingNight = isEveningPrayerAnchor
      ? Boolean(ctx.isOngoingEveningBeforeLegalMidnight && specIsEve)
      : Boolean(specIsEve || (isPreFajr && spec.end_anchor === "next_fajr"));
    const s = addMins(resolveAnchorTime(spec.start_anchor, ctx, false, useOngoingNight), sOff);
    const e = addMins(resolveAnchorTime(spec.end_anchor, ctx, true, useOngoingNight), eOff);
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
    const resolved = resolvePrayerTriggerWindow(ew, ctx, isEveWindow);
    if (resolved && resolved.window) {
      return {
        window: resolved.window,
        fanOutCandidates: resolved.candidates.length > 1 ? resolved.candidates : null
      };
    }
    if (ctx.dayHijri || ctx.nextNightHijri) {
      return { window: null, fanOutCandidates: null };
    }
  }
  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    const hasDow = Number.isInteger(ctx.islamicDow);
    const civilDow = hasDow ? (ctx.isAfterSunset ? ((ctx.islamicDow + 6) % 7) : ctx.islamicDow) : null;
    const isNocturnalSubWindow = w => Boolean(
      w.is_eve === true ||
      w.phase === "night" ||
      w.start_anchor === "maghrib" ||
      w.start_anchor === "isha" ||
      w.start_anchor === "midnight" ||
      w.start_anchor === "last_third" ||
      w.end_anchor === "next_fajr"
    );
    const dowFiltered = hasDow
      ? ew.windows.filter(w => {
        if (!w || !Array.isArray(w.weekdays) || w.weekdays.length === 0) return true;
        return w.weekdays.includes(isNocturnalSubWindow(w) ? ctx.islamicDow : civilDow);
      })
      : ew.windows;
    const dowBase = dowFiltered.length > 0 ? dowFiltered : ew.windows;
    const baseWindows = (ctx.dayHijri || ctx.nextNightHijri)
      ? dowBase.filter(w => w && matchesWindowHijriDay(w, isNocturnalSubWindow(w) ? ctx.nextNightHijri : ctx.dayHijri))
      : dowBase;
    const hasPhaseTagged = baseWindows.some(w => w && (w.phase === "night" || w.phase === "day"));
    const targetPhase = isMatchedAsEve ? "night" : (ew.recurrence === "daily" ? solarPhase : "day");
    const pool = hasPhaseTagged
      ? baseWindows.filter(w => w && w.phase === targetPhase)
      : baseWindows;
    const effectivePool = pool.length > 0 ? pool : baseWindows;
    const candidates = [];
    for (let i = 0; i < effectivePool.length; i++) {
      const w = effectivePool[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      const specWin = resolveWindowSpec(w, { isEveWindow: isEveWindow || w.is_eve === true, isCandidate: true });
      if (!specWin || !specWin.start || Number.isNaN(specWin.start.getTime())) continue;
      const cand = {
        ...specWin,
        startAnchor: w.start_anchor,
        endAnchor: w.end_anchor
      };
      if (typeof w.prayer_trigger === "string" && w.prayer_trigger) {
        cand.trigger = w.prayer_trigger;
      }
      candidates.push(cand);
    }
    if (candidates.length > 0) {
      return {
        window: selectBestCandidateWindow(candidates, now, ctx),
        fanOutCandidates: !hasPhaseTagged && candidates.length > 1 ? candidates : null
      };
    }
  }
  return { window: resolveWindowSpec(ew, { isEveWindow, isCandidate: false }), fanOutCandidates: null };
}

function resolveExecutionWindow(ew, ctx, isMatchedAsEve = false) {
  return resolveExecutionWindowWithCandidates(ew, ctx, isMatchedAsEve).window;
}

const WORSHIP_SLOT_RULES = [
  { slot: "sunset", words: ["مسا", "غروب"], phrases: ["اصفرار الشمس"] },
  { slot: "sahar", words: ["سحر", "اسحار"], requiresSahar: true },
  { slot: "layl", words: ["وتر", "تهجد", "ليل"], phrases: ["صلاه الليل", "جوف الليل", "منتصف الليل", "نصف الليل", "اخر الليل"] },
  { slot: "fajr", words: ["عهد", "صباح", "فجر", "صبح"], phrases: ["بين الطلوعين", "قبل طلوع الشمس"] },
  { slot: "asr", words: ["عصر"] },
  { slot: "dhuhr", words: ["ظهر", "زوال"] },
  { slot: "maghrib", words: ["مغرب", "غفيله"] },
  { slot: "isha", words: ["عشا", "وتيره"] },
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

  const rawType = isObj ? it.type : null;
  let isTalisman = false;
  if (typeof rawType === "string") {
    if (rawType === "أحراز وعوذات" || rawType === "احراز وعوذات") {
      isTalisman = true;
    } else if (rawType.includes("ح") && rawType.includes("ذ")) {
      isTalisman = getItemNormField(it, "_normType", "type") === "احراز وعوذات";
    }
  } else if (rawType != null) {
    isTalisman = getItemNormField(it, "_normType", "type") === "احراز وعوذات";
  }

  const rawTitle = isObj ? it.title : null;
  let titleNorm = null;
  const getTitleNorm = () => {
    if (titleNorm === null) titleNorm = getItemNormField(it, "_normTitle", "title");
    return titleNorm;
  };
  let isAntiSihr = false;
  if (typeof rawTitle === "string") {
    if (rawTitle.includes("ط") && rawTitle.includes("س") && rawTitle.includes("ح")) {
      const tNorm = getTitleNorm();
      isAntiSihr = tNorm.includes("بطلان السحر") || tNorm.includes("ابطال السحر") || tNorm.includes("لابطال السحر");
    }
  } else if (rawTitle != null) {
    const tNorm = getTitleNorm();
    isAntiSihr = tNorm.includes("بطلان السحر") || tNorm.includes("ابطال السحر") || tNorm.includes("لابطال السحر");
  }

  const makeResult = (mode, anchor = null, heroEligible = false) => ({ mode, anchor, heroEligible, isTalisman, isAntiSihr });

  let result;
  if (isAntiSihr || (isObj && it.schedule_mode === "excluded")) {
    result = makeResult("excluded");
  } else if (isObj && it.schedule_mode === "anytime") {
    result = makeResult("anytime");
  } else {
    const allowSahar = !isTalisman;
    const explicitAnchor = (isObj && it.schedule_mode === "timed" && typeof it.schedule_anchor === "string" && it.schedule_anchor.trim())
      ? it.schedule_anchor.trim()
      : null;
    const structuredAnchor = (explicitAnchor && (allowSahar || explicitAnchor !== "sahar"))
      ? explicitAnchor
      : deriveAnchorFromExecutionWindow(isObj ? it.execution_window : null, allowSahar);
    // Evaluate structured schedule metadata before Arabic title/chapter regex rules
    const anchor = structuredAnchor
      || matchWorshipSlot(getTitleNorm(), allowSahar)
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
  const twilightEveningPt = isPreFajr
    ? ((prevBaseTimes && prevBaseTimes.pt) || null)
    : ((scheduleCtx && scheduleCtx.eveningPt)
      || ((isBeforePrevSunset && prevBaseTimes && prevBaseTimes.pt)
        ? prevBaseTimes.pt
        : ((baseTimes && baseTimes.pt) || null)));
  const eveningPt = twilightEveningPt || ((scheduleCtx && scheduleCtx.eveningPt) || (baseTimes && baseTimes.pt) || null);
  const ongoingNight = resolvePrecomputedOngoingNight(scheduleCtx)
    || (isPreFajr
      ? (ongoingSunnah
        || resolvePrecomputedOngoingNight(baseTimes, true)
        || (prevBaseTimes && prevBaseTimes.sunnah)
        || (baseTimes && baseTimes.sunnah)
        || null)
      : null);
  const isNocturnalPhase = isAfterSunset || isPreFajr;
  const eveningMaghribDate = (isNocturnalPhase && twilightEveningPt && TzDate.isValidDateObj(twilightEveningPt.maghrib))
    ? twilightEveningPt.maghrib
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
  const isOngoingEveningBeforeLegalMidnight = typeof scheduleCtx?.isOngoingEveningBeforeLegalMidnight === "boolean"
    ? scheduleCtx.isOngoingEveningBeforeLegalMidnight
    : Boolean(
      isPreFajr &&
      Number.isFinite(nowMs) &&
      Number.isFinite(ongoingMidMs) &&
      nowMs < ongoingMidMs &&
      prevBaseTimes && prevBaseTimes.pt
    );
  return {
    eveningPt,
    ongoingNight,
    eveningMaghribDate,
    ongoingMidnightDate,
    inSunsetToMaghribTwilight,
    inIftarGrace,
    inMidnightCatchup,
    isOngoingEveningBeforeLegalMidnight
  };
}

function getDailyBaseCacheKey(cachedBase, scheduleCtx, dayCtx, nowMs) {
  const { baseKey, isAfterSunset, isPreFajr } = cachedBase;
  const {
    inSunsetToMaghribTwilight,
    inIftarGrace,
    inMidnightCatchup,
    isOngoingEveningBeforeLegalMidnight
  } = resolveDailyBasePhaseContext(cachedBase, nowMs, scheduleCtx);
  const hijriTag = (dayCtx && dayCtx.hijriKey) || "";
  const hijriKey = state.hijri && state.hijri.year && state.hijri.month && state.hijri.day
    ? `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`
    : "";
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const solarPhase = (dayCtx && dayCtx.solarPhase) || ((isAfterSunset || isPreFajr) ? "night" : "day");
  const hasBuckets = state.hijriDayBuckets ? 1 : 0;
  const hasSchedule = state.calendarSchedule ? 1 : 0;
  const isOngoingEvening = isOngoingEveningBeforeLegalMidnight ? 1 : 0;
  return `${baseKey}|${hijriTag}|${hijriKey}|${hijriOffset}|${solarPhase}|${isPreFajr ? 1 : 0}|${isOngoingEvening}|${inSunsetToMaghribTwilight ? 1 : 0}|${inIftarGrace ? 1 : 0}|${inMidnightCatchup ? 1 : 0}|${hasBuckets}|${hasSchedule}|${state.data.length}`;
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
      if (!(isGenericAllDaySpan(ew.start_anchor, ew.end_anchor) && it.type !== "صلوات ركعتية" && it.type !== "صلاة")) {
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
    const rawMs = getValidTimeMs(val);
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

function buildDailyBaseSchedule(now, nowMs, dailyBaseKey, cachedBase, scheduleCtx, dayCtx, deferAnytimeSort = false) {
  const {
    isAfterSunset,
    isPreFajr,
    isOngoingEveningBeforeLegalMidnight,
    dayPt,
    schedulePt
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
  const resolveNextHijri = () => {
    if (activeOccHijri) return addHijriDays(activeOccHijri, 1);
    const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
    return addHijriDays(computeAutoHijriDate(now, 1, activeTz), offset);
  };
  const ongoingNightHijri = (isAfterSunset || isPreFajr) ? activeOccHijri : resolveNextHijri();
  const useActiveEveningHijri = Boolean(isAfterSunset || isOngoingEveningBeforeLegalMidnight);
  const eveningHijri = useActiveEveningHijri ? activeOccHijri : resolveNextHijri();
  const isRamadan = Boolean(ongoingNightHijri && ongoingNightHijri.month === 9);
  const islamicDow = dayCtx.islamicDow;
  const dayHijri = activeOccHijri ? (isAfterSunset ? addHijriDays(activeOccHijri, -1) : activeOccHijri) : null;
  const civilDow = isAfterSunset ? ((islamicDow + 6) % 7) : islamicDow;
  const ongoingNightDow = (isAfterSunset || isPreFajr) ? islamicDow : ((islamicDow + 1) % 7);
  const eveningDow = useActiveEveningHijri ? islamicDow : ((islamicDow + 1) % 7);
  const dayMonthLen = dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30;
  const ongoingNightMonthLen = ongoingNightHijri ? monthLen(ongoingNightHijri.year, ongoingNightHijri.month) : 30;
  const eveningMonthLen = eveningHijri ? monthLen(eveningHijri.year, eveningHijri.month) : 30;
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

  const useBuckets = Boolean(state.hijriDayBuckets);
  const phaseCtx = resolveDailyBasePhaseContext(cachedBase, nowMs, scheduleCtx);
  const inSunsetToMaghribTwilight = Boolean(activeOccHijri && phaseCtx.inSunsetToMaghribTwilight);

  const isDualPhaseTimedWindowItem = it => {
    if (!it || it.schedule_mode === "anytime" || it.schedule_mode === "excluded") return false;
    const ew = it.execution_window;
    if (!ew || !Array.isArray(ew.windows) || ew.windows.length < 2) return false;
    if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) return false;
    let hasNight = false;
    let hasSpecificDay = false;
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor || !w.end_anchor) continue;
      if (w.phase === "night") hasNight = true;
      else if (w.phase === "day" && !isGenericAllDaySpan(w.start_anchor, w.end_anchor)) hasSpecificDay = true;
    }
    return hasNight && hasSpecificDay;
  };
  const hasSeenMafatih = (it, matchedAsEve, anyPhase = false) => {
    if (seenMafatihIds.has(it.id)) return true;
    if (!isDualPhaseTimedWindowItem(it)) return false;
    if (anyPhase) return seenMafatihIds.has(`${it.id}:night`) || seenMafatihIds.has(`${it.id}:day`);
    return seenMafatihIds.has(`${it.id}:${matchedAsEve ? "night" : "day"}`);
  };
  const markSeenMafatih = (it, matchedAsEve) => {
    seenMafatihIds.add(isDualPhaseTimedWindowItem(it) ? `${it.id}:${matchedAsEve ? "night" : "day"}` : it.id);
  };

  const addMafatihIfNew = (raw, matchedAsEve, isWeekly, isOccasion, guard, anyPhase = false) => {
    const it = resolveCanonicalItem(raw) || raw;
    if (!isPublishablePractice(it) || hasSeenMafatih(it, matchedAsEve, anyPhase) || (guard && !guard(it))) return;
    markSeenMafatih(it, matchedAsEve);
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

  const isEndedEveningOnlySpec = it => {
    const ew = it && it.execution_window;
    if (!ew || typeof ew !== "object") return false;
    if (ew.is_eve !== true && ew.phase !== "night") return false;
    if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
      return ew.prayer_triggers.every(p => p === "maghrib" || p === "isha");
    }
    return ew.start_anchor === "maghrib" && (ew.end_anchor === "isha" || ew.end_anchor === "midnight");
  };
  const dropEndedEveningOnlyEve = Boolean(isPreFajr && !isOngoingEveningBeforeLegalMidnight);

  if (useBuckets) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const ingestBucketIds = (ids, occasionIds, matchedAsEve) => {
      if (!Array.isArray(ids) || !ids.length) return;
      const occasionSet = new Set(occasionIds || []);
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const rawIt = byId.get(id);
        const it = resolveCanonicalItem(rawIt) || rawIt;
        if (matchedAsEve && dropEndedEveningOnlyEve && isEndedEveningOnlySpec(it)) continue;
        addMafatihIfNew(it, matchedAsEve, isWeeklyPracticeItem(it, state.calendarSchedule), occasionSet.has(id) || (it && occasionSet.has(it.id)));
      }
    };
    const nightMonth = ongoingNightHijri ? ongoingNightHijri.month : null;
    const nightDay = ongoingNightHijri ? ongoingNightHijri.day : null;
    const dayMonth = dayHijri ? dayHijri.month : null;
    const dayDay = dayHijri ? dayHijri.day : null;
    let nightBucket = null;
    if (isNocturnal) {
      nightBucket = WorshipSchedule.lookupDayBucketIds(
        state.hijriDayBuckets,
        nightMonth, nightDay, ongoingNightMonthLen, ongoingNightDow, cityCivil.month, cityCivil.day,
        { mode: "prayer_times", eveDow: ongoingNightDow }
      );
      ingestBucketIds(nightBucket.eveIds, nightBucket.occasionEveIds, true);
    }
    const sameBucketTuple = Boolean(
      nightBucket &&
      nightMonth === dayMonth &&
      nightDay === dayDay &&
      ongoingNightMonthLen === dayMonthLen &&
      ongoingNightDow === civilDow
    );
    const dayBucket = sameBucketTuple
      ? nightBucket
      : WorshipSchedule.lookupDayBucketIds(
        state.hijriDayBuckets,
        dayMonth, dayDay, dayMonthLen, civilDow, cityCivil.month, cityCivil.day,
        { mode: "prayer_times", eveDow: civilDow }
      );
    ingestBucketIds(dayBucket.dayIds, dayBucket.occasionDayIds, false);
    collectTwilightPrevDay((prevOccHijri, prevDow, prevMLen, prevCivil) =>
      WorshipSchedule.lookupDayBucketIds(
        state.hijriDayBuckets, prevOccHijri.month, prevOccHijri.day, prevMLen, prevDow,
        prevCivil.month, prevCivil.day, { mode: "prayer_times", eveDow: prevDow }
      ).dayIds.map(id => byId.get(id))
    );
    const dailySource = (Array.isArray(state.dailyItems) && state.dailyItems.length > 0 && state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dailyItems
      : state.data.filter(isDailyScheduledItem);
    for (let i = 0; i < dailySource.length; i++) addMafatihIfNew(dailySource[i], false, false, false, null, true);
  } else {
    const fallbackDaily = [];
    const nightDayName = normArSafe(DOW_NAMES[ongoingNightDow]);
    const civilDayName = normArSafe(DOW_NAMES[civilDow]);
    const matchesWeeklyPhase = (it, targetDow, targetDayName, asEve) => {
      const ew = it.execution_window;
      if (ew) {
        if (ew.recurrence !== "weekly" || !Array.isArray(ew.weekdays) || !ew.weekdays.includes(targetDow)) return false;
        const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
        return asEve ? (ewPhase === "night" || ewPhase === "both") : (ewPhase === "day" || ewPhase === "both");
      }
      if (it.temporal !== "أسبوعي / أيام الأسبوع") return false;
      const titleNorm = getItemNormField(it, "_normTitle", "title");
      const mainNorm = getItemNormField(it, "_normMain", "main");
      const titleMainNorm = `${titleNorm} ${mainNorm}`;
      if (asEve) {
        return titleMainNorm.includes("ليله") && titleMainNorm.includes(targetDayName);
      }
      const isEveOnlyTitle = titleMainNorm.includes(`ليله ${targetDayName}`) && !titleMainNorm.includes(`يوم ${targetDayName}`);
      return titleMainNorm.includes(targetDayName) && !isEveOnlyTitle;
    };
    if (isNocturnal) {
      for (let i = 0; i < state.data.length; i++) {
        const it = state.data[i];
        if (!isPublishablePractice(it) || hasSeenMafatih(it, true)) continue;
        if (dropEndedEveningOnlyEve && isEndedEveningOnlySpec(it)) continue;
        if (matchesWeeklyPhase(it, ongoingNightDow, nightDayName, true)) {
          markSeenMafatih(it, true);
          collectMafatihSpec(it, true, true, false);
        }
      }
    }
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (!isPublishablePractice(it) || hasSeenMafatih(it, false)) continue;
      if (matchesWeeklyPhase(it, civilDow, civilDayName, false)) {
        markSeenMafatih(it, false);
        collectMafatihSpec(it, false, true, false);
      } else {
        const ew = it.execution_window;
        if ((ew && ew.recurrence === "daily") || (!ew && it.temporal === "يومي / أوقات اليوم")) {
          fallbackDaily.push(it);
        }
      }
    }
    for (let i = 0; i < fallbackDaily.length; i++) {
      const it = fallbackDaily[i];
      if (hasSeenMafatih(it, false, true)) continue;
      markSeenMafatih(it, false);
      collectMafatihSpec(it, false, false, false);
    }
  }

  if (!deferAnytimeSort) {
    mafatihUntimed.sort(WorshipSchedule.compareDeedsBySpecificity);
  }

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
      const effFastingHijri = dayHijri || activeOccHijri;
      const effFastingMLen = dayHijri ? dayMonthLen : monthLen(effFastingHijri.year, effFastingHijri.month);
      fastingStations = WorshipSchedule.buildFastingStations(
        scheduleCtx.dayPt,
        effFastingHijri,
        civilDow,
        effFastingMLen
      );
    }
  }

  const alertSpecials = WorshipSchedule.buildAlertSpecialStations(dayPt);

  const dailyBase = {
    key: dailyBaseKey,
    dataRef: state.data,
    bucketsRef: state.hijriDayBuckets,
    scheduleRef: state.calendarSchedule,
    dailyItemsRef: state.dailyItems,
    dataByIdRef: state.dataById,
    isRamadan,
    dayHijri,
    nextNightHijri: eveningHijri,
    civilDow,
    nightDow: eveningDow,
    dayMonthLen,
    nightMonthLen: eveningMonthLen,
    nightDayKey: (ongoingNightHijri ? getHijriDateKey(ongoingNightHijri) : "") || dayCtx.islamicDayKey || "",
    islamicDow,
    solarPhase,
    daySpanMs,
    hourStepMs,
    dayCtx,
    hasOngoingMidnight,
    ongoingMidnightDate: phaseCtx.ongoingMidnightDate,
    eveningMaghribDate: phaseCtx.eveningMaghribDate,
    fastingStations,
    alertSpecials,
    anytimeDeeds: mafatihUntimed,
    anytimeDeedsSorted: !deferAnytimeSort,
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

function resolveCivilDayScheduleContext(now = new Date()) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) {
    return buildCivilDayScheduleContext();
  }
  const cachedBase = getCachedBaseTimes(ref);
  const scheduleCtx = resolveCurrentScheduleTimeContext(ref, cachedBase);
  return buildCivilDayScheduleContext({
    dayPt: scheduleCtx.calendarDayPt || null,
    ongoingNight: scheduleCtx.ongoingNight || null,
    now: ref,
    isOngoingEveningBeforeLegalMidnight: Boolean(scheduleCtx.isOngoingEveningBeforeLegalMidnight),
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
}

function buildWorshipStations(now = new Date(), options = null) {
  if (!state.coords || !isValidCoords(state.coords.lat, state.coords.lng)) return [];
  const deferHiddenSorts = Boolean(options && options.deferHiddenSorts);
  if (isWorshipCacheValid(now) && (deferHiddenSorts || (worshipCache.groupedMafatihPresorted !== false && worshipCache.anytimeDeedsSorted !== false))) {
    return worshipCache.stations;
  }
  const cacheKey = getWorshipCacheKey(now);
  const nowMs = getValidTimeMs(now);
  const cachedBase = getCachedBaseTimes(now);
  const { nextBaseTimes, prevBaseTimes } = cachedBase;
  const scheduleCtx = resolveCurrentScheduleTimeContext(now, cachedBase);
  const dayCtxTimes = {
    pt: scheduleCtx.calendarDayPt,
    prevPt: prevBaseTimes ? prevBaseTimes.pt : (scheduleCtx.prevSunset ? { sunset: scheduleCtx.prevSunset } : null),
    nextPt: nextBaseTimes ? nextBaseTimes.pt : { fajr: scheduleCtx.nextFajr }
  };
  const dayCtx = getIslamicDayContext(now, dayCtxTimes);
  const dailyBaseKey = getDailyBaseCacheKey(cachedBase, scheduleCtx, dayCtx, nowMs);
  const dailyBase = isDailyBaseCacheValid(dailyBaseKey)
    ? worshipCache.dailyBase
    : buildDailyBaseSchedule(now, nowMs, dailyBaseKey, cachedBase, scheduleCtx, dayCtx, deferHiddenSorts);
  if (!deferHiddenSorts && !dailyBase.anytimeDeedsSorted) {
    dailyBase.anytimeDeeds.sort(WorshipSchedule.compareDeedsBySpecificity);
    dailyBase.anytimeDeedsSorted = true;
  }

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

  const civilDayKey = getCivilWorshipDayKey(now);
  const nightDayKey = dailyBase.nightDayKey || dayCtx.islamicDayKey || civilDayKey;
  const base = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    civilDayKey,
    nightDayKey,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt,
    isRamadan: dailyBase.isRamadan
  });
  const coreDayKeyById = new Map();
  for (let i = 0; i < base.length; i++) {
    const st = base[i];
    if (st) {
      depBoundaries.collectRange(st.time, st.endTime);
      coreDayKeyById.set(st.id, st.completionDayKey || civilDayKey);
    }
  }

  if (!reuseIndepWindows) {
    const { currentMidnight, nextMidnight } = TzDate.getCivilMidnightBoundaries(now, getActiveTimeZone());
    indepBoundaries.collect(currentMidnight, 0);
    indepBoundaries.collect(nextMidnight, 0);
    if (dailyBase.hasOngoingMidnight) {
      indepBoundaries.collect(dailyBase.ongoingMidnightDate, 0);
      indepBoundaries.collect(dailyBase.ongoingMidnightDate, ALERT_CATCHUP_MS + 1);
    }
    if (dailyBase.eveningMaghribDate) {
      indepBoundaries.collect(dailyBase.eveningMaghribDate, 1);
      indepBoundaries.collect(dailyBase.eveningMaghribDate, IFTAR_GRACE_MS + 1);
    }
    for (const st of dailyBase.fastingStations) indepBoundaries.collectRange(st.time, st.endTime);
  }

  const baseTimingCtx = {
    ...scheduleCtx,
    nightStart: dailyBase.dayCtx.nightStart,
    nightEnd: dailyBase.dayCtx.nightEnd,
    solarPhase: dailyBase.solarPhase,
    islamicDow: dailyBase.islamicDow,
    dayHijri: dailyBase.dayHijri,
    nextNightHijri: dailyBase.nextNightHijri,
    civilDow: dailyBase.civilDow,
    nightDow: dailyBase.nightDow,
    dayMonthLen: dailyBase.dayMonthLen,
    nightMonthLen: dailyBase.nightMonthLen,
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

  const resolveTimedEntryCompletionDayKey = (spec, stationId, effectiveAnchor) => {
    if (spec.matchedAsEve) {
      return resolveStationCompletionDayKey("eve_deeds", {
        civilDayKey,
        nightDayKey,
        isOngoingEveningBeforeLegalMidnight: scheduleCtx.isOngoingEveningBeforeLegalMidnight
      });
    }
    if (stationId === "standalone_timed") {
      return resolveStationCompletionDayKey(effectiveAnchor, {
        civilDayKey,
        nightDayKey,
        isOngoingEveningBeforeLegalMidnight: scheduleCtx.isOngoingEveningBeforeLegalMidnight
      });
    }
    return coreDayKeyById.get(stationId) || civilDayKey;
  };

  function attachTimedEntryToDrawers(spec, effectiveAnchor, timedEntry, fanOutCandidates) {
    const attachedStations = new Set();
    const pushToStation = (stationId, entry) => {
      if (!coreIdSet.has(stationId) || attachedStations.has(stationId)) return;
      attachedStations.add(stationId);
      const stationDayKey = resolveTimedEntryCompletionDayKey(spec, stationId, effectiveAnchor);
      const keyedEntry = entry.completionDayKey === stationDayKey
        ? entry
        : { ...entry, completionDayKey: stationDayKey };
      if (!groupedMafatih.has(stationId)) groupedMafatih.set(stationId, []);
      groupedMafatih.get(stationId).push(keyedEntry);
    };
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
          : {
            ...timedEntry,
            parentStationId: targetStationId,
            scheduleAnchor: candAnchor,
            time: cand.start,
            endTime: cand.end,
            completionDayKey: resolveTimedEntryCompletionDayKey(spec, targetStationId, candAnchor)
          };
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
      winStartMs = getValidTimeMs(resolvedWindow.start);
      winEndMs = getValidTimeMs(resolvedWindow.end);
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
      timedEntry.completionDayKey = resolveTimedEntryCompletionDayKey(spec, parentStationId, effectiveAnchor);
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

  if (!deferHiddenSorts) {
    for (const [stationId, deeds] of groupedMafatih.entries()) {
      groupedMafatih.set(stationId, WorshipSchedule.sortDrawerDeeds(now, deeds));
    }
  }
  const sortedMafatihTimed = deferHiddenSorts ? mafatihTimed : WorshipSchedule.sortDrawerDeeds(now, mafatihTimed);
  const sortedStandaloneTimed = WorshipSchedule.sortDrawerDeeds(now, standaloneTimedDeeds);
  const mafatihUntimed = extraUntimed
    ? (deferHiddenSorts
      ? [...dailyBase.anytimeDeeds, ...extraUntimed]
      : [...dailyBase.anytimeDeeds, ...extraUntimed].sort(WorshipSchedule.compareDeedsBySpecificity))
    : dailyBase.anytimeDeeds;

  const fastingStations = dailyBase.fastingStations.map(st => (
    st.completionDayKey === civilDayKey ? st : { ...st, completionDayKey: civilDayKey }
  ));
  const coreWithFasting = fastingStations.length ? [...base, ...fastingStations] : base;
  const stations = [...coreWithFasting, ...sortedMafatihTimed, ...mafatihUntimed];
  const activeCompletionDayKeys = new Set();
  if (civilDayKey) activeCompletionDayKeys.add(civilDayKey);
  if (nightDayKey) activeCompletionDayKeys.add(nightDayKey);
  for (let i = 0; i < stations.length; i++) {
    const k = stations[i]?.completionDayKey;
    if (k) activeCompletionDayKeys.add(k);
  }
  worshipCache.key = cacheKey;
  worshipCache.validFromMs = depBoundaries.getValidFrom();
  worshipCache.nextTransitionMs = depBoundaries.getNextTransition();
  worshipCache.revision = (worshipCache.revision || 0) + 1;
  worshipCache.stations = stations;
  worshipCache.coreStations = coreWithFasting;
  worshipCache.standaloneTimedDeeds = sortedStandaloneTimed;
  worshipCache.alertSpecials = dailyBase.alertSpecials;
  worshipCache.groupedMafatih = groupedMafatih;
  worshipCache.groupedMafatihPresorted = !deferHiddenSorts;
  worshipCache.anytimeDeeds = mafatihUntimed;
  worshipCache.anytimeDeedsSorted = Boolean(!deferHiddenSorts || (!extraUntimed && dailyBase.anytimeDeedsSorted));
  worshipCache.activeCompletionDayKeys = activeCompletionDayKeys;
  return stations;
}

function isActiveScheduleCompletionDayKey(dateKey) {
  if (!dateKey) return false;
  const active = worshipCache.activeCompletionDayKeys;
  if (active instanceof Set && active.size > 0) {
    return active.has(dateKey);
  }
  return dateKey === getCivilWorshipDayKey() || dateKey === getHijriDateKey(state.hijri);
}

function warmWorshipCatalogIndexes() {
  if (!Array.isArray(state.data) || state.data.length === 0) return false;
  if (!(state.dataById instanceof Map) || state.dataById.size !== state.data.length) {
    state.dataById = new Map(state.data.map(it => [it.id, it]));
  }
  const dailySource = Array.isArray(state.dailyItems) && state.dailyItems.length > 0
    ? state.dailyItems
    : (state.dailyItems = state.data.filter(isDailyScheduledItem));
  for (let i = 0; i < dailySource.length; i++) {
    const it = dailySource[i];
    if (it && it.schedule_mode !== "excluded") classifyWorshipItem(it);
  }
  return true;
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
  isActiveScheduleCompletionDayKey,
  resolveCivilDayScheduleContext,
  buildWorshipStations,
  getStationTotalSteps
});

export {
  getBaseTimes,
  worshipCache,
  getCachedBaseTimes,
  getWorshipCacheKey,
  isWorshipCacheValid,
  isActiveScheduleCompletionDayKey,
  resolveExecutionWindow,
  classifyWorshipItem,
  resolveCurrentScheduleTimeContext,
  resolveCivilDayScheduleContext,
  buildWorshipStations,
  warmWorshipCatalogIndexes,
  getStationTotalSteps
};

export default WorshipSchedule;
