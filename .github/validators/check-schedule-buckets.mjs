import { isDirectExecution, loadCoreDatasets } from "./lib/load-data.mjs";
import { VALID_RULE_TYPES, createEmptyBuckets, indexRulesIntoBuckets } from "./lib/schedule-buckets.mjs";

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
  const expected = createEmptyBuckets();

  // Explicit rule: structural_note entries (such as IDs 2, 216, 402) are intentionally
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
      errors.push(`ID ${id}: structural_note must not have calendar_rules in data/calendar_schedule.json`);
      continue;
    }

    indexedPracticeCount++;
    indexRulesIntoBuckets(expected, id, rules, { errors });
  }

  // Verify structural_note entries did not leak into hijri_day_buckets.json
  // and every scheduled entry in hijri_day_buckets.json is a complete practice
  const actualBucketIds = collectAllBucketIds(buckets);
  for (const noteId of excludedStructuralNotes) {
    if (actualBucketIds.has(noteId)) {
      errors.push(`ID ${noteId}: structural_note must be excluded from data/hijri_day_buckets.json`);
    }
  }
  const excludedSet = new Set(excludedStructuralNotes);
  for (const bucketId of actualBucketIds) {
    if (excludedSet.has(bucketId)) continue;
    const item = fullById.get(String(bucketId));
    if (!item) {
      errors.push(`ID ${bucketId}: present in data/hijri_day_buckets.json but missing from data/mafatih_full.json`);
    } else if (item.entry_kind !== "practice" || item.content_status !== "complete") {
      errors.push(
        `ID ${bucketId}: scheduled entry in data/hijri_day_buckets.json must be a complete practice (got entry_kind=${JSON.stringify(item.entry_kind)}, content_status=${JSON.stringify(item.content_status)})`
      );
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

  // Canonical Shia occasion bucket & deduplicated suhoor regression checks
  const hasInBucket = (section, key, phase, id) => {
    const entry = buckets?.[section]?.[key];
    return Boolean(entry && Array.isArray(entry[phase]) && entry[phase].includes(id));
  };
  if (!hasInBucket("hijri", "8-15", "eve_after_sunset", 51) || !hasInBucket("weekday", "5", "eve_after_sunset", 51)) {
    errors.push("ID 51 (Dua Kumayl): must be indexed in hijri['8-15'].eve_after_sunset and weekday['5'].eve_after_sunset");
  }
  for (const eidKey of ["10-1", "12-10", "12-18"]) {
    if (!hasInBucket("hijri", eidKey, "daytime", 304)) {
      errors.push(`ID 304 (Dua al-Nudbah): missing from hijri['${eidKey}'].daytime`);
    }
  }
  if (!hasInBucket("weekday", "5", "daytime", 304)) {
    errors.push("ID 304 (Dua al-Nudbah): missing from weekday['5'].daytime");
  }
  if (!hasInBucket("weekday", "5", "daytime", 52)) {
    errors.push("ID 52 (Dua al-Asharat): missing from weekday['5'].daytime");
  }
  for (const whiteDayKey of ["9-13", "9-14", "9-15"]) {
    if (!hasInBucket("hijri", whiteDayKey, "eve_after_sunset", 56) || !hasInBucket("hijri", whiteDayKey, "daytime", 56)) {
      errors.push(`ID 56 (Dua al-Mujir): must be indexed in hijri['${whiteDayKey}'] for both eve_after_sunset and daytime`);
    }
  }
  for (const qadrKey of ["9-19", "9-21", "9-23"]) {
    if (!hasInBucket("hijri", qadrKey, "eve_after_sunset", 58)) {
      errors.push(`ID 58 (Dua al-Jawshan al-Kabir): missing from hijri['${qadrKey}'].eve_after_sunset`);
    }
  }
  if (!hasInBucket("hijri_month", "9", "eve_after_sunset", 142)) {
    errors.push("ID 142 (Dua Abi Hamzah): missing from hijri_month['9'].eve_after_sunset");
  }
  if (schedule["143"] !== undefined || hasInBucket("hijri_month", "9", "eve_after_sunset", 143)) {
    errors.push("ID 143 (duplicate Dua Abi Hamzah): must not be scheduled in calendar_schedule.json or hijri_month['9'].eve_after_sunset");
  }
  if (!hasInBucket("hijri_month", "2", "daytime", 197)) {
    errors.push("ID 197 (Safar supplication): must be indexed in hijri_month['2'].daytime");
  }
  if (schedule["402"] !== undefined || actualBucketIds.has(402)) {
    errors.push("ID 402 (structural_note): must be excluded from calendar_schedule.json and hijri_day_buckets.json");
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
