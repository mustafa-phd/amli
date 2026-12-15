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
    hijriMonths = []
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
  const dateMap = new Map();

  const registerDate = (year, month, day, rawIds) => {
    const key = `${year}-${month}-${day}`;
    let entry = dateMap.get(key);
    if (!entry) {
      entry = { year, month, day, itemIds: [], seen: new Set(), titles: [] };
      dateMap.set(key, entry);
    }
    for (let i = 0; i < rawIds.length; i++) {
      const id = rawIds[i];
      if (entry.seen.has(id)) continue;
      const item = dataById.get(id);
      if (!item || !checkPub(item)) continue;
      entry.seen.add(id);
      entry.itemIds.push(id);
      if (typeof item.title === "string" && item.title.trim()) {
        entry.titles.push(item.title.trim());
      }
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

  const results = [];
  for (const entry of dateMap.values()) {
    if (!entry.itemIds.length) continue;
    const target = { year: entry.year, month: entry.month, day: entry.day };
    const daysUntil = typeof diffHijriDaysFn === "function"
      ? diffHijriDaysFn(fromHijri, target)
      : ((entry.year - fromHijri.year) * 354 + (entry.month - fromHijri.month) * 30 + (entry.day - fromHijri.day));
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
      primaryTitle: entry.titles[0] || `مناسبة ${entry.day} ${monthName}`,
      count: entry.itemIds.length,
      itemIds: entry.itemIds
    });
  }

  results.sort((a, b) => a.daysUntil - b.daysUntil || a.month - b.month || a.day - b.day);
  return results.slice(0, Math.max(1, Number(limit) || 6));
}
