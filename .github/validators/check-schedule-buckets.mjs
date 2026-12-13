import { isDirectExecution, loadCoreDatasets } from "./lib/load-data.mjs";

const VALID_RULE_TYPES = new Set([
  "hijri_date",
  "hijri_month",
  "hijri_last_day",
  "hijri_monthly",
  "weekday",
  "hijri_month_weekday",
  "solar_date"
]);

function addToBucket(map, key, id, isEve, includeEve) {
  if (!map[key]) map[key] = { eve_after_sunset: [], daytime: [] };
  const target = map[key];
  if (isEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
  } else if (includeEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
    if (!target.daytime.includes(id)) target.daytime.push(id);
  } else {
    if (!target.daytime.includes(id)) target.daytime.push(id);
  }
}

function normBucket(b) {
  if (!b || typeof b !== "object") return null;
  const eve = Array.isArray(b.eve_after_sunset) ? [...b.eve_after_sunset].sort((a, c) => a - c) : null;
  const day = Array.isArray(b.daytime) ? [...b.daytime].sort((a, c) => a - c) : null;
  return { eve, day };
}

function collectAllBucketIds(buckets) {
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

export function validateScheduleBuckets(datasets) {
  const errors = [];
  const { full, schedule, buckets } = datasets ?? loadCoreDatasets();

  if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) {
    errors.push("data/calendar_schedule.json must be a JSON object");
    return { name: "schedule-buckets", ok: false, errors, summary: "invalid schedule" };
  }
  if (!buckets || typeof buckets !== "object" || Array.isArray(buckets)) {
    errors.push("data/hijri_day_buckets.json must be a JSON object");
    return { name: "schedule-buckets", ok: false, errors, summary: "invalid buckets" };
  }

  const fullById = new Map(full.map(item => [String(item.id), item]));
  const expected = {
    hijri: {},
    hijri_month: {},
    hijri_last_day: {},
    monthly_day: {},
    monthly_last_day: { eve_after_sunset: [], daytime: [] },
    weekday: {},
    hijri_month_weekday: {},
    hijri_month_weekday_occ: {},
    solar_date: {},
    solar_month: {}
  };

  // Explicit rule: structural_note entries (such as ID 197) are intentionally
  // excluded from hijri_day_buckets.json because runtime lookup filters to
  // displayable practices (entry_kind === "practice").
  const excludedStructuralNotes = [];
  let indexedPracticeCount = 0;

  for (const [idStr, rules] of Object.entries(schedule)) {
    const id = Number(idStr);
    if (!Number.isInteger(id)) {
      errors.push(`calendar_schedule.json has non-integer ID key: ${idStr}`);
      continue;
    }
    if (!Array.isArray(rules) || rules.length === 0) {
      errors.push(`ID ${id}: calendar_schedule.json entry must be a non-empty array of rules`);
      continue;
    }

    const item = fullById.get(idStr);
    if (!item) {
      errors.push(`ID ${id}: scheduled in calendar_schedule.json but missing from mafatih_full.json`);
      continue;
    }

    // Validate every rule schema regardless of entry_kind
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      if (!r || typeof r !== "object" || !VALID_RULE_TYPES.has(r.type)) {
        errors.push(`ID ${id} rule[${i}]: invalid or unknown rule type ${JSON.stringify(r?.type)}`);
        continue;
      }
      if (r.is_eve !== undefined && typeof r.is_eve !== "boolean") {
        errors.push(`ID ${id} rule[${i}]: is_eve must be boolean`);
      }
      if (r.include_eve !== undefined && typeof r.include_eve !== "boolean") {
        errors.push(`ID ${id} rule[${i}]: include_eve must be boolean`);
      }
      if (r.is_eve === true && r.include_eve === true) {
        errors.push(`ID ${id} rule[${i}]: cannot set both is_eve=true and include_eve=true`);
      }
    }

    if (item.entry_kind === "structural_note") {
      excludedStructuralNotes.push(id);
      continue;
    }

    indexedPracticeCount++;
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      const isEve = r.is_eve === true;
      const incEve = r.include_eve === true;

      if (r.type === "hijri_date") {
        if (!Number.isInteger(r.month) || r.month < 1 || r.month > 12) {
          errors.push(`ID ${id} rule[${i}]: hijri_date invalid month ${JSON.stringify(r.month)}`);
          continue;
        }
        let days = [];
        if (Array.isArray(r.days) && r.days.length > 0) {
          days = r.days;
        } else if (Number.isInteger(r.start_day) && Number.isInteger(r.end_day) && r.start_day <= r.end_day) {
          for (let d = r.start_day; d <= r.end_day; d++) days.push(d);
        } else {
          errors.push(`ID ${id} rule[${i}]: hijri_date requires non-empty days[] or valid start_day..end_day`);
          continue;
        }
        for (const d of days) {
          if (!Number.isInteger(d) || d < 1 || d > 30) {
            errors.push(`ID ${id} rule[${i}]: hijri_date invalid day ${JSON.stringify(d)}`);
            continue;
          }
          addToBucket(expected.hijri, `${r.month}-${d}`, id, isEve, incEve);
        }
      } else if (r.type === "hijri_month") {
        if (!Number.isInteger(r.month) || r.month < 1 || r.month > 12) {
          errors.push(`ID ${id} rule[${i}]: hijri_month invalid month ${JSON.stringify(r.month)}`);
          continue;
        }
        addToBucket(expected.hijri_month, String(r.month), id, isEve, incEve);
      } else if (r.type === "hijri_last_day") {
        if (!Number.isInteger(r.month) || r.month < 1 || r.month > 12) {
          errors.push(`ID ${id} rule[${i}]: hijri_last_day invalid month ${JSON.stringify(r.month)}`);
          continue;
        }
        addToBucket(expected.hijri_last_day, String(r.month), id, isEve, incEve);
      } else if (r.type === "hijri_monthly") {
        if (Array.isArray(r.days)) {
          for (const d of r.days) {
            if (!Number.isInteger(d) || d < 1 || d > 30) {
              errors.push(`ID ${id} rule[${i}]: hijri_monthly invalid day ${JSON.stringify(d)}`);
              continue;
            }
            addToBucket(expected.monthly_day, String(d), id, isEve, incEve);
          }
        }
        if (r.last_day === true) {
          if (isEve) {
            if (!expected.monthly_last_day.eve_after_sunset.includes(id)) {
              expected.monthly_last_day.eve_after_sunset.push(id);
            }
          } else if (incEve) {
            if (!expected.monthly_last_day.eve_after_sunset.includes(id)) {
              expected.monthly_last_day.eve_after_sunset.push(id);
            }
            if (!expected.monthly_last_day.daytime.includes(id)) {
              expected.monthly_last_day.daytime.push(id);
            }
          } else {
            if (!expected.monthly_last_day.daytime.includes(id)) {
              expected.monthly_last_day.daytime.push(id);
            }
          }
        }
      } else if (r.type === "weekday") {
        if (!Array.isArray(r.days_of_week) || r.days_of_week.length === 0) {
          errors.push(`ID ${id} rule[${i}]: weekday requires non-empty days_of_week[]`);
          continue;
        }
        for (const dow of r.days_of_week) {
          if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
            errors.push(`ID ${id} rule[${i}]: weekday invalid day_of_week ${JSON.stringify(dow)}`);
            continue;
          }
          addToBucket(expected.weekday, String(dow), id, isEve, incEve);
        }
      } else if (r.type === "hijri_month_weekday") {
        if (!Number.isInteger(r.month) || r.month < 1 || r.month > 12) {
          errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid month ${JSON.stringify(r.month)}`);
          continue;
        }
        if (!Number.isInteger(r.day_of_week) || r.day_of_week < 0 || r.day_of_week > 6) {
          errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid day_of_week ${JSON.stringify(r.day_of_week)}`);
          continue;
        }
        if (r.occurrence != null) {
          if (!Number.isInteger(r.occurrence) || r.occurrence < 1 || r.occurrence > 5) {
            errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid occurrence ${JSON.stringify(r.occurrence)}`);
            continue;
          }
          addToBucket(expected.hijri_month_weekday_occ, `${r.month}-${r.day_of_week}-${r.occurrence}`, id, isEve, incEve);
        } else {
          addToBucket(expected.hijri_month_weekday, `${r.month}-${r.day_of_week}`, id, isEve, incEve);
        }
      } else if (r.type === "solar_date") {
        if (!Number.isInteger(r.month) || r.month < 1 || r.month > 12) {
          errors.push(`ID ${id} rule[${i}]: solar_date invalid month ${JSON.stringify(r.month)}`);
          continue;
        }
        if (r.day != null) {
          if (!Number.isInteger(r.day) || r.day < 1 || r.day > 31) {
            errors.push(`ID ${id} rule[${i}]: solar_date invalid day ${JSON.stringify(r.day)}`);
            continue;
          }
          addToBucket(expected.solar_date, `${r.month}-${r.day}`, id, isEve, incEve);
        } else {
          addToBucket(expected.solar_month, String(r.month), id, isEve, incEve);
        }
      }
    }
  }

  // Verify structural_note entries did not leak into hijri_day_buckets.json
  const actualBucketIds = collectAllBucketIds(buckets);
  for (const noteId of excludedStructuralNotes) {
    if (actualBucketIds.has(noteId)) {
      errors.push(`ID ${noteId}: structural_note must be excluded from data/hijri_day_buckets.json`);
    }
  }

  // Verify exact parity for every bucket section
  for (const section of Object.keys(expected)) {
    if (section === "monthly_last_day") {
      const expNorm = normBucket(expected.monthly_last_day);
      const actNorm = normBucket(buckets.monthly_last_day);
      if (JSON.stringify(expNorm) !== JSON.stringify(actNorm)) {
        errors.push(`hijri_day_buckets.monthly_last_day mismatch: expected ${JSON.stringify(expNorm)}, got ${JSON.stringify(actNorm)}`);
      }
      continue;
    }
    const actualSection = buckets[section];
    if (!actualSection || typeof actualSection !== "object" || Array.isArray(actualSection)) {
      errors.push(`data/hijri_day_buckets.json missing section '${section}'`);
      continue;
    }
    const allKeys = new Set([...Object.keys(expected[section]), ...Object.keys(actualSection)]);
    for (const k of allKeys) {
      const expNorm = normBucket(expected[section][k]);
      const actNorm = normBucket(actualSection[k]);
      if (JSON.stringify(expNorm) !== JSON.stringify(actNorm)) {
        errors.push(`hijri_day_buckets.${section}["${k}"] mismatch: expected ${JSON.stringify(expNorm)}, got ${JSON.stringify(actNorm)}`);
      }
    }
  }

  const noteSuffix = excludedStructuralNotes.length
    ? `; ${excludedStructuralNotes.length} structural_note excluded (IDs: ${excludedStructuralNotes.join(", ")})`
    : "";

  return {
    name: "schedule-buckets",
    ok: errors.length === 0,
    errors,
    summary: `${indexedPracticeCount} practice entries indexed with 0 bucket diffs${noteSuffix}`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateScheduleBuckets();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
