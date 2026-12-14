// Page entry module: Global Search & Hijri Calendar (calendar.html).
import {
  $,
  $$,
  coreHooks,
  HIJRI_MONTHS,
  DOW_NAMES,
  FAVORITES_TAG,
  state,
  ic,
  announceStatus,
  hideAndMoveFocus
} from "../state.js";
import {
  bootPage,
  dayMatchCache,
  itemDetailCache,
  bodySearchIndexCache,
  closeHeaderPopovers,
  dismissToast,
  monthLen,
  hijriToGregorian,
  getHijriDateKey,
  syncHijriRollover,
  getDateCompletedCount,
  buildAccessibleButtonLabel,
  normAr,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  escapeHtml,
  isPublishablePractice,
  comparePendingOrder,
  hasValidArabicString,
  hasArabicText,
  isOtherDeedsItem,
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  createLibCard,
  renderDataPending,
  getTemporalBadgeLabel,
  isItemInAnyCollection,
  setBackgroundInert,
  isAnyOverlayOpen,
  openItemModal,
  openItemReader,
  readCachedDetailKeysFromIdb,
  readDetailsBatchFromIdb
} from "../core-app.js";

/* Lightweight O(1) day-bucket helpers (avoids importing worship-schedule.js on calendar.html) */
function appendUniqueBucketIds(target, seen, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

function lookupDayBucketIds(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const eveIds = [];
  const dayIds = [];
  if (!buckets || typeof buckets !== "object") return { eveIds, dayIds };
  const eveSeen = new Set();
  const daySeen = new Set();
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;
  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;
  const collect = (bucketObj, intoEve, intoDay) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) appendUniqueBucketIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
    if (intoDay) appendUniqueBucketIds(dayIds, daySeen, bucketObj.daytime);
  };
  if (hasHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${m}-${d}`], true, true);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(m)], true, true);
    if (isLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(m)], true, true);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(d)], true, true);
    if (isLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, true, true);
  }
  if (buckets.weekday) {
    if (Number.isInteger(eveDow)) collect(buckets.weekday[String(eveDow)], true, false);
    if (Number.isInteger(dow)) collect(buckets.weekday[String(dow)], false, true);
  }
  if (hasHijri) {
    if (buckets.hijri_month_weekday) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday[`${m}-${eveDow}`], true, false);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday[`${m}-${dow}`], false, true);
    }
    if (buckets.hijri_month_weekday_occ && occ != null) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday_occ[`${m}-${eveDow}-${occ}`], true, false);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday_occ[`${m}-${dow}-${occ}`], false, true);
    }
  }
  if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${gMonth}-${gDay}`], true, true);
    if (buckets.solar_month) collect(buckets.solar_month[String(gMonth)], true, true);
  }
  return { eveIds, dayIds };
}

function hasDateSpecificOccasionFromBuckets(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!buckets || typeof buckets !== "object") return false;
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;
  const hasAny = bucket => Boolean(
    bucket &&
    ((Array.isArray(bucket.eve_after_sunset) && bucket.eve_after_sunset.length > 0) ||
      (Array.isArray(bucket.daytime) && bucket.daytime.length > 0))
  );
  const hasDay = bucket => Boolean(bucket && Array.isArray(bucket.daytime) && bucket.daytime.length > 0);
  const hasEve = bucket => Boolean(bucket && Array.isArray(bucket.eve_after_sunset) && bucket.eve_after_sunset.length > 0);
  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;
  if (hasHijri) {
    if (buckets.hijri && hasAny(buckets.hijri[`${m}-${d}`])) return true;
    if (isLastDay && buckets.hijri_last_day && hasAny(buckets.hijri_last_day[String(m)])) return true;
    if (d === 1 && buckets.monthly_day && hasAny(buckets.monthly_day["1"])) return true;
    if (buckets.hijri_month_weekday_occ && occ != null) {
      if (Number.isInteger(dow) && hasDay(buckets.hijri_month_weekday_occ[`${m}-${dow}-${occ}`])) return true;
      if (Number.isInteger(eveDow) && hasEve(buckets.hijri_month_weekday_occ[`${m}-${eveDow}-${occ}`])) return true;
    }
  }
  if (Number.isInteger(gMonth) && Number.isInteger(gDay) && buckets.solar_date && hasAny(buckets.solar_date[`${gMonth}-${gDay}`])) {
    return true;
  }
  return false;
}

let catModalTriggerEl = null;

let CAL_GREG_FMT;
try {
  CAL_GREG_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
} catch {
  CAL_GREG_FMT = new Intl.DateTimeFormat("ar-IQ", { day: "numeric", month: "long", year: "numeric" });
}
let CAL_GREG_MONTH_YEAR_FMT;
let CAL_GREG_MONTH_FMT;
try {
  CAL_GREG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long", year: "numeric" });
  CAL_GREG_MONTH_FMT = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { month: "long" });
} catch {
  CAL_GREG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("ar-IQ", { month: "long", year: "numeric" });
  CAL_GREG_MONTH_FMT = new Intl.DateTimeFormat("ar-IQ", { month: "long" });
}
const CAL_GREG_USES_LATN = (() => {
  try {
    return CAL_GREG_FMT.resolvedOptions().numberingSystem === "latn"
      && CAL_GREG_MONTH_YEAR_FMT.resolvedOptions().numberingSystem === "latn";
  } catch {
    return false;
  }
})();
const calGregMonthYearCache = new Map();
const calGregMonthCache = new Map();
function getCachedGregMonthYear(gDate) {
  const key = gDate.getFullYear() * 12 + gDate.getMonth();
  let label = calGregMonthYearCache.get(key);
  if (label === undefined) {
    label = CAL_GREG_MONTH_YEAR_FMT.format(gDate);
    calGregMonthYearCache.set(key, label);
  }
  return label;
}
function getCachedGregMonth(gDate) {
  const key = gDate.getMonth();
  let label = calGregMonthCache.get(key);
  if (label === undefined) {
    label = CAL_GREG_MONTH_FMT.format(gDate);
    calGregMonthCache.set(key, label);
  }
  return label;
}
const calGridPool = new WeakMap();
const calGridListeners = new WeakSet();

const GLOBAL_SEARCH_PAGE_SIZE = 25;
const CAL_SEARCH_PAGE_SIZE = 20;

