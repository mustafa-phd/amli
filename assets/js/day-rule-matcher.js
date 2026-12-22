// Lazy ES module: runtime calendar rule matcher fallback when precomputed hijri_day_buckets.json is unavailable.
import { hasSolarRangeBounds, isInSolarRange } from "./day-buckets.js";

function resolveMatcherDateContext(m, d, mLen, dow, gMonth, gDay, options = {}) {
  const dayCtx = { month: m, day: d, mLen, dow, gMonth, gDay };
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;
  return {
    dayCtx,
    eveCtx: { month: m, day: d, mLen, dow: eveDow, gMonth, gDay }
  };
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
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
    case "solar_range":
      return isInSolarRange(gMonth, gDay, rule.start_month, rule.start_day, rule.end_month, rule.end_day);
    case "solar_date":
      if (hasSolarRangeBounds(rule)) {
        return isInSolarRange(gMonth, gDay, rule.start_month, rule.start_day, rule.end_month, rule.end_day);
      }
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

function matchesExecutionDateSpec(spec, m, d, mLen, dow, gMonth, gDay) {
  if (!spec || typeof spec !== "object") return false;
  if (hasSolarRangeBounds(spec.solar_range)) {
    return isInSolarRange(gMonth, gDay, spec.solar_range.start_month, spec.solar_range.start_day, spec.solar_range.end_month, spec.solar_range.end_day);
  }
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

function matchesExecutionDateList(list, m, d, mLen, dow, gMonth, gDay) {
  if (!Array.isArray(list) || list.length === 0) return false;
  for (let i = 0; i < list.length; i++) {
    if (matchesExecutionDateSpec(list[i], m, d, mLen, dow, gMonth, gDay)) return true;
  }
  return false;
}

function matchesExecutionWindowOnDate(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "daily") {
    if (Array.isArray(ew.windows) && ew.windows.length > 0) {
      for (let i = 0; i < ew.windows.length; i++) {
        const w = ew.windows[i];
        if (w && Array.isArray(w.weekdays) && w.weekdays.includes(dow)) return true;
      }
    }
    return false;
  }
  if (ew.recurrence === "weekly") {
    if (Array.isArray(ew.weekdays) && ew.weekdays.includes(dow)) return true;
    return matchesExecutionDateList(ew.dates, m, d, mLen, dow, gMonth, gDay);
  }
  if (ew.recurrence === "monthly" || ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return matchesExecutionDateList(ew.dates, m, d, mLen, dow, gMonth, gDay);
    }
    return matchesExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function matchesExecutionWindowOccasionOnDate(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") {
    return matchesExecutionDateList(ew.dates, m, d, mLen, dow, gMonth, gDay);
  }
  if (ew.recurrence === "monthly" || ew.recurrence === "annual") {
    return matchesExecutionWindowOnDate(ew, m, d, mLen, dow, gMonth, gDay);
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

const matchRuleCtx = (rule, c) => matchesCalendarRuleOnDate(rule, c.month, c.day, c.mLen, c.dow, c.gMonth, c.gDay);
const matchEwCtx = (ew, c) => matchesExecutionWindowOnDate(ew, c.month, c.day, c.mLen, c.dow, c.gMonth, c.gDay);
const matchEwOccCtx = (ew, c) => matchesExecutionWindowOccasionOnDate(ew, c.month, c.day, c.mLen, c.dow, c.gMonth, c.gDay);

function resolveCalendarRuleBuckets(rule, ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!rule || typeof rule !== "object") return { matched: false, night: false, day: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getCalendarRulePhaseFlags(rule, ew);

  if (isEve) {
    const mEve = matchRuleCtx(rule, eveCtx);
    return { matched: mEve, night: mEve, day: false };
  }
  if (includeEve) {
    const mDay = matchRuleCtx(rule, dayCtx);
    const mEve = matchRuleCtx(rule, eveCtx);
    return { matched: mDay || mEve, night: mEve, day: mDay };
  }
  const mDay = matchRuleCtx(rule, dayCtx);
  return { matched: mDay, night: false, day: mDay };
}

function resolveExecutionWindowBuckets(ew, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!ew || typeof ew !== "object") return { matched: false, night: false, day: false, occNight: false, occDay: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);
  const mEveDates = matchesExecutionDateList(ew.eve_dates, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);

  if (isEve) {
    const mEve = matchEwCtx(ew, eveCtx) || mEveDates;
    const oEve = mEveDates || (mEve && matchEwOccCtx(ew, eveCtx));
    return { matched: mEve, night: mEve, day: false, occNight: oEve, occDay: false };
  }
  if (includeEve) {
    const mDay = matchEwCtx(ew, dayCtx);
    const mEve = matchEwCtx(ew, eveCtx) || mEveDates;
    const oDay = mDay && matchEwOccCtx(ew, dayCtx);
    const oEve = mEveDates || (mEve && matchEwOccCtx(ew, eveCtx));
    return { matched: mDay || mEve, night: mEve, day: mDay, occNight: oEve, occDay: oDay };
  }
  const mDay = matchEwCtx(ew, dayCtx);
  const oDay = mDay && matchEwOccCtx(ew, dayCtx);
  return { matched: mDay || mEveDates, night: mEveDates, day: mDay, occNight: mEveDates, occDay: oDay };
}

export function matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap = null, options = {}) {
  const schedule = scheduleMap && typeof scheduleMap === "object" ? scheduleMap : null;
  const { eveCtx } = resolveMatcherDateContext(m, d, mLen, dow, gMonth, gDay, options);
  const matchOpts = { eveDow: eveCtx.dow };
  const nightItems = [];
  const dayItems = [];
  const nightSeen = new Set();
  const daySeen = new Set();
  const occasionNightIds = new Set();
  const occasionDayIds = new Set();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const idKey = String(it.id);
    const schedRules = schedule && Object.hasOwn(schedule, idKey) ? schedule[idKey] : null;

    let isNight = false;
    let isDay = false;
    let isOccNight = false;
    let isOccDay = false;
    const rulesToApply = Array.isArray(schedRules) && schedRules.length > 0
      ? schedRules
      : (!it.execution_window && Array.isArray(it.calendar_rules) && it.calendar_rules.length > 0 ? it.calendar_rules : null);

    if (rulesToApply) {
      const execWin = rulesToApply === schedRules ? it.execution_window : null;
      for (let j = 0; j < rulesToApply.length; j++) {
        const rule = rulesToApply[j];
        const res = resolveCalendarRuleBuckets(rule, execWin, m, d, mLen, dow, gMonth, gDay, matchOpts);
        if (res.matched) {
          const isNonWeekdayRule = Boolean(rule && rule.type !== "weekday");
          if (res.night) {
            isNight = true;
            if (isNonWeekdayRule) isOccNight = true;
          }
          if (res.day) {
            isDay = true;
            if (isNonWeekdayRule) isOccDay = true;
          }
        }
      }
    } else if (it.execution_window) {
      const res = resolveExecutionWindowBuckets(it.execution_window, m, d, mLen, dow, gMonth, gDay, matchOpts);
      if (res.matched) {
        if (res.night) isNight = true;
        if (res.day) isDay = true;
        if (res.occNight) isOccNight = true;
        if (res.occDay) isOccDay = true;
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
    if (isOccNight) occasionNightIds.add(it.id);
    if (isOccDay) occasionDayIds.add(it.id);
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
  return { nightItems, dayItems, items: itemsUnion, occIds, occasionNightIds, occasionDayIds };
}
