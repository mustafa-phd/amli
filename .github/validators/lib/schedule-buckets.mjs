export const VALID_RULE_TYPES = new Set([
  "hijri_date",
  "hijri_month",
  "hijri_last_day",
  "hijri_monthly",
  "weekday",
  "hijri_month_weekday",
  "solar_date"
]);

export function createEmptyBuckets() {
  return {
    hijri: {},
    hijri_month: {},
    hijri_last_day: {},
    monthly_day: {},
    monthly_last_day: { eve_after_sunset: [], daytime: [] },
    weekday: {},
    hijri_month_weekday: {},
    hijri_month_weekday_occ: {},
    solar_date: {},
    solar_month: {},
    solar_range: {}
  };
}

function addToPhaseBucket(target, id, isEve, includeEve) {
  if (isEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
  } else if (includeEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
    if (!target.daytime.includes(id)) target.daytime.push(id);
  } else {
    if (!target.daytime.includes(id)) target.daytime.push(id);
  }
}

function addToBucket(map, key, id, isEve, includeEve) {
  if (!map[key]) map[key] = { eve_after_sunset: [], daytime: [] };
  addToPhaseBucket(map[key], id, isEve, includeEve);
}

export function indexRulesIntoBuckets(buckets, id, rules, { errors } = {}) {
  if (!Array.isArray(rules)) return;
  const validate = Array.isArray(errors);

  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r || typeof r !== "object") continue;
    const isEve = r.is_eve === true;
    const incEve = r.include_eve === true;

    if (r.type === "hijri_date") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_date invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      let days = [];
      if (Array.isArray(r.days) && r.days.length > 0) {
        days = r.days;
      } else if (Number.isInteger(r.start_day) && Number.isInteger(r.end_day) && (!validate || r.start_day <= r.end_day)) {
        for (let d = r.start_day; d <= r.end_day; d++) days.push(d);
      } else if (validate) {
        errors.push(`ID ${id} rule[${i}]: hijri_date requires non-empty days[] or valid start_day..end_day`);
        continue;
      }
      for (const d of days) {
        if (validate && (!Number.isInteger(d) || d < 1 || d > 30)) {
          errors.push(`ID ${id} rule[${i}]: hijri_date invalid day ${JSON.stringify(d)}`);
          continue;
        }
        addToBucket(buckets.hijri, `${r.month}-${d}`, id, isEve, incEve);
      }
    } else if (r.type === "hijri_month") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_month invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      addToBucket(buckets.hijri_month, String(r.month), id, isEve, incEve);
    } else if (r.type === "hijri_last_day") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_last_day invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      addToBucket(buckets.hijri_last_day, String(r.month), id, isEve, incEve);
    } else if (r.type === "hijri_monthly") {
      if (Array.isArray(r.days)) {
        for (const d of r.days) {
          if (validate && (!Number.isInteger(d) || d < 1 || d > 30)) {
            errors.push(`ID ${id} rule[${i}]: hijri_monthly invalid day ${JSON.stringify(d)}`);
            continue;
          }
          addToBucket(buckets.monthly_day, String(d), id, isEve, incEve);
        }
      }
      if (r.last_day === true) {
        addToPhaseBucket(buckets.monthly_last_day, id, isEve, incEve);
      }
    } else if (r.type === "weekday") {
      if (!Array.isArray(r.days_of_week) || r.days_of_week.length === 0) {
        if (validate) {
          errors.push(`ID ${id} rule[${i}]: weekday requires non-empty days_of_week[]`);
        }
        continue;
      }
      for (const dow of r.days_of_week) {
        if (validate && (!Number.isInteger(dow) || dow < 0 || dow > 6)) {
          errors.push(`ID ${id} rule[${i}]: weekday invalid day_of_week ${JSON.stringify(dow)}`);
          continue;
        }
        addToBucket(buckets.weekday, String(dow), id, isEve, incEve);
      }
    } else if (r.type === "hijri_month_weekday") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      if (validate && (!Number.isInteger(r.day_of_week) || r.day_of_week < 0 || r.day_of_week > 6)) {
        errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid day_of_week ${JSON.stringify(r.day_of_week)}`);
        continue;
      }
      if (r.occurrence != null) {
        if (validate && (!Number.isInteger(r.occurrence) || r.occurrence < 1 || r.occurrence > 5)) {
          errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid occurrence ${JSON.stringify(r.occurrence)}`);
          continue;
        }
        addToBucket(buckets.hijri_month_weekday_occ, `${r.month}-${r.day_of_week}-${r.occurrence}`, id, isEve, incEve);
      } else {
        addToBucket(buckets.hijri_month_weekday, `${r.month}-${r.day_of_week}`, id, isEve, incEve);
      }
    } else if (r.type === "solar_date") {
      const hasRangeFields =
        r.start_month !== undefined ||
        r.start_day !== undefined ||
        r.end_month !== undefined ||
        r.end_day !== undefined;
      if (hasRangeFields) {
        const validRange =
          Number.isInteger(r.start_month) && r.start_month >= 1 && r.start_month <= 12 &&
          Number.isInteger(r.start_day) && r.start_day >= 1 && r.start_day <= 31 &&
          Number.isInteger(r.end_month) && r.end_month >= 1 && r.end_month <= 12 &&
          Number.isInteger(r.end_day) && r.end_day >= 1 && r.end_day <= 31;
        if (!validRange) {
          if (validate) {
            errors.push(
              `ID ${id} rule[${i}]: solar_date range requires valid integer start_month/end_month (1..12) and start_day/end_day (1..31)`
            );
          }
          continue;
        }
        addToBucket(
          buckets.solar_range,
          `${r.start_month}-${r.start_day}..${r.end_month}-${r.end_day}`,
          id,
          isEve,
          incEve
        );
        continue;
      }
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: solar_date invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      if (r.day != null) {
        if (validate && (!Number.isInteger(r.day) || r.day < 1 || r.day > 31)) {
          errors.push(`ID ${id} rule[${i}]: solar_date invalid day ${JSON.stringify(r.day)}`);
          continue;
        }
        addToBucket(buckets.solar_date, `${r.month}-${r.day}`, id, isEve, incEve);
      } else {
        addToBucket(buckets.solar_month, String(r.month), id, isEve, incEve);
      }
    }
  }
}

export function collectBucketIds(buckets) {
  const ids = new Set();
  const visit = node => {
    if (Array.isArray(node)) {
      for (const v of node) {
        if (typeof v === "number") ids.add(v);
      }
    } else if (node && typeof node === "object") {
      for (const v of Object.values(node)) visit(v);
    }
  };
  for (const [k, v] of Object.entries(buckets || {})) {
    if (k === "version") continue;
    visit(v);
  }
  return ids;
}
