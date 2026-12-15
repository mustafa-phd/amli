function isInSolarRange(gMonth, gDay, startMonth, startDay, endMonth, endDay) {
  if (
    !Number.isInteger(gMonth) || !Number.isInteger(gDay) ||
    typeof startMonth !== "number" || typeof startDay !== "number" ||
    typeof endMonth !== "number" || typeof endDay !== "number"
  ) {
    return false;
  }
  const cur = gMonth * 100 + gDay;
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  return start <= end ? (cur >= start && cur <= end) : (cur >= start || cur <= end);
}

function appendUniqueIds(target, seen, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

export function lookupDayBucketIds(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const eveIds = [];
  const dayIds = [];
  const occasionEveIds = [];
  const occasionDayIds = [];
  if (!buckets || typeof buckets !== "object") {
    return { eveIds, dayIds, occasionEveIds, occasionDayIds };
  }
  const eveSeen = new Set();
  const daySeen = new Set();
  const occEveSeen = new Set();
  const occDaySeen = new Set();
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;

  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const collect = (bucketObj, intoEve, intoDay, isOccasion = true) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) {
      appendUniqueIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
      if (isOccasion) appendUniqueIds(occasionEveIds, occEveSeen, bucketObj.eve_after_sunset);
    }
    if (intoDay) {
      appendUniqueIds(dayIds, daySeen, bucketObj.daytime);
      if (isOccasion) appendUniqueIds(occasionDayIds, occDaySeen, bucketObj.daytime);
    }
  };

  if (hasHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${m}-${d}`], true, true, true);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(m)], true, true, true);
    if (isLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(m)], true, true, true);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(d)], true, true, true);
    if (isLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, true, true, true);
  }

  if (buckets.weekday) {
    if (Number.isInteger(eveDow)) collect(buckets.weekday[String(eveDow)], true, false, false);
    if (Number.isInteger(dow)) collect(buckets.weekday[String(dow)], false, true, false);
  }

  if (hasHijri) {
    if (buckets.hijri_month_weekday) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday[`${m}-${eveDow}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday[`${m}-${dow}`], false, true, true);
    }
    if (buckets.hijri_month_weekday_occ && occ != null) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday_occ[`${m}-${eveDow}-${occ}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday_occ[`${m}-${dow}-${occ}`], false, true, true);
    }
  }

  if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${gMonth}-${gDay}`], true, true, true);
    if (buckets.solar_month) collect(buckets.solar_month[String(gMonth)], true, true, true);
    if (buckets.solar_range) {
      if (Array.isArray(buckets.solar_range)) {
        for (let i = 0; i < buckets.solar_range.length; i++) {
          const r = buckets.solar_range[i];
          if (r && isInSolarRange(gMonth, gDay, r.start_month, r.start_day, r.end_month, r.end_day)) {
            collect(r, true, true, true);
          }
        }
      } else if (typeof buckets.solar_range === "object") {
        const entries = Object.entries(buckets.solar_range);
        for (let i = 0; i < entries.length; i++) {
          const [key, val] = entries[i];
          if (!val || typeof val !== "object") continue;
          if (typeof val.start_month === "number" && typeof val.start_day === "number" && typeof val.end_month === "number" && typeof val.end_day === "number") {
            if (isInSolarRange(gMonth, gDay, val.start_month, val.start_day, val.end_month, val.end_day)) {
              collect(val, true, true, true);
            }
          } else {
            const mRange = /^(\d{1,2})-(\d{1,2})(?:\.\.|_|to)(\d{1,2})-(\d{1,2})$/.exec(key);
            if (mRange && isInSolarRange(gMonth, gDay, Number(mRange[1]), Number(mRange[2]), Number(mRange[3]), Number(mRange[4]))) {
              collect(val, true, true, true);
            }
          }
        }
      }
    }
  }

  return { eveIds, dayIds, occasionEveIds, occasionDayIds };
}

export function hasDateSpecificOccasionFromBuckets(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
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
      if (
        typeof rule.start_month === "number" &&
        typeof rule.start_day === "number" &&
        typeof rule.end_month === "number" &&
        typeof rule.end_day === "number"
      ) {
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
  if (
    spec.solar_range &&
    typeof spec.solar_range.start_month === "number" &&
    typeof spec.solar_range.start_day === "number" &&
    typeof spec.solar_range.end_month === "number" &&
    typeof spec.solar_range.end_day === "number"
  ) {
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

function matchesExecutionWindowDates(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || !Array.isArray(ew.dates) || ew.dates.length === 0) return false;
  for (let i = 0; i < ew.dates.length; i++) {
    if (matchesExecutionDateSpec(ew.dates[i], m, d, mLen, dow, gMonth, gDay)) return true;
  }
  return false;
}

function matchesExecutionWindowEveDates(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || !Array.isArray(ew.eve_dates) || ew.eve_dates.length === 0) return false;
  for (let i = 0; i < ew.eve_dates.length; i++) {
    if (matchesExecutionDateSpec(ew.eve_dates[i], m, d, mLen, dow, gMonth, gDay)) return true;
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
    return matchesExecutionWindowDates(ew, m, d, mLen, dow, gMonth, gDay);
  }
  if (ew.recurrence === "monthly" || ew.recurrence === "annual") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return matchesExecutionWindowDates(ew, m, d, mLen, dow, gMonth, gDay);
    }
    return matchesExecutionDateSpec(ew, m, d, mLen, dow, gMonth, gDay);
  }
  return false;
}

