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

export function formatIsoDateLocal(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
  const y = String(dateObj.getFullYear()).padStart(4, "0");
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDateKey(isoStr) {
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

function collectBucketIds(bucket) {
  const out = [];
  if (!bucket || typeof bucket !== "object") return out;
  if (Array.isArray(bucket.eve_after_sunset)) {
    for (let i = 0; i < bucket.eve_after_sunset.length; i++) out.push(bucket.eve_after_sunset[i]);
  }
  if (Array.isArray(bucket.daytime)) {
    for (let i = 0; i < bucket.daytime.length; i++) out.push(bucket.daytime[i]);
  }
  return out;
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
  const diffDays = (a, b) => (typeof diffHijriDaysFn === "function"
    ? diffHijriDaysFn(a, b)
    : ((b.year - a.year) * 354 + (b.month - a.month) * 30 + (b.day - a.day)));
  const dateMap = new Map();

  const registerDate = (year, month, day, rawIds) => {
    const key = `${year}-${month}-${day}`;
    let entry = dateMap.get(key);
    if (!entry) {
      entry = { year, month, day, itemIds: [], seen: new Set() };
      dateMap.set(key, entry);
    }
    for (let i = 0; i < rawIds.length; i++) {
      const id = rawIds[i];
      if (entry.seen.has(id)) continue;
      const item = dataById.get(id);
      if (!item || !checkPub(item)) continue;
      entry.seen.add(id);
      entry.itemIds.push(id);
    }
  };

  if (buckets.hijri && typeof buckets.hijri === "object") {
    for (const [mdKey, bucket] of Object.entries(buckets.hijri)) {
      const parts = mdKey.split("-");
      if (parts.length !== 2) continue;
      const m = Number(parts[0]);
      const d = Number(parts[1]);
      if (!Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 30) continue;
      const ids = collectBucketIds(bucket);
      if (!ids.length) continue;
      const isBefore = m < fromHijri.month || (m === fromHijri.month && d < fromHijri.day);
      const targetYear = isBefore ? fromHijri.year + 1 : fromHijri.year;
      const clampedDay = Math.min(d, getLen(targetYear, m));
      registerDate(targetYear, m, clampedDay, ids);
    }
  }

  if (buckets.hijri_last_day && typeof buckets.hijri_last_day === "object") {
    for (const [mKey, bucket] of Object.entries(buckets.hijri_last_day)) {
      const m = Number(mKey);
      if (!Number.isInteger(m) || m < 1 || m > 12) continue;
      const ids = collectBucketIds(bucket);
      if (!ids.length) continue;
      const curYearLast = getLen(fromHijri.year, m);
      const isBefore = m < fromHijri.month || (m === fromHijri.month && curYearLast < fromHijri.day);
      const targetYear = isBefore ? fromHijri.year + 1 : fromHijri.year;
      const targetDay = getLen(targetYear, m);
      registerDate(targetYear, m, targetDay, ids);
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
      const ids = collectBucketIds(bucket);
      if (!ids.length) continue;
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
        registerDate(targetYear, m, targetDay, ids);
      }
    }
  }

  if (
    typeof hijriToGregorianFn === "function" &&
    typeof gregorianKeyToHijriKeyFn === "function" &&
    buckets.solar_date &&
    typeof buckets.solar_date === "object"
  ) {
    const refGreg = hijriToGregorianFn(fromHijri.year, fromHijri.month, fromHijri.day);
    if (refGreg instanceof Date && !Number.isNaN(refGreg.getTime())) {
      const refGregYear = refGreg.getFullYear();
      for (const [gdKey, bucket] of Object.entries(buckets.solar_date)) {
        const parts = gdKey.split("-");
        if (parts.length !== 2) continue;
        const gMonth = Number(parts[0]);
        const gDay = Number(parts[1]);
        if (!Number.isInteger(gMonth) || !Number.isInteger(gDay) || gMonth < 1 || gMonth > 12 || gDay < 1 || gDay > 31) {
          continue;
        }
        const ids = collectBucketIds(bucket);
        if (!ids.length) continue;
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
          registerDate(resolvedHijri.year, resolvedHijri.month, resolvedHijri.day, ids);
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

  const pickPrimaryTitle = (entry, monthName) => {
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
        bestTitle = title;
        bestSpan = span;
        bestTypeRank = typeRank;
        bestOrder = i;
      }
    }
    return bestTitle || `مناسبة ${entry.day} ${monthName}`;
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
    results.push({
      year: entry.year,
      month: entry.month,
      day: entry.day,
      daysUntil,
      monthName,
      dateLabel: `${entry.day} ${monthName}`,
      primaryTitle: pickPrimaryTitle(entry, monthName),
      count: entry.itemIds.length,
      itemIds: entry.itemIds
    });
  }

  results.sort((a, b) => a.daysUntil - b.daysUntil || a.month - b.month || a.day - b.day);

  const collapsed = [];
  let prevTitle = null;
  let prevRunDaysUntil = null;
  for (let i = 0; i < results.length; i++) {
    const item = results[i];
    if (
      item.primaryTitle === prevTitle &&
      prevRunDaysUntil !== null &&
      item.daysUntil === prevRunDaysUntil + 1
    ) {
      prevRunDaysUntil = item.daysUntil;
      continue;
    }
    collapsed.push(item);
    prevTitle = item.primaryTitle;
    prevRunDaysUntil = item.daysUntil;
  }

  return collapsed.slice(0, Math.max(1, Number(limit) || 6));
}
