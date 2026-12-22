const SOLAR_RANGE_KEY_RE = /^(\d{1,2})-(\d{1,2})(?:\.\.|_|to)(\d{1,2})-(\d{1,2})$/;
const solarRangeCache = new WeakMap();

export function hasSolarRangeBounds(obj) {
  return Boolean(
    obj &&
    typeof obj.start_month === "number" &&
    typeof obj.start_day === "number" &&
    typeof obj.end_month === "number" &&
    typeof obj.end_day === "number"
  );
}

function getSolarRangeEntries(solarRange) {
  if (!solarRange || typeof solarRange !== "object") return [];
  const cached = solarRangeCache.get(solarRange);
  if (cached) return cached;
  const out = [];
  if (Array.isArray(solarRange)) {
    for (let i = 0; i < solarRange.length; i++) {
      const r = solarRange[i];
      if (hasSolarRangeBounds(r)) {
        out.push({ startMonth: r.start_month, startDay: r.start_day, endMonth: r.end_month, endDay: r.end_day, bucket: r });
      }
    }
  } else {
    for (const [key, val] of Object.entries(solarRange)) {
      if (!val || typeof val !== "object") continue;
      if (hasSolarRangeBounds(val)) {
        out.push({ startMonth: val.start_month, startDay: val.start_day, endMonth: val.end_month, endDay: val.end_day, bucket: val });
      } else {
        const mRange = SOLAR_RANGE_KEY_RE.exec(key);
        if (mRange) {
          out.push({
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
  solarRangeCache.set(solarRange, out);
  return out;
}

export function isInSolarRange(gMonth, gDay, startMonth, startDay, endMonth, endDay) {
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
      const ranges = getSolarRangeEntries(buckets.solar_range);
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (isInSolarRange(gMonth, gDay, r.startMonth, r.startDay, r.endMonth, r.endDay)) {
          collect(r.bucket, true, true, true);
        }
      }
    }
  }

  return { eveIds, dayIds, occasionEveIds, occasionDayIds };
}
