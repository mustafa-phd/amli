// Prayer timing & worship schedule calculation engine (loaded only on times & tracker pages).
import TzDate from "./tz-date.js";
import AstroEngine from "./astro-engine.js";
import { getSunsetBoundaries, invalidateSunsetBoundaryCache, pickValidSunset } from "./sunset-boundary.js";
import PrayerTiming from "./prayer-timing.js";
import WorshipSchedule from "./worship-schedule.js";
import { matchOccasionsForDate } from "./day-buckets.js";
import { coreHooks, state, DOW_NAMES, ALERT_CATCHUP_MS } from "./state.js";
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

function addMins(d, m) { return WorshipSchedule.addMins(d, m); }

function shiftCalendarDateLocal(date, deltaDays, tzOverride) {
  const tz = tzOverride !== undefined ? tzOverride : getActiveTimeZone();
  return PrayerTiming.shiftCalendarDate(date, deltaDays, tz);
}

function buildCalcParameters(coords, settings) {
  const s = normalizeCalcSettings(settings);
  return PrayerTiming.buildCalcParameters(coords, s, AstroEngine);
}

function computeAstronomicalNight(nightStart, nightEnd) {
  return PrayerTiming.computeNightBoundaries(nightStart, nightEnd);
}

function getBaseTimes(now, settingsOverride, tzOverride) {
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
  return PrayerTiming.computePrayerTimes(coords, now, activeSettings, {
    engine: AstroEngine,
    params,
    timeZone
  });
}

const worshipCache = {
  baseKey: null,
  baseTimes: null,
  nextBaseTimes: null,
  prevBaseTimes: null,
  key: null,
  validFromMs: -Infinity,
  nextTransitionMs: Infinity,
  revision: 0,
  stations: null,
  coreStations: null,
  alertSpecials: null,
  groupedMafatih: null,
  anytimeDeeds: null
};

function invalidateWorshipCache() {
  invalidateSunsetBoundaryCache();
  worshipCache.baseKey = null;
  worshipCache.baseTimes = null;
  worshipCache.nextBaseTimes = null;
  worshipCache.prevBaseTimes = null;
  worshipCache.key = null;
  worshipCache.validFromMs = -Infinity;
  worshipCache.nextTransitionMs = Infinity;
  worshipCache.stations = null;
  worshipCache.coreStations = null;
  worshipCache.alertSpecials = null;
  worshipCache.groupedMafatih = null;
  worshipCache.anytimeDeeds = null;
}

function getCachedBaseTimes(now) {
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
  return PrayerTiming.getPrayerPeriodBucket(now, baseTimes, {
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt,
    ongoingSunnah: ongoingSunnah || (baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah)) || null
  });
}

function getWorshipCacheKey(now = new Date()) {
  const { baseKey, baseTimes, prevBaseTimes, nextBaseTimes, ongoingSunnah, isPreFajr } = getCachedBaseTimes(now);
  const periodBucket = getPrayerPeriodBucket(now, baseTimes, ongoingSunnah);
  const dayCtx = getIslamicDayContext(now, {
    pt: baseTimes && baseTimes.pt,
    prevPt: prevBaseTimes && prevBaseTimes.pt,
    nextPt: nextBaseTimes && nextBaseTimes.pt
  });
  const hijriTag = (dayCtx && dayCtx.hijriKey) || "";
  const hijriKey = state && state.hijri && state.hijri.year && state.hijri.month && state.hijri.day
    ? `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`
    : "";
  const hijriOffset = state && Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const hasBuckets = state && state.hijriDayBuckets ? 1 : 0;
  const hasSchedule = state && state.calendarSchedule ? 1 : 0;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const pt = baseTimes && baseTimes.pt;
  const fajrMs = pt && pt.fajr && typeof pt.fajr.getTime === "function" ? pt.fajr.getTime() : NaN;
  const sunriseMs = pt && pt.sunrise && typeof pt.sunrise.getTime === "function" ? pt.sunrise.getTime() : NaN;
  const fajrToSunriseMs = (Number.isFinite(fajrMs) && Number.isFinite(sunriseMs)) ? Math.max(0, sunriseMs - fajrMs) : NaN;
  const baynStartMs = Number.isFinite(fajrToSunriseMs)
    ? (fajrToSunriseMs > 22 * 60000 ? fajrMs + 22 * 60000 : Math.min(sunriseMs, fajrMs + Math.floor(fajrToSunriseMs * 0.4)))
    : NaN;
  const inBaynPhase = Number.isFinite(nowMs) && Number.isFinite(baynStartMs) && nowMs >= baynStartMs ? 1 : 0;
  const midDate = (isPreFajr && ongoingSunnah && ongoingSunnah.middleOfTheNight && !Number.isNaN(ongoingSunnah.middleOfTheNight.getTime()))
    ? ongoingSunnah.middleOfTheNight
    : (baseTimes && baseTimes.sunnah && baseTimes.sunnah.middleOfTheNight && !Number.isNaN(baseTimes.sunnah.middleOfTheNight.getTime())
      ? baseTimes.sunnah.middleOfTheNight
      : null);
  const midMs = midDate ? midDate.getTime() : NaN;
  const inBedtimePhase = Number.isFinite(nowMs) && Number.isFinite(midMs) && nowMs >= midMs - 25 * 60000 ? 1 : 0;
  return `${baseKey}|${hijriTag}|${hijriKey}|${hijriOffset}|${periodBucket}|${inBaynPhase}|${inBedtimePhase}|${state.showShuruq ? 1 : 0}|${state.showAsrFadila ? 1 : 0}|${state.showIshaOpt ? 1 : 0}|${hasBuckets}|${hasSchedule}|${state.data.length}`;
}