function matchesExecutionWindowOccasionOnDate(ew, m, d, mLen, dow, gMonth, gDay) {
  if (!ew || typeof ew !== "object") return false;
  if (ew.recurrence === "weekly") {
    return matchesExecutionWindowDates(ew, m, d, mLen, dow, gMonth, gDay);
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
  if (!ew || typeof ew !== "object") return { matched: false, night: false, day: false, occNight: false, occDay: false };
  const { dayCtx, eveCtx } = resolveMatcherDateContext(null, m, d, mLen, dow, gMonth, gDay, options);
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);
  const mEveDates = matchesExecutionWindowEveDates(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay);

  if (isEve) {
    const mEve = matchesExecutionWindowOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay) || mEveDates;
    const oEve = mEveDates || (mEve && matchesExecutionWindowOccasionOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay));
    return { matched: mEve, night: mEve, day: false, occNight: oEve, occDay: false };
  }
  if (includeEve) {
    const mDay = matchesExecutionWindowOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
    const mEve = matchesExecutionWindowOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay) || mEveDates;
    const oDay = mDay && matchesExecutionWindowOccasionOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
    const oEve = mEveDates || (mEve && matchesExecutionWindowOccasionOnDate(ew, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay));
    return { matched: mDay || mEve, night: mEve, day: mDay, occNight: oEve, occDay: oDay };
  }
  const mDay = matchesExecutionWindowOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
  const oDay = mDay && matchesExecutionWindowOccasionOnDate(ew, dayCtx.month, dayCtx.day, dayCtx.mLen, dayCtx.dow, dayCtx.gMonth, dayCtx.gDay);
  return { matched: mDay || mEveDates, night: mEveDates, day: mDay, occNight: mEveDates, occDay: oDay };
}

export function matchOccasionsForDate(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap = null, options = {}) {
  const schedule = scheduleMap && typeof scheduleMap === "object" ? scheduleMap : null;
  const { mode, eveCtx } = resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options);
  const matchOpts = { mode, eveDow: eveCtx.dow };
  const nightItems = [];
  const dayItems = [];
  const nightSeen = new Set();
  const daySeen = new Set();
  const occasionNightIds = new Set();
  const occasionDayIds = new Set();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const schedRules = schedule && Object.hasOwn(schedule, String(it.id))
      ? schedule[String(it.id)]
      : null;

    let isNight = false;
    let isDay = false;
    let isOccNight = false;
    let isOccDay = false;
    if (Array.isArray(schedRules) && schedRules.length > 0) {
      for (let j = 0; j < schedRules.length; j++) {
        const rule = schedRules[j];
        const res = resolveCalendarRuleBuckets(rule, it.execution_window, m, d, mLen, dow, gMonth, gDay, matchOpts);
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
    } else if (Array.isArray(it.calendar_rules) && it.calendar_rules.length > 0) {
      for (let j = 0; j < it.calendar_rules.length; j++) {
        const rule = it.calendar_rules[j];
        const res = resolveCalendarRuleBuckets(rule, null, m, d, mLen, dow, gMonth, gDay, matchOpts);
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
  if (
    spec.solar_range &&
    typeof spec.solar_range.start_month === "number" &&
    typeof spec.solar_range.start_day === "number" &&
    typeof spec.solar_range.end_month === "number" &&
    typeof spec.solar_range.end_day === "number"
  ) {
    return false;
  }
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
  if (ew.recurrence === "weekly") {
    if (Array.isArray(ew.dates) && ew.dates.length > 0) {
      return ew.dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, ctx.month, ctx.day, ctx.mLen, ctx.dow, ctx.gMonth, ctx.gDay));
    }
    return false;
  }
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
  if (!ew || typeof ew !== "object") return false;
  const hasEveDates = Array.isArray(ew.eve_dates) && ew.eve_dates.length > 0;
  if (hasEveDates && ew.eve_dates.some(spec => matchesDateSpecificExecutionDateSpec(spec, eveCtx.month, eveCtx.day, eveCtx.mLen, eveCtx.dow, eveCtx.gMonth, eveCtx.gDay))) {
    return true;
  }
  if (ew.recurrence === "weekly" && (!Array.isArray(ew.dates) || ew.dates.length === 0)) return false;
  const { isEve, includeEve } = getExecutionWindowPhaseFlags(ew);
  if (isEve) return matchesDateSpecificExecutionWindowOnDate(ew, eveCtx);
  if (includeEve) {
    return matchesDateSpecificExecutionWindowOnDate(ew, dayCtx) || matchesDateSpecificExecutionWindowOnDate(ew, eveCtx);
  }
  return matchesDateSpecificExecutionWindowOnDate(ew, dayCtx);
}

export function hasDateSpecificOccasion(items, y, m, d, mLen, dow, gMonth, gDay, scheduleMap = null, options = {}) {
  const schedule = scheduleMap && typeof scheduleMap === "object" ? scheduleMap : null;
  const { dayCtx, eveCtx } = resolveMatcherDateContext(y, m, d, mLen, dow, gMonth, gDay, options);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const schedRules = schedule && Object.hasOwn(schedule, String(it.id))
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
