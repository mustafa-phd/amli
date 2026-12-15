// Static ES module: Pure Hijri calendar picker, bidirectional converter, and upcoming occasions helpers.
// Keeps calendar tools isolated from core-app.js and zero-dependency on DOM.

export const HIJRI_PICKER_MIN_YEAR = 1300;
export const HIJRI_PICKER_MAX_YEAR = 1600;

export function clampHijriYear(year) {
  const n = Math.trunc(Number(year));
  if (!Number.isFinite(n)) return 1448;
  return Math.max(HIJRI_PICKER_MIN_YEAR, Math.min(HIJRI_PICKER_MAX_YEAR, n));
}

export function clampHijriMonth(month) {
  const n = Math.trunc(Number(month));
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(12, n));
}

export function clampHijriDay(year, month, day, monthLenFn) {
  const y = clampHijriYear(year);
  const m = clampHijriMonth(month);
  const maxDay = typeof monthLenFn === "function" ? Math.max(29, Math.min(30, Number(monthLenFn(y, m)) || 30)) : 30;
  const n = Math.trunc(Number(day));
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(maxDay, n));
}

function formatIsoDateLocal(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
  const y = String(dateObj.getFullYear()).padStart(4, "0");
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseIsoDateKey(isoStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoStr || "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function convertHijriToGregorianDate(
  { year, month, day },
  { hijriToGregorianFn, monthLenFn, formatGregorianDateArFn } = {}
) {
  if (typeof hijriToGregorianFn !== "function") return null;
  const y = clampHijriYear(year);
  const m = clampHijriMonth(month);
  const d = clampHijriDay(y, m, day, monthLenFn);
  const gregorianDate = hijriToGregorianFn(y, m, d);
  if (!(gregorianDate instanceof Date) || Number.isNaN(gregorianDate.getTime())) return null;
  const isoDate = formatIsoDateLocal(gregorianDate);
  const gregorianLabel = typeof formatGregorianDateArFn === "function"
    ? formatGregorianDateArFn(gregorianDate)
    : isoDate;
  return {
    hijri: { year: y, month: m, day: d },
    gregorianDate,
    isoDate,
    gregorianLabel,
    dayOfWeek: gregorianDate.getDay()
  };
}

export function convertGregorianIsoToHijri(
  isoDateStr,
  { gregorianKeyToHijriKeyFn, hijriOffset = 0, hijriMonths = [] } = {}
) {
  if (typeof gregorianKeyToHijriKeyFn !== "function") return null;
  const parsed = parseIsoDateKey(isoDateStr);
  if (!parsed) return null;
  const normIso = `${String(parsed.year).padStart(4, "0")}-${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`;
  const offset = Number.isInteger(hijriOffset) ? hijriOffset : 0;
  const hijriKey = gregorianKeyToHijriKeyFn(normIso, offset);
  const hMatch = /^(\d{3,4})-(\d{1,2})-(\d{1,2})$/.exec(String(hijriKey || ""));
  if (!hMatch) return null;
  const year = Number(hMatch[1]);
  const month = Number(hMatch[2]);
  const day = Number(hMatch[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 30) return null;
  const monthName = Array.isArray(hijriMonths) && hijriMonths[month - 1] ? hijriMonths[month - 1] : String(month);
  return {
    year,
    month,
    day,
    monthName,
    hijriKey,
    isoDate: normIso,
    hijriLabel: `${day} ${monthName} ${year} هـ`
  };
}

function collectBucketParts(bucket) {
  const eveIds = [];
  const dayIds = [];
  if (!bucket || typeof bucket !== "object") return { eveIds, dayIds };
  if (Array.isArray(bucket.eve_after_sunset)) {
    for (let i = 0; i < bucket.eve_after_sunset.length; i++) eveIds.push(bucket.eve_after_sunset[i]);
  }
  if (Array.isArray(bucket.daytime)) {
    for (let i = 0; i < bucket.daytime.length; i++) dayIds.push(bucket.daytime[i]);
  }
  return { eveIds, dayIds };
}

function isInSolarRange(gMonth, gDay, startMonth, startDay, endMonth, endDay) {
  const cur = gMonth * 100 + gDay;
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  return start <= end ? (cur >= start && cur <= end) : (cur >= start || cur <= end);
}

export function getUpcomingAnnualOccasions(
  fromHijri,
  buckets,
  dataById,
  {
    limit = 6,
    monthLenFn,
    diffHijriDaysFn,
    isPublishableFn,
    hijriMonths = [],
    hijriToGregorianFn,
    gregorianKeyToHijriKeyFn,
    hijriOffset = 0
  } = {}
) {
  if (
    !fromHijri ||
    !Number.isInteger(fromHijri.year) ||
    !Number.isInteger(fromHijri.month) ||
    !Number.isInteger(fromHijri.day) ||
    !buckets ||
    typeof buckets !== "object" ||
    !(dataById instanceof Map)
  ) {
    return [];
  }

  const getLen = (y, m) => (typeof monthLenFn === "function" ? monthLenFn(y, m) : 30);
  const checkPub = it => (typeof isPublishableFn === "function" ? isPublishableFn(it) : Boolean(it));
  const diffDaysExact = (a, b) => {
    if (a.year === b.year && a.month === b.month && a.day === b.day) return 0;
    const cmp = a.year !== b.year
      ? (a.year - b.year)
      : (a.month !== b.month ? (a.month - b.month) : (a.day - b.day));
    if (cmp > 0) return -diffDaysExact(b, a);
    if (a.year === b.year && a.month === b.month) return b.day - a.day;
    let total = getLen(a.year, a.month) - a.day;
    let y = a.year;
    let m = a.month + 1;
    if (m > 12) { m = 1; y++; }
    while (y < b.year || (y === b.year && m < b.month)) {
      total += getLen(y, m);
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return total + b.day;
  };
  const diffDays = (a, b) => (typeof diffHijriDaysFn === "function"
    ? diffHijriDaysFn(a, b)
    : diffDaysExact(a, b));
  const dateMap = new Map();

  const registerDate = (year, month, day, bucket) => {
    const { eveIds, dayIds } = collectBucketParts(bucket);
    if (!eveIds.length && !dayIds.length) return;
    const key = `${year}-${month}-${day}`;
    let entry = dateMap.get(key);
    if (!entry) {
      entry = { year, month, day, itemIds: [], seen: new Set(), eveIdSet: new Set(), dayIdSet: new Set(), hasEve: false, hasDaytime: false };
      dateMap.set(key, entry);
    }
    const pushList = (ids, isEveList) => {
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const item = dataById.get(id);
        if (!item || !checkPub(item)) continue;
        if (isEveList) {
          entry.hasEve = true;
          entry.eveIdSet.add(id);
        } else {
          entry.hasDaytime = true;
          entry.dayIdSet.add(id);
        }
        if (entry.seen.has(id)) continue;
        entry.seen.add(id);
        entry.itemIds.push(id);
      }
    };
    pushList(eveIds, true);
    pushList(dayIds, false);
  };

  if (buckets.hijri && typeof buckets.hijri === "object") {
    for (const [mdKey, bucket] of Object.entries(buckets.hijri)) {
      const parts = mdKey.split("-");
      if (parts.length !== 2) continue;
      const m = Number(parts[0]);
      const d = Number(parts[1]);
      if (!Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 30) continue;
      const isBefore = m < fromHijri.month || (m === fromHijri.month && d < fromHijri.day);
      let targetYear = isBefore ? fromHijri.year + 1 : fromHijri.year;
      if (d > getLen(targetYear, m)) {
        let foundYear = null;
        for (let offset = 1; offset <= 4; offset++) {
          if (getLen(targetYear + offset, m) >= d) {
            foundYear = targetYear + offset;
            break;
          }
        }
        if (foundYear === null) continue;
        targetYear = foundYear;
      }
      registerDate(targetYear, m, d, bucket);
    }
  }

  if (buckets.hijri_last_day && typeof buckets.hijri_last_day === "object") {
    for (const [mKey, bucket] of Object.entries(buckets.hijri_last_day)) {
      const m = Number(mKey);
      if (!Number.isInteger(m) || m < 1 || m > 12) continue;
      const curYearLast = getLen(fromHijri.year, m);
      const isBefore = m < fromHijri.month || (m === fromHijri.month && curYearLast < fromHijri.day);
      const targetYear = isBefore ? fromHijri.year + 1 : fromHijri.year;
      const targetDay = getLen(targetYear, m);
      registerDate(targetYear, m, targetDay, bucket);
    }
  }

  if (
    typeof hijriToGregorianFn === "function" &&
    buckets.hijri_month_weekday_occ &&
    typeof buckets.hijri_month_weekday_occ === "object"
  ) {
    const resolveMonthWeekdayOccDay = (year, m, dow, occ) => {
      const firstDate = hijriToGregorianFn(year, m, 1);
      if (!(firstDate instanceof Date) || Number.isNaN(firstDate.getTime())) return null;
      const firstDow = firstDate.getDay();
      const firstMatchDay = 1 + ((dow - firstDow + 7) % 7);
      const targetDay = firstMatchDay + (occ - 1) * 7;
      const mLen = getLen(year, m);
      return targetDay >= 1 && targetDay <= mLen ? targetDay : null;
    };
    for (const [key, bucket] of Object.entries(buckets.hijri_month_weekday_occ)) {
      const parts = key.split("-");
      if (parts.length !== 3) continue;
      const m = Number(parts[0]);
      const dow = Number(parts[1]);
      const occ = Number(parts[2]);
      if (
        !Number.isInteger(m) || m < 1 || m > 12 ||
        !Number.isInteger(dow) || dow < 0 || dow > 6 ||
        !Number.isInteger(occ) || occ < 1 || occ > 5
      ) {
        continue;
      }
      let targetYear = fromHijri.year;
      let targetDay = resolveMonthWeekdayOccDay(targetYear, m, dow, occ);
      if (
        targetDay === null ||
        m < fromHijri.month ||
        (m === fromHijri.month && targetDay < fromHijri.day)
      ) {
        targetYear = fromHijri.year + 1;
        targetDay = resolveMonthWeekdayOccDay(targetYear, m, dow, occ);
      }
      if (targetDay !== null) {
        registerDate(targetYear, m, targetDay, bucket);
      }
    }
  }

  if (
    typeof hijriToGregorianFn === "function" &&
    buckets.hijri_month_weekday &&
    typeof buckets.hijri_month_weekday === "object"
  ) {
    const resolveNextMonthWeekdayDay = (year, m, dow, minDay) => {
      const firstDate = hijriToGregorianFn(year, m, 1);
      if (!(firstDate instanceof Date) || Number.isNaN(firstDate.getTime())) return null;
      const firstDow = firstDate.getDay();
      let targetDay = 1 + ((dow - firstDow + 7) % 7);
      const mLen = getLen(year, m);
      while (targetDay < minDay) targetDay += 7;
      return targetDay >= 1 && targetDay <= mLen ? targetDay : null;
    };
    for (const [key, bucket] of Object.entries(buckets.hijri_month_weekday)) {
      const parts = key.split("-");
      if (parts.length !== 2) continue;
      const m = Number(parts[0]);
      const dow = Number(parts[1]);
      if (
        !Number.isInteger(m) || m < 1 || m > 12 ||
        !Number.isInteger(dow) || dow < 0 || dow > 6
      ) {
        continue;
      }
      let targetYear = fromHijri.year;
      let targetDay = null;
      if (m > fromHijri.month) {
        targetDay = resolveNextMonthWeekdayDay(targetYear, m, dow, 1);
      } else if (m === fromHijri.month) {
        targetDay = resolveNextMonthWeekdayDay(targetYear, m, dow, fromHijri.day);
        if (targetDay === null) {
          targetYear = fromHijri.year + 1;
          targetDay = resolveNextMonthWeekdayDay(targetYear, m, dow, 1);
        }
      } else {
        targetYear = fromHijri.year + 1;
        targetDay = resolveNextMonthWeekdayDay(targetYear, m, dow, 1);
      }
      if (targetDay !== null) {
        registerDate(targetYear, m, targetDay, bucket);
      }
    }
  }

  if (
    typeof hijriToGregorianFn === "function" &&
    typeof gregorianKeyToHijriKeyFn === "function"
  ) {
    const refGreg = hijriToGregorianFn(fromHijri.year, fromHijri.month, fromHijri.day);
    if (refGreg instanceof Date && !Number.isNaN(refGreg.getTime())) {
      const refGregYear = refGreg.getFullYear();
      const refGregMonth = refGreg.getMonth() + 1;
      const refGregDay = refGreg.getDate();

      if (buckets.solar_date && typeof buckets.solar_date === "object") {
        for (const [gdKey, bucket] of Object.entries(buckets.solar_date)) {
          const parts = gdKey.split("-");
          if (parts.length !== 2) continue;
          const gMonth = Number(parts[0]);
          const gDay = Number(parts[1]);
          if (!Number.isInteger(gMonth) || !Number.isInteger(gDay) || gMonth < 1 || gMonth > 12 || gDay < 1 || gDay > 31) {
            continue;
          }
          let resolvedHijri = null;
          for (let yrOffset = 0; yrOffset <= 1; yrOffset++) {
            const gYear = refGregYear + yrOffset;
            const iso = `${String(gYear).padStart(4, "0")}-${String(gMonth).padStart(2, "0")}-${String(gDay).padStart(2, "0")}`;
            const converted = convertGregorianIsoToHijri(iso, {
              gregorianKeyToHijriKeyFn,
              hijriOffset,
              hijriMonths
            });
            if (!converted) continue;
            if (diffDays(fromHijri, converted) >= 0) {
              resolvedHijri = converted;
              break;
            }
          }
          if (resolvedHijri) {
            registerDate(resolvedHijri.year, resolvedHijri.month, resolvedHijri.day, bucket);
          }
        }
      }

      if (buckets.solar_range) {
        const rangeEntries = [];
        if (Array.isArray(buckets.solar_range)) {
          for (let i = 0; i < buckets.solar_range.length; i++) {
            const r = buckets.solar_range[i];
            if (r && typeof r === "object" && Number.isInteger(r.start_month) && Number.isInteger(r.start_day) && Number.isInteger(r.end_month) && Number.isInteger(r.end_day)) {
              rangeEntries.push({ startMonth: r.start_month, startDay: r.start_day, endMonth: r.end_month, endDay: r.end_day, bucket: r });
            }
          }
        } else if (typeof buckets.solar_range === "object") {
          for (const [key, val] of Object.entries(buckets.solar_range)) {
            if (!val || typeof val !== "object") continue;
            if (Number.isInteger(val.start_month) && Number.isInteger(val.start_day) && Number.isInteger(val.end_month) && Number.isInteger(val.end_day)) {
              rangeEntries.push({ startMonth: val.start_month, startDay: val.start_day, endMonth: val.end_month, endDay: val.end_day, bucket: val });
            } else {
              const mRange = /^(\d{1,2})-(\d{1,2})(?:\.\.|_|to)(\d{1,2})-(\d{1,2})$/.exec(key);
              if (mRange) {
                rangeEntries.push({
                  startMonth: Number(mRange[1]),
                  startDay: Number(mRange[2]),
                  endMonth: Number(mRange[3]),
                  endDay: Number(mRange[4]),
                  bucket: val
                });
              }
            }
          }
        }
        for (let i = 0; i < rangeEntries.length; i++) {
          const { startMonth, startDay, endMonth, endDay, bucket } = rangeEntries[i];
          if (startMonth < 1 || startMonth > 12 || startDay < 1 || startDay > 31 || endMonth < 1 || endMonth > 12 || endDay < 1 || endDay > 31) {
            continue;
          }
          if (isInSolarRange(refGregMonth, refGregDay, startMonth, startDay, endMonth, endDay)) {
            registerDate(fromHijri.year, fromHijri.month, fromHijri.day, bucket);
            continue;
          }
          let resolvedHijri = null;
          for (let yrOffset = 0; yrOffset <= 1; yrOffset++) {
            const gYear = refGregYear + yrOffset;
            const iso = `${String(gYear).padStart(4, "0")}-${String(startMonth).padStart(2, "0")}-${String(startDay).padStart(2, "0")}`;
            const converted = convertGregorianIsoToHijri(iso, {
              gregorianKeyToHijriKeyFn,
              hijriOffset,
              hijriMonths
            });
            if (!converted) continue;
            if (diffDays(fromHijri, converted) >= 0) {
              resolvedHijri = converted;
              break;
            }
          }
          if (resolvedHijri) {
            registerDate(resolvedHijri.year, resolvedHijri.month, resolvedHijri.day, bucket);
          }
        }
      }
    }
  }

  // Count how many dates in dateMap reference each item ID (for single-day specificity ranking)
  const itemSpanCount = new Map();
  for (const entry of dateMap.values()) {
    for (let i = 0; i < entry.itemIds.length; i++) {
      const id = entry.itemIds[i];
      itemSpanCount.set(id, (itemSpanCount.get(id) || 0) + 1);
    }
  }

  const pickPrimaryMeta = (entry, monthName) => {
    let bestId = null;
    let bestTitle = "";
    let bestSpan = Infinity;
    let bestTypeRank = Infinity;
    let bestOrder = Infinity;
    for (let i = 0; i < entry.itemIds.length; i++) {
      const id = entry.itemIds[i];
      const item = dataById.get(id);
      const title = item && typeof item.title === "string" ? item.title.trim() : "";
      if (!title) continue;
      const span = itemSpanCount.get(id) || 1;
      const typeRank = item.type === "أعمال ومناسك" ? 0 : 1;
      if (
        span < bestSpan ||
        (span === bestSpan && typeRank < bestTypeRank) ||
        (span === bestSpan && typeRank === bestTypeRank && i < bestOrder)
      ) {
        bestId = id;
        bestTitle = title;
        bestSpan = span;
        bestTypeRank = typeRank;
        bestOrder = i;
      }
    }
    return {
      id: bestId,
      title: bestTitle || `مناسبة ${entry.day} ${monthName}`
    };
  };

  const results = [];
  for (const entry of dateMap.values()) {
    if (!entry.itemIds.length) continue;
    const target = { year: entry.year, month: entry.month, day: entry.day };
    const daysUntil = diffDays(fromHijri, target);
    if (daysUntil < 0) continue;
    const monthName = Array.isArray(hijriMonths) && hijriMonths[entry.month - 1]
      ? hijriMonths[entry.month - 1]
      : String(entry.month);
    const primary = pickPrimaryMeta(entry, monthName);
    const isEveOnly = Boolean(entry.hasEve && !entry.hasDaytime);
    const isPrimaryEve = Boolean(
      isEveOnly ||
      (primary.id !== null && entry.eveIdSet.has(primary.id) && !entry.dayIdSet.has(primary.id))
    );
    results.push({
      year: entry.year,
      month: entry.month,
      day: entry.day,
      daysUntil,
      monthName,
      dateLabel: `${entry.day} ${monthName}`,
      primaryTitle: primary.title,
      _primaryId: primary.id,
      isEveOnly,
      isPrimaryEve,
      count: entry.itemIds.length,
      itemIds: entry.itemIds
    });
  }

  results.sort((a, b) => a.daysUntil - b.daysUntil || a.month - b.month || a.day - b.day);

  const collapsed = [];
  const seenMultiDayItemIds = new Set();
  let prevTitle = null;
  let prevRunDaysUntil = null;
  for (let i = 0; i < results.length; i++) {
    const item = results[i];
    const primaryId = item._primaryId;
    const allMultiDay = item.itemIds.length > 0 && item.itemIds.every(id => (itemSpanCount.get(id) || 1) > 1);
    const hasUnseenItem = item.itemIds.some(id => !seenMultiDayItemIds.has(id));
    if (allMultiDay && !hasUnseenItem) {
      continue;
    }
    if (primaryId !== null && (itemSpanCount.get(primaryId) || 1) > 1) {
      if (seenMultiDayItemIds.has(primaryId)) continue;
    } else if (
      item.primaryTitle === prevTitle &&
      prevRunDaysUntil !== null &&
      item.daysUntil === prevRunDaysUntil + 1
    ) {
      prevRunDaysUntil = item.daysUntil;
      continue;
    }
    for (let j = 0; j < item.itemIds.length; j++) {
      const id = item.itemIds[j];
      if ((itemSpanCount.get(id) || 1) > 1) seenMultiDayItemIds.add(id);
    }
    const { _primaryId, ...cleanItem } = item;
    collapsed.push(cleanItem);
    prevTitle = item.primaryTitle;
    prevRunDaysUntil = item.daysUntil;
  }

  return collapsed.slice(0, Math.max(1, Number(limit) || 6));
}
