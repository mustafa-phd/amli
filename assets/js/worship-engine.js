// Prayer timing & worship schedule calculation engine (loaded only on times & tracker pages).
import TzDate, { pickValidSunset } from "./tz-date.js";
import AstroEngine, { getSunsetBoundaries, invalidateSunsetBoundaryCache } from "./astro-engine.js";
import WorshipSchedule from "./worship-schedule.js";
import { coreHooks, state, isValidCoords, DOW_NAMES, ALERT_CATCHUP_MS } from "./state.js";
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

const {
  addMins,
  normArSafe,
  getItemNormField,
  hasArWord,
  resolveClassifiedWindow,
  resolveParentStationId,
  DYNAMIC_RESOLVED_ANCHOR_MAP
} = WorshipSchedule;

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
      if (dayRuleMatcherFn) {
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

const worshipCache = {
  baseKey: null,
  baseTimes: null,
  nextBaseTimes: null,
  prevBaseTimes: null,
  dailyBaseKey: null,
  dailyBase: null,
  key: null,
  validFromMs: -Infinity,
  nextTransitionMs: Infinity,
  revision: 0,
  stations: null,
  coreStations: null,
  standaloneTimedDeeds: null,
  alertSpecials: null,
  groupedMafatih: null,
  anytimeDeeds: null
};

function invalidateWorshipCache() {
  invalidateSunsetBoundaryCache();
  state.stations = [];
  state.stationsDayKey = null;
  worshipCache.baseKey = null;
  worshipCache.baseTimes = null;
  worshipCache.nextBaseTimes = null;
  worshipCache.prevBaseTimes = null;
  worshipCache.dailyBaseKey = null;
  worshipCache.dailyBase = null;
  worshipCache.key = null;
  worshipCache.validFromMs = -Infinity;
  worshipCache.nextTransitionMs = Infinity;
  worshipCache.stations = null;
  worshipCache.coreStations = null;
  worshipCache.standaloneTimedDeeds = null;
  worshipCache.alertSpecials = null;
  worshipCache.groupedMafatih = null;
  worshipCache.anytimeDeeds = null;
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
  const pt = baseTimes && baseTimes.pt;
  const fajrMs = pt && TzDate.isValidDateObj(pt.fajr) ? pt.fajr.getTime() : NaN;
  const baynStartMs = fajrMs;
  const inBaynPhase = Number.isFinite(nowMs) && Number.isFinite(baynStartMs) && nowMs >= baynStartMs ? 1 : 0;
  const midDate = (isPreFajr && ongoingSunnah && TzDate.isValidDateObj(ongoingSunnah.middleOfTheNight))
    ? ongoingSunnah.middleOfTheNight
    : (baseTimes && baseTimes.sunnah && TzDate.isValidDateObj(baseTimes.sunnah.middleOfTheNight)
      ? baseTimes.sunnah.middleOfTheNight
      : null);
  const midMs = midDate ? midDate.getTime() : NaN;
  const inBedtimePhase = Number.isFinite(nowMs) && Number.isFinite(midMs) && nowMs >= midMs - 25 * 60000 ? 1 : 0;
  return `${dailyBaseKey}|${periodBucket}|${inBaynPhase}|${inBedtimePhase}|${state.showShuruq ? 1 : 0}|${state.showAsrFadila ? 1 : 0}|${state.showIshaOpt ? 1 : 0}`;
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
      candidates.push({ start: s, end: e >= s ? e : addMins(s, 30), trigger, startAnchor: trigger, endAnchor: effEndAnchor });
    }
  }
  if (!candidates.length) return null;
  return selectBestCandidateWindow(candidates, now, ctx);
}

function buildUntimedDeedEntry(it, isWeeklyMatch, isOccasionMatch) {
  return {
    id: "m-" + it.id,
    name: it.title,
    kind: it.type,
    category: "deed",
    isCore: false,
    parentStationId: "anytime_daily",
    isMonthly: Boolean(it && it.execution_window && it.execution_window.recurrence === "monthly"),
    isWeekly: isWeeklyMatch,
    isOccasion: isOccasionMatch,
    scheduleMode: "anytime",
    scheduleAnchor: null,
    heroEligible: false,
    untimed: true,
    time: null,
    endTime: null,
    rawItem: it
  };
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
    const dayEnd = addMins(ctx.dayPt.maghrib, eOff);
    const resolvedDayEnd = dayEnd >= dayStart ? dayEnd : addMins(dayStart, 30);
    if (typeof ctx.collectBoundary === "function") {
      ctx.collectBoundary(dayStart, 0);
      ctx.collectBoundary(resolvedDayEnd, 1);
    }
    return { start: dayStart, end: resolvedDayEnd };
  }
  return { start: eveningStart, end: eveningEnd >= eveningStart ? eveningEnd : addMins(eveningStart, 30) };
}