function getGlobalSearchMatches(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const q = normArSearch(query);
  const tokens = q ? q.split(" ") : [];
  const tf = temporalFilter || "all";
  const typeF = typeFilter || "all";
  const catF = categoryFilter || "all";
  const matches = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!isPublishablePractice(it)) continue;
    if (tf === "saved") {
      if (!isItemInAnyCollection(it.id)) continue;
    } else if (tf !== "all" && getItemTemporalCategory(it) !== tf) {
      continue;
    }
    if (typeF !== "all") {
      const itemType = typeof it.type === "string" ? it.type.trim() : "";
      if (itemType !== typeF) continue;
    }
    if (catF !== "all" && catF !== "الكل") {
      if (getCanonicalShelf(it) !== catF) continue;
    }
    if (tokens.length) {
      const hay = typeof it._sGlobal === "string"
        ? it._sGlobal
        : normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""}`);
      if (!matchesAllTokens(hay, tokens)) continue;
    }
    matches.push(it);
  }
  if (tokens.length) {
    matches.sort((a, b) => {
      const aTitle = typeof a._sTitle === "string" ? a._sTitle : normArSearch(a.title);
      const bTitle = typeof b._sTitle === "string" ? b._sTitle : normArSearch(b.title);
      return titleMatchRank(bTitle, tokens) - titleMatchRank(aTitle, tokens);
    });
  }
  return matches;
}


function resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const mode = options && options.mode === "prayer_times" ? "prayer_times" : "calendar";
  const dayCtx = { year: y, month: m, day: d, mLen, dow, gMonth, gDay };
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;
  return {
    mode,
    dayCtx,
    eveCtx: { year: y, month: m, day: d, mLen, dow: eveDow, gMonth, gDay }
  };
}

function matchesCalendarRuleOnDate(rule, m, d, mLen, dow, gMonth, gDay) {
  switch (rule.type) {
    case "hijri_date":
      if (m !== rule.month) return false;
      if (Array.isArray(rule.days)) return rule.days.includes(d);
      if (typeof rule.start_day === "number" && typeof rule.end_day === "number") {
        return d >= rule.start_day && d <= rule.end_day;
      }
      return false;
    case "hijri_month":
      return m === rule.month;
    case "hijri_last_day":
      return m === rule.month && d === mLen;
    case "hijri_monthly":
      if (Array.isArray(rule.days) && rule.days.includes(d)) return true;
      if (rule.last_day === true && d === mLen) return true;
      return false;
    case "weekday":
      return Array.isArray(rule.days_of_week) && rule.days_of_week.includes(dow);
    case "hijri_month_weekday":
      if (m !== rule.month || dow !== rule.day_of_week) return false;
      if (rule.occurrence != null) {
        return Math.floor((d - 1) / 7) + 1 === rule.occurrence;
      }
      return true;
    case "solar_date":
      if (gMonth !== rule.month) return false;
      return rule.day == null || gDay === rule.day;
    default:
      return false;
  }
}

function getCalendarRulePhaseFlags(rule, ew) {
  const ruleHasEveFlag = typeof rule.is_eve === "boolean" || typeof rule.include_eve === "boolean";
  const ewHasEveFlag = Boolean(ew && (typeof ew.is_eve === "boolean" || typeof ew.include_eve === "boolean"));
  let isEve = false;
  let includeEve = false;
  if (ruleHasEveFlag) {
    isEve = rule.is_eve === true;
    includeEve = rule.include_eve === true;
  } else if (ewHasEveFlag) {
    isEve = ew.is_eve === true;
    includeEve = ew.include_eve === true;
  } else if (ew && isNocturnalAnchor(ew.start_anchor)) {
    isEve = true;
  }
  return { isEve, includeEve };
}

function matchesCalendarRule(rule, m, d, mLen, dow, gMonth, gDay, options = {}) {
  return resolveCalendarRuleBuckets(rule, null, m, d, mLen, dow, gMonth, gDay, options).matched;
}

function matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (typeof spec.solar_month === "number") {
    if (gMonth !== spec.solar_month) return false;
    return spec.solar_day == null || gDay === spec.solar_day;
  }
  if (typeof spec.hijri_month === "number" && m !== spec.hijri_month) {
    return false;
  }
  if (Array.isArray(spec.weekdays)) {
    if (!spec.weekdays.includes(dow)) return false;
    if (typeof spec.weekday_occurrence === "number") {
      return Math.floor((d - 1) / 7) + 1 === spec.weekday_occurrence;
    }
    return true;
  }
  if (spec.all_month === true) return typeof spec.hijri_month === "number" && m === spec.hijri_month;
  if (spec.hijri_last_day === true) return d === mLen;
  if (typeof spec.hijri_day === "number") return d === spec.hijri_day;
  if (Array.isArray(spec.hijri_days)) return spec.hijri_days.includes(d);
  if (spec.hijri_day_range && typeof spec.hijri_day_range.start === "number" && typeof spec.hijri_day_range.end === "number") {
    return d >= spec.hijri_day_range.start && d <= spec.hijri_day_range.end;
  }
  return false;
}

function matchesExecutionWindowOnDate(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") {
    return Array.isArray(ew.weekdays) && ew.weekdays.includes(dow);
  }
  if (ew.recurrence === "monthly" || ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      for (let i = 0; i < ew.dates.length; i++) {
        if (matchesExecutionDateSpec(ew.dates[i], m, d, mLen, dow, gMonth, gDay)) return true;
      }
      return false;
    }
    return matchesExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function getExecutionWindowPhaseFlags(ew) {
  if (ew.recurrence === "weekly") {
    const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
    return { isEve: ewPhase === "night", includeEve: ewPhase === "both" };
  }
  if (ew.is_eve === true) return { isEve: true, includeEve: false };
  if (ew.include_eve === true) return { isEve: false, includeEve: true };
  if (ew.is_eve !== false && isNocturnalAnchor(ew.start_anchor)) {
    return { isEve: true, includeEve: false };
  }
  return { isEve: false, includeEve: false };
}

function matchesExecutionWindow(ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  return resolveExecutionWindowBuckets(ew, m, d, mLen, dow, gMonth, gDay, options).matched;
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
}

function resolveCalendarRuleBuckets(rule, ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!rule || typeof rule !== "object") return { matched: false, night: false, day: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(null, m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getCalendarRulePhaseFlags(rule, ew);

  if (isEve) {
    const mEve = matchesCalendarRuleOnDate(rule, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mEve, night: mEve, day: false };
  }
  if (includeEve) {
    const mDay = matchesCalendarRuleOnDate(rule, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
    const mEve = matchesCalendarRuleOnDate(rule, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mDay || mEve, night: mEve, day: mDay };
  }
  const mDay = matchesCalendarRuleOnDate(rule, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
  return { matched: mDay, night: false, day: mDay };
}

function resolveExecutionWindowBuckets(ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!ew || typeof ew !== "object") return { matched: false, night: false, day: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(null, m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);

  if (isEve) {
    const mEve = matchesExecutionWindowOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mEve, night: mEve, day: false };
  }
  if (includeEve) {
    const mDay = matchesExecutionWindowOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
    const mEve = matchesExecutionWindowOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);
    return { matched: mDay || mEve, night: mEve, day: mDay };
  }
  const mDay = matchesExecutionWindowOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
  return { matched: mDay, night: false, day: mDay };
}

function matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options = {}) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  const { mode, eveCtx } = resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options);
  const matchOpts = { mode, eveDow: eveCtx.dow };
  const nightItems = [];
  const dayItems = [];
  const nightSeen = new Set();
  const daySeen = new Set();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;

    let isNight = false;
    let isDay = false;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        const res = resolveCalendarRuleBuckets(schedRules[j], it.execution_window, m, d, mLen, dow, gMonth, gDay, matchOpts);
        if (res.matched) {
          if (res.night) isNight = true;
          if (res.day) isDay = true;
        }
      }
    } else if (it.execution_window) {
      const res = resolveExecutionWindowBuckets(it.execution_window, m, d, mLen, dow, gMonth, gDay, matchOpts);
      if (res.matched) {
        if (res.night) isNight = true;
        if (res.day) isDay = true;
      }
    } else if (Array.isArray(it.calendar_rules) && it.calendar_rules.length > 0) {
      for (let j = 0; j < it.calendar_rules.length; j++) {
        const res = resolveCalendarRuleBuckets(it.calendar_rules[j], null, m, d, mLen, dow, gMonth, gDay, matchOpts);
        if (res.matched) {
          if (res.night) isNight = true;
          if (res.day) isDay = true;
        }
      }
    }

    if (isNight && !nightSeen.has(it.id)) {
      nightSeen.add(it.id);
      nightItems.push(it);
    }
    if (isDay && !daySeen.has(it.id)) {
      daySeen.add(it.id);
      dayItems.push(it);
    }
  }

  const itemsUnion = [...nightItems];
  const occIds = new Set(nightSeen);
  for (let i = 0; i < dayItems.length; i++) {
    const it = dayItems[i];
    if (!occIds.has(it.id)) {
      occIds.add(it.id);
      itemsUnion.push(it);
    }
  }
  return { nightItems, dayItems, items: itemsUnion, occIds };
}

function matchDayItems(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options = {}) {
  return matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options).items;
}

function matchesDateSpecificCalendarRule(rule, ew, dayCtx, eveCtx) {
  let isDateSpecific = false;
  switch (rule.type) {
    case "hijri_date":
    case "hijri_last_day":
      isDateSpecific = true;
      break;
    case "hijri_month_weekday":
      isDateSpecific = rule.occurrence != null;
      break;
    case "solar_date":
      isDateSpecific = rule.day != null;
      break;
    case "hijri_monthly":
      isDateSpecific = Array.isArray(rule.days) && rule.days.includes(1);
      break;
    default:
      isDateSpecific = false;
  }
  if (!isDateSpecific) return false;
  const { isEve, includeEve } = getCalendarRulePhaseFlags(rule, ew);
  const checkCtx = (ctx) => {
    if (rule.type === "hijri_monthly") return ctx.day === 1 && Array.isArray(rule.days) && rule.days.includes(1);
    return matchesCalendarRuleOnDate(rule, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay);
  };
  if (isEve) return checkCtx(eveCtx);
  if (includeEve) return checkCtx(dayCtx) || checkCtx(eveCtx);
  return checkCtx(dayCtx);
}

function matchesDateSpecificExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (!spec || typeof spec !== "object") return false;
  if (spec.all_month === true) return false;
  if (typeof spec.solar_month === "number") {
    return typeof spec.solar_day === "number" && gMonth === spec.solar_month && gDay === spec.solar_day;
  }
  if (Array.isArray(spec.weekdays) && typeof spec.weekday_occurrence !== "number") {
    return false;
  }
  return matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay);
}

function matchesDateSpecificExecutionWindowOnDate(ew, ctx) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") return false;
  if (ew.recurrence === "monthly") {
    if (ctx.day !== 1) return false;
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay);
  }
  if (ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay));
    }
    return matchesDateSpecificExecutionDateSpec(ew, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay);
  }
  return false;
}

function matchesDateSpecificExecutionWindow(ew, dayCtx, eveCtx) {
  if (!ew || typeof ew !== "object" || ew.recurrence === "weekly") return false;
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);
  if (isEve) return matchesDateSpecificExecutionWindowOnDate(ew, eveCtx);
  if (includeEve) {
    return matchesDateSpecificExecutionWindowOnDate(ew, dayCtx) || matchesDateSpecificExecutionWindowOnDate(ew, eveCtx);
  }
  return matchesDateSpecificExecutionWindowOnDate(ew, dayCtx);
}

function hasDateSpecificOccasion(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap, options = {}) {
  const schedule = scheduleMap !== undefined
    ? scheduleMap
    : (typeof state !== "undefined" && state ? state.calendarSchedule : null);
  const { dayCtx, eveCtx } = resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.temporal === "أسبوعي / أيام الأسبوع") continue;
    const schedRules = schedule && Object.prototype.hasOwnProperty.call(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        if (matchesDateSpecificCalendarRule(schedRules[j], it.execution_window, dayCtx, eveCtx)) return true;
      }
      continue;
    }
    if (it.execution_window) {
      if (matchesDateSpecificExecutionWindow(it.execution_window, dayCtx, eveCtx)) return true;
      continue;
    }
    const rules = it.calendar_rules;
    if (!Array.isArray(rules) || rules.length === 0) continue;
    for (let j = 0; j < rules.length; j++) {
      if (matchesDateSpecificCalendarRule(rules[j], null, dayCtx, eveCtx)) return true;
    }
  }
  return false;
}

function getDayMatches(y, m, d) {
  const targetGreg = hijriToGregorian(y, m, d);
  const dow = targetGreg.getDay();
  const gMonth = targetGreg.getMonth() + 1;
  const gDay = targetGreg.getDate();
  const mLen = monthLen(y, m);
  const hijriOffsetKey = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;

  const cacheKey = `${y}-${m}-${d}-${mLen}-${dow}-${gMonth}-${gDay}|${hijriOffsetKey}|${state.hijriDayBuckets ? 1 : 0}`;
  const cached = dayMatchCache.get(cacheKey);
  if (cached) return cached;

  let eveItems = [];
  let dayItems = [];
  let items = [];

  if (
    state.hijriDayBuckets &&
    typeof lookupDayBucketIds === "function"
  ) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const { eveIds, dayIds } = lookupDayBucketIds(
      state.hijriDayBuckets, m, d, mLen, dow, gMonth, gDay, { mode: "calendar" }
    );
    const resolveIds = ids => {
      const out = [];
      for (let i = 0; i < ids.length; i++) {
        const it = byId.get(ids[i]);
        if (isPublishablePractice(it)) out.push(it);
      }
      return out.sort(comparePendingOrder);
    };
    eveItems = resolveIds(eveIds);
    dayItems = resolveIds(dayIds);
    const seen = new Set();
    for (const it of eveItems) {
      seen.add(it.id);
      items.push(it);
    }
    for (const it of dayItems) {
      if (!seen.has(it.id)) {
        seen.add(it.id);
        items.push(it);
      }
    }
    items.sort(comparePendingOrder);
  } else if (typeof matchOccasionsForDate === "function") {
    const publishable = state.data.filter(isPublishablePractice);
    const matched = matchOccasionsForDate(publishable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule, { mode: "calendar" });
    eveItems = matched.nightItems.slice().sort(comparePendingOrder);
    dayItems = matched.dayItems.slice().sort(comparePendingOrder);
    items = matched.items.slice().sort(comparePendingOrder);
  } else {
    const publishable = state.data.filter(isPublishablePractice);
    items = matchDayItems(publishable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule, { mode: "calendar" })
      .sort(comparePendingOrder);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ew = it.execution_window;
      const isEve = Boolean(ew && ew.is_eve === true);
      const includeEve = Boolean(ew && ew.include_eve === true);
      if (isEve) {
        eveItems.push(it);
      } else if (includeEve) {
        if (ew && ew.recurrence === "weekly" && Array.isArray(ew.weekdays)) {
          if (ew.weekdays.includes(dow)) {
            eveItems.push(it);
            dayItems.push(it);
          }
        } else {
          eveItems.push(it);
          dayItems.push(it);
        }
      } else {
        dayItems.push(it);
      }
    }
  }

  const entry = { items, eveItems, nightItems: eveItems, dayItems, occIds: new Set(items.map(x => x.id)) };
  dayMatchCache.set(cacheKey, entry);
  return entry;
}

function renderCalendar() {
  const grid = $("#calGrid");
  if (!grid) return;
  const { year, month } = state.viewHijri;
  const monthTitle = $("#calMonthTitle");
  if (monthTitle) monthTitle.textContent = `${HIJRI_MONTHS[month - 1]} ${year}`;

  let pool = calGridPool.get(grid);
  if (!pool || pool.headers[0]?.parentNode !== grid) {
    grid.textContent = "";
    const frag = document.createDocumentFragment();
    const headers = [];
    for (let i = 0; i < DOW_NAMES.length; i++) {
      const el = document.createElement("div");
      el.className = "cal-dow";
      el.textContent = DOW_NAMES[i];
      headers.push(el);
      frag.appendChild(el);
    }
    const spacers = [];
    for (let i = 0; i < 6; i++) {
      const empty = document.createElement("div");
      empty.className = "cal-cell empty";
      empty.setAttribute("aria-hidden", "true");
      empty.hidden = true;
      spacers.push(empty);
      frag.appendChild(empty);
    }
    const cells = [];
    for (let d = 1; d <= 30; d++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cal-cell sl";
      cell.setAttribute("aria-pressed", "false");
      cell.dataset.day = String(d);

      const occDot = document.createElement("span");
      occDot.className = "occ-dot";
      occDot.setAttribute("aria-hidden", "true");
      occDot.hidden = true;

      const hNum = document.createElement("span");
      hNum.className = "h-num";
      hNum.textContent = String(d);

      const gNum = document.createElement("span");
      gNum.className = "g-num";

      const prog = document.createElement("span");
      prog.className = "cal-prog";
      prog.hidden = true;
      const progDot = document.createElement("span");
      progDot.className = "cal-dot";
      progDot.setAttribute("aria-hidden", "true");
      const progCnt = document.createElement("span");
      progCnt.className = "cal-cnt";
      prog.append(progDot, progCnt);

      cell.append(occDot, hNum, document.createTextNode(" "), gNum, document.createTextNode(" "), prog);
      cells.push({ cell, occDot, hNum, gNum, prog, progCnt });
      frag.appendChild(cell);
    }
    grid.appendChild(frag);
    pool = { headers, spacers, cells };
    calGridPool.set(grid, pool);

    if (!calGridListeners.has(grid)) {
      calGridListeners.add(grid);
      grid.addEventListener("click", event => {
        const target = event.target instanceof Element ? event.target.closest("button.cal-cell.sl") : null;
        if (!target || !grid.contains(target) || target.hidden) return;
        const day = Number(target.dataset.day);
        if (!Number.isInteger(day) || day < 1 || day > 30) return;
        const { year: viewYear, month: viewMonth } = state.viewHijri;
        debouncedRenderDayOccasions.cancel();
        state.selectedDay = { year: viewYear, month: viewMonth, day };
        state.calSearchLimit = 20;
        const prev = grid.querySelector(".cal-cell.selected");
        if (prev && prev !== target) {
          prev.classList.remove("selected");
          prev.setAttribute("aria-pressed", "false");
        }
        target.classList.add("selected");
        target.setAttribute("aria-pressed", "true");
        renderDayOccasions();
      });
    }
  }

  const firstGreg = hijriToGregorian(year, month, 1);
  const startDow = firstGreg.getDay();

  for (let i = 0; i < 6; i++) {
    pool.spacers[i].hidden = i >= startDow;
  }

  const len = monthLen(year, month);
  const gregSpanEl = $("#calGregSpan");
  if (gregSpanEl) {
    const lastGreg = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (len - 1));
    const sameYear = firstGreg.getFullYear() === lastGreg.getFullYear();
    const sameMonth = sameYear && firstGreg.getMonth() === lastGreg.getMonth();
    gregSpanEl.textContent = sameMonth
      ? getCachedGregMonthYear(firstGreg)
      : (sameYear
        ? `${getCachedGregMonth(firstGreg)} / ${getCachedGregMonthYear(lastGreg)}`
        : `${getCachedGregMonthYear(firstGreg)} / ${getCachedGregMonthYear(lastGreg)}`);
  }
  const useBucketsForDots = Boolean(
    state.hijriDayBuckets &&
    typeof hasDateSpecificOccasionFromBuckets === "function"
  );
  const publishable = (state.dataLoaded && !useBucketsForDots) ? state.data.filter(isPublishablePractice) : [];
  for (let d = 1; d <= len; d++) {
    const gDate = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
    const gNumText = `${gDate.getDate()}/${gDate.getMonth() + 1}`;
    const gLabel = CAL_GREG_USES_LATN
      ? `${gDate.getDate()} ${getCachedGregMonthYear(gDate)}`
      : CAL_GREG_FMT.format(gDate);
    const isToday = year === state.hijri.year && month === state.hijri.month && d === state.hijri.day;
    const isSel = Boolean(state.selectedDay && year === state.selectedDay.year && month === state.selectedDay.month && d === state.selectedDay.day);
    const dateKey = getHijriDateKey({ year, month, day: d });
    const completedCount = getDateCompletedCount(dateKey, true);
    const hasOccasion = state.dataLoaded && (useBucketsForDots
      ? hasDateSpecificOccasionFromBuckets(
        state.hijriDayBuckets, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), { mode: "calendar" }
      )
      : (publishable.length > 0 && hasDateSpecificOccasion(
        publishable, year, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), state.calendarSchedule, { mode: "calendar" }
      )));

    const slot = pool.cells[d - 1];
    const { cell, occDot, gNum, prog, progCnt } = slot;
    cell.hidden = false;
    cell.className = "cal-cell sl" + (isToday ? " today" : "") + (isSel ? " selected" : "") + (hasOccasion ? " has-occasion" : "") + (completedCount > 0 ? " has-progress" : "");
    cell.setAttribute("aria-pressed", String(isSel));
    if (isToday) cell.setAttribute("aria-current", "date");
    else cell.removeAttribute("aria-current");
    cell.dataset.dateKey = dateKey;
    cell.dataset.day = String(d);

    const visibleParts = [String(d), gNumText];
    if (completedCount > 0) visibleParts.push(String(completedCount));
    const labelParts = [`${DOW_NAMES[gDate.getDay()]} ${d} ${HIJRI_MONTHS[month - 1]} ${year}`, gLabel];
    if (isToday) labelParts.push("اليوم");
    if (hasOccasion) labelParts.push("مناسبة خاصة");
    if (completedCount > 0) labelParts.push(`${completedCount} عمل مكتمل`);
    cell.setAttribute("aria-label", buildAccessibleButtonLabel(visibleParts, labelParts.join("، ")));

    occDot.hidden = !hasOccasion;
    gNum.textContent = gNumText;
    if (completedCount > 0) {
      prog.hidden = false;
      prog.title = `أعمال مكتملة: ${completedCount}`;
      progCnt.textContent = String(completedCount);
    } else {
      prog.hidden = true;
      prog.removeAttribute("title");
      progCnt.textContent = "";
    }
  }
  for (let d = len + 1; d <= 30; d++) {
    const { cell, occDot, prog, progCnt } = pool.cells[d - 1];
    cell.hidden = true;
    cell.className = "cal-cell sl";
    cell.setAttribute("aria-pressed", "false");
    cell.removeAttribute("aria-current");
    cell.removeAttribute("aria-label");
    delete cell.dataset.dateKey;
    occDot.hidden = true;
    prog.hidden = true;
    prog.removeAttribute("title");
    progCnt.textContent = "";
  }
}

function renderDayOccasions() {
  const box = $("#dayOccList");
  if (!box) return;
  const { year, month, day } = state.selectedDay;
  const isToday = year === state.hijri.year && month === state.hijri.month && day === state.hijri.day;
  const titleEl = $("#dayOccTitle");
  const metaEl = $("#calSearchMeta");
  const baseTitle = `أعمال ومناسبات ${day} ${HIJRI_MONTHS[month - 1]} ${year}`;
  if (titleEl) titleEl.textContent = baseTitle;
  const loadMoreBtn = $("#loadMoreCalBtn");
  if (!state.dataLoaded) {
    if (metaEl) metaEl.hidden = true;
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(box);
    return;
  }
  const { items: occs, eveItems = [], dayItems = [], occIds } = getDayMatches(year, month, day);
  const q = normArSearch(state.calSearch);
  box.innerHTML = "";

  if (!q) {
    if (metaEl) metaEl.hidden = true;
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    if (!occs.length) {
      box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد مناسبة سنوية مقيدة لهذا اليوم.</p>`;
      return;
    }
    let nightItems;
    let groupedDayItems;
    if (state.hijriDayBuckets || eveItems.length || dayItems.length) {
      nightItems = eveItems;
      groupedDayItems = dayItems;
    } else {
      const partitioned = typeof partitionNocturnalItems === "function"
        ? partitionNocturnalItems(occs)
        : (typeof WorshipSchedule !== "undefined" && WorshipSchedule && typeof WorshipSchedule.partitionNocturnalItems === "function"
          ? WorshipSchedule.partitionNocturnalItems(occs)
          : { nightItems: eveItems, dayItems });
      nightItems = partitioned.nightItems;
      groupedDayItems = partitioned.dayItems;
    }
    if (!nightItems.length) {
      groupedDayItems.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
      return;
    }
    const appendGroup = (groupKey, iconId, label, items) => {
      if (!items.length) return;
      const head = document.createElement("div");
      head.className = `cal-occ-group-head cal-occ-group-${groupKey}`;
      head.dataset.occGroup = groupKey;
      head.dataset.occSection = groupKey;
      head.setAttribute("role", "heading");
      head.setAttribute("aria-level", "4");
      head.innerHTML = `<span class="cal-occ-group-label"><svg class="ms s16" aria-hidden="true"><use href="#${iconId}"/></svg><span>${label}</span></span><span class="cal-occ-group-count">${items.length}</span>`;
      box.appendChild(head);
      items.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
    };
    appendGroup("night", "ic-nights_stay", "أعمال الليلة (تبدأ من غروب اليوم السابق)", nightItems);
    appendGroup("day", "ic-wb_sunny", "أعمال النهار", groupedDayItems);
    return;
  }

  const tokens = q.split(" ");
  const matches = state.data
    .filter(it => isPublishablePractice(it) && matchesAllTokens(it._sCal, tokens))
    .sort((a, b) => comparePendingOrder(a, b) || (titleMatchRank(b._sTitle, tokens) - titleMatchRank(a._sTitle, tokens)));
  const inDay = matches.filter(it => occIds.has(it.id));
  const allNotInDay = matches.filter(it => !occIds.has(it.id));
  const limit = Number.isFinite(state.calSearchLimit) && state.calSearchLimit > 0 ? state.calSearchLimit : CAL_SEARCH_PAGE_SIZE;
  const notInDay = allNotInDay.slice(0, limit);
  const totalMatches = inDay.length + allNotInDay.length;
  const shownCount = inDay.length + notInDay.length;
  if (titleEl) titleEl.textContent = `نتائج البحث (${totalMatches})`;

  if (!totalMatches) {
    if (metaEl) {
      metaEl.textContent = "0 نتيجة";
      metaEl.hidden = false;
    }
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    box.innerHTML = `<p style="font:400 12px/18px var(--f);color:var(--c-on-surface-variant);grid-column:1/-1">لا توجد نتائج مطابقة.</p>`;
    announceStatus("لا توجد نتائج مطابقة في التقويم");
    return;
  }
  inDay.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
  notInDay.forEach(it => box.appendChild(createLibCard(it, true, false, state.selectedDay)));
  if (metaEl) {
    metaEl.textContent = shownCount < totalMatches
      ? `عرض ${shownCount} من ${totalMatches} نتيجة`
      : `${totalMatches} نتيجة`;
    metaEl.hidden = false;
  }
  if (loadMoreBtn) {
    const remaining = allNotInDay.length - notInDay.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${remaining})`;
      loadMoreBtn.hidden = false;
    } else {
      loadMoreBtn.hidden = true;
    }
  }
  announceStatus(`تم العثور على ${totalMatches} نتيجة في التقويم`);
}

const debouncedRenderDayOccasions = debounce(renderDayOccasions, 150);

if ($("#loadMoreCalBtn")) {
  $("#loadMoreCalBtn").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    const current = Number.isFinite(state.calSearchLimit) && state.calSearchLimit > 0 ? state.calSearchLimit : CAL_SEARCH_PAGE_SIZE;
    state.calSearchLimit = current + CAL_SEARCH_PAGE_SIZE;
    renderDayOccasions();
  };
}

if ($("#calPrev")) {
  $("#calPrev").onclick = () => {
    let { year, month } = state.viewHijri;
    month--; if (month < 1) { month = 12; year--; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calNext")) {
  $("#calNext").onclick = () => {
    let { year, month } = state.viewHijri;
    month++; if (month > 12) { month = 1; year++; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calTodayBtn")) {
  $("#calTodayBtn").onclick = () => {
    debouncedRenderDayOccasions.cancel();
    syncHijriRollover();
    state.viewHijri = { ...state.hijri };
    state.selectedDay = { ...state.hijri };
    state.calSearchLimit = 20;
    renderCalendar();
    renderDayOccasions();
  };
}

/* Search Categories (Sidebar + Multi-Facet Filter Sheet) */
function getSearchCategories() {
  const counts = new Map();
  let total = 0;
  let savedCount = 0;
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isPublishablePractice(it)) continue;
    total++;
    if (isItemInAnyCollection(it.id)) savedCount++;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  }
  const sorted = Array.from(counts.entries())
    .sort((a, b) => {
      const pa = CANONICAL_SHELF_ORDER.indexOf(a[0]);
      const pb = CANONICAL_SHELF_ORDER.indexOf(b[0]);
      if (pa !== -1 && pb !== -1) return pa - pb;
      if (pa !== -1) return -1;
      if (pb !== -1) return 1;
      return b[1] - a[1] || a[0].localeCompare(b[0], "ar");
    })
    .map(([tag, count]) => ({ tag, count }));
  return [
    { tag: "الكل", value: "all", count: total },
    { tag: "محفوظاتي", value: "saved", count: savedCount, isSaved: true },
    ...sorted.map(({ tag, count }) => ({ tag, value: tag, count }))
  ];
}

function getSearchTypesWithLiveCounts(selectedCategory = state.globalSearchCategory || "all") {
  const baseTotals = new Map();
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isPublishablePractice(it)) continue;
    const t = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    baseTotals.set(t, (baseTotals.get(t) || 0) + 1);
  }
  const effectiveTemporal = selectedCategory === "saved" ? "saved" : (state.globalSearchTemporal || "all");
  const effectiveCat = selectedCategory === "saved" ? "all" : selectedCategory;
  const matching = getGlobalSearchMatches(state.globalSearch, effectiveTemporal, "all", effectiveCat);
  const liveCounts = new Map();
  for (let i = 0; i < matching.length; i++) {
    const it = matching[i];
    const t = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    liveCounts.set(t, (liveCounts.get(t) || 0) + 1);
  }
  const orderedTypes = Array.from(baseTotals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type]) => ({ type, count: liveCounts.get(type) || 0 }));
  return [{ type: "all", label: "الكل", count: matching.length }, ...orderedTypes.map(x => ({ type: x.type, label: x.type, count: x.count }))];
}

function getSearchCategoriesWithLiveCounts(selectedType = state.globalSearchType || "all") {
  const baseCats = getSearchCategories();
  const baseTemporal = state.globalSearchTemporal === "saved" ? "all" : (state.globalSearchTemporal || "all");
  const matching = getGlobalSearchMatches(state.globalSearch, baseTemporal, selectedType, "all");
  const liveCounts = new Map();
  for (let i = 0; i < matching.length; i++) {
    const shelf = getCanonicalShelf(matching[i]);
    liveCounts.set(shelf, (liveCounts.get(shelf) || 0) + 1);
  }
  const savedMatching = getGlobalSearchMatches(state.globalSearch, "saved", selectedType, "all");
  return baseCats.map(entry => {
    if (entry.value === "all") return { ...entry, count: matching.length };
    if (entry.isSaved) return { ...entry, count: savedMatching.length };
    return { ...entry, count: liveCounts.get(entry.value) || 0 };
  });
}

function selectSearchCategory(value, fromMobileModal = false) {
  debouncedRenderGlobalSearch.cancel();
  if (value === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else if (value === "all" || value === "الكل") {
    state.globalSearchCategory = "all";
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  } else {
    state.globalSearchCategory = value;
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  renderSearchCategories();
  renderGlobalSearchResults({ announce: true });
  if (fromMobileModal) closeCatModal(true);
}

let filterSheetDraft = { type: "all", category: "all" };

function buildCategoryButton({ tag, value, count, isSaved }, fromMobileModal) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  const isSavedActive = state.globalSearchTemporal === "saved";
  const activeCat = state.globalSearchCategory || "all";
  const active = isSaved
    ? isSavedActive
    : (value === "all" ? (!isSavedActive && activeCat === "all") : (!isSavedActive && activeCat === value));
  b.setAttribute("aria-pressed", String(active));
  const iconHtml = isSaved
    ? ic(active ? "bookmark-fill" : "bookmark", "s16")
    : ic("check", "s16 cat-item-check");
  b.innerHTML = `
    <span class="cat-item-label">
      ${iconHtml}
      <span class="cat-item-text">${tag}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectSearchCategory(value, fromMobileModal);
  return b;
}

