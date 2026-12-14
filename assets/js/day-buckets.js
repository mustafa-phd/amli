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
  if (!buckets || typeof buckets !== "object") {
    return { eveIds, dayIds };
  }
  const eveSeen = new Set();
  const daySeen = new Set();
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;

  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const collect = (bucketObj, intoEve, intoDay) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) appendUniqueIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
    if (intoDay) appendUniqueIds(dayIds, daySeen, bucketObj.daytime);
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