function resolveExecutionWindow(ew, ctx, isMatchedAsEve = false) {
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
    return { start: s, end: e >= s ? e : addMins(s, 30) };
  };

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
    const startOff = intOrZero(ew.start_offset_mins);
    const endOff = intOrZero(ew.end_offset_mins);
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
      return selectBestCandidateWindow(candidates, now, ctx);
    }
  }
  const isEveWindow = isMatchedAsEve || ew.is_eve === true;
  const isSaharWindow = ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr";
  if (!isSaharWindow && (isEveWindow || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"))) {
    const applyOffsets = Boolean(ew.is_eve || ew.phase === "night" || (ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr"));
    const startOff = applyOffsets && Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    const endOff = applyOffsets && Number.isInteger(ew.end_offset_mins) ? ew.end_offset_mins : 0;
    const nb = resolveNightBoundsForCtx(ctx, eveStart, isPreFajr);
    return { start: addMins(nb.start, startOff), end: addMins(nb.end, endOff) };
  }
  const startOff = intOrZero(ew.start_offset_mins);
  const endOff = intOrZero(ew.end_offset_mins);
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
    return resolveSunsetToMaghribSpec(ctx, startOff, endOff);
  }
  const start = addMins(resolveAnchorTime(ew.start_anchor, ctx, false, isEveWindow), startOff);
  const end = addMins(resolveAnchorTime(ew.end_anchor, ctx, true, isEveWindow), endOff);
  return { start, end: end >= start ? end : addMins(start, 30) };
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
  // Isha / Watira (bedtime duas belong in daily untimed shelf, not Isha prayer drawer)
  if (
    hasArWord(normText, "عشاء") ||
    hasArWord(normText, "وتيره")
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
      cached.title === it.title &&
      cached.main === it.main &&
      cached.type === it.type &&
      cached.schedule_mode === it.schedule_mode &&
      cached.schedule_anchor === it.schedule_anchor &&
      cached.execution_window === it.execution_window
    ) {
      return cached.result;
    }
  }

  const titleNorm = getItemNormField(it, "_normTitle", "title");
  const mainNorm = getItemNormField(it, "_normMain", "main");
  const typeNorm = normArSafe(it && it.type);
  const isTalisman = typeNorm === "احراز وعوذات";
  const isAntiSihr =
    titleNorm.includes("بطلان السحر") ||
    titleNorm.includes("ابطال السحر") ||
    titleNorm.includes("لابطال السحر");

  let result;
  if (isAntiSihr || (it && it.schedule_mode === "excluded")) {
    result = {
      mode: "excluded",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  } else if (it && it.schedule_mode === "anytime") {
    result = {
      mode: "anytime",
      anchor: null,
      heroEligible: false,
      isTalisman,
      isAntiSihr
    };
  } else {
    const allowSahar = !isTalisman;
    const explicitAnchor = (it && it.schedule_mode === "timed" && typeof it.schedule_anchor === "string" && it.schedule_anchor.trim())
      ? it.schedule_anchor.trim()
      : null;
    const ewAnchor = deriveAnchorFromExecutionWindow(it && it.execution_window, allowSahar);
    const structuredAnchor = (explicitAnchor && (allowSahar || explicitAnchor !== "sahar"))
      ? explicitAnchor
      : ewAnchor;
    // Evaluate structured schedule metadata before Arabic title/chapter regex rules
    const anchor = structuredAnchor || matchWorshipSlot(titleNorm, allowSahar) || matchWorshipSlot(mainNorm, allowSahar);
    if (!anchor) {
      result = {
        mode: "anytime",
        anchor: null,
        heroEligible: false,
        isTalisman,
        isAntiSihr
      };
    } else {
      result = {
        mode: "timed",
        anchor,
        heroEligible: !isTalisman,
        isTalisman,
        isAntiSihr
      };
    }
  }

  if (isObj) {
    worshipClassCache.set(it, {
      title: it.title,
      main: it.main,
      type: it.type,
      schedule_mode: it.schedule_mode,
      schedule_anchor: it.schedule_anchor,
      execution_window: it.execution_window,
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
  if (ew) {
    if (ew.start_anchor === "sunrise" || ew.end_anchor === "sunrise") dependsOnShuruq = true;
    if (ew.start_anchor === "asr" || ew.end_anchor === "asr") dependsOnAsr = true;
    if (ew.start_anchor === "isha" || ew.end_anchor === "isha") dependsOnIsha = true;
    if (Array.isArray(ew.prayer_triggers)) {
      for (let i = 0; i < ew.prayer_triggers.length; i++) {
        const t = ew.prayer_triggers[i];
        if (t === "asr") dependsOnAsr = true;
        else if (t === "isha") dependsOnIsha = true;
      }
    }
    if (Array.isArray(ew.windows)) {
      for (let i = 0; i < ew.windows.length; i++) {
        const w = ew.windows[i];
        if (!w) continue;
        if (w.start_anchor === "sunrise" || w.end_anchor === "sunrise") dependsOnShuruq = true;
        if (w.start_anchor === "asr" || w.end_anchor === "asr") dependsOnAsr = true;
        if (w.start_anchor === "isha" || w.end_anchor === "isha") dependsOnIsha = true;
      }
    }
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
  const eveningMaghribDate = (isAfterSunset && eveningPt && TzDate.isValidDateObj(eveningPt.maghrib))
    ? eveningPt.maghrib
    : null;
  const maghribMs = eveningMaghribDate ? eveningMaghribDate.getTime() : NaN;
  const inSunsetToMaghribTwilight = Boolean(
    isAfterSunset && Number.isFinite(nowMs) && Number.isFinite(maghribMs) && nowMs <= maghribMs
  );
  const inIftarGrace = Boolean(
    isAfterSunset && Number.isFinite(nowMs) && Number.isFinite(maghribMs) && nowMs <= maghribMs + IFTAR_GRACE_MS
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
    const ew = it.execution_window;
    const classified = classifyWorshipItem(it);
    if (classified.mode === "excluded") return;

    const explicitMode = (it.schedule_mode === "timed" || it.schedule_mode === "anytime")
      ? it.schedule_mode
      : null;
    let effectiveMode = explicitMode || classified.mode;
    let effectiveAnchor = explicitMode
      ? (it.schedule_anchor || classified.anchor || null)
      : classified.anchor;
    let needsSubAnchorResolve = false;
    const baseEffectiveAnchor = effectiveAnchor;

    const hasDailyEwTimed = Boolean(
      explicitMode !== "anytime" && !isOccasionMatch && !isWeeklyMatch && ew && (
        (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) ||
        (Array.isArray(ew.windows) && ew.windows.length > 0) ||
        (
          ew.start_anchor &&
          EW_ANCHOR_TO_STATION_ANCHOR[ew.start_anchor] &&
          !((ew.start_anchor === "sunrise" || ew.start_anchor === "fajr") && ew.end_anchor === "sunset")
        )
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
      const hasSpecificDaySubWindow = daySubWindows.some(w => !(
        (w.start_anchor === "sunrise" || w.start_anchor === "fajr") && w.end_anchor === "sunset"
      ));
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
        const isGenericAllDaySpan = (ew.start_anchor === "sunrise" || ew.start_anchor === "fajr") && ew.end_anchor === "sunset" && it.type !== "صلوات ركعتية";
        if (!isGenericAllDaySpan) {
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
    if (effectiveMode !== "timed" || blockedSahar) {
      mafatihUntimed.push(buildUntimedDeedEntry(it, isWeeklyMatch, isOccasionMatch));
      return;
    }

    const useEwWindow = Boolean(
      ew && (explicitMode === "timed" || hasDailyEwTimed || matchedAsEve || (isOccasionMatch && ew.start_anchor))
    );
    const deps = analyzeTimedSpecToggleDeps(it, effectiveAnchor);

    timedSpecs.push({
      it,
      matchedAsEve,
      isWeeklyMatch,
      isOccasionMatch,
      classified,
      effectiveMode,
      effectiveAnchor,
      baseEffectiveAnchor,
      needsSubAnchorResolve,
      useEwWindow,
      isMonthly: Boolean(ew && ew.recurrence === "monthly"),
      heroEligible: !classified.isTalisman && !classified.isAntiSihr && it.hero_eligible === true && classified.heroEligible !== false,
      dependsOnShuruq: deps.dependsOnShuruq,
      dependsOnAsr: deps.dependsOnAsr,
      dependsOnIsha: deps.dependsOnIsha,
      windowDependsOnToggles: deps.windowDependsOnToggles,
      parentDependsOnToggles: deps.parentDependsOnToggles,
      cachedWindow: null,
      cachedStartMs: NaN,
      cachedEndMs: NaN,
      cachedEffectiveAnchor: null,
      cachedEntry: null
    });
  };

  const activeMLen = activeOccHijri
    ? monthLen(activeOccHijri.year, activeOccHijri.month)
    : 30;
  const useBuckets = Boolean(state.hijriDayBuckets);
  const phaseCtx = resolveDailyBasePhaseContext(cachedBase, nowMs, scheduleCtx);
  const inSunsetToMaghribTwilight = Boolean(activeOccHijri && phaseCtx.inSunsetToMaghribTwilight);
  const hasSunsetToMaghribWindow = it => {
    const ew = it && it.execution_window;
    if (!ew) return false;
    if (ew.start_anchor === "sunset" && ew.end_anchor === "maghrib") return true;
    return Array.isArray(ew.windows) && ew.windows.some(w => w && w.start_anchor === "sunset" && w.end_anchor === "maghrib");
  };

  const pushTwilightPrevItems = rawList => {
    for (let i = 0; i < rawList.length; i++) {
      const it = resolveCanonicalItem(rawList[i]) || rawList[i];
      if (!isPublishablePractice(it) || seenMafatihIds.has(it.id) || !hasSunsetToMaghribWindow(it)) continue;
      seenMafatihIds.add(it.id);
      collectMafatihSpec(it, false, false, true);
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
      const isWeeklyMatch = isWeeklyPracticeItem(it, state.calendarSchedule);
      const isOccasionMatch = occasionActiveSet.has(id) || occasionActiveSet.has(it.id);
      collectMafatihSpec(it, isNocturnal, isWeeklyMatch, isOccasionMatch);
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
      pushTwilightPrevItems(prevDayIds.map(id => byId.get(id)));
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
      collectMafatihSpec(it, false, false, false);
    }
  } else {
    // Runtime occasion adapter fallback: surface annual and monthly Hijri occasions before daily deeds
    if (activeOccHijri) {
      if (!dayRuleMatcherFn) {
        ensureDayRuleMatcherLoaded();
      } else {
        const schedMap = state.calendarSchedule !== undefined ? state.calendarSchedule : null;
        const matched = dayRuleMatcherFn(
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
          const isWeeklyItem = isWeeklyPracticeItem(it, schedMap);
          const isOccasionMatch = occasionActiveIds ? occasionActiveIds.has(it.id) : !isWeeklyItem;
          collectMafatihSpec(it, isNocturnal, isWeeklyItem, isOccasionMatch);
        }
        if (inSunsetToMaghribTwilight) {
          const prevOccHijri = addHijriDays(activeOccHijri, -1);
          const prevDow = (islamicDow + 6) % 7;
          const prevMatched = dayRuleMatcherFn(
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
          pushTwilightPrevItems(prevMatched.dayItems);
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
        const titleNorm = getItemNormField(it, "_normTitle", "title");
        const mainNorm = getItemNormField(it, "_normMain", "main");
        const titleMainNorm = `${titleNorm} ${mainNorm}`;
        const islamicDayName = normArSafe(DOW_NAMES[islamicDow]);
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
  const it = spec.it;
  return {
    id: "m-" + it.id,
    name: it.title,
    kind: it.type,
    category: "deed",
    isCore: false,
    isStandaloneTimed,
    parentStationId,
    isMonthly: spec.isMonthly,
    isWeekly: spec.isWeeklyMatch,
    isOccasion: spec.isOccasionMatch,
    scheduleMode: "timed",
    scheduleAnchor: effectiveAnchor,
    heroEligible: spec.heroEligible,
    untimed: false,
    time: resolvedWindow.start,
    endTime: resolvedWindow.end,
    rawItem: it
  };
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

  let validFromMs = reuseIndepWindows ? dailyBase.windowValidFromMs : -Infinity;
  let nextTransitionMs = reuseIndepWindows ? dailyBase.windowNextTransitionMs : Infinity;
  let indepValidFromMs = -Infinity;
  let indepNextTransitionMs = Infinity;

  const collectBoundary = (val, deltaMs = 0) => {
    if (val == null || !Number.isFinite(nowMs)) return;
    const rawMs = val instanceof Date ? val.getTime() : (typeof val === "number" ? val : new Date(val).getTime());
    if (!Number.isFinite(rawMs)) return;
    const ms = rawMs + deltaMs;
    if (ms <= nowMs) {
      if (ms > validFromMs) validFromMs = ms;
    } else if (ms < nextTransitionMs) {
      nextTransitionMs = ms;
    }
  };

  const collectIndepBoundary = (val, deltaMs = 0) => {
    if (val == null || !Number.isFinite(nowMs)) return;
    const rawMs = val instanceof Date ? val.getTime() : (typeof val === "number" ? val : new Date(val).getTime());
    if (!Number.isFinite(rawMs)) return;
    const ms = rawMs + deltaMs;
    if (ms <= nowMs) {
      if (ms > validFromMs) validFromMs = ms;
      if (ms > indepValidFromMs) indepValidFromMs = ms;
    } else {
      if (ms < nextTransitionMs) nextTransitionMs = ms;
      if (ms < indepNextTransitionMs) indepNextTransitionMs = ms;
    }
  };

  const base = WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt,
    isRamadan: dailyBase.isRamadan
  });
  for (let i = 0; i < base.length; i++) {
    const st = base[i];
    if (!st) continue;
    collectBoundary(st.time, 0);
    collectBoundary(st.endTime, 1);
  }

  if (!reuseIndepWindows) {
    if (dailyBase.hasOngoingMidnight) {
      collectIndepBoundary(dailyBase.ongoingMidnightDate, ALERT_CATCHUP_MS + 1);
    }
    if (dailyBase.eveningMaghribDate) {
      collectIndepBoundary(dailyBase.eveningMaghribDate, 1);
      collectIndepBoundary(dailyBase.eveningMaghribDate, IFTAR_GRACE_MS + 1);
    }
    const fasting = dailyBase.fastingStations;
    for (let i = 0; i < fasting.length; i++) {
      collectIndepBoundary(fasting[i].time, 0);
      collectIndepBoundary(fasting[i].endTime, 1);
    }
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
  const depTimingCtx = { ...baseTimingCtx, collectBoundary };
  const indepTimingCtx = { ...baseTimingCtx, collectBoundary: collectIndepBoundary };

  const coreIdSet = new Set(base.map(s => s.id));
  const groupedMafatih = new Map();
  const standaloneTimedDeeds = [];
  const mafatihTimed = [];
  let extraUntimed = null;

  const specs = dailyBase.timedSpecs;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const it = spec.it;
    const ew = it.execution_window;
    const isDep = spec.windowDependsOnToggles;

    let effectiveAnchor = spec.effectiveAnchor;
    let resolvedWindow;
    let winStartMs;
    let winEndMs;

    if (!isDep && reuseIndepWindows && spec.cachedWindow) {
      resolvedWindow = spec.cachedWindow;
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
      resolvedWindow = spec.useEwWindow
        ? resolveExecutionWindow(ew, activeTimingCtx, spec.matchedAsEve)
        : (resolveClassifiedWindow(effectiveAnchor, activeTimingCtx, spec.matchedAsEve) || (ew ? resolveExecutionWindow(ew, activeTimingCtx, spec.matchedAsEve) : null));
      if (!resolvedWindow) {
        if (!extraUntimed) extraUntimed = [];
        extraUntimed.push(buildUntimedDeedEntry(it, spec.isWeeklyMatch, spec.isOccasionMatch));
        continue;
      }
      winStartMs = resolvedWindow.start instanceof Date ? resolvedWindow.start.getTime() : NaN;
      winEndMs = resolvedWindow.end instanceof Date ? resolvedWindow.end.getTime() : NaN;
      if (isDep) {
        collectBoundary(resolvedWindow.start, 0);
        collectBoundary(resolvedWindow.end, 1);
      } else {
        collectIndepBoundary(resolvedWindow.start, 0);
        collectIndepBoundary(resolvedWindow.end, 1);
        spec.cachedWindow = resolvedWindow;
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
      if (!groupedMafatih.has(timedEntry.parentStationId)) groupedMafatih.set(timedEntry.parentStationId, []);
      groupedMafatih.get(timedEntry.parentStationId).push(timedEntry);
    }
  }

  if (!reuseIndepWindows) {
    dailyBase.windowValidFromMs = indepValidFromMs;
    dailyBase.windowNextTransitionMs = indepNextTransitionMs;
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
  worshipCache.validFromMs = validFromMs;
  worshipCache.nextTransitionMs = nextTransitionMs;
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