function renderSearchFilterToolbar() {
  const activeType = state.globalSearchType || "all";
  const activeCat = state.globalSearchCategory || "all";
  const activeTemporal = state.globalSearchTemporal || "all";
  const activeFilters = [];
  if (activeTemporal === "saved") {
    activeFilters.push({ facet: "temporal", label: "محفوظاتي", ariaLabel: "إزالة تصفية محفوظاتي" });
  }
  if (activeType !== "all") {
    activeFilters.push({ facet: "type", label: activeType, ariaLabel: `إزالة تصفية النوع: ${activeType}` });
  }
  if (activeCat !== "all" && activeCat !== "الكل") {
    activeFilters.push({ facet: "category", label: activeCat, ariaLabel: `إزالة تصفية التصنيف: ${activeCat}` });
  }

  const badgeEl = $("#searchFilterCountBadge");
  if (badgeEl) {
    badgeEl.textContent = String(activeFilters.length);
    badgeEl.hidden = activeFilters.length === 0;
  }

  const pillsEl = $("#searchActivePills");
  if (pillsEl) {
    pillsEl.innerHTML = "";
    if (!activeFilters.length) {
      const summary = document.createElement("span");
      summary.className = "ofb-empty-label";
      summary.textContent = "جميع الأعمال";
      pillsEl.appendChild(summary);
    } else {
      activeFilters.forEach(({ facet, label, ariaLabel }) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ofb-pill sl";
        pill.dataset.facet = facet;
        pill.dataset.value = label;
        pill.setAttribute("aria-label", ariaLabel);
        pill.innerHTML = `<span>${label}</span>${ic("close", "s14")}`;
        pill.onclick = () => {
          if (facet === "type") state.globalSearchType = "all";
          else if (facet === "category") state.globalSearchCategory = "all";
          else if (facet === "temporal") state.globalSearchTemporal = "all";
          state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
          renderSearchCategories();
          renderGlobalSearchResults({ announce: true });
          const nextPill = pillsEl.querySelector && pillsEl.querySelector(".ofb-pill");
          const focusTarget = nextPill || $("#openCatsBtn");
          if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
          announceStatus(ariaLabel);
        };
        pillsEl.appendChild(pill);
      });
    }
  }
}