function isWorshipCacheValid(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs) || !worshipCache.stations) return false;
  if (nowMs < worshipCache.validFromMs || nowMs >= worshipCache.nextTransitionMs) return false;
  return worshipCache.key === getWorshipCacheKey(now);
}


function resolveAnchorTime(anchor, ctx, isEnd = false, lateNightMode = false, isEve = false) {
  const { pt, sunnah, prevSunnah, asrStart, ishaStart, endOfNight, nextFajr, now, isAfterSunset } = ctx;
  const isPreFajr = typeof ctx.isPreFajr === "boolean" ? ctx.isPreFajr : (!isAfterSunset && now < pt.fajr);
  const resolveOngoingSunnah = () => {
    if (ctx.ongoingSunnah) return ctx.ongoingSunnah;
    if (ctx.ongoingNight) return ctx.ongoingNight;
    if (prevSunnah) return prevSunnah;
    if (ctx.prevSunset) return computeAstronomicalNight(ctx.prevSunset, pt.fajr);
    const todayBase = getBaseTimes(now);
    if (todayBase && (todayBase.ongoingNight || todayBase.prevSunnah)) {
      return todayBase.ongoingNight || todayBase.prevSunnah;
    }
    const prevPt = getBaseTimes(shiftCalendarDateLocal(now, -1)).pt;
    return computeAstronomicalNight(prevPt.sunset, pt.fajr);
  };
  switch (anchor) {
    case "fajr": return pt.fajr;
    case "sunrise": return pt.sunrise;
    case "dhuhr": return pt.dhuhr;
    case "asr": return (isEnd && ((ctx.dayPt && ctx.dayPt.asr) || pt.asr)) || asrStart;
    case "sunset": return (isEve && !isEnd && (ctx.eveSunset || ctx.eveningSunset)) ? (ctx.eveSunset || ctx.eveningSunset) : pt.sunset;
    case "maghrib": return pt.maghrib;
    case "isha": return (isEnd && ((ctx.eveningPt && ctx.eveningPt.isha) || pt.isha)) || ishaStart;
    case "midnight":
      return endOfNight || (isPreFajr ? resolveOngoingSunnah().middleOfTheNight : (sunnah && sunnah.middleOfTheNight));
    case "last_third":
      if (isPreFajr) return resolveOngoingSunnah().lastThirdOfTheNight;
      return sunnah.lastThirdOfTheNight;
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
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : (pos === "before" ? -5 : 10);
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;

  const dhuhrEnd = ctx.dhuhrEnd || pt.sunset;
  const maghribEnd = ctx.maghribEnd || endOfNight;
  const prayerWindows = {
    fajr: { start: pt.fajr, end: pt.sunrise, endAnchor: "sunrise" },
    dhuhr: { start: pt.dhuhr, end: dhuhrEnd, endAnchor: "sunset" },
    asr: { start: asrStart, end: pt.sunset, endAnchor: "sunset" },
    maghrib: { start: pt.maghrib, end: maghribEnd, endAnchor: "midnight" },
    isha: { start: ishaStart, end: endOfNight, endAnchor: "midnight" }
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
      candidates.push({ start: s, end: e >= s ? e : addMins(s, 30), trigger, startAnchor: trigger, endAnchor: effEndAnchor });
    }
  }
  if (!candidates.length) return null;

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

function resolveExecutionWindow(ew, ctx, isMatchedAsEve = false) {
  const { pt, nextFajr, hourStepMs, now } = ctx;
  const eveStart = ctx.eveSunset || ctx.eveningSunset || pt.sunset;
  const isPreFajr = typeof ctx.isPreFajr === "boolean" ? ctx.isPreFajr : (!ctx.isAfterSunset && now < pt.fajr);
  const solarPhase = ctx.solarPhase || ((ctx.isAfterSunset || isPreFajr) ? "night" : "day");
  const resolveNightBounds = () => {
    if (ctx.nightStart && ctx.nightEnd) {
      return { start: ctx.nightStart, end: ctx.nightEnd };
    }
    if (isPreFajr) {
      const prevSunset = ctx.prevSunset || eveStart || (
        getBaseTimes(shiftCalendarDateLocal(now, -1)).pt.sunset
      );
      return { start: prevSunset, end: pt.fajr };
    }
    return { start: eveStart, end: nextFajr };
  };
  const resolveSunsetToMaghribSpec = (sOff, eOff) => {
    const eveSunsetSrc = ctx.eveSunset || ctx.eveningSunset || (ctx.eveningPt && ctx.eveningPt.sunset) || pt.sunset;
    const eveMaghribSrc = (ctx.eveningPt && ctx.eveningPt.maghrib) || pt.maghrib;
    const eveningStart = addMins(eveSunsetSrc, sOff);
    const eveningEnd = addMins(eveMaghribSrc, eOff);
    if (
      eveningStart && eveningEnd &&
      !Number.isNaN(eveningStart.getTime()) && !Number.isNaN(eveningEnd.getTime())
    ) {
      if (typeof ctx.collectBoundary === "function") {
        ctx.collectBoundary(eveningStart, 0);
        ctx.collectBoundary(eveningEnd, 1);
      }
      if (eveningEnd >= eveningStart && now <= eveningEnd) {
        return { start: eveningStart, end: eveningEnd };
      }
    }
    if (
      ctx.dayPt && ctx.dayPt.sunset && ctx.dayPt.maghrib &&
      !Number.isNaN(ctx.dayPt.sunset.getTime()) && !Number.isNaN(ctx.dayPt.maghrib.getTime())
    ) {
      const dayStart = addMins(ctx.dayPt.sunset, sOff);
      const dayEnd = addMins(ctx.dayPt.maghrib, eOff);
      const resolvedDayEnd = dayEnd >= dayStart ? dayEnd : addMins(dayStart, 30);
      if (typeof ctx.collectBoundary === "function") {
        ctx.collectBoundary(dayStart, 0);
        ctx.collectBoundary(resolvedDayEnd, 1);
      }
      return { start: dayStart, end: resolvedDayEnd };
    }
    return { start: eveningStart, end: eveningEnd >= eveningStart ? eveningEnd : addMins(eveningStart, 30) };
  };
  const resolveWindowSpec = (spec) => {
    const sOff = Number.isInteger(spec.start_offset_mins) ? spec.start_offset_mins : 0;
    const eOff = Number.isInteger(spec.end_offset_mins) ? spec.end_offset_mins : 0;
    if (spec.start_anchor === "sunset" && spec.end_anchor === "next_fajr") {
      const nb = resolveNightBounds();
      return { start: addMins(nb.start, sOff), end: addMins(nb.end, eOff) };
    }
    if (spec.start_anchor === "sunset" && spec.end_anchor === "maghrib") {
      return resolveSunsetToMaghribSpec(sOff, eOff);
    }
    const wLateNight = (spec.start_anchor === "midnight" || spec.start_anchor === "last_third" || spec.start_anchor === "maghrib") && spec.end_anchor === "next_fajr";
    let s = addMins(resolveAnchorTime(spec.start_anchor, ctx, false, wLateNight), sOff);
    let e = addMins(resolveAnchorTime(spec.end_anchor, ctx, true, wLateNight), eOff);
    if (spec.start_anchor === "maghrib" && spec.end_anchor === "next_fajr" && isPreFajr) {
      s = addMins(pt.maghrib, sOff);
      e = addMins(pt.fajr, eOff);
    }
    return { start: s, end: e >= s ? e : addMins(s, 30) };
  };

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
    const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const baseStart = new Date(pt.sunrise.getTime() + hrIdx * hourStepMs);
    const baseEnd = new Date(baseStart.getTime() + hourStepMs);
    return { start: addMins(baseStart, startOff), end: addMins(baseEnd, endOff) };
  }
  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const resolved = resolvePrayerTriggerWindow(ew, ctx);
    if (resolved) return resolved;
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
  }
  const isEveWindow = isMatchedAsEve || ew.is_eve === true;
  const isSaharWindow = ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr";
  if (!isSaharWindow && (isEveWindow || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"))) {
    const applyOffsets = Boolean(ew.is_eve || ew.phase === "night" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"));
    const startOff = applyOffsets && Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = applyOffsets && Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const nb = resolveNightBounds();
    return { start: addMins(nb.start, startOff), end: addMins(nb.end, endOff) };
  }
  const startOff = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
  const endOff = Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
  if (!isMatchedAsEve && ew.include_eve === true && ew.start_anchor === "sunset" && ew.end_anchor === "sunset") {
    const dayStart = addMins(pt.sunrise, startOff);
    const dayEnd = addMins(pt.sunset, endOff);
    return { start: dayStart, end: dayEnd >= dayStart ? dayEnd : addMins(dayStart, 30) };
  }
  if ((ew.start_anchor === "sunset" || ew.start_anchor === "maghrib") && ew.end_anchor === "next_fajr" && isPreFajr) {
    const prevStart = addMins(ew.start_anchor === "sunset" ? eveStart : pt.maghrib, startOff);
    const preFajrEnd = addMins(pt.fajr, endOff);
    return { start: prevStart, end: preFajrEnd >= prevStart ? preFajrEnd : addMins(prevStart, 30) };
  }
  if (ew.start_anchor === "sunset" && ew.end_anchor === "maghrib") {
    return resolveSunsetToMaghribSpec(startOff, endOff);
  }
  const lateNightMode = (ew.start_anchor === "midnight" || ew.start_anchor === "last_third") && ew.end_anchor === "next_fajr";
  const start = addMins(resolveAnchorTime(ew.start_anchor, ctx, false, lateNightMode, isEveWindow), startOff);
  const end = addMins(resolveAnchorTime(ew.end_anchor, ctx, true, lateNightMode, isEveWindow), endOff);
  return { start, end: end >= start ? end : addMins(start, 30) };
}

function normArSafe(s) {
  return WorshipSchedule.normArSafe(s);
}

function hasArWord(text, stem) {
  return WorshipSchedule.hasArWord(text, stem);
}

function matchWorshipSlot(normText, allowSahar) {
  if (!normText) return null;
  // Evening / sunset
  if (
    hasArWord(normText, "مساء") ||
    hasArWord(normText, "غروب") ||
    normText.includes("اصفرار الشمس")
  ) {
    return "sunset";
  }
  // Pre-dawn / sahar (only when explicitly permitted)
  if (
    allowSahar &&
    (hasArWord(normText, "سحر") || hasArWord(normText, "اسحار"))
  ) {
    return "sahar";
  }
  // Night / witr / layl
  if (
    hasArWord(normText, "وتر") ||
    normText.includes("صلاه الليل") ||
    normText.includes("جوف الليل") ||
    normText.includes("منتصف الليل") ||
    normText.includes("نصف الليل") ||
    normText.includes("اخر الليل") ||
    hasArWord(normText, "تهجد") ||
    hasArWord(normText, "ليل")
  ) {
    return "layl";
  }
  // Morning / Fajr / Ahd
  if (
    hasArWord(normText, "عهد") ||
    hasArWord(normText, "صباح") ||
    hasArWord(normText, "فجر") ||
    hasArWord(normText, "صبح") ||
    normText.includes("بين الطلوعين") ||
    normText.includes("قبل طلوع الشمس")
  ) {
    return "fajr";
  }
  // Asr / afternoon
  if (hasArWord(normText, "عصر")) {
    return "asr";
  }
  // Dhuhr / noon
  if (hasArWord(normText, "ظهر") || hasArWord(normText, "زوال")) {
    return "dhuhr";
  }
  // Maghrib
  if (hasArWord(normText, "مغرب") || hasArWord(normText, "غفيله")) {
    return "maghrib";
  }
  // Isha / bedtime
  if (
    hasArWord(normText, "عشاء") ||
    hasArWord(normText, "وتيره") ||
    normText.includes("عند النوم") ||
    normText.includes("قبل النوم") ||
    hasArWord(normText, "نوم")
  ) {
    return "isha";
  }
  // Sunrise / Duha
  if (
    hasArWord(normText, "شروق") ||
    hasArWord(normText, "ضحي") ||
    normText.includes("طلوع الشمس")
  ) {
    return "sunrise";
  }
  return null;
}

function classifyWorshipItem(it) {
  const titleNorm = it && typeof it._normTitle === "string" ? it._normTitle : normArSafe(it && it.title);
  const mainNorm = it && typeof it._normMain === "string" ? it._normMain : normArSafe(it && it.main);
  const typeNorm = normArSafe(it && it.type);
  const isTalisman = typeNorm === "احراز وعوذات";
  const isAntiSihr =
    titleNorm.includes("بطلان السحر") ||
    titleNorm.includes("ابطال السحر") ||
    titleNorm.includes("لابطال السحر");

  if (isAntiSihr) {
    return {
      mode: "excluded",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  }

  const allowSahar = !isTalisman && !isAntiSihr;
  // Evaluate title rules before chapter (it.main) rules
  const anchor = matchWorshipSlot(titleNorm, allowSahar) || matchWorshipSlot(mainNorm, allowSahar);
  if (!anchor) {
    return {
      mode: "anytime",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  }

  return {
    mode: "timed",
    anchor,
    heroEligible: !isTalisman && !isAntiSihr,
    isTalisman,
    isAntiSihr
  };
}

function resolveClassifiedWindow(anchor, ctx, isMatchedAsEve = false) {
  return WorshipSchedule.resolveClassifiedWindow(anchor, ctx, isMatchedAsEve);
}

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false, options = null) {
  return WorshipSchedule.resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve, options);
}

function buildWorshipStations(now = new Date()) {
  if (isWorshipCacheValid(now)) {
    return worshipCache.stations;
  }
  const cacheKey = getWorshipCacheKey(now);
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let validFromMs = -Infinity;
  let nextTransitionMs = Infinity;
  const collectBoundary = (val, deltaMs = 0) => {
    if (val == null) return;
    const rawMs = val instanceof Date ? val.getTime() : (typeof val === "number" ? val : new Date(val).getTime());
    if (!Number.isFinite(rawMs)) return;
    const ms = rawMs + deltaMs;
    if (!Number.isFinite(nowMs)) return;
    if (ms <= nowMs) {
      if (ms > validFromMs) validFromMs = ms;
    } else if (ms < nextTransitionMs) {
      nextTransitionMs = ms;
    }
  };
  const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah } = getCachedBaseTimes(now);
  const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    ongoingSunnah,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
  const {
    isAfterSunset,
    isPreFajr,
    calendarDayPt,
    calendarDaySunnah,
    dayPt,
    eveningPt,
    eveningSunnah,
    ongoingNight,
    prevSunnah,
    prevSunset,
    nextFajr,
    schedulePt,
    asrStart,
    ishaStart,
    endOfNight,
    eveSunset
  } = scheduleCtx;
  const base = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
  for (let i = 0; i < base.length; i++) {
    const st = base[i];
    if (!st) continue;
    collectBoundary(st.time, 0);
    collectBoundary(st.endTime, 1);
  }

  const dayCtxTimes = {
    pt: calendarDayPt,
    prevPt: prevBaseTimes ? prevBaseTimes.pt : (prevSunset ? { sunset: prevSunset } : null),
    nextPt: nextBaseTimes ? nextBaseTimes.pt : { fajr: nextFajr }
  };
  const activeTz = getActiveTimeZone();
  const cityCivil = TzDate.getCivilDate(now, activeTz);
  const dayCtx = getIslamicDayContext(now, dayCtxTimes);
  const islamicDow = dayCtx.islamicDow;
  const solarPhase = dayCtx.solarPhase;
  const isNocturnal = solarPhase === "night";
  const daySpanMs = Math.max(3600000, schedulePt.sunset - schedulePt.sunrise);
  const hourStepMs = daySpanMs / 12;
  const timingCtx = {
    ...scheduleCtx,
    pt: schedulePt,
    eveningSunset: eveSunset,
    sunnah: eveningSunnah,
    ongoingSunnah: ongoingNight,
    ongoingNight,
    prevSunnah,
    asrStart,
    ishaStart,
    dhuhrEnd: schedulePt.sunset,
    maghribEnd: endOfNight,
    endOfNight,
    nextFajr,
    eveSunset,
    prevSunset,
    nightStart: dayCtx.nightStart,
    nightEnd: dayCtx.nightEnd,
    solarPhase,
    islamicDow,
    sunsetRolled: dayCtx.sunsetRolled,
    now,
    hourStepMs,
    isAfterSunset,
    isPreFajr,
    collectBoundary
  };

  const coreIdSet = new Set(base.map(s => s.id));
  const groupedMafatih = new Map();
  const mafatihTimed = [];
  const mafatihUntimed = [];
  const seenMafatihIds = new Set();
  const ewAnchorToStationAnchor = {
    fajr: "fajr",
    sunrise: "sunrise",
    dhuhr: "dhuhr",
    asr: "asr",
    sunset: "sunset",
    maghrib: "maghrib",
    isha: "isha",
    midnight: "layl",
    last_third: "sahar",
    day_hour: "day_hour"
  };

  // Routes daily, weekly, and matched annual/monthly practices (via O(1) hijri_day_buckets.json
  // when loaded, or runtime occasion adapter fallback when in inline mode).
  const pushMafatihEntry = (it, matchedAsEve, isWeeklyMatch, isOccasionMatch = false) => {
    const ew = it.execution_window;
    const classified = classifyWorshipItem(it);
    if (it.schedule_mode === "excluded" || classified.mode === "excluded") return;

    const explicitMode = (it.schedule_mode === "timed" || it.schedule_mode === "anytime")
      ? it.schedule_mode
      : null;
    let effectiveMode = explicitMode || classified.mode;
    let effectiveAnchor = explicitMode
      ? (it.schedule_anchor || classified.anchor || null)
      : classified.anchor;

    const hasDailyEwTimed = Boolean(
      explicitMode !== "anytime" && !isOccasionMatch && !isWeeklyMatch && ew && (
        (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) ||
        (Array.isArray(ew.windows) && ew.windows.length > 0) ||
        (
          ew.start_anchor &&
          ewAnchorToStationAnchor[ew.start_anchor] &&
          !((ew.start_anchor === "sunrise" || ew.start_anchor === "fajr") && ew.end_anchor === "sunset")
        )
      )
    );
    if (hasDailyEwTimed) {
      effectiveMode = "timed";
      effectiveAnchor = effectiveAnchor
        || (ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor])
        || (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0 && ewAnchorToStationAnchor[ew.prayer_triggers[0]])
        || "dhuhr";
    } else if (isOccasionMatch) {
      const hasPrayerTriggers = Boolean(ew && Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0);
      const daySubWindows = (ew && Array.isArray(ew.windows) && ew.windows.length > 0)
        ? ew.windows.filter(w => w && w.start_anchor && w.end_anchor && (!w.phase || w.phase === "day"))
        : [];
      const hasSpecificDaySubWindow = daySubWindows.some(w => !(
        (w.start_anchor === "sunrise" || w.start_anchor === "fajr") && w.end_anchor === "sunset"
      ));
      const hasNightSubWindow = Boolean(
        ew && Array.isArray(ew.windows) && ew.windows.some(w => w && w.phase === "night" && w.start_anchor && w.end_anchor)
      );
      const isDualPhaseDaySunriseSpan = Boolean(
        ew &&
        (ew.include_eve === true || ew.phase === "both") &&
        hasNightSubWindow &&
        daySubWindows.some(w => (w.start_anchor === "sunrise" || w.start_anchor === "fajr") && w.end_anchor === "sunset")
      );
      if (matchedAsEve) {
        effectiveMode = "timed";
        effectiveAnchor = (ew && ew.start_anchor === "last_third") ? "sahar" : "eve_deeds";
      } else if (hasPrayerTriggers) {
        effectiveMode = "timed";
        effectiveAnchor = effectiveAnchor || (ew && ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) || "dhuhr";
      } else if (hasSpecificDaySubWindow || isDualPhaseDaySunriseSpan) {
        effectiveMode = "timed";
        const resolvedSub = resolveExecutionWindow(ew, timingCtx, false);
        const subAnchor = resolvedSub && resolvedSub.startAnchor && ewAnchorToStationAnchor[resolvedSub.startAnchor];
        effectiveAnchor = subAnchor || effectiveAnchor || (ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) || "dhuhr";
      } else if (!explicitMode && ew && ew.start_anchor && ewAnchorToStationAnchor[ew.start_anchor]) {
        const isGenericAllDaySpan = (ew.start_anchor === "sunrise" || ew.start_anchor === "fajr") && ew.end_anchor === "sunset" && it.type !== "صلوات ركعتية";
        if (!isGenericAllDaySpan) {
          effectiveMode = "timed";
          effectiveAnchor = ewAnchorToStationAnchor[ew.start_anchor];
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

    const blockedSahar = (classified.isTalisman || classified.isAntiSihr) && effectiveAnchor === "sahar";
    if (effectiveMode !== "timed" || blockedSahar) {
      mafatihUntimed.push({
        id: "m-" + it.id,
        name: it.title,
        kind: it.type,
        category: "deed",
        isCore: false,
        parentStationId: "anytime_daily",
        isWeekly: isWeeklyMatch,
        isOccasion: isOccasionMatch,
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      return;
    }

    const useEwWindow = Boolean(
      ew && (explicitMode === "timed" || hasDailyEwTimed || matchedAsEve || (isOccasionMatch && ew.start_anchor))
    );
    const resolvedWindow = useEwWindow
      ? resolveExecutionWindow(ew, timingCtx, matchedAsEve)
      : (resolveClassifiedWindow(effectiveAnchor, timingCtx, matchedAsEve) || (ew ? resolveExecutionWindow(ew, timingCtx, matchedAsEve) : null));

    if (!resolvedWindow) {
      mafatihUntimed.push({
        id: "m-" + it.id,
        name: it.title,
        kind: it.type,
        category: "deed",
        isCore: false,
        parentStationId: "anytime_daily",
        isWeekly: isWeeklyMatch,
        isOccasion: isOccasionMatch,
        scheduleMode: "anytime",
        scheduleAnchor: null,
        heroEligible: false,
        untimed: true,
        time: null,
        endTime: null,
        rawItem: it
      });
      return;
    }

    let parentStationId = resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, state.showShuruq, matchedAsEve, {
      resolvedWindow,
      coreStations: base,
      now
    });
    if (parentStationId !== "anytime_daily" && !coreIdSet.has(parentStationId)) {
      parentStationId = "anytime_daily";
    }

    const timedEntry = {
      id: "m-" + it.id,
      name: it.title,
      kind: it.type,
      category: "deed",
      isCore: false,
      parentStationId,
      isWeekly: isWeeklyMatch,
      isOccasion: isOccasionMatch,
      scheduleMode: "timed",
      scheduleAnchor: effectiveAnchor,
      heroEligible: !classified.isTalisman && !classified.isAntiSihr && it.hero_eligible !== false && classified.heroEligible !== false,
      untimed: false,
      time: resolvedWindow.start,
      endTime: resolvedWindow.end,
      rawItem: it
    };
    mafatihTimed.push(timedEntry);
    collectBoundary(timedEntry.time, 0);
    collectBoundary(timedEntry.endTime, 1);
    if (parentStationId !== "anytime_daily") {
      if (!groupedMafatih.has(parentStationId)) groupedMafatih.set(parentStationId, []);
      groupedMafatih.get(parentStationId).push(timedEntry);
    }
  };

  let activeOccHijri = state && state.hijri && state.hijri.year ? state.hijri : null;
  if (!activeOccHijri) {
    activeOccHijri = getIslamicDayContext(now).hijriDate || null;
  }
  if (activeOccHijri && isAfterSunset) {
    const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
    const rolledHijri = addHijriDays(computeAutoHijriDate(now, 1), offset);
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
  const activeMLen = activeOccHijri
    ? monthLen(activeOccHijri.year, activeOccHijri.month)
    : 30;
  const useBuckets = Boolean(state.hijriDayBuckets);
  const inSunsetToMaghribTwilight = Boolean(
    isAfterSunset &&
    activeOccHijri &&
    eveningPt &&
    eveningPt.maghrib &&
    !Number.isNaN(eveningPt.maghrib.getTime()) &&
    now <= eveningPt.maghrib
  );
  const hasSunsetToMaghribWindow = it => {
    const ew = it && it.execution_window;
    if (!ew) return false;
    if (ew.start_anchor === "sunset" && ew.end_anchor === "maghrib") return true;
    return Array.isArray(ew.windows) && ew.windows.some(w => w && w.start_anchor === "sunset" && w.end_anchor === "maghrib");
  };

  if (useBuckets) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const { eveIds, dayIds, occasionEveIds, occasionDayIds } = WorshipSchedule.lookupDayBucketIds(
      state.hijriDayBuckets,
      activeOccHijri ? activeOccHijri.month : null,
      activeOccHijri ? activeOccHijri.day : null,
      activeMLen,
      islamicDow,
      cityCivil.month,
      cityCivil.day,
      { mode: "prayer_times", eveDow: islamicDow }
    );
    const activeIds = isNocturnal ? eveIds : dayIds;
    const occasionActiveSet = new Set(isNocturnal ? (occasionEveIds || []) : (occasionDayIds || []));
    for (let i = 0; i < activeIds.length; i++) {
      const id = activeIds[i];
      const rawIt = byId.get(id);
      const it = resolveCanonicalItem(rawIt) || rawIt;
      if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) continue;
      seenMafatihIds.add(it.id);
      const itemEw = it.execution_window;
      const schedRules = state.calendarSchedule && state.calendarSchedule[String(it.id)];
      const hasWeekdayRule = Array.isArray(schedRules) && schedRules.some(r => r && r.type === "weekday");
      const hasWeekdaySubWindow = Boolean(
        itemEw && Array.isArray(itemEw.windows) && itemEw.windows.some(w => w && Array.isArray(w.weekdays) && w.weekdays.length > 0)
      );
      const isWeeklyMatch = Boolean(
        (itemEw && itemEw.recurrence === "weekly") ||
        it.temporal === "أسبوعي / أيام الأسبوع" ||
        hasWeekdayRule ||
        hasWeekdaySubWindow
      );
      const isOccasionMatch = occasionActiveSet.has(id) || occasionActiveSet.has(it.id);
      pushMafatihEntry(it, isNocturnal, isWeeklyMatch, isOccasionMatch);
    }
    if (inSunsetToMaghribTwilight) {
      const prevOccHijri = addHijriDays(activeOccHijri, -1);
      const prevDow = (islamicDow + 6) % 7;
      const { dayIds: prevDayIds } = WorshipSchedule.lookupDayBucketIds(
        state.hijriDayBuckets,
        prevOccHijri.month,
        prevOccHijri.day,
        monthLen(prevOccHijri.year, prevOccHijri.month),
        prevDow,
        cityCivil.month,
        cityCivil.day,
        { mode: "prayer_times", eveDow: prevDow }
      );
      for (let i = 0; i < prevDayIds.length; i++) {
        const rawIt = byId.get(prevDayIds[i]);
        const it = resolveCanonicalItem(rawIt) || rawIt;
        if (!isPublishablePractice(it) || seenMafatihIds.has(it.id) || !hasSunsetToMaghribWindow(it)) continue;
        seenMafatihIds.add(it.id);
        pushMafatihEntry(it, false, false, true);
      }
    }
    const dailySource = (Array.isArray(state.dailyItems) && state.dailyItems.length > 0 && state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dailyItems
      : state.data.filter(item => {
        const itemEw = item && item.execution_window;
        return itemEw ? itemEw.recurrence === "daily" : (item && item.temporal === "يومي / أوقات اليوم");
      });
    for (let i = 0; i < dailySource.length; i++) {
      const it = resolveCanonicalItem(dailySource[i]) || dailySource[i];
      if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) continue;
      seenMafatihIds.add(it.id);
      pushMafatihEntry(it, false, false, false);
    }
  } else {
    // Runtime occasion adapter fallback: surface annual and monthly Hijri occasions before daily deeds
    if (activeOccHijri) {
      const schedMap = state.calendarSchedule !== undefined ? state.calendarSchedule : null;
      const matched = matchOccasionsForDate(
        state.data,
        activeOccHijri.year,
        activeOccHijri.month,
        activeOccHijri.day,
        activeMLen,
        islamicDow,
        cityCivil.month,
        cityCivil.day,
        schedMap,
        { mode: "prayer_times", eveDow: islamicDow }
      );
      const occasionActiveIds = isNocturnal ? matched.occasionNightIds : matched.occasionDayIds;
      const activeItems = (isNocturnal ? matched.nightItems : matched.dayItems).map(raw => resolveCanonicalItem(raw) || raw).filter(it => {
        if (!isPublishablePractice(it) || seenMafatihIds.has(it.id)) return false;
        if (occasionActiveIds && occasionActiveIds.has(it.id)) return true;
        const ew = it.execution_window;
        if (ew && (ew.recurrence === "daily" || ew.recurrence === "weekly")) return false;
        if (!ew && (it.temporal === "يومي / أوقات اليوم" || it.temporal === "أسبوعي / أيام الأسبوع")) return false;
        return true;
      });
      for (let i = 0; i < activeItems.length; i++) {
        const it = activeItems[i];
        if (seenMafatihIds.has(it.id)) continue;
        seenMafatihIds.add(it.id);
        const schedRules = schedMap && schedMap[String(it.id)];
        const hasWeekdayRule = Array.isArray(schedRules) && schedRules.some(r => r && r.type === "weekday");
        const hasWeekdaySubWindow = Boolean(
          it.execution_window && Array.isArray(it.execution_window.windows) &&
          it.execution_window.windows.some(w => w && Array.isArray(w.weekdays) && w.weekdays.length > 0)
        );
        const isWeeklyItem = Boolean(
          (it.execution_window && it.execution_window.recurrence === "weekly") ||
          it.temporal === "أسبوعي / أيام الأسبوع" ||
          hasWeekdayRule ||
          hasWeekdaySubWindow
        );
        const isOccasionMatch = occasionActiveIds ? occasionActiveIds.has(it.id) : !isWeeklyItem;
        pushMafatihEntry(it, isNocturnal, isWeeklyItem, isOccasionMatch);
      }
      if (inSunsetToMaghribTwilight) {
        const prevOccHijri = addHijriDays(activeOccHijri, -1);
        const prevDow = (islamicDow + 6) % 7;
        const prevMatched = matchOccasionsForDate(
          state.data,
          prevOccHijri.year,
          prevOccHijri.month,
          prevOccHijri.day,
          monthLen(prevOccHijri.year, prevOccHijri.month),
          prevDow,
          cityCivil.month,
          cityCivil.day,
          schedMap,
          { mode: "prayer_times", eveDow: prevDow }
        );
        for (let i = 0; i < prevMatched.dayItems.length; i++) {
          const it = resolveCanonicalItem(prevMatched.dayItems[i]) || prevMatched.dayItems[i];
          if (!isPublishablePractice(it) || seenMafatihIds.has(it.id) || !hasSunsetToMaghribWindow(it)) continue;
          seenMafatihIds.add(it.id);
          pushMafatihEntry(it, false, false, true);
        }
      }
    }

    const fallbackDaily = [];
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
        const titleNorm = typeof it._normTitle === "string" ? it._normTitle : normArSafe(it.title);
        const mainNorm = typeof it._normMain === "string" ? it._normMain : normArSafe(it.main);
        const titleMainNorm = `${titleNorm} ${mainNorm}`;
        const islamicDayName = normArSafe(DOW_NAMES[islamicDow]);
        const isEveOnlyTitle = titleMainNorm.includes(`ليله ${islamicDayName}`) && !titleMainNorm.includes(`يوم ${islamicDayName}`);
        if (isNocturnal) {
          if (
            titleMainNorm.includes(`ليله ${islamicDayName}`) ||
            (titleMainNorm.includes("ليله") && titleMainNorm.includes(islamicDayName))
          ) {
            matchedAsEve = true;
            isWeeklyMatch = true;
          }
        } else if (titleMainNorm.includes(islamicDayName) && !isEveOnlyTitle) {
          isWeeklyMatch = true;
        }
      }
      if (isWeeklyMatch) {
        seenMafatihIds.add(it.id);
        pushMafatihEntry(it, matchedAsEve, true, false);
      } else if (isDailyMatch) {
        fallbackDaily.push(it);
      }
    }
    for (let i = 0; i < fallbackDaily.length; i++) {
      const it = fallbackDaily[i];
      if (seenMafatihIds.has(it.id)) continue;
      seenMafatihIds.add(it.id);
      pushMafatihEntry(it, false, false, false);
    }
  }

  for (const [stationId, deeds] of groupedMafatih.entries()) {
    groupedMafatih.set(stationId, WorshipSchedule.sortDrawerDeeds(now, deeds));
  }
  const sortedMafatihTimed = WorshipSchedule.sortDrawerDeeds(now, mafatihTimed);
  mafatihUntimed.sort(WorshipSchedule.compareDeedsBySpecificity);

  if (isPreFajr && ongoingNight && ongoingNight.middleOfTheNight && !Number.isNaN(ongoingNight.middleOfTheNight.getTime())) {
    collectBoundary(ongoingNight.middleOfTheNight, ALERT_CATCHUP_MS + 1);
  }
  const stations = [...base, ...sortedMafatihTimed, ...mafatihUntimed];
  worshipCache.key = cacheKey;
  worshipCache.validFromMs = validFromMs;
  worshipCache.nextTransitionMs = nextTransitionMs;
  worshipCache.revision = (worshipCache.revision || 0) + 1;
  worshipCache.stations = stations;
  worshipCache.coreStations = base;
  const activeMidnightSunnah = (isPreFajr && ongoingNight && ongoingNight.middleOfTheNight && !Number.isNaN(ongoingNight.middleOfTheNight.getTime()) && now.getTime() <= ongoingNight.middleOfTheNight.getTime() + ALERT_CATCHUP_MS)
    ? ongoingNight
    : null;
  worshipCache.alertSpecials = WorshipSchedule.buildAlertSpecialStations(dayPt, calendarDaySunnah || baseTimes.sunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  worshipCache.groupedMafatih = groupedMafatih;
  worshipCache.anytimeDeeds = mafatihUntimed;
  return stations;
}

function getStationTotalSteps(st) {
  if (st.rawItem) return getItemAccordionCount(st.rawItem);
  return getAccordionItems(st.steps || [], { includeWudu: shouldIncludeWuduForStation(st) }).length;
}


Object.assign(coreHooks, {
  getBaseTimes,
  getCachedBaseTimes,
  invalidateWorshipCache,
  isWorshipCacheValid,
  buildWorshipStations,
  getStationTotalSteps,
  sortDrawerDeeds: WorshipSchedule.sortDrawerDeeds,
  resolveIslamicDayContext: WorshipSchedule.resolveIslamicDayContext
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