function renderSearchCategories() {
  renderSearchFilterToolbar();
  const desktopList = $("#desktopCatList");
  const desktopTotal = $("#desktopCatsTotal");
  if (!state.dataLoaded) return;
  const cats = getSearchCategories();
  if (desktopList) {
    desktopList.innerHTML = "";
    cats.forEach(entry => desktopList.appendChild(buildCategoryButton(entry, false)));
  }
  if (desktopTotal) {
    const shelfCount = Math.max(0, cats.length - 2);
    desktopTotal.textContent = `${shelfCount} تصنيف`;
  }
  const catRoot = $("#catModalRoot");
  if (catRoot && !catRoot.hidden) {
    renderFilterSheetOptions();
  }
}

function buildFilterSheetOption({ label, count, active, disabled, iconName, facet, value, onSelect }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "filter-opt sl";
  b.dataset.facet = facet;
  b.dataset.value = value;
  b.setAttribute("aria-pressed", String(active));
  if (disabled) {
    b.disabled = true;
    b.setAttribute("aria-disabled", "true");
  }
  const iconHtml = iconName ? ic(iconName, "s16") : "";
  b.innerHTML = `${iconHtml}<span class="filter-opt-text">${label}</span><span class="filter-opt-count">${count}</span>`;
  b.onclick = onSelect;
  return b;
}

function renderFilterSheetOptions() {
  const typeList = $("#filterTypeList");
  const occList = $("#mobileCatList");
  const types = getSearchTypesWithLiveCounts(filterSheetDraft.category);
  const cats = getSearchCategoriesWithLiveCounts(filterSheetDraft.type);

  if (typeList) {
    typeList.innerHTML = "";
    types.forEach(({ type, label, count }) => {
      const active = filterSheetDraft.type === type;
      const disabled = type !== "all" && !active && count === 0;
      typeList.appendChild(buildFilterSheetOption({
        label,
        count,
        active,
        disabled,
        iconName: active ? "check" : "",
        facet: "type",
        value: type,
        onSelect: () => {
          filterSheetDraft.type = type;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  if (occList) {
    occList.innerHTML = "";
    cats.forEach(({ tag, value, count, isSaved }) => {
      const active = filterSheetDraft.category === value;
      const disabled = value !== "all" && !isSaved && !active && count === 0;
      const iconName = isSaved
        ? (active ? "bookmark-fill" : "bookmark")
        : (active ? "check" : "");
      occList.appendChild(buildFilterSheetOption({
        label: tag,
        count,
        active,
        disabled,
        iconName,
        facet: "category",
        value,
        onSelect: () => {
          filterSheetDraft.category = value;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  const draftTemporal = filterSheetDraft.category === "saved"
    ? "saved"
    : (state.globalSearchTemporal === "saved" ? "all" : (state.globalSearchTemporal || "all"));
  const draftCat = filterSheetDraft.category === "saved" ? "all" : filterSheetDraft.category;
  const combinedCount = getGlobalSearchMatches(
    state.globalSearch,
    draftTemporal,
    filterSheetDraft.type,
    draftCat
  ).length;
  const applyBtn = $("#filterApplyBtn");
  if (applyBtn) {
    applyBtn.textContent = `عرض النتائج (${combinedCount})`;
  }
  const resetBtn = $("#filterResetBtn");
  if (resetBtn) {
    resetBtn.disabled = filterSheetDraft.type === "all" && filterSheetDraft.category === "all";
  }
}

function applyFilterSheet() {
  debouncedRenderGlobalSearch.cancel();
  state.globalSearchType = filterSheetDraft.type || "all";
  if (filterSheetDraft.category === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else {
    state.globalSearchCategory = filterSheetDraft.category || "all";
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  renderSearchCategories();
  renderGlobalSearchResults({ announce: true });
  closeCatModal(true);
  announceStatus("تم تطبيق فلاتر البحث");
}

// @stitch-chunk-end

function openCatModal() {
  closeHeaderPopovers();
  dismissToast();
  filterSheetDraft = {
    type: state.globalSearchType || "all",
    category: state.globalSearchTemporal === "saved" ? "saved" : (state.globalSearchCategory || "all")
  };
  renderFilterSheetOptions();
  const root = $("#catModalRoot");
  if (!root) return;
  if (root.hidden) {
    catModalTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : $("#openCatsBtn");
  }
  setBackgroundInert(true);
  root.hidden = false;
  const activeBtn = $("#filterTypeList .filter-opt[aria-pressed='true']") || $("#mobileCatList .filter-opt[aria-pressed='true']") || $("#catDlgCloseBtn") || $("#catModalDialog");
  if (activeBtn) activeBtn.focus();
}

function closeCatModal(restoreFocus = true) {
  const root = $("#catModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = catModalTriggerEl || $("#openCatsBtn");
  catModalTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#openCatsBtn")) $("#openCatsBtn").onclick = openCatModal;
if ($("#catDlgCloseBtn")) $("#catDlgCloseBtn").onclick = () => closeCatModal(true);
if ($("#catModalScrim")) $("#catModalScrim").onclick = () => closeCatModal(true);
if ($("#filterResetBtn")) {
  $("#filterResetBtn").onclick = () => {
    filterSheetDraft = { type: "all", category: "all" };
    renderFilterSheetOptions();
  };
}
if ($("#filterApplyBtn")) {
  $("#filterApplyBtn").onclick = () => applyFilterSheet();
}

const MAFATIH_RECENT_SEARCHES_KEY = "mafatih_recent_searches_v1";
const MAX_RECENT_SEARCHES = 8;
const BODY_SEARCH_CHUNK_SIZE = 120;
let bodySearchScanToken = 0;
let activeBodyMatchesById = new Map();
let activeBodyScanQueryNorm = "";
let activeBodyScanComplete = false;

function loadRecentSearches() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return [];
    const raw = localStorage.getItem(MAFATIH_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < parsed.length; i++) {
      const q = typeof parsed[i] === "string" ? parsed[i].trim() : "";
      const norm = normArSearch(q);
      if (!q || !norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(q);
      if (out.length >= MAX_RECENT_SEARCHES) break;
    }
    return out;
  } catch {
    return [];
  }
}

function saveRecentSearches(list) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return false;
    localStorage.setItem(MAFATIH_RECENT_SEARCHES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function addRecentSearch(query) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  const norm = normArSearch(trimmed);
  if (!trimmed || !norm) return state.recentSearches || [];
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = [trimmed, ...prev.filter(item => normArSearch(item) !== norm)].slice(0, MAX_RECENT_SEARCHES);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  return next;
}

function removeRecentSearch(query) {
  const norm = normArSearch(query);
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = prev.filter(item => normArSearch(item) !== norm);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  if (!next.length) hideRecentQueriesTray();
  if (typeof announceStatus === "function") {
    announceStatus(`تمت إزالة «${String(query || "").trim()}» من عمليات البحث الأخيرة`);
  }
  return next;
}

function clearAllRecentSearches() {
  state.recentSearches = [];
  saveRecentSearches([]);
  renderRecentQueriesTray();
  hideRecentQueriesTray();
  const inp = $("#globalSearchInput");
  if (inp && typeof inp.focus === "function") inp.focus();
  if (typeof announceStatus === "function") {
    announceStatus("تم مسح جميع عمليات البحث الأخيرة");
  }
}

function runRecentGlobalSearch(query) {
  const value = String(query || "").trim();
  if (!value) return;
  debouncedRenderGlobalSearch.cancel();
  state.globalSearch = value;
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  const inp = $("#globalSearchInput");
  if (inp) inp.value = value;
  if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
  addRecentSearch(value);
  hideRecentQueriesTray();
  renderGlobalSearchResults({ announce: true });
}

function renderRecentQueriesTray() {
  const listEl = $("#recentQueriesList");
  const tray = $("#recentQueriesTray");
  if (!listEl || !tray) return;
  const items = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  listEl.innerHTML = "";
  if (!items.length) {
    tray.hidden = true;
    return;
  }
  items.forEach(q => {
    const row = document.createElement("div");
    row.className = "recent-query-item";
    row.setAttribute("role", "listitem");

    const chipBtn = document.createElement("button");
    chipBtn.type = "button";
    chipBtn.className = "recent-query-chip sl";
    chipBtn.dataset.query = q;
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;
    chipBtn.onclick = () => runRecentGlobalSearch(q);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-query-remove sl";
    removeBtn.setAttribute("aria-label", `إزالة ${q} من البحث الأخير`);
    removeBtn.innerHTML = ic("close", "s14");
    removeBtn.onclick = e => {
      e.stopPropagation();
      removeRecentSearch(q);
    };

    row.appendChild(chipBtn);
    row.appendChild(removeBtn);
    listEl.appendChild(row);
  });
}

function showRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (!tray) return;
  const hasRecents = Array.isArray(state.recentSearches) && state.recentSearches.length > 0;
  const hasQuery = Boolean(normArSearch(state.globalSearch));
  if (hasRecents && !hasQuery) {
    renderRecentQueriesTray();
    tray.hidden = false;
  } else {
    tray.hidden = true;
  }
}

function hideRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (tray) tray.hidden = true;
}

function extractDetailBodyText(detail) {
  if (!detail || typeof detail !== "object") return "";
  const parts = [];
  if (hasArabicText(detail)) {
    parts.push(detail.arabic_text.trim());
  } else if (Array.isArray(detail.arabic_text)) {
    detail.arabic_text.forEach(seg => {
      if (hasValidArabicString(seg)) parts.push(seg.trim());
    });
  }
  if (typeof detail.guide === "string" && detail.guide.trim()) {
    parts.push(detail.guide.trim());
  }
  if (Array.isArray(detail.steps)) {
    detail.steps.forEach(st => {
      if (typeof st === "string" && st.trim()) parts.push(st.trim());
      else if (st && typeof st === "object") {
        if (typeof st.title === "string" && st.title.trim()) parts.push(st.title.trim());
        if (typeof st.text === "string" && st.text.trim()) parts.push(st.text.trim());
        if (hasValidArabicString(st.arabic_text)) parts.push(st.arabic_text.trim());
      }
    });
  }
  return parts.join(" ");
}

function extractHighlightedSnippet(rawText, tokens, maxLen = 140) {
  const src = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!src) return "";
  const normChars = [];
  const normToRaw = [];
  let prevSpace = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    let mapped = ch;
    if (/[أإآٱ]/.test(ch)) mapped = "ا";
    else if (/[ىی]/.test(ch)) mapped = "ي";
    else if (ch === "ک") mapped = "ك";
    else if (ch === "ة") mapped = "ه";
    else mapped = ch.toLowerCase();
    if (/\s/.test(mapped)) {
      if (prevSpace || normChars.length === 0) continue;
      prevSpace = true;
      normChars.push(" ");
      normToRaw.push(i);
    } else {
      prevSpace = false;
      normChars.push(mapped);
      normToRaw.push(i);
    }
  }
  const normStr = normChars.join("");
  const fullPhrase = Array.isArray(tokens) ? tokens.join(" ").trim() : "";
  let matchIdx = fullPhrase ? normStr.indexOf(fullPhrase) : -1;
  let matchLen = fullPhrase.length;
  if (matchIdx === -1 && Array.isArray(tokens)) {
    for (let i = 0; i < tokens.length; i++) {
      const idx = normStr.indexOf(tokens[i]);
      if (idx !== -1) {
        matchIdx = idx;
        matchLen = tokens[i].length;
        break;
      }
    }
  }
  if (matchIdx === -1) {
    const fallback = src.length > maxLen ? `${src.slice(0, maxLen).trim()}…` : src;
    return escapeHtml(fallback);
  }
  const rawMatchStart = normToRaw[matchIdx];
  const lastNormIdx = Math.min(normToRaw.length - 1, matchIdx + Math.max(1, matchLen) - 1);
  let rawMatchEnd = normToRaw[lastNormIdx] + 1;
  while (rawMatchEnd < src.length && /[\u064B-\u065F\u0670\u0640]/.test(src[rawMatchEnd])) {
    rawMatchEnd++;
  }
  const contextPad = Math.max(24, Math.floor((maxLen - (rawMatchEnd - rawMatchStart)) / 2));
  let winStart = Math.max(0, rawMatchStart - contextPad);
  let winEnd = Math.min(src.length, rawMatchEnd + contextPad);
  if (winStart > 0) {
    const sp = src.indexOf(" ", winStart);
    if (sp !== -1 && sp < rawMatchStart) winStart = sp + 1;
  }
  if (winEnd < src.length) {
    const sp = src.lastIndexOf(" ", winEnd);
    if (sp > rawMatchEnd) winEnd = sp;
  }
  const prefix = winStart > 0 ? "…" : "";
  const suffix = winEnd < src.length ? "…" : "";
  const before = escapeHtml(src.slice(winStart, rawMatchStart));
  const hit = escapeHtml(src.slice(rawMatchStart, rawMatchEnd));
  const after = escapeHtml(src.slice(rawMatchEnd, winEnd));
  return `${prefix}${before}<mark class="search-hl">${hit}</mark>${after}${suffix}`;
}

function scheduleIdleSlice(cb) {
  if (typeof requestIdleCallback === "function") {
    return requestIdleCallback(() => cb(), { timeout: 60 });
  }
  return setTimeout(cb, 0);
}

async function scanCachedDetailsForBodyMatches(tokens, metaMatchedIds, scanToken, onProgress) {
  const byId = new Map();
  if (Array.isArray(state.data)) {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (isPublishablePractice(it)) byId.set(String(it.id), it);
    }
  }
  const candidateKeySet = new Set();
  if (typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.keys === "function") {
    for (const k of itemDetailCache.keys()) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  }
  const idbKeys = typeof readCachedDetailKeysFromIdb === "function"
    ? await readCachedDetailKeysFromIdb()
    : [];
  if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
  for (let i = 0; i < idbKeys.length; i++) {
    const sk = String(idbKeys[i]);
    if (byId.has(sk)) candidateKeySet.add(sk);
  }
  if (typeof bodySearchIndexCache !== "undefined" && bodySearchIndexCache && typeof bodySearchIndexCache.keys === "function") {
    for (const k of bodySearchIndexCache.keys()) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  }
  const candidateKeys = Array.from(candidateKeySet);
  const totalCached = candidateKeys.length;
  const matches = new Map();
  if (!totalCached) {
    if (typeof onProgress === "function") onProgress({ done: true, scanned: 0, total: 0, matches });
    return { cancelled: false, totalScanned: 0, matches };
  }

  const hasBodyIndexCache = typeof bodySearchIndexCache !== "undefined" && bodySearchIndexCache && typeof bodySearchIndexCache.get === "function";
  const hasItemDetailCache = typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.get === "function";

  let cursor = 0;
  while (cursor < totalCached) {
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    const batch = candidateKeys.slice(cursor, cursor + BODY_SEARCH_CHUNK_SIZE);
    const missingKeys = [];
    const memDetails = new Map();
    for (let i = 0; i < batch.length; i++) {
      const key = batch[i];
      const it = byId.get(key);
      if (!it) continue;
      if (hasBodyIndexCache && bodySearchIndexCache.has(key)) continue;
      let detail = null;
      if (hasItemDetailCache) {
        detail = itemDetailCache.get(it.id) || itemDetailCache.get(Number(key)) || itemDetailCache.get(key) || null;
      }
      if (detail) {
        memDetails.set(key, detail);
      } else {
        missingKeys.push(key);
      }
    }

    let idbDetails = null;
    if (missingKeys.length > 0 && typeof readDetailsBatchFromIdb === "function") {
      idbDetails = await readDetailsBatchFromIdb(missingKeys);
      if (scanToken !== bodySearchScanToken) {
        return { cancelled: true, totalScanned: cursor, matches };
      }
    }

    let foundNew = false;
    for (let i = 0; i < batch.length; i++) {
      const key = batch[i];
      const it = byId.get(key);
      if (!it) continue;
      let indexed = hasBodyIndexCache ? bodySearchIndexCache.get(key) : null;
      if (!indexed) {
        const detail = memDetails.get(key) || (idbDetails ? idbDetails.get(key) : null) || null;
        if (!detail) continue;
        const rawBody = extractDetailBodyText(detail);
        const normBody = rawBody ? normArSearch(rawBody) : "";
        indexed = { rawBody, normBody };
        if (hasBodyIndexCache) {
          bodySearchIndexCache.set(key, indexed);
        }
      }
      if (!indexed.rawBody) continue;
      if (!matchesAllTokens(indexed.normBody, tokens)) continue;
      matches.set(it.id, {
        item: it,
        rawBody: indexed.rawBody,
        snippetHtml: null,
        snippetQueryNorm: "",
        bodyOnly: !metaMatchedIds.has(it.id)
      });
      foundNew = true;
    }
    cursor += batch.length;
    if (typeof onProgress === "function" && (foundNew || cursor >= totalCached)) {
      onProgress({ done: cursor >= totalCached, scanned: cursor, total: totalCached, matches });
    }
    if (cursor < totalCached) {
      await new Promise(resolve => scheduleIdleSlice(resolve));
      if (scanToken !== bodySearchScanToken) {
        return { cancelled: true, totalScanned: cursor, matches };
      }
    }
  }
  return { cancelled: false, totalScanned: totalCached, matches };
}

function updateBodySearchStatusUi(text) {
  const statusEl = $("#bodySearchStatus");
  if (!statusEl) return;
  if (text) {
    statusEl.textContent = text;
    statusEl.hidden = false;
  } else {
    statusEl.textContent = "";
    statusEl.hidden = true;
  }
}

function toggleBodyTextSearch(forceState = null) {
  const next = typeof forceState === "boolean" ? forceState : !state.bodyTextSearchEnabled;
  state.bodyTextSearchEnabled = next;
  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(next));
  if (typeof announceStatus === "function") {
    announceStatus(next ? "تم تفعيل البحث في النصوص المحفوظة" : "تم إيقاف البحث في النصوص المحفوظة");
  }
  activeBodyMatchesById = new Map();
  activeBodyScanQueryNorm = "";
  activeBodyScanComplete = false;
  renderGlobalSearchResults({ announce: true });
}

function createGlobalSearchCard(it, snippetHtml = "") {
  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap gs-card-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-card gs-card sl";
  btn.dataset.itemId = String(it.id);

  const cat = getItemTemporalCategory(it);
  const temporalLabel = getItemTemporalLabel(it);
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : itemType;

  btn.innerHTML = `
    <div class="gs-card-head">
      <div class="lib-title">${escapeHtml(it.title || "")}</div>
      <span class="gs-temporal-badge is-${cat}">${escapeHtml(temporalLabel)}</span>
    </div>
    ${snippetHtml ? `<p class="gs-snippet">${snippetHtml}</p>` : ""}
    <div class="lib-card-foot">
      <div class="lib-meta">${escapeHtml(metaText)}</div>
    </div>
  `;
  btn.onclick = () => {
    if (normArSearch(state.globalSearch)) addRecentSearch(state.globalSearch);
    openItemReader(it, { dateObj: state.hijri, triggerEl: btn });
  };
  wrap.appendChild(btn);
  return wrap;
}

function buildCombinedSearchEntries(metaMatches, qNorm) {
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const useBodyMatches = Boolean(state.bodyTextSearchEnabled && qNorm && activeBodyMatchesById && activeBodyMatchesById.size > 0);
  const metaIds = new Set(metaMatches.map(it => it.id));
  const combined = metaMatches.map(it => {
    const bodyHit = useBodyMatches ? activeBodyMatchesById.get(it.id) : null;
    return { item: it, bodyHit };
  });

  if (useBodyMatches) {
    activeBodyMatchesById.forEach((hit, id) => {
      if (metaIds.has(id) || !hit || !hit.item || !isPublishablePractice(hit.item)) return;
      if (tf === "saved") {
        if (!isItemInAnyCollection(hit.item.id)) return;
      } else if (tf !== "all" && getItemTemporalCategory(hit.item) !== tf) {
        return;
      }
      if (typeF !== "all") {
        const itemType = typeof hit.item.type === "string" ? hit.item.type.trim() : "";
        if (itemType !== typeF) return;
      }
      if (catF !== "all" && catF !== "الكل") {
        if (getCanonicalShelf(hit.item) !== catF) return;
      }
      combined.push({ item: hit.item, bodyHit: hit });
    });
  }

  return combined;
}

function getVisibleSliceSignature(metaMatches, qNorm) {
  const combined = buildCombinedSearchEntries(metaMatches, qNorm);
  const limit = Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : GLOBAL_SEARCH_PAGE_SIZE;
  const visible = combined.slice(0, limit);
  let sig = "";
  for (let i = 0; i < visible.length; i++) {
    sig += `${visible[i].item.id},`;
  }
  return sig;
}

function renderGlobalSearchResultsDom(metaMatches, { announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const qNorm = normArSearch(state.globalSearch);
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const allActsLabel = $("#searchAllActsLabel");
  if (allActsLabel) {
    if (qNorm) {
      allActsLabel.textContent = `نتائج البحث`;
    } else if (tf === "saved") {
      allActsLabel.textContent = "محفوظاتي";
    } else if (catF !== "all" && catF !== "الكل") {
      allActsLabel.textContent = catF;
    } else if (typeF !== "all") {
      allActsLabel.textContent = typeF;
    } else {
      allActsLabel.textContent = "جميع الأعمال";
    }
  }
  const combined = buildCombinedSearchEntries(metaMatches, qNorm);

  const limit = Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : GLOBAL_SEARCH_PAGE_SIZE;
  const visible = combined.slice(0, limit);

  grid.innerHTML = "";
  if (!combined.length) {
    const emptyWrap = document.createElement("div");
    emptyWrap.className = "gs-empty-wrap";
    const emptyMsg = tf === "saved" && !qNorm
      ? "لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي."
      : (state.bodyTextSearchEnabled && qNorm
        ? "لا توجد نتائج مطابقة في العناوين أو النصوص المحفوظة محلياً."
        : "لا توجد نتائج مطابقة لبحثك.");
    emptyWrap.innerHTML = `<p class="gs-empty">${emptyMsg}</p>`;
    if (!state.bodyTextSearchEnabled && qNorm) {
      const enableBtn = document.createElement("button");
      enableBtn.type = "button";
      enableBtn.className = "btn tonal sl";
      enableBtn.textContent = "تفعيل البحث في النصوص المحفوظة";
      enableBtn.onclick = () => toggleBodyTextSearch(true);
      emptyWrap.appendChild(enableBtn);
    }
    grid.appendChild(emptyWrap);
    if (countEl) countEl.textContent = "0 عمل";
    if (loadMoreBtn) hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  const tokens = qNorm ? qNorm.split(" ") : [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    const entry = visible[i];
    const hit = entry.bodyHit;
    let snippetHtml = "";
    if (hit) {
      if (hit.snippetHtml === null || hit.snippetHtml === undefined || hit.snippetQueryNorm !== qNorm) {
        hit.snippetHtml = hit.rawBody ? extractHighlightedSnippet(hit.rawBody, tokens) : "";
        hit.snippetQueryNorm = qNorm;
      }
      snippetHtml = hit.snippetHtml;
    }
    frag.appendChild(createGlobalSearchCard(entry.item, snippetHtml));
  }
  grid.appendChild(frag);

  if (countEl) {
    countEl.textContent = visible.length < combined.length
      ? `عرض ${visible.length} من ${combined.length} عمل`
      : `${combined.length} عمل`;
  }

  if (loadMoreBtn) {
    const remaining = combined.length - visible.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${remaining} متبقٍ)`;
      loadMoreBtn.hidden = false;
    } else {
      hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    }
  }

  if (announce) {
    announceStatus(`تم العثور على ${combined.length} نتيجة في البحث الشامل، يُعرض منها ${visible.length}`);
  }
}

function renderGlobalSearchResults({ announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(Boolean(state.bodyTextSearchEnabled)));

  if (!state.dataLoaded) {
    if (countEl) countEl.textContent = "جارٍ التحميل...";
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(grid);
    return;
  }

  const qNorm = normArSearch(state.globalSearch);
  if (!qNorm) {
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    activeBodyScanComplete = false;
    updateBodySearchStatusUi("");
    showRecentQueriesTray();
  } else {
    hideRecentQueriesTray();
    if (qNorm !== activeBodyScanQueryNorm) {
      activeBodyMatchesById = new Map();
      activeBodyScanQueryNorm = qNorm;
      activeBodyScanComplete = false;
    }
  }

  const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType);
  renderGlobalSearchResultsDom(metaMatches, { announce });

  if (!state.bodyTextSearchEnabled || !qNorm) {
    bodySearchScanToken++;
    activeBodyScanComplete = false;
    updateBodySearchStatusUi("");
    return;
  }

  let lastVisibleSig = getVisibleSliceSignature(metaMatches, qNorm);
  const tokens = qNorm.split(" ");
  const metaIds = new Set(metaMatches.map(it => it.id));
  const scanToken = ++bodySearchScanToken;
  activeBodyScanComplete = false;
  updateBodySearchStatusUi("جارٍ البحث في النصوص المحفوظة محلياً...");
  scanCachedDetailsForBodyMatches(tokens, metaIds, scanToken, progress => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyMatchesById = progress.matches;
    if (progress.total === 0) {
      activeBodyScanComplete = true;
      updateBodySearchStatusUi("لا توجد نصوص محفوظة محلياً بعد — افتح أي عمل أو حمّل مكتبة القراءة دون إنترنت.");
      return;
    }
    if (progress.done) {
      activeBodyScanComplete = true;
    }
    const nextVisibleSig = getVisibleSliceSignature(metaMatches, qNorm);
    if (progress.done || nextVisibleSig !== lastVisibleSig) {
      lastVisibleSig = nextVisibleSig;
      renderGlobalSearchResultsDom(metaMatches, { announce: progress.done });
    }
    if (progress.done) {
      updateBodySearchStatusUi(`تم فحص ${progress.total} نصاً محفوظاً محلياً`);
    } else {
      updateBodySearchStatusUi(`جارٍ فحص النصوص المحفوظة (${progress.scanned}/${progress.total})...`);
    }
  }).catch(() => {
    if (scanToken !== bodySearchScanToken) return;
    updateBodySearchStatusUi("");
  });
}

const debouncedRenderGlobalSearch = debounce(() => renderGlobalSearchResults({ announce: true }), 100);

function openGlobalSearchModal(triggerEl = null) {
  closeHeaderPopovers();
  dismissToast();
  const input = $("#globalSearchInput");
  if (input) {
    state.recentSearches = loadRecentSearches();
    input.value = state.globalSearch || "";
    if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = !state.globalSearch;
    renderGlobalSearchResults({ announce: false });
    input.focus();
    return;
  }
  if (typeof window !== "undefined" && window.location) {
    window.location.href = "calendar.html";
  }
}

if ($("#globalSearchInput")) {
  $("#globalSearchInput").oninput = e => {
    state.globalSearch = e.target.value;
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    if (state.globalSearch) {
      if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
      hideRecentQueriesTray();
    } else {
      if ($("#clearGlobalSearch")) hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"));
      showRecentQueriesTray();
    }
    debouncedRenderGlobalSearch();
  };
  $("#globalSearchInput").addEventListener("focus", e => {
    if (!normArSearch(e.target.value)) showRecentQueriesTray();
  });
  $("#globalSearchInput").addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      debouncedRenderGlobalSearch.cancel();
      if (normArSearch(e.target.value)) {
        addRecentSearch(e.target.value);
        hideRecentQueriesTray();
      }
      renderGlobalSearchResults({ announce: true });
    }
  });
}
if ($("#clearGlobalSearch")) {
  $("#clearGlobalSearch").onclick = () => {
    debouncedRenderGlobalSearch.cancel();
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    activeBodyScanComplete = false;
    if ($("#globalSearchInput")) $("#globalSearchInput").value = "";
    state.globalSearch = "";
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"), true);
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#clearAllRecentQueriesBtn")) {
  $("#clearAllRecentQueriesBtn").onclick = () => clearAllRecentSearches();
}
if ($("#bodySearchToggle")) {
  $("#bodySearchToggle").onclick = () => toggleBodyTextSearch();
}
if ($("#globalSearchLoadMoreBtn")) {
  $("#globalSearchLoadMoreBtn").onclick = () => {
    state.globalSearchLimit = (state.globalSearchLimit || GLOBAL_SEARCH_PAGE_SIZE) + GLOBAL_SEARCH_PAGE_SIZE;
    const qNorm = normArSearch(state.globalSearch);
    if (state.bodyTextSearchEnabled && qNorm && activeBodyScanQueryNorm === qNorm && activeBodyScanComplete) {
      const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType);
      renderGlobalSearchResultsDom(metaMatches, { announce: true });
      return;
    }
    renderGlobalSearchResults({ announce: true });
  };
}

function prefersReducedMotion() {
  return Boolean(
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function jumpToHijriCalendar(event = null) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  const target = $("#tab-calendar");
  if (!target) return false;
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior, block: "start" });
  }
  const focusTarget = $("#calMonthTitle") || $("#calPrev") || target;
  if (focusTarget && typeof focusTarget.focus === "function") {
    if (focusTarget === target && !focusTarget.hasAttribute?.("tabindex")) {
      focusTarget.setAttribute?.("tabindex", "-1");
    }
    focusTarget.focus({ preventScroll: true });
  }
  announceStatus("تم الانتقال إلى التقويم الهجري");
  return true;
}

function jumpBackToSearch(event = null) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  const target = $("#tab-search");
  if (!target) return false;
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior, block: "start" });
  }
  const focusTarget = $("#globalSearchInput") || target;
  if (focusTarget && typeof focusTarget.focus === "function") {
    focusTarget.focus({ preventScroll: true });
  }
  announceStatus("تمت العودة إلى البحث");
  return true;
}

if ($("#calendarJumpBtn")) {
  $("#calendarJumpBtn").addEventListener("click", jumpToHijriCalendar);
}
if ($("#calendarBackToSearchBtn")) {
  $("#calendarBackToSearchBtn").addEventListener("click", jumpBackToSearch);
}

function renderCalendarPage() {
  state.recentSearches = loadRecentSearches();
  renderCalendar();
  renderDayOccasions();
  renderSearchCategories();
  renderGlobalSearchResults({ announce: false });
}

Object.assign(coreHooks, {
  renderCalendar,
  renderDayOccasions,
  renderCalendarPage,
  debouncedRenderDayOccasions,
  closeCatModal,
  openGlobalSearchModal,
  jumpToHijriCalendar,
  jumpBackToSearch
});

bootPage({
  pageId: "calendar",
  onBeforeRender() {
    state.recentSearches = loadRecentSearches();
  },
  onRender() {
    renderCalendarPage();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  },
  onCatalogHydrated(items) {
    precomputeSearchFields(items);
  }
});
